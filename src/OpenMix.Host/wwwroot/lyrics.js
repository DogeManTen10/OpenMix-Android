// OpenMix — Audio-Aligned Beat-Locked Ambient Background Live Lyrics (Freestyle & Screensaver)
// Uses exact audio-transcribed beat timestamps from /api/lyrics?cid=... (lyrics_sync.json) locked 1:1 to MixEngine's
// live BeatPosition modulo loopBeats — zero drift at any BPM! Blends cleanly into the background behind the cards.
(() => {
  const cache = new Map();
  let savedCal = {};
  try { savedCal = JSON.parse(localStorage.getItem('om-lyr-cal') || '{}') || {}; } catch {}

  function saveCalibration(cid, nudgeBeats) {
    if (!cid) return;
    savedCal[cid] = Math.round(nudgeBeats * 100) / 100;
    try { localStorage.setItem('om-lyr-cal', JSON.stringify(savedCal)); } catch {}
  }

  let bgEl = null, ctlEl = null, rafId = 0;
  let activeCid = '', activePad = -1, activeCard = null;
  let beatSynced = false, loopBeats = 128, lines = [], nudgeBeats = 0;
  let loadingKey = '', lastRenderedIdx = -999, currentText = '';
  let hiddenByUser = false, fallbackClockStart = 0;

  function ensureStyle() {
    if (document.getElementById('om-lyr-style')) return;
    const s = document.createElement('style');
    s.id = 'om-lyr-style';
    s.textContent = `
      /* Ambient background lyrics — sits BEHIND #ostage cards & blends seamlessly into the backdrop */
      #om-lyrics-bg{position:absolute;inset:0;z-index:0;pointer-events:none;overflow:hidden;
        display:flex;flex-direction:column;align-items:center;justify-content:flex-end;
        padding:0 5vw clamp(128px,15vh,188px);box-sizing:border-box;text-align:center;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);
        -webkit-mask-image:linear-gradient(180deg,transparent 0%,rgba(0,0,0,.55) 28%,#000 58%,#000 84%,transparent 100%);
        mask-image:linear-gradient(180deg,transparent 0%,rgba(0,0,0,.55) 28%,#000 58%,#000 84%,transparent 100%);
        transition:opacity .45s ease}
      #om-lyrics-bg.in-ss{position:fixed;inset:0;z-index:9602;justify-content:flex-end;
        padding:0 6vw clamp(106px,13vh,154px)}
      #om-lyrics-bg.off{opacity:0}
      #om-lyrics-bg .ly-stack{display:flex;flex-direction:column;align-items:center;gap:4px;max-width:min(1180px,92vw);
        mix-blend-mode:screen;will-change:transform,opacity}
      #om-lyrics-bg .ly-prev{font:700 clamp(13px,1.55vw,20px)/1.25 inherit;letter-spacing:.05em;
        color:rgba(255,255,255,.15);text-transform:uppercase;filter:blur(.6px);
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:86vw}
      #om-lyrics-bg .ly-cur{font:900 clamp(22px,3.4vw,48px)/1.12 inherit;letter-spacing:.04em;
        color:rgba(255,255,255,var(--ly-a,.58));text-transform:uppercase;
        text-shadow:0 0 36px rgba(255,255,255,.26),0 4px 26px rgba(0,0,0,.5);
        transition:opacity .2s ease;animation:ly-bg-in .24s cubic-bezier(.16,1,.3,1);max-width:90vw}
      @keyframes ly-bg-in{from{opacity:.2;transform:translateY(6px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}
      #om-lyrics-bg .ly-next{font:700 clamp(13px,1.55vw,20px)/1.25 inherit;letter-spacing:.05em;
        color:rgba(255,255,255,.20);text-transform:uppercase;filter:blur(.35px);
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:86vw}

      #om-lyrics-ctl{position:fixed;right:14px;bottom:130px;z-index:7200;display:flex;align-items:center;gap:4px;
        padding:4px 7px;border-radius:999px;background:rgba(8,10,18,.44);border:1px solid rgba(255,255,255,.12);
        backdrop-filter:blur(8px);opacity:.2;transition:opacity .2s ease;user-select:none;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif)}
      #om-lyrics-ctl:hover,#om-lyrics-ctl.lit{opacity:.92}
      #om-lyrics-ctl.in-ss{z-index:9615;bottom:106px}
      #om-lyrics-ctl.off{opacity:0;pointer-events:none}
      #om-lyrics-ctl button{border:0;background:rgba(255,255,255,.1);color:#e4ecff;border-radius:999px;
        padding:4px 8px;font:800 10px/1 inherit;letter-spacing:.08em;cursor:pointer}
      #om-lyrics-ctl button:active{transform:scale(.92)}
      @media (max-width:720px){
        #om-lyrics-bg{padding-bottom:84px}
        #om-lyrics-ctl{bottom:86px;right:8px}
      }
    `;
    document.head.appendChild(s);
  }

  function hasVocal(card) {
    if (!card) return false;
    if (Array.isArray(card.instruments) && card.instruments.some(x => String(x).toLowerCase() === 'vocal')) return true;
    return card.type === 'Lead' || card.type === 'Wild';
  }

  function pickVocalSlot(st) {
    if (!st || !st.pads) return null;
    const playing = st.pads.map((p, i) => ({ pad: i, card: p && p.top })).filter(x => x.card);
    if (!playing.length) return null;
    // Prefer Lead cards with Vocals, then Wild cards with Vocals, then any Lead/Wild
    return playing.find(x => x.card.type === 'Lead' && hasVocal(x.card))
      || playing.find(x => x.card.type === 'Wild' && hasVocal(x.card))
      || playing.find(x => hasVocal(x.card))
      || null;
  }

  async function loadLyricsFor(card) {
    const key = card.cid || `${card.artist || ''}|${card.name || ''}`;
    if (cache.has(key)) {
      if (activeCid === card.cid) applyLyrics(cache.get(key), card);
      return;
    }
    if (loadingKey === key) return;
    loadingKey = key;
    try {
      const url = `/api/lyrics?cid=${encodeURIComponent(card.cid || '')}&artist=${encodeURIComponent(card.artist || '')}&title=${encodeURIComponent(card.name || '')}`;
      const d = await fetch(url).then(r => r.json());
      cache.set(key, d);
      if (activeCid === card.cid) applyLyrics(d, card);
    } catch {
      cache.set(key, { ok: false, lines: [] });
    } finally {
      if (loadingKey === key) loadingKey = '';
    }
  }

  function applyLyrics(d, card) {
    lines = (d && d.ok && Array.isArray(d.lines)) ? d.lines : [];
    beatSynced = !!(d && d.beatSynced);
    const cardBars = (card && card.numBars > 0 && card.numBars <= 64) ? card.numBars : 32;
    loopBeats = (d && d.loopBeats > 0) ? d.loopBeats : (cardBars * 4);
    nudgeBeats = typeof savedCal[card.cid] === 'number' ? savedCal[card.cid] : 0;
    lastRenderedIdx = -999;
  }

  function ensureMount(inSs) {
    ensureStyle();
    if (!bgEl) {
      bgEl = document.createElement('div');
      bgEl.id = 'om-lyrics-bg';
      bgEl.className = 'off';
      bgEl.innerHTML = `<div class="ly-stack" id="ly-stack">
        <div class="ly-prev" id="ly-prev"></div>
        <div class="ly-cur" id="ly-cur"></div>
        <div class="ly-next" id="ly-next"></div>
      </div>`;
    }
    const desiredParent = inSs ? document.body : (document.getElementById('ostage-wrap') || document.body);
    if (bgEl.parentElement !== desiredParent) {
      if (!inSs && desiredParent.id === 'ostage-wrap') {
        const ostage = document.getElementById('ostage');
        desiredParent.insertBefore(bgEl, ostage || null);
      } else {
        desiredParent.appendChild(bgEl);
      }
    }
    bgEl.classList.toggle('in-ss', inSs);

    if (!ctlEl) {
      ctlEl = document.createElement('div');
      ctlEl.id = 'om-lyrics-ctl';
      ctlEl.className = 'off';
      ctlEl.innerHTML = `
        <button id="ly-m" title="Nudge −0.5 beat">◀</button>
        <button id="ly-p" title="Nudge +0.5 beat">▶</button>
        <button id="ly-x" title="Hide lyrics until next card">✕</button>`;
      document.body.appendChild(ctlEl);
      const bump = () => {
        ctlEl.classList.add('lit');
        clearTimeout(ctlEl._t);
        ctlEl._t = setTimeout(() => ctlEl && ctlEl.classList.remove('lit'), 2200);
      };
      ctlEl.querySelector('#ly-m').onclick = () => {
        nudgeBeats -= 0.5;
        saveCalibration(activeCid, nudgeBeats);
        lastRenderedIdx = -999; bump();
        window.OMToast?.(`LYRIC SYNC: ${nudgeBeats >= 0 ? '+' : ''}${nudgeBeats.toFixed(1)} BEATS`);
      };
      ctlEl.querySelector('#ly-p').onclick = () => {
        nudgeBeats += 0.5;
        saveCalibration(activeCid, nudgeBeats);
        lastRenderedIdx = -999; bump();
        window.OMToast?.(`LYRIC SYNC: ${nudgeBeats >= 0 ? '+' : ''}${nudgeBeats.toFixed(1)} BEATS`);
      };
      ctlEl.querySelector('#ly-x').onclick = () => { hiddenByUser = true; };
    }
    ctlEl.classList.toggle('in-ss', inSs);
  }

  function isEnabled() {
    const sets = window.OMSettings && window.OMSettings();
    return !(sets && sets.liveLyrics === false);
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
    const pick = pickVocalSlot(st);
    const card = pick ? pick.card : null;
    const cid = card ? card.cid : '';

    if (cid !== activeCid) {
      activeCid = cid;
      activePad = pick ? pick.pad : -1;
      activeCard = card;
      fallbackClockStart = performance.now();
      lines = [];
      beatSynced = false;
      currentText = '';
      hiddenByUser = false;
      lastRenderedIdx = -999;
      if (card && isEnabled()) loadLyricsFor(card);
    } else if (pick) {
      activePad = pick.pad;
    }

    const inSs = !!document.getElementById('om-ss');
    ensureMount(inSs);

    if (!shouldShow(st)) {
      bgEl.classList.add('off');
      ctlEl.classList.add('off');
      currentText = '';
      rafId = requestAnimationFrame(tick);
      return;
    }

    bgEl.classList.remove('off');
    ctlEl.classList.remove('off');

    const neo = window.__neoAudio;
    let beatPos = (neo && typeof neo.clock === 'number' && neo.clock >= 0) ? neo.clock : -1;
    if (beatPos < 0) {
      const bpm = (neo && neo.bpm) || (st && st.mix && st.mix.tempo) || (activeCard && activeCard.bpm) || 120;
      beatPos = ((performance.now() - fallbackClockStart) / 1000) * (bpm / 60);
    }

    let idx = -1;
    if (beatSynced) {
      // Exact beat-locked lookup against the real Whisper audio-transcribed DropMix stem!
      // Slight +0.25 beat anticipation compensates for visual reaction time.
      const b = (((beatPos + nudgeBeats + 0.25) % loopBeats) + loopBeats) % loopBeats;
      for (let i = 0; i < lines.length; i++) {
        const lb = Number(lines[i].b) || 0;
        const le = Number(lines[i].e) || (lb + 8);
        if (b >= lb && b <= le + 0.8) { idx = i; break; }
        if (lb <= b) idx = i;
      }
      // If we're in an instrumental break far before the first lyric line, keep clear
      if (idx >= 0 && b < (Number(lines[0].b) || 0) - 0.5) idx = -1;
    } else {
      // Fallback for custom studio cards without pre-aligned beat table
      const bpm = Math.max(60, Number(activeCard && activeCard.bpm) || 120);
      const lSec = (loopBeats * 60) / bpm;
      const b = (((beatPos + nudgeBeats) % loopBeats) + loopBeats) % loopBeats;
      const t = (b / loopBeats) * lSec;
      for (let i = 0; i < lines.length; i++) {
        if ((Number(lines[i].t) || 0) <= t) idx = i;
        else break;
      }
    }

    // Breathe subtly with the vocal slot's real-time VU energy
    const vu = (neo && neo.shown && activePad >= 0) ? (Number(neo.shown[activePad]) || 0) : 0.35;
    const alpha = idx >= 0 ? Math.max(0.28, Math.min(0.76, 0.36 + vu * 0.42)) : 0.0;
    bgEl.style.setProperty('--ly-a', alpha.toFixed(2));

    if (idx !== lastRenderedIdx) {
      lastRenderedIdx = idx;
      const prev = idx > 0 ? lines[idx - 1].text : '';
      const cur = idx >= 0 && lines[idx] ? lines[idx].text : '';
      const next = idx + 1 < lines.length ? lines[idx + 1].text : '';
      currentText = cur;
      const pEl = bgEl.querySelector('#ly-prev');
      const cEl = bgEl.querySelector('#ly-cur');
      const nEl = bgEl.querySelector('#ly-next');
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
    nudge: b => { nudgeBeats += Number(b) || 0; saveCalibration(activeCid, nudgeBeats); lastRenderedIdx = -999; },
    isEnabled
  };
})();
