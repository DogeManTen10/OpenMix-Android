// OpenMix Web — Pitch-Preserving WSOLA Time-Stretch Web Worker
// Ported from OpenMix.Audio.TimeStretch (WSOLA overlap-add with coarse-to-fine correlation)
// Runs off the main thread so tempo (70-150 BPM) & key transposition stay silky 60fps.

function correlateStrided(mono, cand, natural, cmp, step) {
  let sc0 = 0, sc1 = 0, sc2 = 0, sc3 = 0;
  const step2 = step * 2, step3 = step * 3, step4 = step * 4;
  let j = 0;
  const limit4 = cmp - step3;
  for (; j < limit4; j += step4) {
    sc0 += mono[cand + j] * mono[natural + j];
    sc1 += mono[cand + j + step] * mono[natural + j + step];
    sc2 += mono[cand + j + step2] * mono[natural + j + step2];
    sc3 += mono[cand + j + step3] * mono[natural + j + step3];
  }
  let sc = (sc0 + sc1) + (sc2 + sc3);
  for (; j < cmp; j += step) {
    sc += mono[cand + j] * mono[natural + j];
  }
  return sc;
}

function wsolaStereo(srcL, srcR, factor, sampleRate, wrapSeamless) {
  const frames = srcL.length;
  if (frames < 64 || Math.abs(factor - 1) < 1e-3) {
    return {
      outL: new Float32Array(srcL),
      outR: new Float32Array(srcR),
    };
  }

  // Analysis window ~46ms (even sample count), 50% Hann overlap
  let win = Math.max(256, Math.floor(sampleRate * 0.046));
  win -= win % 2;
  const hopOut = win >> 1;
  const hopIn = hopOut / factor;
  const tol = Math.max(32, win >> 2);

  const want = Math.max(64, Math.round(frames * factor));
  const outFrames = want + win;
  const outL = new Float32Array(outFrames);
  const outR = new Float32Array(outFrames);
  const norm = new Float32Array(outFrames);

  const hann = new Float32Array(win);
  const invWinM1 = (2 * Math.PI) / (win - 1);
  for (let i = 0; i < win; i++) {
    hann[i] = 0.5 - 0.5 * Math.cos(i * invWinM1);
  }

  // Mono guide track for waveform-similarity correlation
  const mono = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    mono[f] = 0.5 * (srcL[f] + srcR[f]);
  }

  const coarseStep = frames > 24000 ? 16 : 8;
  const cmpStep = frames > 24000 ? 8 : 4;
  let prevIn = 0;
  let outPos = 0;

  for (let k = 0; outPos < want; k++) {
    let target = Math.round(k * hopIn);
    if (target + win >= frames) {
      if (!wrapSeamless) break;
      target = target % frames;
    }

    let best = target;
    if (k > 0 && target + win < frames) {
      const natural = prevIn + hopOut;
      const lo = Math.max(0, target - tol);
      const hi = Math.min(frames - win - 1, target + tol);
      const cmp = Math.min(win >> 1, frames - natural - 1);
      if (cmp > 16 && lo <= hi && natural >= 0 && natural + cmp < frames) {
        let bestScore = -1e30;
        let coarseBest = lo;
        for (let cand = lo; cand <= hi; cand += coarseStep) {
          const sc = correlateStrided(mono, cand, natural, cmp, cmpStep);
          if (sc > bestScore) { bestScore = sc; coarseBest = cand; }
        }
        const rLo = Math.max(lo, coarseBest - coarseStep);
        const rHi = Math.min(hi, coarseBest + coarseStep);
        best = coarseBest;
        for (let cand = rLo; cand <= rHi; cand += 2) {
          const sc = correlateStrided(mono, cand, natural, cmp, cmpStep);
          if (sc > bestScore) { bestScore = sc; best = cand; }
        }
      }
    }

    const maxJ = Math.min(win, outFrames - outPos);
    if (best + maxJ <= frames) {
      for (let j = 0; j < maxJ; j++) {
        const w = hann[j];
        const o = outPos + j;
        const s = best + j;
        outL[o] += srcL[s] * w;
        outR[o] += srcR[s] * w;
        norm[o] += w;
      }
    } else {
      // Seamless circular wrap near end of loop
      for (let j = 0; j < maxJ; j++) {
        const w = hann[j];
        const o = outPos + j;
        const s = (best + j) % frames;
        outL[o] += srcL[s] * w;
        outR[o] += srcR[s] * w;
        norm[o] += w;
      }
    }

    prevIn = best;
    outPos += hopOut;
  }

  const resL = new Float32Array(want);
  const resR = new Float32Array(want);
  const copyFrames = Math.min(want, outFrames);
  for (let f = 0; f < copyFrames; f++) {
    const n = norm[f] > 1e-3 ? 1 / norm[f] : 1;
    resL[f] = outL[f] * n;
    resR[f] = outR[f] * n;
  }

  // Tiny 4ms cosine crossfade at the loop seam so looping never clicks
  if (wrapSeamless && want > 256) {
    const fade = Math.min(96, want >> 4);
    for (let i = 0; i < fade; i++) {
      const a = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
      resL[i] = resL[i] * a + resL[want - fade + i] * (1 - a);
      resR[i] = resR[i] * a + resR[want - fade + i] * (1 - a);
    }
  }

  return { outL: resL, outR: resR };
}

self.onmessage = (e) => {
  const { id, srcL, srcR, factor, sampleRate, wrapSeamless } = e.data;
  try {
    const { outL, outR } = wsolaStereo(srcL, srcR, factor, sampleRate, !!wrapSeamless);
    self.postMessage(
      { id, outL, outR, sampleRate },
      [outL.buffer, outR.buffer]
    );
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
