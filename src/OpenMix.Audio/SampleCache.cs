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

    /// <summary>Inspects magic bytes at the start of an audio file (or buffer) and returns ".wav", ".ogg", or null.</summary>
    public static string? SniffAudioExtension(ReadOnlySpan<byte> header)
    {
        if (header.Length >= 12)
        {
            bool isRiff = header[0] == 'R' && header[1] == 'I' && header[2] == 'F' && header[3] == 'F';
            bool isRf64 = header[0] == 'R' && header[1] == 'F' && header[2] == '6' && header[3] == '4';
            bool isWave = header[8] == 'W' && header[9] == 'A' && header[10] == 'V' && header[11] == 'E';
            if ((isRiff || isRf64) && isWave) return ".wav";
        }
        if (header.Length >= 4 && header[0] == 'O' && header[1] == 'g' && header[2] == 'g' && header[3] == 'S')
            return ".ogg";
        return null;
    }

    public static string? SniffAudioExtension(string path)
    {
        try
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
            Span<byte> hdr = stackalloc byte[16];
            int n = fs.Read(hdr);
            return SniffAudioExtension(hdr[..n]);
        }
        catch { return null; }
    }

    /// <summary>Validates a WAV or OGG file without holding full decoded PCM in memory.</summary>
    public static (string Format, int SampleRate, int Channels, double DurationSec) ProbeAudioFile(string path)
    {
        var sniff = SniffAudioExtension(path);
        bool isWav = sniff == ".wav" || (sniff == null && (path.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) || path.EndsWith(".wave", StringComparison.OrdinalIgnoreCase)));
        if (isWav)
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
            var info = ParseWavHeaders(fs);
            long frames = info.Channels > 0 && info.BytesPerSample > 0 ? info.DataBytes / ((long)info.Channels * info.BytesPerSample) : 0;
            if (frames <= 0) throw new InvalidDataException("WAV file contains no audio data.");
            return ("WAV", info.SampleRate, info.Channels, frames / (double)info.SampleRate);
        }
        using var vr = new VorbisReader(path);
        if (vr.SampleRate <= 0 || vr.Channels <= 0 || vr.TotalTime.TotalSeconds <= 0)
            throw new InvalidDataException("OGG file contains no readable audio.");
        return ("OGG", vr.SampleRate, vr.Channels, vr.TotalTime.TotalSeconds);
    }

    static PcmSample Decode(string path)
    {
        var sniff = SniffAudioExtension(path);
        if (sniff == ".wav" || (sniff == null && (path.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) || path.EndsWith(".wave", StringComparison.OrdinalIgnoreCase))))
            return DecodeWav(path);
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

    sealed record WavInfo(int Format, int Channels, int SampleRate, int BitsPerSample, int BytesPerSample, long DataOffset, long DataBytes);

    static WavInfo ParseWavHeaders(FileStream fs)
    {
        long fileLen = fs.Length;
        if (fileLen < 12) throw new InvalidDataException("WAV file is too small or truncated.");
        Span<byte> hdr = stackalloc byte[12];
        fs.Position = 0;
        if (fs.Read(hdr) < 12) throw new InvalidDataException("Could not read WAV header.");
        bool isRiff = hdr[0] == 'R' && hdr[1] == 'I' && hdr[2] == 'F' && hdr[3] == 'F';
        bool isRf64 = hdr[0] == 'R' && hdr[1] == 'F' && hdr[2] == '6' && hdr[3] == '4';
        bool isWave = hdr[8] == 'W' && hdr[9] == 'A' && hdr[10] == 'V' && hdr[11] == 'E';
        if ((!isRiff && !isRf64) || !isWave)
            throw new InvalidDataException("File is not a valid RIFF/RF64 WAVE audio file.");

        int fmt = 0, ch = 0, rate = 0, bits = 0;
        long dataOffset = -1, dataBytes = 0, rf64DataBytes = -1;
        Span<byte> chHdr = stackalloc byte[8];
        Span<byte> fmtBuf = stackalloc byte[64];
        Span<byte> dsBuf = stackalloc byte[28];

        long pos = 12;
        while (pos + 8 <= fileLen)
        {
            fs.Position = pos;
            if (fs.Read(chHdr) < 8) break;
            string id = System.Text.Encoding.ASCII.GetString(chHdr[..4]);
            uint ulen = BitConverter.ToUInt32(chHdr[4..]);
            long body = pos + 8;
            long avail = Math.Max(0L, fileLen - body);
            long chunkLen = (id == "data" && (ulen == 0xFFFFFFFFu || ulen == 0))
                ? (rf64DataBytes > 0 ? Math.Min(rf64DataBytes, avail) : avail)
                : Math.Min((long)ulen, avail);

            if (id == "ds64" && chunkLen >= 24)
            {
                int rd = fs.Read(dsBuf[..Math.Min(dsBuf.Length, (int)chunkLen)]);
                if (rd >= 16) rf64DataBytes = BitConverter.ToInt64(dsBuf[8..16]);
            }
            else if (id == "fmt " && chunkLen >= 16)
            {
                int rd = fs.Read(fmtBuf[..Math.Min(fmtBuf.Length, (int)chunkLen)]);
                fmt = BitConverter.ToUInt16(fmtBuf[..2]);
                ch = BitConverter.ToUInt16(fmtBuf[2..4]);
                rate = BitConverter.ToInt32(fmtBuf[4..8]);
                bits = BitConverter.ToUInt16(fmtBuf[14..16]);
                if (fmt == 0xFFFE && rd >= 26)
                    fmt = BitConverter.ToUInt16(fmtBuf[24..26]); // WAVE_FORMAT_EXTENSIBLE SubFormat GUID head
            }
            else if (id == "data")
            {
                dataOffset = body;
                dataBytes = chunkLen;
                if (fmt != 0) break;
            }

            long step = (id == "data" && ulen == 0xFFFFFFFFu)
                ? avail
                : (long)ulen + (ulen & 1);
            if (step < 0 || body + step <= pos) break;
            pos = body + step;
        }

        if (fmt == 0 || ch <= 0 || rate <= 0)
            throw new InvalidDataException("WAV file is missing a valid format header.");
        if (dataOffset < 0 || dataBytes <= 0)
            throw new InvalidDataException("WAV file contains no audio data chunk.");

        bool supported = (fmt == 1 && bits is 8 or 16 or 24 or 32)
            || (fmt == 3 && bits is 32 or 64)
            || (fmt is 6 or 7 && bits == 8);
        if (!supported)
            throw new InvalidDataException($"Unsupported WAV encoding (format {fmt}, {bits}-bit). Export as PCM 16/24/32-bit or IEEE float WAV.");

        return new WavInfo(fmt, ch, rate, bits, bits / 8, dataOffset, dataBytes);
    }

    static float DecodeALaw(byte a)
    {
        a ^= 0x55;
        int t = (a & 0x0F) << 4;
        int seg = (a & 0x70) >> 4;
        if (seg == 0) t += 8;
        else if (seg == 1) t += 0x108;
        else t = (t + 0x108) << (seg - 1);
        return ((a & 0x80) != 0 ? t : -t) / 32768f;
    }

    static float DecodeMuLaw(byte u)
    {
        u = (byte)~u;
        int t = ((u & 0x0F) << 3) + 0x84;
        t <<= (u & 0x70) >> 4;
        return ((u & 0x80) != 0 ? (0x84 - t) : (t - 0x84)) / 32768f;
    }

    /// <summary>RIFF/RF64 WAVE: PCM 8/16/24/32-bit, IEEE float 32/64-bit, WAVE_FORMAT_EXTENSIBLE, A-law, or mu-law.</summary>
    public static PcmSample DecodeWav(string path)
    {
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
        var info = ParseWavHeaders(fs);
        int bps = info.BytesPerSample;
        long totalSamplesLong = info.DataBytes / bps;
        // Align down to whole frames
        if (info.Channels > 1) totalSamplesLong -= totalSamplesLong % info.Channels;
        if (totalSamplesLong <= 0) throw new InvalidDataException("WAV file contains no audio samples.");
        if (totalSamplesLong > int.MaxValue / 2) throw new InvalidDataException("WAV file is too large to load into memory.");

        int totalSamples = (int)totalSamplesLong;
        var data = new float[totalSamples];
        fs.Position = info.DataOffset;

        int bufBytes = Math.Max(bps * 1024, (65536 / (bps * Math.Max(1, info.Channels))) * bps * Math.Max(1, info.Channels));
        var buf = new byte[bufBytes];
        int written = 0;
        long bytesLeft = totalSamplesLong * bps;

        while (bytesLeft > 0 && written < totalSamples)
        {
            int toRead = (int)Math.Min(buf.Length, bytesLeft);
            int got = fs.Read(buf, 0, toRead);
            if (got <= 0) break;
            // Ensure whole samples if short read
            int usable = got - (got % bps);
            if (usable <= 0) break;
            int n = Math.Min(usable / bps, totalSamples - written);
            for (int i = 0; i < n; i++)
            {
                int o = i * bps;
                data[written + i] = (info.Format, info.BitsPerSample) switch
                {
                    (3, 32) => BitConverter.ToSingle(buf, o),
                    (3, 64) => (float)BitConverter.ToDouble(buf, o),
                    (6, 8) => DecodeALaw(buf[o]),
                    (7, 8) => DecodeMuLaw(buf[o]),
                    (_, 8) => (buf[o] - 128) / 128f,
                    (_, 16) => BitConverter.ToInt16(buf, o) / 32768f,
                    (_, 24) => (buf[o] | (buf[o + 1] << 8) | ((sbyte)buf[o + 2] << 16)) / 8388608f,
                    (_, 32) => BitConverter.ToInt32(buf, o) / 2147483648f,
                    _ => 0f,
                };
            }
            written += n;
            bytesLeft -= usable;
            if (usable < got) fs.Position -= (got - usable);
        }
        if (written != data.Length) Array.Resize(ref data, written);
        return new PcmSample { Data = data, Channels = info.Channels, SampleRate = info.SampleRate };
    }
}
