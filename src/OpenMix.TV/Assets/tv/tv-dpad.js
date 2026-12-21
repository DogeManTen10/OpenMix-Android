(() => {
  'use strict';
  if (window.__omTvDpadInstalled) return;
  window.__omTvDpadInstalled = true;

  // Lightweight TV focus ring + Chromecast GPU boost CSS (zero box-shadows / heavy blurs)
  const style = document.createElement('style');
  style.textContent = `
    #om-tv-ring {
      position: fixed;
      z-index: 999999;
      pointer-events: none;
      border: 3.5px solid #24e5ff;
      border-radius: 10px;
      display: none;
    }
    #om-tv-stage-chip {
      position: fixed;
      top: 10px;
      right: 12px;
      z-index: 999998;
      padding: 6px 14px;
      border-radius: 999px;
      background: rgba(10, 14, 24, 0.94);
      border: 1.5px solid #24e5ff;
      color: #24e5ff;
      font: 800 11px/1 'Segoe UI', Roboto, sans-serif;
      letter-spacing: 0.14em;
      pointer-events: auto;
      cursor: pointer;
    }
    *, *::before, *::after {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
  `;
  document.head.appendChild(style);

  const ring = document.createElement('div');
  ring.id = 'om-tv-ring';
  document.body.appendChild(ring);

  const chip = document.createElement('button');
  chip.id = 'om-tv-stage-chip';
  chip.textContent = 'MENU ▸ 4K TV STAGE';
  chip.addEventListener('click', () => {
    if (window.OMTv && typeof window.OMTv.openTvStage === 'function') window.OMTv.openTvStage();
  });
  document.body.appendChild(chip);

  const FOCUS_SELECTOR = 'button,a[href],input[type="range"],input[type="checkbox"],select,[data-a],[role="button"]';
  let focusedEl = null;

  function isFastVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.id === 'om-tv-stage-chip') return true;
    // Fast layout check without expensive getComputedStyle() recalc
    if (el.offsetParent === null && el.tagName !== 'BODY') return false;
    return el.offsetWidth >= 14 && el.offsetHeight >= 14;
  }

  function getCandidates() {
    const raw = document.querySelectorAll(FOCUS_SELECTOR);
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      if (isFastVisible(raw[i])) out.push(raw[i]);
    }
    return out;
  }

  function positionRing() {
    if (!focusedEl || !isFastVisible(focusedEl)) {
      ring.style.display = 'none';
      return;
    }
    const r = focusedEl.getBoundingClientRect();
    ring.style.display = 'block';
    ring.style.left = Math.max(0, r.left - 3) + 'px';
    ring.style.top = Math.max(0, r.top - 3) + 'px';
    ring.style.width = (r.width + 6) + 'px';
    ring.style.height = (r.height + 6) + 'px';
  }

  function focusElement(el) {
    focusedEl = el;
    if (el) {
      try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { }
    }
    positionRing();
  }

  function ensureFocus() {
    if (focusedEl && isFastVisible(focusedEl)) {
      positionRing();
      return focusedEl;
    }
    const list = getCandidates();
    for (let i = 0; i < list.length; i++) {
      if (list[i].id !== 'om-tv-stage-chip') {
        focusElement(list[i]);
        return list[i];
      }
    }
    return null;
  }

  function moveSpatial(dir) {
    const list = getCandidates();
    if (!list.length) return;
    if (!focusedEl || !isFastVisible(focusedEl)) {
      focusElement(list[0]);
      return;
    }
    const r = focusedEl.getBoundingClientRect();
    const cx = r.left + r.width * 0.5;
    const cy = r.top + r.height * 0.5;
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < list.length; i++) {
      const el = list[i];
      if (el === focusedEl) continue;
      const b = el.getBoundingClientRect();
      if (b.width < 12 || b.height < 12) continue;
      const dx = (b.left + b.width * 0.5) - cx;
      const dy = (b.top + b.height * 0.5) - cy;

      if (dir === 'left' && dx >= -8) continue;
      if (dir === 'right' && dx <= 8) continue;
      if (dir === 'up' && dy >= -8) continue;
      if (dir === 'down' && dy <= 8) continue;

      const primary = (dir === 'left' || dir === 'right') ? Math.abs(dx) : Math.abs(dy);
      const cross = (dir === 'left' || dir === 'right') ? Math.abs(dy) : Math.abs(dx);
      const score = primary + cross * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    if (best) focusElement(best);
  }

  window.__tvKey = key => {
    if (key === 'menu') {
      if (window.OMTv && typeof window.OMTv.openTvStage === 'function') window.OMTv.openTvStage();
      return;
    }

    if (key === 'back') {
      if (window.__omBack && window.__omBack()) {
        setTimeout(ensureFocus, 80);
        return;
      }
      const backBtn = document.querySelector(
        '[data-a="f-info-x"],[data-a="tv-x"],[data-a="hs-x"],[data-a="bd-close"],[data-a="pz-close"],[data-a="mn-go"][data-to],img[data-a="db-back"],img[data-a="cl-back"],img[data-a="mx-back"],img[data-a="mn-close"],[data-a="pause"]'
      );
      if (backBtn && isFastVisible(backBtn)) {
        backBtn.click();
        setTimeout(ensureFocus, 100);
      } else if (window.OMTv && typeof window.OMTv.openTvStage === 'function') {
        window.OMTv.openTvStage();
      }
      return;
    }

    if (key === 'playpause') {
      const dm = document.querySelector('[data-a="dropmix"],[data-a="f-dm"],[data-a="dm"]');
      if (dm) dm.click();
      return;
    }

    const cur = ensureFocus();
    if (!cur) return;

    if (cur.tagName === 'INPUT' && cur.type === 'range' && (key === 'left' || key === 'right')) {
      const min = parseFloat(cur.min || '0');
      const max = parseFloat(cur.max || '100');
      const step = parseFloat(cur.step || '0') || (max - min) / 20;
      const val = parseFloat(cur.value || '0') + (key === 'right' ? step : -step);
      cur.value = String(Math.max(min, Math.min(max, val)));
      cur.dispatchEvent(new Event('input', { bubbles: true }));
      cur.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    if (key === 'up' || key === 'down' || key === 'left' || key === 'right') {
      moveSpatial(key);
      return;
    }

    if (key === 'ok') {
      cur.click();
      setTimeout(ensureFocus, 110);
    }
  };

  window.addEventListener('resize', positionRing);
  setTimeout(ensureFocus, 250);
})();
