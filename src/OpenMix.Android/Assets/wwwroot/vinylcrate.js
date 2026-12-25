// OpenMix — 3D Holographic Foil Vinyl Crate Collection Browser
// Flip through all 440 cards like a physical 3D record-store crate with gyroscope / pointer foil shimmer & instant audio preview!
(() => {
  const TYPE_COL = { Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Wild: '#FFFFFF', Fx: '#B8B8C8' };
  let open = false, el = null, allCards = [], filtered = [], packs = [];
  let activePack = 'ALL', query = '', idx = 0;
  let audio = null, playingCid = null;
  let tiltX = 0, tiltY = 0, wheelLock = 0;

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function ensureStyle() {
    if (document.getElementById('om-vc-style')) return;
    const s = document.createElement('style');
    s.id = 'om-vc-style';
    s.textContent = `
      #om-vc{position:fixed;inset:0;z-index:9450;background:radial-gradient(ellipse at 50% 42%,#15182e 0%,#06070d 72%);
        color:#fff;font-family:var(--o-avenir,system-ui,sans-serif);display:flex;flex-direction:column;overflow:hidden;
        user-select:none;-webkit-user-select:none;animation:vc-in .25s ease both}
      @keyframes vc-in{from{opacity:0;transform:scale(1.03)}to{opacity:1;transform:scale(1)}}
      #om-vc .vc-top{display:flex;align-items:center;gap:10px;padding:12px 18px;background:rgba(10,12,22,.82);
        border-bottom:1px solid rgba(255,255,255,.14);flex-wrap:wrap;z-index:5}
      #om-vc .vc-ttl{font:900 17px/1 inherit;letter-spacing:.16em;color:#fff}
      #om-vc .vc-search{flex:1;min-width:160px;max-width:340px;padding:8px 14px;border-radius:999px;border:1.5px solid rgba(255,255,255,.22);
        background:rgba(4,6,12,.85);color:#fff;font:600 13px/1.2 inherit;outline:none}
      #om-vc .vc-search:focus{border-color:#00E5FF}
      #om-vc .vc-pack{padding:8px 12px;border-radius:999px;border:1.5px solid rgba(255,255,255,.22);background:#0c0e1a;color:#fff;
        font:700 12px/1.2 inherit;max-width:210px}
      #om-vc .vc-btn{padding:8px 14px;border-radius:999px;border:1.5px solid rgba(255,255,255,.28);background:#141828;color:#fff;
        font:900 11px/1 inherit;letter-spacing:.12em;cursor:pointer}
      #om-vc .vc-btn:active{transform:scale(.94)}
      #om-vc .vc-btn.pri{border-color:#39FF9E;color:#39FF9E}

      #om-vc .vc-stage{position:relative;flex:1;min-height:0;display:flex;align-items:center;justify-content:center;
        perspective:1300px;overflow:hidden;touch-action:pan-y}
      #om-vc .vc-track{position:relative;width:100%;height:min(54vh,420px);transform-style:preserve-3d;display:flex;align-items:center;justify-content:center}
      #om-vc .vc-item{position:absolute;width:min(42vh,64vw,320px);aspect-ratio:1/1;border-radius:20px;cursor:pointer;
        transition:transform .32s cubic-bezier(.18,.88,.26,1),opacity .26s ease,filter .26s ease;will-change:transform}
      #om-vc .vc-vinyl{position:absolute;inset:6%;border-radius:50%;z-index:0;
        background:radial-gradient(circle at 50% 50%,#111 0%,#111 19%,var(--cc) 20%,var(--cc) 27%,#0a0a0f 28%,#181822 38%,#0b0b12 48%,#191924 58%,#090910 70%,#151520 84%,#050508 100%);
        border:2px solid rgba(255,255,255,.18);box-shadow:0 12px 32px rgba(0,0,0,.75);
        transform:translateX(0) rotate(0deg);transition:transform .42s cubic-bezier(.16,1,.3,1)}
      #om-vc .vc-item.playing .vc-vinyl{transform:translateX(44%) rotate(360deg);animation:vc-spin 2.6s linear infinite}
      @keyframes vc-spin{from{transform:translateX(44%) rotate(0deg)}to{transform:translateX(44%) rotate(360deg)}}
      #om-vc .vc-sleeve{position:relative;z-index:1;width:100%;height:100%;border-radius:20px;overflow:hidden;
        border:3px solid var(--cc,#fff);box-shadow:0 24px 60px rgba(0,0,0,.78),0 0 34px -8px var(--cc,#fff);background:#070810}
      #om-vc .vc-sleeve img{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}
      #om-vc .vc-foil{position:absolute;inset:0;pointer-events:none;mix-blend-mode:color-dodge;opacity:0;transition:opacity .25s ease;
        background:linear-gradient(125deg,transparent 15%,rgba(255,60,180,.42) 32%,rgba(0,235,255,.46) 48%,rgba(255,241,0,.4) 64%,transparent 82%);
        background-size:220% 220%;background-position:var(--fx,50%) var(--fy,50%)}
      #om-vc .vc-item.center .vc-foil{opacity:.72}
      #om-vc .vc-badge{position:absolute;top:12px;left:12px;padding:5px 10px;border-radius:999px;background:rgba(8,10,18,.86);
        border:1.5px solid var(--cc,#fff);color:var(--cc,#fff);font:900 10px/1 inherit;letter-spacing:.12em}

      #om-vc .vc-foot{position:relative;z-index:5;padding:12px 20px max(18px,env(safe-area-inset-bottom));text-align:center;
        background:linear-gradient(0deg,rgba(6,7,14,.95),rgba(6,7,14,0));display:flex;flex-direction:column;align-items:center;gap:8px}
      #om-vc .vc-name{font:900 clamp(20px,3vw,30px)/1.1 inherit;letter-spacing:.04em}
      #om-vc .vc-art{font:700 14px/1.1 inherit;letter-spacing:.16em;color:#b8c2dd;text-transform:uppercase}
      #om-vc .vc-meta{font:700 11.5px/1.1 inherit;letter-spacing:.12em;color:#8490b0;text-transform:uppercase}
      #om-vc .vc-acts{display:flex;align-items:center;gap:10px;margin-top:4px;flex-wrap:wrap;justify-content:center}
      #om-vc .vc-nav{position:absolute;top:50%;transform:translateY(-50%);z-index:6;width:48px;height:48px;border-radius:50%;
        border:1.5px solid rgba(255,255,255,.28);background:rgba(10,12,22,.82);color:#fff;font-size:24px;cursor:pointer;display:grid;place-items:center}
      #om-vc .vc-nav.l{left:16px} #om-vc .vc-nav.r{right:16px}
      #om-vc .vc-nav:active{transform:translateY(-50%) scale(.92)}
    `;
    document.head.appendChild(s);
  }

  function stopAudio() {
    if (audio) { try { audio.pause(); audio.src = ''; } catch {} audio = null; }
    playingCid = null;
  }

  function togglePlayCurrent() {
    const c = filtered[idx];
    if (!c) return;
    if (playingCid === c.cid) {
      stopAudio();
      renderCards();
      return;
    }
    stopAudio();
    playingCid = c.cid;
    audio = new Audio('/api/cards/preview?cid=' + encodeURIComponent(c.cid));
    audio.loop = true;
    audio.play().catch(() => {});
    renderCards();
  }

  function dropCurrentToBoard() {
    const c = filtered[idx];
    if (!c) return;
    const defPad = { Lead: 0, Loop: 1, Beat: 3, Bass: 4, Wild: 2, Fx: 2 }[c.type] ?? 0;
    fetch('/api/digital/play', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid: c.cid, pad: defPad }) })
      .then(() => window.OMToast?.(`DROPPED "${c.name}" TO SLOT ${defPad + 1}`));
  }

  function applyFilter() {
    const q = query.trim().toLowerCase();
    filtered = allCards.filter(c => {
      if (activePack !== 'ALL' && (c.deck || '') !== activePack) return false;
      if (!q) return true;
      return (c.name || '').toLowerCase().includes(q) || (c.artist || '').toLowerCase().includes(q) || (c.deck || '').toLowerCase().includes(q) || (c.type || '').toLowerCase().includes(q);
    });
    idx = Math.max(0, Math.min(Math.max(0, filtered.length - 1), idx));
    renderCards();
  }

  function step(delta) {
    if (!filtered.length) return;
    idx = (idx + delta + filtered.length) % filtered.length;
    if (playingCid) {
      // Auto-preview next record if crate audio is spinning!
      playingCid = null;
      togglePlayCurrent();
    } else {
      renderCards();
    }
  }

  function updateFoil() {
    if (!el) return;
    const center = el.querySelector('.vc-item.center');
    if (!center) return;
    const rx = (-tiltY * 14).toFixed(1);
    const ry = (tiltX * 16).toFixed(1);
    center.style.transform = `translate3d(0,0,90px) rotateX(${rx}deg) rotateY(${ry}deg) scale(1.06)`;
    const foil = center.querySelector('.vc-foil');
    if (foil) {
      foil.style.setProperty('--fx', `${(50 + tiltX * 45).toFixed(1)}%`);
      foil.style.setProperty('--fy', `${(50 + tiltY * 45).toFixed(1)}%`);
    }
  }

  function renderCards() {
    if (!el) return;
    const track = el.querySelector('#vc-track');
    const foot = el.querySelector('#vc-foot');
    if (!filtered.length) {
      track.innerHTML = '<div style="color:#8a94b4;letter-spacing:.14em;font-weight:800">NO MATCHING CARDS</div>';
      foot.innerHTML = '';
      return;
    }
    const windowRadius = 4;
    const items = [];
    for (let d = -windowRadius; d <= windowRadius; d++) {
      const i = idx + d;
      if (i < 0 || i >= filtered.length) continue;
      const c = filtered[i];
      const col = TYPE_COL[c.type] || '#fff';
      const isCenter = d === 0;
      const isPlaying = playingCid === c.cid;
      const xOff = d * 175 + (d > 0 ? 45 : d < 0 ? -45 : 0);
      const zOff = isCenter ? 90 : -110 - Math.abs(d) * 75;
      const rotY = isCenter ? 0 : (d > 0 ? -42 : 42);
      const scale = isCenter ? 1.06 : Math.max(0.68, 0.9 - Math.abs(d) * 0.06);
      const op = isCenter ? 1 : Math.max(0.24, 0.84 - Math.abs(d) * 0.16);
      const artUrl = `/art/${encodeURIComponent(c.image)}${isCenter ? '?q=hd' : ''}`;
      items.push(`<div class="vc-item${isCenter ? ' center' : ''}${isPlaying ? ' playing' : ''}" data-vci="${i}" style="--cc:${col};z-index:${20 - Math.abs(d)};opacity:${op};transform:translate3d(${xOff}px,0,${zOff}px) rotateY(${rotY}deg) scale(${scale})">
        <div class="vc-vinyl"></div>
        <div class="vc-sleeve">
          <img src="${artUrl}" decoding="async" alt="">
          <div class="vc-foil"></div>
          <span class="vc-badge">${esc(c.type.toUpperCase())}</span>
        </div>
      </div>`);
    }
    track.innerHTML = items.join('');
    track.querySelectorAll('[data-vci]').forEach(node => {
      node.onclick = () => {
        const target = +node.dataset.vci;
        if (target === idx) togglePlayCurrent();
        else { idx = target; renderCards(); }
      };
    });
    updateFoil();

    const cur = filtered[idx];
    const isPlay = playingCid === cur.cid;
    foot.innerHTML = `
      <div class="vc-name">${esc(cur.name)}</div>
      <div class="vc-art">${esc(cur.artist)}</div>
      <div class="vc-meta">${esc(cur.deck || 'DROPMIX')} · ${cur.bpm ? Math.round(cur.bpm) + ' BPM' : ''}${cur.key && cur.key !== 'None' ? ' · ' + esc(cur.key) + ' ' + esc(cur.mode || '') : ''} · ${idx + 1} / ${filtered.length}</div>
      <div class="vc-acts">
        <button class="vc-btn pri" id="vc-play">${isPlay ? '■ STOP RECORD' : '▶ SPIN & PREVIEW'}</button>
        <button class="vc-btn" id="vc-drop">＋ DROP ON BOARD</button>
      </div>`;
    foot.querySelector('#vc-play').onclick = togglePlayCurrent;
    foot.querySelector('#vc-drop').onclick = dropCurrentToBoard;
  }

  function onOrient(e) {
    if (!open) return;
    const g = Number(e.gamma) || 0, b = Number(e.beta) || 0;
    tiltX = Math.max(-1, Math.min(1, g / 35));
    tiltY = Math.max(-1, Math.min(1, (b - 45) / 35));
    updateFoil();
  }
  function onMove(e) {
    if (!open) return;
    tiltX = ((e.clientX / Math.max(1, window.innerWidth)) - 0.5) * 2;
    tiltY = ((e.clientY / Math.max(1, window.innerHeight)) - 0.5) * 2;
    updateFoil();
  }
  function onKey(e) {
    if (!open) return;
    if (e.key === 'Escape') { close(); return; }
    if (e.target && e.target.tagName === 'INPUT') return;
    if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); togglePlayCurrent(); }
  }

  async function launch() {
    if (open) return;
    ensureStyle();
    open = true;
    el = document.createElement('div');
    el.id = 'om-vc';
    el.innerHTML = `
      <div class="vc-top">
        <span class="vc-ttl">💿 3D VINYL CRATE</span>
        <input class="vc-search" id="vc-search" type="search" placeholder="Search 440 cards, artists, packs…">
        <select class="vc-pack" id="vc-pack"><option value="ALL">ALL PACKS</option></select>
        <button class="vc-btn" id="vc-close">✕ CLOSE</button>
      </div>
      <div class="vc-stage" id="vc-stage">
        <button class="vc-nav l" id="vc-prev">‹</button>
        <div class="vc-track" id="vc-track"><div style="color:#8a94b4;letter-spacing:.14em;font-weight:800">LOADING VINYL CRATE…</div></div>
        <button class="vc-nav r" id="vc-next">›</button>
      </div>
      <div class="vc-foot" id="vc-foot"></div>`;
    document.body.appendChild(el);
    el.querySelector('#vc-close').onclick = close;
    el.querySelector('#vc-prev').onclick = () => step(-1);
    el.querySelector('#vc-next').onclick = () => step(1);
    el.querySelector('#vc-search').oninput = e => { query = e.target.value; idx = 0; applyFilter(); };
    el.querySelector('#vc-pack').onchange = e => { activePack = e.target.value; idx = 0; applyFilter(); };

    const stEl = el.querySelector('#vc-stage');
    stEl.addEventListener('wheel', e => {
      e.preventDefault();
      const now = performance.now();
      if (now - wheelLock < 95) return;
      wheelLock = now;
      step((e.deltaY + e.deltaX) > 0 ? 1 : -1);
    }, { passive: false });
    let sx = null;
    stEl.addEventListener('pointerdown', e => { if (!e.target.closest('button')) sx = e.clientX; });
    stEl.addEventListener('pointerup', e => {
      if (sx == null) return;
      const dx = e.clientX - sx; sx = null;
      if (Math.abs(dx) > 36) step(dx < 0 ? 1 : -1);
    });

    window.addEventListener('deviceorientation', onOrient);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('keydown', onKey);

    try {
      allCards = await fetch('/api/cards').then(r => r.json());
      packs = [...new Set(allCards.map(c => c.deck).filter(Boolean))].sort();
      const sel = el.querySelector('#vc-pack');
      if (sel) sel.innerHTML = '<option value="ALL">ALL PACKS (' + packs.length + ')</option>' + packs.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
      applyFilter();
    } catch {
      el.querySelector('#vc-track').innerHTML = '<div style="color:#ff5d7a">FAILED TO LOAD CARDS</div>';
    }
  }

  function close() {
    if (!open) return;
    open = false;
    stopAudio();
    window.removeEventListener('deviceorientation', onOrient);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('keydown', onKey);
    if (el) { el.remove(); el = null; }
  }

  window.OMVinylCrate = { open: launch, close, isOpen: () => open, step, togglePlay: togglePlayCurrent };
})();
