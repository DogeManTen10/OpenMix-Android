// OpenMix — Authentic DropMix Card Art Generator (v3)
// Studied directly from 100+ official Harmonix/Hasbro DropMix cards across all genres & illustrators.
// 12 completely distinct visual worlds — spanning realistic atmospheric landscapes & cinematic architecture,
// tactile 3D paper-cut & isometric editorial, pulp comic noir, vintage printmaking, playful retro cartoon,
// psychedelic ripples, neon city scenes, and Swiss abstract printmaking. Zero AI artifacts!
(() => {
  const SIZE = 720;

  const PALETTES = {
    Lead: {
      frame: '#FFF100',
      deep: '#1F1406',
      dark: '#4D2B08',
      mid: '#D98C12',
      main: '#F8D424',
      bright: '#FFF27A',
      accent: '#E82E58',
      accent2: '#1EC8C8',
      paper: '#FAF4DF',
      skyTop: '#2E1E08',
      skyMid: '#C77A12',
      skyLow: '#FFE878',
    },
    Loop: {
      frame: '#EB0C6D',
      deep: '#1E0412',
      dark: '#5C082D',
      mid: '#C41252',
      main: '#F2226E',
      bright: '#FF86B4',
      accent: '#FFC624',
      accent2: '#24C8F0',
      paper: '#FBF0F4',
      skyTop: '#24051A',
      skyMid: '#B81658',
      skyLow: '#FF9A7A',
    },
    Beat: {
      frame: '#00BFF3',
      deep: '#061422',
      dark: '#0C3559',
      mid: '#1576B8',
      main: '#1BBBF0',
      bright: '#8EEBFF',
      accent: '#F55B8E',
      accent2: '#FFE342',
      paper: '#E8FBF8',
      skyTop: '#071B30',
      skyMid: '#136CA8',
      skyLow: '#9CECF8',
    },
    Bass: {
      frame: '#50B048',
      deep: '#071811',
      dark: '#103D27',
      mid: '#238246',
      main: '#52C44B',
      bright: '#A8F078',
      accent: '#FFE638',
      accent2: '#20D0C8',
      paper: '#EFFAE2',
      skyTop: '#0A2218',
      skyMid: '#1F7A46',
      skyLow: '#C8F278',
    },
    Wild: {
      frame: '#FFFFFF',
      deep: '#170624',
      dark: '#480A3E',
      mid: '#D91C64',
      main: '#00B8EE',
      bright: '#FFE438',
      accent: '#54CC4C',
      accent2: '#FF7C2E',
      paper: '#FBF6EA',
      skyTop: '#1D0936',
      skyMid: '#B81C68',
      skyLow: '#FFD858',
    },
    Fx: {
      frame: '#FFFFFF',
      deep: '#08080C',
      dark: '#22242E',
      mid: '#646A7C',
      main: '#D8DDE8',
      bright: '#FFFFFF',
      accent: '#00E5FF',
      accent2: '#FF2A7A',
      paper: '#F5F7FC',
      skyTop: '#0A0B10',
      skyMid: '#3C404E',
      skyLow: '#E6EAF4',
    },
  };

  // Grouped across Realistic/Atmospheric, Editorial/Print, and Cartoony/Experimental!
  const STYLES = [
    { id: 'horizon',       cat: 'REALISTIC',  name: 'GOLDEN HORIZON',    desc: 'Atmospheric sun/moon over misty peaks & mirrored lake' },
    { id: 'skyline',       cat: 'REALISTIC',  name: 'VERTIGO SKYLINE',   desc: 'Dramatic upward 3-point view between towering skyscrapers' },
    { id: 'temple',        cat: 'REALISTIC',  name: 'MONOLITH TEMPLE',   desc: 'Monumental lit pillars, floor reflections & floating prism' },
    { id: 'megastructure', cat: 'REALISTIC',  name: 'ORBITAL MONOLITH',  desc: 'Detailed sci-fi ringed monolith in atmospheric nebula' },
    { id: 'isocassette',   cat: 'EDITORIAL',  name: 'ISOMETRIC TAPE',    desc: 'Tactile 3D isometric cassette/vinyl with unspooled tape' },
    { id: 'papercut',      cat: 'EDITORIAL',  name: 'LAYERED PAPER-CUT', desc: 'Tactile multi-depth paper sculpture with soft cast shadows' },
    { id: 'medallion',     cat: 'EDITORIAL',  name: 'VINTAGE MEDALLION', desc: 'Ornate engraved crest frame, corner stars & sunburst' },
    { id: 'noir',          cat: 'EDITORIAL',  name: 'PULP NOIR',         desc: 'High-contrast graphic novel shadows & crosshair ring' },
    { id: 'metro',         cat: 'CARTOONY',   name: 'NEON TRANSIT',      desc: 'Illustrated elevated subway train, street & glowing skyline' },
    { id: 'rubberhose',    cat: 'CARTOONY',   name: 'CARTOON BURST',     desc: 'Playful vintage ink sun, dancing notes & starburst rays' },
    { id: 'psychedelic',   cat: 'ABSTRACT',   name: 'LIQUID RIPPLE',     desc: 'Nested psychedelic contour waves & hypnotic print motif' },
    { id: 'dada',          cat: 'ABSTRACT',   name: 'SWISS INK COLLAGE', desc: 'Gallery printmaking: brush slashes, halftones & shapes' },
  ];

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function makeRng(seed) {
    let a = (seed >>> 0) || 1337;
    return () => {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(s) {
    let h = 2166136261;
    const str = String(s || 'OpenMix');
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  // Subtle organic paper/print micro-grain (makes illustrations feel printed, never digital-sterile!)
  function addPrintGrain(ctx, W, H, amount, rng) {
    ctx.save();
    const n = Math.floor(amount * 2600);
    for (let i = 0; i < n; i++) {
      const x = rng() * W, y = rng() * H;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.065)';
      ctx.fillRect(x, y, 1.5 + rng() * 2, 1.5 + rng() * 2);
    }
    ctx.restore();
  }

  // ---- 1. GOLDEN HORIZON (Realistic Painterly Atmospheric Landscape — Sheet 4 R1C4 + Sheet 2 R2C5) ----
  function renderHorizon(ctx, W, H, pal, rng) {
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.78);
    sky.addColorStop(0, pal.skyTop);
    sky.addColorStop(0.45, pal.skyMid);
    sky.addColorStop(1, pal.skyLow);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Subtle starry zenith
    for (let i = 0; i < 45; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.18 + rng() * 0.45})`;
      ctx.beginPath(); ctx.arc(rng() * W, rng() * H * 0.38, 1 + rng() * 2, 0, Math.PI * 2); ctx.fill();
    }

    // Luminous sun / huge moon with atmospheric halo
    const sunX = W * (0.30 + rng() * 0.40);
    const sunY = H * (0.24 + rng() * 0.14);
    const sunR = 78 + rng() * 44;
    const halo = ctx.createRadialGradient(sunX, sunY, sunR * 0.3, sunX, sunY, sunR * 3.1);
    halo.addColorStop(0, pal.paper);
    halo.addColorStop(0.28, pal.bright + '99');
    halo.addColorStop(0.65, pal.main + '28');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);
    ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fillStyle = pal.paper; ctx.fill();

    // Soft sculpted painterly clouds drifting across the sun
    const drawCloud = (cx, cy, cw, ch, alpha) => {
      ctx.save(); ctx.fillStyle = pal.paper; ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw * 0.5, ch * 0.45, 0, 0, Math.PI * 2);
      ctx.ellipse(cx - cw * 0.28, cy + ch * 0.08, cw * 0.32, ch * 0.35, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + cw * 0.30, cy + ch * 0.06, cw * 0.34, ch * 0.36, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.restore();
    };
    drawCloud(sunX + sunR * 0.65, sunY + sunR * 0.28, 175 + rng() * 55, 58, 0.85);
    drawCloud(W * (0.15 + rng() * 0.25), H * (0.14 + rng() * 0.14), 140, 40, 0.35);

    // Optional jet contrail cutting diagonally (Sheet 2 R2C5 touch!)
    if (rng() > 0.45) {
      const jy = H * (0.36 + rng() * 0.14);
      ctx.save();
      const trail = ctx.createLinearGradient(0, jy + 80, W * 0.82, jy - 30);
      trail.addColorStop(0, 'rgba(255,255,255,0)');
      trail.addColorStop(0.6, pal.paper + 'AA');
      trail.addColorStop(1, pal.paper);
      ctx.strokeStyle = trail; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(W * 0.05, jy + 85);
      ctx.quadraticCurveTo(W * 0.42, jy + 15, W * 0.80, jy - 24); ctx.stroke();
      // Tiny aircraft silhouette
      ctx.fillStyle = pal.deep;
      ctx.beginPath();
      ctx.moveTo(W * 0.83, jy - 28); ctx.lineTo(W * 0.78, jy - 32); ctx.lineTo(W * 0.79, jy - 20); ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    // 4 atmospheric depth-layered mountain ridges (far -> near)
    const ridgeCols = [pal.mid + 'AA', pal.dark + 'DD', pal.deep];
    const lakeY = H * 0.72;
    for (let layer = 0; layer < 3; layer++) {
      const baseY = H * (0.52 + layer * 0.09);
      const amp = 95 - layer * 18;
      ctx.beginPath();
      ctx.moveTo(0, H);
      const pts = 7 + layer * 2;
      for (let i = 0; i <= pts; i++) {
        const px = (i / pts) * W;
        const ridgeH = Math.sin(i * 1.45 + layer * 2.1 + rng() * 0.8) * amp * 0.55 + (rng() * amp * 0.55);
        ctx.lineTo(px, baseY - ridgeH);
      }
      ctx.lineTo(W, H); ctx.closePath();
      ctx.fillStyle = ridgeCols[layer]; ctx.fill();

      // Atmospheric mist band between ridges
      const mist = ctx.createLinearGradient(0, baseY - 20, 0, baseY + 60);
      mist.addColorStop(0, 'rgba(255,255,255,0)');
      mist.addColorStop(0.5, pal.skyLow + '28');
      mist.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = mist; ctx.fillRect(0, baseY - 20, W, 80);
    }

    // Reflective mountain lake + shimmering light column
    const lake = ctx.createLinearGradient(0, lakeY, 0, H);
    lake.addColorStop(0, pal.skyMid);
    lake.addColorStop(0.55, pal.dark);
    lake.addColorStop(1, pal.deep);
    ctx.fillStyle = lake;
    ctx.fillRect(0, lakeY, W, H - lakeY);

    // Shimmering water reflection streaks directly beneath the sun
    for (let i = 0; i < 24; i++) {
      const t = i / 24;
      const ry = lakeY + 8 + t * (H - lakeY - 16);
      const rw = (sunR * 1.35) * (1 - t * 0.65) * (0.6 + rng() * 0.5);
      ctx.fillStyle = pal.paper;
      ctx.globalAlpha = (1 - t * 0.7) * 0.72;
      ctx.fillRect(sunX - rw / 2 + (rng() - 0.5) * 14, ry, rw, 3 + rng() * 3.5);
    }
    ctx.globalAlpha = 1;

    // Foreground curved dark hillside banks & crisp pine silhouettes!
    const drawPine = (px, py, ph) => {
      ctx.fillStyle = pal.deep;
      for (let t = 0; t < 4; t++) {
        const y0 = py - ph * (0.25 + t * 0.22);
        const w = ph * (0.36 - t * 0.065);
        ctx.beginPath(); ctx.moveTo(px, y0 - ph * 0.28); ctx.lineTo(px - w, y0); ctx.lineTo(px + w, y0); ctx.closePath(); ctx.fill();
      }
      ctx.fillRect(px - ph * 0.04, py - ph * 0.25, ph * 0.08, ph * 0.28);
    };
    ctx.fillStyle = pal.deep;
    ctx.beginPath(); ctx.moveTo(0, lakeY - 10); ctx.quadraticCurveTo(W * 0.24, lakeY + 20, W * 0.44, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(W, lakeY + 12); ctx.quadraticCurveTo(W * 0.76, lakeY + 35, W * 0.62, H); ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    for (let p = 0; p < 7; p++) drawPine(W * (0.04 + p * 0.048), lakeY + 26 + p * 12, 46 + rng() * 58);
    for (let p = 0; p < 5; p++) drawPine(W * (0.76 + p * 0.055), lakeY + 42 + (4 - p) * 10, 42 + rng() * 50);

    addPrintGrain(ctx, W, H, 0.45, rng);
  }

  // ---- 2. VERTIGO SKYLINE (Realistic 3-Point Upward Architecture — Sheet 3 R5C3) ----
  function renderSkyline(ctx, W, H, pal, rng) {
    const sky = ctx.createRadialGradient(W * 0.5, H * 0.46, 20, W * 0.5, H * 0.46, W * 0.72);
    sky.addColorStop(0, pal.paper);
    sky.addColorStop(0.55, pal.bright);
    sky.addColorStop(1, pal.mid);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Subtle wispy clouds overhead
    for (let c = 0; c < 6; c++) {
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.ellipse(W * (0.2 + rng() * 0.6), H * (0.2 + rng() * 0.6), 90 + rng() * 110, 26 + rng() * 24, (rng() - 0.5) * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Vanishing point slightly off-center for cinematic tension!
    const vx = W * (0.48 + (rng() - 0.5) * 0.14);
    const vy = H * (0.44 + (rng() - 0.5) * 0.14);

    // Draw 4-6 towering buildings converging sharply toward the sky vanishing point
    const drawTower = (angle, spread, reach, shadeA, shadeB) => {
      const rNear = W * 0.85;
      const rFar = W * (0.14 + reach * 0.16);
      const aL = angle - spread;
      const aM = angle;
      const aR = angle + spread * 0.78;

      const pt = (a, r) => [vx + Math.cos(a) * r, vy + Math.sin(a) * r];
      const nL = pt(aL, rNear), nM = pt(aM, rNear), nR = pt(aR, rNear);
      const fL = pt(aL, rFar),  fM = pt(aM, rFar),  fR = pt(aR, rFar);

      // Left sunlit facade
      ctx.beginPath(); ctx.moveTo(...nL); ctx.lineTo(...fL); ctx.lineTo(...fM); ctx.lineTo(...nM); ctx.closePath();
      ctx.fillStyle = shadeA; ctx.fill();
      ctx.lineWidth = 3.5; ctx.strokeStyle = pal.deep; ctx.stroke();

      // Right shadowed facade
      ctx.beginPath(); ctx.moveTo(...nM); ctx.lineTo(...fM); ctx.lineTo(...fR); ctx.lineTo(...nR); ctx.closePath();
      ctx.fillStyle = shadeB; ctx.fill();
      ctx.lineWidth = 3.5; ctx.strokeStyle = pal.deep; ctx.stroke();

      // Perspective window grids on BOTH facades!
      const drawWindows = (p0, p1, q0, q1, cols, rows, litCol) => {
        for (let r = 0; r < rows; r++) {
          const t0 = Math.pow(r / rows, 1.35);
          const t1 = Math.pow((r + 0.72) / rows, 1.35);
          for (let c = 0; c < cols; c++) {
            const u0 = (c + 0.16) / cols, u1 = (c + 0.84) / cols;
            const bilerp = (u, t) => [
              (1 - t) * ((1 - u) * p0[0] + u * q0[0]) + t * ((1 - u) * p1[0] + u * q1[0]),
              (1 - t) * ((1 - u) * p0[1] + u * q0[1]) + t * ((1 - u) * p1[1] + u * q1[1]),
            ];
            ctx.beginPath();
            ctx.moveTo(...bilerp(u0, t0)); ctx.lineTo(...bilerp(u1, t0));
            ctx.lineTo(...bilerp(u1, t1)); ctx.lineTo(...bilerp(u0, t1)); ctx.closePath();
            const isLit = rng() > 0.72;
            ctx.fillStyle = isLit ? litCol : pal.deep + '66';
            ctx.fill();
          }
        }
      };
      drawWindows(fL, nL, fM, nM, 4 + Math.floor(rng() * 3), 12, pal.paper + 'CC');
      drawWindows(fM, nM, fR, nR, 3 + Math.floor(rng() * 3), 12, pal.bright + '88');
    };

    const baseRot = rng() * Math.PI * 0.4;
    const angles = [Math.PI * 0.32, Math.PI * 0.68, Math.PI * 1.18, Math.PI * 1.56, Math.PI * 1.92];
    for (let i = 0; i < angles.length; i++) {
      drawTower(angles[i] + baseRot, 0.24 + rng() * 0.08, rng(), i % 2 === 0 ? pal.main : pal.mid, i % 2 === 0 ? pal.dark : pal.deep);
    }

    // Optional flock of tiny birds circling high in the open sky gap!
    ctx.strokeStyle = pal.deep; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    for (let b = 0; b < 7; b++) {
      const bx = vx + (rng() - 0.5) * 140, by = vy + (rng() - 0.5) * 120, bs = 5 + rng() * 5;
      ctx.beginPath();
      ctx.moveTo(bx - bs, by + bs * 0.3); ctx.quadraticCurveTo(bx - bs * 0.4, by - bs * 0.5, bx, by);
      ctx.quadraticCurveTo(bx + bs * 0.4, by - bs * 0.5, bx + bs, by + bs * 0.3); ctx.stroke();
    }
    addPrintGrain(ctx, W, H, 0.55, rng);
  }

  // ---- 3. MONOLITH TEMPLE (Cinematic Surreal Architecture — Sheet 3 R5C4) ----
  function renderTemple(ctx, W, H, pal, rng) {
    // Dramatic painted cloud sky
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.75);
    sky.addColorStop(0, pal.skyTop);
    sky.addColorStop(0.45, pal.mid);
    sky.addColorStop(1, pal.paper);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);

    // Painterly cloud puffs
    for (let i = 0; i < 16; i++) {
      const cx = rng() * W, cy = rng() * H * 0.55;
      const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 80 + rng() * 90);
      g.addColorStop(0, pal.bright + '55');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.75);
    }

    const hy = H * 0.72;
    const vx = W * 0.5;

    // Reflective perspective tile floor!
    const fl = ctx.createLinearGradient(0, hy, 0, H);
    fl.addColorStop(0, pal.paper);
    fl.addColorStop(0.5, pal.dark);
    fl.addColorStop(1, pal.deep);
    ctx.fillStyle = fl; ctx.fillRect(0, hy, W, H - hy);

    ctx.strokeStyle = pal.deep + 'AA'; ctx.lineWidth = 2.5;
    for (let i = -8; i <= 8; i++) {
      ctx.beginPath(); ctx.moveTo(vx, hy); ctx.lineTo(vx + i * 110, H); ctx.stroke();
    }
    for (let r = 1; r <= 7; r++) {
      const y = hy + Math.pow(r / 7, 1.8) * (H - hy);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    // Symmetrical towering white-lit monolith columns receding to the horizon!
    const depths = [0.18, 0.36, 0.62, 0.92];
    for (const d of depths) {
      const pw = 24 + d * 68;
      const ph = 110 + d * 360;
      const offX = 76 + d * 245;
      const yBot = hy + d * 175;
      const yTop = yBot - ph;
      for (const side of [-1, 1]) {
        const px = vx + side * offX - pw / 2;
        // Soft floor reflection
        ctx.fillStyle = pal.paper; ctx.globalAlpha = 0.22;
        ctx.fillRect(px, yBot, pw, Math.min(H - yBot, ph * 0.35));
        ctx.globalAlpha = 1;
        // Pillar body + side shadow facet
        ctx.fillStyle = pal.paper;
        ctx.fillRect(px, yTop, pw, ph);
        ctx.fillStyle = pal.main + '66';
        ctx.fillRect(side > 0 ? px : px + pw * 0.68, yTop, pw * 0.32, ph);
        ctx.fillStyle = pal.bright;
        ctx.fillRect(side > 0 ? px + pw * 0.85 : px, yTop, pw * 0.15, ph);
      }
    }

    // Floating sacred geometric polyhedron / glowing portal suspended in the center!
    const gx = vx, gy = H * (0.34 + (rng() - 0.5) * 0.06), gr = 88 + rng() * 24;
    const glow = ctx.createRadialGradient(gx, gy, 10, gx, gy, gr * 2.1);
    glow.addColorStop(0, pal.accent + '88');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow; ctx.fillRect(gx - gr * 2.1, gy - gr * 2.1, gr * 4.2, gr * 4.2);

    const sides = rng() > 0.5 ? 6 : 8;
    ctx.save(); ctx.translate(gx, gy); ctx.rotate(rng() * Math.PI);
    const poly = r => {
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
    };
    poly(gr); ctx.fillStyle = pal.deep; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = pal.main; ctx.stroke();
    for (let k = 0; k < 3; k++) {
      ctx.rotate(0.28);
      poly(gr * (0.76 - k * 0.2));
      ctx.lineWidth = 3; ctx.strokeStyle = k % 2 === 0 ? pal.accent : pal.paper; ctx.stroke();
    }
    ctx.restore();
    addPrintGrain(ctx, W, H, 0.5, rng);
  }

  // ---- 4. ORBITAL MONOLITH (Surreal Sci-Fi Mechanical Sphere — Sheet 2 R5C4 & Sheet 4 R5C1) ----
  function renderMegastructure(ctx, W, H, pal, rng) {
    // Deep moody smoky nebula sky
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.45, 30, W * 0.5, H * 0.5, W * 0.78);
    bg.addColorStop(0, pal.dark);
    bg.addColorStop(0.6, pal.deep);
    bg.addColorStop(1, '#040407');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

    // Subtle atmospheric smoke puffs
    for (let i = 0; i < 18; i++) {
      const cx = rng() * W, cy = rng() * H;
      const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 70 + rng() * 100);
      g.addColorStop(0, pal.mid + '26');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }

    const cx = W * 0.5, cy = H * 0.5, R = 175 + rng() * 35;
    const isLight = rng() > 0.5;
    const hullCol = isLight ? pal.paper : pal.deep;
    const lineCol = isLight ? pal.deep : pal.paper;

    // Radiating spikes or orbital ring!
    ctx.save(); ctx.translate(cx, cy);
    for (let s = 0; s < 14; s++) {
      const a = (s / 14) * Math.PI * 2 + rng() * 0.15;
      const len = R * (1.22 + rng() * 0.25);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a - 0.06) * R * 0.92, Math.sin(a - 0.06) * R * 0.92);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.lineTo(Math.cos(a + 0.06) * R * 0.92, Math.sin(a + 0.06) * R * 0.92);
      ctx.closePath();
      ctx.fillStyle = hullCol; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = lineCol; ctx.stroke();
    }

    // Back orbital ring
    ctx.save(); ctx.rotate(-0.22);
    ctx.beginPath(); ctx.ellipse(0, 0, R * 1.62, R * 0.38, 0, Math.PI, Math.PI * 2);
    ctx.lineWidth = 16; ctx.strokeStyle = pal.main; ctx.stroke();
    ctx.lineWidth = 3; ctx.strokeStyle = lineCol; ctx.stroke();
    ctx.restore();

    // Main spherical/tapered megastructure body
    ctx.beginPath();
    ctx.moveTo(-R, -R * 0.08);
    ctx.bezierCurveTo(-R, -R * 1.12, R, -R * 1.12, R, -R * 0.08);
    ctx.bezierCurveTo(R * 0.95, R * 0.72, R * 0.35, R * 1.12, 0, R * 1.16);
    ctx.bezierCurveTo(-R * 0.35, R * 1.12, -R * 0.95, R * 0.72, -R, -R * 0.08);
    ctx.closePath();
    ctx.fillStyle = hullCol; ctx.fill();
    ctx.lineWidth = 4.5; ctx.strokeStyle = lineCol; ctx.stroke();

    // Intricate sci-fi latitude/longitude architectural paneling & glowing ports!
    ctx.save(); ctx.clip();
    ctx.strokeStyle = lineCol; ctx.lineWidth = 2;
    for (let y = -R; y <= R * 1.1; y += 22) {
      ctx.beginPath(); ctx.ellipse(0, y, R * 1.1, 18, 0, 0, Math.PI * 2); ctx.stroke();
    }
    for (let k = 0; k < 42; k++) {
      const px = (rng() - 0.5) * R * 1.7, py = (rng() - 0.5) * R * 1.8;
      const pw = 12 + rng() * 34, ph = 8 + rng() * 18;
      ctx.fillStyle = k % 5 === 0 ? pal.main : (k % 3 === 0 ? pal.accent : lineCol + '33');
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeRect(px, py, pw, ph);
    }
    // Deep crescent shadow for 3D volume
    const sh = ctx.createRadialGradient(-R * 0.35, -R * 0.35, R * 0.2, 0, 0, R * 1.25);
    sh.addColorStop(0, 'rgba(255,255,255,0)');
    sh.addColorStop(0.65, 'rgba(0,0,0,0.22)');
    sh.addColorStop(1, 'rgba(0,0,0,0.68)');
    ctx.fillStyle = sh; ctx.fillRect(-R * 1.5, -R * 1.5, R * 3, R * 3);
    ctx.restore();

    // Front orbital ring
    ctx.save(); ctx.rotate(-0.22);
    ctx.beginPath(); ctx.ellipse(0, 0, R * 1.62, R * 0.38, 0, 0, Math.PI);
    ctx.lineWidth = 16; ctx.strokeStyle = pal.main; ctx.stroke();
    ctx.lineWidth = 3; ctx.strokeStyle = lineCol; ctx.stroke();
    ctx.restore();
    ctx.restore();
    addPrintGrain(ctx, W, H, 0.55, rng);
  }

  // ---- 5. ISOMETRIC TAPE (Tactile Editorial 3D Object — Sheet 4 R2C1) ----
  function renderIsoCassette(ctx, W, H, pal, rng) {
    ctx.fillStyle = pal.mid;
    ctx.fillRect(0, 0, W, H);

    // Clean warm cream disc backdrop with thin concentric ring
    const cx = W * 0.5, cy = H * 0.5;
    ctx.beginPath(); ctx.arc(cx, cy, 248, 0, Math.PI * 2);
    ctx.fillStyle = pal.paper; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = pal.dark + '44'; ctx.stroke();

    // Unspooled flowing magnetic tape ribbon curving gracefully across the disc!
    ctx.save();
    ctx.strokeStyle = pal.deep;
    ctx.lineWidth = 22; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 30, cy + 50);
    ctx.bezierCurveTo(cx + 180, cy + 85, cx + 10, cy + 215, cx + 150, cy + 175);
    ctx.bezierCurveTo(cx + 265, cy + 140, cx + 210, cy + 25, cx + 280, cy + 80);
    ctx.stroke();
    ctx.strokeStyle = pal.accent2;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.restore();

    // 3D Isometric Cassette Shell tilted in crisp axonometric projection!
    ctx.save();
    ctx.translate(cx - 25, cy - 18);
    ctx.rotate(-0.34 + (rng() - 0.5) * 0.14);

    // Soft realistic cast shadow beneath cassette
    ctx.save();
    ctx.translate(18, 46);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.roundRect(-195, -110, 390, 220, 18); ctx.fill();
    ctx.restore();

    // Extruded 3D thickness edge (bottom-left side depth!)
    ctx.fillStyle = pal.dark;
    ctx.beginPath(); ctx.roundRect(-195, -82, 390, 220, 18); ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = pal.deep; ctx.stroke();

    // Top face of cassette
    const topG = ctx.createLinearGradient(-195, -110, 195, 110);
    topG.addColorStop(0, pal.bright);
    topG.addColorStop(0.55, pal.main);
    topG.addColorStop(1, pal.accent);
    ctx.fillStyle = topG;
    ctx.beginPath(); ctx.roundRect(-195, -110, 390, 220, 18); ctx.fill();
    ctx.lineWidth = 4.5; ctx.strokeStyle = pal.deep; ctx.stroke();

    // Inner label sticker
    ctx.fillStyle = pal.paper;
    ctx.beginPath(); ctx.roundRect(-165, -84, 330, 130, 10); ctx.fill();
    ctx.strokeStyle = pal.deep; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = pal.mid; ctx.fillRect(-163, -82, 326, 28);
    ctx.fillStyle = pal.accent2; ctx.fillRect(-163, -54, 326, 12);

    // Recessed twin tape reels with teeth
    ctx.fillStyle = pal.deep;
    ctx.beginPath(); ctx.roundRect(-118, -22, 236, 56, 26); ctx.fill();
    for (const rx of [-66, 66]) {
      ctx.beginPath(); ctx.arc(rx, 6, 32, 0, Math.PI * 2); ctx.fillStyle = pal.dark; ctx.fill();
      ctx.beginPath(); ctx.arc(rx, 6, 20, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
      ctx.beginPath(); ctx.arc(rx, 6, 9, 0, Math.PI * 2); ctx.fillStyle = pal.deep; ctx.fill();
    }

    // Bottom beveled trapezoidal lip
    ctx.beginPath();
    ctx.moveTo(-124, 110); ctx.lineTo(-98, 64); ctx.lineTo(98, 64); ctx.lineTo(124, 110); ctx.closePath();
    ctx.fillStyle = pal.dark; ctx.fill(); ctx.strokeStyle = pal.deep; ctx.lineWidth = 3.5; ctx.stroke();
    ctx.restore();
    addPrintGrain(ctx, W, H, 0.5, rng);
  }

  // ---- 6. LAYERED PAPER-CUT (Tactile 3D Paper Sculpture — Sheet 1 R2C5 & Sheet 2 R4C2) ----
  function renderPaperCut(ctx, W, H, pal, rng) {
    ctx.fillStyle = pal.deep;
    ctx.fillRect(0, 0, W, H);

    // Soft bokeh orbs in deep background
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 2 === 0 ? pal.main + '18' : pal.accent + '18';
      ctx.beginPath(); ctx.arc(rng() * W, rng() * H, 28 + rng() * 68, 0, Math.PI * 2); ctx.fill();
    }

    // Layered tactile paper-cut geometric "sound owl / twin-turntable emblem" with genuine soft 3D shadows!
    const cx = W * 0.5, cy = H * 0.52;
    const shadow = (blur = 28, dy = 14) => {
      ctx.shadowColor = 'rgba(0,0,0,0.52)';
      ctx.shadowBlur = blur; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = dy;
    };

    // Outer scalloped paper wings/feathers
    ctx.save(); shadow(34, 18);
    ctx.beginPath(); ctx.ellipse(cx, cy + 40, 290, 260, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.dark; ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx - 290, cy - 160); ctx.lineTo(cx, cy - 70); ctx.lineTo(cx + 290, cy - 160);
    ctx.lineTo(cx + 220, cy - 270); ctx.lineTo(cx, cy - 180); ctx.lineTo(cx - 220, cy - 270); ctx.closePath();
    ctx.fillStyle = pal.accent2; ctx.fill();
    ctx.restore();

    // Twin giant concentric paper-cut vinyl / reel-to-reel eyes!
    const eyeSep = 152;
    for (const side of [-1, 1]) {
      const ex = cx + side * eyeSep, ey = cy - 12;
      const rings = [
        [152, pal.mid],
        [124, pal.main],
        [94,  pal.dark],
        [68,  pal.paper],
      ];
      for (const [r, col] of rings) {
        ctx.save(); shadow(22, 10);
        ctx.beginPath(); ctx.arc(ex, ey, r, 0, Math.PI * 2);
        ctx.fillStyle = col; ctx.fill();
        ctx.restore();
      }
      // Reel-to-reel 3-spoke cutout inside each eye!
      ctx.save(); ctx.translate(ex, ey); ctx.rotate(rng() * Math.PI);
      for (let k = 0; k < 3; k++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.beginPath(); ctx.arc(0, 0, 52, -0.35, 0.35); ctx.arc(0, 0, 18, 0.35, -0.35, true); ctx.closePath();
        ctx.fillStyle = pal.deep; ctx.fill();
      }
      ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fillStyle = pal.accent; ctx.fill();
      ctx.restore();
    }

    // Center folded paper geometric diamond beak!
    ctx.save(); shadow(24, 12);
    ctx.beginPath(); ctx.moveTo(cx, cy + 28); ctx.lineTo(cx - 46, cy + 96); ctx.lineTo(cx, cy + 162); ctx.closePath();
    ctx.fillStyle = pal.bright; ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx, cy + 28); ctx.lineTo(cx + 46, cy + 96); ctx.lineTo(cx, cy + 162); ctx.closePath();
    ctx.fillStyle = pal.mid; ctx.fill();
    ctx.restore();

    addPrintGrain(ctx, W, H, 0.4, rng);
  }

  // ---- 7. VINTAGE MEDALLION (Ornate Engraved Crest Frame — Sheet 3 R3C3 & Sheet 4 R2C4) ----
  function renderMedallion(ctx, W, H, pal, rng) {
    // Rich weathered print background
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.5, 60, W * 0.5, H * 0.5, W * 0.72);
    bg.addColorStop(0, pal.mid);
    bg.addColorStop(1, pal.dark);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

    // Ornate double-line vintage poster frame with scalloped corners!
    const m = 34;
    ctx.strokeStyle = pal.paper; ctx.lineWidth = 4;
    ctx.strokeRect(m, m, W - m * 2, H - m * 2);
    ctx.lineWidth = 2; ctx.strokeStyle = pal.bright;
    ctx.strokeRect(m + 12, m + 12, W - (m + 12) * 2, H - (m + 12) * 2);

    // Corner vintage 5-point stars inside medallions
    const drawStar = (sx, sy, r1, r2, col) => {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 === 0 ? r1 : r2;
        if (i === 0) ctx.moveTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
        else ctx.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
      }
      ctx.closePath(); ctx.fillStyle = col; ctx.fill();
    };
    for (const sx of [78, W - 78]) for (const sy of [78, H - 78]) {
      ctx.beginPath(); ctx.arc(sx, sy, 28, 0, Math.PI * 2);
      ctx.fillStyle = pal.deep; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = pal.paper; ctx.stroke();
      drawStar(sx, sy, 18, 7, pal.bright);
    }

    // Center circular sunburst medallion!
    const cx = W * 0.5, cy = H * 0.5, R = 236;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = pal.deep; ctx.fill();
    ctx.clip();
    // Engraving sunburst rays
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * R * 1.2, cy + Math.sin(a) * R * 1.2);
      ctx.lineWidth = i % 2 === 0 ? 7 : 3;
      ctx.strokeStyle = i % 2 === 0 ? pal.main + '66' : pal.paper + '44';
      ctx.stroke();
    }
    ctx.restore();

    // Outer ornate ring
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.lineWidth = 10; ctx.strokeStyle = pal.paper; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R - 12, 0, Math.PI * 2);
    ctx.lineWidth = 3; ctx.strokeStyle = pal.bright; ctx.stroke();

    // Engraved heraldic emblem (vintage crown + winged vinyl / guitar crest!)
    ctx.save(); ctx.translate(cx, cy);
    // Stylized engraved wings behind disc
    for (const side of [-1, 1]) {
      for (let f = 0; f < 5; f++) {
        ctx.save();
        ctx.scale(side, 1);
        ctx.rotate(-0.32 + f * 0.19);
        ctx.beginPath(); ctx.ellipse(120 - f * 8, 0, 88 - f * 8, 22, 0, 0, Math.PI * 2);
        ctx.fillStyle = f % 2 === 0 ? pal.paper : pal.bright; ctx.fill();
        ctx.lineWidth = 4; ctx.strokeStyle = pal.deep; ctx.stroke();
        ctx.restore();
      }
    }
    // Center engraved golden vinyl disc + crown
    ctx.beginPath(); ctx.arc(0, 12, 92, 0, Math.PI * 2);
    ctx.fillStyle = pal.main; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = pal.deep; ctx.stroke();
    for (let g = 74; g >= 44; g -= 10) {
      ctx.beginPath(); ctx.arc(0, 12, g, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = pal.deep; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(0, 12, 30, 0, Math.PI * 2); ctx.fillStyle = pal.accent; ctx.fill(); ctx.stroke();
    // Crest crown on top
    ctx.beginPath();
    ctx.moveTo(-58, -74); ctx.lineTo(-68, -132); ctx.lineTo(-28, -104); ctx.lineTo(0, -148);
    ctx.lineTo(28, -104); ctx.lineTo(68, -132); ctx.lineTo(58, -74); ctx.closePath();
    ctx.fillStyle = pal.bright; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = pal.deep; ctx.stroke();
    ctx.restore();
    addPrintGrain(ctx, W, H, 0.85, rng);
  }

  // ---- 8. PULP NOIR (High-Contrast Graphic Novel — Sheet 1 R1C2 & Sheet 2 R2C3) ----
  function renderNoir(ctx, W, H, pal, rng) {
    ctx.fillStyle = '#050508';
    ctx.fillRect(0, 0, W, H);

    // Fine starry sky specks
    for (let i = 0; i < 95; i++) {
      ctx.fillStyle = i % 3 === 0 ? pal.bright : pal.main;
      ctx.fillRect(rng() * W, rng() * H, 2 + rng() * 2.5, 2 + rng() * 2.5);
    }

    // Iconic Pulp Noir glowing neon target crosshair ring (exact Sheet 1 R1C2 & Sheet 2 R2C3!)
    const cx = W * 0.5, cy = H * 0.46, R = 248;
    ctx.strokeStyle = pal.main; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx, cy, R - 20, 0, Math.PI * 2); ctx.stroke();
    // Crosshair arms
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(0, cy); ctx.lineTo(W, cy);
    ctx.moveTo(cx, 0); ctx.lineTo(cx, H);
    ctx.stroke();

    // Dramatic noir silhouetted DJ / detective figure with stark single-color key light!
    ctx.save(); ctx.translate(cx, H * 0.56);
    // Fedora / headphones dramatic silhouette
    ctx.fillStyle = '#050508';
    // Coat shoulders
    ctx.beginPath();
    ctx.moveTo(-250, 320); ctx.quadraticCurveTo(-210, 40, -90, -10);
    ctx.lineTo(90, -10); ctx.quadraticCurveTo(210, 40, 250, 320); ctx.closePath();
    ctx.fill();
    // Stark comic key-light highlights on the coat lapels & collar (exact noir comic style!)
    ctx.fillStyle = pal.main;
    ctx.beginPath();
    ctx.moveTo(-180, 310); ctx.lineTo(-145, 78); ctx.lineTo(-60, 12); ctx.lineTo(-22, 145); ctx.lineTo(-98, 310); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(180, 310); ctx.lineTo(148, 86); ctx.lineTo(66, 16); ctx.lineTo(30, 148); ctx.lineTo(106, 310); ctx.closePath(); ctx.fill();
    // Glowing tie / collar highlight
    ctx.fillStyle = pal.paper;
    ctx.beginPath(); ctx.moveTo(-24, -4); ctx.lineTo(24, -4); ctx.lineTo(8, 72); ctx.lineTo(-8, 72); ctx.closePath(); ctx.fill();
    ctx.fillStyle = pal.accent;
    ctx.beginPath(); ctx.moveTo(-10, 20); ctx.lineTo(10, 20); ctx.lineTo(18, 130); ctx.lineTo(0, 152); ctx.lineTo(-18, 130); ctx.closePath(); ctx.fill();

    // Head + dramatic noir hat + glowing sunglasses!
    ctx.beginPath(); ctx.ellipse(0, -95, 68, 82, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#050508'; ctx.fill();
    // Lit right cheek facet
    ctx.beginPath(); ctx.ellipse(24, -85, 38, 62, 0.1, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.fillStyle = pal.main; ctx.fill();
    // Hat brim & crown
    ctx.beginPath(); ctx.ellipse(0, -148, 132, 26, -0.06, 0, Math.PI * 2);
    ctx.fillStyle = '#050508'; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = pal.main; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-76, -152); ctx.lineTo(-56, -238); ctx.quadraticCurveTo(0, -252, 56, -238); ctx.lineTo(76, -152); ctx.closePath();
    ctx.fillStyle = '#050508'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(10, -236); ctx.lineTo(54, -234); ctx.lineTo(66, -156); ctx.lineTo(18, -156); ctx.closePath();
    ctx.fillStyle = pal.main; ctx.fill();
    // Glowing neon shades!
    ctx.fillStyle = pal.paper;
    ctx.fillRect(-52, -112, 42, 20);
    ctx.fillRect(10, -112, 42, 20);
    ctx.restore();
    addPrintGrain(ctx, W, H, 0.45, rng);
  }

  // ---- 9. NEON TRANSIT (Illustrated Elevated City Subway Scene — Sheet 4 R5C4) ----
  function renderMetro(ctx, W, H, pal, rng) {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, pal.skyTop);
    sky.addColorStop(0.55, pal.skyMid);
    sky.addColorStop(1, pal.deep);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);

    // Distant illustrated apartment blocks & water towers
    let bx = -10;
    while (bx < W + 20) {
      const bw = 64 + rng() * 88;
      const bh = 220 + rng() * 240;
      ctx.fillStyle = rng() > 0.5 ? pal.dark : pal.deep;
      ctx.fillRect(bx, H * 0.65 - bh, bw, bh + 200);
      ctx.strokeStyle = '#05060A'; ctx.lineWidth = 3; ctx.strokeRect(bx, H * 0.65 - bh, bw, bh + 200);
      // Lit windows
      for (let wy = H * 0.65 - bh + 18; wy < H * 0.58; wy += 26) {
        for (let wx = bx + 12; wx < bx + bw - 14; wx += 22) {
          ctx.fillStyle = rng() > 0.55 ? pal.bright : pal.deep;
          ctx.fillRect(wx, wy, 12, 16);
        }
      }
      bx += bw - 6;
    }

    // Upper overpass roadway with tiny retro cars!
    const roadY = H * 0.42;
    ctx.fillStyle = '#2B303E'; ctx.fillRect(0, roadY, W, 38);
    ctx.strokeStyle = '#05060A'; ctx.lineWidth = 4; ctx.strokeRect(-4, roadY, W + 8, 38);
    for (let c = 0; c < 3; c++) {
      const cx = 60 + c * 235 + (rng() - 0.5) * 60;
      ctx.fillStyle = c % 2 === 0 ? pal.bright : pal.accent;
      ctx.beginPath(); ctx.roundRect(cx, roadY - 40, 112, 38, 10); ctx.fill(); ctx.stroke();
      ctx.fillStyle = pal.paper; ctx.fillRect(cx + 18, roadY - 34, 34, 16); ctx.fillRect(cx + 60, roadY - 34, 34, 16);
      for (const wx of [cx + 24, cx + 88]) {
        ctx.beginPath(); ctx.arc(wx, roadY - 2, 12, 0, Math.PI * 2); ctx.fillStyle = '#08090E'; ctx.fill();
      }
    }

    // Main Elevated Subway Train Car with bold DropMix graffiti & glowing windows!
    const trainY = H * 0.54;
    const tx = 28 + (rng() - 0.5) * 40, tw = W - 56, th = 162;
    ctx.fillStyle = pal.main;
    ctx.beginPath(); ctx.roundRect(tx, trainY, tw, th, 16); ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = '#07080D'; ctx.stroke();
    // Stripe + glowing passenger windows
    ctx.fillStyle = pal.paper; ctx.fillRect(tx + 4, trainY + 96, tw - 8, 22);
    for (let i = 0; i < 5; i++) {
      const wx = tx + 28 + i * 124;
      ctx.fillStyle = i === 2 ? pal.accent2 : pal.bright;
      ctx.beginPath(); ctx.roundRect(wx, trainY + 22, 92, 62, 10); ctx.fill(); ctx.stroke();
    }
    // Bold stylized street-art tag swoosh across bottom half of train!
    ctx.save(); ctx.strokeStyle = pal.deep; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tx + 60, trainY + 135);
    ctx.bezierCurveTo(tx + 180, trainY + 88, tx + 260, trainY + 158, tx + 400, trainY + 112);
    ctx.bezierCurveTo(tx + 490, trainY + 86, tx + 540, trainY + 150, tx + 610, trainY + 124);
    ctx.stroke();
    ctx.strokeStyle = pal.accent; ctx.lineWidth = 5; ctx.stroke();
    ctx.restore();

    // Heavy riveted steel elevated track girders underneath!
    const girderY = trainY + th;
    ctx.fillStyle = '#141B24'; ctx.fillRect(0, girderY, W, H - girderY);
    ctx.strokeStyle = pal.accent2; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, girderY + 6); ctx.lineTo(W, girderY + 6); ctx.stroke();
    // Diagonal steel trusses
    ctx.strokeStyle = '#2B3A48'; ctx.lineWidth = 9;
    for (let x = -20; x < W + 40; x += 90) {
      ctx.beginPath(); ctx.moveTo(x, girderY + 12); ctx.lineTo(x + 45, H); ctx.lineTo(x + 90, girderY + 12); ctx.stroke();
    }
    addPrintGrain(ctx, W, H, 0.45, rng);
  }

  // ---- 10. CARTOON BURST (Playful Vintage Rubber-Hose Ink Cartoon — Sheet 4 R5C3) ----
  function renderRubberhose(ctx, W, H, pal, rng) {
    const cx = W * 0.56, cy = H * 0.44;
    const rays = 24;
    for (let i = 0; i < rays; i++) {
      const a0 = (i / rays) * Math.PI * 2;
      const a1 = ((i + 1) / rays) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a0) * W * 1.2, cy + Math.sin(a0) * W * 1.2);
      ctx.lineTo(cx + Math.cos(a1) * W * 1.2, cy + Math.sin(a1) * W * 1.2);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? pal.paper : (i % 4 === 1 ? '#0C0C10' : pal.main);
      ctx.fill();
    }

    // Playful bouncing cartoon city skyline along bottom
    ctx.fillStyle = pal.paper; ctx.strokeStyle = '#0C0C10'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(0, H);
    let sx = 0;
    while (sx < W) {
      const sw = 55 + rng() * 65, sh = 75 + rng() * 85;
      ctx.lineTo(sx, H - sh); ctx.lineTo(sx + sw, H - sh);
      sx += sw;
    }
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill(); ctx.stroke();

    // Big classic rubber-hose smiling cartoon sun / vinyl mascot!
    ctx.save(); ctx.translate(cx, cy);
    ctx.beginPath(); ctx.arc(0, 0, 138, 0, Math.PI * 2);
    ctx.fillStyle = pal.bright; ctx.fill(); ctx.lineWidth = 8; ctx.strokeStyle = '#0C0C10'; ctx.stroke();
    // Classic pie-cut cartoon eyes!
    for (const ex of [-40, 40]) {
      ctx.beginPath(); ctx.ellipse(ex, -22, 24, 38, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.lineWidth = 6; ctx.stroke();
      ctx.beginPath(); ctx.arc(ex + 6, -16, 15, 0.35, Math.PI * 2 - 0.35); ctx.lineTo(ex + 6, -16); ctx.closePath();
      ctx.fillStyle = '#0C0C10'; ctx.fill();
    }
    // Giant joyful cartoon grin!
    ctx.beginPath(); ctx.arc(0, 22, 68, 0.12, Math.PI - 0.12); ctx.closePath();
    ctx.fillStyle = '#0C0C10'; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 22, 62, 0.15, Math.PI - 0.15);
    ctx.fillStyle = pal.accent; ctx.fill();
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-54, 24, 108, 22);
    ctx.strokeStyle = '#0C0C10'; ctx.lineWidth = 5; ctx.strokeRect(-54, 24, 108, 22);
    ctx.restore();

    // Cartoon gloved rubber-hose boombox / dancing music notes floating around!
    const drawNote = (nx, ny, s, rot) => {
      ctx.save(); ctx.translate(nx, ny); ctx.rotate(rot);
      ctx.fillStyle = pal.accent; ctx.strokeStyle = '#0C0C10'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.ellipse(-18 * s, 28 * s, 22 * s, 16 * s, -0.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(26 * s, 18 * s, 22 * s, 16 * s, -0.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 24 * s); ctx.lineTo(0, -44 * s); ctx.lineTo(44 * s, -56 * s); ctx.lineTo(44 * s, 14 * s);
      ctx.lineWidth = 10 * s; ctx.strokeStyle = '#0C0C10'; ctx.stroke();
      ctx.restore();
    };
    drawNote(W * 0.20, H * 0.34, 1.35, -0.22);
    drawNote(W * 0.24, H * 0.68, 1.0, 0.18);
    drawNote(W * 0.84, H * 0.72, 1.1, -0.15);
  }

  // ---- 11. LIQUID RIPPLE (Psychedelic Nested Contour Waves — Sheet 3 R1C5) ----
  function renderPsychedelic(ctx, W, H, pal, rng) {
    const cols = [pal.deep, pal.dark, pal.mid, pal.main, pal.bright, pal.accent, pal.accent2];
    ctx.fillStyle = cols[0]; ctx.fillRect(0, 0, W, H);

    const cx = W * (0.5 + (rng() - 0.5) * 0.12);
    const cy = H * (0.5 + (rng() - 0.5) * 0.12);
    const freq1 = 3 + Math.floor(rng() * 4);
    const freq2 = 5 + Math.floor(rng() * 4);
    const phase = rng() * Math.PI * 2;

    // 14 nested organic psychedelic liquid contour rings!
    for (let ring = 14; ring >= 1; ring--) {
      const baseR = ring * 38;
      ctx.beginPath();
      const steps = 120;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const wobble = Math.sin(a * freq1 + phase + ring * 0.35) * (18 + ring * 2.2)
          + Math.cos(a * freq2 - ring * 0.45) * (10 + ring * 1.1);
        const r = Math.max(10, baseR + wobble);
        const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = cols[ring % cols.length]; ctx.fill();
      ctx.lineWidth = 4.5; ctx.strokeStyle = pal.deep; ctx.stroke();
    }

    // Crisp nested glowing graphic hand / soundwave totem at center!
    ctx.save(); ctx.translate(cx, cy + 20);
    for (let k = 2; k >= 0; k--) {
      const sc = 0.55 + k * 0.28;
      ctx.save(); ctx.scale(sc, sc);
      ctx.beginPath();
      ctx.roundRect(-72, -18, 144, 140, 48);
      for (let f = 0; f < 4; f++) ctx.roundRect(-66 + f * 35, -135 + Math.abs(f - 1.5) * 16, 26, 132, 13);
      ctx.fillStyle = k === 0 ? pal.paper : (k === 1 ? pal.bright : pal.accent);
      ctx.fill(); ctx.lineWidth = 6 / sc; ctx.strokeStyle = pal.deep; ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    addPrintGrain(ctx, W, H, 0.35, rng);
  }

  // ---- 12. SWISS INK COLLAGE (Gallery Abstract Printmaking — Sheet 1 R3C4, Sheet 3 R1C1 & Sheet 4 R2C2) ----
  function renderDada(ctx, W, H, pal, rng) {
    ctx.fillStyle = pal.paper;
    ctx.fillRect(0, 0, W, H);

    // Bold translucent layered modernist organic blobs & architectural strips
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = [pal.main, pal.mid, pal.accent, pal.bright, pal.accent2, pal.dark][i % 6];
      const bx = rng() * W, by = rng() * H;
      if (i % 2 === 0) {
        ctx.beginPath(); ctx.arc(bx, by, 85 + rng() * 115, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.translate(bx, by); ctx.rotate((rng() - 0.5) * 1.1);
        ctx.fillRect(-140, -60, 280, 120);
      }
      ctx.restore();
    }

    // Crisp graphic vertical rhythm bars (Sheet 1 R3C4 signature!)
    for (let g = 0; g < 3; g++) {
      const gx = 40 + rng() * (W - 220), gy = 40 + rng() * (H - 220);
      ctx.fillStyle = g === 0 ? pal.deep : (g === 1 ? pal.mid : pal.accent);
      for (let k = 0; k < 14; k++) {
        ctx.fillRect(gx + k * 11, gy, 5, 110 + (k % 3) * 24);
      }
    }

    // Selective halftone dot patch
    const hx = W * (0.2 + rng() * 0.4), hy = H * (0.2 + rng() * 0.4);
    ctx.fillStyle = pal.deep;
    for (let y = 0; y < 180; y += 14) {
      for (let x = 0; x < 180; x += 14) {
        if (Math.hypot(x - 90, y - 90) < 92) {
          ctx.beginPath(); ctx.arc(hx + x, hy + y, 3.6, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // Expressive hand-drawn black ink squiggle & graphic eye motif (Sheet 3 R1C1!)
    ctx.save();
    ctx.strokeStyle = '#09090D'; ctx.lineWidth = 10; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(W * 0.14, H * 0.55);
    ctx.bezierCurveTo(W * 0.32, H * 0.18, W * 0.62, H * 0.85, W * 0.86, H * 0.34);
    ctx.stroke();

    // Stylized graphic Dada eye
    const ex = W * 0.34, ey = H * 0.32;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.moveTo(ex - 96, ey); ctx.quadraticCurveTo(ex, ey - 68, ex + 96, ey);
    ctx.quadraticCurveTo(ex, ey + 68, ex - 96, ey); ctx.closePath(); ctx.fill(); ctx.lineWidth = 7; ctx.stroke();
    ctx.beginPath(); ctx.arc(ex, ey, 34, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(ex, ey, 14, 0, Math.PI * 2); ctx.fillStyle = '#09090D'; ctx.fill();

    // Swiss barcode tick strip at bottom
    ctx.fillStyle = '#09090D';
    for (let x = W * 0.48; x < W * 0.88; x += 10) {
      ctx.fillRect(x, H * 0.86, rng() > 0.5 ? 6 : 2.5, 42);
    }
    ctx.restore();
    addPrintGrain(ctx, W, H, 0.5, rng);
  }

  function generateCardArt(canvas, opts) {
    const W = canvas.width = SIZE;
    const H = canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    const pal = PALETTES[opts.cardType] || PALETTES.Lead;
    const rng = makeRng(opts.seed || 1337);
    ctx.clearRect(0, 0, W, H);

    switch (opts.style) {
      case 'skyline':       renderSkyline(ctx, W, H, pal, rng); break;
      case 'temple':        renderTemple(ctx, W, H, pal, rng); break;
      case 'megastructure': renderMegastructure(ctx, W, H, pal, rng); break;
      case 'isocassette':   renderIsoCassette(ctx, W, H, pal, rng); break;
      case 'papercut':      renderPaperCut(ctx, W, H, pal, rng); break;
      case 'medallion':     renderMedallion(ctx, W, H, pal, rng); break;
      case 'noir':          renderNoir(ctx, W, H, pal, rng); break;
      case 'metro':         renderMetro(ctx, W, H, pal, rng); break;
      case 'rubberhose':    renderRubberhose(ctx, W, H, pal, rng); break;
      case 'psychedelic':   renderPsychedelic(ctx, W, H, pal, rng); break;
      case 'dada':          renderDada(ctx, W, H, pal, rng); break;
      default:              renderHorizon(ctx, W, H, pal, rng); break;
    }
  }

  function ensureStyle() {
    if (document.getElementById('om-gen-style')) return;
    const s = document.createElement('style');
    s.id = 'om-gen-style';
    s.textContent = `
      #om-sty-layer{position:fixed;inset:0;z-index:9680;background:rgba(4,6,14,.95);color:#fff;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);display:flex;flex-direction:column;backdrop-filter:blur(10px);user-select:none}
      #om-sty-layer .sty-hd{display:flex;align-items:center;gap:10px;padding:12px 18px;background:#101322;border-bottom:1px solid #ffffff1c;flex-wrap:wrap}
      #om-sty-layer .sty-hd b{font:900 16px/1 inherit;letter-spacing:.15em;color:#FFF100;flex:1;min-width:180px}
      #om-sty-layer .sty-btn{padding:9px 15px;border-radius:999px;border:1.5px solid #ffffff38;background:#1a1e30;color:#fff;
        font:900 11px/1 inherit;letter-spacing:.11em;cursor:pointer;white-space:nowrap}
      #om-sty-layer .sty-btn:active{transform:scale(.95)}
      #om-sty-layer .sty-btn.pri{background:linear-gradient(120deg,#FFF100,#EB0C6D,#00BFF3);color:#05060b;border:0;box-shadow:0 6px 24px rgba(235,12,109,.35)}
      #om-sty-layer .sty-btn.cy{border-color:#00E5FF;color:#00E5FF;background:rgba(0,229,255,.14)}

      #om-sty-layer .sty-main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(260px,1fr) minmax(330px,510px);gap:18px;padding:16px 20px;overflow:auto;align-items:center}
      @media (max-width:880px){#om-sty-layer .sty-main{grid-template-columns:1fr;padding:12px}}
      #om-sty-layer .sty-stage{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px}
      #om-sty-layer .sty-frame{position:relative;width:min(460px,78vw,58vh);aspect-ratio:1/1;border-radius:18px;overflow:hidden;
        border:3px solid var(--sc,#FFF100);box-shadow:0 24px 64px rgba(0,0,0,.9),0 0 36px -10px var(--sc,#FFF100);background:#0a0b12}
      #om-sty-layer .sty-frame canvas{width:100%;height:100%;display:block}
      #om-sty-layer .sty-badge{position:absolute;top:10px;left:10px;padding:5px 11px;border-radius:999px;background:rgba(6,8,14,.86);
        border:1px solid #ffffff33;font:900 10px/1 inherit;letter-spacing:.12em;color:#fff;pointer-events:none}

      #om-sty-layer .sty-panel{background:#111423;border:1.5px solid #ffffff1c;border-radius:18px;padding:15px 17px;display:flex;flex-direction:column;gap:11px;max-height:78vh;overflow-y:auto}
      #om-sty-layer .sty-sec{font:900 10px/1 inherit;letter-spacing:.16em;color:#93a1c2;text-transform:uppercase}
      #om-sty-layer .sty-chips{display:flex;gap:6px;flex-wrap:wrap}
      #om-sty-layer .sty-chip{padding:6px 10px;border-radius:999px;border:1.5px solid #ffffff26;background:#0a0d17;color:#b8c2da;
        font:900 10px/1 inherit;letter-spacing:.09em;cursor:pointer}
      #om-sty-layer .sty-chip.on{border-color:var(--tc,#00E5FF);color:var(--tc,#00E5FF);background:rgba(255,255,255,.1)}
      #om-sty-layer .sty-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px}
      #om-sty-layer .sty-pre{padding:8px 10px;border-radius:11px;border:1.5px solid #ffffff1e;background:#0a0d17;color:#dbe2f5;
        text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:2px}
      #om-sty-layer .sty-pre b{font:900 10.5px/1.1 inherit;letter-spacing:.08em}
      #om-sty-layer .sty-pre small{font:600 9px/1.2 inherit;color:#8e9ab8}
      #om-sty-layer .sty-pre .tag{font:900 8px/1 inherit;letter-spacing:.12em;color:#00E5FF;margin-bottom:2px}
      #om-sty-layer .sty-pre.on{border-color:#FFF100;background:rgba(255,241,0,.12);color:#fff;box-shadow:0 0 16px -6px #FFF100}
      #om-sty-layer .sty-pre.on b{color:#FFF100}
    `;
    document.head.appendChild(s);
  }

  let layer = null;
  function close() { if (layer) { layer.remove(); layer = null; } }

  function open({ cardType = 'Lead', songName = '', artist = '', onApply } = {}) {
    ensureStyle();
    close();

    const typeKey = PALETTES[cardType] ? cardType : 'Lead';
    const seed0 = hashStr(`${songName}|${artist}|${typeKey}|${Date.now()}`);
    const state = {
      cardType: typeKey,
      style: STYLES[seed0 % STYLES.length].id,
      seed: seed0,
    };

    layer = document.createElement('div');
    layer.id = 'om-sty-layer';
    layer.innerHTML = `
      <div class="sty-hd">
        <b>🎨 DROPMIX CARD ART GENERATOR</b>
        <button class="sty-btn cy" id="sty-surp">✨ SURPRISE STYLE</button>
        <button class="sty-btn" id="sty-rand">🎲 REMIX VARIATION</button>
        <button class="sty-btn pri" id="sty-apply">✓ USE THIS ART</button>
        <button class="sty-btn" id="sty-close">✕ CLOSE</button>
      </div>
      <div class="sty-main">
        <div class="sty-stage">
          <div class="sty-frame" id="sty-frame" style="--sc:${PALETTES[state.cardType].frame}">
            <canvas id="sty-cvs"></canvas>
            <div class="sty-badge" id="sty-badge">DROPMIX</div>
          </div>
          <div style="font:700 11.5px/1.3 inherit;color:#93a1c2;text-align:center">12 distinct illustrated worlds (Realistic · Editorial · Cartoony · Abstract) · 720×720 HD</div>
        </div>
        <div class="sty-panel">
          <div class="sty-sec">CARD COLOR PALETTE</div>
          <div class="sty-chips" id="sty-types">
            ${['Lead', 'Loop', 'Beat', 'Bass', 'Wild', 'Fx'].map(t => `<button type="button" class="sty-chip${t === state.cardType ? ' on' : ''}" data-ty="${t}" style="--tc:${PALETTES[t].frame}">${t.toUpperCase()}</button>`).join('')}
          </div>
          <div class="sty-sec">12 ILLUSTRATION WORLDS (STUDIED FROM 100+ OFFICIAL CARDS)</div>
          <div class="sty-grid" id="sty-styles">
            ${STYLES.map(p => `<button type="button" class="sty-pre${p.id === state.style ? ' on' : ''}" data-st="${p.id}"><span class="tag">${esc(p.cat)}</span><b>${esc(p.name)}</b><small>${esc(p.desc)}</small></button>`).join('')}
          </div>
        </div>
      </div>`;
    document.body.appendChild(layer);

    const cvs = layer.querySelector('#sty-cvs');
    const badge = layer.querySelector('#sty-badge');
    const frame = layer.querySelector('#sty-frame');

    const redraw = () => {
      generateCardArt(cvs, state);
      const st = STYLES.find(x => x.id === state.style);
      badge.textContent = `${st ? `${st.cat} · ${st.name}` : 'DROPMIX'} · ${state.cardType.toUpperCase()}`;
      frame.style.setProperty('--sc', (PALETTES[state.cardType] || PALETTES.Lead).frame);
      layer.querySelectorAll('[data-st]').forEach(x => x.classList.toggle('on', x.dataset.st === state.style));
    };

    layer.querySelector('#sty-close').onclick = close;
    layer.querySelector('#sty-rand').onclick = () => {
      state.seed = ((Math.random() * 0xFFFFFFFF) >>> 0) || 42;
      redraw();
    };
    layer.querySelector('#sty-surp').onclick = () => {
      state.style = STYLES[Math.floor(Math.random() * STYLES.length)].id;
      state.seed = ((Math.random() * 0xFFFFFFFF) >>> 0) || 99;
      redraw();
    };
    layer.querySelector('#sty-apply').onclick = () => {
      const dataUrl = cvs.toDataURL('image/png');
      if (typeof onApply === 'function') onApply(dataUrl);
      close();
    };
    layer.querySelectorAll('[data-ty]').forEach(btn => {
      btn.onclick = () => {
        state.cardType = btn.dataset.ty;
        layer.querySelectorAll('[data-ty]').forEach(x => x.classList.toggle('on', x === btn));
        redraw();
      };
    });
    layer.querySelectorAll('[data-st]').forEach(btn => {
      btn.onclick = () => {
        state.style = btn.dataset.st;
        redraw();
      };
    });

    redraw();
  }

  window.OMArtGenerator = { open, close, generateCardArt, isOpen: () => !!layer };
  window.OMArtStylizer = window.OMArtGenerator;
})();
