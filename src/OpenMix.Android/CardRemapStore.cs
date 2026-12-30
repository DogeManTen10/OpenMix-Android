using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using OpenMix.Board;
using OpenMix.Cards;
using IOPath = System.IO.Path;

namespace OpenMix.Android;

internal sealed record CardRemap(
    string Uid,
    ushort OriginalCti,
    string OriginalCid,
    string? TargetCid = null,
    string? CustomName = null,
    string? CustomArtist = null,
    string? CustomImage = null,
    string? CustomAudioCid = null,
    string? CustomAudioFile = null,
    string? CustomWildLead = null,
    string? CustomWildLoop = null,
    string? CustomWildBeat = null,
    string? CustomWildBass = null,
    string? CustomTransitionFile = null,
    string? CustomType = null,
    float? CustomBpm = null,
    string? CustomKey = null,
    string? CustomMode = null,
    int? CustomPower = null,
    string? CustomGenres = null,
    string? CustomYear = null,
    string[]? CustomInstruments = null,
    string? CustomPack = null,
    long UpdatedUtc = 0);

internal sealed record CustomPackDef(
    string Id,
    string Name,
    string Icon = "om_custom",
    string? Color = null,
    long UpdatedUtc = 0);

internal sealed class CustomPackStore
{
    private readonly string _file;
    private readonly object _lock = new();
    private readonly Dictionary<string, CustomPackDef> _byId = new(StringComparer.OrdinalIgnoreCase);
    private static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public CustomPackStore(string root)
    {
        _file = IOPath.Combine(root, "data", "custom_packs.json");
        Load();
    }

    private void Load()
    {
        try
        {
            if (!File.Exists(_file)) return;
            var list = JsonSerializer.Deserialize<CustomPackDef[]>(File.ReadAllText(_file), JsonOpts) ?? Array.Empty<CustomPackDef>();
            lock (_lock)
            {
                _byId.Clear();
                foreach (var p in list)
                    if (!string.IsNullOrWhiteSpace(p.Id) && !string.IsNullOrWhiteSpace(p.Name))
                        _byId[p.Id.Trim()] = p with { Id = p.Id.Trim(), Name = p.Name.Trim(), Icon = string.IsNullOrWhiteSpace(p.Icon) ? "om_custom" : p.Icon.Trim() };
            }
        }
        catch { }
    }

    private void SaveUnlocked()
    {
        try
        {
            Directory.CreateDirectory(IOPath.GetDirectoryName(_file)!);
            File.WriteAllText(_file, JsonSerializer.Serialize(_byId.Values.OrderBy(p => p.Name, StringComparer.OrdinalIgnoreCase).ToArray(), JsonOpts));
        }
        catch { }
    }

    public CustomPackDef[] All() { lock (_lock) return _byId.Values.OrderBy(p => p.Name, StringComparer.OrdinalIgnoreCase).ToArray(); }
    public CustomPackDef? Get(string id) { lock (_lock) return _byId.TryGetValue(id, out var p) ? p : null; }

    public CustomPackDef Upsert(string? id, string name, string? icon, string? color = null)
    {
        var cleanName = (name ?? "").Trim();
        if (cleanName.Length == 0) cleanName = "My Pack";
        if (cleanName.Length > 36) cleanName = cleanName[..36];
        var cleanIcon = string.IsNullOrWhiteSpace(icon) ? "om_custom" : icon.Trim();
        string cleanId = string.IsNullOrWhiteSpace(id)
            ? "cp_" + string.Concat(cleanName.ToLowerInvariant().Select(ch => char.IsLetterOrDigit(ch) ? ch : '_')).Trim('_')
            : id.Trim();
        if (string.IsNullOrWhiteSpace(cleanId) || cleanId == "cp_") cleanId = "cp_" + Guid.NewGuid().ToString("N")[..6];
        if (!cleanId.StartsWith("cp_", StringComparison.OrdinalIgnoreCase)) cleanId = "cp_" + cleanId;
        var def = new CustomPackDef(cleanId, cleanName, cleanIcon, string.IsNullOrWhiteSpace(color) ? null : color.Trim(), DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        lock (_lock)
        {
            _byId[cleanId] = def;
            SaveUnlocked();
        }
        return def;
    }

    public int MergeMany(IEnumerable<CustomPackDef>? packs)
    {
        if (packs == null) return 0;
        int n = 0;
        lock (_lock)
        {
            foreach (var p in packs)
            {
                if (string.IsNullOrWhiteSpace(p.Id) || string.IsNullOrWhiteSpace(p.Name)) continue;
                var cid = p.Id.Trim();
                var norm = p with { Id = cid, Name = p.Name.Trim(), Icon = string.IsNullOrWhiteSpace(p.Icon) ? "om_custom" : p.Icon.Trim() };
                if (_byId.TryGetValue(cid, out var cur))
                {
                    if (cur.UpdatedUtc > norm.UpdatedUtc) continue;
                    if (cur.Name == norm.Name && cur.Icon == norm.Icon && cur.Color == norm.Color) continue;
                }
                _byId[cid] = norm;
                n++;
            }
            if (n > 0) SaveUnlocked();
        }
        return n;
    }

    public bool Delete(string id)
    {
        if (string.IsNullOrWhiteSpace(id)) return false;
        lock (_lock)
        {
            if (!_byId.Remove(id.Trim())) return false;
            SaveUnlocked();
            return true;
        }
    }
}

/// <summary>
/// Persists per-physical-card (64-bit NFC UID) remaps in data/card_remaps.json so duplicate physical cards
/// can act as any other DropMix card or custom audio/art/title/artist while keeping other copies untouched.
/// </summary>
internal sealed class CardRemapStore
{
    private readonly string _file;
    private readonly string _customAudioDir;
    private readonly object _lock = new();
    private readonly Dictionary<ulong, CardRemap> _byUid = new();
    private readonly HashSet<ushort> _ctis = new();
    private readonly Dictionary<ulong, Card> _resolvedCache = new();
    private CustomPackStore? _customPacks;

    public void SetCustomPackStore(CustomPackStore store)
    {
        lock (_lock)
        {
            _customPacks = store;
            _resolvedCache.Clear();
        }
    }

    public void InvalidateCache()
    {
        lock (_lock) _resolvedCache.Clear();
    }

    /// <summary>Returns the assigned CustomPack id (or official deck icon) for a remapped card Cid like "remap_...".</summary>
    public string? GetCustomPackIdByCid(string? cid)
    {
        if (string.IsNullOrWhiteSpace(cid) || !cid.StartsWith("remap_", StringComparison.OrdinalIgnoreCase)) return null;
        if (!ulong.TryParse(cid[6..], NumberStyles.HexNumber, null, out var u)) return null;
        lock (_lock)
            return _byUid.TryGetValue(u, out var r) ? r.CustomPack : null;
    }

    private static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public CardRemapStore(string root)
    {
        _file = IOPath.Combine(root, "data", "card_remaps.json");
        _customAudioDir = IOPath.Combine(root, "custom_audio");
        Load();
    }

    private void Load()
    {
        try
        {
            if (!File.Exists(_file)) return;
            var list = JsonSerializer.Deserialize<CardRemap[]>(File.ReadAllText(_file), JsonOpts) ?? Array.Empty<CardRemap>();
            lock (_lock)
            {
                _byUid.Clear();
                _ctis.Clear();
                _resolvedCache.Clear();
                foreach (var r in list)
                {
                    if (ulong.TryParse(r.Uid, NumberStyles.HexNumber, null, out var u))
                    {
                        _byUid[u] = r;
                        _ctis.Add(r.OriginalCti != 0 ? r.OriginalCti : BoardProtocol.CtiFromUid(u).Value);
                    }
                }
            }
        }
        catch { }
    }

    private void SaveUnlocked()
    {
        try
        {
            Directory.CreateDirectory(IOPath.GetDirectoryName(_file)!);
            File.WriteAllText(_file, JsonSerializer.Serialize(_byUid.Values.OrderBy(r => r.Uid).ToArray(), JsonOpts));
        }
        catch { }
    }

    public int Count { get { lock (_lock) return _byUid.Count; } }

    public bool HasRemapForCti(ushort cti)
    {
        lock (_lock) return _ctis.Contains(cti);
    }

    public CardRemap[] All()
    {
        lock (_lock) return _byUid.Values.OrderBy(r => r.Uid).ToArray();
    }

    public CardRemap? Get(ulong uid)
    {
        lock (_lock) return _byUid.TryGetValue(uid, out var r) ? r : null;
    }

    public void Set(CardRemap remap)
    {
        if (!ulong.TryParse(remap.Uid, NumberStyles.HexNumber, null, out var u)) return;
        ushort cti = remap.OriginalCti != 0 ? remap.OriginalCti : BoardProtocol.CtiFromUid(u).Value;
        long nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var norm = remap with { Uid = u.ToString("X16"), OriginalCti = cti, UpdatedUtc = Math.Max(remap.UpdatedUtc, nowMs) };
        lock (_lock)
        {
            _byUid[u] = norm;
            _resolvedCache.Remove(u);
            RebuildCtisUnlocked();
            SaveUnlocked();
        }
    }

    public int MergeMany(IEnumerable<CardRemap> remaps)
    {
        int changed = 0;
        lock (_lock)
        {
            foreach (var remap in remaps)
            {
                if (!ulong.TryParse(remap.Uid, NumberStyles.HexNumber, null, out var u)) continue;
                ushort cti = remap.OriginalCti != 0 ? remap.OriginalCti : BoardProtocol.CtiFromUid(u).Value;
                var norm = remap with { Uid = u.ToString("X16"), OriginalCti = cti };
                if (_byUid.TryGetValue(u, out var cur))
                {
                    if (cur.UpdatedUtc > norm.UpdatedUtc) continue;
                    if (cur.UpdatedUtc == norm.UpdatedUtc)
                    {
                        if (!string.IsNullOrWhiteSpace(cur.CustomPack) && string.IsNullOrWhiteSpace(norm.CustomPack)) continue;
                        if (string.Equals(cur.CustomPack, norm.CustomPack, StringComparison.Ordinal)
                            && string.Equals(cur.CustomName, norm.CustomName, StringComparison.Ordinal)
                            && string.Equals(cur.CustomArtist, norm.CustomArtist, StringComparison.Ordinal)
                            && string.Equals(cur.CustomImage, norm.CustomImage, StringComparison.Ordinal)
                            && string.Equals(cur.CustomAudioFile, norm.CustomAudioFile, StringComparison.Ordinal)
                            && string.Equals(cur.TargetCid, norm.TargetCid, StringComparison.Ordinal)
                            && string.Equals(cur.CustomType, norm.CustomType, StringComparison.Ordinal)
                            && cur.CustomBpm == norm.CustomBpm
                            && cur.CustomPower == norm.CustomPower) continue;
                    }
                }
                _byUid[u] = norm;
                _resolvedCache.Remove(u);
                changed++;
            }
            if (changed > 0)
            {
                RebuildCtisUnlocked();
                SaveUnlocked();
            }
        }
        return changed;
    }

    public static IEnumerable<string> ReferencedArtFiles(IEnumerable<CardRemap> remaps) =>
        remaps.Select(r => r.CustomImage)
            .Where(x => !string.IsNullOrWhiteSpace(x) && x.StartsWith("custom_", StringComparison.OrdinalIgnoreCase))
            .Select(x => IOPath.GetFileName(x!))
            .Distinct(StringComparer.OrdinalIgnoreCase);

    public static IEnumerable<string> ReferencedAudioFiles(IEnumerable<CardRemap> remaps) =>
        remaps.SelectMany(r => new[] { r.CustomAudioFile, r.CustomWildLead, r.CustomWildLoop, r.CustomWildBeat, r.CustomWildBass, r.CustomTransitionFile })
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Select(x => IOPath.GetFileName(x!))
            .Distinct(StringComparer.OrdinalIgnoreCase);

    public bool ResetUid(string uidHex)
    {
        if (!ulong.TryParse(uidHex, NumberStyles.HexNumber, null, out var u)) return false;
        lock (_lock)
        {
            if (!_byUid.Remove(u)) return false;
            _resolvedCache.Remove(u);
            RebuildCtisUnlocked();
            SaveUnlocked();
            return true;
        }
    }

    public void ResetAll()
    {
        lock (_lock)
        {
            _byUid.Clear();
            _ctis.Clear();
            _resolvedCache.Clear();
            SaveUnlocked();
        }
    }

    private void RebuildCtisUnlocked()
    {
        _ctis.Clear();
        foreach (var kv in _byUid)
            _ctis.Add(kv.Value.OriginalCti != 0 ? kv.Value.OriginalCti : BoardProtocol.CtiFromUid(kv.Key).Value);
    }

    /// <summary>
    /// Resolves a physical board card, applying its UID remap if one exists.
    /// Returns a cached Card instance per UID so BoardPlaced / BoardLifted reference-matching stays consistent.
    /// </summary>
    public Card? Resolve(Cti cti, ulong? uid, CardDatabase db)
    {
        if (uid is ulong u)
        {
            lock (_lock)
            {
                if (_byUid.TryGetValue(u, out var remap))
                {
                    if (_resolvedCache.TryGetValue(u, out var cached)) return cached;
                    var built = BuildEffectiveCard(remap, db);
                    if (built != null) _resolvedCache[u] = built;
                    return built ?? db.Resolve(cti);
                }
            }
        }
        return db.Resolve(cti);
    }

    public Card? BuildEffectiveCard(CardRemap remap, CardDatabase db)
    {
        var orig = db.ResolveCid(remap.OriginalCid) ?? db.Resolve(new Cti(remap.OriginalCti));
        var target = !string.IsNullOrWhiteSpace(remap.TargetCid) ? db.ResolveCid(remap.TargetCid) : null;
        var baseCard = target ?? orig;
        if (baseCard == null) return null;

        var effective = baseCard;

        // Independent audio swap (4-stem custom Wild, single custom .ogg/.wav, or another DropMix card's audio)
        var wildParts = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        void AddWildPart(string key, string? file)
        {
            if (string.IsNullOrWhiteSpace(file)) return;
            var p = IOPath.Combine(_customAudioDir, IOPath.GetFileName(file));
            if (File.Exists(p)) wildParts[key] = p;
        }
        AddWildPart("lead", remap.CustomWildLead);
        AddWildPart("loop", remap.CustomWildLoop);
        AddWildPart("beat", remap.CustomWildBeat);
        AddWildPart("bass", remap.CustomWildBass);

        if (wildParts.Count > 0)
        {
            string? customTrPath = null;
            if (!string.IsNullOrWhiteSpace(remap.CustomTransitionFile))
            {
                var trCand = IOPath.Combine(_customAudioDir, IOPath.GetFileName(remap.CustomTransitionFile));
                if (File.Exists(trCand)) customTrPath = trCand;
            }
            effective = effective with
            {
                Type = CardType.Wild,
                AudioId = "",
                CustomParts = wildParts,
                CustomTransitionPath = customTrPath,
                NumBars = 0,
                KeyShifts = Array.Empty<int?>(),
                Transition = "",
                WildBeatHasKey = false,
                Power = remap.CustomPower ?? (effective.Power > 0 ? effective.Power : 3),
            };
        }
        else if (!string.IsNullOrWhiteSpace(remap.CustomAudioFile))
        {
            var customPath = IOPath.Combine(_customAudioDir, IOPath.GetFileName(remap.CustomAudioFile));
            if (File.Exists(customPath))
            {
                effective = effective with
                {
                    AudioId = customPath,
                    NumBars = 0,
                    KeyShifts = Array.Empty<int?>(),
                    Transition = "",
                };
            }
        }
        else if (!string.IsNullOrWhiteSpace(remap.CustomAudioCid) && db.ResolveCid(remap.CustomAudioCid) is { } audioCard)
        {
            effective = effective with
            {
                AudioId = audioCard.AudioId,
                SourceCid = audioCard.SourceCid,
                Tempo = audioCard.Tempo,
                Key = audioCard.Key,
                Mode = audioCard.Mode,
                NumBars = audioCard.NumBars,
                KeyShifts = audioCard.KeyShifts,
                Transition = audioCard.Transition,
                WildBeatHasKey = audioCard.WildBeatHasKey,
                MusicEffect = audioCard.MusicEffect,
            };
        }

        if (!string.IsNullOrWhiteSpace(remap.CustomName))
            effective = effective with { Name = remap.CustomName.Trim() };
        if (!string.IsNullOrWhiteSpace(remap.CustomArtist))
            effective = effective with { Artist = remap.CustomArtist.Trim() };
        if (!string.IsNullOrWhiteSpace(remap.CustomImage))
            effective = effective with { ImageName = remap.CustomImage.Trim() };
        if (!string.IsNullOrWhiteSpace(remap.CustomType) && Enum.TryParse<CardType>(remap.CustomType, true, out var ct) && ct != CardType.Invalid)
            effective = effective with { Type = ct };
        if (remap.CustomBpm is float bpm && bpm >= 40 && bpm <= 240)
            effective = effective with { Tempo = bpm };
        if (!string.IsNullOrWhiteSpace(remap.CustomKey) && Enum.TryParse<MusicKey>(remap.CustomKey, true, out var mk))
            effective = effective with { Key = mk };
        if (!string.IsNullOrWhiteSpace(remap.CustomMode) && Enum.TryParse<MusicMode>(remap.CustomMode, true, out var mm))
            effective = effective with { Mode = mm };
        if (remap.CustomPower is int pw && pw >= 0 && pw <= 3)
            effective = effective with { Power = pw };
        if (!string.IsNullOrWhiteSpace(remap.CustomGenres))
        {
            var gs = remap.CustomGenres
                .Split(new[] { ',', ';', '/', '·' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Where(x => x.Length > 0)
                .ToArray();
            if (gs.Length > 0) effective = effective with { Genres = gs };
        }
        if (!string.IsNullOrWhiteSpace(remap.CustomYear))
            effective = effective with { Year = remap.CustomYear.Trim() };
        if (remap.CustomInstruments is { Length: > 0 } insts)
            effective = effective with { Instruments = insts.Where(x => !string.IsNullOrWhiteSpace(x)).Select(x => x.Trim()).ToArray() };

        // Give customized cards a distinct Cid suffix if modified beyond a straight TargetCid swap so MixEngine/Table never collide with the original card
        bool hasCustomEdits = !string.IsNullOrWhiteSpace(remap.CustomName)
            || !string.IsNullOrWhiteSpace(remap.CustomArtist)
            || !string.IsNullOrWhiteSpace(remap.CustomImage)
            || !string.IsNullOrWhiteSpace(remap.CustomAudioCid)
            || !string.IsNullOrWhiteSpace(remap.CustomAudioFile)
            || !string.IsNullOrWhiteSpace(remap.CustomWildLead)
            || !string.IsNullOrWhiteSpace(remap.CustomWildLoop)
            || !string.IsNullOrWhiteSpace(remap.CustomWildBeat)
            || !string.IsNullOrWhiteSpace(remap.CustomWildBass)
            || !string.IsNullOrWhiteSpace(remap.CustomTransitionFile)
            || !string.IsNullOrWhiteSpace(remap.CustomType)
            || remap.CustomBpm != null
            || !string.IsNullOrWhiteSpace(remap.CustomKey)
            || !string.IsNullOrWhiteSpace(remap.CustomMode)
            || remap.CustomPower != null
            || !string.IsNullOrWhiteSpace(remap.CustomGenres)
            || !string.IsNullOrWhiteSpace(remap.CustomYear)
            || (remap.CustomInstruments is { Length: > 0 });

        // Always keep the physical card's CTI so board tracking matches; remove OG illustrator credit on custom cards
        if (remap.OriginalCti != 0)
            effective = effective with { Cti = remap.OriginalCti };
        if (hasCustomEdits)
        {
            string icon = "om_custom";
            if (!string.IsNullOrWhiteSpace(remap.CustomPack))
            {
                var pk = remap.CustomPack.Trim();
                icon = _customPacks?.Get(pk)?.Icon ?? pk;
            }
            effective = effective with { Cid = $"remap_{remap.Uid}", Illustrator = "", Icon = icon };
        }

        return effective;
    }
}
