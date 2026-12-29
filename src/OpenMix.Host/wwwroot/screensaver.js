// OpenMix Mobile — All-Theme TV-Style Audio-Reactive Visualizer Screensaver
// Adapts colors, shapes, and live canvas visuals to all 6 themes (Neo, M3, HyperDeck, Solar, Vapor, Classic).
(() => {
  const STEM_COLORS = { Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Wild: '#FFFFFF', Fx: '#B8B8C8' };
  const SLOT_FALLBACK = ['#FFF100', '#EB0C6D', '#00BFF3', '#00BFF3', '#50B048'];
  const KEY_NAMES = { C: 'C', Cs: 'C#', D: 'D', Ds: 'Eb', E: 'E', F: 'F', Fs: 'Gb', G: 'G', Gs: 'Ab', A: 'A', As: 'Bb', B: 'B' };
  const ALL_MODES = [
    { id: 'gallery',  label: 'GALLERY SHOWCASE' },
    { id: 'artframe', label: 'EDGE-TO-EDGE ART' },
    { id: 'stage',    label: 'SPECTRUM STAGE' },
    { id: 'pulse',    label: 'IMMERSIVE PULSE' },
  ];
  const isVisualizerAllowed = () =>
    !!(window.OMSettings && window.OMSettings()?.isDesktop) || document.body.classList.contains('fold-tall');
  const isEdgeAllowed = () => document.body.classList.contains('fold-tall');
  const getModes = () => isEdgeAllowed() ? ALL_MODES : ALL_MODES.filter(m => m.id !== 'artframe');
  function currentMode() {
    const list = getModes();
    if (modeIdx >= list.length || modeIdx < 0) modeIdx = 0;
    return list[modeIdx];
  }

  let open = false, el = null, cvs = null, ctx = null, rafId = 0;
  let modeIdx = 0, focusSlot = -1, lastKnownTops = null, lastState = null;
  let artTimer = null, chromeTimer = null, lastMidKey = '', lastDockKey = '';
  let allArtCards = null, allArtIdx = 0, allArtLoading = false;
  let lastActivityAt = performance.now();
  let lastT = performance.now(), phase = 0, fastE = 0, slowE = 0, pulseCd = 0;
  const stemSpring = [0, 0, 0, 0, 0];
  const stemVel    = [0, 0, 0, 0, 0];
  const ripples    = [];
  const motes = Array.from({ length: 28 }, (_, i) => ({
    x: Math.random(), y: Math.random(), r: 1.5 + Math.random() * 3.5,
    vy: 0.012 + Math.random() * 0.032, vx: (Math.random() - 0.5) * 0.014,
    ph: Math.random() * Math.PI * 2, k: i % 5,
  }));

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function getTimeoutSec() {
    try {
      const v = localStorage.getItem('om-ss-sec');
      if (v !== null) return Math.max(0, parseInt(v, 10) || 0);
    } catch {}
    return 60; // Default 60s idle while playing music
  }
  function setTimeoutSec(sec) {
    try { localStorage.setItem('om-ss-sec', String(sec)); } catch {}
  }

  function activeTheme() {
    const cl = document.body.classList;
    if (cl.contains('ui-m3')) return 'm3';
    if (cl.contains('ui-hyper')) return 'hyper';
    if (cl.contains('ui-solar')) return 'solar';
    if (cl.contains('ui-vapor')) return 'vapor';
    if (cl.contains('ui-neo')) return 'neo';
    return 'classic';
  }

  function ensureStyle() {
    if (document.getElementById('om-ss-style')) return;
    const s = document.createElement('style');
    s.id = 'om-ss-style';
    s.textContent = `
      #om-ss{position:fixed;inset:0;z-index:9600;background:#04050c;color:#fff;font-family:var(--o-avenir,system-ui,sans-serif);
        display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;user-select:none;-webkit-user-select:none;
        touch-action:none;animation:ss-fade .32s cubic-bezier(.16,1,.3,1) both}
      @keyframes ss-fade{from{opacity:0;transform:scale(1.03)}to{opacity:1;transform:scale(1)}}
      #om-ss canvas{position:absolute;inset:0;width:100%;height:100%;z-index:0;pointer-events:none;transform:translateZ(0)}
      #om-ss .ss-top{position:relative;z-index:2;display:flex;align-items:center;gap:10px;padding:14px 20px 6px;flex-wrap:wrap}
      #om-ss .ss-pill{display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:999px;background:rgba(12,14,24,.78);
        border:1.5px solid rgba(255,255,255,.22);font:800 11px/1 inherit;letter-spacing:.14em;color:#e8eef8;text-transform:uppercase}
      #om-ss .ss-mode{cursor:pointer;border-color:var(--ss-ac,#00E5FF);color:var(--ss-ac,#00E5FF);background:rgba(12,14,24,.88)}
      #om-ss .ss-mode:active{transform:scale(.94)}
      #om-ss .ss-stat{margin-left:auto;display:flex;align-items:center;gap:14px;font:800 12px/1 var(--o-din,inherit);letter-spacing:.14em;color:#e6ecf8;
        text-shadow:0 2px 10px rgba(0,0,0,.8)}
      #om-ss .ss-x{padding:7px 14px;border-radius:999px;border:1.5px solid rgba(255,255,255,.32);background:rgba(16,18,28,.85);
        color:#fff;font:900 11px/1 inherit;letter-spacing:.14em;cursor:pointer}
      #om-ss .ss-x:active{transform:scale(.92)}

      #om-ss .ss-mid{position:relative;z-index:2;flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
        padding:6px 22px;gap:12px;text-align:center}
      #om-ss .ss-art-box{position:relative;width:min(44vh,54vw,360px);aspect-ratio:1/1;border-radius:24px;padding:4px;
        background:var(--ss-card-c,#00E5FF);box-shadow:0 18px 54px rgba(0,0,0,.78),0 0 42px -6px var(--ss-card-c,#00E5FF);
        will-change:transform;transition:border-radius .3s ease}
      #om-ss .ss-art-box img{width:100%;height:100%;object-fit:cover;border-radius:20px;display:block;background:#05060c;pointer-events:none}
      #om-ss .ss-art-empty{width:100%;height:100%;border-radius:20px;background:#0c0e18;display:grid;place-items:center;
        font:800 14px/1.4 inherit;letter-spacing:.16em;color:#8e96b2;padding:20px;box-sizing:border-box}
      #om-ss .ss-badge{display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;background:rgba(10,12,22,.82);
        border:1.5px solid var(--ss-card-c,#00E5FF);font:800 11px/1 inherit;letter-spacing:.14em;color:#f4f8ff;text-transform:uppercase}
      #om-ss .ss-title{font:900 clamp(22px,4.2vw,40px)/1.08 inherit;letter-spacing:.04em;color:#fff;text-shadow:0 4px 20px rgba(0,0,0,.85);
        max-width:min(760px,90vw);overflow-wrap:break-word;text-wrap:balance}
      #om-ss .ss-artist{font:700 clamp(13px,2.2vw,20px)/1.15 inherit;letter-spacing:.18em;color:#cfd6ec;text-transform:uppercase;
        text-shadow:0 2px 12px rgba(0,0,0,.85)}
      #om-ss .ss-sub{font:700 11px/1.3 inherit;letter-spacing:.14em;color:#939cb8;text-transform:uppercase;max-width:90vw}

      /* Stage (Side-by-Side) Mode */
      #om-ss.m-stage .ss-mid{flex-direction:row;gap:28px;text-align:left;padding:10px 34px}
      #om-ss.m-stage .ss-art-box{width:min(54vh,42vw,420px)}
      #om-ss.m-stage .ss-meta{display:flex;flex-direction:column;align-items:flex-start;gap:10px;min-width:0;max-width:460px}
      #om-ss.m-stage .ss-title{text-align:left}
      @media (max-aspect-ratio:1/1){
        #om-ss.m-stage .ss-mid{flex-direction:column;text-align:center;gap:14px}
        #om-ss.m-stage .ss-meta{align-items:center}
        #om-ss.m-stage .ss-title{text-align:center}
      }

      /* Immersive Pulse Mode */
      #om-ss.m-pulse .ss-art-box{width:min(62vh,76vw,480px)}
      #om-ss.m-pulse .ss-badge,#om-ss.m-pulse .ss-sub,#om-ss.m-pulse .ss-dock{display:none}

      /* Edge-to-Edge Fullscreen Art Frame Mode (Cycles every 60s through all cards on board!) */
      #om-ss.m-artframe{background:#000}
      #om-ss.m-artframe canvas{display:none}
      #om-ss.m-artframe .ss-mid{position:fixed;inset:0;padding:0;margin:0;z-index:1}
      #om-ss.m-artframe .ss-art-box{position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;
        aspect-ratio:auto;border-radius:0!important;padding:0!important;background:#000!important;box-shadow:none!important;
        animation:ss-art-in .55s cubic-bezier(.16,1,.3,1) both}
      @keyframes ss-art-in{from{opacity:.25;transform:scale(1.04)}to{opacity:1;transform:scale(1)}}
      #om-ss.m-artframe .ss-art-box img{width:100%;height:100%;object-fit:cover;border-radius:0!important}
      #om-ss.m-artframe .ss-meta{display:none}
      #om-ss.m-artframe .ss-dock{display:none!important}
      #om-ss.m-artframe .ss-hint{display:none!important}
      #om-ss.m-artframe .ss-top{transition:opacity .32s ease,transform .32s ease;justify-content:flex-end}
      #om-ss.m-artframe .ss-top .ss-stat,
      #om-ss.m-artframe .ss-top > .ss-pill:first-child{display:none}
      #om-ss.m-artframe.ss-clean .ss-top{opacity:0;pointer-events:none;transform:translateY(-20px)}

      /* Bottom 5-Slot TV Gallery Strip */
      #om-ss .ss-dock{position:relative;z-index:2;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;
        padding:6px 18px 14px;max-width:1180px;width:100%;margin:0 auto;box-sizing:border-box}
      #om-ss .ss-card{position:relative;display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:14px;
        background:rgba(12,14,24,.84);border:2px solid var(--sc,#ffffff28);cursor:pointer;min-width:0;overflow:hidden;
        transition:transform .2s cubic-bezier(.16,1,.3,1),border-color .16s ease}
      #om-ss .ss-card.on{border-color:#fff;background:rgba(28,32,52,.94);transform:translateY(-4px);box-shadow:0 8px 24px rgba(0,0,0,.65)}
      #om-ss .ss-card.emp{opacity:.38;cursor:default}
      #om-ss .ss-card img{width:40px;height:40px;border-radius:8px;object-fit:cover;flex:none;background:#000}
      #om-ss .ss-card .stx{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
      #om-ss .ss-card .stx small{font:800 9px/1 inherit;letter-spacing:.12em;color:var(--sc,#aaa);text-transform:uppercase}
      #om-ss .ss-card .stx b{font:800 11.5px/1.15 inherit;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-ss .ss-card .stx span{font:600 10px/1.1 inherit;color:#9da5bf;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-ss .ss-card .smtr{position:absolute;left:0;right:0;bottom:0;height:3px;background:var(--sc,#fff);transform-origin:left center;transform:scaleX(0)}
      #om-ss .ss-hint{position:relative;z-index:2;text-align:center;font:700 10px/1 inherit;letter-spacing:.18em;color:rgba(255,255,255,.46);
        padding-bottom:10px;text-transform:uppercase}
      /* Unfolded Foldable: shift title/artist/genres slightly lower & leave dedicated room above the 5-slot dock for lyrics */
      body.fold-tall #om-ss .ss-mid{justify-content:flex-start;padding-top:clamp(18px,3.6vh,42px);padding-bottom:clamp(108px,13vh,152px);gap:18px}
      body.fold-tall #om-ss .ss-art-box{width:min(38vh,56vw,380px)}
      body.fold-tall #om-ss .ss-meta{margin-top:16px;display:flex;flex-direction:column;align-items:center;gap:7px}
      body.fold-tall #om-ss.m-pulse .ss-mid{justify-content:center;padding-top:6px;padding-bottom:120px}
      body.fold-tall #om-ss.m-artframe .ss-mid{padding:0}
      @media (max-width:640px){
        #om-ss .ss-dock{gap:6px;padding:4px 10px 10px}
        #om-ss .ss-card{flex-direction:column;padding:5px;gap:4px;text-align:center}
        #om-ss .ss-card img{width:42px;height:42px}
        #om-ss .ss-card .stx span,#om-ss .ss-card .stx small{display:none}
      }

      /* Theme-Matched Screensaver Styling! */
      body.ui-m3 #om-ss{--ss-ac:var(--m3-pri,#D0BCFF);font-family:"Google Sans",Roboto,var(--o-avenir),sans-serif}
      body.ui-m3 #om-ss .ss-art-box{border-radius:42px;padding:6px;background:var(--m3-pri,#D0BCFF)}
      body.ui-m3 #om-ss .ss-art-box img{border-radius:36px}
      body.ui-m3 #om-ss .ss-pill,body.ui-m3 #om-ss .ss-x{background:var(--m3-surf-c,#21222E);border-color:color-mix(in srgb,var(--m3-pri) 30%,transparent)}
      body.ui-m3 #om-ss .ss-card{border-radius:22px;background:var(--m3-surf-c,#21222E)}
      body.ui-m3 #om-ss .ss-card.on{background:var(--m3-pri-c,#4F378B);border-color:var(--m3-pri,#D0BCFF)}

      body.ui-hyper #om-ss{--ss-ac:#FF2E4C}
      body.ui-hyper #om-ss .ss-art-box{border-radius:20px;background:#FF2E4C}
      body.ui-hyper #om-ss .ss-card{border-radius:16px;background:#151721}
      body.ui-hyper #om-ss .ss-card.on{border-color:#FF2E4C;background:#26131c}

      body.ui-solar #om-ss{--ss-ac:#FFD000}
      body.ui-solar #om-ss .ss-art-box{border-radius:26px;background:linear-gradient(135deg,#FFF7C2,#FFD000,#FF4D00,#B429FF)}
      body.ui-solar #om-ss .ss-card{background:#16081e}

      body.ui-vapor #om-ss{--ss-ac:#00F0FF}
      body.ui-vapor #om-ss .ss-art-box{border-radius:26px 8px 26px 8px;background:linear-gradient(135deg,#00F0FF,#FF2A85,#FFE600)}
      body.ui-vapor #om-ss .ss-art-box img{border-radius:22px 6px 22px 6px}
      body.ui-vapor #om-ss .ss-card{border-radius:16px 5px 16px 5px;background:#1f0938}

      body.ui-neo #om-ss{--ss-ac:#00E5FF}
      body.ui-neo #om-ss .ss-art-box{border-radius:28px 10px 28px 10px}
      body.ui-neo #om-ss .ss-art-box img{border-radius:24px 8px 24px 8px}
    `;
    document.head.appendChild(s);
  }

  function activePads(st) {
    return ((st && st.pads) || []).map((p, i) => p && p.top ? { slot: i, card: p.top } : null).filter(Boolean);
  }

  function pickFocus(st) {
    const filled = activePads(st);
    if (!filled.length) { focusSlot = -1; return null; }
    const hit = filled.find(x => x.slot === focusSlot);
    if (hit) return hit;
    focusSlot = filled[filled.length - 1].slot;
    return filled[filled.length - 1];
  }

  function ensureAllArtCatalog() {
    if (allArtCards || allArtLoading) return;
    allArtLoading = true;
    fetch('/api/cards').then(r => r.json()).then(list => {
      allArtLoading = false;
      const arr = (Array.isArray(list) ? list : []).filter(c => c && c.image);
      // Fisher-Yates shuffle so every session shows fresh DropMix artwork across the whole game
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      allArtCards = arr;
      allArtIdx = 0;
      if (open && currentMode().id === 'artframe') renderUi();
    }).catch(() => { allArtLoading = false; });
  }

  function stepFocus(dir) {
    if (currentMode().id === 'artframe' && allArtCards && allArtCards.length > 1) {
      allArtIdx = (allArtIdx + dir + allArtCards.length) % allArtCards.length;
      resetArtCycle();
      renderUi();
      return;
    }
    const filled = activePads(lastState);
    if (filled.length < 2) return;
    const idx = Math.max(0, filled.findIndex(x => x.slot === focusSlot));
    const next = filled[(idx + dir + filled.length) % filled.length];
    focusSlot = next.slot;
    resetArtCycle();
    renderUi();
  }

  function resetArtCycle() {
    clearInterval(artTimer);
    artTimer = null;
    if (!open || currentMode().id !== 'artframe') return;
    ensureAllArtCatalog();
    artTimer = setInterval(() => {
      if (!open || currentMode().id !== 'artframe' || document.hidden) return;
      if (allArtCards && allArtCards.length > 1) {
        allArtIdx = (allArtIdx + 1) % allArtCards.length;
        renderUi();
        return;
      }
      const filled = activePads(lastState);
      if (filled.length > 1) {
        const idx = Math.max(0, filled.findIndex(x => x.slot === focusSlot));
        focusSlot = filled[(idx + 1) % filled.length].slot;
        renderUi();
      }
    }, 60000);
  }

  function showArtChromeBriefly() {
    if (!el || currentMode().id !== 'artframe') return;
    el.classList.remove('ss-clean');
    clearTimeout(chromeTimer);
    chromeTimer = setTimeout(() => {
      if (open && el && currentMode().id === 'artframe') el.classList.add('ss-clean');
    }, 3000);
  }

  function clockStr() {
    const d = new Date();
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function renderUi() {
    if (!open || !el) return;
    const st = lastState || { pads: [], mix: {} };
    const mx = st.mix || {};
    const focused = pickFocus(st);
    const m = currentMode();
    const isArtFrame = m.id === 'artframe';
    if (isArtFrame) ensureAllArtCatalog();
    const c = (isArtFrame && allArtCards && allArtCards.length)
      ? allArtCards[allArtIdx % allArtCards.length]
      : (focused ? focused.card : null);
    const col = c ? (c.type === 'Wild' ? SLOT_FALLBACK[focused ? focused.slot : 2] : (STEM_COLORS[c.type] || '#00E5FF')) : '#00E5FF';
    const bpm = Math.round(mx.tempo || (c && c.bpm) || 0);
    const keyLbl = mx.key ? `${String(mx.key).replace('♭', 'b')} ${mx.minor ? 'MINOR' : 'MAJOR'}`
      : (c && c.key && c.key !== 'None' ? `${KEY_NAMES[c.key] || c.key} ${c.mode === 'Minor' ? 'MINOR' : 'MAJOR'}` : '');
    const wasClean = el.classList.contains('ss-clean');
    el.className = 'm-' + m.id + (m.id === 'artframe' && wasClean ? ' ss-clean' : '');

    const top = el.querySelector('#ss-top');
    const mid = el.querySelector('#ss-mid');
    const dock = el.querySelector('#ss-dock');
    const hint = el.querySelector('.ss-hint');
    if (hint) {
      hint.textContent = m.id === 'artframe'
        ? 'CYCLES EVERY 60s · SWIPE LEFT / RIGHT TO SKIP · TAP FOR CONTROLS'
        : 'SWIPE LEFT / RIGHT TO SWITCH CARD · TAP ANYWHERE TO EXIT';
    }
    if (top) {
      top.innerHTML = `<span class="ss-pill">OPENMIX VISUALIZER</span>
        <button class="ss-pill ss-mode" id="ss-mode">${m.label}</button>
        <div class="ss-stat">${bpm ? `<span>${bpm} BPM</span>` : ''}${keyLbl ? `<span>${esc(keyLbl)}</span>` : ''}<span id="ss-clk">${clockStr()}</span></div>
        <button class="ss-x" id="ss-exit">✕ EXIT</button>`;
      top.querySelector('#ss-mode').onclick = ev => {
        ev.stopPropagation();
        const modes = getModes();
        modeIdx = (modeIdx + 1) % modes.length;
        el.classList.toggle('ss-clean', currentMode().id === 'artframe');
        resetArtCycle();
        renderUi();
      };
      top.querySelector('#ss-exit').onclick = ev => { ev.stopPropagation(); close(); };
    }
    const midKey = `${m.id}|${c ? c.cid : 'none'}|${focused ? focused.slot : -1}`;
    if (mid && midKey !== lastMidKey) {
      lastMidKey = midKey;
      const subParts = c ? [c.deck, ...(c.genres || []).slice(0, 2), c.year, c.illustrator ? `ART BY ${c.illustrator}` : ''].filter(Boolean) : [];
      const rawArt = c ? `/art/${encodeURIComponent(c.image)}?q=hd` : '';
      mid.innerHTML = `
        <div class="ss-art-box" id="ss-art" style="--ss-card-c:${col}">
          ${c ? `<img id="ss-art-img" src="${rawArt}" alt="">` : `<div class="ss-art-empty">DROP CARDS TO START THE MIX</div>`}
        </div>
        <div class="ss-meta">
          ${c && focused && !isArtFrame ? `<div class="ss-badge" style="--ss-card-c:${col}">SLOT ${focused.slot + 1} · ${esc(c.type === 'Fx' ? 'FX' : c.type)}${c.power ? ` · LEVEL ${c.power}` : ''}</div>` : ''}
          <div class="ss-title">${c ? esc(c.name) : 'OPENMIX'}</div>
          <div class="ss-artist">${c ? esc(c.artist) : 'READY FOR DROPMIX'}</div>
          ${subParts.length ? `<div class="ss-sub">${esc(subParts.join(' · '))}</div>` : ''}
        </div>`;
    }
    const pads = st.pads || [];
    const dockKey = `${focusSlot}|` + [0, 1, 2, 3, 4].map(k => (pads[k] && pads[k].top && pads[k].top.cid) || '').join(',');
    if (dock && dockKey !== lastDockKey) {
      lastDockKey = dockKey;
      dock.innerHTML = [0, 1, 2, 3, 4].map(k => {
        const pc = pads[k] && pads[k].top;
        const sc = pc ? (pc.type === 'Wild' ? SLOT_FALLBACK[k] : (STEM_COLORS[pc.type] || SLOT_FALLBACK[k])) : '#444';
        if (!pc) return `<div class="ss-card emp" style="--sc:${SLOT_FALLBACK[k]}55"><div class="stx"><small>SLOT ${k + 1}</small><b>EMPTY</b></div></div>`;
        return `<div class="ss-card${focusSlot === k ? ' on' : ''}" data-sslot="${k}" style="--sc:${sc}">
          <img src="/art/${encodeURIComponent(pc.image)}" alt="">
          <div class="stx"><small>${esc(pc.type)}${pc.power ? ` L${pc.power}` : ''}</small><b>${esc(pc.name)}</b><span>${esc(pc.artist)}</span></div>
          <div class="smtr" data-ssmtr="${k}"></div>
        </div>`;
      }).join('');
      dock.querySelectorAll('[data-sslot]').forEach(cardEl => {
        cardEl.onclick = ev => { ev.stopPropagation(); focusSlot = +cardEl.dataset.sslot; renderUi(); };
      });
    }
  }

  function resizeCanvas() {
    if (!cvs) return;
    const sc = 0.5;
    cvs.width = Math.max(360, Math.round(window.innerWidth * sc));
    cvs.height = Math.max(200, Math.round(window.innerHeight * sc));
  }

  function drawFrame(now) {
    if (!open) return;
    rafId = requestAnimationFrame(drawFrame);
    if (!cvs || !ctx || document.hidden) { lastT = now; return; }
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;
    const w = cvs.width, h = cvs.height, cx = w * 0.5, cy = h * 0.46;
    const th = activeTheme();

    // Real live 5-stem spring physics & audio transient detection
    const aud = window.__neoAudio || { shown: [0, 0, 0, 0, 0] };
    const raw = aud.shown || [0, 0, 0, 0, 0];
    let instE = 0, loudK = 2, loudV = 0;
    for (let k = 0; k < 5; k++) {
      const target = Math.min(1, Math.pow(Math.max(0, raw[k] || 0), 0.55) * 1.15);
      const force = (target - stemSpring[k]) * 56;
      stemVel[k] = (stemVel[k] + force * dt) * Math.exp(-dt * 9.5);
      stemSpring[k] = Math.max(0, Math.min(1.25, stemSpring[k] + stemVel[k] * dt));
      instE += target;
      if (target > loudV) { loudV = target; loudK = k; }
    }
    instE = Math.min(1, instE * 0.28);
    fastE += (instE - fastE) * (1 - Math.exp(-dt * (instE > fastE ? 18 : 5)));
    slowE += (instE - slowE) * (1 - Math.exp(-dt * 1.6));
    const trans = Math.max(0, fastE - slowE);
    phase += dt * (0.5 + fastE * 2.2);

    // Theme-matched color palette
    let bgA = '#060816', bgB = '#03040b', c1 = '#00E5FF', c2 = '#FF1E8A', c3 = '#FFE600', lobes = 0;
    if (th === 'm3') {
      const cs = getComputedStyle(document.documentElement);
      bgA = (cs.getPropertyValue('--m3-surf') || '#12131A').trim();
      bgB = bgA;
      c1  = (cs.getPropertyValue('--m3-pri')  || '#D0BCFF').trim();
      c2  = (cs.getPropertyValue('--m3-ter')  || '#EFB8C8').trim();
      c3  = (cs.getPropertyValue('--m3-pri-c')|| '#4F378B').trim();
      lobes = 12;
    } else if (th === 'hyper') {
      bgA = '#141620'; bgB = '#090a0f'; c1 = '#FF2E4C'; c2 = '#FF7A59'; c3 = '#FFFFFF';
    } else if (th === 'solar') {
      bgA = '#1a0724'; bgB = '#06020b'; c1 = '#FFD000'; c2 = '#FF4D00'; c3 = '#B429FF';
    } else if (th === 'vapor') {
      bgA = '#250842'; bgB = '#090218'; c1 = '#00F0FF'; c2 = '#FF2A85'; c3 = '#FFE600';
    } else if (th === 'classic') {
      bgA = '#0a0b12'; bgB = '#030306'; c1 = '#00BFF3'; c2 = '#EB0C6D'; c3 = '#FFF100';
    }

    pulseCd = Math.max(0, pulseCd - dt);
    if (trans > 0.06 && fastE > 0.14 && pulseCd <= 0 && ripples.length < 4) {
      pulseCd = 0.26;
      ripples.push({ p: 0, col: loudK % 2 === 0 ? c1 : c2 });
    }

    // 1) Base Gradient
    const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.78);
    bg.addColorStop(0, bgA); bg.addColorStop(1, bgB);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

    // 2) Live 5-Stem Ambient Stage Pools
    ctx.save();
    const pCols = th === 'm3' ? [c1, c2, c3, c1, c2] : ['#FFF100', '#EB0C6D', c1, '#00BFF3', '#50B048'];
    for (let k = 0; k < 5; k++) {
      const st = stemSpring[k];
      const px = w * (0.12 + k * 0.19), py = h * (k % 2 === 0 ? 0.34 : 0.62);
      const rr = Math.min(w, h) * (0.34 + st * 0.28);
      const rg = ctx.createRadialGradient(px, py, 0, px, py, rr);
      rg.addColorStop(0, pCols[k]); rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.08 + st * 0.22;
      ctx.fillStyle = rg;
      ctx.fillRect(px - rr, py - rr, rr * 2, rr * 2);
    }

    // 3) Expanding Audio-Transient Rings (Scalloped on M3, Clean Circular/Halo on other themes!)
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.p += dt * 0.92;
      if (rp.p >= 1) { ripples.splice(i, 1); continue; }
      const ease = 1 - Math.pow(1 - rp.p, 2.4);
      const R = Math.min(w, h) * (0.16 + ease * 0.56);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rp.p * 0.6);
      ctx.strokeStyle = rp.col; ctx.globalAlpha = (1 - rp.p) * 0.55; ctx.lineWidth = 2.6;
      ctx.beginPath();
      const segs = lobes ? 64 : 48;
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const rad = lobes ? R * (1 + 0.08 * Math.sin(a * lobes)) : R;
        if (s === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad); else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath(); ctx.stroke(); ctx.restore();
    }

    // 4) Live Stem-Reactive Spectrum Bars across Lower Stage (especially bold in Stage Mode!)
    const barCount = 25, bw = w / barCount;
    const isStage = currentMode().id === 'stage';
    for (let i = 0; i < barCount; i++) {
      const u = i / (barCount - 1);
      const st = stemSpring[Math.min(4, Math.floor(u * 5))];
      const bh = (6 + st * h * (isStage ? 0.34 : 0.16)) * (0.65 + 0.35 * Math.sin(i * 0.8 + phase * 2.4));
      ctx.fillStyle = pCols[Math.min(4, Math.floor(u * 5))];
      ctx.globalAlpha = isStage ? (0.16 + st * 0.34) : (0.08 + st * 0.18);
      ctx.fillRect(i * bw + 2, h - bh, bw - 4, bh);
    }

    // 5) Floating Bokeh Motes
    const boost = 1 + fastE * 2.0;
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      m.y -= m.vy * dt * boost;
      m.x += (m.vx + Math.sin(now * 0.001 + m.ph) * 0.006) * dt;
      if (m.y < -0.05) { m.y = 1.05; m.x = Math.random(); }
      if (m.x < -0.05) m.x = 1.05; if (m.x > 1.05) m.x = -0.05;
      ctx.fillStyle = pCols[m.k];
      ctx.globalAlpha = 0.22 + stemSpring[m.k] * 0.45;
      ctx.beginPath(); ctx.arc(m.x * w, m.y * h, m.r * (0.85 + stemSpring[m.k] * 0.45), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // 6) Smooth Music-Reactive Hop + Scale on the Showcased Art Box & Bottom Slot Meters!
    const artEl = el && el.querySelector('#ss-art');
    if (artEl) {
      if (currentMode().id === 'artframe') {
        const scl = (1.01 + fastE * 0.045).toFixed(4);
        artEl.style.transform = `scale(${scl})`;
      } else {
        const fLv = focusSlot >= 0 ? stemSpring[focusSlot] : fastE;
        const hop = -(fLv * 14).toFixed(1);
        const scl = (1 + fLv * 0.045).toFixed(4);
        artEl.style.transform = `translate3d(0,${hop}px,0) scale(${scl})`;
      }
    }
    if (el) {
      for (let k = 0; k < 5; k++) {
        const mtr = el.querySelector(`[data-ssmtr="${k}"]`);
        if (mtr) mtr.style.transform = `scaleX(${Math.min(1, stemSpring[k]).toFixed(3)})`;
      }
    }
  }

  function launch(st) {
    if (!isVisualizerAllowed()) return;
    if (st) lastState = st;
    if (open) { renderUi(); return; }
    ensureStyle();
    open = true;
    lastMidKey = '';
    lastDockKey = '';
    el = document.createElement('div');
    el.id = 'om-ss';
    el.innerHTML = `<canvas id="om-ss-cvs"></canvas><div class="ss-top" id="ss-top"></div><div class="ss-mid" id="ss-mid"></div><div class="ss-dock" id="ss-dock"></div><div class="ss-hint">SWIPE LEFT / RIGHT TO SWITCH CARD · TAP ANYWHERE TO EXIT</div>`;
    document.body.appendChild(el);
    cvs = el.querySelector('#om-ss-cvs');
    ctx = cvs.getContext('2d', { alpha: false });
    resizeCanvas();

    let sx = null, sy = null, didSwipe = false;
    el.onpointerdown = ev => {
      if (ev.target.closest('button, .ss-card')) { sx = null; return; }
      sx = ev.clientX; sy = ev.clientY; didSwipe = false;
    };
    el.onpointerup = ev => {
      if (sx == null) return;
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      sx = sy = null;
      if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        didSwipe = true;
        stepFocus(dx < 0 ? 1 : -1);
      } else if (!didSwipe) {
        if (currentMode().id === 'artframe' && el.classList.contains('ss-clean')) {
          showArtChromeBriefly();
        } else {
          close();
        }
      }
    };
    renderUi();
    resetArtCycle();
    if (currentMode().id === 'artframe') el.classList.add('ss-clean');
    lastT = performance.now();
    rafId = requestAnimationFrame(drawFrame);
  }

  function close() {
    if (!open) return;
    open = false;
    clearInterval(artTimer); artTimer = null;
    clearTimeout(chromeTimer); chromeTimer = null;
    cancelAnimationFrame(rafId);
    if (el) { el.remove(); el = null; }
    cvs = null; ctx = null;
    lastActivityAt = performance.now();
  }

  function onState(st) {
    lastState = st;
    const tops = ((st && st.pads) || []).map(p => p && p.top ? p.top.cid : null);
    if (lastKnownTops) {
      tops.forEach((cid, i) => { if (cid && cid !== lastKnownTops[i]) focusSlot = i; });
    }
    lastKnownTops = tops;
    if (open) renderUi();
  }

  // Track user interaction for idle auto-screensaver
  const bump = () => { lastActivityAt = performance.now(); };
  ['pointerdown', 'keydown', 'wheel'].forEach(ev => window.addEventListener(ev, bump, { passive: true }));
  window.addEventListener('resize', () => {
    if (open && !isVisualizerAllowed()) { close(); return; }
    resizeCanvas();
    if (open) renderUi();
  });

  // Idle auto-launch check (only on PC or Unfolded foldable phones, while actively playing music!)
  setInterval(() => {
    if (open) {
      if (!isVisualizerAllowed()) { close(); return; }
      const clk = document.getElementById('ss-clk');
      if (clk) clk.textContent = clockStr();
      return;
    }
    if (!isVisualizerAllowed()) return;
    const sec = getTimeoutSec();
    if (!sec || document.hidden) return;
    if (window.__menu || document.getElementById('dc-layer') || document.getElementById('dk-layer') || document.getElementById('us-layer')) return;
    const mid = (lastState && lastState.mode && lastState.mode.id) || '';
    if (mid !== 'freestyle' && mid !== 'mixplay') return;
    if (!activePads(lastState).length) return;
    if ((performance.now() - lastActivityAt) >= sec * 1000) launch(lastState);
  }, 1500);

  window.OMScreensaver = {
    open: () => { if (isVisualizerAllowed()) launch(lastState); },
    close,
    isOpen: () => open,
    isAllowed: isVisualizerAllowed,
    step: stepFocus,
    cycleMode: () => { document.getElementById('ss-mode')?.click(); },
    onState,
    getTimeoutSec,
    setTimeoutSec,
    label: () => {
      const s = getTimeoutSec();
      return !s ? 'OFF' : s < 60 ? s + ' SEC' : (s / 60) + ' MIN';
    },
    cycleTimeout: () => {
      const opts = [0, 30, 60, 90, 180];
      const cur = getTimeoutSec();
      const next = opts[(opts.indexOf(cur) + 1) % opts.length];
      setTimeoutSec(next);
      lastActivityAt = performance.now();
      return next;
    },
  };
})();
