// OpenMix — Authentic DropMix Card Illustration Stylizer (v2)
// Studied directly from official Harmonix/Hasbro DropMix card art:
//   • CENTURIES SCREENPRINT  — 4-ink screenprint locked to card color + colored ink outlines + ink-tinted midtone halftone + raw print border
//   • GOOD VIBRATIONS INK    — Kuwahara painterly cel flats + crisp colored XDoG pen-and-ink contours (plum/indigo/maroon ink, never muddy black)
//   • BANGARANG GOUACHE      — True Kuwahara painterly brushwork preserving rich subject colors with luminous shadows & warm highlights
//   • 5TH SYMPHONY INK       — Iconic 3-color editorial print: warm ivory paper + card-signature color fill + crisp hand-inked charcoal linework
//   • 24K VECTOR POP         — Bold flat graphic-design vector shapes with clean high-saturation color regions
(() => {
  const SIZE = 720;

  // Authentic DropMix card color palettes sampled directly from official cards
  // Each palette: [inkShadow, deepMid, cardMain, accentPop, paperLight]
  const CARD_PALETTES = {
    Lead: { // Studied from Centuries Lead, All About That Bass Lead, 5th Symphony Lead
      ink:    [62, 10, 24],    // deep maroon ink (not muddy black!)
      mid:    [217, 22, 52],   // punchy crimson-red
      main:   [255, 188, 12],  // bold golden DropMix yellow
      accent: [44, 212, 206],  // turquoise pop accent
      paper:  [248, 243, 228], // warm cream paper
      wood:   [218, 208, 68],  // 5th Symphony yellow-chartreuse
      line:   [68, 14, 28],
      frame:  '#FFF100',
    },
    Loop: { // Studied from Centuries Loop & Red Loop cards
      ink:    [56, 8, 28],     // deep plum-wine ink
      mid:    [176, 16, 62],   // rich berry red
      main:   [232, 24, 88],   // DropMix crimson-magenta
      accent: [248, 186, 24],  // warm marigold gold accent
      paper:  [245, 238, 234], // warm off-white
      wood:   [230, 32, 98],
      line:   [64, 10, 36],
      frame:  '#EB0C6D',
    },
    Beat: { // Studied from Good Vibrations Beat & Blue Beat cards
      ink:    [42, 28, 76],    // deep plum-indigo ink (like Good Vibrations!)
      mid:    [26, 98, 178],   // cobalt blue
      main:   [38, 164, 232],  // electric DropMix cerulean-cyan
      accent: [242, 92, 152],  // coral-pink energy pop
      paper:  [226, 250, 242], // crisp mint-ice highlight
      wood:   [36, 168, 230],
      line:   [78, 42, 96],    // plum-purple pen ink!
      frame:  '#00BFF3',
    },
    Bass: { // Studied from Green Bass cards & Down With The Sickness green ground
      ink:    [18, 44, 34],    // deep forest-teal ink
      mid:    [34, 132, 74],   // emerald green
      main:   [98, 202, 76],   // vibrant DropMix acid-green
      accent: [255, 224, 48],  // electric yellow highlight
      paper:  [238, 248, 226], // warm lime-cream
      wood:   [88, 188, 76],
      line:   [22, 54, 40],
      frame:  '#50B048',
    },
    Wild: { // Studied from 24K Magic, Bangarang, All The Small Things, Down With The Sickness
      ink:    [34, 14, 52],    // deep cosmic purple-ink
      mid:    [226, 36, 98],   // vibrant crimson-magenta
      main:   [0, 188, 232],   // electric cyan
      accent: [255, 214, 24],  // golden yellow
      paper:  [250, 244, 234], // warm cream
      wood:   [236, 56, 118],
      line:   [46, 20, 62],
      frame:  '#FFFFFF',
    },
    Fx: {
      ink:    [28, 24, 54],
      mid:    [120, 72, 218],
      main:   [0, 210, 245],
      accent: [255, 241, 0],
      paper:  [244, 248, 255],
      wood:   [140, 102, 240],
      line:   [38, 30, 70],
      frame:  '#FFFFFF',
    },
  };

  const PRESETS = [
    { id: 'screenprint', name: 'CENTURIES PRINT',  ink: 72, paint: 68, colorMatch: 88, desc: '4-ink screenprint locked to card color + colored ink halftone' },
    { id: 'editorial',   name: 'GOOD VIBRATIONS',  ink: 68, paint: 74, colorMatch: 55, desc: 'Painterly cel illustration + crisp colored pen-and-ink contours' },
    { id: 'gouache',     name: 'BANGARANG PAINT',  ink: 24, paint: 84, colorMatch: 25, desc: 'Rich hand-painted gouache brushwork preserving original hues' },
    { id: 'woodcut',     name: '5TH SYMPHONY INK', ink: 86, paint: 60, colorMatch: 92, desc: 'Iconic 3-color DropMix ink print: cream paper + card color + bold ink' },
    { id: 'flatpop',     name: '24K VECTOR POP',   ink: 35, paint: 90, colorMatch: 45, desc: 'Clean flat graphic-design poster blocks with punchy Pop color' },
  ];

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  function ensureStyle() {
    if (document.getElementById('om-sty-style')) return;
    const s = document.createElement('style');
    s.id = 'om-sty-style';
    s.textContent = `
      #om-sty-layer{position:fixed;inset:0;z-index:9680;background:rgba(4,6,14,.94);color:#fff;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);display:flex;flex-direction:column;backdrop-filter:blur(10px);user-select:none}
      #om-sty-layer .sty-hd{display:flex;align-items:center;gap:10px;padding:12px 18px;background:#101322;border-bottom:1px solid #ffffff1c;flex-wrap:wrap}
      #om-sty-layer .sty-hd b{font:900 16px/1 inherit;letter-spacing:.15em;color:#FFF100;flex:1;min-width:180px}
      #om-sty-layer .sty-btn{padding:9px 15px;border-radius:999px;border:1.5px solid #ffffff38;background:#1a1e30;color:#fff;
        font:900 11px/1 inherit;letter-spacing:.11em;cursor:pointer;white-space:nowrap}
      #om-sty-layer .sty-btn:active{transform:scale(.95)}
      #om-sty-layer .sty-btn.pri{background:linear-gradient(120deg,#FFF100,#EB0C6D,#00BFF3);color:#05060b;border:0;box-shadow:0 6px 24px rgba(235,12,109,.35)}
      #om-sty-layer .sty-btn.on{border-color:#00E5FF;color:#00E5FF;background:rgba(0,229,255,.15)}

      #om-sty-layer .sty-main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(260px,1.15fr) minmax(300px,430px);gap:18px;padding:16px 20px;overflow:auto;align-items:center}
      @media (max-width:820px){#om-sty-layer .sty-main{grid-template-columns:1fr;padding:12px}}
      #om-sty-layer .sty-stage{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px}
      #om-sty-layer .sty-frame{position:relative;width:min(460px,78vw,58vh);aspect-ratio:1/1;border-radius:18px;overflow:hidden;
        border:3px solid var(--sc,#FFF100);box-shadow:0 24px 64px rgba(0,0,0,.9),0 0 36px -10px var(--sc,#FFF100);background:#0a0b12}
      #om-sty-layer .sty-frame canvas{width:100%;height:100%;display:block}
      #om-sty-layer .sty-badge{position:absolute;top:10px;left:10px;padding:5px 11px;border-radius:999px;background:rgba(6,8,14,.86);
        border:1px solid #ffffff33;font:900 10px/1 inherit;letter-spacing:.12em;color:#fff;pointer-events:none}

      #om-sty-layer .sty-panel{background:#111423;border:1.5px solid #ffffff1c;border-radius:18px;padding:16px 18px;display:flex;flex-direction:column;gap:13px}
      #om-sty-layer .sty-sec{font:900 10.5px/1 inherit;letter-spacing:.16em;color:#93a1c2;text-transform:uppercase}
      #om-sty-layer .sty-presets{display:grid;grid-template-columns:1fr;gap:7px}
      #om-sty-layer .sty-pre{padding:10px 12px;border-radius:12px;border:1.5px solid #ffffff20;background:#0a0d17;color:#dbe2f5;
        text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:3px}
      #om-sty-layer .sty-pre b{font:900 11.5px/1.1 inherit;letter-spacing:.11em}
      #om-sty-layer .sty-pre small{font:600 10px/1.25 inherit;color:#8e9ab8}
      #om-sty-layer .sty-pre.on{border-color:#FFF100;background:rgba(255,241,0,.11);color:#fff;box-shadow:0 0 18px -6px #FFF100}
      #om-sty-layer .sty-pre.on b{color:#FFF100}

      #om-sty-layer .sty-types{display:flex;gap:6px;flex-wrap:wrap}
      #om-sty-layer .sty-tchip{padding:6px 10px;border-radius:999px;border:1.5px solid #ffffff28;background:#0b0e18;color:#b8c2da;
        font:900 10px/1 inherit;letter-spacing:.1em;cursor:pointer}
      #om-sty-layer .sty-tchip.on{border-color:var(--tc,#fff);color:var(--tc,#fff);background:rgba(255,255,255,.1)}

      #om-sty-layer .sty-sl{display:flex;flex-direction:column;gap:4px}
      #om-sty-layer .sty-sl .row{display:flex;justify-content:space-between;font:800 10.5px/1 inherit;letter-spacing:.12em;color:#cfd6ea}
      #om-sty-layer .sty-sl input[type=range]{width:100%;accent-color:#00E5FF;cursor:pointer}
    `;
    document.head.appendChild(s);
  }

  function loadImageSafe(src) {
    return new Promise(resolve => {
      if (!src) { resolve(null); return; }
      let url = src;
      if (/^https?:\/\//i.test(src) && !src.startsWith(location.origin)) {
        url = '/api/art/proxy?url=' + encodeURIComponent(src);
      }
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = () => {
        if (url !== src) {
          const im2 = new Image();
          im2.crossOrigin = 'anonymous';
          im2.onload = () => resolve(im2);
          im2.onerror = () => resolve(null);
          im2.src = src;
        } else resolve(null);
      };
      im.src = url;
    });
  }

  // ---- True Kuwahara Painterly Filter (creates crisp hand-painted gouache/acrylic flats, NOT blurry photos!) ----
  function kuwaharaFilter(src, w, h, radius) {
    const out = new Float32Array(src.length);
    const r = Math.max(2, Math.min(5, radius | 0));
    const qOff = [[-r, 0, -r, 0], [0, r, -r, 0], [-r, 0, 0, r], [0, r, 0, r]];

    // Precompute luminance for variance selection
    const lum = new Float32Array(w * h);
    for (let i = 0, p = 0; i < lum.length; i++, p += 4)
      lum[i] = 0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2];

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let bestVar = 1e18, bestR = 0, bestG = 0, bestB = 0;
        for (let q = 0; q < 4; q++) {
          const x0 = Math.max(0, x + qOff[q][0]), x1 = Math.min(w - 1, x + qOff[q][1]);
          const y0 = Math.max(0, y + qOff[q][2]), y1 = Math.min(h - 1, y + qOff[q][3]);
          let sr = 0, sg = 0, sb = 0, sl = 0, sl2 = 0, cnt = 0;
          for (let yy = y0; yy <= y1; yy++) {
            const row = yy * w;
            for (let xx = x0; xx <= x1; xx++) {
              const idx = row + xx;
              const p = idx * 4;
              const lv = lum[idx];
              sr += src[p]; sg += src[p + 1]; sb += src[p + 2];
              sl += lv; sl2 += lv * lv;
              cnt++;
            }
          }
          const inv = 1 / Math.max(1, cnt);
          const meanL = sl * inv;
          const variance = sl2 * inv - meanL * meanL;
          if (variance < bestVar) {
            bestVar = variance;
            bestR = sr * inv;
            bestG = sg * inv;
            bestB = sb * inv;
          }
        }
        const di = (y * w + x) * 4;
        out[di] = bestR; out[di + 1] = bestG; out[di + 2] = bestB; out[di + 3] = 255;
      }
    }
    return out;
  }

  // Fast separable 1D Gaussian blur on single-channel float buffer (for clean XDoG ink linework!)
  function gaussianBlur1C(src, w, h, sigma) {
    const rad = Math.max(1, Math.min(8, Math.ceil(sigma * 2.2)));
    const kern = new Float32Array(rad * 2 + 1);
    let ksum = 0;
    const inv2s = 1 / (2 * sigma * sigma);
    for (let i = -rad; i <= rad; i++) {
      const v = Math.exp(-i * i * inv2s);
      kern[i + rad] = v;
      ksum += v;
    }
    for (let i = 0; i < kern.length; i++) kern[i] /= ksum;

    const tmp = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let k = -rad; k <= rad; k++) {
          const xx = x + k < 0 ? 0 : x + k >= w ? w - 1 : x + k;
          s += src[row + xx] * kern[k + rad];
        }
        tmp[row + x] = s;
      }
    }
    const dst = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let k = -rad; k <= rad; k++) {
          const yy = y + k < 0 ? 0 : y + k >= h ? h - 1 : y + k;
          s += tmp[yy * w + x] * kern[k + rad];
        }
        dst[y * w + x] = s;
      }
    }
    return dst;
  }

  // ---- Extended Difference-of-Gaussians (XDoG) — clean, artistic hand-drawn pen & brush ink outlines! ----
  function computeXDogInk(lum, w, h, inkStrength) {
    // Normalize luminance 0..1
    const norm = new Float32Array(lum.length);
    for (let i = 0; i < lum.length; i++) norm[i] = lum[i] / 255;

    const g1 = gaussianBlur1C(norm, w, h, 0.95);
    const g2 = gaussianBlur1C(norm, w, h, 2.15);

    const p = 18 + inkStrength * 22; // sharpening boost
    const eps = 0.015 + (1 - inkStrength) * 0.03;
    const phi = 12 + inkStrength * 16;

    const rawInk = new Float32Array(lum.length);
    for (let i = 0; i < lum.length; i++) {
      const d = g1[i] - g2[i];
      const dog = g1[i] + p * d;
      // Only dark side of edges -> clean ink lines, no white halos!
      if (dog >= eps) rawInk[i] = 0;
      else rawInk[i] = clamp(1 - (1 + Math.tanh(phi * (dog - eps))), 0, 1);
    }

    // Light 3x3 morphological cleanup: removes isolated 1px speckles while keeping bold continuous ink strokes
    const clean = new Float32Array(lum.length);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        const c = rawInk[idx];
        if (c < 0.08) continue;
        const neigh = rawInk[idx - 1] + rawInk[idx + 1] + rawInk[idx - w] + rawInk[idx + w];
        clean[idx] = neigh > 0.28 ? clamp(c * 1.12, 0, 1) : 0;
      }
    }
    return clean;
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let h = 0, s = 0, l = (mx + mn) * 0.5;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (mx === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    return [h, s, l];
  }

  function hslToRgb(h, s, l) {
    if (s === 0) { const v = l * 255; return [v, v, v]; }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue = t => {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255];
  }

  // Deterministic pseudo-random noise for authentic riso/screenprint ink paper texture
  function hash2(x, y) {
    let n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }

  function renderDropMixArt(srcImg, outCanvas, cfg) {
    const W = outCanvas.width = SIZE;
    const H = outCanvas.height = SIZE;
    const ctx = outCanvas.getContext('2d', { willReadFrequently: true });

    const iw = srcImg.naturalWidth || srcImg.width || 1;
    const ih = srcImg.naturalHeight || srcImg.height || 1;
    const sc = Math.max(W / iw, H / ih);
    const dw = iw * sc, dh = ih * sc;
    ctx.drawImage(srcImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
    if (cfg.showOriginal) return;

    const pal = CARD_PALETTES[cfg.cardType] || CARD_PALETTES.Lead;
    const inkAmt = clamp((cfg.ink ?? 70) / 100, 0, 1);
    const paintAmt = clamp((cfg.paint ?? 72) / 100, 0, 1);
    const colMatch = clamp((cfg.colorMatch ?? 70) / 100, 0, 1);

    // Work at 360x360 for fast crisp Kuwahara painterly brushwork & XDoG ink!
    const SW = 360, SH = 360;
    const small = document.createElement('canvas');
    small.width = SW; small.height = SH;
    const sctx = small.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(outCanvas, 0, 0, SW, SH);
    const imgData = sctx.getImageData(0, 0, SW, SH);

    const rawFloat = new Float32Array(imgData.data.length);
    for (let i = 0; i < imgData.data.length; i++) rawFloat[i] = imgData.data[i];

    // 1) Kuwahara painterly brushwork (2 passes for rich flat gouache/illustration strokes!)
    const rad1 = paintAmt > 0.6 ? 4 : 3;
    let painted = kuwaharaFilter(rawFloat, SW, SH, rad1);
    if (paintAmt > 0.35) painted = kuwaharaFilter(painted, SW, SH, paintAmt > 0.78 ? 3 : 2);

    // Luminance histogram stretch so dark album covers & bright photos both hit full DropMix dynamic range!
    const lum = new Float32Array(SW * SH);
    const hist = new Uint32Array(256);
    for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
      const lv = 0.299 * painted[p] + 0.587 * painted[p + 1] + 0.114 * painted[p + 2];
      lum[i] = lv;
      hist[clamp(lv | 0, 0, 255)]++;
    }
    const totalPx = SW * SH;
    let loL = 0, hiL = 255, acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= totalPx * 0.03) { loL = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= totalPx * 0.03) { hiL = v; break; } }
    const spanL = Math.max(40, hiL - loL);

    // Normalize lum for XDoG
    const stretchLum = new Float32Array(SW * SH);
    for (let i = 0; i < lum.length; i++) stretchLum[i] = clamp(((lum[i] - loL) / spanL) * 255, 0, 255);

    // 2) Clean XDoG artistic ink outlines
    const inkMask = inkAmt > 0.04 ? computeXDogInk(stretchLum, SW, SH, inkAmt) : new Float32Array(SW * SH);

    // 3) Style-specific DropMix artist rendering
    const out = imgData.data;
    const preset = cfg.preset || 'screenprint';

    for (let y = 0; y < SH; y++) {
      for (let x = 0; x < SW; x++) {
        const i = y * SW + x;
        const p = i * 4;
        const r0 = painted[p], g0 = painted[p + 1], b0 = painted[p + 2];
        const [h, s, origL] = rgbToHsl(r0, g0, b0);
        const l = clamp((stretchLum[i]) / 255, 0, 1);

        let r = r0, g = g0, b = b0;

        if (preset === 'screenprint') {
          // CENTURIES STYLE: Bold 4-ink DropMix screenprint!
          // Deep colored ink -> rich crimson/mid -> dominant card color -> warm cream paper + occasional accent pop!
          let inkCol;
          if (l < 0.21) inkCol = pal.ink;
          else if (l < 0.44) inkCol = lerp3(pal.ink, pal.mid, clamp((l - 0.21) / 0.16, 0, 1));
          else if (l < 0.72) inkCol = s > 0.42 && ((x + y) % 2 >= 0) && l < 0.56 ? lerp3(pal.mid, pal.main, (l - 0.44) / 0.28) : pal.main;
          else if (l < 0.86) inkCol = lerp3(pal.main, pal.paper, clamp((l - 0.72) / 0.12, 0, 1));
          else inkCol = pal.paper;

          // Keep a vivid glimpse of original subject hue when colorMatch < 100%
          const vividOrig = hslToRgb(h, clamp(s * 1.45 + 0.1, 0, 1), clamp(Math.round(l * 4) / 4, 0.12, 0.92));
          [r, g, b] = lerp3(vividOrig, inkCol, 0.35 + colMatch * 0.62);

          // Authentic colored-ink halftone stipple ONLY inside the mid-shadow ink transition (like the hand in Centuries!)
          if (l >= 0.18 && l <= 0.52) {
            const angX = (x * 0.707 - y * 0.707) / 4.2;
            const angY = (x * 0.707 + y * 0.707) / 4.2;
            const dx = (angX - Math.floor(angX)) - 0.5;
            const dy = (angY - Math.floor(angY)) - 0.5;
            const dist = Math.hypot(dx, dy);
            const dotR = clamp((0.54 - l) * 0.95, 0.08, 0.44);
            if (dist < dotR) [r, g, b] = lerp3([r, g, b], pal.ink, 0.72);
          }

          // Subtle organic screenprint ink flecks on light paper areas (just like Centuries white jaw!)
          if (l > 0.80 && hash2(x >> 1, y >> 1) > 0.945) {
            [r, g, b] = lerp3([r, g, b], pal.main, 0.65);
          }
        } else if (preset === 'woodcut') {
          // 5TH SYMPHONY STYLE: Iconic 3-color editorial ink print (warm ivory paper + bold card color + crisp charcoal ink!)
          const charInk = [18, 16, 14];
          const paper = [252, 248, 234];
          const woodCol = pal.wood;
          if (l < 0.26) [r, g, b] = charInk;
          else if (l < 0.64) {
            // Subtle hand-drawn crosshatch texture inside the card-color midtone!
            const hatch = Math.sin((x * 0.55 + y * 0.85) * 1.35) > 0.72 && l < 0.38;
            [r, g, b] = hatch ? lerp3(woodCol, charInk, 0.55) : woodCol;
          } else {
            [r, g, b] = paper;
          }
          if (colMatch < 0.85) {
            const origFlat = hslToRgb(h, clamp(s * 1.25, 0, 1), l > 0.6 ? 0.88 : l < 0.28 ? 0.14 : 0.54);
            [r, g, b] = lerp3(origFlat, [r, g, b], 0.3 + colMatch * 0.7);
          }
        } else if (preset === 'editorial') {
          // GOOD VIBRATIONS / ALL THE SMALL THINGS STYLE:
          // Luminous painterly illustration with colored shadows, vibrant pastel highlights & colored pen ink!
          const celL = clamp(lerp(l, Math.floor(l * 5 + 0.35) / 5, 0.55), 0.10, 0.96);
          const vivid = hslToRgb(h, clamp(s * 1.48 + 0.08, 0, 0.98), celL);
          // Lift shadows into rich card-palette shadow color (never flat gray/black!)
          const graded = celL < 0.34
            ? lerp3(pal.ink, pal.mid, celL / 0.34)
            : celL < 0.74
              ? lerp3(pal.main, pal.paper, (celL - 0.34) / 0.40)
              : lerp3(pal.paper, [255, 255, 252], (celL - 0.74) / 0.26);
          [r, g, b] = lerp3(vivid, graded, colMatch * 0.52);
        } else if (preset === 'gouache') {
          // BANGARANG / ALL ABOUT THAT BASS STYLE:
          // Rich hand-painted acrylic/gouache — preserves original vibrant colors with painterly saturation & lifted colorful shadows!
          const liftedL = clamp(0.08 + l * 0.88, 0.08, 0.96);
          const vivid = hslToRgb(h, clamp(s * 1.55 + 0.10, 0, 0.98), liftedL);
          // Warm highlights + rich cool-indigo shadows (classic Harmonix illustrator color grading)
          if (liftedL < 0.32) [r, g, b] = lerp3(vivid, pal.ink, 0.24 + colMatch * 0.22);
          else if (liftedL > 0.76) [r, g, b] = lerp3(vivid, pal.paper, 0.16 + colMatch * 0.16);
          else [r, g, b] = lerp3(vivid, pal.main, colMatch * 0.20);
        } else if (preset === 'flatpop') {
          // 24K MAGIC / VECTOR POP STYLE:
          // Ultra-clean flat quantized graphic-design color shapes + saturated pop hues!
          const qL = clamp(Math.round(l * 4) / 4, 0.10, 0.94);
          const qS = s < 0.15 ? 0.06 : clamp(0.55 + s * 0.45, 0.55, 1.0);
          // Snap hue gently toward vibrant poster primaries
          const qH = (Math.round(h * 12) / 12) % 1;
          const flat = hslToRgb(lerp(h, qH, 0.45), qS, qL);
          const cardPop = qL < 0.28 ? pal.ink : qL < 0.58 ? pal.mid : qL < 0.82 ? pal.main : pal.paper;
          [r, g, b] = lerp3(flat, cardPop, colMatch * 0.44);
        }

        // Composite crisp COLORED pen/brush XDoG ink outlines!
        const ink = inkMask[i];
        if (ink > 0.05) {
          const lineCol = preset === 'woodcut' ? [18, 16, 14] : pal.line;
          const k = clamp(ink * (0.45 + inkAmt * 0.55), 0, 0.94);
          r = lerp(r, lineCol[0], k);
          g = lerp(g, lineCol[1], k);
          b = lerp(b, lineCol[2], k);
        }

        out[p] = clamp(Math.round(r), 0, 255);
        out[p + 1] = clamp(Math.round(g), 0, 255);
        out[p + 2] = clamp(Math.round(b), 0, 255);
        out[p + 3] = 255;
      }
    }
    sctx.putImageData(imgData, 0, 0);

    // Upscale cleanly to 720x720
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, W, H);

    // Authentic distressed screenprint paper edge on Centuries Screenprint preset!
    if (preset === 'screenprint') {
      ctx.save();
      ctx.strokeStyle = `rgba(${pal.paper[0]}, ${pal.paper[1]}, ${pal.paper[2]}, 0.72)`;
      ctx.lineWidth = 10;
      ctx.setLineDash([28, 7, 14, 5, 42, 9]);
      ctx.strokeRect(4, 4, W - 8, H - 8);
      ctx.restore();
    }
  }

  let layer = null;

  function close() {
    if (layer) { layer.remove(); layer = null; }
  }

  async function open({ imageSrc, cardType = 'Lead', onApply } = {}) {
    if (!imageSrc) {
      window.OMToast?.('LOAD OR PICK COVER ART FIRST');
      return;
    }
    ensureStyle();
    close();

    const state = { preset: 'screenprint', ink: 72, paint: 68, colorMatch: 88, cardType: CARD_PALETTES[cardType] ? cardType : 'Lead', showOriginal: false };

    layer = document.createElement('div');
    layer.id = 'om-sty-layer';
    layer.innerHTML = `
      <div class="sty-hd">
        <b>🎨 DROPMIX CARD ART STYLIZER</b>
        <button class="sty-btn" id="sty-hold">👁 HOLD FOR ORIGINAL</button>
        <button class="sty-btn pri" id="sty-apply">✨ APPLY ART</button>
        <button class="sty-btn" id="sty-close">✕ CLOSE</button>
      </div>
      <div class="sty-main">
        <div class="sty-stage">
          <div class="sty-frame" id="sty-frame" style="--sc:${CARD_PALETTES[state.cardType].frame}">
            <canvas id="sty-cvs"></canvas>
            <div class="sty-badge" id="sty-badge">CENTURIES PRINT</div>
          </div>
          <div style="font:700 11.5px/1.3 inherit;color:#93a1c2;text-align:center">Modeled directly on official DropMix cards · 720×720 HD</div>
        </div>
        <div class="sty-panel">
          <div class="sty-sec">CARD COLOR PALETTE</div>
          <div class="sty-types" id="sty-types">
            ${['Lead', 'Loop', 'Beat', 'Bass', 'Wild'].map(t => `<button type="button" class="sty-tchip${t === state.cardType ? ' on' : ''}" data-ty="${t}" style="--tc:${CARD_PALETTES[t].frame}">${t.toUpperCase()}</button>`).join('')}
          </div>
          <div class="sty-sec">OFFICIAL DROPMIX ARTIST STYLE</div>
          <div class="sty-presets" id="sty-presets">
            ${PRESETS.map(p => `<button type="button" class="sty-pre${p.id === state.preset ? ' on' : ''}" data-pre="${p.id}"><b>${esc(p.name)}</b><small>${esc(p.desc)}</small></button>`).join('')}
          </div>
          <div class="sty-sec">FINE-TUNE</div>
          <div class="sty-sl">
            <div class="row"><span>INK LINEWORK</span><span id="sty-v-ink">${state.ink}%</span></div>
            <input id="sty-s-ink" type="range" min="0" max="100" value="${state.ink}">
          </div>
          <div class="sty-sl">
            <div class="row"><span>PAINTERLY BRUSHWORK</span><span id="sty-v-paint">${state.paint}%</span></div>
            <input id="sty-s-paint" type="range" min="0" max="100" value="${state.paint}">
          </div>
          <div class="sty-sl">
            <div class="row"><span>CARD PALETTE STRENGTH</span><span id="sty-v-col">${state.colorMatch}%</span></div>
            <input id="sty-s-col" type="range" min="0" max="100" value="${state.colorMatch}">
          </div>
        </div>
      </div>`;
    document.body.appendChild(layer);

    const cvs = layer.querySelector('#sty-cvs');
    const badge = layer.querySelector('#sty-badge');
    const frame = layer.querySelector('#sty-frame');
    layer.querySelector('#sty-close').onclick = close;

    const srcImg = await loadImageSafe(imageSrc);
    if (!srcImg) {
      window.OMToast?.('COULD NOT LOAD ART IMAGE FOR STYLIZING');
      close();
      return;
    }

    let raf = 0;
    const redraw = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!layer) return;
        renderDropMixArt(srcImg, cvs, state);
        const curPre = PRESETS.find(p => p.id === state.preset);
        badge.textContent = state.showOriginal ? 'ORIGINAL COVER' : `${curPre ? curPre.name : 'STYLIZED'} · ${state.cardType.toUpperCase()}`;
        frame.style.setProperty('--sc', (CARD_PALETTES[state.cardType] || CARD_PALETTES.Lead).frame);
      });
    };

    layer.querySelectorAll('[data-ty]').forEach(btn => {
      btn.onclick = () => {
        state.cardType = btn.dataset.ty;
        layer.querySelectorAll('[data-ty]').forEach(x => x.classList.toggle('on', x === btn));
        redraw();
      };
    });

    layer.querySelectorAll('[data-pre]').forEach(btn => {
      btn.onclick = () => {
        const p = PRESETS.find(x => x.id === btn.dataset.pre);
        if (!p) return;
        state.preset = p.id;
        state.ink = p.ink;
        state.paint = p.paint;
        state.colorMatch = p.colorMatch;
        layer.querySelector('#sty-s-ink').value = String(p.ink);
        layer.querySelector('#sty-s-paint').value = String(p.paint);
        layer.querySelector('#sty-s-col').value = String(p.colorMatch);
        layer.querySelector('#sty-v-ink').textContent = p.ink + '%';
        layer.querySelector('#sty-v-paint').textContent = p.paint + '%';
        layer.querySelector('#sty-v-col').textContent = p.colorMatch + '%';
        layer.querySelectorAll('[data-pre]').forEach(x => x.classList.toggle('on', x === btn));
        redraw();
      };
    });

    const bindSlider = (id, vid, key) => {
      const inp = layer.querySelector(id);
      const val = layer.querySelector(vid);
      inp.oninput = () => {
        state[key] = Number(inp.value);
        val.textContent = state[key] + '%';
        redraw();
      };
    };
    bindSlider('#sty-s-ink', '#sty-v-ink', 'ink');
    bindSlider('#sty-s-paint', '#sty-v-paint', 'paint');
    bindSlider('#sty-s-col', '#sty-v-col', 'colorMatch');

    const holdBtn = layer.querySelector('#sty-hold');
    const setOrig = on => { state.showOriginal = on; holdBtn.classList.toggle('on', on); redraw(); };
    holdBtn.onpointerdown = () => setOrig(true);
    holdBtn.onpointerup = () => setOrig(false);
    holdBtn.onpointerleave = () => { if (state.showOriginal) setOrig(false); };
    holdBtn.onpointercancel = () => { if (state.showOriginal) setOrig(false); };

    layer.querySelector('#sty-apply').onclick = () => {
      state.showOriginal = false;
      renderDropMixArt(srcImg, cvs, state);
      const dataUrl = cvs.toDataURL('image/png');
      if (typeof onApply === 'function') onApply(dataUrl);
      close();
    };

    redraw();
  }

  window.OMArtStylizer = { open, close, isOpen: () => !!layer };
})();
