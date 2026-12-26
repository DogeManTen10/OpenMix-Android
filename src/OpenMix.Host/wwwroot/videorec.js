// OpenMix — Animated Music Video Mix Exporter (WebM / MP4)
// Captures a crisp 1280x720 30fps live animated DropMix concert canvas + real-time /api/audio-stream audio!
(() => {
  const SLOT_COL = ['#FFF100', '#EB0C6D', '#B04BFF', '#00BFF3', '#50B048'];
  const KEY_NAME = { C: 'C', Cs: 'C#', D: 'D', Ds: 'Eb', E: 'E', F: 'F', Fs: 'F#', G: 'G', Gs: 'Ab', A: 'A', As: 'Bb', B: 'B' };

  let recording = false, saving = false;
  let canvas = null, ctx = null, rafId = 0;
  let recorder = null, chunks = [], startMs = 0, chosenMime = 'video/webm', chosenExt = 'webm';
  let audioEl = null, audioCtx = null, audioSrc = null, audioDest = null;
  let pillEl = null;
  const imgCache = new Map();

  function ensureStyle() {
    if (document.getElementById('om-vrec-style')) return;
    const s = document.createElement('style');
    s.id = 'om-vrec-style';
    s.textContent = `
      #om-vrec-pill{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:9850;
        display:flex;align-items:center;gap:10px;padding:9px 16px;border-radius:999px;
        background:rgba(16,8,18,.92);border:2px solid #FF2D55;color:#fff;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);
        box-shadow:0 12px 40px rgba(0,0,0,.8),0 0 26px rgba(255,45,85,.45);
        backdrop-filter:blur(12px);user-select:none}
      #om-vrec-pill .vr-dot{width:11px;height:11px;border-radius:50%;background:#FF2D55;
        box-shadow:0 0 12px #FF2D55;animation:vr-blink 1s ease-in-out infinite}
      @keyframes vr-blink{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.82)}}
      #om-vrec-pill .vr-tm{font:900 13px/1 "DropMix DIN",var(--o-din,sans-serif);letter-spacing:.14em}
      #om-vrec-pill .vr-stop{padding:6px 13px;border-radius:999px;border:0;background:#FF2D55;color:#fff;
        font:900 11px/1 inherit;letter-spacing:.12em;cursor:pointer}
      #om-vrec-pill .vr-stop:active{transform:scale(.94)}
      @media (max-height:540px){
        #om-vrec-pill{top:6px;gap:7px;padding:5px 11px}
        #om-vrec-pill .vr-dot{width:8px;height:8px}
        #om-vrec-pill .vr-tm{font-size:11px;letter-spacing:.1em}
        #om-vrec-pill .vr-stop{padding:4px 9px;font-size:10px}
      }
    `;
    document.head.appendChild(s);
  }

  function loadArt(imgName) {
    if (!imgName) return null;
    if (imgCache.has(imgName)) return imgCache.get(imgName);
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.src = '/art/' + encodeURIComponent(imgName);
    imgCache.set(imgName, im);
    return im;
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function drawFrame(ts) {
    if (!recording || !ctx) return;
    const W = 1280, H = 720;
    const st = (window.OMState && window.OMState()) || {};
    const pads = st.pads || [];
    const vu = st.vu || (window.__neoAudio && window.__neoAudio.shown) || [0, 0, 0, 0, 0];
    const mx = st.mix || {};
    const bpm = mx.tempo || 120;
    const beatPhase = ((ts / 1000) * (bpm / 60)) % 1;
    const pulse = Math.pow(Math.max(0, 1 - beatPhase * 2.1), 2);

    // 1. Deep animated neon background
    const bg1 = '#141B36';
    const bg2 = '#2A0F2E';
    ctx.fillStyle = '#05060d';
    ctx.fillRect(0, 0, W, H);

    const g1 = ctx.createRadialGradient(W * 0.25, H * 0.35, 30, W * 0.25, H * 0.35, 580);
    g1.addColorStop(0, bg1 + '88');
    g1.addColorStop(1, 'rgba(5,6,13,0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);

    const g2 = ctx.createRadialGradient(W * 0.78, H * 0.48, 30, W * 0.78, H * 0.48, 560);
    g2.addColorStop(0, bg2 + '77');
    g2.addColorStop(1, 'rgba(5,6,13,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);

    // Subtle animated stage grid
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let y = 510; y < H; y += 30) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    // 2. Top Header: OPENMIX badge + BPM / Key
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 26px "DropMix Avenir", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('OPENMIX', 48, 56);

    const keyTxt = mx.key ? ` · ${KEY_NAME[mx.key] || mx.key} ${mx.minor ? 'MIN' : 'MAJ'}` : '';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#d4e2ff';
    ctx.font = '800 20px "DropMix DIN", sans-serif';
    ctx.fillText(`${Math.round(bpm)} BPM${keyTxt}`, W - 48, 54);

    // 3. 5 DropMix Cards with bouncing art + neon borders + VU bars above each card
    const cardW = 204, cardH = 204, gap = 28;
    const totalW = cardW * 5 + gap * 4;
    const startX = (W - totalW) / 2;
    const baseY = 266;
    const credits = [];

    for (let k = 0; k < 5; k++) {
      const c = pads[k] && pads[k].top;
      const x = startX + k * (cardW + gap);
      const col = SLOT_COL[k];
      const v = Math.max(0, Math.min(1, Number(vu[k]) || 0));
      const hop = c ? -(v * 20 + pulse * 6) : 0;
      const y = baseY + hop;

      // VU Pulse Bars above slot
      const barCols = 4;
      const bw = (cardW - (barCols - 1) * 8) / barCols;
      for (let b = 0; b < barCols; b++) {
        const wave = 0.45 + 0.55 * Math.abs(Math.sin(ts * 0.009 + k * 1.4 + b * 0.9));
        const bh = c ? Math.max(12, Math.round((v * 0.85 + pulse * 0.25) * wave * 124)) : 10;
        ctx.fillStyle = c ? col : 'rgba(255,255,255,0.12)';
        ctx.globalAlpha = c ? (0.45 + 0.55 * (bh / 124)) : 0.35;
        roundRect(ctx, x + b * (bw + 8), baseY - 22 - bh, bw, bh, 6);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Card glow & frame
      ctx.save();
      if (c) {
        ctx.shadowColor = col;
        ctx.shadowBlur = 24 + v * 26;
      }
      roundRect(ctx, x, y, cardW, cardH, 20);
      ctx.fillStyle = '#0a0c14';
      ctx.fill();
      ctx.lineWidth = c ? 4.5 : 2;
      ctx.strokeStyle = c ? col : 'rgba(255,255,255,0.18)';
      ctx.stroke();
      ctx.restore();

      if (c) {
        credits.push(`${c.artist} — ${c.name}`);
        const im = loadArt(c.image);
        if (im && im.complete && im.naturalWidth > 0) {
          ctx.save();
          roundRect(ctx, x + 4, y + 4, cardW - 8, cardH - 8, 16);
          ctx.clip();
          ctx.drawImage(im, x + 4, y + 4, cardW - 8, cardH - 8);
          ctx.restore();
        }
        // Song caption under slot
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 15px "DropMix Avenir", sans-serif';
        const nm = c.name.length > 18 ? c.name.slice(0, 17) + '…' : c.name;
        ctx.fillText(nm.toUpperCase(), x + cardW / 2, baseY + cardH + 30);
        ctx.fillStyle = '#9ea8c8';
        ctx.font = '700 12px "DropMix Avenir", sans-serif';
        const ar = c.artist.length > 20 ? c.artist.slice(0, 19) + '…' : c.artist;
        ctx.fillText(ar.toUpperCase(), x + cardW / 2, baseY + cardH + 48);
      } else {
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.font = '900 32px "DropMix DIN", sans-serif';
        ctx.fillText(String(k + 1), x + cardW / 2, y + cardH / 2 + 12);
      }
    }

    // 4. Optional live synced lyric line
    const lyr = window.OMLyrics && window.OMLyrics.currentLine && window.OMLyrics.currentLine();
    if (lyr) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFF100';
      ctx.font = '900 24px "DropMix Avenir", sans-serif';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 12;
      ctx.fillText(lyr, W / 2, H - 106);
      ctx.shadowBlur = 0;
    }

    // 5. Live bottom spectrum ribbon + credits
    const bars = 40;
    const rw = W - 160;
    const step = rw / bars;
    for (let i = 0; i < bars; i++) {
      const sk = Math.min(4, Math.floor((i / bars) * 5));
      const sv = Number(vu[sk]) || 0;
      const wv = 0.4 + 0.6 * Math.abs(Math.sin(ts * 0.011 + i * 0.5));
      const h = Math.max(4, Math.round((sv * 0.9 + pulse * 0.2) * wv * 42));
      ctx.fillStyle = SLOT_COL[sk];
      ctx.globalAlpha = 0.72;
      roundRect(ctx, 80 + i * step, H - 36 - h, step - 6, h, 3);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Update elapsed pill clock
    if (pillEl) {
      const sec = Math.floor((performance.now() - startMs) / 1000);
      const mm = String(Math.floor(sec / 60)).padStart(2, '0');
      const ss = String(sec % 60).padStart(2, '0');
      const tm = pillEl.querySelector('.vr-tm');
      if (tm) tm.textContent = `🎬 VIDEO REC ${mm}:${ss}`;
    }

    rafId = requestAnimationFrame(drawFrame);
  }

  function showPill() {
    ensureStyle();
    if (pillEl) pillEl.remove();
    pillEl = document.createElement('div');
    pillEl.id = 'om-vrec-pill';
    pillEl.innerHTML = `<span class="vr-dot"></span><span class="vr-tm">🎬 VIDEO REC 00:00</span><button class="vr-stop" id="vr-stop-btn">⏹ STOP & SAVE</button>`;
    document.body.appendChild(pillEl);
    pillEl.querySelector('#vr-stop-btn').onclick = () => stop();
  }

  async function start() {
    if (recording || saving) return;
    if (typeof MediaRecorder === 'undefined') {
      window.OMToast?.('VIDEO RECORDING NOT SUPPORTED IN THIS WEBVIEW');
      return;
    }

    canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    ctx = canvas.getContext('2d');

    const tracks = [...canvas.captureStream(30).getVideoTracks()];

    // Tap live mix audio from /api/audio-stream into WebAudio MediaStream (muted locally -> zero echo!)
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      audioEl = new Audio('/api/audio-stream?t=' + Date.now());
      audioEl.crossOrigin = 'anonymous';
      audioSrc = audioCtx.createMediaElementSource(audioEl);
      audioDest = audioCtx.createMediaStreamDestination();
      audioSrc.connect(audioDest); // intentionally NOT connected to audioCtx.destination so no double audio!
      audioEl.play().catch(() => {});
      tracks.push(...audioDest.stream.getAudioTracks());
    } catch {}

    const mimeCandidates = [
      ['video/mp4;codecs=avc1,mp4a.40.2', 'mp4'],
      ['video/mp4', 'mp4'],
      ['video/webm;codecs=vp9,opus', 'webm'],
      ['video/webm;codecs=vp8,opus', 'webm'],
      ['video/webm', 'webm']
    ];
    chosenMime = ''; chosenExt = 'webm';
    for (const [m, ext] of mimeCandidates) {
      if (MediaRecorder.isTypeSupported(m)) { chosenMime = m; chosenExt = ext; break; }
    }

    chunks = [];
    const stream = new MediaStream(tracks);
    recorder = new MediaRecorder(stream, chosenMime ? { mimeType: chosenMime, videoBitsPerSecond: 4_500_000 } : undefined);
    recorder.ondataavailable = ev => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
    recorder.onstop = finishSave;

    recording = true;
    startMs = performance.now();
    showPill();
    recorder.start(500);
    rafId = requestAnimationFrame(drawFrame);
    window.OMToast?.('🎬 RECORDING ANIMATED MUSIC VIDEO…');
  }

  function cleanupAudio() {
    if (audioEl) { try { audioEl.pause(); audioEl.src = ''; } catch {} audioEl = null; }
    if (audioCtx) { try { audioCtx.close(); } catch {} audioCtx = null; }
    audioSrc = null; audioDest = null;
  }

  async function finishSave() {
    saving = true;
    cleanupAudio();
    try {
      const blob = new Blob(chunks, { type: chosenMime || 'video/webm' });
      chunks = [];
      if (blob.size < 1024) { window.OMToast?.('VIDEO CLIP TOO SHORT'); saving = false; return; }
      window.OMToast?.('💾 SAVING ANIMATED MUSIC VIDEO…');
      const res = await fetch('/api/record/video?ext=' + encodeURIComponent(chosenExt), {
        method: 'POST',
        headers: { 'Content-Type': blob.type || 'application/octet-stream' },
        body: blob
      }).then(r => r.json());
      if (res && res.ok) {
        window.OMToast?.(`🎬 SAVED VIDEO: ${res.fileName}`);
      } else {
        // Fallback browser download
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `OpenMix_Video_${Date.now()}.${chosenExt}`;
        a.click();
        window.OMToast?.('🎬 VIDEO DOWNLOADED!');
      }
    } catch {
      window.OMToast?.('VIDEO SAVE FAILED');
    } finally {
      saving = false;
    }
  }

  function stop() {
    if (!recording) return;
    recording = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (pillEl) { pillEl.remove(); pillEl = null; }
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.stop(); } catch { cleanupAudio(); }
    } else {
      cleanupAudio();
    }
  }

  function toggle() { recording ? stop() : start(); }

  window.OMVideoRec = { start, stop, toggle, isRecording: () => recording };
})();
