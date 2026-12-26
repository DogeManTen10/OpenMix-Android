using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Android.App;
using Android.Graphics;
using Android.OS;
using Android.Service.Wallpaper;
using Android.Util;
using Android.Views;
using IOPath = System.IO.Path;

namespace OpenMix.Android;

public sealed record LiveWallpaperDeckState(
    string[] ArtPaths,
    int[] SlotColors,
    string Title,
    string Subtitle,
    float Pulse);

public interface ILiveWallpaperSource
{
    LiveWallpaperDeckState GetLiveWallpaperState();
}

/// <summary>
/// True native Android WallpaperService ("OpenMix Live Deck"):
/// Renders your live playing DropMix cards (or cycles saved/official card art when idle)
/// with smooth color-matched ambient backdrop and subtle beat-reactive glow on Home & Lock screens.
/// Zero battery drain when hidden or screen is off.
/// </summary>
[Service(
    Name = "com.DogeManTen.OpenMixAndroid.OpenMixLiveWallpaperService",
    Label = "OpenMix Live Deck",
    Permission = "android.permission.BIND_WALLPAPER",
    Exported = true)]
[IntentFilter(new[] { "android.service.wallpaper.WallpaperService" })]
[MetaData("android.service.wallpaper", Resource = "@xml/openmix_live_wallpaper")]
public sealed class OpenMixLiveWallpaperService : WallpaperService
{
    private static volatile ILiveWallpaperSource? _source;
    private static volatile string _fallbackArtDir = "/sdcard/OpenMix/art_unpacked";

    public static void Attach(ILiveWallpaperSource source, string artDir)
    {
        _source = source;
        if (!string.IsNullOrWhiteSpace(artDir)) _fallbackArtDir = artDir;
    }

    public override Engine? OnCreateEngine() => new DeckEngine(this);

    private sealed class DeckEngine : Engine
    {
        private readonly Handler _handler = new(Looper.MainLooper!);
        private readonly Dictionary<string, Bitmap> _bmpCache = new(StringComparer.Ordinal);
        private bool _visible;
        private bool _disposed;
        private float _phase;
        private string[] _idleCycle = Array.Empty<string>();
        private DateTime _lastIdlePickUtc = DateTime.MinValue;
        private readonly Paint _paint = new(PaintFlags.AntiAlias | PaintFlags.FilterBitmap);
        private readonly Paint _glowPaint = new(PaintFlags.AntiAlias);
        private readonly Paint _borderPaint = new(PaintFlags.AntiAlias);
        private readonly Paint _textPaint = new(PaintFlags.AntiAlias);
        private readonly Paint _subPaint = new(PaintFlags.AntiAlias);

        public DeckEngine(WallpaperService svc) : base(svc)
        {
            _borderPaint.SetStyle(Paint.Style.Stroke);
            _textPaint.Color = Color.White;
            _textPaint.TextAlign = Paint.Align.Center;
            _textPaint.SetTypeface(Typeface.Create(Typeface.SansSerif, TypefaceStyle.Bold));
            _subPaint.Color = Color.Argb(190, 210, 224, 255);
            _subPaint.TextAlign = Paint.Align.Center;
            _subPaint.SetTypeface(Typeface.Create(Typeface.SansSerif, TypefaceStyle.Bold));
        }

        public override void OnVisibilityChanged(bool visible)
        {
            _visible = visible;
            _handler.RemoveCallbacks(Tick);
            if (_visible && !_disposed)
                _handler.Post(Tick);
        }

        public override void OnSurfaceDestroyed(ISurfaceHolder? holder)
        {
            _visible = false;
            _handler.RemoveCallbacks(Tick);
            base.OnSurfaceDestroyed(holder);
        }

        public override void OnDestroy()
        {
            _disposed = true;
            _visible = false;
            _handler.RemoveCallbacks(Tick);
            foreach (var b in _bmpCache.Values)
            {
                try { b.Recycle(); b.Dispose(); } catch { }
            }
            _bmpCache.Clear();
            base.OnDestroy();
        }

        private Bitmap? GetBmp(string path)
        {
            if (string.IsNullOrWhiteSpace(path) || !File.Exists(path)) return null;
            if (_bmpCache.TryGetValue(path, out var b) && !b.IsRecycled) return b;
            try
            {
                if (_bmpCache.Count > 14)
                {
                    var oldKey = _bmpCache.Keys.First();
                    try { _bmpCache[oldKey].Recycle(); _bmpCache[oldKey].Dispose(); } catch { }
                    _bmpCache.Remove(oldKey);
                }
                var opts = new BitmapFactory.Options { InSampleSize = 1 };
                var dec = BitmapFactory.DecodeFile(path, opts);
                if (dec != null)
                {
                    if (dec.Width > 640 || dec.Height > 640)
                    {
                        var sc = Bitmap.CreateScaledBitmap(dec, 640, 640, true);
                        if (sc != null && sc != dec) { dec.Recycle(); dec.Dispose(); dec = sc; }
                    }
                    _bmpCache[path] = dec;
                    return dec;
                }
            }
            catch { }
            return null;
        }

        private LiveWallpaperDeckState ResolveState()
        {
            var src = _source;
            if (src != null)
            {
                try
                {
                    var s = src.GetLiveWallpaperState();
                    if (s.ArtPaths.Length > 0) return s;
                }
                catch { }
            }

            // Idle fallback: gently rotate 5 official cards every 25 seconds
            if (_idleCycle.Length == 0 || (DateTime.UtcNow - _lastIdlePickUtc).TotalSeconds > 25)
            {
                _lastIdlePickUtc = DateTime.UtcNow;
                try
                {
                    if (Directory.Exists(_fallbackArtDir))
                    {
                        var files = Directory.GetFiles(_fallbackArtDir, "*.png")
                            .Concat(Directory.GetFiles(_fallbackArtDir, "*.jpg"))
                            .ToArray();
                        if (files.Length > 0)
                        {
                            var rng = new Random();
                            _idleCycle = files.OrderBy(_ => rng.Next()).Take(5).ToArray();
                        }
                    }
                }
                catch { }
            }
            return new LiveWallpaperDeckState(
                _idleCycle,
                new[]
                {
                    Color.ParseColor("#FFF100").ToArgb(),
                    Color.ParseColor("#EB0C6D").ToArgb(),
                    Color.ParseColor("#00E5FF").ToArgb(),
                    Color.ParseColor("#2996FF").ToArgb(),
                    Color.ParseColor("#50B048").ToArgb(),
                },
                "OPENMIX",
                "LIVE DECK WALLPAPER",
                0.25f);
        }

        private void Tick()
        {
            if (!_visible || _disposed) return;
            DrawFrame();
            _phase += 0.045f;
            _handler.PostDelayed(Tick, 48); // ~20fps smooth ambient glow with low battery use
        }

        private void DrawFrame()
        {
            var holder = SurfaceHolder;
            if (holder == null) return;
            Canvas? c = null;
            try
            {
                c = holder.LockCanvas();
                if (c == null) return;
                int w = c.Width, h = c.Height;
                if (w <= 0 || h <= 0) return;

                var st = ResolveState();
                float breathe = 0.5f + 0.5f * MathF.Sin(_phase);
                float energy = Math.Clamp(st.Pulse * 0.7f + breathe * 0.3f, 0f, 1f);

                // 1. Deep obsidian dot-matrix base
                c.DrawColor(Color.Rgb(6, 7, 14));

                // 2. Soft ambient radial glows from active slot colors
                int c0 = st.SlotColors.Length > 0 ? st.SlotColors[0] : Color.ParseColor("#00E5FF").ToArgb();
                int c1 = st.SlotColors.Length > 1 ? st.SlotColors[1] : Color.ParseColor("#EB0C6D").ToArgb();
                int c2 = st.SlotColors.Length > 2 ? st.SlotColors[2] : Color.ParseColor("#FFF100").ToArgb();

                float r1 = Math.Max(w, h) * (0.48f + energy * 0.12f);
                _glowPaint.SetShader(new RadialGradient(
                    w * 0.25f + MathF.Sin(_phase * 0.4f) * w * 0.06f,
                    h * 0.30f,
                    r1,
                    Color.Argb((int)(78 + energy * 45), Color.GetRedComponent(c0), Color.GetGreenComponent(c0), Color.GetBlueComponent(c0)),
                    Color.Transparent,
                    Shader.TileMode.Clamp!));
                c.DrawRect(0, 0, w, h, _glowPaint);

                _glowPaint.SetShader(new RadialGradient(
                    w * 0.78f + MathF.Cos(_phase * 0.35f) * w * 0.06f,
                    h * 0.65f,
                    r1,
                    Color.Argb((int)(72 + energy * 45), Color.GetRedComponent(c1), Color.GetGreenComponent(c1), Color.GetBlueComponent(c1)),
                    Color.Transparent,
                    Shader.TileMode.Clamp!));
                c.DrawRect(0, 0, w, h, _glowPaint);
                _glowPaint.SetShader(null);

                // 3. Fanned DropMix cards hero showcase centered on screen
                var bmps = new List<(Bitmap bmp, int col)>();
                for (int i = 0; i < st.ArtPaths.Length; i++)
                {
                    var b = GetBmp(st.ArtPaths[i]);
                    if (b != null)
                        bmps.Add((b, st.SlotColors.Length > i ? st.SlotColors[i] : c2));
                }

                if (bmps.Count > 0)
                {
                    bool landscape = w > h;
                    float cardSz = landscape ? Math.Min(h * 0.46f, w * 0.24f) : Math.Min(w * 0.54f, h * 0.30f);
                    float cx = w * 0.5f;
                    float cy = h * 0.48f;
                    float spreadX = landscape ? cardSz * 0.78f : cardSz * 0.46f;
                    int mid = bmps.Count / 2;

                    // Draw outer cards first, hero center card last on top
                    var order = Enumerable.Range(0, bmps.Count)
                        .OrderByDescending(i => Math.Abs(i - mid))
                        .ToArray();

                    foreach (int idx in order)
                    {
                        float offset = idx - (bmps.Count - 1) * 0.5f;
                        float ang = offset * (landscape ? 5.5f : 8.5f);
                        float dx = offset * spreadX;
                        float dy = Math.Abs(offset) * (landscape ? 14f : 26f) - (idx == mid ? energy * 16f : 0f);
                        float scale = 1f - Math.Abs(offset) * 0.06f;

                        c.Save();
                        c.Translate(cx + dx, cy + dy);
                        c.Rotate(ang);
                        c.Scale(scale, scale);

                        float half = cardSz * 0.5f;
                        var rect = new RectF(-half, -half, half, half);
                        float rad = cardSz * 0.09f;

                        // Card glow frame
                        _borderPaint.StrokeWidth = Math.Max(4f, cardSz * 0.018f);
                        _borderPaint.Color = new Color(bmps[idx].col);

                        using var path = new global::Android.Graphics.Path();
                        path.AddRoundRect(rect, rad, rad, global::Android.Graphics.Path.Direction.Cw!);
                        c.Save();
                        c.ClipPath(path);
                        c.DrawBitmap(bmps[idx].bmp, null, rect, _paint);
                        c.Restore();
                        c.DrawRoundRect(rect, rad, rad, _borderPaint);
                        c.Restore();
                    }
                }

                // 4. Clean minimal footer caption
                if (!string.IsNullOrWhiteSpace(st.Title))
                {
                    _textPaint.TextSize = Math.Clamp(w * 0.036f, 28f, 52f);
                    _subPaint.TextSize = Math.Clamp(w * 0.021f, 18f, 30f);
                    float baseY = h * 0.84f;
                    c.DrawText(st.Title.ToUpperInvariant(), w * 0.5f, baseY, _textPaint);
                    if (!string.IsNullOrWhiteSpace(st.Subtitle))
                        c.DrawText(st.Subtitle.ToUpperInvariant(), w * 0.5f, baseY + _subPaint.TextSize * 1.45f, _subPaint);
                }
            }
            catch (Exception ex)
            {
                Log.Warn("OpenMixLiveWall", $"DrawFrame error: {ex.Message}");
            }
            finally
            {
                if (c != null)
                {
                    try { holder.UnlockCanvasAndPost(c); } catch { }
                }
            }
        }
    }
}
