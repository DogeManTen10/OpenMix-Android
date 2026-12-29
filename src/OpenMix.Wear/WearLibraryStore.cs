using System.Text.Json;
using Android.Content;
using Android.Graphics;
using Android.Util;

namespace OpenMix.Wear;

internal sealed class WearCardMeta
{
    public string Cid = "";
    public string Name = "";
    public string Artist = "";
    public string Type = "";
    public int Power;
    public string Image = "";
    public int Bpm;
    public string Key = "";
    public string Mode = "";
    public string Genres = "";
    public string Year = "";
    public string Illustrator = "";
    public string Pack = "";

    public static WearCardMeta FromSlot(BoardCardSlot s) => new()
    {
        Cid = s.Cid,
        Name = s.Name,
        Artist = s.Artist,
        Type = s.Type,
        Power = s.Power,
        Image = s.Image,
        Bpm = s.Bpm,
        Key = s.Key,
        Mode = s.Mode,
        Genres = s.Genres,
        Year = s.Year,
        Illustrator = s.Illustrator,
        Pack = s.Pack
    };
}

internal sealed class WearDeck
{
    public string Icon = "";
    public string Name = "";
    public string Season = "";
    public List<WearCardMeta> Cards = new();
}

internal sealed class WearSavedMix
{
    public string Id = "";
    public string Name = "";
    public bool IsDefault;
    public string Key = "";
    public int Tempo;
    public List<WearCardMeta> Slots = new();
}

/// <summary>
/// Persists the synced Collection, Saved Mixes, and card art thumbnails on the watch's internal storage
/// so the watch works seamlessly offline when opened without the phone companion app.
/// </summary>
internal sealed class WearLibraryStore
{
    private const string Tag = "OpenMixWearLib";
    private const int MaxDiskArtFiles = 700;
    private const int MaxHdArtPx = 800;

    private readonly string _libFile;
    private readonly string _artDir;

    public List<WearDeck> Decks { get; private set; } = new();
    public List<WearSavedMix> Mixes { get; private set; } = new();
    public bool HasData => Decks.Count > 0 || Mixes.Count > 0;

    public WearLibraryStore(Context ctx)
    {
        var baseDir = ctx.FilesDir?.AbsolutePath ?? "/data/local/tmp";
        _libFile = System.IO.Path.Combine(baseDir, "wear_library.json");
        _artDir = System.IO.Path.Combine(baseDir, "art_cache_hd");
        try { Directory.CreateDirectory(_artDir); } catch { }
        // Clean up legacy SD art cache once so upgraded watches automatically fetch crisp HD art
        var legacyDir = System.IO.Path.Combine(baseDir, "art_cache");
        if (Directory.Exists(legacyDir))
        {
            _ = Task.Run(() => { try { Directory.Delete(legacyDir, recursive: true); } catch { } });
        }
        LoadFromDisk();
    }

    public void LoadFromDisk()
    {
        try
        {
            if (!File.Exists(_libFile)) return;
            var json = File.ReadAllText(_libFile);
            ParseLibraryJson(json);
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, "LoadFromDisk failed: " + ex.Message);
        }
    }

    public bool SaveAndParse(string json)
    {
        try
        {
            if (!ParseLibraryJson(json)) return false;
            File.WriteAllText(_libFile, json);
            return true;
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, "SaveAndParse failed: " + ex.Message);
            return false;
        }
    }

    public bool HasDiskArt(string imageName)
    {
        if (string.IsNullOrWhiteSpace(imageName)) return false;
        return File.Exists(ArtPathFor(imageName));
    }

    public Bitmap? LoadDiskBitmap(string imageName, int sampleSize = 1)
    {
        try
        {
            var path = ArtPathFor(imageName);
            if (!File.Exists(path)) return null;
            var opts = new BitmapFactory.Options
            {
                InPreferredConfig = Bitmap.Config.Argb8888,
                InSampleSize = Math.Max(1, sampleSize)
            };
            return BitmapFactory.DecodeFile(path, opts);
        }
        catch { return null; }
    }

    public int CountCachedArt()
    {
        try { return Directory.Exists(_artDir) ? Directory.GetFiles(_artDir, "*.jpg").Length : 0; }
        catch { return 0; }
    }

    public List<string> GetAllUniqueImages()
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var list = new List<string>();
        // Prioritize Saved Mixes first, then all Collection packs
        foreach (var m in Mixes)
            foreach (var s in m.Slots)
                if (!string.IsNullOrWhiteSpace(s.Image) && seen.Add(s.Image))
                    list.Add(s.Image);
        foreach (var d in Decks)
            foreach (var c in d.Cards)
                if (!string.IsNullOrWhiteSpace(c.Image) && seen.Add(c.Image))
                    list.Add(c.Image);
        return list;
    }

    public byte[] SaveDiskArt(string imageName, byte[] bytes)
    {
        if (string.IsNullOrWhiteSpace(imageName) || bytes.Length == 0) return bytes;
        byte[] toSave = bytes;
        try
        {
            // Downscale huge 1536-2048px HD artwork to crisp 640px retina JPEG so Wear OS stays razor-sharp with low RAM/flash footprint
            var bounds = new BitmapFactory.Options { InJustDecodeBounds = true };
            BitmapFactory.DecodeByteArray(bytes, 0, bytes.Length, bounds);
            int maxDim = Math.Max(bounds.OutWidth, bounds.OutHeight);
            if (maxDim > MaxHdArtPx)
            {
                int inSample = 1;
                while (maxDim / (inSample * 2) >= MaxHdArtPx) inSample *= 2;
                var decOpts = new BitmapFactory.Options
                {
                    InPreferredConfig = Bitmap.Config.Argb8888,
                    InSampleSize = inSample
                };
                using var decoded = BitmapFactory.DecodeByteArray(bytes, 0, bytes.Length, decOpts);
                if (decoded != null)
                {
                    float scale = MaxHdArtPx / (float)Math.Max(decoded.Width, decoded.Height);
                    int tw = Math.Max(1, (int)Math.Round(decoded.Width * scale));
                    int th = Math.Max(1, (int)Math.Round(decoded.Height * scale));
                    using var scaled = (decoded.Width > MaxHdArtPx || decoded.Height > MaxHdArtPx)
                        ? Bitmap.CreateScaledBitmap(decoded, tw, th, true)
                        : null;
                    var finalBmp = scaled ?? decoded;
                    using var ms = new MemoryStream();
                    finalBmp.Compress(Bitmap.CompressFormat.Jpeg!, 92, ms);
                    toSave = ms.ToArray();
                }
            }

            var path = ArtPathFor(imageName);
            File.WriteAllBytes(path, toSave);

            // Only prune if we exceed 700 cached artworks (all 440+ DropMix cards fit easily!)
            var files = Directory.GetFiles(_artDir);
            if (files.Length > MaxDiskArtFiles)
            {
                Array.Sort(files, (a, b) => File.GetLastWriteTimeUtc(a).CompareTo(File.GetLastWriteTimeUtc(b)));
                for (int i = 0; i < files.Length - MaxDiskArtFiles; i++)
                {
                    try { File.Delete(files[i]); } catch { }
                }
            }
        }
        catch { }
        return toSave;
    }

    private string ArtPathFor(string imageName)
    {
        string safe = string.Concat(imageName.Select(c => char.IsLetterOrDigit(c) || c == '_' || c == '-' ? c : '_'));
        return System.IO.Path.Combine(_artDir, safe + ".jpg");
    }

    private static string ReadStr(JsonElement el, string prop)
    {
        if (!el.TryGetProperty(prop, out var v)) return "";
        return v.ValueKind switch
        {
            JsonValueKind.String => v.GetString() ?? "",
            JsonValueKind.Number => v.GetRawText(),
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => ""
        };
    }

    private bool ParseLibraryJson(string json)
    {
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;

        var decks = new List<WearDeck>();
        if (root.TryGetProperty("decks", out var dArr) && dArr.ValueKind == JsonValueKind.Array)
        {
            foreach (var d in dArr.EnumerateArray())
            {
                var dk = new WearDeck
                {
                    Icon = ReadStr(d, "icon"),
                    Name = ReadStr(d, "name"),
                    Season = ReadStr(d, "season")
                };
                if (d.TryGetProperty("cards", out var cArr) && cArr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var c in cArr.EnumerateArray())
                        dk.Cards.Add(ParseCardMeta(c));
                }
                if (dk.Cards.Count > 0) decks.Add(dk);
            }
        }

        var mixes = new List<WearSavedMix>();
        if (root.TryGetProperty("mixes", out var mArr) && mArr.ValueKind == JsonValueKind.Array)
        {
            foreach (var m in mArr.EnumerateArray())
            {
                var mx = new WearSavedMix
                {
                    Id = ReadStr(m, "id"),
                    Name = string.IsNullOrWhiteSpace(ReadStr(m, "name")) ? "Saved Mix" : ReadStr(m, "name"),
                    IsDefault = m.TryGetProperty("isDefault", out var e3) && e3.ValueKind == JsonValueKind.True,
                    Key = ReadStr(m, "key"),
                    Tempo = m.TryGetProperty("tempo", out var e5) && e5.ValueKind == JsonValueKind.Number ? (int)Math.Round(e5.GetDouble()) : 120
                };
                if (m.TryGetProperty("slots", out var sArr) && sArr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var c in sArr.EnumerateArray())
                        if (c.ValueKind == JsonValueKind.Object) mx.Slots.Add(ParseCardMeta(c));
                }
                mixes.Add(mx);
            }
        }

        Decks = decks;
        Mixes = mixes;
        return decks.Count > 0 || mixes.Count > 0;
    }

    public static WearCardMeta ParseCardMeta(JsonElement c) => new()
    {
        Cid = ReadStr(c, "cid"),
        Name = ReadStr(c, "name"),
        Artist = ReadStr(c, "artist"),
        Type = ReadStr(c, "type"),
        Power = c.TryGetProperty("power", out var e5) && e5.ValueKind == JsonValueKind.Number ? e5.GetInt32() : 0,
        Image = ReadStr(c, "image"),
        Bpm = c.TryGetProperty("bpm", out var e7) && e7.ValueKind == JsonValueKind.Number ? (int)Math.Round(e7.GetDouble()) : 0,
        Key = ReadStr(c, "key"),
        Mode = ReadStr(c, "mode"),
        Genres = ReadStr(c, "genres"),
        Year = ReadStr(c, "year"),
        Illustrator = ReadStr(c, "illustrator"),
        Pack = ReadStr(c, "pack")
    };
}
