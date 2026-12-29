using System.Text.Json;
using OpenMix.Cards;

namespace OpenMix.Game;

/// <summary>
/// SHOWDOWN (2-8 Players): Themed Live DJ Mix-Off &amp; Crowd Vote!
/// Two DJs go head-to-head building live DropMix mixes for a creative Theme + Style Bonus
/// while the rest of the table (up to 8 players!) listens back-to-back with instant A/B
/// audio switching, fires live Hype Reactions, and votes for the champion mix.
/// Works locally on the physical board, with 2-8 Wi-Fi remote phones, or mixed together!
/// </summary>
public sealed class ShowdownMode : GameMode
{
    public override string Id => "showdown";
    public override string Title => "Showdown";

    public enum Phase { Lobby, Matchup, BuildA, SwitchDeck, BuildB, Vote, Reveal, Over }

    public sealed class Contestant
    {
        public required string Name { get; set; }
        public string? RemotePlayer { get; set; }
        public int ColorIndex { get; set; }
        public int Score { get; set; }
        public int Wins { get; set; }
        public int Battles { get; set; }
        public int HypeTotal { get; set; }
    }

    public sealed record ThemeCard(string Title, string Vibe, string Accent);
    public sealed record StyleTwist(string Kind, string Label, int Bonus);
    public sealed record HypeBurst(long Id, string From, string Kind, string Emoji, string ForSide);
    public sealed record HighScore(string Name, int Score, int Wins, int Players, DateTime When);

    static readonly string[] DjColors =
    {
        "#FFF100", "#EB0C6D", "#00BFF3", "#50B048",
        "#FF9F1C", "#B388FF", "#FF5E7E", "#38F2C0"
    };

    static readonly ThemeCard[] Themes =
    {
        new("MIDNIGHT ROOFTOP", "SMOOTH, GLOWING & LATE-NIGHT", "#00BFF3"),
        new("FINAL BOSS FIGHT", "HEAVY, INTENSE & UNSTOPPABLE", "#EB0C6D"),
        new("NEON STREET RACE", "FAST, ELECTRIC & HIGH-OCTANE", "#FFF100"),
        new("90s HOUSE PARTY", "BOUNCY GROOVES & CLASSIC HOOKS", "#50B048"),
        new("MAIN STAGE DROP", "FESTIVAL ANTHEM — BLOW THE ROOF OFF", "#FF9F1C"),
        new("CYBERPUNK HEIST", "DARK SYNTHS & SLICK PRECISION", "#B388FF"),
        new("VILLAIN ENTRANCE", "DRAMATIC, BOLD & ICONIC", "#FF4D6D"),
        new("SUNSET BEACH CLUB", "WARM, UPLIFTING & GOLDEN HOUR", "#FFD166"),
        new("ALIEN DISCO", "FUNKY, WEIRD & OUT OF THIS WORLD", "#38F2C0"),
        new("EPIC MOVIE TRAILER", "CINEMATIC BUILD & MASSIVE PAYOFF", "#00BFF3"),
        new("UNDERGROUND RAVE", "HYPNOTIC BASS & NONSTOP ENERGY", "#EB0C6D"),
        new("STADIUM FINALE", "CHAMPIONSHIP VICTORY VIBES", "#FFF100"),
        new("RETRO ARCADE", "PLAYFUL, CATCHY & PIXEL-CHARGED", "#50B048"),
        new("LATE NIGHT CRUISE", "WINDOWS DOWN & BASS HUMMING", "#B388FF"),
        new("WORKOUT PR", "PURE ADRENALINE — NO MERCY", "#FF9F1C"),
        new("THROWBACK PROM", "SING-ALONG CHORUS & DANCE FLOOR MAGIC", "#FF5E7E"),
    };

    static readonly StyleTwist[] Twists =
    {
        new("Vocal", "INCLUDE A VOCAL CARD", 150),
        new("Drums", "INCLUDE DRUMS", 150),
        new("Synth", "INCLUDE SYNTH", 150),
        new("Guitar", "INCLUDE GUITAR", 150),
        new("Level3", "INCLUDE A LEVEL 3 CARD", 150),
        new("Wild", "DROP A WILD CARD", 150),
        new("Full4", "FILL AT LEAST 4 SLOTS", 150),
        new("Bass", "INCLUDE A GREEN BASS CARD", 150),
        new("Lead", "INCLUDE A YELLOW LEAD CARD", 150),
    };

    Phase _phase = Phase.Lobby;
    readonly List<Contestant> _djs = new();
    int _localCount = 4;        // 2..8
    int _setSeconds = 25;       // 15, 25, 35
    int _totalRounds = 1;       // 1 or 2
    readonly List<(int A, int B)> _schedule = new();
    int _battleIdx;
    ThemeCard _theme = Themes[0];
    StyleTwist _twist = Twists[0];
    readonly Card?[] _mixA = new Card?[5];
    readonly Card?[] _mixB = new Card?[5];
    string _listening = "a";    // "a" or "b"
    bool _autoFlipped;
    DateTime _phaseStart;
    DateTime _phaseEnds;
    readonly Dictionary<string, string> _votes = new(StringComparer.OrdinalIgnoreCase); // voterKey -> "a" | "b"
    int _hypeA, _hypeB;
    readonly List<HypeBurst> _hypes = new();
    int _lastScoreA, _lastScoreB, _lastVotesA, _lastVotesB;
    bool _lastBonusA, _lastBonusB;
    string _lastWinnerSide = "tie";
    string? _championName;
    bool _newHigh;
    long _noticeId;
    string? _noticeText;
    string? _boardFile;
    List<HighScore> _leaderboard = new();

    public override bool AcceptsBoardCards => _phase is Phase.BuildA or Phase.BuildB;

    public override (bool InGame, double Progress) Crowd =>
        _phase is Phase.BuildA or Phase.BuildB or Phase.Vote or Phase.Reveal
            ? (true, Math.Clamp((_battleIdx + 1.0) / Math.Max(1, _schedule.Count), 0.25, 1.0))
            : (false, 0);

    public override LightCue Lights
    {
        get
        {
            if (T.RemoveCardsPrompt) return new LightCue(LightScene.RemoveAll);
            if (_phase == Phase.Lobby) return new LightCue(LightScene.RegistrationParty);
            if (_phase == Phase.Matchup) return new LightCue(LightScene.GameStarting);
            if (_phase is Phase.Reveal or Phase.Over) return new LightCue(LightScene.Victory);
            return LightCue.Normal;
        }
    }

    public override void Configure(IDictionary<string, string> options)
    {
        if (options.TryGetValue("showdownBoard", out var bf) && !string.IsNullOrWhiteSpace(bf))
        {
            _boardFile = bf;
            LoadLeaderboard();
        }
        if (options.TryGetValue("players", out var pl) && int.TryParse(pl, out var pi) && pi is >= 2 and <= 8)
            _localCount = pi;
        if (options.TryGetValue("setTime", out var st) && int.TryParse(st, out var si) && si is 15 or 25 or 35)
            _setSeconds = si;
        if (options.TryGetValue("rounds", out var rd) && int.TryParse(rd, out var ri) && ri is 1 or 2)
            _totalRounds = ri;
    }

    public override void Start()
    {
        _phase = Phase.Lobby;
        _schedule.Clear();
        _battleIdx = 0;
        _votes.Clear();
        _hypes.Clear();
        _championName = null;
        _newHigh = false;
        ClearSnapshots();
        RebuildLobbyDjs();
    }

    public override void OnPlayerJoined(Player p)
    {
        if (_phase == Phase.Lobby) RebuildLobbyDjs();
        else
        {
            T.DrawTo(p, 7);
            var open = _djs.FirstOrDefault(d => d.RemotePlayer == null);
            if (open != null) { open.RemotePlayer = p.Name; open.Name = p.Name; }
        }
    }

    public override void OnPlayerLeft(Player p)
    {
        if (_phase == Phase.Lobby) RebuildLobbyDjs();
    }

    public override void Resumed(TimeSpan d)
    {
        if (_phase is Phase.Matchup or Phase.BuildA or Phase.SwitchDeck or Phase.BuildB or Phase.Vote or Phase.Reveal)
        {
            _phaseStart += d;
            _phaseEnds += d;
        }
    }

    void ClearSnapshots()
    {
        Array.Clear(_mixA);
        Array.Clear(_mixB);
    }

    void RebuildLobbyDjs()
    {
        _djs.Clear();
        var connected = T.PlayersByName.Values.Where(p => !p.IsLocal && p.Status == PlayerStatus.Connected).Take(8).ToList();
        int count = Math.Clamp(Math.Max(_localCount, connected.Count), 2, 8);
        for (int i = 0; i < count; i++)
        {
            var rp = i < connected.Count ? connected[i] : null;
            _djs.Add(new Contestant
            {
                Name = rp?.Name ?? $"DJ {i + 1}",
                RemotePlayer = rp?.Name,
                ColorIndex = i,
            });
        }
    }

    ActionResult BeginMatch()
    {
        if (BoardMustBeCleared()) return ActionResult.Fail("Remove cards from the board to start.");
        foreach (var pad in T.Pads) pad.Clear();
        foreach (var pl in T.PlayersByName.Values) { pl.Hand.Clear(); T.DrawTo(pl, 7); }
        RebuildLobbyDjs();
        foreach (var dj in _djs)
        {
            dj.Score = 0;
            dj.Wins = 0;
            dj.Battles = 0;
            dj.HypeTotal = 0;
        }
        BuildSchedule();
        _battleIdx = 0;
        _championName = null;
        _newHigh = false;
        StartBattle(DateTime.UtcNow);
        T.EmitMusic("party_start");
        return ActionResult.Success;
    }

    void BuildSchedule()
    {
        _schedule.Clear();
        int n = _djs.Count;
        if (n < 2) return;
        for (int r = 0; r < _totalRounds; r++)
        {
            var order = Enumerable.Range(0, n).OrderBy(_ => T.Rng.Next()).ToList();
            for (int i = 0; i + 1 < order.Count; i += 2)
                _schedule.Add((order[i], order[i + 1]));
            if (order.Count % 2 == 1)
            {
                int lone = order[^1];
                int opp = order[T.Rng.Next(order.Count - 1)];
                _schedule.Add((lone, opp));
            }
        }
    }

    (Contestant A, Contestant B) CurrentPair()
    {
        if (_schedule.Count == 0 || _battleIdx >= _schedule.Count)
            return (_djs[0], _djs[Math.Min(1, _djs.Count - 1)]);
        var (a, b) = _schedule[_battleIdx];
        return (_djs[a], _djs[b]);
    }

    void StartBattle(DateTime now)
    {
        ClearSnapshots();
        _votes.Clear();
        _hypes.Clear();
        _hypeA = 0;
        _hypeB = 0;
        _listening = "a";
        _autoFlipped = false;
        foreach (var pad in T.Pads) pad.Clear();
        foreach (var pl in T.PlayersByName.Values) T.DrawTo(pl, 7);

        _theme = Themes[T.Rng.Next(Themes.Length)];
        _twist = Twists[T.Rng.Next(Twists.Length)];
        _phase = Phase.Matchup;
        _phaseStart = now;
        _phaseEnds = now.AddSeconds(3.2);
        T.EmitMusic("keysfx:request_appear");
    }

    void StartBuildA(DateTime now)
    {
        foreach (var pad in T.Pads) pad.Clear();
        _phase = Phase.BuildA;
        _phaseStart = now;
        _phaseEnds = now.AddSeconds(_setSeconds);
        Notice($"{CurrentPair().A.Name} is on the decks!");
        T.EmitMusic("keysfx:request_appear");
    }

    void LockMixA(DateTime now)
    {
        CapturePadsInto(_mixA);
        foreach (var pad in T.Pads) pad.Clear();
        _phase = Phase.SwitchDeck;
        _phaseStart = now;
        _phaseEnds = now.AddSeconds(2.2);
        Notice($"{CurrentPair().A.Name} locked their mix!");
        T.EmitMusic("keysfx:request_met");
    }

    void StartBuildB(DateTime now)
    {
        foreach (var pad in T.Pads) pad.Clear();
        _phase = Phase.BuildB;
        _phaseStart = now;
        _phaseEnds = now.AddSeconds(_setSeconds);
        Notice($"{CurrentPair().B.Name} is on the decks!");
        T.EmitMusic("keysfx:request_appear");
    }

    void LockMixB(DateTime now)
    {
        CapturePadsInto(_mixB);
        _phase = Phase.Vote;
        _phaseStart = now;
        _phaseEnds = now.AddSeconds(28.0);
        _votes.Clear();
        _listening = "a";
        _autoFlipped = false;
        LoadMixOntoPads(_mixA);
        Notice("Listen A/B and cast your votes!");
        T.EmitMusic("keysfx:request_perfect");
    }

    void CapturePadsInto(Card?[] dest)
    {
        for (int i = 0; i < 5; i++)
            dest[i] = T.TopValid(i)?.Card ?? T.TopOf(i)?.Card;
    }

    void LoadMixOntoPads(Card?[] src)
    {
        for (int i = 0; i < 5; i++)
        {
            T.Pads[i].Clear();
            if (src[i] is Card c)
                T.Pads[i].Add(new PadCard { Card = c, Source = CardSource.Player, Valid = true });
        }
    }

    bool CheckTwist(Card?[] mix)
    {
        var cards = mix.Where(c => c != null).Select(c => c!).ToList();
        if (cards.Count == 0) return false;
        return _twist.Kind switch
        {
            "Vocal" => cards.Any(c => c.Instruments.Any(x => x.Equals("vocal", StringComparison.OrdinalIgnoreCase))),
            "Drums" => cards.Any(c => c.Instruments.Any(x => x.Equals("drums", StringComparison.OrdinalIgnoreCase))),
            "Synth" => cards.Any(c => c.Instruments.Any(x => x.Equals("synth", StringComparison.OrdinalIgnoreCase))),
            "Guitar" => cards.Any(c => c.Instruments.Any(x => x.Equals("guitar", StringComparison.OrdinalIgnoreCase))),
            "Level3" => cards.Any(c => c.Power >= 3),
            "Wild" => cards.Any(c => c.Type == CardType.Wild),
            "Full4" => cards.Count >= 4,
            "Bass" => cards.Any(c => c.Type == CardType.Bass || c.Type == CardType.Wild),
            "Lead" => cards.Any(c => c.Type == CardType.Lead || c.Type == CardType.Wild),
            _ => false,
        };
    }

    void FinishVoting(DateTime now)
    {
        var (a, b) = CurrentPair();
        _lastVotesA = _votes.Values.Count(v => v == "a");
        _lastVotesB = _votes.Values.Count(v => v == "b");
        _lastBonusA = CheckTwist(_mixA);
        _lastBonusB = CheckTwist(_mixB);

        int mixCardsA = _mixA.Count(c => c != null);
        int mixCardsB = _mixB.Count(c => c != null);
        int hypePtsA = Math.Min(150, _hypeA * 25);
        int hypePtsB = Math.Min(150, _hypeB * 25);

        _lastScoreA = _lastVotesA * 150 + (_lastBonusA ? _twist.Bonus : 0) + hypePtsA + (mixCardsA > 0 ? 50 : 0);
        _lastScoreB = _lastVotesB * 150 + (_lastBonusB ? _twist.Bonus : 0) + hypePtsB + (mixCardsB > 0 ? 50 : 0);

        a.Score += _lastScoreA;
        b.Score += _lastScoreB;
        a.Battles++;
        b.Battles++;
        a.HypeTotal += _hypeA;
        b.HypeTotal += _hypeB;

        if (_lastScoreA > _lastScoreB)
        {
            a.Wins++;
            _lastWinnerSide = "a";
            LoadMixOntoPads(_mixA);
        }
        else if (_lastScoreB > _lastScoreA)
        {
            b.Wins++;
            _lastWinnerSide = "b";
            LoadMixOntoPads(_mixB);
        }
        else
        {
            _lastWinnerSide = "tie";
        }

        _phase = Phase.Reveal;
        _phaseStart = now;
        _phaseEnds = now.AddSeconds(4.5);
        T.EmitMusic("party_victory");
    }

    void FinishTournament()
    {
        _phase = Phase.Over;
        var ranked = _djs.OrderByDescending(d => d.Score).ThenByDescending(d => d.Wins).ToList();
        var top = ranked.FirstOrDefault();
        _championName = top?.Name ?? "DJ";
        T.EmitMusic("party_victory");

        if (top != null && top.Score > 0)
        {
            int prevBest = _leaderboard.Count > 0 ? _leaderboard[0].Score : 0;
            _newHigh = top.Score > prevBest;
            _leaderboard.Add(new HighScore(top.Name, top.Score, top.Wins, _djs.Count, DateTime.UtcNow));
            _leaderboard = _leaderboard.OrderByDescending(x => x.Score).Take(12).ToList();
            SaveLeaderboard();
        }
    }

    void Notice(string text) { _noticeId = NextId(); _noticeText = text; }

    public override bool Tick(DateTime now)
    {
        switch (_phase)
        {
            case Phase.Matchup:
                if (now >= _phaseEnds) { StartBuildA(now); return true; }
                return true;
            case Phase.BuildA:
                if (now >= _phaseEnds) { LockMixA(now); return true; }
                return true;
            case Phase.SwitchDeck:
                if (now >= _phaseEnds) { StartBuildB(now); return true; }
                return true;
            case Phase.BuildB:
                if (now >= _phaseEnds) { LockMixB(now); return true; }
                return true;
            case Phase.Vote:
                // Automatically flip preview from Mix A -> Mix B after 7.5 seconds so everyone hears both mixes!
                if (!_autoFlipped && (now - _phaseStart).TotalSeconds >= 7.5)
                {
                    _autoFlipped = true;
                    _listening = "b";
                    LoadMixOntoPads(_mixB);
                    Notice($"Now playing {CurrentPair().B.Name}'s Mix B!");
                    return true;
                }
                if (now >= _phaseEnds) { FinishVoting(now); return true; }
                return true;
            case Phase.Reveal:
                if (now >= _phaseEnds)
                {
                    _battleIdx++;
                    if (_battleIdx >= _schedule.Count) FinishTournament();
                    else StartBattle(now);
                    return true;
                }
                return true;
            default:
                return false;
        }
    }

    Contestant? ActiveBuilder() => _phase switch
    {
        Phase.BuildA => CurrentPair().A,
        Phase.BuildB => CurrentPair().B,
        _ => null,
    };

    bool IsPlayersBuildTurn(Player p)
    {
        var b = ActiveBuilder();
        if (b == null) return false;
        if (b.RemotePlayer == null) return true;
        return string.Equals(b.RemotePlayer, p.Name, StringComparison.OrdinalIgnoreCase);
    }

    bool CanPlayerVote(Player p)
    {
        if (_phase != Phase.Vote) return false;
        var (a, b) = CurrentPair();
        // If there are 3+ connected remote players, battling DJs can't vote for themselves; in 2P remote or couch mode everyone can vote!
        int connectedCount = T.PlayersByName.Values.Count(x => x.Status == PlayerStatus.Connected);
        if (connectedCount >= 3)
        {
            if (string.Equals(a.RemotePlayer, p.Name, StringComparison.OrdinalIgnoreCase)) return false;
            if (string.Equals(b.RemotePlayer, p.Name, StringComparison.OrdinalIgnoreCase)) return false;
        }
        return true;
    }

    public override ActionResult Play(Player p, Card card, int pad)
    {
        if (_phase is not (Phase.BuildA or Phase.BuildB)) return ActionResult.Fail("Wait for a build set.");
        if (!IsPlayersBuildTurn(p)) return ActionResult.Fail($"It's {ActiveBuilder()?.Name}'s set!");
        if (pad < 0 || pad >= Table.PadCount) return ActionResult.Fail("Invalid slot.");
        if (!Rules.IsTypeValidInSlot(card.Type, pad)) return ActionResult.Fail($"{card.Type} can't go on slot {pad + 1}.");

        p.Hand.Remove(card);
        T.Pads[pad].Add(new PadCard { Card = card, Source = CardSource.Player, PlayedBy = p.Name, Valid = true });
        T.DrawTo(p, 7);
        return ActionResult.Success;
    }

    public override ActionResult Clear(Player p, int pad)
    {
        if (_phase is not (Phase.BuildA or Phase.BuildB)) return ActionResult.Fail("Can't clear right now.");
        if (!IsPlayersBuildTurn(p)) return ActionResult.Fail($"It's {ActiveBuilder()?.Name}'s set!");
        if (pad < 0 || pad >= Table.PadCount || T.Pads[pad].Count == 0) return ActionResult.Fail("Slot is empty.");
        T.Pads[pad].RemoveAt(T.Pads[pad].Count - 1);
        return ActionResult.Success;
    }

    public override ActionResult Draw(Player p, int count)
    {
        if (_phase is not (Phase.BuildA or Phase.BuildB)) return ActionResult.Fail("Wait for your set.");
        if (!IsPlayersBuildTurn(p)) return ActionResult.Fail($"It's {ActiveBuilder()?.Name}'s set!");
        if (p.Hand.Count >= 7)
        {
            for (int i = 0; i < 2 && p.Hand.Count > 0; i++)
            {
                T.DiscardPile.Add(p.Hand[0]);
                p.Hand.RemoveAt(0);
            }
        }
        T.DrawTo(p, 7);
        Notice($"{p.Name} refreshed cards!");
        return ActionResult.Success;
    }

    public override ActionResult Button(Player? p)
    {
        T.EmitMusic("freestyle_button");
        if (_phase == Phase.BuildA && (p == null || IsPlayersBuildTurn(p)))
        {
            LockMixA(DateTime.UtcNow);
            return ActionResult.Success;
        }
        if (_phase == Phase.BuildB && (p == null || IsPlayersBuildTurn(p)))
        {
            LockMixB(DateTime.UtcNow);
            return ActionResult.Success;
        }
        if (_phase == Phase.Vote)
        {
            _listening = _listening == "a" ? "b" : "a";
            _autoFlipped = true;
            LoadMixOntoPads(_listening == "a" ? _mixA : _mixB);
            return ActionResult.Success;
        }
        return ActionResult.Success;
    }

    public override void BoardPlaced(Card card, int pad)
    {
        if (_phase is not (Phase.BuildA or Phase.BuildB)) return;
        bool legal = Rules.IsTypeValidInSlot(card.Type, pad);
        T.Pads[pad].Add(new PadCard { Card = card, Source = CardSource.Board, Valid = legal });
        if (!legal) Notice($"Slot {pad + 1} doesn't take {card.Type}!");
    }

    public override ActionResult Action(Player p, string action, string? arg)
    {
        switch (action.ToLowerInvariant())
        {
            case "lock":
                if (_phase == Phase.BuildA && IsPlayersBuildTurn(p)) { LockMixA(DateTime.UtcNow); return ActionResult.Success; }
                if (_phase == Phase.BuildB && IsPlayersBuildTurn(p)) { LockMixB(DateTime.UtcNow); return ActionResult.Success; }
                return ActionResult.Fail("Not your set to lock.");
            case "vote":
                if (_phase != Phase.Vote) return ActionResult.Fail("Voting isn't open.");
                if (!CanPlayerVote(p)) return ActionResult.Fail("DJs in this battle can't vote!");
                var side = (arg ?? "").ToLowerInvariant();
                if (side is not ("a" or "b")) return ActionResult.Fail("Vote A or B.");
                _votes[p.Name] = side;
                Notice($"{p.Name} voted!");
                CheckEarlyVoteComplete();
                return ActionResult.Success;
            case "hype":
                AddHype(p.Name, arg ?? "fire");
                return ActionResult.Success;
            case "listen":
                if (_phase != Phase.Vote) return ActionResult.Fail("Not in vote phase.");
                var ls = (arg ?? "").ToLowerInvariant();
                if (ls is "a" or "b")
                {
                    _listening = ls;
                    _autoFlipped = true;
                    LoadMixOntoPads(ls == "a" ? _mixA : _mixB);
                }
                return ActionResult.Success;
            default:
                return HandleControl(action, arg);
        }
    }

    public override ActionResult HostAction(string action, IDictionary<string, string> args)
    {
        args.TryGetValue("value", out var v);
        switch (action.ToLowerInvariant())
        {
            case "lock":
                if (_phase == Phase.BuildA) { LockMixA(DateTime.UtcNow); return ActionResult.Success; }
                if (_phase == Phase.BuildB) { LockMixB(DateTime.UtcNow); return ActionResult.Success; }
                return ActionResult.Fail("Not building.");
            case "listen":
                if (_phase == Phase.Vote && v is "a" or "b")
                {
                    _listening = v;
                    _autoFlipped = true;
                    LoadMixOntoPads(v == "a" ? _mixA : _mixB);
                    return ActionResult.Success;
                }
                return ActionResult.Fail("Not voting.");
            case "vote":
                if (_phase == Phase.Vote && v is "a" or "b")
                {
                    _votes[$"table_{NextId()}"] = v;
                    T.EmitMusic("keysfx:request_met");
                    return ActionResult.Success;
                }
                return ActionResult.Fail("Not voting.");
            case "finishvote":
                if (_phase == Phase.Vote) { FinishVoting(DateTime.UtcNow); return ActionResult.Success; }
                return ActionResult.Fail("Not voting.");
            case "hype":
                AddHype("CROWD", v ?? "fire");
                return ActionResult.Success;
            default:
                return HandleControl(action, v);
        }
    }

    void AddHype(string from, string kind)
    {
        if (_phase is not (Phase.BuildA or Phase.BuildB or Phase.Vote)) return;
        string emoji = kind.ToLowerInvariant() switch
        {
            "drop" => "⚡",
            "crown" => "👑",
            "vibe" => "🕺",
            _ => "🔥",
        };
        string targetSide = _phase == Phase.BuildA ? "a"
            : _phase == Phase.BuildB ? "b"
            : _listening;
        if (targetSide == "a") _hypeA++; else _hypeB++;
        _hypes.Add(new HypeBurst(NextId(), from, kind, emoji, targetSide));
        if (_hypes.Count > 10) _hypes.RemoveAt(0);
    }

    void CheckEarlyVoteComplete()
    {
        var eligible = T.PlayersByName.Values
            .Where(p => p.Status == PlayerStatus.Connected && CanPlayerVote(p))
            .Select(p => p.Name)
            .ToList();
        if (eligible.Count > 0 && eligible.All(n => _votes.ContainsKey(n)))
        {
            var soon = DateTime.UtcNow.AddSeconds(2.0);
            if (_phaseEnds > soon) _phaseEnds = soon;
        }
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
            case "players":
                if (int.TryParse(value, out var pc) && pc is >= 2 and <= 8)
                {
                    _localCount = pc;
                    if (_phase == Phase.Lobby) RebuildLobbyDjs();
                }
                return ActionResult.Success;
            case "settime":
                if (int.TryParse(value, out var st) && st is 15 or 25 or 35)
                    _setSeconds = st;
                return ActionResult.Success;
            case "rounds":
                if (int.TryParse(value, out var rd) && rd is 1 or 2)
                    _totalRounds = rd;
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

    static object?[] MixPreview(Card?[] mix) => mix.Select(c => c == null ? null : new
    {
        cid = c.Cid,
        name = c.Name,
        artist = c.Artist,
        type = c.Type.ToString(),
        power = c.Power,
        image = c.ImageName,
    }).ToArray();

    public override object View(Player? viewer)
    {
        var now = DateTime.UtcNow;
        double timeLeft = _phase is Phase.Matchup or Phase.BuildA or Phase.SwitchDeck or Phase.BuildB or Phase.Vote or Phase.Reveal
            ? Math.Max(0, (_phaseEnds - now).TotalSeconds) : 0;
        double dur = Math.Max(0.1, (_phaseEnds - _phaseStart).TotalSeconds);
        double frac = Math.Clamp(timeLeft / dur, 0, 1);

        var hasPair = _djs.Count >= 2 && _phase != Phase.Lobby;
        var pair = hasPair ? CurrentPair() : (A: _djs.FirstOrDefault(), B: _djs.Skip(1).FirstOrDefault());
        bool viewerBuilding = viewer != null && IsPlayersBuildTurn(viewer);
        bool viewerCanVote = viewer != null && CanPlayerVote(viewer);
        string? viewerVote = viewer != null && _votes.TryGetValue(viewer.Name, out var vv) ? vv : null;
        var builder = ActiveBuilder();

        return new
        {
            id = Id,
            title = Title,
            phase = _phase.ToString().ToLowerInvariant(),
            localPlayers = _localCount,
            setTime = _setSeconds,
            rounds = _totalRounds,
            battleNum = Math.Min(_battleIdx + 1, Math.Max(1, _schedule.Count)),
            battleTotal = Math.Max(1, _schedule.Count),
            timeLeft = Math.Round(timeLeft, 1),
            timeFrac = Math.Round(frac, 3),
            theme = _theme,
            twist = _twist,
            djA = pair.A == null ? null : new { name = pair.A.Name, color = DjColors[pair.A.ColorIndex % DjColors.Length], score = pair.A.Score, wins = pair.A.Wins, remote = pair.A.RemotePlayer != null },
            djB = pair.B == null ? null : new { name = pair.B.Name, color = DjColors[pair.B.ColorIndex % DjColors.Length], score = pair.B.Score, wins = pair.B.Wins, remote = pair.B.RemotePlayer != null },
            activeDj = builder?.Name,
            mixA = MixPreview(_mixA),
            mixB = MixPreview(_mixB),
            listening = _listening,
            votesA = _votes.Values.Count(v => v == "a"),
            votesB = _votes.Values.Count(v => v == "b"),
            hypeA = _hypeA,
            hypeB = _hypeB,
            hypes = _hypes.ToArray(),
            reveal = _phase == Phase.Reveal ? new
            {
                scoreA = _lastScoreA,
                scoreB = _lastScoreB,
                votesA = _lastVotesA,
                votesB = _lastVotesB,
                bonusA = _lastBonusA,
                bonusB = _lastBonusB,
                hypeA = _hypeA,
                hypeB = _hypeB,
                winner = _lastWinnerSide,
            } : null,
            champion = _championName,
            newHigh = _newHigh,
            yourTurn = viewerBuilding,
            canVote = viewerCanVote,
            yourVote = viewerVote,
            canPlay = viewer == null || ((_phase is Phase.BuildA or Phase.BuildB) && viewerBuilding),
            allowDraw = (_phase is Phase.BuildA or Phase.BuildB) && (viewer == null || viewerBuilding),
            allowClear = (_phase is Phase.BuildA or Phase.BuildB) && (viewer == null || viewerBuilding),
            buttonArmed = (_phase is Phase.BuildA or Phase.BuildB) && (viewer == null || viewerBuilding),
            waitText = _phase == Phase.Vote
                ? (viewerCanVote ? "Listen A/B & vote above!" : "Crowd is voting on your mixes…")
                : _phase is Phase.BuildA or Phase.BuildB
                    ? $"Watching {builder?.Name ?? "DJ"} cook… tap Hype!"
                    : _phase == Phase.Reveal ? "Battle results!" : "Get ready…",
            notice = _noticeId > 0 ? new { id = _noticeId, text = _noticeText } : null,
            djs = _djs.Select((d, idx) => new
            {
                index = idx,
                name = d.Name,
                remote = d.RemotePlayer != null,
                color = DjColors[d.ColorIndex % DjColors.Length],
                score = d.Score,
                wins = d.Wins,
                battles = d.Battles,
                hype = d.HypeTotal,
            }).ToArray(),
            leaderboard = _leaderboard.Take(8).Select(e => new { name = e.Name, score = e.Score, wins = e.Wins, players = e.Players }).ToArray(),
            slots = SlotViews(),
            legal = LegalMap(viewer, (c, i) => (_phase is Phase.BuildA or Phase.BuildB) && viewerBuilding && Rules.IsTypeValidInSlot(c.Type, i)),
        };
    }
}
