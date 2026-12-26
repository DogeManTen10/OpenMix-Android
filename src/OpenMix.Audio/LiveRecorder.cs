using System;
using System.Collections.Concurrent;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Channels;
using System.Threading.Tasks;

namespace OpenMix.Audio;

/// <summary>Real-time lock-free live session recorder + multi-listener PCM audio streamer tapped directly off
/// MixEngine's master output. Converts stereo float32 frames into 16-bit PCM asynchronously so the audio callback
/// never blocks on disk or network I/O.</summary>
public sealed class LiveRecorder : IDisposable
{
    private readonly object _gate = new();
    private Channel<byte[]>? _chan;
    private Task? _writerTask;
    private FileStream? _fs;
    private string? _path;
    private int _sampleRate = 24000;
    private long _totalFrames;
    private DateTime _startedUtc;
    private volatile bool _active;

    // Live HTTP audio stream subscribers (Video Clip Recorder + Online Remote Friends)
    private readonly ConcurrentDictionary<long, Channel<byte[]>> _streamSubs = new();
    private long _nextSubId;

    public bool IsRecording => _active;
    public int SampleRate { get => _sampleRate; set { if (value >= 8000) _sampleRate = value; } }
    public bool HasStreamListeners => !_streamSubs.IsEmpty;
    public double ElapsedSeconds => _active ? Math.Max(0, (DateTime.UtcNow - _startedUtc).TotalSeconds) : (_sampleRate > 0 ? _totalFrames / (double)_sampleRate : 0);
    public string? CurrentPath => _path;

    public (long Id, ChannelReader<byte[]> Reader) SubscribeStream()
    {
        long id = Interlocked.Increment(ref _nextSubId);
        var ch = Channel.CreateBounded<byte[]>(new BoundedChannelOptions(48)
        {
            SingleReader = true,
            SingleWriter = false,
            FullMode = BoundedChannelFullMode.DropOldest
        });
        _streamSubs[id] = ch;
        return (id, ch.Reader);
    }

    public void UnsubscribeStream(long id)
    {
        if (_streamSubs.TryRemove(id, out var ch))
            try { ch.Writer.TryComplete(); } catch { }
    }

    public static byte[] BuildStreamingWavHeader(int rate)
    {
        var h = new byte[44];
        Encoding.ASCII.GetBytes("RIFF").CopyTo(h, 0);
        BitConverter.GetBytes(0xFFFFFFFFu).CopyTo(h, 4);
        Encoding.ASCII.GetBytes("WAVEfmt ").CopyTo(h, 8);
        BitConverter.GetBytes(16).CopyTo(h, 16);
        BitConverter.GetBytes((short)1).CopyTo(h, 20);
        BitConverter.GetBytes((short)2).CopyTo(h, 22);
        BitConverter.GetBytes(rate).CopyTo(h, 24);
        BitConverter.GetBytes(rate * 4).CopyTo(h, 28);
        BitConverter.GetBytes((short)4).CopyTo(h, 32);
        BitConverter.GetBytes((short)16).CopyTo(h, 34);
        Encoding.ASCII.GetBytes("data").CopyTo(h, 36);
        BitConverter.GetBytes(0xFFFFFFFFu).CopyTo(h, 40);
        return h;
    }

    public bool Start(string outputPath, int sampleRate)
    {
        lock (_gate)
        {
            if (_active) return false;
            Directory.CreateDirectory(Path.GetDirectoryName(outputPath)!);
            _path = outputPath;
            _sampleRate = Math.Max(8000, sampleRate);
            _totalFrames = 0;
            _startedUtc = DateTime.UtcNow;

            _fs = new FileStream(outputPath, FileMode.Create, FileAccess.Write, FileShare.Read, 65536, false);
            WriteWavHeader(_fs, _sampleRate, 0);

            _chan = Channel.CreateUnbounded<byte[]>(new UnboundedChannelOptions { SingleReader = true, SingleWriter = false });
            var reader = _chan.Reader;
            var fs = _fs;
            _writerTask = Task.Run(async () =>
            {
                try
                {
                    await foreach (var chunk in reader.ReadAllAsync())
                        fs.Write(chunk, 0, chunk.Length);
                }
                catch { }
            });
            _active = true;
            return true;
        }
    }

    /// <summary>Called on MixEngine's audio thread; packs float stereo samples to int16 PCM and queues asynchronously.</summary>
    public void Push(float[] buffer, int offset, int count)
    {
        bool rec = _active;
        bool hasSubs = !_streamSubs.IsEmpty;
        if ((!rec && !hasSubs) || count < 2) return;
        var ch = rec ? _chan : null;
        int frames = count / 2;
        var pcm = new byte[frames * 4];
        for (int f = 0; f < frames; f++)
        {
            float l = buffer[offset + f * 2];
            float r = buffer[offset + f * 2 + 1];
            short sl = (short)Math.Clamp((int)(l * 32767f), -32768, 32767);
            short sr = (short)Math.Clamp((int)(r * 32767f), -32768, 32767);
            int bi = f * 4;
            pcm[bi] = (byte)(sl & 0xFF);
            pcm[bi + 1] = (byte)((sl >> 8) & 0xFF);
            pcm[bi + 2] = (byte)(sr & 0xFF);
            pcm[bi + 3] = (byte)((sr >> 8) & 0xFF);
        }
        if (ch != null)
        {
            Interlocked.Add(ref _totalFrames, frames);
            ch.Writer.TryWrite(pcm);
        }
        if (hasSubs)
        {
            foreach (var kv in _streamSubs)
                kv.Value.Writer.TryWrite(pcm);
        }
    }

    public (string Path, double Seconds, long Bytes)? Stop()
    {
        Channel<byte[]>? ch;
        Task? writer;
        FileStream? fs;
        string? path;
        int sr;
        lock (_gate)
        {
            if (!_active) return null;
            _active = false;
            ch = _chan; _chan = null;
            writer = _writerTask; _writerTask = null;
            fs = _fs; _fs = null;
            path = _path;
            sr = _sampleRate;
        }
        try { ch?.Writer.TryComplete(); } catch { }
        try { writer?.Wait(3000); } catch { }

        long frames = Interlocked.Read(ref _totalFrames);
        long dataBytes = Math.Min(uint.MaxValue - 44L, frames * 4L);
        try
        {
            if (fs != null)
            {
                fs.Flush();
                fs.Seek(0, SeekOrigin.Begin);
                WriteWavHeader(fs, sr, (uint)dataBytes);
                fs.Flush();
                fs.Dispose();
            }
        }
        catch { try { fs?.Dispose(); } catch { } }

        double sec = sr > 0 ? frames / (double)sr : 0;
        return path != null ? (path, sec, dataBytes + 44) : null;
    }

    private static void WriteWavHeader(Stream s, int rate, uint dataBytes)
    {
        var h = new byte[44];
        Encoding.ASCII.GetBytes("RIFF").CopyTo(h, 0);
        BitConverter.GetBytes((uint)(36 + dataBytes)).CopyTo(h, 4);
        Encoding.ASCII.GetBytes("WAVEfmt ").CopyTo(h, 8);
        BitConverter.GetBytes(16).CopyTo(h, 16);
        BitConverter.GetBytes((short)1).CopyTo(h, 20);
        BitConverter.GetBytes((short)2).CopyTo(h, 22);
        BitConverter.GetBytes(rate).CopyTo(h, 24);
        BitConverter.GetBytes(rate * 4).CopyTo(h, 28);
        BitConverter.GetBytes((short)4).CopyTo(h, 32);
        BitConverter.GetBytes((short)16).CopyTo(h, 34);
        Encoding.ASCII.GetBytes("data").CopyTo(h, 36);
        BitConverter.GetBytes(dataBytes).CopyTo(h, 40);
        s.Write(h, 0, h.Length);
    }

    public void Dispose()
    {
        Stop();
        foreach (var kv in _streamSubs)
            try { kv.Value.Writer.TryComplete(); } catch { }
        _streamSubs.Clear();
    }
}
