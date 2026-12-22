(() => {
  'use strict';

  const hasNative = typeof window.OMTv !== 'undefined';
  const SLOT_DEFAULTS = [
    { label: 'LEAD / LOOP', color: '#ffd21f', rgb: '255, 210, 31',  c1: '#ffd21f', rgb1: '255, 210, 31',  c2: '#ff2b5e', rgb2: '255, 43, 94',   dual: true },
    { label: 'LOOP',        color: '#ff2b5e', rgb: '255, 43, 94',   c1: '#ff2b5e', rgb1: '255, 43, 94',   c2: '#ff2b5e', rgb2: '255, 43, 94',   dual: false },
    { label: 'LOOP / BEAT', color: '#1ca4ff', rgb: '28, 164, 255',  c1: '#ff2b5e', rgb1: '255, 43, 94',   c2: '#1ca4ff', rgb2: '28, 164, 255',  dual: true },
    { label: 'BEAT',        color: '#1ca4ff', rgb: '28, 164, 255',  c1: '#1ca4ff', rgb1: '28, 164, 255',  c2: '#1ca4ff', rgb2: '28, 164, 255',  dual: false },
    { label: 'BEAT / BASS', color: '#42d95c', rgb: '66, 217, 92',   c1: '#1ca4ff', rgb1: '28, 164, 255',  c2: '#42d95c', rgb2: '66, 217, 92',   dual: true },
  ];

  const TYPE_STYLE = {
    Lead: { color: '#ffd21f', rgb: '255, 210, 31' },
    Loop: { color: '#ff2b5e', rgb: '255, 43, 94' },
    Beat: { color: '#1ca4ff', rgb: '28, 164, 255' },
    Bass: { color: '#42d95c', rgb: '66, 217, 92' },
    Wild: { color: '#24e5ff', rgb: '36, 229, 255' },
    Fx:   { color: '#e6ecff', rgb: '220, 230, 255' },
  };

  function getCardSlotStyle(type, padIdx) {
    const def = SLOT_DEFAULTS[padIdx] || SLOT_DEFAULTS[0];
    if (String(type || '').toLowerCase() === 'wild') {
      return {
        color: def.c1,
        c1: def.c1,
        c2: def.c2,
        rgb: def.rgb1,
        rgb1: def.rgb1,
        rgb2: def.rgb2,
        dual: def.dual,
        barBg: def.dual ? `linear-gradient(90deg, ${def.c1}, ${def.c2})` : def.c1,
      };
    }
    const ts = TYPE_STYLE[type] || def;
    return {
      color: ts.color,
      c1: ts.color,
      c2: ts.color,
      rgb: ts.rgb,
      rgb1: ts.rgb,
      rgb2: ts.rgb,
      dual: false,
      barBg: ts.color,
    };
  }

  // Native HTTP bridge promise table (avoids CORS from file://)
  const pendingHttp = new Map();
  let httpSeq = 0;

  window.__tvHttpResult = (reqId, status, b64) => {
    const entry = pendingHttp.get(reqId);
    if (!entry) return;
    pendingHttp.delete(reqId);
    let text = '';
    try {
      const bin = atob(b64 || '');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      text = new TextDecoder('utf-8').decode(bytes);
    } catch { text = ''; }
    entry.resolve({ status, text });
  };

  function apiRequest(method, path, bodyObj) {
    const base = getActiveBaseUrl();
    if (!base) return Promise.resolve({ status: 0, text: '', json: null });
    const url = base + path;
    const body = bodyObj ? JSON.stringify(bodyObj) : null;

    if (hasNative && typeof window.OMTv.httpRequest === 'function') {
      return new Promise(resolve => {
        const id = 'r' + (++httpSeq);
        const timer = setTimeout(() => {
          if (pendingHttp.has(id)) {
            pendingHttp.delete(id);
            resolve({ status: 0, text: 'timeout', json: null });
          }
        }, 6500);
        pendingHttp.set(id, {
          resolve: res => {
            clearTimeout(timer);
            let json = null;
            try { json = res.text ? JSON.parse(res.text) : null; } catch { }
            resolve({ status: res.status, text: res.text, json });
          }
        });
        window.OMTv.httpRequest(id, method, url, body || '');
      });
    }

    return fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body
    }).then(async r => {
      const text = await r.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { }
      return { status: r.status, text, json };
    }).catch(() => ({ status: 0, text: '', json: null }));
  }

  // App state
  let boot = {
    standaloneReady: false,
    preferredMode: 'companion',
    phoneHost: '',
    localUrl: 'http://127.0.0.1:5050',
    lanUrl: 'http://127.0.0.1:5050',
    lanIp: '127.0.0.1',
    boardState: 'searching',
    boardBattery: -1,
    contentPath: ''
  };
  let activeMode = 'companion'; // 'standalone' | 'companion'
  let phoneHost = '';
  let connected = false;
  let lastStatus = null;
  let libraryData = null;
  let liveVu = [0, 0, 0, 0, 0];
  let smoothVu = [0, 0, 0, 0, 0];
  let beatPos = 0;

  // Navigation state
  // zone: 'dock' | 'slots' | 'gctrl' | 'visualizer' | 'modal-slot' | 'modal-settings' | 'modal-modes' | 'modal-qr' | 'modal-library' | 'modal-setup'
  let zone = 'dock';
  let dockIndex = 0;
  let slotIndex = 0;
  let modalFocusIdx = 0;
  let openSlotPad = 0;
  let slotRows = [];
  let slotRowIdx = 0;
  let slotColIdx = 0;
  let settingsRows = [];
  let settingsRowIdx = 0;
  let settingsColIdx = 0;
  let libTab = 'mixes'; // 'mixes' | 'packs'
  let libSelectedPack = null;
  let libTargetSlot = 0;
  let ipBuffer = '';
  let lastBackPress = 0;
  let lastUserActivity = Date.now();
  let toastTimer = null;
  let autoDiscovering = false;

  const CLASSIC_TV_MODES = new Set(['freestyle', 'clash', 'party', 'lanes', 'close']);

  // TV Display & Audio Settings state
  const tvSettings = {
    music: 1.0,
    effects: 1.0,
    vocalBoostDb: 2.0,
    bassBoostDb: 0.0,
    classicDropMixMode: localStorage.getItem('om_tv_classic_mode') === '1',
    uiScale: localStorage.getItem('om_tv_scale') || 'auto',       // 'auto' | 'compact' | 'large'
    overscan: localStorage.getItem('om_tv_overscan') || 'auto',   // 'auto' | 'tight' | 'wide'
    vizIdleSec: Number(localStorage.getItem('om_tv_viz_idle') || 90), // 0 | 60 | 90 | 180
  };
  let settingsPostTimer = null;

  // Badge unlock queue (deduplicated by unlock.id)
  const seenBadgeIds = new Set();
  const badgeQueue = [];
  let badgeActive = false;
  let badgeTimer = null;

  function applyTvDisplayPrefs() {
    const html = document.documentElement;
    if (tvSettings.uiScale && tvSettings.uiScale !== 'auto') html.dataset.scale = tvSettings.uiScale;
    else delete html.dataset.scale;
    if (tvSettings.overscan && tvSettings.overscan !== 'auto') html.dataset.overscan = tvSettings.overscan;
    else delete html.dataset.overscan;
  }

  function uiAssetUrl(name) {
    if (!name) return '';
    const base = getActiveBaseUrl();
    if (!base) return '';
    return `${base}/ui/${encodeURIComponent(name)}`;
  }

  function processBadges(list) {
    if (!Array.isArray(list) || !list.length) return;
    for (const b of list) {
      if (!b || b.id == null) continue;
      if (seenBadgeIds.has(b.id)) continue;
      seenBadgeIds.add(b.id);
      badgeQueue.push(b);
    }
    if (!badgeActive && badgeQueue.length) showNextBadgeToast();
  }

  function showNextBadgeToast() {
    const el = $('badge-toast');
    if (!el || !badgeQueue.length) { badgeActive = false; return; }
    badgeActive = true;
    const b = badgeQueue.shift();
    const artEl = $('bt-shield-art');
    const frameEl = $('bt-shield-frame');
    const fillUrl = uiAssetUrl('badge_fill');
    const frameUrl = uiAssetUrl('badge_frame');

    if (fillUrl) {
      artEl.style.webkitMask = `url("${fillUrl}") center / contain no-repeat`;
      artEl.style.mask = `url("${fillUrl}") center / contain no-repeat`;
    } else {
      artEl.style.webkitMask = '';
      artEl.style.mask = '';
    }
    if (frameUrl) {
      frameEl.style.webkitMask = `url("${frameUrl}") center / contain no-repeat`;
      frameEl.style.mask = `url("${frameUrl}") center / contain no-repeat`;
      frameEl.style.display = 'block';
    } else {
      frameEl.style.display = 'none';
    }

    if (b.image) {
      artEl.style.backgroundImage = `url("${artUrl(b.image)}")`;
      artEl.innerHTML = '';
    } else if (b.icon) {
      artEl.style.backgroundImage = '';
      const iUrl = uiAssetUrl(b.icon);
      artEl.innerHTML = iUrl ? `<i style="-webkit-mask-image:url('${iUrl}');mask-image:url('${iUrl}')"></i>` : '';
    } else {
      artEl.style.backgroundImage = '';
      artEl.innerHTML = '';
    }

    $('bt-title').textContent = (b.title || 'BADGE UNLOCKED').toUpperCase();
    $('bt-text').textContent = b.text || '';

    el.classList.add('hidden');
    void el.offsetWidth;
    el.classList.remove('hidden');

    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => {
      el.classList.add('hidden');
      badgeActive = false;
      if (badgeQueue.length) setTimeout(showNextBadgeToast, 260);
    }, 5200);
  }

  const $ = id => document.getElementById(id);

  function getActiveBaseUrl() {
    if (activeMode === 'standalone' && boot.standaloneReady) return boot.localUrl;
    if (!phoneHost) return '';
    return phoneHost.startsWith('http') ? phoneHost.replace(/\/+$/, '') : 'http://' + phoneHost.replace(/\/+$/, '');
  }

  function getJoinUrl() {
    if (activeMode === 'standalone' && boot.standaloneReady) return boot.lanUrl;
    return getActiveBaseUrl() || boot.lanUrl;
  }

  function attachImgRetry(imgEl) {
    if (!imgEl || imgEl._hasRetry) return;
    imgEl._hasRetry = true;
    imgEl.addEventListener('error', () => {
      const baseSrc = imgEl.dataset.src || imgEl.getAttribute('src') || '';
      if (!baseSrc || baseSrc.startsWith('data:')) return;
      const tries = Number(imgEl.dataset.retry || 0);
      if (tries >= 3) return;
      imgEl.dataset.retry = String(tries + 1);
      setTimeout(() => {
        if ((imgEl.dataset.src || '') === baseSrc || !imgEl.dataset.src) {
          const sep = baseSrc.includes('?') ? '&' : '?';
          imgEl.src = `${baseSrc}${sep}r=${tries + 1}_${Date.now()}`;
        }
      }, 220 * (tries + 1));
    });
  }
  function artUrl(imageName) {
    if (!imageName) return '';
    const base = getActiveBaseUrl();
    if (!base) return '';
    return `${base}/art/${encodeURIComponent(imageName)}`;
  }

  function showToast(msg, ms = 2200) {
    const el = $('tv-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
  }

  // Cached DOM refs for zero-reflow O(1) rendering and focus
  let activeFocusEl = null;
  let currentAccentRgb = '36, 229, 255';
  let currentAccentRgbL = '36, 229, 255';
  let currentAccentRgbR = '36, 229, 255';
  const VIZ_THEMES = ['PRISM STAGE', 'RADIAL ORB', 'NEON WAVES', 'GALLERY SHOWCASE'];
  let vizThemeIdx = Number(localStorage.getItem('om_tv_viz_theme') || 0) % VIZ_THEMES.length;
  const vizPeaks = new Float32Array(45); // 5 stems × 9 aligned bars each!
  let vizSpotlightPad = -1; // -1 = follow lastCard, 0..4 = user-pinned stem spotlight
  const vizParticles = Array.from({ length: 34 }, (_, i) => ({
    x: (i * 0.037) % 1,
    y: (i * 0.131) % 1,
    vx: ((i % 7) - 3) * 0.00018,
    vy: -0.00025 - (i % 5) * 0.00012,
    r: 1.8 + (i % 4) * 1.15,
    slot: i % 5,
  }));
  let vizLastBeatInt = -1;
  let vizBeatPulse = 0;
  let artFullPad = 0;
  let vizDockGeom = null; // cached [{ left, width, top }] for zero-reflow pixel-exact stem bar alignment

  function measureVizDock() {
    const dockEl = $('viz-stem-dock');
    if (!dockEl || zone !== 'visualizer') return;
    const kids = Array.from(dockEl.children);
    if (kids.length === 5) {
      const top = dockEl.getBoundingClientRect().top;
      if (top > 50) {
        vizDockGeom = kids.map(k => {
          const r = k.getBoundingClientRect();
          return { left: r.left, width: r.width, top };
        });
      }
    }
  }
  const slotCols = [];
  const slotVuFills = [];
  const slotVuSegs = [];
  let dockBtns = [];
  let libTabs = [];
  let libItems = [];
  let libSection = 'grid'; // 'tabs' | 'back' | 'grid'
  let libTabIdx = 0;
  let libGridIdx = 0;
  let setupRows = [];
  let setupRow = 0;
  let setupCol = 0;
  let modeTiles = [];
  let modeTileIdx = 0;
  let gcBtns = [];
  let gcIdx = 0;
  let rafId = 0;

  const MODE_META = {
    freestyle: { label: 'FREESTYLE', color: '#24e5ff' },
    mixplay:   { label: 'SAVED MIX', color: '#24e5ff' },
    clash:     { label: 'CLASH',     color: '#ff2b5e' },
    party:     { label: 'PARTY',     color: '#ffd21f' },
    lanes:     { label: 'PUZZLE',    color: '#a855f7' },
    overdrive: { label: 'OVERDRIVE', color: '#ff6b2b' },
    showdown:  { label: 'SHOWDOWN',  color: '#ec4899' },
    mixgrid:   { label: 'MIXGRID',   color: '#42d95c' },
  };

  function setFocusEl(el, scroll = false) {
    if (activeFocusEl && activeFocusEl !== el) activeFocusEl.classList.remove('tv-focus');
    activeFocusEl = el || null;
    if (activeFocusEl) {
      activeFocusEl.classList.add('tv-focus');
      if (scroll) {
        try { activeFocusEl.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { }
      }
    }
  }

  function isModalPaused() {
    return zone === 'modal-library' || zone === 'modal-setup' || zone === 'modal-qr' || zone === 'modal-modes';
  }

  function startAnimLoop() {
    if (!rafId && !isModalPaused()) {
      rafId = requestAnimationFrame(animateFrame);
    }
  }

  function stopAnimLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function triggerDropFlash() {
    const bg = $('ambient-bg');
    if (bg) {
      bg.classList.remove('drop-flash');
      void bg.offsetWidth;
      bg.classList.add('drop-flash');
    }
    vizBeatPulse = 1.0;
  }

  function updateStageStemBackdrop(slots) {
    const rootStyle = document.documentElement.style;
    for (let i = 0; i < 5; i++) {
      const s = slots[i];
      if (s && s.hasCard) {
        const ts = getCardSlotStyle(s.type, i);
        rootStyle.setProperty(`--s${i}-rgb`, ts.rgb1 || ts.rgb);
        rootStyle.setProperty(`--s${i}-a`, s.muted ? '0.07' : '0.32');
      } else {
        const def = SLOT_DEFAULTS[i];
        rootStyle.setProperty(`--s${i}-rgb`, def.rgb1 || def.rgb);
        rootStyle.setProperty(`--s${i}-a`, '0.05');
      }
    }
  }
  function setAmbientColor(rgb, rgbLeft = rgb, rgbRight = rgb) {
    if (currentAccentRgb === rgb && currentAccentRgbL === rgbLeft && currentAccentRgbR === rgbRight) return;
    currentAccentRgb = rgb;
    currentAccentRgbL = rgbLeft;
    currentAccentRgbR = rgbRight;
    const st = document.documentElement.style;
    st.setProperty('--accent-rgb', rgb);
    st.setProperty('--accent-rgb-left', rgbLeft);
    st.setProperty('--accent-rgb-right', rgbRight);
  }

  function buildSlotDom() {
    const stage = $('slots-stage');
    stage.innerHTML = '';
    slotCols.length = 0;
    slotVuFills.length = 0;
    slotVuSegs.length = 0;
    for (let i = 0; i < 5; i++) {
      const def = SLOT_DEFAULTS[i];
      const col = document.createElement('div');
      col.className = 'slot-col';
      col.dataset.slot = String(i);
      col.style.setProperty('--slot-color', def.color);
      col.style.setProperty('--slot-border', def.color);
      col.innerHTML = `
        <div class="vu-bars" id="vu-${i}">
          <div class="vu-seg"><div class="vu-fill"></div></div>
          <div class="vu-seg"><div class="vu-fill"></div></div>
          <div class="vu-seg"><div class="vu-fill"></div></div>
        </div>
        <div class="slot-art-wrap empty-slot" id="artwrap-${i}">
          <img class="slot-art-img hidden" id="art-${i}" alt="" />
          <div class="slot-muted-veil hidden" id="muteveil-${i}">MUTED</div>
          <div class="slot-empty-label" id="empty-${i}">${def.label}</div>
        </div>
        <div class="slot-underbar"></div>
      `;
      col.addEventListener('click', () => {
        slotIndex = i;
        zone = 'slots';
        updateStageFocus();
        openSlotModal(i);
      });
      stage.appendChild(col);
      attachImgRetry(col.querySelector('.slot-art-img'));
      slotCols.push(col);
      slotVuSegs.push(Array.from(col.querySelectorAll('.vu-seg')));
      slotVuFills.push(Array.from(col.querySelectorAll('.vu-fill')));
    }
  }

  function refreshClock() {
    const now = new Date();
    const h = now.getHours();
    const m = String(now.getMinutes()).padStart(2, '0');
    const str = `${((h + 11) % 12) + 1}:${m}`;
    $('hud-clock').textContent = str;
    $('viz-clock').textContent = str;
  }

  function updateModeHud() {
    const dot = $('status-dot');
    const bTag = $('board-tag');

    if (dot) {
      dot.classList.remove('dot-warn', 'dot-off', 'dot-cyan');
      if (activeMode === 'standalone' && boot.standaloneReady) {
        // green default
      } else if (connected && phoneHost) {
        dot.classList.add('dot-cyan');
      } else if (autoDiscovering) {
        dot.classList.add('dot-warn');
      } else {
        dot.classList.add('dot-off');
      }
    }

    const b = lastStatus?.board;
    if (b && b.state && b.state !== 'unavailable') {
      bTag.classList.remove('hidden', 'bat-ok', 'bat-warn', 'bat-low');
      const bat = b.battery >= 0 ? ` ${b.battery}%` : '';
      bTag.textContent = b.state === 'connected' ? `BOARD${bat}` : `BOARD ${String(b.state).toUpperCase()}`;
      if (b.state === 'connected' && b.battery >= 0) {
        if (b.battery <= 18) bTag.classList.add('bat-low');
        else if (b.battery <= 35) bTag.classList.add('bat-warn');
        else bTag.classList.add('bat-ok');
      }
    } else {
      bTag.classList.add('hidden');
    }

    const subTag = $('sub-tag');
    if (subTag) {
      const db = Math.round(tvSettings.bassBoostDb || 0);
      const tvMir = activeMode === 'companion' && Boolean(lastStatus?.tvAudioOutput) && boot.standaloneReady;
      if (tvMir) {
        subTag.textContent = db > 0 ? `TV AUDIO · SUB +${db}dB` : 'TV AUDIO ON';
        subTag.classList.remove('hidden');
      } else if (db > 0) {
        subTag.textContent = `SUB +${db}dB`;
        subTag.classList.remove('hidden');
      } else {
        subTag.classList.add('hidden');
      }
    }
  }

  function updateNowPlayingDisplay() {
    const slots = lastStatus?.slots || [];
    // When highlighting a card slot with the D-Pad, preview THAT card's name/artist cleanly!
    const focusedCard = (zone === 'slots' && slots[slotIndex]?.hasCard) ? slots[slotIndex] : null;
    const lc = focusedCard || lastStatus?.lastCard;

    if (lc && lc.name) {
      $('np-artist').textContent = (lc.artist || 'OPENMIX').toUpperCase();
      $('np-dash').classList.remove('hidden');
      $('np-title').textContent = (lc.name || '').toUpperCase();
      const cleanKey = (lc.key && lc.key !== 'None') ? `${lc.key} ${(lc.mode && lc.mode !== 'None') ? lc.mode : ''}`.trim() : '';
      const bits = [
        lc.pack || '',
        lc.type ? `${lc.type} L${lc.power || 1}` : '',
        lc.bpm ? `${lc.bpm} BPM` : '',
        cleanKey,
        lc.illustrator ? `Art: ${lc.illustrator}` : ''
      ].filter(Boolean);
      $('np-sub').textContent = bits.join('  ·  ');
    } else {
      $('np-artist').textContent = 'OPENMIX';
      $('np-dash').classList.add('hidden');
      $('np-title').textContent = connected ? 'DROP A CARD TO START MIXING' : 'OPEN SETUP TO CONNECT';
      $('np-sub').textContent = connected
        ? 'Place cards on your DropMix board or select SURPRISE below'
        : 'Connect your phone over Wi-Fi or scan for your DropMix board';
    }
  }

  function renderStatus(st) {
    lastStatus = st;
    if (!st) return;

    const mix = st.mix || {};
    const tempo = Math.round(mix.tempo || 120);
    const keyLabel = mix.key ? `${mix.key} ${mix.minor ? 'MINOR' : 'MAJOR'}` : 'FREESTYLE';
    $('hud-bpm').textContent = `${tempo} BPM`;
    $('hud-key').textContent = keyLabel;
    $('viz-bpm').textContent = `${tempo} BPM`;
    $('viz-key').textContent = keyLabel;

    const fxEl = $('hud-fx');
    if (mix.activeFx) {
      fxEl.textContent = mix.activeFx.toUpperCase();
      fxEl.classList.remove('hidden');
    } else {
      fxEl.classList.add('hidden');
    }

    const muteBtn = $('btn-mute');
    if (mix.muted) {
      muteBtn.classList.add('is-muted');
      $('mute-lbl').textContent = 'UNMUTE';
    } else {
      muteBtn.classList.remove('is-muted');
      $('mute-lbl').textContent = 'MUTE';
    }

    if (st.vu && Array.isArray(st.vu.lv)) {
      for (let i = 0; i < 5; i++) liveVu[i] = Number(st.vu.lv[i] || 0);
      if (typeof st.vu.beat === 'number' && st.vu.beat >= 0) beatPos = st.vu.beat;
    }

    const slots = Array.isArray(st.slots) ? st.slots : [];
    const stemDockItems = [];

    for (let i = 0; i < 5; i++) {
      const s = slots[i];
      const col = document.querySelector(`.slot-col[data-slot="${i}"]`);
      const wrap = $(`artwrap-${i}`);
      const img = $(`art-${i}`);
      const veil = $(`muteveil-${i}`);
      const empty = $(`empty-${i}`);
      const vuBox = $(`vu-${i}`);

      if (s && s.hasCard) {
        const ts = getCardSlotStyle(s.type, i);
        col.classList.add('has-card');
        col.classList.toggle('wild-dual', Boolean(ts.dual));
        col.style.setProperty('--slot-color', ts.color);
        col.style.setProperty('--slot-border', ts.color);
        col.style.setProperty('--slot-c1', ts.c1);
        col.style.setProperty('--slot-c2', ts.c2);
        col.style.setProperty('--slot-bar-bg', ts.barBg);
        wrap.classList.remove('empty-slot');
        empty.classList.add('hidden');

        const url = artUrl(s.image);
        if (img.dataset.src !== url) {
          img.dataset.retry = '0';
          img.dataset.src = url;
          img.src = url;
          col.classList.remove('card-pop');
          void col.offsetWidth;
          col.classList.add('card-pop');
        }
        img.classList.remove('hidden');
        veil.classList.toggle('hidden', !s.muted);

        const pwr = Math.max(1, Math.min(3, Number(s.power || 1)));
        const segs = slotVuSegs[i] || vuBox.querySelectorAll('.vu-seg');
        for (let b = 0; b < 3; b++) segs[b].classList.toggle('lit', b < pwr);

        stemDockItems.push({
          pad: i, hasCard: true, url, c1: ts.c1, c2: ts.c2, dual: ts.dual, barBg: ts.barBg,
          muted: s.muted, name: s.name || '', artist: s.artist || '',
          role: `${(s.type || '').toUpperCase()} L${s.power || 1}`
        });
      } else {
        const def = SLOT_DEFAULTS[i];
        col.classList.remove('has-card', 'card-pop', 'wild-dual');
        col.style.setProperty('--slot-color', def.color);
        col.style.setProperty('--slot-border', 'rgba(255,255,255,0.2)');
        col.style.removeProperty('--slot-c1');
        col.style.removeProperty('--slot-c2');
        col.style.removeProperty('--slot-bar-bg');
        wrap.classList.add('empty-slot');
        img.classList.add('hidden');
        img.dataset.src = '';
        veil.classList.add('hidden');
        empty.classList.remove('hidden');
        const segs = slotVuSegs[i] || vuBox.querySelectorAll('.vu-seg');
        for (let b = 0; b < 3; b++) {
          segs[b].classList.remove('lit');
          if (slotVuFills[i]?.[b]) slotVuFills[i][b].style.transform = 'scaleY(0)';
        }
        stemDockItems.push({
          pad: i, hasCard: false, url: '', c1: def.c1, c2: def.c2, dual: def.dual, barBg: def.c1,
          muted: false, name: 'EMPTY', artist: '', role: def.label
        });
      }
    }

    // Living 5-stem concert backdrop lighting!
    updateStageStemBackdrop(slots);

    // Ambient glow + Visualizer hero spotlight (follows pinned stem or lastCard)
    const pinnedCard = (vizSpotlightPad >= 0 && slots[vizSpotlightPad]?.hasCard) ? slots[vizSpotlightPad] : null;
    if (vizSpotlightPad >= 0 && !pinnedCard) vizSpotlightPad = -1;
    const lc = pinnedCard || st.lastCard;
    if (lc && lc.name) {
      let lcPad = pinnedCard ? vizSpotlightPad : slots.findIndex(x => x && x.hasCard && x.cid && x.cid === lc.cid);
      if (lcPad < 0) lcPad = slots.findIndex(x => x && x.hasCard && x.name === lc.name);
      const ts = getCardSlotStyle(lc.type, lcPad >= 0 ? lcPad : 0);
      setAmbientColor(ts.rgb, ts.rgb1, ts.rgb2);

      const vUrl = artUrl(lc.image);
      const vImg = $('viz-art');
      if (vImg.dataset.src !== vUrl) {
        vImg.dataset.retry = '0';
        vImg.dataset.src = vUrl;
        vImg.src = vUrl;
      }
      const vizView = $('visualizer-view');
      if (vizView) {
        vizView.style.setProperty('--viz-c1', ts.c1);
        vizView.style.setProperty('--viz-c2', ts.c2);
      }
      const tp = $('viz-type-pill');
      if (tp) tp.textContent = `${lcPad >= 0 ? `SLOT ${lcPad + 1} · ` : ''}${(lc.type || 'CARD').toUpperCase()} · LEVEL ${lc.power || 1}`;
      $('viz-artist').textContent = lc.artist || 'OPENMIX';
      $('viz-song').textContent = lc.name || 'NOW PLAYING';
      $('viz-pack-line').textContent = [lc.pack, lc.genres, lc.year, lc.illustrator ? `Art by ${lc.illustrator}` : ''].filter(Boolean).join('  ·  ');
    } else {
      setAmbientColor('36, 229, 255');
    }
    updateNowPlayingDisplay();

    // 5-Stem Aligned Bottom Dock in Visualizer (directly beneath each stem's equalizer bars!)
    const stemDock = $('viz-stem-dock');
    if (stemDock) {
      const spotPad = pinnedCard ? vizSpotlightPad : (lc ? slots.findIndex(x => x && x.hasCard && x.name === lc.name) : -1);
      const dockSig = stemDockItems.map(m => `${m.pad}:${m.hasCard}:${m.url}:${m.muted}:${m.c1}:${m.c2}:${m.pad === spotPad}`).join('|');
      if (stemDock.dataset.sig !== dockSig) {
        stemDock.dataset.sig = dockSig;
        stemDock.innerHTML = stemDockItems.map(m => {
          const cls = `viz-stem-card ${m.hasCard ? '' : 'vs-empty'} ${m.muted ? 'vs-muted' : ''} ${m.dual ? 'vs-dual' : ''} ${m.pad === spotPad && m.hasCard ? 'vs-spot' : ''}`;
          const media = m.hasCard && m.url
            ? `<img class="viz-stem-thumb" src="${m.url}" alt=""/>`
            : `<div class="viz-stem-empty-dot"></div>`;
          return `<div class="${cls}" style="--vs-c1:${m.c1};--vs-c2:${m.c2};--vs-bar:${m.barBg}">
            <div class="viz-stem-bar-rail"></div>
            ${media}
            <div class="viz-stem-meta">
              <div class="viz-stem-role">${m.muted ? 'MUTED' : escapeHtml(m.role)}</div>
              <div class="viz-stem-name">${escapeHtml(m.name)}</div>
              <div class="viz-stem-sub">${escapeHtml(m.artist || `SLOT ${m.pad + 1}`)}</div>
            </div>
          </div>`;
        }).join('');
        if (zone === 'visualizer') requestAnimationFrame(measureVizDock);
      }
    }

    updateModeHud();
    renderGameModeHud(st);
    if (st.settings && zone !== 'modal-settings') {
      if (typeof st.settings.music === 'number') tvSettings.music = st.settings.music;
      if (typeof st.settings.effects === 'number') tvSettings.effects = st.settings.effects;
      if (typeof st.settings.vocalBoostDb === 'number') tvSettings.vocalBoostDb = st.settings.vocalBoostDb;
      if (typeof st.settings.bassBoostDb === 'number') tvSettings.bassBoostDb = st.settings.bassBoostDb;
      if (typeof st.settings.classicDropMixMode === 'boolean') {
        tvSettings.classicDropMixMode = st.settings.classicDropMixMode;
        try { localStorage.setItem('om_tv_classic_mode', tvSettings.classicDropMixMode ? '1' : '0'); } catch { }
      }
    }
    if (Array.isArray(st.badges)) processBadges(st.badges);
    if (zone === 'modal-slot') refreshSlotModalContent();
  }

  // ---- NATIVE 4K 7-MODE LIVE HUD & CONTEXTUAL TV CONTROLS ----
  function renderGameModeHud(st) {
    const modeId = String(st?.mode || 'freestyle').toLowerCase();
    const meta = MODE_META[modeId] || MODE_META.freestyle;
    const chip = $('mode-chip');
    const chipTxt = $('mode-chip-text');
    if (chip && chipTxt) {
      chipTxt.textContent = meta.label;
      chip.style.color = meta.color;
      chip.style.borderColor = meta.color;
    }

    const stageView = $('stage-view');
    const hud = $('game-hud');
    const ctrl = $('game-controls');
    const g = st?.game;

    if (!g || modeId === 'freestyle' || modeId === 'mixplay') {
      stageView.classList.remove('in-game');
      hud.classList.add('hidden');
      ctrl.classList.add('hidden');
      if (zone === 'gctrl') { zone = 'dock'; updateStageFocus(); }
      gcBtns = [];
      return;
    }

    stageView.classList.add('in-game');
    hud.classList.remove('hidden');
    ctrl.classList.remove('hidden');

    let hudHtml = '';
    const controls = []; // [{ label, primary, hostAction, hostArgs, modeSwitch, openQr, openModes }]
    const phase = String(g.phase || 'lobby').toLowerCase();

    if (modeId === 'clash') {
      const red = g.red || { score: 0, players: [] };
      const blue = g.blue || { score: 0, players: [] };
      const target = g.target || 21;
      const cur = String(g.current || '').toLowerCase();
      const redPct = Math.min(100, Math.round((red.score / Math.max(1, target)) * 100));
      const bluePct = Math.min(100, Math.round((blue.score / Math.max(1, target)) * 100));
      const midTitle = g.winner ? `${String(g.winner).toUpperCase()} WINS!`
        : phase === 'lobby' ? 'CLASH LOBBY'
        : `${String(g.current || '').toUpperCase()}'S TURN`;
      const actCount = Number(g.actionsLeft || 0);
      const actPips = phase === 'play'
        ? `<div class="gh-pips" style="margin-top:6px">${[0, 1].map(k => `<span class="gh-pip ${k < actCount ? (cur === 'red' ? 'red' : 'on') : ''}"></span>`).join('')}</div>`
        : '';
      const midSub = g.notice?.text || g.waitText
        || (g.timerLeft != null ? `${Math.ceil(g.timerLeft)}s LEFT` : `FIRST TO ${target}`);
      const wheelHtml = g.wheel?.state && g.wheel.state !== 'idle'
        ? `<div class="wheel-medallion">${g.wheel.state === 'spinning' ? '✦ SPINNING EQUALIZER... ✦' : `EQUALIZER: ${escapeHtml(g.wheel.result || '—')}`}</div>`
        : '';
      const errHtml = Array.isArray(g.errors) && g.errors.length
        ? `<div class="gh-alert">SLOT ${g.errors[0].slot + 1}: ${escapeHtml(g.errors[0].text)}</div>` : '';
      hudHtml = `
        <div class="clash-grid">
          <div class="clash-team team-red ${cur === 'red' && phase === 'play' ? 'turn-on' : ''}">
            <div class="clash-head">
              <span class="gh-kicker" style="color:#ff2b5e">RED TEAM</span>
              ${cur === 'red' && phase === 'play' ? '<span class="clash-turn-badge">YOUR TURN</span>' : ''}
            </div>
            <div class="clash-score">${red.score} <span style="font-size:0.45em;opacity:0.55">/ ${target}</span></div>
            <div class="gh-sub">${escapeHtml((red.players || []).join(' · ') || 'Table / Board')}</div>
            <div class="clash-bar"><div class="clash-bar-fill" style="width:${redPct}%;background:#ff2b5e"></div></div>
          </div>
          <div class="clash-mid">
            <div class="gh-big">${escapeHtml(midTitle)}</div>
            <div class="gh-sub">${escapeHtml(midSub)}</div>
            ${actPips}
            ${wheelHtml}
          </div>
          <div class="clash-team team-blue ${cur === 'blue' && phase === 'play' ? 'turn-on' : ''}">
            <div class="clash-head">
              <span class="gh-kicker" style="color:#1ca4ff">BLUE TEAM</span>
              ${cur === 'blue' && phase === 'play' ? '<span class="clash-turn-badge">YOUR TURN</span>' : ''}
            </div>
            <div class="clash-score">${blue.score} <span style="font-size:0.45em;opacity:0.55">/ ${target}</span></div>
            <div class="gh-sub">${escapeHtml((blue.players || []).join(' · ') || 'Table / Board')}</div>
            <div class="clash-bar"><div class="clash-bar-fill" style="width:${bluePct}%;background:#1ca4ff"></div></div>
          </div>
        </div>
        ${errHtml}`;
      if (phase === 'lobby') {
        controls.push({ label: 'START CLASH', primary: true, hostAction: 'start' });
        controls.push({ label: `TARGET: ${target} (SWITCH ${target === 21 ? 15 : 21})`, hostAction: 'options', hostArgs: { score: target === 21 ? '15' : '21' } });
        controls.push({ label: 'JOIN QR', openQr: true });
      } else {
        controls.push({ label: 'NEW MATCH / LOBBY', primary: Boolean(g.winner), hostAction: 'lobby' });
      }
      controls.push({ label: 'SWITCH MODE', openModes: true });
      controls.push({ label: 'FREESTYLE', modeSwitch: 'freestyle' });
    } else if (modeId === 'party') {
      const tiles = Array.isArray(g.tiles) ? g.tiles : [];
      const pips = Array.isArray(g.pips) ? g.pips : [];
      const pipsHtml = pips.length
        ? `<div class="gh-pips">${pips.map(p => `<span class="gh-pip ${p === 'perfect' ? 'gold' : p === 'good' ? 'green' : p === 'failed' ? 'red' : ''}"></span>`).join('')}</div>`
        : '';
      const alertHtml = g.foul?.text
        ? `<div class="gh-alert">PARTY FOUL: ${escapeHtml(g.foul.text)} (-${g.foul.penalty || 0})</div>`
        : (g.bumper?.text ? `<div class="gh-alert" style="border-color:#ffd21f;background:rgba(255,210,31,0.18);color:#fff2b3">${escapeHtml(g.bumper.text)}</div>` : '');
      const colorForReq = (t) => {
        const s = String(t.type || t.prompt || '').toLowerCase();
        if (s.includes('yellow') || s.includes('lead') || s.includes('vocal')) return '#ffd21f';
        if (s.includes('red') || s.includes('loop') || s.includes('guitar') || s.includes('key')) return '#ff2b5e';
        if (s.includes('blue') || s.includes('beat') || s.includes('drum')) return '#1ca4ff';
        if (s.includes('green') || s.includes('bass')) return '#42d95c';
        if (s.includes('equalizer') || s.includes('button')) return '#24e5ff';
        return '#e8ecf8';
      };
      let bodyHtml = '';
      if (g.results) {
        bodyHtml = `
          <div class="party-recap">
            <div class="recap-box"><div class="recap-val" style="color:#ffd21f">${g.results.perfect}</div><div class="recap-lbl">PERFECT</div></div>
            <div class="recap-box"><div class="recap-val" style="color:#42d95c">${g.results.good}</div><div class="recap-lbl">GOOD</div></div>
            <div class="recap-box"><div class="recap-val" style="color:#ff2b5e">${g.results.failed}</div><div class="recap-lbl">MISSED</div></div>
            <div class="recap-box"><div class="recap-val">${g.results.fouls}</div><div class="recap-lbl">FOULS</div></div>
            <div class="recap-box"><div class="recap-val" style="color:#24e5ff">${escapeHtml(g.results.rank || 'A')}</div><div class="recap-lbl">${g.results.newHigh ? 'NEW HIGH!' : 'RANK'}</div></div>
          </div>`;
      } else if (tiles.length) {
        bodyHtml = `<div class="party-tiles">${tiles.slice(0, 3).map(t => {
          const pct = Math.round(Math.max(0, Math.min(1, Number(t.fill || 0))) * 100);
          const col = pct < 25 && t.state === 'active' ? '#ff2b5e' : colorForReq(t);
          const cls = t.state === 'met' ? 'tile-met' : t.state === 'failed' ? 'tile-fail' : '';
          return `<div class="party-tile ${cls}" style="--pt-c:${col}">
            <div class="party-tile-top">
              <span>${t.bonus ? '★ BONUS REQUEST' : 'REQUEST'}</span>
              <span>${t.points ? `+${t.points}` : `${Number(t.left || 0).toFixed(0)}s`}</span>
            </div>
            <div class="party-prompt">${escapeHtml(t.prompt || t.type || 'PLAY CARD')}</div>
            <div class="party-meter"><div class="party-meter-fill" style="width:${pct}%"></div></div>
          </div>`;
        }).join('')}</div>`;
      } else {
        bodyHtml = `<div class="gh-sub" style="margin-top:10px">${phase === 'lobby' ? 'Everyone works together on the physical DropMix board or phones — press START PARTY to begin!' : escapeHtml(g.notice?.text || g.waitText || 'GET READY...')}</div>`;
      }
      hudHtml = `
        <div class="gh-row">
          <div>
            <div class="gh-kicker" style="color:#ffd21f">PARTY CO-OP · ${escapeHtml(g.difficulty || 'Normal')} · ${escapeHtml(g.roundLabel || `ROUND ${g.round || 1}/${g.rounds || 5}`)}</div>
            <div class="gh-big">SCORE ${Number(g.score || 0).toLocaleString()}</div>
          </div>
          <div style="display:flex;align-items:center;gap:14px">
            ${pipsHtml}
            <div class="gh-pill">BEST ${Number(g.highScore || 0).toLocaleString()}</div>
          </div>
        </div>
        ${bodyHtml}
        ${alertHtml}`;
      if (phase === 'lobby' || phase === 'gameover' || phase === 'over') {
        controls.push({ label: phase === 'lobby' ? 'START PARTY' : 'PLAY AGAIN', primary: true, hostAction: 'start' });
        const nextDiff = g.difficulty === 'Easy' ? 'Normal' : g.difficulty === 'Normal' ? 'Hard' : 'Easy';
        controls.push({ label: `DIFFICULTY: ${g.difficulty || 'Normal'}`, hostAction: 'difficulty', hostArgs: { value: nextDiff } });
        controls.push({ label: 'JOIN QR', openQr: true });
      } else {
        controls.push({ label: 'BACK TO LOBBY', hostAction: 'lobby' });
      }
      controls.push({ label: 'SWITCH MODE', openModes: true });
      controls.push({ label: 'FREESTYLE', modeSwitch: 'freestyle' });
    } else if (modeId === 'lanes') {
      const lanes = Array.isArray(g.lanes) ? g.lanes : [];
      const colMap = { Yellow: '#ffd21f', Red: '#ff2b5e', Blue: '#1ca4ff', Green: '#42d95c', Wild: '#24e5ff' };
      const actPips = `<div class="gh-pips">${Array.from({ length: Math.min(6, g.actions || 3) }).map((_, k) => `<span class="gh-pip ${k < (g.actionsLeft || 0) ? 'gold' : ''}"></span>`).join('')}</div>`;
      let bodyHtml = '';
      if (g.recap) {
        bodyHtml = `
          <div class="party-recap">
            <div class="recap-box"><div class="recap-val">${g.recap.requests}</div><div class="recap-lbl">CLEARED</div></div>
            <div class="recap-box"><div class="recap-val" style="color:#ffd21f">${g.recap.gold}</div><div class="recap-lbl">GOLD</div></div>
            <div class="recap-box"><div class="recap-val" style="color:#24e5ff">${g.recap.rainbow}</div><div class="recap-lbl">RAINBOW</div></div>
            <div class="recap-box"><div class="recap-val" style="color:#42d95c">${g.recap.fullClears}</div><div class="recap-lbl">FULL CLEARS</div></div>
            <div class="recap-box"><div class="recap-val" style="color:#a855f7">${g.recap.biggest}</div><div class="recap-lbl">MAX BLOCK</div></div>
          </div>`;
      } else if (phase === 'lobby') {
        bodyHtml = `<div class="gh-sub" style="margin-top:10px">Drop cards onto matching slots below to clear incoming colored blocks across all 5 lanes before any lane overflows!</div>`;
      } else {
        bodyHtml = `<div class="puzzle-lanes">${lanes.slice(0, 5).map((ln, idx) => {
          const cells = Array.isArray(ln.cells) ? ln.cells.slice(0, 5).reverse() : [];
          return `<div class="pz-lane ${ln.danger || ln.full ? 'pz-danger' : ''}">${cells.map(c => {
            if (!c) return `<div class="pz-cell"></div>`;
            const t = String(c.t || '');
            let bg = '#e2e8f0';
            if (t.includes('Lead') || t.includes('Yellow')) bg = colMap.Yellow;
            else if (t.includes('Loop') || t.includes('Red')) bg = colMap.Red;
            else if (t.includes('Beat') || t.includes('Blue')) bg = colMap.Blue;
            else if (t.includes('Bass') || t.includes('Green')) bg = colMap.Green;
            else if (t.includes('Wild') || t.includes('Rainbow')) bg = colMap.Wild;
            else if (t.includes('Gold')) bg = '#ffd21f';
            return `<div class="pz-cell" style="background:${bg}">${escapeHtml(t.replace(/Level/i, 'L').slice(0, 9))}</div>`;
          }).join('')}<div class="pz-lane-num">SLOT ${idx + 1}</div></div>`;
        }).join('')}</div>`;
      }
      const errHtml = Array.isArray(g.errors) && g.errors.length
        ? `<div class="gh-alert">SLOT ${g.errors[0].slot + 1}: ${escapeHtml(g.errors[0].text)}</div>` : '';
      hudHtml = `
        <div class="gh-row">
          <div>
            <div class="gh-kicker" style="color:#a855f7">PUZZLE ARCADE · ${g.hard ? 'FEVER MODE' : 'STANDARD'}</div>
            <div class="gh-big">SCORE ${Number(g.score || 0).toLocaleString()}</div>
          </div>
          <div style="display:flex;align-items:center;gap:14px">
            ${phase === 'play' ? actPips : ''}
            <div class="gh-pill">${escapeHtml(g.notice?.text || (g.timerLeft != null ? `${Math.ceil(g.timerLeft)}s` : g.subtitle || 'READY'))}</div>
          </div>
        </div>
        ${bodyHtml}
        ${errHtml}`;
      if (phase === 'lobby' || phase === 'over') {
        controls.push({ label: phase === 'lobby' ? 'START PUZZLE' : 'PLAY AGAIN', primary: true, hostAction: 'start' });
        if (g.hardUnlocked) controls.push({ label: g.hard ? 'MODE: FEVER' : 'MODE: NORMAL', hostAction: 'difficulty', hostArgs: { value: g.hard ? 'normal' : 'fever' } });
      } else {
        controls.push({ label: 'BACK TO LOBBY', hostAction: 'lobby' });
      }
      controls.push({ label: 'SWITCH MODE', openModes: true });
      controls.push({ label: 'FREESTYLE', modeSwitch: 'freestyle' });
    } else if (modeId === 'overdrive') {
      const ch = g.challenge;
      const fusePct = Math.round(Math.max(0, Math.min(1, Number(g.fuseFrac ?? 1))) * 100);
      const djs = Array.isArray(g.djs) ? g.djs : [];
      const promptText = phase === 'lobby'
        ? '1–4P HIGH-VOLTAGE FUSE BLITZ — PRESS START!'
        : phase === 'over'
          ? `OVERDRIVE COMPLETE · WINNER: ${g.winner || 'DJ 1'}${g.newHigh ? ' ★ NEW RECORD!' : ''}`
          : (ch?.prompt || ch?.title || g.banner?.title || g.notice?.text || 'GET READY...');
      const subText = phase === 'play' && ch?.sub ? ch.sub : (g.banner?.sub || '');
      hudHtml = `
        <div class="gh-row">
          <div>
            <div class="gh-kicker" style="color:#ff6b2b">OVERDRIVE · WAVE ${g.wave || 1} · ${escapeHtml(g.speed || 'Normal')} ${g.activeDj ? `· ${escapeHtml(g.activeDj)}'S TURN` : ''}</div>
          </div>
          <div class="gh-pill">${g.localPlayers || 1}P · ${g.lives || 3} LIVES</div>
        </div>
        <div class="od-challenge-box">
          <div>
            <div class="gh-big" style="color:#ffffff">${escapeHtml(promptText)}</div>
            ${subText ? `<div class="gh-sub" style="color:#ffd4bd">${escapeHtml(subText)}</div>` : ''}
          </div>
          ${phase === 'play' ? `<div class="od-timer">${Number(g.fuseLeft || 0).toFixed(1)}s</div>` : ''}
        </div>
        ${phase === 'play' ? `<div class="od-fuse"><div class="od-fuse-fill ${fusePct < 30 ? 'fuse-crit' : ''}" style="width:${fusePct}%"></div></div>` : ''}
        <div class="dj-strip">${djs.map(d =>
          `<div class="dj-pill ${d.active ? 'dj-active' : ''} ${!d.alive ? 'dj-out' : ''}">
            <span>${escapeHtml(d.name)} ${d.streak >= 2 ? `🔥${d.streak}` : ''}</span>
            <span style="color:#ff6b8b">${'♥'.repeat(Math.max(0, d.lives || 0))} <span style="color:#fff;margin-left:6px">${d.score || 0}</span></span>
          </div>`).join('')}</div>`;
      if (phase === 'lobby' || phase === 'over') {
        controls.push({ label: phase === 'lobby' ? 'START OVERDRIVE' : 'PLAY AGAIN', primary: true, hostAction: 'start' });
        const nextP = ((g.localPlayers || 1) % 4) + 1;
        controls.push({ label: `PLAYERS: ${g.localPlayers || 1}P`, hostAction: 'players', hostArgs: { value: String(nextP) } });
        const spd = String(g.speed || 'Normal');
        const nextSpd = spd === 'Chill' ? 'Normal' : spd === 'Normal' ? 'Turbo' : spd === 'Turbo' ? 'Insane' : 'Chill';
        controls.push({ label: `SPEED: ${spd}`, hostAction: 'speed', hostArgs: { value: nextSpd } });
        controls.push({ label: `LIVES: ${g.lives || 3}`, hostAction: 'lives', hostArgs: { value: g.lives === 3 ? '5' : '3' } });
        controls.push({ label: 'JOIN QR', openQr: true });
      } else {
        controls.push({ label: 'BACK TO LOBBY', hostAction: 'lobby' });
      }
      controls.push({ label: 'SWITCH MODE', openModes: true });
      controls.push({ label: 'FREESTYLE', modeSwitch: 'freestyle' });
    } else if (modeId === 'showdown') {
      const djs = Array.isArray(g.djs) ? g.djs : [];
      const a = g.djA;
      const b = g.djB;
      const headline = phase === 'lobby' ? '2–8 PLAYER DJ SHOWDOWN'
        : phase === 'over' ? `👑 CHAMPION: ${g.champion || 'DJ 1'}!`
        : phase === 'vote' ? `CROWD VOTE · LISTENING TO MIX ${(g.listening || 'a').toUpperCase()}`
        : phase === 'reveal' ? `BATTLE RESULT · WINNER: ${g.reveal?.winner === 'a' ? a?.name : g.reveal?.winner === 'b' ? b?.name : 'TIE!'}`
        : `${g.activeDj || 'DJ'} ON THE DECKS · ${g.theme || 'FREESTYLE'}`;
      const renderMixThumbs = (arr) => Array.isArray(arr) && arr.length
        ? `<div class="sd-thumbs">${arr.slice(0, 5).map(c => c?.image ? `<img src="${artUrl(c.image)}" alt=""/>` : '').join('')}</div>`
        : '';
      const vsHtml = (a && b && phase !== 'lobby')
        ? `<div class="sd-vs">
            <div class="sd-card ${phase === 'builda' || (phase === 'vote' && g.listening === 'a') ? 'sd-live' : ''} ${g.reveal?.winner === 'a' ? 'sd-win' : ''}">
              <div style="display:flex;align-items:center;justify-content:space-between">
                <span class="gh-kicker" style="color:#ec4899">DJ A · ${a.score || 0} PTS</span>
                ${(phase === 'builda' || (phase === 'vote' && g.listening === 'a')) ? '<span class="sd-onair">ON AIR ♪</span>' : ''}
              </div>
              <div style="font-size:22px;font-weight:900">${escapeHtml(a.name)}</div>
              <div class="gh-sub">Votes: ${g.votesA || 0} · Hype 🔥 ${g.hypeA || 0}${g.reveal ? ` · Round +${g.reveal.scoreA}` : ''}</div>
              ${renderMixThumbs(g.mixA)}
            </div>
            <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px">
              <div class="gh-pill">VS</div>
              <div style="font-size:24px;font-weight:900">${Math.ceil(g.timeLeft || 0)}s</div>
            </div>
            <div class="sd-card ${phase === 'buildb' || (phase === 'vote' && g.listening === 'b') ? 'sd-live' : ''} ${g.reveal?.winner === 'b' ? 'sd-win' : ''}" style="text-align:right">
              <div style="display:flex;align-items:center;justify-content:space-between;flex-direction:row-reverse">
                <span class="gh-kicker" style="color:#24e5ff">DJ B · ${b.score || 0} PTS</span>
                ${(phase === 'buildb' || (phase === 'vote' && g.listening === 'b')) ? '<span class="sd-onair" style="background:#24e5ff;color:#06070c">ON AIR ♪</span>' : ''}
              </div>
              <div style="font-size:22px;font-weight:900">${escapeHtml(b.name)}</div>
              <div class="gh-sub">Votes: ${g.votesB || 0} · Hype 🔥 ${g.hypeB || 0}${g.reveal ? ` · Round +${g.reveal.scoreB}` : ''}</div>
              <div style="display:flex;justify-content:flex-end">${renderMixThumbs(g.mixB)}</div>
            </div>
          </div>`
        : `<div class="dj-strip">${djs.slice(0, 8).map(d =>
            `<div class="dj-pill"><span>${escapeHtml(d.name)}</span><span>${d.wins || 0}W · ${d.score || 0} PTS</span></div>`).join('')}</div>`;
      hudHtml = `
        <div class="gh-row">
          <div>
            <div class="gh-kicker" style="color:#ec4899">SHOWDOWN · BATTLE ${g.battleNum || 1}/${g.battleTotal || 1} ${g.twist ? `· TWIST: ${escapeHtml(g.twist)}` : ''}</div>
            <div class="gh-big">${escapeHtml(headline)}</div>
          </div>
          <div class="gh-pill">${g.localPlayers || 2}P · ${g.setTime || 45}s · ${g.rounds || 1} RND</div>
        </div>
        ${vsHtml}`;
      if (phase === 'lobby' || phase === 'over') {
        controls.push({ label: phase === 'lobby' ? 'START SHOWDOWN' : 'NEW TOURNAMENT', primary: true, hostAction: 'start' });
        const nextP = (g.localPlayers || 2) >= 8 ? 2 : (g.localPlayers || 2) + 1;
        controls.push({ label: `PLAYERS: ${g.localPlayers || 2}P`, hostAction: 'players', hostArgs: { value: String(nextP) } });
        const nextTime = g.setTime === 30 ? 45 : g.setTime === 45 ? 60 : 30;
        controls.push({ label: `SET: ${g.setTime || 45}s`, hostAction: 'settime', hostArgs: { value: String(nextTime) } });
        controls.push({ label: 'JOIN QR', openQr: true });
      } else if (phase === 'builda' || phase === 'buildb') {
        controls.push({ label: 'LOCK MIX EARLY', primary: true, hostAction: 'lock' });
        controls.push({ label: 'HYPE 🔥', hostAction: 'hype', hostArgs: { value: 'fire' } });
        controls.push({ label: 'HYPE ⚡', hostAction: 'hype', hostArgs: { value: 'drop' } });
      } else if (phase === 'vote') {
        controls.push({ label: 'LISTEN A', hostAction: 'listen', hostArgs: { value: 'a' } });
        controls.push({ label: 'LISTEN B', hostAction: 'listen', hostArgs: { value: 'b' } });
        controls.push({ label: 'VOTE A', primary: true, hostAction: 'vote', hostArgs: { value: 'a' } });
        controls.push({ label: 'VOTE B', primary: true, hostAction: 'vote', hostArgs: { value: 'b' } });
        controls.push({ label: 'FINISH VOTE', hostAction: 'finishvote' });
      }
      if (phase !== 'lobby') controls.push({ label: 'BACK TO LOBBY', hostAction: 'lobby' });
      controls.push({ label: 'SWITCH MODE', openModes: true });
      controls.push({ label: 'FREESTYLE', modeSwitch: 'freestyle' });
    } else if (modeId === 'mixgrid') {
      const lv = g.level;
      const goalItems = Array.isArray(g.goal?.items) ? g.goal.items : [];
      const gridRows = Array.isArray(g.grid) ? g.grid : [];
      const cols = gridRows[0]?.length || 0;
      const goalsHtml = goalItems.length
        ? `<div class="mg-goals">${goalItems.map(it =>
            `<span class="mg-goal-chip ${it.cur >= it.target ? 'done' : ''}">${escapeHtml(it.label)}: ${it.cur}/${it.target}</span>`).join('')}</div>`
        : `<div class="gh-sub">${escapeHtml(lv?.sub || 'Select a level and press START LEVEL — couch guests can also draw paths via JOIN QR!')}</div>`;
      const gridHtml = cols > 0
        ? `<div class="mg-grid" style="grid-template-columns:repeat(${cols},40px)">${gridRows.flat().map(cell => {
            if (!cell) return `<div class="mg-cell" style="opacity:0.1"></div>`;
            const bc = cell.tg ? '#ffd21f' : cell.card ? '#42d95c' : 'rgba(255,255,255,0.22)';
            const bg = cell.card ? 'rgba(66,217,92,0.24)' : cell.tg ? 'rgba(255,210,31,0.16)' : 'rgba(255,255,255,0.06)';
            return `<div class="mg-cell" style="border-color:${bc};background:${bg}">${escapeHtml((cell.t || '').slice(0, 3))}</div>`;
          }).join('')}</div>`
        : '';
      hudHtml = `
        <div class="mg-layout">
          <div>
            <div class="gh-kicker" style="color:#42d95c">MIXGRID · LEVEL ${(g.levelIdx || 0) + 1} · ROUND ${g.round || 1}/${g.rounds || 1}${g.mult > 1 ? ` · ×${g.mult}` : ''}</div>
            <div class="gh-big">${escapeHtml(lv?.name || 'MIXGRID')} · ${Number(g.score || 0).toLocaleString()}</div>
            ${goalsHtml}
          </div>
          ${gridHtml}
        </div>`;
      if (phase === 'lobby' || phase === 'over') {
        controls.push({ label: phase === 'lobby' ? 'START LEVEL' : 'RETRY LEVEL', primary: true, hostAction: 'start' });
        if ((g.levelIdx || 0) > 0) controls.push({ label: '◀ PREV LEVEL', hostAction: 'level', hostArgs: { arg: String((g.levelIdx || 0) - 1) } });
        controls.push({ label: 'NEXT LEVEL ▶', hostAction: 'level', hostArgs: { arg: String((g.levelIdx || 0) + 1) } });
        controls.push({ label: 'JOIN QR', openQr: true });
      } else {
        controls.push({ label: 'RESTART LEVEL', hostAction: 'retry' });
        controls.push({ label: 'JOIN QR', openQr: true });
      }
      controls.push({ label: 'SWITCH MODE', openModes: true });
      controls.push({ label: 'FREESTYLE', modeSwitch: 'freestyle' });
    }

    if (hud.dataset.sig !== hudHtml) {
      hud.dataset.sig = hudHtml;
      hud.innerHTML = hudHtml;
    }

    const ctrlSig = controls.map(c => c.label).join('|');
    if (ctrl.dataset.sig !== ctrlSig) {
      ctrl.dataset.sig = ctrlSig;
      ctrl.innerHTML = controls.map((c, idx) =>
        `<button class="gc-btn ${c.primary ? 'gc-primary' : ''}" data-gc-idx="${idx}">${escapeHtml(c.label)}</button>`
      ).join('');
      ctrl._defs = controls;
      gcBtns = Array.from(ctrl.querySelectorAll('.gc-btn'));
      gcBtns.forEach((btn, idx) => btn.addEventListener('click', () => runGameControl(idx)));
      if (zone === 'gctrl') {
        gcIdx = Math.max(0, Math.min(gcBtns.length - 1, gcIdx));
        setFocusEl(gcBtns[gcIdx] || null);
      }
    } else {
      ctrl._defs = controls;
    }
  }

  function runGameControl(idx) {
    const def = $('game-controls')?._defs?.[idx];
    if (!def) return;
    if (def.openQr) { openQrModal(); return; }
    if (def.openModes) { openModesModal(); return; }
    if (def.modeSwitch) {
      switchGameMode(def.modeSwitch);
    } else if (def.hostAction) {
      apiRequest('POST', '/api/host', { action: def.hostAction, args: def.hostArgs || {} }).then(r => {
        if (r.status === 200) {
          showToast(def.label);
          pollOnce(true);
        } else {
          showToast(r.json?.error || 'ACTION FAILED');
        }
      });
    }
  }

  function switchGameMode(modeId) {
    apiRequest('POST', '/api/mode', { mode: modeId, options: {} }).then(r => {
      if (r.status === 200) {
        const lbl = MODE_META[modeId]?.label || modeId.toUpperCase();
        showToast(`${lbl} MODE`);
        closeAllModals();
        pollOnce(true).then(() => {
          if (modeId !== 'freestyle' && gcBtns.length > 0) {
            zone = 'gctrl';
            gcIdx = 0;
            updateStageFocus();
          }
        });
      } else {
        showToast(r.json?.error || 'COULD NOT SWITCH MODE');
      }
    });
  }

  // ---- NATIVE MODE PICKER MODAL (ZERO-REFLOW O(1) GRID, SUPPORTS CLASSIC DROPMIX MODE) ----
  function openModesModal() {
    zone = 'modal-modes';
    stopAnimLoop();
    const isClassic = Boolean(tvSettings.classicDropMixMode);
    const grid = $('modes-grid');
    if (grid) grid.classList.toggle('classic-modes', isClassic);
    const allTiles = Array.from(document.querySelectorAll('#modes-grid .mode-tile'));
    allTiles.forEach(t => {
      const id = t.dataset.modeId || '';
      const hide = isClassic && !CLASSIC_TV_MODES.has(id);
      t.classList.toggle('hidden', hide);
    });
    modeTiles = allTiles.filter(t => !t.classList.contains('hidden'));
    const curMode = String(lastStatus?.mode || 'freestyle').toLowerCase();
    modeTileIdx = 0;
    modeTiles.forEach((t, idx) => {
      const isCur = t.dataset.modeId === curMode;
      t.classList.toggle('mode-active', isCur);
      if (isCur) modeTileIdx = idx;
    });
    $('modal-modes').classList.remove('hidden');
    setFocusEl(modeTiles[modeTileIdx] || null, false);
  }

  function handleModesKey(key) {
    if (key === 'back') { closeAllModals(); return; }
    if (!modeTiles.length) return;
    const cols = 4;
    if (key === 'left') { modeTileIdx = (modeTileIdx - 1 + modeTiles.length) % modeTiles.length; setFocusEl(modeTiles[modeTileIdx], false); return; }
    if (key === 'right') { modeTileIdx = (modeTileIdx + 1) % modeTiles.length; setFocusEl(modeTiles[modeTileIdx], false); return; }
    if (key === 'down') {
      if (modeTiles.length === 5) modeTileIdx = modeTileIdx < 4 ? 4 : 0;
      else modeTileIdx = (modeTileIdx + cols) % modeTiles.length;
      setFocusEl(modeTiles[modeTileIdx], false);
      return;
    }
    if (key === 'up') {
      if (modeTiles.length === 5) modeTileIdx = modeTileIdx === 4 ? 0 : 4;
      else modeTileIdx = (modeTileIdx - cols + modeTiles.length) % modeTiles.length;
      setFocusEl(modeTiles[modeTileIdx], false);
      return;
    }
    if (key === 'ok') {
      const id = modeTiles[modeTileIdx]?.dataset.modeId;
      if (!id || id === 'close') { closeAllModals(); return; }
      switchGameMode(id);
    }
  }

  // Non-overlapping polling loop (zero-overhead in-memory read in Standalone mode!)
  let pollInFlight = false;
  let pollTimer = null;
  let vuPollInFlight = false;
  let lastRemoteVuPollMs = 0;

  async function pollOnce(force = false) {
    if (pollInFlight) return;
    if (!force && isModalPaused()) return;
    pollInFlight = true;
    try {
      if (activeMode === 'standalone' && boot.standaloneReady && hasNative && typeof window.OMTv.getLocalStatus === 'function') {
        if (typeof window.OMTv.clearCompanionAudio === 'function') window.OMTv.clearCompanionAudio();
        const raw = window.OMTv.getLocalStatus();
        if (raw) {
          const parsed = JSON.parse(raw);
          const wasOff = !connected;
          connected = true;
          renderStatus(parsed);
          if (wasOff) showToast('STANDALONE ENGINE READY');
          return;
        }
      }

      const base = getActiveBaseUrl();
      if (!base) {
        connected = false;
        if (hasNative && typeof window.OMTv.clearCompanionAudio === 'function') window.OMTv.clearCompanionAudio();
        updateModeHud();
        return;
      }
      const statusPath = activeMode === 'companion'
        ? `/api/wear/status?tv=1&tvReady=${boot.standaloneReady ? 1 : 0}`
        : '/api/wear/status';
      const res = await apiRequest('GET', statusPath);
      if (res.status === 200 && res.json) {
        const wasOff = !connected;
        connected = true;
        if (activeMode === 'companion' && hasNative && typeof window.OMTv.syncCompanionAudio === 'function') {
          window.OMTv.syncCompanionAudio(res.text || '');
        }
        renderStatus(res.json);
        if (wasOff) showToast(activeMode === 'standalone' ? 'STANDALONE ENGINE READY' : `CONNECTED TO ${phoneHost}`);
      } else {
        connected = false;
        if (hasNative && typeof window.OMTv.clearCompanionAudio === 'function') window.OMTv.clearCompanionAudio();
        updateModeHud();
      }
    } catch {
      connected = false;
      updateModeHud();
    } finally {
      pollInFlight = false;
    }
  }

  function scheduleNextPoll() {
    clearTimeout(pollTimer);
    const delay = (activeMode === 'standalone' && boot.standaloneReady) ? 350 : 180;
    pollTimer = setTimeout(async () => {
      if (!isModalPaused()) await pollOnce();
      scheduleNextPoll();
    }, delay);
  }

  async function sendAction(payload, quiet = false) {
    const res = await apiRequest('POST', '/api/wear/action', payload);
    if (res.status === 200 && res.json) {
      if (!quiet && res.json.message) showToast(res.json.message);
      pollOnce();
      return true;
    }
    if (!quiet) showToast('NOT CONNECTED');
    return false;
  }

  // ---- STAGE FOCUS (O(1)) ----
  function updateStageFocus() {
    if (zone === 'slots') {
      setFocusEl(slotCols[slotIndex] || null);
    } else if (zone === 'tempo') {
      setFocusEl($('hud-tempo-pill') || null);
    } else if (zone === 'gctrl') {
      gcIdx = Math.max(0, Math.min(gcBtns.length - 1, gcIdx));
      setFocusEl(gcBtns[gcIdx] || null);
    } else if (zone === 'dock') {
      setFocusEl(dockBtns[dockIndex] || null);
    }
    updateNowPlayingDisplay();
  }

  function triggerDockAction(action) {
    switch (action) {
      case 'dropmix':
        triggerDropFlash();
        sendAction({ action: 'dropmix' });
        break;
      case 'modes':
        openModesModal();
        break;
      case 'clear':
        sendAction({ action: 'clearall' });
        break;
      case 'visualizer':
        openVisualizer();
        break;
      case 'library':
        openLibraryModal();
        break;
      case 'surprise':
        sendAction({ action: 'surprise' });
        break;
      case 'mute':
        sendAction({ action: 'muteall' });
        break;
      case 'qr':
        openQrModal();
        break;
      case 'settings':
        openSettingsModal();
        break;
      case 'setup':
        openSetupModal();
        break;
    }
  }

  // ---- PARTY VISUALIZER (4 REDESIGNED 4K AUDIOVISUAL MODES) ----
  function applyVizThemeUi() {
    const el = $('visualizer-view');
    const chip = $('viz-theme-chip');
    const name = VIZ_THEMES[vizThemeIdx] || VIZ_THEMES[0];
    if (chip) chip.textContent = name;
    if (el) el.classList.toggle('viz-gallery', vizThemeIdx === 3);
  }

  function cycleVizTheme(dir) {
    vizThemeIdx = (vizThemeIdx + dir + VIZ_THEMES.length) % VIZ_THEMES.length;
    try { localStorage.setItem('om_tv_viz_theme', String(vizThemeIdx)); } catch { }
    applyVizThemeUi();
    showToast(`VISUALIZER: ${VIZ_THEMES[vizThemeIdx]}`, 1600);
  }

  function openVisualizer() {
    zone = 'visualizer';
    applyVizThemeUi();
    $('visualizer-view').classList.remove('hidden');
    resizeVizCanvas();
    requestAnimationFrame(measureVizDock);
  }

  function closeVisualizer() {
    $('visualizer-view').classList.add('hidden');
    vizDockGeom = null;
    zone = 'dock';
    updateStageFocus();
  }

  function resizeVizCanvas() {
    const c = $('viz-canvas');
    if (!c) return;
    c.width = window.innerWidth;
    c.height = window.innerHeight;
    if (zone === 'visualizer') requestAnimationFrame(measureVizDock);
  }

  // ---- COMPACT SLOT CONTROL MODAL (2D O(1) NAVIGATION + CLICKABLE BIG ART!) ----
  function openSlotModal(pad) {
    openSlotPad = pad;
    zone = 'modal-slot';
    const hasCard = Boolean(lastStatus?.slots?.[pad]?.hasCard);
    slotRowIdx = hasCard ? 1 : 0; // Start focused on Volume slider; press UP to focus Art for Full Screen!
    slotColIdx = 0;
    $('modal-slot').classList.remove('hidden');
    refreshSlotModalContent();
  }

  function openBigArtModal(pad) {
    const s = lastStatus?.slots?.[pad];
    if (!s || !s.hasCard) return;
    artFullPad = pad;
    zone = 'modal-art-full';
    renderBigArtModal();
    $('modal-art-full').classList.remove('hidden');
  }

  function renderBigArtModal() {
    const s = lastStatus?.slots?.[artFullPad];
    if (!s || !s.hasCard) { closeBigArtModal(); return; }
    const ts = getCardSlotStyle(s.type, artFullPad);
    const modal = $('modal-art-full');
    modal.style.setProperty('--af-c1', ts.c1);
    modal.style.setProperty('--af-c2', ts.c2);
    modal.style.setProperty('--af-rgb', ts.rgb1);
    modal.style.setProperty('--af-rgb2', ts.rgb2);

    $('af-img').src = artUrl(s.image);
    $('af-badge').textContent = `SLOT ${artFullPad + 1} · ${(s.type || '').toUpperCase()} · LEVEL ${s.power || 1}`;
    $('af-song').textContent = s.name || 'UNKNOWN';
    $('af-artist').textContent = s.artist || '';
    const cleanKey = (s.key && s.key !== 'None') ? `${s.key} ${(s.mode && s.mode !== 'None') ? s.mode : ''}`.trim() : '';
    $('af-meta').textContent = [s.bpm ? `${s.bpm} BPM` : '', cleanKey, s.genres, s.year].filter(Boolean).join('  ·  ');
    $('af-pack').textContent = s.pack ? `PLAYLIST PACK: ${s.pack.toUpperCase()}` : '';
    $('af-credit').textContent = s.illustrator ? `CARD ARTWORK BY ${s.illustrator.toUpperCase()}` : '';
  }

  function closeBigArtModal() {
    $('modal-art-full').classList.add('hidden');
    openSlotPad = artFullPad;
    zone = 'modal-slot';
    refreshSlotModalContent();
  }

  function handleBigArtKey(key) {
    if (key === 'back' || key === 'ok') { closeBigArtModal(); return; }
    if (key === 'left' || key === 'right') {
      const slots = lastStatus?.slots || [];
      const activePads = [];
      for (let i = 0; i < 5; i++) if (slots[i]?.hasCard) activePads.push(i);
      if (activePads.length > 1) {
        const cur = activePads.indexOf(artFullPad);
        const dir = key === 'right' ? 1 : -1;
        artFullPad = activePads[(cur + dir + activePads.length) % activePads.length];
        renderBigArtModal();
      }
    }
  }

  function applySlotModalFocus() {
    if (!slotRows.length) return;
    slotRowIdx = Math.max(0, Math.min(slotRows.length - 1, slotRowIdx));
    const row = slotRows[slotRowIdx];
    slotColIdx = Math.max(0, Math.min(row.length - 1, slotColIdx));
    setFocusEl(row[slotColIdx], false);
  }

  function refreshSlotModalContent() {
    const s = lastStatus?.slots?.[openSlotPad];
    const artBtn = $('sm-art-btn');
    const art = $('sm-art');
    const ctrl = $('sm-controls');
    if (s && s.hasCard) {
      const url = artUrl(s.image);
      artBtn.classList.remove('hidden');
      if (art.dataset.src !== url) { art.dataset.src = url; art.src = url; }
      $('sm-badge').textContent = `SLOT ${openSlotPad + 1} · ${(s.type || '').toUpperCase()} · L${s.power || 1}`;
      $('sm-song').textContent = s.name || 'UNKNOWN';
      $('sm-artist').textContent = s.artist || '';
      const cleanKey = (s.key && s.key !== 'None') ? `${s.key} ${(s.mode && s.mode !== 'None') ? s.mode : ''}`.trim() : '';
      $('sm-details').textContent = [s.bpm ? `${s.bpm} BPM` : '', cleanKey, s.genres, s.year].filter(Boolean).join(' · ');
      $('sm-credit').textContent = [s.pack ? `Pack: ${s.pack}` : '', s.illustrator ? `Art: ${s.illustrator}` : ''].filter(Boolean).join('  |  ');

      let sliderHtml = '';
      if (s.isDualWild && Array.isArray(s.partLabels)) {
        const pv = s.partVols || [0.683, 0.683];
        for (let p = 0; p < 2; p++) {
          const pct = Math.round(Math.min(1, Math.max(0, Number(pv[p] || 0))) * 100);
          sliderHtml += `
            <div class="sm-row" data-sm="partvol" data-part="${p}">
              <span>WILD ${s.partLabels[p]} (◀ ▶)</span>
              <div class="sm-slider-wrap">
                <div class="sm-bar"><div class="sm-bar-fill" style="width:${pct}%"></div></div>
                <span>${pct}%</span>
              </div>
            </div>`;
        }
      } else {
        const pct = s.muted ? 0 : Math.round(Math.min(1, Math.max(0, Number(s.vol ?? 0.683))) * 100);
        sliderHtml += `
          <div class="sm-row" data-sm="vol">
            <span>VOLUME (◀ ▶)</span>
            <div class="sm-slider-wrap">
              <div class="sm-bar"><div class="sm-bar-fill" style="width:${pct}%"></div></div>
              <span>${pct}%</span>
            </div>
          </div>`;
      }
      ctrl.innerHTML = `${sliderHtml}
        <div class="sm-btn-grid">
          <button class="sm-btn" data-sm="mute">${s.muted ? 'UNMUTE' : 'MUTE'}</button>
          <button class="sm-btn" data-sm="solo">SOLO SLOT</button>
          <button class="sm-btn" data-sm="unmuteall">UNMUTE ALL</button>
          <button class="sm-btn sm-danger" data-sm="clear">CLEAR SLOT</button>
          <button class="sm-btn sm-full" data-sm="close">CLOSE</button>
        </div>`;

      const sliders = Array.from(ctrl.querySelectorAll('.sm-row'));
      const btns = Array.from(ctrl.querySelectorAll('.sm-btn'));
      slotRows = [
        [artBtn],
        ...sliders.map(el => [el]),
        [btns[0], btns[1]],
        [btns[2], btns[3]],
        [btns[4]],
      ].map(r => r.filter(Boolean)).filter(r => r.length);
    } else {
      artBtn.classList.add('hidden');
      art.src = '';
      art.dataset.src = '';
      $('sm-badge').textContent = `SLOT ${openSlotPad + 1} · ${SLOT_DEFAULTS[openSlotPad].label}`;
      $('sm-song').textContent = 'EMPTY SLOT';
      $('sm-artist').textContent = 'Place a card on the board or browse 30 Packs.';
      $('sm-details').textContent = '';
      $('sm-credit').textContent = '';
      ctrl.innerHTML = `
        <div class="sm-btn-grid">
          <button class="sm-btn sm-full" data-sm="pickcard">BROWSE 30 PACKS FOR SLOT ${openSlotPad + 1}</button>
          <button class="sm-btn sm-full" data-sm="close">CLOSE</button>
        </div>`;
      const btns = Array.from(ctrl.querySelectorAll('.sm-btn'));
      slotRows = btns.map(b => [b]);
    }
    applySlotModalFocus();
  }

  function handleSlotModalKey(key) {
    if (key === 'back') { closeAllModals(); return; }
    if (!slotRows.length) return;
    if (key === 'up') { slotRowIdx = (slotRowIdx - 1 + slotRows.length) % slotRows.length; applySlotModalFocus(); return; }
    if (key === 'down') { slotRowIdx = (slotRowIdx + 1) % slotRows.length; applySlotModalFocus(); return; }

    const row = slotRows[slotRowIdx] || [];
    const cur = row[Math.min(slotColIdx, row.length - 1)];
    const act = cur?.dataset.sm;
    const s = lastStatus?.slots?.[openSlotPad];

    if (key === 'left' || key === 'right') {
      if ((act === 'vol' || act === 'partvol') && s) {
        const step = key === 'right' ? 0.08 : -0.08;
        if (act === 'partvol') {
          const part = Number(cur.dataset.part);
          const curVal = Number(s.partVols?.[part] ?? 0.683);
          const next = Math.max(0, Math.min(1, curVal + step));
          sendAction({ action: 'slotvol', slot: openSlotPad, part, value: next }, true);
        } else {
          const curVal = Number(s.vol ?? 0.683);
          const next = Math.max(0, Math.min(1, curVal + step));
          sendAction({ action: 'slotvol', slot: openSlotPad, value: next }, true);
        }
        return;
      }
      if (row.length > 1) {
        slotColIdx = (slotColIdx + (key === 'right' ? 1 : -1) + row.length) % row.length;
        applySlotModalFocus();
      }
      return;
    }

    if (key === 'ok') {
      if (act === 'bigart') openBigArtModal(openSlotPad);
      else if (act === 'mute') sendAction({ action: 'muteslot', slot: openSlotPad });
      else if (act === 'solo') sendAction({ action: 'soloslot', slot: openSlotPad });
      else if (act === 'unmuteall') sendAction({ action: 'unmuteall' });
      else if (act === 'clear') {
        apiRequest('POST', '/api/digital/clear', { pad: openSlotPad }).then(() => {
          showToast(`SLOT ${openSlotPad + 1} CLEARED`);
          pollOnce();
          closeAllModals();
        });
      } else if (act === 'pickcard') {
        libTargetSlot = openSlotPad;
        libTab = 'packs';
        libSelectedPack = null;
        closeAllModals();
        openLibraryModal(true);
      } else if (act === 'close') {
        closeAllModals();
      }
    }
  }

  // ---- TV AUDIO, SUBWOOFER BASS & DISPLAY SETTINGS MODAL ----
  function bassPresetLabel(db) {
    const v = Math.round(db);
    if (v <= 0) return 'OFF (0 dB)';
    if (v <= 3) return `SUBTLE (+${v} dB)`;
    if (v <= 6) return `WARM (+${v} dB)`;
    if (v <= 9) return `SEAT SHAKER (+${v} dB)`;
    return `MAX SUB (+${v} dB)`;
  }

  function pushAudioSettingsDebounced() {
    clearTimeout(settingsPostTimer);
    settingsPostTimer = setTimeout(() => {
      apiRequest('POST', '/api/settings', {
        music: Number(tvSettings.music.toFixed(2)),
        effects: Number(tvSettings.effects.toFixed(2)),
        vocalBoostDb: Number(tvSettings.vocalBoostDb.toFixed(1)),
        bassBoostDb: Number(tvSettings.bassBoostDb.toFixed(1)),
      });
    }, 80);
  }

  function openSettingsModal() {
    zone = 'modal-settings';
    settingsRowIdx = 0;
    settingsColIdx = 0;
    $('modal-settings').classList.remove('hidden');
    renderSettingsModal();
    // Refresh exact values from host if available
    apiRequest('GET', '/api/settings').then(r => {
      if (r.status === 200 && r.json && zone === 'modal-settings') {
        if (typeof r.json.music === 'number') tvSettings.music = r.json.music;
        if (typeof r.json.effects === 'number') tvSettings.effects = r.json.effects;
        if (typeof r.json.vocalBoostDb === 'number') tvSettings.vocalBoostDb = r.json.vocalBoostDb;
        if (typeof r.json.bassBoostDb === 'number') tvSettings.bassBoostDb = r.json.bassBoostDb;
        if (typeof r.json.classicDropMixMode === 'boolean') {
          tvSettings.classicDropMixMode = r.json.classicDropMixMode;
          try { localStorage.setItem('om_tv_classic_mode', tvSettings.classicDropMixMode ? '1' : '0'); } catch { }
        }
        renderSettingsModal();
      }
    });
  }

  function renderSettingsModal() {
    const list = $('settings-list');
    const bassDb = Math.round(tvSettings.bassBoostDb);
    const bassPct = Math.round((bassDb / 12) * 100);
    const musPct = Math.round(tvSettings.music * 100);
    const fxPct = Math.round(tvSettings.effects * 100);
    const vocDb = Math.round(tvSettings.vocalBoostDb);
    const vocPct = Math.round((vocDb / 9) * 100);

    const subTag = $('set-sub-tag');
    if (subTag) subTag.textContent = bassDb > 0 ? `SUB-BASS +${bassDb} dB` : 'SUB-BASS OFF';

    const scaleLbl = tvSettings.uiScale === 'compact' ? 'COMPACT' : tvSettings.uiScale === 'large' ? 'LARGE' : 'AUTO FIT';
    const overLbl = tvSettings.overscan === 'tight' ? 'TIGHT' : tvSettings.overscan === 'wide' ? 'OVERSCAN SAFE' : 'AUTO';
    const vizLbl = tvSettings.vizIdleSec === 0 ? 'OFF' : tvSettings.vizIdleSec >= 180 ? '3 MIN' : `${tvSettings.vizIdleSec} SEC`;
    const classicLbl = tvSettings.classicDropMixMode ? 'ON · 4 CLASSIC' : 'OFF · ALL 7';

    list.innerHTML = `
      <div class="set-row set-bass-row" data-set="bass">
        <div class="set-info">
          <div class="set-name">SUBWOOFER BASS HEAVINESS</div>
          <div class="set-hint">Deep 78 Hz under-seat rumble + anti-mud clarity so vocals stay crisp</div>
        </div>
        <div class="set-val-wrap">
          <div class="set-bar"><div class="set-bar-fill bass-fill" style="width:${bassPct}%"></div></div>
          <span class="set-val">${bassPresetLabel(bassDb)}</span>
        </div>
      </div>
      <div class="set-row" data-set="music">
        <div class="set-info">
          <div class="set-name">MUSIC VOLUME</div>
          <div class="set-hint">Master DropMix card stem level</div>
        </div>
        <div class="set-val-wrap">
          <div class="set-bar"><div class="set-bar-fill" style="width:${musPct}%"></div></div>
          <span class="set-val">${musPct}%</span>
        </div>
      </div>
      <div class="set-row" data-set="effects">
        <div class="set-info">
          <div class="set-name">EFFECTS &amp; ANNOUNCER</div>
          <div class="set-hint">UI clicks, badges, and game mode voices</div>
        </div>
        <div class="set-val-wrap">
          <div class="set-bar"><div class="set-bar-fill" style="width:${fxPct}%"></div></div>
          <span class="set-val">${fxPct}%</span>
        </div>
      </div>
      <div class="set-row" data-set="vocal">
        <div class="set-info">
          <div class="set-name">VOCAL CLARITY BOOST</div>
          <div class="set-hint">Lifts Lead vocals above heavy beats &amp; sub-bass</div>
        </div>
        <div class="set-val-wrap">
          <div class="set-bar"><div class="set-bar-fill" style="width:${vocPct}%"></div></div>
          <span class="set-val">+${vocDb} dB</span>
        </div>
      </div>
      <div class="set-row" data-set="classic">
        <div class="set-info">
          <div class="set-name">CLASSIC DROPMIX MODE</div>
          <div class="set-hint">Show only Freestyle, Puzzle, Party &amp; Clash (Versus) — hide extra modes</div>
        </div>
        <div class="set-val-wrap"><span class="set-val">◀ ${classicLbl} ▶</span></div>
      </div>
      <div class="set-row" data-set="scale">
        <div class="set-info">
          <div class="set-name">TV UI SIZE</div>
          <div class="set-hint">Scale cards &amp; text for any TV screen size</div>
        </div>
        <div class="set-val-wrap"><span class="set-val">◀ ${scaleLbl} ▶</span></div>
      </div>
      <div class="set-row" data-set="overscan">
        <div class="set-info">
          <div class="set-name">TV EDGE SAFE MARGIN</div>
          <div class="set-hint">Prevents edge cutoff on older TVs with overscan</div>
        </div>
        <div class="set-val-wrap"><span class="set-val">◀ ${overLbl} ▶</span></div>
      </div>
      <div class="set-row" data-set="vizidle">
        <div class="set-info">
          <div class="set-name">VISUALIZER SCREENSAVER</div>
          <div class="set-hint">Auto-launch 4K Party Visualizer while idle</div>
        </div>
        <div class="set-val-wrap"><span class="set-val">◀ ${vizLbl} ▶</span></div>
      </div>
      <div class="set-btn-row">
        <button class="set-btn" data-set="open-setup">CONNECTION &amp; BLE SETUP</button>
        <button class="set-btn" data-set="close">CLOSE</button>
      </div>
    `;

    const rows = Array.from(list.querySelectorAll('.set-row'));
    const btns = Array.from(list.querySelectorAll('.set-btn'));
    settingsRows = [
      ...rows.map(r => [r]),
      btns,
    ].filter(r => r.length);
    applySettingsFocus();
  }

  function applySettingsFocus() {
    if (!settingsRows.length) return;
    settingsRowIdx = Math.max(0, Math.min(settingsRows.length - 1, settingsRowIdx));
    const row = settingsRows[settingsRowIdx];
    settingsColIdx = Math.max(0, Math.min(row.length - 1, settingsColIdx));
    setFocusEl(row[settingsColIdx], true);
  }

  function handleSettingsKey(key) {
    if (key === 'back') { closeAllModals(); return; }
    if (!settingsRows.length) return;
    if (key === 'up') { settingsRowIdx = (settingsRowIdx - 1 + settingsRows.length) % settingsRows.length; applySettingsFocus(); return; }
    if (key === 'down') { settingsRowIdx = (settingsRowIdx + 1) % settingsRows.length; applySettingsFocus(); return; }

    const row = settingsRows[settingsRowIdx] || [];
    const cur = row[Math.min(settingsColIdx, row.length - 1)];
    const act = cur?.dataset.set;

    if (key === 'left' || key === 'right') {
      const dir = key === 'right' ? 1 : -1;
      if (act === 'bass') {
        tvSettings.bassBoostDb = Math.max(0, Math.min(12, Math.round(tvSettings.bassBoostDb) + dir));
        pushAudioSettingsDebounced();
        renderSettingsModal();
      } else if (act === 'music') {
        tvSettings.music = Math.max(0, Math.min(1, Math.round(tvSettings.music * 20 + dir) / 20));
        pushAudioSettingsDebounced();
        renderSettingsModal();
      } else if (act === 'effects') {
        tvSettings.effects = Math.max(0, Math.min(1, Math.round(tvSettings.effects * 20 + dir) / 20));
        pushAudioSettingsDebounced();
        renderSettingsModal();
      } else if (act === 'vocal') {
        tvSettings.vocalBoostDb = Math.max(0, Math.min(9, Math.round(tvSettings.vocalBoostDb) + dir));
        pushAudioSettingsDebounced();
        renderSettingsModal();
      } else if (act === 'classic') {
        tvSettings.classicDropMixMode = !tvSettings.classicDropMixMode;
        try { localStorage.setItem('om_tv_classic_mode', tvSettings.classicDropMixMode ? '1' : '0'); } catch { }
        apiRequest('POST', '/api/settings', { classicDropMixMode: tvSettings.classicDropMixMode });
        renderSettingsModal();
        showToast(tvSettings.classicDropMixMode ? 'CLASSIC DROPMIX MODE: ON' : 'CLASSIC DROPMIX MODE: OFF');
      } else if (act === 'scale') {
        const opts = ['compact', 'auto', 'large'];
        const i = (opts.indexOf(tvSettings.uiScale) + dir + opts.length) % opts.length;
        tvSettings.uiScale = opts[i];
        try { localStorage.setItem('om_tv_scale', tvSettings.uiScale); } catch { }
        applyTvDisplayPrefs();
        renderSettingsModal();
      } else if (act === 'overscan') {
        const opts = ['tight', 'auto', 'wide'];
        const i = (opts.indexOf(tvSettings.overscan) + dir + opts.length) % opts.length;
        tvSettings.overscan = opts[i];
        try { localStorage.setItem('om_tv_overscan', tvSettings.overscan); } catch { }
        applyTvDisplayPrefs();
        renderSettingsModal();
      } else if (act === 'vizidle') {
        const opts = [0, 60, 90, 180];
        const idx = opts.indexOf(tvSettings.vizIdleSec);
        tvSettings.vizIdleSec = opts[((idx < 0 ? 2 : idx) + dir + opts.length) % opts.length];
        try { localStorage.setItem('om_tv_viz_idle', String(tvSettings.vizIdleSec)); } catch { }
        renderSettingsModal();
      } else if (row.length > 1) {
        settingsColIdx = (settingsColIdx + dir + row.length) % row.length;
        applySettingsFocus();
      }
      return;
    }

    if (key === 'ok') {
      if (act === 'bass') {
        // Quick cycle subwoofer presets on OK press: 0 -> 3 -> 6 -> 9 -> 12 -> 0
        const presets = [0, 3, 6, 9, 12];
        const next = presets.find(p => p > Math.round(tvSettings.bassBoostDb)) ?? 0;
        tvSettings.bassBoostDb = next;
        pushAudioSettingsDebounced();
        renderSettingsModal();
        showToast(`SUB-BASS: ${bassPresetLabel(next)}`);
      } else if (act === 'classic' || act === 'scale' || act === 'overscan' || act === 'vizidle') {
        handleSettingsKey('right');
      } else if (act === 'open-setup') {
        $('modal-settings').classList.add('hidden');
        openSetupModal();
      } else if (act === 'close') {
        closeAllModals();
      }
    }
  }

  // ---- QR MODAL ----
  function openQrModal() {
    zone = 'modal-qr';
    stopAnimLoop();
    modalFocusIdx = 0;
    const url = getJoinUrl();
    $('qr-url-box').textContent = url;
    drawQrCanvas($('qr-canvas'), url);
    $('modal-qr').classList.remove('hidden');
    applyModalFocus('#modal-qr .modal-btn');
  }

  function drawQrCanvas(canvas, text) {
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    if (typeof window.qrcode !== 'function') return;
    try {
      const qr = window.qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      const n = qr.getModuleCount();
      const pad = 16;
      const cell = (size - pad * 2) / n;
      ctx.fillStyle = '#090a10';
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (qr.isDark(r, c)) {
            ctx.fillRect(Math.floor(pad + c * cell), Math.floor(pad + r * cell), Math.ceil(cell), Math.ceil(cell));
          }
        }
      }
    } catch { }
  }

  // ---- LIBRARY MODAL (INSTANT CACHED + ZERO-REFLOW O(1) 4-COLUMN GRID) ----
  async function openLibraryModal(keepTab = false) {
    zone = 'modal-library';
    stopAnimLoop();
    if (!keepTab) { libTab = 'mixes'; libSelectedPack = null; }
    $('modal-library').classList.remove('hidden');

    if (libraryData) {
      renderLibraryView();
      return;
    }

    // Fast path: synchronous in-memory read in Standalone mode (zero HTTP / Base64 lag!)
    if (activeMode === 'standalone' && boot.standaloneReady && hasNative && typeof window.OMTv.getLocalLibrary === 'function') {
      try {
        const raw = window.OMTv.getLocalLibrary();
        if (raw) {
          libraryData = JSON.parse(raw);
          renderLibraryView();
          return;
        }
      } catch { }
    }

    $('lib-grid').innerHTML = '<div style="grid-column:1/-1;padding:30px;text-align:center;color:#98a0b8;">Loading mixes and packs...</div>';
    const res = await apiRequest('GET', '/api/wear/library');
    if (res.status === 200 && res.json) {
      libraryData = res.json;
      renderLibraryView();
    } else {
      $('lib-grid').innerHTML = '<div style="grid-column:1/-1;padding:30px;text-align:center;color:#ff6b8b;">Could not load library. Make sure Standalone or Companion is connected.</div>';
      libTabs = Array.from(document.querySelectorAll('#modal-library .lib-tab'));
      libItems = [];
      libSection = 'tabs';
      libTabIdx = 0;
      applyLibraryFocus();
    }
  }

  function renderLibraryView() {
    libTabs = Array.from(document.querySelectorAll('#modal-library .lib-tab'));
    libTabs.forEach(t => t.classList.toggle('active', t.dataset.libTab === libTab));
    const sub = $('lib-subbar');
    const grid = $('lib-grid');
    $('lib-target-slot').textContent = `SLOT ${libTargetSlot + 1}`;

    if (libTab === 'mixes') {
      sub.classList.add('hidden');
      const mixes = libraryData?.mixes || [];
      if (!mixes.length) {
        grid.innerHTML = '<div style="grid-column:1/-1;padding:30px;text-align:center;color:#98a0b8;">No saved mixes yet.</div>';
      } else {
        grid.innerHTML = mixes.map(m => {
          const thumbs = (m.slots || []).slice(0, 5).map(c => `<img loading="lazy" decoding="async" src="${artUrl(c.image)}" alt=""/>`).join('');
          return `
            <button class="lib-item" data-lib-kind="mix" data-lib-id="${encodeURIComponent(m.id)}">
              <div class="lib-mix-thumbs">${thumbs}</div>
              <div class="lib-item-title">${escapeHtml(m.name || 'Saved Mix')}</div>
              <div class="lib-item-sub">${Math.round(m.tempo || 120)} BPM · ${escapeHtml(m.key || '')}</div>
            </button>`;
        }).join('');
        if (zone === 'visualizer') requestAnimationFrame(measureVizDock);
      }
    } else if (!libSelectedPack) {
      sub.classList.add('hidden');
      const decks = libraryData?.decks || [];
      grid.innerHTML = decks.map((d, idx) => {
        const firstCard = (d.cards || [])[0];
        const img = firstCard ? `<img class="lib-item-art" loading="lazy" decoding="async" src="${artUrl(firstCard.image)}" alt=""/>` : '';
        return `
          <button class="lib-item" data-lib-kind="pack" data-pack-idx="${idx}">
            ${img}
            <div class="lib-item-title">${escapeHtml(d.name || d.icon)}</div>
            <div class="lib-item-sub">${(d.cards || []).length} cards · Season ${d.season || 1}</div>
          </button>`;
      }).join('');
    } else {
      sub.classList.remove('hidden');
      $('lib-pack-name').textContent = libSelectedPack.name || '';
      const cards = libSelectedPack.cards || [];
      grid.innerHTML = cards.map(c => `
        <button class="lib-item" data-lib-kind="card" data-cid="${encodeURIComponent(c.cid)}">
          <img class="lib-item-art" loading="lazy" decoding="async" src="${artUrl(c.image)}" alt=""/>
          <div class="lib-item-title">${escapeHtml(c.name || '')}</div>
          <div class="lib-item-sub">${escapeHtml(c.artist || '')} · ${escapeHtml(c.type || '')} L${c.power || 1}</div>
        </button>`).join('');
    }

    libItems = Array.from(grid.querySelectorAll('.lib-item'));
    grid.scrollTop = 0;
    if (libItems.length > 0) {
      libSection = 'grid';
      libGridIdx = 0;
    } else {
      libSection = 'tabs';
      libTabIdx = 0;
    }
    applyLibraryFocus();
  }

  function applyLibraryFocus() {
    if (libSection === 'tabs') {
      libTabIdx = Math.max(0, Math.min(libTabs.length - 1, libTabIdx));
      setFocusEl(libTabs[libTabIdx] || null, false);
    } else if (libSection === 'back') {
      setFocusEl(document.querySelector('#modal-library .lib-back-pack'), false);
    } else {
      if (!libItems.length) {
        libSection = 'tabs';
        setFocusEl(libTabs[0] || null, false);
        return;
      }
      libGridIdx = Math.max(0, Math.min(libItems.length - 1, libGridIdx));
      setFocusEl(libItems[libGridIdx], true);
    }
  }

  function handleLibraryKey(key) {
    if (key === 'back') {
      if (libTab === 'packs' && libSelectedPack) {
        libSelectedPack = null;
        renderLibraryView();
        return;
      }
      closeAllModals();
      return;
    }
    if (key === 'next') {
      libTargetSlot = (libTargetSlot + 1) % 5;
      $('lib-target-slot').textContent = `SLOT ${libTargetSlot + 1}`;
      showToast(`TARGET: SLOT ${libTargetSlot + 1}`);
      return;
    }
    if (key === 'prev') {
      libTargetSlot = (libTargetSlot + 4) % 5;
      $('lib-target-slot').textContent = `SLOT ${libTargetSlot + 1}`;
      showToast(`TARGET: SLOT ${libTargetSlot + 1}`);
      return;
    }

    const hasBack = Boolean(libTab === 'packs' && libSelectedPack);
    if (libSection === 'tabs') {
      if (key === 'left') { libTabIdx = (libTabIdx - 1 + libTabs.length) % libTabs.length; applyLibraryFocus(); return; }
      if (key === 'right') { libTabIdx = (libTabIdx + 1) % libTabs.length; applyLibraryFocus(); return; }
      if (key === 'down') {
        if (hasBack) libSection = 'back';
        else if (libItems.length) { libSection = 'grid'; libGridIdx = Math.min(libGridIdx, libItems.length - 1); }
        applyLibraryFocus();
        return;
      }
    } else if (libSection === 'back') {
      if (key === 'up') { libSection = 'tabs'; applyLibraryFocus(); return; }
      if (key === 'down' && libItems.length) { libSection = 'grid'; libGridIdx = 0; applyLibraryFocus(); return; }
    } else if (libSection === 'grid') {
      const cols = 4;
      if (key === 'left') { if (libGridIdx > 0) libGridIdx--; applyLibraryFocus(); return; }
      if (key === 'right') { if (libGridIdx < libItems.length - 1) libGridIdx++; applyLibraryFocus(); return; }
      if (key === 'down') {
        if (libGridIdx + cols < libItems.length) libGridIdx += cols;
        else libGridIdx = libItems.length - 1;
        applyLibraryFocus();
        return;
      }
      if (key === 'up') {
        if (libGridIdx - cols >= 0) {
          libGridIdx -= cols;
        } else {
          libSection = hasBack ? 'back' : 'tabs';
        }
        applyLibraryFocus();
        return;
      }
    }

    if (key === 'ok') {
      const cur = activeFocusEl;
      if (!cur) return;
      if (cur.dataset.libTab) {
        const t = cur.dataset.libTab;
        if (t === 'close') { closeAllModals(); return; }
        if (t === 'savemix') {
          apiRequest('POST', '/api/mixes/save', {}).then(r => {
            if (r.status === 200) {
              showToast(r.json?.duplicate ? 'MIX ALREADY SAVED' : 'MIX SAVED TO LIBRARY!');
              libraryData = null;
              openLibraryModal(false);
            } else {
              showToast(r.json?.error || 'DROP 2+ CARDS TO SAVE MIX');
            }
          });
          return;
        }
        libTab = t;
        libSelectedPack = null;
        renderLibraryView();
      } else if (cur.dataset.libBack) {
        libSelectedPack = null;
        renderLibraryView();
      } else if (cur.dataset.libKind === 'mix') {
        const id = decodeURIComponent(cur.dataset.libId || '');
        apiRequest('POST', '/api/mixes/play', { id }).then(r => {
          if (r.status === 200) {
            showToast('PLAYING SAVED MIX');
            closeAllModals();
            pollOnce(true);
          } else {
            showToast('COULD NOT PLAY MIX');
          }
        });
      } else if (cur.dataset.libKind === 'pack') {
        const idx = Number(cur.dataset.packIdx);
        libSelectedPack = libraryData?.decks?.[idx] || null;
        renderLibraryView();
      } else if (cur.dataset.libKind === 'card') {
        const cid = decodeURIComponent(cur.dataset.cid || '');
        apiRequest('POST', '/api/digital/play', { cid, pad: libTargetSlot }).then(r => {
          if (r.status === 200) {
            showToast(`DROPPED ON SLOT ${libTargetSlot + 1}`);
            libTargetSlot = (libTargetSlot + 1) % 5;
            $('lib-target-slot').textContent = `SLOT ${libTargetSlot + 1}`;
          } else {
            showToast('COULD NOT DROP CARD');
          }
        });
      }
    }
  }

  // ---- SETUP MODAL (ZERO-REFLOW O(1) 2D ROW/COL GRID) ----
  function initSetupRows() {
    const sRows = Array.from(document.querySelectorAll('#modal-setup .setup-row'));
    const modeRow = sRows[0] ? Array.from(sRows[0].querySelectorAll('.modal-btn')) : [];
    const toolsRow = sRows[1] ? Array.from(sRows[1].querySelectorAll('.modal-btn')) : [];
    const numBtns = Array.from(document.querySelectorAll('#numpad-grid .num-btn'));
    setupRows = [
      modeRow,
      [document.querySelector('#modal-setup [data-setup="connect-ip"]')],
      numBtns.slice(0, 7),
      numBtns.slice(7, 14),
      toolsRow,
    ].map(r => r.filter(Boolean)).filter(r => r.length > 0);
  }

  function openSetupModal() {
    zone = 'modal-setup';
    stopAnimLoop();
    if (!setupRows.length) initSetupRows();
    ipBuffer = phoneHost || (boot.lanIp && boot.lanIp !== '127.0.0.1' ? boot.lanIp.replace(/\.\d+$/, '.') : '192.168.1.');
    $('ip-display').textContent = ipBuffer || '—';
    refreshSetupModalStatus();
    $('modal-setup').classList.remove('hidden');
    setupRow = 0;
    setupCol = activeMode === 'standalone' ? 0 : 1;
    applySetupFocus();
  }

  function refreshSetupModalStatus() {
    const sBtn = $('btn-mode-standalone');
    const cBtn = $('btn-mode-companion');
    if (sBtn) sBtn.classList.toggle('active-pill', activeMode === 'standalone' && boot.standaloneReady);
    if (cBtn) cBtn.classList.toggle('active-pill', activeMode === 'companion');

    const lines = [];
    lines.push(boot.standaloneReady
      ? `Standalone Engine: READY (${boot.lanUrl})`
      : 'Standalone Engine: No local DropMix cards/audio on TV yet (Companion Mode active)');
    const bState = lastStatus?.board?.state || boot.boardState || 'searching';
    lines.push(`Board: ${String(bState).toUpperCase()}`);
    lines.push(connected
      ? `Active Link: CONNECTED (${activeMode === 'standalone' ? 'Local TV Engine' : phoneHost})`
      : `Active Link: Waiting for ${activeMode === 'standalone' ? 'local server' : (phoneHost || 'phone discovery')}`);
    const box = $('setup-status-box');
    if (box) box.textContent = lines.join('  |  ');
    const note = $('setup-path-note');
    if (note) note.textContent = `Local TV content folder: ${boot.contentPath || '/sdcard/OpenMix'}`;
  }

  function applySetupFocus() {
    if (!setupRows.length) return;
    setupRow = Math.max(0, Math.min(setupRows.length - 1, setupRow));
    const row = setupRows[setupRow];
    setupCol = Math.max(0, Math.min(row.length - 1, setupCol));
    setFocusEl(row[setupCol], true);
  }

  function runSetupAction(cur) {
    if (!cur) return;
    if (cur.dataset.num) {
      const ch = cur.dataset.num;
      if (ch === 'BS') ipBuffer = ipBuffer.slice(0, -1);
      else if (ch === 'CLR') ipBuffer = '';
      else if (ipBuffer.length < 24) ipBuffer += ch;
      $('ip-display').textContent = ipBuffer || '—';
      return;
    }
    const act = cur.dataset.setup;
    if (act === 'mode-standalone') {
      if (!boot.standaloneReady) { showToast('NO LOCAL DROPMIX CONTENT ON TV'); return; }
      activeMode = 'standalone';
      libraryData = null;
      if (hasNative) window.OMTv.setPreferredMode('standalone');
      refreshSetupModalStatus();
      updateModeHud();
      pollOnce(true);
      showToast('SWITCHED TO STANDALONE TV');
    } else if (act === 'mode-companion') {
      activeMode = 'companion';
      libraryData = null;
      if (hasNative) window.OMTv.setPreferredMode('companion');
      refreshSetupModalStatus();
      updateModeHud();
      if (!phoneHost) {
        triggerPhoneDiscovery();
      } else {
        pollOnce(true);
        showToast(`PHONE COMPANION (${phoneHost})`);
      }
    } else if (act === 'discover') {
      triggerPhoneDiscovery();
    } else if (act === 'connect-ip') {
      if (!ipBuffer) { showToast('ENTER PHONE IP FIRST'); return; }
      let clean = ipBuffer.trim();
      if (!clean.includes(':')) clean += ':5050';
      phoneHost = clean;
      activeMode = 'companion';
      libraryData = null;
      if (hasNative) {
        window.OMTv.setPhoneHost(clean);
        window.OMTv.setPreferredMode('companion');
      }
      refreshSetupModalStatus();
      updateModeHud();
      showToast(`CONNECTING TO ${clean}...`);
      pollOnce(true);
    } else if (act === 'retry-board') {
      if (hasNative) window.OMTv.retryBoard();
      showToast('SCANNING FOR DROPMIX BOARD...');
      setTimeout(() => { pollOnce(true); refreshSetupModalStatus(); }, 1200);
    } else if (act === 'rescan-content') {
      if (hasNative && window.OMTv.refreshContent()) {
        boot = JSON.parse(window.OMTv.getBootInfo());
        activeMode = 'standalone';
        libraryData = null;
        window.OMTv.setPreferredMode('standalone');
        refreshSetupModalStatus();
        updateModeHud();
        pollOnce(true);
        showToast('LOCAL CONTENT LOADED! STANDALONE READY');
      } else {
        showToast('NO data/cards.csv FOUND ON TV');
      }
    } else if (act === 'close') {
      closeAllModals();
    }
  }

  function handleSetupKey(key) {
    if (key === 'back') { closeAllModals(); return; }
    if (!setupRows.length) return;
    if (key === 'up') { setupRow = (setupRow - 1 + setupRows.length) % setupRows.length; applySetupFocus(); return; }
    if (key === 'down') { setupRow = (setupRow + 1) % setupRows.length; applySetupFocus(); return; }
    if (key === 'left') {
      const row = setupRows[setupRow];
      setupCol = (setupCol - 1 + row.length) % row.length;
      applySetupFocus();
      return;
    }
    if (key === 'right') {
      const row = setupRows[setupRow];
      setupCol = (setupCol + 1) % row.length;
      applySetupFocus();
      return;
    }
    if (key === 'ok') {
      runSetupAction(activeFocusEl);
    }
  }

  function triggerPhoneDiscovery() {
    autoDiscovering = true;
    updateModeHud();
    showToast('SEARCHING WI-FI FOR OPENMIX PHONE...');
    if (hasNative && typeof window.OMTv.discoverPhone === 'function') {
      window.OMTv.discoverPhone();
    }
  }

  window.__tvDiscovered = host => {
    autoDiscovering = false;
    if (host) {
      phoneHost = host;
      ipBuffer = host;
      if ($('ip-display')) $('ip-display').textContent = host;
      if (!boot.standaloneReady || activeMode === 'companion') {
        activeMode = 'companion';
      }
      showToast(`FOUND PHONE: ${host}`);
      refreshSetupModalStatus();
      pollOnce();
    } else {
      updateModeHud();
      showToast('NO PHONE FOUND — OPEN OPENMIX ON PHONE FIRST');
    }
  };

  function applyModalFocus(selector) {
    const els = Array.from(document.querySelectorAll(selector));
    if (!els.length) return;
    modalFocusIdx = Math.max(0, Math.min(els.length - 1, modalFocusIdx));
    setFocusEl(els[modalFocusIdx], false);
  }

  function closeAllModals() {
    $('modal-modes').classList.add('hidden');
    $('modal-slot').classList.add('hidden');
    $('modal-art-full').classList.add('hidden');
    $('modal-settings').classList.add('hidden');
    $('modal-qr').classList.add('hidden');
    $('modal-library').classList.add('hidden');
    $('modal-setup').classList.add('hidden');
    zone = 'dock';
    updateStageFocus();
    pollOnce(true);
    startAnimLoop();
  }

  // ---- GEOMETRIC SPATIAL NAVIGATION HELPER ----
  function findSpatialNeighbor(els, curIdx, dir) {
    const cur = els[curIdx];
    if (!cur) return -1;
    const r = cur.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let bestIdx = -1;
    let bestScore = Infinity;

    for (let i = 0; i < els.length; i++) {
      if (i === curIdx) continue;
      const b = els[i].getBoundingClientRect();
      const bx = b.left + b.width / 2;
      const by = b.top + b.height / 2;
      const dx = bx - cx;
      const dy = by - cy;

      if (dir === 'left' && dx >= -6) continue;
      if (dir === 'right' && dx <= 6) continue;
      if (dir === 'up' && dy >= -6) continue;
      if (dir === 'down' && dy <= 6) continue;

      const primary = (dir === 'left' || dir === 'right') ? Math.abs(dx) : Math.abs(dy);
      const cross = (dir === 'left' || dir === 'right') ? Math.abs(dy) : Math.abs(dx);
      const score = primary + cross * 2.4;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  // ---- GLOBAL REMOTE KEY HANDLER ----
  let dismissBootSplash = null;
  window.__tvKey = key => {
    lastUserActivity = Date.now();
    if (dismissBootSplash) { dismissBootSplash(); return; }

    if (zone === 'visualizer') {
      if (key === 'back' || key === 'menu') { closeVisualizer(); return; }
      if (key === 'ok') { triggerDropFlash(); sendAction({ action: 'dropmix' }); return; }
      if (key === 'playpause') { sendAction({ action: 'muteall' }); return; }
      if (key === 'up') { cycleVizTheme(-1); return; }
      if (key === 'down') { cycleVizTheme(1); return; }
      if (key === 'left' || key === 'right' || key === 'prev' || key === 'next') {
        const slots = lastStatus?.slots || [];
        const activePads = [];
        for (let i = 0; i < 5; i++) if (slots[i]?.hasCard) activePads.push(i);
        if (activePads.length > 0) {
          const curIdx = activePads.indexOf(vizSpotlightPad);
          const dir = (key === 'right' || key === 'next') ? 1 : -1;
          vizSpotlightPad = activePads[(curIdx + dir + activePads.length) % activePads.length];
          renderStatus(lastStatus);
          const cardName = slots[vizSpotlightPad]?.name || `SLOT ${vizSpotlightPad + 1}`;
          showToast(`SLOT ${vizSpotlightPad + 1}: ${cardName.toUpperCase()}`, 1400);
        }
        return;
      }
      return;
    }

    if (zone === 'modal-art-full') { handleBigArtKey(key); return; }
    if (zone === 'modal-modes') { handleModesKey(key); return; }
    if (zone === 'modal-slot') { handleSlotModalKey(key); return; }
    if (zone === 'modal-settings') { handleSettingsKey(key); return; }
    if (zone === 'modal-qr') { if (key === 'back' || key === 'ok') closeAllModals(); return; }
    if (zone === 'modal-library') { handleLibraryKey(key); return; }
    if (zone === 'modal-setup') { handleSetupKey(key); return; }

    // Global stage shortcuts
    if (key === 'menu') { openVisualizer(); return; }
    if (key === 'playpause') { sendAction({ action: 'dropmix' }); return; }
    if (key === 'next') { sendAction({ action: 'bpm', delta: 5 }); return; }
    if (key === 'prev') { sendAction({ action: 'bpm', delta: -5 }); return; }

    if (key === 'back') {
      const now = Date.now();
      if (now - lastBackPress < 2000) {
        if (hasNative) window.OMTv.exitApp();
      } else {
        lastBackPress = now;
        showToast('PRESS BACK AGAIN TO EXIT OPENMIX', 2000);
      }
      return;
    }

    const dockCount = dockBtns.length;
    if (zone === 'dock') {
      if (key === 'left') { dockIndex = (dockIndex - 1 + dockCount) % dockCount; updateStageFocus(); }
      else if (key === 'right') { dockIndex = (dockIndex + 1) % dockCount; updateStageFocus(); }
      else if (key === 'up') { zone = 'slots'; slotIndex = Math.min(4, Math.floor(dockIndex * 5 / dockCount)); updateStageFocus(); }
      else if (key === 'ok') {
        const btn = dockBtns[dockIndex];
        if (btn) triggerDockAction(btn.dataset.dock);
      }
    } else if (zone === 'slots') {
      if (key === 'left') { slotIndex = (slotIndex + 4) % 5; updateStageFocus(); }
      else if (key === 'right') { slotIndex = (slotIndex + 1) % 5; updateStageFocus(); }
      else if (key === 'down') { zone = 'dock'; updateStageFocus(); }
      else if (key === 'up' && gcBtns.length > 0) { zone = 'gctrl'; gcIdx = 0; updateStageFocus(); }
      else if (key === 'ok') { openSlotModal(slotIndex); }
    } else if (zone === 'gctrl') {
      if (key === 'left') { gcIdx = (gcIdx - 1 + gcBtns.length) % gcBtns.length; updateStageFocus(); }
      else if (key === 'right') { gcIdx = (gcIdx + 1) % gcBtns.length; updateStageFocus(); }
      else if (key === 'down') { zone = 'slots'; updateStageFocus(); }
      else if (key === 'ok') { runGameControl(gcIdx); }
    }
  };

  // Desktop keyboard fallback for testing
  window.addEventListener('keydown', e => {
    const map = {
      ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
      Enter: 'ok', Escape: 'back', Backspace: 'back', ' ': 'playpause', m: 'menu'
    };
    if (map[e.key]) {
      e.preventDefault();
      window.__tvKey(map[e.key]);
    }
  });

  // ---- ANIMATION LOOP (30FPS REAL PER-STEM AUDIO-DRIVEN VU METERS + VISUALIZER) ----
  let animT = 0;
  let lastVuDraw = 0;
  function animateFrame(ts) {
    rafId = 0;
    if (isModalPaused()) return;
    animT = ts * 0.001;
    const isViz = zone === 'visualizer';
    if (ts - lastVuDraw >= 33) {
      lastVuDraw = ts;
      const tempo = Number(lastStatus?.mix?.tempo || 120);
      const beatHz = tempo / 60;
      const slots = lastStatus?.slots || [];

      // Sample REAL latency-compensated per-stem audio levels at 30fps!
      const localAudioActive = boot.standaloneReady && (activeMode === 'standalone' || Boolean(lastStatus?.tvAudioOutput));
      if (localAudioActive && hasNative && typeof window.OMTv.getLocalVu === 'function') {
        const rawVu = window.OMTv.getLocalVu();
        if (rawVu) {
          const parts = rawVu.split(',');
          for (let i = 0; i < 5; i++) liveVu[i] = Number(parts[i] || 0);
        }
      } else if (activeMode === 'companion' && connected && !vuPollInFlight && ts - lastRemoteVuPollMs >= 85) {
        // Lightweight 25-byte real VU fetch when audio is playing on the phone (~12fps)
        vuPollInFlight = true;
        lastRemoteVuPollMs = ts;
        apiRequest('GET', '/api/wear/vu').then(r => {
          if (r.status === 200 && Array.isArray(r.json)) {
            for (let i = 0; i < 5; i++) liveVu[i] = Number(r.json[i] || 0);
          }
        }).finally(() => { vuPollInFlight = false; });
      }

      let activeCardCount = 0;
      for (let i = 0; i < 5; i++) {
        const s = slots[i];
        const active = Boolean(s && s.hasCard && !s.muted && !lastStatus?.mix?.muted);
        if (active) activeCardCount++;

        // Strictly driven by what THIS stem is actually playing (zero fake sine-wave floor!)
        let target = 0;
        if (active) {
          const raw = Math.max(0, Math.min(1, Number(liveVu[i] || 0)));
          // Subtle noise gate (<0.025 = silent rest) + natural studio VU curve so quiet vocals & loud kicks both read accurately
          target = raw > 0.025 ? Math.min(1.0, Math.pow((raw - 0.025) / 0.975, 0.72) * 1.15) : 0;
        }
        // Snappy attack (0.64) on drum/vocal hits, smooth natural VU release (0.28)
        smoothVu[i] += (target - smoothVu[i]) * (target > smoothVu[i] ? 0.64 : 0.28);
        if (smoothVu[i] < 0.004) smoothVu[i] = 0;

        if (!isViz) {
          const pwr = s && s.hasCard ? Math.max(1, Math.min(3, Number(s.power || 1))) : 0;
          const fills = slotVuFills[i];
          if (fills) {
            const v = smoothVu[i];
            for (let b = 0; b < 3; b++) {
              if (b < pwr && active) {
                // Authentic cascading DropMix VU meter: bars light up progressively with actual stem loudness!
                let scale = 0;
                if (pwr === 1) {
                  scale = v;
                } else if (pwr === 2) {
                  scale = b === 0 ? Math.min(1, v / 0.62) : Math.max(0, Math.min(1, (v - 0.22) / 0.72));
                } else {
                  if (b === 0) scale = Math.min(1, v / 0.46);
                  else if (b === 1) scale = Math.max(0, Math.min(1, (v - 0.20) / 0.54));
                  else scale = Math.max(0, Math.min(1, (v - 0.46) / 0.52));
                }
                fills[b].style.transform = `scaleY(${scale.toFixed(3)})`;
              } else {
                fills[b].style.transform = 'scaleY(0)';
              }
            }
          }
        }
      }

      if (isViz) {
        drawVisualizerCanvas(animT, beatHz);
      } else if (activeCardCount > 0 && tvSettings.vizIdleSec > 0 && Date.now() - lastUserActivity > tvSettings.vizIdleSec * 1000) {
        openVisualizer();
      }
    }
    rafId = requestAnimationFrame(animateFrame);
  }

  function drawVisualizerCanvas(t, beatHz) {
    const c = $('viz-canvas');
    if (!c) return;
    const ctx = c.getContext('2d');
    const w = c.width;
    const h = c.height;
    ctx.fillStyle = '#04050c';
    ctx.fillRect(0, 0, w, h);

    // Real per-slot active colors (matches Wild dual-slot colors too!)
    const slots = lastStatus?.slots || [];
    const slotCols = [];
    for (let i = 0; i < 5; i++) {
      const s = slots[i];
      const active = Boolean(s && s.hasCard);
      const ts = active ? getCardSlotStyle(s.type, i) : SLOT_DEFAULTS[i];
      slotCols.push({
        active,
        muted: Boolean(s?.muted),
        dual: Boolean(ts.dual),
        c1: ts.c1,
        c2: ts.c2,
        rgb1: ts.rgb1 || ts.rgb,
        rgb2: ts.rgb2 || ts.rgb,
      });
    }

    const avg = (smoothVu[0] + smoothVu[1] + smoothVu[2] + smoothVu[3] + smoothVu[4]) / 5;
    const beatInt = Math.floor(t * beatHz);
    if (beatInt !== vizLastBeatInt) {
      vizLastBeatInt = beatInt;
      vizBeatPulse = Math.min(1, 0.38 + avg * 0.95);
    } else {
      vizBeatPulse *= 0.87;
    }

    // Gentle beat-breathing on the hero album art stage (GPU scale3d only!)
    const artStage = $('viz-art-stage');
    if (artStage) {
      const sc = 1 + vizBeatPulse * 0.032 + avg * 0.022;
      artStage.style.transform = `scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)`;
    }

    // 1. STUNNING 5-STEM LIVING AURORA NEBULA BACKDROP (drifting, beat-reactive stem washes!)
    for (let i = 0; i < 5; i++) {
      const sc = slotCols[i];
      const e = sc.active && !sc.muted ? Math.max(0.28, smoothVu[i]) : 0.06;
      const cx = w * (0.12 + i * 0.19) + Math.sin(t * (0.35 + i * 0.09) + i * 1.4) * (w * 0.045);
      const cy = h * (0.38 + (i % 2 === 0 ? -0.08 : 0.09)) + Math.cos(t * (0.28 + i * 0.07) + i) * (h * 0.06);
      const rad = Math.max(w, h) * (0.32 + e * 0.16 + vizBeatPulse * 0.04);
      const gr = ctx.createRadialGradient(cx, cy, 10, cx, cy, rad);
      const alpha = (sc.active && !sc.muted ? 0.18 + e * 0.24 + vizBeatPulse * 0.06 : 0.045).toFixed(3);
      gr.addColorStop(0, `rgba(${sc.rgb1}, ${alpha})`);
      if (sc.dual) gr.addColorStop(0.42, `rgba(${sc.rgb2}, ${(Number(alpha) * 0.65).toFixed(3)})`);
      gr.addColorStop(1, 'rgba(4, 5, 12, 0)');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);
    }

    // Rich side curtains matching the spotlight / newest card
    const gL = ctx.createRadialGradient(0, h * 0.5, 10, 0, h * 0.5, w * 0.44);
    gL.addColorStop(0, `rgba(${currentAccentRgbL}, ${(0.22 + avg * 0.18).toFixed(3)})`);
    gL.addColorStop(1, 'rgba(4, 5, 12, 0)');
    ctx.fillStyle = gL;
    ctx.fillRect(0, 0, w, h);

    const gR = ctx.createRadialGradient(w, h * 0.5, 10, w, h * 0.5, w * 0.44);
    gR.addColorStop(0, `rgba(${currentAccentRgbR}, ${(0.22 + avg * 0.18).toFixed(3)})`);
    gR.addColorStop(1, 'rgba(4, 5, 12, 0)');
    ctx.fillStyle = gR;
    ctx.fillRect(0, 0, w, h);

    // 2. Floating prism bokeh particles tinted by each active stem
    for (let i = 0; i < vizParticles.length; i++) {
      const p = vizParticles[i];
      p.x = (p.x + p.vx + 1) % 1;
      p.y = (p.y + p.vy * (0.7 + avg * 1.45) + 1) % 1;
      const sc = slotCols[p.slot];
      ctx.fillStyle = (i % 2 === 1 && sc.dual) ? sc.c2 : sc.c1;
      ctx.globalAlpha = sc.active ? (0.18 + smoothVu[p.slot] * 0.48) : 0.08;
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, p.r * (0.85 + vizBeatPulse * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Zero-reflow cached pixel geometry of the 5-stem bottom dock so bars line up PIXEL-PERFECTLY over each stem!
    const padX = Math.max(22, Math.min(56, w * 0.04));
    const dockGap = Math.max(10, Math.min(24, w * 0.016));
    const fallbackColW = (w - padX * 2 - dockGap * 4) / 5;
    const horizonY = (vizDockGeom && vizDockGeom[0] ? vizDockGeom[0].top : h * 0.82) - 8;
    const stemBox = s => (vizDockGeom && vizDockGeom[s])
      ? vizDockGeom[s]
      : { left: padX + s * (fallbackColW + dockGap), width: fallbackColW };

    // 3. Theme-specific audiovisual centerpiece!
    if (vizThemeIdx === 0) {
      // THEME 0: PRISM STAGE — 5 STEM-ALIGNED EQUALIZER COLUMNS RISING DIRECTLY OUT OF EACH STEM CARD!
      // Sweeping concert stage beams anchored to each active stem's X center!
      ctx.save();
      for (let s = 0; s < 5; s++) {
        const sc = slotCols[s];
        if (!sc.active || sc.muted) continue;
        const box = stemBox(s);
        const bx = box.left + box.width * 0.5;
        const ang = -Math.PI * 0.5 + (s - 2) * 0.14 + Math.sin(t * 0.6 + s * 1.3) * 0.12;
        const len = h * (0.55 + smoothVu[s] * 0.42);
        const spread = 0.09 + smoothVu[s] * 0.06;
        ctx.fillStyle = sc.c1;
        ctx.globalAlpha = 0.05 + smoothVu[s] * 0.09;
        ctx.beginPath();
        ctx.moveTo(bx, horizonY);
        ctx.lineTo(bx + Math.cos(ang - spread) * len, horizonY + Math.sin(ang - spread) * len);
        ctx.lineTo(bx + Math.cos(ang + spread) * len, horizonY + Math.sin(ang + spread) * len);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      const barsPerStem = 9;
      const maxH = h * 0.21;

      for (let s = 0; s < 5; s++) {
        const sc = slotCols[s];
        const box = stemBox(s);
        const colX = box.left;
        const colW = box.width;
        const energy = sc.active && !sc.muted ? smoothVu[s] : 0;
        const barGap = 4;
        const barW = Math.max(4, (colW - barGap * (barsPerStem - 1)) / barsPerStem);

        // Glowing stem rail right above the stem card
        ctx.fillStyle = sc.c1;
        ctx.globalAlpha = sc.active && !sc.muted ? 0.55 : 0.14;
        ctx.fillRect(colX, horizonY, colW, 2);

        for (let b = 0; b < barsPerStem; b++) {
          const idx = s * barsPerStem + b;
          const centerEnv = 0.62 + 0.38 * Math.sin(((b + 0.5) / barsPerStem) * Math.PI);
          const wave = 0.48 + 0.52 * Math.sin(t * beatHz * (3.6 + s * 0.35) + b * 0.72 + s * 1.4)
                                   * Math.cos(t * 2.1 + b * 0.33 + s);
          const bh = energy > 0.01
            ? Math.max(4, energy * maxH * centerEnv * (0.38 + 0.72 * wave) + energy * vizBeatPulse * 16 * centerEnv)
            : 2;
          vizPeaks[idx] = Math.max(bh, vizPeaks[idx] * 0.93);

          const x = colX + b * (barW + barGap);
          // For dual-color Wild slots: smoothly transition from Color 1 (left bars) -> Color 2 (right bars)!
          let barColor = sc.c1;
          if (sc.dual) {
            if (b >= 5) barColor = sc.c2;
            else if (b === 4) {
              const gMid = ctx.createLinearGradient(x, horizonY - bh, x + barW, horizonY);
              gMid.addColorStop(0, sc.c1);
              gMid.addColorStop(1, sc.c2);
              barColor = gMid;
            }
          }

          ctx.fillStyle = barColor;
          ctx.globalAlpha = energy > 0.01 ? 0.92 : 0.16;
          ctx.fillRect(x, horizonY - bh, barW, bh);

          // Crisp white peak-hold cap
          if (energy > 0.01) {
            ctx.fillStyle = '#ffffff';
            ctx.globalAlpha = 0.9;
            ctx.fillRect(x, horizonY - vizPeaks[idx] - 4, barW, 2.5);
          }
        }
      }
      ctx.globalAlpha = 1;
    } else if (vizThemeIdx === 1) {
      // THEME 1: RADIAL ORB — 60-spoke circular frequency halo mapped to the 5 stems + beat shockwaves!
      const cx = w * 0.31;
      const cy = h * 0.42;
      const baseR = Math.min(w, h) * 0.2;

      ctx.strokeStyle = `rgba(${currentAccentRgb}, ${(0.48 * vizBeatPulse).toFixed(3)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * (1.06 + (1 - vizBeatPulse) * 0.52), 0, Math.PI * 2);
      ctx.stroke();

      const spokes = 60;
      for (let i = 0; i < spokes; i++) {
        const slotIdx = Math.min(4, Math.floor((i / spokes) * 5));
        const sc = slotCols[slotIdx];
        const energy = sc.active && !sc.muted ? smoothVu[slotIdx] : 0.04;
        const ang = (i / spokes) * Math.PI * 2 + t * 0.22;
        const mod = 0.5 + 0.5 * Math.sin(t * beatHz * 4 + i * 0.55);
        const len = 8 + energy * Math.min(w, h) * 0.16 * (0.35 + 0.85 * mod) + (sc.active ? vizBeatPulse * 16 : 0);
        ctx.strokeStyle = (i % 2 === 1 && sc.dual) ? sc.c2 : sc.c1;
        ctx.lineWidth = Math.max(3, w * 0.0032);
        ctx.lineCap = 'round';
        ctx.globalAlpha = sc.active ? 0.88 : 0.2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * baseR, cy + Math.sin(ang) * baseR);
        ctx.lineTo(cx + Math.cos(ang) * (baseR + len), cy + Math.sin(ang) * (baseR + len));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (vizThemeIdx === 2) {
      // THEME 2: NEON WAVES — 5 layered flowing stem ribbons anchored over each stem!
      const baseY = horizonY - h * 0.09;
      for (let s = 0; s < 5; s++) {
        const sc = slotCols[s];
        const e = sc.active && !sc.muted ? smoothVu[s] : 0.05;
        const amp = 8 + e * h * 0.13 + (sc.active ? vizBeatPulse * 10 : 0);
        const yOff = baseY + (s - 2) * (h * 0.022);
        ctx.strokeStyle = sc.c1;
        ctx.lineWidth = sc.active ? 3.5 : 1.5;
        ctx.globalAlpha = sc.active ? (0.35 + e * 0.62) : 0.14;
        ctx.beginPath();
        const pts = 50;
        for (let k = 0; k <= pts; k++) {
          const frac = k / pts;
          const x = frac * w;
          const env = Math.sin(frac * Math.PI);
          const y = yOff + Math.sin(frac * 10 + t * (2.6 + s * 0.55) + s * 1.3) * amp * env
                        + Math.cos(frac * 22 - t * beatHz * 3.2 + s) * (amp * 0.35) * env;
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else {
      // THEME 3: GALLERY SHOWCASE — Minimalist beat-synced ambient halo!
      const cx = w * 0.5;
      const cy = h * 0.42;
      const r = Math.min(w, h) * (0.26 + vizBeatPulse * 0.06);
      ctx.strokeStyle = `rgba(${currentAccentRgb}, ${(0.24 + avg * 0.28).toFixed(3)})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  // ---- AUTHENTIC MOBILE STARTUP SPLASH (OPENMIX -> OM + DOGEMANTEN) ----
  function runTvBootSplash() {
    const el = document.createElement('div');
    el.id = 'tv-boot';
    el.innerHTML = `<style>
      #tv-boot { position: fixed; inset: 0; z-index: 9999; display: flex; flex-direction: column; align-items: center; justify-content: center; overflow: hidden; contain: strict; }
      #tv-boot .bt-bg { position: absolute; inset: 0; background: #000; will-change: opacity; }
      #tv-boot .bt-bg::after { content: ""; position: absolute; inset: 0;
        background-image: radial-gradient(rgba(255,255,255,.15) 2px, transparent 2.6px);
        background-size: 20px 20px;
        -webkit-mask-image: radial-gradient(ellipse 68% 58% at 50% 48%, #000 0%, #0009 46%, transparent 82%);
        mask-image: radial-gradient(ellipse 68% 58% at 50% 48%, #000 0%, #0009 46%, transparent 82%); }
      #tv-boot .bt-stage { position: relative; z-index: 1; width: min(74vw, 860px); height: min(28vh, 240px); display: grid; place-items: center; }
      #tv-boot .bt-word { position: absolute; width: 100%; height: auto; opacity: 0; will-change: transform, opacity; transform: translate3d(0,0,0) scale3d(.94,.94,1); }
      #tv-boot .bt-ring { position: absolute; width: 64px; height: 64px; opacity: 0; will-change: transform, opacity; }
      #tv-boot .bt-om-wrap { position: relative; width: min(34vw, 340px); height: min(22vh, 195px); display: grid; place-items: center; pointer-events: none; }
      #tv-boot .bt-part { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; will-change: transform, opacity; }
      #tv-boot .bt-studio { position: relative; z-index: 1; margin-top: min(3.4vh, 30px); display: flex; align-items: center; justify-content: center; gap: 0.08em;
        font-family: 'Segoe UI', Roboto, system-ui, sans-serif; font-weight: 900; font-size: min(4.2vh, 40px); letter-spacing: .16em; color: #fff;
        opacity: 0; will-change: transform, opacity; }
      #tv-boot .bt-vo { display: inline-block; width: 0.86em; height: 0.86em; vertical-align: -0.08em; margin: 0 0.06em 0 -0.06em; }

      #tv-boot.run .bt-bg     { animation: bt-bg 4.2s linear forwards; }
      #tv-boot.run .bt-word   { animation: bt-word 4.2s cubic-bezier(.22,1,.36,1) forwards; }
      #tv-boot.run .bt-ring   { animation: bt-ring 4.2s linear forwards; }
      #tv-boot.run .bt-o-g1   { animation: bt-o-g1 4.2s cubic-bezier(.22,1,.36,1) forwards; }
      #tv-boot.run .bt-m-g1   { animation: bt-m-g1 4.2s cubic-bezier(.22,1,.36,1) forwards; }
      #tv-boot.run .bt-o-g2   { animation: bt-o-g2 4.2s cubic-bezier(.22,1,.36,1) forwards; }
      #tv-boot.run .bt-m-g2   { animation: bt-m-g2 4.2s cubic-bezier(.22,1,.36,1) forwards; }
      #tv-boot.run .bt-o-main { animation: bt-o-main 4.2s cubic-bezier(.22,1,.36,1) forwards; }
      #tv-boot.run .bt-m-main { animation: bt-m-main 4.2s cubic-bezier(.22,1,.36,1) forwards; }
      #tv-boot.run .bt-studio { animation: bt-studio 4.2s cubic-bezier(.22,1,.36,1) forwards; }

      @keyframes bt-bg     { 0%, 84% { opacity: 1; } 100% { opacity: 0; } }
      @keyframes bt-word   { 0% { opacity: 0; transform: translate3d(0,6px,0) scale3d(.94,.94,1); } 14%,36% { opacity: 1; transform: translate3d(0,0,0) scale3d(1,1,1); } 43%,53% { opacity: .36; transform: translate3d(0,0,0) scale3d(.99,.99,1); } 60%,100% { opacity: 0; transform: translate3d(0,0,0) scale3d(.28,.92,1); } }
      @keyframes bt-ring   { 0%,38% { opacity: 0; transform: rotate(0deg) scale3d(.85,.85,1); } 43% { opacity: .95; transform: rotate(90deg) scale3d(1,1,1); } 53% { opacity: .95; transform: rotate(360deg) scale3d(1,1,1); } 58%,100% { opacity: 0; transform: rotate(460deg) scale3d(.7,.7,1); } }
      @keyframes bt-o-g1   { 0%,54% { opacity: 0; transform: translate3d(-58%,0,0); } 61% { opacity: .92; transform: translate3d(-24%,0,0); } 68%,100% { opacity: 0; transform: translate3d(0,0,0); } }
      @keyframes bt-m-g1   { 0%,54% { opacity: 0; transform: translate3d(58%,0,0); } 61% { opacity: .92; transform: translate3d(24%,0,0); } 68%,100% { opacity: 0; transform: translate3d(0,0,0); } }
      @keyframes bt-o-g2   { 0%,56% { opacity: 0; transform: translate3d(-44%,0,0); } 63% { opacity: .55; transform: translate3d(-12%,0,0); } 70%,100% { opacity: 0; transform: translate3d(0,0,0); } }
      @keyframes bt-m-g2   { 0%,56% { opacity: 0; transform: translate3d(44%,0,0); } 63% { opacity: .55; transform: translate3d(12%,0,0); } 70%,100% { opacity: 0; transform: translate3d(0,0,0); } }
      @keyframes bt-o-main { 0%,55% { opacity: 0; transform: translate3d(-34%,0,0) scale3d(.95,.95,1); } 63% { opacity: 1; transform: translate3d(1.2%,0,0) scale3d(1.03,1.03,1); } 69%,85% { opacity: 1; transform: translate3d(0,0,0) scale3d(1,1,1); } 100% { opacity: 0; transform: translate3d(0,0,0) scale3d(1.14,1.14,1); } }
      @keyframes bt-m-main { 0%,55% { opacity: 0; transform: translate3d(34%,0,0) scale3d(.95,.95,1); } 63% { opacity: 1; transform: translate3d(-1.2%,0,0) scale3d(1.03,1.03,1); } 69%,85% { opacity: 1; transform: translate3d(0,0,0) scale3d(1,1,1); } 100% { opacity: 0; transform: translate3d(0,0,0) scale3d(1.14,1.14,1); } }
      @keyframes bt-studio { 0% { opacity: 0; transform: translate3d(0,10px,0); } 14%,36% { opacity: 1; transform: translate3d(0,0,0); } 43%,53% { opacity: .45; transform: translate3d(0,0,0); } 62%,83% { opacity: 1; transform: translate3d(0,0,0); } 94%,100% { opacity: 0; transform: translate3d(0,8px,0); } }
    </style>
    <div class="bt-bg"></div>
    <div class="bt-stage">
      <svg class="bt-word" viewBox="0 0 820 150" xmlns="http://www.w3.org/2000/svg">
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
        <text x="410" y="118" text-anchor="middle" fill="url(#bt-grad-word)" font-family="Segoe UI, Arial Black, sans-serif" font-weight="900" font-size="136" letter-spacing="-4">OPENMIX</text>
      </svg>
      <svg class="bt-ring" viewBox="0 0 64 64" fill="none">
        <circle cx="32" cy="32" r="24" stroke="rgba(255,255,255,.22)" stroke-width="5"/>
        <path d="M32 8a24 24 0 0 1 24 24" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
      </svg>
      <div class="bt-om-wrap">
        <svg class="bt-part bt-o-g1" viewBox="0 0 320 180"><path fill="#FFFFFF" fill-rule="evenodd" d="M88 26c-38 0-68 28-68 64s30 64 68 64 68-28 68-64-30-64-68-64zm0 35c17 0 30 13 30 29s-13 29-30 29-30-13-30-29 13-29 30-29z"/></svg>
        <svg class="bt-part bt-m-g1" viewBox="0 0 320 180"><path fill="#FFFFFF" d="M116 152L178 28h40v54l38-54h42v124h-38V82l-38 56h-22V88l-38 64h-46z"/></svg>
        <svg class="bt-part bt-o-g2" viewBox="0 0 320 180"><path fill="#FF8C1A" fill-rule="evenodd" d="M88 26c-38 0-68 28-68 64s30 64 68 64 68-28 68-64-30-64-68-64zm0 35c17 0 30 13 30 29s-13 29-30 29-30-13-30-29 13-29 30-29z"/></svg>
        <svg class="bt-part bt-m-g2" viewBox="0 0 320 180"><path fill="#00BFF3" d="M116 152L178 28h40v54l38-54h42v124h-38V82l-38 56h-22V88l-38 64h-46z"/></svg>
        <svg class="bt-part bt-o-main" viewBox="0 0 320 180">
          <defs><linearGradient id="bt-go" x1="8%" y1="65%" x2="92%" y2="22%"><stop offset="0%" stop-color="#FFF100"/><stop offset="48%" stop-color="#FF8C1A"/><stop offset="100%" stop-color="#EB0C6D"/></linearGradient></defs>
          <path fill="url(#bt-go)" fill-rule="evenodd" d="M88 26c-38 0-68 28-68 64s30 64 68 64 68-28 68-64-30-64-68-64zm0 35c17 0 30 13 30 29s-13 29-30 29-30-13-30-29 13-29 30-29z"/>
        </svg>
        <svg class="bt-part bt-m-main" viewBox="0 0 320 180">
          <defs><linearGradient id="bt-gm" x1="0%" y1="55%" x2="100%" y2="45%"><stop offset="0%" stop-color="#00BFF3"/><stop offset="52%" stop-color="#35C4A0"/><stop offset="100%" stop-color="#50B048"/></linearGradient></defs>
          <path fill="url(#bt-gm)" d="M116 152L178 28h40v54l38-54h42v124h-38V82l-38 56h-22V88l-38 64h-46z"/>
        </svg>
      </div>
    </div>
    <div class="bt-studio">
      <span>D</span><svg class="bt-vo" viewBox="0 0 40 40" fill="none"><circle cx="20" cy="20" r="15" stroke="#fff" stroke-width="6"/><circle cx="20" cy="20" r="5.5" fill="#fff"/></svg><span>GEMANTEN</span>
    </div>`;
    document.body.appendChild(el);
    let doneFlag = false;
    let timer = null;
    const finish = () => {
      if (doneFlag) return;
      doneFlag = true;
      dismissBootSplash = null;
      clearTimeout(timer);
      el.remove();
    };
    dismissBootSplash = finish;
    el.onclick = finish;
    apiRequest('POST', '/api/uisfx', { name: 'SplashAnim' });
    requestAnimationFrame(() => el.classList.add('run'));
    timer = setTimeout(finish, 4300);
  }

  // ---- BOOT ----
  function init() {
    applyTvDisplayPrefs();
    buildSlotDom();
    dockBtns = Array.from(document.querySelectorAll('#action-dock .dock-btn'));
    dockBtns.forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        zone = 'dock';
        dockIndex = idx;
        updateStageFocus();
        triggerDockAction(btn.dataset.dock);
      });
    });

    $('sm-art-btn')?.addEventListener('click', () => openBigArtModal(openSlotPad));
    $('modal-art-full')?.addEventListener('click', () => closeBigArtModal());
    $('modal-setup')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-setup],[data-num]');
      if (btn) runSetupAction(btn);
    });
    attachImgRetry($('viz-art'));
    attachImgRetry($('sm-art'));
    attachImgRetry($('af-img'));
    $('lib-grid')?.addEventListener('error', e => {
      const t = e.target;
      if (t && t.tagName === 'IMG') {
        const src = t.dataset.origSrc || t.getAttribute('src') || '';
        if (!src) return;
        t.dataset.origSrc = src;
        const tries = Number(t.dataset.retry || 0);
        if (tries >= 2) return;
        t.dataset.retry = String(tries + 1);
        setTimeout(() => { t.src = `${src}${src.includes('?') ? '&' : '?'}r=${tries + 1}`; }, 250 * (tries + 1));
      }
    }, true);

    if (hasNative && typeof window.OMTv.getBootInfo === 'function') {
      try { boot = JSON.parse(window.OMTv.getBootInfo()); } catch { }
    }
    phoneHost = boot.phoneHost || '';
    activeMode = (boot.preferredMode === 'standalone' && boot.standaloneReady) ? 'standalone' : (boot.standaloneReady ? 'standalone' : 'companion');

    refreshClock();
    setInterval(refreshClock, 10000);
    window.addEventListener('resize', resizeVizCanvas);

    updateStageFocus();
    updateModeHud();
    runTvBootSplash();

    if (activeMode === 'companion' && !phoneHost) {
      triggerPhoneDiscovery();
    }

    pollOnce(true).then(scheduleNextPoll);
    startAnimLoop();
  }

  init();
})();
