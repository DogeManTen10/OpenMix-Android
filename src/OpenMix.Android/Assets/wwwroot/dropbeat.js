// OpenMix — DropBeat 5-Lane Rhythm Tap Mode (Touch, Keyboard A/S/D/F/G, PS5/Xbox Controller)
// Uses your live 5-card Freestyle mix as the soundtrack — notes spawn in sync with live BPM & active stems!
(() => {
  const LANES = [
    { name: 'LEAD', key: 'A', ps: '□', xb: 'X', col: '#FFF100', glow: 'rgba(255,241,0,.7)' },
    { name: 'LOOP', key: 'S', ps: '△', xb: 'Y', col: '#EB0C6D', glow: 'rgba(235,12,109,.7)' },
    { name: 'MIX',  key: 'D', ps: '○', xb: 'B', col: '#00E5FF', glow: 'rgba(0,229,255,.7)' },
    { name: 'BEAT', key: 'F', ps: '✕', xb: 'A', col: '#2997FF', glow: 'rgba(41,151,255,.7)' },
    { name: 'BASS', key: 'G', ps: 'R1', xb: 'RB', col: '#50B048', glow: 'rgba(80,176,72,.7)' },
  ];
  const KEY_TO_LANE = { a: 0, '1': 0, s: 1, '2': 1, d: 2, '3': 2, f: 3, '4': 3, g: 4, '5': 4 };

  let open = false, el = null, cvs = null, ctx = null, rafId = 0;
  let notes = [], sparks = [], judge = null;
  let score = 0, combo = 0, maxCombo = 0, hits = 0, misses = 0, highScore = 0;
  let lastT = 0, beatAcc = 0, stepCount = 0;
  const laneFlash = [0, 0, 0, 0, 0];
  const laneHeld = [false, false, false, false, false];
  const TRAVEL_SEC = 1.55; // note travel time from horizon to hit line

  try { highScore = parseInt(localStorage.getItem('om-dropbeat-hi') || '0', 10) || 0; } catch {}

  function ensureStyle() {
    if (document.getElementById('om-db-style')) return;
    const s = document.createElement('style');
    s.id = 'om-db-style';
    s.textContent = `
      #om-db{position:fixed;inset:0;z-index:9550;background:#05060e;color:#fff;font-family:var(--o-avenir,system-ui,sans-serif);
        display:flex;flex-direction:column;overflow:hidden;user-select:none;-webkit-user-select:none;touch-action:none}
      #om-db canvas{position:absolute;inset:0;width:100%;height:100%;z-index:0}
      #om-db .db-top{position:relative;z-index:3;display:flex;align-items:center;gap:12px;padding:12px 18px;
        background:linear-gradient(180deg,rgba(4,5,12,.92),rgba(4,5,12,0))}
      #om-db .db-logo{font:900 20px/1 inherit;letter-spacing:.18em;background:linear-gradient(90deg,#FFF100,#EB0C6D,#00E5FF,#50B048);
        -webkit-background-clip:text;-webkit-text-fill-color:transparent}
      #om-db .db-stats{display:flex;align-items:center;gap:14px;margin-left:auto;font:800 13px/1 var(--o-din,inherit);letter-spacing:.12em}
      #om-db .db-stat{padding:6px 12px;border-radius:999px;background:rgba(14,16,28,.82);border:1.5px solid rgba(255,255,255,.2)}
      #om-db .db-stat b{color:#00E5FF}
      #om-db .db-btn{padding:7px 14px;border-radius:999px;border:1.5px solid rgba(255,255,255,.32);background:rgba(16,18,30,.88);
        color:#fff;font:900 11px/1 inherit;letter-spacing:.12em;cursor:pointer}
      #om-db .db-btn:active{transform:scale(.94)}
      #om-db .db-btn.mix{border-color:#39FF9E;color:#39FF9E}
      #om-db .db-pads{position:relative;z-index:3;margin-top:auto;display:grid;grid-template-columns:repeat(5,1fr);gap:8px;
        padding:10px 16px max(16px,env(safe-area-inset-bottom));max-width:960px;width:100%;align-self:center;box-sizing:border-box}
      #om-db .db-pad{position:relative;height:78px;border-radius:16px;border:2px solid var(--lc);background:rgba(10,12,22,.82);
        color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;cursor:pointer;
        box-shadow:inset 0 0 18px rgba(0,0,0,.6),0 0 18px -6px var(--lc);transition:transform .06s ease,background .08s ease}
      #om-db .db-pad.hit{transform:scale(.94);background:var(--lc);color:#060810;box-shadow:0 0 32px var(--lc)}
      #om-db .db-pad b{font:900 16px/1 inherit;letter-spacing:.1em}
      #om-db .db-pad small{font:800 10px/1 inherit;letter-spacing:.12em;opacity:.82}
      #om-db .db-cards{position:relative;z-index:2;display:flex;justify-content:center;gap:10px;padding:0 16px;pointer-events:none;opacity:.85}
      #om-db .db-mini{display:flex;align-items:center;gap:6px;padding:4px 9px;border-radius:10px;background:rgba(12,14,24,.78);
        border:1px solid var(--lc);font:700 10.5px/1.1 inherit;max-width:150px}
      #om-db .db-mini img{width:24px;height:24px;border-radius:5px;object-fit:cover}
      #om-db .db-mini span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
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

  function activeLanes() {
    const st = window.OMState && window.OMState();
    const pads = (st && st.pads) || [];
    const list = [];
    for (let i = 0; i < 5; i++) if (pads[i] && pads[i].top) list.push(i);
    return list.length ? list : [0, 1, 2, 3, 4];
  }

  async function ensureMusicPlaying() {
    const st = window.OMState && window.OMState();
    const hasCards = ((st && st.pads) || []).some(p => p && p.top);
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
        await fetch('/api/digital/play', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid: pick.cid, pad }) });
      }
      window.OMToast?.('🎵 DROPBEAT MIX LOADED!');
    } catch {}
  }

  function spawnStep(nowSec) {
    stepCount++;
    const act = activeLanes();
    const vu = (window.__neoAudio && window.__neoAudio.shown) || [0.5, 0.5, 0.5, 0.5, 0.5];
    const isDownbeat = stepCount % 4 === 1;
    const isHalf = stepCount % 2 === 1;

    // Pick 1 primary lane (weighted by live stem energy), and occasional chord on downbeats
    let bestLane = act[stepCount % act.length];
    let bestScore = -1;
    for (const l of act) {
      const sc = (Number(vu[l]) || 0.2) * 0.75 + Math.random() * 0.55;
      if (sc > bestScore) { bestScore = sc; bestLane = l; }
    }
    if (isHalf || Math.random() < 0.62) {
      notes.push({ lane: bestLane, hitAt: nowSec + TRAVEL_SEC, hit: false, missed: false });
      if (isDownbeat && act.length >= 2 && Math.random() < 0.42) {
        const other = act.filter(x => x !== bestLane);
        const l2 = other[Math.floor(Math.random() * other.length)];
        notes.push({ lane: l2, hitAt: nowSec + TRAVEL_SEC, hit: false, missed: false });
      }
    }
  }

  function addSparks(lane, col, count) {
    for (let i = 0; i < count; i++) {
      sparks.push({
        lane, col,
        vx: (Math.random() - 0.5) * 280,
        vy: -80 - Math.random() * 240,
        x: 0, y: 0, life: 1.0, r: 3 + Math.random() * 4,
      });
    }
  }

  function triggerLane(lane) {
    if (!open || lane < 0 || lane > 4) return;
    laneFlash[lane] = 1.0;
    const padEl = el && el.querySelector(`[data-dbpad="${lane}"]`);
    if (padEl) {
      padEl.classList.add('hit');
      setTimeout(() => padEl.classList.remove('hit'), 105);
    }
    const nowSec = performance.now() * 0.001;
    // Find closest unhit note in this lane within 210ms
    let best = null, bestErr = 0.21;
    for (const n of notes) {
      if (n.hit || n.missed || n.lane !== lane) continue;
      const err = Math.abs(n.hitAt - nowSec);
      if (err < bestErr) { bestErr = err; best = n; }
    }
    if (!best) return;
    best.hit = true;
    hits++;
    combo++;
    if (combo > maxCombo) maxCombo = combo;
    const mult = Math.min(8, 1 + Math.floor(combo / 10));
    let lbl = 'GOOD', pts = 50, col = '#00E5FF';
    if (bestErr <= 0.065) { lbl = 'PERFECT!'; pts = 150; col = '#39FF9E'; }
    else if (bestErr <= 0.13) { lbl = 'GREAT'; pts = 100; col = '#FFF100'; }
    score += pts * mult;
    if (score > highScore) {
      highScore = score;
      try { localStorage.setItem('om-dropbeat-hi', String(highScore)); } catch {}
    }
    judge = { text: lbl, col, t: 1.0, sub: combo >= 3 ? `${combo} COMBO · ×${mult}` : '' };
    addSparks(lane, LANES[lane].col, bestErr <= 0.065 ? 16 : 9);
    window.OMGamepad?.pulse?.(bestErr <= 0.065 ? 0.55 : 0.28, 55);
    if (navigator.vibrate) navigator.vibrate(bestErr <= 0.065 ? 18 : 10);
    updateHud();
  }

  function updateHud() {
    if (!el) return;
    const sc = el.querySelector('#db-score');
    const cb = el.querySelector('#db-combo');
    const hi = el.querySelector('#db-hi');
    const acc = el.querySelector('#db-acc');
    if (sc) sc.textContent = score.toLocaleString();
    if (cb) cb.textContent = `${combo}×`;
    if (hi) hi.textContent = highScore.toLocaleString();
    if (acc) {
      const tot = hits + misses;
      acc.textContent = tot ? `${Math.round((hits / tot) * 100)}%` : '100%';
    }
  }

  function renderMiniCards() {
    if (!el) return;
    const box = el.querySelector('#db-cards');
    if (!box) return;
    const st = window.OMState && window.OMState();
    const pads = (st && st.pads) || [];
    box.innerHTML = [0, 1, 2, 3, 4].map(i => {
      const top = pads[i] && pads[i].top;
      if (!top) return '';
      return `<div class="db-mini" style="--lc:${LANES[i].col}"><img src="/art/${encodeURIComponent(top.image)}" alt=""><span>${top.name}</span></div>`;
    }).join('');
  }

  function draw(nowMs) {
    if (!open || !ctx || !cvs) return;
    const dt = Math.min(0.05, (nowMs - lastT) * 0.001);
    lastT = nowMs;
    const nowSec = nowMs * 0.001;
    const bpm = getBpm();
    const eighthSec = (60 / bpm) * 0.5;
    beatAcc += dt;
    while (beatAcc >= eighthSec) {
      beatAcc -= eighthSec;
      spawnStep(nowSec);
    }

    const w = cvs.width, h = cvs.height;
    const dpr = w / Math.max(1, window.innerWidth);
    const topY = h * 0.16;
    const hitY = h * 0.80;
    const topHalf = Math.min(w * 0.22, 260 * dpr);
    const botHalf = Math.min(w * 0.46, 500 * dpr);
    const cx = w * 0.5;

    // Background + audio-reactive radial glow
    ctx.fillStyle = '#05060e';
    ctx.fillRect(0, 0, w, h);
    const vu = (window.__neoAudio && window.__neoAudio.shown) || [0, 0, 0, 0, 0];
    const energy = Math.min(1, (vu[0] + vu[1] + vu[2] + vu[3] + vu[4]) * 0.25);
    const bgG = ctx.createRadialGradient(cx, hitY, 10, cx, hitY, Math.max(w, h) * 0.65);
    bgG.addColorStop(0, `rgba(0,229,255,${(0.11 + energy * 0.16).toFixed(3)})`);
    bgG.addColorStop(0.55, `rgba(235,12,109,${(0.05 + energy * 0.09).toFixed(3)})`);
    bgG.addColorStop(1, 'rgba(5,6,14,0)');
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);

    // 3D Highway Trapezoid
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - topHalf, topY);
    ctx.lineTo(cx + topHalf, topY);
    ctx.lineTo(cx + botHalf, hitY + 40 * dpr);
    ctx.lineTo(cx - botHalf, hitY + 40 * dpr);
    ctx.closePath();
    ctx.fillStyle = 'rgba(10,12,24,0.86)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2 * dpr;
    ctx.stroke();

    // Lane dividers & live VU lane flashes
    const laneX = (laneFrac, p) => {
      const half = topHalf + (botHalf - topHalf) * p;
      return cx - half + half * 2 * laneFrac;
    };
    for (let i = 0; i < 5; i++) {
      laneFlash[i] = Math.max(0, laneFlash[i] - dt * 4.5);
      const fl = Math.max(laneFlash[i], (Number(vu[i]) || 0) * 0.22);
      if (fl > 0.02) {
        ctx.beginPath();
        ctx.moveTo(laneX(i / 5, 0), topY);
        ctx.lineTo(laneX((i + 1) / 5, 0), topY);
        ctx.lineTo(laneX((i + 1) / 5, 1), hitY);
        ctx.lineTo(laneX(i / 5, 1), hitY);
        ctx.closePath();
        ctx.fillStyle = LANES[i].col;
        ctx.globalAlpha = fl * 0.22;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (i > 0) {
        ctx.beginPath();
        ctx.moveTo(laneX(i / 5, 0), topY);
        ctx.lineTo(laneX(i / 5, 1.06), hitY + 40 * dpr);
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 1.5 * dpr;
        ctx.stroke();
      }
    }

    // Moving BPM beat lines
    const beatPhase = (nowSec * (bpm / 60)) % 1;
    for (let b = 0; b < 5; b++) {
      const pRaw = (b + beatPhase) / 5;
      const p = pRaw * pRaw;
      const y = topY + (hitY - topY) * p;
      ctx.beginPath();
      ctx.moveTo(laneX(0, p), y);
      ctx.lineTo(laneX(1, p), y);
      ctx.strokeStyle = `rgba(255,255,255,${(0.06 + p * 0.16).toFixed(3)})`;
      ctx.lineWidth = (1 + p * 1.4) * dpr;
      ctx.stroke();
    }

    // Target Hit Line & Lane Receptors
    ctx.beginPath();
    ctx.moveTo(laneX(0, 1), hitY);
    ctx.lineTo(laneX(1, 1), hitY);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3.5 * dpr;
    ctx.stroke();

    for (let i = 0; i < 5; i++) {
      const rx = laneX((i + 0.5) / 5, 1);
      const rw = ((botHalf * 2) / 5) * 0.72;
      const rh = 18 * dpr;
      ctx.fillStyle = laneFlash[i] > 0.1 ? LANES[i].col : 'rgba(255,255,255,0.14)';
      ctx.strokeStyle = LANES[i].col;
      ctx.lineWidth = 2.5 * dpr;
      ctx.beginPath();
      ctx.roundRect(rx - rw / 2, hitY - rh / 2, rw, rh, 8 * dpr);
      ctx.fill();
      ctx.stroke();
    }

    // Notes
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      if (n.hit) { notes.splice(i, 1); continue; }
      const rem = n.hitAt - nowSec;
      if (rem < -0.22) {
        if (!n.missed) {
          n.missed = true;
          misses++;
          combo = 0;
          judge = { text: 'MISS', col: '#FF3B5C', t: 0.9, sub: '' };
          updateHud();
        }
        notes.splice(i, 1);
        continue;
      }
      const lin = 1 - rem / TRAVEL_SEC;
      if (lin < 0) continue;
      const p = Math.pow(lin, 1.85);
      const y = topY + (hitY - topY) * p;
      const x = laneX((n.lane + 0.5) / 5, p);
      const laneW = ((topHalf + (botHalf - topHalf) * p) * 2) / 5;
      const nw = laneW * 0.76;
      const nh = (10 + p * 18) * dpr;
      const col = LANES[n.lane].col;

      ctx.save();
      ctx.shadowColor = col;
      ctx.shadowBlur = (10 + p * 16) * dpr;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.roundRect(x - nw / 2, y - nh / 2, nw, nh, 7 * dpr);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.fillRect(x - nw * 0.34, y - nh * 0.18, nw * 0.68, nh * 0.25);
      ctx.restore();
    }

    // Sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i];
      sp.life -= dt * 2.4;
      if (sp.life <= 0) { sparks.splice(i, 1); continue; }
      sp.x += sp.vx * dt * dpr;
      sp.y += sp.vy * dt * dpr;
      sp.vy += 420 * dt * dpr;
      const ox = laneX((sp.lane + 0.5) / 5, 1) + sp.x;
      const oy = hitY + sp.y;
      ctx.globalAlpha = sp.life;
      ctx.fillStyle = sp.col;
      ctx.beginPath();
      ctx.arc(ox, oy, sp.r * dpr * sp.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Floating Judgment Text
    if (judge && judge.t > 0) {
      judge.t -= dt * 1.8;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, judge.t * 1.4));
      ctx.textAlign = 'center';
      ctx.fillStyle = judge.col;
      ctx.shadowColor = judge.col;
      ctx.shadowBlur = 18 * dpr;
      ctx.font = `900 ${Math.round((34 + (1 - judge.t) * 8) * dpr)}px system-ui, sans-serif`;
      ctx.fillText(judge.text, cx, hitY - 95 * dpr);
      if (judge.sub) {
        ctx.fillStyle = '#fff';
        ctx.shadowBlur = 0;
        ctx.font = `800 ${Math.round(16 * dpr)}px system-ui, sans-serif`;
        ctx.fillText(judge.sub, cx, hitY - 62 * dpr);
      }
      ctx.restore();
    }
    ctx.restore();
    rafId = requestAnimationFrame(draw);
  }

  function onKeyDown(e) {
    if (!open) return;
    if (e.key === 'Escape') { close(); return; }
    const l = KEY_TO_LANE[(e.key || '').toLowerCase()];
    if (l != null && !laneHeld[l]) {
      laneHeld[l] = true;
      triggerLane(l);
    }
  }
  function onKeyUp(e) {
    const l = KEY_TO_LANE[(e.key || '').toLowerCase()];
    if (l != null) laneHeld[l] = false;
  }

  function launch() {
    if (open) return;
    ensureStyle();
    open = true;
    notes = []; sparks = []; judge = null;
    score = 0; combo = 0; maxCombo = 0; hits = 0; misses = 0;
    beatAcc = 0; stepCount = 0;
    const isPs = window.OMGamepad && window.OMGamepad.kind && window.OMGamepad.kind() === 'ps';
    el = document.createElement('div');
    el.id = 'om-db';
    el.innerHTML = `
      <canvas id="om-db-cvs"></canvas>
      <div class="db-top">
        <span class="db-logo">DROPBEAT</span>
        <button class="db-btn mix" id="db-mix">🎲 NEW MIX</button>
        <div class="db-stats">
          <span class="db-stat">SCORE <b id="db-score">0</b></span>
          <span class="db-stat">COMBO <b id="db-combo">0×</b></span>
          <span class="db-stat">ACC <b id="db-acc">100%</b></span>
          <span class="db-stat">BEST <b id="db-hi">${highScore.toLocaleString()}</b></span>
        </div>
        <button class="db-btn" id="db-close">✕ EXIT</button>
      </div>
      <div class="db-cards" id="db-cards"></div>
      <div class="db-pads">${LANES.map((l, i) => `
        <button class="db-pad" data-dbpad="${i}" style="--lc:${l.col}">
          <b>${l.key}</b>
          <small>${l.name} · ${isPs ? l.ps : l.xb}</small>
        </button>`).join('')}</div>`;
    document.body.appendChild(el);
    cvs = el.querySelector('#om-db-cvs');
    ctx = cvs.getContext('2d');
    resize();
    el.querySelector('#db-close').onclick = close;
    el.querySelector('#db-mix').onclick = async () => {
      for (let i = 0; i < 5; i++) await fetch('/api/digital/clear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pad: i }) });
      await ensureMusicPlaying();
      setTimeout(renderMiniCards, 450);
    };
    el.querySelectorAll('[data-dbpad]').forEach(btn => {
      btn.onpointerdown = ev => { ev.preventDefault(); triggerLane(+btn.dataset.dbpad); };
    });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', resize);
    ensureMusicPlaying().then(() => setTimeout(renderMiniCards, 350));
    renderMiniCards();
    lastT = performance.now();
    rafId = requestAnimationFrame(draw);
  }

  function close() {
    if (!open) return;
    open = false;
    cancelAnimationFrame(rafId);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('resize', resize);
    if (el) { el.remove(); el = null; }
    cvs = null; ctx = null;
  }

  window.OMDropBeat = { open: launch, close, isOpen: () => open, hitLane: triggerLane, refreshCards: renderMiniCards };
})();
