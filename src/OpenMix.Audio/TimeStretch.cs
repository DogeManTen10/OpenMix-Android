namespace OpenMix.Audio;

/// <summary>
/// Pitch-preserving time stretch (WSOLA: waveform-similarity overlap-add) and plain
/// resampling, for interleaved stereo float. Used to fit "maintain_time" phrase samples to the
/// mix tempo, and (stretch + resample together) to transpose them without changing length.
/// </summary>
public static class TimeStretch
{
    static float CorrelateStrided(float[] mono, int cand, int natural, int cmp, int step)
    {
        float sc0 = 0f, sc1 = 0f, sc2 = 0f, sc3 = 0f;
        int step2 = step * 2, step3 = step * 3, step4 = step * 4;
        int j = 0;
        int limit4 = cmp - step3;
        for (; j < limit4; j += step4)
        {
            sc0 += mono[cand + j] * mono[natural + j];
            sc1 += mono[cand + j + step] * mono[natural + j + step];
            sc2 += mono[cand + j + step2] * mono[natural + j + step2];
            sc3 += mono[cand + j + step3] * mono[natural + j + step3];
        }
        float sc = (sc0 + sc1) + (sc2 + sc3);
        for (; j < cmp; j += step)
            sc += mono[cand + j] * mono[natural + j];
        return sc;
    }

    /// <summary>Change duration by <paramref name="factor"/> (2 = twice as long) keeping pitch.</summary>
    public static float[] Wsola(float[] src, int channels, double factor, int sampleRate)
    {
        int frames = src.Length / channels;
        if (frames < 64 || Math.Abs(factor - 1) < 1e-3) return (float[])src.Clone();

        int win = Math.Max(256, (int)(sampleRate * 0.046));      // ~46 ms analysis window
        win -= win % 2;
        int hopOut = win / 2;                                     // 50% overlap
        double hopIn = hopOut / factor;
        int tol = Math.Max(32, win / 4);                          // search range for best alignment

        int outFrames = (int)Math.Ceiling(frames * factor) + win;
        var outBuf = new float[outFrames * channels];
        var norm = new float[outFrames];
        var hann = new float[win];
        double invWinM1 = 2.0 * Math.PI / (win - 1);
        for (int i = 0; i < win; i++) hann[i] = (float)(0.5 - 0.5 * Math.Cos(i * invWinM1));

        // mono copy for correlation
        var mono = new float[frames];
        if (channels == 2)
        {
            for (int f = 0; f < frames; f++) mono[f] = 0.5f * (src[f * 2] + src[f * 2 + 1]);
        }
        else if (channels == 1)
        {
            Array.Copy(src, mono, frames);
        }
        else
        {
            float invCh = 1f / channels;
            for (int f = 0; f < frames; f++)
            {
                float s = 0f;
                int b = f * channels;
                for (int c = 0; c < channels; c++) s += src[b + c];
                mono[f] = s * invCh;
            }
        }

        int coarseStep = frames > 24000 ? 16 : 8;
        int cmpStep = frames > 24000 ? 8 : 4;
        int prevIn = 0;            // where the last chosen segment started in the input
        int outPos = 0;
        for (int k = 0; ; k++)
        {
            int target = (int)Math.Round(k * hopIn);
            if (target + win >= frames) break;
            int best = target;
            if (k > 0)
            {
                // natural continuation of previous segment is prevIn + hopOut; pick the candidate
                // near `target` whose start best matches it (coarse-to-fine search)
                int natural = prevIn + hopOut;
                int lo = Math.Max(0, target - tol), hi = Math.Min(frames - win - 1, target + tol);
                int cmp = Math.Min(win / 2, frames - natural - 1);
                if (cmp > 16 && lo <= hi)
                {
                    float bestScore = float.NegativeInfinity;
                    int coarseBest = lo;
                    for (int cand = lo; cand <= hi; cand += coarseStep)
                    {
                        float sc = CorrelateStrided(mono, cand, natural, cmp, cmpStep);
                        if (sc > bestScore) { bestScore = sc; coarseBest = cand; }
                    }
                    int rLo = Math.Max(lo, coarseBest - coarseStep);
                    int rHi = Math.Min(hi, coarseBest + coarseStep);
                    best = coarseBest;
                    for (int cand = rLo; cand <= rHi; cand += 2)
                    {
                        float sc = CorrelateStrided(mono, cand, natural, cmp, cmpStep);
                        if (sc > bestScore) { bestScore = sc; best = cand; }
                    }
                }
            }
            int maxJ = Math.Min(win, outFrames - outPos);
            if (channels == 2)
            {
                int srcOff = best * 2;
                int dstOff = outPos * 2;
                for (int j = 0; j < maxJ; j++)
                {
                    float w = hann[j];
                    outBuf[dstOff + j * 2] += src[srcOff + j * 2] * w;
                    outBuf[dstOff + j * 2 + 1] += src[srcOff + j * 2 + 1] * w;
                    norm[outPos + j] += w;
                }
            }
            else
            {
                for (int j = 0; j < maxJ; j++)
                {
                    int o = outPos + j;
                    float w = hann[j];
                    int srcOff = (best + j) * channels;
                    int dstOff = o * channels;
                    for (int c = 0; c < channels; c++) outBuf[dstOff + c] += src[srcOff + c] * w;
                    norm[o] += w;
                }
            }
            prevIn = best;
            outPos += hopOut;
        }
        int want = (int)Math.Round(frames * factor);
        var result = new float[want * channels];
        int copyFrames = Math.Min(want, outFrames);
        if (channels == 2)
        {
            for (int f = 0; f < copyFrames; f++)
            {
                float n = norm[f] > 1e-3f ? 1f / norm[f] : 1f;
                result[f * 2] = outBuf[f * 2] * n;
                result[f * 2 + 1] = outBuf[f * 2 + 1] * n;
            }
        }
        else
        {
            for (int f = 0; f < copyFrames; f++)
            {
                float n = norm[f] > 1e-3f ? 1f / norm[f] : 1f;
                int o = f * channels;
                for (int c = 0; c < channels; c++) result[o + c] = outBuf[o + c] * n;
            }
        }
        return result;
    }

    /// <summary>Linear-interpolation resample by <paramref name="step"/> source frames per output frame.</summary>
    public static float[] Resample(float[] src, int channels, double step)
    {
        int frames = src.Length / channels;
        if (Math.Abs(step - 1) < 1e-6) return (float[])src.Clone();
        int outFrames = Math.Max(1, (int)(frames / step));
        var dst = new float[outFrames * channels];
        int lastFrame = frames - 1;
        if (channels == 2)
        {
            for (int i = 0; i < outFrames; i++)
            {
                double sp = i * step;
                int s0 = (int)sp;
                float fr = (float)(sp - s0);
                if (s0 >= lastFrame) { s0 = lastFrame; fr = 0f; }
                int s1 = s0 < lastFrame ? s0 + 1 : lastFrame;
                int i0 = s0 * 2, i1 = s1 * 2, o = i * 2;
                float a0 = src[i0], b0 = src[i0 + 1];
                dst[o] = a0 + (src[i1] - a0) * fr;
                dst[o + 1] = b0 + (src[i1 + 1] - b0) * fr;
            }
            return dst;
        }
        for (int i = 0; i < outFrames; i++)
        {
            double sp = i * step;
            int s0 = (int)sp;
            float fr = (float)(sp - s0);
            if (s0 >= lastFrame) { s0 = lastFrame; fr = 0f; }
            int s1 = s0 < lastFrame ? s0 + 1 : lastFrame;
            int o = i * channels, i0 = s0 * channels, i1 = s1 * channels;
            for (int c = 0; c < channels; c++)
                dst[o + c] = src[i0 + c] + (src[i1 + c] - src[i0 + c]) * fr;
        }
        return dst;
    }
}
