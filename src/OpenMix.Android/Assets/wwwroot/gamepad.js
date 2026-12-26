// OpenMix — PS5 DualSense & Xbox Controller Engine
// Features:
//  • Native Windows HID (PS5 DualSense / Edge / DS4 USB & Bluetooth) + XInput bridge (/api/gamepad/state & /api/gamepad/rumble)
//  • Browser Gamepad API fallback with DirectInput Sony normalization & continuous auto-detect
//  • Circular Virtual Mouse Cursor (#om-gp-dot) in Menus, Settings, Collection, Pause & Modals (L-Stick moves, R-Stick scrolls, X/A clicks/drags!)
//  • Automatically switches to Glowing Highlight Box (#om-gp-cursor) inside Gamemodes (Freestyle Slots + Top Bar & Digital Cards)
//  • Smooth accelerated hold-to-scroll on BOTH Left Stick & D-Pad in Digital Cards + L2/R2 filter switching!
(() => {
  let rafId = 0;
  let lastFrameAt = 0;
  let activeGpIdx = -1; // >=0 for browser Gamepad API, -2 for native Windows HID/XInput bridge
  let nativePad = null;
  let nativePollBusy = false;
  let lastNativeFetchAt = 0;
  let nativeAvailable = true;
  let kind = 'xbox'; // 'ps' | 'xbox'
  let padLabel = 'Xbox Controller';

  // Gamemode highlight state
  let slot = 0;
  let studioItemIdx = 0;      // index into getStudioTargets() when Studio panel is open (splits Wild cards into 2 sliders!)
  let freestyleZone = 'slots'; // 'slots' | 'topbar' | 'studiobar'
  let studioBarIdx = 0;
  let gridIdx = 0;
  let topBarIdx = 0;
  let prevLtDown = false;
  let prevRtDown = false;
  let volBadgeText = '';
  let volBadgeUntil = 0;
  const localVolMap = {};     // key -> { val, at } for silky 60fps trigger volume sliding
  let lastTrigVolPostAt = 0;
  let trigVolDirty = null;    // { slot, part, value } pending final flush on trigger release

  // Virtual circular mouse cursor state (used in Menus / Settings / Modals)
  let dotX = window.innerWidth * 0.5;
  let dotY = window.innerHeight * 0.5;
  let dotHovered = null;
  let dotDragging = false;
  let dotDragTarget = null;
  let lastCtx = '';
  let lastCursorEl = null;
  let cursorGlideUntil = 0;

  // Hold-to-repeat state for Digital Cards (supports BOTH Left Stick AND D-Pad!)
  let cardHoldDir = '';      // 'u' | 'd' | 'l' | 'r' | ''
  let cardHoldStartedAt = 0;
  let cardLastStepAt = 0;

  let helpOpen = false;
  let lastFx = '';
  let lastFxDepth = 0;
  let lastFocusSig = '';
  let lastFocusPostAt = 0;
  let prevTouchPressed = false;
  let lastScratchAt = 0;
  let lastVolSent = 0;
  let lastRStickAt = 0;
  let lastNavAt = 0;
  let lastPadHint = '';
  let lastRumbleAt = 0;
  let prevBassVu = 0;
  const prevBtn = new Array(20).fill(false);

  const CLICKABLE_SEL = 'button,a,input,select,label,[role="button"],[data-a],[data-rmuid],[data-rmpick],[data-rmchoose],[data-rmty],[data-dcty],[data-dcpad],[data-cid],[data-kick],.st-row.link,.st-links span,.mn-btn,.mn-play,.mn-mbtn,.pz-m,.fi-btn,.col-tile,.mx-slide,.dk-card,.us-card,.ic-tile,.bg-chip,.bg-m3,.bg-btn,.cb-chip,.cb-btn,.rm-btn,.rm-item,.rm-tile,.rm-card,.cf-btn,.cn-close,.o-icon,.f-chev,.bd-pill,.f-qpill,.f-track,.st-track';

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

  // Card-signature haptic pulse matching the hovered card's stem type & power level
  function pulseCardSignature(type, power) {
    const pScale = power === 1 ? 0.78 : (power === 2 ? 0.94 : 1.12);
    const t = String(type || '').toLowerCase();
    if (t === 'bass') rumblePulse(0.46 * pScale, 46, 0.08);
    else if (t === 'beat') rumblePulse(0.38 * pScale, 32, 0.24 * pScale);
    else if (t === 'lead') rumblePulse(0.08, 28, 0.42 * pScale);
    else if (t === 'loop') rumblePulse(0.24 * pScale, 36, 0.30 * pScale);
    else if (t === 'wild') rumblePulse(0.36 * pScale, 44, 0.44 * pScale);
    else rumblePulse(0.14, 24, 0.24);
  }
  function pulseHoveredSlot(k) {
    const st = window.OMState && window.OMState();
    const c = st && st.pads && st.pads[k] && st.pads[k].top;
    if (c) pulseCardSignature(c.type, c.power);
    else rumblePulse(0.10, 20, 0.18);
  }
  let lastHovCardEl = null;
  function pulseHoveredCardEl(el) {
    if (!el || el === lastHovCardEl) return;
    lastHovCardEl = el;
    const col = colorForCardEl(el);
    const type = col === 'wild' ? 'wild'
      : col === '#50B048' ? 'bass'
      : col === '#00BFF3' ? 'beat'
      : col === '#FFF100' ? 'lead'
      : col === '#EB0C6D' ? 'loop' : 'fx';
    const pips = el.querySelectorAll('.pips i').length || 2;
    pulseCardSignature(type, pips);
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
      @keyframes om-gp-ripple {
        0%   { transform: translate(-50%,-50%) scale(0.7); opacity: .95; }
        100% { transform: translate(-50%,-50%) scale(2.4); opacity: 0; }
      }

      /* Gamemode Highlight Box (Freestyle Slots, Freestyle Top Bar & Digital Cards) */
      #om-gp-cursor {
        position: fixed; z-index: 9690; pointer-events: none;
        border: 4px solid var(--gpc, #00E5FF);
        border-radius: 16px;
        background: var(--gpc-bg, rgba(0, 229, 255, 0.08));
        animation: om-gp-pulse 1.15s ease-in-out infinite;
        transition: left 70ms cubic-bezier(.22,1,.36,1), top 70ms cubic-bezier(.22,1,.36,1),
                    width 70ms cubic-bezier(.22,1,.36,1), height 70ms cubic-bezier(.22,1,.36,1),
                    border-color 110ms ease, background 110ms ease, opacity 120ms ease;
        box-sizing: border-box;
      }
      #om-gp-cursor.locked {
        transition: border-color 110ms ease, background 110ms ease, opacity 120ms ease !important;
      }
      #om-gp-cursor.wild-mode {
        border-color: #FFFFFF;
        box-shadow: 0 0 0 2px #fff, -8px 0 26px 4px #FFF100, 8px 0 26px 4px #00BFF3, 0 -8px 26px 4px #EB0C6D, 0 8px 26px 4px #50B048;
        animation: none;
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

      /* Circular Virtual Mouse Dot (Menus, Settings, Collection, Pause & Modals) */
      #om-gp-dot {
        position: fixed; z-index: 9850; pointer-events: none;
        width: 34px; height: 34px; border-radius: 50%;
        transform: translate(-50%, -50%) scale(1);
        border: 3px solid rgba(255, 255, 255, 0.95);
        background: radial-gradient(circle, rgba(255,255,255,.95) 0 4px, rgba(0,229,255,.32) 5px, rgba(0,229,255,.10) 100%);
        box-shadow: 0 0 0 2px rgba(0,0,0,.65), 0 0 18px 3px rgba(0,229,255,.75);
        transition: transform 90ms ease, width 90ms ease, height 90ms ease, border-color 90ms ease, box-shadow 90ms ease, opacity 120ms ease;
        box-sizing: border-box;
      }
      #om-gp-dot.ps {
        background: radial-gradient(circle, rgba(255,255,255,.95) 0 4px, rgba(56,198,255,.34) 5px, rgba(56,198,255,.10) 100%);
        box-shadow: 0 0 0 2px rgba(0,0,0,.65), 0 0 18px 3px rgba(56,198,255,.8);
      }
      #om-gp-dot.hover {
        width: 42px; height: 42px;
        border-color: #38C6FF;
        box-shadow: 0 0 0 2px #fff, 0 0 26px 6px rgba(56,198,255,.9);
      }
      #om-gp-dot.clicking {
        transform: translate(-50%, -50%) scale(0.76);
        border-color: #FFF100;
        box-shadow: 0 0 0 2px #fff, 0 0 28px 8px rgba(255,241,0,.95);
      }
      #om-gp-dot .dot-key {
        position: absolute; left: 50%; top: calc(100% + 6px); transform: translateX(-50%);
        padding: 2px 7px; border-radius: 999px;
        background: rgba(8,12,22,.92); border: 1.5px solid #38C6FF;
        color: #fff; font: 900 10px/1.1 var(--o-avenir,system-ui,sans-serif);
        letter-spacing: .1em; white-space: nowrap; opacity: 0; transition: opacity 90ms ease;
      }
      #om-gp-dot.hover .dot-key { opacity: 1; }
      .om-gp-dot-rip {
        position: fixed; z-index: 9849; pointer-events: none;
        width: 34px; height: 34px; border-radius: 50%;
        border: 3px solid #FFF100;
        animation: om-gp-ripple 280ms ease-out forwards;
      }

      #om-gp-hud{position:fixed;left:16px;bottom:14px;z-index:9400;display:flex;align-items:center;gap:10px;padding:7px 14px;border-radius:999px;
        background:rgba(10,12,20,.88);border:1.5px solid rgba(255,255,255,.26);color:#eef4ff;font:800 11.5px/1.1 var(--o-avenir,system-ui,sans-serif);
        letter-spacing:.09em;box-shadow:0 8px 26px rgba(0,0,0,.6);cursor:pointer;user-select:none;transition:opacity .2s ease,transform .2s ease}
      #om-gp-hud:hover{border-color:#00E5FF}
      #om-gp-hud .dot{width:8px;height:8px;border-radius:50%;background:#39FF9E;box-shadow:0 0 10px #39FF9E;flex:none}
      #om-gp-hud.ps .dot{background:#38B6FF;box-shadow:0 0 10px #38B6FF}
      #om-gp-hud .k{display:inline-block;padding:2px 6px;border-radius:5px;background:rgba(255,255,255,.14);color:#fff;font-weight:900;margin-right:2px}
      #om-gp-hud .sep{opacity:.35}
      #om-gp-hud.fx-on{border-color:#FF3D8B;box-shadow:0 0 22px rgba(255,61,139,.55)}

      /* DualSense Capacitive Touchpad Live DJ Scratch & XY FX HUD */
      #om-gp-xy{position:fixed;left:50%;bottom:62px;transform:translateX(-50%);z-index:9650;pointer-events:none;
        width:260px;height:124px;border-radius:18px;background:rgba(8,11,20,.9);border:2px solid #00E5FF;
        box-shadow:0 12px 40px rgba(0,0,0,.85),0 0 28px rgba(0,229,255,.4);display:none;overflow:hidden;
        font-family:var(--o-avenir,system-ui,sans-serif)}
      #om-gp-xy.on{display:block}
      #om-gp-xy .zones{position:absolute;inset:0;display:grid;grid-template-columns:1fr 1fr 1fr;opacity:.22}
      #om-gp-xy .zones i:nth-child(1){background:linear-gradient(180deg,#00E5FF,#0044ff)}
      #om-gp-xy .zones i:nth-child(2){background:linear-gradient(180deg,#C64BFF,#4a1080)}
      #om-gp-xy .zones i:nth-child(3){background:linear-gradient(180deg,#FF2D78,#8a0038)}
      #om-gp-xy .lbls{position:absolute;left:0;right:0;top:7px;display:grid;grid-template-columns:1fr 1fr 1fr;text-align:center;
        font:900 9.5px/1 inherit;letter-spacing:.12em;color:#fff;text-shadow:0 1px 6px #000}
      #om-gp-xy .sub{position:absolute;left:0;right:0;bottom:7px;text-align:center;font:800 9.5px/1 inherit;letter-spacing:.12em;color:#a8efff}
      #om-gp-xy .finger{position:absolute;width:26px;height:26px;border-radius:50%;transform:translate(-50%,-50%);
        background:radial-gradient(circle,#fff 0 5px,#00E5FF 6px,rgba(0,229,255,.15) 100%);
        box-shadow:0 0 0 2px #fff,0 0 22px 6px #00E5FF}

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

  function getTopModalContainer() {
    for (const id of ['om-cp-layer', 'om-cp-picker', 'cf-layer', 'cn-layer', 'bg-layer', 'cb-layer', 'ic-layer', 'rm-layer', 'cs-layer', 'dk-zoom', 'dk-layer', 'om-discord-modal', 'pc-remote-layer']) {
      const el = document.getElementById(id);
      if (el && el.offsetParent !== null) return el;
    }
    const pause = document.querySelector('.o-pause, .pz-wrap, #o-pause');
    if (pause && isVisible(pause)) return pause;
    const fi = document.querySelector('.f-info, #f-info .pz, .fi-card, .fi-ov, #f-info .fi-box');
    if (fi && isVisible(fi)) return fi;
    return null;
  }

  function isVisible(el, allowNoPointer) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.08) return false;
    if (!allowNoPointer && cs.pointerEvents === 'none') return false;
    return true;
  }

  const CARD_TYPE_COLORS = {
    Lead: '#FFF100',
    Loop: '#EB0C6D',
    Beat: '#00BFF3',
    Bass: '#50B048',
    Fx:   '#C64BFF',
    Wild: 'WILD',
  };
  const EMPTY_SLOT_COLORS = ['#FFF100', '#EB0C6D', '#00BFF3', '#2996FF', '#50B048'];

  function colorForSlot(k) {
    const st = window.OMState && window.OMState();
    const c = st && st.pads && st.pads[k] && st.pads[k].top;
    if (c && c.type && CARD_TYPE_COLORS[c.type]) return CARD_TYPE_COLORS[c.type];
    return EMPTY_SLOT_COLORS[k] || '#00E5FF';
  }

  function colorForCardEl(cardEl) {
    if (!cardEl) return '#FFF100';
    const bar = cardEl.querySelector('.bar');
    const bg = bar ? (bar.style.background || bar.style.backgroundColor || getComputedStyle(bar).backgroundColor) : '';
    if (bg && (bg.includes('gradient') || bg === 'rgb(255, 255, 255)' || bg.toLowerCase() === '#fff' || bg.toLowerCase() === '#ffffff'))
      return 'WILD';
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
    return '#FFF100';
  }

  function getFreestyleSlots() {
    const els = [...document.querySelectorAll('#f-slots .o-slots .o-slot, #mv-slots .o-slots .o-slot, #ov-slots .o-slots .o-slot, #sd-slots .o-slots .o-slot')].filter(isVisible);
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
      'menu': 'MENU', 'f-rec': 'RECORD MIX', 'ss-open': 'VISUALIZER',
      'f-muteall': 'MUTE AUDIO', 'connect': 'CONNECT PHONE', 'mix-save': 'SAVE MIX',
      'board': 'BOARD', 'tv-audio': 'TV AUDIO',
    };
    return map[act] || (el.getAttribute('title') || el.textContent || 'TOP BAR').trim().toUpperCase().slice(0, 18);
  }

  function isStudioOpen() {
    if (document.body.classList.contains('studio-open')) return true;
    const st = window.OMState && window.OMState();
    return !!(st && st.mix && st.mix.studioOpen);
  }

  function toggleStudioPanel(forceState) {
    const next = forceState != null ? (forceState ? 1 : 0) : (isStudioOpen() ? 0 : 1);
    postJson('/api/studio', { action: 'open', value: next });
    if (next) {
      freestyleZone = 'slots';
      // Align studioItemIdx with current slot
      setTimeout(() => {
        const items = getStudioTargets();
        const found = items.findIndex(x => x.slot === slot);
        if (found >= 0) studioItemIdx = found;
        syncVisuals(); renderHud();
      }, 90);
      toast('STUDIO MIXER OPEN · L2/R2 VOLUME');
    } else {
      freestyleZone = 'slots';
      toast('STUDIO MIXER CLOSED');
    }
    rumblePulse(0.2, 34, 0.3);
  }

  // Returns navigable targets in Freestyle when Studio is OPEN:
  // normal cards = 1 target (full slot), Wild cards in 2-color slots = 2 separate half-slider targets (.vh[data-vp="0"] & [data-vp="1"])!
  // NOTE: .vol has pointer-events:none in CSS so we pass allowNoPointer=true to isVisible()!
  function getStudioTargets() {
    const slots = getFreestyleSlots();
    const out = [];
    slots.forEach((slotEl, k) => {
      const halves = [...slotEl.querySelectorAll('.vol.vol-dual .vh[data-vp]')].filter(el => isVisible(el, true));
      if (halves.length === 2) {
        halves.forEach((vh, idx) => {
          const p = Number(vh.dataset.vp ?? idx);
          const lbl = (vh.querySelector('.vlbl')?.textContent || (p === 0 ? 'LEFT' : 'RIGHT')).trim().toUpperCase();
          const col = (vh.style.getPropertyValue('--vc') || '').trim()
            || (lbl === 'LEAD' ? '#FFF100' : lbl === 'LOOP' ? '#EB0C6D' : lbl === 'BEAT' ? '#00BFF3' : lbl === 'BASS' ? '#50B048' : '#FFFFFF');
          out.push({ slot: k, part: p, el: vh, label: `SLOT ${k + 1} · ${lbl}`, color: col });
        });
      } else {
        out.push({ slot: k, part: null, el: slotEl, label: `SLOT ${k + 1}`, color: colorForSlot(k) });
      }
    });
    return out;
  }

  function getStudioBarItems() {
    const raw = [...document.querySelectorAll('#f-bar [data-a]')].filter(isVisible);
    const seen = new Set();
    const out = [];
    for (const el of raw) {
      if (seen.has(el)) continue;
      seen.add(el);
      out.push(el);
    }
    out.sort((a, b) => {
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      if (Math.abs(ra.top - rb.top) > 28) return ra.top - rb.top;
      return ra.left - rb.left;
    });
    return out;
  }

  function studioBarLabel(el) {
    if (!el) return 'STUDIO';
    const act = el.dataset.a || '';
    const map = {
      'studio': 'CLOSE STUDIO',
      'kmode': 'MAJOR / MINOR',
      'f-tapbpm': 'TAP BPM',
      'f-dropmix': 'DROPMIX',
      'f-bpm-rst': 'RESET BPM',
      't-': 'BPM -',
      't+': 'BPM +',
      'k-': 'KEY -',
      'k+': 'KEY +',
    };
    return map[act] || (el.textContent || 'STUDIO').trim().toUpperCase().slice(0, 16);
  }

  function currentVolOf(k, part) {
    const key = `${k}:${part == null ? 'a' : part}`;
    const cached = localVolMap[key];
    if (cached && performance.now() - cached.at < 700) return cached.val;
    const st = window.OMState && window.OMState();
    if (part != null && st && st.mix && Array.isArray(st.mix.partVolumes) && Array.isArray(st.mix.partVolumes[k])) {
      const v = st.mix.partVolumes[k][part];
      if (v != null) return Number(v);
    }
    if (st && st.mix && Array.isArray(st.mix.volumes) && st.mix.volumes[k] != null) return Number(st.mix.volumes[k]);
    return 0.683;
  }

  function applySliderVisual(target, val) {
    if (!target || !target.el) return;
    const yp = ((1 - val) * 100).toFixed(1) + '%';
    const box = target.part != null ? target.el : target.el.querySelector('.vol');
    if (!box) return;
    const ln = box.querySelector('.ln'), sh = box.querySelector('.shade'), ti = box.querySelector('.tint');
    if (ln) ln.style.top = yp;
    if (sh) sh.style.height = yp;
    if (ti) ti.style.top = yp;
  }

  function adjustStudioTargetVolume(target, delta, now) {
    if (!target) return;
    const st = window.OMState && window.OMState();
    const pad = st && st.pads && st.pads[target.slot];
    if (!pad || !pad.top) return;
    const cur = currentVolOf(target.slot, target.part);
    const next = Math.max(0, Math.min(1, cur + delta));
    const key = `${target.slot}:${target.part == null ? 'a' : target.part}`;
    localVolMap[key] = { val: next, at: now };
    applySliderVisual(target, next);
    volBadgeText = `${target.label} · ${Math.round(next * 100)}%`;
    volBadgeUntil = now + 1100;
    trigVolDirty = { slot: target.slot, part: target.part, value: Math.round(next * 1000) / 1000 };
    if (now - lastTrigVolPostAt >= 55) {
      lastTrigVolPostAt = now;
      const body = target.part != null
        ? { action: 'volume', slot: target.slot, part: target.part, value: trigVolDirty.value }
        : { action: 'volume', slot: target.slot, value: trigVolDirty.value };
      postJson('/api/studio', body);
      trigVolDirty = null;
    }
  }

  function enterFreestyleTopBar(fromSlotEl) {
    const items = getFreestyleTopBarItems();
    if (!items.length) return false;
    freestyleZone = 'topbar';
    if (fromSlotEl && isVisible(fromSlotEl, true)) {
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
    syncVisuals();
    renderHud();
    return true;
  }

  function enterStudioBottomBar() {
    const items = getStudioBarItems();
    if (!items.length) return false;
    freestyleZone = 'studiobar';
    const kmIdx = items.findIndex(x => x.dataset.a === 'kmode');
    studioBarIdx = kmIdx >= 0 ? kmIdx : Math.max(0, Math.min(items.length - 1, studioBarIdx));
    rumblePulse(0.14, 24, 0.25);
    syncVisuals();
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
    setTimeout(syncVisuals, 30);
  }

  function updateTouchpadHud(tp, fxName) {
    ensureStyle();
    let box = document.getElementById('om-gp-xy');
    if (!tp || !tp.active) {
      if (box) box.classList.remove('on');
      return;
    }
    if (!box) {
      box = document.createElement('div');
      box.id = 'om-gp-xy';
      box.innerHTML = `<div class="zones"><i></i><i></i><i></i></div>
        <div class="lbls"><span>FILTER</span><span>ECHO</span><span>SCRATCH / CRUSH</span></div>
        <div class="finger" id="om-gp-xy-f"></div>
        <div class="sub" id="om-gp-xy-sub">DUALSENSE TOUCHPAD DJ · CLICK = DROPMIX</div>`;
      document.body.appendChild(box);
    }
    box.classList.add('on');
    const f = box.querySelector('#om-gp-xy-f');
    if (f) {
      f.style.left = (Math.max(0.04, Math.min(0.96, tp.x || 0.5)) * 100).toFixed(1) + '%';
      f.style.top = (Math.max(0.14, Math.min(0.86, tp.y || 0.5)) * 100).toFixed(1) + '%';
    }
    const sub = box.querySelector('#om-gp-xy-sub');
    if (sub) sub.textContent = `DUALSENSE DJ · ${(fxName || 'TOUCHPAD').toUpperCase()} · CLICK = DROPMIX`;
  }

  function getContext() {
    if (helpOpen) return 'help';
    if (window.OMDropHero && window.OMDropHero.isOpen()) return 'hero';
    if (window.OMDropBeat && window.OMDropBeat.isOpen()) return 'saber';
    if (window.OMCardStudio && window.OMCardStudio.isOpen()) return 'menu';
    if (window.OMScreensaver && window.OMScreensaver.isOpen()) return 'ss';
    if (window.OMDigital && window.OMDigital.isOpen()) return 'cards';
    if (getTopModalContainer()) return 'menu';
    if (getFreestyleSlots().length === 5) return 'freestyle';
    return 'menu';
  }

  // ---- Circular Virtual Mouse Dot (for ALL Menus, Settings, Pause, Collection & Modals) ----
  function ensureDot() {
    ensureStyle();
    let dot = document.getElementById('om-gp-dot');
    if (!dot) {
      dot = document.createElement('div');
      dot.id = 'om-gp-dot';
      dot.innerHTML = '<div class="dot-key"></div>';
      document.body.appendChild(dot);
    }
    return dot;
  }

  function hideDot() {
    const dot = document.getElementById('om-gp-dot');
    if (dot) dot.style.opacity = '0';
    if (dotDragging) releaseDotDrag();
  }

  function elementUnderDot() {
    const el = document.elementFromPoint(dotX, dotY);
    if (!el || el.closest('#om-gp-dot,#om-gp-cursor,#om-gp-hud')) return null;
    return el;
  }

  function updateDotPosition(dt, lx, ly, rx, ry, dLeft, dRight, dUp, dDown) {
    // Combine Left Stick (smooth non-linear speed curve) + D-Pad (fine cursor movement)
    let mx = 0, my = 0;
    const mag = Math.hypot(lx, ly);
    if (mag > 0.14) {
      const scaled = Math.pow(Math.min(1, (mag - 0.14) / 0.86), 1.55);
      const speed = 980 * scaled; // px/sec at full deflection
      mx += (lx / mag) * speed * dt;
      my += (ly / mag) * speed * dt;
    }
    const dSpeed = 420 * dt;
    if (dLeft) mx -= dSpeed;
    if (dRight) mx += dSpeed;
    if (dUp) my -= dSpeed;
    if (dDown) my += dSpeed;

    if (mx !== 0 || my !== 0) {
      dotX = Math.max(4, Math.min(window.innerWidth - 4, dotX + mx));
      dotY = Math.max(4, Math.min(window.innerHeight - 4, dotY + my));
    }

    // Right Stick scrolls the nearest scrollable panel under the cursor (Settings, Collection, Card Remapper, etc.)
    if (Math.abs(ry) > 0.2 || Math.abs(rx) > 0.2) {
      let cur = elementUnderDot();
      while (cur && cur !== document.body) {
        const cs = getComputedStyle(cur);
        const canY = (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight + 4;
        const canX = (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && cur.scrollWidth > cur.clientWidth + 4;
        if (canY || canX) {
          if (canY && Math.abs(ry) > 0.2) cur.scrollTop += ry * 900 * dt;
          if (canX && Math.abs(rx) > 0.2) cur.scrollLeft += rx * 900 * dt;
          break;
        }
        cur = cur.parentElement;
      }
    }

    // If holding X/A to drag (e.g. volume slider), dispatch pointermove/mousemove
    if (dotDragging) {
      const tgt = dotDragTarget || elementUnderDot() || document.body;
      const evInit = { bubbles: true, cancelable: true, clientX: dotX, clientY: dotY, buttons: 1, pointerId: 1, pointerType: 'mouse' };
      try {
        tgt.dispatchEvent(new PointerEvent('pointermove', evInit));
        tgt.dispatchEvent(new MouseEvent('mousemove', evInit));
      } catch {}
    }

    const rawEl = elementUnderDot();
    const clickEl = rawEl ? rawEl.closest(CLICKABLE_SEL) : null;
    if (clickEl !== dotHovered) {
      dotHovered = clickEl;
      if (clickEl) rumblePulse(0.06, 16, 0.14);
    }

    const dot = ensureDot();
    dot.style.left = dotX + 'px';
    dot.style.top = dotY + 'px';
    dot.style.opacity = '1';
    dot.classList.toggle('ps', kind === 'ps');
    dot.classList.toggle('hover', !!clickEl);
    dot.classList.toggle('clicking', dotDragging);
    const dk = dot.querySelector('.dot-key');
    if (dk) dk.textContent = g().a;
  }

  function pressDotClick() {
    const raw = elementUnderDot();
    if (!raw) return;
    const target = raw.closest(CLICKABLE_SEL) || raw;
    dotDragging = true;
    dotDragTarget = target;
    const evInit = { bubbles: true, cancelable: true, clientX: dotX, clientY: dotY, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse' };
    try {
      target.dispatchEvent(new PointerEvent('pointerdown', evInit));
      target.dispatchEvent(new MouseEvent('mousedown', evInit));
    } catch {}
    // Visual click ripple
    const rip = document.createElement('div');
    rip.className = 'om-gp-dot-rip';
    rip.style.left = dotX + 'px';
    rip.style.top = dotY + 'px';
    document.body.appendChild(rip);
    setTimeout(() => rip.remove(), 300);
    rumblePulse(0.28, 38, 0.35);
  }

  function releaseDotDrag() {
    if (!dotDragging) return;
    const target = dotDragTarget || elementUnderDot();
    dotDragging = false;
    dotDragTarget = null;
    if (!target) return;
    const evInit = { bubbles: true, cancelable: true, clientX: dotX, clientY: dotY, button: 0, buttons: 0, pointerId: 1, pointerType: 'mouse' };
    try {
      target.dispatchEvent(new PointerEvent('pointerup', evInit));
      target.dispatchEvent(new MouseEvent('mouseup', evInit));
      // Trigger native click on release if still connected
      if (target.isConnected) target.click();
    } catch {}
  }

  // ---- Gamemode Highlight Box (#om-gp-cursor) ----
  function hideBoxCursor() {
    const cur = document.getElementById('om-gp-cursor');
    if (cur) cur.style.opacity = '0';
  }

  function positionBoxCursor(targetEl, label, color) {
    ensureStyle();
    let cur = document.getElementById('om-gp-cursor');
    if (!cur) {
      cur = document.createElement('div');
      cur.id = 'om-gp-cursor';
      cur.innerHTML = '<div class="tag"></div>';
      document.body.appendChild(cur);
    }
    if (!targetEl || !isVisible(targetEl, true)) {
      cur.style.opacity = '0';
      lastCursorEl = null;
      return;
    }
    const now = performance.now();
    if (targetEl !== lastCursorEl) {
      lastCursorEl = targetEl;
      cursorGlideUntil = now + 115; // smooth 70ms glide when moving to a new slot/card
    }
    // Instant 0ms lock once arrived so the highlight box bounces 1:1 with the card's music hop!
    cur.classList.toggle('locked', now >= cursorGlideUntil);

    const r = targetEl.getBoundingClientRect();
    const pad = 5;
    const left = Math.max(2, r.left - pad);
    const top = Math.max(2, r.top - pad);
    const w = Math.min(window.innerWidth - 4, r.width + pad * 2);
    const h = Math.min(window.innerHeight - 4, r.height + pad * 2);

    cur.style.left = left + 'px';
    cur.style.top = top + 'px';
    cur.style.width = w + 'px';
    cur.style.height = h + 'px';
    cur.style.opacity = '1';

    const isWild = color === 'WILD';
    cur.classList.toggle('wild-mode', isWild);
    const accent = isWild ? '#FFFFFF' : (color || (kind === 'ps' ? '#38C6FF' : '#00E5FF'));
    cur.style.setProperty('--gpc', accent);
    cur.style.setProperty('--gpc-in', `color-mix(in srgb, ${accent} 32%, transparent)`);
    cur.style.setProperty('--gpc-bg', `color-mix(in srgb, ${accent} 10%, transparent)`);
    cur.classList.toggle('tag-bottom', top < 34);

    const tag = cur.querySelector('.tag');
    if (tag) {
      if (label) { tag.textContent = label; tag.style.display = ''; }
      else { tag.style.display = 'none'; }
    }
  }

  function clearAllVisuals() {
    document.querySelectorAll('.gp-slot-focus').forEach(el => el.classList.remove('gp-slot-focus'));
    document.querySelectorAll('.gp-card-focus').forEach(el => el.classList.remove('gp-card-focus'));
    hideBoxCursor();
    hideDot();
  }

  function syncNativeFocus(ctx, fSlot, fColor, fFx, fFxDepth) {
    if (activeGpIdx !== -2) return;
    const now = performance.now();
    const depthQ = Math.round((fFxDepth || 0) * 10) / 10;
    const stOpen = isStudioOpen();
    const sig = `${ctx}|${fSlot}|${fColor || ''}|${fFx || ''}|${depthQ}|${stOpen ? 1 : 0}`;
    if (sig === lastFocusSig && now - lastFocusPostAt < 2400) return;
    lastFocusSig = sig;
    lastFocusPostAt = now;
    postJson('/api/gamepad/focus', {
      slot: typeof fSlot === 'number' ? fSlot : -1,
      color: fColor || '',
      context: ctx || '',
      fx: fFx || '',
      fxDepth: depthQ,
      studioOpen: stOpen,
    }).catch(() => {});
  }

  function syncVisuals() {
    if (activeGpIdx === -1) { clearAllVisuals(); return; }
    const ctx = getContext();
    const gl = g();

    if (ctx === 'hero' || ctx === 'saber' || ctx === 'ss' || ctx === 'vinyl' || ctx === 'help') {
      clearAllVisuals();
      syncNativeFocus(ctx, -1, '', '', 0);
      return;
    }

    if (ctx === 'menu') {
      // Menu mode uses the circular mouse dot, NOT the highlight box!
      document.querySelectorAll('.gp-slot-focus').forEach(el => el.classList.remove('gp-slot-focus'));
      document.querySelectorAll('.gp-card-focus').forEach(el => el.classList.remove('gp-card-focus'));
      hideBoxCursor();
      freestyleZone = 'slots';
      syncNativeFocus('menu', -1, '', '', 0);
      return;
    }

    // Gamemode (Freestyle / Digital Cards) -> Hide circular dot, show glowing Highlight Box!
    hideDot();

    if (ctx === 'cards') {
      document.querySelectorAll('.gp-slot-focus').forEach(el => el.classList.remove('gp-slot-focus'));
      const cards = [...document.querySelectorAll('#dc-grid .dc-card')];
      if (!cards.length) { hideBoxCursor(); syncNativeFocus('cards', slot, colorForSlot(slot), '', 0); return; }
      gridIdx = Math.max(0, Math.min(cards.length - 1, gridIdx));
      cards.forEach((c, i) => c.classList.toggle('gp-card-focus', i === gridIdx));
      const cardCol = colorForCardEl(cards[gridIdx]);
      pulseHoveredCardEl(cards[gridIdx]);
      positionBoxCursor(cards[gridIdx], `${gl.a} DROP ON SLOT ${slot + 1}`, cardCol);
      syncNativeFocus('cards', slot, cardCol, '', 0);
      return;
    }
    lastHovCardEl = null;

    document.querySelectorAll('.gp-card-focus').forEach(el => el.classList.remove('gp-card-focus'));

    if (ctx === 'freestyle') {
      const studioOn = isStudioOpen();
      if (!studioOn && freestyleZone === 'studiobar') freestyleZone = 'slots';

      if (freestyleZone === 'topbar') {
        document.querySelectorAll('.gp-slot-focus').forEach(el => el.classList.remove('gp-slot-focus'));
        const items = getFreestyleTopBarItems();
        if (items.length) {
          topBarIdx = Math.max(0, Math.min(items.length - 1, topBarIdx));
          const it = items[topBarIdx];
          const topCol = it.classList.contains('f-rec-on') || it.classList.contains('f-rec-pill') ? '#FF2D55' : (kind === 'ps' ? '#38C6FF' : '#00E5FF');
          positionBoxCursor(it, `${topBarLabel(it)} · ${gl.a}`, topCol);
          syncNativeFocus('freestyle', -1, topCol, lastFx, lastFxDepth);
          return;
        }
        freestyleZone = 'slots';
      }

      if (freestyleZone === 'studiobar' && studioOn) {
        document.querySelectorAll('.gp-slot-focus').forEach(el => el.classList.remove('gp-slot-focus'));
        const items = getStudioBarItems();
        if (items.length) {
          studioBarIdx = Math.max(0, Math.min(items.length - 1, studioBarIdx));
          const it = items[studioBarIdx];
          const barCol = kind === 'ps' ? '#38C6FF' : '#00E5FF';
          positionBoxCursor(it, `${studioBarLabel(it)} · ${gl.a}`, barCol);
          syncNativeFocus('freestyle', -1, barCol, lastFx, lastFxDepth);
          return;
        }
        freestyleZone = 'slots';
      }

      if (studioOn) {
        const targets = getStudioTargets();
        if (targets.length) {
          studioItemIdx = Math.max(0, Math.min(targets.length - 1, studioItemIdx));
          const tgt = targets[studioItemIdx];
          slot = tgt.slot;
          const pct = Math.round(currentVolOf(tgt.slot, tgt.part) * 100);
          const lbl = (performance.now() < volBadgeUntil && volBadgeText)
            ? volBadgeText
            : `${tgt.label} · ${pct}% · ${gl.lt}▼ ${gl.rt}▲`;
          positionBoxCursor(tgt.el, lbl, tgt.color);
          syncNativeFocus('freestyle', tgt.slot, tgt.color, lastFx, lastFxDepth);
          return;
        }
      }

      const slots = getFreestyleSlots();
      if (slots.length === 5) {
        slots.forEach((el, i) => el.classList.toggle('gp-slot-focus', i === slot));
        const lbl = (performance.now() < volBadgeUntil && volBadgeText)
          ? volBadgeText
          : `SLOT ${slot + 1} · ${gl.a} CARDS`;
        // Track the bouncing .art box when a card is loaded so the highlight hops 1:1 with the music!
        const artBox = slots[slot].querySelector('.art');
        const trackEl = (artBox && isVisible(artBox, true)) ? artBox : slots[slot];
        const sCol = colorForSlot(slot);
        positionBoxCursor(trackEl, lbl, sCol);
        syncNativeFocus('freestyle', slot, sCol, lastFx, lastFxDepth);
        return;
      }
    }
    hideBoxCursor();
    syncNativeFocus(ctx, -1, '', lastFx, lastFxDepth);
  }

  function renderHud() {
    ensureStyle();
    let hud = document.getElementById('om-gp-hud');
    if (activeGpIdx === -1) {
      if (hud) hud.remove();
      clearAllVisuals();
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
    const studioOn = ctx === 'freestyle' && isStudioOpen();
    if (ctx === 'ss') {
      hint = `<span class="k">◀▶</span>CARD <span class="sep">·</span> <span class="k">${gl.lb}</span>MODE <span class="sep">·</span> <span class="k">${gl.b}</span>EXIT`;
    } else if (ctx === 'cards') {
      hint = `SLOT ${slot + 1} <span class="sep">·</span> <span class="k">${gl.a}</span>DROP <span class="sep">·</span> <span class="k">${gl.lt}/${gl.rt}</span>FILTER <span class="sep">·</span> <span class="k">${gl.lb}/${gl.rb}</span>SLOT <span class="sep">·</span> <span class="k">${gl.b}</span>CLOSE`;
    } else if (ctx === 'menu') {
      hint = `<span class="k">L-STICK</span>CURSOR <span class="sep">·</span> <span class="k">${gl.a}</span>CLICK <span class="sep">·</span> <span class="k">R-STICK</span>SCROLL <span class="sep">·</span> <span class="k">${gl.b}</span>BACK <span class="sep">·</span> <span class="k">${gl.l3}</span>HELP`;
    } else if (freestyleZone === 'topbar') {
      hint = `TOP BAR <span class="sep">·</span> <span class="k">◀▶</span>MOVE <span class="sep">·</span> <span class="k">${gl.a}</span>CLICK <span class="sep">·</span> <span class="k">▼ / ${gl.b}</span>SLOTS`;
    } else if (freestyleZone === 'studiobar') {
      hint = `STUDIO BAR <span class="sep">·</span> <span class="k">◀▶</span>MOVE <span class="sep">·</span> <span class="k">${gl.a}</span>CLICK <span class="sep">·</span> <span class="k">▲</span>SLIDERS <span class="sep">·</span> <span class="k">${gl.b}</span>CLOSE`;
    } else if (studioOn) {
      hint = `STUDIO <span class="sep">·</span> <span class="k">◀▶</span>SLIDER <span class="sep">·</span> <span class="k">${gl.lt}/${gl.rt}</span>VOL ▼/▲ <span class="sep">·</span> <span class="k">${gl.lb}</span>MAJ/MIN <span class="sep">·</span> <span class="k">${gl.x}</span>MUTE <span class="sep">·</span> <span class="k">▼</span>BAR <span class="sep">·</span> <span class="k">${gl.b}</span>CLOSE`;
    } else {
      hint = `SLOT ${slot + 1} <span class="sep">·</span> <span class="k">${gl.a}</span>CARDS <span class="sep">·</span> <span class="k">▼</span>STUDIO <span class="sep">·</span> <span class="k">R3/▲</span>TOP BAR <span class="sep">·</span> <span class="k">${gl.x}</span>MUTE <span class="sep">·</span> <span class="k">${gl.rb}</span>DM <span class="sep">·</span> <span class="k">${gl.l3}</span>HELP${fxTxt}`;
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
        <div class="row"><b>Menus: L-Stick + ${gl.a}</b><span>Circular Mouse Dot & Click / Drag</span></div>
        <div class="row"><b>Menus: R-Stick</b><span>Scroll Lists & Settings</span></div>
        <div class="row"><b>Freestyle: ▼ (or S key)</b><span>Open / Focus Studio (Major/Minor + Sliders)</span></div>
        <div class="row"><b>Studio: ${gl.lt} / ${gl.rt}</b><span>Highlighted Card / Wild Slider Vol ▼ / ▲</span></div>
        <div class="row"><b>Studio: ${gl.lb} (or M key)</b><span>Toggle Major / Minor Key</span></div>
        <div class="row"><b>Freestyle: R3 / ▲</b><span>Focus Freestyle Top Bar Icons</span></div>
        <div class="row"><b>Cards: Hold Stick/D-Pad</b><span>Fast Continuous Card Scrolling</span></div>
        <div class="row"><b>Cards: ${gl.lt} / ${gl.rt}</b><span>Switch Filter (ALL/SMART/WILD/…)</span></div>
        <div class="row"><b>${gl.a} / ${gl.x} / ${gl.y}</b><span>Cards & Drop · Mute · Clear Slot</span></div>
        <div class="row"><b>${gl.rb} / ${gl.lb}</b><span>DropMix Transition · Visualizer</span></div>
        <div class="row"><b>Hold ${gl.lt} / ${gl.rt} (Stage)</b><span>Live FX (Filter / Crush / Echo)</span></div>
        <div class="row"><b>Right Stick (Stage)</b><span>Nudge BPM ▲▼ / Step Key ◀▶</span></div>
        <div class="row"><b>${gl.view} / ${gl.menu}</b><span>Live Recorder · Pause Menu</span></div>
        <div class="row"><b>${gl.b}</b><span>Back / Close Modal / Exit Vis</span></div>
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

  function moveGrid(delta, fast) {
    const cards = [...document.querySelectorAll('#dc-grid .dc-card')];
    if (!cards.length) return;
    gridIdx = Math.max(0, Math.min(cards.length - 1, gridIdx + delta));
    cards[gridIdx]?.scrollIntoView({ block: 'nearest', behavior: fast ? 'auto' : 'smooth' });
    syncVisuals();
    rumblePulse(0.1, 18, 0.18);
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

  function toggleSlotMute(part) {
    const cur = currentVolOf(slot, part);
    const muted = cur <= 0.02;
    const next = muted ? 0.683 : 0;
    const body = part != null ? { action: 'volume', slot, part, value: next } : { action: 'volume', slot, value: next };
    postJson('/api/studio', body);
    const key = `${slot}:${part == null ? 'a' : part}`;
    localVolMap[key] = { val: next, at: performance.now() };
    volBadgeText = `SLOT ${slot + 1}${part != null ? (part === 0 ? ' L' : ' R') : ''} · ${muted ? 'UNMUTED' : 'MUTED'}`;
    volBadgeUntil = performance.now() + 1400;
    toast(`SLOT ${slot + 1}${part != null ? (part === 0 ? ' LEFT' : ' RIGHT') : ''} ${muted ? 'UNMUTED' : 'MUTED'}`);
  }

  function handleBackButton() {
    // 1. Close Freestyle card-info popup if open
    const fiClose = document.querySelector('#ostage .f-info[data-a="f-info-x"], #ostage .dim[data-a="f-info-x"]');
    if (fiClose && isVisible(fiClose)) { fiClose.click(); rumblePulse(0.16, 26, 0.24); return; }
    // 2. Close any active modal/overlay/drawer/studio/printer
    if (window.__omBack && window.__omBack()) { rumblePulse(0.16, 26, 0.24); return; }
    // 3. Step back to the previous menu (Deck Builder, Add to Collection, Settings, Modes, Cards, Collection, Mixes, Main -> Freestyle)
    const backBtn = document.querySelector(
      '#adj-close, #sty-close, #upd-x, #drpc-x, #cs-close, #rm-close, #dk-close, #dc-close, ' +
      '[data-a="db-back"], [data-a="cl-back"], ' +
      '.mn-top-ic[src="/ui/sys_back"], ' +
      '.mn-top-ic[data-a="mn-go"], .mn-top-ic[data-a="mn-close"], ' +
      '.o-topbar .l [data-a="mn-go"], .o-topbar .l [data-a="menu"], ' +
      '[data-a="back"], [data-a="resume"]'
    );
    if (backBtn && isVisible(backBtn)) { backBtn.click(); rumblePulse(0.16, 26, 0.24); }
  }

  function handleButtonPress(b) {
    const ctx = getContext();
    if (b === 10) { toggleHelp(); return; }
    if (b === 11) {
      if (ctx === 'freestyle') {
        if (freestyleZone === 'topbar') { freestyleZone = 'slots'; rumblePulse(0.12, 22, 0.2); syncVisuals(); renderHud(); }
        else enterFreestyleTopBar(getFreestyleSlots()[slot]);
      } else toggleHelp();
      return;
    }
    if (ctx === 'help') { if (b === 1 || b === 0) toggleHelp(); return; }

    if (ctx === 'hero') {
      if (b === 9 || b === 1) { window.OMDropHero.close(); return; }
      if (b === 3) { window.OMDropHero.triggerOverdrive(); return; }
      if (b === 2) { window.OMDropHero.newMix(); return; }
      if (b === 4) { window.OMDropHero.pressLane(1); return; } // L1 -> Lane 2 (Magenta)
      if (b === 0) { window.OMDropHero.pressLane(2); return; } // X/A -> Lane 3 (Cyan)
      if (b === 5) { window.OMDropHero.pressLane(3); return; } // R1 -> Lane 4 (Blue)
      return;
    }

    if (ctx === 'saber') {
      if (b === 9 || b === 8 || b === 1) { window.OMDropBeat.close(); return; }
      if (b === 3) { document.getElementById('db-mix')?.click(); return; }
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

    // Menu mode: circular mouse dot clicks on X/A (handled with press+release so sliders drag cleanly too!), B/O goes back
    if (ctx === 'menu') {
      if (b === 0) { pressDotClick(); return; }
      if (b === 1) { handleBackButton(); return; }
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
      // D-Pad 12/13/14/15 in Digital Cards are handled by the continuous hold-repeat engine in processPadSnapshot!
      return;
    }

    // Freestyle Top Bar navigation
    if (freestyleZone === 'topbar') {
      const items = getFreestyleTopBarItems();
      if (!items.length) { freestyleZone = 'slots'; }
      else {
        if (b === 14) { topBarIdx = (topBarIdx + items.length - 1) % items.length; rumblePulse(0.12, 22, 0.22); syncVisuals(); renderHud(); return; }
        if (b === 15) { topBarIdx = (topBarIdx + 1) % items.length; rumblePulse(0.12, 22, 0.22); syncVisuals(); renderHud(); return; }
        if (b === 13 || b === 1) { freestyleZone = 'slots'; rumblePulse(0.12, 22, 0.2); syncVisuals(); renderHud(); return; }
        if (b === 0) {
          const target = items[topBarIdx];
          if (target) { target.click(); rumblePulse(0.28, 42, 0.35); }
          return;
        }
        if (b === 5) { postJson('/api/button', {}); toast('DROPMIX TRANSITION'); return; }
        return;
      }
    }

    // Freestyle Studio Bottom Bar navigation (Major/Minor, BPM, Key, TAP, MIX, Close)
    if (freestyleZone === 'studiobar') {
      const items = getStudioBarItems();
      if (!items.length || !isStudioOpen()) { freestyleZone = 'slots'; }
      else {
        if (b === 14) { studioBarIdx = (studioBarIdx + items.length - 1) % items.length; rumblePulse(0.12, 22, 0.22); syncVisuals(); renderHud(); return; }
        if (b === 15) { studioBarIdx = (studioBarIdx + 1) % items.length; rumblePulse(0.12, 22, 0.22); syncVisuals(); renderHud(); return; }
        if (b === 12) { freestyleZone = 'slots'; rumblePulse(0.12, 22, 0.2); syncVisuals(); renderHud(); return; }
        if (b === 1) { toggleStudioPanel(false); return; }
        if (b === 0) {
          const target = items[studioBarIdx];
          if (target) { target.click(); rumblePulse(0.26, 38, 0.35); }
          return;
        }
        if (b === 4) { postJson('/api/studio', { action: 'mode', value: 1 }); toast('TOGGLED MAJOR / MINOR'); return; }
        if (b === 5) { postJson('/api/button', {}); toast('DROPMIX TRANSITION'); return; }
        return;
      }
    }

    // Freestyle Studio OPEN -> per-slider navigation (splits Wild cards into Left/Right sliders!), L2/R2 volume, L1 Major/Minor!
    if (isStudioOpen()) {
      const targets = getStudioTargets();
      if (targets.length) {
        studioItemIdx = Math.max(0, Math.min(targets.length - 1, studioItemIdx));
        const cur = targets[studioItemIdx];
        slot = cur.slot;
        if (b === 14) { studioItemIdx = (studioItemIdx + targets.length - 1) % targets.length; slot = targets[studioItemIdx].slot; rumblePulse(0.14, 24, 0.24); syncVisuals(); renderHud(); return; }
        if (b === 15) { studioItemIdx = (studioItemIdx + 1) % targets.length; slot = targets[studioItemIdx].slot; rumblePulse(0.14, 24, 0.24); syncVisuals(); renderHud(); return; }
        if (b === 12) { enterFreestyleTopBar(cur.el); return; }
        if (b === 13) { enterStudioBottomBar(); return; }
        if (b === 1) { toggleStudioPanel(false); return; }
        if (b === 2) { toggleSlotMute(cur.part); return; }
        if (b === 3) { postJson('/api/digital/clear', { pad: cur.slot }); toast(`CLEARED SLOT ${cur.slot + 1}`); return; }
        if (b === 4) { postJson('/api/studio', { action: 'mode', value: 1 }); toast('TOGGLED MAJOR / MINOR'); rumblePulse(0.2, 34, 0.3); return; }
        if (b === 5) { postJson('/api/button', {}); toast('DROPMIX TRANSITION'); return; }
        if (b === 0) {
          const st = window.OMState && window.OMState();
          const pad = st && st.pads && st.pads[cur.slot];
          if (!pad || !pad.top) { gridIdx = 0; window.OMDigital?.openForSlot(cur.slot); renderHud(); return; }
          // Reset highlighted card / Wild stem slider to 0 dB (68%)
          const body = cur.part != null ? { action: 'volume', slot: cur.slot, part: cur.part, value: 0.683 } : { action: 'volume', slot: cur.slot, value: 0.683 };
          postJson('/api/studio', body);
          localVolMap[`${cur.slot}:${cur.part == null ? 'a' : cur.part}`] = { val: 0.683, at: performance.now() };
          applySliderVisual(cur, 0.683);
          toast(`${cur.label} · RESET 0 dB`);
          rumblePulse(0.2, 34, 0.3);
          return;
        }
        return;
      }
    }

    // Freestyle / Stage slot controls (when Studio panel is CLOSED)
    if (b === 14) { slot = (slot + 4) % 5; pulseHoveredSlot(slot); syncVisuals(); renderHud(); return; }
    if (b === 15) { slot = (slot + 1) % 5; pulseHoveredSlot(slot); syncVisuals(); renderHud(); return; }
    if (b === 12) { enterFreestyleTopBar(getFreestyleSlots()[slot]); return; }
    if (b === 13) { toggleStudioPanel(true); return; }
    if (b === 0) { gridIdx = 0; window.OMDigital?.openForSlot(slot); rumblePulse(0.28, 42, 0.35); renderHud(); return; }
    if (b === 2) { toggleSlotMute(null); return; }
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
            dotX = window.innerWidth * 0.5;
            dotY = window.innerHeight * 0.5;
            toast(`🎮 ${padLabel.toUpperCase()} CONNECTED`);
            renderHud();
            syncVisuals();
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
    const dt = lastFrameAt ? Math.min(0.05, (now - lastFrameAt) / 1000) : 0.016;
    lastFrameAt = now;

    const btns = snap.buttons || [];
    const ctxPre = getContext();

    // Release virtual mouse drag cleanly if X/A was released or we left menu context
    if (dotDragging && (!btns[0] || ctxPre !== 'menu')) {
      releaseDotDrag();
    }

    for (let i = 0; i < Math.min(16, btns.length); i++) {
      if (i === 6 || i === 7) continue;
      const down = !!btns[i];
      if (down && !prevBtn[i]) handleButtonPress(i);
      else if (!down && prevBtn[i] && ctxPre === 'hero' && window.OMDropHero) {
        if (i === 4) window.OMDropHero.releaseLane(1);
        else if (i === 0) window.OMDropHero.releaseLane(2);
        else if (i === 5) window.OMDropHero.releaseLane(3);
      }
      prevBtn[i] = down;
    }

    const lt = (snap.triggers && snap.triggers[0]) || 0;
    const rt = (snap.triggers && snap.triggers[1]) || 0;
    const ctx = getContext();

    // DropHero 5-Lane Mode: L2 = Lane 1 (Yellow), R2 = Lane 5 (Green) with trigger release tracking!
    if (ctx === 'hero' && window.OMDropHero) {
      const lDown = lt > 0.35;
      const rDown = rt > 0.35;
      if (lDown && !prevLtDown) window.OMDropHero.pressLane(0);
      else if (!lDown && prevLtDown) window.OMDropHero.releaseLane(0);
      if (rDown && !prevRtDown) window.OMDropHero.pressLane(4);
      else if (!rDown && prevRtDown) window.OMDropHero.releaseLane(4);
      prevLtDown = lDown;
      prevRtDown = rDown;
      syncVisuals();
      renderHud();
      return;
    }

    // Center the dot nicely when entering menu from a gamemode
    if (ctx === 'menu' && lastCtx !== 'menu') {
      dotX = Math.max(40, Math.min(window.innerWidth - 40, dotX));
      dotY = Math.max(40, Math.min(window.innerHeight - 40, dotY));
    }
    lastCtx = ctx;

    // Digital Cards drawer: L2 / R2 triggers switch between card type filters!
    const ltDown = lt > 0.45;
    const rtDown = rt > 0.45;
    if (ctx === 'cards') {
      if (ltDown && !prevLtDown) stepCardFilter(-1);
      if (rtDown && !prevRtDown) stepCardFilter(1);
    }
    prevLtDown = ltDown;
    prevRtDown = rtDown;

    // Studio OPEN in Freestyle: L2 (Left Trigger) = Volume DOWN, R2 (Right Trigger) = Volume UP on highlighted card / Wild half-slider!
    const studioVolMode = ctx === 'freestyle' && isStudioOpen() && freestyleZone === 'slots';
    if (studioVolMode && (lt > 0.12 || rt > 0.12)) {
      const targets = getStudioTargets();
      if (targets.length) {
        studioItemIdx = Math.max(0, Math.min(targets.length - 1, studioItemIdx));
        const tgt = targets[studioItemIdx];
        const delta = (rt > 0.12 ? rt : 0) * 0.85 * dt - (lt > 0.12 ? lt : 0) * 0.85 * dt;
        if (Math.abs(delta) > 0.0005) adjustStudioTargetVolume(tgt, delta, now);
      }
    } else if (trigVolDirty) {
      // Flush final trigger volume position cleanly on release
      const body = trigVolDirty.part != null
        ? { action: 'volume', slot: trigVolDirty.slot, part: trigVolDirty.part, value: trigVolDirty.value }
        : { action: 'volume', slot: trigVolDirty.slot, value: trigVolDirty.value };
      postJson('/api/studio', body);
      trigVolDirty = null;
    }

    // Live DSP FX on DualSense Capacitive Touchpad OR L2/R2 triggers in Freestyle!
    const tp = snap.touch;
    let tpFx = '', tpDepth = 0;
    if (ctx === 'freestyle' && tp) {
      if (tp.pressed && !prevTouchPressed) {
        postJson('/api/button', {});
        toast('⚡ TOUCHPAD DROPMIX SLAM!');
        rumblePulse(0.85, 110, 0.75);
      }
      prevTouchPressed = !!tp.pressed;
      if (tp.active) {
        tpFx = tp.x < 0.34 ? 'filter' : tp.x > 0.66 ? 'crush' : 'echo';
        tpDepth = Math.max(0.35, Math.min(1, 1 - (tp.y || 0.3) * 0.75));
        // Rapid horizontal back-and-forth thumb rub = live vinyl scratch SFX + tactile scratch rumble!
        if (Math.abs(tp.vx || 0) > 1.8 && now - lastScratchAt > 170) {
          lastScratchAt = now;
          postJson('/api/uisfx', { name: 'card_removed_scratch' }).catch(() => {});
          postJson('/api/gamepad/sfx', { kind: 'remove' }).catch(() => {});
          rumblePulse(0.28, 42, 0.62);
        }
      }
      updateTouchpadHud(tp, tpFx);
    } else {
      prevTouchPressed = !!(tp && tp.pressed);
      updateTouchpadHud(null, '');
    }

    const trigFx = (ctx !== 'freestyle' || isStudioOpen()) ? '' : (lt > 0.35 && rt > 0.35) ? 'echo' : lt > 0.35 ? 'filter' : rt > 0.35 ? 'crush' : '';
    const wantFx = tpFx || trigFx;
    lastFxDepth = tpFx ? tpDepth : (trigFx ? Math.max(lt, rt) : 0);
    if (wantFx !== lastFx) {
      lastFx = wantFx;
      postJson('/api/studio', { action: 'fxpad', fx: wantFx });
      if (wantFx) rumblePulse(0.32, 65, 0.55);
      renderHud();
    }

    // For native Windows HID/XInput (activeGpIdx === -2), the C# host runs 40Hz hovered-card reactive rumble + DualSense lightbar sync directly.
    // Browser Gamepad API fallback (activeGpIdx >= 0): also match the hovered Freestyle card's live VU & type!
    if (activeGpIdx >= 0 && getRumbleMode() !== 'off') {
      const vu = window.__neoAudio && window.__neoAudio.shown;
      if (vu && vu.length >= 5) {
        const st = window.OMState && window.OMState();
        const hovCard = (ctx === 'freestyle' && st && st.pads && st.pads[slot]) ? st.pads[slot].top : null;
        const cardVu = hovCard ? (Number(vu[slot]) || 0) : Math.max(Number(vu[3]) || 0, Number(vu[4]) || 0);
        const rise = cardVu - prevBassVu;
        prevBassVu = cardVu * 0.66 + prevBassVu * 0.34;
        if (wantFx && now - lastRumbleAt > 95) {
          lastRumbleAt = now;
          const depth = Math.max(lt, rt);
          rumblePulse(0.18 + depth * 0.28, 85, 0.35 + depth * 0.45);
        } else if (hovCard && cardVu > 0.12 && now - lastRumbleAt > 80) {
          lastRumbleAt = now;
          const t = String(hovCard.type || '').toLowerCase();
          const pSc = hovCard.power === 1 ? 0.8 : (hovCard.power === 2 ? 0.94 : 1.08);
          const v = Math.min(1, cardVu * pSc);
          if (t === 'bass') rumblePulse(v * 0.9, 85, v * 0.14);
          else if (t === 'beat') rumblePulse(Math.min(1, v * 0.72 + Math.max(0, rise) * 0.9), 62, v * 0.42);
          else if (t === 'lead') rumblePulse(v * 0.16, 85, v * 0.86);
          else if (t === 'loop') rumblePulse(v * 0.52, 85, v * 0.58);
          else if (t === 'wild') rumblePulse(v * 0.78, 85, v * 0.80);
          else rumblePulse(v * 0.24, 75, v * 0.78);
        } else if (!hovCard && ctx !== 'freestyle' && rise > 0.14 && cardVu > 0.32 && now - lastRumbleAt > 145) {
          lastRumbleAt = now;
          rumblePulse(Math.min(0.95, 0.32 + cardVu * 0.55), 70, 0.16);
        }
      }
    }

    const axes = snap.axes || [0, 0, 0, 0];
    const lx = axes[0] || 0, ly = axes[1] || 0, rx = axes[2] || 0, ry = axes[3] || 0;

    if (ctx === 'hero') {
      if (b === 9 || b === 1) { window.OMDropHero.close(); return; }
      if (b === 3) { window.OMDropHero.triggerOverdrive(); return; }
      if (b === 2) { window.OMDropHero.newMix(); return; }
      if (b === 4) { window.OMDropHero.pressLane(1); return; } // L1 -> Lane 2 (Magenta)
      if (b === 0) { window.OMDropHero.pressLane(2); return; } // X/A -> Lane 3 (Cyan)
      if (b === 5) { window.OMDropHero.pressLane(3); return; } // R1 -> Lane 4 (Blue)
      return;
    }

    if (ctx === 'saber') {
      window.OMDropBeat.setSaberStick?.('left', lx, ly);
      window.OMDropBeat.setSaberStick?.('right', rx, ry);
      renderHud();
      clearAllVisuals();
      return;
    }

    // ---- MENU MODE: Smooth Circular Virtual Mouse Dot ----
    if (ctx === 'menu') {
      updateDotPosition(dt, lx, ly, rx, ry, !!btns[14], !!btns[15], !!btns[12], !!btns[13]);
      syncVisuals();
      renderHud();
      return;
    }

    // ---- DIGITAL CARDS MODE: Fast Hold-to-Scroll on BOTH Left Stick AND D-Pad! ----
    if (ctx === 'cards') {
      let dir = '';
      let strength = 1;
      if (btns[13] || ly > 0.42) { dir = 'd'; strength = btns[13] ? 1 : Math.abs(ly); }
      else if (btns[12] || ly < -0.42) { dir = 'u'; strength = btns[12] ? 1 : Math.abs(ly); }
      else if (btns[15] || lx > 0.42) { dir = 'r'; strength = btns[15] ? 1 : Math.abs(lx); }
      else if (btns[14] || lx < -0.42) { dir = 'l'; strength = btns[14] ? 1 : Math.abs(lx); }

      if (!dir) {
        cardHoldDir = '';
      } else if (dir !== cardHoldDir) {
        // Immediate first step on press/deflect!
        cardHoldDir = dir;
        cardHoldStartedAt = now;
        cardLastStepAt = now;
        if (dir === 'd') moveGrid(gridColumns(), false);
        else if (dir === 'u') moveGrid(-gridColumns(), false);
        else if (dir === 'r') moveGrid(1, false);
        else if (dir === 'l') moveGrid(-1, false);
      } else {
        // Continuous hold: after a short 200ms initial delay, zip smoothly every 65-115ms based on stick push!
        const heldMs = now - cardHoldStartedAt;
        if (heldMs >= 200) {
          const repeatMs = Math.max(60, Math.round(125 - strength * 55 - Math.min(25, heldMs * 0.02)));
          if (now - cardLastStepAt >= repeatMs) {
            cardLastStepAt = now;
            if (dir === 'd') moveGrid(gridColumns(), true);
            else if (dir === 'u') moveGrid(-gridColumns(), true);
            else if (dir === 'r') moveGrid(1, true);
            else if (dir === 'l') moveGrid(-1, true);
          }
        }
      }

      // Also allow Right Stick to smoothly scroll the Digital Cards grid directly!
      if (Math.abs(ry) > 0.22) {
        const gEl = document.getElementById('dc-grid');
        if (gEl) gEl.scrollTop += ry * 950 * dt;
      }

      renderHud();
      syncVisuals();
      return;
    }

    cardHoldDir = '';

    // ---- FREESTYLE / SCREENSAVER STAGE ----
    if (Math.abs(lx) > 0.55 && now - lastNavAt > 180) {
      lastNavAt = now;
      if (ctx === 'ss') window.OMScreensaver?.step?.(lx > 0 ? 1 : -1);
      else if (ctx === 'freestyle' && freestyleZone === 'topbar') {
        const items = getFreestyleTopBarItems();
        if (items.length) {
          topBarIdx = (topBarIdx + (lx > 0 ? 1 : items.length - 1)) % items.length;
          rumblePulse(0.12, 22, 0.22);
        }
      }
      else if (ctx === 'freestyle' && freestyleZone === 'studiobar') {
        const items = getStudioBarItems();
        if (items.length) {
          studioBarIdx = (studioBarIdx + (lx > 0 ? 1 : items.length - 1)) % items.length;
          rumblePulse(0.12, 22, 0.22);
        }
      }
      else if (ctx === 'freestyle' && isStudioOpen()) {
        const targets = getStudioTargets();
        if (targets.length) {
          studioItemIdx = (studioItemIdx + (lx > 0 ? 1 : targets.length - 1)) % targets.length;
          slot = targets[studioItemIdx].slot;
          pulseHoveredSlot(slot);
        }
      }
      else if (ctx === 'freestyle') { slot = (slot + (lx > 0 ? 1 : 4)) % 5; pulseHoveredSlot(slot); }
    }
    if (Math.abs(ly) > 0.55 && now - lastNavAt > 200) {
      lastNavAt = now;
      if (ctx === 'freestyle' && freestyleZone === 'topbar') {
        if (ly > 0.55) { freestyleZone = 'slots'; rumblePulse(0.12, 22, 0.2); }
      }
      else if (ctx === 'freestyle' && freestyleZone === 'studiobar') {
        if (ly < -0.55) { freestyleZone = 'slots'; rumblePulse(0.12, 22, 0.2); }
      }
      else if (ctx === 'freestyle') {
        if (ly < -0.55) {
          const fromEl = isStudioOpen() ? (getStudioTargets()[studioItemIdx]?.el) : getFreestyleSlots()[slot];
          enterFreestyleTopBar(fromEl);
        } else if (ly > 0.55) {
          if (isStudioOpen()) enterStudioBottomBar();
          else toggleStudioPanel(true);
        }
      }
    }

    if (ctx === 'freestyle') {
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
    syncVisuals();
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
      dotX = window.innerWidth * 0.5;
      dotY = window.innerHeight * 0.5;
      toast(`🎮 ${padLabel.toUpperCase()} CONNECTED`);
      renderHud();
      syncVisuals();
      rafId = requestAnimationFrame(poll);
    }
  }

  window.addEventListener('gamepadconnected', e => {
    if (activeGpIdx === -2) return;
    activeGpIdx = e.gamepad.index;
    kind = detectKind(e.gamepad.id);
    padLabel = g().name;
    dotX = window.innerWidth * 0.5;
    dotY = window.innerHeight * 0.5;
    toast(`🎮 ${padLabel.toUpperCase()} CONNECTED`);
    renderHud();
    syncVisuals();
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
