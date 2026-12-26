using OpenMix.Cards;

namespace OpenMix.Game;

/// <summary>
/// Endless Auto-DJ Engine — shared by PC (OpenMix.Host) and Mobile (OpenMix.Android).
/// Runs natively in C# on a background loop so it keeps smoothly evolving 4-5 card mixes
/// even when Android's screen is off or the user switches to another app.
/// </summary>
public sealed class AutoDjEngine : IDisposable
{
    private readonly Table _table;
    private readonly Func<double> _getTempo;
    private readonly Func<(int? Key, bool? Minor)> _getKeyMode;
    private readonly object _lock = new();
    private readonly Random _rng = new();
    private readonly Queue<string> _recent = new();
    private readonly HashSet<string> _recentSet = new(StringComparer.OrdinalIgnoreCase);

    private CancellationTokenSource? _cts;
    private Task? _loopTask;

    private bool _enabled;
    private int _paceBars = 16; // 8 = Fast, 16 = Normal, 32 = Chill
    private string _genre = "all"; // all | hiphop | pop | electronic | rock | rnb
    private string _phase = "Idle";
    private int _movesCount;
    private int _stepIndex;
    private double _nextMoveAtUnixSec;
    private bool _inBreakdown;
    private Card? _breakdownHeldBeat;
    private Card? _breakdownHeldBass;

    public event Action? StateChanged;

    public AutoDjEngine(Table table, Func<double> getTempo, Func<(int? Key, bool? Minor)>? getKeyMode = null)
    {
        _table = table;
        _getTempo = getTempo;
        _getKeyMode = getKeyMode ?? (() => (null, null));
    }

    public bool Enabled { get { lock (_lock) return _enabled; } }
    public int PaceBars { get { lock (_lock) return _paceBars; } }
    public string Genre { get { lock (_lock) return _genre; } }

    public object GetStatus()
    {
        lock (_lock)
        {
            double rem = _enabled ? Math.Max(0, _nextMoveAtUnixSec - NowSec()) : 0;
            return new
            {
                enabled = _enabled,
                paceBars = _paceBars,
                genre = _genre,
                phase = _phase,
                movesCount = _movesCount,
                nextMoveInSec = Math.Round(rem, 1),
            };
        }
    }

    public void Configure(int? paceBars = null, string? genre = null)
    {
        lock (_lock)
        {
            if (paceBars is int pb && (pb == 8 || pb == 16 || pb == 32))
                _paceBars = pb;
            if (!string.IsNullOrWhiteSpace(genre))
            {
                var g = genre.Trim().ToLowerInvariant();
                if (g is "all" or "hiphop" or "pop" or "electronic" or "rock" or "rnb")
                    _genre = g;
            }
            if (_enabled)
                ScheduleNextUnlocked(_paceBars);
        }
        RaiseChanged();
    }

    public void Start(int? paceBars = null, string? genre = null)
    {
        bool needBuild = false;
        lock (_lock)
        {
            if (paceBars is int pb && (pb == 8 || pb == 16 || pb == 32)) _paceBars = pb;
            if (!string.IsNullOrWhiteSpace(genre))
            {
                var g = genre.Trim().ToLowerInvariant();
                if (g is "all" or "hiphop" or "pop" or "electronic" or "rock" or "rnb") _genre = g;
            }
            if (_enabled)
            {
                ScheduleNextUnlocked(_paceBars);
                RaiseChanged();
                return;
            }
            _enabled = true;
            _inBreakdown = false;
            _breakdownHeldBeat = null;
            _breakdownHeldBass = null;
            _stepIndex = 0;
            _phase = "Building Opening Mix";
            _cts?.Cancel();
            _cts?.Dispose();
            _cts = new CancellationTokenSource();
            var ct = _cts.Token;
            needBuild = true;
            _loopTask = Task.Run(() => RunLoopAsync(ct), ct);
        }

        if (needBuild)
        {
            EnsureFreestyleAndUnpaused();
            int curCount = Enumerable.Range(0, 5).Count(i => _table.Top(i) != null);
            if (curCount < 3)
                BuildFreshMix(keepOneAnchor: curCount > 0);
            lock (_lock)
            {
                _phase = "Mixing Live";
                ScheduleNextUnlocked(_paceBars);
            }
        }
        RaiseChanged();
    }

    public void Stop()
    {
        CancellationTokenSource? cts;
        lock (_lock)
        {
            if (!_enabled) return;
            _enabled = false;
            _inBreakdown = false;
            _breakdownHeldBeat = null;
            _breakdownHeldBass = null;
            _phase = "Stopped";
            cts = _cts;
            _cts = null;
        }
        try { cts?.Cancel(); cts?.Dispose(); } catch { }
        RaiseChanged();
    }

    /// <summary>Immediately transitions into a fresh Auto-DJ mix (mapped to ⏭ Next on Pixel media player & UI).</summary>
    public void NextMix()
    {
        EnsureFreestyleAndUnpaused();
        lock (_lock) { _inBreakdown = false; _breakdownHeldBeat = null; _breakdownHeldBass = null; }
        BuildFreshMix(keepOneAnchor: false);
        lock (_lock)
        {
            _movesCount++;
            _phase = "Fresh Mix Drop";
            if (_enabled) ScheduleNextUnlocked(_paceBars);
        }
        RaiseChanged();
    }

    /// <summary>Immediately swaps 1-2 layers for a fresh remix twist (mapped to ⏮ Swap on Pixel media player & UI).</summary>
    public void SwapOne()
    {
        EnsureFreestyleAndUnpaused();
        lock (_lock) { _inBreakdown = false; _breakdownHeldBeat = null; _breakdownHeldBass = null; }
        PerformLayerSwap(count: 1);
        lock (_lock)
        {
            _movesCount++;
            _phase = "Stem Swap";
            if (_enabled) ScheduleNextUnlocked(_paceBars);
        }
        RaiseChanged();
    }

    private void EnsureFreestyleAndUnpaused()
    {
        try
        {
            if (!string.Equals(_table.Mode.Id, "freestyle", StringComparison.OrdinalIgnoreCase))
                _table.SetMode("freestyle");
            if (_table.Paused)
                _table.Paused = false;
        }
        catch { }
    }

    private async Task RunLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await Task.Delay(500, ct);
                if (ct.IsCancellationRequested) break;
                if (_table.Paused)
                {
                    // Slide target forward while paused so resuming doesn't immediately skip
                    lock (_lock) _nextMoveAtUnixSec += 0.5;
                    continue;
                }

                bool due = false;
                bool inBreak = false;
                lock (_lock)
                {
                    if (!_enabled) break;
                    if (NowSec() >= _nextMoveAtUnixSec)
                    {
                        due = true;
                        inBreak = _inBreakdown;
                    }
                }
                if (!due) continue;

                EnsureFreestyleAndUnpaused();

                if (inBreak)
                {
                    FinishBreakdownDrop();
                }
                else
                {
                    int step;
                    lock (_lock) step = _stepIndex++;
                    int mod = step % 6;
                    if (mod == 2)
                    {
                        // Breakdown for 4 bars -> slam back in!
                        StartBreakdown();
                    }
                    else if (mod == 4)
                    {
                        // Wild Card pivot!
                        PerformWildPivot();
                    }
                    else if (mod == 5)
                    {
                        // Smooth full evolution keeping 1 anchor stem
                        BuildFreshMix(keepOneAnchor: true);
                        lock (_lock)
                        {
                            _movesCount++;
                            _phase = "Evolved Mix";
                            ScheduleNextUnlocked(_paceBars);
                        }
                    }
                    else
                    {
                        // Swap 1-2 fresh compatible layers
                        PerformLayerSwap(count: mod == 0 ? 1 : 2);
                        lock (_lock)
                        {
                            _movesCount++;
                            _phase = "Smooth Layer Swap";
                            ScheduleNextUnlocked(_paceBars);
                        }
                    }
                }
                RaiseChanged();
            }
            catch (OperationCanceledException) { break; }
            catch
            {
                try { await Task.Delay(1500, ct); } catch { break; }
            }
        }
    }

    private void StartBreakdown()
    {
        var beat = _table.Top(3);
        var bass = _table.Top(4);
        // Only do a breakdown if we have vocals/loops playing to float over it!
        bool hasTop = _table.Top(0) != null || _table.Top(1) != null || _table.Top(2) != null;
        if (!hasTop || (beat == null && bass == null))
        {
            PerformLayerSwap(1);
            lock (_lock) { _movesCount++; _phase = "Layer Swap"; ScheduleNextUnlocked(_paceBars); }
            return;
        }
        lock (_lock)
        {
            _breakdownHeldBeat = beat;
            _breakdownHeldBass = bass;
            _inBreakdown = true;
            _phase = "Breakdown Build (4 Bars)";
            ScheduleNextUnlocked(4);
        }
        if (beat != null) _table.BoardCard(3, beat, false);
        if (bass != null) _table.BoardCard(4, bass, false);
    }

    private void FinishBreakdownDrop()
    {
        lock (_lock)
        {
            _inBreakdown = false;
            _breakdownHeldBeat = null;
            _breakdownHeldBass = null;
        }
        double tempo = SafeTempo();
        var (key, minor) = _getKeyMode();
        var newBeat = PickCandidate(CardType.Beat, tempo, key, minor, 3);
        var newBass = PickCandidate(CardType.Bass, tempo, key, minor, 4);
        if (newBeat != null) PlayCard(3, newBeat);
        if (newBass != null) PlayCard(4, newBass);
        lock (_lock)
        {
            _movesCount++;
            _phase = "Beat Drop!";
            ScheduleNextUnlocked(_paceBars);
        }
    }

    private void PerformWildPivot()
    {
        var wild = PickCandidate(CardType.Wild, SafeTempo(), null, null, 2, strictTempo: false);
        if (wild == null)
        {
            PerformLayerSwap(2);
            lock (_lock) { _movesCount++; _phase = "Dual Stem Swap"; ScheduleNextUnlocked(_paceBars); }
            return;
        }
        // Clear old conflicting slots so the Wild pivot shines cleanly, then add 2 fresh complements
        int wildSlot = _rng.Next(2) == 0 ? 0 : 2;
        for (int s = 0; s < 5; s++)
        {
            if (s == wildSlot || s == 3) continue;
            var t = _table.Top(s);
            if (t != null) _table.BoardCard(s, t, false);
        }
        PlayCard(wildSlot, wild);
        double targetBpm = wild.Tempo > 50 ? wild.Tempo : SafeTempo();
        int? targetKey = (int)wild.Key;
        bool targetMinor = wild.Mode == MusicMode.Minor;
        var bass = PickCandidate(CardType.Bass, targetBpm, targetKey, targetMinor, 4);
        if (bass != null) PlayCard(4, bass);
        var beat = PickCandidate(CardType.Beat, targetBpm, targetKey, targetMinor, 3);
        if (beat != null) PlayCard(3, beat);
        if (wildSlot != 0)
        {
            var lead = PickCandidate(CardType.Lead, targetBpm, targetKey, targetMinor, 0);
            if (lead != null) PlayCard(0, lead);
        }
        else
        {
            var loop = PickCandidate(CardType.Loop, targetBpm, targetKey, targetMinor, 1);
            if (loop != null) PlayCard(1, loop);
        }
        lock (_lock)
        {
            _movesCount++;
            _phase = "Wild Card Pivot";
            ScheduleNextUnlocked(_paceBars);
        }
    }

    private void PerformLayerSwap(int count)
    {
        double tempo = SafeTempo();
        var (key, minor) = _getKeyMode();
        // Prefer swapping 0 (Lead), 1 (Loop), 3 (Beat), 4 (Bass)
        int[] order = { 0, 1, 3, 4, 2 };
        Shuffle(order);
        int swapped = 0;
        foreach (int slot in order)
        {
            if (swapped >= count) break;
            CardType desired = slot switch
            {
                0 => CardType.Lead,
                1 => CardType.Loop,
                2 => _rng.Next(3) == 0 ? CardType.Wild : CardType.Loop,
                3 => CardType.Beat,
                _ => CardType.Bass,
            };
            var pick = PickCandidate(desired, tempo, key, minor, slot);
            if (pick != null)
            {
                PlayCard(slot, pick);
                swapped++;
            }
        }
    }

    private void BuildFreshMix(bool keepOneAnchor)
    {
        int anchorSlot = -1;
        Card? anchorCard = null;
        if (keepOneAnchor)
        {
            var filled = Enumerable.Range(0, 5)
                .Select(i => (Slot: i, Card: _table.Top(i)))
                .Where(x => x.Card != null && x.Card.Type != CardType.Fx)
                .ToList();
            if (filled.Count > 0)
            {
                var chosen = filled[_rng.Next(filled.Count)];
                anchorSlot = chosen.Slot;
                anchorCard = chosen.Card;
            }
        }

        // Clear non-anchor slots cleanly
        for (int s = 0; s < 5; s++)
        {
            if (s == anchorSlot) continue;
            var cur = _table.Top(s);
            if (cur != null) _table.BoardCard(s, cur, false);
        }

        // Pick anchor Beat (or use existing anchor) to lock tempo & vibe
        double targetBpm;
        int? targetKey;
        bool? targetMinor;
        if (anchorCard != null)
        {
            targetBpm = anchorCard.Tempo > 50 ? anchorCard.Tempo : SafeTempo();
            targetKey = (int)anchorCard.Key;
            targetMinor = anchorCard.Mode == MusicMode.Minor;
        }
        else
        {
            var seedBeat = PickCandidate(CardType.Beat, 0, null, null, 3, strictTempo: false);
            if (seedBeat != null)
            {
                PlayCard(3, seedBeat);
                anchorSlot = 3;
                targetBpm = seedBeat.Tempo > 50 ? seedBeat.Tempo : 120;
                targetKey = (int)seedBeat.Key;
                targetMinor = seedBeat.Mode == MusicMode.Minor;
            }
            else
            {
                targetBpm = 120;
                targetKey = null;
                targetMinor = null;
            }
        }

        // Fill balanced 4-card DropMix stack: Beat(3) + Bass(4) + Loop(1) + Lead(0)
        var plan = new (int Slot, CardType Type)[]
        {
            (3, CardType.Beat),
            (4, CardType.Bass),
            (1, CardType.Loop),
            (0, CardType.Lead),
        };
        foreach (var (slot, type) in plan)
        {
            if (slot == anchorSlot) continue;
            var c = PickCandidate(type, targetBpm, targetKey, targetMinor, slot);
            if (c != null) PlayCard(slot, c);
        }
        // 30% chance to add a tasteful 5th texture Loop on slot 2
        if (anchorSlot != 2 && _rng.Next(100) < 30)
        {
            var extra = PickCandidate(CardType.Loop, targetBpm, targetKey, targetMinor, 2);
            if (extra != null) PlayCard(2, extra);
        }
    }

    private Card? PickCandidate(CardType type, double targetBpm, int? targetKey, bool? targetMinor, int slot, bool strictTempo = true)
    {
        var all = _table.AllCards;
        if (all == null || all.Count == 0) return null;

        // Avoid duplicating a song currently on another pad
        var playingSongs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var playingCids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        for (int s = 0; s < 5; s++)
        {
            var c = _table.Top(s);
            if (c != null)
            {
                playingCids.Add(c.Cid);
                playingSongs.Add($"{c.Artist}|{c.Name}");
            }
        }

        string genreFilter;
        lock (_lock) genreFilter = _genre;

        var scored = new List<(Card Card, double Score)>();
        foreach (var c in all)
        {
            if (c.Type != type) continue;
            if (c.Type == CardType.Fx) continue;
            if (playingCids.Contains(c.Cid)) continue;
            if (!Rules.IsTypeValidInSlot(c.Type, slot)) continue;

            double score = 10.0;
            // Genre match bonus
            if (genreFilter != "all")
            {
                if (MatchesGenre(c, genreFilter)) score += 30.0;
                else score -= 18.0;
            }
            // Freshness (avoid recently played cards & duplicate song titles on board)
            if (playingSongs.Contains($"{c.Artist}|{c.Name}")) score -= 24.0;
            lock (_lock) { if (_recentSet.Contains(c.Cid)) score -= 22.0; }

            // Tempo compatibility (including half-time & double-time!)
            if (strictTempo && targetBpm > 40 && c.Tempo > 40)
            {
                double d1 = Math.Abs(c.Tempo - targetBpm);
                double d2 = Math.Abs(c.Tempo * 2.0 - targetBpm);
                double d3 = Math.Abs(c.Tempo * 0.5 - targetBpm);
                double diff = Math.Min(d1, Math.Min(d2, d3));
                if (diff <= 10) score += 18.0;
                else if (diff <= 20) score += 10.0;
                else if (diff <= 32) score += 2.0;
                else score -= 14.0;
            }

            // Harmonic compatibility (same mode & close key)
            if (targetMinor.HasValue)
            {
                bool cMin = c.Mode == MusicMode.Minor;
                if (cMin == targetMinor.Value) score += 7.0;
            }
            if (targetKey.HasValue)
            {
                int kd = Math.Abs((int)c.Key - targetKey.Value) % 12;
                kd = Math.Min(kd, 12 - kd);
                if (kd == 0 || kd == 5 || kd == 7) score += 6.0;
            }

            // Small random jitter so mixes stay wonderfully varied
            score += _rng.NextDouble() * 14.0;
            scored.Add((c, score));
        }

        if (scored.Count == 0) return null;
        scored.Sort((a, b) => b.Score.CompareTo(a.Score));
        int topK = Math.Min(6, scored.Count);
        return scored[_rng.Next(topK)].Card;
    }

    private static bool MatchesGenre(Card c, string genre)
    {
        if (c.Genres == null || c.Genres.Length == 0) return false;
        foreach (var raw in c.Genres)
        {
            var g = raw.ToLowerInvariant();
            bool hit = genre switch
            {
                "hiphop" => g.Contains("hip") || g.Contains("rap") || g.Contains("trap"),
                "pop" => g.Contains("pop") || g.Contains("dance"),
                "electronic" => g.Contains("elec") || g.Contains("edm") || g.Contains("house") || g.Contains("dub") || g.Contains("techno") || g.Contains("synth"),
                "rock" => g.Contains("rock") || g.Contains("metal") || g.Contains("punk") || g.Contains("alt") || g.Contains("indie"),
                "rnb" => g.Contains("rnb") || g.Contains("r&b") || g.Contains("soul") || g.Contains("funk") || g.Contains("country") || g.Contains("latin"),
                _ => true,
            };
            if (hit) return true;
        }
        return false;
    }

    private void PlayCard(int slot, Card card)
    {
        _table.BoardCard(slot, card, true);
        lock (_lock)
        {
            if (_recentSet.Add(card.Cid))
            {
                _recent.Enqueue(card.Cid);
                while (_recent.Count > 45)
                {
                    var old = _recent.Dequeue();
                    _recentSet.Remove(old);
                }
            }
        }
    }

    private double SafeTempo()
    {
        try
        {
            double t = _getTempo();
            return t is >= 55 and <= 210 ? t : 120.0;
        }
        catch { return 120.0; }
    }

    private void ScheduleNextUnlocked(int bars)
    {
        double bpm = SafeTempo();
        double barSec = (4.0 * 60.0) / Math.Max(60.0, bpm);
        _nextMoveAtUnixSec = NowSec() + Math.Max(4.0, bars * barSec);
    }

    private void Shuffle<T>(T[] arr)
    {
        for (int i = arr.Length - 1; i > 0; i--)
        {
            int j = _rng.Next(i + 1);
            (arr[i], arr[j]) = (arr[j], arr[i]);
        }
    }

    private static double NowSec() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() / 1000.0;

    private void RaiseChanged()
    {
        try { StateChanged?.Invoke(); } catch { }
    }

    public void Dispose() => Stop();
}
