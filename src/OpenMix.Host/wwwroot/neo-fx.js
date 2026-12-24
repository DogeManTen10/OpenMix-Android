// OpenMix Neo — Flagship Zero-Flicker 60fps Audio-Reactive Concert Reactor Backdrop
// Strictly active ONLY when body.ui-neo is enabled; hides & pauses cleanly in Classic DropMix.
(() => {
  const STEM_COLS = [
    [255, 230, 0],    // Slot 1: Solar Gold (Lead)
    [255, 30, 138],   // Slot 2: Hyper Magenta (Loop)
    [0, 229, 255],    // Slot 3: Electric Cyan (Center)
    [45, 165, 255],   // Slot 4: Cobalt Blue (Beat)
    [57, 255, 136],   // Slot 5: Neon Emerald (Bass)
  ];
  const PALETTE = ['#00E5FF', '#FF1E8A', '#FFE600', '#39FF88', '#A78BFA'];

  let canvas = null, ctx = null, w = 0, h = 0, gridZ = 0, lastT = performance.now();
  let smoothBeat = 0, smoothEnergy = 0, lastBeatInt = -1;
  const smoothStems = [0, 0, 0, 0, 0];
  const rings = [];
  const comets = [];
  let nextCometAt = 2.0;

  const bokeh = Array.from({ length: 42 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 1.2 + Math.random() * 4.2,
    vy: 0.015 + Math.random() * 0.045,
    vx: (Math.random() - 0.5) * 0.014,
    c: PALETTE[Math.floor(Math.random() * PALETTE.length)],
    ph: Math.random() * Math.PI * 2,
    a: 0.14 + Math.random() * 0.28,
  }));
  const matrixCols = Array.from({ length: 34 }, (_, i) => ({
    x: (i + 0.5) / 34,
    y: Math.random(),
    spd: 0.16 + Math.random() * 0.32,
    len: 7 + Math.floor(Math.random() * 10),
    seed: Math.floor(Math.random() * 999),
  }));
  const MATRIX_CHARS = '01ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾐｸｽ';

  function ensureCanvas() {
    if (canvas && canvas.isConnected) return true;
    const wrap = document.getElementById('ostage-wrap');
    if (!wrap) return false;
    canvas = document.getElementById('neo-fx-canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'neo-fx-canvas';
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0;display:block;transform:translateZ(0);';
      wrap.insertBefore(canvas, wrap.firstChild);
    }
    ctx = canvas.getContext('2d', { alpha: false });
    resize();
    return !!ctx;
  }

  function resize() {
    if (!canvas) return;
    const scale = 0.5;
    w = Math.max(360, Math.round(window.innerWidth * scale));
    h = Math.max(200, Math.round(window.innerHeight * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }
  window.addEventListener('resize', resize);

  function drawSolar(dt, t) {
    const cx = w * 0.5, cy = h * 0.44;
    // 1) Deep Volcanic Obsidian Space Backdrop
    const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.78);
    bg.addColorStop(0, '#1e0828');
    bg.addColorStop(0.42, '#0d0414');
    bg.addColorStop(1, '#040208');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 2) Live Ultraviolet & Molten Plasma Corona Glow
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const eR = Math.min(w, h) * (0.21 + smoothBeat * 0.018);
    const halo = ctx.createRadialGradient(cx, cy, eR * 0.82, cx, cy, eR * (2.6 + smoothEnergy * 0.6));
    halo.addColorStop(0, `rgba(255, 240, 170, ${(0.55 + smoothBeat * 0.25).toFixed(3)})`);
    halo.addColorStop(0.22, `rgba(255, 110, 0, ${(0.34 + smoothEnergy * 0.22).toFixed(3)})`);
    halo.addColorStop(0.55, `rgba(180, 41, 255, ${(0.18 + smoothEnergy * 0.14).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    // 3) 24 Dynamic Solar Prominence Flare Rays reacting to the 5 Stems!
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2 + t * 0.14;
      const st = smoothStems[i % 5];
      const wave = 0.5 + 0.5 * Math.sin(t * 2.2 + i * 1.3);
      const len = eR * (1.28 + st * 0.95 + wave * 0.26 + smoothBeat * 0.28);
      const spread = 0.055 + st * 0.03;
      const rg = ctx.createLinearGradient(cx + Math.cos(ang) * eR, cy + Math.sin(ang) * eR, cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
      rg.addColorStop(0, i % 3 === 0 ? 'rgba(255,248,200,0.68)' : 'rgba(255,106,0,0.56)');
      rg.addColorStop(0.6, 'rgba(180,41,255,0.22)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang - spread) * (eR * 0.96), cy + Math.sin(ang - spread) * (eR * 0.96));
      ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
      ctx.lineTo(cx + Math.cos(ang + spread) * (eR * 0.96), cy + Math.sin(ang + spread) * (eR * 0.96));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 4) Pitch-Black Eclipsed Moon Core + Blazing Diamond Ring Rim
    ctx.save();
    ctx.fillStyle = '#05020a';
    ctx.beginPath();
    ctx.arc(cx, cy, eR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFD000';
    ctx.lineWidth = 2.4 + smoothBeat * 2.0;
    ctx.beginPath();
    ctx.arc(cx, cy, eR + 1, 0, Math.PI * 2);
    ctx.stroke();

    // Diamond-ring glint on upper-right edge
    ctx.globalCompositeOperation = 'lighter';
    const dx = cx + Math.cos(-0.65) * eR, dy = cy + Math.sin(-0.65) * eR;
    const dg = ctx.createRadialGradient(dx, dy, 0, dx, dy, eR * (0.45 + smoothBeat * 0.2));
    dg.addColorStop(0, 'rgba(255, 255, 240, 0.92)');
    dg.addColorStop(0.35, 'rgba(255, 190, 50, 0.45)');
    dg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = dg;
    ctx.fillRect(dx - eR, dy - eR, eR * 2, eR * 2);

    // 5) Rising Incandescent Solar Embers
    const boost = 1 + smoothEnergy * 1.7 + smoothBeat * 1.1;
    for (let i = 0; i < bokeh.length; i++) {
      const s = bokeh[i];
      s.y -= s.vy * 0.85 * dt * boost;
      s.x += (s.vx + Math.sin(t * 1.1 + s.ph) * 0.01) * dt;
      if (s.y < -0.05) { s.y = 1.05; s.x = Math.random(); }
      if (s.x < -0.05) s.x = 1.05;
      if (s.x > 1.05) s.x = -0.05;
      ctx.fillStyle = i % 3 === 0 ? '#FFF7C2' : (i % 3 === 1 ? '#FF6A00' : '#B429FF');
      ctx.globalAlpha = s.a * (0.75 + smoothEnergy * 0.55);
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r * (0.85 + smoothBeat * 0.3), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawHyper(dt, t) {
    // Ultra-fast 8-call 60/120fps Crimson Titanium Studio Backdrop (ZERO lag!)
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#13141e');
    bg.addColorStop(0.55, '#0c0d14');
    bg.addColorStop(1, '#08090e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 2 soft slow-drifting studio spotlights (Crimson Ruby & Warm Coral)
    ctx.save();
    const r1 = Math.min(w, h) * (0.58 + smoothBeat * 0.08);
    const x1 = w * (0.25 + Math.sin(t * 0.35) * 0.08), y1 = h * 0.28;
    const g1 = ctx.createRadialGradient(x1, y1, 0, x1, y1, r1);
    g1.addColorStop(0, `rgba(255, 46, 76, ${(0.20 + smoothEnergy * 0.14).toFixed(3)})`);
    g1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g1; ctx.fillRect(0, 0, w, h);

    const x2 = w * (0.76 + Math.cos(t * 0.30) * 0.08), y2 = h * 0.72;
    const g2 = ctx.createRadialGradient(x2, y2, 0, x2, y2, r1 * 0.9);
    g2.addColorStop(0, `rgba(255, 122, 89, ${(0.14 + smoothBeat * 0.12).toFixed(3)})`);
    g2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g2; ctx.fillRect(0, 0, w, h);

    // 5 subtle stem-reactive vertical light columns behind the 5 deck lanes
    for (let k = 0; k < 5; k++) {
      const st = smoothStems[k];
      if (st < 0.02) continue;
      const cx = w * (0.14 + k * 0.18), colW = w * 0.08;
      ctx.fillStyle = k === 2 ? 'rgba(255,255,255,0.08)' : 'rgba(255,46,76,0.10)';
      ctx.globalAlpha = Math.min(0.9, st * 1.1);
      ctx.fillRect(cx - colW * 0.5, h * (0.85 - st * 0.55), colW, h * (st * 0.55));
    }

    // 1 clean crimson studio oscilloscope ribbon across center
    ctx.globalAlpha = 0.45 + smoothEnergy * 0.35;
    ctx.strokeStyle = '#FF2E4C'; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i <= 36; i++) {
      const u = i / 36, st = smoothStems[Math.min(4, Math.floor(u * 5))];
      const y = h * 0.52 + Math.sin(u * 12 + t * 3.0) * (5 + st * 34 + smoothBeat * 12) * Math.sin(u * Math.PI);
      if (i === 0) ctx.moveTo(u * w, y); else ctx.lineTo(u * w, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  let m3CacheAt = 0, m3Surf = '#12131A', m3Pri = '#D0BCFF', m3Ter = '#EFB8C8', m3Sec = '#4F378B', m3SecC = '#4A4458', m3TerC = '#633B48';
  let m3Phase = 0, m3FastE = 0;
  const m3StemSpring = [0, 0, 0, 0, 0];
  const m3StemVel    = [0, 0, 0, 0, 0];
  function drawM3(dt, t) {
    if (t - m3CacheAt > 1.0) {
      m3CacheAt = t;
      const cs = getComputedStyle(document.documentElement);
      m3Surf = (cs.getPropertyValue('--m3-surf')  || '#12131A').trim() || '#12131A';
      m3Pri  = (cs.getPropertyValue('--m3-pri')   || '#D0BCFF').trim() || '#D0BCFF';
      m3Ter  = (cs.getPropertyValue('--m3-ter')   || '#EFB8C8').trim() || '#EFB8C8';
      m3Sec  = (cs.getPropertyValue('--m3-pri-c') || '#4F378B').trim() || '#4F378B';
      m3SecC = (cs.getPropertyValue('--m3-sec-c') || '#4A4458').trim() || '#4A4458';
      m3TerC = (cs.getPropertyValue('--m3-ter-c') || '#633B48').trim() || '#633B48';
    }

    // Snappy Real 5-Stem Audio Spring Physics (fluid, responsive, zero fake jumping!)
    const aud = window.__neoAudio || { shown: [0, 0, 0, 0, 0] };
    const rawLv = aud.shown || [0, 0, 0, 0, 0];
    let instE = 0;
    for (let k = 0; k < 5; k++) {
      const target = Math.min(1, Math.pow(Math.max(0, rawLv[k] || 0), 0.48) * 1.25);
      const force = (target - m3StemSpring[k]) * 82;
      m3StemVel[k] = (m3StemVel[k] + force * dt) * Math.exp(-dt * 9.0);
      m3StemSpring[k] = Math.max(0, Math.min(1.3, m3StemSpring[k] + m3StemVel[k] * dt));
      instE += target;
    }
    instE = Math.min(1, instE * 0.30);
    m3FastE += (instE - m3FastE) * (1 - Math.exp(-dt * (instE > m3FastE ? 16 : 4.5)));
    m3Phase += dt * (0.45 + m3FastE * 2.8);

    // 1) Deep Velvety Material You Surface Base
    ctx.fillStyle = m3Surf;
    ctx.fillRect(0, 0, w, h);

    // 2) Music-Reactive 4-Corner Dynamic-Color Mesh Gradient
    ctx.save();
    const swell = 1 + m3FastE * 0.42;
    const clouds = [
      { x: w * (0.14 + Math.sin(t * 0.25) * 0.08), y: h * (0.18 + Math.cos(t * 0.20) * 0.07), r: Math.max(w, h) * (0.48 + m3StemSpring[0] * 0.28) * swell, c: m3Sec,  a: 0.34 + m3StemSpring[0] * 0.44 },
      { x: w * (0.86 + Math.cos(t * 0.22) * 0.08), y: h * (0.22 + Math.sin(t * 0.26) * 0.07), r: Math.max(w, h) * (0.46 + m3StemSpring[4] * 0.30) * swell, c: m3TerC, a: 0.30 + m3StemSpring[4] * 0.46 },
      { x: w * (0.50 + Math.sin(t * 0.18 + 1) * 0.10), y: h * (0.44 + Math.cos(t * 0.21) * 0.07), r: Math.max(w, h) * (0.38 + m3StemSpring[2] * 0.32) * swell, c: m3Pri,  a: 0.10 + m3StemSpring[2] * 0.38 + m3FastE * 0.14 },
      { x: w * (0.28 + Math.cos(t * 0.19 + 2) * 0.09), y: h * 0.86, r: Math.max(w, h) * (0.44 + m3StemSpring[1] * 0.26) * swell, c: m3SecC, a: 0.28 + m3StemSpring[1] * 0.36 },
    ];
    for (let i = 0; i < clouds.length; i++) {
      const b = clouds[i];
      const rg = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
      rg.addColorStop(0, b.c); rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = Math.min(0.86, b.a);
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
    }

    // 3) Reactive Rotating Material 3 Expressive 12-Scallop Center Bloom
    const cx = w * 0.5, cy = h * 0.44;
    const scR = Math.min(w, h) * (0.28 + m3FastE * 0.18 + m3StemSpring[2] * 0.12);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(m3Phase * 0.18);
    ctx.beginPath();
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const rad = scR * (1 + (0.075 + m3FastE * 0.05) * Math.sin(a * 12));
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, scR * 1.1);
    sg.addColorStop(0, m3Pri); sg.addColorStop(0.68, m3Sec); sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.globalAlpha = Math.min(0.42, 0.10 + m3FastE * 0.28);
    ctx.fill();
    ctx.strokeStyle = m3Pri;
    ctx.globalAlpha = Math.min(0.55, 0.08 + m3FastE * 0.42);
    ctx.lineWidth = 2.0 + m3FastE * 2.2;
    ctx.stroke();
    ctx.restore();

    // 4) 3 Lush Stem-Reactive Material You Landscape Waves w/ Luminous Crest Highlights!
    const sampleStem = u => {
      const pos = u * 4, i0 = Math.min(4, Math.floor(pos)), i1 = Math.min(4, i0 + 1), f = pos - i0;
      const sf = (1 - Math.cos(f * Math.PI)) * 0.5;
      return m3StemSpring[i0] * (1 - sf) + m3StemSpring[i1] * sf;
    };
    const hills = [
      { baseY: h * 0.64, col: m3Sec,  crest: m3Pri, a: 0.34 + m3FastE * 0.30, freq: 2.4, spd: 0.95, gain: 88 },
      { baseY: h * 0.74, col: m3TerC, crest: m3Ter, a: 0.38 + m3FastE * 0.32, freq: 3.0, spd: -0.78, gain: 78 },
      { baseY: h * 0.84, col: m3Pri,  crest: m3Pri, a: 0.22 + m3FastE * 0.30, freq: 3.6, spd: 1.15, gain: 64 },
    ];
    for (let l = 0; l < hills.length; l++) {
      const hl = hills[l];
      const hg = ctx.createLinearGradient(0, hl.baseY - 95, 0, h);
      hg.addColorStop(0, hl.col);
      hg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = hg;
      ctx.globalAlpha = Math.min(0.72, hl.a);
      ctx.beginPath();
      ctx.moveTo(0, h);
      const pts = [];
      for (let i = 0; i <= 40; i++) {
        const u = i / 40;
        const st = sampleStem(u);
        const swellY = Math.sin(u * hl.freq * Math.PI + m3Phase * hl.spd + l * 1.8) * (10 + st * hl.gain * 0.65);
        const liftY = st * hl.gain * (0.45 + 0.55 * Math.sin(u * Math.PI));
        const py = hl.baseY + swellY - liftY;
        pts.push([u * w, py]);
        ctx.lineTo(u * w, py);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Soft glowing crest highlight along each wave edge so motion reads super clearly!
      ctx.strokeStyle = hl.crest;
      ctx.globalAlpha = Math.min(0.72, 0.14 + m3FastE * 0.52);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]); else ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSakura(dt, t) {
    const cx = w * 0.5, horY = h * 0.66;
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#13071d'); bg.addColorStop(0.55, '#271038'); bg.addColorStop(1, '#100618');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

    // Pastel Rose Moon
    const mR = Math.min(w, h) * (0.20 + smoothBeat * 0.02);
    const mY = h * 0.30;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const mg = ctx.createRadialGradient(cx, mY, 0, cx, mY, mR * 2.4);
    mg.addColorStop(0, 'rgba(255, 190, 224, 0.36)');
    mg.addColorStop(0.5, 'rgba(255, 105, 180, 0.14)');
    mg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mg; ctx.fillRect(0, 0, w, h);
    ctx.restore();
    ctx.fillStyle = '#FFE4F2'; ctx.globalAlpha = 0.82;
    ctx.beginPath(); ctx.arc(cx, mY, mR, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;

    // Rose water ripples at bottom
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const y = horY + i * ((h - horY) / 6);
      const rw = w * (0.28 + Math.sin(t * 1.1 + i) * 0.08 + smoothEnergy * 0.15);
      ctx.strokeStyle = `rgba(255, 168, 214, ${(0.24 - i * 0.03 + smoothBeat * 0.1).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(cx - rw, y); ctx.lineTo(cx + rw, y); ctx.stroke();
    }
    // Swaying Sakura Petals
    const wind = 1 + smoothEnergy * 1.8 + smoothBeat * 1.2;
    for (let i = 0; i < bokeh.length; i++) {
      const s = bokeh[i];
      s.y += (0.022 + s.vy * 0.7) * dt * wind;
      s.x += (0.028 + Math.sin(t * 1.4 + s.ph) * 0.024) * dt * wind;
      if (s.y > 1.06) { s.y = -0.06; s.x = Math.random(); }
      if (s.x > 1.06) s.x = -0.06;
      ctx.save();
      ctx.translate(s.x * w, s.y * h);
      ctx.rotate(t * 0.9 + s.ph);
      ctx.fillStyle = i % 2 === 0 ? '#FFB8DE' : '#FF78BC';
      ctx.globalAlpha = 0.45 + smoothEnergy * 0.3;
      ctx.beginPath(); ctx.ellipse(0, 0, s.r * 1.7, s.r * 0.85, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawMatrix(dt, t) {
    ctx.fillStyle = '#020804'; ctx.fillRect(0, 0, w, h);
    const speed = 1 + smoothEnergy * 1.6 + smoothBeat * 1.1;
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < matrixCols.length; i++) {
      const col = matrixCols[i];
      col.y = (col.y + col.spd * dt * speed) % 1.35;
      const px = col.x * w;
      const headY = (col.y - 0.15) * h;
      for (let k = 0; k < col.len; k++) {
        const cy = headY - k * 13;
        if (cy < -14 || cy > h + 14) continue;
        const ch = MATRIX_CHARS[(col.seed + k + Math.floor(t * 6)) % MATRIX_CHARS.length];
        const a = Math.max(0, (1 - k / col.len) * (0.48 + smoothEnergy * 0.35));
        ctx.fillStyle = k === 0 ? `rgba(200, 255, 220, ${Math.min(0.95, a + 0.35).toFixed(2)})` : `rgba(0, 255, 102, ${a.toFixed(2)})`;
        ctx.fillText(ch, px, cy);
      }
    }
    // Live green oscilloscope horizon
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(0, 255, 102, ${(0.55 + smoothBeat * 0.35).toFixed(2)})`;
    ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i <= 44; i++) {
      const u = i / 44, st = smoothStems[Math.min(4, Math.floor(u * 5))];
      const y = h * 0.56 + Math.sin(u * 18 + t * 4.5) * (5 + st * 42 + smoothBeat * 14) * Math.sin(u * Math.PI);
      if (i === 0) ctx.moveTo(u * w, y); else ctx.lineTo(u * w, y);
    }
    ctx.stroke(); ctx.restore();
  }

  function drawVapor(dt, t) {
    const cx = w * 0.5, horY = h * 0.58;
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#120329'); bg.addColorStop(0.54, '#36094d'); bg.addColorStop(0.60, '#190530'); bg.addColorStop(1, '#070216');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

    // 80s Wireframe Twin Mountain Peaks on Horizon
    ctx.save();
    ctx.fillStyle = '#0e0320'; ctx.strokeStyle = '#00F0FF'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, horY);
    const peaks = [0.08,0.18,0.30,0.44,0.56,0.70,0.82,0.92,1.0];
    const pH    = [0.11,0.22,0.12,0.06,0.07,0.15,0.24,0.13,0.0];
    for (let i = 0; i < peaks.length; i++) ctx.lineTo(w * peaks[i], horY - h * (pH[i] + smoothBeat * 0.015));
    ctx.lineTo(w, horY); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();

    // Hot-Pink & Cyan Outrun Perspective Grid
    gridZ = (gridZ + dt * (120 / 60) * (0.40 + smoothEnergy * 0.55)) % 1;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 42, 133, 0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, horY); ctx.lineTo(w, horY); ctx.stroke();
    const ga = 0.22 + smoothEnergy * 0.16 + smoothBeat * 0.1;
    ctx.strokeStyle = `rgba(0, 240, 255, ${ga.toFixed(3)})`; ctx.lineWidth = 1.2;
    for (let i = -12; i <= 12; i++) {
      ctx.beginPath(); ctx.moveTo(cx + (i / 12) * w * 0.22, horY); ctx.lineTo(cx + (i / 12) * w * 1.9, h); ctx.stroke();
    }
    for (let r = 0; r < 9; r++) {
      const f = (r + gridZ) / 9, y = horY + f * f * (h - horY);
      ctx.strokeStyle = `rgba(255, 42, 133, ${(ga * (0.3 + f)).toFixed(3)})`;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    // Starfield sparkles
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 24; i++) {
      const s = bokeh[i];
      ctx.globalAlpha = 0.25 + 0.45 * Math.abs(Math.sin(t * 2 + s.ph));
      ctx.fillRect(s.x * w, (s.y * 0.46) * h, 2, 2);
    }
    ctx.restore();
  }

  function drawArctic(dt, t) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#020a18'); bg.addColorStop(0.55, '#071c36'); bg.addColorStop(1, '#030b18');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

    // Undulating Northern Lights Aurora Curtains
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const aCols = ['rgba(98, 236, 255, 0.24)', 'rgba(123, 255, 206, 0.20)', 'rgba(143, 155, 255, 0.22)'];
    for (let c = 0; c < 3; c++) {
      const ag = ctx.createLinearGradient(0, h * 0.06, 0, h * 0.56);
      ag.addColorStop(0, 'rgba(0,0,0,0)'); ag.addColorStop(0.45, aCols[c]); ag.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = ag;
      ctx.beginPath(); ctx.moveTo(0, h * 0.55);
      for (let i = 0; i <= 24; i++) {
        const u = i / 24, st = smoothStems[Math.min(4, Math.floor(u * 5))];
        const y = h * (0.18 + c * 0.08) + Math.sin(u * 6 + t * (0.7 + c * 0.25) + c * 2) * (24 + st * 32 + smoothBeat * 14);
        ctx.lineTo(u * w, y);
      }
      ctx.lineTo(w, h * 0.62); ctx.closePath(); ctx.fill();
    }
    // Drifting Crystalline Diamond Snowflakes
    const boost = 1 + smoothEnergy * 1.2;
    for (let i = 0; i < bokeh.length; i++) {
      const s = bokeh[i];
      s.y += (0.014 + s.vy * 0.55) * dt * boost;
      s.x += Math.sin(t * 0.8 + s.ph) * 0.012 * dt;
      if (s.y > 1.05) { s.y = -0.05; s.x = Math.random(); }
      const px = s.x * w, py = s.y * h, r = s.r * (0.9 + smoothBeat * 0.35);
      ctx.fillStyle = i % 2 === 0 ? '#E8FCFF' : '#62ECFF';
      ctx.globalAlpha = 0.32 + smoothEnergy * 0.35;
      ctx.beginPath(); ctx.moveTo(px, py - r); ctx.lineTo(px + r, py); ctx.lineTo(px, py + r); ctx.lineTo(px - r, py); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function drawArcade(dt, t) {
    ctx.fillStyle = '#09051c'; ctx.fillRect(0, 0, w, h);
    // Blocky 8-Bit Quantized Spectrum Cityscape Bars reacting to all 5 stems!
    const bars = 20, bw = w / bars;
    const cols = ['#FFE600', '#FF2E54', '#00E5FF', '#39FF14'];
    ctx.save();
    for (let i = 0; i < bars; i++) {
      const st = smoothStems[Math.min(4, Math.floor((i / bars) * 5))];
      const wave = 0.25 + 0.25 * Math.sin(i * 0.9 + t * 3.2);
      const blocks = Math.max(1, Math.min(12, Math.floor((wave + st * 1.45 + smoothBeat * 0.35) * 7)));
      const col = cols[i % 4];
      for (let b = 0; b < blocks; b++) {
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.16 + (b / 12) * 0.26;
        ctx.fillRect(i * bw + 3, h - (b + 1) * 14, bw - 6, 10);
      }
    }
    // Floating 8-bit Pixel Sparks
    for (let i = 0; i < 26; i++) {
      const s = bokeh[i];
      s.y -= s.vy * dt * (1.2 + smoothEnergy * 2.0);
      if (s.y < -0.05) { s.y = 1.05; s.x = Math.random(); }
      ctx.fillStyle = cols[i % 4];
      ctx.globalAlpha = 0.45 + smoothBeat * 0.35;
      const sz = Math.round(3 + (i % 3) * 2);
      ctx.fillRect(Math.round(s.x * w), Math.round(s.y * h), sz, sz);
    }
    // Subtle CRT scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.globalAlpha = 1;
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
    ctx.restore();
  }

  function draw(now) {
    requestAnimationFrame(draw);
    const cl = document.body.classList;
    const hideForCol = cl.contains('scr-collection') || !!document.getElementById('dk-layer');
    const theme = hideForCol ? null
      : cl.contains('ui-neo') ? 'neo'
      : cl.contains('ui-hyper') ? 'hyper'
      : cl.contains('ui-m3') ? 'm3'
      : cl.contains('ui-solar') ? 'solar'
      : cl.contains('ui-sakura') ? 'sakura'
      : cl.contains('ui-matrix') ? 'matrix'
      : cl.contains('ui-vapor') ? 'vapor'
      : cl.contains('ui-arctic') ? 'arctic'
      : cl.contains('ui-arcade') ? 'arcade' : null;
    const active = !!theme && !document.hidden;
    if (!active) {
      if (canvas && canvas.style.display !== 'none') canvas.style.display = 'none';
      lastT = now;
      return;
    }
    if (!ensureCanvas()) return;
    if (canvas.style.display !== 'block') { canvas.style.display = 'block'; resize(); }

    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;

    const aud = window.__neoAudio || { shown: [0, 0, 0, 0, 0], beatPulse: 0, bpm: 115, clock: -1 };
    const lv = aud.shown || [0, 0, 0, 0, 0];
    const rawBp = Math.max(0, Math.min(1, aud.beatPulse || 0));
    const bpm = aud.bpm > 40 ? aud.bpm : 115;

    let sum = 0;
    for (let k = 0; k < 5; k++) {
      const target = Math.sqrt(Math.max(0, lv[k] || 0));
      smoothStems[k] += (target - smoothStems[k]) * (1 - Math.exp(-dt * 12));
      sum += smoothStems[k];
    }
    const rawEnergy = Math.min(1, sum * 0.34);
    smoothBeat += (rawBp - smoothBeat) * (1 - Math.exp(-dt * 13));
    smoothEnergy += (rawEnergy - smoothEnergy) * (1 - Math.exp(-dt * 6));
    const t = now * 0.001;

    if (theme === 'hyper')  { drawHyper(dt, t); return; }
    if (theme === 'm3')     { drawM3(dt, t); return; }
    if (theme === 'solar')  { drawSolar(dt, t); return; }
    if (theme === 'sakura') { drawSakura(dt, t); return; }
    if (theme === 'matrix') { drawMatrix(dt, t); return; }
    if (theme === 'vapor')  { drawVapor(dt, t); return; }
    if (theme === 'arctic') { drawArctic(dt, t); return; }
    if (theme === 'arcade') { drawArcade(dt, t); return; }

    // Trigger clean downbeat shockwave rings
    const beatInt = aud.clock >= 0 ? Math.floor(aud.clock) : -1;
    if (beatInt !== lastBeatInt) {
      lastBeatInt = beatInt;
      if (beatInt >= 0 && beatInt % 2 === 0 && rawEnergy > 0.08 && rings.length < 4) {
        rings.push({ p: 0, col: PALETTE[beatInt % PALETTE.length] });
      }
    }

    // Occasional starlight neon comets streaking across upper sky
    nextCometAt -= dt;
    if (nextCometAt <= 0 && comets.length < 3) {
      nextCometAt = 2.6 + Math.random() * 4.0;
      const fromLeft = Math.random() > 0.5;
      comets.push({
        x: fromLeft ? -0.05 : 1.05,
        y: 0.06 + Math.random() * 0.28,
        vx: (fromLeft ? 1 : -1) * (0.45 + Math.random() * 0.35),
        vy: 0.08 + Math.random() * 0.12,
        c: PALETTE[Math.floor(Math.random() * PALETTE.length)],
        life: 0,
      });
    }

    const cx = w * 0.5, horY = h * 0.63;

    // 1) Deep Space-Club Obsidian Gradient Sky + Mirror-Wet Stage Floor
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#03040e');
    bg.addColorStop(0.56, '#080c24');
    bg.addColorStop(0.64, '#050716');
    bg.addColorStop(1, '#020209');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 2) Top Concert Lighting Truss Spotlights + Volumetric Stem Beams
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 5; k++) {
      const fx = w * (0.14 + k * 0.18);
      const fy = h * 0.02;
      const st = smoothStems[k];
      const [r, g, b] = STEM_COLS[k];
      const sway = Math.sin(t * (0.55 + k * 0.12) + k * 1.4) * w * 0.08;
      const beamAlpha = 0.032 + st * 0.11 + smoothBeat * 0.025;
      const halfSpread = w * (0.045 + st * 0.055);

      const lg = ctx.createLinearGradient(fx, fy, fx + sway, horY + h * 0.12);
      lg.addColorStop(0, `rgba(${r},${g},${b},${Math.min(0.26, beamAlpha * 1.6).toFixed(3)})`);
      lg.addColorStop(0.65, `rgba(${r},${g},${b},${beamAlpha.toFixed(3)})`);
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(fx - 4, fy);
      ctx.lineTo(fx + 4, fy);
      ctx.lineTo(fx + sway + halfSpread, horY + h * 0.12);
      ctx.lineTo(fx + sway - halfSpread, horY + h * 0.12);
      ctx.closePath();
      ctx.fill();

      // Glowing spotlight fixture flare node at top
      const nodeR = 10 + st * 14 + smoothBeat * 5;
      const ng = ctx.createRadialGradient(fx, fy + 4, 0, fx, fy + 4, nodeR);
      ng.addColorStop(0, `rgba(255,255,255,${(0.32 + st * 0.45).toFixed(3)})`);
      ng.addColorStop(0.45, `rgba(${r},${g},${b},${(0.24 + st * 0.35).toFixed(3)})`);
      ng.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = ng;
      ctx.beginPath();
      ctx.arc(fx, fy + 4, nodeR, 0, Math.PI * 2);
      ctx.fill();

      // Vertical Stem Aurora Pillar + Wet-Floor Reflection Pool underneath!
      const pilR = w * (0.14 + st * 0.08);
      const pilA = Math.min(0.34, 0.075 + st * 0.25 + smoothBeat * 0.04);
      const pg = ctx.createRadialGradient(fx, h * 0.46, 0, fx, h * 0.46, pilR);
      pg.addColorStop(0, `rgba(${r},${g},${b},${pilA.toFixed(3)})`);
      pg.addColorStop(0.55, `rgba(${r},${g},${b},${(pilA * 0.32).toFixed(3)})`);
      pg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pg;
      ctx.fillRect(fx - pilR, 0, pilR * 2, h);

      // Wet-floor reflection pool below the horizon
      const refY = horY + (h - horY) * 0.38;
      const rg = ctx.createRadialGradient(fx, refY, 0, fx, refY, pilR * 0.85);
      rg.addColorStop(0, `rgba(${r},${g},${b},${(pilA * 0.55).toFixed(3)})`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(fx - pilR, horY, pilR * 2, h - horY);
    }
    ctx.restore();

    // 3) 360° Polar Audio-Reactive Spectrum Reactor Halo centered behind the stage!
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const haloY = h * 0.48;
    const baseR = Math.min(w, h) * (0.21 + smoothBeat * 0.025 + smoothEnergy * 0.02);
    const bars = 48;
    ctx.lineCap = 'round';
    for (let i = 0; i < bars; i++) {
      const a = (i / bars) * Math.PI * 2 + t * 0.18;
      const sIdx = i % 5;
      const st = smoothStems[sIdx];
      const ripple = 0.5 + 0.5 * Math.sin(i * 0.65 - t * 3.8);
      const len = 5 + ripple * 10 + st * 34 + smoothBeat * 12;
      const [r, g, b] = STEM_COLS[sIdx];
      const x1 = cx + Math.cos(a) * baseR;
      const y1 = haloY + Math.sin(a) * baseR;
      const x2 = cx + Math.cos(a) * (baseR + len);
      const y2 = haloY + Math.sin(a) * (baseR + len);
      ctx.strokeStyle = `rgba(${r},${g},${b},${(0.18 + st * 0.34 + smoothBeat * 0.1).toFixed(3)})`;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    // Thin inner orbital core ring
    ctx.strokeStyle = `rgba(0, 229, 255, ${(0.18 + smoothBeat * 0.22).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, haloY, baseR - 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 4) Perspective Holographic Stage Floor Grid with Mirror Horizon Glow
    gridZ = (gridZ + dt * (bpm / 60) * (0.30 + smoothEnergy * 0.45)) % 1;
    ctx.save();
    const gridA = 0.085 + smoothEnergy * 0.09 + smoothBeat * 0.05;

    // Glowing horizon laser seam
    const hLine = ctx.createLinearGradient(0, horY, w, horY);
    hLine.addColorStop(0, 'rgba(0,0,0,0)');
    hLine.addColorStop(0.22, `rgba(255, 30, 138, ${(0.28 + smoothBeat * 0.28).toFixed(3)})`);
    hLine.addColorStop(0.5, `rgba(0, 229, 255, ${(0.48 + smoothBeat * 0.32).toFixed(3)})`);
    hLine.addColorStop(0.78, `rgba(57, 255, 136, ${(0.28 + smoothBeat * 0.28).toFixed(3)})`);
    hLine.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.strokeStyle = hLine;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, horY);
    ctx.lineTo(w, horY);
    ctx.stroke();

    const vGrad = ctx.createLinearGradient(0, horY, 0, h);
    vGrad.addColorStop(0, 'rgba(0, 229, 255, 0)');
    vGrad.addColorStop(0.25, `rgba(0, 229, 255, ${gridA.toFixed(3)})`);
    vGrad.addColorStop(1, `rgba(167, 139, 250, ${(gridA * 1.4).toFixed(3)})`);
    ctx.strokeStyle = vGrad;
    ctx.lineWidth = 1;
    const cols = 12;
    for (let i = -cols; i <= cols; i++) {
      const nx = i / cols;
      ctx.beginPath();
      ctx.moveTo(cx + nx * w * 0.22, horY);
      ctx.lineTo(cx + nx * w * 1.8, h);
      ctx.stroke();
    }
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const f = (r + gridZ) / rows;
      const p = f * f;
      const y = horY + p * (h - horY);
      ctx.strokeStyle = `rgba(0, 229, 255, ${(gridA * p * 1.25).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.restore();

    // 5) Expanding Downbeat Shockwave Rings
    if (rings.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = rings.length - 1; i >= 0; i--) {
        const rg = rings[i];
        rg.p += dt * 0.82;
        if (rg.p >= 1) { rings.splice(i, 1); continue; }
        const ease = 1 - Math.pow(1 - rg.p, 3);
        const rx = w * (0.08 + ease * 0.58);
        const ry = h * (0.08 + ease * 0.45);
        ctx.strokeStyle = rg.col;
        ctx.globalAlpha = (1 - rg.p) * 0.24;
        ctx.lineWidth = 2.2 * (1 - rg.p * 0.55);
        ctx.beginPath();
        ctx.ellipse(cx, haloY, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6) 3 Intertwined Liquid Plasma Spectrum Waves
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const pts = 42;
    const waveCols = ['rgba(0, 229, 255, 0.52)', 'rgba(255, 30, 138, 0.44)', 'rgba(255, 230, 0, 0.30)'];
    for (let layer = 0; layer < 3; layer++) {
      ctx.beginPath();
      ctx.strokeStyle = waveCols[layer];
      ctx.lineWidth = layer === 0 ? 2.2 : 1.4;
      for (let i = 0; i <= pts; i++) {
        const u = i / pts;
        const x = u * w;
        const sIdx = Math.min(4, Math.floor(u * 5));
        const stem = smoothStems[sIdx];
        const env = Math.sin(u * Math.PI);
        const phase = u * (10 + layer * 3.5) + t * (1.9 + layer * 0.8) * (layer % 2 === 0 ? 1 : -1);
        const amp = (5 + stem * 44 + smoothBeat * 14) * env;
        const y = horY - 8 + Math.sin(phase) * amp;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();

    // 7) Starlight Neon Comets streaking across the cyber sky
    if (comets.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let i = comets.length - 1; i >= 0; i--) {
        const cm = comets[i];
        cm.life += dt;
        cm.x += cm.vx * dt;
        cm.y += cm.vy * dt;
        if (cm.life > 2.2 || cm.x < -0.2 || cm.x > 1.2) { comets.splice(i, 1); continue; }
        const px = cm.x * w, py = cm.y * h;
        const tx = px - cm.vx * w * 0.14, ty = py - cm.vy * h * 0.14;
        const cg = ctx.createLinearGradient(px, py, tx, ty);
        cg.addColorStop(0, '#ffffff');
        cg.addColorStop(0.25, cm.c);
        cg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.strokeStyle = cg;
        ctx.lineWidth = 2.2;
        ctx.globalAlpha = Math.sin(Math.min(1, cm.life / 2.0) * Math.PI) * 0.72;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 8) Luminous Bokeh Fireflies drifting upward on beats
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const boost = 1 + smoothEnergy * 1.9 + smoothBeat * 1.2;
    for (let i = 0; i < bokeh.length; i++) {
      const s = bokeh[i];
      s.y -= s.vy * dt * boost;
      s.x += (s.vx + Math.sin(t * 0.9 + s.ph) * 0.008) * dt;
      if (s.y < -0.05) { s.y = 1.05; s.x = Math.random(); }
      if (s.x < -0.05) s.x = 1.05;
      if (s.x > 1.05) s.x = -0.05;
      const px = s.x * w, py = s.y * h;
      const rad = s.r * (0.88 + smoothBeat * 0.36);
      ctx.fillStyle = s.c;
      ctx.globalAlpha = s.a * (0.78 + smoothEnergy * 0.55);
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  requestAnimationFrame(draw);
})();
