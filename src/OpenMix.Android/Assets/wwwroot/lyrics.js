// OpenMix — Synced Live Lyrics Overlay for Freestyle & Screensaver
// Automatically fetches synced LRC lyrics (via /api/lyrics -> lrclib.net) for the playing vocal card!
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cache = new Map();

  let el = null, rafId = 0;
  let activeCid = '', activeCard = null, cardStartMs = 0, offsetSec = 0;
  let lines = [], synced = false, loadingKey = '';
  let lastRenderedLineIdx = -999, currentText = '';
  let hiddenByUser = false;

  function ensureStyle() {
    if (document.getElementById('om-lyr-style')) return;
    const s = document.createElement('style');
    s.id = 'om-lyr-style';
    s.textContent = `
      #om-lyrics{position:fixed;left:50%;bottom:118px;transform:translateX(-50%);z-index:7200;
        width:min(760px,90vw);pointer-events:none;text-align:center;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);
        display:flex;flex-direction:column;align-items:center;gap:4px;
        transition:bottom .25s ease,opacity .28s ease}
      #om-lyrics.in-ss{z-index:9615;bottom:108px}
      #om-lyrics.studio-up{bottom:205px}
      #om-lyrics.off{opacity:0;pointer-events:none}
      #om-lyrics .ly-box{position:relative;padding:9px 22px 10px;border-radius:18px;max-width:100%;
        background:rgba(6,8,16,.74);border:1.5px solid rgba(255,255,255,.16);
        backdrop-filter:blur(12px);box-shadow:0 12px 36px rgba(0,0,0,.62);
        pointer-events:auto;display:flex;flex-direction:column;align-items:center;gap:3px}
      #om-lyrics .ly-prev{font:700 clamp(10.5px,1.25vw,12.5px)/1.2 inherit;color:rgba(200,210,235,.46);
        letter-spacing:.04em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:82vw}
      #om-lyrics .ly-cur{font:900 clamp(15px,2.2vw,23px)/1.2 inherit;color:#fff;letter-spacing:.03em;
        text-shadow:0 0 22px rgba(255,241,0,.45),0 2px 10px rgba(0,0,0,.9);
        animation:ly-pop .24s cubic-bezier(.16,1,.3,1);max-width:84vw}
      @keyframes ly-pop{from{opacity:.4;transform:translateY(5px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}
      #om-lyrics .ly-next{font:700 clamp(11px,1.3vw,13px)/1.2 inherit;color:rgba(205,216,242,.58);
        letter-spacing:.04em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:82vw}
      #om-lyrics .ly-ctl{position:absolute;top:5px;right:7px;display:flex;gap:4px;opacity:0;transition:opacity .18s}
      #om-lyrics .ly-box:hover .ly-ctl,#om-lyrics .ly-box.show-ctl .ly-ctl{opacity:1}
      #om-lyrics .ly-b{border:1px solid rgba(255,255,255,.25);background:rgba(16,20,34,.9);color:#dbe4ff;
        border-radius:999px;padding:2px 7px;font:800 10px/1.2 inherit;cursor:pointer}
      #om-lyrics .ly-b:active{transform:scale(.92)}
      @media (max-width:720px){
        #om-lyrics{bottom:86px}
        #om-lyrics .ly-box{padding:7px 14px 8px;border-radius:14px}
      }
    `;
    document.head.appendChild(s);
  }

  function pickVocalCard(st) {
    if (!st || !st.pads) return null;
    const playing = st.pads.map((p, i) => ({ pad: i, card: p && p.top })).filter(x => x.card);
    if (!playing.length) return null;
    // Prioritize Lead (Yellow) vocal cards, then Wild cards, then Loop cards
    const lead = playing.find(x => x.card.type === 'Lead');
    if (lead) return lead.card;
    const wild = playing.find(x => x.card.type === 'Wild');
    if (wild) return wild.card;
    const loop = playing.find(x => x.card.type === 'Loop');
    return loop ? loop.card : null;
  }

  async function loadLyricsFor(card) {
    const key = `${card.artist || ''}|${card.name || ''}`;
    if (cache.has(key)) {
      const d = cache.get(key);
      if (activeCid === card.cid) applyLyricsData(d);
      return;
    }
    if (loadingKey === key) return;
    loadingKey = key;
    try {
      const url = `/api/lyrics?artist=${encodeURIComponent(card.artist || '')}&title=${encodeURIComponent(card.name || '')}`;
      const d = await fetch(url).then(r => r.json());
      cache.set(key, d);
      if (activeCid === card.cid) applyLyricsData(d);
    } catch {
      cache.set(key, { ok: false, lines: [] });
    } finally {
      if (loadingKey === key) loadingKey = '';
    }
  }

  function applyLyricsData(d) {
    lines = (d && d.ok && Array.isArray(d.lines)) ? d.lines : [];
    synced = !!(d && d.synced);
    lastRenderedLineIdx = -999;
    // Start around the hook/chorus (~25% into the track if synced timestamps start late) so DropMix loops feel alive immediately!
    if (lines.length > 6) {
      const firstT = Number(lines[0].t) || 0;
      const hookIdx = Math.min(lines.length - 1, Math.floor(lines.length * 0.22));
      offsetSec = Math.max(firstT, Number(lines[hookIdx].t) || firstT);
    } else {
      offsetSec = lines.length ? (Number(lines[0].t) || 0) : 0;
    }
  }

  function ensureEl() {
    if (el) return el;
    ensureStyle();
    el = document.createElement('div');
    el.id = 'om-lyrics';
    el.className = 'off';
    el.innerHTML = `<div class="ly-box" id="ly-box">
      <div class="ly-ctl">
        <button class="ly-b" id="ly-back" title="Back 4s">−4s</button>
        <button class="ly-b" id="ly-fwd" title="Forward 4s">+4s</button>
        <button class="ly-b" id="ly-hide" title="Hide until next card">✕</button>
      </div>
      <div class="ly-prev" id="ly-prev"></div>
      <div class="ly-cur" id="ly-cur"></div>
      <div class="ly-next" id="ly-next"></div>
    </div>`;
    document.body.appendChild(el);
    const box = el.querySelector('#ly-box');
    box.onclick = ev => {
      if (ev.target.closest('button')) return;
      box.classList.toggle('show-ctl');
    };
    el.querySelector('#ly-back').onclick = ev => { ev.stopPropagation(); offsetSec = Math.max(0, offsetSec - 4); lastRenderedLineIdx = -999; };
    el.querySelector('#ly-fwd').onclick = ev => { ev.stopPropagation(); offsetSec += 4; lastRenderedLineIdx = -999; };
    el.querySelector('#ly-hide').onclick = ev => { ev.stopPropagation(); hiddenByUser = true; };
    return el;
  }

  function isEnabled() {
    const sets = window.OMSettings && window.OMSettings();
    if (sets && sets.liveLyrics === false) return false;
    return true;
  }

  function shouldShow(st) {
    if (!isEnabled() || hiddenByUser) return false;
    if (!st || !lines.length) return false;
    if (document.getElementById('om-dh') || document.getElementById('om-cstudio') || document.getElementById('om-cp-layer') || document.getElementById('dc-layer')) return false;
    const inSs = !!document.getElementById('om-ss');
    if (inSs) return true;
    if (window.__menu) return false;
    return !st.mode || st.mode.id === 'freestyle';
  }

  function tick() {
    const st = window.OMState && window.OMState();
    const card = pickVocalCard(st);
    const cid = card ? card.cid : '';

    if (cid !== activeCid) {
      activeCid = cid;
      activeCard = card;
      cardStartMs = performance.now();
      lines = [];
      currentText = '';
      hiddenByUser = false;
      lastRenderedLineIdx = -999;
      if (card && isEnabled()) loadLyricsFor(card);
    }

    const node = ensureEl();
    if (!shouldShow(st)) {
      node.classList.add('off');
      currentText = '';
      rafId = requestAnimationFrame(tick);
      return;
    }

    node.classList.remove('off');
    node.classList.toggle('in-ss', !!document.getElementById('om-ss'));
    const studioOpen = !!document.querySelector('.o-studio.open, #st-dock.open, .f-studio.open');
    node.classList.toggle('studio-up', studioOpen && !document.getElementById('om-ss'));

    // Loop smoothly through the song's synced timestamps scaled by current mix BPM vs original card BPM
    const mx = st && st.mix;
    const origBpm = (activeCard && activeCard.bpm) || 120;
    const playBpm = (mx && mx.tempo) || origBpm;
    const rate = Math.max(0.65, Math.min(1.45, playBpm / Math.max(60, origBpm)));
    const elapsed = ((performance.now() - cardStartMs) / 1000) * rate;
    const lastT = Math.max(12, Number(lines[lines.length - 1].t) || 30);
    const songT = (offsetSec + elapsed) % (lastT + 3.5);

    let idx = 0;
    for (let i = 0; i < lines.length; i++) {
      if ((Number(lines[i].t) || 0) <= songT) idx = i;
      else break;
    }

    if (idx !== lastRenderedLineIdx) {
      lastRenderedLineIdx = idx;
      const prev = idx > 0 ? lines[idx - 1].text : '';
      const cur = lines[idx] ? lines[idx].text : '';
      const next = idx + 1 < lines.length ? lines[idx + 1].text : '';
      currentText = cur;
      const pEl = node.querySelector('#ly-prev');
      const cEl = node.querySelector('#ly-cur');
      const nEl = node.querySelector('#ly-next');
      if (pEl) pEl.textContent = prev;
      if (cEl) {
        cEl.textContent = cur;
        cEl.style.animation = 'none';
        void cEl.offsetWidth;
        cEl.style.animation = '';
      }
      if (nEl) nEl.textContent = next;
    }

    rafId = requestAnimationFrame(tick);
  }

  rafId = requestAnimationFrame(tick);
  window.OMLyrics = {
    currentLine: () => currentText,
    nudge: sec => { offsetSec = Math.max(0, offsetSec + (Number(sec) || 0)); lastRenderedLineIdx = -999; },
    isEnabled
  };
})();
