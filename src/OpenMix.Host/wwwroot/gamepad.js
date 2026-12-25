// OpenMix — PS5 DualSense & Xbox Controller Engine
// Uses BOTH native Windows DualSense/DS4/XInput bridge (/api/gamepad/state on PC) AND browser Gamepad API
// (with DirectInput DualSense/DS4 normalization & auto-detect polling) so PS5 & Xbox controllers always work over USB or Bluetooth!
(() => {
  let rafId = 0;
  let activeGpIdx = -1; // >=0 for browser Gamepad API, -2 for native Windows HID/XInput bridge
  let nativePad = null; // latest snapshot from /api/gamepad/state
  let nativePollBusy = false;
  let lastNativeFetchAt = 0;
  let nativeAvailable = true;
  let kind = 'xbox'; // 'ps' | 'xbox'
  let padLabel = 'Xbox Controller';
  let slot = 0;
  let gridIdx = 0;
  let helpOpen = false;
  let lastFx = '';
  let lastVolSent = 0;
  let lastRStickAt = 0;
  let lastNavAt = 0;
  let lastPadHint = '';
  let lastRumbleAt = 0;
  let prevBassVu = 0;
  const prevBtn = new Array(20).fill(false);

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

    // Native Windows HID DualSense / XInput rumble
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
        act.playEffect('dual-rumble', {
          startDelay: 0,
          duration: dur,
          strongMagnitude: sMag,
          weakMagnitude: wMag,
        }).catch(() => {});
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

  // Normalize non-standard DirectInput DualSense / DualShock 4 browser mappings to standard W3C button & axis order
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

    // Raw DirectInput Sony mapping on Windows: 0=Square, 1=Cross, 2=Circle, 3=Triangle, 4=L1, 5=R1, 6=L2, 7=R2, 8=Create, 9=Options, 10=L3, 11=R3
    const bp = idx => !!(rawBtns[idx] && (rawBtns[idx].pressed || rawBtns[idx].value > 0.55));
    const lt = rawAxes.length > 3 ? Math.max(0, (rawAxes[3] + 1) * 0.5) : (bp(6) ? 1 : 0);
    const rt = rawAxes.length > 4 ? Math.max(0, (rawAxes[4] + 1) * 0.5) : (bp(7) ? 1 : 0);
    // POV hat on axes[9] in Chromium DirectInput (-1=Up, -0.43=Right, +0.14=Down, +0.71=Left, >1.1=Center)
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

      .gp-slot-focus{outline:3px solid #00E5FF !important;outline-offset:4px !important;box-shadow:0 0 28px rgba(0,229,255,.6) !important;border-radius:16px !important;transition:outline-color .15s ease}
      .gp-card-focus{outline:3px solid #FFF100 !important;outline-offset:2px !important;box-shadow:0 0 24px rgba(255,241,0,.55) !important;transform:translateY(-3px) scale(1.03) !important;z-index:4 !important}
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
    const inCards = !!(window.OMDigital && window.OMDigital.isOpen());
    const inSs = !!(window.OMScreensaver && window.OMScreensaver.isOpen());
    const fxTxt = lastFx ? ` · <span style="color:#FF5DA2">FX: ${lastFx.toUpperCase()}</span>` : '';
    hud.className = (kind === 'ps' ? 'ps' : 'xbox') + (lastFx ? ' fx-on' : '');
    let hint;
    if (inSs) {
      hint = `<span class="k">◀▶</span>CARD <span class="sep">·</span> <span class="k">${gl.lb}</span>MODE <span class="sep">·</span> <span class="k">${gl.b}</span>EXIT`;
    } else if (inCards) {
      hint = `SLOT ${slot + 1} <span class="sep">·</span> <span class="k">${gl.a}</span>DROP <span class="sep">·</span> <span class="k">${gl.lb}/${gl.rb}</span>SLOT <span class="sep">·</span> <span class="k">${gl.y}</span>SMART MIX <span class="sep">·</span> <span class="k">${gl.b}</span>CLOSE`;
    } else {
      hint = `SLOT ${slot + 1} <span class="sep">·</span> <span class="k">${gl.a}</span>CARDS <span class="sep">·</span> <span class="k">${gl.x}</span>MUTE <span class="sep">·</span> <span class="k">${gl.y}</span>CLEAR <span class="sep">·</span> <span class="k">${gl.rb}</span>DM <span class="sep">·</span> <span class="k">${gl.lb}</span>VIS <span class="sep">·</span> <span class="k">${gl.l3}</span>HELP${fxTxt}`;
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
        <div class="row"><b>D-Pad ◀ / ▶ · L-Stick</b><span>Select Slot 1–5 / Browse Cards</span></div>
        <div class="row"><b>D-Pad ▲ / ▼ · L-Stick</b><span>Live Slot Volume Fader</span></div>
        <div class="row"><b>${gl.a}</b><span>Open Digital Cards / Drop Card</span></div>
        <div class="row"><b>${gl.x}</b><span>Mute / Unmute Selected Slot</span></div>
        <div class="row"><b>${gl.y}</b><span>Clear Slot (or Smart Mix in Cards)</span></div>
        <div class="row"><b>${gl.b}</b><span>Back / Close Drawer / Exit Vis</span></div>
        <div class="row"><b>${gl.rb}</b><span>Trigger DropMix Transition</span></div>
        <div class="row"><b>${gl.lb}</b><span>Open / Cycle Visualizer Mode</span></div>
        <div class="row"><b>Hold ${gl.lt} / ${gl.rt}</b><span>Live FX (Filter / Crush / Echo)</span></div>
        <div class="row"><b>Right Stick ▲▼ / ◀▶</b><span>Nudge BPM / Step Musical Key</span></div>
        <div class="row"><b>${gl.view}</b><span>Start / Stop Live Audio Recording</span></div>
        <div class="row"><b>${gl.menu}</b><span>Toggle Pause Menu</span></div>
      </div>
      <div class="foot">Works automatically over USB or Bluetooth on Windows PC & Android</div>
    </div>`;
    el.onclick = () => toggleHelp();
    document.body.appendChild(el);
  }

  function clearFocusRings() {
    document.querySelectorAll('.gp-slot-focus').forEach(el => el.classList.remove('gp-slot-focus'));
    document.querySelectorAll('.gp-card-focus').forEach(el => el.classList.remove('gp-card-focus'));
  }

  function syncFocusRings() {
    if (activeGpIdx === -1) return;
    const inCards = !!(window.OMDigital && window.OMDigital.isOpen());
    if (inCards) {
      document.querySelectorAll('.gp-slot-focus').forEach(el => el.classList.remove('gp-slot-focus'));
      const cards = [...document.querySelectorAll('#dc-grid .dc-card')];
      if (!cards.length) return;
      gridIdx = Math.max(0, Math.min(cards.length - 1, gridIdx));
      cards.forEach((c, i) => c.classList.toggle('gp-card-focus', i === gridIdx));
      return;
    }
    document.querySelectorAll('.gp-card-focus').forEach(el => el.classList.remove('gp-card-focus'));
    const slots = [...document.querySelectorAll('.f-slots .f-slot, .f-slots [data-slot]')];
    if (slots.length >= 5) {
      slots.forEach((el, i) => el.classList.toggle('gp-slot-focus', i === slot));
    }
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
    syncFocusRings();
    cards[gridIdx]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function stepSlotVolume(dir) {
    const now = performance.now();
    if (now - lastVolSent < 110) return;
    lastVolSent = now;
    const st = window.OMState && window.OMState();
    const cur = st && st.mix && Array.isArray(st.mix.volumes) ? Number(st.mix.volumes[slot]) : 0.683;
    const next = Math.max(0, Math.min(1, Math.round((cur + dir * 0.08) * 100) / 100));
    postJson('/api/studio', { action: 'volume', slot, value: next });
    toast(`SLOT ${slot + 1} VOL · ${Math.round(next * 100)}%`);
  }

  function toggleSlotMute() {
    const st = window.OMState && window.OMState();
    const cur = st && st.mix && Array.isArray(st.mix.volumes) ? Number(st.mix.volumes[slot]) : 0.683;
    const muted = cur <= 0.02;
    const next = muted ? 0.683 : 0;
    postJson('/api/studio', { action: 'volume', slot, value: next });
    toast(`SLOT ${slot + 1} ${muted ? 'UNMUTED' : 'MUTED'}`);
  }

  function handleButtonPress(b) {
    const inHelp = helpOpen;
    if (b === 10 || b === 11) { toggleHelp(); return; }
    if (inHelp) { if (b === 1 || b === 0) toggleHelp(); return; }

    if (window.OMDropBeat && window.OMDropBeat.isOpen()) {
      if (b === 9 || b === 8 || b === 1) { window.OMDropBeat.close(); return; }
      if (b === 3) { document.getElementById('db-mix')?.click(); return; }
      return;
    }

    if (window.OMVinylCrate && window.OMVinylCrate.isOpen()) {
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

    const inSs = !!(window.OMScreensaver && window.OMScreensaver.isOpen());
    if (inSs) {
      if (b === 1) { window.OMScreensaver.close(); return; }
      if (b === 4) { window.OMScreensaver.cycleMode?.(); return; }
      if (b === 14) { window.OMScreensaver.step?.(-1); return; }
      if (b === 15) { window.OMScreensaver.step?.(1); return; }
      if (b === 5) { postJson('/api/button', {}); toast('DROPMIX TRANSITION'); return; }
      return;
    }

    const inCards = !!(window.OMDigital && window.OMDigital.isOpen());
    if (inCards) {
      if (b === 1) { window.OMDigital.close(); return; }
      if (b === 0) {
        const cards = [...document.querySelectorAll('#dc-grid .dc-card')];
        cards[gridIdx]?.click();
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

    // Freestyle / Stage controls
    if (b === 14) { slot = (slot + 4) % 5; syncFocusRings(); renderHud(); return; }
    if (b === 15) { slot = (slot + 1) % 5; syncFocusRings(); renderHud(); return; }
    if (b === 12) { stepSlotVolume(1); return; }
    if (b === 13) { stepSlotVolume(-1); return; }
    if (b === 0) { gridIdx = 0; window.OMDigital?.openForSlot(slot); renderHud(); return; }
    if (b === 2) { toggleSlotMute(); return; }
    if (b === 3) { postJson('/api/digital/clear', { pad: slot }); toast(`CLEARED SLOT ${slot + 1}`); return; }
    if (b === 5) { postJson('/api/button', {}); toast('DROPMIX TRANSITION'); return; }
    if (b === 4) { window.OMScreensaver?.open(); renderHud(); return; }
    if (b === 1) {
      const backBtn = document.querySelector('[data-a="back"], [data-a="resume"]');
      if (backBtn) backBtn.click();
      return;
    }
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
    const wantFx = (lt > 0.35 && rt > 0.35) ? 'echo' : lt > 0.35 ? 'filter' : rt > 0.35 ? 'crush' : '';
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
    if (window.OMDropBeat && window.OMDropBeat.isOpen()) {
      window.OMDropBeat.setSaberStick?.('left', axes[0] || 0, axes[1] || 0);
      window.OMDropBeat.setSaberStick?.('right', axes[2] || 0, axes[3] || 0);
      renderHud();
      return;
    }

    const lx = axes[0] || 0, ly = axes[1] || 0;
    const inCards = !!(window.OMDigital && window.OMDigital.isOpen());
    const inSs = !!(window.OMScreensaver && window.OMScreensaver.isOpen());
    if (Math.abs(lx) > 0.55 && now - lastNavAt > 190) {
      lastNavAt = now;
      if (inSs) window.OMScreensaver?.step?.(lx > 0 ? 1 : -1);
      else if (inCards) moveGrid(lx > 0 ? 1 : -1);
      else { slot = (slot + (lx > 0 ? 1 : 4)) % 5; syncFocusRings(); renderHud(); }
    }
    if (Math.abs(ly) > 0.55 && now - lastNavAt > (inCards ? 160 : 120)) {
      lastNavAt = now;
      if (inCards) moveGrid(ly > 0 ? gridColumns() : -gridColumns());
      else if (!inSs) stepSlotVolume(ly < 0 ? 1 : -1);
    }

    if (!inCards) {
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
    // 1) Native Windows HID DualSense / XInput bridge takes priority on PC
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

    // 2) Browser Gamepad API (Android / fallback)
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
    // Check native PC bridge first (works for PS5 DualSense USB & Bluetooth even if WebView2 ignores it!)
    fetchNativeState(false);
    if (activeGpIdx === -2) return;
    // Also check Browser Gamepad API (Android + fallback)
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
    if (activeGpIdx === -2) return; // Native HID bridge already owns the pad (prevents double inputs!)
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

  // Continuous low-overhead controller scan so plugging in / waking a PS5 or Xbox pad anytime connects immediately
  setTimeout(scanForControllers, 500);
  setInterval(scanForControllers, 900);
  window.OMGamepad = { isConnected: () => activeGpIdx !== -1, kind: () => kind, toggleHelp, pulse: rumblePulse };
})();
