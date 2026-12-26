// OpenMix — Beat-Locked Ambient Background Live Lyrics (Freestyle & Screensaver)
// Locks directly onto mix.BeatPosition modulo the DropMix card's NumBars loop + auto-detects the repeated chorus/hook!
// Blends seamlessly into the stage backdrop behind the cards with subtle hover-only fine sync controls saved per card.
(() => {
  const cache = new Map();
  let savedCal = {};
  try { savedCal = JSON.parse(localStorage.getItem('om-lyr-cal') || '{}') || {}; } catch {}

  function saveCalibration(cid, sectionIdx, nudgeSec) {
    if (!cid) return;
    savedCal[cid] = { s: sectionIdx, n: Math.round(nudgeSec * 100) / 100 };
    try { localStorage.setItem('om-lyr-cal', JSON.stringify(savedCal)); } catch {}
  }

  let bgEl = null, ctlEl = null, rafId = 0;
  let activeCid = '', activePad = -1, activeCard = null;
  let lines = [], sections = [], sectionIdx = 0, nudgeSec = 0;
  let loadingKey = '', lastRenderedIdx = -999, currentText = '';
  let hiddenByUser = false;
  let fallbackClockStart = 0;

  function ensureStyle() {
    if (document.getElementById('om-lyr-style')) return;
    const s = document.createElement('style');
    s.id = 'om-lyr-style';
    s.textContent = `
      /* Ambient background lyrics — sits BEHIND #ostage cards & blends softly into the backdrop! */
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
      #om-lyrics-bg .ly-prev{font:700 clamp(14px,1.7vw,22px)/1.25 inherit;letter-spacing:.05em;
        color:rgba(255,255,255,.16);text-transform:uppercase;filter:blur(.6px);
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:86vw}
      #om-lyrics-bg .ly-cur{font:900 clamp(24px,3.6vw,52px)/1.12 inherit;letter-spacing:.04em;
        color:rgba(255,255,255,var(--ly-a,.58));text-transform:uppercase;
        text-shadow:0 0 38px color-mix(in srgb,var(--cham-1,#00E5FF) 55%,rgba(255,255,255,.28)),0 4px 28px rgba(0,0,0,.45);
        transition:opacity .22s ease,transform .22s cubic-bezier(.16,1,.3,1);
        animation:ly-bg-in .32s cubic-bezier(.16,1,.3,1);max-width:90vw}
      @keyframes ly-bg-in{from{opacity:.18;transform:translateY(8px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}
      #om-lyrics-bg .ly-next{font:700 clamp(14px,1.7vw,22px)/1.25 inherit;letter-spacing:.05em;
        color:rgba(255,255,255,.22);text-transform:uppercase;filter:blur(.35px);
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:86vw}

      /* Ultra-subtle corner sync micro-pill (faint until hovered/tapped) */
      #om-lyrics-ctl{position:fixed;right:14px;bottom:130px;z-index:7200;display:flex;align-items:center;gap:4px;
        padding:4px 7px;border-radius:999px;background:rgba(8,10,18,.48);border:1px solid rgba(255,255,255,.14);
        backdrop-filter:blur(8px);opacity:.26;transition:opacity .2s ease;user-select:none;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif)}
      #om-lyrics-ctl:hover,#om-lyrics-ctl.lit{opacity:.95}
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

  function normLine(t) {
    return String(t || '').toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
  }

  // Auto-detect the repeated chorus/hook + distinct song sections so DropMix 8/16-bar vocal loops land on the hook!
  function buildSections(lrcLines, loopSec) {
    if (!lrcLines.length) return [0];
    const counts = new Map();
    const normed = lrcLines.map(l => normLine(l.text));
    for (const s of normed) {
      if (s.length >= 6) counts.set(s, (counts.get(s) || 0) + 1);
    }

    // Score each starting line as a candidate DropMix vocal loop anchor (prefer repeated chorus blocks!)
    const scored = [];
    for (let i = 0; i < lrcLines.length; i++) {
      const t0 = Number(lrcLines[i].t) || 0;
      let repScore = 0, lineCount = 0;
      for (let j = i; j < lrcLines.length; j++) {
        const tj = Number(lrcLines[j].t) || 0;
        if (tj - t0 > loopSec * 0.96) break;
        lineCount++;
        const c = counts.get(normed[j]) || 1;
        if (c >= 2) repScore += c * 2.5;
      }
      if (lineCount >= 2) {
        scored.push({ t: t0, score: repScore + Math.min(4, lineCount * 0.6), idx: i });
      }
    }

    const picked = [];
    // 1) Best chorus/hook block first
    scored.sort((a, b) => b.score - a.score || a.t - b.t);
    for (const cand of scored) {
      if (picked.every(p => Math.abs(p - cand.t) > Math.max(8, loopSec * 0.65))) {
        picked.push(cand.t);
        if (picked.length >= 5) break;
      }
    }
    // Ensure start of song is available as a section option too
    const firstT = Number(lrcLines[0].t) || 0;
    if (picked.every(p => Math.abs(p - firstT) > 6)) picked.push(firstT);
    return picked.length ? picked : [firstT];
  }

  function pickVocalSlot(st) {
    if (!st || !st.pads) return null;
    const playing = st.pads.map((p, i) => ({ pad: i, card: p && p.top })).filter(x => x.card);
    if (!playing.length) return null;
    return playing.find(x => x.card.type === 'Lead')
      || playing.find(x => x.card.type === 'Wild')
      || playing.find(x => x.card.type === 'Loop')
      || null;
  }

  function loopBeatsOf(card) {
    const bars = (card && card.numBars > 0 && card.numBars <= 32) ? card.numBars : 8;
    return bars * 4;
  }

  function loopSecOf(card) {
    const bpm = Math.max(60, Math.min(220, Number(card && card.bpm) || 120));
    return (loopBeatsOf(card) * 60) / bpm;
  }

  async function loadLyricsFor(card) {
    const key = `${card.artist || ''}|${card.name || ''}`;
    if (cache.has(key)) {
      if (activeCid === card.cid) applyLyrics(cache.get(key), card);
      return;
    }
    if (loadingKey === key) return;
    loadingKey = key;
    try {
      const url = `/api/lyrics?artist=${encodeURIComponent(card.artist || '')}&title=${encodeURIComponent(card.name || '')}`;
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
    const lSec = loopSecOf(card);
    sections = buildSections(lines, lSec);
    const cal = savedCal[card.cid];
    sectionIdx = (cal && typeof cal.s === 'number' && cal.s >= 0 && cal.s < sections.length) ? cal.s : 0;
    nudgeSec = (cal && typeof cal.n === 'number') ? cal.n : 0;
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
    // Mount INSIDE #ostage-wrap (behind #ostage cards!) in Freestyle, or on body when in Screensaver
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
        <button id="ly-m" title="Sync −0.5s">◀</button>
        <button id="ly-sec" title="Switch lyric section (Chorus / Verse)">↻ LYRIC</button>
        <button id="ly-p" title="Sync +0.5s">▶</button>
        <button id="ly-x" title="Hide lyrics until next card">✕</button>`;
      document.body.appendChild(ctlEl);
      const bumpLit = () => {
        ctlEl.classList.add('lit');
        clearTimeout(ctlEl._t);
        ctlEl._t = setTimeout(() => ctlEl && ctlEl.classList.remove('lit'), 2600);
      };
      ctlEl.querySelector('#ly-m').onclick = () => {
        nudgeSec -= 0.5;
        saveCalibration(activeCid, sectionIdx, nudgeSec);
        lastRenderedIdx = -999; bumpLit();
        window.OMToast?.(`LYRIC SYNC: ${nudgeSec >= 0 ? '+' : ''}${nudgeSec.toFixed(1)}s`);
      };
      ctlEl.querySelector('#ly-p').onclick = () => {
        nudgeSec += 0.5;
        saveCalibration(activeCid, sectionIdx, nudgeSec);
        lastRenderedIdx = -999; bumpLit();
        window.OMToast?.(`LYRIC SYNC: ${nudgeSec >= 0 ? '+' : ''}${nudgeSec.toFixed(1)}s`);
      };
      ctlEl.querySelector('#ly-sec').onclick = () => {
        if (!sections.length) return;
        sectionIdx = (sectionIdx + 1) % sections.length;
        nudgeSec = 0;
        saveCalibration(activeCid, sectionIdx, nudgeSec);
        lastRenderedIdx = -999; bumpLit();
        window.OMToast?.(`LYRIC SECTION ${sectionIdx + 1}/${sections.length}`);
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
      sections = [];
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

    // Beat-locked exact loop position directly from MixEngine's 60fps beat clock!
    const lBeats = loopBeatsOf(activeCard);
    const lSec = loopSecOf(activeCard);
    const neo = window.__neoAudio;
    let beatPos = (neo && typeof neo.clock === 'number' && neo.clock >= 0) ? neo.clock : -1;
    if (beatPos < 0) {
      const bpm = (neo && neo.bpm) || (st && st.mix && st.mix.tempo) || (activeCard && activeCard.bpm) || 120;
      beatPos = ((performance.now() - fallbackClockStart) / 1000) * (bpm / 60);
    }
    const beatInLoop = ((beatPos % lBeats) + lBeats) % lBeats;
    const anchor = sections[sectionIdx] ?? (Number(lines[0].t) || 0);
    // Slight -0.22s anticipation so the lyric fades in right as the singer hits the word!
    const songT = anchor + (beatInLoop / lBeats) * lSec + nudgeSec + 0.22;

    // Pick the active line inside the loop window
    let idx = 0;
    for (let i = 0; i < lines.length; i++) {
      if ((Number(lines[i].t) || 0) <= songT) idx = i;
      else break;
    }

    // Breathe subtly with the vocal card's real-time VU energy
    const vu = (neo && neo.shown && activePad >= 0) ? (Number(neo.shown[activePad]) || 0) : 0.35;
    const alpha = Math.max(0.28, Math.min(0.76, 0.36 + vu * 0.42));
    bgEl.style.setProperty('--ly-a', alpha.toFixed(2));

    if (idx !== lastRenderedIdx) {
      lastRenderedIdx = idx;
      const prev = idx > 0 ? lines[idx - 1].text : '';
      const cur = lines[idx] ? lines[idx].text : '';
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
    nudge: sec => { nudgeSec += Number(sec) || 0; saveCalibration(activeCid, sectionIdx, nudgeSec); lastRenderedIdx = -999; },
    isEnabled
  };
})();
