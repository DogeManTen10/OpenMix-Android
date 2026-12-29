using System.Text.Json;
using OpenMix.Cards;

namespace OpenMix.Game;

/// <summary>
/// OVERDRIVE (1-4 Players): Musical Beat-Bomb &amp; Hype Showdown.
/// A ticking fuse races around the table while the mix plays. Complete the active DropMix
/// challenge (color, power level, target slot, instrument, beat-slot, clear, or DropMix button)
/// before the fuse hits zero to score speed + streak bonuses and pass the bomb to the next DJ.
/// Works with the physical DropMix board, Wi-Fi phone remotes (1-4 players), or both together!
/// </summary>
public sealed class OverdriveMode : GameMode
{
    public override string Id => "overdrive";
    public override string Title => "Overdrive";

    public enum Phase { Lobby, Intro, Play, Flash, Over }

    public sealed class DjSlot
    {
        public required string Name { get; set; }
        public string? RemotePlayer { get; set; }
        public int ColorIndex { get; set; }
        public int Lives { get; set; } = 3;
        public int MaxLives { get; set; } = 3;
        public int Score { get; set; }
        public int Streak { get; set; }
        public int BestStreak { get; set; }
        public int Defuses { get; set; }
        public bool Alive => Lives > 0;
    }

    public sealed record Challenge(
        long Id,
        string Kind,          // "Type", "Power", "Slot", "Instrument", "BeatSlot", "Button", "Clear", "Wild"
        string Prompt,
        string Sub,
        string? CardType,     // "Lead", "Loop", "Beat", "Bass", "Wild"
        int TargetSlot,       // 0..4 or -1
        int MinPower,         // 1..3 or 0
        string? Instrument,   // "vocal", "drums", "synth", "guitar"
        string Accent);       // hex color

    public sealed record HighScore(string Name, int Score, int Wave, int Players, string Speed, DateTime When);

    Phase _phase = Phase.Lobby;
    readonly List<DjSlot> _djs = new();
    int _localCount = 2;              // 1..4 when playing locally on the physical board (auto-expands for remote players)
    int _maxLives = 3;                // 3 or 5
    string _speed = "Normal";         // Chill, Normal, Turbo
    int _turn;                        // index into _djs
    int _wave;                        // total challenges completed/attempted
    Challenge? _challenge;
    DateTime _phaseEnds;
    DateTime _fuseStart;
    double _fuseDuration = 14.0;
    string _bannerTitle = "";
    string _bannerSub = "";
    string _bannerTone = "ok";        // "ok", "boom", "wild", "heal"
    long _bannerId;
    long _noticeId;
    string? _noticeText;
    long _turnSerial;
    string? _winnerName;
    bool _newHigh;
    string? _boardFile;
    List<HighScore> _leaderboard = new();

    static readonly string[] DjColors = { "#FFF100", "#EB0C6D", "#00BFF3", "#50B048" };
    static readonly string[] SpeedNames = { "Chill", "Normal", "Turbo" };

    public override bool AcceptsBoardCards => _phase is Phase.Play or Phase.Flash;

    public override (bool InGame, double Progress) Crowd =>
        _phase is Phase.Play or Phase.Flash ? (true, Math.Clamp(_wave / 18.0, 0.15, 1.0)) : (false, 0);

    public override LightCue Lights
    {
        get
        {
            if (T.RemoveCardsPrompt) return new LightCue(LightScene.RemoveAll);
            if (_phase == Phase.Lobby) return new LightCue(LightScene.RegistrationParty);
            if (_phase == Phase.Intro) return new LightCue(LightScene.GameStarting);
            if (_phase == Phase.Over) return new LightCue(LightScene.Victory);
            if (_phase == Phase.Flash && _bannerTone == "boom") return new LightCue(LightScene.ErrorBlink, Serial: _bannerId);
            if (_phase == Phase.Play && _challenge != null)
            {
                if (_challenge.TargetSlot is >= 0 and < 5)
                {
                    var v = new bool[5];
                    v[_challenge.TargetSlot] = true;
                    // Use TargetSlot (NOT Spinner!) so MainActivity never suspends physical NFC polling while waiting for a card!
                    return new LightCue(LightScene.TargetSlot, Side.None, v, _challenge.Id);
                }
            }
            return new LightCue(LightScene.Normal, Serial: _turnSerial);
        }
    }

    public override void Configure(IDictionary<string, string> options)
    {
        if (options.TryGetValue("overdriveBoard", out var bf) && !string.IsNullOrWhiteSpace(bf))
        {
            _boardFile = bf;
            LoadLeaderboard();
        }
        if (options.TryGetValue("speed", out var sp) && SpeedNames.Contains(sp, StringComparer.OrdinalIgnoreCase))
            _speed = SpeedNames.First(x => x.Equals(sp, StringComparison.OrdinalIgnoreCase));
        if (options.TryGetValue("lives", out var lv) && int.TryParse(lv, out var li) && li is 3 or 5)
            _maxLives = li;
        if (options.TryGetValue("players", out var pl) && int.TryParse(pl, out var pi) && pi is >= 1 and <= 4)
            _localCount = pi;
    }

    public override void Start()
    {
        _phase = Phase.Lobby;
        _challenge = null;
        _wave = 0;
        _turn = 0;
        _winnerName = null;
        _newHigh = false;
        _bannerTitle = "";
        _bannerSub = "";
        RebuildLobbyDjs();
    }

    public override void OnPlayerJoined(Player p)
    {
        if (_phase == Phase.Lobby) RebuildLobbyDjs();
        else if (_phase is Phase.Intro or Phase.Play or Phase.Flash)
        {
            EnsureHand(p, 7);
            // Attach to an open local DJ slot if available
            var open = _djs.FirstOrDefault(d => d.RemotePlayer == null && d.Alive);
            if (open != null) { open.RemotePlayer = p.Name; open.Name = p.Name; }
        }
    }

    public override void OnPlayerLeft(Player p)
    {
        if (_phase == Phase.Lobby) RebuildLobbyDjs();
    }

    public override void Resumed(TimeSpan d)
    {
        if (_phase is Phase.Intro or Phase.Flash) _phaseEnds += d;
        if (_phase == Phase.Play) { _fuseStart += d; _phaseEnds += d; }
    }

    void RebuildLobbyDjs()
    {
        _djs.Clear();
        var connected = T.PlayersByName.Values.Where(p => !p.IsLocal && p.Status == PlayerStatus.Connected).Take(4).ToList();
        int count = Math.Clamp(Math.Max(_localCount, connected.Count), 1, 4);
        for (int i = 0; i < count; i++)
        {
            var rp = i < connected.Count ? connected[i] : null;
            _djs.Add(new DjSlot
            {
                Name = rp?.Name ?? (count == 1 ? "SOLO DJ" : $"DJ {i + 1}"),
                RemotePlayer = rp?.Name,
                ColorIndex = i,
                Lives = _maxLives,
                MaxLives = _maxLives,
            });
        }
    }

    void EnsureHand(Player p, int target) => T.DrawTo(p, target);

    ActionResult BeginMatch()
    {
        if (BoardMustBeCleared()) return ActionResult.Fail("Remove cards from the board to start.");
        foreach (var pad in T.Pads) pad.Clear();
        foreach (var pl in T.PlayersByName.Values) { pl.Hand.Clear(); EnsureHand(pl, 7); }
        RebuildLobbyDjs();
        foreach (var dj in _djs)
        {
            dj.Lives = _maxLives;
            dj.MaxLives = _maxLives;
            dj.Score = 0;
            dj.Streak = 0;
            dj.BestStreak = 0;
            dj.Defuses = 0;
        }
        _wave = 0;
        _turn = 0;
        _winnerName = null;
        _newHigh = false;
        _phase = Phase.Intro;
        _phaseEnds = DateTime.UtcNow.AddSeconds(2.1);
        _bannerTitle = _djs.Count == 1 ? "SOLO SURVIVAL" : $"{_djs.Count}-DJ OVERDRIVE";
        _bannerSub = "DEFUSE THE BEAT BEFORE THE FUSE RUNS OUT!";
        _bannerTone = "wild";
        _bannerId = NextId();
        T.EmitMusic("party_start");
        return ActionResult.Success;
    }

    double BaseFuseSeconds()
    {
        var (start, floor, step) = _speed switch
        {
            "Chill" => (18.0, 8.5, 0.45),
            "Turbo" => (10.0, 4.8, 0.35),
            _       => (14.0, 6.2, 0.40),
        };
        return Math.Max(floor, start - _wave * step);
    }

    void StartNextChallenge(DateTime now)
    {
        // Advance to next alive DJ
        if (_djs.Count == 0) { _phase = Phase.Over; return; }
        int tries = 0;
        while (!_djs[_turn].Alive && tries++ < _djs.Count)
            _turn = (_turn + 1) % _djs.Count;

        _phase = Phase.Play;
        _fuseDuration = BaseFuseSeconds();
        _fuseStart = now;
        _phaseEnds = now.AddSeconds(_fuseDuration);
        _turnSerial = NextId();
        _challenge = PickChallenge(_djs[_turn]);
        T.EmitMusic("keysfx:request_appear");
    }

    Challenge PickChallenge(DjSlot active)
    {
        Player? rp = active.RemotePlayer != null && T.PlayersByName.TryGetValue(active.RemotePlayer, out var found) ? found : null;
        if (rp != null) EnsureHand(rp, 7);
        var hand = rp?.Hand;

        int occupied = Enumerable.Range(0, 5).Count(i => T.TopOf(i) != null);
        var candidates = new List<Func<Challenge>>();

        // 1. Card color / type challenges (always solvable for phone players if they hold that type or a Wild)
        (CardType ct, string label, string col)[] colors =
        {
            (CardType.Lead, "YELLOW (LEAD)", "#FFF100"),
            (CardType.Loop, "RED (LOOP)", "#EB0C6D"),
            (CardType.Beat, "BLUE (BEAT)", "#00BFF3"),
            (CardType.Bass, "GREEN (BASS)", "#50B048"),
        };
        foreach (var (ct, lbl, col) in colors)
        {
            bool ok = hand == null || hand.Any(c => c.Type == ct || c.Type == CardType.Wild);
            if (ok)
                candidates.Add(() => new Challenge(NextId(), "Type", $"DROP {lbl}", "PLAY A MATCHING COLOR OR WILD CARD", ct.ToString(), -1, 0, null, col));
        }

        // 2. Target specific slot (lights up that board slot!)
        int slotPick = T.Rng.Next(5);
        string[] slotCols = { "#FFF100", "#EB0C6D", "#00BFF3", "#00BFF3", "#50B048" };
        if (hand == null || hand.Any(c => Rules.IsTypeValidInSlot(c.Type, slotPick)))
            candidates.Add(() => new Challenge(NextId(), "Slot", $"HIT SLOT {slotPick + 1}", "PLACE ANY VALID CARD ON THE LIT SLOT", null, slotPick, 0, null, slotCols[slotPick]));

        // 3. Power level challenges
        int lvl = _wave >= 4 && T.Rng.NextDouble() < 0.45 ? 3 : 2;
        if (hand == null || hand.Any(c => c.Type == CardType.Wild || c.Power >= lvl))
            candidates.Add(() => new Challenge(NextId(), "Power", $"DROP LEVEL {lvl}+", "BRING THE HEAT WITH A HIGH-POWER CARD", null, -1, lvl, null, "#FF9F1C"));

        // 4. Beat an occupied slot's level
        var beatable = Enumerable.Range(0, 5)
            .Where(i => T.TopOf(i) is { Card: var c } && c.Power is >= 1 and < 3)
            .ToList();
        if (beatable.Count > 0)
        {
            int bSlot = beatable[T.Rng.Next(beatable.Count)];
            int need = T.TopOf(bSlot)!.Card.Power + 1;
            if (hand == null || hand.Any(c => Rules.IsTypeValidInSlot(c.Type, bSlot) && (c.Type == CardType.Wild || c.Power >= need)))
                candidates.Add(() => new Challenge(NextId(), "BeatSlot", $"OVERPOWER SLOT {bSlot + 1}", $"PLAY LEVEL {need}+ OVER SLOT {bSlot + 1}", null, bSlot, need, null, "#FF4D6D"));
        }

        // 5. Instrument call
        string[] insts = { "vocal", "drums", "synth", "guitar" };
        var inst = insts[T.Rng.Next(insts.Length)];
        if (hand == null || hand.Any(c => c.Type == CardType.Wild || c.Instruments.Any(x => x.Equals(inst, StringComparison.OrdinalIgnoreCase))))
            candidates.Add(() => new Challenge(NextId(), "Instrument", $"PLAY {inst.ToUpperInvariant()}", $"DROP ANY CARD FEATURING {inst.ToUpperInvariant()}", null, -1, 0, inst, "#B388FF"));

        // 6. DropMix button smash (fun rhythm breaker!)
        if (_wave >= 1)
            candidates.Add(() => new Challenge(NextId(), "Button", "SMASH DROPMIX BUTTON!", "HIT THE CENTER BUTTON TO SHIFT THE MIX", null, -1, 0, null, "#FFFFFF"));

        // 7. Clear a card when board is getting full (3+ cards)
        if (occupied >= 3)
            candidates.Add(() => new Challenge(NextId(), "Clear", "CLEAR ANY SLOT!", "LIFT OR CLEAR ANY CARD OFF THE BOARD", null, -1, 0, null, "#FF6B6B"));

        // Avoid repeating the exact same Kind twice in a row when possible
        var lastKind = _challenge?.Kind;
        var built = candidates.Select(f => f()).ToList();
        var fresh = built.Where(c => c.Kind != lastKind).ToList();
        var pool = fresh.Count > 0 ? fresh : built;
        return pool[T.Rng.Next(pool.Count)];
    }

    bool Satisfies(Challenge ch, Card card, int pad)
    {
        if (ch.Kind == "Button" || ch.Kind == "Clear") return false;
        // Wild cards are ultimate Overdrive defusers on any card challenge (except wrong slot on Slot/BeatSlot)!
        bool isWild = card.Type == CardType.Wild;
        return ch.Kind switch
        {
            "Type" => isWild || card.Type.ToString().Equals(ch.CardType, StringComparison.OrdinalIgnoreCase),
            "Slot" => pad == ch.TargetSlot,
            "Power" => isWild || card.Power >= ch.MinPower,
            "BeatSlot" => pad == ch.TargetSlot && (isWild || card.Power >= ch.MinPower),
            "Instrument" => isWild || card.Instruments.Any(x => x.Equals(ch.Instrument, StringComparison.OrdinalIgnoreCase)),
            "Wild" => isWild,
            _ => true,
        };
    }

    void CompleteDefuse(bool usedWild, string? customNote = null)
    {
        var now = DateTime.UtcNow;
        var dj = _djs[_turn];
        double fracLeft = Math.Clamp((_phaseEnds - now).TotalSeconds / Math.Max(0.1, _fuseDuration), 0, 1);

        dj.Streak++;
        dj.Defuses++;
        if (dj.Streak > dj.BestStreak) dj.BestStreak = dj.Streak;
        int mult = Math.Min(4, 1 + (dj.Streak - 1) / 2);

        int speedBonus = fracLeft >= 0.62 ? 150 : fracLeft >= 0.35 ? 75 : 25;
        int wildBonus = usedWild ? 150 : 0;
        int gained = (100 + speedBonus + wildBonus) * mult;
        dj.Score += gained;

        string tier = customNote ?? (usedWild ? "WILD OVERDRIVE!" : fracLeft >= 0.62 ? "LIGHTNING!" : fracLeft >= 0.35 ? "CLUTCH!" : "DEFUSED!");
        string tone = usedWild ? "wild" : "ok";

        // 5-streak restores a lost life!
        if (dj.Streak > 0 && dj.Streak % 5 == 0 && dj.Lives < dj.MaxLives)
        {
            dj.Lives++;
            tier = "5-STREAK HEAL +1 ♥";
            tone = "heal";
        }

        _wave++;
        _turn = (_turn + 1) % _djs.Count;
        _bannerTitle = tier;
        _bannerSub = $"{dj.Name.ToUpperInvariant()} +{gained:N0} PTS{(mult > 1 ? $" · ×{mult} STREAK!" : "")}";
        _bannerTone = tone;
        _bannerId = NextId();
        _phase = Phase.Flash;
        _phaseEnds = now.AddSeconds(0.95);
        T.EmitMusic(usedWild ? "keysfx:request_perfect" : "keysfx:request_met");
        Notice($"{dj.Name} defused! +{gained:N0}");
    }

    void TriggerExplosion(DateTime now)
    {
        var dj = _djs[_turn];
        dj.Lives = Math.Max(0, dj.Lives - 1);
        dj.Streak = 0;
        _wave++;

        bool eliminated = !dj.Alive;
        _bannerTitle = eliminated ? $"{dj.Name.ToUpperInvariant()} OUT!" : "BEAT DROPPED!";
        _bannerSub = eliminated ? "0 LIVES LEFT — ELIMINATED!" : $"{dj.Name.ToUpperInvariant()} LOST A LIFE ({dj.Lives} LEFT)";
        _bannerTone = "boom";
        _bannerId = NextId();
        T.EmitMusic("keysfx:request_failed");
        Notice(_bannerSub);

        int aliveCount = _djs.Count(d => d.Alive);
        if ((_djs.Count == 1 && aliveCount == 0) || (_djs.Count > 1 && aliveCount <= 1))
        {
            FinishMatch();
            return;
        }

        _turn = (_turn + 1) % _djs.Count;
        _phase = Phase.Flash;
        _phaseEnds = now.AddSeconds(1.55);
    }

    void FinishMatch()
    {
        _phase = Phase.Over;
        var ranked = _djs.OrderByDescending(d => d.Alive ? 1 : 0).ThenByDescending(d => d.Score).ToList();
        var top = ranked.FirstOrDefault();
        _winnerName = top?.Name ?? "DJ";
        T.EmitMusic("party_victory");

        if (top != null && top.Score > 0)
        {
            int prevBest = _leaderboard.Count > 0 ? _leaderboard[0].Score : 0;
            _newHigh = top.Score > prevBest;
            _leaderboard.Add(new HighScore(top.Name, top.Score, _wave, _djs.Count, _speed, DateTime.UtcNow));
            _leaderboard = _leaderboard.OrderByDescending(x => x.Score).Take(12).ToList();
            SaveLeaderboard();
        }
    }

    void Notice(string text) { _noticeId = NextId(); _noticeText = text; }

    public override bool Tick(DateTime now)
    {
        if (_phase == Phase.Intro && now >= _phaseEnds)
        {
            StartNextChallenge(now);
            return true;
        }
        if (_phase == Phase.Flash && now >= _phaseEnds)
        {
            StartNextChallenge(now);
            return true;
        }
        if (_phase == Phase.Play)
        {
            if (now >= _phaseEnds) { TriggerExplosion(now); return true; }
            return true; // keep clients synced with smooth fuse progress
        }
        return false;
    }

    bool IsPlayersTurn(Player p)
    {
        if (_phase != Phase.Play || _djs.Count == 0) return false;
        var cur = _djs[_turn];
        if (cur.RemotePlayer == null) return true; // local/shared turn
        return string.Equals(cur.RemotePlayer, p.Name, StringComparison.OrdinalIgnoreCase);
    }

    public override ActionResult Play(Player p, Card card, int pad)
    {
        if (_phase != Phase.Play) return ActionResult.Fail("Wait for the next round.");
        if (!IsPlayersTurn(p)) return ActionResult.Fail($"It's {_djs[_turn].Name}'s turn!");
        if (pad < 0 || pad >= Table.PadCount) return ActionResult.Fail("Invalid slot.");
        if (!Rules.IsTypeValidInSlot(card.Type, pad)) return ActionResult.Fail($"{card.Type} can't go on slot {pad + 1}.");

        p.Hand.Remove(card);
        T.Pads[pad].Add(new PadCard { Card = card, Source = CardSource.Player, PlayedBy = p.Name });
        EnsureHand(p, 7);
        EvaluatePlacedCard(card, pad);
        return ActionResult.Success;
    }

    public override ActionResult Clear(Player p, int pad)
    {
        if (_phase != Phase.Play) return ActionResult.Fail("Wait for the next round.");
        if (!IsPlayersTurn(p)) return ActionResult.Fail($"It's {_djs[_turn].Name}'s turn!");
        if (pad < 0 || pad >= Table.PadCount || T.Pads[pad].Count == 0) return ActionResult.Fail("That slot is empty.");

        T.Pads[pad].RemoveAt(T.Pads[pad].Count - 1);
        if (_challenge?.Kind == "Clear")
            CompleteDefuse(false, "DECK CLEARED!");
        return ActionResult.Success;
    }

    public override ActionResult Draw(Player p, int count)
    {
        if (_phase != Phase.Play) return ActionResult.Fail("Wait for the round.");
        if (!IsPlayersTurn(p)) return ActionResult.Fail($"It's {_djs[_turn].Name}'s turn!");
        // Allow swapping 1 card when stuck at a tiny fuse penalty (-1.5s)
        if (p.Hand.Count >= 7 && p.Hand.Count > 0)
        {
            T.DiscardPile.Add(p.Hand[0]);
            p.Hand.RemoveAt(0);
        }
        EnsureHand(p, 7);
        _phaseEnds = _phaseEnds.AddSeconds(-1.0);
        Notice($"{p.Name} drew fresh card (-1s)");
        return ActionResult.Success;
    }

    public override ActionResult Button(Player? p)
    {
        T.EmitMusic("freestyle_button");
        if (_phase == Phase.Play && _challenge?.Kind == "Button")
        {
            if (p != null && !IsPlayersTurn(p)) return ActionResult.Fail($"It's {_djs[_turn].Name}'s turn!");
            CompleteDefuse(false, "BUTTON SMASH!");
        }
        return ActionResult.Success;
    }

    public override void BoardPlaced(Card card, int pad)
    {
        if (_phase != Phase.Play)
        {
            base.BoardPlaced(card, pad);
            return;
        }
        bool legal = Rules.IsTypeValidInSlot(card.Type, pad);
        T.Pads[pad].Add(new PadCard { Card = card, Source = CardSource.Board, Valid = legal });
        if (!legal)
        {
            _phaseEnds = _phaseEnds.AddSeconds(-1.2);
            T.EmitMusic("keysfx:request_warning");
            Notice("Wrong slot color! (-1.2s)");
            return;
        }
        EvaluatePlacedCard(card, pad);
    }

    public override void BoardLifted(Card card, int pad)
    {
        base.BoardLifted(card, pad);
        if (_phase == Phase.Play && _challenge?.Kind == "Clear")
            CompleteDefuse(false, "DECK CLEARED!");
    }

    void EvaluatePlacedCard(Card card, int pad)
    {
        if (_challenge == null) return;
        if (Satisfies(_challenge, card, pad))
        {
            CompleteDefuse(card.Type == CardType.Wild);
        }
        else
        {
            // Wrong card trims 1.5s off the fuse so you have to scramble!
            _phaseEnds = _phaseEnds.AddSeconds(-1.5);
            T.EmitMusic("keysfx:request_warning");
            Notice($"Need {_challenge.Prompt}! (-1.5s)");
        }
    }

    public override ActionResult Action(Player p, string action, string? arg)
    {
        return HandleControl(action, arg);
    }

    public override ActionResult HostAction(string action, IDictionary<string, string> args)
    {
        args.TryGetValue("value", out var v);
        return HandleControl(action, v);
    }

    ActionResult HandleControl(string action, string? value)
    {
        switch (action.ToLowerInvariant())
        {
            case "start":
                return BeginMatch();
            case "lobby":
                Start();
                return ActionResult.Success;
            case "speed":
                if (!string.IsNullOrEmpty(value) && SpeedNames.Contains(value, StringComparer.OrdinalIgnoreCase))
                    _speed = SpeedNames.First(x => x.Equals(value, StringComparison.OrdinalIgnoreCase));
                return ActionResult.Success;
            case "lives":
                if (int.TryParse(value, out var lv) && lv is 3 or 5)
                {
                    _maxLives = lv;
                    if (_phase == Phase.Lobby) RebuildLobbyDjs();
                }
                return ActionResult.Success;
            case "players":
                if (int.TryParse(value, out var pc) && pc is >= 1 and <= 4)
                {
                    _localCount = pc;
                    if (_phase == Phase.Lobby) RebuildLobbyDjs();
                }
                return ActionResult.Success;
            case "resetscores":
                _leaderboard.Clear();
                SaveLeaderboard();
                return ActionResult.Success;
            default:
                return ActionResult.Fail("Unknown action.");
        }
    }

    void LoadLeaderboard()
    {
        if (string.IsNullOrEmpty(_boardFile) || !File.Exists(_boardFile)) return;
        try { _leaderboard = JsonSerializer.Deserialize<List<HighScore>>(File.ReadAllText(_boardFile)) ?? new(); }
        catch { _leaderboard = new(); }
    }

    void SaveLeaderboard()
    {
        if (string.IsNullOrEmpty(_boardFile)) return;
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_boardFile)!);
            File.WriteAllText(_boardFile, JsonSerializer.Serialize(_leaderboard));
        }
        catch { }
    }

    public override object View(Player? viewer)
    {
        var now = DateTime.UtcNow;
        double fuseLeft = _phase == Phase.Play ? Math.Max(0, (_phaseEnds - now).TotalSeconds) : 0;
        double fuseFrac = _phase == Phase.Play ? Math.Clamp(fuseLeft / Math.Max(0.1, _fuseDuration), 0, 1) : 1;
        var active = _djs.Count > 0 && _turn >= 0 && _turn < _djs.Count ? _djs[_turn] : null;
        bool viewerTurn = viewer != null && IsPlayersTurn(viewer);

        return new
        {
            id = Id,
            title = Title,
            phase = _phase.ToString().ToLowerInvariant(),
            wave = _wave + 1,
            speed = _speed,
            lives = _maxLives,
            localPlayers = _localCount,
            fuseLeft = Math.Round(fuseLeft, 2),
            fuseDuration = Math.Round(_fuseDuration, 2),
            fuseFrac = Math.Round(fuseFrac, 3),
            turn = _turn,
            activeDj = active?.Name,
            yourTurn = viewerTurn,
            canPlay = viewer == null || (_phase == Phase.Play && viewerTurn),
            canClear = _phase == Phase.Play && _challenge?.Kind == "Clear" && (viewer == null || viewerTurn),
            canDraw = _phase == Phase.Play && (viewer == null || viewerTurn),
            canButton = _phase == Phase.Play && (viewer == null || viewerTurn),
            allowDraw = _phase == Phase.Play && (viewer == null || viewerTurn),
            allowClear = _phase == Phase.Play && (viewer == null || viewerTurn),
            buttonArmed = _phase == Phase.Play && _challenge?.Kind == "Button" && (viewer == null || viewerTurn),
            waitText = _phase == Phase.Play && !viewerTurn
                ? $"Waiting for {active?.Name ?? "active DJ"}…"
                : _phase == Phase.Flash ? _bannerTitle : "Get ready…",
            challenge = _challenge,
            banner = _bannerId > 0 ? new { id = _bannerId, title = _bannerTitle, sub = _bannerSub, tone = _bannerTone } : null,
            notice = _noticeId > 0 ? new { id = _noticeId, text = _noticeText } : null,
            winner = _winnerName,
            newHigh = _newHigh,
            djs = _djs.Select((d, idx) => new
            {
                index = idx,
                name = d.Name,
                remote = d.RemotePlayer != null,
                color = DjColors[d.ColorIndex % DjColors.Length],
                lives = d.Lives,
                maxLives = d.MaxLives,
                score = d.Score,
                streak = d.Streak,
                bestStreak = d.BestStreak,
                defuses = d.Defuses,
                alive = d.Alive,
                active = _phase is Phase.Play or Phase.Flash && idx == _turn,
            }).ToArray(),
            leaderboard = _leaderboard.Take(8).Select(e => new { name = e.Name, score = e.Score, wave = e.Wave, players = e.Players, speed = e.Speed }).ToArray(),
            slots = SlotViews(),
            legal = LegalMap(viewer, (c, i) => _phase == Phase.Play && viewerTurn && Rules.IsTypeValidInSlot(c.Type, i)),
        };
    }
}
