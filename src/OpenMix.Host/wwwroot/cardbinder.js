// OpenMix — 3D Trading-Card Collector Binder (replaces 3D Vinyl Crate)
// Tactile stitched-leather 3-ring binder with 9-pocket pages, 3D page turns, holographic foil on Wild/L3/Custom cards, audio preview, drop-to-board & 63x88mm print!
(() => {
  const TYPE_COL = { Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Wild: '#FFFFFF', Fx: '#B8B8C8' };
  const SLOT_COL = ['#FFF100', '#EB0C6D', '#B04BFF', '#00BFF3', '#50B048'];
  const KEY_NAME = { C: 'C', Cs: 'C#', D: 'D', Ds: 'Eb', E: 'E', F: 'F', Fs: 'F#', G: 'G', Gs: 'Ab', A: 'A', As: 'Bb', B: 'B' };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const postJson = (u, b) => window.OMPost ? window.OMPost(u, b) : fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) });

  let openState = false, el = null;
  let allCards = [], remaps = [], decks = [], filtered = [];
  let tab = 'ALL'; // 'ALL' | 'WILD' | 'CUSTOM'
  let activePack = 'ALL', query = '';
  let page = 0; // page index (0-based; in 2-page spread mode steps by 2, single-page by 1)
  let turningDir = 0, turnTimer = 0;
  let inspectCard = null;
  let audio = null, playingCid = null;
  let audioCtx = null;

  function isSpread() { return window.innerWidth >= 880 && window.innerHeight >= 520; }
  function perPage() { return 9; }
  function pageStep() { return isSpread() ? 2 : 1; }
  function totalPages() { return Math.max(1, Math.ceil(filtered.length / perPage())); }

  function playFlipSfx() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const now = audioCtx.currentTime;
      const buf = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * 0.14), audioCtx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const env = Math.sin((i / data.length) * Math.PI);
        data[i] = (Math.random() * 2 - 1) * env * 0.16;
      }
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      const bp = audioCtx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, now);
      bp.frequency.exponentialRampToValueAtTime(520, now + 0.13);
      bp.Q.value = 1.4;
      src.connect(bp);
      bp.connect(audioCtx.destination);
      src.start(now);
    } catch {}
  }

  function stopAudio() {
    if (audio) { try { audio.pause(); audio.src = ''; } catch {} audio = null; }
    playingCid = null;
    updateInspectPlayBtn();
  }

  function togglePreview(card) {
    if (!card) return;
    if (playingCid === card.cid) { stopAudio(); return; }
    stopAudio();
    playingCid = card.cid;
    const url = card.customAudioUrl || ('/api/cards/preview?cid=' + encodeURIComponent(card.cid));
    audio = new Audio(url);
    audio.loop = true;
    audio.play().catch(() => {});
    updateInspectPlayBtn();
  }

  function updateInspectPlayBtn() {
    const btn = el && el.querySelector('#cb-ins-play');
    if (!btn || !inspectCard) return;
    const on = playingCid === inspectCard.cid;
    btn.classList.toggle('playing', on);
    btn.textContent = on ? '⏹ STOP PREVIEW' : '▶ PREVIEW AUDIO';
  }

  function ensureStyle() {
    if (document.getElementById('om-cb-style')) return;
    const s = document.createElement('style');
    s.id = 'om-cb-style';
    s.textContent = `
      #om-cbinder{position:fixed;inset:0;z-index:9450;
        background:radial-gradient(ellipse at 50% 35%,#1a1626 0%,#08070d 72%);
        color:#fff;font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);
        display:flex;flex-direction:column;overflow:hidden;user-select:none;-webkit-user-select:none;
        animation:cb-in .24s ease both}
      @keyframes cb-in{from{opacity:0;transform:scale(1.025)}to{opacity:1;transform:scale(1)}}

      #om-cbinder .cb-top{display:flex;align-items:center;gap:8px;padding:10px 16px;
        background:rgba(10,10,18,.9);border-bottom:1px solid rgba(255,255,255,.14);flex-wrap:wrap;z-index:8}
      #om-cbinder .cb-ttl{font:900 15px/1 inherit;letter-spacing:.16em;color:#fff;white-space:nowrap;margin-right:4px}
      #om-cbinder .cb-tabs{display:flex;gap:5px;flex-wrap:wrap}
      #om-cbinder .cb-tab{padding:7px 12px;border-radius:999px;border:1.5px solid rgba(255,255,255,.2);
        background:#131522;color:#b8c0dc;font:900 10.5px/1 inherit;letter-spacing:.1em;cursor:pointer;white-space:nowrap}
      #om-cbinder .cb-tab.on{background:#fff;color:#080910;border-color:#fff;box-shadow:0 0 14px rgba(255,255,255,.35)}
      #om-cbinder .cb-tab.wild.on{background:linear-gradient(110deg,#FFF100,#EB0C6D,#00BFF3,#50B048);color:#000;border-color:#fff}
      #om-cbinder .cb-tab.cust.on{background:#00E5FF;color:#05080f;border-color:#00E5FF}
      #om-cbinder .cb-search{flex:1;min-width:130px;max-width:260px;padding:7px 12px;border-radius:999px;
        border:1.5px solid rgba(255,255,255,.22);background:#070810;color:#fff;font:600 12.5px/1.2 inherit;outline:none}
      #om-cbinder .cb-search:focus{border-color:#00E5FF}
      #om-cbinder .cb-pack{padding:7px 11px;border-radius:999px;border:1.5px solid rgba(255,255,255,.22);
        background:#0b0d18;color:#fff;font:700 11.5px/1.2 inherit;max-width:190px}
      #om-cbinder .cb-btn{padding:7px 13px;border-radius:999px;border:1.5px solid rgba(255,255,255,.26);
        background:#161928;color:#fff;font:900 11px/1 inherit;letter-spacing:.12em;cursor:pointer;white-space:nowrap}
      #om-cbinder .cb-btn:active{transform:scale(.94)}

      #om-cbinder .cb-stage{position:relative;flex:1;min-height:0;display:flex;align-items:center;justify-content:center;
        padding:14px 56px;perspective:1800px;overflow:hidden;touch-action:pan-y}
      @media (max-width:700px){#om-cbinder .cb-stage{padding:10px 14px}}

      /* Stitched leather binder cover */
      #om-cbinder .cb-cover{position:relative;width:min(1160px,100%);height:min(760px,100%);
        border-radius:22px;padding:14px;box-sizing:border-box;
        background:
          radial-gradient(circle at 20% 20%,rgba(255,255,255,.04),transparent 45%),
          repeating-linear-gradient(45deg,rgba(255,255,255,.014) 0 2px,transparent 2px 6px),
          linear-gradient(145deg,#1d1924 0%,#120f18 52%,#0c0a10 100%);
        border:2px solid rgba(255,255,255,.16);
        box-shadow:0 30px 90px rgba(0,0,0,.85),inset 0 0 0 6px rgba(0,0,0,.45),inset 0 0 0 8px rgba(255,255,255,.08);
        display:flex;align-items:stretch;gap:0;transform-style:preserve-3d}
      #om-cbinder .cb-cover::after{content:"";position:absolute;inset:7px;border-radius:16px;
        border:1.5px dashed rgba(255,255,255,.14);pointer-events:none}

      /* 3-ring metallic spine */
      #om-cbinder .cb-spine{position:relative;width:36px;flex:none;display:flex;flex-direction:column;
        justify-content:space-evenly;align-items:center;z-index:4;
        background:linear-gradient(90deg,rgba(0,0,0,.78),rgba(32,34,48,.55) 50%,rgba(0,0,0,.78));
        border-radius:8px;margin:4px 2px}
      #om-cbinder .cb-ring{width:38px;height:14px;border-radius:999px;
        background:linear-gradient(180deg,#eef4ff 0%,#98a6bd 42%,#485063 72%,#cfd9ec 100%);
        box-shadow:0 4px 10px rgba(0,0,0,.85),inset 0 1px 1px #fff}

      /* Plastic 9-pocket binder page */
      #om-cbinder .cb-sheet{position:relative;flex:1;min-width:0;min-height:0;
        background:linear-gradient(160deg,rgba(20,24,38,.94),rgba(10,12,20,.97));
        border-radius:12px;padding:10px;box-sizing:border-box;
        border:1.5px solid rgba(255,255,255,.12);
        box-shadow:inset 0 0 24px rgba(0,0,0,.65);
        display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr));gap:9px;
        transform-origin:left center;transition:transform .34s cubic-bezier(.22,.9,.28,1),opacity .26s ease}
      #om-cbinder .cb-sheet.left{transform-origin:right center}
      #om-cbinder .cb-sheet.turn-next{animation:cb-flip-next .36s cubic-bezier(.2,.85,.25,1) both}
      #om-cbinder .cb-sheet.turn-prev{animation:cb-flip-prev .36s cubic-bezier(.2,.85,.25,1) both}
      @keyframes cb-flip-next{0%{transform:rotateY(-24deg) scale(.97);opacity:.5}100%{transform:rotateY(0) scale(1);opacity:1}}
      @keyframes cb-flip-prev{0%{transform:rotateY(24deg) scale(.97);opacity:.5}100%{transform:rotateY(0) scale(1);opacity:1}}

      /* Individual clear sleeve pocket */
      #om-cbinder .cb-pkt{position:relative;border-radius:10px;overflow:hidden;
        background:rgba(255,255,255,.03);border:1.5px solid rgba(255,255,255,.1);
        display:flex;flex-direction:column;cursor:pointer;min-width:0;min-height:0;
        transition:transform .16s ease,border-color .16s ease,box-shadow .16s ease}
      #om-cbinder .cb-pkt:hover{transform:translateY(-2px) scale(1.02);border-color:var(--cc,#fff);
        box-shadow:0 8px 22px rgba(0,0,0,.65),0 0 18px -4px var(--cc,#fff);z-index:2}
      #om-cbinder .cb-pkt.empty{cursor:default;border-style:dashed;border-color:rgba(255,255,255,.07);background:rgba(0,0,0,.18)}
      #om-cbinder .cb-pkt.empty:hover{transform:none;box-shadow:none}
      #om-cbinder .cb-pkt .art{position:relative;flex:1;min-height:0;background:#05060b;overflow:hidden}
      #om-cbinder .cb-pkt .art img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
      /* Sleeve specular gloss */
      #om-cbinder .cb-pkt::after{content:"";position:absolute;inset:0;pointer-events:none;
        background:linear-gradient(128deg,rgba(255,255,255,.16) 0%,rgba(255,255,255,.04) 24%,transparent 48%,rgba(255,255,255,.05) 86%,transparent 100%)}
      /* Holographic foil sheen for Wild, Level 3, and Custom cards */
      #om-cbinder .cb-pkt.holo .foil{position:absolute;inset:0;pointer-events:none;mix-blend-mode:color-dodge;opacity:.62;
        background:linear-gradient(120deg,transparent 10%,rgba(255,60,180,.48) 28%,rgba(0,235,255,.52) 48%,rgba(255,241,0,.46) 66%,transparent 85%);
        background-size:240% 240%;animation:cb-holo 4.2s ease-in-out infinite}
      @keyframes cb-holo{0%,100%{background-position:15% 15%}50%{background-position:85% 85%}}
      #om-cbinder .cb-pkt .bar{height:3.5px;flex:none;background:var(--cc,#fff)}
      #om-cbinder .cb-pkt.wild .bar{background:linear-gradient(90deg,#FFF100,#EB0C6D,#00BFF3,#50B048)}
      #om-cbinder .cb-pkt .cap{padding:4px 7px 5px;background:#080910;flex:none;min-width:0}
      #om-cbinder .cb-pkt .nm{font:800 11px/1.15 inherit;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:.03em}
      #om-cbinder .cb-pkt .ar{font:600 9.5px/1.15 inherit;color:#9ea6c2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-cbinder .cb-pkt .tag{position:absolute;top:5px;left:5px;padding:2px 6px;border-radius:999px;
        background:rgba(6,8,14,.84);border:1px solid var(--cc,#fff);color:var(--cc,#fff);
        font:900 8.5px/1 inherit;letter-spacing:.09em;z-index:2}
      #om-cbinder .cb-pkt .lvl{position:absolute;top:5px;right:5px;padding:2px 5px;border-radius:5px;
        background:rgba(6,8,14,.84);color:#fff;font:900 8.5px/1 inherit;letter-spacing:.06em;z-index:2}
      #om-cbinder .cb-pkt.custom{border-color:#00E5FF}
      #om-cbinder .cb-pkt.custom .tag{border-color:#00E5FF;color:#00E5FF}

      /* Left / Right Page Turn Buttons */
      #om-cbinder .cb-nav{position:absolute;top:50%;transform:translateY(-50%);z-index:6;width:44px;height:44px;border-radius:50%;
        border:1.5px solid rgba(255,255,255,.3);background:rgba(10,12,22,.88);color:#fff;font-size:22px;cursor:pointer;display:grid;place-items:center}
      #om-cbinder .cb-nav.l{left:8px} #om-cbinder .cb-nav.r{right:8px}
      #om-cbinder .cb-nav:active{transform:translateY(-50%) scale(.92)}

      #om-cbinder .cb-foot{display:flex;align-items:center;justify-content:center;gap:14px;padding:8px 16px max(12px,env(safe-area-inset-bottom));
        background:rgba(8,9,16,.9);border-top:1px solid rgba(255,255,255,.1);font:800 11.5px/1 inherit;letter-spacing:.14em;color:#9ea8c8}
      #om-cbinder .cb-foot b{color:#fff}

      /* Card Inspector Overlay */
      #om-cbinder .cb-ins-dim{position:fixed;inset:0;z-index:20;background:rgba(4,5,10,.82);backdrop-filter:blur(10px);
        display:flex;align-items:center;justify-content:center;padding:18px;animation:cb-in .18s ease both}
      #om-cbinder .cb-ins{width:min(760px,96vw);max-height:92vh;overflow:auto;border-radius:22px;
        background:linear-gradient(155deg,#131626,#090a12);border:2px solid var(--cc,#fff);
        box-shadow:0 28px 90px rgba(0,0,0,.9),0 0 42px -12px var(--cc,#fff);
        padding:20px;display:grid;grid-template-columns:minmax(200px,280px) minmax(0,1fr);gap:20px;align-items:center}
      @media (max-width:660px){#om-cbinder .cb-ins{grid-template-columns:1fr;justify-items:center;text-align:center}}
      #om-cbinder .cb-ins-art{position:relative;width:100%;max-width:280px;aspect-ratio:1/1;border-radius:16px;overflow:hidden;
        border:3px solid var(--cc,#fff);background:#000;box-shadow:0 16px 40px rgba(0,0,0,.8)}
      #om-cbinder .cb-ins-art img{width:100%;height:100%;object-fit:cover;display:block}
      #om-cbinder .cb-ins-info{display:flex;flex-direction:column;gap:8px;min-width:0}
      #om-cbinder .cb-ins-nm{font:900 clamp(20px,3vw,28px)/1.12 inherit;letter-spacing:.03em;color:#fff}
      #om-cbinder .cb-ins-ar{font:700 14px/1.2 inherit;letter-spacing:.14em;color:#bcc6e2;text-transform:uppercase}
      #om-cbinder .cb-ins-meta{font:700 11.5px/1.4 inherit;letter-spacing:.1em;color:#8c96b8;text-transform:uppercase}
      #om-cbinder .cb-ins-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
      #om-cbinder .cb-ins-btn{padding:10px 15px;border-radius:999px;border:1.5px solid rgba(255,255,255,.28);
        background:#161a2b;color:#fff;font:900 11px/1 inherit;letter-spacing:.11em;cursor:pointer}
      #om-cbinder .cb-ins-btn:active{transform:scale(.95)}
      #om-cbinder .cb-ins-btn.play{border-color:#00E5FF;color:#00E5FF}
      #om-cbinder .cb-ins-btn.play.playing{background:#00E5FF;color:#04080f}
      #om-cbinder .cb-ins-btn.drop{border-color:#39FF9E;color:#39FF9E}
      #om-cbinder .cb-ins-btn.print{border-color:#FFF100;color:#FFF100}
      #om-cbinder .cb-ins-slots{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:4px}
      #om-cbinder .cb-slot-pill{padding:6px 11px;border-radius:999px;border:1.5px solid var(--sc);background:rgba(0,0,0,.45);
        color:var(--sc);font:900 10px/1 inherit;letter-spacing:.1em;cursor:pointer}
      #om-cbinder .cb-slot-pill:active{transform:scale(.93)}
    `;
    document.head.appendChild(s);
  }

  function buildList() {
    const q = query.trim().toLowerCase();
    let src = [];
    if (tab === 'CUSTOM') {
      src = remaps.map(r => {
        const base = allCards.find(c => c.cid === r.targetCid || c.cid === r.cid);
        return {
          cid: r.targetCid || r.cid || ('remap:' + (r.uid || '')),
          uid: r.uid || '',
          name: r.customName || (base && base.name) || 'Custom Card',
          artist: r.customArtist || (base && base.artist) || 'Custom Remap',
          type: r.customType || (base && base.type) || 'Lead',
          power: r.customPower || (base && base.power) || 3,
          bpm: r.customBpm || (base && base.bpm) || 120,
          key: r.customKey || (base && base.key) || 'C',
          mode: r.customMode || (base && base.mode) || 'Minor',
          deck: 'CUSTOM REMAPS',
          image: (base && base.image) || '',
          customArtUrl: r.customImageUrl || (r.customImage ? `/api/remaps/asset/${encodeURIComponent(r.customImage)}` : ''),
          customAudioUrl: r.customAudioUrl || (r.customAudio ? `/api/remaps/asset/${encodeURIComponent(r.customAudio)}` : ''),
          isCustom: true
        };
      });
    } else {
      src = allCards;
      if (tab === 'WILD') src = src.filter(c => c.type === 'Wild');
    }
    filtered = src.filter(c => {
      if (tab !== 'CUSTOM' && activePack !== 'ALL' && (c.deck || '') !== activePack) return false;
      if (!q) return true;
      return (c.name || '').toLowerCase().includes(q)
        || (c.artist || '').toLowerCase().includes(q)
        || (c.deck || '').toLowerCase().includes(q)
        || (c.type || '').toLowerCase().includes(q);
    });
    const maxP = Math.max(0, totalPages() - 1);
    if (page > maxP) page = 0;
    if (isSpread() && page % 2 === 1) page = Math.max(0, page - 1);
    renderPages();
  }

  function artUrlOf(c) {
    if (c.customArtUrl) return c.customArtUrl;
    if (c.image) return '/art/' + encodeURIComponent(c.image);
    return '/ui/sys_card_back';
  }

  function renderPocketHtml(c, globalIdx) {
    if (!c) return `<div class="cb-pkt empty"></div>`;
    const col = c.isCustom ? '#00E5FF' : (TYPE_COL[c.type] || '#fff');
    const isWild = c.type === 'Wild';
    const isHolo = isWild || (c.power >= 3) || c.isCustom;
    return `<div class="cb-pkt${isWild ? ' wild' : ''}${isHolo ? ' holo' : ''}${c.isCustom ? ' custom' : ''}" style="--cc:${col}" data-idx="${globalIdx}">
      <div class="art">
        <img src="${esc(artUrlOf(c))}" alt="" loading="lazy" draggable="false">
        ${isHolo ? '<div class="foil"></div>' : ''}
        <span class="tag">${esc(c.isCustom ? 'CUSTOM' : (c.type || '').toUpperCase())}</span>
        ${c.power ? `<span class="lvl">L${c.power}</span>` : ''}
      </div>
      <div class="bar"></div>
      <div class="cap">
        <div class="nm">${esc(c.name)}</div>
        <div class="ar">${esc(c.artist)}</div>
      </div>
    </div>`;
  }

  function renderSheetHtml(pIdx, sideCls) {
    const start = pIdx * perPage();
    let html = '';
    for (let i = 0; i < perPage(); i++) {
      html += renderPocketHtml(filtered[start + i] || null, start + i);
    }
    const turnCls = turningDir > 0 && sideCls !== 'left' ? ' turn-next' : (turningDir < 0 && sideCls !== 'right' ? ' turn-prev' : '');
    return `<div class="cb-sheet ${sideCls}${turnCls}">${html}</div>`;
  }

  function renderPages() {
    if (!el) return;
    const cover = el.querySelector('#cb-cover');
    const foot = el.querySelector('#cb-foot');
    if (!cover) return;
    const spread = isSpread();
    const tp = totalPages();
    if (!filtered.length) {
      cover.innerHTML = `<div style="margin:auto;text-align:center;color:#9ea8c8;font:800 15px/1.6 inherit;letter-spacing:.12em">
        ${tab === 'CUSTOM' ? 'NO CUSTOM REMAPPED CARDS YET.<br><span style="font-size:12px;opacity:.75">SWAP A CARD IN SETTINGS → CARD REMAPPER TO SEE IT HERE!</span>' : 'NO CARDS MATCH THIS FILTER.'}
      </div>`;
      if (foot) foot.innerHTML = `<b>0</b> CARDS`;
      return;
    }
    if (spread) {
      const leftIdx = page;
      const rightIdx = page + 1;
      cover.innerHTML =
        renderSheetHtml(leftIdx, 'left') +
        `<div class="cb-spine"><div class="cb-ring"></div><div class="cb-ring"></div><div class="cb-ring"></div></div>` +
        (rightIdx < tp ? renderSheetHtml(rightIdx, 'right') : `<div class="cb-sheet right">${'<div class="cb-pkt empty"></div>'.repeat(9)}</div>`);
      const shownEnd = Math.min(tp, rightIdx + 1);
      if (foot) foot.innerHTML = `PAGES <b>${leftIdx + 1}${shownEnd > leftIdx + 1 ? '–' + shownEnd : ''}</b> / ${tp} &nbsp;•&nbsp; <b>${filtered.length}</b> CARDS &nbsp;•&nbsp; TAP ANY CARD TO PREVIEW, DROP OR PRINT`;
    } else {
      cover.innerHTML = renderSheetHtml(page, 'single');
      if (foot) foot.innerHTML = `PAGE <b>${page + 1}</b> / ${tp} &nbsp;•&nbsp; <b>${filtered.length}</b> CARDS`;
    }
    cover.querySelectorAll('.cb-pkt[data-idx]').forEach(pkt => {
      pkt.onclick = () => {
        const idx = Number(pkt.dataset.idx);
        if (filtered[idx]) openInspect(filtered[idx]);
      };
    });
  }

  function openInspect(c) {
    inspectCard = c;
    stopAudio();
    const host = el && el.querySelector('#cb-ins-host');
    if (!host) return;
    const col = c.isCustom ? '#00E5FF' : (TYPE_COL[c.type] || '#fff');
    const kLbl = c.key && c.key !== 'None' ? `${KEY_NAME[c.key] || c.key} ${(c.mode || '').toUpperCase()}` : '';
    const defPad = { Lead: 0, Loop: 1, Beat: 3, Bass: 4, Wild: 2, Fx: 2 }[c.type] ?? 0;
    host.innerHTML = `<div class="cb-ins-dim" id="cb-ins-dim">
      <div class="cb-ins" style="--cc:${col}">
        <div class="cb-ins-art"><img src="${esc(artUrlOf(c))}" alt=""></div>
        <div class="cb-ins-info">
          <div class="cb-ins-nm">${esc(c.name)}</div>
          <div class="cb-ins-ar">${esc(c.artist)}</div>
          <div class="cb-ins-meta">${esc((c.type || '').toUpperCase())}${c.power ? ` · LEVEL ${c.power}` : ''}${c.deck ? ` · ${esc(c.deck)}` : ''}${c.bpm ? `<br>${Math.round(c.bpm)} BPM` : ''}${kLbl ? ` · ${esc(kLbl)}` : ''}</div>
          <div class="cb-ins-acts">
            <button class="cb-ins-btn play" id="cb-ins-play">▶ PREVIEW AUDIO</button>
            ${!c.isCustom || c.cid ? `<button class="cb-ins-btn drop" id="cb-ins-drop">🃏 DROP TO SLOT ${defPad + 1}</button>` : ''}
            <button class="cb-ins-btn print" id="cb-ins-print">🖨 PRINT 63×88mm</button>
            <button class="cb-ins-btn" id="cb-ins-close">CLOSE</button>
          </div>
          ${!c.isCustom || c.cid ? `<div class="cb-ins-slots">
            <span style="font:800 10px/1 inherit;letter-spacing:.1em;color:#8c96b8;margin-right:2px">OR SLOT:</span>
            ${SLOT_COL.map((sc, k) => `<button class="cb-slot-pill" style="--sc:${sc}" data-drop-pad="${k}">SLOT ${k + 1}</button>`).join('')}
          </div>` : ''}
        </div>
      </div>
    </div>`;
    const dim = host.querySelector('#cb-ins-dim');
    dim.onclick = ev => { if (ev.target === dim) closeInspect(); };
    host.querySelector('#cb-ins-close').onclick = closeInspect;
    host.querySelector('#cb-ins-play').onclick = () => togglePreview(c);
    const dropTo = pad => {
      postJson('/api/digital/play', { cid: c.cid, pad })
        .then(() => {
          window.OMGamepad?.pulse?.(0.35, 45, 0.5);
          window.OMToast?.(`DROPPED "${c.name}" TO SLOT ${pad + 1}`);
        }).catch(() => {});
    };
    const dBtn = host.querySelector('#cb-ins-drop');
    if (dBtn) dBtn.onclick = () => dropTo(defPad);
    host.querySelectorAll('[data-drop-pad]').forEach(b => {
      b.onclick = () => dropTo(Number(b.dataset.dropPad));
    });
    host.querySelector('#cb-ins-print').onclick = () => {
      stopAudio();
      window.OMCardPrinter?.open(c);
    };
  }

  function closeInspect() {
    stopAudio();
    inspectCard = null;
    const host = el && el.querySelector('#cb-ins-host');
    if (host) host.innerHTML = '';
  }

  function step(delta) {
    if (!openState || !filtered.length) return;
    if (inspectCard) closeInspect();
    const tp = totalPages();
    const st = pageStep();
    if (tp <= st) return;
    turningDir = delta >= 0 ? 1 : -1;
    let next = page + (delta >= 0 ? st : -st);
    if (next >= tp) next = 0;
    if (next < 0) next = Math.max(0, Math.floor((tp - 1) / st) * st);
    page = next;
    playFlipSfx();
    renderPages();
    clearTimeout(turnTimer);
    turnTimer = setTimeout(() => { turningDir = 0; }, 380);
  }

  function onKey(e) {
    if (!openState) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (e.key === 'Escape') { inspectCard ? closeInspect() : close(); }
    else if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); step(-1); }
  }

  function onResize() {
    if (!openState) return;
    if (isSpread() && page % 2 === 1) page = Math.max(0, page - 1);
    renderPages();
  }

  async function open() {
    if (openState) return;
    openState = true;
    ensureStyle();
    page = 0; tab = 'ALL'; activePack = 'ALL'; query = ''; inspectCard = null;

    el = document.createElement('div');
    el.id = 'om-cbinder';
    el.innerHTML = `
      <div class="cb-top">
        <div class="cb-ttl">📒 3D CARD BINDER</div>
        <div class="cb-tabs">
          <button class="cb-tab on" data-tab="ALL">ALL CARDS</button>
          <button class="cb-tab wild" data-tab="WILD">🌈 WILD</button>
          <button class="cb-tab cust" data-tab="CUSTOM">⭐ CUSTOM REMAPS</button>
        </div>
        <input class="cb-search" id="cb-search" placeholder="Search song, artist, pack...">
        <select class="cb-pack" id="cb-pack"><option value="ALL">ALL PACKS</option></select>
        <button class="cb-btn" id="cb-close">✕ CLOSE</button>
      </div>
      <div class="cb-stage" id="cb-stage">
        <button class="cb-nav l" id="cb-prev" title="Previous Page">‹</button>
        <div class="cb-cover" id="cb-cover">
          <div style="margin:auto;color:#9ea8c8;font:800 14px/1 inherit;letter-spacing:.14em">OPENING BINDER...</div>
        </div>
        <button class="cb-nav r" id="cb-next" title="Next Page">›</button>
      </div>
      <div class="cb-foot" id="cb-foot">LOADING COLLECTION...</div>
      <div id="cb-ins-host"></div>
    `;
    document.body.appendChild(el);

    el.querySelector('#cb-close').onclick = close;
    el.querySelector('#cb-prev').onclick = () => step(-1);
    el.querySelector('#cb-next').onclick = () => step(1);
    el.querySelector('#cb-search').oninput = ev => { query = ev.target.value; page = 0; buildList(); };
    el.querySelector('#cb-pack').onchange = ev => { activePack = ev.target.value; page = 0; buildList(); };
    el.querySelectorAll('.cb-tab').forEach(b => {
      b.onclick = () => {
        tab = b.dataset.tab;
        page = 0;
        el.querySelectorAll('.cb-tab').forEach(x => x.classList.toggle('on', x === b));
        el.querySelector('#cb-pack').style.display = tab === 'CUSTOM' ? 'none' : '';
        buildList();
      };
    });

    // Swipe & mouse-wheel page turning
    let sx = 0, sy = 0, swiping = false, wheelLock = 0;
    const stage = el.querySelector('#cb-stage');
    stage.addEventListener('pointerdown', ev => {
      if (ev.target.closest('button') || inspectCard) return;
      sx = ev.clientX; sy = ev.clientY; swiping = true;
    });
    stage.addEventListener('pointerup', ev => {
      if (!swiping) return;
      swiping = false;
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        step(dx < 0 ? 1 : -1);
      }
    });
    stage.addEventListener('wheel', ev => {
      if (inspectCard) return;
      const now = Date.now();
      if (now - wheelLock < 260) return;
      const d = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
      if (Math.abs(d) > 22) { wheelLock = now; step(d > 0 ? 1 : -1); }
    }, { passive: true });

    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);

    // Load catalog + custom remaps in parallel
    try {
      const [cardsRes, remapsRes] = await Promise.all([
        fetch('/api/cards').then(r => r.json()).catch(() => []),
        fetch('/api/remaps').then(r => r.json()).catch(() => [])
      ]);
      allCards = Array.isArray(cardsRes) ? cardsRes : (cardsRes.cards || []);
      remaps = Array.isArray(remapsRes) ? remapsRes : (remapsRes.remaps || []);
      decks = [...new Set(allCards.map(c => c.deck).filter(Boolean))].sort();
      const sel = el && el.querySelector('#cb-pack');
      if (sel) {
        sel.innerHTML = `<option value="ALL">ALL PACKS (${allCards.length})</option>` +
          decks.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
      }
      const custBtn = el && el.querySelector('.cb-tab.cust');
      if (custBtn && remaps.length) custBtn.textContent = `⭐ CUSTOM (${remaps.length})`;
      buildList();
    } catch {
      buildList();
    }
  }

  function close() {
    if (!openState) return;
    openState = false;
    stopAudio();
    inspectCard = null;
    clearTimeout(turnTimer);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    if (el) { el.remove(); el = null; }
  }

  window.OMCardBinder = { open, close, step, isOpen: () => openState };
})();
