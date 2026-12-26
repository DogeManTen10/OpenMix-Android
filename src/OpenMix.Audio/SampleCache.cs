using System.Collections.Concurrent;
using NVorbis;

namespace OpenMix.Audio;

// Decoded PCM sample: interleaved float, with channel count and sample rate.
public sealed class PcmSample
{
    public required float[] Data;    // interleaved
    public int Channels;
    public int SampleRate;
    public int Frames => Channels == 0 ? 0 : Data.Length / Channels;

    public static void ComputePanGains(int channels, double gain, double panRight, out float lg, out float rg)
    {
        double p = Math.Clamp(panRight, -1, 1);
        if (channels == 1)
        {   // mono source: equal-power pan
            double angle = (p + 1) * (Math.PI / 4);
            lg = (float)(gain * Math.Cos(angle));
            rg = (float)(gain * Math.Sin(angle));
        }
        else
        {   // stereo source (every card sample): balance, unity at centre (equal-power cost them -3 dB)
            lg = (float)(gain * (p > 0 ? 1 - p : 1));
            rg = (float)(gain * (p < 0 ? 1 + p : 1));
        }
    }

    // Read one frame as stereo (duplicating mono), applying gain and pan.
    public void MixFrame(int frame, double gain, double panRight, ref float l, ref float r)
    {
        if (frame < 0 || frame >= Frames) return;
        float sl, sr;
        if (Channels == 1) { sl = sr = Data[frame]; }
        else { sl = Data[frame * Channels]; sr = Data[frame * Channels + 1]; }
        ComputePanGains(Channels, gain, panRight, out float lg, out float rg);
        l += sl * lg;
        r += sr * rg;
    }
}

public sealed class SampleCache
{
    readonly ConcurrentDictionary<string, Lazy<PcmSample>> _cache = new(StringComparer.OrdinalIgnoreCase);
    readonly ConcurrentDictionary<string, Lazy<PcmSample>> _processed = new(StringComparer.OrdinalIgnoreCase);

    public PcmSample Load(string oggPath)
    {
        var lazy = _cache.GetOrAdd(oggPath, p => new Lazy<PcmSample>(() => Decode(p), LazyThreadSafetyMode.ExecutionAndPublication));
        PcmSample result;
        try { result = lazy.Value; }
        catch
        {
            _cache.TryRemove(KeyValuePair.Create(oggPath, lazy));
            throw;
        }
        if (_cache.Count > 120)
            foreach (var oldKey in _cache.Keys.Take(40)) _cache.TryRemove(oldKey, out _);
        return result;
    }

    /// <summary>
    /// A phrase sample converted to <paramref name="targetRate"/>, transposed by
    /// <paramref name="semitones"/>, and time-stretched by <paramref name="stretch"/> (duration
    /// multiplier) without changing pitch. Thread-safe and cached per (path, stretch, semitones).
    /// </summary>
    public PcmSample Processed(string oggPath, int targetRate, double stretch, double semitones, bool keepFormants = false)
    {
        string key = $"{oggPath}|{targetRate}|{stretch:0.0000}|{semitones:0.00}|{keepFormants}";
        var lazy = _processed.GetOrAdd(key, _ => new Lazy<PcmSample>(() =>
        {
            var src = Load(oggPath);
            int ch = Math.Max(1, src.Channels);
            double pitch = Math.Pow(2, semitones / 12.0);
            double resampleStep = src.SampleRate / (double)targetRate * pitch;
            double totalStretch = stretch * pitch;

            if (Math.Abs(resampleStep - 1.0) < 1e-4 && Math.Abs(totalStretch - 1.0) < 0.02 && !keepFormants)
                return src;

            // 1) resample: converts rate AND raises pitch by `pitch` (shortening by 1/pitch)
            float[] shifted = Math.Abs(resampleStep - 1.0) < 1e-4
                ? src.Data
                : TimeStretch.Resample(src.Data, ch, resampleStep);
            // 2) WSOLA: restore/adjust duration so the phrase lasts orig*stretch, pitch unchanged
            float[] stretched = Math.Abs(totalStretch - 1.0) < 0.02
                ? shifted
                : TimeStretch.Wsola(shifted, ch, totalStretch, targetRate);
            if (keepFormants) stretched = Formant.Correct(stretched, ch, pitch);
            return new PcmSample { Data = stretched, Channels = ch, SampleRate = targetRate };
        }, LazyThreadSafetyMode.ExecutionAndPublication));
        PcmSample result;
        try { result = lazy.Value; }
        catch
        {
            _processed.TryRemove(KeyValuePair.Create(key, lazy));
            throw;
        }
        if (_processed.Count > 64)
            foreach (var oldKey in _processed.Keys.Take(24)) _processed.TryRemove(oldKey, out _);
        return result;
    }

    public static PcmSample DecodeFile(string path) => Decode(path);

    static PcmSample Decode(string path)
    {
        if (path.EndsWith(".wav", StringComparison.OrdinalIgnoreCase)) return DecodeWav(path);
        using var vr = new VorbisReader(path);
        int ch = vr.Channels;
        long totalFrames = vr.TotalSamples;
        if (totalFrames > 0 && totalFrames * ch <= int.MaxValue - 16384)
        {
            int cap = (int)(totalFrames * ch);
            var dst = new float[cap];
            int written = 0;
            int n;
            while (written < cap && (n = vr.ReadSamples(dst, written, Math.Min(16384, cap - written))) > 0)
                written += n;

            // Handle streams whose actual decoded length slightly exceeds the header estimate.
            List<float[]>? extra = null;
            int extraTotal = 0;
            while (true)
            {
                var tail = new float[ch * 4096];
                n = vr.ReadSamples(tail, 0, tail.Length);
                if (n <= 0) break;
                if (n < tail.Length) Array.Resize(ref tail, n);
                (extra ??= new()).Add(tail);
                extraTotal += n;
            }
            if (extra != null)
            {
                var combined = new float[written + extraTotal];
                Array.Copy(dst, 0, combined, 0, written);
                int pos = written;
                foreach (var chunk in extra) { Array.Copy(chunk, 0, combined, pos, chunk.Length); pos += chunk.Length; }
                dst = combined;
            }
            else if (written != dst.Length)
            {
                Array.Resize(ref dst, written);
            }
            return new PcmSample { Data = dst, Channels = ch, SampleRate = vr.SampleRate };
        }

        var chunks = new List<float[]>();
        int total = 0;
        while (true)
        {
            var buf = new float[ch * 8192];
            int n = vr.ReadSamples(buf, 0, buf.Length);
            if (n <= 0) break;
            if (n < buf.Length) Array.Resize(ref buf, n);
            chunks.Add(buf);
            total += n;
        }
        var data = new float[total];
        int off = 0;
        foreach (var c in chunks) { Array.Copy(c, 0, data, off, c.Length); off += c.Length; }
        return new PcmSample { Data = data, Channels = ch, SampleRate = vr.SampleRate };
    }

    /// <summary>RIFF/WAVE: PCM 8/16/24/32-bit or IEEE float.</summary>
    public static PcmSample DecodeWav(string path)
    {
        var b = File.ReadAllBytes(path);
        int pos = 12, fmt = 1, ch = 1, rate = 44100, bits = 16;
        float[]? data = null;
        while (pos + 8 <= b.Length)
        {
            string id = System.Text.Encoding.ASCII.GetString(b, pos, 4);
            int len = BitConverter.ToInt32(b, pos + 4); int body = pos + 8;
            if (id == "fmt ")
            {
                fmt = BitConverter.ToUInt16(b, body); ch = BitConverter.ToUInt16(b, body + 2);
                rate = BitConverter.ToInt32(b, body + 4); bits = BitConverter.ToUInt16(b, body + 14);
                if (fmt == 0xFFFE && len >= 26) fmt = BitConverter.ToUInt16(b, body + 24);   // WAVE_FORMAT_EXTENSIBLE
            }
            else if (id == "data")
            {
                len = Math.Min(len, b.Length - body);
                int bps = bits / 8, n = len / bps; data = new float[n];
                for (int i = 0; i < n; i++)
                {
                    int o = body + i * bps;
                    data[i] = (fmt, bits) switch
                    {
                        (3, 32) => BitConverter.ToSingle(b, o),
                        (_, 8) => (b[o] - 128) / 128f,
                        (_, 16) => BitConverter.ToInt16(b, o) / 32768f,
                        (_, 24) => ((b[o] | b[o + 1] << 8 | (sbyte)b[o + 2] << 16)) / 8388608f,
                        (_, 32) => BitConverter.ToInt32(b, o) / 2147483648f,
                        _ => 0,
                    };
                }
            }
            pos = body + len + (len & 1);
        }
        return new PcmSample { Data = data ?? Array.Empty<float>(), Channels = ch, SampleRate = rate };
    }
}
