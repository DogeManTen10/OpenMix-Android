using Android.Content;
using Android.Graphics;
using Android.Graphics.Drawables;
using Android.Text;
using Android.Util;
using Android.Views;
using Android.Widget;

namespace OpenMix.Wear;

internal static class OverlayUi
{
    public static readonly Color Surface = Color.ParseColor("#141722");
    public static readonly Color Surface2 = Color.ParseColor("#1D2233");
    public static readonly Color Border = Color.ParseColor("#2D344C");
    public static readonly Color Muted = Color.ParseColor("#9AA4BE");

    public static int Dp(Context ctx, float dp) =>
        (int)Math.Round(dp * (ctx.Resources?.DisplayMetrics?.Density ?? 2f));

    public static GradientDrawable Box(Context ctx, Color fill, Color stroke, float radiusDp = 14f, float strokeDp = 1f)
    {
        var d = new GradientDrawable();
        d.SetShape(ShapeType.Rectangle);
        d.SetColor(fill.ToArgb());
        d.SetCornerRadius(Dp(ctx, radiusDp));
        if (strokeDp > 0 && stroke.A > 0)
            d.SetStroke(Math.Max(1, Dp(ctx, strokeDp)), stroke);
        return d;
    }

    public static TextView Pill(Context ctx, string text, float sp, Color fill, Color stroke, Color fg, int padH = 12, int padV = 6)
    {
        var tv = new TextView(ctx)
        {
            Text = text,
            Gravity = GravityFlags.Center,
            Clickable = true,
            Focusable = true
        };
        tv.SetTextSize(ComplexUnitType.Sp, sp);
        tv.SetTextColor(fg);
        tv.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        tv.SetPadding(Dp(ctx, padH), Dp(ctx, padV), Dp(ctx, padH), Dp(ctx, padV));
        tv.Background = Box(ctx, fill, stroke, 999f, 1f);
        return tv;
    }
}

/// <summary>
/// Base container adding native Wear OS left-edge swipe-right-to-go-back gesture with live slide tracking.
/// Yields to system swipe-to-dismiss when CanSwipeBack returns false.
/// </summary>
internal abstract class SwipeBackLayout : FrameLayout
{
    private readonly float _edgeZonePx;
    private readonly float _slopPx;
    private float _downX;
    private float _downY;
    private bool _trackingBack;
    private VelocityTracker? _vel;

    protected virtual bool CanSwipeBack() => true;
    protected abstract void OnSwipeBackTriggered();

    protected SwipeBackLayout(Context ctx) : base(ctx)
    {
        _edgeZonePx = OverlayUi.Dp(ctx, 52f);
        _slopPx = Math.Max(OverlayUi.Dp(ctx, 9f), (ViewConfiguration.Get(ctx)?.ScaledTouchSlop ?? 16) * 0.65f);
    }

    public void AnimateSlideIn()
    {
        Animate()?.Cancel();
        TranslationX = Width > 0 ? Width * 0.35f : OverlayUi.Dp(Context!, 70f);
        Alpha = 0.25f;
        Visibility = ViewStates.Visible;
        Animate()?.TranslationX(0f).Alpha(1f).SetDuration(160).Start();
    }

    private void AddVel(MotionEvent ev)
    {
        _vel ??= VelocityTracker.Obtain();
        _vel?.AddMovement(ev);
    }

    private void ClearVel()
    {
        _vel?.Recycle();
        _vel = null;
    }

    public override bool OnInterceptTouchEvent(MotionEvent? ev)
    {
        if (ev == null || !CanSwipeBack()) return false;
        switch (ev.ActionMasked)
        {
            case MotionEventActions.Down:
                _downX = ev.GetX();
                _downY = ev.GetY();
                _trackingBack = false;
                ClearVel();
                if (_downX <= _edgeZonePx) AddVel(ev);
                break;
            case MotionEventActions.Move:
                if (_downX <= _edgeZonePx)
                {
                    AddVel(ev);
                    float dx = ev.GetX() - _downX;
                    float dy = ev.GetY() - _downY;
                    if (dx > _slopPx && dx > Math.Abs(dy) * 1.15f)
                    {
                        _trackingBack = true;
                        Parent?.RequestDisallowInterceptTouchEvent(true);
                        return true;
                    }
                }
                break;
            case MotionEventActions.Up:
            case MotionEventActions.Cancel:
                ClearVel();
                break;
        }
        return false;
    }

    public override bool OnTouchEvent(MotionEvent? e)
    {
        if (e == null) return false;
        if (!_trackingBack) return base.OnTouchEvent(e);

        switch (e.ActionMasked)
        {
            case MotionEventActions.Move:
                AddVel(e);
                float dx = Math.Max(0f, e.GetX() - _downX);
                TranslationX = dx;
                float w = Math.Max(1f, Width);
                Alpha = Math.Clamp(1f - (dx / w) * 0.65f, 0.3f, 1f);
                return true;

            case MotionEventActions.Up:
            case MotionEventActions.Cancel:
                AddVel(e);
                _vel?.ComputeCurrentVelocity(1000);
                float vx = _vel?.XVelocity ?? 0f;
                ClearVel();

                float totalDx = e.GetX() - _downX;
                float thresh = Math.Max(OverlayUi.Dp(Context!, 36f), Width * 0.24f);
                bool shouldDismiss = e.ActionMasked == MotionEventActions.Up &&
                                     (totalDx >= thresh || (vx >= OverlayUi.Dp(Context!, 180f) && totalDx >= OverlayUi.Dp(Context!, 18f)));
                _trackingBack = false;

                if (shouldDismiss)
                {
                    TranslationX = 0f;
                    Alpha = 1f;
                    OnSwipeBackTriggered();
                }
                else
                {
                    Animate()?.TranslationX(0f).Alpha(1f).SetDuration(130).Start();
                }
                return true;
        }
        return base.OnTouchEvent(e);
    }
}

/// <summary>
/// Full-screen circular AMOLED Card Details sheet (crown-scrollable, native swipe-back supported).
/// Displays square card art (tap to expand full-screen), song title, artist, type/level, pack, BPM/key, genre, year, illustrator,
/// and a quick Play-on-Board button when connected to the phone app.
/// </summary>
internal sealed class CardDetailsOverlay : SwipeBackLayout
{
    private readonly ScrollView _scroll;
    private readonly ImageView _artImg;
    private readonly FrameLayout _artFrame;
    private readonly TextView _titleTv;
    private readonly TextView _artistTv;
    private readonly TextView _typeBadge;
    private readonly TextView _playBtn;
    private readonly LinearLayout _metaContainer;
    private string _currentImage = "";
    private WearCardMeta? _currentCard;

    public event Action? CloseRequested;
    public event Action<WearCardMeta>? ExpandArtRequested;
    public event Action<WearCardMeta>? PlayCardOnBoardRequested;

    protected override void OnSwipeBackTriggered() => CloseRequested?.Invoke();

    public CardDetailsOverlay(Context ctx) : base(ctx)
    {
        SetBackgroundColor(Color.Black);
        Clickable = true;
        Focusable = true;

        _scroll = new ScrollView(ctx)
        {
            VerticalScrollBarEnabled = false,
            OverScrollMode = OverScrollMode.Never
        };

        var col = new LinearLayout(ctx) { Orientation = Orientation.Vertical };
        col.SetGravity(GravityFlags.CenterHorizontal);
        int padH = OverlayUi.Dp(ctx, 20f);
        col.SetPadding(padH, OverlayUi.Dp(ctx, 22f), padH, OverlayUi.Dp(ctx, 34f));

        // Framed square card art (tap to expand edge-to-edge!)
        int artSize = OverlayUi.Dp(ctx, 106f);
        _artFrame = new FrameLayout(ctx) { Clickable = true };
        int framePad = OverlayUi.Dp(ctx, 3f);
        _artFrame.SetPadding(framePad, framePad, framePad, framePad);
        _artFrame.Background = OverlayUi.Box(ctx, OverlayUi.Surface, StemColors.Cyan, 14f, 2f);
        _artFrame.Click += (_, _) =>
        {
            if (_currentCard != null) ExpandArtRequested?.Invoke(_currentCard);
        };

        _artImg = new ImageView(ctx);
        _artImg.SetScaleType(ImageView.ScaleType.CenterCrop);
        _artFrame.AddView(_artImg, new LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.MatchParent));
        col.AddView(_artFrame, new LinearLayout.LayoutParams(artSize, artSize));

        // Song title
        _titleTv = new TextView(ctx) { Gravity = GravityFlags.Center };
        _titleTv.SetTextSize(ComplexUnitType.Sp, 15f);
        _titleTv.SetTextColor(Color.White);
        _titleTv.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        col.AddView(_titleTv, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = OverlayUi.Dp(ctx, 8f)
        });

        // Song artist
        _artistTv = new TextView(ctx) { Gravity = GravityFlags.Center };
        _artistTv.SetTextSize(ComplexUnitType.Sp, 11.5f);
        _artistTv.SetTextColor(Color.ParseColor("#CBD5E1"));
        _artistTv.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        col.AddView(_artistTv, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = OverlayUi.Dp(ctx, 2f)
        });

        // Type & power badge
        _typeBadge = OverlayUi.Pill(ctx, "CARD", 9.5f, OverlayUi.Surface2, StemColors.Cyan, StemColors.Cyan, 10, 3);
        _typeBadge.Clickable = false;
        col.AddView(_typeBadge, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = OverlayUi.Dp(ctx, 6f)
        });

        // Play on Board pill (shown when connected to phone)
        _playBtn = OverlayUi.Pill(ctx, "▶ PLAY ON BOARD", 10.5f, Color.ParseColor("#10271C"), StemColors.Green, StemColors.Green, 14, 7);
        _playBtn.Visibility = ViewStates.Gone;
        _playBtn.Click += (_, _) =>
        {
            if (_currentCard != null) PlayCardOnBoardRequested?.Invoke(_currentCard);
        };
        col.AddView(_playBtn, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = OverlayUi.Dp(ctx, 8f)
        });

        // Metadata info panel
        _metaContainer = new LinearLayout(ctx) { Orientation = Orientation.Vertical };
        _metaContainer.SetPadding(OverlayUi.Dp(ctx, 10f), OverlayUi.Dp(ctx, 8f), OverlayUi.Dp(ctx, 10f), OverlayUi.Dp(ctx, 8f));
        _metaContainer.Background = OverlayUi.Box(ctx, OverlayUi.Surface, OverlayUi.Border, 14f, 1f);
        col.AddView(_metaContainer, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = OverlayUi.Dp(ctx, 9f)
        });

        // Close button
        var closeBtn = OverlayUi.Pill(ctx, "CLOSE", 11f, OverlayUi.Surface2, OverlayUi.Border, Color.White, 22, 8);
        closeBtn.Click += (_, _) => CloseRequested?.Invoke();
        col.AddView(closeBtn, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = OverlayUi.Dp(ctx, 12f)
        });

        _scroll.AddView(col);
        AddView(_scroll, new LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.MatchParent));
    }

    public string CurrentImage => _currentImage;

    public void ScrollByCrown(float delta)
    {
        _scroll.SmoothScrollBy(0, (int)Math.Round(delta * OverlayUi.Dp(Context!, 48f)));
    }

    public void SetArtBitmap(Bitmap? bmp)
    {
        if (bmp != null && !bmp.IsRecycled) _artImg.SetImageBitmap(bmp);
        else _artImg.SetImageDrawable(new ColorDrawable(Color.ParseColor("#1B2030")));
    }

    public void ShowCard(WearCardMeta card, Bitmap? bmp, bool canPlayOnPhone)
    {
        _currentCard = card;
        _currentImage = card.Image ?? "";
        var accent = StemColors.ForType(card.Type);
        _artFrame.Background = OverlayUi.Box(Context!, OverlayUi.Surface, accent, 14f, 2f);
        SetArtBitmap(bmp);

        _titleTv.Text = string.IsNullOrWhiteSpace(card.Name) ? "Unknown Card" : card.Name;
        _artistTv.Text = string.IsNullOrWhiteSpace(card.Artist) ? "OpenMix" : card.Artist;

        string typeTxt = string.IsNullOrWhiteSpace(card.Type) ? "CARD" : card.Type.ToUpperInvariant();
        if (card.Power > 0) typeTxt += $" · LVL {card.Power}";
        _typeBadge.Text = typeTxt;
        _typeBadge.SetTextColor(accent);
        _typeBadge.Background = OverlayUi.Box(Context!, OverlayUi.Surface2, accent, 999f, 1f);

        _playBtn.Visibility = canPlayOnPhone && !string.IsNullOrWhiteSpace(card.Cid)
            ? ViewStates.Visible
            : ViewStates.Gone;

        _metaContainer.RemoveAllViews();
        AddRow("CARD ART BY", string.IsNullOrWhiteSpace(card.Illustrator) ? "—" : card.Illustrator);
        AddRow("BPM", card.Bpm > 0 ? $"{card.Bpm} BPM" : "—");

        string keyMode = string.IsNullOrWhiteSpace(card.Key)
            ? ""
            : $"{card.Key}{(string.IsNullOrWhiteSpace(card.Mode) ? "" : " " + card.Mode)}";
        if (!string.IsNullOrWhiteSpace(keyMode))
            AddRow("KEY", keyMode);

        AddRow("GENRE", string.IsNullOrWhiteSpace(card.Genres) ? "—" : card.Genres);
        AddRow("YEAR", string.IsNullOrWhiteSpace(card.Year) ? "—" : card.Year);
        if (!string.IsNullOrWhiteSpace(card.Pack))
            AddRow("PACK", card.Pack);

        _scroll.ScrollTo(0, 0);
        AnimateSlideIn();
    }

    private void AddRow(string label, string value)
    {
        var row = new LinearLayout(Context!) { Orientation = Orientation.Vertical };
        var lbl = new TextView(Context!) { Text = label };
        lbl.SetTextSize(ComplexUnitType.Sp, 8.5f);
        lbl.SetTextColor(OverlayUi.Muted);
        lbl.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);

        var val = new TextView(Context!) { Text = value };
        val.SetTextSize(ComplexUnitType.Sp, 11.5f);
        val.SetTextColor(Color.White);
        val.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);

        row.AddView(lbl);
        row.AddView(val);
        _metaContainer.AddView(row, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = _metaContainer.ChildCount == 0 ? 0 : OverlayUi.Dp(Context!, 6f)
        });
    }
}

/// <summary>
/// Full-screen circular AMOLED Saved Mixes and Collection browser with native Wear OS swipe-back,
/// stem-type quick filters, Play-on-Phone saved mix launch, and tap-art-to-expand.
/// </summary>
internal sealed class OfflineLibraryOverlay : SwipeBackLayout
{
    private readonly ScrollView _scroll;
    private readonly LinearLayout _content;
    private readonly TextView _statusBtn;
    private readonly TextView _syncStatusTv;
    private readonly TextView _tabMixes;
    private readonly TextView _tabCollection;

    private WearLibraryStore _store = null!;
    private Func<string, Bitmap?> _getArt = _ => null;
    private bool _isPhoneConnected;
    private bool _showingCollection;
    private WearSavedMix? _openMix;
    private WearDeck? _openDeck;
    private string? _openTypeFilter; // "Wild", "Lead", "Loop", "Beat", "Bass"

    public event Action<WearCardMeta>? CardSelected;
    public event Action<WearCardMeta, List<WearCardMeta>>? CardArtExpandRequested;
    public event Action<WearSavedMix>? PlayMixOnPhoneRequested;
    public event Action? ReconnectRequested;
    public event Action? EnterIpRequested;
    public event Action? CheckUpdatesRequested;
    public event Action? ReturnToLiveRequested;
    public event Action<string>? HapticRequested;

    protected override bool CanSwipeBack() =>
        _openMix != null || _openDeck != null || !string.IsNullOrEmpty(_openTypeFilter) || _isPhoneConnected;

    protected override void OnSwipeBackTriggered()
    {
        HapticRequested?.Invoke("tick");
        if (HandleBack()) return;
        if (_isPhoneConnected) ReturnToLiveRequested?.Invoke();
    }

    public OfflineLibraryOverlay(Context ctx) : base(ctx)
    {
        SetBackgroundColor(Color.Black);
        Clickable = true;
        Focusable = true;

        _scroll = new ScrollView(ctx)
        {
            VerticalScrollBarEnabled = false,
            OverScrollMode = OverScrollMode.Never
        };

        var rootCol = new LinearLayout(ctx) { Orientation = Orientation.Vertical };
        rootCol.SetGravity(GravityFlags.CenterHorizontal);
        int padH = OverlayUi.Dp(ctx, 18f);
        rootCol.SetPadding(padH, OverlayUi.Dp(ctx, 18f), padH, OverlayUi.Dp(ctx, 36f));

        // Top status / return pill
        _statusBtn = OverlayUi.Pill(ctx, "● OFFLINE · FIND TV/PHONE", 9f, OverlayUi.Surface, OverlayUi.Border, StemColors.Amber, 10, 4);
        _statusBtn.Click += (_, _) =>
        {
            HapticRequested?.Invoke("tap");
            if (_isPhoneConnected) ReturnToLiveRequested?.Invoke();
            else ReconnectRequested?.Invoke();
        };
        rootCol.AddView(_statusBtn, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent));

        _syncStatusTv = new TextView(ctx)
        {
            Text = "",
            Gravity = GravityFlags.Center,
            Visibility = ViewStates.Gone
        };
        _syncStatusTv.SetTextSize(ComplexUnitType.Sp, 8.5f);
        _syncStatusTv.SetTextColor(StemColors.Cyan);
        _syncStatusTv.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        rootCol.AddView(_syncStatusTv, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = OverlayUi.Dp(ctx, 3f)
        });

        // Tab switcher: MIXES | COLLECTION
        var tabRow = new LinearLayout(ctx) { Orientation = Orientation.Horizontal };
        tabRow.SetGravity(GravityFlags.Center);
        _tabMixes = OverlayUi.Pill(ctx, "MIXES", 10f, OverlayUi.Surface2, StemColors.Cyan, StemColors.Cyan, 12, 6);
        _tabMixes.Click += (_, _) =>
        {
            HapticRequested?.Invoke("tick");
            _showingCollection = false;
            _openMix = null;
            _openDeck = null;
            _openTypeFilter = null;
            Render();
        };
        _tabCollection = OverlayUi.Pill(ctx, "COLLECTION", 10f, OverlayUi.Surface, OverlayUi.Border, OverlayUi.Muted, 12, 6);
        _tabCollection.Click += (_, _) =>
        {
            HapticRequested?.Invoke("tick");
            _showingCollection = true;
            _openMix = null;
            _openDeck = null;
            _openTypeFilter = null;
            Render();
        };
        tabRow.AddView(_tabMixes);
        tabRow.AddView(_tabCollection, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
        {
            LeftMargin = OverlayUi.Dp(ctx, 6f)
        });
        rootCol.AddView(tabRow, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = OverlayUi.Dp(ctx, 8f)
        });

        // Dynamic list content
        _content = new LinearLayout(ctx) { Orientation = Orientation.Vertical };
        _content.SetGravity(GravityFlags.CenterHorizontal);
        rootCol.AddView(_content, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = OverlayUi.Dp(ctx, 8f)
        });

        _scroll.AddView(rootCol);
        AddView(_scroll, new LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.MatchParent));
    }

    public void Bind(WearLibraryStore store, Func<string, Bitmap?> getArt)
    {
        _store = store;
        _getArt = getArt;
    }

    public void SetConnected(bool connected)
    {
        _isPhoneConnected = connected;
        if (connected)
        {
            _statusBtn.Text = "← BACK TO LIVE DECK";
            _statusBtn.SetTextColor(StemColors.Green);
            _statusBtn.Background = OverlayUi.Box(Context!, Color.ParseColor("#11261B"), StemColors.Green, 999f, 1f);
        }
        else
        {
            _statusBtn.Text = "● OFFLINE · FIND TV/PHONE";
            _statusBtn.SetTextColor(StemColors.Amber);
            _statusBtn.Background = OverlayUi.Box(Context!, OverlayUi.Surface, OverlayUi.Border, 999f, 1f);
        }
    }

    public bool HandleBack()
    {
        if (_openMix != null) { _openMix = null; Render(); return true; }
        if (_openDeck != null) { _openDeck = null; Render(); return true; }
        if (!string.IsNullOrEmpty(_openTypeFilter)) { _openTypeFilter = null; Render(); return true; }
        return false;
    }

    public void ScrollByCrown(float delta)
    {
        _scroll.SmoothScrollBy(0, (int)Math.Round(delta * OverlayUi.Dp(Context!, 48f)));
    }

    public void SetSyncProgress(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            _syncStatusTv.Visibility = ViewStates.Gone;
        }
        else
        {
            _syncStatusTv.Text = text;
            _syncStatusTv.Visibility = ViewStates.Visible;
        }
    }

    public void RefreshIfVisible()
    {
        if (Visibility == ViewStates.Visible) Render(preserveScroll: true);
    }

    public void Render(bool preserveScroll = false)
    {
        if (_store == null) return;
        int prevY = preserveScroll ? _scroll.ScrollY : 0;

        StyleTab(_tabMixes, !_showingCollection);
        StyleTab(_tabCollection, _showingCollection);

        _content.RemoveAllViews();

        if (!_store.HasData)
        {
            var empty = new TextView(Context!)
            {
                Text = "Open OpenMix on your Google TV or phone on Wi-Fi to sync your Saved Mixes & Collection.",
                Gravity = GravityFlags.Center
            };
            empty.SetTextSize(ComplexUnitType.Sp, 10.5f);
            empty.SetTextColor(OverlayUi.Muted);
            _content.AddView(empty, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.WrapContent)
            {
                TopMargin = OverlayUi.Dp(Context!, 10f)
            });

            var findBtn = OverlayUi.Pill(Context!, "FIND TV / PHONE", 10.5f, Color.ParseColor("#132535"), StemColors.Cyan, StemColors.Cyan, 14, 8);
            findBtn.Click += (_, _) => { HapticRequested?.Invoke("tap"); ReconnectRequested?.Invoke(); };
            _content.AddView(findBtn, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
            {
                TopMargin = OverlayUi.Dp(Context!, 10f)
            });

            var ipBtn = OverlayUi.Pill(Context!, "ENTER TV / PHONE IP", 10.5f, OverlayUi.Surface, OverlayUi.Border, Color.White, 14, 8);
            ipBtn.Click += (_, _) => { HapticRequested?.Invoke("tap"); EnterIpRequested?.Invoke(); };
            _content.AddView(ipBtn, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
            {
                TopMargin = OverlayUi.Dp(Context!, 7f)
            });

            var updBtn = OverlayUi.Pill(Context!, "⬇ CHECK FOR UPDATES", 10.5f, Color.ParseColor("#0F241D"), StemColors.Green, StemColors.Green, 14, 8);
            updBtn.Click += (_, _) => { HapticRequested?.Invoke("tap"); CheckUpdatesRequested?.Invoke(); };
            _content.AddView(updBtn, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
            {
                TopMargin = OverlayUi.Dp(Context!, 7f)
            });
            return;
        }

        if (!_showingCollection)
        {
            if (_openMix != null) RenderMixDetail(_openMix);
            else RenderMixesList();
        }
        else
        {
            if (_openDeck != null) RenderDeckDetail(_openDeck);
            else if (!string.IsNullOrEmpty(_openTypeFilter)) RenderTypeFilterDetail(_openTypeFilter);
            else RenderDecksList();
        }

        if (_openMix == null && _openDeck == null && string.IsNullOrEmpty(_openTypeFilter))
        {
            var updFooter = OverlayUi.Pill(Context!, "⬇ CHECK FOR UPDATES", 10f, Color.ParseColor("#0F241D"), StemColors.Green, StemColors.Green, 14, 8);
            updFooter.Click += (_, _) => { HapticRequested?.Invoke("tap"); CheckUpdatesRequested?.Invoke(); };
            _content.AddView(updFooter, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
            {
                TopMargin = OverlayUi.Dp(Context!, 10f),
                BottomMargin = OverlayUi.Dp(Context!, 6f)
            });
        }

        if (!preserveScroll) _scroll.ScrollTo(0, 0);
        else _scroll.Post(() => _scroll.ScrollTo(0, prevY));
    }

    private void StyleTab(TextView tv, bool active)
    {
        if (active)
        {
            tv.SetTextColor(StemColors.Cyan);
            tv.Background = OverlayUi.Box(Context!, Color.ParseColor("#132434"), StemColors.Cyan, 999f, 1f);
        }
        else
        {
            tv.SetTextColor(OverlayUi.Muted);
            tv.Background = OverlayUi.Box(Context!, OverlayUi.Surface, OverlayUi.Border, 999f, 1f);
        }
    }

    private void RenderMixesList()
    {
        if (_store.Mixes.Count == 0)
        {
            AddEmptyHint("No saved mixes yet.");
            return;
        }

        foreach (var mix in _store.Mixes)
        {
            var m = mix;
            var card = new LinearLayout(Context!) { Orientation = Orientation.Vertical, Clickable = true };
            card.SetPadding(OverlayUi.Dp(Context!, 11f), OverlayUi.Dp(Context!, 9f), OverlayUi.Dp(Context!, 11f), OverlayUi.Dp(Context!, 9f));
            card.Background = OverlayUi.Box(Context!, OverlayUi.Surface, OverlayUi.Border, 14f, 1f);
            card.Click += (_, _) =>
            {
                HapticRequested?.Invoke("tick");
                _openMix = m;
                Render();
            };

            var title = new TextView(Context!) { Text = m.Name, Ellipsize = TextUtils.TruncateAt.End };
            title.SetSingleLine(true);
            title.SetTextSize(ComplexUnitType.Sp, 12f);
            title.SetTextColor(Color.White);
            title.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);

            string subTxt = $"{m.Tempo} BPM" + (string.IsNullOrWhiteSpace(m.Key) ? "" : $" · {m.Key}") + $" · {m.Slots.Count} cards";
            var sub = new TextView(Context!) { Text = subTxt, Ellipsize = TextUtils.TruncateAt.End };
            sub.SetSingleLine(true);
            sub.SetTextSize(ComplexUnitType.Sp, 9.5f);
            sub.SetTextColor(OverlayUi.Muted);

            var dots = new LinearLayout(Context!) { Orientation = Orientation.Horizontal };
            foreach (var sl in m.Slots)
            {
                var dot = new View(Context!)
                {
                    Background = OverlayUi.Box(Context!, StemColors.ForType(sl.Type), Color.Transparent, 999f, 0f)
                };
                int sz = OverlayUi.Dp(Context!, 7f);
                dots.AddView(dot, new LinearLayout.LayoutParams(sz, sz) { RightMargin = OverlayUi.Dp(Context!, 4f) });
            }

            card.AddView(title);
            card.AddView(sub);
            card.AddView(dots, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
            {
                TopMargin = OverlayUi.Dp(Context!, 5f)
            });

            _content.AddView(card, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.WrapContent)
            {
                TopMargin = OverlayUi.Dp(Context!, 6f)
            });
        }
    }

    private void RenderMixDetail(WearSavedMix mix)
    {
        var back = OverlayUi.Pill(Context!, $"‹ {mix.Name}", 10.5f, OverlayUi.Surface2, StemColors.Purple, Color.White, 12, 6);
        back.Click += (_, _) =>
        {
            HapticRequested?.Invoke("tick");
            _openMix = null;
            Render();
        };
        _content.AddView(back, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent));

        var meta = new TextView(Context!)
        {
            Text = $"{mix.Tempo} BPM" + (string.IsNullOrWhiteSpace(mix.Key) ? "" : $" · {mix.Key}"),
            Gravity = GravityFlags.Center
        };
        meta.SetTextSize(ComplexUnitType.Sp, 9.5f);
        meta.SetTextColor(OverlayUi.Muted);
        _content.AddView(meta, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = OverlayUi.Dp(Context!, 4f)
        });

        if (_isPhoneConnected && !string.IsNullOrWhiteSpace(mix.Id))
        {
            var playBtn = OverlayUi.Pill(Context!, "▶ PLAY ON PHONE", 10.5f, Color.ParseColor("#10271C"), StemColors.Green, StemColors.Green, 14, 7);
            playBtn.Click += (_, _) =>
            {
                HapticRequested?.Invoke("heavy");
                PlayMixOnPhoneRequested?.Invoke(mix);
            };
            _content.AddView(playBtn, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
            {
                TopMargin = OverlayUi.Dp(Context!, 6f)
            });
        }

        foreach (var card in mix.Slots)
            AddCardRow(card, mix.Slots);
    }

    private void RenderDecksList()
    {
        if (_store.Decks.Count == 0)
        {
            AddEmptyHint("No collection packs synced yet.");
            return;
        }

        // Quick stem-color browse bar (Wild, Lead, Loop, Beat, Bass across all packs!)
        var filterRow = new LinearLayout(Context!) { Orientation = Orientation.Horizontal };
        filterRow.SetGravity(GravityFlags.Center);
        var types = new (string Type, string Label, Color Accent)[]
        {
            ("Wild", "W", StemColors.Purple),
            ("Lead", "Y", StemColors.Yellow),
            ("Loop", "R", StemColors.Pink),
            ("Beat", "B", StemColors.Blue),
            ("Bass", "G", StemColors.Green)
        };
        int dotSz = OverlayUi.Dp(Context!, 28f);
        for (int i = 0; i < types.Length; i++)
        {
            var t = types[i];
            var btn = new TextView(Context!)
            {
                Text = t.Label,
                Gravity = GravityFlags.Center,
                Clickable = true
            };
            btn.SetTextSize(ComplexUnitType.Sp, 10f);
            btn.SetTextColor(t.Accent);
            btn.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
            btn.Background = OverlayUi.Box(Context!, OverlayUi.Surface, t.Accent, 999f, 1.3f);
            btn.Click += (_, _) =>
            {
                HapticRequested?.Invoke("tick");
                _openTypeFilter = t.Type;
                Render();
            };
            var lp = new LinearLayout.LayoutParams(dotSz, dotSz);
            if (i > 0) lp.LeftMargin = OverlayUi.Dp(Context!, 5f);
            filterRow.AddView(btn, lp);
        }
        _content.AddView(filterRow, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent)
        {
            BottomMargin = OverlayUi.Dp(Context!, 4f)
        });

        foreach (var deck in _store.Decks)
        {
            var dk = deck;
            var row = new LinearLayout(Context!) { Orientation = Orientation.Horizontal, Clickable = true };
            row.SetGravity(GravityFlags.CenterVertical);
            row.SetPadding(OverlayUi.Dp(Context!, 11f), OverlayUi.Dp(Context!, 9f), OverlayUi.Dp(Context!, 11f), OverlayUi.Dp(Context!, 9f));
            row.Background = OverlayUi.Box(Context!, OverlayUi.Surface, StemColors.Purple, 14f, 1f);
            row.Click += (_, _) =>
            {
                HapticRequested?.Invoke("tick");
                _openDeck = dk;
                Render();
            };

            var left = new LinearLayout(Context!) { Orientation = Orientation.Vertical };
            var name = new TextView(Context!) { Text = dk.Name, Ellipsize = TextUtils.TruncateAt.End };
            name.SetSingleLine(true);
            name.SetTextSize(ComplexUnitType.Sp, 12f);
            name.SetTextColor(Color.White);
            name.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);

            var sub = new TextView(Context!) { Text = $"{dk.Cards.Count} cards" };
            sub.SetTextSize(ComplexUnitType.Sp, 9.5f);
            sub.SetTextColor(OverlayUi.Muted);

            left.AddView(name);
            left.AddView(sub);
            row.AddView(left, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WrapContent, 1f));

            var chev = new TextView(Context!) { Text = "›" };
            chev.SetTextSize(ComplexUnitType.Sp, 16f);
            chev.SetTextColor(OverlayUi.Muted);
            row.AddView(chev);

            _content.AddView(row, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.WrapContent)
            {
                TopMargin = OverlayUi.Dp(Context!, 6f)
            });
        }
    }

    private void RenderTypeFilterDetail(string typeFilter)
    {
        var accent = StemColors.ForType(typeFilter);
        var cards = _store.Decks
            .SelectMany(d => d.Cards)
            .Where(c => string.Equals(c.Type, typeFilter, StringComparison.OrdinalIgnoreCase))
            .OrderBy(c => c.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var back = OverlayUi.Pill(Context!, $"‹ ALL {typeFilter.ToUpperInvariant()} ({cards.Count})", 10.5f, OverlayUi.Surface2, accent, accent, 12, 6);
        back.Click += (_, _) =>
        {
            HapticRequested?.Invoke("tick");
            _openTypeFilter = null;
            Render();
        };
        _content.AddView(back, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent));

        foreach (var card in cards)
            AddCardRow(card, cards);
    }

    private void RenderDeckDetail(WearDeck deck)
    {
        var back = OverlayUi.Pill(Context!, $"‹ {deck.Name}", 10.5f, OverlayUi.Surface2, StemColors.Cyan, Color.White, 12, 6);
        back.Click += (_, _) =>
        {
            HapticRequested?.Invoke("tick");
            _openDeck = null;
            Render();
        };
        _content.AddView(back, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WrapContent, ViewGroup.LayoutParams.WrapContent));

        foreach (var card in deck.Cards)
            AddCardRow(card, deck.Cards);
    }

    private void AddCardRow(WearCardMeta card, List<WearCardMeta> siblingCards)
    {
        var c = card;
        var list = siblingCards;
        var accent = StemColors.ForType(c.Type);
        var row = new LinearLayout(Context!) { Orientation = Orientation.Horizontal, Clickable = true };
        row.SetGravity(GravityFlags.CenterVertical);
        row.SetPadding(OverlayUi.Dp(Context!, 7f), OverlayUi.Dp(Context!, 6f), OverlayUi.Dp(Context!, 8f), OverlayUi.Dp(Context!, 6f));
        row.Background = OverlayUi.Box(Context!, OverlayUi.Surface, OverlayUi.Border, 12f, 1f);
        row.Click += (_, _) =>
        {
            HapticRequested?.Invoke("tap");
            CardSelected?.Invoke(c);
        };

        // Colored stem accent bar
        var bar = new View(Context!) { Background = OverlayUi.Box(Context!, accent, Color.Transparent, 4f, 0f) };
        row.AddView(bar, new LinearLayout.LayoutParams(OverlayUi.Dp(Context!, 3.5f), OverlayUi.Dp(Context!, 34f)));

        // Card art thumbnail — tap art directly to expand FULL SCREEN!
        int thumbSz = OverlayUi.Dp(Context!, 36f);
        var img = new ImageView(Context!) { Clickable = true };
        img.SetScaleType(ImageView.ScaleType.CenterCrop);
        var bmp = _getArt(c.Image);
        if (bmp != null && !bmp.IsRecycled)
            img.SetImageBitmap(bmp);
        else
            img.SetImageDrawable(OverlayUi.Box(Context!, OverlayUi.Surface2, accent, 6f, 1f));
        img.Click += (_, _) =>
        {
            HapticRequested?.Invoke("tap");
            CardArtExpandRequested?.Invoke(c, list);
        };
        row.AddView(img, new LinearLayout.LayoutParams(thumbSz, thumbSz)
        {
            LeftMargin = OverlayUi.Dp(Context!, 6f)
        });

        var txt = new LinearLayout(Context!) { Orientation = Orientation.Vertical };
        var title = new TextView(Context!) { Text = c.Name, Ellipsize = TextUtils.TruncateAt.End };
        title.SetSingleLine(true);
        title.SetTextSize(ComplexUnitType.Sp, 11f);
        title.SetTextColor(Color.White);
        title.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);

        string subTxt = string.IsNullOrWhiteSpace(c.Artist)
            ? c.Type.ToUpperInvariant()
            : $"{c.Artist} · {c.Type.ToUpperInvariant()}";
        var sub = new TextView(Context!) { Text = subTxt, Ellipsize = TextUtils.TruncateAt.End };
        sub.SetSingleLine(true);
        sub.SetTextSize(ComplexUnitType.Sp, 9f);
        sub.SetTextColor(OverlayUi.Muted);

        txt.AddView(title);
        txt.AddView(sub);
        row.AddView(txt, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WrapContent, 1f)
        {
            LeftMargin = OverlayUi.Dp(Context!, 7f)
        });

        _content.AddView(row, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = OverlayUi.Dp(Context!, 6f)
        });
    }

    private void AddEmptyHint(string msg)
    {
        var tv = new TextView(Context!) { Text = msg, Gravity = GravityFlags.Center };
        tv.SetTextSize(ComplexUnitType.Sp, 10.5f);
        tv.SetTextColor(OverlayUi.Muted);
        _content.AddView(tv, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.WrapContent)
        {
            TopMargin = OverlayUi.Dp(Context!, 14f)
        });
    }
}

/// <summary>
/// Full-screen edge-to-edge expanded card art viewer for the circular watch face.
/// Swipe from left edge right, swipe down, or tap to close; swipe center left/right or spin the watch crown to flip gallery.
/// </summary>
internal sealed class FullScreenArtOverlay : FrameLayout
{
    private readonly ImageView _img;
    private readonly TextView _emptyTv;
    private readonly float _dp;
    private readonly float _edgeZonePx;
    private List<WearCardMeta> _gallery = new();
    private int _index;
    private string _currentImage = "";
    private float _downX;
    private float _downY;
    private bool _draggingBack;
    private Func<string, Bitmap?> _getFullArt = _ => null;

    public event Action? CloseRequested;
    public event Action<string>? HapticRequested;

    public string CurrentImage => _currentImage;

    public FullScreenArtOverlay(Context ctx) : base(ctx)
    {
        SetBackgroundColor(Color.Black);
        Clickable = true;
        Focusable = true;
        _dp = ctx.Resources?.DisplayMetrics?.Density ?? 2f;
        _edgeZonePx = 40f * _dp;

        _img = new ImageView(ctx);
        _img.SetScaleType(ImageView.ScaleType.CenterCrop);
        AddView(_img, new LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.MatchParent));

        _emptyTv = new TextView(ctx)
        {
            Text = "Art not cached yet\nConnect to phone to sync",
            Gravity = GravityFlags.Center,
            Visibility = ViewStates.Gone
        };
        _emptyTv.SetTextSize(ComplexUnitType.Sp, 11f);
        _emptyTv.SetTextColor(OverlayUi.Muted);
        _emptyTv.SetTypeface(Typeface.SansSerif, TypefaceStyle.Bold);
        AddView(_emptyTv, new LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.MatchParent));
    }

    public void Bind(Func<string, Bitmap?> getFullArt) => _getFullArt = getFullArt;

    public void Show(WearCardMeta card, List<WearCardMeta>? gallery)
    {
        _gallery = gallery != null && gallery.Count > 0 ? gallery : new List<WearCardMeta> { card };
        _index = Math.Max(0, _gallery.FindIndex(c => string.Equals(c.Cid, card.Cid, StringComparison.OrdinalIgnoreCase)));
        RenderCurrent();
        Animate()?.Cancel();
        ScaleX = 0.88f;
        ScaleY = 0.88f;
        Alpha = 0f;
        TranslationX = 0f;
        Visibility = ViewStates.Visible;
        Animate()?.ScaleX(1f).ScaleY(1f).Alpha(1f).SetDuration(160).Start();
    }

    public void StepGallery(int dir)
    {
        if (_gallery.Count <= 1) return;
        _index = (_index + dir + _gallery.Count) % _gallery.Count;
        HapticRequested?.Invoke("tick");
        RenderCurrent();
    }

    public void SetArtBitmap(Bitmap? bmp)
    {
        if (bmp != null && !bmp.IsRecycled)
        {
            _img.SetImageBitmap(bmp);
            _img.Visibility = ViewStates.Visible;
            _emptyTv.Visibility = ViewStates.Gone;
        }
        else
        {
            _img.SetImageDrawable(null);
            _img.Visibility = ViewStates.Gone;
            _emptyTv.Visibility = ViewStates.Visible;
        }
    }

    private void RenderCurrent()
    {
        if (_gallery.Count == 0) return;
        var card = _gallery[Math.Clamp(_index, 0, _gallery.Count - 1)];
        _currentImage = card.Image ?? "";
        SetArtBitmap(_getFullArt(_currentImage));
    }

    public override bool OnTouchEvent(MotionEvent? e)
    {
        if (e == null) return false;
        switch (e.ActionMasked)
        {
            case MotionEventActions.Down:
                _downX = e.GetX();
                _downY = e.GetY();
                _draggingBack = false;
                return true;

            case MotionEventActions.Move:
            {
                float dx = e.GetX() - _downX;
                float dy = e.GetY() - _downY;
                if (!_draggingBack && _downX <= _edgeZonePx && dx > 12f * _dp && dx > Math.Abs(dy))
                    _draggingBack = true;

                if (_draggingBack && dx > 0)
                {
                    TranslationX = dx;
                    Alpha = Math.Clamp(1f - (dx / Math.Max(1f, Width)) * 0.65f, 0.3f, 1f);
                }
                return true;
            }

            case MotionEventActions.Up:
            case MotionEventActions.Cancel:
            {
                float dx = e.GetX() - _downX;
                float dy = e.GetY() - _downY;

                if (_draggingBack)
                {
                    _draggingBack = false;
                    if (dx >= Math.Max(34f * _dp, Width * 0.22f))
                    {
                        TranslationX = 0f;
                        Alpha = 1f;
                        HapticRequested?.Invoke("tick");
                        CloseRequested?.Invoke();
                    }
                    else
                    {
                        Animate()?.TranslationX(0f).Alpha(1f).SetDuration(120).Start();
                    }
                    return true;
                }

                // Swipe down closes full-screen art cleanly too
                if (dy > 38f * _dp && dy > Math.Abs(dx) * 1.2f)
                {
                    HapticRequested?.Invoke("tick");
                    CloseRequested?.Invoke();
                    return true;
                }

                // Horizontal swipe across middle flips gallery
                if (Math.Abs(dx) > 28f * _dp && Math.Abs(dx) > Math.Abs(dy) * 1.2f && _gallery.Count > 1)
                {
                    StepGallery(dx < 0 ? 1 : -1);
                }
                else
                {
                    HapticRequested?.Invoke("tick");
                    CloseRequested?.Invoke();
                }
                return true;
            }
        }
        return true;
    }
}
