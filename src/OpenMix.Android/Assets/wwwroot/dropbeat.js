// OpenMix — DropBeat (True Dual-Saber Beat Saber Mode!)
// Left side / Left Stick / WASD = RED LEFT SABER | Right side / Right Stick / Mouse / Arrows = BLUE RIGHT SABER
// Live DropMix mix stems & BPM generate flying 3D directional Beat Saber blocks that slice in half!
(() => {
  // Cut directions: 0=UP, 1=DOWN, 2=LEFT, 3=RIGHT, 4=ANY (dot block)
  const DIR_VEC = [
    { x: 0, y: -1, name: 'UP' },
    { x: 0, y: 1,  name: 'DOWN' },
    { x: -1, y: 0, name: 'LEFT' },
    { x: 1, y: 0,  name: 'RIGHT' },
    { x: 0, y: 0,  name: 'ANY' },
  ];
  const SABER_COL = {
    left:  { main: '#FF1744', glow: '#FF5277', core: '#FFE0E8', label: 'RED LEFT' },
    right: { main: '#00D4FF', glow: '#5CE6FF', core: '#E0FAFF', label: 'BLUE RIGHT' },
  };
  const COL_X = [-0.66, -0.22, 0.22, 0.66]; // 4 Beat Saber columns (normalized -1..1)
  const ROW_Y = [0.42, 0.0, -0.40];         // 3 Beat Saber rows: Bottom, Mid, Top

  let open = false, el = null, cvs = null, ctx = null, rafId = 0;
  let blocks = [], halves = [], sparks = [], popups = [];
  let score = 0, combo = 0, maxCombo = 0, cuts = 0, badCuts = 0, misses = 0, highScore = 0;
  let energyBar = 0.75;
  let lastT = 0, beatAcc = 0, stepCount = 0;
  const prevVu = [0, 0, 0, 0, 0];

  // Dual Saber state (tip position in normalized -1..1 space + velocity + ribbon trail)
  const sabers = {
    left:  { x: -0.45, y: 0.12, tx: -0.45, ty: 0.12, vx: 0, vy: 0, trail: [], ptrId: null, stickActive: false, flash: 0 },
    right: { x:  0.45, y: 0.12, tx:  0.45, ty: 0.12, vx: 0, vy: 0, trail: [], ptrId: null, stickActive: false, flash: 0 },
  };
  const keys = new Set();
  const TRAVEL_SEC = 1.65;

  try { highScore = parseInt(localStorage.getItem('om-dropbeat-hi') || '0', 10) || 0; } catch {}

  function ensureStyle() {
    if (document.getElementById('om-db-style')) return;
    const s = document.createElement('style');
    s.id = 'om-db-style';
    s.textContent = `
      #om-db{position:fixed;inset:0;z-index:9550;background:#04050c;color:#fff;font-family:var(--o-avenir,system-ui,sans-serif);
        display:flex;flex-direction:column;overflow:hidden;user-select:none;-webkit-user-select:none;touch-action:none}
      #om-db canvas{position:absolute;inset:0;width:100%;height:100%;z-index:0;cursor:crosshair}
      #om-db .db-top{position:relative;z-index:3;display:flex;align-items:center;gap:10px;padding:10px 16px;
        background:linear-gradient(180deg,rgba(4,5,12,.92),rgba(4,5,12,0));pointer-events:none}
      #om-db .db-top button{pointer-events:auto}
      #om-db .db-logo{font:900 19px/1 inherit;letter-spacing:.18em;background:linear-gradient(90deg,#FF1744,#FF6690,#00D4FF);
        -webkit-background-clip:text;-webkit-text-fill-color:transparent}
      #om-db .db-stats{display:flex;align-items:center;gap:10px;margin-left:auto;font:800 12.5px/1 var(--o-din,inherit);letter-spacing:.1em;flex-wrap:wrap}
      #om-db .db-stat{padding:6px 11px;border-radius:999px;background:rgba(12,14,24,.82);border:1.5px solid rgba(255,255,255,.2)}
      #om-db .db-stat b{color:#00D4FF}
      #om-db .db-btn{padding:7px 13px;border-radius:999px;border:1.5px solid rgba(255,255,255,.32);background:rgba(16,18,30,.9);
        color:#fff;font:900 11px/1 inherit;letter-spacing:.12em;cursor:pointer}
      #om-db .db-btn:active{transform:scale(.94)}
      #om-db .db-btn.mix{border-color:#39FF9E;color:#39FF9E}
      #om-db .db-zones{position:absolute;left:0;right:0;bottom:14px;z-index:2;display:flex;justify-content:space-between;
        padding:0 22px;pointer-events:none;font:900 11px/1.2 inherit;letter-spacing:.16em;opacity:.75}
      #om-db .db-zones .zl{color:#FF4569;text-shadow:0 0 12px rgba(255,23,68,.7)}
      #om-db .db-zones .zr{color:#00D4FF;text-shadow:0 0 12px rgba(0,212,255,.7);text-align:right}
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
      window.OMToast?.('⚔️ BEAT SABER MIX LOADED!');
    } catch {}
  }

  // Generate directional Beat Saber blocks from live DropMix mix stems!
  function spawnFromMix(nowSec) {
    stepCount++;
    const vu = (window.__neoAudio && window.__neoAudio.shown) || [0.35, 0.35, 0.35, 0.45, 0.45];
    const leadE = Number(vu[0]) || 0;
    const loopE = Number(vu[1]) || 0;
    const midE  = Number(vu[2]) || 0;
    const beatE = Number(vu[3]) || 0;
    const bassE = Number(vu[4]) || 0;

    const leftEnergy  = Math.max(leadE, loopE * 0.95);
    const rightEnergy = Math.max(beatE, bassE * 0.95, midE * 0.85);
    const leftRise  = leftEnergy  - Math.max(prevVu[0], prevVu[1]);
    const rightRise = rightEnergy - Math.max(prevVu[3], prevVu[4]);
    for (let i = 0; i < 5; i++) prevVu[i] = Number(vu[i]) || 0;

    const isDownbeat = stepCount % 4 === 1;
    const isBeat = stepCount % 2 === 1;

    const pickDir = (side, row) => {
      if (Math.random() < 0.22) return 4; // ANY dot block
      if (row === 2) return Math.random() < 0.7 ? 0 : (side === 'left' ? 2 : 3); // top -> UP or outward
      if (row === 0) return Math.random() < 0.7 ? 1 : (side === 'left' ? 2 : 3); // bottom -> DOWN or outward
      return [0, 1, 2, 3][Math.floor(Math.random() * 4)];
    };

    const spawnBlock = (side, col, row) => {
      blocks.push({
        side,
        col,
        row,
        x: COL_X[col],
        y: ROW_Y[row],
        dir: pickDir(side, row),
        hitAt: nowSec + TRAVEL_SEC,
        sliced: false,
        missed: false,
      });
    };

    // Double slash on energetic downbeats!
    if (isDownbeat && (leftEnergy > 0.22 || rightEnergy > 0.22)) {
      const rL = leadE > 0.45 ? 2 : (Math.random() < 0.5 ? 1 : 0);
      const rR = bassE > 0.45 ? 0 : (Math.random() < 0.5 ? 1 : 2);
      spawnBlock('left', Math.random() < 0.65 ? 0 : 1, rL);
      spawnBlock('right', Math.random() < 0.65 ? 3 : 2, rR);
      return;
    }

    // Reactive single-hand blocks driven by whichever stem is popping in the mix
    if (isBeat || leftRise > 0.12 || rightRise > 0.12) {
      if (leftEnergy + leftRise * 1.4 >= rightEnergy + rightRise * 1.4 && (leftEnergy > 0.12 || isBeat)) {
        const col = Math.random() < 0.65 ? 0 : 1;
        const row = leadE > 0.5 ? 2 : loopE > 0.4 ? 1 : 0;
        spawnBlock('left', col, row);
      } else if (rightEnergy > 0.12 || isBeat) {
        const col = Math.random() < 0.65 ? 3 : 2;
        const row = beatE > 0.5 ? 1 : bassE > 0.4 ? 0 : 2;
        spawnBlock('right', col, row);
      }
    }
  }

  function addSparks(sx, sy, col, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 340;
      sparks.push({ x: sx, y: sy, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, col, life: 1.0, r: 2.5 + Math.random() * 4.5 });
    }
  }

  function addSlicedHalves(sx, sy, size, col, angle) {
    const nx = -Math.sin(angle), ny = Math.cos(angle);
    for (const sign of [-1, 1]) {
      halves.push({
        x: sx + nx * sign * size * 0.16,
        y: sy + ny * sign * size * 0.16,
        vx: nx * sign * (130 + Math.random() * 90),
        vy: ny * sign * (130 + Math.random() * 90) - 60,
        rot: angle,
        vrot: sign * (3.2 + Math.random() * 2.5),
        size, col, sideSign: sign, life: 1.0,
      });
    }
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
      const tot = cuts + badCuts + misses;
      acc.textContent = tot ? `${Math.round((cuts / tot) * 100)}%` : '100%';
    }
  }

  // Project normalized 3D (-1..1, z in 0..1 where 1 = player hit plane) -> canvas px
  function project(nx, ny, z, w, h) {
    const cx = w * 0.5, cy = h * 0.52;
    const p = 0.14 + Math.pow(Math.max(0, z), 1.9) * 0.86;
    const spanX = Math.min(w * 0.44, h * 0.62);
    const spanY = h * 0.36;
    return {
      x: cx + nx * spanX * p,
      y: cy + ny * spanY * p,
      scale: p,
    };
  }

  function drawArrowBlock(x, y, sz, side, dir, alpha) {
    const c = SABER_COL[side];
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = alpha;
    ctx.shadowColor = c.main;
    ctx.shadowBlur = sz * 0.42;

    // 3D beveled glowing Beat Saber cube
    const r = sz * 0.18;
    const grad = ctx.createLinearGradient(-sz / 2, -sz / 2, sz / 2, sz / 2);
    grad.addColorStop(0, c.glow);
    grad.addColorStop(0.55, c.main);
    grad.addColorStop(1, '#120816');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(-sz / 2, -sz / 2, sz, sz, r);
    ctx.fill();

    ctx.lineWidth = Math.max(2, sz * 0.055);
    ctx.strokeStyle = c.core;
    ctx.stroke();

    // Inner bevel shine
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.roundRect(-sz * 0.4, -sz * 0.4, sz * 0.8, sz * 0.32, r * 0.6);
    ctx.fill();

    // Crisp White Directional Arrow or Dot
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = '#FFFFFF';
    ctx.shadowBlur = sz * 0.18;
    if (dir === 4) {
      ctx.beginPath();
      ctx.arc(0, 0, sz * 0.16, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const rot = dir === 0 ? 0 : dir === 1 ? Math.PI : dir === 2 ? -Math.PI / 2 : Math.PI / 2;
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(0, -sz * 0.28);
      ctx.lineTo(sz * 0.26, sz * 0.14);
      ctx.lineTo(0, sz * 0.04);
      ctx.lineTo(-sz * 0.26, sz * 0.14);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawSaber(side, w, h, dpr) {
    const s = sabers[side];
    const c = SABER_COL[side];
    const hiltX = side === 'left' ? w * 0.22 : w * 0.78;
    const hiltY = h * 0.96;
    const tip = project(s.x, s.y, 1.0, w, h);

    // Sweeping Laser Ribbon Trail!
    if (s.trail.length >= 2) {
      ctx.save();
      for (let i = 1; i < s.trail.length; i++) {
        const a = s.trail[i - 1], b = s.trail[i];
        const frac = i / s.trail.length;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(hiltX + (b.x - hiltX) * 0.24, hiltY + (b.y - hiltY) * 0.24);
        ctx.lineTo(hiltX + (a.x - hiltX) * 0.24, hiltY + (a.y - hiltY) * 0.24);
        ctx.closePath();
        ctx.fillStyle = c.main;
        ctx.globalAlpha = frac * 0.32;
        ctx.fill();
      }
      ctx.restore();
    }

    // Outer Neon Glow Blade
    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowColor = c.main;
    ctx.shadowBlur = (26 + s.flash * 24) * dpr;
    ctx.strokeStyle = c.main;
    ctx.lineWidth = (14 + s.flash * 6) * dpr;
    ctx.beginPath();
    ctx.moveTo(hiltX, hiltY);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();

    // Hot White Saber Core
    ctx.shadowBlur = 10 * dpr;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = (5.5 + s.flash * 2) * dpr;
    ctx.beginPath();
    ctx.moveTo(hiltX, hiltY);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();

    // Metallic Hilt Base
    const dx = tip.x - hiltX, dy = tip.y - hiltY;
    const len = Math.max(1, Math.hypot(dx, dy));
    const hx = hiltX + (dx / len) * Math.min(len * 0.22, 68 * dpr);
    const hy = hiltY + (dy / len) * Math.min(len * 0.22, 68 * dpr);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#1C2030';
    ctx.lineWidth = 16 * dpr;
    ctx.beginPath();
    ctx.moveTo(hiltX, hiltY);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    ctx.strokeStyle = c.glow;
    ctx.lineWidth = 3 * dpr;
    ctx.beginPath();
    ctx.moveTo(hx - (dy / len) * 8 * dpr, hy + (dx / len) * 8 * dpr);
    ctx.lineTo(hx + (dy / len) * 8 * dpr, hy - (dx / len) * 8 * dpr);
    ctx.stroke();

    // Tip reticle ring
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, (10 + s.flash * 8) * dpr, 0, Math.PI * 2);
    ctx.strokeStyle = c.core;
    ctx.lineWidth = 2.2 * dpr;
    ctx.globalAlpha = 0.85;
    ctx.stroke();
    ctx.restore();
  }

  function stepKeyboardSabers(dt) {
    // WASD -> Left Red Saber; Arrow keys -> Right Blue Saber
    const spd = 4.6;
    if (!sabers.left.stickActive && sabers.left.ptrId == null) {
      let lx = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
      let ly = (keys.has('s') ? 1 : 0) - (keys.has('w') ? 1 : 0);
      if (lx || ly) {
        sabers.left.tx = Math.max(-0.92, Math.min(0.15, sabers.left.tx + lx * spd * dt));
        sabers.left.ty = Math.max(-0.72, Math.min(0.72, sabers.left.ty + ly * spd * dt));
      }
    }
    if (!sabers.right.stickActive && sabers.right.ptrId == null) {
      let rx = (keys.has('arrowright') ? 1 : 0) - (keys.has('arrowleft') ? 1 : 0);
      let ry = (keys.has('arrowdown') ? 1 : 0) - (keys.has('arrowup') ? 1 : 0);
      if (rx || ry) {
        sabers.right.tx = Math.max(-0.15, Math.min(0.92, sabers.right.tx + rx * spd * dt));
        sabers.right.ty = Math.max(-0.72, Math.min(0.72, sabers.right.ty + ry * spd * dt));
      }
    }
  }

  function draw(nowMs) {
    if (!open || !ctx || !cvs) return;
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastT) * 0.001));
    lastT = nowMs;
    const nowSec = nowMs * 0.001;
    const bpm = getBpm();
    const eighthSec = (60 / bpm) * 0.5;
    beatAcc += dt;
    while (beatAcc >= eighthSec) {
      beatAcc -= eighthSec;
      spawnFromMix(nowSec);
    }

    const w = cvs.width, h = cvs.height;
    const dpr = w / Math.max(1, window.innerWidth);
    const cx = w * 0.5, cy = h * 0.52;

    // Smooth saber motion + velocity + trail update
    stepKeyboardSabers(dt);
    for (const side of ['left', 'right']) {
      const s = sabers[side];
      const ox = s.x, oy = s.y;
      const follow = 1 - Math.exp(-dt * 26);
      s.x += (s.tx - s.x) * follow;
      s.y += (s.ty - s.y) * follow;
      s.vx = (s.x - ox) / dt;
      s.vy = (s.y - oy) / dt;
      s.flash = Math.max(0, s.flash - dt * 5);
      const tip = project(s.x, s.y, 1.0, w, h);
      s.trail.push({ x: tip.x, y: tip.y });
      if (s.trail.length > 12) s.trail.shift();
    }

    // 1) Deep Beat Saber Arena Backdrop + Audio-Reactive Fog
    ctx.fillStyle = '#04050c';
    ctx.fillRect(0, 0, w, h);
    const vu = (window.__neoAudio && window.__neoAudio.shown) || [0, 0, 0, 0, 0];
    const energy = Math.min(1, (vu[0] + vu[1] + vu[2] + vu[3] + vu[4]) * 0.26);

    const gL = ctx.createRadialGradient(w * 0.2, cy, 10, w * 0.2, cy, w * 0.55);
    gL.addColorStop(0, `rgba(255,23,68,${(0.10 + (Number(vu[0]) || 0) * 0.22).toFixed(3)})`);
    gL.addColorStop(1, 'rgba(4,5,12,0)');
    ctx.fillStyle = gL; ctx.fillRect(0, 0, w, h);

    const gR = ctx.createRadialGradient(w * 0.8, cy, 10, w * 0.8, cy, w * 0.55);
    gR.addColorStop(0, `rgba(0,212,255,${(0.10 + (Number(vu[3]) || 0) * 0.22).toFixed(3)})`);
    gR.addColorStop(1, 'rgba(4,5,12,0)');
    ctx.fillStyle = gR; ctx.fillRect(0, 0, w, h);

    // 2) 3D Neon Perspective Tunnel & Floor Track
    const beatPhase = (nowSec * (bpm / 60)) % 1;
    ctx.save();
    for (let ring = 0; ring < 7; ring++) {
      const z = ((ring + beatPhase) / 7);
      const p1 = project(-1.02, -0.78, z, w, h);
      const p2 = project( 1.02,  0.78, z, w, h);
      ctx.strokeStyle = ring % 2 === 0 ? `rgba(255,23,68,${(0.07 + z * 0.18 + energy * 0.1).toFixed(3)})` : `rgba(0,212,255,${(0.07 + z * 0.18 + energy * 0.1).toFixed(3)})`;
      ctx.lineWidth = (1 + z * 2.2) * dpr;
      ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
    }
    // Tunnel corner laser rails
    for (const [cxn, cyn] of [[-1.02, -0.78], [1.02, -0.78], [-1.02, 0.78], [1.02, 0.78]]) {
      const a = project(cxn, cyn, 0.0, w, h);
      const b = project(cxn, cyn, 1.05, w, h);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = cxn < 0 ? 'rgba(255,23,68,0.28)' : 'rgba(0,212,255,0.28)';
      ctx.lineWidth = 2 * dpr; ctx.stroke();
    }
    // Subtle center split line for Left vs Right saber touch zones
    ctx.setLineDash([8 * dpr, 10 * dpr]);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath(); ctx.moveTo(cx, h * 0.14); ctx.lineTo(cx, h * 0.94); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 3) Update, Collide & Draw Flying 3D Blocks (far to near!)
    blocks.sort((a, b) => b.hitAt - a.hitAt);
    const baseBlockPx = Math.min(w, h) * 0.145;
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i];
      if (b.sliced) { blocks.splice(i, 1); continue; }
      const rem = b.hitAt - nowSec;
      const z = 1 - rem / TRAVEL_SEC;
      if (rem < -0.22) {
        misses++;
        combo = 0;
        energyBar = Math.max(0.08, energyBar - 0.06);
        const mp = project(b.x, b.y, 1.0, w, h);
        popups.push({ text: 'MISS', col: '#FF3B5C', x: mp.x, y: mp.y, life: 1.0 });
        updateHud();
        blocks.splice(i, 1);
        continue;
      }
      if (z < 0) continue;

      const pt = project(b.x, b.y, Math.min(1.08, z), w, h);
      const sz = baseBlockPx * pt.scale;

      // Check Saber Slice Collision when block is in the slash window!
      if (z >= 0.78 && z <= 1.12) {
        for (const sSide of ['left', 'right']) {
          const sb = sabers[sSide];
          const dist = Math.hypot(sb.x - b.x, sb.y - b.y);
          const speed = Math.hypot(sb.vx, sb.vy);
          if (dist < 0.30) {
            // Check color + cut direction
            const rightColor = sSide === b.side;
            let dirOk = b.dir === 4;
            if (!dirOk && speed > 0.35) {
              const dv = DIR_VEC[b.dir];
              const dot = (sb.vx * dv.x + sb.vy * dv.y) / speed;
              dirOk = dot > 0.25;
            } else if (!dirOk && dist < 0.18) {
              // Generous tap/hover slice if directly centered when using touch
              dirOk = true;
            }
            b.sliced = true;
            sb.flash = 1.0;
            const cutAng = speed > 0.25 ? Math.atan2(sb.vy, sb.vx) : (b.dir === 2 || b.dir === 3 ? 0 : Math.PI / 2);
            if (rightColor && dirOk) {
              cuts++;
              combo++;
              if (combo > maxCombo) maxCombo = combo;
              energyBar = Math.min(1, energyBar + 0.04);
              const mult = Math.min(8, 1 + Math.floor(combo / 8));
              const centerBonus = Math.max(0, 1 - dist / 0.30);
              const swingBonus = Math.min(1, speed / 3.0);
              const pts = Math.round(70 + centerBonus * 30 + swingBonus * 15); // Beat Saber max 115!
              score += pts * mult;
              if (score > highScore) {
                highScore = score;
                try { localStorage.setItem('om-dropbeat-hi', String(highScore)); } catch {}
              }
              const col = SABER_COL[b.side].main;
              addSlicedHalves(pt.x, pt.y, sz, col, cutAng);
              addSparks(pt.x, pt.y, col, 20);
              popups.push({ text: `${pts}`, sub: pts >= 105 ? 'PERFECT' : '', col: pts >= 105 ? '#39FF9E' : '#FFFFFF', x: pt.x, y: pt.y, life: 1.0 });
              window.OMGamepad?.pulse?.(pts >= 105 ? 0.65 : 0.38, 65);
              if (navigator.vibrate) navigator.vibrate(pts >= 105 ? 20 : 12);
            } else {
              badCuts++;
              combo = 0;
              energyBar = Math.max(0.08, energyBar - 0.05);
              addSparks(pt.x, pt.y, '#FFAA00', 10);
              popups.push({ text: 'BAD CUT', col: '#FFAA00', x: pt.x, y: pt.y, life: 1.0 });
              window.OMGamepad?.pulse?.(0.25, 45, 0.7);
            }
            updateHud();
            break;
          }
        }
      }
      if (!b.sliced) drawArrowBlock(pt.x, pt.y, sz, b.side, b.dir, Math.min(1, z * 2.2));
    }

    // 4) Sliced Flying Cube Halves!
    for (let i = halves.length - 1; i >= 0; i--) {
      const hf = halves[i];
      hf.life -= dt * 2.1;
      if (hf.life <= 0) { halves.splice(i, 1); continue; }
      hf.x += hf.vx * dt * dpr;
      hf.y += hf.vy * dt * dpr;
      hf.vy += 420 * dt * dpr;
      hf.rot += hf.vrot * dt;
      ctx.save();
      ctx.translate(hf.x, hf.y);
      ctx.rotate(hf.rot);
      ctx.globalAlpha = hf.life;
      ctx.fillStyle = hf.col;
      ctx.shadowColor = hf.col;
      ctx.shadowBlur = 14 * dpr;
      const hw = hf.size, hh = hf.size * 0.44;
      ctx.fillRect(-hw / 2, hf.sideSign > 0 ? 2 : -hh - 2, hw, hh);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-hw / 2, hf.sideSign > 0 ? 2 : -5, hw, 3);
      ctx.restore();
    }

    // 5) Sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i];
      sp.life -= dt * 2.6;
      if (sp.life <= 0) { sparks.splice(i, 1); continue; }
      sp.x += sp.vx * dt * dpr;
      sp.y += sp.vy * dt * dpr;
      sp.vy += 320 * dt * dpr;
      ctx.globalAlpha = sp.life;
      ctx.fillStyle = sp.col;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.r * dpr * sp.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 6) Dual Glowing Laser Sabers (Left Red + Right Blue!)
    drawSaber('left', w, h, dpr);
    drawSaber('right', w, h, dpr);

    // 7) Floating Beat Saber Score Popups (115 / PERFECT / BAD CUT)
    for (let i = popups.length - 1; i >= 0; i--) {
      const pp = popups[i];
      pp.life -= dt * 1.9;
      if (pp.life <= 0) { popups.splice(i, 1); continue; }
      pp.y -= 48 * dt * dpr;
      ctx.save();
      ctx.globalAlpha = Math.min(1, pp.life * 1.4);
      ctx.textAlign = 'center';
      ctx.fillStyle = pp.col;
      ctx.shadowColor = pp.col;
      ctx.shadowBlur = 14 * dpr;
      ctx.font = `900 ${Math.round(28 * dpr)}px system-ui, sans-serif`;
      ctx.fillText(pp.text, pp.x, pp.y);
      if (pp.sub) {
        ctx.font = `800 ${Math.round(12 * dpr)}px system-ui, sans-serif`;
        ctx.fillText(pp.sub, pp.x, pp.y + 18 * dpr);
      }
      ctx.restore();
    }

    // Bottom energy bar
    const bw = Math.min(w * 0.42, 340 * dpr);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(cx - bw / 2, h - 18 * dpr, bw, 6 * dpr);
    const eg = ctx.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
    eg.addColorStop(0, '#FF1744'); eg.addColorStop(1, '#00D4FF');
    ctx.fillStyle = eg;
    ctx.fillRect(cx - bw / 2, h - 18 * dpr, bw * energyBar, 6 * dpr);

    rafId = requestAnimationFrame(draw);
  }

  // Multi-touch + Mouse Saber Control: Left half -> Red Left Saber, Right half -> Blue Right Saber!
  function mapPointerToSaber(clientX, clientY, side) {
    const nx = (clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = (clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    const s = sabers[side];
    s.tx = Math.max(-0.96, Math.min(0.96, nx));
    s.ty = Math.max(-0.78, Math.min(0.78, ny));
  }

  function onPtrDown(e) {
    if (!open || e.target.closest('button')) return;
    const side = e.clientX < window.innerWidth * 0.5 ? 'left' : 'right';
    sabers[side].ptrId = e.pointerId;
    sabers[side].stickActive = false;
    mapPointerToSaber(e.clientX, e.clientY, side);
  }
  function onPtrMove(e) {
    if (!open) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      // Hovering mouse smoothly swings the saber on whichever half the mouse is on (right half = Blue, left half = Red!)
      const side = e.clientX < window.innerWidth * 0.5 ? 'left' : 'right';
      mapPointerToSaber(e.clientX, e.clientY, side);
      return;
    }
    if (sabers.left.ptrId === e.pointerId) mapPointerToSaber(e.clientX, e.clientY, 'left');
    else if (sabers.right.ptrId === e.pointerId) mapPointerToSaber(e.clientX, e.clientY, 'right');
  }
  function onPtrUp(e) {
    if (sabers.left.ptrId === e.pointerId) sabers.left.ptrId = null;
    if (sabers.right.ptrId === e.pointerId) sabers.right.ptrId = null;
  }
  function onKeyDown(e) {
    if (!open) return;
    if (e.key === 'Escape') { close(); return; }
    keys.add((e.key || '').toLowerCase());
  }
  function onKeyUp(e) { keys.delete((e.key || '').toLowerCase()); }

  function launch() {
    if (open) return;
    ensureStyle();
    open = true;
    blocks = []; halves = []; sparks = []; popups = [];
    score = 0; combo = 0; maxCombo = 0; cuts = 0; badCuts = 0; misses = 0;
    energyBar = 0.75; beatAcc = 0; stepCount = 0;
    sabers.left.trail = []; sabers.right.trail = [];

    el = document.createElement('div');
    el.id = 'om-db';
    el.innerHTML = `
      <canvas id="om-db-cvs"></canvas>
      <div class="db-top">
        <span class="db-logo">⚔️ DROPBEAT SABER</span>
        <button class="db-btn mix" id="db-mix">🎲 NEW MIX</button>
        <div class="db-stats">
          <span class="db-stat">SCORE <b id="db-score">0</b></span>
          <span class="db-stat">COMBO <b id="db-combo">0×</b></span>
          <span class="db-stat">ACC <b id="db-acc">100%</b></span>
          <span class="db-stat">BEST <b id="db-hi">${highScore.toLocaleString()}</b></span>
        </div>
        <button class="db-btn" id="db-close">✕ EXIT</button>
      </div>
      <div class="db-zones">
        <span class="zl">◀ LEFT SIDE / L-STICK / WASD<br>RED LEFT SABER</span>
        <span class="zr">RIGHT SIDE / R-STICK / MOUSE ▶<br>BLUE RIGHT SABER</span>
      </div>`;
    document.body.appendChild(el);
    cvs = el.querySelector('#om-db-cvs');
    ctx = cvs.getContext('2d');
    resize();
    el.querySelector('#db-close').onclick = close;
    el.querySelector('#db-mix').onclick = async () => {
      for (let i = 0; i < 5; i++) await fetch('/api/digital/clear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pad: i }) });
      await ensureMusicPlaying();
    };
    cvs.addEventListener('pointerdown', onPtrDown);
    window.addEventListener('pointermove', onPtrMove);
    window.addEventListener('pointerup', onPtrUp);
    window.addEventListener('pointercancel', onPtrUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', resize);
    fetch('/api/discord/activity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: 'DropBeat Saber' }) }).catch(() => {});
    ensureMusicPlaying();
    lastT = performance.now();
    rafId = requestAnimationFrame(draw);
  }

  function close() {
    if (!open) return;
    open = false;
    cancelAnimationFrame(rafId);
    window.removeEventListener('pointermove', onPtrMove);
    window.removeEventListener('pointerup', onPtrUp);
    window.removeEventListener('pointercancel', onPtrUp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('resize', resize);
    fetch('/api/discord/activity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: '' }) }).catch(() => {});
    if (el) { el.remove(); el = null; }
    cvs = null; ctx = null;
  }

  // Controller dual-stick hook: Left Stick -> Red Left Saber, Right Stick -> Blue Right Saber
  function setSaberStick(side, ax, ay) {
    const s = sabers[side];
    if (!s) return;
    const mag = Math.hypot(ax, ay);
    if (mag > 0.12) {
      s.stickActive = true;
      const baseX = side === 'left' ? -0.44 : 0.44;
      s.tx = Math.max(-0.92, Math.min(0.92, baseX + ax * 0.56));
      s.ty = Math.max(-0.72, Math.min(0.72, ay * 0.68));
    } else if (s.stickActive) {
      s.stickActive = false;
      s.tx = side === 'left' ? -0.44 : 0.44;
      s.ty = 0.08;
    }
  }

  window.OMDropBeat = { open: launch, close, isOpen: () => open, setSaberStick };
})();
