#pragma warning disable CA1416
using System;
using Android.App;
using Android.Content;
using Android.Service.QuickSettings;
using Android.Util;

namespace OpenMix.Android;

/// <summary>
/// Android Quick Settings Pull-Down Tile ("OpenMix Auto-DJ"):
/// toggle Endless Auto-DJ directly from the Pixel / Samsung Quick Settings shade without opening the app.
/// </summary>
[Service(
    Name = "com.DogeManTen.OpenMixAndroid.AutoDjTileService",
    Label = "OpenMix Auto-DJ",
    Icon = "@drawable/ic_stat_board_battery",
    Permission = "android.permission.BIND_QUICK_SETTINGS_TILE",
    Exported = true)]
[IntentFilter(new[] { ActionQsTile })]
public sealed class AutoDjTileService : TileService
{
    private static volatile IOpenMixWidgetHost? _host;

    public static void Attach(IOpenMixWidgetHost host) => _host = host;

    public static void RequestRefresh(Context ctx)
    {
        if (!OperatingSystem.IsAndroidVersionAtLeast(24)) return;
        try
        {
            RequestListeningState(ctx, new ComponentName(ctx, Java.Lang.Class.FromType(typeof(AutoDjTileService))));
        }
        catch { }
    }

    public override void OnStartListening()
    {
        base.OnStartListening();
        SyncTile();
    }

    public override void OnClick()
    {
        base.OnClick();
        var host = _host;
        if (host == null)
        {
            try
            {
                var i = new Intent(this, typeof(MainActivity));
                i.SetFlags(ActivityFlags.NewTask | ActivityFlags.SingleTop | ActivityFlags.ClearTop);
                i.PutExtra("start_autodj", true);
                if (OperatingSystem.IsAndroidVersionAtLeast(34))
                {
                    var pi = PendingIntent.GetActivity(this, 601, i, PendingIntentFlags.UpdateCurrent | PendingIntentFlags.Immutable);
                    if (pi != null) StartActivityAndCollapse(pi);
                }
                else
                {
#pragma warning disable CA1422
                    StartActivityAndCollapse(i);
#pragma warning restore CA1422
                }
            }
            catch (Exception ex) { Log.Warn("OpenMixQsTile", $"Launch error: {ex.Message}"); }
            return;
        }

        try
        {
            host.WidgetToggleAutoDj();
            SyncTile();
            OpenMixAppWidgetProvider.RefreshAll(this);
        }
        catch (Exception ex)
        {
            Log.Warn("OpenMixQsTile", $"Toggle error: {ex.Message}");
        }
    }

    private void SyncTile()
    {
        var tile = QsTile;
        if (tile == null) return;
        var snap = _host?.GetWidgetSnapshot();
        bool on = snap?.AutoDjOn == true;
        tile.State = on ? TileState.Active : TileState.Inactive;
        tile.Label = "OpenMix Auto-DJ";
        if (OperatingSystem.IsAndroidVersionAtLeast(29))
        {
            tile.Subtitle = snap == null
                ? "Tap to start"
                : on ? (string.IsNullOrWhiteSpace(snap.Subtitle) ? "Live Mixing" : snap.Subtitle)
                     : "Off";
        }
        tile.UpdateTile();
    }
}
