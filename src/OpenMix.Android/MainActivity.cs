#pragma warning disable CA1422
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Channels;
using System.Threading.Tasks;
using Android.App;
using Android.Content;
using Android.Content.PM;
using Android.Content.Res;
using Android.Graphics;
using Android.Hardware;
using Android.Media;
using Android.OS;
using Android.Provider;
using Android.Util;
using Android.Views;
using Android.Webkit;
using Java.Interop;
using OpenMix.Audio;
using OpenMix.Board;
using OpenMix.Cards;
using OpenMix.Game;
using IOPath = System.IO.Path;

namespace OpenMix.Android;

[Activity(
    Name = "com.DogeManTen.OpenMixAndroid.MainActivity",
    Label = "OpenMix",
    MainLauncher = false,
    Exported = true,
    ScreenOrientation = ScreenOrientation.SensorLandscape,
    ResizeableActivity = true,
    ConfigurationChanges = ConfigChanges.Orientation | ConfigChanges.ScreenSize | ConfigChanges.SmallestScreenSize | ConfigChanges.ScreenLayout | ConfigChanges.KeyboardHidden | ConfigChanges.Density | ConfigChanges.UiMode,
    Theme = "@android:style/Theme.NoTitleBar.Fullscreen")]
[IntentFilter(
    new[] { Intent.ActionView },
    Categories = new[] { Intent.CategoryDefault, Intent.CategoryBrowsable },
    DataScheme = "discord-1585841639275102230",
    DataHost = "authorize")]
[IntentFilter(
    new[] { Intent.ActionView },
    Categories = new[] { Intent.CategoryDefault, Intent.CategoryBrowsable },
    DataScheme = "openmix",
    DataHost = "discord-callback")]
public class MainActivity : Activity, ISensorEventListener
{
    private const string Tag = "OpenMixAudio";
    private const string WebTag = "OpenMixWebJS";
    private const string HingeTag = "OpenMixHinge";
    private const int BtPermRequest = 1001;
    private const int StoragePermRequest = 1002;
    private const int FileChooserRequest = 1003;
    private const string ContentMarker = ".content_v1";
    private bool _booted;
    private bool _extracting;
    private volatile bool _hapticsEnabled = true;
    private volatile bool _batteryNotifEnabled = true;
    private const int BoardNotifId = 4401;
    private const string BoardNotifChannelId = "openmix_board_live";
    private IValueCallback? _fileChooserCallback;

    private string _root = "/sdcard/OpenMix";
    private CardDatabase? _db;
    private DeckCatalog? _decks;
    private Table? _table;
    private MixEngine? _mix;
    private MixDirector? _director;
    private VuMeters? _vu;
    private CardCollection? _collection;
    private MixStore? _mixes;
    private BadgeStore? _badges;
    private ClaimState? _claim;
    private WalkthroughRunner? _walkthrough;
    private CardRemapStore? _remaps;
    private AndroidLocalServer? _server;

    private AndroidDropMixBoard? _board;
    private readonly BoardStatus _boardStatus = new() { Enabled = true, State = "searching" };
    private AndroidDropMixBoard? _board2;
    private readonly BoardStatus _board2Status = new() { Enabled = false, State = "off" };
    private CancellationTokenSource? _lights2Cts;
    private readonly BoardBattery _batteryMon = new();
    private readonly List<(int Slot, Card Card)> _boardOn = new();
    private readonly List<(int Slot, ushort Cti, ulong? Uid, Card Card)> _physPlaced = new();
    private readonly Dictionary<ushort, Card> _unknownCards = new();
    private readonly DateTime?[] _unknownAt = new DateTime?[5];
    private IReadOnlyList<Cti>[]? _boardStacks;
    private bool _pausedByBoard;

    private Dictionary<string, string> _voNames = new();
    private CancellationTokenSource? _appCts;
    private CancellationTokenSource? _lightsCts;
    private readonly object _audioLock = new();
    private AudioTrack? _audioTrack;
    private AudioFocusRequestClass? _audioFocusRequest;
    private AudioFocusListener? _audioFocusListener;
    private volatile bool _audioPaused;
    private volatile bool _isInForeground;
    private volatile bool _pausedByAudioFocus;
    private volatile bool _pendingOpenUpdates;

    private sealed class AudioFocusListener : Java.Lang.Object, AudioManager.IOnAudioFocusChangeListener
    {
        private readonly MainActivity _act;
        public AudioFocusListener(MainActivity act) => _act = act;
        public void OnAudioFocusChange(AudioFocus focusChange) => _act.HandleAudioFocusChange(focusChange);
    }

    private void HandleAudioFocusChange(AudioFocus focusChange)
    {
        if (_server?.AutoDjEnabled != true) return;
        if (focusChange == AudioFocus.Loss || focusChange == AudioFocus.LossTransient)
        {
            if (_table != null && !_table.Paused)
            {
                _pausedByAudioFocus = focusChange == AudioFocus.LossTransient;
                _table.Paused = true;
                PauseAudioImmediate();
                _server?.RefreshAutoDjNotification();
            }
        }
        else if (focusChange == AudioFocus.Gain && _pausedByAudioFocus)
        {
            _pausedByAudioFocus = false;
            if (_table != null) _table.Paused = false;
            ResumeAudio();
            _server?.RefreshAutoDjNotification();
        }
    }

    internal bool IsInForeground => _isInForeground;

    internal void StopAudioForSwipeAway()
    {
        StopAndReleaseAudioImmediate();
        CancelBoardBatteryNotification();
    }

    internal void SetExternalAudioPaused(bool pause)
    {
        if (pause)
        {
            PauseAudioImmediate();
        }
        else
        {
            RequestExclusiveAudioFocus();
            ResumeAudio();
        }
    }

    private void RequestExclusiveAudioFocus()
    {
        try
        {
            var am = (AudioManager?)GetSystemService(AudioService);
            if (am == null) return;
            if (OperatingSystem.IsAndroidVersionAtLeast(26))
            {
                if (_audioFocusRequest == null)
                {
                    var attrs = new AudioAttributes.Builder()
                        .SetUsage(AudioUsageKind.Media)!
                        .SetContentType(AudioContentType.Music)!
                        .Build()!;
                    _audioFocusListener ??= new AudioFocusListener(this);
                    _audioFocusRequest = new AudioFocusRequestClass.Builder(AudioFocus.Gain)
                        .SetAudioAttributes(attrs)!
                        .SetAcceptsDelayedFocusGain(false)!
                        .SetWillPauseWhenDucked(false)!
                        .SetOnAudioFocusChangeListener(_audioFocusListener)!
                        .Build();
                }
                if (_audioFocusRequest != null)
                    am.RequestAudioFocus(_audioFocusRequest);
            }
            else
            {
#pragma warning disable CA1422
                am.RequestAudioFocus(_audioFocusListener, global::Android.Media.Stream.Music, AudioFocus.Gain);
#pragma warning restore CA1422
            }
        }
        catch (Exception ex) { Log.Warn(Tag, $"Audio focus request skipped: {ex.Message}"); }
    }

    private void AbandonExclusiveAudioFocus()
    {
        try
        {
            var am = (AudioManager?)GetSystemService(AudioService);
            if (am == null) return;
            if (OperatingSystem.IsAndroidVersionAtLeast(26))
            {
                if (_audioFocusRequest != null)
                    am.AbandonAudioFocusRequest(_audioFocusRequest);
            }
            else
            {
#pragma warning disable CA1422
                am.AbandonAudioFocus(_audioFocusListener);
#pragma warning restore CA1422
            }
        }
        catch { }
    }
    private WebView? _webView;
    private SensorManager? _sensorManager;
    private Sensor? _hingeSensor;
    private float _hingeAngle = 180f;
    private bool _isHalfFolded;

    private void ShowStartupError(string step, Exception ex)
    {
        Log.Error("OpenMix", $"[{step}] {ex}");
        var tv = new global::Android.Widget.TextView(this)
        {
            Text = $"OpenMix startup error in {step}:\n\n{ex.GetType().Name}: {ex.Message}\n\n{ex.StackTrace}",
            TextSize = 14f,
        };
        tv.SetPadding(32, 32, 32, 32);
        tv.SetTextColor(Color.White);
        tv.SetBackgroundColor(Color.Black);
        SetContentView(tv);
    }

    private bool _pendingStartAutoDj;
    private bool _isTentMode;
    private readonly AndroidGamepadService _gamepad = new();
    private TvPresentationDisplay? _tvPresentation;
    private bool _hasSPen;
    private long _lastSPenClickMs;
    private CancellationTokenSource? _sPenClickCts;

    private bool DetectHasSPen()
    {
        try
        {
            if (PackageManager?.HasSystemFeature("com.sec.feature.spen_usp") == true) return true;
            string mfr = (Build.Manufacturer ?? "").ToLowerInvariant();
            string model = (Build.Model ?? "").ToLowerInvariant();
            if (mfr.Contains("samsung") && (model.Contains("note") || model.Contains("sm-n9") || model.Contains("sm-s908") || model.Contains("sm-s918") || model.Contains("sm-s928") || model.Contains("sm-s938")))
                return true;
        }
        catch { }
        return false;
    }

    private Display? FindExternalPresentationDisplay()
    {
        try
        {
            var dm = (global::Android.Hardware.Display.DisplayManager?)GetSystemService(DisplayService);
            var list = dm?.GetDisplays(global::Android.Hardware.Display.DisplayManager.DisplayCategoryPresentation);
            if (list != null && list.Length > 0) return list[0];
        }
        catch { }
        return null;
    }

    private (bool Connected, bool Active, string Name) GetHdmiDisplayInfo()
    {
        var ext = FindExternalPresentationDisplay();
        bool active = _tvPresentation != null && _tvPresentation.IsShowing;
        return (ext != null, active, ext?.Name ?? "");
    }

    private (bool Connected, bool Active, string Name) ToggleHdmiPresentation(bool? wantOn)
    {
        var ext = FindExternalPresentationDisplay();
        bool currentlyOn = _tvPresentation != null && _tvPresentation.IsShowing;
        bool nextOn = wantOn ?? !currentlyOn;
        RunOnUiThread(() =>
        {
            try
            {
                if (!nextOn || ext == null)
                {
                    _tvPresentation?.Dismiss();
                    _tvPresentation = null;
                }
                else
                {
                    _tvPresentation?.Dismiss();
                    var url = $"http://127.0.0.1:{AndroidLocalServer.Port}/table.html?tvstage=1";
                    _tvPresentation = new TvPresentationDisplay(this, ext, url);
                    _tvPresentation.Show();
                }
            }
            catch (Exception ex) { Log.Warn(Tag, $"HDMI presentation error: {ex.Message}"); }
        });
        return (ext != null, nextOn && ext != null, ext?.Name ?? "");
    }

    private void NotifySPenToast(string msg)
    {
        if (string.IsNullOrEmpty(msg)) return;
        RunOnUiThread(() =>
        {
            try { _webView?.EvaluateJavascript($"window.OMToast && window.OMToast('{msg.Replace("'", "")}');", null); } catch { }
        });
    }

    public override bool DispatchKeyEvent(KeyEvent? e)
    {
        if (_gamepad.HandleKeyEvent(e)) return true;

        // Samsung S-Pen Air Actions (strictly exclusive to S-Pen phones — never runs on Pixel Fold!)
        if (_hasSPen && _server != null && _server.SPenAirActionsEnabled && e != null)
        {
            bool fromPen = (e.Device?.Sources.HasFlag(InputSourceType.Stylus) == true)
                || (e.Device?.Sources.HasFlag(InputSourceType.BluetoothStylus) == true)
                || (e.Device?.Name ?? "").Contains("pen", StringComparison.OrdinalIgnoreCase);
            bool isPenTrigger = fromPen && (e.KeyCode is Keycode.Button1 or Keycode.StylusButtonPrimary or Keycode.StylusButtonSecondary or Keycode.MediaPlayPause or Keycode.Camera or Keycode.Enter or Keycode.Space);
            if (isPenTrigger)
            {
                if (e.Action == KeyEventActions.Down && e.RepeatCount == 0)
                {
                    long now = System.Environment.TickCount64;
                    if (now - _lastSPenClickMs < 380)
                    {
                        _sPenClickCts?.Cancel();
                        _lastSPenClickMs = 0;
                        NotifySPenToast(_server.ExecuteSPenAction("double"));
                    }
                    else
                    {
                        _lastSPenClickMs = now;
                        _sPenClickCts?.Cancel();
                        var cts = new CancellationTokenSource();
                        _sPenClickCts = cts;
                        _ = Task.Delay(390, cts.Token).ContinueWith(t =>
                        {
                            if (!t.IsCanceled && _server != null)
                                NotifySPenToast(_server.ExecuteSPenAction("click"));
                        });
                    }
                }
                return true;
            }
            if (fromPen && e.Action == KeyEventActions.Down && e.KeyCode == Keycode.DpadUp) { NotifySPenToast(_server.ExecuteSPenAction("vol_up")); return true; }
            if (fromPen && e.Action == KeyEventActions.Down && e.KeyCode == Keycode.DpadDown) { NotifySPenToast(_server.ExecuteSPenAction("vol_down")); return true; }
            if (fromPen && e.Action == KeyEventActions.Down && e.KeyCode == Keycode.DpadLeft) { NotifySPenToast(_server.ExecuteSPenAction("mute")); return true; }
            if (fromPen && e.Action == KeyEventActions.Down && e.KeyCode == Keycode.DpadRight) { NotifySPenToast(_server.ExecuteSPenAction("double")); return true; }
        }
        return base.DispatchKeyEvent(e);
    }

    public override bool DispatchGenericMotionEvent(MotionEvent? ev)
    {
        if (_gamepad.HandleMotionEvent(ev)) return true;
        return base.DispatchGenericMotionEvent(ev);
    }

    private void HandleIncomingIntent(Intent? intent)
    {
        if (intent == null) return;
        if (intent.GetBooleanExtra("open_updates", false))
        {
            _pendingOpenUpdates = true;
            try
            {
                _webView?.PostDelayed(() =>
                {
                    if (!_pendingOpenUpdates) return;
                    _pendingOpenUpdates = false;
                    try { _webView?.EvaluateJavascript("window.OMOpenUpdates && window.OMOpenUpdates();", null); } catch { }
                }, 250);
            }
            catch { }
        }
        if (intent.GetBooleanExtra("start_autodj", false))
        {
            _pendingStartAutoDj = true;
            if (_server != null)
            {
                _pendingStartAutoDj = false;
                _server.StartAutoDjExternal();
            }
        }
        // Handle Discord OAuth2 deep-link callback (discord-<appId>://authorize/callback or openmix://discord-callback)
        var data = intent.Data;
        if (data != null)
        {
            string scheme = (data.Scheme ?? "").ToLowerInvariant();
            if (scheme.StartsWith("discord-", StringComparison.Ordinal) || scheme == "openmix")
            {
                string? code = data.GetQueryParameter("code");
                string? state = data.GetQueryParameter("state");
                if (!string.IsNullOrWhiteSpace(code))
                {
                    _ = Task.Run(async () =>
                    {
                        for (int i = 0; i < 30 && _server == null; i++) await Task.Delay(150);
                        _server?.CompleteDiscordDeepLink(code, state);
                    });
                }
            }
        }
    }

    protected override void OnCreate(Bundle? savedInstanceState)
    {
        base.OnCreate(savedInstanceState);
        DiscordSocialAndroidRpc.SetActivity(this);
        Window?.AddFlags(WindowManagerFlags.KeepScreenOn);
        ApplyImmersiveUi();

        _root = "/sdcard/OpenMix";
        HandleIncomingIntent(Intent);
        TryBootApp();
    }

    protected override void OnNewIntent(Intent? intent)
    {
        base.OnNewIntent(intent);
        if (intent != null) Intent = intent;
        HandleIncomingIntent(intent);
    }

    private bool HasStorageAccess()
    {
        if (Build.VERSION.SdkInt >= BuildVersionCodes.R)
            return global::Android.OS.Environment.IsExternalStorageManager;
        if (Build.VERSION.SdkInt >= BuildVersionCodes.M)
            return CheckSelfPermission(global::Android.Manifest.Permission.ReadExternalStorage) == Permission.Granted
                && CheckSelfPermission(global::Android.Manifest.Permission.WriteExternalStorage) == Permission.Granted;
        return true;
    }

    private void RequestStorageAccess()
    {
        if (Build.VERSION.SdkInt >= BuildVersionCodes.R)
        {
            try
            {
                var intent = new Intent(Settings.ActionManageAppAllFilesAccessPermission,
                    global::Android.Net.Uri.Parse("package:" + PackageName));
                StartActivity(intent);
            }
            catch
            {
                StartActivity(new Intent(Settings.ActionManageAllFilesAccessPermission));
            }
        }
        else if (Build.VERSION.SdkInt >= BuildVersionCodes.M)
        {
            RequestPermissions(new[]
            {
                global::Android.Manifest.Permission.ReadExternalStorage,
                global::Android.Manifest.Permission.WriteExternalStorage
            }, StoragePermRequest);
        }
    }

    private void ShowSetupScreen(string title, string message, string buttonText, Action onClick)
    {
        var box = new global::Android.Widget.LinearLayout(this)
        {
            Orientation = global::Android.Widget.Orientation.Vertical,
        };
        box.SetGravity(GravityFlags.Center);
        box.SetBackgroundColor(Color.ParseColor("#0A0A0E"));
        box.SetPadding(64, 64, 64, 64);

        var h = new global::Android.Widget.TextView(this)
        {
            Text = title,
            TextSize = 24f,
            Gravity = GravityFlags.Center,
        };
        h.SetTextColor(Color.White);
        h.SetTypeface(null, TypefaceStyle.Bold);
        h.SetPadding(0, 0, 0, 24);
        box.AddView(h);

        var msg = new global::Android.Widget.TextView(this)
        {
            Text = message,
            TextSize = 15f,
            Gravity = GravityFlags.Center,
        };
        msg.SetTextColor(Color.ParseColor("#CCCCCC"));
        msg.SetPadding(0, 0, 0, 40);
        box.AddView(msg);

        var btn = new global::Android.Widget.Button(this)
        {
            Text = buttonText,
            TextSize = 15f,
        };
        btn.SetTextColor(Color.Black);
        btn.SetBackgroundColor(Color.White);
        btn.SetPadding(48, 24, 48, 24);
        btn.Click += (_, _) => onClick();
        box.AddView(btn);

        SetContentView(box);
    }

    private void TryBootApp()
    {
        if (_booted || _extracting) return;

        // 1. If the user already has /sdcard/OpenMix and storage permission, keep using it (preserves existing mixes/collection).
        const string legacyRoot = "/sdcard/OpenMix";
        if (HasStorageAccess() && File.Exists(IOPath.Combine(legacyRoot, "data", "cards.csv")))
        {
            _root = legacyRoot;
            BootNow();
            return;
        }

        // 2. Default for any Android phone: app-private external storage (zero storage permissions needed on Android 5-15).
        var appBase = GetExternalFilesDir(null)?.AbsolutePath ?? FilesDir?.AbsolutePath ?? legacyRoot;
        _root = IOPath.Combine(appBase, "OpenMix");

        if (File.Exists(IOPath.Combine(_root, ContentMarker)) && File.Exists(IOPath.Combine(_root, "data", "cards.csv")))
        {
            // Upgrade existing installs automatically if bundled HD card art hasn't been unpacked yet
            var hdDir = IOPath.Combine(_root, "cardassets", "card_hd");
            int hdCount = Directory.Exists(hdDir) ? Directory.GetFiles(hdDir, "*.jpg").Length : 0;
            if (hdCount < 400 && HasBundledContent())
            {
                ExtractHdUpgradeAndBoot();
                return;
            }
            BootNow();
            return;
        }

        // 3. First launch: unpack bundled Assets/openmix_content.zip sequentially with minimal RAM.
        if (HasBundledContent())
        {
            ExtractBundledContentAndBoot();
            return;
        }

        // 4. Fallback if built without bundled zip: request storage access for /sdcard/OpenMix.
        _root = legacyRoot;
        if (!HasStorageAccess())
        {
            ShowSetupScreen(
                "OPENMIX NEEDS STORAGE ACCESS",
                "Allow 'All files access' so OpenMix can read your DropMix cards, art, and audio from /sdcard/OpenMix.",
                "GRANT STORAGE ACCESS",
                RequestStorageAccess);
            return;
        }

        ShowSetupScreen(
            "OPENMIX CONTENT FOLDER NOT FOUND",
            $"Could not find {_root}/data/cards.csv.\n\nCopy your OpenMix folder to internal storage (/sdcard/OpenMix), then tap RETRY.",
            "RETRY",
            TryBootApp);
    }

    private bool HasBundledContent()
    {
        try
        {
            using var s = Assets!.Open("openmix_content.zip");
            return true;
        }
        catch { return false; }
    }

    private void ExtractBundledContentAndBoot()
    {
        _extracting = true;

        var box = new global::Android.Widget.LinearLayout(this)
        {
            Orientation = global::Android.Widget.Orientation.Vertical,
        };
        box.SetGravity(GravityFlags.Center);
        box.SetBackgroundColor(Color.ParseColor("#0A0A0E"));
        box.SetPadding(72, 64, 72, 64);

        var title = new global::Android.Widget.TextView(this)
        {
            Text = "SETTING UP OPENMIX",
            TextSize = 26f,
            Gravity = GravityFlags.Center,
        };
        title.SetTextColor(Color.White);
        title.SetTypeface(null, TypefaceStyle.Bold);
        title.SetPadding(0, 0, 0, 16);
        box.AddView(title);

        var sub = new global::Android.Widget.TextView(this)
        {
            Text = "Unpacking cards, art, and audio (one-time setup)...",
            TextSize = 14f,
            Gravity = GravityFlags.Center,
        };
        sub.SetTextColor(Color.ParseColor("#BBBBCC"));
        sub.SetPadding(0, 0, 0, 32);
        box.AddView(sub);

        var bar = new global::Android.Widget.ProgressBar(this, null, global::Android.Resource.Attribute.ProgressBarStyleHorizontal)
        {
            Max = 1000,
            Progress = 0,
            Indeterminate = false,
        };
        var barLp = new global::Android.Widget.LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MatchParent,
            ViewGroup.LayoutParams.WrapContent);
        barLp.SetMargins(0, 0, 0, 16);
        bar.LayoutParameters = barLp;
        box.AddView(bar);

        var status = new global::Android.Widget.TextView(this)
        {
            Text = "Preparing...",
            TextSize = 13f,
            Gravity = GravityFlags.Center,
        };
        status.SetTextColor(Color.ParseColor("#888899"));
        box.AddView(status);

        SetContentView(box);

        var targetRoot = _root;
        _ = Task.Run(() =>
        {
            try
            {
                Directory.CreateDirectory(targetRoot);
                long totalZipBytes = 0;
                try { using var afd = Assets!.OpenFd("openmix_content.zip"); totalZipBytes = afd.Length; } catch { }

                using var rawStream = Assets!.Open("openmix_content.zip");
                using var zis = new Java.Util.Zip.ZipInputStream(rawStream);
                var buf = new byte[65536];
                var createdDirs = new HashSet<string>(StringComparer.Ordinal);
                int count = 0;
                long writtenBytes = 0;
                var lastUi = DateTime.UtcNow;

                Java.Util.Zip.ZipEntry? entry;
                while ((entry = zis.NextEntry) != null)
                {
                    var name = (entry.Name ?? "").Replace('\\', '/').TrimStart('/');
                    if (string.IsNullOrEmpty(name) || name.Contains("..")) { zis.CloseEntry(); continue; }

                    var destPath = IOPath.Combine(targetRoot, name);
                    if (entry.IsDirectory)
                    {
                        if (createdDirs.Add(destPath)) Directory.CreateDirectory(destPath);
                    }
                    else
                    {
                        var dir = IOPath.GetDirectoryName(destPath);
                        if (!string.IsNullOrEmpty(dir) && createdDirs.Add(dir)) Directory.CreateDirectory(dir);
                        using var fs = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None, 65536);
                        int n;
                        while ((n = zis.Read(buf, 0, buf.Length)) > 0)
                        {
                            fs.Write(buf, 0, n);
                            writtenBytes += n;
                        }
                    }
                    zis.CloseEntry();
                    count++;

                    if ((count & 63) == 0 || (DateTime.UtcNow - lastUi).TotalMilliseconds > 200)
                    {
                        lastUi = DateTime.UtcNow;
                        int pct1000 = totalZipBytes > 0
                            ? (int)Math.Clamp(writtenBytes * 1000.0 / Math.Max(1.0, totalZipBytes * 1.12), 0, 995)
                            : Math.Min(995, count * 1000 / 14557);
                        int mb = (int)(writtenBytes / (1024 * 1024));
                        int curCount = count;
                        RunOnUiThread(() =>
                        {
                            bar.Progress = pct1000;
                            status.Text = $"{pct1000 / 10}%  ·  {curCount:N0} files  ·  {mb} MB unpacked";
                        });
                    }
                }

                File.WriteAllText(IOPath.Combine(targetRoot, ContentMarker), DateTime.UtcNow.ToString("O"));
                Log.Info("OpenMix", $"Extracted bundled content to {targetRoot}: {count} files ({writtenBytes / (1024 * 1024)} MB)");
                RunOnUiThread(() =>
                {
                    _extracting = false;
                    bar.Progress = 1000;
                    status.Text = "100%  ·  Launching DropMix...";
                    BootNow();
                });
            }
            catch (Exception ex)
            {
                Log.Error("OpenMix", $"Content extraction failed: {ex}");
                RunOnUiThread(() =>
                {
                    _extracting = false;
                    ShowStartupError("ExtractContent", ex);
                });
            }
        });
    }

    private void ExtractHdUpgradeAndBoot()
    {
        _extracting = true;
        var box = new global::Android.Widget.LinearLayout(this) { Orientation = global::Android.Widget.Orientation.Vertical };
        box.SetGravity(GravityFlags.Center);
        box.SetBackgroundColor(Color.ParseColor("#0A0A0E"));
        box.SetPadding(72, 64, 72, 64);

        var title = new global::Android.Widget.TextView(this) { Text = "UPGRADING TO HD CARD ART", TextSize = 24f, Gravity = GravityFlags.Center };
        title.SetTextColor(Color.White);
        title.SetTypeface(null, TypefaceStyle.Bold);
        title.SetPadding(0, 0, 0, 14);
        box.AddView(title);

        var sub = new global::Android.Widget.TextView(this) { Text = "Unpacking 440 HD card artworks (one-time upgrade)...", TextSize = 14f, Gravity = GravityFlags.Center };
        sub.SetTextColor(Color.ParseColor("#BBBBCC"));
        sub.SetPadding(0, 0, 0, 28);
        box.AddView(sub);

        var bar = new global::Android.Widget.ProgressBar(this, null, global::Android.Resource.Attribute.ProgressBarStyleHorizontal) { Max = 475, Progress = 0 };
        var barLp = new global::Android.Widget.LinearLayout.LayoutParams(ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.WrapContent);
        barLp.SetMargins(0, 0, 0, 14);
        bar.LayoutParameters = barLp;
        box.AddView(bar);

        var status = new global::Android.Widget.TextView(this) { Text = "Preparing HD art...", TextSize = 13f, Gravity = GravityFlags.Center };
        status.SetTextColor(Color.ParseColor("#888899"));
        box.AddView(status);
        SetContentView(box);

        var targetRoot = _root;
        _ = Task.Run(() =>
        {
            try
            {
                using var rawStream = Assets!.Open("openmix_content.zip");
                using var zis = new Java.Util.Zip.ZipInputStream(rawStream);
                var buf = new byte[65536];
                var createdDirs = new HashSet<string>(StringComparer.Ordinal);
                int unpacked = 0;
                var lastUi = DateTime.UtcNow;

                Java.Util.Zip.ZipEntry? entry;
                while ((entry = zis.NextEntry) != null)
                {
                    var name = (entry.Name ?? "").Replace('\\', '/').TrimStart('/');
                    if (!entry.IsDirectory && !name.Contains("..")
                        && (name.StartsWith("cardassets/card_hd/", StringComparison.OrdinalIgnoreCase)
                            || name.StartsWith("assets_raw/hd_icons/", StringComparison.OrdinalIgnoreCase)))
                    {
                        var destPath = IOPath.Combine(targetRoot, name);
                        var dir = IOPath.GetDirectoryName(destPath);
                        if (!string.IsNullOrEmpty(dir) && createdDirs.Add(dir)) Directory.CreateDirectory(dir);
                        using var fs = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None, 65536);
                        int n;
                        while ((n = zis.Read(buf, 0, buf.Length)) > 0) fs.Write(buf, 0, n);
                        unpacked++;
                        if ((unpacked & 7) == 0 || (DateTime.UtcNow - lastUi).TotalMilliseconds > 150)
                        {
                            lastUi = DateTime.UtcNow;
                            int cur = unpacked;
                            RunOnUiThread(() => { bar.Progress = Math.Min(475, cur); status.Text = $"{cur} / 471 HD assets unpacked"; });
                        }
                    }
                    zis.CloseEntry();
                }
                Log.Info("OpenMix", $"HD art upgrade unpacked {unpacked} files into {targetRoot}");
            }
            catch (Exception ex)
            {
                Log.Warn("OpenMix", $"HD art upgrade skipped: {ex.Message}");
            }
            RunOnUiThread(() =>
            {
                _extracting = false;
                BootNow();
            });
        });
    }

    private void BootNow()
    {
        if (_booted) return;
        _booted = true;
        _appCts = new CancellationTokenSource();

        try { InitGame(); }
        catch (Exception ex) { _booted = false; ShowStartupError("InitGame", ex); return; }

        try { InitAudio(); }
        catch (Exception ex) { _booted = false; ShowStartupError("InitAudio", ex); return; }

        try { InitWalkthroughAndBadges(); }
        catch (Exception ex) { _booted = false; ShowStartupError("InitWalkthroughAndBadges", ex); return; }

        try { StartServer(); }
        catch (Exception ex) { _booted = false; ShowStartupError("StartServer", ex); return; }

        try { InitBluetooth(); }
        catch (Exception ex) { _booted = false; ShowStartupError("InitBluetooth", ex); return; }

        try { InitWebView(); }
        catch (Exception ex) { _booted = false; ShowStartupError("InitWebView", ex); return; }

        InitHingeSensor();
        StartBackgroundLoops(_appCts.Token);
    }

    private void InitHingeSensor()
    {
        try
        {
            _sensorManager = (SensorManager?)GetSystemService(SensorService);
            if (_sensorManager != null && Build.VERSION.SdkInt >= BuildVersionCodes.R)
            {
                _hingeSensor = _sensorManager.GetDefaultSensor(SensorType.HingeAngle);
                Log.Info(HingeTag, _hingeSensor != null ? $"Hinge sensor found: {_hingeSensor.Name}" : "No hinge angle sensor");
            }
        }
        catch (Exception ex) { Log.Warn(HingeTag, $"Hinge sensor init error: {ex.Message}"); }
    }

    protected override void OnResume()
    {
        base.OnResume();
        _isInForeground = true;
        RequestExclusiveAudioFocus();
        if (!_booted)
        {
            TryBootApp();
            if (!_booted) return;
        }
        if (_table?.Paused != true) ResumeAudio();
        _server?.RefreshAutoDjNotification();
        if (_sensorManager != null && _hingeSensor != null)
            _sensorManager.RegisterListener(this, _hingeSensor, SensorDelay.Ui);
        EvaluateFoldPosture(forceNotify: true);
    }

    protected override void OnPause()
    {
        _isInForeground = false;
        if (_server?.AutoDjEnabled != true)
        {
            PauseAudioImmediate();
            AbandonExclusiveAudioFocus();
        }
        if (IsFinishing) AutoDjMediaService.StopService(this);
        else _server?.RefreshAutoDjNotification();
        try { _webView?.EvaluateJavascript("window.__stopAllPreviews && window.__stopAllPreviews();", null); } catch { }
        if (_sensorManager != null && _hingeSensor != null)
            _sensorManager.UnregisterListener(this);
        base.OnPause();
    }

    protected override void OnStop()
    {
        _isInForeground = false;
        if (_server?.AutoDjEnabled != true)
        {
            PauseAudioImmediate();
            AbandonExclusiveAudioFocus();
        }
        if (IsFinishing) AutoDjMediaService.StopService(this);
        else _server?.RefreshAutoDjNotification();
        try { _webView?.EvaluateJavascript("window.__stopAllPreviews && window.__stopAllPreviews();", null); } catch { }
        base.OnStop();
    }

    private void PauseAudioImmediate()
    {
        _audioPaused = true;
        lock (_audioLock)
        {
            if (_audioTrack != null)
            {
                try
                {
                    if (_audioTrack.PlayState == PlayState.Playing) _audioTrack.Pause();
                    _audioTrack.Flush();
                }
                catch { }
            }
        }
    }

    private void ResumeAudio()
    {
        _audioPaused = false;
        lock (_audioLock)
        {
            if (_audioTrack != null)
            {
                try
                {
                    if (_audioTrack.State == AudioTrackState.Initialized && _audioTrack.PlayState != PlayState.Playing)
                        _audioTrack.Play();
                }
                catch { }
            }
        }
    }

    private void StopAndReleaseAudioImmediate()
    {
        _audioPaused = true;
        AudioTrack? t;
        lock (_audioLock)
        {
            t = _audioTrack;
            _audioTrack = null;
        }
        if (t != null)
        {
            try { t.Pause(); } catch { }
            try { t.Flush(); } catch { }
            try { t.Stop(); } catch { }
            try { t.Release(); } catch { }
            try { t.Dispose(); } catch { }
        }
    }

    public void OnAccuracyChanged(Sensor? sensor, SensorStatus accuracy) { }

    public void OnSensorChanged(SensorEvent? e)
    {
        if (e?.Sensor?.Type != SensorType.HingeAngle || e.Values == null || e.Values.Count == 0) return;
        _hingeAngle = e.Values[0];
        EvaluateFoldPosture(forceNotify: false);
    }

    private void EvaluateFoldPosture(bool forceNotify)
    {
        bool innerDisplay = (Resources?.Configuration?.SmallestScreenWidthDp ?? 0) >= 580;
        bool nextFlex = innerDisplay && (_isHalfFolded
            ? (_hingeAngle >= 25f && _hingeAngle <= 165f)
            : (_hingeAngle >= 35f && _hingeAngle <= 155f));
        // Outer display propped open in Tent / Stand posture (35°-145° on outer screen)
        bool nextTent = !innerDisplay && _hingeSensor != null && (_isTentMode
            ? (_hingeAngle >= 25f && _hingeAngle <= 155f)
            : (_hingeAngle >= 38f && _hingeAngle <= 142f));
        if (!forceNotify && nextFlex == _isHalfFolded && nextTent == _isTentMode) return;
        if (nextFlex != _isHalfFolded || nextTent != _isTentMode)
        {
            _isHalfFolded = nextFlex;
            _isTentMode = nextTent;
            TriggerHaptic((nextFlex || nextTent) ? "heavy" : "tap");
            Log.Info(HingeTag, $"Posture changed: halfFolded={_isHalfFolded} tent={_isTentMode} angle={_hingeAngle:F1} swDp={Resources?.Configuration?.SmallestScreenWidthDp}");
        }
        PushFlexModeToWeb();
    }

    private void PushFlexModeToWeb()
    {
        bool innerDisplay = (Resources?.Configuration?.SmallestScreenWidthDp ?? 0) >= 580;
        var js = $"if(window.__setFlexMode)window.__setFlexMode({(_isHalfFolded ? "true" : "false")},{(innerDisplay ? "true" : "false")});"
               + $"if(window.__setTentMode)window.__setTentMode({(_isTentMode ? "true" : "false")});";
        RunOnUiThread(() =>
        {
            try { _webView?.EvaluateJavascript(js, null); } catch { }
        });
    }

    internal (bool Ok, string Message) ShareMediaBytes(string fileName, byte[] data, string mimeType, string? caption)
    {
        try
        {
            var uri = OpenMixMediaProvider.WriteAndGetUri(this, fileName, data);
            var send = new Intent(Intent.ActionSend);
            send.SetType(string.IsNullOrWhiteSpace(mimeType) ? "image/png" : mimeType);
            send.PutExtra(Intent.ExtraStream, uri);
            if (!string.IsNullOrWhiteSpace(caption))
                send.PutExtra(Intent.ExtraText, caption);
            send.AddFlags(ActivityFlags.GrantReadUriPermission);
            var chooser = Intent.CreateChooser(send, "Share OpenMix");
            chooser?.AddFlags(ActivityFlags.NewTask);
            RunOnUiThread(() => { try { StartActivity(chooser); } catch { } });
            return (true, "Opened Share Sheet");
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"ShareMediaBytes failed: {ex.Message}");
            return (false, ex.Message);
        }
    }

    internal (bool Ok, string Message) ApplyPhoneWallpaper(byte[] pngBytes, string target)
    {
        try
        {
            using var bmp = BitmapFactory.DecodeByteArray(pngBytes, 0, pngBytes.Length);
            if (bmp == null) return (false, "Could not decode image");
            var wm = WallpaperManager.GetInstance(this);
            if (wm == null) return (false, "WallpaperManager unavailable");
            string mode = (target ?? "both").Trim().ToLowerInvariant();
            if (Build.VERSION.SdkInt >= BuildVersionCodes.N)
            {
                var which = mode switch
                {
                    "home" => WallpaperManagerFlags.System,
                    "lock" => WallpaperManagerFlags.Lock,
                    _ => WallpaperManagerFlags.System | WallpaperManagerFlags.Lock,
                };
                wm.SetBitmap(bmp, null, true, which);
            }
            else
            {
                wm.SetBitmap(bmp);
            }
            string lbl = mode == "home" ? "Home Screen" : mode == "lock" ? "Lock Screen" : "Home & Lock Screen";
            return (true, $"Applied to {lbl}");
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"ApplyPhoneWallpaper failed: {ex.Message}");
            return (false, ex.Message);
        }
    }

    internal void OpenExternalUrl(string url)
    {
        if (string.IsNullOrWhiteSpace(url)) return;
        try
        {
            var i = new Intent(Intent.ActionView, global::Android.Net.Uri.Parse(url.Trim()));
            i.AddFlags(ActivityFlags.NewTask);
            RunOnUiThread(() => { try { StartActivity(i); } catch { } });
        }
        catch { }
    }

    public override void OnWindowFocusChanged(bool hasFocus)
    {
        base.OnWindowFocusChanged(hasFocus);
        if (hasFocus) ApplyImmersiveUi();
    }

    public override void OnConfigurationChanged(Configuration newConfig)
    {
        base.OnConfigurationChanged(newConfig);
        ApplyImmersiveUi();
        EvaluateFoldPosture(forceNotify: true);
        _webView?.PostDelayed(() =>
        {
            try { _webView?.EvaluateJavascript("window.dispatchEvent(new Event('resize'));", null); } catch { }
            PushFlexModeToWeb();
        }, 80);
    }

    private void ApplyImmersiveUi()
    {
        try
        {
            if (Build.VERSION.SdkInt >= BuildVersionCodes.P && Window?.Attributes is { } attrs)
            {
                attrs.LayoutInDisplayCutoutMode = LayoutInDisplayCutoutMode.ShortEdges;
                Window.Attributes = attrs;
            }
            if (Window?.DecorView is { } dv)
            {
                dv.SystemUiVisibility = (StatusBarVisibility)(
                    SystemUiFlags.ImmersiveSticky
                    | SystemUiFlags.LayoutStable
                    | SystemUiFlags.LayoutHideNavigation
                    | SystemUiFlags.LayoutFullscreen
                    | SystemUiFlags.HideNavigation
                    | SystemUiFlags.Fullscreen);
            }
        }
        catch { }
    }

    public override void OnBackPressed()
    {
        // Smart native Back handling: dismiss top modal/lightbox -> navigate back -> toggle Pause in game
        if (_webView != null)
        {
            _webView.EvaluateJavascript(
                "(()=>{if(window.__omBack && window.__omBack())return true;const el=document.querySelector('[data-a=\"f-info-x\"],[data-a=\"tv-x\"],[data-a=\"hs-x\"],[data-a=\"bd-close\"],[data-a=\"pz-close\"],[data-a=\"mn-go\"][data-to],img[data-a=\"db-back\"],img[data-a=\"cl-back\"],img[data-a=\"mx-back\"],img[data-a=\"mn-close\"],[data-a=\"pause\"]');if(el){el.click();return true;}return false;})()",
                null);
        }
    }

    internal void SetKeepScreenOn(bool on)
    {
        RunOnUiThread(() =>
        {
            try
            {
                if (on) Window?.AddFlags(WindowManagerFlags.KeepScreenOn);
                else Window?.ClearFlags(WindowManagerFlags.KeepScreenOn);
            }
            catch { }
        });
    }

    internal void SetHapticsEnabled(bool on) => _hapticsEnabled = on;

    internal void SetBatteryNotifEnabled(bool on)
    {
        _batteryNotifEnabled = on;
        if (on) UpdateBoardBatteryNotification();
        else CancelBoardBatteryNotification();
    }

    private void EnsureBatteryNotifChannel()
    {
        if (Build.VERSION.SdkInt < BuildVersionCodes.O) return;
        try
        {
            var nm = (NotificationManager?)GetSystemService(NotificationService);
            if (nm == null) return;
            // Clean up legacy low-importance channel (Android 16+ Live Updates require IMPORTANCE_DEFAULT or higher)
            try { nm.DeleteNotificationChannel("openmix_board_battery"); } catch { }
            if (nm.GetNotificationChannel(BoardNotifChannelId) != null) return;
            var ch = new NotificationChannel(BoardNotifChannelId, "DropMix Board Live Status", NotificationImportance.Default)
            {
                Description = "Live battery level and mix status chip for your connected DropMix board"
            };
            ch.SetShowBadge(false);
            ch.EnableLights(false);
            ch.EnableVibration(false);
            ch.SetSound(null, null);
            nm.CreateNotificationChannel(ch);
        }
        catch { }
    }

    internal bool CanPostLiveUpdates()
    {
        if ((int)Build.VERSION.SdkInt < 36) return false;
        try
        {
            var nm = (NotificationManager?)GetSystemService(NotificationService);
            var m = nm?.Class?.GetMethod("canPostPromotedNotifications");
            var res = m?.Invoke(nm);
            return res is Java.Lang.Boolean jb && jb.BooleanValue();
        }
        catch { return false; }
    }

    internal void OpenLiveNotifSettings()
    {
        RunOnUiThread(() =>
        {
            try
            {
                var intent = new Intent("android.settings.MANAGE_APP_PROMOTED_NOTIFICATIONS");
                intent.PutExtra("android.provider.extra.APP_PACKAGE", PackageName);
                intent.SetData(global::Android.Net.Uri.Parse("package:" + PackageName));
                StartActivity(intent);
                return;
            }
            catch { }
            try
            {
                var intent = new Intent(global::Android.Provider.Settings.ActionAppNotificationSettings);
                intent.PutExtra(global::Android.Provider.Settings.ExtraAppPackage, PackageName);
                StartActivity(intent);
            }
            catch { }
        });
    }

    internal void UpdateBoardBatteryNotification()
    {
        if (!_batteryNotifEnabled || _boardStatus.State != "connected")
        {
            CancelBoardBatteryNotification();
            return;
        }
        if (Build.VERSION.SdkInt >= BuildVersionCodes.Tiramisu &&
            CheckSelfPermission(global::Android.Manifest.Permission.PostNotifications) != Permission.Granted)
            return;

        try
        {
            EnsureBatteryNotifChannel();
            var nm = (NotificationManager?)GetSystemService(NotificationService);
            if (nm == null) return;

            int pct = _boardStatus.Battery;
            bool hasPct = pct >= 0;
            string title = !hasPct
                ? "DropMix Board · Connected"
                : _boardStatus.BatteryCritical ? $"DropMix Board · CRITICAL {pct}%"
                : _boardStatus.BatteryLow ? $"DropMix Board · Low {pct}%"
                : $"DropMix Board · {pct}%";

            int activeCards = 0;
            if (_table != null)
                for (int i = 0; i < 5; i++)
                    if (_table.Top(i) != null) activeCards++;

            string keyStr = _director?.Master.Key is int mk ? $" · {MixDirector.KeyName(mk)} {(_director.Master.Minor == true ? "Minor" : "Major")}" : "";
            string mixDetail = activeCards > 0 && _director != null
                ? $"{activeCards} card{(activeCards == 1 ? "" : "s")} live · {Math.Round(_director.Master.Tempo)} BPM{keyStr}"
                : _boardStatus.BatteryCritical ? "Critical battery — swap AA batteries now"
                : _boardStatus.BatteryLow ? "Low battery — replace AA batteries soon"
                : $"{_boardStatus.Name ?? "DropMix"} · Ready to mix";

            int color = _boardStatus.BatteryCritical ? Color.ParseColor("#FF3B3B").ToArgb()
                : _boardStatus.BatteryLow ? Color.ParseColor("#FFBE0B").ToArgb()
                : Color.ParseColor("#50B048").ToArgb();

            var openIntent = new Intent(this, typeof(MainActivity));
            openIntent.SetFlags(ActivityFlags.SingleTop | ActivityFlags.ClearTop);
            var piFlags = Build.VERSION.SdkInt >= BuildVersionCodes.M
                ? PendingIntentFlags.UpdateCurrent | PendingIntentFlags.Immutable
                : PendingIntentFlags.UpdateCurrent;
            var pi = PendingIntent.GetActivity(this, 0, openIntent, piFlags);

#pragma warning disable CA1422
            var b = Build.VERSION.SdkInt >= BuildVersionCodes.O
                ? new Notification.Builder(this, BoardNotifChannelId)
                : new Notification.Builder(this);
#pragma warning restore CA1422

            b.SetSmallIcon(Resource.Drawable.ic_stat_board_battery)
             .SetContentTitle(title)
             .SetContentText(mixDetail)
             .SetOngoing(true)
             .SetOnlyAlertOnce(true)
             .SetShowWhen(false)
             .SetColor(color)
             .SetCategory(Notification.CategoryStatus)
             .SetVisibility(NotificationVisibility.Public)
             .SetContentIntent(pi);

            bool usedProgressStyle = false;
            // Android 16+ Live Update status bar chip + ProgressStyle (safe reflection so API 21-35 builds cleanly)
            if ((int)Build.VERSION.SdkInt >= 36)
            {
                try
                {
                    string chipText = hasPct ? $"{pct}%" : "DM";
                    var extras = new Bundle();
                    extras.PutBoolean("android.requestPromotedOngoing", true);
                    extras.PutString("android.shortCriticalText", chipText);
                    b.AddExtras(extras);

                    try
                    {
                        var mReq = b.Class?.GetMethod("setRequestPromotedOngoing", Java.Lang.Boolean.Type);
                        mReq?.Invoke(b, Java.Lang.Boolean.True);
                    }
                    catch { }

                    try
                    {
                        var mShort = b.Class?.GetMethod("setShortCriticalText", Java.Lang.Class.FromType(typeof(Java.Lang.String)));
                        mShort?.Invoke(b, new Java.Lang.String(chipText));
                    }
                    catch
                    {
                        try
                        {
                            var mShortCs = b.Class?.GetMethod("setShortCriticalText", Java.Lang.Class.FromType(typeof(Java.Lang.ICharSequence)));
                            mShortCs?.Invoke(b, new Java.Lang.String(chipText));
                        }
                        catch { }
                    }

                    if (hasPct)
                    {
                        try
                        {
                            var psCls = Java.Lang.Class.ForName("android.app.Notification$ProgressStyle");
                            var segCls = Java.Lang.Class.ForName("android.app.Notification$ProgressStyle$Segment");
                            var ps = psCls?.GetDeclaredConstructor()?.NewInstance();
                            var segCtor = segCls?.GetDeclaredConstructor(Java.Lang.Integer.Type);
                            var mSegColor = segCls?.GetMethod("setColor", Java.Lang.Integer.Type);
                            var mAddSeg = psCls?.GetMethod("addProgressSegment", segCls);
                            var mSetProg = psCls?.GetMethod("setProgress", Java.Lang.Integer.Type);
                            var mSetStyled = psCls?.GetMethod("setStyledByProgress", Java.Lang.Boolean.Type);

                            if (ps != null && segCtor != null && mSegColor != null && mAddSeg != null && mSetProg != null)
                            {
                                var s1 = segCtor.NewInstance(new Java.Lang.Integer(15));
                                mSegColor.Invoke(s1, new Java.Lang.Integer(Color.ParseColor("#FF3B3B").ToArgb()));
                                mAddSeg.Invoke(ps, s1);

                                var s2 = segCtor.NewInstance(new Java.Lang.Integer(20));
                                mSegColor.Invoke(s2, new Java.Lang.Integer(Color.ParseColor("#FFBE0B").ToArgb()));
                                mAddSeg.Invoke(ps, s2);

                                var s3 = segCtor.NewInstance(new Java.Lang.Integer(65));
                                mSegColor.Invoke(s3, new Java.Lang.Integer(Color.ParseColor("#50B048").ToArgb()));
                                mAddSeg.Invoke(ps, s3);

                                mSetStyled?.Invoke(ps, Java.Lang.Boolean.True);
                                mSetProg.Invoke(ps, new Java.Lang.Integer(Math.Clamp(pct, 0, 100)));
                                if (ps is Notification.Style styleObj)
                                {
                                    b.SetStyle(styleObj);
                                    usedProgressStyle = true;
                                }
                            }
                        }
                        catch (Exception pex)
                        {
                            Log.Warn(Tag, $"ProgressStyle fallback: {pex.Message}");
                        }
                    }
                }
                catch (Exception lex)
                {
                    Log.Warn(Tag, $"Live Update setup warning: {lex.Message}");
                }
            }

            if (!usedProgressStyle)
            {
                if (hasPct)
                {
                    b.SetProgress(100, Math.Clamp(pct, 0, 100), false);
                    b.SetSubText($"{pct}%");
                }
                else
                {
                    b.SetProgress(100, 0, true);
                }
            }

            var notif = b.Build();
            if ((int)Build.VERSION.SdkInt >= 36)
            {
                try
                {
                    var mHas = notif.Class?.GetMethod("hasPromotableCharacteristics");
                    var promotable = mHas?.Invoke(notif);
                    Log.Info(Tag, $"LiveNotif posted: pct={pct}, progressStyle={usedProgressStyle}, canPostPromoted={CanPostLiveUpdates()}, hasPromotable={promotable}");
                }
                catch { }
            }

            nm.Notify(BoardNotifId, notif);
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"Battery notification error: {ex.Message}");
        }
    }

    internal void CancelBoardBatteryNotification()
    {
        try
        {
            var nm = (NotificationManager?)GetSystemService(NotificationService);
            nm?.Cancel(BoardNotifId);
        }
        catch { }
    }

    internal void TriggerHaptic(string kind)
    {
        if (!_hapticsEnabled) return;
        try
        {
            Vibrator? vib = null;
            if (Build.VERSION.SdkInt >= BuildVersionCodes.S)
            {
                var vm = (VibratorManager?)GetSystemService(VibratorManagerService);
                vib = vm?.DefaultVibrator;
            }
            else
            {
                vib = (Vibrator?)GetSystemService(VibratorService);
            }
            if (vib == null || !vib.HasVibrator) return;

            if (Build.VERSION.SdkInt >= BuildVersionCodes.Q)
            {
                var eff = kind switch
                {
                    "tick"   => VibrationEffect.CreatePredefined(VibrationEffect.EffectTick),
                    "heavy"  => VibrationEffect.CreatePredefined(VibrationEffect.EffectHeavyClick),
                    "double" => VibrationEffect.CreatePredefined(VibrationEffect.EffectDoubleClick),
                    "error"  => VibrationEffect.CreateWaveform(new long[] { 0, 28, 42, 38 }, -1),
                    _        => VibrationEffect.CreatePredefined(VibrationEffect.EffectClick),
                };
                if (eff != null) vib.Vibrate(eff);
            }
            else if (Build.VERSION.SdkInt >= BuildVersionCodes.O)
            {
                long ms = kind switch { "tick" => 6, "heavy" => 24, "double" => 18, "error" => 40, _ => 12 };
                int amp = kind switch { "tick" => 90, "heavy" => 240, "error" => 255, _ => 160 };
                var eff = VibrationEffect.CreateOneShot(ms, amp);
                if (eff != null) vib.Vibrate(eff);
            }
            else
            {
                vib.Vibrate(kind == "tick" ? 6 : kind == "heavy" ? 24 : 12);
            }
        }
        catch { }
    }

    private sealed class OpenMixJsBridge : Java.Lang.Object
    {
        private readonly MainActivity _act;
        public OpenMixJsBridge(MainActivity act) => _act = act;

        [JavascriptInterface]
        [Export("vibrate")]
        public void Vibrate(string? kind) => _act.TriggerHaptic(kind ?? "tap");

        [JavascriptInterface]
        [Export("setHaptics")]
        public void SetHaptics(bool on) => _act.SetHapticsEnabled(on);

        [JavascriptInterface]
        [Export("setKeepScreenOn")]
        public void SetKeepScreenOn(bool on) => _act.SetKeepScreenOn(on);

        [JavascriptInterface]
        [Export("setBatteryNotif")]
        public void SetBatteryNotif(bool on) => _act.SetBatteryNotifEnabled(on);

        [JavascriptInterface]
        [Export("canPostLiveUpdates")]
        public bool CanPostLiveUpdates() => _act.CanPostLiveUpdates();

        [JavascriptInterface]
        [Export("openLiveNotifSettings")]
        public void OpenLiveNotifSettings() => _act.OpenLiveNotifSettings();
    }

    private void InitGame()
    {
        var dataDir = IOPath.Combine(_root, "data");
        _db = CardDatabase.LoadCsv(IOPath.Combine(dataDir, "cards.csv"));
        _table = new Table(_db.Cards);
        _decks = DeckCatalog.Load(dataDir, _table.AllCards);
        Loc.Load(dataDir);
        GameTables.Load(dataDir);
        GameTables.Localize = k => Loc.Get(k);
        Views.Print = DeckCatalog.LoadPrintInfo(dataDir);

        // Always keep every deck and all cards active (virtual deck filtering removed)
        _table.SetActiveDecks(null);
        var decksFile = IOPath.Combine(dataDir, "decks.json");
        try { if (File.Exists(decksFile)) File.Delete(decksFile); } catch { }

        _collection = new CardCollection(dataDir);
        _mixes = new MixStore(dataDir);
        _claim = new ClaimState();
        _remaps = new CardRemapStore(_root);

        var masterVoDir = IOPath.Combine(_root, "assets_raw", "fmod", "master");
        if (Directory.Exists(masterVoDir))
        {
            _voNames = Directory.GetFiles(masterVoDir, "vo_p1_*.*")
                .Where(f => f.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".ogg", StringComparison.OrdinalIgnoreCase))
                .Select(f => IOPath.GetFileNameWithoutExtension(f)[6..].TrimEnd('0', '1', '2', '3', '4', '5', '6', '7', '8', '9'))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToDictionary(n => n.ToLowerInvariant(), n => n);
        }

        _table.SetMode("freestyle", new Dictionary<string, string>
        {
            ["hand"] = "5",
            ["leaderboard"] = IOPath.Combine(dataDir, "lanes", "lanes_leaderboard.json"),
            ["partyData"] = IOPath.Combine(dataDir, "party"),
            ["lanesData"] = IOPath.Combine(dataDir, "lanes"),
            ["mixgridData"] = IOPath.Combine(dataDir, "mixgrid"),
        });

        Views.ModeId = () => _table.Mode.Id;
        Views.BoardState = () => _boardStatus;
        Views.GateState = () => new { needCards = false, cards = new { state = "idle", version = 0 } };
        _table.BoardCardCount = () => _board?.CardCount ?? _boardStacks?.Sum(x => x.Count) ?? 0;
    }

    private string TeamDeck(string side)
    {
        string? id = _table?.Mode is ClashMode cm ? cm.TeamIcon(side == "Red" ? Side.Red : Side.Blue) : null;
        return id != null && _voNames.TryGetValue(id, out var n) ? n : side == "Red" ? "Fever" : "Ouroboros";
    }

    private void InitAudio()
    {
        if (_table == null) return;
        try
        {
            var audioDir = IOPath.Combine(_root, "audio_unpacked");
            _mix = new MixEngine(24000);
            _mix.Log += msg => Log.Info(Tag, msg);
            _director = new MixDirector(_mix, audioDir);
            _director.Log += msg => Log.Info(Tag, msg);
            _director.TempoCreep = _table.Mode.Id is not ("freestyle" or "doubleboard");

            _vu = new VuMeters(_mix);
            _vu.Start(_appCts!.Token);

            var mixRef = _mix;
            var dirRef = _director;
            var padQueue = Channel.CreateUnbounded<int>();
            Views.MixState = () => dirRef.State();
            _table.BeatClock = () => (mixRef.BeatPosition, mixRef.PlayBpm);
            _table.PadChanged += (pad, _) => padQueue.Writer.TryWrite(pad);
            _table.Music += cmd =>
            {
                if (cmd == "freestyle_button") dirRef.RandomTransition();
                else if (cmd == "party_round") dirRef.RandomTransition("round_trans");
                else if (cmd == "lanes_finale") dirRef.Finale = true;
                else if (cmd == "lanes_start") { dirRef.Finale = false; dirRef.PuzzleIntro(); }
                else if (cmd == "lanes_end") dirRef.Finale = false;
                else if (cmd.StartsWith("sfx:")) dirRef.PlaySfx(cmd[4..]);
                else if (cmd.StartsWith("keysfx:")) dirRef.KeySfx(cmd[7..]);
                else if (cmd.StartsWith("score:")) dirRef.QueueScore(int.Parse(cmd[6..], CultureInfo.InvariantCulture));
                else if (cmd.StartsWith("wheel_spin:")) dirRef.WheelSpin(double.Parse(cmd[11..], CultureInfo.InvariantCulture));
                else if (cmd == "wheel_up") dirRef.WheelUp();
                else if (cmd == "wheel_down") dirRef.WheelDown();
                else if (cmd == "wheel_stop") dirRef.WheelStop();
                else if (cmd.StartsWith("outro:")) dirRef.Outro(cmd[6..]);
                else if (cmd == "lobby_join") dirRef.LobbyJoin();
                else if (cmd == "intro:clash") dirRef.ClashIntro(TeamDeck("Red"), TeamDeck("Blue"));
                else if (cmd.StartsWith("winvo:")) dirRef.WinVo(TeamDeck(cmd[6..]));
                else if (cmd == "party_start") dirRef.PartyIntro();
                else if (cmd == "turnend") dirRef.TurnEnd();
                else if (cmd == "card_removed") { dirRef.UiSfx("card_removed_scratch"); dirRef.UiSfx("card_removed_fall"); }
                else if (cmd.StartsWith("fxdsp:"))
                {
                    var f = cmd.Split(':');
                    if (f.Length == 5)
                        dirRef.FxEffect(f[1], int.Parse(f[2], CultureInfo.InvariantCulture), f[3],
                            f[4].Split(',', StringSplitOptions.RemoveEmptyEntries).Select(x => int.Parse(x, CultureInfo.InvariantCulture)));
                }
            };

            var ct = _appCts.Token;
            _ = Task.Run(async () =>
            {
                try
                {
                    await foreach (int pad in padQueue.Reader.ReadAllAsync(ct))
                    {
                        try
                        {
                            var s = _table.Sounding(pad);
                            dirRef.OnSlot(pad, s.card, s.parts, s.silenced);
                        }
                        catch (Exception ex) { Log.Warn(Tag, $"OnSlot pad {pad + 1} failed: {ex.Message}"); }
                    }
                }
                catch (global::System.OperationCanceledException) { }
            }, ct);
            _ = Task.Run(() => RunAudioLoopAsync(mixRef, ct), ct);
        }
        catch (Exception ex) { Log.Warn(Tag, $"Audio init failed: {ex.Message}"); }
    }

    private void InitWalkthroughAndBadges()
    {
        var dataDir = IOPath.Combine(_root, "data");
        _badges = new BadgeStore(dataDir, cid => _db!.ResolveCid(cid) is Card bc ? (bc.Name, bc.ImageName) : null);
        _badges.Unlocked += u => { _director?.UiSfx("achieve_ping"); _table?.Touch(); };
        Views.BadgeState = () => _badges.Recent();

        _table!.PadChanged += (pad, c) =>
        {
            if (c == null || _director == null || _table.Mode.Id == "mixplay") return;
            var (tempo, _, minor) = _director.Master;
            string own = c.Mode.ToString();
            if (minor is bool mn && ((own == "Major" && mn) || (own == "Minor" && !mn)))
                _badges.Track("global_playCardInOppositeMode", c.Cid, c.Icon, cardMode: own);
            _badges.Track("global_playCardBelowTempo", c.Cid, c.Icon, tempo);
            _badges.Track("global_playCardAboveTempo", c.Cid, c.Icon, tempo);
        };
        _table.Music += cmd =>
        {
            if (!cmd.StartsWith("badge:")) return;
            var f = cmd.Split(':');
            if (f.Length < 5) return;
            var bc = _db!.ResolveCid(f[2]);
            _badges.Track(f[1], f[2], bc?.Icon,
                double.TryParse(f[3], NumberStyles.Float, CultureInfo.InvariantCulture, out var mv) ? mv : 0,
                int.TryParse(f[4], out var am) ? am : 1,
                bc?.Mode.ToString());
        };

        var ftueDir = IOPath.Combine(_root, "assets_raw", "fmod", "ftue");
        string? FtueFile(string ev)
        {
            string lang = Loc.Language switch
            {
                "fr" => "FRE", "de" => "GER", "it" => "ITA", "es-es" => "SPA", "es-mx" => "LAT", "nl" => "DUT", "fi" => "FIN",
                "no" => "NOR", "pl" => "POL", "pt-pt" => "POR", "pt-br" => "BRA", "sv" => "SWE", _ => "ENG",
            };
            if (!Directory.Exists(ftueDir)) return null;
            foreach (var l in new[] { lang, "ENG" })
            {
                var exactOgg = IOPath.Combine(ftueDir, $"ftue_{l}_{ev}.ogg");
                if (File.Exists(exactOgg)) return exactOgg;
                var exactWav = IOPath.Combine(ftueDir, $"ftue_{l}_{ev}.wav");
                if (File.Exists(exactWav)) return exactWav;
                var near = Directory.GetFiles(ftueDir, $"ftue_{l}_{ev}*.*")
                               .FirstOrDefault(f => f.EndsWith(".ogg", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".wav", StringComparison.OrdinalIgnoreCase))
                           ?? Directory.GetFiles(ftueDir, $"ftue_{l}_{ev.Split('_')[0]}_*.*")
                               .FirstOrDefault(f => f.EndsWith(".ogg", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".wav", StringComparison.OrdinalIgnoreCase));
                if (near != null) return near;
            }
            return null;
        }

        _walkthrough = new WalkthroughRunner(
            dataDir,
            i =>
            {
                var c = _table.Top(i);
                int n = _table.Snap().Pads[i].StackCount;
                List<Card> phys;
                lock (_boardOn) phys = _boardOn.Where(x => x.Slot == i).Select(x => x.Card).ToList();
                return (c?.Type ?? phys.LastOrDefault()?.Type, Math.Max(n, phys.Count));
            },
            ev =>
            {
                var f = FtueFile(ev);
                if (f == null) return 2;
                if (_director != null)
                    return _director.PlayVoice(IOPath.GetRelativePath(IOPath.Combine(_root, "assets_raw", "fmod", "master"), f)[..^4], "ftue");
                try { var s = SampleCache.DecodeFile(f); return s.Frames / (double)s.SampleRate; } catch { return 2; }
            },
            () => _director?.StopVoice("ftue"));

        Views.WalkState = () => _walkthrough.View();
        _table.PadChanged += (pad, c) =>
        {
            if (c != null && pad is >= 0 and < 5) _walkthrough.CardPlaced(pad, c);
            if (_boardStatus.State == "connected") UpdateBoardBatteryNotification();
        };
    }

    private void StartServer()
    {
        _server = new AndroidLocalServer(
            this,
            Assets!,
            _root,
            _db!,
            _decks!,
            _table!,
            _mix,
            _director,
            _vu,
            _collection!,
            _mixes!,
            _badges!,
            _claim!,
            _walkthrough!,
            _remaps!,
            _boardStatus,
            _boardOn,
            () => _board,
            () =>
            {
                _boardStatus.State = "searching";
                _table?.Touch();
                _board?.StartScan();
            });

        _hasSPen = DetectHasSPen();
        _server.GamepadService = _gamepad;
        _server.HasSPenDevice = _hasSPen;
        _server.GetHdmiStatus = GetHdmiDisplayInfo;
        _server.ToggleHdmiStage = ToggleHdmiPresentation;
        _server.GetBoard2 = () => _board2;
        _server.GetBoard2Status = () => _board2Status;
        _server.OnDualBoardModeChanged = SetDualBoardMode;
        _server.OnDisconnectBoard = DisconnectBoardsManual;

        AndroidBoardLights.Override = () => (_server?.DeckBuilderOpen == true || _server?.ClaimOpen == true || _server?.RemapperOpen == true)
            ? new LightCue(
                LightScene.CardRegistration,
                Side.None,
                Enumerable.Range(0, 5).Select(i => { lock (_boardOn) return _boardOn.Any(x => x.Slot == i); }).ToArray(),
                Owned: _server?.ClaimOpen == true ? _claim!.OwnedSlots() : null)
            : null;

        _server.Start();
        if (_server.DualBoardMode)
            SetDualBoardMode(true);
        if (_pendingStartAutoDj)
        {
            _pendingStartAutoDj = false;
            _server.StartAutoDjExternal();
        }
    }

    private void InitBluetooth()
    {
        _board = new AndroidDropMixBoard(this);
        _board.SuspendPolling = () => _table?.Lights().Scene is LightScene.Spinner or LightScene.ClashStart;
        _board.NeedsUidCheck = cti => _remaps?.HasRemapForCti(cti) == true;
        _board.StateChanged += st => { _boardStatus.State = st; _table?.Touch(); };
        _board.BatteryLevelChanged += p =>
        {
            _boardStatus.Battery = p;
            _server?.RecordBoardBattery(p);
            int slots = _board.Contents().Count(c => c.Count > 0);
            _batteryMon.Add(p, slots);
            _boardStatus.BatteryLevel = Math.Round(_batteryMon.Level, 3);
            _boardStatus.BatteryLow = _batteryMon.Low;
            _boardStatus.BatteryCritical = _batteryMon.Critical;
            UpdateBoardBatteryNotification();
            _table?.Touch();
        };
        _board.Connected += name =>
        {
            if (_boardStacks != null) _board.Seed(_boardStacks);
            if (_pausedByBoard && _table != null)
            {
                _table.Paused = false;
                _pausedByBoard = false;
            }
            _boardStatus.Name = name;
            _boardStatus.ForcedOff = false;
            _boardStatus.State = "connected";
            TriggerHaptic("double");
            _server?.ApplyBoardDimmer();
            UpdateBoardBatteryNotification();
            _table?.Touch();

            _lightsCts?.Cancel();
            _lightsCts = new CancellationTokenSource();
            var lct = _lightsCts.Token;
            if (_table != null)
            {
                var lights = new AndroidBoardLights(_board, _table, _mix, IOPath.Combine(_root, "assets_raw", "meters"));
                _ = Task.Run(() => lights.RunAsync(lct), lct);
                _ = Task.Run(async () =>
                {
                    try { await Task.Delay(1500, lct); await _board.ReadBatteryPercentAsync(lct); } catch { }
                    while (!lct.IsCancellationRequested)
                    {
                        try { await Task.Delay(10000, lct); await _board.ReadBatteryPercentAsync(lct); }
                        catch { break; }
                    }
                }, lct);
            }
        };
        _board.Disconnected += () =>
        {
            _lightsCts?.Cancel();
            _boardStacks = _board.Contents();
            _boardStatus.State = "lost";
            TriggerHaptic("error");
            CancelBoardBatteryNotification();
            if (_table != null && _table.Crowd().InGame && !_table.Paused)
            {
                _table.Paused = true;
                _pausedByBoard = true;
            }
            _table?.Touch();
        };
        _board.CardChangedWithUid += (e, uid) =>
        {
            if (_db == null || _table == null) return;
            var card = _remaps != null ? _remaps.Resolve(e.Cti, uid, _db) : _db.Resolve(e.Cti);
            if (card == null)
            {
                lock (_unknownCards)
                {
                    if (!_unknownCards.TryGetValue(e.Cti.Value, out card))
                        _unknownCards[e.Cti.Value] = card = new Card { Cid = $"unknown_{e.Cti.Value}", Cti = e.Cti.Value, Name = "Unknown card" };
                }
            }
            int slot = (int)e.Slot;
            Card effectiveCard = card;
            List<Card>? extraDrained = null;
            lock (_boardOn)
            {
                if (e.Added)
                {
                    _boardOn.Add((slot, card));
                    _physPlaced.Add((slot, e.Cti.Value, uid, card));
                    TriggerHaptic("tap");
                }
                else
                {
                    int pIdx = uid is ulong u
                        ? _physPlaced.FindLastIndex(x => x.Slot == slot && x.Uid == u)
                        : -1;
                    if (pIdx < 0) pIdx = _physPlaced.FindLastIndex(x => x.Slot == slot && ReferenceEquals(x.Card, card));
                    if (pIdx < 0) pIdx = _physPlaced.FindLastIndex(x => x.Slot == slot && x.Cti == e.Cti.Value);
                    if (pIdx < 0 && e.StackCount == 0) pIdx = _physPlaced.FindLastIndex(x => x.Slot == slot);
                    if (pIdx >= 0)
                    {
                        effectiveCard = _physPlaced[pIdx].Card;
                        _physPlaced.RemoveAt(pIdx);
                    }

                    int bIdx = _boardOn.FindLastIndex(x => x.Slot == slot && ReferenceEquals(x.Card, effectiveCard));
                    if (bIdx < 0) bIdx = _boardOn.FindLastIndex(x => x.Slot == slot && x.Card.Cid == effectiveCard.Cid);
                    if (bIdx < 0) bIdx = _boardOn.FindLastIndex(x => x.Slot == slot && x.Card.Cti == e.Cti.Value);
                    if (bIdx >= 0) _boardOn.RemoveAt(bIdx);

                    // If the board reports this slot is now completely empty, drain any lingering tracked physical cards on this slot
                    if (e.StackCount == 0)
                    {
                        for (int i = _physPlaced.Count - 1; i >= 0; i--)
                        {
                            if (_physPlaced[i].Slot == slot)
                            {
                                extraDrained ??= new List<Card>();
                                extraDrained.Add(_physPlaced[i].Card);
                                _physPlaced.RemoveAt(i);
                            }
                        }
                        _boardOn.RemoveAll(x => x.Slot == slot);
                    }
                }
            }
            if (!e.Added)
            {
                // Lifts always apply so custom/physical cards never get stuck on the board
                _table.BoardCard(slot, effectiveCard, false);
                if (extraDrained != null)
                    foreach (var d in extraDrained)
                        _table.BoardCard(slot, d, false);
            }
            else if (_server?.DeckBuilderOpen != true && _server?.ClaimOpen != true && _server?.RemapperOpen != true)
            {
                _table.BoardCard(slot, effectiveCard, true);
            }
            else
            {
                _table.Touch();
            }
            if (_claim != null) _claim.Dirty = true;
            UnknownChanged(slot, effectiveCard, e.Added);
        };
        _board.DropMixButtonPressed += () => _table?.Button(null);

        var permList = new List<string>();
        if (Build.VERSION.SdkInt >= BuildVersionCodes.S)
        {
            permList.Add(global::Android.Manifest.Permission.BluetoothScan);
            permList.Add(global::Android.Manifest.Permission.BluetoothConnect);
        }
        else
        {
            permList.Add(global::Android.Manifest.Permission.AccessFineLocation);
        }
        if (Build.VERSION.SdkInt >= BuildVersionCodes.Tiramisu)
            permList.Add(global::Android.Manifest.Permission.PostNotifications);

        var missing = Build.VERSION.SdkInt < BuildVersionCodes.M
            ? Array.Empty<string>()
            : permList.Where(p => CheckSelfPermission(p) != Permission.Granted).ToArray();
        bool btReady = Build.VERSION.SdkInt < BuildVersionCodes.M || permList
            .Where(p => p != global::Android.Manifest.Permission.PostNotifications)
            .All(p => CheckSelfPermission(p) == Permission.Granted);
        if (btReady) _board.StartScan();
        if (missing.Length > 0) RequestPermissions(missing, BtPermRequest);
    }

    private void DisconnectBoardsManual()
    {
        try { _lightsCts?.Cancel(); } catch { }
        if (_board != null) _boardStacks = _board.Contents();
        _board?.DisconnectManual();
        _boardStatus.State = "disconnected";
        _boardStatus.Battery = -1;
        _boardStatus.BatteryLevel = -1;
        _boardStatus.BatteryLow = false;
        _boardStatus.BatteryCritical = false;
        CancelBoardBatteryNotification();
        if (_board2 != null) SetDualBoardMode(false);
        _table?.Touch();
    }

    private void SetDualBoardMode(bool enabled)
    {
        try
        {
            if (!enabled)
            {
                try { _lights2Cts?.Cancel(); } catch { }
                var oldB2 = _board2;
                _board2 = null;
                try { oldB2?.Dispose(); } catch { }
                _board2Status.Enabled = false;
                _board2Status.State = "off";
                _board2Status.Name = null;
                _board2Status.Battery = -1;
                _table?.Touch();
                return;
            }

            if (_board2 != null)
            {
                if (!_board2.IsConnected) _board2.StartScan();
                return;
            }

            _board2Status.Enabled = true;
            _board2Status.State = "searching";
            var b2 = new AndroidDropMixBoard(this);
            b2.ExcludeAddress = () => _board?.DeviceAddress;
            b2.SuspendPolling = () => _table?.Lights().Scene is LightScene.Spinner or LightScene.ClashStart;
            b2.NeedsUidCheck = cti => _remaps?.HasRemapForCti(cti) == true;
            b2.StateChanged += st => { _board2Status.State = st; _table?.Touch(); };
            b2.BatteryLevelChanged += p => { _board2Status.Battery = p; _table?.Touch(); };
            b2.Connected += name =>
            {
                _board2Status.Name = name;
                _board2Status.ForcedOff = false;
                _board2Status.State = "connected";
                TriggerHaptic("double");
                _server?.ApplyBoardDimmer();
                _table?.Touch();

                _lights2Cts?.Cancel();
                _lights2Cts = new CancellationTokenSource();
                var lct = _lights2Cts.Token;
                if (_table != null)
                {
                    var lights2 = new AndroidBoardLights(b2, _table, _mix, IOPath.Combine(_root, "assets_raw", "meters"), slotOffset: 5);
                    _ = Task.Run(() => lights2.RunAsync(lct), lct);
                    _ = Task.Run(async () =>
                    {
                        try { await Task.Delay(1500, lct); await b2.ReadBatteryPercentAsync(lct); } catch { }
                        while (!lct.IsCancellationRequested)
                        {
                            try { await Task.Delay(10000, lct); await b2.ReadBatteryPercentAsync(lct); }
                            catch { break; }
                        }
                    }, lct);
                }
            };
            b2.Disconnected += () =>
            {
                _lights2Cts?.Cancel();
                _board2Status.State = "lost";
                TriggerHaptic("error");
                _table?.Touch();
            };
            b2.CardChangedWithUid += (e, uid) =>
            {
                if (_db == null || _table == null) return;
                var card = _remaps != null ? _remaps.Resolve(e.Cti, uid, _db) : _db.Resolve(e.Cti);
                if (card == null) return;
                int slot = _table.Mode.Id == "doubleboard" ? (int)e.Slot + 5 : (int)e.Slot;
                if (e.Added) TriggerHaptic("tap");
                if (!e.Added || (_server?.DeckBuilderOpen != true && _server?.ClaimOpen != true && _server?.RemapperOpen != true))
                    _table.BoardCard(slot, card, e.Added);
                else
                    _table.Touch();
            };
            b2.DropMixButtonPressed += () => _table?.Button(null);
            _board2 = b2;
            _server?.ApplyBoardDimmer();
            b2.StartScan();
            _table?.Touch();
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"SetDualBoardMode({enabled}) error: {ex.Message}");
        }
    }

    private void UnknownChanged(int slot, Card card, bool added)
    {
        if (!card.Cid.StartsWith("unknown_") || slot is < 0 or > 4) return;
        lock (_unknownAt) _unknownAt[slot] = added ? DateTime.UtcNow : null;
        void Refresh()
        {
            lock (_unknownAt)
                _boardStatus.UnknownSlots = Enumerable.Range(0, 5)
                    .Where(i => _unknownAt[i] is DateTime t && DateTime.UtcNow - t > TimeSpan.FromSeconds(2))
                    .ToArray();
            _table?.Touch();
        }
        Refresh();
        if (added) _ = Task.Delay(2100).ContinueWith(_ => Refresh());
    }

    private void InitWebView()
    {
        SetKeepScreenOn(true);
        _webView = new WebView(this);
        _webView.SetBackgroundColor(Color.Black);
        _webView.SetLayerType(LayerType.Hardware, null);
        _webView.OverScrollMode = OverScrollMode.Never;
        _webView.HapticFeedbackEnabled = true;
        var s = _webView.Settings;
        s.JavaScriptEnabled = true;
        s.DomStorageEnabled = true;
        s.MediaPlaybackRequiresUserGesture = false;
        s.CacheMode = CacheModes.Default;
        s.BuiltInZoomControls = false;
        s.DisplayZoomControls = false;
        s.UseWideViewPort = true;
        s.LoadWithOverviewMode = true;
        _webView.AddJavascriptInterface(new OpenMixJsBridge(this), "OMNative");
        _webView.SetWebViewClient(new OpenMixWebViewClient(this));
        _webView.SetWebChromeClient(new OpenMixWebChromeClient(this));
        SetContentView(_webView);
        _webView.LoadUrl($"http://127.0.0.1:{AndroidLocalServer.Port}/table.html");
    }

    private void StartBackgroundLoops(CancellationToken ct)
    {
        // 10 Hz rules + music director + walkthrough clock
        _ = Task.Run(async () =>
        {
            string lastMixState = "";
            long lastWalkHash = -1;
            while (!ct.IsCancellationRequested)
            {
                try
                {
                    if (_table != null)
                    {
                        _table.Tick();
                        if (_director != null && _mix != null)
                        {
                            bool playing = _table.Mode.Id == "mixplay";
                            _director.TempoCreep = _table.Mode.Id is not ("freestyle" or "doubleboard") && !playing;
                            _director.PinMaster = playing;
                            _director.SlotFxEnabled = _table.Mode.Id is not ("freestyle" or "doubleboard");
                            _server?.RestoreMixVolumesIfNeeded();
                            if (_table.Mode.Id != "lanes") _director.Finale = false;
                            var (inGame, progress) = _table.Crowd();
                            _director.SetGame(_table.Mode.Id, inGame, progress);
                            _director.Tick();
                            _table.MusicBpm = _mix.PlayBpm;

                            var now = JsonSerializer.Serialize(_director.State());
                            if (now != lastMixState) { lastMixState = now; _table.Touch(); }
                        }
                        if (_walkthrough != null)
                        {
                            _walkthrough.Tick();
                            if (_walkthrough.Active || lastWalkHash != 0)
                            {
                                var v = _walkthrough.View();
                                long h = JsonSerializer.Serialize(v).GetHashCode();
                                if (h != lastWalkHash)
                                {
                                    lastWalkHash = _walkthrough.Active ? h : 0;
                                    _table.Touch();
                                }
                            }
                        }
                    }
                    await Task.Delay(100, ct);
                }
                catch (global::System.OperationCanceledException) { break; }
                catch (Exception ex)
                {
                    Log.Warn(Tag, $"Clock tick error: {ex.Message}");
                    try { await Task.Delay(200, ct); } catch { break; }
                }
            }
        }, ct);
    }

    private async Task RunAudioLoopAsync(MixEngine mix, CancellationToken ct)
    {
        const int framesPerChunk = 256;
        const int sampleCount = framesPerChunk * 2;
        int minBytes = AudioTrack.GetMinBufferSize(mix.SampleRate, ChannelOut.Stereo, global::Android.Media.Encoding.Pcm16bit);
        int bufBytes = Math.Max(minBytes, sampleCount * sizeof(short) * 2);

        var attrs = new AudioAttributes.Builder().SetUsage(AudioUsageKind.Game)!.SetContentType(AudioContentType.Music)!.Build()!;
        var format = new AudioFormat.Builder().SetSampleRate(mix.SampleRate)!.SetChannelMask(ChannelOut.Stereo)!.SetEncoding(global::Android.Media.Encoding.Pcm16bit)!.Build()!;

        var trackBuilder = new AudioTrack.Builder()
            .SetAudioAttributes(attrs)!
            .SetAudioFormat(format)!
            .SetBufferSizeInBytes(bufBytes)!
            .SetTransferMode(AudioTrackMode.Stream)!;
        if (Build.VERSION.SdkInt >= BuildVersionCodes.O)
            trackBuilder.SetPerformanceMode(AudioTrackPerformanceMode.LowLatency);
        var track = trackBuilder.Build()!;

        lock (_audioLock) _audioTrack = track;
        mix.OutputLatency = (double)bufBytes / (mix.SampleRate * sizeof(short) * 2);
        if (!_audioPaused) track.Play();

        var floatBuf = new float[sampleCount];
        var pcmBuf = new short[sampleCount];

        try
        {
            while (!ct.IsCancellationRequested)
            {
                if (_audioPaused)
                {
                    await Task.Delay(30, ct);
                    continue;
                }
                try
                {
                    mix.Read(floatBuf, 0, sampleCount);
                    for (int i = 0; i < sampleCount; i++)
                        pcmBuf[i] = (short)(Math.Clamp(floatBuf[i], -1f, 1f) * short.MaxValue);
                    if (_audioPaused || ct.IsCancellationRequested) continue;
                    int written = track.Write(pcmBuf, 0, sampleCount);
                    if (written < 0)
                        await Task.Delay(30, ct);
                }
                catch (global::System.OperationCanceledException) { break; }
                catch (ObjectDisposedException) { break; }
                catch { try { await Task.Delay(30, ct); } catch { break; } }
            }
        }
        finally
        {
            StopAndReleaseAudioImmediate();
        }
    }

    public override void OnRequestPermissionsResult(int requestCode, string[] permissions, Permission[] grantResults)
    {
        base.OnRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == StoragePermRequest)
        {
            TryBootApp();
        }
        else if (requestCode == BtPermRequest)
        {
            bool btOk = Build.VERSION.SdkInt >= BuildVersionCodes.S
                ? CheckSelfPermission(global::Android.Manifest.Permission.BluetoothScan) == Permission.Granted
                  && CheckSelfPermission(global::Android.Manifest.Permission.BluetoothConnect) == Permission.Granted
                : CheckSelfPermission(global::Android.Manifest.Permission.AccessFineLocation) == Permission.Granted;
            if (btOk) _board?.StartScan();
            UpdateBoardBatteryNotification();
        }
    }

    protected override void OnDestroy()
    {
        _appCts?.Cancel();
        AutoDjMediaService.StopService(this);
        CancelBoardBatteryNotification();
        StopAndReleaseAudioImmediate();
        _lightsCts?.Cancel();
        try { _tvPresentation?.Dismiss(); _tvPresentation = null; } catch { }
        _server?.Dispose();
        try { _lights2Cts?.Cancel(); _board2?.Dispose(); _board2 = null; } catch { }
        _board?.Dispose();
        try { _webView?.Destroy(); } catch { }
        base.OnDestroy();
    }

    private sealed class OpenMixWebViewClient : WebViewClient
    {
        private readonly MainActivity _owner;
        public OpenMixWebViewClient(MainActivity owner) => _owner = owner;
        public override void OnPageFinished(WebView? view, string? url)
        {
            base.OnPageFinished(view, url);
            _owner.PushFlexModeToWeb();
            if (_owner._pendingOpenUpdates)
            {
                _owner._pendingOpenUpdates = false;
                view?.PostDelayed(() =>
                {
                    try { view.EvaluateJavascript("window.OMOpenUpdates && window.OMOpenUpdates();", null); } catch { }
                }, 650);
            }
        }
    }

    protected override void OnActivityResult(int requestCode, Result resultCode, Intent? data)
    {
        base.OnActivityResult(requestCode, resultCode, data);
        if (requestCode == FileChooserRequest && _fileChooserCallback != null)
        {
            global::Android.Net.Uri[]? results = null;
            if (resultCode == Result.Ok && data?.Data != null)
                results = new[] { data.Data };
            _fileChooserCallback.OnReceiveValue(results);
            _fileChooserCallback = null;
        }
    }

    private sealed class OpenMixWebChromeClient : WebChromeClient
    {
        private readonly MainActivity _owner;
        public OpenMixWebChromeClient(MainActivity owner) => _owner = owner;

        public override bool OnShowFileChooser(WebView? webView, IValueCallback? filePathCallback, FileChooserParams? fileChooserParams)
        {
            _owner._fileChooserCallback?.OnReceiveValue(null);
            _owner._fileChooserCallback = filePathCallback;
            try
            {
                var intent = new Intent(Intent.ActionGetContent);
                intent.AddCategory(Intent.CategoryOpenable);
                var accepts = fileChooserParams?.GetAcceptTypes();
                var mime = accepts != null && accepts.Length > 0 && !string.IsNullOrWhiteSpace(accepts[0]) ? accepts[0] : "*/*";
                if (mime.StartsWith(".")) mime = "*/*";
                intent.SetType(mime);
                _owner.StartActivityForResult(Intent.CreateChooser(intent, "Choose file"), FileChooserRequest);
                return true;
            }
            catch
            {
                _owner._fileChooserCallback = null;
                return false;
            }
        }

        public override bool OnConsoleMessage(ConsoleMessage? cm)
        {
            if (cm != null)
            {
                var msg = $"{cm.Message()} ({cm.SourceId()}:{cm.LineNumber()})";
                if (cm.InvokeMessageLevel() == ConsoleMessage.MessageLevel.Error) Log.Error(WebTag, msg);
                else if (cm.InvokeMessageLevel() == ConsoleMessage.MessageLevel.Warning) Log.Warn(WebTag, msg);
                else Log.Info(WebTag, msg);
            }
            return true;
        }
    }
}
