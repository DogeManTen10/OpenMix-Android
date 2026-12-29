// The original app's screens on a 1920x1080 stage (see orig.css, docs/ORIGINAL_UI.md).
// OrigUI.render(state) draws the screen for modes rebuilt so far (Party) and returns true;
// it returns false for modes that still use the older table view.
(function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const host = (action, args) => post('/api/host', { action, args: args || {} });
  // game text by key from the imported strings table (board.js OMLoc); the fallback is OpenMix's own wording for a
  // missing key. LT = text with {0}, {1}… filled in; LH = the same as HTML (rich-text tags rendered); LU = LH in capitals
  const LT = (k, f, ...a) => OMLoc.fmt(OMLoc.t(k, f), ...a);
  const LH = (k, f, ...a) => OMLoc.rich(LT(k, f, ...a)), LU = (k, f, ...a) => OMLoc.rich(LT(k, f, ...a), { upper: true });
  OMLoc.onLoad(() => { if (window.OrigUI && lastState) window.OrigUI.render(lastState); });
  const COL = { Lead: 'var(--o-yellow)', Loop: 'var(--o-magenta)', Beat: 'var(--o-blue)', Bass: 'var(--o-green)', Wild: '#fff', Fx: '#cfcfcf' };
  // Values imported from the user's game at setup (/api/tables): Wheel of Misfortune odds and tints, the coin-flip
  // curve, VUMeterTriangle bloom per instrument, deck-builder rules, saved-mix rules, the master loop length.
  let TB = { wheel: [], wheelColours: {}, coinCurve: null, vuBloom: {}, deckRules: null, snapshotMinCards: null, loopBars: 0 };
  let SLICE_EDGES = [0, 1];                                                      // cumulative slice fractions, by slice
  fetch('/api/tables').then(r => r.json()).then(d => {
    TB = d;
    const tot = (d.wheel || []).reduce((a, s) => a + Math.max(0, s.weight), 0);
    if (tot > 0) { let a = 0; SLICE_EDGES = [0, ...d.wheel.map(s => (a += Math.max(0, s.weight)) / tot)]; }
  }).catch(() => {});
  // a Wild (no bloom of its own in the meter) and unknown types use a middle bloom
  const vuBloom = t => (TB.vuBloom || {})[String(t).toLowerCase()] ?? .5;
  // a WheelOfMisfortune colour field as [r, g, b] (0..1); null when not imported
  const wcol = k => (TB.wheelColours || {})[k] || null;
  const rgb = c => c ? `rgb(${c.map(v => Math.round(v * 255)).join(',')})` : '';
  const GLOW = [['#FFF100', '#EB0C6D'], ['#EB0C6D', '#EB0C6D'], ['#EB0C6D', '#00BFF3'], ['#00BFF3', '#00BFF3'], ['#00BFF3', '#50B048']];

  // ---- stage ----
  document.body.insertAdjacentHTML('beforeend', '<div id="ostage-wrap"><div id="ostage"></div></div><div id="edge-glow"><div class="eg-l"></div><div class="eg-r"></div></div>');
  const stage = $('#ostage');
  const stageWrap = $('#ostage-wrap');
  const edgeGlowEl = $('#edge-glow');
  const EDGE_COL = { Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Fx: '#c8a6ff' };
  const WILD_CYCLE = ['#EB0C6D', '#FFF100', '#50B048', '#00BFF3'];
  let globalPrevTops = null, recentPlaced = null, settingsCache = null;
  const canUseVisualizer = () => !!(settingsCache && settingsCache.isDesktop) || document.body.classList.contains('fold-tall');
  function fit() {
    const vw = stageWrap.clientWidth || innerWidth, vh = stageWrap.clientHeight || innerHeight;
    const k = Math.min(vw / 1920, vh / 1080);
    const visH = vh / k, padY = Math.max(0, (visH - 1080) / 2), mgScale = Math.min(1920 / 1080, visH / 1920);
    stage.style.setProperty('--pad-y', padY.toFixed(1) + 'px');
    stage.style.setProperty('--mg-scale', mgScale.toFixed(4));
    stage.style.setProperty('--mg-left', ((1920 - 1080 * mgScale) / 2).toFixed(1) + 'px');
    stage.style.setProperty('--mg-top', ((1080 - 1920 * mgScale) / 2).toFixed(1) + 'px');
    const wasFoldTall = document.body.classList.contains('fold-tall');
    const nowFoldTall = padY > 60 && !document.body.classList.contains('tabletop');
    document.body.classList.toggle('fold-tall', nowFoldTall);
    document.body.classList.toggle('fold-sheet', (innerWidth / Math.max(1, innerHeight)) < 1.25);
    if (!wasFoldTall && nowFoldTall) {
      try { if (typeof closePocketController === 'function') closePocketController(false); } catch { }
    } else if (wasFoldTall && !nowFoldTall && settingsCache && !settingsCache.isDesktop && !window.__pkDismissed) {
      const canAutoPk = !!(settingsCache.pcConnected || settingsCache.tvCompanionConnected || (window.OMAutoDj && window.OMAutoDj.isEnabled && window.OMAutoDj.isEnabled()));
      if (canAutoPk && !window.__menu) {
        try { if (typeof openPocketController === 'function') openPocketController(); } catch { }
      }
    }
    stage.style.transform = `translate(-50%, -50%) scale(${k})`;
    if (wasFoldTall !== nowFoldTall) {
      if (!canUseVisualizer() && window.OMScreensaver && window.OMScreensaver.isOpen()) window.OMScreensaver.close();
      if (window.OrigUI && typeof lastState !== 'undefined' && lastState) {
        try { window.OrigUI.render(lastState); } catch {}
      }
    }
  }
  addEventListener('resize', fit); addEventListener('orientationchange', () => setTimeout(fit, 120)); fit();
  addEventListener('keydown', e => {
    if (e.key === 'F11' || (e.altKey && e.key === 'Enter' && settingsCache && settingsCache.isDesktop)) {
      e.preventDefault();
      post('/api/window/fullscreen', {}).catch(() => {});
      return;
    }
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (lastState && lastState.mode && (lastState.mode.id === 'freestyle' || lastState.mode.id === 'doubleboard') && !(window.OMDigital && window.OMDigital.isOpen())) {
      if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        const isOpen = !!((lastState.mix || {}).studioOpen);
        post('/api/studio', { action: 'open', value: isOpen ? 0 : 1 }).catch(() => {});
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        post('/api/studio', { action: 'mode', value: 1 }).catch(() => {});
      }
    }
  });

  // Persistent layers so animations aren't restarted on every state update.
  let stageDomVer = 0;
  const layer = (id, cls) => { let el = stage.querySelector('#' + id); if (!el) { el = document.createElement('div'); el.id = id; if (cls) el.className = cls; stage.appendChild(el); stageDomVer++; } return el; };
  const setHtml = (el, html) => { if (el._h !== html) { el.innerHTML = html; el._h = html; stageDomVer++; } return el; };

  // ---- Native Android Haptics & QOL Bridge ----
  const hapticLast = {};
  function haptic(kind = 'tap') {
    if (settingsCache && settingsCache.haptics === false) return;
    try {
      if (window.OMNative && typeof window.OMNative.vibrate === 'function') { window.OMNative.vibrate(kind); return; }
      if (navigator.vibrate) navigator.vibrate(kind === 'tick' ? 5 : kind === 'heavy' ? 22 : kind === 'double' ? [14, 38, 18] : kind === 'error' ? [26, 40, 36] : 10);
    } catch { }
  }
  function hapticTick(key, stepVal) {
    if (hapticLast[key] === stepVal) return;
    const now = performance.now();
    if (now - (hapticLast._at || 0) < 26) return;
    hapticLast[key] = stepVal;
    hapticLast._at = now;
    haptic('tick');
  }
  function syncNativeSettings(st) {
    if (!st || !window.OMNative) return;
    try {
      if (typeof window.OMNative.setHaptics === 'function') window.OMNative.setHaptics(st.haptics !== false);
      if (typeof window.OMNative.setKeepScreenOn === 'function') window.OMNative.setKeepScreenOn(st.keepAwake !== false);
      if (typeof window.OMNative.setBatteryNotif === 'function') window.OMNative.setBatteryNotif(st.batteryNotif !== false);
    } catch { }
  }
  // Instant zero-latency tactile click on modal & overlay buttons/cards
  document.addEventListener('pointerdown', e => {
    const hit = e.target.closest('.bg-chip,.bg-m3,.bg-btn,.cb-chip,.cb-btn,.ic-tile,.ic-btn,.dc-btn,.dc-slot,.dc-pill,.dc-card,.dk-card,.dk-back,.dz-nav,.dz-art,.dz-x,.rm-btn,.rm-item,.cn-close');
    if (hit) haptic('tap');
  }, { passive: true });
  // Smart native Android Back button handler for all modals & lightboxes
  window.__omBack = () => {
    for (const [id, fn] of [
      ['om-ss', () => window.OMScreensaver && window.OMScreensaver.close()],
      ['dk-zoom', () => document.getElementById('dz-x')?.click() || document.getElementById('dk-zoom')?.remove()],
      ['dk-layer', () => document.getElementById('dk-close')?.click() || document.getElementById('dk-layer')?.remove()],
      ['om-cp-layer', () => window.OMCardPrinter && window.OMCardPrinter.close()],
      ['om-cp-picker', () => window.OMCardPrinter && window.OMCardPrinter.closePicker()],
      ['om-cstudio', () => window.OMCardStudio && window.OMCardStudio.close()],
      ['om-dh', () => window.OMDropHero && window.OMDropHero.close()],
      ['dc-layer', () => closeDigitalDrawer()],
      ['cs-layer', () => document.getElementById('cs-layer')?.remove()],
      ['rm-layer', () => closeRemapperModal && closeRemapperModal()],
      ['pc-remote-layer', () => closePcRemoteModal && closePcRemoteModal()],
      ['ic-layer', () => document.getElementById('ic-layer')?.remove()],
      ['cb-layer', () => document.getElementById('cb-layer')?.remove()],
      ['bg-layer', () => document.getElementById('bg-layer')?.remove()],
      ['cn-layer', () => document.getElementById('cn-layer')?.remove()],
      ['cf-layer', () => closeConfirm && closeConfirm()],
    ]) {
      if (document.getElementById(id)) { haptic('tap'); fn(); return true; }
    }
    return false;
  };

  // ---- the slot strip ----
  function slotsHtml(state, opts = {}) {
    const list = opts.pads || state.pads;
    return list.map(p => {
      const c = p.top, k = p.pad, ci = k % 5, [g1, g2] = GLOW[ci];
      if (opts.label && opts.label(k)) return `<div class="o-slot player" data-pad="${k}" style="--g1:${g1};--g2:${g2}"><img class="frame" src="/ui/shell_slot_0${4 - ci}" alt="" style="filter:none;opacity:0"><div class="lbl" style="border:6px solid #fff;border-radius:12px;box-shadow:0 0 22px #fff8, inset 0 0 22px #fff4">${opts.label(k)}</div></div>`;
      if (!c) return `<div class="o-slot" data-pad="${k}" style="--g1:${g1};--g2:${g2}"><img class="frame" src="/ui/shell_slot_0${4 - ci}" alt="">${opts.join && opts.join(k) ? `<div class="lbl">JOIN</div>` : ''}</div>`;
      const n = Math.max(0, Math.min(3, c.power || 0));
      // tint/VU colour: the card's colour; a Wild takes its slot's colour (white washed the art out under the
      // studio volume tint)
      const cc = c.type === 'Wild' ? g1 : (COL[c.type] || '#fff');
      return `<div class="o-slot" data-pad="${k}" data-ty="${c.type}" style="--c:${cc};--bloom:${vuBloom(c.type)}"><div class="vu">${[0, 1, 2].map(i => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>
        <div class="art"><img src="/art/${encodeURIComponent(c.image)}" alt="" draggable="false"></div></div>`;
    }).join('');
  }

  // ======================================================================================
  // Party
  // ======================================================================================
  // request visuals (OBB Resources/PartyRequestVisuals: power1..3, lead.., remove_*, instruments, equalizer)
  const SHADOW_CARD = { Lead: 'shadow_yellow_card', Loop: 'shadow_red_card', Beat: 'shadow_blue_card', Bass: 'shadow_green_card' };
  const SHADOW_INST = { synth: 'shadow_synth', vocal: 'shadow_microphone', guitar: 'shadow_guitar', drums: 'shadow_drum', horns: 'shadow_horns', strings: 'shadow_strings', sampler: 'shadow_sampler' };
  const TILE_ICON = t => {
    const ty = t.type, lvl = /^Level(\d)/.exec(ty);
    if (lvl) return { img: `<img class="pow" src="/ui/shadow_power_${lvl[1]}" alt="">`, label: LU('Party_LevelRequest', 'ANY TYPE') };
    if (SHADOW_CARD[ty]) return { img: `<img class="card" src="/ui/${SHADOW_CARD[ty]}" alt="">` };
    const rm = /^Remove(\w+)/.exec(ty);
    if (rm && SHADOW_CARD[rm[1]]) return { img: `<img class="card" src="/ui/${SHADOW_CARD[rm[1]].replace('shadow_', 'shadow_remove_')}" alt="">`, label: 'REMOVE' };
    if (ty === 'Equalizer') return { img: `<img class="inst" src="/ui/shadow_dm_button" alt="">` };
    if (ty === 'FX') return { img: `<img class="card" src="/ui/sys_fx_card" alt="">` };
    if (ty === 'Wild') return { img: `<img class="card" src="/ui/sys_wild_card" alt="">` };
    const inst = (t.instrument || ty.replace(/^Add/, '')).toLowerCase();
    if (SHADOW_INST[inst]) return { img: `<img class="inst" src="/ui/${SHADOW_INST[inst]}" alt="">` };
    if (/^Slot(\d)/.test(ty)) return { img: '', label: `SLOT ${+ty.slice(4) + 1}` };
    return { img: '', label: esc(t.prompt || ty).toUpperCase() };
  };

  document.head.insertAdjacentHTML('beforeend', `<style>
    .p-tiles { position: absolute; left: 0; right: 0; top: 189px; height: 591px; display: flex; justify-content: center; gap: 201px; }
    .p-tile { position: relative; width: 474px; height: 591px; border-radius: 12px; background: #fff; color: #000; overflow: visible; transition: background .15s; }
    .p-tile .drain { position: absolute; left: 0; right: 0; top: 0; border-radius: 12px 12px 0 0; background: #5b5b5b; }
    .p-tile .line { position: absolute; left: -30px; right: -30px; height: 22px; margin-top: -11px; background: url('/ui/request_fillline') center / 100% 100% no-repeat;
      filter: drop-shadow(0 0 8px #fff); }
    .p-tile .ico { position: absolute; inset: 0; display: grid; place-items: center; }
    .p-tile .card { width: 400px; margin-top: -20px; }
    .p-tile .pow { width: 400px; margin-top: -70px; }
    .p-tile .inst { width: 400px; filter: brightness(0); margin-top: -30px; }
    .p-tile .eq { width: 360px; filter: invert(1); margin-top: -20px; }
    .p-tile .rmx { position: absolute; width: 300px; left: 87px; top: 120px; }
    .p-tile .lab { position: absolute; left: 0; right: 0; bottom: 40px; text-align: center; font-weight: 800; font-size: 46px; letter-spacing: .1em; }
    .p-tile.with-lab .ico { bottom: 70px; }
    .p-tile .res { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
    .p-tile .res img { width: 330px; filter: brightness(0); margin-top: -40px; }
    .p-tile .res b { font-family: var(--o-din); font-size: 100px; line-height: 1; letter-spacing: .02em; margin-top: -10px; }
    .p-tile.perfect { background: var(--om-PartyRequest-perfectBackgroundColor); box-shadow: 0 0 60px 10px #fff8; }
    .p-tile.met.fresh, .p-tile.perfect.fresh { animation: p-pop .5s ease-out; }
    .p-tile.failed { background: var(--om-PartyRequest-failedBackgroundColor); }
    .p-tile.failed .res img { width: 300px; margin: 0; }
    .p-tile.bonus { box-shadow: 0 0 0 8px transparent, 0 0 40px 6px #fff6; }
    .p-tile.bonus::before { content: ""; position: absolute; inset: -10px; border-radius: 18px; padding: 8px; z-index: -1;
      background: linear-gradient(90deg, #50B048, #00BFF3, #EB0C6D, #FFF100); -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; }
    .p-tile.enter { animation: p-enter .35s cubic-bezier(.2,.9,.3,1.2) both; }
    @keyframes p-enter { from { transform: translateY(-140px) scale(.85); opacity: 0; } }
    @keyframes p-pop { 0% { transform: scale(1.12); filter: brightness(1.6); } 100% { transform: scale(1); } }
    .p-msg h1 { margin: 0; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; line-height: 1.05; }
    .p-foul { position: absolute; inset: 0; background: #000b; }
    .p-badge { position: absolute; left: 50%; bottom: 120px; transform: translateX(-50%); text-align: center; font-weight: 800; letter-spacing: .14em; font-size: 34px; }
    .p-badge img { display: block; margin: 0 auto 10px; width: 170px; filter: drop-shadow(0 0 18px #fff8); }
    .p-wheel { position: absolute; left: 50%; top: 150px; width: 560px; height: 560px; margin-left: -280px; border-radius: 50%;
      background: conic-gradient(#d9d9d9 0 25%, #1c1c1c 25% 50%, #9a9a9a 50% 75%, #2c2c2c 75% 100%); box-shadow: 0 0 0 10px #000, 0 0 0 16px #fff, 0 0 60px 20px #c06cff88; }
    .p-wheel b { position: absolute; left: 50%; top: -40px; margin-left: -26px; width: 0; height: 0; border-left: 26px solid transparent; border-right: 26px solid transparent; border-top: 44px solid #FFC800; }
    .p-wheel span { position: absolute; inset: 0; display: grid; place-items: center; font-family: var(--o-din); font-size: 200px; color: #fff; text-shadow: 0 0 30px #000; }
  </style>`);

  let lastTiles = '', tileSeen = new Set(), lastState = {}, menuHook = null;

  function partyLobby(state, m) {
    const players = (state.players || []).map(p => p.name);
    const label = k => { const i = k - 1; return k >= 1 && k <= 3 && players[i] ? `<div><img src="/ui/sys_player" style="height:120px;filter:brightness(0) invert(1)"><small>${esc(players[i]).toUpperCase()}</small></div>` : null; };
    const join = k => k >= 1 && k <= 3 && !players[k - 1];
    const best = m.highScore || 0;
    const url = (window.__joinUrl || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
    setHtml(layer('p-base'), `<div class="o-dots"></div>
      <div class="o-topbar"><div class="l"><img data-a="mn-go" data-to="modes" src="/ui/sys_back" alt="back" style="filter:invert(0)"></div>${LU('Menu_PartySetup', 'PARTY')}<div class="r"><img data-a="scores" src="/ui/sys_leaderboard_icon" alt=""><span data-a="connect" class="cn-ic" title="Connect a phone" aria-label="Connect a phone">${WIFI_SVG}</span></div></div>
      <div class="o-center" style="justify-content:flex-start;top:195px"><div class="o-heavy" style="font-size:74px;letter-spacing:.09em">${players.length ? LU('IconSelect_AddIcon', 'PLACE A DECK TO JOIN') : 'PLAY LOCAL OR JOIN ON PHONES'}</div></div>
      <div class="o-slots" style="top:375px">${slotsHtml(state, { label, join })}</div>
      <div class="o-center" style="justify-content:flex-start;top:735px">
        <div class="o-heavy o-click" data-a="start" style="font-size:80px;pointer-events:auto">${LU('Party_HitButton', 'BEGIN: <sprite name="dropmix">')}</div>
        <div class="o-heavy" style="font-size:32px;letter-spacing:.14em;margin-top:6px;line-height:1.45">${LU('IconSelect_CardsParty', '1-2 players: 30 each\n3 or more: 15 each')}</div>
        <div style="font-size:24px;letter-spacing:.14em;margin-top:8px;color:#999">${url ? `PHONES: JOIN AT ${esc(url).toUpperCase()}` : '&nbsp;'}</div></div>
      ${drawer('party', esc(m.difficulty || 'Normal').toUpperCase(), LU('PartySettings_HighScore', 'BEST: {0}', best.toLocaleString()), true,
        [{ a: 'p-diff', stops: ['EASY', 'NORMAL', 'HARD'], i: ['Easy', 'Normal', 'Hard'].indexOf(m.difficulty || 'Normal') }])}`);
  }

  function partyGame(state, m) {
    const base = layer('p-base');
    if (!base.querySelector('.o-crowd')) setHtml(base, `<div class="o-crowd"><div class="ph"></div><div class="tint"></div><div class="lights"></div><div class="shade"></div></div>`);
    const showPips = m.phase === 'play' || m.phase === 'roundIntro';
    const pips = (m.pips || []).map(p => `<i class="${p === 'bonus' ? (m.bonusPhase ? 'bonus live' : 'bonus') : p}"></i>`).join('');
    const results = m.phase === 'over';
    setHtml(layer('p-top'), `<div class="o-icon" data-a="pause" style="left:60px;top:45px"><img src="/ui/sys_pause" alt=""></div>
      ${showPips ? `<div class="o-pips">${pips}</div>` : ''}
      ${results ? `<div class="o-icon" data-a="scores" style="left:1617px;top:45px"><img src="/ui/sys_leaderboard_icon" alt=""></div>` : ''}
      <div class="o-icon mx-save" data-a="mix-save" style="left:1788px;top:45px"><img src="/ui/sys_mixes_add" alt=""></div>`);

    // slots: peeking at the bottom edge during play, raised between rounds
    const raised = m.phase === 'break';
    const slots = layer('p-slots'); setHtml(slots, `<div class="o-slots" style="top:${raised ? '675px' : 'calc(1008px + var(--pad-y, 0px))'}">${slotsHtml(state)}</div>`);
    slots.firstChild && (slots.firstChild.style.top = raised ? '675px' : 'calc(1008px + var(--pad-y, 0px))');

    // request tiles (not during round breaks / intro / results)
    const tiles = layer('p-tiles', 'p-tiles');
    const live = ['play'].includes(m.phase) ? (m.tiles || []) : [];
    const html = live.map(t => {
      const fill = Math.max(0, Math.min(1, t.fill));
      let inner, cls = `p-tile ${t.state}${t.bonus ? ' bonus' : ''}`;
      if (t.state === 'active') {
        const ic = TILE_ICON(t);
        if (ic.label) cls += ' with-lab';
        const h = Math.round((1 - fill) * 591);
        inner = `<div class="drain" style="height:${h}px"></div><div class="line" style="top:${h}px"></div><div class="ico">${ic.img}</div>${ic.label ? `<div class="lab">${ic.label}</div>` : ''}`;
      } else if (t.state === 'failed') inner = `<div class="res"><img src="/ui/sys_close" alt=""></div>`;
      else if (t.state === 'dismissed') inner = `<div class="res"><img src="/ui/sys_check_mark" alt=""></div>`;
      else inner = `<div class="res"><img src="/ui/sys_check_mark" alt=""><b>${(t.points || 0).toLocaleString()}</b></div>`;
      const key = t.id + t.state;
      const fresh = !tileSeen.has(key); tileSeen.add(key);
      if (fresh && t.state === 'active') cls += ' enter'; else if (fresh) cls += ' fresh';
      return `<div class="${cls}" data-id="${t.id}">${inner}</div>`;
    });
    // update in place so the drain animates smoothly and entrance animations aren't replayed
    const ids = live.map(t => t.id + t.state).join(',');
    if (tiles.dataset.ids !== ids) { tiles.dataset.ids = ids; tiles.innerHTML = html.join(''); }
    else live.forEach((t, i) => {
      const el = tiles.children[i]; if (!el || t.state !== 'active') return;
      const h = Math.round((1 - Math.max(0, Math.min(1, t.fill))) * 591);
      const d = el.querySelector('.drain'), l = el.querySelector('.line'); if (d) d.style.height = h + 'px'; if (l) l.style.top = h + 'px';
    });

    // the EQ wheel
    const w = m.wheel || {};
    setHtml(layer('p-wheel'), w.state && w.state !== 'idle'
      ? `<div class="p-wheel" style="${w.state === 'spinning' ? 'animation:p-spin .5s linear infinite' : ''}"><b></b>${w.result ? `<span>${w.result === 'X' ? '✕' : esc(w.result)}</span>` : ''}</div><style>@keyframes p-spin{to{transform:rotate(360deg)}}</style>` : '');

    // full-screen moments
    let msg = '';
    if (m.phase === 'intro') msg = `<div class="o-center p-msg o-fade"><h1 style="font-size:150px">${LU('Party_Start', 'HERE WE GO!')}</h1><h1 style="font-size:84px">${LU('Party_DrawCards', 'TAKE {0} CARDS', m.handSize)}</h1>
        <h1 style="font-size:66px;margin-top:70px">${LU('Party_HighScoreToBeat', 'BEST SO FAR:')}</h1><h1 style="font-size:84px" class="din">${(m.highScore || 0).toLocaleString()}</h1></div>`;
    else if (m.phase === 'roundIntro') msg = `<div class="o-center p-msg o-fade"><h1 style="font-size:128px">${esc(m.roundLabel)}</h1></div>`;
    else if (m.phase === 'break') msg = `<div class="o-center p-msg" style="justify-content:flex-start;top:20px">
        <div style="font-family:var(--o-din);font-weight:700;font-size:150px;line-height:1">${m.score.toLocaleString()}</div>
        <h1 class="o-wipe" style="font-size:150px;margin-top:6px">${LU('Party_RoundComplete', '{0} DONE', m.nextLabel ? m.roundLabel : LT('Party_FinalRound', 'LAST ROUND'))}</h1>
        ${m.nextLabel ? `<h1 style="font-size:76px;color:#9a9a9a;margin-top:18px">${LU('Party_RefillCards', 'DRAW UP TO {0}', m.handSize)}</h1>` : ''}</div>`;
    else if (results) {
      const r = m.results || {};
      const name = r.name || window.__partyName || 'The Party';
      msg = `<div class="o-center p-msg o-fade" style="background:#0008">
        <div style="font-size:84px;font-weight:600;letter-spacing:.06em;pointer-events:auto">${r.rank > 0 ? `<input class="p-name" value="${esc(name)}" maxlength="30" spellcheck="false">` : esc(name)}${r.rank > 0 ? ' <span style="font-size:.6em">✎</span>' : ''}</div>
        <div style="font-size:52px;font-weight:600;letter-spacing:.12em;margin-top:30px">${LU('Party_TotalScore', 'SCORE')}</div>
        <div style="display:flex;align-items:flex-start;gap:30px"><span style="font-family:var(--o-din);font-size:84px;margin-top:70px">${r.rank > 0 ? `${r.rank}<sup style="font-size:.5em">${['th', 'st', 'nd', 'rd'][(r.rank % 100 > 10 && r.rank % 100 < 14) ? 0 : Math.min(r.rank % 10, 4) % 4] || 'th'}</sup>` : ''}</span>
        <span class="p-count" data-to="${m.score}" style="font-family:var(--o-din);font-weight:700;font-size:260px;line-height:1.1">${m.score.toLocaleString()}</span></div>
        ${r.newHigh ? `<div class="o-heavy" style="font-size:56px;color:#FFC800">${LU('Party_NewHighScore', 'A NEW BEST!')}</div>` : ''}
        <div class="o-heavy o-click" data-a="lobby" style="font-size:34px;letter-spacing:.14em;margin-top:60px;pointer-events:auto">${LU('Menu_TapToContinue', 'NEXT')}</div></div>`;
    }
    setHtml(layer('p-msg'), msg);
    // results: the score counts up once (PartyResultsScreen), and the name is editable
    const pc = stage.querySelector('.p-count');
    if (pc && !pc._done) {
      pc._done = true; const to = +pc.dataset.to, t0 = performance.now();
      const step = now => { const f = Math.min(1, (now - t0) / 1800); pc.textContent = Math.round(to * (1 - Math.pow(1 - f, 3))).toLocaleString(); if (f < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }
    const pn = stage.querySelector('.p-name');
    if (pn && !pn._bound) {
      pn._bound = true;
      pn.onkeydown = e => { if (e.key === 'Enter') pn.blur(); };
      pn.onblur = () => host('rename', { value: pn.value });
    }

    // party foul + badges (bumpers)
    const f = m.foul;
    setHtml(layer('p-foul'), f ? `<div class="p-foul"></div><div class="o-center p-msg o-fade"><h1 style="font-size:76px">${LU('Party_PartyFoul', 'FOUL!')}</h1>
        <h1 style="font-size:150px;margin:6px 0">${esc(f.text).toUpperCase()}</h1><div style="font-family:var(--o-din);font-weight:700;font-size:150px;color:#f00;line-height:1">-${f.penalty}</div></div>` : '');
    const b = m.bumper;
    setHtml(layer('p-bump'), b ? `<div class="p-badge o-fade"><img src="/ui/badge_frame" alt="">${esc(b.text).toUpperCase()}</div>` : '');
  }

  // ======================================================================================
  // Freestyle (docs/ORIGINAL_UI.md "Freestyle")
  // ======================================================================================
  document.head.insertAdjacentHTML('beforeend', `<style>
    .f-ticker { position: absolute; left: 56px; right: 56px; top: calc(615px + var(--cb-h, 333px) * 0.54); text-align: center; font-size: 48px; line-height: 1.2; letter-spacing: .09em; white-space: normal; word-break: normal; overflow-wrap: break-word; text-wrap: balance; }
    .f-ticker b { font-weight: 800; } .f-ticker span { font-weight: 400; }
    .f-ticker i { display: inline-block; width: 52px; height: 52px; vertical-align: -6px; margin-left: 18px; background: var(--ic);
      -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    .f-bar { position: absolute; left: -3000px; right: -3000px; bottom: 0; padding: 0 3000px; background: var(--om-bar, #09090c); border-top: 1px solid #ffffff16; transition: height .52s cubic-bezier(.16,1,.3,1); overflow: hidden; }
    .f-row { position: absolute; left: 3000px; right: 3000px; display: grid; grid-template-columns: 1fr 120px 1fr; align-items: center; }
    .f-row > div { text-align: center; font-size: 54px; letter-spacing: .14em; }
    .f-chev { justify-self: center; width: 76px; height: 76px; border-radius: 50%; background: #fff; color: #000; display: flex; align-items: center; justify-content: center; cursor: pointer; box-shadow: 0 0 18px #fff3; }
    .f-chev svg { width: 42px; height: 42px; display: block; pointer-events: none; }
    /* major/minor toggle: the white "change" icon right after the key name (25_studio); the sprite is already white */
    .f-mode { display: inline-block; width: 58px; height: 58px; margin-left: 20px; vertical-align: -10px; background: url('/ui/sys_change%20mode') center / contain no-repeat; cursor: pointer; }
    .f-slider { display: grid; grid-template-columns: 70px 1fr 70px; align-items: center; gap: 30px; padding: 0 30px; }
    .f-slider .arr { font-size: 74px; font-weight: 300; cursor: pointer; text-align: center; line-height: 1; padding: 12px 18px; margin: -12px -18px; user-select: none; }
    .f-track { position: relative; height: 68px; cursor: pointer; touch-action: none; display: flex; align-items: center; }
    .f-track::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 8px; margin-top: -4px; background: #3e3e46; border-radius: 4px; pointer-events: none; }
    .f-track b { position: absolute; top: 50%; width: 14px; height: 54px; margin: -27px 0 0 -7px; background: #fff; border-radius: 7px; box-shadow: 0 0 14px #fff8; pointer-events: none; }
    .d-track { position: relative; height: 6px; margin: 0 30px; background: #4a4a4a; border-radius: 3px; top: -20px; }
    .d-track b { position: absolute; top: -30px; width: 120px; height: 100px; margin-left: -60px; cursor: pointer; text-align: center; }
    .d-track b i { position: absolute; left: 50%; top: 27px; width: 12px; height: 12px; margin-left: -6px; border-radius: 50%; background: #777; }
    .d-track b.on i { top: 6px; width: 6px; height: 54px; margin-left: -3px; border-radius: 3px; background: #fff; }
    .d-track b span { position: absolute; left: 0; right: 0; top: 74px; font-size: 34px; letter-spacing: .1em; color: #ccc; }
    .d-track b.on span { color: #fff; }
    .o-swipe { position: absolute; inset: -3000px; z-index: 80; pointer-events: none; overflow: hidden; }
    .o-swipe .band { position: absolute; left: 50%; top: 50%; width: 900px; height: 6000px; margin: -3000px 0 0 -450px; display: flex; transform: rotate(32deg) translateX(-4000px); animation: o-swipe 1.4s cubic-bezier(.5,0,.5,1) forwards; }
    .o-swipe .band i { flex: 1; }
    @keyframes o-swipe { to { transform: rotate(32deg) translateX(4000px); } }
    .o-swipe .ring { position: absolute; left: 50%; top: 50%; width: 260px; height: 260px; margin: -130px 0 0 -130px; border-radius: 50%; background: #fff; display: grid; place-items: center;
      box-shadow: 0 0 0 14px #000, 0 0 0 22px #fff; opacity: 0; animation: o-ring 1.4s ease forwards; }
    .o-swipe .ring i { width: 170px; height: 170px; background: #000; -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    @keyframes o-ring { 30%, 70% { opacity: 1; transform: scale(1); } 0% { opacity: 0; transform: scale(.6); } 100% { opacity: 0; transform: scale(1.3); } }
    .f-time { position: absolute; left: 3063px; right: 3063px; height: 40px; display: flex; justify-content: space-between; align-items: center; }
    .f-time i { width: 6px; height: 6px; border-radius: 50%; background: #666; }
    .f-time i.tall { width: 4px; height: 26px; border-radius: 2px; background: #888; }
    .f-time i.on { background: #fff; box-shadow: 0 0 12px #fff; width: 12px; height: 12px; }
    .f-time i.tall.on { width: 6px; height: 34px; }
    .o-slot .vol { position: absolute; inset: 0; pointer-events: none; z-index: 5 !important; border-radius: inherit; overflow: hidden; }
    .o-slot .vol .shade { position: absolute; left: 0; right: 0; top: 0; background: #000a; border-radius: 10px 10px 0 0; }
    .o-slot .vol .tint { position: absolute; left: 0; right: 0; bottom: 0; mix-blend-mode: screen; opacity: .45; background: var(--c); border-radius: 0 0 10px 10px; }
    .o-slot .vol .ln { position: absolute; left: 0; right: 0; height: 8px; margin-top: -4px; background: var(--c); box-shadow: 0 0 18px 4px var(--c); border-radius: 99px; }
    .o-slot .vol.vol-dual { display: flex; border-radius: 10px; overflow: visible; }
    .o-slot .vol.vol-dual .vh { position: relative; flex: 1; height: 100%; }
    .o-slot .vol.vol-dual .vh:first-child { border-right: 3px solid #ffffff66; }
    .o-slot .vol.vol-dual .vh .shade { border-radius: 0; }
    .o-slot .vol.vol-dual .vh:first-child .shade { border-radius: 10px 0 0 0; }
    .o-slot .vol.vol-dual .vh:last-child .shade { border-radius: 0 10px 0 0; }
    .o-slot .vol.vol-dual .vh .tint { background: var(--vc); border-radius: 0; }
    .o-slot .vol.vol-dual .vh:first-child .tint { border-radius: 0 0 0 10px; }
    .o-slot .vol.vol-dual .vh:last-child .tint { border-radius: 0 0 10px 0; }
    .o-slot .vol.vol-dual .vh .ln { left: -4px; right: -4px; background: var(--vc); box-shadow: 0 0 16px 3px var(--vc); }
    .o-slot .vol.vol-dual .vh .vlbl { position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); padding: 4px 12px; border-radius: 99px; background: #000c; border: 2px solid var(--vc); color: #fff; font: 800 22px/1 var(--o-avenir); letter-spacing: .1em; white-space: nowrap; }
    .o-slot.dragv { cursor: ns-resize; touch-action: none; }
    .f-info { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 1200px; max-height: 820px; overflow-y: auto; display: flex; align-items: center; gap: 44px; padding: 38px 44px; box-sizing: border-box; background: #181920; border: 3px solid #ffffffcc; border-radius: 22px; box-shadow: 0 24px 70px #000c; cursor: pointer; }
    .f-info .art { width: 440px; height: 440px; flex: none; object-fit: cover; border-radius: 16px; box-shadow: 0 12px 32px #000a; }
    .f-info .tx { display: flex; flex-direction: column; gap: 15px; min-width: 0; flex: 1; }
    .f-info b { font-size: 48px; font-weight: 800; letter-spacing: .05em; line-height: 1.1; white-space: normal; word-break: normal; overflow-wrap: break-word; } .f-info span { font-size: 32px; letter-spacing: .09em; color: #bbb; white-space: normal; word-break: normal; overflow-wrap: break-word; }
    .f-info .row { display: flex; align-items: center; gap: 14px; font-size: 28px; letter-spacing: .1em; } .f-info .row img { height: 44px; }
    .f-info .row i { width: 44px; height: 44px; background: #fff; -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    .f-info .fxr { font-size: 26px; text-transform: uppercase; } .f-info .sm { font-size: 22px; color: #8c92a4; }
  </style>`);

  let tickerCard = null, lastTops = null, volDrag = null, fInfo = null, studioDrag = null;
  const CHEV_UP_2 = `<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 16l10-9 10 9"/><path d="M8 26l10-9 10 9"/></svg>`;
  const CHEV_DN_2 = `<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 10l10 9 10-9"/><path d="M8 20l10 9 10-9"/></svg>`;
  const CHEV_MENU = `<svg viewBox="0 0 36 36" width="52" height="52" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 22l11-10 11 10"/></svg>`;

  // ---- setup option drawer (GameModeSettingsControls): a bottom bar with the ︽ chevron; open, it shows
  // stepped sliders (‹ track with labelled stops ›) under each label. Locked = the lock icon instead. ----
  const drawerOpen = {};
  function drawer(id, left, right, unlocked, sliders) {
    const open = unlocked && drawerOpen[id];
    const chev = unlocked ? `<div class="f-chev" data-a="drawer" data-id="${id}">${open ? CHEV_DN_2 : CHEV_UP_2}</div>`
                          : `<div class="f-chev" style="cursor:default"><img src="/ui/sys_lock" style="height:44px"></div>`;
    const sl = sl => sl ? `<div class="f-slider"><span class="arr" data-a="${sl.a}" data-v="${Math.max(0, sl.i - 1)}">‹</span>
        <div class="d-track">${sl.stops.map((t, k) => `<b class="${k === sl.i ? 'on' : ''}" data-a="${sl.a}" data-v="${k}" style="left:${sl.stops.length < 2 ? 50 : 4 + k / (sl.stops.length - 1) * 92}%"><i></i><span>${t}</span></b>`).join('')}</div>
        <span class="arr" data-a="${sl.a}" data-v="${Math.min(sl.stops.length - 1, sl.i + 1)}">›</span></div>` : '<div></div>';
    return `<div class="f-bar" style="height:${open ? 300 : 123}px;bottom:0"><div class="f-row" style="top:0;height:123px"><div>${left}</div>${chev}<div>${right}</div></div>
      ${open ? `<div class="f-row" style="top:118px;height:150px">${sl(sliders[0])}<div></div>${sl(sliders[1])}</div>` : ''}</div>`;
  }

  // ---- game start: the diagonal yellow/magenta/blue/green stripe wipe with the mode's icon (p012) ----
  let wipeSeen = {};
  function stripeWipe(icon) {
    const el = document.createElement('div'); el.className = 'o-swipe';
    el.innerHTML = `<div class="band"><i style="background:#FFF100"></i><i style="background:#EB0C6D"></i><i style="background:#00BFF3"></i><i style="background:#50B048"></i></div>
      <div class="ring"><i style="-webkit-mask-image:url('/ui/${icon}');mask-image:url('/ui/${icon}')"></i></div>`;
    requestAnimationFrame(() => stage.appendChild(el)); setTimeout(() => el.remove(), 1600);   // after the screen switch clears the stage
  }
  function wipeOnStart(m, icon) {
    const key = m.id, prev = wipeSeen[key];
    wipeSeen[key] = m.phase;
    if (prev === 'lobby' && m.phase !== 'lobby') stripeWipe(icon);
  }
  const INSTR = ['synth', 'vocal', 'guitar', 'drums', 'horns', 'strings', 'sampler'];
  const KEYS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
  const circlePos = key => { const ki = KEYS.indexOf(key); return ki < 0 ? 0 : (ki + (ki % 2 === 1 ? 6 : 0)) % 12; };
  const CIRCLE_KEYS = KEYS.reduce((a, k, ki) => { a[(ki + (ki % 2 === 1 ? 6 : 0)) % 12] = k; return a; }, []);

  let toastTimer = null;
  function showToast(msg) {
    let el = document.getElementById('om-toast');
    if (!el) { el = document.createElement('div'); el.id = 'om-toast'; document.body.appendChild(el); }
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), 1550);
  }

  let fMutedAll = false, fVolBeforeMute = 1.0, fSoloSlot = -1;
  function renderCardInfoOverlay(state, opts) {
    const showRemap = !(opts && opts.showRemap === false);
    const vols = (state && state.mix && state.mix.volumes) || [];
    const fi = fInfo && state && state.pads && state.pads[fInfo.slot]?.top?.cid === fInfo.card.cid ? fInfo.card : null;
    if (!fi) fInfo = null;
    const KEYN = { C: 'C', Cs: 'Db', D: 'D', Ds: 'Eb', E: 'E', F: 'F', Fs: 'Gb', G: 'G', Gs: 'Ab', A: 'A', As: 'Bb', B: 'B' };
    setHtml(layer('f-info'), fi ? `<div class="pz" style="z-index:60"><div class="dim" data-a="f-info-x"></div><div class="f-info" data-a="f-info-x">
        <img class="art" src="/art/${encodeURIComponent(fi.image)}" alt=""><div class="tx"><b>${esc(fi.name).toUpperCase()}</b><span>${esc(fi.artist).toUpperCase()}</span>
        <div class="row"><img src="/ui/${CARD_SPR[fi.type] || 'sys_wild_card'}" alt=""> ${esc(fi.type === 'Fx' ? 'FX' : fi.type).toUpperCase()} · LEVEL ${fi.power || '—'}</div>
        ${fi.icon ? `<div class="row"><i style="-webkit-mask-image:url('/ui/${esc(fi.icon)}');mask-image:url('/ui/${esc(fi.icon)}')"></i> ${esc(DECK_NAME[fi.icon] || fi.icon).toUpperCase()}</div>` : ''}
        ${fi.key && fi.key !== 'None' ? `<div class="row">${KEYN[fi.key] || fi.key} ${fi.mode === 'Minor' ? 'MINOR' : 'MAJOR'} · ${Math.round(fi.bpm || 0)} BPM</div>` : ''}
        <div class="row">${(fi.instruments || []).filter((x, i, a) => a.indexOf(x) === i).map(x => `<i style="-webkit-mask-image:url('/ui/instrument_${String(x).toLowerCase()}');mask-image:url('/ui/instrument_${String(x).toLowerCase()}')"></i>`).join('')}</div>
        ${fi.fx ? `<div class="row fxr">${fxTags(fi.fx)}</div>` : ''}
        ${(fi.genres || []).length || fi.year ? `<div class="row sm" style="font-size:21px;color:#bbb">${(fi.genres || []).map(g => esc(g).toUpperCase()).join(' · ')}${fi.year ? ` · ${esc(fi.year)}` : ''}</div>` : ''}
        ${(() => { const p = [fi.print, fi.num].filter(Boolean).join(' '); const art = fi.illustrator ? `ART: ${fi.illustrator.toUpperCase()}` : ''; const line = [p, art].filter(Boolean).join(' · '); return line ? `<div class="row sm">${esc(line)}</div>` : ''; })()}
        <div class="fi-acts">
          <button class="fi-btn${fSoloSlot === fInfo.slot ? ' on' : ''}" data-a="fi-solo" data-k="${fInfo.slot}">${fSoloSlot === fInfo.slot ? 'UNSOLO' : 'SOLO'}</button>
          <button class="fi-btn${(vols[fInfo.slot] ?? 0.683) < 0.04 ? ' muted' : ''}" data-a="fi-mute" data-k="${fInfo.slot}">${(vols[fInfo.slot] ?? 0.683) < 0.04 ? 'UNMUTE' : 'MUTE'}</button>
        </div></div></div></div>` : '');
  }
  function freestyle(state, m) {
    const mix = state.mix || {}, open = !!mix.studioOpen, vols = mix.volumes || [];
    // the ticker names the card most recently added to the mix
    const tops = state.pads.map(p => p.top?.cid || null);
    if (lastTops) tops.forEach((cid, i) => { if (cid && cid !== lastTops[i]) tickerCard = state.pads[i].top; });
    if (!tickerCard || !tops.includes(tickerCard.cid)) tickerCard = state.pads.map(p => p.top).filter(Boolean).pop() || null;
    lastTops = tops;

    const muteSvg = fMutedAll
      ? `<svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 18h8l10-9v30l-10-9h-8z"/><path d="M35 19l9 10M44 19l-9 10"/></svg>`
      : `<svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 18h8l10-9v30l-10-9h-8z"/><path d="M34 17a10 10 0 0 1 0 14"/><path d="M39 12a17 17 0 0 1 0 24"/></svg>`;
    const ssSvg = `<svg viewBox="0 0 48 48" width="42" height="42" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="10" width="36" height="24" rx="5"/><path d="M16 40h16M16 24v-5M24 27V17M32 24v-7"/></svg>`;
    const recSvg = fRecOn
      ? `<svg viewBox="0 0 48 48" width="42" height="42" fill="currentColor"><rect x="13" y="13" width="22" height="22" rx="4"/></svg>`
      : `<svg viewBox="0 0 48 48" width="42" height="42" fill="#FF2D55"><circle cx="24" cy="24" r="13"/></svg>`;
    const recTimeStr = fRecOn ? `${String(Math.floor(fRecSec / 60)).padStart(2, '0')}:${String(Math.floor(fRecSec % 60)).padStart(2, '0')}` : '';
    const handoffSvg = `<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="currentColor" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="13" width="18" height="26" rx="3"/><path d="M25 22h14m-6-6l6 6-6 6"/><path d="M31 11h8a2 2 0 0 1 2 2v22a2 2 0 0 1-2 2h-8"/></svg>`;
    const isDb = m && m.id === 'doubleboard';
    const b1Live = !!(state.board && state.board.state === 'connected');
    const b2Live = !!(settingsCache && settingsCache.board2Connected);
    const dbPairPill = isDb ? `<span class="adj-top-pill${b1Live && b2Live ? ' on' : ''}" data-a="db-pair" title="Pair First & Second Board" style="border-color:${b1Live && b2Live ? '#39FF9E' : '#00E5FF'};color:${b1Live && b2Live ? '#8FFFC8' : '#8CF4FF'}">🎛 B1 ${b1Live ? '✓' : '…'} · B2 ${b2Live ? '✓' : '…'}</span>` : '';
    const isCoverMobile = !!(settingsCache && !settingsCache.isDesktop && !document.body.classList.contains('fold-tall'));
    const pocketPill = isCoverMobile ? `<span class="adj-top-pill" data-a="pk-open" title="One-Handed Folded Pocket Controller" style="border-color:#FFF10088;color:#FFF799">📱 POCKET</span>` : '';
    setHtml(layer('f-base'), `<div class="o-dots"></div>
      <div class="o-topbar"><div class="l"><span data-a="menu" title="Menu">${CHEV_MENU}</span>${tvAudioPillHtml()}${dbPairPill}${pocketPill}<span class="adj-top-pill${window.OMAutoDj?.isEnabled?.() ? ' on' : ''}" id="om-adj-top-pill" data-a="st-autodj" title="Endless Auto-DJ">${window.OMAutoDj?.isEnabled?.() ? '🎧 AUTO-DJ ON' : '🎧 AUTO-DJ'}</span>${fRecOn ? `<span class="f-rec-pill" data-a="f-rec" title="Stop Recording"><i></i>REC ${recTimeStr}</span>` : ''}</div>${isDb ? 'DOUBLE BOARD' : 'FREESTYLE'}<div class="r">${boardIcon(state)}<div class="o-icon${fRecOn ? ' f-rec-on' : ''}" data-a="f-rec" style="color:${fRecOn ? '#fff' : '#000'}" title="${fRecOn ? 'Stop Live Recording' : 'Record Live Mix (.WAV)'}">${recSvg}</div><div class="o-icon" data-a="st-handoff" style="color:#000" title="Instant Device Handoff">${handoffSvg}</div><div class="o-icon${fMutedAll ? ' f-muted' : ''}" data-a="f-muteall" style="color:${fMutedAll ? '#fff' : '#000'}" title="Quick Mute / Unmute Audio">${muteSvg}</div><div class="o-icon" data-a="connect" style="color:#000" title="Connect a phone">${WIFI_SVG}</div><div class="o-icon mx-save" data-a="mix-save"><img src="/ui/sys_mixes_add" alt=""></div></div></div>`);

    // slots; with the studio panel open, volume lines across each card (dual side-by-side stems for Wild cards in 2-color slots)
    const WILD_DUAL = {
      0: [['LEAD', '#FFF100'], ['LOOP', '#EB0C6D']],
      2: [['LOOP', '#EB0C6D'], ['BEAT', '#00BFF3']],
      4: [['BEAT', '#00BFF3'], ['BASS', '#50B048']],
    };
    const slotAcceptsCard = (card, padIdx) => {
      if (!card) return true;
      const t = String(card.type || '').toLowerCase();
      const s = ((padIdx % 5) + 5) % 5;
      if (t === 'wild' || t === 'fx') return true;
      if (t === 'lead') return s === 0;
      if (t === 'loop') return s === 0 || s === 1 || s === 2;
      if (t === 'beat') return s === 2 || s === 3 || s === 4;
      if (t === 'bass') return s === 4;
      return true;
    };
    const canSwapSlots = (fromIdx, toIdx) => {
      if (fromIdx === toIdx) return false;
      const cA = state.pads[fromIdx]?.top || null;
      const cB = state.pads[toIdx]?.top || null;
      return slotAcceptsCard(cA, toIdx) && slotAcceptsCard(cB, fromIdx);
    };
    const pVols = mix.partVolumes || [];
    const slots = layer('f-slots');
    const isTenSlots = state.pads.length > 5;
    if (isTenSlots && !document.getElementById('db10-style')) {
      const ds = document.createElement('style'); ds.id = 'db10-style';
      ds.textContent = `.db10-wrap{position:absolute;left:0;right:0;top:134px;bottom:164px;display:flex;flex-direction:column;justify-content:center;gap:14px;padding:0 54px;box-sizing:border-box}
        .db10-sec{display:flex;flex-direction:column;gap:8px;background:rgba(12,14,24,.62);border:1.5px solid rgba(255,255,255,.12);border-radius:20px;padding:10px 22px 14px;box-sizing:border-box}
        .db10-sec.b2{border-color:rgba(0,229,255,.32);background:rgba(8,16,28,.66)}
        .db10-hdr{display:flex;align-items:center;justify-content:space-between;font:900 18px/1 var(--o-avenir,sans-serif);letter-spacing:.18em;color:#cfd8ef;padding:0 6px}
        .db10-hdr .st{font-size:14px;letter-spacing:.12em;padding:4px 12px;border-radius:99px;background:#ffffff14;color:#9eaac6}
        .db10-hdr .st.ok{background:#39FF9E26;color:#8FFFC8;border:1px solid #39FF9E66}
        .db10-row.o-slots{position:relative !important;top:auto !important;left:auto !important;right:auto !important;width:100% !important;transform:none !important;display:grid !important;grid-template-columns:repeat(5,1fr);gap:24px;justify-items:center;align-items:center}
        .db10-row.o-slots .o-slot{width:290px !important;height:290px !important;margin:0 !important}`;
      document.head.appendChild(ds);
    }
    if (!volDrag && !window.__slotDragging) {
      if (isTenSlots) {
        const b1Meta = b1Live ? `CONNECTED${state.board?.battery >= 0 ? ' · ' + state.board.battery + '%' : ''}` : (state.board?.state || 'SCANNING').toUpperCase();
        const b2Meta = b2Live ? `CONNECTED${settingsCache?.board2Battery >= 0 ? ' · ' + settingsCache.board2Battery + '%' : ''}` : 'SCANNING FOR BOARD 2';
        setHtml(slots, `<div class="db10-wrap">
          <div class="db10-sec b1">
            <div class="db10-hdr"><span>BOARD 1 · SLOTS 1–5</span><span class="st${b1Live ? ' ok' : ''}">${esc(b1Meta)}</span></div>
            <div class="o-slots db10-row">${slotsHtml(state, { pads: state.pads.slice(0, 5) })}</div>
          </div>
          <div class="db10-sec b2">
            <div class="db10-hdr"><span>BOARD 2 · SLOTS 6–10</span><span class="st${b2Live ? ' ok' : ''}" data-a="db-pair" style="cursor:pointer">${esc(b2Meta)}</span></div>
            <div class="o-slots db10-row">${slotsHtml(state, { pads: state.pads.slice(5, 10) })}</div>
          </div>
        </div>`);
      } else {
        setHtml(slots, `<div class="o-slots" style="top:387px">${slotsHtml(state)}</div>`);
      }
      const slotEls = Array.from(slots.querySelectorAll('.o-slot'));
      slotEls.forEach((el, idxPos) => {
        const k = el.dataset.pad != null ? +el.dataset.pad : idxPos;
        const c = state.pads[k]?.top;
        const isMuted = c && (vols[k] ?? 0.683) < 0.04;
        el.classList.toggle('dragv', open && !!c);
        el.classList.toggle('sl-muted', !!isMuted);
        el.querySelectorAll('.vol,.sl-mtag').forEach(v => v.remove());
        if (isMuted && !open) el.insertAdjacentHTML('beforeend', `<div class="sl-mtag">MUTED</div>`);
        if (!open || !c) {
          el.onpointerdown = el.onpointermove = el.onpointerup = el.onpointercancel = null;
          if (c) {
            let lpTimer = null, didLong = false, didDrag = false, startX = 0, startY = 0, activePid = null, ghost = null, overSlot = -1;
            const cleanupDrag = () => {
              clearTimeout(lpTimer);
              window.__slotDragging = false;
              el.style.opacity = '';
              if (ghost) { ghost.remove(); ghost = null; }
              slotEls.forEach(s => { s.style.outline = ''; s.style.boxShadow = ''; s.querySelectorAll('.sl-droptag').forEach(x => x.remove()); });
              activePid = null;
              overSlot = -1;
            };
            el.onpointerdown = ev => {
              didLong = false; didDrag = false; activePid = ev.pointerId;
              startX = ev.clientX; startY = ev.clientY;
              clearTimeout(lpTimer);
              lpTimer = setTimeout(() => {
                if (didDrag) return;
                didLong = true;
                haptic('heavy');
                uiSfx('slider_');
                post('/api/studio', { action: 'volume', slot: k, value: isMuted ? 0.683 : 0 });
                showToast(isMuted ? `UNMUTED SLOT ${k + 1}` : `MUTED SLOT ${k + 1}`);
              }, 440);
            };
            el.onpointermove = ev => {
              if (activePid !== ev.pointerId) return;
              const dx = ev.clientX - startX, dy = ev.clientY - startY;
              if (!didDrag && Math.hypot(dx, dy) > 22) {
                didDrag = true;
                clearTimeout(lpTimer);
                window.__slotDragging = true;
                try { el.setPointerCapture(ev.pointerId); } catch { }
                haptic('tick');
                el.style.opacity = '0.35';
                ghost = document.createElement('div');
                ghost.id = 'om-drag-ghost';
                ghost.style.cssText = 'position:fixed;z-index:9990;width:118px;height:118px;border-radius:14px;overflow:hidden;border:3px solid #00E5FF;box-shadow:0 16px 42px #000d,0 0 26px #00E5FF99;pointer-events:none;transform:translate(-50%,-50%) scale(1.06);background:#0c0e18';
                ghost.innerHTML = `<img src="/art/${encodeURIComponent(c.image || '')}" style="width:100%;height:100%;object-fit:cover;display:block">`;
                document.body.appendChild(ghost);
                slotEls.forEach((s, idx) => {
                  if (idx === k) return;
                  if (canSwapSlots(k, idx)) {
                    s.style.outline = '4px dashed #00E5FF';
                    s.style.boxShadow = '0 0 36px rgba(0,229,255,.55)';
                    const hasCard = !!state.pads[idx]?.top;
                    s.insertAdjacentHTML('beforeend', `<div class="sl-droptag" style="position:absolute;inset:0;display:grid;place-items:center;background:rgba(0,229,255,.16);color:#fff;font:900 28px/1 var(--o-avenir,sans-serif);letter-spacing:.14em;text-shadow:0 2px 10px #000;pointer-events:none;z-index:8">${hasCard ? '⇄ SWAP' : '↓ MOVE'}</div>`);
                  }
                });
              }
              if (didDrag && ghost) {
                ghost.style.left = ev.clientX + 'px';
                ghost.style.top = ev.clientY + 'px';
                let hit = -1;
                slotEls.forEach((s, idx) => {
                  if (idx === k || !canSwapSlots(k, idx)) return;
                  const r = s.getBoundingClientRect();
                  const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
                  if (inside) hit = idx;
                  s.style.outline = inside ? '5px solid #39FF9E' : '4px dashed #00E5FF';
                  s.style.boxShadow = inside ? '0 0 46px rgba(57,255,158,.75)' : '0 0 36px rgba(0,229,255,.55)';
                });
                if (hit !== overSlot && hit >= 0) haptic('tap');
                overSlot = hit;
              }
            };
            el.onpointerup = ev => {
              if (activePid !== ev.pointerId) return;
              const target = overSlot;
              const wasDragging = didDrag;
              cleanupDrag();
              if (wasDragging && target >= 0 && canSwapSlots(k, target)) {
                const hadTarget = !!state.pads[target]?.top;
                haptic('heavy');
                uiSfx('card_place');
                post('/api/slots/swap', { from: k, to: target }).then(r => r.json()).then(d => {
                  if (d && d.ok) showToast(hadTarget ? `⇄ SWAPPED SLOT ${k + 1} ↔ SLOT ${target + 1}` : `→ MOVED TO SLOT ${target + 1}`);
                  else if (d && d.error) showToast(d.error.toUpperCase());
                }).catch(() => {});
              }
            };
            el.onpointercancel = () => cleanupDrag();
            el.onclick = () => { if (didLong || didDrag) { didLong = false; didDrag = false; return; } haptic('tap'); fInfo = { card: c, slot: k }; uiSfx('card_inspect'); window.OrigUI.render(lastState); };
          } else {
            el.onclick = null;
          }
          return;
        }
        el.onclick = null;
        const dual = c.type === 'Wild' ? WILD_DUAL[k % 5] : null;
        if (dual) {
          const pv = pVols[k] || [0.683, 0.683];
          const l0 = pv[0] ?? 0.683, l1 = pv[1] ?? 0.683;
          const p0 = ((1 - l0) * 100).toFixed(1) + '%', p1 = ((1 - l1) * 100).toFixed(1) + '%';
          el.insertAdjacentHTML('beforeend', `<div class="vol vol-dual">
            <div class="vh" data-vp="0" style="--vc:${dual[0][1]}"><div class="shade" style="height:${p0}"></div><div class="tint" style="top:${p0}"></div><div class="ln" style="top:${p0}"></div><div class="vlbl">${dual[0][0]}</div></div>
            <div class="vh" data-vp="1" style="--vc:${dual[1][1]}"><div class="shade" style="height:${p1}"></div><div class="tint" style="top:${p1}"></div><div class="ln" style="top:${p1}"></div><div class="vlbl">${dual[1][0]}</div></div>
          </div>`);
          el.onpointerdown = e => {
            e.preventDefault();
            const r = el.getBoundingClientRect();
            const part = (e.clientX - r.left) < r.width / 2 ? 0 : 1;
            const nowT = performance.now();
            const dtKey = `_dt_${part}`;
            if (el[dtKey] && nowT - el[dtKey] < 320) {
              el[dtKey] = 0;
              haptic('double');
              uiSfx('slider_');
              if (pVols[k]) pVols[k][part] = 0.683;
              const vh = el.querySelector(`.vh[data-vp="${part}"]`);
              if (vh) { const yp = ((1 - 0.683) * 100).toFixed(1) + '%'; vh.querySelector('.ln').style.top = yp; vh.querySelector('.shade').style.height = yp; vh.querySelector('.tint').style.top = yp; }
              post('/api/studio', { action: 'volume', slot: k, part, value: 0.683 });
              showToast(`SLOT ${k + 1} ${dual[part][0]} · 0 dB`);
              return;
            }
            el[dtKey] = nowT;
            const cur = (pVols[k] && pVols[k][part] != null) ? pVols[k][part] : 0.683;
            volDrag = { k, part, y0: e.clientY, l0: cur };
            el.setPointerCapture(e.pointerId);
          };
          el.onpointermove = e => {
            if (!volDrag || volDrag.k !== k || volDrag.part == null) return;
            const scale = stage.getBoundingClientRect().height / 1080;
            const lvl = Math.max(0, Math.min(1, volDrag.l0 - (e.clientY - volDrag.y0) / scale / 300));
            const yp = ((1 - lvl) * 100).toFixed(1) + '%';
            const vh = el.querySelector(`.vh[data-vp="${volDrag.part}"]`);
            if (vh) { vh.querySelector('.ln').style.top = yp; vh.querySelector('.shade').style.height = yp; vh.querySelector('.tint').style.top = yp; }
            hapticTick(`fv-${k}-${volDrag.part}`, Math.round(lvl * 20));
            if (pVols[k]) pVols[k][volDrag.part] = lvl;
            const pt = volDrag.part;
            clearTimeout(volDrag.t); volDrag.t = setTimeout(() => post('/api/studio', { action: 'volume', slot: k, part: pt, value: lvl }), 50);
          };
          el.onpointerup = el.onpointercancel = () => { volDrag = null; };
          return;
        }
        const lv = vols[k] ?? 0.683, pct = ((1 - lv) * 100).toFixed(1) + '%';
        el.insertAdjacentHTML('beforeend', `<div class="vol"><div class="shade" style="height:${pct}"></div><div class="tint" style="top:${pct}"></div><div class="ln" style="top:${pct}"></div></div>`);
        el.onpointerdown = e => {
          e.preventDefault();
          const nowT = performance.now();
          if (el._dt && nowT - el._dt < 320) {
            el._dt = 0;
            haptic('double');
            uiSfx('slider_');
            const yp = ((1 - 0.683) * 100).toFixed(1) + '%';
            el.querySelector('.ln').style.top = yp; el.querySelector('.shade').style.height = yp; el.querySelector('.tint').style.top = yp;
            post('/api/studio', { action: 'volume', slot: k, value: 0.683 });
            showToast(`SLOT ${k + 1} · 0 dB`);
            return;
          }
          el._dt = nowT;
          volDrag = { k, y0: e.clientY, l0: lv };
          el.setPointerCapture(e.pointerId);
        };   // no native image drag
        el.onpointermove = e => {
          if (!volDrag || volDrag.k !== k) return;
          const scale = stage.getBoundingClientRect().height / 1080;
          const lvl = Math.max(0, Math.min(1, volDrag.l0 - (e.clientY - volDrag.y0) / scale / 300));   // level += dy/300 (SlotVolumeControl)
          const yp = ((1 - lvl) * 100).toFixed(1) + '%';
          el.querySelector('.ln').style.top = yp; el.querySelector('.shade').style.height = yp; el.querySelector('.tint').style.top = yp;
          hapticTick(`fv-${k}`, Math.round(lvl * 20));
          clearTimeout(volDrag.t); volDrag.t = setTimeout(() => post('/api/studio', { action: 'volume', slot: k, value: lvl }), 60);
        };
        el.onpointerup = el.onpointercancel = () => { volDrag = null; };
      });
    }

    // card info (tap a card): art, song, artist, colour/level, key, tempo, instruments, FX rule
    renderCardInfoOverlay(state, { showRemap: true });

    const t = tickerCard, tk = layer('f-ticker', 'f-ticker');
    const ins = t ? (t.instruments || []).map(x => String(x).toLowerCase()).find(x => INSTR.includes(x)) : null;
    setHtml(tk, t ? `<b>${esc(t.artist || t.name).toUpperCase()}</b><span> — ${esc(t.name).toUpperCase()}</span>${ins ? `<i style="--ic:${COL[t.type] || '#fff'};-webkit-mask-image:url('/ui/instrument_${ins}');mask-image:url('/ui/instrument_${ins}')"></i>` : ''}` : '');
    tk.style.display = open ? 'none' : '';

    const bpm = Math.round(mix.tempo || 0), key = mix.key ? `${mix.key.replace('♭', 'b')} ${mix.minor ? 'MINOR' : 'MAJOR'}` : '—';
    const lo = mix.minTempo, hi = mix.maxTempo;
    const tempoPos = hi > lo ? Math.max(0, Math.min(1, (bpm - lo) / (hi - lo))) : 0;
    const bar = mix.bar ?? -1;
    const bar32 = Array.from({ length: TB.loopBars || 0 }, (_, i) => `<i class="${i % 4 === 0 ? 'tall' : ''}"></i>`).join('');
    const barEl = layer('f-bar', 'f-bar');
    document.body.classList.toggle('studio-open', open);
    barEl.style.height = open ? '300px' : '123px';
    if (!studioDrag) setHtml(barEl, `<div class="f-bar-prog"><i id="f-bar-prog"></i></div><div class="f-row" style="top:0;height:123px"><div id="f-bpm-lbl" data-a="f-bpm-rst" title="Double-tap to reset to card BPM">${bpm ? bpm + ' BPM' : '—'}${open ? `<span class="f-qpill" data-a="f-tapbpm">TAP</span><span class="f-qpill f-mix" data-a="f-dropmix" title="DropMix random key & BPM transition">⚡ MIX</span>` : ''}</div>
        <div class="f-chev" data-a="studio">${open ? CHEV_DN_2 : CHEV_UP_2}</div><div id="f-key-lbl">${key}${open ? `<span class="f-mode" data-a="kmode"></span>` : ''}</div></div>
      <div class="f-row" style="top:118px;height:90px">
        <div class="f-slider"><span class="arr" data-a="t-">‹</span><div class="f-track" data-st="tempo"><b style="left:${(tempoPos * 100).toFixed(1)}%"></b></div><span class="arr" data-a="t+">›</span></div><div></div>
        <div class="f-slider"><span class="arr" data-a="k-">‹</span><div class="f-track" data-st="key"><b style="left:${(circlePos(mix.key) / 11 * 100).toFixed(1)}%"></b></div><span class="arr" data-a="k+">›</span></div></div>
      <div class="f-time" style="top:218px">${bar32}</div>`);
    bindStudioSliders(barEl);
    if (!barEl._swipeBound) {
      barEl._swipeBound = true;
      let sy0 = null, sx0 = null;
      barEl.addEventListener('pointerdown', ev => {
        if (ev.target.closest('.f-track')) { sy0 = null; return; }
        sy0 = ev.clientY; sx0 = ev.clientX;
      }, { passive: true });
      barEl.addEventListener('pointerup', ev => {
        if (sy0 == null) return;
        const dy = ev.clientY - sy0, dx = ev.clientX - sx0;
        sy0 = null;
        const isOpen = !!((lastState && lastState.mix) || {}).studioOpen;
        if (Math.abs(dy) > 30 && Math.abs(dy) > Math.abs(dx) * 1.4) {
          if (dy < 0 && !isOpen) { haptic('tap'); post('/api/studio', { action: 'open', value: 1 }); }
          else if (dy > 0 && isOpen) { haptic('tap'); post('/api/studio', { action: 'open', value: 0 }); }
        } else if (!isOpen && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          const dir = dx > 0 ? 1 : -1;
          haptic('tick'); uiSfx('slider_');
          post('/api/studio', { action: 'key', value: dir });
          showToast(dir > 0 ? 'KEY UP ›' : '‹ KEY DOWN');
        }
      }, { passive: true });
    }
  }

  // ======================================================================================
  function bindStudioSliders(barEl) {
    barEl.querySelectorAll('.f-track[data-st]').forEach(tr => {
      if (tr._bound) return; tr._bound = true;
      const kind = tr.dataset.st;
      let lastKeyPos = -1, sentKeyPos = -1;
      const apply = (clientX, final) => {
        const r = tr.getBoundingClientRect(), mx = (lastState && lastState.mix) || {};
        const f = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)));
        const thumb = tr.querySelector('b'); if (thumb) thumb.style.left = (f * 100).toFixed(1) + '%';
        if (kind === 'tempo') {
          const lo = mx.minTempo || 70, hi = mx.maxTempo || 155;
          const val = Math.round(lo + (hi - lo) * f);
          hapticTick('st-tempo', val);
          const lbl = document.getElementById('f-bpm-lbl'); if (lbl && lbl.firstChild) lbl.firstChild.nodeValue = val + ' BPM';
          clearTimeout(tr._t);
          tr._t = setTimeout(() => post('/api/studio', { action: 'tempo', value: val }), final ? 0 : 70);
        } else {
          const targetPos = Math.round(11 * f);
          const keyName = (CIRCLE_KEYS[targetPos] || 'C').replace('♭', 'b');
          const lbl = document.getElementById('f-key-lbl');
          if (lbl && lbl.firstChild) lbl.firstChild.nodeValue = `${keyName} ${mx.minor ? 'MINOR' : 'MAJOR'}`;
          if (final || targetPos !== lastKeyPos) {
            lastKeyPos = targetPos;
            hapticTick('st-key', targetPos);
            clearTimeout(tr._t);
            const flush = () => {
              const base = sentKeyPos >= 0 ? sentKeyPos : circlePos(((lastState && lastState.mix) || {}).key);
              const d = lastKeyPos - base;
              if (d !== 0) {
                sentKeyPos = lastKeyPos;
                post('/api/studio', { action: 'key', value: d });
              }
            };
            if (final) flush();
            else tr._t = setTimeout(flush, 55);
          }
        }
      };
      tr.onpointerdown = e => { e.preventDefault(); e.stopPropagation(); studioDrag = kind; haptic('tap'); lastKeyPos = sentKeyPos = circlePos((lastState.mix || {}).key); tr.setPointerCapture(e.pointerId); apply(e.clientX, false); };
      tr.onpointermove = e => { if (studioDrag === kind) apply(e.clientX, false); };
      tr.onpointerup = tr.onpointercancel = e => { if (studioDrag !== kind) return; apply(e.clientX, true); haptic('tap'); uiSfx('slider_'); studioDrag = null; };
    });
  }
  // Clash (recorded on the device: docs/ORIGINAL_UI.md "Clash")
  // ======================================================================================
  const TEAM_ICON = { Red: 'fever', Blue: 'ouroboros' };      // team deck icons: refreshed from Icon Select each render
  const SLOT_COL = [['#FFF100', '#EB0C6D'], ['#EB0C6D'], ['#EB0C6D', '#00BFF3'], ['#00BFF3'], ['#00BFF3', '#50B048']];
  const CARD_SPR = { Bass: 'sys_green_card', Beat: 'sys_blue%20card', Loop: 'sys_red_card', Lead: 'sys_yellow_card', Wild: 'sys_wild_card', Fx: 'sys_fx_card' };
  document.head.insertAdjacentHTML('beforeend', `<style>
    .c-slot.wt .c-bars i { background: #ff2a2a !important; opacity: var(--wa, 1); }
    .c-foul .art { opacity: .45; filter: grayscale(.6); }
    .c-foul .bad { position: absolute; inset: 0; border-radius: 10px; background: url('/ui/sys_blocked_icon') center / 58% no-repeat; box-shadow: 0 0 0 6px #ff2a2a, 0 0 30px 6px #ff2a2a; animation: c-foul .5s steps(2) infinite; }
    @keyframes c-foul { 50% { box-shadow: 0 0 0 6px #ff2a2a33, 0 0 0 0 #0000; } }
    .c-scrim { position: absolute; top: 0; bottom: 0; background: #000d; z-index: 20; }
    .c-errtx { position: absolute; top: 400px; width: 760px; transform: translateX(-50%); z-index: 21; text-align: center; display: flex; flex-direction: column; gap: 34px; }
    .c-errtx b { font-size: 76px; font-weight: 800; letter-spacing: .1em; color: #ff3b3b; line-height: 1.15; }
    .c-errtx span { font-size: 46px; letter-spacing: .16em; }
    .c-circle { position: absolute; width: 524px; height: 524px; margin: -262px 0 0 -262px; border-radius: 50%; display: grid; place-items: center; transition: background .3s, box-shadow .3s; }
    .c-circle svg { position: absolute; inset: -14px; width: 552px; height: 552px; transform: rotate(-90deg); }
    .c-circle .n { font-family: var(--o-din); font-weight: 700; font-size: 300px; line-height: 1; letter-spacing: -.02em; }
    .c-circle.off { background: #1c1c1e; box-shadow: inset 0 0 0 4px #ffffff10; }
    .c-circle.off .n { color: #111; -webkit-text-stroke: 7px #fff; text-shadow: 0 0 22px #fff8; }
    .c-circle.on { background: radial-gradient(#fff 60%, #e9e9e9 100%); box-shadow: 0 0 0 6px #fff, 0 0 70px 18px #fff9; }
    .c-circle.on .n { color: #555; }
    .c-glow { position: absolute; width: 900px; height: 900px; margin: -450px 0 0 -450px; border-radius: 50%; filter: blur(60px); opacity: .55;
      background: conic-gradient(from 0deg, #FFF100, #EB0C6D, #7665B0, #00BFF3, #50B048, #FFF100); animation: c-rot 9s linear infinite; pointer-events: none; }
    @keyframes c-rot { to { transform: rotate(360deg); } }
    .c-col { position: absolute; left: 873px; top: 45px; width: 177px; }
    .c-slot { position: absolute; left: 0; width: 177px; height: 177px; }
    .c-slot .frame { position: absolute; inset: 0; width: 100%; height: 100%; transform: scaleX(-1); filter: drop-shadow(0 0 8px var(--g1)) drop-shadow(0 0 8px var(--g2)); }
    .c-slot .art { position: absolute; inset: 0; border-radius: 6px; overflow: hidden; } .c-slot .art img { width: 100%; height: 100%; object-fit: cover; }
    .c-slot .x { position: absolute; inset: -10px; background: url('/ui/sys_remove_card_icon') center / 90% no-repeat; }
    .c-bars { position: absolute; top: 14px; width: 150px; height: 150px; display: flex; flex-direction: column; gap: 9px; }
    .c-bars.r { left: calc(100% + 8px); } .c-bars.l { right: calc(100% + 8px); align-items: flex-end; }
    .c-bars i { height: 42px; background: #ffffff1c; }
    .c-bars i:nth-child(1) { width: 100%; } .c-bars i:nth-child(2) { width: 80%; } .c-bars i:nth-child(3) { width: 60%; }
    .c-bars.r i { clip-path: polygon(0 0, 100% 0, calc(100% - 42px) 100%, 0 100%); } .c-bars.l i { clip-path: polygon(0 0, 100% 0, 100% 100%, 42px 100%); }
    .c-pips { position: absolute; width: 300px; margin-left: -150px; top: 760px; display: flex; justify-content: center; gap: 30px; }
    .c-pips div { width: 120px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
    .c-pips b { width: 120px; height: 14px; border-radius: 7px; background: #fff; } .c-pips b.used { background: #ffffff40; }
    .c-pips img { height: 64px; }
    .c-team { position: absolute; width: 130px; height: 130px; margin: -65px 0 0 -65px; background: #fff; -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    .c-hand { position: absolute; margin-left: -50px; width: 100px; top: 740px; height: 110px; display: grid; place-items: center; font-family: var(--o-din); font-weight: 700; font-size: 64px; color: #000;
      background: url('/ui/icon_cardcount') center / contain no-repeat; filter: invert(1); }
    /* SlotScoreIndicator: "+N" over the slot (text/background colours imported: slot/bounty, FX, mix fill),
       with its score-burst particles; CardEnterBurst: the card's colours flaring out of the slot (centre/left/right) */
    .c-pop { position: absolute; width: 200px; height: 200px; margin: -100px 0 0 -100px; border-radius: 24px; background: #000c; color: var(--om-SlotScoreIndicator-slotScoreColor);
      display: grid; place-items: center; animation: c-pop 1.5s cubic-bezier(.2,.8,.2,1) forwards; pointer-events: none; z-index: 6; opacity: 0; }
    .c-pop .ring { position: absolute; inset: 18px; border-radius: 50%; border: 7px solid currentColor; }
    .c-pop b { position: relative; font-family: var(--o-din); font-weight: 700; font-size: 104px; letter-spacing: -.04em; line-height: 1; }
    .c-pop.fx { background: var(--om-SlotScoreIndicator-fxScoreBackgroundColor); color: var(--om-SlotScoreIndicator-fxScoreColor); } .c-pop.mix { color: var(--om-SlotScoreIndicator-mixFillScoreColor); } .c-pop.neg { color: #f33; }
    .c-pop .burst { position: absolute; left: 50%; top: 50%; width: 460px; height: 460px; margin: -230px 0 0 -230px; z-index: -1;
      background: currentColor; -webkit-mask: url('/ui/glow_burst') center / contain no-repeat; mask: url('/ui/glow_burst') center / contain no-repeat; animation: c-burst .8s ease-out forwards; }
    @keyframes c-pop { 0% { opacity: 0; transform: scale(.3); } 12% { opacity: 1; transform: scale(1.12); } 22% { transform: scale(1); } 78% { opacity: 1; } 100% { opacity: 0; transform: scale(.96); } }
    @keyframes c-burst { 0% { opacity: .9; transform: scale(.25); } 100% { opacity: 0; transform: scale(1.5); } }
    .c-enter { position: absolute; pointer-events: none; mix-blend-mode: screen; z-index: 4; }
    .c-enter .core { position: absolute; left: -330px; top: -330px; width: 660px; height: 660px; background: var(--c1);
      -webkit-mask: url('/ui/glow_burst') center / contain no-repeat; mask: url('/ui/glow_burst') center / contain no-repeat; animation: c-flare 1.1s ease-out forwards; }
    .c-enter .band { position: absolute; left: -1100px; width: 2200px; top: -110px; height: 220px; filter: blur(40px);
      background: linear-gradient(90deg, transparent, var(--c2) 30%, var(--c1) 50%, var(--c2) 70%, transparent); animation: c-band 1.1s ease-out forwards; }
    .c-enter .col { position: absolute; top: -700px; height: 1400px; left: -120px; width: 240px; filter: blur(50px);
      background: linear-gradient(180deg, transparent, var(--c1) 50%, transparent); animation: c-band 1.1s ease-out forwards; }
    @keyframes c-flare { 0% { opacity: 1; transform: scale(.3); } 25% { opacity: 1; } 100% { opacity: 0; transform: scale(1.3); } }
    @keyframes c-band { 0% { opacity: 0; transform: scaleX(.3); } 15% { opacity: .95; } 100% { opacity: 0; transform: scaleX(1.1); } }
    .c-wheel { position: absolute; width: 560px; height: 560px; margin: -280px 0 0 -280px; border-radius: 50%; overflow: visible; }
    .c-wheel .pie { position: absolute; inset: 0; border-radius: 50%; box-shadow: 0 0 0 12px #000, 0 0 0 20px transparent; }
    .c-wheel .ring { position: absolute; inset: -26px; border-radius: 50%; background: conic-gradient(#FFF100, #EB0C6D, #7665B0, #00BFF3, #50B048, #FFF100);
      -webkit-mask: radial-gradient(closest-side, transparent 92%, #000 93%); mask: radial-gradient(closest-side, transparent 92%, #000 93%); filter: drop-shadow(0 0 20px #fff8); }
    .c-wheel .ptr { position: absolute; left: 50%; top: -46px; margin-left: -24px; border-left: 24px solid transparent; border-right: 24px solid transparent; border-top: 40px solid #FFC800; filter: drop-shadow(0 0 6px #000); }
    .c-wheel .glyph { position: absolute; width: 110px; height: 110px; margin: -55px 0 0 -55px; background: center / contain no-repeat; }
    .c-cancel { position: absolute; font-size: 40px; font-weight: 700; letter-spacing: .12em; }
    .c-fx { position: absolute; left: 1100px; right: 0; top: 0; bottom: 0; background: #111e; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 30px; text-align: center; padding: 0 60px; }
    .c-fx h2 { margin: 0; font-size: 92px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
    .c-fx .pics { display: flex; align-items: center; gap: 20px; } .c-fx .pics .pp { height: 90px; } .c-fx .pics .pinst { filter: invert(1); }
    .c-fx .pics .pnum { position: relative; padding-left: 34px; } .c-fx .pics .pnum .sign { position: absolute; left: 0; top: 50%; height: 56px; transform: translateY(-50%); background: #111; border-radius: 50%; }
    .c-fx .pics .pdot { width: 18px; height: 18px; border-radius: 50%; background: #fff; }
    .c-fx p { margin: 0; font-size: 50px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; line-height: 1.25; }
    .c-win { position: absolute; inset: 0; }
    .c-win .sparks { position: absolute; inset: 0; background-image: radial-gradient(#fff 1px, transparent 1.5px), radial-gradient(#f5c542 1px, transparent 1.5px);
      background-size: 37px 41px, 53px 47px; opacity: .35; animation: c-twinkle 3s linear infinite; }
    @keyframes c-twinkle { to { background-position: 0 40px, 30px -50px; } }
    .c-win .row { position: absolute; left: 63px; right: 63px; bottom: 50px; display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 40px; font-family: var(--o-din); font-weight: 700; font-size: 100px; }
    .c-win .row .mid { display: flex; align-items: center; gap: 30px; } .c-win .row .mid i { flex: 1; height: 3px; background: #fff6; }
    .c-win .side { display: flex; align-items: center; gap: 30px; }
    .c-coin { position: absolute; left: 50%; top: 520px; width: 520px; height: 520px; margin: -260px 0 0 -260px; }
    /* ---- Interactive Card Battle Arena (Clash Overhaul: Score Surge, Slot Shatter, Callouts & K.O. Finisher) ---- */
    @keyframes c-shake { 0%,100%{transform:translate(0,0)} 18%{transform:translate(-14px,8px) rotate(-.4deg)} 38%{transform:translate(12px,-9px) rotate(.4deg)} 60%{transform:translate(-8px,5px)} 80%{transform:translate(6px,-4px)} }
    .c-arena-shake { animation: c-shake .36s cubic-bezier(.36,.07,.19,.97) both !important; }
    .c-surge { position: absolute; left: 165px; right: 165px; top: 34px; height: 34px; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 22px; pointer-events: none; z-index: 8; }
    .c-surge .bar { position: relative; height: 22px; border-radius: 999px; background: rgba(15,18,28,.84); border: 2.5px solid #ffffff30; overflow: hidden; box-shadow: 0 6px 22px #000b; }
    .c-surge .bar.r .fill { position: absolute; right: 0; top: 0; bottom: 0; background: linear-gradient(270deg, #FF2A5F, #FF8E3C); box-shadow: 0 0 22px #FF2A5F; transition: width .35s cubic-bezier(.2,.9,.2,1); }
    .c-surge .bar.b .fill { position: absolute; left: 0; top: 0; bottom: 0; background: linear-gradient(90deg, #00D4FF, #3C7BFF); box-shadow: 0 0 22px #00D4FF; transition: width .35s cubic-bezier(.2,.9,.2,1); }
    .c-surge .bar.mp { border-color: #FFD600; box-shadow: 0 0 26px rgba(255,214,0,.85); animation: c-mp .55s ease-in-out infinite alternate; }
    @keyframes c-mp { to { filter: brightness(1.38); transform: scaleY(1.12); } }
    .c-surge .vs { font-family: var(--o-din); font-weight: 900; font-size: 28px; letter-spacing: .16em; padding: 5px 18px; border-radius: 999px; background: #0c0e18e6; border: 2px solid #ffffff45; color: #fff; text-shadow: 0 0 14px #fff8; white-space: nowrap; }
    .c-surge .vs.mp { border-color: #FFD600; color: #FFD600; box-shadow: 0 0 24px #FFD60099; }
    .c-shatter { position: absolute; pointer-events: none; z-index: 12; }
    .c-shatter .ring { position: absolute; left: -140px; top: -140px; width: 280px; height: 280px; border-radius: 50%; border: 12px solid var(--sc, #FF2A5F); box-shadow: 0 0 42px var(--sc, #FF2A5F); animation: c-sring .62s cubic-bezier(.1,.8,.2,1) forwards; }
    .c-shatter i { position: absolute; left: -16px; top: -16px; width: 32px; height: 32px; background: var(--sc, #fff); clip-path: polygon(50% 0%, 100% 60%, 25% 100%, 0% 35%); box-shadow: 0 0 16px var(--sc, #fff); animation: c-shard .75s cubic-bezier(.1,.85,.2,1) forwards; }
    @keyframes c-sring { 0% { opacity: 1; transform: scale(.25); } 100% { opacity: 0; transform: scale(2.35); } }
    @keyframes c-shard { 0% { opacity: 1; transform: translate(0,0) rotate(0deg) scale(1.2); } 100% { opacity: 0; transform: translate(var(--dx), var(--dy)) rotate(var(--rot)) scale(.15); } }
    .c-callout { position: absolute; left: 50%; top: 155px; transform: translateX(-50%); z-index: 15; pointer-events: none;
      font-family: var(--o-din); font-weight: 900; font-size: 72px; letter-spacing: .12em; color: #fff; padding: 10px 38px; border-radius: 18px;
      background: linear-gradient(90deg, rgba(0,0,0,.85), color-mix(in srgb, var(--cc, #FFD600) 42%, rgba(0,0,0,.9)), rgba(0,0,0,.85));
      border: 4px solid var(--cc, #FFD600); box-shadow: 0 0 44px var(--cc, #FFD600), 0 14px 40px #000c;
      text-shadow: 0 4px 18px #000; animation: c-call 1.45s cubic-bezier(.16,1,.3,1) forwards; white-space: nowrap; }
    @keyframes c-call { 0%{opacity:0;transform:translateX(-50%) scale(.4) skewX(-12deg)} 16%{opacity:1;transform:translateX(-50%) scale(1.08) skewX(-6deg)} 28%{transform:translateX(-50%) scale(1) skewX(-4deg)} 78%{opacity:1} 100%{opacity:0;transform:translateX(-50%) translateY(-34px) scale(.94)} }
    .c-fin-flash { position: absolute; inset: 0; z-index: 18; pointer-events: none; background: radial-gradient(circle, #fff 0%, #FFD600 42%, transparent 80%); animation: c-finf .95s ease-out forwards; }
    @keyframes c-finf { 0%{opacity:1;transform:scale(.6)} 25%{opacity:.92;transform:scale(1.2)} 100%{opacity:0;transform:scale(1.6)} }
    .c-win .ko-tag { font-family: var(--o-din); font-weight: 900; font-size: 62px; letter-spacing: .24em; color: #FFD600; text-shadow: 0 0 32px #FFD600, 0 6px 20px #000; animation: c-call 2.2s ease-out both; animation-fill-mode: none; }
  </style>`);

  // ---- WheelOfMisfortune, rebuilt from the original sprites and transforms (assets_raw/obb_ui/wheel_*) ----
  // Units: wheel local frame 623.3 px/unit (root 0.653 × 6.364 × 150 px); coin 783.6 px/unit; spinner 97.95 px/unit.
  // Disc rotation = −(pos·360 + 90)°; slice i covers pos ∈ [cumweight(i−1)/total, cumweight(i)/total) (imported slice weights).
  // Spin-up −10 rev/s until the next bar (+4 beats rules), spin-down v0 = −4 rev/s decaying v' = −0.9999·BPM/128·v for
  // exactly 8 beats, no overshoot. Slice tints (WheelOfMisfortune colours, imported): slice normal / highlight
  // while spinning / selected when stopped; glyphs volume dimmed (untargeted) / normal (targeted) / highlight (current,
  // spinning) / pulsing normal-to-selected when stopped (bonus colours on the bonus slice) at half-beat period.
  document.head.insertAdjacentHTML('beforeend', `<style>
    .wh { position: absolute; width: 0; height: 0; z-index: 8; pointer-events: none; }
    .wh .s { position: absolute; transform-origin: 50% 50%; }
    .wh .m { -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat; -webkit-mask-size: 100% 100%; mask-size: 100% 100%; }
    .wh .glow { -webkit-mask-mode: luminance; mask-mode: luminance; mix-blend-mode: plus-lighter; opacity: .5;
      background: url('/ui/wheel_rainbow_blurred') center / 100% 100%; }
    .wh .echo { mix-blend-mode: plus-lighter; }
    .wh-scrim { position: absolute; inset: -3000px; pointer-events: none; z-index: 7; }
    .wh-dim { position: absolute; width: 177px; height: 177px; border-radius: 6px; background: #000000a8; z-index: 7; pointer-events: none; }
    .wh-cancel { position: absolute; z-index: 9; transform: translateX(-50%); display: flex; align-items: center; gap: 14px;
      font-weight: 600; font-size: 50px; letter-spacing: .1em; white-space: nowrap; }
    .wh-cancel img { height: 64px; }
    .wh-first { position: absolute; left: 0; right: 0; text-align: center; font-size: 56px; letter-spacing: .2em; z-index: 9; }
  </style>`);
  const frac = x => x - Math.floor(x);
  const hashRand = id => frac(Math.sin(Number(id) * 12.9898 + 78.233) * 43758.5453);
  const sliceAt = pos => { const f = frac(pos); const i = SLICE_EDGES.findIndex((e, k) => k > 0 && f < e); return i > 0 ? i - 1 : SLICE_EDGES.length - 2; };
  // sprite helper: centre (x, y) px in the parent frame (y down), box w×h, rotation (css deg), tint (mask) or plain image
  const spr = (img, x, y, w, h, rot, tint, extra = '') => tint
    ? `<div class="s m ${extra}" style="left:${x - w / 2}px;top:${y - h / 2}px;width:${w}px;height:${h}px;transform:rotate(${rot}deg);background:${tint};-webkit-mask-image:url('/ui/${img}');mask-image:url('/ui/${img}')"></div>`
    : `<img class="s ${extra}" src="/ui/${img}" alt="" style="left:${x - w / 2}px;top:${y - h / 2}px;width:${w}px;height:${h}px;transform:rotate(${rot}deg)">`;
  const appearScale = u => { u = Math.max(0, Math.min(1, u)); return -1.8272 * u ** 3 + 2.6545 * u ** 2 + 0.1727 * u; };
  const disappearScale = u => { u = Math.max(0, Math.min(1, u)); return 2.1727 * u ** 3 - 3.1727 * u ** 2 + 1; };

  let WH = null;                                   // the live wheel: { id, el, t0, ... }
  function wheelPos(W, tNow) {
    const t = (tNow - W.t0) / 1000, up = W.up, k = Math.max(1e-6, 0.9999 * W.bpm / 128);   // the original's decay constants (WheelOfMisfortune.Update)
    const travelDown = 4 * (1 - Math.exp(-k * W.down)) / k;
    const p0 = W.target + 10 * up + travelDown;                                     // so the stop lands on target
    if (t <= 0) return p0;
    if (t < up) return p0 - 10 * t;
    const tau = Math.min(t - up, W.down);
    return p0 - 10 * up - 4 * (1 - Math.exp(-k * tau)) / k;
  }
  function buildWheel(W) {
    const U = 623.3, g = '#ffffff';
    const slices = [['wheel_slice_x_bg', 0.2288, -0.11, 512, 256, 0.101], ['wheel_slice_1_bg', 0.25, -0.25, 512, 512, 0.101],
                    ['wheel_slice_2_bg', -0.25, -0.25, 512, 512, 0.1], ['wheel_slice_3_bg', 0, 0.25, 1024, 512, 0.1]]
      .map(([f, x, y, w, h, sc], i) => spr(f, x * U, -y * U, w / 100 * sc * U, h / 100 * sc * U, 0, rgb(wcol('sliceNormalColor')), 'bg' + i)).join('');
    const glyphs = [['wheel_num_1', 0.152, -0.207, -7.5, 1], ['wheel_num_2', -0.19, -0.19, 0, 2], ['wheel_num_3', 0, 0.23, 0, 3]]
      .map(([f, x, y, r, i]) => spr(f, x * U, -y * U, 191.5, 191.5, r, rgb(wcol('volumeDimmedColor')), 'gl' + i)).join('')
      + spr(W.bonus ? 'wheel_bonus_plus1' : 'wheel_bomb_x', 0.288 * U, 0.075 * U, 86.8, 86.8, 105, rgb(wcol('volumeDimmedColor')), 'gl0');
    const glow = `<div class="s m glow" style="left:-378.4px;top:-378.4px;width:756.8px;height:756.8px;transform:rotate(-90deg);-webkit-mask-image:url('/ui/wheel_glow_circle');mask-image:url('/ui/wheel_glow_circle')"></div>`;
    W.el.innerHTML = `${spr('wheel_slot_glow', 0, 0, 1167, 1185, 0)}<div class="echoes"></div>
      <div class="s spin" style="left:0;top:0;width:0;height:0">${glow}${slices}${spr('wheel_stroke', 0, 0, 625.5, 625.5, 0, null, 'stroke')}${glyphs}</div>
      ${spr('wheel_pointer_yellow', 0, -263.5, 196, 196, 0)}`;
    W.el.querySelector('.stroke').style.filter = 'brightness(1.65)';
    W.spin = W.el.querySelector('.spin');
    W.bg = [0, 1, 2, 3].map(i => W.el.querySelector('.bg' + i)); W.gl = [0, 1, 2, 3].map(i => W.el.querySelector('.gl' + i));
  }
  function buildCoin(W) {
    const C = 783.6, S = 97.95, half = 1024 / 85.3333 * 0.08 * C;               // 752 px sprite box
    const icon = side => `wheel_coin_icon_${TEAM_ICON[side]}`;
    W.el.innerHTML = `${spr('wheel_slot_glow', 0, 0, 1167, 1185, 0)}<div class="echoes"></div>
      <div class="s spin" style="left:0;top:0;width:0;height:0">
        <div class="s" style="left:0;top:0;width:0;height:0;transform:rotate(-90deg)">
          <div class="s m glow" style="left:-477.9px;top:-477.9px;width:955.8px;height:955.8px;-webkit-mask-image:url('/ui/wheel_glow_circle');mask-image:url('/ui/wheel_glow_circle')"></div>
          ${spr('wheel_coin_half_1', 0, 0, half, half, 0, rgb(wcol('sliceNormalColor')), 'bg0')}${spr('wheel_coin_half_2', 0, 0, half, half, 0, rgb(wcol('sliceNormalColor')), 'bg1')}
          ${spr('wheel_coin_stroke', 0, 0, half, half, 0, '#000')}</div>
        ${spr(icon('Blue'), 0, -1.62 * S, 188, 188, 0)}${spr(icon('Red'), 0, 1.62 * S, 188, 188, 180)}</div>
      ${spr('wheel_pointer_yellow', 0, -3.53 * S, 196, 196, 0)}<div class="wh-first" style="top:-${427 + 40}px;left:-400px;right:-400px">${LU('HeadToHead_FirstUp', 'STARTING:')}</div>`;
    W.spin = W.el.querySelector('.spin'); W.bg = [W.el.querySelector('.bg0'), W.el.querySelector('.bg1')];
  }
  function echo(W) {                                                               // one ring per slice change
    const big = W.coin, d = document.createElement('div'), sz = big ? 6 * 97.95 * 1.6 : 741;
    d.innerHTML = spr('wheel_echo_ring', 0, 0, sz, sz, 20, null, 'echo');
    const img = d.firstChild; W.el.querySelector('.echoes').appendChild(img);
    const t0 = performance.now(), life = big ? 1000 : 600;
    const step = now => {
      const u = (now - t0) / life; if (u >= 1) { img.remove(); return; }
      img.style.transform = `rotate(${20 + 90 * (now - t0) / 1000}deg) scale(${1.008 + 0.72 * u})`;
      img.style.opacity = u < 0.39 ? 1 : 1 - (u - 0.39) / 0.61;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function wheelFrame(now) {
    const W = WH; if (!W) return;
    let scale;
    if (W.closing) {
      scale = disappearScale((now - W.closing) / 500);
      if (now - W.closing >= 500) { W.el.remove(); W.extra?.remove(); WH = null; return; }
    } else scale = appearScale((now - W.shown) / 500);
    W.el.style.transform = `scale(${scale})`;
    if (W.coin) {
      const CC = TB.coinCurve || [], n = CC.length;                              // imported coin-flip curve
      const beats = (now - W.t0) / 1000 * W.bpm / 60, p = Math.min(1, Math.max(0, beats / 8)), f = p * n;
      const i = Math.min(n - 1, Math.floor(f)), j = Math.min(n - 1, i + 1);
      let a = n ? CC[i] : 0, b = n ? CC[j] : 0; if (b - a > 0.5) b -= 1; else if (a - b > 0.5) b += 1;   // unwrap the seams
      const pos = a + (b - a) * (f - i) + W.target;
      W.spin.style.transform = `rotate(${-(pos * 360 + 90)}deg)`;
      const cur = frac(pos) >= 0.5 ? 1 : 0;
      W.bg.forEach((e, k) => e.style.background = rgb(wcol(k === cur ? 'sliceSelectedColor' : 'sliceNormalColor')));
      if (cur !== W.last) { if (W.last != null) echo(W); W.last = cur; }
      const sc = W.extra; if (sc) sc.style.background = `rgba(0,0,0,${p < 1 ? 0.784 : Math.max(0, 0.784 * (1 - (beats - 8) * 60 / W.bpm))})`;
    } else {
      const pos = W.landed ? W.target : wheelPos(W, now), cur = sliceAt(pos);
      W.spin.style.transform = `rotate(${-(frac(pos) * 360 + 90)}deg)`;
      const pulse = (Math.cos(2 * Math.PI * ((now - W.t0) / 1000) * W.bpm / 30) + 1) / 2;    // half-beat period
      W.bg.forEach((e, k) => e.style.background = rgb(wcol(k === cur ? (W.landed ? 'sliceSelectedColor' : 'sliceHighlightColor') : 'sliceNormalColor')));
      W.gl.forEach((e, k) => {
        const bonus = W.bonus && k === 0, tgt = k === 0 || W.targets.has(k);
        let c;
        if (k === cur && W.landed) {                                             // pulse between the normal and selected tint
          const hi = wcol(bonus ? 'bonusSelectedColor' : 'volumeSelectedColor'), lo = wcol(bonus ? 'bonusNormalColor' : 'volumeNormalColor');
          c = hi && lo ? rgb(lo.map((l, q) => l + (hi[q] - l) * pulse)) : '';
        } else if (k === cur) c = rgb(wcol(bonus ? 'bonusHighlightColor' : 'volumeHighlightColor'));
        else c = rgb(wcol(bonus ? 'bonusNormalColor' : tgt ? 'volumeNormalColor' : 'volumeDimmedColor'));
        e.style.background = c;
      });
      if (cur !== W.last) { if (W.last != null) echo(W); W.last = cur; }
    }
    requestAnimationFrame(wheelFrame);
  }
  function showWheel(w, cx, state, cur) {
    const host = layer('c-wheel');
    const live = w.state === 'spinning' || w.state === 'landed';
    if (!live) { if (WH && !WH.coin && !WH.closing) WH.closing = performance.now(); return; }
    if (WH && WH.coin) { WH.el.remove(); WH.extra?.remove(); WH = null; }
    if (!WH || WH.id !== w.spin) {
      if (WH) { WH.el.remove(); WH.extra?.remove(); }
      const el = document.createElement('div'); el.className = 'wh'; Object.assign(el.style, { left: cx + 'px', top: '390px' });
      const target = w.side === 'Red' ? 'Blue' : 'Red';                           // the spinner's opponent is targeted
      const targets = new Set(state.pads.filter(p => p.top && !p.silenced && p.owner === target).map(p => Math.max(0, Math.min(3, p.top.power || 0))));
      const si = Math.max(0, (TB.wheel || []).findIndex(s => s.value === (w.resultValue ?? 0)));
      const lo = SLICE_EDGES[si] ?? 0, hi = SLICE_EDGES[si + 1] ?? 1;
      WH = { id: w.spin, el, coin: false, bonus: !!w.bonus, targets, bpm: w.bpm || TB.startTempo || 0,
             up: Math.max(0, ((w.ms || 4000) - (w.downMs || 4000)) / 1000), down: (w.downMs || 4000) / 1000,
             target: lo + (hi - lo) * (0.15 + 0.7 * hashRand(w.spin)), t0: performance.now() - (w.elapsedMs || 0), shown: performance.now(), last: null };
      buildWheel(WH); host.appendChild(el);
      // clashFade: black over the wheel's half of the screen; non-vulnerable slots dimmed
      const ex = document.createElement('div'); ex.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:7';
      const left = cx < 960;
      ex.innerHTML = `<div class="wh-scrim" style="background:linear-gradient(${left ? '90deg' : '270deg'}, rgba(0,0,0,.961) 0, rgba(0,0,0,.961) ${left ? 3720 : 3720}px, transparent ${3720 + 300}px)"></div>`
        + state.pads.map((p, k) => (p.top && !p.silenced && p.owner === target) ? '' : `<div class="wh-dim" style="left:873px;top:${45 + k * 202.5}px"></div>`).join('')
        + `<div class="wh-cancel" style="left:${cx}px;top:${390 + 558 - 32}px;display:none"><img src="/ui/wheel_cancel_dm_button" alt="">${OMLoc.rich(LT('Spinner_Cancel', 'Stop').replace(/<sprite[^>]*>\s*/, ''), { upper: true })}</div>`;
      host.insertBefore(ex, el); WH.extra = ex;
      requestAnimationFrame(wheelFrame);
    }
    WH.landed = w.state === 'landed';
    const cancel = WH.extra.querySelector('.wh-cancel');
    if (cancel) cancel.style.display = w.state === 'spinning' && w.canCancel !== false && (performance.now() - WH.t0) / 1000 < WH.up + 2 * 60 / WH.bpm ? 'flex' : 'none';
  }
  function showCoin(flip, bpm) {
    const host = layer('c-coin');
    if (!flip) return;
    const dur = 8 * 60 / bpm * 1000;
    if (performance.now() - flip.t > dur + 1500) { if (WH && WH.coin && !WH.closing) WH.closing = performance.now(); return; }
    if (WH && WH.coin && WH.id === flip.id) return;
    if (WH) { WH.el.remove(); WH.extra?.remove(); }
    const el = document.createElement('div'); el.className = 'wh'; Object.assign(el.style, { left: '960px', top: '540px' });
    const sideOne = flip.side === 'Blue';                                           // side 1 = Blue, 2 = Red
    const r = hashRand(flip.id);
    WH = { id: flip.id, el, coin: true, bpm, t0: flip.t, shown: flip.t, last: null,
           target: sideOne ? 0.55 + 0.4 * r : 0.05 + 0.4 * r };
    buildCoin(WH);
    const ex = document.createElement('div'); ex.className = 'wh-scrim'; ex.style.zIndex = 7; WH.extra = ex;
    host.appendChild(ex); host.appendChild(el);
    requestAnimationFrame(wheelFrame);
  }

  // {beat}/{guitar}/... in FX rule texts → the colour card or instrument icon, as on the original's FX screen
  const fxTags = t => esc(t || '').replace(/\{(\w+)\}/g, (m, k) => CARD_SPR[{ beat: 'Beat', bass: 'Bass', loop: 'Loop', lead: 'Lead', fx: 'Fx', wild: 'Wild' }[k]]
    ? `<img src="/ui/${CARD_SPR[{ beat: 'Beat', bass: 'Bass', loop: 'Loop', lead: 'Lead', fx: 'Fx', wild: 'Wild' }[k]]}" style="height:1.3em;vertical-align:-.3em" alt="">`
    : `<i style="display:inline-block;width:1.2em;height:1.2em;vertical-align:-.2em;background:#fff;-webkit-mask:url('/ui/instrument_${k === 'drum' ? 'drums' : k}') center/contain no-repeat;mask:url('/ui/instrument_${k === 'drum' ? 'drums' : k}') center/contain no-repeat"></i>`);
  let cPrev = null, cTops = null, cOwners = null, cPlays = [], cPopSeen = null, cFlip = null, cFx = null, cFxSeen = null, cHandShow = 0, cFinShown = false;
  function clashLobby(state, m) {
    const red = m.red?.players || [], blue = m.blue?.players || [];
    const named = (side, list) => `<div><div class="c-team" data-a="c-reroll" data-side="${side}" title="Tap for another icon" style="cursor:pointer;position:relative;margin:0 auto;width:150px;height:150px;-webkit-mask-image:url('/ui/${TEAM_ICON[side]}');mask-image:url('/ui/${TEAM_ICON[side]}')"></div><small>${(list.length ? list.map(esc).join(' & ') : side + ' (LOCAL)').toUpperCase()}</small></div>`;
    const label = k => k === 0 ? named('Red', red) : k === 4 ? named('Blue', blue) : null;
    const join = k => (k === 1 && !red.length) || (k === 3 && !blue.length);
    const ready = red.length && blue.length;
    setHtml(layer('c-base'), `<div class="o-dots"></div>
      <div class="o-topbar"><div class="l"><img data-a="mn-go" data-to="modes" src="/ui/sys_back" alt="back"></div>${LU('Menu_IconSelect', 'CLASH')}<div class="r"><span data-a="connect" class="cn-ic" title="Connect a phone" aria-label="Connect a phone">${WIFI_SVG}</span></div></div>
      <div class="o-center" style="justify-content:flex-start;top:195px"><div class="o-heavy o-click" data-a="start" style="font-size:82px;letter-spacing:.09em;pointer-events:auto">${ready ? LU('IconSelect_HitButton', 'BEGIN: <sprite name="dropmix">') : 'VERSUS · TAP TO PLAY LOCAL'}</div></div>
      <div class="o-slots" style="top:375px">${slotsHtml(state, { label, join })}</div>
      <img src="/ui/shadow_clash_color" alt="" style="position:absolute;left:810px;top:350px;width:300px;pointer-events:none" onerror="this.remove()">
      <div class="o-center" style="justify-content:flex-start;top:755px">
        <div class="o-heavy o-click" data-a="start" style="font-size:44px;letter-spacing:.14em;pointer-events:auto;padding:10px 36px;border-radius:999px;background:#fff;color:#08080c">${ready ? 'TAP TO START' : '▶ PLAY LOCAL 1v1'}</div>
        <div class="o-heavy" style="font-size:30px;letter-spacing:.14em;margin-top:14px;line-height:1.45">${LU('IconSelect_CardsClash', 'Solo team: 30\nTeam of two: 15 each')}</div></div>
      ${drawer('clash', `${m.target || 21} POINTS`, m.timerLimit ? `${`0:${String(m.timerLimit).padStart(2, '0')}`.replace('0:60', '1:00')} TIMER` : LU('ClashSettings_NoTimerTitle', 'UNTIMED'), true,
        [{ a: 'c-score', stops: ['15', '21'], i: (m.target || 21) === 15 ? 0 : 1 }, { a: 'c-timer', stops: ['OFF', '0:15', '0:30', '1:00'], i: [0, 15, 30, 60].indexOf(m.timerLimit || 0) }])}`);
  }

  function clashGame(state, m) {
    const cur = m.current, phase = m.phase;
    // track the colours played this turn (action pips) and turn changes (hand-count badges)
    if (!cPrev || cPrev.current !== cur) { cPlays = []; cHandShow = Date.now(); }
    if (cPrev) state.pads.forEach((p, i) => { const was = cPrev.tops[i]; if (p.top && p.valid !== false && p.top.cid !== was && (p.owner || '') === cur) cPlays.push(p.top.type); });
    if (cPrev && cPrev.phase === 'lobby' && phase === 'play') cFlip = { at: Date.now(), side: cur };
    // a newly played FX card shows its rule full-screen for a few seconds
    state.pads.forEach((p, i) => { if (p.top && p.valid !== false && p.top.type === 'Fx' && cPrev && p.top.cid !== cPrev.tops[i]) cFx = { card: p.top, at: Date.now() }; });
    cPrev = { current: cur, phase, tops: state.pads.map(p => p.top?.cid) };

    const base = layer('c-base');
    if (!base.querySelector('.o-crowd')) setHtml(base, `<div class="o-crowd"><div class="ph"></div><div class="tint"></div><div class="lights"></div><div class="shade" style="background:linear-gradient(#000c,#0006 40%,#000a)"></div></div>`);
    setHtml(layer('c-top'), `<div class="o-icon" data-a="pause" style="left:60px;top:45px"><img src="/ui/sys_pause" alt=""></div><div class="o-icon mx-save" data-a="mix-save" style="left:1788px;top:45px"><img src="/ui/sys_mixes_add" alt=""></div>`);

    const target = m.target || 21;
    const circle = (side, cx) => {
      const sc = m[side.toLowerCase()]?.score ?? 0, on = phase === 'play' && cur === side;
      const f = Math.max(0, Math.min(1, sc / target)), C = 2 * Math.PI * 266;
      return `${on ? `<div class="c-glow" style="left:${cx}px;top:387px"></div>` : ''}<div class="c-circle ${on ? 'on' : 'off'}" style="left:${cx}px;top:387px">
        <svg viewBox="0 0 552 552"><circle cx="276" cy="276" r="266" fill="none" stroke="${on ? '#0004' : '#ffffff26'}" stroke-width="10"/>
          <circle cx="276" cy="276" r="266" fill="none" stroke="${on ? '#222' : '#fff'}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${(f * C).toFixed(1)} ${C.toFixed(1)}"/></svg>
        <div class="n">${sc}</div></div>`;
    };
    const handCount = side => (state.players || []).filter(p => p.team === side).reduce((a, p) => a + p.handCount, 0);
    const showHands = Date.now() - cHandShow < 3500;
    const pips = side => {
      if (phase !== 'play') return '';
      const cx = side === 'Red' ? 393 : 1530;
      if (showHands) return `<div class="c-hand" style="left:${cx}px">${handCount(side)}</div>`;
      if (cur !== side) return '';
      const used = cPlays.length;
      return `<div class="c-pips" style="left:${cx}px">${[0, 1].map(i => `<div><b class="${i < used ? '' : ''}${i >= (m.actionsLeft + used) ? ' used' : ''}"></b>${cPlays[i] ? `<img src="/ui/${CARD_SPR[cPlays[i]]}" alt="">` : ''}</div>`).join('')}</div>`;
    };
    const rsNow = m.red?.score ?? 0, bsNow = m.blue?.score ?? 0;
    const redPct = Math.min(100, Math.round((rsNow / target) * 100));
    const bluePct = Math.min(100, Math.round((bsNow / target) * 100));
    const redMp = phase === 'play' && rsNow >= target - 3 && rsNow < target;
    const blueMp = phase === 'play' && bsNow >= target - 3 && bsNow < target;
    setHtml(layer('c-score'), `${circle('Red', 393)}${circle('Blue', 1530)}${pips('Red')}${pips('Blue')}
      <div class="c-surge">
        <div class="bar r${redMp ? ' mp' : ''}"><div class="fill" style="width:${redPct}%"></div></div>
        <div class="vs${(redMp || blueMp) ? ' mp' : ''}">${(redMp || blueMp) ? '🔥 MATCH POINT' : `${rsNow} VS ${bsNow}`}</div>
        <div class="bar b${blueMp ? ' mp' : ''}"><div class="fill" style="width:${bluePct}%"></div></div>
      </div>
      <div class="c-team" style="left:393px;top:945px;-webkit-mask-image:url('/ui/${TEAM_ICON.Red}');mask-image:url('/ui/${TEAM_ICON.Red}')"></div>
      <div class="c-team" style="left:1530px;top:945px;-webkit-mask-image:url('/ui/${TEAM_ICON.Blue}');mask-image:url('/ui/${TEAM_ICON.Blue}')"></div>
      ${m.timerLeft != null && phase === 'play' ? `<div style="position:absolute;left:${cur === 'Red' ? 393 : 1530}px;top:690px;transform:translateX(-50%);font-family:var(--o-din);font-size:54px;font-weight:700">${Math.ceil(m.timerLeft)}</div>` : ''}`);

    // the slot column, top = slot 1; power bars point toward the owning team
    const col = state.pads.map((p, k) => {
      const c = p.top, cols = SLOT_COL[k], top = k * 202.5;
      const err = (m.errors || []).find(x => x.slot === k);
      if (c && err) return `<div class="c-slot c-foul" style="top:${top}px"><div class="art">${c.image ? `<img src="/art/${encodeURIComponent(c.image)}" alt="">` : ''}</div><div class="bad"></div></div>`;
      if (!c) return `<div class="c-slot" style="top:${top}px;--g1:${cols[0]};--g2:${cols[cols.length - 1]}"><img class="frame" src="/ui/shell_slot_0${4 - k}" alt=""></div>`;
      const n = Math.max(0, Math.min(3, c.power || 0)), side = p.owner === 'Red' ? 'l' : 'r';
      const colours = c.type === 'Wild' ? cols : [COL[c.type] || '#fff'];
      const bars = [0, 1, 2].map(i => { const lit = (2 - i) < n; return `<i style="${lit ? `background:${colours[Math.min(colours.length - 1, 2 - i)] || colours[0]}` : ''}"></i>`; }).join('');
      return `<div class="c-slot" style="top:${top}px"><div class="c-bars ${side}">${bars}</div><div class="art"><img src="/art/${encodeURIComponent(c.image)}" alt=""></div>${p.silenced ? '<div class="x"></div>' : ''}</div>`;
    }).join('');
    setHtml(layer('c-col', 'c-col'), col);
    const errs = m.errors || [];
    setHtml(layer('c-err'), ['Red', 'Blue'].map(side => {
      const e = errs.find(x => x.side === side) || (side === cur ? errs.find(x => x.side !== 'Red' && x.side !== 'Blue') : null);
      if (!e) return '';
      return `<div class="c-scrim" style="${side === 'Red' ? 'left:-3000px;right:1047px' : 'left:1047px;right:-3000px'}"></div>
        <div class="c-errtx" style="left:${side === 'Red' ? 393 : 1530}px"><b>${esc(e.text)}</b><span>${esc(OMLoc.text('Error_ReturnToHand', 'TAKE THE CARD BACK').toUpperCase())}</span></div>`;
    }).join(''));

    // CardEnterBurst + Card Battle Arena Slot-Shatter Explosions & Callouts!
    const fxL = layer('c-pops');
    const slotXY = k => [873 + 88.5, 45 + Math.max(0, Math.min(4, k)) * 202.5 + 88.5];
    const triggerArenaShake = () => {
      stage.classList.remove('c-arena-shake');
      void stage.offsetWidth;
      stage.classList.add('c-arena-shake');
      setTimeout(() => stage.classList.remove('c-arena-shake'), 380);
    };
    const spawnCallout = (text, col) => {
      const co = document.createElement('div');
      co.className = 'c-callout';
      co.style.setProperty('--cc', col || '#FFD600');
      co.textContent = text;
      fxL.appendChild(co);
      setTimeout(() => co.remove(), 1500);
    };
    const spawnShatter = (x, y, col) => {
      const sh = document.createElement('div');
      sh.className = 'c-shatter';
      Object.assign(sh.style, { left: x + 'px', top: y + 'px' });
      sh.style.setProperty('--sc', col);
      let shards = '<div class="ring"></div>';
      for (let s = 0; s < 14; s++) {
        const ang = (s / 14) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
        const dist = 120 + Math.random() * 210;
        const dx = Math.round(Math.cos(ang) * dist) + 'px';
        const dy = Math.round(Math.sin(ang) * dist) + 'px';
        const rot = Math.round((Math.random() - 0.5) * 720) + 'deg';
        shards += `<i style="--dx:${dx};--dy:${dy};--rot:${rot}"></i>`;
      }
      sh.innerHTML = shards;
      fxL.appendChild(sh);
      setTimeout(() => sh.remove(), 800);
    };
    const tops = state.pads.map(p => p.top && p.valid !== false ? p.top.cid + ':' + p.stack : null);
    const owners = state.pads.map(p => p.top && p.valid !== false ? (p.owner || '') : '');
    if (cTops) tops.forEach((t, k) => {
      if (!t || t === cTops[k]) return;
      const c = state.pads[k].top, cols = c.type === 'Wild' ? SLOT_COL[k] : [COL[c.type] || '#fff'];
      const [x, y] = slotXY(k), d = document.createElement('div');
      d.className = 'c-enter'; Object.assign(d.style, { left: x + 'px', top: y + 'px' });
      d.style.setProperty('--c1', cols[0]); d.style.setProperty('--c2', cols[cols.length - 1]);
      d.innerHTML = '<div class="band"></div><div class="col"></div><div class="core"></div>';
      fxL.appendChild(d); setTimeout(() => d.remove(), 1200);
      // Opponent card knocked out / overwritten -> Slot Shatter Explosion + Screen Shake + Controller KO Impact!
      const prevOwn = cOwners && cOwners[k];
      const newOwn = owners[k];
      if (prevOwn && newOwn && prevOwn !== newOwn) {
        const teamCol = newOwn === 'Red' ? '#FF2A5F' : '#00D4FF';
        spawnShatter(x, y, teamCol);
        triggerArenaShake();
        spawnCallout(`💥 ${newOwn.toUpperCase()} OVERRIDE!`, teamCol);
        window.OMGamepad?.pulse?.(0.9, 130, 0.8);
        post('/api/gamepad/sfx', { kind: 'ko' }).catch(() => {});
      }
    });
    cTops = tops;
    cOwners = owners;

    // SlotScoreIndicator: "+N" over the slot; several events from one play follow each other (BumpSecondary)
    const evs = m.events || [];
    if (cPopSeen === null) cPopSeen = evs.length ? evs[evs.length - 1].id : 0;
    let stagger = 0;
    for (const e of evs) {
      if (e.id <= cPopSeen) continue; cPopSeen = e.id;
      if (!e.points) continue;
      const kind = e.points < 0 ? ' neg' : e.kind === 'FX' ? ' fx' : e.kind === 'MixFill' ? ' mix' : '';
      const d = document.createElement('div'); d.className = 'c-pop' + kind;
      d.innerHTML = `<div class="burst"></div><div class="ring"></div><b>${e.points > 0 ? '+' : ''}${e.points}</b>`;
      const [x, y] = slotXY(e.slot);
      Object.assign(d.style, { left: x + 'px', top: y + 'px', animationDelay: stagger + 's' });
      d.querySelector('.burst').style.animationDelay = stagger + 's';
      const delay = stagger; stagger += 0.45;
      fxL.appendChild(d); setTimeout(() => d.remove(), (1.6 + delay) * 1000);
      if (e.points >= 3 || e.kind === 'MixFill') {
        triggerArenaShake();
        const label = e.kind === 'MixFill' ? `⚡ MIX FILL BONUS +${e.points}!` : e.kind === 'FX' ? `🔥 FX COUNTER +${e.points}!` : `⚡ SUPER PLAY +${e.points}!`;
        spawnCallout(label, e.kind === 'FX' ? '#C64BFF' : '#FFD600');
        window.OMGamepad?.pulse?.(0.75, 110, 0.65);
      }
    }

    // the EQ wheel (WheelOfMisfortune, original sprites) over the spinning team's score circle, Spinner_Cancel
    const w = m.wheel || {};
    showWheel(w, w.side === 'Red' || (w.side !== 'Blue' && cur === 'Red') ? 393 : 1530, state, cur);

    // HeadToHead_FirstUp: the coin flip when the game starts (original coin, 8 beats on the landing curve)
    if (cFlip && !cFlip.id) { cFlip.id = Date.now(); cFlip.t = performance.now(); }
    showCoin(cFlip, (state.mix && state.mix.tempo) || TB.startTempo || 0);

    // FX card info panel
    const fx = layer('c-fx');
    if (cFx && Date.now() - cFx.at < 4000 && cFx.card.fx) {
      const c = cFx.card;
      setHtml(fx, `<div class="c-fx o-fade"><h2>${esc(c.name)}</h2><div class="pics">${c.picto ? `<img src="/ui/${encodeURIComponent(c.picto)}" style="height:120px" alt="">` : window.abilityPics ? window.abilityPics(c.ability) : ''}</div><p>${fxTags(c.fx)}</p></div>`);
    } else setHtml(fx, '');

    // the winner (Dramatic Card Battle Arena K.O. Finisher!)
    const win = layer('c-win');
    if (phase === 'over' && m.winner) {
      if (!cFinShown) {
        cFinShown = true;
        triggerArenaShake();
        const fl = document.createElement('div');
        fl.className = 'c-fin-flash';
        fxL.appendChild(fl);
        setTimeout(() => fl.remove(), 1000);
        window.OMGamepad?.pulse?.(1.0, 260, 0.95);
        post('/api/gamepad/sfx', { kind: 'riser' }).catch(() => {});
      }
      const ws = m.winner, rs = m.red?.score ?? 0, bs = m.blue?.score ?? 0;
      const winCol = ws === 'Red' ? '#FF2A5F' : '#00D4FF';
      const ic = side => `<span class="c-team" style="position:relative;display:inline-block;margin:0;width:110px;height:110px;-webkit-mask-image:url('/ui/${TEAM_ICON[side]}');mask-image:url('/ui/${TEAM_ICON[side]}')"></span>`;
      setHtml(win, `<div class="c-win o-fade"><div style="position:absolute;inset:0;background:radial-gradient(circle at 50% 42%, ${winCol}44 0%, #000d 72%)"></div><div class="sparks"></div>
        <div style="position:absolute;left:0;right:0;top:150px;display:flex;flex-direction:column;align-items:center;gap:22px">
          <div class="ko-tag">⚡ K.O. FINISHER ⚡</div>
          <span class="c-team" style="position:relative;margin:0;width:300px;height:300px;background:${winCol};filter:drop-shadow(0 0 38px ${winCol});-webkit-mask-image:url('/ui/${TEAM_ICON[ws]}');mask-image:url('/ui/${TEAM_ICON[ws]}')"></span>
          <div style="font-size:138px;font-weight:700;letter-spacing:.1em;text-shadow:0 0 40px ${winCol}">${ws.toUpperCase()} WINS</div></div>
        <div style="position:absolute;right:80px;top:60px;display:flex;gap:120px;font-size:30px;font-weight:600;letter-spacing:.12em;text-align:center">
          <div class="o-click" data-a="to-main"><img src="/ui/sys_home" style="height:120px;filter:invert(1);display:block;margin:0 auto 10px">${LU('Menu_MainMenu', 'MENU')}</div>
          <div class="o-click" data-a="start"><img src="/ui/sys_restart_game" style="height:120px;filter:invert(1);display:block;margin:0 auto 10px">REMATCH</div></div>
        <div class="row"><div class="side">${rs}${ic('Red')}</div><div class="mid"><i></i><img src="/ui/shadow_clash_color" style="height:90px" onerror="this.outerHTML='<b>VS</b>'"><i></i></div><div class="side">${ic('Blue')}${bs}</div></div></div>`);
    } else { cFinShown = false; setHtml(win, ''); }
  }

  // ======================================================================================
  // Puzzle / Lanes (recorded on the device: docs/ORIGINAL_UI.md "Puzzle")
  // ======================================================================================
  const LANE_COL = ['#FFF100', '#EB0C6D', '#EB0C6D', '#00BFF3', '#50B048'];
  const REQ_SPR = { Lead: 'shadow_yellow_card', Loop: 'shadow_red_card', Beat: 'shadow_blue_card', Bass: 'shadow_green_card' };
  document.head.insertAdjacentHTML('beforeend', `<style>
    .l-head { position: absolute; left: 63px; top: 30px; display: flex; align-items: center; gap: 26px; }
    .l-head b { font-family: var(--o-din); font-weight: 700; font-size: 110px; line-height: 1; text-shadow: 0 0 20px #fff8; }
    .l-head span { font-size: 40px; font-weight: 700; letter-spacing: .1em; line-height: 1.05; }
    .l-score { position: absolute; left: 0; right: 0; top: 28px; text-align: center; font-family: var(--o-din); font-weight: 700; font-size: 96px; line-height: 1; }
    .l-score em { font-style: normal; position: absolute; margin-left: 40px; font-size: 64px; top: 8px; animation: l-up 1.6s ease-out forwards; }
    @keyframes l-up { 0% { opacity: 0; } 15% { opacity: 1; } 75% { opacity: 1; } 100% { opacity: 0; } }
    .l-slot { position: absolute; left: 288px; width: 170px; height: 170px; }
    .l-slot .frame { position: absolute; inset: 0; width: 100%; height: 100%; transform: scaleX(-1); filter: drop-shadow(0 0 8px var(--g1)) drop-shadow(0 0 8px var(--g2)); }
    .l-slot .art { position: absolute; inset: 0; border-radius: 4px; overflow: hidden; } .l-slot .art img { width: 100%; height: 100%; object-fit: cover; }
    .l-slot .x { position: absolute; inset: 0; background: url('/ui/sys_blocked_icon') center / 70% no-repeat; }
    .l-slot .bad { position: absolute; inset: 0; background: #000a url('/ui/sys_blocked_icon') center / 60% no-repeat; }
    .l-bars { position: absolute; right: calc(100% + 4px); top: 12px; width: 145px; height: 146px; display: flex; flex-direction: column; gap: 8px; align-items: flex-end; }
    .l-bars i { height: 43px; background: #ffffff1a; clip-path: polygon(0 0, 100% 0, 100% 100%, 43px 100%); }
    .l-bars i:nth-child(1) { width: 100%; } .l-bars i:nth-child(2) { width: 82%; } .l-bars i:nth-child(3) { width: 64%; }
    .l-lane { position: absolute; left: 465px; width: 1215px; height: 170px; }
    .l-err { position: absolute; left: 465px; width: 1215px; height: 170px; z-index: 5; background: #000d; border: 4px solid #ff2a2a; border-radius: 12px; box-sizing: border-box;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; animation: c-foul .5s steps(2) infinite; }
    .l-err b { font-size: 54px; font-weight: 800; letter-spacing: .1em; color: #ff3b3b; } .l-err span { font-size: 34px; letter-spacing: .16em; }
    .l-lane .stripes { position: absolute; inset: 0; background: repeating-linear-gradient(180deg, var(--lc) 0 46px, #0000 46px 62px); opacity: .32; }
    .l-lane.danger .stripes { animation: l-danger .6s steps(2) infinite; } @keyframes l-danger { 50% { opacity: .65; } }
    .l-q { position: absolute; -webkit-mask: 0 0 / 100% 100% no-repeat; mask: 0 0 / 100% 100% no-repeat; }
    .l-icon { position: absolute; width: 128px; height: 154px; display: grid; place-items: center; pointer-events: none; }
    .l-icon img { height: 140px; }
    .l-timer { position: absolute; left: 1700px; top: 120px; width: 142px; height: 910px; background: center / 100% 100% no-repeat; }
    .l-timer .base { position: absolute; inset: 0; background: #262626; -webkit-mask: url('/ui/lanes_turn_timer') center / 100% 100% no-repeat; mask: url('/ui/lanes_turn_timer') center / 100% 100% no-repeat; }
    .l-timer .fill { position: absolute; left: 50%; width: 24px; margin-left: -12px; background: #f5f5f5; box-shadow: 0 0 22px 4px #fff8;
      -webkit-mask: url('/ui/lanes_turn_timer_fill') center / 100% 100% no-repeat; mask: url('/ui/lanes_turn_timer_fill') center / 100% 100% no-repeat; }
    .l-timer .ring { position: absolute; left: 50%; top: 50%; width: 142px; height: 142px; margin: -71px 0 0 -71px; background: url('/ui/icon_empty') center / contain no-repeat; }
    .l-msg { position: absolute; left: 465px; width: 1215px; top: 138px; height: 890px; background: #000e; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 40px; }
    .l-msg h1 { margin: 0; font-size: 110px; font-weight: 700; letter-spacing: .08em; line-height: 1.1; }
    .l-msg p { margin: 0; font-size: 44px; font-weight: 700; letter-spacing: .14em; }
    .l-msg p img { height: 44px; vertical-align: -6px; }
    .l-recap { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 30px; text-align: center; }
    .l-recap .boxes { display: flex; gap: 120px; }
    .l-recap .box small { display: block; font-size: 36px; font-weight: 700; letter-spacing: .12em; margin-bottom: 14px; }
    .l-recap .box b { display: grid; place-items: center; width: 260px; height: 260px; border-radius: 22px; font-family: var(--o-din); font-weight: 700; font-size: 150px; }
    .l-recap .w b { background: #222; border: 8px solid #888; } .l-recap .g b { background: #3a3530; border: 8px solid #b88a2a; color: #f5c542; }
    .l-recap .r b { background: #ddd; border: 8px solid transparent; background-clip: padding-box; box-shadow: 0 0 0 8px #EB0C6D, 0 0 40px #fff8;
      color: transparent; -webkit-text-stroke: 0; background-image: linear-gradient(#ddd, #ddd); }
    .l-recap .r b span { background: linear-gradient(90deg, #50B048, #00BFF3, #EB0C6D, #FFF100); -webkit-background-clip: text; background-clip: text; color: transparent; }
    .l-recap .line { font-size: 40px; font-weight: 700; letter-spacing: .12em; }
    .l-recap .big { font-family: var(--o-din); font-weight: 700; font-size: 110px; line-height: 1; }
    .l-pl { position: absolute; left: 0; right: 0; top: 790px; display: flex; justify-content: center; gap: 22px; flex-wrap: wrap; padding: 0 200px; }
    .l-pl button { width: 92px; height: 92px; border-radius: 14px; border: 3px solid #333; background: #000 center / 70% no-repeat; cursor: pointer; opacity: .55; }
    .l-pl button.on { border-color: #fff; opacity: 1; box-shadow: 0 0 22px #fff8; }
    .l-ticker { position: absolute; left: 0; right: 0; bottom: 30px; text-align: center; font-size: 44px; letter-spacing: .14em; font-weight: 600; }
    .l-art { position: absolute; left: 470px; width: 330px; height: 330px; border-radius: 10px; overflow: hidden; box-shadow: 0 0 40px #000; animation: o-fadein .25s ease-out; }
    .l-art img { width: 100%; height: 100%; object-fit: cover; }
  </style>`);

  let lPrev = null, lScore = 0, lDelta = null, lMsg = null, lCard = null, lNotice = null, lFinale = null;
  const pretty = x => x ? x[0].toUpperCase() + x.slice(1) : x;
  function lanesLobby(state, m) {
    const pls = (m.allPlaylists || []).map(pl => `<button class="${(m.playlists || []).includes(pl) ? 'on' : ''}" data-a="l-pl" data-pl="${pl}" title="${pretty(pl)}" style="background-image:url('/ui/i_${pl}')"></button>`).join('');
    const chosen = (m.playlists || []);
    const label = k => k === 2 && chosen.length ? `<div style="display:flex;gap:10px;justify-content:center">${chosen.map(pl => `<img src="/ui/i_${pl}" style="width:70px;height:70px;border-radius:10px">`).join('')}</div>` : null;
    const best = (m.leaderboard || [])[0]?.score || 0;
    setHtml(layer('l-base'), `<div class="o-dots"></div>
      <div class="o-topbar"><div class="l"><img data-a="mn-go" data-to="modes" src="/ui/sys_back" alt="back"></div>${LU('Menu_PuzzleSetup', 'PUZZLE')}<div class="r"><img data-a="scores" src="/ui/sys_leaderboard_icon" alt=""><span data-a="connect" class="cn-ic" title="Connect a phone" aria-label="Connect a phone">${WIFI_SVG}</span></div></div>
      <div class="o-center" style="justify-content:flex-start;top:195px"><div class="o-heavy o-click" data-a="start" style="font-size:84px;letter-spacing:.09em;pointer-events:auto">${LU('IconSelect_HitButton', 'BEGIN: <sprite name="dropmix">')}</div></div>
      <div class="o-slots" style="top:375px">${slotsHtml(state, { label: k => label(k) })}</div>
      <style>#l-base .o-slot .frame { filter: none; opacity: .35; } #l-base .o-slot:nth-child(3) .frame { opacity: 1; filter: drop-shadow(0 0 10px #EB0C6D) drop-shadow(0 0 10px #00BFF3); }</style>
      <div class="o-heavy" style="position:absolute;left:0;right:0;top:735px;text-align:center;font-size:32px;letter-spacing:.14em">PICK ${chosen.length >= 2 ? '' : 'TWO '}PLAYLISTS · ${esc(OMLoc.text('Lanes_SetupCards', '30 CARDS').toUpperCase())}</div>
      <div class="l-pl">${pls}</div>
      ${drawer('lanes', m.hard ? 'FEVER' : 'NORMAL', LU('PartySettings_HighScore', 'BEST: {0}', best.toLocaleString()), !!m.hardUnlocked,
        [{ a: 'l-diff', stops: ['NORMAL', 'FEVER'], i: m.hard ? 1 : 0 }])}`);
  }

  function lanesGame(state, m) {
    const ph = m.phase;
    // score delta, newly played card (art + ticker), notices, finale banner
    if (lPrev && m.score > lScore) lDelta = { n: m.score - lScore, at: Date.now() };
    lScore = m.score;
    const tops = state.pads.map(p => p.top?.cid);
    if (lPrev) state.pads.forEach((p, i) => { if (p.top && p.top.cid !== lPrev.tops[i] && p.valid !== false) lCard = { card: p.top, slot: i, at: Date.now() }; });
    if (m.notice && (!lNotice || m.notice.id !== lNotice.id)) { if (lNotice) lMsg = { text: m.notice.text, at: Date.now() }; lNotice = { id: m.notice.id }; }
    if (lPrev && lPrev.phase !== 'finale' && ph === 'finale') lFinale = Date.now();
    lPrev = { phase: ph, tops };

    const base = layer('l-base');
    if (!base.querySelector('.o-crowd')) setHtml(base, `<div class="o-crowd"><div class="ph"></div><div class="tint"></div><div class="lights"></div><div class="shade" style="background:#0007"></div></div>`);
    const finale = ph === 'finale';
    setHtml(layer('l-top'), `<div class="l-head">${finale ? `<span style="font-size:52px">★ ${LU('Lanes_FinaleTitle', 'FINALE')}</span>` : `<b>${m.actionsLeft}</b><span>${LU(m.actionsLeft === 1 ? 'Lanes_ActionsRemainingSingle' : 'Lanes_ActionsRemaining', 'Plays\nleft')}</span>`}</div>
      <div class="l-score">${m.score.toLocaleString()}${lDelta && Date.now() - lDelta.at < 1600 ? `<em>+${lDelta.n}</em>` : ''}</div>
      <div class="o-icon" data-a="pause" style="left:1617px;top:45px"><img src="/ui/sys_pause" alt=""></div>
      <div class="o-icon mx-save" data-a="mix-save" style="left:1788px;top:45px"><img src="/ui/sys_mixes_add" alt=""></div>`);

    // the slot column with its lane to the right; cells: index 0 is next to the slot
    const lanes = m.lanes || [];
    let html = '';
    for (let k = 0; k < 5; k++) {
      const top = 138 + k * 180, p = state.pads[k], c = p.top, lane = lanes[k] || { cells: [] };
      const g = SLOT_COL[k];
      if (c) {
        const n = Math.max(0, Math.min(3, c.power || 0)), col = c.type === 'Wild' ? g[0] : (COL[c.type] || '#fff');
        html += `<div class="l-slot" style="top:${top}px"><div class="l-bars">${[0, 1, 2].map(i => `<i style="${(2 - i) < n ? `background:${col}` : ''}"></i>`).join('')}</div>
          <div class="art"><img src="/art/${encodeURIComponent(c.image)}" alt=""></div>${p.valid === false ? '<div class="bad"></div>' : p.silenced ? '<div class="x" style="background-image:url(/ui/remove)"></div>' : ''}</div>`;
      } else html += `<div class="l-slot" style="top:${top}px;--g1:${g[0]};--g2:${g[g.length - 1]}"><img class="frame" src="/ui/shell_slot_0${4 - k}" alt=""></div>`;
      // lane cells: each request tile is 4 quarter pieces (block_corner_convex / block_edge / block_edge_top /
      // block_corner_concave / block_fill, drawn as the top-right quarter and mirrored), a white *_border layer
      // under a tinted fill layer; quarters bridge the gap to same-block neighbours (the prefab's "fusers").
      let cells = '';
      const TW = 128, TH = 154, GX = 22, GY = 26, cx = idx => 40 + idx * 150;
      const same = (lk, idx, b) => { const L = lanes[lk]; const r = L && L.cells[idx]; return !!(r && b != null && r.b === b); };
      lane.cells.forEach((r, idx) => {
        if (!r) return;
        const b = r.n > 1 ? r.b : null, merged = b != null;
        const fillCol = merged ? '#a8a5a0' : '#1f1f1f', bordCol = merged ? '#d9d6d0' : '#f2f2f2';
        // quarters: [dx, dy] = horizontal side (+1 right) and vertical side (-1 up = previous lane)
        for (const [dx, dy] of [[1, -1], [-1, -1], [1, 1], [-1, 1]]) {
          const h = same(k, idx + dx, b), v = same(k + dy, idx, b), d = same(k + dy, idx + dx, b);
          const piece = !h && !v ? 'block_corner_convex' : h && !v ? 'block_edge_top' : !h && v ? 'block_edge' : !d ? 'block_corner_concave' : 'block_fill';
          const w = TW / 2 + 1 + (h ? GX / 2 + 1 : 0), hh = TH / 2 + 1 + (v ? GY / 2 + 1 : 0);   // +1: overlap at the tile centre (no seams)
          const x = cx(idx) + (dx > 0 ? TW / 2 - 1 : TW / 2 + 1 - w), y = 8 + (dy > 0 ? TH / 2 - 1 : TH / 2 + 1 - hh);
          const flip = `scale(${dx > 0 ? 1 : -1},${dy < 0 ? 1 : -1})`;
          const box = `left:${x}px;top:${y}px;width:${w}px;height:${hh}px;transform:${flip}`;
          cells += `<i class="l-q" style="${box};background:${bordCol};-webkit-mask-image:url('/ui/${piece}${piece === 'block_fill' ? '' : '_border'}');mask-image:url('/ui/${piece}${piece === 'block_fill' ? '' : '_border'}')"></i>`;
          const iw = w - (h ? 0 : 5), ih = hh - (v ? 0 : 5), ix = dx > 0 ? x : x + (h ? 0 : 5), iy = dy < 0 ? y + (v ? 0 : 5) : y;
          const inner = `left:${ix}px;top:${iy}px;width:${iw}px;height:${ih}px;transform:${flip}`;
          cells += `<i class="l-q" style="${inner};background:${fillCol};-webkit-mask-image:url('/ui/${piece}');mask-image:url('/ui/${piece}')"></i>`;
        }
        const lvl = r.t.startsWith('Level') ? +r.t.slice(5) : 0;
        cells += `<div class="l-icon" style="left:${cx(idx)}px;top:8px">${lvl ? `<img src="/ui/shadow_power_${lvl}" alt="">` : `<img src="/ui/${REQ_SPR[r.t] || 'sys_wild_card'}" alt="">`}</div>`;
      });
      html += `<div class="l-lane${lane.danger ? ' danger' : ''}" style="top:${top}px;--lc:${LANE_COL[k]}"><div class="stripes"></div>${cells}</div>`;
      const lerr = (m.errors || []).find(x => x.slot === k);
      if (lerr) html += `<div class="l-err" style="top:${top}px"><b>${esc(lerr.text)}</b><span>${esc(OMLoc.text('Error_ReturnToHand', 'TAKE THE CARD BACK').toUpperCase())}</span></div>`;
    }
    setHtml(layer('l-board'), html);

    // the turn timer (turn_timer_meter): fills grow from both ends toward the ring as time runs out
    const tl = m.timerLeft, tlen = m.timerLen || 1, used = tl == null ? 0 : Math.max(0, Math.min(1, 1 - tl / tlen)), fh = Math.round(used * 360);
    setHtml(layer('l-timer'), `<div class="l-timer" data-a="eq" style="cursor:pointer"><div class="base"></div>
        <div class="fill" style="top:20px;height:${fh}px"></div><div class="fill" style="bottom:20px;height:${fh}px"></div><div class="ring"></div></div>`);

    // played card: art beside its slot + "ARTIST — SONG" ticker
    const art = layer('l-art');
    if (lCard && Date.now() - lCard.at < 2200) {
      const c = lCard.card;
      setHtml(art, `<div class="l-art" style="top:${Math.min(700, 138 + lCard.slot * 180 - 80)}px"><img src="/art/${encodeURIComponent(c.image)}" alt=""></div><div class="l-ticker">${esc(c.artist).toUpperCase()} — ${esc(c.name).toUpperCase()}</div>`);
    } else setHtml(art, '');

    // messages: intro, finale, fouls / hints, results
    let msg = '';
    const bad = state.pads.some(p => p.top && p.valid === false);
    if (ph === 'shuffle') msg = `<div class="l-msg"><h1 style="font-size:70px">${LU('Lanes_ShuffleTop', 'Shuffle your deck')}</h1><h1 style="font-size:70px">${LU('Lanes_ShuffleMid', 'Take 6 cards')}</h1><h1 style="font-size:64px">${LU('Lanes_ShuffleBot', 'Take a new card\nafter each play')}</h1></div>`;
    else if (lFinale && Date.now() - lFinale < 2600) msg = `<div class="l-msg"><h1>★ ${LU('Lanes_FinaleTitle', 'FINALE')}</h1><p>${LU('Lanes_FinaleSubtitle', 'Final plays!')}</p></div>`;
    else if (lMsg && Date.now() - lMsg.at < 2600 || bad) {
      const t = (lMsg?.text || '').toLowerCase();
      const head = /level/.test(t) ? LU('Error_LevelTooLow', 'Level not\nhigh enough') : /already in the mix|duplicate/.test(t) ? LU('Error_DuplicateCard', 'Already in\nthe mix') : /don't go in slot/.test(t) ? 'WRONG<br>SLOT'
        : /silenced|clear/.test(t) ? OMLoc.rich(LT('Clash_GameplayReminderRemoveCards', 'Clear the\n<sprite index=34> slots'), { upper: true, img: 'height:90px' })
        : /action|wait|now/.test(t) ? LU('Lanes_ErrorCardSpawning', 'Requests\nare loading') : esc(lMsg?.text || 'RETURN CARDS').toUpperCase();
      msg = `<div class="l-msg"><h1 style="font-size:96px">${head}</h1>${bad ? `<p>${OMLoc.rich(LT('Error_ReturnToHand', 'Take back the <sprite index=41> cards'), { upper: true, img: '' })}</p>` : ''}</div>`;
    }
    if (ph === 'over') {
      const r = m.recap || {};
      msg = `<div class="l-recap o-fade" style="background:#000c">
        <div class="boxes"><div class="box w"><small>${LU('Lanes_RecapSmall', '{0} x1\nblocks', r.white || 0)}</small><b>${r.whitePts || 0}</b></div>
          <div class="box g"><small>${LU('Lanes_RecapMedium', '{0} x2\nblocks', r.gold || 0)}</small><b>${r.goldPts || 0}</b></div>
          <div class="box r"><small>${LU('Lanes_RecapLarge', '{0} big\nblocks', r.rainbow || 0)}</small><b><span>${r.rainbowPts || 0}</span></b></div></div>
        <div class="line">${LU('Lanes_RecapClearBonus', 'Rows cleared: {0}', r.fullClears || 0)}</div><div class="big">${(r.fullClearPts || 0).toLocaleString()}</div>
        <div class="line">${LU('Lanes_LargestBlock', 'Biggest block: {0}', r.biggest || 0)} · +${(r.bonus || 0).toLocaleString()}</div>
        <div class="line" style="margin-top:20px">${esc(pretty((m.playlists || [])[0] || 'Puzzle')).toUpperCase()} · ${LU('Lanes_TotalScore', 'SCORE')}</div><div class="big" style="font-size:180px">${m.score.toLocaleString()}</div>
        ${r.unlocked ? `<div class="line" style="color:#f5c542">${LU('Lanes_DifficultyUnlocked', 'Fever is now open!')}</div>` : ''}
        <div class="line o-click" data-a="lobby" style="font-size:34px">${LU('Menu_TapToContinue', 'NEXT')}</div></div>`;
    }
    setHtml(layer('l-msg'), msg);

    // EQ wheel result
    const w = m.wheel || {};
    setHtml(layer('l-wheel'), w.state && w.state !== 'idle' ? `<div class="c-wheel" style="left:1110px;top:560px"><div class="ring"></div>
        <div class="pie" style="background:conic-gradient(#d8d8d8 0 25%, #7a7a7a 25% 50%, #1a1a1a 50% 75%, #3a3a3a 75% 100%);${w.state === 'spinning' ? 'animation:c-rot .6s linear infinite reverse' : ''}"></div><div class="ptr"></div>
        ${w.result ? `<div style="position:absolute;inset:0;display:grid;place-items:center;font-family:var(--o-din);font-weight:700;font-size:200px;text-shadow:0 0 30px #000">${w.result === 'X' ? '✕' : esc(w.result)}</div>` : ''}</div>` : '');
  }

  // ======================================================================================
  // MixGrid — Full-Width Landscape UI, Fixed Menus, Pause Support & Crisp 7×7 Grid
  // ======================================================================================
  document.head.insertAdjacentHTML('beforeend', `<style>
    .m-bg { position: absolute; inset: -600px -1200px; background: #000 center / cover; filter: brightness(.24) saturate(1.15) blur(4px); }
    .m-land { position: absolute; inset: 0; }
    /* Lobby */
    .m-lob-grid { position: absolute; left: 68px; right: 68px; top: 150px; bottom: 44px; display: grid; grid-template-columns: 600px 1fr; gap: 44px; }
    .m-sel-card { position: relative; border-radius: 26px; overflow: hidden; background: #0c0c14f0; border: 3px solid #ffffff28;
      display: flex; flex-direction: column; justify-content: space-between; padding: 34px; box-sizing: border-box; box-shadow: 0 20px 60px #000b; }
    .m-sel-art { position: relative; height: 340px; border-radius: 18px; overflow: hidden; background: #14141e center / cover; border: 2px solid #ffffff24; }
    .m-sel-art::after { content: ""; position: absolute; inset: 0; background: linear-gradient(transparent 35%, #000d); }
    .m-sel-num { position: absolute; left: 20px; top: 20px; padding: 8px 20px; border-radius: 99px; background: #000b; border: 2px solid #fff4; font-family: var(--o-din); font-size: 32px; font-weight: 700; letter-spacing: .1em; z-index: 1; }
    .m-sel-meta { position: absolute; left: 22px; right: 22px; bottom: 18px; z-index: 1; }
    .m-sel-meta h2 { margin: 0; font-size: 50px; font-weight: 900; letter-spacing: .06em; line-height: 1.05; }
    .m-sel-meta p { margin: 8px 0 0; font-size: 26px; font-weight: 700; letter-spacing: .1em; color: #c8c8dc; }
    .m-sel-stat { display: flex; align-items: center; justify-content: space-between; padding: 16px 20px; border-radius: 16px; background: #ffffff0c; font-size: 28px; font-weight: 800; letter-spacing: .1em; }
    .m-sel-stat .st { color: #f5c542; font-size: 36px; letter-spacing: .12em; }
    .m-play-btn { width: 100%; padding: 26px 24px; border-radius: 99px; border: 4px solid #fff; background: #fff; color: #08080c;
      font-size: 42px; font-weight: 900; letter-spacing: .14em; text-align: center; cursor: pointer; box-sizing: border-box; box-shadow: 0 0 36px #fff4; }
    .m-unlock-btn { text-align: center; padding: 14px 20px; border-radius: 99px; border: 2px solid #ffffff30; background: #14141e;
      color: #c8c8dc; font-size: 26px; font-weight: 800; letter-spacing: .14em; cursor: pointer; }
    .m-levels { overflow-y: auto; display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; align-content: start; padding: 4px 10px 18px 4px; scrollbar-width: thin; }
    .m-levels button { text-align: left; display: grid; grid-template-columns: 74px 1fr; align-items: center; gap: 4px 14px; padding: 18px 20px; border-radius: 18px;
      border: 3px solid #ffffff24; background: #0e0e18e6; color: #fff; cursor: pointer; transition: border-color .15s, background .15s; }
    .m-levels button b { grid-row: span 2; font-family: var(--o-din); font-size: 56px; text-align: center; line-height: 1; }
    .m-levels button span { font-size: 28px; font-weight: 800; letter-spacing: .05em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .m-levels button i { font-style: normal; font-size: 22px; color: #b4b4c6; letter-spacing: .08em; }
    .m-levels button i em { font-style: normal; color: #f5c542; }
    .m-levels button.sel { border-color: #fff; background: #1a1a2af0; box-shadow: 0 0 26px #fff5; }
    .m-levels button.locked { opacity: .34; }
    /* Results */
    .m-res-wrap { position: absolute; inset: 120px 0 0 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; }
    .m-res-card { width: 1120px; padding: 52px 64px; border-radius: 30px; background: #0c0c16f0; border: 4px solid #ffffff30; text-align: center;
      display: flex; flex-direction: column; align-items: center; gap: 18px; box-shadow: 0 24px 80px #000c; }
    .m-res-card h1 { margin: 0; font-size: 86px; font-weight: 900; letter-spacing: .08em; }
    .m-res-btns { display: flex; gap: 22px; margin-top: 18px; flex-wrap: wrap; justify-content: center; }
    .m-res-btn { padding: 22px 48px; border-radius: 99px; border: 3px solid #fff; background: #181826; color: #fff; font-size: 34px; font-weight: 800; letter-spacing: .12em; cursor: pointer; }
    .m-res-btn.pri { background: #fff; color: #08080c; }
    /* In-Game Landscape Dashboard */
    .m-left { position: absolute; left: 46px; top: 40px; width: 410px; bottom: 38px; display: flex; flex-direction: column; gap: 22px; }
    .m-left-top { display: flex; align-items: center; gap: 22px; }
    .m-left-top .o-icon { position: relative !important; left: auto !important; top: auto !important; }
    .m-panel { padding: 24px 28px; border-radius: 22px; background: #0b0b13e6; border: 2px solid #ffffff22; }
    .m-score small { display: block; font-size: 24px; font-weight: 800; letter-spacing: .18em; color: #9a9ab0; }
    .m-score b { font-family: var(--o-din); font-weight: 700; font-size: 92px; line-height: 1; }
    .m-score i { font-style: normal; font-family: var(--o-din); font-size: 56px; color: #f5c542; margin-left: 16px; }
    .m-goal { display: flex; flex-direction: column; gap: 16px; }
    .m-goal .rnd { font-size: 26px; font-weight: 800; letter-spacing: .16em; color: #9edcff; }
    .m-goal .row { display: flex; align-items: center; gap: 18px; }
    .m-goal .box { width: 78px; height: 78px; border: 4px solid #fff; border-radius: 16px; display: grid; place-items: center; flex: none; background: #ffffff0c; }
    .m-goal .box img { width: 62px; } .m-goal .box img.ck { width: 48px; filter: invert(1); }
    .m-goal .n { font-family: var(--o-din); font-weight: 700; font-size: 56px; }
    .m-slots-box { margin-top: auto; }
    .m-slots-box small { display: block; font-size: 22px; font-weight: 800; letter-spacing: .16em; color: #8c8ca2; margin-bottom: 12px; }
    .m-slots { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
    .m-slots .ms { position: relative; aspect-ratio: 1; }
    .m-slots .ms img.f { width: 100%; height: 100%; transform: scaleX(-1); filter: drop-shadow(0 0 5px var(--g1)) drop-shadow(0 0 5px var(--g2)); }
    .m-slots .ms .art { position: absolute; inset: 0; border-radius: 8px; overflow: hidden; } .m-slots .ms .art img { width: 100%; height: 100%; object-fit: cover; }
    .m-grid-wrap { position: absolute; left: 492px; top: 44px; width: 936px; height: 992px; border-radius: 28px; background: #0a0a12d8; border: 3px solid #ffffff24;
      display: grid; place-items: center; box-shadow: 0 20px 60px #000b; }
    .m-grid { position: relative; width: 904px; height: 904px; }
    .m-grid .grid { position: relative; width: 100%; height: 100%; touch-action: none; }
    .m-grid .cell { position: absolute; width: 120px; height: 120px; border-radius: 16px; transition: transform .1s; }
    .m-grid .cell.req { background: #fff; box-shadow: 0 6px 16px #0008; display: grid; place-items: center; }
    .m-grid .cell.req img { width: 104px; } .m-grid .cell.req img.inst { filter: brightness(0); }
    .m-grid .cell.req .lab { position: absolute; bottom: 4px; left: 0; right: 0; text-align: center; color: #000; font-weight: 800; font-size: 16px; letter-spacing: .05em; }
    .m-grid .cell.tg::after { content: ""; position: absolute; right: -12px; top: -12px; width: 48px; height: 48px; background: url('/ui/goal_target') center / contain no-repeat; filter: drop-shadow(0 0 6px #000); }
    .m-grid .cell.wall { background: #bdbab4; } .m-grid .cell.wall::before { content: ""; position: absolute; inset: 6px; border-radius: 12px; border: 4px dashed #0006; }
    .m-grid .cell.bump::before { content: ""; position: absolute; left: 14px; right: 14px; bottom: 10px; height: 11px; border-radius: 6px; background: #0005; }
    .m-grid .cell.absorb { box-shadow: 0 0 0 6px #EB0C6D, 0 0 18px #EB0C6D; }
    .m-grid .cell.gcard { overflow: hidden; border: 5px solid var(--c, #fff); background: #000; }
    .m-grid .cell.gcard img { width: 100%; height: 100%; object-fit: cover; }
    .m-grid .cell.gcard .sl { position: absolute; right: 7px; bottom: 2px; font-family: var(--o-din); font-weight: 700; font-size: 36px; text-shadow: 0 0 6px #000, 0 0 6px #000; }
    .m-grid .cell.gcard.mute { opacity: .45; }
    .m-grid .cell.ok { box-shadow: 0 0 0 5px #ffffffaa, 0 6px 16px #0008; }
    .m-grid .cell.on { transform: scale(.9); box-shadow: 0 0 0 8px #fff, 0 0 36px 6px #fff; }
    .m-grid .cell.flash { animation: mgflash .7s ease-out; }
    .m-right { position: absolute; right: 46px; top: 40px; width: 410px; bottom: 38px; display: flex; flex-direction: column; align-items: center; gap: 22px; }
    .m-deck-pill { width: 100%; padding: 18px 24px; box-sizing: border-box; border-radius: 20px; background: #0b0b13e6; border: 2px solid #ffffff22;
      display: flex; align-items: center; justify-content: space-between; font-size: 26px; font-weight: 800; letter-spacing: .16em; color: #aaa; }
    .m-deck-pill b { font-family: var(--o-din); font-size: 56px; color: #fff; line-height: 1; }
    .m-hand { flex: 1; width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 20px; }
    .m-hand .hc { position: relative; width: 290px; height: 290px; border-radius: 22px; overflow: hidden; border: 7px solid var(--c, #fff); background: #000; box-shadow: 0 0 34px color-mix(in srgb, var(--c, #fff) 40%, transparent); }
    .m-hand .hc img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .m-hand .cap { font-size: 28px; font-weight: 800; letter-spacing: .09em; text-align: center; max-width: 390px; }
    .m-hand .swap-box { display: flex; align-items: center; gap: 18px; padding: 14px 22px; border-radius: 20px; background: #141422e8; border: 3px solid #ffffff30; cursor: pointer; width: 100%; box-sizing: border-box; }
    .m-hand .swap-box img { width: 112px; height: 112px; border-radius: 12px; object-fit: cover; border: 4px solid var(--c, #fff); flex: none; }
    .m-hand .swap-box div { text-align: left; min-width: 0; }
    .m-hand .swap-box small { display: block; font-size: 20px; font-weight: 800; letter-spacing: .14em; color: #9edcff; }
    .m-hand .swap-box b { display: block; font-size: 24px; font-weight: 800; letter-spacing: .06em; margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .m-banner { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 20; pointer-events: none; }
    .m-banner div { display: inline-block; background: #080810f2; padding: 42px 72px; border-radius: 28px; border: 4px solid #fff6; text-align: center; box-shadow: 0 0 60px #000c; }
    .m-banner h1 { margin: 0; font-size: 82px; font-weight: 900; letter-spacing: .08em; }
    .m-banner p { margin: 14px 0 0; font-size: 36px; font-weight: 700; letter-spacing: .12em; color: #ccc; }
    .m-pop { position: absolute; left: 50%; top: 45%; transform: translateX(-50%); font-family: var(--o-din); font-weight: 700; font-size: 136px; text-shadow: 0 0 30px #fff8; pointer-events: none; z-index: 22; animation: mgpop 1.3s ease-out forwards; }
  </style>`);

  let mPrevScore = null, mLastPlay = null;
  function mixgrid(state, m) {
    const lv = m.level || {}, bgImg = lv.bg ? `background-image:url('/art/${encodeURIComponent(lv.bg)}')` : '';
    const lobby = m.phase === 'lobby' || m.phase === 'over';
    const base = layer('m-base');
    setHtml(base, `<div class="m-bg" style="${bgImg}"></div>`);
    const root = layer('m-land', 'm-land');
    if (lobby) {
      root._lv = null;
      const r = m.result;
      const levels = m.levels || [];
      const curL = levels.find(l => l.i === m.levelIdx) || levels[0] || {};
      const lvls = levels.map(l => `<button class="${l.i === m.levelIdx ? 'sel' : ''}${l.unlocked ? '' : ' locked'}" data-a="m-level" data-i="${l.i}"><b>${l.i + 1}</b><span>${esc(l.name)}</span>
        <i>${l.beaten ? `<em>${'★'.repeat(l.stars)}</em> ${l.best.toLocaleString()}` : l.skipped ? 'SKIPPED' : l.unlocked ? (l.rounds > 1 ? '3 ROUNDS' : 'NEW') : 'LOCKED'}</i></button>`).join('');
      const top = `<div class="o-topbar">
        <div class="l"><img data-a="mn-go" data-to="modes" src="/ui/sys_back" alt="back"></div>
        MIXGRID
        <div class="r">
          <img data-a="mg-guide" src="/ui/sys_text_guide" alt="rules">
          <span data-a="connect" class="cn-ic" title="Connect a phone" aria-label="Connect a phone">${WIFI_SVG}</span>
        </div>
      </div>`;
      if (r) {
        setHtml(root, `${top}<div class="m-res-wrap"><div class="m-res-card">
          <h1>${r.passed ? 'LEVEL PASSED' : 'LEVEL FAILED'}</h1>
          <div style="font-size:108px;color:#f5c542;letter-spacing:.22em">${[0, 1, 2].map(i => `<span style="${i < r.stars ? '' : 'color:#333'}">★</span>`).join('')}</div>
          <div style="font-size:34px;font-weight:800;letter-spacing:.16em;color:#ccc">SCORE${r.newBest ? ' · ★ NEW BEST ★' : ''}</div>
          <div style="font-family:var(--o-din);font-weight:700;font-size:140px;line-height:1">${m.score.toLocaleString()}</div>
          <div class="m-res-btns">
            ${r.hasNext ? `<div class="m-res-btn pri" data-a="m-next">NEXT LEVEL</div>` : ''}
            <div class="m-res-btn${r.hasNext ? '' : ' pri'}" data-a="m-retry">RETRY</div>
            ${r.canSkip ? `<div class="m-res-btn" data-a="m-skip">SKIP</div>` : ''}
            <div class="m-res-btn" data-a="m-levels">ALL LEVELS</div>
          </div></div></div>`);
      } else {
        setHtml(root, `${top}<div class="m-lob-grid">
          <div class="m-sel-card">
            <div class="m-sel-art" style="${bgImg}">
              <div class="m-sel-num">LEVEL ${(m.levelIdx ?? 0) + 1}</div>
              <div class="m-sel-meta"><h2>${esc(lv.name || curL.name || 'MIXGRID')}</h2><p>${esc(lv.sub || '')}</p></div>
            </div>
            <div class="m-sel-stat">
              <span>${curL.rounds > 1 ? '3 ROUNDS + ENCORE' : '1 ROUND + ENCORE'}</span>
              <span class="st">${curL.beaten ? '★'.repeat(curL.stars) : '☆☆☆'}</span>
            </div>
            <div class="m-play-btn o-click" data-a="start">PLAY LEVEL</div>
            <div class="m-unlock-btn o-click" data-a="m-unlock">${m.unlockAll ? 'ALL LEVELS UNLOCKED ✓' : 'UNLOCK ALL LEVELS'}</div>
          </div>
          <div class="m-levels">${lvls}</div>
        </div>`);
      }
      return;
    }
    // ---- in game (full-width landscape) ----
    const g = m.goal || {};
    const goalHtml = m.encore ? `<div class="row"><div class="n" style="font-size:44px;color:#FFF100">TIME</div><div class="n">${Math.ceil(m.encoreLeft || 0)}s</div></div>`
      : (g.items || []).map(it => {
          const done = it.cur >= it.target;
          const icon = it.type === 'Score' ? '' : it.type === 'Targets' ? `<img src="/ui/goal_target">` : (SHADOW_CARD[it.type] ? `<img src="/ui/${SHADOW_CARD[it.type]}">` : SHADOW_INST[(it.type || '').toLowerCase()] ? `<img src="/ui/${SHADOW_INST[it.type.toLowerCase()]}" style="filter:invert(1)">` : /^Level(\d)/.test(it.type) ? `<img src="/ui/shadow_power_${it.type.slice(5)}">` : '');
          return it.type === 'Score' ? `<div class="row"><div class="box">${done ? '<img class="ck" src="/ui/sys_check_mark">' : ''}</div><div class="n">${it.target.toLocaleString()}</div></div>`
            : `<div class="row"><div class="box">${done ? '<img class="ck" src="/ui/sys_check_mark">' : icon}</div><div class="n">×${Math.max(0, it.target - it.cur)}</div></div>`;
        }).join('');
    mPrevScore = m.score;
    const hand = m.hand || [];
    const handHtml = `${hand[0] ? `<div class="hc" style="--c:${COL[hand[0].type] || '#fff'}"><img src="/art/${encodeURIComponent(hand[0].image)}" alt=""></div>
        <div class="cap">${esc(hand[0].name).toUpperCase()}</div>`
      : `<div class="m-res-btn pri" data-a="m-finish" style="width:100%;text-align:center">END LEVEL</div>`}
      ${hand[1] ? `<div class="swap-box o-click" data-a="m-swap" style="--c:${COL[hand[1].type] || '#fff'}"><img src="/art/${encodeURIComponent(hand[1].image)}" alt=""><div><small>TAP TO SWAP</small><b>${esc(hand[1].name).toUpperCase()}</b></div></div>` : ''}`;
    const slots = state.pads.map((p, k) => { const c = p.top, gl = SLOT_COL[k];
      return `<div class="ms" style="--g1:${gl[0]};--g2:${gl[gl.length - 1]}">${c ? `<div class="art"><img src="/art/${encodeURIComponent(c.image)}" alt=""></div>` : `<img class="f" src="/ui/shell_slot_0${4 - k}" alt="">`}</div>`; }).join('');
    const banner = m.phase === 'reveal' ? `<div class="m-banner"><div><h1>ROUND ${m.round + 1}/${m.rounds}</h1><p>${esc(g.text || '').toUpperCase()}</p></div></div>`
      : m.phase === 'goal' ? `<div class="m-banner"><div><h1>GOAL COMPLETE!</h1><p>BONUS +${(m.bonus || 0).toLocaleString()}</p></div></div>` : '';
    if (!root.querySelector('.m-grid') || root._lv !== lv.name) {
      root._lv = lv.name;
      root.innerHTML = `<div class="m-left">
          <div class="m-left-top"><div class="o-icon" data-a="pause"><img src="/ui/sys_pause" alt=""></div><div class="o-icon mx-save" data-a="mix-save"><img src="/ui/sys_mixes_add" alt=""></div></div>
          <div class="m-panel m-score"></div>
          <div class="m-panel m-goal"></div>
          <div class="m-panel m-slots-box"><small>LIVE MIX SLOTS</small><div class="m-slots"></div></div>
        </div>
        <div class="m-grid-wrap"><div class="m-grid"></div></div>
        <div class="m-right"><div class="m-deck-pill"></div><div class="m-hand"></div></div>
        <div class="m-ban"></div>`;
    }
    setHtml(root.querySelector('.m-score'), `<small>SCORE · LEVEL ${(m.levelIdx ?? 0) + 1}</small><b>${m.score.toLocaleString()}</b><i>×${m.mult}</i>`);
    setHtml(root.querySelector('.m-goal'), `<div class="rnd">${m.encore ? '★ ENCORE BONUS ★' : `ROUND ${m.round + 1} OF ${m.rounds}`}</div>${goalHtml}`);
    setHtml(root.querySelector('.m-slots'), slots);
    setHtml(root.querySelector('.m-deck-pill'), `<span>CARDS LEFT</span><b>${m.deckLeft}</b>`);
    setHtml(root.querySelector('.m-hand'), handHtml);
    setHtml(root.querySelector('.m-ban'), banner);
    const gridBox = root.querySelector('.m-grid');
    if (!gridBox._dragging) {
      const active = hand[0];
      const cells = (m.grid || []).flat().filter(Boolean).map(c => {
        const x = c.x * 130, y = (6 - c.y) * 130, k = `data-x="${c.x}" data-y="${c.y}" style="left:${x}px;top:${y}px`;
        const cls = ['cell']; if (c.tg) cls.push('tg'); if (c.wall && c.noEnd) cls.push('wall'); if (c.mustEnd) cls.push('bump'); if (c.absorb) cls.push('absorb');
        if (c.card) { const cc = c.card.c; return `<div class="${cls.join(' ')} gcard${c.card.slot < 0 ? ' mute' : ''}" ${k};--c:${COL[cc.type] || '#fff'}"><img src="/art/${encodeURIComponent(cc.image)}" alt="" draggable="false"><span class="sl">${c.card.slot >= 0 ? c.card.slot + 1 : ''}</span></div>`; }
        if (!c.t) return `<div class="${cls.join(' ')}" ${k}"></div>`;
        cls.push('req');
        if (active && window.MixGrid && window.MixGrid.options(active).some(o => window.MixGrid.sat(c.t, active, o)) && !c.noEnd) cls.push('ok');
        const ic = TILE_ICON({ type: c.t });
        return `<div class="${cls.join(' ')}" ${k}">${ic.img}${ic.label && ic.label !== 'ANY COLOR' ? `<div class="lab">${ic.label}</div>` : ''}</div>`;
      }).join('');
      const html = `<div class="grid">${cells}</div>`;
      if (gridBox._h !== html) {
        gridBox.innerHTML = html; gridBox._h = html; gridBox._m = m;
        gridBox.addEventListener && !gridBox._wired && (gridBox._wired = true, gridBox.addEventListener('mgmsg', e => flashMsg(e.detail)));
        window.MixGrid.bindGrid(gridBox, () => gridBox._m, (action, arg) => host(action, { arg: String(arg) }));
        gridBox._flush = () => {};
      }
      gridBox._m = m;
    }
    if (m.last && (!mLastPlay || m.last.id !== mLastPlay)) {
      if (mLastPlay != null && m.last.total) {
        const d = document.createElement('div'); d.className = 'm-pop';
        d.textContent = `+${m.last.total.toLocaleString()}${m.last.mult > 1 ? ` ×${m.last.mult}` : ''}`;
        root.appendChild(d); setTimeout(() => d.remove(), 1400);
        for (const [x, y] of m.last.cells) gridBox.querySelector(`.cell[data-x="${x}"][data-y="${y}"]`)?.classList.add('flash');
      }
      mLastPlay = m.last.id;
    }
  }
  function flashMsg(t) { const f = document.getElementById('flash'); if (!f) return; f.textContent = t; f.classList.add('show'); clearTimeout(f._t); f._t = setTimeout(() => f.classList.remove('show'), 2400); }

  // ======================================================================================
  // Overdrive — 1-4 Player Musical Beat-Bomb & Hype Showdown
  // ======================================================================================
  document.head.insertAdjacentHTML('beforeend', `<style>
    .ov-wrap { position: absolute; inset: 0; }
    .ov-sub { position: absolute; left: 0; right: 0; top: 146px; text-align: center; font-size: 32px; font-weight: 800; letter-spacing: .24em; color: #ffcf4d; }
    .ov-lobby-djs { position: absolute; left: 100px; right: 100px; top: 215px; display: flex; justify-content: center; gap: 36px; }
    .ov-ldj { width: 390px; padding: 28px 24px; box-sizing: border-box; border-radius: 24px; background: #101018ee; border: 4px solid var(--djc, #fff);
      box-shadow: 0 0 34px color-mix(in srgb, var(--djc, #fff) 28%, transparent); display: flex; flex-direction: column; align-items: center; gap: 14px; }
    .ov-ldj .av { width: 112px; height: 112px; border-radius: 50%; background: var(--djc, #fff); display: grid; place-items: center; box-shadow: 0 0 26px var(--djc, #fff); }
    .ov-ldj .av i { width: 68px; height: 68px; background: #08080c; -webkit-mask: url('/ui/sys_overdrive') center / contain no-repeat; mask: url('/ui/sys_overdrive') center / contain no-repeat; }
    .ov-ldj b { font-size: 40px; font-weight: 800; letter-spacing: .1em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
    .ov-ldj .tag { padding: 6px 18px; border-radius: 99px; font-size: 22px; font-weight: 800; letter-spacing: .14em; background: #ffffff18; color: #ddd; }
    .ov-ldj .tag.rem { background: #00BFF333; color: #8ce7ff; border: 2px solid #00BFF388; }
    .ov-ldj .hts { font-size: 36px; letter-spacing: .12em; color: #ff4466; }
    .ov-cfg { position: absolute; left: 100px; right: 100px; top: 560px; display: flex; justify-content: center; gap: 44px; flex-wrap: wrap; }
    .ov-grp { display: flex; flex-direction: column; align-items: center; gap: 12px; background: #0c0c14dd; border: 2px solid #ffffff24; border-radius: 22px; padding: 18px 26px; }
    .ov-grp small { font-size: 24px; font-weight: 800; letter-spacing: .2em; color: #9a9ab0; }
    .ov-pills { display: flex; gap: 12px; }
    .ov-pill { padding: 14px 26px; border-radius: 99px; border: 3px solid #ffffff30; background: #181824; color: #d8d8e6; font-size: 30px; font-weight: 800; letter-spacing: .1em; cursor: pointer; }
    .ov-pill.on { background: #fff; color: #08080c; border-color: #fff; box-shadow: 0 0 24px #fff6; }
    .ov-start-row { position: absolute; left: 0; right: 0; top: 762px; display: flex; flex-direction: column; align-items: center; gap: 14px; }
    .ov-start { padding: 26px 86px; border-radius: 99px; border: 4px solid #fff; cursor: pointer;
      background: linear-gradient(135deg, #EB0C6D, #FF9F1C 52%, #FFF100); color: #08080c;
      font-size: 52px; font-weight: 900; letter-spacing: .16em; box-shadow: 0 0 46px #ff9f1c88; }
    .ov-join { font-size: 26px; letter-spacing: .14em; color: #a8a8be; }
    /* Gameplay */
    .ov-wave { position: absolute; left: 50%; top: 44px; transform: translateX(-50%); padding: 14px 36px; border-radius: 99px;
      background: #0b0b12dd; border: 3px solid #ffffff30; font-size: 32px; font-weight: 800; letter-spacing: .18em; display: flex; align-items: center; gap: 18px; }
    .ov-wave i { width: 34px; height: 34px; background: #FFF100; -webkit-mask: url('/ui/sys_overdrive') center / contain no-repeat; mask: url('/ui/sys_overdrive') center / contain no-repeat; }
    .ov-roster { position: absolute; left: 72px; right: 72px; top: 138px; display: flex; justify-content: center; gap: 24px; }
    .ov-dj { flex: 1; max-width: 420px; padding: 16px 24px; border-radius: 20px; background: #0c0c14d9; border: 3px solid #ffffff24;
      display: flex; align-items: center; justify-content: space-between; gap: 14px; transition: transform .25s ease, border-color .25s ease, box-shadow .25s ease, opacity .25s ease; }
    .ov-dj.act { border-color: var(--djc, #fff); background: #141422f2; transform: translateY(-6px) scale(1.03);
      box-shadow: 0 0 38px color-mix(in srgb, var(--djc, #fff) 45%, transparent); }
    .ov-dj.out { opacity: .34; filter: grayscale(.8); }
    .ov-dj .nm { font-size: 30px; font-weight: 800; letter-spacing: .09em; color: var(--djc, #fff); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .ov-dj .hts { font-size: 28px; letter-spacing: .08em; color: #ff4466; margin-top: 4px; }
    .ov-dj .hts em { font-style: normal; opacity: .22; }
    .ov-dj .sc { text-align: right; }
    .ov-dj .sc b { display: block; font-family: var(--o-din); font-size: 52px; font-weight: 700; line-height: 1; }
    .ov-dj .sc span { display: inline-block; margin-top: 4px; padding: 3px 12px; border-radius: 99px; font-size: 20px; font-weight: 800; letter-spacing: .1em; background: #ff9f1c33; color: #ffd166; }
    .ov-stage { position: absolute; left: 90px; right: 90px; top: 285px; height: 390px; display: flex; align-items: center; justify-content: center; gap: 56px; }
    .ov-ring { position: relative; width: 350px; height: 350px; flex: none; display: grid; place-items: center; }
    .ov-ring svg { position: absolute; inset: 0; width: 100%; height: 100%; transform: rotate(-90deg); }
    .ov-ring .sec { font-family: var(--o-din); font-size: 112px; font-weight: 700; line-height: 1; text-shadow: 0 0 28px var(--fc, #fff); }
    .ov-ring .lbl { position: absolute; bottom: 56px; font-size: 24px; font-weight: 800; letter-spacing: .2em; color: #ccc; }
    .ov-ring.hot { animation: ov-beat .38s ease-in-out infinite alternate; }
    @keyframes ov-beat { from { transform: scale(1); } to { transform: scale(1.06); } }
    .ov-card { flex: 1; max-width: 1120px; min-height: 310px; padding: 34px 48px; box-sizing: border-box; border-radius: 28px;
      background: #0d0d16ea; border: 5px solid var(--acc, #fff); box-shadow: 0 0 54px color-mix(in srgb, var(--acc, #fff) 36%, transparent);
      display: flex; align-items: center; gap: 40px; }
    .ov-card.btn { cursor: pointer; }
    .ov-cico { width: 170px; height: 170px; flex: none; display: grid; place-items: center; border-radius: 22px; background: #ffffff10; }
    .ov-cico img { max-width: 142px; max-height: 142px; object-fit: contain; }
    .ov-cico i { width: 124px; height: 124px; background: var(--acc, #fff); -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    .ov-cico b { font-family: var(--o-din); font-size: 110px; font-weight: 700; color: var(--acc, #fff); }
    .ov-ctxt { flex: 1; min-width: 0; }
    .ov-ctxt .who { font-size: 28px; font-weight: 800; letter-spacing: .2em; color: var(--djc, #fff); margin-bottom: 10px; }
    .ov-ctxt h2 { margin: 0; font-size: 74px; font-weight: 900; letter-spacing: .06em; line-height: 1.04; color: #fff; }
    .ov-ctxt p { margin: 14px 0 0; font-size: 32px; font-weight: 700; letter-spacing: .12em; color: #c4c4d6; }
    .ov-banner { position: absolute; left: 50%; top: 310px; transform: translateX(-50%); min-width: 960px; max-width: 1580px; padding: 48px 72px; border-radius: 30px;
      text-align: center; background: #0a0a12f2; border: 6px solid var(--bt, #fff); box-shadow: 0 0 80px var(--bt, #fff); z-index: 25; animation: p-pop .38s ease-out; }
    .ov-banner h1 { margin: 0; font-size: 106px; font-weight: 900; letter-spacing: .08em; color: var(--bt, #fff); }
    .ov-banner p { margin: 14px 0 0; font-size: 40px; font-weight: 700; letter-spacing: .14em; color: #fff; }
    .ov-slots .o-slot.ov-tgt { box-shadow: 0 0 0 10px var(--tgc, #fff), 0 0 46px 14px var(--tgc, #fff) !important; border-radius: 14px; animation: ov-tgt .45s ease-in-out infinite alternate; }
    .ov-slots .o-slot.ov-tgt::after { content: "DROP HERE"; position: absolute; left: 50%; top: -54px; transform: translateX(-50%); padding: 6px 20px; border-radius: 99px;
      background: var(--tgc, #fff); color: #000; font-size: 24px; font-weight: 900; letter-spacing: .14em; white-space: nowrap; }
    @keyframes ov-tgt { from { transform: translateY(0); } to { transform: translateY(-10px); } }
    /* Game Over */
    .ov-over { position: absolute; inset: 0; z-index: 30; background: #06060ce0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 28px; }
    .ov-over .cr { font-size: 36px; font-weight: 800; letter-spacing: .24em; color: #FFF100; }
    .ov-over h1 { margin: 0; font-size: 118px; font-weight: 900; letter-spacing: .08em; text-shadow: 0 0 40px #ff9f1c88; }
    .ov-over .hi { padding: 8px 30px; border-radius: 99px; background: #FFF100; color: #000; font-size: 30px; font-weight: 900; letter-spacing: .16em; }
    .ov-podium { width: 1220px; display: flex; flex-direction: column; gap: 14px; }
    .ov-prow { display: grid; grid-template-columns: 90px 1fr 220px 260px; align-items: center; padding: 20px 34px; border-radius: 18px; background: #141422f0; border: 3px solid var(--djc, #fff4); }
    .ov-prow .rk { font-family: var(--o-din); font-size: 54px; font-weight: 700; color: #aaa; }
    .ov-prow .pn { font-size: 40px; font-weight: 800; letter-spacing: .08em; color: var(--djc, #fff); }
    .ov-prow .ps { font-family: var(--o-din); font-size: 56px; font-weight: 700; text-align: right; }
    .ov-prow .pm { font-size: 24px; letter-spacing: .1em; color: #bbb; text-align: right; }
    .ov-over-btns { display: flex; gap: 30px; margin-top: 10px; }
    .ov-over-btns .ov-btn { padding: 22px 64px; border-radius: 99px; border: 3px solid #fff; font-size: 38px; font-weight: 800; letter-spacing: .14em; cursor: pointer; background: #1a1a28; color: #fff; }
    .ov-over-btns .ov-btn.pri { background: #fff; color: #000; }
  </style>`);

  function ovHearts(lives, max) {
    return Array.from({ length: max || 3 }, (_, i) => i < lives ? '♥' : '<em>♥</em>').join('');
  }
  function ovChallengeIcon(ch) {
    if (!ch) return '';
    if (ch.kind === 'Type' && ch.cardType && CARD_SPR[ch.cardType]) return `<img src="/ui/${CARD_SPR[ch.cardType]}" alt="">`;
    if (ch.kind === 'Power' && ch.minPower) return `<img src="/ui/shadow_power_${ch.minPower}" style="filter:invert(1)" alt="">`;
    if (ch.kind === 'Slot' || ch.kind === 'BeatSlot') return `<b>S${(ch.targetSlot ?? 0) + 1}</b>`;
    if (ch.kind === 'Instrument' && ch.instrument) {
      const k = String(ch.instrument).toLowerCase();
      return `<i style="-webkit-mask-image:url('/ui/instrument_${k}');mask-image:url('/ui/instrument_${k}')"></i>`;
    }
    if (ch.kind === 'Button') return `<img src="/ui/shadow_dm_button" style="filter:invert(1)" alt="">`;
    if (ch.kind === 'Clear') return `<img src="/ui/sys_remove_card_icon" alt="">`;
    return `<i style="-webkit-mask-image:url('/ui/sys_overdrive');mask-image:url('/ui/sys_overdrive')"></i>`;
  }

  function overdriveLobby(state, m) {
    const djs = m.djs || [];
    const url = (window.__joinUrl || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
    const lp = m.localPlayers || djs.length || 2;
    const sp = m.speed || 'Normal';
    const lv = m.lives || 3;
    setHtml(layer('ov-base'), `<div class="o-dots"></div>
      <div class="o-topbar">
        <div class="l"><img data-a="mn-go" data-to="modes" src="/ui/sys_back" alt="back"></div>
        OVERDRIVE
        <div class="r">
          <img data-a="scores" src="/ui/sys_leaderboard_icon" alt="scores">
          <img data-a="ov-guide" src="/ui/sys_text_guide" alt="rules">
          <span data-a="connect" class="cn-ic" title="Connect a phone" aria-label="Connect a phone">${WIFI_SVG}</span>
        </div>
      </div>
      <div class="ov-sub">BEAT-BOMB HYPE SHOWDOWN · 1–4 PLAYERS</div>
      <div class="ov-lobby-djs">${djs.map(d => `<div class="ov-ldj" style="--djc:${esc(d.color || '#fff')}">
        <div class="av"><i></i></div>
        <b>${esc(d.name).toUpperCase()}</b>
        <div class="tag${d.remote ? ' rem' : ''}">${d.remote ? 'WI-FI REMOTE' : 'LOCAL BOARD'}</div>
        <div class="hts">${ovHearts(d.lives, d.maxLives)}</div>
      </div>`).join('')}</div>
      <div class="ov-cfg">
        <div class="ov-grp"><small>PLAYERS</small><div class="ov-pills">${[1, 2, 3, 4].map(n => `<div class="ov-pill${lp === n ? ' on' : ''}" data-a="ov-players" data-v="${n}">${n}P</div>`).join('')}</div></div>
        <div class="ov-grp"><small>FUSE SPEED</small><div class="ov-pills">${['Chill', 'Normal', 'Turbo'].map(s => `<div class="ov-pill${sp === s ? ' on' : ''}" data-a="ov-speed" data-v="${s}">${s.toUpperCase()}</div>`).join('')}</div></div>
        <div class="ov-grp"><small>LIVES</small><div class="ov-pills">${[3, 5].map(n => `<div class="ov-pill${lv === n ? ' on' : ''}" data-a="ov-lives" data-v="${n}">${n} ♥</div>`).join('')}</div></div>
      </div>
      <div class="ov-start-row">
        <div class="ov-start o-click" data-a="start">START OVERDRIVE</div>
        <div class="ov-join">${url ? `JOIN ON PHONES (1–4 PLAYERS): ${esc(url).toUpperCase()}` : 'CONNECT PHONES VIA WI-FI ICON ABOVE OR PLAY ON THE BOARD'}</div>
      </div>`);
  }

  function overdriveGame(state, m) {
    const base = layer('ov-base');
    if (!base.querySelector('.o-crowd')) setHtml(base, `<div class="o-crowd"><div class="ph"></div><div class="tint"></div><div class="lights"></div><div class="shade" style="background:linear-gradient(#000c,#0007 42%,#000d)"></div></div>`);
    const over = m.phase === 'over';
    setHtml(layer('ov-top'), `<div class="o-icon" data-a="pause" style="left:60px;top:45px"><img src="/ui/sys_pause" alt=""></div>
      <div class="ov-wave"><i></i>WAVE ${m.wave || 1} · ${esc(m.speed || 'Normal').toUpperCase()}</div>
      ${over ? `<div class="o-icon" data-a="scores" style="left:1617px;top:45px"><img src="/ui/sys_leaderboard_icon" alt=""></div>` : ''}
      <div class="o-icon mx-save" data-a="mix-save" style="left:1788px;top:45px"><img src="/ui/sys_mixes_add" alt=""></div>`);

    const djs = m.djs || [];
    const active = djs.find(d => d.active) || djs[m.turn || 0] || { name: 'DJ', color: '#FFF100' };
    setHtml(layer('ov-roster'), `<div class="ov-roster">${djs.map(d => `<div class="ov-dj${d.active ? ' act' : ''}${d.alive ? '' : ' out'}" style="--djc:${esc(d.color || '#fff')}">
      <div style="min-width:0"><div class="nm">${esc(d.name).toUpperCase()}</div><div class="hts">${d.alive ? ovHearts(d.lives, d.maxLives) : 'OUT'}</div></div>
      <div class="sc"><b>${(d.score || 0).toLocaleString()}</b>${d.streak >= 2 ? `<span>🔥 ×${Math.min(4, 1 + Math.floor((d.streak - 1) / 2))}</span>` : ''}</div>
    </div>`).join('')}</div>`);

    const ch = m.challenge;
    const frac = Math.max(0, Math.min(1, Number(m.fuseFrac ?? 1)));
    const fCol = frac <= 0.3 ? '#FF2A4B' : frac <= 0.58 ? '#FFF100' : '#50B048';
    const C = 2 * Math.PI * 140;
    const secStr = m.phase === 'play' ? `${Math.max(0, Number(m.fuseLeft || 0)).toFixed(1)}` : '—';
    const showStage = m.phase === 'play' && ch;
    setHtml(layer('ov-mid'), showStage ? `<div class="ov-stage">
      <div class="ov-ring${frac <= 0.32 ? ' hot' : ''}" style="--fc:${fCol}">
        <svg viewBox="0 0 320 320">
          <circle cx="160" cy="160" r="140" fill="none" stroke="#ffffff1e" stroke-width="22"/>
          <circle cx="160" cy="160" r="140" fill="none" stroke="${fCol}" stroke-width="22" stroke-linecap="round"
            stroke-dasharray="${(frac * C).toFixed(1)} ${C.toFixed(1)}" style="filter:drop-shadow(0 0 14px ${fCol})"/>
        </svg>
        <div class="sec" style="color:${fCol}">${secStr}</div>
        <div class="lbl">FUSE</div>
      </div>
      <div class="ov-card${ch.kind === 'Button' ? ' btn' : ''}" ${ch.kind === 'Button' ? 'data-a="eq"' : ''} style="--acc:${esc(ch.accent || '#fff')};--djc:${esc(active.color || '#fff')}">
        <div class="ov-cico">${ovChallengeIcon(ch)}</div>
        <div class="ov-ctxt">
          <div class="who">${esc(active.name).toUpperCase()}'S TURN${active.remote ? ' · REMOTE' : ''}</div>
          <h2>${esc(ch.prompt)}</h2>
          <p>${esc(ch.sub)}</p>
        </div>
      </div>
    </div>` : '');

    const b = m.banner;
    const showBanner = (m.phase === 'intro' || m.phase === 'flash') && b;
    if (showBanner && b.id !== overdriveGame._lastBan) {
      overdriveGame._lastBan = b.id;
      haptic(b.tone === 'boom' ? 'error' : b.tone === 'heal' || b.tone === 'wild' ? 'double' : 'heavy');
    }
    const btCol = ({ ok: '#50B048', wild: '#FFF100', heal: '#00BFF3', boom: '#FF2A4B' })[b?.tone] || '#fff';
    setHtml(layer('ov-ban'), showBanner ? `<div class="ov-banner" style="--bt:${btCol}"><h1>${esc(b.title)}</h1><p>${esc(b.sub)}</p></div>` : '');

    const slotsEl = layer('ov-slots', 'ov-slots');
    setHtml(slotsEl, `<div class="o-slots" style="top:705px">${slotsHtml(state)}</div>`);
    const tgt = (m.phase === 'play' && ch && ch.targetSlot >= 0) ? ch.targetSlot : -1;
    slotsEl.querySelectorAll('.o-slot').forEach((el, k) => {
      el.classList.toggle('ov-tgt', k === tgt);
      if (k === tgt) el.style.setProperty('--tgc', ch.accent || '#FFF100');
    });

    if (over) {
      const ranked = [...djs].sort((a, b) => (b.alive ? 1 : 0) - (a.alive ? 1 : 0) || (b.score || 0) - (a.score || 0));
      setHtml(layer('ov-over'), `<div class="ov-over">
        <div class="cr">${djs.length === 1 ? 'SOLO SURVIVAL COMPLETE' : 'OVERDRIVE CHAMPION'}</div>
        <h1>${esc(m.winner || ranked[0]?.name || 'DJ').toUpperCase()}</h1>
        ${m.newHigh ? '<div class="hi">★ NEW HIGH SCORE! ★</div>' : ''}
        <div class="ov-podium">${ranked.map((d, i) => `<div class="ov-prow" style="--djc:${esc(d.color || '#fff')}">
          <div class="rk">#${i + 1}</div>
          <div class="pn">${esc(d.name).toUpperCase()}</div>
          <div class="ps">${(d.score || 0).toLocaleString()}</div>
          <div class="pm">${d.defuses || 0} DEFUSES · BEST ×${Math.min(4, 1 + Math.floor(Math.max(0, (d.bestStreak || 1) - 1) / 2))}</div>
        </div>`).join('')}</div>
        <div class="ov-over-btns">
          <div class="ov-btn pri" data-a="start">PLAY AGAIN</div>
          <div class="ov-btn" data-a="lobby">LOBBY</div>
        </div>
      </div>`);
    } else {
      setHtml(layer('ov-over'), '');
    }
  }

  // ======================================================================================
  // Showdown — 2-8 Player Themed Live DJ Mix-Off & Crowd Vote
  // ======================================================================================
  document.head.insertAdjacentHTML('beforeend', `<style>
    .sd-sub { position: absolute; left: 0; right: 0; top: 142px; text-align: center; font-size: 30px; font-weight: 800; letter-spacing: .24em; color: #b388ff; }
    .sd-djs { position: absolute; left: 86px; right: 86px; top: 204px; display: flex; flex-wrap: wrap; justify-content: center; gap: 22px; }
    .sd-dj { width: 390px; padding: 18px 24px; box-sizing: border-box; border-radius: 20px; background: #10101aee; border: 3px solid var(--djc, #fff);
      display: flex; align-items: center; gap: 18px; box-shadow: 0 0 26px color-mix(in srgb, var(--djc, #fff) 24%, transparent); }
    .sd-dj .av { width: 72px; height: 72px; border-radius: 50%; flex: none; background: var(--djc, #fff); display: grid; place-items: center; }
    .sd-dj .av i { width: 44px; height: 44px; background: #08080c; -webkit-mask: url('/ui/sys_showdown') center / contain no-repeat; mask: url('/ui/sys_showdown') center / contain no-repeat; }
    .sd-dj b { display: block; font-size: 32px; font-weight: 800; letter-spacing: .08em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sd-dj span { display: inline-block; margin-top: 4px; padding: 4px 12px; border-radius: 99px; font-size: 18px; font-weight: 800; letter-spacing: .12em; background: #ffffff18; color: #ccc; }
    .sd-dj span.rem { background: #00BFF333; color: #8ce7ff; border: 1.5px solid #00BFF388; }
    .sd-cfg { position: absolute; left: 80px; right: 80px; top: 530px; display: flex; justify-content: center; gap: 32px; flex-wrap: wrap; }
    .sd-start-row { position: absolute; left: 0; right: 0; top: 752px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
    .sd-start { padding: 24px 80px; border-radius: 99px; border: 4px solid #fff; cursor: pointer;
      background: linear-gradient(135deg, #7665B0, #EB0C6D 52%, #00BFF3); color: #fff;
      font-size: 48px; font-weight: 900; letter-spacing: .16em; box-shadow: 0 0 46px #eb0c6d77; }
    /* Gameplay */
    .sd-top-pill { position: absolute; left: 50%; top: 44px; transform: translateX(-50%); padding: 12px 34px; border-radius: 99px;
      background: #0b0b14e0; border: 3px solid #ffffff30; font-size: 30px; font-weight: 800; letter-spacing: .16em; display: flex; align-items: center; gap: 16px; }
    .sd-top-pill i { width: 32px; height: 32px; background: #FFF100; -webkit-mask: url('/ui/sys_showdown') center / contain no-repeat; mask: url('/ui/sys_showdown') center / contain no-repeat; }
    .sd-theme { position: absolute; left: 100px; right: 100px; top: 138px; padding: 22px 44px; border-radius: 24px; background: #0d0d18ec;
      border: 4px solid var(--acc, #fff); box-shadow: 0 0 40px color-mix(in srgb, var(--acc, #fff) 32%, transparent);
      display: flex; align-items: center; justify-content: space-between; gap: 36px; }
    .sd-theme .tl small { display: block; font-size: 22px; font-weight: 800; letter-spacing: .2em; color: var(--acc, #fff); }
    .sd-theme .tl b { display: block; font-size: 56px; font-weight: 900; letter-spacing: .06em; line-height: 1.05; }
    .sd-theme .tl span { display: block; font-size: 24px; letter-spacing: .12em; color: #c4c4d8; margin-top: 4px; }
    .sd-theme .tw { padding: 16px 26px; border-radius: 18px; background: #ffffff10; border: 2px solid #ffffff2a; text-align: right; flex: none; }
    .sd-theme .tw small { display: block; font-size: 20px; font-weight: 800; letter-spacing: .16em; color: #FFF100; }
    .sd-theme .tw b { display: block; font-size: 28px; font-weight: 800; letter-spacing: .08em; margin-top: 4px; }
    .sd-build { position: absolute; left: 100px; right: 100px; top: 345px; display: flex; align-items: center; justify-content: space-between; gap: 40px;
      padding: 28px 46px; border-radius: 26px; background: #10101ce8; border: 4px solid var(--djc, #fff); }
    .sd-build .who small { display: block; font-size: 24px; font-weight: 800; letter-spacing: .2em; color: #aaa; }
    .sd-build .who b { display: block; font-size: 64px; font-weight: 900; letter-spacing: .06em; color: var(--djc, #fff); }
    .sd-build .who span { display: block; font-size: 26px; color: #ccc; letter-spacing: .1em; margin-top: 4px; }
    .sd-build .tmr { font-family: var(--o-din); font-size: 112px; font-weight: 700; line-height: 1; color: #fff; text-shadow: 0 0 28px var(--djc, #fff); }
    .sd-lock-btn { padding: 24px 52px; border-radius: 99px; border: 4px solid #fff; background: #fff; color: #08080c; font-size: 36px; font-weight: 900; letter-spacing: .14em; cursor: pointer; }
    /* Vote Arena */
    .sd-vote-grid { position: absolute; left: 86px; right: 86px; top: 334px; display: grid; grid-template-columns: 1fr 1fr; gap: 38px; }
    .sd-mix-card { padding: 28px 34px; border-radius: 26px; background: #0e0e18ec; border: 4px solid #ffffff28; display: flex; flex-direction: column; gap: 20px; transition: border-color .2s, box-shadow .2s; }
    .sd-mix-card.on { border-color: var(--djc, #fff); box-shadow: 0 0 46px color-mix(in srgb, var(--djc, #fff) 45%, transparent); }
    .sd-mix-hd { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
    .sd-mix-hd b { font-size: 46px; font-weight: 900; letter-spacing: .06em; color: var(--djc, #fff); }
    .sd-mix-hd span { padding: 8px 20px; border-radius: 99px; font-size: 24px; font-weight: 800; letter-spacing: .12em; background: #ffffff16; }
    .sd-mix-hd span.play { background: var(--djc, #fff); color: #08080c; }
    .sd-mix-arts { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; }
    .sd-mix-arts .sa { aspect-ratio: 1; border-radius: 12px; overflow: hidden; background: #181822; border: 2px solid #ffffff22; display: grid; place-items: center; font-size: 24px; color: #555; }
    .sd-mix-arts .sa img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .sd-mix-acts { display: flex; gap: 16px; }
    .sd-ab-btn { flex: 1; padding: 18px 20px; border-radius: 99px; border: 3px solid #ffffff44; background: #181826; color: #fff; font-size: 28px; font-weight: 800; letter-spacing: .12em; text-align: center; cursor: pointer; }
    .sd-ab-btn.pri { background: var(--djc, #fff); color: #08080c; border-color: var(--djc, #fff); }
    .sd-vote-foot { position: absolute; left: 86px; right: 86px; top: 825px; display: flex; align-items: center; justify-content: space-between; gap: 28px; }
    .sd-hype-bar { display: flex; gap: 14px; align-items: center; }
    .sd-hype-btn { padding: 14px 26px; border-radius: 99px; background: #161624; border: 2px solid #ffffff30; font-size: 32px; cursor: pointer; }
    .sd-hype-feed { position: absolute; left: 100px; right: 100px; top: 670px; display: flex; justify-content: center; gap: 16px; pointer-events: none; flex-wrap: wrap; }
    .sd-hype-pop { padding: 10px 22px; border-radius: 99px; background: #000d; border: 2px solid #fff4; font-size: 26px; font-weight: 800; letter-spacing: .08em; animation: p-pop .35s ease-out; }
    .sd-match-pop { position: absolute; left: 50%; top: 430px; transform: translateX(-50%); width: 1380px; padding: 54px 68px; border-radius: 32px;
      background: #0a0a14f2; border: 5px solid #fff4; text-align: center; box-shadow: 0 0 80px #000d; }
    .sd-match-pop .vs { display: flex; align-items: center; justify-content: center; gap: 50px; font-size: 86px; font-weight: 900; letter-spacing: .06em; }
    .sd-match-pop .vs em { font-style: normal; font-size: 48px; color: #aaa; letter-spacing: .2em; }
    .sd-match-pop p { margin: 22px 0 0; font-size: 36px; font-weight: 700; letter-spacing: .14em; color: #ccc; }
    .sd-rev-grid { position: absolute; left: 140px; right: 140px; top: 345px; display: grid; grid-template-columns: 1fr 1fr; gap: 46px; }
    .sd-rev-card { padding: 38px 42px; border-radius: 28px; background: #0e0e18f2; border: 5px solid #ffffff26; text-align: center; }
    .sd-rev-card.win { border-color: #FFF100; box-shadow: 0 0 60px #fff10066; }
    .sd-rev-card h2 { margin: 0; font-size: 56px; font-weight: 900; letter-spacing: .08em; color: var(--djc, #fff); }
    .sd-rev-card .pts { font-family: var(--o-din); font-size: 130px; font-weight: 700; line-height: 1.05; margin: 14px 0; }
    .sd-rev-card .det { font-size: 28px; font-weight: 700; letter-spacing: .1em; color: #c8c8dc; }
  </style>`);

  function showdownLobby(state, m) {
    const djs = m.djs || [];
    const url = (window.__joinUrl || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
    const lp = m.localPlayers || djs.length || 4;
    const st = m.setTime || 25;
    const rd = m.rounds || 1;
    setHtml(layer('sd-base'), `<div class="o-dots"></div>
      <div class="o-topbar">
        <div class="l"><img data-a="mn-go" data-to="modes" src="/ui/sys_back" alt="back"></div>
        SHOWDOWN
        <div class="r">
          <img data-a="scores" src="/ui/sys_leaderboard_icon" alt="scores">
          <img data-a="sd-guide" src="/ui/sys_text_guide" alt="rules">
          <span data-a="connect" class="cn-ic" title="Connect a phone" aria-label="Connect a phone">${WIFI_SVG}</span>
        </div>
      </div>
      <div class="sd-sub">THEMED LIVE DJ MIX-OFF &amp; CROWD VOTE · 2–8 PLAYERS</div>
      <div class="sd-djs">${djs.map(d => `<div class="sd-dj" style="--djc:${esc(d.color || '#fff')}">
        <div class="av"><i></i></div>
        <div style="min-width:0"><b>${esc(d.name).toUpperCase()}</b><span class="${d.remote ? 'rem' : ''}">${d.remote ? 'WI-FI REMOTE' : 'LOCAL DJ'}</span></div>
      </div>`).join('')}</div>
      <div class="sd-cfg">
        <div class="ov-grp"><small>DJS (2–8)</small><div class="ov-pills">${[2, 3, 4, 5, 6, 7, 8].map(n => `<div class="ov-pill${lp === n ? ' on' : ''}" data-a="sd-players" data-v="${n}" style="padding:12px 20px">${n}P</div>`).join('')}</div></div>
        <div class="ov-grp"><small>SET TIME</small><div class="ov-pills">${[15, 25, 35].map(s => `<div class="ov-pill${st === s ? ' on' : ''}" data-a="sd-time" data-v="${s}">${s}s</div>`).join('')}</div></div>
        <div class="ov-grp"><small>ROUNDS</small><div class="ov-pills">${[1, 2].map(r => `<div class="ov-pill${rd === r ? ' on' : ''}" data-a="sd-rounds" data-v="${r}">${r}R</div>`).join('')}</div></div>
      </div>
      <div class="sd-start-row">
        <div class="sd-start o-click" data-a="start">START SHOWDOWN</div>
        <div class="ov-join">${url ? `UP TO 8 PHONES CAN JOIN AT: ${esc(url).toUpperCase()}` : 'PLAY WITH 2–8 LOCAL DJS OR CONNECT UP TO 8 WI-FI PHONES'}</div>
      </div>`);
  }

  function showdownGame(state, m) {
    const base = layer('sd-base');
    if (!base.querySelector('.o-crowd')) setHtml(base, `<div class="o-crowd"><div class="ph"></div><div class="tint"></div><div class="lights"></div><div class="shade" style="background:linear-gradient(#000c,#0007 42%,#000d)"></div></div>`);
    const over = m.phase === 'over';
    setHtml(layer('sd-top'), `<div class="o-icon" data-a="pause" style="left:60px;top:45px"><img src="/ui/sys_pause" alt=""></div>
      <div class="sd-top-pill"><i></i>BATTLE ${m.battleNum || 1} OF ${m.battleTotal || 1} · ${(m.djs || []).length} DJS</div>
      ${over ? `<div class="o-icon" data-a="scores" style="left:1617px;top:45px"><img src="/ui/sys_leaderboard_icon" alt=""></div>` : ''}
      <div class="o-icon mx-save" data-a="mix-save" style="left:1788px;top:45px"><img src="/ui/sys_mixes_add" alt=""></div>`);

    const th = m.theme || { title: 'SHOWDOWN', vibe: '', accent: '#B388FF' };
    const tw = m.twist || { label: '', bonus: 150 };
    const a = m.djA || { name: 'DJ 1', color: '#FFF100' }, b = m.djB || { name: 'DJ 2', color: '#EB0C6D' };

    setHtml(layer('sd-theme'), over ? '' : `<div class="sd-theme" style="--acc:${esc(th.accent || '#fff')}">
      <div class="tl"><small>ROUND THEME</small><b>${esc(th.title)}</b><span>${esc(th.vibe)}</span></div>
      <div class="tw"><small>STYLE BONUS +${tw.bonus || 150}</small><b>${esc(tw.label)}</b></div>
    </div>`);

    let mid = '', showSlots = false;
    const hypes = (m.hypes || []).slice(-5);
    const hypeHtml = hypes.length ? `<div class="sd-hype-feed">${hypes.map(h => `<div class="sd-hype-pop">${h.emoji} ${esc(h.from).toUpperCase()}</div>`).join('')}</div>` : '';

    if (m.phase === 'matchup') {
      mid = `<div class="sd-match-pop">
        <div class="vs"><span style="color:${esc(a.color)}">${esc(a.name).toUpperCase()}</span><em>VS</em><span style="color:${esc(b.color)}">${esc(b.name).toUpperCase()}</span></div>
        <p>GET READY TO BUILD YOUR BEST LIVE MIX FOR “${esc(th.title)}”!</p>
      </div>`;
    } else if (m.phase === 'switchdeck') {
      mid = `<div class="sd-match-pop">
        <div class="vs"><span style="color:${esc(b.color)}">${esc(b.name).toUpperCase()} IS UP NEXT!</span></div>
        <p>${esc(a.name).toUpperCase()}'S MIX IS LOCKED IN · CLEAR BOARD &amp; DROP YOUR COUNTER-MIX!</p>
      </div>`;
    } else if (m.phase === 'builda' || m.phase === 'buildb') {
      const cur = m.phase === 'builda' ? a : b;
      showSlots = true;
      mid = `<div class="sd-build" style="--djc:${esc(cur.color)}">
        <div class="who"><small>${m.phase === 'builda' ? 'MIX A — NOW BUILDING' : 'MIX B — COUNTER-MIX'}</small>
          <b>${esc(cur.name).toUpperCase()}</b><span>DROP CARDS ON THE BOARD OR YOUR PHONE · HIT LOCK WHEN READY</span></div>
        <div class="tmr">${Math.ceil(m.timeLeft || 0)}s</div>
        <div class="sd-lock-btn o-click" data-a="sd-lock">LOCK MIX</div>
      </div>${hypeHtml}`;
    } else if (m.phase === 'vote') {
      const renderMix = (side, dj, mix, votes, hype) => {
        const isPlay = m.listening === side;
        return `<div class="sd-mix-card${isPlay ? ' on' : ''}" style="--djc:${esc(dj.color)}">
          <div class="sd-mix-hd"><b>${esc(dj.name).toUpperCase()}</b><span class="${isPlay ? 'play' : ''}">${isPlay ? '🔊 PLAYING NOW' : `MIX ${side.toUpperCase()}`}</span></div>
          <div class="sd-mix-arts">${[0, 1, 2, 3, 4].map(k => {
            const c = (mix || [])[k];
            return `<div class="sa">${c ? `<img src="/art/${encodeURIComponent(c.image)}" alt="">` : k + 1}</div>`;
          }).join('')}</div>
          <div class="sd-mix-acts">
            <div class="sd-ab-btn" data-a="sd-listen" data-v="${side}">${isPlay ? '🔊 LISTENING' : `▶ LISTEN ${side.toUpperCase()}`}</div>
            <div class="sd-ab-btn pri" data-a="sd-vote" data-v="${side}">VOTE ${side.toUpperCase()} (${votes})</div>
          </div>
          <div style="font-size:22px;letter-spacing:.12em;color:#bbb;text-align:center">🔥 ${hype} CROWD HYPE</div>
        </div>`;
      };
      mid = `<div class="sd-vote-grid">
          ${renderMix('a', a, m.mixA, m.votesA || 0, m.hypeA || 0)}
          ${renderMix('b', b, m.mixB, m.votesB || 0, m.hypeB || 0)}
        </div>
        ${hypeHtml}
        <div class="sd-vote-foot">
          <div class="sd-hype-bar">
            <div class="sd-hype-btn o-click" data-a="sd-hype" data-v="fire">🔥</div>
            <div class="sd-hype-btn o-click" data-a="sd-hype" data-v="drop">⚡</div>
            <div class="sd-hype-btn o-click" data-a="sd-hype" data-v="crown">👑</div>
            <div class="sd-hype-btn o-click" data-a="sd-hype" data-v="vibe">🕺</div>
          </div>
          <div style="font-family:var(--o-din);font-size:52px;font-weight:700">${Math.ceil(m.timeLeft || 0)}s LEFT TO VOTE</div>
          <div class="sd-lock-btn o-click" data-a="sd-finishvote" style="padding:18px 42px;font-size:30px">FINISH VOTE</div>
        </div>`;
    } else if (m.phase === 'reveal' && m.reveal) {
      const rv = m.reveal;
      mid = `<div class="sd-rev-grid">
        <div class="sd-rev-card${rv.winner === 'a' ? ' win' : ''}" style="--djc:${esc(a.color)}">
          <h2>${rv.winner === 'a' ? '👑 ' : ''}${esc(a.name).toUpperCase()}</h2>
          <div class="pts">+${(rv.scoreA || 0).toLocaleString()}</div>
          <div class="det">${rv.votesA} VOTES · ${rv.bonusA ? 'STYLE BONUS ✓' : 'NO BONUS'} · ${rv.hypeA} HYPE</div>
        </div>
        <div class="sd-rev-card${rv.winner === 'b' ? ' win' : ''}" style="--djc:${esc(b.color)}">
          <h2>${rv.winner === 'b' ? '👑 ' : ''}${esc(b.name).toUpperCase()}</h2>
          <div class="pts">+${(rv.scoreB || 0).toLocaleString()}</div>
          <div class="det">${rv.votesB} VOTES · ${rv.bonusB ? 'STYLE BONUS ✓' : 'NO BONUS'} · ${rv.hypeB} HYPE</div>
        </div>
      </div>`;
    }
    setHtml(layer('sd-mid'), mid);
    setHtml(layer('sd-slots'), showSlots ? `<div class="o-slots" style="top:705px">${slotsHtml(state)}</div>` : '');

    if (over) {
      const ranked = [...(m.djs || [])].sort((x, y) => (y.score || 0) - (x.score || 0) || (y.wins || 0) - (x.wins || 0));
      setHtml(layer('sd-over'), `<div class="ov-over">
        <div class="cr">SHOWDOWN CHAMPION</div>
        <h1>${esc(m.champion || ranked[0]?.name || 'DJ').toUpperCase()}</h1>
        ${m.newHigh ? '<div class="hi">★ NEW HIGH SCORE! ★</div>' : ''}
        <div class="ov-podium" style="max-height:480px;overflow-y:auto">${ranked.map((d, i) => `<div class="ov-prow" style="--djc:${esc(d.color || '#fff')}">
          <div class="rk">#${i + 1}</div>
          <div class="pn">${esc(d.name).toUpperCase()}</div>
          <div class="ps">${(d.score || 0).toLocaleString()}</div>
          <div class="pm">${d.wins || 0} WIN${d.wins === 1 ? '' : 'S'} · 🔥 ${d.hype || 0}</div>
        </div>`).join('')}</div>
        <div class="ov-over-btns">
          <div class="ov-btn pri" data-a="start">PLAY AGAIN</div>
          <div class="ov-btn" data-a="lobby">LOBBY</div>
        </div>
      </div>`);
    } else {
      setHtml(layer('sd-over'), '');
    }
  }

  // ======================================================================================
  // Menus: main, mode select, top bar, collection
  // Canvas 1280x720 → stage x1.5.
  // ======================================================================================
  document.head.insertAdjacentHTML('beforeend', `<style>
    .mn-btn { position: absolute; display: flex; flex-direction: column; align-items: center; cursor: pointer; }
    .mn-btn .ic { background: #fff; -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    .mn-btn .lb { position: absolute; left: -100px; right: -100px; text-align: center; font-size: 54px; font-weight: 400; letter-spacing: .16em; white-space: nowrap; }
    .mn-btn .pc { position: absolute; left: -100px; right: -100px; display: flex; justify-content: center; align-items: center; gap: 12px; font-size: 36px; letter-spacing: .1em; }
    .mn-btn .pc i { width: 48px; height: 48px; background: #fff; -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    .mn-btn.dim { opacity: .35; cursor: default; }
    .mn-play { position: absolute; left: 772px; top: 285px; width: 375px; height: 375px; cursor: pointer; }
    .mn-play .card { position: absolute; inset: 0; -webkit-mask: url('/ui/sys_blank_card') center / contain no-repeat; mask: url('/ui/sys_blank_card') center / contain no-repeat;
      background: linear-gradient(135deg, #ff5b5b, #ffb03b, #fff35c, #5cff9d, #4bd5ff, #b06bff, #ff5bb5); background-size: 400% 400%; animation: mn-grad 9s ease-in-out infinite alternate; }
    @keyframes mn-grad { 0% { background-position: 0% 50%; } 100% { background-position: 100% 50%; } }
    .mn-play img { position: absolute; inset: 0; width: 100%; height: 100%; }
    .mn-play .lb { position: absolute; left: -100px; right: -100px; top: 450px; text-align: center; font-size: 54px; letter-spacing: .16em; }
    .mn-top-ic { height: 54px; cursor: pointer; }
    .cn-ic { display: grid; place-items: center; height: 54px; color: #fff; cursor: pointer; }
    .cn-ic svg { pointer-events: none; }
    .col-wrap { position: absolute; left: 0; right: 0; top: 136px; height: 804px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
    .col-wrap::-webkit-scrollbar { display: none; }
    .col-row { display: flex; width: max-content; min-width: 100%; gap: 112px; padding: 0 72px; height: 100%; align-items: flex-start; box-sizing: border-box; }
    .col-stats { flex: none; width: 500px; padding-top: 8px; }
    .col-stats h3 { margin: 0; font-size: 34px; font-weight: 800; letter-spacing: .12em; } .col-stats h4 { margin: 0 0 28px; font-size: 30px; font-weight: 400; letter-spacing: .12em; color: #b6b6c6; }
    .col-stats .st { display: flex; align-items: center; gap: 30px; margin-bottom: 38px; }
    .col-stats .st i { width: 164px; height: 214px; background: #fff; -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    .col-stats .st b { font-family: var(--o-din); font-size: 108px; font-weight: 700; } .col-stats .st small { font-family: var(--o-din); font-size: 48px; color: #aaa; }
    .col-season { flex: none; display: flex; flex-direction: column; padding-top: 8px; }
    .col-season-h { width: 100%; height: 42px; margin-bottom: 2px; }
    .col-season-h span { display: inline-block; position: sticky; left: 72px; font-size: 32px; font-weight: 800; letter-spacing: .12em; color: #fff; white-space: nowrap; line-height: 40px; }
    .col-season-grps { display: flex; gap: 96px; align-items: flex-start; }
    .col-grp { flex: none; display: flex; flex-direction: column; min-width: max-content; }
    .col-grp-h { width: 100%; height: 40px; margin-bottom: 18px; }
    .col-grp-h span { display: inline-block; position: sticky; left: 72px; font-size: 30px; font-weight: 400; letter-spacing: .12em; color: #c4c4d4; white-space: nowrap; line-height: 38px; }
    .col-tiles { display: flex; gap: 44px; }
    .col-tile { position: relative; width: 340px; cursor: pointer; text-align: center; }
    .col-tile .card { position: relative; width: 340px; height: 500px; }
    .col-tile .card::before { content: ""; position: absolute; inset: 0; border-radius: 6px; background: linear-gradient(135deg, #EB0C6D 0%, #FFF100 34%, #50B048 67%, #00BFF3 100%); box-shadow: inset 0 0 0 4px rgba(255,255,255,0.28); }
    .col-tile .card i { position: absolute; left: 50%; top: 50%; width: 300px; height: 300px; margin: -150px 0 0 -150px; background: #0a0a0e; -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    .col-tile .nm { margin-top: 16px; font-size: 30px; font-weight: 800; letter-spacing: .12em; color: #fff; }
    .col-tile .ct { font-size: 22px; letter-spacing: .1em; color: #9a9aac; margin-top: 2px; }
    .col-tile:active { transform: scale(.97); }
  </style>`);

  document.head.insertAdjacentHTML('beforeend', `<style>
    .bd-pulse { animation: bd-pulse 1.2s ease-in-out infinite; } @keyframes bd-pulse { 50% { opacity: .35; } }
    .bd-batt { position: absolute; left: 1440px; top: 140px; width: 110px; height: 52px; z-index: 40; cursor: pointer; box-sizing: border-box;
      border: 5px solid #fff; border-radius: 9px; padding: 5px; }
    .bd-batt::after { content: ""; position: absolute; right: -14px; top: 13px; width: 8px; height: 16px; background: #fff; border-radius: 0 3px 3px 0; }
    .bd-batt i { display: block; height: 100%; border-radius: 3px; }
    .bd-batt.crit { animation: bd-crit .5s steps(2) infinite; } @keyframes bd-crit { 50% { opacity: .15; } }
    .bd-unk { position: absolute; left: 0; right: 0; top: 150px; z-index: 40; display: flex; justify-content: center; gap: 30px; }
    .bd-unk span { display: flex; align-items: center; gap: 14px; padding: 12px 26px; background: #000d; border: 3px solid #ff3b3b; border-radius: 40px; font-size: 30px; font-weight: 800; letter-spacing: .1em; cursor: pointer; }
    .bd-unk img { height: 40px; }
    .bd-panel { position: absolute; left: 375px; top: 180px; width: 1170px; padding: 70px 60px 60px; box-sizing: border-box; background: #1c1c1c; border: 4px solid #fff; border-radius: 8px; text-align: center; }
    .bd-panel .x { position: absolute; right: -30px; top: -30px; width: 66px; cursor: pointer; }
    .bd-panel .ex { width: 70px; height: 70px; margin: 0 auto 26px; border-radius: 50%; background: #fff; color: #000; font-size: 52px; font-weight: 900; line-height: 70px; }
    .bd-panel .l1 { font-size: 36px; letter-spacing: .14em; margin-bottom: 70px; }
    .bd-panel .l2 { font-size: 82px; font-weight: 800; letter-spacing: .1em; line-height: 1.25; }
    .bd-panel .l3 { font-size: 26px; letter-spacing: .08em; color: #999; margin-top: 50px; }
    .cl-wrap { position: absolute; left: 0; right: 0; top: 150px; bottom: 30px; display: flex; flex-direction: column; align-items: center; text-align: center; }
    .cl-expl { font-size: 30px; line-height: 1.35; letter-spacing: .03em; color: #ccc; max-width: 1300px; }
    .cl-counts { display: flex; gap: 160px; margin-top: 26px; } .cl-counts div { display: flex; flex-direction: column; align-items: center; }
    .cl-counts b { font-family: var(--o-din); font-size: 150px; font-weight: 700; line-height: 1; } .cl-counts span { font-size: 34px; font-weight: 800; letter-spacing: .14em; }
    .cl-add { margin-top: 26px; padding: 18px 110px; border-radius: 60px; background: #fff; color: #000; font-size: 44px; font-weight: 800; letter-spacing: .2em; cursor: pointer; }
    .cl-add.off { opacity: .25; pointer-events: none; }
    .cl-dl { margin-top: 14px; width: auto; padding: 0 40px; }
    .st-list .st-row.sub { font-size: 32px; height: 84px; padding-left: 60px; text-transform: none; }
    .cc-ov { position: absolute; inset: 0; z-index: 80; background: #000c; display: grid; place-items: center; }
    .cc-box { display: flex; flex-direction: column; align-items: center; gap: 22px; padding: 50px 70px; background: #1b1b22; border-radius: 18px; max-width: 1100px; text-align: center; font-size: 34px; letter-spacing: .04em; }
    .cc-box b { font-size: 44px; } .cc-box small { font-size: 26px; opacity: .7; }
    .cc-btns { display: flex; gap: 40px; } .cc-btns i { font-style: normal; padding: 14px 44px; border: 2px solid #fff; border-radius: 40px; cursor: pointer; }
    .cl-gate { position: absolute; left: 0; right: 0; top: 100px; text-align: center; font-size: 26px; line-height: 1.35; color: #ffd84a; letter-spacing: .02em; }
    .cl-gate + .cl-wrap, .cl-gate + .cl-gate + .cl-wrap { top: 200px; }
    .cl-msg { min-height: 90px; margin-top: 18px; font-size: 32px; letter-spacing: .06em; max-width: 1300px; } .cl-msg.err { color: #ff3b3b; }
    .cl-slots { display: flex; gap: 40px; margin-top: 6px; } .cl-slot { width: 230px; height: 150px; display: flex; justify-content: center; }
    .cl-card { width: 96px; height: 134px; margin: 0 -22px; border-radius: 8px; overflow: hidden; background: #333; box-shadow: 0 0 0 4px #555; display: flex; align-items: center; justify-content: center; font-size: 60px; }
    .cl-card img { width: 100%; height: 100%; object-fit: cover; } .cl-card.own { box-shadow: 0 0 0 4px #1ec8a0; }
    .cl-total { margin-top: 10px; font-size: 26px; letter-spacing: .14em; color: #888; }
    .wt-flow { position: absolute; left: 160px; right: 160px; top: 168px; text-align: center; font-size: 50px; font-weight: 800; letter-spacing: .06em; text-shadow: 0 0 18px #000, 0 0 6px #000; z-index: 5; pointer-events: none; }
    .wt-last { position: absolute; left: 0; right: 0; top: 262px; text-align: center; font-size: 34px; letter-spacing: .16em; color: #ddd; z-index: 5; pointer-events: none; }
    @keyframes wt-fade { 0%, var(--hold) { opacity: 1; } 100% { opacity: 0; } }
    .wt-hint { position: absolute; left: 0; right: 0; top: 322px; text-align: center; font-size: 30px; letter-spacing: .06em; color: #ccc; z-index: 5; pointer-events: none; }
    .wt-call { position: absolute; left: 50%; transform: translateX(-50%); top: 745px; padding: 16px 40px 20px; border-radius: 22px; background: #000c; box-shadow: 0 0 0 5px #fff, 0 0 40px #fff6; text-align: center; z-index: 6; animation: wt-pulse 1.2s ease-in-out infinite alternate; pointer-events: none; }
    .wt-call .lb { font-size: 34px; font-weight: 800; letter-spacing: .18em; margin-bottom: 12px; }
    .wt-call .row { display: flex; gap: 36px; justify-content: center; align-items: flex-end; }
    .wt-call .it { display: flex; flex-direction: column; align-items: center; gap: 8px; font-size: 24px; letter-spacing: .1em; }
    .wt-call .it i { width: 90px; height: 90px; background: #fff; -webkit-mask-size: contain; mask-size: contain; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat; -webkit-mask-position: center; mask-position: center; }
    .wt-call .it img { height: 90px; }
    .wt-modes { position: absolute; left: 0; right: 0; top: 330px; display: flex; flex-direction: column; align-items: center; z-index: 6; pointer-events: none; }
    .wt-modes .lb { font-size: 40px; font-weight: 800; letter-spacing: .2em; margin-bottom: 20px; text-shadow: 0 0 14px #000; }
    .wt-modes .row { display: flex; gap: 90px; padding: 30px 60px; border-radius: 30px; background: #000d; }
    .wt-modes .md { display: flex; flex-direction: column; align-items: center; gap: 14px; font-size: 34px; font-weight: 800; letter-spacing: .14em; opacity: .35; transition: opacity .3s, transform .3s; }
    .wt-modes .md.on { opacity: 1; transform: scale(1.12); }
    .wt-modes .md img { width: 240px; height: 240px; object-fit: contain; }
    .wt-pop { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 1100px; padding: 50px 60px; border-radius: 30px; background: #111; box-shadow: 0 0 0 4px #fff; text-align: center; }
    .wt-pop .hd { font-size: 56px; font-weight: 800; letter-spacing: .2em; } .wt-pop p { font-size: 38px; line-height: 1.4; margin: 30px 0 40px; }
    .wt-pop .bt { display: flex; gap: 40px; justify-content: center; } .wt-pop .bt span { padding: 18px 60px; border-radius: 50px; background: #fff; color: #000; font-size: 36px; font-weight: 800; letter-spacing: .14em; cursor: pointer; }
    .wt-pop .bt span:first-child { background: transparent; color: #fff; box-shadow: inset 0 0 0 4px #fff; }
    .wt-skip { position: absolute; right: 60px; bottom: 40px; padding: 14px 44px; border-radius: 40px; box-shadow: inset 0 0 0 4px #fff; font-size: 32px; font-weight: 800; letter-spacing: .16em; cursor: pointer; z-index: 7; background: #0008; }
    .o-slot.wt-lit { box-shadow: 0 0 0 8px var(--wt), 0 0 60px 10px var(--wt); border-radius: 18px; animation: wt-pulse .9s ease-in-out infinite alternate; }
    .wt-ring { box-shadow: 0 0 0 6px #fff, 0 0 40px 8px #fffa !important; border-radius: 14px; animation: wt-pulse .9s ease-in-out infinite alternate; }
    @keyframes wt-pulse { from { filter: brightness(1); } to { filter: brightness(1.6); } }
    .db-wrap { position: absolute; left: 0; right: 0; top: 170px; text-align: center; }
    .db-hint { font-size: 34px; letter-spacing: .16em; color: #aaa; }
    .db-big { margin-top: 30px; font-family: var(--o-din); } .db-big b { font-size: 190px; font-weight: 700; } .db-big span { font-size: 64px; }
    .db-lvl { font-size: 44px; letter-spacing: .12em; margin-top: 4px; }
    .db-types { display: flex; justify-content: center; gap: 46px; margin-top: 36px; }
    .db-types div { display: flex; flex-direction: column; align-items: center; gap: 8px; } .db-types img { height: 96px; } .db-types b { font-family: var(--o-din); font-size: 54px; }
    .db-status { margin-top: 30px; font-size: 52px; font-weight: 800; letter-spacing: .14em; }
    .db-dup { position: absolute; right: 120px; top: 120px; width: 260px; cursor: pointer; } .db-dup img { width: 260px; border-radius: 10px; box-shadow: 0 0 0 6px #ff3b3b; }
    .db-dup span { display: block; margin-top: 16px; font-size: 28px; font-weight: 800; letter-spacing: .1em; color: #ff3b3b; }
    .tv { position: absolute; left: 300px; top: 90px; width: 1320px; height: 880px; background: #1c1c1c; border: 4px solid #fff; border-radius: 8px; display: flex; flex-direction: column; }
    .tv .x { position: absolute; right: -34px; top: -34px; width: 70px; cursor: pointer; }
    .tv .hd { height: 100px; display: grid; place-items: center; font-size: 50px; letter-spacing: .14em; border-bottom: 2px solid #ffffff22; flex: none; }
    .tv .bd { flex: 1; overflow-y: auto; padding: 30px 50px; font-size: 30px; line-height: 1.45; letter-spacing: .02em; color: #ddd; } .tv .bd b { color: #fff; font-size: 34px; }
    .bdg { position: relative; flex: none; }
    .bdg .art { position: absolute; inset: 8%; background: center / cover no-repeat; -webkit-mask: url('/ui/badge_fill') center / contain no-repeat; mask: url('/ui/badge_fill') center / contain no-repeat; display: grid; place-items: center; }
    .bdg .art i { width: 55%; height: 55%; background: #fff; -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    .bdg .fr { position: absolute; inset: 0; background: #777; -webkit-mask: url('/ui/badge_frame') center / contain no-repeat; mask: url('/ui/badge_frame') center / contain no-repeat; }
    .bdg.on .fr { background: linear-gradient(135deg, #FFF100, #EB0C6D, #00BFF3, #50B048); }
    .bdg:not(.on) .art { filter: grayscale(1) brightness(.45); }
    .bd-decks { position: absolute; left: 60px; right: 60px; top: 140px; display: flex; gap: 14px; overflow-x: auto; scrollbar-width: none; }
    .bd-decks div { flex: none; width: 96px; text-align: center; cursor: pointer; opacity: .45; } .bd-decks div.on { opacity: 1; }
    .bd-decks i { display: block; width: 84px; height: 84px; margin: 0 auto; background: #fff; -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    .bd-decks small { font-size: 22px; letter-spacing: .08em; }
    .bd-grid { position: absolute; left: 90px; right: 90px; top: 300px; display: grid; grid-template-columns: 1fr 1fr; gap: 26px 60px; }
    .bd-cell { display: flex; align-items: center; gap: 26px; } .bd-cell b { display: block; font-size: 32px; letter-spacing: .1em; }
    .bd-cell span { display: block; font-size: 24px; color: #bbb; letter-spacing: .04em; margin-top: 6px; } .bd-cell em { font-style: normal; font-size: 22px; color: #FFC800; letter-spacing: .12em; }
    .bd-pop { position: absolute; left: 50%; bottom: 150px; transform: translateX(-50%); z-index: 70; display: flex; align-items: center; gap: 30px; padding: 24px 40px; background: #000d; border-radius: 20px; box-shadow: 0 0 0 4px #fff3; animation: bd-pop 6s ease forwards; pointer-events: none; }
    .bd-pop small { display: block; font-size: 22px; letter-spacing: .2em; color: #FFC800; } .bd-pop b { display: block; font-size: 52px; letter-spacing: .1em; } .bd-pop span { display: block; font-size: 26px; color: #ccc; max-width: 760px; }
    @keyframes bd-pop { 0% { opacity: 0; transform: translateX(-50%) translateY(40px); } 8%, 85% { opacity: 1; transform: translateX(-50%) translateY(0); } 100% { opacity: 0; } }
    .gd-list { position: absolute; left: 40px; top: 140px; bottom: 30px; width: 520px; overflow-y: auto; scrollbar-width: thin; }
    .gd-h { font-size: 30px; font-weight: 800; letter-spacing: .14em; color: #aaa; margin: 24px 0 10px; }
    .gd-i { font-size: 32px; letter-spacing: .06em; padding: 14px 18px; border-radius: 10px; cursor: pointer; } .gd-i.on { background: #ffffff1a; }
    .gd-view { position: absolute; left: 600px; right: 40px; top: 140px; bottom: 30px; display: flex; flex-direction: column; align-items: center; }
    .gd-imgs { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; gap: 30px; }
    .gd-imgs img { max-height: 470px; max-width: 100%; object-fit: contain; }
    .gd-txt { font-size: 34px; line-height: 1.4; letter-spacing: .03em; text-align: center; max-width: 1150px; } .gd-txt p { margin: 10px 0; }
    .gd-nav { display: flex; align-items: center; gap: 40px; margin-top: 16px; } .gd-nav span { font-size: 80px; cursor: pointer; line-height: 1; } .gd-nav span.off { opacity: .2; pointer-events: none; }
    .gd-nav .dots { display: flex; gap: 14px; } .gd-nav .dots i { width: 16px; height: 16px; border-radius: 50%; background: #555; } .gd-nav .dots i.on { background: #fff; }
    .hs { position: absolute; left: 400px; top: 110px; width: 1120px; height: 830px; box-sizing: border-box; padding: 6px; border-radius: 12px;
      background: linear-gradient(135deg, #FFF100, #EB0C6D 40%, #9b4dff 60%, #00BFF3 80%, #50B048); }
    .hs::before { content: ""; position: absolute; inset: 6px; background: #1c1c1c; border-radius: 8px; }
    .hs > * { position: relative; }
    .hs .x { position: absolute; right: -34px; top: -34px; width: 70px; cursor: pointer; z-index: 2; }
    .hs .hd { height: 110px; display: flex; align-items: center; justify-content: center; font-size: 56px; letter-spacing: .14em; border-bottom: 2px solid #ffffff22; }
    .hs .hd img { position: absolute; left: 34px; height: 56px; cursor: pointer; }
    .hs .ls { height: 700px; overflow-y: auto; padding: 0 40px; }
    .hs-row { display: grid; grid-template-columns: 130px 330px 1fr; align-items: center; height: 140px; border-bottom: 2px solid #ffffff22; }
    .hs-row .pl { font-family: var(--o-din); font-size: 56px; font-weight: 700; } .hs-row sup { font-size: .5em; }
    .hs-row b { font-family: var(--o-din); font-size: 96px; } .hs-row .nm { font-size: 42px; letter-spacing: .14em; display: flex; flex-direction: column; } .hs-row small { font-size: 28px; color: #bbb; }
    .mx-save:not(.can) { background: #6a6a6a; cursor: default; }
    .mx-msg { position: absolute; transform: translateX(-50%); z-index: 60; padding: 14px 26px; background: #fff; color: #000; border-radius: 10px; font-size: 30px; font-weight: 800; letter-spacing: .1em; white-space: nowrap; pointer-events: none; animation: mx-msg 1.6s ease forwards; }
    .mx-msg::before { content: ""; position: absolute; left: 50%; top: -12px; margin-left: -12px; border: 12px solid transparent; border-top: 0; border-bottom-color: #fff; }
    @keyframes mx-msg { 0% { opacity: 0; } 10%, 80% { opacity: 1; } 100% { opacity: 0; } }
    .mx-flash { position: absolute; inset: -3000px; z-index: 59; background: #fff; pointer-events: none; animation: mx-flash .6s ease-out forwards; }
    @keyframes mx-flash { from { opacity: 1; } to { opacity: 0; } }
    .mx-list { position: absolute; left: 160px; right: 120px; top: 150px; bottom: 30px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #fff3 transparent; }
    .mx-none { margin-top: 300px; text-align: center; font-size: 54px; letter-spacing: .16em; color: #888; }
    .mx-row { position: relative; height: 210px; border-bottom: 2px solid #ffffff1a; overflow: hidden; }
    .mx-slide { position: absolute; inset: 0; display: flex; align-items: center; gap: 36px; background: var(--om-bg, #020204); cursor: pointer; z-index: 1; transition: transform .22s cubic-bezier(.22,1,.36,1); touch-action: pan-y; }
    .mx-row.open .mx-slide { transform: translateX(-260px); }
    .mx-th { display: flex; gap: 8px; flex: none; }
    .mx-th img, .mx-th i { width: 172px; height: 172px; object-fit: cover; border-radius: 4px; display: block; }
    .mx-th i { box-sizing: border-box; border: 5px solid var(--c); box-shadow: 0 0 10px var(--c), inset 0 0 10px var(--c); }
    .mx-tx { display: flex; flex-direction: column; gap: 8px; min-width: 0; flex: 1; padding-right: 16px; }
    .mx-tx b { font-size: 46px; font-weight: 800; letter-spacing: .08em; line-height: 1.15; white-space: normal; word-break: normal; overflow-wrap: break-word; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .mx-tx span { font-size: 34px; letter-spacing: .09em; color: #9a9a9a; line-height: 1.22; white-space: normal; word-break: normal; overflow-wrap: break-word; }
    .mx-del { position: absolute; right: 0; top: 19px; width: 240px; height: 172px; background: #f00; border-radius: 10px; display: grid; place-items: center; font-size: 48px; font-weight: 800; letter-spacing: .1em; cursor: pointer; }
    .mx-name { width: 1100px; background: none; border: 0; outline: 0; color: #fff; font: inherit; letter-spacing: inherit; text-align: center; text-transform: uppercase; cursor: text; }
    .mx-name:focus { text-transform: none; border-bottom: 3px solid #fff8; }
    .mx-exp { display: grid; place-items: center; height: 54px; cursor: pointer; }
    .mx-exp svg { pointer-events: none; }
    .mx-exp.busy { animation: mx-busy 1s ease-in-out infinite; cursor: progress; }
    @keyframes mx-busy { 50% { opacity: .3; } }
    .mx-pop { position: absolute; left: 460px; top: 330px; width: 1000px; padding: 60px; box-sizing: border-box; background: #1c1c1c; border-radius: 24px; text-align: center; box-shadow: 0 0 0 3px #fff2; }
    .mx-pop p { margin: 0 0 60px; font-size: 44px; letter-spacing: .1em; line-height: 1.4; }
    .mx-pop div { display: flex; gap: 60px; justify-content: center; }
    .mx-pop span { min-width: 260px; padding: 26px 0; border-radius: 60px; border: 4px solid #fff; font-size: 42px; font-weight: 800; letter-spacing: .14em; cursor: pointer; }
    .mx-pop span:first-child { background: #fff; color: #000; }
  </style>`);
  window.__menu = null;
  let decksCache = null, decksAt = 0, mixesCache = null, mixesAt = 0, mixesSyncing = false, mixesAutoSyncAt = 0;
  // slide a row left to show its DELETE button (SnapshotListElement); a short tap still opens the mix
  function bindMixRows(root) {
    root.querySelectorAll('.mx-row').forEach(row => {
      if (row._bound || !row.querySelector('.mx-del')) return; row._bound = true;
      const sl = row.querySelector('.mx-slide'); let d = null;
      sl.onpointerdown = e => { d = { x0: e.clientX, off: row.classList.contains('open') ? -260 : 0, moved: false }; sl.setPointerCapture(e.pointerId); };
      sl.onpointermove = e => {
        if (!d) return; const scale = stage.getBoundingClientRect().width / 1920, dx = (e.clientX - d.x0) / scale;
        if (Math.abs(dx) > 12) d.moved = true;
        if (d.moved) { sl.style.transition = 'none'; sl.style.transform = `translateX(${Math.max(-260, Math.min(0, d.off + dx))}px)`; }
      };
      sl.onpointerup = sl.onpointercancel = e => {
        if (!d) return; const scale = stage.getBoundingClientRect().width / 1920, dx = (e.clientX - d.x0) / scale;
        sl.style.transition = ''; sl.style.transform = '';
        if (d.moved) { row.classList.toggle('open', d.off + dx < -130); sl._swallow = true; setTimeout(() => sl._swallow = false, 50); }
        d = null;
      };
    });
  }
  // the viewer (Menu_SnapshotViewer): name at the top (tap to rename your own), slots + VU, credits, timeline
  let mxConfirm = false;
  function mixView(state, m) {
    const x = m.mix || {};
    setHtml(layer('mv-base'), `<div class="o-dots"></div>`);
    const top = layer('mv-top');
    if (!top.contains(document.activeElement)) {
      setHtml(top, topbar(x.isDefault ? esc(x.name).toUpperCase() : `<input class="mx-name" value="${esc(x.name)}" maxlength="40" spellcheck="false" data-id="${x.id}">`,
        `<img data-a="mx-back" src="/ui/sys_back" alt="back" class="mn-top-ic">`,
        `${canUseVisualizer() ? `<span data-a="ss-open" class="mx-exp" title="Visualizer Screensaver"><svg viewBox="0 0 48 48" width="52" height="52" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="10" width="36" height="24" rx="5"/><path d="M16 40h16M16 24v-5M24 27V17M32 24v-7"/></svg></span>` : ''}<span data-a="mx-export" class="mx-exp" title="Export to Downloads/OpenMix (.wav + mix file)">${EXPORT_SVG}</span>${x.isDefault ? '' : `<img data-a="mx-trash" src="/ui/sys_delete" class="mn-top-ic" alt="delete">`}`));
      const inp = top.querySelector('.mx-name');
      if (inp) {
        const commit = () => { const v = inp.value.trim(); if (v && v !== x.name) post('/api/mixes/rename', { id: inp.dataset.id, name: v }).then(() => { mixesCache = null; }); else inp.value = x.name; };
        inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = x.name; inp.blur(); } };
        inp.onblur = commit;
      }
    }
    const mvSlots = layer('mv-slots');
    setHtml(mvSlots, `<div class="o-slots" style="top:387px">${slotsHtml(state)}</div>`);
    const mvVols = (state.mix && state.mix.volumes) || [];
    mvSlots.querySelectorAll('.o-slot').forEach((el, k) => {
      const c = state.pads[k]?.top;
      const isMuted = c && (mvVols[k] ?? 0.683) < 0.04;
      el.classList.toggle('sl-muted', !!isMuted);
      el.querySelectorAll('.sl-mtag').forEach(v => v.remove());
      if (isMuted) el.insertAdjacentHTML('beforeend', `<div class="sl-mtag">MUTED</div>`);
      el.style.cursor = c ? 'pointer' : '';
      el.onclick = c ? () => { haptic('tap'); fInfo = { card: c, slot: k }; uiSfx('card_inspect'); window.OrigUI.render(lastState); } : null;
    });
    renderCardInfoOverlay(state, { showRemap: false });
    setHtml(layer('f-ticker', 'f-ticker'), x.credit ? `<b>${esc(x.credit).toUpperCase()}</b>` : '');
    const bar = layer('f-bar', 'f-bar'); bar.style.height = '123px';
    setHtml(bar, `<div class="f-time" style="top:42px">${Array.from({ length: TB.loopBars || 0 }, (_, i) => `<i class="${i % 4 === 0 ? 'tall' : ''}"></i>`).join('')}</div>`);
    setHtml(layer('mv-pop'), mxConfirm ? `<div class="pz"><div class="dim" data-a="mx-no"></div><div class="mx-pop"><p>${LU('Snapshot_DeleteConfirm', 'Remove this mix?')}</p>
        <div><span data-a="mx-yes">YES</span><span data-a="mx-no">NO</span></div></div></div>` : '');
  }
  // SnapshotButton feedback: Snapshot_Captured / Snapshot_NotEnoughCards under the button, white snapshot_flash on success
  // export glyph (white, like the original's top-bar icons): arrow down into a tray
  const EXPORT_SVG = `<svg viewBox="0 0 48 48" width="54" height="54" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"><path d="M24 6v24M14 21l10 10 10-10"/><path d="M8 30v10h32V30"/></svg>`;
  // Wi-Fi glyph for the "connect a phone" button (currentColor: white on the dark top bars, black in the round o-icon)
  const WIFI_SVG = `<svg viewBox="0 0 48 48" width="54" height="54" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7 20Q24 2 41 20"/><path d="M14 27Q24 14 34 27"/><path d="M20 33Q24 27 28 33"/><circle cx="24" cy="38.5" r="2" fill="currentColor" stroke="none"/></svg>`;
  function mixSaved(ok, text, btn, flash = true) {
    haptic(ok ? 'double' : 'error');
    if (ok && flash) { const f = document.createElement('div'); f.className = 'mx-flash'; stage.appendChild(f); setTimeout(() => f.remove(), 700); mixesCache = null; }
    const r = btn.getBoundingClientRect(), sr = stage.getBoundingClientRect(), sc = sr.width / 1920;
    const t = document.createElement('div'); t.className = 'mx-msg'; t.textContent = text.toUpperCase();
    t.style.left = ((r.left + r.width / 2 - sr.left) / sc) + 'px'; t.style.top = ((r.bottom - sr.top) / sc + 16) + 'px';
    stage.appendChild(t); setTimeout(() => t.remove(), 1600);
  }
  const CLASSIC_MODE_IDS = new Set(['clash', 'party', 'lanes', 'freestyle']);
  const MODE_LIST = [
    { id: 'clash', icon: 'sys_clash', label: 'CLASH', count: '2-4' },
    { id: 'party', icon: 'sys_party', label: 'PARTY', count: '1-5' },
    { id: 'lanes', icon: 'icon_lanes', label: 'PUZZLE', count: '1' },
    { id: 'freestyle', icon: 'sys_studio', label: 'FREESTYLE', count: null },
  ];
  function isClassicDropMixMode() {
    return !!(settingsCache && settingsCache.classicDropMixMode);
  }
  function visibleModes() {
    if (isClassicDropMixMode()) return MODE_LIST.filter(x => CLASSIC_MODE_IDS.has(x.id));
    return [...MODE_LIST, { id: 'doubleboard', icon: 'sys_studio', label: 'DOUBLE BOARD', count: '2 BOARDS' }];
  }
  let dbPairTimer = null;
  function closeDoubleBoardPairingPrompt() {
    if (dbPairTimer) { clearInterval(dbPairTimer); dbPairTimer = null; }
    const ex = document.getElementById('dbp-layer');
    if (ex) ex.remove();
  }
  function leaveDoubleBoardIfActive() {
    closeDoubleBoardPairingPrompt();
    if (lastState && lastState.mode && lastState.mode.id === 'doubleboard') {
      if (settingsCache) { settingsCache.dualBoardMode = false; settingsCache.board2Connected = false; }
      post('/api/mode', { mode: 'freestyle' }).catch(() => {});
    }
  }
  function openDoubleBoardPairingPrompt() {
    closeDoubleBoardPairingPrompt();
    if (!document.getElementById('dbp-style')) {
      const s = document.createElement('style'); s.id = 'dbp-style';
      s.textContent = `#dbp-layer{position:fixed;inset:0;z-index:9650;background:rgba(4,6,14,.88);backdrop-filter:blur(10px);display:grid;place-items:center;font-family:var(--o-avenir,sans-serif);color:#fff;padding:18px;box-sizing:border-box}
        #dbp-layer .dbp-box{width:min(560px,95vw);background:#0f1220;border:2px solid #00E5FF66;border-radius:24px;padding:26px 24px;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;text-align:center;gap:14px;box-shadow:0 28px 80px #000f,0 0 42px rgba(0,229,255,.18);animation:dc-in .32s cubic-bezier(.16,1,.3,1) both}
        #dbp-layer .dbp-step{padding:5px 14px;border-radius:99px;background:#00E5FF22;border:1px solid #00E5FF66;color:#8CF4FF;font:900 11px/1 inherit;letter-spacing:.16em}
        #dbp-layer .dbp-step.done{background:#39FF9E26;border-color:#39FF9E88;color:#8FFFC8}
        #dbp-layer h2{margin:0;font-size:24px;letter-spacing:.14em;font-weight:900}
        #dbp-layer .dbp-sub{font-size:13.5px;color:#b8c2dc;line-height:1.45;max-width:430px}
        #dbp-layer .dbp-boards{display:flex;align-items:center;justify-content:center;gap:16px;width:100%;margin:4px 0}
        #dbp-layer .dbp-card{flex:1;max-width:210px;padding:14px 12px;border-radius:16px;background:#161a2e;border:2px solid #ffffff1c;display:flex;flex-direction:column;align-items:center;gap:6px;transition:all .25s ease}
        #dbp-layer .dbp-card.active{border-color:#00E5FF;box-shadow:0 0 24px rgba(0,229,255,.28);background:#162238}
        #dbp-layer .dbp-card.ok{border-color:#39FF9E;box-shadow:0 0 24px rgba(57,255,158,.24);background:#11261f}
        #dbp-layer .dbp-dot{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;font-size:20px;font-weight:900;background:#ffffff12;border:2px solid #ffffff33}
        #dbp-layer .dbp-card.active .dbp-dot{border-color:#00E5FF;background:#00E5FF24;color:#8CF4FF;animation:dbp-pulse 1.3s ease-in-out infinite}
        #dbp-layer .dbp-card.ok .dbp-dot{border-color:#39FF9E;background:#39FF9E30;color:#8FFFC8}
        @keyframes dbp-pulse{0%,100%{transform:scale(1);box-shadow:0 0 0 0 rgba(0,229,255,.45)}50%{transform:scale(1.07);box-shadow:0 0 0 12px rgba(0,229,255,0)}}
        #dbp-layer .dbp-lbl{font:900 12px/1.1 inherit;letter-spacing:.12em}
        #dbp-layer .dbp-st{font:700 10.5px/1.2 inherit;letter-spacing:.08em;color:#93a0be}
        #dbp-layer .dbp-card.ok .dbp-st{color:#8FFFC8}
        #dbp-layer .dbp-card.active .dbp-st{color:#8CF4FF}
        #dbp-layer .dbp-ft{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;width:100%;margin-top:4px}
        #dbp-layer .dbp-btn{padding:11px 18px;border-radius:99px;border:1px solid #ffffff33;background:#1b2033;color:#fff;font:900 11.5px/1 inherit;letter-spacing:.11em;cursor:pointer}
        #dbp-layer .dbp-btn.pri{background:#00E5FF;color:#041018;border-color:#00E5FF}
        #dbp-layer .dbp-btn.ok{background:#39FF9E;color:#04140d;border-color:#39FF9E}
        #dbp-layer .dbp-btn.exit{background:#2a141c;border-color:#ff557766;color:#ff99ad}`;
      document.head.appendChild(s);
    }
    const el = document.createElement('div'); el.id = 'dbp-layer';
    document.body.appendChild(el);
    let wasB1 = false, finished = false;
    const renderPrompt = (diag) => {
      const b1 = (diag && diag.board1) || {};
      const b2 = (diag && diag.board2) || {};
      const c1 = !!b1.connected;
      const c2 = !!b2.connected;
      if (settingsCache) settingsCache.board2Connected = c2;
      if (c1 && !wasB1) {
        wasB1 = true;
        haptic('double');
        uiSfx('button_select');
        if (!c2) showToast('FIRST BOARD PAIRED — NOW PAIR SECOND BOARD!');
      }
      if (c1 && c2 && !finished) {
        finished = true;
        haptic('heavy');
        uiSfx('button_select');
        showToast('BOTH BOARDS PAIRED! 🎛️');
        setTimeout(() => { closeDoubleBoardPairingPrompt(); if (lastState) window.OrigUI.render(lastState); }, 1300);
      }
      const stepLabel = (c1 && c2) ? 'ALL SET · 2 BOARDS LIVE' : (c1 ? 'STEP 2 OF 2' : 'STEP 1 OF 2');
      const title = (c1 && c2) ? 'BOTH BOARDS PAIRED!' : (c1 ? 'PAIR SECOND BOARD' : 'PAIR FIRST BOARD');
      const sub = (c1 && c2)
        ? 'Both physical DropMix boards are connected and ready. Drop cards on either board to mix live!'
        : (c1
          ? 'First board connected! Now turn on your second DropMix board and press its DropMix button to pair.'
          : 'Turn on your first DropMix board and press its DropMix button to connect.');
      el.innerHTML = `<div class="dbp-box">
        <div class="dbp-step${c1 && c2 ? ' done' : ''}">${stepLabel}</div>
        <h2>${title}</h2>
        <div class="dbp-sub">${sub}</div>
        <div class="dbp-boards">
          <div class="dbp-card ${c1 ? 'ok' : 'active'}">
            <div class="dbp-dot">${c1 ? '✓' : '1'}</div>
            <div class="dbp-lbl">BOARD 1</div>
            <div class="dbp-st">${c1 ? esc((b1.name || 'CONNECTED') + (b1.battery >= 0 ? ` · ${b1.battery}%` : '')) : esc((b1.state || 'SCANNING…').toUpperCase())}</div>
          </div>
          <div class="dbp-card ${c2 ? 'ok' : (c1 ? 'active' : '')}">
            <div class="dbp-dot">${c2 ? '✓' : '2'}</div>
            <div class="dbp-lbl">BOARD 2</div>
            <div class="dbp-st">${c2 ? esc((b2.name || 'CONNECTED') + (b2.battery >= 0 ? ` · ${b2.battery}%` : '')) : (c1 ? esc((b2.state || 'SCANNING…').toUpperCase()) : 'WAITING FOR BOARD 1')}</div>
          </div>
        </div>
        <div class="dbp-ft">
          ${!(c1 && c2) ? `<button class="dbp-btn pri" id="dbp-retry">🔄 RETRY SCAN</button>` : `<button class="dbp-btn ok" id="dbp-go">START MIXING</button>`}
          ${c1 && !c2 ? `<button class="dbp-btn" id="dbp-skip">PLAY WITH 1 BOARD</button>` : ''}
          ${!(c1 && c2) ? `<button class="dbp-btn exit" id="dbp-exit">← EXIT MODE</button>` : ''}
        </div>
      </div>`;
      const retryBtn = el.querySelector('#dbp-retry');
      if (retryBtn) retryBtn.onclick = () => { haptic('tap'); post('/api/board/wake', {}).catch(() => {}); showToast('SCANNING FOR DROPMIX BOARDS…'); };
      const skipBtn = el.querySelector('#dbp-skip');
      if (skipBtn) skipBtn.onclick = () => { haptic('tap'); closeDoubleBoardPairingPrompt(); if (lastState) window.OrigUI.render(lastState); };
      const goBtn = el.querySelector('#dbp-go');
      if (goBtn) goBtn.onclick = () => { haptic('tap'); closeDoubleBoardPairingPrompt(); if (lastState) window.OrigUI.render(lastState); };
      const exitBtn = el.querySelector('#dbp-exit');
      if (exitBtn) exitBtn.onclick = () => {
        haptic('tap');
        leaveDoubleBoardIfActive();
        window.__menu = 'play';
        if (lastState) window.OrigUI.render(lastState);
      };
    };
    const poll = () => {
      if (!document.getElementById('dbp-layer')) { closeDoubleBoardPairingPrompt(); return; }
      fetch('/api/board/diagnostics').then(r => r.json()).then(renderPrompt).catch(() => {});
    };
    renderPrompt(null);
    poll();
    dbPairTimer = setInterval(poll, 650);
  }
  function tvAudioPillHtml() {
    if (!settingsCache || !settingsCache.tvCompanionConnected || !settingsCache.tvCompanionReady) return '';
    return `<span data-a="st-tvaudio" class="tv-aud-pill${settingsCache.tvAudioOutput ? ' on' : ''}" title="Switch audio seamlessly between Phone and Google TV">${settingsCache.tvAudioOutput ? '📺 TV AUDIO' : '📱 PHONE AUDIO'}</span>`;
  }
  function topbar(title, left, right) {
    // One-tap TV Audio switch pill appears automatically whenever Google TV is connected in Companion Mode!
    const tvPill = tvAudioPillHtml();
    // the ? on the right of every top bar opens "Connect a phone" (address + port + QR)
    const connect = `<span data-a="connect" class="cn-ic" title="Connect a phone" aria-label="Connect a phone">${WIFI_SVG}</span>`;
    return `<div class="o-topbar">${left ? `<div class="l">${left}</div>` : ''}${title}<div class="r">${tvPill + (right || '') + connect}</div></div>`;
  }
  const backBtn = to => `<img data-a="mn-go" data-to="${to}" src="/ui/sys_back" alt="back" class="mn-top-ic">`;
  function menuSlots(state) { return `<div class="mn-slots"><div class="o-slots" style="top:calc(1012px + var(--pad-y, 0px))">${slotsHtml(state)}</div></div>`; }

  // ---- Pause popup and Settings ----
  document.head.insertAdjacentHTML('beforeend', `<style>
    .pz { position: absolute; inset: 0; z-index: 50; }
    .pz .dim { position: absolute; inset: -3000px; background: #000000c9; }
    .pz .frame { position: absolute; left: 123px; right: 123px; top: 123px; bottom: 123px; border-radius: 30px; background: #fff; }
    .pz .bg { position: absolute; left: 129px; right: 129px; top: 129px; bottom: 129px; border-radius: 26px; background: #1a1a1a; }
    .pz h1 { position: absolute; left: 0; right: 0; top: 186px; margin: 0; text-align: center; font-size: 54px; font-weight: 400; letter-spacing: .2em; }
    .pz .b { position: absolute; top: 327px; width: 378px; height: 378px; cursor: pointer; }
    .pz .b i { position: absolute; inset: 0; background: #fff; -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    .pz .b span { position: absolute; left: -60px; right: -60px; top: 440px; text-align: center; font-size: 54px; letter-spacing: .16em; white-space: nowrap; }
    .pz .b.dim2 { opacity: .35; cursor: default; }
    .pz .x { position: absolute; left: 1755px; top: 93px; width: 72px; height: 72px; border-radius: 50%; background: #fff; display: grid; place-items: center; cursor: pointer; }
    .pz .x img { width: 54px; filter: brightness(0); }
    .st-list { position: absolute; left: 90px; right: 90px; top: 132px; bottom: 20px; overflow: hidden; display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr auto auto; column-gap: 78px; row-gap: 10px; align-content: stretch; }
    .st-col { display: flex; flex-direction: column; gap: 4px; min-width: 0; overflow: hidden; }
    .st-pager { grid-column: 1 / -1; display: flex; align-items: center; justify-content: center; gap: 20px; padding: 6px 0 2px; }
    .st-pg-btn { padding: 12px 28px; border-radius: 999px; border: 2px solid #ffffff40; background: rgba(255,255,255,.08); color: #fff; font: 900 26px/1 inherit; letter-spacing: .12em; cursor: pointer; transition: transform .12s, background .15s, border-color .15s; }
    .st-pg-btn:active { transform: scale(.94); }
    .st-pg-btn.dis { opacity: .28; pointer-events: none; }
    .st-pg-dots { display: flex; align-items: center; gap: 14px; }
    .st-pg-dot { width: 16px; height: 16px; border-radius: 50%; background: #ffffff36; cursor: pointer; transition: transform .18s, background .18s, width .18s; }
    .st-pg-dot.on { width: 40px; border-radius: 999px; background: #00E5FF; box-shadow: 0 0 16px #00E5FF99; }
    .st-pg-lbl { font: 900 24px/1 var(--o-din,inherit); letter-spacing: .14em; color: #b8c2dc; min-width: 110px; text-align: center; }
    .st-foot { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; gap: 24px; padding-top: 10px; border-top: 2px solid #ffffff1c; }
    .st-links { display: flex; gap: 16px; flex-wrap: wrap; }
    .st-links span { padding: 12px 24px; border-radius: 99px; border: 2px solid #ffffff38; background: #0e0e14; font-size: 24px; font-weight: 700; letter-spacing: .12em; cursor: pointer; }
    .tv-aud-pill { display: inline-flex; align-items: center; gap: 8px; padding: 10px 22px; margin: 0 12px; border-radius: 99px; border: 2px solid #ffffff55; background: rgba(14, 16, 26, 0.9); color: #e2e8f8; font-size: 24px; font-weight: 900; letter-spacing: .12em; cursor: pointer; white-space: nowrap; }
    .tv-aud-pill.on { border-color: #24e5ff; background: rgba(36, 229, 255, 0.24); color: #ffffff; }
    .st-list::-webkit-scrollbar { display: none; }
    .st-row { position: relative; min-height: 86px; padding: 5px 0; display: flex; align-items: center; justify-content: space-between; gap: 18px; border-bottom: 2px solid #ffffff28; font-size: 35px; letter-spacing: .1em; box-sizing: border-box; }
    .st-row.off { opacity: .35; }
    .st-row.link { cursor: pointer; }
    .st-row .rt { flex: none; display: flex; align-items: center; gap: 16px; font-size: 30px; color: #e2e2ee; max-width: 58%; white-space: nowrap; }
    .st-row .ck { width: 72px; height: 72px; border-radius: 50%; background: #fff; }
    .st-sl { position: relative; width: 320px; max-width: 100%; height: 86px; padding: 0 24px; box-sizing: border-box; cursor: pointer; touch-action: none; }
    .st-sl-in { position: relative; width: 100%; height: 100%; pointer-events: none; }
    .st-sl .tr { position: absolute; left: 0; right: 0; top: 40px; height: 6px; border-radius: 3px; background: #3e3e48; }
    .st-sl .fl { position: absolute; left: 0; top: 40px; height: 6px; border-radius: 3px; background: #fff; }
    .st-sl .hd { position: absolute; top: 21px; width: 44px; height: 44px; margin-left: -22px; border-radius: 50%; background: #fff; box-shadow: 0 0 16px #000a; }
    .st-ver { padding: 0; font-size: 22px; letter-spacing: .1em; color: #888; text-align: right; }
    .o-icon.f-rec-on { background: #FF2D55 !important; border-color: #fff !important; box-shadow: 0 0 22px #FF2D55 !important; animation: om-rec-pulse 1.1s ease-in-out infinite; }
    .f-rec-pill { display: inline-flex; align-items: center; gap: 9px; padding: 7px 15px; border-radius: 999px; background: rgba(255,45,85,.22); border: 2px solid #FF2D55; color: #fff; font: 900 20px/1 var(--o-din,sans-serif); letter-spacing: .1em; cursor: pointer; margin-left: 6px; white-space: nowrap; box-shadow: 0 0 18px rgba(255,45,85,.45); }
    .f-rec-pill i { width: 12px; height: 12px; border-radius: 50%; background: #FF2D55; box-shadow: 0 0 10px #FF2D55; animation: om-rec-pulse 1s ease-in-out infinite; }
    .adj-top-pill { display: inline-flex; align-items: center; gap: 7px; padding: 7px 15px; border-radius: 999px; background: rgba(10,16,30,.78); border: 2px solid rgba(0,229,255,.55); color: #8beeff; font: 900 20px/1 var(--o-din,sans-serif); letter-spacing: .09em; cursor: pointer; margin-left: 6px; white-space: nowrap; }
    .adj-top-pill.on { background: linear-gradient(120deg,rgba(0,229,255,.94),rgba(57,255,158,.94)); border-color: #fff; color: #040914; box-shadow: 0 0 22px rgba(0,229,255,.65); }
    @keyframes om-rec-pulse { 0%,100% { opacity: 1; transform: scale(1); } 50% { opacity: .65; transform: scale(.94); } }
    @media (max-height: 540px) {
      #upd-layer,#drpc-layer,#us-layer,#bg-layer,#ic-layer,#cb-layer,#cm-layer { padding: 8px !important; box-sizing: border-box; }
      #upd-layer>div,#drpc-layer>div,#us-layer .us-box,#bg-layer .bg-box,#ic-layer .ic-box,#cb-layer .cb-box,#cm-layer .cm-box { max-height: 94vh !important; overflow-y: auto !important; padding: 11px 14px !important; gap: 8px !important; border-radius: 15px !important; box-sizing: border-box; }
      #us-layer .us-grid { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 8px !important; }
      #us-layer .us-pv { height: 58px !important; }
      #us-layer .us-card { padding: 7px !important; gap: 5px !important; }
      #us-layer .us-desc { font-size: 9.5px !important; line-height: 1.25 !important; }
      #cb-layer .cb-stage { height: 126px !important; padding: 6px 8px !important; }
      #cb-layer .cb-vu { height: 18px !important; }
      #cb-layer .cb-chip { padding: 6px 6px !important; font-size: 10px !important; }
      #cb-layer .cb-sl-row { padding: 6px 10px !important; gap: 2px !important; }
      #cb-layer .cb-sl-row input[type=range] { height: 22px !important; }
      #ic-layer .ic-grid { grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)) !important; gap: 8px !important; }
      #ic-layer .ic-tile { padding: 7px 5px !important; gap: 5px !important; }
      #ic-layer .ic-tile img { width: 52px !important; height: 52px !important; border-radius: 13px !important; }
      #ic-layer .ic-tile span { font-size: 9.5px !important; }
      #bg-layer .bg-m3,#bg-layer .bg-pick { padding: 8px 10px !important; }
      #bg-layer .bg-chip { padding: 6px 8px !important; font-size: 10px !important; }
      #cs-layer .cs-hd { padding: 7px 12px !important; gap: 8px !important; }
      #cs-layer .cs-hd input { padding: 7px 10px !important; font-size: 13px !important; }
      #cs-layer .cs-hd button { padding: 7px 14px !important; font-size: 11px !important; }
      #cs-layer .cs-meta { padding: 5px 12px !important; font-size: 10.5px !important; }
      #cs-layer .cs-grid { grid-template-columns: repeat(auto-fill, minmax(108px, 1fr)) !important; gap: 8px !important; padding: 6px 12px 14px !important; }
      #rm-layer .rm-hd { padding: 6px 10px !important; }
      #rm-layer .rm-hd b { font-size: 13px !important; }
      #rm-layer .rm-btn { padding: 6px 10px !important; font-size: 10px !important; }
      #rm-layer .rm-body { grid-template-columns: minmax(180px, 36vw) 1fr !important; gap: 8px !important; padding: 8px !important; }
      #rm-layer .rm-left,#rm-layer .rm-right { padding: 8px 10px !important; }
      body:not(.fold-tall) #dk-zoom { padding: 8px !important; }
      body:not(.fold-tall) #dk-zoom .dz-wrap { max-width: calc(100vw - 92px) !important; max-height: 94vh !important; padding: 12px 14px !important; gap: 14px !important; border-radius: 14px !important; }
      body:not(.fold-tall) #dk-zoom .dz-art { width: min(74vh, 34vw, 240px) !important; }
      body:not(.fold-tall) #dk-zoom .dz-info { max-height: 82vh !important; gap: 6px !important; }
      body:not(.fold-tall) #dk-zoom .dz-info h2 { font-size: clamp(16px, 2.6vw, 22px) !important; padding-right: 40px !important; }
      body:not(.fold-tall) #dk-zoom .dz-info h3 { font-size: clamp(12px, 1.8vw, 15px) !important; }
      body:not(.fold-tall) #dk-zoom .dz-row { font-size: 12px !important; }
      body:not(.fold-tall) #dk-zoom .dz-x { top: 8px !important; right: 8px !important; width: 34px !important; height: 34px !important; font-size: 16px !important; }
      body:not(.fold-tall) #dk-zoom .dz-nav { width: 36px !important; height: 54px !important; font-size: 26px !important; }
      body:not(.fold-tall) #dk-zoom .dz-prev { left: 6px !important; }
      body:not(.fold-tall) #dk-zoom .dz-next { right: 6px !important; }
      body:not(.fold-tall) #dk-zoom .dz-stem { padding: 7px 8px !important; gap: 3px !important; }
    }
  </style>`);
  // Apply cached UI Style immediately on boot (Original + Material 3 only)
  const UI_THEMES = [
    { id: 'classic', name: 'CLASSIC DROPMIX', badge: 'DEFAULT',    accent: '#FFFFFF', desc: 'Original DropMix matte black-dot aesthetic, sharp cards & trapezoid VU bars.' },
    { id: 'm3',      name: 'MATERIAL 3',      badge: 'EXPRESSIVE', accent: '#D0BCFF', desc: 'Google Material 3 Expressive: live wallpaper colors, M3 shapes & spring physics.' },
  ];
  function applyUiStyleTheme(st) {
    const raw = (st && st.uiStyle) || 'classic';
    const valid = raw === 'm3' ? 'm3' : 'classic';
    document.body.classList.toggle('ui-m3', valid === 'm3');
    document.body.classList.remove('ui-neo', 'ui-hyper', 'ui-solar', 'ui-vapor', 'ui-x');
    try { localStorage.setItem('om-ui-style', valid); } catch {}
  }
  function uiStyleLabel(st) {
    const raw = (st && st.uiStyle) || 'classic';
    return raw === 'm3' ? 'MATERIAL 3' : 'CLASSIC DROPMIX';
  }
  try {
    const bootUi = localStorage.getItem('om-ui-style') || 'classic';
    applyUiStyleTheme({ uiStyle: bootUi });
  } catch { applyUiStyleTheme({ uiStyle: 'classic' }); }
  let pauseOpen = false;
  // Auto-detect when Google TV connects/disconnects in Companion Mode so the TV Audio switch appears live
  setInterval(() => {
    fetch('/api/settings').then(r => r.json()).then(d => {
      if (!d) return;
      const prev = settingsCache;
      const changed = !prev
        || prev.tvCompanionConnected !== d.tvCompanionConnected
        || prev.tvCompanionReady !== d.tvCompanionReady
        || prev.tvAudioOutput !== d.tvAudioOutput
        || prev.classicDropMixMode !== d.classicDropMixMode
        || prev.uiStyle !== d.uiStyle;
      settingsCache = d;
      applyUiStyleTheme(d);
      if (changed && lastState) window.OrigUI.render(lastState);
    }).catch(() => {});
  }, 2500);
  function pauseHtml() {
    const curId = (lastState.mode || {}).id || '';
    const qm = visibleModes().map(x => `<span class="pz-m${x.id === curId ? ' on' : ''}" data-a="pz-mode" data-mode="${x.id}">${x.label}</span>`).join('');
    return `<div class="pz"><div class="dim" data-a="pz-close"></div><div class="frame"></div><div class="bg"></div><h1>PAUSED</h1>
      <div class="b" data-a="pz-menu" style="left:291px;top:290px"><i style="-webkit-mask-image:url('/ui/sys_home');mask-image:url('/ui/sys_home')"></i><span>${LU('Menu_MainMenu', 'MENU')}</span></div>
      <div class="b" data-a="pz-restart" style="left:771px;top:290px"><i style="-webkit-mask-image:url('/ui/sys_restart_game');mask-image:url('/ui/sys_restart_game')"></i><span>RESTART</span></div>
      <div class="b" data-a="pz-guide" style="left:1251px;top:290px"><i style="-webkit-mask-image:url('/ui/sys_text_guide');mask-image:url('/ui/sys_text_guide')"></i><span>GUIDE</span></div>
      <div class="pz-modes">${qm}</div>
      <div class="x" data-a="pz-close"><img src="/ui/sys_close" alt="close"></div></div>`;
  }
  // ---- card content (as the original's Settings → Menu_Settings_CardCache): downloads are opt-in ----
  let ccInfo = null, ccAt = 0, ccPrompted = null;
  function ccDetails() {
    if (Date.now() - ccAt > 3000) { ccAt = Date.now(); fetch('/api/cardcontent').then(r => r.json()).then(d => { ccInfo = d; window.OrigUI.render(lastState); }).catch(() => {}); }
    return ccInfo || { owned: 0, downloaded: 0, storedMB: 0 };
  }
  function cardContentRows() {
    locLoad(); const d = ccDetails();
    const arrow = `<img src="/ui/sys_back" style="height:44px;transform:scaleX(-1)">`;
    return `<div class="st-row">${esc(clText('Menu_Settings_CardCache', 'Card art and music').toUpperCase())}</div>
        <div class="st-row sub">${esc(clText('Menu_Settings_CardCacheSize', 'On disk: {0} MB').replace('{0}', d.storedMB))}</div>
        <div class="st-row sub">${esc(clText('Menu_Settings_CardCacheDownloaded', 'Ready: {0} of {1} cards').replace('{0}', d.downloaded).replace('{1}', d.owned))}</div>
        <div class="st-row link sub${d.owned > d.downloaded ? '' : ' off'}" data-a="cc-dl">${esc(clText('Menu_Settings_CardCacheDownloadCollection', 'Get my cards'))}<div class="rt">${arrow}</div></div>
        <div class="st-row link sub${d.storedMB > 0 ? '' : ' off'}" data-a="cc-del">${esc(clText('Menu_Settings_CardCacheDeleteAll', 'Remove card art and music'))}<div class="rt">${arrow}</div></div>`;
  }
  // the download size prompt, progress overlay and errors, driven by state.gate.cards
  function cardContentFx(state) {
    const c = (state.gate && state.gate.cards) || {};
    if (c.state === 'confirm' && ccPrompted !== c.sizeMB) {
      ccPrompted = c.sizeMB; locLoad();
      confirmBox(clText('Menu_Settings_CardCacheDownloadCollectionConfirm', 'Fetch art and music for your cards ({0} MB)?').replace('{0}', c.sizeMB),
        () => post('/api/cardcontent/confirm', {}));
      const no = document.querySelectorAll('#cf-layer [data-a="cf-no"]'); no.forEach(n => n.addEventListener('click', () => post('/api/cardcontent/cancel', {})));
    }
    if (c.state !== 'confirm') ccPrompted = null;
    if (c.state === 'downloading' || c.state === 'estimating')
      return `<div class="cc-ov" data-a="cc-cancel"><div class="cc-box"><b>${esc(clText('CardCacheOverlay_DownloadingCards', 'Fetching card files…'))}</b>
        ${c.state === 'downloading' && c.totalMB > 0 ? `<span>${esc(clText('CardCacheOverlay_DownloadProgress', '{0}/{1} MB').replace('{0}', c.doneMB).replace('{1}', c.totalMB))}</span>` : ''}
        <small>${esc(clText('CardCacheOverlay_TapToCancel', 'Tap to stop'))}</small></div></div>`;
    if (c.state === 'error')
      return `<div class="cc-ov"><div class="cc-box"><span>${esc(clText(c.error, 'The card files could not be fetched.'))}</span>
        <div class="cc-btns"><i data-a="cc-dl">${esc(clText('CardCacheError_Retry', 'Retry'))}</i><i data-a="cc-cancel">OK</i></div></div></div>`;
    return '';
  }
  function applyCardBoxTheme(st) {
    if (!st) return;
    const sc = Math.max(0.78, Math.min(1.12, Number(st.cardBoxScale) || 1.0));
    const h = Math.max(250, Math.min(520, Math.round(Number(st.cardBoxHeight) || 333)));
    const w = Math.round(333 * sc);
    const stripW = Math.min(1896, Math.max(w * 5 + 48, Math.round(1794 * sc)));
    document.documentElement.style.setProperty('--cb-w', w + 'px');
    document.documentElement.style.setProperty('--cb-h', h + 'px');
    document.documentElement.style.setProperty('--cb-strip-w', stripW + 'px');
  }
  function cardBoxLabel(st) {
    const sc = Number(st?.cardBoxScale) || 1.0, h = Math.round(Number(st?.cardBoxHeight) || 333);
    if (Math.abs(sc - 1.0) < 0.02 && Math.abs(h - 333) <= 4) return 'DEFAULT';
    if (Math.abs(sc - 1.0) < 0.02 && Math.abs(h - 455) <= 6) return 'TALL';
    if (Math.abs(sc - 1.1) < 0.02 && Math.abs(h - 366) <= 6) return 'LARGE';
    if (Math.abs(sc - 0.88) < 0.02 && Math.abs(h - 294) <= 6) return 'COMPACT';
    return `${Math.round(333 * sc)}×${h}`;
  }
  function applyBgTheme(st) {
    if (!st) return;
    const bg = (st.bgUseM3 && st.m3Color) ? st.m3Color : (st.bgColor || '#000000');
    const hex = /^#[0-9a-f]{6}$/i.test(bg) ? bg : '#000000';
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    const bar = `rgb(${Math.min(255, Math.round(r * 0.72 + 10))},${Math.min(255, Math.round(g * 0.72 + 10))},${Math.min(255, Math.round(b * 0.72 + 14))})`;
    document.documentElement.style.setProperty('--om-bg', hex);
    document.documentElement.style.setProperty('--om-bar', bar);
    if (st.m3Palette) {
      const p = st.m3Palette, rt = document.documentElement.style;
      const setV = (k, v) => { if (v) rt.setProperty(k, v); };
      setV('--m3-surf', p.surface); setV('--m3-surf-low', p.surfaceLow);
      setV('--m3-surf-c', p.surfaceContainer); setV('--m3-surf-hi', p.surfaceHigh);
      setV('--m3-surf-top', p.surfaceHighest); setV('--m3-pri', p.primary);
      setV('--m3-on-pri', p.onPrimary); setV('--m3-pri-c', p.primaryContainer);
      setV('--m3-on-pri-c', p.onPrimaryContainer); setV('--m3-sec', p.secondary);
      setV('--m3-sec-c', p.secondaryContainer); setV('--m3-ter', p.tertiary);
      setV('--m3-ter-c', p.tertiaryContainer); setV('--m3-on-surf', p.onSurface);
      setV('--m3-on-var', p.onSurfaceVariant); setV('--m3-out', p.outline);
    }
    applyCardBoxTheme(st);
    applyUiStyleTheme(st);
    syncNativeSettings(st);
  }
  function openUiStyleModal() {
    if (!document.getElementById('us-style')) {
      const s = document.createElement('style'); s.id = 'us-style';
      s.textContent = `#us-layer{position:fixed;inset:0;z-index:9200;background:rgba(0,0,0,.86);display:grid;place-items:center;font-family:var(--o-avenir,sans-serif);color:#fff}
        #us-layer .us-box{width:min(960px,95vw);max-height:92vh;overflow-y:auto;background:#0e101c;border:2px solid #ffffff2c;border-radius:20px;padding:18px 20px;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;box-shadow:0 24px 68px #000e;animation:dc-in .32s cubic-bezier(.16,1,.3,1) both}
        #us-layer .us-hd{display:flex;align-items:center;gap:10px}
        #us-layer .us-hd b{font-size:17px;letter-spacing:.14em;flex:1}
        #us-layer .us-sub{font-size:12px;color:#9ea6c2;letter-spacing:.05em;line-height:1.35;margin-top:-4px}
        #us-layer .us-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:11px}
        #us-layer .us-card{position:relative;border-radius:15px;border:2px solid #ffffff20;background:#141624;padding:10px;cursor:pointer;display:flex;flex-direction:column;gap:8px;transition:transform .12s ease,border-color .16s ease}
        #us-layer .us-card:active{transform:scale(.97)}
        #us-layer .us-card.on{border-color:var(--ac,#00E5FF);box-shadow:0 0 22px -2px var(--ac,#00E5FF);background:#1a1e33}
        #us-layer .us-pv{position:relative;height:88px;border-radius:10px;overflow:hidden;border:1px solid #ffffff24;display:flex;flex-direction:column;justify-content:space-between;padding:6px;box-sizing:border-box}
        #us-layer .us-pv.neo{background:radial-gradient(circle at 20% 25%,rgba(0,229,255,.42),transparent 58%),radial-gradient(circle at 82% 28%,rgba(255,30,138,.4),transparent 58%),#050716}
        #us-layer .us-pv.hyper{background:radial-gradient(circle at 24% 30%,rgba(255,46,76,.45),transparent 58%),#0B0C11;flex-direction:column-reverse}
        #us-layer .us-pv.hyper .us-bar{border-bottom:0;border-top:2px solid #FF2E4C;background:#151721}
        #us-layer .us-pv.hyper .us-dk{border-top:0;border-bottom:2px solid #FF7A59}
        #us-layer .us-pv.m3{background:radial-gradient(circle at 25% 25%,var(--m3-pri-c,#4F378B),transparent 62%),radial-gradient(circle at 80% 78%,var(--m3-ter-c,#633B48),transparent 60%),var(--m3-surf,#12131A);border-radius:18px}
        #us-layer .us-pv.m3 .us-bar,#us-layer .us-pv.m3 .us-dk{border-radius:999px;border:0;background:var(--m3-surf-c,#21222E)}
        #us-layer .us-pv.m3 .us-sq{border-radius:8px}
        #us-layer .us-pv.solar{background:radial-gradient(circle at 50% 42%,#05020a 0 18%,#FFD000 20%,#FF4D00 34%,rgba(180,41,255,.42) 56%,transparent 76%),#06030a}
        #us-layer .us-pv.sakura{background:radial-gradient(circle at 50% 34%,#FFE4F2 0%,#FF85C2 30%,transparent 65%),linear-gradient(180deg,#261138,#11071a)}
        #us-layer .us-pv.matrix{background:repeating-linear-gradient(90deg,rgba(0,255,102,.18) 0 2px,transparent 2px 12px),#020904}
        #us-layer .us-pv.vapor{background:linear-gradient(180deg,#160530 0%,#450b5e 52%,#0d0420 55%,#060212 100%)}
        #us-layer .us-pv.arctic{background:radial-gradient(ellipse 80% 45% at 50% 20%,rgba(98,236,255,.5),rgba(123,255,206,.24) 55%,transparent 80%),#041022}
        #us-layer .us-pv.arcade{background:repeating-linear-gradient(0deg,rgba(255,255,255,.06) 0 1px,transparent 1px 4px),linear-gradient(180deg,#14083a,#08041a)}
        #us-layer .us-pv.classic{background:#000;background-image:radial-gradient(#ffffff24 1px,transparent 1.6px);background-size:7px 7px}
        #us-layer .us-bar{height:9px;border-radius:6px;background:rgba(255,255,255,.14);border-bottom:2px solid var(--ac,#fff)}
        #us-layer .us-slots{display:flex;gap:4px;justify-content:center;align-items:flex-end;flex:1;padding:4px 0}
        #us-layer .us-sl{width:22px;display:flex;flex-direction:column;gap:2px;align-items:center}
        #us-layer .us-vu{display:flex;gap:1.5px;height:10px;width:84%;align-items:flex-end}
        #us-layer .us-vu i{flex:1;background:var(--sc,#fff);border-radius:99px}
        #us-layer .us-sq{width:22px;height:22px;border-radius:5px;border:1.5px solid var(--sc,#fff);box-sizing:border-box}
        #us-layer .us-dk{height:10px;border-radius:6px;background:rgba(0,0,0,.55);border-top:2px solid var(--ac,#fff);display:flex;align-items:center;justify-content:center}
        #us-layer .us-dot{width:7px;height:7px;border-radius:50%;background:var(--ac,#fff)}
        #us-layer .us-meta{display:flex;align-items:center;justify-content:space-between;gap:6px}
        #us-layer .us-meta b{font-size:12.5px;letter-spacing:.08em}
        #us-layer .us-tag{padding:3px 7px;border-radius:99px;font:800 9px/1 inherit;letter-spacing:.1em;background:#ffffff16;color:#d6e4ff;flex:none}
        #us-layer .us-card.on .us-tag{background:var(--ac,#00E5FF);color:#060812}
        #us-layer .us-desc{font-size:10.5px;color:#9ea6c2;line-height:1.32}
        #us-layer .us-ft{display:flex;justify-content:space-between;align-items:center;margin-top:2px}
        #us-layer .us-ft small{font-size:11px;color:#8e96b2;letter-spacing:.08em}
        #us-layer .us-btn{padding:10px 24px;border-radius:99px;border:0;background:#fff;color:#000;font:900 12px/1 inherit;letter-spacing:.12em;cursor:pointer}`;
      document.head.appendChild(s);
    }
    let el = document.getElementById('us-layer');
    if (!el) { el = document.createElement('div'); el.id = 'us-layer'; document.body.appendChild(el); }
    const miniSlots = ['#FFF100', '#EB0C6D', '#00BFF3', '#00BFF3', '#50B048'].map((c, i) =>
      `<div class="us-sl" style="--sc:${c}"><div class="us-vu"><i style="height:${45 + (i % 3) * 18}%"></i><i style="height:${72 - (i % 2) * 16}%"></i><i style="height:${90 - (i % 3) * 14}%"></i></div><div class="us-sq" style="background:linear-gradient(135deg,${c}66,#0c0d16)"></div></div>`
    ).join('');
    const renderUs = () => {
      const raw = (settingsCache && settingsCache.uiStyle) || 'classic';
      const cur = UI_THEMES.some(x => x.id === raw) ? raw : 'classic';
      const curObj = UI_THEMES.find(x => x.id === cur) || UI_THEMES[0];
      el.innerHTML = `<div class="us-box">
        <div class="us-hd"><b>UI STYLE</b><span style="font:800 11px/1 inherit;letter-spacing:.12em;color:${curObj.accent}">${curObj.name}</span></div>
        <div class="us-sub">Choose from ${UI_THEMES.length} custom UI styles — including full layout overhauls &amp; Material 3 Expressive.</div>
        <div class="us-grid">${UI_THEMES.map(th => `
          <div class="us-card${cur === th.id ? ' on' : ''}" data-pick="${th.id}" style="--ac:${th.accent}">
            <div class="us-pv ${th.id}"><div class="us-bar"></div><div class="us-slots">${miniSlots}</div><div class="us-dk"><span class="us-dot"></span></div></div>
            <div class="us-meta"><b>${th.name}</b><span class="us-tag">${cur === th.id ? 'ACTIVE' : th.badge}</span></div>
            <div class="us-desc">${th.desc}</div>
          </div>`).join('')}</div>
        <div class="us-ft"><small>${UI_THEMES.length} THEMES AVAILABLE</small><button class="us-btn" id="us-done">DONE</button></div>
      </div>`;
      el.querySelectorAll('[data-pick]').forEach(card => {
        card.onclick = () => {
          const val = card.dataset.pick;
          const hit = UI_THEMES.find(x => x.id === val) || UI_THEMES[0];
          haptic('heavy'); uiSfx('button_select');
          if (settingsCache) settingsCache.uiStyle = val;
          applyUiStyleTheme({ uiStyle: val });
          showToast(hit.name + ' UI');
          renderUs();
          post('/api/settings', { uiStyle: val }).then(r => r.json()).then(d => {
            settingsCache = d; applyUiStyleTheme(d); window.OrigUI.render(lastState);
          }).catch(() => {});
        };
      });
      el.querySelector('#us-done').onclick = () => { haptic('tap'); el.remove(); window.OrigUI.render(lastState); };
      el.onclick = ev => { if (ev.target === el) { el.remove(); window.OrigUI.render(lastState); } };
    };
    renderUs();
  }
  function openUpdatesModal() {
    document.getElementById('upd-layer')?.remove();
    const el = document.createElement('div');
    el.id = 'upd-layer';
    el.style.cssText = 'position:fixed;inset:0;z-index:9625;background:rgba(4,6,14,.88);display:grid;place-items:center;padding:18px;font-family:var(--o-avenir,system-ui,sans-serif);color:#fff';
    el.innerHTML = `<div style="width:min(620px,95vw);max-height:92vh;overflow-y:auto;background:#101322;border:1.5px solid rgba(57,255,158,.45);border-radius:20px;padding:22px 26px;box-shadow:0 24px 70px rgba(0,0,0,.88);display:flex;flex-direction:column;gap:14px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
        <b style="font-size:18px;letter-spacing:.14em;color:#39FF9E">🔄 OPENMIX UPDATES</b>
        <div style="display:flex;gap:8px">
          <button id="upd-recheck" style="padding:7px 14px;border-radius:999px;border:1.5px solid rgba(0,229,255,.45);background:#102230;color:#7ff0ff;font:900 11px/1 inherit;letter-spacing:.08em;cursor:pointer">RECHECK</button>
          <button id="upd-x" style="padding:7px 14px;border-radius:999px;border:1.5px solid rgba(255,255,255,.28);background:#181c30;color:#fff;font:900 11px/1 inherit;cursor:pointer">CLOSE</button>
        </div>
      </div>
      <div id="upd-body" style="padding:14px 16px;border-radius:14px;background:#080a14;border:1px solid rgba(255,255,255,.14);font:700 13px/1.5 inherit;color:#cfd6f0">Checking PC on Wi-Fi &amp; GitHub for updates…</div>
      <div id="upd-prog-wrap" style="display:none;flex-direction:column;gap:8px;padding:12px 14px;border-radius:12px;background:#0a141d;border:1px solid rgba(0,229,255,.4)">
        <div style="display:flex;justify-content:space-between;font:800 12px/1 inherit;letter-spacing:.08em;color:#7ff0ff"><span id="upd-prog-msg">Downloading…</span><span id="upd-prog-pct">0%</span></div>
        <div style="height:10px;border-radius:99px;background:#162332;overflow:hidden"><div id="upd-prog-bar" style="height:100%;width:0%;background:linear-gradient(90deg,#00e5ff,#39ff9e);transition:width .25s"></div></div>
      </div>
      <div id="upd-actions" style="display:flex;flex-wrap:wrap;gap:10px"></div>
    </div>`;
    document.body.appendChild(el);
    let pollTimer = null;
    const close = () => { if (pollTimer) clearInterval(pollTimer); el.remove(); };
    el.querySelector('#upd-x').onclick = close;
    el.onclick = e => { if (e.target === el) close(); };

    const bodyEl = el.querySelector('#upd-body');
    const progWrap = el.querySelector('#upd-prog-wrap');
    const progMsg = el.querySelector('#upd-prog-msg');
    const progPct = el.querySelector('#upd-prog-pct');
    const progBar = el.querySelector('#upd-prog-bar');
    const actsEl = el.querySelector('#upd-actions');

    const startPolling = () => {
      if (pollTimer) clearInterval(pollTimer);
      progWrap.style.display = 'flex';
      pollTimer = setInterval(async () => {
        try {
          const s = await fetch('/api/update/status').then(r => r.json());
          progMsg.textContent = s.error || s.message || 'Updating…';
          progPct.textContent = (s.progress || 0) + '%';
          progBar.style.width = (s.progress || 0) + '%';
          if (s.state === 'error') {
            progMsg.style.color = '#ff7b89';
            clearInterval(pollTimer); pollTimer = null;
          } else if (s.state === 'prompt_open' || s.state === 'need_permission' || s.state === 'idle') {
            progMsg.style.color = '#39FF9E';
            if (s.state !== 'downloading' && s.state !== 'installing') { clearInterval(pollTimer); pollTimer = null; }
          }
        } catch { }
      }, 450);
    };

    const runCheck = async () => {
      bodyEl.innerHTML = 'Checking for updates…';
      actsEl.innerHTML = '';
      try {
        const d = await fetch('/api/update/check').then(r => r.json());
        if (d.isDesktop) {
          const commitLine = d.githubCommitSha ? `<div style="color:#9aa5c4;font-size:12px;margin-top:6px">GitHub main: <b style="color:#fff">${esc(d.githubCommitSha)}</b> — ${esc(d.githubCommitMsg || '')}</div>` : '';
          const phoneBox = d.phoneUpdateUrl ? `<div style="margin-top:14px;padding:14px;border-radius:12px;background:#0e1524;border:1px solid rgba(0,229,255,.35);display:flex;align-items:center;gap:14px">
              <div id="upd-qr" style="background:#fff;padding:6px;border-radius:8px;flex-shrink:0"></div>
              <div style="min-width:0">
                <div style="font-size:12px;letter-spacing:.1em;color:#7ff0ff;font-weight:900">📱 UPDATE NOTE 10 / ANDROID OVER WI-FI</div>
                <div style="font-size:12px;color:#cfd6ea;margin-top:4px;line-height:1.4">Scan this QR or open in Chrome on your phone:<br><b style="color:#39FF9E;word-break:break-all">${esc(d.phoneUpdateUrl)}</b></div>
                <div style="font-size:11px;color:#8a95b4;margin-top:4px">${d.phoneApkAvailable ? `Ready: ${d.phoneApkSizeMb} MB signed APK` : 'Build Android APK first to serve it here'}</div>
              </div>
            </div>` : '';
          bodyEl.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><span>Installed Version: <b style="color:#fff">v${esc(d.currentVersion || '1.1')}</b></span><span style="color:${d.updateAvailable ? '#39FF9E' : '#7ff0ff'}">${d.updateAvailable ? `UPDATE AVAILABLE (${esc(d.githubLatestTag)})` : 'UP TO DATE ✓'}</span></div>${commitLine}${phoneBox}`;
          if (d.phoneUpdateUrl && window.qrcode) {
            const qr = window.qrcode(0, 'M'); qr.addData(d.phoneUpdateUrl); qr.make();
            const qBox = bodyEl.querySelector('#upd-qr');
            if (qBox) qBox.innerHTML = qr.createImgTag(3, 0);
          }
          actsEl.innerHTML = `<button id="upd-gh" style="flex:1;padding:12px 16px;border-radius:12px;border:0;background:#1f2a44;color:#fff;font:900 12px/1 inherit;letter-spacing:.1em;cursor:pointer">OPEN GITHUB RELEASES ↗</button>`;
          actsEl.querySelector('#upd-gh').onclick = () => post('/api/update/install', { downloadUrl: d.githubReleaseUrl }).then(() => showToast('OPENED GITHUB RELEASES'));
        } else {
          // Android (Pixel Fold / Galaxy Note 10 / TV)
          const pcLine = d.pcConnected
            ? (d.pcApkAvailable
              ? `<div style="margin-top:8px;padding:10px 12px;border-radius:10px;background:#0d1a24;border:1px solid rgba(57,255,158,.4)"><b style="color:#39FF9E">💻 ${esc((d.pcName || 'WINDOWS PC').toUpperCase())} FOUND ON WI-FI</b><div style="font-size:12px;color:#cfd6ea;margin-top:3px">Signed APK ready (${d.pcApkSizeMb} MB)${d.pcNewer ? ' · <b style="color:#FFF100">NEWER BUILD AVAILABLE!</b>' : ' · Ready to install/reinstall'}</div></div>`
              : `<div style="margin-top:8px;color:#9aa5c4;font-size:12px">PC found on Wi-Fi (${esc(d.pcName || 'PC')}), no Android APK file staged yet.</div>`)
            : `<div style="margin-top:8px;color:#9aa5c4;font-size:12px">Open OpenMix on your Windows PC (same Wi-Fi) for instant full-speed updates.</div>`;
          const ghLine = d.githubLatestTag
            ? `<div style="margin-top:6px;font-size:12px;color:#9aa5c4">GitHub Latest Release: <b style="color:#fff">${esc(d.githubLatestTag)}</b></div>`
            : (d.githubCommitSha ? `<div style="margin-top:6px;font-size:12px;color:#9aa5c4">GitHub main: <b style="color:#fff">${esc(d.githubCommitSha)}</b> — ${esc(d.githubCommitMsg || '')}</div>` : '');
          const statusBadge = d.updateAvailable
            ? `<span style="color:#39FF9E">UPDATE AVAILABLE!</span>`
            : `<span style="color:#7ff0ff">UP TO DATE ✓</span>`;
          bodyEl.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><span>Installed: <b style="color:#fff">v${esc(d.currentVersion || '1.1')}</b></span>${statusBadge}</div>${pcLine}${ghLine}`;

          const btns = [];
          if (d.pcApkAvailable && d.pcDownloadUrl) {
            btns.push(`<button id="upd-pc" style="flex:1;padding:13px 16px;border-radius:12px;border:0;background:linear-gradient(135deg,#00e5ff,#39ff9e);color:#04120c;font:900 13px/1 inherit;letter-spacing:.1em;cursor:pointer">⬇ ${d.pcNewer ? 'INSTALL UPDATE FROM PC' : 'INSTALL LATEST FROM PC'}</button>`);
          }
          if (d.githubApkUrl) {
            btns.push(`<button id="upd-gh-apk" style="flex:1;padding:13px 16px;border-radius:12px;border:1.5px solid rgba(57,255,158,.5);background:#10261e;color:#39FF9E;font:900 12px/1 inherit;letter-spacing:.1em;cursor:pointer">⬇ INSTALL FROM GITHUB</button>`);
          }
          if (!btns.length) {
            btns.push(`<div style="font-size:12px;color:#8a95b4">Keep OpenMix open on your PC (same Wi-Fi) and tap Recheck to update in-app.</div>`);
          }
          actsEl.innerHTML = btns.join('');
          const triggerInstall = (downloadUrl, buildId) => {
            post('/api/update/install', { downloadUrl, buildId }).then(r => r.json()).then(res => {
              if (res.needPermission) {
                progWrap.style.display = 'flex';
                progMsg.style.color = '#FFF100';
                progMsg.textContent = res.message || "Enable 'Allow from this source' for OpenMix, then tap Install again.";
                progPct.textContent = 'PERM';
                progBar.style.width = '100%';
              } else if (res.ok) {
                startPolling();
              } else {
                showToast(res.error || 'Update failed');
              }
            }).catch(() => showToast('Update request failed'));
          };
          const pcBtn = actsEl.querySelector('#upd-pc');
          if (pcBtn) pcBtn.onclick = () => triggerInstall(d.pcDownloadUrl, d.pcBuildId || '');
          const ghBtn = actsEl.querySelector('#upd-gh-apk');
          if (ghBtn) ghBtn.onclick = () => triggerInstall(d.githubApkUrl, d.githubLatestTag || '');
        }
      } catch {
        bodyEl.innerHTML = '<span style="color:#ff8090">Could not check for updates right now.</span>';
      }
    };
    el.querySelector('#upd-recheck').onclick = runCheck;
    runCheck();
  }
  window.OMOpenUpdates = openUpdatesModal;
  function openDiscordRpcModal() {
    document.getElementById('drpc-layer')?.remove();
    const el = document.createElement('div');
    el.id = 'drpc-layer';
    el.style.cssText = 'position:fixed;inset:0;z-index:9620;background:rgba(4,6,14,.86);display:grid;place-items:center;padding:18px;font-family:var(--o-avenir,system-ui,sans-serif);color:#fff';
    const st = settingsCache || {};
    const isPc = !!st.isDesktop;
    const curCid = st.discordClientId || '1585841639275102230';
    const defHttpRedir = 'http://127.0.0.1:5050/api/discord/oauth/callback';
    const defDeepRedir = `discord-${curCid}://authorize/callback`;
    const curRedir = st.discordRedirectUri || defHttpRedir;
    el.innerHTML = `<div style="width:min(600px,95vw);max-height:92vh;overflow-y:auto;box-sizing:border-box;background:#101322;border:1.5px solid rgba(255,255,255,.22);border-radius:20px;padding:18px 22px;box-shadow:0 24px 70px rgba(0,0,0,.85);display:flex;flex-direction:column;gap:11px">
      <div style="display:flex;align-items:center;justify-content:space-between">
        <b style="font-size:17px;letter-spacing:.14em;color:#7289DA">DISCORD RICH PRESENCE &amp; WEBHOOK</b>
        <button id="drpc-x" style="padding:7px 14px;border-radius:999px;border:1.5px solid rgba(255,255,255,.28);background:#181c30;color:#fff;font:900 11px/1 inherit;cursor:pointer">CLOSE</button>
      </div>
      <div id="drpc-stat" style="padding:10px 14px;border-radius:12px;background:#080a14;border:1px solid rgba(114,137,218,.4);font:700 12px/1.4 inherit;color:#cfd6f0">Checking Discord status…</div>
      ${isPc ? `<div style="font-size:12px;color:#9ea8c8;line-height:1.45">Connects natively to your desktop <b>Discord</b> app to show live OpenMix mode, BPM, key, and active songs on your profile!</div>` : `
      <div id="drpc-cloud-box" style="display:flex;flex-direction:column;gap:8px;padding:11px 13px;border-radius:13px;background:#0b1024;border:1px solid rgba(88,101,242,.55)">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button id="drpc-login" style="flex:1;min-width:190px;padding:11px 14px;border-radius:11px;border:0;background:linear-gradient(120deg,#5865F2,#7289DA);color:#fff;font:900 12px/1 inherit;letter-spacing:.1em;cursor:pointer">☁️ SIGN IN WITH DISCORD (NO PC NEEDED)</button>
          <button id="drpc-logout" style="display:none;padding:11px 14px;border-radius:11px;border:1.5px solid rgba(255,110,130,.5);background:#261018;color:#ff9aa8;font:900 11px/1 inherit;letter-spacing:.1em;cursor:pointer">SIGN OUT</button>
        </div>
        <div style="font-size:11px;color:#cfd8f5;line-height:1.45;background:rgba(255,209,102,.09);border:1px solid rgba(255,209,102,.35);border-radius:9px;padding:8px 10px">
          <b style="color:#FFD166">Getting "Invalid OAuth2 redirect_uri"?</b> Discord requires you to whitelist the exact Redirect URI below once:<br>
          1) Tap <b>COPY URI</b> → 2) Tap <b>OPEN DEV PORTAL</b> → paste under <b>OAuth2 → Redirects</b> → toggle <b>Public Client ON</b> → click <b>Save Changes</b>!
        </div>
        <div style="display:flex;gap:6px;align-items:center">
          <input id="drpc-redir" type="text" value="${esc(curRedir)}" style="flex:1;min-width:0;padding:8px 10px;border-radius:9px;border:1.5px solid rgba(57,255,158,.4);background:#070912;color:#39FF9E;font:700 11.5px/1.2 monospace">
          <button id="drpc-copy-redir" style="padding:8px 11px;border-radius:9px;border:1.5px solid rgba(57,255,158,.5);background:#0d2218;color:#39FF9E;font:900 10.5px/1 inherit;cursor:pointer;white-space:nowrap">📋 COPY</button>
          <button id="drpc-portal" style="padding:8px 11px;border-radius:9px;border:1.5px solid rgba(0,229,255,.5);background:#0c1e2a;color:#7ff0ff;font:900 10.5px/1 inherit;cursor:pointer;white-space:nowrap">🔗 DEV PORTAL</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button id="drpc-pre-http" style="padding:5px 9px;border-radius:99px;border:1px solid rgba(255,255,255,.22);background:#12172c;color:#c8d4f0;font:800 9.5px/1 inherit;cursor:pointer">USE LOOPBACK HTTP</button>
          <button id="drpc-pre-deep" style="padding:5px 9px;border-radius:99px;border:1px solid rgba(255,255,255,.22);background:#12172c;color:#c8d4f0;font:800 9.5px/1 inherit;cursor:pointer">USE ANDROID DEEP LINK</button>
        </div>
      </div>`}
      <label style="display:flex;flex-direction:column;gap:5px;font:800 10.5px/1 inherit;letter-spacing:.12em;color:#9aa5c4">DISCORD APPLICATION ID (CLIENT ID)
        <input id="drpc-id" type="text" value="${esc(curCid)}" placeholder="1585841639275102230" style="padding:9px 11px;border-radius:10px;border:1.5px solid rgba(255,255,255,.2);background:#070912;color:#fff;font:700 13px/1.2 inherit">
      </label>
      <label style="display:flex;flex-direction:column;gap:5px;font:800 10.5px/1 inherit;letter-spacing:.12em;color:#9aa5c4">DISCORD WEBHOOK URL (FOR 1-CLICK MIX POSTER DROPS)
        <input id="drpc-hook" type="text" value="${esc(st.discordWebhookUrl || '')}" placeholder="https://discord.com/api/webhooks/…" style="padding:9px 11px;border-radius:10px;border:1.5px solid rgba(255,255,255,.2);background:#070912;color:#fff;font:700 12px/1.2 inherit">
      </label>
      <div style="display:flex;gap:10px">
        <button id="drpc-tog" style="flex:1;padding:11px 14px;border-radius:12px;border:1.5px solid ${st.discordRpc === false ? 'rgba(255,255,255,.28)' : '#39FF9E'};background:${st.discordRpc === false ? '#171b2c' : 'rgba(57,255,158,.15)'};color:#fff;font:900 12px/1 inherit;letter-spacing:.12em;cursor:pointer">${st.discordRpc === false ? 'ENABLE RPC' : 'RPC ENABLED ✓'}</button>
        <button id="drpc-save" style="flex:1;padding:11px 14px;border-radius:12px;border:0;background:#5865F2;color:#fff;font:900 12px/1 inherit;letter-spacing:.12em;cursor:pointer">SAVE &amp; CONNECT</button>
      </div>
    </div>`;
    document.body.appendChild(el);
    let pollTimer = null;
    const closeModal = () => { if (pollTimer) clearInterval(pollTimer); el.remove(); };
    const refresh = async () => {
      try {
        const d = await fetch('/api/discord/status').then(r => r.json());
        const box = el.querySelector('#drpc-stat');
        if (box) box.innerHTML = `Status: <b style="color:${d.connected ? '#39FF9E' : '#FFD166'}">${esc(d.status || '')}</b>` +
          (d.details ? `<br><span style="color:#9aa5c4">Activity: ${esc(d.details)} — ${esc(d.state || '')}</span>` : '');
        const lb = el.querySelector('#drpc-login');
        const lob = el.querySelector('#drpc-logout');
        if (lb && lob) {
          if (d.cloudSignedIn) {
            lb.textContent = d.cloudReady ? '☁️ DISCORD CLOUD CONNECTED ✓' : '☁️ RE-SIGN IN WITH DISCORD';
            lob.style.display = '';
          } else {
            lb.textContent = '☁️ SIGN IN WITH DISCORD (NO PC NEEDED)';
            lob.style.display = 'none';
          }
        }
      } catch {}
    };
    refresh();
    pollTimer = setInterval(refresh, 1600);
    el.querySelector('#drpc-x').onclick = closeModal;
    el.onclick = e => { if (e.target === el) closeModal(); };
    const copyBtn = el.querySelector('#drpc-copy-redir');
    if (copyBtn) copyBtn.onclick = async () => {
      const val = el.querySelector('#drpc-redir').value.trim();
      try { await navigator.clipboard.writeText(val); showToast('📋 COPIED REDIRECT URI!'); }
      catch { el.querySelector('#drpc-redir').select(); document.execCommand('copy'); showToast('📋 COPIED REDIRECT URI!'); }
    };
    const portalBtn = el.querySelector('#drpc-portal');
    if (portalBtn) portalBtn.onclick = () => {
      const cid = el.querySelector('#drpc-id').value.trim() || '1585841639275102230';
      post('/api/open-url', { url: `https://discord.com/developers/applications/${encodeURIComponent(cid)}/oauth2` }).catch(() => {});
      showToast('OPENED DISCORD DEVELOPER PORTAL → OAUTH2');
    };
    const preHttp = el.querySelector('#drpc-pre-http');
    if (preHttp) preHttp.onclick = () => { el.querySelector('#drpc-redir').value = defHttpRedir; showToast('SET TO LOOPBACK HTTP REDIRECT'); };
    const preDeep = el.querySelector('#drpc-pre-deep');
    if (preDeep) preDeep.onclick = () => {
      const cid = el.querySelector('#drpc-id').value.trim() || '1585841639275102230';
      el.querySelector('#drpc-redir').value = `discord-${cid}://authorize/callback`;
      showToast('SET TO ANDROID DEEP LINK REDIRECT');
    };
    const loginBtn = el.querySelector('#drpc-login');
    if (loginBtn) loginBtn.onclick = async () => {
      const cid = el.querySelector('#drpc-id').value.trim();
      const redir = el.querySelector('#drpc-redir')?.value.trim() || defHttpRedir;
      const hook = el.querySelector('#drpc-hook')?.value.trim() || '';
      await post('/api/settings', { discordRpc: true, discordClientId: cid, discordRedirectUri: redir, discordWebhookUrl: hook }).catch(() => {});
      const r = await post('/api/discord/oauth/start', { redirectUri: redir }).then(x => x.json()).catch(() => null);
      if (r && r.ok) showToast('APPROVE OPENMIX IN DISCORD TO CONNECT!');
      else showToast((r && r.error) || 'Could not start Discord sign-in');
      setTimeout(refresh, 800);
    };
    const logoutBtn = el.querySelector('#drpc-logout');
    if (logoutBtn) logoutBtn.onclick = async () => {
      await post('/api/discord/oauth/logout', {}).catch(() => {});
      showToast('SIGNED OUT OF DISCORD CLOUD');
      setTimeout(refresh, 400);
    };
    let enabled = st.discordRpc !== false;
    el.querySelector('#drpc-tog').onclick = async () => {
      enabled = !enabled;
      const cid = el.querySelector('#drpc-id').value.trim();
      const redir = el.querySelector('#drpc-redir')?.value.trim();
      const hook = el.querySelector('#drpc-hook')?.value.trim() || '';
      const d = await post('/api/settings', { discordRpc: enabled, discordClientId: cid, discordRedirectUri: redir, discordWebhookUrl: hook }).then(r => r.json());
      settingsCache = d;
      window.OrigUI.render(lastState);
      el.querySelector('#drpc-tog').textContent = enabled ? 'RPC ENABLED ✓' : 'ENABLE RPC';
      el.querySelector('#drpc-tog').style.borderColor = enabled ? '#39FF9E' : 'rgba(255,255,255,.28)';
      setTimeout(refresh, 600);
    };
    el.querySelector('#drpc-save').onclick = async () => {
      enabled = true;
      const cid = el.querySelector('#drpc-id').value.trim();
      const redir = el.querySelector('#drpc-redir')?.value.trim();
      const hook = el.querySelector('#drpc-hook')?.value.trim() || '';
      const d = await post('/api/settings', { discordRpc: true, discordClientId: cid, discordRedirectUri: redir, discordWebhookUrl: hook }).then(r => r.json());
      settingsCache = d;
      window.OrigUI.render(lastState);
      showToast('DISCORD SETTINGS SAVED');
      setTimeout(refresh, 750);
    };
  }
  function openClassicModeModal() {
    if (!document.getElementById('cm-style')) {
      const s = document.createElement('style'); s.id = 'cm-style';
      s.textContent = `#cm-layer{position:fixed;inset:0;z-index:9200;background:rgba(0,0,0,.82);display:grid;place-items:center;font-family:var(--o-avenir,sans-serif);color:#fff}
        #cm-layer .cm-box{width:min(700px,94vw);max-height:92vh;overflow-y:auto;background:#10121e;border:2px solid #ffffff2c;border-radius:20px;padding:20px 22px;box-sizing:border-box;display:flex;flex-direction:column;gap:14px;box-shadow:0 24px 68px #000e;animation:dc-in .36s cubic-bezier(.16,1,.3,1) both}
        #cm-layer .cm-hd{display:flex;align-items:center;gap:10px}
        #cm-layer .cm-hd b{font-size:17px;letter-spacing:.14em;flex:1}
        #cm-layer .cm-sub{font-size:12px;color:#9ea6c2;letter-spacing:.05em;line-height:1.4;margin-top:-6px}
        #cm-layer .cm-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
        @media (max-width:520px){#cm-layer .cm-grid{grid-template-columns:1fr}}
        #cm-layer .cm-card{border-radius:16px;border:2px solid #ffffff22;background:#141624;padding:14px;cursor:pointer;display:flex;flex-direction:column;gap:10px;transition:transform .12s ease,border-color .16s ease,box-shadow .16s ease}
        #cm-layer .cm-card:active{transform:scale(.97)}
        #cm-layer .cm-card.on{border-color:#00E5FF;box-shadow:0 0 28px rgba(0,229,255,.3);background:#181c30}
        #cm-layer .cm-meta{display:flex;align-items:center;justify-content:space-between;gap:8px}
        #cm-layer .cm-meta b{font-size:14px;letter-spacing:.1em}
        #cm-layer .cm-tag{padding:4px 9px;border-radius:99px;font:800 10px/1 inherit;letter-spacing:.1em;background:#ffffff16;color:#d6e4ff}
        #cm-layer .cm-card.on .cm-tag{background:#00E5FF;color:#060812}
        #cm-layer .cm-pills{display:flex;flex-wrap:wrap;gap:6px}
        #cm-layer .cm-pills i{font-style:normal;padding:4px 9px;border-radius:99px;font:800 10px/1 inherit;letter-spacing:.08em;background:#ffffff12;border:1px solid #ffffff26;color:#e6ecff}
        #cm-layer .cm-pills i.ex{border-color:#00E5FF66;color:#8ceeff}
        #cm-layer .cm-desc{font-size:11.5px;color:#9ea6c2;line-height:1.35}
        #cm-layer .cm-ft{display:flex;justify-content:flex-end}
        #cm-layer .cm-btn{padding:10px 24px;border-radius:99px;border:0;background:#fff;color:#000;font:900 12px/1 inherit;letter-spacing:.12em;cursor:pointer}`;
      document.head.appendChild(s);
    }
    let el = document.getElementById('cm-layer');
    if (!el) { el = document.createElement('div'); el.id = 'cm-layer'; document.body.appendChild(el); }
    const renderCm = () => {
      const classic = !!(settingsCache && settingsCache.classicDropMixMode);
      el.innerHTML = `<div class="cm-box">
        <div class="cm-hd"><b>CLASSIC DROPMIX MODE</b><span style="font:800 11px/1 inherit;letter-spacing:.12em;color:#8ceeff">${classic ? 'CLASSIC 4 MODES' : '+ DOUBLE BOARD'}</span></div>
        <div class="cm-sub">Choose whether Mode Select shows only the 4 original DropMix modes or also includes Double Board Mode.</div>
        <div class="cm-grid">
          <div class="cm-card${!classic ? ' on' : ''}" data-cm="0">
            <div class="cm-meta"><b>OPENMIX MODES</b><span class="cm-tag">${!classic ? 'ACTIVE' : 'FULL'}</span></div>
            <div class="cm-pills"><i>FREESTYLE</i><i>CLASH</i><i>PARTY</i><i>PUZZLE</i><i class="ex">DOUBLE BOARD</i></div>
            <div class="cm-desc">Includes the 4 classic DropMix modes plus Double Board Mode for two physical boards.</div>
          </div>
          <div class="cm-card${classic ? ' on' : ''}" data-cm="1">
            <div class="cm-meta"><b>CLASSIC 4 ONLY</b><span class="cm-tag">${classic ? 'ACTIVE' : 'ORIGINAL'}</span></div>
            <div class="cm-pills"><i>FREESTYLE</i><i>CLASH</i><i>PARTY</i><i>PUZZLE</i></div>
            <div class="cm-desc">Hides Double Board Mode so only the 4 original DropMix modes appear.</div>
          </div>
        </div>
        <div class="cm-ft"><button class="cm-btn" id="cm-done">DONE</button></div>
      </div>`;
      el.querySelectorAll('[data-cm]').forEach(card => {
        card.onclick = () => {
          const next = card.dataset.cm === '1';
          haptic('heavy'); uiSfx('button_select');
          if (settingsCache) settingsCache.classicDropMixMode = next;
          if (next) leaveDoubleBoardIfActive();
          showToast(next ? 'CLASSIC DROPMIX: 4 MODES ONLY' : 'DOUBLE BOARD MODE ENABLED');
          renderCm();
          post('/api/settings', { classicDropMixMode: next }).then(r => r.json()).then(d => {
            settingsCache = d; window.OrigUI.render(lastState);
          }).catch(() => {});
        };
      });
      el.querySelector('#cm-done').onclick = () => { haptic('tap'); el.remove(); window.OrigUI.render(lastState); };
      el.onclick = ev => { if (ev.target === el) { el.remove(); window.OrigUI.render(lastState); } };
    };
    renderCm();
  }
  function openCardBoxModal() {
    if (!document.getElementById('cb-style')) {
      const s = document.createElement('style'); s.id = 'cb-style';
      s.textContent = `#cb-layer{position:fixed;inset:0;z-index:9200;background:rgba(0,0,0,.8);display:grid;place-items:center;font-family:var(--o-avenir,sans-serif);color:#fff}
        #cb-layer .cb-box{width:min(680px,94vw);max-height:92vh;overflow-y:auto;background:#101016;border:2px solid #ffffff2c;border-radius:18px;padding:18px 20px;box-sizing:border-box;display:flex;flex-direction:column;gap:14px;box-shadow:0 22px 64px #000e;animation:dc-in .4s cubic-bezier(.16,1,.3,1) both}
        #cb-layer .cb-hd{display:flex;align-items:center;gap:10px}
        #cb-layer .cb-hd b{font-size:17px;letter-spacing:.14em;flex:1}
        #cb-layer .cb-badge{padding:5px 11px;border-radius:99px;background:#1c1c28;border:1px solid #ffffff2c;font:800 11px/1 inherit;letter-spacing:.1em;color:#9edcff}
        #cb-layer .cb-stage{position:relative;height:215px;border-radius:14px;background:var(--om-bg,#000);background-image:radial-gradient(#ffffff16 1px,transparent 1.6px);background-size:7px 7px;border:1px solid #ffffff24;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;padding:10px 12px;box-sizing:border-box}
        #cb-layer .cb-row{display:flex;justify-content:space-between;align-items:flex-end;transition:width .16s ease}
        #cb-layer .cb-slot{position:relative;display:flex;flex-direction:column;align-items:stretch}
        #cb-layer .cb-vu{display:flex;gap:2px;height:28px;margin-bottom:3px;padding:0 3px;align-items:flex-end}
        #cb-layer .cb-vu i{flex:1;border-radius:1px 1px 0 0;background:var(--vc,#fff);opacity:.85}
        #cb-layer .cb-card{position:relative;border-radius:5px;overflow:hidden;background:#000;border:1.5px solid var(--vc,#fff6);box-shadow:0 0 12px var(--vc,#fff3);transition:width .16s ease,height .16s ease}
        #cb-layer .cb-card img{width:100%;height:100%;object-fit:cover;display:block}
        #cb-layer .cb-tkr{margin-top:8px;font:800 10px/1 inherit;letter-spacing:.14em;color:#aaa}
        #cb-layer .cb-pre{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
        #cb-layer .cb-chip{padding:9px 8px;border-radius:10px;background:#181822;border:2px solid #ffffff1c;cursor:pointer;text-align:center;font:800 11px/1.2 inherit;letter-spacing:.08em;color:#ccc}
        #cb-layer .cb-chip small{display:block;font:600 9.5px/1.2 inherit;color:#888;margin-top:2px;letter-spacing:.04em}
        #cb-layer .cb-chip.on{border-color:#fff;color:#fff;background:#242434}
        #cb-layer .cb-sl-row{display:flex;flex-direction:column;gap:5px;background:#15151e;border:1px solid #ffffff1a;border-radius:12px;padding:10px 14px}
        #cb-layer .cb-sl-hd{display:flex;justify-content:space-between;align-items:center;font:800 11px/1 inherit;letter-spacing:.12em;color:#bbb}
        #cb-layer .cb-sl-hd b{font-family:var(--o-din,sans-serif);font-size:15px;color:#fff}
        #cb-layer .cb-sl-row input[type=range]{width:100%;accent-color:#fff;height:28px;margin:0;cursor:pointer}
        #cb-layer .cb-ft{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:2px}
        #cb-layer .cb-btn{padding:10px 18px;border-radius:99px;border:1px solid #ffffff38;background:#20202a;color:#fff;font:800 11.5px/1 inherit;letter-spacing:.11em;cursor:pointer}
        #cb-layer .cb-btn.pri{background:#fff;color:#000;border-color:#fff;padding:10px 24px}`;
      document.head.appendChild(s);
    }
    const PRESETS = [
      ['DEFAULT', 'Full Art 1:1', 1.0, 333],
      ['LARGE', 'Big Full Art', 1.1, 366],
      ['TALL', 'Portrait Card', 1.0, 455],
      ['COMPACT', 'Sleek Small', 0.88, 294],
    ];
    let el = document.getElementById('cb-layer');
    if (!el) { el = document.createElement('div'); el.id = 'cb-layer'; document.body.appendChild(el); }
    const pads = (lastState && lastState.pads) || [];
    const sampleImgs = [0, 1, 2, 3, 4].map(k => {
      if (pads[k] && pads[k].top && pads[k].top.image) return pads[k].top.image;
      if (dcCatalog && dcCatalog[k * 7]) return dcCatalog[k * 7].image;
      if (decksCache && decksCache.decks && decksCache.decks[0] && decksCache.decks[0].cards && decksCache.decks[0].cards[k]) return decksCache.decks[0].cards[k].image;
      return '';
    });
    if (!sampleImgs[0] && !dcCatalog) fetch('/api/cards').then(r => r.json()).then(d => { dcCatalog = d; if (document.getElementById('cb-layer')) openCardBoxModal(); }).catch(() => {});
    const st0 = settingsCache || { cardBoxScale: 1.0, cardBoxHeight: 333 };
    let curSc = Number(st0.cardBoxScale) || 1.0;
    let curH = Math.round(Number(st0.cardBoxHeight) || 333);
    const saveCb = (sc, h) => {
      curSc = Math.max(0.78, Math.min(1.12, sc));
      curH = Math.max(250, Math.min(520, Math.round(h)));
      if (settingsCache) { settingsCache.cardBoxScale = curSc; settingsCache.cardBoxHeight = curH; }
      applyCardBoxTheme({ cardBoxScale: curSc, cardBoxHeight: curH });
      post('/api/settings', { cardBoxScale: curSc, cardBoxHeight: curH }).then(r => r.json()).then(d => { settingsCache = d; applyCardBoxTheme(d); window.OrigUI.render(lastState); });
    };
    const updatePreview = () => {
      const wPx = Math.round(333 * curSc), hPx = curH;
      const isSq = Math.abs(wPx - hPx) <= 6;
      const pvScale = 0.255;
      const stripW = Math.min(1896, Math.max(wPx * 5 + 48, Math.round(1794 * curSc)));
      const row = el.querySelector('#cb-row');
      if (row) row.style.width = Math.round(stripW * pvScale) + 'px';
      el.querySelectorAll('.cb-card').forEach(c => {
        c.style.width = Math.round(wPx * pvScale) + 'px';
        c.style.height = Math.round(hPx * pvScale) + 'px';
      });
      const bdg = el.querySelector('#cb-badge');
      if (bdg) bdg.textContent = isSq ? `${wPx}×${hPx} · FULL ART 1:1` : `${wPx}×${hPx}`;
      const wLbl = el.querySelector('#cb-w-lbl'); if (wLbl) wLbl.textContent = `${Math.round(curSc * 100)}% (${wPx}px)`;
      const hLbl = el.querySelector('#cb-h-lbl'); if (hLbl) hLbl.textContent = `${hPx}px`;
      const rW = el.querySelector('#cb-rng-w'); if (rW) rW.value = String(Math.round(curSc * 100));
      const rH = el.querySelector('#cb-rng-h'); if (rH) rH.value = String(hPx);
      el.querySelectorAll('[data-cbpre]').forEach(ch => {
        const [, , ps, ph] = PRESETS[+ch.dataset.cbpre];
        ch.classList.toggle('on', Math.abs(curSc - ps) < 0.02 && Math.abs(curH - ph) <= 6);
      });
    };
    const vuCols = ['#FFF100', '#EB0C6D', '#00BFF3', '#00BFF3', '#50B048'];
    const vuH = [[45, 75, 95], [60, 88, 55], [85, 65, 92], [50, 80, 70], [72, 95, 62]];
    el.innerHTML = `<div class="cb-box">
      <div class="cb-hd"><b>FREESTYLE CARD BOX SIZE</b><span class="cb-badge" id="cb-badge">333×333 · FULL ART 1:1</span></div>
      <div class="cb-stage">
        <div class="cb-row" id="cb-row">${[0, 1, 2, 3, 4].map(k => `<div class="cb-slot" style="--vc:${vuCols[k]}">
          <div class="cb-vu">${vuH[k].map(vh => `<i style="height:${vh}%"></i>`).join('')}</div>
          <div class="cb-card">${sampleImgs[k] ? `<img src="/art/${encodeURIComponent(sampleImgs[k])}" alt="">` : ''}</div>
        </div>`).join('')}</div>
        <div class="cb-tkr">LIVE FREESTYLE PREVIEW</div>
      </div>
      <div class="cb-pre">${PRESETS.map(([lb, sub], i) => `<div class="cb-chip" data-cbpre="${i}">${lb}<small>${sub}</small></div>`).join('')}</div>
      <div class="cb-sl-row">
        <div class="cb-sl-hd"><span>BOX WIDTH</span><b id="cb-w-lbl">100%</b></div>
        <input type="range" id="cb-rng-w" min="78" max="112" step="1" value="${Math.round(curSc * 100)}">
      </div>
      <div class="cb-sl-row">
        <div class="cb-sl-hd"><span>BOX HEIGHT</span><b id="cb-h-lbl">${curH}px</b></div>
        <input type="range" id="cb-rng-h" min="250" max="520" step="2" value="${curH}">
      </div>
      <div class="cb-ft">
        <div style="display:flex;gap:8px">
          <button class="cb-btn" id="cb-sq">MATCH FULL ART (1:1)</button>
          <button class="cb-btn" id="cb-rst">DEFAULT</button>
        </div>
        <button class="cb-btn pri" id="cb-done">DONE</button>
      </div>
    </div>`;
    updatePreview();
    el.onclick = ev => { if (ev.target === el) el.remove(); };
    el.querySelector('#cb-done').onclick = () => { uiSfx('button_select'); el.remove(); };
    el.querySelector('#cb-rst').onclick = () => { uiSfx('button_select'); saveCb(1.0, 333); updatePreview(); };
    el.querySelector('#cb-sq').onclick = () => { uiSfx('button_select'); saveCb(curSc, Math.round(333 * curSc)); updatePreview(); };
    el.querySelectorAll('[data-cbpre]').forEach(ch => {
      ch.onclick = () => {
        const [, , ps, ph] = PRESETS[+ch.dataset.cbpre];
        uiSfx('button_select'); saveCb(ps, ph); updatePreview();
      };
    });
    const rW = el.querySelector('#cb-rng-w'), rH = el.querySelector('#cb-rng-h');
    rW.oninput = () => { curSc = +rW.value / 100; hapticTick('cb-w', +rW.value); applyCardBoxTheme({ cardBoxScale: curSc, cardBoxHeight: curH }); updatePreview(); };
    rW.onchange = () => { haptic('tap'); uiSfx('slider_'); saveCb(+rW.value / 100, curH); updatePreview(); };
    rH.oninput = () => { curH = +rH.value; hapticTick('cb-h', Math.round(curH / 6)); applyCardBoxTheme({ cardBoxScale: curSc, cardBoxHeight: curH }); updatePreview(); };
    rH.onchange = () => { haptic('tap'); uiSfx('slider_'); saveCb(curSc, +rH.value); updatePreview(); };
  }
  function openBgPickerModal() {
    if (!document.getElementById('bg-style')) {
      const s = document.createElement('style'); s.id = 'bg-style';
      s.textContent = `#bg-layer{position:fixed;inset:0;z-index:9200;background:rgba(0,0,0,.78);display:grid;place-items:center;font-family:var(--o-avenir,sans-serif);color:#fff}
        #bg-layer .bg-box{width:min(540px,92vw);max-height:90vh;overflow-y:auto;background:#111117;border:2px solid #ffffff2c;border-radius:18px;padding:20px 22px;box-sizing:border-box;display:flex;flex-direction:column;gap:14px;box-shadow:0 20px 60px #000e;animation:dc-in .2s cubic-bezier(.22,1,.36,1) both}
        #bg-layer .bg-hd{display:flex;align-items:center;gap:10px}
        #bg-layer .bg-hd b{font-size:18px;letter-spacing:.14em;flex:1}
        #bg-layer .bg-m3{display:flex;align-items:center;gap:14px;padding:12px 14px;border-radius:12px;background:#191924;border:2px solid #ffffff2a;cursor:pointer}
        #bg-layer .bg-m3.on{border-color:#fff;box-shadow:0 0 18px #fff3}
        #bg-layer .bg-sw{width:34px;height:34px;border-radius:50%;border:2px solid #fff8;flex:none}
        #bg-layer .bg-m3 .tx{flex:1;min-width:0}
        #bg-layer .bg-m3 .tx b{display:block;font-size:13px;letter-spacing:.1em}
        #bg-layer .bg-m3 .tx span{font-size:11px;color:#aaa}
        #bg-layer .bg-badge{padding:5px 11px;border-radius:99px;font:800 11px/1 inherit;letter-spacing:.1em;background:#262632;color:#ccc}
        #bg-layer .bg-m3.on .bg-badge{background:#fff;color:#000}
        #bg-layer .bg-pick{display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:12px;background:#16161f;border:1px solid #ffffff20}
        #bg-layer .bg-pick input[type=color]{width:54px;height:38px;border:0;border-radius:8px;background:none;cursor:pointer;padding:0}
        #bg-layer .bg-pick b{font-size:13px;letter-spacing:.1em;flex:1}
        #bg-layer .bg-pick code{font:700 13px/1 monospace;color:#9cf}
        #bg-layer .bg-pre{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
        #bg-layer .bg-chip{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:#181822;border:2px solid #ffffff1c;cursor:pointer;font:700 11px/1 inherit;letter-spacing:.06em;color:#ddd}
        #bg-layer .bg-chip.on{border-color:#fff;color:#fff}
        #bg-layer .bg-chip i{width:18px;height:18px;border-radius:50%;border:1px solid #fff6;flex:none}
        #bg-layer .bg-ft{display:flex;justify-content:flex-end;gap:10px;margin-top:4px}
        #bg-layer .bg-btn{padding:10px 20px;border-radius:99px;border:1px solid #ffffff38;background:#20202a;color:#fff;font:800 12px/1 inherit;letter-spacing:.12em;cursor:pointer}
        #bg-layer .bg-btn.pri{background:#fff;color:#000;border-color:#fff}`;
      document.head.appendChild(s);
    }
    const PRESETS = [
      ['PITCH', '#000000'], ['MIDNIGHT', '#080e24'], ['PURPLE', '#180a29'], ['CRIMSON', '#240812'],
      ['OCEAN', '#071f28'], ['EMERALD', '#072112'], ['AMBER', '#211507'], ['SLATE', '#181c26']
    ];
    let el = document.getElementById('bg-layer');
    if (!el) { el = document.createElement('div'); el.id = 'bg-layer'; document.body.appendChild(el); }
    const draw = () => {
      const st = settingsCache || { bgColor: '#000000', bgUseM3: false, m3Color: '#141024' };
      const curHex = st.bgUseM3 ? (st.m3Color || '#141024') : (st.bgColor || '#000000');
      el.innerHTML = `<div class="bg-box">
        <div class="bg-hd"><b>BACKGROUND COLOR</b></div>
        <div class="bg-m3${st.bgUseM3 ? ' on' : ''}" id="bg-m3-btn">
          <div class="bg-sw" style="background:${esc(st.m3Color || '#141024')}"></div>
          <div class="tx"><b>MATERIAL 3 (WALLPAPER)</b><span>Matches your phone's Material You theme color</span></div>
          <span class="bg-badge">${st.bgUseM3 ? 'ON' : 'OFF'}</span>
        </div>
        <div class="bg-pick">
          <input type="color" id="bg-col-in" value="${esc(/^#[0-9a-f]{6}$/i.test(curHex) ? curHex : '#000000')}">
          <b>CUSTOM COLOR</b>
          <code id="bg-hex">${esc(curHex.toUpperCase())}</code>
        </div>
        <div class="bg-pre">${PRESETS.map(([lb, hx]) => `<div class="bg-chip${!st.bgUseM3 && (st.bgColor || '#000000').toLowerCase() === hx.toLowerCase() ? ' on' : ''}" data-bgpre="${hx}"><i style="background:${hx}"></i>${lb}</div>`).join('')}</div>
        <div class="bg-ft">
          <button class="bg-btn" id="bg-reset">DEFAULT</button>
          <button class="bg-btn pri" id="bg-done">DONE</button>
        </div>
      </div>`;
      const saveBg = patch => {
        if (settingsCache) Object.assign(settingsCache, patch);
        applyBgTheme(settingsCache);
        post('/api/settings', patch).then(r => r.json()).then(d => { settingsCache = d; applyBgTheme(d); window.OrigUI.render(lastState); });
      };
      el.onclick = ev => { if (ev.target === el) el.remove(); };
      el.querySelector('#bg-done').onclick = () => { uiSfx('button_select'); el.remove(); };
      el.querySelector('#bg-reset').onclick = () => { uiSfx('button_select'); saveBg({ bgUseM3: false, bgColor: '#000000' }); draw(); };
      el.querySelector('#bg-m3-btn').onclick = () => { uiSfx('button_select'); saveBg({ bgUseM3: !st.bgUseM3 }); draw(); };
      el.querySelector('#bg-col-in').oninput = ev => {
        const v = ev.target.value;
        el.querySelector('#bg-hex').textContent = v.toUpperCase();
        applyBgTheme({ bgUseM3: false, bgColor: v });
      };
      el.querySelector('#bg-col-in').onchange = ev => { saveBg({ bgUseM3: false, bgColor: ev.target.value }); draw(); };
      el.querySelectorAll('[data-bgpre]').forEach(ch => {
        ch.onclick = () => { uiSfx('button_select'); saveBg({ bgUseM3: false, bgColor: ch.dataset.bgpre }); draw(); };
      });
    };
    draw();
  }
  function openAppIconModal() {
    if (!document.getElementById('ic-style')) {
      const s = document.createElement('style'); s.id = 'ic-style';
      s.textContent = `#ic-layer{position:fixed;inset:0;z-index:9200;background:rgba(0,0,0,.8);display:grid;place-items:center;font-family:var(--o-avenir,sans-serif);color:#fff}
        #ic-layer .ic-box{width:min(680px,94vw);max-height:92vh;overflow-y:auto;background:#101016;border:2px solid #ffffff2c;border-radius:18px;padding:18px 20px;box-sizing:border-box;display:flex;flex-direction:column;gap:14px;box-shadow:0 22px 64px #000e;animation:dc-in .38s cubic-bezier(.16,1,.3,1) both}
        #ic-layer .ic-hd{display:flex;align-items:center;justify-content:space-between;gap:12px}
        #ic-layer .ic-hd b{font-size:17px;letter-spacing:.14em}
        #ic-layer .ic-hd small{font-size:11px;color:#9a9ab0;letter-spacing:.06em}
        #ic-layer .ic-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
        #ic-layer .ic-tile{display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 8px;border-radius:14px;background:#161620;border:2px solid #ffffff1c;cursor:pointer;transition:border-color .16s,transform .16s,background .16s}
        #ic-layer .ic-tile:active{transform:scale(.95)}
        #ic-layer .ic-tile.on{border-color:#fff;background:#222232;box-shadow:0 0 22px #fff3}
        #ic-layer .ic-tile img{width:76px;height:76px;border-radius:18px;object-fit:cover;display:block;box-shadow:0 6px 18px #000a}
        #ic-layer .ic-tile span{font:800 11px/1.15 inherit;letter-spacing:.08em;text-align:center;color:#d6d6e4;text-transform:uppercase}
        #ic-layer .ic-tile.on span{color:#fff}
        #ic-layer .ic-ft{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:2px}
        #ic-layer .ic-note{font-size:11.5px;color:#9edcff;letter-spacing:.04em}
        #ic-layer .ic-btn{padding:10px 24px;border-radius:99px;border:1px solid #fff;background:#fff;color:#000;font:800 12px/1 inherit;letter-spacing:.12em;cursor:pointer}`;
      document.head.appendChild(s);
    }
    let el = document.getElementById('ic-layer');
    if (!el) { el = document.createElement('div'); el.id = 'ic-layer'; document.body.appendChild(el); }
    let statusMsg = 'Choose your OpenMix home screen icon';
    const draw = () => {
      const st = settingsCache || {};
      const list = st.appIcons || [
        { id: 'default', name: 'Classic Dark', preview: '/icons/default.png' },
        { id: 'classic_dm', name: 'Classic DropMix', preview: '/icons/classic_dm.png' },
        { id: 'classic_dm_dark', name: 'DropMix Dark', preview: '/icons/classic_dm_dark.png' },
        { id: 'og_white', name: 'OG White', preview: '/icons/og_white.png' },
        { id: 'wild_prism', name: 'Wild Prism', preview: '/icons/wild_prism.png' },
        { id: 'holo_chrome', name: 'Holo Foil', preview: '/icons/holo_chrome.png' },
        { id: 'retro_cassette', name: 'Tape Deck', preview: '/icons/retro_cassette.png' },
        { id: 'neon_synth', name: 'Synthwave', preview: '/icons/neon_synth.png' },
        { id: 'gold_vinyl', name: 'Gold Vinyl', preview: '/icons/gold_vinyl.png' },
        { id: 'royal_violet', name: 'Showdown', preview: '/icons/royal_violet.png' },
        { id: 'sunset_heat', name: 'Sunset Heat', preview: '/icons/sunset_heat.png' },
        { id: 'ocean_bass', name: 'Deep Bass', preview: '/icons/ocean_bass.png' },
        { id: 'overdrive_red', name: 'Overdrive', preview: '/icons/overdrive_red.png' },
        { id: 'acid_lime', name: 'Acid Club', preview: '/icons/acid_lime.png' },
        { id: 'mint_studio', name: 'Studio Mint', preview: '/icons/mint_studio.png' },
        { id: 'cyber_mono', name: 'Cyber Noir', preview: '/icons/cyber_mono.png' },
      ];
      const cur = st.appIcon || 'default';
      el.innerHTML = `<div class="ic-box">
        <div class="ic-hd"><b>APP ICON COLLECTION</b><small>${list.length} ICONS</small></div>
        <div class="ic-grid">${list.map(ic => `<div class="ic-tile${ic.id === cur ? ' on' : ''}" data-icid="${esc(ic.id)}">
          <img src="${esc(ic.preview)}" alt="${esc(ic.name)}"><span>${esc(ic.name)}</span></div>`).join('')}</div>
        <div class="ic-ft"><div class="ic-note">${esc(statusMsg)}</div><button class="ic-btn" id="ic-done">DONE</button></div>
      </div>`;
      el.onclick = ev => { if (ev.target === el) el.remove(); };
      el.querySelector('#ic-done').onclick = () => { uiSfx('button_select'); el.remove(); };
      el.querySelectorAll('[data-icid]').forEach(tile => {
        tile.onclick = () => {
          const id = tile.dataset.icid;
          uiSfx('button_select');
          if (settingsCache) settingsCache.appIcon = id;
          statusMsg = 'Icon updated! Home screen refreshes in 1–2s.';
          draw();
          post('/api/settings', { appIcon: id }).then(r => r.json()).then(d => {
            settingsCache = d;
            window.OrigUI.render(lastState);
            if (document.getElementById('ic-layer')) draw();
          }).catch(() => {});
        };
      });
    };
    draw();
  }
  let settingsPage = 0;
  function settingsHtml() {
    if (!settingsCache) fetch('/api/settings').then(r => r.json()).then(d => { settingsCache = d; applyBgTheme(d); window.OrigUI.render(lastState); }).catch(() => {});
    const st = settingsCache || { music: 1, effects: 1, audio: true };
    const slider = (key, v, off) => `<div class="st-sl" ${off ? '' : `data-sl="${key}"`}><div class="st-sl-in"><div class="tr"></div><div class="fl" style="width:${(v * 100).toFixed(1)}%"></div><div class="hd" style="left:${(v * 100).toFixed(1)}%"></div></div></div>`;
    const langName = ({ en: 'ENGLISH', fr: 'FRANÇAIS', de: 'DEUTSCH', it: 'ITALIANO', 'es-es': 'ESPAÑOL (ES)', 'es-mx': 'ESPAÑOL (MX)', nl: 'NEDERLANDS', fi: 'SUOMI', no: 'NORSK', pl: 'POLSKI', 'pt-pt': 'PORTUGUÊS (PT)', 'pt-br': 'PORTUGUÊS (BR)', sv: 'SVENSKA' })[st.language || 'en'] || (st.language || 'EN').toUpperCase();
    const b = lastState.board || {};
    const bgSw = st.bgUseM3 ? (st.m3Color || '#141024') : (st.bgColor || '#000000');
    const bgLbl = st.bgUseM3 ? 'M3' : ((st.bgColor || '#000000').toLowerCase() === '#000000' ? 'DEFAULT' : st.bgColor.toUpperCase());
    const arr = `<img src="/ui/sys_back" style="height:40px;transform:scaleX(-1)">`;

    // Build flat ordered list of settings rows, then split cleanly into non-scrolling pages!
    const allRows = [
      `<div class="st-row${st.audio ? '' : ' off'}">${LU('Menu_Settings_MusicVolume', 'Music')}<div class="rt">${slider('music', st.music, !st.audio)}</div></div>`,
      `<div class="st-row${st.audio ? '' : ' off'}">${LU('Menu_Settings_EffectsVolume', 'Sound effects')}<div class="rt">${slider('effects', st.effects, !st.audio)}</div></div>`,
      `<div class="st-row${st.audio ? '' : ' off'}">${LU('Menu_Settings_CrowdVolume', 'Crowd')}<div class="rt">${slider('crowd', st.crowd ?? 1, !st.audio)}</div></div>`,
      b.enabled ? `<div class="st-row${b.state === 'connected' ? '' : ' link'}" ${b.state === 'connected' ? 'data-a="bd-batt"' : 'data-a="bd-open"'}>${LU('Menu_Settings_BoardSettings', 'Board')}<div class="rt">${b.state === 'connected' ? `BATTERY ${b.battery >= 0 ? b.battery + '%' : '—'}` : 'NOT CONNECTED'}</div></div>` : '',
      `<div class="st-row link" data-a="st-updates">UPDATES<div class="rt" style="color:#39FF9E;font-size:26px;white-space:nowrap">CHECK FOR UPDATES ${arr}</div></div>`,
      `<div class="st-row link" data-a="st-cardbox">CARD BOX SIZE<div class="rt">${esc(cardBoxLabel(st))} ${arr}</div></div>`,
      `<div class="st-row link" data-a="st-uistyle">UI STYLE<div class="rt">${uiStyleLabel(st)} ${arr}</div></div>`,
      `<div class="st-row link" data-a="st-bg">BACKGROUND<div class="rt"><span style="width:42px;height:42px;border-radius:50%;border:3px solid #fff8;background:${esc(bgSw)};display:inline-block"></span>${esc(bgLbl)}</div></div>`,
      `<div class="st-row link" data-a="st-icon">APP ICON<div class="rt"><img src="/icons/${esc(st.appIcon || 'default')}.png" style="width:48px;height:48px;border-radius:12px;border:2px solid #fff6;object-fit:cover">${esc(((st.appIcons || []).find(x => x.id === (st.appIcon || 'default')) || { name: 'CLASSIC DARK' }).name).toUpperCase()}</div></div>`,
      `<div class="st-row link" data-a="st-dc">DIGITAL CARDS<div class="rt">${st.digitalCards ? 'ON' : 'OFF'}</div></div>`,
      `<div class="st-row link" data-a="st-rem">${LU('Menu_Settings_GameplayReminders', 'Hints')}<div class="rt">${st.reminders === false ? 'OFF' : 'ON'}</div></div>`,
      `<div class="st-row link" data-a="st-lang">LANGUAGE<div class="rt">${esc(langName)}</div></div>`,
      // Page 2+ — Modes, Tools, Hardware & Companion
      `<div class="st-row link" data-a="st-autodj">ENDLESS AUTO-DJ<div class="rt" style="color:${window.OMAutoDj?.isEnabled?.() ? '#39FF9E' : '#00E5FF'}">${window.OMAutoDj?.isEnabled?.() ? 'LIVE ON' : 'MIX'} ${arr}</div></div>`,
      `<div class="st-row link" data-a="st-poster">MIX POSTER &amp; WALLPAPER<div class="rt" style="color:#00E5FF">STUDIO ${arr}</div></div>`,
      `<div class="st-row link" data-a="st-handoff">DEVICE HANDOFF<div class="rt" style="color:#39FF9E">${st.handoffPeerCount ? `${st.handoffPeerCount} ONLINE ` : 'WI-FI '}${arr}</div></div>`,
      `<div class="st-row link" data-a="st-autosync">AUTO-SYNC PROFILE<div class="rt" style="color:${st.autoSyncProfile !== false ? '#39FF9E' : '#9a9aae'}">${st.autoSyncProfile !== false ? ((st.syncPeers && st.syncPeers.length) ? `AUTO · ${st.syncPeers.length} LIVE` : 'AUTO ON') : 'OFF'} ${arr}</div></div>`,
      !st.isDesktop ? `<div class="st-row link" data-a="st-tent">STAND DISPLAY MODE<div class="rt" style="color:#FFF100">OPEN ${arr}</div></div>` : '',
      `<div class="st-row link" data-a="st-videorec">VIDEO MIX RECORDER<div class="rt" style="color:#FF6C88">${(window.OMVideoRec && window.OMVideoRec.isRecording()) ? '⏹ STOP & SAVE' : '🎬 RECORD'}</div></div>`,
      st.isDesktop ? `<div class="st-row link" data-a="st-cardstudio">SONG-TO-CARD STUDIO<div class="rt" style="color:#00E5FF">CREATE ${arr}</div></div>` : '',
      st.isDesktop ? `<div class="st-row link" data-a="st-online">ONLINE ROOM (INTERNET)<div class="rt" style="color:#39FF9E">SHARE LINK ${arr}</div></div>` : '',
      `<div class="st-row link" data-a="st-lyrics">LIVE LYRICS<div class="rt">${st.liveLyrics === false ? 'OFF' : 'ON'}</div></div>`,
      `<div class="st-row link" data-a="st-printer">CARD PRINTER<div class="rt" style="color:#00E5FF">63×88mm ${arr}</div></div>`,
      `<div class="st-row link" data-a="st-remap">CARD REMAPPER<div class="rt">${st.remapCount ? `${st.remapCount} SWAPPED ` : ''}${arr}</div></div>`,
      `<div class="st-row link" data-a="st-boarddiag">BOARD DIAGNOSTICS<div class="rt" style="color:#00E5FF">${Math.round((st.boardLedDimmer ?? 1) * 100)}% LED ${arr}</div></div>`,
      !st.isDesktop ? `<div class="st-row link" data-a="st-hdmi">HDMI TV STAGE<div class="rt" style="color:${st.hdmiActive ? '#39FF9E' : (st.hdmiConnected ? '#00E5FF' : '#9a9aae')}">${st.hdmiActive ? 'LIVE ON TV' : (st.hdmiConnected ? 'READY' : 'USB-C HDMI')} ${arr}</div></div>` : '',
      st.hasSPen ? `<div class="st-row link" data-a="st-spen">S-PEN AIR ACTIONS<div class="rt" style="color:#00E5FF">${st.sPenAirActions ? 'ON' : 'OFF'}</div></div>` : '',
      (!st.isDesktop && st.pcConnected && st.pcUrl) ? `<div class="st-row link" data-a="st-pcremote">SIDECAR / PC REMOTE<div class="rt" style="color:#00E5FF">${esc(String(st.pcName || 'WINDOWS PC').toUpperCase())} ${arr}</div></div>` : '',
      st.isDesktop ? `<div class="st-row link" data-a="st-vrlaunch">VR MODE (PSVR2 / PCVR)<div class="rt">LAUNCH ${arr}</div></div>` : '',
      `<div class="st-row link" data-a="st-rumble">CONTROLLER RUMBLE<div class="rt">${esc(String(st.controllerRumble || 'strong').toUpperCase())}</div></div>`,
      st.isDesktop ? `<div class="st-row link" data-a="st-lightbar">DUALSENSE LIGHTBAR<div class="rt">${esc(String(st.controllerLightbar || 'sync').toUpperCase())}</div></div>` : '',
      st.isDesktop ? `<div class="st-row link" data-a="st-triggers">ADAPTIVE TRIGGERS<div class="rt">${st.adaptiveTriggers === false ? 'OFF' : 'ON'}</div></div>` : '',
      st.isDesktop ? `<div class="st-row link" data-a="st-padspeaker">PAD SPEAKER SFX<div class="rt">${st.padSpeakerSfx === false ? 'OFF' : 'ON'}</div></div>` : '',
      `<div class="st-row link" data-a="st-discord">DISCORD RPC<div class="rt">${st.discordRpc === false ? 'OFF' : (st.discordConnected ? 'CONNECTED' : 'ON')} ${arr}</div></div>`,
      `<div class="st-row link" data-a="st-classicmode">CLASSIC DROPMIX<div class="rt">${st.classicDropMixMode ? 'CLASSIC 4' : '+ DOUBLE BOARD'} ${arr}</div></div>`,
    ].filter(Boolean);

    // Dynamically fit as many rows per column as fit on screen without scrolling, then overflow cleanly to next page!
    const isTall = document.body.classList.contains('fold-tall');
    let perCol = 6;
    if (isTall) {
      const padY = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pad-y')) || 0;
      const availH = (1080 + 2 * Math.max(0, padY)) - 136 - 24 - 175;
      perCol = Math.max(6, Math.floor(availH / 106));
    } else {
      perCol = 6;
    }
    const perPage = perCol * 2;
    const totalPages = Math.max(1, Math.ceil(allRows.length / perPage));
    settingsPage = Math.max(0, Math.min(totalPages - 1, settingsPage));
    const slice = allRows.slice(settingsPage * perPage, (settingsPage + 1) * perPage);
    const half = Math.min(perCol, Math.ceil(slice.length / 2));
    const leftRows = slice.slice(0, half);
    const rightRows = slice.slice(half, perPage);

    const pagerHtml = totalPages > 1 ? `<div class="st-pager">
        <button class="st-pg-btn${settingsPage <= 0 ? ' dis' : ''}" data-a="st-page" data-p="${settingsPage - 1}">◀ PREV</button>
        <div class="st-pg-dots">${Array.from({ length: totalPages }, (_, i) => `<span class="st-pg-dot${i === settingsPage ? ' on' : ''}" data-a="st-page" data-p="${i}"></span>`).join('')}</div>
        <span class="st-pg-lbl">PAGE ${settingsPage + 1} / ${totalPages}</span>
        <button class="st-pg-btn${settingsPage >= totalPages - 1 ? ' dis' : ''}" data-a="st-page" data-p="${settingsPage + 1}">NEXT ▶</button>
      </div>` : '';

    return `<div class="o-dots"></div>${topbar(`SETTINGS${totalPages > 1 ? ` · ${settingsPage + 1}/${totalPages}` : ''}`, backBtn('main'), '')}
      <div class="st-list" data-st-total="${totalPages}">
        <div class="st-col">${leftRows.join('')}</div>
        <div class="st-col">${rightRows.join('')}</div>
        ${pagerHtml}
        <div class="st-foot">
          <div class="st-links">
            ${st.tvCompanionConnected ? `<span class="${st.tvAudioOutput ? 'st-on' : ''}" data-a="st-tvaudio">📺 AUDIO: ${st.tvAudioOutput ? 'GOOGLE TV' : 'PHONE'}</span>` : ''}
            <span class="${(st.vocalBoostDb ?? 2) > 0 ? 'st-on' : ''}" data-a="st-vocal">VOCALS: ${(st.vocalBoostDb ?? 2) > 0 ? '+' + Math.round(st.vocalBoostDb ?? 2) + 'dB' : 'STD'}</span>
            ${st.isDesktop ? `<span data-a="st-fullscreen">⛶ FULLSCREEN (F11)</span>` : `
            <span class="${st.haptics === false ? '' : 'st-on'}" data-a="st-hap">HAPTICS: ${st.haptics === false ? 'OFF' : 'ON'}</span>
            <span class="${st.keepAwake === false ? '' : 'st-on'}" data-a="st-awake">AWAKE: ${st.keepAwake === false ? 'OFF' : 'ON'}</span>
            <span class="${st.batteryNotif === false ? '' : 'st-on'}" data-a="st-bnotif">BATT NOTIF: ${st.batteryNotif === false ? 'OFF' : 'ON'}</span>`}
            ${(!st.isDesktop && window.OMNative && window.OMNative.canPostLiveUpdates && !window.OMNative.canPostLiveUpdates()) ? '<span data-a="st-livecfg">ENABLE LIVE CHIP</span>' : ''}
            ${canUseVisualizer() ? `<span class="${window.OMScreensaver && window.OMScreensaver.getTimeoutSec() > 0 ? 'st-on' : ''}" data-a="st-ss">SCREENSAVER: ${window.OMScreensaver ? window.OMScreensaver.label() : '60 SEC'}</span>
            <span data-a="ss-open">✨ VISUALIZER</span>` : ''}
            <span data-a="st-replay">REPLAY INTRO</span>
            <span data-a="st-text" data-t="openmix-about">ABOUT</span>
          </div>
          <div class="st-ver">${LU('Menu_Settings_VersionApp', 'Version:')} ${esc(st.version || 'OpenMix').toUpperCase()}</div>
        </div>
      </div>`;
  }
  function bindSliders() {
    stage.querySelectorAll('[data-sl]').forEach(el => {
      const key = el.dataset.sl;
      const track = el.querySelector('.st-sl-in') || el;
      const set = (clientX, send) => {
        const r = track.getBoundingClientRect(), v = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)));
        el.querySelector('.fl').style.width = (v * 100) + '%'; el.querySelector('.hd').style.left = (v * 100) + '%';
        hapticTick('sl-' + key, Math.round(v * 20));
        if (settingsCache) settingsCache[key] = v;
        clearTimeout(el._t); el._t = setTimeout(() => post('/api/settings', { [key]: v }).then(r => r.json()).then(d => { settingsCache = d; }), send ? 0 : 80);
      };
      el.onpointerdown = e => { e.stopPropagation(); el.setPointerCapture(e.pointerId); el._drag = true; haptic('tap'); set(e.clientX); };
      el.onpointermove = e => { if (el._drag) { e.stopPropagation(); set(e.clientX); } };
      el.onpointerup = e => { if (!el._drag) return; e.stopPropagation(); el._drag = false; set(e.clientX, true); haptic('tap'); uiSfx('slider_'); };
    });
    // Horizontal swipe left/right anywhere on Settings to switch pages (ignores slider drags!)
    const stList = stage.querySelector('.st-list');
    if (stList && !stList._swipeBound) {
      stList._swipeBound = true;
      let sx = null, sy = null, swipedAt = 0;
      const onStart = (x, y, tgt) => {
        if (tgt && tgt.closest && tgt.closest('[data-sl]')) { sx = null; return; }
        sx = x; sy = y;
      };
      const onEnd = (x, y) => {
        if (sx == null) return;
        const dx = x - sx, dy = y - sy;
        sx = sy = null;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          const total = Math.max(1, Number(stList.dataset.stTotal) || 1);
          if (total <= 1) return;
          const next = dx < 0 ? Math.min(total - 1, settingsPage + 1) : Math.max(0, settingsPage - 1);
          if (next !== settingsPage) {
            swipedAt = Date.now();
            settingsPage = next;
            haptic('light');
            uiSfx('button_select');
            window.OrigUI.render(lastState);
          }
        }
      };
      stList.addEventListener('pointerdown', e => onStart(e.clientX, e.clientY, e.target), { passive: true });
      stList.addEventListener('pointerup', e => onEnd(e.clientX, e.clientY), { passive: true });
      stList.addEventListener('click', e => { if (Date.now() - swipedAt < 260) { e.stopPropagation(); e.preventDefault(); } }, true);
    }
  }

  function renderMenu(state) {
    const scr = window.__menu, m = state.mode || {};
    let html = `<div class="o-dots"></div>`;
    if (scr === 'main' && !wtOfferChecked) {
      wtOfferChecked = true;
      fetch('/api/walkthrough/offer').then(r => r.json()).then(d => {
        if (d.offered) return;
        post('/api/walkthrough/offer', {});
        fetch('/api/loc/' + ((settingsCache && settingsCache.language) || 'current')).then(r => r.json()).catch(() => ({})).then(L =>
          confirmBox((L && L.Walkthrough_Offer) || 'New here? Take the guided tour?', startWalk));
      }).catch(() => {});
    }
    if (scr === 'main') {
      html += topbar('', `<img data-a="mn-close" src="/ui/sys_back" alt="back" class="mn-top-ic" title="Back to ${esc(m.title || 'the game')}">`,
        `${boardIcon(state)}<img data-a="mn-go" data-to="guide" src="/ui/sys_text_guide" class="mn-top-ic" alt="guide"><img data-a="mn-go" data-to="settings" src="/ui/sys_settings" class="mn-top-ic" alt="">`);
      // cards_button (-340,40) 260; play_button (0,45) 250; mixes_button (340,40) 220
      html += `<div class="mn-main-wrap"><div class="mn-btn" data-a="mn-go" data-to="cards" style="left:255px;top:285px;width:390px;height:390px"><div class="ic" style="width:390px;height:390px;-webkit-mask-image:url('/ui/sys_card_hand');mask-image:url('/ui/sys_card_hand')"></div><div class="lb" style="top:418px">CARDS</div></div>
        <div class="mn-play" data-a="mn-go" data-to="modes"><div class="card"></div><img src="/ui/shadow_dm" alt=""><div class="lb">PLAY</div></div>
        <div class="mn-btn" data-a="mn-go" data-to="mixes" style="left:1305px;top:315px;width:330px;height:330px"><div class="ic" style="width:330px;height:330px;-webkit-mask-image:url('/ui/sys_mixes');mask-image:url('/ui/sys_mixes')"></div><div class="lb" style="top:388px">MIXES</div></div></div>`;
      html += menuSlots(state);
    } else if (scr === 'modes') {
      html += topbar(LT('Menu_ModeSelect', 'Modes').toUpperCase(), backBtn('main'), `<img data-a="mn-go" data-to="guide" src="/ui/sys_text_guide" class="mn-top-ic" alt="guide">`);
      html += `<div class="mn-modes-grid${isClassicDropMixMode() ? ' classic' : ''}">${visibleModes().map(x => `<div class="mn-btn mn-mbtn" data-a="mn-mode" data-mode="${x.id}">
          <div class="ic" style="-webkit-mask-image:url('/ui/${x.icon}');mask-image:url('/ui/${x.icon}')"></div>
          <div class="lb">${x.label}</div>
          <div class="pc"><i style="-webkit-mask-image:url('/ui/sys_player');mask-image:url('/ui/sys_player')"></i>${x.count ? x.count : `<i style="width:52px;-webkit-mask-image:url('/ui/sys_infinity_icon');mask-image:url('/ui/sys_infinity_icon')"></i>`}</div></div>`).join('')}</div>`;
      html += menuSlots(state);
    } else if (scr === 'cards') {
      html += topbar('CARDS', backBtn('main'), `<img data-a="mn-go" data-to="guide" src="/ui/sys_text_guide" class="mn-top-ic" alt="guide"><img data-a="mn-go" data-to="settings" src="/ui/sys_settings" class="mn-top-ic" alt="settings">`);
      const b = (x, icon, label, to) => `<div class="mn-btn${to ? '' : ' dim'}" ${to ? `data-a="mn-go" data-to="${to}"` : ''} style="left:${x - 165}px;top:300px;width:330px;height:330px">
          <div class="ic" style="width:330px;height:330px;-webkit-mask-image:url('/ui/${icon}');mask-image:url('/ui/${icon}')"></div><div class="lb" style="top:370px;line-height:1.2">${label}</div></div>`;
      html += `<div class="mn-cards-wrap">${b(510, 'sys_deckedit', 'DECK<br>BUILDER', 'deckbuilder') + b(960, 'sys_collection', 'COLLECTION', 'decks') + b(1410, 'sys_register', 'ADD TO<br>COLLECTION', 'claim')}</div>`;
      html += menuSlots(state);
    } else if (scr === 'mixes') {
      // Menu_SnapshotBrowser: newest first; 5 thumbnails at their slots (empty = the slot's neon outline), name,
      // long date + time (none for the shipped mixes); tap to play, slide left for DELETE (no confirm)
      if (!mixesCache || Date.now() - mixesAt > 5000) { mixesAt = Date.now(); fetch('/api/mixes').then(r => r.json()).then(d => { mixesCache = d; window.OrigUI.render(lastState); }).catch(() => {}); }
      if (!mixesSyncing && Date.now() - mixesAutoSyncAt > 15000) {
        mixesAutoSyncAt = Date.now();
        post('/api/mixes/sync', {}).then(async r => {
          if (!r.ok) return;
          const j = await r.json().catch(() => ({}));
          if (j.pulled > 0) {
            mixesCache = await fetch('/api/mixes').then(x => x.json()).catch(() => mixesCache);
            mixesAt = Date.now();
            window.OrigUI.render(lastState);
            showToast(`SYNCED +${j.pulled} MIX${j.pulled === 1 ? '' : 'ES'} FROM ${(j.peerName || 'PEER').toUpperCase()}`);
          }
        }).catch(() => {});
      }
      html += topbar('MIXES', backBtn('main'), `<span class="bd-pill${mixesSyncing ? ' busy' : ''}" data-a="mx-sync" style="margin-right:8px">${mixesSyncing ? '⏳ SYNCING…' : '🔄 SYNC MIXES'}</span>`);
      const list = mixesCache || [];
      const fmtDate = t => { const d = new Date(t); return `${d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}<br>${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`; };
      html += `<div class="mx-list">${mixesCache && !list.length ? '<div class="mx-none">NO SAVED MIXES</div>' : ''}${list.map(x => {
        const hasCustom = (x.slots || []).some(c => c && c.custom);
        const origTag = x.fromTag ? ` · ${esc(x.fromTag).toUpperCase()}` : '';
        return `<div class="mx-row" data-id="${x.id}">
          <div class="mx-slide" data-a="mn-mix" data-id="${x.id}">
            <div class="mx-th">${x.slots.map((c, k) => !c ? `<i style="--c:${GLOW[k][0]}"></i>` : c.image ? `<img src="/art/${encodeURIComponent(c.image)}" alt="" draggable="false">` : `<i style="--c:${GLOW[k][0]};background:${GLOW[k][0]}33;display:grid;place-items:center;font-size:32px;font-weight:900;color:#fff;font-style:normal">✦</i>`).join('')}</div>
            <div class="mx-tx"><b>${esc(x.name).toUpperCase()}${hasCustom ? ' <span style="font-size:22px;padding:3px 10px;border-radius:99px;background:rgba(0,224,255,.18);border:1px solid rgba(0,224,255,.55);color:#7ff0ff;vertical-align:middle;letter-spacing:.08em">CUSTOM</span>' : ''}</b>${x.time ? `<span>${fmtDate(x.time).toUpperCase()}${origTag}</span>` : `<span>${esc(x.tempo)} BPM • ${esc(x.key)}${origTag}</span>`}</div>
            <button data-a="mx-poster" data-id="${x.id}" style="margin-left:auto;margin-right:16px;padding:16px 26px;border-radius:999px;border:2px solid rgba(0,229,255,.55);background:rgba(0,229,255,.14);color:#8beeff;font:900 24px/1 inherit;letter-spacing:.1em;cursor:pointer;flex:none;white-space:nowrap">🖼️ POSTER</button></div>
          ${x.isDefault ? '' : `<div class="mx-del" data-a="mx-del" data-id="${x.id}">DELETE</div>`}</div>`;
      }).join('')}</div>`;
    } else if (scr === 'guide') {
      html += guideHtml();
    } else if (scr === 'badges') {
      html += badgesHtml();
    } else if (scr === 'deckbuilder') {
      html += deckBuilderHtml();
    } else if (scr === 'claim') {
      html += claimHtml();
    } else if (scr === 'settings') {
      html = settingsHtml();
    } else if (scr === 'decks') {
      // Collection, used as the deck manager: lit decks are the ones virtual hands draw from
      if (!decksCache || Date.now() - decksAt > 2500) { decksAt = Date.now(); fetch('/api/decks').then(r => r.json()).then(d => { decksCache = d; window.OrigUI.render(lastState); }).catch(() => {}); }
      const d = decksCache;
      html += topbar('COLLECTION', backBtn('cards'), `<span class="bd-pill" data-a="col-newpack" style="margin-right:8px;border-color:#00E5FF88;color:#8CF4FF">+ NEW PACK</span><img data-a="mn-go" data-to="guide" src="/ui/sys_text_guide" class="mn-top-ic" alt="guide">`);
      if (d) {
        const total = d.decks.reduce((a, x) => a + x.count, 0);
        const s1 = LT('Season_1', 'Season 1').toUpperCase(), s2 = LT('Season_2', 'Season 2').toUpperCase();
        const KIND = {
          Starter: [s1, 'STARTER PACK'],
          Playlist: [s1, 'PLAYLIST PACKS'],
          Discovery: [s1, 'DISCOVERY PACKS'],
          'Season 2': [s2, 'PLAYLIST PACKS'],
          Bonus: ['BAFFLER', 'BONUS CARDS'],
          Promo: ['PROMO', 'CARDS'],
          Custom: ['OPENMIX', 'CUSTOM CARDS'],
        };
        const kinds = [...new Set(d.decks.map(x => x.kind))];
        const seasons = [];
        for (const k of kinds) {
          const g = d.decks.filter(x => x.kind === k).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
          const [h3, h4] = KIND[k] || [k.toUpperCase(), ''];
          let sec = seasons.length && seasons[seasons.length - 1].h3 === h3 ? seasons[seasons.length - 1] : null;
          if (!sec) { sec = { h3, groups: [] }; seasons.push(sec); }
          sec.groups.push({ h4, decks: g });
        }
        const groups = seasons.map(sec => `<div class="col-season">
            <div class="col-season-h"><span>${esc(sec.h3)}</span></div>
            <div class="col-season-grps">${sec.groups.map(gr => `<div class="col-grp">
              <div class="col-grp-h"><span>${esc(gr.h4)}</span></div>
              <div class="col-tiles">${gr.decks.map(x => {
                const mk = packMaskCss(x.icon);
                return `<div class="col-tile on" data-a="mn-deck" data-icon="${esc(x.icon)}" data-cpid="${esc(x.customPackId || '')}">
                  <div class="card"><i style="-webkit-mask-image:${mk};mask-image:${mk}"></i></div>
                  <div class="nm">${esc(x.name).toUpperCase()}</div><div class="ct">${x.count} CARD${x.count === 1 ? '' : 'S'}</div></div>`;
              }).join('')}</div></div>`).join('')}</div></div>`).join('');
        html += `<div class="col-wrap"><div class="col-row"><div class="col-stats"><div class="col-hdr"><h3>MY COLLECTION</h3><h4>${d.decks.length} PACKS · ${total} CARDS</h4></div>
            <div class="st"><i style="background:linear-gradient(135deg,#EB0C6D 0%,#FFF100 34%,#50B048 67%,#00BFF3 100%);-webkit-mask-image:url('/ui/sys_collection_card_outline');mask-image:url('/ui/sys_collection_card_outline')"></i><div><b>${total}</b><small>/${total}</small></div></div>
            <div class="st o-click" data-a="mn-go" data-to="badges" title="Badges"><i style="width:150px;height:170px;-webkit-mask-image:url('/ui/icon_badgecount');mask-image:url('/ui/icon_badgecount')"></i><div><b>${badgesCache ? badgesCache.reduce((a, g) => a + g.unlocked, 0) : '…'}</b><small>/${badgesCache ? badgesCache.reduce((a, g) => a + g.badges.length, 0) : 224}</small></div></div>
            <div class="col-tip" style="font-size:28px;letter-spacing:.1em;color:#b8b8c8;line-height:1.5">TAP ANY PACK TO BROWSE CARDS.<br>TAP A CARD TO EXPAND &amp; PLAY IT.</div></div>${groups}</div></div>`;
      }
    }
    const root = layer('mn-root');
    if (scr === 'decks') html += `<div class="col-slots">${menuSlots(state)}</div>`;
    if (root._h !== html) {
      const oldCw = root.querySelector('.col-wrap');
      const sx = oldCw ? oldCw.scrollLeft : 0, sy = oldCw ? oldCw.scrollTop : 0;
      setHtml(root, html);
      const cw = root.querySelector('.col-wrap');
      if (cw) { if (sx) cw.scrollLeft = sx; if (sy) cw.scrollTop = sy; }
    }
    const cw = root.querySelector('.col-wrap');
    if (scr === 'settings' && !stage.querySelector('[data-sl]')?._drag) bindSliders();
    if (scr === 'mixes') bindMixRows(root);
    if (cw && !cw._wheel) { cw._wheel = true; cw.addEventListener('wheel', e => { if (!document.body.classList.contains('fold-tall') && !document.body.classList.contains('ui-hyper')) { cw.scrollLeft += e.deltaY + e.deltaX; e.preventDefault(); } }, { passive: false }); }
  }

  // ---- Menu_DeckVerification (Menu_DeckBuilder): stack your deck on the board; the five stacks count as one deck ----
  // ClashConfig deck rules (imported): the full deck (duplicates allowed) or the half deck (no duplicates), each with
  // its card count, level budget and copies; Wild and FX count as level 4. dbFull: which of the two is chosen.
  let dbState = null, dbAt = 0, dbFull = true, dbDupes = true, dbOpenSent = false;
  function deckBuilderHtml() {
    if (Date.now() - dbAt > 500) { dbAt = Date.now(); fetch('/api/deckbuilder').then(r => r.json()).then(d => { dbState = d; window.OrigUI.render(lastState); }).catch(() => {}); }
    if (!dbOpenSent) { dbOpenSent = true; post('/api/deckbuilder', { open: true }); }
    const R = TB.deckRules || { size: [0, 0], budget: [0, 0], maxCopies: [0, 0] }, ri = dbFull ? 0 : 1;
    const dbSize = R.size[ri], budget = R.budget[ri], maxCopies = R.maxCopies[dbDupes ? 0 : 1];
    const cards = (dbState?.cards || []).filter(c => c.known);
    const lv = c => c.type === 'Wild' || c.type === 'Fx' ? 4 : Math.max(1, c.power || 1);
    const level = cards.reduce((a, c) => a + lv(c), 0), over = level > budget;
    const counts = {}; cards.forEach(c => counts[c.cid] = (counts[c.cid] || 0) + 1);
    const dup = cards.find(c => counts[c.cid] > maxCopies);
    const types = ['Lead', 'Loop', 'Beat', 'Bass', 'Wild', 'Fx'].map(t => [t, cards.filter(c => c.type === t).length]);
    const status = dup || over ? ['OVER BUDGET', '#ff3b3b'] : cards.length < dbSize ? ['ADD MORE CARDS', '#fff'] : ['DECK READY', '#7dff8a'];
    const noBoard = dbState && dbState.board !== 'connected' && dbState.board !== 'off';
    return topbar(LT('Menu_DeckVerification', 'Deck check').toUpperCase(), `<img data-a="db-back" src="/ui/sys_back" alt="back" class="mn-top-ic">`, '') + `
      <div class="db-wrap">
        <div class="db-hint">${noBoard ? 'CONNECT THE DROPMIX BOARD, THEN ' : ''}STACK YOUR DECK ON THE BOARD</div>
        <div class="db-big"><b>${cards.length}</b><span>/${dbSize} CARDS</span></div>
        <div class="db-lvl" style="color:${over ? '#ff3b3b' : '#fff'}">${LU('IconSelect_StatsLevel', 'Levels: {0} of {1}', level, budget)}</div>
        <div class="db-types">${types.map(([t, n]) => `<div><img src="/ui/${CARD_SPR[t]}" alt=""><b>${n}</b></div>`).join('')}</div>
        <div class="db-status" style="color:${status[1]}">${status[0]}</div>
        ${dup ? `<div class="db-dup" data-a="db-dup"><img src="/art/${encodeURIComponent(dup.image)}" alt=""><span>${LU('Error_DuplicateCard', 'Already in the mix')}</span></div>` : ''}
      </div>
      ${drawer('deckbuilder', `${dbSize} CARDS`, `DUPLICATES: ${dbDupes ? 'YES' : 'NO'}`, true,
        [{ a: 'db-size', stops: [String(R.size[1]), String(R.size[0])], i: dbFull ? 1 : 0 }, { a: 'db-dupes', stops: ['NO', 'YES'], i: dbDupes ? 1 : 0 }])}`;
  }

  // ---- Menu_CollectionClaim: cards on the board count as Collection_InCollection / Collection_NotInCollection; ADD checks each new
  // card's signature through the board and keeps it in the local collection (data/collection.json) ----
  let clState = null, clAt = 0, clOpenSent = false;
  const clText = (k, f) => OMLoc.t(k, f);
  function locLoad() { OMLoc.load((settingsCache && settingsCache.language) || 'current'); }
  function claimHtml() {
    locLoad();
    if (Date.now() - clAt > 400) { clAt = Date.now(); fetch('/api/collection/claim').then(r => r.json()).then(d => { clState = d; window.OrigUI.render(lastState); }).catch(() => {}); }
    if (!clOpenSent) { clOpenSent = true; post('/api/collection/claim', { open: true }); }
    const d = clState || { inCollection: 0, notInCollection: 0, cards: [], maxPerSlot: 30, maxTotal: 150 };
    const noBoard = clState && clState.board !== 'connected';
    const expl = clText('Collection_ClaimExplanation', 'Put cards on the board to see which ones are already in your collection (up to {0} per slot, {1} in all).\n\nPress ADD to add the rest.')
      .replace('{0}', d.maxPerSlot).replace('{1}', d.maxTotal);
    const canAdd = !d.busy && d.notInCollection > 0 && !noBoard;
    const msg = d.busy ? clText('Collection_AddingCards', 'Reading your cards — leave them on the board until this finishes.')
      : noBoard ? 'CONNECT THE DROPMIX BOARD TO ADD CARDS.' : (d.message || '');
    const thumbs = [0, 1, 2, 3, 4].map(k => `<div class="cl-slot">${d.cards.filter(c => c.slot === k).map(c => c.image
        ? `<div class="cl-card${c.owned ? ' own' : ''}"><img src="/art/${encodeURIComponent(c.image)}?v=${(lastState.gate && lastState.gate.cards && lastState.gate.cards.version) || 0}" alt="" draggable="false"></div>`
        : `<div class="cl-card"><span>?</span></div>`).join('')}</div>`).join('');
    const gate = !!(lastState.gate && lastState.gate.needCards);
    return topbar(clText('Menu_CollectionClaim', 'My cards').toUpperCase(), gate ? '' : `<img data-a="cl-back" src="/ui/sys_back" alt="back" class="mn-top-ic">`, '') + `
      ${gate ? `<div class="cl-gate">Welcome to OpenMix. Connect your DropMix board and add at least one of your cards to start.</div>` : ''}
      <div class="cl-wrap">
        <div class="cl-expl">${locHtml(expl)}</div>
        <div class="cl-counts">
          <div><b>${d.inCollection}</b><span>${esc(clText('Collection_InCollection', 'Owned'))}</span></div>
          <div><b>${d.notInCollection}</b><span>${esc(clText('Collection_NotInCollection', 'New'))}</span></div>
        </div>
        <div class="cl-add${canAdd ? '' : ' off'}" data-a="cl-add">${esc(clText('Collection_ClaimCards', 'ADD'))}</div>
        <div class="cl-msg${d.error && !d.busy ? ' err' : ''}">${esc(msg)}${!d.busy && !d.error && d.newCards > 0 && d.message ? `<br><b>${esc(clText('Collection_NewCards', '{0} added').replace('{0}', d.newCards))}</b>` : ''}</div>
        <div class="cl-slots">${thumbs}</div>
        <div class="cl-total">${d.collection ?? 0} CARDS REGISTERED</div>
        ${(() => { const cc = ccDetails(); return cc.owned > cc.downloaded ? `<div class="cl-add cl-dl" data-a="cc-dl">${esc(clText('Menu_Settings_CardCacheDownloadCollection', 'Get my cards').toUpperCase())}</div>` : ''; })()}
      </div>`;
  }

  // ---- Walkthrough_TutorialEntry (Walkthrough): the host runs the voiced steps; the table shows the step's text
  // (kioskFlowText), the last card played (8 s, then a 2 s fade), the lit slot, the scene's highlights and the Set Up popup ----
  let wtOfferChecked = false;
  const wtText = (k, f) => OMLoc.t(k, f);
  const WT_COL = { Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Lead: '#FFF100', Wild: '#ffffff' };
  function walkHtml(state) {
    const w = state.walk;
    if (!w) return '';
    locLoad();
    const on = new Set(w.on || []), tops = (state.pads || []).map(p => p.top);
    let h = '';
    if (on.has('removecards')) h += `<div class="wt-flow">${esc(wtText('Walkthrough_RemoveCards', 'Clear the board to begin'))}</div>`;
    else if (w.text) h += `<div class="wt-flow">${locHtml(wtText(w.text, w.textValue || ''))}</div>`;
    if (w.lastCard) h += `<div class="wt-last" style="animation:wt-fade ${w.lastFull + w.lastFade}s linear forwards;--hold:${(w.lastFull / (w.lastFull + w.lastFade) * 100).toFixed(1)}%" data-k="${w.lastCardId}">${esc(w.lastCard).toUpperCase()}</div>`;
    if (on.has('hint') && !on.has('removecards')) h += `<div class="wt-hint">Swap cards in and out, or press the board's button to shake up the mix.</div>`;
    // callouts for the scene objects the step switches on
    const callout = (label, inner) => `<div class="wt-call"><div class="lb">${esc(label).toUpperCase()}</div><div class="row">${inner}</div></div>`;
    const icons = tops.filter(Boolean);
    if (on.has('playlist') || on.has('playlistDetail'))
      h += callout(wtText('Collection_Playlist', 'Playlist'), [...new Set(icons.map(c => c.icon))].map(ic => `<div class="it"><i style="-webkit-mask-image:url('/ui/${ic}');mask-image:url('/ui/${ic}')"></i><span>${esc(DECK_NAME[ic] || ic)}</span></div>`).join('') || ['sweets', 'highness', 'theblade'].map(ic => `<div class="it"><i style="-webkit-mask-image:url('/ui/${ic}');mask-image:url('/ui/${ic}')"></i><span>${esc(DECK_NAME[ic] || ic.toUpperCase())}</span></div>`).join(''));
    else if (on.has('levels'))
      h += callout(wtText('Collection_Power', 'Level'), [1, 2, 3].map(n => `<div class="it"><img src="/ui/shadow_power_${n}" alt=""><span>${n}</span></div>`).join(''));
    else if (on.has('instruments') || on.has('instruments2'))
      h += callout(wtText('Walkthrough_InstrumentIcons', 'Instrument'), [...new Set(icons.flatMap(c => (c.instruments || []).map(x => String(x).toLowerCase())))].filter(x => INSTR.includes(x))
        .map(x => `<div class="it"><i style="-webkit-mask-image:url('/ui/instrument_${x}');mask-image:url('/ui/instrument_${x}')"></i><span>${x.toUpperCase()}</span></div>`).join(''));
    else if (on.has('fx') || on.has('fx2'))
      h += callout('FX', `<div class="it"><img src="/ui/sys_fx_card" alt="" style="height:170px"></div>`);
    if (on.has('modes'))
      h += `<div class="wt-modes"><div class="lb">${esc(wtText('Walkthrough_GameModes', 'Ways to play')).toUpperCase()}</div><div class="row">${visibleModes().filter(x => x.id !== 'lanes').map(x =>   // the scene's tutorial_<mode>_overview images
        `<div class="md${on.has(x.id) ? ' on' : ''}"><img src="/ui/tutorial_${x.id}_overview" alt=""><span>${x.label}</span></div>`).join('')}</div></div>`;
    if (w.popup === 'setup')
      h += `<div class="pz" style="z-index:68"><div class="dim"></div><div class="wt-pop"><div class="hd">${esc(wtText('Walkthrough_Setup', 'Before you start')).toUpperCase()}</div>
        <p>${esc(wtText('Walkthrough_DevicePlacement', 'Keep your phone or tablet on the board while you play.'))}</p>
        <div class="bt"><span data-a="wt-test">${esc(wtText('Walkthrough_TestSound', 'Sound check')).toUpperCase()}</span><span data-a="wt-pop">${esc(wtText('Walkthrough_Continue', 'Continue')).toUpperCase()}</span></div></div></div>`;
    if (w.skip) h += `<div class="wt-skip" data-a="wt-skip">${esc(wtText('Tutorial_FirstTime_DontWatch', 'Skip')).toUpperCase()}</div>`;
    return h;
  }
  // effects on the table itself: the lit slot (slotEffect in the slot's colour), the Save Mix button, levels / art rings
  function walkFx(state) {
    const w = state.walk, on = new Set((w && w.on) || []);
    stage.querySelectorAll('.wt-lit').forEach(el => { if (!w || +el.dataset.wt !== w.slot) { el.classList.remove('wt-lit'); el.removeAttribute('data-wt'); } });
    if (w && w.slot >= 0) {
      const el = stage.querySelectorAll('.o-slots .o-slot')[w.slot];
      if (el && !el.classList.contains('wt-lit')) { el.classList.add('wt-lit'); el.dataset.wt = w.slot; el.style.setProperty('--wt', WT_COL[w.slotType] || '#fff'); }
    }
    stage.querySelectorAll('.mx-save').forEach(b => b.classList.toggle('wt-ring', on.has('savemix')));
    stage.querySelectorAll('.o-slots .o-slot .vu').forEach(v => v.classList.toggle('wt-ring', on.has('levels')));
    stage.querySelectorAll('.o-slots .o-slot .art').forEach(v => v.classList.toggle('wt-ring', on.has('playlist') || on.has('instruments')));
  }

  // ---- GameOver_Leaderboard panel (34_puzzle_scores): rainbow border, trash to reset, place / score / name / difficulty ----
  let scoresOpen = false, textView = null;
  // Settings text pages (credits / EULA / privacy): <font="Avenir-Heavy">…</font> lines become headings
  function textViewHtml() {
    if (!textView) return '';
    const title = { 'openmix-about': 'ABOUT OPENMIX', 'openmix-privacy': 'OPENMIX PRIVACY', 'openmix-licenses': 'OPENMIX LICENCES',
      credits: 'DROPMIX CREDITS (ORIGINAL GAME)', eula: 'DROPMIX EULA (ORIGINAL GAME)', privacy: 'DROPMIX PRIVACY POLICY (ORIGINAL GAME)' }[textView.t];
    const body = esc(textView.txt).replace(/&lt;font=&quot;Avenir-Heavy&quot;&gt;([\s\S]*?)&lt;\/font&gt;/g, '<b>$1</b>').replace(/&lt;[^&]*&gt;/g, '').replace(/\n/g, '<br>');
    return `<div class="pz" style="z-index:66"><div class="dim" data-a="tv-x"></div><div class="tv"><img class="x" data-a="tv-x" src="/ui/sys_close" alt="close"><div class="hd">${title}</div><div class="bd">${body}</div></div></div>`;
  }
  // deck display names come from the imported deck list (the game's own card-set tables), not from this file
  const DECK_NAME = {};
  fetch('/api/decks').then(r => r.json()).then(d => { for (const x of d.decks || []) DECK_NAME[x.icon] = String(x.name || x.icon).toUpperCase(); }).catch(() => {});
  function scoresHtml(m) {
    if (!scoresOpen || !(m.id === 'party' || m.id === 'lanes' || m.id === 'overdrive' || m.id === 'showdown')) return '';
    const sfx = n => ['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10 < 4 ? n % 10 : 0] || 'th';
    const sub = e => m.id === 'lanes' ? (e.hard ? 'FEVER' : 'NORMAL')
      : m.id === 'overdrive' ? `${esc(e.speed || 'Normal').toUpperCase()} · WAVE ${e.wave || 1}${e.players ? ` · ${e.players}P` : ''}`
      : m.id === 'showdown' ? `${e.wins || 0} WIN${e.wins === 1 ? '' : 'S'}${e.players ? ` · ${e.players}P` : ''}`
      : `${esc(e.difficulty || '').toUpperCase()}${e.players ? ` · ${e.players} PLAYER${e.players === 1 ? '' : 'S'}` : ''}`;
    const rows = (m.leaderboard || []).map((e, i) => `<div class="hs-row"><span class="pl">${i + 1}<sup>${sfx(i + 1)}</sup></span><b>${e.score.toLocaleString()}</b>
      <span class="nm">${esc(DECK_NAME[String(e.name || '').toLowerCase()] || e.name || '').toUpperCase()}<small>${sub(e)}</small></span></div>`).join('');
    return `<div class="pz" style="z-index:65"><div class="dim" data-a="hs-x"></div><div class="hs"><img class="x" data-a="hs-x" src="/ui/sys_close" alt="close">
      <div class="hd"><img data-a="hs-reset" src="/ui/sys_delete" alt="reset">${LU('GameOver_Leaderboard', 'BEST SCORES')}</div><div class="ls">${rows || '<div style="padding:60px;text-align:center;color:#888">NO SCORES YET</div>'}</div></div></div>`;
  }

  // ---- badges: shield = card art (or icon) through badge_fill, rim from badge_frame; locked ones greyed ----
  let badgesCache = null, badgesAt = 0, badgeDeck = 'sweets', badgeSeen = 0;
  const shield = (b, size) => `<div class="bdg${b.done ? ' on' : ''}" style="width:${size}px;height:${size}px">
      <div class="art" style="${b.image ? `background-image:url('/art/${encodeURIComponent(b.image)}')` : `background:#2a2a2a`}">${!b.image && b.icon ? `<i style="-webkit-mask-image:url('/ui/${b.icon}');mask-image:url('/ui/${b.icon}')"></i>` : ''}</div><b class="fr"></b></div>`;
  function badgesHtml() {
    if (!badgesCache || Date.now() - badgesAt > 4000) { badgesAt = Date.now(); fetch('/api/badges').then(r => r.json()).then(d => { badgesCache = d; window.OrigUI.render(lastState); }).catch(() => {}); }
    const all = badgesCache || [], g = all.find(x => x.playlist === badgeDeck) || all[0];
    return topbar('BADGES', backBtn('decks'), '') + `<div class="bd-decks">${all.map(x => `<div class="${x.playlist === (g && g.playlist) ? 'on' : ''}" data-a="bdg-deck" data-p="${x.playlist}">
        <i style="-webkit-mask-image:url('/ui/${x.playlist}');mask-image:url('/ui/${x.playlist}')"></i><small>${x.unlocked}/${x.badges.length}</small></div>`).join('')}</div>
      <div class="bd-grid">${g ? g.badges.map(b => `<div class="bd-cell">${shield(b, 190)}<div><b>${esc(b.title).toUpperCase()}</b><span>${esc(b.text)}</span>
        ${b.done ? '<em>UNLOCKED</em>' : b.count > 1 ? `<em>${b.progress}/${b.count}</em>` : ''}</div></div>`).join('') : ''}</div>`;
  }
  // unlock pop-up (badges pop centre-bottom: rainbow shield + title)
  function badgePopHtml(state) {
    const list = state.badges || [];
    const u = list.length ? list[list.length - 1] : null;
    if (!u) return '';
    if (u.id > badgeSeen) { badgeSeen = u.id; badgesCache = null; }
    return `<div class="bd-pop">${shield({ ...u, done: true }, 170)}<div><small>BADGE UNLOCKED</small><b>${esc(u.title).toUpperCase()}</b><span>${esc(u.text)}</span></div></div>`;
  }

  // ---- GUIDE (TutorialViewer): the original's tutorials, slide images and texts (data/guide.json + the text table) ----
  let guideData = null, guideSel = 2, guideSlide = 0, guideWantTitle = null;
  const locText = k => OMLoc.t(k, '');
  const locHtml = t => OMLoc.rich(t);
  const OVERDRIVE_GUIDE = [
    { header: true, title: 'OPENMIX MODES' },
    {
      title: 'Overdrive (1–4 Players)',
      slides: [
        {
          images: ['sys_overdrive'],
          texts: [
            'OVERDRIVE is a fast-paced 1–4 player Beat-Bomb & Hype Showdown!',
            'A live fuse ticks down while the DropMix mix plays. Complete the active challenge before the fuse hits zero to defuse the bomb and pass it to the next DJ!',
            'Play Solo Survival to chase the High Score Leaderboard, or battle 2–4 DJs locally on the board and over Wi-Fi phone remotes.'
          ]
        },
        {
          images: ['sys_yellow_card', 'sys_red_card', 'sys_blue card', 'sys_green_card'],
          texts: [
            'DEFUSE THE FUSE: Each turn calls a live DropMix challenge — drop a matching Card Color, hit the glowing Target Slot, play a Level 2+ or 3+ card, overpower an occupied slot, play a called Instrument, clear a slot, or smash the DropMix Button!',
            'Be careful: dropping a card that misses the challenge trims 1.5s off the fuse!'
          ]
        },
        {
          images: ['sys_wild_card'],
          texts: [
            'SPEED, STREAKS & WILD OVERDRIVE: Defuse quickly for LIGHTNING (+150) or CLUTCH (+75) bonuses, multiplied up to ×4 by your defuse streak!',
            'Drop a WILD card on any card challenge for an instant defuse +150 WILD BONUS!',
            'Hit a 5-defuse streak to heal +1 lost heart!'
          ]
        },
        {
          images: ['shadow_dm_button'],
          texts: [
            'LIVES & ONLINE REMOTE: If the fuse hits zero, the beat drops — you lose 1 life and reset your streak. In 2–4 player games, the last DJ standing wins the Overdrive Crown!',
            'Connect up to 4 phones over Wi-Fi to play remotely! Each remote DJ gets a live 7-card hand, can press the DropMix Button or Clear slots on cue, and can tap Swap (-1s) if stuck.'
          ]
        }
      ]
    },
    {
      title: 'Showdown (2–8 Players)',
      slides: [
        {
          images: ['sys_showdown'],
          texts: [
            'SHOWDOWN is a 2–8 player Themed Live DJ Mix-Off & Crowd Vote!',
            'DJs go head-to-head in 1v1 battles while everyone else at the table (up to 8 players!) becomes the live judging crowd.'
          ]
        },
        {
          images: ['sys_wild_card'],
          texts: [
            'BUILD TO THE THEME: Each battle reveals a creative Theme (like MIDNIGHT ROOFTOP or FINAL BOSS FIGHT) and a +150 Style Bonus twist.',
            'DJ A builds a live mix on the board or their phone before time runs out and hits LOCK MIX. Then DJ B builds their counter-mix!'
          ]
        },
        {
          images: ['shadow_dm_button'],
          texts: [
            'LIVE A/B PLAYBACK & CROWD VOTE: OpenMix plays Mix A and Mix B back-to-back automatically (or tap LISTEN A / LISTEN B to flip live)!',
            'Every spectator votes on their Wi-Fi phone (or tap VOTE on the table in local play) and sends live Hype bursts (🔥 ⚡ 👑 🕺) for bonus points!'
          ]
        },
        {
          images: ['sys_showdown'],
          texts: [
            'WIN THE CROWN: Earn points from Crowd Votes (+150 each), Style Bonus (+150), and Crowd Hype (+25 each).',
            'Play 1 or 2 full rounds across up to 8 DJs — the highest-scoring DJ takes the Showdown Championship!'
          ]
        }
      ]
    },
    {
      title: 'MixGrid (Puzzle Grid)',
      slides: [
        {
          images: ['sys_mixgrid'],
          texts: [
            'MIXGRID is a musical 7×7 path-linking puzzle!',
            'Drag your finger across neighboring tiles that your active card satisfies (matching color, level, or instrument) to clear requests, drop the card into the live mix, and build your multiplier up to ×8!'
          ]
        },
        {
          images: ['sys_yellow_card', 'sys_red_card', 'sys_blue card', 'sys_green_card'],
          texts: [
            'Tap the Swap card on the right to switch your active card anytime, complete each round’s Goal to trigger the double-points Encore, and hit Pause anytime to restart or pick another level.'
          ]
        }
      ]
    },
    { header: true, title: 'OPENMIX FEATURES' },
    {
      title: 'Smart Mix (Harmonic & BPM)',
      slides: [
        {
          images: ['sys_wild_card'],
          texts: [
            'SMART MIX (✨ SMART) helps you pick cards that sound amazing together in Freestyle — no music theory required!',
            'Open Digital Cards and tap ✨ SMART (or tap ✨ on the Wi-Fi Phone DJ Remote). OpenMix automatically filters cards that fit your active slot and floats the best musical matches to the top.',
            'PRO TIP: Tap 🎲 MIX while ✨ SMART is selected to drop an instant harmonically matched 5-card mashup!'
          ]
        },
        {
          images: ['sys_yellow_card', 'sys_red_card', 'sys_green_card'],
          texts: [
            'WHAT DO "HARMONIC" & "KEY MATCH" MEAN? DJs use the Camelot Wheel to match musical keys that blend without clashing notes:',
            '✨ PERFECT — Same musical key (or its relative Major/Minor partner, like C Major & A Minor) AND a closely matching tempo. Almost guaranteed to sound seamless!',
            '✨ HARMONIC — Adjacent key on the Camelot Wheel (±1 step, sharing 6 of 7 notes). Creates smooth, pro-DJ mashups with natural energy.',
            '✨ KEY MATCH — Exact or relative key match even if the song’s original BPM is faster or slower (OpenMix smoothly time-stretches it to fit your mix).'
          ]
        },
        {
          images: ['sys_blue card'],
          texts: [
            'WHAT DO "BPM LOCK" & "GROOVE FIT" MEAN? BPM stands for Beats Per Minute (the speed of the song):',
            '✨ BPM LOCK — The card’s natural tempo is within ±8% of your current mix BPM (or exact double-time / half-time, like 70 ↔ 140 BPM). Because OpenMix barely has to stretch it, drums and vocals sound extra crisp and punchy!',
            '✨ GROOVE FIT — A Beat card within ±16% of your current mix tempo, keeping the rhythm tight and natural.'
          ]
        }
      ]
    },
    {
      title: 'Controller (PS5 & Xbox)',
      slides: [
        {
          images: ['shadow_dm_button'],
          texts: [
            'PLUG & PLAY CONTROLLER SUPPORT: Connect any PS5 DualSense, PS4 DualShock, or Xbox controller over USB or Bluetooth on Windows PC (or Bluetooth on Android).',
            'OpenMix automatically detects your controller type and shows matching PlayStation (✕ ○ □ △ L1/R1 L2/R2) or Xbox (A B X Y LB/RB LT/RT) button prompts in the bottom-left bar.',
            'Press L3 or R3 (click either thumbstick) — or click the controller bar — anytime for a quick on-screen cheat sheet!'
          ]
        },
        {
          images: ['sys_yellow_card', 'sys_red_card', 'sys_blue card', 'sys_green_card'],
          texts: [
            'FREESTYLE MIXING CONTROLS:',
            '• D-Pad ◀ / ▶ or Left Stick ◀ / ▶ — Select Slot 1–5 (glowing cyan outline).',
            '• D-Pad ▲ / ▼ or Left Stick ▲ / ▼ — Live Slot Volume Fader.',
            '• ✕ (PS) / A (Xbox) — Open Digital Cards for the selected slot.',
            '• □ (PS) / X (Xbox) — Mute / Unmute selected slot  ·  △ (PS) / Y (Xbox) — Clear selected slot.',
            '• R1 (PS) / RB (Xbox) — Trigger DropMix transition  ·  Options / Menu — Toggle Pause.'
          ]
        },
        {
          images: ['sys_wild_card'],
          texts: [
            'LIVE DJ FX, BPM, KEY & RECORDING:',
            '• Hold L2 (PS) / LT (Xbox) — Live Low-Pass FILTER sweep.',
            '• Hold R2 (PS) / RT (Xbox) — Live Bit-CRUSH grit.',
            '• Hold L2 + R2 (LT + RT) — Live Dub ECHO delay (release to snap back clean!).',
            '• Right Stick ▲ / ▼ — Nudge BPM (±2)  ·  Right Stick ◀ / ▶ — Step Musical Key (±1).',
            '• Create (PS) / View (Xbox) — Start / Stop ● REC Live WAV Audio Recording.'
          ]
        },
        {
          images: ['sys_overdrive'],
          texts: [
            'DIGITAL CARDS DRAWER CONTROLS: Use D-Pad / Left Stick to browse cards, ✕ / A to drop a card, L1 / R1 (LB / RB) to switch the target slot, □ / X to toggle ✨ SMART, △ / Y to drop a Smart/Surprise Mix, and ○ / B to close.',
            'VISUALIZER SCREENSAVER CONTROLS: Press L1 / LB on Freestyle to launch the Visualizer. Inside the Visualizer, press ◀ / ▶ to switch the spotlighted card, L1 / LB to cycle Visualizer styles, R1 / RB for a DropMix transition, and ○ / B to exit.'
          ]
        }
      ]
    },
    {
      title: 'Live Recorder & Full Sync',
      slides: [
        {
          images: ['shadow_dm_button'],
          texts: [
            'LIVE SESSION AUDIO RECORDER (● REC): Tap ● REC in the Freestyle top bar (or press Create / View on a controller, or ● REC on the Phone DJ Remote) to record your live mix in real time.',
            'Every card drop, volume fader sweep, momentary FX pad, transition, and BPM/Key change is captured cleanly to uncompressed .wav audio (saved in Documents/OpenMix Recordings on PC and Downloads/OpenMix on Android).'
          ]
        },
        {
          images: ['sys_bluetooth'],
          texts: [
            'FULL ECOSYSTEM SYNC (PC + PHONE + WATCH + TV):',
            '• Wear OS Watch: OpenMix PC automatically broadcasts over Wi-Fi so your Pixel Watch discovers "Windows PC" just like your Phone and Google TV.',
            '• Phone Wireless DJ Deck: Join from any phone browser and tap 🎛️ in Freestyle for 5-slot live faders, Mute/Clear, momentary FX pads (FILTER / CRUSH / ECHO / WAH), remote ● REC, and ✨ SMART harmonic matches!'
          ]
        }
      ]
    }
  ];
  function guideHtml() {
    locLoad();
    if (!guideData) { guideData = []; fetch('/api/guide').then(r => r.json()).then(d => { guideData = [...(Array.isArray(d) ? d : []), ...OVERDRIVE_GUIDE]; if (guideWantTitle) { const idx = guideData.findIndex(x => x.title === guideWantTitle); if (idx >= 0) { guideSel = idx; guideSlide = 0; } guideWantTitle = null; } window.OrigUI.render(lastState); }).catch(() => { guideData = [...OVERDRIVE_GUIDE]; if (guideWantTitle) { const idx = guideData.findIndex(x => x.title === guideWantTitle); if (idx >= 0) { guideSel = idx; guideSlide = 0; } guideWantTitle = null; } window.OrigUI.render(lastState); }); }
    else if (guideWantTitle && guideData.length) { const idx = guideData.findIndex(x => x.title === guideWantTitle); if (idx >= 0) { guideSel = idx; guideSlide = 0; } guideWantTitle = null; }
    const items = guideData || [], cur = items[guideSel] || {}, sl = (cur.slides || [])[guideSlide];
    const list = items.map((t, i) => t.header ? `<div class="gd-h">${locHtml(locText(t.title) || t.title).toUpperCase()}</div>`
      : `<div class="gd-i${i === guideSel ? ' on' : ''}" data-a="gd-pick" data-i="${i}">${locHtml(locText(t.title) || t.title)}</div>`).join('');
    const body = cur.video ? `<div class="gd-txt" style="text-align:center;margin-top:200px">${locHtml(locText(cur.title) || cur.title)}<br><br><span style="color:#888">The video guides aren't included in this port.</span></div>`
      : sl ? `<div class="gd-imgs">${(sl.images || []).map(n => `<img src="/ui/${encodeURIComponent(n)}" alt="">`).join('')}</div>
             <div class="gd-txt">${sl.texts.map(k => `<p>${locHtml(locText(k) || k)}</p>`).join('')}</div>
             <div class="gd-nav"><span data-a="gd-prev" class="${guideSlide > 0 ? '' : 'off'}">‹</span><div class="dots">${cur.slides.map((x, i) => `<i class="${i === guideSlide ? 'on' : ''}"></i>`).join('')}</div><span data-a="gd-next" class="${guideSlide < cur.slides.length - 1 ? '' : 'off'}">›</span></div>` : '';
    return topbar('GUIDE', backBtn('main'), '') + `<div class="gd-list">${list}</div><div class="gd-view">${body}</div>`;
  }

  // ---- board connection UI (BoardConnectPanel, BoardBatteryDisplay, BoardBatteryInfoPopup, UnknownCardError) ----
  let bdPanel = false, bdPanelAuto = false, bdPopup = null, bdForcedSeen = false;
  const boardIcon = st => {
    const b = st.board || {};
    if (!b.enabled) return '';
    if (b.state !== 'connected') return `<img data-a="bd-open" src="/ui/sys_bluetooth" class="mn-top-ic bd-pulse" alt="board" title="Connect the DropMix board">`;
    if (b.battery >= 0) {
      const col = b.batteryCritical ? '#ff3b3b' : b.batteryLow ? '#ffbe0b' : '#50e380';
      return `<span data-a="bd-batt" class="bd-pill" title="DropMix board battery"><i style="background:${col}"></i>${b.battery}%</span>`;
    }
    return '';
  };
  function drawBoardUi(state) {
    const b = state.board || {};
    let el = document.getElementById('bd-layer');
    if (!el) { el = document.createElement('div'); el.id = 'bd-layer'; }
    if (stage.lastElementChild !== el) stage.appendChild(el);
    if (!bdPanelAuto && b.enabled && b.state !== 'connected') { bdPanelAuto = true; bdPanel = true; }
    if (b.state === 'connected' && bdPanel) bdPanel = false;               // auto-dismiss once the board is ready
    if (b.forcedOff && !bdForcedSeen) { bdForcedSeen = true; bdPopup = 'forced'; }
    if (b.state === 'connected') bdForcedSeen = false;
    let html = '';
    // battery: shown while connected and low (always in Settings); blinks when critical
    if (b.state === 'connected' && b.batteryLevel >= 0 && (b.batteryLow || window.__menu === 'settings')) {
      const lv = Math.max(0, Math.min(1, b.batteryLevel)), hue = Math.round(Math.max(0, Math.min(1, (lv - .25) / .5)) * 120);
      html += `<div class="bd-batt${b.batteryCritical ? ' crit' : ''}" data-a="bd-batt" title="DropMix board battery"><i style="width:${Math.round(lv * 100)}%;background:hsl(${hue},85%,50%)"></i></div>`;
    }
    // unknown cards (> 2 s in a slot): an error button per slot
    if ((b.unknownSlots || []).length)
      html += `<div class="bd-unk">${b.unknownSlots.map(k => `<span data-a="bd-unknown"><img src="/ui/warning" alt="">SLOT ${k + 1}: UNKNOWN CARD</span>`).join('')}</div>`;
    // the connect panel (05_connect)
    if (bdPanel && b.enabled) {
      // BoardConnectPanel texts per connection state (Menu_Searching/PressToConnect, MoveDeviceReason/MoveDevice,
      // ConnectionError/ConnectionErrorRetry — tap to retry)
      const st = b.state, retry = st === 'failed' || st === 'outofrange';
      const l1 = st === 'outofrange' ? LU('Menu_MoveDeviceReason', 'Board too far away') : st === 'failed' ? LU('Menu_ConnectionError', 'Board connection failed')
        : st === 'lost' ? LU('Menu_BoardDisconnected', 'Board connection lost') : LU('Menu_Searching', 'Looking for the board…');
      const l2 = st === 'outofrange' ? LU('Menu_MoveDevice', 'Bring this device nearer to the board') : st === 'failed' ? LU('Menu_ConnectionErrorRetry', 'Tap to try again')
        : LU('Menu_PressToConnect', 'Then press <sprite name="dropmix"> on the board');
      html += `<div class="pz" style="z-index:75"><div class="dim" data-a="bd-close"></div><div class="bd-panel"${retry ? ' data-a="bd-retry" style="cursor:pointer"' : ''}><img class="x" data-a="bd-close" src="/ui/sys_close" alt="close">
        <div class="ex">!</div><div class="l1">${l1}</div>
        <div class="l2"${retry ? ' style="font-size:60px"' : ''}>${l2}</div>
        <div class="l3">Close any other DropMix app first: the board takes one connection at a time.</div></div></div>`;
    }
    const pop = { forced: 'THE BOARD DISCONNECTED BECAUSE ITS BATTERIES ARE LOW. PUT IN FRESH BATTERIES TO KEEP PLAYING.',
                  batt: LU('Popup_BatteryInfo', 'Board battery: {0}', b.battery >= 0 ? b.battery + '%' : '—'),
                  unknown: 'THIS CARD ISN\'T IN YOUR IMPORTED CARD LIST.' }[bdPopup];
    if (pop) html += `<div class="pz" style="z-index:76"><div class="dim" data-a="bd-ok"></div><div class="mx-pop"><p>${pop}</p><div><span data-a="bd-ok">OK</span></div></div></div>`;
    setHtml(el, html);
  }

  // ---- quitting to the main menu: the game ends and Freestyle plays behind the menu (as at boot) ----
  const uiSfx = name => fetch('/api/uisfx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }).catch(() => {});
  const MENU_DEPTH = { main: 0, modes: 1, cards: 1, mixes: 1, guide: 1, settings: 1, decks: 2, deckbuilder: 2, claim: 2, badges: 2 };
  let camTimer = null, pendingCam = null, camRaf = 0;
  function triggerCam(dir) {
    if (!dir) return;
    cancelAnimationFrame(camRaf);
    stage.classList.remove('cam-down', 'cam-up', 'cam-fwd', 'cam-back');
    camRaf = requestAnimationFrame(() => {
      camRaf = requestAnimationFrame(() => {
        stage.classList.add('cam-' + dir);
        clearTimeout(camTimer);
        camTimer = setTimeout(() => stage.classList.remove('cam-' + dir), 700);
      });
    });
  }
  function goMain() {
    window.__menu = 'main'; stage.innerHTML = ''; stage._mode = null;
    if ((lastState.mode || {}).id !== 'freestyle') post('/api/mode', { mode: 'freestyle' });
    window.OrigUI.render(lastState);
    triggerCam('up');
  }
  // ---- YES/NO popup (the original's PopupYesNo look: black panel, white border) ----
  let cfYes = null;
  function confirmBox(text, onYes) {
    cfYes = onYes;
    let el = document.getElementById('cf-layer');
    if (!el) { el = document.createElement('div'); el.id = 'cf-layer'; }
    stage.appendChild(el);
    el.innerHTML = `<div class="pz" style="z-index:70"><div class="dim" data-a="cf-no"></div><div class="mx-pop"><p>${esc(text)}</p>
      <div><span data-a="cf-yes">YES</span><span data-a="cf-no">NO</span></div></div></div>`;
  }
  function startWalk() { window.__menu = null; stage.innerHTML = ''; stage._mode = null; post('/api/walkthrough/start', {}); }
  function closeConfirm() { cfYes = null; document.getElementById('cf-layer')?.remove(); }

  // "Connect a phone" help, reachable from the Wi-Fi icon in every top bar: shows the address and port to open on a
  // phone. Rendered on <body> (not the transformed menu stage) so it centres in the real viewport at any window size.
  function connectBox() {
    if (!document.getElementById('cn-style')) {
      const s = document.createElement('style'); s.id = 'cn-style';
      s.textContent = `#cn-layer{position:fixed;inset:0;z-index:9000;font-family:inherit}
        #cn-layer .cn-dim{position:fixed;inset:0;background:rgba(0,0,0,.78)}
        #cn-layer .cn-pop{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(540px,92vw);max-height:90vh;overflow-y:auto;box-sizing:border-box;padding:24px 28px;background:#121216;border-radius:18px;text-align:center;box-shadow:0 0 0 2px #ffffff2a,0 16px 48px #000d;color:#fff}
        #cn-layer .cn-body{display:flex;flex-direction:column;align-items:center}
        #cn-layer .cn-info{width:100%}
        #cn-layer .cn-h{font-size:24px;font-weight:800;letter-spacing:.12em;margin-bottom:8px}
        #cn-layer .cn-sub{font-size:14px;color:#b4b4c0;line-height:1.35;margin-bottom:12px}
        #cn-layer .cn-url{font-size:26px;font-weight:800;letter-spacing:.02em;background:#040406;border:1px solid #ffffff1c;border-radius:10px;padding:10px 14px;margin-bottom:14px;word-break:break-all}
        #cn-layer .cn-qr{margin:0 auto 12px;width:fit-content;background:#fff;padding:10px;border-radius:10px;flex:none}
        #cn-layer .cn-qr img{display:block;width:168px;height:168px;image-rendering:pixelated}
        #cn-layer .cn-alt{font-size:12px;color:#8a8a98;margin:-4px 0 12px}
        #cn-layer .cn-alt:empty{display:none}
        #cn-layer .cn-close{font:inherit;font-size:15px;font-weight:800;letter-spacing:.12em;padding:10px 34px;border-radius:40px;border:0;background:#fff;color:#000;cursor:pointer}
        @media (max-height:540px){
          #cn-layer .cn-pop{width:min(620px,92vw);padding:16px 20px;text-align:left}
          #cn-layer .cn-body{flex-direction:row;align-items:center;gap:18px}
          #cn-layer .cn-qr{margin:0;padding:8px}
          #cn-layer .cn-qr img{width:132px;height:132px}
          #cn-layer .cn-h{font-size:18px;margin-bottom:4px}
          #cn-layer .cn-sub{font-size:12px;margin-bottom:8px}
          #cn-layer .cn-url{font-size:20px;padding:8px 10px;margin-bottom:8px}
          #cn-layer .cn-alt{font-size:11px;margin:0 0 8px}
          #cn-layer .cn-close{font-size:13px;padding:8px 26px}
        }`;
      document.head.appendChild(s);
    }
    let el = document.getElementById('cn-layer');
    if (!el) { el = document.createElement('div'); el.id = 'cn-layer'; el.onclick = e => { if (e.target.closest('[data-a="cn-x"]')) el.remove(); }; }
    document.body.appendChild(el);
    const isDesk = !!(settingsCache && settingsCache.isDesktop);
    el.innerHTML = `<div class="cn-dim" data-a="cn-x"></div>
      <div class="cn-pop"><div class="cn-body">
        <div class="cn-qr" id="cn-qr"></div>
        <div class="cn-info">
          <div class="cn-h" id="cn-h">CONNECT A PHONE</div>
          <div class="cn-sub" id="cn-sub">On another device on the same Wi-Fi, open a browser and go to:</div>
          <div class="cn-url" id="cn-url">…</div>
          <div class="cn-alt" id="cn-alt"></div>
          ${isDesk ? `<div style="margin:10px 0 14px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
            <button id="cn-online-btn" style="font:inherit;font-size:13px;font-weight:900;letter-spacing:.1em;padding:9px 20px;border-radius:999px;border:1.5px solid #39FF9E;background:rgba(57,255,158,.14);color:#39FF9E;cursor:pointer">🌐 START ONLINE ROOM (INTERNET)</button>
          </div>` : ''}
          <button class="cn-close" data-a="cn-x">CLOSE</button>
        </div>
      </div></div>`;
    const nice = u => u.replace(/^https?:\/\//, '').replace(/\/$/, '');
    let lanUrls = [location.origin + '/'];
    function renderJoinTarget(url, isOnline, provider, directUrl) {
      const h = document.getElementById('cn-h');
      const sub = document.getElementById('cn-sub');
      const u = document.getElementById('cn-url');
      const q = document.getElementById('cn-qr');
      const alt = document.getElementById('cn-alt');
      if (h) h.textContent = isOnline ? '🌐 ONLINE FRIENDS ROOM' : 'CONNECT A PHONE';
      if (sub) sub.textContent = isOnline
        ? `Share this short link with friends ANYWHERE on the internet! Tap 🔇 AUDIO → 🔊 LIVE on their phone to hear your mix (${provider || 'Cloudflare'}):`
        : 'On another device on the same Wi-Fi, open a browser and go to:';
      if (u) {
        const displayUrl = nice(url);
        u.textContent = displayUrl;
        u.style.color = isOnline ? '#39FF9E' : '#fff';
        u.title = 'Tap to copy';
        u.style.cursor = 'pointer';
        u.onclick = () => {
          haptic('double');
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).catch(() => {});
          u.textContent = 'COPIED ✓  ' + displayUrl;
          setTimeout(() => { if (u) u.textContent = displayUrl; }, 1400);
        };
      }
      if (q && window.qrcode) { try { const qr = qrcode(0, 'M'); qr.addData(url); qr.make(); q.innerHTML = qr.createImgTag(6, 0); } catch { } }
      if (alt) {
        if (isOnline) {
          const extras = [];
          if (directUrl && directUrl !== url) extras.push('Direct: ' + nice(directUrl));
          extras.push('Wi-Fi: ' + nice(lanUrls[0]));
          alt.textContent = extras.join('   ·   ');
        } else {
          alt.textContent = lanUrls.length > 1 ? 'Or: ' + lanUrls.slice(1).map(nice).join('   ·   ') : '';
        }
      }
    }
    fetch('/api/info').then(r => r.json()).then(info => {
      lanUrls = (info.joinUrls && info.joinUrls.length) ? info.joinUrls : [location.origin + '/'];
      renderJoinTarget(lanUrls[0], false);
      if (isDesk) {
        const btn = document.getElementById('cn-online-btn');
        const syncOnlineBtn = st => {
          if (!btn) return;
          if (st && st.active && st.url) {
            btn.textContent = '🛑 STOP ONLINE ROOM';
            btn.style.borderColor = '#FF5570'; btn.style.color = '#FF8095'; btn.style.background = 'rgba(255,85,112,.14)';
            renderJoinTarget(st.url, true, st.provider, st.directUrl);
          } else {
            btn.textContent = '🌐 START ONLINE ROOM (INTERNET)';
            btn.style.borderColor = '#39FF9E'; btn.style.color = '#39FF9E'; btn.style.background = 'rgba(57,255,158,.14)';
            renderJoinTarget(lanUrls[0], false);
          }
        };
        fetch('/api/online/status').then(r => r.json()).then(syncOnlineBtn).catch(() => {});
        if (btn) btn.onclick = async () => {
          btn.disabled = true;
          const cur = await fetch('/api/online/status').then(r => r.json()).catch(() => ({}));
          if (cur && cur.active) {
            btn.textContent = 'STOPPING…';
            const st = await post('/api/online/stop', {}).then(r => r.json()).catch(() => ({}));
            syncOnlineBtn(st);
            showToast('ONLINE ROOM CLOSED');
          } else {
            btn.textContent = '⏳ OPENING PUBLIC TUNNEL…';
            const st = await post('/api/online/start', {}).then(r => r.json()).catch(() => ({}));
            syncOnlineBtn(st);
            if (st && st.active && st.url) {
              if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(st.url).catch(() => {});
              showToast('🌐 ONLINE ROOM LIVE & LINK COPIED!');
            } else {
              showToast((st && st.error) || 'COULD NOT START ONLINE ROOM');
            }
          }
          btn.disabled = false;
        };
      }
    }).catch(() => { const u = document.getElementById('cn-url'); if (u) u.textContent = location.host; });
  }

  // ---- boot: Ultra-smooth single-timeline GPU-composited OPENMIX -> OM + DogeManTen splash ----
  function bootSplash() {
    if (sessionStorage.getItem('om-booted')) return;
    try { sessionStorage.setItem('om-booted', '1'); } catch { }
    if (!window.__menu && (!lastState.mode || lastState.mode.id === 'freestyle')) {
      window.__menu = 'main';
      if (lastState && lastState.mode) window.OrigUI.render(lastState);
    }
    const el = document.createElement('div'); el.id = 'boot';
    el.innerHTML = `<style>
      #boot { position: fixed; inset: 0; z-index: 9999; display: flex; flex-direction: column; align-items: center; justify-content: center; cursor: pointer; overflow: hidden; contain: strict; }
      #boot .bt-bg { position: absolute; inset: 0; background: #000; will-change: opacity; }
      #boot .bt-bg::after { content: ""; position: absolute; inset: 0;
        background-image: radial-gradient(rgba(255,255,255,.15) 2px, transparent 2.6px);
        background-size: 16px 16px;
        -webkit-mask-image: radial-gradient(ellipse 68% 58% at 50% 48%, #000 0%, #0009 46%, transparent 82%);
        mask-image: radial-gradient(ellipse 68% 58% at 50% 48%, #000 0%, #0009 46%, transparent 82%); }
      #boot .bt-stage { position: relative; z-index: 1; width: min(74vw, 820px); height: min(26vh, 210px); display: grid; place-items: center; }
      #boot .bt-word { position: absolute; width: 100%; height: auto; opacity: 0; will-change: transform, opacity; transform: translate3d(0,0,0) scale3d(.94,.94,1); }
      #boot .bt-ring { position: absolute; width: 54px; height: 54px; opacity: 0; will-change: transform, opacity; }
      #boot .bt-om-wrap { position: relative; width: min(34vw, 310px); height: min(20vh, 175px); display: grid; place-items: center; pointer-events: none; }
      #boot .bt-part { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; will-change: transform, opacity; }
      #boot .bt-studio { position: relative; z-index: 1; margin-top: min(3.4vh, 28px); display: flex; align-items: center; justify-content: center; gap: 0.08em;
        font-family: var(--o-avenir, 'Avenir Next', system-ui, sans-serif); font-weight: 900; font-size: min(4.2vh, 36px); letter-spacing: .16em; color: #fff;
        opacity: 0; will-change: transform, opacity; }
      #boot .bt-vo { display: inline-block; width: 0.86em; height: 0.86em; vertical-align: -0.08em; margin: 0 0.06em 0 -0.06em; }

      /* One continuous 4.5s GPU-composited timeline — zero class-swap snaps or filter repaints */
      #boot.run .bt-bg      { animation: bt-bg 4.5s linear forwards; }
      #boot.run .bt-word    { animation: bt-word 4.5s cubic-bezier(.22,1,.36,1) forwards; }
      #boot.run .bt-ring    { animation: bt-ring 4.5s linear forwards; }
      #boot.run .bt-o-g1    { animation: bt-o-g1 4.5s cubic-bezier(.22,1,.36,1) forwards; }
      #boot.run .bt-m-g1    { animation: bt-m-g1 4.5s cubic-bezier(.22,1,.36,1) forwards; }
      #boot.run .bt-o-g2    { animation: bt-o-g2 4.5s cubic-bezier(.22,1,.36,1) forwards; }
      #boot.run .bt-m-g2    { animation: bt-m-g2 4.5s cubic-bezier(.22,1,.36,1) forwards; }
      #boot.run .bt-o-main  { animation: bt-o-main 4.5s cubic-bezier(.22,1,.36,1) forwards; }
      #boot.run .bt-m-main  { animation: bt-m-main 4.5s cubic-bezier(.22,1,.36,1) forwards; }
      #boot.run .bt-studio  { animation: bt-studio 4.5s cubic-bezier(.22,1,.36,1) forwards; }

      @keyframes bt-bg {
        0%, 84% { opacity: 1; }
        100%    { opacity: 0; }
      }
      @keyframes bt-word {
        0%      { opacity: 0; transform: translate3d(0, 6px, 0) scale3d(.94, .94, 1); }
        14%     { opacity: 1; transform: translate3d(0, 0, 0) scale3d(1, 1, 1); }
        36%     { opacity: 1; transform: translate3d(0, 0, 0) scale3d(1, 1, 1); }
        43%     { opacity: .36; transform: translate3d(0, 0, 0) scale3d(.99, .99, 1); }
        53%     { opacity: .36; transform: translate3d(0, 0, 0) scale3d(.99, .99, 1); }
        60%     { opacity: 0; transform: translate3d(0, 0, 0) scale3d(.28, .92, 1); }
        100%    { opacity: 0; transform: translate3d(0, 0, 0) scale3d(.28, .92, 1); }
      }
      @keyframes bt-ring {
        0%, 38% { opacity: 0; transform: rotate(0deg) scale3d(.85,.85,1); }
        43%     { opacity: .95; transform: rotate(90deg) scale3d(1,1,1); }
        53%     { opacity: .95; transform: rotate(360deg) scale3d(1,1,1); }
        58%     { opacity: 0; transform: rotate(460deg) scale3d(.7,.7,1); }
        100%    { opacity: 0; transform: rotate(460deg); }
      }
      @keyframes bt-o-g1 {
        0%, 54% { opacity: 0; transform: translate3d(-58%, 0, 0) scale3d(.96,.96,1); }
        61%     { opacity: .92; transform: translate3d(-24%, 0, 0) scale3d(1,1,1); }
        68%     { opacity: 0; transform: translate3d(0%, 0, 0) scale3d(1,1,1); }
        100%    { opacity: 0; }
      }
      @keyframes bt-m-g1 {
        0%, 54% { opacity: 0; transform: translate3d(58%, 0, 0) scale3d(.96,.96,1); }
        61%     { opacity: .92; transform: translate3d(24%, 0, 0) scale3d(1,1,1); }
        68%     { opacity: 0; transform: translate3d(0%, 0, 0) scale3d(1,1,1); }
        100%    { opacity: 0; }
      }
      @keyframes bt-o-g2 {
        0%, 56% { opacity: 0; transform: translate3d(-44%, 0, 0); }
        63%     { opacity: .55; transform: translate3d(-12%, 0, 0); }
        70%     { opacity: 0; transform: translate3d(0%, 0, 0); }
        100%    { opacity: 0; }
      }
      @keyframes bt-m-g2 {
        0%, 56% { opacity: 0; transform: translate3d(44%, 0, 0); }
        63%     { opacity: .55; transform: translate3d(12%, 0, 0); }
        70%     { opacity: 0; transform: translate3d(0%, 0, 0); }
        100%    { opacity: 0; }
      }
      @keyframes bt-o-main {
        0%, 55% { opacity: 0; transform: translate3d(-34%, 0, 0) scale3d(.95,.95,1); }
        63%     { opacity: 1; transform: translate3d(1.2%, 0, 0) scale3d(1.03,1.03,1); }
        69%     { opacity: 1; transform: translate3d(0, 0, 0) scale3d(1,1,1); }
        85%     { opacity: 1; transform: translate3d(0, 0, 0) scale3d(1,1,1); }
        100%    { opacity: 0; transform: translate3d(0, 0, 0) scale3d(1.14,1.14,1); }
      }
      @keyframes bt-m-main {
        0%, 55% { opacity: 0; transform: translate3d(34%, 0, 0) scale3d(.95,.95,1); }
        63%     { opacity: 1; transform: translate3d(-1.2%, 0, 0) scale3d(1.03,1.03,1); }
        69%     { opacity: 1; transform: translate3d(0, 0, 0) scale3d(1,1,1); }
        85%     { opacity: 1; transform: translate3d(0, 0, 0) scale3d(1,1,1); }
        100%    { opacity: 0; transform: translate3d(0, 0, 0) scale3d(1.14,1.14,1); }
      }
      @keyframes bt-studio {
        0%      { opacity: 0; transform: translate3d(0, 10px, 0); }
        14%     { opacity: 1; transform: translate3d(0, 0, 0); }
        36%     { opacity: 1; transform: translate3d(0, 0, 0); }
        43%     { opacity: .45; transform: translate3d(0, 0, 0); }
        53%     { opacity: .45; transform: translate3d(0, 0, 0); }
        62%     { opacity: 1; transform: translate3d(0, 0, 0); }
        83%     { opacity: 1; transform: translate3d(0, 0, 0); }
        94%     { opacity: 0; transform: translate3d(0, 8px, 0); }
        100%    { opacity: 0; transform: translate3d(0, 8px, 0); }
      }
    </style>
    <div class="bt-bg"></div>
    <div class="bt-stage">
      <svg class="bt-word" viewBox="0 0 820 150" xmlns="http://www.w3.org/2000/svg" aria-label="OPENMIX">
        <defs>
          <linearGradient id="bt-grad-word" x1="0%" y1="45%" x2="100%" y2="55%">
            <stop offset="0%" stop-color="#FFF100"/>
            <stop offset="18%" stop-color="#FFA600"/>
            <stop offset="36%" stop-color="#EB0C6D"/>
            <stop offset="53%" stop-color="#8A4BFF"/>
            <stop offset="70%" stop-color="#00BFF3"/>
            <stop offset="86%" stop-color="#19B58C"/>
            <stop offset="100%" stop-color="#50B048"/>
          </linearGradient>
        </defs>
        <text x="410" y="118" text-anchor="middle" fill="url(#bt-grad-word)"
          font-family="Avenir Next, Montserrat, Arial Black, sans-serif" font-weight="900" font-size="136" letter-spacing="-4">OPENMIX</text>
      </svg>
      <svg class="bt-ring" viewBox="0 0 64 64" fill="none">
        <circle cx="32" cy="32" r="24" stroke="rgba(255,255,255,.22)" stroke-width="5"/>
        <path d="M32 8a24 24 0 0 1 24 24" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
      </svg>
      <div class="bt-om-wrap">
        <svg class="bt-part bt-o-g1" viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg">
          <path fill="#FFFFFF" fill-rule="evenodd" d="M88 26c-38 0-68 28-68 64s30 64 68 64 68-28 68-64-30-64-68-64zm0 35c17 0 30 13 30 29s-13 29-30 29-30-13-30-29 13-29 30-29z"/>
        </svg>
        <svg class="bt-part bt-m-g1" viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg">
          <path fill="#FFFFFF" d="M116 152L178 28h40v54l38-54h42v124h-38V82l-38 56h-22V88l-38 64h-46z"/>
        </svg>
        <svg class="bt-part bt-o-g2" viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg">
          <path fill="#FF8C1A" fill-rule="evenodd" d="M88 26c-38 0-68 28-68 64s30 64 68 64 68-28 68-64-30-64-68-64zm0 35c17 0 30 13 30 29s-13 29-30 29-30-13-30-29 13-29 30-29z"/>
        </svg>
        <svg class="bt-part bt-m-g2" viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg">
          <path fill="#00BFF3" d="M116 152L178 28h40v54l38-54h42v124h-38V82l-38 56h-22V88l-38 64h-46z"/>
        </svg>
        <svg class="bt-part bt-o-main" viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="bt-go" x1="8%" y1="65%" x2="92%" y2="22%">
              <stop offset="0%" stop-color="#FFF100"/>
              <stop offset="48%" stop-color="#FF8C1A"/>
              <stop offset="100%" stop-color="#EB0C6D"/>
            </linearGradient>
          </defs>
          <path fill="url(#bt-go)" fill-rule="evenodd" d="M88 26c-38 0-68 28-68 64s30 64 68 64 68-28 68-64-30-64-68-64zm0 35c17 0 30 13 30 29s-13 29-30 29-30-13-30-29 13-29 30-29z"/>
        </svg>
        <svg class="bt-part bt-m-main" viewBox="0 0 320 180" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="bt-gm" x1="0%" y1="55%" x2="100%" y2="45%">
              <stop offset="0%" stop-color="#00BFF3"/>
              <stop offset="52%" stop-color="#35C4A0"/>
              <stop offset="100%" stop-color="#50B048"/>
            </linearGradient>
          </defs>
          <path fill="url(#bt-gm)" d="M116 152L178 28h40v54l38-54h42v124h-38V82l-38 56h-22V88l-38 64h-46z"/>
        </svg>
      </div>
    </div>
    <div class="bt-studio">
      <span>D</span><svg class="bt-vo" viewBox="0 0 40 40" fill="none"><circle cx="20" cy="20" r="15" stroke="#fff" stroke-width="6"/><circle cx="20" cy="20" r="5.5" fill="#fff"/></svg><span>GEMANTEN</span>
    </div>`;
    document.body.appendChild(el);
    let finished = false, timer = null;
    uiSfx('SplashAnim');
    const done = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      el.remove();
      const b = lastState.board || {};
      if (b.enabled && b.state !== 'connected') bdPanel = true;
      if (!window.__menu && (lastState.mode || {}).id === 'freestyle') { window.__menu = 'main'; stage.innerHTML = ''; stage._mode = null; }
      window.OrigUI.render(lastState);
    };
    el.onclick = done;
    // Double-rAF so WebView commits initial paint cleanly before starting the 60fps keyframe timeline
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (finished) return;
      el.classList.add('run');
      timer = setTimeout(done, 4560);
    }));
  }

  function wire() {
    let fTapTimes = [];
    stage.onclick = e => {
      const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
      // Crisp native Android haptic feedback per action category
      if (['start', 'eq', 'mix-save', 'sd-lock', 'sd-vote', 'sd-finishvote', 'mn-mode', 'm-next', 'f-tapbpm'].includes(a)) haptic('heavy');
      else if (['t-', 't+', 'k-', 'k+', 'tset', 'kset', 'kmode'].includes(a)) haptic('tick');
      else haptic('tap');
      // SFXCard/button_select on buttons; SFXCard/slider on the tempo/key steppers (mix save and EQ have their own)
      if (['t-', 't+', 'k-', 'k+', 'tset', 'kset'].includes(a)) uiSfx('slider_');
      else if (!['mix-save', 'eq', 'mx-export', 'mn-mix'].includes(a)) uiSfx('button_select');
      const m = lastState.mode || {};
      if (false) {}
      else if (a === 'connect') connectBox();
      else if (a === 'cn-x') document.getElementById('cn-layer')?.remove();
      else if (a === 'start') host('start');
      else if (a === 'lobby') host('lobby');
      else if (a === 'studio') post('/api/studio', { action: 'open', value: (lastState.mix || {}).studioOpen ? 0 : 1 });
      else if (a === 't-' || a === 't+') post('/api/studio', { action: 'tempoStep', value: a === 't+' ? 1 : -1 });
      else if (a === 'k-' || a === 'k+') post('/api/studio', { action: 'key', value: a === 'k+' ? 1 : -1 });
      else if (a === 'kmode') post('/api/studio', { action: 'mode' });
      else if (a === 'f-tapbpm') {
        const now = performance.now();
        if (fTapTimes.length && now - fTapTimes[fTapTimes.length - 1] > 1800) fTapTimes = [];
        fTapTimes.push(now);
        if (fTapTimes.length > 5) fTapTimes.shift();
        if (fTapTimes.length >= 2) {
          const avg = (fTapTimes[fTapTimes.length - 1] - fTapTimes[0]) / (fTapTimes.length - 1);
          const mx = (lastState && lastState.mix) || {};
          const lo = mx.minTempo || 70, hi = mx.maxTempo || 155;
          const bpm = Math.max(lo, Math.min(hi, Math.round(60000 / Math.max(250, avg))));
          post('/api/studio', { action: 'tempo', value: bpm });
        }
      }
      else if (a === 'f-rstvols') {
        fSoloSlot = -1;
        for (let i = 0; i < 5; i++) {
          post('/api/studio', { action: 'volume', slot: i, value: 0.683 });
          post('/api/studio', { action: 'volume', slot: i, part: 0, value: 0.683 });
          post('/api/studio', { action: 'volume', slot: i, part: 1, value: 0.683 });
        }
        haptic('double');
      }
      else if (a === 'f-bpm-rst') {
        const nowT = performance.now();
        if (window._fBpmDt && nowT - window._fBpmDt < 350) {
          window._fBpmDt = 0;
          const card = ((lastState && lastState.pads) || []).map(p => p && p.top).find(c => c && c.bpm > 0);
          if (card) {
            const bpm = Math.round(card.bpm);
            haptic('double');
            post('/api/studio', { action: 'tempo', value: bpm });
            showToast(`BPM RESET · ${bpm}`);
          }
        } else {
          window._fBpmDt = nowT;
        }
      }
      else if (a === 'f-dropmix') {
        haptic('heavy');
        post('/api/studio', { action: 'transition' });
        showToast('DROPMIX TRANSITION');
      }
      else if (a === 'fi-solo') {
        e.stopPropagation();
        const k = +e.target.closest('[data-k]').dataset.k;
        if (fSoloSlot === k) {
          fSoloSlot = -1;
          for (let i = 0; i < 5; i++) post('/api/studio', { action: 'volume', slot: i, value: 0.683 });
          showToast('ALL SLOTS ACTIVE');
        } else {
          fSoloSlot = k;
          for (let i = 0; i < 5; i++) post('/api/studio', { action: 'volume', slot: i, value: i === k ? 0.683 : 0 });
          showToast(`SOLO · SLOT ${k + 1}`);
        }
        haptic('heavy');
        window.OrigUI.render(lastState);
      }
      else if (a === 'fi-mute') {
        e.stopPropagation();
        const k = +e.target.closest('[data-k]').dataset.k;
        const vols = (lastState.mix && lastState.mix.volumes) || [];
        const isMuted = (vols[k] ?? 0.683) < 0.04;
        if (fSoloSlot === k) fSoloSlot = -1;
        post('/api/studio', { action: 'volume', slot: k, value: isMuted ? 0.683 : 0 });
        haptic('heavy');
        showToast(isMuted ? `UNMUTED SLOT ${k + 1}` : `MUTED SLOT ${k + 1}`);
        window.OrigUI.render(lastState);
      }
      else if (a === 'fi-print') {
        e.stopPropagation();
        if (fInfo && fInfo.card) window.OMCardPrinter?.open(fInfo.card);
      }
      else if (a === 'fi-remap') {
        e.stopPropagation();
        fInfo = null;
        openRemapperModal();
      }
      else if (a === 'f-rec') toggleLiveRecording();
      else if (a === 'f-muteall') {
        if (!fMutedAll) {
          fVolBeforeMute = Math.max(0.2, Number((settingsCache && settingsCache.music) ?? 1));
          fMutedAll = true;
          if (settingsCache) settingsCache.music = 0;
          post('/api/settings', { music: 0 });
          showToast('AUDIO MUTED');
        } else {
          fMutedAll = false;
          if (settingsCache) settingsCache.music = fVolBeforeMute;
          post('/api/settings', { music: fVolBeforeMute });
          showToast('AUDIO UNMUTED');
        }
        haptic('heavy');
        window.OrigUI.render(lastState);
      }
      else if (a === 'col-search') openCollectionSearchModal();
      else if (a === 'col-newpack') openCustomPackModal(null);
      else if (a === 'st-boarddiag') openBoardDiagnosticsModal();
      else if (a === 'st-dualboard') {
        const next = !(settingsCache && settingsCache.dualBoardMode);
        if (settingsCache) settingsCache.dualBoardMode = next;
        haptic('heavy');
        post('/api/settings', { dualBoardMode: next }).then(r => r.json()).then(d => {
          settingsCache = d;
          showToast(next ? 'DUAL BOARD MODE ON — SCANNING FOR 2ND BOARD' : 'DUAL BOARD MODE OFF');
          window.OrigUI.render(lastState);
        });
      }
      else if (a === 'st-hdmi') {
        haptic('tap');
        post('/api/hdmi/toggle', {}).then(r => r.json()).then(d => {
          if (!d.connected) showToast('PLUG IN A USB-C → HDMI TV OR MONITOR FIRST');
          else showToast(d.active ? `TV STAGE LIVE ON ${(d.name || 'HDMI TV').toUpperCase()}` : 'HDMI TV STAGE CLOSED');
          fetch('/api/settings').then(r => r.json()).then(s => { settingsCache = s; window.OrigUI.render(lastState); }).catch(() => {});
        }).catch(() => showToast('HDMI STAGE UNAVAILABLE'));
      }
      else if (a === 'st-spen') {
        const next = !(settingsCache && settingsCache.sPenAirActions);
        if (settingsCache) settingsCache.sPenAirActions = next;
        haptic('tap');
        post('/api/settings', { sPenAirActions: next }).then(r => r.json()).then(d => {
          settingsCache = d;
          showToast(next ? 'S-PEN ON · CLICK=DROPMIX · 2×=DROP · UP/DN=VOL' : 'S-PEN AIR ACTIONS OFF');
          window.OrigUI.render(lastState);
        });
      }
      else if (a === 'db-pair') openDoubleBoardPairingPrompt();
      else if (a === 'pk-open') { window.__pkDismissed = false; openPocketController(); }
      else if (a === 'st-autosync') openAutoSyncProfileModal();
      else if (a === 'pz-mode') {
        const id = e.target.closest('[data-mode]').dataset.mode;
        pauseOpen = false;
        post('/api/pause', { on: false });
        window.__menu = null; stage.innerHTML = ''; stage._mode = null;
        pendingCam = 'down';
        if (id !== 'doubleboard') closeDoubleBoardPairingPrompt();
        post('/api/mode', { mode: id }).then(() => {
          if (id === 'doubleboard') openDoubleBoardPairingPrompt();
        });
      }
      else if (a === 'tset' || a === 'kset') {
        const r = e.target.closest('.f-track').getBoundingClientRect(), mx = lastState.mix || {}, f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        if (a === 'tset') { const lo = mx.minTempo, hi = mx.maxTempo; if (hi > lo) post('/api/studio', { action: 'tempo', value: Math.round(lo + (hi - lo) * f) }); }
        else { const d = Math.round(11 * f) - circlePos(mx.key); (async () => { for (let i = 0; i < Math.abs(d); i++) await post('/api/studio', { action: 'key', value: Math.sign(d) }); })(); }
      }
      else if (a === 'wt-skip') post('/api/walkthrough/skip', {});
      else if (a === 'wt-pop') post('/api/walkthrough/popup', {});
      else if (a === 'wt-test') post('/api/walkthrough/testsound', {});
      else if (a === 'cl-back') { post('/api/collection/claim', { open: false }); clOpenSent = false; window.__menu = 'cards'; window.OrigUI.render(lastState); triggerCam('back'); }
      else if (a === 'cl-add') { if (clState) clState.busy = true; window.OrigUI.render(lastState); post('/api/collection/claim/add', {}).then(r => r.json()).then(d => { if (d && 'busy' in d) clState = d; clAt = 0; window.OrigUI.render(lastState); }).catch(() => {}); }
      else if (a === 'db-back') { post('/api/deckbuilder', { open: false }); dbOpenSent = false; window.__menu = 'cards'; window.OrigUI.render(lastState); triggerCam('back'); }
      else if (a === 'db-size') { dbFull = !!+e.target.closest('[data-v]').dataset.v; dbDupes = dbFull; window.OrigUI.render(lastState); }   // SetCardCount resets duplicates
      else if (a === 'db-dupes') { dbDupes = !!+e.target.closest('[data-v]').dataset.v; window.OrigUI.render(lastState); }
      else if (a === 'db-dup') confirmBox(dbDupes ? 'A DECK CAN HOLD AT MOST 2 OF THE SAME CARD, AND THIS ONE HAS MORE.'
        : 'A DECK CAN HOLD ONLY 1 OF EACH CARD, AND THIS ONE HAS MORE.', () => {});
      else if (a === 'f-info-x') { fInfo = null; window.OrigUI.render(lastState); }
      else if (a === 'scores') { scoresOpen = true; window.OrigUI.render(lastState); }
      else if (a === 'hs-x') { scoresOpen = false; window.OrigUI.render(lastState); }
      else if (a === 'hs-reset') confirmBox(((lastState.mode || {}).id === 'party' ? LT('Party_ResetScoreConfirm', 'Clear the Party best score?') : LT('Leaderboard_DeleteConfirm', 'Clear the best scores?')).toUpperCase(), () => host('resetscores'));
      else if (a === 'st-rem') post('/api/settings', { reminders: !(settingsCache && settingsCache.reminders !== false) }).then(r => r.json()).then(d => { settingsCache = d; window.OrigUI.render(lastState); });
      else if (a === 'st-dc') post('/api/settings', { digitalCards: !(settingsCache && settingsCache.digitalCards) }).then(r => r.json()).then(d => { settingsCache = d; syncDigitalCardsUi(); window.OrigUI.render(lastState); });
      else if (a === 'st-bg') openBgPickerModal();
      else if (a === 'st-icon') openAppIconModal();
      else if (a === 'st-fullscreen') post('/api/window/fullscreen', {}).catch(() => {});
      else if (a === 'st-cardbox') openCardBoxModal();
      else if (a === 'st-uistyle') openUiStyleModal();
      else if (a === 'ss-open') { if (canUseVisualizer() && window.OMScreensaver) window.OMScreensaver.open(); }
      else if (a === 'st-ss') {
        if (window.OMScreensaver) {
          window.OMScreensaver.cycleTimeout();
          showToast('SCREENSAVER: ' + window.OMScreensaver.label());
          window.OrigUI.render(lastState);
        }
      }
      else if (a === 'st-classicmode') openClassicModeModal();
      else if (a === 'st-remap') openRemapperModal();
      else if (a === 'st-pcremote') {
        if (settingsCache && settingsCache.pcConnected && settingsCache.pcUrl)
          openPcRemoteModal(settingsCache.pcUrl, settingsCache.pcName || 'Windows PC');
        else showToast('OPENMIX PC NOT DETECTED ON WI-FI');
      }
      else if (a === 'st-dropbeat') {
        const next = !(settingsCache && settingsCache.dropBeatMode);
        if (settingsCache) settingsCache.dropBeatMode = next;
        haptic('heavy');
        post('/api/settings', { dropBeatMode: next }).then(r => r.json()).then(d => {
          settingsCache = d;
          showToast(next ? 'DROPBEAT MODE ENABLED IN MODES!' : 'DROPBEAT MODE OFF');
          window.OrigUI.render(lastState);
        });
      }
      else if (a === 'st-rumble') {
        const order = ['off', 'light', 'strong'];
        const cur = String((settingsCache && settingsCache.controllerRumble) || ((settingsCache && settingsCache.isDesktop) ? 'strong' : 'light')).toLowerCase();
        const next = order[(order.indexOf(cur) + 1) % order.length];
        if (settingsCache) settingsCache.controllerRumble = next;
        haptic('heavy');
        post('/api/settings', { controllerRumble: next }).then(r => r.json()).then(d => {
          settingsCache = d;
          if (next !== 'off') window.OMGamepad?.pulse?.(next === 'strong' ? 0.75 : 0.35, 90);
          showToast('CONTROLLER RUMBLE: ' + next.toUpperCase());
          window.OrigUI.render(lastState);
        });
      }
      else if (a === 'st-lightbar') {
        const order = ['sync', 'music', 'slot', 'off'];
        const labels = { sync: 'SYNC (SLOT + BEAT)', music: 'MUSIC REACTIVE', slot: 'SLOT COLOR ONLY', off: 'OFF' };
        const cur = String((settingsCache && settingsCache.controllerLightbar) || 'sync').toLowerCase();
        const next = order[(order.indexOf(cur) + 1) % order.length];
        if (settingsCache) settingsCache.controllerLightbar = next;
        haptic('medium');
        post('/api/settings', { controllerLightbar: next }).then(r => r.json()).then(d => {
          settingsCache = d;
          if (next !== 'off') window.OMGamepad?.pulse?.(0.28, 45, 0.4);
          showToast('DUALSENSE LIGHTBAR: ' + (labels[next] || next.toUpperCase()));
          window.OrigUI.render(lastState);
        });
      }
      else if (a === 'st-autodj') {
        haptic('light');
        window.OMAutoDj?.open();
      }
      else if (a === 'st-poster') {
        haptic('tap');
        window.OMPosterStudio?.open({ tab: 'poster' });
      }
      else if (a === 'st-handoff') {
        haptic('tap');
        window.OMHandoff?.open();
      }
      else if (a === 'st-tent') {
        haptic('tap');
        window.OMTentStand?.open();
      }
      else if (a === 'mx-poster') {
        e.stopPropagation();
        const mid = e.target.closest('[data-id]')?.dataset.id;
        const mObj = (mixesCache || []).find(x => String(x.id) === String(mid));
        if (mObj) {
          haptic('tap');
          const cards = (mObj.slots || []).map((c, idx) => c ? { slot: idx, name: c.name, artist: c.artist, type: c.type || 'Wild', image: c.image } : null).filter(Boolean);
          window.OMPosterStudio?.open({ tab: 'poster', mix: { title: mObj.name, bpm: Math.round(mObj.tempo || 120), keyLabel: mObj.key || '', cards } });
        }
      }
      else if (a === 'st-drophero') {
        window.__menu = null; stage.innerHTML = ''; stage._mode = null;
        if ((lastState.mode || {}).id !== 'freestyle') post('/api/mode', { mode: 'freestyle' });
        window.OrigUI.render(lastState);
        window.OMDropHero?.open();
      }
      else if (a === 'st-printer') {
        haptic('tap');
        window.OMCardPrinter?.openPicker?.();
      }
      else if (a === 'st-videorec') {
        haptic('heavy');
        if (window.OMVideoRec && !window.OMVideoRec.isRecording()) {
          window.__menu = null; stage.innerHTML = ''; stage._mode = null;
          window.OrigUI.render(lastState);
        }
        window.OMVideoRec?.toggle();
      }
      else if (a === 'st-cardstudio') {
        haptic('tap');
        window.OMCardStudio?.open();
      }
      else if (a === 'st-online') {
        haptic('tap');
        connectBox();
      }
      else if (a === 'st-lyrics') {
        const next = !(settingsCache && settingsCache.liveLyrics !== false);
        if (settingsCache) settingsCache.liveLyrics = next;
        haptic('medium');
        post('/api/settings', { liveLyrics: next }).then(r => r.json()).then(d => {
          settingsCache = d;
          showToast(next ? 'LIVE LYRICS: ON' : 'LIVE LYRICS: OFF');
          window.OrigUI.render(lastState);
        });
      }
      else if (a === 'st-page') {
        const p = Number(e.target.closest('[data-p]')?.dataset.p);
        if (!Number.isNaN(p) && p >= 0) {
          settingsPage = p;
          haptic('tap');
          uiSfx('button_select');
          window.OrigUI.render(lastState);
        }
      }
      else if (a === 'st-triggers') {
        const next = !(settingsCache && settingsCache.adaptiveTriggers !== false);
        if (settingsCache) settingsCache.adaptiveTriggers = next;
        haptic('medium');
        post('/api/settings', { adaptiveTriggers: next }).then(r => r.json()).then(d => {
          settingsCache = d;
          showToast('DUALSENSE ADAPTIVE TRIGGERS: ' + (next ? 'ON' : 'OFF'));
          window.OrigUI.render(lastState);
        });
      }
      else if (a === 'st-padspeaker') {
        const next = !(settingsCache && settingsCache.padSpeakerSfx !== false);
        if (settingsCache) settingsCache.padSpeakerSfx = next;
        haptic('medium');
        post('/api/settings', { padSpeakerSfx: next }).then(r => r.json()).then(d => {
          settingsCache = d;
          showToast('DUALSENSE SPEAKER SFX (USB): ' + (next ? 'ON' : 'OFF'));
          window.OrigUI.render(lastState);
        });
      }
      else if (a === 'st-discord') {
        openDiscordRpcModal();
      }
      else if (a === 'st-updates') {
        haptic('tap');
        openUpdatesModal();
      }
      else if (a === 'st-vrlaunch') {
        showToast('🥽 LAUNCHING OPENMIX VR (STEAMVR / PSVR2)…');
        post('/api/vr/launch', {}).catch(() => {});
      }
      else if (a === 'st-hap') {
        const next = !(settingsCache && settingsCache.haptics !== false);
        if (settingsCache) settingsCache.haptics = next;
        syncNativeSettings(settingsCache);
        if (next) haptic('heavy');
        post('/api/settings', { haptics: next }).then(r => r.json()).then(d => { settingsCache = d; syncNativeSettings(d); window.OrigUI.render(lastState); });
      }
      else if (a === 'st-awake') {
        const next = !(settingsCache && settingsCache.keepAwake !== false);
        if (settingsCache) settingsCache.keepAwake = next;
        syncNativeSettings(settingsCache);
        post('/api/settings', { keepAwake: next }).then(r => r.json()).then(d => { settingsCache = d; syncNativeSettings(d); window.OrigUI.render(lastState); });
      }
      else if (a === 'st-bnotif') {
        const next = !(settingsCache && settingsCache.batteryNotif !== false);
        if (settingsCache) settingsCache.batteryNotif = next;
        syncNativeSettings(settingsCache);
        post('/api/settings', { batteryNotif: next }).then(r => r.json()).then(d => { settingsCache = d; syncNativeSettings(d); window.OrigUI.render(lastState); });
      }
      else if (a === 'st-livecfg') {
        try { if (window.OMNative && window.OMNative.openLiveNotifSettings) window.OMNative.openLiveNotifSettings(); } catch { }
      }
      else if (a === 'st-classic') {
        const next = !(settingsCache && settingsCache.classicDropMixMode);
        if (settingsCache) settingsCache.classicDropMixMode = next;
        haptic('heavy');
        post('/api/settings', { classicDropMixMode: next }).then(r => r.json()).then(d => { settingsCache = d; window.OrigUI.render(lastState); });
      }
      else if (a === 'st-tvaudio') {
        const next = !(settingsCache && settingsCache.tvAudioOutput);
        if (settingsCache) settingsCache.tvAudioOutput = next;
        haptic('heavy');
        post('/api/settings', { tvAudioOutput: next }).then(r => r.json()).then(d => { settingsCache = d; window.OrigUI.render(lastState); });
      }
      else if (a === 'st-vocal') {
        const steps = [0, 2, 4, 6];
        const cur = Math.round(Number((settingsCache && settingsCache.vocalBoostDb) ?? 2));
        const next = steps[(steps.indexOf(cur) + 1) % steps.length];
        if (settingsCache) settingsCache.vocalBoostDb = next;
        haptic('tap');
        post('/api/settings', { vocalBoostDb: next }).then(r => r.json()).then(d => { settingsCache = d; window.OrigUI.render(lastState); });
      }
      else if (a === 'st-replay') {
        try { sessionStorage.removeItem('om-booted'); } catch { }
        window.__menu = 'main';
        window.OrigUI.render(lastState);
        bootSplash();
      }
      else if (a === 'st-text') { const t = e.target.closest('[data-t]').dataset.t; fetch('/api/text/' + t).then(r => r.text()).then(txt => { textView = { t, txt }; window.OrigUI.render(lastState); }); }
      else if (a === 'tv-x') { textView = null; window.OrigUI.render(lastState); }
      else if (a === 'bdg-deck') { badgeDeck = e.target.closest('[data-p]').dataset.p; window.OrigUI.render(lastState); }
      else if (a === 'gd-pick') { guideSel = +e.target.closest('[data-i]').dataset.i; guideSlide = 0;
        if ((guideData[guideSel] || {}).title === 'Walkthrough_TutorialEntry') { startWalk(); return; }
        window.OrigUI.render(lastState); }
      else if (a === 'gd-prev') { guideSlide = Math.max(0, guideSlide - 1); window.OrigUI.render(lastState); }
      else if (a === 'gd-next') { guideSlide++; window.OrigUI.render(lastState); }
      else if (a === 'pz-guide') { pauseOpen = false; post('/api/pause', { on: false }); window.__menu = 'guide'; window.OrigUI.render(lastState); }
      else if (a === 'st-lang') { const ls = (settingsCache && settingsCache.languages) || ['en']; const i = ls.indexOf(settingsCache.language || 'en');
        post('/api/settings', { language: ls[(i + 1) % ls.length] }).then(r => r.json()).then(d => { settingsCache = d; badgesCache = null; window.OrigUI.render(lastState); }); }
      else if (a === 'c-reroll') host('reroll', { side: e.target.closest('[data-side]').dataset.side });
      else if (a === 'drawer') { const id = e.target.closest('[data-id]').dataset.id; drawerOpen[id] = !drawerOpen[id]; window.OrigUI.render(lastState); }
      else if (a === 'c-score') { const v = +e.target.closest('[data-v]').dataset.v; host('options', { score: v === 0 ? '15' : '21' }); }
      else if (a === 'c-timer') { const v = +e.target.closest('[data-v]').dataset.v; host('options', { timer: String([0, 15, 30, 60][v]) }); }
      else if (a === 'p-diff') { const v = +e.target.closest('[data-v]').dataset.v; host('difficulty', { value: ['Easy', 'Normal', 'Hard'][v] }); }
      else if (a === 'ov-players') { const v = e.target.closest('[data-v]').dataset.v; host('players', { value: String(v) }); }
      else if (a === 'ov-speed') { const v = e.target.closest('[data-v]').dataset.v; host('speed', { value: String(v) }); }
      else if (a === 'ov-lives') { const v = e.target.closest('[data-v]').dataset.v; host('lives', { value: String(v) }); }
      else if (a === 'ov-guide') { guideWantTitle = 'Overdrive (1–4 Players)'; window.__menu = 'guide'; window.OrigUI.render(lastState); triggerCam('fwd'); }
      else if (a === 'sd-guide') { guideWantTitle = 'Showdown (2–8 Players)'; window.__menu = 'guide'; window.OrigUI.render(lastState); triggerCam('fwd'); }
      else if (a === 'mg-guide') { guideWantTitle = 'MixGrid (Puzzle Grid)'; window.__menu = 'guide'; window.OrigUI.render(lastState); triggerCam('fwd'); }
      else if (a === 'sd-players') { const v = e.target.closest('[data-v]').dataset.v; host('players', { value: String(v) }); }
      else if (a === 'sd-time') { const v = e.target.closest('[data-v]').dataset.v; host('settime', { value: String(v) }); }
      else if (a === 'sd-rounds') { const v = e.target.closest('[data-v]').dataset.v; host('rounds', { value: String(v) }); }
      else if (a === 'sd-lock') host('lock');
      else if (a === 'sd-listen') { const v = e.target.closest('[data-v]').dataset.v; host('listen', { value: String(v) }); }
      else if (a === 'sd-vote') { const v = e.target.closest('[data-v]').dataset.v; host('vote', { value: String(v) }); }
      else if (a === 'sd-finishvote') host('finishvote');
      else if (a === 'sd-hype') { const v = e.target.closest('[data-v]').dataset.v; host('hype', { value: String(v) }); }
      else if (a === 'l-pl') host('playlist', { value: e.target.closest('[data-pl]').dataset.pl });
      else if (a === 'l-diff') { const v = +e.target.closest('[data-v]').dataset.v; host('difficulty', { value: v ? 'hard' : 'normal' }); }
      else if (a === 'eq') post('/api/button', {});
      else if (a === 'm-level') host('level', { arg: e.target.closest('[data-i]').dataset.i });
      else if (a === 'm-next') host('next'); else if (a === 'm-retry') host('retry'); else if (a === 'm-skip') host('skip');
      else if (a === 'm-levels') host('levels'); else if (a === 'm-unlock') host('unlockall'); else if (a === 'm-finish') host('finish');
      else if (a === 'm-swap') host('swap');
      else if (a === 'mix-save') {
        const btn = e.target.closest('[data-a]');
        fetch('/api/mixes/save', { method: 'POST' }).then(async r => { const j = await r.json().catch(() => ({})); mixSaved(r.ok, r.ok ? LT('Snapshot_Captured', 'Saved') : (j.error || LT('Snapshot_NotEnoughCards', 'Add more cards first')), btn); });
      }
      else if (a === 'mn-mix') {
        const sl = e.target.closest('.mx-slide'); if (sl._swallow) return;
        const row = sl.closest('.mx-row'); if (row.classList.contains('open')) { row.classList.remove('open'); return; }
        post('/api/mixes/play', { id: sl.dataset.id }).then(r => { if (r.ok) { window.__menu = null; stage.innerHTML = ''; stage._mode = null; pendingCam = 'down'; } });
      }
      else if (a === 'mx-sync') {
        if (mixesSyncing) return;
        mixesSyncing = true; mixesAutoSyncAt = Date.now(); window.OrigUI.render(lastState);
        post('/api/mixes/sync', {}).then(async r => {
          const j = await r.json().catch(() => ({}));
          mixesSyncing = false;
          if (r.ok) {
            mixesCache = await fetch('/api/mixes').then(x => x.json()).catch(() => null);
            mixesAt = Date.now();
            window.OrigUI.render(lastState);
            const peer = (j.peerName || 'PEER').toUpperCase();
            if (j.pulled > 0 || j.pushed > 0)
              showToast(`SYNCED WITH ${peer}: +${j.pulled} IN · +${j.pushed} OUT`);
            else
              showToast(`MIXES UP TO DATE WITH ${peer} ✓`);
          } else {
            window.OrigUI.render(lastState);
            showToast(j.error || 'No other OpenMix app found on Wi-Fi');
          }
        }).catch(() => { mixesSyncing = false; window.OrigUI.render(lastState); showToast('Mix sync failed'); });
      }
      else if (a === 'mx-del') post('/api/mixes/delete', { id: e.target.dataset.id }).then(() => { mixesCache = null; mixesAt = 0; window.OrigUI.render(lastState); });
      else if (a === 'mx-back') { mxConfirm = false; window.__menu = 'mixes'; mixesCache = null; post('/api/mode', { mode: 'freestyle' }); window.OrigUI.render(lastState); triggerCam('up'); }
      else if (a === 'mx-export') {
        const btn = e.target.closest('[data-a]'); if (btn.classList.contains('busy')) return;
        btn.classList.add('busy'); mixSaved(true, 'Exporting…', btn, false);
        post('/api/mixes/export', { id: (m.mix || {}).id }).then(async r => { const j = await r.json().catch(() => ({})); btn.classList.remove('busy');
          mixSaved(r.ok, r.ok ? 'Saved to Downloads/OpenMix' : (j.error || 'Export failed'), btn, false); });
      }
      else if (a === 'mx-trash') { mxConfirm = true; window.OrigUI.render(lastState); }
      else if (a === 'mx-no') { mxConfirm = false; window.OrigUI.render(lastState); }
      else if (a === 'mx-yes') { mxConfirm = false; const id = (m.mix || {}).id; window.__menu = 'mixes'; mixesCache = null;
        post('/api/mixes/delete', { id }).then(() => window.OrigUI.render(lastState)); }
      else if (a === 'pause') { pauseOpen = true; post('/api/pause', { on: true }); window.OrigUI.render(lastState); }
      else if (a === 'pz-close') { pauseOpen = false; post('/api/pause', { on: false }); window.OrigUI.render(lastState); }
      else if (a === 'pz-menu') confirmBox(LT('Pause_ConfirmQuit', 'Leave this game?').toUpperCase(), () => { pauseOpen = false; post('/api/pause', { on: false }); leaveDoubleBoardIfActive(); goMain(); });
      else if (a === 'pz-restart') confirmBox(LT('Pause_ConfirmRestart', 'Start this game over?').toUpperCase(), () => { pauseOpen = false; post('/api/pause', { on: false }); const id = (lastState.mode || {}).id; stage.innerHTML = ''; stage._mode = null; if (id) post('/api/mode', { mode: id }); });
      else if (a === 'to-main') { leaveDoubleBoardIfActive(); goMain(); }
      else if (a === 'bd-open') { bdPanel = true; window.OrigUI.render(lastState); }
      else if (a === 'bd-retry') post('/api/board/retry', {});
      else if (a === 'bd-close') { bdPanel = false; window.OrigUI.render(lastState); }
      else if (a === 'bd-batt') { bdPopup = 'batt'; window.OrigUI.render(lastState); }
      else if (a === 'bd-unknown') { bdPopup = 'unknown'; window.OrigUI.render(lastState); }
      else if (a === 'bd-ok') { bdPopup = null; window.OrigUI.render(lastState); }
      else if (a === 'cf-yes') { const f = cfYes; closeConfirm(); if (f) f(); }
      else if (a === 'cf-no') closeConfirm();
      else if (a === 'cc-dl') post('/api/cardcontent/download', {});
      else if (a === 'cc-cancel') post('/api/cardcontent/cancel', {});
      else if (a === 'cc-del') { locLoad(); confirmBox(clText('Menu_Settings_CardCacheDeleteConfirm', 'Remove all card art and music?'), () => post('/api/cardcontent/delete', {}).then(() => { ccAt = 0; })); }
      else if (a === 'menu') { leaveDoubleBoardIfActive(); window.__menu = 'main'; window.OrigUI.render(lastState); triggerCam('up'); }
      else if (a === 'mn-close') { window.__menu = null; stage.innerHTML = ''; stage._mode = null; window.OrigUI.render(lastState); triggerCam('down'); }
      else if (a === 'mn-go') {
        const prev = window.__menu, to = e.target.closest('[data-to]').dataset.to;
        if (to === 'settings') settingsPage = 0;
        window.__menu = to; window.OrigUI.render(lastState);
        triggerCam((MENU_DEPTH[to] ?? 1) < (MENU_DEPTH[prev] ?? 0) ? 'back' : 'fwd');
      }
      else if (a === 'mn-mode') {
        const id = e.target.closest('[data-mode]').dataset.mode;
        window.__menu = null; stage.innerHTML = ''; stage._mode = null;
        if (id !== 'doubleboard') closeDoubleBoardPairingPrompt();
        if ((lastState.mode || {}).id !== id) {
          pendingCam = 'down';
          post('/api/mode', { mode: id }).then(() => {
            if (id === 'doubleboard') openDoubleBoardPairingPrompt();
          });
        } else {
          window.OrigUI.render(lastState);
          triggerCam('down');
          if (id === 'doubleboard') openDoubleBoardPairingPrompt();
        }
      }
      else if (a === 'mn-deck') { const tile = e.target.closest('[data-icon]'); openDeckModal(tile.dataset.icon, tile.dataset.cpid || ''); }
      else if (a === 'mn-decks-all') post('/api/decks', { preset: 'all' }).then(async r => { decksCache = await r.json(); decksAt = Date.now(); window.OrigUI.render(lastState); });
      else if (a === 'diff') { const ds = ['Easy', 'Normal', 'Hard']; host('difficulty', { value: ds[(ds.indexOf(m.difficulty) + 1) % 3] }); }
    };
  }
  // ---- OG DropMix Collection Pack Browser + Expanded Card Art Lightbox ----
  const DK_KEYN = { C: 'C', Cs: 'Db', D: 'D', Ds: 'Eb', E: 'E', F: 'F', Fs: 'Gb', G: 'G', Gs: 'Ab', A: 'A', As: 'Bb', B: 'B' };
  const DK_WILD_GRAD = 'linear-gradient(135deg, #EB0C6D 0%, #FFF100 34%, #50B048 67%, #00BFF3 100%)';
  const OM_FALLBACK_ART = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%23EB0C6D'/%3E%3Cstop offset='34%25' stop-color='%23FFF100'/%3E%3Cstop offset='67%25' stop-color='%2350B048'/%3E%3Cstop offset='100%25' stop-color='%2300BFF3'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='256' height='256' fill='%230d0d14'/%3E%3Cpath fill='url(%23g)' fill-rule='evenodd' d='M57 66C85 66 106 91 106 128 106 165 85 190 57 190 29 190 8 165 8 128 8 91 29 66 57 66ZM57 94C43 94 36 107 36 128 36 149 43 162 57 162 71 162 78 149 78 128 78 107 71 94 57 94Z'/%3E%3Cpath fill='url(%23g)' d='M94 190L154 66H182V126L218 66H248V190H218V124L180 190H154V126L122 190Z'/%3E%3C/svg%3E`;
  const packMaskCss = icon => `url('/ui/${esc(icon)}?v=2k2')`;
  function ensureDeckModalStyle() {
    if (document.getElementById('dk-style')) return;
    const s = document.createElement('style'); s.id = 'dk-style';
    s.textContent = `#dk-layer{position:fixed;inset:0;z-index:9100;background:#000000;display:flex;flex-direction:column;font-family:var(--o-avenir,sans-serif);color:#fff;animation:dk-in .44s cubic-bezier(.16,1,.3,1) both}
      @keyframes dk-in{from{opacity:0;transform:translate3d(0,48px,0)}to{opacity:1;transform:translate3d(0,0,0)}}
      @keyframes dz-in{from{opacity:0;transform:translate3d(0,36px,0)}to{opacity:1;transform:translate3d(0,0,0)}}
      @keyframes dz-slide-l{from{opacity:.35;transform:translate3d(68px,0,0)}to{opacity:1;transform:translate3d(0,0,0)}}
      @keyframes dz-slide-r{from{opacity:.35;transform:translate3d(-68px,0,0)}to{opacity:1;transform:translate3d(0,0,0)}}
      @keyframes dz-pulse{0%,100%{box-shadow:0 0 28px var(--dz-glow,#fff6)}50%{box-shadow:0 0 58px var(--dz-glow,#fffc),0 0 18px #fff8}}
      @keyframes dz-eq{0%,100%{transform:scaleY(.28)}50%{transform:scaleY(1)}}
      #dk-layer .dk-hd{display:flex;align-items:center;gap:14px;padding:10px 20px;background:#09090df5;border-bottom:1px solid #ffffff1a;flex:none;min-height:58px;box-sizing:border-box}
      #dk-layer .dk-back{display:grid;place-items:center;width:54px;height:44px;margin-left:-8px;cursor:pointer;flex:none}
      #dk-layer .dk-back img{height:28px;display:block}
      #dk-layer .dk-badge{position:relative;width:44px;height:60px;flex:none;display:grid;place-items:center}
      #dk-layer .dk-badge::before{content:"";position:absolute;inset:0;border-radius:4px;background:${DK_WILD_GRAD};box-shadow:inset 0 0 0 2px rgba(255,255,255,0.28)}
      #dk-layer .dk-badge i{position:relative;z-index:1;width:36px;height:36px;background:#09090d;-webkit-mask:center/contain no-repeat;mask:center/contain no-repeat}
      #dk-layer .dk-ttl{flex:1;min-width:0}
      #dk-layer .dk-ttl b{display:block;font-size:20px;font-weight:800;letter-spacing:.14em;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #dk-layer .dk-ttl span{font-size:12px;letter-spacing:.12em;color:#9a9aae}
      #dk-layer .dk-btn{padding:10px 18px;border-radius:999px;border:2px solid #ffffff44;background:#12121a;color:#ddd;font:800 12px/1 inherit;letter-spacing:.12em;cursor:pointer;white-space:nowrap}
      #dk-layer .dk-btn.on{background:#fff;color:#000;border-color:#fff}
      #dk-layer .dk-grid{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:18px 22px 28px;display:grid;grid-template-columns:repeat(auto-fill,minmax(164px,1fr));gap:16px;align-content:start}
      #dk-layer .dk-card{position:relative;background:#0e0e14;border:2px solid #ffffff1c;border-radius:10px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column;transition:transform .12s,border-color .12s;user-select:none;-webkit-user-select:none}
      #dk-layer .dk-card:active{transform:scale(.96)}
      #dk-layer .dk-card.playing{border-color:#fff;box-shadow:0 0 22px var(--dk-c,#fff6)}
      #dk-layer .dk-card .dk-ptag{display:none;position:absolute;left:7px;top:7px;align-items:center;gap:5px;padding:4px 8px;border-radius:99px;background:#fff;color:#08080c;font:900 10px/1 inherit;letter-spacing:.1em;z-index:2}
      #dk-layer .dk-card.playing .dk-ptag{display:inline-flex}
      #dk-layer .dk-card .dk-ptag i{width:3px;height:10px;border-radius:1px;background:#08080c;animation:dz-eq .6s ease-in-out infinite}
      #dk-layer .dk-card .dk-ptag i:nth-child(2){animation-delay:.16s}
      #dk-layer .dk-card .dk-ptag i:nth-child(3){animation-delay:.32s}
      body.fold-tall #dk-layer .dk-grid{grid-template-columns:repeat(auto-fill,minmax(196px,1fr));gap:18px;padding:20px 24px 32px}
      #dk-layer .dk-card .im{position:relative;width:100%;padding-top:100%;background:#000;overflow:hidden}
      #dk-layer .dk-card .im img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
      #dk-layer .dk-card .dk-exp{position:absolute;right:7px;bottom:7px;width:30px;height:30px;border-radius:8px;border:1px solid #ffffff40;background:#08080dcc;color:#fff;font:800 15px/1 inherit;display:grid;place-items:center;z-index:3;cursor:pointer}
      #dk-layer .dk-card .dk-exp:active{transform:scale(.9);background:#fff;color:#000}
      #dk-layer .dk-card .pips{position:absolute;top:7px;right:7px;display:flex;gap:3px;align-items:flex-end;background:#000b;padding:4px 6px;border-radius:6px}
      #dk-layer .dk-card .pips i{width:4px;border-radius:1px;background:var(--cc,#fff)}
      #dk-layer .dk-card .pips i:nth-child(1){height:7px}
      #dk-layer .dk-card .pips i:nth-child(2){height:11px}
      #dk-layer .dk-card .pips i:nth-child(3){height:15px}
      #dk-layer .dk-card .pips b{font:800 10px/1 inherit;letter-spacing:.08em;color:#fff}
      #dk-layer .dk-card .bar{height:5px;width:100%}
      #dk-layer .dk-card .meta{padding:9px 10px;display:flex;flex-direction:column;gap:2px}
      #dk-layer .dk-card .nm{font:800 13px/1.2 inherit;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #dk-layer .dk-card .ar{font:600 11px/1.2 inherit;color:#a4a4b4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #dk-layer .dk-card .sub{font:700 10px/1.2 inherit;color:#78788a;letter-spacing:.08em;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #dk-zoom{position:fixed;inset:0;z-index:9200;background:rgba(0,0,0,.92);display:flex;align-items:center;justify-content:center;padding:18px;box-sizing:border-box;font-family:var(--o-avenir,sans-serif);color:#fff;touch-action:none;user-select:none;-webkit-user-select:none;overflow:hidden}
      #dk-zoom .dz-wrap{position:relative;display:flex;align-items:center;gap:26px;max-width:min(980px,94vw);max-height:90vh;background:#0c0c12;border:2px solid #ffffff26;border-radius:18px;padding:22px;box-sizing:border-box;box-shadow:0 24px 72px #000;animation:dz-in .28s cubic-bezier(.16,1,.3,1) both}
      #dk-zoom .dz-wrap.slide-l{animation:dz-slide-l .22s cubic-bezier(.16,1,.3,1) both}
      #dk-zoom .dz-wrap.slide-r{animation:dz-slide-r .22s cubic-bezier(.16,1,.3,1) both}
      #dk-zoom .dz-art{position:relative;flex:none;width:min(74vh,46vw,480px);aspect-ratio:1;border-radius:14px;padding:4px;background:var(--dz-bg,#fff);box-shadow:0 0 36px var(--dz-glow,#ffffff44);cursor:pointer;transition:transform .16s ease;touch-action:none;will-change:transform}
      #dk-zoom .dz-art.playing{animation:dz-pulse 1.1s ease-in-out infinite}
      #dk-zoom .dz-art img{width:100%;height:100%;object-fit:cover;border-radius:10px;display:block;background:#000;pointer-events:none;-webkit-user-drag:none;user-select:none}
      #dk-zoom .dz-play{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);display:inline-flex;align-items:center;gap:8px;padding:8px 16px;border-radius:999px;background:#0c0c12e8;border:1px solid #ffffff44;color:#fff;font:800 12px/1 inherit;letter-spacing:.12em;white-space:nowrap;pointer-events:none;transition:opacity .26s ease,transform .26s ease}
      #dk-zoom .dz-ai{position:absolute;top:12px;left:12px;display:inline-flex;align-items:center;gap:5px;padding:6px 11px;border-radius:999px;background:#0c0c12dd;border:1px solid #ffffff38;color:#c8c8dc;font:800 10.5px/1 inherit;letter-spacing:.12em;cursor:pointer;z-index:6;transition:opacity .26s ease,transform .26s ease}
      #dk-zoom .dz-ai.on{border-color:#00bff3aa;color:#8ce8ff}
      body.fold-tall #dk-zoom .dz-ai{position:fixed;top:18px;left:auto;right:74px;padding:10px 14px;font-size:12px}
      #dk-zoom .dz-eq{display:none;align-items:flex-end;gap:3px;height:14px}
      #dk-zoom .dz-art.playing .dz-eq{display:inline-flex}
      #dk-zoom .dz-eq i{width:3px;height:14px;border-radius:2px;background:#fff;transform-origin:bottom;animation:dz-eq .65s ease-in-out infinite}
      #dk-zoom .dz-eq i:nth-child(2){animation-delay:.15s}
      #dk-zoom .dz-eq i:nth-child(3){animation-delay:.3s}
      #dk-zoom .dz-eq i:nth-child(4){animation-delay:.45s}
      #dk-zoom .dz-info{flex:1;min-width:0;display:flex;flex-direction:column;gap:10px;max-height:76vh;overflow-y:auto;transition:opacity .26s ease,transform .26s ease}
      #dk-zoom .dz-info h2{margin:0;font-size:clamp(20px,3vw,30px);font-weight:800;letter-spacing:.08em;line-height:1.15;text-transform:uppercase}
      #dk-zoom .dz-info h3{margin:0;font-size:clamp(14px,2vw,20px);font-weight:600;letter-spacing:.08em;color:#bbb;text-transform:uppercase}
      #dk-zoom .dz-row{display:flex;align-items:center;gap:10px;font-size:14px;font-weight:700;letter-spacing:.1em;color:#ddd;text-transform:uppercase}
      #dk-zoom .dz-row img{height:24px}
      #dk-zoom .dz-row i{width:22px;height:22px;background:#fff;-webkit-mask:center/contain no-repeat;mask:center/contain no-repeat;flex:none}
      #dk-zoom .dz-tag{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:99px;background:#1a1a24;border:1px solid #ffffff24;font-size:12px;letter-spacing:.1em}
      #dk-zoom .dz-sm{font-size:12px;letter-spacing:.08em;color:#8a8a9e;margin-top:4px;text-transform:uppercase}
      #dk-zoom .dz-x{position:absolute;top:12px;right:12px;width:42px;height:42px;border-radius:50%;border:0;background:#fff;color:#000;font:900 20px/1 inherit;cursor:pointer;display:grid;place-items:center;z-index:7;transition:opacity .26s ease,transform .26s ease}
      #dk-zoom .dz-nav{position:fixed;top:50%;transform:translateY(-50%);width:48px;height:68px;border-radius:12px;border:1px solid #ffffff30;background:#0e0e16cc;color:#fff;font-size:34px;cursor:pointer;display:grid;place-items:center;z-index:7;transition:opacity .26s ease}
      #dk-zoom .dz-prev{left:12px}
      #dk-zoom .dz-next{right:12px}
      /* Unfolded Full-Screen Edge-to-Edge Expanded Card Art Showcase */
      body.fold-tall #dk-zoom{padding:0;background:#000}
      body.fold-tall #dk-zoom .dz-wrap{width:100vw;height:100vh;max-width:none;max-height:none;padding:0;border:0;border-radius:0;background:#000;box-shadow:none;display:block}
      body.fold-tall #dk-zoom .dz-art{position:fixed;inset:0;width:100vw;height:100vh;aspect-ratio:auto;border-radius:0;padding:0;background:#000;box-shadow:none;animation:none}
      body.fold-tall #dk-zoom .dz-art img{width:100%;height:100%;object-fit:cover;border-radius:0}
      body.fold-tall #dk-zoom .dz-play{position:fixed;top:18px;left:18px;bottom:auto;transform:none;padding:10px 18px;font-size:13px;background:#0a0a10d8;border:1.5px solid #ffffff55;z-index:7}
      body.fold-tall #dk-zoom .dz-x{position:fixed;top:16px;right:16px;width:48px;height:48px;font-size:22px;box-shadow:0 4px 18px #000b}
      body.fold-tall #dk-zoom .dz-info{position:fixed;left:0;right:0;bottom:0;max-height:none;padding:42px 24px 20px;background:linear-gradient(180deg,transparent 0%,rgba(6,6,10,.78) 38%,rgba(6,6,10,.96) 100%);gap:6px;pointer-events:none;z-index:4}
      body.fold-tall #dk-zoom .dz-info h2{font-size:28px;text-shadow:0 2px 10px #000}
      body.fold-tall #dk-zoom .dz-info h3{font-size:17px;color:#d6d6e6;text-shadow:0 2px 8px #000}
      body.fold-tall #dk-zoom .dz-row{font-size:13px}
      /* Unfolded Immersive Mode: hide all UI overlays while audio plays until tapped again */
      body.fold-tall #dk-zoom.dz-immersive .dz-info,
      body.fold-tall #dk-zoom.dz-immersive .dz-stems-wrap,
      body.fold-tall #dk-zoom.dz-immersive .dz-stems,
      body.fold-tall #dk-zoom.dz-immersive .dz-stem,
      body.fold-tall #dk-zoom.dz-immersive .dz-play,
      body.fold-tall #dk-zoom.dz-immersive .dz-x,
      body.fold-tall #dk-zoom.dz-immersive .dz-ai,
      body.fold-tall #dk-zoom.dz-immersive .dz-nav{opacity:0!important;pointer-events:none!important}
      body.fold-tall #dk-zoom.dz-immersive .dz-info{transform:translateY(28px)}
      body.fold-tall #dk-zoom.dz-immersive .dz-play,
      body.fold-tall #dk-zoom.dz-immersive .dz-ai,
      body.fold-tall #dk-zoom.dz-immersive .dz-x{transform:translateY(-18px)}
      /* Wild Card Studio 4-Channel Stem Mixer Console */
      #dk-zoom .dz-stems-wrap{display:flex;flex-direction:column;gap:8px;margin-top:8px;pointer-events:auto;width:100%}
      #dk-zoom .dz-stems-hd{display:flex;align-items:center;justify-content:space-between;font:800 10px/1 inherit;letter-spacing:.16em;color:rgba(216,224,248,.68);text-transform:uppercase}
      #dk-zoom .dz-stems{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;pointer-events:auto}
      #dk-zoom .dz-stem{position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:6px;padding:11px 11px 10px;border-radius:14px;border:1.5px solid color-mix(in srgb,var(--sc,#fff) 42%,rgba(255,255,255,.12));background:linear-gradient(165deg,rgba(26,28,44,.92),rgba(11,12,20,.96));color:#f2f5ff;text-align:left;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.1);transition:transform .16s cubic-bezier(.16,1,.3,1),border-color .18s ease,box-shadow .18s ease,background .18s ease;pointer-events:auto}
      #dk-zoom .dz-stem::before{content:"";position:absolute;left:0;right:0;top:0;height:3.5px;background:var(--sc,#fff);box-shadow:0 0 12px var(--sc,#fff)}
      #dk-zoom .dz-stem:hover{border-color:var(--sc,#fff);transform:translateY(-2px);box-shadow:0 10px 24px rgba(0,0,0,.55),0 0 18px color-mix(in srgb,var(--sc,#fff) 34%,transparent)}
      #dk-zoom .dz-stem:active{transform:scale(.95)}
      #dk-zoom .dz-stem .st-top{display:flex;align-items:center;justify-content:space-between;width:100%;gap:6px}
      #dk-zoom .dz-stem .st-l{font:900 10.5px/1 inherit;letter-spacing:.14em;color:var(--sc,#fff);text-transform:uppercase}
      #dk-zoom .dz-stem .st-ic{width:18px;height:18px;border-radius:50%;display:grid;place-items:center;background:color-mix(in srgb,var(--sc,#fff) 16%,rgba(255,255,255,.06));color:var(--sc,#fff);font:900 9px/1 inherit;flex:none}
      #dk-zoom .dz-stem .st-i{font:800 13px/1.15 inherit;color:#fff;letter-spacing:.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
      #dk-zoom .dz-stem .st-eq{display:none;align-items:flex-end;gap:2px;height:13px}
      #dk-zoom .dz-stem .st-eq i{display:block;width:2.5px;border-radius:2px;background:#08090e;height:4px;animation:dk-eq .48s ease-in-out infinite alternate}
      #dk-zoom .dz-stem .st-eq i:nth-child(2){animation-delay:.12s;height:12px}
      #dk-zoom .dz-stem .st-eq i:nth-child(3){animation-delay:.24s;height:7px}
      #dk-zoom .dz-stem .st-eq i:nth-child(4){animation-delay:.36s;height:10px}
      #dk-zoom .dz-stem.loading{border-color:var(--sc,#fff)}
      #dk-zoom .dz-stem.loading::after{content:"";position:absolute;inset:0;background:linear-gradient(105deg,transparent 20%,color-mix(in srgb,var(--sc,#fff) 36%,transparent) 50%,transparent 80%);animation:dz-shimmer .85s linear infinite}
      @keyframes dz-shimmer{from{transform:translateX(-100%)}to{transform:translateX(100%)}}
      #dk-zoom .dz-stem.playing{background:linear-gradient(155deg,var(--sc,#fff),color-mix(in srgb,var(--sc,#fff) 72%,#000));border-color:#fff;color:#08090e;transform:translateY(-2px);box-shadow:0 10px 28px color-mix(in srgb,var(--sc,#fff) 65%,transparent),0 0 0 1px #fff}
      #dk-zoom .dz-stem.playing::before{background:#fff;box-shadow:none}
      #dk-zoom .dz-stem.playing .st-l,#dk-zoom .dz-stem.playing .st-i{color:#08090e}
      #dk-zoom .dz-stem.playing .st-ic{display:none}
      #dk-zoom .dz-stem.playing .st-eq{display:inline-flex}
      /* Wild Transition Stinger Bar — spans neatly across the bottom of the 4-channel stem console */
      #dk-zoom .dz-stem.dz-trans{grid-column:1/-1;flex-direction:row;align-items:center;justify-content:space-between;padding:9px 13px;border-color:rgba(255,255,255,.24);background:linear-gradient(110deg,rgba(28,24,46,.94),rgba(14,16,28,.96))}
      #dk-zoom .dz-stem.dz-trans::before{height:3px;background:linear-gradient(90deg,#FFF100,#EB0C6D,#00BFF3,#50B048);box-shadow:0 0 14px rgba(0,191,243,.55)}
      #dk-zoom .dz-stem.dz-trans .st-tr-l{display:flex;align-items:center;gap:8px;min-width:0}
      #dk-zoom .dz-stem.dz-trans .st-l{background:linear-gradient(90deg,#FFF100,#FF4FA3,#00E5FF,#50E380);-webkit-background-clip:text;background-clip:text;color:transparent;font-size:11px;letter-spacing:.15em}
      #dk-zoom .dz-stem.dz-trans .st-i{font-size:11.5px;color:#b8c2df;font-weight:700}
      #dk-zoom .dz-stem.dz-trans .st-ic{background:rgba(255,255,255,.12);color:#fff;width:22px;height:22px;font-size:10px}
      #dk-zoom .dz-stem.dz-trans.playing{background:linear-gradient(95deg,#FFF100,#EB0C6D,#00BFF3,#50B048);border-color:#fff;box-shadow:0 8px 28px rgba(235,12,109,.55),0 0 0 1px #fff}
      #dk-zoom .dz-stem.dz-trans.playing .st-l,#dk-zoom .dz-stem.dz-trans.playing .st-i{background:none;-webkit-background-clip:initial;background-clip:initial;color:#08090e}
      /* Folded Full-Screen Mode: hide Tap Art to Play and 2K HD pills for a clean card view */
      body:not(.fold-tall) #dk-zoom .dz-play,
      body:not(.fold-tall) #dk-zoom .dz-ai{display:none!important}
      @media (max-width:680px){
        #dk-zoom .dz-stems{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
        #dk-zoom .dz-stems-hd{justify-content:center}
      }
      @media (max-aspect-ratio:1/1){
        body:not(.fold-tall) #dk-zoom .dz-wrap{flex-direction:column;text-align:center;max-width:92vw;padding:18px}
        body:not(.fold-tall) #dk-zoom .dz-art{width:min(68vw,46vh,380px)}
        body:not(.fold-tall) #dk-zoom .dz-row{justify-content:center}
      }`;
    document.head.appendChild(s);
  }
  async function openDeckModal(icon, customPackId = '') {
    ensureDeckModalStyle();
    if (icon === 'om_custom' || customPackId || !decksCache || !decksCache.decks || !decksCache.decks.some(x => x.icon === icon && Array.isArray(x.cards))) {
      try { decksCache = await fetch('/api/decks').then(r => r.json()); decksAt = Date.now(); } catch { }
    }
    const findDeck = () => (decksCache && decksCache.decks || []).find(x => customPackId ? x.customPackId === customPackId : (x.icon === icon && !x.customPackId))
      || (decksCache && decksCache.decks || []).find(x => x.icon === icon);
    const dk = findDeck();
    if (!dk) return;
    let el = document.getElementById('dk-layer');
    if (!el) { el = document.createElement('div'); el.id = 'dk-layer'; document.body.appendChild(el); }
    let dkAudio = null, dkAudioCid = null, dkAudioPart = null, dkPausedBoard = false;
    const syncDeckPlayingUi = () => {
      el.querySelectorAll('.dk-card').forEach(cardEl => {
        cardEl.classList.toggle('playing', !!dkAudioCid && cardEl.dataset.cid === dkAudioCid);
      });
      const art = document.querySelector('#dk-zoom .dz-art');
      if (art) {
        const isPlay = !!dkAudioCid && art.dataset.cid === dkAudioCid && dkAudio && !dkAudio.paused;
        art.classList.toggle('playing', isPlay);
        const lbl = art.querySelector('.dz-play-txt');
        if (lbl) lbl.textContent = isPlay ? (dkAudioPart ? `PLAYING ${dkAudioPart.toUpperCase()} · TAP TO STOP` : 'PLAYING · TAP TO STOP') : '▶ TAP ART TO PLAY';
      }
      document.querySelectorAll('#dk-zoom .dz-stem').forEach(btn => {
        const match = !!dkAudioCid && btn.dataset.cid === dkAudioCid && btn.dataset.part === dkAudioPart;
        const active = match && dkAudio && !dkAudio.paused;
        btn.classList.toggle('playing', !!active);
        btn.classList.toggle('loading', !!(match && dkAudio && dkAudio.paused));
      });
    };
    const stopDeckPreview = () => {
      if (dkAudio) { try { dkAudio.pause(); dkAudio.src = ''; } catch { } dkAudio = null; }
      dkAudioCid = null;
      dkAudioPart = null;
      const zm = document.getElementById('dk-zoom');
      if (zm) zm.classList.remove('dz-immersive');
      if (dkPausedBoard) { dkPausedBoard = false; if (!pauseOpen) post('/api/pause', { on: false }); }
      syncDeckPlayingUi();
    };
    window.__activeDeckStop = stopDeckPreview;
    const toggleDeckPreview = (c, artEl, part = null) => {
      const wantPart = (c.type === 'Wild' && part) ? String(part).toLowerCase() : null;
      if (dkAudio && dkAudioCid === c.cid && dkAudioPart === wantPart) { stopDeckPreview(); return; }
      stopDeckPreview();
      if (c.type === 'Fx') { showToast('FX CARD · NO LOOP'); return; }
      if (artEl) {
        artEl.classList.add('loading');
        const lbl = artEl.querySelector('.dz-play-txt');
        if (lbl) lbl.textContent = wantPart ? `LOADING ${wantPart.toUpperCase()}…` : 'LOADING AUDIO…';
      }
      if (!pauseOpen && !dkPausedBoard) { dkPausedBoard = true; post('/api/pause', { on: true }); }
      const url = '/api/cards/preview?cid=' + encodeURIComponent(c.cid) + (wantPart ? '&part=' + encodeURIComponent(wantPart) : '');
      const aud = new Audio(url);
      aud.loop = wantPart !== 'transition';
      dkAudio = aud; dkAudioCid = c.cid; dkAudioPart = wantPart;
      syncDeckPlayingUi();
      aud.onplaying = () => {
        if (dkAudio !== aud) return;
        if (artEl) artEl.classList.remove('loading');
        syncDeckPlayingUi();
      };
      aud.onended = () => {
        if (dkAudio !== aud) return;
        if (wantPart === 'transition') stopDeckPreview();
      };
      aud.onerror = () => {
        if (dkAudio !== aud) return;
        stopDeckPreview();
        showToast('NO AUDIO AVAILABLE');
      };
      aud.play().catch(() => {
        if (dkAudio !== aud) return;
        stopDeckPreview();
      });
    };
    const openCardZoom = (cards, startIdx, deckObj) => {
      let idx = startIdx, zoomSeq = 0, lastSlideDir = 0, immersive = false;
      let tapTimer = null, lastArtTapAt = 0;
      const clearTapTimer = () => { if (tapTimer) { clearTimeout(tapTimer); tapTimer = null; } lastArtTapAt = 0; };
      let z = document.getElementById('dk-zoom');
      if (!z) { z = document.createElement('div'); z.id = 'dk-zoom'; document.body.appendChild(z); }
      const setImmersive = on => {
        immersive = !!(on && document.body.classList.contains('fold-tall'));
        z.classList.toggle('dz-immersive', immersive);
      };
      const closeZoom = () => { clearTapTimer(); zoomSeq++; setImmersive(false); z.remove(); syncDeckPlayingUi(); };
      const stepZoom = dir => {
        if (!cards || cards.length < 2) return;
        clearTapTimer();
        lastSlideDir = dir;
        idx = (idx + dir + cards.length) % cards.length;
        stopDeckPreview();
        setImmersive(false);
        haptic('tick'); uiSfx('button_select');
        drawZoom();
      };
      const drawZoom = () => {
        const c = cards[idx]; if (!c) return;
        const mySeq = ++zoomSeq;
        const isWild = c.type === 'Wild';
        const col = DC_COLORS[c.type] || '#fff';
        const bg = isWild ? DK_WILD_GRAD : col;
        const glow = isWild ? '#00BFF366' : (col + '55');
        const keyTxt = c.key && c.key !== 'None' ? `${DK_KEYN[c.key] || c.key.replace('♭', 'b')} ${(c.mode || '').toUpperCase()}`.trim() : '';
        const isPlay = !!dkAudioCid && dkAudioCid === c.cid;
        const hasImg = !!(c.image && String(c.image).trim());
        const thumbUrl = hasImg ? `/art/${encodeURIComponent(c.image)}` : OM_FALLBACK_ART;
        const rawUrl = hasImg ? `${thumbUrl}?q=hd` : OM_FALLBACK_ART;
        let hdToggle = true; // true = native 2K AI HD, false = 384px thumb compare
        const slideCls = lastSlideDir > 0 ? ' slide-l' : lastSlideDir < 0 ? ' slide-r' : '';
        lastSlideDir = 0;
        const dkName = (deckObj && deckObj.name) || c.deck || '';
        const dkIcon = (deckObj && deckObj.icon) || c.icon || '';
        const genresArr = Array.isArray(c.genres) ? c.genres.filter(Boolean) : [];
        const instArr = Array.isArray(c.instruments) ? c.instruments.filter(Boolean) : [];
        z.innerHTML = `<button class="dz-nav dz-prev" id="dz-prev">‹</button>
          <div class="dz-wrap${slideCls}">
            <button class="dz-x" id="dz-x">✕</button>
            <div class="dz-art${isPlay ? ' playing' : ''}" id="dz-art" data-cid="${esc(c.cid)}" style="--dz-bg:${bg};--dz-glow:${glow}">
              <img id="dz-img" src="${rawUrl}" draggable="false" alt="">
              <span class="dz-ai on" id="dz-ai" title="Tap to compare 2K HD vs Original Thumb">✨ 2K HD</span>
              <div class="dz-play"><span class="dz-eq"><i></i><i></i><i></i><i></i></span><span class="dz-play-txt">${isPlay ? 'PLAYING · TAP TO STOP' : '▶ TAP ART TO PLAY'}</span></div>
            </div>
            <div class="dz-info">
              <h2>${esc(c.name)}</h2>
              <h3>${esc(c.artist)}</h3>
              <div class="dz-row"><img src="/ui/${CARD_SPR[c.type] || 'sys_wild_card'}" alt=""><span>${esc(c.type === 'Fx' ? 'FX' : c.type)}${c.power ? ` · LEVEL ${c.power}` : ''}</span></div>
              ${dkIcon ? `<div class="dz-row"><i style="-webkit-mask-image:${packMaskCss(dkIcon)};mask-image:${packMaskCss(dkIcon)}"></i><span>${esc(dkName)}</span></div>` : (dkName ? `<div class="dz-row"><span>${esc(dkName)}</span></div>` : '')}
              <div class="dz-row" style="flex-wrap:wrap;gap:8px">
                ${c.bpm ? `<span class="dz-tag">${Math.round(c.bpm)} BPM</span>` : ''}
                ${keyTxt ? `<span class="dz-tag">${esc(keyTxt)}</span>` : ''}
                ${c.year ? `<span class="dz-tag">${esc(c.year)}</span>` : ''}
                ${genresArr.map(g => `<span class="dz-tag">${esc(String(g).toUpperCase())}</span>`).join('')}
              </div>
              ${c.type !== 'Wild' && instArr.length ? `<div class="dz-row" style="flex-wrap:wrap;gap:6px">${instArr.map(inst => `<span class="dz-tag" style="border-color:#ffffff33;color:#e6ecff">🎵 ${esc(inst)}</span>`).join('')}</div>` : ''}
              ${c.type === 'Wild' ? (() => {
                const ins = Array.isArray(c.instruments) ? c.instruments : [];
                const stems = [
                  { part: 'lead', label: 'LEAD', col: '#FFF100', inst: ins[3] || 'Vocals' },
                  { part: 'loop', label: 'LOOP', col: '#EB0C6D', inst: ins[2] || 'Loop' },
                  { part: 'beat', label: 'BEAT', col: '#00BFF3', inst: ins[1] || 'Drums' },
                  { part: 'bass', label: 'BASS', col: '#50B048', inst: ins[0] || 'Bass' },
                ];
                const trAct = isPlay && dkAudioPart === 'transition';
                return `<div class="dz-stems-wrap"><div class="dz-stems-hd"><span>ISOLATED STEMS · TAP TO SOLO</span></div><div class="dz-stems" id="dz-stems">${stems.map(st => {
                  const act = isPlay && dkAudioPart === st.part;
                  return `<button type="button" class="dz-stem${act ? ' playing' : ''}" data-cid="${esc(c.cid)}" data-part="${st.part}" style="--sc:${st.col}"><div class="st-top"><span class="st-l">${st.label}</span><span class="st-ic">▶</span><span class="st-eq"><i></i><i></i><i></i><i></i></span></div><span class="st-i">${esc(st.inst)}</span></button>`;
                }).join('')}<button type="button" class="dz-stem dz-trans${trAct ? ' playing' : ''}" data-cid="${esc(c.cid)}" data-part="transition" style="--sc:#00BFF3"><div class="st-tr-l"><span class="st-l">⚡ WILD TRANSITION</span><span class="st-i">· Play Stinger</span></div><span class="st-ic">▶</span><span class="st-eq"><i></i><i></i><i></i><i></i></span></button></div></div>`;
              })() : ''}
              ${c.isCustom ? `<div class="dz-sm">CUSTOM REMAP${c.uid ? ` · UID ${esc(c.uid)}` : ''}${c.originalName ? ` · BASE: ${esc(c.originalName)}` : ''}${c.hasCustomAudio ? ' · CUSTOM AUDIO' : ''}</div>` : ''}
              ${c.illustrator ? `<div class="dz-sm">ILLUSTRATOR: ${esc(c.illustrator)}</div>` : ''}
              <div class="dz-sm">${idx + 1} / ${cards.length} · SWIPE LEFT / RIGHT TO BROWSE</div>
            </div>
          </div>
          <button class="dz-nav dz-next" id="dz-next">›</button>`;
        const artEl = z.querySelector('#dz-art');
        const imgEl = z.querySelector('#dz-img');
        const aiEl = z.querySelector('#dz-ai');
        let aiRunId = 0;
        let aiScale = 4;
        try { const sv = parseInt(localStorage.getItem('om-ai-scale') || '4', 10); if (sv === 0 || sv === 2 || sv === 4 || sv === 8) aiScale = sv; } catch {}
        let aiMode = aiScale;
        const applyAiMode = mode => {
          aiMode = mode;
          const runId = ++aiRunId;
          try { localStorage.setItem('om-ai-scale', String(mode)); } catch {}
          if (!mode || !window.OMUpscale || !c.image) {
            if (imgEl) imgEl.src = rawUrl;
            if (aiEl) {
              aiEl.style.display = '';
              aiEl.classList.remove('on');
              const nw = imgEl && imgEl.naturalWidth ? ` · ${imgEl.naturalWidth}px` : '';
              aiEl.textContent = 'ORIG' + nw;
            }
            return;
          }
          if (aiEl) { aiEl.style.display = ''; aiEl.classList.remove('on'); aiEl.textContent = `✨ AI ${mode}×…`; }
          setTimeout(() => {
            if (mySeq !== zoomSeq || runId !== aiRunId) return;
            window.OMUpscale.upscaleUrl(rawUrl, mode).then(res => {
              if (mySeq !== zoomSeq || runId !== aiRunId) return;
              if (!res || !res.url) { if (aiEl) { aiEl.classList.remove('on'); aiEl.textContent = 'ORIG'; } return; }
              if (imgEl) imgEl.src = res.url;
              if (aiEl) {
                aiEl.classList.add('on');
                const tag = res.factor > 1 ? `✨ AI ${res.factor}×` : '✨ AI HD';
                aiEl.textContent = res.w ? `${tag} · ${res.w}px` : tag;
              }
            }).catch(() => { if (aiEl && mySeq === zoomSeq && runId === aiRunId) { aiEl.classList.remove('on'); aiEl.textContent = 'ORIG'; } });
          }, 55);
        };
        let isNativeHd = false;
        const onImgReady = () => {
          if (mySeq !== zoomSeq || !imgEl) return;
          if (imgEl.naturalWidth >= 1000) {
            isNativeHd = true;
            if (aiEl) {
              aiEl.style.display = '';
              aiEl.classList.toggle('on', hdToggle);
              aiEl.textContent = hdToggle ? `✨ 2K HD · ${imgEl.naturalWidth}px` : `THUMB · ${imgEl.naturalWidth}px`;
            }
          } else if (!isNativeHd) {
            applyAiMode(aiMode);
          } else if (aiEl && !hdToggle) {
            aiEl.classList.remove('on');
            aiEl.textContent = `THUMB · ${imgEl.naturalWidth}px`;
          }
        };
        if (imgEl) {
          imgEl.onload = onImgReady;
          if (imgEl.complete && imgEl.naturalWidth > 0) onImgReady();
        }
        if (aiEl) {
          const ORDER = [4, 8, 0, 2];
          aiEl.onclick = ev => {
            ev.stopPropagation();
            haptic('tick');
            if (isNativeHd) {
              hdToggle = !hdToggle;
              if (imgEl) imgEl.src = hdToggle ? rawUrl : thumbUrl;
              aiEl.classList.toggle('on', hdToggle);
              aiEl.textContent = hdToggle ? '✨ 2K HD' : 'THUMB · 384px';
              return;
            }
            const next = ORDER[(ORDER.indexOf(aiMode) + 1) % ORDER.length];
            applyAiMode(next);
          };
        }
        // Rock-solid full-screen swipe (left = next, right = prev, down = close) + Unfolded Immersive Tap
        z.ondragstart = ev => ev.preventDefault();
        let sx0 = null, sy0 = null, st0 = 0, dragPid = null, dragAxis = null, didDrag = false;
        let downOnArt = false, downOnBg = false;
        z.onpointerdown = ev => {
          const isImm = z.classList.contains('dz-immersive');
          if (!isImm && ev.target.closest('button, .dz-ai, .dz-x, .dz-nav, .dz-stems, .dz-stem')) return;
          // Record hit targets BEFORE setPointerCapture retargets pointerup's ev.target to z!
          downOnArt = !!ev.target.closest('#dz-art');
          downOnBg = (ev.target === z);
          sx0 = ev.clientX; sy0 = ev.clientY; st0 = performance.now();
          dragPid = ev.pointerId; dragAxis = null; didDrag = false;
          try { z.setPointerCapture(ev.pointerId); } catch {}
        };
        z.onpointermove = ev => {
          if (sx0 == null || ev.pointerId !== dragPid) return;
          const dx = ev.clientX - sx0, dy = ev.clientY - sy0;
          if (!dragAxis && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
            dragAxis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
          }
          if (dragAxis === 'x' && cards.length > 1) {
            didDrag = true;
            artEl.style.transition = 'none';
            artEl.style.transform = `translate3d(${(dx * 0.58).toFixed(1)}px,0,0)`;
          } else if (dragAxis === 'y' && dy > 0) {
            didDrag = true;
            artEl.style.transition = 'none';
            artEl.style.transform = `translate3d(0,${(dy * 0.42).toFixed(1)}px,0)`;
          }
        };
        const finishDrag = ev => {
          if (sx0 == null || ev.pointerId !== dragPid) return;
          const dx = ev.clientX - sx0, dy = ev.clientY - sy0, dt = performance.now() - st0;
          try { z.releasePointerCapture(ev.pointerId); } catch {}
          sx0 = sy0 = dragPid = null;
          artEl.style.transition = 'transform .18s cubic-bezier(.16,1,.3,1)';
          artEl.style.transform = '';
          if (dragAxis === 'x' && cards.length > 1 && (Math.abs(dx) > 36 || (Math.abs(dx) > 20 && dt < 280))) {
            stepZoom(dx < 0 ? 1 : -1);
            return;
          }
          if (dragAxis === 'y' && dy > 82 && Math.abs(dy) > Math.abs(dx) * 1.15) {
            haptic('tap');
            closeZoom();
            return;
          }
          if (!didDrag && ev.type === 'pointerup') {
            // Unfolded immersive mode: single tap anywhere brings all UI back immediately!
            if (z.classList.contains('dz-immersive')) {
              clearTapTimer();
              haptic('tap');
              setImmersive(false);
              return;
            }
            const isUnfolded = document.body.classList.contains('fold-tall');
            const onArt = downOnArt || isUnfolded;
            if (onArt) {
              if (isUnfolded) {
                // Double-tap while unfolded: pure silent full-screen card art view (hides UI without playing audio)
                const now = performance.now();
                if (tapTimer && (now - lastArtTapAt) < 280) {
                  clearTapTimer();
                  if (dkAudio) stopDeckPreview();
                  haptic('double');
                  setImmersive(true);
                } else {
                  clearTapTimer();
                  lastArtTapAt = now;
                  tapTimer = setTimeout(() => {
                    tapTimer = null; lastArtTapAt = 0;
                    if (mySeq !== zoomSeq) return;
                    const wasPlaying = !!dkAudio && dkAudioCid === c.cid && !dkAudioPart;
                    haptic('tap');
                    toggleDeckPreview(c, artEl);
                    if (!wasPlaying && c.type !== 'Fx' && document.body.classList.contains('fold-tall')) {
                      setImmersive(true);
                    }
                  }, 250);
                }
              } else {
                haptic('tap');
                toggleDeckPreview(c, artEl);
              }
            } else if (downOnBg) {
              closeZoom();
            }
          }
        };
        z.onpointerup = finishDrag;
        z.onpointercancel = finishDrag;
        z.onclick = null;
        z.querySelector('#dz-x').onclick = ev => { ev.stopPropagation(); haptic('tap'); closeZoom(); };
        z.querySelector('#dz-prev').onclick = ev => { ev.stopPropagation(); stepZoom(-1); };
        z.querySelector('#dz-next').onclick = ev => { ev.stopPropagation(); stepZoom(1); };
        z.querySelectorAll('.dz-stem').forEach(btn => {
          btn.onclick = ev => {
            ev.stopPropagation();
            clearTapTimer();
            const part = btn.dataset.part;
            const wasSameStem = !!dkAudio && dkAudioCid === c.cid && dkAudioPart === part;
            haptic('tap');
            toggleDeckPreview(c, artEl, part);
            if (!wasSameStem && document.body.classList.contains('fold-tall')) {
              setImmersive(true);
            }
          };
        });
        // Instant background pre-warm of all 4 Wild stems so tapping any stem starts immediately!
        if (c.type === 'Wild' && c.cid) {
          post('/api/cards/prewarm?cid=' + encodeURIComponent(c.cid), {}).catch(() => {});
        }
      };
      drawZoom();
    };
    const DK_TYPE_RANK = { Wild: 0, Lead: 1, Loop: 2, Beat: 3, Bass: 4, Fx: 5 };
    const renderModal = () => {
      const cur = findDeck() || dk;
      const cards = [...(cur.cards || [])].sort((a, b) => {
        const ra = DK_TYPE_RANK[a.type] ?? 6, rb = DK_TYPE_RANK[b.type] ?? 6;
        if (ra !== rb) return ra - rb;
        const pa = a.power || 0, pb = b.power || 0;
        if (pa !== pb) return pa - pb;
        return String(a.name || '').localeCompare(String(b.name || ''));
      });
      el.innerHTML = `<div class="dk-hd">
          <div class="dk-back" id="dk-close"><img src="/ui/sys_back" alt="back"></div>
          <div class="dk-badge"><i style="-webkit-mask-image:${packMaskCss(cur.icon)};mask-image:${packMaskCss(cur.icon)}"></i></div>
          <div class="dk-ttl"><b>${esc(cur.name).toUpperCase()}</b><span>${esc(cur.kind || '').toUpperCase()} · ${cards.length} CARD${cards.length === 1 ? '' : 'S'} · TAP TO PLAY · HOLD TO EXPAND ART</span></div>
          ${cur.customPackId ? `<button class="dk-btn" id="dk-editpack">✎ EDIT PACK</button>` : ''}
        </div>
        <div class="dk-grid" id="dk-grid">${cards.length ? cards.map((c, idx) => {
          const isWild = c.type === 'Wild';
          const col = DC_COLORS[c.type] || '#fff';
          const barBg = isWild ? DK_WILD_GRAD : col;
          const pips = isWild ? '<b>WILD</b>' : c.type === 'Fx' ? '<b>FX</b>'
            : Array.from({ length: Math.max(1, c.power || 1) }, () => '<i></i>').join('');
          const kStr = c.key && c.key !== 'None' ? (DK_KEYN[c.key] || c.key.replace('♭', 'b')) : '';
          const imgSrc = c.image && String(c.image).trim() ? `/art/${encodeURIComponent(c.image)}` : OM_FALLBACK_ART;
          return `<div class="dk-card${dkAudioCid === c.cid ? ' playing' : ''}" data-idx="${idx}" data-cid="${esc(c.cid)}" style="--dk-c:${col}88">
            <div class="im"><img src="${imgSrc}" loading="lazy" decoding="async" alt=""><span class="dk-ptag"><i></i><i></i><i></i>PLAYING</span><div class="pips" style="--cc:${col}">${pips}</div><button class="dk-exp" data-exp="${idx}" title="Full Screen Art">⛶</button></div>
            <div class="bar" style="background:${barBg}"></div>
            <div class="meta">
              <div class="nm">${esc(c.name)}</div>
              <div class="ar">${esc(c.artist)}</div>
              <div class="sub">${esc((c.type || '').toUpperCase())}${c.bpm ? ` · ${Math.round(c.bpm)} BPM` : ''}${kStr ? ` · ${esc(kStr)}` : ''}</div>
            </div></div>`;
        }).join('') : `<div style="grid-column:1/-1;text-align:center;padding:56px 24px;color:#9a9ab0;letter-spacing:.08em"><div style="font-size:20px;font-weight:800;color:#fff;margin-bottom:10px">NO CUSTOM CARDS YET</div><div style="font-size:14px;line-height:1.5">Remap any card in Settings → Card Remapper (or sync from PC/Phone) and your custom cards with full metadata will appear right here.</div></div>`}</div>`;
      el.querySelector('#dk-close').onclick = () => { stopDeckPreview(); haptic('tap'); uiSfx('button_select'); el.remove(); };
      const epBtn = el.querySelector('#dk-editpack');
      if (epBtn && cur.customPackId) {
        epBtn.onclick = () => {
          stopDeckPreview();
          openCustomPackModal({ id: cur.customPackId, name: cur.name, icon: cur.icon }, () => { el.remove(); });
        };
      }
      const grid = el.querySelector('#dk-grid');
      let lpTimer = null, didHold = false, px0 = 0, py0 = 0;
      grid.onpointerdown = ev => {
        if (ev.target.closest('.dk-exp')) return;
        const cardEl = ev.target.closest('.dk-card'); if (!cardEl) return;
        didHold = false; px0 = ev.clientX; py0 = ev.clientY;
        clearTimeout(lpTimer);
        lpTimer = setTimeout(() => {
          didHold = true;
          haptic('heavy');
          uiSfx('card_inspect');
          openCardZoom(cards, +cardEl.dataset.idx, cur);
        }, 360);
      };
      grid.onpointermove = ev => {
        if (lpTimer && (Math.abs(ev.clientX - px0) > 10 || Math.abs(ev.clientY - py0) > 10)) {
          clearTimeout(lpTimer); lpTimer = null;
        }
      };
      grid.onpointerup = grid.onpointercancel = () => { clearTimeout(lpTimer); lpTimer = null; };
      grid.oncontextmenu = ev => ev.preventDefault();
      grid.onclick = ev => {
        const expBtn = ev.target.closest('.dk-exp');
        if (expBtn) {
          ev.stopPropagation();
          haptic('tap');
          uiSfx('card_inspect');
          openCardZoom(cards, +expBtn.dataset.exp, cur);
          return;
        }
        if (didHold) { didHold = false; return; }
        const cardEl = ev.target.closest('.dk-card'); if (!cardEl) return;
        const c = cards[+cardEl.dataset.idx]; if (!c) return;
        haptic('tap');
        toggleDeckPreview(c, null);
      };
    };
    renderModal();
  }

  // ---- Clean Art-First Digital Cards Sheet (Settings -> DIGITAL CARDS) ----
  let dcOpen = false, dcPad = 0, dcFilter = '', dcType = 'ALL', dcPack = 'ALL', dcCatalog = null;
  let dcPrevAudio = null, dcPrevCid = null;
  const DC_COLORS = { Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Wild: '#FFFFFF', Fx: '#B8B8C8' };
  const DC_TYPES = [
    ['SMART', '#22E58B', '✨ SMART'], ['ALL', '#ffffff', 'ALL'], ['WILD', '#ffffff', 'WILD'], ['LEAD', '#FFF100', 'LEAD'], ['LOOP', '#EB0C6D', 'LOOP'], ['BEAT', '#00BFF3', 'BEAT'], ['BASS', '#50B048', 'BASS'], ['FX', '#B8B8C8', 'FX']
  ];
  const PCR_TYPES = [
    ['ALL', '#ffffff', 'ALL'], ['WILD', '#ffffff', 'WILD'], ['LEAD', '#FFF100', 'LEAD'], ['LOOP', '#EB0C6D', 'LOOP'], ['BEAT', '#00BFF3', 'BEAT'], ['BASS', '#50B048', 'BASS'], ['FX', '#B8B8C8', 'FX']
  ];
  const DC_SLOT_NAMES = ['Y / R', 'RED', 'R / B', 'BLUE', 'B / G'];
  const DC_SLOT_GRAD = [
    'linear-gradient(90deg,#FFF100,#EB0C6D)',
    '#EB0C6D',
    'linear-gradient(90deg,#EB0C6D,#00BFF3)',
    '#00BFF3',
    'linear-gradient(90deg,#00BFF3,#50B048)'
  ];
  const DC_SLOT_ACCENT = ['#FFF100', '#EB0C6D', '#00BFF3', '#00BFF3', '#50B048'];
  const DC_SLOT_VALID = [
    ['Lead', 'Wild', 'Fx'],
    ['Loop', 'Wild', 'Fx'],
    ['Loop', 'Beat', 'Wild', 'Fx'],
    ['Beat', 'Wild', 'Fx'],
    ['Bass', 'Wild', 'Fx']
  ];
  const DC_TYPE_DEFAULT_PAD = { Lead: 0, Loop: 1, Beat: 3, Bass: 4 };

  function stopDcPreview() {
    if (dcPrevAudio) { try { dcPrevAudio.pause(); } catch {} dcPrevAudio = null; }
    dcPrevCid = null;
  }
  function ensureDcStyle() {
    if (document.getElementById('dc-style')) return;
    const s = document.createElement('style'); s.id = 'dc-style';
    s.textContent = `#dc-fab{position:fixed;right:14px;bottom:64px;z-index:8500;display:inline-flex;align-items:center;gap:7px;padding:8px 14px;border-radius:999px;border:1.5px solid #ffffff48;background:#101018e6;color:#fff;font:800 12px/1 var(--o-avenir,sans-serif);letter-spacing:.14em;box-shadow:0 4px 16px #000b;cursor:pointer;transition:transform .12s ease}
      body.fold-tall #dc-fab{right:20px;bottom:84px;padding:10px 16px;font-size:13px}
      #dc-fab:active{transform:scale(.93)}
      #dc-fab svg{width:17px;height:17px;flex:none}
      #dc-layer{position:fixed;inset:0;z-index:8600;display:flex;align-items:flex-end;justify-content:center;font-family:var(--o-avenir,sans-serif);color:#fff}
      #dc-layer .dc-dim{position:fixed;inset:0;background:rgba(0,0,0,.72)}
      @keyframes dc-in{from{opacity:0;transform:translate3d(0,44px,0)}to{opacity:1;transform:translate3d(0,0,0)}}
      #dc-layer .dc-panel{position:relative;z-index:1;width:min(1180px,98vw);height:92vh;background:var(--om-bg,#07070b);border:2px solid #ffffff26;border-bottom:0;border-radius:22px 22px 0 0;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 -12px 42px #000e;animation:dc-in .24s cubic-bezier(.16,1,.3,1) both}
      #dc-layer .dc-top{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px 16px 10px;background:var(--om-bar,#0d0d13);border-bottom:1px solid #ffffff1a;flex:none}
      #dc-layer .dc-slots{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;flex:1 1 480px;min-width:0}
      #dc-layer .dc-slot{position:relative;height:56px;border-radius:12px;border:2px solid var(--sg1,#444);background:#0c0c12;overflow:hidden;cursor:pointer;display:flex;align-items:center;gap:8px;padding:4px 8px;box-sizing:border-box;min-width:0}
      #dc-layer .dc-slot:active{transform:scale(.96)}
      #dc-layer .dc-slot.on{border-color:#fff;box-shadow:0 0 0 2px var(--sg1,#fff);background:#171722}
      #dc-layer .dc-slot .sth{width:42px;height:42px;border-radius:8px;object-fit:cover;background:#000;flex:none;border:1px solid #ffffff28}
      #dc-layer .dc-slot .semp{width:42px;height:42px;border-radius:8px;border:2px dashed var(--sg1,#666);display:grid;place-items:center;font:800 14px/1 var(--o-din,sans-serif);color:var(--sg1,#888);flex:none}
      #dc-layer .dc-slot .stx{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
      #dc-layer .dc-slot .stx b{font:800 11.5px/1.15 inherit;letter-spacing:.05em;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #dc-layer .dc-slot .stx span{font:700 10px/1.1 inherit;color:#9a9ab0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #dc-layer .dc-slot .sclr{position:absolute;top:3px;right:3px;width:20px;height:20px;border-radius:50%;border:0;background:rgba(0,0,0,.86);color:#fff;font:800 12px/1 inherit;cursor:pointer;display:grid;place-items:center}
      #dc-layer .dc-acts{display:flex;gap:8px;flex:none;margin-left:auto}
      #dc-layer .dc-btn{border:1px solid #ffffff38;background:#1c1c26;color:#fff;border-radius:999px;padding:10px 15px;font:800 12px/1 inherit;letter-spacing:.1em;cursor:pointer;white-space:nowrap}
      #dc-layer .dc-btn:active{transform:scale(.94)}
      #dc-layer .dc-btn.dm{border:2px solid transparent;background:linear-gradient(#14141d,#14141d) padding-box,${DK_WILD_GRAD} border-box}
      #dc-layer .dc-btn.pri{background:#fff;color:#000;border-color:#fff;padding:10px 20px}
      #dc-layer .dc-bar{display:flex;align-items:center;gap:10px;padding:9px 16px;background:#09090e;border-bottom:1px solid #ffffff16;flex:none;flex-wrap:wrap}
      #dc-layer .dc-search{flex:1;min-width:160px;box-sizing:border-box;padding:10px 15px;border-radius:999px;border:1px solid #ffffff2e;background:#050508;color:#fff;font:600 13px/1.2 inherit;outline:none}
      #dc-layer .dc-pack{padding:10px 13px;border-radius:999px;border:1px solid #ffffff2e;background:#0e0e16;color:#fff;font:700 12px/1.2 inherit;outline:none;max-width:200px}
      #dc-layer .dc-types{display:flex;gap:7px;overflow-x:auto;scrollbar-width:none;padding:2px 0}
      #dc-layer .dc-types::-webkit-scrollbar{display:none}
      #dc-layer .dc-ty{padding:8px 14px;border-radius:999px;border:2px solid var(--tc,#ffffff2a);background:#12121a;color:#d6d6e2;font:800 11px/1 inherit;letter-spacing:.1em;cursor:pointer;white-space:nowrap}
      #dc-layer .dc-ty.on{background:var(--tc,#fff);color:#000;border-color:var(--tc,#fff)}
      #dc-layer .dc-ty[data-dcty="WILD"].on{background:${DK_WILD_GRAD};color:#000;border-color:#fff}
      #dc-layer .dc-ty[data-dcty="SMART"]{border-color:#22E58B88;color:#7dffbe}
      #dc-layer .dc-ty[data-dcty="SMART"].on{background:linear-gradient(135deg,#22E58B,#00E5FF);color:#04130d;border-color:#fff;box-shadow:0 0 16px rgba(34,229,139,.55)}
      #dc-layer .dc-card.smart-perfect{border-color:#22E58B;box-shadow:0 0 18px -4px rgba(34,229,139,.65)}
      #dc-layer .dc-card.smart-harmonic{border-color:#00E5FF;box-shadow:0 0 16px -4px rgba(0,229,255,.5)}
      #dc-layer .dc-card .smart-tag{position:absolute;left:7px;bottom:7px;padding:3px 8px;border-radius:99px;font:900 9.5px/1 inherit;letter-spacing:.08em;z-index:2;box-shadow:0 2px 8px rgba(0,0,0,.75)}
      #dc-layer .dc-card .smart-tag.p{background:#22E58B;color:#04130d}
      #dc-layer .dc-card .smart-tag.h{background:#00E5FF;color:#041018}
      #dc-layer .dc-card .smart-tag.b{background:#FFD000;color:#120d00}
      #dc-layer .dc-grid{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:16px 18px 34px;display:grid;grid-template-columns:repeat(auto-fill,minmax(165px,1fr));grid-auto-rows:max-content;gap:14px;align-content:start;align-items:start}
      #dc-layer .dc-card{position:relative;background:#111118;border-radius:16px;overflow:hidden;border:2px solid #ffffff22;cursor:pointer;display:flex;flex-direction:column;min-height:0;box-sizing:border-box}
      #dc-layer .dc-card:active{transform:scale(.96)}
      #dc-layer .dc-card.live{border-color:var(--cc,#fff);box-shadow:0 0 18px -2px var(--cc,#fff)}
      #dc-layer .dc-card.prev{border-color:#fff100}
      #dc-layer .dc-card.pop{border-color:#fff}
      #dc-layer .dc-card .im{position:relative;width:100%;aspect-ratio:1/1;background:#000;overflow:hidden;flex:none}
      #dc-layer .dc-card .im img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
      #dc-layer .dc-card .pips{position:absolute;top:8px;right:8px;display:flex;gap:3px;align-items:flex-end;background:rgba(0,0,0,.82);padding:4px 7px;border-radius:7px}
      #dc-layer .dc-card .pips i{width:4px;border-radius:1px;background:var(--cc,#fff)}
      #dc-layer .dc-card .pips i:nth-child(1){height:7px}
      #dc-layer .dc-card .pips i:nth-child(2){height:11px}
      #dc-layer .dc-card .pips i:nth-child(3){height:15px}
      #dc-layer .dc-card .pips b{font:800 10px/1 inherit;letter-spacing:.08em;color:#fff}
      #dc-layer .dc-card .live-tag{position:absolute;left:8px;top:8px;background:#fff;color:#000;font:900 10px/1 inherit;letter-spacing:.1em;padding:4px 9px;border-radius:99px;z-index:2}
      #dc-layer .dc-card .bar{height:5px;width:100%;flex:none}
      #dc-layer .dc-card .meta{padding:10px 12px 12px;display:flex;flex-direction:column;gap:3px;flex:none}
      #dc-layer .dc-card .nm{font:800 14px/1.2 inherit;color:#fff;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
      #dc-layer .dc-card .ar{font:600 12.5px/1.2 inherit;color:#b2b2c6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #dc-layer .dc-card .sub{font:700 10px/1.2 inherit;color:#7e7e94;letter-spacing:.08em;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-transform:uppercase}
      @media (max-height:540px){
        #dc-fab{right:10px;bottom:52px;padding:6px 11px;font-size:11px;gap:5px}
        #dc-fab svg{width:14px;height:14px}
        #dc-layer .dc-panel{height:98vh;width:100vw;border-radius:12px 12px 0 0}
        #dc-layer .dc-top{padding:6px 10px;gap:6px;flex-wrap:nowrap}
        #dc-layer .dc-slots{flex:1 1 300px;gap:5px}
        #dc-layer .dc-slot{height:40px;padding:2px 5px;gap:5px;border-radius:9px}
        #dc-layer .dc-slot .sth,#dc-layer .dc-slot .semp{width:30px;height:30px;border-radius:6px;font-size:12px}
        #dc-layer .dc-slot .stx b{font-size:10px}
        #dc-layer .dc-slot .stx span{font-size:8.5px}
        #dc-layer .dc-acts{gap:5px}
        #dc-layer .dc-btn{padding:7px 10px;font-size:10.5px;letter-spacing:.07em}
        #dc-layer .dc-btn.pri{padding:7px 13px}
        #dc-layer .dc-bar{padding:5px 10px;gap:6px;flex-wrap:nowrap}
        #dc-layer .dc-search{flex:0 1 175px;min-width:105px;padding:6px 10px;font-size:12px}
        #dc-layer .dc-pack{max-width:128px;padding:6px 9px;font-size:11px}
        #dc-layer .dc-types{flex:1;min-width:0;gap:5px}
        #dc-layer .dc-ty{padding:6px 10px;font-size:10px}
        #dc-layer .dc-grid{grid-template-columns:repeat(auto-fill,minmax(122px,1fr));padding:8px 10px 16px;gap:9px}
        #dc-layer .dc-card .meta{padding:6px 8px 8px}
        #dc-layer .dc-card .nm{font-size:12px}
        #dc-layer .dc-card .ar{font-size:10.5px}
      }
      body.fold-tall #dc-layer .dc-dim{background:rgba(0,0,0,.46)}
      body.fold-tall #dc-layer .dc-panel{width:100%;height:78vh;border-left:0;border-right:0;border-radius:28px 28px 0 0}
      body.fold-tall #dc-layer .dc-grid{grid-template-columns:repeat(auto-fill,minmax(178px,1fr));gap:15px}`;
    document.head.appendChild(s);
  }
  // ---- Smart Mix Harmonic Compatibility Engine (Camelot Wheel + BPM + Slot Fit) ----
  const CAMELOT_MAJ = { C: 8, Cs: 3, Db: 3, D: 10, Ds: 5, Eb: 5, E: 12, F: 7, Fs: 2, Gb: 2, G: 9, Gs: 4, Ab: 4, A: 11, As: 6, Bb: 6, B: 1 };
  const CAMELOT_MIN = { A: 8, As: 3, Bb: 3, B: 10, C: 5, Cs: 12, Db: 12, D: 7, Ds: 2, Eb: 2, E: 9, F: 4, Fs: 11, Gb: 11, G: 6, Gs: 1, Ab: 1 };
  const SLOT_ACCEPTS_JS = [['Lead', 'Loop', 'Wild'], ['Loop', 'Wild'], ['Loop', 'Beat', 'Wild'], ['Beat', 'Wild'], ['Beat', 'Bass', 'Wild']];
  function parseKeyNorm(k) {
    if (!k || k === 'None') return null;
    const s = String(k).replace('♯', 's').replace('#', 's').replace('♭', 'b').trim();
    const map = { C: 'C', Cs: 'Cs', Db: 'Cs', D: 'D', Ds: 'Ds', Eb: 'Ds', E: 'E', F: 'F', Fs: 'Fs', Gb: 'Fs', G: 'G', Gs: 'Gs', Ab: 'Gs', A: 'A', As: 'As', Bb: 'As', B: 'B' };
    return map[s] || map[s[0]?.toUpperCase() + (s[1] || '').toLowerCase()] || null;
  }
  function camelotPos(keyStr, isMinor) {
    const kn = parseKeyNorm(keyStr);
    if (!kn) return null;
    const num = isMinor ? CAMELOT_MIN[kn] : CAMELOT_MAJ[kn];
    return num ? { num, letter: isMinor ? 'A' : 'B' } : null;
  }
  function scoreSmartCard(c, targetSlot) {
    const mx = (lastState && lastState.mix) || {};
    const pads = (lastState && lastState.pads) || [];
    const hasBoard = pads.some(p => p && p.top);
    if (!hasBoard || !c || c.type === 'Fx') return { score: 0, tag: '', cls: '' };
    const slotOk = targetSlot == null || (SLOT_ACCEPTS_JS[targetSlot] || []).includes(c.type);
    const mixBpm = Number(mx.tempo) || 120;
    const cBpm = Number(c.bpm) || 0;
    let bpmDiff = 999;
    if (cBpm > 0) {
      bpmDiff = Math.min(
        Math.abs(cBpm - mixBpm) / mixBpm,
        Math.abs(cBpm * 2 - mixBpm) / mixBpm,
        Math.abs(cBpm * 0.5 - mixBpm) / mixBpm
      );
    }
    const bpmTight = bpmDiff <= 0.08;
    const bpmGood = bpmDiff <= 0.16;
    if (c.type === 'Beat') {
      if (bpmTight) return { score: slotOk ? 92 : 76, tag: '✨ BPM LOCK', cls: 'p' };
      if (bpmGood) return { score: slotOk ? 78 : 62, tag: '✨ GROOVE FIT', cls: 'h' };
      return { score: 0, tag: '', cls: '' };
    }
    const mixCam = camelotPos(mx.key, !!mx.minor);
    const cardCam = camelotPos(c.key, String(c.mode || '').toLowerCase() === 'minor');
    if (mixCam && cardCam) {
      const dist = Math.min(Math.abs(mixCam.num - cardCam.num), 12 - Math.abs(mixCam.num - cardCam.num));
      const sameKey = dist === 0 && mixCam.letter === cardCam.letter;
      const relKey = dist === 0 && mixCam.letter !== cardCam.letter;
      const adjKey = dist === 1 && mixCam.letter === cardCam.letter;
      if ((sameKey || relKey) && bpmGood) return { score: slotOk ? 100 : 84, tag: '✨ PERFECT', cls: 'p' };
      if (adjKey && bpmGood) return { score: slotOk ? 90 : 74, tag: '✨ HARMONIC', cls: 'h' };
      if (sameKey || relKey) return { score: slotOk ? 82 : 66, tag: '✨ KEY MATCH', cls: 'h' };
      if (adjKey) return { score: slotOk ? 72 : 56, tag: '✨ HARMONIC', cls: 'b' };
    }
    if (bpmTight) return { score: slotOk ? 68 : 52, tag: '✨ BPM LOCK', cls: 'b' };
    return { score: 0, tag: '', cls: '' };
  }
  window.OMSmartMatch = scoreSmartCard;

  // ---- Live Session Audio Recorder State ----
  let fRecOn = false, fRecSec = 0, fRecTimer = null;
  function stopRecUiTimer() { if (fRecTimer) { clearInterval(fRecTimer); fRecTimer = null; } }
  function startRecUiTimer() {
    stopRecUiTimer();
    fRecTimer = setInterval(() => {
      if (!fRecOn) { stopRecUiTimer(); return; }
      fRecSec += 1;
      const pill = document.querySelector('.f-rec-pill');
      if (pill) {
        const m = String(Math.floor(fRecSec / 60)).padStart(2, '0');
        const s = String(Math.floor(fRecSec % 60)).padStart(2, '0');
        pill.innerHTML = `<i></i>REC ${m}:${s}`;
      }
    }, 1000);
  }
  async function toggleLiveRecording() {
    haptic('heavy');
    if (!fRecOn) {
      try {
        const r = await post('/api/record/start', {}).then(x => x.json());
        if (r && r.recording) {
          fRecOn = true; fRecSec = r.seconds || 0;
          startRecUiTimer();
          showToast('● RECORDING LIVE MIX…');
          if (lastState) window.OrigUI.render(lastState);
        } else {
          showToast((r && r.error) || 'RECORDING UNAVAILABLE');
        }
      } catch { showToast('RECORDING FAILED'); }
    } else {
      fRecOn = false; stopRecUiTimer();
      try {
        const r = await post('/api/record/stop', {}).then(x => x.json());
        const sec = r && r.seconds ? `${Math.round(r.seconds)}s` : '';
        const nm = (r && r.fileName) || 'recording.wav';
        showToast(`SAVED REC · ${nm}${sec ? ' (' + sec + ')' : ''}`);
        if (lastState) window.OrigUI.render(lastState);
      } catch { showToast('RECORDING STOPPED'); }
    }
  }
  window.OMRecord = { toggle: toggleLiveRecording, isRecording: () => fRecOn };
  // Sync recorder status on boot
  fetch('/api/record/status').then(r => r.json()).then(d => {
    if (d && d.recording) { fRecOn = true; fRecSec = d.seconds || 0; startRecUiTimer(); }
  }).catch(() => {});

  function renderDcGrid(container) {
    if (!container) return;
    if (!dcCatalog) { container.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:#888;padding:36px;font-size:15px;letter-spacing:.12em">LOADING CARDS…</div>'; return; }
    const pads = (lastState && lastState.pads) || [];
    const onPad = {};
    pads.forEach((p, idx) => { if (p && p.top) onPad[p.top.cid] = idx + 1; });
    const q = dcFilter.trim().toLowerCase();
    const isSmart = dcType === 'SMART';
    let list = dcCatalog.filter(c => {
      if (isSmart) {
        if (c.type === 'Fx') return false;
        if (!(SLOT_ACCEPTS_JS[dcPad] || []).includes(c.type)) return false;
      } else if (dcType !== 'ALL' && c.type.toUpperCase() !== dcType) return false;
      if (dcPack !== 'ALL' && (c.deck || '') !== dcPack) return false;
      if (!q) return true;
      return (c.name || '').toLowerCase().includes(q) || (c.artist || '').toLowerCase().includes(q) || (c.deck || '').toLowerCase().includes(q) || (c.type || '').toLowerCase().includes(q);
    });
    const scored = list.map(c => ({ c, sm: scoreSmartCard(c, dcPad) }));
    if (isSmart) {
      scored.sort((a, b) => (b.sm.score - a.sm.score) || String(a.c.name || '').localeCompare(String(b.c.name || '')));
    }
    const shown = scored.slice(0, 120);
    container.innerHTML = shown.map(({ c, sm }) => {
      const isWild = c.type === 'Wild';
      const col = DC_COLORS[c.type] || '#fff';
      const barBg = isWild ? DK_WILD_GRAD : col;
      const pips = isWild ? '<b>WILD</b>' : c.type === 'Fx' ? '<b>FX</b>'
        : Array.from({ length: Math.max(1, c.power || 1) }, () => '<i></i>').join('');
      const slotNum = onPad[c.cid] || 0;
      const isPrev = dcPrevCid === c.cid;
      const kStr = c.key && c.key !== 'None' ? (DK_KEYN[c.key] || String(c.key).replace('♭', 'b')) : '';
      const smCardCls = !slotNum && sm.score >= 90 ? ' smart-perfect' : !slotNum && sm.score >= 76 ? ' smart-harmonic' : '';
      return `<div class="dc-card${slotNum ? ' live' : ''}${isPrev ? ' prev' : ''}${smCardCls}" data-cid="${esc(c.cid)}" data-ty="${esc(c.type)}" style="--cc:${col}">
        <div class="im"><img src="/art/${encodeURIComponent(c.image)}" loading="lazy" decoding="async" alt="">${slotNum ? `<span class="live-tag">SLOT ${slotNum}</span>` : isPrev ? `<span class="live-tag">🔊 PREVIEW</span>` : ''}${sm.tag ? `<span class="smart-tag ${sm.cls}">${sm.tag}</span>` : ''}<div class="pips" style="--cc:${col}">${pips}</div></div>
        <div class="bar" style="background:${barBg}"></div>
        <div class="meta">
          <div class="nm">${esc(c.name)}</div>
          <div class="ar">${esc(c.artist)}</div>
          <div class="sub">${esc(c.deck || c.type)}${c.bpm ? ` · ${Math.round(c.bpm)} BPM` : ''}${kStr ? ` · ${esc(kStr)}` : ''}</div>
        </div></div>`;
    }).join('')
      + (scored.length > 120 ? `<div style="grid-column:1/-1;text-align:center;color:#999;padding:14px;font-size:13px">Showing 120 of ${scored.length} cards — search or choose a pack to narrow</div>` : '');
  }
  function renderDcSlots(container) {
    if (!container) return;
    const pads = (lastState && lastState.pads) || [];
    container.innerHTML = [0, 1, 2, 3, 4].map(k => {
      const top = pads[k] && pads[k].top;
      const [g1] = GLOW[k];
      return `<div class="dc-slot${dcPad === k ? ' on' : ''}" data-dcpad="${k}" style="--sg1:${g1}">
        ${top ? `<img class="sth" src="/art/${encodeURIComponent(top.image)}" alt=""><div class="stx"><b>${esc(top.name)}</b><span>SLOT ${k + 1}</span></div><button class="sclr" data-dcclear="${k}" title="Clear Slot ${k + 1}">×</button>`
          : `<div class="semp">${k + 1}</div><div class="stx"><b>SLOT ${k + 1}</b><span>${DC_SLOT_NAMES[k]}</span></div>`}
      </div>`;
    }).join('');
  }
  function closeDigitalDrawer() {
    stopDcPreview();
    dcOpen = false;
    document.getElementById('dc-layer')?.remove();
  }
  window.OMDigital = {
    openForSlot: pad => {
      dcPad = Math.max(0, Math.min(4, Number(pad) || 0));
      if (!dcOpen) openDigitalDrawer();
      else {
        renderDcSlots(document.getElementById('dc-slots'));
        if (dcType === 'SMART') renderDcGrid(document.getElementById('dc-grid'));
      }
    },
    close: closeDigitalDrawer,
    isOpen: () => dcOpen,
    getPad: () => dcPad,
    setPad: pad => {
      dcPad = Math.max(0, Math.min(4, Number(pad) || 0));
      if (dcOpen) {
        renderDcSlots(document.getElementById('dc-slots'));
        if (dcType === 'SMART') renderDcGrid(document.getElementById('dc-grid'));
      }
    },
  };
  window.OMState = () => lastState;
  window.OMSettings = () => settingsCache;
  window.OMToast = showToast;
  window.OMPost = post;
  function openCollectionSearchModal() {
    if (!document.getElementById('cs-style')) {
      const s = document.createElement('style'); s.id = 'cs-style';
      s.textContent = `#cs-layer{position:fixed;inset:0;z-index:9200;background:var(--om-bg,#07070c);color:#fff;font-family:var(--o-avenir,sans-serif);display:flex;flex-direction:column;animation:dk-in .28s cubic-bezier(.16,1,.3,1) both}
        #cs-layer .cs-hd{display:flex;align-items:center;gap:12px;padding:12px 18px;background:#12121a;border-bottom:1px solid #ffffff20;flex:none}
        #cs-layer .cs-hd input{flex:1;padding:10px 14px;border-radius:12px;border:1px solid #ffffff2e;background:#09090e;color:#fff;font:700 15px/1.2 inherit;outline:none}
        #cs-layer .cs-hd button{padding:10px 20px;border-radius:99px;border:0;background:#fff;color:#000;font:800 12px/1 inherit;letter-spacing:.12em;cursor:pointer}
        #cs-layer .cs-meta{padding:8px 18px;font:700 12px/1 inherit;letter-spacing:.1em;color:#9a9ab0;flex:none}
        #cs-layer .cs-grid{flex:1;min-height:0;overflow-y:auto;padding:8px 18px 22px;display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:12px;align-content:start}
        #cs-layer .cs-card{background:#15151f;border:2px solid #ffffff1c;border-radius:10px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column}
        #cs-layer .cs-card .im{position:relative;width:100%;padding-top:100%;background:#000}
        #cs-layer .cs-card .im img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
        #cs-layer .cs-card .bar{height:4px;flex:none}
        #cs-layer .cs-card .tx{padding:7px 8px}
        #cs-layer .cs-card b{display:block;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        #cs-layer .cs-card span{display:block;font-size:10.5px;color:#aaa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}`;
      document.head.appendChild(s);
    }
    let el = document.getElementById('cs-layer');
    if (!el) { el = document.createElement('div'); el.id = 'cs-layer'; document.body.appendChild(el); }
    let q = '', previewAudio = null, previewCid = null, csPausedBoard = false;
    const stopPrev = () => {
      if (previewAudio) { try { previewAudio.pause(); previewAudio.src = ''; } catch {} previewAudio = null; previewCid = null; }
      if (csPausedBoard) { csPausedBoard = false; if (!pauseOpen) post('/api/pause', { on: false }); }
    };
    window.__activeSearchStop = () => { stopPrev(); if (document.getElementById('cs-layer')) render(); };
    const render = () => {
      const all = dcCatalog || [];
      const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const list = terms.length ? all.filter(c => {
        const hay = `${c.name || ''} ${c.artist || ''} ${c.deck || ''} ${c.type || ''} ${Math.round(c.bpm || 0)} ${(c.instruments || []).join(' ')}`.toLowerCase();
        return terms.every(t => hay.includes(t));
      }) : all.slice(0, 80);
      const meta = el.querySelector('#cs-meta');
      if (meta) meta.textContent = all.length ? `${list.length} CARD${list.length === 1 ? '' : 'S'} · TAP ANY CARD TO PREVIEW AUDIO` : 'LOADING CARDS…';
      const grid = el.querySelector('#cs-grid');
      if (!grid) return;
      grid.innerHTML = list.slice(0, 120).map(c => {
        const col = DC_COLORS[c.type] || '#fff';
        const bar = c.type === 'Wild' ? 'linear-gradient(90deg,#EB0C6D,#FFF100,#50B048,#00BFF3)' : col;
        const playing = previewCid === c.cid;
        return `<div class="cs-card" data-cscid="${esc(c.cid)}" style="${playing ? 'border-color:#fff;box-shadow:0 0 18px #fff5' : ''}">
          <div class="im"><img src="/art/${encodeURIComponent(c.image)}" loading="lazy" alt=""></div>
          <div class="bar" style="background:${bar}"></div>
          <div class="tx"><b>${playing ? '🔊 ' : ''}${esc(c.name)}</b><span>${esc(c.artist)}</span></div>
        </div>`;
      }).join('');
    };
    el.innerHTML = `<div class="cs-hd"><input id="cs-in" type="search" placeholder="Search all 440 songs, artists, instruments, BPM, packs…"><button id="cs-x">DONE</button></div>
      <div class="cs-meta" id="cs-meta">LOADING CARDS…</div><div class="cs-grid" id="cs-grid"></div>`;
    el.querySelector('#cs-x').onclick = () => { stopPrev(); haptic('tap'); el.remove(); };
    el.querySelector('#cs-in').oninput = e => { q = e.target.value; render(); };
    el.querySelector('#cs-grid').onclick = e => {
      const card = e.target.closest('[data-cscid]'); if (!card) return;
      const cid = card.dataset.cscid;
      haptic('tap');
      if (previewCid === cid) { stopPrev(); render(); return; }
      stopPrev();
      previewCid = cid;
      if (!pauseOpen && !csPausedBoard) { csPausedBoard = true; post('/api/pause', { on: true }); }
      previewAudio = new Audio('/api/cards/preview?cid=' + encodeURIComponent(cid));
      previewAudio.loop = true;
      previewAudio.play().catch(() => { stopPrev(); render(); });
      render();
    };
    if (!dcCatalog) fetch('/api/cards').then(r => r.json()).then(d => { dcCatalog = d; if (document.getElementById('cs-layer')) render(); }).catch(() => {});
    else render();
    setTimeout(() => el.querySelector('#cs-in')?.focus(), 60);
  }
  function openDigitalDrawer() {
    ensureDcStyle();
    dcOpen = true;
    const fillPacks = () => {
      const sel = document.getElementById('dc-pack');
      if (!sel || !dcCatalog) return;
      const packs = [...new Set(dcCatalog.map(c => c.deck).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      sel.innerHTML = `<option value="ALL">ALL PACKS (${packs.length})</option>` + packs.map(p => `<option value="${esc(p)}"${dcPack === p ? ' selected' : ''}>${esc(p)}</option>`).join('');
    };
    if (!dcCatalog) fetch('/api/cards').then(r => r.json()).then(d => { dcCatalog = d; fillPacks(); renderDcGrid(document.getElementById('dc-grid')); }).catch(() => {});
    let el = document.getElementById('dc-layer');
    if (!el) { el = document.createElement('div'); el.id = 'dc-layer'; document.body.appendChild(el); }
    el.innerHTML = `<div class="dc-dim" id="dc-close-dim"></div>
      <div class="dc-panel">
        <div class="dc-top" id="dc-head">
          <div class="dc-slots" id="dc-slots"></div>
          <div class="dc-acts">
            <button class="dc-btn" id="dc-rand" title="Drop a harmonically matched mix!">🎲 MIX</button>
            <button class="dc-btn" id="dc-clrall" title="Clear all 5 slots">CLEAR</button>
            <button class="dc-btn dm" id="dc-dmbtn" title="DropMix Button">DM</button>
            <button class="dc-btn pri" id="dc-close">DONE</button>
          </div>
        </div>
        <div class="dc-bar">
          <input class="dc-search" id="dc-search" type="search" placeholder="Search song, artist, or pack…" value="${esc(dcFilter)}">
          <select class="dc-pack" id="dc-pack"><option value="ALL">ALL PACKS</option></select>
          <div class="dc-types" id="dc-types">${DC_TYPES.map(([t, col, lbl]) => `<span class="dc-ty${dcType === t ? ' on' : ''}" data-dcty="${t}" style="--tc:${col}">${lbl}</span>`).join('')}</div>
        </div>
        <div class="dc-grid" id="dc-grid"></div>
      </div>`;
    fillPacks();
    renderDcSlots(document.getElementById('dc-slots'));
    renderDcGrid(document.getElementById('dc-grid'));
    el.querySelector('#dc-close').onclick = el.querySelector('#dc-close-dim').onclick = () => { haptic('tap'); closeDigitalDrawer(); };
    // Swipe down on the sheet header to dismiss cleanly
    const dcHead = el.querySelector('#dc-head');
    let dcSwipeY = null;
    dcHead.addEventListener('pointerdown', ev => { if (!ev.target.closest('input,select,button')) dcSwipeY = ev.clientY; }, { passive: true });
    dcHead.addEventListener('pointerup', ev => { if (dcSwipeY != null && ev.clientY - dcSwipeY > 44) { haptic('tap'); closeDigitalDrawer(); } dcSwipeY = null; }, { passive: true });

    el.querySelector('#dc-dmbtn').onclick = () => { haptic('heavy'); post('/api/button', {}); showToast('DROPMIX BUTTON'); };
    el.querySelector('#dc-clrall').onclick = () => {
      stopDcPreview();
      haptic('heavy'); uiSfx('card_removed_scratch');
      for (let i = 0; i < 5; i++) post('/api/digital/clear', { pad: i });
      showToast('BOARD CLEARED');
    };
    el.querySelector('#dc-rand').onclick = () => {
      if (!dcCatalog || !dcCatalog.length) return;
      stopDcPreview();
      haptic('double'); uiSfx('button_select');
      const slotTypes = [['Lead', 'Wild'], ['Loop', 'Wild'], ['Loop', 'Beat', 'Wild'], ['Beat', 'Wild'], ['Bass', 'Wild']];
      const used = new Set();
      if (dcType === 'SMART') {
        const seedPool = dcCatalog.filter(c => c.type !== 'Fx' && c.bpm && c.key && c.key !== 'None' && (c.type === 'Lead' || c.type === 'Loop' || c.type === 'Wild'));
        const seed = seedPool.length ? seedPool[Math.floor(Math.random() * seedPool.length)] : dcCatalog[Math.floor(Math.random() * dcCatalog.length)];
        const seedCam = seed ? camelotPos(seed.key, String(seed.mode || '').toLowerCase() === 'minor') : null;
        const seedBpm = Number(seed && seed.bpm) || 120;
        const scoreAgainstSeed = c => {
          let sc = 0;
          const cb = Number(c.bpm) || 0;
          if (cb > 0) {
            const bd = Math.min(Math.abs(cb - seedBpm) / seedBpm, Math.abs(cb * 2 - seedBpm) / seedBpm, Math.abs(cb * 0.5 - seedBpm) / seedBpm);
            if (bd <= 0.08) sc += 45; else if (bd <= 0.16) sc += 28;
          }
          if (c.type === 'Beat') return sc + 25;
          const cc = camelotPos(c.key, String(c.mode || '').toLowerCase() === 'minor');
          if (seedCam && cc) {
            const dist = Math.min(Math.abs(seedCam.num - cc.num), 12 - Math.abs(seedCam.num - cc.num));
            if (dist === 0) sc += 55;
            else if (dist === 1 && seedCam.letter === cc.letter) sc += 40;
          }
          return sc + Math.random() * 8;
        };
        const seedPad = seed ? (DC_TYPE_DEFAULT_PAD[seed.type] ?? 0) : -1;
        for (let pad = 0; pad < 5; pad++) {
          if (pad === seedPad && seed) {
            used.add(seed.cid);
            post('/api/digital/play', { cid: seed.cid, pad });
            continue;
          }
          const pool = dcCatalog.filter(c => slotTypes[pad].includes(c.type) && !used.has(c.cid));
          if (!pool.length) continue;
          pool.sort((a, b) => scoreAgainstSeed(b) - scoreAgainstSeed(a));
          const topN = pool.slice(0, Math.min(6, pool.length));
          const pick = topN[Math.floor(Math.random() * topN.length)];
          used.add(pick.cid);
          post('/api/digital/play', { cid: pick.cid, pad });
        }
        showToast('✨ SMART HARMONIC MIX DROPPED');
        return;
      }
      for (let pad = 0; pad < 5; pad++) {
        const pool = dcCatalog.filter(c => slotTypes[pad].includes(c.type) && !used.has(c.cid));
        if (!pool.length) continue;
        const pick = pool[Math.floor(Math.random() * pool.length)];
        used.add(pick.cid);
        post('/api/digital/play', { cid: pick.cid, pad });
      }
      showToast('SURPRISE MIX DROPPED');
    };
    el.querySelector('#dc-slots').onclick = e => {
      const clr = e.target.closest('[data-dcclear]');
      if (clr) { e.stopPropagation(); haptic('tap'); post('/api/digital/clear', { pad: +clr.dataset.dcclear }); uiSfx('card_removed_scratch'); return; }
      const s = e.target.closest('[data-dcpad]'); if (!s) return;
      dcPad = +s.dataset.dcpad; haptic('tap'); uiSfx('button_select'); renderDcSlots(document.getElementById('dc-slots'));
      if (dcType === 'SMART') renderDcGrid(document.getElementById('dc-grid'));
    };
    el.querySelector('#dc-pack').onchange = e => { dcPack = e.target.value; haptic('tap'); renderDcGrid(document.getElementById('dc-grid')); };
    el.querySelector('#dc-types').onclick = e => {
      const t = e.target.closest('[data-dcty]'); if (!t) return;
      dcType = t.dataset.dcty; haptic('tap');
      el.querySelectorAll('.dc-ty').forEach(x => x.classList.toggle('on', x.dataset.dcty === dcType));
      renderDcGrid(document.getElementById('dc-grid'));
    };
    el.querySelector('#dc-search').oninput = e => { dcFilter = e.target.value; renderDcGrid(document.getElementById('dc-grid')); };

    // Long-press any card to audition audio; tap to drop (with smart auto-slot routing if incompatible!)
    const gridEl = el.querySelector('#dc-grid');
    let dcLpTimer = null, dcDidLong = false;
    gridEl.onpointerdown = e => {
      const card = e.target.closest('[data-cid]'); if (!card) return;
      dcDidLong = false;
      clearTimeout(dcLpTimer);
      const cid = card.dataset.cid;
      dcLpTimer = setTimeout(() => {
        dcDidLong = true;
        haptic('heavy');
        if (dcPrevCid === cid) { stopDcPreview(); showToast('PREVIEW STOPPED'); }
        else {
          stopDcPreview();
          dcPrevCid = cid;
          dcPrevAudio = new Audio('/api/cards/preview?cid=' + encodeURIComponent(cid));
          dcPrevAudio.loop = true;
          dcPrevAudio.play().catch(() => {});
          const nm = card.querySelector('.nm')?.textContent || 'CARD';
          showToast('PREVIEW · ' + nm);
        }
        renderDcGrid(gridEl);
      }, 380);
    };
    gridEl.onpointermove = e => { if (dcLpTimer && (Math.abs(e.movementY) > 6 || Math.abs(e.movementX) > 6)) { clearTimeout(dcLpTimer); dcLpTimer = null; } };
    gridEl.onpointerup = gridEl.onpointercancel = () => { clearTimeout(dcLpTimer); dcLpTimer = null; };
    gridEl.onclick = e => {
      if (dcDidLong) { dcDidLong = false; return; }
      const card = e.target.closest('[data-cid]'); if (!card) return;
      stopDcPreview();
      const cid = card.dataset.cid, ty = card.dataset.ty || '';
      let targetPad = dcPad;
      if (ty && !DC_SLOT_VALID[dcPad].includes(ty) && DC_TYPE_DEFAULT_PAD[ty] != null) {
        targetPad = DC_TYPE_DEFAULT_PAD[ty];
        dcPad = targetPad;
        renderDcSlots(document.getElementById('dc-slots'));
        showToast(`SLOT ${targetPad + 1} · ${ty.toUpperCase()}`);
      }
      card.classList.add('pop');
      setTimeout(() => card.classList.remove('pop'), 260);
      haptic('tap');
      post('/api/digital/play', { cid, pad: targetPad });
      uiSfx('button_select');
    };
  }
  function syncDigitalCardsUi() {
    const isFreestyle = !window.__menu && !!(lastState && lastState.mode && lastState.mode.id === 'freestyle');
    const enabled = !!(settingsCache && settingsCache.digitalCards && isFreestyle);
    let fab = document.getElementById('dc-fab');
    if (enabled) {
      ensureDcStyle();
      if (!fab) {
        fab = document.createElement('button'); fab.id = 'dc-fab';
        fab.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="12" height="16" rx="2.5"/><path d="M9 3h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-1"/></svg>CARDS`;
        fab.onclick = () => { haptic('tap'); uiSfx('button_select'); openDigitalDrawer(); };
        document.body.appendChild(fab);
      }
      if (dcOpen) {
        renderDcSlots(document.getElementById('dc-slots'));
        const pads = (lastState && lastState.pads) || [], onPad = {};
        pads.forEach((p, idx) => { if (p && p.top) onPad[p.top.cid] = idx + 1; });
        document.querySelectorAll('#dc-grid .dc-card').forEach(el => {
          const sn = onPad[el.dataset.cid] || 0;
          const isPrev = dcPrevCid === el.dataset.cid;
          el.classList.toggle('live', !!sn);
          el.classList.toggle('prev', isPrev);
          let tg = el.querySelector('.live-tag');
          if (sn || isPrev) {
            if (!tg) { tg = document.createElement('span'); tg.className = 'live-tag'; el.querySelector('.im')?.appendChild(tg); }
            tg.textContent = sn ? 'SLOT ' + sn : '🔊 PREVIEW';
          } else if (tg) tg.remove();
        });
      }
    } else {
      if (fab) fab.remove();
      if (dcOpen) closeDigitalDrawer();
    }
  }
  // ---- Card Switcher / Remapper (per-UID duplicate card remapping: art, artist, title, audio + Reset to OG) ----
  let rmOpen = false, rmData = null, rmTimer = null, rmSelUid = null, rmDraft = null, rmSearch = '', rmType = 'ALL', rmStatus = '';
  function ensureRmStyle() {
    if (document.getElementById('rm-style')) return;
    const s = document.createElement('style'); s.id = 'rm-style';
    s.textContent = `#rm-layer{position:fixed;inset:0;z-index:9200;background:var(--om-bg,#0a0a0e);color:#fff;font-family:var(--o-avenir,sans-serif);display:flex;flex-direction:column;animation:dk-in .44s cubic-bezier(.16,1,.3,1) both}
      #rm-layer .rm-hd{display:flex;align-items:center;gap:10px;padding:10px 16px;background:#14141a;border-bottom:1px solid #ffffff20;flex:none}
      #rm-layer .rm-hd b{font-size:17px;letter-spacing:.14em;flex:1}
      #rm-layer .rm-btn{border:1px solid #ffffff38;background:#22222c;color:#fff;border-radius:8px;padding:7px 13px;font:800 12px/1 inherit;letter-spacing:.08em;cursor:pointer}
      #rm-layer .rm-btn.pri{background:#fff;color:#000;border-color:#fff}
      #rm-layer .rm-btn.bad{background:#b81d24;border-color:#ff4d54;color:#fff}
      #rm-layer .rm-btn:active{transform:scale(.95)}
      #rm-layer .rm-body{flex:1;min-height:0;display:grid;grid-template-columns:minmax(250px,36%) 1fr;overflow:hidden}
      #rm-layer .rm-left{border-right:1px solid #ffffff1c;overflow-y:auto;padding:10px 12px;display:flex;flex-direction:column;gap:10px;background:#0e0e13}
      #rm-layer .rm-sec{font:800 11px/1 inherit;letter-spacing:.14em;color:#999;display:flex;align-items:center;justify-content:space-between;margin-top:4px}
      #rm-layer .rm-item{display:flex;align-items:center;gap:10px;padding:8px;border-radius:10px;background:#171720;border:2px solid #ffffff18;cursor:pointer}
      #rm-layer .rm-item.on{border-color:#fff;box-shadow:0 0 14px #fff4}
      #rm-layer .rm-item img{width:48px;height:48px;border-radius:6px;object-fit:cover;background:#000;flex:none}
      #rm-layer .rm-item .tx{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
      #rm-layer .rm-item .nm{font:800 12px/1.15 inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #rm-layer .rm-item .ar{font:600 11px/1.15 inherit;color:#aaa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #rm-layer .rm-item .uid{font:700 10px/1 monospace;color:#7fd4ff;margin-top:2px}
      #rm-layer .rm-tag{display:inline-block;padding:2px 6px;border-radius:4px;background:#eb0c6d;color:#fff;font:800 9px/1 inherit;letter-spacing:.08em;margin-left:5px}
      #rm-layer .rm-right{overflow-y:auto;padding:12px 16px;display:flex;flex-direction:column;gap:12px}
      #rm-layer .rm-empty{margin:auto;text-align:center;color:#999;max-width:420px;line-height:1.5;font-size:14px}
      #rm-layer .rm-prev{display:flex;gap:14px;align-items:center;padding:12px;border-radius:12px;background:#16161f;border:1px solid #ffffff22}
      #rm-layer .rm-prev img{width:84px;height:84px;border-radius:8px;object-fit:cover;background:#000;flex:none;border:2px solid #fff4}
      #rm-layer .rm-prev .meta{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
      #rm-layer .rm-prev .meta b{font-size:16px;letter-spacing:.06em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #rm-layer .rm-prev .meta span{font-size:12px;color:#bbb}
      #rm-layer .rm-prev .meta small{font-size:11px;color:#7fd4ff}
      #rm-layer .rm-form{display:grid;grid-template-columns:1fr 1fr;gap:8px;background:#13131b;border:1px solid #ffffff1a;border-radius:10px;padding:10px}
      #rm-layer .rm-field{display:flex;flex-direction:column;gap:4px}
      #rm-layer .rm-field label{font:800 10px/1 inherit;letter-spacing:.12em;color:#999}
      #rm-layer .rm-field input,#rm-layer .rm-field select{padding:7px 9px;border-radius:6px;border:1px solid #ffffff28;background:#09090d;color:#fff;font:600 13px/1.2 inherit;outline:none}
      #rm-layer .rm-insts{display:flex;flex-wrap:wrap;gap:6px}
      #rm-layer .rm-inst{display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border-radius:99px;border:1px solid #ffffff2a;background:#0b0b10;color:#aaa;font:800 11px/1 inherit;letter-spacing:.08em;cursor:pointer}
      #rm-layer .rm-inst i{width:16px;height:16px;background:currentColor;-webkit-mask:center/contain no-repeat;mask:center/contain no-repeat}
      #rm-layer .rm-inst.on{background:#fff;color:#000;border-color:#fff}
      #rm-layer .rm-uploads{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding-top:4px}
      #rm-layer .rm-wild{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:8px;border-radius:8px;background:#0d0d14;border:1px solid #ffffff24}
      #rm-layer .rm-wslot{display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:6px;background:#161620;border-left:4px solid var(--wc,#fff)}
      #rm-layer .rm-wslot .wl{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
      #rm-layer .rm-wslot .wl b{font-size:10px;letter-spacing:.12em}
      #rm-layer .rm-wslot .wl span{font-size:10px;color:#aaa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #rm-layer .rm-wnote{grid-column:1/-1;font-size:10px;color:#7fd4ff;letter-spacing:.04em}
      #rm-layer .rm-chooser{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-top:4px}
      #rm-layer .rm-tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:16px 10px;border-radius:12px;background:#15151f;border:2px solid var(--tc,#fff);cursor:pointer;text-align:center;transition:transform .12s,box-shadow .12s}
      #rm-layer .rm-tile:active{transform:scale(.95)}
      #rm-layer .rm-tile.wild{background:linear-gradient(135deg,#2a2614,#2a1220,#112630,#142817);border-color:#fff;box-shadow:0 0 18px #fff3}
      #rm-layer .rm-tile img{height:54px;object-fit:contain}
      #rm-layer .rm-tile b{font:800 14px/1 inherit;letter-spacing:.12em}
      #rm-layer .rm-tile small{font:600 10px/1.25 inherit;color:#bbb}
      #rm-layer .rm-typebar{display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:10px;background:#171722;border-left:5px solid var(--tc,#fff)}
      #rm-layer .rm-typebar b{font-size:14px;letter-spacing:.12em;flex:1}
      #rm-layer .rm-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      #rm-layer .rm-msg{font:700 12px/1.2 inherit;color:#7dff8a;margin-left:auto}
      #rm-layer .rm-pick-hd{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      #rm-layer .rm-pick-hd input{flex:1;min-width:160px;padding:8px 10px;border-radius:8px;border:1px solid #ffffff30;background:#09090d;color:#fff;font:600 13px/1.2 inherit;outline:none}
      #rm-layer .rm-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(98px,1fr));gap:8px;max-height:280px;overflow-y:auto;padding-right:4px}
      #rm-layer .rm-card{background:#181822;border-radius:7px;overflow:hidden;border:2px solid #ffffff1a;cursor:pointer;display:flex;flex-direction:column}
      #rm-layer .rm-card.sel{border-color:#fff;box-shadow:0 0 12px #fff6}
      #rm-layer .rm-card img{width:100%;aspect-ratio:1;object-fit:cover;display:block;background:#000}
      #rm-layer .rm-card .bar{height:3px}
      #rm-layer .rm-card .cmeta{padding:5px 6px}
      #rm-layer .rm-card .cnm{font:800 10px/1.15 inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #rm-layer .rm-card .car{font:600 9px/1.15 inherit;color:#aaa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`;
    document.head.appendChild(s);
  }
  function findRmEntry(uid) {
    if (!rmData || !uid) return null;
    return (rmData.onBoard || []).find(x => x.uid === uid) || (rmData.remaps || []).find(x => x.uid === uid) || null;
  }
  function selectRmCard(uid) {
    rmSelUid = uid; rmStatus = '';
    const e = findRmEntry(uid);
    if (!e) { rmDraft = null; renderRemapper(); return; }
    const r = e.remap || {}, eff = e.effective || e.original || {};
    rmDraft = {
      uid: e.uid,
      originalCid: e.original?.cid || r.originalCid || '',
      targetCid: r.targetCid || '',
      customName: r.customName || '',
      customArtist: r.customArtist || '',
      customImage: r.customImage || '',
      customAudioCid: r.customAudioCid || '',
      customAudioFile: r.customAudioFile || '',
      customWildLead: r.customWildLead || '',
      customWildLoop: r.customWildLoop || '',
      customWildBeat: r.customWildBeat || '',
      customWildBass: r.customWildBass || '',
      customTransitionFile: r.customTransitionFile || '',
      customType: r.customType || '',
      pickedType: '',
      customBpm: r.customBpm ?? '',
      customKey: r.customKey || '',
      customMode: r.customMode || '',
      customPower: r.customPower ?? '',
      customGenres: r.customGenres || '',
      customYear: r.customYear || '',
      customInstruments: Array.isArray(r.customInstruments) ? [...r.customInstruments] : [],
      customPack: r.customPack || '',
      previewImage: eff.image || e.original?.image || '',
      previewName: eff.name || e.original?.name || 'Unknown',
      previewArtist: eff.artist || e.original?.artist || '',
      previewType: eff.type || e.original?.type || 'Loop',
    };
    renderRemapper();
  }
  function fetchRemaps() {
    fetch('/api/remaps').then(r => r.json()).then(d => {
      rmData = d;
      if (!rmSelUid && (d.onBoard || []).length === 1) selectRmCard(d.onBoard[0].uid);
      else if (!rmDraft) renderRemapper();
      else renderRemapperLeft();
    }).catch(() => {});
  }
  function renderRemapperLeft() {
    const left = document.getElementById('rm-left'); if (!left) return;
    const d = rmData || { board: 'searching', onBoard: [], remaps: [] };
    const row = (e, slotLbl) => {
      const eff = e.effective || e.original || {}, orig = e.original || {};
      const remapped = !!e.remap || !!e.isRemapped;
      return `<div class="rm-item${rmSelUid === e.uid ? ' on' : ''}" data-rmuid="${esc(e.uid)}">
        <img src="/art/${encodeURIComponent(eff.image || orig.image || '')}" alt="">
        <div class="tx">
          <div class="nm">${esc(eff.name || orig.name || 'Unknown')}${remapped ? '<span class="rm-tag">SWAPPED</span>' : ''}</div>
          <div class="ar">${esc(eff.artist || orig.artist || '')}${remapped && orig.name && orig.name !== eff.name ? ` · OG: ${esc(orig.name)}` : ''}</div>
          <div class="uid">${slotLbl ? slotLbl + ' · ' : ''}UID ${esc(e.uid.slice(-8))}</div>
        </div>
        ${remapped ? `<button class="rm-btn bad" data-rmreset="${esc(e.uid)}" title="Reset to OG card">OG</button>` : ''}
      </div>`;
    };
    const onB = d.onBoard || [], saved = d.remaps || [];
    left.innerHTML = `<div class="rm-sec"><span>ON BOARD (${onB.length}) · ${esc((d.board || 'searching').toUpperCase())}</span><button class="rm-btn" id="rm-refresh">SCAN</button></div>
      ${onB.length ? onB.map(e => row(e, `SLOT ${e.slot + 1}`)).join('') : '<div style="font-size:12px;color:#777;padding:8px 2px">Place a physical DropMix card on any slot of the board to detect its unique NFC UID.</div>'}
      <div class="rm-sec" style="margin-top:10px"><span>SAVED SWITCHES (${saved.length})</span>${saved.length ? '<button class="rm-btn bad" id="rm-resetall">RESET ALL</button>' : ''}</div>
      ${saved.length ? saved.map(e => row(e, '')).join('') : '<div style="font-size:12px;color:#777;padding:8px 2px">No cards swapped yet.</div>'}`;
  }
  function renderRemapperGrid() {
    const g = document.getElementById('rm-grid'); if (!g) return;
    if (!dcCatalog) { g.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:#888;padding:18px">Loading 440 cards…</div>'; return; }
    const q = rmSearch.trim().toLowerCase();
    const list = dcCatalog.filter(c => {
      if (rmType !== 'ALL' && c.type.toUpperCase() !== rmType) return false;
      if (!q) return true;
      return (c.name || '').toLowerCase().includes(q) || (c.artist || '').toLowerCase().includes(q) || (c.deck || '').toLowerCase().includes(q);
    });
    g.innerHTML = list.slice(0, 90).map(c => `<div class="rm-card${rmDraft && rmDraft.targetCid === c.cid ? ' sel' : ''}" data-rmpick="${esc(c.cid)}">
      <img src="/art/${encodeURIComponent(c.image)}" loading="lazy" alt="">
      <div class="bar" style="background:${DC_COLORS[c.type] || '#fff'}"></div>
      <div class="cmeta"><div class="cnm">${esc(c.name)}</div><div class="car">${esc(c.artist)}</div></div></div>`).join('')
      + (list.length > 90 ? `<div style="grid-column:1/-1;text-align:center;color:#888;padding:8px;font-size:11px">Showing 90 of ${list.length} — type to search</div>` : '');
  }
  function renderRemapper() {
    renderRemapperLeft();
    const right = document.getElementById('rm-right'); if (!right) return;
    if (!rmDraft) {
      const addr = (rmData && rmData.localAddress) ? rmData.localAddress : 'Detecting IP…';
      right.innerHTML = `<div class="rm-empty"><b>PLACE A DUPLICATE CARD ON THE BOARD</b><br><br>Tap a detected card on the left to swap its <b>Art</b>, <b>Song Title</b>, <b>Artist</b>, and <b>Audio</b> to any other DropMix card or your own custom <code>.ogg</code>/<code>.wav</code> &amp; image files.<br><br>Because each physical card has a unique NFC UID, your other copy keeps playing its original song!<div style="margin:22px auto 0;max-width:420px;padding:12px 16px;border-radius:14px;background:rgba(0,229,255,.09);border:1.5px solid rgba(0,229,255,.45);color:#d9f8ff;font-size:13px;line-height:1.5"><div style="font-size:10.5px;letter-spacing:.14em;font-weight:900;color:#7defff;margin-bottom:4px">THIS DEVICE IP (FOR PC ↔ MOBILE SYNC)</div><div style="font:900 18px/1.2 ui-monospace,Consolas,monospace;color:#fff;letter-spacing:.04em;user-select:all">${esc(addr)}</div><div style="font-size:11px;color:#9cc9d6;margin-top:5px">Tap <b>SYNC</b> above — or enter this IP on your other device if auto-find is blocked.</div></div></div>`;
      return;
    }
    const e = findRmEntry(rmDraft.uid) || {};
    const orig = e.original || {};
    const targetCard = rmDraft.targetCid && dcCatalog ? dcCatalog.find(c => c.cid === rmDraft.targetCid) : null;
    const prevImg = rmDraft.customImage || targetCard?.image || rmDraft.previewImage || orig.image || '';
    const prevName = rmDraft.customName || targetCard?.name || orig.name || 'Unknown';
    const prevArtist = rmDraft.customArtist || targetCard?.artist || orig.artist || '';
    const wildStemsCount = [rmDraft.customWildLead, rmDraft.customWildLoop, rmDraft.customWildBeat, rmDraft.customWildBass].filter(Boolean).length;
    const audioDesc = wildStemsCount > 0 ? `Custom 4-Stem Wild (${wildStemsCount}/4 stems · ${rmDraft.customTransitionFile ? 'Custom Transition' : 'DropMix Base Transitions'})`
      : rmDraft.customAudioFile ? `Custom Audio: ${rmDraft.customAudioFile}`
      : (targetCard ? `DropMix Audio: ${targetCard.name} — ${targetCard.artist}` : `Original Audio: ${orig.name || 'OG'}`);
    const TYPE_META = {
      Wild: { label: 'WILD CARD', col: '#FFFFFF', spr: 'sys_wild_card', desc: '4 Stems (Lead, Loop, Beat, Bass) + Transitions' },
      Lead: { label: 'LEAD CARD', col: '#FFF100', spr: 'sys_yellow_card', desc: 'Yellow · Vocals / Melody' },
      Loop: { label: 'LOOP CARD', col: '#EB0C6D', spr: 'sys_red_card', desc: 'Red · Chords / Synths' },
      Beat: { label: 'BEAT CARD', col: '#00BFF3', spr: 'sys_blue%20card', desc: 'Blue · Drums / Percussion' },
      Bass: { label: 'BASS CARD', col: '#50B048', spr: 'sys_green_card', desc: 'Green · Bassline' },
    };

    const prevHtml = `<div class="rm-prev">
        <img id="rm-prev-img" src="/art/${encodeURIComponent(prevImg)}" alt="">
        <div class="meta">
          <b>${esc(prevName)}</b>
          <span>${esc(prevArtist)}</span>
          <small>${esc(audioDesc)}</small>
          <small style="color:#aaa">OG Card: ${esc(orig.name || 'Unknown')} (${esc(rmDraft.uid)})</small>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;flex:none">
          <button class="rm-btn pri" id="rm-print-one">🖨 PRINT 63×88mm</button>
          <button class="rm-btn bad" id="rm-reset-one">RESET TO OG</button>
        </div>
      </div>`;

    // Step 1: Choose which card type (Wild / Lead / Loop / Beat / Bass) to build/switch this card into
    if (!rmDraft.pickedType) {
      right.innerHTML = prevHtml
        + `<div class="rm-sec" style="margin-top:6px"><span>CHOOSE WHAT KIND OF CARD TO MAKE THIS PHYSICAL CARD INTO</span></div>
          <div class="rm-chooser">${['Wild', 'Lead', 'Loop', 'Beat', 'Bass'].map(t => {
            const tm = TYPE_META[t];
            return `<div class="rm-tile${t === 'Wild' ? ' wild' : ''}" style="--tc:${tm.col}" data-rmchoose="${t}">
              <img src="/ui/${tm.spr}" alt=""><b>${tm.label}</b><small>${tm.desc}</small></div>`;
          }).join('')}</div>`
        + (rmStatus ? `<div class="rm-msg" style="margin-left:0;margin-top:6px">${esc(rmStatus)}</div>` : '');
      right.querySelectorAll('[data-rmchoose]').forEach(tile => {
        tile.onclick = () => {
          const t = tile.dataset.rmchoose;
          rmDraft.pickedType = t;
          rmDraft.customType = t;
          rmType = t.toUpperCase();
          uiSfx('button_select');
          renderRemapper();
        };
      });
      const openRmPrint = () => {
        window.OMCardPrinter?.open({
          name: prevName,
          artist: prevArtist,
          type: rmDraft.customType || rmDraft.pickedType || targetCard?.type || orig.type || 'Lead',
          power: Number(rmDraft.customPower) || targetCard?.power || orig.power || 2,
          bpm: Number(rmDraft.customBpm) || targetCard?.bpm || orig.bpm || 120,
          key: rmDraft.customKey || targetCard?.key || orig.key || '',
          mode: rmDraft.customMode || targetCard?.mode || orig.mode || '',
          image: prevImg,
          icon: targetCard?.icon || orig.icon || '',
          instruments: (rmDraft.customInstruments && rmDraft.customInstruments.length) ? rmDraft.customInstruments : (targetCard?.instruments || orig.instruments || []),
          cid: rmDraft.targetCid || rmDraft.originalCid || 'CUSTOM',
          isCustom: true,
        });
      };
      const prBtn1 = right.querySelector('#rm-print-one'); if (prBtn1) prBtn1.onclick = openRmPrint;
      right.querySelector('#rm-reset-one').onclick = () => {
        post('/api/remaps/reset', { uid: rmDraft.uid }).then(r => r.json()).then(d => {
          rmData = d;
          if (settingsCache) settingsCache.remapCount = (d.remaps || []).length;
          selectRmCard(rmDraft.uid);
          rmStatus = 'RESET TO ORIGINAL (OG) CARD!';
          uiSfx('card_removed_scratch'); renderRemapper();
        });
      };
      return;
    }

    // Step 2: Tailored UI for the chosen card type (Wild vs Lead/Loop/Bass vs Beat)
    const pt = rmDraft.pickedType;
    const tm = TYPE_META[pt] || TYPE_META.Loop;
    const isWildUi = pt === 'Wild';
    const isBeatUi = pt === 'Beat';
    right.innerHTML = `<div class="rm-typebar" style="--tc:${tm.col}">
        <button class="rm-btn" id="rm-back-type">← CHANGE TYPE</button>
        <b>${tm.label} EDITOR</b>
        <button class="rm-btn bad" id="rm-reset-one">RESET TO OG</button>
      </div>`
      + prevHtml
      + `<div class="rm-form">
        <div class="rm-field"><label>SONG TITLE</label><input id="rm-in-name" placeholder="${esc(targetCard?.name || orig.name || 'Song title')}" value="${esc(rmDraft.customName)}"></div>
        <div class="rm-field"><label>ARTIST</label><input id="rm-in-artist" placeholder="${esc(targetCard?.artist || orig.artist || 'Artist name')}" value="${esc(rmDraft.customArtist)}"></div>
        <div class="rm-field"><label>LEVEL (VU BARS) &amp; BPM</label><div style="display:flex;gap:6px">
          <select id="rm-in-pow" style="width:94px">${['', '1', '2', '3'].map(p => `<option value="${p}"${String(rmDraft.customPower) === p ? ' selected' : ''}>${p ? 'Level ' + p : 'Lvl: Auto'}</option>`).join('')}</select>
          <input id="rm-in-bpm" type="number" min="50" max="220" placeholder="BPM (e.g. 120)" style="flex:1" value="${esc(rmDraft.customBpm)}">
        </div></div>
        ${isBeatUi
          ? `<div class="rm-field"><label>KEY</label><div style="padding:8px 10px;border-radius:6px;background:#0b0b10;color:#7fd4ff;font-size:12px">Drums / Beat cards stay unpitched automatically</div></div>`
          : `<div class="rm-field"><label>KEY &amp; MODE</label><div style="display:flex;gap:6px">
              <select id="rm-in-key" style="flex:1">${['', 'C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B', 'None'].map(k => `<option value="${k}"${rmDraft.customKey === k ? ' selected' : ''}>${k || 'Key: Auto'}</option>`).join('')}</select>
              <select id="rm-in-mode" style="width:92px">${['', 'Major', 'Minor'].map(m => `<option value="${m}"${rmDraft.customMode === m ? ' selected' : ''}>${m || 'Mode'}</option>`).join('')}</select>
            </div></div>`}
        <div class="rm-field"><label>GENRE(S)</label><input id="rm-in-genres" placeholder="e.g. Pop, Rock, Hip-Hop" value="${esc(rmDraft.customGenres)}"></div>
        <div class="rm-field"><label>RELEASE YEAR</label><input id="rm-in-year" type="text" maxlength="10" placeholder="e.g. 2019" value="${esc(rmDraft.customYear)}"></div>
        <div class="rm-field" style="grid-column:1/-1"><label>COLLECTION PACK (WHERE THIS CARD APPEARS)</label><div style="display:flex;gap:8px;align-items:center">
          <select id="rm-in-pack" style="flex:1">
            <option value=""${!rmDraft.customPack ? ' selected' : ''}>Custom Cards (OM — Default)</option>
            ${((rmData && rmData.customPacks) || (decksCache && decksCache.customPacks) || []).length ? `<optgroup label="MY CUSTOM PACKS">${((rmData && rmData.customPacks) || (decksCache && decksCache.customPacks) || []).map(cp => `<option value="${esc(cp.id)}"${rmDraft.customPack === cp.id ? ' selected' : ''}>★ ${esc(cp.name)}</option>`).join('')}</optgroup>` : ''}
            ${((decksCache && decksCache.decks) || []).filter(dk => dk.kind !== 'Custom').length ? `<optgroup label="OFFICIAL DROPMIX PACKS">${[...((decksCache && decksCache.decks) || []).filter(dk => dk.kind !== 'Custom')].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))).map(dk => `<option value="${esc(dk.icon)}"${rmDraft.customPack === dk.icon ? ' selected' : ''}>${esc(dk.name)}</option>`).join('')}</optgroup>` : ''}
          </select>
          <button type="button" class="rm-btn" id="rm-new-pack" style="border-color:#00E5FF;color:#8CF4FF;white-space:nowrap">+ NEW PACK</button>
        </div></div>
        <div class="rm-field" style="grid-column:1/-1"><label>INSTRUMENTS</label><div class="rm-insts" id="rm-in-insts">${[
          ['Synth', 'synth'], ['Vocal', 'vocal'], ['Guitar', 'guitar'], ['Drums', 'drums'], ['Horns', 'horns'], ['Strings', 'strings'], ['Sampler', 'sampler']
        ].map(([lbl, ic]) => {
          const on = (rmDraft.customInstruments || []).some(x => String(x).toLowerCase() === ic);
          return `<span class="rm-inst${on ? ' on' : ''}" data-rminst="${lbl}"><i style="-webkit-mask-image:url('/ui/instrument_${ic}');mask-image:url('/ui/instrument_${ic}')"></i>${lbl.toUpperCase()}</span>`;
        }).join('')}</div></div>
        <div class="rm-uploads">
          <button class="rm-btn" id="rm-up-art">UPLOAD CARD ART</button>
          <button class="rm-btn" id="rm-stylize-art" style="border-color:#FFF100;color:#FFF100;background:rgba(255,241,0,.1)">🎨 GENERATE DROPMIX ART</button>
          ${!isWildUi ? `<button class="rm-btn" style="border-color:${tm.col}" id="rm-up-audio">UPLOAD ${pt.toUpperCase()} AUDIO (.OGG/.WAV)</button>` : ''}
          ${rmDraft.customImage ? `<button class="rm-btn" id="rm-clr-art">CLEAR ART</button>` : ''}
          ${!isWildUi && rmDraft.customAudioFile ? `<button class="rm-btn" id="rm-clr-audio">CLEAR AUDIO</button>` : ''}
          <input id="rm-file-art" type="file" accept="image/*" style="display:none">
          <input id="rm-file-audio" type="file" accept="audio/ogg,audio/wav,.ogg,.wav,*/*" style="display:none">
          <input id="rm-file-wild" type="file" accept="audio/ogg,audio/wav,.ogg,.wav,*/*" style="display:none">
        </div>
        ${isWildUi ? `<div class="rm-wild">
          ${[
            ['customWildLead', 'LEAD (SLOT 1)', '#FFF100'],
            ['customWildLoop', 'LOOP (SLOTS 1-3)', '#EB0C6D'],
            ['customWildBeat', 'BEAT (SLOTS 3-5)', '#00BFF3'],
            ['customWildBass', 'BASS (SLOT 5)', '#50B048'],
          ].map(([k, lbl, col]) => `<div class="rm-wslot" style="--wc:${col}"><div class="wl"><b>${lbl}</b><span>${esc(rmDraft[k] || 'No stem uploaded')}</span></div>
            <button class="rm-btn" style="padding:5px 8px;font-size:10px" data-rmwup="${k}">UPLOAD</button>
            ${rmDraft[k] ? `<button class="rm-btn bad" style="padding:5px 7px;font-size:10px" data-rmwclr="${k}">×</button>` : ''}</div>`).join('')}
          <div class="rm-wslot" style="--wc:#fff;grid-column:1/-1"><div class="wl"><b>TRANSITION (OPTIONAL)</b><span>${esc(rmDraft.customTransitionFile || 'Automatic DropMix Base Transitions')}</span></div>
            <button class="rm-btn" style="padding:5px 8px;font-size:10px" data-rmwup="customTransitionFile">UPLOAD .OGG/.WAV</button>
            ${rmDraft.customTransitionFile ? `<button class="rm-btn bad" style="padding:5px 7px;font-size:10px" data-rmwclr="customTransitionFile">×</button>` : ''}</div>
          <div class="rm-wnote">Leave Transition empty to automatically use DropMix's built-in base transitions! Beat stays unpitched; Lead/Loop/Bass auto-sync to key &amp; BPM.</div>
        </div>` : ''}
      </div>
      <div class="rm-actions">
        <button class="rm-btn pri" id="rm-save">SAVE ${tm.label}</button>
        <span class="rm-msg" id="rm-msg">${esc(rmStatus)}</span>
      </div>
      <div class="rm-sec"><span>OR QUICK-SWAP TO ANY EXISTING ${pt.toUpperCase()} DROPMIX CARD</span></div>
      <div class="rm-pick-hd">
        <input id="rm-search" type="search" placeholder="Search ${pt.toLowerCase()} cards by song, artist, pack…" value="${esc(rmSearch)}">
        <div style="display:flex;gap:5px;flex-wrap:wrap" id="rm-types">${[pt.toUpperCase(), 'ALL'].map(t => `<span class="rm-btn${rmType === t ? ' pri' : ''}" style="padding:5px 9px;font-size:10px" data-rmty="${t}">${t === 'ALL' ? 'ALL TYPES' : t + ' ONLY'}</span>`).join('')}</div>
      </div>
      <div class="rm-grid" id="rm-grid"></div>`;
    renderRemapperGrid();
    const prBtn2 = right.querySelector('#rm-print-one');
    if (prBtn2) prBtn2.onclick = () => {
      window.OMCardPrinter?.open({
        name: rmDraft.customName || targetCard?.name || orig.name || 'CUSTOM TRACK',
        artist: rmDraft.customArtist || targetCard?.artist || orig.artist || 'CUSTOM ARTIST',
        type: rmDraft.customType || pt || targetCard?.type || orig.type || 'Lead',
        power: Number(rmDraft.customPower) || targetCard?.power || orig.power || 2,
        bpm: Number(rmDraft.customBpm) || targetCard?.bpm || orig.bpm || 120,
        key: rmDraft.customKey || targetCard?.key || orig.key || '',
        mode: rmDraft.customMode || targetCard?.mode || orig.mode || '',
        image: prevImg,
        icon: targetCard?.icon || orig.icon || '',
        instruments: (rmDraft.customInstruments && rmDraft.customInstruments.length) ? rmDraft.customInstruments : (targetCard?.instruments || orig.instruments || []),
        cid: rmDraft.targetCid || rmDraft.originalCid || 'CUSTOM',
        isCustom: true,
      });
    };
    right.querySelector('#rm-back-type').onclick = () => { rmDraft.pickedType = ''; uiSfx('button_select'); renderRemapper(); };
    right.querySelector('#rm-in-name').oninput = ev => { rmDraft.customName = ev.target.value; };
    right.querySelector('#rm-in-artist').oninput = ev => { rmDraft.customArtist = ev.target.value; };
    right.querySelector('#rm-in-pow').onchange = ev => { rmDraft.customPower = ev.target.value; };
    right.querySelector('#rm-in-bpm').oninput = ev => { rmDraft.customBpm = ev.target.value; };
    const inKey = right.querySelector('#rm-in-key'); if (inKey) inKey.onchange = ev => { rmDraft.customKey = ev.target.value; };
    const inMode = right.querySelector('#rm-in-mode'); if (inMode) inMode.onchange = ev => { rmDraft.customMode = ev.target.value; };
    right.querySelector('#rm-in-genres').oninput = ev => { rmDraft.customGenres = ev.target.value; };
    right.querySelector('#rm-in-year').oninput = ev => { rmDraft.customYear = ev.target.value; };
    const inPack = right.querySelector('#rm-in-pack'); if (inPack) inPack.onchange = ev => { rmDraft.customPack = ev.target.value; };
    const newPackBtn = right.querySelector('#rm-new-pack');
    if (newPackBtn) newPackBtn.onclick = () => {
      openCustomPackModal(null, created => {
        if (created && created.id) rmDraft.customPack = created.id;
        fetchRemaps();
        renderRemapper();
      });
    };
    right.querySelector('#rm-in-insts').onclick = ev => {
      const chip = ev.target.closest('[data-rminst]'); if (!chip) return;
      const val = chip.dataset.rminst;
      const list = rmDraft.customInstruments || (rmDraft.customInstruments = []);
      const idx = list.findIndex(x => String(x).toLowerCase() === val.toLowerCase());
      if (idx >= 0) list.splice(idx, 1); else list.push(val);
      chip.classList.toggle('on', idx < 0);
      uiSfx('button_select');
    };
    right.querySelector('#rm-search').oninput = ev => { rmSearch = ev.target.value; renderRemapperGrid(); };
    right.querySelector('#rm-types').onclick = ev => {
      const b = ev.target.closest('[data-rmty]'); if (!b) return;
      rmType = b.dataset.rmty; renderRemapper();
    };
    right.querySelector('#rm-grid').onclick = ev => {
      const c = ev.target.closest('[data-rmpick]'); if (!c) return;
      rmDraft.targetCid = c.dataset.rmpick;
      rmDraft.customName = ''; rmDraft.customArtist = ''; rmDraft.customImage = ''; rmDraft.customAudioFile = ''; rmDraft.customAudioCid = '';
      rmDraft.customWildLead = ''; rmDraft.customWildLoop = ''; rmDraft.customWildBeat = ''; rmDraft.customWildBass = ''; rmDraft.customTransitionFile = '';
      rmDraft.customType = '';
      rmStatus = 'Selected! Tap SAVE to apply.';
      uiSfx('button_select'); renderRemapper();
    };
    right.querySelector('#rm-up-art').onclick = () => right.querySelector('#rm-file-art').click();
    const styBtn = right.querySelector('#rm-stylize-art');
    if (styBtn) styBtn.onclick = () => {
      window.OMArtGenerator?.open({
        cardType: rmDraft.customType || pt || 'Lead',
        songName: prevName,
        artist: prevArtist,
        instrument: (rmDraft.customInstruments && rmDraft.customInstruments[0]) || '',
        audioFile: rmDraft.customAudioFile || rmDraft.customWildLead || rmDraft.customWildLoop || rmDraft.customWildBeat || rmDraft.customWildBass || '',
        audioLabel: rmDraft.customAudioFile ? `Custom Audio: ${rmDraft.customAudioFile}` : '',
        onApply: dataUrl => {
          rmStatus = 'Saving generated DropMix art…'; renderRemapper();
          post('/api/remaps/upload-art', { fileName: 'gen_' + Date.now() + '.png', dataBase64: dataUrl }).then(r => r.json()).then(j => {
            if (j.ok) { rmDraft.customImage = j.image; rmStatus = '🎨 Generated DropMix art applied! Tap SAVE.'; }
            else rmStatus = j.error || 'Could not save generated art';
            renderRemapper();
          });
        },
      });
    };
    const upAud = right.querySelector('#rm-up-audio'); if (upAud) upAud.onclick = () => right.querySelector('#rm-file-audio').click();
    let rmWildTargetKey = null;
    right.querySelectorAll('[data-rmwup]').forEach(btn => {
      btn.onclick = () => { rmWildTargetKey = btn.dataset.rmwup; right.querySelector('#rm-file-wild').click(); };
    });
    right.querySelectorAll('[data-rmwclr]').forEach(btn => {
      btn.onclick = () => { rmDraft[btn.dataset.rmwclr] = ''; renderRemapper(); };
    });
    const wildInp = right.querySelector('#rm-file-wild');
    if (wildInp) wildInp.onchange = ev => {
      const f = ev.target.files && ev.target.files[0]; if (!f || !rmWildTargetKey) return;
      const key = rmWildTargetKey;
      const rd = new FileReader();
      rd.onload = () => {
        rmStatus = key === 'customTransitionFile' ? 'Uploading transition…' : 'Uploading Wild stem…'; renderRemapper();
        post('/api/remaps/upload-audio', { fileName: f.name, dataBase64: rd.result }).then(r => r.json()).then(j => {
          if (j.ok) { rmDraft[key] = j.file; rmDraft.customType = 'Wild'; rmStatus = 'Uploaded! Tap SAVE WILD CARD when ready.'; }
          else rmStatus = j.error || 'Upload failed';
          renderRemapper();
        });
      };
      rd.readAsDataURL(f);
    };
    const clrArt = right.querySelector('#rm-clr-art'); if (clrArt) clrArt.onclick = () => { rmDraft.customImage = ''; renderRemapper(); };
    const clrAud = right.querySelector('#rm-clr-audio'); if (clrAud) clrAud.onclick = () => { rmDraft.customAudioFile = ''; renderRemapper(); };
    right.querySelector('#rm-file-art').onchange = ev => {
      const f = ev.target.files && ev.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        rmStatus = 'Uploading art…'; renderRemapper();
        post('/api/remaps/upload-art', { fileName: f.name, dataBase64: rd.result }).then(r => r.json()).then(j => {
          if (j.ok) { rmDraft.customImage = j.image; rmStatus = 'Art uploaded! Tap SAVE.'; }
          else rmStatus = j.error || 'Upload failed';
          renderRemapper();
        });
      };
      rd.readAsDataURL(f);
    };
    right.querySelector('#rm-file-audio').onchange = ev => {
      const f = ev.target.files && ev.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        rmStatus = 'Uploading audio…'; renderRemapper();
        post('/api/remaps/upload-audio', { fileName: f.name, dataBase64: rd.result }).then(r => r.json()).then(j => {
          if (j.ok) { rmDraft.customAudioFile = j.file; rmDraft.customType = pt; rmStatus = 'Audio uploaded! Tap SAVE.'; }
          else rmStatus = j.error || 'Upload failed';
          renderRemapper();
        });
      };
      rd.readAsDataURL(f);
    };
    right.querySelector('#rm-save').onclick = () => {
      const payload = {
        uid: rmDraft.uid,
        originalCid: rmDraft.originalCid,
        targetCid: rmDraft.targetCid || null,
        customName: rmDraft.customName || null,
        customArtist: rmDraft.customArtist || null,
        customImage: rmDraft.customImage || null,
        customAudioCid: rmDraft.customAudioCid || null,
        customAudioFile: rmDraft.customAudioFile || null,
        customWildLead: rmDraft.customWildLead || null,
        customWildLoop: rmDraft.customWildLoop || null,
        customWildBeat: rmDraft.customWildBeat || null,
        customWildBass: rmDraft.customWildBass || null,
        customTransitionFile: rmDraft.customTransitionFile || null,
        customType: rmDraft.customType || (rmDraft.targetCid ? null : pt),
        customBpm: rmDraft.customBpm !== '' ? parseFloat(rmDraft.customBpm) : null,
        customKey: isBeatUi ? 'None' : (rmDraft.customKey || null),
        customMode: isBeatUi ? 'None' : (rmDraft.customMode || null),
        customPower: rmDraft.customPower !== '' ? parseInt(rmDraft.customPower, 10) : null,
        customGenres: rmDraft.customGenres || null,
        customYear: rmDraft.customYear || null,
        customInstruments: (rmDraft.customInstruments && rmDraft.customInstruments.length) ? rmDraft.customInstruments : null,
        customPack: rmDraft.customPack || null,
      };
      post('/api/remaps/set', payload).then(r => r.json()).then(d => {
        rmData = d; decksCache = null; decksAt = 0; rmStatus = 'SAVED! Lift & re-place card to play.';
        if (settingsCache) settingsCache.remapCount = (d.remaps || []).length;
        uiSfx('button_select'); renderRemapper();
      });
    };
    right.querySelectorAll('#rm-reset-one').forEach(btn => {
      btn.onclick = () => {
        post('/api/remaps/reset', { uid: rmDraft.uid }).then(r => r.json()).then(d => {
          rmData = d;
          if (settingsCache) settingsCache.remapCount = (d.remaps || []).length;
          selectRmCard(rmDraft.uid);
          rmStatus = 'RESET TO ORIGINAL (OG) CARD!';
          uiSfx('card_removed_scratch'); renderRemapper();
        });
      };
    });
  }
  function closeRemapperModal() {
    rmOpen = false;
    clearInterval(rmTimer); rmTimer = null;
    post('/api/remaps/open', { open: false });
    document.getElementById('rm-layer')?.remove();
    fetch('/api/settings').then(r => r.json()).then(d => { settingsCache = d; window.OrigUI.render(lastState); }).catch(() => {});
  }
  function openRemapperModal() {
    ensureRmStyle();
    rmOpen = true; rmSelUid = null; rmDraft = null; rmStatus = '';
    post('/api/remaps/open', { open: true });
    if (!dcCatalog) fetch('/api/cards').then(r => r.json()).then(d => { dcCatalog = d; renderRemapperGrid(); }).catch(() => {});
    let el = document.getElementById('rm-layer');
    if (!el) { el = document.createElement('div'); el.id = 'rm-layer'; document.body.appendChild(el); }
    const syncLbl = (settingsCache && settingsCache.isDesktop) ? '⇄ SYNC WITH PHONE' : '⇄ SYNC WITH PC';
    el.innerHTML = `<div class="rm-hd"><b>CARD SWITCHER / REMAPPER</b><div style="display:flex;gap:8px;align-items:center"><button class="rm-btn" id="rm-sync" title="Sync custom remapped cards, art & audio with your other OpenMix device on Wi-Fi">${syncLbl}</button><button class="rm-btn pri" id="rm-close">DONE</button></div></div>
      <div class="rm-body"><div class="rm-left" id="rm-left"></div><div class="rm-right" id="rm-right"></div></div>`;
    el.querySelector('#rm-close').onclick = closeRemapperModal;
    el.querySelector('#rm-sync').onclick = () => {
      const btn = el.querySelector('#rm-sync');
      const runSync = peerUrl => {
        if (btn) { btn.disabled = true; btn.textContent = 'SYNCING…'; }
        post('/api/remaps/sync', peerUrl ? { peerUrl } : {}).then(async r => ({ ok: r.ok, d: await r.json().catch(() => ({})) })).then(({ ok, d }) => {
          if (btn) { btn.disabled = false; btn.textContent = syncLbl; }
          if (!ok || !d.ok) {
            const manual = prompt((d.error || 'Could not auto-find other OpenMix device on Wi-Fi.') + '\n\nEnter the other device IP (e.g. 192.168.1.50) to sync directly:');
            if (manual && manual.trim()) runSync(manual.trim());
            return;
          }
          if (d.view) rmData = d.view;
          if (settingsCache) settingsCache.remapCount = d.totalRemaps || 0;
          const files = (d.filesDownloaded || 0) + (d.filesUploaded || 0);
          showToast(`⇄ SYNCED WITH ${String(d.peerName || 'PEER').toUpperCase()} (${d.totalRemaps} REMAPS${files ? `, ${files} FILES` : ''})`);
          uiSfx('button_select');
          renderRemapper();
        }).catch(() => {
          if (btn) { btn.disabled = false; btn.textContent = syncLbl; }
          showToast('SYNC FAILED — CHECK WI-FI CONNECTION');
        });
      };
      runSync('');
    };
    el.querySelector('#rm-left').onclick = ev => {
      if (ev.target.closest('#rm-refresh')) { fetchRemaps(); return; }
      if (ev.target.closest('#rm-resetall')) {
        if (confirm('Reset ALL swapped cards back to their original DropMix files?')) {
          post('/api/remaps/resetall', {}).then(r => r.json()).then(d => {
            rmData = d; rmDraft = null; rmSelUid = null;
            if (settingsCache) settingsCache.remapCount = 0;
            uiSfx('card_removed_scratch'); renderRemapper();
          });
        }
        return;
      }
      const rst = ev.target.closest('[data-rmreset]');
      if (rst) {
        ev.stopPropagation();
        const uid = rst.dataset.rmreset;
        post('/api/remaps/reset', { uid }).then(r => r.json()).then(d => {
          rmData = d;
          if (settingsCache) settingsCache.remapCount = (d.remaps || []).length;
          if (rmSelUid === uid) selectRmCard(uid); else renderRemapperLeft();
          uiSfx('card_removed_scratch');
        });
        return;
      }
      const item = ev.target.closest('[data-rmuid]');
      if (item) { uiSfx('button_select'); selectRmCard(item.dataset.rmuid); }
    };
    renderRemapper();
    if (!decksCache) fetch('/api/decks').then(r => r.json()).then(d => { decksCache = d; decksAt = Date.now(); if (rmOpen && rmDraft) renderRemapper(); }).catch(() => {});
    fetchRemaps();
    clearInterval(rmTimer);
    rmTimer = setInterval(() => { if (rmOpen) fetchRemaps(); }, 1200);
  }

  // ---- Mobile-only Clean PC Remote (only surfaced in Settings when BOTH OpenMix PC & Mobile are online) ----
  let pcRemoteWatch = null, pcRemoteVuTimer = null, pcRemoteState = null;
  let pcRemoteSelSlot = -1, pcRemotePickSlot = -1, pcRemotePickType = 'ALL', pcRemotePickSearch = '';
  let pcRemoteSliderBusy = false;

  function ensurePcRemoteStyle() {
    if (document.getElementById('om-pcr-style')) return;
    const st = document.createElement('style');
    st.id = 'om-pcr-style';
    st.textContent = `
      #pc-remote-layer{position:fixed;inset:0;z-index:9650;background-color:#05060b;
        background-image:radial-gradient(circle,#1a1b24 24%,transparent 28%);background-size:22px 22px;
        display:flex;flex-direction:column;font-family:var(--o-avenir,system-ui,sans-serif);color:#fff;overflow:hidden;user-select:none;-webkit-user-select:none}
      .pcr-hd{display:flex;align-items:center;gap:10px;padding:max(12px,env(safe-area-inset-top)) 14px 12px;background:rgba(7,8,14,.92);border-bottom:1px solid rgba(255,255,255,.12);flex:none}
      .pcr-led{width:9px;height:9px;border-radius:50%;background:#39FF9E;box-shadow:0 0 10px #39FF9E;flex:none}
      .pcr-title{flex:1;min-width:0}
      .pcr-title b{display:block;font-size:14px;font-weight:900;letter-spacing:.14em}
      .pcr-title small{display:block;font-size:11px;font-weight:700;letter-spacing:.08em;color:#8fa6c8;margin-top:2px}
      .pcr-btn{border:1.5px solid rgba(255,255,255,.22);background:rgba(255,255,255,.07);color:#eef4ff;border-radius:999px;padding:8px 13px;font:900 11px/1 inherit;letter-spacing:.1em;cursor:pointer;white-space:nowrap;flex:none}
      .pcr-btn:active{transform:scale(.94)}
      .pcr-btn.cyan{border-color:rgba(0,229,255,.55);background:rgba(0,229,255,.14);color:#dffaff}

      .pcr-main{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:18px;padding:14px;max-width:960px;width:100%;margin:0 auto;box-sizing:border-box}
      .pcr-slots{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;align-items:end}
      .pcr-slot{display:flex;flex-direction:column;gap:6px;cursor:pointer;min-width:0}
      .pcr-vu{height:6px;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden}
      .pcr-vu i{display:block;height:100%;width:0%;border-radius:999px;background:var(--sc,#00E5FF);box-shadow:0 0 8px var(--sc,#00E5FF);transition:width 55ms linear}
      .pcr-box{position:relative;width:100%;aspect-ratio:1/1;border-radius:14px;overflow:hidden;background:#0a0b12;
        border:2.5px solid color-mix(in srgb,var(--sc,#fff) 55%,transparent);transition:transform .14s ease,border-color .14s ease,box-shadow .14s ease}
      .pcr-slot.sel .pcr-box{border-color:var(--sc,#fff);box-shadow:0 0 22px -2px var(--sc,#fff);transform:translateY(-4px) scale(1.03)}
      .pcr-slot.muted .pcr-box img{opacity:.35;filter:grayscale(.7)}
      .pcr-box img{width:100%;height:100%;object-fit:cover;display:block}
      .pcr-box .emp{position:absolute;inset:0;display:grid;place-items:center;font-size:22px;font-weight:900;color:rgba(255,255,255,.26)}
      .pcr-box .mtag{position:absolute;inset:auto 6px 6px;padding:3px 0;border-radius:999px;background:rgba(255,45,85,.88);text-align:center;font-size:9px;font-weight:900;letter-spacing:.1em}
      .pcr-lbl{text-align:center;font-size:10.5px;font-weight:800;color:#cfd8eb;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

      /* Single clean control strip for whichever card you tapped */
      .pcr-panel{background:rgba(12,14,24,.92);border:1.5px solid rgba(255,255,255,.15);border-radius:18px;padding:13px 16px;min-height:76px;display:flex;flex-direction:column;justify-content:center;gap:10px}
      .pcr-hint{text-align:center;font-size:12.5px;font-weight:700;letter-spacing:.08em;color:#7e8aa6}
      .pcr-phead{display:flex;align-items:center;gap:10px}
      .pcr-phead .info{flex:1;min-width:0}
      .pcr-phead b{display:block;font-size:14px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .pcr-phead span{display:block;font-size:11.5px;color:#8e9ab8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .pcr-pacts{display:flex;gap:6px;flex:none}
      .pcr-pacts button{border:1.5px solid rgba(255,255,255,.2);background:rgba(255,255,255,.07);color:#fff;border-radius:999px;padding:7px 12px;font:900 10.5px/1 inherit;letter-spacing:.09em;cursor:pointer}
      .pcr-pacts button:active{transform:scale(.93)}
      .pcr-pacts button.on{background:#FF2D55;border-color:#FF2D55}
      .pcr-sliders{display:flex;gap:14px;align-items:center}
      .pcr-slrow{flex:1;display:flex;align-items:center;gap:10px;min-width:0}
      .pcr-slrow label{font-size:10.5px;font-weight:900;letter-spacing:.1em;color:var(--vc,#9fb4d8);white-space:nowrap}
      .pcr-slrow input[type=range]{flex:1;min-width:0;accent-color:var(--vc,#00E5FF);height:6px;cursor:pointer}

      /* Clean 4-pill bottom dock */
      .pcr-dock{flex:none;display:flex;align-items:center;justify-content:center;gap:10px;padding:12px 14px max(16px,env(safe-area-inset-bottom));background:rgba(7,8,14,.94);border-top:1px solid rgba(255,255,255,.12)}
      .pcr-pill{border:1.5px solid rgba(255,255,255,.22);background:rgba(255,255,255,.08);color:#fff;border-radius:999px;padding:13px 18px;font:900 12px/1 inherit;letter-spacing:.12em;cursor:pointer;white-space:nowrap;transition:transform .1s}
      .pcr-pill:active{transform:scale(.94)}
      .pcr-pill.pri{border-color:#00E5FF;background:rgba(0,229,255,.18);color:#e4fcff;flex:1;max-width:210px}
      .pcr-pill.dm{border:2px solid transparent;background:linear-gradient(#121524,#0a0c16) padding-box,linear-gradient(125deg,#FFF100,#EB0C6D,#00BFF3,#50B048) border-box;flex:1;max-width:200px}
      .pcr-pill.mut{border-color:#FF2D55;background:rgba(255,45,85,.28)}

      /* Slide-up 440-Card Picker */
      #pcr-sheet{position:absolute;inset:0;z-index:20;background:rgba(5,6,12,.96);display:flex;flex-direction:column;padding:max(12px,env(safe-area-inset-top)) 12px max(12px,env(safe-area-inset-bottom));gap:10px}
      .pcr-sh-hd{display:flex;align-items:center;gap:8px;flex:none}
      .pcr-sh-hd input{flex:1;min-width:0;padding:10px 14px;border-radius:999px;border:1.5px solid rgba(255,255,255,.24);background:#0c0f1b;color:#fff;font:700 13.5px/1.2 inherit;outline:none}
      .pcr-sh-slots{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;flex:none}
      .pcr-sh-sl{border:1.5px solid color-mix(in srgb,var(--sc,#fff) 45%,transparent);background:rgba(16,19,34,.9);color:#dbe6ff;border-radius:11px;padding:7px 4px;font:900 10px/1.15 inherit;letter-spacing:.07em;text-align:center;cursor:pointer;overflow:hidden}
      .pcr-sh-sl.on{background:color-mix(in srgb,var(--sc,#fff) 24%,#14182a);border-color:var(--sc,#fff);color:#fff}
      .pcr-sh-sl small{display:block;font-size:8.5px;font-weight:700;opacity:.72;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .pcr-sh-ty{display:flex;gap:6px;overflow-x:auto;flex:none;scrollbar-width:none;padding:2px 0}
      .pcr-sh-ty::-webkit-scrollbar{display:none}
      .pcr-sh-ty span{padding:7px 12px;border-radius:999px;border:1.5px solid var(--tc,rgba(255,255,255,.24));background:#101322;color:#dbe4f8;font:900 10.5px/1 inherit;letter-spacing:.1em;white-space:nowrap;cursor:pointer}
      .pcr-sh-ty span.on{background:var(--tc,#fff);color:#000;border-color:var(--tc,#fff)}
      .pcr-sh-grid{flex:1;min-height:0;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(122px,1fr));gap:10px;align-content:start}
      .pcr-sc{background:#111424;border:1.5px solid rgba(255,255,255,.16);border-radius:13px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column}
      .pcr-sc:active{transform:scale(.95)}
      .pcr-sc img{width:100%;aspect-ratio:1/1;object-fit:cover;display:block}
      .pcr-sc .b{height:4px;background:var(--tc,#fff)}
      .pcr-sc .m{padding:6px 7px}
      .pcr-sc .m b{display:block;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .pcr-sc .m span{display:block;font-size:9.5px;color:#9aa6c4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}

      @media (max-width: 600px) {
        .pcr-slots{gap:6px}
        .pcr-box{border-radius:10px}
        .pcr-dock{gap:7px;padding:10px 10px max(14px,env(safe-area-inset-bottom))}
        .pcr-pill{padding:12px 12px;font-size:11px}
      }
      @media (max-height: 540px) {
        .pcr-hd{padding:6px 12px;gap:8px}
        .pcr-title b{font-size:12.5px}
        .pcr-title small{font-size:10px;margin-top:1px}
        .pcr-btn{padding:6px 11px;font-size:10px}
        .pcr-main{gap:8px;padding:6px 12px;justify-content:center}
        .pcr-slots{gap:8px;max-width:min(620px,100%);width:100%;margin:0 auto}
        .pcr-slot{gap:4px}
        .pcr-vu{height:4px}
        .pcr-box{border-radius:10px;border-width:2px}
        .pcr-lbl{font-size:9.5px}
        .pcr-panel{padding:7px 12px;min-height:52px;gap:6px;border-radius:13px;max-width:min(700px,100%);width:100%;margin:0 auto;box-sizing:border-box}
        .pcr-hint{font-size:11px}
        .pcr-phead b{font-size:12.5px}
        .pcr-phead span{font-size:10px}
        .pcr-pacts button{padding:5px 10px;font-size:9.5px}
        .pcr-dock{gap:8px;padding:7px 12px max(8px,env(safe-area-inset-bottom))}
        .pcr-pill{padding:9px 14px;font-size:11px}
        #pcr-sheet{padding:7px 10px;gap:6px}
        .pcr-sh-hd input{padding:7px 12px;font-size:12px}
        .pcr-sh-slots{gap:5px}
        .pcr-sh-sl{padding:4px 3px;font-size:9.5px;border-radius:8px}
        .pcr-sh-sl small{font-size:8px;margin-top:1px}
        .pcr-sh-ty span{padding:5px 10px;font-size:9.5px}
        .pcr-sh-grid{grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:8px}
        .pcr-sc .m{padding:4px 6px}
        .pcr-sc .m b{font-size:10px}
        .pcr-sc .m span{font-size:8.5px}
      }
    `;
    document.head.appendChild(st);
  }

  function pcrPost(path, body) {
    return post('/api/pcremote/' + path.replace(/^\/+/, ''), body || {});
  }
  function pcrAction(action, extra) {
    return pcrPost('api/wear/action', Object.assign({ action }, extra || {}));
  }

  function closePcRemoteModal() {
    clearInterval(pcRemoteWatch); pcRemoteWatch = null;
    clearInterval(pcRemoteVuTimer); pcRemoteVuTimer = null;
    pcRemoteSelSlot = -1;
    pcRemotePickSlot = -1;
    pcRemoteSliderBusy = false;
    document.getElementById('pc-remote-layer')?.remove();
    fetch('/api/settings').then(r => r.json()).then(d => { settingsCache = d; window.OrigUI.render(lastState); }).catch(() => {});
  }

  function openPcRemoteModal(pcUrl, pcName) {
    ensurePcRemoteStyle();
    closePcRemoteModal();
    const cleanUrl = String(pcUrl || '').replace(/\/+$/, '');
    if (!cleanUrl) return;
    if (!dcCatalog) fetch('/api/cards').then(r => r.json()).then(d => { dcCatalog = d; }).catch(() => {});

    const SLOT_COLS = ['#FFF100', '#EB0C6D', '#00BFF3', '#2996FF', '#50B048'];
    const SLOT_NAMES = ['LEAD', 'LOOP', 'MIX', 'BEAT', 'BASS'];
    const DUAL_COLS = { 0: ['#FFF100', '#EB0C6D'], 2: ['#EB0C6D', '#00BFF3'], 4: ['#00BFF3', '#50B048'] };

    const el = document.createElement('div');
    el.id = 'pc-remote-layer';
    el.innerHTML = `
      <div class="pcr-hd">
        <span class="pcr-led"></span>
        <div class="pcr-title">
          <b>${esc(String(pcName || 'WINDOWS PC').toUpperCase())} REMOTE</b>
          <small id="pcr-sub">CONNECTING…</small>
        </div>
        <button class="pcr-btn" id="pcr-sidecar" style="border-color:#FFF100;color:#FFF100">🎛 SIDECAR</button>
        <button class="pcr-btn cyan" id="pcr-sync">⇄ SYNC</button>
        <button class="pcr-btn" id="pcr-close">EXIT</button>
      </div>
      <div class="pcr-main" id="pcr-main-body">
        <div class="pcr-slots" id="pcr-slots-row"></div>
        <div class="pcr-panel" id="pcr-panel"></div>
      </div>
      <div id="pcr-sidecar-view" style="display:none;flex:1;min-height:0;flex-direction:column;gap:10px;padding:10px 14px 12px;overflow:hidden">
        <div id="pcr-sc-faders" style="flex:1;min-height:0;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px"></div>
        <div style="display:grid;grid-template-columns:1.35fr 1fr;gap:10px;height:112px;flex:none">
          <div id="pcr-sc-xy" style="position:relative;border-radius:14px;background:radial-gradient(circle at 50% 50%,rgba(0,229,255,.16),rgba(10,12,20,.95));border:1.5px solid #00E5FF66;touch-action:none;cursor:crosshair;overflow:hidden;display:flex;align-items:center;justify-content:center">
            <span id="pcr-sc-xylbl" style="font:900 11px/1.3 inherit;letter-spacing:.14em;color:#8cf4ff;pointer-events:none;text-align:center">XY LIVE FX PAD<br><small style="color:#8b9bb8;font-weight:700">DRAG: FILTER · CRUSH · ECHO · WAH</small></span>
            <div id="pcr-sc-xydot" style="display:none;position:absolute;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:50%;background:#00E5FF;box-shadow:0 0 20px #00E5FF;pointer-events:none"></div>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;justify-content:space-between">
            <div style="display:flex;gap:6px;align-items:center;background:#10121e;border:1.5px solid #ffffff22;border-radius:11px;padding:6px 8px">
              <button class="pcr-btn" id="pcr-sc-bpmm" style="padding:6px 12px">−</button>
              <div style="flex:1;text-align:center;font:900 13px/1 inherit;letter-spacing:.1em" id="pcr-sc-bpm">120 BPM</div>
              <button class="pcr-btn" id="pcr-sc-bpmp" style="padding:6px 12px">+</button>
            </div>
            <div style="display:flex;gap:6px;align-items:center;background:#10121e;border:1.5px solid #ffffff22;border-radius:11px;padding:6px 8px">
              <button class="pcr-btn" id="pcr-sc-keym" style="padding:6px 11px">‹</button>
              <button class="pcr-btn" id="pcr-sc-kmode" style="flex:1;padding:6px 6px;font-size:11px">C MAJOR</button>
              <button class="pcr-btn" id="pcr-sc-keyp" style="padding:6px 11px">›</button>
            </div>
          </div>
        </div>
      </div>
      <div class="pcr-dock">
        <button class="pcr-pill pri" id="pcr-cards">🃏 CARDS</button>
        <button class="pcr-pill dm" id="pcr-dm">⚡ DROPMIX</button>
        <button class="pcr-pill" id="pcr-rand">🎲</button>
        <button class="pcr-pill" id="pcr-pause">⏯</button>
        <button class="pcr-pill" id="pcr-mute">🔊</button>
      </div>`;
    document.body.appendChild(el);

    const renderPanel = () => {
      const panel = el.querySelector('#pcr-panel'); if (!panel || pcRemoteSliderBusy) return;
      const slots = (pcRemoteState && pcRemoteState.slots) || [];
      const s = pcRemoteSelSlot >= 0 ? slots[pcRemoteSelSlot] : null;
      if (!s || !s.occupied) {
        panel.innerHTML = `<div class="pcr-hint">Tap any card above to control volume or swap · Tap <b>🃏 CARDS</b> to drop cards on PC</div>`;
        return;
      }
      const dual = s.isDualWild && Array.isArray(s.partVols);
      const dc = DUAL_COLS[pcRemoteSelSlot] || ['#FFF100', '#00BFF3'];
      const col = COL[s.type] || SLOT_COLS[pcRemoteSelSlot];
      const slidersHtml = dual
        ? `<div class="pcr-slrow" style="--vc:${dc[0]}"><label>${esc((s.partLabels && s.partLabels[0]) || 'L')}</label><input type="range" min="0" max="100" value="${Math.round((s.partVols[0] ?? 0.683) * 100)}" data-slpart="0"></div>
           <div class="pcr-slrow" style="--vc:${dc[1]}"><label>${esc((s.partLabels && s.partLabels[1]) || 'R')}</label><input type="range" min="0" max="100" value="${Math.round((s.partVols[1] ?? 0.683) * 100)}" data-slpart="1"></div>`
        : `<div class="pcr-slrow" style="--vc:${col}"><label>VOL</label><input type="range" min="0" max="100" value="${Math.round((s.vol ?? 0.683) * 100)}" data-slpart="all"></div>`;
      panel.innerHTML = `
        <div class="pcr-phead">
          <div class="info"><b>${esc(s.name)}</b><span>${esc(s.artist)} · SLOT ${pcRemoteSelSlot + 1}</span></div>
          <div class="pcr-pacts">
            <button class="${s.muted ? 'on' : ''}" data-pa="mute">${s.muted ? 'UNMUTE' : 'MUTE'}</button>
            <button data-pa="swap">SWAP</button>
            <button data-pa="clear">CLEAR</button>
          </div>
        </div>
        <div class="pcr-sliders">${slidersHtml}</div>`;
    };

    const renderDeck = () => {
      const st = pcRemoteState;
      const sub = el.querySelector('#pcr-sub');
      if (sub) {
        if (!st) sub.textContent = cleanUrl.replace(/^https?:\/\//i, '');
        else sub.textContent = `${Math.round(st.bpm || 120)} BPM · ${st.key || 'C'} ${st.minor ? 'MINOR' : 'MAJOR'}`;
      }
      const muteBtn = el.querySelector('#pcr-mute');
      if (muteBtn && st) { muteBtn.classList.toggle('mut', !!st.muted); muteBtn.textContent = st.muted ? '🔇' : '🔊'; }
      const pauseBtn = el.querySelector('#pcr-pause');
      if (pauseBtn && st) { pauseBtn.classList.toggle('mut', !!st.paused); pauseBtn.textContent = st.paused ? '▶' : '⏯'; }

      const row = el.querySelector('#pcr-slots-row'); if (!row) return;
      const slots = (st && st.slots) || [0, 1, 2, 3, 4].map(i => ({ slot: i, occupied: false, vol: 0.683 }));
      if (pcRemoteSelSlot >= 0 && (!slots[pcRemoteSelSlot] || !slots[pcRemoteSelSlot].occupied)) pcRemoteSelSlot = -1;

      row.innerHTML = slots.map((s, i) => {
        const col = (s.occupied && COL[s.type]) || SLOT_COLS[i];
        return `<div class="pcr-slot${pcRemoteSelSlot === i ? ' sel' : ''}${s.muted ? ' muted' : ''}" data-sidx="${i}" style="--sc:${col}">
          <div class="pcr-vu"><i id="pcr-vu-${i}"></i></div>
          <div class="pcr-box">
            ${s.occupied ? `<img src="/api/pcremote/art/${encodeURIComponent(s.image)}" alt="">` : `<div class="emp">+</div>`}
            ${s.occupied && s.muted ? `<div class="mtag">MUTED</div>` : ''}
          </div>
          <div class="pcr-lbl">${s.occupied ? esc(s.name) : SLOT_NAMES[i]}</div>
        </div>`;
      }).join('');
      renderPanel();
      // Sync Hardware Sidecar Deck view when active
      const scFaders = el.querySelector('#pcr-sc-faders');
      if (scFaders && el.dataset.sidecar === '1' && !pcRemoteSliderBusy) {
        const bpmEl = el.querySelector('#pcr-sc-bpm'); if (bpmEl && st) bpmEl.textContent = `${Math.round(st.bpm || 120)} BPM`;
        const kmEl = el.querySelector('#pcr-sc-kmode'); if (kmEl && st) kmEl.textContent = `${st.key || 'C'} ${st.minor ? 'MIN' : 'MAJ'}`;
        scFaders.innerHTML = slots.map((s, i) => {
          const col = (s.occupied && COL[s.type]) || SLOT_COLS[i];
          const pct = Math.round((s.vol ?? 0.683) * 100);
          return `<div style="display:flex;flex-direction:column;align-items:center;gap:6px;background:#0f111c;border:1.5px solid ${col}66;border-radius:14px;padding:7px 5px;min-height:0">
            <div style="width:42px;height:42px;border-radius:8px;overflow:hidden;border:2px solid ${col};background:#05060a;flex:none;cursor:pointer" data-scpick="${i}">
              ${s.occupied ? `<img src="/api/pcremote/art/${encodeURIComponent(s.image)}" style="width:100%;height:100%;object-fit:cover;display:block">` : `<div style="width:100%;height:100%;display:grid;place-items:center;font:900 18px/1 inherit;color:${col}">+</div>`}
            </div>
            <div style="font:800 9px/1.1 inherit;color:#d6dcef;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${s.occupied ? esc(s.name) : SLOT_NAMES[i]}</div>
            <div data-scfader="${i}" style="position:relative;flex:1;width:28px;min-height:60px;background:#1a1e30;border-radius:14px;border:1px solid #ffffff22;touch-action:none;cursor:ns-resize;overflow:hidden">
              <div class="scf-fill" style="position:absolute;left:0;right:0;bottom:0;height:${pct}%;background:${col};opacity:.85;pointer-events:none"></div>
              <div class="scf-kn" style="position:absolute;left:2px;right:2px;bottom:calc(${pct}% - 7px);height:14px;border-radius:7px;background:#fff;box-shadow:0 2px 8px #000;pointer-events:none"></div>
            </div>
            <div style="display:flex;gap:4px;width:100%;flex:none">
              <button type="button" data-scmute="${i}" style="flex:1;padding:5px 0;border-radius:7px;border:1px solid ${s.muted ? '#ff3b5c' : '#ffffff2c'};background:${s.muted ? '#ff3b5c' : '#181b2a'};color:#fff;font:900 9.5px/1 inherit;cursor:pointer">${s.muted ? 'M' : 'ON'}</button>
              <button type="button" data-scclear="${i}" style="padding:5px 6px;border-radius:7px;border:1px solid #ffffff24;background:#181b2a;color:#bbb;font:900 9.5px/1 inherit;cursor:pointer">✕</button>
            </div>
          </div>`;
        }).join('');
      }
    };
    const scToggle = el.querySelector('#pcr-sidecar');
    if (scToggle) {
      scToggle.onclick = () => {
        const on = el.dataset.sidecar !== '1';
        el.dataset.sidecar = on ? '1' : '0';
        const mb = el.querySelector('#pcr-main-body'), sv = el.querySelector('#pcr-sidecar-view');
        if (mb) mb.style.display = on ? 'none' : '';
        if (sv) sv.style.display = on ? 'flex' : 'none';
        scToggle.style.background = on ? '#FFF100' : '';
        scToggle.style.color = on ? '#08080c' : '#FFF100';
        haptic('tap');
        renderDeck();
      };
    }
    const scView = el.querySelector('#pcr-sidecar-view');
    if (scView) {
      const sendScCmd = body => fetch('/api/pcremote/cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
      scView.querySelector('#pcr-sc-bpmm').onclick = () => { haptic('tick'); sendScCmd({ action: 'tempoStep', delta: -2 }); };
      scView.querySelector('#pcr-sc-bpmp').onclick = () => { haptic('tick'); sendScCmd({ action: 'tempoStep', delta: 2 }); };
      scView.querySelector('#pcr-sc-keym').onclick = () => { haptic('tick'); sendScCmd({ action: 'keyStep', delta: -1 }); };
      scView.querySelector('#pcr-sc-keyp').onclick = () => { haptic('tick'); sendScCmd({ action: 'keyStep', delta: 1 }); };
      scView.querySelector('#pcr-sc-kmode').onclick = () => { haptic('tap'); sendScCmd({ action: 'toggleMode' }); };
      scView.onclick = ev => {
        const pk = ev.target.closest('[data-scpick]'); if (pk) { openCardPicker(+pk.dataset.scpick); return; }
        const mt = ev.target.closest('[data-scmute]'); if (mt) { haptic('tap'); sendScCmd({ action: 'muteSlot', slot: +mt.dataset.scmute }); return; }
        const cl = ev.target.closest('[data-scclear]'); if (cl) { haptic('tap'); sendScCmd({ action: 'clearSlot', slot: +cl.dataset.scclear }); return; }
      };
      let dragFader = null, dragSlot = -1, lastSent = 0;
      const applyFaderY = ev => {
        if (!dragFader) return;
        const r = dragFader.getBoundingClientRect();
        const v = Math.max(0, Math.min(1, 1 - (ev.clientY - r.top) / Math.max(1, r.height)));
        const pct = Math.round(v * 100);
        const fl = dragFader.querySelector('.scf-fill'), kn = dragFader.querySelector('.scf-kn');
        if (fl) fl.style.height = pct + '%';
        if (kn) kn.style.bottom = `calc(${pct}% - 7px)`;
        const now = performance.now();
        if (now - lastSent > 45) { lastSent = now; sendScCmd({ action: 'slotVol', slot: dragSlot, value: v }); }
      };
      scView.onpointerdown = ev => {
        const fd = ev.target.closest('[data-scfader]');
        if (fd) {
          dragFader = fd; dragSlot = +fd.dataset.scfader; pcRemoteSliderBusy = true;
          try { fd.setPointerCapture(ev.pointerId); } catch {}
          applyFaderY(ev);
        }
      };
      scView.onpointermove = ev => { if (dragFader) applyFaderY(ev); };
      const endFader = ev => {
        if (!dragFader) return;
        applyFaderY(ev);
        const r = dragFader.getBoundingClientRect();
        const v = Math.max(0, Math.min(1, 1 - (ev.clientY - r.top) / Math.max(1, r.height)));
        sendScCmd({ action: 'slotVol', slot: dragSlot, value: v });
        dragFader = null; dragSlot = -1; pcRemoteSliderBusy = false;
      };
      scView.onpointerup = endFader;
      scView.onpointercancel = endFader;
      const xy = scView.querySelector('#pcr-sc-xy'), xyd = scView.querySelector('#pcr-sc-xydot'), xyl = scView.querySelector('#pcr-sc-xylbl');
      let xyOn = false, lastFxSent = '';
      const applyXy = ev => {
        const r = xy.getBoundingClientRect();
        const nx = Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
        const ny = Math.max(0, Math.min(1, (ev.clientY - r.top) / Math.max(1, r.height)));
        xyd.style.display = 'block'; xyd.style.left = (nx * 100) + '%'; xyd.style.top = (ny * 100) + '%';
        const fx = nx < 0.5 ? (ny < 0.5 ? 'filter' : 'echo') : (ny < 0.5 ? 'crush' : 'wah');
        if (fx !== lastFxSent) { lastFxSent = fx; xyl.innerHTML = `${fx.toUpperCase()} LIVE`; sendScCmd({ action: 'fxpad', fx }); }
      };
      xy.onpointerdown = ev => { xyOn = true; try { xy.setPointerCapture(ev.pointerId); } catch {} haptic('tap'); applyXy(ev); };
      xy.onpointermove = ev => { if (xyOn) applyXy(ev); };
      const endXy = () => { if (!xyOn) return; xyOn = false; xyd.style.display = 'none'; lastFxSent = ''; xyl.innerHTML = `XY LIVE FX PAD<br><small style="color:#8b9bb8;font-weight:700">DRAG: FILTER · CRUSH · ECHO · WAH</small>`; sendScCmd({ action: 'fxpad', fx: '' }); };
      xy.onpointerup = endXy; xy.onpointercancel = endXy;
    }

    const openCardPicker = slotIdx => {
      pcRemotePickSlot = slotIdx >= 0 && slotIdx < 5 ? slotIdx : 0;
      if (!PCR_TYPES.some(([t]) => t === pcRemotePickType)) pcRemotePickType = 'ALL';
      el.querySelector('#pcr-sheet')?.remove();
      const sh = document.createElement('div');
      sh.id = 'pcr-sheet';
      sh.innerHTML = `
        <div class="pcr-sh-hd">
          <input id="pcr-q" type="search" placeholder="Search songs, artists, packs…" value="${esc(pcRemotePickSearch)}">
          <button class="pcr-btn cyan" id="pcr-sh-x">DONE</button>
        </div>
        <div class="pcr-sh-slots" id="pcr-sh-slots"></div>
        <div class="pcr-sh-ty" id="pcr-ty">${PCR_TYPES.map(([t, col, lbl]) => `<span class="${pcRemotePickType === t ? 'on' : ''}" data-pty="${t}" style="--tc:${col}">${lbl}</span>`).join('')}</div>
        <div class="pcr-sh-grid" id="pcr-grid"></div>`;
      el.appendChild(sh);

      const drawSlotBar = () => {
        const sb = sh.querySelector('#pcr-sh-slots'); if (!sb) return;
        const pcSlots = (pcRemoteState && pcRemoteState.slots) || [];
        sb.innerHTML = [0, 1, 2, 3, 4].map(i => {
          const s = pcSlots[i];
          const nm = (s && s.occupied && s.name) ? s.name : 'Empty';
          return `<div class="pcr-sh-sl${pcRemotePickSlot === i ? ' on' : ''}" data-psl="${i}" style="--sc:${SLOT_COLS[i]}">${i + 1} · ${SLOT_NAMES[i]}<small>${esc(nm)}</small></div>`;
        }).join('');
      };

      const drawGrid = () => {
        const gEl = sh.querySelector('#pcr-grid'); if (!gEl) return;
        if (!dcCatalog) {
          gEl.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:28px;color:#8fa6c8;font:800 13px/1 inherit;letter-spacing:.12em">LOADING CARDS…</div>`;
          return;
        }
        const cat = dcCatalog;
        const q = pcRemotePickSearch.trim().toLowerCase();
        const list = cat.filter(c => {
          if (pcRemotePickType !== 'ALL' && (c.type || '').toUpperCase() !== pcRemotePickType) return false;
          if (!q) return true;
          return (c.name || '').toLowerCase().includes(q) || (c.artist || '').toLowerCase().includes(q) || (c.deck || '').toLowerCase().includes(q);
        });
        gEl.innerHTML = list.length ? list.slice(0, 160).map(c => `<div class="pcr-sc" data-cid="${esc(c.cid)}" style="--tc:${DC_COLORS[c.type] || '#fff'}">
          <img src="/art/${encodeURIComponent(c.image)}" loading="lazy" alt="">
          <div class="b"></div>
          <div class="m"><b>${esc(c.name)}</b><span>${esc(c.artist)}</span></div></div>`).join('')
          : `<div style="grid-column:1/-1;text-align:center;padding:28px;color:#8fa6c8;font:800 13px/1 inherit;letter-spacing:.12em">NO MATCHING CARDS</div>`;
      };
      drawSlotBar();
      drawGrid();
      if (!dcCatalog) fetch('/api/cards').then(r => r.json()).then(d => { dcCatalog = d; drawGrid(); }).catch(() => {});
      sh.querySelector('#pcr-sh-x').onclick = () => { pcRemotePickSlot = -1; sh.remove(); };
      sh.querySelector('#pcr-q').oninput = ev => { pcRemotePickSearch = ev.target.value; drawGrid(); };
      sh.querySelector('#pcr-sh-slots').onclick = ev => {
        const s = ev.target.closest('[data-psl]'); if (!s) return;
        pcRemotePickSlot = Number(s.dataset.psl);
        haptic('tap');
        drawSlotBar();
      };
      sh.querySelector('#pcr-ty').onclick = ev => {
        const t = ev.target.closest('[data-pty]'); if (!t) return;
        pcRemotePickType = t.dataset.pty;
        sh.querySelectorAll('[data-pty]').forEach(x => x.classList.toggle('on', x.dataset.pty === pcRemotePickType));
        drawGrid();
      };
      sh.querySelector('#pcr-grid').onclick = ev => {
        const card = ev.target.closest('[data-cid]'); if (!card) return;
        const tgt = pcRemotePickSlot;
        haptic('heavy');
        pcrAction('playcard', { slot: tgt, cid: card.dataset.cid }).then(() => { pollPcStatus(); setTimeout(drawSlotBar, 220); });
        showToast(`DROPPED ON PC SLOT ${tgt + 1}`);
        pcRemotePickSlot = (tgt + 1) % 5;
        drawSlotBar();
      };
    };

    // Tap a slot -> empty opens Cards, filled selects it for the simple control bar below
    el.querySelector('#pcr-slots-row').onclick = ev => {
      const sl = ev.target.closest('[data-sidx]'); if (!sl) return;
      const i = Number(sl.dataset.sidx);
      const s = pcRemoteState && pcRemoteState.slots && pcRemoteState.slots[i];
      haptic('tap');
      if (!s || !s.occupied) { openCardPicker(i); return; }
      pcRemoteSelSlot = (pcRemoteSelSlot === i) ? -1 : i;
      renderDeck();
    };

    // Selected slot actions + smooth volume slider(s)
    const panelEl = el.querySelector('#pcr-panel');
    panelEl.addEventListener('click', ev => {
      const btn = ev.target.closest('[data-pa]'); if (!btn || pcRemoteSelSlot < 0) return;
      const pa = btn.dataset.pa, sIdx = pcRemoteSelSlot;
      haptic('tap');
      if (pa === 'mute') pcrAction('muteslot', { slot: sIdx }).then(() => pollPcStatus());
      else if (pa === 'swap') openCardPicker(sIdx);
      else if (pa === 'clear') { pcRemoteSelSlot = -1; pcrAction('clearslot', { slot: sIdx }).then(() => pollPcStatus()); }
    });
    let slSendT = 0;
    panelEl.addEventListener('input', ev => {
      const inp = ev.target.closest('input[data-slpart]'); if (!inp || pcRemoteSelSlot < 0) return;
      pcRemoteSliderBusy = true;
      const val = Number(inp.value) / 100;
      const part = inp.dataset.slpart === 'all' ? null : Number(inp.dataset.slpart);
      const now = performance.now();
      if (now - slSendT >= 55) {
        slSendT = now;
        pcrAction('slotvol', part != null ? { slot: pcRemoteSelSlot, part, value: val } : { slot: pcRemoteSelSlot, value: val }).catch(() => {});
      }
    });
    panelEl.addEventListener('change', ev => {
      const inp = ev.target.closest('input[data-slpart]'); if (!inp || pcRemoteSelSlot < 0) return;
      const val = Number(inp.value) / 100;
      const part = inp.dataset.slpart === 'all' ? null : Number(inp.dataset.slpart);
      pcRemoteSliderBusy = false;
      pcrAction('slotvol', part != null ? { slot: pcRemoteSelSlot, part, value: val } : { slot: pcRemoteSelSlot, value: val }).then(() => pollPcStatus()).catch(() => {});
    });

    // Bottom Dock & Header buttons
    el.querySelector('#pcr-close').onclick = closePcRemoteModal;
    el.querySelector('#pcr-cards').onclick = () => {
      haptic('tap');
      const pcSlots = (pcRemoteState && pcRemoteState.slots) || [];
      const firstEmpty = pcSlots.findIndex(s => !s || !s.occupied);
      openCardPicker(firstEmpty >= 0 ? firstEmpty : 0);
    };
    el.querySelector('#pcr-dm').onclick = () => { haptic('heavy'); pcrAction('dropmix').then(() => pollPcStatus()); showToast('⚡ PC DROPMIX!'); };
    el.querySelector('#pcr-rand').onclick = async () => {
      haptic('heavy');
      if (!dcCatalog) {
        try { dcCatalog = await fetch('/api/cards').then(r => r.json()); } catch { return; }
      }
      const cat = dcCatalog || []; if (!cat.length) return;
      [['Lead', 'Wild'], ['Loop', 'Wild'], ['Wild', 'Loop', 'Beat'], ['Beat', 'Wild'], ['Bass', 'Wild']].forEach((types, pad) => {
        const pool = cat.filter(c => types.includes(c.type));
        if (pool.length) pcrAction('playcard', { slot: pad, cid: pool[Math.floor(Math.random() * pool.length)].cid }).catch(() => {});
      });
      setTimeout(pollPcStatus, 350);
      showToast('🎲 SURPRISE MIX ON PC!');
    };
    el.querySelector('#pcr-pause').onclick = () => { haptic('tap'); pcrAction('pause').then(() => pollPcStatus()); };
    el.querySelector('#pcr-mute').onclick = () => { haptic('tap'); pcrAction('muteall').then(() => pollPcStatus()); };
    el.querySelector('#pcr-sync').onclick = () => {
      const b = el.querySelector('#pcr-sync');
      if (b) { b.disabled = true; b.textContent = 'SYNCING…'; }
      post('/api/remaps/sync', { peerUrl: cleanUrl }).then(r => r.json()).then(d => {
        if (b) { b.disabled = false; b.textContent = '⇄ SYNC'; }
        if (d && d.ok) {
          if (settingsCache) settingsCache.remapCount = d.totalRemaps || 0;
          showToast(`⇄ SYNCED ${d.totalRemaps} REMAPS`);
          uiSfx('button_select');
        } else showToast((d && d.error) || 'SYNC FAILED');
      }).catch(() => {
        if (b) { b.disabled = false; b.textContent = '⇄ SYNC'; }
        showToast('SYNC FAILED');
      });
    };

    const pollPcStatus = () => {
      fetch('/api/pcremote/api/wear/status').then(r => r.ok ? r.json() : null).then(d => {
        if (d) { pcRemoteState = d; renderDeck(); }
      }).catch(() => {});
    };
    renderDeck();
    pollPcStatus();

    pcRemoteVuTimer = setInterval(() => {
      fetch('/api/pcremote/api/wear/vu').then(r => r.ok ? r.json() : null).then(v => {
        if (!v || !Array.isArray(v.levels)) return;
        for (let i = 0; i < 5; i++) {
          const bar = el.querySelector('#pcr-vu-' + i);
          if (bar) bar.style.width = Math.min(100, Math.round((Number(v.levels[i]) || 0) * 105)) + '%';
        }
      }).catch(() => {});
    }, 75);

    pcRemoteWatch = setInterval(() => {
      pollPcStatus();
      fetch('/api/settings').then(r => r.json()).then(d => {
        settingsCache = d;
        if (!d.pcConnected) {
          showToast('OPENMIX PC DISCONNECTED');
          closePcRemoteModal();
        }
      }).catch(() => {});
    }, 2000);
  }

  // Keep Mobile Settings live-refreshed every 4.5s while on the Settings screen so PC REMOTE appears/hides live
  setInterval(() => {
    if (screen === 'settings' && settingsCache && !settingsCache.isDesktop) {
      fetch('/api/settings').then(r => r.json()).then(d => {
        const changed = !!d.pcConnected !== !!settingsCache.pcConnected || d.pcUrl !== settingsCache.pcUrl;
        settingsCache = d;
        if (changed) window.OrigUI.render(lastState);
      }).catch(() => {});
    }
  }, 4500);

  let flexHalfFolded = false, flexInnerDisplay = false, ttTapTimes = [], ttSoloSlot = -1, ttFaderDrag = false, ttActiveFx = null;
  window.__setFlexMode = (on, inner) => {
    const next = !!on;
    const prevInner = flexInnerDisplay;
    if (inner != null) flexInnerDisplay = !!inner;
    if (flexHalfFolded === next) {
      if (inner != null && prevInner !== flexInnerDisplay) { fit(); }
      return;
    }
    flexHalfFolded = next;
    if (!next && ttActiveFx) { ttActiveFx = null; post('/api/studio', { action: 'fxpad', fx: 'off' }); }
    syncTabletopUi();
    if (next) showToast('FLEX DJ DECK');
    if (lastState && lastState.mode) window.OrigUI.render(lastState);
  };
  function bindTtFaders(deck) {
    deck.querySelectorAll('.tt-fader').forEach(fd => {
      if (fd._bound) return; fd._bound = true;
      const k = +fd.dataset.k, pt = fd.dataset.pt !== '' ? +fd.dataset.pt : null;
      const set = (clientX, final) => {
        const r = fd.getBoundingClientRect();
        const v = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)));
        const pct = (v * 100).toFixed(1) + '%';
        const fl = fd.querySelector('.fl'), hd = fd.querySelector('.hd');
        if (fl) fl.style.width = pct;
        if (hd) hd.style.left = pct;
        hapticTick(`tt-${k}-${pt ?? 's'}`, Math.round(v * 20));
        clearTimeout(fd._t);
        const body = pt != null ? { action: 'volume', slot: k, part: pt, value: v } : { action: 'volume', slot: k, value: v };
        fd._t = setTimeout(() => post('/api/studio', body), final ? 0 : 45);
      };
      fd.onpointerdown = e => {
        e.stopPropagation(); e.preventDefault();
        const nowT = performance.now();
        if (fd._dt && nowT - fd._dt < 320) {
          fd._dt = 0;
          haptic('double'); uiSfx('slider_');
          const pct = (0.683 * 100).toFixed(1) + '%';
          const fl = fd.querySelector('.fl'), hd = fd.querySelector('.hd');
          if (fl) fl.style.width = pct; if (hd) hd.style.left = pct;
          post('/api/studio', pt != null ? { action: 'volume', slot: k, part: pt, value: 0.683 } : { action: 'volume', slot: k, value: 0.683 });
          showToast(`SLOT ${k + 1} · 0 dB`);
          return;
        }
        fd._dt = nowT;
        ttFaderDrag = true; fd._drag = true; haptic('tap'); fd.setPointerCapture(e.pointerId); set(e.clientX, false);
      };
      fd.onpointermove = e => { if (fd._drag) set(e.clientX, false); };
      fd.onpointerup = fd.onpointercancel = e => { if (!fd._drag) return; fd._drag = false; ttFaderDrag = false; set(e.clientX, true); haptic('tap'); uiSfx('slider_'); };
    });
    deck.querySelectorAll('.tt-fxpad').forEach(pad => {
      if (pad._bound) return; pad._bound = true;
      const fx = pad.dataset.fx;
      const engage = e => {
        e.stopPropagation(); e.preventDefault();
        pad.setPointerCapture(e.pointerId);
        ttActiveFx = fx;
        pad.classList.add('live');
        haptic('heavy');
        post('/api/studio', { action: 'fxpad', fx });
      };
      const release = e => {
        if (ttActiveFx !== fx) return;
        ttActiveFx = null;
        pad.classList.remove('live');
        haptic('tick');
        post('/api/studio', { action: 'fxpad', fx: 'off' });
      };
      pad.onpointerdown = engage;
      pad.onpointerup = pad.onpointercancel = pad.onlostpointercapture = release;
    });
  }
  function syncTabletopUi() {
    const on = flexHalfFolded;
    const wasOn = document.body.classList.contains('tabletop');
    document.body.classList.toggle('tabletop', on);
    if (on !== wasOn) fit();
    let deck = document.getElementById('tt-deck');
    if (!on) { if (deck) deck.remove(); return; }
    if (!deck) {
      deck = document.createElement('div'); deck.id = 'tt-deck';
      document.body.appendChild(deck);
      deck.onclick = e => {
        const b = e.target.closest('[data-tt]'); if (!b) return;
        e.stopPropagation();
        const act = b.dataset.tt;
        if (act === 'eq' || act === 'tap') haptic('heavy');
        else if (['t-', 't+', 'k-', 'k+', 'kmode'].includes(act)) haptic('tick');
        else haptic('tap');
        if (act === 'eq') { post('/api/button', {}); }
        else if (act === 't-') { uiSfx('slider_'); post('/api/studio', { action: 'tempoStep', value: -2 }); }
        else if (act === 't+') { uiSfx('slider_'); post('/api/studio', { action: 'tempoStep', value: 2 }); }
        else if (act === 'tap') {
          uiSfx('button_select');
          const now = performance.now();
          if (ttTapTimes.length && now - ttTapTimes[ttTapTimes.length - 1] > 1800) ttTapTimes = [];
          ttTapTimes.push(now);
          if (ttTapTimes.length > 5) ttTapTimes.shift();
          if (ttTapTimes.length >= 2) {
            const avgMs = (ttTapTimes[ttTapTimes.length - 1] - ttTapTimes[0]) / (ttTapTimes.length - 1);
            const mx = (lastState && lastState.mix) || {};
            const lo = mx.minTempo || 70, hi = mx.maxTempo || 155;
            const bpm = Math.max(lo, Math.min(hi, Math.round(60000 / Math.max(250, avgMs))));
            post('/api/studio', { action: 'tempo', value: bpm });
          }
        }
        else if (act === 'k-') { uiSfx('slider_'); post('/api/studio', { action: 'key', value: -1 }); }
        else if (act === 'k+') { uiSfx('slider_'); post('/api/studio', { action: 'key', value: 1 }); }
        else if (act === 'kmode') { uiSfx('slider_'); post('/api/studio', { action: 'mode' }); }
        else if (act === 'mute') {
          uiSfx('slider_');
          const k = +b.dataset.k, vols = (lastState.mix || {}).volumes || [];
          const isMuted = (vols[k] ?? 0.683) < 0.04;
          ttSoloSlot = -1;
          post('/api/studio', { action: 'volume', slot: k, value: isMuted ? 0.683 : 0 });
        }
        else if (act === 'solo') {
          uiSfx('button_select');
          const k = +b.dataset.k;
          if (ttSoloSlot === k) {
            ttSoloSlot = -1;
            for (let i = 0; i < 5; i++) post('/api/studio', { action: 'volume', slot: i, value: 0.683 });
          } else {
            ttSoloSlot = k;
            for (let i = 0; i < 5; i++) post('/api/studio', { action: 'volume', slot: i, value: i === k ? 0.78 : 0 });
          }
          syncTabletopUi();
        }
        else if (act === 'rstvol') {
          uiSfx('slider_');
          const k = +b.dataset.k;
          if (ttSoloSlot === k) ttSoloSlot = -1;
          post('/api/studio', { action: 'volume', slot: k, value: 0.683 });
          post('/api/studio', { action: 'volume', slot: k, part: 0, value: 0.683 });
          post('/api/studio', { action: 'volume', slot: k, part: 1, value: 0.683 });
        }
        else if (act === 'unmuteall') {
          uiSfx('button_select');
          ttSoloSlot = -1;
          for (let i = 0; i < 5; i++) post('/api/studio', { action: 'volume', slot: i, value: 0.683 });
          showToast('ALL SLOTS ACTIVE');
          syncTabletopUi();
        }
        else if (act === 'savemix') {
          haptic('double');
          fetch('/api/mixes/save', { method: 'POST' }).then(async r => {
            const j = await r.json().catch(() => ({}));
            if (r.ok) { mixesCache = null; mixesAt = 0; showToast('MIX SAVED ✓'); }
            else showToast(j.error || 'ADD MORE CARDS FIRST');
          }).catch(() => {});
        }
        else if (act === 'muteall') {
          if (!fMutedAll) {
            fVolBeforeMute = Math.max(0.2, Number((settingsCache && settingsCache.music) ?? 1));
            fMutedAll = true;
            if (settingsCache) settingsCache.music = 0;
            post('/api/settings', { music: 0 });
            showToast('AUDIO MUTED');
          } else {
            fMutedAll = false;
            if (settingsCache) settingsCache.music = fVolBeforeMute;
            post('/api/settings', { music: fVolBeforeMute });
            showToast('AUDIO UNMUTED');
          }
          haptic('heavy');
          syncTabletopUi();
        }
        else if (act === 'pick') {
          uiSfx('button_select');
          dcPad = +b.dataset.k;
          openDigitalDrawer();
        }
        else if (act === 'slot') {
          const k = +b.dataset.k, c = (lastState.pads || [])[k]?.top;
          const mid = (lastState.mode || {}).id;
          if (c && (mid === 'freestyle' || mid === 'doubleboard' || mid === 'mixplay') && !window.__menu) { fInfo = { card: c, slot: k }; uiSfx('card_inspect'); window.OrigUI.render(lastState); }
        }
      };
    }
    if (ttFaderDrag) return;
    const m = (lastState && lastState.mode) || {}, mx = (lastState && lastState.mix) || {};
    const bpm = Math.round(mx.tempo || 0), keyName = mx.key ? mx.key.replace('♭', 'b') : '—', modeLbl = mx.key ? (mx.minor ? 'MIN' : 'MAJ') : '—';
    const isFree = m.id === 'freestyle' || m.id === 'doubleboard';
    const pads = (lastState && lastState.pads) || [], vols = mx.volumes || [], pVols = mx.partVolumes || [];
    const anyMuted = vols.some(v => v != null && v < 0.04);
    const TT_WILD = { 0: [['LEAD', '#FFF100'], ['LOOP', '#EB0C6D']], 2: [['LOOP', '#EB0C6D'], ['BEAT', '#00BFF3']], 4: [['BEAT', '#00BFF3'], ['BASS', '#50B048']] };
    const leds = [0, 1, 2, 3, 4].map(k => {
      const c = pads[k] && pads[k].top;
      const col = c ? (c.type === 'Wild' ? GLOW[k][0] : (DC_COLORS[c.type] || GLOW[k][0])) : '#2a2a36';
      return `<div class="tt-led" data-ttled="${k}" style="--lc:${col}"></div>`;
    }).join('');
    const beatTicks = Array.from({ length: 32 }, (_, i) => `<i class="${i % 4 === 0 ? 'tall' : ''}"></i>`).join('');
    const specCols = ['#FFF100', '#EB0C6D', '#EB0C6D', '#00BFF3', '#50B048', '#50B048', '#00BFF3', '#EB0C6D', '#EB0C6D', '#FFF100'];
    const faderHtml = (k, pt, v, col, lbl) => {
      const pct = (Math.max(0, Math.min(1, v ?? 0.683)) * 100).toFixed(1) + '%';
      return `<div class="vol-row" style="--vc:${col}">${lbl ? `<span class="vol-lbl">${lbl}</span>` : ''}<div class="tt-fader" data-k="${k}" data-pt="${pt ?? ''}"><div class="fl" style="width:${pct}"></div><div class="hd" style="left:${pct}"></div></div></div>`;
    };
    const html = `<div class="tt-ledstrip">${leds}</div>
      <div class="tt-beatrail">${beatTicks}</div>
      <div class="tt-mid">
        <div class="tt-ctrl" style="${isFree ? '' : 'opacity:.35;pointer-events:none'}">
          <div class="tt-ctrl-hd"><small>TEMPO (BPM)</small><div style="display:flex;gap:5px"><button class="tt-mini${fMutedAll ? ' lit' : ''}" data-tt="muteall">${fMutedAll ? '🔇' : '🔊'}</button><button class="tt-mini" data-tt="tap">TAP</button></div></div>
          <div class="tt-step">
            <button data-tt="t-">−</button>
            <b>${bpm || '—'}</b>
            <button data-tt="t+">+</button>
          </div>
        </div>
        <div class="tt-center">
          <div class="tt-spec">${specCols.map((c, i) => `<i data-ttsp="${i}" style="--sc:${c}"></i>`).join('')}</div>
          <div class="tt-eq-wrap"><div class="tt-eq-ring"></div><button class="tt-eq" data-tt="eq" title="DropMix Button"></button></div>
        </div>
        <div class="tt-ctrl" style="${isFree ? '' : 'opacity:.35;pointer-events:none'}">
          <div class="tt-ctrl-hd"><small>KEY &amp; SCALE</small><div style="display:flex;gap:5px"><button class="tt-mini" data-tt="savemix" title="Save current mix">+MIX</button>${anyMuted ? '<button class="tt-mini lit" data-tt="unmuteall">ALL</button>' : `<button class="tt-mini" data-tt="kmode">${esc(modeLbl)}</button>`}</div></div>
          <div class="tt-step">
            <button data-tt="k-">‹</button>
            <b data-tt="kmode" style="cursor:pointer">${esc(keyName)} ${esc(modeLbl)}</b>
            <button data-tt="k+">›</button>
          </div>
        </div>
      </div>
      ${isFree ? `<div class="tt-fxrow">
        <button class="tt-fxpad" data-fx="filter" style="--fxc:#00BFF3"><i></i>FILTER</button>
        <button class="tt-fxpad" data-fx="crush" style="--fxc:#EB0C6D"><i></i>CRUSH</button>
        <button class="tt-fxpad" data-fx="echo" style="--fxc:#50B048"><i></i>ECHO</button>
        <button class="tt-fxpad" data-fx="wah" style="--fxc:#FFF100"><i></i>WAH</button>
      </div>` : ''}
      <div class="tt-slots">${[0, 1, 2, 3, 4].map(k => {
        const c = pads[k] && pads[k].top;
        const col = c ? (c.type === 'Wild' ? GLOW[k][0] : (DC_COLORS[c.type] || '#fff')) : '#333';
        const isMuted = (vols[k] ?? 0.683) < 0.04;
        const isSolo = ttSoloSlot === k;
        if (!c) {
          return `<div class="tt-slot empty" data-ttslot="${k}" style="--c:${GLOW[k][0]}66"><span>SLOT ${k + 1}</span>${isFree && settingsCache && settingsCache.digitalCards ? `<button class="tt-pick" data-tt="pick" data-k="${k}">+ PICK</button>` : ''}<div class="mvu"></div></div>`;
        }
        const dual = c.type === 'Wild' ? TT_WILD[k] : null;
        const pv = pVols[k] || [0.683, 0.683];
        const volUi = isFree ? `<div class="vol-wrap">${dual
          ? faderHtml(k, 0, pv[0], dual[0][1], dual[0][0]) + faderHtml(k, 1, pv[1], dual[1][1], dual[1][0])
          : faderHtml(k, null, vols[k], col, 'VOL')}</div>` : '';
        return `<div class="tt-slot${isMuted ? ' muted' : ''}" data-ttslot="${k}" style="--c:${col}">
            <div class="row1" data-tt="slot" data-k="${k}"><img src="/art/${encodeURIComponent(c.image)}" alt=""><div class="tx"><b>${esc(c.name)}</b><span>${esc(c.artist)}</span></div></div>
            ${volUi}
            ${isFree ? `<div class="ms-row"><button class="ms-btn${isMuted ? ' m-on' : ''}" data-tt="mute" data-k="${k}">MUTE</button><button class="ms-btn${isSolo ? ' s-on' : ''}" data-tt="solo" data-k="${k}">SOLO</button><button class="ms-btn rst" data-tt="rstvol" data-k="${k}" title="Reset Volume">↺</button></div>` : ''}
            <div class="mvu"></div></div>`;
      }).join('')}</div>`;
    if (deck._h !== html) { deck.innerHTML = html; deck._h = html; bindTtFaders(deck); }
  }
  fetch('/api/settings').then(r => r.json()).then(d => { settingsCache = d; applyBgTheme(d); syncDigitalCardsUi(); syncTabletopUi(); }).catch(() => {});

  wire();
  // Global stopper so leaving the app / locking screen immediately kills any Collection or Digital Card preview audio
  window.__stopAllPreviews = () => {
    try { if (window.__activeDeckStop) window.__activeDeckStop(); } catch {}
    try { if (window.__activeSearchStop) window.__activeSearchStop(); } catch {}
    try { stopDcPreview(); } catch {}
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) window.__stopAllPreviews(); });
  window.addEventListener('pagehide', () => window.__stopAllPreviews());
  // Material 3 Expressive state-layer touch ripple from exact tap coordinates
  document.addEventListener('pointerdown', ev => {
    if (!document.body.classList.contains('ui-m3')) return;
    if (!ev.target || !ev.target.closest('.mn-btn,.mn-play,.mn-mbtn,.o-icon,.f-chev,.bd-pill,.f-qpill,.st-row.link,.st-links span,.pz-m,.fi-btn,.col-tile,.mx-slide,.o-slot,.dk-card,.us-card')) return;
    const r = document.createElement('span');
    r.className = 'm3-rip';
    r.style.left = ev.clientX + 'px';
    r.style.top = ev.clientY + 'px';
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 550);
  }, { passive: true });
  vuLoop();
  bootSplash();
  post('/api/pause', { on: false });   // a freshly loaded table screen is never paused
  // Smart timed-render check: only redraw on screens with client-side timed popups (never stalls menus, Freestyle, Collection, Settings)
  setInterval(() => {
    if (!lastState.mode || !document.body.classList.contains('orig') || document.getElementById('dk-layer')) return;
    const scr = window.__menu, mid = lastState.mode.id;
    const needsTick = (scr === 'claim' || scr === 'deckbuilder' || scr === 'badges')
      || (!scr && (mid === 'clash' || mid === 'lanes' || (mid === 'party' && lastState.mode.phase !== 'lobby')));
    if (needsTick) window.OrigUI.render(lastState);
  }, 450);
  fetch('/api/info').then(r => r.json()).then(i => { window.__joinUrl = (i.joinUrls || [])[0] || ''; }).catch(() => {});

  // ---- live slot meters + timeline (cached DOM references + skip no-op style writes for 60/120fps snappiness) ----
  function vuLoop() {
    const S = { beat: -1, bpm: 120, at: 0, lv: [0, 0, 0, 0, 0] }, shown = [0, 0, 0, 0, 0];
    const jit = Array.from({ length: 5 }, () => [1, 1, 1].map(() => .6 + Math.random() * .4));
    let clock = -1, last = performance.now();
    let cDomVer = -1, slotCache = [], clashCache = [], tickCache = [], barProgEl = null;
    let ttEl = null, ttHash = null, ttRing = null, ttBeat = [], ttLed = [], ttSlot = [], ttSpA = [], ttSpB = [];
    let lastEgC = '', lastEgA = '', lastEgOn = false, lastBar = -2, lastBStep = -2;
    const lastBarF = Array.from({ length: 5 }, () => ['', '', '']);
    const hopPos = [0, 0, 0, 0, 0], hopVel = [0, 0, 0, 0, 0], lastHopStr = ['', '', '', '', ''];
    const connect = () => {
      const es = new EventSource('/api/levels');
      es.onmessage = e => { try { const m = JSON.parse(e.data); Object.assign(S, m); S.at = performance.now(); } catch { } };
      es.onerror = () => { es.close(); setTimeout(connect, 2000); };
    };
    connect();
    const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const mixHex = (a, b, t) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(',')})`; };
    function refreshCaches() {
      cDomVer = stageDomVer;
      slotCache = [...stage.querySelectorAll('.o-slot[data-pad]')].map(el => ({
        el, k: +el.dataset.pad, wild: el.dataset.ty === 'Wild', hop: !!el.closest('#f-slots, #mv-slots'), bars: [...el.querySelectorAll('.vu i')]
      }));
      clashCache = [...stage.querySelectorAll('.c-col .c-slot')];
      tickCache = [...stage.querySelectorAll('#f-bar .f-time i')];
      barProgEl = document.getElementById('f-bar-prog');
      lastBar = -2;
      for (let k = 0; k < 5; k++) { lastBarF[k][0] = lastBarF[k][1] = lastBarF[k][2] = ''; lastHopStr[k] = ''; }
    }
    function frame(now) {
      const dt = Math.min(.1, (now - last) / 1000); last = now;
      if (cDomVer !== stageDomVer) refreshCaches();
      if (S.beat < 0) clock = -1;
      else {
        const target = S.beat + (now - S.at) / 60000 * S.bpm;
        const pred = clock < 0 ? target : clock + dt * S.bpm / 60;
        clock = Math.abs(target - pred) > .5 ? target : pred + (target - pred) * .1;
      }
      for (let k = 0; k < 5; k++) shown[k] += ((S.lv[k] || 0) - shown[k]) * (1 - Math.exp(-dt / .04));
      for (let s = 0; s < slotCache.length; s++) {
        const it = slotCache[s], k = it.k, lv = shown[k], j = jit[k];
        const bars = it.bars;
        for (let i = 0; i < bars.length; i++) {
          let fStr;
          if (lv < 0.0005) { fStr = '0'; }
          else {
            j[i] = Math.max(.6, Math.min(1, j[i] + (Math.random() * 4 - 2) * dt));
            fStr = Math.sqrt(lv * j[i]).toFixed(2);
          }
          if (lastBarF[k][i] !== fStr) { lastBarF[k][i] = fStr; bars[i].style.setProperty('--f', fStr); }
        }
        // Smooth spring-damped music hop on Freestyle & Mix Player card art boxes!
        if (it.hop) {
          const dragging = it.el.classList.contains('dragv');
          const targetHop = (dragging || lv < 0.002) ? 0 : -Math.min(28, Math.pow(lv, 0.52) * 32);
          hopVel[k] = (hopVel[k] + (targetHop - hopPos[k]) * 110 * dt) * Math.exp(-dt * 12);
          hopPos[k] = Math.max(-32, Math.min(2, hopPos[k] + hopVel[k] * dt));
          const hStr = (Math.abs(hopPos[k]) < 0.3 ? '0px' : hopPos[k].toFixed(1) + 'px');
          if (lastHopStr[k] !== hStr) { lastHopStr[k] = hStr; it.el.style.setProperty('--hop', hStr); }
        }
        if (it.wild && clock >= 0) {
          const [g1, g2] = GLOW[k], ph = clock % 2, idx = Math.floor(ph), fr = ph - idx;
          const t = 1 - (Math.cos(fr * Math.PI) + 1) / 2, a = idx ? g2 : g1, b = idx ? g1 : g2;
          it.el.style.setProperty('--c', mixHex(a, b, t));
        }
      }
      const beatPulse = clock >= 0 ? Math.pow(1 - (clock % 1), 2.2) : 0;
      if (!window.__neoAudio) window.__neoAudio = { shown, beatPulse: 0, bpm: 120, clock: -1 };
      window.__neoAudio.beatPulse = beatPulse;
      window.__neoAudio.bpm = S.bpm || 120;
      window.__neoAudio.clock = clock;
      if (edgeGlowEl && recentPlaced && document.body.classList.contains('orig')) {
        let egCol = EDGE_COL[recentPlaced.card.type] || '#ffffff';
        if (recentPlaced.card.type === 'Wild') {
          const ph = ((clock >= 0 ? clock * 0.5 : now / 1200) % 4 + 4) % 4;
          const idx = Math.floor(ph), fr = ph - idx;
          egCol = mixHex(WILD_CYCLE[idx], WILD_CYCLE[(idx + 1) % 4], (1 - Math.cos(fr * Math.PI)) * 0.5);
        }
        const padEnergy = Math.min(1, Math.sqrt(Math.max(0, shown[recentPlaced.pad] || 0)));
        const pulseA = Math.min(0.42, 0.08 + padEnergy * 0.20 + beatPulse * 0.14).toFixed(2);
        if (!lastEgOn) { edgeGlowEl.classList.add('on'); lastEgOn = true; }
        if (egCol !== lastEgC) { edgeGlowEl.style.setProperty('--eg-c', egCol); lastEgC = egCol; }
        if (pulseA !== lastEgA) { edgeGlowEl.style.setProperty('--eg-a', pulseA); lastEgA = pulseA; }
      } else if (edgeGlowEl && lastEgOn) {
        edgeGlowEl.classList.remove('on'); lastEgOn = false;
      }
      if (flexHalfFolded) {
        const deck = document.getElementById('tt-deck');
        if (deck && (deck !== ttEl || deck._h !== ttHash)) {
          ttEl = deck; ttHash = deck._h;
          ttRing = deck.querySelector('.tt-eq-ring');
          ttBeat = [...deck.querySelectorAll('.tt-beatrail i')];
          ttLed = [0, 1, 2, 3, 4].map(k => deck.querySelector(`.tt-led[data-ttled="${k}"]`));
          ttSlot = [0, 1, 2, 3, 4].map(k => deck.querySelector(`.tt-slot[data-ttslot="${k}"]`));
          ttSpA = [0, 1, 2, 3, 4].map(k => deck.querySelector(`.tt-spec i[data-ttsp="${k}"]`));
          ttSpB = [0, 1, 2, 3, 4].map(k => deck.querySelector(`.tt-spec i[data-ttsp="${9 - k}"]`));
          lastBStep = -2;
        }
        if (deck) {
          if (ttRing) ttRing.style.setProperty('--beat', beatPulse.toFixed(2));
          const bStep = clock < 0 ? -1 : Math.floor(clock) % 32;
          if (bStep !== lastBStep) {
            if (lastBStep >= 0 && ttBeat[lastBStep]) ttBeat[lastBStep].classList.remove('on');
            if (bStep >= 0 && ttBeat[bStep]) ttBeat[bStep].classList.add('on');
            lastBStep = bStep;
          }
          for (let k = 0; k < 5; k++) {
            const v = Math.min(1, Math.sqrt(Math.max(0, shown[k]))).toFixed(2);
            if (ttLed[k]) ttLed[k].style.setProperty('--lv', v);
            if (ttSlot[k]) ttSlot[k].style.setProperty('--lv', v);
            if (ttSpA[k]) ttSpA[k].style.setProperty('--sv', v);
            if (ttSpB[k]) ttSpB[k].style.setProperty('--sv', v);
          }
        }
      }
      if (clashCache.length) {
        const mm = (lastState && lastState.mode) || {};
        const wt = mm.id === 'clash' && mm.wheel && mm.wheel.state === 'spinning' ? (mm.wheel.side === 'Red' ? 'Blue' : 'Red') : null;
        for (let k = 0; k < clashCache.length; k++) {
          const el = clashCache[k];
          const hit = !!(wt && (lastState.pads[k] || {}).owner === wt && lastState.pads[k].top);
          el.classList.toggle('wt', hit);
          if (hit) el.style.setProperty('--wa', Math.floor(Math.max(0, clock) * 4) % 2 ? '1' : '.3');
        }
      }
      if (tickCache.length) {
        const bar = clock < 0 || !TB.loopBars ? -1 : Math.floor(clock / 4) % TB.loopBars;
        if (bar !== lastBar) {
          if (lastBar >= 0 && tickCache[lastBar]) tickCache[lastBar].classList.remove('on');
          if (bar >= 0 && tickCache[bar]) tickCache[bar].classList.add('on');
          lastBar = bar;
        }
      }
      if (barProgEl) {
        const tot = (TB.loopBars || 32) * 4;
        const frac = clock < 0 || tot <= 0 ? 0 : (((clock % tot) + tot) % tot) / tot;
        barProgEl.style.transform = `scaleX(${frac.toFixed(4)})`;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ---- Custom Pack Creator Modal (Saved Idea) & Board Hardware Diagnostics Modal (#20) ----
  function openCustomPackModal(existing, onSaved) {
    document.getElementById('om-cpack-modal')?.remove();
    const BUILTIN_ICONS = ['om_custom', 'cp_star', 'cp_bolt', 'cp_crown', 'cp_flame', 'cp_vinyl', 'cp_skull', 'cp_diamond', 'cp_wave'];
    const officialIcons = ((decksCache && decksCache.decks) || []).filter(d => d.kind !== 'Custom').map(d => d.icon);
    const allIcons = [...new Set([...BUILTIN_ICONS, ...officialIcons])];
    let name = (existing && existing.name) || '';
    let icon = (existing && existing.icon) || 'cp_star';

    const el = document.createElement('div');
    el.id = 'om-cpack-modal';
    el.style.cssText = 'position:fixed;inset:0;z-index:9700;background:rgba(4,5,10,.88);display:flex;align-items:center;justify-content:center;padding:16px;font-family:var(--o-avenir,sans-serif);color:#fff';
    const draw = () => {
      const mk = packMaskCss(icon);
      el.innerHTML = `<div style="width:min(680px,95vw);max-height:90vh;background:#0e0f18;border:2px solid #00E5FF88;border-radius:18px;padding:18px;display:flex;flex-direction:column;gap:14px;overflow:hidden;box-shadow:0 24px 64px #000">
        <div style="display:flex;align-items:center;justify-content:space-between">
          <b style="font-size:17px;letter-spacing:.14em">${existing ? 'EDIT CUSTOM PACK' : 'CREATE CUSTOM PACK'}</b>
          <button id="cp-x" style="width:36px;height:36px;border-radius:50%;border:0;background:#fff;color:#000;font:900 18px/1 inherit;cursor:pointer">✕</button>
        </div>
        <div style="display:flex;gap:16px;align-items:center">
          <div style="position:relative;width:88px;height:128px;flex:none;border-radius:6px;background:linear-gradient(135deg,#EB0C6D 0%,#FFF100 34%,#50B048 67%,#00BFF3 100%);box-shadow:inset 0 0 0 3px rgba(255,255,255,.28)">
            <i style="position:absolute;left:50%;top:50%;width:72px;height:72px;margin:-36px 0 0 -36px;background:#0a0a0e;-webkit-mask:${mk} center/contain no-repeat;mask:${mk} center/contain no-repeat"></i>
          </div>
          <div style="flex:1;display:flex;flex-direction:column;gap:8px">
            <label style="font:800 11px/1 inherit;letter-spacing:.12em;color:#9aa4c2">PACK NAME</label>
            <input id="cp-name" type="text" maxlength="36" placeholder="e.g. Favorite Bangers, Anime, Synthwave" value="${esc(name)}" style="padding:11px 14px;border-radius:10px;border:1.5px solid #ffffff30;background:#07080e;color:#fff;font:800 15px/1.2 inherit;outline:none">
            <div style="font:600 11.5px/1.4 inherit;color:#98a0b8">Assign remapped cards to this pack in <b>Settings → Card Remapper</b>.</div>
          </div>
        </div>
        <label style="font:800 11px/1 inherit;letter-spacing:.12em;color:#9aa4c2">PICK PACK ICON</label>
        <div id="cp-icons" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(56px,1fr));gap:8px;overflow-y:auto;max-height:240px;padding:4px">${allIcons.map(ic => {
          const imk = packMaskCss(ic);
          return `<div data-cpic="${esc(ic)}" style="height:56px;border-radius:10px;border:2px solid ${ic === icon ? '#00E5FF' : '#ffffff20'};background:${ic === icon ? 'linear-gradient(135deg,#EB0C6D,#FFF100,#50B048,#00BFF3)' : '#171926'};display:grid;place-items:center;cursor:pointer">
            <i style="width:36px;height:36px;background:${ic === icon ? '#09090d' : '#fff'};-webkit-mask:${imk} center/contain no-repeat;mask:${imk} center/contain no-repeat"></i></div>`;
        }).join('')}</div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:4px">
          ${existing ? `<button id="cp-del" style="margin-right:auto;padding:10px 16px;border-radius:999px;border:1.5px solid #ff4b6b;background:rgba(255,75,107,.15);color:#ff8097;font:800 12px/1 inherit;letter-spacing:.1em;cursor:pointer">DELETE PACK</button>` : ''}
          <button id="cp-save" style="padding:11px 24px;border-radius:999px;border:0;background:#00E5FF;color:#06070c;font:900 13px/1 inherit;letter-spacing:.12em;cursor:pointer">SAVE PACK</button>
        </div>
      </div>`;
      el.querySelector('#cp-x').onclick = () => el.remove();
      el.querySelector('#cp-name').oninput = ev => { name = ev.target.value; };
      el.querySelector('#cp-icons').onclick = ev => {
        const hit = ev.target.closest('[data-cpic]'); if (!hit) return;
        icon = hit.dataset.cpic; haptic('tick'); draw();
      };
      const delBtn = el.querySelector('#cp-del');
      if (delBtn) delBtn.onclick = () => {
        post('/api/custompacks/delete', { id: existing.id }).then(() => {
          decksCache = null; decksAt = 0; el.remove();
          showToast('CUSTOM PACK DELETED');
          if (onSaved) onSaved(null);
          window.OrigUI.render(lastState);
        });
      };
      el.querySelector('#cp-save').onclick = () => {
        const clean = name.trim() || 'My Pack';
        post('/api/custompacks/save', { id: existing ? existing.id : null, name: clean, icon }).then(r => r.json()).then(d => {
          decksCache = null; decksAt = 0; el.remove();
          showToast(`SAVED PACK "${clean.toUpperCase()}"`);
          if (onSaved) onSaved(d.pack || null);
          window.OrigUI.render(lastState);
        });
      };
    };
    el.onclick = ev => { if (ev.target === el) el.remove(); };
    document.body.appendChild(el);
    draw();
  }

  function openBoardDiagnosticsModal() {
    document.getElementById('om-bdiag-modal')?.remove();
    const el = document.createElement('div');
    el.id = 'om-bdiag-modal';
    el.style.cssText = 'position:fixed;inset:0;z-index:9700;background:rgba(4,5,10,.9);display:flex;align-items:center;justify-content:center;padding:16px;font-family:var(--o-avenir,sans-serif);color:#fff';
    let timer = null;
    const close = () => { clearInterval(timer); el.remove(); };
    const render = d => {
      const b1 = (d && d.board1) || {}, b2 = (d && d.board2) || {};
      const dim = d ? (d.ledDimmer ?? 1) : 1;
      const hist = Array.isArray(b1.batteryHistory) ? b1.batteryHistory : [];
      const spark = hist.length >= 2
        ? `<svg viewBox="0 0 240 44" style="width:100%;height:44px;background:#080a12;border-radius:8px;border:1px solid #ffffff16"><polyline fill="none" stroke="#39FF9E" stroke-width="2.5" points="${hist.map((p, i) => `${(i / (hist.length - 1) * 232 + 4).toFixed(1)},${(40 - (Math.max(0, Math.min(100, p.pct)) / 100) * 34).toFixed(1)}`).join(' ')}"/></svg>`
        : `<div style="font-size:11px;color:#8892ad;padding:8px;background:#080a12;border-radius:8px">Battery telemetry graph populates as readings arrive…</div>`;
      el.innerHTML = `<div style="width:min(760px,96vw);max-height:90vh;background:#0d0e17;border:2px solid #00E5FF66;border-radius:18px;padding:18px;display:flex;flex-direction:column;gap:14px;overflow-y:auto;box-shadow:0 24px 64px #000">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
          <div><b style="font-size:18px;letter-spacing:.14em">DROPMIX BOARD DIAGNOSTICS</b><div style="font-size:11px;letter-spacing:.12em;color:#8cf4ff">${esc((b1.state || 'OFF').toUpperCase())}${b1.name ? ` · ${esc(b1.name)}` : ''}${b1.address ? ` · ${esc(b1.address)}` : ''}</div></div>
          <button id="bdg-x" style="width:36px;height:36px;border-radius:50%;border:0;background:#fff;color:#000;font:900 18px/1 inherit;cursor:pointer">✕</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px">
          <div style="background:#141624;border:1px solid #ffffff1c;border-radius:12px;padding:10px"><div style="font-size:10px;color:#909ab6;letter-spacing:.12em">BATTERY</div><b style="font-size:22px;color:${b1.critical ? '#ff4466' : b1.low ? '#FFF100' : '#39FF9E'}">${b1.battery >= 0 ? b1.battery + '%' : '—'}</b><div style="font-size:10.5px;color:#9aa4c2">${b1.voltageEst ? `~${b1.voltageEst}V (4×AA)` : 'Waiting…'}</div></div>
          <div style="background:#141624;border:1px solid #ffffff1c;border-radius:12px;padding:10px"><div style="font-size:10px;color:#909ab6;letter-spacing:.12em">BLE SIGNAL</div><b style="font-size:22px;color:#00E5FF">${b1.rssi ? b1.rssi + ' dBm' : '—'}</b><div style="font-size:10.5px;color:#9aa4c2">${b1.rssi ? (b1.rssi > -65 ? 'EXCELLENT' : b1.rssi > -80 ? 'GOOD' : 'WEAK') : 'Not connected'}</div></div>
          <div style="background:#141624;border:1px solid #ffffff1c;border-radius:12px;padding:10px"><div style="font-size:10px;color:#909ab6;letter-spacing:.12em">FIRMWARE</div><b style="font-size:18px">${esc(b1.firmware || '—')}</b><div style="font-size:10.5px;color:#9aa4c2">Board #1</div></div>
          ${b2.enabled ? `<div style="background:#141624;border:1px solid #39FF9E44;border-radius:12px;padding:10px"><div style="font-size:10px;color:#39FF9E;letter-spacing:.12em">BOARD #2 (DUAL)</div><b style="font-size:18px">${b2.connected ? (b2.battery >= 0 ? b2.battery + '%' : 'LIVE') : esc((b2.state || 'SCAN').toUpperCase())}</b><div style="font-size:10.5px;color:#9aa4c2">${esc(b2.name || 'Scanning 2nd board…')}</div></div>` : ''}
        </div>
        ${spark}
        <div>
          <div style="font:800 11px/1 inherit;letter-spacing:.14em;color:#9aa4c2;margin-bottom:8px">5-SLOT NFC ANTENNA HEALTH MONITOR</div>
          <div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px">${(b1.slots || [1, 2, 3, 4, 5].map(s => ({ slot: s, stackCount: 0, reads: 0 }))).map(sl => `<div style="background:#141624;border:1.5px solid ${sl.stackCount ? '#39FF9E88' : '#ffffff1c'};border-radius:11px;padding:9px 7px;text-align:center">
            <div style="font:900 11px/1 inherit;color:${sl.stackCount ? '#39FF9E' : '#8892ad'}">SLOT ${sl.slot}</div>
            <div style="font:800 15px/1.3 inherit;margin-top:4px">${sl.stackCount} CARD${sl.stackCount === 1 ? '' : 'S'}</div>
            <div style="font:600 10px/1.2 inherit;color:#cfd6ec;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(sl.topName || 'Empty')}</div>
            <div style="font:700 9.5px/1.2 inherit;color:#7f8aa8;margin-top:4px">${sl.reads} reads${sl.topCti ? ` · CTI ${sl.topCti}` : ''}</div>
          </div>`).join('')}</div>
        </div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;justify-content:space-between;padding-top:4px;border-top:1px solid #ffffff1a">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span style="font:800 11px/1 inherit;letter-spacing:.12em;color:#9aa4c2">LED BATTERY DIMMER:</span>
            ${[[1, '100%'], [0.5, '50% ECO'], [0.25, '25% DIM'], [0, 'OFF']].map(([v, lbl]) => `<button data-dim="${v}" style="padding:7px 12px;border-radius:999px;border:1.5px solid ${Math.abs(dim - v) < 0.05 ? '#00E5FF' : '#ffffff2c'};background:${Math.abs(dim - v) < 0.05 ? '#00E5FF' : '#181a28'};color:${Math.abs(dim - v) < 0.05 ? '#06070c' : '#fff'};font:800 11px/1 inherit;cursor:pointer">${lbl}</button>`).join('')}
          </div>
          <button id="bdg-wake" style="padding:9px 16px;border-radius:999px;border:0;background:#39FF9E;color:#06070c;font:900 11.5px/1 inherit;letter-spacing:.1em;cursor:pointer">⚡ WAKE / RECONNECT</button>
        </div>
      </div>`;
      el.querySelector('#bdg-x').onclick = close;
      el.querySelector('#bdg-wake').onclick = () => { haptic('tap'); post('/api/board/wake', {}).then(() => showToast('SCANNING FOR DROPMIX BOARD…')); };
      el.querySelectorAll('[data-dim]').forEach(btn => {
        btn.onclick = () => {
          const lv = parseFloat(btn.dataset.dim);
          haptic('tick');
          post('/api/board/dimmer', { offset: lv }).then(() => {
            if (settingsCache) settingsCache.boardLedDimmer = lv;
            showToast(`BOARD LEDS: ${Math.round(lv * 100)}%`);
            load();
          });
        };
      });
    };
    const load = () => fetch('/api/board/diagnostics').then(r => r.json()).then(render).catch(() => {});
    el.onclick = ev => { if (ev.target === el) close(); };
    document.body.appendChild(el);
    load();
    timer = setInterval(load, 1500);
  }

  // ---- Local On-Screen Game Hand Dock (Clash/Versus, Party, Puzzle, Overdrive, Showdown) ----
  let lpState = null, lpVer = -1, lpSelCid = null, lpCollapsed = false, lpClearMode = false, lpFetching = false;
  const LP_SLOT_LEGAL = { Lead: [0], Loop: [0, 1, 2], Beat: [2, 3, 4], Bass: [4], Wild: [0, 1, 2, 3, 4], Fx: [0, 1, 2, 3, 4] };
  const LP_SLOT_COL = ['#FFF100', '#EB0C6D', '#B266FF', '#00BFF3', '#50B048'];
  function ensureLocalPlayStyle() {
    if (document.getElementById('lp-style')) return;
    const s = document.createElement('style'); s.id = 'lp-style';
    s.textContent = `
      #om-lp-dock{position:fixed;left:50%;bottom:max(8px,env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:8800;
        width:min(980px,96vw);background:rgba(10,10,16,.93);border:1.5px solid var(--lp-ac,#00E5FF);border-radius:18px;
        box-shadow:0 12px 44px rgba(0,0,0,.85),0 0 24px -6px var(--lp-ac,#00E5FF);padding:8px 10px 10px;box-sizing:border-box;
        font-family:var(--o-avenir,system-ui,sans-serif);color:#fff;backdrop-filter:blur(12px);user-select:none;-webkit-user-select:none}
      #om-lp-dock.min{width:auto;padding:7px 14px;border-radius:999px;cursor:pointer}
      #om-lp-dock .lp-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:7px}
      #om-lp-dock .lp-lbl{font:900 11px/1 inherit;letter-spacing:.14em;color:var(--lp-ac,#00E5FF);text-transform:uppercase;margin-right:auto;white-space:nowrap}
      #om-lp-dock .lp-slots{display:flex;align-items:center;gap:5px}
      #om-lp-dock .lp-sl{min-width:34px;height:30px;padding:0 8px;border-radius:8px;border:1.5px solid var(--sc,#fff);background:rgba(255,255,255,.07);
        color:#fff;font:900 12px/1 inherit;cursor:pointer;transition:transform .1s,opacity .15s,background .15s}
      #om-lp-dock .lp-sl.lit{background:var(--sc,#fff);color:#06060a;box-shadow:0 0 14px var(--sc,#fff)}
      #om-lp-dock .lp-sl.dim{opacity:.24;pointer-events:none}
      #om-lp-dock .lp-sl:active{transform:scale(.92)}
      #om-lp-dock .lp-act{height:30px;padding:0 11px;border-radius:999px;border:1.5px solid rgba(255,255,255,.32);background:rgba(255,255,255,.1);
        color:#fff;font:800 10.5px/1 inherit;letter-spacing:.1em;cursor:pointer;white-space:nowrap}
      #om-lp-dock .lp-act.dm{background:linear-gradient(135deg,#EB0C6D,#FFF100 45%,#00BFF3);color:#06060a;border-color:#fff;font-weight:900}
      #om-lp-dock .lp-act.on{background:#ff3b5c;border-color:#ff3b5c;color:#fff}
      #om-lp-dock .lp-act:active{transform:scale(.93)}
      #om-lp-dock .lp-cards{display:flex;gap:8px;overflow-x:auto;padding-bottom:2px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
      #om-lp-dock .lp-cards::-webkit-scrollbar{display:none}
      #om-lp-dock .lp-c{flex:none;width:96px;background:#141420;border:2px solid #ffffff22;border-radius:11px;overflow:hidden;cursor:pointer;
        transition:transform .14s,border-color .14s,box-shadow .14s}
      #om-lp-dock .lp-c.sel{border-color:#fff;transform:translateY(-5px);box-shadow:0 8px 20px var(--cc,#fff6)}
      #om-lp-dock .lp-c .im{position:relative;width:100%;height:72px;background:#000}
      #om-lp-dock .lp-c .im img{width:100%;height:100%;object-fit:cover;display:block}
      #om-lp-dock .lp-c .tag{position:absolute;top:4px;right:4px;padding:2px 5px;border-radius:5px;background:rgba(0,0,0,.82);
        font:900 9px/1 inherit;color:var(--cc,#fff);letter-spacing:.06em}
      #om-lp-dock .lp-c .br{height:4px;background:var(--cb,#fff)}
      #om-lp-dock .lp-c .tx{padding:4px 5px 5px}
      #om-lp-dock .lp-c b{display:block;font:800 10px/1.15 inherit;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-lp-dock .lp-c span{display:block;font:600 9px/1.15 inherit;color:#a0a4b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-lp-search{position:fixed;inset:0;z-index:9300;background:rgba(4,5,10,.9);display:flex;align-items:center;justify-content:center;padding:18px}
      #om-lp-search .lps-box{width:min(760px,94vw);max-height:82vh;background:#10101a;border:2px solid #00E5FF;border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:12px;color:#fff;font-family:var(--o-avenir,sans-serif)}
      #om-lp-search .lps-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:10px;overflow-y:auto}
      #om-lp-search .lps-card{background:#181826;border:1.5px solid #ffffff28;border-radius:10px;overflow:hidden;cursor:pointer;text-align:left}
      #om-lp-search .lps-card img{width:100%;aspect-ratio:1;object-fit:cover;display:block}
      #om-lp-search .lps-card b{display:block;padding:5px 6px 6px;font:800 11px/1.2 inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      @media (max-width:600px){
        #om-lp-dock .lp-c{width:82px}
        #om-lp-dock .lp-c .im{height:60px}
      }
    `;
    document.head.appendChild(s);
  }
  function renderLocalPlayDock() {
    const m = (lastState && lastState.mode) || {};
    const liveMode = !window.__menu && ['clash', 'party', 'lanes', 'overdrive', 'showdown'].includes(m.id)
      && m.phase !== 'lobby' && m.phase !== 'over'
      && !(m.id === 'showdown' && (m.phase === 'vote' || m.phase === 'reveal' || m.phase === 'matchup' || m.phase === 'switchdeck'));
    let dock = document.getElementById('om-lp-dock');
    let srch = document.getElementById('om-lp-search');
    if (!liveMode || !lpState || !lpState.active) {
      if (dock) dock.remove();
      if (srch) srch.remove();
      lpSelCid = null; lpClearMode = false;
      return;
    }
    ensureLocalPlayStyle();
    const hand = Array.isArray(lpState.hand) ? lpState.hand : [];
    if (lpSelCid && !hand.some(c => c.cid === lpSelCid)) lpSelCid = null;
    const selCard = hand.find(c => c.cid === lpSelCid) || null;
    const legal = selCard ? (LP_SLOT_LEGAL[selCard.type] || [0, 1, 2, 3, 4]) : null;
    const ac = lpState.accent || '#00E5FF';

    if (!dock) {
      dock = document.createElement('div'); dock.id = 'om-lp-dock';
      document.body.appendChild(dock);
      dock.onclick = async ev => {
        const minHit = ev.target.closest('#om-lp-dock.min');
        if (minHit) { lpCollapsed = false; haptic('tap'); renderLocalPlayDock(); return; }
        const btn = ev.target.closest('[data-lpa]');
        if (btn) {
          const act = btn.dataset.lpa;
          haptic('tap');
          if (act === 'hide') { lpCollapsed = true; lpClearMode = false; renderLocalPlayDock(); return; }
          if (act === 'clearmode') { lpClearMode = !lpClearMode; lpSelCid = null; renderLocalPlayDock(); return; }
          if (act === 'draw') {
            const r = await fetch('/api/local/draw', { method: 'POST' }).then(x => x.json()).catch(() => ({}));
            if (r.error) showToast(r.error); else fetchLocalPlayState(true);
            return;
          }
          if (act === 'dm') {
            uiSfx('button_select');
            const r = await fetch('/api/local/button', { method: 'POST' }).then(x => x.json()).catch(() => ({}));
            if (r.error) showToast(r.error); else fetchLocalPlayState(true);
            return;
          }
          if (act === 'slot') {
            const pad = +btn.dataset.pad;
            if (lpClearMode) {
              lpClearMode = false;
              const r = await fetch('/api/local/clear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pad }) }).then(x => x.json()).catch(() => ({}));
              if (r.error) showToast(r.error); else fetchLocalPlayState(true);
              renderLocalPlayDock();
              return;
            }
            if (!lpSelCid) { showToast('TAP A CARD IN YOUR HAND FIRST'); return; }
            const cid = lpSelCid;
            lpSelCid = null;
            const r = await fetch('/api/local/play', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid, pad }) }).then(x => x.json()).catch(() => ({}));
            if (r.error) { showToast(r.error); lpSelCid = cid; }
            else { uiSfx('button_select'); fetchLocalPlayState(true); }
            renderLocalPlayDock();
            return;
          }
        }
        const cardEl = ev.target.closest('[data-lpcid]');
        if (cardEl) {
          const cid = cardEl.dataset.lpcid;
          haptic('tap');
          lpClearMode = false;
          if (lpSelCid === cid) {
            // Second tap on selected card: quick-play to first legal slot!
            const c = (lpState?.hand || []).find(x => x.cid === cid);
            const slots = c ? (LP_SLOT_LEGAL[c.type] || [0, 1, 2, 3, 4]) : [0];
            const pads = (lastState && lastState.pads) || [];
            const emptyPref = slots.find(s => !pads[s]?.top);
            const targetPad = emptyPref != null ? emptyPref : slots[0];
            lpSelCid = null;
            const r = await fetch('/api/local/play', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid, pad: targetPad }) }).then(x => x.json()).catch(() => ({}));
            if (r.error) { showToast(r.error); lpSelCid = cid; }
            else { uiSfx('button_select'); fetchLocalPlayState(true); }
          } else {
            lpSelCid = cid;
          }
          renderLocalPlayDock();
        }
      };
    }

    dock.style.setProperty('--lp-ac', ac);
    dock.classList.toggle('min', lpCollapsed);
    if (lpCollapsed) {
      dock.innerHTML = `<span class="lp-lbl" style="margin:0">🃏 ${esc(lpState.turnLabel || 'HAND')} (${hand.length}) · TAP TO OPEN</span>`;
    } else {
      const dmLbl = m.id === 'showdown' ? '🔒 LOCK MIX' : m.id === 'clash' ? '🎡 DROPMIX' : '⚡ DROPMIX';
      dock.innerHTML = `<div class="lp-bar">
          <span class="lp-lbl">${esc(lpState.turnLabel || 'YOUR HAND')}${lpClearMode ? ' · TAP SLOT TO CLEAR' : selCard ? ' · TAP SLOT (OR CARD AGAIN)' : ''}</span>
          <div class="lp-slots">${[0, 1, 2, 3, 4].map(i => {
            const ok = lpClearMode || !legal || legal.includes(i);
            const lit = lpClearMode || (!!legal && legal.includes(i));
            return `<button type="button" class="lp-sl${lit ? ' lit' : ''}${ok ? '' : ' dim'}" data-lpa="slot" data-pad="${i}" style="--sc:${LP_SLOT_COL[i]}">${i + 1}</button>`;
          }).join('')}</div>
          ${lpState.canButton ? `<button type="button" class="lp-act dm" data-lpa="dm">${dmLbl}</button>` : ''}
          ${lpState.canDraw ? `<button type="button" class="lp-act" data-lpa="draw">↻ DRAW</button>` : ''}
          ${lpState.canClear ? `<button type="button" class="lp-act${lpClearMode ? ' on' : ''}" data-lpa="clearmode">✕ CLEAR</button>` : ''}
          <button type="button" class="lp-act" data-lpa="hide">▾ HIDE</button>
        </div>
        <div class="lp-cards">${hand.length ? hand.map(c => {
          const col = DC_COLORS[c.type] || '#fff';
          const bar = c.type === 'Wild' ? DK_WILD_GRAD : col;
          const tag = c.type === 'Wild' ? 'WILD' : c.type === 'Fx' ? 'FX' : `L${c.power || 1}`;
          return `<div class="lp-c${lpSelCid === c.cid ? ' sel' : ''}" data-lpcid="${esc(c.cid)}" style="--cc:${col};--cb:${bar}">
            <div class="im"><img src="/art/${encodeURIComponent(c.image)}" alt=""><span class="tag">${tag}</span></div>
            <div class="br"></div>
            <div class="tx"><b>${esc(c.name)}</b><span>${esc(c.artist || c.type)}</span></div>
          </div>`;
        }).join('') : `<div style="font:700 12px/1.4 inherit;color:#9a9ab0;padding:12px 6px">NO CARDS IN HAND — PLAY ON BOARD OR TAP DROPMIX</div>`}</div>`;
    }

    // Clash FX_0041 "Search your deck" picker
    const sd = Array.isArray(lpState.searchDeck) && lpState.searchDeck.length ? lpState.searchDeck : null;
    if (sd) {
      if (!srch) { srch = document.createElement('div'); srch.id = 'om-lp-search'; document.body.appendChild(srch); }
      srch.innerHTML = `<div class="lps-box"><div style="font:900 15px/1 inherit;letter-spacing:.12em;color:#00E5FF">SEARCH YOUR DECK · PICK 1 CARD</div>
        <div class="lps-grid">${sd.map(c => `<div class="lps-card" data-lpscid="${esc(c.cid)}"><img src="/art/${encodeURIComponent(c.image)}" alt=""><b>${esc(c.name)}</b></div>`).join('')}</div></div>`;
      srch.onclick = async ev => {
        const hit = ev.target.closest('[data-lpscid]'); if (!hit) return;
        haptic('tap');
        await fetch('/api/local/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid: hit.dataset.lpscid, pad: 0 }) }).catch(() => {});
        fetchLocalPlayState(true);
      };
    } else if (srch) srch.remove();
  }
  function fetchLocalPlayState(force) {
    const m = (lastState && lastState.mode) || {};
    const liveMode = !window.__menu && ['clash', 'party', 'lanes', 'overdrive', 'showdown'].includes(m.id)
      && m.phase !== 'lobby' && m.phase !== 'over';
    if (!liveMode) { lpState = null; lpVer = -1; renderLocalPlayDock(); return; }
    const v = lastState?.version ?? 0;
    if (!force && v === lpVer) { renderLocalPlayDock(); return; }
    if (lpFetching && !force) return;
    lpVer = v; lpFetching = true;
    fetch('/api/local/state').then(r => r.json()).then(d => {
      lpFetching = false; lpState = d; renderLocalPlayDock();
    }).catch(() => { lpFetching = false; });
  }

  function drawPause() {
    let pz = document.getElementById('pz-layer');
    if (pauseOpen && !window.__menu && document.body.classList.contains('orig')) {
      if (!pz) { pz = document.createElement('div'); pz.id = 'pz-layer'; }
      if (stage.lastElementChild !== pz) stage.appendChild(pz);
      setHtml(pz, pauseHtml());
    } else if (pz) pz.remove();
  }
  // ---- #16 Board Connect / Disconnect Audio Chime & Haptic Cue ----
  let _chimeCtx = null, _prevB1Conn = null, _prevB2Conn = null;
  function playBoardChime(connected) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!_chimeCtx) _chimeCtx = new AC();
      if (_chimeCtx.state === 'suspended') _chimeCtx.resume().catch(() => {});
      const now = _chimeCtx.currentTime;
      const notes = connected ? [523.25, 659.25, 783.99, 987.77, 1174.66] : [392.0, 311.13, 261.63];
      notes.forEach((freq, idx) => {
        const osc = _chimeCtx.createOscillator();
        const gain = _chimeCtx.createGain();
        osc.type = connected ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * (connected ? 0.055 : 0.09));
        const t0 = now + idx * (connected ? 0.055 : 0.09);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(connected ? 0.16 : 0.14, t0 + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + (connected ? 0.36 : 0.28));
        osc.connect(gain); gain.connect(_chimeCtx.destination);
        osc.start(t0); osc.stop(t0 + 0.42);
      });
    } catch { }
  }
  function watchBoardConnectChimes(state) {
    const b1 = !!(state && state.board && state.board.state === 'connected');
    if (_prevB1Conn !== null && b1 !== _prevB1Conn) {
      playBoardChime(b1);
      haptic(b1 ? 'double' : 'error');
      showToast(b1 ? `⚡ BOARD CONNECTED${state.board.name ? ' · ' + state.board.name.toUpperCase() : ''}` : '⚠ DROPMIX BOARD DISCONNECTED');
    }
    _prevB1Conn = b1;
    const b2 = !!(settingsCache && settingsCache.board2Connected);
    if (_prevB2Conn !== null && b2 !== _prevB2Conn) {
      playBoardChime(b2);
      haptic(b2 ? 'double' : 'error');
      showToast(b2 ? '⚡ BOARD 2 CONNECTED' : '⚠ BOARD 2 DISCONNECTED');
    }
    _prevB2Conn = b2;
  }

  // ---- #1 Full Auto-Sync Profile Modal (PC <-> Pixel Fold <-> Note 10) ----
  function openAutoSyncProfileModal() {
    if (!document.getElementById('asp-style')) {
      const s = document.createElement('style'); s.id = 'asp-style';
      s.textContent = `#asp-layer{position:fixed;inset:0;z-index:9550;background:rgba(4,6,14,.86);backdrop-filter:blur(8px);display:grid;place-items:center;font-family:var(--o-avenir,sans-serif);color:#fff;padding:16px;box-sizing:border-box}
        #asp-layer .asp-box{width:min(580px,95vw);max-height:90vh;overflow-y:auto;background:#101322;border:2px solid #39FF9E55;border-radius:22px;padding:20px 22px;box-sizing:border-box;display:flex;flex-direction:column;gap:13px;box-shadow:0 24px 68px #000e}
        #asp-layer .asp-hd{display:flex;align-items:center;gap:10px}
        #asp-layer .asp-hd b{font-size:17px;letter-spacing:.14em;flex:1}
        #asp-layer .asp-sub{font-size:12px;color:#9ea8c4;line-height:1.4}
        #asp-layer .asp-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border-radius:14px;background:#161a2d;border:1px solid #ffffff1c}
        #asp-layer .asp-chips{display:flex;flex-wrap:wrap;gap:6px}
        #asp-layer .asp-chips span{padding:5px 10px;border-radius:99px;background:#ffffff10;border:1px solid #ffffff20;font:800 10px/1 inherit;letter-spacing:.09em;color:#d6e4ff}
        #asp-layer .asp-peers{display:flex;flex-direction:column;gap:7px}
        #asp-layer .asp-peer{display:flex;align-items:center;justify-content:space-between;padding:9px 12px;border-radius:12px;background:#12241d;border:1px solid #39FF9E44;font:800 11.5px/1 inherit;letter-spacing:.08em}
        #asp-layer .asp-btn{padding:11px 18px;border-radius:99px;border:1px solid #ffffff30;background:#1d2236;color:#fff;font:900 11.5px/1 inherit;letter-spacing:.11em;cursor:pointer}
        #asp-layer .asp-btn.pri{background:#39FF9E;color:#05140d;border-color:#39FF9E}
        #asp-layer .asp-in{flex:1;padding:10px 12px;border-radius:10px;border:1px solid #ffffff2a;background:#0b0d16;color:#fff;font:700 12px/1 inherit}`;
      document.head.appendChild(s);
    }
    let el = document.getElementById('asp-layer');
    if (!el) { el = document.createElement('div'); el.id = 'asp-layer'; document.body.appendChild(el); }
    const renderAsp = (statusMsg = '') => {
      const st = settingsCache || {};
      const on = st.autoSyncProfile !== false;
      const peers = st.syncPeers || [];
      const lastTxt = st.lastProfileSyncSummary || (st.lastProfileSyncUtc ? 'Synced recently' : 'Waiting for another device on Wi-Fi');
      el.innerHTML = `<div class="asp-box">
        <div class="asp-hd"><b>☁️ FULL AUTO-SYNC PROFILE</b><button class="asp-btn" id="asp-x">✕</button></div>
        <div class="asp-sub">Automatically keeps your entire OpenMix profile identical across Windows PC, Pixel Fold, and Galaxy Note 10 over local Wi-Fi.</div>
        <div class="asp-chips"><span>CUSTOM PACKS</span><span>REMAPPED CARDS + AUDIO/ART</span><span>SAVED MIXES</span><span>ACTIVE DECKS</span><span>SETTINGS</span></div>
        <div class="asp-row">
          <div><div style="font:900 12.5px/1.2 inherit;letter-spacing:.1em">AUTO-SYNC OVER WI-FI</div><div style="font-size:11px;color:#93a0be;margin-top:3px">${esc(lastTxt)}</div></div>
          <button class="asp-btn${on ? ' pri' : ''}" id="asp-tog">${on ? 'ON ✓' : 'OFF'}</button>
        </div>
        <div class="asp-peers">
          <div style="font:800 10.5px/1 inherit;letter-spacing:.14em;color:#8fa0c2">DEVICES ONLINE ON WI-FI (${peers.length})</div>
          ${peers.length ? peers.map(p => `<div class="asp-peer"><span>${p.isDesktop ? '🖥️' : '📱'} ${esc(String(p.name || 'OpenMix Device').toUpperCase())}</span><span style="color:#8FFFC8;font-size:10px">READY ✓</span></div>`).join('')
            : `<div style="font-size:11.5px;color:#8892ad;padding:8px 10px;background:#141726;border-radius:10px">Open OpenMix on another phone or PC on the same Wi-Fi, or enter its IP below.</div>`}
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <input class="asp-in" id="asp-ip" placeholder="Optional manual IP (e.g. 192.168.1.24)">
          <button class="asp-btn pri" id="asp-now">🔄 SYNC NOW</button>
        </div>
        ${statusMsg ? `<div style="font:800 11.5px/1.35 inherit;color:#8CF4FF;text-align:center">${esc(statusMsg)}</div>` : ''}
      </div>`;
      el.querySelector('#asp-x').onclick = () => { haptic('tap'); el.remove(); };
      el.onclick = ev => { if (ev.target === el) el.remove(); };
      el.querySelector('#asp-tog').onclick = () => {
        haptic('heavy');
        const next = !on;
        if (settingsCache) settingsCache.autoSyncProfile = next;
        post('/api/settings', { autoSyncProfile: next }).then(r => r.json()).then(d => { settingsCache = d; renderAsp(next ? 'Auto-Sync enabled!' : 'Auto-Sync paused'); window.OrigUI.render(lastState); });
      };
      el.querySelector('#asp-now').onclick = () => {
        haptic('heavy');
        const ip = (el.querySelector('#asp-ip')?.value || '').trim();
        renderAsp('Syncing Custom Packs, Remaps, Mixes & Settings…');
        post('/api/profile/sync', ip ? { peerUrl: ip } : {}).then(r => r.json()).then(res => {
          if (res && res.ok) {
            mixesCache = null; decksCache = null;
            fetch('/api/settings').then(r => r.json()).then(d => { settingsCache = d; renderAsp(`✓ ${res.summary || 'Synced!'} (+${res.packsMerged || 0} packs, +${res.remapsMerged || 0} remaps, +${res.mixesMerged || 0} mixes, ${res.filesDownloaded || 0}↓/${res.filesUploaded || 0}↑ files)`); window.OrigUI.render(lastState); });
          } else {
            renderAsp(res?.error || 'No other OpenMix device found on Wi-Fi.');
          }
        }).catch(() => renderAsp('Sync request failed.'));
      };
    };
    fetch('/api/settings').then(r => r.json()).then(d => { settingsCache = d; renderAsp(); }).catch(() => renderAsp());
  }

  // ---- #17 Folded Cover-Screen "Pocket Controller" Layout (Pixel Fold) ----
  let pkTarget = 'local'; // 'local' | 'pc'
  let pkIdx = 0;
  let pkPcState = null;
  let pkTimer = null;
  function closePocketController(markDismissed = true) {
    if (markDismissed) window.__pkDismissed = true;
    if (pkTimer) { clearInterval(pkTimer); pkTimer = null; }
    const ex = document.getElementById('pk-layer');
    if (ex) ex.remove();
  }
  function openPocketController() {
    if (pkTimer) { clearInterval(pkTimer); pkTimer = null; }
    if (!document.getElementById('pk-style')) {
      const s = document.createElement('style'); s.id = 'pk-style';
      s.textContent = `#pk-layer{position:fixed;inset:0;z-index:9400;background:#05060c;color:#fff;font-family:var(--o-avenir,sans-serif);display:flex;flex-direction:column;padding:12px 14px 16px;box-sizing:border-box;gap:10px;user-select:none;touch-action:pan-y}
        #pk-layer .pk-top{display:flex;align-items:center;gap:8px}
        #pk-layer .pk-pill{padding:7px 12px;border-radius:99px;border:1.5px solid #ffffff28;background:#121524;color:#d6e4ff;font:900 10.5px/1 inherit;letter-spacing:.11em;cursor:pointer}
        #pk-layer .pk-pill.on{border-color:#00E5FF;background:#00E5FF22;color:#8CF4FF}
        #pk-layer .pk-pill.exp{margin-left:auto;border-color:#FFF10066;color:#FFF799}
        #pk-layer .pk-hero{flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;position:relative}
        #pk-layer .pk-art{width:min(68vw,250px);aspect-ratio:1;border-radius:20px;overflow:hidden;border:3px solid var(--pkc,#00E5FF);box-shadow:0 16px 46px #000d,0 0 28px var(--pkc,#00E5FF55);background:#0c0e18;position:relative}
        #pk-layer .pk-art img{width:100%;height:100%;object-fit:cover;display:block}
        #pk-layer .pk-meta{text-align:center;max-width:92vw}
        #pk-layer .pk-meta b{display:block;font-size:17px;letter-spacing:.08em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        #pk-layer .pk-meta span{display:block;font-size:12px;color:#9ea8c4;letter-spacing:.09em;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        #pk-layer .pk-slots{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;width:100%}
        #pk-layer .pk-sl{padding:8px 4px;border-radius:12px;background:#121524;border:2px solid var(--sc,#ffffff22);text-align:center;font:900 10px/1.1 inherit;letter-spacing:.06em;cursor:pointer;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
        #pk-layer .pk-sl.cur{background:#1b2238;box-shadow:0 0 14px var(--sc,#00E5FF55)}
        #pk-layer .pk-sl.muted{opacity:.38;text-decoration:line-through}
        #pk-layer .pk-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;width:100%}
        #pk-layer .pk-btn{padding:15px 8px;border-radius:16px;border:1.5px solid #ffffff24;background:#14182a;color:#fff;font:900 12px/1.1 inherit;letter-spacing:.1em;cursor:pointer;text-align:center}
        #pk-layer .pk-btn:active{transform:scale(.95)}
        #pk-layer .pk-btn.dm{background:linear-gradient(135deg,#EB0C6D,#FFF100,#00BFF3);color:#060812;border:0;font-weight:900}
        #pk-layer .pk-btn.on{border-color:#39FF9E;background:#102920;color:#8FFFC8}`;
      document.head.appendChild(s);
    }
    let el = document.getElementById('pk-layer');
    if (!el) { el = document.createElement('div'); el.id = 'pk-layer'; document.body.appendChild(el); }
    const pcAvail = !!(settingsCache && settingsCache.pcConnected);
    if (!pcAvail) pkTarget = 'local';

    const pkPost = (path, body) => {
      if (pkTarget === 'pc') return post('/api/pc/' + path.replace(/^\/?api\//, ''), body);
      return post(path, body);
    };
    const renderPk = () => {
      const box = document.getElementById('pk-layer');
      if (!box) return;
      const st = (pkTarget === 'pc' && pkPcState) ? pkPcState : (lastState || {});
      const pads = st.pads || [];
      const active = pads.map((p, i) => p && p.top ? { i, c: p.top } : null).filter(Boolean);
      if (pkIdx >= active.length) pkIdx = 0;
      const cur = active[pkIdx] || null;
      const mx = st.mix || {};
      const vols = mx.volumes || [];
      const bpm = Math.round(mx.tempo || 120);
      const keyTxt = mx.key ? `${mx.key.replace('♭', 'b')} ${mx.minor ? 'MIN' : 'MAJ'}` : '';
      const paused = !!st.paused;
      const adjOn = pkTarget === 'local' && !!(window.OMAutoDj && window.OMAutoDj.isEnabled && window.OMAutoDj.isEnabled());
      const artSrc = cur && cur.c.image ? (pkTarget === 'pc' ? `/api/pc/art/${encodeURIComponent(cur.c.image)}` : `/art/${encodeURIComponent(cur.c.image)}`) : '/ui/sys_card_back';
      const cCol = cur ? (COL[cur.c.type] || '#00E5FF') : '#00E5FF';
      box.innerHTML = `
        <div class="pk-top">
          ${(settingsCache && settingsCache.pcConnected) ? `<button class="pk-pill${pkTarget === 'local' ? ' on' : ''}" data-pk="tgt-local">📱 PHONE</button><button class="pk-pill${pkTarget === 'pc' ? ' on' : ''}" data-pk="tgt-pc">🖥️ PC</button>` : `<span class="pk-pill on">📱 POCKET</span>`}
          <span class="pk-pill">${bpm} BPM${keyTxt ? ' · ' + esc(keyTxt) : ''}</span>
          <button class="pk-pill exp" data-pk="full">⤢ FULL</button>
        </div>
        <div class="pk-hero" id="pk-swipe">
          <div class="pk-art" style="--pkc:${cCol}"><img src="${artSrc}" alt=""></div>
          <div class="pk-meta">
            <b>${cur ? esc(cur.c.name).toUpperCase() : 'NO CARDS ON BOARD'}</b>
            <span>${cur ? `${esc(cur.c.artist).toUpperCase()} · SLOT ${cur.i + 1}` : 'TAP NEXT OR AUTO-DJ TO START MIXING'}</span>
          </div>
        </div>
        <div class="pk-slots">
          ${[0, 1, 2, 3, 4].map(i => {
            const c = pads[i]?.top;
            const muted = c && (vols[i] ?? 0.683) < 0.04;
            const col = c ? (COL[c.type] || GLOW[i][0]) : '#ffffff22';
            const isCur = cur && cur.i === i;
            return `<button class="pk-sl${isCur ? ' cur' : ''}${muted ? ' muted' : ''}" data-pk="mute" data-i="${i}" style="--sc:${col}">${c ? `S${i + 1}` : '—'}</button>`;
          }).join('')}
        </div>
        <div class="pk-grid">
          <button class="pk-btn" data-pk="swap">⏮ SWAP</button>
          <button class="pk-btn${!paused ? ' on' : ''}" data-pk="play">${paused ? '▶ PLAY' : '⏸ PAUSE'}</button>
          <button class="pk-btn" data-pk="next">⏭ NEXT</button>
          <button class="pk-btn dm" data-pk="dm">⚡ DROPMIX</button>
          <button class="pk-btn${adjOn ? ' on' : ''}" data-pk="adj">🎧 AUTO-DJ</button>
          <button class="pk-btn" data-pk="save">+ SAVE</button>
        </div>`;
      // Horizontal swipe on hero art cycles active cards
      const sw = box.querySelector('#pk-swipe');
      let sx = 0;
      if (sw) {
        sw.ontouchstart = e => { sx = e.touches[0].clientX; };
        sw.ontouchend = e => {
          const dx = e.changedTouches[0].clientX - sx;
          if (Math.abs(dx) > 36 && active.length > 1) {
            pkIdx = (pkIdx + (dx < 0 ? 1 : -1) + active.length) % active.length;
            haptic('tick'); renderPk();
          }
        };
      }
      box.querySelectorAll('[data-pk]').forEach(btn => {
        btn.onclick = () => {
          const act = btn.dataset.pk;
          haptic(act === 'dm' ? 'heavy' : 'tap');
          if (act === 'full') { closePocketController(true); return; }
          if (act === 'tgt-local') { pkTarget = 'local'; renderPk(); return; }
          if (act === 'tgt-pc') { pkTarget = 'pc'; pollPc(); renderPk(); return; }
          if (act === 'play') pkPost('/api/pause', { on: !paused }).catch(() => {});
          else if (act === 'dm') pkPost('/api/button', {}).catch(() => {});
          else if (act === 'swap') {
            if (pkTarget === 'local' && window.OMAutoDj && window.OMAutoDj.isEnabled && window.OMAutoDj.isEnabled())
              post('/api/autodj/swap', {}).catch(() => {});
            else pkPost('/api/studio', { action: 'transition' }).catch(() => {});
          }
          else if (act === 'next') {
            if (pkTarget === 'local' && window.OMAutoDj && window.OMAutoDj.isEnabled && window.OMAutoDj.isEnabled())
              post('/api/autodj/next', {}).catch(() => {});
            else pkPost('/api/digital/surprise', {}).catch(() => {});
          }
          else if (act === 'adj') {
            if (pkTarget === 'local') {
              if (adjOn) post('/api/autodj/stop', {}).catch(() => {});
              else post('/api/autodj/start', {}).catch(() => {});
            } else {
              post('/api/pc/autodj/start', {}).catch(() => {});
            }
          }
          else if (act === 'save') {
            pkPost('/api/mixes/save', {}).then(() => showToast('MIX SAVED!')).catch(() => {});
          }
          else if (act === 'mute') {
            const idx = +btn.dataset.i;
            if (!pads[idx]?.top) return;
            const curMuted = (vols[idx] ?? 0.683) < 0.04;
            pkPost('/api/studio', { action: 'volume', slot: idx, value: curMuted ? 0.683 : 0 }).catch(() => {});
          }
        };
      });
    };
    const pollPc = () => {
      if (pkTarget === 'pc') fetch('/api/pc/state').then(r => r.json()).then(d => { pkPcState = d; renderPk(); }).catch(() => {});
      else renderPk();
    };
    window.__refreshPocket = renderPk;
    renderPk();
    pkTimer = setInterval(pollPc, 900);
  }

  window.OrigUI = {
    render(state) {
      watchBoardConnectChimes(state);
      if (window.__refreshPocket && document.getElementById('pk-layer')) window.__refreshPocket();
      locLoad();
      const r = this._render(state); drawPause();
      const n = (state.pads || []).filter(p => p.top).length;     // SnapshotManager.CanTakeSnapshot: minRequiredCards (imported)
      stage.querySelectorAll('.mx-save').forEach(b => b.classList.toggle('can', TB.snapshotMinCards != null && n >= TB.snapshotMinCards));
      if (document.body.classList.contains('orig')) { drawBoardUi(state); let hs = document.getElementById('hs-layer'); if (!hs) { hs = document.createElement('div'); hs.id = 'hs-layer'; } if (stage.lastElementChild !== hs) stage.appendChild(hs); setHtml(hs, scoresHtml(state.mode || {}) + textViewHtml() + badgePopHtml(state) + walkHtml(state) + cardContentFx(state)); walkFx(state); }
      if (window.__menu !== 'deckbuilder' && dbOpenSent) { dbOpenSent = false; post('/api/deckbuilder', { open: false }); }
      if (window.__menu !== 'claim' && clOpenSent) { clOpenSent = false; post('/api/collection/claim', { open: false }); }   // left the screen: cards play again   // left the checker: cards play again
      syncDigitalCardsUi();
      syncTabletopUi();
      fetchLocalPlayState(false);
      if (window.OMScreensaver) window.OMScreensaver.onState(state);
      const scrNow = window.__menu || '', midNow = (state.mode || {}).id || '';
      const cl = document.body.classList;
      cl.toggle('scr-collection', scrNow === 'decks');
      cl.toggle('scr-main', scrNow === 'main');
      cl.toggle('scr-modes', scrNow === 'modes');
      cl.toggle('scr-cards', scrNow === 'cards');
      cl.toggle('scr-mixes', scrNow === 'mixes');
      cl.toggle('scr-settings', scrNow === 'settings');
      cl.toggle('scr-free', !scrNow && midNow === 'freestyle');
      cl.toggle('studio-open', !scrNow && midNow === 'freestyle' && !!(state.mix && state.mix.studioOpen));
      if (pendingCam && !window.__menu && stage._mode) { const dir = pendingCam; pendingCam = null; triggerCam(dir); }
      return r;
    },
    _render(state) {
      const m = state.mode || {};
      // ownership gate: no card registered yet -> stay on Add to Collection (after the boot splash)
      if (state.gate && state.gate.needCards && !document.getElementById('boot') && window.__menu !== 'claim') { window.__menu = 'claim'; }
      if (m.icons) { TEAM_ICON.Red = m.icons.red || TEAM_ICON.Red; TEAM_ICON.Blue = m.icons.blue || TEAM_ICON.Blue; }
      const on = m.id === 'party' || m.id === 'freestyle' || m.id === 'doubleboard' || m.id === 'clash' || m.id === 'lanes' || m.id === 'mixplay';
      document.body.classList.toggle('orig', on);
      document.getElementById('ostage-wrap').classList.toggle('crowd', on && m.phase !== 'lobby' && m.id !== 'freestyle' && m.id !== 'doubleboard' && m.id !== 'mixplay');
      if (!on) { document.body.classList.remove('menu-open'); if (stage._mode) { stage.innerHTML = ''; stage._mode = null; } return false; }
      lastState = state;
      const curTops = (state.pads || []).map(p => p.top?.cid || null);
      if (globalPrevTops) {
        curTops.forEach((cid, idx) => {
          if (cid && cid !== globalPrevTops[idx]) recentPlaced = { pad: idx, card: state.pads[idx].top };
        });
      }
      if (!recentPlaced || curTops[recentPlaced.pad] !== recentPlaced.card.cid) {
        const fallback = (state.pads || []).map((p, idx) => p.top ? { pad: idx, card: p.top } : null).filter(Boolean).pop() || null;
        recentPlaced = fallback;
      }
      globalPrevTops = curTops;
      if (window.__menu) {
        document.body.classList.add('orig'); document.getElementById('ostage-wrap').classList.remove('crowd');
        if (stage._mode !== 'menu') { stage.innerHTML = ''; stage._mode = 'menu'; }
        renderMenu(state); return true;
      }
      if (m.id === 'mixgrid') {
        const sub = m.phase === 'lobby' || m.phase === 'over' ? 'mg-lobby' : 'mg-game';
        if (stage._mode !== sub) { stage.innerHTML = ''; stage._mode = sub; mPrevScore = null; mLastPlay = null; }
        mixgrid(state, m); return true;
      }
      if (m.id === 'lanes') {
        const sub = m.phase === 'lobby' ? 'lanes-lobby' : 'lanes-game';
        if (stage._mode !== sub) { stage.innerHTML = ''; stage._mode = sub; lPrev = null; lScore = m.score || 0; lMsg = null; lCard = null; lFinale = null; }
        if (sub === 'lanes-lobby') lanesLobby(state, m); else lanesGame(state, m);
        return true;
      }
      if (m.id === 'clash' || m.id === 'party' || m.id === 'lanes' || m.id === 'overdrive' || m.id === 'showdown' || m.id === 'mixgrid') wipeOnStart(m, { clash: 'sys_clash', party: 'sys_party', lanes: 'icon_lanes', overdrive: 'sys_overdrive', showdown: 'sys_showdown', mixgrid: 'sys_mixgrid' }[m.id]);
      if (m.id === 'showdown') {
        const sub = m.phase === 'lobby' ? 'showdown-lobby' : 'showdown-game';
        if (stage._mode !== sub) { stage.innerHTML = ''; stage._mode = sub; }
        if (sub === 'showdown-lobby') showdownLobby(state, m); else showdownGame(state, m);
        return true;
      }
      if (m.id === 'overdrive') {
        const sub = m.phase === 'lobby' ? 'overdrive-lobby' : 'overdrive-game';
        if (stage._mode !== sub) { stage.innerHTML = ''; stage._mode = sub; }
        if (sub === 'overdrive-lobby') overdriveLobby(state, m); else overdriveGame(state, m);
        return true;
      }
      if (m.id === 'clash') {
        const sub = m.phase === 'lobby' ? 'clash-lobby' : 'clash-game';
        if (stage._mode !== sub) { stage.innerHTML = ''; stage._mode = sub; if (sub === 'clash-lobby') { cPrev = null; cPopSeen = null; } }
        if (sub === 'clash-lobby') { cPrev = { current: m.current, phase: 'lobby', tops: state.pads.map(p => p.top?.cid) }; clashLobby(state, m); }
        else clashGame(state, m);
        return true;
      }
      if (m.id === 'mixplay') {
        if (stage._mode !== 'mixplay') { stage.innerHTML = ''; stage._mode = 'mixplay'; mxConfirm = false; fInfo = null; fSoloSlot = -1; }
        mixView(state, m); return true;
      }
      if (m.id === 'freestyle' || m.id === 'doubleboard') {
        if (stage._mode !== m.id) { stage.innerHTML = ''; stage._mode = m.id; lastTops = null; tickerCard = null; }
        freestyle(state, m); return true;
      }
      const sub = m.phase === 'lobby' ? 'lobby' : 'game';
      if (stage._mode !== 'party-' + sub) { stage.innerHTML = ''; stage._mode = 'party-' + sub; tileSeen = new Set(); }
      const lead = (state.players || [])[0]?.name;
      window.__partyName = lead ? `${lead}'s Party` : 'The Party';
      if (sub === 'lobby') partyLobby(state, m); else partyGame(state, m);
      return true;
    },
  };
})();
