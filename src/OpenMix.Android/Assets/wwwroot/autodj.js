// OpenMix — Endless Auto-DJ Control Modal (PC + Mobile Background Playback & Pixel Media Controls)
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const postJson = (u, b) => window.OMPost ? window.OMPost(u, b) : fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) });

  let layer = null;
  let pollId = 0;
  let lastStatus = { enabled: false, paceBars: 16, genre: 'all', phase: 'Idle', movesCount: 0, nextMoveInSec: 0 };

  const PACES = [
    { bars: 8, label: 'FAST · 8 BARS' },
    { bars: 16, label: 'NORMAL · 16 BARS' },
    { bars: 32, label: 'CHILL · 32 BARS' },
  ];
  const GENRES = [
    { id: 'all', label: 'ALL GENRES' },
    { id: 'hiphop', label: 'HIP-HOP' },
    { id: 'pop', label: 'POP' },
    { id: 'electronic', label: 'EDM / ELEC' },
    { id: 'rock', label: 'ROCK' },
    { id: 'rnb', label: 'R&B / CHILL' },
  ];

  function ensureStyle() {
    if (document.getElementById('om-adj-style')) return;
    const s = document.createElement('style');
    s.id = 'om-adj-style';
    s.textContent = `
      #om-adj-layer{position:fixed;inset:0;z-index:9670;background:rgba(4,6,14,.88);backdrop-filter:blur(10px);
        display:flex;align-items:center;justify-content:center;padding:12px;color:#fff;box-sizing:border-box;
        font-family:"DropMix Avenir",var(--o-avenir,system-ui,sans-serif);user-select:none}
      #om-adj-box{width:min(540px,96vw);max-height:94vh;overflow:auto;background:linear-gradient(165deg,#12172a 0%,#090c17 100%);
        border:2px solid #00E5FF66;border-radius:20px;padding:16px 18px;box-sizing:border-box;box-shadow:0 28px 80px rgba(0,0,0,.85);
        display:flex;flex-direction:column;gap:12px}
      #om-adj-box .adj-grid{display:flex;flex-direction:column;gap:12px}
      #om-adj-box .adj-col{display:flex;flex-direction:column;gap:10px;min-width:0}
      #om-adj-box .adj-hd{display:flex;align-items:center;gap:10px}
      #om-adj-box .adj-hd b{font:900 16px/1 inherit;letter-spacing:.14em;color:#00E5FF;flex:1}
      #om-adj-box .adj-x{padding:7px 14px;border-radius:999px;border:1.5px solid #ffffff38;background:#191f34;color:#fff;font:900 11px/1 inherit;letter-spacing:.1em;cursor:pointer}
      #om-adj-box .adj-status{padding:10px 12px;border-radius:14px;background:#080b15;border:1.5px solid #ffffff1c;display:flex;align-items:center;gap:10px}
      #om-adj-box .adj-dot{width:11px;height:11px;border-radius:50%;background:#6b7694;flex:none}
      #om-adj-box .adj-dot.on{background:#39FF9E;box-shadow:0 0 14px #39FF9E}
      #om-adj-box .adj-stx{flex:1;min-width:0}
      #om-adj-box .adj-stx b{display:block;font:900 12px/1.2 inherit;letter-spacing:.11em;color:#fff}
      #om-adj-box .adj-stx small{display:block;font:700 10px/1.3 inherit;color:#93a3c7;margin-top:2px}
      #om-adj-box .adj-bgpill{padding:8px 11px;border-radius:11px;background:rgba(57,255,158,.12);border:1px solid rgba(57,255,158,.4);
        font:800 10px/1.3 inherit;color:#8BFFCA;letter-spacing:.05em}
      #om-adj-box .adj-mainbtn{width:100%;padding:13px 16px;border-radius:999px;border:0;font:900 13px/1 inherit;letter-spacing:.13em;cursor:pointer;
        background:linear-gradient(120deg,#00E5FF,#39FF9E);color:#040812;box-shadow:0 10px 28px rgba(0,229,255,.32)}
      #om-adj-box .adj-mainbtn.stop{background:linear-gradient(120deg,#FF3D6E,#FF8A3D);color:#fff;box-shadow:0 10px 28px rgba(255,61,110,.34)}
      #om-adj-box .adj-mainbtn:active,#om-adj-box .adj-act:active,#om-adj-box .adj-chip:active{transform:scale(.96)}
      #om-adj-box .adj-acts{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
      #om-adj-box .adj-act{padding:10px 6px;border-radius:12px;border:1.5px solid #ffffff28;background:#14192c;color:#fff;
        font:900 10px/1.2 inherit;letter-spacing:.08em;cursor:pointer;text-align:center}
      #om-adj-box .adj-act.cy{border-color:#00E5FF66;color:#00E5FF}
      #om-adj-box .adj-act.gd{border-color:#FFF10066;color:#FFF100}
      #om-adj-box .adj-sec{font:900 9.5px/1 inherit;letter-spacing:.15em;color:#8e9dc0;text-transform:uppercase}
      #om-adj-box .adj-chips{display:flex;flex-wrap:wrap;gap:6px}
      #om-adj-box .adj-chip{padding:7px 11px;border-radius:999px;border:1.5px solid #ffffff24;background:#0a0e1b;color:#c3cde6;
        font:900 9.8px/1 inherit;letter-spacing:.09em;cursor:pointer}
      #om-adj-box .adj-chip.on{border-color:#00E5FF;background:rgba(0,229,255,.18);color:#fff;box-shadow:0 0 14px -4px #00E5FF}
      @media (max-height:540px) and (min-width:600px){
        #om-adj-box{width:min(760px,96vw);padding:11px 14px;gap:8px;border-radius:16px}
        #om-adj-box .adj-hd b{font-size:14px}
        #om-adj-box .adj-x{padding:5px 11px;font-size:10px}
        #om-adj-box .adj-grid{display:grid;grid-template-columns:1.05fr 1fr;gap:12px;align-items:start}
        #om-adj-box .adj-col{gap:7px}
        #om-adj-box .adj-status{padding:8px 10px}
        #om-adj-box .adj-bgpill{padding:6px 9px;font-size:9.3px}
        #om-adj-box .adj-mainbtn{padding:10px 12px;font-size:11.5px}
        #om-adj-box .adj-act{padding:8px 5px;font-size:9.5px}
        #om-adj-box .adj-chip{padding:6px 9px;font-size:9.2px}
      }
    `;
    document.head.appendChild(s);
  }

  async function refreshStatus() {
    try {
      const st = await fetch('/api/autodj').then(r => r.json());
      if (st && typeof st.enabled === 'boolean') lastStatus = st;
    } catch {}
    updateModalUi();
    updateTopbarPill();
    return lastStatus;
  }

  function updateTopbarPill() {
    const pill = document.getElementById('om-adj-top-pill');
    if (!pill) return;
    pill.classList.toggle('on', !!lastStatus.enabled);
    pill.textContent = lastStatus.enabled
      ? `🎧 AUTO-DJ · ${Math.max(1, Math.round(lastStatus.nextMoveInSec || 0))}s`
      : '🎧 AUTO-DJ';
  }

  function updateModalUi() {
    if (!layer) return;
    const on = !!lastStatus.enabled;
    const dot = layer.querySelector('#adj-dot');
    const stMain = layer.querySelector('#adj-st-main');
    const stSub = layer.querySelector('#adj-st-sub');
    const toggleBtn = layer.querySelector('#adj-toggle');
    const bgPill = layer.querySelector('#adj-bgpill');
    if (dot) dot.classList.toggle('on', on);
    if (stMain) stMain.textContent = on ? `LIVE · ${String(lastStatus.phase || 'MIXING').toUpperCase()}` : 'AUTO-DJ OFF';
    if (stSub) stSub.textContent = on
      ? `Next evolution in ${Math.max(0, Math.round(lastStatus.nextMoveInSec || 0))}s · ${lastStatus.movesCount || 0} transitions mixed`
      : 'Continuously builds & evolves harmonic 4–5 card mixes automatically';
    if (toggleBtn) {
      toggleBtn.textContent = on ? '⏹ STOP AUTO-DJ' : '▶ START ENDLESS AUTO-DJ';
      toggleBtn.classList.toggle('stop', on);
    }
    const isMobile = !(window.OMSettings && window.OMSettings()?.isDesktop);
    if (bgPill) {
      bgPill.style.display = isMobile ? '' : 'none';
      bgPill.textContent = on
        ? '🔒 BACKGROUND PLAY ACTIVE — keeps mixing with screen off or in other apps + Pixel lock-screen media controls!'
        : '📱 On Mobile: enabling Auto-DJ keeps music playing with the screen off & shows Pixel lock-screen media controls.';
    }
    layer.querySelectorAll('[data-pace]').forEach(b => b.classList.toggle('on', Number(b.dataset.pace) === Number(lastStatus.paceBars || 16)));
    layer.querySelectorAll('[data-genre]').forEach(b => b.classList.toggle('on', b.dataset.genre === (lastStatus.genre || 'all')));
  }

  function close() {
    if (pollId) { clearInterval(pollId); pollId = 0; }
    if (layer) { layer.remove(); layer = null; }
  }

  function open() {
    ensureStyle();
    close();
    layer = document.createElement('div');
    layer.id = 'om-adj-layer';
    layer.innerHTML = `
      <div id="om-adj-box">
        <div class="adj-hd">
          <b>🎧 ENDLESS AUTO-DJ</b>
          <button type="button" class="adj-x" id="adj-close">✕ CLOSE</button>
        </div>
        <div class="adj-grid">
          <div class="adj-col">
            <div class="adj-status">
              <div class="adj-dot" id="adj-dot"></div>
              <div class="adj-stx">
                <b id="adj-st-main">AUTO-DJ OFF</b>
                <small id="adj-st-sub">Loading status…</small>
              </div>
            </div>
            <div class="adj-bgpill" id="adj-bgpill"></div>
            <button type="button" class="adj-mainbtn" id="adj-toggle">▶ START ENDLESS AUTO-DJ</button>
            <div class="adj-acts">
              <button type="button" class="adj-act cy" id="adj-next">⏭ NEXT MIX</button>
              <button type="button" class="adj-act" id="adj-swap">🔀 SWAP 1</button>
              <button type="button" class="adj-act gd" id="adj-save">★ SAVE MIX</button>
            </div>
          </div>
          <div class="adj-col">
            <div class="adj-sec">TRANSITION PACE</div>
            <div class="adj-chips">
              ${PACES.map(p => `<button type="button" class="adj-chip" data-pace="${p.bars}">${p.label}</button>`).join('')}
            </div>
            <div class="adj-sec" style="margin-top:4px">VIBE / GENRE FOCUS</div>
            <div class="adj-chips">
              ${GENRES.map(g => `<button type="button" class="adj-chip" data-genre="${g.id}">${g.label}</button>`).join('')}
            </div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(layer);

    layer.onclick = ev => { if (ev.target === layer) close(); };
    layer.querySelector('#adj-close').onclick = close;
    layer.querySelector('#adj-toggle').onclick = async () => {
      const wantOn = !lastStatus.enabled;
      const res = await postJson('/api/autodj', { enabled: wantOn, paceBars: lastStatus.paceBars, genre: lastStatus.genre }).then(r => r.json()).catch(() => null);
      if (res) lastStatus = res;
      updateModalUi(); updateTopbarPill();
      if (wantOn && window.__menu) { window.__menu = null; }
      window.OMToast?.(wantOn ? '🎧 AUTO-DJ STARTED!' : '⏹ AUTO-DJ STOPPED');
    };
    layer.querySelector('#adj-next').onclick = async () => {
      const res = await postJson('/api/autodj/next', {}).then(r => r.json()).catch(() => null);
      if (res) lastStatus = res;
      updateModalUi(); updateTopbarPill();
      window.OMToast?.('⏭ DROPPED A FRESH AUTO-DJ MIX!');
    };
    layer.querySelector('#adj-swap').onclick = async () => {
      const res = await postJson('/api/autodj/swap', {}).then(r => r.json()).catch(() => null);
      if (res) lastStatus = res;
      updateModalUi(); updateTopbarPill();
      window.OMToast?.('🔀 SWAPPED STEM!');
    };
    layer.querySelector('#adj-save').onclick = async () => {
      const res = await postJson('/api/mixes/save', {}).then(r => r.json()).catch(() => null);
      window.OMToast?.(res?.ok ? '★ SAVED AUTO-DJ MIX!' : (res?.error || 'Add cards first'));
    };
    layer.querySelectorAll('[data-pace]').forEach(btn => {
      btn.onclick = async () => {
        const res = await postJson('/api/autodj', { paceBars: Number(btn.dataset.pace) }).then(r => r.json()).catch(() => null);
        if (res) lastStatus = res;
        updateModalUi(); updateTopbarPill();
      };
    });
    layer.querySelectorAll('[data-genre]').forEach(btn => {
      btn.onclick = async () => {
        const res = await postJson('/api/autodj', { genre: btn.dataset.genre }).then(r => r.json()).catch(() => null);
        if (res) lastStatus = res;
        updateModalUi(); updateTopbarPill();
      };
    });

    updateModalUi();
    refreshStatus();
    pollId = setInterval(refreshStatus, 1200);
  }

  // Keep lightweight background sync for topbar pill
  setInterval(() => {
    if (document.getElementById('om-adj-top-pill')) refreshStatus();
  }, 2500);

  window.OMAutoDj = { open, close, refreshStatus, isEnabled: () => !!lastStatus.enabled, isOpen: () => !!layer };
})();
