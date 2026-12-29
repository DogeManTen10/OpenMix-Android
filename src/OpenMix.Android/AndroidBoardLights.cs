using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Android.Util;
using OpenMix.Audio;
using OpenMix.Board;
using OpenMix.Cards;
using OpenMix.Game;

namespace OpenMix.Android;

internal sealed class AndroidBoardLights
{
private const string Tag = "OpenMixLights";
private readonly AndroidDropMixBoard _board;
private readonly Table _table;
private readonly MixEngine? _mix;
private readonly string _meterDir;
private readonly int _slotOffset;
private readonly Dictionary<string, float[]?> _meters = new(StringComparer.OrdinalIgnoreCase);
private const double FramePeriod = 0.8, ColourMinGap = 0.05, Floor = 0.07;

public static Func<LightCue?>? Override { get; set; }
public static double ExtraOffset { get; set; }

private static double MeterGain => GameTables.BoardLights?.MeterGain ?? 1;
private static double LedLatencyAdjustFactor => GameTables.BoardLights?.LedLatencyAdjustFactor ?? 0;
private static double AudioLatencyAdjust => GameTables.BoardLights?.AudioLatencyAdjust ?? 0;

private static (byte, byte) C(string name) =>
    GameTables.BoardLights?.Colours.TryGetValue(name, out var c) == true ? BoardLeds.FromColour(c.r, c.g, c.b) : BoardLeds.White;

private static (byte, byte) Lead => C("lead");
private static (byte, byte) Loop => C("loop");
private static (byte, byte) Beat => C("beat");
private static (byte, byte) Bass => C("bass");
private static (byte, byte) Fx => C("fx");
private static (byte, byte) CollectionOwned => C("collectionOwned");
private static (byte, byte)[] Startup => new[] { Lead, Loop, Loop, Beat, Beat, Loop, Loop, Beat, Beat, Bass };

private Func<int, bool> _hasCards = _ => true;

public AndroidBoardLights(AndroidDropMixBoard board, Table table, MixEngine? mix, string meterDir, int slotOffset = 0)
{
    _board = board;
    _table = table;
    _mix = mix;
    _meterDir = meterDir;
    _slotOffset = slotOffset;
}

public async Task RunAsync(CancellationToken ct)
{
    try
    {
        Log.Info(Tag, "Starting board lights...");
        await _board.SetLedStepTimeAsync(0x14, ct);
        byte[] lastColours = BoardLeds.Encode(Startup);
        await _board.SetLedsRawAsync(lastColours, ct);
        foreach (var f in BoardLeds.StartupFrames)
        {
            await _board.SetBrightnessRawAsync(BoardLeds.Frame(f), ct);
            await Task.Delay(TimeSpan.FromSeconds(FramePeriod), ct);
        }

        LightCue? cue = null;
        int counter = 0;
        var lastColourAt = DateTime.MinValue;
        var clock = System.Diagnostics.Stopwatch.StartNew();
        double nextFrame = 0;
        bool lastHadAny = true;
        bool lastTransitioning = false;
        int lastOccupiedMask = -1;
        var liveLevels = new float[MixEngine.MaxSlots];

        while (!ct.IsCancellationRequested)
        {
            var slots = Enumerable.Range(0, 5).Select(i => _table.Sounding(_slotOffset + i)).ToArray();
            var stacks = _board.Contents();
            _hasCards = i => i >= 0 && i < stacks.Length && stacks[i].Count > 0;
            var owners = _table.LightSlots(_slotOffset);
            var latest = Override?.Invoke() ?? _table.Lights();

            bool sceneChanged = cue == null || latest.Scene != cue.Scene || latest.Side != cue.Side || latest.Serial != cue.Serial;
            if (sceneChanged) counter = 0;
            cue = latest;

            int occupiedMask = 0;
            for (int i = 0; i < 5; i++)
                if (slots[i].card != null) occupiedMask |= (1 << i);
            bool hasAny = occupiedMask != 0;
            bool transitioning = _mix?.IsTransitioning == true;
            bool urgentFrame = sceneChanged || occupiedMask != lastOccupiedMask || transitioning != lastTransitioning;

            var colours = BoardLeds.Encode(cue.Scene == LightScene.Normal ? Colours(slots, owners, _table.Mode.Id) : SceneColours(cue));
            if (!colours.AsSpan().SequenceEqual(lastColours) && (DateTime.UtcNow - lastColourAt).TotalSeconds >= ColourMinGap)
            {
                if (await _board.SetLedsRawAsync(colours, ct))
                {
                    Log.Info(Tag, $"Updating IMD_LED: {BitConverter.ToString(colours)}");
                    lastColours = colours;
                    lastColourAt = DateTime.UtcNow;
                }
            }

            double now = clock.Elapsed.TotalSeconds;
            if (urgentFrame || now >= nextFrame)
            {
                nextFrame = urgentFrame || now - nextFrame > FramePeriod ? now + FramePeriod : nextFrame + FramePeriod;
                if (cue.Scene != LightScene.Normal || hasAny || lastHadAny)
                {
                    _mix?.GetSlotLevels(liveLevels);
                    int n = counter++;
                    var frame = BoardLeds.Frame(Enumerable.Range(0, 5)
                        .Select(i => cue.Scene == LightScene.Normal ? Brightness(_slotOffset + i, slots[i], liveLevels[_slotOffset + i]) : SceneBrightness(cue, i, n))
                        .ToList());
                    if (await _board.SetBrightnessRawAsync(frame, ct))
                    {
                        lastHadAny = hasAny;
                        lastOccupiedMask = occupiedMask;
                        lastTransitioning = transitioning;
                    }
                    else if (urgentFrame)
                    {
                        // retry promptly on the next loop tick if BLE was busy
                        nextFrame = now + 0.05;
                    }
                }
                else
                {
                    lastOccupiedMask = occupiedMask;
                    lastTransitioning = transitioning;
                }
            }

            double wait = Math.Clamp((nextFrame - clock.Elapsed.TotalSeconds) * 1000, 10, 40);
            await Task.Delay(TimeSpan.FromMilliseconds(wait), ct);
        }
    }
    catch (System.OperationCanceledException) { }
    catch (Exception ex)
    {
        Log.Warn(Tag, $"Board lights error: {ex.Message}");
    }
}

private static (byte, byte)[] Colours((Card? card, string?[] parts, bool silenced)[] slots, (Card? Card, Side Owner, bool Silenced)[] owners, string mode)
{
    var leds = new (byte, byte)[10];
    bool anySilenced = slots.Any(s => s.card != null && s.silenced);
    for (int i = 0; i < 5; i++)
    {
        var (card, _, sil) = slots[i];
        var c = anySilenced ? (sil && card != null ? BoardLeds.Red : BoardLeds.Black)
              : card == null ? BoardLeds.Black : Instrument(card.Type, i);
        bool blue = true, red = true;
        if (!anySilenced && card != null)
        {
            if (mode == "clash" && owners[i].Owner != Side.None) { blue = owners[i].Owner == Side.Blue; red = !blue; }
            else if (mode == "lanes") blue = false;
        }
        leds[i] = blue ? c : BoardLeds.Black;
        leds[i + 5] = red ? c : BoardLeds.Black;
    }
    return leds;
}

private static (byte, byte)[] SceneColours(LightCue cue)
{
    var leds = Enumerable.Repeat(BoardLeds.Unset, 10).ToArray();
    static int Base(Side s) => s == Side.Red ? 5 : 0;
    switch (cue.Scene)
    {
        case LightScene.ClashStart:
        case LightScene.TurnChange:
            for (int i = 0; i < 5; i++) leds[Base(cue.Side) + i] = BoardLeds.White;
            break;
        case LightScene.Victory:
            var win = new[] { Lead, Loop, Fx, Beat, Bass };
            for (int i = 0; i < 5; i++)
            {
                leds[i] = cue.Side == Side.Blue ? win[i] : BoardLeds.Black;
                leds[i + 5] = cue.Side == Side.Red ? win[i] : BoardLeds.Black;
            }
            break;
        case LightScene.Spinner:
            for (int i = 0; i < 5; i++)
            {
                var hit = cue.Vulnerable is { } v && v[i] ? BoardLeds.Red : BoardLeds.White;
                if (cue.Side == Side.None) { leds[i] = hit; leds[i + 5] = hit; }
                else
                {
                    leds[Base(cue.Side) + i] = hit;
                    leds[Base(cue.Side == Side.Red ? Side.Blue : Side.Red) + i] = BoardLeds.Black;
                }
            }
            break;
        case LightScene.RemoveAll:
            for (int k = 0; k < 10; k++) leds[k] = BoardLeds.Red;
            break;
        case LightScene.RegistrationClash:
            leds[5] = leds[6] = BoardLeds.White; leds[3] = leds[4] = BoardLeds.White;
            break;
        case LightScene.RegistrationParty:
            for (int k = 0; k < 10; k++) leds[k] = BoardLeds.White;
            break;
        case LightScene.RegistrationLanes:
            leds[2] = leds[7] = BoardLeds.White;
            break;
        case LightScene.GameStarting:
            var startup = Startup;
            for (int k = 0; k < 10; k++) leds[k] = startup[k];
            break;
        case LightScene.Overflow:
            for (int i = 0; i < 5; i++) leds[5 + i] = BoardLeds.Red;
            break;
        case LightScene.ErrorBlink:
            for (int i = 0; i < 5; i++)
            {
                bool err = cue.Vulnerable is { } v && v[i];
                leds[i] = err && cue.Side == Side.Blue ? BoardLeds.Red : BoardLeds.Black;
                leds[i + 5] = err && cue.Side == Side.Red ? BoardLeds.Red : BoardLeds.Black;
            }
            break;
        case LightScene.CardRegistration:
            for (int i = 0; i < 5; i++) leds[i] = leds[i + 5] = cue.Owned is { } own && own[i] ? CollectionOwned : BoardLeds.White;
            break;
        case LightScene.TargetSlot:
            for (int i = 0; i < 5; i++)
            {
                bool tgt = cue.Vulnerable is { } tv && tv[i];
                leds[i] = leds[i + 5] = tgt ? BoardLeds.White : BoardLeds.Black;
            }
            break;
    }
    return leds;
}

private float[] SceneBrightness(LightCue cue, int slot, int n) => cue.Scene switch
{
    LightScene.ClashStart => BoardLeds.ClashPulse,
    LightScene.TurnChange => BoardLeds.Vee,
    LightScene.Spinner => BoardLeds.Spinner(slot, n % 2),
    LightScene.Victory => BoardLeds.Victory(slot, n % 3),
    LightScene.RemoveAll => _hasCards(slot) ? BoardLeds.Blink : BoardLeds.Off,
    LightScene.RegistrationClash or LightScene.RegistrationParty or LightScene.RegistrationLanes =>
        cue.Vulnerable is { } a && a[slot] ? BoardLeds.Full : BoardLeds.SoftVee,
    LightScene.GameStarting or LightScene.Overflow => BoardLeds.Vee,
    LightScene.ErrorBlink => BoardLeds.Blink,
    LightScene.CardRegistration => cue.Vulnerable is { } c && c[slot] ? BoardLeds.Full : BoardLeds.Off,
    LightScene.TargetSlot => cue.Vulnerable is { } tv && tv[slot] ? BoardLeds.Blink : BoardLeds.Off,
    _ => BoardLeds.Full,
};

private static (byte, byte) Instrument(CardType t, int slot) => t switch
{
    CardType.Lead => Lead,
    CardType.Loop => Loop,
    CardType.Beat => Beat,
    CardType.Bass => Bass,
    CardType.Fx => Fx,
    CardType.Wild => slot switch { 0 => C("wildLeadLoop"), 1 => Loop, 2 => C("wildLoopBeat"), 3 => Beat, _ => C("wildBeatBass") },
    _ => BoardLeds.White,
};

private float[] Brightness(int slot, (Card? card, string?[] parts, bool silenced) s, float liveLevel)
{
    if (s.card == null) return BoardLeds.Off;
    if (s.silenced) return BoardLeds.Blink;
    if (_mix == null) return BoardLeds.Full;
    if (_mix.IsTransitioning) return BoardLeds.Vee;
    if (!_mix.SlotSounding(slot)) return BoardLeds.Full;
    var meter = Meter(s.card, slot % 5);
    if (meter == null || meter.Length == 0)
    {
        float lvl = Math.Clamp((float)Floor + (1f - (float)Floor) * Math.Clamp(liveLevel * 1.4f, 0f, 1f), 0.15f, 1f);
        return BoardLeds.Const(lvl);
    }

    double bpm = _mix.PlayBpm;
    double rawLatency = _mix.OutputLatency - AudioLatencyAdjust;
    double off = (LedLatencyAdjustFactor * rawLatency - 0.25 + ExtraOffset) * bpm / 60;
    double heard = _mix.BeatPosition;
    double span = FramePeriod * bpm / 60;
    double loopBeats = Math.Max(4, s.card.NumBars * 4);
    var v = new float[8];
    for (int k = 0; k < 8; k++)
    {
        double b = heard + off + span * k / 8;
        double inLoop = ((b % loopBeats) + loopBeats) % loopBeats;
        float m = meter[(int)Math.Round(inLoop * 16) % meter.Length];
        v[k] = (float)Math.Clamp(Floor + (1 - Floor) * Math.Clamp(m * MeterGain, 0, 1), 0, 1);
    }
    return v;
}

private float[]? Meter(Card c, int slot)
{
    string name = c.Type == CardType.Wild ? $"{c.SourceCid}_{slot}" : c.SourceCid;
    if (_meters.TryGetValue(name, out var m)) return m;
    string path = Path.Combine(_meterDir, name + ".txt");
    float[]? data = null;
    if (File.Exists(path))
        data = File.ReadAllText(path).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(x => float.TryParse(x, NumberStyles.Float, CultureInfo.InvariantCulture, out var f) ? f : 0f).ToArray();
    _meters[name] = data;
    return data;
}
}
