// OpenMix — RTX 4090 AI Stem Creator (Any Song -> 4-Stem Playable DropMix Wild Card)
(() => {
  let open = false, el = null, pollId = null, lastStatus = null;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function ensureStyle() {
    if (document.getElementById('om-ai-style')) return;
    const s = document.createElement('style');
    s.id = 'om-ai-style';
    s.textContent = `
      #om-ai{position:fixed;inset:0;z-index:9620;background:rgba(4,6,14,.86);display:grid;place-items:center;padding:18px;
        font-family:var(--o-avenir,system-ui,sans-serif);color:#fff}
      #om-ai .box{width:min(760px,95vw);max-height:90vh;overflow-y:auto;background:#0e1120;border:1.5px solid rgba(255,255,255,.22);
        border-radius:22px;padding:22px 26px;box-shadow:0 24px 70px rgba(0,0,0,.85);display:flex;flex-direction:column;gap:14px}
      #om-ai .hd{display:flex;align-items:center;justify-content:space-between;gap:12px}
      #om-ai .hd h3{margin:0;font-size:19px;letter-spacing:.14em;text-transform:uppercase;
        background:linear-gradient(90deg,#FFF100,#EB0C6D,#00E5FF,#50B048);-webkit-background-clip:text;-webkit-text-fill-color:transparent}
      #om-ai .x{padding:7px 14px;border-radius:999px;border:1.5px solid rgba(255,255,255,.28);background:#171b2e;color:#fff;font:900 11px/1 inherit;cursor:pointer}
      #om-ai .sub{font-size:13px;color:#aeb8d6;line-height:1.45}
      #om-ai .form{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      #om-ai .full{grid-column:1/-1}
      #om-ai label{display:flex;flex-direction:column;gap:5px;font:800 11px/1 inherit;letter-spacing:.12em;color:#9aa5c4;text-transform:uppercase}
      #om-ai input,#om-ai select{padding:10px 12px;border-radius:11px;border:1.5px solid rgba(255,255,255,.18);background:#070912;color:#fff;font:600 13px/1.2 inherit}
      #om-ai .go{padding:13px 18px;border-radius:13px;border:0;background:linear-gradient(125deg,#EB0C6D,#FFF100,#50B048,#00BFF3);
        color:#060810;font:900 13px/1 inherit;letter-spacing:.14em;cursor:pointer;text-transform:uppercase}
      #om-ai .go:disabled{opacity:.45;cursor:default}
      #om-ai .prog{background:#080a14;border:1.5px solid rgba(0,229,255,.35);border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:8px}
      #om-ai .pbar{height:10px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden}
      #om-ai .pbar i{display:block;height:100%;background:linear-gradient(90deg,#EB0C6D,#00E5FF,#39FF9E);transition:width .35s ease}
      #om-ai .err{padding:10px 14px;border-radius:11px;background:rgba(255,46,77,.18);border:1px solid rgba(255,46,77,.5);color:#ff90a4;font:700 12.5px/1.3 inherit}
      #om-ai .list{display:flex;flex-direction:column;gap:8px;margin-top:4px}
      #om-ai .card{display:flex;align-items:center;gap:12px;padding:9px 12px;border-radius:13px;background:#14182b;border:1px solid rgba(255,255,255,.14)}
      #om-ai .card img{width:46px;height:46px;border-radius:9px;object-fit:cover;background:#000}
      #om-ai .card .tx{flex:1;min-width:0}
      #om-ai .card b{display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-ai .card small{display:block;font-size:11.5px;color:#99a4c2}
      #om-ai .cbtn{padding:7px 11px;border-radius:999px;border:1px solid rgba(255,255,255,.25);background:#1b2038;color:#fff;font:800 10.5px/1 inherit;cursor:pointer}
      #om-ai .cbtn.play{border-color:#39FF9E;color:#39FF9E}
      #om-ai .cbtn.del{border-color:#ff4b6b;color:#ff7b93}
    `;
    document.head.appendChild(s);
  }

  async function refreshStatus() {
    if (!open || !el) return;
    try {
      const r = await fetch('/api/ai-stems/status');
      if (!r.ok) return;
      const d = await r.json();
      lastStatus = d;
      renderStatus();
    } catch {}
  }

  function renderStatus() {
    if (!el || !lastStatus) return;
    const stBox = el.querySelector('#ai-prog');
    const errBox = el.querySelector('#ai-err');
    const goBtn = el.querySelector('#ai-go');
    const listBox = el.querySelector('#ai-list');
    if (goBtn) goBtn.disabled = !!lastStatus.busy || !lastStatus.ready;
    if (stBox) {
      if (lastStatus.busy || (lastStatus.percent === 100 && lastStatus.created)) {
        stBox.style.display = 'flex';
        stBox.innerHTML = `<div style="display:flex;justify-content:space-between;font:800 12px/1 inherit;letter-spacing:.1em">
          <span>${esc(lastStatus.stage || 'Working…')}</span><span style="color:#00E5FF">${lastStatus.percent || 0}%</span></div>
          <div class="pbar"><i style="width:${lastStatus.percent || 0}%"></i></div>`;
      } else stBox.style.display = 'none';
    }
    if (errBox) {
      errBox.style.display = lastStatus.error ? 'block' : 'none';
      errBox.textContent = lastStatus.error || '';
    }
    if (listBox) {
      const cards = lastStatus.cards || [];
      listBox.innerHTML = cards.length ? `<div style="font:800 11px/1 inherit;letter-spacing:.14em;color:#8e99b8;margin-bottom:4px">YOUR AI 4-STEM WILD CARDS (${cards.length})</div>` +
        cards.map(c => `<div class="card">
          <img src="/art/${encodeURIComponent(c.imageName)}" alt="">
          <div class="tx"><b>${esc(c.name)}</b><small>${esc(c.artist)} · ${Math.round(c.tempo || 120)} BPM · ${esc(c.key)} ${esc(c.mode)} · ${c.numBars} BARS</small></div>
          <button class="cbtn play" data-aiplay="${esc(c.cid)}">▶ PLAY</button>
          <button class="cbtn del" data-aidel="${esc(c.cid)}">✕</button>
        </div>`).join('') : '<div style="font-size:12px;color:#7c86a6">No AI Wild Cards created yet — drop any song above to split it into 4 DropMix stems!</div>';
      listBox.querySelectorAll('[data-aiplay]').forEach(b => b.onclick = async () => {
        await fetch('/api/digital/play', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid: b.dataset.aiplay, pad: 2 }) });
        window.OMToast?.('✨ PLAYING AI 4-STEM WILD CARD IN SLOT 3!');
      });
      listBox.querySelectorAll('[data-aidel]').forEach(b => b.onclick = async () => {
        await fetch('/api/ai-stems/' + encodeURIComponent(b.dataset.aidel), { method: 'DELETE' });
        refreshStatus();
      });
    }
  }

  async function launch(isDesktop) {
    if (open) return;
    ensureStyle();
    open = true;
    el = document.createElement('div');
    el.id = 'om-ai';
    if (!isDesktop) {
      el.innerHTML = `<div class="box">
        <div class="hd"><h3>⚡ AI STEM CREATOR</h3><button class="x" id="ai-x">CLOSE</button></div>
        <div class="sub">The <b>AI Stem Creator</b> uses your PC's <b>NVIDIA RTX 4090 GPU</b> (Demucs AI) to split any MP3, WAV, FLAC, or OGG song into a real 4-stem OpenMix Wild Card (Vocals / Synth / Drums / Bass) with automatic BPM &amp; Key detection.<br><br>
        Open <b>Settings → AI STEM CREATOR</b> on <b>OpenMix PC</b> to create custom AI Wild Cards in seconds!</div>
      </div>`;
      document.body.appendChild(el);
      el.querySelector('#ai-x').onclick = close;
      el.onclick = e => { if (e.target === el) close(); };
      return;
    }

    el.innerHTML = `<div class="box">
      <div class="hd"><h3>⚡ AI STEM CREATOR (RTX 4090)</h3><button class="x" id="ai-x">CLOSE</button></div>
      <div class="sub">Drop any song you own (MP3, WAV, FLAC, OGG) and OpenMix runs <b>Demucs AI</b> locally on your GPU to split it into <b>Lead (Vocals)</b>, <b>Loop (Synth/Guitar)</b>, <b>Beat (Drums)</b>, and <b>Bass</b> — auto-detecting BPM &amp; Musical Key and adding it straight to your Wild Cards!</div>
      <form class="form" id="ai-form">
        <label class="full">Audio Track (MP3 / WAV / FLAC / OGG)<input type="file" name="audio" id="ai-file" accept=".mp3,.wav,.flac,.ogg,.m4a,audio/*" required></label>
        <label>Song Title<input type="text" name="title" id="ai-title" placeholder="Auto from filename"></label>
        <label>Artist<input type="text" name="artist" id="ai-artist" placeholder="Artist name"></label>
        <label>Loop Length<select name="bars"><option value="16" selected>16 Bars (Standard DropMix)</option><option value="8">8 Bars (Short Hook)</option><option value="32">32 Bars (Full Verse+Chorus)</option></select></label>
        <label>Start Time (Seconds, 0 = Auto Best Hook)<input type="number" name="startSec" value="0" min="0" step="1"></label>
        <label>Cover Art (Optional)<input type="file" name="art" accept="image/*"></label>
        <label>BPM Override (Blank = Auto Detect)<input type="number" name="bpm" placeholder="Auto" min="60" max="200" step="0.5"></label>
        <button class="go full" id="ai-go" type="submit">⚡ SPLIT INTO 4-STEM WILD CARD</button>
      </form>
      <div class="prog" id="ai-prog" style="display:none"></div>
      <div class="err" id="ai-err" style="display:none"></div>
      <div class="list" id="ai-list"></div>
    </div>`;
    document.body.appendChild(el);
    el.querySelector('#ai-x').onclick = close;
    el.onclick = e => { if (e.target === el) close(); };
    el.querySelector('#ai-file').onchange = e => {
      const f = e.target.files && e.target.files[0];
      const ti = el.querySelector('#ai-title');
      if (f && ti && !ti.value) ti.value = f.name.replace(/\.[^.]+$/, '');
    };
    el.querySelector('#ai-form').onsubmit = async ev => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const go = el.querySelector('#ai-go');
      go.disabled = true;
      try {
        const r = await fetch('/api/ai-stems/create', { method: 'POST', body: fd });
        const d = await r.json();
        if (!r.ok) {
          const eb = el.querySelector('#ai-err');
          eb.style.display = 'block';
          eb.textContent = d.error || 'Failed to start AI separation.';
          go.disabled = false;
        } else {
          lastStatus = d;
          renderStatus();
        }
      } catch (e) {
        const eb = el.querySelector('#ai-err');
        eb.style.display = 'block';
        eb.textContent = String(e);
        go.disabled = false;
      }
    };
    await refreshStatus();
    pollId = setInterval(refreshStatus, 1000);
  }

  function close() {
    if (!open) return;
    open = false;
    clearInterval(pollId); pollId = null;
    if (el) { el.remove(); el = null; }
  }

  window.OMAiStems = { open: launch, close, isOpen: () => open };
})();
