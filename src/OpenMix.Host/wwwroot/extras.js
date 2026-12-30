// OpenMix Extras Suite — DropMix-styled interactive modules:
//  1. #14 Mobile-Exclusive Card Art Parallax Depth (Collection big/expanded card view only, folded & unfolded)
//  2. #20 Screen-Edge Ambient Spectrum Frame (Setting toggle, zero click blocking)
//  3. 3D Flip "Album Cover Back" Liner Notes (credits, Camelot wheel, best partner cards, local play count)
//  4. AR Tabletop Card Scanner (rear camera / webcam viewfinder + live compatibility halo)
//  5. Spatial 3D Head-Tracked Audio Stage (interactive 3D slot orbit + Web Audio HRTF PannerNode + gyro head-track)
//  6. "Reverse-Engineer This Song" Stem Quiz (1 isolated stem at a time, reveals every 5s, 4 choices)
//  7. Animated Cassette / Reel-to-Reel Saved Mix Player (spinning BPM-locked spools stamped with mix & slot colors)
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const SLOT_COL = ['#FFF100', '#EB0C6D', '#B266FF', '#00BFF3', '#50B048'];
  const TYPE_COL = { Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Wild: '#FFFFFF', Fx: '#B8B8C8' };
  const KEY_DISP = { C: 'C', Cs: 'C#', Db: 'Db', D: 'D', Ds: 'Eb', Eb: 'Eb', E: 'E', F: 'F', Fs: 'F#', Gb: 'Gb', G: 'G', Gs: 'Ab', Ab: 'Ab', A: 'A', As: 'Bb', Bb: 'Bb', B: 'B' };
  const CAM_MAJ = { C: 8, Cs: 3, Db: 3, D: 10, Ds: 5, Eb: 5, E: 12, F: 7, Fs: 2, Gb: 2, G: 9, Gs: 4, Ab: 4, A: 11, As: 6, Bb: 6, B: 1 };
  const CAM_MIN = { A: 8, As: 3, Bb: 3, B: 10, C: 5, Cs: 12, Db: 12, D: 7, Ds: 2, Eb: 2, E: 9, F: 4, Fs: 11, Gb: 11, G: 6, Gs: 1, Ab: 1 };
  const getSt = () => (window.OMSettings && window.OMSettings()) || {};
  const getState = () => (window.OMState && window.OMState()) || {};
  const toast = m => window.OMToast && window.OMToast(m);

  let catalogCache = null;
  async function loadCatalog() {
    if (catalogCache && catalogCache.length) return catalogCache;
    try { catalogCache = await fetch('/api/cards').then(r => r.json()); } catch { catalogCache = []; }
    return catalogCache;
  }

  function normKey(k) {
    if (!k || k === 'None') return null;
    const s = String(k).replace('♯', 's').replace('#', 's').replace('♭', 'b').trim();
    const map = { C: 'C', Cs: 'Cs', Db: 'Cs', D: 'D', Ds: 'Ds', Eb: 'Ds', E: 'E', F: 'F', Fs: 'Fs', Gb: 'Fs', G: 'G', Gs: 'Gs', Ab: 'Gs', A: 'A', As: 'As', Bb: 'As', B: 'B' };
    return map[s] || map[s[0]?.toUpperCase() + (s[1] || '').toLowerCase()] || null;
  }
  function camelotOf(keyStr, modeStr) {
    const k = normKey(keyStr);
    if (!k) return null;
    const min = String(modeStr || '').toLowerCase() === 'minor';
    const num = (min ? CAM_MIN : CAM_MAJ)[k];
    return num ? { num, letter: min ? 'A' : 'B', label: `${num}${min ? 'A' : 'B'}` } : null;
  }
  function compatScore(card, refCards) {
    if (!refCards || !refCards.length) return { score: 82, tier: 'neutral', label: 'READY', cam: camelotOf(card.key, card.mode) };
    const cCam = camelotOf(card.key, card.mode);
    const cBpm = Number(card.bpm) || 120;
    let best = 0;
    let note = 'SHIFT NEEDED';
    for (const ref of refCards) {
      let sc = 0;
      const rBpm = Number(ref.bpm) || 120;
      const bd = Math.min(Math.abs(cBpm - rBpm) / rBpm, Math.abs(cBpm * 2 - rBpm) / rBpm, Math.abs(cBpm * 0.5 - rBpm) / rBpm);
      if (bd <= 0.06) sc += 45;
      else if (bd <= 0.14) sc += 32;
      else if (bd <= 0.24) sc += 16;
      if (card.type === 'Beat' || card.type === 'Fx') sc += 48;
      else {
        const rCam = camelotOf(ref.key, ref.mode);
        if (cCam && rCam) {
          const dist = Math.min(Math.abs(cCam.num - rCam.num), 12 - Math.abs(cCam.num - rCam.num));
          if (dist === 0 && cCam.letter === rCam.letter) { sc += 55; note = 'EXACT KEY MATCH'; }
          else if (dist === 0) { sc += 46; note = 'RELATIVE KEY'; }
          else if (dist === 1 && cCam.letter === rCam.letter) { sc += 42; note = 'HARMONIC +1/-1'; }
          else if (dist <= 2) { sc += 24; note = 'NEAR KEY'; }
        } else sc += 28;
      }
      if (sc > best) best = sc;
    }
    const tier = best >= 80 ? 'good' : best >= 52 ? 'mid' : 'warn';
    const label = tier === 'good' ? (note === 'SHIFT NEEDED' ? 'PERFECT MATCH' : note) : tier === 'mid' ? 'COMPATIBLE' : 'KEY/BPM CLASH';
    return { score: Math.min(100, best), tier, label, cam: cCam };
  }

  // ---- Local Card Play Count Tracker (used by 3D Flip Liner Notes) ----
  const PLAY_CNT_KEY = 'om-card-play-counts-v1';
  function getPlayCounts() { try { return JSON.parse(localStorage.getItem(PLAY_CNT_KEY) || '{}') || {}; } catch { return {}; } }
  function bumpPlayCount(cid) {
    if (!cid) return 0;
    const m = getPlayCounts();
    m[cid] = (m[cid] || 0) + 1;
    try { localStorage.setItem(PLAY_CNT_KEY, JSON.stringify(m)); } catch {}
    return m[cid];
  }

  function ensureStyles() {
    if (document.getElementById('om-extras-style')) return;
    const s = document.createElement('style');
    s.id = 'om-extras-style';
    s.textContent = `
      /* Shared DropMix Modal Chrome */
      .omx-ov{position:fixed;inset:0;z-index:9640;background:rgba(4,5,10,.9);display:grid;place-items:center;padding:14px;box-sizing:border-box;font-family:var(--o-avenir,system-ui,sans-serif);color:#fff}
      .omx-box{width:min(820px,96vw);max-height:92vh;overflow:hidden;display:flex;flex-direction:column;gap:12px;padding:18px 20px;box-sizing:border-box;
        background:linear-gradient(90deg,#EB0C6D 0%,#FFF100 34%,#50B048 67%,#00BFF3 100%) top/100% 4px no-repeat,radial-gradient(rgba(255,255,255,.055) 1px,transparent 1.4px) 0 0/12px 12px,#0a0a0e;
        border:2px solid rgba(255,255,255,.22);border-radius:16px;box-shadow:0 26px 72px #000}
      .omx-hd{display:flex;align-items:center;justify-content:space-between;gap:10px;flex:none}
      .omx-hd b{font:900 16px/1 inherit;letter-spacing:.16em;text-transform:uppercase}
      .omx-btn{padding:8px 15px;border-radius:999px;border:1.5px solid rgba(255,255,255,.28);background:#17171f;color:#fff;font:800 11px/1 inherit;letter-spacing:.1em;cursor:pointer;white-space:nowrap}
      .omx-btn:active{transform:scale(.95)}
      .omx-btn.pri{background:#fff;color:#08080c;border-color:#fff;font-weight:900}
      .omx-btn.on{background:#fff;color:#08080c;border-color:#fff}
      .omx-body{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:12px}
      .omx-pill{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;background:#17171f;border:1px solid rgba(255,255,255,.2);font:800 10.5px/1 inherit;letter-spacing:.08em}

      /* #20 Screen-Edge Ambient Spectrum Frame */
      #om-edge-frame{position:fixed;inset:0;z-index:8350;pointer-events:none;box-sizing:border-box;display:none;
        border:0 solid transparent;transition:opacity .25s ease}
      #om-edge-frame.on{display:block}
      #om-edge-frame i{position:absolute;display:block;pointer-events:none;will-change:opacity,transform}
      #om-edge-frame .ef-t{left:0;right:0;top:0;height:4px}
      #om-edge-frame .ef-b{left:0;right:0;bottom:0;height:4px}
      #om-edge-frame .ef-l{top:0;bottom:0;left:0;width:4px}
      #om-edge-frame .ef-r{top:0;bottom:0;right:0;width:4px}

      /* #14 Mobile-Exclusive Card Art Parallax Depth (Collection Big Mode ONLY) */
      #dk-zoom .dz-art.px-on{perspective:980px;transform-style:preserve-3d;overflow:visible}
      #dk-zoom .dz-art .dz-px-card{position:relative;width:100%;height:100%;transform-style:preserve-3d;transition:transform .14s ease-out;border-radius:inherit}
      #dk-zoom .dz-art.px-on .dz-px-sheen{position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:3;mix-blend-mode:screen;opacity:.55;
        background:radial-gradient(circle at var(--px-gx,50%) var(--px-gy,50%),rgba(255,255,255,.55) 0%,rgba(0,229,255,.18) 22%,rgba(235,12,109,.12) 44%,transparent 68%)}
      #dk-zoom .dz-art.px-on .dz-px-depth-img{transform:translateZ(26px) scale(1.045)!important;filter:drop-shadow(0 18px 28px rgba(0,0,0,.65))}

      /* 3D Flip "Album Cover Back" Liner Notes inside #dk-zoom */
      #dk-zoom .dz-flip-btn{position:absolute;top:12px;right:12px;padding:6px 12px;border-radius:999px;border:1.5px solid rgba(255,255,255,.42);
        background:rgba(10,10,16,.88);color:#fff;font:900 10.5px/1 inherit;letter-spacing:.12em;cursor:pointer;z-index:8}
      body.fold-tall #dk-zoom .dz-flip-btn{position:fixed;top:18px;right:74px;left:auto;padding:10px 14px;font-size:12px}
      body.fold-tall #dk-zoom.dz-immersive .dz-flip-btn{opacity:0!important;pointer-events:none!important}
      #dk-zoom .dz-art .dz-face-front,#dk-zoom .dz-art .dz-face-back{position:absolute;inset:0;border-radius:inherit;backface-visibility:hidden;-webkit-backface-visibility:hidden;overflow:hidden}
      #dk-zoom .dz-art .dz-face-back{transform:rotateY(180deg);display:flex;flex-direction:column;gap:8px;padding:16px;box-sizing:border-box;overflow-y:auto;
        background:linear-gradient(90deg,#EB0C6D,#FFF100 34%,#50B048 67%,#00BFF3) top/100% 4px no-repeat,radial-gradient(rgba(255,255,255,.06) 1px,transparent 1.4px) 0 0/12px 12px,#0b0b10;color:#fff;text-align:left;pointer-events:auto}
      #dk-zoom .dz-art.flipped .dz-px-card{transform:rotateY(180deg)!important}
      #dk-zoom .dz-art .dz-face-back h4{margin:0;font:900 11px/1 inherit;letter-spacing:.16em;color:#9a9aae;text-transform:uppercase}
      #dk-zoom .dz-art .dz-face-back .lb-ttl{font:900 18px/1.15 inherit;letter-spacing:.04em}
      #dk-zoom .dz-art .dz-face-back .lb-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
      #dk-zoom .dz-art .dz-face-back .lb-cell{background:#15151d;border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:6px 8px}
      #dk-zoom .dz-art .dz-face-back .lb-cell small{display:block;font:800 8.5px/1 inherit;letter-spacing:.12em;color:#8e8ea0}
      #dk-zoom .dz-art .dz-face-back .lb-cell b{display:block;font:800 12px/1.25 inherit;color:#fff;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #dk-zoom .dz-art .dz-face-back .lb-partners{display:grid;grid-template-columns:1fr 1fr;gap:6px}
      #dk-zoom .dz-art .dz-face-back .lb-p{display:flex;align-items:center;gap:7px;padding:5px;border-radius:8px;background:#16161f;border:1px solid rgba(255,255,255,.16);cursor:pointer;min-width:0}
      #dk-zoom .dz-art .dz-face-back .lb-p img{width:34px;height:34px;border-radius:5px;object-fit:cover;flex:none}
      #dk-zoom .dz-art .dz-face-back .lb-p span{font:800 10.5px/1.15 inherit;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}
      #dk-zoom .dz-art .dz-face-back .lb-p small{font:700 9px/1.1 inherit;color:#9a9aae;display:block}

      /* AR Tabletop Card Scanner */
      .ar-stage{position:relative;flex:1;min-height:240px;border-radius:14px;overflow:hidden;background:#050508;border:1.5px solid rgba(255,255,255,.2)}
      .ar-stage video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
      .ar-reticle{position:absolute;left:50%;top:48%;width:min(240px,54vw);aspect-ratio:63/88;transform:translate(-50%,-50%);border-radius:14px;
        box-shadow:0 0 0 2000px rgba(0,0,0,.36);border:2px dashed rgba(255,255,255,.55);pointer-events:none;transition:border-color .2s,box-shadow .2s}
      .ar-reticle.good{border-color:#39FF9E;border-style:solid;box-shadow:0 0 0 2000px rgba(0,0,0,.36),0 0 32px rgba(57,255,158,.75)}
      .ar-reticle.mid{border-color:#00E5FF;border-style:solid;box-shadow:0 0 0 2000px rgba(0,0,0,.36),0 0 28px rgba(0,229,255,.65)}
      .ar-reticle.warn{border-color:#FFB020;border-style:solid;box-shadow:0 0 0 2000px rgba(0,0,0,.36),0 0 28px rgba(255,176,32,.65)}
      .ar-hud{position:absolute;left:12px;right:12px;bottom:12px;display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:12px;background:rgba(8,8,12,.9);border:1.5px solid rgba(255,255,255,.25)}
      .ar-hud img{width:54px;height:54px;border-radius:8px;object-fit:cover;flex:none}
      .ar-list{display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;flex:none}
      .ar-chip{display:flex;align-items:center;gap:7px;padding:6px 10px 6px 6px;border-radius:10px;background:#14141c;border:1.5px solid rgba(255,255,255,.18);cursor:pointer;flex:none;max-width:200px}
      .ar-chip img{width:32px;height:32px;border-radius:5px;object-fit:cover;flex:none}

      /* Spatial 3D Audio Stage */
      .sp-arena{position:relative;width:min(360px,78vw);aspect-ratio:1/1;margin:0 auto;border-radius:50%;
        background:radial-gradient(circle,rgba(255,255,255,.06) 0 1px,transparent 2px),radial-gradient(circle,#171722 0%,#0b0b10 72%);
        border:2px solid rgba(255,255,255,.22);box-shadow:inset 0 0 42px rgba(0,0,0,.7)}
      .sp-ring{position:absolute;inset:18%;border-radius:50%;border:1px dashed rgba(255,255,255,.16);pointer-events:none}
      .sp-head{position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:#fff;color:#08080c;display:grid;place-items:center;font:900 18px/1 inherit;box-shadow:0 0 24px rgba(255,255,255,.4);transition:transform .08s linear}
      .sp-head::after{content:"";position:absolute;top:-10px;left:50%;margin-left:-5px;border:5px solid transparent;border-bottom-color:#FFF100}
      .sp-node{position:absolute;width:54px;height:54px;margin:-27px 0 0 -27px;border-radius:12px;border:2.5px solid var(--sc,#fff);background:#121218;overflow:hidden;cursor:grab;display:grid;place-items:center;box-shadow:0 6px 18px #000}
      .sp-node img{width:100%;height:100%;object-fit:cover;pointer-events:none}
      .sp-node span{font:900 10px/1 inherit;color:var(--sc,#fff)}

      /* Stem Quiz */
      .sq-opts{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      @media (max-width:520px){.sq-opts{grid-template-columns:1fr}}
      .sq-opt{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;border:2px solid rgba(255,255,255,.2);background:#14141c;color:#fff;cursor:pointer;text-align:left}
      .sq-opt:hover{border-color:#fff}
      .sq-opt.ok{border-color:#39FF9E!important;background:#0e281d!important}
      .sq-opt.bad{border-color:#ff5570!important;background:#2b1016!important}
      .sq-opt img{width:46px;height:46px;border-radius:7px;object-fit:cover;flex:none;background:#000}
      .sq-pips{display:flex;gap:6px}
      .sq-pip{flex:1;height:6px;border-radius:99px;background:#22222e;overflow:hidden}
      .sq-pip i{display:block;height:100%;width:0%;background:linear-gradient(90deg,#EB0C6D,#FFF100,#50B048,#00BFF3);transition:width .2s linear}
      .sq-pip.done i{width:100%}

      /* Animated Cassette / Reel-to-Reel Saved Mix Player */
      @keyframes omx-spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
      .cs-shell{position:relative;width:min(540px,92vw);aspect-ratio:16/10;margin:0 auto;border-radius:18px;background:linear-gradient(160deg,#23232c,#0e0e14);border:3px solid rgba(255,255,255,.24);padding:20px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;box-shadow:0 24px 64px #000}
      .cs-label{background:#f4f1ea;color:#111;border-radius:10px;padding:12px 16px;position:relative;overflow:hidden;box-shadow:inset 0 -3px 0 rgba(0,0,0,.15)}
      .cs-stripes{display:flex;height:8px;margin:-12px -16px 10px}
      .cs-stripes i{flex:1}
      .cs-window{position:relative;flex:1;margin:14px 36px;border-radius:12px;background:#07070b;border:2px solid rgba(255,255,255,.2);display:flex;align-items:center;justify-content:space-around;overflow:hidden}
      .cs-spool{width:86px;height:86px;border-radius:50%;border:6px solid #2b221a;background:repeating-conic-gradient(#d8d8e0 0 18deg,#111 18deg 60deg);display:grid;place-items:center;animation:omx-spin var(--sp,3.2s) linear infinite}
      .cs-spool::after{content:"";width:26px;height:26px;border-radius:50%;background:#0a0a0e;border:3px solid #fff}
      .cs-shell.paused .cs-spool,.r2r-reel.paused{animation-play-state:paused}
      .r2r-deck{display:flex;align-items:center;justify-content:center;gap:26px;padding:18px 10px;background:#101016;border:2px solid rgba(255,255,255,.18);border-radius:16px}
      .r2r-reel{width:min(180px,36vw);aspect-ratio:1/1;border-radius:50%;background:radial-gradient(circle,#fff 0 14%,#1b1b22 15% 22%,#c9cdd6 23% 92%,#111 93%);border:4px solid #fff;box-shadow:0 12px 32px #000;position:relative;animation:omx-spin var(--sp,4.2s) linear infinite}
      .r2r-reel i{position:absolute;left:50%;top:50%;width:30%;height:14%;border-radius:99px;background:#121218;transform-origin:left center;margin-top:-7%}
      .r2r-reel i:nth-child(1){transform:rotate(0deg) translateX(48%)}
      .r2r-reel i:nth-child(2){transform:rotate(120deg) translateX(48%)}
      .r2r-reel i:nth-child(3){transform:rotate(240deg) translateX(48%)}
      @media (max-height:540px){
        .omx-box{padding:10px 14px;gap:8px;max-height:96vh}
        .cs-shell{width:min(420px,78vw);padding:12px}
        .cs-spool{width:60px;height:60px}
        .r2r-reel{width:128px}
      }`;
    document.head.appendChild(s);
  }

  // ---- #20 Screen-Edge Ambient Spectrum Frame ----
  let edgeRaf = null;
  function syncAmbientEdge() {
    ensureStyles();
    const on = !!(getSt().ambientEdgeFrame);
    let el = document.getElementById('om-edge-frame');
    if (!on) {
      if (el) el.classList.remove('on');
      if (edgeRaf) { cancelAnimationFrame(edgeRaf); edgeRaf = null; }
      return;
    }
    if (!el) {
      el = document.createElement('div');
      el.id = 'om-edge-frame';
      el.innerHTML = '<i class="ef-t"></i><i class="ef-b"></i><i class="ef-l"></i><i class="ef-r"></i>';
      document.body.appendChild(el);
    }
    el.classList.add('on');
    if (edgeRaf) return;
    const tEl = el.querySelector('.ef-t'), bEl = el.querySelector('.ef-b'), lEl = el.querySelector('.ef-l'), rEl = el.querySelector('.ef-r');
    const loop = () => {
      if (!getSt().ambientEdgeFrame) { el.classList.remove('on'); edgeRaf = null; return; }
      const na = window.__neoAudio || { shown: [0, 0, 0, 0, 0], beatPulse: 0 };
      const shown = na.shown || [0, 0, 0, 0, 0];
      const pads = (getState().pads || []);
      const cols = [0, 1, 2, 3, 4].map(i => {
        const tp = pads[i] && pads[i].top && pads[i].top.type;
        return tp === 'Wild' ? '#FFFFFF' : (TYPE_COL[tp] || SLOT_COL[i]);
      });
      const bass = Math.min(1, (shown[4] || 0) * 1.3 + (na.beatPulse || 0) * 0.45);
      const mid = Math.min(1, ((shown[1] || 0) + (shown[2] || 0) + (shown[3] || 0)) / 2.2);
      const high = Math.min(1, (shown[0] || 0) * 1.3 + (na.beatPulse || 0) * 0.25);
      const gH = `linear-gradient(90deg,${cols.join(',')})`;
      const gV = `linear-gradient(180deg,${cols[0]},${cols[2]},${cols[4]})`;
      const opTop = (0.28 + high * 0.72).toFixed(2);
      const opBot = (0.28 + bass * 0.72).toFixed(2);
      const opSide = (0.24 + mid * 0.76).toFixed(2);
      tEl.style.background = gH; tEl.style.opacity = opTop; tEl.style.boxShadow = `0 0 ${Math.round(8 + high * 18)}px ${cols[0]}`;
      bEl.style.background = gH; bEl.style.opacity = opBot; bEl.style.boxShadow = `0 0 ${Math.round(8 + bass * 20)}px ${cols[4]}`;
      lEl.style.background = gV; lEl.style.opacity = opSide; lEl.style.boxShadow = `0 0 ${Math.round(8 + mid * 16)}px ${cols[1]}`;
      rEl.style.background = gV; rEl.style.opacity = opSide; rEl.style.boxShadow = `0 0 ${Math.round(8 + mid * 16)}px ${cols[3]}`;
      edgeRaf = requestAnimationFrame(loop);
    };
    edgeRaf = requestAnimationFrame(loop);
  }

  // ---- #14 Mobile-Exclusive Card Art Parallax Depth + 3D Flip Liner Notes ----
  let activeOrientCleanup = null;
  function attachZoomFeatures(z, artEl, imgEl, card, deckObj, allCards, onPickPartner) {
    ensureStyles();
    if (activeOrientCleanup) { try { activeOrientCleanup(); } catch {} activeOrientCleanup = null; }
    const st = getSt();
    const isMobile = !st.isDesktop;
    const parallaxEnabled = isMobile && (st.cardParallax !== false);

    // Wrap img + sheen + back face inside a 3D flip container
    if (!artEl.querySelector('.dz-px-card')) {
      const wrap = document.createElement('div');
      wrap.className = 'dz-px-card';
      const front = document.createElement('div');
      front.className = 'dz-face-front';
      if (imgEl && imgEl.parentElement === artEl) front.appendChild(imgEl);
      const sheen = document.createElement('div');
      sheen.className = 'dz-px-sheen';
      front.appendChild(sheen);
      // Move play badge inside front face so it flips cleanly
      const playBadge = artEl.querySelector('.dz-play');
      if (playBadge) front.appendChild(playBadge);

      const back = document.createElement('div');
      back.className = 'dz-face-back';
      back.innerHTML = buildLinerNotesHtml(card, deckObj, allCards);
      wrap.appendChild(front);
      wrap.appendChild(back);
      artEl.insertBefore(wrap, artEl.firstChild);

      back.onclick = ev => {
        const p = ev.target.closest('[data-lbidx]');
        if (p && typeof onPickPartner === 'function') {
          ev.stopPropagation();
          onPickPartner(Number(p.dataset.lbidx));
        }
      };
    }

    // Add ↻ BACK flip button
    if (!z.querySelector('#dz-flip-btn')) {
      const fb = document.createElement('button');
      fb.id = 'dz-flip-btn';
      fb.className = 'dz-flip-btn';
      fb.type = 'button';
      fb.textContent = '↻ BACK';
      fb.onclick = ev => {
        ev.stopPropagation();
        const fl = artEl.classList.toggle('flipped');
        fb.textContent = fl ? '↺ FRONT' : '↻ BACK';
        if (fl) {
          const cntEl = artEl.querySelector('#lb-play-cnt');
          if (cntEl) cntEl.textContent = String((getPlayCounts()[card.cid] || 0));
        }
      };
      (z.querySelector('.dz-wrap') || z).appendChild(fb);
    }

    // Apply #14 Parallax strictly on mobile when setting is ON (both folded & unfolded!)
    artEl.classList.toggle('px-on', parallaxEnabled);
    if (imgEl) imgEl.classList.toggle('dz-px-depth-img', parallaxEnabled);
    if (!parallaxEnabled) return;

    const pxCard = artEl.querySelector('.dz-px-card');
    let rx = 0, ry = 0, gx = 50, gy = 50, raf = 0;
    const paint = () => {
      raf = 0;
      if (!pxCard || artEl.classList.contains('flipped')) return;
      pxCard.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
      artEl.style.setProperty('--px-gx', gx.toFixed(1) + '%');
      artEl.style.setProperty('--px-gy', gy.toFixed(1) + '%');
    };
    const queue = (nrx, nry, ngx, ngy) => {
      rx = Math.max(-14, Math.min(14, nrx));
      ry = Math.max(-14, Math.min(14, nry));
      gx = Math.max(0, Math.min(100, ngx));
      gy = Math.max(0, Math.min(100, ngy));
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const onOrient = ev => {
      if (ev.beta == null || ev.gamma == null) return;
      const g = Math.max(-28, Math.min(28, ev.gamma));
      const b = Math.max(-28, Math.min(28, ev.beta - 38));
      queue(-b * 0.42, g * 0.48, 50 + g * 1.4, 50 + b * 1.4);
    };
    const onMove = ev => {
      const r = artEl.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const nx = (ev.clientX - r.left) / r.width;
      const ny = (ev.clientY - r.top) / r.height;
      queue((0.5 - ny) * 18, (nx - 0.5) * 18, nx * 100, ny * 100);
    };
    window.addEventListener('deviceorientation', onOrient, true);
    artEl.addEventListener('pointermove', onMove, { passive: true });
    activeOrientCleanup = () => {
      window.removeEventListener('deviceorientation', onOrient, true);
      artEl.removeEventListener('pointermove', onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }

  function buildLinerNotesHtml(c, deckObj, allCards) {
    const cam = camelotOf(c.key, c.mode);
    const kTxt = c.key && c.key !== 'None' ? `${KEY_DISP[c.key] || c.key} ${(c.mode || '').toUpperCase()}`.trim() : 'UNPITCHED';
    const plays = getPlayCounts()[c.cid] || 0;
    const partners = (allCards || []).map((x, idx) => ({ x, idx, sc: x.cid === c.cid ? -1 : compatScore(x, [c]).score }))
      .filter(p => p.sc >= 0)
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 4);
    const dkName = (deckObj && deckObj.name) || c.deck || 'DropMix';
    return `<h4>LINER NOTES · ${(c.type || '').toUpperCase()}</h4>
      <div class="lb-ttl">${esc(c.name)}</div>
      <div style="font:700 12px/1.2 inherit;color:#b4b4c4;margin-top:-4px">${esc(c.artist)}</div>
      <div class="lb-grid">
        <div class="lb-cell"><small>BPM / KEY</small><b>${c.bpm ? Math.round(c.bpm) : '—'} · ${esc(kTxt)}</b></div>
        <div class="lb-cell"><small>CAMELOT WHEEL</small><b>${cam ? cam.label : 'ANY KEY'}</b></div>
        <div class="lb-cell"><small>PACK</small><b>${esc(dkName)}</b></div>
        <div class="lb-cell"><small>YOUR PLAYS</small><b id="lb-play-cnt">${plays}</b></div>
        <div class="lb-cell"><small>YEAR</small><b>${esc(c.year || '—')}</b></div>
        <div class="lb-cell"><small>ILLUSTRATOR</small><b>${esc(c.illustrator || 'DropMix Artist')}</b></div>
      </div>
      ${partners.length ? `<h4>BEST MATCHING PARTNERS IN PACK</h4><div class="lb-partners">${partners.map(({ x, idx, sc }) => `<div class="lb-p" data-lbidx="${idx}"><img src="/art/${encodeURIComponent(x.image || '')}" alt=""><div style="min-width:0"><span>${esc(x.name)}</span><small>${sc}% MATCH · ${Math.round(x.bpm || 120)} BPM</small></div></div>`).join('')}</div>` : ''}`;
  }

  // ---- AR Tabletop Card Scanner (Camera Overlay) ----
  async function openArScanner() {
    ensureStyles();
    document.getElementById('om-ar-layer')?.remove();
    const cards = await loadCatalog();
    const el = document.createElement('div');
    el.id = 'om-ar-layer';
    el.className = 'omx-ov';
    let stream = null, prevAud = null, picked = null, q = '';
    const close = () => {
      if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
      if (prevAud) { try { prevAud.pause(); } catch {} prevAud = null; }
      el.remove();
    };
    const getBoardRef = () => ((getState().pads || []).map(p => p && p.top).filter(Boolean));
    el.innerHTML = `<div class="omx-box" style="width:min(760px,96vw);height:min(88vh,680px)">
      <div class="omx-hd"><b>AR CARD SCANNER</b><span class="omx-pill" id="ar-board-info">LIVE BOARD COMPARE</span><button class="omx-btn pri" id="ar-x">CLOSE</button></div>
      <div class="ar-stage">
        <video id="ar-vid" autoplay playsinline muted></video>
        <div class="ar-reticle" id="ar-ret"></div>
        <div class="ar-hud" id="ar-hud"><div style="flex:1;font:700 12px/1.35 inherit;color:#d6d6e0">Line up a physical card in the frame — place it on your board or tap a card below to float its live BPM, Key &amp; harmonic match HUD!</div></div>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <input id="ar-q" type="search" placeholder="Instant search card name, artist, or pack…" style="flex:1;padding:9px 12px;border-radius:999px;border:1.5px solid rgba(255,255,255,.24);background:#121218;color:#fff;font:700 12px/1 inherit;outline:none">
        <button class="omx-btn" id="ar-play-last">USE ON BOARD</button>
      </div>
      <div class="ar-list" id="ar-list"></div>
    </div>`;
    document.body.appendChild(el);
    el.querySelector('#ar-x').onclick = close;
    el.onclick = ev => { if (ev.target === el) close(); };

    const vid = el.querySelector('#ar-vid');
    const ret = el.querySelector('#ar-ret');
    const hud = el.querySelector('#ar-hud');
    const listEl = el.querySelector('#ar-list');
    const infoEl = el.querySelector('#ar-board-info');

    const showCardHud = c => {
      picked = c;
      const refs = getBoardRef();
      infoEl.textContent = refs.length ? `${refs.length} ON BOARD` : 'BOARD EMPTY';
      const cm = compatScore(c, refs);
      ret.className = 'ar-reticle ' + cm.tier;
      const col = cm.tier === 'good' ? '#39FF9E' : cm.tier === 'mid' ? '#00E5FF' : '#FFB020';
      const kTxt = c.key && c.key !== 'None' ? `${KEY_DISP[c.key] || c.key} ${c.mode || ''}`.trim() : 'UNPITCHED';
      hud.innerHTML = `<img src="/art/${encodeURIComponent(c.image || '')}" alt="">
        <div style="flex:1;min-width:0">
          <div style="font:900 14px/1.15 inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.name)}</div>
          <div style="font:700 11px/1.2 inherit;color:#b4b4c4">${esc(c.artist)} · ${Math.round(c.bpm || 120)} BPM · ${esc(kTxt)}${cm.cam ? ` (${cm.cam.label})` : ''}</div>
          <div style="font:900 10.5px/1.3 inherit;color:${col};letter-spacing:.08em;margin-top:2px">${cm.score}% · ${esc(cm.label)}</div>
        </div>
        <button class="omx-btn pri" id="ar-prev">▶ PREVIEW</button>`;
      hud.querySelector('#ar-prev').onclick = () => {
        if (prevAud) { try { prevAud.pause(); } catch {} prevAud = null; }
        prevAud = new Audio('/api/cards/preview?cid=' + encodeURIComponent(c.cid));
        prevAud.loop = true;
        prevAud.play().catch(() => {});
        toast(`PREVIEW: ${c.name.toUpperCase()}`);
      };
    };

    const drawList = () => {
      const ql = q.trim().toLowerCase();
      const hits = cards.filter(c => !ql || (c.name || '').toLowerCase().includes(ql) || (c.artist || '').toLowerCase().includes(ql) || (c.deck || '').toLowerCase().includes(ql)).slice(0, 24);
      listEl.innerHTML = hits.map(c => `<div class="ar-chip" data-arcid="${esc(c.cid)}"><img src="/art/${encodeURIComponent(c.image || '')}" alt=""><div style="min-width:0"><div style="font:800 11px/1.1 inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.name)}</div><div style="font:600 9.5px/1.1 inherit;color:#9a9aae">${Math.round(c.bpm || 120)} BPM · ${esc(c.type)}</div></div></div>`).join('');
    };
    listEl.onclick = ev => {
      const ch = ev.target.closest('[data-arcid]'); if (!ch) return;
      const hit = cards.find(x => x.cid === ch.dataset.arcid);
      if (hit) showCardHud(hit);
    };
    el.querySelector('#ar-q').oninput = ev => { q = ev.target.value; drawList(); };
    el.querySelector('#ar-play-last').onclick = () => {
      const onB = getBoardRef();
      if (onB.length) showCardHud(onB[onB.length - 1]);
      else toast('NO CARD ON BOARD YET');
    };
    drawList();

    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        vid.srcObject = stream;
      } else {
        hud.innerHTML += '';
      }
    } catch {
      const msg = document.createElement('div');
      msg.style.cssText = 'position:absolute;top:10px;left:10px;padding:6px 10px;border-radius:99px;background:rgba(0,0,0,.78);font:800 10px/1 inherit;color:#FFD166;letter-spacing:.08em';
      msg.textContent = 'CAMERA UNAVAILABLE — SEARCH OR TAP BOARD CARD';
      el.querySelector('.ar-stage').appendChild(msg);
    }
  }

  // ---- Spatial 3D Head-Tracked Audio Stage ----
  const SPATIAL_PRESETS = {
    studio: [[-0.8, -0.55], [-0.45, -0.85], [0, -0.95], [0.45, -0.85], [0.8, -0.55]],
    surround: [[0, -0.9], [-0.9, -0.25], [0.9, -0.25], [-0.55, 0.78], [0.55, 0.78]],
    wide: [[-0.95, 0], [-0.65, -0.5], [0, -0.95], [0.65, -0.5], [0.95, 0]],
    club: [[-0.5, -0.9], [-0.25, -0.95], [0, -0.95], [0.25, -0.95], [0.5, -0.9]],
  };
  let spatialPos = SPATIAL_PRESETS.surround.map(p => [...p]);
  try { const sp = JSON.parse(localStorage.getItem('om-spatial-pos') || 'null'); if (Array.isArray(sp) && sp.length === 5) spatialPos = sp; } catch {}

  function openSpatialStage() {
    ensureStyles();
    document.getElementById('om-sp-layer')?.remove();
    const el = document.createElement('div');
    el.id = 'om-sp-layer';
    el.className = 'omx-ov';
    let yaw = 0, ctx3d = null, activePanner = null, prevSrc = null;
    const onOrient = ev => {
      if (ev.alpha != null) {
        yaw = ev.alpha;
        const hd = el.querySelector('#sp-head');
        if (hd) hd.style.transform = `rotate(${(-yaw).toFixed(1)}deg)`;
      }
    };
    const close = () => {
      window.removeEventListener('deviceorientation', onOrient, true);
      if (prevSrc) { try { prevSrc.stop(); } catch {} prevSrc = null; }
      if (ctx3d) { try { ctx3d.close(); } catch {} ctx3d = null; }
      el.remove();
    };
    const st = getSt();
    const pads = (getState().pads || []);
    el.innerHTML = `<div class="omx-box" style="width:min(600px,95vw)">
      <div class="omx-hd"><b>SPATIAL 3D AUDIO STAGE</b><button class="omx-btn pri" id="sp-x">DONE</button></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
        <button class="omx-btn${st.spatialAudio ? ' on' : ''}" id="sp-tog">${st.spatialAudio ? 'SPATIAL 3D: ON' : 'SPATIAL 3D: OFF'}</button>
        <button class="omx-btn" data-sppre="surround">SURROUND 360°</button>
        <button class="omx-btn" data-sppre="studio">STUDIO ARC</button>
        <button class="omx-btn" data-sppre="wide">WIDE STAGE</button>
      </div>
      <div class="sp-arena" id="sp-arena"><div class="sp-ring"></div><div class="sp-head" id="sp-head">🎧</div>${[0, 1, 2, 3, 4].map(i => {
        const c = pads[i] && pads[i].top;
        return `<div class="sp-node" data-spn="${i}" style="--sc:${SLOT_COL[i]}">${c && c.image ? `<img src="/art/${encodeURIComponent(c.image)}" alt="">` : `<span>S${i + 1}</span>`}</div>`;
      }).join('')}</div>
      <div style="text-align:center;font:700 11.5px/1.4 inherit;color:#b4b4c4">Drag any slot around your head to place it in 3D space. Tap a slot to audition it with real Web Audio HRTF binaural panning!</div>
    </div>`;
    document.body.appendChild(el);
    window.addEventListener('deviceorientation', onOrient, true);
    el.querySelector('#sp-x').onclick = close;
    el.onclick = ev => { if (ev.target === el) close(); };

    const arena = el.querySelector('#sp-arena');
    const placeNodes = () => {
      for (let i = 0; i < 5; i++) {
        const n = arena.querySelector(`[data-spn="${i}"]`);
        if (!n) continue;
        n.style.left = (50 + spatialPos[i][0] * 40).toFixed(1) + '%';
        n.style.top = (50 + spatialPos[i][1] * 40).toFixed(1) + '%';
      }
      try { localStorage.setItem('om-spatial-pos', JSON.stringify(spatialPos)); } catch {}
    };
    placeNodes();

    const auditionSlot = async i => {
      const c = pads[i] && pads[i].top;
      if (!c) { toast(`SLOT ${i + 1} EMPTY`); return; }
      try {
        if (!ctx3d) ctx3d = new (window.AudioContext || window.webkitAudioContext)();
        if (prevSrc) { try { prevSrc.stop(); } catch {} prevSrc = null; }
        const ab = await fetch('/api/cards/preview?cid=' + encodeURIComponent(c.cid)).then(r => r.arrayBuffer());
        const buf = await ctx3d.decodeAudioData(ab);
        const src = ctx3d.createBufferSource();
        src.buffer = buf;
        const pan = ctx3d.createPanner();
        pan.panningModel = 'HRTF';
        pan.positionX.value = spatialPos[i][0] * 3.5;
        pan.positionZ.value = spatialPos[i][1] * 3.5;
        src.connect(pan);
        pan.connect(ctx3d.destination);
        src.start();
        prevSrc = src; activePanner = pan;
        toast(`3D AUDITION: SLOT ${i + 1} · ${c.name.toUpperCase()}`);
      } catch { toast('Could not audition slot'); }
    };

    let dragIdx = -1, moved = false;
    arena.onpointerdown = ev => {
      const n = ev.target.closest('[data-spn]'); if (!n) return;
      dragIdx = Number(n.dataset.spn); moved = false;
      try { arena.setPointerCapture(ev.pointerId); } catch {}
    };
    arena.onpointermove = ev => {
      if (dragIdx < 0) return;
      moved = true;
      const r = arena.getBoundingClientRect();
      let nx = ((ev.clientX - r.left) / r.width - 0.5) / 0.4;
      let ny = ((ev.clientY - r.top) / r.height - 0.5) / 0.4;
      const len = Math.hypot(nx, ny);
      if (len > 1) { nx /= len; ny /= len; }
      spatialPos[dragIdx] = [nx, ny];
      placeNodes();
      if (activePanner) { activePanner.positionX.value = nx * 3.5; activePanner.positionZ.value = ny * 3.5; }
    };
    arena.onpointerup = () => {
      if (dragIdx >= 0 && !moved) auditionSlot(dragIdx);
      dragIdx = -1;
    };
    el.querySelectorAll('[data-sppre]').forEach(btn => {
      btn.onclick = () => {
        spatialPos = SPATIAL_PRESETS[btn.dataset.sppre].map(p => [...p]);
        placeNodes();
        toast(`3D PRESET: ${btn.textContent}`);
      };
    });
    el.querySelector('#sp-tog').onclick = () => {
      const next = !getSt().spatialAudio;
      if (window.OMPost) window.OMPost('/api/settings', { spatialAudio: next }).then(r => r.json()).then(d => {
        if (getSt()) Object.assign(getSt(), d);
        const tb = el.querySelector('#sp-tog');
        tb.classList.toggle('on', next);
        tb.textContent = next ? 'SPATIAL 3D: ON' : 'SPATIAL 3D: OFF';
        toast(`SPATIAL 3D AUDIO: ${next ? 'ON' : 'OFF'}`);
      });
    };
  }

  // ---- "Reverse-Engineer This Song" Stem Quiz ----
  async function openStemQuiz() {
    ensureStyles();
    document.getElementById('om-sq-layer')?.remove();
    const all = (await loadCatalog()).filter(c => c.type === 'Wild' && !c.isCustom);
    const pool = all.length >= 4 ? all : (await loadCatalog()).filter(c => c.type !== 'Fx');
    if (pool.length < 4) { toast('Need at least 4 cards to play Stem Quiz'); return; }

    const el = document.createElement('div');
    el.id = 'om-sq-layer';
    el.className = 'omx-ov';
    let score = 0, streak = 0, round = 0, stageIdx = 0, answer = null, choices = [], aud = null, timer = null, locked = false;
    const STEM_ORDER = ['bass', 'beat', 'loop', 'lead'];
    const stopAudio = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (aud) { try { aud.pause(); aud.src = ''; } catch {} aud = null; }
    };
    const close = () => { stopAudio(); el.remove(); };
    const playStem = () => {
      stopAudio();
      if (!answer) return;
      const part = answer.type === 'Wild' ? STEM_ORDER[Math.min(stageIdx, 3)] : null;
      const url = '/api/cards/preview?cid=' + encodeURIComponent(answer.cid) + (part ? '&part=' + part : '');
      aud = new Audio(url);
      aud.loop = true;
      aud.play().catch(() => {});
      draw();
      if (!locked && answer.type === 'Wild' && stageIdx < 3) {
        timer = setTimeout(() => { stageIdx++; playStem(); }, 5000);
      }
    };
    const nextRound = () => {
      locked = false; stageIdx = 0; round++;
      answer = pool[Math.floor(Math.random() * pool.length)];
      const others = pool.filter(x => x.cid !== answer.cid && x.name !== answer.name);
      choices = [answer];
      while (choices.length < 4 && others.length) {
        const i = Math.floor(Math.random() * others.length);
        choices.push(others.splice(i, 1)[0]);
      }
      choices.sort(() => Math.random() - 0.5);
      playStem();
    };
    const draw = (pickedCid = null) => {
      const partName = answer && answer.type === 'Wild' ? STEM_ORDER[Math.min(stageIdx, 3)].toUpperCase() : 'ISOLATED STEM';
      const pts = Math.max(25, 100 - stageIdx * 25);
      el.innerHTML = `<div class="omx-box" style="width:min(680px,95vw)">
        <div class="omx-hd"><b>STEM QUIZ</b><div style="display:flex;gap:8px;align-items:center"><span class="omx-pill">SCORE ${score}</span><span class="omx-pill">STREAK ${streak}</span><button class="omx-btn pri" id="sq-x">CLOSE</button></div></div>
        <div class="sq-pips">${STEM_ORDER.map((s, i) => `<div class="sq-pip${i <= stageIdx || locked ? ' done' : ''}"><i></i></div>`).join('')}</div>
        <div style="text-align:center;padding:8px 0">
          <div style="font:900 12px/1 inherit;letter-spacing:.16em;color:#b4b4c4">ROUND ${round} · NOW PLAYING: <span style="color:#fff">${partName}</span>${!locked ? ` · WORTH +${pts} PTS` : ''}</div>
          <div style="font:900 22px/1.25 inherit;margin-top:6px">${locked ? esc(answer.name) : 'WHOSE SONG IS THIS?'}</div>
          ${locked ? `<div style="font:700 13px/1.2 inherit;color:#b4b4c4">${esc(answer.artist)} · ${Math.round(answer.bpm || 120)} BPM</div>` : ''}
        </div>
        <div class="sq-opts">${choices.map(c => {
          const cls = !locked ? '' : (c.cid === answer.cid ? ' ok' : (c.cid === pickedCid ? ' bad' : ''));
          return `<button type="button" class="sq-opt${cls}" data-sqcid="${esc(c.cid)}">
            ${locked ? `<img src="/art/${encodeURIComponent(c.image || '')}" alt="">` : `<div style="width:46px;height:46px;border-radius:7px;background:#1c1c28;display:grid;place-items:center;font:900 20px/1 inherit;color:#8e8ea0;flex:none">?</div>`}
            <div style="min-width:0"><div style="font:800 13px/1.2 inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.name)}</div><div style="font:600 11px/1.2 inherit;color:#9a9aae;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.artist)}</div></div>
          </button>`;
        }).join('')}</div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          ${!locked && answer.type === 'Wild' && stageIdx < 3 ? `<button class="omx-btn" id="sq-reveal">+ ADD NEXT STEM (-25)</button>` : ''}
          <button class="omx-btn" id="sq-replay">↻ REPLAY</button>
          <button class="omx-btn pri" id="sq-next">${locked ? 'NEXT SONG ▶' : 'SKIP'}</button>
        </div>
      </div>`;
      el.querySelector('#sq-x').onclick = close;
      el.onclick = ev => { if (ev.target === el) close(); };
      el.querySelector('#sq-replay').onclick = playStem;
      el.querySelector('#sq-next').onclick = nextRound;
      const rev = el.querySelector('#sq-reveal');
      if (rev) rev.onclick = () => { stageIdx++; playStem(); };
      el.querySelectorAll('[data-sqcid]').forEach(btn => {
        btn.onclick = () => {
          if (locked) return;
          locked = true;
          stopAudio();
          const win = btn.dataset.sqcid === answer.cid;
          if (win) { score += pts; streak++; toast(`CORRECT! +${pts} PTS`); }
          else { streak = 0; toast(`IT WAS ${answer.name.toUpperCase()}`); }
          draw(btn.dataset.sqcid);
        };
      });
    };
    document.body.appendChild(el);
    nextRound();
  }

  // ---- Animated Cassette / Reel-to-Reel Saved Mix Player ----
  function openCassettePlayer(mixObj, pads) {
    ensureStyles();
    document.getElementById('om-cs-layer')?.remove();
    const x = mixObj || {};
    const list = (pads || []).slice(0, 10);
    let skin = 'cassette'; // 'cassette' | 'reel'
    const el = document.createElement('div');
    el.id = 'om-cs-layer';
    el.className = 'omx-ov';
    const close = () => el.remove();
    const draw = () => {
      const st = getState();
      const bpm = Math.round((st.mix && st.mix.tempo) || x.tempo || 120);
      const keyLbl = (st.mix && st.mix.key) ? `${st.mix.key} ${st.mix.minor ? 'MIN' : 'MAJ'}` : (x.key || 'FREE');
      const paused = !!st.paused;
      const spinSec = Math.max(1.2, Math.min(6.0, 360 / Math.max(60, bpm))).toFixed(2) + 's';
      const stripeCols = list.length ? list.map((p, i) => {
        const tp = p && p.top && p.top.type;
        return tp === 'Wild' ? '#fff' : (TYPE_COL[tp] || SLOT_COL[i % 5]);
      }) : SLOT_COL;
      el.innerHTML = `<div class="omx-box" style="width:min(640px,95vw)">
        <div class="omx-hd"><b>${skin === 'cassette' ? 'CASSETTE DECK' : 'REEL-TO-REEL DECK'}</b>
          <div style="display:flex;gap:6px">
            <button class="omx-btn${skin === 'cassette' ? ' on' : ''}" data-sk="cassette">CASSETTE</button>
            <button class="omx-btn${skin === 'reel' ? ' on' : ''}" data-sk="reel">REEL</button>
            <button class="omx-btn pri" id="cs-x">CLOSE</button>
          </div>
        </div>
        ${skin === 'cassette' ? `<div class="cs-shell${paused ? ' paused' : ''}" style="--sp:${spinSec}">
          <div class="cs-label">
            <div class="cs-stripes">${stripeCols.map(c => `<i style="background:${c}"></i>`).join('')}</div>
            <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px">
              <b style="font:900 18px/1.1 inherit;letter-spacing:.04em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc((x.name || 'SAVED MIX').toUpperCase())}</b>
              <span style="font:900 11px/1 monospace;white-space:nowrap">${bpm} BPM · ${esc(keyLbl)}</span>
            </div>
            <div style="font:700 10px/1.3 inherit;color:#444;margin-top:4px">${list.filter(p => p && p.top).length} TRACKS · OPENMIX ${list.length > 5 ? '10-SLOT ' : ''}HIGH-BIAS TYPE II</div>
          </div>
          <div class="cs-window"><div class="cs-spool"></div><div class="cs-spool" style="animation-duration:calc(var(--sp) * 1.15)"></div></div>
          <div style="text-align:center;font:800 10px/1 inherit;letter-spacing:.18em;color:#8e8e9e">OPENMIX STEREO CASSETTE · ${paused ? 'PAUSED' : 'PLAYING'}</div>
        </div>` : `<div class="r2r-deck" style="--sp:${spinSec}">
          <div class="r2r-reel${paused ? ' paused' : ''}"><i></i><i></i><i></i></div>
          <div style="text-align:center;min-width:110px">
            <div style="font:900 14px/1.2 inherit">${esc((x.name || 'SAVED MIX').toUpperCase())}</div>
            <div style="font:800 11px/1.4 monospace;color:#b4b4c4;margin-top:4px">${bpm} BPM<br>${esc(keyLbl)}</div>
            <div style="display:flex;gap:3px;justify-content:center;margin-top:8px">${stripeCols.map(c => `<i style="width:10px;height:18px;border-radius:2px;background:${c}"></i>`).join('')}</div>
          </div>
          <div class="r2r-reel${paused ? ' paused' : ''}" style="animation-duration:calc(var(--sp) * 1.08)"><i></i><i></i><i></i></div>
        </div>`}
        <div style="display:flex;gap:8px;justify-content:center">
          <button class="omx-btn pri" id="cs-pp">${paused ? '▶ PLAY' : '⏸ PAUSE'}</button>
          <button class="omx-btn" id="cs-dm">DROPMIX BUTTON</button>
        </div>
      </div>`;
      el.querySelector('#cs-x').onclick = close;
      el.onclick = ev => { if (ev.target === el) close(); };
      el.querySelectorAll('[data-sk]').forEach(b => { b.onclick = () => { skin = b.dataset.sk; draw(); }; });
      el.querySelector('#cs-pp').onclick = () => {
        if (window.OMPost) window.OMPost('/api/pause', { on: !getState().paused }).then(() => setTimeout(draw, 140));
      };
      el.querySelector('#cs-dm').onclick = () => { if (window.OMPost) window.OMPost('/api/button', {}); };
    };
    document.body.appendChild(el);
    draw();
  }

  window.OMExtras = {
    syncAmbientEdge,
    attachZoomFeatures,
    bumpPlayCount,
    openArScanner,
    openSpatialStage,
    openStemQuiz,
    openCassettePlayer,
  };
  // Boot ambient edge check once settings load
  setTimeout(syncAmbientEdge, 900);
})();
