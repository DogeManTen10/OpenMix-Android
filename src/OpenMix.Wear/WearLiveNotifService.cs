using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Android.App;
using Android.Content;
using Android.Content.PM;
using Android.Graphics;
using Android.OS;
using Android.Util;

namespace OpenMix.Wear;

/// <summary>
/// Lightweight Wear OS Foreground Service that displays a live ongoing notification / Live Update chip
/// on the watch clock screen with the last played song, artist, and card art — ONLY while connected
/// to the open OpenMix phone app. Automatically clears the notification and stops itself the moment
/// the phone app closes or disconnects.
/// </summary>
[Service(Exported = false, ForegroundServiceType = ForegroundService.TypeDataSync)]
public sealed class WearLiveNotifService : Service
{
    public const string ActionSync = "com.DogeManTen.OpenMixWear.ACTION_SYNC";
    public const string ActionStop = "com.DogeManTen.OpenMixWear.ACTION_STOP";
    public const string ActionDropMix = "com.DogeManTen.OpenMixWear.ACTION_DROPMIX";
    public const string ActionToggleMute = "com.DogeManTen.OpenMixWear.ACTION_MUTE";

    private const string Tag = "OpenMixWearNotif";
    private const string ChannelId = "openmix_wear_live_song";
    private const int NotifId = 4102;

    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromMilliseconds(2200) };
    private static readonly HttpClient ArtHttp = new() { Timeout = TimeSpan.FromMilliseconds(4000) };

    public static volatile bool MainActivityVisible;

    private CancellationTokenSource? _cts;
    private bool _inForeground;
    private string _host = "";
    private string _song = "";
    private string _artist = "";
    private string _type = "";
    private string _image = "";
    private string _modeTitle = "Freestyle";
    private int _bpm = 128;
    private bool _muted;
    private Bitmap? _artBitmap;
    private string _artImageKey = "";
    private string _lastRenderedSig = "";

    public override IBinder? OnBind(Intent? intent) => null;

    public override void OnCreate()
    {
        base.OnCreate();
        EnsureChannel();
    }

    public override StartCommandResult OnStartCommand(Intent? intent, StartCommandFlags flags, int startId)
    {
        var act = intent?.Action ?? ActionSync;

        if (act == ActionStop)
        {
            ClearAndStop();
            return StartCommandResult.NotSticky;
        }

        if (act == ActionDropMix)
        {
            if (!string.IsNullOrWhiteSpace(_host))
                _ = SendQuickActionAsync("{\"action\":\"dropmix\"}");
            return StartCommandResult.NotSticky;
        }

        if (act == ActionToggleMute)
        {
            if (!string.IsNullOrWhiteSpace(_host))
                _ = SendQuickActionAsync("{\"action\":\"muteall\"}");
            return StartCommandResult.NotSticky;
        }

        // ActionSync
        var host = intent?.GetStringExtra("host") ?? _host;
        if (string.IsNullOrWhiteSpace(host))
        {
            ClearAndStop();
            return StartCommandResult.NotSticky;
        }

        _host = host;
        if (intent?.HasExtra("song") == true) _song = intent.GetStringExtra("song") ?? "";
        if (intent?.HasExtra("artist") == true) _artist = intent.GetStringExtra("artist") ?? "";
        if (intent?.HasExtra("type") == true) _type = intent.GetStringExtra("type") ?? "";
        if (intent?.HasExtra("image") == true) _image = intent.GetStringExtra("image") ?? "";
        if (intent?.HasExtra("modeTitle") == true) _modeTitle = intent.GetStringExtra("modeTitle") ?? "Freestyle";
        if (intent?.HasExtra("bpm") == true) _bpm = intent.GetIntExtra("bpm", _bpm);
        if (intent?.HasExtra("muted") == true) _muted = intent.GetBooleanExtra("muted", _muted);

        PostOrUpdateNotification(force: !_inForeground);
        EnsureArtLoadedAsync(_image);
        EnsureMonitorRunning();

        return StartCommandResult.NotSticky;
    }

    public override void OnDestroy()
    {
        StopMonitor();
        CancelNotification();
        RecycleArt();
        base.OnDestroy();
    }

    private void ClearAndStop()
    {
        StopMonitor();
        CancelNotification();
        try
        {
            if (OperatingSystem.IsAndroidVersionAtLeast(24))
                StopForeground(StopForegroundFlags.Remove);
            else
            {
#pragma warning disable CA1422
                StopForeground(true);
#pragma warning restore CA1422
            }
        }
        catch { }
        _inForeground = false;
        StopSelf();
    }

    private void CancelNotification()
    {
        try
        {
            var nm = (NotificationManager?)GetSystemService(NotificationService);
            nm?.Cancel(NotifId);
        }
        catch { }
        _lastRenderedSig = "";
    }

    private void EnsureChannel()
    {
        try
        {
            var nm = (NotificationManager?)GetSystemService(NotificationService);
            if (nm == null) return;
            var ch = new NotificationChannel(ChannelId, "Now Playing", NotificationImportance.Default)
            {
                Description = "Live now-playing song on your watch face while OpenMix is open on your phone",
                LockscreenVisibility = NotificationVisibility.Public
            };
            ch.SetSound(null, null);
            ch.EnableVibration(false);
            ch.SetShowBadge(false);
            nm.CreateNotificationChannel(ch);
        }
        catch { }
    }

    private void EnsureMonitorRunning()
    {
        if (_cts != null && !_cts.IsCancellationRequested) return;
        _cts = new CancellationTokenSource();
        var ct = _cts.Token;

        _ = Task.Run(async () =>
        {
            int failures = 0;
            while (!ct.IsCancellationRequested)
            {
                try { await Task.Delay(MainActivityVisible ? 2000 : 2400, ct); }
                catch { break; }

                if (string.IsNullOrWhiteSpace(_host))
                {
                    ClearAndStop();
                    break;
                }

                // When MainActivity is visible it handles fast polling, but we still verify liveness
                // independently if MainActivity is paused (user is on the watch clock screen).
                if (MainActivityVisible)
                {
                    failures = 0;
                    continue;
                }

                try
                {
                    var body = await Http.GetStringAsync($"http://{_host}/api/wear/status", ct);
                    failures = 0;
                    ParseAndUpdateFromStatus(body);
                }
                catch (System.OperationCanceledException)
                {
                    break;
                }
                catch (Exception ex)
                {
                    bool refused = IsConnectionRefused(ex);
                    failures += refused ? 2 : 1; // Phone app explicitly closed -> clear immediately on next check!
                    if (failures >= 3)
                    {
                        Log.Info(Tag, "Phone OpenMix disconnected — clearing live clock notification.");
                        ClearAndStop();
                        break;
                    }
                }
            }
        }, ct);
    }

    private void StopMonitor()
    {
        try { _cts?.Cancel(); } catch { }
        try { _cts?.Dispose(); } catch { }
        _cts = null;
    }

    private static bool IsConnectionRefused(Exception ex)
    {
        for (var cur = ex; cur != null; cur = cur.InnerException)
            if (cur is SocketException se && se.SocketErrorCode == SocketError.ConnectionRefused)
                return true;
        return false;
    }

    private async Task SendQuickActionAsync(string jsonBody)
    {
        try
        {
            using var content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
            using var resp = await Http.PostAsync($"http://{_host}/api/wear/action", content);
            var body = await resp.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(body);
            if (doc.RootElement.TryGetProperty("status", out var st))
                ParseAndUpdateFromStatus(st.GetRawText());
        }
        catch { }
    }

    private void ParseAndUpdateFromStatus(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;

            if (root.TryGetProperty("modeTitle", out var mt))
                _modeTitle = mt.GetString() ?? "Freestyle";

            if (root.TryGetProperty("mix", out var mx))
            {
                if (mx.TryGetProperty("tempo", out var tEl) && tEl.ValueKind == JsonValueKind.Number)
                    _bpm = tEl.GetInt32();
                if (mx.TryGetProperty("muted", out var mEl))
                    _muted = mEl.GetBoolean();
            }

            if (root.TryGetProperty("lastCard", out var lc) && lc.ValueKind == JsonValueKind.Object)
            {
                _song = lc.TryGetProperty("name", out var nEl) ? (nEl.GetString() ?? "") : "";
                _artist = lc.TryGetProperty("artist", out var aEl) ? (aEl.GetString() ?? "") : "";
                _type = lc.TryGetProperty("type", out var tyEl) ? (tyEl.GetString() ?? "") : "";
                _image = lc.TryGetProperty("image", out var iEl) ? (iEl.GetString() ?? "") : "";
            }

            PostOrUpdateNotification(force: false);
            EnsureArtLoadedAsync(_image);
        }
        catch { }
    }

    private void EnsureArtLoadedAsync(string imageName)
    {
        if (string.IsNullOrWhiteSpace(imageName) || string.IsNullOrWhiteSpace(_host)) return;
        if (string.Equals(_artImageKey, imageName, StringComparison.OrdinalIgnoreCase) && _artBitmap != null && !_artBitmap.IsRecycled)
            return;

        _artImageKey = imageName;
        var host = _host;
        var url = $"http://{host}/art/{Uri.EscapeDataString(imageName)}?q=hd";

        _ = Task.Run(async () =>
        {
            try
            {
                var bytes = await ArtHttp.GetByteArrayAsync(url);
                var bounds = new BitmapFactory.Options { InJustDecodeBounds = true };
                BitmapFactory.DecodeByteArray(bytes, 0, bytes.Length, bounds);
                int maxDim = Math.Max(bounds.OutWidth, bounds.OutHeight);
                int sample = 1;
                while (maxDim / (sample * 2) >= 256) sample *= 2;
                var raw = BitmapFactory.DecodeByteArray(bytes, 0, bytes.Length, new BitmapFactory.Options
                {
                    InPreferredConfig = Bitmap.Config.Argb8888,
                    InSampleSize = sample
                });
                if (raw == null) return;

                var circular = MakeCircularThumb(raw, 256);
                raw.Recycle();

                if (string.Equals(_image, imageName, StringComparison.OrdinalIgnoreCase))
                {
                    RecycleArt();
                    _artBitmap = circular;
                    PostOrUpdateNotification(force: true);
                }
                else
                {
                    circular.Recycle();
                }
            }
            catch { }
        });
    }

    private static Bitmap MakeCircularThumb(Bitmap src, int size)
    {
        var outBmp = Bitmap.CreateBitmap(size, size, Bitmap.Config.Argb8888!);
        using var canvas = new Canvas(outBmp);
        using var paint = new Paint(PaintFlags.AntiAlias | PaintFlags.FilterBitmap);
        using var path = new Android.Graphics.Path();
        path.AddCircle(size * 0.5f, size * 0.5f, size * 0.5f, Android.Graphics.Path.Direction.Cw!);
        canvas.ClipPath(path);
        canvas.DrawBitmap(src, null, new RectF(0, 0, size, size), paint);
        return outBmp;
    }

    private void RecycleArt()
    {
        try
        {
            if (_artBitmap != null && !_artBitmap.IsRecycled) _artBitmap.Recycle();
        }
        catch { }
        _artBitmap = null;
    }

    private void PostOrUpdateNotification(bool force)
    {
        string sig = $"{_song}|{_artist}|{_type}|{_bpm}|{_muted}|{_artImageKey}|{_artBitmap != null}";
        if (!force && sig == _lastRenderedSig) return;
        _lastRenderedSig = sig;

        try
        {
            bool hasSong = !string.IsNullOrWhiteSpace(_song);
            string title = hasSong ? _song : "OpenMix Live";
            string text = hasSong
                ? (string.IsNullOrWhiteSpace(_artist) ? $"{_bpm} BPM" : $"{_artist} · {_bpm} BPM")
                : $"{_modeTitle} · {_bpm} BPM";
            string chipText = hasSong ? TruncateChip(_song) : "OpenMix";

            var openIntent = new Intent(this, typeof(MainActivity));
            openIntent.SetFlags(ActivityFlags.SingleTop | ActivityFlags.ClearTop);
            var openPi = PendingIntent.GetActivity(
                this, 0, openIntent,
                PendingIntentFlags.UpdateCurrent | PendingIntentFlags.Immutable);

            var dmIntent = new Intent(this, typeof(WearLiveNotifService));
            dmIntent.SetAction(ActionDropMix);
            var dmPi = PendingIntent.GetService(
                this, 1, dmIntent,
                PendingIntentFlags.UpdateCurrent | PendingIntentFlags.Immutable);

            var muteIntent = new Intent(this, typeof(WearLiveNotifService));
            muteIntent.SetAction(ActionToggleMute);
            var mutePi = PendingIntent.GetService(
                this, 2, muteIntent,
                PendingIntentFlags.UpdateCurrent | PendingIntentFlags.Immutable);

            var b = new Notification.Builder(this, ChannelId)
                .SetSmallIcon(Resource.Drawable.ic_openmix_notif)
                .SetContentTitle(title)
                .SetContentText(text)
                .SetSubText(_muted ? "MUTED" : _modeTitle)
                .SetOngoing(true)
                .SetOnlyAlertOnce(true)
                .SetCategory(Notification.CategoryTransport)
                .SetVisibility(NotificationVisibility.Public)
                .SetColor(StemColors.ForType(_type).ToArgb())
                .SetContentIntent(openPi);

            if (_artBitmap != null && !_artBitmap.IsRecycled)
                b.SetLargeIcon(_artBitmap);

            b.AddAction(new Notification.Action.Builder(
                global::Android.Graphics.Drawables.Icon.CreateWithResource(this, Resource.Drawable.ic_openmix_notif),
                "DropMix", dmPi).Build());
            b.AddAction(new Notification.Action.Builder(
                global::Android.Graphics.Drawables.Icon.CreateWithResource(this, Resource.Drawable.ic_openmix_notif),
                _muted ? "Unmute" : "Mute", mutePi).Build());

            // Android 16 / 17 (Wear OS 6) Promoted Live Update chip on the watch clock screen
            TryApplyLiveUpdateChip(b, chipText);

            var notif = b.Build();

            if (!_inForeground)
            {
                if (OperatingSystem.IsAndroidVersionAtLeast(34))
                    StartForeground(NotifId, notif, ForegroundService.TypeDataSync);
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
        catch (Exception ex)
        {
            Log.Warn(Tag, "Live notif update failed: " + ex.Message);
        }
    }

    private static string TruncateChip(string raw)
    {
        var s = raw.Trim();
        return s.Length <= 14 ? s : s[..13].TrimEnd() + "…";
    }

    private static void TryApplyLiveUpdateChip(Notification.Builder builder, string shortText)
    {
        try
        {
            var cls = builder.Class;
            var mPromoted = cls.GetMethod("setRequestPromotedOngoing", Java.Lang.Boolean.Type!);
            mPromoted?.Invoke(builder, new Java.Lang.Object[] { Java.Lang.Boolean.True! });
        }
        catch { }

        try
        {
            var cls = builder.Class;
            var mShort = cls.GetMethod("setShortCriticalText", Java.Lang.Class.FromType(typeof(Java.Lang.String))!);
            mShort?.Invoke(builder, new Java.Lang.Object[] { new Java.Lang.String(shortText) });
        }
        catch { }
    }
}
