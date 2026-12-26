using System;
using System.IO;
using Android.App;
using Android.Appwidget;
using Android.Content;
using Android.Graphics;
using Android.Util;
using Android.Widget;

namespace OpenMix.Android;

public sealed record WidgetSnapshot(
    bool Live,
    bool AutoDjOn,
    bool Playing,
    string Badge,
    string Title,
    string Subtitle,
    string? ArtPath);

public interface IOpenMixWidgetHost
{
    WidgetSnapshot GetWidgetSnapshot();
    void WidgetToggleAutoDj();
    void WidgetTogglePlayPause();
    void WidgetNextMix();
    void WidgetDropMix();
}

/// <summary>
/// Native Android 4x2 Home-Screen Widget showing live OpenMix card art, BPM/Key,
/// and 1-tap Auto-DJ, Play/Pause, Next Mix, and DropMix controls.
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
})]
[MetaData("android.appwidget.provider", Resource = "@xml/openmix_widget_info")]
public sealed class OpenMixAppWidgetProvider : AppWidgetProvider
{
    public const string ActionAutoDj = "com.DogeManTen.OpenMixAndroid.WIDGET_AUTODJ";
    public const string ActionPlayPause = "com.DogeManTen.OpenMixAndroid.WIDGET_PLAYPAUSE";
    public const string ActionNext = "com.DogeManTen.OpenMixAndroid.WIDGET_NEXT";
    public const string ActionDropMix = "com.DogeManTen.OpenMixAndroid.WIDGET_DROPMIX";

    private static volatile IOpenMixWidgetHost? _host;
    private static WidgetSnapshot _lastSnap = new(false, false, false, "OPENMIX", "Tap to OpenMix", "Ready to mix", null);

    public static void Attach(IOpenMixWidgetHost host) => _host = host;

    public static void RefreshAll(Context ctx)
    {
        try
        {
            var host = _host;
            if (host != null) _lastSnap = host.GetWidgetSnapshot();
            var mgr = AppWidgetManager.GetInstance(ctx);
            if (mgr == null) return;
            var ids = mgr.GetAppWidgetIds(new ComponentName(ctx, Java.Lang.Class.FromType(typeof(OpenMixAppWidgetProvider))));
            if (ids == null || ids.Length == 0) return;
            var views = BuildViews(ctx, _lastSnap);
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
            var host = _host;
            if (host != null) _lastSnap = host.GetWidgetSnapshot();
            var views = BuildViews(context, _lastSnap);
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
        if (act is not (ActionAutoDj or ActionPlayPause or ActionNext or ActionDropMix)) return;

        var host = _host;
        if (host == null)
        {
            // App process isn't running yet — launch MainActivity cleanly (and auto-start Auto-DJ if that button was tapped)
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

        bool setBmp = false;
        if (!string.IsNullOrWhiteSpace(snap.ArtPath) && File.Exists(snap.ArtPath))
        {
            try
            {
                var bmp = BitmapFactory.DecodeFile(snap.ArtPath);
                if (bmp != null)
                {
                    var scaled = Bitmap.CreateScaledBitmap(bmp, 168, 168, true);
                    rv.SetImageViewBitmap(Resource.Id.om_w_art, scaled ?? bmp);
                    if (scaled != null && scaled != bmp) bmp.Recycle();
                    setBmp = true;
                }
            }
            catch { }
        }
        if (!setBmp)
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
