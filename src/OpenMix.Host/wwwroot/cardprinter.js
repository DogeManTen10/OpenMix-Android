// OpenMix — Authentic DropMix Physical Card Printer (63x88mm @ 300 DPI = 744x1039px)
// Uses the official cut-corner glossy-black DropMix card layout + automatic import from Custom Remapped Cards!
(() => {
  const CARD_W = 744;  // 63mm at 300 DPI
  const CARD_H = 1039; // 88mm at 300 DPI
  const BLEED = 36;    // ~3mm print bleed

  const TYPE_COLORS = {
    Lead: { c1: '#FFF100', c2: '#FFD000', darkIcon: true,  label: 'LEAD' },
    Loop: { c1: '#EB0C6D', c2: '#FF368A', darkIcon: false, label: 'LOOP' },
    Beat: { c1: '#00BFF3', c2: '#1CA8FF', darkIcon: true,  label: 'BEAT' },
    Bass: { c1: '#50B048', c2: '#6BD45E', darkIcon: true,  label: 'BASS' },
    Fx:   { c1: '#9E52FF', c2: '#7A3BFF', darkIcon: false, label: 'FX'   },
    Wild: { c1: '#FFFFFF', c2: '#00BFF3', darkIcon: true,  label: 'WILD', wild: true },
  };
  const ALL_INSTRUMENTS = ['Vocal', 'Guitar', 'Synth', 'Drums', 'Horns', 'Strings', 'Sampler'];

  let layer = null;
  let curCard = null;
  let opts = { bleed: false, side: 'front' }; // 'front' | 'back' | 'pair'
  let pickerLayer = null;
  let pickerCards = null;
  let remappedCards = [];
  let pickerTab = 'remaps'; // 'remaps' | 'all'
  let pickerQuery = '';

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function ensureStyle() {
    if (document.getElementById('om-cp-style')) return;
    const s = document.createElement('style');
    s.id = 'om-cp-style';
    s.textContent = `
      #om-cp-layer{position:fixed;inset:0;z-index:9620;background:rgba(4,5,12,.94);color:#fff;
        font-family:var(--o-avenir,system-ui,sans-serif);display:flex;flex-direction:column;backdrop-filter:blur(10px)}
      #om-cp-layer .cp-hd{display:flex;align-items:center;gap:8px;padding:10px 16px;background:#11131d;border-bottom:1px solid #ffffff1e;flex-wrap:wrap}
      #om-cp-layer .cp-hd b{font:900 15px/1 inherit;letter-spacing:.14em;flex:1;min-width:160px}
      #om-cp-layer .cp-btn{padding:8px 13px;border-radius:999px;border:1.5px solid #ffffff38;background:#1b1e2c;color:#fff;
        font:900 11px/1 inherit;letter-spacing:.1em;cursor:pointer;white-space:nowrap}
      #om-cp-layer .cp-btn:active{transform:scale(.95)}
      #om-cp-layer .cp-btn.pri{background:#fff;color:#000;border-color:#fff}
      #om-cp-layer .cp-btn.on{border-color:#00E5FF;color:#00E5FF;background:rgba(0,229,255,.12)}
      #om-cp-layer .cp-main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(260px,1fr) minmax(260px,360px);gap:16px;padding:14px 18px;overflow:auto}
      @media (max-width:760px){ #om-cp-layer .cp-main{grid-template-columns:1fr;padding:10px 12px} }
      #om-cp-layer .cp-left{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;min-height:0}
      #om-cp-layer canvas{max-height:66vh;max-width:92vw;width:auto;height:auto;border-radius:16px;box-shadow:0 22px 60px rgba(0,0,0,.85);background:transparent}
      #om-cp-layer .cp-opts{display:flex;align-items:center;justify-content:center;gap:7px;flex-wrap:wrap}
      #om-cp-layer .cp-right{background:#111420;border:1.5px solid #ffffff1c;border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:10px;overflow-y:auto}
      #om-cp-layer .cp-sec{font:900 10.5px/1 inherit;letter-spacing:.15em;color:#8f9ab4;margin-top:2px}
      #om-cp-layer .cp-fld{display:flex;flex-direction:column;gap:4px}
      #om-cp-layer .cp-fld label{font:800 10px/1 inherit;letter-spacing:.12em;color:#99a4be}
      #om-cp-layer .cp-fld input,#om-cp-layer .cp-fld select{padding:8px 10px;border-radius:8px;border:1.5px solid #ffffff26;background:#090b12;color:#fff;font:700 13px/1.2 inherit;outline:none}
      #om-cp-layer .cp-row2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
      #om-cp-layer .cp-insts{display:flex;flex-wrap:wrap;gap:5px}
      #om-cp-layer .cp-chip{padding:6px 9px;border-radius:999px;border:1.5px solid #ffffff26;background:#0b0d16;color:#9aa4bc;font:800 10.5px/1 inherit;letter-spacing:.08em;cursor:pointer}
      #om-cp-layer .cp-chip.on{border-color:#00E5FF;color:#fff;background:rgba(0,229,255,.18)}
      #om-cp-layer .cp-tip{font:600 11px/1.35 inherit;color:#93a0bc}

      #om-cp-picker{position:fixed;inset:0;z-index:9615;background:#070910;color:#fff;font-family:var(--o-avenir,system-ui,sans-serif);
        display:flex;flex-direction:column;overflow:hidden}
      #om-cp-picker .cpp-hd{display:flex;align-items:center;gap:8px;padding:12px 16px;background:#111420;border-bottom:1px solid #ffffff1c;flex-wrap:wrap}
      #om-cp-picker .cpp-hd b{font:900 15px/1 inherit;letter-spacing:.14em;flex:1;min-width:160px}
      #om-cp-picker .cpp-btn{padding:8px 14px;border-radius:999px;border:1.5px solid #ffffff38;background:#1b1e2c;color:#fff;
        font:900 11px/1 inherit;letter-spacing:.1em;cursor:pointer}
      #om-cp-picker .cpp-btn.on{border-color:#00E5FF;color:#00E5FF;background:rgba(0,229,255,.14)}
      #om-cp-picker .cpp-bar{padding:10px 16px 6px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
      #om-cp-picker input{flex:1;min-width:200px;padding:10px 14px;border-radius:12px;border:1.5px solid #ffffff28;background:#0d1018;color:#fff;
        font:600 14px/1.2 inherit;outline:none;box-sizing:border-box}
      #om-cp-picker .cpp-grid{flex:1;min-height:0;overflow-y:auto;padding:10px 16px 20px;display:grid;
        grid-template-columns:repeat(auto-fill,minmax(138px,1fr));gap:10px;align-content:start}
      #om-cp-picker .cpp-card{position:relative;background:#121522;border:1.5px solid #ffffff1c;border-radius:11px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column}
      #om-cp-picker .cpp-card.custom{border-color:#00E5FF88}
      #om-cp-picker .cpp-card:active{transform:scale(.96)}
      #om-cp-picker .cpp-card img{width:100%;aspect-ratio:1/1;object-fit:cover;display:block;background:#000}
      #om-cp-picker .cpp-card .bar{height:4px}
      #om-cp-picker .cpp-card .cm{padding:6px 8px}
      #om-cp-picker .cpp-card .cm b{display:block;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-cp-picker .cpp-card .cm span{display:block;font-size:10px;color:#9aa4bc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-cp-picker .cpp-tag{position:absolute;top:6px;left:6px;padding:3px 7px;border-radius:999px;background:#00E5FF;color:#000;font:900 9px/1 inherit;letter-spacing:.09em}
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

  function drawTintedIcon(ctx, img, x, y, w, h, color) {
    const tmp = document.createElement('canvas');
    tmp.width = Math.max(1, Math.round(w));
    tmp.height = Math.max(1, Math.round(h));
    const tctx = tmp.getContext('2d');
    tctx.drawImage(img, 0, 0, tmp.width, tmp.height);
    tctx.globalCompositeOperation = 'source-in';
    tctx.fillStyle = color;
    tctx.fillRect(0, 0, tmp.width, tmp.height);
    ctx.drawImage(tmp, x, y, w, h);
  }

  function drawCropMarks(ctx, x, y, w, h) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.68)';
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

  // Convert a /api/remaps entry into a clean full Card Printer object with EVERY custom field auto-imported!
  function remapEntryToCard(entry) {
    const r = entry.remap || {};
    const eff = entry.effective || {};
    const orig = entry.original || {};
    const insts = (Array.isArray(r.customInstruments) && r.customInstruments.length)
      ? r.customInstruments
      : ((Array.isArray(eff.instruments) && eff.instruments.length) ? eff.instruments : (orig.instruments || []));
    return {
      uid: entry.uid || r.uid || '',
      cid: r.targetCid || eff.cid || orig.cid || 'CUSTOM',
      name: r.customName || eff.name || orig.name || 'CUSTOM TRACK',
      artist: r.customArtist || eff.artist || orig.artist || 'CUSTOM ARTIST',
      type: r.customType || eff.type || orig.type || 'Lead',
      power: Number(r.customPower) || Number(eff.power) || Number(orig.power) || 2,
      bpm: Number(r.customBpm) || Number(eff.bpm) || Number(orig.bpm) || 120,
      key: r.customKey || eff.key || orig.key || '',
      mode: r.customMode || eff.mode || orig.mode || '',
      image: r.customImage || eff.image || orig.image || '',
      icon: eff.icon || orig.icon || '',
      instruments: insts,
      serial: `OM ${(entry.uid || r.uid || 'CUSTOM').slice(-6).toUpperCase()}`,
      isCustom: true,
    };
  }

  async function fetchRemapsList() {
    try {
      const d = await fetch('/api/remaps').then(r => r.json());
      const out = [];
      const seen = new Set();
      for (const e of (d.remaps || [])) {
        if (!e || !e.uid || seen.has(e.uid)) continue;
        seen.add(e.uid);
        out.push(remapEntryToCard(e));
      }
      for (const e of (d.onBoard || [])) {
        if (!e || !e.uid || !e.isRemapped || seen.has(e.uid)) continue;
        seen.add(e.uid);
        out.push(remapEntryToCard(e));
      }
      remappedCards = out;
    } catch { remappedCards = []; }
    return remappedCards;
  }

  // ---- Authentic Official-Style DropMix Physical Card Front (matching exact cut-corner black glossy template!) ----
  async function drawFront(ctx, ox, oy, card) {
    const tc = TYPE_COLORS[card.type] || TYPE_COLORS.Lead;
    const W = CARD_W, H = CARD_H;

    ctx.save();
    ctx.translate(ox, oy);

    // 1) Glossy matte-black card body with subtle top-left studio sheen matching the uploaded template
    rr(ctx, 0, 0, W, H, 40);
    const bodyGrad = ctx.createLinearGradient(0, 0, W * 0.65, H * 0.85);
    bodyGrad.addColorStop(0.00, '#2B2C30');
    bodyGrad.addColorStop(0.26, '#17181B');
    bodyGrad.addColorStop(0.58, '#09090B');
    bodyGrad.addColorStop(1.00, '#040406');
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Subtle crisp edge highlight
    rr(ctx, 2, 2, W - 4, H - 4, 38);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.stroke();

    // 2) Iconic DropMix Cut-Corner Artwork Window (exact proportions of the template photo!)
    const ax = 52, ay = 52, aw = 640, ah = 702;
    const cutX = 232; // diagonal top chamfer start X
    const cutY = 310; // diagonal left chamfer end Y

    const artPath = () => {
      ctx.beginPath();
      ctx.moveTo(cutX, ay);
      ctx.lineTo(ax + aw - 10, ay);
      ctx.quadraticCurveTo(ax + aw, ay, ax + aw, ay + 10);
      ctx.lineTo(ax + aw, ay + ah);
      ctx.lineTo(ax, ay + ah);
      ctx.lineTo(ax, cutY);
      ctx.closePath();
    };

    // Load artwork (prefer custom / HD art)
    let artImg = null;
    if (card.artUrl) artImg = await loadImg(card.artUrl);
    if (!artImg && card.image) {
      artImg = await loadImg('/art/' + encodeURIComponent(card.image) + '?q=hd')
        || await loadImg('/art/' + encodeURIComponent(card.image));
    }

    ctx.save();
    artPath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.clip();
    if (artImg) {
      const iw = artImg.naturalWidth || artImg.width;
      const ih = artImg.naturalHeight || artImg.height;
      // Cover-fit cleanly into the 640x702 window
      const scale = Math.max(aw / iw, ah / ih);
      const dw = iw * scale, dh = ih * scale;
      const dx = ax + (aw - dw) / 2;
      const dy = ay + (ah - dh) / 2;
      ctx.drawImage(artImg, dx, dy, dw, dh);
    } else {
      ctx.fillStyle = '#EAECEF';
      ctx.fillRect(ax, ay, aw, ah);
    }
    ctx.restore();

    // 3) Top-Left Corner: Authentic DropMix Card Type Badge + Official Instrument Icon + 3 Power Level Bars!
    const badgeX = 46, badgeY = 48, badgeW = 92, badgeH = 92;
    ctx.save();
    rr(ctx, badgeX, badgeY, badgeW, badgeH, 16);
    if (tc.wild) {
      const wg = ctx.createLinearGradient(badgeX, badgeY, badgeX + badgeW, badgeY + badgeH);
      wg.addColorStop(0.0, '#FFF100');
      wg.addColorStop(0.35, '#EB0C6D');
      wg.addColorStop(0.68, '#00BFF3');
      wg.addColorStop(1.0, '#50B048');
      ctx.fillStyle = wg;
    } else {
      ctx.fillStyle = tc.c1;
    }
    ctx.fill();

    // Instrument icon inside the colored card-type badge
    const insts = Array.isArray(card.instruments) && card.instruments.length ? card.instruments : [
      card.type === 'Lead' ? 'Vocal' : card.type === 'Beat' ? 'Drums' : card.type === 'Bass' ? 'Guitar' : 'Synth'
    ];
    const mainInst = String(insts[0] || 'Synth').toLowerCase();
    const instImg = await loadImg('/ui/instrument_' + encodeURIComponent(mainInst));
    if (instImg) {
      drawTintedIcon(ctx, instImg, badgeX + 16, badgeY + 16, badgeW - 32, badgeH - 32, tc.darkIcon ? '#09090B' : '#FFFFFF');
    } else {
      ctx.fillStyle = tc.darkIcon ? '#09090B' : '#FFFFFF';
      ctx.font = '900 24px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tc.label, badgeX + badgeW / 2, badgeY + badgeH / 2);
    }

    // 3 Power Level Bars stacked vertically right under the card-type badge (parallel to the diagonal bevel!)
    const power = Math.max(1, Math.min(3, Number(card.power) || 2));
    const wildBarCols = ['#FFF100', '#EB0C6D', '#00BFF3'];
    const barWidths = [92, 68, 44]; // Tapered cleanly along the 45° diagonal cut!
    for (let i = 0; i < 3; i++) {
      const lit = (2 - i) < power; // bottom-up fill like official DropMix cards!
      const bx = badgeX;
      const by = badgeY + badgeH + 14 + i * 32;
      const bw = barWidths[i];
      const bh = 22;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + bw, by);
      ctx.lineTo(bx + Math.max(14, bw - 14), by + bh);
      ctx.lineTo(bx, by + bh);
      ctx.closePath();
      ctx.fillStyle = lit ? (tc.wild ? wildBarCols[i] : tc.c1) : 'rgba(255,255,255,0.16)';
      ctx.fill();
    }

    // If Wild or multi-instrument, show subtle small secondary instrument icons along the top bar
    if (insts.length > 1) {
      for (let i = 1; i < Math.min(4, insts.length); i++) {
        const subImg = await loadImg('/ui/instrument_' + encodeURIComponent(String(insts[i]).toLowerCase()));
        if (subImg) {
          drawTintedIcon(ctx, subImg, badgeX + badgeW + 10 + (i - 1) * 28, badgeY + 4, 24, 24, 'rgba(255,255,255,0.78)');
        }
      }
    }
    ctx.restore();

    // 4) Bottom Black Typography Strip (exact placement & weights matching uploaded template!)
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    // Line 1: ARTIST (Bold uppercase, crisp white)
    ctx.fillStyle = '#FFFFFF';
    let artistSize = 38;
    const artistTxt = String(card.artist || 'ARTIST').toUpperCase();
    ctx.font = `900 ${artistSize}px "DropMixAvenir", "Segoe UI", system-ui, sans-serif`;
    while (artistSize > 24 && ctx.measureText(artistTxt).width > 560) {
      artistSize -= 2;
      ctx.font = `900 ${artistSize}px "DropMixAvenir", "Segoe UI", system-ui, sans-serif`;
    }
    ctx.fillText(artistTxt, 52, 778);

    // Line 2: TITLE (Clean lighter uppercase, crisp white — wraps cleanly if long)
    ctx.fillStyle = '#E8EBF2';
    let titleSize = 35;
    const titleTxt = String(card.name || 'TITLE').toUpperCase();
    ctx.font = `400 ${titleSize}px "DropMixAvenir", "Segoe UI", system-ui, sans-serif`;
    while (titleSize > 22 && ctx.measureText(titleTxt).width > 580) {
      titleSize -= 2;
      ctx.font = `400 ${titleSize}px "DropMixAvenir", "Segoe UI", system-ui, sans-serif`;
    }
    ctx.fillText(titleTxt, 52, 828);

    // Bottom-right: Pack/Playlist Icon OR bold DM/OM monogram + BPM/Key
    ctx.save();
    let drewPack = false;
    if (card.icon) {
      const pkImg = await loadImg('/ui/i_' + encodeURIComponent(card.icon));
      if (pkImg) {
        drawTintedIcon(ctx, pkImg, 624, 892, 66, 66, '#FFFFFF');
        drewPack = true;
      }
    }
    if (!drewPack) {
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.font = '900 48px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
      ctx.fillText('DM', 690, 948);
    }
    ctx.restore();

    // Bottom footer row: left serial + card info | right card number / BPM
    ctx.textBaseline = 'alphabetic';
    const serial = card.serial || (card.isCustom ? 'OM CUSTOM' : String(card.cid || 'S01 C001').toUpperCase());
    const subMeta = [
      tc.label,
      `LVL ${power}`,
      card.bpm ? `${Math.round(card.bpm)} BPM` : '',
      card.key && card.key !== 'None' ? `${String(card.key).toUpperCase()} ${(card.mode || '').toUpperCase()}`.trim() : '',
    ].filter(Boolean).join(' · ');

    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 20px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(serial, 52, 992);
    const serW = ctx.measureText(serial).width;
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = '400 18px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('  ' + subMeta, 52 + serW, 992);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 20px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(card.num || (card.bpm ? `${Math.round(card.bpm)} BPM` : '01/15'), 690, 992);

    // Right vertical subtle margin text (matching the template photo!)
    ctx.save();
    ctx.translate(718, 128);
    ctx.rotate(Math.PI / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    ctx.font = '600 15px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Made with OpenMix Custom Card Printer · 63x88mm', 0, 0);
    ctx.restore();

    ctx.restore();
  }

  function drawBack(ctx, ox, oy) {
    const W = CARD_W, H = CARD_H;
    ctx.save();
    ctx.translate(ox, oy);

    rr(ctx, 0, 0, W, H, 40);
    const bodyGrad = ctx.createLinearGradient(0, 0, W, H);
    bodyGrad.addColorStop(0, '#22242A');
    bodyGrad.addColorStop(0.5, '#0B0C10');
    bodyGrad.addColorStop(1, '#040406');
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    const wg = ctx.createLinearGradient(0, 0, W, H);
    wg.addColorStop(0.0, '#FFF100');
    wg.addColorStop(0.33, '#EB0C6D');
    wg.addColorStop(0.66, '#00BFF3');
    wg.addColorStop(1.0, '#50B048');
    rr(ctx, 20, 20, W - 40, H - 40, 28);
    ctx.lineWidth = 8;
    ctx.strokeStyle = wg;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 58px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('OPENMIX', W / 2, 175);
    ctx.fillStyle = wg;
    ctx.fillRect(W / 2 - 140, 218, 280, 6);

    // Exact 25mm NTAG215 Sticker placement ring (25mm @ 300 DPI = 295px diameter)
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 148, 0, Math.PI * 2);
    ctx.setLineDash([14, 10]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,229,255,0.78)';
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
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      if (opts.bleed) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cvs.width, cvs.height); }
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
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      if (opts.bleed) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cvs.width, cvs.height); }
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
  function closePicker() {
    if (pickerLayer) { pickerLayer.remove(); pickerLayer = null; }
  }

  async function openPicker() {
    ensureStyle();
    closePicker();
    pickerLayer = document.createElement('div');
    pickerLayer.id = 'om-cp-picker';
    document.body.appendChild(pickerLayer);

    const drawList = () => {
      if (!pickerLayer) return;
      const g = pickerLayer.querySelector('#cpp-grid');
      const tabRem = pickerLayer.querySelector('#cpp-tab-rem');
      const tabAll = pickerLayer.querySelector('#cpp-tab-all');
      if (tabRem) { tabRem.textContent = `⭐ CUSTOM REMAPS (${remappedCards.length})`; tabRem.classList.toggle('on', pickerTab === 'remaps'); }
      if (tabAll) { tabAll.textContent = `ALL 440 CARDS`; tabAll.classList.toggle('on', pickerTab === 'all'); }
      if (!g) return;

      const srcList = pickerTab === 'remaps' ? remappedCards : (pickerCards || []);
      if (pickerTab === 'all' && !pickerCards) {
        g.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:#9aa4bc;padding:28px">Loading 440 cards…</div>';
        return;
      }
      if (pickerTab === 'remaps' && !remappedCards.length) {
        g.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:#9aa4bc;padding:34px;line-height:1.5"><b>No custom remapped cards saved yet!</b><br>Create one in <b>Settings → Card Remapper</b> to auto-import its Title, Artist, Art, Level, Type &amp; Instrument here — or tap <b>ALL 440 CARDS</b> above to print any DropMix card!</div>`;
        return;
      }

      const q = pickerQuery.trim().toLowerCase();
      const list = srcList.filter(c => !q || (c.name || '').toLowerCase().includes(q) || (c.artist || '').toLowerCase().includes(q) || (c.type || '').toLowerCase().includes(q) || (c.deck || '').toLowerCase().includes(q));
      g.innerHTML = list.slice(0, 120).map((c, i) => {
        const tc = TYPE_COLORS[c.type] || TYPE_COLORS.Lead;
        const barBg = tc.wild ? 'linear-gradient(90deg,#FFF100,#EB0C6D,#00BFF3,#50B048)' : tc.c1;
        return `<div class="cpp-card${c.isCustom ? ' custom' : ''}" data-cpidx="${i}">
          ${c.isCustom ? '<span class="cpp-tag">CUSTOM REMAP</span>' : ''}
          <img src="/art/${encodeURIComponent(c.image || '')}" loading="lazy" alt="">
          <div class="bar" style="background:${barBg}"></div>
          <div class="cm"><b>${esc(c.name)}</b><span>${esc(c.artist)}</span></div>
        </div>`;
      }).join('') + (list.length > 120 ? `<div style="grid-column:1/-1;text-align:center;color:#8f9ab4;padding:10px;font-size:12px">Showing 120 of ${list.length} — type to search</div>` : '');

      g.querySelectorAll('[data-cpidx]').forEach(el => {
        el.onclick = () => {
          const card = list[Number(el.dataset.cpidx)];
          if (card) open(card);
        };
      });
    };

    pickerLayer.innerHTML = `
      <div class="cpp-hd">
        <b>🖨️ CARD PRINTER · AUTO-IMPORT REMAP OR PICK CARD</b>
        <button class="cpp-btn" id="cpp-close">✕ CLOSE</button>
      </div>
      <div class="cpp-bar">
        <button class="cpp-btn on" id="cpp-tab-rem">⭐ CUSTOM REMAPS (0)</button>
        <button class="cpp-btn" id="cpp-tab-all">ALL 440 CARDS</button>
        <input id="cpp-q" type="search" placeholder="Search song, artist, type…" value="${esc(pickerQuery)}">
      </div>
      <div class="cpp-grid" id="cpp-grid"></div>`;

    pickerLayer.querySelector('#cpp-close').onclick = closePicker;
    pickerLayer.querySelector('#cpp-tab-rem').onclick = () => { pickerTab = 'remaps'; drawList(); };
    pickerLayer.querySelector('#cpp-tab-all').onclick = () => { pickerTab = 'all'; drawList(); };
    pickerLayer.querySelector('#cpp-q').oninput = ev => { pickerQuery = ev.target.value; drawList(); };

    await fetchRemapsList();
    if (!remappedCards.length) pickerTab = 'all'; else pickerTab = 'remaps';
    drawList();

    if (!pickerCards) {
      fetch('/api/cards').then(r => r.json()).then(d => {
        pickerCards = Array.isArray(d) ? d : [];
        drawList();
      }).catch(() => {});
    }
  }

  async function open(card) {
    if (!card) return;
    curCard = Object.assign({ instruments: [] }, card);
    if (!Array.isArray(curCard.instruments)) curCard.instruments = [];
    ensureStyle();
    close();
    await fetchRemapsList();

    const isMobile = !(window.OMSettings && window.OMSettings()?.isDesktop);
    const rebuildUi = () => {
      if (!layer) return;
      const remapOptions = remappedCards.length
        ? `<option value="">— Import Saved Custom Remap (${remappedCards.length}) —</option>` +
          remappedCards.map((rc, i) => `<option value="${i}">${esc(rc.artist)} — ${esc(rc.name)} (${esc(rc.type)} Lvl ${rc.power})</option>`).join('')
        : '<option value="">No saved custom remaps yet</option>';

      const activeInst = (curCard.instruments && curCard.instruments[0]) || '';

      layer.innerHTML = `
        <div class="cp-hd">
          <b>🖨️ DROPMIX CARD PRINTER · 63×88mm (300 DPI)</b>
          ${isMobile && window.OMPhoneNfc ? `<button class="cp-btn on" id="cp-nfc">📡 WRITE / BIND NFC</button>` : ''}
          <button class="cp-btn pri" id="cp-dl">⬇ DOWNLOAD PNG</button>
          <button class="cp-btn" id="cp-close">✕ CLOSE</button>
        </div>
        <div class="cp-main">
          <div class="cp-left">
            <canvas id="cp-cvs"></canvas>
            <div class="cp-opts">
              <button class="cp-btn on" data-cp-side="front">CARD FRONT</button>
              <button class="cp-btn" data-cp-side="back">NFC BACK GUIDE</button>
              <button class="cp-btn" data-cp-side="pair">FRONT + BACK</button>
              <button class="cp-btn" id="cp-bleed">✂️ CROP MARKS</button>
            </div>
          </div>
          <div class="cp-right">
            <div class="cp-sec">AUTO-IMPORT FROM CUSTOM REMAPPER</div>
            <div class="cp-fld">
              <select id="cp-import-rem">${remapOptions}</select>
            </div>
            <div class="cp-sec">CARD DETAILS (LIVE PREVIEW)</div>
            <div class="cp-fld">
              <label>ARTIST</label>
              <input id="cp-artist" value="${esc(curCard.artist || '')}" placeholder="Artist">
            </div>
            <div class="cp-fld">
              <label>TITLE</label>
              <input id="cp-name" value="${esc(curCard.name || '')}" placeholder="Song Title">
            </div>
            <div class="cp-row2">
              <div class="cp-fld">
                <label>CARD TYPE</label>
                <select id="cp-type">${['Wild', 'Lead', 'Loop', 'Beat', 'Bass', 'Fx'].map(t => `<option value="${t}"${curCard.type === t ? ' selected' : ''}>${t.toUpperCase()}</option>`).join('')}</select>
              </div>
              <div class="cp-fld">
                <label>LEVEL (1–3)</label>
                <select id="cp-pow">${[1, 2, 3].map(p => `<option value="${p}"${Number(curCard.power || 2) === p ? ' selected' : ''}>LEVEL ${p}</option>`).join('')}</select>
              </div>
            </div>
            <div class="cp-fld">
              <label>INSTRUMENT ICON</label>
              <div class="cp-insts">
                ${ALL_INSTRUMENTS.map(inst => `<button type="button" class="cp-chip${String(activeInst).toLowerCase() === inst.toLowerCase() ? ' on' : ''}" data-cpinst="${inst}">${inst.toUpperCase()}</button>`).join('')}
              </div>
            </div>
            <div class="cp-tip">Print at 100% scale (300 DPI) for exact physical DropMix card size (63 × 88 mm). Stick a 25mm NTAG215 sticker on the back target ring to tap &amp; play on your Pixel Fold!</div>
          </div>
        </div>`;

      layer.querySelector('#cp-close').onclick = close;
      layer.querySelector('#cp-dl').onclick = downloadPng;
      const nfcBtn = layer.querySelector('#cp-nfc');
      if (nfcBtn) nfcBtn.onclick = () => { close(); closePicker(); window.OMPhoneNfc?.openForCard?.(curCard); };
      layer.querySelectorAll('[data-cp-side]').forEach(b => {
        b.onclick = () => { opts.side = b.dataset.cpSide; renderPreview(); };
      });
      layer.querySelector('#cp-bleed').onclick = () => { opts.bleed = !opts.bleed; renderPreview(); };

      layer.querySelector('#cp-import-rem').onchange = ev => {
        const idx = ev.target.value;
        if (idx === '') return;
        const picked = remappedCards[Number(idx)];
        if (picked) {
          curCard = Object.assign({}, picked);
          window.OMToast?.(`📥 IMPORTED: ${curCard.artist} — ${curCard.name}`);
          rebuildUi();
        }
      };
      layer.querySelector('#cp-artist').oninput = ev => { curCard.artist = ev.target.value; renderPreview(); };
      layer.querySelector('#cp-name').oninput = ev => { curCard.name = ev.target.value; renderPreview(); };
      layer.querySelector('#cp-type').onchange = ev => { curCard.type = ev.target.value; renderPreview(); };
      layer.querySelector('#cp-pow').onchange = ev => { curCard.power = Number(ev.target.value) || 2; renderPreview(); };
      layer.querySelectorAll('[data-cpinst]').forEach(btn => {
        btn.onclick = () => {
          curCard.instruments = [btn.dataset.cpinst];
          layer.querySelectorAll('[data-cpinst]').forEach(x => x.classList.toggle('on', x === btn));
          renderPreview();
        };
      });

      renderPreview();
    };

    layer = document.createElement('div');
    layer.id = 'om-cp-layer';
    document.body.appendChild(layer);
    rebuildUi();
  }

  window.OMCardPrinter = { open, close, openPicker, closePicker, isOpen: () => !!(layer || pickerLayer) };
})();
