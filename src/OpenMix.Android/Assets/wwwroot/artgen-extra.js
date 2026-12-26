// OpenMix — DropMix Card Art Generator: Pages 4–7 (48 Additional Distinct Art Styles)
// Studied across all 440 official DropMix cards: Editorial/Printmaking, Cartoony/Pop, Psychedelic/Optical & Modernist Abstract.
(() => {
  const R = (window.OMArtRenderers = window.OMArtRenderers || {});

  function star(ctx, sx, sy, r1, r2, pts = 5) {
    ctx.beginPath();
    for (let i = 0; i < pts * 2; i++) {
      const a = (i / (pts * 2)) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 === 0 ? r1 : r2;
      if (i === 0) ctx.moveTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
      else ctx.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
    }
    ctx.closePath();
  }

  // ==================== PAGE 4: EDITORIAL & PRINTMAKING ====================

  // 1. LAYERED PAPER-CUT OWL (Sheet 1 R2C5 & Sheet 2 R4C2)
  R.papercut = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.deep; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 2 === 0 ? pal.main + '18' : pal.accent + '18';
      ctx.beginPath(); ctx.arc(rng() * W, rng() * H, 28 + rng() * 68, 0, Math.PI * 2); ctx.fill();
    }
    const cx = W * 0.5, cy = H * 0.52;
    const sh = (b = 26, dy = 13) => { ctx.shadowColor = 'rgba(0,0,0,0.52)'; ctx.shadowBlur = b; ctx.shadowOffsetY = dy; };
    ctx.save(); sh(34, 18);
    ctx.beginPath(); ctx.ellipse(cx, cy + 40, 290, 260, 0, 0, Math.PI * 2); ctx.fillStyle = pal.dark; ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx - 290, cy - 160); ctx.lineTo(cx, cy - 70); ctx.lineTo(cx + 290, cy - 160);
    ctx.lineTo(cx + 220, cy - 270); ctx.lineTo(cx, cy - 180); ctx.lineTo(cx - 220, cy - 270); ctx.closePath();
    ctx.fillStyle = pal.accent2; ctx.fill(); ctx.restore();
    for (const side of [-1, 1]) {
      const ex = cx + side * 152, ey = cy - 12;
      for (const [r, col] of [[152, pal.mid], [124, pal.main], [94, pal.dark], [68, pal.paper]]) {
        ctx.save(); sh(22, 10); ctx.beginPath(); ctx.arc(ex, ey, r, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); ctx.restore();
      }
      ctx.save(); ctx.translate(ex, ey); ctx.rotate(rng() * Math.PI);
      for (let k = 0; k < 3; k++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.beginPath(); ctx.arc(0, 0, 52, -0.35, 0.35); ctx.arc(0, 0, 18, 0.35, -0.35, true); ctx.closePath();
        ctx.fillStyle = pal.deep; ctx.fill();
      }
      ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fillStyle = pal.accent; ctx.fill(); ctx.restore();
    }
    ctx.save(); sh(24, 12);
    ctx.beginPath(); ctx.moveTo(cx, cy + 28); ctx.lineTo(cx - 46, cy + 96); ctx.lineTo(cx, cy + 162); ctx.closePath(); ctx.fillStyle = pal.bright; ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx, cy + 28); ctx.lineTo(cx + 46, cy + 96); ctx.lineTo(cx, cy + 162); ctx.closePath(); ctx.fillStyle = pal.mid; ctx.fill();
    ctx.restore();
    grain(ctx, W, H, 0.4, rng);
  };

  // 2. VINTAGE MEDALLION CREST (Sheet 3 R3C3 & Sheet 4 R2C4)
  R.medallion = (ctx, W, H, pal, rng, grain) => {
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.5, 60, W * 0.5, H * 0.5, W * 0.72);
    bg.addColorStop(0, pal.mid); bg.addColorStop(1, pal.dark);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = pal.paper; ctx.lineWidth = 4; ctx.strokeRect(34, 34, W - 68, H - 68);
    ctx.strokeStyle = pal.bright; ctx.lineWidth = 2; ctx.strokeRect(46, 46, W - 92, H - 92);
    for (const sx of [78, W - 78]) for (const sy of [78, H - 78]) {
      ctx.beginPath(); ctx.arc(sx, sy, 28, 0, Math.PI * 2); ctx.fillStyle = pal.deep; ctx.fill(); ctx.strokeStyle = pal.paper; ctx.stroke();
      star(ctx, sx, sy, 18, 7); ctx.fillStyle = pal.bright; ctx.fill();
    }
    const cx = W * 0.5, cy = H * 0.5, rd = 236;
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, rd, 0, Math.PI * 2); ctx.fillStyle = pal.deep; ctx.fill(); ctx.clip();
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * rd * 1.2, cy + Math.sin(a) * rd * 1.2);
      ctx.lineWidth = i % 2 === 0 ? 7 : 3; ctx.strokeStyle = i % 2 === 0 ? pal.main + '66' : pal.paper + '44'; ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath(); ctx.arc(cx, cy, rd, 0, Math.PI * 2); ctx.lineWidth = 10; ctx.strokeStyle = pal.paper; ctx.stroke();
    ctx.save(); ctx.translate(cx, cy);
    for (const side of [-1, 1]) for (let f = 0; f < 5; f++) {
      ctx.save(); ctx.scale(side, 1); ctx.rotate(-0.32 + f * 0.19);
      ctx.beginPath(); ctx.ellipse(120 - f * 8, 0, 88 - f * 8, 22, 0, 0, Math.PI * 2);
      ctx.fillStyle = f % 2 === 0 ? pal.paper : pal.bright; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = pal.deep; ctx.stroke(); ctx.restore();
    }
    ctx.beginPath(); ctx.arc(0, 12, 92, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = pal.deep; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 12, 30, 0, Math.PI * 2); ctx.fillStyle = pal.accent; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-58, -74); ctx.lineTo(-68, -132); ctx.lineTo(-28, -104); ctx.lineTo(0, -148);
    ctx.lineTo(28, -104); ctx.lineTo(68, -132); ctx.lineTo(58, -74); ctx.closePath();
    ctx.fillStyle = pal.bright; ctx.fill(); ctx.lineWidth = 5; ctx.stroke(); ctx.restore();
    grain(ctx, W, H, 0.85, rng);
  };

  // 3. PULP NOIR CROSSHAIR (Sheet 1 R1C2 & Sheet 2 R2C3)
  R.noir = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = '#050508'; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 95; i++) { ctx.fillStyle = i % 3 === 0 ? pal.bright : pal.main; ctx.fillRect(rng() * W, rng() * H, 2 + rng() * 2.5, 2 + rng() * 2.5); }
    const cx = W * 0.5, cy = H * 0.46, rd = 248;
    ctx.strokeStyle = pal.main; ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(cx, cy, rd, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(cx, cy, rd - 20, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(W, cy); ctx.moveTo(cx, 0); ctx.lineTo(cx, H); ctx.stroke();
    ctx.save(); ctx.translate(cx, H * 0.56);
    ctx.fillStyle = '#050508';
    ctx.beginPath(); ctx.moveTo(-250, 320); ctx.quadraticCurveTo(-210, 40, -90, -10); ctx.lineTo(90, -10); ctx.quadraticCurveTo(210, 40, 250, 320); ctx.closePath(); ctx.fill();
    ctx.fillStyle = pal.main;
    ctx.beginPath(); ctx.moveTo(-180, 310); ctx.lineTo(-145, 78); ctx.lineTo(-60, 12); ctx.lineTo(-22, 145); ctx.lineTo(-98, 310); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(180, 310); ctx.lineTo(148, 86); ctx.lineTo(66, 16); ctx.lineTo(30, 148); ctx.lineTo(106, 310); ctx.closePath(); ctx.fill();
    ctx.fillStyle = pal.paper; ctx.beginPath(); ctx.moveTo(-24, -4); ctx.lineTo(24, -4); ctx.lineTo(8, 72); ctx.lineTo(-8, 72); ctx.closePath(); ctx.fill();
    ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.moveTo(-10, 20); ctx.lineTo(10, 20); ctx.lineTo(18, 130); ctx.lineTo(0, 152); ctx.lineTo(-18, 130); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, -95, 68, 82, 0, 0, Math.PI * 2); ctx.fillStyle = '#050508'; ctx.fill();
    ctx.beginPath(); ctx.ellipse(24, -85, 38, 62, 0.1, -Math.PI * 0.5, Math.PI * 0.5); ctx.fillStyle = pal.main; ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, -148, 132, 26, -0.06, 0, Math.PI * 2); ctx.fillStyle = '#050508'; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = pal.main; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-76, -152); ctx.lineTo(-56, -238); ctx.quadraticCurveTo(0, -252, 56, -238); ctx.lineTo(76, -152); ctx.closePath(); ctx.fillStyle = '#050508'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(10, -236); ctx.lineTo(54, -234); ctx.lineTo(66, -156); ctx.lineTo(18, -156); ctx.closePath(); ctx.fillStyle = pal.main; ctx.fill();
    ctx.fillStyle = pal.paper; ctx.fillRect(-52, -112, 42, 20); ctx.fillRect(10, -112, 42, 20); ctx.restore();
    grain(ctx, W, H, 0.45, rng);
  };

  // 4. CRYING WOODCUT EYE (All1 R2C2!)
  R.cryingeye = (ctx, W, H, pal, rng, grain) => {
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.46, 80, W * 0.5, H * 0.5, W * 0.72);
    bg.addColorStop(0, pal.paper); bg.addColorStop(0.68, pal.bright + '55'); bg.addColorStop(1, pal.dark);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.43;
    // Engraved woodcut lashes & shadow arcs
    ctx.strokeStyle = '#0B0B10'; ctx.lineCap = 'round';
    for (let i = 0; i < 28; i++) {
      const t = i / 27, a = -Math.PI * 0.85 + t * Math.PI * 0.7;
      ctx.lineWidth = 4 + (i % 3);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 195, cy + Math.sin(a) * 105);
      ctx.lineTo(cx + Math.cos(a) * (248 + rng() * 32), cy + Math.sin(a) * (145 + rng() * 24));
      ctx.stroke();
    }
    // Almond eye silhouette
    ctx.beginPath();
    ctx.moveTo(cx - 220, cy); ctx.bezierCurveTo(cx - 110, cy - 135, cx + 110, cy - 135, cx + 220, cy);
    ctx.bezierCurveTo(cx + 110, cy + 125, cx - 110, cy + 125, cx - 220, cy); ctx.closePath();
    ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.lineWidth = 10; ctx.strokeStyle = '#0B0B10'; ctx.stroke();
    // Iris + radial engraving hatch + specular glint
    ctx.save(); ctx.clip();
    ctx.beginPath(); ctx.arc(cx, cy, 88, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill(); ctx.lineWidth = 8; ctx.stroke();
    for (let i = 0; i < 42; i++) {
      const a = (i / 42) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 40, cy + Math.sin(a) * 40); ctx.lineTo(cx + Math.cos(a) * 84, cy + Math.sin(a) * 84);
      ctx.lineWidth = 2.5; ctx.strokeStyle = pal.deep; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(cx, cy, 38, 0, Math.PI * 2); ctx.fillStyle = '#0B0B10'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx - 26, cy - 22, 16, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill();
    ctx.restore();
    // Bold glowing card-color teardrop falling cleanly below!
    const ty = H * 0.78;
    ctx.beginPath();
    ctx.moveTo(cx, ty - 115); ctx.bezierCurveTo(cx + 76, ty - 20, cx + 76, ty + 78, cx, ty + 78);
    ctx.bezierCurveTo(cx - 76, ty + 78, cx - 76, ty - 20, cx, ty - 115); ctx.closePath();
    ctx.fillStyle = pal.main; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = pal.deep; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(cx - 18, ty + 14, 10, 26, -0.2, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF88'; ctx.fill();
    grain(ctx, W, H, 0.75, rng);
  };

  // 5. RETRO TV STATIC EYE (All5 R2C5!)
  R.retrotv = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.mid; ctx.fillRect(0, 0, W, H);
    // Bold modernist stripes behind TV
    ctx.fillStyle = pal.paper; ctx.fillRect(0, H * 0.14, W, 62);
    ctx.fillStyle = pal.deep; ctx.fillRect(0, H * 0.14 + 62, W, 16);
    ctx.beginPath(); ctx.arc(W * 0.5, H * 0.44, 240, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
    // Mid-century vintage TV cabinet
    const tx = 108, ty = 225, tw = 504, th = 340;
    // Rabbit-ear antennas
    ctx.strokeStyle = pal.deep; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(W * 0.48, ty); ctx.lineTo(W * 0.28, 72); ctx.moveTo(W * 0.52, ty); ctx.lineTo(W * 0.74, 86); ctx.stroke();
    // TV box + legs
    ctx.fillStyle = pal.deep; ctx.fillRect(tx + 55, ty + th, 26, 46); ctx.fillRect(tx + tw - 81, ty + th, 26, 46);
    ctx.fillStyle = pal.paper; ctx.beginPath(); ctx.roundRect(tx, ty, tw, th, 26); ctx.fill();
    ctx.lineWidth = 8; ctx.strokeStyle = pal.deep; ctx.stroke();
    // CRT glass screen
    const sx = tx + 28, sy = ty + 28, sw = 344, sh = th - 56;
    ctx.save(); ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 28); ctx.fillStyle = '#14161D'; ctx.fill(); ctx.clip();
    // Scanline static + surreal monochrome eye on screen!
    for (let y = sy; y < sy + sh; y += 6) {
      ctx.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.18)';
      ctx.fillRect(sx, y, sw, 3);
    }
    const ex = sx + sw * 0.55, ey = sy + sh * 0.5;
    ctx.beginPath(); ctx.moveTo(ex - 135, ey); ctx.quadraticCurveTo(ex, ey - 90, ex + 135, ey);
    ctx.quadraticCurveTo(ex, ey + 90, ex - 135, ey); ctx.closePath(); ctx.fillStyle = '#F2F4F8'; ctx.fill();
    ctx.beginPath(); ctx.arc(ex, ey, 54, 0, Math.PI * 2); ctx.fillStyle = '#090A0E'; ctx.fill();
    ctx.beginPath(); ctx.arc(ex, ey, 22, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill();
    ctx.beginPath(); ctx.arc(ex - 16, ey - 16, 10, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill();
    ctx.restore();
    ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 28); ctx.lineWidth = 6; ctx.strokeStyle = pal.deep; ctx.stroke();
    // Tuning dials + speaker grille on right panel
    for (const dy of [ty + 78, ty + 162]) {
      ctx.beginPath(); ctx.arc(tx + tw - 66, dy, 30, 0, Math.PI * 2); ctx.fillStyle = pal.deep; ctx.fill();
      ctx.strokeStyle = pal.paper; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(tx + tw - 82, dy); ctx.lineTo(tx + tw - 50, dy); ctx.stroke();
    }
    ctx.strokeStyle = pal.deep; ctx.lineWidth = 5;
    for (let gy = ty + 225; gy < ty + th - 26; gy += 15) {
      ctx.beginPath(); ctx.moveTo(tx + tw - 102, gy); ctx.lineTo(tx + tw - 30, gy); ctx.stroke();
    }
    grain(ctx, W, H, 0.55, rng);
  };

  // 6. TATTOO HEART & ARROW (All7 R5C2!)
  R.tattooheart = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.bright; ctx.fillRect(0, 0, W, H);
    // Scalloped vintage flash border
    ctx.strokeStyle = pal.deep; ctx.lineWidth = 6; ctx.strokeRect(36, 36, W - 72, H - 72);
    for (const cx of [36, W - 36]) for (const cy of [36, H - 36]) {
      ctx.beginPath(); ctx.arc(cx, cy, 34, 0, Math.PI * 2); ctx.fillStyle = pal.bright; ctx.fill(); ctx.stroke();
    }
    const cx = W * 0.5, cy = H * 0.52;
    // Golden arrow piercing diagonally behind & through heart!
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.78);
    ctx.strokeStyle = pal.deep; ctx.lineWidth = 18; ctx.beginPath(); ctx.moveTo(-290, 0); ctx.lineTo(290, 0); ctx.stroke();
    ctx.strokeStyle = pal.accent; ctx.lineWidth = 9; ctx.stroke();
    // Arrowhead & fletching
    ctx.beginPath(); ctx.moveTo(310, 0); ctx.lineTo(245, -34); ctx.lineTo(260, 0); ctx.lineTo(245, 34); ctx.closePath();
    ctx.fillStyle = pal.accent; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = pal.deep; ctx.stroke();
    for (let f = 0; f < 3; f++) {
      ctx.beginPath(); ctx.moveTo(-275 + f * 26, 0); ctx.lineTo(-300 + f * 26, -34); ctx.lineTo(-275 + f * 26, -34); ctx.lineTo(-252 + f * 26, 0);
      ctx.lineTo(-275 + f * 26, 34); ctx.lineTo(-300 + f * 26, 34); ctx.closePath();
      ctx.fillStyle = pal.paper; ctx.fill(); ctx.stroke();
    }
    ctx.restore();
    // Classic engraved stylized heart!
    ctx.save(); ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.moveTo(0, 178);
    ctx.bezierCurveTo(-210, 62, -230, -145, -95, -168);
    ctx.bezierCurveTo(-25, -180, 0, -110, 0, -90);
    ctx.bezierCurveTo(0, -110, 25, -180, 95, -168);
    ctx.bezierCurveTo(230, -145, 210, 62, 0, 178); ctx.closePath();
    const hg = ctx.createLinearGradient(-140, -140, 140, 160);
    hg.addColorStop(0, pal.paper); hg.addColorStop(0.55, pal.main); hg.addColorStop(1, pal.mid);
    ctx.fillStyle = hg; ctx.fill(); ctx.lineWidth = 9; ctx.strokeStyle = pal.deep; ctx.stroke();
    // Engraving hatch lines + vintage banner ribbon!
    ctx.save(); ctx.clip();
    ctx.strokeStyle = pal.deep; ctx.lineWidth = 2.5;
    for (let y = -160; y < 180; y += 11) {
      ctx.beginPath(); ctx.moveTo(55, y); ctx.lineTo(220, y + 40); ctx.stroke();
    }
    ctx.restore();
    // Banner ribbon across heart
    ctx.beginPath(); ctx.roundRect(-195, -24, 390, 58, 12);
    ctx.fillStyle = pal.paper; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = pal.deep; ctx.stroke();
    ctx.restore();
    grain(ctx, W, H, 0.7, rng);
  };

  // 7. AZTEC SUNSTONE MANDALA (All6 R4C6!)
  R.aztec = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.deep; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.5;
    const rings = [325, 275, 222, 168, 118, 68];
    const cols = [pal.mid, pal.main, pal.dark, pal.accent, pal.bright, pal.paper];
    for (let r = 0; r < rings.length; r++) {
      ctx.beginPath(); ctx.arc(cx, cy, rings[r], 0, Math.PI * 2);
      ctx.fillStyle = cols[r % cols.length]; ctx.fill();
      ctx.lineWidth = 5; ctx.strokeStyle = pal.deep; ctx.stroke();
      const segs = 12 + r * 4;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
        ctx.strokeStyle = pal.deep; ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.moveTo(rings[r], 0); ctx.lineTo(r + 1 < rings.length ? rings[r + 1] : 0, 0); ctx.stroke();
        // Carved glyph block
        const midR = r + 1 < rings.length ? (rings[r] + rings[r + 1]) * 0.5 : rings[r] * 0.5;
        ctx.fillStyle = i % 2 === 0 ? pal.paper : pal.accent2;
        if (r < 4) ctx.fillRect(midR - 9, -7, 18, 14);
        ctx.restore();
      }
    }
    // 8 ceremonial sun pointers
    for (let i = 0; i < 8; i++) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate((i / 8) * Math.PI * 2);
      ctx.beginPath(); ctx.moveTo(222, -22); ctx.lineTo(345, 0); ctx.lineTo(222, 22); ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? pal.bright : pal.accent; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = pal.deep; ctx.stroke();
      ctx.restore();
    }
    // Center carved sun-face mask
    ctx.beginPath(); ctx.arc(cx, cy, 66, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill(); ctx.lineWidth = 5; ctx.stroke();
    ctx.fillStyle = pal.deep; ctx.fillRect(cx - 30, cy - 18, 18, 12); ctx.fillRect(cx + 12, cy - 18, 18, 12);
    ctx.fillRect(cx - 26, cy + 16, 52, 16);
    ctx.fillStyle = pal.paper; ctx.fillRect(cx - 20, cy + 20, 40, 8);
    grain(ctx, W, H, 0.7, rng);
  };

  // 8. STAINED GLASS ROSE WINDOW (All4 R7C7 & All7 R7C4!)
  R.stainedglass = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = '#08090D'; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.5;
    const cols = [pal.main, pal.accent, pal.accent2, pal.bright, pal.mid, pal.paper];
    // Radiant stained-glass mosaic wedges!
    const petals = 12;
    for (let ring = 4; ring >= 1; ring--) {
      const rOut = ring * 102, rIn = (ring - 1) * 102;
      for (let i = 0; i < petals; i++) {
        const a0 = (i / petals) * Math.PI * 2 + (ring % 2) * (Math.PI / petals);
        const a1 = a0 + (Math.PI * 2) / petals;
        ctx.beginPath();
        ctx.arc(cx, cy, rOut, a0, a1);
        ctx.arc(cx, cy, rIn, a1, a0, true);
        ctx.closePath();
        const col = cols[(i + ring * 2) % cols.length];
        const g = ctx.createRadialGradient(cx, cy, rIn, cx, cy, rOut);
        g.addColorStop(0, pal.paper); g.addColorStop(0.35, col); g.addColorStop(1, pal.dark);
        ctx.fillStyle = g; ctx.fill();
        ctx.lineWidth = 9; ctx.strokeStyle = '#09090D'; ctx.stroke();
      }
    }
    // Glowing sunlit oculus core
    const cg = ctx.createRadialGradient(cx, cy, 8, cx, cy, 110);
    cg.addColorStop(0, '#FFFFFF'); cg.addColorStop(0.5, pal.bright); cg.addColorStop(1, pal.main);
    ctx.beginPath(); ctx.arc(cx, cy, 96, 0, Math.PI * 2); ctx.fillStyle = cg; ctx.fill();
    ctx.lineWidth = 10; ctx.strokeStyle = '#09090D'; ctx.stroke();
    grain(ctx, W, H, 0.35, rng);
  };

  // 9. ART DECO SUNBURST (All7 R1C2 & Gatsby style!)
  R.artdeco = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.deep; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.56;
    // Crisp Art Deco golden geometric fan rays!
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.strokeStyle = i % 2 === 0 ? pal.main : pal.bright + '66';
      ctx.lineWidth = i % 2 === 0 ? 5 : 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * W, cy + Math.sin(a) * W); ctx.stroke();
    }
    // Stepped Art Deco skyscraper arch frames!
    for (let k = 0; k < 5; k++) {
      const inset = 34 + k * 28;
      ctx.strokeStyle = k % 2 === 0 ? pal.bright : pal.accent;
      ctx.lineWidth = k === 0 ? 7 : 3.5;
      ctx.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
    }
    // Symmetrical stepped Art Deco chevron spire!
    ctx.fillStyle = pal.deep; ctx.strokeStyle = pal.bright; ctx.lineWidth = 6;
    for (let s = 4; s >= 0; s--) {
      const sw = 120 + s * 68, sh = 420 - s * 46;
      ctx.beginPath(); ctx.rect(cx - sw / 2, H - sh, sw, sh);
      ctx.fillStyle = s % 2 === 0 ? pal.dark : pal.deep; ctx.fill(); ctx.stroke();
    }
    // Glowing diamond emblem at peak
    ctx.beginPath(); ctx.moveTo(cx, 118); ctx.lineTo(cx + 88, 224); ctx.lineTo(cx, 330); ctx.lineTo(cx - 88, 224); ctx.closePath();
    ctx.fillStyle = pal.main; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = pal.paper; ctx.stroke();
    grain(ctx, W, H, 0.4, rng);
  };

  // 10. LINOCUT TAROT MOON (Hand-carved B&W + Gold Foil!)
  R.tarot = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = '#0A0A0E'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = pal.paper; ctx.lineWidth = 6; ctx.strokeRect(28, 28, W - 56, H - 56);
    ctx.lineWidth = 2.5; ctx.strokeRect(42, 42, W - 84, H - 84);
    const cx = W * 0.5, cy = H * 0.36;
    // Carved crescent moon + radiant stars
    ctx.beginPath(); ctx.arc(cx, cy, 132, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill();
    ctx.beginPath(); ctx.arc(cx + 46, cy - 18, 114, 0, Math.PI * 2); ctx.fillStyle = '#0A0A0E'; ctx.fill();
    for (let i = 0; i < 14; i++) {
      star(ctx, 80 + rng() * (W - 160), 80 + rng() * 340, 10 + rng() * 14, 3.5 + rng() * 4, 4);
      ctx.fillStyle = i % 2 === 0 ? pal.paper : pal.bright; ctx.fill();
    }
    // Linocut carved ocean waves & twin watchtowers below!
    for (const tx of [125, W - 185]) {
      ctx.fillStyle = pal.paper; ctx.fillRect(tx, H * 0.58, 60, 220);
      ctx.fillStyle = '#0A0A0E'; ctx.fillRect(tx + 18, H * 0.63, 24, 44);
    }
    for (let wy = H * 0.68; wy < H - 46; wy += 24) {
      ctx.beginPath(); ctx.moveTo(46, wy);
      for (let x = 46; x <= W - 46; x += 28) ctx.quadraticCurveTo(x + 14, wy - 14, x + 28, wy);
      ctx.strokeStyle = wy % 48 === 0 ? pal.main : pal.paper; ctx.lineWidth = 5; ctx.stroke();
    }
    grain(ctx, W, H, 0.85, rng);
  };

  // 11. UKIYO-E GREAT WAVE (Japanese Woodblock Print!)
  R.ukiyoe = (ctx, W, H, pal, rng, grain) => {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, pal.paper); bg.addColorStop(0.55, pal.bright + '55'); bg.addColorStop(1, pal.paper);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // Bold crimson/accent rising sun disc
    ctx.beginPath(); ctx.arc(W * 0.72, H * 0.28, 92, 0, Math.PI * 2); ctx.fillStyle = pal.accent; ctx.fill();
    // Distant snow-capped sacred peak
    ctx.beginPath(); ctx.moveTo(W * 0.34, H * 0.74); ctx.quadraticCurveTo(W * 0.54, H * 0.44, W * 0.58, H * 0.44);
    ctx.quadraticCurveTo(W * 0.62, H * 0.44, W * 0.84, H * 0.74); ctx.closePath();
    ctx.fillStyle = pal.dark; ctx.fill();
    ctx.beginPath(); ctx.moveTo(W * 0.52, H * 0.52); ctx.lineTo(W * 0.58, H * 0.44); ctx.lineTo(W * 0.64, H * 0.52);
    ctx.lineTo(W * 0.60, H * 0.50); ctx.lineTo(W * 0.56, H * 0.54); ctx.closePath(); ctx.fillStyle = pal.paper; ctx.fill();
    // Sweeping curled woodblock wave cresting from left!
    const drawWave = (yOff, amp, col) => {
      ctx.beginPath(); ctx.moveTo(-20, H + 20); ctx.lineTo(-20, yOff);
      ctx.bezierCurveTo(W * 0.25, yOff - amp, W * 0.52, yOff - amp * 0.9, W * 0.56, yOff - amp * 0.25);
      ctx.bezierCurveTo(W * 0.38, yOff - amp * 0.22, W * 0.40, yOff + 40, W + 20, yOff + 20);
      ctx.lineTo(W + 20, H + 20); ctx.closePath();
      ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = pal.deep; ctx.stroke();
    };
    drawWave(H * 0.56, 260, pal.mid);
    drawWave(H * 0.72, 160, pal.main);
    drawWave(H * 0.84, 90, pal.dark);
    // Frothy white spray dots at wave claw!
    for (let i = 0; i < 40; i++) {
      ctx.beginPath(); ctx.arc(W * 0.48 + (rng() - 0.5) * 210, H * 0.32 + (rng() - 0.5) * 160, 3 + rng() * 9, 0, Math.PI * 2);
      ctx.fillStyle = pal.paper; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = pal.deep; ctx.stroke();
    }
    grain(ctx, W, H, 0.9, rng);
  };

  // 12. SUMI-E INK WASH & BAMBOO (Zen Brush Painting!)
  R.sumie = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.paper; ctx.fillRect(0, 0, W, H);
    // Soft ink-wash mountain mist
    for (let m = 0; m < 3; m++) {
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 60) ctx.lineTo(x, H * (0.48 + m * 0.14) - Math.sin(x * 0.008 + m * 2) * 75);
      ctx.lineTo(W, H); ctx.closePath();
      ctx.fillStyle = m === 0 ? pal.mid + '30' : (m === 1 ? pal.dark + '44' : pal.deep + '55'); ctx.fill();
    }
    // Red/accent Japanese hanko seal stamp in corner!
    ctx.fillStyle = pal.accent; ctx.fillRect(W - 108, 56, 52, 52);
    ctx.strokeStyle = pal.paper; ctx.lineWidth = 3; ctx.strokeRect(W - 100, 64, 36, 36);
    // Graceful brushed bamboo stalks & ink leaves!
    for (let b = 0; b < 4; b++) {
      const bx = 110 + b * 155 + (rng() - 0.5) * 50;
      ctx.strokeStyle = b % 2 === 0 ? '#111216' : pal.dark; ctx.lineCap = 'butt';
      let y = H;
      while (y > 40) {
        const seg = 85 + rng() * 40;
        ctx.lineWidth = 14 - b * 1.5;
        ctx.beginPath(); ctx.moveTo(bx + (H - y) * 0.04, y); ctx.lineTo(bx + (H - y + seg) * 0.04, y - seg + 6); ctx.stroke();
        // Bamboo leaves sprouting from nodes
        for (let lf = 0; lf < 3; lf++) {
          ctx.save(); ctx.translate(bx + (H - y) * 0.04, y - seg + 4);
          ctx.rotate((lf - 1) * 0.65 + (b % 2 ? 0.5 : -0.5));
          ctx.beginPath(); ctx.ellipse(46, 0, 48, 9, 0, 0, Math.PI * 2); ctx.fillStyle = '#111216'; ctx.fill(); ctx.restore();
        }
        y -= seg;
      }
    }
    grain(ctx, W, H, 0.9, rng);
  };

  // ==================== PAGE 5: CARTOONY & POP ART ====================

  // 13. RETRO CARTOON BURST (Sheet 4 R5C3)
  R.rubberhose = (ctx, W, H, pal, rng) => {
    const cx = W * 0.54, cy = H * 0.44;
    for (let i = 0; i < 24; i++) {
      const a0 = (i / 24) * Math.PI * 2, a1 = ((i + 1) / 24) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a0) * W * 1.2, cy + Math.sin(a0) * W * 1.2);
      ctx.lineTo(cx + Math.cos(a1) * W * 1.2, cy + Math.sin(a1) * W * 1.2); ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? pal.paper : (i % 4 === 1 ? '#0C0C10' : pal.main); ctx.fill();
    }
    ctx.fillStyle = pal.paper; ctx.strokeStyle = '#0C0C10'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(0, H);
    for (let sx = 0; sx < W;) { const sw = 55 + rng() * 65, sh = 75 + rng() * 85; ctx.lineTo(sx, H - sh); ctx.lineTo(sx + sw, H - sh); sx += sw; }
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.save(); ctx.translate(cx, cy);
    ctx.beginPath(); ctx.arc(0, 0, 138, 0, Math.PI * 2); ctx.fillStyle = pal.bright; ctx.fill(); ctx.lineWidth = 8; ctx.stroke();
    for (const ex of [-40, 40]) {
      ctx.beginPath(); ctx.ellipse(ex, -22, 24, 38, 0, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.lineWidth = 6; ctx.stroke();
      ctx.beginPath(); ctx.arc(ex + 6, -16, 15, 0.35, Math.PI * 2 - 0.35); ctx.lineTo(ex + 6, -16); ctx.closePath(); ctx.fillStyle = '#0C0C10'; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(0, 22, 68, 0.12, Math.PI - 0.12); ctx.closePath(); ctx.fillStyle = '#0C0C10'; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 22, 62, 0.15, Math.PI - 0.15); ctx.fillStyle = pal.accent; ctx.fill();
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-54, 24, 108, 22); ctx.strokeRect(-54, 24, 108, 22); ctx.restore();
  };

  // 14. 80s MEMPHIS CONFETTI PARTY (All3 R2C3 & All7 R3C5!)
  R.memphis = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = pal.bright; ctx.fillRect(0, 0, W, H);
    const cols = [pal.main, pal.accent, pal.accent2, pal.mid, pal.paper, '#0E0E14'];
    // Bold overlapping Memphis polygons, dots, checker stripes & squiggles!
    for (let i = 0; i < 36; i++) {
      ctx.save(); ctx.translate(rng() * W, rng() * H); ctx.rotate(rng() * Math.PI * 2);
      const kind = i % 4;
      ctx.fillStyle = cols[i % cols.length]; ctx.strokeStyle = '#0E0E14'; ctx.lineWidth = 5;
      if (kind === 0) {
        const s = 40 + rng() * 75; ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.9, s * 0.8); ctx.lineTo(-s * 0.9, s * 0.8); ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (kind === 1) {
        ctx.beginPath(); ctx.arc(0, 0, 22 + rng() * 48, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (kind === 2) {
        // Memphis zigzag lightning squiggle
        ctx.beginPath(); ctx.moveTo(-60, 0);
        for (let k = 1; k <= 5; k++) ctx.lineTo(-60 + k * 24, k % 2 ? -22 : 22);
        ctx.lineWidth = 10; ctx.strokeStyle = cols[(i + 2) % cols.length]; ctx.stroke();
      } else {
        ctx.fillRect(-50, -18, 100, 36); ctx.strokeRect(-50, -18, 100, 36);
      }
      ctx.restore();
    }
    // Giant bubblegum pop sunglasses centerpiece!
    ctx.save(); ctx.translate(W * 0.5, H * 0.5); ctx.rotate(-0.12);
    ctx.fillStyle = pal.deep; ctx.strokeStyle = '#0E0E14'; ctx.lineWidth = 10;
    for (const sx of [-125, 125]) {
      ctx.beginPath(); ctx.moveTo(sx - 105, -62); ctx.lineTo(sx + 105, -62); ctx.lineTo(sx + 78, 66); ctx.lineTo(sx - 78, 66); ctx.closePath();
      ctx.fillStyle = pal.deep; ctx.fill(); ctx.stroke();
      ctx.fillStyle = pal.accent2; ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.moveTo(sx - 68, -44); ctx.lineTo(sx - 18, -44); ctx.lineTo(sx - 48, 44); ctx.lineTo(sx - 72, 44); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = '#0E0E14'; ctx.fillRect(-30, -48, 60, 22);
    ctx.restore();
  };

  // 15. PUNK ZINE COLLAGE (Centuries style!)
  R.punkzine = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.main; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 6; i++) {
      ctx.save(); ctx.translate(W * (0.2 + rng() * 0.6), H * (0.2 + rng() * 0.6)); ctx.rotate((rng() - 0.5) * 0.6);
      const bw = 180 + rng() * 230, bh = 120 + rng() * 190;
      ctx.fillStyle = i % 3 === 0 ? pal.accent : (i % 3 === 1 ? pal.paper : pal.deep);
      ctx.fillRect(-bw / 2, -bh / 2, bw, bh); ctx.lineWidth = 7; ctx.strokeStyle = pal.deep; ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
      if (i % 2 === 1) {
        ctx.fillStyle = pal.mid;
        for (let dy = -bh / 2 + 14; dy < bh / 2 - 10; dy += 16) for (let dx = -bw / 2 + 14; dx < bw / 2 - 10; dx += 16)
          if (rng() > 0.35) { ctx.beginPath(); ctx.arc(dx, dy, 3.2, 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.restore();
    }
    // Swatch bar + raw paper border
    const cols = [pal.paper, pal.main, pal.accent, pal.deep];
    for (let k = 0; k < 4; k++) { ctx.fillStyle = cols[k]; ctx.fillRect(110 + k * 76, H * 0.78, 76, 30); }
    ctx.lineWidth = 5; ctx.strokeStyle = pal.deep; ctx.strokeRect(110, H * 0.78, 304, 30);
    ctx.fillStyle = pal.paper;
    for (let s = 0; s < 4; s++) for (let pos = 0; pos < W; pos += 14) {
      if (rng() < 0.22) continue; const t = 5 + rng() * 10;
      if (s === 0) ctx.fillRect(pos, 0, 14, t); else if (s === 1) ctx.fillRect(pos, H - t, 14, t);
      else if (s === 2) ctx.fillRect(0, pos, t, 14); else ctx.fillRect(W - t, pos, t, 14);
    }
    grain(ctx, W, H, 0.7, rng);
  };

  // 16. SONIC BOLT POSTER (Barbra Streisand style!)
  R.sonicbolt = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = pal.bright; ctx.fillRect(0, 0, W, H);
    const ox = W * 0.5, oy = H * 0.52;
    for (let b = 0; b < 6; b++) {
      ctx.save(); ctx.translate(ox, oy); ctx.rotate((b / 6) * Math.PI * 2 + 0.3);
      ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(150, -56); ctx.lineTo(135, -18); ctx.lineTo(310, -76);
      ctx.lineTo(280, -24); ctx.lineTo(480, -48); ctx.lineTo(480, 40); ctx.lineTo(260, 14); ctx.lineTo(290, 62);
      ctx.lineTo(120, 12); ctx.lineTo(140, 48); ctx.lineTo(0, 18); ctx.closePath();
      ctx.fillStyle = b % 2 === 0 ? pal.paper : pal.main; ctx.fill(); ctx.restore();
    }
    ctx.save(); ctx.translate(ox, oy);
    ctx.beginPath(); ctx.moveTo(46, -210); ctx.lineTo(-125, 18); ctx.lineTo(-10, 18); ctx.lineTo(-65, 210);
    ctx.lineTo(135, -28); ctx.lineTo(20, -28); ctx.closePath();
    ctx.fillStyle = pal.main; ctx.fill(); ctx.lineWidth = 12; ctx.strokeStyle = pal.deep; ctx.stroke(); ctx.restore();
  };

  // 17. ELECTRIC ZIGZAG (Good Vibrations style!)
  R.zigzag = (ctx, W, H, pal, rng) => {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, pal.mid); bg.addColorStop(0.55, pal.main); bg.addColorStop(1, pal.accent);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    for (let k = -1; k < 5; k++) {
      ctx.beginPath(); let x = -40, y = k * 155 + 40; ctx.moveTo(x, y);
      while (x < W + 60) { x += 52 + rng() * 48; y += (rng() > 0.5 ? 1 : -1) * (30 + rng() * 32) + 16; ctx.lineTo(x, y); }
      ctx.lineJoin = 'miter'; ctx.lineWidth = 42; ctx.strokeStyle = 'rgba(202,248,236,0.45)'; ctx.stroke();
      ctx.lineWidth = 22; ctx.strokeStyle = pal.paper; ctx.stroke();
    }
    // Electric star emblem
    star(ctx, W * 0.5, H * 0.5, 175, 76, 8);
    ctx.fillStyle = pal.paper; ctx.fill(); ctx.lineWidth = 10; ctx.strokeStyle = pal.deep; ctx.stroke();
    star(ctx, W * 0.5, H * 0.5, 92, 42, 8);
    ctx.fillStyle = pal.accent; ctx.fill(); ctx.stroke();
  };

  // 18. INDUSTRIAL PIPEWORKS (Sheet 2 R5C3 & All4 R6C5!)
  R.pipeworks = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = pal.paper; ctx.fillRect(0, 0, W, H);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const pipeCols = [pal.main, pal.mid, pal.bright, pal.accent2];
    for (let p = 0; p < 10; p++) {
      const col = pipeCols[p % pipeCols.length];
      let x = Math.floor(rng() * 8) * 90 + 45, y = p % 2 === 0 ? -30 : H + 30;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let s = 0; s < 5; s++) {
        if (s % 2 === 0) y = Math.floor(rng() * 7) * 90 + 45; else x = Math.floor(rng() * 7) * 90 + 45;
        ctx.lineTo(x, y);
      }
      ctx.lineWidth = 46; ctx.strokeStyle = pal.deep; ctx.stroke();
      ctx.lineWidth = 34; ctx.strokeStyle = col; ctx.stroke();
      ctx.lineWidth = 6;  ctx.strokeStyle = pal.paper; ctx.stroke();
    }
    // Pressure gauges & bolted valve wheels!
    for (let g = 0; g < 6; g++) {
      const gx = 90 + rng() * (W - 180), gy = 90 + rng() * (H - 180), gr = 38 + rng() * 24;
      ctx.beginPath(); ctx.arc(gx, gy, gr, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill(); ctx.lineWidth = 7; ctx.strokeStyle = pal.deep; ctx.stroke();
      const a = rng() * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + Math.cos(a) * gr * 0.72, gy + Math.sin(a) * gr * 0.72);
      ctx.lineWidth = 5; ctx.strokeStyle = pal.accent; ctx.stroke();
    }
  };

  // 19. COMIC BOOM PANEL (Pop-Art Roy Lichtenstein / Comic Explosion!)
  R.comicboom = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = pal.main; ctx.fillRect(0, 0, W, H);
    // Crisp Ben-Day pop-art polka dots across background
    ctx.fillStyle = pal.mid;
    for (let y = 12; y < H; y += 24) for (let x = (y % 48 ? 12 : 24); x < W; x += 24) {
      ctx.beginPath(); ctx.arc(x, y, 6.5, 0, Math.PI * 2); ctx.fill();
    }
    // Double jagged comic-book burst starburst!
    const cx = W * 0.5, cy = H * 0.5;
    star(ctx, cx + 14, cy + 16, 315, 168, 13); ctx.fillStyle = '#08080D'; ctx.fill();
    star(ctx, cx, cy, 315, 168, 13); ctx.fillStyle = pal.accent; ctx.fill(); ctx.lineWidth = 10; ctx.strokeStyle = '#08080D'; ctx.stroke();
    star(ctx, cx, cy, 235, 118, 13); ctx.fillStyle = pal.bright; ctx.fill(); ctx.stroke();
    star(ctx, cx, cy, 132, 68, 13);  ctx.fillStyle = pal.paper; ctx.fill(); ctx.stroke();
    // Bold thick comic border frame
    ctx.lineWidth = 22; ctx.strokeStyle = '#08080D'; ctx.strokeRect(11, 11, W - 22, H - 22);
  };

  // 20. ARCADE CRT SCREEN (Retro 80s Vector Arcade Cabinet!)
  R.arcadecrt = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = '#070812'; ctx.fillRect(0, 0, W, H);
    // Perspective neon vector mountain horizon + starship HUD!
    const hy = H * 0.52;
    ctx.strokeStyle = pal.accent2; ctx.lineWidth = 3;
    for (let i = -8; i <= 8; i++) { ctx.beginPath(); ctx.moveTo(W * 0.5, hy); ctx.lineTo(W * 0.5 + i * 115, H); ctx.stroke(); }
    for (let r = 1; r <= 7; r++) { const y = hy + Math.pow(r / 7, 1.8) * (H - hy); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    // Wireframe jagged vector peaks
    ctx.beginPath(); ctx.moveTo(0, hy);
    for (let x = 0; x <= W; x += 45) ctx.lineTo(x, hy - (x === 0 || x === W ? 0 : 25 + rng() * 145));
    ctx.strokeStyle = pal.main; ctx.lineWidth = 4; ctx.stroke();
    // Crisp retro spaceship / pixel-vector fighter!
    ctx.save(); ctx.translate(W * 0.5, H * 0.68);
    ctx.beginPath(); ctx.moveTo(0, -85); ctx.lineTo(95, 55); ctx.lineTo(30, 35); ctx.lineTo(0, 65); ctx.lineTo(-30, 35); ctx.lineTo(-95, 55); ctx.closePath();
    ctx.fillStyle = pal.deep; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = pal.bright; ctx.stroke();
    ctx.restore();
    // CRT scanlines + curved bezel corners
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; for (let y = 0; y < H; y += 6) ctx.fillRect(0, y, W, 2.5);
    ctx.strokeStyle = '#181B28'; ctx.lineWidth = 36; ctx.beginPath(); ctx.roundRect(14, 14, W - 28, H - 28, 56); ctx.stroke();
  };

  // 21. NEON DINER SIGN (Glowing Glass Neon Tubes on Brick Wall!)
  R.neondiner = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = '#0B0912'; ctx.fillRect(0, 0, W, H);
    // Subtle dark brick wall pattern
    ctx.strokeStyle = 'rgba(255,255,255,0.045)'; ctx.lineWidth = 2;
    for (let y = 0; y < H; y += 36) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      for (let x = (y % 72 ? 0 : 38); x < W; x += 76) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 36); ctx.stroke(); }
    }
    const neon = (fn, col, w = 10) => {
      ctx.save(); ctx.shadowColor = col; ctx.shadowBlur = 32; ctx.strokeStyle = col; ctx.lineWidth = w + 6; fn(); ctx.stroke();
      ctx.shadowBlur = 12; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = w * 0.45; fn(); ctx.stroke(); ctx.restore();
    };
    const cx = W * 0.5, cy = H * 0.5;
    neon(() => { ctx.beginPath(); ctx.roundRect(78, 122, W - 156, H - 244, 58); }, pal.accent, 10);
    neon(() => { ctx.beginPath(); ctx.roundRect(108, 152, W - 216, H - 304, 42); }, pal.main, 7);
    // Glowing neon eighth-note / lightning marquee inside!
    neon(() => {
      ctx.beginPath(); ctx.arc(cx - 62, cy + 56, 42, 0, Math.PI * 2);
      ctx.moveTo(cx - 20, cy + 56); ctx.lineTo(cx - 20, cy - 92); ctx.lineTo(cx + 82, cy - 116); ctx.lineTo(cx + 82, cy + 32);
    }, pal.accent2, 11);
    neon(() => { ctx.beginPath(); ctx.arc(cx + 40, cy + 32, 42, 0, Math.PI * 2); }, pal.accent2, 11);
  };

  // 22. STICKER BOMB COLLAGE (Skate / Street Culture Stickers!)
  R.stickerbomb = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = pal.deep; ctx.fillRect(0, 0, W, H);
    const cols = [pal.main, pal.accent, pal.accent2, pal.bright, pal.mid, pal.paper];
    for (let i = 0; i < 34; i++) {
      ctx.save(); ctx.translate(rng() * W, rng() * H); ctx.rotate((rng() - 0.5) * 1.4);
      const col = cols[i % cols.length];
      ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = '#09090D'; ctx.lineWidth = 4;
      const t = i % 4;
      if (t === 0) {
        ctx.beginPath(); ctx.roundRect(-84, -42, 168, 84, 16); ctx.fill(); ctx.stroke();
        ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(-74, -32, 148, 64, 10); ctx.fill();
        ctx.fillStyle = '#09090D'; ctx.fillRect(-54, -8, 108, 16);
      } else if (t === 1) {
        star(ctx, 0, 0, 68, 30, 5); ctx.fill(); ctx.stroke();
        star(ctx, 0, 0, 54, 22, 5); ctx.fillStyle = col; ctx.fill();
      } else if (t === 2) {
        ctx.beginPath(); ctx.arc(0, 0, 58, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, 48, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
        // Smiley sticker!
        ctx.fillStyle = '#09090D'; ctx.beginPath(); ctx.arc(-16, -12, 6, 0, Math.PI * 2); ctx.arc(16, -12, 6, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(0, 4, 24, 0.2, Math.PI - 0.2); ctx.lineWidth = 6; ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(14, -68); ctx.lineTo(-42, 6); ctx.lineTo(-2, 6); ctx.lineTo(-20, 68); ctx.lineTo(44, -8); ctx.lineTo(4, -8); ctx.closePath();
        ctx.lineWidth = 14; ctx.strokeStyle = '#FFFFFF'; ctx.stroke();
        ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#09090D'; ctx.stroke();
      }
      ctx.restore();
    }
  };

  // 23. 80s AIRBRUSH CHROME (Classic Heavy-Metal / Synthwave Chrome!)
  R.chrome80s = (ctx, W, H, pal, rng, grain) => {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#09041A'); bg.addColorStop(0.5, pal.dark); bg.addColorStop(1, '#06030E');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // Airbrush starfield + glowing horizon bar
    for (let i = 0; i < 80; i++) { ctx.fillStyle = '#FFFFFF'; ctx.fillRect(rng() * W, rng() * H, 2, 2); }
    // Giant chrome beveled triangle + sphere with authentic 80s sky-to-desert chrome reflection gradient!
    const chromeGrad = (y0, y1) => {
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0.00, '#102252'); g.addColorStop(0.32, '#4CC8F8'); g.addColorStop(0.49, '#FFFFFF');
      g.addColorStop(0.52, '#281020'); g.addColorStop(0.70, pal.main);   g.addColorStop(1.00, '#FFF4C8');
      return g;
    };
    ctx.beginPath(); ctx.moveTo(W * 0.5, 92); ctx.lineTo(W * 0.86, 595); ctx.lineTo(W * 0.14, 595); ctx.closePath();
    ctx.fillStyle = chromeGrad(92, 595); ctx.fill(); ctx.lineWidth = 8; ctx.strokeStyle = '#FFFFFF'; ctx.stroke();
    ctx.beginPath(); ctx.arc(W * 0.5, H * 0.54, 138, 0, Math.PI * 2);
    ctx.fillStyle = chromeGrad(H * 0.54 - 138, H * 0.54 + 138); ctx.fill(); ctx.lineWidth = 5; ctx.stroke();
    // Classic 4-point airbrush chrome lens flares!
    for (const [fx, fy, fr] of [[W * 0.5, 96, 54], [W * 0.41, H * 0.45, 42], [W * 0.82, 585, 36]]) {
      star(ctx, fx, fy, fr, fr * 0.12, 4); ctx.fillStyle = '#FFFFFF'; ctx.fill();
    }
    grain(ctx, W, H, 0.35, rng);
  };

  // 24. PIXEL ART SUNSET (Crisp 16-Bit Retro Game Landscape!)
  R.pixelart = (ctx, W, H, pal, rng) => {
    const px = 15, cols = Math.ceil(W / px), rows = Math.ceil(H / px);
    const put = (gx, gy, c) => { ctx.fillStyle = c; ctx.fillRect(gx * px, gy * px, px, px); };
    const sky = [pal.skyTop, pal.dark, pal.mid, pal.main, pal.bright, pal.paper];
    for (let y = 0; y < rows; y++) {
      const band = Math.min(sky.length - 1, Math.floor((y / (rows * 0.62)) * sky.length));
      for (let x = 0; x < cols; x++) {
        // Bayer dithering between sky bands!
        const dither = ((x + y) % 2 === 0 && (y % 4 === 0)) ? Math.max(0, band - 1) : band;
        put(x, y, y < rows * 0.65 ? sky[dither] : (y % 2 === 0 ? pal.dark : pal.deep));
      }
    }
    // Pixel sun + water reflection!
    const sx = Math.floor(cols * 0.5), sy = Math.floor(rows * 0.36), sr = 7;
    for (let y = sy - sr; y <= sy + sr; y++) for (let x = sx - sr; x <= sx + sr; x++)
      if ((x - sx) * (x - sx) + (y - sy) * (y - sy) <= sr * sr) put(x, y, pal.paper);
    // Pixel city silhouette along horizon
    const hy = Math.floor(rows * 0.64);
    for (let x = 0; x < cols; x += 3) {
      const bh = 3 + Math.floor(rng() * 11);
      for (let yy = hy - bh; yy < hy; yy++) for (let dx = 0; dx < 3; dx++) put(x + dx, yy, '#080910');
      for (let yy = hy - bh + 1; yy < hy - 1; yy += 2) if (rng() > 0.35) put(x + 1, yy, pal.bright);
    }
    // Pixel water glints
    for (let y = hy + 1; y < rows; y += 2) {
      const w = Math.max(2, sr - Math.floor((y - hy) * 0.35));
      for (let x = sx - w; x <= sx + w; x++) if ((x + y) % 2 === 0) put(x, y, pal.bright);
    }
  };

  // ==================== PAGE 6: PSYCHEDELIC & OPTICAL ====================

  // 25. LIQUID CONTOUR RIPPLE (Sheet 3 R1C5)
  R.psychedelic = (ctx, W, H, pal, rng, grain) => {
    const cols = [pal.deep, pal.dark, pal.mid, pal.main, pal.bright, pal.accent, pal.accent2];
    ctx.fillStyle = cols[0]; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.5, f1 = 3 + Math.floor(rng() * 4), f2 = 5 + Math.floor(rng() * 3), ph = rng() * 6;
    for (let ring = 14; ring >= 1; ring--) {
      ctx.beginPath();
      for (let i = 0; i <= 120; i++) {
        const a = (i / 120) * Math.PI * 2;
        const r = Math.max(10, ring * 38 + Math.sin(a * f1 + ph + ring * 0.35) * (18 + ring * 2.2) + Math.cos(a * f2 - ring * 0.45) * (10 + ring));
        const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fillStyle = cols[ring % cols.length]; ctx.fill(); ctx.lineWidth = 4.5; ctx.strokeStyle = pal.deep; ctx.stroke();
    }
    grain(ctx, W, H, 0.35, rng);
  };

  // 26. 70s GROOVY MELT WAVES (All7 R4C4!)
  R.groovymelt = (ctx, W, H, pal, rng) => {
    const cols = [pal.accent, pal.mid, pal.main, pal.bright, pal.accent2, pal.dark];
    ctx.fillStyle = cols[0]; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.58;
    // Flowing stacked 70s retro rainbow arches melting into vertical streams!
    for (let k = 16; k >= 1; k--) {
      const r = k * 42;
      ctx.beginPath();
      ctx.moveTo(cx - r, H + 40);
      ctx.bezierCurveTo(cx - r * 1.05, cy + r * 0.1, cx - r * 0.65, cy - r, cx, cy - r);
      ctx.bezierCurveTo(cx + r * 0.65, cy - r, cx + r * 1.05, cy + r * 0.1, cx + r, H + 40);
      ctx.closePath();
      ctx.fillStyle = cols[k % cols.length]; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = pal.deep + '55'; ctx.stroke();
    }
    // Melting vertical drips along the bottom
    for (let i = -5; i <= 5; i++) {
      ctx.beginPath(); ctx.moveTo(cx + i * 54, cy + 40);
      ctx.bezierCurveTo(cx + i * 68, H * 0.78, cx + i * 44, H * 0.88, cx + i * 72, H + 10);
      ctx.lineWidth = 22; ctx.strokeStyle = cols[Math.abs(i) % cols.length]; ctx.stroke();
    }
  };

  // 27. LAVA LAMP GLOW (All4 R7C3!)
  R.lavalamp = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = '#07060A'; ctx.fillRect(0, 0, W, H);
    // Concentric wavy psychedelic side lines (exact All4 R7C3!)
    for (let i = 1; i <= 10; i++) {
      ctx.strokeStyle = i % 2 === 0 ? pal.main : pal.accent; ctx.lineWidth = 7;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        for (let y = 0; y <= H; y += 20) {
          const x = W * 0.5 + side * (120 + i * 28 + Math.sin(y * 0.025 + i) * 18);
          if (y === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
    // Classic tapered lava lamp glass body!
    const lampPath = () => {
      ctx.beginPath();
      ctx.moveTo(W * 0.36, 40); ctx.lineTo(W * 0.64, 40); ctx.lineTo(W * 0.72, H * 0.76);
      ctx.lineTo(W * 0.59, H - 30); ctx.lineTo(W * 0.41, H - 30); ctx.lineTo(W * 0.28, H * 0.76); ctx.closePath();
    };
    ctx.save(); lampPath();
    const lg = ctx.createLinearGradient(0, 40, 0, H);
    lg.addColorStop(0, pal.accent); lg.addColorStop(0.55, pal.main); lg.addColorStop(1, pal.bright);
    ctx.fillStyle = lg; ctx.fill(); ctx.clip();
    // Glowing floating lava wax blobs!
    for (let b = 0; b < 9; b++) {
      ctx.beginPath(); ctx.ellipse(W * 0.5 + (rng() - 0.5) * 140, 120 + b * 66, 36 + rng() * 52, 28 + rng() * 44, rng() * 2, 0, Math.PI * 2);
      ctx.fillStyle = b % 2 === 0 ? pal.mid : pal.bright; ctx.fill();
    }
    ctx.restore();
    lampPath(); ctx.lineWidth = 10; ctx.strokeStyle = '#07060A'; ctx.stroke();
    // Chrome base cap
    ctx.fillStyle = pal.paper; ctx.beginPath(); ctx.moveTo(W * 0.28, H * 0.76); ctx.lineTo(W * 0.72, H * 0.76);
    ctx.lineTo(W * 0.60, H); ctx.lineTo(W * 0.40, H); ctx.closePath(); ctx.fill(); ctx.stroke();
  };

  // 28. OP-ART BULLSEYE TARGET (All6 R5C5!)
  R.optarget = (ctx, W, H, pal, rng) => {
    const cx = W * 0.5, cy = H * 0.5;
    ctx.fillStyle = pal.paper; ctx.fillRect(0, 0, W, H);
    const rings = 9, segs = 12;
    for (let r = rings; r >= 1; r--) {
      const rad = r * 58;
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI * 2, a1 = ((s + 1) / segs) * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, rad, a0, a1); ctx.closePath();
        const isTop = (s === 8 || s === 9 || s === 10);
        ctx.fillStyle = isTop ? (r % 2 === 0 ? pal.accent : pal.paper) : ((r + s) % 2 === 0 ? pal.main : (r % 2 === 0 ? pal.bright : pal.dark));
        ctx.fill();
      }
    }
    // Bold laser pointer needle to bullseye!
    ctx.beginPath(); ctx.arc(cx, cy, 24, 0, Math.PI * 2); ctx.fillStyle = pal.accent; ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(W * 0.88, H * 0.12);
    ctx.lineWidth = 16; ctx.strokeStyle = pal.accent; ctx.lineCap = 'round'; ctx.stroke();
  };

  // 29. SACRED FOREST WEB (All6 R7C6!)
  R.sacredweb = (ctx, W, H, pal, rng, grain) => {
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.44, 30, W * 0.5, H * 0.5, W * 0.72);
    bg.addColorStop(0, pal.bright); bg.addColorStop(0.5, pal.mid); bg.addColorStop(1, pal.deep);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.42;
    // Glowing sacred geometry spirograph web!
    ctx.save(); ctx.strokeStyle = pal.paper + 'CC'; ctx.shadowColor = pal.bright; ctx.shadowBlur = 18;
    for (let ring = 1; ring <= 4; ring++) {
      const rad = ring * 68, pts = 12;
      ctx.lineWidth = ring === 4 ? 4 : 2.2;
      ctx.beginPath();
      for (let i = 0; i <= pts; i++) {
        const a = (i / pts) * Math.PI * 2 + ring * 0.14;
        if (i === 0) ctx.moveTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
        else ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
      }
      ctx.stroke();
      for (let i = 0; i < pts; i++) {
        const a1 = (i / pts) * Math.PI * 2, a2 = ((i + 5) / pts) * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a1) * rad, cy + Math.sin(a1) * rad);
        ctx.lineTo(cx + Math.cos(a2) * rad, cy + Math.sin(a2) * rad); ctx.stroke();
      }
    }
    ctx.restore();
    // Misty dark pine forest silhouette along bottom!
    ctx.fillStyle = pal.deep;
    for (let x = -10; x < W + 20; x += 28) {
      const ph = 90 + rng() * 145;
      ctx.beginPath(); ctx.moveTo(x, H - ph); ctx.lineTo(x - 32, H); ctx.lineTo(x + 32, H); ctx.closePath(); ctx.fill();
    }
    grain(ctx, W, H, 0.5, rng);
  };

  // 30. HYPNO CHECKER WARP (Optical-Illusion Warped Grid!)
  R.hypnowarp = (ctx, W, H, pal, rng) => {
    const cx = W * 0.5, cy = H * 0.5;
    ctx.fillStyle = pal.deep; ctx.fillRect(0, 0, W, H);
    const rings = 16, segs = 20, twist = 0.22 + rng() * 0.25;
    for (let r = rings; r >= 1; r--) {
      const rOut = Math.pow(r / rings, 1.35) * W * 0.76;
      const rIn = Math.pow((r - 1) / rings, 1.35) * W * 0.76;
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI * 2 + r * twist;
        const a1 = ((s + 1) / segs) * Math.PI * 2 + r * twist;
        ctx.beginPath(); ctx.arc(cx, cy, rOut, a0, a1); ctx.arc(cx, cy, rIn, a1, a0, true); ctx.closePath();
        ctx.fillStyle = (r + s) % 2 === 0 ? pal.paper : (r % 3 === 0 ? pal.main : pal.deep);
        ctx.fill();
      }
    }
    ctx.beginPath(); ctx.arc(cx, cy, 44, 0, Math.PI * 2); ctx.fillStyle = pal.accent; ctx.fill();
  };

  // 31. KALEIDOSCOPE BLOOM (All3 R1C3!)
  R.kaleidoscope = (ctx, W, H, pal, rng) => {
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.5, 40, W * 0.5, H * 0.5, W * 0.65);
    bg.addColorStop(0, pal.bright); bg.addColorStop(0.6, pal.main); bg.addColorStop(1, pal.deep);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.5, folds = 12;
    const cols = [pal.paper, pal.accent, pal.accent2, pal.main, pal.bright, pal.dark];
    for (let f = 0; f < folds; f++) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate((f / folds) * Math.PI * 2);
      for (let k = 0; k < 6; k++) {
        const d = 46 + k * 44;
        ctx.beginPath(); ctx.moveTo(d, 0); ctx.lineTo(d + 36, 22 + k * 4); ctx.lineTo(d + 64, 0); ctx.lineTo(d + 36, -22 - k * 4); ctx.closePath();
        ctx.fillStyle = cols[(k + f) % cols.length]; ctx.fill();
        ctx.lineWidth = 3; ctx.strokeStyle = pal.deep; ctx.stroke();
      }
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(cx, cy, 38, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
  };

  // 32. PRISM RAY REFRACTION (Pink Floyd / DropMix Crystal Light!)
  R.prismray = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = '#070810'; ctx.fillRect(0, 0, W, H);
    // Incoming white beam from left
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 14;
    ctx.beginPath(); ctx.moveTo(0, H * 0.56); ctx.lineTo(W * 0.42, H * 0.45); ctx.stroke();
    // Refracted 5-color DropMix rainbow fan exiting right!
    const spectrum = ['#FFF100', '#EB0C6D', '#8C44FF', '#00BFF3', '#50B048'];
    for (let i = 0; i < spectrum.length; i++) {
      ctx.beginPath();
      ctx.moveTo(W * 0.56, H * 0.44 + i * 6);
      ctx.lineTo(W, H * 0.24 + i * 68);
      ctx.lineTo(W, H * 0.24 + (i + 1) * 68);
      ctx.lineTo(W * 0.56, H * 0.44 + (i + 1) * 6); ctx.closePath();
      ctx.fillStyle = spectrum[i]; ctx.fill();
    }
    // Translucent faceted crystal triangle!
    ctx.beginPath(); ctx.moveTo(W * 0.5, 168); ctx.lineTo(W * 0.76, 562); ctx.lineTo(W * 0.24, 562); ctx.closePath();
    const pg = ctx.createLinearGradient(W * 0.24, 168, W * 0.76, 562);
    pg.addColorStop(0, 'rgba(255,255,255,0.22)'); pg.addColorStop(0.5, pal.main + '33'); pg.addColorStop(1, 'rgba(255,255,255,0.08)');
    ctx.fillStyle = pg; ctx.fill(); ctx.lineWidth = 8; ctx.strokeStyle = '#FFFFFF'; ctx.stroke();
    grain(ctx, W, H, 0.35, rng);
  };

  // 33. DUALITY SLICED SUN (All4 R2C5!)
  R.slicedsun = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.paper; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.5;
    for (let r = 340; r >= 270; r -= 24) {
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = r === 340 ? pal.bright : (r === 316 ? pal.accent2 : pal.main); ctx.fill();
    }
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, 246, 0, Math.PI * 2); ctx.clip();
    const g = ctx.createLinearGradient(0, cy - 246, 0, cy + 246);
    g.addColorStop(0, pal.deep); g.addColorStop(0.5, pal.mid); g.addColorStop(0.82, pal.accent); g.addColorStop(1, pal.bright);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // Vertical architectural light slits slicing the twilight!
    for (let i = 0; i < 6; i++) {
      const sx = cx - 180 + i * 72 + (rng() - 0.5) * 16;
      const sg = ctx.createLinearGradient(sx, cy - 240, sx, cy + 240);
      sg.addColorStop(0, pal.bright); sg.addColorStop(0.5, pal.accent); sg.addColorStop(1, pal.deep);
      ctx.fillStyle = sg; ctx.fillRect(sx, cy - 250, 7 + rng() * 10, 500);
    }
    ctx.restore();
    grain(ctx, W, H, 0.45, rng);
  };

  // 34. LIQUID CHROME BLOBS (Y2K / Futuristic Mercury!)
  R.liquidchrome = (ctx, W, H, pal, rng) => {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, pal.deep); bg.addColorStop(0.5, pal.dark); bg.addColorStop(1, pal.mid);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 11; i++) {
      const bx = 110 + rng() * (W - 220), by = 110 + rng() * (H - 220), br = 55 + rng() * 105;
      const g = ctx.createRadialGradient(bx - br * 0.35, by - br * 0.35, br * 0.08, bx, by, br);
      g.addColorStop(0.00, '#FFFFFF'); g.addColorStop(0.28, pal.bright);
      g.addColorStop(0.58, pal.mid);   g.addColorStop(0.82, '#0A0B14'); g.addColorStop(1.00, pal.accent2);
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
    }
  };

  // 35. TOPOGRAPHIC ELEVATION (Crisp Cartographic Contour Map!)
  R.topomap = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.deep; ctx.fillRect(0, 0, W, H);
    const p1x = W * (0.28 + rng() * 0.2), p1y = H * (0.32 + rng() * 0.2);
    const p2x = W * (0.62 + rng() * 0.2), p2y = H * (0.58 + rng() * 0.2);
    for (let lvl = 1; lvl <= 18; lvl++) {
      ctx.beginPath();
      const rad = lvl * 30;
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        const w = Math.sin(a * 3 + lvl * 0.25) * 26 + Math.cos(a * 5 - lvl * 0.15) * 14;
        const px = p1x + Math.cos(a) * (rad + w), py = p1y + Math.sin(a) * (rad * 0.78 + w);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.lineWidth = lvl % 4 === 0 ? 5 : 2.2;
      ctx.strokeStyle = lvl % 4 === 0 ? pal.bright : (lvl % 2 === 0 ? pal.main : pal.accent2 + '88');
      ctx.stroke();
    }
    for (let lvl = 1; lvl <= 10; lvl++) {
      ctx.beginPath(); ctx.ellipse(p2x, p2y, lvl * 24, lvl * 18, 0.5, 0, Math.PI * 2);
      ctx.lineWidth = lvl % 3 === 0 ? 4 : 2; ctx.strokeStyle = pal.accent + 'BB'; ctx.stroke();
    }
    grain(ctx, W, H, 0.45, rng);
  };

  // 36. CHROMATIC RINGS (Minimalist Audiophile Kinetic Ripples!)
  R.chromarings = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = '#08090E'; ctx.fillRect(0, 0, W, H);
    const cols = [pal.main, pal.accent, pal.accent2, pal.bright, pal.paper];
    for (let c = 0; c < 3; c++) {
      const ox = W * (0.34 + c * 0.16), oy = H * (0.38 + (c % 2) * 0.22);
      for (let r = 30; r < 340; r += 26) {
        ctx.beginPath(); ctx.arc(ox, oy, r, 0, Math.PI * 2);
        ctx.lineWidth = 4; ctx.strokeStyle = cols[(c + Math.floor(r / 26)) % cols.length] + 'AA'; ctx.stroke();
      }
    }
  };

  // ==================== PAGE 7: ABSTRACT & MODERNIST ====================

  // 37. SWISS INK COLLAGE (Sheet 1 R3C4 & Sheet 3 R1C1)
  R.dada = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.paper; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 6; i++) {
      ctx.save(); ctx.globalAlpha = 0.85;
      ctx.fillStyle = [pal.main, pal.mid, pal.accent, pal.bright, pal.accent2, pal.dark][i % 6];
      const bx = rng() * W, by = rng() * H;
      if (i % 2 === 0) { ctx.beginPath(); ctx.arc(bx, by, 85 + rng() * 115, 0, Math.PI * 2); ctx.fill(); }
      else { ctx.translate(bx, by); ctx.rotate((rng() - 0.5) * 1.1); ctx.fillRect(-140, -60, 280, 120); }
      ctx.restore();
    }
    for (let g = 0; g < 3; g++) {
      const gx = 40 + rng() * (W - 220), gy = 40 + rng() * (H - 220);
      ctx.fillStyle = g === 0 ? pal.deep : (g === 1 ? pal.mid : pal.accent);
      for (let k = 0; k < 14; k++) ctx.fillRect(gx + k * 11, gy, 5, 110 + (k % 3) * 24);
    }
    const ex = W * 0.34, ey = H * 0.32;
    ctx.strokeStyle = '#09090D'; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(W * 0.14, H * 0.55); ctx.bezierCurveTo(W * 0.32, H * 0.18, W * 0.62, H * 0.85, W * 0.86, H * 0.34); ctx.stroke();
    ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.moveTo(ex - 96, ey); ctx.quadraticCurveTo(ex, ey - 68, ex + 96, ey);
    ctx.quadraticCurveTo(ex, ey + 68, ex - 96, ey); ctx.closePath(); ctx.fill(); ctx.lineWidth = 7; ctx.stroke();
    ctx.beginPath(); ctx.arc(ex, ey, 34, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(ex, ey, 14, 0, Math.PI * 2); ctx.fillStyle = '#09090D'; ctx.fill();
    ctx.fillStyle = '#09090D'; for (let x = W * 0.48; x < W * 0.88; x += 10) ctx.fillRect(x, H * 0.86, rng() > 0.5 ? 6 : 2.5, 42);
    grain(ctx, W, H, 0.5, rng);
  };

  // 38. BAUHAUS FX GRID (MVP FX!)
  R.bauhaus = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = '#07070A'; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(W * 0.52, H * 0.34); ctx.rotate(-0.34 + (rng() - 0.5) * 0.25);
    ctx.fillStyle = '#F5F6FA'; ctx.fillRect(-220, -130, 440, 260);
    ctx.strokeStyle = '#C4C8D4'; ctx.lineWidth = 3;
    for (let x = -220; x <= 220; x += 44) { ctx.beginPath(); ctx.moveTo(x, -130); ctx.lineTo(x, 130); ctx.stroke(); }
    for (let y = -130; y <= 130; y += 44) { ctx.beginPath(); ctx.moveTo(-220, y); ctx.lineTo(220, y); ctx.stroke(); }
    ctx.restore();
    ctx.beginPath(); ctx.arc(W * 0.12, H * 0.92, W * 0.56, -Math.PI * 0.55, Math.PI * 0.15); ctx.lineTo(0, H); ctx.closePath();
    ctx.fillStyle = '#C9CDD6'; ctx.fill();
    ctx.beginPath(); ctx.arc(W * 0.82, H * 0.72, 118, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill();
    ctx.beginPath(); ctx.moveTo(W * 0.26, H * 0.58); ctx.lineTo(W * 0.62, H * 0.26); ctx.lineTo(W * 0.68, H * 0.66); ctx.closePath();
    ctx.fillStyle = pal.accent; ctx.fill();
  };

  // 39. GEOMETRIC X-QUILT (All1 R7C3!)
  R.xquilt = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.dark; ctx.fillRect(0, 0, W, H);
    const cols = [pal.mid, pal.main, pal.bright, pal.accent];
    for (let k = 0; k < 4; k++) {
      const w = 220 - k * 46;
      ctx.strokeStyle = cols[k]; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, H); ctx.moveTo(W, 0); ctx.lineTo(0, H); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(W * 0.5, H * 0.5, 118, 0, Math.PI * 2); ctx.fillStyle = pal.deep; ctx.fill();
    ctx.beginPath(); ctx.arc(W * 0.5, H * 0.5, 86, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill();
    ctx.beginPath(); ctx.arc(W * 0.5, H * 0.5, 44, 0, Math.PI * 2); ctx.fillStyle = pal.bright; ctx.fill();
    grain(ctx, W, H, 0.5, rng);
  };

  // 40. KANDINSKY ORBITALS (All6 R7C4!)
  R.kandinsky = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = pal.mid; ctx.fillRect(0, 0, W, H);
    // Floating geometric planets, arcs, triangles & balance beams!
    ctx.strokeStyle = pal.paper; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(W * 0.5, H * 0.5, 250, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(90, H - 120); ctx.lineTo(W - 90, 120); ctx.stroke();
    const cols = [pal.bright, pal.accent, pal.paper, pal.deep, pal.accent2];
    for (let i = 0; i < 16; i++) {
      const x = 80 + rng() * (W - 160), y = 80 + rng() * (H - 160), r = 16 + rng() * 68;
      ctx.fillStyle = cols[i % cols.length];
      if (i % 3 === 0) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
      else if (i % 3 === 1) { ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath(); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI); ctx.fill(); }
    }
  };

  // 41. NEON BOTANICAL (Blown Away style!)
  R.botanical = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = '#06050A'; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 16; i++) {
      ctx.save(); ctx.translate(rng() * W, rng() * H); ctx.rotate(rng() * 6);
      ctx.beginPath(); ctx.ellipse(0, 0, 110 + rng() * 60, 38 + rng() * 24, 0, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? '#183D46' : '#3C1D2D'; ctx.fill(); ctx.restore();
    }
    const bCols = [[pal.paper, pal.mid], [pal.main, pal.deep], [pal.accent, pal.deep], [pal.bright, pal.dark]];
    for (let i = 0; i < 11; i++) {
      const [pc, cc] = bCols[i % 4], bx = rng() * W, by = rng() * H, br = 65 + rng() * 68, pet = 10 + Math.floor(rng() * 6);
      ctx.save(); ctx.translate(bx, by); ctx.rotate(rng() * 6);
      for (let k = 0; k < pet; k++) {
        ctx.save(); ctx.rotate((k / pet) * Math.PI * 2);
        ctx.beginPath(); ctx.ellipse(br * 0.62, 0, br * 0.52, br * 0.19, 0, 0, Math.PI * 2);
        ctx.fillStyle = pc; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#08060E'; ctx.stroke(); ctx.restore();
      }
      ctx.beginPath(); ctx.arc(0, 0, br * 0.34, 0, Math.PI * 2); ctx.fillStyle = cc; ctx.fill(); ctx.stroke(); ctx.restore();
    }
  };

  // 42. MIDNIGHT SCREENPRINT (Save A Horse style!)
  R.midnight = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = '#05080D'; ctx.fillRect(0, 0, W, H);
    const hy = H * 0.76;
    ctx.fillStyle = '#142029'; ctx.fillRect(0, hy, W, H - hy);
    ctx.fillStyle = pal.paper; ctx.fillRect(0, hy - 8, W, 10);
    for (let i = 0; i < 110; i++) { ctx.fillStyle = i % 4 === 0 ? pal.paper : pal.main; ctx.beginPath(); ctx.arc(rng() * W, rng() * (hy - 18), 1 + rng() * 3.2, 0, Math.PI * 2); ctx.fill(); }
    star(ctx, W * 0.84, hy - 14, 34, 4, 4); ctx.fillStyle = pal.paper; ctx.fill();
    // Crisp duotone crescent silhouette arch + guitar/totem
    ctx.beginPath(); ctx.arc(W * 0.5, hy - 180, 155, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill();
    ctx.beginPath(); ctx.arc(W * 0.5, hy - 180, 120, 0, Math.PI * 2); ctx.fillStyle = '#05080D'; ctx.fill();
    star(ctx, W * 0.5, hy - 180, 95, 34, 6); ctx.fillStyle = pal.bright; ctx.fill();
  };

  // 43. DIAGONAL LIGHT STRINGS (All2 R7C4!)
  R.lightstrings = (ctx, W, H, pal, rng, grain) => {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, pal.deep); bg.addColorStop(1, pal.dark);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // Subtle dark flowing silk waves in back
    for (let k = 0; k < 5; k++) {
      ctx.beginPath(); ctx.moveTo(0, H * (0.2 + k * 0.16));
      ctx.bezierCurveTo(W * 0.35, H * (0.05 + k * 0.16), W * 0.65, H * (0.35 + k * 0.16), W, H * (0.15 + k * 0.16));
      ctx.lineWidth = 42; ctx.strokeStyle = pal.mid + '33'; ctx.stroke();
    }
    // Razor-sharp glowing neon strings slicing diagonally across!
    const cols = [pal.accent, pal.bright, pal.main, pal.accent2, pal.paper];
    for (let i = 0; i < cols.length; i++) {
      ctx.save(); ctx.shadowColor = cols[i]; ctx.shadowBlur = 18;
      ctx.beginPath(); ctx.moveTo(W * (0.12 + i * 0.045), H + 20);
      ctx.bezierCurveTo(W * (0.38 + i * 0.02), H * 0.55, W * (0.58 - i * 0.015), H * 0.42, W * (0.76 + i * 0.03), -20);
      ctx.lineWidth = 10 - i * 1.2; ctx.strokeStyle = cols[i]; ctx.stroke(); ctx.restore();
    }
    grain(ctx, W, H, 0.35, rng);
  };

  // 44. BRUTALIST CONCRETE MONOLITH (Sheet 2 R2C2!)
  R.brutalist = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.mid; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = pal.dark; ctx.fillRect(0, H * 0.72, W, H * 0.28);
    // Stark geometric modernist concrete slabs & cantilevered arch + hovering orb!
    ctx.fillStyle = pal.deep; ctx.fillRect(92, 230, 96, 360); ctx.fillRect(204, 290, 68, 300);
    ctx.fillStyle = pal.paper; ctx.fillRect(420, 145, 72, 420);
    ctx.beginPath(); ctx.moveTo(420, 210); ctx.lineTo(W, 130); ctx.lineTo(W, 184); ctx.lineTo(420, 264); ctx.closePath(); ctx.fill();
    ctx.fillStyle = pal.bright; ctx.fillRect(492, 145, 22, 420);
    ctx.beginPath(); ctx.arc(456, 114, 34, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
    grain(ctx, W, H, 0.75, rng);
  };

  // 45. PAPER ORIGAMI FLIGHT (Crisp Folded Paper Cranes!)
  R.origami = (ctx, W, H, pal, rng, grain) => {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, pal.skyTop); bg.addColorStop(1, pal.mid);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const drawCrane = (cx, cy, s, rot) => {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.scale(s, s);
      const tri = (pts, col) => { ctx.beginPath(); ctx.moveTo(...pts[0]); ctx.lineTo(...pts[1]); ctx.lineTo(...pts[2]); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); };
      tri([[-110, 10], [0, -95], [30, 15]], pal.paper);
      tri([[0, -95], [120, -25], [30, 15]], pal.bright);
      tri([[-110, 10], [30, 15], [-30, 65]], pal.main);
      tri([[30, 15], [120, -25], [75, 52]], pal.accent);
      tri([[-110, 10], [-145, -24], [-90, -10]], pal.paper);
      ctx.restore();
    };
    drawCrane(W * 0.5, H * 0.48, 1.85, -0.18);
    drawCrane(W * 0.22, H * 0.24, 0.75, -0.35);
    drawCrane(W * 0.78, H * 0.74, 0.85, 0.12);
    grain(ctx, W, H, 0.45, rng);
  };

  // 46. MINIMALIST SUN ARCH (Mid-Century Modern Boho Poster!)
  R.sunarch = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.paper; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5;
    ctx.beginPath(); ctx.arc(cx, H * 0.46, 225, Math.PI, 0); ctx.lineTo(cx + 225, H - 56); ctx.lineTo(cx - 225, H - 56); ctx.closePath();
    ctx.fillStyle = pal.dark; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, H * 0.42, 118, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill();
    for (let k = 0; k < 5; k++) {
      ctx.fillStyle = k % 2 === 0 ? pal.accent : pal.paper;
      ctx.fillRect(cx - 195, H * 0.62 + k * 42, 390, 22);
    }
    grain(ctx, W, H, 0.65, rng);
  };

  // 47. RISO DUOTONE WAVES (Warm Risograph Sound Terrain!)
  R.risowaves = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.paper; ctx.fillRect(0, 0, W, H);
    for (let layer = 0; layer < 8; layer++) {
      const y0 = 110 + layer * 78;
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 24) {
        ctx.lineTo(x, y0 + Math.sin(x * 0.012 + layer * 1.1) * 42 + Math.cos(x * 0.028 - layer) * 18);
      }
      ctx.lineTo(W, H); ctx.closePath();
      ctx.fillStyle = layer % 3 === 0 ? pal.main + 'CC' : (layer % 3 === 1 ? pal.accent + 'BB' : pal.dark + 'CC');
      ctx.fill();
    }
    grain(ctx, W, H, 0.9, rng);
  };

  // 48. SURREAL CLOUD DOOR (Magritte-Style Surreal Portal in Clouds!)
  R.clouddoor = (ctx, W, H, pal, rng, grain) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, pal.skyTop); sky.addColorStop(0.55, pal.mid); sky.addColorStop(1, pal.bright);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    // Fluffy painted cumulus clouds at bottom
    for (let i = 0; i < 16; i++) {
      ctx.beginPath(); ctx.arc(i * 58 - 20, H - 40 - rng() * 140, 68 + rng() * 58, 0, Math.PI * 2);
      ctx.fillStyle = pal.paper; ctx.fill();
    }
    // Floating freestanding glowing doorway opening into starry midnight space!
    const dx = W * 0.5 - 115, dy = 135, dw = 230, dh = 410;
    ctx.save(); ctx.shadowColor = pal.paper; ctx.shadowBlur = 40;
    ctx.fillStyle = pal.paper; ctx.fillRect(dx - 16, dy - 16, dw + 32, dh + 16); ctx.restore();
    ctx.fillStyle = '#070614'; ctx.fillRect(dx, dy, dw, dh);
    for (let s = 0; s < 55; s++) { ctx.fillStyle = s % 3 === 0 ? pal.bright : '#FFFFFF'; ctx.fillRect(dx + rng() * dw, dy + rng() * dh, 2.5, 2.5); }
    // Light beam spilling out of the doorway!
    ctx.beginPath(); ctx.moveTo(dx, dy + dh); ctx.lineTo(dx + dw, dy + dh); ctx.lineTo(W * 0.85, H); ctx.lineTo(W * 0.15, H); ctx.closePath();
    ctx.fillStyle = pal.bright + '55'; ctx.fill();
    grain(ctx, W, H, 0.5, rng);
  };
})();
