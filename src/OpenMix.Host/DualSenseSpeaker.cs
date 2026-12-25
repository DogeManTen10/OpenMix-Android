using NAudio.CoreAudioApi;
using NAudio.Wave;

namespace OpenMix.Host;

/// <summary>
/// Routes crisp synthesized tactile SFX (card drops, vinyl scratches, DropMix chimes, DropHero clicks)
/// directly to the PS5 DualSense built-in USB speaker ("Speakers (Wireless Controller)" / "DualSense")
/// via WASAPI — zero extra audio files needed and safely no-ops when the pad is Bluetooth-only or disconnected.
/// </summary>
internal sealed class DualSenseSpeaker : IDisposable
{
    private readonly object _lock = new();
    private readonly List<Voice> _voices = new();
    private WasapiOut? _out;
    private int _sampleRate = 48000;
    private int _channels = 2;
    private bool _enabled = true;
    private long _lastScanMs;
    private bool _disposed;

    public bool Enabled
    {
        get { lock (_lock) return _enabled; }
        set
        {
            lock (_lock) _enabled = value;
            if (!value) CloseOutput();
        }
    }

    public bool Available { get { lock (_lock) return _out != null; } }

    public void PlayCardDrop(string cardType)
    {
        if (!EnsureReady()) return;
        float baseFreq = cardType switch
        {
            "Lead" => 880f,
            "Loop" => 659.25f,
            "Beat" => 523.25f,
            "Bass" => 329.63f,
            "Fx"   => 783.99f,
            "Wild" => 1046.5f,
            _      => 587.33f,
        };
        // Crisp tactile click + warm harmonic chime right in your hands
        AddVoice(VoiceKind.Click, 1900f, 380f, 0.032f, 0.55f);
        AddVoice(VoiceKind.Tone, baseFreq, baseFreq * 1.18f, 0.13f, 0.36f);
        if (cardType == "Wild")
        {
            AddVoice(VoiceKind.Tone, baseFreq * 1.25f, baseFreq * 1.5f, 0.17f, 0.28f, delaySec: 0.035f);
            AddVoice(VoiceKind.Tone, baseFreq * 1.5f, baseFreq * 2.0f, 0.20f, 0.24f, delaySec: 0.075f);
        }
    }

    public void PlayCardRemove()
    {
        if (!EnsureReady()) return;
        AddVoice(VoiceKind.Scratch, 1200f, 220f, 0.14f, 0.38f);
    }

    public void PlayDropMixRiser()
    {
        if (!EnsureReady()) return;
        // Rising harmonic sweep -> crisp peak chime
        AddVoice(VoiceKind.Sweep, 260f, 1320f, 0.95f, 0.30f);
        AddVoice(VoiceKind.Tone, 1046.5f, 1567.98f, 0.22f, 0.42f, delaySec: 0.96f);
    }

    public void PlayTick(float pitch = 950f, float gain = 0.28f)
    {
        if (!EnsureReady()) return;
        AddVoice(VoiceKind.Click, pitch, pitch * 0.45f, 0.025f, Math.Clamp(gain, 0.08f, 0.55f));
    }

    public void PlayKnockout()
    {
        if (!EnsureReady()) return;
        AddVoice(VoiceKind.Scratch, 900f, 95f, 0.22f, 0.50f);
        AddVoice(VoiceKind.Tone, 440f, 880f, 0.18f, 0.38f, delaySec: 0.05f);
    }

    private void AddVoice(VoiceKind kind, float f0, float f1, float durSec, float gain, float delaySec = 0f)
    {
        lock (_lock)
        {
            if (_voices.Count >= 12) _voices.RemoveAt(0);
            _voices.Add(new Voice
            {
                Kind = kind,
                F0 = f0,
                F1 = f1,
                TotalSamples = Math.Max(1, (int)(durSec * _sampleRate)),
                DelaySamples = Math.Max(0, (int)(delaySec * _sampleRate)),
                Gain = gain,
            });
        }
    }

    private bool EnsureReady()
    {
        lock (_lock)
        {
            if (_disposed || !_enabled) return false;
            if (_out != null) return true;
            long now = Environment.TickCount64;
            if (now - _lastScanMs < 3000) return false;
            _lastScanMs = now;
        }

        try
        {
            using var en = new MMDeviceEnumerator();
            MMDevice? dev = null;
            foreach (var d in en.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active))
            {
                string name = d.FriendlyName ?? "";
                if (name.Contains("DualSense", StringComparison.OrdinalIgnoreCase) ||
                    (name.Contains("Wireless Controller", StringComparison.OrdinalIgnoreCase) &&
                     !name.Contains("Xbox", StringComparison.OrdinalIgnoreCase)))
                {
                    dev = d;
                    break;
                }
                d.Dispose();
            }
            if (dev == null) return false;

            var fmt = dev.AudioClient.MixFormat;
            int sr = fmt.SampleRate;
            int ch = Math.Clamp(fmt.Channels, 1, 8);
            var provider = new SynthProvider(this, sr, ch);
            var wasapi = new WasapiOut(dev, AudioClientShareMode.Shared, useEventSync: false, latency: 45);
            wasapi.Init(provider);
            wasapi.Play();

            lock (_lock)
            {
                if (_disposed || !_enabled)
                {
                    try { wasapi.Stop(); wasapi.Dispose(); } catch { }
                    return false;
                }
                _sampleRate = sr;
                _channels = ch;
                _out = wasapi;
            }
            Console.WriteLine($"dualsense speaker: attached -> {dev.FriendlyName} ({sr}Hz, {ch}ch)");
            return true;
        }
        catch
        {
            return false;
        }
    }

    private void CloseOutput()
    {
        WasapiOut? o;
        lock (_lock)
        {
            o = _out;
            _out = null;
            _voices.Clear();
        }
        if (o != null)
        {
            try { o.Stop(); o.Dispose(); } catch { }
        }
    }

    private int Render(float[] buffer, int offset, int count, int sr, int ch)
    {
        Array.Clear(buffer, offset, count);
        int frames = count / ch;
        lock (_lock)
        {
            if (_voices.Count == 0) return count;
            for (int vIdx = _voices.Count - 1; vIdx >= 0; vIdx--)
            {
                var v = _voices[vIdx];
                for (int f = 0; f < frames; f++)
                {
                    if (v.DelaySamples > 0) { v.DelaySamples--; continue; }
                    if (v.Pos >= v.TotalSamples) break;
                    float t = (float)v.Pos / v.TotalSamples;
                    float freq = v.F0 + (v.F1 - v.F0) * t;
                    v.Phase += (2f * MathF.PI * freq) / sr;
                    float env = v.Kind switch
                    {
                        VoiceKind.Click => MathF.Pow(1f - t, 3.2f),
                        VoiceKind.Sweep => MathF.Sin(t * MathF.PI * 0.9f) * (0.35f + 0.65f * t),
                        _               => MathF.Min(1f, t * 18f) * MathF.Pow(1f - t, 1.8f),
                    };
                    float s = v.Kind switch
                    {
                        VoiceKind.Scratch => (MathF.Sin(v.Phase) * 0.6f + MathF.Sin(v.Phase * 2.7f) * 0.4f) * env * v.Gain,
                        VoiceKind.Click   => MathF.Sin(v.Phase) * env * v.Gain,
                        _                 => (MathF.Sin(v.Phase) * 0.78f + MathF.Sin(v.Phase * 2f) * 0.22f) * env * v.Gain,
                    };
                    int baseIdx = offset + f * ch;
                    if (ch >= 4)
                    {
                        // DualSense 4ch USB audio: ch 2 & 3 are the built-in controller speaker, ch 0 & 1 are 3.5mm jack
                        buffer[baseIdx + 2] = Math.Clamp(buffer[baseIdx + 2] + s, -0.95f, 0.95f);
                        buffer[baseIdx + 3] = Math.Clamp(buffer[baseIdx + 3] + s, -0.95f, 0.95f);
                        buffer[baseIdx + 0] = Math.Clamp(buffer[baseIdx + 0] + s * 0.35f, -0.95f, 0.95f);
                        buffer[baseIdx + 1] = Math.Clamp(buffer[baseIdx + 1] + s * 0.35f, -0.95f, 0.95f);
                    }
                    else
                    {
                        for (int c = 0; c < ch; c++)
                            buffer[baseIdx + c] = Math.Clamp(buffer[baseIdx + c] + s, -0.95f, 0.95f);
                    }
                    v.Pos++;
                }
                if (v.Pos >= v.TotalSamples) _voices.RemoveAt(vIdx);
            }
        }
        return count;
    }

    public void Dispose()
    {
        lock (_lock) _disposed = true;
        CloseOutput();
    }

    private enum VoiceKind { Click, Tone, Sweep, Scratch }

    private sealed class Voice
    {
        public VoiceKind Kind;
        public float F0, F1, Gain, Phase;
        public int TotalSamples, DelaySamples, Pos;
    }

    private sealed class SynthProvider : ISampleProvider
    {
        private readonly DualSenseSpeaker _owner;
        private readonly int _sr, _ch;
        public WaveFormat WaveFormat { get; }
        public SynthProvider(DualSenseSpeaker owner, int sr, int ch)
        {
            _owner = owner; _sr = sr; _ch = ch;
            WaveFormat = WaveFormat.CreateIeeeFloatWaveFormat(sr, ch);
        }
        public int Read(float[] buffer, int offset, int count) => _owner.Render(buffer, offset, count, _sr, _ch);
    }
}
