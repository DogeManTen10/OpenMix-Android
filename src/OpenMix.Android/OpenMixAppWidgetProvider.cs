using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Android.App;
using Android.Appwidget;
using Android.Content;
using Android.Graphics;
using Android.Util;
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
/// • When playing: renders the ENTIRE active mix (up to all 5 card arts side-by-side with slot color frames),
///   mix title, BPM/Key, and 1-tap Auto-DJ, Play/Pause, Next Mix, and DropMix controls.
/// • When idle / nothing playing: smoothly cycles through ALL HD DropMix card art on disk!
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

    private static readonly int[] DefaultSlotColors =
    {
        unchecked((int)0xFFFFF100),
        unchecked((int)0xFFEB0C6D),
        unchecked((int)0xFF00E5FF),
        unchecked((int)0xFF2996FF),
        unchecked((int)0xFF50B048),
    };

    private static volatile IOpenMixWidgetHost? _host;
    private static readonly object _cycleLock = new();
    private static string[] _hdArtFiles = Array.Empty<string>();
    private static DateTime _hdScanUtc = DateTime.MinValue;
    private static int _cycleOffset;

    public static void Attach(IOpenMixWidgetHost host) => _host = host;

    public static void RefreshAll(Context ctx, bool advanceIdleCycle = false)
    {
        try
        {
            var mgr = AppWidgetManager.GetInstance(ctx);
            if (mgr == null) return;
            var ids = mgr.GetAppWidgetIds(new ComponentName(ctx, Java.Lang.Class.FromType(typeof(OpenMixAppWidgetProvider))));
            if (ids == null || ids.Length == 0) return;

            var snap = ResolveSnapshot(advanceIdleCycle);
            var views = BuildViews(ctx, snap);
            foreach (int id in ids)
                mgr.UpdateAppWidget(id, views);
        }
        catch (Exception ex)
        {
            Log.Warn("OpenMixWidget", $"RefreshAll error: {ex.Message}");
        }
    }

    public override void OnUpdate(Context? context, AppWidgetManager? appWidgetManager, int[]? appWidgetIds)
    {
        base.OnUpdate(context, appWidgetManager, appWidgetIds);
        if (context == null || appWidgetManager == null || appWidgetIds == null) return;
        try
        {
            var snap = ResolveSnapshot(advanceIdleCycle: true);
            var views = BuildViews(context, snap);
            foreach (int id in appWidgetIds)
                appWidgetManager.UpdateAppWidget(id, views);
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
            RefreshAll(context, advanceIdleCycle: true);
            return;
        }
        if (act is not (ActionAutoDj or ActionPlayPause or ActionNext or ActionDropMix)) return;

        var host = _host;
        if (host == null)
        {
            // App isn't running: NEXT cycles HD art right on the widget; other buttons launch OpenMix cleanly
            if (act == ActionNext)
            {
                RefreshAll(context, advanceIdleCycle: true);
                return;
            }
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
            var cur = host.GetWidgetSnapshot();
            bool hasCards = cur.Slots.Length > 0;
            switch (act)
            {
                case ActionAutoDj: host.WidgetToggleAutoDj(); break;
                case ActionPlayPause: host.WidgetTogglePlayPause(); break;
                case ActionNext:
                    if (hasCards || cur.AutoDjOn) host.WidgetNextMix();
                    else { RefreshAll(context, advanceIdleCycle: true); return; }
                    break;
                case ActionDropMix: host.WidgetDropMix(); break;
            }
            RefreshAll(context);
        }
        catch (Exception ex)
        {
            Log.Warn("OpenMixWidget", $"Action {act} error: {ex.Message}");
        }
    }

    private static string[] GetHdArtCatalog()
    {
        lock (_cycleLock)
        {
            if (_hdArtFiles.Length > 0 && (DateTime.UtcNow - _hdScanUtc).TotalMinutes < 15)
                return _hdArtFiles;

            _hdScanUtc = DateTime.UtcNow;
            var dirs = new[]
            {
                "/sdcard/OpenMix/assets_raw/card_art_hd",
                "/sdcard/OpenMix/assets_raw/card_art_png",
                "/sdcard/OpenMix/art_unpacked",
            };
            foreach (var dir in dirs)
            {
                try
                {
                    if (!Directory.Exists(dir)) continue;
                    var files = Directory.GetFiles(dir, "*.png")
                        .Concat(Directory.GetFiles(dir, "*.jpg"))
                        .Concat(Directory.GetFiles(dir, "*.webp"))
                        .OrderBy(f => f, StringComparer.OrdinalIgnoreCase)
                        .ToArray();
                    if (files.Length > 0)
                    {
                        _hdArtFiles = files;
                        // Start at a deterministic-but-varied offset across the whole catalog
                        if (_cycleOffset == 0)
                            _cycleOffset = (int)(DateTimeOffset.UtcNow.ToUnixTimeSeconds() % files.Length);
                        return _hdArtFiles;
                    }
                }
                catch { }
            }
            return _hdArtFiles;
        }
    }

    private static WidgetSnapshot ResolveSnapshot(bool advanceIdleCycle)
    {
        var host = _host;
        if (host != null)
        {
            try
            {
                var snap = host.GetWidgetSnapshot();
                if (snap.Slots.Length > 0) return snap;
                // Board is currently empty -> cycle through all HD card art while keeping live status!
                return BuildIdleHdGallerySnapshot(snap.AutoDjOn, snap.Playing, advanceIdleCycle);
            }
            catch { }
        }
        return BuildIdleHdGallerySnapshot(false, false, advanceIdleCycle);
    }

    private static WidgetSnapshot BuildIdleHdGallerySnapshot(bool autoDjOn, bool playing, bool advance)
    {
        var all = GetHdArtCatalog();
        if (all.Length == 0)
            return new WidgetSnapshot(false, autoDjOn, playing, "OPENMIX", "Tap to Mix", "Ready", Array.Empty<WidgetSlotArt>());

        int start;
        lock (_cycleLock)
        {
            if (advance) _cycleOffset = (_cycleOffset + 5) % all.Length;
            start = _cycleOffset;
        }

        var slots = new List<WidgetSlotArt>(5);
        int count = Math.Min(5, all.Length);
        for (int i = 0; i < count; i++)
        {
            string p = all[(start + i) % all.Length];
            slots.Add(new WidgetSlotArt(p, DefaultSlotColors[i % DefaultSlotColors.Length]));
        }
        int page = (start / 5) + 1;
        int totalPages = Math.Max(1, (all.Length + 4) / 5);
        return new WidgetSnapshot(
            false,
            autoDjOn,
            playing,
            "OPENMIX · HD ART",
            $"HD Art Showcase · {all.Length} Cards",
            $"{page}/{totalPages} · Tap NEXT or Open",
            slots.ToArray());
    }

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

                // Load scaled-down sample so memory stays tiny even for 2K HD card art
                Bitmap? art = null;
                try
                {
                    if (File.Exists(slots[i].Path))
                    {
                        var bounds = new BitmapFactory.Options { InJustDecodeBounds = true };
                        BitmapFactory.DecodeFile(slots[i].Path, bounds);
                        int sample = 1;
                        while (bounds.OutWidth / (sample * 2) >= 220 && bounds.OutHeight / (sample * 2) >= 220)
                            sample *= 2;
                        var decOpts = new BitmapFactory.Options { InSampleSize = sample };
                        art = BitmapFactory.DecodeFile(slots[i].Path, decOpts);
                    }
                }
                catch { }

                c.Save();
                c.ClipPath(clip);
                if (art != null)
                {
                    c.DrawBitmap(art, null, rect, paint);
                    art.Recycle();
                    art.Dispose();
                }
                else
                {
                    c.DrawColor(Color.Rgb(18, 22, 36));
                }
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

    private static RemoteViews BuildViews(Context ctx, WidgetSnapshot snap)
    {
        var rv = new RemoteViews(ctx.PackageName, Resource.Layout.openmix_widget);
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

        var openIntent = new Intent(ctx, typeof(MainActivity));
        openIntent.SetFlags(ActivityFlags.NewTask | ActivityFlags.SingleTop | ActivityFlags.ClearTop);
        var piFlags = PendingIntentFlags.UpdateCurrent | (OperatingSystem.IsAndroidVersionAtLeast(23) ? PendingIntentFlags.Immutable : 0);
        rv.SetOnClickPendingIntent(Resource.Id.om_widget_root, PendingIntent.GetActivity(ctx, 501, openIntent, piFlags));
        rv.SetOnClickPendingIntent(Resource.Id.om_w_autodj, MakeBroadcast(ctx, ActionAutoDj, 502));
        rv.SetOnClickPendingIntent(Resource.Id.om_w_play, MakeBroadcast(ctx, ActionPlayPause, 503));
        rv.SetOnClickPendingIntent(Resource.Id.om_w_next, MakeBroadcast(ctx, ActionNext, 504));
        rv.SetOnClickPendingIntent(Resource.Id.om_w_dm, MakeBroadcast(ctx, ActionDropMix, 505));
        return rv;
    }
}
