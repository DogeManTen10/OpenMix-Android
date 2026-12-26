// OpenMix — Mix Poster Studio, High-Res Wallpaper Exporter, Native Share / Discord Webhook,
// Instant Wi-Fi Device Handoff (PC <-> Pixel Fold <-> Note 10), and Pixel Fold Tent/Stand Display!
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const postJson = (u, b) => window.OMPost ? window.OMPost(u, b) : fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) });

  const SLOT_COL = ['#FFF100', '#EB0C6D', '#00E5FF', '#2996FF', '#50B048'];
  const TYPE_COL = { Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Wild: '#FFFFFF', Fx: '#B8B8C8' };
  const KEY_NAME = { C: 'C', Cs: 'C#', Db: 'Db', D: 'D', Ds: 'Eb', Eb: 'Eb', E: 'E', F: 'F', Fs: 'F#', Gb: 'Gb', G: 'G', Gs: 'Ab', Ab: 'Ab', A: 'A', As: 'Bb', Bb: 'Bb', B: 'B' };

  const POSTER_PRESETS = [
    { id: 'square', name: 'ALBUM COVER', sub: '1080×1080', w: 1080, h: 1080 },
    { id: 'story',  name: 'STORY POSTER', sub: '1080×1920', w: 1080, h: 1920 },
    { id: 'ticket', name: 'CONCERT TICKET', sub: '1400×900', w: 1400, h: 900 },
  ];
  const WALL_DEVICES = [
    { id: 'fold_outer', name: 'PIXEL FOLD OUTER', sub: '1080×2424', w: 1080, h: 2424 },
    { id: 'fold_inner', name: 'PIXEL FOLD INNER', sub: '2076×2152', w: 2076, h: 2152 },
    { id: 'note10',     name: 'GALAXY NOTE 10',   sub: '1080×2280', w: 1080, h: 2280 },
    { id: 'pc4k',       name: '4K PC MONITOR',    sub: '3840×2160', w: 3840, h: 2160 },
  ];
  const WALL_STYLES = [
    { id: 'glow',    name: 'NEON GLOW' },
    { id: 'grid',    name: 'DROPMIX GRID' },
    { id: 'blur',    name: 'AMBIENT BLUR' },
    { id: 'minimal', name: 'MINIMAL FRAME' },
  ];

  const TITLE_ADJ = ['MIDNIGHT', 'ELECTRIC', 'NEON', 'VELVET', 'COSMIC', 'HYPER', 'GOLDEN', 'SOLAR', 'SHADOW', 'CHROME', 'CRYSTAL', 'AFTERHOURS'];
  const TITLE_NOUN = ['PULSE', 'MASHUP', 'SESSIONS', 'OVERDRIVE', 'GROOVE', 'VOLTAGE', 'MIRAGE', 'ANTHEM', 'FREQUENCY', 'HORIZON', 'FUSION', 'REMIX'];

  const imgCache = new Map();
  let layer = null, handoffLayer = null, tentLayer = null, tentRaf = 0;
  let activeTab = 'poster'; // 'poster' | 'wallpaper'
  let posterLayout = 'square';
  let wallDevice = 'fold_outer';
  let wallStyle = 'glow';
  let wallSource = 'mix'; // 'mix' | 'single'
  let singleCard = null;
  let customTitle = '';
  let showTracks = true, showGlow = true, showBrand = true;
  let overrideMix = null;
  let catalogCache = null;

  function loadImg(imgName) {
    if (!imgName) return Promise.resolve(null);
    if (imgCache.has(imgName)) return imgCache.get(imgName);
    const p = new Promise(resolve => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = '/art/' + encodeURIComponent(imgName);
    });
    imgCache.set(imgName, p);
    return p;
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function getActiveMixData() {
    if (overrideMix && Array.isArray(overrideMix.cards) && overrideMix.cards.length) {
      return overrideMix;
    }
    const st = (window.OMState && window.OMState()) || {};
    const pads = st.pads || [];
    const mx = st.mix || {};
    const cards = [];
    for (let i = 0; i < 5; i++) {
      const top = pads[i] && pads[i].top;
      if (top) cards.push({ slot: i, name: top.name, artist: top.artist, type: top.type, image: top.image });
    }
    const keyLbl = mx.key ? `${KEY_NAME[mx.key] || mx.key} ${mx.minor ? 'MIN' : 'MAJ'}` : '';
    return {
      title: '',
      bpm: Math.round(mx.tempo || 120),
      keyLabel: keyLbl,
      cards,
    };
  }

  function generateMashupTitle(mix) {
    const cards = (mix && mix.cards) || [];
    const words = [];
    cards.forEach(c => {
      String(c.name || '').replace(/[^a-zA-Z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 4 && !/^(with|from|that|this|your|feat|remix|into|dont|cant|just|like|love)$/i.test(w))
        .forEach(w => words.push(w.toUpperCase()));
    });
    if (words.length >= 2) {
      const a = words[Math.floor(Math.random() * words.length)];
      const pool = words.filter(x => x !== a);
      const b = pool.length ? pool[Math.floor(Math.random() * pool.length)] : TITLE_NOUN[Math.floor(Math.random() * TITLE_NOUN.length)];
      return `${a} ${b}`;
    }
    return `${TITLE_ADJ[Math.floor(Math.random() * TITLE_ADJ.length)]} ${TITLE_NOUN[Math.floor(Math.random() * TITLE_NOUN.length)]}`;
  }

  function ensureStyle() {
    if (document.getElementById('om-ps-style')) return;
    const s = document.createElement('style');
    s.id = 'om-ps-style';
    s.textContent = `
      #om-ps-layer{position:fixed;inset:0;z-index:9680;background:rgba(4,6,14,.95);color:#fff;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);display:flex;flex-direction:column;backdrop-filter:blur(10px);user-select:none}
      #om-ps-layer .ps-hd{display:flex;align-items:center;gap:8px;padding:10px 14px;background:#0e1222;border-bottom:1px solid rgba(255,255,255,.14);flex-wrap:wrap}
      #om-ps-layer .ps-tabs{display:flex;gap:6px;flex:1;min-width:210px}
      #om-ps-layer .ps-tab{padding:8px 14px;border-radius:999px;border:1.5px solid rgba(255,255,255,.22);background:#151a2e;color:#b8c4e0;
        font:900 11px/1 inherit;letter-spacing:.1em;cursor:pointer;white-space:nowrap}
      #om-ps-layer .ps-tab.on{background:linear-gradient(120deg,#00E5FF,#39FF9E);color:#041018;border-color:#fff}
      #om-ps-layer .ps-btn{padding:8px 13px;border-radius:999px;border:1.5px solid rgba(255,255,255,.28);background:#181d32;color:#fff;
        font:900 11px/1 inherit;letter-spacing:.1em;cursor:pointer;white-space:nowrap}
      #om-ps-layer .ps-btn:active{transform:scale(.95)}
      #om-ps-layer .ps-btn.pri{background:linear-gradient(120deg,#00E5FF,#39FF9E);color:#041018;border:0}
      #om-ps-layer .ps-btn.dis{background:#5865F2;border-color:#7289DA;color:#fff}
      #om-ps-layer .ps-btn.gold{border-color:#FFF100;color:#FFF100;background:rgba(255,241,0,.12)}
      #om-ps-layer .ps-main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(220px,1fr) minmax(290px,420px);gap:14px;padding:12px 14px;overflow:hidden}
      #om-ps-layer .ps-left{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:0;overflow:hidden}
      #om-ps-layer canvas{max-width:100%;max-height:100%;width:auto;height:auto;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.85);background:#05060c;border:1.5px solid rgba(255,255,255,.18)}
      #om-ps-layer .ps-right{background:#101424;border:1.5px solid rgba(255,255,255,.15);border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:10px;overflow-y:auto;min-height:0}
      #om-ps-layer .ps-sec{font:900 10px/1 inherit;letter-spacing:.15em;color:#8fa0c4;text-transform:uppercase}
      #om-ps-layer .ps-chips{display:flex;flex-wrap:wrap;gap:6px}
      #om-ps-layer .ps-chip{padding:7px 10px;border-radius:10px;border:1.5px solid rgba(255,255,255,.2);background:#0a0e1b;color:#c8d4f0;
        font:800 10.5px/1.15 inherit;letter-spacing:.07em;cursor:pointer;text-align:center}
      #om-ps-layer .ps-chip small{display:block;font:600 8.5px/1.1 inherit;color:#7e8eb2;margin-top:2px}
      #om-ps-layer .ps-chip.on{border-color:#00E5FF;background:rgba(0,229,255,.16);color:#fff}
      #om-ps-layer .ps-row{display:flex;gap:7px;align-items:center}
      #om-ps-layer input[type=text],#om-ps-layer input[type=search]{flex:1;min-width:0;padding:8px 11px;border-radius:10px;border:1.5px solid rgba(255,255,255,.22);background:#070a14;color:#fff;font:700 12.5px/1.2 inherit;outline:none}
      #om-ps-layer .ps-acts{display:grid;grid-template-columns:1fr 1fr;gap:7px}
      #om-ps-layer .ps-acts .ps-btn{padding:10px 10px;text-align:center;font-size:11px}
      #om-ps-layer .ps-cardpick{display:grid;grid-template-columns:repeat(auto-fill,minmax(62px,1fr));gap:6px;max-height:132px;overflow-y:auto;padding:5px;border-radius:10px;background:#070a14;border:1px solid rgba(255,255,255,.12)}
      #om-ps-layer .ps-cpk{border-radius:8px;overflow:hidden;border:2px solid transparent;cursor:pointer;aspect-ratio:1/1;background:#000}
      #om-ps-layer .ps-cpk.on{border-color:#00E5FF;box-shadow:0 0 12px rgba(0,229,255,.5)}
      #om-ps-layer .ps-cpk img{width:100%;height:100%;object-fit:cover;display:block}
      #om-ps-layer .ps-hook{padding:9px 10px;border-radius:12px;background:#090d1a;border:1px solid rgba(88,101,242,.45);display:flex;flex-direction:column;gap:7px}
      @media (max-width:640px){#om-ps-layer .ps-main{grid-template-columns:1fr;overflow-y:auto}#om-ps-layer canvas{max-height:38vh}}
      @media (max-height:540px){
        #om-ps-layer .ps-hd{padding:6px 10px;gap:6px}
        #om-ps-layer .ps-tab,#om-ps-layer .ps-btn{padding:6px 10px;font-size:10px}
        #om-ps-layer .ps-main{grid-template-columns:minmax(180px,40vw) 1fr;gap:10px;padding:7px 10px}
        #om-ps-layer .ps-right{padding:8px 10px;gap:7px;border-radius:12px}
        #om-ps-layer .ps-chip{padding:5px 8px;font-size:9.5px}
        #om-ps-layer .ps-acts .ps-btn{padding:7px 8px;font-size:10px}
      }

      /* Device Handoff Modal */
      #om-ho-layer{position:fixed;inset:0;z-index:9685;background:rgba(4,6,14,.88);backdrop-filter:blur(10px);display:grid;place-items:center;padding:12px;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);color:#fff;box-sizing:border-box}
      #om-ho-box{width:min(560px,95vw);max-height:92vh;overflow-y:auto;background:linear-gradient(165deg,#12172b,#090c16);
        border:2px solid rgba(0,229,255,.5);border-radius:20px;padding:16px 18px;box-sizing:border-box;display:flex;flex-direction:column;gap:11px;box-shadow:0 24px 70px rgba(0,0,0,.88)}
      #om-ho-box .ho-hd{display:flex;align-items:center;gap:8px}
      #om-ho-box .ho-hd b{font:900 16px/1 inherit;letter-spacing:.13em;color:#00E5FF;flex:1}
      #om-ho-box .ho-btn{padding:7px 13px;border-radius:999px;border:1.5px solid rgba(255,255,255,.28);background:#181e34;color:#fff;font:900 10.5px/1 inherit;letter-spacing:.09em;cursor:pointer}
      #om-ho-box .ho-btn.pri{background:linear-gradient(120deg,#00E5FF,#39FF9E);color:#041018;border:0}
      #om-ho-box .ho-peer{display:flex;align-items:center;gap:10px;padding:11px 12px;border-radius:14px;background:#0b0f1e;border:1.5px solid rgba(255,255,255,.16);flex-wrap:wrap}
      #om-ho-box .ho-info{flex:1;min-width:140px}
      #om-ho-box .ho-info b{display:block;font-size:13.5px;letter-spacing:.06em}
      #om-ho-box .ho-info small{display:block;font-size:10.5px;color:#93a3c7;margin-top:2px}
      #om-ho-box .ho-pacts{display:flex;gap:6px;flex-wrap:wrap}
      @media (max-height:540px){#om-ho-box{padding:11px 14px;gap:8px}}

      /* Pixel Fold Tent / Desk Stand Ambient Mode */
      #om-tent-layer{position:fixed;inset:0;z-index:9640;background:#04050b;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);overflow:hidden;user-select:none}
      #om-tent-layer .tn-bg{position:absolute;inset:-40px;background-size:cover;background-position:center;filter:blur(42px) brightness(.32) saturate(1.45);transform:scale(1.1);transition:background-image .5s ease}
      #om-tent-layer .tn-in{position:relative;z-index:2;display:flex;align-items:center;justify-content:center;gap:24px;width:92vw;max-width:980px;padding:16px}
      #om-tent-layer .tn-art{width:min(54vh,38vw,340px);aspect-ratio:1/1;border-radius:24px;object-fit:cover;border:3px solid rgba(255,255,255,.35);box-shadow:0 24px 70px rgba(0,0,0,.85)}
      #om-tent-layer .tn-meta{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px}
      #om-tent-layer .tn-badge{font:900 11px/1 inherit;letter-spacing:.18em;color:#00E5FF}
      #om-tent-layer .tn-ttl{font:900 clamp(22px,4vw,42px)/1.08 inherit;letter-spacing:.04em;text-transform:uppercase}
      #om-tent-layer .tn-sub{font:700 clamp(13px,2.2vw,20px)/1.2 inherit;color:#cfd8f0;letter-spacing:.08em}
      #om-tent-layer .tn-lyr{font:900 clamp(14px,2.5vw,24px)/1.2 inherit;color:#FFF100;min-height:1.4em;margin-top:6px;text-shadow:0 2px 14px rgba(0,0,0,.9)}
      #om-tent-layer .tn-dock{position:relative;z-index:3;display:flex;gap:10px;margin-top:10px;flex-wrap:wrap;justify-content:center}
      #om-tent-layer .tn-btn{padding:9px 16px;border-radius:999px;border:1.5px solid rgba(255,255,255,.28);background:rgba(12,16,28,.72);color:#fff;font:900 11px/1 inherit;letter-spacing:.11em;cursor:pointer;backdrop-filter:blur(8px)}
      #om-tent-layer .tn-btn.pri{border-color:#00E5FF;background:rgba(0,229,255,.2);color:#e4fcff}
    `;
    document.head.appendChild(s);
  }

  // ---- High-Res Canvas Renderer for Mix Posters & Wallpapers ----
  async function renderPosterCanvas(canvas, mix) {
    const preset = POSTER_PRESETS.find(p => p.id === posterLayout) || POSTER_PRESETS[0];
    const W = preset.w, H = preset.h;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const cards = (mix.cards || []).slice(0, 5);
    const loaded = await Promise.all(cards.map(c => loadImg(c.image)));

    // 1. Deep matte background + DropMix dot texture
    ctx.fillStyle = '#060811';
    ctx.fillRect(0, 0, W, H);

    // Subtle radial slot glows
    if (showGlow) {
      const cols = cards.length ? cards.map((c, i) => TYPE_COL[c.type] || SLOT_COL[c.slot ?? i]) : ['#00E5FF', '#EB0C6D', '#FFF100'];
      const pts = [[0.22, 0.25], [0.80, 0.30], [0.50, 0.78]];
      pts.forEach(([px, py], i) => {
        const col = cols[i % cols.length];
        const g = ctx.createRadialGradient(W * px, H * py, 20, W * px, H * py, Math.max(W, H) * 0.62);
        g.addColorStop(0, col + '44');
        g.addColorStop(1, 'rgba(6,8,17,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      });
    }

    // Subtle DropMix polka dots
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    const step = 28;
    for (let y = 14; y < H; y += step)
      for (let x = 14; x < W; x += step) {
        ctx.beginPath(); ctx.arc(x, y, 2.1, 0, Math.PI * 2); ctx.fill();
      }

    const title = (customTitle || mix.title || 'OPENMIX SESSION').toUpperCase();
    const metaStr = `${mix.bpm || 120} BPM${mix.keyLabel ? ' · ' + mix.keyLabel : ''}`;

    const drawFannedCards = (cx, cy, cardSz, spreadX, maxDeg) => {
      if (!cards.length) {
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.font = `900 ${Math.round(cardSz * 0.14)}px "DropMix Avenir", sans-serif`;
        ctx.fillText('DROP CARDS ON THE BOARD TO PREVIEW', cx, cy);
        return;
      }
      const n = cards.length;
      const mid = Math.floor(n / 2);
      const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(b - mid) - Math.abs(a - mid));
      for (const i of order) {
        const c = cards[i];
        const im = loaded[i];
        const col = TYPE_COL[c.type] || SLOT_COL[c.slot ?? i];
        const off = i - (n - 1) / 2;
        const dx = off * spreadX;
        const dy = Math.abs(off) * (cardSz * 0.08);
        const rad = (off * maxDeg) * Math.PI / 180;
        const sc = 1 - Math.abs(off) * 0.045;

        ctx.save();
        ctx.translate(cx + dx, cy + dy);
        ctx.rotate(rad);
        ctx.scale(sc, sc);
        const half = cardSz / 2;
        if (showGlow) {
          ctx.shadowColor = col;
          ctx.shadowBlur = 34;
        }
        roundRect(ctx, -half, -half, cardSz, cardSz, cardSz * 0.08);
        ctx.fillStyle = '#090b14';
        ctx.fill();
        ctx.shadowBlur = 0;

        if (im) {
          ctx.save();
          roundRect(ctx, -half + 5, -half + 5, cardSz - 10, cardSz - 10, cardSz * 0.065);
          ctx.clip();
          ctx.drawImage(im, -half + 5, -half + 5, cardSz - 10, cardSz - 10);
          ctx.restore();
        }
        roundRect(ctx, -half, -half, cardSz, cardSz, cardSz * 0.08);
        ctx.lineWidth = Math.max(5, cardSz * 0.02);
        ctx.strokeStyle = col;
        ctx.stroke();
        ctx.restore();
      }
    };

    if (posterLayout === 'square') {
      // Top bar
      ctx.textAlign = 'left';
      ctx.fillStyle = '#00E5FF';
      ctx.font = '900 28px "DropMix DIN", sans-serif';
      ctx.fillText(showBrand ? 'OPENMIX · LIVE MIX' : 'LIVE MIX', 64, 82);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#dce6ff';
      ctx.font = '900 28px "DropMix DIN", sans-serif';
      ctx.fillText(metaStr, W - 64, 82);

      // Fanned 5-card hero
      drawFannedCards(W / 2, showTracks ? 390 : 485, showTracks ? 360 : 440, showTracks ? 152 : 170, 7.5);

      // Title
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 58px "DropMix Avenir", sans-serif';
      ctx.fillText(title.slice(0, 26), W / 2, showTracks ? 672 : 840);

      // 5-track pill strip
      if (showTracks && cards.length) {
        let ty = 724;
        cards.forEach((c, i) => {
          const col = TYPE_COL[c.type] || SLOT_COL[c.slot ?? i];
          roundRect(ctx, 84, ty, W - 168, 52, 26);
          ctx.fillStyle = 'rgba(255,255,255,0.065)';
          ctx.fill();
          ctx.fillStyle = col;
          ctx.beginPath(); ctx.arc(116, ty + 26, 9, 0, Math.PI * 2); ctx.fill();
          ctx.textAlign = 'left';
          ctx.fillStyle = '#ffffff';
          ctx.font = '800 23px "DropMix Avenir", sans-serif';
          ctx.fillText(`${String(c.name || '').toUpperCase().slice(0, 28)}`, 142, ty + 34);
          ctx.textAlign = 'right';
          ctx.fillStyle = '#9aa8cc';
          ctx.font = '700 20px "DropMix Avenir", sans-serif';
          ctx.fillText(`${String(c.artist || '').toUpperCase().slice(0, 24)}`, W - 112, ty + 33);
          ty += 62;
        });
      }
    } else if (posterLayout === 'story') {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#00E5FF';
      ctx.font = '900 32px "DropMix DIN", sans-serif';
      ctx.fillText(showBrand ? 'OPENMIX MIX POSTER' : 'MIX POSTER', W / 2, 128);

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 66px "DropMix Avenir", sans-serif';
      ctx.fillText(title.slice(0, 22), W / 2, 212);

      // BPM/Key pill
      roundRect(ctx, W / 2 - 210, 248, 420, 58, 29);
      ctx.fillStyle = 'rgba(0,229,255,0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,229,255,0.55)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#e4faff';
      ctx.font = '900 28px "DropMix DIN", sans-serif';
      ctx.fillText(metaStr, W / 2, 287);

      drawFannedCards(W / 2, 660, 420, 150, 9);

      if (showTracks && cards.length) {
        let ty = 1040;
        cards.forEach((c, i) => {
          const col = TYPE_COL[c.type] || SLOT_COL[c.slot ?? i];
          roundRect(ctx, 76, ty, W - 152, 118, 24);
          ctx.fillStyle = 'rgba(16,20,36,0.88)';
          ctx.fill();
          ctx.strokeStyle = col + '88';
          ctx.lineWidth = 2.5;
          ctx.stroke();

          const im = loaded[i];
          if (im) {
            ctx.save();
            roundRect(ctx, 94, ty + 16, 86, 86, 14);
            ctx.clip();
            ctx.drawImage(im, 94, ty + 16, 86, 86);
            ctx.restore();
          }
          ctx.textAlign = 'left';
          ctx.fillStyle = col;
          ctx.font = '900 20px "DropMix DIN", sans-serif';
          ctx.fillText(String(c.type || 'STEM').toUpperCase(), 202, ty + 42);
          ctx.fillStyle = '#ffffff';
          ctx.font = '900 30px "DropMix Avenir", sans-serif';
          ctx.fillText(String(c.name || '').toUpperCase().slice(0, 26), 202, ty + 78);
          ctx.fillStyle = '#9aa8cc';
          ctx.font = '700 22px "DropMix Avenir", sans-serif';
          ctx.fillText(String(c.artist || '').toUpperCase().slice(0, 30), 202, ty + 104);
          ty += 136;
        });
      }

      if (showBrand) {
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.font = '800 24px "DropMix DIN", sans-serif';
        ctx.fillText('MIXED IN OPENMIX · ' + new Date().toLocaleDateString().toUpperCase(), W / 2, H - 72);
      }
    } else {
      // Concert Ticket / Vinyl Sleeve (1400x900)
      roundRect(ctx, 48, 48, W - 96, H - 96, 36);
      ctx.fillStyle = 'rgba(12,15,28,0.92)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Perforated stub line
      ctx.save();
      ctx.setLineDash([12, 12]);
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(W - 350, 72); ctx.lineTo(W - 350, H - 72); ctx.stroke();
      ctx.restore();

      // Left showcase
      drawFannedCards(525, 360, 310, 145, 7);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#00E5FF';
      ctx.font = '900 24px "DropMix DIN", sans-serif';
      ctx.fillText(showBrand ? 'ADMIT ONE · OPENMIX LIVE SET' : 'ADMIT ONE · LIVE SET', 100, 118);

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 54px "DropMix Avenir", sans-serif';
      ctx.fillText(title.slice(0, 22), 100, 628);
      ctx.fillStyle = '#9db0d8';
      ctx.font = '800 26px "DropMix DIN", sans-serif';
      ctx.fillText(`${metaStr}  ·  ${new Date().toLocaleDateString().toUpperCase()}`, 100, 676);

      // 4-color DropMix stripe along bottom of main ticket
      ['#FFF100', '#EB0C6D', '#00BFF3', '#50B048'].forEach((col, i) => {
        ctx.fillStyle = col;
        ctx.fillRect(100 + i * 225, 730, 215, 16);
      });

      // Right stub: tracklist + barcode
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFF100';
      ctx.font = '900 22px "DropMix DIN", sans-serif';
      ctx.fillText('SETLIST', W - 314, 130);
      if (showTracks) {
        let sy = 180;
        cards.forEach((c, i) => {
          const col = TYPE_COL[c.type] || SLOT_COL[c.slot ?? i];
          ctx.fillStyle = col;
          ctx.fillRect(W - 314, sy - 20, 6, 48);
          ctx.fillStyle = '#fff';
          ctx.font = '800 21px "DropMix Avenir", sans-serif';
          ctx.fillText(String(c.name || '').toUpperCase().slice(0, 16), W - 296, sy);
          ctx.fillStyle = '#8f9ec2';
          ctx.font = '700 17px "DropMix Avenir", sans-serif';
          ctx.fillText(String(c.artist || '').toUpperCase().slice(0, 18), W - 296, sy + 24);
          sy += 78;
        });
      }
      // Decorative ticket barcode
      let bx = W - 314;
      for (let i = 0; i < 36; i++) {
        const bw = (i * 7 + 3) % 5 === 0 ? 5 : 2.5;
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillRect(bx, H - 175, bw, 76);
        bx += bw + 4;
        if (bx > W - 92) break;
      }
    }
  }

  async function renderWallpaperCanvas(canvas, mix) {
    const dev = WALL_DEVICES.find(d => d.id === wallDevice) || WALL_DEVICES[0];
    const W = dev.w, H = dev.h;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const cards = wallSource === 'single' && singleCard
      ? [singleCard]
      : ((mix.cards || []).length ? mix.cards.slice(0, 5) : (singleCard ? [singleCard] : []));
    const loaded = await Promise.all(cards.map(c => loadImg(c.image)));

    ctx.fillStyle = '#05060d';
    ctx.fillRect(0, 0, W, H);

    // Style-driven backdrop
    if (wallStyle === 'blur' && loaded[0]) {
      ctx.save();
      ctx.filter = 'blur(54px) brightness(0.45) saturate(1.5)';
      const scale = Math.max(W / loaded[0].width, H / loaded[0].height) * 1.15;
      const dw = loaded[0].width * scale, dh = loaded[0].height * scale;
      ctx.drawImage(loaded[0], (W - dw) / 2, (H - dh) / 2, dw, dh);
      ctx.restore();
    } else if (wallStyle === 'glow') {
      const cols = cards.length ? cards.map((c, i) => TYPE_COL[c.type] || SLOT_COL[c.slot ?? i]) : ['#00E5FF', '#EB0C6D', '#FFF100'];
      [[0.25, 0.28], [0.78, 0.68], [0.5, 0.5]].forEach(([px, py], i) => {
        const col = cols[i % cols.length];
        const g = ctx.createRadialGradient(W * px, H * py, 20, W * px, H * py, Math.max(W, H) * 0.62);
        g.addColorStop(0, col + '58');
        g.addColorStop(1, 'rgba(5,6,13,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      });
    } else if (wallStyle === 'grid') {
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      const sp = Math.max(24, Math.round(Math.min(W, H) * 0.028));
      for (let y = sp / 2; y < H; y += sp)
        for (let x = sp / 2; x < W; x += sp) {
          ctx.beginPath(); ctx.arc(x, y, sp * 0.09, 0, Math.PI * 2); ctx.fill();
        }
    }

    // Cards foreground
    if (cards.length === 1 && loaded[0]) {
      const c = cards[0];
      const col = TYPE_COL[c.type] || '#00E5FF';
      const sz = Math.min(W, H) * (wallStyle === 'minimal' ? 0.66 : 0.74);
      const x = (W - sz) / 2, y = (H - sz) / 2;
      ctx.save();
      if (wallStyle !== 'minimal') { ctx.shadowColor = col; ctx.shadowBlur = Math.round(sz * 0.09); }
      roundRect(ctx, x, y, sz, sz, sz * 0.07);
      ctx.fillStyle = '#080a12';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.save();
      roundRect(ctx, x + 6, y + 6, sz - 12, sz - 12, sz * 0.06);
      ctx.clip();
      ctx.drawImage(loaded[0], x + 6, y + 6, sz - 12, sz - 12);
      ctx.restore();
      roundRect(ctx, x, y, sz, sz, sz * 0.07);
      ctx.lineWidth = Math.max(6, Math.round(sz * 0.014));
      ctx.strokeStyle = wallStyle === 'minimal' ? 'rgba(255,255,255,0.85)' : col;
      ctx.stroke();
      ctx.restore();
    } else if (cards.length > 1) {
      const landscape = W > H;
      const n = cards.length;
      const cardSz = landscape ? Math.min(H * 0.48, W * 0.21) : Math.min(W * 0.56, H * 0.30);
      const spreadX = landscape ? cardSz * 0.88 : cardSz * 0.44;
      const mid = Math.floor(n / 2);
      const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(b - mid) - Math.abs(a - mid));
      for (const i of order) {
        const c = cards[i], im = loaded[i];
        const col = TYPE_COL[c.type] || SLOT_COL[c.slot ?? i];
        const off = i - (n - 1) / 2;
        ctx.save();
        ctx.translate(W / 2 + off * spreadX, H / 2 + Math.abs(off) * (landscape ? 24 : 38));
        ctx.rotate((off * (landscape ? 5.5 : 8.5)) * Math.PI / 180);
        const half = cardSz / 2;
        if (wallStyle !== 'minimal') { ctx.shadowColor = col; ctx.shadowBlur = Math.round(cardSz * 0.09); }
        roundRect(ctx, -half, -half, cardSz, cardSz, cardSz * 0.08);
        ctx.fillStyle = '#090b14';
        ctx.fill();
        ctx.shadowBlur = 0;
        if (im) {
          ctx.save();
          roundRect(ctx, -half + 5, -half + 5, cardSz - 10, cardSz - 10, cardSz * 0.065);
          ctx.clip();
          ctx.drawImage(im, -half + 5, -half + 5, cardSz - 10, cardSz - 10);
          ctx.restore();
        }
        roundRect(ctx, -half, -half, cardSz, cardSz, cardSz * 0.08);
        ctx.lineWidth = Math.max(6, Math.round(cardSz * 0.018));
        ctx.strokeStyle = wallStyle === 'minimal' ? 'rgba(255,255,255,0.85)' : col;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function closeStudio() {
    if (layer) { layer.remove(); layer = null; }
    overrideMix = null;
  }

  function openStudio(opts) {
    ensureStyle();
    closeStudio();
    opts = opts || {};
    activeTab = opts.tab === 'wallpaper' ? 'wallpaper' : 'poster';
    overrideMix = opts.mix || null;
    const mix = getActiveMixData();
    if (!customTitle) customTitle = (mix.title || generateMashupTitle(mix));
    if (!singleCard && mix.cards && mix.cards.length) singleCard = mix.cards[0];

    const st = (window.OMSettings && window.OMSettings()) || {};
    const isDesk = !!st.isDesktop;
    if (isDesk && wallDevice === 'fold_outer') wallDevice = 'pc4k';
    let webhookUrl = st.discordWebhookUrl || '';
    let autoWallMode = st.autoWallpaperMode || 'off';
    let cardSearch = '';

    layer = document.createElement('div');
    layer.id = 'om-ps-layer';
    document.body.appendChild(layer);

    const drawUi = () => {
      const m = getActiveMixData();
      layer.innerHTML = `
        <div class="ps-hd">
          <div class="ps-tabs">
            <button class="ps-tab${activeTab === 'poster' ? ' on' : ''}" data-pstab="poster">🖼️ MIX POSTER</button>
            <button class="ps-tab${activeTab === 'wallpaper' ? ' on' : ''}" data-pstab="wallpaper">📱 WALLPAPER STUDIO</button>
          </div>
          <button class="ps-btn" id="ps-close">✕ CLOSE</button>
        </div>
        <div class="ps-main">
          <div class="ps-left"><canvas id="ps-cvs"></canvas></div>
          <div class="ps-right">
            ${activeTab === 'poster' ? `
              <div class="ps-sec">POSTER LAYOUT</div>
              <div class="ps-chips">
                ${POSTER_PRESETS.map(p => `<div class="ps-chip${posterLayout === p.id ? ' on' : ''}" data-pslay="${p.id}">${p.name}<small>${p.sub}</small></div>`).join('')}
              </div>
              <div class="ps-sec">MIX TITLE</div>
              <div class="ps-row">
                <input type="text" id="ps-title" value="${esc(customTitle)}" placeholder="Enter mix title…">
                <button class="ps-btn gold" id="ps-dice" title="Generate Mashup Title">🎲</button>
              </div>
              <div class="ps-chips">
                <div class="ps-chip${showTracks ? ' on' : ''}" id="ps-tog-tr">TRACKLIST ${showTracks ? '✓' : ''}</div>
                <div class="ps-chip${showGlow ? ' on' : ''}" id="ps-tog-gl">NEON GLOW ${showGlow ? '✓' : ''}</div>
                <div class="ps-chip${showBrand ? ' on' : ''}" id="ps-tog-br">OPENMIX TAG ${showBrand ? '✓' : ''}</div>
              </div>
              <div class="ps-sec">EXPORT &amp; SHARE</div>
              <div class="ps-acts">
                <button class="ps-btn pri" id="ps-save">💾 SAVE TO ${isDesk ? 'PICTURES' : 'GALLERY'}</button>
                ${isDesk
                  ? `<button class="ps-btn" id="ps-copy">📋 COPY IMAGE</button>`
                  : `<button class="ps-btn" id="ps-share">📤 SHARE SHEET</button>`}
              </div>
              <div class="ps-hook">
                <div class="ps-sec" style="color:#9eb0ff">🚀 1-CLICK SEND TO DISCORD (WEBHOOK)</div>
                <div class="ps-row">
                  <input type="text" id="ps-webhook" value="${esc(webhookUrl)}" placeholder="https://discord.com/api/webhooks/…">
                  <button class="ps-btn dis" id="ps-send-hook">SEND</button>
                </div>
              </div>
            ` : `
              <div class="ps-sec">DEVICE RESOLUTION</div>
              <div class="ps-chips">
                ${WALL_DEVICES.map(d => `<div class="ps-chip${wallDevice === d.id ? ' on' : ''}" data-wdev="${d.id}">${d.name}<small>${d.sub}</small></div>`).join('')}
              </div>
              <div class="ps-sec">ART SOURCE &amp; STYLE</div>
              <div class="ps-chips">
                <div class="ps-chip${wallSource === 'mix' ? ' on' : ''}" data-wsrc="mix">5-CARD MIX COLLAGE</div>
                <div class="ps-chip${wallSource === 'single' ? ' on' : ''}" data-wsrc="single">SINGLE CARD ART</div>
              </div>
              <div class="ps-chips">
                ${WALL_STYLES.map(w => `<div class="ps-chip${wallStyle === w.id ? ' on' : ''}" data-wsty="${w.id}">${w.name}</div>`).join('')}
              </div>
              ${wallSource === 'single' ? `
                <input type="search" id="ps-csearch" value="${esc(cardSearch)}" placeholder="Search all 440 DropMix cards…">
                <div class="ps-cardpick" id="ps-cpick"></div>
              ` : ''}
              <div class="ps-sec">SAVE &amp; APPLY</div>
              <div class="ps-acts">
                <button class="ps-btn pri" id="ps-save">💾 SAVE ${isDesk ? '4K PNG' : 'TO GALLERY'}</button>
                ${isDesk
                  ? `<button class="ps-btn" id="ps-copy">📋 COPY IMAGE</button>`
                  : `<button class="ps-btn" id="ps-share">📤 SHARE SHEET</button>`}
                ${!isDesk ? `
                  <button class="ps-btn gold" id="ps-set-home">🖼️ SET HOME</button>
                  <button class="ps-btn gold" id="ps-set-lock">🔒 SET LOCK</button>
                  <button class="ps-btn pri" id="ps-set-both" style="grid-column:1/-1">✨ APPLY HOME &amp; LOCK WALLPAPER</button>
                  <button class="ps-btn" id="ps-live-wall" style="grid-column:1/-1;border-color:#00E5FF;color:#8beeff">🌌 SET OPENMIX LIVE WALLPAPER SERVICE</button>
                ` : ''}
              </div>
              ${!isDesk ? `
                <div class="ps-sec" style="margin-top:4px">AUTO-WALLPAPER MATERIAL YOU SYNC</div>
                <div class="ps-chips">
                  ${[['off', 'OFF'], ['home', 'HOME'], ['lock', 'LOCK'], ['both', 'BOTH']].map(([k, lb]) =>
                    `<div class="ps-chip${autoWallMode === k ? ' on' : ''}" data-awm="${k}">${lb}</div>`).join('')}
                </div>
              ` : ''}
            `}
          </div>
        </div>`;

      const cvs = layer.querySelector('#ps-cvs');
      const redraw = () => (activeTab === 'poster' ? renderPosterCanvas(cvs, getActiveMixData()) : renderWallpaperCanvas(cvs, getActiveMixData()));
      redraw();

      layer.querySelector('#ps-close').onclick = closeStudio;
      layer.querySelectorAll('[data-pstab]').forEach(b => b.onclick = () => { activeTab = b.dataset.pstab; drawUi(); });

      if (activeTab === 'poster') {
        layer.querySelectorAll('[data-pslay]').forEach(b => b.onclick = () => { posterLayout = b.dataset.pslay; drawUi(); });
        const tIn = layer.querySelector('#ps-title');
        tIn.oninput = () => { customTitle = tIn.value; redraw(); };
        layer.querySelector('#ps-dice').onclick = () => { customTitle = generateMashupTitle(m); tIn.value = customTitle; redraw(); };
        layer.querySelector('#ps-tog-tr').onclick = () => { showTracks = !showTracks; drawUi(); };
        layer.querySelector('#ps-tog-gl').onclick = () => { showGlow = !showGlow; drawUi(); };
        layer.querySelector('#ps-tog-br').onclick = () => { showBrand = !showBrand; drawUi(); };
        const whIn = layer.querySelector('#ps-webhook');
        whIn.oninput = () => { webhookUrl = whIn.value; };
        layer.querySelector('#ps-send-hook').onclick = async () => {
          const btn = layer.querySelector('#ps-send-hook');
          btn.disabled = true; btn.textContent = 'SENDING…';
          try {
            const cur = getActiveMixData();
            const tracks = (cur.cards || []).map(c => `• **${c.name}** — ${c.artist} (${c.type})`).join('\n');
            const caption = `🎧 **${customTitle || 'OpenMix Session'}** (${cur.bpm || 120} BPM${cur.keyLabel ? ' · ' + cur.keyLabel : ''})\n${tracks}`;
            const dataUrl = cvs.toDataURL('image/png');
            const res = await postJson('/api/discord/webhook', {
              webhookUrl: whIn.value.trim(),
              fileName: `OpenMix_Poster_${Date.now()}.png`,
              dataBase64: dataUrl,
              caption,
            }).then(r => r.json());
            window.OMToast?.(res.ok ? '🚀 SENT POSTER TO DISCORD!' : (res.error || 'Discord send failed'));
          } catch { window.OMToast?.('Discord send failed'); }
          finally { btn.disabled = false; btn.textContent = 'SEND'; }
        };
      } else {
        layer.querySelectorAll('[data-wdev]').forEach(b => b.onclick = () => { wallDevice = b.dataset.wdev; drawUi(); });
        layer.querySelectorAll('[data-wsrc]').forEach(b => b.onclick = () => { wallSource = b.dataset.wsrc; drawUi(); });
        layer.querySelectorAll('[data-wsty]').forEach(b => b.onclick = () => { wallStyle = b.dataset.wsty; drawUi(); });

        if (wallSource === 'single') {
          const fillPicker = () => {
            const box = layer.querySelector('#ps-cpick');
            if (!box) return;
            const list = (catalogCache || []).filter(c => !cardSearch || `${c.name} ${c.artist} ${c.deck}`.toLowerCase().includes(cardSearch.toLowerCase())).slice(0, 60);
            box.innerHTML = list.map(c => `<div class="ps-cpk${singleCard && singleCard.image === c.image ? ' on' : ''}" data-cimg="${esc(c.image)}" title="${esc(c.name)}"><img src="/art/${encodeURIComponent(c.image)}" loading="lazy" alt=""></div>`).join('');
            box.querySelectorAll('[data-cimg]').forEach(el => el.onclick = () => {
              const hit = (catalogCache || []).find(x => x.image === el.dataset.cimg);
              if (hit) { singleCard = hit; fillPicker(); redraw(); }
            });
          };
          const sIn = layer.querySelector('#ps-csearch');
          sIn.oninput = () => { cardSearch = sIn.value; fillPicker(); };
          if (!catalogCache) fetch('/api/cards').then(r => r.json()).then(d => { catalogCache = d; if (!singleCard && d.length) singleCard = d[0]; fillPicker(); redraw(); }).catch(() => {});
          else fillPicker();
        }

        const applyWall = async target => {
          window.OMToast?.('APPLYING WALLPAPER…');
          try {
            const res = await postJson('/api/media/wallpaper', { dataBase64: cvs.toDataURL('image/png'), target }).then(r => r.json());
            window.OMToast?.(res.ok ? `✨ ${res.message.toUpperCase()}` : (res.error || 'Wallpaper failed'));
          } catch { window.OMToast?.('Wallpaper apply failed'); }
        };
        const bH = layer.querySelector('#ps-set-home'); if (bH) bH.onclick = () => applyWall('home');
        const bL = layer.querySelector('#ps-set-lock'); if (bL) bL.onclick = () => applyWall('lock');
        const bB = layer.querySelector('#ps-set-both'); if (bB) bB.onclick = () => applyWall('both');
        const bLive = layer.querySelector('#ps-live-wall');
        if (bLive) bLive.onclick = async () => {
          await postJson('/api/media/livewallpaper', {}).catch(() => {});
          window.OMToast?.('🌌 PICK "OPENMIX LIVE DECK"');
        };
        layer.querySelectorAll('[data-awm]').forEach(ch => ch.onclick = async () => {
          autoWallMode = ch.dataset.awm;
          await postJson('/api/settings', { autoWallpaperMode: autoWallMode }).catch(() => {});
          window.OMToast?.(`AUTO-WALLPAPER SYNC: ${autoWallMode.toUpperCase()}`);
          drawUi();
        });
      }

      const saveBtn = layer.querySelector('#ps-save');
      if (saveBtn) saveBtn.onclick = async () => {
        saveBtn.disabled = true;
        try {
          const fn = `${activeTab === 'poster' ? 'OpenMix_Poster' : 'OpenMix_Wallpaper'}_${Date.now()}.png`;
          const res = await postJson('/api/media/save', { fileName: fn, dataBase64: cvs.toDataURL('image/png') }).then(r => r.json());
          window.OMToast?.(res.ok ? `💾 SAVED: ${res.fileName}` : (res.error || 'Save failed'));
        } catch { window.OMToast?.('Save failed'); }
        finally { saveBtn.disabled = false; }
      };

      const shareBtn = layer.querySelector('#ps-share');
      if (shareBtn) shareBtn.onclick = async () => {
        try {
          const cur = getActiveMixData();
          const fn = `${activeTab === 'poster' ? 'OpenMix_Poster' : 'OpenMix_Wallpaper'}_${Date.now()}.png`;
          const cap = `🎧 ${customTitle || 'OpenMix Mix'} · ${cur.bpm || 120} BPM${cur.keyLabel ? ' · ' + cur.keyLabel : ''}`;
          const res = await postJson('/api/media/share', { fileName: fn, dataBase64: cvs.toDataURL('image/png'), caption: cap }).then(r => r.json());
          if (!res.ok) window.OMToast?.(res.error || 'Share failed');
        } catch { window.OMToast?.('Share failed'); }
      };

      const copyBtn = layer.querySelector('#ps-copy');
      if (copyBtn) copyBtn.onclick = async () => {
        try {
          const blob = await new Promise(r => cvs.toBlob(r, 'image/png'));
          if (blob && navigator.clipboard && window.ClipboardItem) {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            window.OMToast?.('📋 COPIED IMAGE TO CLIPBOARD (PASTE IN DISCORD!)');
          } else {
            window.OMToast?.('Use Save to Pictures on this browser');
          }
        } catch { window.OMToast?.('Clipboard blocked — use Save or Discord Webhook'); }
      };
    };

    drawUi();
  }

  // ---- Instant Wi-Fi Device Handoff Modal (PC <-> Pixel Fold <-> Note 10) ----
  function closeHandoff() { if (handoffLayer) { handoffLayer.remove(); handoffLayer = null; } }
  function openHandoff() {
    ensureStyle();
    closeHandoff();
    handoffLayer = document.createElement('div');
    handoffLayer.id = 'om-ho-layer';
    handoffLayer.innerHTML = `<div id="om-ho-box">
      <div class="ho-hd">
        <b>↗ INSTANT DEVICE HANDOFF</b>
        <button class="ho-btn" id="ho-ref">REFRESH</button>
        <button class="ho-btn" id="ho-x">CLOSE</button>
      </div>
      <div style="font-size:12px;color:#9aa8cc;line-height:1.4">Seamlessly move your live 5-card mix, BPM, Key, slot volumes, and Auto-DJ between your <b>PC</b>, <b>Pixel Fold</b>, and <b>Note 10</b> on Wi-Fi.</div>
      <div id="ho-list" style="display:flex;flex-direction:column;gap:8px"><div style="color:#8896b8;font-size:12.5px;padding:10px 0">Scanning Wi-Fi for OpenMix devices…</div></div>
    </div>`;
    document.body.appendChild(handoffLayer);
    handoffLayer.onclick = e => { if (e.target === handoffLayer) closeHandoff(); };
    handoffLayer.querySelector('#ho-x').onclick = closeHandoff;

    const loadPeers = async () => {
      const listEl = handoffLayer && handoffLayer.querySelector('#ho-list');
      if (!listEl) return;
      try {
        const d = await fetch('/api/handoff/peers').then(r => r.json());
        const peers = (d && d.peers) || [];
        if (!peers.length) {
          listEl.innerHTML = `<div style="padding:14px;border-radius:12px;background:#0a0e1b;border:1px solid rgba(255,255,255,.12);color:#9aa8cc;font-size:12.5px;line-height:1.45">
            No other OpenMix devices found on Wi-Fi yet.<br>Open OpenMix on your Windows PC, Pixel Fold, or Note 10 on the same Wi-Fi and tap <b>REFRESH</b>.</div>`;
          return;
        }
        listEl.innerHTML = peers.map(p => `<div class="ho-peer">
          <div class="ho-info">
            <b>${p.isDesktop ? '💻' : '📱'} ${esc(p.name)}</b>
            <small>${esc(p.url.replace(/^https?:\/\//i, ''))} · ${esc(String(p.mode || 'freestyle').toUpperCase())}</small>
          </div>
          <div class="ho-pacts">
            <button class="ho-btn pri" data-hosend="${esc(p.url)}">↗ SEND MIX</button>
            <button class="ho-btn" data-hopull="${esc(p.url)}">↙ PULL MIX</button>
          </div>
        </div>`).join('');
        listEl.querySelectorAll('[data-hosend]').forEach(b => b.onclick = async () => {
          b.disabled = true; b.textContent = 'SENDING…';
          try {
            const res = await postJson('/api/handoff/send', { peerUrl: b.dataset.hosend, pauseLocal: true, pull: false }).then(r => r.json());
            window.OMToast?.(res.ok ? '↗ HANDED OFF LIVE MIX!' : (res.error || 'Handoff failed'));
            if (res.ok) closeHandoff();
          } catch { window.OMToast?.('Handoff failed'); }
          finally { b.disabled = false; b.textContent = '↗ SEND MIX'; }
        });
        listEl.querySelectorAll('[data-hopull]').forEach(b => b.onclick = async () => {
          b.disabled = true; b.textContent = 'PULLING…';
          try {
            const res = await postJson('/api/handoff/send', { peerUrl: b.dataset.hopull, pull: true }).then(r => r.json());
            window.OMToast?.(res.ok ? `↙ ${(res.message || 'PULLED MIX').toUpperCase()}` : (res.error || 'Pull failed'));
            if (res.ok) closeHandoff();
          } catch { window.OMToast?.('Pull failed'); }
          finally { b.disabled = false; b.textContent = '↙ PULL MIX'; }
        });
      } catch {
        listEl.innerHTML = `<div style="color:#ff8090;font-size:12.5px">Could not scan devices right now.</div>`;
      }
    };
    handoffLayer.querySelector('#ho-ref').onclick = loadPeers;
    loadPeers();
  }

  // ---- Pixel Fold Tent / Desk Stand Ambient Display ----
  function closeTentMode() {
    cancelAnimationFrame(tentRaf); tentRaf = 0;
    if (tentLayer) { tentLayer.remove(); tentLayer = null; }
  }
  function openTentMode() {
    ensureStyle();
    if (tentLayer) return;
    tentLayer = document.createElement('div');
    tentLayer.id = 'om-tent-layer';
    tentLayer.innerHTML = `
      <div class="tn-bg" id="tn-bg"></div>
      <div class="tn-in">
        <img class="tn-art" id="tn-art" src="/icons/default.png" alt="">
        <div class="tn-meta">
          <div class="tn-badge" id="tn-badge">PIXEL FOLD · STAND DISPLAY</div>
          <div class="tn-ttl" id="tn-ttl">OPENMIX</div>
          <div class="tn-sub" id="tn-sub">120 BPM</div>
          <div class="tn-lyr" id="tn-lyr"></div>
        </div>
      </div>
      <div class="tn-dock">
        <button class="tn-btn pri" id="tn-play">⏯ PLAY / PAUSE</button>
        <button class="tn-btn" id="tn-next">⏭ NEXT MIX</button>
        <button class="tn-btn" id="tn-dm">⚡ DROPMIX</button>
        <button class="tn-btn" id="tn-x">✕ EXIT STAND</button>
      </div>`;
    document.body.appendChild(tentLayer);
    tentLayer.querySelector('#tn-x').onclick = closeTentMode;
    tentLayer.querySelector('#tn-play').onclick = () => {
      const st = (window.OMState && window.OMState()) || {};
      postJson('/api/pause', { on: !st.paused }).catch(() => {});
    };
    tentLayer.querySelector('#tn-next').onclick = () => postJson('/api/autodj/next', {}).catch(() => {});
    tentLayer.querySelector('#tn-dm').onclick = () => postJson('/api/button', {}).catch(() => {});

    let lastArt = '';
    const tick = () => {
      if (!tentLayer) return;
      const m = getActiveMixData();
      const hero = (m.cards && m.cards[0]) || null;
      const artUrl = hero ? '/art/' + encodeURIComponent(hero.image) : '/icons/default.png';
      if (artUrl !== lastArt) {
        lastArt = artUrl;
        const im = tentLayer.querySelector('#tn-art');
        const bg = tentLayer.querySelector('#tn-bg');
        if (im) im.src = artUrl;
        if (bg) bg.style.backgroundImage = `url("${artUrl}")`;
      }
      const ttl = tentLayer.querySelector('#tn-ttl');
      const sub = tentLayer.querySelector('#tn-sub');
      const lyr = tentLayer.querySelector('#tn-lyr');
      if (ttl) ttl.textContent = hero ? hero.name : 'OPENMIX STAND';
      if (sub) sub.textContent = `${hero ? hero.artist + ' · ' : ''}${m.bpm || 120} BPM${m.keyLabel ? ' · ' + m.keyLabel : ''}`;
      if (lyr) lyr.textContent = (window.OMLyrics && window.OMLyrics.currentLine && window.OMLyrics.currentLine()) || '';
      tentRaf = requestAnimationFrame(tick);
    };
    tentRaf = requestAnimationFrame(tick);
  }

  window.__setTentMode = on => {
    if (on) openTentMode();
    else closeTentMode();
  };

  window.OMPosterStudio = { open: openStudio, close: closeStudio };
  window.OMHandoff = { open: openHandoff, close: closeHandoff };
  window.OMTentStand = { open: openTentMode, close: closeTentMode };
})();
