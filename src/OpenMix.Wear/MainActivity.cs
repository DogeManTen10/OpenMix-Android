using System.Globalization;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Android.App;
using Android.Content;
using Android.Content.PM;
using Android.Graphics;
using Android.Graphics.Drawables;
using Android.Hardware;
using Android.OS;
using Android.Text;
using Android.Util;
using Android.Views;
using Android.Widget;

namespace OpenMix.Wear;

[Activity(
    Label = "OpenMix",
    MainLauncher = true,
    Exported = true,
    LaunchMode = LaunchMode.SingleTop,
    ConfigurationChanges = ConfigChanges.Orientation | ConfigChanges.ScreenSize | ConfigChanges.SmallestScreenSize | ConfigChanges.ScreenLayout)]
public sealed class MainActivity : Activity, ISensorEventListener
{
    private const string Tag = "OpenMixWear";
    private const string PrefsName = "openmix_wear_prefs";
    private const string PrefHostKey = "phone_host";
    private const string PrefShakeKey = "shake_dropmix";
    private const string PrefUltraDimKey = "ultra_dim";
    private const string PrefLiveNotifKey = "live_notif";
    private const string PrefPcUpdateHostKey = "pc_update_host";
    private const string PrefWearBuildIdKey = "wear_apk_build_id";
    private const string WearUpdateInstallAction = "com.DogeManTen.OpenMixWear.UPDATE_INSTALL_RESULT";
    private const int DiscoveryPort = 5051;
    private const int DefaultHttpPort = 5050;
    private const int DefaultPcPort = 5080;
    private const float UltraDimBrightness = 0.01f;
    private const float LowDimBrightness = 0.12f;
    private const float ActiveBrightness = 0.36f;
    private const long IdleDimDelayMs = 3500;

    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromMilliseconds(2200) };
    private static readonly HttpClient ArtHttp = new() { Timeout = TimeSpan.FromSeconds(12) };
    private static readonly HttpClient UpdateHttp = new() { Timeout = TimeSpan.FromSeconds(60) };

    private readonly Handler _ui = new(Looper.MainLooper!);
    private readonly Dictionary<string, Bitmap> _artCache = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, Bitmap> _thumbCache = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _loadingArt = new(StringComparer.OrdinalIgnoreCase);

    private AodCardDeckView _deck = null!;
    private OfflineLibraryOverlay _offlineBrowser = null!;
    private CardDetailsOverlay _cardDetails = null!;
    private FullScreenArtOverlay _fullArt = null!;
    private WearLibraryStore _library = null!;
    private SensorManager? _sensorMgr;
    private Sensor? _accel;

    private string _host = "";
    private string _hostLabel = "Host";
    private bool _shakeEnabled = true;
    private bool _ultraDim = true;
    private bool _liveNotifEnabled = true;
    private bool _lowBatAlerted;
    private bool _librarySyncedThisSession;
    private volatile bool _artBulkSyncRunning;
    private volatile bool _allArtCached;
    private bool _manualLibraryOpen;
    private volatile bool _isActive;
    private volatile bool _isDiscovering;
    private volatile bool _isCheckingUpdate;
    private WearUpdateInstallReceiver? _updReceiver;
    private bool _connected;
    private bool _paused;
    private bool _allMuted;
    private string _modeTitle = "Freestyle";
    private int _consecutiveFailures;
    private long _lastAutoDiscoverMs;
    private Java.Lang.Runnable? _startupOfflineRunnable;

    // Shake-to-DropMix detector
    private long _firstJoltMs;
    private long _lastShakeFireMs;

    // Live board cards & focus tracking
    private List<BoardCardSlot> _boardCards = new();
    private BoardCardSlot? _lastCardFallback;
    private int _selectedPad = -1;
    private long _highestOrderSeen;
    private int _bpm = 128;
    private int _minBpm = 80;
    private int _maxBpm = 150;
    private string _keyText = "";
    private int _battery = -1;
    private Java.Lang.Runnable? _bpmCommitRunnable;

    // Crown accumulator & AOD brightness/clock timers
    private float _crownAccum;
    private bool _isDimmed = true;
    private int _shiftStep;
    private Java.Lang.Runnable? _pollRunnable;
    private Java.Lang.Runnable? _idleDimRunnable;
    private Java.Lang.Runnable? _clockRunnable;

    private float CurrentDimBrightness => _ultraDim ? UltraDimBrightness : LowDimBrightness;

    protected override void OnCreate(Bundle? savedInstanceState)
    {
        base.OnCreate(savedInstanceState);

        Window?.SetBackgroundDrawable(new ColorDrawable(Color.Black));
        Window?.AddFlags(WindowManagerFlags.KeepScreenOn);

        var prefs = GetSharedPreferences(PrefsName, FileCreationMode.Private);
        _host = prefs?.GetString(PrefHostKey, "") ?? "";
        _shakeEnabled = prefs?.GetBoolean(PrefShakeKey, true) ?? true;
        _ultraDim = prefs?.GetBoolean(PrefUltraDimKey, true) ?? true;
        _liveNotifEnabled = prefs?.GetBoolean(PrefLiveNotifKey, true) ?? true;

        RequestNotifPermissionIfNeeded();

        _library = new WearLibraryStore(this);
        _sensorMgr = (SensorManager?)GetSystemService(SensorService);
        _accel = _sensorMgr?.GetDefaultSensor(SensorType.Accelerometer);

        var root = new FrameLayout(this);
        root.SetBackgroundColor(Color.Black);

        _deck = new AodCardDeckView(this);
        _deck.UserInteracted += OnUserInteracted;
        _deck.HapticRequested += TriggerHaptic;
        _deck.CycleCardRequested += CycleSelectedCard;
        _deck.SingleTapCardDetailsRequested += OnOpenCardDetailsFromSlot;
        _deck.DoubleTapMuteRequested += OnDoubleTapMute;
        _deck.TripleTapSoloRequested += OnTripleTapSolo;
        _deck.VolumeChanged += OnVolumeChanged;
        _deck.BpmDialChanged += OnBpmDialChanged;
        _deck.LongPressMenuRequested += ShowQuickDjMenu;

        _offlineBrowser = new OfflineLibraryOverlay(this) { Visibility = ViewStates.Gone };
        _offlineBrowser.Bind(_library, GetThumbArtForOverlay);
        _offlineBrowser.CardSelected += OnOpenCardDetails;
        _offlineBrowser.CardArtExpandRequested += OnOpenFullScreenArt;
        _offlineBrowser.PlayMixOnPhoneRequested += OnPlayMixOnPhone;
        _offlineBrowser.ReconnectRequested += () => StartDiscoveryAsync(showFeedback: true, forceBroadcast: true, showPicker: true);
        _offlineBrowser.EnterIpRequested += ShowIpPrompt;
        _offlineBrowser.CheckUpdatesRequested += CheckForWearUpdatesAsync;
        _offlineBrowser.ReturnToLiveRequested += CloseOfflineBrowser;
        _offlineBrowser.HapticRequested += TriggerHaptic;

        _cardDetails = new CardDetailsOverlay(this) { Visibility = ViewStates.Gone };
        _cardDetails.CloseRequested += CloseCardDetails;
        _cardDetails.ExpandArtRequested += card => OnOpenFullScreenArt(card, null);
        _cardDetails.PlayCardOnBoardRequested += OnPlayCardOnBoard;

        _fullArt = new FullScreenArtOverlay(this) { Visibility = ViewStates.Gone };
        _fullArt.Bind(GetFullArtForOverlay);
        _fullArt.CloseRequested += CloseFullScreenArt;
        _fullArt.HapticRequested += TriggerHaptic;

        var full = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MatchParent, ViewGroup.LayoutParams.MatchParent);
        root.AddView(_deck, full);
        root.AddView(_offlineBrowser, full);
        root.AddView(_cardDetails, full);
        root.AddView(_fullArt, full);

        SetContentView(root);
        root.RequestFocus();

        _pollRunnable = new Java.Lang.Runnable(PollTick);
        _startupOfflineRunnable = new Java.Lang.Runnable(() =>
        {
            if (_isActive && !_connected)
                ShowOfflineBrowser(manual: false);
        });
        _idleDimRunnable = new Java.Lang.Runnable(() =>
        {
            if (!_isActive || _deck.IsDraggingVolume || IsAnyOverlayOpen()) return;
            _isDimmed = true;
            SetWindowBrightness(CurrentDimBrightness);
            UpdateClockAndDim();
        });
        _clockRunnable = new Java.Lang.Runnable(() =>
        {
            if (!_isActive) return;
            _shiftStep = (_shiftStep + 1) % 8;
            UpdateClockAndDim();
            _ui.PostDelayed(_clockRunnable!, 30000);
        });

        UpdateClockAndDim();
        SetWindowBrightness(CurrentDimBrightness);
    }

    protected override void OnResume()
    {
        base.OnResume();
        _isActive = true;
        WearLiveNotifService.MainActivityVisible = true;
        Window?.AddFlags(WindowManagerFlags.KeepScreenOn);

        if (_shakeEnabled && _accel != null)
            _sensorMgr?.RegisterListener(this, _accel, SensorDelay.Game);

        _isDimmed = true;
        SetWindowBrightness(CurrentDimBrightness);
        UpdateClockAndDim();

        if (string.IsNullOrWhiteSpace(_host))
        {
            StartDiscoveryAsync(showFeedback: false);
            if (_library.HasData) ShowOfflineBrowser(manual: false);
        }
        else
        {
            FetchStatusAsync();
            _ui.RemoveCallbacks(_startupOfflineRunnable!);
            _ui.PostDelayed(_startupOfflineRunnable!, 2400);
        }

        _ui.RemoveCallbacks(_pollRunnable!);
        _ui.PostDelayed(_pollRunnable!, 850);
        _ui.RemoveCallbacks(_clockRunnable!);
        _ui.PostDelayed(_clockRunnable!, 15000);
    }

    protected override void OnPause()
    {
        _isActive = false;
        WearLiveNotifService.MainActivityVisible = false;
        _sensorMgr?.UnregisterListener(this);
        _ui.RemoveCallbacks(_pollRunnable!);
        _ui.RemoveCallbacks(_idleDimRunnable!);
        _ui.RemoveCallbacks(_clockRunnable!);
        _ui.RemoveCallbacks(_startupOfflineRunnable!);
        SetWindowBrightness(-1f);
        base.OnPause();
    }

    protected override void OnDestroy()
    {
        try
        {
            if (_updReceiver != null)
            {
                UnregisterReceiver(_updReceiver);
                _updReceiver = null;
            }
        }
        catch { }
        base.OnDestroy();
    }

    public override bool OnKeyDown(Keycode keyCode, KeyEvent? e)
    {
        if (keyCode == Keycode.Back)
        {
            if (_fullArt.Visibility == ViewStates.Visible)
            {
                CloseFullScreenArt();
                return true;
            }
            if (_cardDetails.Visibility == ViewStates.Visible)
            {
                CloseCardDetails();
                return true;
            }
            if (_offlineBrowser.Visibility == ViewStates.Visible)
            {
                if (_offlineBrowser.HandleBack()) return true;
                if (_connected)
                {
                    CloseOfflineBrowser();
                    return true;
                }
            }
        }
        return base.OnKeyDown(keyCode, e);
    }

    public void OnAccuracyChanged(Sensor? sensor, SensorStatus accuracy) { }

    public void OnSensorChanged(SensorEvent? e)
    {
        if (!_shakeEnabled || !_connected || e?.Values == null || e.Values.Count < 3) return;
        float x = e.Values[0], y = e.Values[1], z = e.Values[2];
        float gForce = MathF.Sqrt(x * x + y * y + z * z) / SensorManager.GravityEarth;
        if (gForce < 2.55f) return;

        long now = SystemClock.ElapsedRealtime();
        if (now - _lastShakeFireMs < 2200) return;

        if (now - _firstJoltMs <= 460 && now - _firstJoltMs >= 70)
        {
            _firstJoltMs = 0;
            _lastShakeFireMs = now;
            RunOnUiThread(() =>
            {
                OnUserInteracted();
                TriggerHaptic("heavy");
                _deck.ShowFlash("DROPMIX!", StemColors.Purple);
                SendActionAsync("{\"action\":\"dropmix\"}");
            });
        }
        else
        {
            _firstJoltMs = now;
        }
    }

    public override bool OnGenericMotionEvent(MotionEvent? e)
    {
        if (e != null && e.Action == MotionEventActions.Scroll && e.IsFromSource(InputSourceType.RotaryEncoder))
        {
            float delta = -e.GetAxisValue(Android.Views.Axis.Scroll);
            if (Math.Abs(delta) > 0.001f)
            {
                if (_fullArt.Visibility == ViewStates.Visible)
                {
                    _crownAccum += delta;
                    if (Math.Abs(_crownAccum) >= 0.65f)
                    {
                        int dir = _crownAccum > 0 ? 1 : -1;
                        _crownAccum = 0f;
                        _fullArt.StepGallery(dir);
                    }
                    return true;
                }
                if (_cardDetails.Visibility == ViewStates.Visible)
                {
                    _cardDetails.ScrollByCrown(delta);
                    return true;
                }
                if (_offlineBrowser.Visibility == ViewStates.Visible)
                {
                    _offlineBrowser.ScrollByCrown(delta);
                    return true;
                }
                OnUserInteracted();
                if (_deck.IsInBpmDialMode)
                {
                    _crownAccum += delta;
                    int step = (int)Math.Truncate(_crownAccum * 1.4f);
                    if (step != 0)
                    {
                        _crownAccum = 0f;
                        _deck.StepDialBpm(step);
                    }
                    return true;
                }
                _crownAccum += delta;
                if (Math.Abs(_crownAccum) >= 0.65f)
                {
                    int dir = _crownAccum > 0 ? 1 : -1;
                    _crownAccum = 0f;
                    CycleSelectedCard(dir);
                }
                return true;
            }
        }
        return base.OnGenericMotionEvent(e);
    }

    private bool IsAnyOverlayOpen() =>
        _fullArt.Visibility == ViewStates.Visible ||
        _cardDetails.Visibility == ViewStates.Visible ||
        _offlineBrowser.Visibility == ViewStates.Visible;

    private Bitmap? GetThumbArtForOverlay(string imageName)
    {
        if (string.IsNullOrWhiteSpace(imageName)) return null;
        if (_thumbCache.TryGetValue(imageName, out var mem) && !mem.IsRecycled) return mem;
        var disk = _library.LoadDiskBitmap(imageName, sampleSize: 2);
        if (disk != null)
        {
            if (_thumbCache.Count >= 90)
            {
                var first = _thumbCache.Keys.FirstOrDefault();
                if (first != null)
                {
                    try { _thumbCache[first].Recycle(); } catch { }
                    _thumbCache.Remove(first);
                }
            }
            _thumbCache[imageName] = disk;
            return disk;
        }
        if (_connected) EnsureArtLoaded(imageName);
        return null;
    }

    private Bitmap? GetFullArtForOverlay(string imageName)
    {
        if (string.IsNullOrWhiteSpace(imageName)) return null;
        if (_artCache.TryGetValue(imageName, out var mem) && !mem.IsRecycled) return mem;
        var disk = _library.LoadDiskBitmap(imageName, sampleSize: 1);
        if (disk != null)
        {
            CacheFullArtInRam(imageName, disk);
            return disk;
        }
        if (_connected) EnsureArtLoaded(imageName);
        return null;
    }

    private void CacheFullArtInRam(string imageName, Bitmap bmp)
    {
        if (_artCache.Count >= 18)
        {
            var activeImgs = new HashSet<string>(_boardCards.Select(c => c.Image), StringComparer.OrdinalIgnoreCase);
            var evict = _artCache.Keys.FirstOrDefault(k =>
                !activeImgs.Contains(k) && k != _cardDetails.CurrentImage && k != _fullArt.CurrentImage);
            if (evict != null)
            {
                try { _artCache[evict].Recycle(); } catch { }
                _artCache.Remove(evict);
            }
        }
        _artCache[imageName] = bmp;
    }

    private void OnOpenFullScreenArt(WearCardMeta card, List<WearCardMeta>? gallery)
    {
        _ui.RemoveCallbacks(_idleDimRunnable!);
        SetWindowBrightness(-1f);
        _fullArt.Show(card, gallery);
    }

    private void CloseFullScreenArt()
    {
        _fullArt.Visibility = ViewStates.Gone;
        if (!IsAnyOverlayOpen()) OnUserInteracted();
    }

    private void OnOpenCardDetailsFromSlot(BoardCardSlot slot)
    {
        OnOpenCardDetails(WearCardMeta.FromSlot(slot));
    }

    private void OnOpenCardDetails(WearCardMeta meta)
    {
        _ui.RemoveCallbacks(_idleDimRunnable!);
        SetWindowBrightness(-1f);
        var bmp = GetFullArtForOverlay(meta.Image);
        _cardDetails.ShowCard(meta, bmp, canPlayOnPhone: _connected);
    }

    private void OnPlayMixOnPhone(WearSavedMix mix)
    {
        if (!_connected || string.IsNullOrWhiteSpace(_host) || string.IsNullOrWhiteSpace(mix.Id)) return;
        var host = _host;
        var payload = JsonSerializer.Serialize(new { id = mix.Id });
        _cardDetails.Visibility = ViewStates.Gone;
        CloseOfflineBrowser();
        _deck.ShowFlash($"▶ {mix.Name}", StemColors.Green);

        _ = Task.Run(async () =>
        {
            try
            {
                using var content = new StringContent(payload, Encoding.UTF8, "application/json");
                await Http.PostAsync($"http://{host}/api/mixes/play", content);
                FetchStatusAsync();
            }
            catch { }
        });
    }

    private void OnPlayCardOnBoard(WearCardMeta card)
    {
        if (!_connected || string.IsNullOrWhiteSpace(_host) || string.IsNullOrWhiteSpace(card.Cid)) return;
        int pad = PickBestPadForCard(card.Type);
        var host = _host;
        var payload = JsonSerializer.Serialize(new { cid = card.Cid, pad });

        TriggerHaptic("heavy");
        _cardDetails.Visibility = ViewStates.Gone;
        _offlineBrowser.Visibility = ViewStates.Gone;
        _manualLibraryOpen = false;
        OnUserInteracted();
        _deck.ShowFlash($"▶ SLOT {pad + 1}", StemColors.ForType(card.Type));

        _ = Task.Run(async () =>
        {
            try
            {
                using var content = new StringContent(payload, Encoding.UTF8, "application/json");
                await Http.PostAsync($"http://{host}/api/digital/play", content);
                FetchStatusAsync();
            }
            catch { }
        });
    }

    private int PickBestPadForCard(string type)
    {
        var occupied = new HashSet<int>(_boardCards.Select(c => c.Pad));
        int[] prefs = (type ?? "").ToLowerInvariant() switch
        {
            "lead" => new[] { 0 },
            "loop" => new[] { 1, 2, 0 },
            "beat" => new[] { 3, 2, 4 },
            "bass" => new[] { 4 },
            "fx" => new[] { 2, 0, 1, 3, 4 },
            _ => new[] { 0, 2, 4, 1, 3 } // Wild prefers dual-color slots first
        };
        foreach (int p in prefs)
            if (!occupied.Contains(p)) return p;
        return prefs[0];
    }

    private void CloseCardDetails()
    {
        TriggerHaptic("tick");
        _cardDetails.Visibility = ViewStates.Gone;
        if (_offlineBrowser.Visibility != ViewStates.Visible && _fullArt.Visibility != ViewStates.Visible)
            OnUserInteracted();
    }

    private void ShowOfflineBrowser(bool manual)
    {
        _manualLibraryOpen = manual;
        _ui.RemoveCallbacks(_idleDimRunnable!);
        SetWindowBrightness(-1f);
        _offlineBrowser.SetConnected(_connected);
        _offlineBrowser.Render();
        if (manual) _offlineBrowser.AnimateSlideIn();
        else _offlineBrowser.Visibility = ViewStates.Visible;
    }

    private void CloseOfflineBrowser()
    {
        _manualLibraryOpen = false;
        _offlineBrowser.Visibility = ViewStates.Gone;
        OnUserInteracted();
    }

    private void SyncLibraryOnceAsync()
    {
        if (string.IsNullOrWhiteSpace(_host)) return;
        var host = _host;

        if (!_librarySyncedThisSession)
        {
            _librarySyncedThisSession = true;
            _ = Task.Run(async () =>
            {
                try
                {
                    var json = await Http.GetStringAsync($"http://{host}/api/wear/library");
                    if (_library.SaveAndParse(json))
                        RunOnUiThread(() => _offlineBrowser.RefreshIfVisible());
                    StartBulkArtCacheAsync(host);
                }
                catch (Exception ex)
                {
                    _librarySyncedThisSession = false;
                    Log.Warn(Tag, "Library sync failed: " + ex.Message);
                }
            });
        }
        else if (!_allArtCached && !_artBulkSyncRunning)
        {
            StartBulkArtCacheAsync(host);
        }
    }

    private void StartBulkArtCacheAsync(string host)
    {
        if (_artBulkSyncRunning || _allArtCached || string.IsNullOrWhiteSpace(host)) return;
        _artBulkSyncRunning = true;

        _ = Task.Run(async () =>
        {
            try
            {
                var all = _library.GetAllUniqueImages();
                var missing = all.Where(img => !_library.HasDiskArt(img)).ToList();
                if (missing.Count == 0)
                {
                    _allArtCached = true;
                    RunOnUiThread(() => _offlineBrowser.SetSyncProgress(null));
                    return;
                }

                int total = all.Count;
                int done = total - missing.Count;
                RunOnUiThread(() => _offlineBrowser.SetSyncProgress($"CACHING HD ART {done}/{total}…"));

                using var sem = new SemaphoreSlim(4);
                int completedSinceRefresh = 0;
                var tasks = missing.Select(async img =>
                {
                    await sem.WaitAsync();
                    try
                    {
                        if (!_isActive || !_connected) return;
                        var bytes = await ArtHttp.GetByteArrayAsync($"http://{host}/art/{Uri.EscapeDataString(img)}?q=hd");
                        _library.SaveDiskArt(img, bytes);
                        int cur = Interlocked.Increment(ref done);
                        int batch = Interlocked.Increment(ref completedSinceRefresh);
                        if (batch % 12 == 0 || cur == total)
                        {
                            RunOnUiThread(() =>
                            {
                                _offlineBrowser.SetSyncProgress(cur < total ? $"CACHING HD ART {cur}/{total}…" : null);
                                _offlineBrowser.RefreshIfVisible();
                            });
                        }
                    }
                    catch { }
                    finally
                    {
                        sem.Release();
                    }
                }).ToArray();

                await Task.WhenAll(tasks);

                bool finishedAll = all.All(img => _library.HasDiskArt(img));
                _allArtCached = finishedAll;
                RunOnUiThread(() =>
                {
                    _offlineBrowser.SetSyncProgress(null);
                    _offlineBrowser.RefreshIfVisible();
                });
            }
            catch { }
            finally
            {
                _artBulkSyncRunning = false;
            }
        });
    }

    private void OnUserInteracted()
    {
        if (IsAnyOverlayOpen()) return;
        if (_isDimmed)
        {
            _isDimmed = false;
            SetWindowBrightness(ActiveBrightness);
            UpdateClockAndDim();
        }
        _ui.RemoveCallbacks(_idleDimRunnable!);
        _ui.PostDelayed(_idleDimRunnable!, IdleDimDelayMs);
    }

    private void UpdateClockAndDim()
    {
        string clock = DateTime.Now.ToString("h:mm");
        int s = (int)Math.Round(2f * (Resources?.DisplayMetrics?.Density ?? 2f));
        int[] sx = { 0, s, s, 0, -s, -s, 0, s };
        int[] sy = { 0, 0, s, s, s, 0, -s, -s };
        _deck.UpdateClockAndDim(clock, _isDimmed, _ultraDim, sx[_shiftStep], sy[_shiftStep]);
    }

    private void SetWindowBrightness(float level)
    {
        RunOnUiThread(() =>
        {
            try
            {
                var lp = Window?.Attributes;
                if (lp != null)
                {
                    lp.ScreenBrightness = level;
                    Window!.Attributes = lp;
                }
            }
            catch { }
        });
    }

    private void CycleSelectedCard(int dir)
    {
        if (_boardCards.Count <= 1) return;
        int idx = GetSelectedIndex();
        int next = (idx + dir + _boardCards.Count) % _boardCards.Count;
        _selectedPad = _boardCards[next].Pad;
        TriggerHaptic("tick");
        _deck.TriggerSwitchAnimation(dir);
        RefreshDeckView();
    }

    private int GetSelectedIndex()
    {
        if (_boardCards.Count == 0) return -1;
        for (int i = 0; i < _boardCards.Count; i++)
            if (_boardCards[i].Pad == _selectedPad) return i;
        return 0;
    }

    private void RefreshDeckView()
    {
        int idx = GetSelectedIndex();
        BoardCardSlot? shown = idx >= 0 ? _boardCards[idx] : _lastCardFallback;
        Bitmap? art = null;
        if (shown != null && !string.IsNullOrWhiteSpace(shown.Image))
        {
            if (_artCache.TryGetValue(shown.Image, out var cached) && !cached.IsRecycled)
                art = cached;
            else
                EnsureArtLoaded(shown.Image);
        }
        _deck.UpdateState(_boardCards, Math.Max(0, idx), shown, art, _connected, _paused, _bpm, _minBpm, _maxBpm, _keyText, _battery);
    }

    private void OnBpmDialChanged(int targetBpm)
    {
        _bpm = targetBpm;
        if (_bpmCommitRunnable != null) _ui.RemoveCallbacks(_bpmCommitRunnable);
        _bpmCommitRunnable = new Java.Lang.Runnable(() =>
            SendActionAsync($"{{\"action\":\"bpm\",\"value\":{targetBpm}}}"));
        _ui.PostDelayed(_bpmCommitRunnable, 140);
    }

    private void RequestNotifPermissionIfNeeded()
    {
        try
        {
            if (OperatingSystem.IsAndroidVersionAtLeast(33) &&
                CheckSelfPermission(Android.Manifest.Permission.PostNotifications) != Permission.Granted)
            {
                RequestPermissions(new[] { Android.Manifest.Permission.PostNotifications }, 101);
            }
        }
        catch { }
    }

    private void SyncLiveClockNotification()
    {
        if (!_liveNotifEnabled || !_connected || string.IsNullOrWhiteSpace(_host))
        {
            StopLiveClockNotification();
            return;
        }

        try
        {
            var last = _lastCardFallback;
            // Prefer the most recently placed card on the board if available
            BoardCardSlot? newest = null;
            foreach (var c in _boardCards)
                if (newest == null || c.Order > newest.Order) newest = c;
            var display = newest ?? last;

            var intent = new Intent(this, typeof(WearLiveNotifService));
            intent.SetAction(WearLiveNotifService.ActionSync);
            intent.PutExtra("host", _host);
            intent.PutExtra("song", display?.Name ?? "");
            intent.PutExtra("artist", display?.Artist ?? "");
            intent.PutExtra("type", display?.Type ?? "");
            intent.PutExtra("image", display?.Image ?? "");
            intent.PutExtra("modeTitle", _modeTitle);
            intent.PutExtra("bpm", _bpm);
            intent.PutExtra("muted", _allMuted);
            StartForegroundService(intent);
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, "SyncLiveClockNotification failed: " + ex.Message);
        }
    }

    private void StopLiveClockNotification()
    {
        try
        {
            var intent = new Intent(this, typeof(WearLiveNotifService));
            intent.SetAction(WearLiveNotifService.ActionStop);
            StartService(intent);
        }
        catch { }
    }

    private void OnDoubleTapMute(int pad, int? part)
    {
        string json = part is int p
            ? $"{{\"action\":\"muteslot\",\"slot\":{pad},\"part\":{p}}}"
            : $"{{\"action\":\"muteslot\",\"slot\":{pad}}}";
        SendActionAsync(json);
    }

    private void OnTripleTapSolo(int pad)
    {
        SendActionAsync($"{{\"action\":\"soloslot\",\"slot\":{pad}}}", showMessage: true, flashColor: StemColors.Yellow);
    }

    private void OnVolumeChanged(int pad, int? part, double level)
    {
        string val = Math.Clamp(level, 0.0, 1.0).ToString("0.###", CultureInfo.InvariantCulture);
        string json = part is int p
            ? $"{{\"action\":\"slotvol\",\"slot\":{pad},\"part\":{p},\"value\":{val}}}"
            : $"{{\"action\":\"slotvol\",\"slot\":{pad},\"value\":{val}}}";
        SendActionAsync(json);
    }

    private void ShowQuickDjMenu()
    {
        var items = new[]
        {
            "⚡ DropMix Transition",
            "🎵 Crown BPM Dial",
            "📚 Mixes & Collection",
            "🔊 Reset All (0 dB)",
            "🎲 Surprise Mix",
            _paused ? "▶ Resume Mix" : "⏸ Pause Mix",
            _liveNotifEnabled ? "🔔 Clock Notif: ON" : "🔔 Clock Notif: OFF",
            _shakeEnabled ? "✨ Shake DropMix: ON" : "✨ Shake DropMix: OFF",
            _ultraDim ? "🌙 AOD Dim: ULTRA" : "🌙 AOD Dim: LOW",
            "📺 Switch TV / Phone",
            "⌨️ Enter TV / Phone IP",
            "⬇ Check for Updates",
            "❓ Gestures Guide"
        };

        string hostShort = string.IsNullOrWhiteSpace(_host) ? "OpenMix" : $"{_hostLabel} · {_host.Replace($":{DefaultHttpPort}", "")}";
        new AlertDialog.Builder(this)
            .SetTitle(hostShort)
            ?.SetItems(items, (_, args) =>
            {
                TriggerHaptic("tap");
                switch (args.Which)
                {
                    case 0:
                        TriggerHaptic("heavy");
                        _deck.ShowFlash("DROPMIX!", StemColors.Purple);
                        SendActionAsync("{\"action\":\"dropmix\"}");
                        break;
                    case 1:
                        OnUserInteracted();
                        _deck.EnterBpmDialMode();
                        break;
                    case 2:
                        ShowOfflineBrowser(manual: true);
                        break;
                    case 3:
                        _deck.ShowFlash("ALL 0 dB", StemColors.Green);
                        SendActionAsync("{\"action\":\"unmuteall\"}");
                        break;
                    case 4:
                        TriggerHaptic("heavy");
                        _deck.ShowFlash("SURPRISE MIX!", StemColors.Yellow);
                        SendActionAsync("{\"action\":\"surprise\"}");
                        break;
                    case 5:
                        SendActionAsync("{\"action\":\"pause\"}", showMessage: true, flashColor: StemColors.Cyan);
                        break;
                    case 6:
                        SetLiveNotifEnabled(!_liveNotifEnabled);
                        _deck.ShowFlash(_liveNotifEnabled ? "NOTIF: ON" : "NOTIF: OFF", StemColors.Cyan);
                        break;
                    case 7:
                        SetShakeEnabled(!_shakeEnabled);
                        _deck.ShowFlash(_shakeEnabled ? "SHAKE: ON" : "SHAKE: OFF", StemColors.Cyan);
                        break;
                    case 8:
                        SetUltraDim(!_ultraDim);
                        _deck.ShowFlash(_ultraDim ? "DIM: ULTRA" : "DIM: LOW", StemColors.Cyan);
                        break;
                    case 9:
                        StartDiscoveryAsync(showFeedback: true, forceBroadcast: true, showPicker: true);
                        break;
                    case 10:
                        ShowIpPrompt();
                        break;
                    case 11:
                        CheckForWearUpdatesAsync();
                        break;
                    case 12:
                        ShowGesturesGuide();
                        break;
                }
            })
            ?.Show();
    }

    private sealed record WearUpdateInfo(string Host, bool ApkAvailable, string Version, string BuildId, double SizeMb, string ApkUrl, string UpdatedText);

    private void CheckForWearUpdatesAsync()
    {
        if (_isCheckingUpdate) return;
        _isCheckingUpdate = true;
        OnUserInteracted();
        _deck.ShowFlash("CHECKING UPDATES…", StemColors.Cyan);
        _offlineBrowser.SetSyncProgress("CHECKING FOR UPDATES…");

        _ = Task.Run(async () =>
        {
            try
            {
                var info = await FindWearUpdateServerAsync();
                RunOnUiThread(() =>
                {
                    _offlineBrowser.SetSyncProgress(null);
                    if (info == null)
                    {
                        _deck.ShowFlash("PC NOT FOUND", StemColors.Red);
                        new AlertDialog.Builder(this)
                            .SetTitle("Check for Updates")
                            ?.SetMessage("Could not reach OpenMix PC on Wi-Fi.\nMake sure OpenMix is running on your PC on the same network.")
                            ?.SetPositiveButton("OK", (_, _) => { })
                            ?.Show();
                        return;
                    }
                    if (!info.ApkAvailable || string.IsNullOrWhiteSpace(info.ApkUrl))
                    {
                        new AlertDialog.Builder(this)
                            .SetTitle("Check for Updates")
                            ?.SetMessage($"Connected to PC ({info.Host}), but no Wear OS APK is staged yet.")
                            ?.SetPositiveButton("OK", (_, _) => { })
                            ?.Show();
                        return;
                    }

                    var prefs = GetSharedPreferences(PrefsName, FileCreationMode.Private);
                    string installedId = prefs?.GetString(PrefWearBuildIdKey, "") ?? "";
                    bool isNewer = !string.Equals(installedId, info.BuildId, StringComparison.OrdinalIgnoreCase);

                    string title = isNewer ? "Update Available!" : "Up to Date";
                    string msg = isNewer
                        ? $"OpenMix Wear v{info.Version}\nSize: {info.SizeMb:0.0} MB\nPC: {info.Host}\n{info.UpdatedText}"
                        : $"OpenMix Wear v{info.Version} is already up to date ({info.SizeMb:0.0} MB).";

                    new AlertDialog.Builder(this)
                        .SetTitle(title)
                        ?.SetMessage(msg)
                        ?.SetPositiveButton(isNewer ? "INSTALL UPDATE" : "REINSTALL", (_, _) =>
                        {
                            DownloadAndInstallWearApkAsync(info);
                        })
                        ?.SetNegativeButton("CLOSE", (_, _) => { })
                        ?.Show();
                });
            }
            catch (Exception ex)
            {
                RunOnUiThread(() =>
                {
                    _offlineBrowser.SetSyncProgress(null);
                    _deck.ShowFlash("UPDATE ERROR", StemColors.Red);
                    Log.Warn(Tag, "Wear update check failed: " + ex.Message);
                });
            }
            finally
            {
                _isCheckingUpdate = false;
            }
        });
    }

    private async Task<WearUpdateInfo?> ProbeWearUpdateHostAsync(string host, int timeoutMs = 1500)
    {
        if (string.IsNullOrWhiteSpace(host)) return null;
        try
        {
            using var cts = new CancellationTokenSource(timeoutMs);
            using var resp = await Http.GetAsync($"http://{host}/api/update/wear/info", cts.Token);
            if (!resp.IsSuccessStatusCode) return null;
            var json = await resp.Content.ReadAsStringAsync(cts.Token);
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            bool avail = root.TryGetProperty("apkAvailable", out var av) && av.ValueKind == JsonValueKind.True;
            string ver = root.TryGetProperty("apkVersion", out var ve) ? (ve.GetString() ?? "1.1") : "1.1";
            string bid = root.TryGetProperty("apkBuildId", out var be) ? (be.GetString() ?? "") : "";
            double mb = root.TryGetProperty("apkSizeMb", out var se) && se.ValueKind == JsonValueKind.Number ? se.GetDouble() : 0;
            string url = $"http://{host}/api/update/wear/apk";
            string updTxt = "";
            if (root.TryGetProperty("apkUpdatedUtc", out var ue) && ue.ValueKind == JsonValueKind.String && DateTime.TryParse(ue.GetString(), out var dt))
                updTxt = "Built " + dt.ToLocalTime().ToString("MMM d, h:mm tt");
            try { GetSharedPreferences(PrefsName, FileCreationMode.Private)?.Edit()?.PutString(PrefPcUpdateHostKey, host)?.Apply(); } catch { }
            return new WearUpdateInfo(host, avail, ver, bid, mb, url, updTxt);
        }
        catch { return null; }
    }

    private async Task<WearUpdateInfo?> FindWearUpdateServerAsync()
    {
        var prefs = GetSharedPreferences(PrefsName, FileCreationMode.Private);
        string savedPc = prefs?.GetString(PrefPcUpdateHostKey, "") ?? "";

        // 1. Try saved PC host & current host first
        foreach (var cand in new[] { savedPc, _host }.Where(x => !string.IsNullOrWhiteSpace(x)).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            var hit = await ProbeWearUpdateHostAsync(cand, 1400);
            if (hit != null) return hit;
        }

        // 2. UDP discovery broadcast (5051) — PC responds with its IP + port 5080
        var udpCands = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            using var udp = new UdpClient();
            udp.EnableBroadcast = true;
            var payload = Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");
            var targets = new List<IPEndPoint>();
            foreach (var bc in GetSubnetBroadcasts()) targets.Add(new(bc, DiscoveryPort));
            targets.Add(new(IPAddress.Broadcast, DiscoveryPort));
            foreach (var ep in targets) { try { await udp.SendAsync(payload, payload.Length, ep); } catch { } }

            var deadline = DateTime.UtcNow.AddMilliseconds(900);
            while (DateTime.UtcNow < deadline)
            {
                try
                {
                    using var cts = new CancellationTokenSource(240);
                    var recv = await udp.ReceiveAsync(cts.Token);
                    using var doc = JsonDocument.Parse(Encoding.UTF8.GetString(recv.Buffer));
                    if (doc.RootElement.TryGetProperty("ip", out var ipEl))
                    {
                        var ip = ipEl.GetString() ?? recv.RemoteEndPoint.Address.ToString();
                        int port = doc.RootElement.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : DefaultPcPort;
                        udpCands.Add($"{ip}:{port}");
                        if (port != DefaultPcPort) udpCands.Add($"{ip}:{DefaultPcPort}");
                    }
                }
                catch { break; }
            }
        }
        catch { }

        foreach (var cand in udpCands)
        {
            var hit = await ProbeWearUpdateHostAsync(cand, 1400);
            if (hit != null) return hit;
        }

        // 3. Fast LAN TCP :5080 sweep (handles Wear OS Bluetooth proxy where UDP broadcast does not cross!)
        var localIps = GetLocalLanIps();
        var prefixes = new List<string>();
        void AddPrefix(string? p) { if (!string.IsNullOrWhiteSpace(p) && !prefixes.Contains(p)) prefixes.Add(p); }
        foreach (var lip in localIps)
        {
            var p = ExtractSubnetPrefix(lip);
            if (p != null && !IsWearProxySubnet(p)) AddPrefix(p);
        }
        var sp1 = ExtractSubnetPrefix(savedPc); if (sp1 != null && !IsWearProxySubnet(sp1)) AddPrefix(sp1);
        var sp2 = ExtractSubnetPrefix(_host); if (sp2 != null && !IsWearProxySubnet(sp2)) AddPrefix(sp2);
        AddPrefix("192.168.1.");
        AddPrefix("192.168.0.");
        AddPrefix("10.0.0.");

        WearUpdateInfo? found = null;
        foreach (var prefix in prefixes)
        {
            if (found != null) break;
            using var sweepCts = new CancellationTokenSource(3200);
            using var gate = new SemaphoreSlim(64);
            var tasks = new List<Task>();
            for (int last = 1; last <= 254; last++)
            {
                string ip = prefix + last;
                if (localIps.Contains(ip)) continue;
                tasks.Add(Task.Run(async () =>
                {
                    try
                    {
                        await gate.WaitAsync(sweepCts.Token);
                        try
                        {
                            if (found != null) return;
                            using var tcp = new TcpClient();
                            using var connCts = CancellationTokenSource.CreateLinkedTokenSource(sweepCts.Token);
                            connCts.CancelAfter(700);
                            await tcp.ConnectAsync(ip, DefaultPcPort, connCts.Token);
                            var hit = await ProbeWearUpdateHostAsync($"{ip}:{DefaultPcPort}", 1200);
                            if (hit != null)
                            {
                                found = hit;
                                sweepCts.Cancel();
                            }
                        }
                        finally { gate.Release(); }
                    }
                    catch { }
                }));
            }
            try { await Task.WhenAll(tasks); } catch { }
        }
        return found;
    }

    private void DownloadAndInstallWearApkAsync(WearUpdateInfo info)
    {
        if (OperatingSystem.IsAndroidVersionAtLeast(26) && !(PackageManager?.CanRequestPackageInstalls() ?? true))
        {
            new AlertDialog.Builder(this)
                .SetTitle("Allow App Installs")
                ?.SetMessage("Enable 'Allow from this source' for OpenMix so the watch can install updates, then tap Check for Updates again.")
                ?.SetPositiveButton("OPEN SETTINGS", (_, _) =>
                {
                    try
                    {
                        var intent = new Intent(Android.Provider.Settings.ActionManageUnknownAppSources,
                            Android.Net.Uri.Parse($"package:{PackageName}"));
                        StartActivity(intent);
                    }
                    catch { }
                })
                ?.SetNegativeButton("CANCEL", (_, _) => { })
                ?.Show();
            return;
        }

        _deck.ShowFlash("DOWNLOADING…", StemColors.Cyan);
        _offlineBrowser.SetSyncProgress("DOWNLOADING UPDATE…");

        _ = Task.Run(async () =>
        {
            try
            {
                string apkPath = System.IO.Path.Combine(CacheDir?.AbsolutePath ?? "/data/local/tmp", "openmix_wear_update.apk");
                using var resp = await UpdateHttp.GetAsync(info.ApkUrl, HttpCompletionOption.ResponseHeadersRead);
                resp.EnsureSuccessStatusCode();
                long total = resp.Content.Headers.ContentLength ?? -1;
                using (var src = await resp.Content.ReadAsStreamAsync())
                using (var dst = File.Create(apkPath))
                {
                    var buf = new byte[32768];
                    long readTotal = 0;
                    int lastPct = -1;
                    int n;
                    while ((n = await src.ReadAsync(buf, 0, buf.Length)) > 0)
                    {
                        await dst.WriteAsync(buf, 0, n);
                        readTotal += n;
                        if (total > 0)
                        {
                            int pct = (int)Math.Clamp(readTotal * 100 / total, 0, 99);
                            if (pct != lastPct && (pct % 10 == 0 || pct == 99))
                            {
                                lastPct = pct;
                                RunOnUiThread(() =>
                                {
                                    _deck.ShowFlash($"UPDATING {pct}%", StemColors.Cyan);
                                    _offlineBrowser.SetSyncProgress($"DOWNLOADING {pct}%…");
                                });
                            }
                        }
                    }
                }

                try { GetSharedPreferences(PrefsName, FileCreationMode.Private)?.Edit()?.PutString(PrefWearBuildIdKey, info.BuildId)?.Apply(); } catch { }

                RunOnUiThread(() =>
                {
                    _deck.ShowFlash("INSTALLING…", StemColors.Green);
                    _offlineBrowser.SetSyncProgress("INSTALLING UPDATE…");
                });

                if (_updReceiver == null)
                {
                    _updReceiver = new WearUpdateInstallReceiver(this);
                    var filter = new IntentFilter(WearUpdateInstallAction);
                    if (OperatingSystem.IsAndroidVersionAtLeast(33))
                        RegisterReceiver(_updReceiver, filter, ReceiverFlags.NotExported);
                    else
                        RegisterReceiver(_updReceiver, filter);
                }

                var installer = PackageManager!.PackageInstaller;
                var sessionParams = new PackageInstaller.SessionParams(PackageInstallMode.FullInstall);
                long apkLen = new FileInfo(apkPath).Length;
                sessionParams.SetSize(apkLen);
                int sessionId = installer.CreateSession(sessionParams);
                using (var session = installer.OpenSession(sessionId))
                {
                    using (var outStream = session.OpenWrite("openmix_wear_update.apk", 0, apkLen))
                    using (var inStream = File.OpenRead(apkPath))
                    {
                        await inStream.CopyToAsync(outStream, 65536);
                        session.Fsync(outStream);
                    }
                    var cbIntent = new Intent(WearUpdateInstallAction);
                    cbIntent.SetPackage(PackageName);
                    PendingIntentFlags flags = PendingIntentFlags.UpdateCurrent;
                    if (OperatingSystem.IsAndroidVersionAtLeast(31)) flags |= PendingIntentFlags.Mutable;
                    var pending = PendingIntent.GetBroadcast(this, sessionId, cbIntent, flags)!;
                    session.Commit(pending.IntentSender);
                }
            }
            catch (Exception ex)
            {
                Log.Warn(Tag, "Wear APK install failed: " + ex);
                RunOnUiThread(() =>
                {
                    _offlineBrowser.SetSyncProgress(null);
                    _deck.ShowFlash("UPDATE FAILED", StemColors.Red);
                    new AlertDialog.Builder(this)
                        .SetTitle("Update Failed")
                        ?.SetMessage(ex.Message)
                        ?.SetPositiveButton("OK", (_, _) => { })
                        ?.Show();
                });
            }
        });
    }

    private sealed class WearUpdateInstallReceiver : BroadcastReceiver
    {
        private readonly MainActivity _owner;
        public WearUpdateInstallReceiver(MainActivity owner) => _owner = owner;

        public override void OnReceive(Context? context, Intent? intent)
        {
            if (intent == null) return;
            int status = intent.GetIntExtra(PackageInstaller.ExtraStatus, (int)PackageInstallStatus.Failure);
            string msg = intent.GetStringExtra(PackageInstaller.ExtraStatusMessage) ?? "";
            if (status == (int)PackageInstallStatus.PendingUserAction)
            {
                try
                {
                    Intent? confirm = OperatingSystem.IsAndroidVersionAtLeast(33)
                        ? (Intent?)intent.GetParcelableExtra(Intent.ExtraIntent, Java.Lang.Class.FromType(typeof(Intent)))
                        : (Intent?)intent.GetParcelableExtra(Intent.ExtraIntent);
                    if (confirm != null)
                    {
                        confirm.AddFlags(ActivityFlags.NewTask);
                        context?.StartActivity(confirm);
                        _owner.RunOnUiThread(() => _owner._offlineBrowser.SetSyncProgress(null));
                        return;
                    }
                }
                catch { }
            }
            _owner.RunOnUiThread(() =>
            {
                _owner._offlineBrowser.SetSyncProgress(null);
                if (status == (int)PackageInstallStatus.Success)
                    _owner._deck.ShowFlash("UPDATED!", StemColors.Green);
                else
                    _owner._deck.ShowFlash(string.IsNullOrWhiteSpace(msg) ? "INSTALL FAILED" : "FAILED", StemColors.Red);
            });
        }
    }

    private void SetLiveNotifEnabled(bool on)
    {
        _liveNotifEnabled = on;
        try { GetSharedPreferences(PrefsName, FileCreationMode.Private)?.Edit()?.PutBoolean(PrefLiveNotifKey, on)?.Apply(); } catch { }
        if (on) SyncLiveClockNotification();
        else StopLiveClockNotification();
    }

    private void ShowGesturesGuide()
    {
        const string msg =
            "• Crown / Swipe L-R:\n  Switch board cards\n\n" +
            "• Single Tap:\n  Card details (art, BPM, year, genre)\n\n" +
            "• Swipe Down / Up:\n  Volume fader (Wild = split L/R)\n\n" +
            "• Double Tap:\n  Mute stem (Wild = L/R)\n\n" +
            "• Triple Tap:\n  Solo / Un-solo card\n\n" +
            "• Shake Wrist:\n  DropMix transition\n\n" +
            "• Long Press:\n  Quick DJ menu";

        new AlertDialog.Builder(this)
            .SetTitle("Gestures")
            ?.SetMessage(msg)
            ?.SetPositiveButton("GOT IT", (_, _) => { })
            ?.Show();
    }

    private void ShowIpPrompt()
    {
        var input = new EditText(this)
        {
            Hint = "192.168.1.x",
            Text = _host.Replace($":{DefaultHttpPort}", ""),
            InputType = InputTypes.ClassText | InputTypes.TextVariationUri
        };
        input.SetTextColor(Color.White);
        input.SetHintTextColor(Color.ParseColor("#9AA3BC"));

        new AlertDialog.Builder(this)
            .SetTitle("TV / Phone IP")
            ?.SetView(input)
            ?.SetPositiveButton("CONNECT", (_, _) =>
            {
                var entered = input.Text ?? "";
                if (!string.IsNullOrWhiteSpace(entered))
                {
                    SaveHost(entered);
                    _deck.ShowFlash("CONNECTING…", StemColors.Cyan);
                    FetchStatusAsync();
                }
            })
            ?.SetNegativeButton("CANCEL", (_, _) => { })
            ?.Show();
    }

    private void SetShakeEnabled(bool on)
    {
        _shakeEnabled = on;
        try { GetSharedPreferences(PrefsName, FileCreationMode.Private)?.Edit()?.PutBoolean(PrefShakeKey, on)?.Apply(); } catch { }
        if (_isActive && _accel != null)
        {
            if (on) _sensorMgr?.RegisterListener(this, _accel, SensorDelay.Game);
            else _sensorMgr?.UnregisterListener(this);
        }
    }

    private void SetUltraDim(bool on)
    {
        _ultraDim = on;
        try { GetSharedPreferences(PrefsName, FileCreationMode.Private)?.Edit()?.PutBoolean(PrefUltraDimKey, on)?.Apply(); } catch { }
        UpdateClockAndDim();
    }

    private void PollTick()
    {
        if (!_isActive) return;

        if (string.IsNullOrWhiteSpace(_host))
        {
            long now = SystemClock.ElapsedRealtime();
            if (!_isDiscovering && now - _lastAutoDiscoverMs > 6000)
                StartDiscoveryAsync(showFeedback: false);
        }
        else
        {
            FetchStatusAsync();
        }

        _ui.PostDelayed(_pollRunnable!, _connected ? (_isDimmed ? 1100 : 750) : 1800);
    }

    private void SaveHost(string host)
    {
        _host = NormalizeHost(host);
        try { GetSharedPreferences(PrefsName, FileCreationMode.Private)?.Edit()?.PutString(PrefHostKey, _host)?.Apply(); } catch { }
    }

    private static string NormalizeHost(string raw)
    {
        var h = (raw ?? "").Trim();
        if (h.StartsWith("http://", StringComparison.OrdinalIgnoreCase)) h = h[7..];
        if (h.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) h = h[8..];
        h = h.TrimEnd('/');
        if (string.IsNullOrWhiteSpace(h)) return "";
        if (!h.Contains(':')) h += $":{DefaultHttpPort}";
        return h;
    }

    private void TriggerHaptic(string kind)
    {
        try
        {
            Vibrator? vib;
            if (OperatingSystem.IsAndroidVersionAtLeast(31))
            {
                vib = ((VibratorManager?)GetSystemService(VibratorManagerService))?.DefaultVibrator;
            }
            else
            {
#pragma warning disable CA1422
                vib = (Vibrator?)GetSystemService(VibratorService);
#pragma warning restore CA1422
            }
            if (vib == null || !vib.HasVibrator) return;

            var effect = kind switch
            {
                "tick" => VibrationEffect.CreatePredefined(VibrationEffect.EffectTick),
                "heavy" => VibrationEffect.CreatePredefined(VibrationEffect.EffectHeavyClick),
                "double" => VibrationEffect.CreatePredefined(VibrationEffect.EffectDoubleClick),
                _ => VibrationEffect.CreatePredefined(VibrationEffect.EffectClick),
            };
            if (effect != null) vib.Vibrate(effect);
        }
        catch { }
    }

    private sealed record DiscoveredHost(string Host, string Label);

    private static List<string> GetLocalLanIps()
    {
        var list = new List<string>();
        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up || ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                {
                    if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    var ip = ua.Address.ToString();
                    if (ip.StartsWith("127.") || ip.StartsWith("169.254.")) continue;
                    if (!list.Contains(ip)) list.Add(ip);
                }
            }
        }
        catch { }
        return list;
    }

    private static string? ExtractSubnetPrefix(string? hostOrIp)
    {
        if (string.IsNullOrWhiteSpace(hostOrIp)) return null;
        var clean = hostOrIp.Split(':')[0].Trim();
        var parts = clean.Split('.');
        if (parts.Length != 4) return null;
        if (!byte.TryParse(parts[0], out _) || !byte.TryParse(parts[1], out _) || !byte.TryParse(parts[2], out _)) return null;
        return $"{parts[0]}.{parts[1]}.{parts[2]}.";
    }

    private static bool IsWearProxySubnet(string prefix)
        => prefix.StartsWith("192.168.167.", StringComparison.Ordinal)
        || prefix.StartsWith("192.168.49.", StringComparison.Ordinal)
        || prefix.StartsWith("10.0.2.", StringComparison.Ordinal);

    private static async Task<DiscoveredHost?> ProbeHostAsync(string host, int timeoutMs = 1100)
    {
        try
        {
            using var cts = new CancellationTokenSource(timeoutMs);
            using var resp = await Http.GetAsync($"http://{host}/api/wear/status", cts.Token);
            if (!resp.IsSuccessStatusCode) return null;
            var txt = await resp.Content.ReadAsStringAsync(cts.Token);
            if (!txt.Contains("\"slots\"", StringComparison.Ordinal)) return null;
            string label = "OpenMix";
            try
            {
                using var doc = JsonDocument.Parse(txt);
                if (doc.RootElement.TryGetProperty("hostName", out var hn) && hn.ValueKind == JsonValueKind.String)
                {
                    var s = hn.GetString();
                    if (!string.IsNullOrWhiteSpace(s)) label = s;
                }
            }
            catch { }
            return new DiscoveredHost(host, label);
        }
        catch { return null; }
    }

    private void StartDiscoveryAsync(bool showFeedback, bool forceBroadcast = false, bool showPicker = false)
    {
        if (_isDiscovering) return;
        _isDiscovering = true;
        _lastAutoDiscoverMs = SystemClock.ElapsedRealtime();

        if (showFeedback)
            RunOnUiThread(() => _deck.ShowFlash("FINDING TV/PHONE…", StemColors.Cyan));

        _ = Task.Run(async () =>
        {
            var foundMap = new Dictionary<string, DiscoveredHost>(StringComparer.OrdinalIgnoreCase);
            var mapLock = new object();
            void AddFound(DiscoveredHost dh)
            {
                lock (mapLock)
                {
                    if (!foundMap.ContainsKey(dh.Host) || foundMap[dh.Host].Label == "OpenMix")
                        foundMap[dh.Host] = dh;
                }
            }

            try
            {
                // 1. Fast parallel probe: saved host AND loopback 127.0.0.1:5050 (works over Wear OS BT proxy when allowed!)
                var fastTasks = new List<Task>();
                if (!string.IsNullOrWhiteSpace(_host))
                {
                    var saved = _host;
                    fastTasks.Add(Task.Run(async () =>
                    {
                        var probe = await ProbeHostAsync(saved, 1200);
                        if (probe != null) AddFound(probe);
                    }));
                }
                fastTasks.Add(Task.Run(async () =>
                {
                    var loop = await ProbeHostAsync($"127.0.0.1:{DefaultHttpPort}", 750);
                    if (loop != null) AddFound(loop);
                }));
                await Task.WhenAll(fastTasks);

                // 2. UDP broadcast to BOTH directed subnet (<a.b.c>.255:5051) and 255.255.255.255:5051
                if (foundMap.Count == 0 || showPicker)
                {
                    try
                    {
                        using var udp = new UdpClient();
                        udp.EnableBroadcast = true;
                        var payload = Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");

                        var targets = new List<IPEndPoint>();
                        foreach (var bc in GetSubnetBroadcasts()) targets.Add(new(bc, DiscoveryPort));
                        targets.Add(new(IPAddress.Broadcast, DiscoveryPort));

                        for (int attempt = 0; attempt < 2; attempt++)
                        {
                            foreach (var ep in targets)
                            {
                                try { await udp.SendAsync(payload, payload.Length, ep); } catch { }
                            }

                            var deadline = DateTime.UtcNow.AddMilliseconds(750);
                            while (DateTime.UtcNow < deadline)
                            {
                                try
                                {
                                    using var cts = new CancellationTokenSource(220);
                                    var recv = await udp.ReceiveAsync(cts.Token);
                                    var json = Encoding.UTF8.GetString(recv.Buffer);
                                    using var doc = JsonDocument.Parse(json);
                                    if (doc.RootElement.TryGetProperty("ip", out var ipEl))
                                    {
                                        var ip = ipEl.GetString() ?? recv.RemoteEndPoint.Address.ToString();
                                        int port = doc.RootElement.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : DefaultHttpPort;
                                        string lbl = doc.RootElement.TryGetProperty("hostName", out var hn) && hn.ValueKind == JsonValueKind.String
                                            ? (hn.GetString() ?? "OpenMix")
                                            : "OpenMix";
                                        AddFound(new DiscoveredHost($"{ip}:{port}", lbl));
                                    }
                                }
                                catch { break; }
                            }
                            if (foundMap.Count > 0 && !showPicker) break;
                        }
                    }
                    catch { }
                }

                // 3. Bulletproof multi-subnet TCP :5050 sweep — handles BOTH Wi-Fi AND Wear OS Bluetooth proxy!
                // (Over BT proxy, the watch's own interface is 192.168.167.x while the paired phone is on home Wi-Fi like 192.168.1.x!)
                if (foundMap.Count == 0 || showPicker)
                {
                    var localIps = GetLocalLanIps();
                    var prefixes = new List<string>();
                    void AddPrefix(string? p)
                    {
                        if (!string.IsNullOrWhiteSpace(p) && !prefixes.Contains(p)) prefixes.Add(p);
                    }

                    // Priority 1: real non-proxy local Wi-Fi subnets
                    foreach (var lip in localIps)
                    {
                        var p = ExtractSubnetPrefix(lip);
                        if (p != null && !IsWearProxySubnet(p)) AddPrefix(p);
                    }
                    // Priority 2: previously connected phone/TV subnet (e.g. phone changed 192.168.1.44 -> 192.168.1.69!)
                    var savedPrefix = ExtractSubnetPrefix(_host);
                    if (savedPrefix != null && !IsWearProxySubnet(savedPrefix)) AddPrefix(savedPrefix);
                    // Priority 3: common home Wi-Fi subnets when watch is on BT-proxy subnet (192.168.167.x)
                    AddPrefix("192.168.1.");
                    AddPrefix("192.168.0.");
                    AddPrefix("10.0.0.");
                    AddPrefix("192.168.86.");
                    AddPrefix("192.168.50.");

                    foreach (var prefix in prefixes)
                    {
                        if (foundMap.Count > 0 && !showPicker) break;
                        Log.Info(Tag, $"Running LAN :5050 sweep on {prefix}1-254 (showPicker={showPicker})...");
                        using var sweepCts = new CancellationTokenSource(3600);
                        using var gate = new SemaphoreSlim(64);
                        var tasks = new List<Task>();
                        for (int last = 1; last <= 254; last++)
                        {
                            string ip = prefix + last;
                            if (localIps.Contains(ip)) continue;
                            string cand = $"{ip}:{DefaultHttpPort}";
                            lock (mapLock) { if (foundMap.ContainsKey(cand)) continue; }
                            tasks.Add(Task.Run(async () =>
                            {
                                try
                                {
                                    await gate.WaitAsync(sweepCts.Token);
                                    try
                                    {
                                        if (!showPicker)
                                        {
                                            lock (mapLock) { if (foundMap.Count > 0) return; }
                                        }
                                        using var tcp = new TcpClient();
                                        using var connCts = CancellationTokenSource.CreateLinkedTokenSource(sweepCts.Token);
                                        connCts.CancelAfter(800);
                                        await tcp.ConnectAsync(ip, DefaultHttpPort, connCts.Token);
                                        var verified = await ProbeHostAsync(cand, 1200);
                                        if (verified != null)
                                        {
                                            AddFound(verified);
                                            Log.Info(Tag, $"Discovered OpenMix host via LAN sweep: {verified.Label} ({verified.Host})");
                                            if (!showPicker) sweepCts.Cancel();
                                        }
                                    }
                                    finally { gate.Release(); }
                                }
                                catch { }
                            }));
                        }
                        try { await Task.WhenAll(tasks); } catch { }
                        // Stop checking fallback subnets once we found at least one host
                        if (foundMap.Count > 0) break;
                    }
                }
            }
            catch { }
            finally
            {
                _isDiscovering = false;
            }

            List<DiscoveredHost> results;
            lock (mapLock) results = foundMap.Values.OrderBy(x => x.Label).ThenBy(x => x.Host).ToList();

            RunOnUiThread(() =>
            {
                if (results.Count > 1 && showPicker)
                {
                    var labels = results.Select(r =>
                    {
                        string icon = r.Label.Contains("TV", StringComparison.OrdinalIgnoreCase) ? "📺" : "📱";
                        string cur = string.Equals(r.Host, _host, StringComparison.OrdinalIgnoreCase) ? " ✓" : "";
                        return $"{icon} {r.Label} ({r.Host.Replace($":{DefaultHttpPort}", "")}){cur}";
                    }).ToArray();

                    new AlertDialog.Builder(this)
                        .SetTitle("Select OpenMix Device")
                        ?.SetItems(labels, (_, args) =>
                        {
                            var pick = results[args.Which];
                            ConnectToDiscoveredHost(pick, showFeedback: true);
                        })
                        ?.Show();
                }
                else if (results.Count > 0)
                {
                    // If picker requested and only 1 host exists, or auto-discovery found a host
                    var pick = results.FirstOrDefault(r => string.Equals(r.Host, _host, StringComparison.OrdinalIgnoreCase)) ?? results[0];
                    ConnectToDiscoveredHost(pick, showFeedback);
                }
                else if (showFeedback)
                {
                    _deck.ShowFlash("NO TV / PHONE FOUND", StemColors.Red);
                }
            });
        });
    }

    private void ConnectToDiscoveredHost(DiscoveredHost pick, bool showFeedback)
    {
        bool changed = !string.Equals(_host, pick.Host, StringComparison.OrdinalIgnoreCase);
        _hostLabel = pick.Label;
        SaveHost(pick.Host);
        _consecutiveFailures = 0;
        if (changed) _librarySyncedThisSession = false;
        TriggerHaptic("double");
        if (showFeedback) _deck.ShowFlash(pick.Label.ToUpperInvariant(), StemColors.Green);
        FetchStatusAsync();
    }

    private static List<IPAddress> GetSubnetBroadcasts()
    {
        var list = new List<IPAddress>();
        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up || ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                {
                    if (ua.Address.AddressFamily != AddressFamily.InterNetwork || ua.IPv4Mask == null) continue;
                    var ip = ua.Address.GetAddressBytes();
                    var mask = ua.IPv4Mask.GetAddressBytes();
                    var bc = new byte[4];
                    for (int i = 0; i < 4; i++) bc[i] = (byte)(ip[i] | ~mask[i]);
                    list.Add(new IPAddress(bc));
                }
            }
        }
        catch { }
        return list;
    }

    private void FetchStatusAsync()
    {
        if (!_isActive || string.IsNullOrWhiteSpace(_host)) return;
        var h = _host;
        _ = Task.Run(async () =>
        {
            try
            {
                var body = await Http.GetStringAsync($"http://{h}/api/wear/status");
                _consecutiveFailures = 0;
                ApplyStatusJson(body);
            }
            catch (Exception ex)
            {
                bool refused = IsConnectionRefused(ex);
                _consecutiveFailures += refused ? 2 : 1;
                if (_consecutiveFailures >= 3)
                {
                    RunOnUiThread(() =>
                    {
                        _connected = false;
                        StopLiveClockNotification();
                        RefreshDeckView();
                        if (_offlineBrowser.Visibility != ViewStates.Visible)
                            ShowOfflineBrowser(manual: false);
                        else
                            _offlineBrowser.SetConnected(false);
                    });
                    long now = SystemClock.ElapsedRealtime();
                    if (now - _lastAutoDiscoverMs > 10000)
                        StartDiscoveryAsync(showFeedback: false, forceBroadcast: true);
                }
            }
        });
    }

    private static bool IsConnectionRefused(Exception ex)
    {
        for (var cur = ex; cur != null; cur = cur.InnerException)
            if (cur is SocketException se && se.SocketErrorCode == SocketError.ConnectionRefused)
                return true;
        return false;
    }

    private void SendActionAsync(string jsonBody, bool showMessage = false, Color? flashColor = null)
    {
        if (string.IsNullOrWhiteSpace(_host)) return;
        var h = _host;
        _ = Task.Run(async () =>
        {
            try
            {
                using var content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
                using var resp = await Http.PostAsync($"http://{h}/api/wear/action", content);
                var body = await resp.Content.ReadAsStringAsync();
                using var doc = JsonDocument.Parse(body);
                if (doc.RootElement.TryGetProperty("status", out var stEl))
                    ApplyStatusJson(stEl.GetRawText());
                if (showMessage && doc.RootElement.TryGetProperty("message", out var msgEl))
                {
                    var m = msgEl.GetString();
                    if (!string.IsNullOrWhiteSpace(m))
                        RunOnUiThread(() => _deck.ShowFlash(m, flashColor ?? Color.White));
                }
            }
            catch { }
        });
    }

    private void EnsureArtLoaded(string imageName)
    {
        if (string.IsNullOrWhiteSpace(imageName)) return;
        if (_artCache.ContainsKey(imageName)) return;

        // Try local watch disk cache first (instant & works offline!)
        var fromDisk = _library.LoadDiskBitmap(imageName);
        if (fromDisk != null)
        {
            CacheFullArtInRam(imageName, fromDisk);
            RefreshDeckView();
            if (_cardDetails.Visibility == ViewStates.Visible && _cardDetails.CurrentImage == imageName)
                _cardDetails.SetArtBitmap(fromDisk);
            if (_fullArt.Visibility == ViewStates.Visible && _fullArt.CurrentImage == imageName)
                _fullArt.SetArtBitmap(fromDisk);
            return;
        }

        if (string.IsNullOrWhiteSpace(_host) || !_loadingArt.Add(imageName)) return;

        var url = $"http://{_host}/art/{Uri.EscapeDataString(imageName)}?q=hd";
        _ = Task.Run(async () =>
        {
            try
            {
                var bytes = await ArtHttp.GetByteArrayAsync(url);
                var savedBytes = _library.SaveDiskArt(imageName, bytes);
                var opts = new BitmapFactory.Options { InPreferredConfig = Bitmap.Config.Argb8888 };
                var bmp = BitmapFactory.DecodeByteArray(savedBytes, 0, savedBytes.Length, opts);
                if (bmp != null)
                {
                    RunOnUiThread(() =>
                    {
                        CacheFullArtInRam(imageName, bmp);
                        RefreshDeckView();
                        if (_cardDetails.Visibility == ViewStates.Visible && _cardDetails.CurrentImage == imageName)
                            _cardDetails.SetArtBitmap(bmp);
                        if (_fullArt.Visibility == ViewStates.Visible && _fullArt.CurrentImage == imageName)
                            _fullArt.SetArtBitmap(bmp);
                        _offlineBrowser.RefreshIfVisible();
                    });
                }
            }
            catch (Exception ex)
            {
                Log.Warn(Tag, $"Art fetch failed ({imageName}): {ex.Message}");
            }
            finally
            {
                _loadingArt.Remove(imageName);
            }
        });
    }

    private void ApplyStatusJson(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;

            string modeTitle = root.TryGetProperty("modeTitle", out var mtEl) ? (mtEl.GetString() ?? "Freestyle") : "Freestyle";
            string hostName = root.TryGetProperty("hostName", out var hnEl) && hnEl.ValueKind == JsonValueKind.String
                ? (hnEl.GetString() ?? _hostLabel)
                : _hostLabel;
            bool paused = root.TryGetProperty("paused", out var pEl) && pEl.GetBoolean();

            int bat = -1;
            if (root.TryGetProperty("board", out var bEl) &&
                bEl.TryGetProperty("battery", out var batEl) &&
                batEl.ValueKind == JsonValueKind.Number)
            {
                bat = batEl.GetInt32();
            }

            int tempo = _bpm;
            int minTempo = _minBpm;
            int maxTempo = _maxBpm;
            bool allMuted = _allMuted;
            string keyText = "";
            if (root.TryGetProperty("mix", out var mEl))
            {
                if (mEl.TryGetProperty("tempo", out var tEl) && tEl.ValueKind == JsonValueKind.Number)
                    tempo = tEl.GetInt32();
                if (mEl.TryGetProperty("minTempo", out var mnEl) && mnEl.ValueKind == JsonValueKind.Number)
                    minTempo = mnEl.GetInt32();
                if (mEl.TryGetProperty("maxTempo", out var mxEl) && mxEl.ValueKind == JsonValueKind.Number)
                    maxTempo = mxEl.GetInt32();
                if (mEl.TryGetProperty("muted", out var muEl))
                    allMuted = muEl.GetBoolean();
                if (mEl.TryGetProperty("key", out var kEl) && kEl.ValueKind == JsonValueKind.String)
                {
                    var k = kEl.GetString() ?? "";
                    bool min = mEl.TryGetProperty("minor", out var miEl) && miEl.ValueKind == JsonValueKind.True;
                    if (!string.IsNullOrWhiteSpace(k)) keyText = $"{k} {(min ? "MIN" : "MAJ")}";
                }
            }

            var activeCards = new List<BoardCardSlot>();
            if (root.TryGetProperty("slots", out var sArr) && sArr.ValueKind == JsonValueKind.Array)
            {
                foreach (var s in sArr.EnumerateArray())
                {
                    if (!s.TryGetProperty("hasCard", out var hc) || !hc.GetBoolean()) continue;
                    var slot = new BoardCardSlot
                    {
                        Pad = s.TryGetProperty("pad", out var pe) ? pe.GetInt32() : 0,
                        Cid = s.TryGetProperty("cid", out var ce) ? (ce.GetString() ?? "") : "",
                        Name = s.TryGetProperty("name", out var ne) ? (ne.GetString() ?? "") : "",
                        Artist = s.TryGetProperty("artist", out var ae) ? (ae.GetString() ?? "") : "",
                        Type = s.TryGetProperty("type", out var te) ? (te.GetString() ?? "") : "",
                        Power = s.TryGetProperty("power", out var pwe) && pwe.ValueKind == JsonValueKind.Number ? pwe.GetInt32() : 0,
                        Image = s.TryGetProperty("image", out var ie) ? (ie.GetString() ?? "") : "",
                        Bpm = s.TryGetProperty("bpm", out var bpe) && bpe.ValueKind == JsonValueKind.Number ? (int)Math.Round(bpe.GetDouble()) : 0,
                        Key = s.TryGetProperty("key", out var ke) ? (ke.GetString() ?? "") : "",
                        Mode = s.TryGetProperty("mode", out var mde) ? (mde.GetString() ?? "") : "",
                        Genres = s.TryGetProperty("genres", out var ge) ? (ge.GetString() ?? "") : "",
                        Year = s.TryGetProperty("year", out var ye) ? (ye.GetString() ?? "") : "",
                        Illustrator = s.TryGetProperty("illustrator", out var ile) ? (ile.GetString() ?? "") : "",
                        Pack = s.TryGetProperty("pack", out var pke) ? (pke.GetString() ?? "") : "",
                        Order = s.TryGetProperty("order", out var oe) && oe.ValueKind == JsonValueKind.Number ? oe.GetInt64() : 0,
                        Muted = s.TryGetProperty("muted", out var me) && me.GetBoolean(),
                        Vol = s.TryGetProperty("vol", out var ve) && ve.ValueKind == JsonValueKind.Number ? ve.GetDouble() : 0.683,
                        IsDualWild = s.TryGetProperty("isDualWild", out var dw) && dw.GetBoolean()
                    };

                    if (s.TryGetProperty("partLabels", out var pl) && pl.ValueKind == JsonValueKind.Array)
                    {
                        var labels = new List<string>();
                        foreach (var x in pl.EnumerateArray()) labels.Add(x.GetString() ?? "");
                        slot.PartLabels = labels.ToArray();
                    }
                    if (s.TryGetProperty("partVols", out var pv) && pv.ValueKind == JsonValueKind.Array)
                    {
                        var vols = new List<double>();
                        foreach (var x in pv.EnumerateArray())
                            vols.Add(x.ValueKind == JsonValueKind.Number ? x.GetDouble() : 0.683);
                        if (vols.Count >= 2) slot.PartVols = new[] { vols[0], vols[1] };
                    }

                    activeCards.Add(slot);
                }
            }

            BoardCardSlot? lastFallback = null;
            if (root.TryGetProperty("lastCard", out var lcEl) && lcEl.ValueKind == JsonValueKind.Object)
            {
                lastFallback = new BoardCardSlot
                {
                    Pad = -1,
                    Cid = lcEl.TryGetProperty("cid", out var e1) ? (e1.GetString() ?? "") : "",
                    Name = lcEl.TryGetProperty("name", out var e2) ? (e2.GetString() ?? "") : "",
                    Artist = lcEl.TryGetProperty("artist", out var e3) ? (e3.GetString() ?? "") : "",
                    Type = lcEl.TryGetProperty("type", out var e4) ? (e4.GetString() ?? "") : "",
                    Power = lcEl.TryGetProperty("power", out var e6) && e6.ValueKind == JsonValueKind.Number ? e6.GetInt32() : 0,
                    Image = lcEl.TryGetProperty("image", out var e5) ? (e5.GetString() ?? "") : "",
                    Bpm = lcEl.TryGetProperty("bpm", out var e7) && e7.ValueKind == JsonValueKind.Number ? (int)Math.Round(e7.GetDouble()) : 0,
                    Key = lcEl.TryGetProperty("key", out var e8) ? (e8.GetString() ?? "") : "",
                    Mode = lcEl.TryGetProperty("mode", out var e9) ? (e9.GetString() ?? "") : "",
                    Genres = lcEl.TryGetProperty("genres", out var e10) ? (e10.GetString() ?? "") : "",
                    Year = lcEl.TryGetProperty("year", out var e11) ? (e11.GetString() ?? "") : "",
                    Illustrator = lcEl.TryGetProperty("illustrator", out var e12) ? (e12.GetString() ?? "") : "",
                    Pack = lcEl.TryGetProperty("pack", out var e13) ? (e13.GetString() ?? "") : ""
                };
            }

            RunOnUiThread(() =>
            {
                bool wasConnected = _connected;
                _connected = true;
                _ui.RemoveCallbacks(_startupOfflineRunnable!);
                if (!wasConnected && _offlineBrowser.Visibility == ViewStates.Visible && !_manualLibraryOpen)
                {
                    _offlineBrowser.Visibility = ViewStates.Gone;
                    OnUserInteracted();
                }
                else if (_offlineBrowser.Visibility == ViewStates.Visible)
                {
                    _offlineBrowser.SetConnected(true);
                }

                _modeTitle = modeTitle;
                if (!string.IsNullOrWhiteSpace(hostName)) _hostLabel = hostName;
                _paused = paused;
                _allMuted = allMuted;
                _bpm = tempo;
                _minBpm = minTempo;
                _maxBpm = maxTempo;
                _keyText = keyText;
                _battery = bat;
                _boardCards = activeCards;
                if (lastFallback != null) _lastCardFallback = lastFallback;

                SyncLibraryOnceAsync();

                // One-time gentle haptic alert if physical DropMix board battery drops <= 15%
                if (bat is >= 0 and <= 15 && !_lowBatAlerted)
                {
                    _lowBatAlerted = true;
                    TriggerHaptic("double");
                    _deck.ShowFlash($"🔋 BOARD {bat}%", StemColors.Red);
                }
                else if (bat > 20)
                {
                    _lowBatAlerted = false;
                }

                foreach (var c in activeCards)
                    if (!string.IsNullOrWhiteSpace(c.Image)) EnsureArtLoaded(c.Image);
                if (lastFallback != null && !string.IsNullOrWhiteSpace(lastFallback.Image))
                    EnsureArtLoaded(lastFallback.Image);

                BoardCardSlot? newest = null;
                foreach (var c in activeCards)
                    if (newest == null || c.Order > newest.Order) newest = c;

                if (newest != null && newest.Order > _highestOrderSeen)
                {
                    _highestOrderSeen = newest.Order;
                    if (_selectedPad != newest.Pad) _deck.TriggerSwitchAnimation(1);
                    _selectedPad = newest.Pad;
                }
                else if (activeCards.Count > 0 && !activeCards.Any(c => c.Pad == _selectedPad))
                {
                    _selectedPad = newest?.Pad ?? activeCards[0].Pad;
                }

                RefreshDeckView();
                SyncLiveClockNotification();
            });
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, "Status parse error: " + ex.Message);
        }
    }
}
