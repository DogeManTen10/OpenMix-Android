#pragma warning disable CA1422
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Channels;
using System.Threading.Tasks;
using Android.App;
using Android.Content;
using Android.Content.PM;
using Android.Graphics;
using Android.Media;
using Android.OS;
using Android.Util;
using Android.Views;
using Android.Webkit;
using Java.Interop;
using OpenMix.Android;
using OpenMix.Audio;
using OpenMix.Board;
using OpenMix.Cards;
using OpenMix.Game;
using IOPath = System.IO.Path;
using TextEncoding = System.Text.Encoding;

namespace OpenMix.TV;

[Activity(
    Name = "com.DogeManTen.OpenMixTV.MainActivity",
    Label = "@string/app_name",
    Banner = "@drawable/tv_banner",
    Icon = "@mipmap/openmix_icon",
    RoundIcon = "@mipmap/openmix_icon_round",
    MainLauncher = true,
    Exported = true,
    ScreenOrientation = ScreenOrientation.Landscape,
    LaunchMode = LaunchMode.SingleTask,
    ConfigurationChanges = ConfigChanges.Orientation | ConfigChanges.ScreenSize | ConfigChanges.SmallestScreenSize | ConfigChanges.ScreenLayout | ConfigChanges.Keyboard | ConfigChanges.KeyboardHidden | ConfigChanges.Navigation | ConfigChanges.UiMode,
    Theme = "@style/TvTheme")]
[IntentFilter(
    new[] { Intent.ActionMain },
    Categories = new[] { Intent.CategoryLeanbackLauncher, Intent.CategoryLauncher })]
public class MainActivity : Activity
{
    private const string Tag = "OpenMixTV";
    private const string PrefsName = "openmix_tv_prefs";
    private const string PrefPhoneHost = "phone_host";
    private const string PrefMode = "preferred_mode";
    private const string StageUrl = "file:///android_asset/tv/tv-stage.html";
    private const int BtPermRequest = 2001;

    private static readonly HttpClient SharedHttp = new() { Timeout = TimeSpan.FromSeconds(6) };

    private bool _standaloneReady;
    private string _root = "";
    private string _appContentDir = "";

    // Standalone engine instances (only active when local DropMix content exists on the TV)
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
    private volatile bool _audioPaused;

    private WebView? _webView;
    private string _cachedDpadJs = "";

    // Companion Mode TV Audio Mirror state (pre-warms & beat-locks phone's board mix for seamless instant handoff!)
    private readonly object _mirrorLock = new();
    private bool _mirrorActive;
    private bool _mirrorAudible;
    private readonly string?[] _mirrorCids = new string?[5];
    private double _mirrorTempo;
    private string? _mirrorKey;
    private bool? _mirrorMinor;
    private bool _mirrorMuted;

    protected override void OnCreate(Bundle? savedInstanceState)
    {
        base.OnCreate(savedInstanceState);
        Window?.AddFlags(WindowManagerFlags.KeepScreenOn);
        ApplyImmersiveUi();

        var appBase = GetExternalFilesDir(null)?.AbsolutePath ?? FilesDir?.AbsolutePath ?? "/sdcard";
        _appContentDir = IOPath.Combine(appBase, "OpenMix");

        try
        {
            using var s = Assets!.Open("tv/tv-dpad.js");
            using var r = new StreamReader(s, TextEncoding.UTF8);
            _cachedDpadJs = r.ReadToEnd();
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"Could not preload tv-dpad.js: {ex.Message}");
        }

        // If a pending openmix_content.zip was staged for Standalone setup, unpack it first with a TV progress screen.
        var stagedZip = FindStagedContentZip();
        if (FindLocalContentRoot() == null && stagedZip != null)
        {
            ExtractStagedZipAndBoot(stagedZip);
            return;
        }

        TryStartStandaloneEngine();
        InitWebView();
    }

    private string? FindStagedContentZip()
    {
        var appBase = GetExternalFilesDir(null)?.AbsolutePath ?? FilesDir?.AbsolutePath ?? "";
        var candidates = new[]
        {
            string.IsNullOrEmpty(appBase) ? "" : IOPath.Combine(appBase, "openmix_content.zip"),
            "/sdcard/openmix_content.zip",
            "/storage/emulated/0/openmix_content.zip",
        };
        foreach (var path in candidates)
        {
            try
            {
                if (!string.IsNullOrEmpty(path) && File.Exists(path) && new FileInfo(path).Length > 1024 * 1024)
                    return path;
            }
            catch { }
        }
        return null;
    }

    private void ExtractStagedZipAndBoot(string zipPath)
    {
        var box = new global::Android.Widget.LinearLayout(this)
        {
            Orientation = global::Android.Widget.Orientation.Vertical,
        };
        box.SetGravity(GravityFlags.Center);
        box.SetBackgroundColor(Color.ParseColor("#07070B"));
        box.SetPadding(96, 64, 96, 64);

        var title = new global::Android.Widget.TextView(this)
        {
            Text = "SETTING UP OPENMIX STANDALONE TV",
            TextSize = 28f,
            Gravity = GravityFlags.Center,
        };
        title.SetTextColor(Color.White);
        title.SetTypeface(null, TypefaceStyle.Bold);
        title.SetPadding(0, 0, 0, 14);
        box.AddView(title);

        var sub = new global::Android.Widget.TextView(this)
        {
            Text = "Unpacking DropMix cards, art, and audio locally (one-time setup)...",
            TextSize = 16f,
            Gravity = GravityFlags.Center,
        };
        sub.SetTextColor(Color.ParseColor("#98A0B8"));
        sub.SetPadding(0, 0, 0, 32);
        box.AddView(sub);

        var bar = new global::Android.Widget.ProgressBar(this, null, global::Android.Resource.Attribute.ProgressBarStyleHorizontal)
        {
            Max = 1000,
            Progress = 0,
            Indeterminate = false,
        };
        var lp = new global::Android.Widget.LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MatchParent,
            ViewGroup.LayoutParams.WrapContent);
        lp.SetMargins(0, 0, 0, 18);
        bar.LayoutParameters = lp;
        box.AddView(bar);

        var status = new global::Android.Widget.TextView(this)
        {
            Text = "Preparing...",
            TextSize = 15f,
            Gravity = GravityFlags.Center,
        };
        status.SetTextColor(Color.ParseColor("#24E5FF"));
        box.AddView(status);

        SetContentView(box);

        var targetRoot = _appContentDir;
        _ = Task.Run(() =>
        {
            try
            {
                Directory.CreateDirectory(targetRoot);
                long totalZipBytes = new FileInfo(zipPath).Length;
                using var rawStream = File.OpenRead(zipPath);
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

                    if ((count & 63) == 0 || (DateTime.UtcNow - lastUi).TotalMilliseconds > 220)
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

                // Clean up staged zip immediately to reclaim ~560 MB on Google TV storage
                try { File.Delete(zipPath); } catch { }
                File.WriteAllText(IOPath.Combine(targetRoot, ".content_v1"), DateTime.UtcNow.ToString("O"));
                Log.Info(Tag, $"Extracted staged content zip to {targetRoot}: {count} files ({writtenBytes / (1024 * 1024)} MB)");

                RunOnUiThread(() =>
                {
                    bar.Progress = 1000;
                    status.Text = "100%  ·  Starting Standalone Engine...";
                    SetPreferredMode("standalone");
                    TryStartStandaloneEngine();
                    InitWebView();
                });
            }
            catch (Exception ex)
            {
                Log.Error(Tag, $"Staged zip unpack failed: {ex}");
                RunOnUiThread(() =>
                {
                    TryStartStandaloneEngine();
                    InitWebView();
                });
            }
        });
    }

    private string? FindLocalContentRoot()
    {
        var candidates = new[]
        {
            _appContentDir,
            "/sdcard/OpenMix",
            "/storage/emulated/0/OpenMix",
        };
        foreach (var dir in candidates)
        {
            try
            {
                if (!string.IsNullOrEmpty(dir)
                    && File.Exists(IOPath.Combine(dir, "data", "cards.csv"))
                    && Directory.Exists(IOPath.Combine(dir, "audio_unpacked")))
                    return dir;
            }
            catch { }
        }
        return null;
    }

    internal bool TryStartStandaloneEngine()
    {
        if (_standaloneReady) return true;
        var found = FindLocalContentRoot();
        if (found == null)
        {
            Log.Info(Tag, $"No local DropMix content found (checked {_appContentDir} and /sdcard/OpenMix). Starting in Hybrid Companion Mode.");
            return false;
        }

        try
        {
            _root = found;
            _appCts = new CancellationTokenSource();
            InitGame();
            InitAudio();
            InitWalkthroughAndBadges();
            StartServer();
            InitBluetooth();
            StartBackgroundLoops(_appCts.Token);
            _standaloneReady = true;
            Log.Info(Tag, $"Standalone Google TV engine ready from {_root}");
            return true;
        }
        catch (Exception ex)
        {
            Log.Error(Tag, $"Standalone init failed (falling back to Companion Mode): {ex}");
            ShutdownStandaloneEngine();
            return false;
        }
    }

    private void ShutdownStandaloneEngine()
    {
        _standaloneReady = false;
        try { _appCts?.Cancel(); } catch { }
        try { _lightsCts?.Cancel(); } catch { }
        StopAndReleaseAudioImmediate();
        try { _server?.Dispose(); } catch { }
        try { _board?.Dispose(); } catch { }
        _server = null;
        _board = null;
        _mix = null;
        _director = null;
        _table = null;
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

        _table.SetActiveDecks(null);
        _collection = new CardCollection(dataDir);
        _mixes = new MixStore(dataDir);
        _claim = new ClaimState();
        _remaps = new CardRemapStore(_root);

        var masterVoDir = IOPath.Combine(_root, "assets_raw", "fmod", "master");
        if (Directory.Exists(masterVoDir))
        {
            _voNames = Directory.GetFiles(masterVoDir, "vo_p1_*.wav")
                .Select(f => IOPath.GetFileNameWithoutExtension(f)[6..].TrimEnd('0', '1', '2', '3', '4', '5', '6', '7', '8', '9'))
                .Distinct()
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
        var audioDir = IOPath.Combine(_root, "audio_unpacked");
        // Mix at 24 kHz (half RAM & 2x faster on 32-bit Chromecast) and upsample 2x to native 48 kHz HDMI in RunAudioLoopAsync
        _mix = new MixEngine(24000);
        _mix.Log += msg => Log.Info(Tag, msg);
        _director = new MixDirector(_mix, audioDir);
        _director.Log += msg => Log.Info(Tag, msg);
        _director.TempoCreep = _table.Mode.Id != "freestyle";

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

        // Dedicated real-time audio thread (never starved by ThreadPool / WSOLA rendering on Chromecast)
        var audioThread = new Thread(() => RunAudioLoop(mixRef, ct))
        {
            Name = "OpenMixTvAudio",
            IsBackground = true,
            Priority = global::System.Threading.ThreadPriority.Highest
        };
        audioThread.Start();
    }

    private void InitWalkthroughAndBadges()
    {
        var dataDir = IOPath.Combine(_root, "data");
        _badges = new BadgeStore(dataDir, cid => _db!.ResolveCid(cid) is Card bc ? (bc.Name, bc.ImageName) : null);
        _badges.Unlocked += _ => { _director?.UiSfx("achieve_ping"); _table?.Touch(); };
        Views.BadgeState = () => _badges.Recent();

        _table!.PadChanged += (_, c) =>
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
            if (!Directory.Exists(ftueDir)) return null;
            var exact = IOPath.Combine(ftueDir, $"ftue_ENG_{ev}.wav");
            if (File.Exists(exact)) return exact;
            return Directory.GetFiles(ftueDir, $"ftue_ENG_{ev}*.wav").FirstOrDefault();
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
                if (f == null || _director == null) return 2;
                return _director.PlayVoice(IOPath.GetRelativePath(IOPath.Combine(_root, "assets_raw", "fmod", "master"), f)[..^4], "ftue");
            },
            () => _director?.StopVoice("ftue"));

        Views.WalkState = () => _walkthrough.View();
        _table.PadChanged += (pad, c) =>
        {
            if (c != null && pad is >= 0 and < 5) _walkthrough.CardPlaced(pad, c);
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
            RetryBoardScan);

        AndroidBoardLights.Override = () => (_server?.DeckBuilderOpen == true || _server?.ClaimOpen == true || _server?.RemapperOpen == true)
            ? new LightCue(
                LightScene.CardRegistration,
                Side.None,
                Enumerable.Range(0, 5).Select(i => { lock (_boardOn) return _boardOn.Any(x => x.Slot == i); }).ToArray(),
                Owned: _server?.ClaimOpen == true ? _claim!.OwnedSlots() : null)
            : null;

        _server.Start();
    }

    internal void RetryBoardScan()
    {
        _boardStatus.State = "searching";
        _table?.Touch();
        RunOnUiThread(() =>
        {
            try
            {
                if (_board == null) InitBluetooth();
                else _board.StartScan();
            }
            catch (Exception ex) { Log.Warn(Tag, $"RetryBoardScan error: {ex.Message}"); }
        });
    }

    private void InitBluetooth()
    {
        try
        {
            _board = new AndroidDropMixBoard(this);
            _board.SuspendPolling = () => _table?.Lights().Scene is LightScene.Spinner or LightScene.ClashStart;
            _board.NeedsUidCheck = cti => _remaps?.HasRemapForCti(cti) == true;
            _board.StateChanged += st => { _boardStatus.State = st; _table?.Touch(); };
            _board.BatteryLevelChanged += p =>
            {
                _boardStatus.Battery = p;
                int slots = _board.Contents().Count(c => c.Count > 0);
                _batteryMon.Add(p, slots);
                _boardStatus.BatteryLevel = Math.Round(_batteryMon.Level, 3);
                _boardStatus.BatteryLow = _batteryMon.Low;
                _boardStatus.BatteryCritical = _batteryMon.Critical;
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
                if (_table != null && _table.Crowd().InGame && !_table.Paused)
                {
                    _table.Paused = true;
                    _pausedByBoard = true;
                }
                _table?.Touch();
            };
            _board.CardChangedWithUid += (e, uid) =>
            {
                try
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
                        }
                        else
                        {
                            int pIdx = uid is ulong u ? _physPlaced.FindLastIndex(x => x.Slot == slot && x.Uid == u) : -1;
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
                }
                catch (Exception ex)
                {
                    Log.Warn(Tag, $"CardChangedWithUid error: {ex.Message}");
                }
            };
            _board.DropMixButtonPressed += () => { try { _table?.Button(null); } catch (Exception ex) { Log.Warn(Tag, $"Button error: {ex.Message}"); } };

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

            var missing = permList.Where(p => CheckSelfPermission(p) != Permission.Granted).ToArray();
            Log.Info(Tag, $"BLE init: SdkInt={(int)Build.VERSION.SdkInt}, missingPerms=[{string.Join(",", missing)}]");
            if (missing.Length == 0) _board.StartScan();
            else RequestPermissions(missing, BtPermRequest);

            // BLE watchdog: if the DropMix board is powered on later or a TV scan stops, restart scanning automatically
            if (_appCts != null)
            {
                var bct = _appCts.Token;
                _ = Task.Run(async () =>
                {
                    while (!bct.IsCancellationRequested)
                    {
                        try
                        {
                            // Wait 35s between retries so we never hit Android's 5-scans-per-30s BLE throttle
                            await Task.Delay(35000, bct);
                            if (_board != null && !_board.IsConnected)
                            {
                                bool permsOk = Build.VERSION.SdkInt >= BuildVersionCodes.S
                                    ? CheckSelfPermission(global::Android.Manifest.Permission.BluetoothScan) == Permission.Granted
                                      && CheckSelfPermission(global::Android.Manifest.Permission.BluetoothConnect) == Permission.Granted
                                    : CheckSelfPermission(global::Android.Manifest.Permission.AccessFineLocation) == Permission.Granted;
                                if (permsOk && _boardStatus.State != "connecting")
                                {
                                    Log.Info(Tag, $"BLE watchdog: board state={_boardStatus.State}, re-triggering StartScan()");
                                    RunOnUiThread(() => _board?.StartScan());
                                }
                            }
                        }
                        catch (global::System.OperationCanceledException) { break; }
                        catch { }
                    }
                }, bct);
            }
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"BLE init skipped on this TV device: {ex.Message}");
            _boardStatus.State = "unavailable";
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
        if (added) _ = Task.Delay(2100).ContinueWith(_ => { try { Refresh(); } catch { } });
    }

    private void StartBackgroundLoops(CancellationToken ct)
    {
        _ = Task.Run(async () =>
        {
            string lastMixState = "";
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
                            _director.TempoCreep = _table.Mode.Id != "freestyle" && !playing;
                            _director.PinMaster = playing;
                            _director.SlotFxEnabled = _table.Mode.Id != "freestyle";
                            _server?.RestoreMixVolumesIfNeeded();
                            if (_table.Mode.Id != "lanes") _director.Finale = false;
                            var (inGame, progress) = _table.Crowd();
                            _director.SetGame(_table.Mode.Id, inGame, progress);
                            _director.Tick();
                            _table.MusicBpm = _mix.PlayBpm;

                            var now = JsonSerializer.Serialize(_director.State());
                            if (now != lastMixState) { lastMixState = now; _table.Touch(); }
                        }
                        _walkthrough?.Tick();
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

    private void RunAudioLoop(MixEngine mix, CancellationToken ct)
    {
        try { global::Android.OS.Process.SetThreadPriority(global::Android.OS.ThreadPriority.UrgentAudio); } catch { }

        const int srcFrames = 1024;
        const int srcSamples = srcFrames * 2;
        int outRate = mix.SampleRate * 2; // 24 kHz -> 48 kHz native HDMI output
        const int outFrames = srcFrames * 2;
        const int outSamples = outFrames * 2;

        int minBytes = AudioTrack.GetMinBufferSize(outRate, ChannelOut.Stereo, global::Android.Media.Encoding.Pcm16bit);
        if (minBytes <= 0) minBytes = outSamples * sizeof(short) * 4;
        // Generous ~250ms HDMI buffer so audio NEVER glitches or underruns during card stem rendering
        int bufBytes = Math.Max(minBytes * 4, outSamples * sizeof(short) * 6);

        var attrs = new AudioAttributes.Builder()
            .SetUsage(AudioUsageKind.Media)!
            .SetContentType(AudioContentType.Music)!
            .Build()!;
        var format = new AudioFormat.Builder()
            .SetSampleRate(outRate)!
            .SetChannelMask(ChannelOut.Stereo)!
            .SetEncoding(global::Android.Media.Encoding.Pcm16bit)!
            .Build()!;

        AudioTrack track;
        try
        {
            track = new AudioTrack.Builder()
                .SetAudioAttributes(attrs)!
                .SetAudioFormat(format)!
                .SetBufferSizeInBytes(bufBytes)!
                .SetTransferMode(AudioTrackMode.Stream)!
                .Build()!;
        }
        catch (Exception ex)
        {
            Log.Error(Tag, $"AudioTrack.Builder failed ({outRate} Hz, buf={bufBytes}): {ex}");
            return;
        }

        Log.Info(Tag, $"TV AudioTrack created: state={track.State}, mix={mix.SampleRate} Hz -> HDMI={track.SampleRate} Hz, bufBytes={bufBytes} (min={minBytes})");
        if (track.State != AudioTrackState.Initialized)
        {
            Log.Error(Tag, $"AudioTrack failed to initialize (state={track.State})");
            try { track.Release(); } catch { }
            return;
        }

        lock (_audioLock) _audioTrack = track;
        mix.OutputLatency = (double)bufBytes / (outRate * sizeof(short) * 2);
        if (!_audioPaused)
        {
            track.Play();
            Log.Info(Tag, $"TV AudioTrack playing: playState={track.PlayState}");
        }

        var floatBuf = new float[srcSamples];
        var pcmBuf = new short[outSamples];
        float prevL = 0f, prevR = 0f;

        try
        {
            while (!ct.IsCancellationRequested)
            {
                if (_audioPaused)
                {
                    Thread.Sleep(30);
                    continue;
                }
                try
                {
                    mix.Read(floatBuf, 0, srcSamples);
                    // Zero-allocation 2x linear upsample (24 kHz -> 48 kHz HDMI)
                    for (int f = 0; f < srcFrames; f++)
                    {
                        float curL = floatBuf[f * 2];
                        float curR = floatBuf[f * 2 + 1];
                        float midL = 0.5f * (prevL + curL);
                        float midR = 0.5f * (prevR + curR);
                        int oi = f * 4;
                        pcmBuf[oi]     = (short)(Math.Clamp(midL, -1f, 1f) * short.MaxValue);
                        pcmBuf[oi + 1] = (short)(Math.Clamp(midR, -1f, 1f) * short.MaxValue);
                        pcmBuf[oi + 2] = (short)(Math.Clamp(curL, -1f, 1f) * short.MaxValue);
                        pcmBuf[oi + 3] = (short)(Math.Clamp(curR, -1f, 1f) * short.MaxValue);
                        prevL = curL;
                        prevR = curR;
                    }
                    if (_audioPaused || ct.IsCancellationRequested) continue;
                    int written = track.Write(pcmBuf, 0, outSamples, WriteMode.Blocking);
                    if (written < 0)
                    {
                        Log.Warn(Tag, $"AudioTrack.Write returned {written}");
                        Thread.Sleep(30);
                    }
                }
                catch (global::System.OperationCanceledException) { break; }
                catch (ObjectDisposedException) { break; }
                catch (Exception ex)
                {
                    Log.Warn(Tag, $"Audio loop error: {ex.Message}");
                    Thread.Sleep(30);
                }
            }
        }
        finally
        {
            StopAndReleaseAudioImmediate();
        }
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

    private void InitWebView()
    {
        _webView = new WebView(this);
        _webView.SetBackgroundColor(Color.Black);
        _webView.SetLayerType(LayerType.Hardware, null);
        _webView.OverScrollMode = OverScrollMode.Never;
        _webView.Focusable = true;
        _webView.FocusableInTouchMode = true;

        var s = _webView.Settings;
        s.JavaScriptEnabled = true;
        s.DomStorageEnabled = true;
        s.MediaPlaybackRequiresUserGesture = false;
        s.AllowFileAccess = true;
        s.AllowFileAccessFromFileURLs = true;
        s.AllowUniversalAccessFromFileURLs = true;
        s.MixedContentMode = MixedContentHandling.AlwaysAllow;
        s.BuiltInZoomControls = false;
        s.DisplayZoomControls = false;
        s.UseWideViewPort = true;
        s.LoadWithOverviewMode = true;

        _webView.AddJavascriptInterface(new TvJsBridge(this), "OMTv");
        _webView.AddJavascriptInterface(new TvNativeStub(this), "OMNative");
        _webView.SetWebViewClient(new TvWebViewClient(this));
        _webView.SetWebChromeClient(new WebChromeClient());

        SetContentView(_webView);
        _webView.RequestFocus();
        OpenTvStage();
    }

    internal string GetLocalVuString()
    {
        if (!_standaloneReady || _vu == null) return "";
        try
        {
            var lv = _vu.NowLevels();
            return string.Create(CultureInfo.InvariantCulture, $"{lv[0]:0.000},{lv[1]:0.000},{lv[2]:0.000},{lv[3]:0.000},{lv[4]:0.000}");
        }
        catch { return ""; }
    }

    internal void ClearCompanionAudioMirror()
    {
        lock (_mirrorLock)
        {
            if (!_mirrorActive) return;
            _mirrorActive = false;
            _mirrorAudible = false;
            _mirrorTempo = 0;
            _mirrorKey = null;
            _mirrorMinor = null;
            _mirrorMuted = false;
            if (_table != null)
            {
                for (int i = 0; i < 5; i++)
                {
                    if (_mirrorCids[i] != null)
                    {
                        int guard = 0;
                        while (_table.Top(i) is Card top && guard++ < 16)
                            _table.BoardCard(i, top, false);
                        _mirrorCids[i] = null;
                    }
                }
            }
            else
            {
                Array.Clear(_mirrorCids);
            }
            _server?.ReapplyAudioSettings();
        }
    }

    internal void SyncCompanionAudioMirror(string? statusJson)
    {
        if (!_standaloneReady || _db == null || _table == null || _director == null || _mix == null) return;
        if (string.IsNullOrWhiteSpace(statusJson)) { ClearCompanionAudioMirror(); return; }
        try
        {
            using var doc = JsonDocument.Parse(statusJson);
            var root = doc.RootElement;
            bool wantTvAudio = root.TryGetProperty("tvAudioOutput", out var tva) && tva.ValueKind == JsonValueKind.True;

            lock (_mirrorLock)
            {
                bool justTurnedAudible = wantTvAudio && !_mirrorAudible;
                _mirrorActive = true;
                _mirrorAudible = wantTvAudio;

                // Ensure TV local engine is in Freestyle so pre-warmed mirrored cards stay ready with zero mode blocks
                if (_table.Mode.Id != "freestyle")
                    _table.SetMode("freestyle", new Dictionary<string, string>());

                // Keep TV silent while pre-warming in background, and unmute instantaneously when TV Audio is toggled ON!
                bool hostMuted = root.TryGetProperty("mix", out var mixMuteEl) && mixMuteEl.ValueKind == JsonValueKind.Object
                    && mixMuteEl.TryGetProperty("muted", out var mEl0) && mEl0.ValueKind == JsonValueKind.True;
                _mirrorMuted = hostMuted;
                _mix.MusicGain = (wantTvAudio && !hostMuted) ? 1f : 0f;
                _director.SfxGain = 0.0;
                _director.CrowdGain = 0.0;

                if (root.TryGetProperty("slots", out var sArr) && sArr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var s in sArr.EnumerateArray())
                    {
                        int pad = s.TryGetProperty("pad", out var pe) ? pe.GetInt32() : -1;
                        if (pad is < 0 or > 4) continue;
                        bool hasCard = s.TryGetProperty("hasCard", out var hc) && hc.ValueKind == JsonValueKind.True;

                        // Pick tvPlayCid (for custom cards, Phone supplies ogCid so TV plays the official OG card!)
                        string? playCid = null;
                        if (hasCard)
                        {
                            if (s.TryGetProperty("tvPlayCid", out var tpc) && tpc.ValueKind == JsonValueKind.String)
                                playCid = tpc.GetString();
                            if (string.IsNullOrEmpty(playCid) && s.TryGetProperty("ogCid", out var ogc) && ogc.ValueKind == JsonValueKind.String)
                                playCid = ogc.GetString();
                            if (string.IsNullOrEmpty(playCid) && s.TryGetProperty("cid", out var cc) && cc.ValueKind == JsonValueKind.String)
                                playCid = cc.GetString();
                        }

                        if (hasCard && !string.IsNullOrEmpty(playCid))
                        {
                            if (!string.Equals(_mirrorCids[pad], playCid, StringComparison.OrdinalIgnoreCase))
                            {
                                var card = _db.ResolveCid(playCid);
                                if (card == null && s.TryGetProperty("ogCid", out var ogFallback) && ogFallback.ValueKind == JsonValueKind.String)
                                    card = _db.ResolveCid(ogFallback.GetString() ?? "");

                                int guard = 0;
                                while (_table.Top(pad) is Card oldTop && guard++ < 16)
                                    _table.BoardCard(pad, oldTop, false);

                                if (card != null)
                                {
                                    _table.BoardCard(pad, card, true);
                                    _mirrorCids[pad] = playCid;
                                }
                                else
                                {
                                    _mirrorCids[pad] = null;
                                }
                            }

                            // Mirror per-slot / dual-wild stem volumes cleanly
                            bool isDual = s.TryGetProperty("isDualWild", out var dw) && dw.ValueKind == JsonValueKind.True;
                            if (isDual && s.TryGetProperty("partVols", out var pv) && pv.ValueKind == JsonValueKind.Array)
                            {
                                int pi = 0;
                                foreach (var vEl in pv.EnumerateArray())
                                {
                                    if (pi < 2 && vEl.ValueKind == JsonValueKind.Number)
                                        _director.SetSlotPartVolume(pad, pi, Math.Clamp(vEl.GetDouble(), 0.0, 1.0));
                                    pi++;
                                }
                            }
                            else if (s.TryGetProperty("vol", out var vEl) && vEl.ValueKind == JsonValueKind.Number)
                            {
                                _director.SetSlotVolume(pad, Math.Clamp(vEl.GetDouble(), 0.0, 1.0));
                            }
                        }
                        else if (_mirrorCids[pad] != null)
                        {
                            int guard = 0;
                            while (_table.Top(pad) is Card oldTop && guard++ < 16)
                                _table.BoardCard(pad, oldTop, false);
                            _mirrorCids[pad] = null;
                        }
                    }
                }

                // Mirror master tempo / key AND beat-lock the exact playback position for seamless mid-song handoff!
                if (root.TryGetProperty("mix", out var mixEl) && mixEl.ValueKind == JsonValueKind.Object)
                {
                    double bpm = _mirrorTempo > 0 ? _mirrorTempo : _mix.PlayBpm;
                    if (mixEl.TryGetProperty("tempo", out var tEl) && tEl.ValueKind == JsonValueKind.Number)
                    {
                        double b = tEl.GetDouble();
                        if (b >= 50 && b <= 220)
                        {
                            bpm = b;
                            if (Math.Abs(b - _mirrorTempo) >= 1.0)
                            {
                                _mirrorTempo = b;
                                _director.SetTempo(b);
                            }
                        }
                    }
                    string? keyStr = mixEl.TryGetProperty("key", out var kEl) && kEl.ValueKind == JsonValueKind.String ? kEl.GetString() : null;
                    bool? minor = mixEl.TryGetProperty("minor", out var mnEl) && mnEl.ValueKind is JsonValueKind.True or JsonValueKind.False
                        ? mnEl.GetBoolean()
                        : null;
                    if (!string.IsNullOrEmpty(keyStr) && (keyStr != _mirrorKey || minor != _mirrorMinor))
                    {
                        _mirrorKey = keyStr;
                        _mirrorMinor = minor;
                        if (Enum.TryParse<MusicKey>(keyStr.Replace("♯", "Sharp").Replace("♭", "Flat").Replace("#", "Sharp"), true, out var mk))
                            _mix.SetMaster(bpm, (int)mk, minor);
                    }
                    if (mixEl.TryGetProperty("beat", out var beatEl) && beatEl.ValueKind == JsonValueKind.Number)
                    {
                        double hostBeat = beatEl.GetDouble();
                        if (hostBeat >= 0)
                        {
                            // Lead slightly by ~120ms to compensate for TV's HDMI output buffer latency
                            double targetBeat = hostBeat + 0.12 * (bpm / 60.0);
                            double drift = Math.Abs(targetBeat - _mix.BeatPosition);
                            if (justTurnedAudible || (!wantTvAudio && drift > 0.25) || drift > 0.65)
                                _mix.SyncBeat(targetBeat);
                        }
                    }
                }
            }
        }
        catch (Exception ex)
        {
            Log.Warn(Tag, $"SyncCompanionAudioMirror error: {ex.Message}");
        }
    }

    internal void OpenTvStage()
    {
        RunOnUiThread(() =>
        {
            _webView?.LoadUrl(StageUrl);
        });
    }

    internal void OpenFullUi(string? hostOverride)
    {
        RunOnUiThread(() =>
        {
            string? target = null;
            if (!string.IsNullOrWhiteSpace(hostOverride))
            {
                var h = hostOverride.Trim();
                if (!h.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !h.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                    h = "http://" + h;
                target = h.TrimEnd('/') + "/table.html";
            }
            else if (_standaloneReady)
            {
                target = $"http://127.0.0.1:{AndroidLocalServer.Port}/table.html";
            }
            else
            {
                var phone = GetPhoneHost();
                if (!string.IsNullOrWhiteSpace(phone))
                    target = $"http://{phone}/table.html";
            }

            if (target == null) return;
            _webView?.LoadUrl(target);
        });
    }

    internal string GetLanIp()
    {
        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up) continue;
                if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                var props = ni.GetIPProperties();
                foreach (var ua in props.UnicastAddresses)
                {
                    if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    var ip = ua.Address.ToString();
                    if (ip.StartsWith("127.") || ip.StartsWith("169.254.")) continue;
                    return ip;
                }
            }
        }
        catch { }
        return "127.0.0.1";
    }

    internal string GetPhoneHost()
    {
        var prefs = GetSharedPreferences(PrefsName, FileCreationMode.Private);
        return prefs?.GetString(PrefPhoneHost, "") ?? "";
    }

    internal void SetPhoneHost(string host)
    {
        var clean = (host ?? "").Trim().Replace("http://", "", StringComparison.OrdinalIgnoreCase).Replace("https://", "", StringComparison.OrdinalIgnoreCase).TrimEnd('/');
        if (!string.IsNullOrEmpty(clean) && !clean.Contains(':')) clean += ":5050";
        GetSharedPreferences(PrefsName, FileCreationMode.Private)?.Edit()?.PutString(PrefPhoneHost, clean)?.Apply();
    }

    internal string GetPreferredMode()
    {
        var prefs = GetSharedPreferences(PrefsName, FileCreationMode.Private);
        var saved = prefs?.GetString(PrefMode, "") ?? "";
        if (saved == "standalone" && _standaloneReady) return "standalone";
        if (saved == "companion") return "companion";
        return _standaloneReady ? "standalone" : "companion";
    }

    internal void SetPreferredMode(string mode)
    {
        var clean = mode == "standalone" ? "standalone" : "companion";
        GetSharedPreferences(PrefsName, FileCreationMode.Private)?.Edit()?.PutString(PrefMode, clean)?.Apply();
    }

    internal string GetBootInfoJson()
    {
        string lanIp = GetLanIp();
        var obj = new
        {
            standaloneReady = _standaloneReady,
            preferredMode = GetPreferredMode(),
            phoneHost = GetPhoneHost(),
            localUrl = $"http://127.0.0.1:{AndroidLocalServer.Port}",
            lanUrl = $"http://{lanIp}:{AndroidLocalServer.Port}",
            lanIp,
            boardState = _boardStatus.State,
            boardName = _boardStatus.Name ?? "",
            boardBattery = _boardStatus.Battery,
            contentPath = _appContentDir,
        };
        return JsonSerializer.Serialize(obj);
    }

    private async Task<bool> ProbeOpenMixHostAsync(string host)
    {
        try
        {
            using var cts = new CancellationTokenSource(1200);
            using var resp = await SharedHttp.GetAsync($"http://{host}/api/wear/status", cts.Token);
            if (!resp.IsSuccessStatusCode) return false;
            var txt = await resp.Content.ReadAsStringAsync(cts.Token);
            return txt.Contains("\"slots\"", StringComparison.Ordinal);
        }
        catch { return false; }
    }

    internal void DiscoverPhoneAsync()
    {
        var myIp = GetLanIp();
        var savedHost = GetPhoneHost();
        _ = Task.Run(async () =>
        {
            string? foundHost = null;

            // 1. Fast path: verify saved phone host first
            if (!string.IsNullOrWhiteSpace(savedHost) && !savedHost.StartsWith(myIp + ":", StringComparison.Ordinal))
            {
                if (await ProbeOpenMixHostAsync(savedHost))
                    foundHost = savedHost;
            }

            // 2. UDP discovery to BOTH directed subnet broadcast (<a.b.c>.255) AND 255.255.255.255
            if (foundHost == null)
            {
                try
                {
                    using var udp = new UdpClient(0) { EnableBroadcast = true };
                    var payload = TextEncoding.UTF8.GetBytes("OPENMIX_DISCOVER");
                    var targets = new List<IPEndPoint> { new(IPAddress.Broadcast, AndroidLocalServer.DiscoveryPort) };
                    var parts = myIp.Split('.');
                    if (parts.Length == 4 && IPAddress.TryParse($"{parts[0]}.{parts[1]}.{parts[2]}.255", out var subIp))
                        targets.Insert(0, new IPEndPoint(subIp, AndroidLocalServer.DiscoveryPort));

                    for (int attempt = 0; attempt < 2 && foundHost == null; attempt++)
                    {
                        foreach (var ep in targets)
                        {
                            try { await udp.SendAsync(payload, payload.Length, ep); } catch { }
                        }

                        var deadline = DateTime.UtcNow.AddMilliseconds(700);
                        while (DateTime.UtcNow < deadline && foundHost == null)
                        {
                            try
                            {
                                var recvTask = udp.ReceiveAsync();
                                var done = await Task.WhenAny(recvTask, Task.Delay(200));
                                if (done != recvTask) continue;
                                var res = await recvTask;
                                var msg = TextEncoding.UTF8.GetString(res.Buffer).Trim();
                                var remoteIp = res.RemoteEndPoint.Address.ToString();
                                if (remoteIp == myIp || remoteIp == "127.0.0.1") continue;
                                if (msg.StartsWith("{", StringComparison.Ordinal))
                                {
                                    try
                                    {
                                        using var doc = JsonDocument.Parse(msg);
                                        if (doc.RootElement.TryGetProperty("ip", out var ipEl))
                                        {
                                            var ip = ipEl.GetString() ?? remoteIp;
                                            if (ip == myIp || ip == "127.0.0.1") continue;
                                            int port = doc.RootElement.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : AndroidLocalServer.Port;
                                            foundHost = $"{ip}:{port}";
                                            Log.Info(Tag, $"Discovered OpenMix host via UDP JSON: {foundHost}");
                                        }
                                    }
                                    catch { }
                                }
                                else if (msg.StartsWith("OPENMIX_HERE:", StringComparison.OrdinalIgnoreCase))
                                {
                                    var port = msg["OPENMIX_HERE:".Length..].Trim();
                                    if (string.IsNullOrEmpty(port)) port = "5050";
                                    foundHost = $"{remoteIp}:{port}";
                                    Log.Info(Tag, $"Discovered OpenMix phone via UDP: {foundHost}");
                                }
                            }
                            catch { break; }
                        }
                    }
                }
                catch (Exception ex)
                {
                    Log.Warn(Tag, $"UDP discovery warning: {ex.Message}");
                }
            }

            // 3. Bulletproof fallback: parallel /24 TCP :5050 LAN sweep (works even when routers drop UDP broadcasts)
            if (foundHost == null)
            {
                var parts = myIp.Split('.');
                if (parts.Length == 4)
                {
                    string prefix = $"{parts[0]}.{parts[1]}.{parts[2]}.";
                    Log.Info(Tag, $"UDP found nothing; running fast LAN sweep on {prefix}1-254:{AndroidLocalServer.Port}...");
                    using var sweepCts = new CancellationTokenSource(2800);
                    using var gate = new SemaphoreSlim(64);
                    var tasks = new List<Task>();
                    for (int last = 1; last <= 254; last++)
                    {
                        string ip = prefix + last;
                        if (ip == myIp) continue;
                        tasks.Add(Task.Run(async () =>
                        {
                            try
                            {
                                await gate.WaitAsync(sweepCts.Token);
                                try
                                {
                                    if (foundHost != null) return;
                                    using var tcp = new TcpClient();
                                    using var connCts = CancellationTokenSource.CreateLinkedTokenSource(sweepCts.Token);
                                    connCts.CancelAfter(450);
                                    await tcp.ConnectAsync(ip, AndroidLocalServer.Port, connCts.Token);
                                    string cand = $"{ip}:{AndroidLocalServer.Port}";
                                    if (await ProbeOpenMixHostAsync(cand))
                                    {
                                        Interlocked.CompareExchange(ref foundHost, cand, null);
                                        Log.Info(Tag, $"Discovered OpenMix phone via LAN sweep: {cand}");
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
            }

            if (!string.IsNullOrEmpty(foundHost))
                SetPhoneHost(foundHost);

            var hostJson = JsonSerializer.Serialize(foundHost ?? "");
            RunOnUiThread(() =>
            {
                if (IsFinishing || IsDestroyed) return;
                try { _webView?.EvaluateJavascript($"if(window.__tvDiscovered)window.__tvDiscovered({hostJson});", null); } catch { }
            });
        });
    }

    internal void ProxyHttpAsync(string reqId, string method, string url, string? body)
    {
        _ = Task.Run(async () =>
        {
            int status = 0;
            string b64 = "";
            try
            {
                using var req = new HttpRequestMessage(
                    string.Equals(method, "POST", StringComparison.OrdinalIgnoreCase) ? HttpMethod.Post : HttpMethod.Get,
                    url);
                if (req.Method == HttpMethod.Post)
                    req.Content = new StringContent(body ?? "{}", TextEncoding.UTF8, "application/json");
                using var resp = await SharedHttp.SendAsync(req);
                status = (int)resp.StatusCode;
                var bytes = await resp.Content.ReadAsByteArrayAsync();
                b64 = Convert.ToBase64String(bytes);
            }
            catch (Exception ex)
            {
                status = 0;
                b64 = Convert.ToBase64String(TextEncoding.UTF8.GetBytes(ex.Message));
            }

            var idJson = JsonSerializer.Serialize(reqId);
            RunOnUiThread(() =>
            {
                if (IsFinishing || IsDestroyed) return;
                try { _webView?.EvaluateJavascript($"if(window.__tvHttpResult)window.__tvHttpResult({idJson},{status},'{b64}');", null); } catch { }
            });
        });
    }

    public override bool DispatchKeyEvent(KeyEvent? e)
    {
        if (e != null && _webView != null)
        {
            string? mapped = e.KeyCode switch
            {
                Keycode.DpadUp => "up",
                Keycode.DpadDown => "down",
                Keycode.DpadLeft => "left",
                Keycode.DpadRight => "right",
                Keycode.DpadCenter or Keycode.Enter or Keycode.NumpadEnter or Keycode.ButtonA => "ok",
                Keycode.Back or Keycode.Escape or Keycode.ButtonB => "back",
                Keycode.MediaPlayPause or Keycode.MediaPlay or Keycode.MediaPause or Keycode.Space => "playpause",
                Keycode.MediaFastForward or Keycode.MediaNext or Keycode.ChannelUp or Keycode.PageUp => "next",
                Keycode.MediaRewind or Keycode.MediaPrevious or Keycode.ChannelDown or Keycode.PageDown => "prev",
                Keycode.Menu or Keycode.Info or Keycode.Guide or Keycode.ButtonY => "menu",
                _ => null
            };

            if (mapped != null)
            {
                if (e.Action == KeyEventActions.Down)
                {
                    // Prevent accidental double-firing on OK / Back / Menu / PlayPause when TV remote button is held
                    bool noRepeat = mapped is "ok" or "back" or "menu" or "playpause";
                    if ((!noRepeat || e.RepeatCount == 0) && !IsFinishing && !IsDestroyed)
                    {
                        try { _webView.EvaluateJavascript($"if(window.__tvKey)window.__tvKey('{mapped}');", null); } catch { }
                    }
                }
                // Consume both Down and Up for handled TV remote keys so WebView doesn't double-fire clicks
                return true;
            }
        }
        return base.DispatchKeyEvent(e);
    }

    protected override void OnResume()
    {
        base.OnResume();
        ApplyImmersiveUi();
        ResumeAudio();
    }

    protected override void OnPause()
    {
        PauseAudioImmediate();
        base.OnPause();
    }

    protected override void OnStop()
    {
        PauseAudioImmediate();
        base.OnStop();
    }

    public override void OnTrimMemory(TrimMemory level)
    {
        base.OnTrimMemory(level);
        if (level >= TrimMemory.RunningLow)
        {
            try { GC.Collect(GC.MaxGeneration, GCCollectionMode.Optimized, blocking: false); } catch { }
        }
    }

    protected override void OnDestroy()
    {
        ShutdownStandaloneEngine();
        try { _webView?.Destroy(); } catch { }
        _webView = null;
        base.OnDestroy();
    }

    public override void OnRequestPermissionsResult(int requestCode, string[] permissions, Permission[] grantResults)
    {
        base.OnRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == BtPermRequest)
        {
            bool ok = Build.VERSION.SdkInt >= BuildVersionCodes.S
                ? CheckSelfPermission(global::Android.Manifest.Permission.BluetoothScan) == Permission.Granted
                  && CheckSelfPermission(global::Android.Manifest.Permission.BluetoothConnect) == Permission.Granted
                : CheckSelfPermission(global::Android.Manifest.Permission.AccessFineLocation) == Permission.Granted;
            if (ok) _board?.StartScan();
        }
    }

    private void ApplyImmersiveUi()
    {
        try
        {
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

    internal void InjectDpadScript(WebView? view, string? url)
    {
        if (view == null || string.IsNullOrEmpty(url)) return;
        if (url.Contains("/table.html", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrEmpty(_cachedDpadJs))
        {
            view.EvaluateJavascript(_cachedDpadJs, null);
        }
    }

    internal WebResourceResponse? TryServeLocalArtDirect(string? url)
    {
        if (!_standaloneReady || string.IsNullOrEmpty(_root) || string.IsNullOrEmpty(url)) return null;
        try
        {
            if (!url.StartsWith($"http://127.0.0.1:{AndroidLocalServer.Port}/art/", StringComparison.OrdinalIgnoreCase))
                return null;
            var rawName = url[($"http://127.0.0.1:{AndroidLocalServer.Port}/art/").Length..];
            int q = rawName.IndexOf('?');
            if (q >= 0) rawName = rawName[..q];
            var decoded = Uri.UnescapeDataString(rawName);
            var fileName = IOPath.GetFileName(decoded);
            if (string.IsNullOrEmpty(fileName)) return null;

            string? path = null;
            string mime = "image/jpeg";
            if (fileName.StartsWith("custom_", StringComparison.OrdinalIgnoreCase))
            {
                var cp = IOPath.Combine(_root, "data", "custom_art", fileName);
                if (File.Exists(cp))
                {
                    path = cp;
                    mime = IOPath.GetExtension(fileName).ToLowerInvariant() switch { ".png" => "image/png", ".webp" => "image/webp", _ => "image/jpeg" };
                }
            }
            if (path == null)
            {
                var safe = IOPath.GetFileNameWithoutExtension(fileName);
                var hdJpg = IOPath.Combine(_root, "cardassets", "card_hd", safe + ".jpg");
                var hdPng = IOPath.Combine(_root, "cardassets", "card_hd", safe + ".png");
                var hdWebp = IOPath.Combine(_root, "cardassets", "card_hd", safe + ".webp");
                var jpg = IOPath.Combine(_root, "cardassets", "card_thumb", safe + ".jpg");
                var png = IOPath.Combine(_root, "assets_raw", "cards", safe + ".png");
                if (File.Exists(hdJpg)) { path = hdJpg; mime = "image/jpeg"; }
                else if (File.Exists(hdPng)) { path = hdPng; mime = "image/png"; }
                else if (File.Exists(hdWebp)) { path = hdWebp; mime = "image/webp"; }
                else if (File.Exists(jpg)) { path = jpg; mime = "image/jpeg"; }
                else if (File.Exists(png)) { path = png; mime = "image/png"; }
            }
            if (path == null) return null;
            var headers = new Dictionary<string, string>
            {
                ["Cache-Control"] = "no-cache",
                ["Access-Control-Allow-Origin"] = "*"
            };
            return new WebResourceResponse(mime, null, 200, "OK", headers, File.OpenRead(path));
        }
        catch
        {
            return null;
        }
    }

    private sealed class TvWebViewClient : WebViewClient
    {
        private readonly MainActivity _owner;
        public TvWebViewClient(MainActivity owner) => _owner = owner;

        public override WebResourceResponse? ShouldInterceptRequest(WebView? view, IWebResourceRequest? request)
        {
            var direct = _owner.TryServeLocalArtDirect(request?.Url?.ToString());
            if (direct != null) return direct;
            return base.ShouldInterceptRequest(view, request);
        }

        public override void OnPageFinished(WebView? view, string? url)
        {
            base.OnPageFinished(view, url);
            _owner.InjectDpadScript(view, url);
        }
    }

    private sealed class TvJsBridge : Java.Lang.Object
    {
        private readonly MainActivity _act;
        public TvJsBridge(MainActivity act) => _act = act;

        [JavascriptInterface]
        [Export("getBootInfo")]
        public string GetBootInfo() { try { return _act.GetBootInfoJson(); } catch { return "{}"; } }

        [JavascriptInterface]
        [Export("getLocalStatus")]
        public string GetLocalStatus()
        {
            try { return _act._standaloneReady && _act._server != null ? _act._server.GetWearStatusJson() : ""; }
            catch { return ""; }
        }

        [JavascriptInterface]
        [Export("getLocalLibrary")]
        public string GetLocalLibrary()
        {
            try { return _act._standaloneReady && _act._server != null ? _act._server.GetWearLibraryJson() : ""; }
            catch { return ""; }
        }

        [JavascriptInterface]
        [Export("getLocalVu")]
        public string GetLocalVu()
        {
            try { return _act.GetLocalVuString(); }
            catch { return ""; }
        }

        [JavascriptInterface]
        [Export("syncCompanionAudio")]
        public void SyncCompanionAudio(string? statusJson)
        {
            try { _act.SyncCompanionAudioMirror(statusJson); }
            catch { }
        }

        [JavascriptInterface]
        [Export("clearCompanionAudio")]
        public void ClearCompanionAudio()
        {
            try { _act.ClearCompanionAudioMirror(); }
            catch { }
        }

        [JavascriptInterface]
        [Export("discoverPhone")]
        public void DiscoverPhone() => _act.DiscoverPhoneAsync();

        [JavascriptInterface]
        [Export("httpRequest")]
        public void HttpRequest(string reqId, string method, string url, string? body) => _act.ProxyHttpAsync(reqId, method, url, body);

        [JavascriptInterface]
        [Export("setPhoneHost")]
        public void SetPhoneHost(string host) => _act.SetPhoneHost(host);

        [JavascriptInterface]
        [Export("setPreferredMode")]
        public void SetPreferredMode(string mode) => _act.SetPreferredMode(mode);

        [JavascriptInterface]
        [Export("openFullUi")]
        public void OpenFullUi(string? hostOverride) => _act.OpenFullUi(hostOverride);

        [JavascriptInterface]
        [Export("openTvStage")]
        public void OpenTvStage() => _act.OpenTvStage();

        [JavascriptInterface]
        [Export("retryBoard")]
        public void RetryBoard() => _act.RetryBoardScan();

        [JavascriptInterface]
        [Export("refreshContent")]
        public bool RefreshContent() => _act.TryStartStandaloneEngine();

        [JavascriptInterface]
        [Export("exitApp")]
        public void ExitApp() => _act.RunOnUiThread(() => _act.Finish());
    }

    private sealed class TvNativeStub : Java.Lang.Object
    {
        private readonly MainActivity _act;
        public TvNativeStub(MainActivity act) => _act = act;

        [JavascriptInterface]
        [Export("vibrate")]
        public void Vibrate(string? kind) { }

        [JavascriptInterface]
        [Export("setHaptics")]
        public void SetHaptics(bool on) { }

        [JavascriptInterface]
        [Export("setKeepScreenOn")]
        public void SetKeepScreenOn(bool on) => _act.RunOnUiThread(() =>
        {
            if (on) _act.Window?.AddFlags(WindowManagerFlags.KeepScreenOn);
            else _act.Window?.ClearFlags(WindowManagerFlags.KeepScreenOn);
        });

        [JavascriptInterface]
        [Export("setBatteryNotif")]
        public void SetBatteryNotif(bool on) { }

        [JavascriptInterface]
        [Export("canPostLiveUpdates")]
        public bool CanPostLiveUpdates() => false;

        [JavascriptInterface]
        [Export("openLiveNotifSettings")]
        public void OpenLiveNotifSettings() { }
    }
}
