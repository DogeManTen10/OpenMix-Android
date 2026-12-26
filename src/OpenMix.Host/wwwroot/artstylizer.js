// OpenMix — Authentic DropMix Card Art Generator
// Procedural vector/screenprint graphic-design art engine studied directly from official Harmonix/Hasbro DropMix cards:
//   • COSMIC RIBBON      (24K Magic style)
//   • NEON PULSE DISC    (Sci-Fi Loop style)
//   • PUNK ZINE COLLAGE  (Centuries style)
//   • SONIC BOLT POSTER  (Barbra Streisand style)
//   • MIDNIGHT PRINT     (Save A Horse style)
//   • ELECTRIC ZIGZAG    (Good Vibrations style)
//   • BAUHAUS FX         (MVP FX style)
//   • NEON BOTANICAL     (Blown Away style)
// 100% crisp vector & screenprint illustration — zero AI artifacts, zero photo-filter mud, 720x720 HD!
(() => {
  const SIZE = 720;

  const PALETTES = {
    Lead: {
      frame: '#FFF100',
      bgDark: '#3A1116',
      bgBright: '#F6BE18',
      mid: '#D91A34',
      main: '#FFDF28',
      accent: '#23C9C9',
      light: '#FAF3DC',
      ink: '#2A0810',
      bands: ['#E8342C', '#F8981D', '#FFF02A', '#56C446', '#16A8E6'],
      mono: ['#2B1B05', '#7B540A', '#D6A118', '#F4D45C', '#FCF2C2'],
    },
    Loop: {
      frame: '#EB0C6D',
      bgDark: '#260314',
      bgBright: '#DC1852',
      mid: '#8F0C42',
      main: '#FF1B6B',
      accent: '#FFC41E',
      light: '#F6ECEB',
      ink: '#220312',
      bands: ['#FF1B6B', '#FF6E3A', '#FFD228', '#B828E8', '#15B8EE'],
      mono: ['#240314', '#7C0838', '#D8145B', '#F86B9C', '#FCE1EC'],
    },
    Beat: {
      frame: '#00BFF3',
      bgDark: '#071726',
      bgBright: '#1B8ED8',
      mid: '#1554A6',
      main: '#12C2F5',
      accent: '#F45B96',
      light: '#E0FBF2',
      ink: '#2C1948',
      bands: ['#0A4EA6', '#159BE8', '#3EE0F5', '#B9F9E6', '#F45B96'],
      mono: ['#07192C', '#0E4E86', '#1998DF', '#6ADBF8', '#E2FAFF'],
    },
    Bass: {
      frame: '#50B048',
      bgDark: '#081F17',
      bgBright: '#3EA844',
      mid: '#1A7648',
      main: '#66D448',
      accent: '#FFE62B',
      light: '#EDF9DC',
      ink: '#0F2A1E',
      bands: ['#125C3C', '#2EA64A', '#7EE048', '#E8F238', '#1AC9C9'],
      mono: ['#092216', '#1B663A', '#44B54A', '#9CE66E', '#EEFAD8'],
    },
    Wild: {
      frame: '#FFFFFF',
      bgDark: '#5A0226',
      bgBright: '#16112B',
      mid: '#E62B45',
      main: '#FFCE1F',
      accent: '#18B6E8',
      light: '#FAF5E8',
      ink: '#1C0826',
      bands: ['#EC3B2F', '#F99D24', '#F8E72A', '#6EC444', '#18A4E0'],
      mono: ['#1E0B2B', '#D91862', '#F8C822', '#17B4E6', '#F8F4EC'],
    },
    Fx: {
      frame: '#FFFFFF',
      bgDark: '#0A0A0E',
      bgBright: '#14141C',
      mid: '#525666',
      main: '#E6EAF2',
      accent: '#00E5FF',
      light: '#FFFFFF',
      ink: '#050508',
      bands: ['#111116', '#464A58', '#9DA3B4', '#ECEFF6', '#00E5FF'],
      mono: ['#08080B', '#3E414C', '#9399A8', '#D6DAE4', '#FFFFFF'],
    },
  };

  const STYLES = [
    { id: 'cosmic',     name: 'COSMIC RIBBON',     ref: '24K Magic style',       desc: 'Looping layered ribbon, striped planets & gold space flecks' },
    { id: 'pulsedisc',  name: 'NEON PULSE DISC',   ref: 'Sci-Fi Loop style',     desc: 'Giant neon sun disc, orbiting motion arcs & graphic centerpiece' },
    { id: 'punkzine',   name: 'PUNK ZINE COLLAGE', ref: 'Centuries style',       desc: 'Cut-paper screenprint blocks, halftone accents & ink splatters' },
    { id: 'sonicbolt',  name: 'SONIC BOLT POSTER', ref: 'Barbra Streisand style',desc: '4-tone monochrome comic poster with jagged energy lightning' },
    { id: 'midnight',   name: 'MIDNIGHT PRINT',    ref: 'Save A Horse style',    desc: 'Pitch-black starry ink, horizon sparkle & duotone crosshatch art' },
    { id: 'zigzag',     name: 'ELECTRIC ZIGZAG',   ref: 'Good Vibrations style', desc: 'Layered diagonal lightning bands & bold plum-ink graphic emblem' },
    { id: 'bauhaus',    name: 'BAUHAUS FX',        ref: 'MVP FX style',          desc: 'High-contrast perspective tile grid, bold curves & graphic pop' },
    { id: 'botanical',  name: 'NEON BOTANICAL',    ref: 'Blown Away style',      desc: 'Velvet dark ground with lush layered geometric neon blooms' },
  ];

  const MOTIFS = [
    { id: 'auto',      label: 'AUTO' },
    { id: 'none',      label: 'ABSTRACT' },
    { id: 'turntable', label: 'TURNTABLE' },
    { id: 'boombox',   label: 'BOOMBOX' },
    { id: 'cassette',  label: 'CASSETTE' },
    { id: 'mic',       label: 'STUDIO MIC' },
    { id: 'speaker',   label: 'SPEAKER' },
    { id: 'synth',     label: 'SYNTH KEYS' },
    { id: 'bolt',      label: 'LIGHTNING' },
    { id: 'crown',     label: 'CROWN' },
    { id: 'skull',     label: 'VINYL SKULL' },
  ];

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // Fast deterministic PRNG (mulberry32) so every seed reproduces exact crisp artwork!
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
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function resolveMotif(motifId, instrument, cardType, rng) {
    if (motifId && motifId !== 'auto') return motifId;
    const inst = String(instrument || '').toLowerCase();
    if (inst.includes('vocal')) return 'mic';
    if (inst.includes('drum')) return 'speaker';
    if (inst.includes('synth')) return 'synth';
    if (inst.includes('guitar')) return 'bolt';
    if (inst.includes('sampler')) return 'turntable';
    if (cardType === 'Wild') return 'none';
    if (cardType === 'Lead') return 'mic';
    if (cardType === 'Loop') return 'cassette';
    if (cardType === 'Beat') return 'boombox';
    if (cardType === 'Bass') return 'speaker';
    const picks = ['turntable', 'boombox', 'cassette', 'mic', 'speaker', 'bolt', 'crown'];
    return picks[Math.floor(rng() * picks.length)];
  }

  // ---- Crisp Hand-Crafted Graphic Centerpiece Motifs (Pure Vector — Zero AI Slop!) ----
  function drawMotif(ctx, motif, cx, cy, sz, colors, rng) {
    if (!motif || motif === 'none') return;
    const { fill1, fill2, accent, light, ink } = colors;
    const lw = Math.max(5, sz * 0.022);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const strokeFill = (fill, wMult = 1) => {
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      ctx.lineWidth = lw * wMult;
      ctx.strokeStyle = ink;
      ctx.stroke();
    };

    const rrect = (x, y, w, h, r) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    };

    // Slight energetic DropMix poster tilt
    ctx.rotate((rng() - 0.5) * 0.22);

    // Bold offset ink shadow behind the motif (classic screenprint depth!)
    ctx.save();
    ctx.translate(sz * 0.032, sz * 0.036);
    ctx.globalAlpha = 0.34;
    if (motif === 'turntable' || motif === 'speaker') {
      ctx.beginPath(); ctx.arc(0, 0, sz * 0.44, 0, Math.PI * 2); ctx.fillStyle = ink; ctx.fill();
    } else if (motif === 'boombox' || motif === 'cassette' || motif === 'synth') {
      rrect(-sz * 0.46, -sz * 0.30, sz * 0.92, sz * 0.60, sz * 0.05); ctx.fillStyle = ink; ctx.fill();
    }
    ctx.restore();

    if (motif === 'turntable') {
      // Iconic vinyl record + geometric tonearm
      ctx.beginPath(); ctx.arc(0, 0, sz * 0.44, 0, Math.PI * 2); strokeFill(ink, 1.3);
      ctx.beginPath(); ctx.arc(0, 0, sz * 0.40, 0, Math.PI * 2); strokeFill(fill1, 0.7);
      // Vinyl grooves + comic sheen wedge
      ctx.save();
      ctx.beginPath(); ctx.arc(0, 0, sz * 0.39, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = light; ctx.globalAlpha = 0.22;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, sz * 0.42, -0.75, -0.25); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, sz * 0.42, 2.38, 2.88); ctx.closePath(); ctx.fill();
      ctx.restore();
      for (let g = 0.33; g >= 0.20; g -= 0.045) {
        ctx.beginPath(); ctx.arc(0, 0, sz * g, 0, Math.PI * 2);
        ctx.lineWidth = lw * 0.42; ctx.strokeStyle = ink; ctx.stroke();
      }
      // Center label
      ctx.beginPath(); ctx.arc(0, 0, sz * 0.16, 0, Math.PI * 2); strokeFill(accent, 1.1);
      ctx.beginPath(); ctx.arc(0, 0, sz * 0.045, 0, Math.PI * 2); strokeFill(light, 0.9);
      // Tonearm
      ctx.beginPath(); ctx.arc(sz * 0.34, -sz * 0.30, sz * 0.085, 0, Math.PI * 2); strokeFill(light, 1.1);
      ctx.beginPath();
      ctx.moveTo(sz * 0.34, -sz * 0.30);
      ctx.lineTo(sz * 0.32, sz * 0.05);
      ctx.lineTo(sz * 0.17, sz * 0.21);
      ctx.lineWidth = lw * 2.1; ctx.strokeStyle = ink; ctx.stroke();
      ctx.lineWidth = lw * 1.05; ctx.strokeStyle = light; ctx.stroke();
      // Headshell
      ctx.save(); ctx.translate(sz * 0.15, sz * 0.23); ctx.rotate(0.75);
      rrect(-sz * 0.045, -sz * 0.025, sz * 0.09, sz * 0.11, sz * 0.015); strokeFill(fill2, 1.0);
      ctx.restore();
    } else if (motif === 'boombox') {
      // Handle
      ctx.beginPath();
      ctx.moveTo(-sz * 0.28, -sz * 0.28); ctx.lineTo(-sz * 0.24, -sz * 0.42);
      ctx.lineTo(sz * 0.24, -sz * 0.42); ctx.lineTo(sz * 0.28, -sz * 0.28);
      ctx.lineWidth = lw * 2.2; ctx.strokeStyle = ink; ctx.stroke();
      ctx.lineWidth = lw * 1.0; ctx.strokeStyle = light; ctx.stroke();
      // Main chassis
      rrect(-sz * 0.46, -sz * 0.28, sz * 0.92, sz * 0.56, sz * 0.055); strokeFill(fill1, 1.3);
      // Top control strip
      rrect(-sz * 0.42, -sz * 0.24, sz * 0.84, sz * 0.12, sz * 0.02); strokeFill(fill2, 0.9);
      // Equalizer bars in top strip
      for (let k = 0; k < 6; k++) {
        const bx = -sz * 0.14 + k * sz * 0.052;
        const bh = sz * (0.035 + ((k * 37) % 5) * 0.014);
        ctx.fillStyle = k % 2 ? accent : light;
        ctx.fillRect(bx, -sz * 0.14 - bh, sz * 0.032, bh);
      }
      // Twin speakers
      for (const sx of [-sz * 0.26, sz * 0.26]) {
        ctx.beginPath(); ctx.arc(sx, sz * 0.06, sz * 0.165, 0, Math.PI * 2); strokeFill(ink, 1.1);
        ctx.beginPath(); ctx.arc(sx, sz * 0.06, sz * 0.135, 0, Math.PI * 2); strokeFill(light, 0.8);
        ctx.beginPath(); ctx.arc(sx, sz * 0.06, sz * 0.095, 0, Math.PI * 2); strokeFill(fill2, 0.9);
        ctx.beginPath(); ctx.arc(sx, sz * 0.06, sz * 0.042, 0, Math.PI * 2); strokeFill(accent, 0.8);
      }
      // Center tape deck
      rrect(-sz * 0.085, -sz * 0.04, sz * 0.17, sz * 0.20, sz * 0.02); strokeFill(light, 1.0);
      rrect(-sz * 0.06, 0.01 * sz, sz * 0.12, sz * 0.08, sz * 0.01); strokeFill(ink, 0.7);
    } else if (motif === 'cassette') {
      rrect(-sz * 0.46, -sz * 0.30, sz * 0.92, sz * 0.60, sz * 0.055); strokeFill(fill1, 1.3);
      // Bold top label with DropMix color stripes
      rrect(-sz * 0.39, -sz * 0.23, sz * 0.78, sz * 0.34, sz * 0.03); strokeFill(light, 1.0);
      ctx.fillStyle = accent; ctx.fillRect(-sz * 0.38, -sz * 0.22, sz * 0.76, sz * 0.075);
      ctx.fillStyle = fill2;  ctx.fillRect(-sz * 0.38, -sz * 0.145, sz * 0.76, sz * 0.045);
      // Tape window
      rrect(-sz * 0.28, -sz * 0.06, sz * 0.56, sz * 0.14, sz * 0.06); strokeFill(ink, 1.0);
      for (const rx of [-sz * 0.16, sz * 0.16]) {
        ctx.beginPath(); ctx.arc(rx, sz * 0.01, sz * 0.055, 0, Math.PI * 2); strokeFill(light, 0.9);
        ctx.beginPath(); ctx.arc(rx, sz * 0.01, sz * 0.022, 0, Math.PI * 2); strokeFill(ink, 0.7);
      }
      // Bottom trapezoid
      ctx.beginPath();
      ctx.moveTo(-sz * 0.30, sz * 0.30); ctx.lineTo(-sz * 0.23, sz * 0.16);
      ctx.lineTo(sz * 0.23, sz * 0.16);  ctx.lineTo(sz * 0.30, sz * 0.30);
      ctx.closePath(); strokeFill(fill2, 1.1);
      for (const hx of [-sz * 0.14, sz * 0.14]) {
        ctx.beginPath(); ctx.arc(hx, sz * 0.235, sz * 0.025, 0, Math.PI * 2); strokeFill(ink, 0.7);
      }
    } else if (motif === 'mic') {
      // Classic vintage chrome/comic radio microphone
      // Soundwave arcs flanking mic
      for (const side of [-1, 1]) {
        for (let k = 1; k <= 2; k++) {
          ctx.beginPath();
          ctx.arc(side * sz * 0.10, -sz * 0.12, sz * (0.20 + k * 0.095), side > 0 ? -0.7 : Math.PI - 0.7, side > 0 ? 0.7 : Math.PI + 0.7);
          ctx.lineWidth = lw * 1.15; ctx.strokeStyle = k === 1 ? accent : light; ctx.stroke();
        }
      }
      // Stand & cradle
      ctx.beginPath();
      ctx.arc(0, -sz * 0.06, sz * 0.23, 0.15, Math.PI - 0.15);
      ctx.lineWidth = lw * 2.1; ctx.strokeStyle = ink; ctx.stroke();
      ctx.lineWidth = lw * 1.0; ctx.strokeStyle = fill2; ctx.stroke();
      rrect(-sz * 0.045, sz * 0.16, sz * 0.09, sz * 0.22, sz * 0.02); strokeFill(fill2, 1.1);
      rrect(-sz * 0.20, sz * 0.35, sz * 0.40, sz * 0.085, sz * 0.04); strokeFill(fill1, 1.2);
      // Capsule
      rrect(-sz * 0.16, -sz * 0.40, sz * 0.32, sz * 0.46, sz * 0.16); strokeFill(light, 1.3);
      // Center accent band & grille slots
      ctx.fillStyle = accent; ctx.fillRect(-sz * 0.155, -sz * 0.20, sz * 0.31, sz * 0.06);
      ctx.lineWidth = lw * 0.8; ctx.strokeStyle = ink;
      for (let gy = -0.33; gy <= -0.02; gy += 0.055) {
        if (Math.abs(gy + 0.17) < 0.03) continue;
        ctx.beginPath(); ctx.moveTo(-sz * 0.11, sz * gy); ctx.lineTo(sz * 0.11, sz * gy); ctx.stroke();
      }
    } else if (motif === 'speaker') {
      // Towering graphic subwoofer cabinet with shockwave rings
      rrect(-sz * 0.34, -sz * 0.44, sz * 0.68, sz * 0.88, sz * 0.06); strokeFill(fill2, 1.3);
      // Top tweeter
      ctx.beginPath(); ctx.arc(0, -sz * 0.24, sz * 0.115, 0, Math.PI * 2); strokeFill(ink, 1.1);
      ctx.beginPath(); ctx.arc(0, -sz * 0.24, sz * 0.075, 0, Math.PI * 2); strokeFill(accent, 0.9);
      // Giant bottom woofer
      ctx.beginPath(); ctx.arc(0, sz * 0.12, sz * 0.245, 0, Math.PI * 2); strokeFill(ink, 1.3);
      ctx.beginPath(); ctx.arc(0, sz * 0.12, sz * 0.205, 0, Math.PI * 2); strokeFill(fill1, 0.9);
      ctx.beginPath(); ctx.arc(0, sz * 0.12, sz * 0.135, 0, Math.PI * 2); strokeFill(light, 0.9);
      ctx.beginPath(); ctx.arc(0, sz * 0.12, sz * 0.068, 0, Math.PI * 2); strokeFill(accent, 1.0);
      // Corner rivets
      for (const rx of [-sz * 0.26, sz * 0.26]) for (const ry of [-sz * 0.36, sz * 0.36]) {
        ctx.beginPath(); ctx.arc(rx, ry, sz * 0.022, 0, Math.PI * 2); strokeFill(light, 0.7);
      }
    } else if (motif === 'synth') {
      // Retro keytar / synth keyboard with pitch wheels
      rrect(-sz * 0.46, -sz * 0.26, sz * 0.92, sz * 0.52, sz * 0.05); strokeFill(fill1, 1.3);
      rrect(-sz * 0.41, -sz * 0.21, sz * 0.82, sz * 0.14, sz * 0.02); strokeFill(fill2, 0.9);
      // Knobs + waveform LED screen
      rrect(-sz * 0.14, -sz * 0.19, sz * 0.28, sz * 0.10, sz * 0.015); strokeFill(ink, 0.8);
      ctx.beginPath();
      for (let i = 0; i <= 14; i++) {
        const kx = -sz * 0.12 + (i / 14) * sz * 0.24;
        const ky = -sz * 0.14 + Math.sin(i * 1.1) * sz * 0.032;
        if (i === 0) ctx.moveTo(kx, ky); else ctx.lineTo(kx, ky);
      }
      ctx.lineWidth = lw * 0.7; ctx.strokeStyle = accent; ctx.stroke();
      for (const kx of [-sz * 0.34, -sz * 0.24, sz * 0.24, sz * 0.34]) {
        ctx.beginPath(); ctx.arc(kx, -sz * 0.14, sz * 0.032, 0, Math.PI * 2); strokeFill(light, 0.7);
      }
      // Piano keys
      const wk = 8, kw = (sz * 0.80) / wk;
      for (let k = 0; k < wk; k++) {
        rrect(-sz * 0.40 + k * kw, -sz * 0.04, kw - 2, sz * 0.25, sz * 0.01); strokeFill(light, 0.75);
      }
      for (let k = 0; k < wk - 1; k++) {
        if (k === 2 || k === 6) continue;
        rrect(-sz * 0.40 + (k + 0.65) * kw, -sz * 0.04, kw * 0.65, sz * 0.15, sz * 0.008); strokeFill(ink, 0.7);
      }
    } else if (motif === 'bolt') {
      // Graphic electric lightning bolt + concentric burst rings
      ctx.beginPath(); ctx.arc(0, 0, sz * 0.36, 0, Math.PI * 2);
      ctx.lineWidth = lw * 1.2; ctx.strokeStyle = accent; ctx.setLineDash([sz * 0.08, sz * 0.05]); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(sz * 0.10, -sz * 0.46);
      ctx.lineTo(-sz * 0.28, sz * 0.05);
      ctx.lineTo(-sz * 0.02, sz * 0.05);
      ctx.lineTo(-sz * 0.14, sz * 0.46);
      ctx.lineTo(sz * 0.30, -sz * 0.07);
      ctx.lineTo(sz * 0.04, -sz * 0.07);
      ctx.closePath();
      strokeFill(fill1, 1.45);
      // Inner highlight facet
      ctx.beginPath();
      ctx.moveTo(sz * 0.06, -sz * 0.36);
      ctx.lineTo(-sz * 0.16, -sz * 0.01);
      ctx.lineTo(sz * 0.02, -sz * 0.01);
      ctx.closePath();
      ctx.fillStyle = light; ctx.globalAlpha = 0.7; ctx.fill();
      ctx.globalAlpha = 1;
    } else if (motif === 'crown') {
      // Bold hip-hop / DropMix royal crown with jewel orbs
      ctx.beginPath();
      ctx.moveTo(-sz * 0.38, sz * 0.24);
      ctx.lineTo(-sz * 0.44, -sz * 0.20);
      ctx.lineTo(-sz * 0.18, sz * 0.02);
      ctx.lineTo(0, -sz * 0.32);
      ctx.lineTo(sz * 0.18, sz * 0.02);
      ctx.lineTo(sz * 0.44, -sz * 0.20);
      ctx.lineTo(sz * 0.38, sz * 0.24);
      ctx.closePath();
      strokeFill(fill1, 1.4);
      rrect(-sz * 0.38, sz * 0.20, sz * 0.76, sz * 0.12, sz * 0.03); strokeFill(fill2, 1.2);
      for (const [jx, jy] of [[-sz * 0.44, -sz * 0.23], [0, -sz * 0.35], [sz * 0.44, -sz * 0.23]]) {
        ctx.beginPath(); ctx.arc(jx, jy, sz * 0.052, 0, Math.PI * 2); strokeFill(accent, 1.0);
      }
      for (const gx of [-sz * 0.20, 0, sz * 0.20]) {
        ctx.beginPath(); ctx.arc(gx, sz * 0.26, sz * 0.028, 0, Math.PI * 2); strokeFill(light, 0.7);
      }
    } else if (motif === 'skull') {
      // Stylized DropMix street-art skull with headphones!
      // Headphone band
      ctx.beginPath(); ctx.arc(0, -sz * 0.02, sz * 0.38, Math.PI * 1.02, Math.PI * 1.98);
      ctx.lineWidth = lw * 2.6; ctx.strokeStyle = ink; ctx.stroke();
      ctx.lineWidth = lw * 1.4; ctx.strokeStyle = accent; ctx.stroke();
      for (const sx of [-sz * 0.37, sz * 0.37]) {
        rrect(sx - sz * 0.06, -sz * 0.12, sz * 0.12, sz * 0.24, sz * 0.05); strokeFill(fill2, 1.1);
      }
      // Cranium + sculpted cheekbones + jaw
      ctx.beginPath();
      ctx.moveTo(-sz * 0.27, -sz * 0.04);
      ctx.bezierCurveTo(-sz * 0.30, -sz * 0.36, sz * 0.30, -sz * 0.36, sz * 0.27, -sz * 0.04);
      ctx.bezierCurveTo(sz * 0.29, sz * 0.12, sz * 0.23, sz * 0.17, sz * 0.16, sz * 0.20);
      ctx.lineTo(sz * 0.14, sz * 0.34);
      ctx.lineTo(-sz * 0.14, sz * 0.34);
      ctx.lineTo(-sz * 0.16, sz * 0.20);
      ctx.bezierCurveTo(-sz * 0.23, sz * 0.17, -sz * 0.29, sz * 0.12, -sz * 0.27, -sz * 0.04);
      ctx.closePath();
      strokeFill(light, 1.35);
      // Comic cel-shadow crescent on right side of cranium
      ctx.save(); ctx.clip();
      ctx.fillStyle = fill2; ctx.globalAlpha = 0.26;
      ctx.beginPath(); ctx.arc(sz * 0.16, sz * 0.02, sz * 0.24, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // Expressive tilted comic eye sockets + glowing neon pupils
      for (const side of [-1, 1]) {
        ctx.save(); ctx.translate(side * sz * 0.11, -sz * 0.01); ctx.rotate(side * -0.18);
        ctx.beginPath(); ctx.ellipse(0, 0, sz * 0.082, sz * 0.068, 0, 0, Math.PI * 2); strokeFill(ink, 1.0);
        ctx.beginPath(); ctx.arc(0, 0, sz * 0.032, 0, Math.PI * 2); fillStyleSafe(ctx, fill1);
        ctx.restore();
      }
      // Sharp nasal cavity + comic teeth row + brow crack
      ctx.beginPath(); ctx.moveTo(0, sz * 0.06); ctx.lineTo(-sz * 0.038, sz * 0.16); ctx.lineTo(0, sz * 0.14); ctx.lineTo(sz * 0.038, sz * 0.16); ctx.closePath(); strokeFill(ink, 0.8);
      ctx.lineWidth = lw * 0.85; ctx.strokeStyle = ink;
      ctx.beginPath(); ctx.moveTo(-sz * 0.14, sz * 0.24); ctx.lineTo(sz * 0.14, sz * 0.24); ctx.stroke();
      for (let tx = -0.095; tx <= 0.10; tx += 0.064) {
        ctx.beginPath(); ctx.moveTo(sz * tx, sz * 0.20); ctx.lineTo(sz * tx, sz * 0.34); ctx.stroke();
      }
      // Lightning crack on forehead
      ctx.beginPath(); ctx.moveTo(-sz * 0.08, -sz * 0.27); ctx.lineTo(-sz * 0.03, -sz * 0.20); ctx.lineTo(-sz * 0.07, -sz * 0.16);
      ctx.lineWidth = lw * 0.7; ctx.strokeStyle = ink; ctx.stroke();
    }

    ctx.restore();
  }

  function fillStyleSafe(ctx, col) { ctx.fillStyle = col; ctx.fill(); }

  // ---- Helper: Striped/Swirled Vector Planet (24K Magic style!) ----
  function drawPlanet(ctx, x, y, r, colA, colB, hasRing, rng) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((rng() - 0.5) * 0.8);
    if (hasRing) {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.75, r * 0.42, 0, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(4, r * 0.22);
      ctx.strokeStyle = colB;
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = colA; ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = colB;
    const mode = Math.floor(rng() * 3);
    if (mode === 0) {
      // Stripes
      for (let sy = -r; sy < r; sy += r * 0.42)
        ctx.fillRect(-r * 1.2, sy, r * 2.4, r * 0.18);
    } else if (mode === 1) {
      // Wavy bands
      for (let sy = -r * 0.7; sy <= r * 0.7; sy += r * 0.45) {
        ctx.beginPath();
        ctx.moveTo(-r, sy);
        ctx.bezierCurveTo(-r * 0.3, sy - r * 0.25, r * 0.3, sy + r * 0.25, r, sy);
        ctx.lineWidth = r * 0.20; ctx.strokeStyle = colB; ctx.stroke();
      }
    } else {
      // Spots
      for (let k = 0; k < 6; k++) {
        ctx.beginPath();
        ctx.arc((rng() - 0.5) * r * 1.4, (rng() - 0.5) * r * 1.4, r * (0.14 + rng() * 0.16), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    if (hasRing) {
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.75, r * 0.42, 0, 0, Math.PI);
      ctx.lineWidth = Math.max(4, r * 0.22);
      ctx.strokeStyle = colB;
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---- 8 Authentic DropMix Card Archetype Renderers ----

  // 1. COSMIC RIBBON (Studied from 24K Magic Wild!)
  function renderCosmic(ctx, W, H, pal, motif, rng) {
    ctx.fillStyle = pal.bgDark;
    ctx.fillRect(0, 0, W, H);

    // Organic gold/bright paint splatters across deep space (exact 24K Magic look!)
    for (let i = 0; i < 130; i++) {
      const x = rng() * W, y = rng() * H;
      const r = 1.5 + Math.pow(rng(), 2.6) * 12;
      ctx.fillStyle = i % 5 === 0 ? pal.light : pal.bands[2];
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (0.6 + rng() * 0.7), rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    // Seamless infinity S-loop 5-band DropMix rainbow ribbon (exact 24K Magic geometry!)
    const bands = pal.bands;
    const rot = -0.62 + (rng() - 0.5) * 0.36;
    const drawHalf = (dx, dy, flip) => {
      ctx.save();
      ctx.translate(W * 0.5, H * 0.5);
      ctx.rotate(rot);
      ctx.translate(dx, dy);
      if (flip) ctx.scale(-1, -1);
      ctx.shadowColor = 'rgba(0,0,0,0.44)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetX = flip ? -10 : 10;
      ctx.shadowOffsetY = 12;
      for (let b = 0; b < bands.length; b++) {
        const rad = 228 - b * 36;
        ctx.beginPath();
        ctx.arc(0, 0, rad, -Math.PI * 0.5, Math.PI * 0.5);
        ctx.lineTo(-150, rad);
        ctx.arc(-150, 0, rad, Math.PI * 0.5, Math.PI * 1.5);
        ctx.closePath();
        ctx.fillStyle = bands[b];
        ctx.fill();
        ctx.shadowColor = 'transparent';
      }
      ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.fillStyle = pal.bgDark; ctx.fill();
      ctx.restore();
    };
    drawHalf(-88, 92, true);
    drawHalf(88, -92, false);

    // Striped/swirled vector planets orbiting the ribbon!
    const planetSpots = [
      [W * 0.40, H * 0.14, 52, bands[2], bands[1], false],
      [W * 0.86, H * 0.11, 36, bands[4], bands[3], false],
      [W * 0.14, H * 0.37, 22, bands[1], bands[0], true],
      [W * 0.21, H * 0.59, 34, bands[4], bands[0], false],
      [W * 0.68, H * 0.74, 48, bands[1], bands[0], false],
      [W * 0.80, H * 0.90, 28, bands[0], bands[2], false],
    ];
    for (const [px, py, pr, ca, cb, ring] of planetSpots) {
      drawPlanet(ctx, px + (rng() - 0.5) * 44, py + (rng() - 0.5) * 44, pr * (0.85 + rng() * 0.3), ca, cb, ring, rng);
    }

    drawMotif(ctx, motif, W * 0.5, H * 0.5, 340, { fill1: pal.main, fill2: pal.mid, accent: pal.accent, light: pal.light, ink: pal.ink }, rng);
  }

  // 2. NEON PULSE DISC (Studied from Sci-Fi Loop!)
  function renderPulseDisc(ctx, W, H, pal, motif, rng) {
    ctx.fillStyle = pal.bgDark;
    ctx.fillRect(0, 0, W, H);

    const cx = W * (0.5 + (rng() - 0.5) * 0.08);
    const cy = H * (0.5 + (rng() - 0.5) * 0.08);
    const discR = W * 0.35;

    // Massive glowing solid neon disc
    ctx.save();
    ctx.shadowColor = pal.main;
    ctx.shadowBlur = 46;
    ctx.beginPath(); ctx.arc(cx, cy, discR, 0, Math.PI * 2);
    ctx.fillStyle = pal.main; ctx.fill();
    ctx.restore();

    // Swirling orbital neon motion arcs around the disc (signature Sci-Fi Loop detail!)
    ctx.lineCap = 'round';
    for (let i = 0; i < 62; i++) {
      const r = discR * (0.94 + rng() * 0.55);
      const a0 = rng() * Math.PI * 2;
      const len = 0.08 + rng() * 0.26;
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a0 + len);
      ctx.lineWidth = 4 + rng() * 7;
      ctx.strokeStyle = i % 3 === 0 ? pal.accent : (i % 3 === 1 ? pal.main : pal.mid);
      ctx.stroke();
    }

    // Crisp diagonal graphic slash hatch lines cutting across edges
    ctx.lineWidth = 5;
    for (let g = 0; g < 2; g++) {
      const gx = g === 0 ? W * 0.72 : W * 0.56;
      const gy = g === 0 ? H * 0.16 : H * 0.78;
      ctx.strokeStyle = g === 0 ? pal.mid : pal.ink;
      for (let k = 0; k < 10; k++) {
        ctx.beginPath();
        ctx.moveTo(gx + k * 14, gy);
        ctx.lineTo(gx + k * 14 + 34, gy - 68);
        ctx.stroke();
      }
    }

    drawMotif(ctx, motif === 'none' ? 'turntable' : motif, cx, cy, 410, {
      fill1: pal.mid, fill2: pal.ink, accent: pal.accent, light: pal.light, ink: '#06030A',
    }, rng);
  }

  // 3. PUNK ZINE COLLAGE (Studied from Centuries Lead & Loop!)
  function renderPunkZine(ctx, W, H, pal, motif, rng) {
    ctx.fillStyle = pal.bgBright;
    ctx.fillRect(0, 0, W, H);

    // Dynamic cut-paper zine blocks with heavy hand-inked outlines
    for (let i = 0; i < 5; i++) {
      ctx.save();
      const bx = W * (0.2 + rng() * 0.6);
      const by = H * (0.2 + rng() * 0.6);
      const bw = 180 + rng() * 240;
      const bh = 120 + rng() * 190;
      ctx.translate(bx, by);
      ctx.rotate((rng() - 0.5) * 0.55);
      ctx.fillStyle = i % 3 === 0 ? pal.mid : (i % 3 === 1 ? pal.light : pal.ink);
      ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
      ctx.lineWidth = 7; ctx.strokeStyle = pal.ink;
      ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
      // Selective halftone dots ONLY inside paper cutouts (like Centuries!)
      if (i % 2 === 1) {
        ctx.fillStyle = pal.mid;
        for (let dy = -bh / 2 + 14; dy < bh / 2 - 10; dy += 16) {
          for (let dx = -bw / 2 + 14; dx < bw / 2 - 10; dx += 16) {
            if (rng() > 0.32) {
              ctx.beginPath(); ctx.arc(dx, dy, 3.2, 0, Math.PI * 2); ctx.fill();
            }
          }
        }
      }
      ctx.restore();
    }

    // Color-bar swatch strip (iconic Centuries detail!)
    const swX = W * 0.16, swY = H * 0.78;
    const swCols = [pal.light, pal.main, pal.mid, pal.ink];
    for (let k = 0; k < swCols.length; k++) {
      ctx.fillStyle = swCols[k];
      ctx.fillRect(swX + k * 66, swY, 66, 26);
    }
    ctx.lineWidth = 5; ctx.strokeStyle = pal.ink;
    ctx.strokeRect(swX, swY, 66 * swCols.length, 26);

    // Bold ink splatter droplets
    for (let i = 0; i < 45; i++) {
      ctx.fillStyle = i % 3 === 0 ? pal.light : pal.ink;
      ctx.beginPath();
      ctx.arc(rng() * W, rng() * H, 2 + rng() * 7, 0, Math.PI * 2);
      ctx.fill();
    }

    drawMotif(ctx, motif, W * 0.5, H * 0.47, 420, {
      fill1: pal.main, fill2: pal.mid, accent: pal.accent, light: pal.light, ink: pal.ink,
    }, rng);

    // Organic hand-brushed distressed screenprint paper edge (exact Centuries card edge!)
    ctx.save();
    ctx.fillStyle = pal.light;
    for (let s = 0; s < 4; s++) {
      for (let pos = 0; pos < W; pos += 14) {
        if (rng() < 0.24) continue;
        const t = 4 + rng() * 11;
        const len = 10 + rng() * 18;
        if (s === 0) ctx.fillRect(pos, 0, len, t);
        else if (s === 1) ctx.fillRect(pos, H - t, len, t);
        else if (s === 2) ctx.fillRect(0, pos, t, len);
        else ctx.fillRect(W - t, pos, t, len);
      }
    }
    ctx.restore();
  }

  // 4. SONIC BOLT POSTER (Studied from Barbra Streisand Lead!)
  function renderSonicBolt(ctx, W, H, pal, motif, rng) {
    const [m0, m1, m2, m3, m4] = pal.mono;
    ctx.fillStyle = m3;
    ctx.fillRect(0, 0, W, H);

    // Dramatic jagged comic lightning-energy rays radiating behind subject!
    const ox = W * 0.5, oy = H * 0.54;
    for (let b = 0; b < 6; b++) {
      const ang = (b / 6) * Math.PI * 2 + (rng() - 0.5) * 0.35;
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(150, -56); ctx.lineTo(135, -18);
      ctx.lineTo(310, -76); ctx.lineTo(280, -24);
      ctx.lineTo(480, -48); ctx.lineTo(480, 40);
      ctx.lineTo(260, 14);  ctx.lineTo(290, 62);
      ctx.lineTo(120, 12);  ctx.lineTo(140, 48);
      ctx.lineTo(0, 18);
      ctx.closePath();
      ctx.fillStyle = b % 2 === 0 ? m4 : m2;
      ctx.fill();
      ctx.restore();
    }

    // Sweeping motion rings & halftone spark dots
    ctx.strokeStyle = m4; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.arc(ox, oy, 235, -0.4, 2.3); ctx.stroke();
    for (let i = 0; i < 65; i++) {
      ctx.fillStyle = i % 2 === 0 ? m2 : m1;
      ctx.beginPath();
      ctx.arc(rng() * W, rng() * H, 2 + rng() * 9, 0, Math.PI * 2);
      ctx.fill();
    }

    drawMotif(ctx, motif === 'none' ? 'bolt' : motif, W * 0.5, H * 0.5, 430, {
      fill1: m2, fill2: m1, accent: m4, light: m4, ink: m0,
    }, rng);
  }

  // 5. MIDNIGHT SCREENPRINT (Studied from Save A Horse Beat!)
  function renderMidnight(ctx, W, H, pal, motif, rng) {
    // Pitch-black starry night sky
    ctx.fillStyle = '#05080D';
    ctx.fillRect(0, 0, W, H);

    // Floor horizon with crisp cross-hatched ink lines (exact Save A Horse layout!)
    const hy = H * 0.78;
    ctx.fillStyle = '#142029';
    ctx.fillRect(0, hy, W, H - hy);
    ctx.fillStyle = pal.light;
    ctx.fillRect(0, hy - 8, W, 10);
    // Perspective floor ink marks
    ctx.strokeStyle = '#05080D'; ctx.lineWidth = 5;
    for (let i = 0; i < 42; i++) {
      const fx = rng() * W, fy = hy + 16 + rng() * (H - hy - 20);
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + 28 + rng() * 36, fy + (rng() - 0.5) * 14); ctx.stroke();
    }

    // Fine colored dust stars in sky
    for (let i = 0; i < 110; i++) {
      ctx.fillStyle = i % 4 === 0 ? pal.light : pal.main;
      ctx.beginPath();
      ctx.arc(rng() * W, rng() * (hy - 18), 1 + rng() * 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Signature 4-point comic sparkle glint!
    const drawGlint = (gx, gy, gr) => {
      ctx.save(); ctx.translate(gx, gy); ctx.fillStyle = pal.light;
      ctx.beginPath();
      ctx.moveTo(0, -gr); ctx.quadraticCurveTo(0, 0, gr, 0);
      ctx.quadraticCurveTo(0, 0, 0, gr); ctx.quadraticCurveTo(0, 0, -gr, 0);
      ctx.quadraticCurveTo(0, 0, 0, -gr); ctx.fill();
      ctx.restore();
    };
    drawGlint(W * 0.86, hy - 14, 34);
    drawGlint(W * 0.18, H * 0.22, 22);

    // Grounded cast shadow on horizon floor
    ctx.save();
    ctx.beginPath(); ctx.ellipse(W * 0.5, hy + 28, 210, 26, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.68)'; ctx.fill();
    ctx.restore();

    drawMotif(ctx, motif === 'none' ? 'speaker' : motif, W * 0.5, H * 0.56, 460, {
      fill1: pal.main, fill2: pal.mid, accent: pal.light, light: pal.light, ink: '#04060A',
    }, rng);
  }

  // 6. ELECTRIC ZIGZAG (Studied from Good Vibrations Beat!)
  function renderZigzag(ctx, W, H, pal, motif, rng) {
    // Rich blue/card-color background gradient with slight warm corner glow
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, pal.mid);
    bg.addColorStop(0.55, pal.main);
    bg.addColorStop(1, pal.accent);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Bold diagonal jagged lightning ribbons with soft glowing outer edge (Good Vibrations signature!)
    const drawBoltBand = (yOff, thick) => {
      ctx.beginPath();
      let x = -40, y = yOff;
      ctx.moveTo(x, y);
      while (x < W + 60) {
        x += 48 + rng() * 54;
        y += (rng() > 0.5 ? 1 : -1) * (28 + rng() * 36) + 18;
        ctx.lineTo(x, y);
      }
      ctx.lineJoin = 'miter';
      ctx.lineWidth = thick + 18; ctx.strokeStyle = 'rgba(202,248,236,0.48)'; ctx.stroke();
      ctx.lineWidth = thick;      ctx.strokeStyle = pal.light; ctx.stroke();
    };
    for (let k = -1; k < 5; k++) drawBoltBand(k * 155 + 40, 22 + rng() * 14);

    drawMotif(ctx, motif === 'none' ? 'bolt' : motif, W * 0.5, H * 0.5, 420, {
      fill1: pal.light, fill2: pal.main, accent: pal.accent, light: '#FFFFFF', ink: pal.ink,
    }, rng);
  }

  // 7. BAUHAUS FX (Studied from MVP FX!)
  function renderBauhaus(ctx, W, H, pal, motif, rng) {
    ctx.fillStyle = '#07070A';
    ctx.fillRect(0, 0, W, H);

    // Crisp tilted white perspective tile grid (exact MVP FX visual hook!)
    ctx.save();
    ctx.translate(W * 0.52, H * 0.34);
    ctx.rotate(-0.34 + (rng() - 0.5) * 0.25);
    const gw = 440, gh = 260;
    ctx.fillStyle = '#F5F6FA';
    ctx.fillRect(-gw / 2, -gh / 2, gw, gh);
    ctx.strokeStyle = '#C4C8D4'; ctx.lineWidth = 3;
    for (let x = -gw / 2; x <= gw / 2; x += 44) { ctx.beginPath(); ctx.moveTo(x, -gh / 2); ctx.lineTo(x, gh / 2); ctx.stroke(); }
    for (let y = -gh / 2; y <= gh / 2; y += 44) { ctx.beginPath(); ctx.moveTo(-gw / 2, y); ctx.lineTo(gw / 2, y); ctx.stroke(); }
    ctx.restore();

    // Sweeping dramatic modernist arc pool in bottom-left
    ctx.beginPath();
    ctx.arc(W * 0.12, H * 0.92, W * 0.56, -Math.PI * 0.55, Math.PI * 0.15);
    ctx.lineTo(0, H); ctx.closePath();
    ctx.fillStyle = '#C9CDD6'; ctx.fill();

    // Electric card-color accent geometric circle
    ctx.beginPath();
    ctx.arc(W * 0.88, H * 0.76, 108, 0, Math.PI * 2);
    ctx.fillStyle = pal.frame; ctx.fill();

    drawMotif(ctx, motif, W * 0.5, H * 0.52, 390, {
      fill1: '#E8ECF4', fill2: '#555A68', accent: pal.frame, light: '#FFFFFF', ink: '#06060A',
    }, rng);
  }

  // 8. NEON BOTANICAL (Studied from Blown Away Loop!)
  function renderBotanical(ctx, W, H, pal, motif, rng) {
    ctx.fillStyle = '#06050A';
    ctx.fillRect(0, 0, W, H);

    const drawBloom = (bx, by, br, petalCol, coreCol, petals) => {
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(rng() * Math.PI * 2);
      for (let i = 0; i < petals; i++) {
        ctx.save();
        ctx.rotate((i / petals) * Math.PI * 2);
        ctx.beginPath();
        ctx.ellipse(br * 0.62, 0, br * 0.52, br * 0.19, 0, 0, Math.PI * 2);
        ctx.fillStyle = petalCol; ctx.fill();
        ctx.lineWidth = 3; ctx.strokeStyle = '#08060E'; ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath(); ctx.arc(0, 0, br * 0.34, 0, Math.PI * 2);
      ctx.fillStyle = coreCol; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = '#08060E'; ctx.stroke();
      // Center pollen dots
      ctx.fillStyle = '#FFFFFF';
      for (let k = 0; k < 10; k++) {
        const a = rng() * Math.PI * 2, d = rng() * br * 0.22;
        ctx.beginPath(); ctx.arc(Math.cos(a) * d, Math.sin(a) * d, 2.6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    };

    // Deep atmospheric leaves in back
    for (let i = 0; i < 16; i++) {
      ctx.save();
      ctx.translate(rng() * W, rng() * H);
      ctx.rotate(rng() * Math.PI * 2);
      ctx.beginPath(); ctx.ellipse(0, 0, 110 + rng() * 60, 38 + rng() * 24, 0, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? '#183D46' : '#3C1D2D';
      ctx.fill();
      ctx.restore();
    }

    // Lush glowing geometric DropMix blooms
    const bloomCols = [
      [pal.light, pal.mid],
      [pal.main, pal.ink],
      [pal.accent, pal.ink],
      [pal.mid, pal.bgDark],
    ];
    for (let i = 0; i < 11; i++) {
      const [pc, cc] = bloomCols[i % bloomCols.length];
      drawBloom(rng() * W, rng() * H, 65 + rng() * 68, pc, cc, 10 + Math.floor(rng() * 6));
    }

    drawMotif(ctx, motif, W * 0.5, H * 0.5, 360, {
      fill1: pal.main, fill2: pal.mid, accent: pal.accent, light: pal.light, ink: '#06050A',
    }, rng);
  }

  function generateCardArt(canvas, opts) {
    const W = canvas.width = SIZE;
    const H = canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    const pal = PALETTES[opts.cardType] || PALETTES.Lead;
    const rng = makeRng(opts.seed || 1337);
    const motif = resolveMotif(opts.motif, opts.instrument, opts.cardType, rng);

    ctx.clearRect(0, 0, W, H);
    switch (opts.style) {
      case 'pulsedisc': renderPulseDisc(ctx, W, H, pal, motif, rng); break;
      case 'punkzine':  renderPunkZine(ctx, W, H, pal, motif, rng); break;
      case 'sonicbolt': renderSonicBolt(ctx, W, H, pal, motif, rng); break;
      case 'midnight':  renderMidnight(ctx, W, H, pal, motif, rng); break;
      case 'zigzag':    renderZigzag(ctx, W, H, pal, motif, rng); break;
      case 'bauhaus':   renderBauhaus(ctx, W, H, pal, motif, rng); break;
      case 'botanical': renderBotanical(ctx, W, H, pal, motif, rng); break;
      default:          renderCosmic(ctx, W, H, pal, motif, rng); break;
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

      #om-sty-layer .sty-main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(260px,1.05fr) minmax(320px,470px);gap:18px;padding:16px 20px;overflow:auto;align-items:center}
      @media (max-width:860px){#om-sty-layer .sty-main{grid-template-columns:1fr;padding:12px}}
      #om-sty-layer .sty-stage{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px}
      #om-sty-layer .sty-frame{position:relative;width:min(460px,78vw,58vh);aspect-ratio:1/1;border-radius:18px;overflow:hidden;
        border:3px solid var(--sc,#FFF100);box-shadow:0 24px 64px rgba(0,0,0,.9),0 0 36px -10px var(--sc,#FFF100);background:#0a0b12}
      #om-sty-layer .sty-frame canvas{width:100%;height:100%;display:block}
      #om-sty-layer .sty-badge{position:absolute;top:10px;left:10px;padding:5px 11px;border-radius:999px;background:rgba(6,8,14,.86);
        border:1px solid #ffffff33;font:900 10px/1 inherit;letter-spacing:.12em;color:#fff;pointer-events:none}

      #om-sty-layer .sty-panel{background:#111423;border:1.5px solid #ffffff1c;border-radius:18px;padding:15px 17px;display:flex;flex-direction:column;gap:12px;max-height:76vh;overflow-y:auto}
      #om-sty-layer .sty-sec{font:900 10px/1 inherit;letter-spacing:.16em;color:#93a1c2;text-transform:uppercase}
      #om-sty-layer .sty-chips{display:flex;gap:6px;flex-wrap:wrap}
      #om-sty-layer .sty-chip{padding:6px 10px;border-radius:999px;border:1.5px solid #ffffff26;background:#0a0d17;color:#b8c2da;
        font:900 10px/1 inherit;letter-spacing:.09em;cursor:pointer}
      #om-sty-layer .sty-chip.on{border-color:var(--tc,#00E5FF);color:var(--tc,#00E5FF);background:rgba(255,255,255,.1)}
      #om-sty-layer .sty-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px}
      #om-sty-layer .sty-pre{padding:9px 10px;border-radius:11px;border:1.5px solid #ffffff1e;background:#0a0d17;color:#dbe2f5;
        text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:2px}
      #om-sty-layer .sty-pre b{font:900 10.5px/1.1 inherit;letter-spacing:.09em}
      #om-sty-layer .sty-pre small{font:600 9.5px/1.2 inherit;color:#8e9ab8}
      #om-sty-layer .sty-pre.on{border-color:#FFF100;background:rgba(255,241,0,.12);color:#fff;box-shadow:0 0 16px -6px #FFF100}
      #om-sty-layer .sty-pre.on b{color:#FFF100}
    `;
    document.head.appendChild(s);
  }

  let layer = null;
  function close() { if (layer) { layer.remove(); layer = null; } }

  function open({ cardType = 'Lead', songName = '', artist = '', instrument = '', onApply } = {}) {
    ensureStyle();
    close();

    const defaultStyleByType = {
      Wild: 'cosmic',
      Lead: 'punkzine',
      Loop: 'pulsedisc',
      Beat: 'zigzag',
      Bass: 'midnight',
      Fx:   'bauhaus',
    };

    const typeKey = PALETTES[cardType] ? cardType : 'Lead';
    const state = {
      cardType: typeKey,
      style: defaultStyleByType[typeKey] || 'cosmic',
      motif: 'auto',
      instrument,
      seed: hashStr(`${songName}|${artist}|${typeKey}|${Date.now()}`),
    };

    layer = document.createElement('div');
    layer.id = 'om-sty-layer';
    layer.innerHTML = `
      <div class="sty-hd">
        <b>🎨 DROPMIX CARD ART GENERATOR</b>
        <button class="sty-btn cy" id="sty-rand">🎲 NEW VARIATION</button>
        <button class="sty-btn pri" id="sty-apply">✨ USE THIS ART</button>
        <button class="sty-btn" id="sty-close">✕ CLOSE</button>
      </div>
      <div class="sty-main">
        <div class="sty-stage">
          <div class="sty-frame" id="sty-frame" style="--sc:${PALETTES[state.cardType].frame}">
            <canvas id="sty-cvs"></canvas>
            <div class="sty-badge" id="sty-badge">COSMIC RIBBON</div>
          </div>
          <div style="font:700 11.5px/1.3 inherit;color:#93a1c2;text-align:center">100% original crisp vector graphic art · Studied from official DropMix cards · 720×720 HD</div>
        </div>
        <div class="sty-panel">
          <div class="sty-sec">CARD COLOR PALETTE</div>
          <div class="sty-chips" id="sty-types">
            ${['Lead', 'Loop', 'Beat', 'Bass', 'Wild', 'Fx'].map(t => `<button type="button" class="sty-chip${t === state.cardType ? ' on' : ''}" data-ty="${t}" style="--tc:${PALETTES[t].frame}">${t.toUpperCase()}</button>`).join('')}
          </div>
          <div class="sty-sec">OFFICIAL DROPMIX ART ARCHETYPE</div>
          <div class="sty-grid" id="sty-styles">
            ${STYLES.map(p => `<button type="button" class="sty-pre${p.id === state.style ? ' on' : ''}" data-st="${p.id}"><b>${esc(p.name)}</b><small>${esc(p.ref)}</small></button>`).join('')}
          </div>
          <div class="sty-sec">CENTERPIECE GRAPHIC</div>
          <div class="sty-chips" id="sty-motifs">
            ${MOTIFS.map(m => `<button type="button" class="sty-chip${m.id === state.motif ? ' on' : ''}" data-mf="${m.id}">${esc(m.label)}</button>`).join('')}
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
      badge.textContent = `${st ? st.name : 'DROPMIX'} · ${state.cardType.toUpperCase()}`;
      frame.style.setProperty('--sc', (PALETTES[state.cardType] || PALETTES.Lead).frame);
    };

    layer.querySelector('#sty-close').onclick = close;
    layer.querySelector('#sty-rand').onclick = () => {
      state.seed = ((Math.random() * 0xFFFFFFFF) >>> 0) || 42;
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
        layer.querySelectorAll('[data-st]').forEach(x => x.classList.toggle('on', x === btn));
        redraw();
      };
    });
    layer.querySelectorAll('[data-mf]').forEach(btn => {
      btn.onclick = () => {
        state.motif = btn.dataset.mf;
        layer.querySelectorAll('[data-mf]').forEach(x => x.classList.toggle('on', x === btn));
        redraw();
      };
    });

    redraw();
  }

  window.OMArtGenerator = { open, close, generateCardArt, isOpen: () => !!layer };
  window.OMArtStylizer = window.OMArtGenerator;
})();
