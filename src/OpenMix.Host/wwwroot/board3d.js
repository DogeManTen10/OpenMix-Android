// OpenMix — Photorealistic 3D Physical DropMix Board View
// Interactive angled 3D hardware deck with 5 glowing RGB LED card slots, physical card slap-down animations,
// live VU LED reactivity, and a clickable glowing DropMix transition button!
(() => {
  const TYPE_COL = { Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Fx: '#C64BFF', Wild: '#FFFFFF' };
  const SLOT_COL = ['#FFF100', '#EB0C6D', '#00BFF3', '#2996FF', '#50B048'];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const postJson = (u, b) => window.OMPost ? window.OMPost(u, b) : fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) });

  let layer = null, rafId = 0;
  let tiltX = 36, tiltZ = 0;
  let dragging = false, dragX = 0, dragY = 0;
  const prevCids = ['', '', '', '', ''];
  let dmFlashUntil = 0;

  function ensureStyle() {
    if (document.getElementById('om-b3d-style')) return;
    const s = document.createElement('style');
    s.id = 'om-b3d-style';
    s.textContent = `
      #om-b3d{position:fixed;inset:0;z-index:8400;background:radial-gradient(ellipse at 50% 35%,#141a2e 0%,#04050a 76%);
        color:#fff;font-family:var(--o-avenir,system-ui,sans-serif);display:flex;flex-direction:column;overflow:hidden;user-select:none;-webkit-user-select:none}
      #om-b3d .b3-top{display:flex;align-items:center;gap:10px;padding:12px 18px;background:rgba(8,10,18,.86);border-bottom:1px solid #ffffff1a;z-index:5;flex-wrap:wrap}
      #om-b3d .b3-top b{font:900 16px/1 inherit;letter-spacing:.16em}
      #om-b3d .b3-meta{font:800 12px/1 var(--o-din,inherit);letter-spacing:.12em;color:#8eeaff;margin-left:auto}
      #om-b3d .b3-btn{padding:8px 14px;border-radius:999px;border:1.5px solid #ffffff34;background:#181c2b;color:#fff;font:900 11px/1 inherit;letter-spacing:.1em;cursor:pointer}
      #om-b3d .b3-btn:active{transform:scale(.95)}
      #om-b3d .b3-scene{flex:1;min-height:0;display:grid;place-items:center;perspective:1300px;touch-action:none;cursor:grab}
      #om-b3d .b3-scene:active{cursor:grabbing}

      /* Physical DropMix Hardware Deck Chassis */
      #om-b3d .b3-deck{position:relative;width:min(1060px,92vw);aspect-ratio:2.65;border-radius:34px;transform-style:preserve-3d;
        background:linear-gradient(180deg,#24262e 0%,#121319 48%,#0a0b0f 100%);
        border:3px solid rgba(255,255,255,.16);
        box-shadow:0 36px 0 #07080c,0 44px 90px rgba(0,0,0,.95),inset 0 2px 14px rgba(255,255,255,.14);
        display:grid;grid-template-columns:1fr 122px;align-items:center;gap:18px;padding:24px 28px;box-sizing:border-box;
        transition:transform 60ms linear}
      @media (max-width:740px){ #om-b3d .b3-deck{grid-template-columns:1fr 78px;padding:14px 16px;gap:10px;border-radius:22px} }
      #om-b3d .b3-deck::before{content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none;
        background-image:radial-gradient(rgba(255,255,255,.07) 1px,transparent 1.4px);background-size:9px 9px}

      #om-b3d .b3-slots{display:grid;grid-template-columns:repeat(5,1fr);gap:16px;height:100%;align-items:center;transform-style:preserve-3d}
      @media (max-width:740px){ #om-b3d .b3-slots{gap:7px} }
      #om-b3d .b3-slot{position:relative;aspect-ratio:0.74;border-radius:14px;background:#07080c;
        border:2.5px solid var(--lc,#333);box-shadow:inset 0 0 24px #000,0 0 var(--glow,14px) var(--lc,transparent);
        cursor:pointer;transform-style:preserve-3d;transition:box-shadow 70ms linear,border-color .15s}
      #om-b3d .b3-slot .led{position:absolute;left:10%;right:10%;top:-9px;height:6px;border-radius:999px;background:var(--lc,#333);
        box-shadow:0 0 var(--glow,16px) var(--lc,transparent);opacity:var(--ledop,.35)}
      #om-b3d .b3-slot .num{position:absolute;inset:0;display:grid;place-items:center;font:900 18px/1 inherit;letter-spacing:.12em;color:rgba(255,255,255,.22);pointer-events:none}
      #om-b3d .b3-card{position:absolute;inset:5px;border-radius:10px;overflow:hidden;background:#090b10;
        border:2px solid var(--lc,#fff);box-shadow:0 6px 0 #1b1d26,0 14px 26px rgba(0,0,0,.85);
        transform:translateZ(14px);display:flex;flex-direction:column}
      #om-b3d .b3-card.slap{animation:b3-slap .36s cubic-bezier(.16,1,.3,1) both}
      @keyframes b3-slap{0%{transform:translateZ(150px) scale(1.25) rotateX(-16deg);opacity:.3}70%{transform:translateZ(8px) scale(.97)}100%{transform:translateZ(14px) scale(1);opacity:1}}
      #om-b3d .b3-card img{width:100%;flex:1;min-height:0;object-fit:cover;display:block}
      #om-b3d .b3-card .lbl{padding:4px 5px;background:#08090d;font:900 9px/1.1 inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-transform:uppercase;text-align:center}

      /* Glowing Physical DropMix Button on right wing */
      #om-b3d .b3-dm{position:relative;width:100%;aspect-ratio:1;border-radius:50%;border:4px solid #353846;
        background:radial-gradient(circle at 38% 32%,#282b36,#0c0d12 72%);
        box-shadow:0 10px 0 #050608,0 0 28px rgba(0,229,255,.28),inset 0 2px 10px rgba(255,255,255,.2);
        cursor:pointer;display:grid;place-items:center;transform:translateZ(10px);transition:transform 70ms ease,box-shadow 120ms ease}
      #om-b3d .b3-dm:active{transform:translateZ(2px) scale(.94)}
      #om-b3d .b3-dm.flash{border-color:#fff;box-shadow:0 0 50px #00E5FF,0 0 80px #EB0C6D}
      #om-b3d .b3-dm img{width:64%;height:64%;object-fit:contain;pointer-events:none;filter:drop-shadow(0 0 10px rgba(255,255,255,.55))}

      #om-b3d .b3-foot{padding:10px 18px 14px;text-align:center;font:800 11.5px/1.2 inherit;letter-spacing:.14em;color:#8e9ab4}
    `;
    document.head.appendChild(s);
  }

  function syncBoard() {
    if (!layer) return;
    const st = window.OMState && window.OMState();
    const pads = (st && st.pads) || [];
    const mx = (st && st.mix) || {};
    const meta = layer.querySelector('#b3-meta');
    if (meta) {
      const bpm = mx.tempo ? `${Math.round(mx.tempo)} BPM` : '— BPM';
      const key = mx.key ? `${mx.key} ${mx.minor ? 'MIN' : 'MAJ'}` : '';
      meta.textContent = `${bpm}${key ? ' · ' + key : ''}`;
    }

    const vu = (window.__neoAudio && window.__neoAudio.shown) || [0, 0, 0, 0, 0];
    const now = performance.now();
    const isFlash = now < dmFlashUntil || !!mx.transitioning;
    const dmBtn = layer.querySelector('#b3-dm');
    if (dmBtn) dmBtn.classList.toggle('flash', isFlash);

    for (let i = 0; i < 5; i++) {
      const slotEl = layer.querySelector(`.b3-slot[data-slot="${i}"]`);
      if (!slotEl) continue;
      const c = pads[i] && pads[i].top;
      const cid = c ? c.cid : '';
      const energy = Number(vu[i]) || 0;
      const col = isFlash
        ? SLOT_COL[(i + Math.floor(now / 90)) % 5]
        : (c ? (c.type === 'Wild' ? SLOT_COL[(i + Math.floor(now / 380)) % 5] : (TYPE_COL[c.type] || SLOT_COL[i])) : SLOT_COL[i]);

      slotEl.style.setProperty('--lc', col);
      slotEl.style.setProperty('--glow', Math.round((c ? 14 : 6) + energy * 34 + (isFlash ? 22 : 0)) + 'px');
      slotEl.style.setProperty('--ledop', c ? (0.5 + energy * 0.5).toFixed(2) : '0.25');

      if (cid !== prevCids[i]) {
        prevCids[i] = cid;
        const holder = slotEl.querySelector('.b3-hold');
        if (holder) {
          holder.innerHTML = c
            ? `<div class="b3-card slap"><img src="/art/${encodeURIComponent(c.image || '')}" alt=""><div class="lbl">${esc(c.name)}</div></div>`
            : '';
        }
      }
    }

    const deck = layer.querySelector('#b3-deck');
    if (deck) deck.style.transform = `rotateX(${tiltX.toFixed(1)}deg) rotateZ(${tiltZ.toFixed(1)}deg)`;
    rafId = requestAnimationFrame(syncBoard);
  }

  function open() {
    ensureStyle();
    close();
    for (let i = 0; i < 5; i++) prevCids[i] = '__init__';
    tiltX = 34; tiltZ = 0;

    layer = document.createElement('div');
    layer.id = 'om-b3d';
    layer.innerHTML = `
      <div class="b3-top">
        <b>🎛️ 3D PHYSICAL DROPMIX BOARD</b>
        <span class="b3-meta" id="b3-meta">120 BPM</span>
        <button class="b3-btn" id="b3-rand">🎲 SHUFFLE MIX</button>
        <button class="b3-btn" id="b3-clear">CLEAR ALL</button>
        <button class="b3-btn" id="b3-close">✕ EXIT</button>
      </div>
      <div class="b3-scene" id="b3-scene">
        <div class="b3-deck" id="b3-deck">
          <div class="b3-slots">
            ${[0, 1, 2, 3, 4].map(i => `
              <div class="b3-slot" data-slot="${i}" style="--lc:${SLOT_COL[i]}">
                <div class="led"></div>
                <div class="num">${i + 1}</div>
                <div class="b3-hold"></div>
              </div>`).join('')}
          </div>
          <button class="b3-dm" id="b3-dm" title="DropMix Transition">
            <img src="/ui/sys_dropmix_button" alt="DropMix">
          </button>
        </div>
      </div>
      <div class="b3-foot">TAP ANY SLOT TO PLACE A CARD · RIGHT-CLICK SLOT TO LIFT · DRAG BACKGROUND TO TILT 3D BOARD</div>`;
    document.body.appendChild(layer);

    layer.querySelector('#b3-close').onclick = close;
    layer.querySelector('#b3-dm').onclick = () => {
      dmFlashUntil = performance.now() + 1350;
      postJson('/api/button', {});
      window.OMGamepad?.pulse?.(0.9, 130, 0.8);
      window.OMToast?.('⚡ DROPMIX TRANSITION!');
    };
    layer.querySelector('#b3-clear').onclick = () => {
      for (let i = 0; i < 5; i++) postJson('/api/digital/clear', { pad: i }).catch(() => {});
      window.OMToast?.('BOARD CLEARED');
    };
    layer.querySelector('#b3-rand').onclick = async () => {
      try {
        const cards = await fetch('/api/cards').then(r => r.json());
        const slotTypes = [['Lead', 'Wild'], ['Loop', 'Wild'], ['Wild', 'Loop', 'Beat'], ['Beat', 'Wild'], ['Bass', 'Wild']];
        const used = new Set();
        for (let i = 0; i < 5; i++) {
          const pool = cards.filter(c => slotTypes[i].includes(c.type) && !used.has(c.cid));
          if (!pool.length) continue;
          const pick = pool[Math.floor(Math.random() * pool.length)];
          used.add(pick.cid);
          setTimeout(() => postJson('/api/digital/play', { cid: pick.cid, pad: i }), i * 110);
        }
      } catch {}
    };

    layer.querySelectorAll('.b3-slot').forEach(slotEl => {
      const k = Number(slotEl.dataset.slot);
      slotEl.onclick = ev => { ev.stopPropagation(); window.OMDigital?.openForSlot?.(k); };
      slotEl.oncontextmenu = ev => {
        ev.preventDefault(); ev.stopPropagation();
        postJson('/api/digital/clear', { pad: k });
        window.OMToast?.(`LIFTED CARD FROM SLOT ${k + 1}`);
      };
    });

    const scene = layer.querySelector('#b3-scene');
    scene.addEventListener('pointerdown', ev => {
      if (ev.target.closest('.b3-slot, .b3-dm')) return;
      dragging = true; dragX = ev.clientX; dragY = ev.clientY;
      scene.setPointerCapture(ev.pointerId);
    });
    scene.addEventListener('pointermove', ev => {
      if (!dragging) return;
      tiltZ = Math.max(-18, Math.min(18, tiltZ + (ev.clientX - dragX) * 0.14));
      tiltX = Math.max(8, Math.min(54, tiltX - (ev.clientY - dragY) * 0.16));
      dragX = ev.clientX; dragY = ev.clientY;
    });
    const endDrag = () => { dragging = false; };
    scene.addEventListener('pointerup', endDrag);
    scene.addEventListener('pointercancel', endDrag);

    rafId = requestAnimationFrame(syncBoard);
  }

  function close() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (layer) { layer.remove(); layer = null; }
  }

  window.OMBoard3D = { open, close, isOpen: () => !!layer };
})();
