using System.Collections.Concurrent;
using System.Diagnostics;
using OpenMix.Cards;

namespace OpenMix.Audio;

/// <summary>What the mix needs to know about a card part to render it in tempo and key.</summary>
/// <param name="SongDir">audio_unpacked/&lt;AudioId&gt;/&lt;AudioId&gt;</param>
/// <param name="Part">arrangement to play: "beat","bass","lead","loop" (null = default)</param>
/// <param name="KeyRoot">card's native key root 0..11 (C=0), or -1 if keyless (drums, Wild beat part)</param>
/// <param name="Minor">card's native mode, or null</param>
/// <param name="Bpm">card's native tempo</param>
/// <param name="KeyShifts">the game's per-mix-key transposition table (C..B), if the card has one</param>
/// <param name="NumBars">content-DB loop length in bars (0 = take it from the MIDI)</param>
public sealed record CardAudio(string SongDir, string? Part, int KeyRoot, bool? Minor, double Bpm, int?[]? KeyShifts = null, int NumBars = 0)
{
    /// <summary>Semitones to move this part into the mix key: the
    /// card's own table when present, else the nearest shift in -6..+6 (a tritone goes up).</summary>
    public int TransposeTo(int? mixKey)
    {
        if (KeyRoot < 0 || mixKey is not int mk) return 0;
        if (KeyShifts is { Length: 12 } t && t[((mk % 12) + 12) % 12] is int v) return v;
        return MixEngine.Transpose(KeyRoot, mk);
    }
}

/// <summary>A scheduled mix transition (Wild card or the Freestyle DropMix button).</summary>
public sealed record MixTransition(
    double TargetBpm, int? TargetKey, bool? TargetMinor,
    float[]? Stinger,                                       // one-shot layer, rendered at the current tempo
    double EndBeat,                                         // transition_end, in beats from the start
    IReadOnlyList<(double Beat, double Length)> Stutters);  // stutter_<len> markers

/// <summary>
/// The mix on a beat clock, following the original's scheduling:
///  - parts loop in phase with the master timeline; a new part starts at the NEXT BAR, except the
///    first card into an empty mix, which restarts the timeline from bar 1;
///  - key/mode changes swap every part at the next bar (re-rendered in the background first);
///  - tempo changes act immediately (varispeed) while stretched loops render and swap in;
///  - Wild transitions start at the next bar: the outgoing mix's first 2 beats are captured and
///    re-triggered at the stutter markers, tempo ramps from beat 3 to the start of the last bar,
///    old parts stop after transition bar 1, and the whole mix restarts from bar 1 in the new key;
///  - levels: +3 dB for a new card's first 8 bars; a Lead in slot 1 alternates 0/âˆ’9 dB once a master loop
///    after its first 28; slots hit by the wheel are bitcrushed + low-passed until removed.
/// Thread-safe: the audio thread calls Read; everything else may be called from any thread.
/// </summary>
public sealed class MixEngine
{
    public const int MaxSlots = 10;
    public int SampleRate { get; }
    /// <summary>Optional real-time session recorder receiving final master stereo samples.</summary>
    public LiveRecorder? Recorder { get; set; }

    sealed class Voice
    {
        public required CardAudio Card;
        public int Slot;
        public float[]? Loop;
        public double LoopBeats = 128;                  // the part's loop length (Num Bars Ã— 4)
        public double[] Pickups = Array.Empty<double>(); // `pickup` markers, in beats
        public (double bpm, int? key, bool? minor) At;
        public string? RenderKey;
        public double StartBeat = double.MaxValue;     // master beat this part starts sounding
        public float Gain = 1f;
    }

    readonly object _lock = new();
    readonly SampleCache _cache = new();
    readonly Dictionary<int, Voice> _voices = new();        // key: slot*4 + part index
    readonly ConcurrentDictionary<string, Lazy<Rendered>> _rendered = new(StringComparer.OrdinalIgnoreCase);
    sealed record Rendered(float[] Loop, double LoopBeats, double[] Pickups, string RenderKey);
    public event Action<string>? Log;
    readonly double MasterBeats;                             // GameAudio.loopLengthInBars Ã— 4
    readonly int MasterBars;
    const double LookAhead = 100.0 / 480;                    // the original's audio's 100-tick look-ahead
    readonly List<(float[] data, double pos, bool bus, string? tag)> _shots = new();     // bus = through bus:/CardMusic (transition stingers)
    readonly Dictionary<int, float> _slotGain = new();
    readonly Dictionary<int, float> _partGain = new();

    readonly double _startBpm;                               // GameAudio.startingTempo
    double _renderedBpm; int? _rKey; bool? _rMinor;          // what Read plays
    double _tBpm; int? _tKey; bool? _tMinor;                 // what we want
    bool _hasMaster;
    double _playBpm, _beat;                                  // clock
    MixTransition? _tr; double _trStart, _trFromBpm; bool _trActive, _muteUntilSwap;
    readonly SemaphoreSlim _signal = new(0);
    Dictionary<int, Rendered>? _pending; (double, int?, bool?) _pendingAt; bool _pendingReady; double _swapAt = -1;

    /// <summary>Needs the imported GameAudio settings (<see cref="GameTables.Audio"/>); throws without them.</summary>
    public MixEngine(int sampleRate = 24000)
    {
        var a = GameTables.Audio ?? throw new InvalidOperationException($"the game's audio settings aren't imported ({GameTables.Error}); run setup again");
        MasterBars = a.LoopLengthInBars; MasterBeats = MasterBars * 4.0;
        _startBpm = _renderedBpm = _tBpm = _playBpm = a.StartingTempo;
        SampleRate = sampleRate; _bus = new MixBus(sampleRate);
        _chains = Enumerable.Range(0, MaxSlots).Select(_ => new SlotChain(sampleRate)).ToArray();
        _ = Task.Run(Worker);
    }

    // ---------------- state ----------------
    public double? MasterBpm { get { lock (_lock) return _hasMaster ? _tBpm : null; } }
    public int? MasterKey { get { lock (_lock) return _tKey; } }
    public bool? MasterMinor { get { lock (_lock) return _tMinor; } }
    public double PlayBpm { get { lock (_lock) return _playBpm; } }
    public double BeatPosition { get { lock (_lock) return _beat; } }
    public bool IsTransitioning { get { lock (_lock) return _trActive; } }
    public bool IsEmpty { get { lock (_lock) return _voices.Count == 0; } }
    /// <summary>True once a part in this slot has reached its start and is audible (for the board lights).</summary>
    public bool SlotSounding(int slot) { lock (_lock) return !_muteUntilSwap && _voices.Values.Any(v => v.Slot == slot && v.Loop != null && _beat >= v.StartBeat); }
    readonly float[] _uiEnv = new float[MaxSlots];
    readonly double[] _blkSum = new double[MaxSlots];

    public void GetSlotLevels(float[] dest)
    {
        if (dest == null || dest.Length == 0) return;
        int n = Math.Min(dest.Length, MaxSlots);
        lock (_lock)
        {
            for (int i = 0; i < n; i++)
                dest[i] = SlotSounding(i) ? _uiEnv[i] : 0f;
        }
    }
    /// <summary>Output buffer latency in seconds (MixPlayer's WaveOut DesiredLatency).</summary>
    public double OutputLatency { get; set; } = 0.15;
    public IReadOnlyCollection<int> ActiveSlots { get { lock (_lock) return _voices.Values.Select(v => v.Slot).Distinct().ToArray(); } }
    public int MasterLoopFrames { get { lock (_lock) return _voices.Values.Where(v => v.Loop != null).Select(v => v.Loop!.Length / 2).DefaultIfEmpty(0).Max(); } }

    /// <summary>Semitones from cardKey to masterKey, nearest in -6..+6 (tritone = +6).</summary>
    public static int Transpose(int cardKey, int? masterKey)
    {
        if (cardKey < 0 || masterKey is not int mk) return 0;
        int d = ((mk - cardKey) % 12 + 12) % 12;
        return d > 6 ? d - 12 : d;
    }

    double NextBar() => Math.Floor(_beat / 4 + 1e-9) * 4 + (_beat % 4 < 1e-6 ? 0 : 4);

    // ---------------- control ----------------

    public void SetMaster(double bpm, int? key, bool? minor)
    {
        lock (_lock)
        {
            _tBpm = bpm; _tKey = key; _tMinor = minor; _hasMaster = true;
            // Don't speed up loops rendered at the old tempo (that would shift their pitch): the new tempo
            // takes effect when the re-stretched loops swap in. Only an empty/unrendered mix changes now.
            if (!_trActive && !_voices.Values.Any(v => v.Loop != null)) _playBpm = bpm;
            InvalidatePending();
        }
        _signal.Release();
    }

    /// <summary>The first card into an empty mix restarts the timeline from bar 1.</summary>
    public void RestartTimeline() { lock (_lock) _beat = 0; }

    /// <summary>Snap the beat clock to an external host beat (seamless Phone ↔ Google TV audio handoff).</summary>
    public void SyncBeat(double targetBeat)
    {
        if (double.IsNaN(targetBeat) || double.IsInfinity(targetBeat) || targetBeat < 0) return;
        lock (_lock)
        {
            _beat = targetBeat;
            foreach (var v in _voices.Values)
                if (v.Loop != null && v.StartBeat > targetBeat) v.StartBeat = targetBeat;
        }
    }

    public void SetCard(int slot, CardAudio card) => SetCard(slot, new[] { card });

    /// <summary>Put a card in a slot; a Wild in a two-colour slot passes both parts.</summary>
    public void SetCard(int slot, IReadOnlyList<CardAudio> parts)
    {
        lock (_lock)
        {
            if (!_hasMaster && parts.Count > 0) { _tBpm = _playBpm = _renderedBpm = parts[0].Bpm > 0 ? parts[0].Bpm : _startBpm; _hasMaster = true; }
            foreach (var k in _voices.Keys.Where(k => k / 4 == slot).ToList()) _voices.Remove(k);
            for (int i = 0; i < parts.Count && i < 4; i++) _voices[slot * 4 + i] = new Voice { Card = parts[i], Slot = slot };
            if (slot == 0) _duckOn = false;                            // a new lead starts its bar count over
            InvalidatePending();
        }
        _signal.Release();
    }

    public void SetCard(int slot, string songDir, double gain = 1.0)
    {
        var song = MidiSong.Load(songDir);
        SetCard(slot, new CardAudio(songDir, null, -1, null, song.Bpm));
    }

    /// <summary>Settings → MUSIC VOLUME (0..1), applied to every card part.</summary>
    public float MusicGain { get; set; } = 1f;

    /// <summary>Extra vocal/lead presence gain (linear, e.g. 1.0 = 0 dB, 1.26 = +2 dB, 1.58 = +4 dB, 2.0 = +6 dB)
    /// applied to Lead parts and Slot 1 so vocals stay loud and clear over Beats, Bass, and Loops.</summary>
    public float VocalBoostGain { get; set; } = 1.26f;

    // Tactile Subwoofer Sub-Bass EQ: deep 78 Hz low-shelf + gentle 210 Hz anti-mud dip + headroom guard
    // so under-seat subwoofers hit hard without muddying or overpowering vocals and melody.
    double _bassBoostDb;
    MixBus.Biquad? _subShelf;
    MixBus.Biquad? _subDeMud;
    double _subHeadroom = 1.0;

    public double BassBoostDb
    {
        get { lock (_lock) return _bassBoostDb; }
        set
        {
            double clamped = Math.Clamp(value, 0.0, 12.0);
            lock (_lock)
            {
                if (Math.Abs(clamped - _bassBoostDb) < 0.05) return;
                _bassBoostDb = clamped;
                if (clamped < 0.1)
                {
                    _subShelf = null;
                    _subDeMud = null;
                    _subHeadroom = 1.0;
                }
                else
                {
                    _subShelf = MixBus.Biquad.Shelf(SampleRate, 78.0, clamped, high: false);
                    _subDeMud = MixBus.Biquad.Peaking(SampleRate, 210.0, 0.9, -clamped * 0.22);
                    _subHeadroom = Math.Pow(10.0, -clamped * 0.08 / 20.0);
                }
            }
        }
    }

    // per-slot loudness meter for the board lights (sum of squares since the last Take)
    readonly double[] _lvlSum = new double[MaxSlots]; readonly double[] _lvlPeak = new double[MaxSlots]; long _lvlFrames;

    /// <summary>RMS and peak of each slot's output (after slot gain) since the last call, then reset.</summary>
    public (float[] rms, float[] peak) TakeSlotLevels()
    {
        lock (_lock)
        {
            var rms = new float[MaxSlots]; var peak = new float[MaxSlots];
            for (int i = 0; i < MaxSlots; i++)
            {
                rms[i] = _lvlFrames > 0 ? (float)Math.Sqrt(_lvlSum[i] / (2.0 * _lvlFrames)) : 0;
                peak[i] = (float)_lvlPeak[i]; _lvlSum[i] = 0; _lvlPeak[i] = 0;
            }
            _lvlFrames = 0;
            return (rms, peak);
        }
    }

    public void SetSlotGainDb(int slot, double db) { lock (_lock) _slotGain[slot] = (float)Math.Pow(10, db / 20); }
    public void SetSlotPartGainDb(int slot, int part, double db) { lock (_lock) _partGain[slot * 4 + part] = (float)Math.Pow(10, db / 20); }
    public void ClearSlotPartGains(int slot) { lock (_lock) { for (int i = 0; i < 4; i++) _partGain.Remove(slot * 4 + i); } }
    /// <summary>SlotVolumeControl marks a slot "manual" once the player sets it: auto-ducking leaves it alone.</summary>
    public void SetSlotManual(int slot, bool manual) { lock (_lock) if ((uint)slot < MaxSlots) _slotManual[slot] = manual; }
    readonly bool[] _slotManual = new bool[MaxSlots];

    // ---- lead auto-duck (Â§3.3): crossing master bar loopLengthInBarsâˆ’2, a slot-1 Lead that has played
    // â‰¥ loopLengthInBarsâˆ’4 bars toggles 0 â†” -9 dB with a 2 s ramp (the dB and ramp are the original's code constants) ----
    bool _duckOn; double _duckDb; float _duckGain = 1; long _lastMasterBar = -1;
    void LeadDuckTick()
    {
        long mb = (long)Math.Floor(_beat / 4);
        if (mb != _lastMasterBar)
        {
            if (_lastMasterBar >= 0 && ((mb % MasterBars) + MasterBars) % MasterBars == MasterBars - 2 && !_slotManual[0])
            {
                var lead = _voices.Values.FirstOrDefault(v => v.Slot == 0 && v.Card.Part == "lead" && v.Loop != null);
                if (lead != null && (_beat - lead.StartBeat) / 4 >= MasterBars - 4) _duckOn = !_duckOn;
            }
            _lastMasterBar = mb;
        }
        if (_slotManual[0] || !BoostEnabled) _duckOn = false;
        double target = _duckOn ? -3 : 0;
        if (_duckDb != target)
        {
            double stepDb = 3.0 / (2 * SampleRate);
            _duckDb = _duckDb < target ? Math.Min(target, _duckDb + stepDb) : Math.Max(target, _duckDb - stepDb);
            _duckGain = (float)Math.Pow(10, _duckDb / 20);
        }
    }

    /// <summary>Wheel/FX "silenced" slot: the imported silence effect until the card is removed.</summary>
    public void SetSlotSilenced(int slot, bool on)
    {   // ClashConfig.silenceMusicEffect (imported) on the slot's DSP until the card is removed
        if ((uint)slot >= MaxSlots) return;
        lock (_lock)
        {
            if (on && _silId[slot] == 0 && GameTables.SilenceMusicEffect is string sil && SlotFxPresets.All.TryGetValue(sil, out var pr))
                _silId[slot] = AddSlotEffectUnlocked(slot, pr.fx);
            else if (!on && _silId[slot] != 0) { RemoveSlotEffectUnlocked(_silId[slot]); _silId[slot] = 0; }
        }
    }

    // ---- per-slot music effects (SlotFx.cs) ----
    SlotChain[] _chains = null!;
    readonly int[] _silId = new int[MaxSlots];
    readonly double[] _fsL = new double[MaxSlots], _fsR = new double[MaxSlots];
    int _fxSeq;
    /// <summary>Activate an effect on a slot; returns its id. Delay time is fixed from the tempo now (60/bpm Ã— beatDelay).</summary>
    public int AddSlotEffect(int slot, SlotFxParams fx) { lock (_lock) return AddSlotEffectUnlocked(slot, fx); }
    public void RemoveSlotEffect(int id) { lock (_lock) RemoveSlotEffectUnlocked(id); }
    /// <summary>CardPlayer.SetEffects(0): a new card on the slot drops every effect on it (FxSilenced is re-set by the caller).</summary>
    public void ClearSlotEffects(int slot)
    {
        if ((uint)slot >= MaxSlots) return;
        lock (_lock) { _chains[slot].Active.Clear(); _chains[slot].Recompute(); _silId[slot] = 0; }
    }
    public bool SlotHasEffects(int slot) { lock (_lock) return (uint)slot < MaxSlots && _chains[slot].Any; }
    int AddSlotEffectUnlocked(int slot, SlotFxParams fx)
    {
        int id = ++_fxSeq;
        double ds = fx.Delay is var (bd, _, _, _) ? 60.0 / Math.Max(1, _playBpm) * bd : 0;
        _chains[slot].Active.Add((id, fx, ds)); _chains[slot].Recompute();
        return id;
    }
    void RemoveSlotEffectUnlocked(int id)
    {
        foreach (var c in _chains) if (c.Active.RemoveAll(x => x.id == id) > 0) c.Recompute();
    }

    public void ClearCard(int slot)
    {
        lock (_lock) { foreach (var k in _voices.Keys.Where(k => k / 4 == slot).ToList()) _voices.Remove(k); InvalidatePending(); }
    }

    public void ClearAll()
    {
        lock (_lock)
        {
            _voices.Clear(); _shots.Clear(); _tr = null; _trActive = false; _muteUntilSwap = false; _beat = 0; _hasMaster = false; InvalidatePending();
            foreach (var c in _chains) { c.Active.Clear(); c.Recompute(); } Array.Clear(_silId);
        }
    }

    /// <summary>Begin a transition at the next bar.</summary>
    public void StartTransition(MixTransition t)
    {
        lock (_lock)
        {
            StartTransitionUnlocked(t);
        }
        _signal.Release();
    }

    /// <summary>Atomically replace a slot with the Wild card's parts and start its transition at the next bar.</summary>
    public void StartTransitionWithCard(int slot, IReadOnlyList<CardAudio> parts, MixTransition t)
    {
        lock (_lock)
        {
            foreach (var k in _voices.Keys.Where(k => k / 4 == slot).ToList()) _voices.Remove(k);
            for (int i = 0; i < parts.Count && i < 4; i++) _voices[slot * 4 + i] = new Voice { Card = parts[i], Slot = slot };
            if (slot == 0) _duckOn = false;
            StartTransitionUnlocked(t);
        }
        _signal.Release();
    }

    void StartTransitionUnlocked(MixTransition t)
    {
        _tr = t; _trActive = true;
        _trStart = NextBar();
        _trFromBpm = _playBpm;
        _tBpm = t.TargetBpm; _tKey = t.TargetKey ?? _tKey; _tMinor = t.TargetMinor ?? _tMinor; _hasMaster = true;
        if (t.Stinger != null) _shots.Add((t.Stinger, -(_trStart - _beat) * 60.0 / Math.Max(1, _playBpm) * SampleRate, true, null));
        InvalidatePending();
    }

    /// <summary>Layer a one-shot (interleaved stereo at <see cref="SampleRate"/>) over the mix now.</summary>
    public void PlayOneShot(float[] stereo) { lock (_lock) _shots.Add((stereo, 0, false, null)); }

    /// <summary>Beats from now to the next multiple of div beats (0.25 = 16th, 1 = beat, 4 = bar).</summary>
    public double BeatsToNext(double div)
    {
        lock (_lock) { double n = Math.Ceiling(_beat / div - 1e-9) * div; return Math.Max(0, n - _beat); }
    }

    /// <summary>Layer a one-shot on the master bus (SFX / QueueStingers) after delayBeats.</summary>
    public void PlayOneShotAt(float[] stereo, double delayBeats, string? tag = null)
    {
        lock (_lock) _shots.Add((stereo, -delayBeats * 60.0 / Math.Max(1, _playBpm) * SampleRate, false, tag));
    }

    /// <summary>Layer a one-shot that starts at an absolute master beat. If the render arrives after that
    /// beat, it joins part-way in, so it stays in sync instead of starting late.</summary>
    public void PlayOneShotAtBeat(float[] stereo, double beat, string? tag = null)
    {
        lock (_lock) _shots.Add((stereo, (_beat - beat) * 60.0 / Math.Max(1, _playBpm) * SampleRate, false, tag));
    }

    /// <summary>A one-shot on the master bus after <paramref name="seconds"/> (announcer / crowd timelines).</summary>
    public void PlayOneShotIn(float[] stereo, double seconds, string? tag = null)
    { lock (_lock) _shots.Add((stereo, -seconds * SampleRate, false, tag)); }

    // looping beds (Crowd/amb_loop, crowd_loop_main tracks, chant): master bus, smoothed gain
    sealed class Loop { public required float[] Data; public int Start, End; public double Pos; public float Gain, Target; }
    readonly Dictionary<string, Loop> _loops = new();
    public void SetLoop(string id, float[] stereo, double loopStartSec, double loopEndSec, float gain, bool fadeIn = true)
    {
        lock (_lock)
        {
            int frames = stereo.Length / 2;
            int st = (int)Math.Clamp(loopStartSec * SampleRate, 0, frames - 1), en = (int)Math.Clamp(loopEndSec * SampleRate, st + 1, frames);
            if (_loops.TryGetValue(id, out var cur) && ReferenceEquals(cur.Data, stereo)) { cur.Target = gain; return; }
            _loops[id] = new Loop { Data = stereo, Start = st, End = en, Gain = fadeIn ? 0 : gain, Target = gain };
        }
    }
    public void SetLoopGain(string id, float gain) { lock (_lock) if (_loops.TryGetValue(id, out var l)) l.Target = gain; }
    public void StopLoop(string id) { lock (_lock) if (_loops.TryGetValue(id, out var l)) l.Target = -1; }   // fade out, then drop
    public bool HasLoop(string id) { lock (_lock) return _loops.ContainsKey(id); }

    /// <summary>Stop (and cancel pending) one-shots with this tag, e.g. spin-up when spin-down starts.</summary>
    public void StopShots(string tag) { lock (_lock) _shots.RemoveAll(x => x.tag == tag); }

    // card-music fades (the original's audio slot volumes at game over): scheduled at a master beat, linear in dB
    readonly List<(double beat, double db, double secs)> _fades = new();
    double _fadeDb, _fadeFrom, _fadeTo, _fadeLeft, _fadeLen;
    public void ScheduleMusicFade(double inBeats, double toDb, double seconds)
    { lock (_lock) { _fades.Add((_beat + inBeats, toDb, seconds)); _fades.Sort((a, b) => a.beat.CompareTo(b.beat)); } }
    float MusicFadeGain()
    {
        while (_fades.Count > 0 && _beat >= _fades[0].beat)
        {
            (_, _fadeTo, _fadeLen) = _fades[0]; _fades.RemoveAt(0);
            _fadeFrom = _fadeDb; _fadeLeft = Math.Max(1, _fadeLen * SampleRate); _fadeLen = _fadeLeft;
        }
        if (_fadeLeft > 0) { _fadeLeft--; _fadeDb = _fadeTo + (_fadeFrom - _fadeTo) * (_fadeLeft / _fadeLen); }
        return _fadeDb == 0 ? 1f : (float)Math.Pow(10, _fadeDb / 20);
    }

    /// <summary>One note-on through a Fusion patch, no note-off (samples ring to their end): every zone the
    /// patch's layer mode selects, pitched by note minus root unless unpitched, zone + patch volume.</summary>
    public float[] RenderPatchNote(string fusionPath, int note, int velocity = 127)
    {
        var patch = FusionPatch.Load(fusionPath);
        var zones = patch.SelectZones(note, velocity, Random.Shared);
        var parts = new List<float[]>();
        foreach (var z in zones)
        {
            PcmSample smp;
            try { smp = _cache.Load(z.SamplePath); } catch { continue; }
            double semis = (z.Unpitched ? 0 : note - z.RootNote) + z.FineTuneCents / 100.0;
            double step = smp.SampleRate / (double)SampleRate * Math.Pow(2, semis / 12.0);
            double gain = Math.Pow(10, (z.VolumeDb + patch.VolumeDb) / 20.0) * (z.VelocityToVolume ? velocity / 127.0 : 1);
            int n = (int)(smp.Frames / step);
            var buf = new float[n * 2];
            for (int f = 0; f < n; f++)
            {
                double sp = f * step; int i = (int)sp; double t = sp - i;
                float l0 = 0, r0 = 0, l1 = 0, r1 = 0;
                smp.MixFrame(i, gain, z.PanRight, ref l0, ref r0); smp.MixFrame(i + 1, gain, z.PanRight, ref l1, ref r1);
                buf[f * 2] = (float)(l0 + (l1 - l0) * t); buf[f * 2 + 1] = (float)(r0 + (r1 - r0) * t);
            }
            parts.Add(buf);
        }
        var outBuf = new float[parts.Count == 0 ? 0 : parts.Max(b => b.Length)];
        foreach (var b in parts) for (int i = 0; i < b.Length; i++) outBuf[i] += b[i];
        return outBuf;
    }

    public PcmSample LoadProcessed(string path, double semitones) => _cache.Processed(path, SampleRate, 1, semitones);

    public (float[] data, MidiSong song) RenderStinger(string dir, double bpm, string? variant = null, int transpose = 0)
    {
        var song = MidiSong.Load(dir, null, null, variant);
        float[] data = CardSynth.Render(song, _cache, SampleRate, out _, bpm, transpose, wrap: false);
        return (data, song);
    }

    /// <summary>Render a transition stinger following the exact beat-to-time BPM ramp from <paramref name="fromBpm"/>
    /// to <paramref name="toBpm"/> so every stutter hit and the final end impact land in sync with <c>transition_end</c>.</summary>
    public (float[] data, double endBeat, List<(double Beat, double Length)> stutters, MidiSong song)
        RenderTransitionStinger(string dir, double fromBpm, double toBpm, string? variant = null, int transpose = 0)
    {
        var song = MidiSong.Load(dir, null, null, variant);
        double endBeat = 16;
        var stutters = new List<(double Beat, double Length)>();
        foreach (var (tick, text) in song.Markers)
        {
            double beat = song.TickToBeats(tick);
            if (text.Equals("transition_end", StringComparison.OrdinalIgnoreCase)) endBeat = beat;
            else if (text.StartsWith("stutter_", StringComparison.OrdinalIgnoreCase))
            {
                double len = text[8..].ToLowerInvariant() switch
                {
                    "1n" => 4, "2n" => 2, "4n" => 1, "8n" => 0.5, "16n" => 0.25, "32n" => 0.125,
                    "4nt" => 2.0 / 3, "8nt" => 1.0 / 3, "16nt" => 1.0 / 6, _ => 1
                };
                stutters.Add((beat, len));
            }
        }
        stutters.Sort((a, b) => a.Beat.CompareTo(b.Beat));
        float[] data = CardSynth.Render(
            song, _cache, SampleRate, out _, toBpm, transpose, wrap: false,
            beatToSeconds: b => CardSynth.TransitionBeatToSeconds(b, fromBpm, toBpm, endBeat),
            overrideEndBeat: endBeat);
        return (data, endBeat, stutters, song);
    }

    void InvalidatePending() { _pending = null; _pendingReady = false; _swapAt = -1; }

    // ---------------- background rendering ----------------

    async Task Worker()
    {
        while (true)
        {
            try
            {
                await _signal.WaitAsync();
                while (_signal.CurrentCount > 0) await _signal.WaitAsync();
                for (int guard = 0; guard < 8; guard++)
            {
                (double bpm, int? key, bool? minor) target;
                List<(int id, Voice v)> snapshot;
                bool trActive;
                bool muteWait;
                lock (_lock)
                {
                    target = (_tBpm, _tKey, _tMinor);
                    trActive = _trActive;
                    muteWait = _muteUntilSwap;
                    snapshot = _voices.Select(kv => (kv.Key, kv.Value)).ToList();
                }
                if (snapshot.Count == 0) break;

                var todo = new List<(int id, Voice v)>();
                bool anyPlaying = false;
                bool anyExistingChanged = false;
                foreach (var (id, v) in snapshot)
                {
                    bool hasLoop = v.Loop != null;
                    if (hasLoop) anyPlaying = true;
                    string? rk = null;
                    try { rk = ResolveRenderKey(v.Card, target, v.Slot == 0).cacheKey; } catch { }
                    bool unchanged = hasLoop && rk != null && string.Equals(v.RenderKey, rk, StringComparison.OrdinalIgnoreCase);
                    if (!unchanged)
                    {
                        todo.Add((id, v));
                        if (hasLoop) anyExistingChanged = true;
                    }
                }
                if (todo.Count == 0)
                {
                    lock (_lock)
                    {
                        if ((_tBpm, _tKey, _tMinor) == target)
                        {
                            foreach (var (_, v) in snapshot)
                            {
                                v.At = target;
                                if (v.Loop != null && (_muteUntilSwap || v.StartBeat > _beat))
                                    v.StartBeat = _muteUntilSwap ? 0 : Math.Min(v.StartBeat, _beat);
                            }
                            _renderedBpm = target.bpm; _rKey = target.key; _rMinor = target.minor;
                            if (!_trActive)
                            {
                                _muteUntilSwap = false;
                                _playBpm = target.bpm;
                            }
                        }
                    }
                    break;
                }

                bool swapAll = anyPlaying && (anyExistingChanged || trActive || muteWait);
                if (!anyPlaying)
                {
                    lock (_lock)
                    {
                        if (!_voices.Values.Any(v => v.Loop != null))
                        { _renderedBpm = target.bpm; _rKey = target.key; _rMinor = target.minor; }
                    }
                }

                var results = new Dictionary<int, Rendered>();
                var resultsLock = new object();
                if (todo.Count == 1)
                {
                    var (id, v) = todo[0];
                    Rendered rr;
                    try { rr = RenderFor(v.Card, target, v.Slot == 0); }
                    catch (Exception ex) { string m = $"mix: render failed for {Path.GetFileName(v.Card.SongDir)}: {ex.GetType().Name}: {ex.Message}"; Console.WriteLine(m); Log?.Invoke(m); rr = new Rendered(new float[2], 4, Array.Empty<double>(), ""); }
                    results[id] = rr;
                }
                else
                {
                    int maxPar = Math.Max(1, Math.Min(todo.Count, Math.Max(2, Environment.ProcessorCount / 2)));
                    using var sem = new SemaphoreSlim(maxPar);
                    await Task.WhenAll(todo.Select(item => Task.Run(async () =>
                    {
                        await sem.WaitAsync();
                        var prevPri = Thread.CurrentThread.Priority;
                        try
                        {
                            try { Thread.CurrentThread.Priority = ThreadPriority.BelowNormal; } catch { }
                            var (id, v) = item;
                            Rendered rr;
                            try { rr = RenderFor(v.Card, target, v.Slot == 0); }
                            catch (Exception ex) { string m = $"mix: render failed for {Path.GetFileName(v.Card.SongDir)}: {ex.GetType().Name}: {ex.Message}"; Console.WriteLine(m); Log?.Invoke(m); rr = new Rendered(new float[2], 4, Array.Empty<double>(), ""); }
                            lock (resultsLock) results[id] = rr;
                        }
                        finally
                        {
                            try { Thread.CurrentThread.Priority = prevPri; } catch { }
                            sem.Release();
                        }
                    })));
                }

                lock (_lock)
                {
                    if ((_tBpm, _tKey, _tMinor) != target) continue;
                    if (!swapAll)
                    {
                        bool nowPlaying = _voices.Values.Any(v => v.Loop != null);
                        var joined = new List<Voice>();
                        foreach (var (id, rr) in results)
                            if (_voices.TryGetValue(id, out var v) && todo.Any(t => t.id == id && ReferenceEquals(t.v, v)))
                            {
                                v.Loop = rr.Loop; v.LoopBeats = rr.LoopBeats; v.Pickups = rr.Pickups; v.RenderKey = rr.RenderKey; v.At = target; joined.Add(v);
                            }
                        foreach (var v in _voices.Values)
                            if (v.Loop != null)
                            {
                                if (v.At != target) v.At = target;
                                if (_muteUntilSwap || v.StartBeat > _beat) v.StartBeat = _muteUntilSwap ? 0 : Math.Min(v.StartBeat, _beat);
                            }
                        if (nowPlaying)
                        {
                            foreach (var v in joined)
                            {
                                double jb = JoinBeat(v);
                                v.StartBeat = Math.Min(jb, _beat + 0.25);
                            }
                        }
                        else
                        {
                            var starts = joined.Select(FirstCardStart).ToList();
                            double first = starts.Count > 0 ? Math.Min(0, starts.Min()) : 0;
                            for (int k = 0; k < joined.Count; k++) joined[k].StartBeat = first;
                            _beat = first;
                        }
                        foreach (var v in joined) Boosted(v);
                        _renderedBpm = target.bpm; _rKey = target.key; _rMinor = target.minor;
                        if (!_trActive) { _muteUntilSwap = false; _playBpm = target.bpm; }
                    }
                    else
                    {
                        _pending = results; _pendingAt = target; _pendingReady = true;
                        _swapAt = _trActive ? Math.Max(_swapAt, _trStart + _tr!.EndBeat) : _beat;
                    }
                }
            }
            }
            catch (Exception ex)
            {
                Log?.Invoke($"mix: worker error: {ex.GetType().Name}: {ex.Message}");
                try { await Task.Delay(100); } catch { }
            }
        }
    }

    // call under lock
    void SwapPending(bool restart)
    {
        if (!_pendingReady || _pending == null) return;
        if (restart) _beat = 0;
        foreach (var (id, rr) in _pending)
            if (_voices.TryGetValue(id, out var v))
            {
                bool isNew = v.Loop == null;
                v.Loop = rr.Loop; v.LoopBeats = rr.LoopBeats; v.Pickups = rr.Pickups; v.RenderKey = rr.RenderKey; v.At = _pendingAt;
                if (restart || isNew || v.StartBeat > _beat) v.StartBeat = restart ? 0 : Math.Min(v.StartBeat, _beat);
                if (isNew && !restart) Boosted(v);
            }
        foreach (var (id, v) in _voices)
            if (v.Loop != null && !_pending.ContainsKey(id))
            {
                v.At = _pendingAt;
                if (restart || v.StartBeat > _beat) v.StartBeat = restart ? 0 : Math.Min(v.StartBeat, _beat);
            }
        (_renderedBpm, _rKey, _rMinor) = _pendingAt;
        _pending = null; _pendingReady = false; _swapAt = -1; _muteUntilSwap = false;
        if (!_trActive) _playBpm = _renderedBpm;
        if (_voices.Values.Any(v => v.Loop == null || v.At != (_tBpm, _tKey, _tMinor))) _signal.Release();
    }

    // call under lock. Look one bar ahead (from now + 100 ticks) in the part's
    // own loop for a `pickup` marker; if found the part starts there (before the downbeat), else at the next bar.
    double JoinBeat(Voice v)
    {
        double pos = _beat + LookAhead, lb = v.LoopBeats;
        double inPart = ((pos % lb) + lb) % lb;
        double best = double.MaxValue;
        foreach (double p in v.Pickups)
            foreach (double q in new[] { p, p + lb })                       // window may cross the loop end
                if (q >= inPart && q < inPart + 4) best = Math.Min(best, pos - inPart + q);
        if (best < double.MaxValue) return best;
        double nextBeat = Math.Ceiling((_beat + LookAhead) - 1e-9);
        return Math.Max(_beat + LookAhead, nextBeat);
    }

    // Empty mix: the game searches the part's LAST bar (master bar 31) for a pickup and restarts the
    // timeline just before it, so the first card's anacrusis is heard. 0 = start at bar 1.
    double FirstCardStart(Voice v)
    {
        double pos = MasterBeats - 4, inPart = pos % v.LoopBeats;
        double best = double.MaxValue;
        foreach (double p in v.Pickups) if (p >= inPart && p < inPart + 4) best = Math.Min(best, pos - inPart + p);
        return best < double.MaxValue ? best : 0;
    }

    static (string variant, int tr, bool? minor, string cacheKey) ResolveRenderKey(CardAudio card, (double bpm, int? key, bool? minor) at, bool slot0)
    {
        bool? minor = at.minor ?? card.Minor;
        string variant = File.Exists(card.SongDir) ? "custom" : MidiSong.PickVariant(card.SongDir, card.Part, minor);
        int tr = card.TransposeTo(at.key);
        string cacheKey = $"{card.SongDir}|{variant}|{at.bpm:0.00}|{tr}|{slot0}";
        return (variant, tr, minor, cacheKey);
    }

    /// <summary>Render a single custom transition .ogg/.wav file into a stinger with DropMix-style stutter markers.</summary>
    public (float[] data, double endBeat, List<(double beat, double len)> stutters) RenderCustomTransitionFile(string filePath, double fromBpm, double toBpm)
    {
        var raw = _cache.Load(filePath);
        double avgBpm = Math.Max(40.0, 0.5 * (fromBpm + toBpm));
        double durSec = raw.Frames / (double)Math.Max(1, raw.SampleRate);
        int bars = Math.Clamp((int)Math.Round(durSec * avgBpm / 240.0), 1, 4);
        double endBeat = Math.Max(8.0, bars * 4.0);

        double targetDurSec = endBeat * 60.0 / avgBpm;
        double stretch = targetDurSec / Math.Max(0.1, durSec);
        var proc = _cache.Processed(filePath, SampleRate, Math.Clamp(stretch, 0.5, 2.0), 0);

        int frames = Math.Max(1, proc.Frames);
        var stereo = new float[frames * 2];
        if (proc.Channels == 2)
        {
            Array.Copy(proc.Data, stereo, frames * 2);
        }
        else if (proc.Channels > 2)
        {
            for (int i = 0; i < frames; i++)
            {
                stereo[i * 2] = proc.Data[i * proc.Channels];
                stereo[i * 2 + 1] = proc.Data[i * proc.Channels + 1];
            }
        }
        else if (proc.Channels > 0)
        {
            for (int i = 0; i < frames; i++)
            {
                float v = proc.Data[i];
                stereo[i * 2] = v;
                stereo[i * 2 + 1] = v;
            }
        }
        var stutters = new List<(double, double)> { (0.0, 1.0), (1.0, 1.0), (2.0, 0.5), (2.5, 0.5), (3.0, 0.5), (3.5, 0.5) };
        return (stereo, endBeat, stutters);
    }

    Rendered RenderCustomAudioFile(CardAudio card, (double bpm, int? key, bool? minor) at, int transpose)
    {
        var raw = _cache.Load(card.SongDir);
        double nativeBpm = card.Bpm > 0 ? card.Bpm : at.bpm;
        double durSec = raw.Frames / (double)Math.Max(1, raw.SampleRate);
        int bars = card.NumBars > 0 ? card.NumBars : Math.Clamp((int)Math.Round(durSec * nativeBpm / 240.0), 1, 32);
        if (card.NumBars <= 0 && bars >= 4) bars = Math.Max(4, ((bars + 2) / 4) * 4);
        double loopBeats = bars * 4.0;

        double tempoStretch = nativeBpm / Math.Max(1.0, at.bpm);
        var proc = _cache.Processed(card.SongDir, SampleRate, tempoStretch, transpose);

        int wantFrames = Math.Max(1, (int)Math.Round(loopBeats * 60.0 / Math.Max(1.0, at.bpm) * SampleRate));
        var loop = new float[wantFrames * 2];
        int copyFrames = Math.Min(wantFrames, proc.Frames);
        if (proc.Channels == 2)
        {
            Array.Copy(proc.Data, loop, copyFrames * 2);
        }
        else if (proc.Channels > 2)
        {
            for (int i = 0; i < copyFrames; i++)
            {
                loop[i * 2] = proc.Data[i * proc.Channels];
                loop[i * 2 + 1] = proc.Data[i * proc.Channels + 1];
            }
        }
        else if (proc.Channels > 0)
        {
            for (int i = 0; i < copyFrames; i++)
            {
                float v = proc.Data[i];
                loop[i * 2] = v;
                loop[i * 2 + 1] = v;
            }
        }
        // Auto-level quiet custom stems (e.g., isolated vocal stems) up to a healthy peak without clipping.
        float peak = 0f;
        for (int i = 0; i < copyFrames * 2; i++)
        {
            float a = Math.Abs(loop[i]);
            if (a > peak) peak = a;
        }
        if (peak > 0.004f && peak < 0.80f)
        {
            float norm = Math.Min(5.0f, 0.88f / peak);
            for (int i = 0; i < copyFrames * 2; i++) loop[i] *= norm;
        }
        return new Rendered(loop, loopBeats, Array.Empty<double>(), $"{card.SongDir}|custom|{at.bpm:0.00}|{transpose}");
    }

    Rendered RenderFor(CardAudio card, (double bpm, int? key, bool? minor) at, bool slot0 = false)
    {
        var (variant, tr, minor, cacheKey) = ResolveRenderKey(card, at, slot0);
        bool hit = _rendered.ContainsKey(cacheKey);
        var sw = Stopwatch.StartNew();
        var lazy = _rendered.GetOrAdd(cacheKey, _key => new Lazy<Rendered>(() =>
        {
            if (File.Exists(card.SongDir))
                return RenderCustomAudioFile(card, at, tr);
            var song = MidiSong.Load(card.SongDir, card.Part, minor, variant);
            song.FitLoop(card.NumBars);
            var loop = CardSynth.Render(song, _cache, SampleRate, out _, at.bpm, tr, allowFormant: false);   // dontAllowMaintainFormant = slot != 0
            return new Rendered(loop, song.LoopBars * 4.0, song.PickupBeats.Where(b => b < song.LoopBars * 4.0).Distinct().OrderBy(b => b).ToArray(), cacheKey);
        }, LazyThreadSafetyMode.ExecutionAndPublication));
        Rendered r;
        try { r = lazy.Value; }
        catch
        {
            _rendered.TryRemove(KeyValuePair.Create(cacheKey, lazy));
            throw;
        }
        if (_rendered.Count > 36)
            foreach (var oldKey in _rendered.Keys.Take(16)) _rendered.TryRemove(oldKey, out _);
        sw.Stop();
        Log?.Invoke($"mix: render {variant} ({(hit ? "cache" : $"{sw.ElapsedMilliseconds}ms")}, bpm={at.bpm:0.#}, tr={tr:+#;-#;0})");
        return r;
    }

    // ---------------- audio thread ----------------

    static readonly float Boost = (float)Math.Pow(10, 3 / 20.0), Duck = (float)Math.Pow(10, -9 / 20.0);
    readonly MixBus _bus;
    // New-play boost (the original's audio): only the newest card's slot, +3 dB ramped over 1 s from when
    // its parts start, held > 8 bars, then back to 0 dB over 1 s. Not re-triggered by transitions/replays.
    int _boostSlot = -1; double _boostBeat;
    /// <summary>False while the Freestyle key/tempo panel is open (StudioModeControls.IsOpen).</summary>
    public bool BoostEnabled { get; set; } = true;
    void Boosted(Voice v) { if (BoostEnabled) { _boostSlot = v.Slot; _boostBeat = v.StartBeat; } }
    float BoostGain(int slot)
    {
        if (slot != _boostSlot) return 1f;
        double secs = (_beat - _boostBeat) * 60 / Math.Max(1, _playBpm), bars = (_beat - _boostBeat) / 4;
        double up = Math.Clamp(secs, 0, 1);
        double down = bars <= 8 ? 1 : Math.Clamp(1 - (bars - 8) * 4 * 60 / Math.Max(1, _playBpm), 0, 1);
        if (down <= 0) { _boostSlot = -1; return 1f; }
        return (float)(1 + (Boost - 1) * Math.Min(up, down));
    }

    public void Read(float[] buffer, int offset, int count)
    {
        lock (_lock)
        {
            Array.Clear(_blkSum);
            int framesRead = count / 2;
            double fpb = SampleRate * 60.0 / _renderedBpm;
            for (int i = 0; i < count; i += 2)
            {
                double l = 0, r = 0, l0 = 0, r0 = 0, xl = 0, xr = 0;   // l/r: card bus; l0/r0: slot 1; xl/xr: SFX â†’ master
                if (_voices.Count > 0 || _shots.Count > 0)
                {
                    if ((_muteUntilSwap && _pendingReady) || (_swapAt >= 0 && _beat >= _swapAt && !_trActive)) { SwapPending(_muteUntilSwap); fpb = SampleRate * 60.0 / _renderedBpm; }

                    double b = _beat; bool partsOn = !_muteUntilSwap;
                    if (_trActive && _tr != null && _beat >= _trStart)
                    {
                        double rel = _beat - _trStart;
                        double rampEnd = Math.Max(3.25, _tr.EndBeat - 4);
                        if (rel >= 3) _playBpm = rel >= rampEnd ? _tr.TargetBpm : _trFromBpm + (_tr.TargetBpm - _trFromBpm) * ((rel - 3) / (rampEnd - 3));
                        // stutter: the outgoing mix's first 2 beats, re-triggered at each stutter marker (â‰¥ 2 beats)
                        bool stuttering = false;
                        foreach (var (sb, len) in _tr.Stutters)
                            if (sb >= 2 && rel >= sb && rel < sb + len) { b = _trStart + Math.Min(rel - sb, 2 - 1e-6); stuttering = true; }
                        if (!stuttering && rel >= 4 && rel < _tr.EndBeat) partsOn = false;     // old parts stopped after bar 1
                        if (rel >= _tr.EndBeat)
                        {   // transition end: the whole mix restarts from bar 1 in the new key/tempo
                            _trActive = false; _tr = null; _beat = 0; b = 0; _playBpm = _tBpm;
                            foreach (var v in _voices.Values) if (v.Loop != null) v.StartBeat = 0;
                            if (_pendingReady) SwapPending(true);
                            else if (_voices.Values.All(v => v.Loop != null && v.At == (_tBpm, _tKey, _tMinor)))
                            {
                                _renderedBpm = _tBpm; _rKey = _tKey; _rMinor = _tMinor; _muteUntilSwap = false;
                            }
                            else
                            {
                                _muteUntilSwap = true;
                                _signal.Release();
                            }
                            fpb = SampleRate * 60.0 / _renderedBpm;
                        }
                    }

                    float fade = MusicFadeGain();
                    LeadDuckTick();
                    if (partsOn)
                    {
                        foreach (var kv in _voices)
                        {
                            var v = kv.Value;
                            var loop = v.Loop; if (loop == null || _beat < v.StartBeat) continue;
                            int frames = loop.Length / 2;
                            if (frames <= 0) continue;
                            double lb = v.LoopBeats, pb = ((b % lb) + lb) % lb;             // phase-locked to the master beat
                            double p = Math.Min(pb * fpb, frames - 1);
                            // at the rendered tempo the read head moves exactly 1 frame per frame: take the nearest
                            // sample (linear interpolation at a fixed fractional offset is a low-pass, up to âˆ’8 dB
                            // near 12 kHz); during tempo ramps use 4-point Hermite
                            bool exact = Math.Abs(_playBpm - _renderedBpm) < 1e-6 && b == _beat;
                            float pg = _partGain.TryGetValue(kv.Key, out var partG) ? partG : 1f;
                            float vg = (v.Slot == 0 || string.Equals(v.Card.Part, "lead", StringComparison.OrdinalIgnoreCase)) ? VocalBoostGain : 1f;
                            float g = v.Gain * MusicGain * vg * (_slotGain.TryGetValue(v.Slot, out var sg) ? sg : 1f) * pg;
                            double played = (_beat - v.StartBeat) / 4;                     // bars since this part started
                            g *= BoostGain(v.Slot) * fade;
                            if (v.Slot == 0) g *= _duckGain;
                            float sl, sr;
                            if (exact) { int k = (int)Math.Round(p) % frames; sl = loop[k * 2] * g; sr = loop[k * 2 + 1] * g; }
                            else { sl = (float)Hermite(loop, frames, p, 0) * g; sr = (float)Hermite(loop, frames, p, 1) * g; }
                            if ((uint)v.Slot < MaxSlots) { _fsL[v.Slot] += sl; _fsR[v.Slot] += sr; }
                            else { l += sl; r += sr; }
                        }
                    }
                    // each slot through its DSP (Hmx.SoundClashSlot), then the slot meter, then the buses
                    for (int s = 0; s < MaxSlots; s++)
                    {
                        float sl = (float)_fsL[s], sr = (float)_fsR[s]; _fsL[s] = _fsR[s] = 0;
                        if (_chains[s].Any) _chains[s].Process(ref sl, ref sr, b);
                        double sq = sl * sl + sr * sr;
                        _lvlSum[s] += sq;
                        _blkSum[s] += sq;
                        double pk = Math.Max(Math.Abs(sl), Math.Abs(sr)); if (pk > _lvlPeak[s]) _lvlPeak[s] = pk;
                        if (s == 0 || s == 5) { l0 += sl; r0 += sr; } else { l += sl; r += sr; }
                    }
                    for (int s = _shots.Count - 1; s >= 0; s--)
                    {
                        var (data, pos, bus, tag) = _shots[s];
                        int k = (int)pos;
                        if (k >= 0 && k * 2 + 1 < data.Length)
                        { if (bus) { l += data[k * 2]; r += data[k * 2 + 1]; } else { xl += data[k * 2]; xr += data[k * 2 + 1]; } }
                        if (k * 2 + 1 >= data.Length) _shots.RemoveAt(s); else _shots[s] = (data, pos + 1, bus, tag);
                    }
                    _beat += _playBpm / 60.0 / SampleRate;
                    _lvlFrames++;
                }
                if (_loops.Count > 0)
                {
                    List<string>? done = null;
                    foreach (var (id, lp) in _loops)
                    {
                        float target = Math.Max(0, lp.Target);
                        lp.Gain += (target - lp.Gain) * 0.0004f;                      // ~100 ms smoothing at 24 kHz
                        if (lp.Target < 0 && lp.Gain < 0.0005f) { (done ??= new()).Add(id); continue; }
                        int k = (int)lp.Pos;
                        xl += lp.Data[k * 2] * lp.Gain; xr += lp.Data[k * 2 + 1] * lp.Gain;
                        lp.Pos += 1; if (lp.Pos >= lp.End) lp.Pos = lp.Start;
                    }
                    if (done != null) foreach (var id in done) _loops.Remove(id);
                }
                // FMOD chain (MixBus): cardSlot1 effects → bus:/CardMusic → tactile Sub-Bass EQ → master compressor + limiter
                _bus.Slot1(ref l0, ref r0);
                l += l0; r += r0;
                _bus.CardMusic(ref l, ref r);
                if (_subShelf != null)
                {
                    _subShelf.Process(ref l, ref r);
                    _subDeMud?.Process(ref l, ref r);
                    l *= _subHeadroom;
                    r *= _subHeadroom;
                }
                l += xl; r += xr;
                _bus.Master(ref l, ref r);
                buffer[offset + i] = (float)Math.Clamp(l, -1, 1);
                buffer[offset + i + 1] = (float)Math.Clamp(r, -1, 1);
            }
            Recorder?.Push(buffer, offset, count);
            if (framesRead > 0)
            {
                double denom = 2.0 * framesRead;
                for (int s = 0; s < MaxSlots; s++)
                {
                    float rms = (float)Math.Sqrt(_blkSum[s] / denom);
                    float lvl = Math.Clamp(rms * 3.2f, 0f, 1f);
                    _uiEnv[s] = lvl > _uiEnv[s] ? _uiEnv[s] + (lvl - _uiEnv[s]) * 0.78f : _uiEnv[s] * 0.78f;
                }
            }
        }
    }

    /// <summary>4-point, 3rd-order Hermite interpolation on an interleaved stereo loop (wrapping).</summary>
    internal static double Hermite(float[] d, int frames, double pos, int ch)
    {
        if (frames <= 0 || d.Length < 2) return 0;
        int i = (int)Math.Floor(pos); double t = pos - i;
        double xm1 = d[((i - 1 + frames) % frames) * 2 + ch], x0 = d[(i % frames) * 2 + ch];
        double x1 = d[((i + 1) % frames) * 2 + ch], x2 = d[((i + 2) % frames) * 2 + ch];
        double c1 = 0.5 * (x1 - xm1), c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2, c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
        return ((c3 * t + c2) * t + c1) * t + x0;
    }

    public float[] RenderMix(double seconds)
    {
        WaitIdle();
        int frames = (int)(seconds * SampleRate);
        var buf = new float[frames * 2];
        const int chunk = 4096;
        for (int o = 0; o < buf.Length; o += chunk) Read(buf, o, Math.Min(chunk, buf.Length - o));
        return buf;
    }

    /// <summary>Block until every part is rendered at the current target (tests/offline use).</summary>
    public void WaitIdle(int timeoutMs = 120000)
    {
        var until = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (DateTime.UtcNow < until)
        {
            lock (_lock)
                if (_pendingReady || _voices.Values.All(v => v.Loop != null && v.At == (_tBpm, _tKey, _tMinor))) return;
            Thread.Sleep(20);
        }
    }
}
