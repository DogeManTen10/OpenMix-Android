// OpenMix Web — High-Quality Normalized Cross-Correlation WSOLA Time-Stretch Worker
// Uses energy-normalized correlation (NCC) + vocal-tuned 30ms window + fine sample alignment
// to eliminate robotic/metallic phase warble on vocals and melodic stems.

function nccStrided(mono, cand, natural, cmp, step) {
  let dot = 0, eCand = 1e-9, eNat = 1e-9;
  for (let j = 0; j < cmp; j += step) {
    const a = mono[cand + j];
    const b = mono[natural + j];
    dot += a * b;
    eCand += a * a;
    eNat += b * b;
  }
  return dot / Math.sqrt(eCand * eNat);
}

function wsolaStereo(srcL, srcR, factor, sampleRate, wrapSeamless, isPercussive) {
  const frames = srcL.length;
  if (frames < 64 || Math.abs(factor - 1) < 1e-3) {
    return {
      outL: new Float32Array(srcL),
      outR: new Float32Array(srcR),
    };
  }

  // 22ms window for drums (prevents flamming), 36ms window for vocals/melodic stems (silky smooth pitch lock!)
  let win = Math.max(256, Math.floor(sampleRate * (isPercussive ? 0.022 : 0.036)));
  win -= win % 2;
  const hopOut = win >> 1; // 50% overlap (exact COLA for Hann window)
  const hopIn = hopOut / factor;
  const tol = Math.max(64, Math.floor(sampleRate * (isPercussive ? 0.009 : 0.016)));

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

  const mono = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    mono[f] = 0.5 * (srcL[f] + srcR[f]);
  }

  const isHiRate = sampleRate >= 36000;
  const coarseStep = isHiRate ? 12 : 6;
  const cmpStepCoarse = isHiRate ? 6 : 3;
  const cmpStepFine = isHiRate ? 3 : 2;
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
      const cmp = Math.min(hopOut, frames - natural - 1);
      if (cmp > 24 && lo <= hi && natural >= 0 && natural + cmp < frames) {
        let bestScore = -2;
        let coarseBest = target;
        for (let cand = lo; cand <= hi; cand += coarseStep) {
          const sc = nccStrided(mono, cand, natural, cmp, cmpStepCoarse);
          if (sc > bestScore) { bestScore = sc; coarseBest = cand; }
        }
        const rLo = Math.max(lo, coarseBest - coarseStep);
        const rHi = Math.min(hi, coarseBest + coarseStep);
        best = coarseBest;
        bestScore = -2;
        for (let cand = rLo; cand <= rHi; cand += 1) {
          const sc = nccStrided(mono, cand, natural, cmp, cmpStepFine);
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

  // Smooth 4ms cosine crossfade at the loop seam
  if (wrapSeamless && want > 256) {
    const fade = Math.min(Math.floor(sampleRate * 0.004), want >> 4);
    for (let i = 0; i < fade; i++) {
      const a = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
      resL[i] = resL[i] * a + resL[want - fade + i] * (1 - a);
      resR[i] = resR[i] * a + resR[want - fade + i] * (1 - a);
    }
  }

  return { outL: resL, outR: resR };
}

self.onmessage = (e) => {
  const { id, srcL, srcR, factor, sampleRate, wrapSeamless, isPercussive } = e.data;
  try {
    const { outL, outR } = wsolaStereo(srcL, srcR, factor, sampleRate, !!wrapSeamless, !!isPercussive);
    self.postMessage(
      { id, outL, outR, sampleRate },
      [outL.buffer, outR.buffer]
    );
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
