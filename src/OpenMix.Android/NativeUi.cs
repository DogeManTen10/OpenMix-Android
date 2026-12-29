using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Android.App;
using Android.Graphics;
using Android.Graphics.Drawables;
using Android.Text;
using Android.Views;
using Android.Widget;
using OpenMix.Cards;
using IOPath = System.IO.Path;

namespace OpenMix.Android;

internal sealed class NativeUiController
{
    // Official DropMix palette (matches dm.css / Harmonix swatches)
    private static readonly Color BgStage = Color.ParseColor("#050508");
    private static readonly Color BgWell = Color.ParseColor("#08080D");
    private static readonly Color BgPanel = Color.ParseColor("#101118");
    private static readonly Color BgRaised = Color.ParseColor("#1A1C26");
    private static readonly Color BorderDim = Color.ParseColor("#292B38");
    private static readonly Color TextPrimary = Color.ParseColor("#FFFFFF");
    private static readonly Color TextMuted = Color.ParseColor("#9699AA");

    private static readonly Color DmYellow = Color.ParseColor("#FFF100");   // Lead
    private static readonly Color DmMagenta = Color.ParseColor("#EB0C6D");  // Loop
    private static readonly Color DmBlue = Color.ParseColor("#00BFF3");     // Beat
    private static readonly Color DmGreen = Color.ParseColor("#50B048");    // Bass
    private static readonly Color DmWhite = Color.ParseColor("#F2F2F2");    // FX / Wild

    private static readonly int[] RainbowInts =
    {
        Color.ParseColor("#50B048").ToArgb(),
        Color.ParseColor("#00BFF3").ToArgb(),
        Color.ParseColor("#EB0C6D").ToArgb(),
        Color.ParseColor("#FFF100").ToArgb()
    };

    // Physical DropMix board left-to-right slot colors:
    // Slot 0: Yellow/Magenta, Slot 1: Magenta, Slot 2: Magenta/Blue, Slot 3: Blue, Slot 4: Blue/Green
    private static readonly Color[] SlotColA = { DmYellow, DmMagenta, DmMagenta, DmBlue, DmBlue };
    private static readonly Color[] SlotColB = { DmMagenta, DmMagenta, DmBlue, DmBlue, DmGreen };

    private readonly MainActivity _act;
    private readonly string _root;
    private readonly string _assetsRaw;

    private readonly Dictionary<string, Bitmap?> _uiBitmaps = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, Bitmap?> _artCache = new(StringComparer.OrdinalIgnoreCase);
    private readonly Queue<string> _artOrder = new();

    // Root container for overlays
    private FrameLayout? _rootLayout;

    // Live HUD controls
    private TextView? _modeBadge;
    private TextView? _bpmText;
    private TextView? _keyText;
    private TextView? _transBadge;
    private readonly View?[] _beatDots = new View?[4];
    private View? _boardDot;
    private TextView? _boardPillText;
    private FrameLayout? _dmButtonWrap;
    private TextView? _remoteInfo;
    private LinearLayout? _handBox;
    private LinearLayout? _catalogBox;

    // 5 DropMix square card slots + pulsing lines above each slot
    private readonly FrameLayout?[] _wellRim = new FrameLayout?[5];
    private readonly FrameLayout?[] _cardTile = new FrameLayout?[5];
    private readonly ImageView?[] _emptyFrame = new ImageView?[5];
    private readonly ImageView?[] _slotArt = new ImageView?[5];
    private readonly TextView?[] _slotSilenced = new TextView?[5];
    private readonly View?[,] _pulseBars = new View?[5, 3]; // [slot, level 0..2 from bottom to top]
    private readonly int[] _slotPowerLevel = new int[5];
    private readonly View?[] _ledBarA = new View?[5];
    private readonly View?[] _ledBarB = new View?[5];
    private readonly TextView?[] _slotTitle = new TextView?[5];
    private readonly TextView?[] _slotArtist = new TextView?[5];
    private readonly TextView?[] _slotChip = new TextView?[5];

    private readonly Card?[] _renderedCards = new Card?[5];
    private readonly Color[] _activeGlow = { DmYellow, DmMagenta, DmMagenta, DmBlue, DmGreen };
    private readonly float[] _smoothedLevels = new float[5];
    private int _lastBeatStep = -1;
    private bool _lastTrans;
    private bool _lastArmed;
    private string _lastBpmStr = "";
    private string _lastKeyStr = "";

    private bool _showStartMenu = true;
    private bool _showDigitalCards = false;
    private bool _showBoardPopup = true;
    private bool _initialScanTriggered = false;
    private FrameLayout? _startMenuOverlay;
    private FrameLayout? _boardPopupOverlay;
    private FrameLayout? _cardInfoOverlay;
    private TextView? _boardPopupStatus;

    public NativeUiController(MainActivity act, string root)
    {
        _act = act;
        _root = root;
        _assetsRaw = IOPath.Combine(root, "assets_raw");
    }

    private int Dp(float dp)
    {
        float d = _act.Resources?.DisplayMetrics?.Density ?? 2.5f;
        return Math.Max(1, (int)Math.Round(dp * d));
    }

    private static GradientDrawable RoundPanel(Color fill, Color? stroke = null, float radiusPx = 18f, int strokeW = 2)
    {
        var d = new GradientDrawable();
        d.SetColor(fill);
        d.SetCornerRadius(radiusPx);
        if (stroke.HasValue && strokeW > 0) d.SetStroke(strokeW, stroke.Value);
        return d;
    }

    private static GradientDrawable DualGrad(Color a, Color b, float radiusPx, GradientDrawable.Orientation? orient = null)
    {
        var d = new GradientDrawable(orient ?? GradientDrawable.Orientation.TlBr!, new[] { a.ToArgb(), b.ToArgb() });
        d.SetCornerRadius(radiusPx);
        return d;
    }

    private static GradientDrawable RainbowGrad(float radiusPx, GradientDrawable.Orientation? orient = null)
    {
        var d = new GradientDrawable(orient ?? GradientDrawable.Orientation.LeftRight!, RainbowInts);
        d.SetCornerRadius(radiusPx);
        return d;
    }

    private static Color CardSuitColor(Card? c, int pad)
    {
        if (c == null) return SlotColA[pad % 5];
        return c.Type switch
        {
            CardType.Lead => DmYellow,
            CardType.Loop => DmMagenta,
            CardType.Beat => DmBlue,
            CardType.Bass => DmGreen,
            CardType.Fx => DmWhite,
            CardType.Wild => pad switch { 0 => Color.ParseColor("#F67F37"), 1 => DmMagenta, 2 => Color.ParseColor("#9C4DFF"), 3 => DmBlue, _ => Color.ParseColor("#39B978") },
            _ => DmWhite
        };
    }

    private static bool IsLightColor(Color c) => (c.R * 0.299 + c.G * 0.587 + c.B * 0.114) > 155;

    private Button PillBtn(string text, Color bg, Color? border, Action onClick, int sp = 11, bool solidLight = false)
    {
        var b = new Button(_act) { Text = text, TextSize = sp };
        b.SetAllCaps(true);
        b.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        b.SetTextColor(solidLight ? Color.ParseColor("#07080C") : TextPrimary);
        b.Background = RoundPanel(bg, border ?? BorderDim, Dp(99), Dp(1));
        b.SetPadding(Dp(14), Dp(6), Dp(14), Dp(6));
        b.SetMinimumWidth(0);
        b.SetMinimumHeight(0);
        b.SetMinHeight(Dp(34));
        b.Click += (_, _) => onClick();
        return b;
    }

    public void Build()
    {
        Array.Clear(_renderedCards);
        Array.Clear(_slotPowerLevel);
        _lastBeatStep = -1;
        _lastBpmStr = "";
        _lastKeyStr = "";

        var root = new FrameLayout(_act) { LayoutParameters = new ViewGroup.LayoutParams(-1, -1) };
        root.SetBackgroundColor(BgStage);
        _rootLayout = root;

        // Stage backdrop from DropMix assets_raw
        var stageBmp = LoadUiBitmap("fullmix_backdrop") ?? LoadUiBitmap("bg_gradient");
        if (stageBmp != null)
        {
            var bgImg = new ImageView(_act) { LayoutParameters = new FrameLayout.LayoutParams(-1, -1) };
            bgImg.SetScaleType(ImageView.ScaleType.CenterCrop);
            bgImg.SetImageBitmap(stageBmp);
            bgImg.Alpha = 0.60f;
            root.AddView(bgImg);
        }

        // Vignette dark overlay so neon card rims and pulsing bars pop
        var vignette = new View(_act)
        {
            LayoutParameters = new FrameLayout.LayoutParams(-1, -1),
            Background = new GradientDrawable(GradientDrawable.Orientation.TopBottom,
                new[] { Color.ParseColor("#CC040508").ToArgb(), Color.ParseColor("#5505060A").ToArgb(), Color.ParseColor("#DC040508").ToArgb() })
        };
        root.AddView(vignette);

        var outer = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Vertical,
            LayoutParameters = new FrameLayout.LayoutParams(-1, -1)
        };
        outer.SetPadding(Dp(14), Dp(10), Dp(14), Dp(10));

        // ---- TOP DROPMIX HEADER BAR ----
        outer.AddView(BuildTopBar());

        // ---- MAIN STAGE CONTENT (OPEN 5-SLOT DECK + OPTIONAL DIGITAL CARDS DRAWER) ----
        var dm = _act.Resources?.DisplayMetrics;
        float screenWdp = dm != null && dm.Density > 0 ? dm.WidthPixels / dm.Density : 800f;
        float screenHdp = dm != null && dm.Density > 0 ? dm.HeightPixels / dm.Density : 450f;
        bool showDrawer = _act.RemoteMode || _showDigitalCards;
        bool sideBySide = showDrawer && screenWdp >= 760f && screenWdp > screenHdp * 1.15f;

        var contentArea = new LinearLayout(_act)
        {
            Orientation = sideBySide ? global::Android.Widget.Orientation.Horizontal : global::Android.Widget.Orientation.Vertical,
            LayoutParameters = new LinearLayout.LayoutParams(-1, 0, 1f) { TopMargin = Dp(6) }
        };
        contentArea.SetGravity(GravityFlags.Center);

        var deckHost = new FrameLayout(_act)
        {
            LayoutParameters = sideBySide
                ? new LinearLayout.LayoutParams(0, -1, 1.55f)
                : new LinearLayout.LayoutParams(-1, showDrawer ? 0 : -1, showDrawer ? 1.15f : 1f)
        };
        var openDeck = BuildOpenDeck(screenWdp, screenHdp, showDrawer, sideBySide);
        deckHost.AddView(openDeck);
        contentArea.AddView(deckHost);

        if (showDrawer)
        {
            var drawerScroll = new ScrollView(_act)
            {
                LayoutParameters = sideBySide
                    ? new LinearLayout.LayoutParams(0, -1, 1f) { LeftMargin = Dp(12) }
                    : new LinearLayout.LayoutParams(-1, 0, 0.85f) { TopMargin = Dp(10) }
            };
            var drawerPanel = new LinearLayout(_act)
            {
                Orientation = global::Android.Widget.Orientation.Vertical,
                LayoutParameters = new FrameLayout.LayoutParams(-1, -2)
            };
            drawerPanel.SetPadding(Dp(12), Dp(10), Dp(12), Dp(10));
            drawerPanel.Background = RoundPanel(Color.ParseColor("#D80C0D14"), BorderDim, Dp(16), Dp(1));
            if (_act.RemoteMode) AddRemote(drawerPanel);
            else AddCatalog(drawerPanel);
            drawerScroll.AddView(drawerPanel);
            contentArea.AddView(drawerScroll);
        }

        outer.AddView(contentArea);
        root.AddView(outer);

        _cardInfoOverlay = new FrameLayout(_act)
        {
            LayoutParameters = new FrameLayout.LayoutParams(-1, -1),
            Visibility = ViewStates.Gone
        };
        root.AddView(_cardInfoOverlay);

        _startMenuOverlay = BuildStartMenuOverlay();
        _startMenuOverlay.Visibility = _showStartMenu ? ViewStates.Visible : ViewStates.Gone;
        root.AddView(_startMenuOverlay);

        _boardPopupOverlay = BuildBoardPopupOverlay();
        _boardPopupOverlay.Visibility = _showBoardPopup ? ViewStates.Visible : ViewStates.Gone;
        root.AddView(_boardPopupOverlay);

        if (!_initialScanTriggered)
        {
            _initialScanTriggered = true;
            _act.TriggerBoardScan();
        }
        _act.SetContentView(root);
    }

    private View BuildTopBar()
    {
        var bar = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new LinearLayout.LayoutParams(-1, -2)
        };
        bar.SetGravity(GravityFlags.CenterVertical);

        // Left: Official DropMix Logo + Mode pill
        var brand = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new LinearLayout.LayoutParams(-2, -2)
        };
        brand.SetGravity(GravityFlags.CenterVertical);
        brand.Click += (_, _) =>
        {
            _showStartMenu = true;
            if (_startMenuOverlay != null) _startMenuOverlay.Visibility = ViewStates.Visible;
        };

        var logoBmp = LoadLogoStripped();
        if (logoBmp != null)
        {
            var logoImg = new ImageView(_act)
            {
                LayoutParameters = new LinearLayout.LayoutParams(Dp(128), Dp(32))
            };
            logoImg.SetScaleType(ImageView.ScaleType.FitStart);
            logoImg.SetImageBitmap(logoBmp);
            brand.AddView(logoImg);
        }
        else
        {
            var fallbackLogo = new TextView(_act) { Text = "DROPMIX", TextSize = 20 };
            fallbackLogo.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
            fallbackLogo.SetTextColor(TextPrimary);
            brand.AddView(fallbackLogo);
        }

        _modeBadge = new TextView(_act)
        {
            Text = _act.SelectedMode.ToUpperInvariant(),
            TextSize = 10,
            LayoutParameters = new LinearLayout.LayoutParams(-2, -2) { LeftMargin = Dp(8) }
        };
        _modeBadge.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        _modeBadge.SetTextColor(DmBlue);
        _modeBadge.Background = RoundPanel(Color.ParseColor("#CC0D1019"), DmBlue, Dp(99), Dp(1));
        _modeBadge.SetPadding(Dp(10), Dp(3), Dp(10), Dp(3));
        brand.AddView(_modeBadge);
        bar.AddView(brand);

        // Center: Live BPM / Key / 4-Beat Pulse HUD pill
        var hudOuter = new FrameLayout(_act)
        {
            LayoutParameters = new LinearLayout.LayoutParams(0, -2, 1f) { LeftMargin = Dp(8), RightMargin = Dp(8) }
        };
        var hudPill = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new FrameLayout.LayoutParams(-2, -2, GravityFlags.Center)
        };
        hudPill.SetGravity(GravityFlags.CenterVertical);
        hudPill.SetPadding(Dp(14), Dp(6), Dp(14), Dp(6));
        hudPill.Background = RoundPanel(Color.ParseColor("#C80B0C12"), BorderDim, Dp(99), Dp(1));

        _bpmText = new TextView(_act) { Text = "120 BPM", TextSize = 13 };
        _bpmText.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        _bpmText.SetTextColor(TextPrimary);
        hudPill.AddView(_bpmText);

        var sep = new TextView(_act) { Text = "  ·  ", TextSize = 12 };
        sep.SetTextColor(TextMuted);
        hudPill.AddView(sep);

        _keyText = new TextView(_act) { Text = "READY", TextSize = 12 };
        _keyText.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        _keyText.SetTextColor(DmYellow);
        hudPill.AddView(_keyText);

        var beatRow = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new LinearLayout.LayoutParams(-2, -2) { LeftMargin = Dp(10) }
        };
        beatRow.SetGravity(GravityFlags.CenterVertical);
        for (int b = 0; b < 4; b++)
        {
            var dot = new View(_act)
            {
                LayoutParameters = new LinearLayout.LayoutParams(Dp(8), Dp(8)) { RightMargin = b < 3 ? Dp(4) : 0 },
                Background = RoundPanel(Color.ParseColor("#2A2D3B"), null, Dp(99), 0)
            };
            _beatDots[b] = dot;
            beatRow.AddView(dot);
        }
        hudPill.AddView(beatRow);

        _transBadge = new TextView(_act)
        {
            Text = "TRANSITION",
            TextSize = 10,
            Visibility = ViewStates.Gone,
            LayoutParameters = new LinearLayout.LayoutParams(-2, -2) { LeftMargin = Dp(10) }
        };
        _transBadge.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        _transBadge.SetTextColor(Color.ParseColor("#050508"));
        _transBadge.Background = RainbowGrad(Dp(99));
        _transBadge.SetPadding(Dp(8), Dp(2), Dp(8), Dp(2));
        hudPill.AddView(_transBadge);

        hudOuter.AddView(hudPill);
        bar.AddView(hudOuter);

        // Right: Board Status Pill + Digital Cards toggle + Menu
        var right = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new LinearLayout.LayoutParams(-2, -2)
        };
        right.SetGravity(GravityFlags.CenterVertical);

        var boardPill = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new LinearLayout.LayoutParams(-2, -2) { RightMargin = Dp(8) }
        };
        boardPill.SetGravity(GravityFlags.CenterVertical);
        boardPill.SetPadding(Dp(10), Dp(6), Dp(12), Dp(6));
        boardPill.Background = RoundPanel(Color.ParseColor("#CC0E1018"), BorderDim, Dp(99), Dp(1));
        boardPill.Click += (_, _) =>
        {
            _showBoardPopup = true;
            if (_boardPopupOverlay != null) _boardPopupOverlay.Visibility = ViewStates.Visible;
            _act.TriggerBoardScan();
        };

        _boardDot = new View(_act)
        {
            LayoutParameters = new LinearLayout.LayoutParams(Dp(8), Dp(8)) { RightMargin = Dp(6) },
            Background = RoundPanel(Color.ParseColor("#F59E0B"), null, Dp(99), 0)
        };
        _boardPillText = new TextView(_act) { Text = "BOARD", TextSize = 10 };
        _boardPillText.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        _boardPillText.SetTextColor(TextPrimary);
        boardPill.AddView(_boardDot);
        boardPill.AddView(_boardPillText);
        right.AddView(boardPill);

        var cardsBtn = PillBtn(
            _showDigitalCards ? "Hide Cards" : "Cards",
            _showDigitalCards ? DmWhite : BgRaised,
            _showDigitalCards ? DmWhite : BorderDim,
            () => { _showDigitalCards = !_showDigitalCards; Build(); _act.RefreshNativeUi(true); },
            sp: 10,
            solidLight: _showDigitalCards);
        cardsBtn.LayoutParameters = new LinearLayout.LayoutParams(-2, -2) { RightMargin = Dp(8) };
        right.AddView(cardsBtn);

        var menuBtn = PillBtn("Menu", BgRaised, BorderDim, () =>
        {
            _showStartMenu = true;
            if (_startMenuOverlay != null) _startMenuOverlay.Visibility = ViewStates.Visible;
        }, sp: 10);
        right.AddView(menuBtn);

        bar.AddView(right);
        return bar;
    }

    private View BuildOpenDeck(float screenWdp, float screenHdp, bool showDrawer, bool sideBySide)
    {
        // Open stage layout (no enclosing rectangle!): 5 square DropMix slots + circular DropMix button on right
        var deckWrap = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new FrameLayout.LayoutParams(-1, -2, GravityFlags.Center)
        };
        deckWrap.SetGravity(GravityFlags.CenterVertical);

        // Compute 1:1 square size so all 5 full square artworks fit with zero cropping and zero scroll
        float availW = sideBySide ? screenWdp * 0.56f : screenWdp - 28f;
        float slotMaxW = Math.Max(64f, (availW - 72f - 40f) / 5f);
        float availH = (showDrawer && !sideBySide ? screenHdp * 0.50f : screenHdp) - 165f;
        float squareDp = Math.Clamp(Math.Min(slotMaxW, availH), 72f, 220f);
        int squarePx = Dp(squareDp);

        var slotsRow = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new LinearLayout.LayoutParams(0, -2, 1f)
        };
        slotsRow.SetGravity(GravityFlags.Bottom | GravityFlags.CenterHorizontal);

        for (int i = 0; i < 5; i++)
        {
            int pad = i;
            bool selected = _showDigitalCards && _act.TargetPad == pad;
            Color cA = SlotColA[pad];
            Color cB = SlotColB[pad];

            var col = new LinearLayout(_act)
            {
                Orientation = global::Android.Widget.Orientation.Vertical,
                LayoutParameters = new LinearLayout.LayoutParams(0, -2, 1f) { RightMargin = i < 4 ? Dp(10) : 0 }
            };
            col.SetGravity(GravityFlags.CenterHorizontal);

            // 1) Pulsing DropMix level lines ABOVE the square card art (3 slots stacked bottom->top; lvl 1/2/3 shows 1/2/3 lines)
            var pulseStack = new LinearLayout(_act)
            {
                Orientation = global::Android.Widget.Orientation.Vertical,
                LayoutParameters = new LinearLayout.LayoutParams(squarePx, Dp(34)) { BottomMargin = Dp(8) }
            };
            pulseStack.SetGravity(GravityFlags.Bottom | GravityFlags.CenterHorizontal);
            pulseStack.SetPadding(Dp(6), 0, Dp(6), 0);

            // Add top-to-bottom visually: index 2 (top, lvl 3), index 1 (middle, lvl 2), index 0 (bottom, lvl 1)
            for (int lv = 2; lv >= 0; lv--)
            {
                var line = new View(_act)
                {
                    LayoutParameters = new LinearLayout.LayoutParams(-1, Dp(6)) { TopMargin = lv < 2 ? Dp(5) : 0 },
                    Background = RoundPanel(cA, null, Dp(4), 0),
                    Visibility = ViewStates.Invisible
                };
                _pulseBars[pad, lv] = line;
                pulseStack.AddView(line);
            }
            col.AddView(pulseStack);

            // 2) 1:1 SQUARE card frame floating directly on the stage
            var rim = new FrameLayout(_act)
            {
                LayoutParameters = new LinearLayout.LayoutParams(squarePx, squarePx)
            };
            int rimPad = Dp(selected ? 4 : 3);
            rim.SetPadding(rimPad, rimPad, rimPad, rimPad);
            var rimBg = DualGrad(cA, cB, Dp(14));
            if (selected) rimBg.SetStroke(Dp(2), DmWhite);
            rim.Background = rimBg;

            rim.Click += (_, _) =>
            {
                var curCard = _renderedCards[pad];
                if (curCard != null)
                {
                    ShowCardInfo(curCard, pad);
                }
                else
                {
                    _act.TargetPad = pad;
                    if (_showDigitalCards) { Build(); _act.RefreshNativeUi(true); }
                }
            };
            rim.LongClick += (_, e) =>
            {
                _act.ClearSlot(pad);
                e.Handled = true;
            };

            var pocket = new FrameLayout(_act)
            {
                LayoutParameters = new FrameLayout.LayoutParams(-1, -1),
                Background = RoundPanel(BgWell, null, Dp(11), 0)
            };
            pocket.ClipToOutline = true;

            // Official DropMix empty neon slot frame (shell_slot_04 .. shell_slot_00)
            var emptyImg = new ImageView(_act)
            {
                LayoutParameters = new FrameLayout.LayoutParams(-1, -1)
            };
            emptyImg.SetScaleType(ImageView.ScaleType.FitCenter);
            emptyImg.SetPadding(Dp(6), Dp(6), Dp(6), Dp(6));
            var shellBmp = LoadUiBitmap($"shell_slot_0{4 - pad}");
            if (shellBmp != null) emptyImg.SetImageBitmap(shellBmp);
            emptyImg.Alpha = 0.85f;
            pocket.AddView(emptyImg);

            // Full 1:1 square artwork container (unobstructed full image!)
            var cardTile = new FrameLayout(_act)
            {
                LayoutParameters = new FrameLayout.LayoutParams(-1, -1),
                Visibility = ViewStates.Gone
            };

            var artImg = new ImageView(_act)
            {
                LayoutParameters = new FrameLayout.LayoutParams(-1, -1)
            };
            artImg.SetScaleType(ImageView.ScaleType.FitCenter);
            artImg.SetBackgroundColor(Color.Black);
            cardTile.AddView(artImg);

            // Silenced / Clear overlay
            var silTxt = new TextView(_act)
            {
                Text = "CLEAR",
                TextSize = 14,
                Gravity = GravityFlags.Center,
                Visibility = ViewStates.Gone,
                LayoutParameters = new FrameLayout.LayoutParams(-1, -1)
            };
            silTxt.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
            silTxt.SetTextColor(TextPrimary);
            silTxt.SetBackgroundColor(Color.ParseColor("#B8EB0C6D"));
            cardTile.AddView(silTxt);

            pocket.AddView(cardTile);
            rim.AddView(pocket);
            col.AddView(rim);

            // 3) Sleek dual neon LED bar beneath the square card
            var ledRow = new LinearLayout(_act)
            {
                Orientation = global::Android.Widget.Orientation.Horizontal,
                LayoutParameters = new LinearLayout.LayoutParams(squarePx, Dp(5)) { TopMargin = Dp(8) }
            };
            ledRow.SetPadding(Dp(12), 0, Dp(12), 0);
            var ledA = new View(_act)
            {
                LayoutParameters = new LinearLayout.LayoutParams(0, -1, 1f) { RightMargin = Dp(3) },
                Background = RoundPanel(cA, null, Dp(3), 0),
                Alpha = 0.28f
            };
            var ledB = new View(_act)
            {
                LayoutParameters = new LinearLayout.LayoutParams(0, -1, 1f) { LeftMargin = Dp(3) },
                Background = RoundPanel(cB, null, Dp(3), 0),
                Alpha = 0.28f
            };
            ledRow.AddView(ledA);
            ledRow.AddView(ledB);
            col.AddView(ledRow);

            // 4) Song Title, Artist, and colored Part chip
            var title = new TextView(_act)
            {
                Text = "",
                TextSize = 12,
                Gravity = GravityFlags.Center,
                Ellipsize = TextUtils.TruncateAt.End,
                LayoutParameters = new LinearLayout.LayoutParams(squarePx, -2) { TopMargin = Dp(6) }
            };
            title.SetSingleLine(true);
            title.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
            title.SetTextColor(TextPrimary);
            col.AddView(title);

            var artist = new TextView(_act)
            {
                Text = "",
                TextSize = 10,
                Gravity = GravityFlags.Center,
                Ellipsize = TextUtils.TruncateAt.End,
                LayoutParameters = new LinearLayout.LayoutParams(squarePx, -2)
            };
            artist.SetSingleLine(true);
            artist.SetTextColor(TextMuted);
            col.AddView(artist);

            var chip = new TextView(_act)
            {
                Text = $"SLOT {pad + 1}",
                TextSize = 9,
                Gravity = GravityFlags.Center,
                LayoutParameters = new LinearLayout.LayoutParams(-2, -2) { TopMargin = Dp(4) }
            };
            chip.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
            chip.SetTextColor(TextMuted);
            chip.Background = RoundPanel(Color.ParseColor("#99151620"), BorderDim, Dp(99), Dp(1));
            chip.SetPadding(Dp(8), Dp(2), Dp(8), Dp(2));
            col.AddView(chip);

            _wellRim[pad] = rim;
            _cardTile[pad] = cardTile;
            _emptyFrame[pad] = emptyImg;
            _slotArt[pad] = artImg;
            _slotSilenced[pad] = silTxt;
            _ledBarA[pad] = ledA;
            _ledBarB[pad] = ledB;
            _slotTitle[pad] = title;
            _slotArtist[pad] = artist;
            _slotChip[pad] = chip;

            slotsRow.AddView(col);
        }

        deckWrap.AddView(slotsRow);

        // Circular DropMix Button on the right edge
        int btnSize = Dp(56);
        _dmButtonWrap = new FrameLayout(_act)
        {
            LayoutParameters = new LinearLayout.LayoutParams(btnSize, btnSize) { LeftMargin = Dp(12) },
            Background = RoundPanel(Color.ParseColor("#0E0E13"), Color.ParseColor("#3A3D4D"), btnSize / 2f, Dp(3))
        };
        _dmButtonWrap.Click += (_, _) => _act.TriggerDropMixButton();

        var dmIconBmp = LoadUiBitmap("sys_dropmix_button");
        if (dmIconBmp != null)
        {
            var dmIcon = new ImageView(_act) { LayoutParameters = new FrameLayout.LayoutParams(-1, -1) };
            dmIcon.SetScaleType(ImageView.ScaleType.FitCenter);
            dmIcon.SetPadding(Dp(10), Dp(10), Dp(10), Dp(10));
            dmIcon.SetImageBitmap(dmIconBmp);
            _dmButtonWrap.AddView(dmIcon);
        }
        else
        {
            var dmTxt = new TextView(_act) { Text = "DM", TextSize = 14, Gravity = GravityFlags.Center, LayoutParameters = new FrameLayout.LayoutParams(-1, -1) };
            dmTxt.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
            dmTxt.SetTextColor(TextPrimary);
            _dmButtonWrap.AddView(dmTxt);
        }
        deckWrap.AddView(_dmButtonWrap);

        return deckWrap;
    }

    // ---- CARD INFO MODAL (tap any placed card to inspect Art, Song, Artist, Illustrator, Pack, Key/BPM, Credits) ----

    private void ShowCardInfo(Card card, int pad)
    {
        if (_cardInfoOverlay == null) return;
        _cardInfoOverlay.RemoveAllViews();
        _cardInfoOverlay.SetBackgroundColor(Color.ParseColor("#D8040508"));
        _cardInfoOverlay.Clickable = true;
        _cardInfoOverlay.Click += (_, _) => HideCardInfo();

        Color suitCol = CardSuitColor(card, pad);
        bool isWild = card.Type == CardType.Wild;

        var modal = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Vertical,
            LayoutParameters = new FrameLayout.LayoutParams(ModalWidthPx(640, 0.92f), -2, GravityFlags.Center)
        };
        modal.Clickable = true;
        modal.SetPadding(Dp(20), Dp(18), Dp(20), Dp(18));
        modal.Background = RoundPanel(Color.ParseColor("#F50C0D14"), isWild ? DmWhite : suitCol, Dp(20), Dp(2));

        // Top color accent bar
        var topAccent = new View(_act)
        {
            LayoutParameters = new LinearLayout.LayoutParams(-1, Dp(4)) { BottomMargin = Dp(14) },
            Background = isWild ? RainbowGrad(Dp(2)) : RoundPanel(suitCol, null, Dp(2), 0)
        };
        modal.AddView(topAccent);

        // Main horizontal body: square full art on left + metadata on right
        var body = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new LinearLayout.LayoutParams(-1, -2)
        };
        body.SetGravity(GravityFlags.Top);

        int artBoxSize = Dp(185);
        var artRim = new FrameLayout(_act)
        {
            LayoutParameters = new LinearLayout.LayoutParams(artBoxSize, artBoxSize) { RightMargin = Dp(18) },
            Background = isWild ? RainbowGrad(Dp(14), GradientDrawable.Orientation.TlBr) : RoundPanel(suitCol, null, Dp(14), 0)
        };
        artRim.SetPadding(Dp(3), Dp(3), Dp(3), Dp(3));

        var artInner = new FrameLayout(_act)
        {
            LayoutParameters = new FrameLayout.LayoutParams(-1, -1),
            Background = RoundPanel(Color.Black, null, Dp(11), 0)
        };
        artInner.ClipToOutline = true;
        var artImg = new ImageView(_act) { LayoutParameters = new FrameLayout.LayoutParams(-1, -1) };
        artImg.SetScaleType(ImageView.ScaleType.FitCenter);
        var bmp = LoadArt(card, highRes: true);
        if (bmp != null) artImg.SetImageBitmap(bmp);
        artInner.AddView(artImg);
        artRim.AddView(artInner);
        body.AddView(artRim);

        // Right metadata scroll column
        var infoScroll = new ScrollView(_act)
        {
            LayoutParameters = new LinearLayout.LayoutParams(0, -2, 1f)
        };
        var infoCol = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Vertical,
            LayoutParameters = new FrameLayout.LayoutParams(-1, -2)
        };

        // Song Title
        var songTv = new TextView(_act) { Text = card.Name, TextSize = 20 };
        songTv.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        songTv.SetTextColor(TextPrimary);
        infoCol.AddView(songTv);

        // Song Artist (+ Year)
        string artistLine = string.IsNullOrWhiteSpace(card.Year) ? card.Artist : $"{card.Artist}  ({card.Year})";
        var artistTv = new TextView(_act)
        {
            Text = artistLine,
            TextSize = 14,
            LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { TopMargin = Dp(2), BottomMargin = Dp(10) }
        };
        artistTv.SetTextColor(Color.ParseColor("#D0D3E2"));
        infoCol.AddView(artistTv);

        // Badges row: Card Type + Power Level + Key/Mode + BPM
        var badgeRow = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { BottomMargin = Dp(12) }
        };
        badgeRow.SetGravity(GravityFlags.CenterVertical);

        var typePill = new TextView(_act)
        {
            Text = card.Type.ToString().ToUpperInvariant(),
            TextSize = 10,
            LayoutParameters = new LinearLayout.LayoutParams(-2, -2) { RightMargin = Dp(8) }
        };
        typePill.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        typePill.Background = isWild ? RainbowGrad(Dp(99)) : RoundPanel(suitCol, null, Dp(99), 0);
        typePill.SetTextColor(isWild || IsLightColor(suitCol) ? Color.ParseColor("#050508") : TextPrimary);
        typePill.SetPadding(Dp(10), Dp(3), Dp(10), Dp(3));
        badgeRow.AddView(typePill);

        if (card.Power > 0)
        {
            var pwrPill = new TextView(_act)
            {
                Text = $"LVL {card.Power}",
                TextSize = 10,
                LayoutParameters = new LinearLayout.LayoutParams(-2, -2) { RightMargin = Dp(8) }
            };
            pwrPill.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
            pwrPill.SetTextColor(TextPrimary);
            pwrPill.Background = RoundPanel(BgRaised, BorderDim, Dp(99), Dp(1));
            pwrPill.SetPadding(Dp(9), Dp(3), Dp(9), Dp(3));
            badgeRow.AddView(pwrPill);
        }

        string musicMeta = FormatCardMusicMeta(card);
        if (!string.IsNullOrEmpty(musicMeta))
        {
            var metaTv = new TextView(_act) { Text = musicMeta, TextSize = 11 };
            metaTv.SetTextColor(TextMuted);
            badgeRow.AddView(metaTv);
        }
        infoCol.AddView(badgeRow);

        // Helper for clean labeled detail rows
        void AddDetailRow(string label, string value, Bitmap? iconBmp = null)
        {
            if (string.IsNullOrWhiteSpace(value)) return;
            var r = new LinearLayout(_act)
            {
                Orientation = global::Android.Widget.Orientation.Horizontal,
                LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { BottomMargin = Dp(6) }
            };
            r.SetGravity(GravityFlags.CenterVertical);

            var lbl = new TextView(_act)
            {
                Text = label.ToUpperInvariant(),
                TextSize = 10,
                LayoutParameters = new LinearLayout.LayoutParams(Dp(78), -2)
            };
            lbl.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
            lbl.SetTextColor(TextMuted);
            r.AddView(lbl);

            if (iconBmp != null)
            {
                var iv = new ImageView(_act)
                {
                    LayoutParameters = new LinearLayout.LayoutParams(Dp(20), Dp(20)) { RightMargin = Dp(6) }
                };
                iv.SetScaleType(ImageView.ScaleType.FitCenter);
                iv.SetImageBitmap(iconBmp);
                r.AddView(iv);
            }

            var val = new TextView(_act)
            {
                Text = value,
                TextSize = 12,
                LayoutParameters = new LinearLayout.LayoutParams(0, -2, 1f)
            };
            val.SetTextColor(TextPrimary);
            r.AddView(val);
            infoCol.AddView(r);
        }

        // Illustrator (who made the art)
        AddDetailRow("Art By", string.IsNullOrWhiteSpace(card.Illustrator) ? "Unknown" : card.Illustrator);

        // Pack / Playlist info (from DeckCatalog + Views.Print + series icon)
        var (packText, packIconBmp) = ResolvePackInfo(card);
        AddDetailRow("Pack", packText, packIconBmp);

        // Instruments
        if (card.Instruments is { Length: > 0 })
            AddDetailRow("Parts", string.Join(", ", card.Instruments.Distinct(StringComparer.OrdinalIgnoreCase)));

        // Genres
        if (card.Genres is { Length: > 0 })
        {
            var genres = card.Genres.Select(g => g.StartsWith("genre_", StringComparison.OrdinalIgnoreCase) ? g[6..] : g)
                .Select(g => g.Length > 0 ? char.ToUpperInvariant(g[0]) + g[1..] : g);
            AddDetailRow("Genre", string.Join(", ", genres));
        }

        // Credits (if present)
        if (!string.IsNullOrWhiteSpace(card.Credits))
        {
            var credTv = new TextView(_act)
            {
                Text = card.Credits,
                TextSize = 9,
                LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { TopMargin = Dp(6) }
            };
            credTv.SetTextColor(TextMuted);
            infoCol.AddView(credTv);
        }

        infoScroll.AddView(infoCol);
        body.AddView(infoScroll);
        modal.AddView(body);

        // Bottom actions
        var actions = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { TopMargin = Dp(14) }
        };
        actions.SetGravity(GravityFlags.Right | GravityFlags.CenterVertical);

        var clearBtn = PillBtn($"Clear Slot {pad + 1}", Color.ParseColor("#2B1220"), DmMagenta, () =>
        {
            HideCardInfo();
            _act.ClearSlot(pad);
        }, 11);
        clearBtn.LayoutParameters = new LinearLayout.LayoutParams(-2, -2) { RightMargin = Dp(10) };

        var closeBtn = PillBtn("Close", DmWhite, DmWhite, HideCardInfo, 11, solidLight: true);

        actions.AddView(clearBtn);
        actions.AddView(closeBtn);
        modal.AddView(actions);

        _cardInfoOverlay.AddView(modal);
        _cardInfoOverlay.Visibility = ViewStates.Visible;
    }

    private void HideCardInfo()
    {
        if (_cardInfoOverlay != null)
            _cardInfoOverlay.Visibility = ViewStates.Gone;
    }

    private static string FormatCardMusicMeta(Card card)
    {
        var parts = new List<string>();
        if (card.Key != MusicKey.None)
        {
            string kName = card.Key.ToString() switch
            {
                "Cs" => "C#", "Ds" => "Eb", "Fs" => "F#", "Gs" => "Ab", "As" => "Bb", var s => s
            };
            string mode = card.Mode == MusicMode.Minor ? "min" : card.Mode == MusicMode.Major ? "maj" : "";
            parts.Add(string.IsNullOrEmpty(mode) ? kName : $"{kName} {mode}");
        }
        if (card.Tempo > 0) parts.Add($"{Math.Round(card.Tempo)} BPM");
        return string.Join(" · ", parts);
    }

    private (string text, Bitmap? icon) ResolvePackInfo(Card card)
    {
        DeckInfo? deck = !string.IsNullOrWhiteSpace(card.Icon)
            ? _act.Decks?.Decks.FirstOrDefault(d => string.Equals(d.Icon, card.Icon, StringComparison.OrdinalIgnoreCase))
            : null;
        string packName = deck?.Name ?? (!string.IsNullOrWhiteSpace(card.Icon) ? DeckCatalog.Pretty(card.Icon) : "DropMix");
        string kindText = deck != null
            ? (deck.Kind switch
            {
                "Starter" => "Starter Pack",
                "Playlist" => "Playlist Pack",
                "Discovery" => "Discover Pack",
                "Season 2" => "Season 2 Playlist",
                "Bonus" => "Baffler Bonus",
                "Promo" => "Promo Card",
                _ => deck.Kind
            })
            : "";
        string seasonText = deck != null && deck.Season > 0 ? $"S{deck.Season}" : "";
        string numText = Views.Print.TryGetValue(card.Cid, out var pi)
            ? (pi.count > 0 ? $"#{pi.index:00}/{pi.count}" : pi.print)
            : "";
        string printId = Views.Print.TryGetValue(card.Cid, out var pj) && !string.IsNullOrWhiteSpace(pj.print)
            ? pj.print
            : "";

        var details = new List<string> { packName };
        if (!string.IsNullOrEmpty(kindText)) details.Add(kindText);
        if (!string.IsNullOrEmpty(seasonText)) details.Add(seasonText);
        if (!string.IsNullOrEmpty(numText)) details.Add(numText);
        else if (!string.IsNullOrEmpty(printId)) details.Add(printId);

        Bitmap? iconBmp = !string.IsNullOrWhiteSpace(card.Icon) ? LoadUiBitmap(card.Icon) : null;
        return (string.Join("  ·  ", details), iconBmp);
    }

    private void AddRemote(LinearLayout parent)
    {
        _remoteInfo = new TextView(_act) { Text = "Remote Hand", TextSize = 13 };
        _remoteInfo.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        _remoteInfo.SetTextColor(TextPrimary);
        _remoteInfo.SetPadding(0, 0, 0, Dp(8));
        parent.AddView(_remoteInfo);

        var row = new LinearLayout(_act) { Orientation = global::Android.Widget.Orientation.Horizontal, LayoutParameters = new LinearLayout.LayoutParams(-1, -2) };
        var draw = PillBtn("Draw", DmBlue, DmBlue, () => _act.RemoteDraw(), 11, solidLight: true);
        draw.LayoutParameters = new LinearLayout.LayoutParams(-2, -2) { RightMargin = Dp(8) };
        var undo = PillBtn("Undo", BgRaised, BorderDim, () => _act.RemoteUndo(), 11);
        row.AddView(draw);
        row.AddView(undo);
        parent.AddView(row);

        _handBox = new LinearLayout(_act) { Orientation = global::Android.Widget.Orientation.Vertical, LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { TopMargin = Dp(8) } };
        parent.AddView(_handBox);
    }

    private void AddCatalog(LinearLayout parent)
    {
        // Slot selector pills (1..5) + Clear button so tapping cards on stage can still open Card Info
        var slotPickRow = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { BottomMargin = Dp(8) }
        };
        slotPickRow.SetGravity(GravityFlags.CenterVertical);
        for (int s = 0; s < 5; s++)
        {
            int idx = s;
            bool isSel = _act.TargetPad == idx;
            var sb = PillBtn($"{idx + 1}", isSel ? SlotColA[idx] : BgWell, SlotColA[idx], () =>
            {
                _act.TargetPad = idx;
                Build();
                _act.RefreshNativeUi(true);
            }, 10, solidLight: isSel && IsLightColor(SlotColA[idx]));
            sb.SetPadding(Dp(10), Dp(4), Dp(10), Dp(4));
            sb.LayoutParameters = new LinearLayout.LayoutParams(0, -2, 1f) { RightMargin = Dp(5) };
            slotPickRow.AddView(sb);
        }
        var clearBtn = PillBtn("Clear", Color.ParseColor("#2B1220"), DmMagenta, () => _act.ClearSlot(_act.TargetPad), 10);
        clearBtn.SetPadding(Dp(10), Dp(4), Dp(10), Dp(4));
        slotPickRow.AddView(clearBtn);
        parent.AddView(slotPickRow);

        var et = new EditText(_act)
        {
            Hint = $"Search song/artist for Slot {_act.TargetPad + 1}...",
            Text = _act.CardFilter,
            TextSize = 12,
            LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { BottomMargin = Dp(8) }
        };
        et.SetSingleLine(true);
        et.SetTextColor(TextPrimary);
        et.SetHintTextColor(TextMuted);
        et.Background = RoundPanel(BgWell, BorderDim, Dp(10), Dp(1));
        et.SetPadding(Dp(12), Dp(8), Dp(12), Dp(8));
        et.TextChanged += (_, e) => { _act.CardFilter = e.Text?.ToString() ?? ""; PopulateCatalog(); };
        parent.AddView(et);

        _catalogBox = new LinearLayout(_act) { Orientation = global::Android.Widget.Orientation.Vertical, LayoutParameters = new LinearLayout.LayoutParams(-1, -2) };
        parent.AddView(_catalogBox);
        PopulateCatalog();
    }

    private void PopulateCatalog()
    {
        if (_catalogBox == null || _act.Db == null) return;
        _catalogBox.RemoveAllViews();
        foreach (var c in _act.Db.Cards.Where(x => string.IsNullOrWhiteSpace(_act.CardFilter)
            || x.Name.Contains(_act.CardFilter, StringComparison.OrdinalIgnoreCase)
            || x.Artist.Contains(_act.CardFilter, StringComparison.OrdinalIgnoreCase)).Take(28))
        {
            var card = c;
            Color suitCol = CardSuitColor(card, _act.TargetPad);
            var row = new LinearLayout(_act)
            {
                Orientation = global::Android.Widget.Orientation.Horizontal,
                LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { BottomMargin = Dp(5) }
            };
            row.SetGravity(GravityFlags.CenterVertical);
            row.SetPadding(Dp(10), Dp(7), Dp(10), Dp(7));
            row.Background = RoundPanel(BgPanel, BorderDim, Dp(10), Dp(1));
            row.Click += (_, _) => _act.PlayCard(card);

            var swatch = new View(_act)
            {
                LayoutParameters = new LinearLayout.LayoutParams(Dp(6), Dp(26)) { RightMargin = Dp(10) },
                Background = card.Type == CardType.Wild ? RainbowGrad(Dp(3), GradientDrawable.Orientation.TopBottom) : RoundPanel(suitCol, null, Dp(3), 0)
            };
            row.AddView(swatch);

            var txtCol = new LinearLayout(_act) { Orientation = global::Android.Widget.Orientation.Vertical, LayoutParameters = new LinearLayout.LayoutParams(0, -2, 1f) };
            var name = new TextView(_act) { Text = card.Name, TextSize = 12, Ellipsize = TextUtils.TruncateAt.End };
            name.SetSingleLine(true);
            name.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
            name.SetTextColor(TextPrimary);
            var art = new TextView(_act) { Text = $"{card.Artist}  ·  {card.Type.ToString().ToUpperInvariant()}  ·  LVL {card.Power}", TextSize = 10, Ellipsize = TextUtils.TruncateAt.End };
            art.SetSingleLine(true);
            art.SetTextColor(TextMuted);
            txtCol.AddView(name);
            txtCol.AddView(art);
            row.AddView(txtCol);

            _catalogBox.AddView(row);
        }
    }

    public void Refresh(string boardState, (Card? card, string?[] parts, bool silenced)[] slots, Card[] hand)
    {
        bool connected = string.Equals(boardState, "connected", StringComparison.OrdinalIgnoreCase);
        if (_modeBadge != null) _modeBadge.Text = _act.SelectedMode.ToUpperInvariant();
        if (_boardDot != null)
            _boardDot.Background = RoundPanel(connected ? DmGreen : Color.ParseColor("#F59E0B"), null, Dp(99), 0);
        if (_boardPillText != null)
            _boardPillText.Text = connected ? "BOARD" : "SCAN";

        if (_boardPopupStatus != null)
        {
            _boardPopupStatus.Text = connected
                ? "DropMix board connected!"
                : "Searching via Bluetooth LE — press the DropMix button on your board to wake it.";
            if (connected && _showBoardPopup)
            {
                _showBoardPopup = false;
                if (_boardPopupOverlay != null) _boardPopupOverlay.Visibility = ViewStates.Gone;
            }
        }

        for (int i = 0; i < 5; i++)
        {
            var hasSlot = slots != null && i < slots.Length;
            var card = hasSlot ? slots![i].card : null;
            var parts = hasSlot ? slots![i].parts : null;
            var silenced = hasSlot && slots![i].silenced;

            bool cardChanged = !ReferenceEquals(_renderedCards[i], card);
            _renderedCards[i] = card;

            Color glowCol = CardSuitColor(card, i);
            _activeGlow[i] = glowCol;

            int pwr = card != null ? Math.Clamp(card.Power > 0 ? card.Power : 1, 1, 3) : 0;
            _slotPowerLevel[i] = pwr;

            // Show exactly 1, 2, or 3 pulsing lines above the square card art
            for (int lv = 0; lv < 3; lv++)
            {
                var line = _pulseBars[i, lv];
                if (line == null) continue;
                bool visible = lv < pwr;
                line.Visibility = visible ? ViewStates.Visible : ViewStates.Invisible;
                if (visible && cardChanged)
                {
                    line.Background = card?.Type == CardType.Wild
                        ? RainbowGrad(Dp(4))
                        : RoundPanel(glowCol, null, Dp(4), 0);
                }
            }

            if (_emptyFrame[i] != null)
                _emptyFrame[i]!.Visibility = card == null ? ViewStates.Visible : ViewStates.Gone;

            if (_cardTile[i] != null)
                _cardTile[i]!.Visibility = card != null ? ViewStates.Visible : ViewStates.Gone;

            if (cardChanged && _slotArt[i] != null)
            {
                var bmp = card != null ? LoadArt(card, highRes: false) : null;
                if (bmp != null) _slotArt[i]!.SetImageBitmap(bmp);
                else _slotArt[i]!.SetImageDrawable(null);
            }

            if (_slotSilenced[i] != null)
                _slotSilenced[i]!.Visibility = card != null && silenced ? ViewStates.Visible : ViewStates.Gone;

            if (_slotTitle[i] != null)
                _slotTitle[i]!.Text = card != null ? card.Name : "";

            if (_slotArtist[i] != null)
                _slotArtist[i]!.Text = card != null ? card.Artist : "";

            if (_slotChip[i] != null)
            {
                if (card != null)
                {
                    string partText = (parts != null && parts.Any(p => p != null))
                        ? string.Join(" + ", parts.Where(p => p != null).Select(p => p!.ToUpperInvariant()))
                        : card.Type.ToString().ToUpperInvariant();
                    _slotChip[i]!.Text = silenced ? "MUTED" : partText;
                    if (card.Type == CardType.Wild)
                    {
                        _slotChip[i]!.Background = RainbowGrad(Dp(99));
                        _slotChip[i]!.SetTextColor(Color.ParseColor("#050508"));
                    }
                    else
                    {
                        _slotChip[i]!.Background = RoundPanel(silenced ? DmMagenta : glowCol, null, Dp(99), 0);
                        _slotChip[i]!.SetTextColor(!silenced && IsLightColor(glowCol) ? Color.ParseColor("#050508") : TextPrimary);
                    }
                }
                else
                {
                    _slotChip[i]!.Text = $"SLOT {i + 1}";
                    _slotChip[i]!.Background = RoundPanel(Color.ParseColor("#99151620"), BorderDim, Dp(99), Dp(1));
                    _slotChip[i]!.SetTextColor(TextMuted);
                }
            }
        }

        if (_act.RemoteMode && _handBox != null)
        {
            _handBox.RemoveAllViews();
            if (_remoteInfo != null) _remoteInfo.Text = $"Remote Hand ({hand.Length}) → Slot {_act.TargetPad + 1}";
            foreach (var c in hand)
            {
                var card = c;
                var hb = PillBtn($"Play → Slot {_act.TargetPad + 1}: {card.Name}", BgRaised, BorderDim, () => _act.PlayCard(card), 11);
                hb.Gravity = GravityFlags.Left | GravityFlags.CenterVertical;
                hb.LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { BottomMargin = Dp(5) };
                _handBox.AddView(hb);
            }
        }
    }

    public void UpdateLiveHud(double bpm, string keyLabel, double beatPos, bool hasMusic, bool transitioning)
    {
        string bpmStr = $"{Math.Round(bpm)} BPM";
        if (_bpmText != null && bpmStr != _lastBpmStr) { _bpmText.Text = bpmStr; _lastBpmStr = bpmStr; }

        string keyStr = hasMusic ? (string.IsNullOrEmpty(keyLabel) ? "FREE" : keyLabel.ToUpperInvariant()) : "DROP A CARD";
        if (_keyText != null && keyStr != _lastKeyStr) { _keyText.Text = keyStr; _lastKeyStr = keyStr; }

        if (_transBadge != null && transitioning != _lastTrans)
        {
            _lastTrans = transitioning;
            _transBadge.Visibility = transitioning ? ViewStates.Visible : ViewStates.Gone;
        }

        int beatStep = hasMusic ? ((int)Math.Floor(beatPos) % 4 + 4) % 4 : -1;
        if (beatStep != _lastBeatStep)
        {
            _lastBeatStep = beatStep;
            Color[] beatCols = { DmYellow, DmMagenta, DmBlue, DmGreen };
            for (int b = 0; b < 4; b++)
            {
                if (_beatDots[b] == null) continue;
                bool active = b == beatStep;
                _beatDots[b]!.Background = RoundPanel(active ? beatCols[b] : Color.ParseColor("#262936"), null, Dp(99), 0);
                _beatDots[b]!.ScaleX = active ? 1.3f : 1f;
                _beatDots[b]!.ScaleY = active ? 1.3f : 1f;
            }
        }

        bool armed = hasMusic && !transitioning;
        if (_dmButtonWrap != null && armed != _lastArmed)
        {
            _lastArmed = armed;
            int btnSize = Dp(56);
            _dmButtonWrap.Background = RoundPanel(
                Color.ParseColor("#0E0E13"),
                armed ? DmWhite : Color.ParseColor("#323545"),
                btnSize / 2f,
                Dp(armed ? 3 : 2));
        }
    }

    public void UpdateSlotLevels(float[] levels, bool transitioning)
    {
        double phaseSec = DateTime.UtcNow.Ticks / 10_000_000.0;
        for (int i = 0; i < 5; i++)
        {
            bool hasCard = _renderedCards[i] != null;
            float raw = hasCard && levels != null && i < levels.Length ? Math.Clamp(levels[i], 0f, 1f) : 0f;
            if (transitioning && hasCard)
                raw = 0.50f + 0.50f * MathF.Abs(MathF.Sin((float)(phaseSec * 7.5 + i * 0.7)));

            _smoothedLevels[i] = raw > _smoothedLevels[i]
                ? _smoothedLevels[i] + (raw - _smoothedLevels[i]) * 0.72f
                : _smoothedLevels[i] * 0.76f;

            float lvl = _smoothedLevels[i];

            // Animate the 1 / 2 / 3 DropMix pulsing lines above the square card art
            int pwr = _slotPowerLevel[i];
            if (hasCard && pwr > 0)
            {
                for (int lv = 0; lv < pwr; lv++)
                {
                    var line = _pulseBars[i, lv];
                    if (line == null) continue;
                    // Bottom bar (lv=0) lights earliest, upper bars (lv=1,2) kick in on louder beats!
                    float thresh = lv * 0.24f;
                    float seg = Math.Clamp((lvl - thresh) / Math.Max(0.25f, 1f - thresh), 0f, 1f);
                    // Keep a subtle idle breathing pulse even during quiet rests so lines feel alive
                    float idle = 0.28f + 0.08f * MathF.Sin((float)(phaseSec * 4.0 + i + lv * 0.9));
                    float energy = Math.Clamp(idle + seg * 0.72f, 0.22f, 1f);
                    line.Alpha = energy;
                    line.ScaleX = 0.84f + energy * 0.16f;
                    line.ScaleY = 0.85f + energy * 0.45f;
                }
            }

            float ledAlpha = hasCard ? Math.Clamp(0.38f + lvl * 0.62f, 0.35f, 1f) : 0.22f;
            if (_ledBarA[i] != null) _ledBarA[i]!.Alpha = ledAlpha;
            if (_ledBarB[i] != null) _ledBarB[i]!.Alpha = ledAlpha;

            if (_wellRim[i] != null)
            {
                bool selected = _showDigitalCards && _act.TargetPad == i;
                if (hasCard)
                {
                    Color c = _activeGlow[i];
                    var bg = _renderedCards[i]?.Type == CardType.Wild
                        ? RainbowGrad(Dp(14), GradientDrawable.Orientation.TlBr)
                        : RoundPanel(BlendColor(c, DmWhite, lvl * 0.35f), selected ? DmWhite : null, Dp(14), selected ? Dp(2) : 0);
                    _wellRim[i]!.Background = bg;
                    _wellRim[i]!.Alpha = Math.Clamp(0.78f + lvl * 0.22f, 0.78f, 1f);
                }
                else
                {
                    var bg = DualGrad(SlotColA[i], SlotColB[i], Dp(14));
                    if (selected) bg.SetStroke(Dp(2), DmWhite);
                    _wellRim[i]!.Background = bg;
                    _wellRim[i]!.Alpha = selected ? 1f : 0.55f;
                }
            }
        }
    }

    private int ModalWidthPx(float maxDp, float widthFraction)
    {
        var dm = _act.Resources?.DisplayMetrics;
        if (dm == null || dm.Density <= 0f || dm.WidthPixels <= 0) return 560;
        int maxPx = (int)Math.Round(maxDp * dm.Density);
        int fracPx = (int)Math.Round(dm.WidthPixels * Math.Clamp(widthFraction, 0.5f, 0.94f));
        int minPx = (int)Math.Round(280f * dm.Density);
        return Math.Max(minPx, Math.Min(maxPx, fracPx));
    }

    private static Color BlendColor(Color a, Color b, float t)
    {
        t = Math.Clamp(t, 0f, 1f);
        return Color.Rgb(
            (byte)(a.R + (b.R - a.R) * t),
            (byte)(a.G + (b.G - a.G) * t),
            (byte)(a.B + (b.B - a.B) * t));
    }

    private FrameLayout BuildStartMenuOverlay()
    {
        var backdrop = new FrameLayout(_act) { LayoutParameters = new FrameLayout.LayoutParams(-1, -1) };
        backdrop.SetBackgroundColor(Color.ParseColor("#F5040508"));
        backdrop.Clickable = true;

        var splashBmp = LoadUiBitmap("splashscreen_backdrop") ?? LoadUiBitmap("fullmix_backdrop");
        if (splashBmp != null)
        {
            var img = new ImageView(_act) { LayoutParameters = new FrameLayout.LayoutParams(-1, -1) };
            img.SetScaleType(ImageView.ScaleType.CenterCrop);
            img.SetImageBitmap(splashBmp);
            img.Alpha = 0.40f;
            backdrop.AddView(img);
        }

        var scroll = new ScrollView(_act)
        {
            LayoutParameters = new FrameLayout.LayoutParams(ModalWidthPx(580, 0.92f), -2, GravityFlags.Center)
        };
        var card = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Vertical,
            LayoutParameters = new FrameLayout.LayoutParams(-1, -2)
        };
        card.SetPadding(Dp(24), Dp(22), Dp(24), Dp(22));
        card.Background = RoundPanel(Color.ParseColor("#EB0A0B10"), Color.ParseColor("#2C2F3E"), Dp(22), Dp(2));

        var rainbowBar = new View(_act)
        {
            LayoutParameters = new LinearLayout.LayoutParams(-1, Dp(5)) { BottomMargin = Dp(16) },
            Background = RainbowGrad(Dp(3))
        };
        card.AddView(rainbowBar);

        var logoBmp = LoadLogoStripped();
        if (logoBmp != null)
        {
            var logo = new ImageView(_act)
            {
                LayoutParameters = new LinearLayout.LayoutParams(-1, Dp(62)) { BottomMargin = Dp(6) }
            };
            logo.SetScaleType(ImageView.ScaleType.FitCenter);
            logo.SetImageBitmap(logoBmp);
            card.AddView(logo);
        }
        else
        {
            var title = new TextView(_act) { Text = "DROPMIX", TextSize = 32, Gravity = GravityFlags.Center };
            title.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
            title.SetTextColor(TextPrimary);
            card.AddView(title);
        }

        var sub = new TextView(_act) { Text = "SELECT A GAME MODE", TextSize = 11, Gravity = GravityFlags.Center };
        sub.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        sub.SetTextColor(TextMuted);
        sub.SetPadding(0, 0, 0, Dp(16));
        card.AddView(sub);

        var playBtn = PillBtn($"PLAY  {_act.SelectedMode.ToUpperInvariant()}", DmWhite, DmWhite, () =>
        {
            _showStartMenu = false;
            if (_startMenuOverlay != null) _startMenuOverlay.Visibility = ViewStates.Gone;
        }, sp: 14, solidLight: true);
        playBtn.SetPadding(Dp(20), Dp(12), Dp(20), Dp(12));
        playBtn.LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { BottomMargin = Dp(14) };
        card.AddView(playBtn);

        var modes = new (string id, string title, string desc, string icon, Color accent)[]
        {
            ("freestyle", "FREESTYLE", "Mix freely with unlimited combos", "equalizer", DmBlue),
            ("party", "PARTY", "Team up to hit crowd requests", "sys_party", DmYellow),
            ("clash", "CLASH", "1v1 or 2v2 head-to-head battles", "sys_clash", DmMagenta),
            ("mixgrid", "MIXGRID", "Structured mix puzzle challenge", "wild", DmGreen)
        };

        for (int r = 0; r < 2; r++)
        {
            var row = new LinearLayout(_act)
            {
                Orientation = global::Android.Widget.Orientation.Horizontal,
                LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { BottomMargin = Dp(8) }
            };
            for (int c = 0; c < 2; c++)
            {
                var (id, mTitle, mDesc, iconKey, accent) = modes[r * 2 + c];
                var modeId = id;
                bool active = string.Equals(_act.SelectedMode, modeId, StringComparison.OrdinalIgnoreCase);

                var tile = new LinearLayout(_act)
                {
                    Orientation = global::Android.Widget.Orientation.Horizontal,
                    LayoutParameters = new LinearLayout.LayoutParams(0, -2, 1f) { RightMargin = c == 0 ? Dp(8) : 0 }
                };
                tile.SetGravity(GravityFlags.CenterVertical);
                tile.SetPadding(Dp(12), Dp(10), Dp(12), Dp(10));
                tile.Background = RoundPanel(active ? BgRaised : Color.ParseColor("#12131B"), active ? accent : BorderDim, Dp(14), Dp(active ? 2 : 1));
                tile.Click += (_, _) =>
                {
                    _showStartMenu = false;
                    _act.SelectGameMode(modeId);
                };

                var icBmp = LoadUiBitmap(iconKey);
                if (icBmp != null)
                {
                    var iv = new ImageView(_act) { LayoutParameters = new LinearLayout.LayoutParams(Dp(28), Dp(28)) { RightMargin = Dp(10) } };
                    iv.SetScaleType(ImageView.ScaleType.FitCenter);
                    iv.SetImageBitmap(icBmp);
                    tile.AddView(iv);
                }

                var txt = new LinearLayout(_act) { Orientation = global::Android.Widget.Orientation.Vertical, LayoutParameters = new LinearLayout.LayoutParams(0, -2, 1f) };
                var t1 = new TextView(_act) { Text = mTitle, TextSize = 13 };
                t1.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
                t1.SetTextColor(active ? accent : TextPrimary);
                var t2 = new TextView(_act) { Text = mDesc, TextSize = 10 };
                t2.SetTextColor(TextMuted);
                txt.AddView(t1);
                txt.AddView(t2);
                tile.AddView(txt);
                row.AddView(tile);
            }
            card.AddView(row);
        }

        var scanMenuBtn = PillBtn("Connect / Scan DropMix Board", BgRaised, DmBlue, () =>
        {
            _showBoardPopup = true;
            if (_boardPopupOverlay != null) _boardPopupOverlay.Visibility = ViewStates.Visible;
            _act.TriggerBoardScan();
        }, sp: 11);
        scanMenuBtn.LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { TopMargin = Dp(8) };
        card.AddView(scanMenuBtn);

        scroll.AddView(card);
        backdrop.AddView(scroll);
        return backdrop;
    }

    private FrameLayout BuildBoardPopupOverlay()
    {
        var shade = new FrameLayout(_act) { LayoutParameters = new FrameLayout.LayoutParams(-1, -1) };
        shade.SetBackgroundColor(Color.ParseColor("#CC040508"));
        shade.Clickable = true;

        var popup = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Vertical,
            LayoutParameters = new FrameLayout.LayoutParams(ModalWidthPx(430, 0.86f), -2, GravityFlags.Center)
        };
        popup.SetPadding(Dp(24), Dp(22), Dp(24), Dp(22));
        popup.Background = RoundPanel(Color.ParseColor("#F00E1018"), DmBlue, Dp(20), Dp(2));

        var topRow = new LinearLayout(_act)
        {
            Orientation = global::Android.Widget.Orientation.Horizontal,
            LayoutParameters = new LinearLayout.LayoutParams(-1, -2) { BottomMargin = Dp(10) }
        };
        topRow.SetGravity(GravityFlags.CenterVertical);

        var dmBtnBmp = LoadUiBitmap("sys_dropmix_button");
        if (dmBtnBmp != null)
        {
            var icon = new ImageView(_act) { LayoutParameters = new LinearLayout.LayoutParams(Dp(36), Dp(36)) { RightMargin = Dp(12) } };
            icon.SetScaleType(ImageView.ScaleType.FitCenter);
            icon.SetImageBitmap(dmBtnBmp);
            topRow.AddView(icon);
        }

        var hdr = new TextView(_act) { Text = "CONNECT DROPMIX BOARD", TextSize = 16 };
        hdr.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        hdr.SetTextColor(TextPrimary);
        topRow.AddView(hdr);
        popup.AddView(topRow);

        _boardPopupStatus = new TextView(_act)
        {
            Text = "Searching via Bluetooth LE — press the DropMix button on your board to wake it.",
            TextSize = 12
        };
        _boardPopupStatus.SetTextColor(TextMuted);
        _boardPopupStatus.SetPadding(0, 0, 0, Dp(18));
        popup.AddView(_boardPopupStatus);

        var actions = new LinearLayout(_act) { Orientation = global::Android.Widget.Orientation.Horizontal, LayoutParameters = new LinearLayout.LayoutParams(-1, -2) };
        var retryBtn = PillBtn("Scan Again", DmBlue, DmBlue, () => _act.TriggerBoardScan(), 11, solidLight: true);
        retryBtn.LayoutParameters = new LinearLayout.LayoutParams(0, -2, 1f) { RightMargin = Dp(8) };

        var closeBtn = PillBtn("Continue Without", BgPanel, BorderDim, () =>
        {
            _showBoardPopup = false;
            if (_boardPopupOverlay != null) _boardPopupOverlay.Visibility = ViewStates.Gone;
        }, 11);
        closeBtn.LayoutParameters = new LinearLayout.LayoutParams(0, -2, 1.25f);

        actions.AddView(retryBtn);
        actions.AddView(closeBtn);
        popup.AddView(actions);

        shade.AddView(popup);
        return shade;
    }

    private Bitmap? LoadUiBitmap(string name)
    {
        if (_uiBitmaps.TryGetValue(name, out var cached)) return cached;
        string path = IOPath.Combine(_assetsRaw, name + ".png");
        Bitmap? bmp = null;
        if (File.Exists(path))
        {
            try { bmp = BitmapFactory.DecodeFile(path); } catch { }
        }
        _uiBitmaps[name] = bmp;
        return bmp;
    }

    private Bitmap? LoadLogoStripped()
    {
        const string key = "__logo_cropped";
        if (_uiBitmaps.TryGetValue(key, out var cached)) return cached;
        var raw = LoadUiBitmap("logo_dropmix_no_tm") ?? LoadUiBitmap("logo_dropmix");
        if (raw == null) { _uiBitmaps[key] = null; return null; }
        try
        {
            int w = raw.Width, h = raw.Height;
            int y = (int)(h * 0.34f);
            int ch = Math.Max(1, (int)(h * 0.32f));
            var cropped = Bitmap.CreateBitmap(raw, 0, y, w, Math.Min(ch, h - y));
            _uiBitmaps[key] = cropped;
            return cropped;
        }
        catch
        {
            _uiBitmaps[key] = raw;
            return raw;
        }
    }

    private Bitmap? LoadArt(Card? card, bool highRes)
    {
        if (card == null) return null;
        string baseKey = card.ImageName ?? card.Cid ?? card.SourceCid ?? "";
        if (string.IsNullOrWhiteSpace(baseKey)) return null;
        string cacheKey = (highRes ? "hi:" : "lo:") + baseKey;
        if (_artCache.TryGetValue(cacheKey, out var cached)) return cached;

        var keys = new[] { card.ImageName, card.Cid, card.SourceCid }
            .Where(k => !string.IsNullOrWhiteSpace(k))
            .Select(k => k!)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
        var dirs = highRes
            ? new (string dir, int sample)[]
              {
                  (IOPath.Combine(_root, "cardassets", "card_hd"), 1),
                  (IOPath.Combine(_root, "cardassets", "card_png"), 1),
                  (IOPath.Combine(_root, "cardassets", "card_thumb"), 1)
              }
            : new (string dir, int sample)[]
              {
                  (IOPath.Combine(_root, "cardassets", "card_hd"), 2),
                  (IOPath.Combine(_root, "cardassets", "card_png"), 2),
                  (IOPath.Combine(_root, "cardassets", "card_thumb"), 1)
              };

        Bitmap? found = null;
        foreach (var k in keys)
        {
            var safe = string.Concat(k.Select(ch => IOPath.GetInvalidFileNameChars().Contains(ch) ? '_' : ch));
            foreach (var (d, sample) in dirs)
            {
                foreach (var ext in new[] { ".jpg", ".png", ".webp" })
                {
                    var p = IOPath.Combine(d, safe + ext);
                    if (!File.Exists(p)) continue;
                    try
                    {
                        var opts = new BitmapFactory.Options { InSampleSize = sample };
                        found = BitmapFactory.DecodeFile(p, opts);
                        if (found != null) break;
                    }
                    catch { }
                }
                if (found != null) break;
            }
            if (found != null) break;
        }

        if (_artOrder.Count >= 80)
        {
            var old = _artOrder.Dequeue();
            _artCache.Remove(old);
        }
        _artCache[cacheKey] = found;
        _artOrder.Enqueue(cacheKey);
        return found;
    }
}
