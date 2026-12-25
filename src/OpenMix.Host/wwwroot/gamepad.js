// OpenMix — PS5 DualSense & Xbox Controller Engine
// Features:
//  • Native Windows HID (PS5 DualSense / Edge / DS4 USB & Bluetooth) + XInput bridge (/api/gamepad/state & /api/gamepad/rumble)
//  • Browser Gamepad API fallback with DirectInput Sony normalization & continuous auto-detect
//  • Unmistakable animated glowing console focus cursor (#om-gp-cursor) tracking whatever you are hovered on
//    (Freestyle 5 slots, Digital Cards grid, Home/Mode Select, Settings, Pause Menu, Collection, Modals!)
(() => {
  let rafId = 0;
  let activeGpIdx = -1; // >=0 for browser Gamepad API, -2 for native Windows HID/XInput bridge
  let nativePad = null;
  let nativePollBusy = false;
  let lastNativeFetchAt = 0;
  let nativeAvailable = true;
  let kind = 'xbox'; // 'ps' | 'xbox'
  let padLabel = 'Xbox Controller';
  let slot = 0;
  let gridIdx = 0;
  let freestyleTopBar = false;
  let topBarIdx = 0;
  let prevLtDown = false;
  let prevRtDown = false;
  let menuEl = null; // currently focused menu/modal element
  let volBadgeText = '';
  let volBadgeUntil = 0;
  let helpOpen = false;
  let lastFx = '';
  let lastVolSent = 0;
  let lastRStickAt = 0;
  let lastNavAt = 0;
  let lastPadHint = '';
  let lastRumbleAt = 0;
  let prevBassVu = 0;
  const prevBtn = new Array(20).fill(false);

  const MENU_SELECTOR = [
    '.mn-btn', '.mn-play', '.mn-mbtn',
    '.st-row.link', '.st-links span',
    '.pz-m', '.fi-btn',
    '.col-tile', '.mx-slide', '.dk-card', '.us-card',
    '.ic-tile', '.bg-chip', '.bg-m3', '.bg-btn', '.cb-chip', '.cb-btn',
    '.rm-btn', '.rm-item', '.rm-tile', '.rm-card',
    '.cf-btn', '.cn-close',
    '.o-icon', '.f-chev', '.bd-pill', '.f-qpill',
    'button:not([disabled])', '[data-a]'
  ].join(',');

  function getRumbleMode() {
    const s = window.OMSettings && window.OMSettings();
    return (s && s.controllerRumble) ? String(s.controllerRumble).toLowerCase() : 'strong';
  }
  function rumblePulse(strong, durationMs, weak) {
    const mode = getRumbleMode();
    if (mode === 'off' || activeGpIdx === -1) return;
    const scale = mode === 'light' ? 0.45 : 1.0;
    const sMag = Math.max(0, Math.min(1, (strong || 0) * scale));
    const wMag = Math.max(0, Math.min(1, (weak != null ? weak : (strong || 0) * 0.65) * scale));
    const dur = Math.max(25, Math.min(280, durationMs || 70));

    if (activeGpIdx === -2) {
      postJson('/api/gamepad/rumble', { strong: sMag, weak: wMag, durationMs: dur }).catch(() => {});
      return;
    }

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads[activeGpIdx];
    const act = gp && (gp.vibrationActuator || (gp.hapticActuators && gp.hapticActuators[0]));
    if (!act) return;
    try {
      if (typeof act.playEffect === 'function') {
        act.playEffect('dual-rumble', { startDelay: 0, duration: dur, strongMagnitude: sMag, weakMagnitude: wMag }).catch(() => {});
      } else if (typeof act.pulse === 'function') {
        act.pulse(sMag, dur);
      }
    } catch {}
  }

  const GLYPHS = {
    ps:   { a: '✕', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', view: 'CREATE', menu: 'OPTIONS', l3: 'L3', name: 'PS5 DualSense' },
    xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', view: 'VIEW',   menu: 'MENU',    l3: 'LS', name: 'Xbox Controller' },
  };
  const g = () => GLYPHS[kind];

  function detectKind(id) {
    const s = String(id || '').toLowerCase();
    if (s.includes('dualsense') || s.includes('dualshock') || s.includes('playstation') || s.includes('054c') || s.includes('wireless controller')) return 'ps';
    return 'xbox';
  }

  function readBrowserGamepad(gp) {
    const rawBtns = gp.buttons || [];
    const rawAxes = gp.axes || [];
    const isPs = detectKind(gp.id) === 'ps';
    const nonStdPs = isPs && gp.mapping !== 'standard' && rawBtns.length >= 10;

    if (!nonStdPs) {
      const btns = new Array(16).fill(false);
      for (let i = 0; i < Math.min(16, rawBtns.length); i++)
        btns[i] = !!(rawBtns[i] && (rawBtns[i].pressed || rawBtns[i].value > 0.55));
      const lt = rawBtns[6] ? rawBtns[6].value : 0;
      const rt = rawBtns[7] ? rawBtns[7].value : 0;
      return {
        kind: isPs ? 'ps' : 'xbox',
        name: isPs ? 'PS5 DualSense' : 'Xbox Controller',
        buttons: btns,
        triggers: [lt, rt],
        axes: [rawAxes[0] || 0, rawAxes[1] || 0, rawAxes[2] || 0, rawAxes[3] || 0],
      };
    }

    const bp = idx => !!(rawBtns[idx] && (rawBtns[idx].pressed || rawBtns[idx].value > 0.55));
    const lt = rawAxes.length > 3 ? Math.max(0, (rawAxes[3] + 1) * 0.5) : (bp(6) ? 1 : 0);
    const rt = rawAxes.length > 4 ? Math.max(0, (rawAxes[4] + 1) * 0.5) : (bp(7) ? 1 : 0);
    let dUp = bp(12), dDown = bp(13), dLeft = bp(14), dRight = bp(15);
    if (rawAxes.length > 9) {
      const pov = rawAxes[9];
      if (pov <= 1.05 && pov >= -1.05) {
        if (Math.abs(pov - (-1.0)) < 0.2 || Math.abs(pov - (-0.714)) < 0.16 || Math.abs(pov - 1.0) < 0.16) dUp = true;
        if (Math.abs(pov - (-0.428)) < 0.18 || Math.abs(pov - (-0.714)) < 0.16 || Math.abs(pov - (-0.143)) < 0.16) dRight = true;
        if (Math.abs(pov - 0.143) < 0.18 || Math.abs(pov - (-0.143)) < 0.16 || Math.abs(pov - 0.428) < 0.16) dDown = true;
        if (Math.abs(pov - 0.714) < 0.18 || Math.abs(pov - 0.428) < 0.16 || Math.abs(pov - 1.0) < 0.16) dLeft = true;
      }
    }
    return {
      kind: 'ps',
      name: 'PS5 DualSense',
      buttons: [bp(1), bp(2), bp(0), bp(3), bp(4), bp(5), bp(6) || lt > 0.35, bp(7) || rt > 0.35, bp(8), bp(9), bp(10), bp(11), dUp, dDown, dLeft, dRight],
      triggers: [lt, rt],
      axes: [rawAxes[0] || 0, rawAxes[1] || 0, rawAxes[2] || 0, rawAxes[5] != null ? rawAxes[5] : (rawAxes[3] || 0)],
    };
  }

  function ensureStyle() {
    if (document.getElementById('om-gp-style')) return;
    const st = document.createElement('style');
    st.id = 'om-gp-style';
    st.textContent = `
      @keyframes om-gp-pulse {
        0%, 100% { box-shadow: 0 0 0 2px rgba(255,255,255,.95), 0 0 22px 4px var(--gpc, #00E5FF), inset 0 0 18px 2px var(--gpc-in, rgba(0,229,255,.28)); }
        50%      { box-shadow: 0 0 0 3px #fff, 0 0 34px 8px var(--gpc, #00E5FF), inset 0 0 26px 4px var(--gpc-in, rgba(0,229,255,.42)); }
      }
      #om-gp-cursor {
        position: fixed; z-index: 9690; pointer-events: none;
        border: 3.5px solid var(--gpc, #00E5FF);
        border-radius: 16px;
        background: rgba(0, 229, 255, 0.07);
        animation: om-gp-pulse 1.15s ease-in-out infinite;
        transition: left 85ms cubic-bezier(.22,1,.36,1), top 85ms cubic-bezier(.22,1,.36,1),
                    width 85ms cubic-bezier(.22,1,.36,1), height 85ms cubic-bezier(.22,1,.36,1),
                    opacity 140ms ease;
        box-sizing: border-box;
      }
      #om-gp-cursor.card-mode {
        --gpc: #FFF100;
        --gpc-in: rgba(255, 241, 0, 0.28);
        background: rgba(255, 241, 0, 0.07);
      }
      #om-gp-cursor.ps-mode:not(.card-mode) {
        --gpc: #38C6FF;
        --gpc-in: rgba(56, 198, 255, 0.32);
      }
      #om-gp-cursor .tag {
        position: absolute; left: 50%; top: -28px; transform: translateX(-50%);
        padding: 4px 11px; border-radius: 999px;
        background: rgba(8, 12, 22, 0.94); border: 1.5px solid var(--gpc, #00E5FF);
        color: #fff; font: 900 11px/1 var(--o-avenir, system-ui, sans-serif);
        letter-spacing: .12em; white-space: nowrap;
        box-shadow: 0 4px 16px rgba(0,0,0,.7);
      }
      #om-gp-cursor.tag-bottom .tag { top: auto; bottom: -28px; }

      #om-gp-hud{position:fixed;left:16px;bottom:14px;z-index:9400;display:flex;align-items:center;gap:10px;padding:7px 14px;border-radius:999px;
        background:rgba(10,12,20,.88);border:1.5px solid rgba(255,255,255,.26);color:#eef4ff;font:800 11.5px/1.1 var(--o-avenir,system-ui,sans-serif);
        letter-spacing:.09em;box-shadow:0 8px 26px rgba(0,0,0,.6);cursor:pointer;user-select:none;transition:opacity .2s ease,transform .2s ease}
      #om-gp-hud:hover{border-color:#00E5FF}
      #om-gp-hud .dot{width:8px;height:8px;border-radius:50%;background:#39FF9E;box-shadow:0 0 10px #39FF9E;flex:none}
      #om-gp-hud.ps .dot{background:#38B6FF;box-shadow:0 0 10px #38B6FF}
      #om-gp-hud .k{display:inline-block;padding:2px 6px;border-radius:5px;background:rgba(255,255,255,.14);color:#fff;font-weight:900;margin-right:2px}
      #om-gp-hud .sep{opacity:.35}
      #om-gp-hud.fx-on{border-color:#FF3D8B;box-shadow:0 0 22px rgba(255,61,139,.55)}

      #om-gp-help{position:fixed;inset:0;z-index:9700;background:rgba(4,6,14,.82);display:grid;place-items:center;padding:24px;
        font-family:var(--o-avenir,system-ui,sans-serif);color:#fff}
      #om-gp-help .box{width:min(640px,94vw);background:#101322;border:1.5px solid rgba(255,255,255,.22);border-radius:20px;padding:22px 26px;
        box-shadow:0 24px 70px rgba(0,0,0,.85)}
      #om-gp-help h3{margin:0 0 14px;font-size:17px;letter-spacing:.14em;text-transform:uppercase;display:flex;align-items:center;justify-content:space-between}
      #om-gp-help .grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 20px;font-size:13px}
      #om-gp-help .row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 10px;border-radius:10px;background:rgba(255,255,255,.05)}
      #om-gp-help .row b{color:#00E5FF;font-weight:900;letter-spacing:.08em;white-space:nowrap}
      #om-gp-help .row span{color:#d5dcf0;font-weight:600;text-align:right}
      #om-gp-help .foot{margin-top:14px;text-align:center;font-size:11px;letter-spacing:.12em;color:#8e98b4}

      .gp-slot-focus{filter:brightness(1.12) !important}
      .gp-card-focus{transform:translateY(-3px) scale(1.03) !important;z-index:4 !important}
    `;
    document.head.appendChild(st);
  }

  function postJson(url, body) {
    if (window.OMPost) return window.OMPost(url, body);
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  }
  function toast(msg) {
    if (window.OMToast) window.OMToast(msg);
  }

  // ---- Determine current UI context: 'saber' | 'ss' | 'vinyl' | 'cards' | 'freestyle' | 'menu' ----
  function getTopModalContainer() {
    for (const id of ['cf-layer', 'cn-layer', 'bg-layer', 'cb-layer', 'ic-layer', 'rm-layer', 'cs-layer', 'dk-zoom', 'dk-layer', 'om-discord-modal', 'pc-remote-layer']) {
      const el = document.getElementById(id);
      if (el && el.offsetParent !== null) return el;
    }
    // Pause overlay or Card Info overlay inside stage
    const pause = document.querySelector('.o-pause, .pz-wrap, #o-pause');
    if (pause && isVisible(pause)) return pause;
    const fi = document.querySelector('.fi-card, .fi-ov, #f-info .fi-box');
    if (fi && isVisible(fi)) return fi;
    return null;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.08 || cs.pointerEvents === 'none') return false;
    return true;
  }

  function getFreestyleSlots() {
    const els = [...document.querySelectorAll('#f-slots .o-slots .o-slot, #mv-slots .o-slots .o-slot')].filter(isVisible);
    return els.length >= 5 ? els.slice(0, 5) : [];
  }

  function getFreestyleTopBarItems() {
    const raw = [...document.querySelectorAll('#f-base .o-topbar [data-a], .o-topbar [data-a]')].filter(isVisible);
    const seen = new Set();
    const out = [];
    for (const el of raw) {
      if (seen.has(el)) continue;
      seen.add(el);
      out.push(el);
    }
    out.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return out;
  }

  function topBarLabel(el) {
    if (!el) return '';
    const act = el.dataset.a || '';
    const map = {
      'menu': 'MENU',
      'f-rec': 'RECORD MIX',
      'ss-open': 'VISUALIZER',
      'f-muteall': 'MUTE AUDIO',
      'connect': 'CONNECT PHONE',
      'mix-save': 'SAVE MIX',
      'board': 'BOARD',
      'tv-audio': 'TV AUDIO',
    };
    return map[act] || (el.getAttribute('title') || el.textContent || 'TOP BAR').trim().toUpperCase().slice(0, 18);
  }

  function enterFreestyleTopBar(fromSlotEl) {
    const items = getFreestyleTopBarItems();
    if (!items.length) return false;
    freestyleTopBar = true;
    if (fromSlotEl && isVisible(fromSlotEl)) {
      const sr = fromSlotEl.getBoundingClientRect();
      const sx = sr.left + sr.width / 2;
      let bestI = 0, bestD = Infinity;
      items.forEach((it, i) => {
        const r = it.getBoundingClientRect();
        const d = Math.abs((r.left + r.width / 2) - sx);
        if (d < bestD) { bestD = d; bestI = i; }
      });
      topBarIdx = bestI;
    } else {
      topBarIdx = Math.max(0, Math.min(items.length - 1, topBarIdx));
    }
    rumblePulse(0.14, 24, 0.25);
    syncFocusRings();
    renderHud();
    return true;
  }

  function stepCardFilter(dir) {
    const pills = [...document.querySelectorAll('#dc-types [data-dcty]')];
    if (!pills.length) return;
    let cur = pills.findIndex(p => p.classList.contains('on'));
    if (cur < 0) cur = 0;
    const next = (cur + (dir > 0 ? 1 : pills.length - 1)) % pills.length;
    pills[next].click();
    pills[next].scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    gridIdx = 0;
    const label = (pills[next].textContent || pills[next].dataset.dcty || '').trim().toUpperCase();
    toast(`FILTER: ${label}`);
    rumblePulse(0.18, 30, 0.3);
    setTimeout(syncFocusRings, 30);
  }

  function getContext() {
    if (helpOpen) return 'help';
    if (window.OMDropBeat && window.OMDropBeat.isOpen()) return 'saber';
    if (window.OMScreensaver && window.OMScreensaver.isOpen()) return 'ss';
    if (window.OMVinylCrate && window.OMVinylCrate.isOpen()) return 'vinyl';
    if (window.OMDigital && window.OMDigital.isOpen()) return 'cards';
    if (getTopModalContainer()) return 'menu';
    if (getFreestyleSlots().length === 5) return 'freestyle';
    return 'menu';
  }

  function getMenuFocusables() {
    const scope = getTopModalContainer() || document.body;
    const raw = [...scope.querySelectorAll(MENU_SELECTOR)];
    const seen = new Set();
    const out = [];
    for (const el of raw) {
      if (seen.has(el)) continue;
      if (el.id === 'om-gp-hud' || el.closest('#om-gp-hud,#om-gp-help,#om-gp-cursor')) continue;
      if (!isVisible(el)) continue;
      // Skip hidden back-stage containers when a modal is open
      seen.add(el);
      out.push(el);
    }
    return out;
  }

  function ensureMenuFocus() {
    const list = getMenuFocusables();
    if (!list.length) { menuEl = null; return null; }
    if (menuEl && list.includes(menuEl)) return menuEl;
    // Prefer primary/center items first (e.g. first .st-row, .mn-mbtn, .pz-m, .mn-play)
    menuEl = list.find(el => el.matches('.mn-play,.mn-mbtn,.st-row.link,.pz-m,.fi-btn,.col-tile,.dk-card,.rm-item,.rm-tile,.cf-btn')) || list[0];
    return menuEl;
  }

  function moveMenuSpatial(dx, dy) {
    const list = getMenuFocusables();
    if (!list.length) return;
    const cur = ensureMenuFocus();
    if (!cur) return;
    const cr = cur.getBoundingClientRect();
    const cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2;

    let best = null, bestScore = Infinity;
    for (const el of list) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const ex = r.left + r.width / 2, ey = r.top + r.height / 2;
      const vx = ex - cx, vy = ey - cy;
      // Must move in the requested direction
      const primary = dx !== 0 ? vx * dx : vy * dy;
      if (primary <= 6) continue;
      const ortho = dx !== 0 ? Math.abs(vy) : Math.abs(vx);
      // Strongly prefer aligned elements along the same row/column
      const score = primary + ortho * 2.6;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (!best) {
      // Wrap sequentially if at the edge
      const idx = list.indexOf(cur);
      const step = (dx > 0 || dy > 0) ? 1 : -1;
      best = list[(idx + step + list.length) % list.length];
    }
    if (best) {
      menuEl = best;
      best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      rumblePulse(0.12, 24, 0.22);
    }
  }

  // ---- Floating Animated Focus Cursor (#om-gp-cursor) ----
  function hideCursor() {
    const cur = document.getElementById('om-gp-cursor');
    if (cur) cur.style.opacity = '0';
  }

  function positionCursor(targetEl, label, isCard) {
    ensureStyle();
    let cur = document.getElementById('om-gp-cursor');
    if (!cur) {
      cur = document.createElement('div');
      cur.id = 'om-gp-cursor';
      cur.innerHTML = '<div class="tag"></div>';
      document.body.appendChild(cur);
    }
    if (!targetEl || !isVisible(targetEl)) {
      cur.style.opacity = '0';
      return;
    }
    const r = targetEl.getBoundingClientRect();
    const pad = isCard ? 4 : 6;
    const left = Math.max(2, r.left - pad);
    const top = Math.max(2, r.top - pad);
    const w = Math.min(window.innerWidth - 4, r.width + pad * 2);
    const h = Math.min(window.innerHeight - 4, r.height + pad * 2);

    cur.style.left = left + 'px';
    cur.style.top = top + 'px';
    cur.style.width = w + 'px';
    cur.style.height = h + 'px';
    cur.style.opacity = '1';
    cur.classList.toggle('card-mode', !!isCard);
    cur.classList.toggle('ps-mode', kind === 'ps');
    cur.classList.toggle('tag-bottom', top < 34);

    const tag = cur.querySelector('.tag');
    if (tag) {
      if (label) { tag.textContent = label; tag.style.display = ''; }
      else { tag.style.display = 'none'; }
    }
  }

  function clearFocusRings() {
    document.querySelectorAll('.gp-slot-focus').forEach(el => el.classList.remove('gp-slot-focus'));
    document.querySelectorAll('.gp-card-focus').forEach(el => el.classList.remove('gp-card-focus'));
    hideCursor();
  }

  function syncFocusRings() {
    if (activeGpIdx === -1) { clearFocusRings(); return; }
    const ctx = getContext();
    const gl = g();

    if (ctx === 'saber' || ctx === 'ss' || ctx === 'vinyl' || ctx === 'help') {
      clearFocusRings();
      return;
    }

    if (ctx === 'cards') {
      document.querySelectorAll('.gp-slot-focus').forEach(el => el.classList.remove('gp-slot-focus'));
      const cards = [...document.querySelectorAll('#dc-grid .dc-card')];
      if (!cards.length) { hideCursor(); return; }
      gridIdx = Math.max(0, Math.min(cards.length - 1, gridIdx));
      cards.forEach((c, i) => c.classList.toggle('gp-card-focus', i === gridIdx));
      positionCursor(cards[gridIdx], `${gl.a} DROP ON SLOT ${slot + 1}`, true);
      return;
    }

    document.querySelectorAll('.gp-card-focus').forEach(el => el.classList.remove('gp-card-focus'));

    if (ctx === 'freestyle') {
      if (freestyleTopBar) {
        document.querySelectorAll('.gp-slot-focus').forEach(el => el.classList.remove('gp-slot-focus'));
        const items = getFreestyleTopBarItems();
        if (items.length) {
          topBarIdx = Math.max(0, Math.min(items.length - 1, topBarIdx));
          const it = items[topBarIdx];
          positionCursor(it, `${topBarLabel(it)} · ${gl.a}`, false);
          return;
        }
        freestyleTopBar = false;
      }
      const slots = getFreestyleSlots();
      if (slots.length === 5) {
        slots.forEach((el, i) => el.classList.toggle('gp-slot-focus', i === slot));
        const lbl = (performance.now() < volBadgeUntil && volBadgeText)
          ? volBadgeText
          : `SLOT ${slot + 1} · ${gl.a} CARDS`;
        positionCursor(slots[slot], lbl, false);
        return;
      }
    } else {
      freestyleTopBar = false;
    }

    // Menu / Settings / Pause / Collection / Modals
    document.querySelectorAll('.gp-slot-focus').forEach(el => el.classList.remove('gp-slot-focus'));
    const target = ensureMenuFocus();
    if (target) {
      positionCursor(target, `${gl.a} SELECT`, false);
    } else {
      hideCursor();
    }
  }

  function renderHud() {
    ensureStyle();
    let hud = document.getElementById('om-gp-hud');
    if (activeGpIdx === -1) {
      if (hud) hud.remove();
      clearFocusRings();
      return;
    }
    if (!hud) {
      hud = document.createElement('div');
      hud.id = 'om-gp-hud';
      hud.title = 'Controller Controls (Click for full button map)';
      hud.onclick = toggleHelp;
      document.body.appendChild(hud);
    }
    const gl = g();
    const ctx = getContext();
    const fxTxt = lastFx ? ` · <span style="color:#FF5DA2">FX: ${lastFx.toUpperCase()}</span>` : '';
    hud.className = (kind === 'ps' ? 'ps' : 'xbox') + (lastFx ? ' fx-on' : '');
    let hint;
    if (ctx === 'ss') {
      hint = `<span class="k">◀▶</span>CARD <span class="sep">·</span> <span class="k">${gl.lb}</span>MODE <span class="sep">·</span> <span class="k">${gl.b}</span>EXIT`;
    } else if (ctx === 'cards') {
      hint = `SLOT ${slot + 1} <span class="sep">·</span> <span class="k">${gl.a}</span>DROP <span class="sep">·</span> <span class="k">${gl.lt}/${gl.rt}</span>FILTER <span class="sep">·</span> <span class="k">${gl.lb}/${gl.rb}</span>SLOT <span class="sep">·</span> <span class="k">${gl.b}</span>CLOSE`;
    } else if (ctx === 'menu') {
      hint = `<span class="k">D-PAD/STICK</span>MOVE <span class="sep">·</span> <span class="k">${gl.a}</span>SELECT <span class="sep">·</span> <span class="k">${gl.b}</span>BACK <span class="sep">·</span> <span class="k">${gl.l3}</span>HELP`;
    } else if (freestyleTopBar) {
      hint = `TOP BAR <span class="sep">·</span> <span class="k">◀▶</span>MOVE <span class="sep">·</span> <span class="k">${gl.a}</span>CLICK <span class="sep">·</span> <span class="k">▼ / ${gl.b}</span>SLOTS`;
    } else {
      hint = `SLOT ${slot + 1} <span class="sep">·</span> <span class="k">${gl.a}</span>CARDS <span class="sep">·</span> <span class="k">${gl.x}</span>MUTE <span class="sep">·</span> <span class="k">${gl.y}</span>CLEAR <span class="sep">·</span> <span class="k">${gl.rb}</span>DM <span class="sep">·</span> <span class="k">R3/▲</span>TOP BAR <span class="sep">·</span> <span class="k">${gl.l3}</span>HELP${fxTxt}`;
    }
    if (hint !== lastPadHint) {
      lastPadHint = hint;
      hud.innerHTML = `<i class="dot"></i><span>${kind === 'ps' ? 'PS5' : 'XBOX'}</span><span class="sep">|</span><span>${hint}</span>`;
    }
  }

  function toggleHelp() {
    helpOpen = !helpOpen;
    const old = document.getElementById('om-gp-help');
    if (!helpOpen) { if (old) old.remove(); return; }
    ensureStyle();
    const gl = g();
    const el = document.createElement('div');
    el.id = 'om-gp-help';
    el.innerHTML = `<div class="box">
      <h3><span>🎮 ${padLabel || gl.name} Controls</span><span style="font-size:11px;color:#8e98b4">PRESS ${gl.b} OR ${gl.l3} TO CLOSE</span></h3>
      <div class="grid">
        <div class="row"><b>D-Pad / L-Stick</b><span>Navigate Menus, Slots 1–5 & Cards</span></div>
        <div class="row"><b>D-Pad ▲ / ▼ (Freestyle)</b><span>Live Slot Volume Fader</span></div>
        <div class="row"><b>${gl.a}</b><span>Select / Open Cards / Drop Card</span></div>
        <div class="row"><b>${gl.x}</b><span>Mute / Unmute Selected Slot</span></div>
        <div class="row"><b>${gl.y}</b><span>Clear Slot (or Smart Mix in Cards)</span></div>
        <div class="row"><b>${gl.b}</b><span>Back / Close Modal / Exit Vis</span></div>
        <div class="row"><b>${gl.rb}</b><span>Trigger DropMix Transition</span></div>
        <div class="row"><b>${gl.lb}</b><span>Open / Cycle Visualizer Mode</span></div>
        <div class="row"><b>Hold ${gl.lt} / ${gl.rt}</b><span>Live FX (Freestyle) · Switch Filters (Cards)</span></div>
        <div class="row"><b>R3 · ▲ (Empty/Max)</b><span>Focus Freestyle Top Bar Icons</span></div>
        <div class="row"><b>Right Stick ▲▼ / ◀▶</b><span>Nudge BPM / Step Musical Key</span></div>
        <div class="row"><b>${gl.view}</b><span>Start / Stop Live Audio Recording</span></div>
        <div class="row"><b>${gl.menu}</b><span>Toggle Pause Menu</span></div>
      </div>
      <div class="foot">Works automatically over USB or Bluetooth on Windows PC & Android</div>
    </div>`;
    el.onclick = () => toggleHelp();
    document.body.appendChild(el);
  }

  function gridColumns() {
    const cards = [...document.querySelectorAll('#dc-grid .dc-card')];
    if (cards.length < 2) return 1;
    const y0 = cards[0].getBoundingClientRect().top;
    let cols = 1;
    for (let i = 1; i < cards.length; i++) {
      if (Math.abs(cards[i].getBoundingClientRect().top - y0) < 10) cols++;
      else break;
    }
    return Math.max(1, cols);
  }

  function moveGrid(delta) {
    const cards = [...document.querySelectorAll('#dc-grid .dc-card')];
    if (!cards.length) return;
    gridIdx = Math.max(0, Math.min(cards.length - 1, gridIdx + delta));
    cards[gridIdx]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    syncFocusRings();
    rumblePulse(0.12, 24, 0.22);
  }

  function stepSlotVolume(dir) {
    const now = performance.now();
    if (now - lastVolSent < 110) return;
    lastVolSent = now;
    const st = window.OMState && window.OMState();
    const cur = st && st.mix && Array.isArray(st.mix.volumes) ? Number(st.mix.volumes[slot]) : 0.683;
    const next = Math.max(0, Math.min(1, Math.round((cur + dir * 0.08) * 100) / 100));
    postJson('/api/studio', { action: 'volume', slot, value: next });
    volBadgeText = `SLOT ${slot + 1} · VOL ${Math.round(next * 100)}%`;
    volBadgeUntil = now + 1400;
    toast(`SLOT ${slot + 1} VOL · ${Math.round(next * 100)}%`);
  }

  function toggleSlotMute() {
    const st = window.OMState && window.OMState();
    const cur = st && st.mix && Array.isArray(st.mix.volumes) ? Number(st.mix.volumes[slot]) : 0.683;
    const muted = cur <= 0.02;
    const next = muted ? 0.683 : 0;
    postJson('/api/studio', { action: 'volume', slot, value: next });
    volBadgeText = `SLOT ${slot + 1} · ${muted ? 'UNMUTED' : 'MUTED'}`;
    volBadgeUntil = performance.now() + 1400;
    toast(`SLOT ${slot + 1} ${muted ? 'UNMUTED' : 'MUTED'}`);
  }

  function handleBackButton() {
    if (window.__omBack && window.__omBack()) return;
    const backBtn = document.querySelector('[data-a="back"], [data-a="resume"], #rm-close, #dk-close, #dc-close');
    if (backBtn && isVisible(backBtn)) backBtn.click();
  }

  function handleButtonPress(b) {
    const ctx = getContext();
    if (b === 10) { toggleHelp(); return; }
    if (b === 11) {
      if (ctx === 'freestyle') {
        if (freestyleTopBar) { freestyleTopBar = false; rumblePulse(0.12, 22, 0.2); syncFocusRings(); renderHud(); }
        else enterFreestyleTopBar(getFreestyleSlots()[slot]);
      } else toggleHelp();
      return;
    }
    if (ctx === 'help') { if (b === 1 || b === 0) toggleHelp(); return; }

    if (ctx === 'saber') {
      if (b === 9 || b === 8 || b === 1) { window.OMDropBeat.close(); return; }
      if (b === 3) { document.getElementById('db-mix')?.click(); return; }
      return;
    }

    if (ctx === 'vinyl') {
      if (b === 1) { window.OMVinylCrate.close(); return; }
      if (b === 14) { window.OMVinylCrate.step(-1); rumblePulse(0.2, 35, 0.35); return; }
      if (b === 15) { window.OMVinylCrate.step(1); rumblePulse(0.2, 35, 0.35); return; }
      if (b === 0) { window.OMVinylCrate.togglePlay(); rumblePulse(0.35, 55, 0.4); return; }
      return;
    }

    if (b === 8) { window.OMRecord?.toggle(); return; }
    if (b === 9) {
      const pauseBtn = document.querySelector('[data-a="menu"], [data-a="resume"]');
      if (pauseBtn) pauseBtn.click();
      return;
    }

    if (ctx === 'ss') {
      if (b === 1) { window.OMScreensaver.close(); return; }
      if (b === 4) { window.OMScreensaver.cycleMode?.(); return; }
      if (b === 14) { window.OMScreensaver.step?.(-1); return; }
      if (b === 15) { window.OMScreensaver.step?.(1); return; }
      if (b === 5) { postJson('/api/button', {}); toast('DROPMIX TRANSITION'); return; }
      return;
    }

    if (ctx === 'cards') {
      if (b === 1) { window.OMDigital.close(); return; }
      if (b === 0) {
        const cards = [...document.querySelectorAll('#dc-grid .dc-card')];
        cards[gridIdx]?.click();
        rumblePulse(0.32, 48, 0.4);
        return;
      }
      if (b === 4) { slot = (slot + 4) % 5; window.OMDigital.setPad(slot); toast(`TARGET SLOT ${slot + 1}`); return; }
      if (b === 5) { slot = (slot + 1) % 5; window.OMDigital.setPad(slot); toast(`TARGET SLOT ${slot + 1}`); return; }
      if (b === 3) { document.getElementById('dc-rand')?.click(); return; }
      if (b === 2) {
        const smartBtn = document.querySelector('#dc-types [data-dcty="SMART"]');
        const allBtn = document.querySelector('#dc-types [data-dcty="ALL"]');
        if (smartBtn && !smartBtn.classList.contains('on')) smartBtn.click();
        else allBtn?.click();
        gridIdx = 0;
        return;
      }
      if (b === 14) { moveGrid(-1); return; }
      if (b === 15) { moveGrid(1); return; }
      if (b === 12) { moveGrid(-gridColumns()); return; }
      if (b === 13) { moveGrid(gridColumns()); return; }
      return;
    }

    // Universal Menu / Settings / Pause / Collection / Modal navigation
    if (ctx === 'menu') {
      if (b === 14) { moveMenuSpatial(-1, 0); syncFocusRings(); return; }
      if (b === 15) { moveMenuSpatial(1, 0); syncFocusRings(); return; }
      if (b === 12) { moveMenuSpatial(0, -1); syncFocusRings(); return; }
      if (b === 13) { moveMenuSpatial(0, 1); syncFocusRings(); return; }
      if (b === 0) {
        const target = ensureMenuFocus();
        if (target) { target.click(); rumblePulse(0.28, 42, 0.35); }
        return;
      }
      if (b === 1) { handleBackButton(); return; }
      return;
    }

    // Freestyle Top Bar navigation
    if (freestyleTopBar) {
      const items = getFreestyleTopBarItems();
      if (!items.length) { freestyleTopBar = false; }
      else {
        if (b === 14) { topBarIdx = (topBarIdx + items.length - 1) % items.length; rumblePulse(0.12, 22, 0.22); syncFocusRings(); renderHud(); return; }
        if (b === 15) { topBarIdx = (topBarIdx + 1) % items.length; rumblePulse(0.12, 22, 0.22); syncFocusRings(); renderHud(); return; }
        if (b === 13 || b === 1) { freestyleTopBar = false; rumblePulse(0.12, 22, 0.2); syncFocusRings(); renderHud(); return; }
        if (b === 0) {
          const target = items[topBarIdx];
          if (target) { target.click(); rumblePulse(0.28, 42, 0.35); }
          return;
        }
        if (b === 5) { postJson('/api/button', {}); toast('DROPMIX TRANSITION'); return; }
        return;
      }
    }

    // Freestyle / Stage slot controls
    if (b === 14) { slot = (slot + 4) % 5; rumblePulse(0.14, 26, 0.25); syncFocusRings(); renderHud(); return; }
    if (b === 15) { slot = (slot + 1) % 5; rumblePulse(0.14, 26, 0.25); syncFocusRings(); renderHud(); return; }
    if (b === 12) {
      const st = window.OMState && window.OMState();
      const pad = st && st.pads && st.pads[slot];
      const curVol = st && st.mix && Array.isArray(st.mix.volumes) ? Number(st.mix.volumes[slot]) : 0.683;
      if (!pad || !pad.top || curVol >= 0.98) { enterFreestyleTopBar(getFreestyleSlots()[slot]); return; }
      stepSlotVolume(1); return;
    }
    if (b === 13) { stepSlotVolume(-1); return; }
    if (b === 0) { gridIdx = 0; window.OMDigital?.openForSlot(slot); rumblePulse(0.28, 42, 0.35); renderHud(); return; }
    if (b === 2) { toggleSlotMute(); return; }
    if (b === 3) { postJson('/api/digital/clear', { pad: slot }); toast(`CLEARED SLOT ${slot + 1}`); return; }
    if (b === 5) { postJson('/api/button', {}); toast('DROPMIX TRANSITION'); return; }
    if (b === 4) { window.OMScreensaver?.open(); renderHud(); return; }
    if (b === 1) { handleBackButton(); return; }
  }

  function fetchNativeState(force) {
    if (!nativeAvailable || nativePollBusy) return;
    const now = performance.now();
    const interval = activeGpIdx === -2 ? 16 : 900;
    if (!force && now - lastNativeFetchAt < interval) return;
    lastNativeFetchAt = now;
    nativePollBusy = true;
    fetch('/api/gamepad/state')
      .then(r => {
        if (r.status === 404) { nativeAvailable = false; return null; }
        return r.ok ? r.json() : null;
      })
      .then(d => {
        if (!d) return;
        const wasConnected = activeGpIdx === -2;
        if (d.connected) {
          nativePad = d;
          if (!wasConnected) {
            activeGpIdx = -2;
            kind = d.kind === 'ps' ? 'ps' : 'xbox';
            padLabel = d.name || g().name;
            toast(`🎮 ${padLabel.toUpperCase()} CONNECTED`);
            renderHud();
            syncFocusRings();
            if (!rafId) rafId = requestAnimationFrame(poll);
          } else {
            kind = d.kind === 'ps' ? 'ps' : 'xbox';
            padLabel = d.name || g().name;
          }
        } else if (wasConnected) {
          nativePad = null;
          activeGpIdx = -1;
          if (lastFx) { lastFx = ''; postJson('/api/studio', { action: 'fxpad', fx: '' }); }
          renderHud();
          toast('CONTROLLER DISCONNECTED');
        }
      })
      .catch(() => {})
      .finally(() => { nativePollBusy = false; });
  }

  function processPadSnapshot(snap) {
    const now = performance.now();
    const btns = snap.buttons || [];
    for (let i = 0; i < Math.min(16, btns.length); i++) {
      if (i === 6 || i === 7) continue;
      const down = !!btns[i];
      if (down && !prevBtn[i]) handleButtonPress(i);
      prevBtn[i] = down;
    }

    const lt = (snap.triggers && snap.triggers[0]) || 0;
    const rt = (snap.triggers && snap.triggers[1]) || 0;
    const ctxPre = getContext();

    // Digital Cards drawer: L2 / R2 triggers switch between card type filters (ALL, SMART, WILD, LEAD, LOOP, BEAT, BASS, FX)!
    const ltDown = lt > 0.45;
    const rtDown = rt > 0.45;
    if (ctxPre === 'cards') {
      if (ltDown && !prevLtDown) stepCardFilter(-1);
      if (rtDown && !prevRtDown) stepCardFilter(1);
    }
    prevLtDown = ltDown;
    prevRtDown = rtDown;

    // Live DSP FX on L2 / R2 only outside Digital Cards drawer so switching card filters doesn't fire FX
    const wantFx = ctxPre === 'cards' ? '' : (lt > 0.35 && rt > 0.35) ? 'echo' : lt > 0.35 ? 'filter' : rt > 0.35 ? 'crush' : '';
    if (wantFx !== lastFx) {
      lastFx = wantFx;
      postJson('/api/studio', { action: 'fxpad', fx: wantFx });
      if (wantFx) rumblePulse(0.32, 65, 0.55);
      renderHud();
    }

    if (getRumbleMode() !== 'off') {
      const vu = window.__neoAudio && window.__neoAudio.shown;
      if (vu && vu.length >= 5) {
        const kickBass = Math.max(Number(vu[3]) || 0, Number(vu[4]) || 0);
        const rise = kickBass - prevBassVu;
        prevBassVu = kickBass * 0.72 + prevBassVu * 0.28;
        if (wantFx && now - lastRumbleAt > 95) {
          lastRumbleAt = now;
          const depth = Math.max(lt, rt);
          rumblePulse(0.18 + depth * 0.28, 85, 0.35 + depth * 0.45);
        } else if (rise > 0.14 && kickBass > 0.32 && now - lastRumbleAt > 145) {
          lastRumbleAt = now;
          rumblePulse(Math.min(0.95, 0.32 + kickBass * 0.55), 70, 0.16);
        }
      }
    }

    const axes = snap.axes || [0, 0, 0, 0];
    const ctx = getContext();
    if (ctx === 'saber') {
      window.OMDropBeat.setSaberStick?.('left', axes[0] || 0, axes[1] || 0);
      window.OMDropBeat.setSaberStick?.('right', axes[2] || 0, axes[3] || 0);
      renderHud();
      hideCursor();
      return;
    }

    const lx = axes[0] || 0, ly = axes[1] || 0;
    if (Math.abs(lx) > 0.55 && now - lastNavAt > 180) {
      lastNavAt = now;
      if (ctx === 'ss') window.OMScreensaver?.step?.(lx > 0 ? 1 : -1);
      else if (ctx === 'cards') moveGrid(lx > 0 ? 1 : -1);
      else if (ctx === 'menu') moveMenuSpatial(lx > 0 ? 1 : -1, 0);
      else if (ctx === 'freestyle' && freestyleTopBar) {
        const items = getFreestyleTopBarItems();
        if (items.length) {
          topBarIdx = (topBarIdx + (lx > 0 ? 1 : items.length - 1)) % items.length;
          rumblePulse(0.12, 22, 0.22);
        }
      }
      else if (ctx === 'freestyle') { slot = (slot + (lx > 0 ? 1 : 4)) % 5; rumblePulse(0.14, 24, 0.22); }
    }
    if (Math.abs(ly) > 0.55 && now - lastNavAt > (ctx === 'freestyle' && !freestyleTopBar ? 120 : 175)) {
      lastNavAt = now;
      if (ctx === 'cards') moveGrid(ly > 0 ? gridColumns() : -gridColumns());
      else if (ctx === 'menu') moveMenuSpatial(0, ly > 0 ? 1 : -1);
      else if (ctx === 'freestyle' && freestyleTopBar) {
        if (ly > 0.55) { freestyleTopBar = false; rumblePulse(0.12, 22, 0.2); }
      }
      else if (ctx === 'freestyle') {
        if (ly < -0.55) {
          const st = window.OMState && window.OMState();
          const pad = st && st.pads && st.pads[slot];
          const curVol = st && st.mix && Array.isArray(st.mix.volumes) ? Number(st.mix.volumes[slot]) : 0.683;
          if (!pad || !pad.top || curVol >= 0.98) enterFreestyleTopBar(getFreestyleSlots()[slot]);
          else stepSlotVolume(1);
        } else {
          stepSlotVolume(-1);
        }
      }
    }

    if (ctx === 'freestyle') {
      const rx = axes[2] || 0, ry = axes[3] || 0;
      if (Math.abs(ry) > 0.65 && now - lastRStickAt > 260) {
        lastRStickAt = now;
        const delta = ry < 0 ? 2 : -2;
        postJson('/api/studio', { action: 'tempoStep', value: delta });
        toast(`BPM ${delta > 0 ? '+2' : '-2'}`);
      } else if (Math.abs(rx) > 0.65 && now - lastRStickAt > 360) {
        lastRStickAt = now;
        const delta = rx > 0 ? 1 : -1;
        postJson('/api/studio', { action: 'key', value: delta });
        toast(`KEY ${delta > 0 ? '+1' : '-1'}`);
      }
    }

    renderHud();
    syncFocusRings();
  }

  function poll() {
    if (activeGpIdx === -2) {
      fetchNativeState(false);
      if (nativePad && nativePad.connected) {
        processPadSnapshot(nativePad);
        rafId = requestAnimationFrame(poll);
        return;
      }
      activeGpIdx = -1;
      rafId = 0;
      renderHud();
      return;
    }

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = (activeGpIdx >= 0 && pads[activeGpIdx]) ? pads[activeGpIdx] : [...pads].find(Boolean);
    if (!gp) {
      activeGpIdx = -1;
      rafId = 0;
      if (lastFx) { lastFx = ''; postJson('/api/studio', { action: 'fxpad', fx: '' }); }
      renderHud();
      return;
    }
    activeGpIdx = gp.index;
    const snap = readBrowserGamepad(gp);
    kind = snap.kind;
    padLabel = snap.name;
    processPadSnapshot(snap);
    rafId = requestAnimationFrame(poll);
  }

  function scanForControllers() {
    if (activeGpIdx === -2) return;
    fetchNativeState(false);
    if (activeGpIdx === -2) return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = [...pads].find(Boolean);
    if (!gp) return;
    activeGpIdx = gp.index;
    kind = detectKind(gp.id);
    padLabel = g().name;
    if (!rafId) {
      toast(`🎮 ${padLabel.toUpperCase()} CONNECTED`);
      renderHud();
      syncFocusRings();
      rafId = requestAnimationFrame(poll);
    }
  }

  window.addEventListener('gamepadconnected', e => {
    if (activeGpIdx === -2) return;
    activeGpIdx = e.gamepad.index;
    kind = detectKind(e.gamepad.id);
    padLabel = g().name;
    toast(`🎮 ${padLabel.toUpperCase()} CONNECTED`);
    renderHud();
    syncFocusRings();
    if (!rafId) rafId = requestAnimationFrame(poll);
  });

  window.addEventListener('gamepaddisconnected', () => {
    if (activeGpIdx === -2) return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const next = [...pads].find(Boolean);
    if (next) {
      activeGpIdx = next.index;
      kind = detectKind(next.id);
      padLabel = g().name;
      renderHud();
    } else {
      activeGpIdx = -1;
      if (lastFx) { lastFx = ''; postJson('/api/studio', { action: 'fxpad', fx: '' }); }
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      renderHud();
      toast('CONTROLLER DISCONNECTED');
    }
  });

  setTimeout(scanForControllers, 500);
  setInterval(scanForControllers, 900);
  window.OMGamepad = { isConnected: () => activeGpIdx !== -1, kind: () => kind, toggleHelp, pulse: rumblePulse };
})();
