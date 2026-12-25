// OpenMix — Playable Custom DropMix Card Printer (Authentic 63x88mm @ 300 DPI = 744x1039px)
// Renders crisp print-ready Front, NTAG215 Sticker Back Guide, or 2-up Front+Back print sheet PNGs!
(() => {
  const CARD_W = 744;  // 63mm at 300 DPI
  const CARD_H = 1039; // 88mm at 300 DPI
  const BLEED = 36;    // ~3mm print bleed

  const TYPE_COLORS = {
    Lead: { c1: '#FFF100', c2: '#FFB800', text: '#000', label: 'LEAD' },
    Loop: { c1: '#EB0C6D', c2: '#FF4593', text: '#fff', label: 'LOOP' },
    Beat: { c1: '#00BFF3', c2: '#2996FF', text: '#000', label: 'BEAT' },
    Bass: { c1: '#50B048', c2: '#7CE35F', text: '#000', label: 'BASS' },
    Fx:   { c1: '#C64BFF', c2: '#8B3DFF', text: '#fff', label: 'FX'   },
    Wild: { c1: '#FFF100', c2: '#00BFF3', text: '#000', label: 'WILD', wild: true },
  };

  let layer = null;
  let curCard = null;
  let opts = { bleed: true, side: 'front' }; // 'front' | 'back' | 'pair'

  function ensureStyle() {
    if (document.getElementById('om-cp-style')) return;
    const s = document.createElement('style');
    s.id = 'om-cp-style';
    s.textContent = `
      #om-cp-layer{position:fixed;inset:0;z-index:9620;background:rgba(4,5,12,.92);color:#fff;
        font-family:var(--o-avenir,system-ui,sans-serif);display:flex;flex-direction:column;backdrop-filter:blur(10px)}
      #om-cp-layer .cp-hd{display:flex;align-items:center;gap:10px;padding:12px 18px;background:#11131d;border-bottom:1px solid #ffffff1e;flex-wrap:wrap}
      #om-cp-layer .cp-hd b{font:900 16px/1 inherit;letter-spacing:.14em;flex:1;min-width:180px}
      #om-cp-layer .cp-btn{padding:8px 14px;border-radius:999px;border:1.5px solid #ffffff38;background:#1b1e2c;color:#fff;
        font:900 11.5px/1 inherit;letter-spacing:.1em;cursor:pointer}
      #om-cp-layer .cp-btn:active{transform:scale(.95)}
      #om-cp-layer .cp-btn.pri{background:#fff;color:#000;border-color:#fff}
      #om-cp-layer .cp-btn.on{border-color:#00E5FF;color:#00E5FF;background:rgba(0,229,255,.12)}
      #om-cp-layer .cp-body{flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px;overflow:auto}
      #om-cp-layer .cp-stage{display:flex;align-items:center;justify-content:center;max-height:66vh;max-width:94vw}
      #om-cp-layer canvas{max-height:64vh;max-width:92vw;width:auto;height:auto;border-radius:14px;box-shadow:0 22px 60px rgba(0,0,0,.85);background:#000}
      #om-cp-layer .cp-opts{display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}
      #om-cp-layer .cp-tip{font:600 12px/1.35 inherit;color:#a2acc4;text-align:center;max-width:640px}
    `;
    document.head.appendChild(s);
  }

  function loadImg(url) {
    return new Promise(resolve => {
      if (!url) { resolve(null); return; }
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = url;
    });
  }

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawDotGrid(ctx, x, y, w, h, spacing, alpha) {
    ctx.save();
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    for (let gy = y + spacing / 2; gy < y + h; gy += spacing) {
      for (let gx = x + spacing / 2; gx < x + w; gx += spacing) {
        ctx.fillRect(gx - 1.5, gy - 1.5, 3, 3);
      }
    }
    ctx.restore();
  }

  function drawCropMarks(ctx, x, y, w, h) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 2;
    const len = 22, gap = 8;
    const corners = [
      [x, y, -1, -1], [x + w, y, 1, -1],
      [x, y + h, -1, 1], [x + w, y + h, 1, 1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * gap, cy); ctx.lineTo(cx + dx * (gap + len), cy);
      ctx.moveTo(cx, cy + dy * gap); ctx.lineTo(cx, cy + dy * (gap + len));
      ctx.stroke();
    }
    ctx.restore();
  }

  function wrapLines(ctx, text, maxW, maxLines) {
    const words = String(text || '').toUpperCase().split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? cur + ' ' + w : w;
      if (ctx.measureText(test).width <= maxW || !cur) {
        cur = test;
      } else {
        lines.push(cur);
        cur = w;
        if (lines.length >= maxLines - 1) break;
      }
    }
    if (cur) lines.push(cur);
    return lines.slice(0, maxLines);
  }

  async function drawFront(ctx, ox, oy, card) {
    const tc = TYPE_COLORS[card.type] || TYPE_COLORS.Lead;
    const W = CARD_W, H = CARD_H;

    ctx.save();
    ctx.translate(ox, oy);

    // Card shell
    rr(ctx, 0, 0, W, H, 38);
    ctx.fillStyle = '#0D0E14';
    ctx.fill();
    ctx.save();
    ctx.clip();
    drawDotGrid(ctx, 0, 0, W, H, 18, 0.06);

    // Subtle colored corner glow
    const topGlow = ctx.createRadialGradient(W * 0.5, 160, 40, W * 0.5, 360, 520);
    topGlow.addColorStop(0, tc.wild ? 'rgba(0,191,243,0.22)' : tc.c1 + '30');
    topGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // Outer authentic DropMix border stroke (4-color gradient for Wild!)
    let borderStroke = tc.c1;
    if (tc.wild) {
      const wg = ctx.createLinearGradient(0, 0, W, H);
      wg.addColorStop(0.0, '#FFF100');
      wg.addColorStop(0.33, '#EB0C6D');
      wg.addColorStop(0.66, '#00BFF3');
      wg.addColorStop(1.0, '#50B048');
      borderStroke = wg;
    }
    rr(ctx, 14, 14, W - 28, H - 28, 28);
    ctx.lineWidth = 10;
    ctx.strokeStyle = borderStroke;
    ctx.stroke();

    // Header Row: Type Pill + Power Bars (top-left) | Pack Icon (top-right)
    const pillX = 44, pillY = 44;
    rr(ctx, pillX, pillY, 156, 52, 12);
    ctx.fillStyle = borderStroke;
    ctx.fill();
    ctx.fillStyle = tc.text;
    ctx.font = '900 28px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tc.label, pillX + 78, pillY + 27);

    // Power level pips (1..3)
    const power = Math.max(1, Math.min(3, Number(card.power) || 2));
    for (let i = 0; i < 3; i++) {
      const px = pillX + 174 + i * 32;
      const lit = i < power;
      rr(ctx, px, pillY + 6, 22, 40, 5);
      ctx.fillStyle = lit ? borderStroke : 'rgba(255,255,255,0.16)';
      ctx.fill();
    }

    // Instrument icons (top-right)
    const insts = Array.isArray(card.instruments) ? card.instruments : (card.inst ? [card.inst] : []);
    let ix = W - 46;
    if (card.icon) {
      const pkImg = await loadImg('/ui/i_' + encodeURIComponent(card.icon));
      if (pkImg) {
        ctx.save();
        rr(ctx, ix - 54, pillY - 2, 54, 54, 12);
        ctx.fillStyle = 'rgba(255,255,255,0.1)';
        ctx.fill();
        ctx.drawImage(pkImg, ix - 49, pillY + 3, 44, 44);
        ctx.restore();
        ix -= 66;
      }
    }
    for (const inst of insts.slice(0, 3)) {
      const im = await loadImg('/ui/icon_' + encodeURIComponent(String(inst).toLowerCase()));
      if (im) {
        ctx.drawImage(im, ix - 44, pillY + 4, 40, 40);
        ix -= 50;
      }
    }

    // Center High-Res Square Card Art (632x632)
    const artSz = 632;
    const artX = (W - artSz) / 2;
    const artY = 122;
    let artImg = null;
    if (card.artUrl) artImg = await loadImg(card.artUrl);
    if (!artImg && card.image) {
      artImg = await loadImg('/art_hd/' + encodeURIComponent(card.image)) || await loadImg('/art/' + encodeURIComponent(card.image));
    }

    ctx.save();
    rr(ctx, artX, artY, artSz, artSz, 22);
    ctx.fillStyle = '#05060b';
    ctx.fill();
    ctx.clip();
    if (artImg) {
      // Center-crop cover
      const s = Math.min(artImg.naturalWidth || artImg.width, artImg.naturalHeight || artImg.height);
      const sx = ((artImg.naturalWidth || artImg.width) - s) / 2;
      const sy = ((artImg.naturalHeight || artImg.height) - s) / 2;
      ctx.drawImage(artImg, sx, sy, s, s, artX, artY, artSz, artSz);
    } else {
      ctx.fillStyle = '#181b28';
      ctx.fillRect(artX, artY, artSz, artSz);
      ctx.fillStyle = '#ffffff44';
      ctx.font = '900 54px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('OPENMIX', W / 2, artY + artSz / 2);
    }
    ctx.restore();

    // Glowing inner art frame
    rr(ctx, artX, artY, artSz, artSz, 22);
    ctx.lineWidth = 6;
    ctx.strokeStyle = borderStroke;
    ctx.stroke();

    // Bottom Typography Title Plate
    const plateY = artY + artSz + 24;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 44px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    const titleLines = wrapLines(ctx, card.name || 'CUSTOM TRACK', W - 112, 2);
    titleLines.forEach((ln, idx) => ctx.fillText(ln, 56, plateY + idx * 48));

    const artistY = plateY + titleLines.length * 48 + 8;
    ctx.fillStyle = '#CBD3E6';
    ctx.font = '700 28px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(String(card.artist || 'CUSTOM ARTIST').toUpperCase().slice(0, 34), 56, artistY);

    // Bottom colored divider + BPM/Key/Serial footer
    const footY = H - 78;
    ctx.fillStyle = borderStroke;
    ctx.fillRect(56, footY - 14, W - 112, 4);

    ctx.font = '800 20px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#9BA6C2';
    ctx.textAlign = 'left';
    const bpmTxt = card.bpm ? `${Math.round(card.bpm)} BPM` : '120 BPM';
    const keyTxt = card.key && card.key !== 'None' ? ` · ${String(card.key).toUpperCase()} ${(card.mode || '').toUpperCase()}` : '';
    ctx.fillText(`${bpmTxt}${keyTxt}`, 56, footY);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFFCC';
    ctx.fillText(card.serial || (card.isCustom ? 'OPENMIX CUSTOM' : (card.cid || 'OPENMIX').toUpperCase()), W - 56, footY);

    ctx.restore();
  }

  function drawBack(ctx, ox, oy) {
    const W = CARD_W, H = CARD_H;
    ctx.save();
    ctx.translate(ox, oy);

    rr(ctx, 0, 0, W, H, 38);
    ctx.fillStyle = '#0B0C12';
    ctx.fill();
    ctx.save();
    ctx.clip();
    drawDotGrid(ctx, 0, 0, W, H, 20, 0.08);
    ctx.restore();

    const wg = ctx.createLinearGradient(0, 0, W, H);
    wg.addColorStop(0.0, '#FFF100');
    wg.addColorStop(0.33, '#EB0C6D');
    wg.addColorStop(0.66, '#00BFF3');
    wg.addColorStop(1.0, '#50B048');
    rr(ctx, 18, 18, W - 36, H - 36, 28);
    ctx.lineWidth = 10;
    ctx.strokeStyle = wg;
    ctx.stroke();

    // Wordmark at top & mirrored at bottom
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 58px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('OPENMIX', W / 2, 175);
    ctx.fillStyle = wg;
    ctx.fillRect(W / 2 - 140, 218, 280, 7);

    // Exact 25mm NTAG215 Sticker placement ring right in the center (25mm @ 300 DPI = 295px diameter -> r = 148)
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 148, 0, Math.PI * 2);
    ctx.setLineDash([14, 10]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,229,255,0.75)';
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(0,229,255,0.08)';
    ctx.fill();

    ctx.fillStyle = '#00E5FF';
    ctx.font = '900 24px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('25mm NTAG215', W / 2, H / 2 - 18);
    ctx.fillStyle = '#FFFFFFCC';
    ctx.font = '700 19px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('NFC STICKER ZONE', W / 2, H / 2 + 18);
    ctx.restore();

    ctx.fillStyle = '#9BA6C2';
    ctx.font = '800 20px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('63 × 88 mm · TAP TO PIXEL FOLD NFC', W / 2, H - 110);

    ctx.restore();
  }

  async function renderPreview() {
    if (!layer || !curCard) return;
    const cvs = layer.querySelector('#cp-cvs');
    if (!cvs) return;
    const pad = opts.bleed ? BLEED : 0;

    if (opts.side === 'pair') {
      const gap = 48;
      cvs.width = CARD_W * 2 + gap + pad * 2;
      cvs.height = CARD_H + pad * 2;
      const ctx = cvs.getContext('2d');
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, cvs.width, cvs.height);
      await drawFront(ctx, pad, pad, curCard);
      drawBack(ctx, pad + CARD_W + gap, pad);
      if (opts.bleed) {
        drawCropMarks(ctx, pad, pad, CARD_W, CARD_H);
        drawCropMarks(ctx, pad + CARD_W + gap, pad, CARD_W, CARD_H);
      }
    } else {
      cvs.width = CARD_W + pad * 2;
      cvs.height = CARD_H + pad * 2;
      const ctx = cvs.getContext('2d');
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, cvs.width, cvs.height);
      if (opts.side === 'back') drawBack(ctx, pad, pad);
      else await drawFront(ctx, pad, pad, curCard);
      if (opts.bleed) drawCropMarks(ctx, pad, pad, CARD_W, CARD_H);
    }

    layer.querySelectorAll('[data-cp-side]').forEach(b => b.classList.toggle('on', b.dataset.cpSide === opts.side));
    const bl = layer.querySelector('#cp-bleed');
    if (bl) bl.classList.toggle('on', opts.bleed);
  }

  function downloadPng() {
    const cvs = layer && layer.querySelector('#cp-cvs');
    if (!cvs || !curCard) return;
    const safe = String(curCard.name || 'openmix_card').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '').toLowerCase();
    const fname = `OpenMix_Card_${safe}_${opts.side}_63x88mm_300dpi.png`;
    try {
      const a = document.createElement('a');
      a.download = fname;
      a.href = cvs.toDataURL('image/png');
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.OMToast?.('🖨️ SAVED PRINT-READY PNG (63×88mm 300 DPI)');
    } catch {
      window.OMToast?.('COULD NOT EXPORT PNG');
    }
  }

  function close() {
    if (layer) { layer.remove(); layer = null; }
  }

  let pickerLayer = null;
  let pickerCards = null;
  let pickerQuery = '';

  function closePicker() {
    if (pickerLayer) { pickerLayer.remove(); pickerLayer = null; }
  }

  function openPicker() {
    ensureStyle();
    if (!document.getElementById('om-cpp-style')) {
      const s = document.createElement('style');
      s.id = 'om-cpp-style';
      s.textContent = `
        #om-cp-picker{position:fixed;inset:0;z-index:9615;background:#070910;color:#fff;font-family:var(--o-avenir,system-ui,sans-serif);
          display:flex;flex-direction:column;overflow:hidden}
        #om-cp-picker .cpp-hd{display:flex;align-items:center;gap:10px;padding:12px 16px;background:#111420;border-bottom:1px solid #ffffff1c;flex-wrap:wrap}
        #om-cp-picker .cpp-hd b{font:900 16px/1 inherit;letter-spacing:.14em;flex:1}
        #om-cp-picker .cpp-btn{padding:8px 14px;border-radius:999px;border:1.5px solid #ffffff38;background:#1b1e2c;color:#fff;
          font:900 11.5px/1 inherit;letter-spacing:.1em;cursor:pointer}
        #om-cp-picker .cpp-bar{padding:12px 16px 6px}
        #om-cp-picker input{width:100%;padding:11px 14px;border-radius:12px;border:1.5px solid #ffffff28;background:#0d1018;color:#fff;
          font:600 14px/1.2 inherit;outline:none;box-sizing:border-box}
        #om-cp-picker .cpp-grid{flex:1;min-height:0;overflow-y:auto;padding:10px 16px 20px;display:grid;
          grid-template-columns:repeat(auto-fill,minmax(136px,1fr));gap:10px;align-content:start}
        #om-cp-picker .cpp-card{background:#121522;border:1.5px solid #ffffff1c;border-radius:11px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column}
        #om-cp-picker .cpp-card:active{transform:scale(.96)}
        #om-cp-picker .cpp-card img{width:100%;aspect-ratio:1/1;object-fit:cover;display:block;background:#000}
        #om-cp-picker .cpp-card .bar{height:4px}
        #om-cp-picker .cpp-card .cm{padding:6px 8px}
        #om-cp-picker .cpp-card .cm b{display:block;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        #om-cp-picker .cpp-card .cm span{display:block;font-size:10px;color:#9aa4bc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      `;
      document.head.appendChild(s);
    }
    closePicker();
    pickerLayer = document.createElement('div');
    pickerLayer.id = 'om-cp-picker';
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    const drawList = () => {
      if (!pickerLayer) return;
      const g = pickerLayer.querySelector('#cpp-grid');
      if (!g) return;
      if (!pickerCards) { g.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:#9aa4bc;padding:28px">Loading 440 cards…</div>'; return; }
      const q = pickerQuery.trim().toLowerCase();
      const list = pickerCards.filter(c => !q || (c.name || '').toLowerCase().includes(q) || (c.artist || '').toLowerCase().includes(q) || (c.type || '').toLowerCase().includes(q) || (c.deck || '').toLowerCase().includes(q));
      g.innerHTML = list.slice(0, 120).map(c => {
        const tc = TYPE_COLORS[c.type] || TYPE_COLORS.Lead;
        const barBg = tc.wild ? 'linear-gradient(90deg,#FFF100,#EB0C6D,#00BFF3,#50B048)' : tc.c1;
        return `<div class="cpp-card" data-cpcid="${esc(c.cid)}">
          <img src="/art/${encodeURIComponent(c.image || '')}" loading="lazy" alt="">
          <div class="bar" style="background:${barBg}"></div>
          <div class="cm"><b>${esc(c.name)}</b><span>${esc(c.artist)}</span></div>
        </div>`;
      }).join('') + (list.length > 120 ? `<div style="grid-column:1/-1;text-align:center;color:#8f9ab4;padding:10px;font-size:12px">Showing 120 of ${list.length} — type to search</div>` : '');
      g.querySelectorAll('[data-cpcid]').forEach(el => {
        el.onclick = () => {
          const card = pickerCards.find(x => x.cid === el.dataset.cpcid);
          if (card) open(card);
        };
      });
    };

    pickerLayer.innerHTML = `
      <div class="cpp-hd">
        <b>🖨️ CARD PRINTER · PICK ANY CARD (63×88mm)</b>
        <button class="cpp-btn" id="cpp-close">✕ CLOSE</button>
      </div>
      <div class="cpp-bar"><input id="cpp-q" type="search" placeholder="Search 440 songs, artists, packs, Wild, Lead, Beat…" value="${esc(pickerQuery)}"></div>
      <div class="cpp-grid" id="cpp-grid"></div>`;
    document.body.appendChild(pickerLayer);
    pickerLayer.querySelector('#cpp-close').onclick = closePicker;
    pickerLayer.querySelector('#cpp-q').oninput = ev => { pickerQuery = ev.target.value; drawList(); };

    if (!pickerCards) {
      drawList();
      fetch('/api/cards').then(r => r.json()).then(d => { pickerCards = Array.isArray(d) ? d : []; drawList(); }).catch(() => {});
    } else {
      drawList();
    }
  }

  function open(card) {
    if (!card) return;
    curCard = Object.assign({}, card);
    ensureStyle();
    close();

    const isMobile = !(window.OMSettings && window.OMSettings()?.isDesktop);
    layer = document.createElement('div');
    layer.id = 'om-cp-layer';
    layer.innerHTML = `
      <div class="cp-hd">
        <b>🖨️ CUSTOM CARD PRINTER · 63×88mm (300 DPI)</b>
        ${isMobile && window.OMPhoneNfc ? `<button class="cp-btn on" id="cp-nfc">📡 WRITE / BIND NFC</button>` : ''}
        <button class="cp-btn pri" id="cp-dl">⬇ DOWNLOAD PNG</button>
        <button class="cp-btn" id="cp-close">✕ CLOSE</button>
      </div>
      <div class="cp-body">
        <div class="cp-stage"><canvas id="cp-cvs"></canvas></div>
        <div class="cp-opts">
          <button class="cp-btn on" data-cp-side="front">CARD FRONT</button>
          <button class="cp-btn" data-cp-side="back">NFC BACK GUIDE</button>
          <button class="cp-btn" data-cp-side="pair">FRONT + BACK SHEET</button>
          <button class="cp-btn on" id="cp-bleed">✂️ CROP MARKS</button>
        </div>
        <div class="cp-tip">Print at 100% scale (300 DPI) for exact official DropMix card dimensions (63 × 88 mm). Stick a 25mm NTAG215 sticker inside the back target circle to tap &amp; play directly on your Pixel Fold!</div>
      </div>`;
    document.body.appendChild(layer);

    layer.querySelector('#cp-close').onclick = close;
    layer.querySelector('#cp-dl').onclick = downloadPng;
    const nfcBtn = layer.querySelector('#cp-nfc');
    if (nfcBtn) nfcBtn.onclick = () => { close(); closePicker(); window.OMPhoneNfc?.openForCard?.(curCard); };
    layer.querySelectorAll('[data-cp-side]').forEach(b => {
      b.onclick = () => { opts.side = b.dataset.cpSide; renderPreview(); };
    });
    layer.querySelector('#cp-bleed').onclick = () => { opts.bleed = !opts.bleed; renderPreview(); };

    renderPreview();
  }

  window.OMCardPrinter = { open, close, openPicker, closePicker, isOpen: () => !!(layer || pickerLayer) };
})();
