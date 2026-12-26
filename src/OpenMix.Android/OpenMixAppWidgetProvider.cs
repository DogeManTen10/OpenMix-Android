using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Android.App;
using Android.Appwidget;
using Android.Content;
using Android.Graphics;
using Android.OS;
using Android.Util;
using Android.Views;
using Android.Widget;
using IOPath = System.IO.Path;

namespace OpenMix.Android;

public sealed record WidgetSlotArt(string Path, int ColorArgb);

public sealed record WidgetSnapshot(
    bool Live,
    bool AutoDjOn,
    bool Playing,
    string Badge,
    string Title,
    string Subtitle,
    WidgetSlotArt[] Slots);

public interface IOpenMixWidgetHost
{
    WidgetSnapshot GetWidgetSnapshot();
    void WidgetToggleAutoDj();
    void WidgetTogglePlayPause();
    void WidgetNextMix();
    void WidgetDropMix();
}

/// <summary>
/// Native Android 4x2 Home-Screen Widget:
/// • When a mix is actively playing: shows ALL active cards of the mix (up to all 5) with colored DropMix frames,
///   title, BPM/Key, and 1-tap Auto-DJ, Play/Pause, Next Mix, and DropMix buttons.
/// • When app is fully closed OR nothing is playing on the board: hides ALL text &amp; buttons and displays
///   a clean, edge-to-edge pure HD card art showcase cycling through all 440 HD cards!
/// </summary>
[BroadcastReceiver(
    Name = "com.DogeManTen.OpenMixAndroid.OpenMixAppWidgetProvider",
    Label = "OpenMix Live Deck",
    Exported = true)]
[IntentFilter(new[]
{
    AppWidgetManager.ActionAppwidgetUpdate,
    ActionAutoDj,
    ActionPlayPause,
    ActionNext,
    ActionDropMix,
    ActionCycleArt,
})]
[MetaData("android.appwidget.provider", Resource = "@xml/openmix_widget_info")]
public sealed class OpenMixAppWidgetProvider : AppWidgetProvider
{
    public const string ActionAutoDj = "com.DogeManTen.OpenMixAndroid.WIDGET_AUTODJ";
    public const string ActionPlayPause = "com.DogeManTen.OpenMixAndroid.WIDGET_PLAYPAUSE";
    public const string ActionNext = "com.DogeManTen.OpenMixAndroid.WIDGET_NEXT";
    public const string ActionDropMix = "com.DogeManTen.OpenMixAndroid.WIDGET_DROPMIX";
    public const string ActionCycleArt = "com.DogeManTen.OpenMixAndroid.WIDGET_CYCLE_ART";

    private const string PrefsName = "openmix_widget_prefs";
    private const string KeyIdx = "hd_art_idx";

    private static volatile IOpenMixWidgetHost? _host;
    private static readonly object _catLock = new();
    private static string[] _hdArtFiles = Array.Empty<string>();
    private static DateTime _hdScanUtc = DateTime.MinValue;

    public static void Attach(IOpenMixWidgetHost host) => _host = host;

    public static void RefreshAll(Context ctx, bool advanceIdleCycle = false)
    {
        try
        {
            var mgr = AppWidgetManager.GetInstance(ctx);
            if (mgr == null) return;
            var ids = mgr.GetAppWidgetIds(new ComponentName(ctx, Java.Lang.Class.FromType(typeof(OpenMixAppWidgetProvider))));
            if (ids == null || ids.Length == 0) return;

            var snap = GetActiveMixSnapshot();
            var views = snap != null
                ? BuildActiveMixViews(ctx, snap)
                : BuildPureIdleArtViews(ctx, advanceIdleCycle);
            foreach (int id in ids)
                mgr.UpdateAppWidget(id, views);

            EnsureIdleCycleAlarm(ctx);
        }
        catch (Exception ex)
        {
            Log.Warn("OpenMixWidget", $"RefreshAll error: {ex.Message}");
        }
    }

    public override void OnEnabled(Context? context)
    {
        base.OnEnabled(context);
        if (context != null) EnsureIdleCycleAlarm(context);
    }

    public override void OnDisabled(Context? context)
    {
        base.OnDisabled(context);
        if (context != null) CancelIdleCycleAlarm(context);
    }

    public override void OnUpdate(Context? context, AppWidgetManager? appWidgetManager, int[]? appWidgetIds)
    {
        base.OnUpdate(context, appWidgetManager, appWidgetIds);
        if (context == null || appWidgetManager == null || appWidgetIds == null) return;
        try
        {
            var snap = GetActiveMixSnapshot();
            var views = snap != null
                ? BuildActiveMixViews(context, snap)
                : BuildPureIdleArtViews(context, advance: true);
            foreach (int id in appWidgetIds)
                appWidgetManager.UpdateAppWidget(id, views);
            EnsureIdleCycleAlarm(context);
        }
        catch (Exception ex)
        {
            Log.Warn("OpenMixWidget", $"OnUpdate error: {ex.Message}");
        }
    }

    public override void OnReceive(Context? context, Intent? intent)
    {
        base.OnReceive(context, intent);
        if (context == null || intent == null) return;
        string act = intent.Action ?? "";
        if (act == ActionCycleArt)
        {
            // Only advance when nothing is playing on the board (including when app is fully closed!)
            if (GetActiveMixSnapshot() == null)
                RefreshAll(context, advanceIdleCycle: true);
            return;
        }
        if (act is not (ActionAutoDj or ActionPlayPause or ActionNext or ActionDropMix)) return;

        var host = _host;
        if (host == null)
        {
            try
            {
                var launch = new Intent(context, typeof(MainActivity));
                launch.SetFlags(ActivityFlags.NewTask | ActivityFlags.SingleTop | ActivityFlags.ClearTop);
                if (act == ActionAutoDj) launch.PutExtra("start_autodj", true);
                context.StartActivity(launch);
            }
            catch { }
            return;
        }

        try
        {
            switch (act)
            {
                case ActionAutoDj: host.WidgetToggleAutoDj(); break;
                case ActionPlayPause: host.WidgetTogglePlayPause(); break;
                case ActionNext: host.WidgetNextMix(); break;
                case ActionDropMix: host.WidgetDropMix(); break;
            }
            RefreshAll(context);
        }
        catch (Exception ex)
        {
            Log.Warn("OpenMixWidget", $"Action {act} error: {ex.Message}");
        }
    }

    private static WidgetSnapshot? GetActiveMixSnapshot()
    {
        var host = _host;
        if (host == null) return null;
        try
        {
            var snap = host.GetWidgetSnapshot();
            return snap.Slots.Length > 0 ? snap : null;
        }
        catch { return null; }
    }

    private static void EnsureIdleCycleAlarm(Context ctx)
    {
        try
        {
            var am = (AlarmManager?)ctx.GetSystemService(Context.AlarmService);
            if (am == null) return;
            var pi = MakeBroadcast(ctx, ActionCycleArt, 599);
            long intervalMs = 60_000L; // cycle HD art every ~60s even when OpenMix is fully closed!
            am.SetInexactRepeating(AlarmType.ElapsedRealtime, SystemClock.ElapsedRealtime() + intervalMs, intervalMs, pi);
        }
        catch { }
    }

    private static void CancelIdleCycleAlarm(Context ctx)
    {
        try
        {
            var am = (AlarmManager?)ctx.GetSystemService(Context.AlarmService);
            am?.Cancel(MakeBroadcast(ctx, ActionCycleArt, 599));
        }
        catch { }
    }

    private static string[] GetHdArtCatalog(Context ctx)
    {
        lock (_catLock)
        {
            if (_hdArtFiles.Length > 0 && (DateTime.UtcNow - _hdScanUtc).TotalMinutes < 15)
                return _hdArtFiles;

            _hdScanUtc = DateTime.UtcNow;
            var roots = new List<string>();
            try { var ext = ctx.GetExternalFilesDir(null)?.AbsolutePath; if (!string.IsNullOrEmpty(ext)) roots.Add(IOPath.Combine(ext, "OpenMix")); } catch { }
            try { var fl = ctx.FilesDir?.AbsolutePath; if (!string.IsNullOrEmpty(fl)) roots.Add(IOPath.Combine(fl, "OpenMix")); } catch { }
            roots.Add("/sdcard/OpenMix");

            string[] subDirs =
            {
                IOPath.Combine("cardassets", "card_hd"),
                IOPath.Combine("cardassets", "card_png"),
                IOPath.Combine("cardassets", "card_thumb"),
                IOPath.Combine("assets_raw", "card_art_hd"),
            };

            foreach (var r in roots)
            {
                foreach (var sub in subDirs)
                {
                    var dir = IOPath.Combine(r, sub);
                    try
                    {
                        if (!Directory.Exists(dir)) continue;
                        var files = Directory.GetFiles(dir, "*.jpg")
                            .Concat(Directory.GetFiles(dir, "*.png"))
                            .Concat(Directory.GetFiles(dir, "*.webp"))
                            .OrderBy(f => f, StringComparer.OrdinalIgnoreCase)
                            .ToArray();
                        if (files.Length > 0)
                        {
                            _hdArtFiles = files;
                            Log.Info("OpenMixWidget", $"Loaded {files.Length} HD card arts from {dir}");
                            return _hdArtFiles;
                        }
                    }
                    catch { }
                }
            }
            return _hdArtFiles;
        }
    }

    private static Bitmap? DecodeScaled(string path, int targetPx)
    {
        try
        {
            if (!File.Exists(path)) return null;
            var bounds = new BitmapFactory.Options { InJustDecodeBounds = true };
            BitmapFactory.DecodeFile(path, bounds);
            int sample = 1;
            while (bounds.OutWidth / (sample * 2) >= targetPx && bounds.OutHeight / (sample * 2) >= targetPx)
                sample *= 2;
            var opts = new BitmapFactory.Options { InSampleSize = sample };
            return BitmapFactory.DecodeFile(path, opts);
        }
        catch { return null; }
    }

    // Pure clean rounded HD card art filling 100% of the widget (zero text, zero buttons!)
    private static Bitmap? RenderPureHdArtBitmap(string artPath)
    {
        using var art = DecodeScaled(artPath, 640);
        if (art == null) return null;
        try
        {
            const int W = 760, H = 400;
            const float rad = 44f;
            var bmp = Bitmap.CreateBitmap(W, H, Bitmap.Config.Argb8888!);
            using var c = new Canvas(bmp);
            c.DrawColor(Color.Transparent);

            var outRect = new RectF(0, 0, W, H);
            using var clip = new global::Android.Graphics.Path();
            clip.AddRoundRect(outRect, rad, rad, global::Android.Graphics.Path.Direction.Cw!);
            c.ClipPath(clip);

            // Center-crop the square HD card art cleanly to fill the rounded widget edge-to-edge
            float srcAspect = (float)art.Width / Math.Max(1, art.Height);
            float dstAspect = (float)W / H;
            Rect srcRect;
            if (srcAspect < dstAspect)
            {
                int cropH = Math.Max(1, (int)(art.Width / dstAspect));
                int top = Math.Max(0, (art.Height - cropH) / 2);
                srcRect = new Rect(0, top, art.Width, Math.Min(art.Height, top + cropH));
            }
            else
            {
                int cropW = Math.Max(1, (int)(art.Height * dstAspect));
                int left = Math.Max(0, (art.Width - cropW) / 2);
                srcRect = new Rect(left, 0, Math.Min(art.Width, left + cropW), art.Height);
            }

            using var paint = new Paint(PaintFlags.AntiAlias | PaintFlags.FilterBitmap);
            c.DrawBitmap(art, srcRect, outRect, paint);
            return bmp;
        }
        catch (Exception ex)
        {
            Log.Warn("OpenMixWidget", $"RenderPureHdArtBitmap error: {ex.Message}");
            return null;
        }
    }

    // Active mix composite strip showing ALL active cards side-by-side with DropMix slot borders
    private static Bitmap? RenderMixStripBitmap(WidgetSlotArt[] slots)
    {
        if (slots.Length == 0) return null;
        try
        {
            int n = Math.Min(5, slots.Length);
            const int cardSz = 148;
            const int gap = 10;
            const int pad = 6;
            int totalW = pad * 2 + n * cardSz + (n - 1) * gap;
            int totalH = pad * 2 + cardSz;

            var bmp = Bitmap.CreateBitmap(totalW, totalH, Bitmap.Config.Argb8888!);
            using var c = new Canvas(bmp);
            c.DrawColor(Color.Transparent);

            using var paint = new Paint(PaintFlags.AntiAlias | PaintFlags.FilterBitmap);
            using var border = new Paint(PaintFlags.AntiAlias);
            border.SetStyle(Paint.Style.Stroke);
            border.StrokeWidth = 4.5f;

            for (int i = 0; i < n; i++)
            {
                float x = pad + i * (cardSz + gap);
                float y = pad;
                var rect = new RectF(x, y, x + cardSz, y + cardSz);
                float rad = 16f;

                using var clip = new global::Android.Graphics.Path();
                clip.AddRoundRect(rect, rad, rad, global::Android.Graphics.Path.Direction.Cw!);

                using var art = DecodeScaled(slots[i].Path, 220);
                c.Save();
                c.ClipPath(clip);
                if (art != null) c.DrawBitmap(art, null, rect, paint);
                else c.DrawColor(Color.Rgb(18, 22, 36));
                c.Restore();

                border.Color = new Color(slots[i].ColorArgb);
                c.DrawRoundRect(rect, rad, rad, border);
            }
            return bmp;
        }
        catch (Exception ex)
        {
            Log.Warn("OpenMixWidget", $"RenderMixStripBitmap error: {ex.Message}");
            return null;
        }
    }

    private static PendingIntent MakeBroadcast(Context ctx, string action, int reqCode)
    {
        var i = new Intent(ctx, typeof(OpenMixAppWidgetProvider));
        i.SetAction(action);
        var flags = PendingIntentFlags.UpdateCurrent | (OperatingSystem.IsAndroidVersionAtLeast(23) ? PendingIntentFlags.Immutable : 0);
        return PendingIntent.GetBroadcast(ctx, reqCode, i, flags)!;
    }

    private static PendingIntent MakeOpenAppIntent(Context ctx)
    {
        var openIntent = new Intent(ctx, typeof(MainActivity));
        openIntent.SetFlags(ActivityFlags.NewTask | ActivityFlags.SingleTop | ActivityFlags.ClearTop);
        var piFlags = PendingIntentFlags.UpdateCurrent | (OperatingSystem.IsAndroidVersionAtLeast(23) ? PendingIntentFlags.Immutable : 0);
        return PendingIntent.GetActivity(ctx, 501, openIntent, piFlags)!;
    }

    private static RemoteViews BuildPureIdleArtViews(Context ctx, bool advance)
    {
        var rv = new RemoteViews(ctx.PackageName, Resource.Layout.openmix_widget);
        rv.SetViewVisibility(Resource.Id.om_w_idle_art, ViewStates.Visible);
        rv.SetViewVisibility(Resource.Id.om_w_active_wrap, ViewStates.Gone);

        var all = GetHdArtCatalog(ctx);
        if (all.Length > 0)
        {
            var prefs = ctx.GetSharedPreferences(PrefsName, FileCreationMode.Private);
            int idx = prefs?.GetInt(KeyIdx, -1) ?? -1;
            if (idx < 0 || idx >= all.Length)
                idx = (int)(DateTimeOffset.UtcNow.ToUnixTimeSeconds() % all.Length);
            else if (advance)
                idx = (idx + 17) % all.Length; // coprime stride (gcd(17,440)=1) visits EVERY single HD card in varied order!
            prefs?.Edit()?.PutInt(KeyIdx, idx)?.Apply();

            using var bmp = RenderPureHdArtBitmap(all[idx]);
            if (bmp != null)
                rv.SetImageViewBitmap(Resource.Id.om_w_idle_art, bmp);
            else
                rv.SetImageViewResource(Resource.Id.om_w_idle_art, Resource.Mipmap.openmix_icon);
        }
        else
        {
            rv.SetImageViewResource(Resource.Id.om_w_idle_art, Resource.Mipmap.openmix_icon);
        }

        rv.SetOnClickPendingIntent(Resource.Id.om_widget_root, MakeOpenAppIntent(ctx));
        return rv;
    }

    private static RemoteViews BuildActiveMixViews(Context ctx, WidgetSnapshot snap)
    {
        var rv = new RemoteViews(ctx.PackageName, Resource.Layout.openmix_widget);
        rv.SetViewVisibility(Resource.Id.om_w_idle_art, ViewStates.Gone);
        rv.SetViewVisibility(Resource.Id.om_w_active_wrap, ViewStates.Visible);

        rv.SetTextViewText(Resource.Id.om_w_badge, snap.Badge);
        rv.SetTextViewText(Resource.Id.om_w_title, snap.Title);
        rv.SetTextViewText(Resource.Id.om_w_sub, snap.Subtitle);
        rv.SetTextViewText(Resource.Id.om_w_autodj, snap.AutoDjOn ? "AUTO-DJ ON" : "AUTO-DJ");
        rv.SetTextViewText(Resource.Id.om_w_play, snap.Playing ? "⏸" : "▶");

        using var strip = RenderMixStripBitmap(snap.Slots);
        if (strip != null)
            rv.SetImageViewBitmap(Resource.Id.om_w_art, strip);
        else
            rv.SetImageViewResource(Resource.Id.om_w_art, Resource.Mipmap.openmix_icon);

        rv.SetOnClickPendingIntent(Resource.Id.om_widget_root, MakeOpenAppIntent(ctx));
        rv.SetOnClickPendingIntent(Resource.Id.om_w_autodj, MakeBroadcast(ctx, ActionAutoDj, 502));
        rv.SetOnClickPendingIntent(Resource.Id.om_w_play, MakeBroadcast(ctx, ActionPlayPause, 503));
        rv.SetOnClickPendingIntent(Resource.Id.om_w_next, MakeBroadcast(ctx, ActionNext, 504));
        rv.SetOnClickPendingIntent(Resource.Id.om_w_dm, MakeBroadcast(ctx, ActionDropMix, 505));
        return rv;
    }
}
