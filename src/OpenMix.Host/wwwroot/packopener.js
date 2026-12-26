// OpenMix — Interactive 3D Foil Booster Pack Opener
// Swipe across the top tear-strip to rip open metallic holographic DropMix booster packs,
// flip 5 cards with Wild/Level-3 foil bursts, and hit "MIX WHAT YOU PULLED!" to play them live!
(() => {
  const TYPE_COL = { Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Fx: '#C64BFF', Wild: '#FFFFFF' };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const postJson = (u, b) => window.OMPost ? window.OMPost(u, b) : fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) });

  let layer = null;
  let allCards = [];
  let allDecks = [];
  let selectedDeck = null; // null = Mystery Foil Pack
  let phase = 'pack'; // 'pack' | 'reveal'
  let pulled = [];
  let flipped = [false, false, false, false, false];
  let tearProgress = 0;
  let tearing = false;
  let tearStartX = 0;

  function ensureStyle() {
    if (document.getElementById('om-po-style')) return;
    const s = document.createElement('style');
    s.id = 'om-po-style';
    s.textContent = `
      #om-po-layer{position:fixed;inset:0;z-index:9580;background:radial-gradient(circle at 50% 35%,#14192d 0%,#05060d 72%);
        color:#fff;font-family:var(--o-avenir,system-ui,sans-serif);display:flex;flex-direction:column;overflow:hidden;user-select:none;-webkit-user-select:none}
      #om-po-layer .po-hd{display:flex;align-items:center;gap:10px;padding:12px 18px;background:rgba(10,12,22,.88);border-bottom:1px solid #ffffff1c;flex-wrap:wrap;z-index:5}
      #om-po-layer .po-hd b{font:900 17px/1 inherit;letter-spacing:.16em;flex:1;background:linear-gradient(90deg,#FFF100,#EB0C6D,#00BFF3,#50B048);
        -webkit-background-clip:text;-webkit-text-fill-color:transparent}
      #om-po-layer .po-btn{padding:9px 15px;border-radius:999px;border:1.5px solid #ffffff38;background:#191d2d;color:#fff;
        font:900 11.5px/1 inherit;letter-spacing:.1em;cursor:pointer}
      #om-po-layer .po-btn:active{transform:scale(.95)}
      #om-po-layer .po-btn.pri{background:linear-gradient(90deg,#FFF100,#00E5FF);color:#000;border-color:#fff;box-shadow:0 0 24px rgba(0,229,255,.45)}
      #om-po-layer .po-sel{padding:8px 12px;border-radius:999px;border:1.5px solid #ffffff34;background:#121524;color:#fff;font:800 11.5px/1 inherit;outline:none;max-width:240px}
      #om-po-layer .po-stage{flex:1;min-height:0;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:16px;perspective:1200px}

      /* 3D Glossy Foil Booster Pack */
      #om-po-layer .po-pack-wrap{position:relative;width:min(300px,64vw);aspect-ratio:0.66;transform-style:preserve-3d;transition:transform .14s ease-out;cursor:grab}
      #om-po-layer .po-pack{position:absolute;inset:0;border-radius:16px;overflow:hidden;
        background:linear-gradient(135deg,#181c2c 0%,#2e3656 35%,#101320 65%,#282040 100%);
        border:2px solid rgba(255,255,255,.38);box-shadow:0 28px 80px rgba(0,0,0,.9),0 0 50px rgba(0,229,255,.26)}
      #om-po-layer .po-pack::before{content:'';position:absolute;inset:-40%;
        background:conic-gradient(from 0deg,transparent,rgba(255,241,0,.22),rgba(235,12,109,.22),rgba(0,191,243,.28),rgba(80,176,72,.22),transparent);
        mix-blend-mode:screen;transform:translate(var(--gx,0%),var(--gy,0%)) rotate(25deg);pointer-events:none;transition:transform .08s linear}
      #om-po-layer .po-crimp{position:absolute;left:0;right:0;height:22px;background:repeating-linear-gradient(90deg,rgba(255,255,255,.22) 0 3px,rgba(0,0,0,.4) 3px 6px);z-index:3}
      #om-po-layer .po-crimp.top{top:0;border-bottom:2px dashed rgba(255,241,0,.85)}
      #om-po-layer .po-crimp.bot{bottom:0;border-top:1px solid rgba(255,255,255,.25)}
      #om-po-layer .po-tear-zone{position:absolute;left:0;right:0;top:0;height:82px;z-index:6;cursor:ew-resize;touch-action:none;
        display:flex;align-items:flex-end;justify-content:center;padding-bottom:10px}
      #om-po-layer .po-tear-bar{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,rgba(255,241,0,.55),rgba(0,229,255,.7));pointer-events:none;width:0%}
      #om-po-layer .po-tear-txt{position:relative;font:900 11px/1 inherit;letter-spacing:.14em;color:#FFF100;text-shadow:0 2px 8px #000}
      #om-po-layer .po-emblem{position:absolute;inset:80px 24px 56px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;text-align:center;z-index:2}
      #om-po-layer .po-emblem .ico{width:118px;height:118px;background:#fff;filter:drop-shadow(0 0 26px rgba(0,229,255,.75));-webkit-mask:center/contain no-repeat;mask:center/contain no-repeat}
      #om-po-layer .po-emblem h2{margin:0;font:900 26px/1.05 inherit;letter-spacing:.14em;text-transform:uppercase;text-shadow:0 4px 18px #000}
      #om-po-layer .po-emblem span{font:800 11.5px/1 inherit;letter-spacing:.18em;color:#9ee8ff;padding:5px 12px;border-radius:999px;background:rgba(0,0,0,.5);border:1px solid rgba(255,255,255,.28)}
      #om-po-layer .po-pack-wrap.ripped{animation:po-rip .5s cubic-bezier(.16,1,.3,1) forwards}
      @keyframes po-rip{to{transform:scale(1.18) rotateZ(4deg);opacity:0}}

      /* 5-Card Reveal Grid */
      #om-po-layer .po-cards{display:grid;grid-template-columns:repeat(5,minmax(108px,192px));gap:14px;width:min(1040px,96vw);justify-content:center}
      @media (max-width:740px){ #om-po-layer .po-cards{grid-template-columns:repeat(5,1fr);gap:7px} }
      #om-po-layer .po-slot{perspective:900px;aspect-ratio:0.72;cursor:pointer}
      #om-po-layer .po-card{position:relative;width:100%;height:100%;transform-style:preserve-3d;transition:transform .58s cubic-bezier(.2,.9,.22,1)}
      #om-po-layer .po-card.flip{transform:rotateY(180deg)}
      #om-po-layer .po-face{position:absolute;inset:0;backface-visibility:hidden;border-radius:14px;overflow:hidden;border:2.5px solid #ffffff30;box-shadow:0 16px 40px rgba(0,0,0,.78)}
      #om-po-layer .po-back{background:linear-gradient(135deg,#121526,#070912);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px}
      #om-po-layer .po-back::after{content:'';position:absolute;inset:8px;border-radius:10px;border:2px solid rgba(255,255,255,.18)}
      #om-po-layer .po-back b{font:900 20px/1 inherit;letter-spacing:.18em;background:linear-gradient(90deg,#FFF100,#EB0C6D,#00BFF3,#50B048);-webkit-background-clip:text;-webkit-text-fill-color:transparent}
      #om-po-layer .po-back span{font:800 10px/1 inherit;letter-spacing:.14em;color:#8fa0bf}
      #om-po-layer .po-front{transform:rotateY(180deg);background:#090b10;display:flex;flex-direction:column;border-color:var(--cc,#fff)}
      #om-po-layer .po-front.wild{border-color:#fff;box-shadow:0 0 32px rgba(0,229,255,.75),0 0 18px rgba(255,241,0,.6)}
      #om-po-layer .po-front img{width:100%;aspect-ratio:1/1;object-fit:cover;display:block;background:#000}
      #om-po-layer .po-front .bar{height:5px;background:var(--cc,#fff)}
      #om-po-layer .po-front.wild .bar{background:linear-gradient(90deg,#FFF100,#EB0C6D,#00BFF3,#50B048)}
      #om-po-layer .po-front .meta{padding:7px 8px;flex:1;display:flex;flex-direction:column;justify-content:center;gap:2px}
      #om-po-layer .po-front .meta b{font:900 11.5px/1.15 inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-transform:uppercase}
      #om-po-layer .po-front .meta span{font:600 10px/1.15 inherit;color:#b4bdd4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-transform:uppercase}
      #om-po-layer .po-front .meta small{font:900 9.5px/1 inherit;letter-spacing:.1em;color:var(--cc,#00E5FF);margin-top:3px}
      #om-po-layer .po-front.holo::after{content:'';position:absolute;inset:0;pointer-events:none;
        background:linear-gradient(125deg,transparent 25%,rgba(255,255,255,.35) 48%,rgba(0,229,255,.25) 54%,transparent 75%);
        background-size:240% 240%;animation:po-sheen 2.4s linear infinite;mix-blend-mode:screen}
      @keyframes po-sheen{0%{background-position:0% 0%}100%{background-position:200% 200%}}
      #om-po-layer .po-acts{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;z-index:5}
      #om-po-layer .po-fx{position:fixed;inset:0;pointer-events:none;z-index:8;overflow:hidden}
      #om-po-layer .po-spark{position:absolute;width:10px;height:10px;border-radius:2px;animation:po-sp 900ms cubic-bezier(.1,.8,.2,1) forwards}
      @keyframes po-sp{0%{opacity:1;transform:translate(0,0) scale(1.2) rotate(0deg)}100%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(.1) rotate(var(--rot))}}
    `;
    document.head.appendChild(s);
  }

  function burstConfetti(cx, cy, colors, count) {
    const fx = layer && layer.querySelector('#po-fx');
    if (!fx) return;
    for (let i = 0; i < count; i++) {
      const sp = document.createElement('i');
      sp.className = 'po-spark';
      const ang = Math.random() * Math.PI * 2;
      const dist = 90 + Math.random() * 280;
      sp.style.left = cx + 'px';
      sp.style.top = cy + 'px';
      sp.style.background = colors[i % colors.length];
      sp.style.setProperty('--dx', Math.round(Math.cos(ang) * dist) + 'px');
      sp.style.setProperty('--dy', Math.round(Math.sin(ang) * dist - 60) + 'px');
      sp.style.setProperty('--rot', Math.round((Math.random() - 0.5) * 720) + 'deg');
      fx.appendChild(sp);
      setTimeout(() => sp.remove(), 950);
    }
  }

  function rollFiveCards() {
    const pool = selectedDeck
      ? allCards.filter(c => String(c.icon || '').toLowerCase() === selectedDeck.icon.toLowerCase())
      : allCards;
    const src = pool.length >= 5 ? pool : allCards;
    const slotTypes = [['Lead', 'Wild'], ['Loop', 'Wild'], ['Wild', 'Loop', 'Beat'], ['Beat', 'Wild'], ['Bass', 'Wild']];
    const used = new Set();
    const out = [];
    for (let i = 0; i < 5; i++) {
      let cands = src.filter(c => slotTypes[i].includes(c.type) && !used.has(c.cid));
      if (!cands.length) cands = src.filter(c => !used.has(c.cid));
      if (!cands.length) cands = allCards.filter(c => !used.has(c.cid));
      const pick = cands[Math.floor(Math.random() * cands.length)];
      if (pick) { used.add(pick.cid); out.push(pick); }
    }
    pulled = out;
    flipped = [false, false, false, false, false];
  }

  function ripOpenPack() {
    if (phase !== 'pack') return;
    const wrap = layer && layer.querySelector('.po-pack-wrap');
    if (wrap) {
      const r = wrap.getBoundingClientRect();
      burstConfetti(r.left + r.width / 2, r.top + 40, ['#FFF100', '#EB0C6D', '#00BFF3', '#50B048', '#FFFFFF'], 40);
      wrap.classList.add('ripped');
    }
    window.OMGamepad?.pulse?.(0.75, 110, 0.85);
    postJson('/api/uisfx', { name: 'SplashAnim' }).catch(() => {});
    postJson('/api/gamepad/sfx', { kind: 'riser' }).catch(() => {});
    rollFiveCards();
    setTimeout(() => { phase = 'reveal'; render(); }, 340);
  }

  function flipCard(idx, cardEl) {
    if (flipped[idx]) return;
    flipped[idx] = true;
    const c = pulled[idx];
    const isRare = c && (c.type === 'Wild' || Number(c.power) >= 3);
    if (cardEl) {
      const r = cardEl.getBoundingClientRect();
      const col = TYPE_COL[c?.type] || '#00E5FF';
      burstConfetti(r.left + r.width / 2, r.top + r.height / 2, isRare ? ['#FFF100', '#EB0C6D', '#00BFF3', '#50B048', '#fff'] : [col, '#fff'], isRare ? 32 : 14);
    }
    if (isRare) {
      window.OMGamepad?.pulse?.(0.85, 120, 0.9);
      postJson('/api/gamepad/sfx', { kind: 'card', cardType: 'Wild' }).catch(() => {});
      window.OMToast?.(c.type === 'Wild' ? `🌈 WILD PULL: ${c.name.toUpperCase()}!` : `⭐ LEVEL 3 PULL: ${c.name.toUpperCase()}!`);
    } else {
      window.OMGamepad?.pulse?.(0.3, 40, 0.4);
      postJson('/api/gamepad/sfx', { kind: 'card', cardType: c?.type || 'Lead' }).catch(() => {});
    }
    render();
  }

  async function mixPulledCards() {
    if (!pulled.length) return;
    window.OMToast?.('🎵 DROPPING YOUR 5 PULLED CARDS ONTO THE BOARD!');
    for (let i = 0; i < Math.min(5, pulled.length); i++) {
      await postJson('/api/digital/play', { cid: pulled[i].cid, pad: i }).catch(() => {});
    }
    close();
  }

  function render() {
    if (!layer) return;
    const deckOpts = `<option value="">🎲 MYSTERY FOIL PACK (ALL 440)</option>` +
      allDecks.map(d => `<option value="${esc(d.icon)}"${selectedDeck && selectedDeck.icon === d.icon ? ' selected' : ''}>${esc(d.name).toUpperCase()} PACK</option>`).join('');

    const allFlipped = pulled.length > 0 && flipped.every(Boolean);

    layer.innerHTML = `
      <div class="po-fx" id="po-fx"></div>
      <div class="po-hd">
        <b>✨ BOOSTER PACK OPENER</b>
        <select class="po-sel" id="po-deck">${deckOpts}</select>
        <button class="po-btn" id="po-close">✕ EXIT</button>
      </div>
      <div class="po-stage">
        ${phase === 'pack' ? `
          <div class="po-pack-wrap" id="po-pack-wrap">
            <div class="po-pack">
              <div class="po-crimp top"></div>
              <div class="po-tear-zone" id="po-tear">
                <div class="po-tear-bar" id="po-tbar"></div>
                <span class="po-tear-txt">✂️ SWIPE RIGHT TO RIP OPEN</span>
              </div>
              <div class="po-emblem">
                ${selectedDeck ? `<div class="ico" style="-webkit-mask-image:url('/ui/${esc(selectedDeck.icon)}');mask-image:url('/ui/${esc(selectedDeck.icon)}')"></div>` : `<div style="font:900 72px/1 inherit;letter-spacing:.08em;background:linear-gradient(135deg,#FFF100,#EB0C6D,#00BFF3,#50B048);-webkit-background-clip:text;-webkit-text-fill-color:transparent">OM</div>`}
                <h2>${esc(selectedDeck ? selectedDeck.name : 'MYSTERY FOIL')}</h2>
                <span>5 MIX-READY CARDS · WILD CHANCE</span>
              </div>
              <div class="po-crimp bot"></div>
            </div>
          </div>
          <div class="po-acts">
            <button class="po-btn pri" id="po-rip-btn">✂️ RIP OPEN PACK</button>
          </div>`
        : `
          <div class="po-cards">
            ${pulled.map((c, i) => {
              const col = TYPE_COL[c.type] || '#fff';
              const isW = c.type === 'Wild';
              const holo = isW || Number(c.power) >= 3;
              return `<div class="po-slot" data-poidx="${i}">
                <div class="po-card${flipped[i] ? ' flip' : ''}">
                  <div class="po-face po-back"><b>DROPMIX</b><span>TAP TO REVEAL</span></div>
                  <div class="po-face po-front${isW ? ' wild' : ''}${holo ? ' holo' : ''}" style="--cc:${col}">
                    <img src="/art/${encodeURIComponent(c.image || '')}" alt="">
                    <div class="bar"></div>
                    <div class="meta">
                      <b>${esc(c.name)}</b>
                      <span>${esc(c.artist)}</span>
                      <small>${esc(c.type.toUpperCase())} · LVL ${c.power || 2}</small>
                    </div>
                  </div>
                </div>
              </div>`;
            }).join('')}
          </div>
          <div class="po-acts">
            ${!allFlipped ? `<button class="po-btn" id="po-flip-all">✨ FLIP ALL CARDS</button>` : ''}
            <button class="po-btn pri" id="po-mix-now">🎵 MIX WHAT YOU PULLED!</button>
            <button class="po-btn" id="po-again">🎴 OPEN ANOTHER PACK</button>
          </div>`}
      </div>`;

    layer.querySelector('#po-close').onclick = close;
    layer.querySelector('#po-deck').onchange = ev => {
      const v = ev.target.value;
      selectedDeck = v ? allDecks.find(d => d.icon === v) || null : null;
      phase = 'pack';
      render();
    };

    if (phase === 'pack') {
      const wrap = layer.querySelector('#po-pack-wrap');
      const tear = layer.querySelector('#po-tear');
      const tbar = layer.querySelector('#po-tbar');
      layer.querySelector('#po-rip-btn').onclick = ripOpenPack;

      wrap.addEventListener('pointermove', ev => {
        if (tearing) return;
        const r = wrap.getBoundingClientRect();
        const nx = (ev.clientX - r.left) / r.width - 0.5;
        const ny = (ev.clientY - r.top) / r.height - 0.5;
        wrap.style.transform = `rotateY(${(nx * 24).toFixed(1)}deg) rotateX(${(-ny * 18).toFixed(1)}deg)`;
        wrap.style.setProperty('--gx', (nx * 40).toFixed(1) + '%');
        wrap.style.setProperty('--gy', (ny * 40).toFixed(1) + '%');
      });
      wrap.addEventListener('pointerleave', () => { wrap.style.transform = ''; });

      tear.addEventListener('pointerdown', ev => {
        ev.preventDefault();
        tearing = true; tearStartX = ev.clientX; tearProgress = 0;
        tear.setPointerCapture(ev.pointerId);
      });
      tear.addEventListener('pointermove', ev => {
        if (!tearing) return;
        const r = tear.getBoundingClientRect();
        tearProgress = Math.max(0, Math.min(1, (ev.clientX - tearStartX) / (r.width * 0.65)));
        if (tbar) tbar.style.width = (tearProgress * 100).toFixed(1) + '%';
        if (tearProgress >= 0.85) { tearing = false; ripOpenPack(); }
      });
      const endTear = () => {
        if (!tearing) return;
        tearing = false;
        if (tearProgress >= 0.55) ripOpenPack();
        else if (tbar) tbar.style.width = '0%';
      };
      tear.addEventListener('pointerup', endTear);
      tear.addEventListener('pointercancel', endTear);
    } else {
      layer.querySelectorAll('[data-poidx]').forEach(slotEl => {
        slotEl.onclick = () => flipCard(Number(slotEl.dataset.poidx), slotEl);
      });
      const flipAllBtn = layer.querySelector('#po-flip-all');
      if (flipAllBtn) flipAllBtn.onclick = () => {
        for (let i = 0; i < pulled.length; i++) {
          if (!flipped[i]) setTimeout(() => flipCard(i, layer && layer.querySelector(`[data-poidx="${i}"]`)), i * 110);
        }
      };
      layer.querySelector('#po-mix-now').onclick = mixPulledCards;
      layer.querySelector('#po-again').onclick = () => { phase = 'pack'; render(); };
    }
  }

  async function open() {
    ensureStyle();
    close();
    phase = 'pack';
    layer = document.createElement('div');
    layer.id = 'om-po-layer';
    document.body.appendChild(layer);
    if (!allCards.length) {
      try { allCards = await fetch('/api/cards').then(r => r.json()); } catch { allCards = []; }
    }
    if (!allDecks.length) {
      try { const d = await fetch('/api/decks').then(r => r.json()); allDecks = (d && d.decks) || []; } catch { allDecks = []; }
    }
    render();
  }

  function close() { if (layer) { layer.remove(); layer = null; } }

  window.OMPackOpener = { open, close, isOpen: () => !!layer };
})();
