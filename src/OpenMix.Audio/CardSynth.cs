namespace OpenMix.Audio;

/// <summary>
/// Renders one card's looping phrase to interleaved stereo float, matched to the mix:
///  - the MIDI is re-sequenced at <c>targetBpm</c> (so every card's 32-bar loop lines up exactly),
///  - pitched material is transposed by <c>transpose</c> semitones (card key -> mix key),
///  - phrase samples flagged sync_tempo+maintain_time are time-stretched WITHOUT pitch change
///    from their recorded orig_tempo to the mix tempo (and transposed by resample+stretch),
///  - drum one-shots (unpitched, not maintain_time) are only re-timed.
/// Tails past the loop end wrap to the front so the loop is seamless.
/// </summary>
public static class CardSynth
{
    /// <summary>Whether unpitched tempo-synced phrases (rap/spoken vocals, drum loops) follow the mix key. Fusion
    /// transposes by shifting the note, which an unpitched zone ignores, so they stay at their recorded pitch: phone
    /// A/B on Heartbeat, pitch-profile match A minor 0.66 -> 0.72, D minor 0.75 -> 0.80 (2026-11-05). 90 zones.</summary>
    public static bool TransposeUnpitchedPhrases { get; set; } = false;

    static float HermF(float xm1, float x0, float x1, float x2, float t)
    {
        float c1 = 0.5f * (x1 - xm1);
        float c2 = xm1 - 2.5f * x0 + 2f * x1 - 0.5f * x2;
        float c3 = 0.5f * (x2 - xm1) + 1.5f * (x0 - x1);
        return ((c3 * t + c2) * t + c1) * t + x0;
    }

    public static double TransitionBeatToSeconds(double beat, double fromBpm, double toBpm, double endBeat)
    {
        if (beat <= 0) return 0;
        fromBpm = Math.Max(1.0, fromBpm);
        toBpm = Math.Max(1.0, toBpm);
        const double rampStart = 3.0;
        double rampEnd = Math.Max(3.25, endBeat - 4.0);
        if (beat <= rampStart || Math.Abs(toBpm - fromBpm) < 1e-4)
            return beat * 60.0 / fromBpm;
        double t0 = rampStart * 60.0 / fromBpm;
        double bRamp = Math.Min(beat, rampEnd);
        double slope = (toBpm - fromBpm) / (rampEnd - rampStart);
        double bpmAt = fromBpm + slope * (bRamp - rampStart);
        double tRamp = (60.0 / slope) * Math.Log(bpmAt / fromBpm);
        if (beat <= rampEnd) return t0 + tRamp;
        return t0 + tRamp + (beat - rampEnd) * 60.0 / toBpm;
    }

    public static float[] Render(MidiSong song, SampleCache cache, int targetRate, out int loopFrames)
        => Render(song, cache, targetRate, out loopFrames, song.Bpm, 0);

    public static float[] Render(MidiSong song, SampleCache cache, int targetRate, out int loopFrames,
                                 double targetBpm, int transpose, bool wrap = true, bool allowFormant = false,
                                 Func<double, double>? beatToSeconds = null, double? overrideEndBeat = null)
    {
        double secPerTick = 60.0 / targetBpm / song.Division;
        double TickToSec(long tick) => beatToSeconds != null
            ? beatToSeconds(tick / (double)song.Division)
            : tick * secPerTick;
        double endSec = beatToSeconds != null
            ? beatToSeconds(overrideEndBeat ?? Math.Max(song.LoopTicks / (double)song.Division, 8.0))
            : song.LoopTicks * secPerTick;
        loopFrames = Math.Max(1, (int)Math.Round(endSec * targetRate));
        int bufFrames = wrap ? loopFrames : loopFrames + targetRate * 6;      // one-shots keep their tails
        var outL = new float[bufFrames];
        var outR = new float[bufFrames];

        var rng = new Random(song.Variant.GetHashCode() ^ song.Notes.Count);      // deterministic per arrangement
        int cycle = 0;
        var patchP = song.Patch;
        double framesPerTick = secPerTick * targetRate;

        // ---- controllers: CC64 sustain holds note-offs; CC7 channel volume; pitch bend ----
        var bends = song.Bends.OrderBy(b => b.Tick).ToArray();
        var vols = song.Controls.Where(c => c.Cc == 7).OrderBy(c => c.Tick).Select(c => (c.Tick, c.Value)).ToArray();
        var pedal = song.Controls.Where(c => c.Cc == 64).OrderBy(c => c.Tick).Select(c => (c.Tick, c.Value)).ToArray();
        static int At((long Tick, int Value)[] ev, long tick, int dflt)
        {   // last value at or before tick
            int lo = 0, hi = ev.Length - 1, r = -1;
            while (lo <= hi) { int m = (lo + hi) / 2; if (ev[m].Tick <= tick) { r = m; lo = m + 1; } else hi = m - 1; }
            return r < 0 ? dflt : ev[r].Value;
        }
        long Sustained(long off)
        {   // pedal down at the note-off: the note holds until the pedal comes up
            if (pedal.Length == 0 || At(pedal, off, 0) < 64) return off;
            foreach (var (t, v) in pedal) if (t > off && v < 64) return t;
            return song.LoopTicks;
        }
        double BendCents(long tick)
        {
            if (bends.Length == 0) return 0;
            int v = At(bends, tick, 0);
            return v >= 0 ? v / 8191.0 * Math.Abs(patchP.BendUpCents) : v / 8192.0 * Math.Abs(patchP.BendDownCents);   // range lo is a magnitude ("200 200", "-200 200", "-0 200")
        }
        static double Cc7Gain(int v) => v >= 127 ? 1 : v <= 0 ? 0 : Math.Pow(v / 127.0, 2);   // 40*log10 curve

        // ---- pass 1a: resolve note -> keyzone selections deterministically, then pre-decode/WSOLA in parallel ----
        var notes = song.Notes.OrderBy(n => n.Tick).ToList();
        var planned = new List<(NoteEvent Ev, KeyZone Zone, bool Phrase, double Semis, double Stretch, double? GlideFrom)>(notes.Count);
        var uniqueSamples = new Dictionary<string, (string Path, bool Phrase, double Stretch, double Semis, bool Formant)>(StringComparer.OrdinalIgnoreCase);

        double EffectiveBpmForNote(NoteEvent ev)
        {
            if (beatToSeconds == null) return targetBpm;
            double b0 = ev.Tick / (double)song.Division;
            double b1 = ev.OffTick / (double)song.Division;
            if (b1 - b0 > 0.25)
            {
                double dt = beatToSeconds(b1) - beatToSeconds(b0);
                if (dt > 0.02) return (b1 - b0) * 60.0 / dt;
            }
            double dtLocal = beatToSeconds(b0 + 0.5) - beatToSeconds(b0);
            return dtLocal > 1e-4 ? 30.0 / dtLocal : targetBpm;
        }

        NoteEvent? prevNote = null;
        foreach (var ev0 in notes)
        {
            var ev = ev0 with { OffTick = Sustained(ev0.OffTick) };
            // legato portamento: a note starting while the previous one is still held glides from its pitch
            double? glideFrom = patchP.PortamentoSecs != null && prevNote is NoteEvent pn && pn.OffTick > ev.Tick && pn.Tick < ev.Tick ? pn.Note : null;
            prevNote = ev;
            double noteBpm = EffectiveBpmForNote(ev);
            foreach (var zone in patchP.SelectZones(ev.Note, ev.Velocity, rng, ref cycle))
            {
                bool phrase = zone.SyncTempo && zone.MaintainTime;               // stretch, keep pitch
                bool followsKey = !zone.Unpitched || (phrase && TransposeUnpitchedPhrases);   // drum one-shots don't
                double semis = (zone.Unpitched ? 0 : ev.Note - zone.RootNote)
                             + (followsKey ? transpose : 0) + zone.FineTuneCents / 100.0;
                double stretch = phrase ? zone.OrigTempo / noteBpm : 1.0;
                planned.Add((ev, zone, phrase, semis, stretch, glideFrom));

                bool keepFormant = allowFormant && zone.MaintainFormant;
                string reqKey = phrase
                    ? $"P|{zone.SamplePath}|{stretch:0.0000}|{semis:0.00}|{keepFormant}"
                    : $"R|{zone.SamplePath}";
                uniqueSamples.TryAdd(reqKey, (zone.SamplePath, phrase, stretch, semis, keepFormant));
            }
        }

        if (uniqueSamples.Count > 1)
        {
            Parallel.ForEach(uniqueSamples.Values, req =>
            {
                try
                {
                    if (req.Phrase) _ = cache.Processed(req.Path, targetRate, req.Stretch, req.Semis, req.Formant);
                    else _ = cache.Load(req.Path);
                }
                catch { /* logged/skipped in pass 1b */ }
            });
        }

        // ---- pass 1b: build voices with their natural end ----
        var voices = new List<Voice>(planned.Count);
        var adsr = patchP.VolumeEnvelope;
        foreach (var (ev, zone, phrase, semis, stretch, glideFrom) in planned)
        {
            PcmSample smp;
            try
            {
                smp = phrase
                    ? cache.Processed(zone.SamplePath, targetRate, stretch: stretch, semitones: semis, keepFormants: allowFormant && zone.MaintainFormant)
                    : cache.Load(zone.SamplePath);
            }
            catch (Exception ex) { Console.WriteLine($"mix: sample err {Path.GetFileName(zone.SamplePath)}: {ex.Message}"); continue; }
            if (smp.Frames == 0) continue;
            double step;
            if (phrase) step = 1.0;                                            // already at target rate/tempo/pitch
            else if (zone.SyncTempo)                                          // tape-style follow: speed = tempo ratio
                step = smp.SampleRate / (double)targetRate * (targetBpm / zone.OrigTempo) * Math.Pow(2, semis / 12.0);
            else
                step = smp.SampleRate / (double)targetRate * Math.Pow(2, semis / 12.0);
            double gain = Math.Pow(10, (zone.VolumeDb + patchP.VolumeDb) / 20.0);
            if (zone.VelocityToVolume) gain *= ev.Velocity / 127.0;
            int startFrame = (int)Math.Round(TickToSec(ev.Tick) * targetRate);
            int offAt = adsr == null ? int.MaxValue : Math.Max(1, (int)Math.Round((TickToSec(ev.OffTick) - TickToSec(ev.Tick)) * targetRate));
            double rel = adsr == null ? 0 : Math.Max(1, adsr.ReleaseMs * targetRate / 1000.0);
            int natural = (int)Math.Min(loopFrames * 2L, (long)((smp.Frames - 1) / step));
            if (adsr != null) natural = (int)Math.Min(natural, (long)offAt + (long)rel);
            voices.Add(new Voice(ev, zone, smp, step, gain, startFrame, offAt, rel, phrase,
                                 glideFrom is double gf && !zone.Unpitched ? gf - ev.Note : 0) { End = startFrame + natural });
        }

        // ---- voice limit (Fusion voice_limit; the shared pool's soft limit, HmxAudioMgr fusionConfig.softVoiceLimit):
        // steal the lowest priority (highest number) voice, the oldest first; priority 0 is never stolen — then the
        // new voice doesn't sound ----
        int limit = OpenMix.Cards.GameTables.FusionSoftVoiceLimit is int pool ? Math.Min(patchP.VoiceLimit, pool) : patchP.VoiceLimit;
        var active = new List<Voice>();
        foreach (var v in voices)
        {
            active.RemoveAll(a => a.End <= v.Start);
            if (active.Count >= limit)
            {
                var victim = active.Where(a => a.Zone.Priority != 0).OrderByDescending(a => a.Zone.Priority).ThenBy(a => a.Start).FirstOrDefault();
                if (victim == null) { v.End = v.Start; continue; }
                victim.End = Math.Min(victim.End, v.Start); victim.Stolen = true;
                active.Remove(victim);
            }
            active.Add(v);
        }

        // ---- pass 2: render ----
        double beatsPerFrame = targetBpm / 60.0 / targetRate;
        int fadeFrames = Math.Max(1, targetRate * 3 / 1000);                    // 3 ms when a voice is stolen
        double perMs = targetRate / 1000.0;
        double atk = adsr == null ? 0 : adsr.AttackMs * perMs;
        double dec = adsr == null ? 0 : adsr.DecayMs * perMs;
        double sus = adsr?.Sustain ?? 1;
        double depth = adsr?.Depth ?? 1;
        bool hasVols = vols.Length > 0;
        bool hasPanLfo = patchP.Lfos.Any(lf => lf.Target == "pan");

        foreach (var v in voices)
        {
            if (v.End <= v.Start) continue;
            var (ev, zone, smp) = (v.Ev, v.Zone, v.Smp);
            float[] data = smp.Data;
            int ch = smp.Channels;
            int smpFrames = smp.Frames;
            if (smpFrames <= 0 || ch <= 0) continue;

            double levelAtOff = 1, srcPos = 0;
            bool modPitch = !v.Phrase && (bends.Length > 0 || v.Glide != 0);
            bool unitStep = !modPitch && Math.Abs(v.Step - 1.0) < 1e-9;
            double stepNow = v.Step, panNow = zone.PanRight, ccGain = 1;
            float baseLg = 0f, baseRg = 0f;
            PcmSample.ComputePanGains(ch, v.Gain, panNow, out baseLg, out baseRg);

            int voiceStart = v.Start;
            int voiceEnd = v.End;
            int offAt = v.OffAt;
            double rel = v.Rel;
            bool stolen = v.Stolen;

            if (unitStep)
            {
                int maxFrames = Math.Min(voiceEnd - voiceStart, smpFrames);
                for (int t = 0; t < maxFrames; t++)
                {
                    int outFrame = voiceStart + t;
                    if ((t & 63) == 0 && (hasVols || hasPanLfo))
                    {
                        if (hasVols) ccGain = Cc7Gain(At(vols, (long)(outFrame / framesPerTick), 127));
                        if (hasPanLfo)
                        {
                            panNow = zone.PanRight;
                            foreach (var lf in patchP.Lfos)
                                if (lf.Target == "pan")
                                {
                                    double cyc = lf.BeatSync ? outFrame * beatsPerFrame * lf.Frequency : outFrame / (double)targetRate * lf.Frequency;
                                    panNow += lf.Depth * Math.Sin(2 * Math.PI * (cyc + lf.InitialPhase));
                                }
                            panNow = Math.Clamp(panNow, -1, 1);
                        }
                        PcmSample.ComputePanGains(ch, v.Gain * ccGain, panNow, out baseLg, out baseRg);
                    }

                    float envF;
                    if (adsr == null) envF = 1f;
                    else
                    {
                        double held = t < atk ? t / atk : t < atk + dec ? 1 - (1 - sus) * (t - atk) / dec : sus;
                        double env;
                        if (t < offAt) { env = held; levelAtOff = held; }
                        else
                        {
                            double r = (t - offAt) / rel;
                            if (r >= 1) break;
                            env = levelAtOff * (1 - r);
                        }
                        envF = (float)(1 - depth * (1 - env));
                    }
                    if (stolen && voiceEnd - outFrame < fadeFrames)
                        envF *= (float)((voiceEnd - outFrame) / (double)fadeFrames);

                    int w = wrap ? outFrame % loopFrames : outFrame;
                    if (w >= bufFrames) break;
                    float lg = baseLg * envF, rg = baseRg * envF;
                    if (ch == 1)
                    {
                        float s = data[t];
                        outL[w] += s * lg;
                        outR[w] += s * rg;
                    }
                    else
                    {
                        int idx = t * ch;
                        outL[w] += data[idx] * lg;
                        outR[w] += data[idx + 1] * rg;
                    }
                }
                continue;
            }

            int lastSmp = smpFrames - 1;
            for (int outFrame = voiceStart; outFrame < voiceEnd; outFrame++)
            {
                if (srcPos >= lastSmp) break;
                int t = outFrame - voiceStart;
                if ((t & 63) == 0)
                {   // control rate: bend + glide, CC7, pan LFOs
                    if (modPitch || hasVols)
                    {
                        long tick = (long)(outFrame / framesPerTick);
                        if (modPitch)
                        {
                            double cents = BendCents(tick);
                            if (v.Glide != 0) cents += v.Glide * 100 * Math.Max(0, 1 - t / (patchP.PortamentoSecs!.Value * targetRate));
                            stepNow = v.Step * Math.Pow(2, cents / 1200);
                        }
                        if (hasVols) ccGain = Cc7Gain(At(vols, tick, 127));
                    }
                    if (hasPanLfo)
                    {
                        panNow = zone.PanRight;
                        foreach (var lf in patchP.Lfos)
                            if (lf.Target == "pan")
                            {
                                double cyc = lf.BeatSync ? outFrame * beatsPerFrame * lf.Frequency : outFrame / (double)targetRate * lf.Frequency;
                                panNow += lf.Depth * Math.Sin(2 * Math.PI * (cyc + lf.InitialPhase));
                            }
                        panNow = Math.Clamp(panNow, -1, 1);
                    }
                    if (hasVols || hasPanLfo)
                        PcmSample.ComputePanGains(ch, v.Gain * ccGain, panNow, out baseLg, out baseRg);
                }

                float envF;
                if (adsr == null) envF = 1f;
                else
                {
                    double held = t < atk ? t / atk : t < atk + dec ? 1 - (1 - sus) * (t - atk) / dec : sus;
                    double env;
                    if (t < offAt) { env = held; levelAtOff = held; }
                    else
                    {
                        double r = (t - offAt) / rel;
                        if (r >= 1) break;                                         // released: voice ends
                        env = levelAtOff * (1 - r);
                    }
                    envF = (float)(1 - depth * (1 - env));
                }
                if (stolen && voiceEnd - outFrame < fadeFrames)
                    envF *= (float)((voiceEnd - outFrame) / (double)fadeFrames);

                int si = (int)srcPos;
                float ft = (float)(srcPos - si);
                int w = wrap ? outFrame % loopFrames : outFrame;
                if (w >= bufFrames) break;
                float lg = baseLg * envF, rg = baseRg * envF;

                if (ft < 1e-6f)
                {   // integer position: no interpolation
                    if (ch == 1) { float s = data[si]; outL[w] += s * lg; outR[w] += s * rg; }
                    else { int idx = si * ch; outL[w] += data[idx] * lg; outR[w] += data[idx + 1] * rg; }
                }
                else
                {   // 4-point Hermite (linear interpolation dulls the top octave)
                    if (ch == 1)
                    {
                        float xm1 = si > 0 ? data[si - 1] : 0f;
                        float x0 = data[si];
                        float x1 = si + 1 < smpFrames ? data[si + 1] : 0f;
                        float x2 = si + 2 < smpFrames ? data[si + 2] : 0f;
                        float s = HermF(xm1, x0, x1, x2, ft);
                        outL[w] += s * lg;
                        outR[w] += s * rg;
                    }
                    else
                    {
                        int im1 = (si - 1) * ch, i0 = si * ch, i1 = (si + 1) * ch, i2 = (si + 2) * ch;
                        float am = si > 0 ? data[im1] : 0f, bm = si > 0 ? data[im1 + 1] : 0f;
                        float a0 = data[i0], b0 = data[i0 + 1];
                        float a1 = si + 1 < smpFrames ? data[i1] : 0f, b1 = si + 1 < smpFrames ? data[i1 + 1] : 0f;
                        float a2 = si + 2 < smpFrames ? data[i2] : 0f, b2 = si + 2 < smpFrames ? data[i2 + 1] : 0f;
                        outL[w] += HermF(am, a0, a1, a2, ft) * lg;
                        outR[w] += HermF(bm, b0, b1, b2, ft) * rg;
                    }
                }
                srcPos += stepNow;
            }
        }

        // ---- patch delay_effect (beat-synced time in beats): run twice round the loop so the tail wraps ----
        if (patchP.Delay is { } pd && pd.Wet > 0)
        {
            int dn = Math.Max(1, (int)Math.Round((pd.BeatSync ? pd.Time * 60.0 / targetBpm : pd.Time) * targetRate));
            var dl = new float[dn * 2]; int dp = 0;
            var dryL = (float[])outL.Clone(); var dryR = (float[])outR.Clone();
            for (int pass = 0; pass < (wrap ? 2 : 1); pass++)
                for (int f = 0; f < bufFrames; f++)
                {
                    float xl = dryL[f], xr = dryR[f], yl = dl[dp * 2], yr = dl[dp * 2 + 1];
                    dl[dp * 2] = (float)(xl + yl * pd.Feedback); dl[dp * 2 + 1] = (float)(xr + yr * pd.Feedback);
                    dp = (dp + 1) % dn;
                    if (pass == (wrap ? 1 : 0)) { outL[f] = (float)(xl * pd.Dry + yl * pd.Wet); outR[f] = (float)(xr * pd.Dry + yr * pd.Wet); }
                }
        }

        var outBuf = new float[bufFrames * 2];
        for (int f = 0; f < bufFrames; f++)
        {
            outBuf[f * 2] = outL[f];                 // no per-card saturation: the master limiter handles peaks
            outBuf[f * 2 + 1] = outR[f];
        }
        return outBuf;
    }

    sealed class Voice(NoteEvent ev, KeyZone zone, PcmSample smp, double step, double gain, int start, int offAt, double rel, bool phrase, double glide)
    {
        public NoteEvent Ev = ev; public KeyZone Zone = zone; public PcmSample Smp = smp;
        public double Step = step, Gain = gain, Rel = rel, Glide = glide;
        public int Start = start, OffAt = offAt, End;
        public bool Phrase = phrase, Stolen;
    }
}
