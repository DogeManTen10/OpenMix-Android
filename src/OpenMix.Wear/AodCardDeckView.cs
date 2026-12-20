using Android.Content;
using Android.Graphics;
using Android.OS;
using Android.Text;
using Android.Util;
using Android.Views;

namespace OpenMix.Wear;

internal sealed class BoardCardSlot
{
    public int Pad;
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
    public long Order;
    public bool Muted;
    public double Vol = 0.683;
    public bool IsDualWild;
    public string[] PartLabels = Array.Empty<string>();
    public double[] PartVols = { 0.683, 0.683 };
}

internal static class StemColors
{
    public static readonly Color Yellow = Color.ParseColor("#FACC15");
    public static readonly Color Pink = Color.ParseColor("#F43F5E");
    public static readonly Color Blue = Color.ParseColor("#00BFF3");
    public static readonly Color Green = Color.ParseColor("#22C55E");
    public static readonly Color Purple = Color.ParseColor("#C084FC");
    public static readonly Color Cyan = Color.ParseColor("#22D3EE");
    public static readonly Color Red = Color.ParseColor("#EF4444");
    public static readonly Color Amber = Color.ParseColor("#F59E0B");

    public static Color ForType(string? type) => (type ?? "").ToLowerInvariant() switch
    {
        "lead" or "yellow" or "vocals" => Yellow,
        "loop" or "red" or "keys" or "horns" or "guitar" => Pink,
        "beat" or "blue" or "drums" => Blue,
        "bass" or "green" => Green,
        "wild" or "rainbow" => Purple,
        "fx" => Cyan,
        _ => Cyan
    };

    public static Color ForPartLabel(string? label) => (label ?? "").ToUpperInvariant() switch
    {
        "LEAD" => Yellow,
        "LOOP" => Pink,
        "BEAT" => Blue,
        "BASS" => Green,
        _ => Purple
    };

    public static string FormatDb(double level)
    {
        if (level < 0.035) return "MUTE";
        double db = level <= 0.05
            ? -96.0 + (level / 0.05) * 72.0
            : -24.0 + ((level - 0.05) / 0.95) * 36.0;
        int rounded = (int)Math.Round(db);
        if (rounded == 0) return "0 dB";
        return rounded > 0 ? $"+{rounded} dB" : $"{rounded} dB";
    }
}

/// <summary>
/// Full-screen circular Always-On Display with direct gesture controls:
/// - Watch crown / horizontal swipe: smoothly crossfade between every card currently on the board
/// - Single tap: wake + subtle HUD peek (BPM, Key, Slot #, live dB)
/// - Double tap: mute / unmute stem (left or right half independently on Dual Wild cards)
/// - Triple tap: solo / un-solo that card on the board
/// - Swipe down / drag up-down: live vertical volume fader (split left/right halves on Dual Wild cards)
/// - Shake wrist: trigger DropMix transition (handled in MainActivity)
/// - Long press: quick DJ actions and settings menu
/// </summary>
internal sealed class AodCardDeckView : View
{
    private const double UnityLevel = 0.683;

    private readonly Handler _ui = new(Looper.MainLooper!);
    private readonly Paint _artPaint = new(PaintFlags.AntiAlias | PaintFlags.FilterBitmap);
    private readonly Paint _prevArtPaint = new(PaintFlags.AntiAlias | PaintFlags.FilterBitmap);
    private readonly Paint _dimPaint = new();
    private readonly Paint _scrimPaint = new(PaintFlags.AntiAlias);
    private readonly Paint _ringTrackPaint = new(PaintFlags.AntiAlias);
    private readonly Paint _ringPaint = new(PaintFlags.AntiAlias);
    private readonly Paint _fillPaint = new(PaintFlags.AntiAlias);
    private readonly Paint _linePaint = new(PaintFlags.AntiAlias);
    private readonly Paint _badgeBgPaint = new(PaintFlags.AntiAlias);
    private readonly Paint _dotPaint = new(PaintFlags.AntiAlias);
    private readonly Paint _dotRingPaint = new(PaintFlags.AntiAlias);
    private readonly Paint _timePaint = new(PaintFlags.AntiAlias);
    private readonly Paint _metaPaint = new(PaintFlags.AntiAlias);
    private readonly TextPaint _songPaint = new(PaintFlags.AntiAlias);
    private readonly TextPaint _artistPaint = new(PaintFlags.AntiAlias);
    private readonly Paint _faderLabelPaint = new(PaintFlags.AntiAlias);
    private readonly Paint _faderDbPaint = new(PaintFlags.AntiAlias);
    private readonly Paint _flashTextPaint = new(PaintFlags.AntiAlias);

    private readonly Android.Graphics.Path _clipPath = new();
    private readonly RectF _artRect = new();
    private readonly RectF _arcRect = new();
    private readonly RectF _badgeRect = new();

    private readonly float _dp;
    private readonly float _touchSlop;

    // Display state
    private BoardCardSlot? _card;
    private Bitmap? _bitmap;
    private Bitmap? _prevBitmap;
    private float _switchProgress = 1f;
    private int _switchDir;
    private long _switchStartMs;
    private List<BoardCardSlot> _boardCards = new();
    private int _selectedIndex;
    private bool _connected;
    private bool _paused;
    private int _bpm = 128;
    private int _minBpm = 80;
    private int _maxBpm = 150;
    private string _keyText = "";
    private int _battery = -1;
    private string _clockText = "";
    private bool _isDimmed = true;
    private bool _ultraDim = true;
    private int _shiftX;
    private int _shiftY;

    // Crown BPM Dial overlay mode (opened from Long-Press menu)
    private bool _bpmDialMode;
    private readonly List<long> _tapTempoMs = new();
    private Java.Lang.Runnable? _bpmDialExitRunnable;

    // Single-tap HUD peek
    private bool _hudPeek;
    private Java.Lang.Runnable? _hudPeekHideRunnable;

    // Volume slider interaction state
    private bool _sliderVisible;
    private int _activeDragPart = -1; // -1 = full card, 0 = left wild stem, 1 = right wild stem
    private double _dragStartVol;
    private double _liveVol = UnityLevel;
    private double _livePart0 = UnityLevel;
    private double _livePart1 = UnityLevel;
    private bool _snappedUnity;
    private bool _snappedMute;
    private Java.Lang.Runnable? _sliderFadeRunnable;

    // Flash toast banner
    private string _flashMsg = "";
    private Color _flashColor = Color.White;
    private Java.Lang.Runnable? _flashHideRunnable;

    // Multi-tap & gesture tracking
    private enum GestureMode { None, VerticalVol, HorizontalCard }
    private GestureMode _gesture = GestureMode.None;
    private float _downX;
    private float _downY;
    private int _tapCount;
    private long _lastTapTime;
    private float _lastTapX;
    private float _lastTapY;
    private float _pendingDoubleTapX;
    private Java.Lang.Runnable? _singleTapCommitRunnable;
    private Java.Lang.Runnable? _doubleTapCommitRunnable;
    private bool _longPressFired;
    private Java.Lang.Runnable? _longPressRunnable;
    private long _lastVolSendMs;

    // Events to MainActivity
    public event Action? UserInteracted;
    public event Action<string>? HapticRequested;
    public event Action<int>? CycleCardRequested;                 // +1 next, -1 prev
    public event Action<BoardCardSlot>? SingleTapCardDetailsRequested; // open full card details sheet
    public event Action<int, int?>? DoubleTapMuteRequested;       // (pad, part: null or 0/1)
    public event Action<int>? TripleTapSoloRequested;       // (pad)
    public event Action<int, int?, double>? VolumeChanged;  // (pad, part: null or 0/1, level 0..1)
    public event Action<int>? BpmDialChanged;               // target BPM
    public event Action? LongPressMenuRequested;

    public bool IsDraggingVolume => _gesture == GestureMode.VerticalVol;
    public bool IsInBpmDialMode => _bpmDialMode;

    public AodCardDeckView(Context ctx) : base(ctx)
    {
        Clickable = true;
        Focusable = true;

        var dm = ctx.Resources!.DisplayMetrics!;
        _dp = dm.Density;
        _touchSlop = Math.Max(8f * _dp, (ViewConfiguration.Get(ctx)?.ScaledTouchSlop ?? 16) * 0.65f);

        _ringTrackPaint.SetStyle(Paint.Style.Stroke);
        _ringTrackPaint.StrokeWidth = 4f * _dp;
        _ringTrackPaint.Color = Color.ParseColor("#202434");

        _ringPaint.SetStyle(Paint.Style.Stroke);
        _ringPaint.StrokeWidth = 4f * _dp;
        _ringPaint.StrokeCap = Paint.Cap.Round;

        _dotRingPaint.SetStyle(Paint.Style.Stroke);
        _dotRingPaint.StrokeWidth = 1.4f * _dp;
        _dotRingPaint.Color = Color.White;

        _timePaint.Color = Color.Argb(225, 255, 255, 255);
        _timePaint.TextAlign = Paint.Align.Center;
        _timePaint.TextSize = TypedValue.ApplyDimension(ComplexUnitType.Sp, 13.5f, dm);
        _timePaint.SetTypeface(Typeface.Create(Typeface.SansSerif, TypefaceStyle.Bold));
        _timePaint.SetShadowLayer(3f * _dp, 0f, 1f * _dp, Color.Black);

        _metaPaint.Color = Color.Argb(195, 198, 214, 236);
        _metaPaint.TextAlign = Paint.Align.Center;
        _metaPaint.TextSize = TypedValue.ApplyDimension(ComplexUnitType.Sp, 9.5f, dm);
        _metaPaint.SetTypeface(Typeface.Create(Typeface.SansSerif, TypefaceStyle.Bold));
        _metaPaint.SetShadowLayer(2.5f * _dp, 0f, 1f * _dp, Color.Black);

        _songPaint.Color = Color.White;
        _songPaint.TextAlign = Paint.Align.Center;
        _songPaint.TextSize = TypedValue.ApplyDimension(ComplexUnitType.Sp, 14.5f, dm);
        _songPaint.SetTypeface(Typeface.Create(Typeface.SansSerif, TypefaceStyle.Bold));
        _songPaint.SetShadowLayer(4f * _dp, 0f, 1.5f * _dp, Color.Black);

        _artistPaint.Color = Color.ParseColor("#CBD5E1");
        _artistPaint.TextAlign = Paint.Align.Center;
        _artistPaint.TextSize = TypedValue.ApplyDimension(ComplexUnitType.Sp, 10.5f, dm);
        _artistPaint.SetTypeface(Typeface.Create(Typeface.SansSerif, TypefaceStyle.Bold));
        _artistPaint.SetShadowLayer(3f * _dp, 0f, 1f * _dp, Color.Black);

        _faderLabelPaint.Color = Color.White;
        _faderLabelPaint.TextAlign = Paint.Align.Center;
        _faderLabelPaint.TextSize = TypedValue.ApplyDimension(ComplexUnitType.Sp, 11f, dm);
        _faderLabelPaint.SetTypeface(Typeface.Create(Typeface.SansSerif, TypefaceStyle.Bold));
        _faderLabelPaint.SetShadowLayer(3f * _dp, 0f, 1f * _dp, Color.Black);

        _faderDbPaint.Color = Color.White;
        _faderDbPaint.TextAlign = Paint.Align.Center;
        _faderDbPaint.TextSize = TypedValue.ApplyDimension(ComplexUnitType.Sp, 15.5f, dm);
        _faderDbPaint.SetTypeface(Typeface.Create(Typeface.SansSerif, TypefaceStyle.Bold));
        _faderDbPaint.SetShadowLayer(4f * _dp, 0f, 1.5f * _dp, Color.Black);

        _flashTextPaint.Color = Color.White;
        _flashTextPaint.TextAlign = Paint.Align.Center;
        _flashTextPaint.TextSize = TypedValue.ApplyDimension(ComplexUnitType.Sp, 12.5f, dm);
        _flashTextPaint.SetTypeface(Typeface.Create(Typeface.SansSerif, TypefaceStyle.Bold));

        _sliderFadeRunnable = new Java.Lang.Runnable(() =>
        {
            _sliderVisible = false;
            _activeDragPart = -1;
            Invalidate();
        });
        _bpmDialExitRunnable = new Java.Lang.Runnable(() =>
        {
            _bpmDialMode = false;
            Invalidate();
        });
        _hudPeekHideRunnable = new Java.Lang.Runnable(() =>
        {
            _hudPeek = false;
            Invalidate();
        });
        _flashHideRunnable = new Java.Lang.Runnable(() =>
        {
            _flashMsg = "";
            Invalidate();
        });
        _singleTapCommitRunnable = new Java.Lang.Runnable(() =>
        {
            _tapCount = 0;
            if (_card != null && !string.IsNullOrWhiteSpace(_card.Name))
            {
                HapticRequested?.Invoke("tap");
                SingleTapCardDetailsRequested?.Invoke(_card);
            }
        });
        _doubleTapCommitRunnable = new Java.Lang.Runnable(() =>
        {
            _tapCount = 0;
            ExecuteDoubleTapMute(_pendingDoubleTapX);
        });
        _longPressRunnable = new Java.Lang.Runnable(() =>
        {
            if (_gesture == GestureMode.None)
            {
                _longPressFired = true;
                _tapCount = 0;
                _ui.RemoveCallbacks(_singleTapCommitRunnable!);
                _ui.RemoveCallbacks(_doubleTapCommitRunnable!);
                HapticRequested?.Invoke("heavy");
                LongPressMenuRequested?.Invoke();
            }
        });
    }

    public void TriggerSwitchAnimation(int dir)
    {
        _prevBitmap = _bitmap;
        _switchDir = dir >= 0 ? 1 : -1;
        _switchProgress = 0f;
        _switchStartMs = SystemClock.ElapsedRealtime();
        Invalidate();
    }

    public void EnterBpmDialMode()
    {
        _bpmDialMode = true;
        _sliderVisible = false;
        _hudPeek = false;
        _tapTempoMs.Clear();
        ResetBpmDialTimeout();
        Invalidate();
    }

    public void ExitBpmDialMode()
    {
        if (!_bpmDialMode) return;
        _bpmDialMode = false;
        _ui.RemoveCallbacks(_bpmDialExitRunnable!);
        Invalidate();
    }

    public void StepDialBpm(int delta)
    {
        _bpm = Math.Clamp(_bpm + delta, _minBpm, _maxBpm);
        ResetBpmDialTimeout();
        HapticRequested?.Invoke("tick");
        BpmDialChanged?.Invoke(_bpm);
        Invalidate();
    }

    private void ResetBpmDialTimeout()
    {
        _ui.RemoveCallbacks(_bpmDialExitRunnable!);
        _ui.PostDelayed(_bpmDialExitRunnable!, 5500);
    }

    public void UpdateState(
        List<BoardCardSlot> boardCards,
        int selectedIndex,
        BoardCardSlot? displayedCard,
        Bitmap? art,
        bool connected,
        bool paused,
        int bpm,
        int minBpm,
        int maxBpm,
        string keyText,
        int battery)
    {
        _boardCards = boardCards;
        _selectedIndex = selectedIndex;
        _card = displayedCard;
        _bitmap = art;
        _connected = connected;
        _paused = paused;
        if (!_bpmDialMode) _bpm = bpm;
        _minBpm = Math.Max(60, minBpm);
        _maxBpm = Math.Max(_minBpm + 20, maxBpm);
        _keyText = keyText;
        _battery = battery;

        if (!_sliderVisible && _card != null)
        {
            _liveVol = _card.Vol;
            _livePart0 = _card.PartVols.Length > 0 ? _card.PartVols[0] : UnityLevel;
            _livePart1 = _card.PartVols.Length > 1 ? _card.PartVols[1] : UnityLevel;
        }
        Invalidate();
    }

    public void UpdateClockAndDim(string clockText, bool isDimmed, bool ultraDim, int shiftX, int shiftY)
    {
        _clockText = clockText;
        _isDimmed = isDimmed;
        _ultraDim = ultraDim;
        _shiftX = shiftX;
        _shiftY = shiftY;
        Invalidate();
    }

    public void ShowFlash(string msg, Color? color = null)
    {
        _flashMsg = msg;
        _flashColor = color ?? Color.White;
        _ui.RemoveCallbacks(_flashHideRunnable!);
        _ui.PostDelayed(_flashHideRunnable!, 1250);
        Invalidate();
    }

    private void TriggerHudPeek()
    {
        _hudPeek = true;
        _ui.RemoveCallbacks(_hudPeekHideRunnable!);
        _ui.PostDelayed(_hudPeekHideRunnable!, 2200);
        Invalidate();
    }

    private void ExecuteDoubleTapMute(float tapX)
    {
        if (_card == null || _card.Pad < 0) return;
        int? part = null;
        if (_card.IsDualWild)
            part = tapX < Width * 0.5f ? 0 : 1;

        // QOL: If the volume fader is currently open and the stem isn't already at 0 dB,
        // double-tap snaps it cleanly back to exact 0 dB unity!
        if (_sliderVisible)
        {
            double cur = part == 0 ? _livePart0 : (part == 1 ? _livePart1 : _liveVol);
            if (Math.Abs(cur - UnityLevel) > 0.03)
            {
                if (part == 0) _livePart0 = UnityLevel;
                else if (part == 1) _livePart1 = UnityLevel;
                else _liveVol = UnityLevel;
                HapticRequested?.Invoke("double");
                ShowFlash("0 dB RESET", StemColors.Green);
                VolumeChanged?.Invoke(_card.Pad, part, UnityLevel);
                Invalidate();
                return;
            }
        }

        if (part == 0)
        {
            bool wasMuted = _livePart0 < 0.04;
            _livePart0 = wasMuted ? UnityLevel : 0.0;
            string lbl = _card.PartLabels.Length > 0 ? _card.PartLabels[0] : "LEFT";
            ShowFlash(wasMuted ? $"{lbl} ON" : $"{lbl} MUTED", wasMuted ? StemColors.ForPartLabel(lbl) : StemColors.Red);
        }
        else if (part == 1)
        {
            bool wasMuted = _livePart1 < 0.04;
            _livePart1 = wasMuted ? UnityLevel : 0.0;
            string lbl = _card.PartLabels.Length > 1 ? _card.PartLabels[1] : "RIGHT";
            ShowFlash(wasMuted ? $"{lbl} ON" : $"{lbl} MUTED", wasMuted ? StemColors.ForPartLabel(lbl) : StemColors.Red);
        }
        else
        {
            bool wasMuted = _liveVol < 0.04;
            _liveVol = wasMuted ? UnityLevel : 0.0;
            ShowFlash(wasMuted ? "UNMUTED" : "MUTED", wasMuted ? StemColors.ForType(_card.Type) : StemColors.Red);
        }

        HapticRequested?.Invoke("double");
        DoubleTapMuteRequested?.Invoke(_card.Pad, part);
    }

    protected override void OnSizeChanged(int w, int h, int oldw, int oldh)
    {
        base.OnSizeChanged(w, h, oldw, oldh);
        if (w > 0 && h > 0)
        {
            _scrimPaint.SetShader(new LinearGradient(
                0f, 0f, 0f, h,
                new int[]
                {
                    Color.Argb(215, 0, 0, 0).ToArgb(),
                    Color.Argb(30, 0, 0, 0).ToArgb(),
                    Color.Argb(38, 0, 0, 0).ToArgb(),
                    Color.Argb(232, 0, 0, 0).ToArgb(),
                    Color.Argb(250, 0, 0, 0).ToArgb()
                },
                new float[] { 0f, 0.25f, 0.56f, 0.78f, 1f },
                Shader.TileMode.Clamp!));
        }
    }

    public override bool OnTouchEvent(MotionEvent? e)
    {
        if (e == null) return false;
        UserInteracted?.Invoke();

        // Crown BPM Dial overlay mode: tap center for Tap Tempo, swipe down/up or tap bottom to exit
        if (_bpmDialMode)
        {
            switch (e.ActionMasked)
            {
                case MotionEventActions.Down:
                    _downX = e.GetX();
                    _downY = e.GetY();
                    ResetBpmDialTimeout();
                    return true;
                case MotionEventActions.Up:
                    float dyDial = e.GetY() - _downY;
                    if (Math.Abs(dyDial) > 36f * _dp || e.GetY() > Height * 0.78f)
                    {
                        HapticRequested?.Invoke("tick");
                        ExitBpmDialMode();
                    }
                    else
                    {
                        HandleDialTapTempo();
                    }
                    return true;
            }
            return true;
        }

        switch (e.ActionMasked)
        {
            case MotionEventActions.Down:
                _downX = e.GetX();
                _downY = e.GetY();
                _gesture = GestureMode.None;
                _longPressFired = false;
                _ui.RemoveCallbacks(_longPressRunnable!);
                _ui.PostDelayed(_longPressRunnable!, 680);
                return true;

            case MotionEventActions.Move:
            {
                if (_longPressFired) return true;
                float dx = e.GetX() - _downX;
                float dy = e.GetY() - _downY;

                if (_gesture == GestureMode.None)
                {
                    if (Math.Abs(dy) > _touchSlop && Math.Abs(dy) >= Math.Abs(dx) * 0.95f)
                    {
                        _ui.RemoveCallbacks(_longPressRunnable!);
                        _ui.RemoveCallbacks(_singleTapCommitRunnable!);
                        _ui.RemoveCallbacks(_doubleTapCommitRunnable!);
                        _tapCount = 0;

                        if (_card != null && _card.Pad >= 0)
                        {
                            _gesture = GestureMode.VerticalVol;
                            _ui.RemoveCallbacks(_sliderFadeRunnable!);
                            _sliderVisible = true;
                            _hudPeek = false;
                            _snappedUnity = false;
                            _snappedMute = false;

                            if (_card.IsDualWild)
                            {
                                _activeDragPart = _downX < Width * 0.5f ? 0 : 1;
                                _dragStartVol = _activeDragPart == 0 ? _livePart0 : _livePart1;
                            }
                            else
                            {
                                _activeDragPart = -1;
                                _dragStartVol = _liveVol;
                            }
                            HapticRequested?.Invoke("tick");
                        }
                    }
                    else if (Math.Abs(dx) > _touchSlop * 1.35f && Math.Abs(dx) > Math.Abs(dy) * 1.2f)
                    {
                        _ui.RemoveCallbacks(_longPressRunnable!);
                        _ui.RemoveCallbacks(_singleTapCommitRunnable!);
                        _ui.RemoveCallbacks(_doubleTapCommitRunnable!);
                        _tapCount = 0;
                        _gesture = GestureMode.HorizontalCard;
                    }
                }

                if (_gesture == GestureMode.VerticalVol && _card != null && _card.Pad >= 0)
                {
                    float span = Math.Max(120f, Height * 0.62f);
                    double raw = Math.Clamp(_dragStartVol - (dy / span), 0.0, 1.0);

                    double lvl = raw;
                    if (Math.Abs(raw - UnityLevel) < 0.025)
                    {
                        lvl = UnityLevel;
                        if (!_snappedUnity) { _snappedUnity = true; HapticRequested?.Invoke("tick"); }
                    }
                    else _snappedUnity = false;

                    if (raw < 0.025)
                    {
                        lvl = 0.0;
                        if (!_snappedMute) { _snappedMute = true; HapticRequested?.Invoke("heavy"); }
                    }
                    else _snappedMute = false;

                    if (_activeDragPart == 0) _livePart0 = lvl;
                    else if (_activeDragPart == 1) _livePart1 = lvl;
                    else _liveVol = lvl;

                    Invalidate();

                    long now = SystemClock.ElapsedRealtime();
                    if (now - _lastVolSendMs >= 55)
                    {
                        _lastVolSendMs = now;
                        int? part = _activeDragPart >= 0 ? _activeDragPart : null;
                        VolumeChanged?.Invoke(_card.Pad, part, lvl);
                    }
                }
                return true;
            }

            case MotionEventActions.Up:
            case MotionEventActions.Cancel:
            {
                _ui.RemoveCallbacks(_longPressRunnable!);
                if (_longPressFired)
                {
                    _longPressFired = false;
                    return true;
                }

                float dx = e.GetX() - _downX;
                if (_gesture == GestureMode.VerticalVol && _card != null && _card.Pad >= 0)
                {
                    double finalLvl = _activeDragPart == 0 ? _livePart0 : (_activeDragPart == 1 ? _livePart1 : _liveVol);
                    int? part = _activeDragPart >= 0 ? _activeDragPart : null;
                    VolumeChanged?.Invoke(_card.Pad, part, finalLvl);
                    _ui.RemoveCallbacks(_sliderFadeRunnable!);
                    _ui.PostDelayed(_sliderFadeRunnable!, 900);
                }
                else if (_gesture == GestureMode.HorizontalCard)
                {
                    if (Math.Abs(dx) >= 22f * _dp && _boardCards.Count > 1)
                        CycleCardRequested?.Invoke(dx < 0 ? 1 : -1);
                }
                else if (e.ActionMasked == MotionEventActions.Up)
                {
                    long now = SystemClock.ElapsedRealtime();
                    float dist = MathF.Sqrt(
                        (e.GetX() - _lastTapX) * (e.GetX() - _lastTapX) +
                        (e.GetY() - _lastTapY) * (e.GetY() - _lastTapY));

                    if (now - _lastTapTime <= 320 && dist < 48f * _dp)
                        _tapCount++;
                    else
                        _tapCount = 1;

                    _lastTapTime = now;
                    _lastTapX = e.GetX();
                    _lastTapY = e.GetY();

                    if (_tapCount == 1)
                    {
                        _ui.RemoveCallbacks(_singleTapCommitRunnable!);
                        _ui.PostDelayed(_singleTapCommitRunnable!, 240);
                    }
                    else if (_tapCount == 2)
                    {
                        _ui.RemoveCallbacks(_singleTapCommitRunnable!);
                        _pendingDoubleTapX = e.GetX();
                        _ui.RemoveCallbacks(_doubleTapCommitRunnable!);
                        // Short 210ms window to distinguish Double-Tap (Mute) vs Triple-Tap (Solo)
                        _ui.PostDelayed(_doubleTapCommitRunnable!, 210);
                    }
                    else if (_tapCount >= 3)
                    {
                        _ui.RemoveCallbacks(_singleTapCommitRunnable!);
                        _ui.RemoveCallbacks(_doubleTapCommitRunnable!);
                        _tapCount = 0;
                        if (_card != null && _card.Pad >= 0)
                        {
                            HapticRequested?.Invoke("heavy");
                            TripleTapSoloRequested?.Invoke(_card.Pad);
                        }
                    }
                }

                _gesture = GestureMode.None;
                return true;
            }
        }

        return base.OnTouchEvent(e);
    }

    protected override void OnDraw(Canvas canvas)
    {
        base.OnDraw(canvas);
        float w = Width;
        float h = Height;
        if (w <= 0 || h <= 0) return;

        // Advance smooth card crossfade/slide animation if running
        bool animatingSwitch = false;
        if (_switchProgress < 1f)
        {
            float elapsed = (SystemClock.ElapsedRealtime() - _switchStartMs) / 165f;
            _switchProgress = Math.Clamp(elapsed, 0f, 1f);
            animatingSwitch = _switchProgress < 1f;
            if (!animatingSwitch) _prevBitmap = null;
        }

        canvas.DrawColor(Color.Black);

        float sx = _isDimmed ? _shiftX : 0f;
        float sy = _isDimmed ? _shiftY : 0f;
        float cx = w * 0.5f + sx;
        float cy = h * 0.5f + sy;
        float outerR = Math.Min(w, h) * 0.5f - 3.5f * _dp;

        // 1. Full-bleed circular card art (with smooth directional slide/crossfade)
        canvas.Save();
        _clipPath.Reset();
        _clipPath.AddCircle(cx, cy, outerR - 2f * _dp, Android.Graphics.Path.Direction.Cw!);
        canvas.ClipPath(_clipPath);

        float size = outerR * 2f;
        float ease = 1f - MathF.Pow(1f - _switchProgress, 3f);

        if (animatingSwitch && _prevBitmap != null && !_prevBitmap.IsRecycled)
        {
            float prevOff = -_switchDir * w * 0.24f * ease;
            _prevArtPaint.Alpha = (int)((1f - ease) * 255);
            _artRect.Set(cx - size * 0.5f + prevOff, cy - size * 0.5f, cx + size * 0.5f + prevOff, cy + size * 0.5f);
            canvas.DrawBitmap(_prevBitmap, null, _artRect, _prevArtPaint);
        }

        if (_bitmap != null && !_bitmap.IsRecycled)
        {
            float curOff = animatingSwitch ? _switchDir * w * 0.26f * (1f - ease) : 0f;
            _artPaint.Alpha = animatingSwitch ? (int)(ease * 255) : 255;
            _artRect.Set(cx - size * 0.5f + curOff, cy - size * 0.5f, cx + size * 0.5f + curOff, cy + size * 0.5f);
            canvas.DrawBitmap(_bitmap, null, _artRect, _artPaint);
            canvas.DrawRect(0, 0, w, h, _scrimPaint);
        }

        // 2. Darken muted stem half or whole card
        if (_card != null)
        {
            if (_card.IsDualWild)
            {
                if (_livePart0 < 0.04)
                {
                    _dimPaint.Color = Color.Argb(155, 0, 0, 0);
                    canvas.DrawRect(0, 0, cx, h, _dimPaint);
                }
                if (_livePart1 < 0.04)
                {
                    _dimPaint.Color = Color.Argb(155, 0, 0, 0);
                    canvas.DrawRect(cx, 0, w, h, _dimPaint);
                }
            }
            else if (_liveVol < 0.04)
            {
                _dimPaint.Color = Color.Argb(165, 0, 0, 0);
                canvas.DrawRect(0, 0, w, h, _dimPaint);
            }
        }

        // 3. Always-On OLED dim veil when idle
        if (_isDimmed && !_sliderVisible)
        {
            _dimPaint.Color = Color.Argb(_ultraDim ? 122 : 58, 0, 0, 0);
            canvas.DrawRect(0, 0, w, h, _dimPaint);
        }

        // 4. Live vertical Volume Fader Overlay
        if (_sliderVisible && _card != null)
        {
            DrawVolumeOverlay(canvas, w, h, cx);
        }
        canvas.Restore();

        // 5. Outer Bezel Volume-Gauge Ring (shows live volume balance at a glance!)
        DrawOuterVolumeRing(canvas, cx, cy, outerR);

        // 6. Top Clock + Card Dots / Single-Tap HUD Peek
        if (!string.IsNullOrEmpty(_clockText))
            canvas.DrawText(_clockText, cx, h * 0.15f + sy, _timePaint);

        if (!_sliderVisible)
        {
            if (_hudPeek && _connected)
            {
                string keyPart = string.IsNullOrEmpty(_keyText) ? "" : $" · {_keyText}";
                string slotPart = _card != null && _card.Pad >= 0 ? $" · S{_card.Pad + 1}" : "";
                string peekLine = $"{_bpm} BPM{keyPart}{slotPart}";
                _metaPaint.Color = StemColors.Cyan;
                canvas.DrawText(peekLine, cx, h * 0.22f + sy, _metaPaint);
                _metaPaint.Color = Color.Argb(195, 198, 214, 236);

                if (_card != null && _card.Pad >= 0)
                {
                    string volLine = _card.IsDualWild && _card.PartLabels.Length == 2
                        ? $"{_card.PartLabels[0]} {StemColors.FormatDb(_livePart0)}  |  {_card.PartLabels[1]} {StemColors.FormatDb(_livePart1)}"
                        : $"VOL {StemColors.FormatDb(_liveVol)}";
                    canvas.DrawText(volLine, cx, h * 0.285f + sy, _metaPaint);
                }
            }
            else if (_boardCards.Count > 1)
            {
                DrawCardDots(canvas, cx, h * 0.215f + sy);
                if (_battery >= 0)
                {
                    _metaPaint.Color = _battery <= 15 ? StemColors.Red : (_battery <= 30 ? StemColors.Amber : Color.Argb(180, 198, 214, 236));
                    canvas.DrawText($"🔋{_battery}%", cx, h * 0.28f + sy, _metaPaint);
                    _metaPaint.Color = Color.Argb(195, 198, 214, 236);
                }
            }
            else
            {
                string topMeta = !_connected
                    ? "HOLD TO CONNECT"
                    : (_paused ? "PAUSED" : (_battery >= 0 ? $"{_bpm} BPM · 🔋{_battery}%" : $"{_bpm} BPM"));
                canvas.DrawText(topMeta, cx, h * 0.225f + sy, _metaPaint);
            }

            // 7. Bottom Song Title & Artist
            DrawBottomInfo(canvas, w, h, cx, sy);
        }

        // 8. Muted badge or Flash confirmation banner
        if (!string.IsNullOrEmpty(_flashMsg))
        {
            DrawCenterPill(canvas, cx, cy, _flashMsg, _flashColor);
        }
        else if (!_sliderVisible && _card != null)
        {
            if (_card.IsDualWild)
            {
                bool m0 = _livePart0 < 0.04;
                bool m1 = _livePart1 < 0.04;
                if (m0 && m1) DrawCenterPill(canvas, cx, cy, "MUTED", StemColors.Red);
                else if (m0) DrawCenterPill(canvas, cx - w * 0.19f, cy, "MUTE", StemColors.Red);
                else if (m1) DrawCenterPill(canvas, cx + w * 0.19f, cy, "MUTE", StemColors.Red);
            }
            else if (_liveVol < 0.04)
            {
                DrawCenterPill(canvas, cx, cy, "MUTED", StemColors.Red);
            }
        }

        if (animatingSwitch) PostInvalidateOnAnimation();

        // 9. Crown BPM Dial Overlay (when active)
        if (_bpmDialMode)
        {
            DrawBpmDialOverlay(canvas, w, h, cx, cy, outerR);
            return;
        }

        // Subtle tempo-synced ring breathing when awake & actively playing (zero battery cost when dimmed!)
        bool shouldPulse = !_isDimmed && _connected && !_paused && _card != null && _card.Pad >= 0 && !_sliderVisible &&
                           (_card.IsDualWild ? (_livePart0 >= 0.04 || _livePart1 >= 0.04) : _liveVol >= 0.04);
        if (shouldPulse && !animatingSwitch)
            PostInvalidateDelayed(42);
    }

    private void HandleDialTapTempo()
    {
        ResetBpmDialTimeout();
        HapticRequested?.Invoke("tap");
        long now = SystemClock.ElapsedRealtime();
        if (_tapTempoMs.Count > 0 && now - _tapTempoMs[^1] > 2000) _tapTempoMs.Clear();
        _tapTempoMs.Add(now);
        if (_tapTempoMs.Count > 5) _tapTempoMs.RemoveAt(0);
        if (_tapTempoMs.Count >= 2)
        {
            double avg = (_tapTempoMs[^1] - _tapTempoMs[0]) / (double)(_tapTempoMs.Count - 1);
            if (avg > 250)
            {
                _bpm = Math.Clamp((int)Math.Round(60000.0 / avg), _minBpm, _maxBpm);
                BpmDialChanged?.Invoke(_bpm);
            }
        }
        Invalidate();
    }

    private void DrawBpmDialOverlay(Canvas canvas, float w, float h, float cx, float cy, float outerR)
    {
        _dimPaint.Color = Color.Argb(228, 6, 8, 14);
        canvas.DrawRect(0, 0, w, h, _dimPaint);

        _arcRect.Set(cx - outerR, cy - outerR, cx + outerR, cy + outerR);
        _ringTrackPaint.Alpha = 160;
        canvas.DrawCircle(cx, cy, outerR, _ringTrackPaint);

        float frac = Math.Clamp((_bpm - _minBpm) / (float)Math.Max(1, _maxBpm - _minBpm), 0f, 1f);
        _ringPaint.SetShader(null);
        _ringPaint.Color = StemColors.Cyan;
        canvas.DrawArc(_arcRect, 135f, frac * 270f, false, _ringPaint);

        _faderLabelPaint.Color = StemColors.Cyan;
        canvas.DrawText("CROWN BPM DIAL", cx, h * 0.28f, _faderLabelPaint);

        float savedSz = _faderDbPaint.TextSize;
        _faderDbPaint.TextSize = 36f * _dp;
        canvas.DrawText(_bpm.ToString(), cx, cy + 12f * _dp, _faderDbPaint);
        _faderDbPaint.TextSize = savedSz;

        _metaPaint.Color = Color.White;
        canvas.DrawText("TAP FOR TEMPO", cx, h * 0.67f, _metaPaint);
        _metaPaint.Color = Color.ParseColor("#94A3B8");
        canvas.DrawText("SWIPE TO CLOSE", cx, h * 0.84f, _metaPaint);
        _metaPaint.Color = Color.Argb(195, 198, 214, 236);
    }

    private void DrawOuterVolumeRing(Canvas canvas, float cx, float cy, float outerR)
    {
        _arcRect.Set(cx - outerR, cy - outerR, cx + outerR, cy + outerR);
        int baseAlpha = _isDimmed && !_sliderVisible ? (_ultraDim ? 145 : 200) : 230;
        int alpha = baseAlpha;
        if (!_isDimmed && _connected && !_paused && _card != null && _card.Pad >= 0 && !_sliderVisible)
        {
            double beatSec = 60.0 / Math.Clamp(_bpm, 60, 180);
            double phase = (SystemClock.ElapsedRealtime() / 1000.0 % beatSec) / beatSec;
            double pulse = Math.Pow(Math.Max(0.0, Math.Cos(phase * Math.PI * 2.0)), 4.0);
            alpha = Math.Clamp((int)(195 + pulse * 60), 170, 255);
        }

        // Subtle dark circular track
        _ringTrackPaint.Alpha = _isDimmed && !_sliderVisible ? 90 : 140;
        canvas.DrawCircle(cx, cy, outerR, _ringTrackPaint);

        if (_card != null && _card.IsDualWild && _card.PartLabels.Length == 2)
        {
            _ringPaint.SetShader(null);
            Color cLeft = StemColors.ForPartLabel(_card.PartLabels[0]);
            Color cRight = StemColors.ForPartLabel(_card.PartLabels[1]);

            // Left semicircle rises from bottom (90°) up to top (270°) proportional to Part 0 volume!
            float sweep0 = (float)(Math.Clamp(_livePart0, 0.0, 1.0) * 174.0);
            if (sweep0 > 2f)
            {
                _ringPaint.Color = Color.Argb(alpha, cLeft.R, cLeft.G, cLeft.B);
                canvas.DrawArc(_arcRect, 93f, sweep0, false, _ringPaint);
            }

            // Right semicircle rises from bottom (90°) up to top (-90°) proportional to Part 1 volume!
            float sweep1 = (float)(Math.Clamp(_livePart1, 0.0, 1.0) * 174.0);
            if (sweep1 > 2f)
            {
                _ringPaint.Color = Color.Argb(alpha, cRight.R, cRight.G, cRight.B);
                canvas.DrawArc(_arcRect, 87f, -sweep1, false, _ringPaint);
            }
            return;
        }

        if (_card == null || string.Equals(_card.Type, "wild", StringComparison.OrdinalIgnoreCase))
        {
            _ringPaint.SetShader(new SweepGradient(
                cx, cy,
                new int[]
                {
                    StemColors.Yellow.ToArgb(),
                    StemColors.Pink.ToArgb(),
                    StemColors.Purple.ToArgb(),
                    StemColors.Blue.ToArgb(),
                    StemColors.Green.ToArgb(),
                    StemColors.Yellow.ToArgb()
                },
                null));
            float sweep = _card == null ? 360f : (float)(Math.Clamp(_liveVol, 0.0, 1.0) * 356.0);
            _ringPaint.Alpha = alpha;
            if (sweep > 2f) canvas.DrawArc(_arcRect, -90f, sweep, false, _ringPaint);
            return;
        }

        _ringPaint.SetShader(null);
        Color c = StemColors.ForType(_card.Type);
        float volSweep = (float)(Math.Clamp(_liveVol, 0.0, 1.0) * 356.0);
        if (volSweep > 2f)
        {
            _ringPaint.Color = Color.Argb(alpha, c.R, c.G, c.B);
            canvas.DrawArc(_arcRect, -90f, volSweep, false, _ringPaint);
        }
    }

    private void DrawVolumeOverlay(Canvas canvas, float w, float h, float cx)
    {
        _dimPaint.Color = Color.Argb(125, 0, 0, 0);
        canvas.DrawRect(0, 0, w, h, _dimPaint);

        float topPad = h * 0.14f;
        float botPad = h * 0.14f;
        float trackH = h - topPad - botPad;
        float unityY = topPad + trackH * (float)(1.0 - UnityLevel);

        if (_card!.IsDualWild)
        {
            string l0 = _card.PartLabels.Length > 0 ? _card.PartLabels[0] : "LEFT";
            string l1 = _card.PartLabels.Length > 1 ? _card.PartLabels[1] : "RIGHT";
            Color c0 = StemColors.ForPartLabel(l0);
            Color c1 = StemColors.ForPartLabel(l1);

            float y0 = topPad + trackH * (float)(1.0 - _livePart0);
            float y1 = topPad + trackH * (float)(1.0 - _livePart1);

            int a0 = _activeDragPart == 0 ? 155 : 85;
            _fillPaint.Color = Color.Argb(a0, c0.R, c0.G, c0.B);
            canvas.DrawRect(0, y0, cx - 1f * _dp, h, _fillPaint);

            _linePaint.Color = c0;
            _linePaint.StrokeWidth = 3f * _dp;
            canvas.DrawLine(0, y0, cx - 1f * _dp, y0, _linePaint);

            int a1 = _activeDragPart == 1 ? 155 : 85;
            _fillPaint.Color = Color.Argb(a1, c1.R, c1.G, c1.B);
            canvas.DrawRect(cx + 1f * _dp, y1, w, h, _fillPaint);

            _linePaint.Color = c1;
            _linePaint.StrokeWidth = 3f * _dp;
            canvas.DrawLine(cx + 1f * _dp, y1, w, y1, _linePaint);

            _linePaint.Color = Color.Argb(150, 255, 255, 255);
            _linePaint.StrokeWidth = 1.5f * _dp;
            canvas.DrawLine(cx, 0, cx, h, _linePaint);

            _linePaint.Color = Color.Argb(145, 255, 255, 255);
            _linePaint.StrokeWidth = 1.2f * _dp;
            canvas.DrawLine(0, unityY, w, unityY, _linePaint);

            float lx = cx * 0.53f;
            float rx = cx + (w - cx) * 0.47f;
            _faderLabelPaint.Color = c0;
            canvas.DrawText(l0, lx, h * 0.44f, _faderLabelPaint);
            canvas.DrawText(StemColors.FormatDb(_livePart0), lx, h * 0.56f, _faderDbPaint);

            _faderLabelPaint.Color = c1;
            canvas.DrawText(l1, rx, h * 0.44f, _faderLabelPaint);
            canvas.DrawText(StemColors.FormatDb(_livePart1), rx, h * 0.56f, _faderDbPaint);
        }
        else
        {
            Color c = StemColors.ForType(_card.Type);
            float y = topPad + trackH * (float)(1.0 - _liveVol);

            _fillPaint.Color = Color.Argb(135, c.R, c.G, c.B);
            canvas.DrawRect(0, y, w, h, _fillPaint);

            _linePaint.Color = c;
            _linePaint.StrokeWidth = 3.5f * _dp;
            canvas.DrawLine(0, y, w, y, _linePaint);

            _linePaint.Color = Color.Argb(150, 255, 255, 255);
            _linePaint.StrokeWidth = 1.2f * _dp;
            canvas.DrawLine(0, unityY, w, unityY, _linePaint);

            _faderLabelPaint.Color = c;
            string stemLabel = string.IsNullOrWhiteSpace(_card.Type) ? "VOLUME" : _card.Type.ToUpperInvariant();
            canvas.DrawText(stemLabel, cx, h * 0.44f, _faderLabelPaint);
            canvas.DrawText(StemColors.FormatDb(_liveVol), cx, h * 0.56f, _faderDbPaint);
        }
    }

    private void DrawCardDots(Canvas canvas, float cx, float y)
    {
        int n = _boardCards.Count;
        float spacing = 12f * _dp;
        float startX = cx - (n - 1) * spacing * 0.5f;
        for (int i = 0; i < n; i++)
        {
            float dx = startX + i * spacing;
            bool sel = i == _selectedIndex;
            Color c = StemColors.ForType(_boardCards[i].Type);
            _dotPaint.Color = sel ? c : Color.Argb(135, c.R, c.G, c.B);
            float r = sel ? 4f * _dp : 2.6f * _dp;
            canvas.DrawCircle(dx, y, r, _dotPaint);
            if (sel) canvas.DrawCircle(dx, y, r + 1.1f * _dp, _dotRingPaint);
        }
    }

    private void DrawBottomInfo(Canvas canvas, float w, float h, float cx, float sy)
    {
        if (_card != null && !string.IsNullOrWhiteSpace(_card.Name))
        {
            float songMaxW = w * 0.72f;
            float artistMaxW = w * 0.62f;

            string songFit = TextUtils.Ellipsize(_card.Name, _songPaint, songMaxW, TextUtils.TruncateAt.End!) ?? _card.Name;
            string artistBase = string.IsNullOrWhiteSpace(_card.Artist) ? "OPENMIX" : _card.Artist.ToUpperInvariant();
            string artistFit = TextUtils.Ellipsize(artistBase, _artistPaint, artistMaxW, TextUtils.TruncateAt.End!) ?? artistBase;

            canvas.DrawText(songFit, cx, h * 0.76f + sy, _songPaint);
            canvas.DrawText(artistFit, cx, h * 0.845f + sy, _artistPaint);

            string stemSub = _card.IsDualWild && _card.PartLabels.Length == 2
                ? $"{_card.PartLabels[0]}  |  {_card.PartLabels[1]}"
                : _card.Type.ToUpperInvariant();
            if (!string.IsNullOrWhiteSpace(stemSub))
                canvas.DrawText(stemSub, cx, h * 0.915f + sy, _metaPaint);
        }
        else
        {
            canvas.DrawText("OPENMIX", cx, h * 0.76f + sy, _songPaint);
            canvas.DrawText(_connected ? "PLACE A CARD" : "HOLD TO CONNECT", cx, h * 0.85f + sy, _artistPaint);
        }
    }

    private void DrawCenterPill(Canvas canvas, float cx, float cy, string text, Color accent)
    {
        float tw = _flashTextPaint.MeasureText(text);
        float padH = 12f * _dp;
        float padV = 7f * _dp;
        float halfW = tw * 0.5f + padH;
        float halfH = 10f * _dp + padV;

        _badgeRect.Set(cx - halfW, cy - halfH, cx + halfW, cy + halfH);
        _badgeBgPaint.SetStyle(Paint.Style.Fill);
        _badgeBgPaint.Color = Color.Argb(225, 12, 14, 22);
        canvas.DrawRoundRect(_badgeRect, 999f, 999f, _badgeBgPaint);

        _badgeBgPaint.SetStyle(Paint.Style.Stroke);
        _badgeBgPaint.StrokeWidth = 1.5f * _dp;
        _badgeBgPaint.Color = accent;
        canvas.DrawRoundRect(_badgeRect, 999f, 999f, _badgeBgPaint);

        _flashTextPaint.Color = accent;
        canvas.DrawText(text, cx, cy + 4.5f * _dp, _flashTextPaint);
    }
}
