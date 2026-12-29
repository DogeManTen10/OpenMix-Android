#pragma warning disable CA1422
using System;
using Android.App;
using Android.Content;
using Android.Content.PM;
using Android.Graphics;
using Android.Graphics.Drawables;
using Android.Media;
using Android.Media.Session;
using Android.OS;
using Android.Util;

namespace OpenMix.Android;

public sealed record AutoDjNowPlaying(
    bool Enabled,
    bool Playing,
    string Title,
    string Subtitle,
    string? ArtPath,
    string? ToastNote = null,
    bool IsAutoDj = false,
    string? ModeLabel = null);

public interface IAutoDjMediaHost
{
    AutoDjNowPlaying GetNowPlaying();
    void TogglePlayPause();
    void SetPlaying(bool play);
    void NextMix();
    void SwapOne();
    void SaveCurrentMix();
    void StopAutoDj();
    void OnAppSwipedAway();
}

/// <summary>
/// Foreground MediaPlayback Service + Native Android MediaSession for active OpenMix mixes and Auto-DJ.
/// Surfaces a rich Material You lock-screen &amp; Quick Settings media player with card art and controls,
/// and instantly closes when the user swipes OpenMix out of Recents.
/// </summary>
[Service(
    Name = "com.DogeManTen.OpenMixAndroid.AutoDjMediaService",
    Exported = false,
    StopWithTask = true,
    ForegroundServiceType = ForegroundService.TypeMediaPlayback)]
public sealed class AutoDjMediaService : Service
{
    private const string Tag = "OpenMixAutoDjSvc";
    private const string ChannelId = "openmix_autodj_media";
    private const int NotifId = 4402;

    public const string ActionUpdate = "com.DogeManTen.OpenMixAndroid.AUTODJ_UPDATE";
    public const string ActionPlayPause = "com.DogeManTen.OpenMixAndroid.AUTODJ_PLAY_PAUSE";
    public const string ActionNext = "com.DogeManTen.OpenMixAndroid.AUTODJ_NEXT";
    public const string ActionSwap = "com.DogeManTen.OpenMixAndroid.AUTODJ_SWAP";
    public const string ActionSave = "com.DogeManTen.OpenMixAndroid.AUTODJ_SAVE";
    public const string ActionStop = "com.DogeManTen.OpenMixAndroid.AUTODJ_STOP";

    private const string CustomSave = "OPENMIX_SAVE_MIX";
    private const string CustomStop = "OPENMIX_STOP_AUTODJ";

    private static volatile IAutoDjMediaHost? _host;
    private static volatile AutoDjMediaService? _instance;

    private MediaSession? _session;
    private PowerManager.WakeLock? _wakeLock;
    private string? _cachedArtPath;
    private Bitmap? _cachedArtBmp;
    private bool _inForeground;

    public static void Attach(IAutoDjMediaHost host) => _host = host;

    public static void StartOrRefresh(Context ctx)
    {
        try
        {
            var inst = _instance;
            if (inst != null)
            {
                inst.RefreshNotification();
                return;
            }
            if (ctx is MainActivity ma && !ma.IsInForeground) return;
            var intent = new Intent(ctx, typeof(AutoDjMediaService));
            intent.SetAction(ActionUpdate);
            if (OperatingSystem.IsAndroidVersionAtLeast(26))
                ctx.StartForegroundService(intent);
            else
                ctx.StartService(intent);
        }
        catch (Exception ex) { Log.Warn(Tag, $"StartOrRefresh error: {ex.Message}"); }
    }

    public static void StopService(Context ctx)
    {
        try
        {
            var intent = new Intent(ctx, typeof(AutoDjMediaService));
            ctx.StopService(intent);
        }
        catch (Exception ex) { Log.Warn(Tag, $"StopService error: {ex.Message}"); }
    }

    public override IBinder? OnBind(Intent? intent) => null;

    public override void OnCreate()
    {
        base.OnCreate();
        _instance = this;
        EnsureChannel();

        try
        {
            var pm = (PowerManager?)GetSystemService(PowerService);
            _wakeLock = pm?.NewWakeLock(WakeLockFlags.Partial, "OpenMix::AutoDjWakeLock");
            _wakeLock?.SetReferenceCounted(false);
            if (_wakeLock != null && !_wakeLock.IsHeld)
                _wakeLock.Acquire();
        }
        catch (Exception ex) { Log.Warn(Tag, $"WakeLock acquire error: {ex.Message}"); }

        try
        {
            _session = new MediaSession(this, "OpenMixAutoDj");
            _session.SetCallback(new SessionCb(this));
            _session.Active = true;
        }
        catch (Exception ex) { Log.Warn(Tag, $"MediaSession init error: {ex.Message}"); }
    }

    public override StartCommandResult OnStartCommand(Intent? intent, StartCommandFlags flags, int startId)
    {
        string action = intent?.Action ?? ActionUpdate;
        var h = _host;
        if (h == null)
        {
            StopSelf();
            return StartCommandResult.NotSticky;
        }

        switch (action)
        {
            case ActionPlayPause: h.TogglePlayPause(); break;
            case ActionNext: h.NextMix(); break;
            case ActionSwap: h.SwapOne(); break;
            case ActionSave: h.SaveCurrentMix(); break;
            case ActionStop:
                h.StopAutoDj();
                StopSelf();
                return StartCommandResult.NotSticky;
        }

        var np = h.GetNowPlaying();
        if (!np.Enabled)
        {
            StopSelf();
            return StartCommandResult.NotSticky;
        }

        RefreshNotification();
        return StartCommandResult.NotSticky;
    }

    public override void OnTaskRemoved(Intent? rootIntent)
    {
        try { _host?.OnAppSwipedAway(); } catch { }
        try { StopForeground(StopForegroundFlags.Remove); } catch { }
        try
        {
            var nm = (NotificationManager?)GetSystemService(NotificationService);
            nm?.Cancel(NotifId);
        }
        catch { }
        StopSelf();
        base.OnTaskRemoved(rootIntent);
    }

    public override void OnDestroy()
    {
        _instance = null;
        try { if (_session != null) { _session.Active = false; _session.Release(); _session.Dispose(); _session = null; } } catch { }
        try { if (_wakeLock != null && _wakeLock.IsHeld) _wakeLock.Release(); _wakeLock?.Dispose(); _wakeLock = null; } catch { }
        try { _cachedArtBmp?.Recycle(); _cachedArtBmp?.Dispose(); _cachedArtBmp = null; } catch { }
        try { StopForeground(StopForegroundFlags.Remove); } catch { }
        try
        {
            var nm = (NotificationManager?)GetSystemService(NotificationService);
            nm?.Cancel(NotifId);
        }
        catch { }
        base.OnDestroy();
    }

    private void EnsureChannel()
    {
        if (!OperatingSystem.IsAndroidVersionAtLeast(26)) return;
        try
        {
            var nm = (NotificationManager?)GetSystemService(NotificationService);
            if (nm == null || nm.GetNotificationChannel(ChannelId) != null) return;
            var ch = new NotificationChannel(ChannelId, "OpenMix Auto-DJ Playback", NotificationImportance.Low)
            {
                Description = "Live Auto-DJ background audio & lock-screen media controls",
                LockscreenVisibility = NotificationVisibility.Public,
            };
            ch.SetShowBadge(false);
            ch.SetSound(null, null);
            nm.CreateNotificationChannel(ch);
        }
        catch (Exception ex) { Log.Warn(Tag, $"Channel error: {ex.Message}"); }
    }

    private Bitmap? LoadCardArt(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return _cachedArtBmp;
        if (string.Equals(path, _cachedArtPath, StringComparison.Ordinal) && _cachedArtBmp != null && !_cachedArtBmp.IsRecycled)
            return _cachedArtBmp;
        try
        {
            if (!System.IO.File.Exists(path)) return _cachedArtBmp;
            var opts = new BitmapFactory.Options { InSampleSize = 1 };
            var bmp = BitmapFactory.DecodeFile(path, opts);
            if (bmp != null)
            {
                // Keep clean square <= 512x512 so MediaMetadata binder stays lightweight & crisp
                if (bmp.Width > 512 || bmp.Height > 512)
                {
                    var scaled = Bitmap.CreateScaledBitmap(bmp, 512, 512, true);
                    if (scaled != null && scaled != bmp) { bmp.Recycle(); bmp.Dispose(); bmp = scaled; }
                }
                var old = _cachedArtBmp;
                _cachedArtBmp = bmp;
                _cachedArtPath = path;
                try { old?.Recycle(); old?.Dispose(); } catch { }
                return bmp;
            }
        }
        catch { }
        return _cachedArtBmp;
    }

    private PendingIntent MakeActionIntent(string action, int reqCode)
    {
        var i = new Intent(this, typeof(AutoDjMediaService));
        i.SetAction(action);
        var flags = PendingIntentFlags.UpdateCurrent | (OperatingSystem.IsAndroidVersionAtLeast(23) ? PendingIntentFlags.Immutable : 0);
        return PendingIntent.GetService(this, reqCode, i, flags)!;
    }

    public void RefreshNotification()
    {
        var h = _host;
        if (h == null) return;
        var np = h.GetNowPlaying();
        if (!np.Enabled)
        {
            StopSelf();
            return;
        }

        try
        {
            Bitmap? art = LoadCardArt(np.ArtPath);
            string sub = string.IsNullOrEmpty(np.ToastNote) ? np.Subtitle : $"{np.ToastNote} · {np.Subtitle}";
            string albumLabel = np.IsAutoDj ? "OpenMix Auto-DJ" : "OpenMix Live Mix";
            string subBadge = !string.IsNullOrWhiteSpace(np.ModeLabel) ? np.ModeLabel! : (np.IsAutoDj ? "AUTO-DJ" : "NOW MIXING");

            // 1) Update native MediaSession metadata & playback state (drives Pixel Material You lock-screen player!)
            if (_session != null)
            {
                var meta = new MediaMetadata.Builder()
                    .PutString(MediaMetadata.MetadataKeyTitle, np.Title)!
                    .PutString(MediaMetadata.MetadataKeyArtist, sub)!
                    .PutString(MediaMetadata.MetadataKeyAlbum, albumLabel)!
                    .PutLong(MediaMetadata.MetadataKeyDuration, -1)!;
                if (art != null && !art.IsRecycled)
                    meta.PutBitmap(MediaMetadata.MetadataKeyAlbumArt, art);
                _session.SetMetadata(meta.Build());

                long actions = PlaybackState.ActionPlayPause
                             | PlaybackState.ActionPlay
                             | PlaybackState.ActionPause
                             | PlaybackState.ActionSkipToNext
                             | PlaybackState.ActionSkipToPrevious
                             | PlaybackState.ActionStop;
                var pb = new PlaybackState.Builder()
                    .SetActions(actions)!
                    .SetState(np.Playing ? PlaybackStateCode.Playing : PlaybackStateCode.Paused, PlaybackState.PlaybackPositionUnknown, np.Playing ? 1.0f : 0.0f)!;
                pb.AddCustomAction(new PlaybackState.CustomAction.Builder(CustomSave, new Java.Lang.String("Save Mix"), global::Android.Resource.Drawable.IcMenuSave).Build()!);
                pb.AddCustomAction(new PlaybackState.CustomAction.Builder(CustomStop, new Java.Lang.String(np.IsAutoDj ? "Stop Auto-DJ" : "Close Player"), global::Android.Resource.Drawable.IcMenuCloseClearCancel).Build()!);
                _session.SetPlaybackState(pb.Build());
            }

            // 2) Build MediaStyle Notification for Foreground Service + Lock Screen + Shade
            var launch = new Intent(this, typeof(MainActivity));
            launch.SetFlags(ActivityFlags.SingleTop | ActivityFlags.ClearTop);
            var piFlags = PendingIntentFlags.UpdateCurrent | (OperatingSystem.IsAndroidVersionAtLeast(23) ? PendingIntentFlags.Immutable : 0);
            var contentPi = PendingIntent.GetActivity(this, 10, launch, piFlags);

            var nb = OperatingSystem.IsAndroidVersionAtLeast(26)
                ? new Notification.Builder(this, ChannelId)
                : new Notification.Builder(this);

            nb.SetSmallIcon(Resource.Mipmap.openmix_icon)
              .SetContentTitle(np.Title)
              .SetContentText(sub)
              .SetSubText(subBadge)
              .SetContentIntent(contentPi)
              .SetOngoing(np.Playing)
              .SetOnlyAlertOnce(true)
              .SetVisibility(NotificationVisibility.Public)
              .SetCategory(Notification.CategoryTransport);

            if (art != null && !art.IsRecycled)
                nb.SetLargeIcon(art);

            nb.AddAction(new Notification.Action.Builder(
                Icon.CreateWithResource(this, global::Android.Resource.Drawable.IcMediaPrevious),
                "Swap", MakeActionIntent(ActionSwap, 1)).Build());
            nb.AddAction(new Notification.Action.Builder(
                Icon.CreateWithResource(this, np.Playing ? global::Android.Resource.Drawable.IcMediaPause : global::Android.Resource.Drawable.IcMediaPlay),
                np.Playing ? "Pause" : "Play", MakeActionIntent(ActionPlayPause, 2)).Build());
            nb.AddAction(new Notification.Action.Builder(
                Icon.CreateWithResource(this, global::Android.Resource.Drawable.IcMediaNext),
                "Next Mix", MakeActionIntent(ActionNext, 3)).Build());
            nb.AddAction(new Notification.Action.Builder(
                Icon.CreateWithResource(this, global::Android.Resource.Drawable.IcMenuSave),
                "Save Mix", MakeActionIntent(ActionSave, 4)).Build());
            nb.AddAction(new Notification.Action.Builder(
                Icon.CreateWithResource(this, global::Android.Resource.Drawable.IcMenuCloseClearCancel),
                "Stop", MakeActionIntent(ActionStop, 5)).Build());

            var style = new Notification.MediaStyle()
                .SetShowActionsInCompactView(0, 1, 2);
            if (_session != null)
                style.SetMediaSession(_session.SessionToken);
            nb.SetStyle(style);

            var notif = nb.Build();
            if (!_inForeground)
            {
                if (OperatingSystem.IsAndroidVersionAtLeast(29))
                    StartForeground(NotifId, notif, ForegroundService.TypeMediaPlayback);
                else
                    StartForeground(NotifId, notif);
                _inForeground = true;
            }
            else
            {
                var nm = (NotificationManager?)GetSystemService(NotificationService);
                nm?.Notify(NotifId, notif);
            }
        }
        catch (Exception ex) { Log.Warn(Tag, $"RefreshNotification error: {ex.Message}"); }
    }

    private sealed class SessionCb : MediaSession.Callback
    {
        private readonly AutoDjMediaService _svc;
        public SessionCb(AutoDjMediaService svc) => _svc = svc;

        public override void OnPlay() { _host?.SetPlaying(true); _svc.RefreshNotification(); }
        public override void OnPause() { _host?.SetPlaying(false); _svc.RefreshNotification(); }
        public override void OnSkipToNext() { _host?.NextMix(); _svc.RefreshNotification(); }
        public override void OnSkipToPrevious() { _host?.SwapOne(); _svc.RefreshNotification(); }
        public override void OnStop() { _host?.StopAutoDj(); _svc.StopSelf(); }
        public override void OnCustomAction(string action, Bundle? extras)
        {
            if (action == CustomSave) { _host?.SaveCurrentMix(); _svc.RefreshNotification(); }
            else if (action == CustomStop) { _host?.StopAutoDj(); _svc.StopSelf(); }
        }
    }
}
