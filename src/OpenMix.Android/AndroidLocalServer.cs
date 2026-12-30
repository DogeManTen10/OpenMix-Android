using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading;
using System.Threading.Tasks;
using System.Xml.Serialization;
using Android.Content;
using Android.Content.PM;
using Android.Content.Res;
using Android.OS;
using Android.Provider;
using Android.Util;
using OpenMix.Audio;
using OpenMix.Board;
using OpenMix.Cards;
using OpenMix.Game;
using IOPath = System.IO.Path;

namespace OpenMix.Android;

internal sealed class BoardStatus
{
    public bool Enabled { get; set; } = true;
    public string State { get; set; } = "searching";
    public string? Name { get; set; }
    public string? Firmware { get; set; }
    public int Battery { get; set; } = -1;
    public double BatteryLevel { get; set; } = -1;
    public bool BatteryLow { get; set; }
    public bool BatteryCritical { get; set; }
    public bool ForcedOff { get; set; }
    public int[] UnknownSlots { get; set; } = Array.Empty<int>();
}

internal sealed class AndroidLocalServer : IDisposable, IAutoDjMediaHost, IOpenMixWidgetHost
{
    private const string Tag = "OpenMixWeb";
    public const int Port = 5050;

    private static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() }
    };

    private readonly Context _context;
    private readonly AssetManager _assets;
    private readonly string _root;
    private readonly string _dataDir;
    private readonly string _hdDir;
    private readonly string _thumbDir;
    private readonly string _pngDir;
    private readonly string _uiDir;
    private readonly string _audioDir;
    private readonly string _customArtDir;
    private readonly string _customAudioDir;
    private readonly string _lanesData;
    private readonly string _lanesBoard;
    private readonly string _partyData;
    private readonly string _mixgridData;
    private readonly string _decksFile;
    private readonly string _prefsFile;
    private readonly string _settingsFile;
    private readonly string _walkOfferFile;

    private readonly CardDatabase _db;
    private readonly DeckCatalog _decks;
    private readonly Table _table;
    private readonly MixEngine? _mix;
    private readonly MixDirector? _director;
    private readonly VuMeters? _vu;
    private readonly CardCollection _collection;
    private readonly MixStore _mixes;
    private readonly BadgeStore _badges;
    private readonly ClaimState _claim;
    private readonly WalkthroughRunner _walkthrough;
    private readonly CardRemapStore _remaps;
    private readonly CustomPackStore _customPacks;
    private readonly BoardStatus _boardStatus;
    private readonly List<(int Slot, Card Card)> _boardOn;
    private readonly Func<AndroidDropMixBoard?> _getBoard;
    private readonly Action _triggerBoardRetry;
    internal AndroidGamepadService? GamepadService { get; set; }
    internal bool HasSPenDevice { get; set; }
    internal Func<(bool Connected, bool Active, string Name)>? GetHdmiStatus { get; set; }
    internal Func<bool?, (bool Connected, bool Active, string Name)>? ToggleHdmiStage { get; set; }
    internal Func<AndroidDropMixBoard?>? GetBoard2 { get; set; }
    internal Func<BoardStatus?>? GetBoard2Status { get; set; }
    internal Action<bool>? OnDualBoardModeChanged { get; set; }
    internal Action? OnDisconnectBoard { get; set; }
    internal bool DualBoardMode => _dualBoardMode;
    internal bool SPenAirActionsEnabled => HasSPenDevice && _sPenAirActions;
    private readonly List<(long Ts, int Pct)> _boardBattHistory = new();
    private readonly object _boardBattLock = new();
    private bool _dualBoardMode;
    private double _boardLedDimmer = 1.0;
    private bool _boardAutoWake = true;
    private bool _autoSyncProfile = true;
    private long _settingsUpdatedUtc;
    private long _lastProfileSyncUtc;
    private string _lastProfileSyncSummary = "";
    private readonly SemaphoreSlim _profileSyncGate = new(1, 1);
    private bool _sPenAirActions = true;
    private double _sPenPreMuteVol = 1.0;
    internal void RecordBoardBattery(int pct)
    {
        if (pct < 0) return;
        lock (_boardBattLock)
        {
            _boardBattHistory.Add((DateTimeOffset.UtcNow.ToUnixTimeSeconds(), pct));
            if (_boardBattHistory.Count > 40) _boardBattHistory.RemoveAt(0);
        }
    }
    internal void ApplyBoardDimmer()
    {
        if (_getBoard() is { } b) b.LedDimmer = _boardLedDimmer;
        if (GetBoard2?.Invoke() is { } b2) b2.LedDimmer = _boardLedDimmer;
    }
    internal string ExecuteSPenAction(string action)
    {
        switch (action)
        {
            case "click":
                _table.Button(null);
                return "S-PEN · DROPMIX BUTTON";
            case "double":
                if (_autoDj.Enabled) { _autoDj.NextMix(); return "S-PEN · AUTO-DJ DROP"; }
                _director?.RandomTransition();
                return "S-PEN · TRANSITION";
            case "long":
                _table.Paused = !_table.Paused;
                ApplySettings();
                _table.Touch();
                return _table.Paused ? "S-PEN · PAUSED" : "S-PEN · PLAYING";
            case "vol_up":
                _musicVol = Math.Clamp(_musicVol + 0.1, 0, 1);
                ApplySettings();
                SaveSettings();
                return $"S-PEN · VOL {Math.Round(_musicVol * 100)}%";
            case "vol_down":
                _musicVol = Math.Clamp(_musicVol - 0.1, 0, 1);
                ApplySettings();
                SaveSettings();
                return $"S-PEN · VOL {Math.Round(_musicVol * 100)}%";
            case "mute":
                if (_musicVol > 0.02) { _sPenPreMuteVol = _musicVol; _musicVol = 0; }
                else { _musicVol = _sPenPreMuteVol > 0.05 ? _sPenPreMuteVol : 0.85; }
                ApplySettings();
                return _musicVol <= 0.02 ? "S-PEN · MUTED" : "S-PEN · UNMUTED";
            default:
                return "";
        }
    }

    private readonly Dictionary<string, Dictionary<string, string>> _modePrefs = new(StringComparer.OrdinalIgnoreCase);
    private readonly long[] _padOrder = new long[MixEngine.MaxSlots];
    private long _padSeq;
    private Card? _lastPlayedCard;
    private readonly AutoDjEngine _autoDj;
    private string? _autoDjToastNote;
    private long _autoDjToastUntilMs;
    public bool AutoDjEnabled => _autoDj.Enabled;
    public bool HasActiveMix => Enumerable.Range(0, _table.ActivePadCount).Any(i => _table.Top(i) != null);
    public void RefreshAutoDjNotification()
    {
        if (_autoDj.Enabled || HasActiveMix) AutoDjMediaService.StartOrRefresh(_context);
        else AutoDjMediaService.StopService(_context);
    }
    private double[]? _mixVolumesBefore;
    private int _exporting;
    private readonly List<int> _liveFxIds = new();
    private readonly object _liveFxLock = new();
    private string _activeFxName = "";
    private readonly LiveRecorder _recorder = new();
    private string? _lastRecName;
    private double _wearVolBeforeMute = 1.0;
    private UdpClient? _udpDiscovery;
    private global::Android.Net.Wifi.WifiManager.MulticastLock? _multicastLock;
    public const int DiscoveryPort = 5051;
    private string? _pcPeerUrl;
    private string _pcPeerName = "Windows PC";
    private DateTime _pcLastSeenUtc = DateTime.MinValue;
    private bool _lastPcConnectedState;
    private sealed record DiscoveredPeer(string Url, string Name, bool IsDesktop, string Mode, DateTime LastSeenUtc);
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, DiscoveredPeer> _peers = new(StringComparer.OrdinalIgnoreCase);
    private static readonly HttpClient _pcProxyHttp = new() { Timeout = TimeSpan.FromSeconds(4) };
    private static readonly HttpClient _webhookHttp = new() { Timeout = TimeSpan.FromSeconds(12) };
    public bool PcConnected => !string.IsNullOrEmpty(_pcPeerUrl) && (DateTime.UtcNow - _pcLastSeenUtc).TotalSeconds < 16;

    // Settings state
    private double _musicVol = 1.0, _fxVol = 1.0, _crowdVol = 1.0;
    private bool _reminders = true;
    private string _language = "en";
    private bool _digitalCards; // OFF by default — user toggles in Settings
    private string _bgColor = "#000000";
    private bool _bgUseM3;
    private double _cardBoxScale = 1.0;
    private int _cardBoxHeight = 333;
    private string _appIcon = "default";
    private bool _haptics = true;
    private bool _keepAwake = true;
    private bool _batteryNotif = true;
    private double _vocalBoostDb = 2.0;
    private double _bassBoostDb = 0.0;
    private bool _classicDropMixMode = false;
    private static string NormalizeUiStyle(string? raw) => (raw ?? "").Trim().ToLowerInvariant() switch
    {
        "m3" => "m3",
        _ => "classic"
    };
    private string _uiStyle = "classic"; // "classic" (Original) or "m3" (Material 3)
    private bool _dropBeatMode = false;
    private bool _vinylCrate3D = false;
    private string _controllerRumble = "light";
    private bool _discordRpc = true;
    private string _discordClientId = DiscordSocialAndroidRpc.DefaultApplicationId;
    private string _discordRedirectUri = DiscordSocialAndroidRpc.OAuthRedirectUri;
    private string _discordWebhookUrl = "";
    private bool _liveLyrics = true;
    private bool _ambientEdgeFrame = false;
    private bool _spatialAudio = false;
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, object> _lyricsCache = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _lyricsSyncGate = new();
    private DateTime _lyricsSyncMtime = DateTime.MinValue;
    private Dictionary<string, JsonElement> _lyricsSyncMap = new(StringComparer.OrdinalIgnoreCase);
    private readonly DiscordSocialAndroidRpc _discordSdk = new();
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> _discordArtCache = new(StringComparer.OrdinalIgnoreCase);
    private static readonly System.Net.Http.HttpClient _artLookupHttp = new() { Timeout = TimeSpan.FromSeconds(3.5) };
    private bool _tvAudioOutput = false;
    private DateTime _tvCompanionLastSeen = DateTime.MinValue;
    private bool _tvCompanionReady = false;
    private bool _lastTvConnectedState = false;

    private bool TvCompanionConnected => !IsTvDevice() && (DateTime.UtcNow - _tvCompanionLastSeen) < TimeSpan.FromSeconds(5.5);
    private DateTime _tvAudioHandoffAt = DateTime.MinValue;
    // Phone holds audio briefly (~220ms) while pre-warmed TV picks up the exact same beat for a gapless handoff
    private bool TvAudioActive => _tvAudioOutput && TvCompanionConnected && _tvCompanionReady;
    private bool MuteLocalForTvAudio => TvAudioActive && DateTime.UtcNow >= _tvAudioHandoffAt;

    private bool IsTvDevice()
    {
        try
        {
            var pm = _context.PackageManager;
            if (pm != null && (pm.HasSystemFeature(PackageManager.FeatureLeanback) || pm.HasSystemFeature(PackageManager.FeatureTelevision)))
                return true;
            if (_context.PackageName?.Contains("TV", StringComparison.OrdinalIgnoreCase) == true)
                return true;
        }
        catch { }
        return false;
    }

    private string HostDeviceLabel => IsTvDevice() ? "Google TV" : "Phone";

    private static readonly (string Id, string Name, string Alias)[] AppIcons =
    {
        ("default",         "Classic Dark",    "com.DogeManTen.OpenMixAndroid.IconDefault"),
        ("classic_dm",      "Classic DropMix", "com.DogeManTen.OpenMixAndroid.IconClassicDm"),
        ("og_white",        "OG White",        "com.DogeManTen.OpenMixAndroid.IconOgWhite"),
        ("wild_prism",      "Wild Prism",      "com.DogeManTen.OpenMixAndroid.IconWildPrism"),
        ("holo_chrome",     "Holo Foil",       "com.DogeManTen.OpenMixAndroid.IconHoloChrome"),
        ("neo_reactor",     "Neo Reactor",     "com.DogeManTen.OpenMixAndroid.IconNeoReactor"),
        ("crimson_carbon",  "Carbon Fury",     "com.DogeManTen.OpenMixAndroid.IconCrimsonCarbon"),
        ("solar_sun",       "Solar Sun",       "com.DogeManTen.OpenMixAndroid.IconSolarSun"),
        ("vapor_grid",      "Vapor Grid",      "com.DogeManTen.OpenMixAndroid.IconVaporGrid"),
        ("retro_cassette",  "Tape Deck",       "com.DogeManTen.OpenMixAndroid.IconRetroCassette"),
    };
    private static readonly string[] RetiredIconAliases =
    {
        "com.DogeManTen.OpenMixAndroid.IconClassicDmDark",
        "com.DogeManTen.OpenMixAndroid.IconNeonSynth",
        "com.DogeManTen.OpenMixAndroid.IconGoldVinyl",
        "com.DogeManTen.OpenMixAndroid.IconRoyalViolet",
        "com.DogeManTen.OpenMixAndroid.IconSunsetHeat",
        "com.DogeManTen.OpenMixAndroid.IconOceanBass",
        "com.DogeManTen.OpenMixAndroid.IconOverdriveRed",
        "com.DogeManTen.OpenMixAndroid.IconAcidLime",
        "com.DogeManTen.OpenMixAndroid.IconMintStudio",
        "com.DogeManTen.OpenMixAndroid.IconCyberMono",
        "com.DogeManTen.OpenMixAndroid.IconSakuraBloom",
        "com.DogeManTen.OpenMixAndroid.IconMatrixCode",
        "com.DogeManTen.OpenMixAndroid.IconArcticPrism",
        "com.DogeManTen.OpenMixAndroid.IconArcadePixel",
    };

    public volatile bool DeckBuilderOpen;
    public volatile bool ClaimOpen;
    public volatile bool RemapperOpen;

    private HttpListener? _server;
    private CancellationTokenSource? _cts;

    public AndroidLocalServer(
        Context context,
        AssetManager assets,
        string root,
        CardDatabase db,
        DeckCatalog decks,
        Table table,
        MixEngine? mix,
        MixDirector? director,
        VuMeters? vu,
        CardCollection collection,
        MixStore mixes,
        BadgeStore badges,
        ClaimState claim,
        WalkthroughRunner walkthrough,
        CardRemapStore remaps,
        BoardStatus boardStatus,
        List<(int Slot, Card Card)> boardOn,
        Func<AndroidDropMixBoard?> getBoard,
        Action triggerBoardRetry)
    {
        _context = context;
        _assets = assets;
        _root = root;
        _dataDir = IOPath.Combine(root, "data");
        _hdDir = IOPath.Combine(root, "cardassets", "card_hd");
        _thumbDir = IOPath.Combine(root, "cardassets", "card_thumb");
        _pngDir = IOPath.Combine(root, "cardassets", "card_png");
        _uiDir = IOPath.Combine(root, "assets_raw");
        _audioDir = IOPath.Combine(root, "audio_unpacked");
        _customArtDir = IOPath.Combine(root, "custom_art");
        _customAudioDir = IOPath.Combine(root, "custom_audio");
        _lanesData = IOPath.Combine(_dataDir, "lanes");
        _lanesBoard = IOPath.Combine(_lanesData, "lanes_leaderboard.json");
        _partyData = IOPath.Combine(_dataDir, "party");
        _mixgridData = IOPath.Combine(_dataDir, "mixgrid");
        _decksFile = IOPath.Combine(_dataDir, "decks.json");
        _prefsFile = IOPath.Combine(_dataDir, "mode_prefs.json");
        _settingsFile = IOPath.Combine(_dataDir, "settings.json");
        _walkOfferFile = IOPath.Combine(_dataDir, "walkthrough_offered");

        _db = db;
        _decks = decks;
        _table = table;
        _mix = mix;
        if (_mix != null) _mix.Recorder = _recorder;
        _director = director;
        _vu = vu;
        _collection = collection;
        _mixes = mixes;
        _badges = badges;
        _claim = claim;
        _walkthrough = walkthrough;
        _remaps = remaps;
        _customPacks = new CustomPackStore(root);
        _remaps.SetCustomPackStore(_customPacks);
        Views.PackNameFor = c => c.Cid.StartsWith("remap_", StringComparison.OrdinalIgnoreCase) ? PackNameFor(c) : null;
        _boardStatus = boardStatus;
        _boardOn = boardOn;
        _getBoard = getBoard;
        _triggerBoardRetry = triggerBoardRetry;

        LoadSettings();
        LoadModePrefs();
        _discordSdk.SetTokenStorePath(IOPath.Combine(_dataDir, "discord_oauth.json"));

        _table.PadChanged += (pad, c) =>
        {
            if (c != null && pad is >= 0 and < MixEngine.MaxSlots)
            {
                _padOrder[pad] = Interlocked.Increment(ref _padSeq);
                _lastPlayedCard = c;
            }
            if (_discordRpc) _ = Task.Run(() => PushMobileDiscordPresenceAsync(CancellationToken.None));
            RefreshAutoDjNotification();
            OpenMixAppWidgetProvider.RefreshAll(_context);
            AutoDjTileService.RequestRefresh(_context);
        };

        _autoDj = new AutoDjEngine(
            _table,
            () => _director?.Master.Tempo ?? _mix?.PlayBpm ?? 120.0,
            () => { var m = _director?.Master ?? (120.0, (int?)null, (bool?)null); return (m.Key, m.Minor); });
        AutoDjMediaService.Attach(this);
        OpenMixAppWidgetProvider.Attach(this);
        AutoDjTileService.Attach(this);
        _autoDj.StateChanged += () =>
        {
            RefreshAutoDjNotification();
            if (_discordRpc) _ = Task.Run(() => PushMobileDiscordPresenceAsync(CancellationToken.None));
            OpenMixAppWidgetProvider.RefreshAll(_context);
            AutoDjTileService.RequestRefresh(_context);
            _table.Touch();
        };
    }

    public void RestoreMixVolumesIfNeeded()
    {
        if (_table.Mode.Id != "mixplay" && _mixVolumesBefore != null && _director != null)
        {
            for (int i = 0; i < _mixVolumesBefore.Length; i++) _director.SetSlotVolume(i, _mixVolumesBefore[i]);
            _mixVolumesBefore = null;
        }
    }

    public void Start()
    {
        _cts = new CancellationTokenSource();
        _server = new HttpListener();
        try
        {
            _server.Prefixes.Add($"http://+:{Port}/");
            _server.Start();
            Log.Info(Tag, $"HTTP server listening on http://+:{Port}/");
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"Wildcard bind failed ({ex.Message}), falling back to 127.0.0.1");
            _server = new HttpListener();
            _server.Prefixes.Add($"http://127.0.0.1:{Port}/");
            _server.Start();
            Log.Info(Tag, $"HTTP server listening on http://127.0.0.1:{Port}/");
        }

        var ct = _cts.Token;
        _ = Task.Run(async () => await DiscordSocialLoopAsync(ct), ct);
        _ = Task.Run(async () => await UpdateNotifyLoopAsync(ct), ct);
        // Idle HD card art cycler for the Android Home-Screen Widget when nothing is playing
        _ = Task.Run(async () =>
        {
            OpenMixAppWidgetProvider.RefreshAll(_context);
            while (!ct.IsCancellationRequested)
            {
                try { await Task.Delay(20000, ct); } catch { break; }
                bool anyCards = Enumerable.Range(0, 5).Any(i => _table.Top(i) != null);
                if (!anyCards)
                    OpenMixAppWidgetProvider.RefreshAll(_context, advanceIdleCycle: true);
            }
        }, ct);

        _ = Task.Run(async () =>
        {
            while (!ct.IsCancellationRequested && _server?.IsListening == true)
            {
                try
                {
                    var ctx = await _server.GetContextAsync();
                    _ = Task.Run(() => HandleRequestAsync(ctx, ct), ct);
                }
                catch (ObjectDisposedException) { break; }
                catch (HttpListenerException) { break; }
                catch (Exception ex) { Log.Warn(Tag, $"Accept error: {ex.Message}"); }
            }
        }, ct);

        // Acquire Wi-Fi MulticastLock so Pixel/Android doesn't drop incoming Wear OS UDP :5051 discovery broadcasts
        try
        {
            var wm = (global::Android.Net.Wifi.WifiManager?)_context.GetSystemService(Context.WifiService);
            if (wm != null)
            {
                _multicastLock = wm.CreateMulticastLock("OpenMixWearDiscovery");
                _multicastLock?.SetReferenceCounted(false);
                _multicastLock?.Acquire();
            }
        }
        catch (Exception ex) { Log.Warn(Tag, $"MulticastLock acquire skipped: {ex.Message}"); }

        // Background UDP auto-discovery responder for Wear OS companion app (port 5051)
        _ = Task.Run(async () =>
        {
            try
            {
                _udpDiscovery = new UdpClient(DiscoveryPort) { EnableBroadcast = true };
                Log.Info(Tag, $"Wear discovery responder listening on UDP :{DiscoveryPort}");
                while (!ct.IsCancellationRequested)
                {
                    var res = await _udpDiscovery.ReceiveAsync(ct);
                    var msg = Encoding.UTF8.GetString(res.Buffer).Trim();
                    if (msg.StartsWith("OPENMIX_DISCOVER", StringComparison.OrdinalIgnoreCase))
                    {
                        var ips = LanAddresses().ToArray();
                        var ip = ips.FirstOrDefault() ?? "127.0.0.1";
                        var reply = JsonSerializer.SerializeToUtf8Bytes(new { app = "OpenMix", ip, ips, port = Port, mode = _table.Mode.Id, hostName = HostDeviceLabel });
                        await _udpDiscovery.SendAsync(reply, reply.Length, res.RemoteEndPoint);
                    }
                }
            }
            catch (System.OperationCanceledException) { }
            catch (ObjectDisposedException) { }
            catch (Exception ex) { Log.Warn(Tag, $"Wear discovery error: {ex.Message}"); }
        }, ct);

        // Background watchdog: detect when Google TV Companion disconnects so phone audio restores automatically!
        _ = Task.Run(async () =>
        {
            while (!ct.IsCancellationRequested)
            {
                try { await Task.Delay(1500, ct); } catch { break; }
                bool nowConn = TvCompanionConnected;
                if (nowConn != _lastTvConnectedState)
                {
                    _lastTvConnectedState = nowConn;
                    ApplySettings();
                    _table.Touch();
                }
            }
        }, ct);

        // Background OpenMix PC presence detector: surfaces "PC REMOTE" in Mobile Settings ONLY while OpenMix PC is live on Wi-Fi!
        _ = Task.Run(async () =>
        {
            using var pingHttp = new HttpClient { Timeout = TimeSpan.FromMilliseconds(1500) };
            while (!ct.IsCancellationRequested)
            {
                try
                {
                    bool found = false;
                    var myIps = new HashSet<string>(LanAddresses(), StringComparer.OrdinalIgnoreCase) { "127.0.0.1", "localhost" };
                    try
                    {
                        using var udp = new UdpClient { EnableBroadcast = true };
                        var probe = Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");
                        foreach (var ep in BroadcastEndpoints(DiscoveryPort))
                            try { await udp.SendAsync(probe, probe.Length, ep); } catch { }
                        var deadline = DateTime.UtcNow.AddMilliseconds(900);
                        while (DateTime.UtcNow < deadline)
                        {
                            using var sub = CancellationTokenSource.CreateLinkedTokenSource(ct);
                            sub.CancelAfter(Math.Max(80, (int)(deadline - DateTime.UtcNow).TotalMilliseconds));
                            try
                            {
                                var res = await udp.ReceiveAsync(sub.Token);
                                var doc = JsonDocument.Parse(res.Buffer).RootElement;
                                string ip = doc.TryGetProperty("ip", out var ipEl) ? (ipEl.GetString() ?? res.RemoteEndPoint.Address.ToString()) : res.RemoteEndPoint.Address.ToString();
                                int port = doc.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : 5080;
                                string hName = doc.TryGetProperty("hostName", out var hnEl) ? (hnEl.GetString() ?? "OpenMix Device") : "OpenMix Device";
                                string pMode = doc.TryGetProperty("mode", out var pmEl) ? (pmEl.GetString() ?? "freestyle") : "freestyle";
                                string remoteIp = res.RemoteEndPoint.Address.ToString();
                                if (myIps.Contains(ip) || myIps.Contains(remoteIp)) continue;
                                bool isDesk = (doc.TryGetProperty("isDesktop", out var dkEl) && dkEl.ValueKind == JsonValueKind.True)
                                    || port == 5080
                                    || hName.Contains("PC", StringComparison.OrdinalIgnoreCase)
                                    || hName.Contains("Windows", StringComparison.OrdinalIgnoreCase);
                                string peerUrl = $"http://{remoteIp}:{port}";
                                _peers[peerUrl] = new DiscoveredPeer(peerUrl, hName, isDesk, pMode, DateTime.UtcNow);
                                if (isDesk)
                                {
                                    _pcPeerUrl = peerUrl;
                                    _pcPeerName = hName;
                                    _pcLastSeenUtc = DateTime.UtcNow;
                                    found = true;
                                }
                            }
                            catch { break; }
                        }
                        // Prune stale peers older than 22s
                        var nowUtc = DateTime.UtcNow;
                        foreach (var kv in _peers.ToArray())
                            if ((nowUtc - kv.Value.LastSeenUtc).TotalSeconds > 22)
                                _peers.TryRemove(kv.Key, out _);
                    }
                    catch { }

                    // Fallback heartbeat check on last known PC URL if UDP missed a beat
                    if (!found && !string.IsNullOrEmpty(_pcPeerUrl))
                    {
                        try
                        {
                            using var resp = await pingHttp.GetAsync(_pcPeerUrl + "/api/info", ct);
                            if (resp.IsSuccessStatusCode) _pcLastSeenUtc = DateTime.UtcNow;
                            else _pcLastSeenUtc = DateTime.MinValue;
                        }
                        catch { _pcLastSeenUtc = DateTime.MinValue; }
                    }

                    bool nowPc = PcConnected;
                    if (nowPc != _lastPcConnectedState)
                    {
                        _lastPcConnectedState = nowPc;
                        _table.Touch();
                        if (nowPc && _autoSyncProfile) _ = Task.Run(() => SyncProfileWithPeersAsync(null, ct));
                    }
                    if (_autoSyncProfile && _peers.Values.Any(p => (DateTime.UtcNow - p.LastSeenUtc).TotalSeconds < 24)
                        && DateTimeOffset.UtcNow.ToUnixTimeSeconds() - _lastProfileSyncUtc >= 28)
                    {
                        _ = Task.Run(() => SyncProfileWithPeersAsync(null, ct));
                    }
                }
                catch { }
                try { await Task.Delay(4500, ct); } catch { break; }
            }
        }, ct);

        // Background UID poller when Add to Collection screen is open
        _ = Task.Run(async () =>
        {
            var last = DateTime.MinValue;
            while (!ct.IsCancellationRequested)
            {
                try { await Task.Delay(250, ct); } catch { break; }
                if (!ClaimOpen || _claim.Busy) { last = DateTime.MinValue; continue; }
                if (!_claim.Dirty && DateTime.UtcNow - last < TimeSpan.FromSeconds(4)) continue;
                _claim.Dirty = false;
                last = DateTime.UtcNow;
                try
                {
                    var uids = await ReadBoardUidsAsync(ct);
                    _claim.Set(uids, _collection);
                    _table.Touch();
                }
                catch (Exception ex)
                {
                    Log.Warn(Tag, $"UID read failed: {ex.Message}");
                    _claim.Dirty = true;
                }
            }
        }, ct);
    }

    private void LoadSettings()
    {
        try
        {
            if (File.Exists(_settingsFile))
            {
                using var sd = JsonDocument.Parse(File.ReadAllText(_settingsFile));
                var r = sd.RootElement;
                if (r.TryGetProperty("music", out var mv)) _musicVol = Math.Clamp(mv.GetDouble(), 0, 1);
                if (r.TryGetProperty("effects", out var ev)) _fxVol = Math.Clamp(ev.GetDouble(), 0, 1);
                if (r.TryGetProperty("crowd", out var cv)) _crowdVol = Math.Clamp(cv.GetDouble(), 0, 1);
                if (r.TryGetProperty("reminders", out var rv)) _reminders = rv.GetBoolean();
                if (r.TryGetProperty("language", out var lv)) _language = lv.GetString() ?? "en";
                if (r.TryGetProperty("digitalCards", out var dv)) _digitalCards = dv.GetBoolean();
                if (r.TryGetProperty("bgColor", out var bgv) && bgv.GetString() is string bgs && bgs.StartsWith("#")) _bgColor = bgs;
                if (r.TryGetProperty("bgUseM3", out var m3v)) _bgUseM3 = m3v.GetBoolean();
                if (r.TryGetProperty("cardBoxScale", out var cbs)) _cardBoxScale = Math.Clamp(cbs.GetDouble(), 0.78, 1.12);
                if (r.TryGetProperty("cardBoxHeight", out var cbh)) _cardBoxHeight = Math.Clamp(cbh.GetInt32(), 250, 520);
                if (r.TryGetProperty("appIcon", out var aiv) && aiv.GetString() is string ais && AppIcons.Any(x => x.Id == ais)) _appIcon = ais;
                if (r.TryGetProperty("haptics", out var hv)) _haptics = hv.GetBoolean();
                if (r.TryGetProperty("keepAwake", out var kav)) _keepAwake = kav.GetBoolean();
                if (r.TryGetProperty("batteryNotif", out var bnv)) _batteryNotif = bnv.GetBoolean();
                if (r.TryGetProperty("vocalBoostDb", out var vbv)) _vocalBoostDb = Math.Clamp(vbv.GetDouble(), 0, 9);
                if (r.TryGetProperty("bassBoostDb", out var bbv)) _bassBoostDb = Math.Clamp(bbv.GetDouble(), 0, 12);
                if (r.TryGetProperty("classicDropMixMode", out var cmv)) _classicDropMixMode = cmv.GetBoolean();
                if (r.TryGetProperty("uiStyle", out var usv) && usv.GetString() is { Length: > 0 } us)
                    _uiStyle = NormalizeUiStyle(us);
                if (r.TryGetProperty("dropBeatMode", out var dbmv)) _dropBeatMode = dbmv.GetBoolean();
                if (r.TryGetProperty("vinylCrate3D", out var v3dv)) _vinylCrate3D = v3dv.GetBoolean();
                if (r.TryGetProperty("controllerRumble", out var crv) && crv.GetString() is { Length: > 0 } crs) _controllerRumble = crs.ToLowerInvariant();
                if (r.TryGetProperty("discordRpc", out var drpv)) _discordRpc = drpv.GetBoolean();
                if (r.TryGetProperty("discordClientId", out var dcid) && dcid.GetString() is { Length: > 0 } dcs) _discordClientId = dcs.Trim();
                if (r.TryGetProperty("discordRedirectUri", out var dru) && dru.GetString() is { Length: > 0 } drus) _discordRedirectUri = drus.Trim();
                if (r.TryGetProperty("discordWebhookUrl", out var dwu) && dwu.GetString() is string dwus) _discordWebhookUrl = dwus.Trim();
                if (r.TryGetProperty("liveLyrics", out var llv)) _liveLyrics = llv.GetBoolean();
            if (r.TryGetProperty("ambientEdgeFrame", out var aefv)) _ambientEdgeFrame = aefv.GetBoolean();
            if (r.TryGetProperty("spatialAudio", out var spav)) _spatialAudio = spav.GetBoolean();
                if (r.TryGetProperty("boardLedDimmer", out var bldv)) _boardLedDimmer = Math.Clamp(bldv.GetDouble(), 0.0, 1.0);
                if (r.TryGetProperty("boardAutoWake", out var bawv)) _boardAutoWake = bawv.GetBoolean();
                if (r.TryGetProperty("autoSyncProfile", out var aspv)) _autoSyncProfile = aspv.GetBoolean();
                if (r.TryGetProperty("settingsUpdatedUtc", out var suv)) _settingsUpdatedUtc = suv.GetInt64();
                if (r.TryGetProperty("sPenAirActions", out var spv)) _sPenAirActions = spv.GetBoolean();
            }
        }
        catch { }
        DetectActiveAppIcon();
        ApplySettings();
    }

    private void DetectActiveAppIcon()
    {
        try
        {
            var pm = _context.PackageManager;
            var pkg = _context.PackageName;
            if (pm == null || string.IsNullOrEmpty(pkg)) return;
            foreach (var ic in AppIcons)
            {
                var st = pm.GetComponentEnabledSetting(new ComponentName(pkg, ic.Alias));
                if (st == ComponentEnabledState.Enabled) { _appIcon = ic.Id; return; }
            }
        }
        catch { }
    }

    private void ApplyAppIcon(string iconId)
    {
        var chosen = AppIcons.FirstOrDefault(x => x.Id.Equals(iconId, StringComparison.OrdinalIgnoreCase));
        if (string.IsNullOrEmpty(chosen.Id)) return;
        _appIcon = chosen.Id;
        try
        {
            var pm = _context.PackageManager;
            var pkg = _context.PackageName;
            if (pm == null || string.IsNullOrEmpty(pkg)) return;
            // Enable the newly chosen launcher alias FIRST so the launcher never loses the app entry
            pm.SetComponentEnabledSetting(
                new ComponentName(pkg, chosen.Alias),
                ComponentEnabledState.Enabled,
                ComponentEnableOption.DontKillApp);
            foreach (var ic in AppIcons)
            {
                if (ic.Id == chosen.Id) continue;
                pm.SetComponentEnabledSetting(
                    new ComponentName(pkg, ic.Alias),
                    ComponentEnabledState.Disabled,
                    ComponentEnableOption.DontKillApp);
            }
            foreach (var oldAlias in RetiredIconAliases)
            {
                try
                {
                    pm.SetComponentEnabledSetting(
                        new ComponentName(pkg, oldAlias),
                        ComponentEnabledState.Disabled,
                        ComponentEnableOption.DontKillApp);
                }
                catch { }
            }
            Log.Info(Tag, $"Switched launcher icon to {chosen.Id} ({chosen.Alias})");
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"Failed switching launcher icon: {ex.Message}");
        }
    }

    private void ApplyLiveFxPad(string? fx)
    {
        if (_mix == null) return;
        lock (_liveFxLock)
        {
            foreach (var id in _liveFxIds) _mix.RemoveSlotEffect(id);
            _liveFxIds.Clear();
            SlotFxParams? p = (fx ?? "").ToLowerInvariant() switch
            {
                "filter" => new SlotFxParams(LowPass: (620, 1.9)),
                "crush"  => new SlotFxParams(Crush: (6, 8, 0.85)),
                "echo"   => new SlotFxParams(Delay: (0.75, 0.82, 0.56, 0.52)),
                "wah"    => new SlotFxParams(Wah: (260, 2600, 1.4, 2.8, 2.0, 0.5)),
                _        => null,
            };
            if (p != null)
            {
                for (int s = 0; s < 5; s++)
                    _liveFxIds.Add(_mix.AddSlotEffect(s, p));
                _activeFxName = (fx ?? "").ToLowerInvariant();
            }
            else
            {
                _activeFxName = "";
            }
        }
    }

    public void ReapplyAudioSettings() => ApplySettings();

    private void ApplySettings()
    {
        bool muteForTv = MuteLocalForTvAudio;
        bool muteForPause = _table.Paused;
        if (_mix != null)
        {
            _mix.MusicGain = (muteForTv || muteForPause) ? 0f : (float)(_musicVol * _musicVol);
            _mix.VocalBoostGain = (float)Math.Pow(10.0, _vocalBoostDb / 20.0);
            _mix.BassBoostDb = _bassBoostDb;
        }
        Loc.Language = _language;
        if (_director != null)
        {
            _director.SfxGain = muteForTv ? 0.0 : (0.6 * _fxVol * _fxVol);
            _director.CrowdGain = (muteForTv || muteForPause) ? 0.0 : (_crowdVol * _crowdVol);
        }
    }

    private void SaveSettings()
    {
        try
        {
            File.WriteAllText(_settingsFile, JsonSerializer.Serialize(new
            {
                music = _musicVol,
                effects = _fxVol,
                crowd = _crowdVol,
                reminders = _reminders,
                language = _language,
                digitalCards = _digitalCards,
                bgColor = _bgColor,
                bgUseM3 = _bgUseM3,
                cardBoxScale = _cardBoxScale,
                cardBoxHeight = _cardBoxHeight,
                appIcon = _appIcon,
                haptics = _haptics,
                keepAwake = _keepAwake,
                batteryNotif = _batteryNotif,
                vocalBoostDb = _vocalBoostDb,
                bassBoostDb = _bassBoostDb,
                classicDropMixMode = _classicDropMixMode,
                uiStyle = _uiStyle,
                dropBeatMode = _dropBeatMode,
                vinylCrate3D = _vinylCrate3D,
                controllerRumble = _controllerRumble,
                discordRpc = _discordRpc,
                discordClientId = _discordClientId,
                discordRedirectUri = _discordRedirectUri,
                discordWebhookUrl = _discordWebhookUrl,
                liveLyrics = _liveLyrics,
                ambientEdgeFrame = _ambientEdgeFrame,
                spatialAudio = _spatialAudio,
                dualBoardMode = _dualBoardMode,
                boardLedDimmer = _boardLedDimmer,
                boardAutoWake = _boardAutoWake,
                autoSyncProfile = _autoSyncProfile,
                settingsUpdatedUtc = _settingsUpdatedUtc,
                sPenAirActions = _sPenAirActions,
            }));
        }
        catch { }
    }

    private string GetM3Color()
    {
        try
        {
            if (Build.VERSION.SdkInt >= BuildVersionCodes.S)
            {
                int raw = _context.GetColor(global::Android.Resource.Color.SystemAccent1800);
                int r = (int)(((raw >> 16) & 0xFF) * 0.72);
                int g = (int)(((raw >> 8) & 0xFF) * 0.72);
                int b = (int)((raw & 0xFF) * 0.72);
                return $"#{r:X2}{g:X2}{b:X2}";
            }
        }
        catch { }
        return "#141024";
    }

    private string ResHex(int resId, string fallback)
    {
        try
        {
            if (Build.VERSION.SdkInt >= BuildVersionCodes.S)
            {
                int raw = _context.GetColor(resId);
                return $"#{(raw >> 16) & 0xFF:X2}{(raw >> 8) & 0xFF:X2}{raw & 0xFF:X2}";
            }
        }
        catch { }
        return fallback;
    }

    private object GetM3Palette() => new
    {
        surface = ResHex(global::Android.Resource.Color.SystemNeutral1900, "#12131A"),
        surfaceLow = ResHex(global::Android.Resource.Color.SystemNeutral1900, "#181922"),
        surfaceContainer = ResHex(global::Android.Resource.Color.SystemNeutral1800, "#21222E"),
        surfaceHigh = ResHex(global::Android.Resource.Color.SystemNeutral2800, "#2A2C3B"),
        surfaceHighest = ResHex(global::Android.Resource.Color.SystemNeutral2700, "#35384B"),
        primary = ResHex(global::Android.Resource.Color.SystemAccent1200, "#D0BCFF"),
        onPrimary = ResHex(global::Android.Resource.Color.SystemAccent1800, "#381E72"),
        primaryContainer = ResHex(global::Android.Resource.Color.SystemAccent1700, "#4F378B"),
        onPrimaryContainer = ResHex(global::Android.Resource.Color.SystemAccent1100, "#EADDFF"),
        secondary = ResHex(global::Android.Resource.Color.SystemAccent2200, "#CCC2DC"),
        secondaryContainer = ResHex(global::Android.Resource.Color.SystemAccent2700, "#4A4458"),
        tertiary = ResHex(global::Android.Resource.Color.SystemAccent3200, "#EFB8C8"),
        tertiaryContainer = ResHex(global::Android.Resource.Color.SystemAccent3700, "#633B48"),
        onSurface = ResHex(global::Android.Resource.Color.SystemNeutral1100, "#E6E1E5"),
        onSurfaceVariant = ResHex(global::Android.Resource.Color.SystemNeutral2200, "#CAC4D0"),
        outline = ResHex(global::Android.Resource.Color.SystemNeutral2500, "#938F99"),
    };

    private object SettingsView() => new
    {
        music = _musicVol,
        effects = _fxVol,
        crowd = _crowdVol,
        reminders = _reminders,
        language = _language,
        digitalCards = _digitalCards,
        bgColor = _bgColor,
        bgUseM3 = _bgUseM3,
        m3Color = GetM3Color(),
        m3Palette = GetM3Palette(),
        cardBoxScale = _cardBoxScale,
        cardBoxHeight = _cardBoxHeight,
        appIcon = _appIcon,
        haptics = _haptics,
        keepAwake = _keepAwake,
        batteryNotif = _batteryNotif,
        vocalBoostDb = _vocalBoostDb,
        bassBoostDb = _bassBoostDb,
        classicDropMixMode = _classicDropMixMode,
        uiStyle = _uiStyle,
        dropBeatMode = _dropBeatMode,
        vinylCrate3D = _vinylCrate3D,
        controllerRumble = _controllerRumble,
        discordRpc = _discordRpc,
        discordClientId = _discordClientId,
        discordRedirectUri = _discordRedirectUri,
        discordWebhookUrl = _discordWebhookUrl,
        discordConnected = _discordSdk.Connected,
        handoffPeerCount = _peers.Values.Count(p => (DateTime.UtcNow - p.LastSeenUtc).TotalSeconds < 22),
        liveLyrics = _liveLyrics,
        ambientEdgeFrame = _ambientEdgeFrame,
        spatialAudio = _spatialAudio,
        windowsMediaKeys = false,
        boardLedDimmer = _boardLedDimmer,
        dualBoardMode = _dualBoardMode,
        board2Connected = GetBoard2?.Invoke()?.IsConnected == true,
        board2Battery = GetBoard2Status?.Invoke()?.Battery ?? -1,
        boardAutoWake = _boardAutoWake,
        autoSyncProfile = _autoSyncProfile,
        lastProfileSyncUtc = _lastProfileSyncUtc,
        lastProfileSyncSummary = _lastProfileSyncSummary,
        syncPeers = _peers.Values.Where(p => (DateTime.UtcNow - p.LastSeenUtc).TotalSeconds < 24).Select(p => new { name = p.Name, url = p.Url, isDesktop = p.IsDesktop }).ToArray(),
        hasSPen = HasSPenDevice,
        sPenAirActions = HasSPenDevice && _sPenAirActions,
        hdmiConnected = GetHdmiStatus?.Invoke().Connected ?? false,
        hdmiActive = GetHdmiStatus?.Invoke().Active ?? false,
        hdmiName = GetHdmiStatus?.Invoke().Name ?? "",
        isDesktop = false,
        pcConnected = PcConnected,
        pcUrl = PcConnected ? _pcPeerUrl : null,
        pcName = PcConnected ? _pcPeerName : null,
        tvAudioOutput = _tvAudioOutput,
        tvCompanionConnected = TvCompanionConnected,
        tvCompanionReady = _tvCompanionReady,
        appIcons = AppIcons.Select(x => new { id = x.Id, name = x.Name, preview = $"/icons/{x.Id}.png" }).ToArray(),
        remapCount = _remaps.Count,
        languages = Loc.Languages.ToArray(),
        audio = _mix != null,
        board = _boardStatus.Enabled,
        version = "OpenMix Android 1.0 (unofficial; plays content imported from DropMix 1.9.0)",
    };

    private void LoadModePrefs()
    {
        try
        {
            if (File.Exists(_prefsFile))
            {
                var d = JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, string>>>(File.ReadAllText(_prefsFile));
                if (d != null)
                    foreach (var kv in d) _modePrefs[kv.Key] = kv.Value;
            }
        }
        catch { }
    }

    private void RememberPref(string mode, string key, string value)
    {
        if (!_modePrefs.TryGetValue(mode, out var d)) _modePrefs[mode] = d = new();
        d[key] = value;
        try { File.WriteAllText(_prefsFile, JsonSerializer.Serialize(_modePrefs)); } catch { }
    }

    private async Task HandleRequestAsync(HttpListenerContext ctx, CancellationToken ct)
    {
        try
        {
            var rawPath = ctx.Request.Url?.AbsolutePath ?? "/";
            var path = Uri.UnescapeDataString(rawPath).TrimStart('/');
            var method = ctx.Request.HttpMethod.ToUpperInvariant();

            // ---- SSE Streams ----
            if (method == "GET" && path.Equals("api/watch", StringComparison.OrdinalIgnoreCase))
            {
                await HandleWatchSseAsync(ctx, ct);
                return;
            }
            if (method == "GET" && path.Equals("api/levels", StringComparison.OrdinalIgnoreCase))
            {
                await HandleLevelsSseAsync(ctx, ct);
                return;
            }
            if (method == "GET" && path.Equals("api/stream", StringComparison.OrdinalIgnoreCase))
            {
                await HandlePlayerStreamSseAsync(ctx, ct);
                return;
            }

            // ---- Static ripped art / UI / fonts ----
            if (method == "GET" && path.StartsWith("ui/", StringComparison.OrdinalIgnoreCase))
            {
                await ServeUiAssetAsync(ctx, path["ui/".Length..]);
                return;
            }
            if (method == "GET" && path.StartsWith("art/", StringComparison.OrdinalIgnoreCase))
            {
                await ServeCardArtAsync(ctx, path["art/".Length..]);
                return;
            }
            if (method == "GET" && path.StartsWith("font/", StringComparison.OrdinalIgnoreCase))
            {
                await ServeFontAsync(ctx, path["font/".Length..]);
                return;
            }

            // ---- API routes ----
            if (path.StartsWith("api/", StringComparison.OrdinalIgnoreCase))
            {
                await HandleApiAsync(ctx, method, path[4..], ct);
                return;
            }

            // ---- Static web assets from APK Assets/wwwroot/ ----
            if (string.IsNullOrEmpty(path)) path = "index.html";
            await ServeWwwAssetAsync(ctx, path);
        }
        catch (Exception ex)
        {
            if (ex is not IOException and not ObjectDisposedException and not HttpListenerException and not System.OperationCanceledException)
                Log.Warn(Tag, $"Request error {ctx.Request.Url?.AbsolutePath}: {ex.Message}");
            try { ctx.Response.Close(); } catch { }
        }
    }

    // ==================== SSE Handlers ====================

    private async Task HandleWatchSseAsync(HttpListenerContext ctx, CancellationToken ct)
    {
        ctx.Response.ContentType = "text/event-stream; charset=utf-8";
        ctx.Response.Headers["Cache-Control"] = "no-cache";
        ctx.Response.Headers["X-Accel-Buffering"] = "no";
        long sent = -1;
        var lastBeat = DateTime.UtcNow;
        try
        {
            while (!ct.IsCancellationRequested && _server?.IsListening == true)
            {
                if (_table.Version != sent)
                {
                    var snap = _table.Snap();
                    sent = snap.Version;
                    var payload = $"event: state\ndata: {JsonSerializer.Serialize(Views.Of(snap), JsonOpts)}\n\n";
                    var bytes = Encoding.UTF8.GetBytes(payload);
                    await ctx.Response.OutputStream.WriteAsync(bytes, ct);
                    await ctx.Response.OutputStream.FlushAsync(ct);
                    lastBeat = DateTime.UtcNow;
                }
                else if (DateTime.UtcNow - lastBeat > TimeSpan.FromSeconds(10))
                {
                    var ping = Encoding.UTF8.GetBytes(": ping\n\n");
                    await ctx.Response.OutputStream.WriteAsync(ping, ct);
                    await ctx.Response.OutputStream.FlushAsync(ct);
                    lastBeat = DateTime.UtcNow;
                }
                await Task.Delay(50, ct);
            }
        }
        catch { }
        finally { try { ctx.Response.Close(); } catch { } }
    }

    private async Task HandleLevelsSseAsync(HttpListenerContext ctx, CancellationToken ct)
    {
        ctx.Response.ContentType = "text/event-stream; charset=utf-8";
        ctx.Response.Headers["Cache-Control"] = "no-cache";
        ctx.Response.Headers["X-Accel-Buffering"] = "no";
        try
        {
            while (!ct.IsCancellationRequested && _server?.IsListening == true)
            {
                string msg = _vu != null
                    ? $"data: {JsonSerializer.Serialize(_vu.Now(), JsonOpts)}\n\n"
                    : ": no audio\n\n";
                var bytes = Encoding.UTF8.GetBytes(msg);
                await ctx.Response.OutputStream.WriteAsync(bytes, ct);
                await ctx.Response.OutputStream.FlushAsync(ct);
                await Task.Delay(_vu != null ? 33 : 5000, ct);
            }
        }
        catch { }
        finally { try { ctx.Response.Close(); } catch { } }
    }

    private async Task HandlePlayerStreamSseAsync(HttpListenerContext ctx, CancellationToken ct)
    {
        ctx.Response.ContentType = "text/event-stream; charset=utf-8";
        ctx.Response.Headers["Cache-Control"] = "no-cache";
        ctx.Response.Headers["X-Accel-Buffering"] = "no";
        var token = ctx.Request.QueryString["token"] ?? "";

        if (!_table.Connect(token))
        {
            var kicked = Encoding.UTF8.GetBytes("event: kicked\ndata: {}\n\n");
            try
            {
                await ctx.Response.OutputStream.WriteAsync(kicked, ct);
                await ctx.Response.OutputStream.FlushAsync(ct);
            }
            catch { }
            try { ctx.Response.Close(); } catch { }
            return;
        }

        try
        {
            long sent = -1;
            var lastBeat = DateTime.UtcNow;
            while (!ct.IsCancellationRequested && _server?.IsListening == true)
            {
                if (_table.ByToken(token) == null)
                {
                    var kicked = Encoding.UTF8.GetBytes("event: kicked\ndata: {}\n\n");
                    await ctx.Response.OutputStream.WriteAsync(kicked, ct);
                    await ctx.Response.OutputStream.FlushAsync(ct);
                    break;
                }
                if (_table.Version != sent)
                {
                    var snap = _table.Snap(token);
                    sent = snap.Version;
                    var payload = $"event: state\ndata: {JsonSerializer.Serialize(Views.Of(snap), JsonOpts)}\n\n";
                    var bytes = Encoding.UTF8.GetBytes(payload);
                    await ctx.Response.OutputStream.WriteAsync(bytes, ct);
                    await ctx.Response.OutputStream.FlushAsync(ct);
                    lastBeat = DateTime.UtcNow;
                }
                else if (DateTime.UtcNow - lastBeat > TimeSpan.FromSeconds(10))
                {
                    var ping = Encoding.UTF8.GetBytes(": ping\n\n");
                    await ctx.Response.OutputStream.WriteAsync(ping, ct);
                    await ctx.Response.OutputStream.FlushAsync(ct);
                    lastBeat = DateTime.UtcNow;
                }
                await Task.Delay(80, ct);
            }
        }
        catch { }
        finally
        {
            _table.Disconnect(token);
            try { ctx.Response.Close(); } catch { }
        }
    }

    // ==================== API Router ====================

    private async Task HandleApiAsync(HttpListenerContext ctx, string method, string route, CancellationToken ct)
    {
        var r = route.ToLowerInvariant().TrimEnd('/');

        // ---- Card Audio Preview & Parallel Wild Stem Pre-Warm ----
        if (method == "GET" && r == "cards/preview")
        {
            await HandleCardPreviewAsync(ctx, ct);
            return;
        }
        if (method == "POST" && r == "cards/prewarm")
        {
            var cid = ctx.Request.QueryString["cid"];
            if (!string.IsNullOrWhiteSpace(cid) && ResolveCardOrRemap(cid.Trim()) is { } pwCard)
                PrewarmCardStemsInBackground(pwCard);
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }

        // ---- Instant phone state snapshot (also serves as proxy-safe fallback for SSE) ----
        if (method == "GET" && r == "state")
        {
            var tok = ctx.Request.QueryString["token"] ?? "";
            if (string.IsNullOrWhiteSpace(tok) || !_table.Heartbeat(tok))
            {
                await WriteJsonAsync(ctx, new { kicked = true }, 401);
                return;
            }
            await WriteJsonAsync(ctx, Views.Of(_table.Snap(tok)));
            return;
        }

        // ---- Info & Tables & Loc & Guide & Texts ----
        if (method == "GET" && r == "info")
        {
            var urls = LanAddresses().Select(ip => $"http://{ip}:{Port}/").ToArray();
            if (urls.Length == 0) urls = new[] { $"http://127.0.0.1:{Port}/" };
            await WriteJsonAsync(ctx, new { joinUrls = urls, port = Port, board = _boardStatus.Enabled, boardStatus = _boardStatus });
            return;
        }

        if (method == "GET" && r == "tables")
        {
            await WriteJsonAsync(ctx, BuildTablesView());
            return;
        }

        if (method == "GET" && r.StartsWith("loc/"))
        {
            var lang = route[4..];
            await WriteJsonAsync(ctx, Loc.Table(lang.Equals("current", StringComparison.OrdinalIgnoreCase) ? Loc.Language : lang));
            return;
        }

        if (method == "GET" && r == "guide")
        {
            var f = IOPath.Combine(_dataDir, "guide.json");
            if (File.Exists(f)) await WriteTextAsync(ctx, File.ReadAllText(f), "application/json; charset=utf-8");
            else await WriteStatusAsync(ctx, 404);
            return;
        }

        if (method == "GET" && r.StartsWith("text/"))
        {
            var name = route[5..].ToLowerInvariant();
            if (OpenMixTexts.Get(name) is { } own)
            {
                await WriteTextAsync(ctx, own, "text/plain; charset=utf-8");
                return;
            }
            if (name is "credits" or "eula" or "privacy")
            {
                var f = IOPath.Combine(_dataDir, "text", name + ".txt");
                if (File.Exists(f)) { await WriteTextAsync(ctx, File.ReadAllText(f), "text/plain; charset=utf-8"); return; }
            }
            await WriteStatusAsync(ctx, 404);
            return;
        }

        // ---- Settings ----
        if (method == "GET" && r == "settings")
        {
            await WriteJsonAsync(ctx, SettingsView());
            return;
        }
        if (method == "POST" && r == "settings")
        {
            var req = await ReadJsonAsync<SettingsRequest>(ctx);
            if (req != null)
            {
                if (req.Music is double m) _musicVol = Math.Clamp(m, 0, 1);
                if (req.Effects is double f) _fxVol = Math.Clamp(f, 0, 1);
                if (req.Crowd is double c) _crowdVol = Math.Clamp(c, 0, 1);
                if (req.Reminders is bool rem) _reminders = rem;
                if (req.DigitalCards is bool dc) _digitalCards = dc;
                if (req.BgUseM3 is bool m3) _bgUseM3 = m3;
                if (req.BgColor is string bgc && bgc.StartsWith("#") && bgc.Length is 4 or 7) _bgColor = bgc;
                if (req.CardBoxScale is double cbs) _cardBoxScale = Math.Clamp(cbs, 0.78, 1.12);
                if (req.CardBoxHeight is int cbh) _cardBoxHeight = Math.Clamp(cbh, 250, 520);
                if (req.AppIcon is string aic && !string.Equals(aic, _appIcon, StringComparison.OrdinalIgnoreCase))
                    ApplyAppIcon(aic);
                if (req.Haptics is bool hap) _haptics = hap;
                if (req.KeepAwake is bool ka) _keepAwake = ka;
                if (req.BatteryNotif is bool bn) _batteryNotif = bn;
                if (req.VocalBoostDb is double vb) _vocalBoostDb = Math.Clamp(vb, 0, 9);
                if (req.BassBoostDb is double bb) _bassBoostDb = Math.Clamp(bb, 0, 12);
                if (req.ClassicDropMixMode is bool cdm)
                {
                    _classicDropMixMode = cdm;
                    if (_classicDropMixMode && _table.Mode.Id is "overdrive" or "showdown" or "mixgrid")
                        _table.SetMode("freestyle", new Dictionary<string, string>());
                    _table.Touch();
                }
                if (req.UiStyle is { Length: > 0 } uis)
                {
                    _uiStyle = NormalizeUiStyle(uis);
                }
                if (req.DropBeatMode is bool dbm) _dropBeatMode = dbm;
                if (req.VinylCrate3D is bool vc3) _vinylCrate3D = vc3;
                if (req.ControllerRumble is { Length: > 0 } cr)
                    _controllerRumble = cr.Trim().ToLowerInvariant() is "off" or "light" or "strong" ? cr.Trim().ToLowerInvariant() : "light";
                if (req.DiscordRpc is bool drp) _discordRpc = drp;
                if (req.DiscordClientId is string dci)
                    _discordClientId = string.IsNullOrWhiteSpace(dci) ? DiscordSocialAndroidRpc.DefaultApplicationId : dci.Trim();
                if (req.DiscordRedirectUri is string dri)
                    _discordRedirectUri = string.IsNullOrWhiteSpace(dri) ? DiscordSocialAndroidRpc.OAuthRedirectUri : dri.Trim();
                if (req.DiscordWebhookUrl is string dwu)
                    _discordWebhookUrl = dwu.Trim();
                if (req.DiscordRpc is not null || req.DiscordClientId is not null || req.DiscordRedirectUri is not null)
                    _discordSdk.Configure(_discordRpc, _discordClientId, _discordRedirectUri);
                if (req.LiveLyrics is bool llb) _liveLyrics = llb;
                if (req.AmbientEdgeFrame is bool aefb) _ambientEdgeFrame = aefb;
                if (req.SpatialAudio is bool spab) _spatialAudio = spab;
                if (req.DualBoardMode is bool dualb)
                {
                    _dualBoardMode = dualb;
                    OnDualBoardModeChanged?.Invoke(dualb);
                }
                if (req.BoardLedDimmer is double bld) { _boardLedDimmer = Math.Clamp(bld, 0.0, 1.0); ApplyBoardDimmer(); }
                if (req.BoardAutoWake is bool baw) _boardAutoWake = baw;
                if (req.AutoSyncProfile is bool asp) _autoSyncProfile = asp;
                if (req.SPenAirActions is bool spa && HasSPenDevice) _sPenAirActions = spa;
                _settingsUpdatedUtc = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
                if (req.TvAudioOutput is bool tva)
                {
                    if (tva && !_tvAudioOutput)
                    {
                        _tvAudioHandoffAt = DateTime.UtcNow.AddMilliseconds(220);
                        _ = Task.Delay(250).ContinueWith(_ => { try { ApplySettings(); _table.Touch(); } catch { } });
                    }
                    _tvAudioOutput = tva;
                    _table.Touch();
                }
                if (req.Language is string lg && Loc.Languages.Contains(lg))
                {
                    _language = lg;
                    _table.Touch();
                }
                ApplySettings();
                SaveSettings();
            }
            await WriteJsonAsync(ctx, SettingsView());
            return;
        }

        // ---- Mode / Host / Studio / Pause / Button / UI SFX ----
        if (method == "POST" && r == "mode")
        {
            var req = await ReadJsonAsync<ModeRequest>(ctx) ?? new ModeRequest(null, null);
            string modeName = (req.Mode ?? "freestyle").ToLowerInvariant();
            if (_classicDropMixMode && modeName is "doubleboard" or "overdrive" or "showdown" or "mixgrid")
                modeName = "freestyle";
            var o = new Dictionary<string, string>(_modePrefs.TryGetValue(modeName, out var saved) ? saved : new Dictionary<string, string>());
            if (req.Options != null) foreach (var kv in req.Options) o[kv.Key] = kv.Value;
            o["leaderboard"] = _lanesBoard;
            o["lanesData"] = _lanesData;
            o["partyData"] = _partyData;
            o["mixgridData"] = _mixgridData;
            o["overdriveBoard"] = IOPath.Combine(_dataDir, "overdrive_leaderboard.json");
            o["showdownBoard"] = IOPath.Combine(_dataDir, "showdown_leaderboard.json");
            var res = _table.SetMode(modeName, o);
            if (res.Ok)
            {
                if (_walkthrough.Active) _walkthrough.Skip();
                bool wantDual = modeName == "doubleboard";
                if (wantDual != _dualBoardMode)
                {
                    _dualBoardMode = wantDual;
                    OnDualBoardModeChanged?.Invoke(wantDual);
                }
            }
            if (res.Ok) await WriteJsonAsync(ctx, new { ok = true });
            else await WriteJsonAsync(ctx, new { error = res.Error }, 400);
            return;
        }

        if (method == "GET" && r == "gamepad/state")
        {
            await WriteJsonAsync(ctx, GamepadService?.GetState() ?? new { connected = false, kind = "xbox", name = "", isDualSense = false, buttons = new bool[16], triggers = new float[2], axes = new float[4], touch = new { active = false, x = 0f, y = 0f, vx = 0f, pressed = false, fingers = 0 } });
            return;
        }
        if (method == "POST" && r == "gamepad/rumble")
        {
            var req = await ReadJsonAsync<GamepadRumbleRequest>(ctx);
            bool did = GamepadService?.Rumble(req?.Strong ?? 0.4, req?.Weak ?? 0.3, req?.DurationMs ?? 60) ?? false;
            await WriteJsonAsync(ctx, new { ok = true, pad = did });
            return;
        }
        if (method == "POST" && r == "gamepad/focus")
        {
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        if (method == "GET" && r == "hdmi/status")
        {
            var h = GetHdmiStatus?.Invoke() ?? (false, false, "");
            await WriteJsonAsync(ctx, new { connected = h.Connected, active = h.Active, name = h.Name });
            return;
        }
        if (method == "POST" && r == "hdmi/toggle")
        {
            var req = await ReadJsonAsync<PauseRequest>(ctx);
            var h = ToggleHdmiStage?.Invoke(req?.On) ?? (false, false, "");
            await WriteJsonAsync(ctx, new { ok = true, connected = h.Connected, active = h.Active, name = h.Name });
            return;
        }
        if (method == "POST" && r == "board/wake")
        {
            _triggerBoardRetry();
            if (_dualBoardMode)
            {
                var b2 = GetBoard2?.Invoke();
                if (b2 != null && !b2.IsConnected) b2.StartScan();
                else if (b2 == null) OnDualBoardModeChanged?.Invoke(true);
            }
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        if (method == "POST" && r == "board/disconnect")
        {
            OnDisconnectBoard?.Invoke();
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        if (method == "POST" && r == "board/dimmer")
        {
            var req = await ReadJsonAsync<LightsRequest>(ctx);
            _boardLedDimmer = Math.Clamp(req?.Offset ?? 1.0, 0.0, 1.0);
            ApplyBoardDimmer();
            SaveSettings();
            await WriteJsonAsync(ctx, new { ok = true, level = _boardLedDimmer });
            return;
        }
        if (method == "GET" && r == "board/diagnostics")
        {
            var b = _getBoard();
            var stacks = b?.Contents() ?? Enumerable.Range(0, 5).Select(_ => (IReadOnlyList<Cti>)Array.Empty<Cti>()).ToArray();
            var now = DateTime.UtcNow;
            var slotsDiag = Enumerable.Range(0, 5).Select(i =>
            {
                var st = stacks[i];
                var topCti = st.Count > 0 ? st[^1] : default;
                var card = st.Count > 0 ? _db.Resolve(topCti) : null;
                var lastUtc = b?.SlotLastReadUtc[i] ?? DateTime.MinValue;
                return new
                {
                    slot = i + 1,
                    stackCount = st.Count,
                    reads = b?.SlotReadCounts[i] ?? 0,
                    topCti = st.Count > 0 ? topCti.Value : 0,
                    topName = card?.Name ?? "",
                    topArtist = card?.Artist ?? "",
                    lastReadAgoSec = lastUtc == DateTime.MinValue ? -1 : Math.Round((now - lastUtc).TotalSeconds, 1),
                };
            }).ToArray();
            int bat = _boardStatus.Battery;
            double estV = bat >= 0 ? Math.Round(4.4 + (bat / 100.0) * 1.6, 2) : 0;
            object[] hist;
            lock (_boardBattLock) hist = _boardBattHistory.Select(x => (object)new { ts = x.Ts, pct = x.Pct }).ToArray();
            await WriteJsonAsync(ctx, new
            {
                board1 = new
                {
                    enabled = _boardStatus.Enabled,
                    state = _boardStatus.State,
                    connected = b?.IsConnected ?? false,
                    name = b?.DeviceName ?? _boardStatus.Name ?? "",
                    firmware = _boardStatus.Firmware ?? "",
                    address = b?.DeviceAddress ?? "",
                    rssi = b?.LastRssi ?? 0,
                    battery = bat,
                    voltageEst = estV,
                    low = _boardStatus.BatteryLow,
                    critical = _boardStatus.BatteryCritical,
                    slots = slotsDiag,
                    batteryHistory = hist,
                },
                board2 = new
                {
                    enabled = _dualBoardMode,
                    state = GetBoard2Status?.Invoke()?.State ?? (_dualBoardMode ? "searching" : "off"),
                    connected = GetBoard2?.Invoke()?.IsConnected ?? false,
                    name = GetBoard2?.Invoke()?.DeviceName ?? GetBoard2Status?.Invoke()?.Name ?? "",
                    firmware = GetBoard2Status?.Invoke()?.Firmware ?? "",
                    address = GetBoard2?.Invoke()?.DeviceAddress ?? "",
                    rssi = GetBoard2?.Invoke()?.LastRssi ?? 0,
                    battery = GetBoard2Status?.Invoke()?.Battery ?? -1,
                },
                ledDimmer = _boardLedDimmer,
                autoWake = _boardAutoWake,
                dualBoardMode = _dualBoardMode,
            });
            return;
        }
        if (method == "GET" && r == "custompacks")
        {
            await WriteJsonAsync(ctx, new { packs = _customPacks.All() });
            return;
        }
        if (method == "POST" && r == "custompacks/save")
        {
            var req = await ReadJsonAsync<CustomPackSaveRequest>(ctx);
            var p = _customPacks.Upsert(req?.Id, req?.Name ?? "My Pack", req?.Icon ?? "om_custom", req?.Color);
            _remaps.InvalidateCache();
            _table.Touch();
            _ = Task.Run(() => SyncProfileWithPeersAsync(null, _cts?.Token ?? CancellationToken.None));
            await WriteJsonAsync(ctx, new { ok = true, pack = p, packs = _customPacks.All() });
            return;
        }
        if (method == "POST" && r == "custompacks/delete")
        {
            var req = await ReadJsonAsync<CustomPackDeleteRequest>(ctx);
            bool ok = !string.IsNullOrWhiteSpace(req?.Id) && _customPacks.Delete(req.Id);
            if (ok) _remaps.InvalidateCache();
            _table.Touch();
            await WriteJsonAsync(ctx, new { ok, packs = _customPacks.All() });
            return;
        }

        if (method == "GET" && r == "local/state")
        {
            await WriteJsonAsync(ctx, _table.GetLocalPlayState());
            return;
        }
        if (method == "POST" && r == "local/play")
        {
            var req = await ReadJsonAsync<DigitalPlayRequest>(ctx);
            var res = _table.LocalPlay(req?.Cid ?? "", req?.Pad ?? -1);
            if (res.Ok) await WriteJsonAsync(ctx, new { ok = true });
            else await WriteJsonAsync(ctx, new { error = res.Error }, 400);
            return;
        }
        if (method == "POST" && r == "local/clear")
        {
            var req = await ReadJsonAsync<DigitalClearRequest>(ctx);
            var res = _table.LocalClear(req?.Pad ?? -1);
            if (res.Ok) await WriteJsonAsync(ctx, new { ok = true });
            else await WriteJsonAsync(ctx, new { error = res.Error }, 400);
            return;
        }
        if (method == "POST" && r == "local/draw")
        {
            var res = _table.LocalDraw();
            if (res.Ok) await WriteJsonAsync(ctx, new { ok = true });
            else await WriteJsonAsync(ctx, new { error = res.Error }, 400);
            return;
        }
        if (method == "POST" && r == "local/button")
        {
            var res = _table.LocalButton();
            if (res.Ok) await WriteJsonAsync(ctx, new { ok = true });
            else await WriteJsonAsync(ctx, new { error = res.Error }, 400);
            return;
        }
        if (method == "POST" && r == "local/search")
        {
            var req = await ReadJsonAsync<DigitalPlayRequest>(ctx);
            var res = _table.LocalSearch(req?.Cid ?? "");
            if (res.Ok) await WriteJsonAsync(ctx, new { ok = true });
            else await WriteJsonAsync(ctx, new { error = res.Error }, 400);
            return;
        }

        if (method == "POST" && r == "host")
        {
            var req = await ReadJsonAsync<HostRequest>(ctx) ?? new HostRequest(null, null);
            var args = req.Args ?? new Dictionary<string, string>();
            var res = _table.HostAction(req.Action ?? "", args);
            if (res.Ok)
            {
                string mid = _table.Mode.Id;
                if (req.Action == "options")
                    foreach (var k in new[] { "score", "timer" })
                        if (args.TryGetValue(k, out var v)) RememberPref(mid, k, v);
                if (req.Action == "difficulty" && args.TryGetValue("value", out var dv))
                {
                    if (mid == "lanes") RememberPref(mid, "hard", dv.Equals("hard", StringComparison.OrdinalIgnoreCase) ? "1" : "0");
                    else RememberPref(mid, "difficulty", dv);
                }
                if (mid == "overdrive" && req.Action is "speed" or "lives" or "players" && args.TryGetValue("value", out var ov))
                    RememberPref(mid, req.Action, ov);
                if (mid == "showdown" && req.Action is "players" or "settime" or "rounds" && args.TryGetValue("value", out var sv))
                    RememberPref(mid, req.Action == "settime" ? "setTime" : req.Action, sv);
                await WriteJsonAsync(ctx, new { ok = true });
            }
            else await WriteJsonAsync(ctx, new { error = res.Error }, 400);
            return;
        }

        if (method == "POST" && r == "studio")
        {
            var req = await ReadJsonAsync<StudioRequest>(ctx) ?? new StudioRequest(null, null, null);
            if (_director == null) { await WriteJsonAsync(ctx, new { error = "Audio is off." }, 400); return; }
            if (_table.Mode.Id is not ("freestyle" or "doubleboard")) { await WriteJsonAsync(ctx, new { error = "The studio controls are for Freestyle." }, 400); return; }
            switch (req.Action)
            {
                case "open": _director.SetStudioOpen(req.Value is null || req.Value > 0); break;
                case "tempo": _director.SetTempo(req.Value ?? 120); break;
                case "tempoStep": _director.SetTempo(_director.Master.Tempo + (req.Value ?? 1)); break;
                case "key": _director.StepKey((int)(req.Value ?? 1)); break;
                case "mode": _director.ToggleMode(); break;
                case "transition": _director.RandomTransition(); break;
                case "fxpad":
                    ApplyLiveFxPad(req.Fx);
                    break;
                case "volume":
                    if (req.Part is int pt and >= 0 and <= 1)
                        _director.SetSlotPartVolume(req.Slot ?? 0, pt, req.Value ?? 0.683);
                    else
                        _director.SetSlotVolume(req.Slot ?? 0, req.Value ?? 0.683);
                    break;
                default: await WriteJsonAsync(ctx, new { error = "Unknown studio action." }, 400); return;
            }
            _table.Touch();
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }

        if (method == "POST" && r == "pause")
        {
            var req = await ReadJsonAsync<PauseRequest>(ctx);
            _table.Paused = req?.On ?? false;
            ApplySettings();
            _table.Touch();
            await WriteJsonAsync(ctx, new { paused = _table.Paused });
            return;
        }

        if (method == "POST" && r == "uisfx")
        {
            var req = await ReadJsonAsync<MixRequest>(ctx);
            if (req?.Name is "button_select" or "slider_" or "SplashAnim" or "card_removed_scratch" or "card_removed_fall" or "card_inspect")
                _director?.UiSfx(req.Name);
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }

        if (method == "POST" && r == "button")
        {
            var req = await ReadJsonAsync<TokenRequest>(ctx);
            await WriteActionResultAsync(ctx, req?.Token, _table.Button(req?.Token));
            return;
        }

        // ---- Players & Phone Controller routes ----
        if (method == "GET" && r == "players")
        {
            await WriteJsonAsync(ctx, _table.Snap().Players);
            return;
        }
        if (method == "POST" && r == "kick")
        {
            var req = await ReadJsonAsync<KickRequest>(ctx);
            await WriteJsonAsync(ctx, new { ok = !string.IsNullOrWhiteSpace(req?.Name) && _table.RemovePlayer(req!.Name!) });
            return;
        }
        if (method == "POST" && r == "join")
        {
            var req = await ReadJsonAsync<JoinRequest>(ctx) ?? new JoinRequest(null, null);
            var jr = _table.Join(req.Name ?? "", req.Token);
            if (jr.Outcome == JoinOutcome.InvalidName) await WriteJsonAsync(ctx, new { error = "Pick a name (1–24 characters)." }, 400);
            else if (jr.Outcome == JoinOutcome.NameInUse) await WriteJsonAsync(ctx, new { error = $"\"{jr.Name}\" is playing on another device right now." }, 409);
            else await WriteJsonAsync(ctx, new { token = jr.Token, name = jr.Name, outcome = jr.Outcome.ToString() });
            return;
        }
        if (method == "POST" && r == "leave")
        {
            var req = await ReadJsonAsync<TokenRequest>(ctx);
            var p = _table.ByToken(req?.Token);
            if (p == null) { await WriteStatusAsync(ctx, 401); return; }
            _table.RemovePlayer(p.Name);
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        if (method == "POST" && r == "play")
        {
            var req = await ReadJsonAsync<PlayRequest>(ctx) ?? new PlayRequest(null, null, 0);
            await WriteActionResultAsync(ctx, req.Token, _table.Play(req.Token ?? "", req.Cid ?? "", req.Pad));
            return;
        }
        if (method == "POST" && r == "draw")
        {
            var req = await ReadJsonAsync<TokenRequest>(ctx) ?? new TokenRequest(null);
            await WriteActionResultAsync(ctx, req.Token, _table.Draw(req.Token ?? ""));
            return;
        }
        if (method == "POST" && r == "clear")
        {
            var req = await ReadJsonAsync<PadRequest>(ctx) ?? new PadRequest(null, 0);
            await WriteActionResultAsync(ctx, req.Token, _table.ClearPad(req.Token ?? "", req.Pad));
            return;
        }
        if (method == "POST" && r == "undo")
        {
            var req = await ReadJsonAsync<TokenRequest>(ctx) ?? new TokenRequest(null);
            await WriteActionResultAsync(ctx, req.Token, _table.Undo(req.Token ?? ""));
            return;
        }
        if (method == "POST" && r == "team")
        {
            var req = await ReadJsonAsync<TeamRequest>(ctx) ?? new TeamRequest(null, null);
            await WriteActionResultAsync(ctx, req.Token, _table.SetTeam(req.Token ?? "", Enum.TryParse<Side>(req.Team, true, out var s) ? s : Side.None));
            return;
        }
        if (method == "POST" && r == "action")
        {
            var req = await ReadJsonAsync<ModeActionRequest>(ctx) ?? new ModeActionRequest(null, null, null);
            await WriteActionResultAsync(ctx, req.Token, _table.ModeAction(req.Token ?? "", req.Action ?? "", req.Arg));
            return;
        }

        // ---- Digital Cards drawer (Settings-toggled digital card placement) ----
        if (method == "GET" && r == "cards")
        {
            var deckMap = _decks.Decks.ToDictionary(d => d.Icon, d => d.Name, StringComparer.OrdinalIgnoreCase);
            var customPackMap = _customPacks.All().ToDictionary(p => p.Id, p => p.Name, StringComparer.OrdinalIgnoreCase);
            var official = _table.AllCards
                .OrderBy(c => PackTypeRank(c.Type)).ThenBy(c => c.Power).ThenBy(c => c.Name, StringComparer.OrdinalIgnoreCase)
                .Select(c => (object)new
                {
                    cid = c.Cid,
                    name = c.Name,
                    artist = c.Artist,
                    type = c.Type.ToString(),
                    power = c.Power,
                    bpm = Math.Round(c.Tempo),
                    key = c.Key.ToString(),
                    mode = c.Mode.ToString(),
                    image = c.ImageName,
                    icon = c.Icon,
                    deck = deckMap.TryGetValue(c.Icon, out var dn) ? dn : c.Icon,
                    isCustom = false,
                });
            var customs = _remaps.All().Select(rm =>
            {
                var eff = _remaps.BuildEffectiveCard(rm, _db);
                if (eff == null) return null;
                string pkName = !string.IsNullOrWhiteSpace(rm.CustomPack)
                    ? (customPackMap.TryGetValue(rm.CustomPack, out var cpn) ? cpn : (deckMap.TryGetValue(rm.CustomPack, out var opn) ? opn : rm.CustomPack))
                    : "Custom Cards";
                return (object)new
                {
                    cid = $"remap_{rm.Uid}",
                    name = eff.Name,
                    artist = eff.Artist,
                    type = eff.Type.ToString(),
                    power = eff.Power,
                    bpm = Math.Round(eff.Tempo),
                    key = eff.Key.ToString(),
                    mode = eff.Mode.ToString(),
                    image = eff.ImageName,
                    icon = !string.IsNullOrWhiteSpace(rm.CustomPack) ? rm.CustomPack : "om_custom",
                    deck = pkName,
                    isCustom = true,
                };
            }).Where(x => x != null)!;
            await WriteJsonAsync(ctx, customs.Concat(official).ToArray());
            return;
        }
        if (method == "POST" && r == "digital/play")
        {
            var req = await ReadJsonAsync<DigitalPlayRequest>(ctx);
            if (req == null || string.IsNullOrEmpty(req.Cid) || req.Pad is < 0 or > 4)
            {
                await WriteJsonAsync(ctx, new { error = "Invalid card or slot." }, 400);
                return;
            }
            var card = ResolveCardOrRemap(req.Cid);
            if (card == null) { await WriteJsonAsync(ctx, new { error = "Unknown card." }, 404); return; }
            _table.BoardCard(req.Pad, card, true);
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        if (method == "POST" && r == "digital/clear")
        {
            var req = await ReadJsonAsync<DigitalClearRequest>(ctx);
            if (req == null || req.Pad is < 0 or > 4)
            {
                await WriteJsonAsync(ctx, new { error = "Invalid slot." }, 400);
                return;
            }
            var top = _table.Top(req.Pad);
            if (top != null) _table.BoardCard(req.Pad, top, false);
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }

        // ---- Decks & Badges ----
        if (method == "GET" && r == "decks")
        {
            await WriteJsonAsync(ctx, DecksView());
            return;
        }
        if (method == "POST" && r == "decks")
        {
            // Virtual deck system removed — always keep all decks and cards active
            _table.SetActiveDecks(null);
            try { if (File.Exists(_decksFile)) File.Delete(_decksFile); } catch { }
            await WriteJsonAsync(ctx, DecksView());
            return;
        }

        if (method == "GET" && r == "badges")
        {
            await WriteJsonAsync(ctx, _badges.View(cid => _db.ResolveCid(cid)?.Mode.ToString()));
            return;
        }

        // ---- Deck Builder ----
        if (method == "POST" && r == "deckbuilder")
        {
            var req = await ReadJsonAsync<DeckBuilderRequest>(ctx);
            DeckBuilderOpen = req?.Open ?? false;
            await WriteJsonAsync(ctx, new { open = DeckBuilderOpen });
            return;
        }
        if (method == "GET" && r == "deckbuilder")
        {
            List<(int Slot, Card Card)> on;
            lock (_boardOn) on = _boardOn.ToList();
            await WriteJsonAsync(ctx, new
            {
                open = DeckBuilderOpen,
                board = _boardStatus.State,
                cards = on.Select(x => new
                {
                    slot = x.Slot,
                    cid = x.Card.Cid,
                    name = x.Card.Name,
                    type = x.Card.Type.ToString(),
                    power = x.Card.Power,
                    image = x.Card.ImageName,
                    known = !x.Card.Cid.StartsWith("unknown_"),
                }).ToArray(),
            });
            return;
        }

        // ---- Collection Claim (Add to Collection) ----
        if (method == "POST" && r == "collection/claim")
        {
            var req = await ReadJsonAsync<DeckBuilderRequest>(ctx);
            ClaimOpen = req?.Open ?? false;
            _claim.Dirty = true;
            if (ClaimOpen) _claim.Message = null;
            await WriteJsonAsync(ctx, new { open = ClaimOpen });
            return;
        }
        if (method == "GET" && r == "collection/claim")
        {
            await WriteJsonAsync(ctx, _claim.View(ClaimOpen, _boardStatus.State, _collection, _db));
            return;
        }
        if (method == "POST" && r == "collection/claim/add")
        {
            await HandleClaimAddAsync(ctx, ct);
            return;
        }
        if (method == "POST" && r == "collection/reset")
        {
            _collection.Reset();
            _claim.Dirty = true;
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }

        // ---- Card Content info ----
        if (method == "GET" && r == "cardcontent")
        {
            var owned = _collection.OwnedCids();
            int downloaded = 0;
            long bytes = 0;
            try
            {
                if (Directory.Exists(_thumbDir))
                    foreach (var f in Directory.EnumerateFiles(_thumbDir)) bytes += new FileInfo(f).Length;
                if (Directory.Exists(_pngDir))
                    foreach (var f in Directory.EnumerateFiles(_pngDir)) bytes += new FileInfo(f).Length;
                foreach (var cid in owned)
                {
                    var c = _db.ResolveCid(cid);
                    if (c == null) continue;
                    if (File.Exists(IOPath.Combine(_thumbDir, c.ImageName + ".jpg")) || File.Exists(IOPath.Combine(_pngDir, c.ImageName + ".png")))
                        downloaded++;
                }
            }
            catch { }
            await WriteJsonAsync(ctx, new { owned = owned.Count, downloaded, storedMB = Math.Round(bytes / 1048576.0, 1) });
            return;
        }
        if (method == "POST" && r.StartsWith("cardcontent/"))
        {
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }

        // ---- Saved Mixes ----
        if (method == "GET" && r == "mixes")
        {
            await WriteJsonAsync(ctx, _mixes.All().Select(x => MixSummary(x.Id, x.S, x.Default)).ToArray());
            return;
        }
        if (method == "GET" && r == "mixes/export-sync")
        {
            var all = _mixes.UserSnapshots();
            string myOrigin = IsTvDevice() ? "TV" : "Phone";
            foreach (var s in all) if (string.IsNullOrWhiteSpace(s.OriginDevice)) s.OriginDevice = myOrigin;
            await WriteJsonAsync(ctx, new
            {
                deviceName = HostDeviceLabel,
                mixes = all,
                customArtFiles = MixUtil.ReferencedCustomArt(all, _customArtDir),
                customAudioFiles = MixUtil.ReferencedCustomAudio(all, _customAudioDir),
            });
            return;
        }
        if (method == "POST" && r == "mixes/import-sync")
        {
            var req = await ReadJsonAsync<MixImportSyncRequest>(ctx);
            int added = req?.Mixes is { Length: > 0 } ? _mixes.MergeMany(req.Mixes, "PC") : 0;
            if (added > 0) _table.Touch();
            await WriteJsonAsync(ctx, new { ok = true, added, total = _mixes.UserCount });
            return;
        }
        if (method == "GET" && r == "update/check")
        {
            await HandleUpdateCheckAsync(ctx, ct);
            return;
        }
        if (method == "GET" && r == "update/status")
        {
            await WriteJsonAsync(ctx, GetUpdateStatusPayload());
            return;
        }
        if (method == "POST" && r == "update/install")
        {
            var req = await ReadJsonAsync<UpdateInstallRequest>(ctx);
            await HandleUpdateInstallAsync(ctx, req, ct);
            return;
        }
        if (method == "GET" && r == "autodj")
        {
            await WriteJsonAsync(ctx, _autoDj.GetStatus());
            return;
        }
        if (method == "POST" && r == "autodj")
        {
            var req = await ReadJsonAsync<AutoDjRequest>(ctx);
            if (req?.Enabled == true)
            {
                _autoDj.Start(req.PaceBars, req.Genre);
                if (_context is MainActivity ma) ma.SetExternalAudioPaused(false);
                AutoDjMediaService.StartOrRefresh(_context);
            }
            else if (req?.Enabled == false)
            {
                _autoDj.Stop();
                AutoDjMediaService.StopService(_context);
            }
            else
            {
                _autoDj.Configure(req?.PaceBars, req?.Genre);
                if (_autoDj.Enabled) AutoDjMediaService.StartOrRefresh(_context);
            }
            await WriteJsonAsync(ctx, _autoDj.GetStatus());
            return;
        }
        if (method == "POST" && r == "autodj/next")
        {
            _autoDj.NextMix();
            if (_autoDj.Enabled) AutoDjMediaService.StartOrRefresh(_context);
            await WriteJsonAsync(ctx, _autoDj.GetStatus());
            return;
        }
        if (method == "POST" && r == "autodj/swap")
        {
            _autoDj.SwapOne();
            if (_autoDj.Enabled) AutoDjMediaService.StartOrRefresh(_context);
            await WriteJsonAsync(ctx, _autoDj.GetStatus());
            return;
        }
        if (method == "GET" && r == "ai/art/status")
        {
            string? pcUrl = await ResolvePcUrlForAiAsync(ct);
            if (string.IsNullOrEmpty(pcUrl))
            {
                await WriteJsonAsync(ctx, new { available = false, ready = false, loading = false, stage = "pc_offline", gpu = "", error = "Start OpenMix on your PC (same Wi-Fi) to use RTX 4090 AI Art!" });
                return;
            }
            try
            {
                using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
                var txt = await http.GetStringAsync(pcUrl + "/api/ai/art/status", ct);
                await WriteTextAsync(ctx, txt, "application/json; charset=utf-8", 200);
            }
            catch
            {
                await WriteJsonAsync(ctx, new { available = false, ready = false, loading = false, stage = "pc_offline", gpu = "", error = "PC AI engine unreachable on Wi-Fi." });
            }
            return;
        }
        if (method == "POST" && r == "ai/art/warmup")
        {
            string? pcUrl = await ResolvePcUrlForAiAsync(ct);
            if (string.IsNullOrEmpty(pcUrl)) { await WriteJsonAsync(ctx, new { ok = false }); return; }
            try
            {
                using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
                var resp = await http.PostAsync(pcUrl + "/api/ai/art/warmup", new StringContent("{}", Encoding.UTF8, "application/json"), ct);
                await WriteTextAsync(ctx, await resp.Content.ReadAsStringAsync(ct), "application/json; charset=utf-8", (int)resp.StatusCode);
            }
            catch { await WriteJsonAsync(ctx, new { ok = false }); }
            return;
        }
        if (method == "POST" && r == "ai/art/generate")
        {
            string? pcUrl = await ResolvePcUrlForAiAsync(ct);
            if (string.IsNullOrEmpty(pcUrl))
            {
                await WriteJsonAsync(ctx, new { ok = false, error = "OpenMix PC is not connected on Wi-Fi." }, 400);
                return;
            }
            try
            {
                using var sr = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
                string body = await sr.ReadToEndAsync();
                // If mobile has a local remapped audioFile, inline its bytes (up to 6 MB) so PC RTX 4090 can listen to it!
                try
                {
                    var obj = JsonSerializer.Deserialize<Dictionary<string, object?>>(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    if (obj != null
                        && (!obj.TryGetValue("audioBase64", out var ab) || ab == null || string.IsNullOrWhiteSpace(ab.ToString()))
                        && obj.TryGetValue("audioFile", out var af) && af != null && !string.IsNullOrWhiteSpace(af.ToString()))
                    {
                        string safe = IOPath.GetFileName(af.ToString()!);
                        string full = IOPath.Combine(_customAudioDir, safe);
                        if (File.Exists(full) && new FileInfo(full).Length <= 20 * 1024 * 1024)
                        {
                            obj["audioBase64"] = Convert.ToBase64String(await File.ReadAllBytesAsync(full, ct));
                            body = JsonSerializer.Serialize(obj);
                        }
                    }
                }
                catch { }
                using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
                var resp = await http.PostAsync(pcUrl + "/api/ai/art/generate", new StringContent(body, Encoding.UTF8, "application/json"), ct);
                await WriteTextAsync(ctx, await resp.Content.ReadAsStringAsync(ct), "application/json; charset=utf-8", (int)resp.StatusCode);
            }
            catch (Exception ex)
            {
                await WriteJsonAsync(ctx, new { ok = false, error = ex.Message }, 500);
            }
            return;
        }
        if (method == "POST" && r == "slots/swap")
        {
            var req = await ReadJsonAsync<SlotSwapRequest>(ctx);
            if (req == null) { await WriteJsonAsync(ctx, new { error = "Invalid swap request." }, 400); return; }
            var res = _table.SwapSlots(req.From, req.To);
            if (!res.Ok) { await WriteJsonAsync(ctx, new { error = res.Error }, 400); return; }
            if (_director != null && req.From is >= 0 and < MixEngine.MaxSlots && req.To is >= 0 and < MixEngine.MaxSlots && req.From != req.To)
            {
                double vFrom = _director.Volume(req.From);
                double vTo = _director.Volume(req.To);
                _director.SetSlotVolume(req.From, vTo);
                _director.SetSlotVolume(req.To, vFrom);
            }
            _table.Touch();
            await WriteJsonAsync(ctx, new { ok = true, from = req.From, to = req.To });
            return;
        }
        if (method == "GET" && r == "profile/export")
        {
            await WriteJsonAsync(ctx, BuildProfileExportPayload());
            return;
        }
        if (method == "POST" && r == "profile/import")
        {
            var payload = await ReadJsonAsync<ProfileImportPayload>(ctx);
            if (payload == null) { await WriteJsonAsync(ctx, new { error = "Invalid profile payload." }, 400); return; }
            var m = ApplyProfileImportPayload(payload, payload.IsDesktop ? "PC" : "Phone");
            await WriteJsonAsync(ctx, new { ok = true, packsMerged = m.Packs, remapsMerged = m.Remaps, mixesMerged = m.Mixes, settingsSynced = m.SettingsApplied });
            return;
        }
        if (method == "POST" && r == "profile/sync")
        {
            var req = await ReadJsonAsync<MixSyncRequest>(ctx);
            await WriteJsonAsync(ctx, await SyncProfileWithPeersAsync(req?.PeerUrl, ct));
            return;
        }
        if (method == "POST" && r == "mixes/sync")
        {
            var req = await ReadJsonAsync<MixSyncRequest>(ctx);
            var res = await SyncMixesWithPeerAsync(req?.PeerUrl, ct, 2000);
            if (!res.Ok)
            {
                await WriteJsonAsync(ctx, new { error = res.Error ?? "Could not sync mixes." }, 400);
                return;
            }
            await WriteJsonAsync(ctx, new
            {
                ok = true,
                peerName = res.PeerName,
                peerUrl = res.PeerUrl,
                pulled = res.Pulled,
                pushed = res.Pushed,
                filesDownloaded = res.FilesDownloaded,
                filesUploaded = res.FilesUploaded,
                total = _mixes.UserCount,
            });
            return;
        }
        if (method == "POST" && r == "mixes/save")
        {
            await HandleSaveMixAsync(ctx);
            return;
        }
        // ---- Wear OS / Google TV Companion API ----
        if (method == "GET" && r == "wear/status")
        {
            var qs = ctx.Request.QueryString;
            if (!IsTvDevice() && string.Equals(qs["tv"], "1", StringComparison.Ordinal))
            {
                bool wasConn = TvCompanionConnected;
                _tvCompanionLastSeen = DateTime.UtcNow;
                _tvCompanionReady = string.Equals(qs["tvReady"], "1", StringComparison.Ordinal);
                if (!wasConn)
                {
                    _lastTvConnectedState = true;
                    ApplySettings();
                    _table.Touch();
                }
            }
            await WriteJsonAsync(ctx, BuildWearStatus());
            return;
        }
        if (method == "GET" && r == "wear/vu")
        {
            await WriteJsonAsync(ctx, _vu?.NowLevels() ?? new float[5]);
            return;
        }
        if (method == "GET" && r == "wear/library")
        {
            await WriteJsonAsync(ctx, BuildWearLibrary());
            return;
        }
        if (method == "POST" && r == "wear/action")
        {
            var req = await ReadJsonAsync<WearActionRequest>(ctx);
            await HandleWearActionAsync(ctx, req);
            return;
        }
        if (method == "POST" && r == "mixes/play")
        {
            var req = await ReadJsonAsync<MixRequest>(ctx) ?? new MixRequest(null, null);
            await HandlePlayMixAsync(ctx, req.Id ?? "");
            return;
        }
        if (method == "POST" && r == "mixes/rename")
        {
            var req = await ReadJsonAsync<MixRequest>(ctx) ?? new MixRequest(null, null);
            var name = (req.Name ?? "").Trim();
            if (name.Length == 0 || name.Length > 40) { await WriteJsonAsync(ctx, new { error = "Names are 1–40 characters." }, 400); return; }
            if (!_mixes.Rename(req.Id ?? "", name)) { await WriteJsonAsync(ctx, new { error = "Only your own mixes can be renamed." }, 400); return; }
            if (_table.Mode is MixPlaybackMode pm && pm.MixId == req.Id) { pm.Name = name; _table.Touch(); }
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        if (method == "POST" && r == "mixes/delete")
        {
            var req = await ReadJsonAsync<MixRequest>(ctx) ?? new MixRequest(null, null);
            if (!_mixes.Delete(req.Id ?? "")) { await WriteJsonAsync(ctx, new { error = "Only your own mixes can be deleted." }, 400); return; }
            if (_table.Mode is MixPlaybackMode pm && pm.MixId == req.Id) _table.SetMode("freestyle");
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        if (method == "POST" && r == "mixes/export")
        {
            var req = await ReadJsonAsync<MixRequest>(ctx) ?? new MixRequest(null, null);
            await HandleExportMixAsync(ctx, req?.Id ?? "");
            return;
        }

        // ---- Mobile Discord Rich Presence (Native On-Device Discord Social SDK v1.11) ----
        if (method == "GET" && r == "discord/status")
        {
            await WriteJsonAsync(ctx, _discordSdk.GetStatus());
            return;
        }
        if (method == "POST" && r == "discord/oauth/start")
        {
            var req = await ReadJsonAsync<DiscordOAuthStartRequest>(ctx);
            if (!string.IsNullOrWhiteSpace(req?.RedirectUri))
            {
                _discordRedirectUri = req.RedirectUri.Trim();
                SaveSettings();
            }
            var res = _discordSdk.StartOAuthLogin(_context, _discordRedirectUri);
            await WriteJsonAsync(ctx, new { ok = res.Ok, authUrl = res.AuthUrl, redirectUri = res.RedirectUsed, error = res.Error }, res.Ok ? 200 : 400);
            return;
        }
        if (method == "POST" && r == "open-url")
        {
            var req = await ReadJsonAsync<OpenUrlRequest>(ctx);
            if (!string.IsNullOrWhiteSpace(req?.Url) && _context is MainActivity ma)
                ma.OpenExternalUrl(req.Url);
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        // ---- Media Export: Mix Poster, High-Res Wallpaper, Android Share Sheet, Live Wallpaper & Discord Webhook ----
        if (method == "POST" && r == "media/save")
        {
            var req = await ReadJsonAsync<MediaImageRequest>(ctx);
            if (req == null || string.IsNullOrWhiteSpace(req.DataBase64)) { await WriteJsonAsync(ctx, new { ok = false, error = "Missing image data" }, 400); return; }
            try
            {
                byte[] bytes = DecodeDataUrl(req.DataBase64);
                string fn = SanitizeFileName(req.FileName, $"OpenMix_{DateTime.Now:yyyyMMdd_HHmmss}.png");
                string savedTo = SaveImageToGallery(fn, bytes);
                await WriteJsonAsync(ctx, new { ok = true, fileName = fn, path = savedTo });
            }
            catch (Exception ex) { await WriteJsonAsync(ctx, new { ok = false, error = ex.Message }, 500); }
            return;
        }
        if (method == "POST" && r == "media/share")
        {
            var req = await ReadJsonAsync<MediaImageRequest>(ctx);
            if (req == null || string.IsNullOrWhiteSpace(req.DataBase64)) { await WriteJsonAsync(ctx, new { ok = false, error = "Missing image data" }, 400); return; }
            try
            {
                byte[] bytes = DecodeDataUrl(req.DataBase64);
                string fn = SanitizeFileName(req.FileName, $"OpenMix_{DateTime.Now:yyyyMMdd_HHmmss}.png");
                if (_context is MainActivity ma)
                {
                    var sres = ma.ShareMediaBytes(fn, bytes, "image/png", req.Caption);
                    await WriteJsonAsync(ctx, new { ok = sres.Ok, message = sres.Message });
                }
                else await WriteJsonAsync(ctx, new { ok = false, error = "Activity unavailable" }, 500);
            }
            catch (Exception ex) { await WriteJsonAsync(ctx, new { ok = false, error = ex.Message }, 500); }
            return;
        }
        if (method == "POST" && r == "media/wallpaper")
        {
            var req = await ReadJsonAsync<MediaWallpaperRequest>(ctx);
            if (req == null || string.IsNullOrWhiteSpace(req.DataBase64)) { await WriteJsonAsync(ctx, new { ok = false, error = "Missing image data" }, 400); return; }
            try
            {
                byte[] bytes = DecodeDataUrl(req.DataBase64);
                if (_context is MainActivity ma)
                {
                    var wres = ma.ApplyPhoneWallpaper(bytes, req.Target ?? "both");
                    await WriteJsonAsync(ctx, new { ok = wres.Ok, message = wres.Message }, wres.Ok ? 200 : 500);
                }
                else await WriteJsonAsync(ctx, new { ok = false, error = "Activity unavailable" }, 500);
            }
            catch (Exception ex) { await WriteJsonAsync(ctx, new { ok = false, error = ex.Message }, 500); }
            return;
        }
        if (method == "POST" && r == "discord/webhook")
        {
            var req = await ReadJsonAsync<DiscordWebhookPostRequest>(ctx);
            string hook = !string.IsNullOrWhiteSpace(req?.WebhookUrl) ? req.WebhookUrl.Trim() : _discordWebhookUrl;
            if (!string.IsNullOrWhiteSpace(req?.WebhookUrl) && req.WebhookUrl.Trim() != _discordWebhookUrl)
            {
                _discordWebhookUrl = req.WebhookUrl.Trim();
                SaveSettings();
            }
            if (string.IsNullOrWhiteSpace(hook) || !hook.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                await WriteJsonAsync(ctx, new { ok = false, error = "Paste a valid Discord Webhook URL first" }, 400);
                return;
            }
            try
            {
                using var form = new System.Net.Http.MultipartFormDataContent();
                var payload = JsonSerializer.Serialize(new { username = "OpenMix", content = req?.Caption ?? "🎧 Live OpenMix Mix" });
                form.Add(new System.Net.Http.StringContent(payload, Encoding.UTF8, "application/json"), "payload_json");
                if (!string.IsNullOrWhiteSpace(req?.DataBase64))
                {
                    byte[] bytes = DecodeDataUrl(req.DataBase64);
                    string fn = SanitizeFileName(req.FileName, "OpenMix_Poster.png");
                    var fc = new System.Net.Http.ByteArrayContent(bytes);
                    fc.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("image/png");
                    form.Add(fc, "files[0]", fn);
                }
                using var resp = await _webhookHttp.PostAsync(hook, form, ct);
                if (resp.IsSuccessStatusCode) await WriteJsonAsync(ctx, new { ok = true, message = "Sent to Discord!" });
                else await WriteJsonAsync(ctx, new { ok = false, error = $"Discord returned {(int)resp.StatusCode}" }, 502);
            }
            catch (Exception ex) { await WriteJsonAsync(ctx, new { ok = false, error = ex.Message }, 500); }
            return;
        }
        // ---- Instant Device Handoff (PC <-> Pixel Fold <-> Note 10) ----
        if (method == "GET" && r == "handoff/peers")
        {
            var now = DateTime.UtcNow;
            var list = _peers.Values
                .Where(p => (now - p.LastSeenUtc).TotalSeconds < 24)
                .OrderByDescending(p => p.IsDesktop)
                .ThenBy(p => p.Name)
                .Select(p => new { url = p.Url, name = p.Name, isDesktop = p.IsDesktop, mode = p.Mode })
                .ToArray();
            await WriteJsonAsync(ctx, new { self = HostDeviceLabel, peers = list });
            return;
        }
        if (method == "GET" && r == "handoff/snapshot")
        {
            await WriteJsonAsync(ctx, BuildHandoffSnapshot());
            return;
        }
        if (method == "POST" && r == "handoff/receive")
        {
            var snap = await ReadJsonAsync<HandoffPayload>(ctx);
            if (snap == null) { await WriteJsonAsync(ctx, new { ok = false, error = "Invalid handoff payload" }, 400); return; }
            ApplyHandoffSnapshot(snap);
            await WriteJsonAsync(ctx, new { ok = true, device = HostDeviceLabel });
            return;
        }
        if (method == "POST" && r == "handoff/send")
        {
            var req = await ReadJsonAsync<HandoffSendRequest>(ctx);
            string target = (req?.PeerUrl ?? "").Trim().TrimEnd('/');
            if (string.IsNullOrWhiteSpace(target)) { await WriteJsonAsync(ctx, new { ok = false, error = "Pick a target device first" }, 400); return; }
            try
            {
                if (req?.Pull == true)
                {
                    using var resp = await _pcProxyHttp.GetAsync(target + "/api/handoff/snapshot", ct);
                    resp.EnsureSuccessStatusCode();
                    var json = await resp.Content.ReadAsStringAsync(ct);
                    var snap = JsonSerializer.Deserialize<HandoffPayload>(json, JsonOpts);
                    if (snap != null) ApplyHandoffSnapshot(snap);
                    await WriteJsonAsync(ctx, new { ok = true, message = $"Pulled mix from {snap?.FromDevice ?? "device"}" });
                }
                else
                {
                    var snap = BuildHandoffSnapshot();
                    var body = new System.Net.Http.StringContent(JsonSerializer.Serialize(snap, JsonOpts), Encoding.UTF8, "application/json");
                    using var resp = await _pcProxyHttp.PostAsync(target + "/api/handoff/receive", body, ct);
                    if (!resp.IsSuccessStatusCode) { await WriteJsonAsync(ctx, new { ok = false, error = $"Target returned {(int)resp.StatusCode}" }, 502); return; }
                    if (req?.PauseLocal != false) SetPlaying(false);
                    await WriteJsonAsync(ctx, new { ok = true, message = "Mix handed off!" });
                }
            }
            catch (Exception ex) { await WriteJsonAsync(ctx, new { ok = false, error = ex.Message }, 502); }
            return;
        }
        if (method == "POST" && r == "discord/oauth/logout")
        {
            _discordSdk.SignOut();
            await WriteJsonAsync(ctx, _discordSdk.GetStatus());
            return;
        }
        if (method == "GET" && r == "discord/oauth/callback")
        {
            string? err = ctx.Request.QueryString["error"];
            string? code = ctx.Request.QueryString["code"];
            string? st = ctx.Request.QueryString["state"];
            bool ok;
            string msg;
            if (!string.IsNullOrWhiteSpace(err))
            {
                ok = false;
                msg = "Discord sign-in cancelled: " + err;
            }
            else
            {
                var r2 = _discordSdk.CompleteOAuthCallback(code ?? "", st);
                ok = r2.Ok;
                msg = r2.Message;
                if (ok)
                {
                    try
                    {
                        var back = new Intent(_context, typeof(MainActivity));
                        back.SetFlags(ActivityFlags.NewTask | ActivityFlags.SingleTop | ActivityFlags.ReorderToFront);
                        _context.StartActivity(back);
                    }
                    catch { }
                }
            }
            string html = $@"<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>OpenMix Discord</title>
<style>body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#080a14;color:#fff;font-family:system-ui,sans-serif;padding:24px;text-align:center}}
.card{{max-width:420px;background:#121628;border:2px solid {(ok ? "#39FF9E" : "#FF6B81")};border-radius:20px;padding:26px}}
h2{{margin:0 0 10px;color:{(ok ? "#39FF9E" : "#FF6B81")}}}p{{color:#cfd6ec;line-height:1.5;margin:0}}</style></head>
<body><div class='card'><h2>{(ok ? "✓ Connected to Discord!" : "Discord Sign-In Issue")}</h2>
<p>{System.Net.WebUtility.HtmlEncode(msg)}<br><br>You can close this tab and return to OpenMix.</p></div></body></html>";
            await WriteTextAsync(ctx, html, "text/html; charset=utf-8", 200);
            return;
        }

        // ---- PC Remote Transparent Proxy (forwards /api/pcremote/... -> OpenMix PC with zero CORS issues!) ----
        if (r.StartsWith("pcremote/", StringComparison.OrdinalIgnoreCase))
        {
            if (!PcConnected || string.IsNullOrEmpty(_pcPeerUrl))
            {
                await WriteJsonAsync(ctx, new { error = "OpenMix PC is offline." }, 503);
                return;
            }
            var targetPath = r["pcremote/".Length..];
            var qs = ctx.Request.Url?.Query ?? "";
            var targetUrl = _pcPeerUrl.TrimEnd('/') + "/" + targetPath.TrimStart('/') + qs;
            try
            {
                using var reqMsg = new HttpRequestMessage(method == "POST" ? HttpMethod.Post : HttpMethod.Get, targetUrl);
                if (method == "POST")
                {
                    using var sr = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
                    var body = await sr.ReadToEndAsync();
                    reqMsg.Content = new StringContent(string.IsNullOrEmpty(body) ? "{}" : body, Encoding.UTF8, "application/json");
                }
                using var resp = await _pcProxyHttp.SendAsync(reqMsg, ct);
                var bytes = await resp.Content.ReadAsByteArrayAsync(ct);
                ctx.Response.StatusCode = (int)resp.StatusCode;
                ctx.Response.ContentType = resp.Content.Headers.ContentType?.ToString() ?? "application/json";
                ctx.Response.ContentLength64 = bytes.Length;
                await ctx.Response.OutputStream.WriteAsync(bytes, ct);
                ctx.Response.Close();
            }
            catch (Exception ex)
            {
                await WriteJsonAsync(ctx, new { error = "PC proxy failed: " + ex.Message }, 502);
            }
            return;
        }

        // ---- Live Session Audio Recorder (Download/OpenMix) ----
        if (method == "GET" && r == "record/status")
        {
            await WriteJsonAsync(ctx, new { recording = _recorder.IsRecording, seconds = Math.Round(_recorder.ElapsedSeconds, 1), fileName = _lastRecName });
            return;
        }
        if (method == "POST" && r == "record/start")
        {
            if (_mix == null) { await WriteJsonAsync(ctx, new { error = "Audio engine is off." }, 400); return; }
            if (_recorder.IsRecording) { await WriteJsonAsync(ctx, new { ok = true, recording = true, seconds = Math.Round(_recorder.ElapsedSeconds, 1), fileName = _lastRecName }); return; }
            var recDir = IOPath.Combine(_root, "cache", "recordings");
            Directory.CreateDirectory(recDir);
            string fname = $"OpenMix_Live_{DateTime.Now:yyyyMMdd_HHmmss}.wav";
            string tmpPath = IOPath.Combine(recDir, fname);
            _lastRecName = fname;
            _recorder.Start(tmpPath, _mix.SampleRate);
            await WriteJsonAsync(ctx, new { ok = true, recording = true, seconds = 0.0, fileName = fname });
            return;
        }
        if (method == "POST" && r == "record/stop")
        {
            var res = _recorder.Stop();
            if (res == null) { await WriteJsonAsync(ctx, new { ok = true, recording = false, seconds = 0.0 }); return; }
            string fname = IOPath.GetFileName(res.Value.Path);
            string savedLoc = SaveToDownloads(res.Value.Path, fname, "audio/wav");
            try { File.Delete(res.Value.Path); } catch { }
            _lastRecName = fname;
            await WriteJsonAsync(ctx, new { ok = true, recording = false, seconds = Math.Round(res.Value.Seconds, 1), fileName = fname, savedTo = savedLoc });
            return;
        }
        if (method == "GET" && r == "audio-stream")
        {
            if (_mix == null) { ctx.Response.StatusCode = 503; ctx.Response.Close(); return; }
            ctx.Response.ContentType = "audio/wav";
            ctx.Response.Headers["Cache-Control"] = "no-store, no-cache";
            var header = LiveRecorder.BuildStreamingWavHeader(_mix.SampleRate);
            var (subId, reader) = _recorder.SubscribeStream();
            try
            {
                await ctx.Response.OutputStream.WriteAsync(header, ct);
                await ctx.Response.OutputStream.FlushAsync(ct);
                await foreach (var chunk in reader.ReadAllAsync(ct))
                {
                    await ctx.Response.OutputStream.WriteAsync(chunk, ct);
                    await ctx.Response.OutputStream.FlushAsync(ct);
                }
            }
            catch { }
            finally { _recorder.UnsubscribeStream(subId); try { ctx.Response.Close(); } catch { } }
            return;
        }
        if (method == "POST" && r == "record/video")
        {
            try
            {
                var recDir = IOPath.Combine(_root, "cache", "recordings");
                Directory.CreateDirectory(recDir);
                string ext = (ctx.Request.QueryString["ext"] ?? "").Trim().ToLowerInvariant();
                if (ext is not ("mp4" or "webm")) ext = "webm";
                string mime = ext == "mp4" ? "video/mp4" : "video/webm";
                string fname = $"OpenMix_Video_{DateTime.Now:yyyyMMdd_HHmmss}.{ext}";
                string tmpPath = IOPath.Combine(recDir, fname);
                using (var fs = new FileStream(tmpPath, FileMode.Create, FileAccess.Write))
                    await ctx.Request.InputStream.CopyToAsync(fs, ct);
                string savedLoc = SaveToDownloads(tmpPath, fname, mime);
                try { File.Delete(tmpPath); } catch { }
                _lastRecName = fname;
                await WriteJsonAsync(ctx, new { ok = true, fileName = fname, savedTo = savedLoc });
            }
            catch (Exception ex) { await WriteJsonAsync(ctx, new { error = ex.Message }, 400); }
            return;
        }
        if (method == "GET" && r == "lyrics")
        {
            string cidQ = (ctx.Request.QueryString["cid"] ?? "").Trim();
            if (!string.IsNullOrEmpty(cidQ))
            {
                JsonElement hitExact = default;
                bool hasExact = false;
                lock (_lyricsSyncGate)
                {
                    try
                    {
                        string syncPath = IOPath.Combine(_dataDir, "lyrics_sync.json");
                        if (File.Exists(syncPath))
                        {
                            var mt = File.GetLastWriteTimeUtc(syncPath);
                            if (mt != _lyricsSyncMtime)
                            {
                                _lyricsSyncMtime = mt;
                                using var sdoc = JsonDocument.Parse(File.ReadAllText(syncPath));
                                var next = new Dictionary<string, JsonElement>(StringComparer.OrdinalIgnoreCase);
                                if (sdoc.RootElement.ValueKind == JsonValueKind.Object)
                                    foreach (var prop in sdoc.RootElement.EnumerateObject())
                                        next[prop.Name] = prop.Value.Clone();
                                _lyricsSyncMap = next;
                            }
                        }
                        hasExact = _lyricsSyncMap.TryGetValue(cidQ, out hitExact);
                    }
                    catch { }
                }
                if (hasExact) { await WriteJsonAsync(ctx, hitExact); return; }
            }
            string rawA = ctx.Request.QueryString["artist"] ?? "";
            string rawT = ctx.Request.QueryString["title"] ?? "";
            string Clean(string s)
            {
                s = System.Text.RegularExpressions.Regex.Replace(s, @"\s*[\(\[](?:ft\.?|feat\.?|featuring|remix|radio edit|edit|explicit|clean)[^\)\]]*[\)\]]", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                s = System.Text.RegularExpressions.Regex.Replace(s, @"\s+(?:ft\.?|feat\.?)\s+.*$", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                return s.Trim();
            }
            string a = Clean(rawA), t = Clean(rawT);
            if (string.IsNullOrWhiteSpace(t)) { await WriteJsonAsync(ctx, new { ok = false, lines = Array.Empty<object>() }); return; }
            string key = $"{a}|{t}";
            if (_lyricsCache.TryGetValue(key, out var cached)) { await WriteJsonAsync(ctx, cached); return; }
            try
            {
                string url = $"https://lrclib.net/api/get?artist_name={Uri.EscapeDataString(a)}&track_name={Uri.EscapeDataString(t)}";
                using var reqMsg = new HttpRequestMessage(HttpMethod.Get, url);
                reqMsg.Headers.TryAddWithoutValidation("User-Agent", "OpenMix/1.0");
                using var resp = await _artLookupHttp.SendAsync(reqMsg, ct);
                JsonElement hit = default; bool found = false;
                if (resp.IsSuccessStatusCode)
                {
                    using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
                    hit = doc.RootElement.Clone(); found = true;
                }
                if (!found)
                {
                    using var sReq = new HttpRequestMessage(HttpMethod.Get, $"https://lrclib.net/api/search?q={Uri.EscapeDataString((a + " " + t).Trim())}");
                    sReq.Headers.TryAddWithoutValidation("User-Agent", "OpenMix/1.0");
                    using var sResp = await _artLookupHttp.SendAsync(sReq, ct);
                    if (sResp.IsSuccessStatusCode)
                    {
                        using var doc = JsonDocument.Parse(await sResp.Content.ReadAsStringAsync(ct));
                        if (doc.RootElement.ValueKind == JsonValueKind.Array && doc.RootElement.GetArrayLength() > 0)
                        {
                            foreach (var el in doc.RootElement.EnumerateArray())
                                if (el.TryGetProperty("syncedLyrics", out var sl) && sl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(sl.GetString()))
                                { hit = el.Clone(); found = true; break; }
                            if (!found) { hit = doc.RootElement[0].Clone(); found = true; }
                        }
                    }
                }
                if (found)
                {
                    string? synced = hit.TryGetProperty("syncedLyrics", out var slp) && slp.ValueKind == JsonValueKind.String ? slp.GetString() : null;
                    string? plain = hit.TryGetProperty("plainLyrics", out var plp) && plp.ValueKind == JsonValueKind.String ? plp.GetString() : null;
                    var lines = new List<object>();
                    var rx = new System.Text.RegularExpressions.Regex(@"\[(\d+):(\d+(?:\.\d+)?)\](.*)");
                    if (!string.IsNullOrWhiteSpace(synced))
                    {
                        foreach (var raw in synced.Split('\n'))
                        {
                            var m = rx.Match(raw);
                            if (!m.Success) continue;
                            double min = double.Parse(m.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture);
                            double sec = double.Parse(m.Groups[2].Value, System.Globalization.CultureInfo.InvariantCulture);
                            string text = m.Groups[3].Value.Trim();
                            if (text.Length > 0) lines.Add(new { t = Math.Round(min * 60.0 + sec, 2), text });
                        }
                    }
                    bool hasSynced = lines.Count > 0;
                    if (!hasSynced && !string.IsNullOrWhiteSpace(plain))
                    {
                        int idx = 0;
                        foreach (var pl in plain.Split('\n').Select(x => x.Trim()).Where(x => x.Length > 0).Take(80))
                            lines.Add(new { t = Math.Round(idx++ * 3.2, 2), text = pl });
                    }
                    object resObj = new { ok = lines.Count > 0, synced = hasSynced, lines, track = t, artist = a };
                    _lyricsCache[key] = resObj;
                    await WriteJsonAsync(ctx, resObj);
                    return;
                }
            }
            catch { }
            object missObj = new { ok = false, synced = false, lines = Array.Empty<object>(), track = t, artist = a };
            _lyricsCache[key] = missObj;
            await WriteJsonAsync(ctx, missObj);
            return;
        }

        // ---- Walkthrough ----
        if (method == "GET" && r == "walkthrough/offer")
        {
            await WriteJsonAsync(ctx, new { offered = File.Exists(_walkOfferFile) });
            return;
        }
        if (method == "POST" && r == "walkthrough/offer")
        {
            try { File.WriteAllText(_walkOfferFile, DateTime.Now.ToString("O")); } catch { }
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        if (method == "GET" && r == "walkthrough")
        {
            await WriteJsonAsync(ctx, _walkthrough.View() ?? new { stage = "off" });
            return;
        }
        if (method == "POST" && r == "walkthrough/start")
        {
            var res = _table.SetMode("freestyle", new Dictionary<string, string>());
            if (!res.Ok) { await WriteJsonAsync(ctx, new { error = res.Error }, 400); return; }
            _walkthrough.Start();
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        if (method == "POST" && r == "walkthrough/skip")
        {
            _walkthrough.Skip();
            _table.Touch();
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        if (method == "POST" && r == "walkthrough/popup")
        {
            _walkthrough.PopupClosed();
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        if (method == "POST" && r == "walkthrough/testsound")
        {
            _director?.UiSfx("button_select");
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }

        // ---- Board ----
        if (method == "POST" && r == "board/retry")
        {
            _triggerBoardRetry();
            await WriteJsonAsync(ctx, new { ok = true });
            return;
        }
        if (method == "GET" && r == "board/lights")
        {
            await WriteJsonAsync(ctx, new { offset = AndroidBoardLights.ExtraOffset });
            return;
        }
        if (method == "POST" && r == "board/lights")
        {
            var req = await ReadJsonAsync<LightsRequest>(ctx);
            if (req?.Offset is double off) AndroidBoardLights.ExtraOffset = Math.Clamp(off, -2, 2);
            await WriteJsonAsync(ctx, new { offset = AndroidBoardLights.ExtraOffset });
            return;
        }

        // ---- Card Switcher / Remapper (per-UID duplicate card remapping + custom art/audio/artist) ----
        if (method == "GET" && r == "remaps")
        {
            await WriteJsonAsync(ctx, await BuildRemapsViewAsync(ct));
            return;
        }
        if (method == "POST" && r == "remaps/open")
        {
            var req = await ReadJsonAsync<DeckBuilderRequest>(ctx);
            RemapperOpen = req?.Open ?? false;
            await WriteJsonAsync(ctx, new { open = RemapperOpen });
            return;
        }
        if (method == "POST" && r == "remaps/set")
        {
            var req = await ReadJsonAsync<RemapSetRequest>(ctx);
            if (req == null || string.IsNullOrWhiteSpace(req.Uid))
            {
                await WriteJsonAsync(ctx, new { error = "Missing card UID." }, 400);
                return;
            }
            if (!ulong.TryParse(req.Uid, NumberStyles.HexNumber, null, out var parsedUid))
            {
                await WriteJsonAsync(ctx, new { error = "Invalid UID format." }, 400);
                return;
            }
            var cti = BoardProtocol.CtiFromUid(parsedUid);
            var orig = _db.Resolve(cti);
            var remap = new CardRemap(
                Uid: parsedUid.ToString("X16"),
                OriginalCti: cti.Value,
                OriginalCid: orig?.Cid ?? req.OriginalCid ?? "",
                TargetCid: string.IsNullOrWhiteSpace(req.TargetCid) ? null : req.TargetCid.Trim(),
                CustomName: string.IsNullOrWhiteSpace(req.CustomName) ? null : req.CustomName.Trim(),
                CustomArtist: string.IsNullOrWhiteSpace(req.CustomArtist) ? null : req.CustomArtist.Trim(),
                CustomImage: string.IsNullOrWhiteSpace(req.CustomImage) ? null : req.CustomImage.Trim(),
                CustomAudioCid: string.IsNullOrWhiteSpace(req.CustomAudioCid) ? null : req.CustomAudioCid.Trim(),
                CustomAudioFile: string.IsNullOrWhiteSpace(req.CustomAudioFile) ? null : req.CustomAudioFile.Trim(),
                CustomWildLead: string.IsNullOrWhiteSpace(req.CustomWildLead) ? null : req.CustomWildLead.Trim(),
                CustomWildLoop: string.IsNullOrWhiteSpace(req.CustomWildLoop) ? null : req.CustomWildLoop.Trim(),
                CustomWildBeat: string.IsNullOrWhiteSpace(req.CustomWildBeat) ? null : req.CustomWildBeat.Trim(),
                CustomWildBass: string.IsNullOrWhiteSpace(req.CustomWildBass) ? null : req.CustomWildBass.Trim(),
                CustomTransitionFile: string.IsNullOrWhiteSpace(req.CustomTransitionFile) ? null : req.CustomTransitionFile.Trim(),
                CustomType: string.IsNullOrWhiteSpace(req.CustomType) ? null : req.CustomType.Trim(),
                CustomBpm: req.CustomBpm,
                CustomKey: string.IsNullOrWhiteSpace(req.CustomKey) ? null : req.CustomKey.Trim(),
                CustomMode: string.IsNullOrWhiteSpace(req.CustomMode) ? null : req.CustomMode.Trim(),
                CustomPower: req.CustomPower,
                CustomGenres: string.IsNullOrWhiteSpace(req.CustomGenres) ? null : req.CustomGenres.Trim(),
                CustomYear: string.IsNullOrWhiteSpace(req.CustomYear) ? null : req.CustomYear.Trim(),
                CustomInstruments: req.CustomInstruments is { Length: > 0 } ? req.CustomInstruments : null,
                CustomPack: string.IsNullOrWhiteSpace(req.CustomPack) ? null : req.CustomPack.Trim());
            _remaps.Set(remap);
            _table.Touch();
            _ = Task.Run(() => SyncProfileWithPeersAsync(null, _cts?.Token ?? CancellationToken.None));
            await WriteJsonAsync(ctx, await BuildRemapsViewAsync(ct));
            return;
        }
        if (method == "POST" && r == "remaps/reset")
        {
            var req = await ReadJsonAsync<RemapResetRequest>(ctx);
            if (req == null || string.IsNullOrWhiteSpace(req.Uid))
            {
                await WriteJsonAsync(ctx, new { error = "Missing card UID." }, 400);
                return;
            }
            _remaps.ResetUid(req.Uid);
            _table.Touch();
            await WriteJsonAsync(ctx, await BuildRemapsViewAsync(ct));
            return;
        }
        if (method == "POST" && r == "remaps/resetall")
        {
            _remaps.ResetAll();
            _table.Touch();
            await WriteJsonAsync(ctx, await BuildRemapsViewAsync(ct));
            return;
        }
        if (method == "POST" && r == "remaps/upload-art")
        {
            var req = await ReadJsonAsync<UploadFileRequest>(ctx);
            if (req == null || string.IsNullOrWhiteSpace(req.DataBase64))
            {
                await WriteJsonAsync(ctx, new { error = "No image data provided." }, 400);
                return;
            }
            try
            {
                Directory.CreateDirectory(_customArtDir);
                var ext = IOPath.GetExtension(req.FileName ?? "").ToLowerInvariant();
                if (ext is not (".jpg" or ".jpeg" or ".png" or ".webp")) ext = ".jpg";
                var savedName = $"custom_{DateTime.UtcNow:yyyyMMddHHmmss}_{Guid.NewGuid().ToString("N")[..6]}{ext}";
                var b64 = req.DataBase64;
                int comma = b64.IndexOf(',');
                if (comma >= 0) b64 = b64[(comma + 1)..];
                var bytes = Convert.FromBase64String(b64);
                await File.WriteAllBytesAsync(IOPath.Combine(_customArtDir, savedName), bytes, ct);
                await WriteJsonAsync(ctx, new { ok = true, image = savedName });
            }
            catch (Exception ex) { await WriteJsonAsync(ctx, new { error = "Art upload failed: " + ex.Message }, 400); }
            return;
        }
        if (method == "POST" && r == "remaps/upload-audio")
        {
            string? tempPath = null;
            try
            {
                Directory.CreateDirectory(_customAudioDir);
                string contentType = ctx.Request.ContentType ?? "";
                string fileName = ctx.Request.QueryString["fileName"] ?? "";
                tempPath = IOPath.Combine(_customAudioDir, $".tmp_{Guid.NewGuid():N}.bin");

                if (contentType.Contains("application/json", StringComparison.OrdinalIgnoreCase))
                {
                    var req = await ReadJsonAsync<UploadFileRequest>(ctx);
                    if (req == null || string.IsNullOrWhiteSpace(req.DataBase64))
                    {
                        await WriteJsonAsync(ctx, new { error = "No audio data provided." }, 400);
                        return;
                    }
                    if (string.IsNullOrWhiteSpace(fileName)) fileName = req.FileName ?? "custom";
                    var b64 = req.DataBase64;
                    int comma = b64.IndexOf(',');
                    if (comma >= 0) b64 = b64[(comma + 1)..];
                    await File.WriteAllBytesAsync(tempPath, Convert.FromBase64String(b64), ct);
                }
                else
                {
                    await using var fs = new FileStream(tempPath, FileMode.Create, FileAccess.Write, FileShare.None, 65536, true);
                    await ctx.Request.InputStream.CopyToAsync(fs, 65536, ct);
                    if (fs.Length == 0)
                    {
                        await WriteJsonAsync(ctx, new { error = "No audio data provided." }, 400);
                        return;
                    }
                }

                // Prefer magic-byte format detection so mislabeled or extensionless WAV/OGG files always save cleanly
                var sniffExt = SampleCache.SniffAudioExtension(tempPath);
                var rawExt = IOPath.GetExtension(fileName ?? "").ToLowerInvariant();
                if (rawExt == ".wave") rawExt = ".wav";
                string finalExt = sniffExt ?? (rawExt is ".ogg" or ".wav" ? rawExt : "");
                if (finalExt is not (".ogg" or ".wav"))
                {
                    await WriteJsonAsync(ctx, new { error = "Please upload a valid .wav or .ogg audio file." }, 400);
                    return;
                }

                var probe = SampleCache.ProbeAudioFile(tempPath);
                var stem = string.Concat(IOPath.GetFileNameWithoutExtension(string.IsNullOrWhiteSpace(fileName) ? "custom" : fileName)
                    .Select(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_' ? ch : '_'));
                if (stem.Length > 32) stem = stem[..32];
                if (stem.Length == 0) stem = "custom";
                var savedName = $"{stem}_{Guid.NewGuid().ToString("N")[..6]}{finalExt}";
                File.Move(tempPath, IOPath.Combine(_customAudioDir, savedName), true);
                tempPath = null;
                await WriteJsonAsync(ctx, new { ok = true, file = savedName, format = probe.Format, sampleRate = probe.SampleRate, channels = probe.Channels, duration = Math.Round(probe.DurationSec, 2) });
            }
            catch (Exception ex) { await WriteJsonAsync(ctx, new { error = "Audio upload failed: " + ex.Message }, 400); }
            finally { try { if (tempPath != null && File.Exists(tempPath)) File.Delete(tempPath); } catch { } }
            return;
        }
        if (method == "GET" && r == "remaps/export")
        {
            var all = _remaps.All();
            var artFiles = CardRemapStore.ReferencedArtFiles(all)
                .Where(f => File.Exists(IOPath.Combine(_customArtDir, f))).ToArray();
            var audioFiles = CardRemapStore.ReferencedAudioFiles(all)
                .Where(f => File.Exists(IOPath.Combine(_customAudioDir, f))).ToArray();
            await WriteJsonAsync(ctx, new { deviceName = HostDeviceLabel, remaps = all, customArtFiles = artFiles, customAudioFiles = audioFiles });
            return;
        }
        if (r.StartsWith("remaps/asset/", StringComparison.OrdinalIgnoreCase))
        {
            var parts = r["remaps/asset/".Length..].Split('/', 2, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length == 2)
            {
                var kind = parts[0];
                var safe = IOPath.GetFileName(Uri.UnescapeDataString(parts[1]));
                var dir = string.Equals(kind, "art", StringComparison.OrdinalIgnoreCase) ? _customArtDir
                        : string.Equals(kind, "audio", StringComparison.OrdinalIgnoreCase) ? _customAudioDir : null;
                if (dir != null && !string.IsNullOrWhiteSpace(safe))
                {
                    var path = IOPath.Combine(dir, safe);
                    if (method == "GET")
                    {
                        if (!File.Exists(path)) { ctx.Response.StatusCode = 404; ctx.Response.Close(); return; }
                        var bytes = await File.ReadAllBytesAsync(path, ct);
                        ctx.Response.ContentType = "application/octet-stream";
                        ctx.Response.ContentLength64 = bytes.Length;
                        await ctx.Response.OutputStream.WriteAsync(bytes, ct);
                        ctx.Response.Close();
                        return;
                    }
                    if (method == "POST")
                    {
                        Directory.CreateDirectory(dir);
                        await using (var fs = File.Create(path))
                            await ctx.Request.InputStream.CopyToAsync(fs, ct);
                        await WriteJsonAsync(ctx, new { ok = true, file = safe });
                        return;
                    }
                }
            }
            await WriteJsonAsync(ctx, new { error = "Invalid asset path." }, 400);
            return;
        }
        if (method == "POST" && r == "remaps/import")
        {
            var req = await ReadJsonAsync<RemapImportRequest>(ctx);
            int merged = req?.Remaps is { Length: > 0 } ? _remaps.MergeMany(req.Remaps) : 0;
            _table.Touch();
            await WriteJsonAsync(ctx, new { ok = true, merged, total = _remaps.Count });
            return;
        }
        if (method == "POST" && r == "remaps/sync")
        {
            var req = await ReadJsonAsync<RemapSyncRequest>(ctx);
            string? peerUrl = req?.PeerUrl?.Trim();
            string peerName = "Windows PC";
            if (!string.IsNullOrWhiteSpace(peerUrl))
            {
                if (!peerUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !peerUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                    peerUrl = "http://" + peerUrl;
                if (peerUrl.IndexOf(':', 7) < 0) peerUrl += ":5080";
                peerUrl = peerUrl.TrimEnd('/');
            }
            else if (PcConnected && !string.IsNullOrEmpty(_pcPeerUrl))
            {
                peerUrl = _pcPeerUrl;
                peerName = _pcPeerName;
            }
            else
            {
                var myIps = new HashSet<string>(LanAddresses(), StringComparer.OrdinalIgnoreCase) { "127.0.0.1", "localhost" };
                try
                {
                    using var udp = new UdpClient { EnableBroadcast = true };
                    var probe = Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");
                    foreach (var ep in BroadcastEndpoints(DiscoveryPort))
                        try { await udp.SendAsync(probe, probe.Length, ep); } catch { }
                    var deadline = DateTime.UtcNow.AddMilliseconds(2000);
                    while (DateTime.UtcNow < deadline && string.IsNullOrWhiteSpace(peerUrl))
                    {
                        using var sub = CancellationTokenSource.CreateLinkedTokenSource(ct);
                        sub.CancelAfter(Math.Max(100, (int)(deadline - DateTime.UtcNow).TotalMilliseconds));
                        try
                        {
                            var res = await udp.ReceiveAsync(sub.Token);
                            var doc = JsonDocument.Parse(res.Buffer).RootElement;
                            string ip = doc.TryGetProperty("ip", out var ipEl) ? (ipEl.GetString() ?? res.RemoteEndPoint.Address.ToString()) : res.RemoteEndPoint.Address.ToString();
                            int port = doc.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : 5080;
                            string hName = doc.TryGetProperty("hostName", out var hnEl) ? (hnEl.GetString() ?? "Windows PC") : "Windows PC";
                            if (myIps.Contains(ip) || myIps.Contains(res.RemoteEndPoint.Address.ToString())) continue;
                            peerUrl = $"http://{res.RemoteEndPoint.Address}:{port}";
                            peerName = hName;
                        }
                        catch { break; }
                    }
                }
                catch { }
            }

            if (string.IsNullOrWhiteSpace(peerUrl))
            {
                await WriteJsonAsync(ctx, new { error = "No OpenMix PC found on Wi-Fi. Open OpenMix on your PC (same Wi-Fi) or enter its IP address." }, 400);
                return;
            }

            try
            {
                using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
                var jsonOpts = new JsonSerializerOptions(JsonSerializerDefaults.Web);
                var remoteJson = await http.GetStringAsync(peerUrl + "/api/remaps/export", ct);
                var remote = JsonSerializer.Deserialize<RemapExportPayload>(remoteJson, jsonOpts);
                if (remote == null)
                {
                    await WriteJsonAsync(ctx, new { error = "Invalid sync response from " + peerUrl }, 400);
                    return;
                }
                if (!string.IsNullOrWhiteSpace(remote.DeviceName)) peerName = remote.DeviceName;

                int filesDownloaded = 0, filesUploaded = 0;
                Directory.CreateDirectory(_customArtDir);
                Directory.CreateDirectory(_customAudioDir);
                foreach (var f in remote.CustomArtFiles ?? Array.Empty<string>())
                {
                    var safe = IOPath.GetFileName(f);
                    var localPath = IOPath.Combine(_customArtDir, safe);
                    if (!File.Exists(localPath))
                    {
                        try
                        {
                            var bytes = await http.GetByteArrayAsync($"{peerUrl}/api/remaps/asset/art/{Uri.EscapeDataString(safe)}", ct);
                            await File.WriteAllBytesAsync(localPath, bytes, ct);
                            filesDownloaded++;
                        }
                        catch { }
                    }
                }
                foreach (var f in remote.CustomAudioFiles ?? Array.Empty<string>())
                {
                    var safe = IOPath.GetFileName(f);
                    var localPath = IOPath.Combine(_customAudioDir, safe);
                    if (!File.Exists(localPath))
                    {
                        try
                        {
                            var bytes = await http.GetByteArrayAsync($"{peerUrl}/api/remaps/asset/audio/{Uri.EscapeDataString(safe)}", ct);
                            await File.WriteAllBytesAsync(localPath, bytes, ct);
                            filesDownloaded++;
                        }
                        catch { }
                    }
                }

                int pulled = remote.Remaps is { Length: > 0 } ? _remaps.MergeMany(remote.Remaps) : 0;

                var localAll = _remaps.All();
                var remoteArtSet = new HashSet<string>(remote.CustomArtFiles ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
                var remoteAudioSet = new HashSet<string>(remote.CustomAudioFiles ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
                foreach (var f in CardRemapStore.ReferencedArtFiles(localAll))
                {
                    var localPath = IOPath.Combine(_customArtDir, f);
                    if (!remoteArtSet.Contains(f) && File.Exists(localPath))
                    {
                        try
                        {
                            using var content = new ByteArrayContent(await File.ReadAllBytesAsync(localPath, ct));
                            var resp = await http.PostAsync($"{peerUrl}/api/remaps/asset/art/{Uri.EscapeDataString(f)}", content, ct);
                            if (resp.IsSuccessStatusCode) filesUploaded++;
                        }
                        catch { }
                    }
                }
                foreach (var f in CardRemapStore.ReferencedAudioFiles(localAll))
                {
                    var localPath = IOPath.Combine(_customAudioDir, f);
                    if (!remoteAudioSet.Contains(f) && File.Exists(localPath))
                    {
                        try
                        {
                            using var content = new ByteArrayContent(await File.ReadAllBytesAsync(localPath, ct));
                            var resp = await http.PostAsync($"{peerUrl}/api/remaps/asset/audio/{Uri.EscapeDataString(f)}", content, ct);
                            if (resp.IsSuccessStatusCode) filesUploaded++;
                        }
                        catch { }
                    }
                }

                int pushed = localAll.Length;
                using (var pushContent = new StringContent(JsonSerializer.Serialize(new { remaps = localAll }, jsonOpts), Encoding.UTF8, "application/json"))
                    await http.PostAsync(peerUrl + "/api/remaps/import", pushContent, ct);

                if (!string.IsNullOrWhiteSpace(peerUrl) && !peerUrl.TrimEnd('/').EndsWith(":5050", StringComparison.Ordinal))
                {
                    _pcPeerUrl = peerUrl;
                    _pcPeerName = peerName;
                    _pcLastSeenUtc = DateTime.UtcNow;
                }
                _table.Touch();
                await WriteJsonAsync(ctx, new
                {
                    ok = true,
                    peerName,
                    peerUrl,
                    pulled,
                    pushed,
                    filesDownloaded,
                    filesUploaded,
                    totalRemaps = _remaps.Count,
                    view = await BuildRemapsViewAsync(ct),
                });
            }
            catch (Exception ex)
            {
                await WriteJsonAsync(ctx, new { error = $"Could not sync with {peerUrl}: {ex.Message}" }, 400);
            }
            return;
        }

        Log.Warn(Tag, $"Unhandled API route: {method} /api/{route}");
        await WriteJsonAsync(ctx, new { error = "Not found" }, 404);
    }

    // ==================== Route Helpers ====================

    private object BuildTablesView()
    {
        double[]? coin = null;
        try
        {
            var f = IOPath.Combine(_uiDir, "obb_ui", "wheel_coinflip_curve.json");
            if (File.Exists(f))
            {
                using var d = JsonDocument.Parse(File.ReadAllBytes(f));
                coin = d.RootElement.GetProperty("table").EnumerateArray().Select(x => x.GetDouble()).ToArray();
            }
        }
        catch { }

        var cr = GameTables.Clash;
        return new
        {
            loaded = GameTables.Loaded,
            wheel = GameTables.WheelSlices.Select(x => new { value = x.Value, weight = x.Weight }).ToArray(),
            wheelColours = GameTables.WheelColours.ToDictionary(kv => kv.Key, kv => new[] { kv.Value.r, kv.Value.g, kv.Value.b }),
            coinCurve = coin,
            vuBloom = GameTables.VuBloom,
            deckRules = cr == null ? null : new { size = cr.DeckSize, budget = cr.PowerBudget, maxCopies = cr.MaxDuplicates },
            snapshotMinCards = GameTables.Snapshots?.MinRequiredCards ?? 2,
            loopBars = GameTables.Audio?.LoopLengthInBars ?? 32,
            startTempo = GameTables.Audio?.StartingTempo,
            uiColours = GameTables.UiColours.ToDictionary(kv => kv.Key, kv => new[] { kv.Value.r, kv.Value.g, kv.Value.b }),
        };
    }

    private static int PackTypeRank(CardType t) => t switch
    {
        CardType.Wild => 0,
        CardType.Lead => 1, // Yellow
        CardType.Loop => 2, // Red
        CardType.Beat => 3, // Blue
        CardType.Bass => 4, // Green
        CardType.Fx   => 5,
        _             => 6
    };

    private Card? ResolveCardOrRemap(string? cid)
    {
        if (string.IsNullOrWhiteSpace(cid)) return null;
        var trimmed = cid.Trim();
        if (trimmed.StartsWith("remap_", StringComparison.OrdinalIgnoreCase)
            && ulong.TryParse(trimmed[6..], NumberStyles.HexNumber, null, out var uid)
            && _remaps.Get(uid) is { } remap)
        {
            return _remaps.BuildEffectiveCard(remap, _db);
        }
        return _db.ResolveCid(trimmed);
    }

    private static string[] FormatCardGenres(string[]? gs) =>
        gs == null || gs.Length == 0
            ? Array.Empty<string>()
            : gs.Select(g => (g.StartsWith("genre_", StringComparison.OrdinalIgnoreCase) ? g[6..] : g).Replace('_', ' ').Trim())
                .Where(g => g.Length > 0)
                .ToArray();

    private object[] BuildCustomRemapCards()
    {
        var list = new List<object>();
        foreach (var r in _remaps.All())
        {
            var orig = _db.ResolveCid(r.OriginalCid) ?? (r.OriginalCti != 0 ? _db.Resolve(new Cti(r.OriginalCti)) : null);
            var eff = _remaps.BuildEffectiveCard(r, _db);
            if (eff != null)
            {
                bool hasCustomAudio = !string.IsNullOrWhiteSpace(r.CustomAudioFile)
                    || !string.IsNullOrWhiteSpace(r.CustomWildLead)
                    || !string.IsNullOrWhiteSpace(r.CustomWildLoop)
                    || !string.IsNullOrWhiteSpace(r.CustomWildBeat)
                    || !string.IsNullOrWhiteSpace(r.CustomWildBass)
                    || !string.IsNullOrWhiteSpace(r.CustomAudioCid);
                list.Add(new
                {
                    cid = $"remap_{r.Uid}",
                    uid = r.Uid,
                    originalCid = r.OriginalCid,
                    originalName = orig?.Name ?? "",
                    targetCid = r.TargetCid ?? "",
                    name = eff.Name,
                    artist = eff.Artist,
                    type = eff.Type.ToString(),
                    power = eff.Power,
                    image = eff.ImageName,
                    bpm = Math.Round(eff.Tempo),
                    key = eff.Key.ToString(),
                    mode = eff.Mode.ToString(),
                    genres = FormatCardGenres(eff.Genres),
                    illustrator = string.IsNullOrWhiteSpace(eff.Illustrator) ? "" : eff.Illustrator,
                    year = eff.Year ?? "",
                    instruments = eff.Instruments ?? Array.Empty<string>(),
                    owned = true,
                    isCustom = true,
                    hasCustomAudio,
                    customPack = r.CustomPack ?? "",
                });
            }
            else
            {
                var gs = string.IsNullOrWhiteSpace(r.CustomGenres)
                    ? Array.Empty<string>()
                    : r.CustomGenres.Split(new[] { ',', ';', '/', '·' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                list.Add(new
                {
                    cid = $"remap_{r.Uid}",
                    uid = r.Uid,
                    originalCid = r.OriginalCid,
                    originalName = orig?.Name ?? "",
                    targetCid = r.TargetCid ?? "",
                    name = string.IsNullOrWhiteSpace(r.CustomName) ? $"Custom Card {r.Uid[^4..]}" : r.CustomName.Trim(),
                    artist = string.IsNullOrWhiteSpace(r.CustomArtist) ? "Custom Remap" : r.CustomArtist.Trim(),
                    type = string.IsNullOrWhiteSpace(r.CustomType) ? "Lead" : r.CustomType.Trim(),
                    power = r.CustomPower ?? 1,
                    image = r.CustomImage ?? "",
                    bpm = r.CustomBpm.HasValue ? Math.Round(r.CustomBpm.Value) : 120d,
                    key = string.IsNullOrWhiteSpace(r.CustomKey) ? "None" : r.CustomKey.Trim(),
                    mode = string.IsNullOrWhiteSpace(r.CustomMode) ? "Major" : r.CustomMode.Trim(),
                    genres = gs,
                    illustrator = "",
                    year = r.CustomYear ?? "",
                    instruments = r.CustomInstruments ?? Array.Empty<string>(),
                    owned = true,
                    isCustom = true,
                    hasCustomAudio = !string.IsNullOrWhiteSpace(r.CustomAudioFile),
                    customPack = r.CustomPack ?? "",
                });
            }
        }
        return list.ToArray();
    }

    private object DecksView()
    {
        var active = _decks.Decks.Where(d => _table.IsDeckActive(d.Icon)).ToList();
        var owned = _collection.OwnedCids();
        var ownedBy = _table.AllCards.Where(c => c.Icon != null && owned.Contains(c.Cid))
            .GroupBy(c => c.Icon!)
            .ToDictionary(g => g.Key, g => g.Count());
        var allRemapItems = BuildCustomRemapCards();
        var remapsByPack = new Dictionary<string, List<object>>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in allRemapItems)
        {
            var pk = item.GetType().GetProperty("customPack")?.GetValue(item)?.ToString() ?? "";
            if (string.IsNullOrWhiteSpace(pk)) pk = "om_custom";
            if (!remapsByPack.TryGetValue(pk, out var bucket)) { bucket = new List<object>(); remapsByPack[pk] = bucket; }
            bucket.Add(item);
        }
        var cardsByIcon = _table.AllCards
            .Where(c => !string.IsNullOrEmpty(c.Icon))
            .GroupBy(c => c.Icon, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(
                g => g.Key,
                g => g.OrderBy(c => PackTypeRank(c.Type)).ThenBy(c => c.Power).ThenBy(c => c.Name, StringComparer.OrdinalIgnoreCase)
                    .Select(c => (object)new
                    {
                        cid = c.Cid,
                        name = c.Name,
                        artist = c.Artist,
                        type = c.Type.ToString(),
                        power = c.Power,
                        image = c.ImageName,
                        bpm = Math.Round(c.Tempo),
                        key = c.Key.ToString(),
                        mode = c.Mode.ToString(),
                        genres = FormatCardGenres(c.Genres),
                        illustrator = c.Illustrator,
                        year = c.Year,
                        instruments = c.Instruments,
                        owned = owned.Contains(c.Cid),
                    }).ToList(),
                StringComparer.OrdinalIgnoreCase);
        var deckList = _decks.Decks.Select(d =>
        {
            var list = cardsByIcon.TryGetValue(d.Icon, out var cl) ? new List<object>(cl) : new List<object>();
            if (remapsByPack.TryGetValue(d.Icon, out var extra)) list.AddRange(extra);
            return (object)new
            {
                d.Icon,
                d.Name,
                d.Kind,
                d.Season,
                Count = list.Count,
                active = true,
                owned = ownedBy.GetValueOrDefault(d.Icon) + (remapsByPack.TryGetValue(d.Icon, out var ex2) ? ex2.Count : 0),
                cards = list.ToArray(),
            };
        }).ToList();
        var defaultCustomCards = remapsByPack.TryGetValue("om_custom", out var defBucket) ? defBucket.ToArray() : Array.Empty<object>();
        deckList.Add(new
        {
            Icon = "om_custom",
            Name = "Custom Cards",
            Kind = "Custom",
            Season = "Custom",
            Count = defaultCustomCards.Length,
            active = true,
            owned = defaultCustomCards.Length,
            cards = defaultCustomCards,
        });
        foreach (var cp in _customPacks.All())
        {
            var cpCards = remapsByPack.TryGetValue(cp.Id, out var cpb) ? cpb.ToArray() : Array.Empty<object>();
            deckList.Add(new
            {
                Icon = cp.Icon,
                Name = cp.Name,
                Kind = "Custom",
                Season = "Custom",
                CustomPackId = cp.Id,
                Count = cpCards.Length,
                active = true,
                owned = cpCards.Length,
                cards = cpCards,
            });
        }
        return new
        {
            decks = deckList.ToArray(),
            customPacks = _customPacks.All(),
            ownedCount = _table.AllCards.Count(c => owned.Contains(c.Cid)),
            totalCards = _table.AllCards.Count,
            activeCount = _decks.Decks.Count,
            cardCount = _table.AllCards.Count,
            customCount = allRemapItems.Length,
            all = true,
        };
    }

    private readonly SemaphoreSlim _mixSyncGate = new(1, 1);

    private async Task<(bool Ok, string? PeerName, string? PeerUrl, int Pulled, int Pushed, int FilesDownloaded, int FilesUploaded, string? Error)> SyncMixesWithPeerAsync(string? explicitPeerUrl, CancellationToken ct, int discoverMs = 2000)
    {
        if (!await _mixSyncGate.WaitAsync(0, ct))
            return (false, null, null, 0, 0, 0, 0, "Mix sync already in progress.");
        try
        {
            string? peerUrl = explicitPeerUrl?.Trim();
            string peerName = "Windows PC";
            if (!string.IsNullOrWhiteSpace(peerUrl))
            {
                if (!peerUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !peerUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                    peerUrl = "http://" + peerUrl;
                if (peerUrl.IndexOf(':', 7) < 0) peerUrl += ":5080";
                peerUrl = peerUrl.TrimEnd('/');
            }
            else if (PcConnected && !string.IsNullOrEmpty(_pcPeerUrl))
            {
                peerUrl = _pcPeerUrl;
                peerName = _pcPeerName;
            }
            else
            {
                var myIps = new HashSet<string>(LanAddresses(), StringComparer.OrdinalIgnoreCase) { "127.0.0.1", "localhost" };
                try
                {
                    using var udp = new UdpClient { EnableBroadcast = true };
                    var probe = Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");
                    foreach (var ep in BroadcastEndpoints(DiscoveryPort))
                        try { await udp.SendAsync(probe, probe.Length, ep); } catch { }
                    var deadline = DateTime.UtcNow.AddMilliseconds(discoverMs);
                    while (DateTime.UtcNow < deadline && string.IsNullOrWhiteSpace(peerUrl))
                    {
                        using var sub = CancellationTokenSource.CreateLinkedTokenSource(ct);
                        sub.CancelAfter(Math.Max(80, (int)(deadline - DateTime.UtcNow).TotalMilliseconds));
                        try
                        {
                            var res = await udp.ReceiveAsync(sub.Token);
                            var doc = JsonDocument.Parse(res.Buffer).RootElement;
                            string ip = doc.TryGetProperty("ip", out var ipEl) ? (ipEl.GetString() ?? res.RemoteEndPoint.Address.ToString()) : res.RemoteEndPoint.Address.ToString();
                            int port = doc.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : 5080;
                            string hName = doc.TryGetProperty("hostName", out var hnEl) ? (hnEl.GetString() ?? "Windows PC") : "Windows PC";
                            if (myIps.Contains(ip) || myIps.Contains(res.RemoteEndPoint.Address.ToString())) continue;
                            peerUrl = $"http://{res.RemoteEndPoint.Address}:{port}";
                            peerName = hName;
                        }
                        catch { break; }
                    }
                }
                catch { }
            }

            if (string.IsNullOrWhiteSpace(peerUrl))
                return (false, null, null, 0, 0, 0, 0, "No OpenMix PC found on Wi-Fi. Open OpenMix on your PC (same Wi-Fi) to sync mixes.");

            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(25) };
            var jsonOpts = new JsonSerializerOptions(JsonSerializerDefaults.Web);
            var remoteJson = await http.GetStringAsync(peerUrl + "/api/mixes/export-sync", ct);
            var remote = JsonSerializer.Deserialize<MixExportSyncPayload>(remoteJson, jsonOpts);
            if (remote == null)
                return (false, peerName, peerUrl, 0, 0, 0, 0, "Invalid mix sync response from " + peerUrl);
            if (!string.IsNullOrWhiteSpace(remote.DeviceName)) peerName = remote.DeviceName;

            int filesDownloaded = 0, filesUploaded = 0;
            Directory.CreateDirectory(_customArtDir);
            Directory.CreateDirectory(_customAudioDir);

            foreach (var f in remote.CustomArtFiles ?? Array.Empty<string>())
            {
                var safe = IOPath.GetFileName(f);
                if (string.IsNullOrWhiteSpace(safe)) continue;
                var localPath = IOPath.Combine(_customArtDir, safe);
                if (!File.Exists(localPath))
                {
                    try
                    {
                        var bytes = await http.GetByteArrayAsync($"{peerUrl}/api/remaps/asset/art/{Uri.EscapeDataString(safe)}", ct);
                        await File.WriteAllBytesAsync(localPath, bytes, ct);
                        filesDownloaded++;
                    }
                    catch { }
                }
            }
            foreach (var f in remote.CustomAudioFiles ?? Array.Empty<string>())
            {
                var safe = IOPath.GetFileName(f);
                if (string.IsNullOrWhiteSpace(safe)) continue;
                var localPath = IOPath.Combine(_customAudioDir, safe);
                if (!File.Exists(localPath))
                {
                    try
                    {
                        var bytes = await http.GetByteArrayAsync($"{peerUrl}/api/remaps/asset/audio/{Uri.EscapeDataString(safe)}", ct);
                        await File.WriteAllBytesAsync(localPath, bytes, ct);
                        filesDownloaded++;
                    }
                    catch { }
                }
            }

            int pulled = remote.Mixes is { Length: > 0 } ? _mixes.MergeMany(remote.Mixes, "PC") : 0;

            var localAll = _mixes.UserSnapshots();
            string myOrigin = IsTvDevice() ? "TV" : "Phone";
            foreach (var s in localAll) if (string.IsNullOrWhiteSpace(s.OriginDevice)) s.OriginDevice = myOrigin;
            var remoteArtSet = new HashSet<string>(remote.CustomArtFiles ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
            var remoteAudioSet = new HashSet<string>(remote.CustomAudioFiles ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
            foreach (var f in MixUtil.ReferencedCustomArt(localAll, _customArtDir))
            {
                var localPath = IOPath.Combine(_customArtDir, f);
                if (!remoteArtSet.Contains(f) && File.Exists(localPath))
                {
                    try
                    {
                        using var content = new ByteArrayContent(await File.ReadAllBytesAsync(localPath, ct));
                        var resp = await http.PostAsync($"{peerUrl}/api/remaps/asset/art/{Uri.EscapeDataString(f)}", content, ct);
                        if (resp.IsSuccessStatusCode) filesUploaded++;
                    }
                    catch { }
                }
            }
            foreach (var f in MixUtil.ReferencedCustomAudio(localAll, _customAudioDir))
            {
                var localPath = IOPath.Combine(_customAudioDir, f);
                if (!remoteAudioSet.Contains(f) && File.Exists(localPath))
                {
                    try
                    {
                        using var content = new ByteArrayContent(await File.ReadAllBytesAsync(localPath, ct));
                        var resp = await http.PostAsync($"{peerUrl}/api/remaps/asset/audio/{Uri.EscapeDataString(f)}", content, ct);
                        if (resp.IsSuccessStatusCode) filesUploaded++;
                    }
                    catch { }
                }
            }

            int pushed = 0;
            using (var pushContent = new StringContent(JsonSerializer.Serialize(new { mixes = localAll }, jsonOpts), Encoding.UTF8, "application/json"))
            {
                var pushResp = await http.PostAsync(peerUrl + "/api/mixes/import-sync", pushContent, ct);
                if (pushResp.IsSuccessStatusCode)
                {
                    try
                    {
                        using var doc = JsonDocument.Parse(await pushResp.Content.ReadAsStringAsync(ct));
                        if (doc.RootElement.TryGetProperty("added", out var aEl)) pushed = aEl.GetInt32();
                    }
                    catch { }
                }
            }

            if (!string.IsNullOrWhiteSpace(peerUrl) && !peerUrl.TrimEnd('/').EndsWith(":5050", StringComparison.Ordinal))
            {
                _pcPeerUrl = peerUrl;
                _pcPeerName = peerName;
                _pcLastSeenUtc = DateTime.UtcNow;
            }
            if (pulled > 0) _table.Touch();
            Log.Info(Tag, $"mixes-sync: {peerName} pulled={pulled} pushed={pushed} dl={filesDownloaded} ul={filesUploaded}");
            return (true, peerName, peerUrl, pulled, pushed, filesDownloaded, filesUploaded, null);
        }
        catch (Exception ex)
        {
            return (false, null, explicitPeerUrl, 0, 0, 0, 0, $"Mix sync failed: {ex.Message}");
        }
        finally
        {
            _mixSyncGate.Release();
        }
    }

    private object MixSummary(string id, Snapshot m, bool isDefault)
    {
        int slotCount = m.Slots.Any(x => x.Slot >= 5) ? Rules.MaxSlots : 5;
        return new
        {
            id,
            name = m.Name,
            isDefault,
            source = m.Source,
            doubleBoard = slotCount > 5,
            origin = m.OriginDevice,
            fromTag = string.Equals(m.OriginDevice, "PC", StringComparison.OrdinalIgnoreCase) ? "FROM PC"
                    : string.Equals(m.OriginDevice, "Phone", StringComparison.OrdinalIgnoreCase) && IsTvDevice() ? "FROM PHONE"
                    : string.Equals(m.OriginDevice, "TV", StringComparison.OrdinalIgnoreCase) && !IsTvDevice() ? "FROM TV" : "",
            time = isDefault ? null : (DateTime?)m.Time,
            key = MixUtil.KeyLabel(m),
            tempo = m.Tempo,
            slots = Enumerable.Range(0, slotCount).Select(i =>
            {
                var sl = m.Slots.FirstOrDefault(x => x.Slot == i);
                var c = sl == null ? null : MixUtil.ResolveSlotCard(sl, _db, _customAudioDir);
                return c == null ? null : new { image = c.ImageName, type = c.Type.ToString(), name = c.Name, artist = c.Artist, custom = sl!.HasCustomData };
            }).ToArray(),
        };
    }

    private async Task HandleSaveMixAsync(HttpListenerContext ctx)
    {
        if (_table.Mode.Id == "mixplay") { await WriteJsonAsync(ctx, new { error = "This mix is already saved." }, 400); return; }
        var cards = Enumerable.Range(0, _table.ActivePadCount).Select(i => (Slot: i, Card: _table.Top(i))).Where(x => x.Card != null).ToList();
        int minCards = GameTables.Snapshots?.MinRequiredCards ?? 2;
        if (cards.Count < minCards)
        {
            _director?.PlayClip("snapshot_fail");
            await WriteJsonAsync(ctx, new { error = Loc.Get("Snapshot_NotEnoughCards") ?? "Add more cards first" }, 400);
            return;
        }
        var (tempo, key, minor) = _director?.Master ?? (_mix?.PlayBpm ?? 120, null, null);
        var (name, source) = _table.Mode.Id switch
        {
            "freestyle" => (Loc.Get("Snapshot_StudioSnapshotName") ?? "My Freestyle", "kStudio"),
            "doubleboard" => ("My Double Board", "kDoubleBoard"),
            "party" => (Loc.Get("Snapshot_PartySnapshotName") ?? "My Party", "kParty"),
            "clash" => (Loc.Get("Snapshot_H2HSnapshotName") ?? "My Clash", "kHeadToHead"),
            _ => (Loc.Get("Snapshot_LanesSnapshotName") ?? "My Puzzle", "kLanes"),
        };
        var snap = new Snapshot
        {
            Time = DateTime.Now,
            Name = name,
            Source = source,
            OriginDevice = IsTvDevice() ? "TV" : "Phone",
            Tempo = Math.Round(tempo),
            Key = ((MusicKey)(key ?? 0)).ToString(),
            Mode = minor == true ? "Minor" : "Major",
            Slots = cards.OrderBy(x => _padOrder[x.Slot]).Select(x =>
            {
                float lv = (float)(_director?.Volume(x.Slot) ?? 0.683);
                return MixUtil.BuildSlot(x.Card!, x.Slot, lv, _db);
            }).ToList(),
        };
        bool dup = _mixes.IsDuplicate(snap);
        string? id = dup ? null : _mixes.Add(snap);
        if (_director?.StudioOpen != true) _director?.PlayClip("snapshot_success");
        _walkthrough.MixSaved();
        if (!dup && PcConnected) _ = Task.Run(() => SyncMixesWithPeerAsync(_pcPeerUrl, _cts?.Token ?? CancellationToken.None, 900));
        await WriteJsonAsync(ctx, new { ok = true, id, duplicate = dup, message = Loc.Get("Snapshot_Captured") ?? "Saved" });
    }

    private async Task HandlePlayMixAsync(HttpListenerContext ctx, string id)
    {
        var e = _mixes.All().FirstOrDefault(x => x.Id == id);
        if (e.S == null) { await WriteJsonAsync(ctx, new { error = "That mix is gone." }, 404); return; }
        var m = e.S;
        var entries = m.Slots.Select(sl => (sl.Slot, Card: MixUtil.ResolveSlotCard(sl, _db, _customAudioDir)))
            .Where(x => x.Card != null)
            .Select(x => (x.Slot, x.Card!))
            .ToList();
        if (entries.Count == 0) { await WriteJsonAsync(ctx, new { error = "None of this mix's cards are known." }, 400); return; }
        if (_director != null)
        {
            _mixVolumesBefore ??= Enumerable.Range(0, Rules.MaxSlots).Select(_director.Volume).ToArray();
            _director.PinMaster = true;
            if (Enum.TryParse<MusicKey>(m.Key, true, out var k) && k != MusicKey.None)
                _director.SetKey((int)k, m.Mode == "Minor");
            _director.SetTempo(m.Tempo);
            for (int i = 0; i < Rules.MaxSlots; i++)
            {
                var sl = m.Slots.FirstOrDefault(x => x.Slot == i);
                _director.SetSlotVolume(i, sl == null ? 0.683 : MixUtil.SnapshotVolume(sl));
            }
        }
        _table.SetMode(new MixPlaybackMode(e.Id, m.Name, e.Default, entries, m.Tempo, MixUtil.KeyLabel(m)));
        await WriteJsonAsync(ctx, new { ok = true });
    }

    private async Task HandleExportMixAsync(HttpListenerContext ctx, string id)
    {
        var e = _mixes.All().FirstOrDefault(x => x.Id == id);
        if (e.S == null) { await WriteJsonAsync(ctx, new { error = "That mix is gone." }, 404); return; }
        if (Interlocked.Exchange(ref _exporting, 1) == 1) { await WriteJsonAsync(ctx, new { error = "Already exporting a mix." }, 400); return; }
        try
        {
            var (wav, xml) = await Task.Run(() => ExportMixToAndroid(e.S));
            foreach (var g in e.S.Slots.Select(sl => MixUtil.ResolveSlotCard(sl, _db, _customAudioDir)).Where(c => c != null).GroupBy(c => c!.Icon))
                _badges.Track("snapshot_shareMix", null, g.Key, g.Count());
            await WriteJsonAsync(ctx, new { ok = true, wav, xml, folder = IOPath.GetDirectoryName(wav) });
        }
        catch (Exception ex)
        {
            await WriteJsonAsync(ctx, new { error = "Export failed: " + ex.Message }, 400);
        }
        finally
        {
            Volatile.Write(ref _exporting, 0);
        }
    }

    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, byte> _prewarmInFlight = new(StringComparer.OrdinalIgnoreCase);

    private void PrewarmCardStemsInBackground(Card card)
    {
        var parts = card.Type == CardType.Wild ? new string?[] { "lead", "loop", "beat", "bass", "transition" } : new string?[] { null };
        var cacheDir = IOPath.Combine(_root, "cache", "previews");
        Directory.CreateDirectory(cacheDir);
        string safe = string.Concat(card.Cid.Select(c => char.IsLetterOrDigit(c) || c == '_' || c == '-' ? c : '_'));
        foreach (var part in parts)
        {
            string cachePath = IOPath.Combine(cacheDir, safe + (part != null ? "_" + part : "") + "_v3.wav");
            if (File.Exists(cachePath)) continue;
            if (!_prewarmInFlight.TryAdd(cachePath, 1)) continue;
            _ = Task.Run(() =>
            {
                try { RenderPreviewToFile(card, part, cachePath); }
                catch { }
                finally { _prewarmInFlight.TryRemove(cachePath, out _); }
            });
        }
    }

    private static bool WriteFloatStereoWav(float[] samples, int rate, string cachePath)
    {
        if (samples == null || samples.Length < 2) return false;
        int totalFrames = samples.Length / 2;
        int dataBytes = totalFrames * 4;
        var header = new byte[44];
        Encoding.ASCII.GetBytes("RIFF").CopyTo(header, 0);
        BitConverter.GetBytes(36 + dataBytes).CopyTo(header, 4);
        Encoding.ASCII.GetBytes("WAVEfmt ").CopyTo(header, 8);
        BitConverter.GetBytes(16).CopyTo(header, 16);
        BitConverter.GetBytes((short)1).CopyTo(header, 20);
        BitConverter.GetBytes((short)2).CopyTo(header, 22);
        BitConverter.GetBytes(rate).CopyTo(header, 24);
        BitConverter.GetBytes(rate * 4).CopyTo(header, 28);
        BitConverter.GetBytes((short)4).CopyTo(header, 32);
        BitConverter.GetBytes((short)16).CopyTo(header, 34);
        Encoding.ASCII.GetBytes("data").CopyTo(header, 36);
        BitConverter.GetBytes(dataBytes).CopyTo(header, 40);

        string tmp = cachePath + "." + Guid.NewGuid().ToString("N")[..6] + ".tmp";
        float peak = 0f;
        try
        {
            using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None, 32768, false))
            {
                fs.Write(header, 0, header.Length);
                var bbuf = new byte[Math.Min(totalFrames, 8192) * 4];
                int framePos = 0;
                while (framePos < totalFrames)
                {
                    int frames = Math.Min(8192, totalFrames - framePos);
                    for (int f = 0; f < frames; f++)
                    {
                        float l = samples[(framePos + f) * 2];
                        float r = samples[(framePos + f) * 2 + 1];
                        if (Math.Abs(l) > peak) peak = Math.Abs(l);
                        if (Math.Abs(r) > peak) peak = Math.Abs(r);
                        short sl = (short)Math.Clamp((int)(l * 32767f), -32768, 32767);
                        short sr = (short)Math.Clamp((int)(r * 32767f), -32768, 32767);
                        int bi = f * 4;
                        bbuf[bi] = (byte)(sl & 0xFF); bbuf[bi + 1] = (byte)((sl >> 8) & 0xFF);
                        bbuf[bi + 2] = (byte)(sr & 0xFF); bbuf[bi + 3] = (byte)((sr >> 8) & 0xFF);
                    }
                    fs.Write(bbuf, 0, frames * 4);
                    framePos += frames;
                }
            }
            if (peak >= 0.001f) { File.Move(tmp, cachePath, overwrite: true); return true; }
            try { File.Delete(tmp); } catch { }
            return false;
        }
        catch { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } return false; }
    }

    private void RenderPreviewToFile(Card card, string? wildPart, string cachePath)
    {
        if (File.Exists(cachePath)) return;
        const int rate = 24000;
        var mix = new MixEngine(rate);
        var dir = new MixDirector(mix, _audioDir) { PinMaster = true };
        if (card.Type == CardType.Wild && wildPart == "transition")
        {
            var stinger = dir.RenderWildTransitionPreview(card);
            if (stinger != null) WriteFloatStereoWav(stinger, rate, cachePath);
            return;
        }
        double bpm = card.Tempo > 0 ? card.Tempo : 120;
        dir.SetTempo(bpm);
        if (card.Key != MusicKey.None) dir.SetKey((int)card.Key, card.Mode == MusicMode.Minor);

        if (card.Type == CardType.Wild && wildPart != null)
        {
            dir.SetSlotVolume(0, 0.92);
            dir.OnSlot(0, card, new[] { wildPart }, false);
        }
        else if (card.Type == CardType.Wild)
        {
            dir.SetSlotVolume(0, 0.85);
            dir.SetSlotVolume(4, 0.85);
            dir.OnSlot(0, card, new[] { "lead", "loop" }, false);
            dir.OnSlot(4, card, new[] { "beat", "bass" }, false);
        }
        else
        {
            dir.SetSlotVolume(0, 0.9);
            dir.OnSlot(0, card, new string?[] { null }, false);
        }
        mix.WaitIdle(8000);

        // Render 1 exact loop phrase (clamped 8..20s) — <audio loop> repeats it seamlessly!
        int bars = card.NumBars is > 0 and <= 16 ? card.NumBars : 8;
        double phraseSec = bars * 4.0 * 60.0 / bpm;
        double seconds = Math.Clamp(phraseSec, 8.0, 20.0);
        int totalFrames = (int)(seconds * rate);
        int dataBytes = totalFrames * 4;

        var header = new byte[44];
        Encoding.ASCII.GetBytes("RIFF").CopyTo(header, 0);
        BitConverter.GetBytes(36 + dataBytes).CopyTo(header, 4);
        Encoding.ASCII.GetBytes("WAVEfmt ").CopyTo(header, 8);
        BitConverter.GetBytes(16).CopyTo(header, 16);
        BitConverter.GetBytes((short)1).CopyTo(header, 20);
        BitConverter.GetBytes((short)2).CopyTo(header, 22);
        BitConverter.GetBytes(rate).CopyTo(header, 24);
        BitConverter.GetBytes(rate * 4).CopyTo(header, 28);
        BitConverter.GetBytes((short)4).CopyTo(header, 32);
        BitConverter.GetBytes((short)16).CopyTo(header, 34);
        Encoding.ASCII.GetBytes("data").CopyTo(header, 36);
        BitConverter.GetBytes(dataBytes).CopyTo(header, 40);

        string tmp = cachePath + "." + Guid.NewGuid().ToString("N")[..6] + ".tmp";
        float peak = 0f;
        try
        {
            using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None, 32768, false))
            {
                fs.Write(header, 0, header.Length);
                const int chunkFrames = 4096;
                var fbuf = new float[chunkFrames * 2];
                var bbuf = new byte[chunkFrames * 4];
                int fin = Math.Min(totalFrames, rate / 100);
                int fout = Math.Min(totalFrames, rate / 16);
                int framePos = 0;
                while (framePos < totalFrames)
                {
                    int frames = Math.Min(chunkFrames, totalFrames - framePos);
                    mix.Read(fbuf, 0, frames * 2);
                    for (int f = 0; f < frames; f++)
                    {
                        int absF = framePos + f;
                        float g = absF < fin ? (float)absF / fin : absF >= totalFrames - fout ? (float)(totalFrames - 1 - absF) / fout : 1f;
                        float l = fbuf[f * 2] * g, r = fbuf[f * 2 + 1] * g;
                        if (Math.Abs(l) > peak) peak = Math.Abs(l);
                        if (Math.Abs(r) > peak) peak = Math.Abs(r);
                        short sl = (short)Math.Clamp((int)(l * 32767f), -32768, 32767);
                        short sr = (short)Math.Clamp((int)(r * 32767f), -32768, 32767);
                        int bi = f * 4;
                        bbuf[bi] = (byte)(sl & 0xFF); bbuf[bi + 1] = (byte)((sl >> 8) & 0xFF);
                        bbuf[bi + 2] = (byte)(sr & 0xFF); bbuf[bi + 3] = (byte)((sr >> 8) & 0xFF);
                    }
                    fs.Write(bbuf, 0, frames * 4);
                    framePos += frames;
                }
            }
            if (peak >= 0.001f) File.Move(tmp, cachePath, overwrite: true);
            else { try { File.Delete(tmp); } catch { } }
        }
        catch { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } }
    }

    private async Task HandleCardPreviewAsync(HttpListenerContext ctx, CancellationToken ct)
    {
        var cid = ctx.Request.QueryString["cid"];
        if (string.IsNullOrWhiteSpace(cid)) { await WriteStatusAsync(ctx, 400); return; }
        var card = ResolveCardOrRemap(cid);
        if (card == null) { await WriteStatusAsync(ctx, 404); return; }
        _lastPlayedCard = card;

        string? rawPart = ctx.Request.QueryString["part"]?.Trim().ToLowerInvariant();
        string? wildPart = (card.Type == CardType.Wild && rawPart is "lead" or "loop" or "beat" or "bass" or "transition") ? rawPart : null;

        try
        {
            var cacheDir = IOPath.Combine(_root, "cache", "previews");
            Directory.CreateDirectory(cacheDir);
            string safe = string.Concat(card.Cid.Select(c => char.IsLetterOrDigit(c) || c == '_' || c == '-' ? c : '_'));
            string revTag = "";
            if (cid.Trim().StartsWith("remap_", StringComparison.OrdinalIgnoreCase))
            {
                string sig = $"{card.AudioId}|{card.Tempo}|{card.Key}|{card.Mode}|{card.CustomTransitionPath}|{string.Join(",", (card.CustomParts ?? new Dictionary<string, string>()).OrderBy(k => k.Key).Select(k => k.Key + "=" + k.Value))}";
                revTag = "_" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(sig)))[..8];
            }
            string cachePath = IOPath.Combine(cacheDir, safe + revTag + (wildPart != null ? "_" + wildPart : "") + "_v3.wav");

            // Fast path: already cached on disk (or prewarmed!) -> serve immediately in <15ms
            if (File.Exists(cachePath))
            {
                ctx.Response.Headers["Cache-Control"] = "public, max-age=86400";
                await WriteFileAsync(ctx, cachePath, "audio/wav");
                return;
            }

            if (card.Type == CardType.Wild && wildPart == "transition")
            {
                bool ok = await Task.Run(() =>
                {
                    const int trRate = 24000;
                    var trMix = new MixEngine(trRate);
                    var trDir = new MixDirector(trMix, _audioDir) { PinMaster = true };
                    var stinger = trDir.RenderWildTransitionPreview(card);
                    return stinger != null && WriteFloatStereoWav(stinger, trRate, cachePath);
                }, ct);
                if (ok && File.Exists(cachePath))
                {
                    ctx.Response.Headers["Cache-Control"] = "public, max-age=86400";
                    await WriteFileAsync(ctx, cachePath, "audio/wav");
                    return;
                }
                await WriteStatusAsync(ctx, 404);
                return;
            }

            // Live-streamed 1-phrase WAV rendering with immediate 1024-frame (~42ms) first flush
            const int rate = 24000;
            var mix = new MixEngine(rate);
            var dir = new MixDirector(mix, _audioDir) { PinMaster = true };
            double bpm = card.Tempo > 0 ? card.Tempo : 120;
            dir.SetTempo(bpm);
            if (card.Key != MusicKey.None) dir.SetKey((int)card.Key, card.Mode == MusicMode.Minor);

            if (card.Type == CardType.Wild && wildPart != null)
            {
                dir.SetSlotVolume(0, 0.92);
                dir.OnSlot(0, card, new[] { wildPart }, false);
            }
            else if (card.Type == CardType.Wild)
            {
                dir.SetSlotVolume(0, 0.85);
                dir.SetSlotVolume(4, 0.85);
                dir.OnSlot(0, card, new[] { "lead", "loop" }, false);
                dir.OnSlot(4, card, new[] { "beat", "bass" }, false);
            }
            else
            {
                dir.SetSlotVolume(0, 0.9);
                dir.OnSlot(0, card, new string?[] { null }, false);
            }
            await Task.Run(() => mix.WaitIdle(8000), ct);

            int bars = card.NumBars is > 0 and <= 16 ? card.NumBars : 8;
            double phraseSec = bars * 4.0 * 60.0 / bpm;
            double seconds = Math.Clamp(phraseSec, 8.0, 20.0);
            int totalFrames = (int)(seconds * rate);
            int dataBytes = totalFrames * 4;

            var header = new byte[44];
            Encoding.ASCII.GetBytes("RIFF").CopyTo(header, 0);
            BitConverter.GetBytes(36 + dataBytes).CopyTo(header, 4);
            Encoding.ASCII.GetBytes("WAVEfmt ").CopyTo(header, 8);
            BitConverter.GetBytes(16).CopyTo(header, 16);
            BitConverter.GetBytes((short)1).CopyTo(header, 20);
            BitConverter.GetBytes((short)2).CopyTo(header, 22);
            BitConverter.GetBytes(rate).CopyTo(header, 24);
            BitConverter.GetBytes(rate * 4).CopyTo(header, 28);
            BitConverter.GetBytes((short)4).CopyTo(header, 32);
            BitConverter.GetBytes((short)16).CopyTo(header, 34);
            Encoding.ASCII.GetBytes("data").CopyTo(header, 36);
            BitConverter.GetBytes(dataBytes).CopyTo(header, 40);

            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = "audio/wav";
            ctx.Response.ContentLength64 = header.Length + dataBytes;
            ctx.Response.Headers["Cache-Control"] = "public, max-age=86400";
            await ctx.Response.OutputStream.WriteAsync(header, 0, header.Length, ct);
            await ctx.Response.OutputStream.FlushAsync(ct);

            string tmp = cachePath + "." + Guid.NewGuid().ToString("N")[..6] + ".tmp";
            bool completed = false;
            float peak = 0f;
            try
            {
                await using var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None, 32768, useAsync: false);
                fs.Write(header, 0, header.Length);

                const int firstChunk = 1024; // ~42ms ultra-low latency start
                const int normalChunk = 2048;
                var fbuf = new float[normalChunk * 2];
                var bbuf = new byte[normalChunk * 4];
                int fin = Math.Min(totalFrames, rate / 100);
                int fout = Math.Min(totalFrames, rate / 16);
                int framePos = 0;

                while (framePos < totalFrames && !ct.IsCancellationRequested)
                {
                    int want = framePos == 0 ? firstChunk : normalChunk;
                    int frames = Math.Min(want, totalFrames - framePos);
                    mix.Read(fbuf, 0, frames * 2);

                    for (int f = 0; f < frames; f++)
                    {
                        int absF = framePos + f;
                        float g = 1f;
                        if (absF < fin) g = (float)absF / fin;
                        else if (absF >= totalFrames - fout) g = (float)(totalFrames - 1 - absF) / fout;

                        float l = fbuf[f * 2] * g;
                        float r = fbuf[f * 2 + 1] * g;
                        float al = Math.Abs(l), ar = Math.Abs(r);
                        if (al > peak) peak = al;
                        if (ar > peak) peak = ar;

                        short sl = (short)Math.Clamp((int)(l * 32767f), -32768, 32767);
                        short sr = (short)Math.Clamp((int)(r * 32767f), -32768, 32767);
                        int bi = f * 4;
                        bbuf[bi] = (byte)(sl & 0xFF);
                        bbuf[bi + 1] = (byte)((sl >> 8) & 0xFF);
                        bbuf[bi + 2] = (byte)(sr & 0xFF);
                        bbuf[bi + 3] = (byte)((sr >> 8) & 0xFF);
                    }

                    int byteLen = frames * 4;
                    fs.Write(bbuf, 0, byteLen);
                    try
                    {
                        await ctx.Response.OutputStream.WriteAsync(bbuf, 0, byteLen, ct);
                        if (framePos < rate) await ctx.Response.OutputStream.FlushAsync(ct);
                    }
                    catch
                    {
                        break;
                    }
                    framePos += frames;
                }
                completed = framePos >= totalFrames && peak >= 0.001f;
            }
            finally
            {
                if (completed)
                {
                    try { File.Move(tmp, cachePath, overwrite: true); } catch { try { File.Delete(tmp); } catch { } }
                }
                else
                {
                    try { if (File.Exists(tmp)) File.Delete(tmp); } catch { }
                }
                try { ctx.Response.OutputStream.Close(); } catch { }
            }
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"Card preview failed ({cid}): {ex.Message}");
            await WriteJsonAsync(ctx, new { error = "Preview failed" }, 500);
        }
    }

    private (string wav, string xml) ExportMixToAndroid(Snapshot m)
    {
        const int rate = 24000;
        const double seconds = 90;
        var entries = m.Slots.Select(sl => (sl, card: MixUtil.ResolveSlotCard(sl, _db, _customAudioDir))).Where(x => x.card != null).ToList();
        if (entries.Count == 0) throw new InvalidOperationException("None of this mix's cards are known.");

        var mix = new MixEngine(rate);
        var dir = new MixDirector(mix, _audioDir) { PinMaster = true };
        if (Enum.TryParse<MusicKey>(m.Key, true, out var k) && k != MusicKey.None) dir.SetKey((int)k, m.Mode == "Minor");
        dir.SetTempo(m.Tempo);
        for (int i = 0; i < Rules.MaxSlots; i++)
        {
            var sl = m.Slots.FirstOrDefault(x => x.Slot == i);
            dir.SetSlotVolume(i, sl == null ? 0.683 : MixUtil.SnapshotVolume(sl));
        }

        double entryBeats = entries.Any(e => e.sl.Slot >= Rules.Slots) ? Math.Max(2.0, MixPlaybackMode.BeatsBetweenCards / 2.0) : MixPlaybackMode.BeatsBetweenCards;
        var outBuf = new List<float>();
        var chunk = new float[2400];
        int next = 0;
        double b0 = 0;
        while (outBuf.Count < seconds * rate * 2)
        {
            while (next < entries.Count && (next == 0 || mix.BeatPosition - b0 >= next * entryBeats))
            {
                var (sl, card) = entries[next++];
                dir.OnSlot(sl.Slot, card!, Rules.AudioParts(card!, sl.Slot), false);
                mix.WaitIdle();
                if (next == 1) b0 = mix.BeatPosition;
            }
            mix.Read(chunk, 0, chunk.Length);
            outBuf.AddRange(chunk);
        }
        var pcm = outBuf.ToArray();
        int fade = Math.Min(pcm.Length / 2, rate * 2);
        for (int f = 0, fin = Math.Min(pcm.Length / 2, rate / 50); f < fin; f++) { float g = (float)f / fin; pcm[f * 2] *= g; pcm[f * 2 + 1] *= g; }
        for (int f = 0; f < fade; f++) { float g = 1 - (float)f / fade; int at = pcm.Length / 2 - fade + f; pcm[at * 2] *= g; pcm[at * 2 + 1] *= g; }

        string safe = string.Concat((m.Name.Length > 0 ? m.Name : "Mix").Select(c => IOPath.GetInvalidFileNameChars().Contains(c) || c == ':' ? '_' : c)).Trim();
        if (string.IsNullOrEmpty(safe)) safe = "Mix";
        string stamp = DateTime.Now.ToString("yyyy-MM-dd HHmmss");
        string wavName = $"{safe} {stamp}.wav";
        string xmlName = $"{safe} {stamp}.dropmix.xml";

        // Render to a temp folder first, then save directly into the phone's public Downloads folder (MediaStore on Android 10+).
        var tmpDir = IOPath.Combine(_root, "exports_tmp");
        Directory.CreateDirectory(tmpDir);
        string tmpWav = IOPath.Combine(tmpDir, wavName);
        string tmpXml = IOPath.Combine(tmpDir, xmlName);
        WavWriter.WriteStereo16(tmpWav, pcm, rate);
        using (var fs = File.Create(tmpXml))
            new XmlSerializer(typeof(SnapshotContainer)).Serialize(fs, new SnapshotContainer { Snapshots = new() { m } });

        string finalWav = SaveToDownloads(tmpWav, wavName, "audio/wav");
        string finalXml = SaveToDownloads(tmpXml, xmlName, "application/xml");
        try { File.Delete(tmpWav); } catch { }
        try { File.Delete(tmpXml); } catch { }
        return (finalWav, finalXml);
    }

    private string SaveToDownloads(string srcFile, string displayName, string mimeType)
    {
        if (Build.VERSION.SdkInt >= BuildVersionCodes.Q)
        {
            try
            {
                var resolver = _context.ContentResolver;
                if (resolver != null)
                {
                    var values = new ContentValues();
                    values.Put(MediaStore.IMediaColumns.DisplayName, displayName);
                    values.Put(MediaStore.IMediaColumns.MimeType, mimeType);
                    values.Put(MediaStore.IMediaColumns.RelativePath, global::Android.OS.Environment.DirectoryDownloads + "/OpenMix");
                    var uri = resolver.Insert(MediaStore.Downloads.ExternalContentUri!, values);
                    if (uri != null)
                    {
                        using var outStream = resolver.OpenOutputStream(uri);
                        using var inStream = File.OpenRead(srcFile);
                        if (outStream != null) inStream.CopyTo(outStream);
                        return $"Download/OpenMix/{displayName}";
                    }
                }
            }
            catch (Exception ex) { Log.Warn(Tag, $"MediaStore Downloads save failed: {ex.Message}"); }
        }

        var dlDir = global::Android.OS.Environment.GetExternalStoragePublicDirectory(global::Android.OS.Environment.DirectoryDownloads)?.AbsolutePath
                    ?? IOPath.Combine(_root, "exports");
        var outDir = IOPath.Combine(dlDir, "OpenMix");
        Directory.CreateDirectory(outDir);
        var dest = IOPath.Combine(outDir, displayName);
        File.Copy(srcFile, dest, overwrite: true);
        return dest;
    }

    private async Task<List<(int Slot, ulong Uid)>> ReadBoardUidsAsync(CancellationToken ct)
    {
        var list = new List<(int, ulong)>();
        var b = _getBoard();
        if (b == null || !b.IsConnected) return list;
        var stacks = b.Contents();
        for (int i = 0; i < 5; i++)
        {
            if (i < stacks.Length && stacks[i].Count > 0)
            {
                foreach (var u in await b.ReadUidsAsync((Slot)i, ct))
                    list.Add((i, u));
            }
        }
        return list;
    }

    private async Task HandleClaimAddAsync(HttpListenerContext ctx, CancellationToken ct)
    {
        if (!ClaimOpen) { await WriteJsonAsync(ctx, new { error = "The Add to Collection screen isn't open." }, 400); return; }
        if (!_claim.TryBegin()) { await WriteJsonAsync(ctx, _claim.View(ClaimOpen, _boardStatus.State, _collection, _db)); return; }
        try
        {
            var uids = await ReadBoardUidsAsync(ct);
            _claim.Set(uids, _collection);
            var fresh = uids.Where(x => !_collection.Owns(x.Uid)).ToList();
            if (uids.Count > ClaimState.MaxTotal || uids.GroupBy(x => x.Slot).Any(g => g.Count() > ClaimState.MaxPerSlot))
            {
                _claim.Message = string.Format(Loc.Get("Collection_ClaimTooManyCards") ?? "Too many cards: the board can check at most {0} at a time.", ClaimState.MaxTotal);
                _claim.Error = true;
            }
            else if (fresh.Count == 0)
            {
                _claim.Message = string.Format(Loc.Get("Collection_ClaimCardsResult") ?? "Added {0} cards.", 0);
                _claim.Error = false;
            }
            else
            {
                var before = _collection.OwnedCids();
                int added = 0, failed = 0;
                var icons = new HashSet<string>();
                var b = _getBoard();
                foreach (var (slot, uid) in fresh)
                {
                    var card = _db.Resolve(BoardProtocol.CtiFromUid(uid));
                    if (card == null || b == null) { failed++; continue; }
                    byte[]? sig = null;
                    try
                    {
                        var rawSig = await b.ReadSignatureAsync(uid & 0xFFFF_FFFF_FFFFUL, ct);
                        if (CardSignature.VerifyCard(uid, rawSig)) sig = rawSig;
                    }
                    catch { }
                    if (sig == null) { failed++; continue; }
                    if (_collection.Add(uid, card.Cid, card.Icon, sig))
                    {
                        added++;
                        if (card.Icon.Length > 0) icons.Add(card.Icon);
                    }
                }
                int newCards = _collection.OwnedCids().Except(before).Count();
                var owned = _collection.OwnedCids();
                foreach (var icon in icons)
                    if (_table.AllCards.Where(c => c.Icon == icon).All(c => owned.Contains(c.Cid)))
                        _badges.Track("collection_registerAll", null, icon);
                _claim.Error = added == 0;
                _claim.Message = added == 0
                    ? Loc.Get("Collection_ClaimCardsFailed") ?? "No cards were added."
                    : string.Format(Loc.Get("Collection_ClaimCardsResult") ?? "Added {0} cards.", added)
                      + (failed > 0 ? $" {failed} could not be verified." : "");
                _claim.NewCards = newCards;
                _claim.Set(await ReadBoardUidsAsync(ct), _collection);
            }
            _claim.ResultAt = DateTime.UtcNow;
        }
        finally
        {
            _claim.End();
            _table.Touch();
        }
        await WriteJsonAsync(ctx, _claim.View(ClaimOpen, _boardStatus.State, _collection, _db));
    }

    // ==================== Static File Handlers ====================

    private async Task ServeUiAssetAsync(HttpListenerContext ctx, string name)
    {
        var safe = IOPath.GetFileNameWithoutExtension(name);
        // Serve bundled 2048x2048 Real-ESRGAN HD pack icons (including DM-matched om_custom.png) straight from APK assets first
        try
        {
            using var assetStream = _assets.Open("wwwroot/hd_icons/" + safe.ToLowerInvariant() + ".png");
            using var ms = new MemoryStream();
            await assetStream.CopyToAsync(ms);
            var bytes = ms.ToArray();
            ctx.Response.Headers["Cache-Control"] = "public, max-age=86400";
            ctx.Response.ContentType = "image/png";
            ctx.Response.ContentLength64 = bytes.Length;
            await ctx.Response.OutputStream.WriteAsync(bytes);
            ctx.Response.Close();
            return;
        }
        catch { }
        if (safe.Equals("sys_overdrive", StringComparison.OrdinalIgnoreCase)
            || safe.Equals("sys_showdown", StringComparison.OrdinalIgnoreCase)
            || safe.Equals("sys_mixgrid", StringComparison.OrdinalIgnoreCase)
            || safe.Equals("om_custom", StringComparison.OrdinalIgnoreCase)
            || safe.StartsWith("cp_", StringComparison.OrdinalIgnoreCase))
        {
            string? svg = safe.ToLowerInvariant() switch
            {
                "cp_star" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" d="M128 16l31 68 74 8-55 50 15 74-65-37-65 37 15-74-55-50 74-8z"/></svg>""",
                "cp_bolt" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" d="M150 14L44 142h64l-18 100 122-136h-68z"/></svg>""",
                "cp_crown" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" d="M22 192L38 66l54 48 36-62 36 62 54-48 16 126zm12 22h188v20H34z"/></svg>""",
                "cp_flame" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" d="M134 16c26 42 74 72 74 134 0 49-36 90-80 90s-80-36-80-86c0-36 22-66 40-88-2 22 10 38 22 44-4-34 8-68 24-94zm-6 124c-18 14-28 32-28 50 0 18 13 30 28 30s28-12 28-30c0-18-12-34-28-50z"/></svg>""",
                "cp_vinyl" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" fill-rule="evenodd" d="M128 18a110 110 0 1 0 0 220 110 110 0 0 0 0-220zm0 74a36 36 0 1 1 0 72 36 36 0 0 1 0-72zm0 22a14 14 0 1 0 0 28 14 14 0 0 0 0-28z"/></svg>""",
                "cp_skull" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" fill-rule="evenodd" d="M128 22c-56 0-96 40-96 92 0 34 18 62 44 76v34h104v-34c26-14 44-42 44-76 0-52-40-92-96-92zm-38 80a22 22 0 1 1 0 44 22 22 0 0 1 0-44zm76 0a22 22 0 1 1 0 44 22 22 0 0 1 0-44zm-50 86h24v22h-24z"/></svg>""",
                "cp_diamond" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" d="M58 34h140l42 64-112 132L16 98z"/></svg>""",
                "cp_wave" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect x="20" y="96" width="24" height="64" rx="12" fill="#FFFFFF"/><rect x="62" y="54" width="24" height="148" rx="12" fill="#FFFFFF"/><rect x="104" y="24" width="24" height="208" rx="12" fill="#FFFFFF"/><rect x="146" y="64" width="24" height="128" rx="12" fill="#FFFFFF"/><rect x="188" y="38" width="24" height="180" rx="12" fill="#FFFFFF"/></svg>""",
                "om_custom" => """
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs><clipPath id="om-cut"><polygon points="0,0 139,0 63,256 0,256"/></clipPath></defs>
  <path clip-path="url(#om-cut)" fill="#FFFFFF" fill-rule="evenodd" d="M61.5 72.1C96 72.1 115.4 92 115.4 128 115.4 164 96 183.8 61.5 183.8 27 183.8 7.6 164 7.6 128 7.6 92 27 72.1 61.5 72.1ZM61.5 102.2C46.5 102.2 38.7 111 38.7 128 38.7 145 46.5 153.8 61.5 153.8 76.5 153.8 84.3 145 84.3 128 84.3 111 76.5 102.2 61.5 102.2Z"/>
  <path fill="#FFFFFF" d="M74.8 183.8L150.2 72.1H179.4V125L216 72.1H248.1V183.8H214.4V132L176.2 183.8H146.5V132L113.2 183.8Z"/>
</svg>
""",
                "sys_overdrive" => """
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <path fill="#FFFFFF" fill-rule="evenodd" clip-rule="evenodd" d="M128 18C67.25 18 18 67.25 18 128c0 45.8 28 85.07 67.85 101.56l10.6-25.2C66.6 191.5 45.5 162.1 45.5 128c0-45.56 36.94-82.5 82.5-82.5 9.1 0 17.85 1.47 26.04 4.2l11.96-25.78C154.15 20.08 141.35 18 128 18zm110 110c0-45.14-27.21-83.93-66.11-100.85l-10.75 25.04C190.07 65.28 210.5 94.3 210.5 128c0 45.56-36.94 82.5-82.5 82.5-8.2 0-16.12-1.2-23.6-3.44l-11.9 25.8c11.2 3.34 23.1 5.14 35.5 5.14 60.75 0 110-49.25 110-110z"/>
  <path stroke="#FFFFFF" stroke-width="11" stroke-linecap="round" d="M68 128c0-33.14 26.86-60 60-60M188 128c0 33.14-26.86 60-60 60"/>
  <path fill="#FFFFFF" d="M158 10L78 134h46l-28 112 90-130h-48L158 10z"/>
</svg>
""",
                "sys_showdown" => """
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <path fill="#FFFFFF" d="M36 96l28-54 40 34 24-52 24 52 40-34 28 54-18 20H54L36 96z"/>
  <rect x="52" y="128" width="152" height="16" rx="8" fill="#FFFFFF"/>
  <circle cx="72" cy="196" r="40" stroke="#FFFFFF" stroke-width="15"/>
  <circle cx="72" cy="196" r="12" fill="#FFFFFF"/>
  <circle cx="184" cy="196" r="40" stroke="#FFFFFF" stroke-width="15"/>
  <circle cx="184" cy="196" r="12" fill="#FFFFFF"/>
  <path fill="#FFFFFF" d="M128 158l14 38-14 38-14-38 14-38z"/>
</svg>
""",
                "sys_mixgrid" => """
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <rect x="24" y="24" width="58" height="58" rx="12" fill="#FFFFFF"/>
  <rect x="99" y="24" width="58" height="58" rx="12" stroke="#FFFFFF" stroke-width="12"/>
  <rect x="174" y="24" width="58" height="58" rx="12" fill="#FFFFFF"/>
  <rect x="24" y="99" width="58" height="58" rx="12" stroke="#FFFFFF" stroke-width="12"/>
  <rect x="99" y="99" width="58" height="58" rx="12" fill="#FFFFFF"/>
  <rect x="174" y="99" width="58" height="58" rx="12" stroke="#FFFFFF" stroke-width="12"/>
  <rect x="24" y="174" width="58" height="58" rx="12" fill="#FFFFFF"/>
  <rect x="99" y="174" width="58" height="58" rx="12" stroke="#FFFFFF" stroke-width="12"/>
  <rect x="174" y="174" width="58" height="58" rx="12" fill="#FFFFFF"/>
  <path stroke="#FFFFFF" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" d="M53 53l75 75 75-75M53 203l75-75 75 75"/>
</svg>
""",
                _ => null,
            };
            if (svg != null)
            {
                var bytes = Encoding.UTF8.GetBytes(svg);
                ctx.Response.Headers["Cache-Control"] = "public, max-age=86400";
                ctx.Response.ContentType = "image/svg+xml";
                ctx.Response.ContentLength64 = bytes.Length;
                await ctx.Response.OutputStream.WriteAsync(bytes);
                ctx.Response.Close();
                return;
            }
        }
        var path = new[]
        {
            IOPath.Combine(_uiDir, "hd_icons", safe + ".png"),
            IOPath.Combine(_uiDir, safe + ".png"),
            IOPath.Combine(_uiDir, "obb_ui", safe + ".png"),
            IOPath.Combine(_uiDir, "obb_ui", safe + " .png"),
            IOPath.Combine(_uiDir, "tutorial", safe + ".png"),
        }.FirstOrDefault(File.Exists);

        if (path == null) { await WriteStatusAsync(ctx, 404); return; }
        await ServeArtWithEtagAsync(ctx, path, "image/png");
    }

    private async Task<object> BuildRemapsViewAsync(CancellationToken ct)
    {
        static object? CardDto(Card? c) => c == null ? null : new
        {
            cid = c.Cid,
            name = c.Name,
            artist = c.Artist,
            type = c.Type.ToString(),
            power = c.Power,
            image = c.ImageName,
            bpm = Math.Round(c.Tempo),
            key = c.Key.ToString(),
            mode = c.Mode.ToString(),
            icon = c.Icon,
            instruments = c.Instruments,
        };

        var uids = await ReadBoardUidsAsync(ct);
        var onBoard = uids.Select(x =>
        {
            var cti = BoardProtocol.CtiFromUid(x.Uid);
            var orig = _db.Resolve(cti);
            var remap = _remaps.Get(x.Uid);
            var eff = remap != null ? _remaps.BuildEffectiveCard(remap, _db) ?? orig : orig;
            return new
            {
                slot = x.Slot,
                uid = x.Uid.ToString("X16"),
                originalCti = cti.Value,
                original = CardDto(orig),
                effective = CardDto(eff),
                isRemapped = remap != null,
                remap,
            };
        }).ToArray();

        var saved = _remaps.All().Select(r =>
        {
            var orig = _db.ResolveCid(r.OriginalCid) ?? _db.Resolve(new Cti(r.OriginalCti));
            var eff = _remaps.BuildEffectiveCard(r, _db) ?? orig;
            return new
            {
                uid = r.Uid,
                originalCti = r.OriginalCti,
                original = CardDto(orig),
                effective = CardDto(eff),
                remap = r,
            };
        }).ToArray();

        string[] customAudio = Directory.Exists(_customAudioDir)
            ? Directory.GetFiles(_customAudioDir).Select(IOPath.GetFileName).Where(f => f != null && (f.EndsWith(".ogg", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".wav", StringComparison.OrdinalIgnoreCase))).OrderBy(f => f).ToArray()!
            : Array.Empty<string>();
        string[] customArt = Directory.Exists(_customArtDir)
            ? Directory.GetFiles(_customArtDir).Select(IOPath.GetFileName).Where(f => f != null).OrderBy(f => f).ToArray()!
            : Array.Empty<string>();

        string? localIp = LanAddresses().FirstOrDefault();
        return new
        {
            board = _boardStatus.State,
            open = RemapperOpen,
            localAddress = localIp != null ? $"{localIp}:{Port}" : $"127.0.0.1:{Port}",
            onBoard,
            remaps = saved,
            customPacks = _customPacks.All(),
            customAudioFiles = customAudio,
            customArtFiles = customArt,
        };
    }

    private static (string Path, string Mime)? FindArtFile(string dir, string safe)
    {
        if (!Directory.Exists(dir)) return null;
        foreach (var (ext, mime) in new[] { (".webp", "image/webp"), (".jpg", "image/jpeg"), (".jpeg", "image/jpeg"), (".png", "image/png") })
        {
            var p = IOPath.Combine(dir, safe + ext);
            if (File.Exists(p)) return (p, mime);
        }
        try
        {
            var match = Directory.EnumerateFiles(dir)
                .FirstOrDefault(f => string.Equals(IOPath.GetFileNameWithoutExtension(f), safe, StringComparison.OrdinalIgnoreCase));
            if (match != null)
            {
                var mime = IOPath.GetExtension(match).ToLowerInvariant() switch
                {
                    ".png" => "image/png",
                    ".webp" => "image/webp",
                    _ => "image/jpeg",
                };
                return (match, mime);
            }
        }
        catch { }
        return null;
    }

    private async Task ServeArtWithEtagAsync(HttpListenerContext ctx, string path, string mime)
    {
        try
        {
            var fi = new FileInfo(path);
            var etag = $"\"{fi.Length}-{fi.LastWriteTimeUtc.Ticks}\"";
            ctx.Response.Headers["Cache-Control"] = "no-cache";
            ctx.Response.Headers["ETag"] = etag;
            if (string.Equals(ctx.Request.Headers["If-None-Match"], etag, StringComparison.Ordinal))
            {
                ctx.Response.StatusCode = 304;
                ctx.Response.Close();
                return;
            }
        }
        catch { }
        await WriteFileAsync(ctx, path, mime);
    }

    private async Task ServeCardArtAsync(HttpListenerContext ctx, string image)
    {
        var fileName = IOPath.GetFileName(image);
        if (!string.IsNullOrWhiteSpace(fileName))
        {
            var customPath = IOPath.Combine(_customArtDir, fileName);
            if (File.Exists(customPath))
            {
                var mime = IOPath.GetExtension(fileName).ToLowerInvariant() switch
                {
                    ".png" => "image/png",
                    ".webp" => "image/webp",
                    _ => "image/jpeg",
                };
                await ServeArtWithEtagAsync(ctx, customPath, mime);
                return;
            }
        }
        var safe = IOPath.GetFileNameWithoutExtension(image);
        bool wantThumb = string.Equals(ctx.Request.QueryString["q"], "thumb", StringComparison.OrdinalIgnoreCase);
        var dirs = wantThumb
            ? new[] { _thumbDir, _pngDir, _hdDir }
            : new[] { _hdDir, _pngDir, _thumbDir };
        foreach (var dir in dirs)
        {
            var found = FindArtFile(dir, safe);
            if (found != null)
            {
                await ServeArtWithEtagAsync(ctx, found.Value.Path, found.Value.Mime);
                return;
            }
        }
        await WriteStatusAsync(ctx, 404);
    }

    private async Task ServeFontAsync(HttpListenerContext ctx, string name)
    {
        var safe = IOPath.GetFileName(name);
        var path = IOPath.Combine(_uiDir, "fonts", safe);
        if (!safe.EndsWith(".ttf", StringComparison.OrdinalIgnoreCase) || !File.Exists(path))
        {
            await WriteStatusAsync(ctx, 404);
            return;
        }
        ctx.Response.Headers["Cache-Control"] = "public, max-age=86400";
        await WriteFileAsync(ctx, path, "font/ttf");
    }

    private async Task ServeWwwAssetAsync(HttpListenerContext ctx, string path)
    {
        try
        {
            using var stream = _assets.Open("wwwroot/" + path);
            using var ms = new MemoryStream();
            await stream.CopyToAsync(ms);
            var bytes = ms.ToArray();
            var ext = IOPath.GetExtension(path).ToLowerInvariant();
            ctx.Response.ContentType = ext switch
            {
                ".html" => "text/html; charset=utf-8",
                ".css" => "text/css; charset=utf-8",
                ".js" => "application/javascript; charset=utf-8",
                ".png" => "image/png",
                ".svg" => "image/svg+xml",
                ".json" => "application/json; charset=utf-8",
                _ => "application/octet-stream",
            };
            ctx.Response.Headers["Cache-Control"] = ext is ".png" or ".svg" or ".woff2" or ".ttf"
                ? "public, max-age=86400"
                : "no-cache";
            ctx.Response.ContentLength64 = bytes.Length;
            await ctx.Response.OutputStream.WriteAsync(bytes);
            ctx.Response.Close();
        }
        catch
        {
            await WriteStatusAsync(ctx, 404);
        }
    }

    // ==================== HTTP Utility ====================

    private async Task WriteActionResultAsync(HttpListenerContext ctx, string? token, ActionResult r)
    {
        if (r.Ok) await WriteJsonAsync(ctx, new { ok = true });
        else if (_table.ByToken(token) == null && token != null) await WriteStatusAsync(ctx, 401);
        else await WriteJsonAsync(ctx, new { error = r.Error }, 400);
    }

    private static async Task<T?> ReadJsonAsync<T>(HttpListenerContext ctx)
    {
        try
        {
            using var sr = new StreamReader(ctx.Request.InputStream, ctx.Request.ContentEncoding ?? Encoding.UTF8);
            var body = await sr.ReadToEndAsync();
            if (string.IsNullOrWhiteSpace(body)) return default;
            return JsonSerializer.Deserialize<T>(body, JsonOpts);
        }
        catch { return default; }
    }

    private static async Task WriteJsonAsync(HttpListenerContext ctx, object data, int status = 200)
    {
        var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(data, JsonOpts));
        ctx.Response.KeepAlive = false;
        ctx.Response.StatusCode = status;
        ctx.Response.ContentType = "application/json; charset=utf-8";
        ctx.Response.Headers["Cache-Control"] = "no-cache";
        ctx.Response.ContentLength64 = bytes.Length;
        await ctx.Response.OutputStream.WriteAsync(bytes);
        ctx.Response.Close();
    }

    private static async Task WriteTextAsync(HttpListenerContext ctx, string text, string contentType, int status = 200)
    {
        var bytes = Encoding.UTF8.GetBytes(text);
        ctx.Response.KeepAlive = false;
        ctx.Response.StatusCode = status;
        ctx.Response.ContentType = contentType;
        ctx.Response.ContentLength64 = bytes.Length;
        await ctx.Response.OutputStream.WriteAsync(bytes);
        ctx.Response.Close();
    }

    private static async Task WriteFileAsync(HttpListenerContext ctx, string file, string contentType)
    {
        var bytes = await File.ReadAllBytesAsync(file);
        ctx.Response.KeepAlive = false;
        ctx.Response.ContentType = contentType;
        ctx.Response.ContentLength64 = bytes.Length;
        await ctx.Response.OutputStream.WriteAsync(bytes);
        ctx.Response.Close();
    }

    private static Task WriteStatusAsync(HttpListenerContext ctx, int status)
    {
        ctx.Response.KeepAlive = false;
        ctx.Response.StatusCode = status;
        ctx.Response.Close();
        return Task.CompletedTask;
    }

    private static IEnumerable<IPEndPoint> BroadcastEndpoints(int port)
    {
        var set = new HashSet<string>();
        var list = new List<IPEndPoint>();
        try
        {
            foreach (var n in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (n.OperationalStatus != OperationalStatus.Up || n.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                foreach (var a in n.GetIPProperties().UnicastAddresses)
                {
                    if (a.Address.AddressFamily != AddressFamily.InterNetwork || IPAddress.IsLoopback(a.Address)) continue;
                    var ipBytes = a.Address.GetAddressBytes();
                    if (ipBytes[0] == 169 && ipBytes[1] == 254) continue;
                    var maskBytes = a.IPv4Mask?.GetAddressBytes();
                    if (maskBytes != null && maskBytes.Length == 4)
                    {
                        var b = new byte[4];
                        for (int i = 0; i < 4; i++) b[i] = (byte)(ipBytes[i] | ~maskBytes[i]);
                        var bIp = new IPAddress(b);
                        if (set.Add(bIp.ToString())) list.Add(new IPEndPoint(bIp, port));
                    }
                }
            }
        }
        catch { }
        if (set.Add(IPAddress.Broadcast.ToString())) list.Add(new IPEndPoint(IPAddress.Broadcast, port));
        return list;
    }

    private static IEnumerable<string> LanAddresses()
    {
        try
        {
            return NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
                .SelectMany(n => n.GetIPProperties().UnicastAddresses)
                .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(a.Address))
                .Select(a => a.Address.ToString())
                .Distinct();
        }
        catch { return Array.Empty<string>(); }
    }

    private static string FormatGenres(string[]? genres)
    {
        if (genres == null || genres.Length == 0) return "";
        return string.Join(" · ", genres
            .Select(g =>
            {
                var s = (g ?? "").Trim();
                if (s.StartsWith("genre_", StringComparison.OrdinalIgnoreCase)) s = s[6..];
                return s.ToLowerInvariant() switch
                {
                    "rnb" => "R&B",
                    "hiphop" or "hip_hop" => "HIP-HOP",
                    "edm" => "EDM",
                    "dnb" => "D&B",
                    _ => s.Replace('_', ' ').ToUpperInvariant()
                };
            })
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .Distinct(StringComparer.OrdinalIgnoreCase));
    }

    private string PackNameFor(Card? c)
    {
        if (c == null) return "";
        if (c.Cid.StartsWith("remap_", StringComparison.OrdinalIgnoreCase))
        {
            var pkId = _remaps.GetCustomPackIdByCid(c.Cid);
            if (!string.IsNullOrWhiteSpace(pkId))
            {
                if (_customPacks.Get(pkId) is { } cp) return cp.Name;
                var official = _decks.Decks.FirstOrDefault(x => string.Equals(x.Icon, pkId, StringComparison.OrdinalIgnoreCase));
                if (official != null) return official.Name;
            }
            if (string.Equals(c.Icon, "om_custom", StringComparison.OrdinalIgnoreCase)) return "Custom Cards";
        }
        if (string.IsNullOrWhiteSpace(c.Icon)) return "";
        var d = _decks.Decks.FirstOrDefault(x => string.Equals(x.Icon, c.Icon, StringComparison.OrdinalIgnoreCase));
        return d?.Name ?? c.Icon;
    }

    private object BuildWearCardMeta(Card c, Dictionary<string, string> deckMap) => new
    {
        cid = c.Cid,
        name = c.Name,
        artist = c.Artist,
        type = c.Type.ToString(),
        power = c.Power,
        image = c.ImageName,
        bpm = Math.Round(c.Tempo),
        key = c.Key.ToString(),
        mode = c.Mode.ToString(),
        genres = FormatGenres(c.Genres),
        year = c.Year ?? "",
        illustrator = c.Illustrator ?? "",
        pack = !string.IsNullOrEmpty(c.Icon) && deckMap.TryGetValue(c.Icon, out var pn) ? pn : (c.Icon ?? ""),
    };

    public string GetWearLibraryJson() => JsonSerializer.Serialize(BuildWearLibrary(), JsonOpts);

    private object BuildWearLibrary()
    {
        var deckMap = _decks.Decks.ToDictionary(d => d.Icon, d => d.Name, StringComparer.OrdinalIgnoreCase);
        var cardsByIcon = _table.AllCards
            .Where(c => !string.IsNullOrEmpty(c.Icon))
            .GroupBy(c => c.Icon, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(
                g => g.Key,
                g => g.OrderBy(c => PackTypeRank(c.Type)).ThenBy(c => c.Power).ThenBy(c => c.Name, StringComparer.OrdinalIgnoreCase)
                    .Select(c => BuildWearCardMeta(c, deckMap)).ToArray(),
                StringComparer.OrdinalIgnoreCase);

        var decks = _decks.Decks.Select(d => new
        {
            icon = d.Icon,
            name = d.Name,
            season = d.Season,
            cards = cardsByIcon.TryGetValue(d.Icon, out var cl) ? cl : Array.Empty<object>(),
        }).ToArray();

        var mixes = _mixes.All().Select(x => new
        {
            id = x.Id,
            name = x.S.Name,
            isDefault = x.Default,
            key = MixUtil.KeyLabel(x.S),
            tempo = Math.Round(x.S.Tempo),
            slots = Enumerable.Range(0, 5).Select(i =>
            {
                var sl = x.S.Slots.FirstOrDefault(s => s.Slot == i);
                var c = sl == null ? null : MixUtil.ResolveSlotCard(sl, _db, _customAudioDir);
                return c == null ? null : BuildWearCardMeta(c, deckMap);
            }).Where(o => o != null).ToArray(),
        }).ToArray();

        return new { decks, mixes };
    }

    public string GetWearStatusJson() => JsonSerializer.Serialize(BuildWearStatus(), JsonOpts);

    private object BuildWearStatus()
    {
        var m = _table.Mode;
        var master = _director?.Master ?? (120.0, (int?)null, (bool?)null);
        var slots = new object[5];
        Card? newestOnBoard = null;
        long newestSeq = -1;
        for (int i = 0; i < 5; i++)
        {
            var top = _table.Top(i);
            if (top != null && _padOrder[i] >= newestSeq)
            {
                newestSeq = _padOrder[i];
                newestOnBoard = top;
            }
            double vol = _director?.Volume(i) ?? 0.683;
            double pv0 = _director?.PartVolume(i, 0) ?? 0.683;
            double pv1 = _director?.PartVolume(i, 1) ?? 0.683;
            bool isDualWild = top?.Type == CardType.Wild && (i == 0 || i == 2 || i == 4);
            string[]? partLabels = isDualWild
                ? (i == 0 ? new[] { "LEAD", "LOOP" } : i == 2 ? new[] { "LOOP", "BEAT" } : new[] { "BEAT", "BASS" })
                : null;
            bool isMuted = top != null && (isDualWild ? (pv0 < 0.04 && pv1 < 0.04) : vol < 0.04);
            bool hasCustomAudio = top != null && (top.CustomParts is { Count: > 0 }
                || (!string.IsNullOrEmpty(top.AudioId) && (top.AudioId.Contains('/') || top.AudioId.Contains('\\'))));
            string? ogCid = (top != null && top.Cti != 0) ? _db.Resolve(new Cti(top.Cti))?.Cid : null;
            string? tvPlayCid = top == null ? null
                : hasCustomAudio ? (ogCid ?? top.Cid)
                : top.Cid.StartsWith("remap_", StringComparison.OrdinalIgnoreCase) ? (ogCid ?? top.Cid)
                : top.Cid;
            slots[i] = new
            {
                pad = i,
                hasCard = top != null,
                cid = top?.Cid,
                ogCid = ogCid ?? top?.Cid,
                tvPlayCid,
                isCustom = hasCustomAudio,
                name = top?.Name ?? "",
                artist = top?.Artist ?? "",
                type = top?.Type.ToString() ?? "",
                power = top?.Power ?? 0,
                image = top?.ImageName ?? "",
                bpm = top != null ? Math.Round(top.Tempo) : 0,
                key = top != null ? top.Key.ToString() : "",
                mode = top != null ? top.Mode.ToString() : "",
                genres = top != null ? FormatGenres(top.Genres) : "",
                year = top?.Year ?? "",
                illustrator = top?.Illustrator ?? "",
                pack = PackNameFor(top),
                order = _padOrder[i],
                muted = isMuted,
                vol = Math.Round(vol, 3),
                isDualWild,
                partLabels,
                partVols = new[] { Math.Round(pv0, 3), Math.Round(pv1, 3) },
            };
        }
        var recent = _lastPlayedCard ?? newestOnBoard;
        object? lastCard = recent == null ? null : new
        {
            cid = recent.Cid,
            name = recent.Name,
            artist = recent.Artist,
            type = recent.Type.ToString(),
            power = recent.Power,
            image = recent.ImageName,
            bpm = Math.Round(recent.Tempo),
            key = recent.Key.ToString(),
            mode = recent.Mode.ToString(),
            genres = FormatGenres(recent.Genres),
            year = recent.Year ?? "",
            illustrator = recent.Illustrator ?? "",
            pack = PackNameFor(recent),
        };
        return new
        {
            hostName = HostDeviceLabel,
            tvCompanionConnected = TvCompanionConnected,
            tvCompanionReady = _tvCompanionReady,
            tvAudioOutput = TvAudioActive,
            mode = m.Id,
            modeTitle = m.Title,
            paused = _table.Paused,
            board = new
            {
                state = _boardStatus.State,
                battery = _boardStatus.Battery,
                low = _boardStatus.BatteryLow,
                critical = _boardStatus.BatteryCritical,
            },
            mix = new
            {
                tempo = Math.Round(_mix?.IsTransitioning == true ? _mix.PlayBpm : master.Tempo),
                beat = _mix != null && !_mix.IsEmpty ? Math.Round(_mix.BeatPosition, 4) : -1.0,
                minTempo = Math.Round(_director?.MinTempo ?? 70),
                maxTempo = Math.Round(_director?.MaxTempo ?? 155),
                key = master.Key is int mk ? MixDirector.KeyName(mk) : null,
                minor = master.Minor,
                muted = _musicVol < 0.02,
                activeFx = _activeFxName,
            },
            settings = new
            {
                music = Math.Round(_musicVol, 2),
                effects = Math.Round(_fxVol, 2),
                crowd = Math.Round(_crowdVol, 2),
                vocalBoostDb = Math.Round(_vocalBoostDb, 1),
                bassBoostDb = Math.Round(_bassBoostDb, 1),
                classicDropMixMode = _classicDropMixMode,
                uiStyle = _uiStyle,
            },
            badges = _badges.Recent(),
            lastCard,
            slots,
            vu = _vu?.Now(),
            game = (m.Id == "freestyle" || m.Id == "doubleboard" || m.Id == "mixplay") ? null : m.View(null),
        };
    }

    private async Task HandleWearActionAsync(HttpListenerContext ctx, WearActionRequest? req)
    {
        var act = (req?.Action ?? "").ToLowerInvariant();
        string msg = "OK";
        switch (act)
        {
            case "dropmix":
                if (_table.Mode.Id is "freestyle" or "doubleboard" && _director != null) _director.RandomTransition();
                else _table.Button(null);
                msg = "DROPMIX!";
                break;
            case "bpm":
                if (_director != null)
                {
                    double next = req?.Value is double v ? v : _director.Master.Tempo + (req?.Delta ?? 0);
                    _director.SetTempo(next);
                    msg = $"{Math.Round(_director.Master.Tempo)} BPM";
                }
                break;
            case "key":
                if (_director != null)
                {
                    _director.StepKey((int)(req?.Delta ?? 1));
                    var (t, k, mn) = _director.Master;
                    msg = k is int ki ? $"{MixDirector.KeyName(ki)} {(mn == true ? "MIN" : "MAJ")}" : "KEY";
                }
                break;
            case "mode":
                if (_director != null)
                {
                    _director.ToggleMode();
                    var (_, k, mn) = _director.Master;
                    msg = k is int ki ? $"{MixDirector.KeyName(ki)} {(mn == true ? "MIN" : "MAJ")}" : (mn == true ? "MINOR" : "MAJOR");
                }
                break;
            case "muteall":
                if (_musicVol >= 0.02)
                {
                    _wearVolBeforeMute = Math.Max(0.25, _musicVol);
                    _musicVol = 0;
                    msg = "MUTED";
                }
                else
                {
                    _musicVol = _wearVolBeforeMute;
                    msg = "UNMUTED";
                }
                ApplySettings();
                SaveSettings();
                break;
            case "muteslot":
                if (_director != null && req?.Slot is int ms and >= 0 and < 5)
                {
                    if (req.Part is int mp and >= 0 and <= 1)
                    {
                        bool wasMuted = _director.PartVolume(ms, mp) < 0.04;
                        _director.SetSlotPartVolume(ms, mp, wasMuted ? 0.683 : 0.0);
                        msg = wasMuted ? "STEM ON" : "STEM MUTED";
                    }
                    else
                    {
                        bool wasMuted = _director.Volume(ms) < 0.04;
                        _director.SetSlotVolume(ms, wasMuted ? 0.683 : 0.0);
                        msg = wasMuted ? $"SLOT {ms + 1} ON" : $"SLOT {ms + 1} MUTED";
                    }
                }
                break;
            case "slotvol":
                if (_director != null && req?.Slot is int vs and >= 0 and < 5)
                {
                    double lvl = Math.Clamp(req.Value ?? 0.683, 0.0, 1.0);
                    if (req.Part is int vp and >= 0 and <= 1)
                        _director.SetSlotPartVolume(vs, vp, lvl);
                    else
                        _director.SetSlotVolume(vs, lvl);
                    msg = "VOL";
                }
                break;
            case "soloslot":
                if (_director != null && req?.Slot is int ss and >= 0 and < 5)
                {
                    bool alreadySolo = true;
                    for (int i = 0; i < 5; i++)
                    {
                        if (i == ss) continue;
                        if (_table.Top(i) == null) continue;
                        bool dual = _table.Top(i)?.Type == CardType.Wild && (i == 0 || i == 2 || i == 4);
                        bool audible = dual
                            ? (_director.PartVolume(i, 0) >= 0.04 || _director.PartVolume(i, 1) >= 0.04)
                            : _director.Volume(i) >= 0.04;
                        if (audible) { alreadySolo = false; break; }
                    }
                    for (int i = 0; i < 5; i++)
                    {
                        double target = alreadySolo || i == ss ? 0.683 : 0.0;
                        bool dual = _table.Top(i)?.Type == CardType.Wild && (i == 0 || i == 2 || i == 4);
                        if (dual)
                        {
                            _director.SetSlotPartVolume(i, 0, target);
                            _director.SetSlotPartVolume(i, 1, target);
                        }
                        else
                        {
                            _director.SetSlotVolume(i, target);
                        }
                    }
                    msg = alreadySolo ? "ALL SLOTS ON" : $"SOLO SLOT {ss + 1}";
                }
                break;
            case "unmuteall":
                if (_director != null)
                {
                    for (int i = 0; i < 5; i++)
                    {
                        _director.SetSlotPartVolume(i, 0, 0.683);
                        _director.SetSlotPartVolume(i, 1, 0.683);
                        _director.SetSlotVolume(i, 0.683);
                    }
                    msg = "ALL 0 dB";
                }
                break;
            case "fx":
                ApplyLiveFxPad(req?.Fx);
                msg = string.IsNullOrEmpty(_activeFxName) ? "FX OFF" : _activeFxName.ToUpperInvariant();
                break;
            case "savemix":
                await HandleSaveMixAsync(ctx);
                return;
            case "surprise":
            {
                var rng = Random.Shared;
                var slotTypes = new[]
                {
                    new[] { CardType.Lead, CardType.Wild },
                    new[] { CardType.Loop, CardType.Wild },
                    new[] { CardType.Loop, CardType.Beat, CardType.Wild },
                    new[] { CardType.Beat, CardType.Wild },
                    new[] { CardType.Bass, CardType.Wild },
                };
                var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                for (int pad = 0; pad < 5; pad++)
                {
                    var pool = _table.AllCards.Where(c => slotTypes[pad].Contains(c.Type) && !used.Contains(c.Cid)).ToList();
                    if (pool.Count == 0) continue;
                    var pick = pool[rng.Next(pool.Count)];
                    used.Add(pick.Cid);
                    _table.BoardCard(pad, pick, true);
                }
                msg = "SURPRISE MIX!";
                break;
            }
            case "clearall":
                for (int pad = 0; pad < 5; pad++)
                {
                    int guard = 0;
                    while (_table.Top(pad) is Card top && guard++ < 32)
                        _table.BoardCard(pad, top, false);
                }
                _lastPlayedCard = null;
                msg = "BOARD CLEARED";
                break;
            case "pause":
                _table.Paused = !_table.Paused;
                ApplySettings();
                msg = _table.Paused ? "PAUSED" : "PLAYING";
                break;
            default:
                await WriteJsonAsync(ctx, new { error = "Unknown wear action." }, 400);
                return;
        }
        _table.Touch();
        await WriteJsonAsync(ctx, new { ok = true, message = msg, status = BuildWearStatus() });
    }

    // ---- In-App Updater (Local PC Wi-Fi APK + GitHub Releases) ----
    private readonly object _updLock = new();
    private string _updState = "idle"; // idle | downloading | installing | need_permission | prompt_open | error
    private int _updProgress;
    private double _updDownloadedMb;
    private double _updTotalMb;
    private string _updMessage = "";
    private string _updError = "";
    private bool _updRunning;
    private UpdateInstallReceiver? _updReceiver;
    private const string UpdateInstallAction = "com.DogeManTen.OpenMixAndroid.UPDATE_INSTALL_RESULT";

    private sealed class UpdateInstallReceiver : BroadcastReceiver
    {
        private readonly AndroidLocalServer _owner;
        public UpdateInstallReceiver(AndroidLocalServer owner) => _owner = owner;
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
                        _owner.SetUpdateState("prompt_open", 100, "Tap UPDATE on the Android prompt to finish installing!");
                        return;
                    }
                }
                catch (Exception ex)
                {
                    _owner.SetUpdateState("error", 0, "", "Could not open Android installer prompt: " + ex.Message);
                    return;
                }
            }
            if (status == (int)PackageInstallStatus.Success)
                _owner.SetUpdateState("idle", 100, "Update installed!");
            else
                _owner.SetUpdateState("error", 0, "", string.IsNullOrWhiteSpace(msg) ? $"Install failed (status {status})" : msg);
        }
    }

    private const int UpdateProgressNotifId = 4404;
    private int _lastNotifPct = -1;

    private void PostUpdateProgressNotification(string state, int progress, string message, string error = "")
    {
        try
        {
            if (OperatingSystem.IsAndroidVersionAtLeast(33) &&
                _context.CheckSelfPermission(global::Android.Manifest.Permission.PostNotifications) != Permission.Granted)
                return;
            var nm = (NotificationManager?)_context.GetSystemService(Context.NotificationService);
            if (nm == null) return;
            if (state == "idle") { nm.Cancel(UpdateProgressNotifId); _lastNotifPct = -1; return; }
            if (OperatingSystem.IsAndroidVersionAtLeast(26) && nm.GetNotificationChannel(UpdateNotifChannelId) == null)
            {
                var ch = new NotificationChannel(UpdateNotifChannelId, "OpenMix Updates", NotificationImportance.Low)
                {
                    Description = "Shows background progress when downloading OpenMix updates",
                };
                nm.CreateNotificationChannel(ch);
            }
            var launch = new Intent(_context, typeof(MainActivity));
            launch.SetFlags(ActivityFlags.SingleTop | ActivityFlags.ClearTop | ActivityFlags.NewTask);
            launch.PutExtra("open_updates", true);
            var piFlags = PendingIntentFlags.UpdateCurrent | (OperatingSystem.IsAndroidVersionAtLeast(23) ? PendingIntentFlags.Immutable : 0);
            var pi = PendingIntent.GetActivity(_context, 4404, launch, piFlags);

            var nb = OperatingSystem.IsAndroidVersionAtLeast(26)
                ? new Notification.Builder(_context, UpdateNotifChannelId)
                : new Notification.Builder(_context);

            bool ongoing = state is "downloading" or "installing";
            string title = state switch
            {
                "downloading" => $"Updating OpenMix ({progress}%)",
                "installing" => "Preparing OpenMix update…",
                "prompt_open" => "OpenMix update ready to install",
                "error" => "OpenMix update failed",
                "need_permission" => "Install permission needed",
                _ => "OpenMix update",
            };
            string body = !string.IsNullOrWhiteSpace(error) ? error : message;
            nb.SetSmallIcon(Resource.Mipmap.openmix_icon)
              .SetContentTitle(title)
              .SetContentText(body)
              .SetOnlyAlertOnce(true)
              .SetOngoing(ongoing)
              .SetAutoCancel(!ongoing)
              .SetContentIntent(pi);
            if (ongoing) nb.SetProgress(100, Math.Clamp(progress, 0, 100), state == "installing");
            else nb.SetProgress(0, 0, false);

            nm.Notify(UpdateProgressNotifId, nb.Build());
        }
        catch { }
    }

    private void SetUpdateState(string state, int progress, string message, string error = "")
    {
        lock (_updLock)
        {
            _updState = state;
            _updProgress = Math.Clamp(progress, 0, 100);
            _updMessage = message;
            _updError = error;
            if (state is "idle" or "error" or "need_permission" or "prompt_open")
                _updRunning = false;
        }
        _lastNotifPct = state == "downloading" ? Math.Clamp(progress, 0, 100) : -1;
        PostUpdateProgressNotification(state, progress, message, error);
    }

    private bool CanInstallPackages()
    {
        try
        {
            if (OperatingSystem.IsAndroidVersionAtLeast(26))
                return _context.PackageManager?.CanRequestPackageInstalls() == true;
            return true;
        }
        catch { return true; }
    }

    private object GetUpdateStatusPayload()
    {
        lock (_updLock)
        {
            return new
            {
                state = _updState,
                progress = _updProgress,
                downloadedMb = Math.Round(_updDownloadedMb, 1),
                totalMb = Math.Round(_updTotalMb, 1),
                message = _updMessage,
                error = _updError,
                canInstallPackages = CanInstallPackages(),
            };
        }
    }

    private (string VersionName, long VersionCode, DateTime LastUpdateUtc) GetInstalledAppInfo()
    {
        try
        {
            var pi = _context.PackageManager?.GetPackageInfo(_context.PackageName!, 0);
            if (pi != null)
            {
                long code = OperatingSystem.IsAndroidVersionAtLeast(28) ? pi.LongVersionCode : pi.VersionCode;
                var updated = DateTimeOffset.FromUnixTimeMilliseconds(pi.LastUpdateTime).UtcDateTime;
                return (pi.VersionName ?? "1.1", code, updated);
            }
        }
        catch { }
        return ("1.1", 2, DateTime.UtcNow);
    }

    private const string UpdateNotifChannelId = "openmix_updates";
    private const int UpdateNotifId = 4403;

    private void PostUpdateAvailableNotification(string buildId, string title, string body)
    {
        try
        {
            if (OperatingSystem.IsAndroidVersionAtLeast(33) &&
                _context.CheckSelfPermission(global::Android.Manifest.Permission.PostNotifications) != Permission.Granted)
                return;

            var nm = (NotificationManager?)_context.GetSystemService(Context.NotificationService);
            if (nm == null) return;

            if (OperatingSystem.IsAndroidVersionAtLeast(26) && nm.GetNotificationChannel(UpdateNotifChannelId) == null)
            {
                var ch = new NotificationChannel(UpdateNotifChannelId, "OpenMix Updates", NotificationImportance.Default)
                {
                    Description = "Notifies when a new OpenMix update is ready on your PC or GitHub",
                    LockscreenVisibility = NotificationVisibility.Public,
                };
                nm.CreateNotificationChannel(ch);
            }

            var launch = new Intent(_context, typeof(MainActivity));
            launch.SetFlags(ActivityFlags.SingleTop | ActivityFlags.ClearTop | ActivityFlags.NewTask);
            launch.PutExtra("open_updates", true);
            var piFlags = PendingIntentFlags.UpdateCurrent | (OperatingSystem.IsAndroidVersionAtLeast(23) ? PendingIntentFlags.Immutable : 0);
            var pi = PendingIntent.GetActivity(_context, 4403, launch, piFlags);

            var nb = OperatingSystem.IsAndroidVersionAtLeast(26)
                ? new Notification.Builder(_context, UpdateNotifChannelId)
                : new Notification.Builder(_context);

            nb.SetSmallIcon(Resource.Mipmap.openmix_icon)
              .SetContentTitle(title)
              .SetContentText(body)
              .SetStyle(new Notification.BigTextStyle().BigText(body))
              .SetAutoCancel(true)
              .SetContentIntent(pi)
              .SetVisibility(NotificationVisibility.Public)
              .SetCategory(Notification.CategoryRecommendation);

            nm.Notify(UpdateNotifId, nb.Build());
            try
            {
                string marker = IOPath.Combine(_root, "data", "notified_build_id.txt");
                Directory.CreateDirectory(IOPath.GetDirectoryName(marker)!);
                File.WriteAllText(marker, buildId);
            }
            catch { }
        }
        catch (Exception ex) { Log.Warn(Tag, $"Update notification error: {ex.Message}"); }
    }

    private async Task UpdateNotifyLoopAsync(CancellationToken ct)
    {
        try { await Task.Delay(8000, ct); } catch { return; }
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var (curVer, _, curUpdatedUtc) = GetInstalledAppInfo();
                string buildMarkerPath = IOPath.Combine(_root, "data", "apk_build_id.txt");
                string notifMarkerPath = IOPath.Combine(_root, "data", "notified_build_id.txt");
                string savedBuildId = "";
                string lastNotifiedId = "";
                try { if (File.Exists(buildMarkerPath)) savedBuildId = File.ReadAllText(buildMarkerPath).Trim(); } catch { }
                try { if (File.Exists(notifMarkerPath)) lastNotifiedId = File.ReadAllText(notifMarkerPath).Trim(); } catch { }

                string? pcUrl = (PcConnected && !string.IsNullOrWhiteSpace(_pcPeerUrl) && !_pcPeerUrl.TrimEnd('/').EndsWith(":5050", StringComparison.Ordinal))
                    ? _pcPeerUrl : null;
                if (string.IsNullOrWhiteSpace(pcUrl))
                {
                    var myIps = new HashSet<string>(LanAddresses(), StringComparer.OrdinalIgnoreCase) { "127.0.0.1", "localhost" };
                    try
                    {
                        using var udp = new UdpClient { EnableBroadcast = true };
                        var probe = Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");
                        foreach (var ep in BroadcastEndpoints(DiscoveryPort))
                            try { await udp.SendAsync(probe, probe.Length, ep); } catch { }
                        var deadline = DateTime.UtcNow.AddMilliseconds(900);
                        while (DateTime.UtcNow < deadline && string.IsNullOrWhiteSpace(pcUrl))
                        {
                            using var sub = CancellationTokenSource.CreateLinkedTokenSource(ct);
                            sub.CancelAfter(Math.Max(80, (int)(deadline - DateTime.UtcNow).TotalMilliseconds));
                            try
                            {
                                var res = await udp.ReceiveAsync(sub.Token);
                                var doc = JsonDocument.Parse(res.Buffer).RootElement;
                                string ip = doc.TryGetProperty("ip", out var ipEl) ? (ipEl.GetString() ?? res.RemoteEndPoint.Address.ToString()) : res.RemoteEndPoint.Address.ToString();
                                int port = doc.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : 5080;
                                bool isDesk = (doc.TryGetProperty("isDesktop", out var dkEl) && dkEl.ValueKind == JsonValueKind.True) || port == 5080;
                                if (!isDesk || myIps.Contains(ip) || myIps.Contains(res.RemoteEndPoint.Address.ToString())) continue;
                                pcUrl = $"http://{res.RemoteEndPoint.Address}:{port}";
                            }
                            catch { break; }
                        }
                    }
                    catch { }
                }

                bool notified = false;
                if (!string.IsNullOrWhiteSpace(pcUrl))
                {
                    try
                    {
                        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(4) };
                        var json = await http.GetStringAsync(pcUrl.TrimEnd('/') + "/api/update/info", ct);
                        using var doc = JsonDocument.Parse(json);
                        var r = doc.RootElement;
                        bool avail = r.TryGetProperty("apkAvailable", out var av) && av.GetBoolean();
                        if (avail)
                        {
                            string bid = r.TryGetProperty("apkBuildId", out var bEl) ? (bEl.GetString() ?? "") : "";
                            double sz = r.TryGetProperty("apkSizeMb", out var szEl) ? szEl.GetDouble() : 0;
                            DateTime? updUtc = null;
                            if (r.TryGetProperty("apkUpdatedUtc", out var dt) && dt.ValueKind == JsonValueKind.String && dt.TryGetDateTime(out var dtv))
                                updUtc = DateTime.SpecifyKind(dtv, DateTimeKind.Utc);
                            bool newer = !string.IsNullOrEmpty(bid)
                                && !string.Equals(savedBuildId, bid, StringComparison.Ordinal)
                                && (updUtc == null || updUtc.Value > curUpdatedUtc.AddSeconds(45));
                            if (newer && !string.Equals(lastNotifiedId, bid, StringComparison.Ordinal))
                            {
                                PostUpdateAvailableNotification(
                                    bid,
                                    "OpenMix Update Available",
                                    $"New OpenMix build ready from your PC ({sz:0.#} MB) — tap to install over Wi-Fi!");
                                notified = true;
                            }
                        }
                    }
                    catch { }
                }

                if (!notified)
                {
                    try
                    {
                        using var gh = new HttpClient { Timeout = TimeSpan.FromSeconds(4) };
                        gh.DefaultRequestHeaders.UserAgent.ParseAdd("OpenMix-Updater/1.1");
                        var relResp = await gh.GetAsync("https://api.github.com/repos/DogeManTen10/OpenMix-Android/releases/latest", ct);
                        if (relResp.IsSuccessStatusCode)
                        {
                            using var doc = JsonDocument.Parse(await relResp.Content.ReadAsStringAsync(ct));
                            var r = doc.RootElement;
                            string? tag = r.TryGetProperty("tag_name", out var t) ? t.GetString() : null;
                            if (!string.IsNullOrWhiteSpace(tag)
                                && !string.Equals(tag.TrimStart('v', 'V'), curVer, StringComparison.OrdinalIgnoreCase)
                                && !string.Equals(lastNotifiedId, tag, StringComparison.Ordinal))
                            {
                                PostUpdateAvailableNotification(
                                    tag,
                                    "OpenMix Update Available",
                                    $"OpenMix {tag} is available — tap to check for updates!");
                            }
                        }
                    }
                    catch { }
                }
            }
            catch (System.OperationCanceledException) { break; }
            catch { }

            try { await Task.Delay(TimeSpan.FromMinutes(20), ct); } catch { break; }
        }
    }

    private async Task HandleUpdateCheckAsync(HttpListenerContext ctx, CancellationToken ct)
    {
        var (curVer, curCode, curUpdatedUtc) = GetInstalledAppInfo();
        string buildMarkerPath = IOPath.Combine(_root, "data", "apk_build_id.txt");
        string savedBuildId = "";
        try { if (File.Exists(buildMarkerPath)) savedBuildId = File.ReadAllText(buildMarkerPath).Trim(); } catch { }

        // 1) Check OpenMix PC on local Wi-Fi (instant LAN APK updates!)
        // Never reuse a cached peer URL that points to another phone (:5050) — only a desktop PC!
        string? pcUrl = (PcConnected && !string.IsNullOrWhiteSpace(_pcPeerUrl) && !_pcPeerUrl.TrimEnd('/').EndsWith(":5050", StringComparison.Ordinal))
            ? _pcPeerUrl
            : null;
        string pcName = _pcPeerName;
        if (string.IsNullOrWhiteSpace(pcUrl))
        {
            var myIps = new HashSet<string>(LanAddresses(), StringComparer.OrdinalIgnoreCase) { "127.0.0.1", "localhost" };
            try
            {
                using var udp = new UdpClient { EnableBroadcast = true };
                var probe = Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");
                foreach (var ep in BroadcastEndpoints(DiscoveryPort))
                    try { await udp.SendAsync(probe, probe.Length, ep); } catch { }
                var deadline = DateTime.UtcNow.AddMilliseconds(1000);
                while (DateTime.UtcNow < deadline && string.IsNullOrWhiteSpace(pcUrl))
                {
                    using var sub = CancellationTokenSource.CreateLinkedTokenSource(ct);
                    sub.CancelAfter(Math.Max(80, (int)(deadline - DateTime.UtcNow).TotalMilliseconds));
                    try
                    {
                        var res = await udp.ReceiveAsync(sub.Token);
                        var doc = JsonDocument.Parse(res.Buffer).RootElement;
                        string ip = doc.TryGetProperty("ip", out var ipEl) ? (ipEl.GetString() ?? res.RemoteEndPoint.Address.ToString()) : res.RemoteEndPoint.Address.ToString();
                        int port = doc.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : 5080;
                        string hName = doc.TryGetProperty("hostName", out var hnEl) ? (hnEl.GetString() ?? "Windows PC") : "Windows PC";
                        bool isDesk = (doc.TryGetProperty("isDesktop", out var dkEl) && dkEl.ValueKind == JsonValueKind.True) || port == 5080;
                        if (!isDesk || myIps.Contains(ip) || myIps.Contains(res.RemoteEndPoint.Address.ToString())) continue;
                        pcUrl = $"http://{res.RemoteEndPoint.Address}:{port}";
                        pcName = hName;
                        _pcPeerUrl = pcUrl;
                        _pcPeerName = hName;
                        _pcLastSeenUtc = DateTime.UtcNow;
                    }
                    catch { break; }
                }
            }
            catch { }
        }

        bool pcApkAvailable = false, pcNewer = false;
        double pcApkSizeMb = 0;
        string pcBuildId = "", pcDownloadUrl = "", pcApkVersion = "";
        DateTime? pcApkUpdatedUtc = null;
        if (!string.IsNullOrWhiteSpace(pcUrl))
        {
            try
            {
                using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(4) };
                var json = await http.GetStringAsync(pcUrl + "/api/update/info", ct);
                using var doc = JsonDocument.Parse(json);
                var r = doc.RootElement;
                pcApkAvailable = r.TryGetProperty("apkAvailable", out var av) && av.GetBoolean();
                if (pcApkAvailable)
                {
                    pcBuildId = r.TryGetProperty("apkBuildId", out var bid) ? (bid.GetString() ?? "") : "";
                    pcApkVersion = r.TryGetProperty("apkVersion", out var pv) ? (pv.GetString() ?? "") : "";
                    pcApkSizeMb = r.TryGetProperty("apkSizeMb", out var sz) ? sz.GetDouble() : 0;
                    if (r.TryGetProperty("apkUpdatedUtc", out var dt) && dt.ValueKind == JsonValueKind.String && dt.TryGetDateTime(out var dtv))
                        pcApkUpdatedUtc = DateTime.SpecifyKind(dtv, DateTimeKind.Utc);
                    pcDownloadUrl = pcUrl.TrimEnd('/') + "/api/update/apk";
                    pcNewer = (!string.IsNullOrEmpty(pcBuildId) && !string.Equals(savedBuildId, pcBuildId, StringComparison.Ordinal))
                        && (pcApkUpdatedUtc == null || pcApkUpdatedUtc.Value > curUpdatedUtc.AddSeconds(45));
                }
            }
            catch { }
        }

        // 2) Check GitHub Releases + latest commit
        string? ghTag = null, ghReleaseUrl = "https://github.com/DogeManTen10/OpenMix-Android/releases", ghApkUrl = null, ghNotes = null, ghCommitSha = null, ghCommitMsg = null;
        try
        {
            using var gh = new HttpClient { Timeout = TimeSpan.FromSeconds(4) };
            gh.DefaultRequestHeaders.UserAgent.ParseAdd("OpenMix-Updater/1.1");
            try
            {
                var relResp = await gh.GetAsync("https://api.github.com/repos/DogeManTen10/OpenMix-Android/releases/latest", ct);
                if (relResp.IsSuccessStatusCode)
                {
                    using var doc = JsonDocument.Parse(await relResp.Content.ReadAsStringAsync(ct));
                    var r = doc.RootElement;
                    ghTag = r.TryGetProperty("tag_name", out var t) ? t.GetString() : null;
                    ghReleaseUrl = r.TryGetProperty("html_url", out var u) ? (u.GetString() ?? ghReleaseUrl) : ghReleaseUrl;
                    ghNotes = r.TryGetProperty("body", out var b) ? b.GetString() : null;
                    if (r.TryGetProperty("assets", out var assets) && assets.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var a in assets.EnumerateArray())
                        {
                            var name = a.TryGetProperty("name", out var nm) ? (nm.GetString() ?? "") : "";
                            if (name.EndsWith(".apk", StringComparison.OrdinalIgnoreCase) && a.TryGetProperty("browser_download_url", out var dl))
                            {
                                ghApkUrl = dl.GetString();
                                break;
                            }
                        }
                    }
                }
            }
            catch { }
            try
            {
                var cmResp = await gh.GetAsync("https://api.github.com/repos/DogeManTen10/OpenMix-Android/commits/main", ct);
                if (cmResp.IsSuccessStatusCode)
                {
                    using var doc = JsonDocument.Parse(await cmResp.Content.ReadAsStringAsync(ct));
                    var r = doc.RootElement;
                    if (r.TryGetProperty("sha", out var s) && s.GetString() is string sha && sha.Length >= 7) ghCommitSha = sha[..7];
                    if (r.TryGetProperty("commit", out var cm) && cm.TryGetProperty("message", out var m))
                        ghCommitMsg = (m.GetString() ?? "").Split('\n')[0];
                }
            }
            catch { }
        }
        catch { }

        bool ghNewer = !string.IsNullOrWhiteSpace(ghTag) && !string.Equals(ghTag.TrimStart('v', 'V'), curVer, StringComparison.OrdinalIgnoreCase);
        string bestSource = pcApkAvailable && (pcNewer || string.IsNullOrWhiteSpace(ghApkUrl)) ? "pc" : (!string.IsNullOrWhiteSpace(ghApkUrl) ? "github" : "");
        string bestDownloadUrl = bestSource == "pc" ? pcDownloadUrl : (ghApkUrl ?? "");
        string bestBuildId = bestSource == "pc" ? pcBuildId : (ghTag ?? "");

        await WriteJsonAsync(ctx, new
        {
            isDesktop = false,
            currentVersion = curVer,
            currentVersionCode = curCode,
            currentUpdatedUtc = curUpdatedUtc,
            pcConnected = !string.IsNullOrWhiteSpace(pcUrl),
            pcName,
            pcUrl,
            pcApkAvailable,
            pcNewer,
            pcApkVersion,
            pcApkSizeMb,
            pcApkUpdatedUtc,
            pcBuildId,
            pcDownloadUrl,
            githubLatestTag = ghTag,
            githubReleaseUrl = ghReleaseUrl,
            githubApkUrl = ghApkUrl,
            githubNotes = ghNotes,
            githubCommitSha = ghCommitSha,
            githubCommitMsg = ghCommitMsg,
            canInstallPackages = CanInstallPackages(),
            updateAvailable = pcNewer || ghNewer,
            bestSource,
            bestDownloadUrl,
            bestBuildId,
        });
    }

    private async Task HandleUpdateInstallAsync(HttpListenerContext ctx, UpdateInstallRequest? req, CancellationToken ct)
    {
        string url = req?.DownloadUrl?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(url) && !string.IsNullOrWhiteSpace(_pcPeerUrl))
            url = _pcPeerUrl.TrimEnd('/') + "/api/update/apk";
        if (string.IsNullOrWhiteSpace(url))
        {
            await WriteJsonAsync(ctx, new { error = "No update download URL available. Open OpenMix on your PC on the same Wi-Fi first." }, 400);
            return;
        }

        if (OperatingSystem.IsAndroidVersionAtLeast(26) && !CanInstallPackages())
        {
            try
            {
                var permIntent = new Intent(global::Android.Provider.Settings.ActionManageUnknownAppSources,
                    global::Android.Net.Uri.Parse("package:" + _context.PackageName));
                permIntent.AddFlags(ActivityFlags.NewTask);
                _context.StartActivity(permIntent);
            }
            catch { }
            SetUpdateState("need_permission", 0, "Enable 'Allow from this source' for OpenMix, then return and tap Install Update again.");
            await WriteJsonAsync(ctx, new { ok = false, needPermission = true, message = "Enable 'Allow from this source' for OpenMix, then tap Install Update again." });
            return;
        }

        lock (_updLock)
        {
            if (_updRunning)
            {
                _ = WriteJsonAsync(ctx, new { ok = true, alreadyRunning = true, status = GetUpdateStatusPayload() });
                return;
            }
            _updRunning = true;
            _updState = "downloading";
            _updProgress = 0;
            _updDownloadedMb = 0;
            _updTotalMb = 0;
            _updMessage = "Connecting to update server…";
            _updError = "";
        }

        string buildId = req?.BuildId?.Trim() ?? "";
        _ = Task.Run(() => DownloadAndInstallApkAsync(url, buildId, CancellationToken.None));
        await WriteJsonAsync(ctx, new { ok = true, started = true });
    }

    private async Task DownloadAndInstallApkAsync(string url, string buildId, CancellationToken ct)
    {
        string apkPath = IOPath.Combine(_context.CacheDir!.AbsolutePath, "openmix_update.apk");
        PowerManager.WakeLock? wl = null;
        try
        {
            try
            {
                var pm = (PowerManager?)_context.GetSystemService(Context.PowerService);
                wl = pm?.NewWakeLock(WakeLockFlags.Partial, "OpenMix::ApkUpdateWakeLock");
                wl?.SetReferenceCounted(false);
                wl?.Acquire(10 * 60 * 1000L);
            }
            catch { }

            using var http = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
            http.DefaultRequestHeaders.UserAgent.ParseAdd("OpenMix-Updater/1.1");

            long total = 0;
            long got = 0;
            try { if (File.Exists(apkPath)) File.Delete(apkPath); } catch { }

            const int maxAttempts = 8;
            for (int attempt = 1; attempt <= maxAttempts; attempt++)
            {
                try
                {
                    using var reqMsg = new HttpRequestMessage(HttpMethod.Get, url);
                    if (got > 0) reqMsg.Headers.Range = new System.Net.Http.Headers.RangeHeaderValue(got, null);
                    using var resp = await http.SendAsync(reqMsg, HttpCompletionOption.ResponseHeadersRead, ct);
                    if (!resp.IsSuccessStatusCode)
                    {
                        SetUpdateState("error", 0, "", $"Download failed (HTTP {(int)resp.StatusCode})");
                        return;
                    }

                    bool resumed = resp.StatusCode == HttpStatusCode.PartialContent && got > 0;
                    if (!resumed)
                    {
                        got = 0;
                        total = resp.Content.Headers.ContentLength ?? 0;
                    }
                    else if (total <= 0)
                    {
                        total = resp.Content.Headers.ContentRange?.Length ?? (got + (resp.Content.Headers.ContentLength ?? 0));
                    }

                    lock (_updLock)
                    {
                        _updTotalMb = total / (1024.0 * 1024.0);
                        _updMessage = resumed ? $"Resuming download… {got / (1024.0 * 1024.0):F0} / {_updTotalMb:F0} MB" : "Downloading OpenMix update…";
                    }

                    var fmode = resumed ? FileMode.Append : FileMode.Create;
                    await using (var src = await resp.Content.ReadAsStreamAsync(ct))
                    await using (var dst = new FileStream(apkPath, fmode, FileAccess.Write, FileShare.None, 65536, true))
                    {
                        var buf = new byte[65536];
                        int n;
                        while ((n = await src.ReadAsync(buf, 0, buf.Length, ct)) > 0)
                        {
                            await dst.WriteAsync(buf, 0, n, ct);
                            got += n;
                            int notifPct;
                            string notifMsg;
                            lock (_updLock)
                            {
                                _updDownloadedMb = got / (1024.0 * 1024.0);
                                _updProgress = total > 0 ? (int)Math.Clamp((got * 95L) / total, 1, 95) : 50;
                                _updMessage = total > 0
                                    ? $"Downloading… {_updDownloadedMb:F0} / {_updTotalMb:F0} MB"
                                    : $"Downloading… {_updDownloadedMb:F0} MB";
                                notifPct = _updProgress;
                                notifMsg = _updMessage;
                            }
                            if (Math.Abs(notifPct - _lastNotifPct) >= 2)
                            {
                                _lastNotifPct = notifPct;
                                PostUpdateProgressNotification("downloading", notifPct, notifMsg);
                            }
                        }
                    }

                    if (total > 0 && got < total)
                        throw new IOException($"Incomplete stream ({got}/{total} bytes)");
                    break;
                }
                catch (Exception ex) when (attempt < maxAttempts && !ct.IsCancellationRequested)
                {
                    Log.Warn(Tag, $"APK download attempt {attempt} interrupted at {got} bytes ({ex.Message}) — resuming…");
                    lock (_updLock)
                    {
                        _updMessage = $"Connection hiccup — resuming ({attempt}/{maxAttempts})…";
                    }
                    await Task.Delay(Math.Min(3500, attempt * 750), ct);
                }
            }

            if (!string.IsNullOrWhiteSpace(buildId))
            {
                try
                {
                    Directory.CreateDirectory(IOPath.Combine(_root, "data"));
                    File.WriteAllText(IOPath.Combine(_root, "data", "apk_build_id.txt"), buildId);
                }
                catch { }
            }

            SetUpdateState("installing", 97, "Preparing Android installer…");

            // Register BroadcastReceiver once for PackageInstaller confirmation callback
            if (_updReceiver == null)
            {
                _updReceiver = new UpdateInstallReceiver(this);
                var filter = new IntentFilter(UpdateInstallAction);
                if (OperatingSystem.IsAndroidVersionAtLeast(33))
                    _context.RegisterReceiver(_updReceiver, filter, ReceiverFlags.NotExported);
                else
                    _context.RegisterReceiver(_updReceiver, filter);
            }

            var installer = _context.PackageManager!.PackageInstaller;
            var sessionParams = new PackageInstaller.SessionParams(PackageInstallMode.FullInstall);
            var apkLen = new FileInfo(apkPath).Length;
            sessionParams.SetSize(apkLen);
            int sessionId = installer.CreateSession(sessionParams);
            using (var session = installer.OpenSession(sessionId))
            {
                using (var outStream = session.OpenWrite("openmix_update.apk", 0, apkLen))
                using (var inStream = File.OpenRead(apkPath))
                {
                    await inStream.CopyToAsync(outStream, 65536, ct);
                    session.Fsync(outStream);
                }

                var cbIntent = new Intent(UpdateInstallAction);
                cbIntent.SetPackage(_context.PackageName);
                PendingIntentFlags flags = PendingIntentFlags.UpdateCurrent;
                if (OperatingSystem.IsAndroidVersionAtLeast(31))
                    flags |= PendingIntentFlags.Mutable;
                var pending = PendingIntent.GetBroadcast(_context, sessionId, cbIntent, flags)!;
                session.Commit(pending.IntentSender);
            }
            SetUpdateState("prompt_open", 100, "Opening Android Update prompt…");
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"In-app update failed: {ex}");
            SetUpdateState("error", 0, "", "Update failed: " + ex.Message);
        }
        finally
        {
            try { if (wl != null && wl.IsHeld) wl.Release(); wl?.Dispose(); } catch { }
        }
    }

    public void Dispose()
    {
        _cts?.Cancel();
        try { _autoDj.Dispose(); } catch { }
        try { AutoDjMediaService.StopService(_context); } catch { }
        try { OpenMixAppWidgetProvider.Attach(null!); OpenMixAppWidgetProvider.RefreshAll(_context); } catch { }
        try { if (_updReceiver != null) { _context.UnregisterReceiver(_updReceiver); _updReceiver = null; } } catch { }
        try { if (_multicastLock?.IsHeld == true) _multicastLock.Release(); } catch { }
        try { _discordSdk.Dispose(); } catch { }
        try { _recorder.Stop(); } catch { }
        try { _udpDiscovery?.Close(); _udpDiscovery?.Dispose(); } catch { }
        try { _server?.Stop(); } catch { }
        try { _server?.Close(); } catch { }
    }

    private sealed record JoinRequest(string? Name, string? Token);
    private sealed record KickRequest(string? Name);
    private sealed record PlayRequest(string? Token, string? Cid, int Pad);
    private sealed record TokenRequest(string? Token);
    private sealed record PadRequest(string? Token, int Pad);
    private sealed record TeamRequest(string? Token, string? Team);
    private sealed record ModeActionRequest(string? Token, string? Action, string? Arg);
    private sealed record ModeRequest(string? Mode, Dictionary<string, string>? Options);
    private sealed record HostRequest(string? Action, Dictionary<string, string>? Args);
    private sealed record DecksRequest(string[]? Active, string[]? Toggle, string? Preset);
    private (string Details, string State, Card? RecentCard) BuildMobileDiscordPresence()
    {
        var m = _table.Mode;
        var master = _director?.Master ?? (Tempo: _mix?.PlayBpm ?? 120.0, Key: (int?)null, Minor: (bool?)null);
        string[] keyNames = { "C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B" };
        string keyStr = master.Key is int ki and >= 0 and < 12 ? $"{keyNames[ki]} {(master.Minor == true ? "Minor" : "Major")}" : "";
        var ordered = Enumerable.Range(0, 5)
            .Select(i => (Card: _table.Top(i), Seq: _padOrder[i]))
            .Where(x => x.Card != null)
            .OrderByDescending(x => x.Seq)
            .ToList();
        var activeCards = ordered.Select(x => x.Card!).ToList();
        var recentCard = activeCards.FirstOrDefault() ?? _lastPlayedCard;
        string modeLabel;
        if (_autoDj.Enabled)
        {
            string gTag = _autoDj.Genre == "all" ? "" : $" · {_autoDj.Genre.ToUpperInvariant()}";
            modeLabel = _table.Paused ? "Auto-DJ (Paused)" : $"Auto-DJ{gTag}";
        }
        else
        {
            modeLabel = m.Id switch { "freestyle" => "Freestyle", "clash" => "Clash", "party" => "Party", "lanes" => "Puzzle", "overdrive" => "Overdrive", "showdown" => "Showdown", "mixgrid" => "MixGrid", _ => "OpenMix" };
        }
        string details = activeCards.Count > 0
            ? $"{modeLabel} · {Math.Round(master.Tempo)} BPM{(keyStr.Length > 0 ? " · " + keyStr : "")}"
            : $"{modeLabel} · OpenMix";
        string stateTxt = activeCards.Count switch
        {
            0 => "Ready on OpenMix",
            1 => $"{activeCards[0].Artist} — {activeCards[0].Name}",
            2 => $"{activeCards[0].Name} × {activeCards[1].Name}",
            _ => $"{activeCards[0].Name} × {activeCards[1].Name} (+{activeCards.Count - 2} stems)",
        };
        return (details, stateTxt, recentCard);
    }

    private Task<string> ResolvePublicCardArtUrlAsync(Card? card, CancellationToken ct) =>
        OpenMix.Host.DiscordArtResolver.ResolveAsync(card, _artLookupHttp, DiscordSocialAndroidRpc.OpenMixIconUrl, ct);

    private async Task PushMobileDiscordPresenceAsync(CancellationToken ct)
    {
        var (det, stxt, recent) = BuildMobileDiscordPresence();
        string artUrl = await ResolvePublicCardArtUrlAsync(recent, ct);
        string artTxt = recent != null ? $"{recent.Artist} — {recent.Name}" : "OpenMix";
        _discordSdk.UpdatePresence(det, stxt, artUrl, artTxt);
    }

    private async Task DiscordSocialLoopAsync(CancellationToken ct)
    {
        try { _discordSdk.Configure(_discordRpc, _discordClientId, _discordRedirectUri); } catch { }
        while (!ct.IsCancellationRequested)
        {
            try
            {
                if (_discordRpc) await PushMobileDiscordPresenceAsync(ct);
                await Task.Delay(3500, ct);
            }
            catch (System.OperationCanceledException) { break; }
            catch { try { await Task.Delay(4000, ct); } catch { break; } }
        }
    }

    private sealed record SettingsRequest(double? Music, double? Effects, double? Crowd, bool? Reminders, string? Language, bool? DigitalCards, string? BgColor, bool? BgUseM3, double? CardBoxScale, int? CardBoxHeight, string? AppIcon, bool? Haptics, bool? KeepAwake, bool? BatteryNotif, double? VocalBoostDb, double? BassBoostDb = null, bool? TvAudioOutput = null, bool? ClassicDropMixMode = null, string? UiStyle = null, bool? DropBeatMode = null, bool? VinylCrate3D = null, string? ControllerRumble = null, bool? DiscordRpc = null, string? DiscordClientId = null, string? DiscordRedirectUri = null, string? DiscordWebhookUrl = null, string? AutoWallpaperMode = null, bool? LiveLyrics = null, bool? ChameleonColors = null, double? BoardLedDimmer = null, bool? BoardAutoWake = null, bool? SPenAirActions = null, bool? DualBoardMode = null, bool? AutoSyncProfile = null, bool? AmbientEdgeFrame = null, bool? SpatialAudio = null);
    private sealed record SlotSwapRequest(int From, int To);
    private sealed record ProfileSyncedSettings(bool? DigitalCards, bool? LiveLyrics, bool? ClassicDropMixMode, string? UiStyle, bool? Reminders, string? ControllerRumble, double? BoardLedDimmer);
    private sealed record ProfileImportPayload(string? DeviceName, bool IsDesktop, CustomPackDef[]? CustomPacks, CardRemap[]? Remaps, Snapshot[]? Mixes, string[]? ActiveDecks, long SettingsUpdatedUtc, ProfileSyncedSettings? Settings, string[]? CustomArtFiles, string[]? CustomAudioFiles);

    private object BuildProfileExportPayload()
    {
        var allRemaps = _remaps.All();
        var allMixes = _mixes.UserSnapshots();
        foreach (var s in allMixes) if (string.IsNullOrWhiteSpace(s.OriginDevice)) s.OriginDevice = "Phone";
        var artFiles = CardRemapStore.ReferencedArtFiles(allRemaps)
            .Concat(MixUtil.ReferencedCustomArt(allMixes, _customArtDir))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Where(f => File.Exists(IOPath.Combine(_customArtDir, f)))
            .ToArray();
        var audioFiles = CardRemapStore.ReferencedAudioFiles(allRemaps)
            .Concat(MixUtil.ReferencedCustomAudio(allMixes, _customAudioDir))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Where(f => File.Exists(IOPath.Combine(_customAudioDir, f)))
            .ToArray();
        return new
        {
            deviceName = global::Android.OS.Build.Model ?? "Android Phone",
            isDesktop = false,
            customPacks = _customPacks.All(),
            remaps = allRemaps,
            mixes = allMixes,
            activeDecks = _table.ActiveDecks?.ToArray(),
            settingsUpdatedUtc = _settingsUpdatedUtc,
            settings = new
            {
                digitalCards = _digitalCards,
                liveLyrics = _liveLyrics,
                classicDropMixMode = _classicDropMixMode,
                uiStyle = _uiStyle,
                reminders = _reminders,
                controllerRumble = _controllerRumble,
                boardLedDimmer = _boardLedDimmer,
            },
            customArtFiles = artFiles,
            customAudioFiles = audioFiles,
        };
    }

    private (int Packs, int Remaps, int Mixes, bool SettingsApplied) ApplyProfileImportPayload(ProfileImportPayload payload, string defaultOrigin)
    {
        int pMerged = payload.CustomPacks is { Length: > 0 } ? _customPacks.MergeMany(payload.CustomPacks) : 0;
        if (pMerged > 0) _remaps.InvalidateCache();
        int rMerged = payload.Remaps is { Length: > 0 } ? _remaps.MergeMany(payload.Remaps) : 0;
        int mMerged = payload.Mixes is { Length: > 0 } ? _mixes.MergeMany(payload.Mixes, defaultOrigin) : 0;
        if (payload.ActiveDecks is { Length: > 0 } dks)
            try { _table.SetActiveDecks(dks); } catch { }
        bool sApplied = false;
        if (payload.Settings != null && payload.SettingsUpdatedUtc > _settingsUpdatedUtc)
        {
            var ps = payload.Settings;
            if (ps.DigitalCards is bool dc) _digitalCards = dc;
            if (ps.LiveLyrics is bool ll) _liveLyrics = ll;
            if (ps.ClassicDropMixMode is bool cdm) _classicDropMixMode = cdm;
            if (ps.UiStyle is { Length: > 0 } us) _uiStyle = NormalizeUiStyle(us);
            if (ps.Reminders is bool rm) _reminders = rm;
            if (ps.ControllerRumble is { Length: > 0 } cr) _controllerRumble = cr;
            if (ps.BoardLedDimmer is double bld) { _boardLedDimmer = Math.Clamp(bld, 0.0, 1.0); ApplyBoardDimmer(); }
            _settingsUpdatedUtc = payload.SettingsUpdatedUtc;
            sApplied = true;
            SaveSettings();
        }
        if (pMerged > 0 || rMerged > 0 || mMerged > 0 || sApplied) _table.Touch();
        return (pMerged, rMerged, mMerged, sApplied);
    }

    private async Task<object> SyncProfileWithPeersAsync(string? explicitPeerUrl, CancellationToken ct)
    {
        if (!await _profileSyncGate.WaitAsync(150, ct))
            return new { ok = true, busy = true, lastSyncUtc = _lastProfileSyncUtc, summary = _lastProfileSyncSummary };
        try
        {
            var targets = new List<(string Url, string Name)>();
            if (!string.IsNullOrWhiteSpace(explicitPeerUrl))
            {
                string u = explicitPeerUrl.Trim();
                if (!u.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !u.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) u = "http://" + u;
                if (u.IndexOf(':', 7) < 0) u += ":5080";
                targets.Add((u.TrimEnd('/'), "OpenMix Device"));
            }
            else
            {
                var now = DateTime.UtcNow;
                var seenUrls = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var p in _peers.Values.Where(x => (now - x.LastSeenUtc).TotalSeconds < 24))
                {
                    var u = p.Url.TrimEnd('/');
                    if (seenUrls.Add(u)) targets.Add((u, p.Name));
                }
                if (!string.IsNullOrWhiteSpace(_pcPeerUrl))
                {
                    var u = _pcPeerUrl.TrimEnd('/');
                    if (seenUrls.Add(u)) targets.Add((u, _pcPeerName));
                }
                // Active UDP LAN probe so Sync Packs & instant pack saves discover every PC and phone immediately
                var myIps = new HashSet<string>(LanAddresses(), StringComparer.OrdinalIgnoreCase) { "127.0.0.1", "localhost" };
                try
                {
                    using var udp = new UdpClient { EnableBroadcast = true };
                    var probe = Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");
                    foreach (var ep in BroadcastEndpoints(DiscoveryPort))
                        try { await udp.SendAsync(probe, probe.Length, ep); } catch { }
                    var deadline = DateTime.UtcNow.AddMilliseconds(targets.Count > 0 ? 450 : 1400);
                    while (DateTime.UtcNow < deadline)
                    {
                        using var sub = CancellationTokenSource.CreateLinkedTokenSource(ct);
                        sub.CancelAfter(Math.Max(60, (int)(deadline - DateTime.UtcNow).TotalMilliseconds));
                        try
                        {
                            var res = await udp.ReceiveAsync(sub.Token);
                            var doc = JsonDocument.Parse(res.Buffer).RootElement;
                            string ip = doc.TryGetProperty("ip", out var ipEl) ? (ipEl.GetString() ?? res.RemoteEndPoint.Address.ToString()) : res.RemoteEndPoint.Address.ToString();
                            int port = doc.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : 5080;
                            string hName = doc.TryGetProperty("hostName", out var hnEl) ? (hnEl.GetString() ?? "OpenMix Device") : "OpenMix Device";
                            bool isDesk = doc.TryGetProperty("isDesktop", out var idEl) && idEl.ValueKind == JsonValueKind.True;
                            string pMode = doc.TryGetProperty("mode", out var pmEl) ? (pmEl.GetString() ?? "") : "";
                            if (myIps.Contains(ip) || myIps.Contains(res.RemoteEndPoint.Address.ToString())) continue;
                            string u = $"http://{res.RemoteEndPoint.Address}:{port}";
                            _peers[u] = new DiscoveredPeer(u, hName, isDesk, pMode, DateTime.UtcNow);
                            if (isDesk) { _pcPeerUrl = u; _pcPeerName = hName; _pcLastSeenUtc = DateTime.UtcNow; }
                            if (seenUrls.Add(u)) targets.Add((u, hName));
                        }
                        catch { break; }
                    }
                }
                catch { }
            }

            if (targets.Count == 0)
                return new { ok = false, error = "No other OpenMix devices found on Wi-Fi.", peersSynced = 0 };

            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(18) };
            var jOpts = new JsonSerializerOptions(JsonSerializerDefaults.Web) { PropertyNameCaseInsensitive = true };
            int peersSynced = 0, totalPacks = 0, totalRemaps = 0, totalMixes = 0, filesDl = 0, filesUl = 0;
            bool anySettings = false;
            var names = new List<string>();

            foreach (var (peerUrl, peerLabel) in targets)
            {
                try
                {
                    var expJson = await http.GetStringAsync(peerUrl + "/api/profile/export", ct);
                    var remote = JsonSerializer.Deserialize<ProfileImportPayload>(expJson, jOpts);
                    if (remote == null) continue;
                    string pName = string.IsNullOrWhiteSpace(remote.DeviceName) ? peerLabel : remote.DeviceName;
                    names.Add(pName);

                    Directory.CreateDirectory(_customArtDir);
                    Directory.CreateDirectory(_customAudioDir);
                    foreach (var f in remote.CustomArtFiles ?? Array.Empty<string>())
                    {
                        var safe = IOPath.GetFileName(f);
                        var lp = IOPath.Combine(_customArtDir, safe);
                        if (!string.IsNullOrWhiteSpace(safe) && !File.Exists(lp))
                        {
                            try { await File.WriteAllBytesAsync(lp, await http.GetByteArrayAsync($"{peerUrl}/api/remaps/asset/art/{Uri.EscapeDataString(safe)}", ct), ct); filesDl++; } catch { }
                        }
                    }
                    foreach (var f in remote.CustomAudioFiles ?? Array.Empty<string>())
                    {
                        var safe = IOPath.GetFileName(f);
                        var lp = IOPath.Combine(_customAudioDir, safe);
                        if (!string.IsNullOrWhiteSpace(safe) && !File.Exists(lp))
                        {
                            try { await File.WriteAllBytesAsync(lp, await http.GetByteArrayAsync($"{peerUrl}/api/remaps/asset/audio/{Uri.EscapeDataString(safe)}", ct), ct); filesDl++; } catch { }
                        }
                    }

                    var merged = ApplyProfileImportPayload(remote, remote.IsDesktop ? "PC" : "Phone");
                    totalPacks += merged.Packs;
                    totalRemaps += merged.Remaps;
                    totalMixes += merged.Mixes;
                    if (merged.SettingsApplied) anySettings = true;

                    var remoteArtSet = new HashSet<string>(remote.CustomArtFiles ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
                    var remoteAudSet = new HashSet<string>(remote.CustomAudioFiles ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
                    var localRemaps = _remaps.All();
                    var localMixes = _mixes.UserSnapshots();
                    foreach (var f in CardRemapStore.ReferencedArtFiles(localRemaps).Concat(MixUtil.ReferencedCustomArt(localMixes, _customArtDir)).Distinct(StringComparer.OrdinalIgnoreCase))
                    {
                        var lp = IOPath.Combine(_customArtDir, f);
                        if (!remoteArtSet.Contains(f) && File.Exists(lp))
                        {
                            try { using var bc = new ByteArrayContent(await File.ReadAllBytesAsync(lp, ct)); if ((await http.PostAsync($"{peerUrl}/api/remaps/asset/art/{Uri.EscapeDataString(f)}", bc, ct)).IsSuccessStatusCode) filesUl++; } catch { }
                        }
                    }
                    foreach (var f in CardRemapStore.ReferencedAudioFiles(localRemaps).Concat(MixUtil.ReferencedCustomAudio(localMixes, _customAudioDir)).Distinct(StringComparer.OrdinalIgnoreCase))
                    {
                        var lp = IOPath.Combine(_customAudioDir, f);
                        if (!remoteAudSet.Contains(f) && File.Exists(lp))
                        {
                            try { using var bc = new ByteArrayContent(await File.ReadAllBytesAsync(lp, ct)); if ((await http.PostAsync($"{peerUrl}/api/remaps/asset/audio/{Uri.EscapeDataString(f)}", bc, ct)).IsSuccessStatusCode) filesUl++; } catch { }
                        }
                    }

                    using var pushBody = new StringContent(JsonSerializer.Serialize(BuildProfileExportPayload(), jOpts), Encoding.UTF8, "application/json");
                    await http.PostAsync(peerUrl + "/api/profile/import", pushBody, ct);
                    peersSynced++;
                }
                catch { }
            }

            _lastProfileSyncUtc = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            _lastProfileSyncSummary = peersSynced > 0
                ? $"Synced with {string.Join(", ", names.Distinct())}"
                : "No peers reachable";
            return new
            {
                ok = peersSynced > 0,
                peersSynced,
                peerNames = names.Distinct().ToArray(),
                packsMerged = totalPacks,
                remapsMerged = totalRemaps,
                mixesMerged = totalMixes,
                filesDownloaded = filesDl,
                filesUploaded = filesUl,
                settingsSynced = anySettings,
                lastSyncUtc = _lastProfileSyncUtc,
                summary = _lastProfileSyncSummary,
            };
        }
        finally { _profileSyncGate.Release(); }
    }
    private async Task<string?> ResolvePcUrlForAiAsync(CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(_pcPeerUrl))
            return _pcPeerUrl.TrimEnd('/');
        var now = DateTime.UtcNow;
        var desk = _peers.Values.FirstOrDefault(x => x.IsDesktop && (now - x.LastSeenUtc).TotalSeconds < 60);
        if (desk != null)
        {
            _pcPeerUrl = desk.Url.TrimEnd('/');
            _pcPeerName = desk.Name;
            _pcLastSeenUtc = DateTime.UtcNow;
            return _pcPeerUrl;
        }
        try
        {
            var myIps = new HashSet<string>(LanAddresses(), StringComparer.OrdinalIgnoreCase) { "127.0.0.1", "localhost" };
            using var udp = new UdpClient { EnableBroadcast = true };
            var probe = Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");
            foreach (var ep in BroadcastEndpoints(DiscoveryPort))
                try { await udp.SendAsync(probe, probe.Length, ep); } catch { }
            var deadline = DateTime.UtcNow.AddMilliseconds(1000);
            while (DateTime.UtcNow < deadline)
            {
                using var sub = CancellationTokenSource.CreateLinkedTokenSource(ct);
                sub.CancelAfter(Math.Max(60, (int)(deadline - DateTime.UtcNow).TotalMilliseconds));
                try
                {
                    var res = await udp.ReceiveAsync(sub.Token);
                    var doc = JsonDocument.Parse(res.Buffer).RootElement;
                    string ip = doc.TryGetProperty("ip", out var ipEl) ? (ipEl.GetString() ?? res.RemoteEndPoint.Address.ToString()) : res.RemoteEndPoint.Address.ToString();
                    int port = doc.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : 5080;
                    string hName = doc.TryGetProperty("hostName", out var hnEl) ? (hnEl.GetString() ?? "Windows PC") : "Windows PC";
                    bool isDesk = doc.TryGetProperty("isDesktop", out var idEl) && idEl.ValueKind == JsonValueKind.True;
                    if (!isDesk || myIps.Contains(ip) || myIps.Contains(res.RemoteEndPoint.Address.ToString())) continue;
                    string u = $"http://{res.RemoteEndPoint.Address}:{port}";
                    _pcPeerUrl = u;
                    _pcPeerName = hName;
                    _pcLastSeenUtc = DateTime.UtcNow;
                    return u;
                }
                catch { break; }
            }
        }
        catch { }
        return null;
    }

    private sealed record GamepadRumbleRequest(double Strong = 0.5, double Weak = 0.35, int DurationMs = 70);
    private sealed record CustomPackSaveRequest(string? Id = null, string? Name = null, string? Icon = null, string? Color = null);
    private sealed record CustomPackDeleteRequest(string? Id = null);
    private sealed record DiscordOAuthStartRequest(string? RedirectUri = null);
    private sealed record OpenUrlRequest(string? Url = null);
    private sealed record MediaImageRequest(string? FileName = null, string? DataBase64 = null, string? Caption = null);
    private sealed record MediaWallpaperRequest(string? DataBase64 = null, string? Target = null);
    private sealed record DiscordWebhookPostRequest(string? WebhookUrl = null, string? FileName = null, string? DataBase64 = null, string? Caption = null);
    private sealed record HandoffSlot(int Slot, string? Cid, double Volume, double[]? PartVols);
    private sealed record HandoffPayload(string? FromDevice, double Tempo, int? Key, bool? Minor, bool AutoDjEnabled, int AutoDjPace, string? AutoDjGenre, bool Paused, HandoffSlot[]? Slots);
    private sealed record HandoffSendRequest(string? PeerUrl = null, bool? PauseLocal = true, bool? Pull = false);
    private sealed record PauseRequest(bool On);
    private sealed record WearActionRequest(string? Action, double? Value = null, double? Delta = null, int? Slot = null, int? Part = null, string? Fx = null);
    private sealed record LightsRequest(double? Offset);
    private sealed record StudioRequest(string? Action, double? Value, int? Slot, int? Part = null, string? Fx = null);
    private sealed record MixRequest(string? Id, string? Name);
    private sealed record DeckBuilderRequest(bool Open);
    private sealed record DigitalPlayRequest(string? Cid, int Pad);
    private sealed record DigitalClearRequest(int Pad);
    private sealed record RemapSetRequest(
        string? Uid,
        string? OriginalCid,
        string? TargetCid,
        string? CustomName,
        string? CustomArtist,
        string? CustomImage,
        string? CustomAudioCid,
        string? CustomAudioFile,
        string? CustomWildLead,
        string? CustomWildLoop,
        string? CustomWildBeat,
        string? CustomWildBass,
        string? CustomTransitionFile,
        string? CustomType,
        float? CustomBpm,
        string? CustomKey,
        string? CustomMode,
        int? CustomPower,
        string? CustomGenres,
        string? CustomYear,
        string[]? CustomInstruments,
        string? CustomPack = null);
    private sealed record RemapResetRequest(string? Uid);
    private sealed record UploadFileRequest(string? FileName, string? DataBase64);
    private sealed record RemapImportRequest(CardRemap[]? Remaps = null);
    private sealed record RemapSyncRequest(string? PeerUrl = null);
    private sealed record RemapExportPayload(string? DeviceName = null, CardRemap[]? Remaps = null, string[]? CustomArtFiles = null, string[]? CustomAudioFiles = null);
    private sealed record MixImportSyncRequest(Snapshot[]? Mixes = null);
    private sealed record MixSyncRequest(string? PeerUrl = null);
    private sealed record MixExportSyncPayload(string? DeviceName = null, Snapshot[]? Mixes = null, string[]? CustomArtFiles = null, string[]? CustomAudioFiles = null);
    private sealed record UpdateInstallRequest(string? DownloadUrl = null, string? BuildId = null);
    private sealed record AutoDjRequest(bool? Enabled = null, int? PaceBars = null, string? Genre = null);

    // ---- IAutoDjMediaHost (Pixel / Android Lock-Screen Media Player & Background Controls) ----
    private string? ResolveCardArtDiskPath(Card? card)
    {
        if (card == null || string.IsNullOrWhiteSpace(card.ImageName)) return null;
        var fn = IOPath.GetFileName(card.ImageName);
        if (!string.IsNullOrWhiteSpace(fn))
        {
            var custom = IOPath.Combine(_customArtDir, fn);
            if (File.Exists(custom)) return custom;
        }
        var safe = IOPath.GetFileNameWithoutExtension(card.ImageName);
        foreach (var dir in new[] { _hdDir, _pngDir, _thumbDir })
        {
            var found = FindArtFile(dir, safe);
            if (found != null) return found.Value.Path;
        }
        return null;
    }

    public AutoDjNowPlaying GetNowPlaying()
    {
        var master = _director?.Master ?? (Tempo: _mix?.PlayBpm ?? 120.0, Key: (int?)null, Minor: (bool?)null);
        string[] keyNames = { "C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B" };
        string keyStr = master.Key is int ki and >= 0 and < 12 ? $"{keyNames[ki]} {(master.Minor == true ? "Minor" : "Major")}" : "";
        var ordered = Enumerable.Range(0, _table.ActivePadCount)
            .Select(i => (Card: _table.Top(i), Seq: _padOrder[i]))
            .Where(x => x.Card != null)
            .OrderByDescending(x => x.Seq)
            .Select(x => x.Card!)
            .ToList();
        var featured = ordered.FirstOrDefault() ?? _lastPlayedCard;
        string title = ordered.Count switch
        {
            0 => _autoDj.Enabled ? "OpenMix Auto-DJ" : "OpenMix",
            1 => $"{ordered[0].Name} — {ordered[0].Artist}",
            2 => $"{ordered[0].Name} × {ordered[1].Name}",
            _ => $"{ordered[0].Name} × {ordered[1].Name} (+{ordered.Count - 2})",
        };
        string genreTag = _autoDj.Enabled && _autoDj.Genre != "all" ? $" · {_autoDj.Genre.ToUpperInvariant()}" : "";
        string sub = $"{Math.Round(master.Tempo)} BPM{(keyStr.Length > 0 ? " · " + keyStr : "")}{genreTag}";
        string? note = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() < _autoDjToastUntilMs ? _autoDjToastNote : null;
        string modeLabel = _autoDj.Enabled ? "AUTO-DJ" : _table.Mode.Id switch
        {
            "doubleboard" => "DOUBLE BOARD",
            "mixplay" => "SAVED MIX",
            "clash" => "CLASH",
            "party" => "PARTY",
            "lanes" => "PUZZLE",
            _ => "LIVE MIX",
        };
        bool enabled = _autoDj.Enabled || ordered.Count > 0;
        bool playing = !_table.Paused && (_autoDj.Enabled || (_context is MainActivity ma && ma.IsInForeground));
        return new AutoDjNowPlaying(enabled, playing, title, sub, ResolveCardArtDiskPath(featured), note, _autoDj.Enabled, modeLabel);
    }

    public void TogglePlayPause() => SetPlaying(_table.Paused);

    public void SetPlaying(bool play)
    {
        _table.Paused = !play;
        if (_context is MainActivity ma) ma.SetExternalAudioPaused(!play);
        _table.Touch();
        RefreshAutoDjNotification();
        if (_discordRpc) _ = Task.Run(() => PushMobileDiscordPresenceAsync(CancellationToken.None));
    }

    public void NextMix()
    {
        if (_autoDj.Enabled) _autoDj.NextMix();
        else { _director?.RandomTransition(); _table.Touch(); }
    }
    public void SwapOne()
    {
        if (_autoDj.Enabled) _autoDj.SwapOne();
        else { _table.Button(null); }
    }

    public void SaveCurrentMix()
    {
        try
        {
            var cards = Enumerable.Range(0, _table.ActivePadCount).Select(i => (Slot: i, Card: _table.Top(i))).Where(x => x.Card != null).ToList();
            if (cards.Count < 2) return;
            var (tempo, key, minor) = _director?.Master ?? (_mix?.PlayBpm ?? 120, null, null);
            var snap = new Snapshot
            {
                Time = DateTime.Now,
                Name = _autoDj.Enabled ? "Auto-DJ Mix" : (_table.Mode.Id == "doubleboard" ? "My Double Board" : "My Freestyle"),
                Source = _table.Mode.Id == "doubleboard" ? "kDoubleBoard" : "kStudio",
                OriginDevice = IsTvDevice() ? "TV" : "Phone",
                Tempo = Math.Round(tempo),
                Key = ((MusicKey)(key ?? 0)).ToString(),
                Mode = minor == true ? "Minor" : "Major",
                Slots = cards.OrderBy(x => _padOrder[x.Slot]).Select(x =>
                {
                    float lv = (float)(_director?.Volume(x.Slot) ?? 0.683);
                    return MixUtil.BuildSlot(x.Card!, x.Slot, lv, _db);
                }).ToList(),
            };
            bool dup = _mixes.IsDuplicate(snap);
            if (!dup) _mixes.Add(snap);
            _director?.PlayClip("snapshot_success");
            _autoDjToastNote = dup ? "ALREADY SAVED" : "★ SAVED TO MIXES";
            _autoDjToastUntilMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 4500;
            if (!dup && PcConnected) _ = Task.Run(() => SyncMixesWithPeerAsync(_pcPeerUrl, _cts?.Token ?? CancellationToken.None, 900));
            RefreshAutoDjNotification();
        }
        catch { }
    }

    public void StopAutoDj()
    {
        if (_autoDj.Enabled) _autoDj.Stop();
        AutoDjMediaService.StopService(_context);
        if (_context is MainActivity ma && !ma.IsInForeground)
        {
            _table.Paused = true;
            ma.SetExternalAudioPaused(true);
        }
        OpenMixAppWidgetProvider.RefreshAll(_context);
        AutoDjTileService.RequestRefresh(_context);
        _table.Touch();
    }

    public void OnAppSwipedAway()
    {
        try { _autoDj.Stop(); } catch { }
        try { _table.Paused = true; } catch { }
        try { if (_context is MainActivity ma) ma.StopAudioForSwipeAway(); } catch { }
        try { AutoDjMediaService.StopService(_context); } catch { }
    }

    public void StartAutoDjExternal()
    {
        if (_table.Mode.Id != "freestyle")
            _table.SetMode("freestyle", new Dictionary<string, string>());
        _table.Paused = false;
        if (_context is MainActivity ma) ma.SetExternalAudioPaused(false);
        _autoDj.Start(null, null);
        OpenMixAppWidgetProvider.RefreshAll(_context);
        AutoDjTileService.RequestRefresh(_context);
    }

    public void CompleteDiscordDeepLink(string code, string? state)
    {
        try
        {
            _discordSdk.CompleteOAuthCallback(code, state);
            _table.Touch();
        }
        catch { }
    }

    // ---- IOpenMixWidgetHost (Full 5-Card Mix Strip + Idle HD Art Showcase) ----
    public WidgetSnapshot GetWidgetSnapshot()
    {
        var np = GetNowPlaying();
        var slots = new List<WidgetSlotArt>(5);
        for (int i = 0; i < 5; i++)
        {
            var c = _table.Top(i);
            if (c == null) continue;
            var p = ResolveCardArtDiskPath(c);
            if (!string.IsNullOrEmpty(p))
                slots.Add(new WidgetSlotArt(p, CardTypeColorArgb(c.Type.ToString(), i)));
        }
        string badge = np.Enabled ? "🎧 AUTO-DJ LIVE" : (_table.Paused ? "OPENMIX · PAUSED" : "OPENMIX LIVE");
        return new WidgetSnapshot(true, np.Enabled, np.Playing, badge, np.Title, np.Subtitle, slots.ToArray());
    }

    public void WidgetToggleAutoDj()
    {
        if (_autoDj.Enabled) StopAutoDj();
        else StartAutoDjExternal();
    }

    public void WidgetTogglePlayPause() => TogglePlayPause();
    public void WidgetNextMix() => _autoDj.NextMix();
    public void WidgetDropMix() { _director?.RandomTransition(); _table.Touch(); }

    private static int CardTypeColorArgb(string type, int slot) => type.ToLowerInvariant() switch
    {
        "lead" => unchecked((int)0xFFFFF100),
        "loop" => unchecked((int)0xFFEB0C6D),
        "beat" => unchecked((int)0xFF00BFF3),
        "bass" => unchecked((int)0xFF50B048),
        "wild" => unchecked((int)0xFFFFFFFF),
        _ => slot switch { 0 => unchecked((int)0xFFFFF100), 1 => unchecked((int)0xFFEB0C6D), 2 => unchecked((int)0xFF00E5FF), 3 => unchecked((int)0xFF2996FF), _ => unchecked((int)0xFF50B048) }
    };

    // ---- Handoff Helpers & Media Gallery Save ----
    private HandoffPayload BuildHandoffSnapshot()
    {
        var (tempo, key, minor) = _director?.Master ?? (_mix?.PlayBpm ?? 120.0, null, null);
        var slots = new List<HandoffSlot>();
        for (int i = 0; i < 5; i++)
        {
            var c = _table.Top(i);
            if (c == null) continue;
            double v = _director?.Volume(i) ?? 0.683;
            double[]? pv = null;
            try
            {
                var st = _director?.State();
                // keep default dual volumes if unavailable
            }
            catch { }
            slots.Add(new HandoffSlot(i, c.Cid, v, pv));
        }
        return new HandoffPayload(HostDeviceLabel, Math.Round(tempo, 1), key, minor, _autoDj.Enabled, _autoDj.PaceBars, _autoDj.Genre, _table.Paused, slots.ToArray());
    }

    private void ApplyHandoffSnapshot(HandoffPayload snap)
    {
        if (_table.Mode.Id != "freestyle")
            _table.SetMode("freestyle", new Dictionary<string, string>());
        _digitalCards = true;
        _table.Paused = snap.Paused;
        if (_context is MainActivity ma) ma.SetExternalAudioPaused(snap.Paused);

        for (int i = 0; i < 5; i++) { var top = _table.Top(i); if (top != null) _table.BoardCard(i, top, false); }
        if (snap.Slots != null)
        {
            foreach (var s in snap.Slots)
            {
                if (s.Slot is < 0 or >= 5 || string.IsNullOrWhiteSpace(s.Cid)) continue;
                var card = _db.ResolveCid(s.Cid);
                if (card != null) _table.BoardCard(s.Slot, card, true);
            }
        }
        if (_director != null)
        {
            if (snap.Tempo is >= 60 and <= 200) _director.SetTempo(snap.Tempo);
            if (snap.Key is int k and >= 0 and < 12) _director.SetKey(k, snap.Minor ?? (_director.Master.Minor ?? false));
            else if (snap.Minor is bool mn) _director.SetKey(_director.Master.Key ?? 0, mn);
            if (snap.Slots != null)
            {
                foreach (var s in snap.Slots)
                    if (s.Slot is >= 0 and < 5)
                        _director.SetSlotVolume(s.Slot, Math.Clamp(s.Volume, 0, 1));
            }
        }
        if (snap.AutoDjEnabled) _autoDj.Start(snap.AutoDjPace > 0 ? snap.AutoDjPace : 16, snap.AutoDjGenre);
        else _autoDj.Stop();
        SaveSettings();
        ApplySettings();
        OpenMixAppWidgetProvider.RefreshAll(_context);
        AutoDjTileService.RequestRefresh(_context);
        _table.Touch();
    }

    private static byte[] DecodeDataUrl(string dataUrlOrB64)
    {
        string s = dataUrlOrB64.Trim();
        int comma = s.IndexOf(',');
        if (comma >= 0 && s[..comma].Contains("base64", StringComparison.OrdinalIgnoreCase))
            s = s[(comma + 1)..];
        return Convert.FromBase64String(s);
    }

    private static string SanitizeFileName(string? name, string fallback)
    {
        string fn = IOPath.GetFileName(string.IsNullOrWhiteSpace(name) ? fallback : name.Trim());
        foreach (char bad in IOPath.GetInvalidFileNameChars()) fn = fn.Replace(bad, '_');
        return string.IsNullOrWhiteSpace(fn) ? fallback : fn;
    }

    private string SaveImageToGallery(string fileName, byte[] data)
    {
        if (OperatingSystem.IsAndroidVersionAtLeast(29))
        {
            var cr = _context.ContentResolver;
            if (cr != null)
            {
                var cv = new ContentValues();
                cv.Put(MediaStore.IMediaColumns.DisplayName, fileName);
                cv.Put(MediaStore.IMediaColumns.MimeType, fileName.EndsWith(".jpg", StringComparison.OrdinalIgnoreCase) ? "image/jpeg" : "image/png");
                cv.Put(MediaStore.IMediaColumns.RelativePath, "Pictures/OpenMix");
                var uri = cr.Insert(MediaStore.Images.Media.ExternalContentUri!, cv);
                if (uri != null)
                {
                    using var os = cr.OpenOutputStream(uri);
                    if (os != null) { os.Write(data, 0, data.Length); os.Flush(); }
                    return $"Pictures/OpenMix/{fileName}";
                }
            }
        }
        string dir = IOPath.Combine("/sdcard/Pictures", "OpenMix");
        Directory.CreateDirectory(dir);
        string full = IOPath.Combine(dir, fileName);
        File.WriteAllBytes(full, data);
        return full;
    }
}
