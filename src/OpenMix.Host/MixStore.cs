using System.Xml.Serialization;
using OpenMix.Audio;

/// <summary>
/// Saved mixes ("snapshots"), kept in the original's own format: an XmlSerializer <c>SnapshotContainer</c>.
/// The player's mixes are saved to data/mixes/snapshots.xml in that format. OpenMix ships no default mixes; a
/// data/mixes/snapshots_default.xml is read only if one is present.
/// </summary>
public sealed class MixStore
{
    readonly string _userPath, _defaultPath;
    readonly object _lock = new();
    List<Snapshot> _user = new(), _defaults = new();

    public MixStore(string dataDir)
    {
        var dir = Path.Combine(dataDir, "mixes"); Directory.CreateDirectory(dir);
        _userPath = Path.Combine(dir, "snapshots.xml");
        _defaultPath = Path.Combine(dir, "snapshots_default.xml");
        _defaults = Read(_defaultPath);
        foreach (var s in _defaults) s.Source = "kShared";
        _user = Read(_userPath);
    }

    static List<Snapshot> Read(string path)
    {
        try
        {
            if (!File.Exists(path)) return new();
            using var f = File.OpenRead(path);
            return ((SnapshotContainer?)new XmlSerializer(typeof(SnapshotContainer)).Deserialize(f))?.Snapshots ?? new();
        }
        catch (Exception ex) { Console.WriteLine($"mixes: couldn't read {Path.GetFileName(path)} ({ex.Message})"); return new(); }
    }

    void WriteUser()
    {
        var tmp = _userPath + ".tmp";
        using (var f = File.Create(tmp))
            new XmlSerializer(typeof(SnapshotContainer)).Serialize(f, new SnapshotContainer { Snapshots = _user });
        File.Move(tmp, _userPath, overwrite: true);
    }

    /// <summary>The player's mixes (newest first), then the defaults. Ids: "u{index}" / "d{index}".</summary>
    public List<(string Id, Snapshot S, bool Default)> All()
    {
        lock (_lock)
        {
            var list = _user.Select((s, i) => ($"u{i}", s, false)).OrderByDescending(x => x.s.Time).ToList();
            list.AddRange(_defaults.Select((s, i) => ($"d{i}", s, true)));
            return list;
        }
    }

    public Snapshot? Get(string id)
    {
        lock (_lock)
        {
            if (id.Length < 2 || !int.TryParse(id[1..], out int i)) return null;
            var l = id[0] == 'u' ? _user : id[0] == 'd' ? _defaults : null;
            return l != null && i >= 0 && i < l.Count ? l[i] : null;
        }
    }

    public string Add(Snapshot s)
    {
        lock (_lock) { _user.Add(s); WriteUser(); return $"u{_user.Count - 1}"; }
    }

    public bool Delete(string id)
    {
        lock (_lock)
        {
            if (id.Length < 2 || id[0] != 'u' || !int.TryParse(id[1..], out int i) || i < 0 || i >= _user.Count) return false;
            _user.RemoveAt(i); WriteUser(); return true;
        }
    }

    public bool Rename(string id, string name)
    {
        lock (_lock)
        {
            if (id.Length < 2 || id[0] != 'u' || !int.TryParse(id[1..], out int i) || i < 0 || i >= _user.Count) return false;
            _user[i].Name = name; WriteUser(); return true;
        }
    }

    public int UserCount { get { lock (_lock) return _user.Count; } }

    public Snapshot[] UserSnapshots()
    {
        lock (_lock) return _user.Select(MixUtil.CloneSnapshot).ToArray();
    }

    public bool IsDuplicate(Snapshot snap)
    {
        lock (_lock) return _user.Any(e => MixUtil.SameSnapshot(e, snap));
    }

    public int MergeMany(IEnumerable<Snapshot> incoming, string? defaultOrigin = null)
    {
        if (incoming == null) return 0;
        int added = 0;
        bool dirty = false;
        lock (_lock)
        {
            foreach (var raw in incoming)
            {
                if (raw == null || raw.Slots == null || raw.Slots.Count == 0) continue;
                var existing = _user.FirstOrDefault(e => MixUtil.SameSnapshot(e, raw));
                if (existing != null)
                {
                    if (IsGenericName(existing.Name) && !string.IsNullOrWhiteSpace(raw.Name) && !IsGenericName(raw.Name))
                    {
                        existing.Name = raw.Name.Trim();
                        dirty = true;
                    }
                    if (string.IsNullOrWhiteSpace(existing.OriginDevice) && !string.IsNullOrWhiteSpace(raw.OriginDevice))
                    {
                        existing.OriginDevice = raw.OriginDevice.Trim();
                        dirty = true;
                    }
                    continue;
                }
                var cloned = MixUtil.CloneSnapshot(raw);
                if (string.IsNullOrWhiteSpace(cloned.OriginDevice) && !string.IsNullOrWhiteSpace(defaultOrigin))
                    cloned.OriginDevice = defaultOrigin;
                _user.Add(cloned);
                added++;
                dirty = true;
            }
            if (dirty) WriteUser();
        }
        return added;
    }

    static bool IsGenericName(string? n) =>
        string.IsNullOrWhiteSpace(n)
        || n.Equals("My Freestyle", StringComparison.OrdinalIgnoreCase)
        || n.Equals("My Double Board", StringComparison.OrdinalIgnoreCase)
        || n.Equals("My Party", StringComparison.OrdinalIgnoreCase)
        || n.Equals("My Clash", StringComparison.OrdinalIgnoreCase)
        || n.Equals("My Puzzle", StringComparison.OrdinalIgnoreCase);
}

[XmlRoot("SnapshotContainer")]
public sealed class SnapshotContainer
{
    [XmlArray("mSnapshots"), XmlArrayItem("Snapshot")] public List<Snapshot> Snapshots { get; set; } = new();
}

public sealed class Snapshot
{
    [XmlElement("mTime")] public DateTime Time { get; set; }
    [XmlArray("mSlots"), XmlArrayItem("SnapshotSlot")] public List<SnapshotSlot> Slots { get; set; } = new();
    [XmlElement("mName")] public string Name { get; set; } = "";
    [XmlElement("mKey")] public string Key { get; set; } = "C";        // MusicKey enum name (C, Cs, D, ...)
    [XmlElement("mMode")] public string Mode { get; set; } = "Major";
    [XmlElement("mTempo")] public double Tempo { get; set; } = 120;
    [XmlElement("mSnapshotSource")] public string Source { get; set; } = "kLocal";
    [XmlElement("mOriginDevice")] public string? OriginDevice { get; set; }
}

public sealed class SnapshotSlot
{
    [XmlElement("mCardId")] public string CardId { get; set; } = "";
    [XmlElement("mSlot")] public int Slot { get; set; }
    [XmlElement("mLevel")] public float Level { get; set; } = 0.68235296f;
    [XmlElement("mLevel1")] public float Level1 { get; set; }
    [XmlElement("mVersion")] public int Version { get; set; }
    [XmlElement("mMixLinkState", IsNullable = true)] public string? MixLinkState { get; set; }

    // Optional custom-card metadata (remapped physical cards & Custom Song-to-Card Studio cards)
    [XmlElement("mCustomName")] public string? CustomName { get; set; }
    [XmlElement("mCustomArtist")] public string? CustomArtist { get; set; }
    [XmlElement("mCustomImage")] public string? CustomImage { get; set; }
    [XmlElement("mCustomType")] public string? CustomType { get; set; }
    [XmlElement("mCustomBpm")] public float CustomBpm { get; set; }
    public bool ShouldSerializeCustomBpm() => CustomBpm > 0;
    [XmlElement("mCustomKey")] public string? CustomKey { get; set; }
    [XmlElement("mCustomMode")] public string? CustomMode { get; set; }
    [XmlElement("mCustomPower")] public int CustomPower { get; set; }
    public bool ShouldSerializeCustomPower() => CustomPower > 0;
    [XmlElement("mCustomNumBars")] public int CustomNumBars { get; set; }
    public bool ShouldSerializeCustomNumBars() => CustomNumBars > 0;
    [XmlElement("mCustomAudioFile")] public string? CustomAudioFile { get; set; }
    [XmlElement("mCustomAudioId")] public string? CustomAudioId { get; set; }
    [XmlElement("mCustomWildLead")] public string? CustomWildLead { get; set; }
    [XmlElement("mCustomWildLoop")] public string? CustomWildLoop { get; set; }
    [XmlElement("mCustomWildBeat")] public string? CustomWildBeat { get; set; }
    [XmlElement("mCustomWildBass")] public string? CustomWildBass { get; set; }
    [XmlElement("mCustomTransition")] public string? CustomTransition { get; set; }

    [XmlIgnore]
    public bool HasCustomData =>
        !string.IsNullOrWhiteSpace(CustomName)
        || !string.IsNullOrWhiteSpace(CustomArtist)
        || !string.IsNullOrWhiteSpace(CustomImage)
        || !string.IsNullOrWhiteSpace(CustomType)
        || CustomBpm > 0
        || !string.IsNullOrWhiteSpace(CustomKey)
        || !string.IsNullOrWhiteSpace(CustomMode)
        || CustomPower > 0
        || CustomNumBars > 0
        || !string.IsNullOrWhiteSpace(CustomAudioFile)
        || !string.IsNullOrWhiteSpace(CustomAudioId)
        || !string.IsNullOrWhiteSpace(CustomWildLead)
        || !string.IsNullOrWhiteSpace(CustomWildLoop)
        || !string.IsNullOrWhiteSpace(CustomWildBeat)
        || !string.IsNullOrWhiteSpace(CustomWildBass)
        || !string.IsNullOrWhiteSpace(CustomTransition);
}

public static class MixUtil
{

    /// <summary>Playback level for a saved slot (the snapshot accessor): v0 (shipped) = clamp(max(L,L1), min, 1);
    /// v1 = the side's level scaled so the louder side lands at clamp(max, min, 1). min = SnapshotManager.minimumSnapshotVolume
    /// (imported); without it the saved level plays as is.</summary>
    public static double SnapshotVolume(SnapshotSlot sl)
    {
        double Min = OpenMix.Cards.GameTables.Snapshots?.MinimumVolume ?? 0;
        double max = Math.Max(sl.Level, sl.Level1);
        if (sl.Version == 0) return Math.Clamp(max, Min, 1);
        if (max < 1e-3) return Min;
        return Math.Clamp(sl.Level * Math.Clamp(max, Min, 1) / max, 0, 1);
    }

    public static string KeyLabel(Snapshot m)
    {
        string k = Enum.TryParse<OpenMix.Cards.MusicKey>(m.Key, true, out var kk) && kk != OpenMix.Cards.MusicKey.None
            ? MixDirector.KeyName((int)kk) : m.Key;
        return $"{k} {(m.Mode == "Minor" ? "MINOR" : "MAJOR")}";
    }

    static bool IsAudioFilePath(string? audioId) =>
        !string.IsNullOrWhiteSpace(audioId) && (
            audioId.Contains('/') || audioId.Contains('\\')
            || audioId.EndsWith(".wav", StringComparison.OrdinalIgnoreCase)
            || audioId.EndsWith(".ogg", StringComparison.OrdinalIgnoreCase)
            || audioId.EndsWith(".mp3", StringComparison.OrdinalIgnoreCase)
            || audioId.EndsWith(".flac", StringComparison.OrdinalIgnoreCase));

    static string? SafeFile(string? p) =>
        string.IsNullOrWhiteSpace(p) ? null : Path.GetFileName(p.Trim());

    /// <summary>Build a SnapshotSlot from a live board card, capturing full custom card metadata when the card is
    /// a Custom Studio card or a remapped physical card so it saves, plays back, exports, and syncs across PC &amp; Mobile.</summary>
    public static SnapshotSlot BuildSlot(OpenMix.Cards.Card card, int slot, float level, OpenMix.Cards.CardDatabase db)
    {
        var sl = new SnapshotSlot { CardId = card.Cid, Slot = slot, Level = level, Level1 = level, Version = 1 };
        var baseCard = db.ResolveCid(card.Cid);
        bool isStudioCustom = card.Cid.StartsWith("custom_", StringComparison.OrdinalIgnoreCase)
            || string.Equals(card.Icon, "custom_studio", StringComparison.OrdinalIgnoreCase);
        bool hasCustomParts = card.CustomParts is { Count: > 0 } || !string.IsNullOrWhiteSpace(card.CustomTransitionPath);
        bool hasCustomAudioPath = IsAudioFilePath(card.AudioId);
        bool differsFromBase = baseCard == null
            || !string.Equals(card.Name, baseCard.Name, StringComparison.Ordinal)
            || !string.Equals(card.Artist, baseCard.Artist, StringComparison.Ordinal)
            || !string.Equals(card.ImageName, baseCard.ImageName, StringComparison.Ordinal)
            || card.Type != baseCard.Type
            || Math.Abs(card.Tempo - baseCard.Tempo) > 0.05f
            || card.Key != baseCard.Key
            || card.Mode != baseCard.Mode
            || card.Power != baseCard.Power
            || !string.Equals(card.AudioId, baseCard.AudioId, StringComparison.Ordinal);

        if (!isStudioCustom && !hasCustomParts && !hasCustomAudioPath && !differsFromBase)
            return sl;

        sl.CustomName = card.Name;
        sl.CustomArtist = card.Artist;
        sl.CustomImage = SafeFile(card.ImageName);
        sl.CustomType = card.Type.ToString();
        if (card.Tempo is >= 40f and <= 240f) sl.CustomBpm = card.Tempo;
        sl.CustomKey = card.Key.ToString();
        sl.CustomMode = card.Mode.ToString();
        if (card.Power is >= 1 and <= 3) sl.CustomPower = card.Power;
        if (card.NumBars > 0) sl.CustomNumBars = card.NumBars;

        if (card.CustomParts is { Count: > 0 } cp)
        {
            if (cp.TryGetValue("lead", out var l)) sl.CustomWildLead = SafeFile(l);
            if (cp.TryGetValue("loop", out var lp)) sl.CustomWildLoop = SafeFile(lp);
            if (cp.TryGetValue("beat", out var bt)) sl.CustomWildBeat = SafeFile(bt);
            if (cp.TryGetValue("bass", out var bs)) sl.CustomWildBass = SafeFile(bs);
        }
        if (!string.IsNullOrWhiteSpace(card.CustomTransitionPath))
            sl.CustomTransition = SafeFile(card.CustomTransitionPath);

        if (hasCustomAudioPath)
            sl.CustomAudioFile = SafeFile(card.AudioId);
        else if (!hasCustomParts && !string.IsNullOrWhiteSpace(card.AudioId)
            && (baseCard == null || !string.Equals(card.AudioId, baseCard.AudioId, StringComparison.Ordinal)))
            sl.CustomAudioId = card.AudioId;

        return sl;
    }

    /// <summary>Resolve a saved SnapshotSlot back into a playable Card, reconstructing any custom remapped or
    /// Custom Studio card data using the local custom_audio directory.</summary>
    public static OpenMix.Cards.Card? ResolveSlotCard(SnapshotSlot sl, OpenMix.Cards.CardDatabase db, string? customAudioDir = null)
    {
        var baseCard = db.ResolveCid(sl.CardId);
        if (!sl.HasCustomData) return baseCard;

        var card = baseCard ?? new OpenMix.Cards.Card
        {
            Cid = string.IsNullOrWhiteSpace(sl.CardId) ? "custom_card" : sl.CardId,
            Name = sl.CustomName ?? sl.CardId,
            Artist = sl.CustomArtist ?? "Custom Artist",
            Type = OpenMix.Cards.CardType.Loop,
            Power = 2,
            Tempo = 120f,
            Key = OpenMix.Cards.MusicKey.C,
            Mode = OpenMix.Cards.MusicMode.Minor,
            NumBars = 8,
            Icon = "custom_studio",
            Genres = new[] { "CUSTOM" },
        };

        if (!string.IsNullOrWhiteSpace(sl.CustomName)) card = card with { Name = sl.CustomName };
        if (!string.IsNullOrWhiteSpace(sl.CustomArtist)) card = card with { Artist = sl.CustomArtist };
        if (!string.IsNullOrWhiteSpace(sl.CustomImage)) card = card with { ImageName = SafeFile(sl.CustomImage) ?? sl.CustomImage };
        if (!string.IsNullOrWhiteSpace(sl.CustomType) && Enum.TryParse<OpenMix.Cards.CardType>(sl.CustomType, true, out var ct) && ct != OpenMix.Cards.CardType.Invalid)
            card = card with { Type = ct };
        if (sl.CustomBpm is >= 40f and <= 240f) card = card with { Tempo = sl.CustomBpm };
        if (!string.IsNullOrWhiteSpace(sl.CustomKey) && Enum.TryParse<OpenMix.Cards.MusicKey>(sl.CustomKey, true, out var mk))
            card = card with { Key = mk };
        if (!string.IsNullOrWhiteSpace(sl.CustomMode) && Enum.TryParse<OpenMix.Cards.MusicMode>(sl.CustomMode, true, out var mm))
            card = card with { Mode = mm };
        if (sl.CustomPower is >= 1 and <= 3) card = card with { Power = sl.CustomPower };
        if (sl.CustomNumBars > 0) card = card with { NumBars = sl.CustomNumBars };

        var wildParts = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        void AddWild(string part, string? file)
        {
            if (string.IsNullOrWhiteSpace(file) || string.IsNullOrWhiteSpace(customAudioDir)) return;
            var p = Path.Combine(customAudioDir, Path.GetFileName(file));
            if (File.Exists(p)) wildParts[part] = p;
        }
        AddWild("lead", sl.CustomWildLead);
        AddWild("loop", sl.CustomWildLoop);
        AddWild("beat", sl.CustomWildBeat);
        AddWild("bass", sl.CustomWildBass);

        if (wildParts.Count > 0)
        {
            string? trPath = null;
            if (!string.IsNullOrWhiteSpace(sl.CustomTransition) && !string.IsNullOrWhiteSpace(customAudioDir))
            {
                var cand = Path.Combine(customAudioDir, Path.GetFileName(sl.CustomTransition));
                if (File.Exists(cand)) trPath = cand;
            }
            card = card with
            {
                Type = OpenMix.Cards.CardType.Wild,
                AudioId = "",
                CustomParts = wildParts,
                CustomTransitionPath = trPath,
                NumBars = 0,
                KeyShifts = Array.Empty<int?>(),
                Transition = "",
                WildBeatHasKey = false,
            };
        }
        else if (!string.IsNullOrWhiteSpace(sl.CustomAudioFile) && !string.IsNullOrWhiteSpace(customAudioDir))
        {
            var p = Path.Combine(customAudioDir, Path.GetFileName(sl.CustomAudioFile));
            if (File.Exists(p))
            {
                card = card with
                {
                    AudioId = p,
                    KeyShifts = Array.Empty<int?>(),
                    Transition = "",
                };
            }
        }
        else if (!string.IsNullOrWhiteSpace(sl.CustomAudioId))
        {
            var audioBase = db.Cards.FirstOrDefault(c => string.Equals(c.AudioId, sl.CustomAudioId, StringComparison.OrdinalIgnoreCase));
            card = audioBase != null
                ? card with
                {
                    AudioId = audioBase.AudioId,
                    SourceCid = audioBase.SourceCid,
                    NumBars = sl.CustomNumBars > 0 ? sl.CustomNumBars : audioBase.NumBars,
                    KeyShifts = audioBase.KeyShifts,
                    Transition = audioBase.Transition,
                    WildBeatHasKey = audioBase.WildBeatHasKey,
                    MusicEffect = audioBase.MusicEffect,
                }
                : card with { AudioId = sl.CustomAudioId };
        }

        return card;
    }

    public static Snapshot CloneSnapshot(Snapshot s) => new()
    {
        Time = s.Time,
        Name = s.Name ?? "",
        Key = s.Key ?? "C",
        Mode = s.Mode ?? "Major",
        Tempo = s.Tempo,
        Source = s.Source ?? "kLocal",
        OriginDevice = s.OriginDevice,
        Slots = (s.Slots ?? new()).Select(sl => new SnapshotSlot
        {
            CardId = sl.CardId ?? "",
            Slot = sl.Slot,
            Level = sl.Level,
            Level1 = sl.Level1,
            Version = sl.Version,
            MixLinkState = sl.MixLinkState,
            CustomName = sl.CustomName,
            CustomArtist = sl.CustomArtist,
            CustomImage = sl.CustomImage,
            CustomType = sl.CustomType,
            CustomBpm = sl.CustomBpm,
            CustomKey = sl.CustomKey,
            CustomMode = sl.CustomMode,
            CustomPower = sl.CustomPower,
            CustomNumBars = sl.CustomNumBars,
            CustomAudioFile = sl.CustomAudioFile,
            CustomAudioId = sl.CustomAudioId,
            CustomWildLead = sl.CustomWildLead,
            CustomWildLoop = sl.CustomWildLoop,
            CustomWildBeat = sl.CustomWildBeat,
            CustomWildBass = sl.CustomWildBass,
            CustomTransition = sl.CustomTransition,
        }).ToList(),
    };

    static bool Eq(string? a, string? b) => string.Equals(a ?? "", b ?? "", StringComparison.OrdinalIgnoreCase);

    public static bool SameSnapshot(Snapshot a, Snapshot b)
    {
        if (!Eq(a.Key, b.Key) || !Eq(a.Mode, b.Mode) || Math.Abs(Math.Round(a.Tempo) - Math.Round(b.Tempo)) > 0.5)
            return false;
        var sa = a.Slots ?? new();
        var sb = b.Slots ?? new();
        if (sa.Count != sb.Count) return false;
        return sa.All(x => sb.Any(y =>
            y.Slot == x.Slot
            && Eq(y.CardId, x.CardId)
            && Math.Abs(y.Level - x.Level) < 0.005f
            && Math.Abs(y.Level1 - x.Level1) < 0.005f
            && Eq(y.CustomName, x.CustomName)
            && Eq(y.CustomArtist, x.CustomArtist)
            && Eq(y.CustomImage, x.CustomImage)
            && Eq(y.CustomType, x.CustomType)
            && Eq(y.CustomAudioFile, x.CustomAudioFile)
            && Eq(y.CustomAudioId, x.CustomAudioId)
            && Eq(y.CustomWildLead, x.CustomWildLead)
            && Eq(y.CustomWildLoop, x.CustomWildLoop)
            && Eq(y.CustomWildBeat, x.CustomWildBeat)
            && Eq(y.CustomWildBass, x.CustomWildBass)
            && Eq(y.CustomTransition, x.CustomTransition)));
    }

    public static string[] ReferencedCustomArt(IEnumerable<Snapshot> snaps, string customArtDir)
    {
        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(customArtDir) || !Directory.Exists(customArtDir)) return Array.Empty<string>();
        foreach (var s in snaps)
        {
            foreach (var sl in s.Slots ?? new())
            {
                var f = SafeFile(sl.CustomImage);
                if (!string.IsNullOrWhiteSpace(f) && File.Exists(Path.Combine(customArtDir, f)))
                    set.Add(f);
            }
        }
        return set.ToArray();
    }

    public static string[] ReferencedCustomAudio(IEnumerable<Snapshot> snaps, string customAudioDir)
    {
        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(customAudioDir) || !Directory.Exists(customAudioDir)) return Array.Empty<string>();
        void AddIfExists(string? raw)
        {
            var f = SafeFile(raw);
            if (!string.IsNullOrWhiteSpace(f) && File.Exists(Path.Combine(customAudioDir, f)))
                set.Add(f);
        }
        foreach (var s in snaps)
        {
            foreach (var sl in s.Slots ?? new())
            {
                AddIfExists(sl.CustomAudioFile);
                AddIfExists(sl.CustomWildLead);
                AddIfExists(sl.CustomWildLoop);
                AddIfExists(sl.CustomWildBeat);
                AddIfExists(sl.CustomWildBass);
                AddIfExists(sl.CustomTransition);
            }
        }
        return set.ToArray();
    }
}
