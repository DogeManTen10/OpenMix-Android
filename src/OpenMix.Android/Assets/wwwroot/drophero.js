// OpenMix — DropHero (5-Lane Guitar Hero / Fortnite Festival Mode!)
// Live 5-card DropMix mix generates a 3D 5-lane note highway matching all 5 board slots.
// Miss a lane -> that card's stem dips out in real time until you hit the next note on that lane!
// Controls: Keyboard (A S D F G + Space Overdrive), PS5/Xbox (L2 L1 ✕ R1 R2 + △ Overdrive), Touch Multi-Fret Pads.
(() => {
  const LANES = [
    { col: '#FFF100', glow: '#FFF67A', key: 'A', num: '1', ps: 'L2', xb: 'LT', name: 'SLOT 1', pitch: 523.25 },
    { col: '#EB0C6D', glow: '#FF66A8', key: 'S', num: '2', ps: 'L1', xb: 'LB', name: 'SLOT 2', pitch: 659.25 },
    { col: '#00E5FF', glow: '#8CF4FF', key: 'D', num: '3', ps: '✕',  xb: 'A',  name: 'SLOT 3', pitch: 783.99 },
    { col: '#2996FF', glow: '#85C4FF', key: 'F', num: '4', ps: 'R1', xb: 'RB', name: 'SLOT 4', pitch: 880.00 },
    { col: '#50B048', glow: '#8BF27F', key: 'G', num: '5', ps: 'R2', xb: 'RT', name: 'SLOT 5', pitch: 1046.5 },
  ];

  const DIFFS = {
    easy:   { label: 'EASY',   travel: 1.85, stepDiv: 1, maxChord: 1, winPerfect: 0.085, winGood: 0.165, density: 0.55 },
    medium: { label: 'MEDIUM', travel: 1.48, stepDiv: 2, maxChord: 2, winPerfect: 0.072, winGood: 0.145, density: 0.78 },
    expert: { label: 'EXPERT', travel: 1.18, stepDiv: 2, maxChord: 2, winPerfect: 0.062, winGood: 0.125, density: 1.00 },
  };

  let open = false, el = null, cvs = null, ctx = null, rafId = 0;
  let diffKey = 'medium';
  let notes = [], sparks = [], popups = [], beatLines = [];
  let score = 0, combo = 0, maxCombo = 0, hits = 0, misses = 0, highScore = 0;
  let overdrive = 0, overdriveUntil = 0;
  let lastT = 0, stepAcc = 0, stepCount = 0, wasTransitioning = false;
  const held = [false, false, false, false, false];
  const flash = [0, 0, 0, 0, 0];
  const droppedOut = [false, false, false, false, false];
  const prevVu = [0, 0, 0, 0, 0];
  const artImgs = [null, null, null, null, null];
  const artSrcs = ['', '', '', '', ''];
  const activePtrLanes = new Map();

  try { highScore = parseInt(localStorage.getItem('om-drophero-hi') || '0', 10) || 0; } catch {}

  function postJson(url, body) {
    if (window.OMPost) return window.OMPost(url, body);
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  }

  function ensureStyle() {
    if (document.getElementById('om-dh-style')) return;
    const s = document.createElement('style');
    s.id = 'om-dh-style';
    s.textContent = `
      #om-dh{position:fixed;inset:0;z-index:9560;background:#05060f;color:#fff;font-family:var(--o-avenir,system-ui,sans-serif);
        display:flex;flex-direction:column;overflow:hidden;user-select:none;-webkit-user-select:none;touch-action:none}
      #om-dh canvas{position:absolute;inset:0;width:100%;height:100%;z-index:0}
      #om-dh .dh-top{position:relative;z-index:4;display:flex;align-items:center;gap:10px;padding:10px 16px;flex-wrap:wrap;
        background:linear-gradient(180deg,rgba(5,6,15,.94),rgba(5,6,15,.15));pointer-events:none}
      #om-dh .dh-top button{pointer-events:auto}
      #om-dh .dh-logo{font:900 20px/1 inherit;letter-spacing:.18em;background:linear-gradient(90deg,#FFF100,#EB0C6D,#00E5FF,#50B048);
        -webkit-background-clip:text;-webkit-text-fill-color:transparent}
      #om-dh .dh-stats{display:flex;align-items:center;gap:8px;margin-left:auto;font:800 12px/1 var(--o-din,inherit);letter-spacing:.1em;flex-wrap:wrap}
      #om-dh .dh-pill{padding:6px 11px;border-radius:999px;background:rgba(12,15,28,.86);border:1.5px solid rgba(255,255,255,.2)}
      #om-dh .dh-pill b{color:#00E5FF}
      #om-dh .dh-pill.od b{color:#FFD600}
      #om-dh .dh-btn{padding:7px 13px;border-radius:999px;border:1.5px solid rgba(255,255,255,.32);background:rgba(16,18,32,.92);
        color:#fff;font:900 11px/1 inherit;letter-spacing:.11em;cursor:pointer}
      #om-dh .dh-btn:active{transform:scale(.94)}
      #om-dh .dh-btn.gold{border-color:#FFD600;color:#FFD600;box-shadow:0 0 18px rgba(255,214,0,.4)}
      #om-dh .dh-btn.mix{border-color:#50B048;color:#7DFF72}
      #om-dh .dh-touch{position:absolute;left:0;right:0;bottom:0;height:26vh;min-height:110px;max-height:190px;z-index:5;
        display:grid;grid-template-columns:repeat(5,1fr);gap:8px;padding:10px 14px 14px;pointer-events:auto}
      #om-dh .dh-pad{border-radius:16px;border:2.5px solid var(--lc);background:color-mix(in srgb,var(--lc) 16%,rgba(8,10,20,.72));
        display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:10px;gap:4px;
        box-shadow:inset 0 0 20px color-mix(in srgb,var(--lc) 24%,transparent);transition:transform 55ms ease,background 55ms ease}
      #om-dh .dh-pad.down{transform:scale(.95);background:color-mix(in srgb,var(--lc) 55%,rgba(255,255,255,.25));box-shadow:0 0 28px var(--lc)}
      #om-dh .dh-pad.muted{opacity:.42;border-style:dashed}
      #om-dh .dh-pad b{font:900 16px/1 inherit;letter-spacing:.08em;color:#fff;text-shadow:0 2px 8px #000}
      #om-dh .dh-pad span{font:800 10px/1 inherit;letter-spacing:.12em;color:rgba(255,255,255,.78)}
      @media (min-width:960px){ #om-dh .dh-touch{height:82px;min-height:74px;max-width:780px;margin:0 auto} }
      @media (max-height:540px){
        #om-dh .dh-top{padding:5px 10px;gap:6px}
        #om-dh .dh-logo{font-size:14px;letter-spacing:.12em}
        #om-dh .dh-stats{gap:5px;font-size:10px}
        #om-dh .dh-pill{padding:4px 8px}
        #om-dh .dh-btn{padding:5px 9px;font-size:9.5px}
        #om-dh .dh-touch{height:24vh;min-height:68px;max-height:100px;gap:6px;padding:5px 10px 8px}
        #om-dh .dh-pad{border-radius:11px;padding-bottom:5px;gap:2px}
        #om-dh .dh-pad b{font-size:13px}
        #om-dh .dh-pad span{font-size:8.5px}
      }
    `;
    document.head.appendChild(s);
  }

  function resize() {
    if (!cvs) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cvs.width = Math.max(1, Math.floor(window.innerWidth * dpr));
    cvs.height = Math.max(1, Math.floor(window.innerHeight * dpr));
  }

  function getBpm() {
    const st = window.OMState && window.OMState();
    return Math.max(70, Math.min(180, Number(st && st.mix && st.mix.tempo) || 120));
  }

  function syncSlotArt() {
    const st = window.OMState && window.OMState();
    const pads = (st && st.pads) || [];
    for (let i = 0; i < 5; i++) {
      const imgName = pads[i] && pads[i].top && pads[i].top.image;
      const src = imgName ? '/art/' + encodeURIComponent(imgName) : '';
      if (src !== artSrcs[i]) {
        artSrcs[i] = src;
        if (!src) { artImgs[i] = null; continue; }
        const im = new Image();
        im.src = src;
        artImgs[i] = im;
      }
    }
  }

  function setLaneStemVolume(lane, muted) {
    if (droppedOut[lane] === muted) return;
    droppedOut[lane] = muted;
    postJson('/api/studio', { action: 'volume', slot: lane, value: muted ? 0.07 : 0.683 }).catch(() => {});
    const padEl = el && el.querySelector(`.dh-pad[data-lane="${lane}"]`);
    if (padEl) padEl.classList.toggle('muted', muted);
  }

  function restoreAllStems() {
    for (let i = 0; i < 5; i++) {
      if (droppedOut[i]) {
        droppedOut[i] = false;
        postJson('/api/studio', { action: 'volume', slot: i, value: 0.683 }).catch(() => {});
      }
    }
  }

  async function ensureMusicPlaying(forceShuffle) {
    const st = window.OMState && window.OMState();
    const hasCards = !forceShuffle && ((st && st.pads) || []).some(p => p && p.top);
    if (hasCards) return;
    try {
      const cards = await fetch('/api/cards').then(r => r.json());
      if (!Array.isArray(cards) || !cards.length) return;
      const slotTypes = [['Lead', 'Wild'], ['Loop', 'Wild'], ['Loop', 'Beat', 'Wild'], ['Beat', 'Wild'], ['Bass', 'Wild']];
      const used = new Set();
      for (let pad = 0; pad < 5; pad++) {
        const pool = cards.filter(c => slotTypes[pad].includes(c.type) && !used.has(c.cid));
        if (!pool.length) continue;
        const pick = pool[Math.floor(Math.random() * pool.length)];
        used.add(pick.cid);
        await postJson('/api/digital/play', { cid: pick.cid, pad });
      }
      restoreAllStems();
      window.OMToast?.('🎸 DROPHERO 5-STEM MIX LOADED!');
    } catch {}
  }

  function spawnStep(nowSec) {
    const d = DIFFS[diffKey];
    stepCount++;
    const st = window.OMState && window.OMState();
    const pads = (st && st.pads) || [];
    const vu = (window.__neoAudio && window.__neoAudio.shown) || [0.35, 0.35, 0.35, 0.45, 0.45];

    if (stepCount % d.stepDiv === 0) {
      beatLines.push({ hitAt: nowSec + d.travel, downbeat: (stepCount % (d.stepDiv * 4)) === 0 });
    }

    // Score each lane by real stem energy + transient rise
    const cands = [];
    for (let i = 0; i < 5; i++) {
      const occupied = !!(pads[i] && pads[i].top);
      const e = Number(vu[i]) || 0;
      const rise = e - prevVu[i];
      prevVu[i] = e;
      if (!occupied && pads.some(p => p && p.top)) continue;
      const scoreVal = e + Math.max(0, rise) * 1.9 + (Math.random() * 0.16);
      cands.push({ lane: i, score: scoreVal, e, rise });
    }
    if (!cands.length) return;
    cands.sort((a, b) => b.score - a.score);

    const isDownbeat = (stepCount % (d.stepDiv * 4)) === 1;
    const isBeat = (stepCount % d.stepDiv) === 1 || d.stepDiv === 1;

    // Avoid spawning impossibly fast consecutive notes on same lane
    const minGap = diffKey === 'expert' ? 0.19 : 0.28;
    const canPlace = (lane) => !notes.some(n => n.lane === lane && Math.abs(n.hitAt - (nowSec + d.travel)) < minGap);

    if (isDownbeat && d.maxChord >= 2 && cands.length >= 2 && Math.random() < 0.72 * d.density) {
      let placed = 0;
      for (const c of cands) {
        if (placed >= 2) break;
        if (canPlace(c.lane)) {
          notes.push({ lane: c.lane, hitAt: nowSec + d.travel, hit: false, missed: false, star: stepCount % 16 === 1 });
          placed++;
        }
      }
      return;
    }

    if ((isBeat && Math.random() < d.density) || (cands[0].rise > 0.14 && Math.random() < d.density * 0.85)) {
      const pick = cands[0];
      if (canPlace(pick.lane)) {
        notes.push({ lane: pick.lane, hitAt: nowSec + d.travel, hit: false, missed: false, star: stepCount % 12 === 1 });
      }
    }
  }

  function addSparks(x, y, col, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 120 + Math.random() * 420;
      sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, col, life: 1, sz: 3 + Math.random() * 4 });
    }
  }

  function addPopup(text, col, lane) {
    popups.push({ text, col, lane, life: 1 });
  }

  function triggerOverdrive() {
    if (overdrive < 0.999) return;
    overdrive = 0;
    overdriveUntil = performance.now() + 8500;
    restoreAllStems();
    postJson('/api/button', {}).catch(() => {});
    addPopup('⚡ OVERDRIVE 2×! ⚡', '#FFD600', 2);
    window.OMGamepad?.pulse?.(0.95, 160, 0.85);
    postJson('/api/gamepad/sfx', { kind: 'riser' }).catch(() => {});
    updateHud();
  }

  function pressLane(lane) {
    if (!open || lane < 0 || lane > 4) return;
    held[lane] = true;
    flash[lane] = 1;
    const padEl = el && el.querySelector(`.dh-pad[data-lane="${lane}"]`);
    if (padEl) padEl.classList.add('down');

    const nowSec = performance.now() / 1000;
    const d = DIFFS[diffKey];
    let best = null, bestErr = 999;
    for (const n of notes) {
      if (n.lane !== lane || n.hit || n.missed) continue;
      const err = Math.abs(n.hitAt - nowSec);
      if (err <= d.winGood && err < bestErr) { best = n; bestErr = err; }
    }

    const hitLineY = cvs ? cvs.height * 0.78 : 500;
    const laneX = cvs ? laneScreenX(lane, 1.0, cvs.width) : 300;

    if (best) {
      best.hit = true;
      hits++;
      combo++;
      if (combo > maxCombo) maxCombo = combo;
      const isOd = performance.now() < overdriveUntil;
      const mult = Math.min(4, 1 + Math.floor(combo / 10)) * (isOd ? 2 : 1);
      const isPerf = bestErr <= d.winPerfect;
      score += (isPerf ? 100 : 60) * mult;
      if (score > highScore) {
        highScore = score;
        try { localStorage.setItem('om-drophero-hi', String(highScore)); } catch {}
      }
      if (!isOd) overdrive = Math.min(1, overdrive + (best.star ? 0.22 : 0.045));
      setLaneStemVolume(lane, false); // Snap stem back to full volume!
      addSparks(laneX, hitLineY, isOd ? '#FFD600' : LANES[lane].col, isPerf ? 20 : 12);
      addPopup(isPerf ? `PERFECT +${100 * mult}` : `GREAT +${60 * mult}`, isOd ? '#FFD600' : LANES[lane].glow, lane);
      window.OMGamepad?.pulse?.(isPerf ? 0.34 : 0.22, 34, 0.42);
      postJson('/api/gamepad/sfx', { kind: 'tick', pitch: LANES[lane].pitch, gain: 0.26 }).catch(() => {});
    } else {
      // Strumming an empty lane breaks combo & dips that stem briefly!
      combo = 0;
      misses++;
      setLaneStemVolume(lane, true);
      addPopup('MISS', '#FF3B5C', lane);
      window.OMGamepad?.pulse?.(0.18, 45, 0.12);
      postJson('/api/gamepad/sfx', { kind: 'tick', pitch: 165, gain: 0.24 }).catch(() => {});
    }
    updateHud();
  }

  function releaseLane(lane) {
    if (lane < 0 || lane > 4) return;
    held[lane] = false;
    const padEl = el && el.querySelector(`.dh-pad[data-lane="${lane}"]`);
    if (padEl) padEl.classList.remove('down');
  }

  function laneScreenX(lane, p, W) {
    // 3D perspective trapezoid from narrow vanishing top to wide bottom strike bar
    const topW = Math.min(W * 0.28, 320);
    const botW = Math.min(W * 0.86, 1080);
    const curW = topW + (botW - topW) * p;
    const left = (W - curW) * 0.5;
    return left + ((lane + 0.5) / 5) * curW;
  }

  function updateHud() {
    if (!el) return;
    const isOd = performance.now() < overdriveUntil;
    const mult = Math.min(4, 1 + Math.floor(combo / 10)) * (isOd ? 2 : 1);
    const acc = hits + misses > 0 ? Math.round((hits / (hits + misses)) * 100) : 100;
    const sc = el.querySelector('#dh-score'); if (sc) sc.textContent = score.toLocaleString();
    const cb = el.querySelector('#dh-combo'); if (cb) cb.textContent = `${combo}× (${mult}×)`;
    const ac = el.querySelector('#dh-acc'); if (ac) ac.textContent = `${acc}%`;
    const hi = el.querySelector('#dh-hi'); if (hi) hi.textContent = highScore.toLocaleString();
    const odBtn = el.querySelector('#dh-od');
    if (odBtn) {
      if (isOd) { odBtn.textContent = '⚡ OVERDRIVE ACTIVE!'; odBtn.classList.add('gold'); }
      else if (overdrive >= 0.999) { odBtn.textContent = '⚡ FIRE OVERDRIVE (SPACE/△)'; odBtn.classList.add('gold'); }
      else { odBtn.textContent = `⚡ OVERDRIVE ${Math.round(overdrive * 100)}%`; odBtn.classList.remove('gold'); }
    }
  }

  function frame(ts) {
    if (!open) return;
    const nowSec = ts / 1000;
    const dt = lastT ? Math.min(0.05, (ts - lastT) / 1000) : 0.016;
    lastT = ts;
    syncSlotArt();

    const stNow = window.OMState && window.OMState();
    const transitioning = !!(stNow && stNow.mix && stNow.mix.transitioning);
    if (wasTransitioning && !transitioning) restoreAllStems();
    wasTransitioning = transitioning;

    const d = DIFFS[diffKey];
    const bpm = getBpm();
    const stepSec = (60 / bpm) / d.stepDiv;
    stepAcc += dt;
    while (stepAcc >= stepSec) {
      stepAcc -= stepSec;
      if (!transitioning) spawnStep(nowSec);
    }

    // Check missed notes passing strike bar (don't mute stems during Wild/DropMix transitions)
    for (const n of notes) {
      if (!n.hit && !n.missed && nowSec - n.hitAt > d.winGood) {
        n.missed = true;
        if (!transitioning) {
          combo = 0;
          misses++;
          setLaneStemVolume(n.lane, true);
          addPopup('MISS', '#FF3B5C', n.lane);
          updateHud();
        }
      }
    }
    notes = notes.filter(n => !n.hit && (nowSec - n.hitAt) < 0.35);
    beatLines = beatLines.filter(b => (nowSec - b.hitAt) < 0.25);

    for (let i = 0; i < 5; i++) flash[i] = Math.max(0, flash[i] - dt * 5.2);

    // ---- Draw 60fps 3D Highway ----
    const W = cvs.width, H = cvs.height;
    const topY = H * 0.13;
    const strikeY = H * 0.78;
    const isOd = ts < overdriveUntil;
    const vu = (window.__neoAudio && window.__neoAudio.shown) || [0, 0, 0, 0, 0];
    const masterE = Math.max(...vu.map(x => Number(x) || 0));

    ctx.clearRect(0, 0, W, H);
    const bg = ctx.createRadialGradient(W * 0.5, topY, 20, W * 0.5, H * 0.55, H * 0.9);
    bg.addColorStop(0, isOd ? 'rgba(255,214,0,0.22)' : `rgba(0,180,255,${0.08 + masterE * 0.14})`);
    bg.addColorStop(1, '#04050c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Highway deck trapezoid
    const topW = Math.min(W * 0.28, 320);
    const botW = Math.min(W * 0.86, 1080);
    const topL = (W - topW) * 0.5, botL = (W - botW) * 0.5;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(topL, topY); ctx.lineTo(topL + topW, topY);
    ctx.lineTo(botL + botW, strikeY + H * 0.12); ctx.lineTo(botL, strikeY + H * 0.12);
    ctx.closePath();
    const deckG = ctx.createLinearGradient(0, topY, 0, strikeY);
    deckG.addColorStop(0, 'rgba(10,12,24,0.88)');
    deckG.addColorStop(1, isOd ? 'rgba(42,32,8,0.94)' : 'rgba(14,17,32,0.95)');
    ctx.fillStyle = deckG;
    ctx.fill();
    ctx.lineWidth = isOd ? 4 : 2.5;
    ctx.strokeStyle = isOd ? '#FFD600' : 'rgba(255,255,255,0.28)';
    ctx.stroke();

    // Per-lane subtle tint + dropped-out warning tint
    for (let i = 0; i < 5; i++) {
      const tx0 = topL + (i / 5) * topW, tx1 = topL + ((i + 1) / 5) * topW;
      const bx0 = botL + (i / 5) * botW, bx1 = botL + ((i + 1) / 5) * botW;
      ctx.beginPath();
      ctx.moveTo(tx0, topY); ctx.lineTo(tx1, topY); ctx.lineTo(bx1, strikeY + H * 0.12); ctx.lineTo(bx0, strikeY + H * 0.12);
      ctx.closePath();
      const alpha = held[i] ? 0.22 : (flash[i] * 0.18 + (Number(vu[i]) || 0) * 0.08);
      ctx.fillStyle = droppedOut[i] ? 'rgba(255,30,60,0.12)' : (isOd ? `rgba(255,214,0,${alpha})` : hexRgba(LANES[i].col, alpha));
      ctx.fill();
      if (i > 0) {
        ctx.beginPath(); ctx.moveTo(tx0, topY); ctx.lineTo(bx0, strikeY + H * 0.12);
        ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1.5; ctx.stroke();
      }
    }

    // Perspective beat grid lines
    for (const bl of beatLines) {
      const lin = 1 - (bl.hitAt - nowSec) / d.travel;
      if (lin < 0 || lin > 1.08) continue;
      const p = Math.pow(Math.max(0, lin), 1.85);
      const y = topY + (strikeY - topY) * p;
      const cw = topW + (botW - topW) * p;
      const cl = (W - cw) * 0.5;
      ctx.beginPath(); ctx.moveTo(cl, y); ctx.lineTo(cl + cw, y);
      ctx.strokeStyle = bl.downbeat ? (isOd ? 'rgba(255,214,0,0.65)' : 'rgba(255,255,255,0.42)') : 'rgba(255,255,255,0.15)';
      ctx.lineWidth = bl.downbeat ? 3 : 1.5;
      ctx.stroke();
    }

    // Strike bar + 5 fret receptors + card cover thumbnails!
    for (let i = 0; i < 5; i++) {
      const cx = laneScreenX(i, 1.0, W);
      const rw = (botW / 5) * 0.36;
      const rh = rw * 0.48;
      const col = isOd ? '#FFD600' : LANES[i].col;

      // Mini card art right behind each receptor
      const artSz = Math.min(botW / 5 * 0.54, 86);
      const artY = strikeY + rh + 12;
      if (artImgs[i] && artImgs[i].complete && artImgs[i].naturalWidth > 0) {
        ctx.save();
        ctx.globalAlpha = droppedOut[i] ? 0.28 : 0.92;
        ctx.beginPath();
        roundRectPath(ctx, cx - artSz / 2, artY, artSz, artSz, 10);
        ctx.clip();
        ctx.drawImage(artImgs[i], cx - artSz / 2, artY, artSz, artSz);
        ctx.restore();
        ctx.strokeStyle = droppedOut[i] ? '#FF3B5C' : col;
        ctx.lineWidth = droppedOut[i] ? 3 : 2;
        ctx.beginPath(); roundRectPath(ctx, cx - artSz / 2, artY, artSz, artSz, 10); ctx.stroke();
      }

      // Fret oval receptor
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, strikeY, rw, rh, 0, 0, Math.PI * 2);
      ctx.fillStyle = held[i] ? col : hexRgba(col, 0.22 + flash[i] * 0.45);
      ctx.shadowColor = col;
      ctx.shadowBlur = held[i] || flash[i] > 0.1 ? 26 : 10;
      ctx.fill();
      ctx.lineWidth = held[i] ? 4.5 : 3;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.restore();
    }

    // Incoming Notes (back to front)
    for (const n of notes) {
      if (n.hit) continue;
      const lin = 1 - (n.hitAt - nowSec) / d.travel;
      if (lin < 0 || lin > 1.15) continue;
      const p = Math.pow(Math.max(0, lin), 1.85);
      const y = topY + (strikeY - topY) * p;
      const cx = laneScreenX(n.lane, p, W);
      const scale = 0.24 + 0.76 * p;
      const rx = (botW / 5) * 0.34 * scale;
      const ry = rx * 0.46;
      const col = n.star || isOd ? '#FFD600' : LANES[n.lane].col;

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = 18 * scale;
      ctx.fill();
      // Glossy white note cap
      ctx.beginPath();
      ctx.ellipse(cx, y - ry * 0.18, rx * 0.58, ry * 0.45, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fill();
      ctx.restore();
    }

    // Sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i];
      sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.vy += 620 * dt; sp.life -= dt * 2.4;
      if (sp.life <= 0) { sparks.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, sp.life);
      ctx.fillStyle = sp.col;
      ctx.beginPath(); ctx.arc(sp.x, sp.y, sp.sz, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Hit / Miss Popups
    ctx.textAlign = 'center';
    for (let i = popups.length - 1; i >= 0; i--) {
      const pp = popups[i];
      pp.life -= dt * 1.65;
      if (pp.life <= 0) { popups.splice(i, 1); continue; }
      const px = laneScreenX(pp.lane, 0.86, W);
      const py = strikeY - 58 - (1 - pp.life) * 70;
      ctx.save();
      ctx.globalAlpha = Math.min(1, pp.life * 1.4);
      ctx.font = `900 ${Math.round(Math.max(18, W * 0.018))}px var(--o-avenir,system-ui,sans-serif)`;
      ctx.fillStyle = pp.col;
      ctx.shadowColor = '#000'; ctx.shadowBlur = 12;
      ctx.fillText(pp.text, px, py);
      ctx.restore();
    }

    // Overdrive meter bar along right edge of highway
    const barH = (strikeY - topY) * 0.72;
    const barX = Math.min(W - 28, botL + botW + 24);
    const barY = topY + (strikeY - topY) * 0.16;
    const odFill = isOd ? Math.max(0, (overdriveUntil - ts) / 8500) : overdrive;
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(barX, barY, 12, barH);
    ctx.fillStyle = isOd || overdrive >= 0.999 ? '#FFD600' : '#00E5FF';
    ctx.fillRect(barX, barY + barH * (1 - odFill), 12, barH * odFill);

    ctx.restore();
    rafId = requestAnimationFrame(frame);
  }

  function hexRgba(hex, a) {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${a})`;
  }
  function roundRectPath(c, x, y, w, h, r) {
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  const KEY_TO_LANE = { a: 0, '1': 0, s: 1, '2': 1, d: 2, '3': 2, f: 3, '4': 3, g: 4, '5': 4 };
  function onKeyDown(e) {
    if (!open || e.repeat) return;
    if (e.key === 'Escape') { close(); return; }
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); triggerOverdrive(); return; }
    const l = KEY_TO_LANE[String(e.key || '').toLowerCase()];
    if (l != null) { e.preventDefault(); pressLane(l); }
  }
  function onKeyUp(e) {
    if (!open) return;
    const l = KEY_TO_LANE[String(e.key || '').toLowerCase()];
    if (l != null) releaseLane(l);
  }

  function openMode() {
    if (open) return;
    open = true;
    ensureStyle();
    notes = []; sparks = []; popups = []; beatLines = [];
    score = 0; combo = 0; maxCombo = 0; hits = 0; misses = 0; overdrive = 0; overdriveUntil = 0;
    lastT = 0; stepAcc = 0; stepCount = 0;
    for (let i = 0; i < 5; i++) { held[i] = false; flash[i] = 0; droppedOut[i] = false; }

    const isPs = window.OMGamepad && window.OMGamepad.kind && window.OMGamepad.kind() === 'ps';
    el = document.createElement('div');
    el.id = 'om-dh';
    el.innerHTML = `
      <canvas id="dh-cvs"></canvas>
      <div class="dh-top">
        <div class="dh-logo">🎸 DROPHERO 5-LANE</div>
        <button class="dh-btn" id="dh-diff">${DIFFS[diffKey].label}</button>
        <button class="dh-btn mix" id="dh-mix">🎲 NEW MIX</button>
        <button class="dh-btn" id="dh-od">⚡ OVERDRIVE 0%</button>
        <div class="dh-stats">
          <div class="dh-pill">SCORE <b id="dh-score">0</b></div>
          <div class="dh-pill">STREAK <b id="dh-combo">0× (1×)</b></div>
          <div class="dh-pill">ACC <b id="dh-acc">100%</b></div>
          <div class="dh-pill">BEST <b id="dh-hi">${highScore.toLocaleString()}</b></div>
        </div>
        <button class="dh-btn" id="dh-exit">✕ EXIT</button>
      </div>
      <div class="dh-touch">
        ${LANES.map((l, i) => `
          <div class="dh-pad" data-lane="${i}" style="--lc:${l.col}">
            <b>${l.key} · ${isPs ? l.ps : l.xb}</b>
            <span>${l.name}</span>
          </div>`).join('')}
      </div>`;
    document.body.appendChild(el);
    cvs = el.querySelector('#dh-cvs');
    ctx = cvs.getContext('2d');
    resize();

    el.querySelector('#dh-exit').onclick = close;
    el.querySelector('#dh-mix').onclick = () => ensureMusicPlaying(true);
    el.querySelector('#dh-od').onclick = triggerOverdrive;
    el.querySelector('#dh-diff').onclick = () => {
      const order = ['easy', 'medium', 'expert'];
      diffKey = order[(order.indexOf(diffKey) + 1) % order.length];
      el.querySelector('#dh-diff').textContent = DIFFS[diffKey].label;
      window.OMToast?.('DROPHERO DIFFICULTY: ' + DIFFS[diffKey].label);
    };

    // Multi-touch fret pads
    el.querySelectorAll('.dh-pad').forEach(pad => {
      const lane = Number(pad.dataset.lane);
      pad.addEventListener('pointerdown', ev => {
        ev.preventDefault();
        activePtrLanes.set(ev.pointerId, lane);
        pressLane(lane);
      });
      const up = ev => {
        const l = activePtrLanes.get(ev.pointerId);
        if (l != null) { activePtrLanes.delete(ev.pointerId); releaseLane(l); }
      };
      pad.addEventListener('pointerup', up);
      pad.addEventListener('pointercancel', up);
    });

    window.addEventListener('resize', resize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    ensureMusicPlaying(false);
    updateHud();
    rafId = requestAnimationFrame(frame);
  }

  function close() {
    if (!open) return;
    open = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    window.removeEventListener('resize', resize);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    activePtrLanes.clear();
    restoreAllStems();
    if (el) { el.remove(); el = null; }
    cvs = null; ctx = null;
  }

  window.OMDropHero = {
    open: openMode,
    close,
    isOpen: () => open,
    pressLane,
    releaseLane,
    triggerOverdrive,
    newMix: () => ensureMusicPlaying(true),
  };
})();
