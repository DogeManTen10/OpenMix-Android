// OpenMix PC-ONLY — In-App Custom Song-to-Card Studio
// Drop any MP3/WAV/OGG/FLAC -> Interactive Waveform + Auto-BPM & Key Detector + 4/8/16-Bar Loop Cutter + Art Auto-Fetch -> Live Playable DropMix Card!
(() => {
  const TYPE_COL = { Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Wild: '#FFFFFF' };
  const KEYS = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'];
  const KEY_DISP = { C: 'C', Cs: 'C#', D: 'D', Ds: 'Eb', E: 'E', F: 'F', Fs: 'F#', G: 'G', Gs: 'Ab', A: 'A', As: 'Bb', B: 'B' };
  const INSTRUMENTS = ['vocal', 'guitar', 'synth', 'drums', 'horns', 'strings', 'sampler'];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const postJson = (u, b) => window.OMPost ? window.OMPost(u, b) : fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) });

  let el = null;
  let audioCtx = null, decodedBuf = null, peaks = null;
  let previewSrc = null, previewPlaying = false, previewStartedAt = 0, playheadRaf = 0;
  let bpm = 120, numBars = 8, startSec = 0;
  let artBase64 = '', artUrl = '', rawArtSrc = '';
  let tapTimes = [];
  let myCards = [];

  function ensureStyle() {
    if (document.getElementById('om-cs-style')) return;
    const s = document.createElement('style');
    s.id = 'om-cs-style';
    s.textContent = `
      #om-cstudio{position:fixed;inset:0;z-index:9520;background:radial-gradient(ellipse at 50% 25%,#141a2e 0%,#06080f 75%);
        color:#fff;font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);
        display:flex;flex-direction:column;overflow:hidden;user-select:none;animation:cs-in .22s ease both}
      @keyframes cs-in{from{opacity:0;transform:scale(1.02)}to{opacity:1;transform:scale(1)}}
      #om-cstudio .cs-top{display:flex;align-items:center;gap:12px;padding:12px 20px;background:rgba(8,10,18,.92);
        border-bottom:1px solid rgba(255,255,255,.14);flex:none}
      #om-cstudio .cs-ttl{font:900 17px/1 inherit;letter-spacing:.16em;color:#00E5FF}
      #om-cstudio .cs-sub{font:700 11px/1 inherit;letter-spacing:.12em;color:#8e9ab8;text-transform:uppercase}
      #om-cstudio .cs-close{margin-left:auto;padding:8px 16px;border-radius:999px;border:1.5px solid rgba(255,255,255,.28);
        background:#161a2a;color:#fff;font:900 11px/1 inherit;letter-spacing:.12em;cursor:pointer}

      #om-cstudio .cs-body{flex:1;min-height:0;overflow:auto;padding:18px 22px 26px;
        display:grid;grid-template-columns:minmax(0,1.45fr) minmax(300px,1fr);gap:20px;align-items:start}
      @media (max-width:960px){#om-cstudio .cs-body{grid-template-columns:1fr}}
      @media (max-height:740px){
        #om-cstudio .cs-top{padding:8px 14px}
        #om-cstudio .cs-body{padding:10px 14px 16px;gap:12px}
        #om-cstudio .cs-box{padding:11px 13px;gap:8px}
        #om-cstudio .cs-wf-wrap{height:112px}
        #om-cstudio .cs-drop{padding:11px}
        #om-cstudio .cs-card-prev{width:104px;height:136px}
      }

      #om-cstudio .cs-box{background:rgba(12,15,26,.88);border:1.5px solid rgba(255,255,255,.14);border-radius:18px;
        padding:16px 18px;display:flex;flex-direction:column;gap:12px}
      #om-cstudio .cs-h{font:900 12px/1 inherit;letter-spacing:.16em;color:#9eb0d8;text-transform:uppercase;display:flex;align-items:center;justify-content:space-between}

      /* Dropzone + Waveform */
      #om-cstudio .cs-drop{border:2px dashed rgba(0,229,255,.45);border-radius:14px;padding:18px;text-align:center;
        background:rgba(0,229,255,.06);cursor:pointer;transition:background .16s,border-color .16s}
      #om-cstudio .cs-drop.drag,#om-cstudio .cs-drop:hover{background:rgba(0,229,255,.14);border-color:#00E5FF}
      #om-cstudio .cs-wf-wrap{position:relative;width:100%;height:150px;border-radius:12px;overflow:hidden;
        background:#06080f;border:1.5px solid rgba(255,255,255,.16);cursor:ew-resize}
      #om-cstudio .cs-wf-wrap canvas{width:100%;height:100%;display:block}

      #om-cstudio .cs-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      #om-cstudio .cs-btn{padding:9px 14px;border-radius:999px;border:1.5px solid rgba(255,255,255,.24);
        background:#161b2c;color:#fff;font:900 11px/1 inherit;letter-spacing:.11em;cursor:pointer;white-space:nowrap}
      #om-cstudio .cs-btn:active{transform:scale(.95)}
      #om-cstudio .cs-btn.pri{border-color:#39FF9E;background:rgba(57,255,158,.14);color:#39FF9E}
      #om-cstudio .cs-btn.cy{border-color:#00E5FF;background:rgba(0,229,255,.12);color:#00E5FF}
      #om-cstudio .cs-btn.on{background:#00E5FF;color:#05080f;border-color:#00E5FF}
      #om-cstudio .cs-btn.big{width:100%;padding:13px 18px;font-size:13px;background:linear-gradient(120deg,#00E5FF,#39FF9E);
        color:#05080f;border:0;box-shadow:0 8px 26px rgba(0,229,255,.32)}

      #om-cstudio .cs-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      #om-cstudio .cs-fld{display:flex;flex-direction:column;gap:4px}
      #om-cstudio .cs-fld label{font:800 10px/1 inherit;letter-spacing:.14em;color:#8e9ab8;text-transform:uppercase}
      #om-cstudio .cs-in,#om-cstudio .cs-sel{padding:9px 12px;border-radius:10px;border:1.5px solid rgba(255,255,255,.2);
        background:#070912;color:#fff;font:700 13px/1.2 inherit;outline:none;box-sizing:border-box;width:100%}
      #om-cstudio .cs-in:focus,#om-cstudio .cs-sel:focus{border-color:#00E5FF}

      /* Live Card Preview + Art Picker */
      #om-cstudio .cs-prev-wrap{display:flex;align-items:center;gap:14px}
      #om-cstudio .cs-card-prev{width:128px;height:164px;border-radius:12px;background:#0a0b12;
        border:3px solid var(--pc,#FFF100);box-shadow:0 12px 32px rgba(0,0,0,.75),0 0 24px -8px var(--pc,#FFF100);
        overflow:hidden;display:flex;flex-direction:column;flex:none}
      #om-cstudio .cs-card-prev .img{flex:1;background:#111422;position:relative;overflow:hidden}
      #om-cstudio .cs-card-prev .img img{width:100%;height:100%;object-fit:cover;display:block}
      #om-cstudio .cs-card-prev .cap{padding:6px 8px;background:#07080e}
      #om-cstudio .cs-card-prev .cn{font:900 10.5px/1.15 inherit;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-cstudio .cs-card-prev .ca{font:700 9px/1.15 inherit;color:#9ea8c8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

      #om-cstudio .cs-art-res{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}
      #om-cstudio .cs-art-hit{aspect-ratio:1/1;border-radius:8px;overflow:hidden;border:2px solid transparent;cursor:pointer;background:#000}
      #om-cstudio .cs-art-hit:hover,#om-cstudio .cs-art-hit.sel{border-color:#00E5FF}
      #om-cstudio .cs-art-hit img{width:100%;height:100%;object-fit:cover;display:block}

      /* Saved Studio Cards list */
      #om-cstudio .cs-list{display:flex;flex-direction:column;gap:8px;max-height:240px;overflow:auto}
      #om-cstudio .cs-item{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:12px;
        background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1)}
      #om-cstudio .cs-item img{width:42px;height:42px;border-radius:8px;object-fit:cover;background:#000;flex:none}
      #om-cstudio .cs-item .tx{flex:1;min-width:0}
      #om-cstudio .cs-item .tx b{display:block;font:800 12.5px/1.2 inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-cstudio .cs-item .tx span{font:700 10px/1.2 inherit;color:#8e9ab8;letter-spacing:.08em;text-transform:uppercase}
    `;
    document.head.appendChild(s);
  }

  function loopLenSec() { return (numBars * 4 * 60) / Math.max(60, bpm); }

  function stopPreview() {
    previewPlaying = false;
    if (previewSrc) { try { previewSrc.stop(); } catch {} previewSrc = null; }
    if (playheadRaf) { cancelAnimationFrame(playheadRaf); playheadRaf = 0; }
    const b = el && el.querySelector('#cs-play');
    if (b) { b.textContent = '▶ LOOP PREVIEW'; b.classList.remove('on'); }
    drawWaveform();
  }

  function togglePreview() {
    if (!decodedBuf) { window.OMToast?.('LOAD AN AUDIO FILE FIRST'); return; }
    if (previewPlaying) { stopPreview(); return; }
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const len = Math.min(loopLenSec(), Math.max(0.5, decodedBuf.duration - startSec));
    previewSrc = audioCtx.createBufferSource();
    previewSrc.buffer = decodedBuf;
    previewSrc.loop = true;
    previewSrc.loopStart = startSec;
    previewSrc.loopEnd = Math.min(decodedBuf.duration, startSec + len);
    previewSrc.connect(audioCtx.destination);
    previewSrc.start(0, startSec);
    previewStartedAt = audioCtx.currentTime;
    previewPlaying = true;
    const b = el && el.querySelector('#cs-play');
    if (b) { b.textContent = '⏹ STOP PREVIEW'; b.classList.add('on'); }
    const anim = () => {
      if (!previewPlaying) return;
      drawWaveform();
      playheadRaf = requestAnimationFrame(anim);
    };
    playheadRaf = requestAnimationFrame(anim);
  }

  // Fast onset-envelope autocorrelation BPM estimator (68..178 BPM)
  function detectBpm(buf) {
    try {
      const ch = buf.getChannelData(0);
      const sr = buf.sampleRate;
      const maxSmp = Math.min(ch.length, sr * 45);
      const hop = Math.max(1, Math.floor(sr / 100)); // ~100 Hz envelope
      const n = Math.floor(maxSmp / hop);
      const env = new Float32Array(n);
      let prev = 0;
      for (let i = 0; i < n; i++) {
        let sum = 0;
        const base = i * hop;
        for (let j = 0; j < hop; j += 4) sum += Math.abs(ch[base + j]);
        const v = sum / (hop / 4);
        env[i] = Math.max(0, v - prev);
        prev = v * 0.85 + prev * 0.15;
      }
      const envSr = sr / hop;
      let bestBpm = 120, bestScore = -1;
      for (let testBpm = 72; testBpm <= 172; testBpm++) {
        const lag = Math.round((60 / testBpm) * envSr);
        let score = 0;
        for (let i = 0; i < n - lag; i++) score += env[i] * env[i + lag];
        // Slight preference for 90-145 BPM Pop/EDM range
        const prior = 1 - Math.abs(testBpm - 120) * 0.0018;
        if (score * prior > bestScore) { bestScore = score * prior; bestBpm = testBpm; }
      }
      return Math.round(bestBpm);
    } catch { return 120; }
  }

  // Fast chromagram key/mode estimator
  function detectKeyMode(buf) {
    try {
      const ch = buf.getChannelData(0);
      const sr = buf.sampleRate;
      const chroma = new Float64Array(12);
      const winLen = 2048;
      const startOff = Math.min(Math.floor(ch.length * 0.25), Math.max(0, ch.length - winLen * 6));
      for (let w = 0; w < 5; w++) {
        const off = startOff + w * winLen;
        if (off + winLen >= ch.length) break;
        for (let midi = 48; midi < 84; midi++) {
          const freq = 440 * Math.pow(2, (midi - 69) / 12);
          const omega = (2 * Math.PI * freq) / sr;
          let re = 0, im = 0;
          for (let i = 0; i < winLen; i += 2) {
            const s = ch[off + i];
            re += s * Math.cos(omega * i);
            im += s * Math.sin(omega * i);
          }
          chroma[midi % 12] += Math.hypot(re, im);
        }
      }
      const majProf = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
      const minProf = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
      let bestK = 0, bestMode = 'Minor', bestC = -1;
      for (let k = 0; k < 12; k++) {
        let cmaj = 0, cmin = 0;
        for (let i = 0; i < 12; i++) {
          const v = chroma[(k + i) % 12];
          cmaj += v * majProf[i];
          cmin += v * minProf[i];
        }
        if (cmaj > bestC) { bestC = cmaj; bestK = k; bestMode = 'Major'; }
        if (cmin > bestC) { bestC = cmin; bestK = k; bestMode = 'Minor'; }
      }
      return { key: KEYS[bestK], mode: bestMode };
    } catch { return { key: 'C', mode: 'Minor' }; }
  }

  function buildPeaks(buf) {
    const ch = buf.getChannelData(0);
    const cols = 600;
    const block = Math.max(1, Math.floor(ch.length / cols));
    const arr = new Float32Array(cols);
    let maxV = 0.01;
    for (let i = 0; i < cols; i++) {
      let m = 0;
      const base = i * block;
      for (let j = 0; j < block; j += Math.max(1, Math.floor(block / 40))) {
        const a = Math.abs(ch[base + j] || 0);
        if (a > m) m = a;
      }
      arr[i] = m;
      if (m > maxV) maxV = m;
    }
    for (let i = 0; i < cols; i++) arr[i] /= maxV;
    return arr;
  }

  function drawWaveform() {
    const cvs = el && el.querySelector('#cs-wf');
    if (!cvs) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = cvs.getBoundingClientRect();
    const W = Math.max(300, Math.round(rect.width * dpr));
    const H = Math.max(120, Math.round(rect.height * dpr));
    if (cvs.width !== W || cvs.height !== H) { cvs.width = W; cvs.height = H; }
    const c = cvs.getContext('2d');
    c.fillStyle = '#06080f';
    c.fillRect(0, 0, W, H);

    if (!decodedBuf || !peaks) {
      c.fillStyle = '#687496';
      c.font = `800 ${13 * dpr}px "DropMix Avenir", sans-serif`;
      c.textAlign = 'center';
      c.fillText('DROP AN MP3 / WAV / OGG ABOVE TO SEE ITS WAVEFORM', W / 2, H / 2 + 5 * dpr);
      return;
    }

    const dur = decodedBuf.duration;
    const lLen = Math.min(loopLenSec(), dur);
    if (startSec + lLen > dur) startSec = Math.max(0, dur - lLen);
    const x0 = (startSec / dur) * W;
    const x1 = ((startSec + lLen) / dur) * W;

    // Highlighted loop region
    c.fillStyle = 'rgba(0,229,255,0.16)';
    c.fillRect(x0, 0, x1 - x0, H);

    // Beat grid inside loop
    c.strokeStyle = 'rgba(255,255,255,0.12)';
    c.lineWidth = 1;
    for (let b = 1; b < numBars; b++) {
      const gx = x0 + ((x1 - x0) * b) / numBars;
      c.beginPath(); c.moveTo(gx, 0); c.lineTo(gx, H); c.stroke();
    }

    // Waveform bars
    const bw = W / peaks.length;
    for (let i = 0; i < peaks.length; i++) {
      const px = i * bw;
      const inLoop = px >= x0 && px <= x1;
      const bh = Math.max(3 * dpr, peaks[i] * (H * 0.82));
      c.fillStyle = inLoop ? '#00E5FF' : 'rgba(150,168,210,0.34)';
      c.fillRect(px, (H - bh) / 2, Math.max(1.5, bw - 1), bh);
    }

    // Bracket edges
    c.strokeStyle = '#39FF9E';
    c.lineWidth = 3 * dpr;
    c.strokeRect(x0 + 1, 1, Math.max(4, x1 - x0 - 2), H - 2);

    // Playhead
    if (previewPlaying && audioCtx) {
      const pos = ((audioCtx.currentTime - previewStartedAt) % Math.max(0.1, lLen));
      const phX = ((startSec + pos) / dur) * W;
      c.strokeStyle = '#FFF100';
      c.lineWidth = 2.5 * dpr;
      c.beginPath(); c.moveTo(phX, 0); c.lineTo(phX, H); c.stroke();
    }

    const info = el.querySelector('#cs-loop-info');
    if (info) info.textContent = `START ${startSec.toFixed(2)}s · ${numBars} BARS (${lLen.toFixed(2)}s) · ${Math.round(bpm)} BPM`;
  }

  function encodeLoopWavBase64(buf, fromSec, durSec) {
    const outSr = Math.min(44100, buf.sampleRate);
    const startF = Math.max(0, Math.floor(fromSec * buf.sampleRate));
    const frameCount = Math.max(1, Math.min(buf.length - startF, Math.floor(durSec * buf.sampleRate)));
    const ratio = buf.sampleRate / outSr;
    const outFrames = Math.max(1, Math.floor(frameCount / ratio));
    const dataBytes = outFrames * 4;
    const out = new ArrayBuffer(44 + dataBytes);
    const v = new DataView(out);
    const ws = (off, str) => { for (let i = 0; i < str.length; i++) v.setUint8(off + i, str.charCodeAt(i)); };
    ws(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); ws(8, 'WAVEfmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
    v.setUint32(24, outSr, true); v.setUint32(28, outSr * 4, true);
    v.setUint16(32, 4, true); v.setUint16(34, 16, true);
    ws(36, 'data'); v.setUint32(40, dataBytes, true);

    const chL = buf.getChannelData(0);
    const chR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : chL;
    const fade = Math.min(180, Math.floor(outFrames * 0.01));
    let off = 44;
    for (let i = 0; i < outFrames; i++) {
      const srcIdx = startF + Math.min(frameCount - 1, Math.floor(i * ratio));
      let gain = 1;
      if (i < fade) gain = i / fade;
      else if (i > outFrames - fade) gain = (outFrames - i) / fade;
      const sl = Math.max(-32768, Math.min(32767, Math.round(chL[srcIdx] * gain * 32767)));
      const srS = Math.max(-32768, Math.min(32767, Math.round(chR[srcIdx] * gain * 32767)));
      v.setInt16(off, sl, true); v.setInt16(off + 2, srS, true);
      off += 4;
    }
    const bytes = new Uint8Array(out);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(bin);
  }

  function updateCardPreview() {
    if (!el) return;
    const prev = el.querySelector('#cs-card-prev');
    if (!prev) return;
    const type = el.querySelector('#cs-type').value;
    const nm = el.querySelector('#cs-name').value.trim() || 'YOUR SONG';
    const ar = el.querySelector('#cs-artist').value.trim() || 'CUSTOM ARTIST';
    prev.style.setProperty('--pc', TYPE_COL[type] || '#FFF100');
    prev.querySelector('.cn').textContent = nm.toUpperCase();
    prev.querySelector('.ca').textContent = ar.toUpperCase();
    const imgHost = prev.querySelector('.img');
    const src = artBase64 || artUrl;
    imgHost.innerHTML = src ? `<img src="${esc(src)}" alt="">` : `<div style="height:100%;display:grid;place-items:center;color:#6c789a;font:800 10px/1.3 inherit;text-align:center;padding:8px">COVER ART</div>`;
  }

  async function handleAudioFile(file) {
    if (!file) return;
    stopPreview();
    window.OMToast?.('DECODING AUDIO & DETECTING BPM/KEY…');
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const arr = await file.arrayBuffer();
      decodedBuf = await audioCtx.decodeAudioData(arr);
      peaks = buildPeaks(decodedBuf);
      bpm = detectBpm(decodedBuf);
      const km = detectKeyMode(decodedBuf);
      startSec = Math.min(decodedBuf.duration * 0.2, Math.max(0, decodedBuf.duration - loopLenSec()));

      // Auto-fill song title & artist from filename ("Artist - Title.mp3")
      const base = file.name.replace(/\.[^.]+$/, '');
      const parts = base.split(/\s+[-–—]\s+/);
      const nameIn = el.querySelector('#cs-name');
      const artIn = el.querySelector('#cs-artist');
      if (parts.length >= 2) {
        if (!artIn.value.trim()) artIn.value = parts[0].trim();
        if (!nameIn.value.trim()) nameIn.value = parts.slice(1).join(' - ').trim();
      } else if (!nameIn.value.trim()) {
        nameIn.value = base.trim();
      }
      el.querySelector('#cs-bpm').value = String(bpm);
      el.querySelector('#cs-key').value = km.key;
      el.querySelector('#cs-mode').value = km.mode;
      el.querySelector('#cs-file-lbl').textContent = `✓ ${file.name} (${decodedBuf.duration.toFixed(1)}s) · AUTO: ${bpm} BPM · ${KEY_DISP[km.key]} ${km.mode.toUpperCase()}`;
      updateCardPreview();
      drawWaveform();
    } catch (err) {
      window.OMToast?.('COULD NOT DECODE AUDIO FILE');
    }
  }

  async function lookupArt() {
    const q = `${el.querySelector('#cs-artist').value.trim()} ${el.querySelector('#cs-name').value.trim()}`.trim();
    if (!q) { window.OMToast?.('ENTER SONG OR ARTIST FIRST'); return; }
    const box = el.querySelector('#cs-art-res');
    box.innerHTML = `<div style="grid-column:1/-1;color:#8e9ab8;font:700 11px/1 inherit">SEARCHING ART…</div>`;
    try {
      const d = await fetch('/api/art/lookup?q=' + encodeURIComponent(q)).then(r => r.json());
      const res = (d && d.results) || [];
      if (!res.length) { box.innerHTML = `<div style="grid-column:1/-1;color:#8e9ab8;font:700 11px/1 inherit">NO COVER ART FOUND</div>`; return; }
      box.innerHTML = res.map((r, i) => `<div class="cs-art-hit" data-i="${i}" title="${esc(r.artist)} - ${esc(r.title)}"><img src="${esc(r.artUrl)}" alt=""></div>`).join('');
      box.querySelectorAll('.cs-art-hit').forEach(hit => {
        hit.onclick = () => {
          const item = res[Number(hit.dataset.i)];
          artUrl = item.artUrl;
          rawArtSrc = item.artUrl;
          artBase64 = '';
          box.querySelectorAll('.cs-art-hit').forEach(x => x.classList.toggle('sel', x === hit));
          updateCardPreview();
        };
      });
    } catch { box.innerHTML = ''; }
  }

  async function loadMyCards() {
    try {
      myCards = await fetch('/api/customcards').then(r => r.json());
    } catch { myCards = []; }
    const list = el && el.querySelector('#cs-my-list');
    if (!list) return;
    if (!myCards.length) {
      list.innerHTML = `<div style="color:#7e8aa8;font:700 11px/1.4 inherit;padding:6px 0">NO STUDIO CARDS YET — CREATE ONE ABOVE!</div>`;
      return;
    }
    list.innerHTML = myCards.map(c => `<div class="cs-item">
      <img src="${c.imageFile ? '/art/' + encodeURIComponent(c.imageFile) : '/ui/sys_card_back'}" alt="">
      <div class="tx"><b>${esc(c.name)}</b><span>${esc(c.artist)} · ${esc(c.type)} · ${Math.round(c.bpm)} BPM</span></div>
      <button class="cs-btn pri" data-drop="${esc(c.cid)}" data-type="${esc(c.type)}">DROP</button>
      <button class="cs-btn" data-pr="${esc(c.cid)}">🖨</button>
      <button class="cs-btn" data-del="${esc(c.cid)}" style="border-color:#ff5570;color:#ff8095">✕</button>
    </div>`).join('');
    list.querySelectorAll('[data-drop]').forEach(b => {
      b.onclick = () => {
        const pad = { Lead: 0, Loop: 1, Beat: 3, Bass: 4, Wild: 2 }[b.dataset.type] ?? 0;
        postJson('/api/digital/play', { cid: b.dataset.drop, pad })
          .then(() => window.OMToast?.(`DROPPED CUSTOM CARD TO SLOT ${pad + 1}!`));
      };
    });
    list.querySelectorAll('[data-pr]').forEach(b => {
      b.onclick = () => {
        const c = myCards.find(x => x.cid === b.dataset.pr);
        if (c) window.OMCardPrinter?.open({ cid: c.cid, name: c.name, artist: c.artist, type: c.type, power: c.power, bpm: c.bpm, key: c.key, mode: c.mode, image: c.imageFile, instruments: c.instrument ? [c.instrument] : [] });
      };
    });
    list.querySelectorAll('[data-del]').forEach(b => {
      b.onclick = async () => {
        await postJson('/api/customcard/delete', { cid: b.dataset.del });
        window.OMToast?.('DELETED CUSTOM STUDIO CARD');
        loadMyCards();
      };
    });
  }

  async function createCard() {
    if (!decodedBuf) { window.OMToast?.('LOAD AN AUDIO FILE FIRST'); return; }
    const name = el.querySelector('#cs-name').value.trim();
    if (!name) { window.OMToast?.('ENTER A SONG TITLE'); return; }
    const btn = el.querySelector('#cs-create');
    btn.disabled = true; btn.textContent = '⏳ ENCODING & SAVING CARD…';
    try {
      stopPreview();
      const wavB64 = encodeLoopWavBase64(decodedBuf, startSec, Math.min(loopLenSec(), decodedBuf.duration - startSec));
      const payload = {
        name,
        artist: el.querySelector('#cs-artist').value.trim() || 'Custom Artist',
        type: el.querySelector('#cs-type').value,
        bpm: Number(el.querySelector('#cs-bpm').value) || bpm,
        key: el.querySelector('#cs-key').value,
        mode: el.querySelector('#cs-mode').value,
        power: Number(el.querySelector('#cs-power').value) || 3,
        numBars,
        instrument: el.querySelector('#cs-inst').value,
        audioBase64: wavB64,
        artBase64: artBase64 || null,
        artUrl: artBase64 ? null : (artUrl || null)
      };
      const res = await postJson('/api/customcard/create', payload).then(r => r.json());
      if (res && res.ok) {
        window.OMToast?.(`✨ CREATED "${name.toUpperCase()}"! NOW IN DIGITAL CARDS!`);
        loadMyCards();
      } else {
        window.OMToast?.((res && res.error) || 'CREATE FAILED');
      }
    } catch {
      window.OMToast?.('ERROR CREATING CUSTOM CARD');
    } finally {
      btn.disabled = false; btn.textContent = '✨ CREATE PLAYABLE DROPMIX CARD';
    }
  }

  function open() {
    const sets = window.OMSettings && window.OMSettings();
    if (sets && !sets.isDesktop) { window.OMToast?.('SONG-TO-CARD STUDIO IS PC ONLY'); return; }
    if (el) return;
    ensureStyle();
    decodedBuf = null; peaks = null; artBase64 = ''; artUrl = ''; rawArtSrc = ''; bpm = 120; numBars = 8; startSec = 0;

    el = document.createElement('div');
    el.id = 'om-cstudio';
    el.innerHTML = `
      <div class="cs-top">
        <div>
          <div class="cs-ttl">🎛️ SONG-TO-CARD STUDIO (PC)</div>
          <div class="cs-sub">DROP ANY MP3 / WAV / OGG · AUTO-BPM & KEY · LOOP CUTTER · LIVE PLAYABLE CARD</div>
        </div>
        <button class="cs-close" id="cs-close">✕ CLOSE</button>
      </div>
      <div class="cs-body">
        <div class="cs-box">
          <div class="cs-h"><span>1. AUDIO LOOP CUTTER</span><span id="cs-loop-info" style="color:#00E5FF">NO AUDIO LOADED</span></div>
          <div class="cs-drop" id="cs-drop">
            <div id="cs-file-lbl" style="font:800 13px/1.4 inherit">🎵 DROP ANY .MP3 / .WAV / .OGG / .FLAC HERE OR CLICK TO BROWSE</div>
            <input type="file" id="cs-file-in" accept="audio/*" style="display:none">
          </div>
          <div class="cs-wf-wrap" id="cs-wf-wrap"><canvas id="cs-wf"></canvas></div>
          <div class="cs-row">
            <button class="cs-btn cy" id="cs-play">▶ LOOP PREVIEW</button>
            <button class="cs-btn" data-bars="4">4 BARS</button>
            <button class="cs-btn on" data-bars="8">8 BARS</button>
            <button class="cs-btn" data-bars="16">16 BARS</button>
            <button class="cs-btn" id="cs-half">÷2 BPM</button>
            <button class="cs-btn" id="cs-dbl">×2 BPM</button>
            <button class="cs-btn" id="cs-tap">👆 TAP TEMPO</button>
          </div>
          <div class="cs-h" style="margin-top:8px"><span>MY STUDIO CARDS</span></div>
          <div class="cs-list" id="cs-my-list"></div>
        </div>

        <div class="cs-box">
          <div class="cs-h"><span>2. CARD METADATA & COVER ART</span></div>
          <div class="cs-prev-wrap">
            <div class="cs-card-prev" id="cs-card-prev" style="--pc:#FFF100">
              <div class="img"></div>
              <div class="cap"><div class="cn">YOUR SONG</div><div class="ca">CUSTOM ARTIST</div></div>
            </div>
            <div style="flex:1;display:flex;flex-direction:column;gap:8px">
              <button class="cs-btn cy" id="cs-fetch-art">🔍 AUTO-FETCH ALBUM ART</button>
              <button class="cs-btn" id="cs-up-art">🖼 UPLOAD COVER IMAGE</button>
              <button class="cs-btn" id="cs-stylize-art" style="border-color:#FFF100;color:#FFF100;background:rgba(255,241,0,.1)">🎨 GENERATE DROPMIX ART</button>
              <input type="file" id="cs-art-in" accept="image/*" style="display:none">
            </div>
          </div>
          <div class="cs-art-res" id="cs-art-res"></div>
          <div class="cs-grid2">
            <div class="cs-fld"><label>Song Title</label><input class="cs-in" id="cs-name" placeholder="Track Name"></div>
            <div class="cs-fld"><label>Artist</label><input class="cs-in" id="cs-artist" placeholder="Artist Name"></div>
            <div class="cs-fld"><label>Card Type</label><select class="cs-sel" id="cs-type">
              <option value="Lead">LEAD (YELLOW)</option><option value="Loop">LOOP (RED)</option>
              <option value="Beat">BEAT (BLUE)</option><option value="Bass">BASS (GREEN)</option>
              <option value="Wild">WILD (4-COLOR)</option>
            </select></div>
            <div class="cs-fld"><label>BPM</label><input class="cs-in" id="cs-bpm" type="number" min="60" max="220" value="120"></div>
            <div class="cs-fld"><label>Musical Key</label><select class="cs-sel" id="cs-key">${KEYS.map(k => `<option value="${k}">${KEY_DISP[k]}</option>`).join('')}</select></div>
            <div class="cs-fld"><label>Mode</label><select class="cs-sel" id="cs-mode"><option value="Minor">MINOR</option><option value="Major">MAJOR</option></select></div>
            <div class="cs-fld"><label>Power Level</label><select class="cs-sel" id="cs-power"><option value="3">LEVEL 3</option><option value="2">LEVEL 2</option><option value="1">LEVEL 1</option></select></div>
            <div class="cs-fld"><label>Instrument</label><select class="cs-sel" id="cs-inst">${INSTRUMENTS.map(i => `<option value="${i}">${i.toUpperCase()}</option>`).join('')}</select></div>
          </div>
          <button class="cs-btn big" id="cs-create">✨ CREATE PLAYABLE DROPMIX CARD</button>
        </div>
      </div>
    `;
    document.body.appendChild(el);

    el.querySelector('#cs-close').onclick = close;
    const drop = el.querySelector('#cs-drop');
    const fin = el.querySelector('#cs-file-in');
    drop.onclick = () => fin.click();
    fin.onchange = () => { if (fin.files && fin.files[0]) handleAudioFile(fin.files[0]); };
    drop.ondragover = ev => { ev.preventDefault(); drop.classList.add('drag'); };
    drop.ondragleave = () => drop.classList.remove('drag');
    drop.ondrop = ev => { ev.preventDefault(); drop.classList.remove('drag'); if (ev.dataTransfer.files[0]) handleAudioFile(ev.dataTransfer.files[0]); };

    // Drag loop bracket on waveform
    let wfDrag = false;
    const wfWrap = el.querySelector('#cs-wf-wrap');
    const setFromPointer = ev => {
      if (!decodedBuf) return;
      const r = wfWrap.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      startSec = Math.max(0, Math.min(decodedBuf.duration - loopLenSec(), frac * decodedBuf.duration - loopLenSec() * 0.25));
      drawWaveform();
    };
    wfWrap.onpointerdown = ev => { wfDrag = true; wfWrap.setPointerCapture(ev.pointerId); setFromPointer(ev); };
    wfWrap.onpointermove = ev => { if (wfDrag) setFromPointer(ev); };
    wfWrap.onpointerup = () => {
      if (!wfDrag) return; wfDrag = false;
      if (previewPlaying) { stopPreview(); togglePreview(); }
    };

    el.querySelector('#cs-play').onclick = togglePreview;
    el.querySelectorAll('[data-bars]').forEach(b => {
      b.onclick = () => {
        numBars = Number(b.dataset.bars);
        el.querySelectorAll('[data-bars]').forEach(x => x.classList.toggle('on', x === b));
        drawWaveform();
        if (previewPlaying) { stopPreview(); togglePreview(); }
      };
    });
    el.querySelector('#cs-bpm').oninput = ev => { bpm = Math.max(60, Math.min(220, Number(ev.target.value) || 120)); drawWaveform(); };
    el.querySelector('#cs-half').onclick = () => { bpm = Math.max(60, Math.round(bpm / 2)); el.querySelector('#cs-bpm').value = String(bpm); drawWaveform(); };
    el.querySelector('#cs-dbl').onclick = () => { bpm = Math.min(220, Math.round(bpm * 2)); el.querySelector('#cs-bpm').value = String(bpm); drawWaveform(); };
    el.querySelector('#cs-tap').onclick = () => {
      const now = performance.now();
      tapTimes = tapTimes.filter(t => now - t < 2600);
      tapTimes.push(now);
      if (tapTimes.length >= 2) {
        let sum = 0;
        for (let i = 1; i < tapTimes.length; i++) sum += tapTimes[i] - tapTimes[i - 1];
        bpm = Math.max(60, Math.min(220, Math.round(60000 / (sum / (tapTimes.length - 1)))));
        el.querySelector('#cs-bpm').value = String(bpm);
        drawWaveform();
      }
    };

    el.querySelector('#cs-fetch-art').onclick = lookupArt;
    const artIn = el.querySelector('#cs-art-in');
    el.querySelector('#cs-up-art').onclick = () => artIn.click();
    el.querySelector('#cs-stylize-art').onclick = () => {
      window.OMArtGenerator?.open({
        cardType: el.querySelector('#cs-type').value || 'Lead',
        songName: el.querySelector('#cs-name').value.trim(),
        artist: el.querySelector('#cs-artist').value.trim(),
        instrument: el.querySelector('#cs-inst').value || '',
        audioLabel: decodedBuf ? `${el.querySelector('#cs-name').value.trim() || 'Loaded Audio'} (${Math.round(bpm)} BPM loop)` : '',
        getAudioBase64: () => decodedBuf ? encodeLoopWavBase64(decodedBuf, startSec, Math.min(18, loopLenSec(), Math.max(2, decodedBuf.duration - startSec))) : null,
        onApply: dataUrl => {
          artBase64 = dataUrl;
          rawArtSrc = dataUrl;
          artUrl = '';
          updateCardPreview();
          window.OMToast?.('🎨 APPLIED DROPMIX CARD ART!');
        },
      });
    };
    artIn.onchange = () => {
      const f = artIn.files && artIn.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { artBase64 = String(rd.result || ''); rawArtSrc = artBase64; artUrl = ''; updateCardPreview(); };
      rd.readAsDataURL(f);
    };
    ['#cs-name', '#cs-artist', '#cs-type'].forEach(sel => el.querySelector(sel).addEventListener('input', updateCardPreview));
    el.querySelector('#cs-create').onclick = createCard;

    updateCardPreview();
    drawWaveform();
    loadMyCards();
  }

  function close() {
    stopPreview();
    if (el) { el.remove(); el = null; }
  }

  window.OMCardStudio = { open, close, isOpen: () => !!el };
})();
