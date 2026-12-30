// OpenMix host: runs the shared table, plays the mix, optionally drives a DropMix board, and serves
// the phone web app on the local network. Game content is imported from the user's own copy of the game
// (see OpenMix.Importer) into %LOCALAPPDATA%\OpenMix\content, or passed with --content.
//
//   dotnet run --project src/OpenMix.Host -- [--port 5080] [--board] [--no-audio] [--hand 5]
//                                            [--grace 15] [--content <dir>]
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.Channels;
using OpenMix.Audio;
using OpenMix.Board;
using OpenMix.Cards;
using OpenMix.Game;

if (args.Length > 0 && args[0] == "--import") { Environment.ExitCode = ImportCli.Run(args[1..]); return; }
var opt = Options.Parse(args);
string? foundRoot = opt.Root ?? TryFindContentRoot();
if (foundRoot == null)
{   // first run: no imported content yet -> the setup screen (import from the user's own APK + OBB), then restart
    await SetupMode.RunAsync(opt.Port, opt.NoWindow, args, (url, life) => RunTableWindow(url, life));
    return;
}
string root = foundRoot;
if (!opt.NoWindow)
{
    // app mode has no console window: keep the log in data/logs (overwritten each launch)
    var logDir = Path.Combine(root, "data", "logs"); Directory.CreateDirectory(logDir);
    var log = new StreamWriter(Path.Combine(logDir, "openmix.log"), append: false) { AutoFlush = true };
    Console.SetOut(log); Console.SetError(log);
}
try { var probe = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, opt.Port); probe.Start(); probe.Stop(); }
catch (System.Net.Sockets.SocketException)
{
    Console.WriteLine($"OpenMix is already running on port {opt.Port}; not starting a second copy.");
    return;
}
string cardsCsv = Path.Combine(root, "data", "cards.csv");
// Card images imported for the cards the user owns (OpenMix.Importer.CardAssets)
string hdDir = Path.Combine(root, "cardassets", "card_hd");         // 2048px AI HD (Collection zoom & Screensaver ONLY)
string thumbDir = Path.Combine(root, "cardassets", "card_thumb");   // 384px JPEG (default everywhere else)
string pngDir = Path.Combine(root, "cardassets", "card_png");       // full 1024px PNG
string audioDir = Path.Combine(root, "audio_unpacked");

var db = CardDatabase.LoadCsv(cardsCsv);
var table = new Table(db.Cards) { OrphanGrace = TimeSpan.FromSeconds(opt.GraceSeconds) };
var remaps = new OpenMix.Host.CardRemapStore(root);
var customPacks = new OpenMix.Host.CustomPackStore(root);
remaps.SetCustomPackStore(customPacks);
string customArtDir = Path.Combine(root, "custom_art");
string customAudioDir = Path.Combine(root, "custom_audio");
bool remapperOpen = false;
var nativeGamepad = new OpenMix.Host.WindowsGamepadService();
var dualSenseSpeaker = new OpenMix.Host.DualSenseSpeaker();
var discordRpc = new OpenMix.Host.DiscordRpcService();
var onlineRoom = new OpenMix.Host.OnlineRoomService();

// PC-only Custom Song-to-Card Studio persistence (data/custom_cards.json)
string customCardsFile = Path.Combine(root, "data", "custom_cards.json");
var customStudioCards = new List<CustomStudioCardRecord>();
var customStudioLock = new object();
Card BuildStudioCard(CustomStudioCardRecord r)
{
    var ct = Enum.TryParse<CardType>(r.Type, true, out var pt) && pt != CardType.Invalid ? pt : CardType.Lead;
    var mk = Enum.TryParse<MusicKey>(r.Key, true, out var pk) ? pk : MusicKey.C;
    var mm = Enum.TryParse<MusicMode>(r.Mode, true, out var pm) ? pm : MusicMode.Minor;
    var audioPath = Path.Combine(customAudioDir, Path.GetFileName(r.AudioFile));
    return new Card
    {
        Cid = r.Cid,
        SourceCid = r.Cid,
        Cti = 0,
        Name = r.Name,
        Artist = r.Artist,
        Type = ct,
        Rarity = r.Power >= 3 ? CardRarity.Legendary : (r.Power == 2 ? CardRarity.Rare : CardRarity.Common),
        Key = mk,
        Mode = mm,
        Tempo = Math.Clamp(r.Bpm, 60f, 220f),
        Power = Math.Clamp(r.Power, 1, 3),
        Instruments = string.IsNullOrWhiteSpace(r.Instrument) ? Array.Empty<string>() : new[] { r.Instrument },
        AudioId = audioPath,
        ImageName = r.ImageFile,
        Icon = "custom_studio",
        NumBars = r.NumBars > 0 ? r.NumBars : 8,
        Genres = new[] { "CUSTOM STUDIO" },
        Year = DateTime.Now.Year.ToString(),
    };
}
try
{
    if (File.Exists(customCardsFile))
    {
        var loaded = JsonSerializer.Deserialize<CustomStudioCardRecord[]>(File.ReadAllText(customCardsFile),
            new JsonSerializerOptions(JsonSerializerDefaults.Web)) ?? Array.Empty<CustomStudioCardRecord>();
        foreach (var sc in loaded)
        {
            if (string.IsNullOrWhiteSpace(sc.Cid) || string.IsNullOrWhiteSpace(sc.AudioFile)) continue;
            var audioPath = Path.Combine(customAudioDir, Path.GetFileName(sc.AudioFile));
            if (!File.Exists(audioPath)) continue;
            customStudioCards.Add(sc);
            var built = BuildStudioCard(sc);
            db.Add(built);
            table.AddCustomCard(built);
        }
    }
}
catch { }
string lanesData = Path.Combine(root, "data", "lanes");
string lanesBoard = Path.Combine(lanesData, "lanes_leaderboard.json");
string partyData = Path.Combine(root, "data", "party");
// Deck manager: which playlists the virtual deck draws from (data/decks.json; missing = all)
var decks = DeckCatalog.Load(Path.Combine(root, "data"), table.AllCards);
Loc.Load(Path.Combine(root, "data"));
GameTables.Load(Path.Combine(root, "data"));                 // the original's tables, imported at setup
GameTables.Localize = k => Loc.Get(k);
Views.Print = DeckCatalog.LoadPrintInfo(Path.Combine(root, "data"));
string decksFile = Path.Combine(root, "data", "decks.json");
if (DeckCatalog.LoadActive(decksFile) is { } savedDecks && !table.SetActiveDecks(savedDecks).Ok)
    Console.WriteLine("decks: saved selection is too small — using every deck");
table.SetMode(opt.Mode, new Dictionary<string, string> { ["hand"] = opt.Hand.ToString(), ["leaderboard"] = lanesBoard, ["partyData"] = partyData, ["lanesData"] = lanesData, ["mixgridData"] = Path.Combine(root, "data", "mixgrid") });
Views.ModeId = () => table.Mode.Id;
Console.WriteLine($"cards: {db.Count}   deck: {table.Snap().DeckCount}   mode: {table.Mode.Title}");

// ---------- audio: a mix director applies the original's tempo/key rules ----------
// the port's team decks = the team icons on table and phones (Red = Fever, Blue = Ouroboros); used for the VO names
// team deck → the announcer's name for it (vo_p1_<Name>N.wav: "theblade" → "TheBlade"); chosen on Icon Select
var voNames = Directory.Exists(Path.Combine(root, "assets_raw", "fmod", "master"))
    ? Directory.GetFiles(Path.Combine(root, "assets_raw", "fmod", "master"), "vo_p1_*.wav").Select(f => Path.GetFileNameWithoutExtension(f)[6..].TrimEnd('0', '1', '2', '3', '4', '5', '6', '7', '8', '9'))
        .Distinct().ToDictionary(n => n.ToLowerInvariant(), n => n)
    : new Dictionary<string, string>();
string TeamDeck(string side)
{
    string? id = table.Mode is ClashMode cm ? cm.TeamIcon(side == "Red" ? Side.Red : Side.Blue) : null;
    return id != null && voNames.TryGetValue(id, out var n) ? n : side == "Red" ? "Fever" : "Ouroboros";
}
MixEngine? mix = null;
LiveRecorder liveRecorder = new();
string? lastRecPath = null, lastRecName = null;
double wearVolBeforeMute = 1.0;
string activeFxName = "";
Card? lastPlayedCard = null;
MixPlayer? player = null;
MixDirector? director = null;
double[]? mixVolumesBefore = null;                  // studio levels saved while a mix plays back
VuMeters? vu = null;
var padQueue = Channel.CreateUnbounded<int>();
if (!opt.NoAudio && GameTables.Audio == null)
    Console.WriteLine($"audio: off — the game's audio settings aren't imported ({GameTables.Error}); run setup again");
else if (!opt.NoAudio)
{
    mix = new MixEngine(24000);
    liveRecorder.SampleRate = mix.SampleRate;
    mix.Recorder = liveRecorder;
    try { player = new MixPlayer(mix); player.Start(); Console.WriteLine("audio: playing on default output"); }
    catch (Exception ex) { Console.WriteLine($"audio: no output device ({ex.Message}) — mix still tracked"); }
    director = new MixDirector(mix, audioDir);
    vu = new VuMeters(mix); vu.Start(CancellationToken.None);
    var clockMix = mix;
    table.BeatClock = () => (clockMix.BeatPosition, clockMix.PlayBpm);
    director.Log += Console.WriteLine;
    var d0 = director; Views.MixState = () => d0.State();
    director.TempoCreep = table.Mode.Id is not ("freestyle" or "doubleboard");
    table.PadChanged += (pad, _) => padQueue.Writer.TryWrite(pad);
    table.Music += cmd =>
    {
        if (cmd == "freestyle_button") director.RandomTransition();
        else if (cmd == "party_round") director.RandomTransition("round_trans");
        else if (cmd == "lanes_finale") director.Finale = true;
        else if (cmd is "lanes_start" or "lanes_end") director.Finale = false;
        else if (cmd.StartsWith("sfx:")) director.PlaySfx(cmd[4..]);
        else if (cmd.StartsWith("keysfx:")) director.KeySfx(cmd[7..]);
        else if (cmd.StartsWith("score:")) director.QueueScore(int.Parse(cmd[6..]));
        else if (cmd.StartsWith("wheel_spin:")) director.WheelSpin(double.Parse(cmd[11..], System.Globalization.CultureInfo.InvariantCulture));
        else if (cmd == "wheel_up") director.WheelUp();
        else if (cmd == "wheel_down") director.WheelDown();
        else if (cmd == "wheel_stop") director.WheelStop();
        else if (cmd.StartsWith("outro:")) director.Outro(cmd[6..]);
        else if (cmd == "lobby_join") director.LobbyJoin();
        else if (cmd == "intro:clash") director.ClashIntro(TeamDeck("Red"), TeamDeck("Blue"));     // team A = side 2 (Red)
        else if (cmd.StartsWith("winvo:")) director.WinVo(TeamDeck(cmd[6..]));
        else if (cmd == "party_start") director.PartyIntro();
        else if (cmd == "lanes_start") director.PuzzleIntro();
        else if (cmd == "turnend") director.TurnEnd();
        else if (cmd.StartsWith("badge:")) { }                    // handled by the badge store (below)
        else if (cmd == "card_removed") { director.UiSfx("card_removed_scratch"); director.UiSfx("card_removed_fall"); }
        else if (cmd.StartsWith("fxdsp:"))
        {   // fxdsp:<effect>:<fx slot>:<fx cid>:<target,target>
            var f = cmd.Split(':');
            if (f.Length == 5) director.FxEffect(f[1], int.Parse(f[2]), f[3], f[4].Split(',', StringSplitOptions.RemoveEmptyEntries).Select(int.Parse));
        }
    };
    _ = Task.Run(async () =>
    {
        // one worker; it reads each slot's CURRENT card when it gets to it, so it always converges
        await foreach (int pad in padQueue.Reader.ReadAllAsync())
        {
            try { var (c, parts, sil) = table.Sounding(pad); director.OnSlot(pad, c, parts, sil); }
            catch (Exception ex) { Console.WriteLine($"audio: slot {pad + 1} failed: {ex.Message}"); }
        }
    });
    // music clock: tempo creep outside Freestyle; push mix state (tempo/key/bar) to screens
    _ = Task.Run(async () =>
    {
        string last = "";
        while (true)
        {
            await Task.Delay(100);
            try
            {
                bool playing = table.Mode.Id == "mixplay";
                director.TempoCreep = table.Mode.Id is not ("freestyle" or "doubleboard") && !playing;
                director.PinMaster = playing;
                director.SlotFxEnabled = table.Mode.Id is not ("freestyle" or "doubleboard");       // studio mode has no per-slot FX DSP
                if (!playing && mixVolumesBefore != null)
                {   // leaving mix playback: the studio levels come back (the original's audio reads the viewer's only in state 9)
                    for (int i = 0; i < mixVolumesBefore.Length; i++) director.SetSlotVolume(i, mixVolumesBefore[i]);
                    mixVolumesBefore = null;
                }
                if (table.Mode.Id != "lanes") director.Finale = false;
                var (inGame, progress) = table.Crowd();
                director.SetGame(table.Mode.Id, inGame, progress);
                director.Tick();
                table.MusicBpm = mix.PlayBpm;
                var now = JsonSerializer.Serialize(director.State());
                if (now != last) { last = now; table.Touch(); }
            }
            catch (Exception ex) { Console.WriteLine("music: " + ex.Message); }
        }
    });
}

// ---------- physical board (optional) ----------
// Scans until the board appears, polls it, and reconnects if the link drops. Status is shown on the table.
CancellationTokenSource boardCts = new();
var boardStatus = new BoardStatus { Enabled = opt.Board };
var batteryMon = new BoardBattery();
CancellationTokenSource? forceOffCts = null;
bool ignoreRssiNext = false;                                // the connect panel's retry: ignore the RSSI threshold once
bool boardManualDisconnect = false;                         // Settings -> Disconnect Board pauses auto-reconnect until user reconnects
Views.BoardState = () => boardStatus;
var boardOn = new List<(int Slot, Card Card)>();           // cards the board has reported
IReadOnlyList<Cti>[]? boardStacks = null;
var unknownCards = new Dictionary<int, Card>();            // placeholders for CTIs the database doesn't know
var unknownAt = new DateTime?[5];
bool deckBuilderOpen = false;                               // Menu_DeckBuilder: stack-only mode, cards are counted, not played
var cardContent = new CardContent(root) { Changed = () => table.Touch() };
bool claimOpen = false;                                     // Menu_CollectionClaim: stack-only too; the board's UIDs are read
var claim = new ClaimState();
BoardLights.Override = () => deckBuilderOpen || claimOpen   // CardRegistration lights: slots with cards Full, else Off; owned slots tinted
    ? new LightCue(LightScene.CardRegistration, Side.None, Enumerable.Range(0, 5).Select(i => { lock (boardOn) return boardOn.Any(x => x.Slot == i); }).ToArray(),
        Owned: claimOpen ? claim.OwnedSlots() : null)
    : null;                           // CardSlots.OnUnknownCTI: when an unknown card landed in each slot
void UnknownChanged(int slot, Card card, bool added)
{   // UnknownCardError: the slot shows an error button once it has held an unknown card for > 2 s
    if (!card.Cid.StartsWith("unknown_") || slot is < 0 or > 4) return;
    lock (unknownAt) unknownAt[slot] = added ? DateTime.UtcNow : null;
    void Refresh() { lock (unknownAt) boardStatus.UnknownSlots = Enumerable.Range(0, 5).Where(i => unknownAt[i] is DateTime t && DateTime.UtcNow - t > TimeSpan.FromSeconds(2)).ToArray(); table.Touch(); }
    Refresh();
    if (added) _ = Task.Delay(2100).ContinueWith(_ => Refresh());
}                   // tracker contents kept across a link loss
DropMixBoard? liveBoard = null; bool pausedByBoard = false;
DropMixBoard? liveBoard2 = null;
var board2Status = new BoardStatus { Enabled = false };
bool dualBoardMode = false;
double boardLedDimmer = 1.0;
bool boardAutoWake = true;
bool autoSyncProfile = true;
long settingsUpdatedUtc = 0;
long lastProfileSyncUtc = 0;
string lastProfileSyncSummary = "";
var profileSyncGate = new SemaphoreSlim(1, 1);
var boardBattHistory = new List<(long Ts, int Pct)>();
var boardBattLock = new object();
CancellationTokenSource? board2Cts = null;
void EnsureBoard2Loop()
{
    if (!opt.Board) return;
    if (!dualBoardMode)
    {
        try { board2Cts?.Cancel(); } catch { }
        board2Cts = null;
        board2Status.Enabled = false;
        board2Status.State = "off";
        return;
    }
    if (board2Cts != null && !board2Cts.IsCancellationRequested) return;
    board2Cts = CancellationTokenSource.CreateLinkedTokenSource(boardCts.Token);
    var ct2 = board2Cts.Token;
    board2Status.Enabled = true;
    _ = Task.Run(async () =>
    {
        while (!ct2.IsCancellationRequested)
        {
            await using var b2 = new DropMixBoard();
            b2.ExcludeAddress = addr => liveBoard != null && liveBoard.BluetoothAddress == addr;
            b2.NeedsUidCheck = cti => remaps.HasRemapForCti(cti);
            b2.CardChangedWithUid += (e, uid) =>
            {
                var card = remaps.Resolve(e.Cti, uid, db);
                if (card == null) return;
                int targetSlot = table.Mode.Id == "doubleboard" ? (int)e.Slot + 5 : (int)e.Slot;
                if (!deckBuilderOpen && !claimOpen && !remapperOpen) table.BoardCard(targetSlot, card, e.Added); else table.Touch();
            };
            b2.ButtonPressed += b => { if (b == BoardButton.Eq) table.Button(null); };
            b2.BatteryLevelChanged += p => { board2Status.Battery = p; table.Touch(); };
            using var link2 = CancellationTokenSource.CreateLinkedTokenSource(ct2);
            b2.Disconnected += () => { board2Status.State = "lost"; link2.Cancel(); };
            board2Status.State = "scanning";
            bool ok2;
            try { ok2 = await b2.ConnectAsync(TimeSpan.FromSeconds(15)); } catch { ok2 = false; }
            if (!ok2) { board2Status.State = "searching"; await Task.Delay(2500, ct2).ContinueWith(_ => { }); continue; }
            liveBoard2 = b2;
            board2Status.State = "connected";
            board2Status.Name = b2.DeviceName;
            board2Status.Firmware = b2.FirmwareVersion;
            try { await b2.ReadBatteryPercentAsync(); } catch { }
            var lights2 = Task.Run(async () =>
            {
                try { await new BoardLights(b2, table, mix, Path.Combine(root, "assets_raw", "meters"), slotOffset: 5).RunAsync(link2.Token); } catch { }
            });
            await b2.RunPollLoopAsync(TimeSpan.FromMilliseconds(320), link2.Token);
            liveBoard2 = null;
            if (!ct2.IsCancellationRequested) await Task.Delay(1200, ct2).ContinueWith(_ => { });
        }
    });
}
table.BoardCardCount = () => (liveBoard?.CardCount ?? boardStacks?.Sum(x => x.Count) ?? 0) + (liveBoard2?.CardCount ?? 0);
if (opt.Board)
{
    _ = Task.Run(async () =>
    {
        while (!boardCts.IsCancellationRequested)
        {
            if (boardManualDisconnect)
            {
                if (boardStatus.State != "disconnected") { boardStatus.State = "disconnected"; table.Touch(); }
                await Task.Delay(350, boardCts.Token).ContinueWith(_ => { });
                continue;
            }
            await using var board = new DropMixBoard();
            board.Log += m => Console.WriteLine($"board: {m}");
            if (opt.BoardTrace) { board.Trace = m => Console.WriteLine($"board~ {DateTime.Now:HH:mm:ss.fff} {m}"); BoardLights.Trace = board.Trace; }
            board.NeedsUidCheck = cti => remaps.HasRemapForCti(cti);
            board.CardChangedWithUid += (e, uid) =>
            {
                Console.WriteLine($"board: {(e.Added ? "placed" : "lifted")} CTI {e.Cti.Value} uid={(uid is ulong u ? u.ToString("X16") : "-")} on slot {(int)e.Slot + 1} (stack {e.StackCount})");
                var card = remaps.Resolve(e.Cti, uid, db);
                if (card == null)
                {   // not in the database: a placeholder so Clash can show CARD NOT RECOGNIZED until it's lifted
                    Console.WriteLine($"board: unknown CTI {e.Cti.Value}");
                    lock (unknownCards) if (!unknownCards.TryGetValue(e.Cti.Value, out card))
                        unknownCards[e.Cti.Value] = card = new Card { Cid = $"unknown_{e.Cti.Value}", Cti = (ushort)e.Cti.Value, Name = "Unknown card" };
                }
                lock (boardOn)
                {
                    if (e.Added) boardOn.Add(((int)e.Slot, card));
                    else { int i = boardOn.FindLastIndex(x => x.Slot == (int)e.Slot && ReferenceEquals(x.Card, card)); if (i >= 0) boardOn.RemoveAt(i); }
                }
                if (!deckBuilderOpen && !claimOpen && !remapperOpen) table.BoardCard((int)e.Slot, card, e.Added); else table.Touch();
                claim.Dirty = true;
                UnknownChanged((int)e.Slot, card, e.Added);
            };
            board.ButtonPressed += b =>
            {
                if (b != BoardButton.Eq) return;              // the DropMix button on the board's edge
                var r = table.Button(null);
                Console.WriteLine($"board: DropMix button{(r.Ok ? "" : " — " + r.Error)}");
            };
            board.BatteryLevelChanged += p =>
            {
                boardStatus.Battery = p;
                lock (boardBattLock)
                {
                    boardBattHistory.Add((DateTimeOffset.UtcNow.ToUnixTimeSeconds(), p));
                    if (boardBattHistory.Count > 40) boardBattHistory.RemoveAt(0);
                }
                int slots = board.Contents().Count(c => c.Count > 0);
                batteryMon.Add(p, slots);
                boardStatus.BatteryLevel = Math.Round(batteryMon.Level, 3); boardStatus.BatteryLow = batteryMon.Low; boardStatus.BatteryCritical = batteryMon.Critical;
                if (batteryMon.ForceDisconnect)
                {   // BluetoothBoardReader: OK popup "...disconnected due to low battery level..." then Disconnect
                    Console.WriteLine($"board: battery {p}% with {slots} slots in use — disconnecting (low battery)");
                    boardStatus.ForcedOff = true; forceOffCts?.Cancel();
                }
                table.Touch();
            };
            using var linkCts = CancellationTokenSource.CreateLinkedTokenSource(boardCts.Token);
            forceOffCts = linkCts;
            board.Disconnected += () => { boardStatus.State = boardManualDisconnect ? "disconnected" : "lost"; linkCts.Cancel(); };

            // Scan() refuses while ForceDisconnect stands; 40 s without readings clears it
            while (batteryMon.ForceDisconnect && !boardCts.IsCancellationRequested) { batteryMon.ExpireIfIdle(); await Task.Delay(1000); }
            if (boardManualDisconnect) continue;
            board.IgnoreRssi = ignoreRssiNext;
            board.OutOfRange += rssi => { if (boardStatus.State != "outofrange") { boardStatus.State = "outofrange"; table.Touch(); Console.WriteLine($"board: heard at {rssi} dBm — too far (threshold {board.RssiThreshold})"); } };
            boardStatus.State = "scanning"; table.Touch();
            bool ok;
            try { ok = await board.ConnectAsync(TimeSpan.FromSeconds(15)); }
            catch (Exception ex) { Console.WriteLine($"board: connect failed: {ex.Message}"); ok = false; }
            if (boardManualDisconnect) continue;
            if (!ok)
            {   // BoardConnectPanel: Failed ("ERROR CONNECTING… TAP TO RETRY") keeps showing until a retry; out of range likewise
                if (board.ConnectFailed) boardStatus.State = "failed";
                else if (boardStatus.State != "outofrange") boardStatus.State = "searching";
                table.Touch(); await Task.Delay(2000); continue;
            }
            ignoreRssiNext = false;

            // reconnect: start from what was on the board, so only real changes register; resume a paused game
            if (boardStacks != null) board.Seed(boardStacks);
            liveBoard = board;
            if (pausedByBoard) { table.Paused = false; pausedByBoard = false; Console.WriteLine("board: reconnected, game resumed"); }
            // the app suppresses card-count requests while the wheel / coin flip / Clash start play
            board.SuspendPolling = () => table.Lights().Scene is LightScene.Spinner or LightScene.ClashStart;
            boardStatus.ForcedOff = false;
            boardStatus.State = "connected"; table.Touch(); boardStatus.Name = board.DeviceName; boardStatus.Firmware = board.FirmwareVersion;
            Console.WriteLine($"board: connected to {board.DeviceName}");
            try { await board.ReadBatteryPercentAsync(); } catch { }
            var battery = Task.Run(async () =>
            {
                while (!linkCts.IsCancellationRequested)
                {
                    try { await Task.Delay(10000, linkCts.Token); await board.ReadBatteryPercentAsync(); } catch { }
                }
            });
            var lights = Task.Run(async () =>
            {
                try { await new BoardLights(board, table, mix, Path.Combine(root, "assets_raw", "meters")).RunAsync(linkCts.Token); }
                catch (OperationCanceledException) { }
                catch (Exception ex) { Console.WriteLine($"board: lights stopped: {ex.Message}"); }
            });
            await board.RunPollLoopAsync(TimeSpan.FromMilliseconds(300), linkCts.Token);   // ≈ the app's 0.53 s poll period
            // link lost: keep the table as it is (the original pauses rather than clearing the mix) and remember the
            // board's contents to seed the next connection; pause a running game until the board is back
            boardStacks = board.Contents(); liveBoard = null;
            if (!boardCts.IsCancellationRequested && !boardManualDisconnect && table.Crowd().InGame && !table.Paused)
            { table.Paused = true; pausedByBoard = true; Console.WriteLine("board: link lost, game paused"); }
            if (boardManualDisconnect)
            {
                boardStatus.State = "disconnected";
                boardStatus.Battery = -1;
                boardStatus.BatteryLevel = -1;
                boardStatus.BatteryLow = false;
                boardStatus.BatteryCritical = false;
                table.Touch();
                continue;
            }
            if (!boardCts.IsCancellationRequested) { Console.WriteLine("board: reconnecting..."); await Task.Delay(1000); }
        }
    });
}

// ---------- rules clock: orphan timeouts, turn timers, wheel, clears ----------
_ = Task.Run(async () => { while (true) { await Task.Delay(100); try { table.Tick(); } catch (Exception ex) { Console.WriteLine("tick: " + ex.Message); } } });

// ---------- web server ----------
var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = Array.Empty<string>(), ContentRootPath = ContentPaths.WebRoot() });
builder.Logging.SetMinimumLevel(LogLevel.Warning);
builder.WebHost.UseUrls($"http://*:{opt.Port}");   // IPv4 + IPv6 (localhost resolves to ::1 first)
builder.WebHost.ConfigureKestrel(k =>
{
    // Never abort large 455MB LAN APK downloads on slower phone Wi-Fi radios (Galaxy Note 10, etc.)
    k.Limits.MinResponseDataRate = null;
    k.Limits.KeepAliveTimeout = TimeSpan.FromMinutes(15);
    k.Limits.RequestHeadersTimeout = TimeSpan.FromMinutes(2);
    // Allow large uncompressed .wav uploads in the Card Remapper
    k.Limits.MaxRequestBodySize = 200L * 1024 * 1024;
});
builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
});
var app = builder.Build();
HostGuard.Use(app, allowPhoneRoutes: true);
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions { OnPrepareResponse = c => c.Context.Response.Headers.CacheControl = "no-cache" });  // phones always revalidate after an update

var json = new JsonSerializerOptions(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

app.MapGet("/api/players", () => table.Snap().Players);

// Host-only (needs the window token; not a phone route): remove a player from the table.
app.MapPost("/api/kick", (KickRequest req) =>
    Results.Ok(new { ok = !string.IsNullOrWhiteSpace(req.Name) && table.RemovePlayer(req.Name!) }));

app.MapPost("/api/join", (JoinRequest req) =>
{
    var r = table.Join(req.Name ?? "", req.Token);
    return r.Outcome switch
    {
        JoinOutcome.InvalidName => Results.BadRequest(new { error = "Pick a name (1–24 characters)." }),
        JoinOutcome.NameInUse => Results.Conflict(new { error = $"\"{r.Name}\" is playing on another device right now." }),
        _ => Results.Ok(new { token = r.Token, name = r.Name, outcome = r.Outcome.ToString() }),
    };
});

IResult R(string? token, ActionResult r) =>
    r.Ok ? Results.Ok() : table.ByToken(token) == null && token != null ? Results.Unauthorized() : Results.BadRequest(new { error = r.Error });

app.MapPost("/api/play", (PlayRequest req) => R(req.Token, table.Play(req.Token ?? "", req.Cid ?? "", req.Pad)));
app.MapPost("/api/draw", (TokenRequest req) => R(req.Token, table.Draw(req.Token ?? "")));
app.MapPost("/api/clear", (PadRequest req) => R(req.Token, table.ClearPad(req.Token ?? "", req.Pad)));
app.MapPost("/api/undo", (TokenRequest req) => R(req.Token, table.Undo(req.Token ?? "")));
app.MapPost("/api/team", (TeamRequest req) =>
    R(req.Token, table.SetTeam(req.Token ?? "", Enum.TryParse<Side>(req.Team, true, out var s) ? s : Side.None)));
app.MapPost("/api/action", (ModeActionRequest req) => R(req.Token, table.ModeAction(req.Token ?? "", req.Action ?? "", req.Arg)));
// The DropMix button: phones (token) or the big-screen button (no token)
app.MapPost("/api/button", (TokenRequest? req) => R(req?.Token, table.Button(req?.Token)));

// Host (big-screen) controls: choose mode, start, options
// ---- badges (badges01.txt; progress in data/badges.json) ----
var collection = new CardCollection(Path.Combine(root, "data"));
// Ownership gate: until the user has added at least one signature-checked card on their board, OpenMix opens on
// the Add to Collection screen (--no-gate for development).
Views.GateState = () => new { needCards = !opt.NoGate && collection.Count == 0, cards = cardContent.View() };
var simUids = new List<(int Slot, Card Card, ulong Uid)>(); long simSerial = 0;
var badges = new BadgeStore(Path.Combine(root, "data"), cid => db.ResolveCid(cid) is Card bc ? (bc.Name, bc.ImageName) : null);
badges.Unlocked += u => { Console.WriteLine($"badge: {u.Title} — {u.Text}"); director?.UiSfx("achieve_ping"); table.Touch(); };
Views.BadgeState = () => badges.Recent();
// global badges when a card lands: played in the opposite key mode, or below/above a tempo
// ---- the interactive introduction (Walkthrough): voiced steps over Freestyle; VO from assets_raw/fmod/ftue by language ----
var ftueDir = Path.Combine(root, "assets_raw", "fmod", "ftue");
string? FtueFile(string ev)
{   // ftue_<LANG>_<event>.wav; a few files carry a suffix or a stray space ("001_welcome .wav", "001_welcome_alt3.wav")
    string lang = Loc.Language switch
    {
        "fr" => "FRE", "de" => "GER", "it" => "ITA", "es-es" => "SPA", "es-mx" => "LAT", "nl" => "DUT", "fi" => "FIN",
        "no" => "NOR", "pl" => "POL", "pt-pt" => "POR", "pt-br" => "BRA", "sv" => "SWE", _ => "ENG",
    };
    if (!Directory.Exists(ftueDir)) return null;
    foreach (var l in new[] { lang, "ENG" })
    {
        var exact = Path.Combine(ftueDir, $"ftue_{l}_{ev}.wav");
        if (File.Exists(exact)) return exact;
        var near = Directory.GetFiles(ftueDir, $"ftue_{l}_{ev}*.wav").FirstOrDefault()
                   ?? Directory.GetFiles(ftueDir, $"ftue_{l}_{ev.Split('_')[0]}_*.wav").FirstOrDefault();   // 020_stacking vs 021_stacking_request
        if (near != null) return near;
    }
    return null;
}
var walkthrough = new WalkthroughRunner(Path.Combine(root, "data"),
    i =>
    {   // the table's pad, or the physical cards still on the board (a mode change empties the pads, not the board)
        var c = table.Top(i); int n = table.Snap().Pads[i].StackCount;
        List<Card> phys; lock (boardOn) phys = boardOn.Where(x => x.Slot == i).Select(x => x.Card).ToList();
        return (c?.Type ?? phys.LastOrDefault()?.Type, Math.Max(n, phys.Count));
    },
    ev =>
    {
        var f = FtueFile(ev);
        if (f == null) { Console.WriteLine($"walkthrough: no VO for {ev}"); return 2; }
        if (director != null) return director.PlayVoice(Path.GetRelativePath(Path.Combine(root, "assets_raw", "fmod", "master"), f)[..^4], "ftue");
        try { var s = SampleCache.DecodeWav(f); return s.Frames / (double)s.SampleRate; } catch { return 2; }   // no audio: keep the timing
    },
    () => director?.StopVoice("ftue"));
Views.WalkState = () => walkthrough.View();
_ = Task.Run(async () => { long last = -1; while (true) { await Task.Delay(100); walkthrough.Tick(); if (walkthrough.Active || last != 0) { var v = walkthrough.View(); string j = System.Text.Json.JsonSerializer.Serialize(v); long h = j.GetHashCode(); if (h != last) { last = walkthrough.Active ? h : 0; table.Touch(); } } } });
table.PadChanged += (pad, c) => { if (c != null && pad is >= 0 and < 5) walkthrough.CardPlaced(pad, c); };
app.MapPost("/api/walkthrough/start", () =>
{
    var r = table.SetMode("freestyle", new Dictionary<string, string>());
    if (!r.Ok) return Results.BadRequest(new { error = r.Error });
    walkthrough.Start(); return Results.Ok();
});
var walkOfferFile = Path.Combine(root, "data", "walkthrough_offered");   // the first-launch offer is made once
app.MapGet("/api/walkthrough/offer", () => new { offered = File.Exists(walkOfferFile) });
app.MapPost("/api/walkthrough/offer", () => { try { File.WriteAllText(walkOfferFile, DateTime.Now.ToString("O")); } catch { } return Results.Ok(); });
app.MapGet("/api/walkthrough", () => walkthrough.View() ?? new { stage = "off" });
app.MapPost("/api/walkthrough/skip", () => { walkthrough.Skip(); table.Touch(); return Results.Ok(); });
app.MapPost("/api/walkthrough/popup", () => { walkthrough.PopupClosed(); return Results.Ok(); });
app.MapPost("/api/walkthrough/testsound", () => { director?.UiSfx("button_select"); return Results.Ok(); });   // the setup popup's Test Sound

table.PadChanged += (pad, c) =>
{
    if (c == null || director == null || table.Mode.Id is "mixplay") return;
    var (tempo, _, minor) = director.Master;
    string own = c.Mode.ToString();
    if (minor is bool mn && ((own == "Major" && mn) || (own == "Minor" && !mn))) badges.Track("global_playCardInOppositeMode", c.Cid, c.Icon, cardMode: own);
    badges.Track("global_playCardBelowTempo", c.Cid, c.Icon, tempo);
    badges.Track("global_playCardAboveTempo", c.Cid, c.Icon, tempo);
};
table.Music += cmd =>
{   // badge:<tracker>:<cid>:<measured>:<amount> from the modes
    if (!cmd.StartsWith("badge:")) return;
    var f = cmd.Split(':');
    if (f.Length < 5) return;
    var bc = db.ResolveCid(f[2]);
    badges.Track(f[1], f[2], bc?.Icon, double.TryParse(f[3], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var mv) ? mv : 0,
        int.TryParse(f[4], out var am) ? am : 1, bc?.Mode.ToString());
};
app.MapGet("/api/badges", () => badges.View(cid => db.ResolveCid(cid)?.Mode.ToString()));

// remembered game options (the original's PlayerPrefs: Clash points/timer, Party difficulty, Puzzle Normal/Fever)
string prefsFile = Path.Combine(root, "data", "mode_prefs.json");
var modePrefs = new Dictionary<string, Dictionary<string, string>>(StringComparer.OrdinalIgnoreCase);
try { if (File.Exists(prefsFile)) modePrefs = JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, string>>>(File.ReadAllText(prefsFile)) ?? modePrefs; } catch { }
void RememberPref(string mode, string key, string value)
{
    if (!modePrefs.TryGetValue(mode, out var d)) modePrefs[mode] = d = new();
    d[key] = value;
    try { File.WriteAllText(prefsFile, JsonSerializer.Serialize(modePrefs)); } catch { }
}

bool classicDropMixMode = false;
app.MapPost("/api/mode", (ModeRequest req) =>
{
    string modeName = (req.Mode ?? "freestyle").ToLowerInvariant();
    if (classicDropMixMode && modeName is "doubleboard" or "overdrive" or "showdown" or "mixgrid")
        modeName = "freestyle";
    var o = new Dictionary<string, string>(modePrefs.TryGetValue(modeName, out var saved) ? saved : new Dictionary<string, string>());
    foreach (var kv in req.Options ?? new Dictionary<string, string>()) o[kv.Key] = kv.Value;
    o["leaderboard"] = lanesBoard; o["lanesData"] = lanesData; o["partyData"] = partyData; o["mixgridData"] = Path.Combine(root, "data", "mixgrid");
    o["overdriveBoard"] = Path.Combine(root, "data", "overdrive_leaderboard.json");
    o["showdownBoard"] = Path.Combine(root, "data", "showdown_leaderboard.json");
    var r = table.SetMode(modeName, o);
    if (r.Ok)
    {
        if (walkthrough.Active) walkthrough.Skip();         // leaving Freestyle ends the introduction
        bool wantDual = modeName == "doubleboard";
        if (wantDual) boardManualDisconnect = false;
        if (wantDual != dualBoardMode)
        {
            dualBoardMode = wantDual;
            EnsureBoard2Loop();
        }
    }
    return r.Ok ? Results.Ok() : Results.BadRequest(new { error = r.Error });
});
// Freestyle studio panel: tempo, key (circle of fifths), mode, per-slot volume, live FX pads
var liveFxIds = new List<int>();
var liveFxLock = new object();
void ApplyLiveFxPad(string? fx)
{
    if (mix == null) return;
    lock (liveFxLock)
    {
        foreach (var id in liveFxIds) mix.RemoveSlotEffect(id);
        liveFxIds.Clear();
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
            for (int s = 0; s < 5; s++) liveFxIds.Add(mix.AddSlotEffect(s, p));
            activeFxName = (fx ?? "").ToLowerInvariant();
        }
        else activeFxName = "";
    }
}
app.MapPost("/api/studio", (StudioRequest req) =>
{
    if (director == null) return Results.BadRequest(new { error = "Audio is off." });
    if (table.Mode.Id is not ("freestyle" or "doubleboard")) return Results.BadRequest(new { error = "The studio controls are for Freestyle." });
    switch (req.Action)
    {
        case "open": director.SetStudioOpen(req.Value is null || req.Value > 0); break;
        case "tempo": director.SetTempo(req.Value ?? 120); break;
        case "tempoStep": director.SetTempo(director.Master.Tempo + (req.Value ?? 1)); break;
        case "key": director.StepKey((int)(req.Value ?? 1)); break;
        case "mode": director.ToggleMode(); break;
        case "transition": director.RandomTransition(); break;
        case "fxpad": ApplyLiveFxPad(req.Fx); break;
        case "volume":
            if (req.Part is int pt and >= 0 and <= 1)
                director.SetSlotPartVolume(req.Slot ?? 0, pt, req.Value ?? 0.683);
            else
                director.SetSlotVolume(req.Slot ?? 0, req.Value ?? 0.683);
            break;
        default: return Results.BadRequest(new { error = "Unknown studio action." });
    }
    table.Touch();
    return Results.Ok();
});

app.MapPost("/api/slots/swap", (SlotSwapRequest req) =>
{
    var r = table.SwapSlots(req.From, req.To);
    if (!r.Ok) return Results.BadRequest(new { error = r.Error });
    if (director != null && req.From is >= 0 and < MixEngine.MaxSlots && req.To is >= 0 and < MixEngine.MaxSlots && req.From != req.To)
    {
        double vFrom = director.Volume(req.From);
        double vTo = director.Volume(req.To);
        director.SetSlotVolume(req.From, vTo);
        director.SetSlotVolume(req.To, vFrom);
    }
    table.Touch();
    return Results.Ok(new { ok = true, from = req.From, to = req.To });
});

// Settings: music, effects, UI themes, Classic DropMix mode, Digital Cards, EQ, saved in data/settings.json
string settingsFile = Path.Combine(root, "data", "settings.json");
double musicVol = 1, fxVol = 1, crowdVol = 1; bool reminders = true; string language = "en";
bool digitalCards = true; string bgColor = "#000000"; bool bgUseM3 = false;
double cardBoxScale = 1.0; int cardBoxHeight = 333;
double vocalBoostDb = 2.0, bassBoostDb = 0.0;
string uiStyle = "classic";
string appIcon = "default";
bool dropBeatMode = false;
bool vinylCrate3D = false;
string controllerRumble = "strong";
string controllerLightbar = "sync"; // "sync" | "music" | "slot" | "off"
bool adaptiveTriggers = true;
bool padSpeakerSfx = true;
bool gpStudioOpen = false;
long gpCardFlashUntilMs = 0;
byte gpFlashR = 0, gpFlashG = 195, gpFlashB = 255;
bool gpFlashWild = false;
long gpRiserStartMs = 0, gpRiserUntilMs = 0;
int gpFocusSlot = -1;
string gpFocusColor = "";
string gpFocusCtx = "";
string gpFocusFx = "";
float gpFocusFxDepth = 0f;
long gpFocusUpdatedMs = 0;
bool discordRpcEnabled = true;
string discordClientId = "1585841639275102230";
string discordWebhookUrl = "";
bool liveLyrics = true;
bool chameleonColors = false;
bool ambientEdgeFrame = false;
bool spatialAudio = false;
bool windowsMediaKeys = true;
var pcMediaBridge = new OpenMix.Host.WindowsMediaBridge();
var pcWebhookHttp = new HttpClient { Timeout = TimeSpan.FromSeconds(12) };
var pcHandoffHttp = new HttpClient { Timeout = TimeSpan.FromSeconds(4) };
var pcPeers = new System.Collections.Concurrent.ConcurrentDictionary<string, PcDiscoveredPeer>(StringComparer.OrdinalIgnoreCase);
var pcAppIcons = new (string Id, string Name)[]
{
    ("default",        "Classic Dark"),
    ("classic_dm",     "Classic DropMix"),
    ("og_white",       "OG White"),
    ("wild_prism",     "Wild Prism"),
    ("holo_chrome",    "Holo Foil"),
    ("neo_reactor",    "Neo Reactor"),
    ("crimson_carbon", "Carbon Fury"),
    ("solar_sun",      "Solar Sun"),
    ("vapor_grid",     "Vapor Grid"),
    ("retro_cassette", "Tape Deck"),
};
string activeIcoPath = Path.Combine(root, "data", "active_icon.ico");
Photino.NET.PhotinoWindow? mainWindow = null;
bool isFullScreen = false;
void ApplyWindowsAppIcon(string iconId)
{
    var hit = pcAppIcons.FirstOrDefault(x => string.Equals(x.Id, iconId, StringComparison.OrdinalIgnoreCase));
    string resolvedId = hit.Id ?? "default";
    appIcon = resolvedId;
    try
    {
        var pngPath = Path.Combine(ContentPaths.WebRoot(), "wwwroot", "icons", resolvedId + ".png");
        if (!File.Exists(pngPath)) pngPath = Path.Combine(AppContext.BaseDirectory, "wwwroot", "icons", resolvedId + ".png");
        if (File.Exists(pngPath))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(activeIcoPath)!);
            WinIcon.WriteIcoFromPng(pngPath, activeIcoPath);
            if (mainWindow is { } mw)
                mw.Invoke(() => { try { mw.SetIconFile(activeIcoPath); WinIcon.ApplyToHwnd(mw.WindowHandle, activeIcoPath); } catch { } });
        }
    }
    catch (Exception ex) { Console.WriteLine($"icon switch failed: {ex.Message}"); }
}
static string NormalizeUiStyle(string? raw) => (raw ?? "").Trim().ToLowerInvariant() switch
{
    "m3" => "m3",
    _ => "classic",
};
try
{
    if (File.Exists(settingsFile))
    {
        using var sd = JsonDocument.Parse(File.ReadAllText(settingsFile));
        var sr = sd.RootElement;
        if (sr.TryGetProperty("music", out var mv)) musicVol = Math.Clamp(mv.GetDouble(), 0, 1);
        if (sr.TryGetProperty("effects", out var ev)) fxVol = Math.Clamp(ev.GetDouble(), 0, 1);
        if (sr.TryGetProperty("crowd", out var cv)) crowdVol = Math.Clamp(cv.GetDouble(), 0, 1);
        if (sr.TryGetProperty("reminders", out var rv)) reminders = rv.GetBoolean();
        if (sr.TryGetProperty("language", out var lv)) language = lv.GetString() ?? "en";
        if (sr.TryGetProperty("digitalCards", out var dcv)) digitalCards = dcv.GetBoolean();
        if (sr.TryGetProperty("bgColor", out var bgv) && bgv.GetString() is { Length: > 0 } bgs) bgColor = bgs;
        if (sr.TryGetProperty("bgUseM3", out var m3v)) bgUseM3 = m3v.GetBoolean();
        if (sr.TryGetProperty("cardBoxScale", out var cbsv)) cardBoxScale = Math.Clamp(cbsv.GetDouble(), 0.78, 1.12);
        if (sr.TryGetProperty("cardBoxHeight", out var cbhv)) cardBoxHeight = Math.Clamp(cbhv.GetInt32(), 250, 520);
        if (sr.TryGetProperty("vocalBoostDb", out var vbv)) vocalBoostDb = Math.Clamp(vbv.GetDouble(), 0, 9);
        if (sr.TryGetProperty("bassBoostDb", out var bbv)) bassBoostDb = Math.Clamp(bbv.GetDouble(), 0, 12);
        if (sr.TryGetProperty("classicDropMixMode", out var cdmv)) classicDropMixMode = cdmv.GetBoolean();
        if (sr.TryGetProperty("uiStyle", out var uisv)) uiStyle = NormalizeUiStyle(uisv.GetString());
        if (sr.TryGetProperty("appIcon", out var aiv) && aiv.GetString() is { Length: > 0 } ais) appIcon = ais;
        if (sr.TryGetProperty("dropBeatMode", out var dbmv)) dropBeatMode = dbmv.GetBoolean();
        if (sr.TryGetProperty("vinylCrate3D", out var v3dv)) vinylCrate3D = v3dv.GetBoolean();
        if (sr.TryGetProperty("controllerRumble", out var crv) && crv.GetString() is { Length: > 0 } crs) controllerRumble = crs.ToLowerInvariant();
        if (sr.TryGetProperty("controllerLightbar", out var clv) && clv.GetString() is { Length: > 0 } cls) controllerLightbar = cls.ToLowerInvariant();
        if (sr.TryGetProperty("adaptiveTriggers", out var atv)) adaptiveTriggers = atv.GetBoolean();
        if (sr.TryGetProperty("padSpeakerSfx", out var psv)) padSpeakerSfx = psv.GetBoolean();
        if (sr.TryGetProperty("discordRpc", out var drpv)) discordRpcEnabled = drpv.GetBoolean();
        if (sr.TryGetProperty("discordClientId", out var dcid) && dcid.GetString() is { Length: > 0 } dcs) discordClientId = dcs.Trim();
        if (sr.TryGetProperty("discordWebhookUrl", out var dwu) && dwu.GetString() is string dwus) discordWebhookUrl = dwus.Trim();
        if (sr.TryGetProperty("liveLyrics", out var llv)) liveLyrics = llv.GetBoolean();
        if (sr.TryGetProperty("ambientEdgeFrame", out var aefv)) ambientEdgeFrame = aefv.GetBoolean();
        if (sr.TryGetProperty("spatialAudio", out var spav)) spatialAudio = spav.GetBoolean();
        if (sr.TryGetProperty("windowsMediaKeys", out var wmkv)) windowsMediaKeys = wmkv.GetBoolean();
        if (sr.TryGetProperty("boardLedDimmer", out var bldv)) { boardLedDimmer = Math.Clamp(bldv.GetDouble(), 0.0, 1.0); BoardLights.Dimmer = boardLedDimmer; }
        if (sr.TryGetProperty("boardAutoWake", out var bawv)) boardAutoWake = bawv.GetBoolean();
        if (sr.TryGetProperty("autoSyncProfile", out var aspv)) autoSyncProfile = aspv.GetBoolean();
        if (sr.TryGetProperty("settingsUpdatedUtc", out var suv)) settingsUpdatedUtc = suv.GetInt64();
        if (sr.TryGetProperty("chameleonColors", out var chv)) chameleonColors = chv.GetBoolean();
    }
}
catch { }
ApplyWindowsAppIcon(appIcon);
dualSenseSpeaker.Enabled = padSpeakerSfx;
pcMediaBridge.SetEnabled(windowsMediaKeys);
discordRpc.Configure(discordRpcEnabled, discordClientId);
void ApplySettings()
{
    bool muteForPause = table.Paused;
    if (mix != null)
    {
        mix.MusicGain = muteForPause ? 0f : (float)(musicVol * musicVol);          // slider → perceived loudness
        mix.VocalBoostGain = (float)Math.Pow(10.0, vocalBoostDb / 20.0);
        mix.BassBoostDb = bassBoostDb;
    }
    Loc.Language = language;
    if (director != null)
    {
        director.SfxGain = 0.6 * fxVol * fxVol;
        director.CrowdGain = muteForPause ? 0.0 : (crowdVol * crowdVol);
    }
}
ApplySettings();
var pcM3Palette = new
{
    surface = "#141218",
    surfaceLow = "#1D1B20",
    surfaceContainer = "#211F26",
    surfaceHigh = "#2B2930",
    surfaceHighest = "#36343B",
    primary = "#D0BCFF",
    onPrimary = "#381E72",
    primaryContainer = "#4F378B",
    onPrimaryContainer = "#EADDFF",
    secondary = "#CCC2DC",
    secondaryContainer = "#4A4458",
    tertiary = "#EFB8C8",
    tertiaryContainer = "#633B48",
    onSurface = "#E6E0E9",
    onSurfaceVariant = "#CAC4D0",
    outline = "#938F99",
};
object SettingsView() => new
{
    music = musicVol, effects = fxVol, crowd = crowdVol, reminders, language,
    digitalCards, bgColor, bgUseM3, m3Color = "#141218", m3Palette = pcM3Palette,
    cardBoxScale, cardBoxHeight, vocalBoostDb, bassBoostDb, classicDropMixMode, uiStyle,
    isDesktop = true, appIcon, dropBeatMode, vinylCrate3D, controllerRumble, controllerLightbar, adaptiveTriggers, padSpeakerSfx, padSpeakerAvailable = dualSenseSpeaker.Available, remapCount = remaps.Count,
    discordRpc = discordRpcEnabled, discordClientId, discordWebhookUrl, discordConnected = discordRpc.Connected,
    handoffPeerCount = pcPeers.Values.Count(p => (DateTime.UtcNow - p.LastSeenUtc).TotalSeconds < 24),
    liveLyrics, chameleonColors, ambientEdgeFrame, spatialAudio, windowsMediaKeys,
    dualBoardMode, board2Connected = board2Status.State == "connected", board2Name = board2Status.Name ?? "", board2Battery = board2Status.Battery,
    boardLedDimmer, boardAutoWake, hasSPen = false,
    autoSyncProfile, lastProfileSyncUtc, lastProfileSyncSummary,
    syncPeers = pcPeers.Values.Where(p => (DateTime.UtcNow - p.LastSeenUtc).TotalSeconds < 24).Select(p => new { name = p.Name, url = p.Url, isDesktop = p.IsDesktop }).ToArray(),
    appIcons = pcAppIcons.Select(x => new { id = x.Id, name = x.Name, preview = $"/icons/{x.Id}.png" }).ToArray(),
    languages = Loc.Languages, audio = mix != null, board = opt.Board,
    version = "OpenMix PC " + (typeof(ContentPaths).Assembly.GetName().Version?.ToString(3) ?? "0.2.0") + " (unofficial; plays content imported from DropMix 1.9.0)"
};
app.MapGet("/api/settings", () => SettingsView());
app.MapPost("/api/window/fullscreen", () =>
{
    isFullScreen = !isFullScreen;
    if (mainWindow is { } mw)
        mw.Invoke(() =>
        {
            try
            {
                if (OperatingSystem.IsWindows() && mw.WindowHandle != IntPtr.Zero)
                    WinFullScreen.Set(mw.WindowHandle, isFullScreen);
                else
                    mw.SetFullScreen(isFullScreen);
            }
            catch { }
        });
    return Results.Ok(new { fullscreen = isFullScreen });
});
app.MapPost("/api/vr/launch", () =>
{
    var vrExeCandidates = new[]
    {
        Path.Combine(AppContext.BaseDirectory, "VR", "OpenMixVR.exe"),
        @"D:\OpenMix\VR\OpenMixVR.exe",
    };
    var vrExe = vrExeCandidates.FirstOrDefault(File.Exists);
    if (vrExe != null)
    {
        try
        {
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(vrExe)
            {
                WorkingDirectory = Path.GetDirectoryName(vrExe)!,
                UseShellExecute = true,
            });
            return Results.Ok(new { ok = true, mode = "native-unity-openxr", exe = vrExe });
        }
        catch (Exception ex) { return Results.BadRequest(new { error = ex.Message }); }
    }
    string vrUrl = HostGuard.WindowUrl($"http://127.0.0.1:{opt.Port}/vr.html");
    try
    {
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(vrUrl) { UseShellExecute = true });
        return Results.Ok(new { ok = true, mode = "webxr", url = vrUrl });
    }
    catch (Exception ex)
    {
        return Results.BadRequest(new { error = ex.Message, url = vrUrl });
    }
});
// Pause popup: hold mode timers & mute live mix audio while paused (or during Collection previews)
app.MapPost("/api/pause", (PauseRequest req) => { table.Paused = req.On; ApplySettings(); table.Touch(); return Results.Ok(new { paused = table.Paused }); });
app.MapPost("/api/settings", (SettingsRequest req) =>
{
    if (req.Music is double m) musicVol = Math.Clamp(m, 0, 1);
    if (req.Effects is double f) fxVol = Math.Clamp(f, 0, 1);
    if (req.Crowd is double c) crowdVol = Math.Clamp(c, 0, 1);
    if (req.Reminders is bool r) reminders = r;
    if (req.DigitalCards is bool dc) digitalCards = dc;
    if (req.BgUseM3 is bool m3) bgUseM3 = m3;
    if (req.BgColor is string bgc && bgc.StartsWith("#") && bgc.Length is 4 or 7) bgColor = bgc;
    if (req.CardBoxScale is double cbs) cardBoxScale = Math.Clamp(cbs, 0.78, 1.12);
    if (req.CardBoxHeight is int cbh) cardBoxHeight = Math.Clamp(cbh, 250, 520);
    if (req.VocalBoostDb is double vb) vocalBoostDb = Math.Clamp(vb, 0, 9);
    if (req.BassBoostDb is double bb) bassBoostDb = Math.Clamp(bb, 0, 12);
    if (req.ClassicDropMixMode is bool cdm)
    {
        classicDropMixMode = cdm;
        if (classicDropMixMode && table.Mode.Id is "overdrive" or "showdown" or "mixgrid")
            table.SetMode("freestyle", new Dictionary<string, string>());
        table.Touch();
    }
    if (req.UiStyle is { Length: > 0 } uis) uiStyle = NormalizeUiStyle(uis);
    if (req.AppIcon is { Length: > 0 } aic) ApplyWindowsAppIcon(aic);
    if (req.DropBeatMode is bool dbm) dropBeatMode = dbm;
    if (req.VinylCrate3D is bool vc3) vinylCrate3D = vc3;
    if (req.ControllerRumble is { Length: > 0 } cr) controllerRumble = cr.Trim().ToLowerInvariant() is "off" or "light" or "strong" ? cr.Trim().ToLowerInvariant() : "strong";
    if (req.ControllerLightbar is { Length: > 0 } cl)
    {
        controllerLightbar = cl.Trim().ToLowerInvariant() is "sync" or "music" or "slot" or "off" ? cl.Trim().ToLowerInvariant() : "sync";
        if (controllerLightbar == "off") nativeGamepad.SetLightbar(0, 0, 0, 0);
        else { gpFlashWild = true; gpCardFlashUntilMs = Environment.TickCount64 + 650; }
    }
    if (req.AdaptiveTriggers is bool atb)
    {
        adaptiveTriggers = atb;
        if (!adaptiveTriggers) nativeGamepad.SetAdaptiveTriggers("off", "off");
        else nativeGamepad.SetAdaptiveTriggers("click", "click");
    }
    if (req.PadSpeakerSfx is bool psb)
    {
        padSpeakerSfx = psb;
        dualSenseSpeaker.Enabled = padSpeakerSfx;
        if (padSpeakerSfx) dualSenseSpeaker.PlayCardDrop("Wild");
    }
    if (req.DiscordRpc is bool drp) discordRpcEnabled = drp;
    if (req.DiscordClientId is string dci) discordClientId = dci.Trim();
    if (req.DiscordWebhookUrl is string dwu) discordWebhookUrl = dwu.Trim();
    if (req.DiscordRpc is not null || req.DiscordClientId is not null) discordRpc.Configure(discordRpcEnabled, discordClientId);
    if (req.LiveLyrics is bool llb) liveLyrics = llb;
    if (req.AmbientEdgeFrame is bool aefb) ambientEdgeFrame = aefb;
    if (req.SpatialAudio is bool spab) spatialAudio = spab;
    if (req.WindowsMediaKeys is bool wmkb) { windowsMediaKeys = wmkb; pcMediaBridge.SetEnabled(windowsMediaKeys); if (windowsMediaKeys) table.Touch(); }
    if (req.ChameleonColors is bool chb) chameleonColors = chb;
    if (req.DualBoardMode is bool dbm2) { dualBoardMode = dbm2; EnsureBoard2Loop(); }
    if (req.BoardLedDimmer is double bld) { boardLedDimmer = Math.Clamp(bld, 0.0, 1.0); BoardLights.Dimmer = boardLedDimmer; }
    if (req.BoardAutoWake is bool baw) boardAutoWake = baw;
    if (req.AutoSyncProfile is bool asp) autoSyncProfile = asp;
    if (req.Language is string lg && Loc.Languages.Contains(lg)) { language = lg; table.Touch(); }
    settingsUpdatedUtc = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    ApplySettings();
    try
    {
        File.WriteAllText(settingsFile, JsonSerializer.Serialize(new
        {
            music = musicVol, effects = fxVol, crowd = crowdVol, reminders, language,
            digitalCards, bgColor, bgUseM3, cardBoxScale, cardBoxHeight,
            vocalBoostDb, bassBoostDb, classicDropMixMode, uiStyle, appIcon,
            dropBeatMode, vinylCrate3D, controllerRumble, controllerLightbar, adaptiveTriggers, padSpeakerSfx, discordRpc = discordRpcEnabled, discordClientId, discordWebhookUrl,
            liveLyrics, chameleonColors, ambientEdgeFrame, spatialAudio, windowsMediaKeys, dualBoardMode, boardLedDimmer, boardAutoWake, autoSyncProfile, settingsUpdatedUtc,
        }));
    }
    catch { }
    return Results.Ok(SettingsView());
});

// Digital Cards drawer + Card Audio Previews (including Wild single-stem playback)
static int PackTypeRank(CardType t) => t switch
{
    CardType.Wild => 0, CardType.Lead => 1, CardType.Loop => 2, CardType.Beat => 3, CardType.Bass => 4, CardType.Fx => 5, _ => 6
};
app.MapGet("/api/cards", () =>
{
    var deckMap = decks.Decks.ToDictionary(d => d.Icon, d => d.Name, StringComparer.OrdinalIgnoreCase);
    var customPackMap = customPacks.All().ToDictionary(p => p.Id, p => p.Name, StringComparer.OrdinalIgnoreCase);
    var official = table.AllCards
        .OrderBy(c => PackTypeRank(c.Type)).ThenBy(c => c.Power).ThenBy(c => c.Name, StringComparer.OrdinalIgnoreCase)
        .Select(c => (object)new
        {
            cid = c.Cid, name = c.Name, artist = c.Artist, type = c.Type.ToString(), power = c.Power,
            bpm = Math.Round(c.Tempo), key = c.Key.ToString(), mode = c.Mode.ToString(),
            image = c.ImageName, icon = c.Icon, instruments = c.Instruments,
            deck = deckMap.TryGetValue(c.Icon, out var dn) ? dn : c.Icon,
            isCustom = false,
        });
    var customs = remaps.All().Select(r =>
    {
        var eff = remaps.BuildEffectiveCard(r, db);
        if (eff == null) return null;
        string pkName = !string.IsNullOrWhiteSpace(r.CustomPack)
            ? (customPackMap.TryGetValue(r.CustomPack, out var cpn) ? cpn : (deckMap.TryGetValue(r.CustomPack, out var opn) ? opn : r.CustomPack))
            : "Custom Cards";
        return (object)new
        {
            cid = $"remap_{r.Uid}",
            name = eff.Name,
            artist = eff.Artist,
            type = eff.Type.ToString(),
            power = eff.Power,
            bpm = Math.Round(eff.Tempo),
            key = eff.Key.ToString(),
            mode = eff.Mode.ToString(),
            image = eff.ImageName,
            icon = !string.IsNullOrWhiteSpace(r.CustomPack) ? r.CustomPack : "om_custom",
            instruments = eff.Instruments ?? Array.Empty<string>(),
            deck = pkName,
            isCustom = true,
        };
    }).Where(x => x != null)!;
    return customs.Concat(official).ToArray();
});
app.MapPost("/api/digital/play", (DigitalPlayRequest req) =>
{
    if (string.IsNullOrEmpty(req.Cid) || req.Pad is < 0 or > 4) return Results.BadRequest(new { error = "Invalid card or slot." });
    var card = ResolveCardOrRemap(req.Cid);
    if (card == null) return Results.NotFound(new { error = "Unknown card." });
    table.BoardCard(req.Pad, card, true);
    return Results.Ok(new { ok = true });
});
app.MapPost("/api/digital/clear", (DigitalClearRequest req) =>
{
    if (req.Pad is < 0 or > 4) return Results.BadRequest(new { error = "Invalid slot." });
    var top = table.Top(req.Pad);
    if (top != null) table.BoardCard(req.Pad, top, false);
    return Results.Ok(new { ok = true });
});
var prewarmInFlight = new System.Collections.Concurrent.ConcurrentDictionary<string, byte>(StringComparer.OrdinalIgnoreCase);
static bool WriteFloatStereoWav(float[] samples, int rate, string cachePath)
{
    if (samples == null || samples.Length < 2) return false;
    int totalFrames = samples.Length / 2;
    int dataBytes = totalFrames * 4;
    var header = new byte[44];
    System.Text.Encoding.ASCII.GetBytes("RIFF").CopyTo(header, 0);
    BitConverter.GetBytes(36 + dataBytes).CopyTo(header, 4);
    System.Text.Encoding.ASCII.GetBytes("WAVEfmt ").CopyTo(header, 8);
    BitConverter.GetBytes(16).CopyTo(header, 16);
    BitConverter.GetBytes((short)1).CopyTo(header, 20);
    BitConverter.GetBytes((short)2).CopyTo(header, 22);
    BitConverter.GetBytes(rate).CopyTo(header, 24);
    BitConverter.GetBytes(rate * 4).CopyTo(header, 28);
    BitConverter.GetBytes((short)4).CopyTo(header, 32);
    BitConverter.GetBytes((short)16).CopyTo(header, 34);
    System.Text.Encoding.ASCII.GetBytes("data").CopyTo(header, 36);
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
                    float l = samples[(framePos + f) * 2], r = samples[(framePos + f) * 2 + 1];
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
        if (peak >= 0.001f) { File.Move(tmp, cachePath, true); return true; }
        try { File.Delete(tmp); } catch { }
        return false;
    }
    catch { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } return false; }
}
void RenderPreviewToFile(Card card, string? wildPart, string cachePath)
{
    if (File.Exists(cachePath)) return;
    const int rate = 24000;
    var pmix = new MixEngine(rate);
    var pdir = new MixDirector(pmix, audioDir) { PinMaster = true };
    if (card.Type == CardType.Wild && wildPart == "transition")
    {
        var stinger = pdir.RenderWildTransitionPreview(card);
        if (stinger != null) WriteFloatStereoWav(stinger, rate, cachePath);
        return;
    }
    double bpm = card.Tempo > 0 ? card.Tempo : 120;
    pdir.SetTempo(bpm);
    if (card.Key != MusicKey.None) pdir.SetKey((int)card.Key, card.Mode == MusicMode.Minor);
    if (card.Type == CardType.Wild && wildPart != null)
    {
        pdir.SetSlotVolume(0, 0.92);
        pdir.OnSlot(0, card, new[] { wildPart }, false);
    }
    else if (card.Type == CardType.Wild)
    {
        pdir.SetSlotVolume(0, 0.85); pdir.SetSlotVolume(4, 0.85);
        pdir.OnSlot(0, card, new[] { "lead", "loop" }, false);
        pdir.OnSlot(4, card, new[] { "beat", "bass" }, false);
    }
    else
    {
        pdir.SetSlotVolume(0, 0.9);
        pdir.OnSlot(0, card, new string?[] { null }, false);
    }
    pmix.WaitIdle(8000);
    int bars = card.NumBars is > 0 and <= 16 ? card.NumBars : 8;
    double phraseSec = bars * 4.0 * 60.0 / bpm;
    double seconds = Math.Clamp(phraseSec, 8.0, 20.0);
    int totalFrames = (int)(seconds * rate);
    int dataBytes = totalFrames * 4;
    var header = new byte[44];
    System.Text.Encoding.ASCII.GetBytes("RIFF").CopyTo(header, 0);
    BitConverter.GetBytes(36 + dataBytes).CopyTo(header, 4);
    System.Text.Encoding.ASCII.GetBytes("WAVEfmt ").CopyTo(header, 8);
    BitConverter.GetBytes(16).CopyTo(header, 16);
    BitConverter.GetBytes((short)1).CopyTo(header, 20);
    BitConverter.GetBytes((short)2).CopyTo(header, 22);
    BitConverter.GetBytes(rate).CopyTo(header, 24);
    BitConverter.GetBytes(rate * 4).CopyTo(header, 28);
    BitConverter.GetBytes((short)4).CopyTo(header, 32);
    BitConverter.GetBytes((short)16).CopyTo(header, 34);
    System.Text.Encoding.ASCII.GetBytes("data").CopyTo(header, 36);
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
                pmix.Read(fbuf, 0, frames * 2);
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
        if (peak >= 0.001f) File.Move(tmp, cachePath, true);
        else { try { File.Delete(tmp); } catch { } }
    }
    catch { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } }
}
app.MapPost("/api/cards/prewarm", (string? cid) =>
{
    if (!string.IsNullOrWhiteSpace(cid) && db.ResolveCid(cid.Trim()) is { } pwCard)
    {
        var parts = pwCard.Type == CardType.Wild ? new string?[] { "lead", "loop", "beat", "bass", "transition" } : new string?[] { null };
        var cacheDir = Path.Combine(root, "cache", "previews");
        Directory.CreateDirectory(cacheDir);
        string safe = string.Concat(pwCard.Cid.Select(c => char.IsLetterOrDigit(c) || c == '_' || c == '-' ? c : '_'));
        foreach (var part in parts)
        {
            string cp = Path.Combine(cacheDir, safe + (part != null ? "_" + part : "") + "_v3.wav");
            if (File.Exists(cp) || !prewarmInFlight.TryAdd(cp, 1)) continue;
            _ = Task.Run(() => { try { RenderPreviewToFile(pwCard, part, cp); } catch { } finally { prewarmInFlight.TryRemove(cp, out _); } });
        }
    }
    return Results.Ok(new { ok = true });
});
Card? ResolveCardOrRemap(string? cid)
{
    if (string.IsNullOrWhiteSpace(cid)) return null;
    var trimmed = cid.Trim();
    if (trimmed.StartsWith("remap_", StringComparison.OrdinalIgnoreCase)
        && ulong.TryParse(trimmed[6..], System.Globalization.NumberStyles.HexNumber, null, out var uid)
        && remaps.Get(uid) is { } remap)
    {
        return remaps.BuildEffectiveCard(remap, db);
    }
    return db.ResolveCid(trimmed);
}

app.MapGet("/api/cards/preview", async (HttpContext ctx, string? cid, string? part, int? full) =>
{
    if (string.IsNullOrWhiteSpace(cid)) { ctx.Response.StatusCode = 400; return; }
    var card = ResolveCardOrRemap(cid);
    if (card == null) { ctx.Response.StatusCode = 404; return; }
    var ct = ctx.RequestAborted;
    bool fullLoop = full == 1;
    string? rawPart = part?.Trim().ToLowerInvariant();
    string? wildPart = (card.Type == CardType.Wild && rawPart is "lead" or "loop" or "beat" or "bass" or "transition") ? rawPart : null;
    try
    {
        var cacheDir = Path.Combine(root, "cache", "previews");
        Directory.CreateDirectory(cacheDir);
        string safe = string.Concat(card.Cid.Select(c => char.IsLetterOrDigit(c) || c == '_' || c == '-' ? c : '_'));
        string revTag = "";
        if (cid.Trim().StartsWith("remap_", StringComparison.OrdinalIgnoreCase))
        {
            string sig = $"{card.AudioId}|{card.Tempo}|{card.Key}|{card.Mode}|{card.CustomTransitionPath}|{string.Join(",", (card.CustomParts ?? new Dictionary<string, string>()).OrderBy(k => k.Key).Select(k => k.Key + "=" + k.Value))}";
            revTag = "_" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(sig)))[..8];
        }
        string cachePath = Path.Combine(cacheDir, safe + revTag + (wildPart != null ? "_" + wildPart : "") + (fullLoop ? "_full.wav" : "_v3.wav"));
        if (!fullLoop && File.Exists(cachePath))
        {
            ctx.Response.Headers.CacheControl = "public, max-age=86400";
            ctx.Response.ContentType = "audio/wav";
            await ctx.Response.SendFileAsync(cachePath, ct);
            return;
        }
        if (card.Type == CardType.Wild && wildPart == "transition")
        {
            bool ok = await Task.Run(() =>
            {
                const int trRate = 24000;
                var trMix = new MixEngine(trRate);
                var trDir = new MixDirector(trMix, audioDir) { PinMaster = true };
                var stinger = trDir.RenderWildTransitionPreview(card);
                return stinger != null && WriteFloatStereoWav(stinger, trRate, cachePath);
            }, ct);
            if (ok && File.Exists(cachePath))
            {
                ctx.Response.Headers.CacheControl = "public, max-age=86400";
                ctx.Response.ContentType = "audio/wav";
                await ctx.Response.SendFileAsync(cachePath, ct);
                return;
            }
            ctx.Response.StatusCode = 404;
            return;
        }
        const int rate = 24000;
        var pmix = new MixEngine(rate);
        var pdir = new MixDirector(pmix, audioDir) { PinMaster = true };
        double bpm = card.Tempo > 0 ? card.Tempo : 120;
        pdir.SetTempo(bpm);
        if (card.Key != MusicKey.None) pdir.SetKey((int)card.Key, card.Mode == MusicMode.Minor);
        if (card.Type == CardType.Wild && wildPart != null)
        {
            pdir.SetSlotVolume(0, 0.92);
            pdir.OnSlot(0, card, new[] { wildPart }, false);
        }
        else if (card.Type == CardType.Wild)
        {
            pdir.SetSlotVolume(0, 0.85); pdir.SetSlotVolume(4, 0.85);
            pdir.OnSlot(0, card, new[] { "lead", "loop" }, false);
            pdir.OnSlot(4, card, new[] { "beat", "bass" }, false);
        }
        else
        {
            pdir.SetSlotVolume(0, 0.9);
            pdir.OnSlot(0, card, new string?[] { null }, false);
        }
        await Task.Run(() => pmix.WaitIdle(8000), ct);
        int bars = fullLoop ? (card.NumBars is > 0 and <= 64 ? card.NumBars : 32) : (card.NumBars is > 0 and <= 16 ? card.NumBars : 8);
        double phraseSec = bars * 4.0 * 60.0 / bpm;
        double seconds = fullLoop ? Math.Clamp(phraseSec, 4.0, 120.0) : Math.Clamp(phraseSec, 8.0, 20.0);
        int totalFrames = (int)(seconds * rate);
        int dataBytes = totalFrames * 4;
        var header = new byte[44];
        System.Text.Encoding.ASCII.GetBytes("RIFF").CopyTo(header, 0);
        BitConverter.GetBytes(36 + dataBytes).CopyTo(header, 4);
        System.Text.Encoding.ASCII.GetBytes("WAVEfmt ").CopyTo(header, 8);
        BitConverter.GetBytes(16).CopyTo(header, 16);
        BitConverter.GetBytes((short)1).CopyTo(header, 20);
        BitConverter.GetBytes((short)2).CopyTo(header, 22);
        BitConverter.GetBytes(rate).CopyTo(header, 24);
        BitConverter.GetBytes(rate * 4).CopyTo(header, 28);
        BitConverter.GetBytes((short)4).CopyTo(header, 32);
        BitConverter.GetBytes((short)16).CopyTo(header, 34);
        System.Text.Encoding.ASCII.GetBytes("data").CopyTo(header, 36);
        BitConverter.GetBytes(dataBytes).CopyTo(header, 40);

        ctx.Response.StatusCode = 200;
        ctx.Response.ContentType = "audio/wav";
        ctx.Response.ContentLength = header.Length + dataBytes;
        ctx.Response.Headers.CacheControl = "public, max-age=86400";
        await ctx.Response.Body.WriteAsync(header, ct);
        await ctx.Response.Body.FlushAsync(ct);

        string tmp = cachePath + "." + Guid.NewGuid().ToString("N")[..6] + ".tmp";
        bool completed = false;
        float peak = 0f;
        try
        {
            await using var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None, 32768, false);
            fs.Write(header, 0, header.Length);
            const int firstChunk = 1024;
            const int normalChunk = 2048;
            var fbuf = new float[normalChunk * 2];
            var bbuf = new byte[normalChunk * 4];
            int fin = Math.Min(totalFrames, rate / 100);
            int fout = Math.Min(totalFrames, rate / 16);
            int framePos = 0;
            while (framePos < totalFrames && !ct.IsCancellationRequested)
            {
                int frames = Math.Min(framePos == 0 ? firstChunk : normalChunk, totalFrames - framePos);
                pmix.Read(fbuf, 0, frames * 2);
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
                int byteLen = frames * 4;
                fs.Write(bbuf, 0, byteLen);
                try { await ctx.Response.Body.WriteAsync(bbuf.AsMemory(0, byteLen), ct); if (framePos < rate) await ctx.Response.Body.FlushAsync(ct); }
                catch { break; }
                framePos += frames;
            }
            completed = framePos >= totalFrames && peak >= 0.001f;
        }
        finally
        {
            if (completed) { try { File.Move(tmp, cachePath, true); } catch { try { File.Delete(tmp); } catch { } } }
            else { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } }
        }
    }
    catch (Exception ex)
    {
        Console.WriteLine($"preview failed ({cid}): {ex.Message}");
        if (!ctx.Response.HasStarted) ctx.Response.StatusCode = 500;
    }
});

// the original's text table (13 languages) and the Guide (TutorialViewer + TutorialSlides prefabs, data/guide.json)
app.MapGet("/api/loc/{lang}", (string lang) => Loc.Table(lang == "current" ? Loc.Language : lang));
// imported values the screens need (wheel odds and tints, coin-flip curve, VU bloom, deck-builder rules, saved mixes)
app.MapGet("/api/tables", () =>
{
    double[]? coin = null;
    try
    {
        var f = Path.Combine(root, "assets_raw", "obb_ui", "wheel_coinflip_curve.json");
        if (File.Exists(f)) { using var d = JsonDocument.Parse(File.ReadAllBytes(f)); coin = d.RootElement.GetProperty("table").EnumerateArray().Select(x => x.GetDouble()).ToArray(); }
    }
    catch (Exception ex) when (ex is IOException or JsonException or KeyNotFoundException or InvalidOperationException) { Console.WriteLine($"coin curve: {ex.Message}"); }
    var cr = GameTables.Clash;
    return new
    {
        loaded = GameTables.Loaded,
        wheel = GameTables.WheelSlices.Select(x => new { value = x.Value, weight = x.Weight }),
        wheelColours = GameTables.WheelColours.ToDictionary(kv => kv.Key, kv => new[] { kv.Value.r, kv.Value.g, kv.Value.b }),
        coinCurve = coin,
        vuBloom = GameTables.VuBloom,
        deckRules = cr == null ? null : new { size = cr.DeckSize, budget = cr.PowerBudget, maxCopies = cr.MaxDuplicates },
        snapshotMinCards = GameTables.Snapshots?.MinRequiredCards,
        loopBars = GameTables.Audio?.LoopLengthInBars ?? 0,
        startTempo = GameTables.Audio?.StartingTempo,
        uiColours = GameTables.UiColours.ToDictionary(kv => kv.Key, kv => new[] { kv.Value.r, kv.Value.g, kv.Value.b }),
    };
});
app.MapGet("/api/guide", () => { var f = Path.Combine(root, "data", "guide.json"); return File.Exists(f) ? Results.Text(File.ReadAllText(f), "application/json") : Results.NotFound(); });

// Settings → CREDITS / EULA / PRIVACY POLICY: the app's own TextAssets (data/text, local only), <font=…> tags as headings
app.MapGet("/api/text/{name}", (string name) =>
{
    if (OpenMixTexts.Get(name) is { } own) return Results.Text(own, "text/plain; charset=utf-8");
    if (name is not ("credits" or "eula" or "privacy")) return Results.NotFound();
    // the original game's own documents, imported from the user's copy: shown for reference, labelled as historical
    var f = Path.Combine(root, "data", "text", name + ".txt");
    return File.Exists(f) ? Results.Text(File.ReadAllText(f), "text/plain; charset=utf-8") : Results.NotFound();
});

// Deck manager
app.MapGet("/api/decks", () => DecksView());
app.MapPost("/api/decks", (DecksRequest req) =>
{
    var known = decks.Decks.Select(d => d.Icon).ToHashSet(StringComparer.OrdinalIgnoreCase);
    var cur = (table.ActiveDecks ?? known).ToHashSet(StringComparer.OrdinalIgnoreCase);
    IEnumerable<string>? next = req.Preset switch
    {
        "all" => null,
        "starter" => decks.Decks.Where(d => d.Kind == "Starter").Select(d => d.Icon),
        "season1" => decks.Decks.Where(d => d.Season == 1).Select(d => d.Icon),
        "season2" => decks.Decks.Where(d => d.Season == 2 || d.Kind == "Starter").Select(d => d.Icon),
        null or "" => null,
        _ => Array.Empty<string>(),
    };
    if (req.Preset is null or "")
    {
        if (req.Active != null) cur = req.Active.Where(known.Contains).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var icon in req.Toggle ?? Array.Empty<string>())
            if (known.Contains(icon) && !cur.Remove(icon)) cur.Add(icon);
        next = cur.Count == known.Count ? null : cur;
    }
    else if (req.Preset is not ("all" or "starter" or "season1" or "season2")) return Results.BadRequest(new { error = "Unknown preset." });
    var r = table.SetActiveDecks(next);
    if (!r.Ok) return Results.BadRequest(new { error = r.Error });
    try
    {
        if (next == null) File.Delete(decksFile);
        else DeckCatalog.SaveActive(decksFile, next.OrderBy(x => x));
    }
    catch (Exception ex) { Console.WriteLine("decks: couldn't save — " + ex.Message); }
    return Results.Ok(DecksView());
});

app.MapGet("/api/local/state", () => Results.Ok(table.GetLocalPlayState()));
app.MapPost("/api/local/play", (DigitalPlayRequest req) =>
{
    var r = table.LocalPlay(req.Cid ?? "", req.Pad);
    return r.Ok ? Results.Ok(new { ok = true }) : Results.BadRequest(new { error = r.Error });
});
app.MapPost("/api/local/clear", (DigitalClearRequest req) =>
{
    var r = table.LocalClear(req.Pad);
    return r.Ok ? Results.Ok(new { ok = true }) : Results.BadRequest(new { error = r.Error });
});
app.MapPost("/api/local/draw", () =>
{
    var r = table.LocalDraw();
    return r.Ok ? Results.Ok(new { ok = true }) : Results.BadRequest(new { error = r.Error });
});
app.MapPost("/api/local/button", () =>
{
    var r = table.LocalButton();
    return r.Ok ? Results.Ok(new { ok = true }) : Results.BadRequest(new { error = r.Error });
});
app.MapPost("/api/local/search", (DigitalPlayRequest req) =>
{
    var r = table.LocalSearch(req.Cid ?? "");
    return r.Ok ? Results.Ok(new { ok = true }) : Results.BadRequest(new { error = r.Error });
});

app.MapPost("/api/host", (HostRequest req) =>
{
    var args = req.Args ?? new Dictionary<string, string>();
    var r = table.HostAction(req.Action ?? "", args);
    if (r.Ok)
    {
        string mid = table.Mode.Id;
        if (req.Action == "options") foreach (var k in new[] { "score", "timer" }) if (args.TryGetValue(k, out var v)) RememberPref(mid, k, v);
        if (req.Action == "difficulty" && args.TryGetValue("value", out var dv))
        {
            if (mid == "lanes") RememberPref(mid, "hard", dv.Equals("hard", StringComparison.OrdinalIgnoreCase) ? "1" : "0");
            else RememberPref(mid, "difficulty", dv);
        }
    }
    return r.Ok ? Results.Ok() : Results.BadRequest(new { error = r.Error });
});

app.MapPost("/api/leave", (TokenRequest req) =>
{
    var p = table.ByToken(req.Token);
    if (p == null) return Results.Unauthorized();
    table.RemovePlayer(p.Name);
    return Results.Ok();
});

// ---------- saved mixes (snapshots; docs/AUDIT.md item 17) ----------
var mixes = new MixStore(Path.Combine(root, "data"));
var padOrder = new long[MixEngine.MaxSlots]; long padSeq = 0;                 // play order per slot, so playback re-adds cards in order
table.PadChanged += (pad, c) => { if (c != null && pad is >= 0 and < MixEngine.MaxSlots) { padOrder[pad] = Interlocked.Increment(ref padSeq); lastPlayedCard = c; } };

object MixSummary(string id, Snapshot m, bool isDefault)
{
    int slotCount = m.Slots.Any(x => x.Slot >= 5) ? Rules.MaxSlots : 5;
    return new
    {
        id, name = m.Name, isDefault, source = m.Source, doubleBoard = slotCount > 5,
        origin = m.OriginDevice,
        fromTag = string.Equals(m.OriginDevice, "Phone", StringComparison.OrdinalIgnoreCase) ? "FROM PHONE"
                : string.Equals(m.OriginDevice, "TV", StringComparison.OrdinalIgnoreCase) ? "FROM TV" : "",
        time = isDefault ? null : (DateTime?)m.Time,              // shipped defaults show no date (loaded with the epoch)
        key = MixUtil.KeyLabel(m), tempo = m.Tempo,
        slots = Enumerable.Range(0, slotCount).Select(i =>
        {
            var sl = m.Slots.FirstOrDefault(x => x.Slot == i);
            var c = sl == null ? null : MixUtil.ResolveSlotCard(sl, db, customAudioDir);
            return c == null ? null : new { image = c.ImageName, type = c.Type.ToString(), name = c.Name, artist = c.Artist, custom = sl!.HasCustomData };
        }).ToArray(),
    };
}

var mixSyncGate = new SemaphoreSlim(1, 1);
async Task<(bool Ok, string? PeerName, string? PeerUrl, int Pulled, int Pushed, int FilesDownloaded, int FilesUploaded, string? Error)> SyncMixesWithPeerAsync(string? explicitPeerUrl, int discoverMs = 2000)
{
    if (!await mixSyncGate.WaitAsync(0))
        return (false, null, null, 0, 0, 0, 0, "Mix sync already in progress.");
    try
    {
        string? peerUrl = explicitPeerUrl?.Trim();
        string peerName = "OpenMix Mobile";
        if (!string.IsNullOrWhiteSpace(peerUrl))
        {
            if (!peerUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !peerUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                peerUrl = "http://" + peerUrl;
            if (peerUrl.IndexOf(':', 7) < 0) peerUrl += ":5050";
            peerUrl = peerUrl.TrimEnd('/');
        }
        else
        {
            var myIps = new HashSet<string>(LanAddresses(), StringComparer.OrdinalIgnoreCase) { "127.0.0.1", "localhost" };
            try
            {
                using var udp = new UdpClient { EnableBroadcast = true };
                udp.Client.ReceiveTimeout = Math.Min(900, discoverMs);
                var probe = System.Text.Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");
                foreach (var bcast in BroadcastEndpoints(5051))
                    try { await udp.SendAsync(probe, probe.Length, bcast); } catch { }
                var deadline = DateTime.UtcNow.AddMilliseconds(discoverMs);
                while (DateTime.UtcNow < deadline && string.IsNullOrWhiteSpace(peerUrl))
                {
                    using var cts = new CancellationTokenSource(Math.Max(80, (int)(deadline - DateTime.UtcNow).TotalMilliseconds));
                    try
                    {
                        var res = await udp.ReceiveAsync(cts.Token);
                        var doc = JsonDocument.Parse(res.Buffer).RootElement;
                        string ip = doc.TryGetProperty("ip", out var ipEl) ? (ipEl.GetString() ?? res.RemoteEndPoint.Address.ToString()) : res.RemoteEndPoint.Address.ToString();
                        int port = doc.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : 5050;
                        string hName = doc.TryGetProperty("hostName", out var hnEl) ? (hnEl.GetString() ?? "OpenMix Mobile") : "OpenMix Mobile";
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
            return (false, null, null, 0, 0, 0, 0, "No other OpenMix app found on Wi-Fi. Open OpenMix on your phone (same Wi-Fi) to sync mixes.");

        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(25) };
        var jsonOpts = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var remoteJson = await http.GetStringAsync(peerUrl + "/api/mixes/export-sync");
        var remote = JsonSerializer.Deserialize<MixExportSyncPayload>(remoteJson, jsonOpts);
        if (remote == null)
            return (false, peerName, peerUrl, 0, 0, 0, 0, "Invalid mix sync response from " + peerUrl);
        if (!string.IsNullOrWhiteSpace(remote.DeviceName)) peerName = remote.DeviceName;

        int filesDownloaded = 0, filesUploaded = 0;
        Directory.CreateDirectory(customArtDir);
        Directory.CreateDirectory(customAudioDir);

        // 1) Download missing custom art & audio referenced by peer's mixes
        foreach (var f in remote.CustomArtFiles ?? Array.Empty<string>())
        {
            var safe = Path.GetFileName(f);
            if (string.IsNullOrWhiteSpace(safe)) continue;
            var localPath = Path.Combine(customArtDir, safe);
            if (!File.Exists(localPath))
            {
                try
                {
                    var bytes = await http.GetByteArrayAsync($"{peerUrl}/api/remaps/asset/art/{Uri.EscapeDataString(safe)}");
                    await File.WriteAllBytesAsync(localPath, bytes);
                    filesDownloaded++;
                }
                catch { }
            }
        }
        foreach (var f in remote.CustomAudioFiles ?? Array.Empty<string>())
        {
            var safe = Path.GetFileName(f);
            if (string.IsNullOrWhiteSpace(safe)) continue;
            var localPath = Path.Combine(customAudioDir, safe);
            if (!File.Exists(localPath))
            {
                try
                {
                    var bytes = await http.GetByteArrayAsync($"{peerUrl}/api/remaps/asset/audio/{Uri.EscapeDataString(safe)}");
                    await File.WriteAllBytesAsync(localPath, bytes);
                    filesDownloaded++;
                }
                catch { }
            }
        }

        // 2) Merge peer mixes locally
        string peerOrigin = peerName.Contains("TV", StringComparison.OrdinalIgnoreCase) ? "TV" : "Phone";
        int pulled = remote.Mixes is { Length: > 0 } ? mixes.MergeMany(remote.Mixes, peerOrigin) : 0;

        // 3) Upload missing local custom art & audio referenced by local mixes
        var localAll = mixes.UserSnapshots();
        foreach (var s in localAll) if (string.IsNullOrWhiteSpace(s.OriginDevice)) s.OriginDevice = "PC";
        var remoteArtSet = new HashSet<string>(remote.CustomArtFiles ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
        var remoteAudioSet = new HashSet<string>(remote.CustomAudioFiles ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
        foreach (var f in MixUtil.ReferencedCustomArt(localAll, customArtDir))
        {
            var localPath = Path.Combine(customArtDir, f);
            if (!remoteArtSet.Contains(f) && File.Exists(localPath))
            {
                try
                {
                    using var content = new ByteArrayContent(await File.ReadAllBytesAsync(localPath));
                    var resp = await http.PostAsync($"{peerUrl}/api/remaps/asset/art/{Uri.EscapeDataString(f)}", content);
                    if (resp.IsSuccessStatusCode) filesUploaded++;
                }
                catch { }
            }
        }
        foreach (var f in MixUtil.ReferencedCustomAudio(localAll, customAudioDir))
        {
            var localPath = Path.Combine(customAudioDir, f);
            if (!remoteAudioSet.Contains(f) && File.Exists(localPath))
            {
                try
                {
                    using var content = new ByteArrayContent(await File.ReadAllBytesAsync(localPath));
                    var resp = await http.PostAsync($"{peerUrl}/api/remaps/asset/audio/{Uri.EscapeDataString(f)}", content);
                    if (resp.IsSuccessStatusCode) filesUploaded++;
                }
                catch { }
            }
        }

        // 4) Push merged local mixes to peer
        int pushed = 0;
        using (var pushContent = new StringContent(JsonSerializer.Serialize(new { mixes = localAll }, jsonOpts), System.Text.Encoding.UTF8, "application/json"))
        {
            var pushResp = await http.PostAsync(peerUrl + "/api/mixes/import-sync", pushContent);
            if (pushResp.IsSuccessStatusCode)
            {
                try
                {
                    using var doc = JsonDocument.Parse(await pushResp.Content.ReadAsStringAsync());
                    if (doc.RootElement.TryGetProperty("added", out var aEl)) pushed = aEl.GetInt32();
                }
                catch { }
            }
        }

        if (pulled > 0) table.Touch();
        Console.WriteLine($"mixes-sync: {peerName} ({peerUrl}) pulled={pulled} pushed={pushed} dl={filesDownloaded} ul={filesUploaded}");
        return (true, peerName, peerUrl, pulled, pushed, filesDownloaded, filesUploaded, null);
    }
    catch (Exception ex)
    {
        return (false, null, explicitPeerUrl, 0, 0, 0, 0, $"Mix sync failed: {ex.Message}");
    }
    finally
    {
        mixSyncGate.Release();
    }
}

app.MapGet("/api/mixes", () => mixes.All().Select(x => MixSummary(x.Id, x.S, x.Default)).ToArray());

app.MapGet("/api/mixes/export-sync", () =>
{
    var all = mixes.UserSnapshots();
    foreach (var s in all) if (string.IsNullOrWhiteSpace(s.OriginDevice)) s.OriginDevice = "PC";
    return Results.Ok(new
    {
        deviceName = "Windows PC",
        mixes = all,
        customArtFiles = MixUtil.ReferencedCustomArt(all, customArtDir),
        customAudioFiles = MixUtil.ReferencedCustomAudio(all, customAudioDir),
    });
});

app.MapPost("/api/mixes/import-sync", (MixImportSyncRequest req) =>
{
    int added = req.Mixes is { Length: > 0 } ? mixes.MergeMany(req.Mixes, "Phone") : 0;
    if (added > 0) table.Touch();
    return Results.Ok(new { ok = true, added, total = mixes.UserCount });
});

app.MapPost("/api/mixes/sync", async (MixSyncRequest? req) =>
{
    var res = await SyncMixesWithPeerAsync(req?.PeerUrl, 2000);
    if (!res.Ok) return Results.BadRequest(new { error = res.Error ?? "Could not sync mixes." });
    return Results.Ok(new
    {
        ok = true,
        peerName = res.PeerName,
        peerUrl = res.PeerUrl,
        pulled = res.Pulled,
        pushed = res.Pushed,
        filesDownloaded = res.FilesDownloaded,
        filesUploaded = res.FilesUploaded,
        total = mixes.UserCount,
    });
});

// ---- Full Auto-Sync Profile (PC <-> Pixel Fold <-> Note 10) ----
object BuildProfileExportPayload()
{
    var allRemaps = remaps.All();
    var allMixes = mixes.UserSnapshots();
    foreach (var s in allMixes) if (string.IsNullOrWhiteSpace(s.OriginDevice)) s.OriginDevice = "PC";
    var artFiles = OpenMix.Host.CardRemapStore.ReferencedArtFiles(allRemaps)
        .Concat(MixUtil.ReferencedCustomArt(allMixes, customArtDir))
        .Distinct(StringComparer.OrdinalIgnoreCase)
        .Where(f => File.Exists(Path.Combine(customArtDir, f)))
        .ToArray();
    var audioFiles = OpenMix.Host.CardRemapStore.ReferencedAudioFiles(allRemaps)
        .Concat(MixUtil.ReferencedCustomAudio(allMixes, customAudioDir))
        .Distinct(StringComparer.OrdinalIgnoreCase)
        .Where(f => File.Exists(Path.Combine(customAudioDir, f)))
        .ToArray();
    return new
    {
        deviceName = "Windows PC",
        isDesktop = true,
        customPacks = customPacks.All(),
        remaps = allRemaps,
        mixes = allMixes,
        activeDecks = table.ActiveDecks?.ToArray(),
        settingsUpdatedUtc,
        settings = new
        {
            digitalCards,
            liveLyrics,
            classicDropMixMode,
            uiStyle,
            reminders,
            controllerRumble,
            boardLedDimmer,
        },
        customArtFiles = artFiles,
        customAudioFiles = audioFiles,
    };
}

(int Packs, int Remaps, int Mixes, bool SettingsApplied) ApplyProfileImportPayload(ProfileImportPayload payload, string defaultOrigin)
{
    int pMerged = payload.CustomPacks is { Length: > 0 } ? customPacks.MergeMany(payload.CustomPacks) : 0;
    if (pMerged > 0) remaps.InvalidateCache();
    int rMerged = payload.Remaps is { Length: > 0 } ? remaps.MergeMany(payload.Remaps) : 0;
    int mMerged = payload.Mixes is { Length: > 0 } ? mixes.MergeMany(payload.Mixes, defaultOrigin) : 0;
    if (payload.ActiveDecks is { Length: > 0 } dks)
        try { table.SetActiveDecks(dks); } catch { }
    bool sApplied = false;
    if (payload.Settings != null && payload.SettingsUpdatedUtc > settingsUpdatedUtc)
    {
        var ps = payload.Settings;
        if (ps.DigitalCards is bool dc) digitalCards = dc;
        if (ps.LiveLyrics is bool ll) liveLyrics = ll;
        if (ps.ClassicDropMixMode is bool cdm) classicDropMixMode = cdm;
        if (ps.UiStyle is { Length: > 0 } us) uiStyle = NormalizeUiStyle(us);
        if (ps.Reminders is bool rm) reminders = rm;
        if (ps.ControllerRumble is { Length: > 0 } cr) controllerRumble = cr;
        if (ps.BoardLedDimmer is double bld) { boardLedDimmer = Math.Clamp(bld, 0.0, 1.0); BoardLights.Dimmer = boardLedDimmer; }
        settingsUpdatedUtc = payload.SettingsUpdatedUtc;
        sApplied = true;
        try
        {
            File.WriteAllText(settingsFile, JsonSerializer.Serialize(new
            {
                music = musicVol, effects = fxVol, crowd = crowdVol, reminders, language,
                digitalCards, bgColor, bgUseM3, cardBoxScale, cardBoxHeight,
                vocalBoostDb, bassBoostDb, classicDropMixMode, uiStyle, appIcon,
                dropBeatMode, vinylCrate3D, controllerRumble, controllerLightbar, adaptiveTriggers, padSpeakerSfx, discordRpc = discordRpcEnabled, discordClientId, discordWebhookUrl,
                liveLyrics, chameleonColors, ambientEdgeFrame, spatialAudio, windowsMediaKeys, dualBoardMode, boardLedDimmer, boardAutoWake, autoSyncProfile, settingsUpdatedUtc,
            }));
        }
        catch { }
    }
    if (pMerged > 0 || rMerged > 0 || mMerged > 0 || sApplied) table.Touch();
    return (pMerged, rMerged, mMerged, sApplied);
}

async Task<object> SyncProfileWithPeersAsync(string? explicitPeerUrl)
{
    if (!await profileSyncGate.WaitAsync(150))
        return new { ok = true, busy = true, lastSyncUtc = lastProfileSyncUtc, summary = lastProfileSyncSummary };
    try
    {
        var targets = new List<(string Url, string Name)>();
        if (!string.IsNullOrWhiteSpace(explicitPeerUrl))
        {
            string u = explicitPeerUrl.Trim();
            if (!u.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !u.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) u = "http://" + u;
            if (u.IndexOf(':', 7) < 0) u += ":5050";
            targets.Add((u.TrimEnd('/'), "OpenMix Device"));
        }
        else
        {
            var now = DateTime.UtcNow;
            var seenUrls = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var p in pcPeers.Values.Where(x => (now - x.LastSeenUtc).TotalSeconds < 24))
            {
                var u = p.Url.TrimEnd('/');
                if (seenUrls.Add(u)) targets.Add((u, p.Name));
            }
            // Active UDP LAN probe so manual Sync Packs / instant save finds any phone or PC on Wi-Fi immediately
            var myIps = new HashSet<string>(LanAddresses(), StringComparer.OrdinalIgnoreCase) { "127.0.0.1", "localhost" };
            try
            {
                using var udp = new UdpClient { EnableBroadcast = true };
                var probe = System.Text.Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");
                foreach (var bcast in BroadcastEndpoints(5051))
                    try { await udp.SendAsync(probe, probe.Length, bcast); } catch { }
                var deadline = DateTime.UtcNow.AddMilliseconds(targets.Count > 0 ? 450 : 1400);
                while (DateTime.UtcNow < deadline)
                {
                    using var cts = new CancellationTokenSource(Math.Max(60, (int)(deadline - DateTime.UtcNow).TotalMilliseconds));
                    try
                    {
                        var res = await udp.ReceiveAsync(cts.Token);
                        var doc = JsonDocument.Parse(res.Buffer).RootElement;
                        string ip = doc.TryGetProperty("ip", out var ipEl) ? (ipEl.GetString() ?? res.RemoteEndPoint.Address.ToString()) : res.RemoteEndPoint.Address.ToString();
                        int port = doc.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : 5050;
                        string hName = doc.TryGetProperty("hostName", out var hnEl) ? (hnEl.GetString() ?? "OpenMix Device") : "OpenMix Device";
                        bool isDesk = doc.TryGetProperty("isDesktop", out var idEl) && idEl.ValueKind == JsonValueKind.True;
                        string pMode = doc.TryGetProperty("mode", out var pmEl) ? (pmEl.GetString() ?? "") : "";
                        if (myIps.Contains(ip) || myIps.Contains(res.RemoteEndPoint.Address.ToString())) continue;
                        string u = $"http://{res.RemoteEndPoint.Address}:{port}";
                        pcPeers[u] = new PcDiscoveredPeer(u, hName, isDesk, pMode, DateTime.UtcNow);
                        if (seenUrls.Add(u)) targets.Add((u, hName));
                    }
                    catch { break; }
                }
            }
            catch { }
        }

        if (targets.Count == 0)
            return new { ok = false, error = "No other OpenMix phones or PCs found on Wi-Fi.", peersSynced = 0 };

        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(18) };
        var jOpts = new JsonSerializerOptions(JsonSerializerDefaults.Web) { PropertyNameCaseInsensitive = true };
        int peersSynced = 0, totalPacks = 0, totalRemaps = 0, totalMixes = 0, filesDl = 0, filesUl = 0;
        bool anySettings = false;
        var names = new List<string>();

        foreach (var (peerUrl, peerLabel) in targets)
        {
            try
            {
                var expJson = await http.GetStringAsync(peerUrl + "/api/profile/export");
                var remote = JsonSerializer.Deserialize<ProfileImportPayload>(expJson, jOpts);
                if (remote == null) continue;
                string pName = string.IsNullOrWhiteSpace(remote.DeviceName) ? peerLabel : remote.DeviceName;
                names.Add(pName);

                // 1) Download any missing custom art & audio from peer
                Directory.CreateDirectory(customArtDir);
                Directory.CreateDirectory(customAudioDir);
                foreach (var f in remote.CustomArtFiles ?? Array.Empty<string>())
                {
                    var safe = Path.GetFileName(f);
                    var lp = Path.Combine(customArtDir, safe);
                    if (!string.IsNullOrWhiteSpace(safe) && !File.Exists(lp))
                    {
                        try { await File.WriteAllBytesAsync(lp, await http.GetByteArrayAsync($"{peerUrl}/api/remaps/asset/art/{Uri.EscapeDataString(safe)}")); filesDl++; } catch { }
                    }
                }
                foreach (var f in remote.CustomAudioFiles ?? Array.Empty<string>())
                {
                    var safe = Path.GetFileName(f);
                    var lp = Path.Combine(customAudioDir, safe);
                    if (!string.IsNullOrWhiteSpace(safe) && !File.Exists(lp))
                    {
                        try { await File.WriteAllBytesAsync(lp, await http.GetByteArrayAsync($"{peerUrl}/api/remaps/asset/audio/{Uri.EscapeDataString(safe)}")); filesDl++; } catch { }
                    }
                }

                // 2) Merge remote profile locally
                var merged = ApplyProfileImportPayload(remote, remote.IsDesktop ? "PC" : "Phone");
                totalPacks += merged.Packs;
                totalRemaps += merged.Remaps;
                totalMixes += merged.Mixes;
                if (merged.SettingsApplied) anySettings = true;

                // 3) Upload any custom art & audio peer is missing
                var remoteArtSet = new HashSet<string>(remote.CustomArtFiles ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
                var remoteAudSet = new HashSet<string>(remote.CustomAudioFiles ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
                var localRemaps = remaps.All();
                var localMixes = mixes.UserSnapshots();
                foreach (var f in OpenMix.Host.CardRemapStore.ReferencedArtFiles(localRemaps).Concat(MixUtil.ReferencedCustomArt(localMixes, customArtDir)).Distinct(StringComparer.OrdinalIgnoreCase))
                {
                    var lp = Path.Combine(customArtDir, f);
                    if (!remoteArtSet.Contains(f) && File.Exists(lp))
                    {
                        try { using var bc = new ByteArrayContent(await File.ReadAllBytesAsync(lp)); if ((await http.PostAsync($"{peerUrl}/api/remaps/asset/art/{Uri.EscapeDataString(f)}", bc)).IsSuccessStatusCode) filesUl++; } catch { }
                    }
                }
                foreach (var f in OpenMix.Host.CardRemapStore.ReferencedAudioFiles(localRemaps).Concat(MixUtil.ReferencedCustomAudio(localMixes, customAudioDir)).Distinct(StringComparer.OrdinalIgnoreCase))
                {
                    var lp = Path.Combine(customAudioDir, f);
                    if (!remoteAudSet.Contains(f) && File.Exists(lp))
                    {
                        try { using var bc = new ByteArrayContent(await File.ReadAllBytesAsync(lp)); if ((await http.PostAsync($"{peerUrl}/api/remaps/asset/audio/{Uri.EscapeDataString(f)}", bc)).IsSuccessStatusCode) filesUl++; } catch { }
                    }
                }

                // 4) Push merged local profile back to peer
                using var pushBody = new StringContent(JsonSerializer.Serialize(BuildProfileExportPayload(), jOpts), System.Text.Encoding.UTF8, "application/json");
                await http.PostAsync(peerUrl + "/api/profile/import", pushBody);
                peersSynced++;
            }
            catch { }
        }

        lastProfileSyncUtc = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        lastProfileSyncSummary = peersSynced > 0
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
            lastSyncUtc = lastProfileSyncUtc,
            summary = lastProfileSyncSummary,
        };
    }
    finally { profileSyncGate.Release(); }
}

app.MapGet("/api/profile/export", () => Results.Ok(BuildProfileExportPayload()));
app.MapPost("/api/profile/import", (ProfileImportPayload payload) =>
{
    var m = ApplyProfileImportPayload(payload, payload.IsDesktop ? "PC" : "Phone");
    return Results.Ok(new { ok = true, packsMerged = m.Packs, remapsMerged = m.Remaps, mixesMerged = m.Mixes, settingsSynced = m.SettingsApplied });
});
app.MapPost("/api/profile/sync", async (MixSyncRequest? req) => Results.Ok(await SyncProfileWithPeersAsync(req?.PeerUrl)));

// Periodic automatic Wi-Fi profile sync across PC <-> Pixel Fold <-> Note 10
_ = Task.Run(async () =>
{
    var stopCt = app.Lifetime.ApplicationStopping;
    while (!stopCt.IsCancellationRequested)
    {
        try
        {
            await Task.Delay(28000, stopCt);
            if (!autoSyncProfile) continue;
            var now = DateTime.UtcNow;
            if (pcPeers.Values.Any(p => (now - p.LastSeenUtc).TotalSeconds < 24))
                await SyncProfileWithPeersAsync(null);
        }
        catch { }
    }
});

// SnapshotButton.Select → SnapshotManager.TakeSnapshot: needs minRequiredCards cards; named by mode; duplicates aren't added
app.MapPost("/api/mixes/save", () =>
{
    if (table.Mode.Id == "mixplay") return Results.BadRequest(new { error = "This mix is already saved." });
    var cards = Enumerable.Range(0, table.ActivePadCount).Select(i => (Slot: i, Card: table.Top(i))).Where(x => x.Card != null).ToList();
    if (GameTables.Snapshots is not { } mixRules) return Results.BadRequest(new { error = "Saved-mix settings aren't imported. Run setup again." });
    if (cards.Count < mixRules.MinRequiredCards) { director?.PlayClip("snapshot_fail"); return Results.BadRequest(new { error = Loc.Get("Snapshot_NotEnoughCards") ?? "Add more cards first" }); }
    var (tempo, key, minor) = director?.Master ?? (mix?.PlayBpm ?? 120, null, null);
    var (name, source) = table.Mode.Id switch
    {
        "freestyle" => (Loc.Get("Snapshot_StudioSnapshotName") ?? "My Freestyle", "kStudio"),
        "doubleboard" => ("My Double Board", "kDoubleBoard"),
        "party" => (Loc.Get("Snapshot_PartySnapshotName") ?? "My Party", "kParty"),
        "clash" => (Loc.Get("Snapshot_H2HSnapshotName") ?? "My Clash", "kHeadToHead"),
        _ => (Loc.Get("Snapshot_LanesSnapshotName") ?? "My Puzzle", "kLanes"),
    };
    var snap = new Snapshot
    {
        Time = DateTime.Now, Name = name, Source = source, OriginDevice = "PC", Tempo = Math.Round(tempo),
        Key = ((OpenMix.Cards.MusicKey)(key ?? 0)).ToString(), Mode = minor == true ? "Minor" : "Major",
        Slots = cards.OrderBy(x => padOrder[x.Slot]).Select(x =>
        {
            float lv = (float)(director?.Volume(x.Slot) ?? 0.683);
            return MixUtil.BuildSlot(x.Card!, x.Slot, lv, db);
        }).ToList(),
    };
    bool dup = mixes.IsDuplicate(snap);
    string? id = dup ? null : mixes.Add(snap);
    Console.WriteLine(dup ? "mixes: already saved" : $"mixes: saved {name} ({snap.Slots.Count} cards)");
    if (director?.StudioOpen != true) director?.PlayClip("snapshot_success");   // not while the Studio controls are open
    walkthrough.MixSaved();
    if (!dup) _ = Task.Run(() => SyncMixesWithPeerAsync(null, 900));
    return Results.Ok(new { ok = true, id, duplicate = dup, message = Loc.Get("Snapshot_Captured") ?? "Saved" });
});

// Menu_SnapshotViewer.PlaySnapshot: set key/tempo, then the cards enter in saved order every 8 beats
app.MapPost("/api/mixes/play", (MixRequest req) =>
{
    var e = mixes.All().FirstOrDefault(x => x.Id == req.Id);
    if (e.S == null) return Results.NotFound(new { error = "That mix is gone." });
    var m = e.S;
    var entries = m.Slots.Select(sl => (sl.Slot, Card: MixUtil.ResolveSlotCard(sl, db, customAudioDir))).Where(x => x.Card != null).Select(x => (x.Slot, x.Card!)).ToList();
    if (entries.Count == 0) return Results.BadRequest(new { error = "None of this mix's cards are known." });
    if (GameTables.Snapshots == null) return Results.BadRequest(new { error = "Saved-mix settings aren't imported. Run setup again." });
    if (director != null)
    {
        mixVolumesBefore ??= Enumerable.Range(0, Rules.MaxSlots).Select(director.Volume).ToArray();
        director.PinMaster = true;
        if (Enum.TryParse<OpenMix.Cards.MusicKey>(m.Key, true, out var k) && k != OpenMix.Cards.MusicKey.None) director.SetKey((int)k, m.Mode == "Minor");
        director.SetTempo(m.Tempo);
        for (int i = 0; i < Rules.MaxSlots; i++)
        {
            var sl = m.Slots.FirstOrDefault(x => x.Slot == i);
            director.SetSlotVolume(i, sl == null ? 0.683 : MixUtil.SnapshotVolume(sl));
        }
    }
    table.SetMode(new MixPlaybackMode(e.Id, m.Name, e.Default, entries, m.Tempo, MixUtil.KeyLabel(m)));
    return Results.Ok(new { ok = true });
});

// export (viewer's export button, local): renders the mix to .wav + saves the mix .xml in Documents/OpenMix Exports
var exporting = 0;
app.MapPost("/api/mixes/export", async (MixRequest req) =>
{
    var e = mixes.All().FirstOrDefault(x => x.Id == req.Id);
    if (e.S == null) return Results.NotFound(new { error = "That mix is gone." });
    if (Interlocked.Exchange(ref exporting, 1) == 1) return Results.BadRequest(new { error = "Already exporting a mix." });
    try
    {
        var (wav, xml) = await Task.Run(() => MixExport.Export(e.S, db, audioDir, customAudioDir));
        // SFXCard "share": a mix featuring N cards from a playlist (snapshot_shareMix)
        foreach (var g in e.S.Slots.Select(sl => MixUtil.ResolveSlotCard(sl, db, customAudioDir)).Where(c => c != null).GroupBy(c => c!.Icon))
            badges.Track("snapshot_shareMix", null, g.Key, g.Count());
        Console.WriteLine($"export: {wav}");
        if (!opt.NoWindow || req.Name != "noreveal") MixExport.Reveal(wav);
        return Results.Ok(new { ok = true, wav, xml, folder = Path.GetDirectoryName(wav) });
    }
    catch (Exception ex) { Console.WriteLine("export: " + ex); return Results.BadRequest(new { error = "Export failed: " + ex.Message }); }
    finally { Volatile.Write(ref exporting, 0); }
});

// Menu_DeckVerification (a checker: Menu_DeckBuilder counts the five stacks as one deck; nothing is saved)
app.MapPost("/api/deckbuilder", (DeckBuilderRequest req) => { deckBuilderOpen = req.Open; return Results.Ok(new { open = deckBuilderOpen }); });
app.MapGet("/api/deckbuilder", () =>
{
    List<(int Slot, Card Card)> on; lock (boardOn) on = boardOn.ToList();
    return new
    {
        open = deckBuilderOpen, board = boardStatus.State,
        cards = on.Select(x => new { slot = x.Slot, cid = x.Card.Cid, name = x.Card.Name, type = x.Card.Type.ToString(), power = x.Card.Power, image = x.Card.ImageName, known = !x.Card.Cid.StartsWith("unknown_") }).ToArray(),
    };
});

// ---- Add to Collection: the board's card UIDs are read (A4) and, on ADD, each new
// card's signature (A6) is checked against the app's public key (secp128r1) before it joins data/collection.json.
// With --board-sim, the sim's cards are "signed" with a throwaway test key (UIDs ending in BD carry a bad signature).
var simKey = System.Numerics.BigInteger.Parse("0C0FFEE0DD0123456789ABCDEF", System.Globalization.NumberStyles.HexNumber);
var simPub = CardSignature.PublicFor(simKey);
async Task<List<(int Slot, ulong Uid)>> ReadBoardUids()
{
    var list = new List<(int, ulong)>();
    if (opt.BoardSim) { lock (simUids) list.AddRange(simUids.Select(x => (x.Slot, x.Uid))); return list; }
    if (liveBoard is not { } b) return list;
    var stacks = b.Contents();
    for (int i = 0; i < 5; i++)
        if (i < stacks.Length && stacks[i].Count > 0)
            foreach (var u in await b.ReadUidsAsync((Slot)i)) list.Add((i, u));
    return list;
}
// The card's signature from the board if it verifies, else null. The collection keeps it as proof of ownership.
async Task<byte[]?> CheckCard(ulong uid)
{
    if (opt.BoardSim)
    {   // development only: simulated cards are signed with a test key, so they never count as owned for downloads
        await Task.Delay(60);
        var s = CardSignature.SignForTest(uid, simKey, 0x1234567 + (long)(uid & 0xFFFF));
        return (uid & 0xFF) != 0xBD && CardSignature.VerifyCard(uid, s, simPub) ? s : null;
    }
    if (liveBoard is not { } b) return null;
    var sig = await b.ReadSignatureAsync(uid & 0xFFFF_FFFF_FFFFUL);
    bool ok = CardSignature.VerifyCard(uid, sig);
    if (!ok) Console.WriteLine($"collection: card {uid:X16} signature {(sig.Length == 0 ? "not returned" : Convert.ToHexString(sig) + " did not verify")}");
    return ok ? sig : null;
}
_ = Task.Run(async () =>
{   // while the screen is open: re-read the UIDs whenever the board's contents change (and every few seconds)
    DateTime last = DateTime.MinValue;
    while (true)
    {
        await Task.Delay(250);
        if (!claimOpen || claim.Busy) { last = DateTime.MinValue; continue; }
        if (!claim.Dirty && DateTime.UtcNow - last < TimeSpan.FromSeconds(4)) continue;
        claim.Dirty = false; last = DateTime.UtcNow;
        try { claim.Set(await ReadBoardUids(), collection); table.Touch(); }
        catch (Exception ex) { Console.WriteLine($"collection: UID read failed ({ex.Message})"); claim.Dirty = true; }
    }
});
app.MapPost("/api/collection/claim", (DeckBuilderRequest req) =>
{
    claimOpen = req.Open; claim.Dirty = true;
    if (req.Open) claim.Message = null;
    return Results.Ok(new { open = claimOpen });
});
app.MapGet("/api/collection/claim", () => claim.View(claimOpen, opt.BoardSim ? "connected" : boardStatus.State, collection, db));
app.MapPost("/api/collection/claim/add", async () =>
{
    if (!claimOpen) return Results.BadRequest(new { error = "The Add to Collection screen isn't open." });
    if (!claim.TryBegin()) return Results.Ok(claim.View(claimOpen, boardStatus.State, collection, db));
    try
    {
        var uids = await ReadBoardUids();
        claim.Set(uids, collection);
        var fresh = uids.Where(x => !collection.Owns(x.Uid)).ToList();
        if (uids.Count > ClaimState.MaxTotal || uids.GroupBy(x => x.Slot).Any(g => g.Count() > ClaimState.MaxPerSlot))
        { claim.Message = string.Format(Loc.Get("Collection_ClaimTooManyCards") ?? "Too many cards: the board can check at most {0} at a time.", ClaimState.MaxTotal); claim.Error = true; }
        else if (fresh.Count == 0)
        { claim.Message = string.Format(Loc.Get("Collection_ClaimCardsResult") ?? "Added {0} cards.", 0); claim.Error = false; }
        else
        {
            var before = collection.OwnedCids();
            int added = 0, failed = 0; var icons = new HashSet<string>();
            foreach (var (slot, uid) in fresh)
            {
                var card = db.Resolve(BoardProtocol.CtiFromUid(uid));
                if (card == null) { failed++; continue; }                     // not a card this app knows
                byte[]? sig; try { sig = await CheckCard(uid); } catch (Exception ex) { Console.WriteLine($"collection: signature read failed ({ex.Message})"); sig = null; }
                if (sig == null) { failed++; continue; }
                if (collection.Add(uid, card.Cid, card.Icon, sig)) { added++; if (card.Icon.Length > 0) icons.Add(card.Icon); }
            }
            int newCards = collection.OwnedCids().Except(before).Count();
            Console.WriteLine($"collection: {added} added, {failed} failed, {newCards} new cards (collection {collection.Count})");
            var owned = collection.OwnedCids();
            foreach (var icon in icons)                                    // Badge_RegisterCards: every card of the playlist registered
                if (table.AllCards.Where(c => c.Icon == icon).All(c => owned.Contains(c.Cid))) badges.Track("collection_registerAll", null, icon);
            claim.Error = added == 0;
            claim.Message = added == 0 ? Loc.Get("Collection_ClaimCardsFailed") ?? "No cards were added."
                : string.Format(Loc.Get("Collection_ClaimCardsResult") ?? "Added {0} cards.", added)
                  + (failed > 0 ? $" {failed} could not be verified." : "");
            claim.NewCards = newCards;
            claim.Set(await ReadBoardUids(), collection);
        }
        claim.ResultAt = DateTime.UtcNow;
    }
    finally { claim.End(); table.Touch(); }
    return Results.Ok(claim.View(claimOpen, boardStatus.State, collection, db));
});
// Card content (Settings → Menu_Settings_CardCache): opt-in, as in the original app
app.MapGet("/api/cardcontent", () => cardContent.Details());
// (HostGuard: only the OpenMix window on this PC can call these)
app.MapPost("/api/cardcontent/download", () => { cardContent.Prepare(); return Results.Ok(); });   // asks the size first
app.MapPost("/api/cardcontent/confirm", () => { cardContent.Confirm(); return Results.Ok(); });
app.MapPost("/api/cardcontent/cancel", () => { cardContent.Cancel(); return Results.Ok(); });
app.MapPost("/api/cardcontent/delete", () => { cardContent.DeleteAll(); return Results.Ok(); });
app.MapPost("/api/collection/reset", () => { collection.Reset(); claim.Dirty = true; return Results.Ok(); });

// table UI sounds (SFXCard/button_select, slider, card_removed, Actions/SplashAnim): bank clips, random variant
app.MapPost("/api/uisfx", (MixRequest req) =>
{
    if (req.Name is "button_select" or "slider_" or "SplashAnim" or "card_removed_scratch" or "card_removed_fall" or "card_inspect") director?.UiSfx(req.Name);
    return Results.Ok();
});

app.MapPost("/api/mixes/rename", (MixRequest req) =>
{
    var name = (req.Name ?? "").Trim();
    if (name.Length == 0 || name.Length > 40) return Results.BadRequest(new { error = "Names are 1–40 characters." });
    if (!mixes.Rename(req.Id ?? "", name)) return Results.BadRequest(new { error = "Only your own mixes can be renamed." });
    if (table.Mode is MixPlaybackMode pm && pm.MixId == req.Id) { pm.Name = name; table.Touch(); }
    return Results.Ok(new { ok = true });
});

app.MapPost("/api/mixes/delete", (MixRequest req) =>
{
    if (!mixes.Delete(req.Id ?? "")) return Results.BadRequest(new { error = "Only your own mixes can be deleted." });
    if (table.Mode is MixPlaybackMode pm && pm.MixId == req.Id) table.SetMode("freestyle");
    return Results.Ok(new { ok = true });
});

// Instant JSON state snapshot for phones (works over Cloudflare/any proxy even if SSE is buffered!)
app.MapGet("/api/state", (string? token) =>
{
    if (string.IsNullOrWhiteSpace(token) || !table.Heartbeat(token))
        return Results.Json(new { kicked = true }, statusCode: 401);
    return Results.Json(Views.Of(table.Snap(token)), json);
});

// Live state: Server-Sent Events. Holding this stream open is what "connected" means.
app.MapGet("/api/stream", async (HttpContext ctx, string token) =>
{
    ctx.Response.Headers.ContentType = "text/event-stream; charset=utf-8";
    ctx.Response.Headers.CacheControl = "no-cache, no-transform";
    ctx.Response.Headers["X-Accel-Buffering"] = "no";
    ctx.Response.Headers["Content-Encoding"] = "identity";
    var ct = ctx.RequestAborted;

    if (!table.Connect(token))
    {
        await ctx.Response.WriteAsync("event: kicked\ndata: {}\n\n", ct);
        return;
    }
    try
    {
        // Flush initial padding comment so Cloudflare / reverse proxies disable response buffering immediately
        await ctx.Response.WriteAsync(": " + new string(' ', 2048) + "\n\n", ct);
        await ctx.Response.Body.FlushAsync(ct);

        long sent = -1; var lastBeat = DateTime.UtcNow;
        while (!ct.IsCancellationRequested)
        {
            if (table.ByToken(token) == null)          // name was reclaimed elsewhere
            {
                await ctx.Response.WriteAsync("event: kicked\ndata: {}\n\n", ct);
                break;
            }
            if (table.Version != sent)
            {
                var snap = table.Snap(token);
                sent = snap.Version;
                await ctx.Response.WriteAsync($"event: state\ndata: {JsonSerializer.Serialize(Views.Of(snap), json)}\n\n", ct);
                await ctx.Response.Body.FlushAsync(ct);
                lastBeat = DateTime.UtcNow;
            }
            else if (DateTime.UtcNow - lastBeat > TimeSpan.FromSeconds(10))
            {
                await ctx.Response.WriteAsync(": ping\n\n", ct);
                await ctx.Response.Body.FlushAsync(ct);
                lastBeat = DateTime.UtcNow;
            }
            await Task.Delay(100, ct);
        }
    }
    catch (OperationCanceledException) { }
    finally { table.Disconnect(token); }
});

// Board light timing: GET shows the extra offset, POST {"offset": seconds} sets it (+ = lights earlier).
// BoardConnectPanel.RetryConnection: out of range → ignore the RSSI threshold for the next scan
app.MapPost("/api/board/retry", () => { boardManualDisconnect = false; ignoreRssiNext = true; boardStatus.State = "searching"; table.Touch(); return Results.Ok(); });
app.MapPost("/api/board/wake", () => { boardManualDisconnect = false; ignoreRssiNext = true; boardStatus.ForcedOff = false; boardStatus.State = "scanning"; if (dualBoardMode) EnsureBoard2Loop(); table.Touch(); return Results.Ok(new { ok = true }); });
app.MapPost("/api/board/disconnect", () =>
{
    boardManualDisconnect = true;
    boardStatus.State = "disconnected";
    boardStatus.Battery = -1;
    boardStatus.BatteryLevel = -1;
    boardStatus.BatteryLow = false;
    boardStatus.BatteryCritical = false;
    try { forceOffCts?.Cancel(); } catch { }
    if (dualBoardMode)
    {
        dualBoardMode = false;
        EnsureBoard2Loop();
    }
    table.Touch();
    Console.WriteLine("board: disconnected manually");
    return Results.Ok(new { ok = true });
});
app.MapPost("/api/board/dimmer", (LightsRequest req) =>
{
    boardLedDimmer = Math.Clamp(req.Offset ?? 1.0, 0.0, 1.0);
    BoardLights.Dimmer = boardLedDimmer;
    return Results.Ok(new { ok = true, level = boardLedDimmer });
});
app.MapGet("/api/board/diagnostics", () =>
{
    var b1 = liveBoard;
    var b2 = liveBoard2;
    var stacks = b1?.Contents() ?? Enumerable.Range(0, 5).Select(_ => (IReadOnlyList<Cti>)Array.Empty<Cti>()).ToArray();
    var now = DateTime.UtcNow;
    var slotsDiag = Enumerable.Range(0, 5).Select(i =>
    {
        var st = stacks[i];
        var topCti = st.Count > 0 ? st[^1] : default;
        var card = st.Count > 0 ? db.Resolve(topCti) : null;
        var lastUtc = b1?.SlotLastReadUtc[i] ?? DateTime.MinValue;
        return new
        {
            slot = i + 1,
            stackCount = st.Count,
            reads = b1?.SlotReadCounts[i] ?? 0,
            topCti = st.Count > 0 ? topCti.Value : 0,
            topName = card?.Name ?? "",
            topArtist = card?.Artist ?? "",
            lastReadAgoSec = lastUtc == DateTime.MinValue ? -1 : Math.Round((now - lastUtc).TotalSeconds, 1),
        };
    }).ToArray();
    int bat = boardStatus.Battery;
    double estV = bat >= 0 ? Math.Round(4.4 + (bat / 100.0) * 1.6, 2) : 0;
    object[] hist;
    lock (boardBattLock) hist = boardBattHistory.Select(x => (object)new { ts = x.Ts, pct = x.Pct }).ToArray();
    return Results.Ok(new
    {
        board1 = new
        {
            enabled = boardStatus.Enabled,
            state = boardStatus.State,
            connected = b1?.IsConnected ?? false,
            name = b1?.DeviceName ?? boardStatus.Name ?? "",
            firmware = b1?.FirmwareVersion ?? boardStatus.Firmware ?? "",
            address = b1 != null && b1.BluetoothAddress != 0 ? $"{b1.BluetoothAddress:X12}" : "",
            rssi = b1?.LastRssi ?? 0,
            battery = bat,
            voltageEst = estV,
            low = boardStatus.BatteryLow,
            critical = boardStatus.BatteryCritical,
            slots = slotsDiag,
            batteryHistory = hist,
        },
        board2 = new
        {
            enabled = dualBoardMode,
            state = board2Status.State,
            connected = b2?.IsConnected ?? false,
            name = b2?.DeviceName ?? board2Status.Name ?? "",
            firmware = b2?.FirmwareVersion ?? board2Status.Firmware ?? "",
            address = b2 != null && b2.BluetoothAddress != 0 ? $"{b2.BluetoothAddress:X12}" : "",
            rssi = b2?.LastRssi ?? 0,
            battery = board2Status.Battery,
        },
        ledDimmer = boardLedDimmer,
        autoWake = boardAutoWake,
        dualBoardMode,
    });
});
EnsureBoard2Loop();

app.MapGet("/api/board/lights", () => new { offset = BoardLights.ExtraOffset });
// testing without the physical board (--board-sim): feed place/lift events as the BLE board would.
// cti not in the database = an unknown card (the same placeholder the board loop uses).
if (opt.BoardSim)
    app.MapPost("/api/board/sim", (BoardSimRequest req) =>
    {
        Card? card = req.Cid != null ? db.ResolveCid(req.Cid) : null;
        if (card == null && req.Cti is int cti)
            lock (unknownCards) if (!unknownCards.TryGetValue(cti, out card))
                unknownCards[cti] = card = new Card { Cid = $"unknown_{cti}", Cti = (ushort)cti, Name = "Unknown card" };
        if (card == null || req.Slot is not (>= 0 and < 5)) return Results.BadRequest(new { error = "Need slot 0-4 and a cid or cti." });
        if (!deckBuilderOpen && !claimOpen) table.BoardCard(req.Slot, card, req.Added);
        lock (boardOn)
        {
            if (req.Added) boardOn.Add((req.Slot, card));
            else { int i = boardOn.FindLastIndex(x => x.Slot == req.Slot && ReferenceEquals(x.Card, card)); if (i >= 0) boardOn.RemoveAt(i); }
        }
        lock (simUids)
        {   // the sim's physical UIDs: CTI in the top 16 bits (as on real cards), else the request's or a running serial
            if (req.Added) simUids.Add((req.Slot, card, req.Uid != null ? Convert.ToUInt64(req.Uid, 16) : ((ulong)card.Cti << 48) | 0x5100_0000_0000UL | (ulong)++simSerial));
            else { int i = simUids.FindLastIndex(x => x.Slot == req.Slot && ReferenceEquals(x.Card, card)); if (i >= 0) simUids.RemoveAt(i); }
        }
        claim.Dirty = true;
        UnknownChanged(req.Slot, card, req.Added);
        return Results.Ok(new { ok = true, card = card.Name });
    });

app.MapPost("/api/board/lights", (LightsRequest req) => { if (req.Offset is double o) BoardLights.ExtraOffset = Math.Clamp(o, -2, 2); return new { offset = BoardLights.ExtraOffset }; });

// Host info for the big-screen view (join URL / QR).
app.MapGet("/api/info", () => new
{
    joinUrls = LanAddresses().Select(ip => $"http://{ip}:{opt.Port}/").ToArray(),
    port = opt.Port,
    board = opt.Board,
    boardStatus = boardStatus,
});

// Spectator stream for the big-screen table view: full table state, no hand, not a player.
// Slot VU levels + heard beat for the table's meters and timeline (~30 Hz; the screen animates between samples).
app.MapGet("/api/levels", async (HttpContext ctx) =>
{
    ctx.Response.Headers.ContentType = "text/event-stream";
    ctx.Response.Headers.CacheControl = "no-cache";
    var ct = ctx.RequestAborted;
    try
    {
        while (!ct.IsCancellationRequested)
        {
            if (vu != null) await ctx.Response.WriteAsync($"data: {JsonSerializer.Serialize(vu.Now())}\n\n", ct);
            else await ctx.Response.WriteAsync(": no audio\n\n", ct);
            await ctx.Response.Body.FlushAsync(ct);
            await Task.Delay(vu != null ? 33 : 5000, ct);
        }
    }
    catch (OperationCanceledException) { }
});

app.MapGet("/api/watch", async (HttpContext ctx) =>
{
    ctx.Response.Headers.ContentType = "text/event-stream";
    ctx.Response.Headers.CacheControl = "no-cache";
    var ct = ctx.RequestAborted;
    try
    {
        long sent = -1; var lastBeat = DateTime.UtcNow;
        while (!ct.IsCancellationRequested)
        {
            if (table.Version != sent)
            {
                var snap = table.Snap();
                sent = snap.Version;
                await ctx.Response.WriteAsync($"event: state\ndata: {JsonSerializer.Serialize(Views.Of(snap), json)}\n\n", ct);
                await ctx.Response.Body.FlushAsync(ct);
                lastBeat = DateTime.UtcNow;
            }
            else if (DateTime.UtcNow - lastBeat > TimeSpan.FromSeconds(10))
            {
                await ctx.Response.WriteAsync(": ping\n\n", ct);
                await ctx.Response.Body.FlushAsync(ct);
                lastBeat = DateTime.UtcNow;
            }
            await Task.Delay(100, ct);
        }
    }
    catch (OperationCanceledException) { }
});

// card art: default = fast 384px thumb everywhere; ?q=hd = 2048px AI HD (Collection zoom & Screensaver ONLY)
static (string Path, string Mime)? FindArtFile(string dir, string safe)
{
    if (!Directory.Exists(dir)) return null;
    foreach (var (ext, mime) in new[] { (".webp", "image/webp"), (".jpg", "image/jpeg"), (".jpeg", "image/jpeg"), (".png", "image/png") })
    {
        var p = Path.Combine(dir, safe + ext);
        if (File.Exists(p)) return (p, mime);
    }
    return null;
}
app.MapGet("/art/{image}", (HttpContext ctx, string image) =>
{
    var safe = Path.GetFileNameWithoutExtension(image);
    bool wantThumb = string.Equals(ctx.Request.Query["q"].ToString(), "thumb", StringComparison.OrdinalIgnoreCase);
    var dirs = wantThumb ? new[] { customArtDir, thumbDir, pngDir, hdDir } : new[] { customArtDir, hdDir, pngDir, thumbDir };
    foreach (var dir in dirs)
    {
        var found = FindArtFile(dir, safe);
        if (found != null)
        {
            var fi = new FileInfo(found.Value.Path);
            var etag = $"\"{fi.Length}-{fi.LastWriteTimeUtc.Ticks}\"";
            ctx.Response.Headers.CacheControl = "no-cache";
            ctx.Response.Headers.ETag = etag;
            if (string.Equals(ctx.Request.Headers.IfNoneMatch.ToString(), etag, StringComparison.Ordinal))
                return Results.StatusCode(StatusCodes.Status304NotModified);
            return Results.File(found.Value.Path, found.Value.Mime);
        }
    }
    return Results.NotFound();
});
// Original game UI art (slot frames, logo, icons, crowd), served from the ripped assets.
string uiDir = Path.Combine(root, "assets_raw");
const string OmCustomPackSvg = """
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs><clipPath id="om-cut"><polygon points="0,0 139,0 63,256 0,256"/></clipPath></defs>
  <path clip-path="url(#om-cut)" fill="#FFFFFF" fill-rule="evenodd" d="M61.5 72.1C96 72.1 115.4 92 115.4 128 115.4 164 96 183.8 61.5 183.8 27 183.8 7.6 164 7.6 128 7.6 92 27 72.1 61.5 72.1ZM61.5 102.2C46.5 102.2 38.7 111 38.7 128 38.7 145 46.5 153.8 61.5 153.8 76.5 153.8 84.3 145 84.3 128 84.3 111 76.5 102.2 61.5 102.2Z"/>
  <path fill="#FFFFFF" d="M74.8 183.8L150.2 72.1H179.4V125L216 72.1H248.1V183.8H214.4V132L176.2 183.8H146.5V132L113.2 183.8Z"/>
</svg>
""";
app.MapGet("/ui/{name}", (HttpContext ctx, string name) =>
{
    var safe = Path.GetFileNameWithoutExtension(name);
    // Upscaled 2048x2048 HD pack icons first, then APK sprites, then OBB UI
    var path = new[] { Path.Combine(uiDir, "hd_icons", safe + ".png"), Path.Combine(uiDir, safe + ".png"), Path.Combine(uiDir, "obb_ui", safe + ".png"), Path.Combine(uiDir, "obb_ui", safe + " .png"), Path.Combine(uiDir, "tutorial", safe + ".png") }
        .FirstOrDefault(File.Exists);
    if (path == null && safe.Equals("om_custom", StringComparison.OrdinalIgnoreCase))
    {
        ctx.Response.Headers.CacheControl = "public, max-age=86400";
        return Results.Content(OmCustomPackSvg, "image/svg+xml");
    }
    string? cpSvg = safe.ToLowerInvariant() switch
    {
        "cp_star" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" d="M128 16l31 68 74 8-55 50 15 74-65-37-65 37 15-74-55-50 74-8z"/></svg>""",
        "cp_bolt" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" d="M150 14L44 142h64l-18 100 122-136h-68z"/></svg>""",
        "cp_crown" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" d="M22 192L38 66l54 48 36-62 36 62 54-48 16 126zm12 22h188v20H34z"/></svg>""",
        "cp_flame" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" d="M134 16c26 42 74 72 74 134 0 49-36 90-80 90s-80-36-80-86c0-36 22-66 40-88-2 22 10 38 22 44-4-34 8-68 24-94zm-6 124c-18 14-28 32-28 50 0 18 13 30 28 30s28-12 28-30c0-18-12-34-28-50z"/></svg>""",
        "cp_vinyl" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" fill-rule="evenodd" d="M128 18a110 110 0 1 0 0 220 110 110 0 0 0 0-220zm0 74a36 36 0 1 1 0 72 36 36 0 0 1 0-72zm0 22a14 14 0 1 0 0 28 14 14 0 0 0 0-28z"/></svg>""",
        "cp_skull" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" fill-rule="evenodd" d="M128 22c-56 0-96 40-96 92 0 34 18 62 44 76v34h104v-34c26-14 44-42 44-76 0-52-40-92-96-92zm-38 80a22 22 0 1 1 0 44 22 22 0 0 1 0-44zm76 0a22 22 0 1 1 0 44 22 22 0 0 1 0-44zm-50 86h24v22h-24z"/></svg>""",
        "cp_diamond" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#FFFFFF" d="M58 34h140l42 64-112 132L16 98z"/></svg>""",
        "cp_wave" => """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect x="20" y="96" width="24" height="64" rx="12" fill="#FFFFFF"/><rect x="62" y="54" width="24" height="148" rx="12" fill="#FFFFFF"/><rect x="104" y="24" width="24" height="208" rx="12" fill="#FFFFFF"/><rect x="146" y="64" width="24" height="128" rx="12" fill="#FFFFFF"/><rect x="188" y="38" width="24" height="180" rx="12" fill="#FFFFFF"/></svg>""",
        _ => null,
    };
    if (path == null && cpSvg != null)
    {
        ctx.Response.Headers.CacheControl = "public, max-age=86400";
        return Results.Content(cpSvg, "image/svg+xml");
    }
    if (path == null) return Results.NotFound();
    var fi = new FileInfo(path);
    var etag = $"\"{fi.Length}-{fi.LastWriteTimeUtc.Ticks}\"";
    ctx.Response.Headers.CacheControl = "no-cache";
    ctx.Response.Headers.ETag = etag;
    if (string.Equals(ctx.Request.Headers.IfNoneMatch.ToString(), etag, StringComparison.Ordinal))
        return Results.StatusCode(StatusCodes.Status304NotModified);
    return Results.File(path, "image/png");
});
// The game's own fonts, when present in the content folder (system fonts otherwise)
app.MapGet("/font/{name}", (HttpContext ctx, string name) =>
{
    var safe = Path.GetFileName(name);
    var path = Path.Combine(uiDir, "fonts", safe);
    if (!safe.EndsWith(".ttf", StringComparison.OrdinalIgnoreCase) || !File.Exists(path)) return Results.NotFound();
    ctx.Response.Headers.CacheControl = "public, max-age=86400";
    return Results.File(path, "font/ttf");
});
if (!Directory.Exists(thumbDir))
    Console.WriteLine("art: no card images yet — add your cards on the board to fetch them.");

Console.WriteLine();
Console.WriteLine("Phones on the same Wi-Fi can join at:");
foreach (var ip in LanAddresses()) Console.WriteLine($"   http://{ip}:{opt.Port}/");
Console.WriteLine($"   (this PC: http://localhost:{opt.Port}/)");
if (opt.NoWindow) Console.WriteLine($"Table (host controls): {HostGuard.WindowUrl($"http://localhost:{opt.Port}/table.html")}");
Console.WriteLine("If phones can't reach it, allow OpenMix through Windows Firewall (Private networks).");
Console.WriteLine();

// ---- Discord Rich Presence (PC Native Windows IPC + Mobile Wi-Fi Relay) ----
string? discordActivityOverride = null;
string? mobileRelayDetails = null, mobileRelayState = null;
DateTime mobileRelayUntilUtc = DateTime.MinValue;
using var pcArtHttp = new System.Net.Http.HttpClient { Timeout = TimeSpan.FromSeconds(5) };
Task<string> ResolvePcDiscordArtAsync(Card? card) =>
    OpenMix.Host.DiscordArtResolver.ResolveAsync(card, pcArtHttp, OpenMix.Host.DiscordRpcService.OpenMixIconUrl);
AutoDjEngine? autoDjRef = null;
void PushDiscordPresence()
{
    if (DateTime.UtcNow < mobileRelayUntilUtc && !string.IsNullOrEmpty(mobileRelayDetails))
    {
        discordRpc.UpdatePresence(mobileRelayDetails, mobileRelayState ?? "Mixing on OpenMix Mobile");
        return;
    }
    var m = table.Mode;
    var master = director?.Master ?? (Tempo: mix?.PlayBpm ?? 120.0, Key: (int?)null, Minor: (bool?)null);
    string[] keyNames = { "C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B" };
    string keyStr = master.Key is int ki and >= 0 and < 12 ? $"{keyNames[ki]} {(master.Minor == true ? "Minor" : "Major")}" : "";
    var activeCards = Enumerable.Range(0, 5).Select(i => table.Top(i)).Where(c => c != null).Cast<Card>().ToList();
    var recentCard = lastPlayedCard != null && activeCards.Any(c => c.Cid == lastPlayedCard.Cid) ? lastPlayedCard : activeCards.FirstOrDefault();
    string autoDjLabel = "";
    if (autoDjRef?.Enabled == true)
    {
        string gTag = autoDjRef.Genre == "all" ? "" : $" · {autoDjRef.Genre.ToUpperInvariant()}";
        autoDjLabel = table.Paused ? "Auto-DJ (Paused)" : $"Auto-DJ{gTag}";
    }
    string modeLabel = !string.IsNullOrEmpty(discordActivityOverride) ? discordActivityOverride
        : !string.IsNullOrEmpty(autoDjLabel) ? autoDjLabel
        : m.Id switch { "freestyle" => "Freestyle", "clash" => "Clash", "party" => "Party", "lanes" => "Puzzle", "overdrive" => "Overdrive", "showdown" => "Showdown", "mixgrid" => "MixGrid", _ => "OpenMix" };
    string details = activeCards.Count > 0
        ? $"{modeLabel} · {Math.Round(master.Tempo)} BPM{(keyStr.Length > 0 ? " · " + keyStr : "")}"
        : $"{modeLabel} · OpenMix PC";
    string stateTxt = activeCards.Count switch
    {
        0 => "Waiting for cards on deck",
        1 => $"{activeCards[0].Artist} — {activeCards[0].Name}",
        2 => $"{activeCards[0].Name} × {activeCards[1].Name}",
        _ => $"{activeCards[0].Name} × {activeCards[1].Name} (+{activeCards.Count - 2} stems)",
    };
    string? ResolvePcArtPath(Card? c)
    {
        if (c == null || string.IsNullOrWhiteSpace(c.ImageName)) return null;
        string fn = Path.GetFileName(c.ImageName);
        if (!string.IsNullOrEmpty(fn))
        {
            string cust = Path.Combine(customArtDir, fn);
            if (File.Exists(cust)) return cust;
        }
        string stem = Path.GetFileNameWithoutExtension(c.ImageName);
        foreach (var d in new[] { Path.Combine(root, "cardassets", "card_hd"), Path.Combine(root, "assets_raw", "card_art_hd"), Path.Combine(root, "assets_raw", "card_art_png"), Path.Combine(root, "art_unpacked") })
        {
            foreach (var ext in new[] { ".png", ".jpg", ".webp" })
            {
                string cand = Path.Combine(d, stem + ext);
                if (File.Exists(cand)) return cand;
            }
        }
        return null;
    }
    try
    {
        pcMediaBridge.Update(!table.Paused && activeCards.Count > 0, stateTxt, details, "OpenMix PC", ResolvePcArtPath(recentCard));
    }
    catch { }
    _ = Task.Run(async () =>
    {
        string img = await ResolvePcDiscordArtAsync(recentCard);
        string imgTxt = recentCard != null ? $"{recentCard.Artist} — {recentCard.Name}" : "OpenMix PC";
        discordRpc.UpdatePresence(details, stateTxt, img, imgTxt);
    });
}
_ = Task.Run(async () =>
{
    while (true)
    {
        try { PushDiscordPresence(); } catch { }
        await Task.Delay(3500);
    }
});
app.MapGet("/api/discord/status", () => discordRpc.GetStatus());
app.MapPost("/api/discord/activity", (DiscordActivityRequest req) =>
{
    discordActivityOverride = string.IsNullOrWhiteSpace(req.Label) ? null : req.Label.Trim();
    PushDiscordPresence();
    return Results.Ok(discordRpc.GetStatus());
});
app.MapPost("/api/discord/relay", (DiscordRelayRequest req) =>
{
    if (req.Active && !string.IsNullOrWhiteSpace(req.Details))
    {
        mobileRelayDetails = req.Details.Trim();
        mobileRelayState = (req.State ?? "").Trim();
        mobileRelayUntilUtc = DateTime.UtcNow.AddSeconds(16);
    }
    else
    {
        mobileRelayUntilUtc = DateTime.MinValue;
    }
    PushDiscordPresence();
    return Results.Ok(discordRpc.GetStatus());
});

// ---- Native Windows PS5 DualSense / DualShock 4 / Xbox XInput Bridge + Lightbar & Dynamic Rumble Sync ----
static (byte R, byte G, byte B, bool IsWild) DropMixCardRgb(CardType t) => t switch
{
    CardType.Lead => (255, 195, 0, false),   // Calibrated DropMix Yellow for DualSense LED
    CardType.Loop => (255, 12, 108, false),  // Electric DropMix Red/Magenta
    CardType.Beat => (0, 190, 255, false),   // Bright DropMix Cyan-Blue
    CardType.Bass => (42, 220, 58, false),   // Vivid DropMix Green
    CardType.Fx   => (190, 48, 255, false),  // Neon Violet
    CardType.Wild => (255, 255, 255, true),  // Wild 4-color prism
    _             => (0, 175, 255, false),
};

static (byte R, byte G, byte B) WildPrismRgb(double phase)
{
    // Smooth 4-stop DropMix Wild prism: Yellow -> Magenta -> Cyan -> Green
    (float R, float G, float B)[] stops =
    {
        (255f, 195f, 0f),
        (255f, 12f, 108f),
        (0f, 190f, 255f),
        (42f, 220f, 58f),
    };
    double p = ((phase % 1.0) + 1.0) % 1.0 * stops.Length;
    int i0 = (int)Math.Floor(p) % stops.Length;
    int i1 = (i0 + 1) % stops.Length;
    float f = (float)(p - Math.Floor(p));
    return (
        (byte)Math.Clamp((int)MathF.Round(stops[i0].R + (stops[i1].R - stops[i0].R) * f), 0, 255),
        (byte)Math.Clamp((int)MathF.Round(stops[i0].G + (stops[i1].G - stops[i0].G) * f), 0, 255),
        (byte)Math.Clamp((int)MathF.Round(stops[i0].B + (stops[i1].B - stops[i0].B) * f), 0, 255)
    );
}

static bool TryParseCssColor(string? s, out byte r, out byte g, out byte b, out bool isWild)
{
    r = 0; g = 185; b = 255; isWild = false;
    if (string.IsNullOrWhiteSpace(s)) return false;
    string t = s.Trim();
    if (t.Equals("WILD", StringComparison.OrdinalIgnoreCase)) { isWild = true; return true; }
    if (t.StartsWith("#") && t.Length == 7 &&
        byte.TryParse(t.AsSpan(1, 2), System.Globalization.NumberStyles.HexNumber, null, out byte hr) &&
        byte.TryParse(t.AsSpan(3, 2), System.Globalization.NumberStyles.HexNumber, null, out byte hg) &&
        byte.TryParse(t.AsSpan(5, 2), System.Globalization.NumberStyles.HexNumber, null, out byte hb))
    {
        // Slightly warm-calibrate pure #FFF100 yellow so it looks yellow instead of lime on DualSense LED
        if (hr >= 245 && hg >= 225 && hb <= 30) hg = 195;
        r = hr; g = hg; b = hb;
        return true;
    }
    if (t.StartsWith("rgb(", StringComparison.OrdinalIgnoreCase) && t.EndsWith(")"))
    {
        var parts = t[4..^1].Split(',');
        if (parts.Length >= 3 &&
            byte.TryParse(parts[0].Trim(), out byte rr) &&
            byte.TryParse(parts[1].Trim(), out byte rg) &&
            byte.TryParse(parts[2].Trim(), out byte rb))
        {
            if (rr >= 245 && rg >= 225 && rb <= 30) rg = 195;
            r = rr; g = rg; b = rb;
            return true;
        }
    }
    return false;
}

float RumbleScale() => controllerRumble switch { "off" => 0f, "light" => 0.45f, _ => 1.0f };

// Instant card-drop lightbar flash + tactile snap + DualSense Speaker SFX & DropMix riser haptics (works for Controller, Mouse, Physical Board & Mobile Remote!)
table.PadChanged += (pad, c) =>
{
    if (c != null && padSpeakerSfx) dualSenseSpeaker.PlayCardDrop(c.Type.ToString());
    if (!nativeGamepad.IsConnected) return;
    long now = Environment.TickCount64;
    if (c != null)
    {
        var (cr, cg, cb, wild) = DropMixCardRgb(c.Type);
        gpFlashR = cr; gpFlashG = cg; gpFlashB = cb; gpFlashWild = wild;
        gpCardFlashUntilMs = now + 320;
        float sc = RumbleScale();
        if (sc > 0f)
        {
            if (wild) nativeGamepad.Rumble(0.58f * sc, 0.72f * sc, 85);
            else nativeGamepad.Rumble(0.42f * sc, 0.56f * sc, 58);
        }
    }
};
table.Music += cmd =>
{
    if (padSpeakerSfx)
    {
        if (cmd is "freestyle_button" or "party_round") dualSenseSpeaker.PlayDropMixRiser();
        else if (cmd == "card_removed") dualSenseSpeaker.PlayCardRemove();
    }
    if (!nativeGamepad.IsConnected) return;
    float sc = RumbleScale();
    if (cmd is "freestyle_button" or "party_round")
    {
        long now = Environment.TickCount64;
        gpRiserStartMs = now;
        gpRiserUntilMs = now + 1350;
        if (sc > 0f) nativeGamepad.TriggerDropMixRiser(1100, sc);
    }
    else if (cmd == "card_removed" && sc > 0f)
    {
        nativeGamepad.Rumble(0.14f * sc, 0.24f * sc, 34);
    }
};

// Real-time ~40Hz DualSense Lightbar + 5-Slot Player LEDs + Beat-Locked Dynamic Rumble Sync loop
_ = Task.Run(async () =>
{
    int lastBeatIdx = -1;
    int lastRumbleSlot = -1;
    float prevBass = 0f;
    float prevCardVu = 0f;
    long lastTransientMs = 0;
    float smoothR = 0f, smoothG = 185f, smoothB = 255f;

    while (!boardCts.IsCancellationRequested)
    {
        if (!nativeGamepad.IsConnected)
        {
            lastBeatIdx = -1;
            prevBass = 0f;
            await Task.Delay(220, boardCts.Token).ContinueWith(_ => { });
            continue;
        }

        try
        {
            long now = Environment.TickCount64;
            float[] lv = vu?.NowLevels() ?? new float[5];
            bool playing = mix != null && !mix.IsEmpty && !table.Paused;
            double bpm = mix?.PlayBpm ?? 120.0;
            double heardBeat = playing ? Math.Max(0, mix!.BeatPosition - mix.OutputLatency * bpm / 60.0) : -1;
            double beatFrac = heardBeat >= 0 ? (heardBeat - Math.Floor(heardBeat)) : 0;
            int beatIdx = heardBeat >= 0 ? (int)Math.Floor(heardBeat) : -1;
            float beatPulse = heardBeat >= 0 ? MathF.Pow(1f - (float)beatFrac, 2.3f) : 0f;

            float bassEnergy = Math.Max(lv[3], lv[4]);
            float totalEnergy = 0f;
            for (int i = 0; i < 5; i++) if (lv[i] > totalEnergy) totalEnergy = lv[i];

            // ---- 1) Hovered-Card Reactive Rumble (Freestyle) + Beat-Locked Mix Fallback ----
            float rScale = RumbleScale();
            bool hasRecentFocus = (now - gpFocusUpdatedMs) < 4000;
            int fSlot = hasRecentFocus ? gpFocusSlot : -1;
            if (rScale > 0f)
            {
                bool fxHeld = !string.IsNullOrEmpty(gpFocusFx) && (now - gpFocusUpdatedMs) < 1500;
                if (fxHeld)
                {
                    float d = Math.Clamp(gpFocusFxDepth, 0.25f, 1f);
                    nativeGamepad.SetReactiveRumble((0.18f + 0.30f * d) * rScale, (0.34f + 0.48f * d) * rScale, 120);
                }
                else if (playing && gpFocusCtx == "freestyle" && fSlot is >= 0 and < 5)
                {
                    var hoveredCard = table.Top(fSlot);
                    if (fSlot != lastRumbleSlot)
                    {
                        lastRumbleSlot = fSlot;
                        prevCardVu = 0f;
                    }

                    if (hoveredCard != null)
                    {
                        // Lock vibration directly onto THIS hovered card's real-time audio meter & card type!
                        float cardVu = Math.Clamp(lv[fSlot], 0f, 1f);
                        float cardRise = cardVu - prevCardVu;
                        prevCardVu = cardVu * 0.62f + prevCardVu * 0.38f;
                        float lvlGain = hoveredCard.Power switch { 1 => 0.80f, 2 => 0.94f, _ => 1.10f };

                        if (cardVu > 0.05f)
                        {
                            float env = MathF.Pow(cardVu, 0.85f) * lvlGain;
                            float s = 0f, w = 0f;
                            switch (hoveredCard.Type)
                            {
                                case CardType.Bass:
                                    // Deep, weighty low-frequency left-motor bass rumble
                                    s = Math.Clamp(env * 0.92f + Math.Max(0f, cardRise) * 0.45f, 0f, 1f);
                                    w = Math.Clamp(env * 0.14f, 0f, 0.30f);
                                    break;
                                case CardType.Beat:
                                    // Tight percussive drum groove: snappy left kick + right snare hits
                                    float punch = cardRise > 0.06f ? Math.Clamp(cardRise * 1.9f, 0f, 0.65f) : 0f;
                                    s = Math.Clamp(env * 0.66f + punch, 0f, 1f);
                                    w = Math.Clamp(env * 0.36f + punch * 0.72f, 0f, 0.95f);
                                    if (cardRise > 0.12f && cardVu > 0.24f && (now - lastTransientMs) > 95)
                                    {
                                        lastTransientMs = now;
                                        nativeGamepad.Rumble(Math.Clamp(s * 1.12f, 0.25f, 0.98f) * rScale,
                                            Math.Clamp(w * 1.05f, 0.15f, 0.82f) * rScale, 48);
                                    }
                                    break;
                                case CardType.Lead:
                                    // Bright melodic right-motor buzz tracking vocals / lead synth
                                    s = Math.Clamp(env * 0.18f, 0f, 0.38f);
                                    w = Math.Clamp(env * 0.90f + Math.Max(0f, cardRise) * 0.35f, 0f, 1f);
                                    break;
                                case CardType.Loop:
                                    // Warm rhythmic mid-range dual-motor groove
                                    s = Math.Clamp(env * 0.52f + Math.Max(0f, cardRise) * 0.25f, 0f, 0.92f);
                                    w = Math.Clamp(env * 0.60f + Math.Max(0f, cardRise) * 0.28f, 0f, 0.94f);
                                    break;
                                case CardType.Wild:
                                    // Lush full-spectrum dual-motor resonance with beat shimmer
                                    float shimmer = 0.82f + 0.18f * MathF.Sin(now * 0.025f);
                                    s = Math.Clamp((env * 0.78f + beatPulse * 0.14f) * shimmer, 0f, 1f);
                                    w = Math.Clamp((env * 0.82f + beatPulse * 0.16f) * shimmer, 0f, 1f);
                                    if (cardRise > 0.13f && cardVu > 0.28f && (now - lastTransientMs) > 110)
                                    {
                                        lastTransientMs = now;
                                        nativeGamepad.Rumble(Math.Clamp(s, 0.28f, 0.96f) * rScale,
                                            Math.Clamp(w, 0.28f, 0.96f) * rScale, 54);
                                    }
                                    break;
                                default: // Fx
                                    float flt = 0.55f + 0.45f * MathF.Abs(MathF.Sin(now * 0.045f));
                                    s = Math.Clamp(env * 0.22f * flt, 0f, 0.5f);
                                    w = Math.Clamp(env * 0.88f * flt, 0f, 1f);
                                    break;
                            }
                            nativeGamepad.SetReactiveRumble(s * rScale, w * rScale, 90);
                        }
                        else
                        {
                            nativeGamepad.SetReactiveRumble(0f, 0f, 0);
                        }
                    }
                    else
                    {
                        // Empty hovered slot -> silence reactive rumble so hovering a loaded card pops!
                        prevCardVu = 0f;
                        nativeGamepad.SetReactiveRumble(0f, 0f, 0);
                    }
                }
                else if (playing && totalEnergy > 0.14f)
                {
                    lastRumbleSlot = -1;
                    prevCardVu = 0f;
                    if (beatIdx >= 0 && beatIdx != lastBeatIdx)
                    {
                        lastBeatIdx = beatIdx;
                        bool downbeat = (beatIdx % 4) == 0;
                        if (downbeat)
                        {
                            float s = Math.Clamp(0.28f + bassEnergy * 0.56f + totalEnergy * 0.14f, 0.24f, 0.92f) * rScale;
                            float w = Math.Clamp(0.12f + totalEnergy * 0.24f, 0.10f, 0.42f) * rScale;
                            nativeGamepad.Rumble(s, w, 74);
                            lastTransientMs = now;
                        }
                        else if (bassEnergy > 0.24f || totalEnergy > 0.45f)
                        {
                            float s = Math.Clamp(0.18f + bassEnergy * 0.42f, 0.16f, 0.68f) * rScale;
                            float w = 0.08f * rScale;
                            nativeGamepad.Rumble(s, w, 46);
                            lastTransientMs = now;
                        }
                    }
                    else
                    {
                        // Syncopated kick transient between quarter notes
                        float rise = bassEnergy - prevBass;
                        if (rise > 0.17f && bassEnergy > 0.34f && (now - lastTransientMs) > 155)
                        {
                            lastTransientMs = now;
                            float s = Math.Clamp(0.24f + bassEnergy * 0.46f, 0.22f, 0.78f) * rScale;
                            nativeGamepad.Rumble(s, 0.12f * rScale, 52);
                        }
                    }
                }
                else
                {
                    lastBeatIdx = -1;
                    lastRumbleSlot = -1;
                    prevCardVu = 0f;
                    nativeGamepad.SetReactiveRumble(0f, 0f, 0);
                }
            }
            prevBass = bassEnergy * 0.68f + prevBass * 0.32f;

            // ---- 2) DualSense / DS4 RGB Lightbar + 5-Slot Player LED Strip ----
            if (nativeGamepad.IsSony)
            {
                if (controllerLightbar == "off")
                {
                    nativeGamepad.SetLightbar(0, 0, 0, 0);
                }
                else
                {
                    // 5 white LEDs beneath DualSense touchpad mirror the 5 DropMix board slots!
                    byte slotMask = 0;
                    for (int i = 0; i < 5; i++)
                        if (table.Top(i) != null) slotMask |= (byte)(1 << i);

                    if (now < gpRiserUntilMs)
                    {
                        // Riser sweep animation across all 5 player LEDs
                        int step = (int)((now - gpRiserStartMs) / 70) % 5;
                        slotMask = (byte)((1 << step) | (slotMask & 0x1F));
                    }
                    else if (fSlot is >= 0 and < 5 && gpFocusCtx is "freestyle" or "cards")
                    {
                        // Pulse the focused slot LED so you see your active slot right on the pad
                        bool blinkOn = ((now / 260) % 2) == 0;
                        if (blinkOn) slotMask |= (byte)(1 << fSlot);
                        else if (table.Top(fSlot) != null) slotMask &= (byte)~(1 << fSlot);
                    }
                    else if (slotMask == 0)
                    {
                        slotMask = 0x04; // calm center LED when board is empty
                    }

                    float tr = 0f, tg = 175f, tb = 255f;
                    bool snapImmediate = false;

                    if (now < gpRiserUntilMs)
                    {
                        // DropMix riser -> accelerating 4-color prism culminating in white-hot drop flash!
                        long elapsed = now - gpRiserStartMs;
                        if (elapsed >= 1060)
                        {
                            float fade = 1f - Math.Clamp((elapsed - 1060) / 290f, 0f, 1f);
                            tr = 255f; tg = 255f * (0.85f + 0.15f * fade); tb = 255f;
                        }
                        else
                        {
                            double speed = 1.4 + (elapsed / 1060.0) * 4.5;
                            var (pr, pg, pb) = WildPrismRgb((elapsed / 1000.0) * speed);
                            float bright = 0.72f + 0.28f * MathF.Sin(elapsed * 0.032f);
                            tr = pr * bright; tg = pg * bright; tb = pb * bright;
                        }
                        snapImmediate = true;
                    }
                    else if (now < gpCardFlashUntilMs)
                    {
                        // Card dropped onto board -> crisp vibrant color flash!
                        if (gpFlashWild)
                        {
                            var (pr, pg, pb) = WildPrismRgb((now % 800) / 800.0);
                            tr = pr; tg = pg; tb = pb;
                        }
                        else
                        {
                            tr = gpFlashR; tg = gpFlashG; tb = gpFlashB;
                        }
                        snapImmediate = true;
                    }
                    else if (!string.IsNullOrEmpty(gpFocusFx) && (now - gpFocusUpdatedMs) < 1500)
                    {
                        // L2 / R2 FX Pad active -> electric strobe
                        float osc = 0.55f + 0.45f * MathF.Abs(MathF.Sin(now * 0.022f));
                        (float fr, float fg, float fb) = gpFocusFx switch
                        {
                            "filter" => (0f, 230f, 255f),
                            "crush"  => (255f, 28f, 118f),
                            _        => (198f, 65f, 255f),
                        };
                        tr = fr * osc; tg = fg * osc; tb = fb * osc;
                        snapImmediate = true;
                    }
                    else
                    {
                        bool useFocus = controllerLightbar == "slot" ||
                                        (controllerLightbar == "sync" && hasRecentFocus && gpFocusCtx is "freestyle" or "cards" && !string.IsNullOrEmpty(gpFocusColor));

                        if (useFocus && TryParseCssColor(gpFocusColor, out byte fr, out byte fg, out byte fb, out bool fWild))
                        {
                            if (fWild)
                            {
                                var (pr, pg, pb) = WildPrismRgb((now % 3200) / 3200.0);
                                tr = pr; tg = pg; tb = pb;
                            }
                            else
                            {
                                tr = fr; tg = fg; tb = fb;
                            }
                            // In SYNC mode, pulse the focused card color with THAT hovered card's live audio! In SLOT mode, keep it steady & vivid.
                            if (controllerLightbar == "sync" && playing)
                            {
                                float focusVu = (fSlot is >= 0 and < 5 && table.Top(fSlot) != null) ? lv[fSlot] : totalEnergy;
                                float gain = 0.38f + 0.62f * Math.Clamp(focusVu * 0.95f + beatPulse * 0.25f, 0f, 1f);
                                tr *= gain; tg *= gain; tb *= gain;
                            }
                        }
                        else if (playing)
                        {
                            // Music-reactive blend weighted by active slots' live VU energy (with dominant card cycling on bars!)
                            float sumW = 0f, wr = 0f, wg = 0f, wb = 0f;
                            int activeCount = 0;
                            for (int i = 0; i < 5; i++)
                            {
                                var card = table.Top(i);
                                if (card == null) continue;
                                activeCount++;
                                var (cr, cg, cb, cWild) = DropMixCardRgb(card.Type);
                                if (cWild) (cr, cg, cb) = WildPrismRgb(((now % 3600) / 3600.0) + i * 0.2);
                                // Favor the loudest stem right now so the lightbar shifts with vocals, beat, bass, etc.
                                float w = 0.08f + lv[i] * lv[i] * 4.0f;
                                if (beatIdx >= 0 && ((beatIdx / 4) % 5) == i) w += 0.45f;
                                wr += cr * w; wg += cg * w; wb += cb * w; sumW += w;
                            }
                            if (sumW > 0.001f && activeCount > 0)
                            {
                                float gain = 0.36f + 0.64f * Math.Clamp(beatPulse * 0.78f + totalEnergy * 0.45f, 0.12f, 1f);
                                tr = (wr / sumW) * gain;
                                tg = (wg / sumW) * gain;
                                tb = (wb / sumW) * gain;
                            }
                            else
                            {
                                float breath = 0.42f + 0.48f * beatPulse;
                                tr = 0f; tg = 185f * breath; tb = 255f * breath;
                            }
                        }
                        else
                        {
                            // Calm idle breathing OpenMix Cyan
                            float breath = 0.38f + 0.28f * (0.5f + 0.5f * MathF.Sin(now * 0.0022f));
                            tr = 0f; tg = 165f * breath; tb = 255f * breath;
                        }
                    }

                    float alpha = snapImmediate ? 0.78f : 0.36f;
                    smoothR += (tr - smoothR) * alpha;
                    smoothG += (tg - smoothG) * alpha;
                    smoothB += (tb - smoothB) * alpha;
                    nativeGamepad.SetLightbar(
                        (byte)Math.Clamp((int)MathF.Round(smoothR), 0, 255),
                        (byte)Math.Clamp((int)MathF.Round(smoothG), 0, 255),
                        (byte)Math.Clamp((int)MathF.Round(smoothB), 0, 255),
                        slotMask);
                }

                // ---- 3) DualSense Adaptive Trigger Profiles ----
                if (nativeGamepad.IsDualSense)
                {
                    if (!adaptiveTriggers)
                    {
                        nativeGamepad.SetAdaptiveTriggers("off", "off");
                    }
                    else
                    {
                        string prof = gpFocusCtx switch
                        {
                            "cards" => "click",                                       // Crisp click detents when switching card filters
                            "hero"  => "click",                                       // Tactile guitar-fret snap on L2/R2 lanes!
                            "freestyle" when gpStudioOpen || (director?.StudioOpen == true) => "fader", // Weighted DJ fader resistance!
                            "freestyle" when !string.IsNullOrEmpty(gpFocusFx) => "fx", // Vibrating FX resistance while holding Filter/Crush/Echo!
                            "freestyle" => "fader",                                    // Gentle resistance ready for FX pull
                            _ => "off",
                        };
                        nativeGamepad.SetAdaptiveTriggers(prof, prof);
                    }
                }
            }
        }
        catch { }

        await Task.Delay(25, boardCts.Token).ContinueWith(_ => { });
    }
});

app.MapGet("/api/gamepad/state", () => nativeGamepad.GetState());
app.MapPost("/api/gamepad/rumble", (GamepadRumbleRequest req) =>
{
    nativeGamepad.Rumble(req.Strong, req.Weak, req.DurationMs <= 0 ? 70 : req.DurationMs);
    return Results.Ok(new { ok = true });
});
app.MapPost("/api/gamepad/focus", (GamepadFocusRequest req) =>
{
    gpFocusSlot = req.Slot;
    gpFocusColor = req.Color ?? "";
    gpFocusCtx = req.Context ?? "";
    gpFocusFx = req.Fx ?? "";
    gpFocusFxDepth = req.FxDepth;
    gpStudioOpen = req.StudioOpen;
    gpFocusUpdatedMs = Environment.TickCount64;
    return Results.Ok(new { ok = true });
});
app.MapPost("/api/gamepad/sfx", (GamepadSfxRequest req) =>
{
    if (padSpeakerSfx)
    {
        switch ((req.Kind ?? "").ToLowerInvariant())
        {
            case "ko":
            case "knockout": dualSenseSpeaker.PlayKnockout(); break;
            case "riser":    dualSenseSpeaker.PlayDropMixRiser(); break;
            case "card":     dualSenseSpeaker.PlayCardDrop(req.CardType ?? "Lead"); break;
            case "remove":   dualSenseSpeaker.PlayCardRemove(); break;
            default:         dualSenseSpeaker.PlayTick(req.Pitch > 0 ? req.Pitch : 950f, req.Gain > 0 ? req.Gain : 0.3f); break;
        }
    }
    return Results.Ok(new { ok = true });
});

// ---- Card Switcher / Remapper + Two-Way PC <-> Mobile Sync ----
async Task<object> BuildRemapsViewAsync()
{
    static object? CardDto(Card? c) => c == null ? null : new
    {
        cid = c.Cid, name = c.Name, artist = c.Artist, type = c.Type.ToString(), power = c.Power,
        image = c.ImageName, bpm = Math.Round(c.Tempo), key = c.Key.ToString(), mode = c.Mode.ToString(), icon = c.Icon,
        instruments = c.Instruments,
    };

    var uids = await ReadBoardUids();
    var onBoard = uids.Select(x =>
    {
        var cti = BoardProtocol.CtiFromUid(x.Uid);
        var orig = db.Resolve(cti);
        var remap = remaps.Get(x.Uid);
        var eff = remap != null ? remaps.BuildEffectiveCard(remap, db) ?? orig : orig;
        return new
        {
            slot = x.Slot, uid = x.Uid.ToString("X16"), originalCti = cti.Value,
            original = CardDto(orig), effective = CardDto(eff), isRemapped = remap != null, remap,
        };
    }).ToArray();

    var saved = remaps.All().Select(r =>
    {
        var orig = db.ResolveCid(r.OriginalCid) ?? db.Resolve(new Cti(r.OriginalCti));
        var eff = remaps.BuildEffectiveCard(r, db) ?? orig;
        return new { uid = r.Uid, originalCti = r.OriginalCti, original = CardDto(orig), effective = CardDto(eff), remap = r };
    }).ToArray();

    string[] customAudio = Directory.Exists(customAudioDir)
        ? Directory.GetFiles(customAudioDir).Select(Path.GetFileName).Where(f => f != null && (f.EndsWith(".ogg", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".wav", StringComparison.OrdinalIgnoreCase))).OrderBy(f => f).ToArray()!
        : Array.Empty<string>();
    string[] customArt = Directory.Exists(customArtDir)
        ? Directory.GetFiles(customArtDir).Select(Path.GetFileName).Where(f => f != null).OrderBy(f => f).ToArray()!
        : Array.Empty<string>();

    string? localIp = LanAddresses().FirstOrDefault();
    return new
    {
        board = opt.BoardSim ? "connected" : boardStatus.State,
        open = remapperOpen,
        localAddress = localIp != null ? $"{localIp}:{opt.Port}" : $"127.0.0.1:{opt.Port}",
        onBoard,
        remaps = saved,
        customPacks = customPacks.All(),
        customAudioFiles = customAudio,
        customArtFiles = customArt,
    };
}

app.MapGet("/api/custompacks", () => Results.Ok(new { packs = customPacks.All() }));
app.MapPost("/api/custompacks/save", (CustomPackSaveRequest req) =>
{
    var p = customPacks.Upsert(req.Id, req.Name ?? "My Pack", req.Icon ?? "om_custom", req.Color);
    remaps.InvalidateCache();
    table.Touch();
    _ = Task.Run(() => SyncProfileWithPeersAsync(null));
    return Results.Ok(new { ok = true, pack = p, packs = customPacks.All() });
});
app.MapPost("/api/custompacks/delete", (CustomPackDeleteRequest req) =>
{
    bool ok = !string.IsNullOrWhiteSpace(req.Id) && customPacks.Delete(req.Id);
    if (ok) remaps.InvalidateCache();
    table.Touch();
    return Results.Ok(new { ok, packs = customPacks.All() });
});

app.MapGet("/api/remaps", async () => Results.Ok(await BuildRemapsViewAsync()));
app.MapPost("/api/remaps/open", (DeckBuilderRequest req) =>
{
    remapperOpen = req.Open;
    return Results.Ok(new { open = remapperOpen });
});
app.MapPost("/api/remaps/set", async (RemapSetRequest req) =>
{
    if (string.IsNullOrWhiteSpace(req.Uid) || !ulong.TryParse(req.Uid, System.Globalization.NumberStyles.HexNumber, null, out var parsedUid))
        return Results.BadRequest(new { error = "Invalid UID format." });
    var cti = BoardProtocol.CtiFromUid(parsedUid);
    var orig = db.Resolve(cti);
    var remap = new OpenMix.Host.CardRemap(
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
    remaps.Set(remap);
    table.Touch();
    _ = Task.Run(() => SyncProfileWithPeersAsync(null));
    return Results.Ok(await BuildRemapsViewAsync());
});
app.MapPost("/api/remaps/reset", async (RemapResetRequest req) =>
{
    if (string.IsNullOrWhiteSpace(req.Uid)) return Results.BadRequest(new { error = "Missing card UID." });
    remaps.ResetUid(req.Uid);
    table.Touch();
    return Results.Ok(await BuildRemapsViewAsync());
});
app.MapPost("/api/remaps/resetall", async () =>
{
    remaps.ResetAll();
    table.Touch();
    return Results.Ok(await BuildRemapsViewAsync());
});
app.MapPost("/api/remaps/upload-art", async (UploadFileRequest req) =>
{
    if (string.IsNullOrWhiteSpace(req.DataBase64)) return Results.BadRequest(new { error = "No image data provided." });
    try
    {
        Directory.CreateDirectory(customArtDir);
        var ext = Path.GetExtension(req.FileName ?? "").ToLowerInvariant();
        if (ext is not (".jpg" or ".jpeg" or ".png" or ".webp")) ext = ".jpg";
        var savedName = $"custom_{DateTime.UtcNow:yyyyMMddHHmmss}_{Guid.NewGuid().ToString("N")[..6]}{ext}";
        var b64 = req.DataBase64;
        int comma = b64.IndexOf(',');
        if (comma >= 0) b64 = b64[(comma + 1)..];
        await File.WriteAllBytesAsync(Path.Combine(customArtDir, savedName), Convert.FromBase64String(b64));
        return Results.Ok(new { ok = true, image = savedName });
    }
    catch (Exception ex) { return Results.BadRequest(new { error = "Art upload failed: " + ex.Message }); }
});
app.MapPost("/api/remaps/upload-audio", async (HttpRequest httpReq) =>
{
    string? tempPath = null;
    try
    {
        Directory.CreateDirectory(customAudioDir);
        string contentType = httpReq.ContentType ?? "";
        string fileName = httpReq.Query["fileName"].ToString();
        tempPath = Path.Combine(customAudioDir, $".tmp_{Guid.NewGuid():N}.bin");

        if (contentType.Contains("application/json", StringComparison.OrdinalIgnoreCase))
        {
            var req = await httpReq.ReadFromJsonAsync<UploadFileRequest>(json);
            if (req == null || string.IsNullOrWhiteSpace(req.DataBase64))
                return Results.BadRequest(new { error = "No audio data provided." });
            if (string.IsNullOrWhiteSpace(fileName)) fileName = req.FileName ?? "custom";
            var b64 = req.DataBase64;
            int comma = b64.IndexOf(',');
            if (comma >= 0) b64 = b64[(comma + 1)..];
            await File.WriteAllBytesAsync(tempPath, Convert.FromBase64String(b64));
        }
        else
        {
            await using var fs = new FileStream(tempPath, FileMode.Create, FileAccess.Write, FileShare.None, 65536, true);
            await httpReq.Body.CopyToAsync(fs);
            if (fs.Length == 0) return Results.BadRequest(new { error = "No audio data provided." });
        }

        // Prefer true magic-byte format detection so mislabeled or extensionless WAV/OGG files always save cleanly
        var sniffExt = SampleCache.SniffAudioExtension(tempPath);
        var rawExt = Path.GetExtension(fileName ?? "").ToLowerInvariant();
        if (rawExt == ".wave") rawExt = ".wav";
        string finalExt = sniffExt ?? (rawExt is ".ogg" or ".wav" ? rawExt : "");
        if (finalExt is not (".ogg" or ".wav"))
            return Results.BadRequest(new { error = "Please upload a valid .wav or .ogg audio file." });

        var probe = SampleCache.ProbeAudioFile(tempPath);
        var stem = string.Concat(Path.GetFileNameWithoutExtension(string.IsNullOrWhiteSpace(fileName) ? "custom" : fileName)
            .Select(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_' ? ch : '_'));
        if (stem.Length > 32) stem = stem[..32];
        if (stem.Length == 0) stem = "custom";
        var savedName = $"{stem}_{Guid.NewGuid().ToString("N")[..6]}{finalExt}";
        File.Move(tempPath, Path.Combine(customAudioDir, savedName), true);
        tempPath = null;
        return Results.Ok(new { ok = true, file = savedName, format = probe.Format, sampleRate = probe.SampleRate, channels = probe.Channels, duration = Math.Round(probe.DurationSec, 2) });
    }
    catch (Exception ex) { return Results.BadRequest(new { error = "Audio upload failed: " + ex.Message }); }
    finally { try { if (tempPath != null && File.Exists(tempPath)) File.Delete(tempPath); } catch { } }
});

// Two-way Remap Sync endpoints (whitelisted for LAN peers so PC & Mobile sync seamlessly)
app.MapGet("/api/remaps/export", () =>
{
    var all = remaps.All();
    var artFiles = OpenMix.Host.CardRemapStore.ReferencedArtFiles(all)
        .Where(f => File.Exists(Path.Combine(customArtDir, f))).ToArray();
    var audioFiles = OpenMix.Host.CardRemapStore.ReferencedAudioFiles(all)
        .Where(f => File.Exists(Path.Combine(customAudioDir, f))).ToArray();
    return Results.Ok(new { deviceName = "Windows PC", remaps = all, customArtFiles = artFiles, customAudioFiles = audioFiles });
});
app.MapGet("/api/remaps/asset/{kind}/{name}", (string kind, string name) =>
{
    var safe = Path.GetFileName(name);
    if (string.IsNullOrWhiteSpace(safe)) return Results.BadRequest();
    var dir = string.Equals(kind, "art", StringComparison.OrdinalIgnoreCase) ? customArtDir
            : string.Equals(kind, "audio", StringComparison.OrdinalIgnoreCase) ? customAudioDir : null;
    if (dir == null) return Results.BadRequest();
    var path = Path.Combine(dir, safe);
    if (!File.Exists(path)) return Results.NotFound();
    return Results.File(path, "application/octet-stream");
});
app.MapPost("/api/remaps/asset/{kind}/{name}", async (HttpRequest req, string kind, string name) =>
{
    var safe = Path.GetFileName(name);
    if (string.IsNullOrWhiteSpace(safe)) return Results.BadRequest();
    var dir = string.Equals(kind, "art", StringComparison.OrdinalIgnoreCase) ? customArtDir
            : string.Equals(kind, "audio", StringComparison.OrdinalIgnoreCase) ? customAudioDir : null;
    if (dir == null) return Results.BadRequest();
    Directory.CreateDirectory(dir);
    var path = Path.Combine(dir, safe);
    await using var fs = File.Create(path);
    await req.Body.CopyToAsync(fs);
    return Results.Ok(new { ok = true, file = safe });
});
app.MapPost("/api/remaps/import", (RemapImportRequest req) =>
{
    int merged = req.Remaps is { Length: > 0 } ? remaps.MergeMany(req.Remaps) : 0;
    table.Touch();
    return Results.Ok(new { ok = true, merged, total = remaps.Count });
});
app.MapPost("/api/remaps/sync", async (RemapSyncRequest? req) =>
{
    string? peerUrl = req?.PeerUrl?.Trim();
    string peerName = "OpenMix Device";
    if (!string.IsNullOrWhiteSpace(peerUrl))
    {
        if (!peerUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !peerUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            peerUrl = "http://" + peerUrl;
        if (peerUrl.IndexOf(':', 7) < 0) peerUrl += ":5050"; // OpenMix Mobile runs on :5050 by default
        peerUrl = peerUrl.TrimEnd('/');
    }
    else
    {
        // Auto-discover Mobile/other OpenMix instance on EVERY real IPv4 LAN subnet via UDP :5051
        var myIps = new HashSet<string>(LanAddresses(), StringComparer.OrdinalIgnoreCase) { "127.0.0.1", "localhost" };
        try
        {
            using var udp = new UdpClient { EnableBroadcast = true };
            udp.Client.ReceiveTimeout = 900;
            var probe = System.Text.Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");
            foreach (var bcast in BroadcastEndpoints(5051))
                try { await udp.SendAsync(probe, probe.Length, bcast); } catch { }
            var deadline = DateTime.UtcNow.AddMilliseconds(2000);
            while (DateTime.UtcNow < deadline && string.IsNullOrWhiteSpace(peerUrl))
            {
                using var cts = new CancellationTokenSource(Math.Max(100, (int)(deadline - DateTime.UtcNow).TotalMilliseconds));
                try
                {
                    var res = await udp.ReceiveAsync(cts.Token);
                    var doc = JsonDocument.Parse(res.Buffer).RootElement;
                    string ip = doc.TryGetProperty("ip", out var ipEl) ? (ipEl.GetString() ?? res.RemoteEndPoint.Address.ToString()) : res.RemoteEndPoint.Address.ToString();
                    int port = doc.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : 5050;
                    string hName = doc.TryGetProperty("hostName", out var hnEl) ? (hnEl.GetString() ?? "OpenMix Mobile") : "OpenMix Mobile";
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
        return Results.BadRequest(new { error = "No other OpenMix app found on Wi-Fi. Open OpenMix on your phone (same Wi-Fi) or enter its IP address." });

    try
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
        var jsonOpts = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var remoteJson = await http.GetStringAsync(peerUrl + "/api/remaps/export");
        var remote = JsonSerializer.Deserialize<RemapExportPayload>(remoteJson, jsonOpts);
        if (remote == null) return Results.BadRequest(new { error = "Invalid sync response from " + peerUrl });
        if (!string.IsNullOrWhiteSpace(remote.DeviceName)) peerName = remote.DeviceName;

        int filesDownloaded = 0, filesUploaded = 0;

        // 1) Download missing art & audio referenced by peer
        Directory.CreateDirectory(customArtDir);
        Directory.CreateDirectory(customAudioDir);
        foreach (var f in remote.CustomArtFiles ?? Array.Empty<string>())
        {
            var safe = Path.GetFileName(f);
            var localPath = Path.Combine(customArtDir, safe);
            if (!File.Exists(localPath))
            {
                try
                {
                    var bytes = await http.GetByteArrayAsync($"{peerUrl}/api/remaps/asset/art/{Uri.EscapeDataString(safe)}");
                    await File.WriteAllBytesAsync(localPath, bytes);
                    filesDownloaded++;
                }
                catch { }
            }
        }
        foreach (var f in remote.CustomAudioFiles ?? Array.Empty<string>())
        {
            var safe = Path.GetFileName(f);
            var localPath = Path.Combine(customAudioDir, safe);
            if (!File.Exists(localPath))
            {
                try
                {
                    var bytes = await http.GetByteArrayAsync($"{peerUrl}/api/remaps/asset/audio/{Uri.EscapeDataString(safe)}");
                    await File.WriteAllBytesAsync(localPath, bytes);
                    filesDownloaded++;
                }
                catch { }
            }
        }

        // 2) Merge peer remaps locally
        int pulled = remote.Remaps is { Length: > 0 } ? remaps.MergeMany(remote.Remaps) : 0;

        // 3) Upload any local custom art & audio missing on peer
        var localAll = remaps.All();
        var remoteArtSet = new HashSet<string>(remote.CustomArtFiles ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
        var remoteAudioSet = new HashSet<string>(remote.CustomAudioFiles ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
        foreach (var f in OpenMix.Host.CardRemapStore.ReferencedArtFiles(localAll))
        {
            var localPath = Path.Combine(customArtDir, f);
            if (!remoteArtSet.Contains(f) && File.Exists(localPath))
            {
                try
                {
                    using var content = new ByteArrayContent(await File.ReadAllBytesAsync(localPath));
                    var resp = await http.PostAsync($"{peerUrl}/api/remaps/asset/art/{Uri.EscapeDataString(f)}", content);
                    if (resp.IsSuccessStatusCode) filesUploaded++;
                }
                catch { }
            }
        }
        foreach (var f in OpenMix.Host.CardRemapStore.ReferencedAudioFiles(localAll))
        {
            var localPath = Path.Combine(customAudioDir, f);
            if (!remoteAudioSet.Contains(f) && File.Exists(localPath))
            {
                try
                {
                    using var content = new ByteArrayContent(await File.ReadAllBytesAsync(localPath));
                    var resp = await http.PostAsync($"{peerUrl}/api/remaps/asset/audio/{Uri.EscapeDataString(f)}", content);
                    if (resp.IsSuccessStatusCode) filesUploaded++;
                }
                catch { }
            }
        }

        // 4) Push merged remaps back to peer
        int pushed = localAll.Length;
        using (var pushContent = new StringContent(JsonSerializer.Serialize(new { remaps = localAll }, jsonOpts), System.Text.Encoding.UTF8, "application/json"))
            await http.PostAsync(peerUrl + "/api/remaps/import", pushContent);

        table.Touch();
        return Results.Ok(new
        {
            ok = true,
            peerName,
            peerUrl,
            pulled,
            pushed,
            filesDownloaded,
            filesUploaded,
            totalRemaps = remaps.Count,
            view = await BuildRemapsViewAsync(),
        });
    }
    catch (Exception ex)
    {
        return Results.BadRequest(new { error = $"Could not sync with {peerUrl}: {ex.Message}" });
    }
});

// ---- In-App Updater + Local Wi-Fi Android APK Server (for Pixel Fold, Note 10, etc.) ----
string? FindLatestAndroidApk()
{
    var candidates = new[]
    {
        Path.Combine(AppContext.BaseDirectory, "updates", "OpenMix-Android.apk"),
        Path.Combine(root, "updates", "OpenMix-Android.apk"),
        @"d:\OpenMix Andriod\src\OpenMix.Android\bin\Release\net9.0-android\com.DogeManTen.OpenMixAndroid-Signed.apk",
    };
    return candidates
        .Where(File.Exists)
        .Select(p => new FileInfo(p))
        .OrderByDescending(f => f.LastWriteTimeUtc)
        .FirstOrDefault()?.FullName;
}

app.MapGet("/api/update/info", () =>
{
    var apkPath = FindLatestAndroidApk();
    var lanIp = LanAddresses().FirstOrDefault() ?? "127.0.0.1";
    string dlPage = $"http://{lanIp}:{opt.Port}/update";
    if (apkPath == null)
    {
        return Results.Ok(new
        {
            pcVersion = "1.1",
            apkAvailable = false,
            apkVersion = "1.1",
            apkBuildId = "",
            apkSizeMb = 0.0,
            apkUpdatedUtc = (DateTime?)null,
            apkUrl = "",
            downloadPageUrl = dlPage,
        });
    }
    var fi = new FileInfo(apkPath);
    string buildId = $"{fi.LastWriteTimeUtc:yyyyMMdd-HHmmss}-{fi.Length}";
    return Results.Ok(new
    {
        pcVersion = "1.1",
        apkAvailable = true,
        apkVersion = "1.1",
        apkBuildId = buildId,
        apkSizeMb = Math.Round(fi.Length / (1024.0 * 1024.0), 1),
        apkUpdatedUtc = fi.LastWriteTimeUtc,
        apkUrl = $"http://{lanIp}:{opt.Port}/api/update/apk",
        downloadPageUrl = dlPage,
    });
});

app.MapGet("/api/update/apk", () =>
{
    var apkPath = FindLatestAndroidApk();
    if (apkPath == null) return Results.NotFound(new { error = "No Android APK found on this PC." });
    return Results.File(apkPath, "application/vnd.android.package-archive", "OpenMix-Android.apk", enableRangeProcessing: true);
});

string? FindLatestWearApk()
{
    var candidates = new[]
    {
        Path.Combine(root, "updates", "OpenMix-Wear.apk"),
        @"d:\OpenMix Andriod\src\OpenMix.Wear\bin\Release\net9.0-android\com.DogeManTen.OpenMixWear-Signed.apk",
    };
    return candidates
        .Where(File.Exists)
        .Select(p => new FileInfo(p))
        .OrderByDescending(f => f.LastWriteTimeUtc)
        .FirstOrDefault()?.FullName;
}

app.MapGet("/api/update/wear/info", () =>
{
    var apkPath = FindLatestWearApk();
    var lanIp = LanAddresses().FirstOrDefault() ?? "127.0.0.1";
    if (apkPath == null)
    {
        return Results.Ok(new
        {
            pcVersion = "1.1",
            apkAvailable = false,
            apkVersion = "1.1",
            apkBuildId = "",
            apkSizeMb = 0.0,
            apkUpdatedUtc = (DateTime?)null,
            apkUrl = "",
        });
    }
    var fi = new FileInfo(apkPath);
    string buildId = $"{fi.LastWriteTimeUtc:yyyyMMdd-HHmmss}-{fi.Length}";
    return Results.Ok(new
    {
        pcVersion = "1.1",
        apkAvailable = true,
        apkVersion = "1.1",
        apkBuildId = buildId,
        apkSizeMb = Math.Round(fi.Length / (1024.0 * 1024.0), 1),
        apkUpdatedUtc = fi.LastWriteTimeUtc,
        apkUrl = $"http://{lanIp}:{opt.Port}/api/update/wear/apk",
    });
});

app.MapGet("/api/update/wear/apk", () =>
{
    var apkPath = FindLatestWearApk();
    if (apkPath == null) return Results.NotFound(new { error = "No Wear OS APK found on this PC." });
    return Results.File(apkPath, "application/vnd.android.package-archive", "OpenMix-Wear.apk", enableRangeProcessing: true);
});

app.MapGet("/update", () =>
{
    var apkPath = FindLatestAndroidApk();
    var fi = apkPath != null ? new FileInfo(apkPath) : null;
    string sizeText = fi != null ? $"{Math.Round(fi.Length / (1024.0 * 1024.0), 1)} MB · Updated {fi.LastWriteTime:MMM d, yyyy h:mm tt}" : "No APK built yet on PC";
    string btnHtml = fi != null
        ? "<a class=\"btn\" href=\"/api/update/apk\">⬇ DOWNLOAD OPENMIX ANDROID APK</a>"
        : "<div class=\"warn\">Build the Android APK on PC first, then refresh this page.</div>";
    string html = $@"<!doctype html>
<html lang=""en""><head><meta charset=""utf-8""><meta name=""viewport"" content=""width=device-width,initial-scale=1"">
<title>OpenMix Android Updater</title>
<style>
  body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#08080e;color:#fff;font-family:system-ui,-apple-system,sans-serif;padding:24px;box-sizing:border-box}}
  .card{{width:min(460px,100%);background:#131320;border:2px solid rgba(57,255,158,.45);border-radius:20px;padding:28px 24px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.6)}}
  h1{{margin:0 0 8px;font-size:26px;letter-spacing:.12em;text-transform:uppercase}}
  .sub{{color:#a7b0c8;font-size:14px;margin-bottom:22px;line-height:1.5}}
  .btn{{display:block;padding:18px 20px;border-radius:14px;background:linear-gradient(135deg,#00e5ff,#39ff9e);color:#04120c;font-weight:900;font-size:17px;letter-spacing:.08em;text-decoration:none;margin:14px 0}}
  .meta{{font-size:12px;color:#7f8aa8;margin-top:8px}}
  .steps{{text-align:left;background:#0c0c14;border:1px solid #ffffff1a;border-radius:12px;padding:14px 16px;margin-top:20px;font-size:13px;color:#cfd6ea;line-height:1.6}}
  .warn{{padding:14px;border-radius:12px;background:#3a1414;color:#ff9b9b;font-weight:700}}
</style></head><body>
<div class=""card"">
  <h1>OPENMIX UPDATER</h1>
  <div class=""sub"">Direct Wi-Fi update from your Windows PC — works on Galaxy Note 10, Pixel Fold, and any Android device.</div>
  {btnHtml}
  <div class=""meta"">{System.Net.WebUtility.HtmlEncode(sizeText)}</div>
  <div class=""steps"">
    <b>How to install:</b><br>
    1. Tap the green <b>Download</b> button above.<br>
    2. Open the downloaded <b>OpenMix-Android.apk</b>.<br>
    3. Tap <b>Update</b> (allow Chrome to install unknown apps if prompted).<br>
    4. After installing, future updates work 1-tap inside <b>Settings → Check for Updates</b>!
  </div>
</div></body></html>";
    return Results.Content(html, "text/html; charset=utf-8");
});

app.MapGet("/api/update/check", async () =>
{
    var apkPath = FindLatestAndroidApk();
    var fi = apkPath != null ? new FileInfo(apkPath) : null;
    var lanIp = LanAddresses().FirstOrDefault() ?? "127.0.0.1";
    string phoneUpdateUrl = $"http://{lanIp}:{opt.Port}/update";
    string? ghTag = null, ghUrl = "https://github.com/DogeManTen10/OpenMix-Android/releases", ghNotes = null, ghCommitSha = null, ghCommitMsg = null;
    DateTime? ghCommitDate = null;
    try
    {
        using var gh = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        gh.DefaultRequestHeaders.UserAgent.ParseAdd("OpenMix-Updater/1.1");
        try
        {
            var relResp = await gh.GetAsync("https://api.github.com/repos/DogeManTen10/OpenMix-Android/releases/latest");
            if (relResp.IsSuccessStatusCode)
            {
                using var doc = JsonDocument.Parse(await relResp.Content.ReadAsStringAsync());
                var r = doc.RootElement;
                ghTag = r.TryGetProperty("tag_name", out var t) ? t.GetString() : null;
                ghUrl = r.TryGetProperty("html_url", out var u) ? (u.GetString() ?? ghUrl) : ghUrl;
                ghNotes = r.TryGetProperty("body", out var b) ? b.GetString() : null;
            }
        }
        catch { }
        try
        {
            var cmResp = await gh.GetAsync("https://api.github.com/repos/DogeManTen10/OpenMix-Android/commits/main");
            if (cmResp.IsSuccessStatusCode)
            {
                using var doc = JsonDocument.Parse(await cmResp.Content.ReadAsStringAsync());
                var r = doc.RootElement;
                if (r.TryGetProperty("sha", out var s) && s.GetString() is string sha && sha.Length >= 7) ghCommitSha = sha[..7];
                if (r.TryGetProperty("commit", out var cm))
                {
                    if (cm.TryGetProperty("message", out var m)) ghCommitMsg = (m.GetString() ?? "").Split('\n')[0];
                    if (cm.TryGetProperty("author", out var au) && au.TryGetProperty("date", out var dt) && dt.TryGetDateTime(out var dtv)) ghCommitDate = dtv;
                }
            }
        }
        catch { }
    }
    catch { }

    return Results.Ok(new
    {
        isDesktop = true,
        currentVersion = "1.1",
        githubLatestTag = ghTag,
        githubReleaseUrl = ghUrl,
        githubNotes = ghNotes,
        githubCommitSha = ghCommitSha,
        githubCommitMsg = ghCommitMsg,
        githubCommitDate = ghCommitDate,
        phoneUpdateUrl,
        phoneApkAvailable = fi != null,
        phoneApkSizeMb = fi != null ? Math.Round(fi.Length / (1024.0 * 1024.0), 1) : 0.0,
        phoneApkUpdatedUtc = fi?.LastWriteTimeUtc,
        updateAvailable = !string.IsNullOrWhiteSpace(ghTag) && !string.Equals(ghTag.TrimStart('v', 'V'), "1.1", StringComparison.OrdinalIgnoreCase),
    });
});

app.MapPost("/api/update/install", (UpdateInstallRequest? req) =>
{
    var url = string.IsNullOrWhiteSpace(req?.DownloadUrl) ? "https://github.com/DogeManTen10/OpenMix-Android/releases" : req.DownloadUrl.Trim();
    if (!url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) && !url.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
        return Results.BadRequest(new { error = "Invalid update URL." });
    try
    {
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url) { UseShellExecute = true });
        return Results.Ok(new { ok = true, opened = url });
    }
    catch (Exception ex)
    {
        return Results.BadRequest(new { error = "Could not open update link: " + ex.Message });
    }
});

// ---- Live Session Audio Recorder (Documents/OpenMix Recordings) ----
string recFolder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "OpenMix Recordings");
app.MapGet("/api/record/status", () => new
{
    recording = liveRecorder.IsRecording,
    seconds = Math.Round(liveRecorder.ElapsedSeconds, 1),
    fileName = lastRecName,
    folder = recFolder,
});
app.MapPost("/api/record/start", () =>
{
    if (mix == null) return Results.BadRequest(new { error = "Audio is off." });
    if (liveRecorder.IsRecording) return Results.Ok(new { ok = true, recording = true, seconds = Math.Round(liveRecorder.ElapsedSeconds, 1), fileName = lastRecName });
    Directory.CreateDirectory(recFolder);
    string fname = $"OpenMix_Live_{DateTime.Now:yyyyMMdd_HHmmss}.wav";
    string full = Path.Combine(recFolder, fname);
    lastRecName = fname; lastRecPath = full;
    liveRecorder.Start(full, mix.SampleRate);
    Console.WriteLine($"record: started -> {full}");
    return Results.Ok(new { ok = true, recording = true, seconds = 0.0, fileName = fname, folder = recFolder });
});
app.MapPost("/api/record/stop", () =>
{
    var res = liveRecorder.Stop();
    if (res == null) return Results.Ok(new { ok = true, recording = false, seconds = 0.0 });
    lastRecPath = res.Value.Path;
    lastRecName = Path.GetFileName(res.Value.Path);
    Console.WriteLine($"record: saved {lastRecPath} ({res.Value.Seconds:F1}s)");
    return Results.Ok(new { ok = true, recording = false, seconds = Math.Round(res.Value.Seconds, 1), fileName = lastRecName, savedTo = lastRecPath, folder = recFolder });
});
app.MapPost("/api/record/open", () =>
{
    if (!string.IsNullOrEmpty(lastRecPath) && File.Exists(lastRecPath)) MixExport.Reveal(lastRecPath);
    else if (Directory.Exists(recFolder)) MixExport.Reveal(recFolder);
    return Results.Ok(new { ok = true });
});

// ---- Live Low-Latency WAV Audio Stream (Video Clip Recorder + Online Remote Friends) ----
app.MapGet("/api/audio-stream", async (HttpContext ctx) =>
{
    if (mix == null) { ctx.Response.StatusCode = 503; return; }
    ctx.Response.ContentType = "audio/wav";
    ctx.Response.Headers.CacheControl = "no-store, no-cache";
    ctx.Response.Headers["X-Accel-Buffering"] = "no";
    var header = LiveRecorder.BuildStreamingWavHeader(mix.SampleRate);
    var (subId, reader) = liveRecorder.SubscribeStream();
    try
    {
        await ctx.Response.Body.WriteAsync(header, ctx.RequestAborted);
        await ctx.Response.Body.FlushAsync(ctx.RequestAborted);
        await foreach (var chunk in reader.ReadAllAsync(ctx.RequestAborted))
        {
            await ctx.Response.Body.WriteAsync(chunk, ctx.RequestAborted);
            await ctx.Response.Body.FlushAsync(ctx.RequestAborted);
        }
    }
    catch (OperationCanceledException) { }
    catch { }
    finally { liveRecorder.UnsubscribeStream(subId); }
});

// ---- Animated Music Video Clip Save (Documents/OpenMix Recordings) ----
app.MapPost("/api/record/video", async (HttpRequest req) =>
{
    try
    {
        Directory.CreateDirectory(recFolder);
        string ext = (req.Query["ext"].ToString() ?? "").Trim().ToLowerInvariant();
        if (ext is not ("mp4" or "webm")) ext = "webm";
        string fname = $"OpenMix_Video_{DateTime.Now:yyyyMMdd_HHmmss}.{ext}";
        string full = Path.Combine(recFolder, fname);
        await using (var fs = new FileStream(full, FileMode.Create, FileAccess.Write, FileShare.Read))
            await req.Body.CopyToAsync(fs);
        lastRecPath = full;
        lastRecName = fname;
        long bytes = new FileInfo(full).Length;
        Console.WriteLine($"record: saved video {full} ({bytes / 1024} KB)");
        return Results.Ok(new { ok = true, fileName = fname, savedTo = full, folder = recFolder, bytes });
    }
    catch (Exception ex) { return Results.BadRequest(new { error = ex.Message }); }
});

// ---- Live Synced Lyrics Lookup (Audio-Aligned lyrics_sync.json first, lrclib.net fallback) ----
string lyricsSyncFile = Path.Combine(root, "data", "lyrics_sync.json");
DateTime lyricsSyncMtime = DateTime.MinValue;
Dictionary<string, JsonElement> lyricsSyncMap = new(StringComparer.OrdinalIgnoreCase);
object lyricsSyncGate = new();
bool TryGetSyncedAudioLyrics(string? cid, out JsonElement entry)
{
    entry = default;
    if (string.IsNullOrWhiteSpace(cid)) return false;
    lock (lyricsSyncGate)
    {
        try
        {
            if (File.Exists(lyricsSyncFile))
            {
                var mt = File.GetLastWriteTimeUtc(lyricsSyncFile);
                if (mt != lyricsSyncMtime)
                {
                    lyricsSyncMtime = mt;
                    using var doc = JsonDocument.Parse(File.ReadAllText(lyricsSyncFile));
                    var next = new Dictionary<string, JsonElement>(StringComparer.OrdinalIgnoreCase);
                    if (doc.RootElement.ValueKind == JsonValueKind.Object)
                        foreach (var prop in doc.RootElement.EnumerateObject())
                            next[prop.Name] = prop.Value.Clone();
                    lyricsSyncMap = next;
                }
            }
        }
        catch { }
        return lyricsSyncMap.TryGetValue(cid.Trim(), out entry);
    }
}
var lyricsCache = new System.Collections.Concurrent.ConcurrentDictionary<string, object>(StringComparer.OrdinalIgnoreCase);
var lyricsHttp = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
lyricsHttp.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "OpenMix/1.0 (https://github.com/DogeManTen10/OpenMix-Android)");
static string CleanTrackForLyrics(string s)
{
    s = System.Text.RegularExpressions.Regex.Replace(s ?? "", @"\s*[\(\[](?:ft\.?|feat\.?|featuring|remix|radio edit|edit|explicit|clean)[^\)\]]*[\)\]]", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    s = System.Text.RegularExpressions.Regex.Replace(s, @"\s+(?:ft\.?|feat\.?)\s+.*$", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    return s.Trim();
}
static List<object> ParseLrc(string? lrc)
{
    var list = new List<object>();
    if (string.IsNullOrWhiteSpace(lrc)) return list;
    var rx = new System.Text.RegularExpressions.Regex(@"\[(\d+):(\d+(?:\.\d+)?)\](.*)");
    foreach (var raw in lrc.Split('\n'))
    {
        var m = rx.Match(raw);
        if (!m.Success) continue;
        double min = double.Parse(m.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture);
        double sec = double.Parse(m.Groups[2].Value, System.Globalization.CultureInfo.InvariantCulture);
        string text = m.Groups[3].Value.Trim();
        if (text.Length > 0) list.Add(new { t = Math.Round(min * 60.0 + sec, 2), text });
    }
    return list;
}
app.MapGet("/api/lyrics", async (string? cid, string? artist, string? title) =>
{
    if (TryGetSyncedAudioLyrics(cid, out var exact))
        return Results.Ok(exact);
    string a = CleanTrackForLyrics(artist ?? ""), t = CleanTrackForLyrics(title ?? "");
    if (string.IsNullOrWhiteSpace(t)) return Results.Ok(new { ok = false, lines = Array.Empty<object>() });
    string key = $"{a}|{t}";
    if (lyricsCache.TryGetValue(key, out var cached)) return Results.Ok(cached);
    try
    {
        string url = $"https://lrclib.net/api/get?artist_name={Uri.EscapeDataString(a)}&track_name={Uri.EscapeDataString(t)}";
        using var resp = await lyricsHttp.GetAsync(url);
        JsonElement hit = default;
        bool found = false;
        if (resp.IsSuccessStatusCode)
        {
            using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
            hit = doc.RootElement.Clone();
            found = true;
        }
        if (!found)
        {
            string sUrl = $"https://lrclib.net/api/search?q={Uri.EscapeDataString((a + " " + t).Trim())}";
            using var sResp = await lyricsHttp.GetAsync(sUrl);
            if (sResp.IsSuccessStatusCode)
            {
                using var doc = JsonDocument.Parse(await sResp.Content.ReadAsStringAsync());
                if (doc.RootElement.ValueKind == JsonValueKind.Array && doc.RootElement.GetArrayLength() > 0)
                {
                    foreach (var el in doc.RootElement.EnumerateArray())
                    {
                        if (el.TryGetProperty("syncedLyrics", out var sl) && sl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(sl.GetString()))
                        { hit = el.Clone(); found = true; break; }
                    }
                    if (!found) { hit = doc.RootElement[0].Clone(); found = true; }
                }
            }
        }
        if (found)
        {
            string? synced = hit.TryGetProperty("syncedLyrics", out var slp) && slp.ValueKind == JsonValueKind.String ? slp.GetString() : null;
            string? plain = hit.TryGetProperty("plainLyrics", out var plp) && plp.ValueKind == JsonValueKind.String ? plp.GetString() : null;
            var lines = ParseLrc(synced);
            bool hasSynced = lines.Count > 0;
            if (!hasSynced && !string.IsNullOrWhiteSpace(plain))
            {
                int idx = 0;
                foreach (var pl in plain.Split('\n').Select(x => x.Trim()).Where(x => x.Length > 0).Take(80))
                    lines.Add(new { t = Math.Round(idx++ * 3.2, 2), text = pl });
            }
            var result = (object)new { ok = lines.Count > 0, synced = hasSynced, lines, track = t, artist = a };
            lyricsCache[key] = result;
            return Results.Ok(result);
        }
    }
    catch { }
    var miss = (object)new { ok = false, synced = false, lines = Array.Empty<object>(), track = t, artist = a };
    lyricsCache[key] = miss;
    return Results.Ok(miss);
});

// ---- Online Remote Friends Room (Public Internet Tunnel, PC Host) ----
app.MapGet("/api/online/status", () => Results.Ok(onlineRoom.Status()));
app.MapPost("/api/online/start", async () => Results.Ok(await onlineRoom.StartAsync(opt.Port)));
app.MapPost("/api/online/stop", () => { onlineRoom.Stop(); return Results.Ok(onlineRoom.Status()); });

// ---- PC-Only Custom Song-to-Card Studio Endpoints ----
app.MapGet("/api/art/proxy", async (string? url) =>
{
    if (string.IsNullOrWhiteSpace(url) || !Uri.TryCreate(url, UriKind.Absolute, out var u)
        || u.Scheme != Uri.UriSchemeHttps
        || !(u.Host.EndsWith(".mzstatic.com", StringComparison.OrdinalIgnoreCase) || u.Host.EndsWith(".itunes.apple.com", StringComparison.OrdinalIgnoreCase)))
        return Results.BadRequest();
    try
    {
        var resp = await lyricsHttp.GetAsync(u);
        if (!resp.IsSuccessStatusCode) return Results.NotFound();
        var bytes = await resp.Content.ReadAsByteArrayAsync();
        var ct = resp.Content.Headers.ContentType?.MediaType ?? "image/jpeg";
        return Results.File(bytes, ct);
    }
    catch { return Results.NotFound(); }
});

app.MapGet("/api/art/lookup", async (string? q) =>
{
    if (string.IsNullOrWhiteSpace(q)) return Results.Ok(new { results = Array.Empty<object>() });
    try
    {
        var url = $"https://itunes.apple.com/search?term={Uri.EscapeDataString(q.Trim())}&media=music&entity=song&limit=6";
        using var resp = await lyricsHttp.GetAsync(url);
        if (!resp.IsSuccessStatusCode) return Results.Ok(new { results = Array.Empty<object>() });
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        var list = new List<object>();
        if (doc.RootElement.TryGetProperty("results", out var arr) && arr.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in arr.EnumerateArray())
            {
                string art100 = item.TryGetProperty("artworkUrl100", out var au) ? (au.GetString() ?? "") : "";
                if (string.IsNullOrEmpty(art100)) continue;
                string art600 = art100.Replace("100x100bb", "600x600bb");
                list.Add(new
                {
                    title = item.TryGetProperty("trackName", out var tn) ? (tn.GetString() ?? "") : "",
                    artist = item.TryGetProperty("artistName", out var an) ? (an.GetString() ?? "") : "",
                    artUrl = art600
                });
            }
        }
        return Results.Ok(new { results = list });
    }
    catch { return Results.Ok(new { results = Array.Empty<object>() }); }
});

app.MapGet("/api/customcards", () =>
{
    lock (customStudioLock) return Results.Ok(customStudioCards.ToArray());
});

app.MapPost("/api/customcard/create", async (CustomStudioCreateRequest req) =>
{
    if (string.IsNullOrWhiteSpace(req.Name)) return Results.BadRequest(new { error = "Song title is required." });
    if (string.IsNullOrWhiteSpace(req.AudioBase64)) return Results.BadRequest(new { error = "Audio loop data is required." });
    try
    {
        Directory.CreateDirectory(customAudioDir);
        Directory.CreateDirectory(customArtDir);

        string slug = string.Concat(req.Name.Trim().ToLowerInvariant().Select(ch => char.IsLetterOrDigit(ch) ? ch : '_'));
        while (slug.Contains("__")) slug = slug.Replace("__", "_");
        slug = slug.Trim('_');
        if (slug.Length > 24) slug = slug[..24];
        if (slug.Length == 0) slug = "track";
        string shortId = Guid.NewGuid().ToString("N")[..6];
        string cid = $"custom_{slug}_{shortId}";

        // Save WAV loop
        string audioFile = $"{cid}.wav";
        string ab64 = req.AudioBase64;
        int ac = ab64.IndexOf(','); if (ac >= 0) ab64 = ab64[(ac + 1)..];
        await File.WriteAllBytesAsync(Path.Combine(customAudioDir, audioFile), Convert.FromBase64String(ab64));

        // Save Cover Art (base64 upload or remote iTunes URL)
        string imgFile = $"{cid}.jpg";
        if (!string.IsNullOrWhiteSpace(req.ArtBase64))
        {
            string ib64 = req.ArtBase64;
            int ic = ib64.IndexOf(','); if (ic >= 0) ib64 = ib64[(ic + 1)..];
            string ext = req.ArtBase64.StartsWith("data:image/png", StringComparison.OrdinalIgnoreCase) ? ".png" : ".jpg";
            imgFile = $"{cid}{ext}";
            await File.WriteAllBytesAsync(Path.Combine(customArtDir, imgFile), Convert.FromBase64String(ib64));
        }
        else if (!string.IsNullOrWhiteSpace(req.ArtUrl) && req.ArtUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            var imgBytes = await lyricsHttp.GetByteArrayAsync(req.ArtUrl);
            await File.WriteAllBytesAsync(Path.Combine(customArtDir, imgFile), imgBytes);
        }
        else
        {
            imgFile = "";
        }

        var rec = new CustomStudioCardRecord(
            Cid: cid,
            Name: req.Name.Trim(),
            Artist: string.IsNullOrWhiteSpace(req.Artist) ? "Custom Artist" : req.Artist.Trim(),
            Type: string.IsNullOrWhiteSpace(req.Type) ? "Lead" : req.Type.Trim(),
            Bpm: Math.Clamp(req.Bpm ?? 120f, 60f, 220f),
            Key: string.IsNullOrWhiteSpace(req.Key) ? "C" : req.Key.Trim(),
            Mode: string.IsNullOrWhiteSpace(req.Mode) ? "Minor" : req.Mode.Trim(),
            Power: Math.Clamp(req.Power ?? 3, 1, 3),
            NumBars: Math.Clamp(req.NumBars ?? 8, 4, 32),
            Instrument: string.IsNullOrWhiteSpace(req.Instrument) ? "synth" : req.Instrument.Trim(),
            AudioFile: audioFile,
            ImageFile: imgFile);

        var card = BuildStudioCard(rec);
        lock (customStudioLock)
        {
            customStudioCards.Add(rec);
            Directory.CreateDirectory(Path.GetDirectoryName(customCardsFile)!);
            File.WriteAllText(customCardsFile, JsonSerializer.Serialize(customStudioCards, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true }));
        }
        db.Add(card);
        table.AddCustomCard(card);
        table.Touch();
        Console.WriteLine($"studio: created custom playable card {cid} ({rec.Name} - {rec.Bpm:F0} BPM)");
        return Results.Ok(new { ok = true, cid, card = new { cid = card.Cid, name = card.Name, artist = card.Artist, type = card.Type.ToString(), power = card.Power, bpm = card.Tempo, key = card.Key.ToString(), mode = card.Mode.ToString(), image = card.ImageName, deck = "CUSTOM STUDIO", instruments = card.Instruments } });
    }
    catch (Exception ex) { return Results.BadRequest(new { error = ex.Message }); }
});

app.MapPost("/api/customcard/delete", (CustomStudioDeleteRequest req) =>
{
    if (string.IsNullOrWhiteSpace(req.Cid)) return Results.BadRequest(new { error = "Missing cid." });
    lock (customStudioLock)
    {
        customStudioCards.RemoveAll(x => string.Equals(x.Cid, req.Cid, StringComparison.OrdinalIgnoreCase));
        File.WriteAllText(customCardsFile, JsonSerializer.Serialize(customStudioCards, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true }));
    }
    table.RemoveCustomCard(req.Cid);
    table.Touch();
    return Results.Ok(new { ok = true });
});

// ---- Endless Auto-DJ Engine (PC) ----
var autoDj = new AutoDjEngine(
    table,
    () => director?.Master.Tempo ?? mix?.PlayBpm ?? 120.0,
    () => { var m = director?.Master ?? (120.0, (int?)null, (bool?)null); return (m.Key, m.Minor); });
autoDjRef = autoDj;
autoDj.StateChanged += () => { table.Touch(); try { PushDiscordPresence(); } catch { } };
// Wire Windows 11 native media keys (SMTC) -> OpenMix Play/Pause, Auto-DJ Next Mix, DropMix Transition!
pcMediaBridge.OnPlay += () => { table.Paused = false; ApplySettings(); table.Touch(); PushDiscordPresence(); };
pcMediaBridge.OnPause += () => { table.Paused = true; ApplySettings(); table.Touch(); PushDiscordPresence(); };
pcMediaBridge.OnStop += () => { table.Paused = true; ApplySettings(); table.Touch(); PushDiscordPresence(); };
pcMediaBridge.OnNext += () => { if (autoDj.Enabled) autoDj.NextMix(); else director?.RandomTransition(); table.Touch(); PushDiscordPresence(); };
pcMediaBridge.OnPrevious += () => { director?.RandomTransition(); table.Touch(); PushDiscordPresence(); };

// ---- PC Media Export (Mix Poster / 4K Wallpaper), Discord Webhook, Open URL & Device Handoff ----
static byte[] DecodeMediaBase64(string dataUrlOrB64)
{
    string s = dataUrlOrB64.Trim();
    int comma = s.IndexOf(',');
    if (comma >= 0 && s[..comma].Contains("base64", StringComparison.OrdinalIgnoreCase)) s = s[(comma + 1)..];
    return Convert.FromBase64String(s);
}
static string CleanMediaName(string? name, string fallback)
{
    string fn = Path.GetFileName(string.IsNullOrWhiteSpace(name) ? fallback : name.Trim());
    foreach (char bad in Path.GetInvalidFileNameChars()) fn = fn.Replace(bad, '_');
    return string.IsNullOrWhiteSpace(fn) ? fallback : fn;
}
app.MapPost("/api/open-url", (OpenUrlRequest req) =>
{
    if (!string.IsNullOrWhiteSpace(req.Url) && (req.Url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || req.Url.StartsWith("http://", StringComparison.OrdinalIgnoreCase)))
    {
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(req.Url.Trim()) { UseShellExecute = true }); } catch { }
    }
    return Results.Ok(new { ok = true });
});
app.MapPost("/api/media/save", (MediaImageRequest req) =>
{
    if (string.IsNullOrWhiteSpace(req.DataBase64)) return Results.BadRequest(new { ok = false, error = "Missing image data" });
    try
    {
        byte[] bytes = DecodeMediaBase64(req.DataBase64);
        string fn = CleanMediaName(req.FileName, $"OpenMix_{DateTime.Now:yyyyMMdd_HHmmss}.png");
        string pics = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyPictures), "OpenMix");
        Directory.CreateDirectory(pics);
        string full = Path.Combine(pics, fn);
        File.WriteAllBytes(full, bytes);
        return Results.Ok(new { ok = true, fileName = fn, path = full });
    }
    catch (Exception ex) { return Results.Json(new { ok = false, error = ex.Message }, statusCode: 500); }
});
app.MapPost("/api/discord/webhook", async (DiscordWebhookPostRequest req, CancellationToken ct) =>
{
    string hook = !string.IsNullOrWhiteSpace(req.WebhookUrl) ? req.WebhookUrl.Trim() : discordWebhookUrl;
    if (!string.IsNullOrWhiteSpace(req.WebhookUrl) && req.WebhookUrl.Trim() != discordWebhookUrl)
    {
        discordWebhookUrl = req.WebhookUrl.Trim();
        try
        {
            File.WriteAllText(settingsFile, JsonSerializer.Serialize(new
            {
                music = musicVol, effects = fxVol, crowd = crowdVol, reminders, language,
                digitalCards, bgColor, bgUseM3, cardBoxScale, cardBoxHeight,
                vocalBoostDb, bassBoostDb, classicDropMixMode, uiStyle, appIcon,
                dropBeatMode, vinylCrate3D, controllerRumble, controllerLightbar, adaptiveTriggers, padSpeakerSfx,
                discordRpc = discordRpcEnabled, discordClientId, discordWebhookUrl, liveLyrics, chameleonColors,
            }));
        }
        catch { }
    }
    if (string.IsNullOrWhiteSpace(hook) || !hook.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        return Results.BadRequest(new { ok = false, error = "Paste a valid Discord Webhook URL first" });
    try
    {
        using var form = new MultipartFormDataContent();
        var payload = JsonSerializer.Serialize(new { username = "OpenMix", content = req.Caption ?? "🎧 Live OpenMix Mix" });
        form.Add(new StringContent(payload, System.Text.Encoding.UTF8, "application/json"), "payload_json");
        if (!string.IsNullOrWhiteSpace(req.DataBase64))
        {
            byte[] bytes = DecodeMediaBase64(req.DataBase64);
            string fn = CleanMediaName(req.FileName, "OpenMix_Poster.png");
            var fc = new ByteArrayContent(bytes);
            fc.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("image/png");
            form.Add(fc, "files[0]", fn);
        }
        using var resp = await pcWebhookHttp.PostAsync(hook, form, ct);
        return resp.IsSuccessStatusCode
            ? Results.Ok(new { ok = true, message = "Sent to Discord!" })
            : Results.Json(new { ok = false, error = $"Discord returned {(int)resp.StatusCode}" }, statusCode: 502);
    }
    catch (Exception ex) { return Results.Json(new { ok = false, error = ex.Message }, statusCode: 500); }
});

// Background LAN peer scanner on PC so Instant Handoff sees Pixel Fold, Note 10 & Google TV automatically
_ = Task.Run(async () =>
{
    while (!boardCts.IsCancellationRequested)
    {
        try
        {
            var myIps = new HashSet<string>(LanAddresses(), StringComparer.OrdinalIgnoreCase) { "127.0.0.1", "localhost" };
            using var udp = new UdpClient { EnableBroadcast = true };
            var probe = System.Text.Encoding.UTF8.GetBytes("OPENMIX_DISCOVER");
            foreach (var bcast in BroadcastEndpoints(5051))
                try { await udp.SendAsync(probe, probe.Length, bcast); } catch { }
            var deadline = DateTime.UtcNow.AddMilliseconds(900);
            while (DateTime.UtcNow < deadline)
            {
                using var sub = CancellationTokenSource.CreateLinkedTokenSource(boardCts.Token);
                sub.CancelAfter(Math.Max(80, (int)(deadline - DateTime.UtcNow).TotalMilliseconds));
                try
                {
                    var res = await udp.ReceiveAsync(sub.Token);
                    var doc = JsonDocument.Parse(res.Buffer).RootElement;
                    string ip = doc.TryGetProperty("ip", out var ipEl) ? (ipEl.GetString() ?? res.RemoteEndPoint.Address.ToString()) : res.RemoteEndPoint.Address.ToString();
                    int port = doc.TryGetProperty("port", out var pEl) ? pEl.GetInt32() : 5050;
                    string hName = doc.TryGetProperty("hostName", out var hnEl) ? (hnEl.GetString() ?? "OpenMix Phone") : "OpenMix Phone";
                    string pMode = doc.TryGetProperty("mode", out var pmEl) ? (pmEl.GetString() ?? "freestyle") : "freestyle";
                    string remoteIp = res.RemoteEndPoint.Address.ToString();
                    if (myIps.Contains(ip) || myIps.Contains(remoteIp)) continue;
                    bool isDesk = (doc.TryGetProperty("isDesktop", out var dkEl) && dkEl.ValueKind == JsonValueKind.True) || port == 5080;
                    string peerUrl = $"http://{remoteIp}:{port}";
                    pcPeers[peerUrl] = new PcDiscoveredPeer(peerUrl, hName, isDesk, pMode, DateTime.UtcNow);
                }
                catch { break; }
            }
            var now = DateTime.UtcNow;
            foreach (var kv in pcPeers.ToArray())
                if ((now - kv.Value.LastSeenUtc).TotalSeconds > 24) pcPeers.TryRemove(kv.Key, out _);
        }
        catch { }
        try { await Task.Delay(5000, boardCts.Token); } catch { break; }
    }
});

PcHandoffPayload BuildPcHandoffSnapshot()
{
    var (tempo, key, minor) = director?.Master ?? (mix?.PlayBpm ?? 120.0, null, null);
    var slots = new List<PcHandoffSlot>();
    for (int i = 0; i < 5; i++)
    {
        var c = table.Top(i);
        if (c == null) continue;
        slots.Add(new PcHandoffSlot(i, c.Cid, director?.Volume(i) ?? 0.683, null));
    }
    return new PcHandoffPayload("Windows PC", Math.Round(tempo, 1), key, minor, autoDj.Enabled, autoDj.PaceBars, autoDj.Genre, table.Paused, slots.ToArray());
}
void ApplyPcHandoffSnapshot(PcHandoffPayload snap)
{
    if (table.Mode.Id != "freestyle") table.SetMode("freestyle", new Dictionary<string, string>());
    digitalCards = true;
    table.Paused = snap.Paused;
    for (int i = 0; i < 5; i++) { var top = table.Top(i); if (top != null) table.BoardCard(i, top, false); }
    if (snap.Slots != null)
    {
        foreach (var s in snap.Slots)
        {
            if (s.Slot is < 0 or >= 5 || string.IsNullOrWhiteSpace(s.Cid)) continue;
            var card = db.ResolveCid(s.Cid);
            if (card != null) table.BoardCard(s.Slot, card, true);
        }
    }
    if (director != null)
    {
        if (snap.Tempo is >= 60 and <= 200) director.SetTempo(snap.Tempo);
        if (snap.Key is int k and >= 0 and < 12) director.SetKey(k, snap.Minor ?? (director.Master.Minor ?? false));
        else if (snap.Minor is bool mn) director.SetKey(director.Master.Key ?? 0, mn);
        if (snap.Slots != null)
            foreach (var s in snap.Slots)
                if (s.Slot is >= 0 and < 5)
                    director.SetSlotVolume(s.Slot, Math.Clamp(s.Volume, 0, 1));
    }
    if (snap.AutoDjEnabled) autoDj.Start(snap.AutoDjPace > 0 ? snap.AutoDjPace : 16, snap.AutoDjGenre);
    else autoDj.Stop();
    ApplySettings();
    table.Touch();
    PushDiscordPresence();
}
app.MapGet("/api/handoff/peers", () =>
{
    var now = DateTime.UtcNow;
    var list = pcPeers.Values
        .Where(p => (now - p.LastSeenUtc).TotalSeconds < 24)
        .OrderBy(p => p.Name)
        .Select(p => new { url = p.Url, name = p.Name, isDesktop = p.IsDesktop, mode = p.Mode })
        .ToArray();
    return Results.Ok(new { self = "Windows PC", peers = list });
});
app.MapGet("/api/handoff/snapshot", () => Results.Ok(BuildPcHandoffSnapshot()));
app.MapPost("/api/handoff/receive", (PcHandoffPayload snap) =>
{
    ApplyPcHandoffSnapshot(snap);
    return Results.Ok(new { ok = true, device = "Windows PC" });
});
app.MapPost("/api/handoff/send", async (PcHandoffSendRequest req, CancellationToken ct) =>
{
    string target = (req.PeerUrl ?? "").Trim().TrimEnd('/');
    if (string.IsNullOrWhiteSpace(target)) return Results.BadRequest(new { ok = false, error = "Pick a target device first" });
    try
    {
        if (req.Pull == true)
        {
            using var resp = await pcHandoffHttp.GetAsync(target + "/api/handoff/snapshot", ct);
            resp.EnsureSuccessStatusCode();
            var snap = await resp.Content.ReadFromJsonAsync<PcHandoffPayload>(cancellationToken: ct);
            if (snap != null) ApplyPcHandoffSnapshot(snap);
            return Results.Ok(new { ok = true, message = $"Pulled mix from {snap?.FromDevice ?? "device"}" });
        }
        else
        {
            var snap = BuildPcHandoffSnapshot();
            using var resp = await pcHandoffHttp.PostAsJsonAsync(target + "/api/handoff/receive", snap, ct);
            if (!resp.IsSuccessStatusCode) return Results.Json(new { ok = false, error = $"Target returned {(int)resp.StatusCode}" }, statusCode: 502);
            if (req.PauseLocal != false) { table.Paused = true; ApplySettings(); table.Touch(); PushDiscordPresence(); }
            return Results.Ok(new { ok = true, message = "Mix handed off!" });
        }
    }
    catch (Exception ex) { return Results.Json(new { ok = false, error = ex.Message }, statusCode: 502); }
});

app.MapGet("/api/autodj", () => Results.Ok(autoDj.GetStatus()));
app.MapPost("/api/autodj", (AutoDjRequest? req) =>
{
    if (req?.Enabled == true) autoDj.Start(req.PaceBars, req.Genre);
    else if (req?.Enabled == false) autoDj.Stop();
    else autoDj.Configure(req?.PaceBars, req?.Genre);
    return Results.Ok(autoDj.GetStatus());
});
app.MapPost("/api/autodj/next", () => { autoDj.NextMix(); return Results.Ok(autoDj.GetStatus()); });
app.MapPost("/api/autodj/swap", () => { autoDj.SwapOne(); return Results.Ok(autoDj.GetStatus()); });

// ---- Local RTX 4090 AI Audio-to-DropMix-Art Bridge (127.0.0.1:5089) ----
object aiProcLock = new();
System.Diagnostics.Process? aiProc = null;
DateTime aiLastStartUtc = DateTime.MinValue;
using var aiHttp = new HttpClient { Timeout = TimeSpan.FromMinutes(15) };
string aiDir = new[] { Path.Combine(AppContext.BaseDirectory, "ai"), Path.Combine(root, "ai"), @"D:\OpenMix\ai" }
    .FirstOrDefault(d => File.Exists(Path.Combine(d, "venv", "Scripts", "python.exe")) && File.Exists(Path.Combine(d, "ai_server.py")))
    ?? Path.Combine(AppContext.BaseDirectory, "ai");
string aiPython = Path.Combine(aiDir, "venv", "Scripts", "python.exe");
string aiScript = Path.Combine(aiDir, "ai_server.py");
const string AiBaseUrl = "http://127.0.0.1:5089";

bool AiInstalled() => File.Exists(aiPython) && File.Exists(aiScript);

void KillStaleAiWorkers()
{
    try
    {
        if (aiProc != null)
        {
            try { if (!aiProc.HasExited) aiProc.Kill(entireProcessTree: true); } catch { }
            aiProc = null;
        }
        // Also clear any orphaned ai_server.py python processes squatting on port 5089 from an earlier killed run
        using var ps = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
        {
            FileName = "powershell.exe",
            Arguments = "-NoProfile -WindowStyle Hidden -Command \"Get-CimInstance Win32_Process -Filter \\\"Name like 'python%'\\\" | Where-Object { $_.CommandLine -like '*ai_server.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }\"",
            UseShellExecute = false,
            CreateNoWindow = true,
        });
        ps?.WaitForExit(3500);
    }
    catch { }
}

async Task<bool> EnsureAiServerRunningAsync(bool waitReady = false)
{
    if (!AiInstalled()) return false;
    try
    {
        using var ping = new HttpClient { Timeout = TimeSpan.FromMilliseconds(900) };
        var r = await ping.GetAsync(AiBaseUrl + "/status");
        if (r.IsSuccessStatusCode) return true;
    }
    catch { }

    bool shouldStart = false;
    lock (aiProcLock)
    {
        bool alive = false;
        try { alive = aiProc != null && !aiProc.HasExited; } catch { }
        bool recent = (DateTime.UtcNow - aiLastStartUtc).TotalSeconds < 20;
        if (!alive && !recent)
        {
            aiLastStartUtc = DateTime.UtcNow;
            shouldStart = true;
        }
    }

    if (shouldStart)
    {
        // Clean up any zombie ai_server.py squatting on port 5089 before launching fresh
        KillStaleAiWorkers();
        var psi = new System.Diagnostics.ProcessStartInfo
        {
            FileName = aiPython,
            Arguments = $"\"{aiScript}\"",
            WorkingDirectory = aiDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = false,
            RedirectStandardError = false,
        };
        psi.Environment["OPENMIX_AI_ROOT"] = aiDir;
        psi.Environment["OPENMIX_CUSTOM_AUDIO_DIR"] = customAudioDir;
        psi.Environment["OPENMIX_AI_PORT"] = "5089";
        psi.Environment["PYTHONUNBUFFERED"] = "1";
        try
        {
            lock (aiProcLock) { aiProc = System.Diagnostics.Process.Start(psi); }
        }
        catch (Exception ex)
        {
            Console.WriteLine($"ai: failed to start python server: {ex.Message}");
            return false;
        }
    }

    int maxAttempts = waitReady ? 45 : 20;
    for (int i = 0; i < maxAttempts; i++)
    {
        await Task.Delay(350);
        try
        {
            using var ping = new HttpClient { Timeout = TimeSpan.FromMilliseconds(900) };
            var r = await ping.GetAsync(AiBaseUrl + "/status");
            if (r.IsSuccessStatusCode) return true;
        }
        catch { }
    }
    return false;
}

app.MapGet("/api/ai/art/status", async () =>
{
    if (!AiInstalled())
        return Results.Ok(new { available = false, ready = false, loading = false, stage = "not_installed", gpu = "", error = "Local RTX AI engine not installed in D:\\OpenMix\\ai" });
    try
    {
        using var ping = new HttpClient { Timeout = TimeSpan.FromSeconds(2) };
        var txt = await ping.GetStringAsync(AiBaseUrl + "/status");
        using var doc = JsonDocument.Parse(txt);
        var rootEl = doc.RootElement;
        return Results.Ok(new
        {
            available = true,
            running = true,
            ready = rootEl.TryGetProperty("ready", out var rd) && rd.GetBoolean(),
            loading = rootEl.TryGetProperty("loading", out var ld) && ld.GetBoolean(),
            stage = rootEl.TryGetProperty("stage", out var stg) ? stg.GetString() : "idle",
            gpu = rootEl.TryGetProperty("gpu", out var gp) ? gp.GetString() : "",
            error = rootEl.TryGetProperty("error", out var er) ? er.GetString() : "",
            styles = rootEl.TryGetProperty("styles", out var sty) ? JsonSerializer.Deserialize<object>(sty.GetRawText()) : null,
        });
    }
    catch
    {
        return Results.Ok(new { available = true, running = false, ready = false, loading = false, stage = "sleeping", gpu = "Local CUDA GPU", error = "" });
    }
});

app.MapPost("/api/ai/art/warmup", async () =>
{
    if (!await EnsureAiServerRunningAsync(waitReady: false))
        return Results.Ok(new { ok = false, available = AiInstalled(), error = "Could not start local AI worker." });
    try { await aiHttp.PostAsync(AiBaseUrl + "/warmup", new StringContent("{}", System.Text.Encoding.UTF8, "application/json")); } catch { }
    return Results.Ok(new { ok = true });
});

app.MapPost("/api/ai/art/generate", async (HttpRequest httpReq) =>
{
    if (!await EnsureAiServerRunningAsync(waitReady: true))
        return Results.BadRequest(new { ok = false, error = "Local AI engine is not running or not installed." });
    try
    {
        using var sr = new StreamReader(httpReq.Body);
        string body = await sr.ReadToEndAsync();
        // If a custom studio card cid was supplied without audioBase64/audioFile, resolve its saved audio file!
        try
        {
            using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
            var obj = JsonSerializer.Deserialize<Dictionary<string, object?>>(body) ?? new();
            bool hasAud = (obj.TryGetValue("audioBase64", out var ab) && ab != null && !string.IsNullOrWhiteSpace(ab.ToString()))
                       || (obj.TryGetValue("audioFile", out var af) && af != null && !string.IsNullOrWhiteSpace(af.ToString()));
            if (!hasAud && obj.TryGetValue("cid", out var cidObj) && cidObj != null)
            {
                string cidStr = cidObj.ToString() ?? "";
                CustomStudioCardRecord? found = null;
                lock (customStudioLock) found = customStudioCards.FirstOrDefault(x => string.Equals(x.Cid, cidStr, StringComparison.OrdinalIgnoreCase));
                if (found != null && !string.IsNullOrWhiteSpace(found.AudioFile))
                    obj["audioFile"] = found.AudioFile;
            }
            obj["audioDir"] = customAudioDir;
            body = JsonSerializer.Serialize(obj);
        }
        catch { }

        var resp = await aiHttp.PostAsync(AiBaseUrl + "/generate", new StringContent(body, System.Text.Encoding.UTF8, "application/json"));
        string resTxt = await resp.Content.ReadAsStringAsync();
        return Results.Content(resTxt, "application/json", System.Text.Encoding.UTF8, (int)resp.StatusCode);
    }
    catch (Exception ex)
    {
        return Results.BadRequest(new { ok = false, error = ex.Message });
    }
});

// Clean up child AI Python process tree on shutdown so port 5089 is never orphaned
app.Lifetime.ApplicationStopping.Register(() =>
{
    try { if (aiProc != null && !aiProc.HasExited) aiProc.Kill(entireProcessTree: true); } catch { }
});

// ---- Full Ecosystem Sync: Wear OS (Pixel Watch) & Phone DJ Remote API + UDP :5051 Auto-Discovery ----
string PcPackNameFor(Card? c)
{
    if (c == null) return "";
    if (c.Cid.StartsWith("remap_", StringComparison.OrdinalIgnoreCase))
    {
        var pkId = remaps.GetCustomPackIdByCid(c.Cid);
        if (!string.IsNullOrWhiteSpace(pkId))
        {
            if (customPacks.Get(pkId) is { } cp) return cp.Name;
            var official = decks.Decks.FirstOrDefault(d => string.Equals(d.Icon, pkId, StringComparison.OrdinalIgnoreCase));
            if (official != null) return official.Name;
        }
        if (string.Equals(c.Icon, "om_custom", StringComparison.OrdinalIgnoreCase)) return "Custom Cards";
    }
    return string.IsNullOrEmpty(c.Icon) ? "" : (decks.Decks.FirstOrDefault(d => string.Equals(d.Icon, c.Icon, StringComparison.OrdinalIgnoreCase))?.Name ?? c.Icon);
}
Views.PackNameFor = c => c.Cid.StartsWith("remap_", StringComparison.OrdinalIgnoreCase) ? PcPackNameFor(c) : null;
static string PcFormatGenres(string[]? gs) => gs == null || gs.Length == 0 ? "" : string.Join(" · ", gs.Select(g => (g.StartsWith("genre_", StringComparison.OrdinalIgnoreCase) ? g[6..] : g).Replace('_', ' ').ToUpperInvariant()));
app.MapGet("/api/wear/vu", () => vu?.Now() ?? new { levels = new float[5], beat = 0.0 });
app.MapGet("/api/wear/library", () => new
{
    mixes = mixes.All().Select(x => MixSummary(x.Id, x.S, x.Default)).ToArray(),
    decks = DecksView(),
});
app.MapGet("/api/wear/status", () =>
{
    var m = table.Mode;
    var master = director?.Master ?? (Tempo: mix?.PlayBpm ?? 120.0, Key: (int?)null, Minor: (bool?)null);
    var slots = new object[5];
    Card? newest = null; long bestOrd = -1;
    for (int i = 0; i < 5; i++)
    {
        var top = table.Top(i);
        if (top != null && padOrder[i] >= bestOrd) { bestOrd = padOrder[i]; newest = top; }
        double vol = director?.Volume(i) ?? 0.683;
        bool isDualWild = top?.Type == CardType.Wild && (i == 0 || i == 2 || i == 4);
        string[] partLabels = i switch { 0 => new[] { "LEAD", "LOOP" }, 2 => new[] { "LOOP", "BEAT" }, 4 => new[] { "BEAT", "BASS" }, _ => Array.Empty<string>() };
        double pv0 = isDualWild ? (director?.PartVolume(i, 0) ?? 0.683) : vol;
        double pv1 = isDualWild ? (director?.PartVolume(i, 1) ?? 0.683) : vol;
        bool isMuted = isDualWild ? (pv0 < 0.04 && pv1 < 0.04) : vol < 0.04;
        slots[i] = new
        {
            slot = i, occupied = top != null, cid = top?.Cid ?? "", name = top?.Name ?? "", artist = top?.Artist ?? "",
            type = top?.Type.ToString() ?? "", power = top?.Power ?? 0, image = top?.ImageName ?? "",
            bpm = top != null ? Math.Round(top.Tempo) : 0, key = top != null ? top.Key.ToString() : "", mode = top != null ? top.Mode.ToString() : "",
            genres = top != null ? PcFormatGenres(top.Genres) : "", year = top?.Year ?? "", illustrator = top?.Illustrator ?? "",
            pack = PcPackNameFor(top), order = padOrder[i], muted = isMuted, vol = Math.Round(vol, 3),
            isDualWild, partLabels, partVols = new[] { Math.Round(pv0, 3), Math.Round(pv1, 3) },
        };
    }
    var recent = lastPlayedCard ?? newest;
    object? lastCard = recent == null ? null : new
    {
        cid = recent.Cid, name = recent.Name, artist = recent.Artist, type = recent.Type.ToString(), power = recent.Power,
        image = recent.ImageName, bpm = Math.Round(recent.Tempo), key = recent.Key.ToString(), mode = recent.Mode.ToString(),
        genres = PcFormatGenres(recent.Genres), year = recent.Year ?? "", illustrator = recent.Illustrator ?? "", pack = PcPackNameFor(recent),
    };
    return new
    {
        hostName = "Windows PC",
        mode = m.Id, modeTitle = m.Title, paused = table.Paused, recording = liveRecorder.IsRecording,
        board = new { state = boardStatus.State, battery = boardStatus.Battery, low = boardStatus.BatteryLow, critical = boardStatus.BatteryCritical },
        mix = new
        {
            tempo = Math.Round(mix?.IsTransitioning == true ? mix.PlayBpm : master.Tempo),
            beat = mix != null && !mix.IsEmpty ? Math.Round(mix.BeatPosition, 4) : -1.0,
            minTempo = Math.Round(director?.MinTempo ?? 70), maxTempo = Math.Round(director?.MaxTempo ?? 155),
            key = master.Key is int mk ? MixDirector.KeyName(mk) : null, minor = master.Minor,
            muted = musicVol < 0.02, activeFx = activeFxName,
        },
        settings = new
        {
            music = Math.Round(musicVol, 2), effects = Math.Round(fxVol, 2), crowd = Math.Round(crowdVol, 2),
            vocalBoostDb = Math.Round(vocalBoostDb, 1), bassBoostDb = Math.Round(bassBoostDb, 1),
            classicDropMixMode, uiStyle,
        },
        badges = badges.Recent(), lastCard, slots, vu = vu?.Now(),
    };
});
app.MapPost("/api/wear/action", (WearActionRequest req) =>
{
    var act = (req.Action ?? "").ToLowerInvariant();
    string msg = "OK";
    switch (act)
    {
        case "dropmix":
            if (table.Mode.Id is "freestyle" or "doubleboard" && director != null) director.RandomTransition();
            else table.Button(null);
            msg = "DROPMIX!"; break;
        case "bpm":
            if (director != null) { director.SetTempo(req.Value is double v ? v : director.Master.Tempo + (req.Delta ?? 0)); msg = $"{Math.Round(director.Master.Tempo)} BPM"; }
            break;
        case "key":
            if (director != null) { director.StepKey((int)(req.Delta ?? 1)); msg = "KEY"; }
            break;
        case "mode":
            if (director != null) { director.ToggleMode(); msg = "MODE"; }
            break;
        case "muteall":
            if (musicVol >= 0.02) { wearVolBeforeMute = Math.Max(0.25, musicVol); musicVol = 0; msg = "MUTED"; }
            else { musicVol = wearVolBeforeMute; msg = "UNMUTED"; }
            ApplySettings(); break;
        case "muteslot":
            if (director != null && req.Slot is int ms and >= 0 and < 5)
            {
                if (req.Part is int mp and >= 0 and <= 1)
                {
                    bool wm = director.PartVolume(ms, mp) < 0.04;
                    director.SetSlotPartVolume(ms, mp, wm ? 0.683 : 0.0);
                    msg = wm ? "STEM ON" : "STEM MUTED";
                }
                else
                {
                    bool wm = director.Volume(ms) < 0.04;
                    director.SetSlotVolume(ms, wm ? 0.683 : 0.0);
                    msg = wm ? $"SLOT {ms + 1} ON" : $"SLOT {ms + 1} MUTED";
                }
            }
            break;
        case "slotvol":
            if (director != null && req.Slot is int vs and >= 0 and < 5)
            {
                double lvl = Math.Clamp(req.Value ?? 0.683, 0.0, 1.0);
                if (req.Part is int vp and >= 0 and <= 1) director.SetSlotPartVolume(vs, vp, lvl);
                else director.SetSlotVolume(vs, lvl);
            }
            break;
        case "soloslot":
            if (director != null && req.Slot is int ss and >= 0 and < 5)
            {
                bool alreadySolo = true;
                for (int i = 0; i < 5; i++)
                {
                    if (i == ss || table.Top(i) == null) continue;
                    bool dual = table.Top(i)?.Type == CardType.Wild && (i == 0 || i == 2 || i == 4);
                    bool aud = dual ? (director.PartVolume(i, 0) >= 0.04 || director.PartVolume(i, 1) >= 0.04) : director.Volume(i) >= 0.04;
                    if (aud) { alreadySolo = false; break; }
                }
                for (int i = 0; i < 5; i++)
                {
                    double tgt = alreadySolo || i == ss ? 0.683 : 0.0;
                    bool dual = table.Top(i)?.Type == CardType.Wild && (i == 0 || i == 2 || i == 4);
                    if (dual) { director.SetSlotPartVolume(i, 0, tgt); director.SetSlotPartVolume(i, 1, tgt); }
                    else director.SetSlotVolume(i, tgt);
                }
                msg = alreadySolo ? "ALL ON" : $"SOLO {ss + 1}";
            }
            break;
        case "resetvols":
            if (director != null)
            {
                for (int i = 0; i < 5; i++) { director.SetSlotVolume(i, 0.683); director.SetSlotPartVolume(i, 0, 0.683); director.SetSlotPartVolume(i, 1, 0.683); }
                msg = "0 dB";
            }
            break;
        case "fx": ApplyLiveFxPad(req.Fx); msg = string.IsNullOrEmpty(req.Fx) ? "FX OFF" : req.Fx.ToUpperInvariant(); break;
        case "pause": table.Paused = !table.Paused; ApplySettings(); msg = table.Paused ? "PAUSED" : "PLAYING"; break;
        case "playcard":
            if (!string.IsNullOrEmpty(req.Cid) && db.ResolveCid(req.Cid) is { } pc)
            {
                int slot = req.Slot is int ps and >= 0 and < 5 ? ps : pc.Type switch { CardType.Lead => 0, CardType.Loop => 1, CardType.Beat => 3, CardType.Bass => 4, _ => 2 };
                table.BoardCard(slot, pc, true);
                msg = pc.Name;
            }
            break;
        case "clearslot":
            if (req.Slot is int cs and >= 0 and < 5 && table.Top(cs) is { } ctCard) { table.BoardCard(cs, ctCard, false); msg = $"CLEARED {cs + 1}"; }
            break;
        case "surprise":
            {
                var rng = Random.Shared;
                var all = table.AllCards.Where(c => c.Type != CardType.Fx).ToList();
                var byT = all.GroupBy(c => c.Type).ToDictionary(g => g.Key, g => g.ToList());
                CardType[] want = { CardType.Lead, CardType.Loop, CardType.Beat, CardType.Beat, CardType.Bass };
                for (int i = 0; i < 5; i++)
                    if (byT.TryGetValue(want[i], out var pool) && pool.Count > 0)
                        table.BoardCard(i, pool[rng.Next(pool.Count)], true);
                msg = "SURPRISE MIX!";
            }
            break;
        case "playmix":
            if (!string.IsNullOrEmpty(req.Id))
            {
                var me = mixes.All().FirstOrDefault(x => x.Id == req.Id);
                if (me.S != null)
                {
                    var entries = me.S.Slots.Select(sl => (sl.Slot, Card: MixUtil.ResolveSlotCard(sl, db, customAudioDir))).Where(x => x.Card != null).Select(x => (x.Slot, x.Card!)).ToList();
                    if (entries.Count > 0)
                    {
                        if (director != null)
                        {
                            mixVolumesBefore ??= Enumerable.Range(0, Rules.MaxSlots).Select(director.Volume).ToArray();
                            director.PinMaster = true;
                            if (Enum.TryParse<MusicKey>(me.S.Key, true, out var k) && k != MusicKey.None) director.SetKey((int)k, me.S.Mode == "Minor");
                            director.SetTempo(me.S.Tempo);
                            for (int i = 0; i < Rules.MaxSlots; i++) { var sl = me.S.Slots.FirstOrDefault(x => x.Slot == i); director.SetSlotVolume(i, sl == null ? 0.683 : MixUtil.SnapshotVolume(sl)); }
                        }
                        table.SetMode(new MixPlaybackMode(me.Id, me.S.Name, me.Default, entries, me.S.Tempo, MixUtil.KeyLabel(me.S)));
                        msg = me.S.Name;
                    }
                }
            }
            break;
    }
    table.Touch();
    return Results.Ok(new { ok = true, message = msg });
});

// UDP :5051 auto-discovery responder so Pixel Watch / Google TV / Phone find OpenMix PC automatically on LAN
UdpClient? udpDiscovery = null;
_ = Task.Run(async () =>
{
    try
    {
        udpDiscovery = new UdpClient(5051) { EnableBroadcast = true };
        Console.WriteLine("sync: UDP :5051 discovery responder active (Windows PC)");
        while (!boardCts.IsCancellationRequested)
        {
            var res = await udpDiscovery.ReceiveAsync(boardCts.Token);
            var msg = System.Text.Encoding.UTF8.GetString(res.Buffer).Trim();
            if (msg.StartsWith("OPENMIX_DISCOVER", StringComparison.OrdinalIgnoreCase))
            {
                var ips = LanAddresses().ToArray();
                var ip = ips.FirstOrDefault() ?? "127.0.0.1";
                var reply = JsonSerializer.SerializeToUtf8Bytes(new { app = "OpenMix", ip, ips, port = opt.Port, mode = table.Mode.Id, hostName = "Windows PC", isDesktop = true });
                await udpDiscovery.SendAsync(reply, reply.Length, res.RemoteEndPoint);
            }
        }
    }
    catch { }
});

app.Lifetime.ApplicationStopping.Register(() => { try { pcMediaBridge.Dispose(); } catch { } try { autoDj.Dispose(); } catch { } try { lock (aiProcLock) { if (aiProc != null && !aiProc.HasExited) aiProc.Kill(entireProcessTree: true); } } catch { } onlineRoom.Dispose(); liveRecorder.Dispose(); try { dualSenseSpeaker.Dispose(); } catch { } try { nativeGamepad.Dispose(); } catch { } try { udpDiscovery?.Close(); udpDiscovery?.Dispose(); } catch { } boardCts.Cancel(); player?.Dispose(); });
if (opt.NoWindow) app.Run();
else
{
    // Standalone app: the table lives in DropMix's own native window (Photino: WebView2 on Windows, WebKitGTK on
    // Linux). The server for the phones runs inside this process; closing the window stops everything.
    await app.StartAsync();
    RunTableWindow(HostGuard.WindowUrl($"http://localhost:{opt.Port}/table.html"), app.Lifetime,
        File.Exists(activeIcoPath) ? activeIcoPath : null,
        w => mainWindow = w);
    Console.WriteLine("window: closed — shutting down");
    // stop cleanly (board link, audio) but don't wait on open phone/table streams: the window closing means off
    using (var stopCts = new CancellationTokenSource(TimeSpan.FromSeconds(3)))
        try { await app.StopAsync(stopCts.Token); } catch { }
    Console.WriteLine("stopped");
    Environment.Exit(0);
}

// ---------------- helpers ----------------

static string[] FormatCardGenresArr(string[]? gs) =>
    gs == null || gs.Length == 0
        ? Array.Empty<string>()
        : gs.Select(g => (g.StartsWith("genre_", StringComparison.OrdinalIgnoreCase) ? g[6..] : g).Replace('_', ' ').Trim())
            .Where(g => g.Length > 0)
            .ToArray();

object[] BuildCustomRemapCards()
{
    var list = new List<object>();
    foreach (var r in remaps.All())
    {
        var orig = db.ResolveCid(r.OriginalCid) ?? (r.OriginalCti != 0 ? db.Resolve(new Cti(r.OriginalCti)) : null);
        var eff = remaps.BuildEffectiveCard(r, db);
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
                genres = FormatCardGenresArr(eff.Genres),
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

object DecksView()
{
    var active = decks.Decks.Where(d => table.IsDeckActive(d.Icon)).ToList();
    var owned = collection.OwnedCids();
    var ownedBy = table.AllCards.Where(c => c.Icon != null && owned.Contains(c.Cid)).GroupBy(c => c.Icon!).ToDictionary(g => g.Key, g => g.Count());
    var allRemapItems = BuildCustomRemapCards();
    var remapsByPack = new Dictionary<string, List<object>>(StringComparer.OrdinalIgnoreCase);
    foreach (var item in allRemapItems)
    {
        var pk = item.GetType().GetProperty("customPack")?.GetValue(item)?.ToString() ?? "";
        if (string.IsNullOrWhiteSpace(pk)) pk = "om_custom";
        if (!remapsByPack.TryGetValue(pk, out var bucket)) { bucket = new List<object>(); remapsByPack[pk] = bucket; }
        bucket.Add(item);
    }
    var cardsByIcon = table.AllCards
        .Where(c => !string.IsNullOrEmpty(c.Icon))
        .GroupBy(c => c.Icon, StringComparer.OrdinalIgnoreCase)
        .ToDictionary(
            g => g.Key,
            g => g.OrderBy(c => PackTypeRank(c.Type)).ThenBy(c => c.Power).ThenBy(c => c.Name, StringComparer.OrdinalIgnoreCase)
                .Select(c => (object)new
                {
                    cid = c.Cid, name = c.Name, artist = c.Artist, type = c.Type.ToString(), power = c.Power,
                    image = c.ImageName, bpm = Math.Round(c.Tempo), key = c.Key.ToString(), mode = c.Mode.ToString(),
                    genres = FormatCardGenresArr(c.Genres),
                    illustrator = c.Illustrator, year = c.Year, instruments = c.Instruments,
                    owned = owned.Contains(c.Cid),
                }).ToList(),
            StringComparer.OrdinalIgnoreCase);
    var deckList = decks.Decks.Select(d =>
    {
        var list = cardsByIcon.TryGetValue(d.Icon, out var cl) ? new List<object>(cl) : new List<object>();
        if (remapsByPack.TryGetValue(d.Icon, out var extra)) list.AddRange(extra);
        return (object)new
        {
            d.Icon, d.Name, d.Kind, d.Season, Count = list.Count,
            active = table.IsDeckActive(d.Icon),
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
    foreach (var cp in customPacks.All())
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
        customPacks = customPacks.All(),
        ownedCount = table.AllCards.Count(c => owned.Contains(c.Cid)),
        totalCards = table.AllCards.Count,
        activeCount = active.Count,
        cardCount = table.ActiveCards.Count,
        customCount = allRemapItems.Length,
        all = table.ActiveDecks == null,
    };
}

// Content root: the imported copy in %LOCALAPPDATA%\OpenMix\content, else (development) a folder above the
// app that holds data/cards.csv. Null = nothing imported yet.
static string? TryFindContentRoot()
{
    var imported = ContentPaths.Default;
    if (File.Exists(Path.Combine(imported, "data", "cards.csv"))) return imported;
    foreach (var start in new[] { AppContext.BaseDirectory, Directory.GetCurrentDirectory() })
    {
        for (var d = new DirectoryInfo(start); d != null; d = d.Parent)
            if (File.Exists(Path.Combine(d.FullName, "data", "cards.csv"))) return d.FullName;
    }
    return null;
}

// The big-screen game view: Edge in app mode (chromeless window), else the default browser.
/// <summary>Opens the table in a native window and blocks until the user closes it (Photino needs an STA thread with
/// its own message loop). If the app is stopped another way, the window is closed too.</summary>
static void RunTableWindow(string url, IHostApplicationLifetime life, string? customIco = null, Action<Photino.NET.PhotinoWindow>? onCreated = null)
{
    var t = new Thread(() =>
    {
        try
        {
            var w = new Photino.NET.PhotinoWindow()
                .SetTitle("OpenMix")
                .SetUseOsDefaultSize(false).SetSize(1600, 900).Center()
                .SetResizable(true)
                .SetMaximized(true)
                .SetContextMenuEnabled(false)
                .SetDevToolsEnabled(false)
                .SetLogVerbosity(0);
            var ico = (customIco != null && File.Exists(customIco)) ? customIco : Path.Combine(AppContext.BaseDirectory, "app.ico");
            if (File.Exists(ico)) w.SetIconFile(ico);
            w.RegisterWindowCreatedHandler((s, e) =>
            {
                onCreated?.Invoke(w);
                if (File.Exists(ico)) WinIcon.ApplyToHwnd(w.WindowHandle, ico);
            });
            onCreated?.Invoke(w);
            w.Load(new Uri(url));
            var reg = life.ApplicationStopping.Register(() => { try { w.Close(); } catch { } });
            w.WaitForClose();
            reg.Dispose();
        }
        catch (Exception ex) { Console.WriteLine($"window: couldn't open ({ex.Message}) — browse to {url}"); Thread.Sleep(Timeout.Infinite); }
    });
    if (OperatingSystem.IsWindows()) t.SetApartmentState(ApartmentState.STA);
    t.Start(); t.Join();
}

static IEnumerable<string> LanAddresses()
{
    static bool IsVirtual(NetworkInterface n)
    {
        var txt = (n.Name + " " + n.Description).ToLowerInvariant();
        return txt.Contains("vmware") || txt.Contains("virtual") || txt.Contains("vethernet")
            || txt.Contains("hyper-v") || txt.Contains("wsl") || txt.Contains("tailscale")
            || txt.Contains("bluetooth") || txt.Contains("vbox") || txt.Contains("zerotier") || txt.Contains("nordlynx");
    }
    return NetworkInterface.GetAllNetworkInterfaces()
        .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
        .SelectMany(n =>
        {
            var props = n.GetIPProperties();
            bool hasGw = props.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.Any.Equals(g.Address));
            bool virt = IsVirtual(n);
            return props.UnicastAddresses
                .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(a.Address))
                .Select(a => (Ip: a.Address.ToString(), HasGw: hasGw, Virt: virt, LinkLocal: a.Address.ToString().StartsWith("169.254.")));
        })
        .Where(x => !x.LinkLocal)
        .OrderByDescending(x => x.HasGw && !x.Virt)
        .ThenByDescending(x => !x.Virt)
        .ThenByDescending(x => x.Ip.StartsWith("192.168."))
        .Select(x => x.Ip)
        .Distinct();
}

static IEnumerable<IPEndPoint> BroadcastEndpoints(int port)
{
    var set = new HashSet<string>();
    var list = new List<IPEndPoint>();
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
    if (set.Add(IPAddress.Broadcast.ToString())) list.Add(new IPEndPoint(IPAddress.Broadcast, port));
    return list;
}

record JoinRequest(string? Name, string? Token);
record KickRequest(string? Name);
record PlayRequest(string? Token, string? Cid, int Pad);
record TokenRequest(string? Token);
record PadRequest(string? Token, int Pad);
record TeamRequest(string? Token, string? Team);
record ModeActionRequest(string? Token, string? Action, string? Arg);
record ModeRequest(string? Mode, Dictionary<string, string>? Options);
record HostRequest(string? Action, Dictionary<string, string>? Args);
record DecksRequest(string[]? Active, string[]? Toggle, string? Preset);
record SettingsRequest(double? Music, double? Effects, double? Crowd, bool? Reminders, string? Language,
    bool? DigitalCards = null, string? BgColor = null, bool? BgUseM3 = null, double? CardBoxScale = null,
    int? CardBoxHeight = null, double? VocalBoostDb = null, double? BassBoostDb = null,
    bool? ClassicDropMixMode = null, string? UiStyle = null, string? AppIcon = null,
    bool? DropBeatMode = null, bool? VinylCrate3D = null, string? ControllerRumble = null, string? ControllerLightbar = null,
    bool? AdaptiveTriggers = null, bool? PadSpeakerSfx = null,
    bool? DiscordRpc = null, string? DiscordClientId = null, string? DiscordWebhookUrl = null,
    bool? LiveLyrics = null, bool? ChameleonColors = null,
    bool? AmbientEdgeFrame = null, bool? SpatialAudio = null, bool? WindowsMediaKeys = null,
    bool? DualBoardMode = null, double? BoardLedDimmer = null, bool? BoardAutoWake = null, bool? AutoSyncProfile = null);
record SlotSwapRequest(int From, int To);
record ProfileSyncedSettings(bool? DigitalCards, bool? LiveLyrics, bool? ClassicDropMixMode, string? UiStyle, bool? Reminders, string? ControllerRumble, double? BoardLedDimmer);
record ProfileImportPayload(string? DeviceName, bool IsDesktop, OpenMix.Host.CustomPackDef[]? CustomPacks, OpenMix.Host.CardRemap[]? Remaps, Snapshot[]? Mixes, string[]? ActiveDecks, long SettingsUpdatedUtc, ProfileSyncedSettings? Settings, string[]? CustomArtFiles, string[]? CustomAudioFiles);
record CustomStudioCardRecord(string Cid, string Name, string Artist, string Type, float Bpm, string Key, string Mode, int Power, int NumBars, string Instrument, string AudioFile, string ImageFile);
record CustomStudioCreateRequest(string? Name, string? Artist, string? Type, float? Bpm, string? Key, string? Mode, int? Power, int? NumBars, string? Instrument, string? AudioBase64, string? ArtBase64, string? ArtUrl);
record CustomStudioDeleteRequest(string? Cid);
record DiscordActivityRequest(string? Label);
record DiscordRelayRequest(bool Active, string? Details, string? State);
record PauseRequest(bool On);
record LightsRequest(double? Offset);
record StudioRequest(string? Action, double? Value, int? Slot, int? Part = null, string? Fx = null);
record DigitalPlayRequest(string? Cid, int Pad);
record DigitalClearRequest(int Pad);
record WearActionRequest(string? Action, int? Slot = null, int? Part = null, double? Value = null, double? Delta = null, string? Fx = null, string? Cid = null, string? Id = null);
record MixRequest(string? Id, string? Name);
record BoardSimRequest(int Slot, string? Cid, int? Cti, bool Added, string? Uid = null);
record DeckBuilderRequest(bool Open);

sealed class BoardStatus
{
    public bool Enabled { get; set; }
    public string State { get; set; } = "off";          // off | scanning | searching | connected | lost
    public string? Name { get; set; }
    public string? Firmware { get; set; }
    public int Battery { get; set; } = -1;
    public double BatteryLevel { get; set; } = -1;               // 0..1 display bar (the original's battery monitor)
    public bool BatteryLow { get; set; }
    public bool BatteryCritical { get; set; }
    public bool ForcedOff { get; set; }                          // disconnected for a low battery: show the popup
    public int[] UnknownSlots { get; set; } = Array.Empty<int>();  // slots holding a card the database doesn't know (> 2 s)
}

sealed class Options
{
    public int Port = 5080; public bool Board; public bool NoBoard; public bool BoardTrace; public bool NoAudio; public bool NoWindow; public bool BoardSim; public bool NoGate; public int Hand = 5;
    public double GraceSeconds = 15; public string? Root; public string Mode = "freestyle";
    public static Options Parse(string[] a)
    {
        var o = new Options();
        for (int i = 0; i < a.Length; i++)
            switch (a[i])
            {
                case "--port": o.Port = int.Parse(a[++i]); break;
                case "--board": o.Board = true; break;
                case "--no-board": o.NoBoard = true; break;
                case "--board-trace": o.Board = true; o.BoardTrace = true; break;
                case "--no-audio": o.NoAudio = true; break;
                case "--no-window": o.NoWindow = true; break;
#if DEBUG
                // development only; release builds have no way around the board check
                case "--board-sim": o.BoardSim = true; break;
                case "--no-gate": o.NoGate = true; break;
#endif
                case "--hand": o.Hand = int.Parse(a[++i]); break;
                case "--grace": o.GraceSeconds = double.Parse(a[++i], System.Globalization.CultureInfo.InvariantCulture); break;
                case "--root": case "--content": o.Root = a[++i]; break;
                case "--mode": o.Mode = a[++i]; break;
            }
        if (!o.NoWindow && !o.NoBoard) o.Board = true;      // the standalone app uses the board unless told not to
        return o;
    }
}

// Compact JSON views for the phone (keeps the payload small and stable).
static class Views
{
    public record CardV(string Cid, string Name, string Artist, string Type, string Image, string Key, string Mode, float Bpm, int Power, string? Fx,
        string[] Instruments, string Icon, string? Num, string? Print, string? Ability, string? Picto, string[]? Genres = null, string? Year = null, string? Illustrator = null, string? Credits = null, int NumBars = 8, string? PackName = null);
    /// <summary>Printed details (print ID, "NN/15") from the set CSVs, for the physical-card look on phones.</summary>
    public static Dictionary<string, (string print, int index, int count)> Print = new();
    public record PadV(int Pad, CardV? Top, string? Source, string? PlayedBy, int Stack, string? Owner, bool Silenced, bool Valid);
    public record PlayerV(string Name, string Status, int HandCount, string Team);
    public record StateV(long Version, string? You, PadV[] Pads, CardV[] Hand, PlayerV[] Players, int Deck, object Mode, object? Mix, object? Board, object? Badges, object? Walk, object? Gate);
    /// <summary>Mix tempo/key/bar for the screens (set by the host when audio is on).</summary>
    public static Func<object?> MixState = () => null;
    public static Func<object?> BoardState = () => null;
    public static Func<object?> BadgeState = () => null;
    public static Func<object?> WalkState = () => null;
    public static Func<object?> GateState = () => null;
    public static Func<string> ModeId = () => "";
    public static Func<Card, string?> PackNameFor = _ => null;

    public static CardV Of(Card c) => new(c.Cid, c.Name, c.Artist, c.Type.ToString(), c.ImageName,
        c.Key.ToString(), c.Mode.ToString(), c.Tempo, c.Power,
        c.Type != CardType.Fx ? null
        : ModeId() == "lanes" ? "Clears every single request, plus Levels in its row"   // Lanes ignores the card's own ability
        : ModeId() == "party" ? "Meets any request on screen (for no points)"           // Party: FX dismisses every active request
        : (c.ScreenText.Length > 0 ? Loc.Get(c.ScreenText) : null) ?? FxAbility.Parse(c.Ability)?.Describe(),
        c.Instruments, c.Icon,
        Print.TryGetValue(c.Cid, out var pi) && pi.count > 0 ? $"{pi.index:00}/{pi.count}" : null,
        Print.TryGetValue(c.Cid, out var pj) && pj.print.Length > 0 ? pj.print : null,
        c.Type == CardType.Fx && c.Ability.Length > 0 ? c.Ability : null,
        c.Type == CardType.Fx && c.ScreenText.StartsWith("fx_") ? "fxp_" + c.ScreenText[3..] : null,   // official pictogram (assets_raw/obb_ui)
        c.Genres.Length > 0 ? c.Genres.Select(g => g.StartsWith("genre_") ? g[6..] : g).ToArray() : null,
        c.Year.Length > 0 ? c.Year : null, c.Illustrator.Length > 0 ? c.Illustrator : null, c.Credits.Length > 0 ? c.Credits : null,
        c.NumBars > 0 ? c.NumBars : 8, PackNameFor(c));

    public static StateV Of(Table.Snapshot s) => new(
        s.Version, s.You,
        s.Pads.Select(p => new PadV(p.Pad, p.Top is null ? null : Of(p.Top.Card), p.Top?.Source.ToString(), p.Top?.PlayedBy, p.StackCount,
            p.Top?.Owner is Side o && o != Side.None ? o.ToString() : null, p.Top?.Silenced ?? false, p.Top?.Valid ?? true)).ToArray(),
        (s.Hand ?? Array.Empty<Card>()).Select(Of).ToArray(),
        s.Players.Select(p => new PlayerV(p.Name, p.Status.ToString(), p.HandCount, p.Team.ToString())).ToArray(),
        s.DeckCount, s.Mode, MixState(), BoardState(), BadgeState(), WalkState(), GateState());
}

static class WinIcon
{
    const uint IMAGE_ICON = 1;
    const uint LR_LOADFROMFILE = 0x0010;
    const uint LR_DEFAULTSIZE = 0x0040;
    const uint WM_SETICON = 0x0080;

    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    static extern IntPtr LoadImageW(IntPtr hInst, string name, uint type, int cx, int cy, uint fuLoad);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    public static void WriteIcoFromPng(string pngPath, string icoPath)
    {
        var png = File.ReadAllBytes(pngPath);
        using var fs = new FileStream(icoPath, FileMode.Create, FileAccess.Write);
        using var bw = new BinaryWriter(fs);
        bw.Write((ushort)0);              // reserved
        bw.Write((ushort)1);              // type = ICO
        bw.Write((ushort)1);              // image count
        bw.Write((byte)0);                // width 256
        bw.Write((byte)0);                // height 256
        bw.Write((byte)0);                // color count
        bw.Write((byte)0);                // reserved
        bw.Write((ushort)1);              // planes
        bw.Write((ushort)32);             // bpp
        bw.Write((uint)png.Length);       // PNG payload size
        bw.Write((uint)22);               // payload offset
        bw.Write(png);
    }

    public static void ApplyToHwnd(IntPtr hwnd, string icoPath)
    {
        if (hwnd == IntPtr.Zero || !File.Exists(icoPath)) return;
        try
        {
            IntPtr hBig = LoadImageW(IntPtr.Zero, icoPath, IMAGE_ICON, 256, 256, LR_LOADFROMFILE);
            IntPtr hSmall = LoadImageW(IntPtr.Zero, icoPath, IMAGE_ICON, 32, 32, LR_LOADFROMFILE);
            if (hBig == IntPtr.Zero) hBig = LoadImageW(IntPtr.Zero, icoPath, IMAGE_ICON, 0, 0, LR_LOADFROMFILE | LR_DEFAULTSIZE);
            if (hBig != IntPtr.Zero) SendMessage(hwnd, WM_SETICON, (IntPtr)1, hBig);
            if (hSmall != IntPtr.Zero) SendMessage(hwnd, WM_SETICON, IntPtr.Zero, hSmall);
            else if (hBig != IntPtr.Zero) SendMessage(hwnd, WM_SETICON, IntPtr.Zero, hBig);
        }
        catch { }
    }
}

/// <summary>True Windows borderless exclusive-style fullscreen (covers the entire physical monitor including the taskbar,
/// with zero titlebar or borders, and restores exact previous style + window placement on exit).</summary>
static class WinFullScreen
{
    const int GWL_STYLE = -16;
    const int GWL_EXSTYLE = -20;
    const long WS_CAPTION = 0x00C00000L;
    const long WS_THICKFRAME = 0x00040000L;
    const long WS_MINIMIZEBOX = 0x00020000L;
    const long WS_MAXIMIZEBOX = 0x00010000L;
    const long WS_SYSMENU = 0x00080000L;
    const long WS_MAXIMIZE = 0x01000000L;
    const long WS_POPUP = 0x80000000L;
    const long WS_EX_DLGMODALFRAME = 0x00000001L;
    const long WS_EX_WINDOWEDGE = 0x00000100L;
    const long WS_EX_CLIENTEDGE = 0x00000200L;
    const long WS_EX_STATICEDGE = 0x00020000L;
    const uint MONITOR_DEFAULTTONEAREST = 2;
    const uint SWP_NOSIZE = 0x0001;
    const uint SWP_NOMOVE = 0x0002;
    const uint SWP_NOZORDER = 0x0004;
    const uint SWP_FRAMECHANGED = 0x0020;
    const uint SWP_SHOWWINDOW = 0x0040;
    const uint SWP_NOOWNERZORDER = 0x0200;
    static readonly IntPtr HWND_TOP = IntPtr.Zero;

    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    struct POINT { public int X, Y; }

    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    struct RECT { public int Left, Top, Right, Bottom; }

    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    struct WINDOWPLACEMENT
    {
        public int length, flags, showCmd;
        public POINT ptMinPosition, ptMaxPosition;
        public RECT rcNormalPosition;
    }

    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential, CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    struct MONITORINFO
    {
        public int cbSize;
        public RECT rcMonitor, rcWork;
        public uint dwFlags;
    }

    [System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);
    [System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
    static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool GetWindowPlacement(IntPtr hWnd, ref WINDOWPLACEMENT lpwndpl);
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool SetWindowPlacement(IntPtr hWnd, [System.Runtime.InteropServices.In] ref WINDOWPLACEMENT lpwndpl);
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);
    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    static extern bool GetMonitorInfoW(IntPtr hMonitor, ref MONITORINFO lpmi);
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    static bool _saved;
    static long _savedStyle, _savedExStyle;
    static WINDOWPLACEMENT _savedPlacement;

    public static void Set(IntPtr hwnd, bool fullScreen)
    {
        if (hwnd == IntPtr.Zero) return;
        if (fullScreen)
        {
            if (!_saved)
            {
                _savedStyle = GetWindowLongPtr(hwnd, GWL_STYLE).ToInt64();
                _savedExStyle = GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64();
                _savedPlacement = new WINDOWPLACEMENT { length = System.Runtime.InteropServices.Marshal.SizeOf<WINDOWPLACEMENT>() };
                GetWindowPlacement(hwnd, ref _savedPlacement);
                _saved = true;
            }
            var mi = new MONITORINFO { cbSize = System.Runtime.InteropServices.Marshal.SizeOf<MONITORINFO>() };
            IntPtr hMon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            if (!GetMonitorInfoW(hMon, ref mi)) return;

            long newStyle = (_savedStyle & ~(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU | WS_MAXIMIZE)) | WS_POPUP;
            long newExStyle = _savedExStyle & ~(WS_EX_DLGMODALFRAME | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE);
            SetWindowLongPtr(hwnd, GWL_STYLE, new IntPtr(newStyle));
            SetWindowLongPtr(hwnd, GWL_EXSTYLE, new IntPtr(newExStyle));

            var rc = mi.rcMonitor;
            SetWindowPos(hwnd, HWND_TOP, rc.Left, rc.Top, rc.Right - rc.Left, rc.Bottom - rc.Top,
                SWP_NOOWNERZORDER | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
        }
        else if (_saved)
        {
            SetWindowLongPtr(hwnd, GWL_STYLE, new IntPtr(_savedStyle));
            SetWindowLongPtr(hwnd, GWL_EXSTYLE, new IntPtr(_savedExStyle));
            SetWindowPlacement(hwnd, ref _savedPlacement);
            SetWindowPos(hwnd, IntPtr.Zero, 0, 0, 0, 0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
            _saved = false;
        }
    }
}

sealed record GamepadRumbleRequest(float Strong = 0.5f, float Weak = 0.35f, int DurationMs = 70);
sealed record GamepadFocusRequest(int Slot = -1, string? Color = null, string? Context = null, string? Fx = null, float FxDepth = 0f, bool StudioOpen = false);
sealed record GamepadSfxRequest(string? Kind = null, string? CardType = null, float Pitch = 0f, float Gain = 0f);
sealed record RemapSetRequest(
    string? Uid = null,
    string? OriginalCid = null,
    string? TargetCid = null,
    string? CustomName = null,
    string? CustomArtist = null,
    string? CustomImage = null,
    string? CustomAudioCid = null,
    string? CustomAudioFile = null,
    string? CustomWildLead = null,
    string? CustomWildLoop = null,
    string? CustomWildBeat = null,
    string? CustomWildBass = null,
    string? CustomTransitionFile = null,
    string? CustomType = null,
    float? CustomBpm = null,
    string? CustomKey = null,
    string? CustomMode = null,
    int? CustomPower = null,
    string? CustomGenres = null,
    string? CustomYear = null,
    string[]? CustomInstruments = null,
    string? CustomPack = null);
sealed record CustomPackSaveRequest(string? Id = null, string? Name = null, string? Icon = null, string? Color = null);
sealed record CustomPackDeleteRequest(string? Id = null);
sealed record RemapResetRequest(string? Uid = null);
sealed record UploadFileRequest(string? FileName = null, string? DataBase64 = null);
sealed record RemapImportRequest(OpenMix.Host.CardRemap[]? Remaps = null);
sealed record RemapSyncRequest(string? PeerUrl = null);
sealed record RemapExportPayload(string? DeviceName = null, OpenMix.Host.CardRemap[]? Remaps = null, string[]? CustomArtFiles = null, string[]? CustomAudioFiles = null);
sealed record MixImportSyncRequest(Snapshot[]? Mixes = null);
sealed record MixSyncRequest(string? PeerUrl = null);
sealed record MixExportSyncPayload(string? DeviceName = null, Snapshot[]? Mixes = null, string[]? CustomArtFiles = null, string[]? CustomAudioFiles = null);
sealed record UpdateInstallRequest(string? DownloadUrl = null, string? BuildId = null);
sealed record AutoDjRequest(bool? Enabled = null, int? PaceBars = null, string? Genre = null);
sealed record OpenUrlRequest(string? Url = null);
sealed record MediaImageRequest(string? FileName = null, string? DataBase64 = null, string? Caption = null);
sealed record DiscordWebhookPostRequest(string? WebhookUrl = null, string? FileName = null, string? DataBase64 = null, string? Caption = null);
sealed record PcDiscoveredPeer(string Url, string Name, bool IsDesktop, string Mode, DateTime LastSeenUtc);
sealed record PcHandoffSlot(int Slot, string? Cid, double Volume, double[]? PartVols);
sealed record PcHandoffPayload(string? FromDevice, double Tempo, int? Key, bool? Minor, bool AutoDjEnabled, int AutoDjPace, string? AutoDjGenre, bool Paused, PcHandoffSlot[]? Slots);
sealed record PcHandoffSendRequest(string? PeerUrl = null, bool? PauseLocal = true, bool? Pull = false);
