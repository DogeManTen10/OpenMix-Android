// OpenMix — DropMix Comic-Art Stylizer Engine
// Converts any album cover or photo into authentic DropMix comic/vector poster art:
//   • Edge-preserving cel-shading (smooth painterly color regions)
//   • Sobel bold ink outlines with adaptive edge thickening
//   • Angled 45° Ben-Day comic halftone dots in shadows/midtones
//   • Vibrant DropMix poster color grading & card-type palette modes
(() => {
  const SIZE = 720;
  const TYPE_RGB = {
    Lead: [255, 241, 0],
    Loop: [235, 12, 109],
    Beat: [0, 191, 243],
    Bass: [80, 176, 72],
    Wild: [255, 70, 170],
    Fx:   [235, 245, 255],
  };

  const PRESETS = [
    { id: 'comic',     name: 'DROPMIX COMIC',  ink: 72, halftone: 48, pop: 76, bands: 5, desc: 'Bold ink lines, cel-shaded pop colors & comic halftone' },
    { id: 'vector',    name: 'CLEAN VECTOR',   ink: 55, halftone: 0,  pop: 82, bands: 5, desc: 'Crisp flat vector poster illustration, zero halftone' },
    { id: 'neon',      name: 'NEON POSTER',    ink: 78, halftone: 42, pop: 92, bands: 4, desc: 'Electric cyan/magenta/yellow DropMix festival palette' },
    { id: 'risograph', name: 'RISOGRAPH',      ink: 44, halftone: 72, pop: 70, bands: 4, desc: 'Retro screen-print halftone ink & warm comic shadows' },
    { id: 'cardtint',  name: 'CARD PALETTE',   ink: 74, halftone: 46, pop: 80, bands: 4, desc: 'Color-graded to match this card type’s neon signature' },
    { id: 'inkpop',    name: 'INK + ACCENT',   ink: 88, halftone: 62, pop: 85, bands: 3, desc: 'Graphic novel black/white ink with vivid card-color pop' },
  ];

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;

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

      #om-sty-layer .sty-main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(260px,1.15fr) minmax(290px,420px);gap:18px;padding:16px 20px;overflow:auto;align-items:center}
      @media (max-width:820px){#om-sty-layer .sty-main{grid-template-columns:1fr;padding:12px}}
      #om-sty-layer .sty-stage{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px}
      #om-sty-layer .sty-frame{position:relative;width:min(460px,78vw,58vh);aspect-ratio:1/1;border-radius:18px;overflow:hidden;
        border:3px solid var(--sc,#FFF100);box-shadow:0 24px 64px rgba(0,0,0,.9),0 0 36px -10px var(--sc,#FFF100);background:#0a0b12}
      #om-sty-layer .sty-frame canvas{width:100%;height:100%;display:block}
      #om-sty-layer .sty-badge{position:absolute;top:10px;left:10px;padding:4px 10px;border-radius:999px;background:rgba(6,8,14,.84);
        border:1px solid #ffffff33;font:900 10px/1 inherit;letter-spacing:.12em;color:#fff;pointer-events:none}

      #om-sty-layer .sty-panel{background:#111423;border:1.5px solid #ffffff1c;border-radius:18px;padding:16px 18px;display:flex;flex-direction:column;gap:14px}
      #om-sty-layer .sty-sec{font:900 10.5px/1 inherit;letter-spacing:.16em;color:#93a1c2;text-transform:uppercase}
      #om-sty-layer .sty-presets{display:grid;grid-template-columns:1fr 1fr;gap:8px}
      #om-sty-layer .sty-pre{padding:10px 11px;border-radius:12px;border:1.5px solid #ffffff20;background:#0a0d17;color:#dbe2f5;
        text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:3px}
      #om-sty-layer .sty-pre b{font:900 11px/1.1 inherit;letter-spacing:.1em}
      #om-sty-layer .sty-pre small{font:600 9.5px/1.25 inherit;color:#8e9ab8}
      #om-sty-layer .sty-pre.on{border-color:#FFF100;background:rgba(255,241,0,.11);color:#fff;box-shadow:0 0 18px -6px #FFF100}
      #om-sty-layer .sty-pre.on b{color:#FFF100}

      #om-sty-layer .sty-sl{display:flex;flex-direction:column;gap:5px}
      #om-sty-layer .sty-sl .row{display:flex;justify-content:space-between;font:800 11px/1 inherit;letter-spacing:.12em;color:#cfd6ea}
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
        // Fallback direct load if proxy unavailable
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

  // Fast 3x3 edge-preserving bilateral smooth pass (flattens photo grain into clean cel-shaded regions!)
  function bilateralPass(src, dst, w, h, sigmaColor) {
    const inv2s = 1 / (2 * sigmaColor * sigmaColor);
    for (let y = 0; y < h; y++) {
      const y0 = y > 0 ? y - 1 : 0;
      const y2 = y < h - 1 ? y + 1 : h - 1;
      for (let x = 0; x < w; x++) {
        const x0 = x > 0 ? x - 1 : 0;
        const x2 = x < w - 1 ? x + 1 : w - 1;
        const ci = (y * w + x) * 4;
        const cr = src[ci], cg = src[ci + 1], cb = src[ci + 2];
        let sr = cr * 1.4, sg = cg * 1.4, sb = cb * 1.4, ws = 1.4;
        const coords = [
          (y0 * w + x0) * 4, (y0 * w + x) * 4, (y0 * w + x2) * 4,
          (y * w + x0) * 4,                    (y * w + x2) * 4,
          (y2 * w + x0) * 4, (y2 * w + x) * 4, (y2 * w + x2) * 4,
        ];
        for (let k = 0; k < 8; k++) {
          const ni = coords[k];
          const dr = src[ni] - cr, dg = src[ni + 1] - cg, db = src[ni + 2] - cb;
          const dist2 = dr * dr + dg * dg + db * db;
          const wt = Math.exp(-dist2 * inv2s);
          sr += src[ni] * wt;
          sg += src[ni + 1] * wt;
          sb += src[ni + 2] * wt;
          ws += wt;
        }
        dst[ci] = sr / ws;
        dst[ci + 1] = sg / ws;
        dst[ci + 2] = sb / ws;
        dst[ci + 3] = 255;
      }
    }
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

  function lerp3(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  // Core DropMix Comic-Art Stylizer renderer onto a square canvas
  function renderStylized(srcImg, outCanvas, cfg) {
    const W = outCanvas.width = SIZE;
    const H = outCanvas.height = SIZE;
    const ctx = outCanvas.getContext('2d', { willReadFrequently: true });

    // Center-crop cover draw
    const iw = srcImg.naturalWidth || srcImg.width || 1;
    const ih = srcImg.naturalHeight || srcImg.height || 1;
    const sc = Math.max(W / iw, H / ih);
    const dw = iw * sc, dh = ih * sc;
    ctx.drawImage(srcImg, (W - dw) / 2, (H - dh) / 2, dw, dh);

    if (cfg.showOriginal) return;

    // Work on 360x360 for ultra-fast smooth cel-shading & edge detection, then crisp-upscale & overlay 720p halftone!
    const SW = 360, SH = 360;
    const small = document.createElement('canvas');
    small.width = SW; small.height = SH;
    const sctx = small.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(outCanvas, 0, 0, SW, SH);

    const imgData = sctx.getImageData(0, 0, SW, SH);
    let bufA = new Float32Array(imgData.data.length);
    let bufB = new Float32Array(imgData.data.length);
    for (let i = 0; i < imgData.data.length; i++) bufA[i] = imgData.data[i];

    // 3 edge-preserving bilateral passes -> genuine flat comic cel regions!
    const sigma = cfg.preset === 'vector' ? 42 : 34;
    bilateralPass(bufA, bufB, SW, SH, sigma);
    bilateralPass(bufB, bufA, SW, SH, sigma * 0.9);
    bilateralPass(bufA, bufB, SW, SH, sigma * 0.8);
    const smooth = bufB;

    // Compute luminance for Sobel comic ink edge detection
    const lum = new Float32Array(SW * SH);
    for (let i = 0, p = 0; i < lum.length; i++, p += 4)
      lum[i] = 0.299 * smooth[p] + 0.587 * smooth[p + 1] + 0.114 * smooth[p + 2];

    const edge = new Float32Array(SW * SH);
    for (let y = 1; y < SH - 1; y++) {
      for (let x = 1; x < SW - 1; x++) {
        const idx = y * SW + x;
        const tl = lum[idx - SW - 1], tc = lum[idx - SW], tr = lum[idx - SW + 1];
        const ml = lum[idx - 1],                          mr = lum[idx + 1];
        const bl = lum[idx + SW - 1], bc = lum[idx + SW], br = lum[idx + SW + 1];
        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        edge[idx] = Math.hypot(gx, gy);
      }
    }

    // Slight 3x3 max dilation on edges for bold DropMix comic-ink line weight
    const boldEdge = new Float32Array(SW * SH);
    const inkAmt = clamp((cfg.ink ?? 70) / 100, 0, 1);
    const thresh = 76 - inkAmt * 34; // lower threshold = bolder ink outlines
    for (let y = 1; y < SH - 1; y++) {
      for (let x = 1; x < SW - 1; x++) {
        const idx = y * SW + x;
        const m = Math.max(edge[idx], edge[idx - 1] * 0.72, edge[idx + 1] * 0.72, edge[idx - SW] * 0.72, edge[idx + SW] * 0.72);
        const norm = clamp((m - thresh) / 48, 0, 1);
        boldEdge[idx] = norm * norm;
      }
    }

    // Color grading + cel-shading posterization per preset
    const popAmt = clamp((cfg.pop ?? 75) / 100, 0, 1);
    const bands = cfg.bands || 5;
    const accent = TYPE_RGB[cfg.cardType] || TYPE_RGB.Lead;
    const out = imgData.data;

    for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
      let r = smooth[p], g = smooth[p + 1], b = smooth[p + 2];
      let [h, s, l] = rgbToHsl(r, g, b);

      // Contrast S-curve & smooth cel-band quantization on lightness
      l = clamp((l - 0.5) * (1.1 + popAmt * 0.35) + 0.5, 0, 1);
      const qStep = 1 / bands;
      const qL = Math.floor(l * bands + 0.35) * qStep;
      const celMix = cfg.preset === 'vector' ? 0.76 : 0.62;
      l = clamp(l * (1 - celMix) + qL * celMix, 0.03, 0.97);

      if (cfg.preset === 'comic' || cfg.preset === 'vector') {
        s = clamp(s * (1.15 + popAmt * 0.65) + (s > 0.08 ? 0.08 : 0), 0, 1);
        [r, g, b] = hslToRgb(h, s, l);
        // Subtle warm comic highlight / cool shadow split
        if (l < 0.28) { r *= 0.92; g *= 0.94; b = Math.min(255, b * 1.12 + 12); }
        else if (l > 0.76) { r = Math.min(255, r * 1.05 + 8); g = Math.min(255, g * 1.03 + 4); }
      } else if (cfg.preset === 'neon') {
        // Electric DropMix festival palette (deep indigo shadow -> magenta/cyan mid -> electric yellow highlight)
        if (l < 0.22) [r, g, b] = lerp3([12, 10, 32], [118, 16, 130], l / 0.22);
        else if (l < 0.52) [r, g, b] = lerp3([118, 16, 130], h > 0.45 && h < 0.75 ? [0, 196, 245] : [235, 16, 114], (l - 0.22) / 0.30);
        else if (l < 0.80) [r, g, b] = lerp3([0, 205, 245], [255, 232, 42], (l - 0.52) / 0.28);
        else [r, g, b] = lerp3([255, 238, 88], [255, 255, 248], (l - 0.80) / 0.20);
        // Blend a touch of original vibrant hue so subjects remain recognizable
        const origRgb = hslToRgb(h, clamp(s * 1.6, 0, 1), l);
        [r, g, b] = lerp3([r, g, b], origRgb, 0.32);
      } else if (cfg.preset === 'risograph') {
        // Warm retro comic risograph (deep teal shadow -> coral/magenta mid -> cream highlight)
        s = clamp(s * (1.05 + popAmt * 0.45), 0, 0.92);
        const origRgb = hslToRgb(h, s, l);
        const riso = l < 0.32 ? lerp3([18, 32, 54], [222, 48, 106], l / 0.32)
          : l < 0.68 ? lerp3([222, 48, 106], [255, 178, 64], (l - 0.32) / 0.36)
          : lerp3([255, 198, 96], [252, 244, 224], (l - 0.68) / 0.32);
        [r, g, b] = lerp3(origRgb, riso, 0.48);
      } else if (cfg.preset === 'cardtint') {
        // Color-grade toward the card's signature DropMix neon color!
        const origRgb = hslToRgb(h, clamp(s * 1.45, 0, 1), l);
        const deep = [accent[0] * 0.14 + 8, accent[1] * 0.14 + 8, accent[2] * 0.18 + 14];
        const mid = accent;
        const hi = [Math.min(255, accent[0] * 0.45 + 165), Math.min(255, accent[1] * 0.45 + 165), Math.min(255, accent[2] * 0.45 + 165)];
        const graded = l < 0.48 ? lerp3(deep, mid, l / 0.48) : lerp3(mid, hi, (l - 0.48) / 0.52);
        [r, g, b] = lerp3(origRgb, graded, 0.42 + popAmt * 0.24);
      } else if (cfg.preset === 'inkpop') {
        // Bold comic B&W graphic novel + single vivid card-color pop on saturated/mid-bright areas!
        if (s > 0.30 && l > 0.22 && l < 0.82) {
          [r, g, b] = lerp3([accent[0] * 0.55, accent[1] * 0.55, accent[2] * 0.55], accent, clamp((l - 0.22) / 0.55, 0, 1));
        } else {
          const bw = l < 0.24 ? 14 : l < 0.56 ? 98 : l < 0.80 ? 205 : 246;
          r = g = b = bw;
        }
      }

      // Composite bold comic ink outlines (#090A10)
      const e = boldEdge[i] * inkAmt;
      if (e > 0.04) {
        const k = clamp(e * 1.25, 0, 0.96);
        r = r * (1 - k) + 9 * k;
        g = g * (1 - k) + 10 * k;
        b = b * (1 - k) + 16 * k;
      }

      out[p] = clamp(Math.round(r), 0, 255);
      out[p + 1] = clamp(Math.round(g), 0, 255);
      out[p + 2] = clamp(Math.round(b), 0, 255);
      out[p + 3] = 255;
    }
    sctx.putImageData(imgData, 0, 0);

    // Draw crisp cel-shaded result onto full 720x720 canvas
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, W, H);

    // 45° Ben-Day Comic Halftone Dot Screen (authentic printed DropMix illustration texture!)
    const htAmt = clamp((cfg.halftone ?? 45) / 100, 0, 1);
    if (htAmt > 0.03) {
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgba(12, 10, 24, ${(0.22 + htAmt * 0.36).toFixed(2)})`;
      const step = cfg.preset === 'risograph' ? 10 : 9;
      const maxR = (step * 0.44) * (0.45 + htAmt * 0.55);
      // Sample luminance on rotated grid so dots align at a genuine 45° comic printing angle
      const cos45 = 0.70710678, sin45 = 0.70710678;
      const cx = W * 0.5, cy = H * 0.5;
      const span = Math.ceil(W * 0.75);
      ctx.beginPath();
      for (let gy = -span; gy <= span; gy += step) {
        for (let gx = -span; gx <= span; gx += step) {
          const px = cx + gx * cos45 - gy * sin45;
          const py = cy + gx * sin45 + gy * cos45;
          if (px < 0 || py < 0 || px >= W || py >= H) continue;
          const sx = Math.min(SW - 1, Math.floor((px / W) * SW));
          const sy = Math.min(SH - 1, Math.floor((py / H) * SH));
          const lv = lum[sy * SW + sx] / 255;
          // Dots appear smoothly in midtones & shadows (avoiding muddying brightest highlights)
          if (lv < 0.78) {
            const rad = maxR * clamp((0.80 - lv) / 0.75, 0.12, 1);
            if (rad > 0.7) {
              ctx.moveTo(px + rad, py);
              ctx.arc(px, py, rad, 0, Math.PI * 2);
            }
          }
        }
      }
      ctx.fill();
      ctx.restore();
    }

    // Subtle crisp DropMix poster rim vignette so artwork pops inside card frames
    const vig = ctx.createRadialGradient(W * 0.5, H * 0.48, W * 0.32, W * 0.5, H * 0.5, W * 0.74);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(6,8,16,0.28)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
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

    const tcCol = ({ Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Wild: '#FFFFFF' })[cardType] || '#FFF100';
    const state = { preset: 'comic', ink: 72, halftone: 48, pop: 76, bands: 5, cardType, showOriginal: false };

    layer = document.createElement('div');
    layer.id = 'om-sty-layer';
    layer.innerHTML = `
      <div class="sty-hd">
        <b>🎨 DROPMIX COMIC-ART STYLIZER</b>
        <button class="sty-btn" id="sty-hold">👁 HOLD FOR ORIGINAL</button>
        <button class="sty-btn pri" id="sty-apply">✨ APPLY STYLIZED ART</button>
        <button class="sty-btn" id="sty-close">✕ CLOSE</button>
      </div>
      <div class="sty-main">
        <div class="sty-stage">
          <div class="sty-frame" style="--sc:${tcCol}">
            <canvas id="sty-cvs"></canvas>
            <div class="sty-badge" id="sty-badge">DROPMIX COMIC</div>
          </div>
          <div style="font:700 11.5px/1.3 inherit;color:#93a1c2;text-align:center">720×720 high-res illustration · Ready for Freestyle, Saved Mixes &amp; 300 DPI Print</div>
        </div>
        <div class="sty-panel">
          <div class="sty-sec">ILLUSTRATION STYLE</div>
          <div class="sty-presets" id="sty-presets">
            ${PRESETS.map(p => `<button type="button" class="sty-pre${p.id === state.preset ? ' on' : ''}" data-pre="${p.id}"><b>${esc(p.name)}</b><small>${esc(p.desc)}</small></button>`).join('')}
          </div>
          <div class="sty-sec" style="margin-top:4px">FINE-TUNE</div>
          <div class="sty-sl">
            <div class="row"><span>INK OUTLINES</span><span id="sty-v-ink">${state.ink}%</span></div>
            <input id="sty-s-ink" type="range" min="0" max="100" value="${state.ink}">
          </div>
          <div class="sty-sl">
            <div class="row"><span>COMIC HALFTONE DOTS</span><span id="sty-v-ht">${state.halftone}%</span></div>
            <input id="sty-s-ht" type="range" min="0" max="100" value="${state.halftone}">
          </div>
          <div class="sty-sl">
            <div class="row"><span>COLOR POP &amp; CONTRAST</span><span id="sty-v-pop">${state.pop}%</span></div>
            <input id="sty-s-pop" type="range" min="0" max="100" value="${state.pop}">
          </div>
        </div>
      </div>`;
    document.body.appendChild(layer);

    const cvs = layer.querySelector('#sty-cvs');
    const badge = layer.querySelector('#sty-badge');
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
        renderStylized(srcImg, cvs, state);
        const curPre = PRESETS.find(p => p.id === state.preset);
        badge.textContent = state.showOriginal ? 'ORIGINAL COVER' : (curPre ? curPre.name : 'STYLIZED');
      });
    };

    layer.querySelectorAll('[data-pre]').forEach(btn => {
      btn.onclick = () => {
        const p = PRESETS.find(x => x.id === btn.dataset.pre);
        if (!p) return;
        state.preset = p.id;
        state.ink = p.ink;
        state.halftone = p.halftone;
        state.pop = p.pop;
        state.bands = p.bands;
        layer.querySelector('#sty-s-ink').value = String(p.ink);
        layer.querySelector('#sty-s-ht').value = String(p.halftone);
        layer.querySelector('#sty-s-pop').value = String(p.pop);
        layer.querySelector('#sty-v-ink').textContent = p.ink + '%';
        layer.querySelector('#sty-v-ht').textContent = p.halftone + '%';
        layer.querySelector('#sty-v-pop').textContent = p.pop + '%';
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
    bindSlider('#sty-s-ht', '#sty-v-ht', 'halftone');
    bindSlider('#sty-s-pop', '#sty-v-pop', 'pop');

    const holdBtn = layer.querySelector('#sty-hold');
    const setOrig = on => { state.showOriginal = on; holdBtn.classList.toggle('on', on); redraw(); };
    holdBtn.onpointerdown = () => setOrig(true);
    holdBtn.onpointerup = () => setOrig(false);
    holdBtn.onpointerleave = () => { if (state.showOriginal) setOrig(false); };
    holdBtn.onpointercancel = () => { if (state.showOriginal) setOrig(false); };

    layer.querySelector('#sty-apply').onclick = () => {
      state.showOriginal = false;
      renderStylized(srcImg, cvs, state);
      const dataUrl = cvs.toDataURL('image/png');
      if (typeof onApply === 'function') onApply(dataUrl);
      close();
    };

    redraw();
  }

  window.OMArtStylizer = { open, close, isOpen: () => !!layer };
})();
