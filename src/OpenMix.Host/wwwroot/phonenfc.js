// OpenMix Mobile — Pixel Fold Phone NFC Card Scanner & Writer (Play Locally OR Beam Live to Windows PC!)
(() => {
  let layer = null;
  let status = null;
  let catalog = null;
  let search = '';
  let pollId = 0;

  const TYPE_COL = { Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Fx: '#C64BFF', Wild: '#FFFFFF' };

  function postJson(url, body) {
    if (window.OMPost) return window.OMPost(url, body);
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  }
  function esc(s) {
    return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function ensureStyle() {
    if (document.getElementById('om-nfc-style')) return;
    const s = document.createElement('style');
    s.id = 'om-nfc-style';
    s.textContent = `
      #om-nfc-layer{position:fixed;inset:0;z-index:9610;background:#070910;color:#fff;font-family:var(--o-avenir,system-ui,sans-serif);
        display:flex;flex-direction:column;overflow:hidden}
      #om-nfc-layer .nf-hd{display:flex;align-items:center;gap:10px;padding:12px 16px;background:#111420;border-bottom:1px solid #ffffff1c;flex-wrap:wrap}
      #om-nfc-layer .nf-hd b{font:900 16px/1 inherit;letter-spacing:.14em;flex:1}
      #om-nfc-layer .nf-btn{padding:8px 14px;border-radius:999px;border:1.5px solid #ffffff36;background:#1a1e2c;color:#fff;
        font:900 11.5px/1 inherit;letter-spacing:.1em;cursor:pointer}
      #om-nfc-layer .nf-btn:active{transform:scale(.95)}
      #om-nfc-layer .nf-btn.on{border-color:#00E5FF;color:#00E5FF;background:rgba(0,229,255,.14)}
      #om-nfc-layer .nf-btn.pri{background:#fff;color:#000;border-color:#fff}
      #om-nfc-layer .nf-btn.bad{border-color:#ff4d5a;color:#ff8a93}
      #om-nfc-layer .nf-body{flex:1;min-height:0;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:14px}
      #om-nfc-layer .nf-banner{padding:14px 16px;border-radius:16px;background:#121726;border:2px solid #50B04888;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
      #om-nfc-layer .nf-banner.waiting{border-color:#FFF100;background:rgba(255,241,0,.12);animation:nf-pulse 1s ease-in-out infinite alternate}
      @keyframes nf-pulse{to{box-shadow:0 0 26px rgba(255,241,0,.45)}}
      #om-nfc-layer .nf-banner .tx{flex:1;min-width:200px}
      #om-nfc-layer .nf-banner .tx b{display:block;font-size:14px;letter-spacing:.1em}
      #om-nfc-layer .nf-banner .tx small{display:block;font-size:11.5px;color:#aeb8d0;margin-top:4px;line-height:1.35}
      #om-nfc-layer .nf-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      #om-nfc-layer .nf-sec{font:900 11px/1 inherit;letter-spacing:.16em;color:#8f9ab4;margin-top:4px}
      #om-nfc-layer .nf-list{display:flex;flex-direction:column;gap:8px}
      #om-nfc-layer .nf-item{display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:12px;background:#121520;border:1.5px solid #ffffff1c}
      #om-nfc-layer .nf-item img{width:46px;height:46px;border-radius:8px;object-fit:cover;background:#000;flex:none}
      #om-nfc-layer .nf-item .meta{flex:1;min-width:0}
      #om-nfc-layer .nf-item .meta b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-nfc-layer .nf-item .meta small{display:block;font-size:11px;color:#8fa0bf;margin-top:2px}
      #om-nfc-layer .nf-search{width:100%;padding:10px 14px;border-radius:12px;border:1.5px solid #ffffff28;background:#0d1018;color:#fff;font:600 14px/1.2 inherit;outline:none;box-sizing:border-box}
      #om-nfc-layer .nf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}
      #om-nfc-layer .nf-card{background:#121522;border:1.5px solid #ffffff1c;border-radius:10px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column}
      #om-nfc-layer .nf-card:active{transform:scale(.96)}
      #om-nfc-layer .nf-card img{width:100%;aspect-ratio:1/1;object-fit:cover;display:block;background:#000}
      #om-nfc-layer .nf-card .bar{height:4px}
      #om-nfc-layer .nf-card .cm{padding:6px 7px}
      #om-nfc-layer .nf-card .cm b{display:block;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-nfc-layer .nf-card .cm span{display:block;font-size:10px;color:#9aa4bc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    `;
    document.head.appendChild(s);
  }

  async function refresh() {
    try {
      const r = await fetch('/api/nfc/status');
      if (r.ok) status = await r.json();
    } catch {}
    if (!catalog) {
      try { catalog = await fetch('/api/cards').then(r => r.json()); } catch {}
    }
    render();
  }

  function render() {
    if (!layer) return;
    const st = status || { available: true, enabled: true, beamToPc: false, pcConnected: false, targetSlot: -1, pendingBindCid: '', bindings: [] };
    const pendCard = st.pendingBindCid && catalog ? catalog.find(c => c.cid === st.pendingBindCid) : null;
    const bindings = st.bindings || [];

    const q = search.trim().toLowerCase();
    const filtered = (catalog || []).filter(c => !q || (c.name || '').toLowerCase().includes(q) || (c.artist || '').toLowerCase().includes(q) || (c.type || '').toLowerCase().includes(q)).slice(0, 60);

    layer.innerHTML = `
      <div class="nf-hd">
        <b>📡 PHONE NFC CARDS</b>
        <button class="nf-btn" id="nf-close">✕ CLOSE</button>
      </div>
      <div class="nf-body">
        <div class="nf-banner${st.pendingBindCid ? ' waiting' : ''}">
          <div class="tx">
            ${st.pendingBindCid
              ? `<b>HOLD NFC TAG TO BACK OF PHONE TO BIND: ${esc(pendCard ? pendCard.name : st.pendingBindCid)}</b><small>Tap any NTAG213/215/216 sticker, custom printed card, or NFC card now! Both writable &amp; read-only tags work.</small>`
              : `<b>${st.enabled ? '🟢 NFC READER ACTIVE — TAP ANY BOUND CARD TO PLAY' : '⚠️ ENABLE NFC IN ANDROID SETTINGS'}</b><small>Works with any standard NTAG213/215/216 sticker, Amiibo, or keycard (pair with Print 63×88mm to make custom physical cards!). Note: official Hasbro DropMix cards use proprietary ISO 18000-3 Mode 3 RFID which only the DropMix board can read.</small>`}
          </div>
          ${st.pendingBindCid ? `<button class="nf-btn bad" id="nf-cancel-bind">CANCEL BIND</button>` : ''}
        </div>

        <div class="nf-row">
          <button class="nf-btn${st.beamToPc ? ' on' : ''}" id="nf-beam">${st.beamToPc ? '🖥️ BEAM TO PC: ON' : '📱 PLAY ON PHONE'}${st.pcConnected ? ` (${esc(st.pcName || 'PC')})` : ' (PC OFFLINE)'}</button>
          <span style="font:800 11px/1 inherit;letter-spacing:.12em;color:#8f9ab4;margin-left:6px">TARGET SLOT:</span>
          ${[-1, 0, 1, 2, 3, 4].map(s => `<button class="nf-btn${st.targetSlot === s ? ' on' : ''}" data-nfslot="${s}">${s < 0 ? 'AUTO' : 'SLOT ' + (s + 1)}</button>`).join('')}
        </div>

        <div class="nf-sec">BOUND NFC CARDS (${bindings.length})</div>
        <div class="nf-list">
          ${bindings.length ? bindings.map(b => `
            <div class="nf-item">
              <img src="/art/${encodeURIComponent(b.image || '')}" alt="">
              <div class="meta">
                <b>${esc(b.name || b.cid)}</b>
                <small>${esc(b.artist || '')} · ${esc(b.type || '')} · UID ${esc((b.uid || '').slice(-8))}</small>
              </div>
              <button class="nf-btn" data-nfprint="${esc(b.cid)}">🖨 PRINT</button>
              <button class="nf-btn bad" data-nfunbind="${esc(b.uid)}">×</button>
            </div>`).join('') : '<div style="font-size:12px;color:#7f8aa6">No NFC cards bound yet. Tap any card below and hold an NFC sticker/tag to the back of your Pixel Fold!</div>'}
        </div>

        <div class="nf-sec">TAP A CARD TO WRITE / BIND TO AN NFC TAG</div>
        <input class="nf-search" id="nf-search" type="search" placeholder="Search 440 songs, artists, Wild, Lead, Bass…" value="${esc(search)}">
        <div class="nf-grid">
          ${filtered.map(c => `
            <div class="nf-card" data-nfbind="${esc(c.cid)}">
              <img src="/art/${encodeURIComponent(c.image || '')}" loading="lazy" alt="">
              <div class="bar" style="background:${TYPE_COL[c.type] || '#fff'}"></div>
              <div class="cm"><b>${esc(c.name)}</b><span>${esc(c.artist)}</span></div>
            </div>`).join('')}
        </div>
      </div>`;

    layer.querySelector('#nf-close').onclick = close;
    const cancelBtn = layer.querySelector('#nf-cancel-bind');
    if (cancelBtn) cancelBtn.onclick = () => postJson('/api/nfc/config', { pendingBindCid: '' }).then(refresh);
    layer.querySelector('#nf-beam').onclick = () => postJson('/api/nfc/config', { beamToPc: !st.beamToPc }).then(refresh);
    layer.querySelectorAll('[data-nfslot]').forEach(b => {
      b.onclick = () => postJson('/api/nfc/config', { targetSlot: Number(b.dataset.nfslot) }).then(refresh);
    });
    layer.querySelectorAll('[data-nfunbind]').forEach(b => {
      b.onclick = () => postJson('/api/nfc/unbind', { uid: b.dataset.nfunbind }).then(refresh);
    });
    layer.querySelectorAll('[data-nfprint]').forEach(b => {
      b.onclick = () => {
        const card = (catalog || []).find(x => x.cid === b.dataset.nfprint);
        if (card) window.OMCardPrinter?.open(card);
      };
    });
    layer.querySelectorAll('[data-nfbind]').forEach(cardEl => {
      cardEl.onclick = () => {
        const cid = cardEl.dataset.nfbind;
        postJson('/api/nfc/config', { pendingBindCid: cid }).then(refresh);
      };
    });
    const inp = layer.querySelector('#nf-search');
    if (inp) {
      inp.oninput = ev => { search = ev.target.value; render(); };
      if (search) { inp.focus(); inp.setSelectionRange(search.length, search.length); }
    }
  }

  function open(preselectCid) {
    ensureStyle();
    close();
    layer = document.createElement('div');
    layer.id = 'om-nfc-layer';
    document.body.appendChild(layer);
    if (preselectCid) {
      postJson('/api/nfc/config', { pendingBindCid: preselectCid }).then(refresh);
    } else {
      refresh();
    }
    pollId = setInterval(() => { if (layer) refresh(); }, 2500);
  }

  function close() {
    if (pollId) { clearInterval(pollId); pollId = 0; }
    if (status && status.pendingBindCid) postJson('/api/nfc/config', { pendingBindCid: '' }).catch(() => {});
    if (layer) { layer.remove(); layer = null; }
  }

  function onTagEvent(ev) {
    if (!ev) return;
    if (ev.message) window.OMToast?.(ev.message);
    if (layer) refresh();
  }

  window.OMPhoneNfc = {
    open: () => open(''),
    openForCard: c => open((c && c.cid) || ''),
    close,
    isOpen: () => !!layer,
    onTagEvent,
  };
})();
