// OpenMix — Live Album-Art Adaptive Color Engine (Chameleon Theme)
// Extracts vibrant dominant colors directly from playing cards' artwork and smoothly crossfades stage lighting & glow!
(() => {
  const colorCache = new Map(); // imageName -> [r,g,b]
  const pending = new Set();
  let cur = [[20, 32, 68], [46, 18, 62], [12, 48, 72]];
  let target = [[20, 32, 68], [46, 18, 62], [12, 48, 72]];
  let auraEl = null, lastCardsKey = '', rafId = 0;

  function ensureStyle() {
    if (document.getElementById('om-cham-style')) return;
    const s = document.createElement('style');
    s.id = 'om-cham-style';
    s.textContent = `
      #om-chameleon-aura{position:fixed;inset:0;z-index:0;pointer-events:none;opacity:0;
        transition:opacity .55s ease;overflow:hidden}
      body.om-chameleon #om-chameleon-aura{opacity:1}
      #om-chameleon-aura .ch-orb{position:absolute;border-radius:50%;filter:blur(90px);mix-blend-mode:screen;
        opacity:.52;will-change:transform,background}
      #om-chameleon-aura .ch-o1{width:62vw;height:62vw;left:-14vw;top:-16vh;background:var(--cham-1,#142044)}
      #om-chameleon-aura .ch-o2{width:58vw;height:58vw;right:-14vw;top:6vh;background:var(--cham-2,#2e123e)}
      #om-chameleon-aura .ch-o3{width:54vw;height:54vw;left:22vw;bottom:-22vh;background:var(--cham-3,#0c3048)}
      body.om-chameleon .o-stage{background-color:transparent !important}
      body.om-chameleon .o-topbar{border-bottom-color:color-mix(in srgb,var(--cham-1,#00E5FF) 36%,transparent)}
    `;
    document.head.appendChild(s);
  }

  function ensureAura() {
    if (auraEl) return auraEl;
    ensureStyle();
    auraEl = document.createElement('div');
    auraEl.id = 'om-chameleon-aura';
    auraEl.innerHTML = `<div class="ch-orb ch-o1"></div><div class="ch-orb ch-o2"></div><div class="ch-orb ch-o3"></div>`;
    document.body.insertBefore(auraEl, document.body.firstChild);
    return auraEl;
  }

  function rgbToHex(r, g, b) {
    const h = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return '#' + h(r) + h(g) + h(b);
  }

  function extractVibrantColor(imgName) {
    if (!imgName || colorCache.has(imgName) || pending.has(imgName)) return;
    pending.add(imgName);
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        const cvs = document.createElement('canvas');
        cvs.width = 24; cvs.height = 24;
        const c = cvs.getContext('2d', { willReadFrequently: true });
        c.drawImage(im, 0, 0, 24, 24);
        const data = c.getImageData(0, 0, 24, 24).data;
        let bestR = 40, bestG = 90, bestB = 160, bestScore = -1;
        let sumR = 0, sumG = 0, sumB = 0, sumW = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
          // Prefer vibrant, mid-bright colors (avoid near-black and washed-out white)
          const lumScore = 1 - Math.abs(lum - 0.52) * 1.6;
          const score = sat * sat * Math.max(0.05, lumScore);
          if (score > bestScore) { bestScore = score; bestR = r; bestG = g; bestB = b; }
          const w = Math.max(0.02, score);
          sumR += r * w; sumG += g * w; sumB += b * w; sumW += w;
        }
        // Blend peak vibrant color with weighted vibrant average for lush rich tone
        const fr = bestR * 0.6 + (sumR / Math.max(0.01, sumW)) * 0.4;
        const fg = bestG * 0.6 + (sumG / Math.max(0.01, sumW)) * 0.4;
        const fb = bestB * 0.6 + (sumB / Math.max(0.01, sumW)) * 0.4;
        colorCache.set(imgName, [fr, fg, fb]);
      } catch {
        colorCache.set(imgName, [30, 80, 160]);
      }
      pending.delete(imgName);
      lastCardsKey = ''; // trigger palette refresh
    };
    im.onerror = () => { pending.delete(imgName); colorCache.set(imgName, [30, 80, 160]); };
    im.src = '/art/' + encodeURIComponent(imgName);
  }

  function tick(ts) {
    const sets = window.OMSettings && window.OMSettings();
    const on = !!(sets && sets.chameleonColors);
    document.body.classList.toggle('om-chameleon', on);

    if (on) {
      ensureAura();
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
        else if (cols.length === 2) target = [cols[0], cols[1], [(cols[0][0] + cols[1][0]) * 0.5, (cols[0][1] + cols[1][1]) * 0.5, (cols[0][2] + cols[1][2]) * 0.5]];
        else if (cols.length === 1) target = [cols[0], [cols[0][0] * 0.65, cols[0][1] * 0.72, Math.min(255, cols[0][2] * 1.15)], [Math.min(255, cols[0][0] * 1.1), cols[0][1] * 0.55, cols[0][2] * 0.85]];
        else target = [[20, 32, 68], [46, 18, 62], [12, 48, 72]];
      }

      // Smooth 60fps RGB interpolation (zero flicker!)
      const alpha = 0.045;
      for (let i = 0; i < 3; i++) {
        for (let c = 0; c < 3; c++) cur[i][c] += (target[i][c] - cur[i][c]) * alpha;
      }
      const root = document.documentElement.style;
      root.setProperty('--cham-1', rgbToHex(cur[0][0], cur[0][1], cur[0][2]));
      root.setProperty('--cham-2', rgbToHex(cur[1][0], cur[1][1], cur[1][2]));
      root.setProperty('--cham-3', rgbToHex(cur[2][0], cur[2][1], cur[2][2]));

      // Subtle music-reactive breathing motion on the 3 orbs
      const vu = (st && st.vu) || [0, 0, 0, 0, 0];
      const energy = Math.max(0, ...vu.map(Number));
      const orbs = auraEl.querySelectorAll('.ch-orb');
      if (orbs.length === 3) {
        const s = (1 + energy * 0.12).toFixed(3);
        orbs[0].style.transform = `translate3d(${(Math.sin(ts * 0.0004) * 28).toFixed(1)}px,${(Math.cos(ts * 0.0003) * 22).toFixed(1)}px,0) scale(${s})`;
        orbs[1].style.transform = `translate3d(${(Math.cos(ts * 0.00035) * 32).toFixed(1)}px,${(Math.sin(ts * 0.00042) * 24).toFixed(1)}px,0) scale(${s})`;
        orbs[2].style.transform = `translate3d(${(Math.sin(ts * 0.0003) * 24).toFixed(1)}px,${(Math.cos(ts * 0.0005) * 18).toFixed(1)}px,0) scale(${s})`;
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
