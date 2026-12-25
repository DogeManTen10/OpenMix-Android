using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using OpenMix.Cards;
using OpenMix.Game;

namespace OpenMix.Host;

/// <summary>
/// Local GPU-accelerated AI Stem Separator (Demucs on RTX 4090 / CUDA with CPU fallback).
/// Turns any user-supplied MP3/WAV/FLAC/OGG song into a playable 4-stem OpenMix Wild Card
/// (Lead, Loop, Beat, Bass) with automatic BPM &amp; Musical Key detection.
/// </summary>
sealed class AiStemService
{
    public sealed record AiCardEntry(
        string Cid,
        string Name,
        string Artist,
        float Tempo,
        string Key,
        string Mode,
        int NumBars,
        string ImageName,
        string DirName,
        DateTime CreatedUtc);

    public sealed class JobStatus
    {
        public bool Busy { get; set; }
        public int Percent { get; set; }
        public string Stage { get; set; } = "";
        public string? Error { get; set; }
        public AiCardEntry? Created { get; set; }
    }

    readonly string _baseDir;
    readonly string _artDir;
    readonly string _indexFile;
    readonly string _scriptFile;
    readonly CardDatabase _db;
    readonly Table _table;
    readonly object _lock = new();
    readonly List<AiCardEntry> _entries = new();
    JobStatus _job = new();

    public string ArtDir => _artDir;
    public int Count { get { lock (_lock) return _entries.Count; } }

    public AiStemService(string contentRoot, CardDatabase db, Table table)
    {
        _db = db;
        _table = table;
        _baseDir = Path.Combine(contentRoot, "data", "ai_cards");
        _artDir = Path.Combine(_baseDir, "art");
        _indexFile = Path.Combine(_baseDir, "ai_cards.json");
        _scriptFile = Path.Combine(_baseDir, "ai_separate.py");
        Directory.CreateDirectory(_baseDir);
        Directory.CreateDirectory(_artDir);
        EnsureWorkerScript();
        LoadAll();
    }

    public string? FindPython()
    {
        var candidates = new[]
        {
            Path.Combine(AppContext.BaseDirectory, "ai-venv", "Scripts", "python.exe"),
            @"D:\OpenMix\ai-venv\Scripts\python.exe",
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "OpenMix", "ai-venv", "Scripts", "python.exe"),
            @"C:\Users\aiden\AppData\Local\Programs\Python\Python313\python.exe",
        };
        foreach (var c in candidates)
            if (File.Exists(c)) return c;
        return null;
    }

    public object GetStatus()
    {
        lock (_lock)
        {
            var py = FindPython();
            return new
            {
                ready = py != null,
                python = py,
                busy = _job.Busy,
                percent = _job.Percent,
                stage = _job.Stage,
                error = _job.Error,
                created = _job.Created,
                cards = _entries.OrderByDescending(e => e.CreatedUtc).ToArray(),
            };
        }
    }

    void LoadAll()
    {
        if (!File.Exists(_indexFile)) return;
        try
        {
            var list = JsonSerializer.Deserialize<List<AiCardEntry>>(File.ReadAllText(_indexFile));
            if (list == null) return;
            lock (_lock)
            {
                _entries.Clear();
                foreach (var e in list)
                {
                    var card = BuildCard(e);
                    if (card == null) continue;
                    _entries.Add(e);
                    _db.Add(card);
                    _table.AddCustomCard(card);
                }
            }
        }
        catch (Exception ex) { Console.WriteLine($"ai-stems load failed: {ex.Message}"); }
    }

    void SaveIndex()
    {
        try
        {
            File.WriteAllText(_indexFile, JsonSerializer.Serialize(_entries, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch { }
    }

    Card? BuildCard(AiCardEntry e)
    {
        string dir = Path.Combine(_baseDir, e.DirName);
        var parts = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var pt in new[] { "lead", "loop", "beat", "bass" })
        {
            var p = Path.Combine(dir, pt + ".wav");
            if (File.Exists(p)) parts[pt] = p;
        }
        if (parts.Count == 0) return null;
        var key = Enum.TryParse<MusicKey>(e.Key, true, out var mk) ? mk : MusicKey.C;
        var mode = Enum.TryParse<MusicMode>(e.Mode, true, out var mm) ? mm : MusicMode.Minor;
        return new Card
        {
            Cid = e.Cid,
            SourceCid = e.Cid,
            Name = e.Name,
            Artist = e.Artist,
            Type = CardType.Wild,
            Rarity = CardRarity.Legendary,
            Key = key,
            Mode = mode,
            Tempo = e.Tempo > 40 ? e.Tempo : 120f,
            Power = 4,
            Instruments = new[] { "Vocals", "Synth", "Drums", "Bass" },
            AudioId = dir,
            CustomParts = parts,
            ImageName = e.ImageName,
            Icon = "ai_custom",
            NumBars = e.NumBars > 0 ? e.NumBars : 16,
            Genres = new[] { "ai_custom" },
            Year = e.CreatedUtc.Year.ToString(CultureInfo.InvariantCulture),
            Illustrator = "OpenMix AI Stem Creator",
        };
    }

    public bool DeleteCard(string cid)
    {
        lock (_lock)
        {
            var hit = _entries.FirstOrDefault(e => string.Equals(e.Cid, cid, StringComparison.OrdinalIgnoreCase));
            if (hit == null) return false;
            _entries.Remove(hit);
            _table.RemoveCustomCard(cid);
            SaveIndex();
            try
            {
                var dir = Path.Combine(_baseDir, hit.DirName);
                if (Directory.Exists(dir)) Directory.Delete(dir, true);
                foreach (var ext in new[] { ".jpg", ".jpeg", ".png", ".webp" })
                {
                    var art = Path.Combine(_artDir, hit.ImageName + ext);
                    if (File.Exists(art)) File.Delete(art);
                }
            }
            catch { }
            _table.Touch();
            return true;
        }
    }

    public (bool Ok, string? Error) StartSeparateJob(
        string inputAudioPath,
        string title,
        string artist,
        string? coverArtPath,
        int numBars,
        double startSec,
        double? bpmOverride,
        string? keyOverride,
        string? modeOverride)
    {
        string? py = FindPython();
        if (py == null)
            return (false, "AI Stem GPU environment not found (D:\\OpenMix\\ai-venv).");

        lock (_lock)
        {
            if (_job.Busy) return (false, "An AI stem separation job is already running.");
            _job = new JobStatus { Busy = true, Percent = 5, Stage = "Preparing RTX 4090 AI Engine…" };
        }

        string safeSlug = Regex.Replace($"{title}_{DateTimeOffset.UtcNow.ToUnixTimeSeconds()}", @"[^a-zA-Z0-9]+", "_").Trim('_').ToLowerInvariant();
        if (safeSlug.Length > 40) safeSlug = safeSlug[..40];
        string cid = "ai_wild_" + safeSlug;
        string dirName = cid;
        string outDir = Path.Combine(_baseDir, dirName);
        Directory.CreateDirectory(outDir);

        string imgName = cid;
        if (!string.IsNullOrEmpty(coverArtPath) && File.Exists(coverArtPath))
        {
            string ext = Path.GetExtension(coverArtPath).ToLowerInvariant();
            if (ext is not (".png" or ".jpg" or ".jpeg" or ".webp")) ext = ".jpg";
            File.Copy(coverArtPath, Path.Combine(_artDir, imgName + ext), true);
        }
        else
        {
            WriteGeneratedCoverSvgPngFallback(Path.Combine(_artDir, imgName + ".png"), title, artist);
        }

        _ = Task.Run(() =>
        {
            try
            {
                EnsureWorkerScript();
                var psi = new ProcessStartInfo
                {
                    FileName = py,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                };
                psi.ArgumentList.Add(_scriptFile);
                psi.ArgumentList.Add("--input"); psi.ArgumentList.Add(inputAudioPath);
                psi.ArgumentList.Add("--out"); psi.ArgumentList.Add(outDir);
                psi.ArgumentList.Add("--bars"); psi.ArgumentList.Add(Math.Clamp(numBars, 8, 32).ToString(CultureInfo.InvariantCulture));
                psi.ArgumentList.Add("--start"); psi.ArgumentList.Add(Math.Max(0, startSec).ToString("F2", CultureInfo.InvariantCulture));
                if (bpmOverride is double b && b >= 60 && b <= 200) { psi.ArgumentList.Add("--bpm"); psi.ArgumentList.Add(b.ToString("F1", CultureInfo.InvariantCulture)); }
                if (!string.IsNullOrWhiteSpace(keyOverride)) { psi.ArgumentList.Add("--key"); psi.ArgumentList.Add(keyOverride); }
                if (!string.IsNullOrWhiteSpace(modeOverride)) { psi.ArgumentList.Add("--mode"); psi.ArgumentList.Add(modeOverride); }

                using var proc = Process.Start(psi)!;
                string? resultJson = null;
                var errLines = new List<string>();
                proc.OutputDataReceived += (_, e) =>
                {
                    if (string.IsNullOrWhiteSpace(e.Data)) return;
                    if (e.Data.StartsWith("PROGRESS:"))
                    {
                        var p = e.Data.Split(':', 3);
                        if (p.Length == 3 && int.TryParse(p[1], out int pct))
                            lock (_lock) { _job.Percent = Math.Clamp(pct, 0, 99); _job.Stage = p[2].Trim(); }
                    }
                    else if (e.Data.StartsWith("RESULT:"))
                    {
                        resultJson = e.Data[7..].Trim();
                    }
                };
                proc.ErrorDataReceived += (_, e) => { if (!string.IsNullOrWhiteSpace(e.Data)) errLines.Add(e.Data); };
                proc.BeginOutputReadLine();
                proc.BeginErrorReadLine();
                proc.WaitForExit();

                try { if (File.Exists(inputAudioPath)) File.Delete(inputAudioPath); } catch { }
                if (!string.IsNullOrEmpty(coverArtPath)) { try { if (File.Exists(coverArtPath)) File.Delete(coverArtPath); } catch { } }

                if (proc.ExitCode != 0 || string.IsNullOrEmpty(resultJson))
                {
                    string errMsg = errLines.LastOrDefault(l => l.Contains("Error", StringComparison.OrdinalIgnoreCase) || l.Contains("Exception", StringComparison.OrdinalIgnoreCase))
                                    ?? errLines.LastOrDefault() ?? $"Worker exited with code {proc.ExitCode}";
                    lock (_lock) { _job.Busy = false; _job.Error = errMsg; _job.Stage = "Failed"; }
                    return;
                }

                using var doc = JsonDocument.Parse(resultJson);
                var root = doc.RootElement;
                float bpm = root.TryGetProperty("bpm", out var bv) ? (float)bv.GetDouble() : 120f;
                string key = root.TryGetProperty("key", out var kv) ? kv.GetString() ?? "C" : "C";
                string mode = root.TryGetProperty("mode", out var mv) ? mv.GetString() ?? "Minor" : "Minor";
                int bars = root.TryGetProperty("bars", out var brv) ? brv.GetInt32() : numBars;

                var entry = new AiCardEntry(
                    cid,
                    string.IsNullOrWhiteSpace(title) ? "AI Wild Track" : title.Trim(),
                    string.IsNullOrWhiteSpace(artist) ? "AI Custom" : artist.Trim(),
                    MathF.Round(bpm, 1),
                    key,
                    mode,
                    bars,
                    imgName,
                    dirName,
                    DateTime.UtcNow);

                var card = BuildCard(entry);
                if (card == null)
                {
                    lock (_lock) { _job.Busy = false; _job.Error = "Separated stems were not produced."; _job.Stage = "Failed"; }
                    return;
                }

                lock (_lock)
                {
                    _entries.RemoveAll(x => string.Equals(x.Cid, entry.Cid, StringComparison.OrdinalIgnoreCase));
                    _entries.Add(entry);
                    _db.Add(card);
                    _table.AddCustomCard(card);
                    SaveIndex();
                    _job = new JobStatus { Busy = false, Percent = 100, Stage = "4-Stem Wild Card Ready!", Created = entry };
                }
                _table.Touch();
            }
            catch (Exception ex)
            {
                lock (_lock) { _job.Busy = false; _job.Error = ex.Message; _job.Stage = "Failed"; }
            }
        });

        return (true, null);
    }

    static void WriteGeneratedCoverSvgPngFallback(string path, string title, string artist)
    {
        // Generate a crisp 256x256 procedural neon Wild prism PNG without external deps
        const int W = 256, H = 256;
        int seed = Math.Abs((title + artist).GetHashCode());
        var rgb = new byte[H * (1 + W * 3)];
        for (int y = 0; y < H; y++)
        {
            int row = y * (1 + W * 3);
            rgb[row] = 0; // filter None
            for (int x = 0; x < W; x++)
            {
                double u = (x - W * 0.5) / (W * 0.5), v = (y - H * 0.5) / (H * 0.5);
                double r = Math.Sqrt(u * u + v * v);
                double ang = Math.Atan2(v, u) + (seed % 360) * Math.PI / 180.0;
                double wave = 0.5 + 0.5 * Math.Sin(r * 9.0 - ang * 2.0);
                double cr = Math.Clamp(0.25 + 0.75 * Math.Sin(ang + 0.0) * wave + (1 - r) * 0.4, 0, 1);
                double cg = Math.Clamp(0.18 + 0.75 * Math.Sin(ang + 2.1) * wave + (1 - r) * 0.25, 0, 1);
                double cb = Math.Clamp(0.32 + 0.75 * Math.Sin(ang + 4.2) * wave + (1 - r) * 0.5, 0, 1);
                int idx = row + 1 + x * 3;
                rgb[idx] = (byte)(cr * 255);
                rgb[idx + 1] = (byte)(cg * 255);
                rgb[idx + 2] = (byte)(cb * 255);
            }
        }
        using var ms = new MemoryStream();
        ms.Write(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 });
        void Chunk(string type, byte[] data)
        {
            Span<byte> len = stackalloc byte[4];
            System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(len, data.Length);
            ms.Write(len);
            var tBytes = System.Text.Encoding.ASCII.GetBytes(type);
            ms.Write(tBytes);
            ms.Write(data);
            uint crc = Crc32(tBytes, data);
            Span<byte> cb = stackalloc byte[4];
            System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(cb, crc);
            ms.Write(cb);
        }
        var ihdr = new byte[13];
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(ihdr.AsSpan(0, 4), W);
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(ihdr.AsSpan(4, 4), H);
        ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
        Chunk("IHDR", ihdr);
        using (var z = new MemoryStream())
        {
            using (var df = new System.IO.Compression.ZLibStream(z, System.IO.Compression.CompressionLevel.Fastest, true))
                df.Write(rgb, 0, rgb.Length);
            Chunk("IDAT", z.ToArray());
        }
        Chunk("IEND", Array.Empty<byte>());
        File.WriteAllBytes(path, ms.ToArray());
    }

    static uint Crc32(byte[] a, byte[] b)
    {
        uint crc = 0xFFFFFFFF;
        void Feed(byte[] buf)
        {
            foreach (byte x in buf)
            {
                crc ^= x;
                for (int i = 0; i < 8; i++) crc = (crc & 1) != 0 ? (crc >> 1) ^ 0xEDB88320 : crc >> 1;
            }
        }
        Feed(a); Feed(b);
        return crc ^ 0xFFFFFFFF;
    }

    void EnsureWorkerScript()
    {
        const string py = """
import argparse, json, math, os, sys
import numpy as np
import soundfile as sf
import torch
import torchaudio

def prog(pct, msg):
    print(f"PROGRESS:{pct}:{msg}", flush=True)

def load_audio_44100(path):
    # Try torchaudio first (handles mp3, wav, flac, ogg, m4a), fallback to soundfile
    try:
        wav, sr = torchaudio.load(path)
    except Exception:
        data, sr = sf.read(path, always_2d=True, dtype='float32')
        wav = torch.from_numpy(data.T)
    if wav.shape[0] == 1:
        wav = wav.repeat(2, 1)
    elif wav.shape[0] > 2:
        wav = wav[:2, :]
    if sr != 44100:
        wav = torchaudio.functional.resample(wav, sr, 44100)
        sr = 44100
    return wav.float(), sr

def detect_bpm(mono, sr):
    # Fast spectral-flux / energy onset autocorrelation (65..180 BPM)
    hop = 512
    n_frames = len(mono) // hop
    if n_frames < 120:
        return 120.0
    frames = mono[:n_frames * hop].reshape(n_frames, hop)
    rms = np.sqrt(np.mean(frames * frames, axis=1) + 1e-10)
    onset = np.maximum(0.0, np.diff(rms, prepend=rms[0]))
    onset -= np.mean(onset)
    ac = np.correlate(onset, onset, mode='full')[len(onset) - 1:]
    fps = sr / float(hop)
    min_lag = max(1, int(fps * 60.0 / 175.0))
    max_lag = min(len(ac) - 1, int(fps * 60.0 / 72.0))
    if max_lag <= min_lag:
        return 120.0
    best_lag = min_lag + int(np.argmax(ac[min_lag:max_lag + 1]))
    bpm = 60.0 * fps / float(best_lag)
    while bpm < 84.0: bpm *= 2.0
    while bpm > 168.0: bpm *= 0.5
    return round(float(bpm), 1)

def detect_key(mono, sr):
    # Krumhansl-Schmuckler chroma correlation over harmonic stems
    maj = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
    minp = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
    names = ["C", "Cs", "D", "Ds", "E", "F", "Fs", "G", "Gs", "A", "As", "B"]
    n_fft = 4096
    step = 2048
    chroma = np.zeros(12, dtype=np.float64)
    freqs = np.fft.rfftfreq(n_fft, 1.0 / sr)
    valid = (freqs >= 65.0) & (freqs <= 2400.0)
    midi = 69.0 + 12.0 * np.log2(np.maximum(freqs[valid], 1e-6) / 440.0)
    bins = np.round(midi).astype(int) % 12
    win = np.hanning(n_fft)
    max_samples = min(len(mono), sr * 35)
    for pos in range(0, max(1, max_samples - n_fft), step):
        seg = mono[pos:pos + n_fft] * win
        mag = np.abs(np.fft.rfft(seg))[valid]
        np.add.at(chroma, bins, mag)
    if np.sum(chroma) <= 1e-6:
        return "C", "Minor"
    chroma = (chroma - np.mean(chroma)) / (np.std(chroma) + 1e-8)
    best_sc, best_k, best_m = -1e9, "C", "Minor"
    for i in range(12):
        sc_maj = float(np.dot(chroma, np.roll(maj, i)))
        sc_min = float(np.dot(chroma, np.roll(minp, i)))
        if sc_maj > best_sc: best_sc, best_k, best_m = sc_maj, names[i], "Major"
        if sc_min > best_sc: best_sc, best_k, best_m = sc_min, names[i], "Minor"
    return best_k, best_m

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--bars", type=int, default=16)
    ap.add_argument("--start", type=float, default=0.0)
    ap.add_argument("--bpm", type=float, default=0.0)
    ap.add_argument("--key", default="")
    ap.add_argument("--mode", default="")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    prog(12, "Loading audio track…")
    wav, sr = load_audio_44100(args.input)

    # Slice a generous window (up to 75s) from startSec so RTX 4090 separation finishes in ~3-6 seconds!
    start_sample = int(max(0.0, args.start) * sr)
    max_len = int(75.0 * sr)
    if start_sample >= wav.shape[1] - sr * 6:
        start_sample = 0
    seg = wav[:, start_sample:start_sample + max_len]

    device = "cuda" if torch.cuda.is_available() else "cpu"
    dev_label = torch.cuda.get_device_name(0) if device == "cuda" else "CPU"
    prog(24, f"Loading Demucs AI model on {dev_label}…")
    from demucs.pretrained import get_model
    from demucs.apply import apply_model
    model = get_model("htdemucs")
    model.to(device)
    model.eval()

    prog(42, f"Separating Vocals, Synth, Drums & Bass on {dev_label}…")
    ref = seg.mean(0)
    seg_norm = (seg - ref.mean()) / (ref.std() + 1e-8)
    with torch.no_grad():
        sources = apply_model(model, seg_norm[None].to(device), shifts=1, split=True, overlap=0.25, progress=False)[0]
    sources = (sources.cpu() * (ref.std() + 1e-8) + ref.mean())
    # htdemucs source order: ['drums', 'bass', 'other', 'vocals']
    idx = {name: i for i, name in enumerate(model.sources)}
    stems = {
        "lead": sources[idx.get("vocals", 3)],
        "loop": sources[idx.get("other", 2)],
        "beat": sources[idx.get("drums", 0)],
        "bass": sources[idx.get("bass", 1)],
    }

    prog(78, "Detecting BPM & Musical Key…")
    beat_mono = stems["beat"].mean(0).numpy()
    harm_mono = (stems["lead"] + stems["loop"] + stems["bass"]).mean(0).numpy()
    bpm = args.bpm if args.bpm >= 60.0 else detect_bpm(beat_mono, sr)
    det_key, det_mode = detect_key(harm_mono, sr)
    key = args.key if args.key else det_key
    mode = args.mode if args.mode else det_mode

    # Trim cleanly to exact bar loop length (4 beats per bar)
    bars = max(8, min(32, args.bars))
    loop_sec = bars * 4.0 * (60.0 / bpm)
    loop_samples = int(round(loop_sec * sr))
    avail = stems["beat"].shape[1]
    if loop_samples > avail:
        bars = max(4, int((avail / float(sr)) / (4.0 * 60.0 / bpm)))
        bars = 16 if bars >= 16 else 8 if bars >= 8 else 4
        loop_samples = min(avail, int(round(bars * 4.0 * (60.0 / bpm) * sr)))

    # Pick the strongest energetic bar-aligned entry if user left start=0 and track has a quiet intro
    offset = 0
    if args.start <= 0.1 and avail > loop_samples + sr * 4:
        full_e = seg.mean(0).numpy() ** 2
        best_pos, best_e = 0, -1.0
        step_s = int(round(2.0 * (60.0 / bpm) * sr))
        for p in range(0, avail - loop_samples, max(1, step_s)):
            e = float(np.mean(full_e[p:p + loop_samples]))
            if e > best_e:
                best_e, best_pos = e, p
        offset = best_pos

    prog(90, "Exporting 48 kHz DropMix Wild Stems…")
    fade = int(0.012 * sr)
    for name, tensor in stems.items():
        clip = tensor[:, offset:offset + loop_samples].clone()
        if clip.shape[1] < loop_samples:
            pad = torch.zeros(2, loop_samples - clip.shape[1])
            clip = torch.cat([clip, pad], dim=1)
        if clip.shape[1] > fade * 2:
            ramp = torch.linspace(0.0, 1.0, fade)
            clip[:, :fade] *= ramp
            clip[:, -fade:] *= torch.flip(ramp, [0])
        clip48 = torchaudio.functional.resample(clip, sr, 48000)
        arr = np.clip(clip48.T.numpy(), -0.99, 0.99)
        sf.write(os.path.join(args.out, f"{name}.wav"), arr, 48000, subtype="PCM_16")

    prog(99, "Finalizing Wild Card…")
    print("RESULT:" + json.dumps({"bpm": bpm, "key": key, "mode": mode, "bars": bars}), flush=True)

if __name__ == "__main__":
    main()
""";
        File.WriteAllText(_scriptFile, py);
    }
}
