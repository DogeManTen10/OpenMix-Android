// OpenMix — Desk Stand / TV Ambient Smart-Clock Mode
// Sleek always-on flip-clock / ambient music display with live hopping DropMix art, BPM pulse, OLED drift & tap-to-reveal controls!
(() => {
  const SLOT_COL = ['#FFF100', '#EB0C6D', '#B04BFF', '#00BFF3', '#50B048'];
  const STYLES = [
    { id: 'flip', label: 'SPLIT-FLAP' },
    { id: 'minimal', label: 'MINIMAL GLOW' },
    { id: 'hero', label: 'ALBUM HERO' }
  ];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const postJson = (u, b) => window.OMPost ? window.OMPost(u, b) : fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) });

  let layer = null, rafId = 0, dockTimer = 0;
  let styleId = 'flip', use24h = false;
  let lastHM = '', lastCardsKey = '', activeHeroIdx = 0, heroCycleAt = 0;
  let catalogCache = null;

  try {
    const saved = localStorage.getItem('om-clock-style');
    if (saved && STYLES.some(s => s.id === saved)) styleId = saved;
    use24h = localStorage.getItem('om-clock-24h') === '1';
  } catch {}

  function ensureStyle() {
    if (document.getElementById('om-sc-style')) return;
    const s = document.createElement('style');
    s.id = 'om-sc-style';
    s.textContent = `
      #om-sclock{position:fixed;inset:0;z-index:9480;background:#04050a;color:#fff;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);
        overflow:hidden;user-select:none;-webkit-user-select:none;animation:sc-in .32s ease both}
      @keyframes sc-in{from{opacity:0}to{opacity:1}}

      /* Dynamic reactive blurred art background */
      #om-sclock .sc-bg{position:absolute;inset:-8%;background-size:cover;background-position:center;
        filter:blur(64px) saturate(1.5) brightness(.38);transform:scale(1.1);transition:background-image .9s ease;z-index:0}
      #om-sclock .sc-vignette{position:absolute;inset:0;z-index:1;
        background:radial-gradient(ellipse at 50% 45%,rgba(5,7,14,.25) 0%,rgba(3,4,8,.88) 82%)}

      /* Burn-in safe drifting main container */
      #om-sclock .sc-stage{position:relative;z-index:2;width:100%;height:100%;box-sizing:border-box;
        padding:clamp(22px,4vh,48px) clamp(20px,4vw,56px);
        display:flex;flex-direction:column;justify-content:space-between;align-items:center;
        will-change:transform}

      /* Top status strip */
      #om-sclock .sc-top{width:100%;display:flex;align-items:center;justify-content:space-between;gap:14px;opacity:.88}
      #om-sclock .sc-date{font:800 clamp(12px,1.7vw,17px)/1 inherit;letter-spacing:.22em;color:#cfd8f0;text-transform:uppercase}
      #om-sclock .sc-bpm{padding:7px 14px;border-radius:999px;background:rgba(255,255,255,.08);
        border:1px solid rgba(255,255,255,.18);font:900 clamp(11px,1.4vw,14px)/1 inherit;letter-spacing:.14em;color:#fff;
        backdrop-filter:blur(10px);white-space:nowrap}

      /* Center showcase (adapts cleanly to all 3 styles) */
      #om-sclock .sc-center{flex:1;width:100%;min-height:0;display:flex;align-items:center;justify-content:center;
        gap:clamp(24px,4.5vw,68px);flex-wrap:wrap}

      /* --- SPLIT-FLAP CLOCK --- */
      #om-sclock .sc-flap-wrap{display:flex;align-items:center;gap:clamp(8px,1.4vw,18px);perspective:900px}
      #om-sclock .sc-flap{position:relative;width:clamp(108px,18vw,230px);height:clamp(132px,24vh,268px);
        border-radius:clamp(14px,2vw,26px);background:linear-gradient(180deg,#1b1f30 0%,#121522 49%,#0b0d16 51%,#161a28 100%);
        border:2px solid rgba(255,255,255,.15);
        box-shadow:0 24px 64px rgba(0,0,0,.8),inset 0 2px 0 rgba(255,255,255,.14);
        display:grid;place-items:center;font-family:"DropMix DIN",var(--o-din,sans-serif);
        font-weight:900;font-size:clamp(74px,13vw,166px);line-height:1;letter-spacing:-.02em;color:#f8fbff;overflow:hidden}
      #om-sclock .sc-flap::after{content:"";position:absolute;left:0;right:0;top:50%;height:3px;background:rgba(0,0,0,.82);
        box-shadow:0 1px 0 rgba(255,255,255,.09)}
      #om-sclock .sc-flap.tick{animation:sc-flap-flip .42s cubic-bezier(.2,.85,.3,1)}
      @keyframes sc-flap-flip{0%{transform:rotateX(-35deg)}55%{transform:rotateX(12deg)}100%{transform:rotateX(0)}}
      #om-sclock .sc-ampm{position:absolute;bottom:10px;left:12px;font:900 clamp(11px,1.3vw,15px)/1 inherit;
        letter-spacing:.14em;color:#8fa0c8}
      #om-sclock .sc-colon{font-family:"DropMix DIN",var(--o-din,sans-serif);font-weight:900;
        font-size:clamp(60px,10vw,132px);line-height:1;color:#fff;opacity:.92;transition:transform .12s ease,opacity .12s ease}

      /* --- MINIMAL GLOW CLOCK --- */
      #om-sclock .sc-min-time{font-family:"DropMix DIN",var(--o-din,sans-serif);font-weight:900;
        font-size:clamp(92px,20vw,248px);line-height:.92;letter-spacing:.03em;color:#fff;
        text-shadow:0 0 48px rgba(0,229,255,.35),0 18px 60px rgba(0,0,0,.78);display:flex;align-items:baseline;gap:.04em}
      #om-sclock .sc-min-ampm{font-size:clamp(22px,3.2vw,42px);letter-spacing:.14em;color:#9eb2dc;margin-left:10px}

      /* --- LIVE HOPPING CARD ART HERO --- */
      #om-sclock .sc-art-wrap{position:relative;display:flex;flex-direction:column;align-items:center;gap:14px}
      #om-sclock .sc-art-card{position:relative;width:clamp(170px,26vw,310px);aspect-ratio:1/1;border-radius:24px;overflow:hidden;
        border:3px solid var(--ac,#00E5FF);background:#090b12;
        box-shadow:0 26px 76px rgba(0,0,0,.85),0 0 48px -10px var(--ac,#00E5FF);
        transition:border-color .4s ease,box-shadow .4s ease;will-change:transform}
      #om-sclock.style-hero .sc-art-card{width:clamp(220px,34vw,390px)}
      #om-sclock .sc-art-card img{width:100%;height:100%;object-fit:cover;display:block}
      #om-sclock .sc-art-empty{width:100%;height:100%;display:grid;place-items:center;text-align:center;padding:20px;
        background:radial-gradient(circle at 50% 40%,#1d233a,#090b13);color:#9eb0d8;font:800 13px/1.5 inherit;letter-spacing:.14em}
      #om-sclock .sc-art-meta{text-align:center;max-width:min(420px,86vw)}
      #om-sclock .sc-art-song{font:900 clamp(17px,2.3vw,26px)/1.15 inherit;letter-spacing:.04em;color:#fff;
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-sclock .sc-art-artist{font:700 clamp(12px,1.5vw,15px)/1.2 inherit;letter-spacing:.18em;color:#b2bedd;
        text-transform:uppercase;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

      /* Bottom Mini Deck + VU Ribbon */
      #om-sclock .sc-bottom{width:100%;display:flex;flex-direction:column;align-items:center;gap:12px}
      #om-sclock .sc-deck{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
      #om-sclock .sc-mini{width:clamp(46px,6.2vw,72px);aspect-ratio:1/1;border-radius:12px;overflow:hidden;
        border:2px solid var(--sc);background:rgba(10,12,20,.7);box-shadow:0 8px 22px rgba(0,0,0,.6);
        transition:transform .14s ease,opacity .25s ease;will-change:transform}
      #om-sclock .sc-mini.empty{opacity:.25;border-style:dashed}
      #om-sclock .sc-mini img{width:100%;height:100%;object-fit:cover;display:block}
      #om-sclock .sc-vu{width:min(520px,84vw);height:16px;display:flex;align-items:flex-end;justify-content:center;gap:4px}
      #om-sclock .sc-vu i{flex:1;height:4px;border-radius:99px;background:rgba(255,255,255,.28);transition:height .08s linear}

      /* Tap-to-reveal floating control dock */
      #om-sclock .sc-dock{position:fixed;left:50%;bottom:max(22px,env(safe-area-inset-bottom));z-index:10;
        transform:translate(-50%,22px);opacity:0;pointer-events:none;
        display:flex;align-items:center;gap:8px;padding:10px 14px;border-radius:999px;
        background:rgba(10,12,22,.9);border:1.5px solid rgba(255,255,255,.24);backdrop-filter:blur(16px);
        box-shadow:0 20px 60px rgba(0,0,0,.85);transition:opacity .26s ease,transform .26s ease;flex-wrap:wrap;justify-content:center;max-width:94vw}
      #om-sclock.dock-on .sc-dock{opacity:1;pointer-events:auto;transform:translate(-50%,0)}
      #om-sclock .sc-btn{padding:9px 14px;border-radius:999px;border:1.5px solid rgba(255,255,255,.22);
        background:#171c2e;color:#fff;font:900 11px/1 inherit;letter-spacing:.11em;cursor:pointer;white-space:nowrap}
      #om-sclock .sc-btn:active{transform:scale(.94)}
      #om-sclock .sc-btn.acc{border-color:#00E5FF;color:#00E5FF}
      #om-sclock .sc-btn.dm{border-color:#EB0C6D;color:#FF7AB8}
      #om-sclock .sc-btn.exit{border-color:rgba(255,90,90,.55);color:#ff9090}
    `;
    document.head.appendChild(s);
  }

  function revealDock() {
    if (!layer) return;
    layer.classList.add('dock-on');
    clearTimeout(dockTimer);
    dockTimer = setTimeout(() => { if (layer) layer.classList.remove('dock-on'); }, 4500);
  }

  function renderLayout() {
    if (!layer) return;
    layer.classList.remove('style-flip', 'style-minimal', 'style-hero');
    layer.classList.add('style-' + styleId);
    const center = layer.querySelector('#sc-center');
    if (!center) return;

    const artBlock = `<div class="sc-art-wrap">
      <div class="sc-art-card" id="sc-art-card"><div class="sc-art-empty">PLAY CARDS TO LIGHT UP<br>THE AMBIENT STAGE</div></div>
      <div class="sc-art-meta">
        <div class="sc-art-song" id="sc-song">OPENMIX STANDBY</div>
        <div class="sc-art-artist" id="sc-artist">TAP ANYWHERE FOR CONTROLS</div>
      </div>
    </div>`;

    if (styleId === 'flip') {
      center.innerHTML = `<div class="sc-flap-wrap">
        <div class="sc-flap" id="sc-hh"><span id="sc-hh-v">--</span><span class="sc-ampm" id="sc-ampm"></span></div>
        <div class="sc-colon" id="sc-col">:</div>
        <div class="sc-flap" id="sc-mm"><span id="sc-mm-v">--</span></div>
      </div>${artBlock}`;
    } else if (styleId === 'minimal') {
      center.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;gap:18px;text-align:center">
        <div class="sc-min-time"><span id="sc-hh-v">--</span><span id="sc-col">:</span><span id="sc-mm-v">--</span><span class="sc-min-ampm" id="sc-ampm"></span></div>
        <div class="sc-art-meta">
          <div class="sc-art-song" id="sc-song">OPENMIX STANDBY</div>
          <div class="sc-art-artist" id="sc-artist">TAP ANYWHERE FOR CONTROLS</div>
        </div>
      </div>`;
    } else {
      center.innerHTML = `${artBlock}<div style="display:flex;flex-direction:column;align-items:center;gap:6px">
        <div class="sc-min-time" style="font-size:clamp(64px,12vw,146px)"><span id="sc-hh-v">--</span><span id="sc-col">:</span><span id="sc-mm-v">--</span><span class="sc-min-ampm" id="sc-ampm" style="font-size:clamp(18px,2.4vw,30px)"></span></div>
      </div>`;
    }
    const stBtn = layer.querySelector('#sc-style-btn');
    const cur = STYLES.find(x => x.id === styleId) || STYLES[0];
    if (stBtn) stBtn.textContent = '🎨 ' + cur.label;
    lastHM = '';
    lastCardsKey = '';
  }

  async function shuffleMix() {
    revealDock();
    try {
      if (!catalogCache) {
        const res = await fetch('/api/cards').then(r => r.json());
        catalogCache = Array.isArray(res) ? res : (res.cards || []);
      }
      if (!catalogCache.length) return;
      const byType = t => catalogCache.filter(c => c.type === t);
      const pick = arr => arr.length ? arr[Math.floor(Math.random() * arr.length)] : null;
      const chosen = [
        { pad: 0, card: pick(byType('Lead')) },
        { pad: 1, card: pick(byType('Loop')) },
        { pad: 3, card: pick(byType('Beat')) },
        { pad: 4, card: pick(byType('Bass')) }
      ].filter(x => x.card);
      await postJson('/api/digital/clear', {});
      for (const x of chosen) {
        await postJson('/api/digital/play', { cid: x.card.cid, pad: x.pad });
      }
      window.OMGamepad?.pulse?.(0.5, 70, 0.7);
      window.OMToast?.('🎲 FRESH AMBIENT MIX SHUFFLED!');
    } catch {}
  }

  function tick(ts) {
    if (!layer) return;
    const now = new Date();
    let h = now.getHours();
    const ampm = use24h ? '' : (h >= 12 ? 'PM' : 'AM');
    if (!use24h) h = (h % 12) || 12;
    const hh = use24h ? String(h).padStart(2, '0') : String(h);
    const mm = String(now.getMinutes()).padStart(2, '0');
    const hmKey = hh + ':' + mm + ampm;

    if (hmKey !== lastHM) {
      const prevH = lastHM.split(':')[0];
      const prevM = (lastHM.split(':')[1] || '').slice(0, 2);
      lastHM = hmKey;
      const hhEl = layer.querySelector('#sc-hh-v');
      const mmEl = layer.querySelector('#sc-mm-v');
      const apEl = layer.querySelector('#sc-ampm');
      if (hhEl) hhEl.textContent = hh;
      if (mmEl) mmEl.textContent = mm;
      if (apEl) apEl.textContent = ampm;
      if (styleId === 'flip') {
        if (prevH && prevH !== hh) {
          const f = layer.querySelector('#sc-hh');
          if (f) { f.classList.remove('tick'); void f.offsetWidth; f.classList.add('tick'); }
        }
        if (prevM && prevM !== mm) {
          const f = layer.querySelector('#sc-mm');
          if (f) { f.classList.remove('tick'); void f.offsetWidth; f.classList.add('tick'); }
        }
      }
      const dEl = layer.querySelector('#sc-date');
      if (dEl) dEl.textContent = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    }

    // Read live OpenMix board & audio state
    const st = window.OMState && window.OMState();
    const pads = (st && st.pads) || [];
    const active = [];
    for (let k = 0; k < 5; k++) {
      const c = pads[k] && pads[k].top;
      if (c) active.push({ pad: k, card: c });
    }

    const mx = st && st.mix;
    const bpm = (mx && mx.tempo) || (active[0] && active[0].card.bpm) || 120;
    const beatPhase = ((ts / 1000) * (bpm / 60)) % 1;
    const pulse = active.length ? Math.pow(Math.max(0, 1 - beatPhase * 2.2), 2) : 0;

    // Pulse colon cleanly to the BPM (or gentle 1Hz tick when idle)
    const colEl = layer.querySelector('#sc-col');
    if (colEl) {
      const op = active.length ? (0.45 + 0.55 * pulse) : (now.getMilliseconds() < 500 ? 0.92 : 0.35);
      colEl.style.opacity = op.toFixed(2);
      colEl.style.transform = `scale(${(1 + pulse * 0.08).toFixed(3)})`;
    }

    // BPM / Key badge
    const bpmEl = layer.querySelector('#sc-bpm');
    if (bpmEl) {
      if (active.length) {
        const keyTxt = mx && mx.key ? ` · ${mx.key} ${mx.minor ? 'MIN' : 'MAJ'}` : '';
        bpmEl.textContent = `♪ ${Math.round(bpm)} BPM${keyTxt}`;
      } else {
        bpmEl.textContent = 'OPENMIX CLOCK';
      }
    }

    // Cycle hero card every 12 seconds among playing cards
    if (active.length > 1 && ts - heroCycleAt > 12000) {
      heroCycleAt = ts;
      activeHeroIdx = (activeHeroIdx + 1) % active.length;
    } else if (activeHeroIdx >= active.length) {
      activeHeroIdx = 0;
    }
    const hero = active[activeHeroIdx] || null;
    const cardsKey = active.map(x => `${x.pad}:${x.card.cid}`).join('|') + '#' + (hero ? hero.card.cid : '');

    if (cardsKey !== lastCardsKey) {
      lastCardsKey = cardsKey;
      const bg = layer.querySelector('#sc-bg');
      const cardBox = layer.querySelector('#sc-art-card');
      const songEl = layer.querySelector('#sc-song');
      const artEl = layer.querySelector('#sc-artist');
      const deckEl = layer.querySelector('#sc-deck');

      if (hero) {
        const imgUrl = '/art/' + encodeURIComponent(hero.card.image);
        const col = SLOT_COL[hero.pad] || '#00E5FF';
        if (bg) bg.style.backgroundImage = `url("${imgUrl}")`;
        if (cardBox) {
          cardBox.style.setProperty('--ac', col);
          cardBox.innerHTML = `<img src="${imgUrl}" alt="" draggable="false">`;
        }
        if (songEl) songEl.textContent = hero.card.name;
        if (artEl) artEl.textContent = hero.card.artist + (active.length > 1 ? `  •  +${active.length - 1} IN MIX` : '');
      } else {
        if (bg) bg.style.backgroundImage = 'none';
        if (cardBox) {
          cardBox.style.setProperty('--ac', '#384568');
          cardBox.innerHTML = `<div class="sc-art-empty">DROP CARDS OR TAP<br>🎲 SHUFFLE MIX</div>`;
        }
        if (songEl) songEl.textContent = 'OPENMIX STANDBY';
        if (artEl) artEl.textContent = 'TAP ANYWHERE FOR CONTROLS';
      }

      if (deckEl) {
        deckEl.innerHTML = [0, 1, 2, 3, 4].map(k => {
          const c = pads[k] && pads[k].top;
          return `<div class="sc-mini${c ? '' : ' empty'}" data-k="${k}" style="--sc:${SLOT_COL[k]}">${c ? `<img src="/art/${encodeURIComponent(c.image)}" alt="">` : ''}</div>`;
        }).join('');
      }
    }

    // Live hopping animation on hero art & mini deck cards + VU ribbon
    const vuArr = (st && st.vu) || [0, 0, 0, 0, 0];
    const cardBox = layer.querySelector('#sc-art-card');
    if (cardBox && hero) {
      const v = Math.max(pulse * 0.75, Number(vuArr[hero.pad]) || 0);
      cardBox.style.transform = `translateY(${(-v * 14).toFixed(1)}px) scale(${(1 + v * 0.032).toFixed(3)})`;
    }
    layer.querySelectorAll('.sc-mini:not(.empty)').forEach(m => {
      const k = Number(m.dataset.k);
      const v = Math.max(pulse * 0.55, Number(vuArr[k]) || 0);
      m.style.transform = `translateY(${(-v * 9).toFixed(1)}px)`;
    });
    const vuBars = layer.querySelectorAll('#sc-vu i');
    const nBars = vuBars.length;
    for (let i = 0; i < nBars; i++) {
      const slotK = Math.min(4, Math.floor((i / nBars) * 5));
      const base = active.length ? Math.max(pulse * 0.55, Number(vuArr[slotK]) || 0) : 0;
      const wave = active.length ? (0.45 + 0.55 * Math.abs(Math.sin(ts * 0.008 + i * 0.55))) : 0.12;
      const hPx = Math.max(3, Math.round(3 + base * wave * 15));
      vuBars[i].style.height = hPx + 'px';
      vuBars[i].style.background = active.length ? SLOT_COL[slotK] : 'rgba(255,255,255,.16)';
    }

    // Subtle OLED burn-in prevention drift (±7px over 90 seconds)
    const stage = layer.querySelector('#sc-stage');
    if (stage) {
      const dx = Math.sin(ts * 0.00007) * 7;
      const dy = Math.cos(ts * 0.000053) * 6;
      stage.style.transform = `translate3d(${dx.toFixed(1)}px,${dy.toFixed(1)}px,0)`;
    }

    rafId = requestAnimationFrame(tick);
  }

  function cycleStyle() {
    const idx = STYLES.findIndex(s => s.id === styleId);
    styleId = STYLES[(idx + 1) % STYLES.length].id;
    try { localStorage.setItem('om-clock-style', styleId); } catch {}
    renderLayout();
    revealDock();
  }

  function onKey(e) {
    if (!layer) return;
    if (e.key === 'Escape') { close(); return; }
    revealDock();
  }

  function open() {
    if (layer) return;
    ensureStyle();
    layer = document.createElement('div');
    layer.id = 'om-sclock';
    layer.innerHTML = `
      <div class="sc-bg" id="sc-bg"></div>
      <div class="sc-vignette"></div>
      <div class="sc-stage" id="sc-stage">
        <div class="sc-top">
          <div class="sc-date" id="sc-date"></div>
          <div class="sc-bpm" id="sc-bpm">OPENMIX CLOCK</div>
        </div>
        <div class="sc-center" id="sc-center"></div>
        <div class="sc-bottom">
          <div class="sc-deck" id="sc-deck"></div>
          <div class="sc-vu" id="sc-vu">${'<i></i>'.repeat(25)}</div>
        </div>
      </div>
      <div class="sc-dock" id="sc-dock">
        <button class="sc-btn acc" id="sc-style-btn">🎨 SPLIT-FLAP</button>
        <button class="sc-btn" id="sc-shuf-btn">🎲 SHUFFLE MIX</button>
        <button class="sc-btn dm" id="sc-dm-btn">⚡ DROPMIX</button>
        <button class="sc-btn" id="sc-24-btn">${use24h ? '24H' : '12H'}</button>
        <button class="sc-btn exit" id="sc-exit-btn">✕ EXIT</button>
      </div>
    `;
    document.body.appendChild(layer);
    renderLayout();
    revealDock();

    layer.onclick = ev => {
      if (ev.target.closest('#sc-dock')) return;
      if (layer.classList.contains('dock-on')) {
        clearTimeout(dockTimer);
        layer.classList.remove('dock-on');
      } else {
        revealDock();
      }
    };
    layer.querySelector('#sc-style-btn').onclick = ev => { ev.stopPropagation(); cycleStyle(); };
    layer.querySelector('#sc-shuf-btn').onclick = ev => { ev.stopPropagation(); shuffleMix(); };
    layer.querySelector('#sc-dm-btn').onclick = ev => {
      ev.stopPropagation(); revealDock();
      postJson('/api/button', {});
      window.OMGamepad?.pulse?.(0.7, 90, 0.8);
      window.OMToast?.('⚡ DROPMIX TRANSITION!');
    };
    layer.querySelector('#sc-24-btn').onclick = ev => {
      ev.stopPropagation();
      use24h = !use24h;
      try { localStorage.setItem('om-clock-24h', use24h ? '1' : '0'); } catch {}
      ev.currentTarget.textContent = use24h ? '24H' : '12H';
      lastHM = '';
      revealDock();
    };
    layer.querySelector('#sc-exit-btn').onclick = ev => { ev.stopPropagation(); close(); };

    window.addEventListener('keydown', onKey);
    heroCycleAt = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function close() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    clearTimeout(dockTimer);
    window.removeEventListener('keydown', onKey);
    if (layer) { layer.remove(); layer = null; }
  }

  window.OMSmartClock = { open, close, cycleStyle, isOpen: () => !!layer };
})();
