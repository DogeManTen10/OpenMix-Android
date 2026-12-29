// OpenMix — Authentic DropMix Card Art Generator (v4 — 7 Pages / 84 Distinct Styles!)
// Studied across all 440 official DropMix cards!
//   Page 1: Landscapes & Architecture (12)    Page 5: Cartoony & Pop Art (12)
//   Page 2: Cosmic & Sci-Fi (12)              Page 6: Psychedelic & Optical (12)
//   Page 3: Music & Studio Objects (12)       Page 7: Abstract & Modernist (12)
//   Page 4: Editorial & Printmaking (12)
(() => {
  const SIZE = 720;
  const R = (window.OMArtRenderers = window.OMArtRenderers || {});

  const PALETTES = {
    Lead: { frame: '#FFF100', deep: '#1F1406', dark: '#4D2B08', mid: '#D98C12', main: '#F8D424', bright: '#FFF27A', accent: '#E82E58', accent2: '#1EC8C8', paper: '#FAF4DF', skyTop: '#2E1E08', skyMid: '#C77A12', skyLow: '#FFE878' },
    Loop: { frame: '#EB0C6D', deep: '#1E0412', dark: '#5C082D', mid: '#C41252', main: '#F2226E', bright: '#FF86B4', accent: '#FFC624', accent2: '#24C8F0', paper: '#FBF0F4', skyTop: '#24051A', skyMid: '#B81658', skyLow: '#FF9A7A' },
    Beat: { frame: '#00BFF3', deep: '#061422', dark: '#0C3559', mid: '#1576B8', main: '#1BBBF0', bright: '#8EEBFF', accent: '#F55B8E', accent2: '#FFE342', paper: '#E8FBF8', skyTop: '#071B30', skyMid: '#136CA8', skyLow: '#9CECF8' },
    Bass: { frame: '#50B048', deep: '#071811', dark: '#103D27', mid: '#238246', main: '#52C44B', bright: '#A8F078', accent: '#FFE638', accent2: '#20D0C8', paper: '#EFFAE2', skyTop: '#0A2218', skyMid: '#1F7A46', skyLow: '#C8F278' },
    Wild: { frame: '#FFFFFF', deep: '#170624', dark: '#480A3E', mid: '#D91C64', main: '#00B8EE', bright: '#FFE438', accent: '#54CC4C', accent2: '#FF7C2E', paper: '#FBF6EA', skyTop: '#1D0936', skyMid: '#B81C68', skyLow: '#FFD858' },
    Fx:   { frame: '#FFFFFF', deep: '#08080C', dark: '#22242E', mid: '#646A7C', main: '#D8DDE8', bright: '#FFFFFF', accent: '#00E5FF', accent2: '#FF2A7A', paper: '#F5F7FC', skyTop: '#0A0B10', skyMid: '#3C404E', skyLow: '#E6EAF4' },
  };

  const PAGES = [
    {
      title: 'LANDSCAPES & ARCHITECTURE',
      items: [
        { id: 'horizon',       cat: 'REALISTIC',  name: 'GOLDEN HORIZON',     desc: 'Misty sunset peaks, pine silhouettes & mirrored lake' },
        { id: 'skyline',       cat: 'REALISTIC',  name: 'VERTIGO SKYLINE',    desc: 'Upward 3-point skyscraper perspective & birds' },
        { id: 'temple',        cat: 'REALISTIC',  name: 'MONOLITH TEMPLE',    desc: 'Lit marble columns, checkered reflection & prism' },
        { id: 'aframe',        cat: 'SILKSCREEN', name: 'MOONLIT A-FRAME',    desc: 'Nordic silkscreen cabin under giant full moon' },
        { id: 'sailboat',      cat: 'PRINT',      name: 'MIDNIGHT SAILBOAT',  desc: 'Tiny sailboat crossing moonlit pine lake' },
        { id: 'desertriver',   cat: 'PAINTERLY',  name: 'TWILIGHT RIVER',     desc: 'Meandering reflective river toward desert sunset' },
        { id: 'bridge',        cat: 'ATMOSPHERE', name: 'AURORA BRIDGE',      desc: 'Silhouetted suspension bridge under glowing aurora' },
        { id: 'village',       cat: 'STORYBOOK',  name: 'MOONLIT VILLAGE',    desc: 'Whimsical glowing gothic rooftops under full moon' },
        { id: 'desertprism',   cat: 'SURREAL',    name: 'MIRROR PRISM',       desc: 'Reflective chrome triangle standing in desert dusk' },
        { id: 'lightbulb',     cat: 'SURREAL',    name: 'BULB TERRARIUM',     desc: 'Glass lightbulb holding a tiny glowing house' },
        { id: 'highway',       cat: 'CINEMATIC',  name: 'TWILIGHT HIGHWAY',   desc: 'Retro coupe cruising into glowing night boulevard' },
        { id: 'metro',         cat: 'ILLUSTRATED',name: 'NEON TRANSIT',       desc: 'Elevated subway train, overpass & lit skyline' },
      ],
    },
    {
      title: 'COSMIC & SCI-FI',
      items: [
        { id: 'megastructure', cat: 'SCI-FI',     name: 'ORBITAL MONOLITH',   desc: 'Ringed spiked megastructure in moody nebula' },
        { id: 'cosmic24k',     cat: 'VECTOR',     name: '24K COSMIC RIBBON',  desc: 'Looping 5-band DropMix ribbon & striped planets' },
        { id: 'synthroad',     cat: 'SYNTHWAVE',  name: 'PYRAMID HIGHWAY',    desc: 'Geometric neon road into constellation sky' },
        { id: 'cloudportal',   cat: 'SURREAL',    name: 'MIRROR PORTAL',      desc: 'Floating chrome chevron frame over cloud sea' },
        { id: 'constellation', cat: 'COSMIC',     name: 'STARLIGHT HANDS',    desc: 'Silhouetted hands weaving glowing constellations' },
        { id: 'neontri',       cat: 'MINIMAL',    name: 'NEBULA TRIANGLE',    desc: 'Glowing minimalist triangle in painted mist' },
        { id: 'glassorb',      cat: 'SURREAL',    name: 'FLOATING SPHERE',    desc: 'Translucent glass orb suspended in light beams' },
        { id: 'rocket',        cat: 'RETRO',      name: 'RETRO ROCKET',       desc: 'Diagonal striped sky with blasting vintage rocket' },
        { id: 'eclipse',       cat: 'DRAMATIC',   name: 'SOLAR ECLIPSE',      desc: 'Blazing corona ring & solar flare silhouette' },
        { id: 'wormhole',      cat: 'SCI-FI',     name: 'WARP WORMHOLE',      desc: 'Glowing geometric hyperdrive portal tunnel' },
        { id: 'lasergrid',     cat: 'CYBER',      name: 'LASER PYRAMID',      desc: 'Neon cyber pyramid & twin moons on laser grid' },
        { id: 'deepsea',       cat: 'SURREAL',    name: 'ABYSSAL GLOW',       desc: 'Bioluminescent deep-sea jellyfish & sonar rings' },
      ],
    },
    {
      title: 'MUSIC & STUDIO OBJECTS',
      items: [
        { id: 'isocassette',   cat: 'ISOMETRIC',  name: 'ISOMETRIC TAPE',     desc: '3D cassette shell with flowing unspooled tape' },
        { id: 'boomwall',      cat: 'DETAILED',   name: 'STEREO WALL',        desc: 'Towering glowing stack of retro boomboxes & VU' },
        { id: 'shattervinyl',  cat: 'COMIC INK',  name: 'SHATTERED VINYL',    desc: 'Exploding B&W comic record with action lines' },
        { id: 'diamonddeck',   cat: 'GRAPHIC',    name: 'DIAMOND TURNTABLE',  desc: 'Isometric turntable on neon diamond with plume' },
        { id: 'reeltoreel',    cat: 'EDITORIAL',  name: 'REEL-TO-REEL',       desc: 'Mid-century wood-paneled vintage tape deck' },
        { id: 'fallingmic',    cat: 'POSTER',     name: 'FALLING MIC',        desc: 'Diagonal studio mic streaking across striped prism' },
        { id: 'micpinwheel',   cat: 'GRAPHIC',    name: 'MIC STARBURST',      desc: 'Radial pinwheel of studio mics & electric spark' },
        { id: 'jukebox',       cat: 'RETRO',      name: 'NEON JUKEBOX',       desc: 'Glowing rainbow-arched vintage jukebox front' },
        { id: 'modular',       cat: 'STUDIO',     name: 'MODULAR PATCHBAY',   desc: 'Synthesizer knobs, patch cables & scope wave' },
        { id: 'drumshock',     cat: 'DYNAMIC',    name: 'BASS SHOCKWAVE',     desc: 'Kick drum & concentric neon sonic blast rings' },
        { id: 'headphones',    cat: 'NEON',       name: 'STUDIO CANS',        desc: 'Oversized DJ headphones with glowing sound halo' },
        { id: 'vinylgalaxy',   cat: 'COSMIC',     name: 'VINYL PLANET',       desc: 'Giant ringed vinyl record orbiting in starfield' },
      ],
    },
    {
      title: 'EDITORIAL & PRINTMAKING',
      items: [
        { id: 'papercut',      cat: '3D PAPER',   name: 'PAPER-CUT OWL',      desc: 'Layered tactile 3D paper reel-to-reel sculpture' },
        { id: 'medallion',     cat: 'HERITAGE',   name: 'VINTAGE MEDALLION',  desc: 'Ornate corner-star frame & winged vinyl crest' },
        { id: 'noir',          cat: 'NOIR',       name: 'PULP NOIR',          desc: 'Chiaroscuro detective shadows & crosshair ring' },
        { id: 'cryingeye',     cat: 'WOODCUT',    name: 'WOODCUT EYE',        desc: 'Engraved ink eye shedding a neon teardrop' },
        { id: 'retrotv',       cat: 'SURREAL',    name: 'STATIC TV EYE',      desc: 'Vintage mid-century TV showing surreal eye' },
        { id: 'tattooheart',   cat: 'FLASH ART',  name: 'TATTOO HEART',       desc: 'Classic engraved heart pierced by golden arrow' },
        { id: 'aztec',         cat: 'CARVED',     name: 'SUNSTONE MANDALA',   desc: 'Intricate carved Aztec ceremonial sun calendar' },
        { id: 'stainedglass',  cat: 'CATHEDRAL',  name: 'STAINED GLASS',      desc: 'Illuminated leaded glass rose window sunburst' },
        { id: 'artdeco',       cat: 'DECO',       name: 'ART DECO SPIRE',     desc: 'Symmetrical golden Gatsby fan rays & steps' },
        { id: 'tarot',         cat: 'LINOCUT',    name: 'TAROT MOON',         desc: 'Hand-carved B&W + gold foil moon & watchtowers' },
        { id: 'ukiyoe',        cat: 'WOODBLOCK',  name: 'GREAT WAVE',         desc: 'Japanese woodblock cresting wave & crimson sun' },
        { id: 'sumie',         cat: 'INK WASH',   name: 'SUMI-E BAMBOO',      desc: 'Zen ink-wash misty peaks, bamboo & red seal' },
      ],
    },
    {
      title: 'CARTOONY & POP ART',
      items: [
        { id: 'rubberhose',    cat: 'CARTOON',    name: 'CARTOON BURST',      desc: 'Playful rubber-hose smiling sun & dancing notes' },
        { id: 'memphis',       cat: '80s POP',    name: 'MEMPHIS CONFETTI',   desc: '80s geometric confetti, squiggles & pop shades' },
        { id: 'punkzine',      cat: 'ZINE',       name: 'PUNK ZINE COLLAGE',  desc: 'Centuries cut-paper blocks, halftones & border' },
        { id: 'sonicbolt',     cat: 'COMIC',      name: 'SONIC BOLT POSTER',  desc: 'Monochrome comic poster with jagged energy rays' },
        { id: 'zigzag',        cat: 'COMIC',      name: 'ELECTRIC ZIGZAG',    desc: 'Diagonal lightning ribbons & bold star emblem' },
        { id: 'pipeworks',     cat: 'VECTOR',     name: 'PIPEWORKS FACTORY',  desc: 'Tangled graphic pipes, valves & pressure gauges' },
        { id: 'comicboom',     cat: 'POP ART',    name: 'COMIC BOOM',         desc: 'Ben-Day polka dots & jagged comic starburst' },
        { id: 'arcadecrt',     cat: 'ARCADE',     name: 'CRT VECTOR GAME',    desc: '80s arcade vector fighter, grid & scanlines' },
        { id: 'neondiner',     cat: 'NEON',       name: 'NEON MARQUEE',       desc: 'Glowing glass neon music sign on brick wall' },
        { id: 'stickerbomb',   cat: 'STREET',     name: 'STICKER BOMB',       desc: 'Layered skate/street art stickers & smileys' },
        { id: 'chrome80s',     cat: 'AIRBRUSH',   name: '80s CHROME',         desc: 'Metallic reflective bevel triangle & lens flares' },
        { id: 'pixelart',      cat: '16-BIT',     name: 'PIXEL SUNSET',       desc: 'Crisp dithered 16-bit sunset skyline & water' },
      ],
    },
    {
      title: 'PSYCHEDELIC & OPTICAL',
      items: [
        { id: 'psychedelic',   cat: 'PSYCH',      name: 'LIQUID RIPPLE',      desc: 'Nested psychedelic contour waves' },
        { id: 'groovymelt',    cat: '70s',        name: 'GROOVY MELT',        desc: '1970s flowing striped rainbow melt arches' },
        { id: 'lavalamp',      cat: 'RETRO',      name: 'LAVA LAMP',          desc: 'Glowing lava wax lamp with wavy neon aura' },
        { id: 'optarget',      cat: 'OP-ART',     name: 'BULLSEYE TARGET',    desc: 'Hypnotic alternating rings & laser needle' },
        { id: 'sacredweb',     cat: 'MYSTIC',     name: 'SACRED FOREST WEB',  desc: 'Glowing geometric web over misty pine woods' },
        { id: 'hypnowarp',     cat: 'OPTICAL',    name: 'HYPNO WARP',         desc: 'Twisting optical-illusion spiral checkerboard' },
        { id: 'kaleidoscope',  cat: 'MANDALA',    name: 'KALEIDOSCOPE',       desc: '12-fold symmetrical stained crystal mandala' },
        { id: 'prismray',      cat: 'OPTICAL',    name: 'PRISM SPECTRUM',     desc: 'White beam splitting into 5 DropMix colors' },
        { id: 'slicedsun',     cat: 'MINIMAL',    name: 'SLICED SUNSET',      desc: 'Twilight disc sliced by vertical light bars' },
        { id: 'liquidchrome',  cat: 'Y2K',        name: 'LIQUID MERCURY',     desc: 'Floating glossy metallic chrome droplets' },
        { id: 'topomap',       cat: 'GRAPHIC',    name: 'TOPO CONTOURS',      desc: 'Glowing neon cartographic elevation map' },
        { id: 'chromarings',   cat: 'KINETIC',    name: 'SONIC INTERFERENCE', desc: 'Overlapping audiophile ripple rings' },
      ],
    },
    {
      title: 'ABSTRACT & MODERNIST',
      items: [
        { id: 'dada',          cat: 'GALLERY',    name: 'SWISS INK COLLAGE',  desc: 'Dada eye, rhythm bars, halftones & barcode' },
        { id: 'bauhaus',       cat: 'FX STYLE',   name: 'BAUHAUS FX GRID',    desc: 'Tilted white perspective grid & bold curves' },
        { id: 'xquilt',        cat: 'OPTICAL',    name: 'X-BEAM QUILT',       desc: 'Intersecting warm graphic crossbeams & orb' },
        { id: 'kandinsky',     cat: 'MODERN',     name: 'KANDINSKY ORBITS',   desc: 'Playful balanced modernist spheres & arcs' },
        { id: 'botanical',     cat: 'FLORAL',     name: 'NEON BOTANICAL',     desc: 'Velvet dark ground with lush geometric blooms' },
        { id: 'midnight',      cat: 'PRINT',      name: 'MIDNIGHT PRINT',     desc: 'Starry ink void, horizon sparkle & duotone star' },
        { id: 'lightstrings',  cat: 'MINIMAL',    name: 'NEON STRINGS',       desc: 'Glowing diagonal light cords on dark silk' },
        { id: 'brutalist',     cat: 'MODERN',     name: 'BRUTALIST SLABS',    desc: 'Stark cantilevered concrete monoliths & orb' },
        { id: 'origami',       cat: 'PAPER',      name: 'ORIGAMI FLIGHT',     desc: 'Faceted folded paper cranes soaring in sky' },
        { id: 'sunarch',       cat: 'BOHO',       name: 'SUNSET ARCH',        desc: 'Clean mid-century modern desert sun archway' },
        { id: 'risowaves',     cat: 'RISOGRAPH',  name: 'RISO TERRAIN',       desc: 'Translucent risograph layered sound waves' },
        { id: 'clouddoor',     cat: 'SURREAL',    name: 'CLOUD PORTAL DOOR',  desc: 'Glowing door in cumulus clouds into deep space' },
      ],
    },
  ];
  const ALL_STYLES = PAGES.flatMap(p => p.items);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function makeRng(seed) {
    let a = (seed >>> 0) || 1337;
    return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function hashStr(s) { let h = 2166136261; const str = String(s || 'OpenMix'); for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function addPrintGrain(ctx, W, H, amount, rng) {
    ctx.save(); const n = Math.floor(amount * 2400);
    for (let i = 0; i < n; i++) { ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.065)'; ctx.fillRect(rng() * W, rng() * H, 1.5 + rng() * 2, 1.5 + rng() * 2); }
    ctx.restore();
  }
  function drawPine(ctx, px, py, ph, col) {
    ctx.fillStyle = col;
    for (let t = 0; t < 4; t++) {
      const y0 = py - ph * (0.25 + t * 0.22), w = ph * (0.36 - t * 0.065);
      ctx.beginPath(); ctx.moveTo(px, y0 - ph * 0.28); ctx.lineTo(px - w, y0); ctx.lineTo(px + w, y0); ctx.closePath(); ctx.fill();
    }
    ctx.fillRect(px - ph * 0.04, py - ph * 0.25, ph * 0.08, ph * 0.28);
  }

  // ==================== PAGE 1: LANDSCAPES & ARCHITECTURE ====================

  R.horizon = (ctx, W, H, pal, rng, grain) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.78);
    sky.addColorStop(0, pal.skyTop); sky.addColorStop(0.45, pal.skyMid); sky.addColorStop(1, pal.skyLow);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    const sunX = W * (0.32 + rng() * 0.36), sunY = H * (0.24 + rng() * 0.14), sunR = 82 + rng() * 38;
    const halo = ctx.createRadialGradient(sunX, sunY, sunR * 0.3, sunX, sunY, sunR * 3);
    halo.addColorStop(0, pal.paper); halo.addColorStop(0.3, pal.bright + '99'); halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo; ctx.fillRect(0, 0, W, H);
    ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
    const lakeY = H * 0.72, rCols = [pal.mid + 'AA', pal.dark + 'DD', pal.deep];
    for (let l = 0; l < 3; l++) {
      const baseY = H * (0.52 + l * 0.09); ctx.beginPath(); ctx.moveTo(0, H);
      for (let i = 0; i <= 8; i++) ctx.lineTo((i / 8) * W, baseY - Math.sin(i * 1.45 + l * 2.1) * (50 - l * 10) - rng() * 45);
      ctx.lineTo(W, H); ctx.closePath(); ctx.fillStyle = rCols[l]; ctx.fill();
    }
    const lk = ctx.createLinearGradient(0, lakeY, 0, H); lk.addColorStop(0, pal.skyMid); lk.addColorStop(1, pal.deep);
    ctx.fillStyle = lk; ctx.fillRect(0, lakeY, W, H - lakeY);
    for (let i = 0; i < 24; i++) {
      const t = i / 24, rw = sunR * 1.3 * (1 - t * 0.65);
      ctx.fillStyle = pal.paper; ctx.globalAlpha = (1 - t * 0.7) * 0.72;
      ctx.fillRect(sunX - rw / 2, lakeY + 8 + t * (H - lakeY - 16), rw, 3.5);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = pal.deep;
    ctx.beginPath(); ctx.moveTo(0, lakeY - 10); ctx.quadraticCurveTo(W * 0.24, lakeY + 20, W * 0.44, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(W, lakeY + 12); ctx.quadraticCurveTo(W * 0.76, lakeY + 35, W * 0.62, H); ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    for (let p = 0; p < 6; p++) drawPine(ctx, W * (0.04 + p * 0.052), lakeY + 26 + p * 12, 48 + rng() * 54, pal.deep);
    for (let p = 0; p < 5; p++) drawPine(ctx, W * (0.76 + p * 0.055), lakeY + 42 + (4 - p) * 10, 44 + rng() * 48, pal.deep);
    grain(ctx, W, H, 0.45, rng);
  };

  R.skyline = (ctx, W, H, pal, rng, grain) => {
    const sky = ctx.createRadialGradient(W * 0.5, H * 0.46, 20, W * 0.5, H * 0.46, W * 0.72);
    sky.addColorStop(0, pal.paper); sky.addColorStop(0.55, pal.bright); sky.addColorStop(1, pal.mid);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    const vx = W * (0.48 + (rng() - 0.5) * 0.14), vy = H * (0.44 + (rng() - 0.5) * 0.14);
    const pt = (a, r) => [vx + Math.cos(a) * r, vy + Math.sin(a) * r];
    const baseRot = rng() * 1.2;
    for (let i = 0; i < 5; i++) {
      const ang = [0.95, 2.1, 3.6, 4.9, 6.0][i] + baseRot, sp = 0.25, rN = W * 0.85, rF = W * (0.14 + rng() * 0.15);
      const nL = pt(ang - sp, rN), nM = pt(ang, rN), nR = pt(ang + sp * 0.78, rN);
      const fL = pt(ang - sp, rF), fM = pt(ang, rF), fR = pt(ang + sp * 0.78, rF);
      ctx.beginPath(); ctx.moveTo(...nL); ctx.lineTo(...fL); ctx.lineTo(...fM); ctx.lineTo(...nM); ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? pal.main : pal.mid; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = pal.deep; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(...nM); ctx.lineTo(...fM); ctx.lineTo(...fR); ctx.lineTo(...nR); ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? pal.dark : pal.deep; ctx.fill(); ctx.stroke();
      for (let r = 0; r < 11; r++) {
        const t0 = Math.pow(r / 11, 1.35), t1 = Math.pow((r + 0.7) / 11, 1.35);
        for (let c = 0; c < 4; c++) {
          const u0 = (c + 0.16) / 4, u1 = (c + 0.84) / 4;
          const bl = (p0, p1, q0, q1, u, t) => [(1 - t) * ((1 - u) * p0[0] + u * q0[0]) + t * ((1 - u) * p1[0] + u * q1[0]), (1 - t) * ((1 - u) * p0[1] + u * q0[1]) + t * ((1 - u) * p1[1] + u * q1[1])];
          ctx.beginPath(); ctx.moveTo(...bl(fL, nL, fM, nM, u0, t0)); ctx.lineTo(...bl(fL, nL, fM, nM, u1, t0));
          ctx.lineTo(...bl(fL, nL, fM, nM, u1, t1)); ctx.lineTo(...bl(fL, nL, fM, nM, u0, t1)); ctx.closePath();
          ctx.fillStyle = rng() > 0.7 ? pal.paper + 'CC' : pal.deep + '66'; ctx.fill();
        }
      }
    }
    grain(ctx, W, H, 0.5, rng);
  };

  R.temple = (ctx, W, H, pal, rng, grain) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.75);
    sky.addColorStop(0, pal.skyTop); sky.addColorStop(0.45, pal.mid); sky.addColorStop(1, pal.paper);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    const hy = H * 0.72, vx = W * 0.5;
    const fl = ctx.createLinearGradient(0, hy, 0, H); fl.addColorStop(0, pal.paper); fl.addColorStop(1, pal.deep);
    ctx.fillStyle = fl; ctx.fillRect(0, hy, W, H - hy);
    ctx.strokeStyle = pal.deep + 'AA'; ctx.lineWidth = 2.5;
    for (let i = -8; i <= 8; i++) { ctx.beginPath(); ctx.moveTo(vx, hy); ctx.lineTo(vx + i * 110, H); ctx.stroke(); }
    for (let r = 1; r <= 7; r++) { const y = hy + Math.pow(r / 7, 1.8) * (H - hy); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    for (const d of [0.18, 0.36, 0.62, 0.92]) {
      const pw = 24 + d * 68, ph = 110 + d * 360, offX = 76 + d * 245, yB = hy + d * 175;
      for (const s of [-1, 1]) {
        const px = vx + s * offX - pw / 2;
        ctx.fillStyle = pal.paper; ctx.fillRect(px, yB - ph, pw, ph);
        ctx.fillStyle = pal.main + '66'; ctx.fillRect(s > 0 ? px : px + pw * 0.68, yB - ph, pw * 0.32, ph);
      }
    }
    ctx.save(); ctx.translate(vx, H * 0.35);
    for (let k = 0; k < 3; k++) {
      ctx.rotate(0.26); ctx.beginPath(); const gr = 92 - k * 22;
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; if (i === 0) ctx.moveTo(Math.cos(a) * gr, Math.sin(a) * gr); else ctx.lineTo(Math.cos(a) * gr, Math.sin(a) * gr); }
      ctx.closePath(); if (k === 0) { ctx.fillStyle = pal.deep; ctx.fill(); }
      ctx.lineWidth = 4; ctx.strokeStyle = k % 2 === 0 ? pal.main : pal.paper; ctx.stroke();
    }
    ctx.restore(); grain(ctx, W, H, 0.5, rng);
  };

  // MOONLIT A-FRAME CABIN (All1 R5C2!)
  R.aframe = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.dark; ctx.fillRect(0, 0, W, H);
    ctx.beginPath(); ctx.arc(W * 0.66, H * 0.30, 128, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
    // Crisp layered jagged silkscreen mountains!
    ctx.beginPath(); ctx.moveTo(0, H * 0.72); ctx.lineTo(W * 0.22, H * 0.34); ctx.lineTo(W * 0.44, H * 0.58);
    ctx.lineTo(W * 0.72, H * 0.28); ctx.lineTo(W, H * 0.68); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath();
    ctx.fillStyle = pal.mid; ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, H * 0.78); ctx.lineTo(W * 0.16, H * 0.52); ctx.lineTo(W * 0.34, H * 0.72);
    ctx.lineTo(W * 0.84, H * 0.50); ctx.lineTo(W, H * 0.76); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath();
    ctx.fillStyle = pal.main; ctx.fill();
    // Pond + glowing white A-frame cabin!
    ctx.fillStyle = pal.deep; ctx.fillRect(0, H * 0.76, W, H * 0.24);
    for (let i = 0; i < 6; i++) drawPine(ctx, 55 + i * 44, H * 0.77, 65 + rng() * 55, pal.deep);
    for (let i = 0; i < 5; i++) drawPine(ctx, W - 45 - i * 44, H * 0.77, 60 + rng() * 50, pal.deep);
    const cx = W * 0.48, cy = H * 0.76;
    ctx.beginPath(); ctx.moveTo(cx, cy - 165); ctx.lineTo(cx - 102, cy); ctx.lineTo(cx + 102, cy); ctx.closePath();
    ctx.fillStyle = pal.paper; ctx.fill();
    // Warm lit cabin windows & chimney smoke
    ctx.fillStyle = pal.deep; ctx.fillRect(cx - 24, cy - 58, 48, 58);
    ctx.fillStyle = pal.bright; ctx.fillRect(cx - 14, cy - 104, 28, 28);
    ctx.fillStyle = pal.paper + '88';
    for (let s = 0; s < 5; s++) { ctx.beginPath(); ctx.arc(cx + 42 + s * 18, cy - 140 - s * 22, 12 + s * 5, 0, Math.PI * 2); ctx.fill(); }
    grain(ctx, W, H, 0.75, rng);
  };

  // MIDNIGHT SAILBOAT (All2 R2C1!)
  R.sailboat = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.mid; ctx.fillRect(0, 0, W, H);
    for (let y = 0; y < H * 0.6; y += 10) { ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(0, y, W, 3); }
    ctx.beginPath(); ctx.arc(W * 0.5, H * 0.48, 215, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
    // Pine islands flanking the moon
    for (let i = 0; i < 7; i++) drawPine(ctx, 30 + i * 32, H * 0.59, 65 + rng() * 75, pal.deep);
    for (let i = 0; i < 7; i++) drawPine(ctx, W - 30 - i * 32, H * 0.59, 65 + rng() * 75, pal.deep);
    // Tiny silhouette sailboat right in front of the giant moon!
    const bx = W * 0.5, by = H * 0.57;
    ctx.fillStyle = pal.deep;
    ctx.beginPath(); ctx.moveTo(bx - 36, by); ctx.lineTo(bx + 36, by); ctx.lineTo(bx + 24, by + 16); ctx.lineTo(bx - 24, by + 16); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(bx - 2, by - 4); ctx.lineTo(bx - 2, by - 88); ctx.lineTo(bx + 36, by - 4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(bx - 8, by - 4); ctx.lineTo(bx - 8, by - 66); ctx.lineTo(bx - 32, by - 4); ctx.closePath(); ctx.fill();
    // Rippled woodblock water reflection bands!
    ctx.fillStyle = pal.dark; ctx.fillRect(0, H * 0.58, W, H * 0.42);
    for (let y = H * 0.60; y < H; y += 16) {
      const w = 120 + rng() * 320;
      ctx.fillStyle = y % 32 === 0 ? pal.main : pal.bright + '88';
      ctx.beginPath(); ctx.roundRect(W * 0.5 - w / 2 + (rng() - 0.5) * 90, y, w, 7, 4); ctx.fill();
    }
    grain(ctx, W, H, 0.7, rng);
  };

  // TWILIGHT DESERT RIVER (All2 R2C3!)
  R.desertriver = (ctx, W, H, pal, rng, grain) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.42);
    sky.addColorStop(0, pal.deep); sky.addColorStop(0.7, pal.mid); sky.addColorStop(1, pal.bright);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H * 0.44);
    ctx.beginPath(); ctx.arc(W * 0.56, H * 0.36, 56, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
    ctx.fillStyle = pal.dark; ctx.fillRect(0, H * 0.38, W, H * 0.62);
    // Meandering golden-lit river winding from horizon into foreground!
    for (let k = 0; k < 2; k++) {
      ctx.beginPath(); ctx.moveTo(W * 0.56, H * 0.38);
      ctx.bezierCurveTo(W * 0.18, H * 0.48, W * 0.88, H * 0.58, W * 0.24, H * 0.72);
      ctx.bezierCurveTo(W * 0.04, H * 0.78, W * 0.82, H * 0.86, W * 0.46, H + 20);
      ctx.lineWidth = k === 0 ? 74 : 42; ctx.strokeStyle = k === 0 ? pal.main : pal.paper; ctx.lineCap = 'round'; ctx.stroke();
    }
    grain(ctx, W, H, 0.6, rng);
  };

  // AURORA SUSPENSION BRIDGE (All3 R6C4!)
  R.bridge = (ctx, W, H, pal, rng, grain) => {
    const sky = ctx.createLinearGradient(0, 0, W, H * 0.78);
    sky.addColorStop(0, pal.deep); sky.addColorStop(0.55, pal.mid); sky.addColorStop(1, pal.bright);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    // Diagonal shooting stars & aurora ribbon!
    ctx.strokeStyle = pal.paper + '88'; ctx.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const x = rng() * W, y = rng() * H * 0.45;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 95, y - 55); ctx.stroke();
    }
    // Iconic silhouetted suspension bridge towers & parabolic cables!
    const roadY = H * 0.72;
    ctx.fillStyle = pal.deep; ctx.fillRect(0, roadY, W, 24);
    for (const [tx, tw, th] of [[W * 0.28, 42, 420], [W * 0.76, 26, 280]]) {
      ctx.fillRect(tx - tw / 2, roadY - th, tw, th + 140);
      ctx.fillRect(tx - tw * 1.4, roadY - th * 0.75, tw * 2.8, 16);
      ctx.fillRect(tx - tw * 1.4, roadY - th * 0.42, tw * 2.8, 16);
    }
    ctx.strokeStyle = pal.deep; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(-20, roadY - 80); ctx.quadraticCurveTo(W * 0.14, roadY - 40, W * 0.28, roadY - 400);
    ctx.quadraticCurveTo(W * 0.52, roadY + 20, W * 0.76, roadY - 265); ctx.quadraticCurveTo(W * 0.90, roadY - 120, W + 20, roadY - 40); ctx.stroke();
    ctx.lineWidth = 2.5;
    for (let x = 24; x < W; x += 26) { ctx.beginPath(); ctx.moveTo(x, roadY); ctx.lineTo(x, roadY - 160 - Math.sin(x * 0.01) * 90); ctx.stroke(); }
    // Water reflections below bridge
    ctx.fillStyle = pal.dark; ctx.fillRect(0, H * 0.80, W, H * 0.20);
    for (let i = 0; i < 16; i++) { ctx.fillStyle = pal.bright + '66'; ctx.fillRect(rng() * W, H * 0.82 + rng() * 110, 35 + rng() * 75, 4); }
    grain(ctx, W, H, 0.45, rng);
  };

  // MOONLIT STORYBOOK VILLAGE (All4 R7C2 & All7 R6C2!)
  R.village = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.deep; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 90; i++) { ctx.fillStyle = pal.paper; ctx.beginPath(); ctx.arc(rng() * W, rng() * H * 0.7, 1 + rng() * 2.2, 0, Math.PI * 2); ctx.fill(); }
    // Giant creamy storybook full moon!
    ctx.beginPath(); ctx.arc(W * 0.5, H * 0.42, 165, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
    // Whimsical silhouetted gabled town houses & spire domes with glowing windows!
    let x = -10;
    while (x < W + 10) {
      const bw = 64 + rng() * 58, bh = 135 + rng() * 175;
      ctx.fillStyle = pal.paper; ctx.strokeStyle = pal.deep; ctx.lineWidth = 5;
      ctx.fillRect(x, H - bh, bw, bh); ctx.strokeRect(x, H - bh, bw, bh);
      // Pointed roof or onion dome
      ctx.beginPath(); ctx.moveTo(x - 6, H - bh); ctx.lineTo(x + bw / 2, H - bh - 54 - rng() * 38); ctx.lineTo(x + bw + 6, H - bh); ctx.closePath();
      ctx.fillStyle = rng() > 0.5 ? pal.mid : pal.main; ctx.fill(); ctx.stroke();
      // Lit windows
      for (let wy = H - bh + 20; wy < H - 24; wy += 32) for (let wx = x + 14; wx < x + bw - 18; wx += 24) {
        ctx.fillStyle = rng() > 0.35 ? pal.deep : pal.bright; ctx.fillRect(wx, wy, 12, 18);
      }
      x += bw - 4;
    }
    grain(ctx, W, H, 0.5, rng);
  };

  // MIRROR PRISM IN DESERT (All4 R6C3!)
  R.desertprism = (ctx, W, H, pal, rng, grain) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.68);
    sky.addColorStop(0, pal.skyTop); sky.addColorStop(0.65, pal.mid); sky.addColorStop(1, pal.accent);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = pal.dark; ctx.fillRect(0, H * 0.66, W, H * 0.34);
    // Iridescent mirrored geometric prism resting in desert dunes!
    const drawFacet = (pts, c1, c2) => {
      const g = ctx.createLinearGradient(pts[0][0], pts[0][1], pts[2][0], pts[2][1]);
      g.addColorStop(0, c1); g.addColorStop(0.5, pal.paper); g.addColorStop(1, c2);
      ctx.beginPath(); ctx.moveTo(...pts[0]); ctx.lineTo(...pts[1]); ctx.lineTo(...pts[2]); ctx.closePath();
      ctx.fillStyle = g; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = pal.deep; ctx.stroke();
    };
    drawFacet([[115, 495], [340, 290], [450, 520]], pal.accent2, pal.deep);
    drawFacet([[340, 290], [625, 225], [450, 520]], pal.main, pal.accent);
    drawFacet([[450, 520], [625, 225], [585, 565]], pal.bright, pal.dark);
    grain(ctx, W, H, 0.5, rng);
  };

  // LIGHTBULB TERRARIUM (All1 R3C5 & All6 R6C6!)
  R.lightbulb = (ctx, W, H, pal, rng, grain) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, pal.bright); sky.addColorStop(0.55, pal.main); sky.addColorStop(1, pal.dark);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = pal.deep; ctx.fillRect(0, H * 0.68, W, H * 0.32);
    // Surreal horizontal glass lightbulb!
    ctx.save(); ctx.translate(W * 0.48, H * 0.56); ctx.rotate(-0.08);
    // Screw metal base on right
    ctx.fillStyle = '#9BA4B5'; ctx.strokeStyle = pal.deep; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.roundRect(145, -52, 96, 104, 14); ctx.fill(); ctx.stroke();
    for (let x = 165; x < 230; x += 18) { ctx.beginPath(); ctx.moveTo(x, -52); ctx.lineTo(x, 52); ctx.stroke(); }
    // Glass globe clipping interior house & meadow!
    const bulb = () => {
      ctx.beginPath(); ctx.arc(-40, 0, 178, 0.4, Math.PI * 2 - 0.4);
      ctx.lineTo(152, -52); ctx.lineTo(152, 52); ctx.closePath();
    };
    ctx.save(); bulb(); ctx.fillStyle = pal.paper + 'DD'; ctx.fill(); ctx.clip();
    // Green meadow & tiny house inside the glass bulb!
    ctx.fillStyle = pal.accent2; ctx.fillRect(-240, 35, 420, 160);
    ctx.fillStyle = pal.paper; ctx.fillRect(-105, -24, 96, 68); ctx.strokeRect(-105, -24, 96, 68);
    ctx.beginPath(); ctx.moveTo(-116, -24); ctx.lineTo(-57, -72); ctx.lineTo(2, -24); ctx.closePath();
    ctx.fillStyle = pal.mid; ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.deep; ctx.fillRect(-70, 8, 22, 36);
    ctx.restore();
    bulb(); ctx.lineWidth = 7; ctx.strokeStyle = '#FFFFFF'; ctx.stroke();
    ctx.lineWidth = 3; ctx.strokeStyle = pal.deep; ctx.stroke();
    ctx.restore(); grain(ctx, W, H, 0.45, rng);
  };

  // TWILIGHT HIGHWAY (All6 R1C7!)
  R.highway = (ctx, W, H, pal, rng, grain) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.55);
    sky.addColorStop(0, pal.deep); sky.addColorStop(1, pal.mid);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    const hy = H * 0.46, vx = W * 0.5;
    // Glowing moon/sun at end of highway
    ctx.beginPath(); ctx.arc(vx, hy - 35, 92, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
    // Perspective asphalt highway & glowing street lamps!
    ctx.fillStyle = '#0D1018'; ctx.fillRect(0, hy, W, H - hy);
    ctx.beginPath(); ctx.moveTo(vx - 40, hy); ctx.lineTo(vx + 40, hy); ctx.lineTo(W + 90, H); ctx.lineTo(-90, H); ctx.closePath();
    ctx.fillStyle = '#181E2C'; ctx.fill();
    // Yellow road center dashes
    ctx.strokeStyle = pal.bright; ctx.lineWidth = 8; ctx.setLineDash([28, 24]);
    ctx.beginPath(); ctx.moveTo(vx, hy + 10); ctx.lineTo(vx, H); ctx.stroke(); ctx.setLineDash([]);
    // Streetlamp posts lining both sides
    for (let k = 1; k <= 4; k++) {
      const t = Math.pow(k / 4, 1.6), y = hy + t * (H - hy - 40);
      for (const s of [-1, 1]) {
        const x = vx + s * (55 + t * 330);
        ctx.strokeStyle = pal.deep; ctx.lineWidth = 5 + t * 5;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 90 - t * 180); ctx.lineTo(x - s * 35, y - 90 - t * 180); ctx.stroke();
        ctx.beginPath(); ctx.arc(x - s * 35, y - 85 - t * 180, 7 + t * 8, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
      }
    }
    // Sleek retro cruiser car silhouette with glowing red taillights!
    ctx.save(); ctx.translate(W * 0.56, H * 0.72);
    ctx.fillStyle = pal.deep; ctx.beginPath(); ctx.roundRect(-145, -36, 290, 72, 16); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-98, -36); ctx.lineTo(-68, -82); ctx.lineTo(68, -82); ctx.lineTo(98, -36); ctx.closePath(); ctx.fill();
    ctx.fillStyle = pal.accent; ctx.fillRect(-130, -14, 52, 18); ctx.fillRect(78, -14, 52, 18);
    ctx.fillStyle = pal.bright; ctx.fillRect(-38, 10, 76, 20);
    ctx.restore(); grain(ctx, W, H, 0.5, rng);
  };

  R.metro = (ctx, W, H, pal, rng, grain) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, pal.skyTop); sky.addColorStop(0.55, pal.skyMid); sky.addColorStop(1, pal.deep);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    for (let bx = -10; bx < W + 20;) {
      const bw = 64 + rng() * 88, bh = 220 + rng() * 240;
      ctx.fillStyle = rng() > 0.5 ? pal.dark : pal.deep; ctx.fillRect(bx, H * 0.65 - bh, bw, bh + 200);
      ctx.strokeStyle = '#05060A'; ctx.lineWidth = 3; ctx.strokeRect(bx, H * 0.65 - bh, bw, bh + 200);
      for (let wy = H * 0.65 - bh + 18; wy < H * 0.58; wy += 26) for (let wx = bx + 12; wx < bx + bw - 14; wx += 22) {
        ctx.fillStyle = rng() > 0.55 ? pal.bright : pal.deep; ctx.fillRect(wx, wy, 12, 16);
      }
      bx += bw - 6;
    }
    const roadY = H * 0.42; ctx.fillStyle = '#2B303E'; ctx.fillRect(0, roadY, W, 38);
    for (let c = 0; c < 3; c++) {
      const cx = 60 + c * 235; ctx.fillStyle = c % 2 === 0 ? pal.bright : pal.accent;
      ctx.beginPath(); ctx.roundRect(cx, roadY - 40, 112, 38, 10); ctx.fill(); ctx.stroke();
    }
    const trainY = H * 0.54, tx = 28, tw = W - 56, th = 162;
    ctx.fillStyle = pal.main; ctx.beginPath(); ctx.roundRect(tx, trainY, tw, th, 16); ctx.fill(); ctx.lineWidth = 5; ctx.stroke();
    ctx.fillStyle = pal.paper; ctx.fillRect(tx + 4, trainY + 96, tw - 8, 22);
    for (let i = 0; i < 5; i++) { ctx.fillStyle = i === 2 ? pal.accent2 : pal.bright; ctx.beginPath(); ctx.roundRect(tx + 28 + i * 124, trainY + 22, 92, 62, 10); ctx.fill(); ctx.stroke(); }
    ctx.fillStyle = '#141B24'; ctx.fillRect(0, trainY + th, W, H);
    ctx.strokeStyle = '#2B3A48'; ctx.lineWidth = 9;
    for (let x = -20; x < W + 40; x += 90) { ctx.beginPath(); ctx.moveTo(x, trainY + th + 12); ctx.lineTo(x + 45, H); ctx.lineTo(x + 90, trainY + th + 12); ctx.stroke(); }
    grain(ctx, W, H, 0.4, rng);
  };

  // ==================== PAGE 2: COSMIC & SCI-FI ====================

  R.megastructure = (ctx, W, H, pal, rng, grain) => {
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.45, 30, W * 0.5, H * 0.5, W * 0.78);
    bg.addColorStop(0, pal.dark); bg.addColorStop(0.6, pal.deep); bg.addColorStop(1, '#040407');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.5, rd = 178;
    ctx.save(); ctx.translate(cx, cy);
    for (let s = 0; s < 14; s++) {
      const a = (s / 14) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(Math.cos(a - 0.06) * rd * 0.92, Math.sin(a - 0.06) * rd * 0.92);
      ctx.lineTo(Math.cos(a) * rd * 1.32, Math.sin(a) * rd * 1.32);
      ctx.lineTo(Math.cos(a + 0.06) * rd * 0.92, Math.sin(a + 0.06) * rd * 0.92); ctx.closePath();
      ctx.fillStyle = pal.deep; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = pal.paper; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(0, 0, rd, 0, Math.PI * 2); ctx.fillStyle = pal.deep; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = pal.paper; ctx.stroke();
    ctx.save(); ctx.clip();
    ctx.strokeStyle = pal.paper; ctx.lineWidth = 2;
    for (let y = -rd; y <= rd; y += 22) { ctx.beginPath(); ctx.ellipse(0, y, rd * 1.1, 18, 0, 0, Math.PI * 2); ctx.stroke(); }
    for (let k = 0; k < 36; k++) { ctx.fillStyle = k % 4 === 0 ? pal.main : pal.accent; ctx.fillRect((rng() - 0.5) * rd * 1.6, (rng() - 0.5) * rd * 1.6, 16 + rng() * 28, 10); }
    ctx.restore();
    ctx.rotate(-0.22); ctx.beginPath(); ctx.ellipse(0, 0, rd * 1.62, rd * 0.36, 0, 0, Math.PI);
    ctx.lineWidth = 14; ctx.strokeStyle = pal.main; ctx.stroke(); ctx.restore();
    grain(ctx, W, H, 0.5, rng);
  };

  R.cosmic24k = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = pal.deep; ctx.fillRect(0, 0, W, H);
    const bands = ['#EC3B2F', '#F99D24', '#F8E72A', '#6EC444', '#18A4E0'];
    for (let i = 0; i < 110; i++) { ctx.fillStyle = pal.bright; ctx.beginPath(); ctx.arc(rng() * W, rng() * H, 1.5 + rng() * 8, 0, Math.PI * 2); ctx.fill(); }
    const rot = -0.62 + (rng() - 0.5) * 0.3;
    const half = (dx, dy, fl) => {
      ctx.save(); ctx.translate(W * 0.5, H * 0.5); ctx.rotate(rot); ctx.translate(dx, dy); if (fl) ctx.scale(-1, -1);
      ctx.shadowColor = 'rgba(0,0,0,0.44)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 12;
      for (let b = 0; b < 5; b++) {
        const rd = 228 - b * 36; ctx.beginPath(); ctx.arc(0, 0, rd, -Math.PI * 0.5, Math.PI * 0.5);
        ctx.lineTo(-150, rd); ctx.arc(-150, 0, rd, Math.PI * 0.5, Math.PI * 1.5); ctx.closePath();
        ctx.fillStyle = bands[b]; ctx.fill(); ctx.shadowColor = 'transparent';
      }
      ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.fillStyle = pal.deep; ctx.fill(); ctx.restore();
    };
    half(-88, 92, true); half(88, -92, false);
    for (const [px, py, pr, c1, c2] of [[270, 100, 48, bands[2], bands[1]], [610, 90, 34, bands[4], bands[3]], [140, 440, 34, bands[4], bands[0]], [500, 540, 46, bands[1], bands[0]]]) {
      ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fillStyle = c1; ctx.fill();
      ctx.save(); ctx.clip(); ctx.fillStyle = c2; for (let y = py - pr; y < py + pr; y += pr * 0.45) ctx.fillRect(px - pr, y, pr * 2, pr * 0.18); ctx.restore();
    }
  };

  // SYNTHWAVE PYRAMID HIGHWAY (All1 R3C6!)
  R.synthroad = (ctx, W, H, pal, rng) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.54);
    sky.addColorStop(0, pal.deep); sky.addColorStop(0.65, pal.mid); sky.addColorStop(1, pal.accent);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    // Constellation star lines overhead!
    const pts = Array.from({ length: 12 }, () => [60 + rng() * (W - 120), 40 + rng() * (H * 0.38)]);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2;
    for (let i = 1; i < pts.length; i++) { ctx.beginPath(); ctx.moveTo(...pts[i - 1]); ctx.lineTo(...pts[i]); ctx.stroke(); }
    for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill(); }
    // Perspective ground + bold white/neon converging pyramid highway!
    const hy = H * 0.52;
    ctx.fillStyle = pal.dark; ctx.fillRect(0, hy, W, H - hy);
    const stripes = [pal.paper, pal.accent2, pal.paper, pal.main, pal.paper];
    for (let i = 0; i < stripes.length; i++) {
      const w0 = (i - 2.5) * 200, w1 = (i - 1.5) * 200;
      ctx.beginPath(); ctx.moveTo(W * 0.5, hy); ctx.lineTo(W * 0.5 + w1, H); ctx.lineTo(W * 0.5 + w0, H); ctx.closePath();
      ctx.fillStyle = stripes[i]; ctx.fill();
    }
  };

  // MIRROR CLOUD PORTAL (All1 R7C5 & All5 R5C3!)
  R.cloudportal = (ctx, W, H, pal, rng, grain) => {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, pal.mid); bg.addColorStop(0.5, pal.paper); bg.addColorStop(1, pal.dark);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // Floating mirrored diamond / nested chevron portal over mist!
    ctx.save(); ctx.translate(W * 0.5, H * 0.52);
    for (let k = 0; k < 3; k++) {
      const s = 265 - k * 56;
      ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s, s * 0.72); ctx.lineTo(-s, s * 0.72); ctx.closePath();
      if (k === 0) { ctx.fillStyle = pal.deep; ctx.fill(); }
      ctx.lineWidth = 18 - k * 3; ctx.strokeStyle = k % 2 === 0 ? pal.paper : pal.bright; ctx.stroke();
    }
    ctx.restore();
    // Misty clouds sweeping across bottom!
    for (let i = 0; i < 14; i++) {
      const g = ctx.createRadialGradient(rng() * W, H * 0.78 + rng() * 140, 10, rng() * W, H * 0.85, 110 + rng() * 90);
      g.addColorStop(0, pal.paper + 'AA'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, H * 0.55, W, H * 0.45);
    }
    grain(ctx, W, H, 0.4, rng);
  };

  // CONSTELLATION STARLIGHT HANDS (All7 R5C3!)
  R.constellation = (ctx, W, H, pal, rng) => {
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.5, 40, W * 0.5, H * 0.5, W * 0.75);
    bg.addColorStop(0, pal.mid); bg.addColorStop(0.55, pal.dark); bg.addColorStop(1, '#07030E');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 120; i++) { ctx.fillStyle = '#FFFFFF'; ctx.globalAlpha = 0.25 + rng() * 0.75; ctx.beginPath(); ctx.arc(rng() * W, rng() * H, 1 + rng() * 2.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    // Glowing constellation web in center!
    const nodes = [[260, 310], [360, 260], [455, 320], [410, 425], [305, 445], [360, 355]];
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3;
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) if ((i + j) % 2 === 1) {
      ctx.beginPath(); ctx.moveTo(...nodes[i]); ctx.lineTo(...nodes[j]); ctx.stroke();
    }
    for (const [x, y] of nodes) { ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill(); }
    // Silhouetted hands reaching from bottom-left & top-right!
    ctx.fillStyle = '#05040A';
    ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(225, 460); ctx.lineTo(295, 510); ctx.lineTo(140, H); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(W, 0); ctx.lineTo(485, 250); ctx.lineTo(420, 195); ctx.lineTo(575, 0); ctx.closePath(); ctx.fill();
  };

  // MINIMAL NEBULA TRIANGLE (All6 R6C7!)
  R.neontri = (ctx, W, H, pal, rng, grain) => {
    const bg = ctx.createLinearGradient(0, 0, W, H); bg.addColorStop(0, pal.dark); bg.addColorStop(0.5, pal.mid); bg.addColorStop(1, pal.deep);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 12; i++) {
      const g = ctx.createRadialGradient(rng() * W, rng() * H, 10, rng() * W, rng() * H, 140 + rng() * 140);
      g.addColorStop(0, pal.accent + '44'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    ctx.save(); ctx.shadowColor = pal.paper; ctx.shadowBlur = 28; ctx.strokeStyle = pal.paper; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(0, H * 0.72); ctx.lineTo(W * 0.24, H * 0.72); ctx.lineTo(W * 0.52, H * 0.24);
    ctx.lineTo(W * 0.80, H * 0.72); ctx.lineTo(W * 0.24, H * 0.72); ctx.stroke(); ctx.restore();
    grain(ctx, W, H, 0.55, rng);
  };

  // FLOATING GLASS SPHERE (All7 R2C4 & All5 R2C4!)
  R.glassorb = (ctx, W, H, pal, rng, grain) => {
    const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, pal.skyTop); bg.addColorStop(0.6, pal.mid); bg.addColorStop(1, pal.paper);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // Diagonal cathedral light beams
    ctx.fillStyle = pal.paper + '33';
    ctx.beginPath(); ctx.moveTo(W * 0.35, 0); ctx.lineTo(W * 0.65, 0); ctx.lineTo(W * 0.92, H); ctx.lineTo(W * 0.08, H); ctx.closePath(); ctx.fill();
    // Glowing translucent glass orb
    const cx = W * 0.5, cy = H * 0.48, rd = 165;
    const og = ctx.createRadialGradient(cx - 50, cy - 50, 14, cx, cy, rd);
    og.addColorStop(0, '#FFFFFF'); og.addColorStop(0.35, pal.bright + 'CC'); og.addColorStop(0.75, pal.dark + 'DD'); og.addColorStop(1, pal.accent);
    ctx.beginPath(); ctx.arc(cx, cy, rd, 0, Math.PI * 2); ctx.fillStyle = og; ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = '#FFFFFFAA'; ctx.stroke();
    grain(ctx, W, H, 0.4, rng);
  };

  // RETRO ROCKET LAUNCH (All2 R4C2!)
  R.rocket = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = pal.mid; ctx.fillRect(0, 0, W, H);
    // Bold diagonal kinetic speed stripes!
    ctx.save(); ctx.rotate(-0.55);
    const cols = [pal.accent, pal.main, pal.bright, pal.accent2, pal.dark];
    for (let i = -8; i < 16; i++) { ctx.fillStyle = cols[Math.abs(i) % cols.length]; ctx.fillRect(-300, i * 62, 1600, 34); }
    ctx.restore();
    // Sleek illustrated retro rocket blasting diagonally!
    ctx.save(); ctx.translate(W * 0.5, H * 0.5); ctx.rotate(-0.55);
    // Exhaust flame plume
    ctx.beginPath(); ctx.moveTo(-125, -44); ctx.lineTo(-340, 0); ctx.lineTo(-125, 44); ctx.closePath();
    ctx.fillStyle = pal.paper; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = pal.deep; ctx.stroke();
    // Tail fins
    ctx.fillStyle = pal.accent;
    ctx.beginPath(); ctx.moveTo(-115, -42); ctx.lineTo(-168, -112); ctx.lineTo(-48, -42); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-115, 42); ctx.lineTo(-168, 112); ctx.lineTo(-48, 42); ctx.closePath(); ctx.fill(); ctx.stroke();
    // Fuselage
    ctx.beginPath(); ctx.moveTo(-125, -48); ctx.lineTo(130, -48); ctx.quadraticCurveTo(245, 0, 130, 48); ctx.lineTo(-125, 48); ctx.closePath();
    ctx.fillStyle = pal.bright; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(46, 0, 28, 0, Math.PI * 2); ctx.fillStyle = pal.accent2; ctx.fill(); ctx.stroke();
    ctx.restore();
  };

  // SOLAR ECLIPSE (Dramatic Corona!)
  R.eclipse = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = '#05050A'; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.5, rd = 175;
    const corona = ctx.createRadialGradient(cx, cy, rd * 0.92, cx, cy, rd * 2.2);
    corona.addColorStop(0, '#FFFFFF'); corona.addColorStop(0.18, pal.bright); corona.addColorStop(0.45, pal.accent + '88'); corona.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = corona; ctx.fillRect(0, 0, W, H);
    // Diamond ring flare!
    const fl = ctx.createRadialGradient(cx + rd * 0.72, cy - rd * 0.68, 4, cx + rd * 0.72, cy - rd * 0.68, 120);
    fl.addColorStop(0, '#FFFFFF'); fl.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = fl; ctx.fillRect(0, 0, W, H);
    ctx.beginPath(); ctx.arc(cx, cy, rd, 0, Math.PI * 2); ctx.fillStyle = '#05050A'; ctx.fill();
    grain(ctx, W, H, 0.35, rng);
  };

  // WARP WORMHOLE (Geometric Hyperdrive!)
  R.wormhole = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = '#06060D'; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.5;
    for (let k = 18; k >= 1; k--) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(k * 0.14);
      const s = Math.pow(k / 18, 1.55) * W * 0.95;
      ctx.strokeStyle = k % 3 === 0 ? pal.main : (k % 3 === 1 ? pal.accent2 : pal.accent);
      ctx.lineWidth = 3 + k * 0.45; ctx.strokeRect(-s / 2, -s / 2, s, s); ctx.restore();
    }
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 120); g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  };

  // LASER CYBER PYRAMID
  R.lasergrid = (ctx, W, H, pal, rng) => {
    const bg = ctx.createLinearGradient(0, 0, 0, H * 0.62); bg.addColorStop(0, '#070414'); bg.addColorStop(1, pal.dark);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const hy = H * 0.60;
    ctx.beginPath(); ctx.arc(W * 0.5, hy - 40, 175, Math.PI, 0); ctx.fillStyle = pal.accent; ctx.fill();
    ctx.fillStyle = '#070414'; for (let y = hy - 140; y < hy; y += 22) ctx.fillRect(0, y, W, 6);
    // Perspective neon grid
    ctx.fillStyle = '#090418'; ctx.fillRect(0, hy, W, H - hy);
    ctx.strokeStyle = pal.accent2; ctx.lineWidth = 3;
    for (let i = -8; i <= 8; i++) { ctx.beginPath(); ctx.moveTo(W * 0.5, hy); ctx.lineTo(W * 0.5 + i * 115, H); ctx.stroke(); }
    for (let r = 1; r <= 7; r++) { const y = hy + Math.pow(r / 7, 1.7) * (H - hy); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    // Glowing cyber pyramid
    ctx.beginPath(); ctx.moveTo(W * 0.5, hy - 220); ctx.lineTo(W * 0.76, hy + 40); ctx.lineTo(W * 0.24, hy + 40); ctx.closePath();
    ctx.fillStyle = pal.deep; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = pal.bright; ctx.stroke();
  };

  // BIOLUMINESCENT DEEP SEA
  R.deepsea = (ctx, W, H, pal, rng) => {
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.35, 30, W * 0.5, H * 0.5, W * 0.78);
    bg.addColorStop(0, pal.mid); bg.addColorStop(0.55, pal.dark); bg.addColorStop(1, '#030812');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // Glowing translucent jellyfish dome & trailing tentacles!
    const cx = W * 0.5, cy = H * 0.36;
    ctx.save(); ctx.shadowColor = pal.bright; ctx.shadowBlur = 32;
    for (let t = -4; t <= 4; t++) {
      ctx.beginPath(); ctx.moveTo(cx + t * 28, cy + 30);
      ctx.bezierCurveTo(cx + t * 44, cy + 160, cx + t * 14, cy + 260, cx + t * 34, H - 30);
      ctx.lineWidth = t % 2 === 0 ? 6 : 3; ctx.strokeStyle = t % 2 === 0 ? pal.bright : pal.accent; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(cx, cy + 28, 165, Math.PI, 0); ctx.quadraticCurveTo(cx, cy + 62, cx - 165, cy + 28); ctx.closePath();
    ctx.fillStyle = pal.bright + 'CC'; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = '#FFFFFF'; ctx.stroke(); ctx.restore();
  };

  // ==================== PAGE 3: MUSIC & STUDIO OBJECTS ====================

  R.isocassette = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.mid; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.5;
    ctx.beginPath(); ctx.arc(cx, cy, 248, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
    ctx.strokeStyle = pal.deep; ctx.lineWidth = 22; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx + 30, cy + 50); ctx.bezierCurveTo(cx + 180, cy + 85, cx + 10, cy + 215, cx + 150, cy + 175);
    ctx.bezierCurveTo(cx + 265, cy + 140, cx + 210, cy + 25, cx + 280, cy + 80); ctx.stroke();
    ctx.strokeStyle = pal.accent2; ctx.lineWidth = 6; ctx.stroke();
    ctx.save(); ctx.translate(cx - 25, cy - 18); ctx.rotate(-0.34);
    ctx.fillStyle = pal.dark; ctx.beginPath(); ctx.roundRect(-195, -82, 390, 220, 18); ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = pal.deep; ctx.stroke();
    const g = ctx.createLinearGradient(-195, -110, 195, 110); g.addColorStop(0, pal.bright); g.addColorStop(0.55, pal.main); g.addColorStop(1, pal.accent);
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-195, -110, 390, 220, 18); ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.paper; ctx.beginPath(); ctx.roundRect(-165, -84, 330, 130, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.mid; ctx.fillRect(-163, -82, 326, 28);
    ctx.fillStyle = pal.deep; ctx.beginPath(); ctx.roundRect(-118, -22, 236, 56, 26); ctx.fill();
    for (const rx of [-66, 66]) { ctx.beginPath(); ctx.arc(rx, 6, 22, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill(); }
    ctx.restore(); grain(ctx, W, H, 0.45, rng);
  };

  // WALL OF BOOMBOXES / STEREO TOWER (All1 R2C3!)
  R.boomwall = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = '#09060A'; ctx.fillRect(0, 0, W, H);
    const decks = [
      { y: 42, h: 120 }, { y: 174, h: 112 }, { y: 298, h: 128 }, { y: 438, h: 112 }, { y: 562, h: 118 },
    ];
    for (let i = 0; i < decks.length; i++) {
      const d = decks[i], x = 92, w = W - 184;
      ctx.fillStyle = pal.dark; ctx.beginPath(); ctx.roundRect(x, d.y, w, d.h, 12); ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = pal.main; ctx.stroke();
      // Speakers on left & right + glowing amber VU meters in center!
      for (const sx of [x + 68, x + w - 68]) {
        ctx.beginPath(); ctx.arc(sx, d.y + d.h / 2, d.h * 0.38, 0, Math.PI * 2); ctx.fillStyle = pal.deep; ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(sx, d.y + d.h / 2, d.h * 0.18, 0, Math.PI * 2); ctx.fillStyle = pal.bright; ctx.fill();
      }
      ctx.fillStyle = pal.deep; ctx.fillRect(x + 148, d.y + 18, w - 296, d.h - 36);
      for (let b = 0; b < 10; b++) {
        const bh = 12 + rng() * (d.h - 54);
        ctx.fillStyle = b % 3 === 0 ? pal.accent : pal.bright;
        ctx.fillRect(x + 162 + b * 22, d.y + d.h - 22 - bh, 14, bh);
      }
    }
  };

  // SHATTERED VINYL BURST (All1 R3C1!)
  R.shattervinyl = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.5;
    // Explosive manga action speedlines!
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 185, cy + Math.sin(a) * 185);
      ctx.lineTo(cx + Math.cos(a) * W, cy + Math.sin(a) * W);
      ctx.lineWidth = i % 3 === 0 ? 9 : 3; ctx.strokeStyle = '#09090D'; ctx.stroke();
    }
    // 4 fractured spinning shards of a vinyl record!
    for (let s = 0; s < 4; s++) {
      const a0 = s * Math.PI * 0.5 + 0.12, a1 = (s + 1) * Math.PI * 0.5 - 0.12, aM = (a0 + a1) * 0.5;
      ctx.save(); ctx.translate(cx + Math.cos(aM) * 28, cy + Math.sin(aM) * 28);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 215, a0, a1); ctx.closePath();
      ctx.fillStyle = '#0A0A0E'; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = '#FFFFFF'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 72, a0, a1); ctx.closePath();
      ctx.fillStyle = pal.main; ctx.fill(); ctx.restore();
    }
  };

  // DIAMOND TURNTABLE (All6 R7C3!)
  R.diamonddeck = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.accent2; ctx.fillRect(0, 0, W, H);
    // Bold glowing neon diamond behind turntable!
    ctx.beginPath(); ctx.moveTo(W * 0.5, 58); ctx.lineTo(W - 62, H * 0.5); ctx.lineTo(W * 0.5, H - 58); ctx.lineTo(62, H * 0.5); ctx.closePath();
    ctx.fillStyle = pal.main; ctx.fill(); ctx.lineWidth = 8; ctx.strokeStyle = pal.paper; ctx.stroke();
    // Sonic plume rising from platter!
    for (let i = 0; i < 8; i++) {
      ctx.beginPath(); ctx.arc(W * 0.5 + (rng() - 0.5) * 90, 230 + i * 24, 34 + rng() * 36, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? pal.dark : pal.accent; ctx.fill();
    }
    // Sleek isometric white/cream turntable deck at bottom!
    ctx.save(); ctx.translate(W * 0.5, H * 0.72);
    ctx.beginPath(); ctx.moveTo(-210, 0); ctx.lineTo(0, -86); ctx.lineTo(210, 0); ctx.lineTo(0, 86); ctx.closePath();
    ctx.fillStyle = pal.paper; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = pal.deep; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(-18, -4, 108, 46, 0, 0, Math.PI * 2); ctx.fillStyle = pal.deep; ctx.fill();
    ctx.beginPath(); ctx.ellipse(-18, -4, 36, 16, 0, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill();
    ctx.restore(); grain(ctx, W, H, 0.4, rng);
  };

  // WOOD-PANEL REEL-TO-REEL (All7 R5C6!)
  R.reeltoreel = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = '#8F5A32'; ctx.fillRect(0, 0, W, H * 0.74);
    ctx.strokeStyle = '#5E381B'; ctx.lineWidth = 4;
    for (let x = 0; x < W; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H * 0.74); ctx.stroke(); }
    ctx.fillStyle = pal.paper; ctx.fillRect(0, H * 0.74, W, H * 0.26);
    // Vintage studio tape recorder machine sitting on table!
    const rx = 148, ry = 230, rw = 424, rh = 345;
    ctx.fillStyle = pal.mid; ctx.beginPath(); ctx.roundRect(rx, ry, rw, rh, 14); ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = pal.deep; ctx.stroke();
    ctx.fillStyle = pal.paper; ctx.fillRect(rx + 24, ry + 185, rw - 48, 125); ctx.strokeRect(rx + 24, ry + 185, rw - 48, 125);
    // Twin tape reels perched on top!
    for (const sx of [rx + 108, rx + rw - 108]) {
      ctx.beginPath(); ctx.arc(sx, ry + 58, 92, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(sx, ry + 58, 66, 0, Math.PI * 2); ctx.fillStyle = pal.deep; ctx.fill();
      ctx.beginPath(); ctx.arc(sx, ry + 58, 22, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill();
    }
    // Dual analog VU meters
    for (const mx of [rx + 60, rx + rw - 160]) {
      ctx.fillStyle = pal.bright; ctx.fillRect(mx, ry + 210, 100, 56); ctx.strokeRect(mx, ry + 210, 100, 56);
      ctx.beginPath(); ctx.moveTo(mx + 50, ry + 266); ctx.lineTo(mx + 74, ry + 220); ctx.lineWidth = 4; ctx.stroke();
    }
    grain(ctx, W, H, 0.6, rng);
  };

  // FALLING MIC ON TRIANGLE (All7 R6C1!)
  R.fallingmic = (ctx, W, H, pal, rng, grain) => {
    ctx.fillStyle = pal.main; ctx.fillRect(0, 0, W, H);
    // Striped triangle backdrop!
    ctx.save(); ctx.beginPath(); ctx.moveTo(W * 0.5, 110); ctx.lineTo(W - 92, H - 110); ctx.lineTo(92, H - 110); ctx.closePath();
    ctx.fillStyle = pal.accent2; ctx.fill(); ctx.clip();
    ctx.strokeStyle = pal.paper; ctx.lineWidth = 5;
    for (let y = 110; y < H; y += 14) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    ctx.restore();
    // Diagonal dynamic falling microphone with motion trails!
    ctx.save(); ctx.translate(W * 0.5, H * 0.54); ctx.rotate(-0.62);
    ctx.strokeStyle = pal.paper; ctx.lineWidth = 6;
    for (const ly of [-52, 0, 52]) { ctx.beginPath(); ctx.moveTo(-210, ly - 140); ctx.lineTo(-40, ly - 140); ctx.stroke(); }
    ctx.fillStyle = pal.accent; ctx.strokeStyle = pal.deep; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.roundRect(-145, -28, 290, 56, 18); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(-165, 0, 54, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill(); ctx.stroke();
    ctx.restore(); grain(ctx, W, H, 0.5, rng);
  };

  // RADIAL MIC PINWHEEL (All7 R6C6 & All5 R5C7!)
  R.micpinwheel = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = pal.mid; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.5;
    for (let i = 0; i < 10; i++) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate((i / 10) * Math.PI * 2);
      ctx.strokeStyle = pal.paper; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -175); ctx.stroke();
      ctx.fillStyle = pal.deep; ctx.beginPath(); ctx.roundRect(-14, -225, 28, 66, 10); ctx.fill();
      ctx.beginPath(); ctx.arc(0, -242, 30, 0, Math.PI * 2); ctx.fillStyle = pal.bright; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = pal.deep; ctx.stroke(); ctx.restore();
    }
    ctx.beginPath(); ctx.arc(cx, cy, 42, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill();
  };

  // NEON JUKEBOX ARCH
  R.jukebox = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = pal.deep; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cols = [pal.accent, pal.bright, pal.main, pal.accent2];
    for (let k = 0; k < 4; k++) {
      const w = 250 - k * 28;
      ctx.beginPath(); ctx.arc(cx, H * 0.44, w, Math.PI, 0); ctx.lineTo(cx + w, H - 30); ctx.lineTo(cx - w, H - 30); ctx.closePath();
      ctx.fillStyle = cols[k]; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = '#09090D'; ctx.stroke();
    }
    // Speaker chrome ribs & song selector tiles
    ctx.fillStyle = pal.deep; ctx.fillRect(cx - 115, H * 0.36, 230, 120);
    for (let y = H * 0.38; y < H * 0.51; y += 22) { ctx.fillStyle = pal.paper; ctx.fillRect(cx - 98, y, 88, 14); ctx.fillRect(cx + 10, y, 88, 14); }
    for (let x = cx - 90; x <= cx + 90; x += 36) { ctx.fillStyle = pal.paper; ctx.fillRect(x - 6, H * 0.56, 12, 260); }
  };

  // MODULAR SYNTH PATCHBAY
  R.modular = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = '#141720'; ctx.fillRect(0, 0, W, H);
    // Crisp module panels, knobs & oscilloscope
    ctx.strokeStyle = '#2E3446'; ctx.lineWidth = 4;
    for (let x = 24; x < W - 24; x += 224) ctx.strokeRect(x, 24, 212, H - 48);
    // Glowing green/cyan oscilloscope
    ctx.fillStyle = '#060B10'; ctx.fillRect(46, 54, 168, 118);
    ctx.strokeStyle = pal.accent2; ctx.lineWidth = 5; ctx.beginPath();
    for (let i = 0; i <= 40; i++) { const x = 54 + i * 3.8, y = 113 + Math.sin(i * 0.45) * 38; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.stroke();
    // Knobs & jack sockets
    const jacks = [];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) {
      const kx = 88 + c * 172, ky = 228 + r * 98;
      ctx.beginPath(); ctx.arc(kx, ky, 26, 0, Math.PI * 2); ctx.fillStyle = pal.deep; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = pal.paper; ctx.stroke();
      const a = rng() * Math.PI * 1.5 + 2.4;
      ctx.beginPath(); ctx.moveTo(kx, ky); ctx.lineTo(kx + Math.cos(a) * 22, ky + Math.sin(a) * 22); ctx.strokeStyle = pal.main; ctx.stroke();
      jacks.push([kx + 56, ky]);
    }
    // Colorful drooping patch cables!
    const cabCols = [pal.main, pal.accent, pal.accent2, pal.bright];
    for (let i = 0; i < 6; i++) {
      const p1 = jacks[Math.floor(rng() * jacks.length)], p2 = jacks[Math.floor(rng() * jacks.length)];
      ctx.beginPath(); ctx.moveTo(...p1); ctx.quadraticCurveTo((p1[0] + p2[0]) / 2, Math.max(p1[1], p2[1]) + 110, ...p2);
      ctx.lineWidth = 10; ctx.strokeStyle = cabCols[i % 4]; ctx.lineCap = 'round'; ctx.stroke();
    }
  };

  // BASS SHOCKWAVE DRUM
  R.drumshock = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = pal.deep; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.5;
    for (let r = 340; r >= 80; r -= 38) {
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.lineWidth = 10; ctx.strokeStyle = r % 76 === 0 ? pal.main : pal.accent; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(cx, cy, 178, 0, Math.PI * 2); ctx.fillStyle = pal.paper; ctx.fill(); ctx.lineWidth = 12; ctx.strokeStyle = pal.deep; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 146, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, 54, 0, Math.PI * 2); ctx.fillStyle = pal.deep; ctx.fill();
  };

  // STUDIO HEADPHONES HALO
  R.headphones = (ctx, W, H, pal, rng) => {
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.5, 40, W * 0.5, H * 0.5, W * 0.72);
    bg.addColorStop(0, pal.main); bg.addColorStop(0.55, pal.dark); bg.addColorStop(1, pal.deep);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.5, cy = H * 0.52;
    ctx.beginPath(); ctx.arc(cx, cy, 210, Math.PI, 0);
    ctx.lineWidth = 36; ctx.strokeStyle = pal.deep; ctx.stroke();
    ctx.lineWidth = 18; ctx.strokeStyle = pal.paper; ctx.stroke();
    for (const s of [-1, 1]) {
      ctx.fillStyle = pal.accent; ctx.strokeStyle = pal.deep; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.roundRect(cx + s * 206 - 42, cy - 20, 84, 185, 34); ctx.fill(); ctx.stroke();
      ctx.fillStyle = pal.paper; ctx.beginPath(); ctx.roundRect(cx + s * 172 - 18, cy - 10, 36, 165, 16); ctx.fill(); ctx.stroke();
    }
  };

  // VINYL PLANET GALAXY
  R.vinylgalaxy = (ctx, W, H, pal, rng) => {
    ctx.fillStyle = '#070612'; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 120; i++) { ctx.fillStyle = i % 3 === 0 ? pal.bright : '#FFFFFF'; ctx.fillRect(rng() * W, rng() * H, 2.5, 2.5); }
    const cx = W * 0.5, cy = H * 0.5;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.32);
    ctx.beginPath(); ctx.ellipse(0, 0, 315, 76, 0, Math.PI, Math.PI * 2); ctx.lineWidth = 22; ctx.strokeStyle = pal.accent2; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 175, 0, Math.PI * 2); ctx.fillStyle = '#11121A'; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = pal.paper; ctx.stroke();
    for (let g = 152; g >= 84; g -= 16) { ctx.beginPath(); ctx.arc(0, 0, g, 0, Math.PI * 2); ctx.lineWidth = 2.5; ctx.strokeStyle = pal.main + '77'; ctx.stroke(); }
    ctx.beginPath(); ctx.arc(0, 0, 62, 0, Math.PI * 2); ctx.fillStyle = pal.main; ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, 0, 315, 76, 0, 0, Math.PI); ctx.lineWidth = 22; ctx.strokeStyle = pal.accent2; ctx.stroke();
    ctx.restore();
  };

  function generateCardArt(canvas, opts) {
    const W = canvas.width = SIZE;
    const H = canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    const pal = PALETTES[opts.cardType] || PALETTES.Lead;
    const rng = makeRng(opts.seed || 1337);
    ctx.clearRect(0, 0, W, H);
    const fn = R[opts.style] || R.horizon;
    fn(ctx, W, H, pal, rng, addPrintGrain);
  }

  const AI_STYLES = [
    { id: 'auto', name: 'AUTO (AI SONG MATCH)', tag: 'SMART', desc: 'Listens to song & picks ideal medium' },
    { id: 'risograph', name: 'RISOGRAPH SCREENPRINT', tag: 'PRINT', desc: 'Flat 3-ink soy riso print on matte paper' },
    { id: 'indie_comic', name: '90s INDIE COMIC INK', tag: 'COMIC', desc: 'Brush pen ink, flat cel & Ben-Day dots' },
    { id: 'linocut', name: 'LINOCUT WOODBLOCK', tag: 'PRINT', desc: 'Hand-carved black relief & gouge texture' },
    { id: 'papercut', name: 'PAPER-CUT DIORAMA', tag: 'CRAFT', desc: 'Layered cut construction-paper collage' },
    { id: 'midcentury', name: '1960s GOUACHE POSTER', tag: 'RETRO', desc: 'Saul Bass / Charley Harper flat gouache' },
    { id: 'ukiyoe', name: 'UKIYO-E WOODBLOCK', tag: 'PRINT', desc: 'Traditional Japanese ink & mineral pigment' },
    { id: 'psychedelic', name: '60s PSYCHEDELIC POSTER', tag: 'RETRO', desc: 'Vintage swirling gig poster screenprint' },
    { id: 'noir_ink', name: 'NEO-NOIR INK', tag: 'COMIC', desc: 'Pitch-black india ink + bold spot color' },
    { id: 'punk_zine', name: 'PUNK ZINE COLLAGE', tag: 'ZINE', desc: 'Ripped xerox photocopy + neon color wash' },
    { id: 'marker_sketch', name: 'MARKER & INK SKETCH', tag: 'HAND', desc: 'Loose Copic marker & fineliner on cream' },
    { id: 'rubberhose', name: '1930s CARTOON CEL', tag: 'TOON', desc: 'Wobbly rubber-hose ink cel animation' },
    { id: 'airbrush_vinyl', name: '70s VINYL SLEEVE', tag: 'RETRO', desc: 'Hand-painted 1978 analog vinyl art' },
    { id: 'bauhaus', name: 'BAUHAUS CONSTRUCTIVIST', tag: 'DESIGN', desc: '1920s avant-garde geometric newsprint' },
    { id: 'stained_glass', name: 'STAINED GLASS FOLK', tag: 'CRAFT', desc: 'Thick black lead lines & jewel mosaic' },
    { id: 'chalk_pastel', name: 'CHALK PASTEL EDITORIAL', tag: 'HAND', desc: 'Dry dusty pastel on dark charcoal paper' },
    { id: 'pixel_16bit', name: '16-BIT PIXEL ART', tag: 'RETRO', desc: 'Crisp 1994 SNES pixels + dithering' },
    { id: 'street_stencil', name: 'STENCIL GRAFFITI', tag: 'STREET', desc: 'Hand-cut spraypaint stencil on concrete' },
    { id: 'tarot_etching', name: 'TAROT ENGRAVING', tag: 'PRINT', desc: 'Antique crosshatched ink wood engraving' },
    { id: 'gouache_surreal', name: 'SURREAL EDITORIAL', tag: 'ART', desc: 'Whimsical matte gouache vinyl metaphor' },
  ];

  function ensureStyle() {
    if (document.getElementById('om-gen-style')) return;
    const s = document.createElement('style');
    s.id = 'om-gen-style';
    s.textContent = `
      #om-sty-layer{position:fixed;inset:0;z-index:9680;background:rgba(4,6,14,.96);color:#fff;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);display:flex;flex-direction:column;backdrop-filter:blur(10px);user-select:none}
      #om-sty-layer .sty-hd{display:flex;align-items:center;gap:8px;padding:10px 16px;background:#101322;border-bottom:1px solid #ffffff1c;flex-wrap:wrap}
      #om-sty-layer .sty-hd b{font:900 14.5px/1 inherit;letter-spacing:.13em;color:#FFF100;margin-right:auto}
      #om-sty-layer .sty-tabs{display:flex;gap:6px;background:#080a12;padding:4px;border-radius:999px;border:1px solid #ffffff20}
      #om-sty-layer .sty-tab{padding:7px 13px;border-radius:999px;border:0;background:transparent;color:#9eb0d8;font:900 10.5px/1 inherit;letter-spacing:.1em;cursor:pointer}
      #om-sty-layer .sty-tab.on{background:linear-gradient(120deg,#00E5FF,#39FF9E);color:#04060d}
      #om-sty-layer .sty-btn{padding:8px 13px;border-radius:999px;border:1.5px solid #ffffff38;background:#1a1e30;color:#fff;
        font:900 10.5px/1 inherit;letter-spacing:.1em;cursor:pointer;white-space:nowrap}
      #om-sty-layer .sty-btn:disabled{opacity:.48;cursor:not-allowed}
      #om-sty-layer .sty-btn:active{transform:scale(.95)}
      #om-sty-layer .sty-btn.pri{background:linear-gradient(120deg,#FFF100,#EB0C6D,#00BFF3);color:#05060b;border:0;box-shadow:0 6px 24px rgba(235,12,109,.35)}
      #om-sty-layer .sty-btn.cy{border-color:#00E5FF;color:#00E5FF;background:rgba(0,229,255,.14)}
      #om-sty-layer .sty-btn.ai-go{width:100%;padding:12px 16px;font-size:12px;background:linear-gradient(120deg,#00E5FF,#39FF9E);color:#050810;border:0;box-shadow:0 8px 26px rgba(0,229,255,.32)}

      #om-sty-layer .sty-main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(220px,1fr) minmax(320px,560px);gap:16px;padding:12px 18px;overflow:auto;align-items:center}
      @media (max-width:640px){#om-sty-layer .sty-main{grid-template-columns:1fr;padding:10px;gap:12px;align-items:start}}
      @media (max-width:900px) and (min-height:600px){
        #om-sty-layer .sty-main{grid-template-columns:1fr;padding:10px 14px;gap:10px;align-items:start}
        #om-sty-layer .sty-frame{width:min(310px,38vh,74vw)!important}
      }
      @media (max-height:540px){
        #om-sty-layer .sty-hd{padding:5px 10px;gap:5px}
        #om-sty-layer .sty-hd b{font-size:12px}
        #om-sty-layer .sty-tab{padding:5px 9px;font-size:9.2px}
        #om-sty-layer .sty-btn{padding:6px 10px;font-size:9.5px}
        #om-sty-layer .sty-btn.ai-go{padding:9px 12px;font-size:10.5px}
        #om-sty-layer .sty-main{grid-template-columns:minmax(160px,33vw) 1fr;padding:7px 10px;gap:10px;overflow:hidden;align-items:stretch}
        #om-sty-layer .sty-stage{gap:5px;justify-content:center}
        #om-sty-layer .sty-frame{width:min(220px,56vh,31vw)!important;border-radius:12px}
        #om-sty-layer .sty-heard{width:min(240px,32vw);padding:5px 8px;font-size:9px;max-height:76px;overflow:auto}
        #om-sty-layer #sty-subcap{display:none}
        #om-sty-layer .sty-panel{max-height:100%;overflow-y:auto;padding:8px 10px;gap:6px;border-radius:14px}
        #om-sty-layer .sty-chip{padding:4px 8px;font-size:9px}
        #om-sty-layer .sty-aud{padding:5px 8px;font-size:9.5px}
        #om-sty-layer .sty-in{padding:6px 8px;font-size:10.5px}
        #om-sty-layer .sty-pgr{padding:4px 8px}
        #om-sty-layer .sty-pgr b{font-size:9.5px}
        #om-sty-layer .sty-pgb{padding:4px 9px;font-size:9px}
        #om-sty-layer .sty-pre{padding:5px 7px}
        #om-sty-layer .sty-pre b{font-size:9px}
        #om-sty-layer .sty-pre small{font-size:8px}
      }
      #om-sty-layer .sty-stage{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px}
      #om-sty-layer .sty-frame{position:relative;width:min(450px,78vw,56vh);aspect-ratio:1/1;border-radius:18px;overflow:hidden;
        border:3px solid var(--sc,#FFF100);box-shadow:0 24px 64px rgba(0,0,0,.9),0 0 36px -10px var(--sc,#FFF100);background:#0a0b12}
      #om-sty-layer .sty-frame canvas{width:100%;height:100%;display:block}
      #om-sty-layer .sty-badge{position:absolute;top:10px;left:10px;padding:5px 11px;border-radius:999px;background:rgba(6,8,14,.86);
        border:1px solid #ffffff33;font:900 10px/1 inherit;letter-spacing:.12em;color:#fff;pointer-events:none;max-width:calc(100% - 24px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #om-sty-layer .sty-spin{position:absolute;inset:0;background:rgba(5,7,14,.84);display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:18px;text-align:center}
      #om-sty-layer .sty-spin.on{display:flex}
      #om-sty-layer .sty-spin b{font:900 13px/1.2 inherit;letter-spacing:.14em;color:#00E5FF}
      #om-sty-layer .sty-spin small{font:700 11px/1.35 inherit;color:#b8c4e0;max-width:300px}
      #om-sty-layer .sty-heard{width:min(450px,84vw);background:#0d1120;border:1px solid #00E5FF44;border-radius:12px;padding:9px 12px;font:700 10.5px/1.4 inherit;color:#c5d3f0;display:none}
      #om-sty-layer .sty-heard.on{display:block}
      #om-sty-layer .sty-heard b{color:#39FF9E;letter-spacing:.1em;display:block;margin-bottom:2px}
      #om-sty-layer .sty-heard i{color:#FFF100;font-style:normal}

      #om-sty-layer .sty-panel{background:#111423;border:1.5px solid #ffffff1c;border-radius:18px;padding:13px 15px;display:flex;flex-direction:column;gap:9px}
      #om-sty-layer .sty-sec{font:900 10px/1 inherit;letter-spacing:.16em;color:#93a1c2;text-transform:uppercase;display:flex;justify-content:space-between;align-items:center;gap:8px}
      #om-sty-layer .sty-chips{display:flex;gap:6px;flex-wrap:wrap}
      #om-sty-layer .sty-chip{padding:5px 10px;border-radius:999px;border:1.5px solid #ffffff26;background:#0a0d17;color:#b8c2da;
        font:900 10px/1 inherit;letter-spacing:.09em;cursor:pointer}
      #om-sty-layer .sty-chip.on{border-color:var(--tc,#00E5FF);color:var(--tc,#00E5FF);background:rgba(255,255,255,.1)}

      #om-sty-layer .sty-aud{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:12px;background:#090c16;border:1px solid #00E5FF38;font:700 10.5px/1.25 inherit;color:#cfe0ff}
      #om-sty-layer .sty-aud span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-sty-layer .sty-in{width:100%;padding:8px 11px;border-radius:10px;border:1.5px solid #ffffff24;background:#080b14;color:#fff;font:700 11.5px/1.2 inherit;outline:none;box-sizing:border-box}
      #om-sty-layer .sty-in:focus{border-color:#00E5FF}

      #om-sty-layer .sty-pgr{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:12px;background:#0a0d17;border:1px solid #ffffff1a}
      #om-sty-layer .sty-pgr b{font:900 11px/1 inherit;letter-spacing:.12em;color:#00E5FF;text-align:center;flex:1}
      #om-sty-layer .sty-pgb{padding:6px 12px;border-radius:999px;border:1.5px solid #ffffff33;background:#161b2d;color:#fff;font:900 10px/1 inherit;letter-spacing:.1em;cursor:pointer}
      #om-sty-layer .sty-pgb:active{transform:scale(.94)}
      #om-sty-layer .sty-dots{display:flex;justify-content:center;gap:6px}
      #om-sty-layer .sty-dot{width:8px;height:8px;border-radius:50%;background:#ffffff30;cursor:pointer;transition:transform .15s,background .15s}
      #om-sty-layer .sty-dot.on{background:#FFF100;transform:scale(1.3)}

      #om-sty-layer .sty-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
      #om-sty-layer .sty-pre{padding:6.5px 9px;border-radius:10px;border:1.5px solid #ffffff1c;background:#0a0d17;color:#dbe2f5;
        text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:2px}
      #om-sty-layer .sty-pre b{font:900 9.8px/1.1 inherit;letter-spacing:.07em}
      #om-sty-layer .sty-pre small{font:600 8.5px/1.15 inherit;color:#8e9ab8}
      #om-sty-layer .sty-pre .tag{font:900 7.6px/1 inherit;letter-spacing:.12em;color:#00E5FF}
      #om-sty-layer .sty-pre.on{border-color:#FFF100;background:rgba(255,241,0,.12);color:#fff;box-shadow:0 0 14px -6px #FFF100}
      #om-sty-layer .sty-pre.on b{color:#FFF100}
    `;
    document.head.appendChild(s);
  }

  let layer = null;
  function close() { if (layer) { layer.remove(); layer = null; } }

  function open({ cardType = 'Lead', songName = '', artist = '', instrument = '', cid = '', audioFile = '', audioLabel = '', getAudioBase64 = null, onApply } = {}) {
    ensureStyle();
    close();

    const typeKey = PALETTES[cardType] ? cardType : 'Lead';
    const seed0 = hashStr(`${songName}|${artist}|${typeKey}|${Date.now()}`);
    const initIdx = seed0 % ALL_STYLES.length;
    const state = {
      mode: 'ai', // 'ai' | 'vector'
      cardType: typeKey,
      page: Math.floor(initIdx / 12),
      style: ALL_STYLES[initIdx].id,
      aiPage: 0,
      aiStyle: 'auto',
      aiHint: '',
      seed: seed0,
      pickedAudioBase64: '',
      pickedAudioName: audioLabel || (audioFile ? `Audio: ${audioFile}` : ''),
      aiDataUrl: '',
      aiStatus: { available: false, ready: false, loading: false, gpu: '', stage: 'checking' },
    };

    layer = document.createElement('div');
    layer.id = 'om-sty-layer';
    layer.innerHTML = `
      <div class="sty-hd">
        <b>🎨 DROPMIX ART GENERATOR</b>
        <div class="sty-tabs">
          <button type="button" class="sty-tab on" data-md="ai">🎧 AI AUDIO ART</button>
          <button type="button" class="sty-tab" data-md="vector">⚡ INSTANT (84)</button>
        </div>
        <button class="sty-btn pri" id="sty-apply">✓ USE ART</button>
        <button class="sty-btn" id="sty-close">✕ CLOSE</button>
      </div>
      <div class="sty-main">
        <div class="sty-stage">
          <div class="sty-frame" id="sty-frame" style="--sc:${PALETTES[state.cardType].frame}">
            <canvas id="sty-cvs"></canvas>
            <div class="sty-badge" id="sty-badge">DROPMIX</div>
            <div class="sty-spin" id="sty-spin">
              <b id="sty-spin-ttl">🎧 LISTENING TO SONG & PAINTING…</b>
              <small id="sty-spin-sub">Analyzing lyrics, BPM, key, bass & mood on RTX 4090…</small>
            </div>
          </div>
          <div class="sty-heard" id="sty-heard"></div>
          <div id="sty-subcap" style="font:700 10.5px/1.3 inherit;color:#93a1c2;text-align:center">Listens to your custom song & paints authentic non-AI DropMix artwork locally on your RTX 4090</div>
        </div>
        <div class="sty-panel">
          <div class="sty-sec"><span>CARD COLOR PALETTE</span><span id="sty-gpu-pill" style="color:#39FF9E">CHECKING RTX AI…</span></div>
          <div class="sty-chips" id="sty-types">
            ${['Lead', 'Loop', 'Beat', 'Bass', 'Wild', 'Fx'].map(t => `<button type="button" class="sty-chip${t === state.cardType ? ' on' : ''}" data-ty="${t}" style="--tc:${PALETTES[t].frame}">${t.toUpperCase()}</button>`).join('')}
          </div>

          <div id="sty-ai-box" style="display:flex;flex-direction:column;gap:8px">
            <div class="sty-aud">
              <span id="sty-aud-lbl">🎵 ${esc(state.pickedAudioName || 'No audio attached yet (optional: pick a song file)')}</span>
              <button type="button" class="sty-pgb" id="sty-pick-aud">📂 PICK SONG</button>
              <input type="file" id="sty-aud-in" accept="audio/*" style="display:none">
            </div>
            <input class="sty-in" id="sty-hint" placeholder="Optional visual idea (leave blank so AI invents from the song)…">
            <div class="sty-pgr">
              <button type="button" class="sty-pgb" id="sty-ai-prev">◀ PREV</button>
              <b id="sty-ai-pgttl">HUMAN ART MEDIUMS · 1 / 2</b>
              <button type="button" class="sty-pgb" id="sty-ai-next">NEXT ▶</button>
            </div>
            <div class="sty-grid" id="sty-ai-styles"></div>
            <div style="display:flex;gap:8px">
              <button type="button" class="sty-btn ai-go" id="sty-ai-gen">🎧 LISTEN & GENERATE AI ART</button>
              <button type="button" class="sty-btn cy" id="sty-ai-reroll" title="New random variation">🎲</button>
            </div>
          </div>

          <div id="sty-vec-box" style="display:none;flex-direction:column;gap:8px">
            <div style="display:flex;gap:6px">
              <button type="button" class="sty-btn cy" id="sty-surp" style="flex:1">✨ SURPRISE (84)</button>
              <button type="button" class="sty-btn" id="sty-rand" style="flex:1">🎲 REMIX SEED</button>
            </div>
            <div class="sty-pgr">
              <button type="button" class="sty-pgb" id="sty-prev">◀ PREV</button>
              <b id="sty-pgttl">PAGE 1 / 7</b>
              <button type="button" class="sty-pgb" id="sty-next">NEXT ▶</button>
            </div>
            <div class="sty-dots" id="sty-dots">${PAGES.map((_, i) => `<span class="sty-dot${i === state.page ? ' on' : ''}" data-pg="${i}"></span>`).join('')}</div>
            <div class="sty-grid" id="sty-styles"></div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(layer);

    const cvs = layer.querySelector('#sty-cvs');
    const badge = layer.querySelector('#sty-badge');
    const frame = layer.querySelector('#sty-frame');
    const gridEl = layer.querySelector('#sty-styles');
    const pgTtl = layer.querySelector('#sty-pgttl');
    const aiGridEl = layer.querySelector('#sty-ai-styles');
    const aiPgTtl = layer.querySelector('#sty-ai-pgttl');
    const spinEl = layer.querySelector('#sty-spin');
    const spinTtl = layer.querySelector('#sty-spin-ttl');
    const spinSub = layer.querySelector('#sty-spin-sub');
    const heardEl = layer.querySelector('#sty-heard');
    const gpuPill = layer.querySelector('#sty-gpu-pill');
    const aiBox = layer.querySelector('#sty-ai-box');
    const vecBox = layer.querySelector('#sty-vec-box');
    const aiGenBtn = layer.querySelector('#sty-ai-gen');

    const drawDataUrlToCanvas = url => new Promise(resolve => {
      const im = new Image();
      im.onload = () => {
        cvs.width = SIZE; cvs.height = SIZE;
        cvs.getContext('2d').drawImage(im, 0, 0, SIZE, SIZE);
        resolve(true);
      };
      im.onerror = () => resolve(false);
      im.src = url;
    });

    const renderAiGrid = () => {
      const slice = AI_STYLES.slice(state.aiPage * 10, state.aiPage * 10 + 10);
      aiPgTtl.textContent = `HUMAN ART MEDIUMS · ${state.aiPage + 1} / 2`;
      aiGridEl.innerHTML = slice.map(p => `<button type="button" class="sty-pre${p.id === state.aiStyle ? ' on' : ''}" data-aist="${p.id}"><span class="tag">${esc(p.tag)}</span><b>${esc(p.name)}</b><small>${esc(p.desc)}</small></button>`).join('');
      aiGridEl.querySelectorAll('[data-aist]').forEach(btn => {
        btn.onclick = () => {
          state.aiStyle = btn.dataset.aist;
          aiGridEl.querySelectorAll('[data-aist]').forEach(x => x.classList.toggle('on', x.dataset.aist === state.aiStyle));
        };
      });
    };

    const renderVecGrid = () => {
      const pg = PAGES[state.page];
      pgTtl.textContent = `${state.page + 1}/${PAGES.length} · ${pg.title}`;
      layer.querySelectorAll('[data-pg]').forEach(d => d.classList.toggle('on', Number(d.dataset.pg) === state.page));
      gridEl.innerHTML = pg.items.map(p => `<button type="button" class="sty-pre${p.id === state.style ? ' on' : ''}" data-st="${p.id}"><span class="tag">${esc(p.cat)}</span><b>${esc(p.name)}</b><small>${esc(p.desc)}</small></button>`).join('');
      gridEl.querySelectorAll('[data-st]').forEach(btn => {
        btn.onclick = () => { state.style = btn.dataset.st; state.aiDataUrl = ''; redrawVector(); };
      });
    };

    const redrawVector = () => {
      generateCardArt(cvs, state);
      const st = ALL_STYLES.find(x => x.id === state.style);
      badge.textContent = `${st ? `${st.cat} · ${st.name}` : 'DROPMIX'} · ${state.cardType.toUpperCase()}`;
      frame.style.setProperty('--sc', (PALETTES[state.cardType] || PALETTES.Lead).frame);
      gridEl.querySelectorAll('[data-st]').forEach(x => x.classList.toggle('on', x.dataset.st === state.style));
    };

    const switchMode = md => {
      state.mode = md;
      layer.querySelectorAll('[data-md]').forEach(b => b.classList.toggle('on', b.dataset.md === md));
      aiBox.style.display = md === 'ai' ? 'flex' : 'none';
      vecBox.style.display = md === 'vector' ? 'flex' : 'none';
      if (md === 'vector') {
        heardEl.classList.remove('on');
        redrawVector();
      } else if (state.aiDataUrl) {
        drawDataUrlToCanvas(state.aiDataUrl);
      }
    };

    async function pollAiStatus(triggerWarmup) {
      try {
        const st = await fetch('/api/ai/art/status').then(r => r.json());
        if (!layer) return;
        state.aiStatus = st;
        if (!st.available) {
          gpuPill.style.color = '#ff8090';
          gpuPill.textContent = st.stage === 'pc_offline' ? 'PC OFFLINE (USE INSTANT)' : 'RTX AI OFFLINE';
          aiGenBtn.textContent = '⚠ PC RTX AI OFFLINE';
        } else if (st.ready) {
          gpuPill.style.color = '#39FF9E';
          gpuPill.textContent = `⚡ ${(st.gpu || 'RTX GPU').replace(/^NVIDIA GeForce\s+/i, '')} READY`;
          aiGenBtn.textContent = '🎧 LISTEN & GENERATE AI ART';
        } else {
          gpuPill.style.color = '#FFF100';
          gpuPill.textContent = st.loading ? '⏳ LOADING SDXL ON GPU…' : '⚡ RTX AI READY (WILL WAKE)';
          aiGenBtn.textContent = '🎧 LISTEN & GENERATE AI ART';
          if (triggerWarmup) (window.OMPost ? window.OMPost('/api/ai/art/warmup', {}) : fetch('/api/ai/art/warmup', { method: 'POST' })).catch(() => {});
        }
      } catch {
        if (!layer) return;
        gpuPill.style.color = '#ff8090';
        gpuPill.textContent = 'AI SERVER UNREACHABLE';
      }
    }

    async function runAiGenerate(newSeed) {
      if (newSeed) state.seed = ((Math.random() * 0x7FFFFFFF) >>> 0) || 42;
      state.aiHint = (layer.querySelector('#sty-hint').value || '').trim();
      aiGenBtn.disabled = true;
      spinTtl.textContent = state.pickedAudioBase64 || audioFile || getAudioBase64 ? '🎧 LISTENING TO YOUR SONG & PAINTING…' : '🎨 PAINTING OFFICIAL DROPMIX ART…';
      spinSub.textContent = state.aiStatus.ready
        ? 'Transcribing lyrics, analyzing BPM/bass/mood & rendering on RTX 4090 (~3s)…'
        : 'First-time model load on RTX 4090 — once loaded, each card takes ~3s!';
      spinEl.classList.add('on');
      try {
        let audB64 = state.pickedAudioBase64 || '';
        if (!audB64 && typeof getAudioBase64 === 'function') {
          try { audB64 = getAudioBase64() || ''; } catch {}
        }
        const payload = {
          songName,
          artist,
          cardType: state.cardType,
          instrument,
          cid,
          style: state.aiStyle,
          hint: state.aiHint,
          seed: state.seed,
          audioBase64: audB64 || null,
          audioFile: audB64 ? null : (audioFile || null),
        };
        const resp = await (window.OMPost
          ? window.OMPost('/api/ai/art/generate', payload)
          : fetch('/api/ai/art/generate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            }));
        const rawTxt = await resp.text();
        let data = null;
        try { data = JSON.parse(rawTxt); } catch {}
        if (!layer) return;
        if (!resp.ok || !data || !data.ok || !data.imageBase64) {
          const msg = (data && data.error) || (rawTxt && rawTxt.slice(0, 140)) || `AI generation failed (HTTP ${resp.status})`;
          heardEl.innerHTML = `<b style="color:#ff6b80">⚠ AI GENERATION ERROR</b><div>${esc(msg)}</div>`;
          heardEl.classList.add('on');
          window.OMToast?.(msg);
          return;
        }
        state.aiDataUrl = data.imageBase64;
        await drawDataUrlToCanvas(data.imageBase64);
        badge.textContent = `AI · ${data.styleName || 'DROPMIX'} · ${state.cardType.toUpperCase()} (${data.seconds || '?'}s)`;
        frame.style.setProperty('--sc', (PALETTES[state.cardType] || PALETTES.Lead).frame);
        const a = data.audio;
        heardEl.innerHTML =
          (a ? `<b>🎧 HEARD IN YOUR SONG · ${esc(a.summary || '')}</b>` : (data.audioError ? `<b style="color:#ffaa44">⚠ AUDIO NOTE: ${esc(data.audioError)}</b>` : `<b>🎨 AI ART DIRECTOR BRIEF</b>`))
          + (a && a.lyrics ? `<div>Vocals: <i>"${esc(a.lyrics.slice(0, 120))}"</i></div>` : '')
          + `<div>Scene: ${esc(data.subject || '')} · Style: <i>${esc(data.styleName || '')}</i></div>`;
        heardEl.classList.add('on');
        pollAiStatus(false);
      } catch (err) {
        const msg = (err && err.message) ? `AI error: ${err.message}` : 'AI generation error — check PC AI engine';
        if (layer) {
          heardEl.innerHTML = `<b style="color:#ff6b80">⚠ AI CONNECTION ERROR</b><div>${esc(msg)}</div>`;
          heardEl.classList.add('on');
        }
        window.OMToast?.(msg);
      } finally {
        if (layer) {
          spinEl.classList.remove('on');
          aiGenBtn.disabled = false;
        }
      }
    }

    layer.querySelector('#sty-close').onclick = close;
    layer.querySelectorAll('[data-md]').forEach(b => { b.onclick = () => switchMode(b.dataset.md); });
    layer.querySelector('#sty-ai-prev').onclick = () => { state.aiPage = (state.aiPage + 1) % 2; renderAiGrid(); };
    layer.querySelector('#sty-ai-next').onclick = () => { state.aiPage = (state.aiPage + 1) % 2; renderAiGrid(); };
    layer.querySelector('#sty-ai-gen').onclick = () => runAiGenerate(false);
    layer.querySelector('#sty-ai-reroll').onclick = () => runAiGenerate(true);

    const audIn = layer.querySelector('#sty-aud-in');
    layer.querySelector('#sty-pick-aud').onclick = () => audIn.click();
    audIn.onchange = () => {
      const f = audIn.files && audIn.files[0];
      if (!f) return;
      if (f.size > 20 * 1024 * 1024) { window.OMToast?.('PICK AN AUDIO CLIP UNDER 20 MB'); return; }
      const rd = new FileReader();
      rd.onload = () => {
        state.pickedAudioBase64 = String(rd.result || '');
        state.pickedAudioName = f.name;
        layer.querySelector('#sty-aud-lbl').textContent = `🎵 Listening to: ${f.name}`;
      };
      rd.readAsDataURL(f);
    };

    layer.querySelector('#sty-prev').onclick = () => { state.page = (state.page + PAGES.length - 1) % PAGES.length; renderVecGrid(); };
    layer.querySelector('#sty-next').onclick = () => { state.page = (state.page + 1) % PAGES.length; renderVecGrid(); };
    // Swipe left/right on style grids to flip pages cleanly!
    const bindSwipe = (el, onPrev, onNext) => {
      let sx = null, sy = null;
      el.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; }, { passive: true });
      el.addEventListener('pointerup', e => {
        if (sx == null) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        sx = sy = null;
        if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          if (dx < 0) onNext(); else onPrev();
        }
      }, { passive: true });
    };
    bindSwipe(gridEl, () => { state.page = (state.page + PAGES.length - 1) % PAGES.length; renderVecGrid(); }, () => { state.page = (state.page + 1) % PAGES.length; renderVecGrid(); });
    bindSwipe(aiGridEl, () => { state.aiPage = (state.aiPage + 1) % 2; renderAiGrid(); }, () => { state.aiPage = (state.aiPage + 1) % 2; renderAiGrid(); });
    layer.querySelectorAll('[data-pg]').forEach(dot => { dot.onclick = () => { state.page = Number(dot.dataset.pg); renderVecGrid(); }; });
    layer.querySelector('#sty-rand').onclick = () => { state.seed = ((Math.random() * 0xFFFFFFFF) >>> 0) || 42; redrawVector(); };
    layer.querySelector('#sty-surp').onclick = () => {
      const idx = Math.floor(Math.random() * ALL_STYLES.length);
      state.page = Math.floor(idx / 12);
      state.style = ALL_STYLES[idx].id;
      state.seed = ((Math.random() * 0xFFFFFFFF) >>> 0) || 99;
      renderVecGrid();
      redrawVector();
    };
    layer.querySelector('#sty-apply').onclick = () => {
      const dataUrl = (state.mode === 'ai' && state.aiDataUrl) ? state.aiDataUrl : cvs.toDataURL('image/png');
      if (typeof onApply === 'function') onApply(dataUrl);
      close();
    };
    layer.querySelectorAll('[data-ty]').forEach(btn => {
      btn.onclick = () => {
        state.cardType = btn.dataset.ty;
        layer.querySelectorAll('[data-ty]').forEach(x => x.classList.toggle('on', x === btn));
        frame.style.setProperty('--sc', (PALETTES[state.cardType] || PALETTES.Lead).frame);
        if (state.mode === 'vector') redrawVector();
      };
    });

    renderAiGrid();
    renderVecGrid();
    redrawVector();
    pollAiStatus(true);
  }

  window.OMArtGenerator = { open, close, generateCardArt, PAGES, ALL_STYLES, AI_STYLES, isOpen: () => !!layer };
  window.OMArtStylizer = window.OMArtGenerator;
})();
