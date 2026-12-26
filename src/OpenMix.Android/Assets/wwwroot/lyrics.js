// OpenMix — Audio-Aligned Beat-Locked Live Lyrics (Freestyle & Screensaver)
// Uses exact audio-transcribed beat timestamps from /api/lyrics?cid=... (lyrics_sync.json) locked 1:1 to MixEngine's
// live BeatPosition modulo loopBeats — zero drift and zero skipped lines! Positioned cleanly right under the song title.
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
      /* Positioned dynamically right beneath the Freestyle song title (.f-ticker) — zero box, blended cleanly */
      #om-lyrics-bg{position:fixed;left:0;right:0;top:78vh;z-index:45;pointer-events:none;overflow:hidden;
        display:flex;flex-direction:column;align-items:center;justify-content:center;
        padding:0 5vw;box-sizing:border-box;text-align:center;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);
        transition:opacity .28s ease}
      #om-lyrics-bg.in-ss{z-index:9612;top:auto;bottom:clamp(108px,13vh,152px);height:auto}
      #om-lyrics-bg.off{opacity:0}

      #om-lyrics-bg .ly-stack{display:flex;flex-direction:column;align-items:center;gap:3px;max-width:min(1260px,92vw);
        will-change:transform,opacity}

      /* Bright, crisp current lyric — bigger on PC, compact & non-clipping on mobile */
      #om-lyrics-bg .ly-cur{font:900 clamp(26px,2.75vw,44px)/1.12 inherit;letter-spacing:.04em;
        color:rgba(255,255,255,var(--ly-a,.96));text-transform:uppercase;
        text-shadow:0 0 28px rgba(255,255,255,.42),0 3px 16px rgba(0,0,0,.85);
        animation:ly-bg-in .2s cubic-bezier(.16,1,.3,1);
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:92vw}
      @keyframes ly-bg-in{from{opacity:.35;transform:translateY(4px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}

      /* Subtle upcoming line right underneath (NO previous line above!) */
      #om-lyrics-bg .ly-next{font:700 clamp(14px,1.45vw,22px)/1.18 inherit;letter-spacing:.05em;
        color:rgba(255,255,255,.46);text-transform:uppercase;
        text-shadow:0 2px 10px rgba(0,0,0,.78);
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:88vw}

      /* Mobile sizing (smaller so it fits cleanly under the song title without clipping) */
      #om-lyrics-bg.mob .ly-cur{font-size:clamp(13px,3.1vw,19px)}
      #om-lyrics-bg.mob .ly-next{font-size:clamp(10px,2.1vw,13px)}
      body.fold-tall #om-lyrics-bg.mob .ly-cur{font-size:clamp(16px,2.7vw,24px)}
      body.fold-tall #om-lyrics-bg.mob .ly-next{font-size:clamp(11.5px,1.8vw,15px)}

      /* Subtle corner nudge pill */
      #om-lyrics-ctl{position:fixed;right:14px;bottom:130px;z-index:7200;display:flex;align-items:center;gap:4px;
        padding:4px 7px;border-radius:999px;background:rgba(8,10,18,.48);border:1px solid rgba(255,255,255,.14);
        backdrop-filter:blur(8px);opacity:.22;transition:opacity .2s ease;user-select:none;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif)}
      #om-lyrics-ctl:hover,#om-lyrics-ctl.lit{opacity:.94}
      #om-lyrics-ctl.in-ss{z-index:9615;bottom:106px}
      #om-lyrics-ctl.off{opacity:0;pointer-events:none}
      #om-lyrics-ctl button{border:0;background:rgba(255,255,255,.12);color:#eef4ff;border-radius:999px;
        padding:4px 8px;font:800 10px/1 inherit;letter-spacing:.08em;cursor:pointer}
      #om-lyrics-ctl button:active{transform:scale(.92)}
      @media (max-width:720px){
        #om-lyrics-ctl{bottom:86px;right:8px}
      }
    `;
    document.head.appendChild(s);
  }

  function hasVocal(card, pad) {
    if (!card) return false;
    const insts = Array.isArray(card.instruments) ? card.instruments.map(x => String(x).toLowerCase()) : [];
    const hasVoc = insts.includes('vocal');
    const hasSamp = insts.includes('sampler');
    // A Wild card only plays its Lead vocal stem on Slot 1 (pad 0)!
    if (card.type === 'Wild') return pad === 0 && (hasVoc || hasSamp);
    // Custom cards without instrument tags on Lead slot still try lyrics
    if (!insts.length && card.type === 'Lead') return true;
    return hasVoc || hasSamp;
  }

  function pickVocalSlot(st) {
    if (!st || !st.pads) return null;
    const vols = (st.mix && st.mix.volumes) || [];
    const playing = st.pads
      .map((p, i) => ({ pad: i, card: p && p.top }))
      .filter(x => x.card && (vols[x.pad] == null || vols[x.pad] >= 0.04));
    if (!playing.length) return null;
    // 1. Prioritize true Vocal Lead or Slot-1 Wild card
    const trueVocal = x => Array.isArray(x.card.instruments) && x.card.instruments.some(i => String(i).toLowerCase() === 'vocal');
    return playing.find(x => x.card.type === 'Lead' && trueVocal(x))
      || playing.find(x => x.card.type === 'Wild' && x.pad === 0 && trueVocal(x))
      || playing.find(x => x.card.type === 'Lead' && hasVocal(x.card, x.pad))
      || playing.find(x => x.card.type === 'Wild' && x.pad === 0 && hasVocal(x.card, x.pad))
      || playing.find(x => hasVocal(x.card, x.pad))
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
      if (d && (d.ok || d.beatSynced)) cache.set(key, d);
      if (activeCid === card.cid) applyLyrics(d, card);
    } catch {
      if (activeCid === card.cid) applyLyrics({ ok: false, lines: [] }, card);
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
        <div class="ly-cur" id="ly-cur"></div>
        <div class="ly-next" id="ly-next"></div>
      </div>`;
      document.body.appendChild(bgEl);
    }
    const sets = window.OMSettings && window.OMSettings();
    const isMob = !(sets && sets.isDesktop) || window.innerWidth < 900;
    bgEl.classList.toggle('mob', isMob);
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

  // Place lyrics cleanly in the exact vertical zone right under the Freestyle song title (.f-ticker) and above .f-bar!
  function syncPlacement(inSs) {
    if (!bgEl) return;
    if (inSs) {
      bgEl.style.top = '';
      bgEl.style.height = '';
      return;
    }
    const tk = document.querySelector('#ostage .f-ticker');
    const bar = document.querySelector('#ostage .f-bar');
    if (tk && bar) {
      const tr = tk.getBoundingClientRect();
      const br = bar.getBoundingClientRect();
      if (tr.height > 2 && br.top > tr.bottom + 8) {
        const topPx = Math.round(tr.bottom + 4);
        const availH = Math.max(24, Math.round(br.top - topPx - 4));
        bgEl.style.top = topPx + 'px';
        bgEl.style.height = availH + 'px';
        const nextEl = bgEl.querySelector('#ly-next');
        // Hide upcoming line only if vertical space is super tight (e.g. very short landscape phone)
        if (nextEl) nextEl.style.display = availH < 40 ? 'none' : '';
        return;
      }
    }
    // Fallback if title isn't rendered yet
    bgEl.style.top = '78vh';
    bgEl.style.height = '10vh';
  }

  function isEnabled() {
    const sets = window.OMSettings && window.OMSettings();
    return !(sets && sets.liveLyrics === false);
  }

  function shouldShow(st) {
    if (!isEnabled() || hiddenByUser) return false;
    if (!st || !lines.length) return false;
    if (document.getElementById('om-dh') || document.getElementById('om-cstudio') || document.getElementById('om-cp-layer') || document.getElementById('dc-layer')) return false;
    const ssEl = document.getElementById('om-ss');
    if (ssEl) {
      // Never show lyrics over the pure decorative Edge-to-Edge Art screensaver!
      if (ssEl.classList.contains('m-artframe')) return false;
      return true;
    }
    if (window.__menu) return false;
    if (document.body.classList.contains('studio-open')) return false;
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

    syncPlacement(inSs);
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
      // Exact beat-locked lookup: pick the LAST line whose start beat <= current beat — NEVER skips short lines!
      const b = (((beatPos + nudgeBeats + 0.18) % loopBeats) + loopBeats) % loopBeats;
      for (let i = 0; i < lines.length; i++) {
        const lb = Number(lines[i].b) || 0;
        if (lb <= b) idx = i;
        else break;
      }
      // Clear only if we're in a long instrumental gap (> 4 beats after previous line ended)
      if (idx >= 0) {
        const le = Number(lines[idx].e);
        if (!Number.isNaN(le) && b > le + 4.5 && (idx + 1 >= lines.length || (Number(lines[idx + 1].b) || 0) - b > 2.0)) {
          idx = -1;
        }
      }
    } else {
      const bpm = Math.max(60, Number(activeCard && activeCard.bpm) || 120);
      const lSec = (loopBeats * 60) / bpm;
      const b = (((beatPos + nudgeBeats) % loopBeats) + loopBeats) % loopBeats;
      const t = (b / loopBeats) * lSec;
      for (let i = 0; i < lines.length; i++) {
        if ((Number(lines[i].t) || 0) <= t) idx = i;
        else break;
      }
    }

    // Bright, vivid opacity breathing gently with the vocal VU meter
    const vu = (neo && neo.shown && activePad >= 0) ? (Number(neo.shown[activePad]) || 0) : 0.4;
    const alpha = idx >= 0 ? Math.max(0.84, Math.min(1.0, 0.86 + vu * 0.14)) : 0.0;
    bgEl.style.setProperty('--ly-a', alpha.toFixed(2));

    if (idx !== lastRenderedIdx) {
      lastRenderedIdx = idx;
      const cur = idx >= 0 && lines[idx] ? lines[idx].text : '';
      const next = (idx >= 0 && idx + 1 < lines.length) ? lines[idx + 1].text : (idx === -1 && lines.length ? lines[0].text : '');
      currentText = cur;
      const cEl = bgEl.querySelector('#ly-cur');
      const nEl = bgEl.querySelector('#ly-next');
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
