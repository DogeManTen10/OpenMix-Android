// OpenMix — Prominent Live Album-Art Adaptive Color Engine (Chameleon Theme)
// Mounts directly INSIDE #ostage-wrap (above opaque black stage bg, right behind #ostage cards!)
// Extracts vibrant dominant colors + blurred artwork wash directly from playing cards so the whole stage transforms live!
(() => {
  const colorCache = new Map(); // imageName -> [r,g,b]
  const pending = new Set();
  let cur = [[32, 92, 210], [175, 36, 130], [20, 165, 195]];
  let target = [[32, 92, 210], [175, 36, 130], [20, 165, 195]];
  let auraEl = null, lastCardsKey = '', rafId = 0;

  function ensureStyle() {
    if (document.getElementById('om-cham-style')) return;
    const s = document.createElement('style');
    s.id = 'om-cham-style';
    s.textContent = `
      /* Mounted inside #ostage-wrap at z-index:0 (right behind #ostage z-index:1) so it NEVER gets buried! */
      #om-chameleon-aura{position:absolute;inset:0;z-index:0;pointer-events:none;opacity:0;
        transition:opacity .55s ease;overflow:hidden}
      body.om-chameleon #om-chameleon-aura{opacity:1}

      /* Prominent rich dark-tinted base on #ostage-wrap itself */
      body.om-chameleon #ostage-wrap{background:var(--cham-bg,#0a1226) !important}
      /* Keep Neo/Solar/M3/Hyper canvas softly blended with Chameleon when enabled */
      body.om-chameleon #neo-fx-canvas{opacity:.48 !important;mix-blend-mode:screen}
      body.om-chameleon #ostage-wrap.crowd::before{opacity:.28 !important;mix-blend-mode:luminosity}

      /* Blurred live album-art full-stage ambient wash */
      #om-chameleon-aura .ch-art{position:absolute;inset:-10%;background-size:cover;background-position:center;
        filter:blur(58px) saturate(2.1) brightness(.66);transform:scale(1.12);
        opacity:.58;transition:background-image .85s ease}

      /* 3 vivid music-reactive color orbs */
      #om-chameleon-aura .ch-orb{position:absolute;border-radius:50%;filter:blur(76px);mix-blend-mode:screen;
        opacity:.78;will-change:transform,background}
      #om-chameleon-aura .ch-o1{width:66vw;height:66vw;left:-14vw;top:-18vh;background:var(--cham-1,#205cd2)}
      #om-chameleon-aura .ch-o2{width:62vw;height:62vw;right:-14vw;top:-4vh;background:var(--cham-2,#af2482)}
      #om-chameleon-aura .ch-o3{width:60vw;height:60vw;left:18vw;bottom:-26vh;background:var(--cham-3,#14a5c3)}

      /* Soft edge vignette so cards stay crisp while colors pop everywhere */
      #om-chameleon-aura .ch-vig{position:absolute;inset:0;
        background:radial-gradient(ellipse at 50% 48%,rgba(0,0,0,.06) 0%,rgba(0,0,0,.52) 100%)}

      /* Tint topbar, bottombar & subtle borders to match the live playing card art! */
      body.om-chameleon .o-topbar{
        background:linear-gradient(90deg,color-mix(in srgb,var(--cham-1,#205cd2) 34%,#080910),color-mix(in srgb,var(--cham-2,#af2482) 32%,#080910)) !important;
        border-bottom:1.5px solid color-mix(in srgb,var(--cham-1,#00E5FF) 55%,transparent) !important;
        box-shadow:0 6px 32px color-mix(in srgb,var(--cham-1,#00E5FF) 26%,transparent)}
      body.om-chameleon .o-bottombar{
        background:linear-gradient(90deg,color-mix(in srgb,var(--cham-2,#af2482) 30%,#080910),color-mix(in srgb,var(--cham-3,#14a5c3) 30%,#080910)) !important;
        border-top:1.5px solid color-mix(in srgb,var(--cham-2,#af2482) 50%,transparent) !important}
      body.om-chameleon .o-crowd .tint{
        background:linear-gradient(100deg,var(--cham-1) 0%,var(--cham-2) 50%,var(--cham-3) 100%) !important;opacity:.85}
    `;
    document.head.appendChild(s);
  }

  function ensureAura() {
    ensureStyle();
    const wrap = document.getElementById('ostage-wrap');
    if (!auraEl) {
      auraEl = document.createElement('div');
      auraEl.id = 'om-chameleon-aura';
      auraEl.innerHTML = `<div class="ch-art" id="ch-art"></div>
        <div class="ch-orb ch-o1"></div>
        <div class="ch-orb ch-o2"></div>
        <div class="ch-orb ch-o3"></div>
        <div class="ch-vig"></div>`;
    }
    if (wrap && auraEl.parentElement !== wrap) {
      const anchor = document.getElementById('om-lyrics-bg') || document.getElementById('ostage');
      wrap.insertBefore(auraEl, anchor || wrap.firstChild);
    } else if (!wrap && !auraEl.parentElement) {
      document.body.insertBefore(auraEl, document.body.firstChild);
    }
    return auraEl;
  }

  function rgbToHex(r, g, b) {
    const h = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return '#' + h(r) + h(g) + h(b);
  }

  // Boost saturation & keep brightness rich so extracted album colors really pop!
  function boostVibrant(r, g, b) {
    const avg = (r + g + b) / 3;
    const satBoost = 1.45;
    let nr = avg + (r - avg) * satBoost;
    let ng = avg + (g - avg) * satBoost;
    let nb = avg + (b - avg) * satBoost;
    const peak = Math.max(nr, ng, nb, 1);
    if (peak < 165) {
      const s = 185 / peak;
      nr *= s; ng *= s; nb *= s;
    }
    return [Math.max(0, Math.min(255, nr)), Math.max(0, Math.min(255, ng)), Math.max(0, Math.min(255, nb))];
  }

  function extractVibrantColor(imgName) {
    if (!imgName || colorCache.has(imgName) || pending.has(imgName)) return;
    pending.add(imgName);
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        const cvs = document.createElement('canvas');
        cvs.width = 28; cvs.height = 28;
        const c = cvs.getContext('2d', { willReadFrequently: true });
        c.drawImage(im, 0, 0, 28, 28);
        const data = c.getImageData(0, 0, 28, 28).data;
        let bestR = 50, bestG = 120, bestB = 220, bestScore = -1;
        let sumR = 0, sumG = 0, sumB = 0, sumW = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
          const lumScore = 1 - Math.abs(lum - 0.50) * 1.45;
          const score = sat * sat * Math.max(0.06, lumScore);
          if (score > bestScore) { bestScore = score; bestR = r; bestG = g; bestB = b; }
          const w = Math.max(0.01, score);
          sumR += r * w; sumG += g * w; sumB += b * w; sumW += w;
        }
        const rawR = bestR * 0.65 + (sumR / Math.max(0.01, sumW)) * 0.35;
        const rawG = bestG * 0.65 + (sumG / Math.max(0.01, sumW)) * 0.35;
        const rawB = bestB * 0.65 + (sumB / Math.max(0.01, sumW)) * 0.35;
        colorCache.set(imgName, boostVibrant(rawR, rawG, rawB));
      } catch {
        colorCache.set(imgName, [40, 120, 230]);
      }
      pending.delete(imgName);
      lastCardsKey = '';
    };
    im.onerror = () => { pending.delete(imgName); colorCache.set(imgName, [40, 120, 230]); };
    im.src = '/art/' + encodeURIComponent(imgName);
  }

  function tick(ts) {
    const sets = window.OMSettings && window.OMSettings();
    const on = !!(sets && sets.chameleonColors);
    document.body.classList.toggle('om-chameleon', on);

    if (on) {
      const aura = ensureAura();
      const st = window.OMState && window.OMState();
      const pads = (st && st.pads) || [];
      const activeImgs = [];
      for (let k = 0; k < 5; k++) {
        const c = pads[k] && pads[k].top;
        if (c && c.image) {
          activeImgs.push(c.image);
          extractVibrantColor(c.image);
        }
      }
      const key = activeImgs.join('|');
      if (key !== lastCardsKey) {
        lastCardsKey = key;
        const cols = activeImgs.map(n => colorCache.get(n)).filter(Boolean);
        if (cols.length >= 3) target = [cols[0], cols[1], cols[2]];
        else if (cols.length === 2) target = [cols[0], cols[1], boostVibrant((cols[0][0] + cols[1][0]) * 0.5, (cols[0][1] + cols[1][1]) * 0.5, (cols[0][2] + cols[1][2]) * 0.5)];
        else if (cols.length === 1) target = [cols[0], boostVibrant(cols[0][0] * 0.7 + 40, cols[0][1] * 0.5, cols[0][2] * 1.15), boostVibrant(cols[0][0] * 1.15, cols[0][1] * 0.75 + 20, cols[0][2] * 0.6)];
        else target = [[32, 92, 210], [175, 36, 130], [20, 165, 195]];

        const artLayer = aura.querySelector('#ch-art');
        if (artLayer) {
          artLayer.style.backgroundImage = activeImgs.length
            ? `url("/art/${encodeURIComponent(activeImgs[0])}")`
            : 'none';
        }
      }

      // Smooth 60fps RGB crossfade
      const alpha = 0.065;
      for (let i = 0; i < 3; i++) {
        for (let c = 0; c < 3; c++) cur[i][c] += (target[i][c] - cur[i][c]) * alpha;
      }
      const root = document.documentElement.style;
      root.setProperty('--cham-1', rgbToHex(cur[0][0], cur[0][1], cur[0][2]));
      root.setProperty('--cham-2', rgbToHex(cur[1][0], cur[1][1], cur[1][2]));
      root.setProperty('--cham-3', rgbToHex(cur[2][0], cur[2][1], cur[2][2]));
      root.setProperty('--cham-bg', rgbToHex(cur[0][0] * 0.24, cur[0][1] * 0.24, cur[0][2] * 0.24));

      // Bold music-reactive breathing & drift on the 3 color orbs
      const neo = window.__neoAudio;
      const vu = (neo && neo.shown) || (st && st.vu) || [0, 0, 0, 0, 0];
      const energy = Math.max(0, ...vu.map(Number));
      const beat = (neo && neo.beatPulse) || 0;
      const orbs = aura.querySelectorAll('.ch-orb');
      if (orbs.length === 3) {
        const s = (1.02 + energy * 0.22 + beat * 0.1).toFixed(3);
        const op = Math.min(0.92, 0.62 + energy * 0.28 + beat * 0.12).toFixed(2);
        orbs[0].style.opacity = op;
        orbs[1].style.opacity = op;
        orbs[2].style.opacity = op;
        orbs[0].style.transform = `translate3d(${(Math.sin(ts * 0.0005) * 42).toFixed(1)}px,${(Math.cos(ts * 0.0004) * 32).toFixed(1)}px,0) scale(${s})`;
        orbs[1].style.transform = `translate3d(${(Math.cos(ts * 0.00042) * 48).toFixed(1)}px,${(Math.sin(ts * 0.00048) * 34).toFixed(1)}px,0) scale(${s})`;
        orbs[2].style.transform = `translate3d(${(Math.sin(ts * 0.00038) * 36).toFixed(1)}px,${(Math.cos(ts * 0.00055) * 28).toFixed(1)}px,0) scale(${s})`;
      }
    }

    rafId = requestAnimationFrame(tick);
  }

  rafId = requestAnimationFrame(tick);
  window.OMChameleon = {
    getColors: () => {
      const sets = window.OMSettings && window.OMSettings();
      if (!sets || !sets.chameleonColors) return null;
      return cur.map(c => rgbToHex(c[0], c[1], c[2]));
    }
  };
})();
