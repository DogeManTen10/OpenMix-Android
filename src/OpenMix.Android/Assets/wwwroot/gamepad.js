// OpenMix — Native PS5 DualSense & Xbox Controller Engine (WebView2 / Chromium Gamepad API)
// Zero CPU when idle: activates only when a controller connects and pauses cleanly on disconnect.
(() => {
  let rafId = 0;
  let activeGpIdx = -1;
  let kind = 'xbox'; // 'ps' | 'xbox'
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
    if (mode === 'off' || activeGpIdx < 0) return;
    const scale = mode === 'light' ? 0.45 : 1.0;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads[activeGpIdx];
    const act = gp && (gp.vibrationActuator || (gp.hapticActuators && gp.hapticActuators[0]));
    if (!act) return;
    try {
      if (typeof act.playEffect === 'function') {
        act.playEffect('dual-rumble', {
          startDelay: 0,
          duration: Math.max(25, Math.min(280, durationMs || 70)),
          strongMagnitude: Math.max(0, Math.min(1, (strong || 0) * scale)),
          weakMagnitude: Math.max(0, Math.min(1, (weak != null ? weak : (strong || 0) * 0.65) * scale)),
        }).catch(() => {});
      } else if (typeof act.pulse === 'function') {
        act.pulse(Math.max(0, Math.min(1, (strong || 0) * scale)), durationMs || 70);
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
    if (activeGpIdx < 0) {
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
      <h3><span>🎮 ${gl.name} Controls</span><span style="font-size:11px;color:#8e98b4">PRESS ${gl.b} OR ${gl.l3} TO CLOSE</span></h3>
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
    if (activeGpIdx < 0) return;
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

    // DropBeat Dual-Saber Mode: Left Stick -> Red Left Saber, Right Stick -> Blue Right Saber; Options(9) exits!
    if (window.OMDropBeat && window.OMDropBeat.isOpen()) {
      if (b === 9 || b === 8 || b === 1) { window.OMDropBeat.close(); return; }
      if (b === 3) { document.getElementById('db-mix')?.click(); return; }
      return;
    }

    // 3D Vinyl Crate Browser controls
    if (window.OMVinylCrate && window.OMVinylCrate.isOpen()) {
      if (b === 1) { window.OMVinylCrate.close(); return; }
      if (b === 14) { window.OMVinylCrate.step(-1); rumblePulse(0.2, 35, 0.35); return; }
      if (b === 15) { window.OMVinylCrate.step(1); rumblePulse(0.2, 35, 0.35); return; }
      if (b === 0) { window.OMVinylCrate.togglePlay(); rumblePulse(0.35, 55, 0.4); return; }
      return;
    }

    // Create / View (btn 8) -> Live Audio Recorder toggle
    if (b === 8) { window.OMRecord?.toggle(); return; }
    // Options / Menu (btn 9) -> Pause menu toggle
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

  function poll() {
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
    const now = performance.now();

    // Edge-triggered button checks
    const btns = gp.buttons || [];
    for (let i = 0; i < Math.min(16, btns.length); i++) {
      if (i === 6 || i === 7) continue; // Analog triggers handled below
      const down = !!(btns[i] && (btns[i].pressed || btns[i].value > 0.55));
      if (down && !prevBtn[i]) handleButtonPress(i);
      prevBtn[i] = down;
    }

    // Momentary DSP FX on L2 (btn 6) & R2 (btn 7) + DualSense/Xbox tactile trigger rumble texture
    const lt = btns[6] ? btns[6].value : 0;
    const rt = btns[7] ? btns[7].value : 0;
    const wantFx = (lt > 0.35 && rt > 0.35) ? 'echo' : lt > 0.35 ? 'filter' : rt > 0.35 ? 'crush' : '';
    if (wantFx !== lastFx) {
      lastFx = wantFx;
      postJson('/api/studio', { action: 'fxpad', fx: wantFx });
      if (wantFx) rumblePulse(0.32, 65, 0.55);
      renderHud();
    }
    // Live Beat-Synced Audio Haptic Rumble (Kick/Bass transients + subtle FX texture while holding triggers)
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

    // Dual-Stick Beat Saber control when DropBeat Saber is active!
    if (window.OMDropBeat && window.OMDropBeat.isOpen()) {
      window.OMDropBeat.setSaberStick?.('left', gp.axes[0] || 0, gp.axes[1] || 0);
      if (gp.axes.length >= 4) window.OMDropBeat.setSaberStick?.('right', gp.axes[2] || 0, gp.axes[3] || 0);
      renderHud();
      rafId = requestAnimationFrame(poll);
      return;
    }

    // Left stick navigation / volume fader
    const lx = gp.axes[0] || 0, ly = gp.axes[1] || 0;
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

    // Right stick BPM (Y) & Key (X) nudge when not in Cards drawer
    if (!inCards && gp.axes.length >= 4) {
      const rx = gp.axes[2] || 0, ry = gp.axes[3] || 0;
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
    rafId = requestAnimationFrame(poll);
  }

  function startIfConnected() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = [...pads].find(Boolean);
    if (!gp) return;
    activeGpIdx = gp.index;
    kind = detectKind(gp.id);
    if (!rafId) {
      toast(`🎮 ${g().name.toUpperCase()} CONNECTED`);
      renderHud();
      syncFocusRings();
      rafId = requestAnimationFrame(poll);
    }
  }

  window.addEventListener('gamepadconnected', e => {
    activeGpIdx = e.gamepad.index;
    kind = detectKind(e.gamepad.id);
    toast(`🎮 ${g().name.toUpperCase()} CONNECTED`);
    renderHud();
    syncFocusRings();
    if (!rafId) rafId = requestAnimationFrame(poll);
  });

  window.addEventListener('gamepaddisconnected', () => {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const next = [...pads].find(Boolean);
    if (next) {
      activeGpIdx = next.index;
      kind = detectKind(next.id);
      renderHud();
    } else {
      activeGpIdx = -1;
      if (lastFx) { lastFx = ''; postJson('/api/studio', { action: 'fxpad', fx: '' }); }
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      renderHud();
      toast('CONTROLLER DISCONNECTED');
    }
  });

  // Check on boot in case controller was already plugged in before window opened
  setTimeout(startIfConnected, 900);
  window.OMGamepad = { isConnected: () => activeGpIdx >= 0, kind: () => kind, toggleHelp, pulse: rumblePulse };
})();
