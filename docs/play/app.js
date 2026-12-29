import { BUILTIN_CARDS, CIRCLE_KEYS, KEY_NAMES, OpenMixEngine, SLOT_RULES, TYPE_COLORS } from './engine.js';
import { WebNfcBoard } from './ble-board.js';
import { OpenMixStorage } from './storage.js';
import { importAssetZip, readCardsCatalogFromZip } from './zip-importer.js';

const $ = (id) => document.getElementById(id);

const engine = new OpenMixEngine();
const bleBoard = new WebNfcBoard();

// Resolve real imported audio loops from IndexedDB audioStore.
// Wild cards on dual slots (1 = Yellow/Red, 3 = Red/Blue, 5 = Blue/Green) return BOTH stems simultaneously!
const WILD_SLOT_PARTS = [
  ['lead', 'loop'], // Slot 1: Yellow + Red
  ['loop'],         // Slot 2: Red
  ['loop', 'beat'], // Slot 3: Red + Blue
  ['beat'],         // Slot 4: Blue
  ['beat', 'bass'], // Slot 5: Blue + Green
];

engine.audioResolver = async (card, slotIndex) => {
  const base = (card.audioKey || card.cid || card.imageKey || '').toLowerCase();
  if (!base) return [];
  if (card.type === 'wild') {
    const wanted = WILD_SLOT_PARTS[slotIndex] || ['lead'];
    const found = [];
    for (const pt of wanted) {
      const key = `${base}_${pt}`;
      const blob = await OpenMixStorage.getAudioBlob(key);
      if (blob) found.push({ key, part: pt, blob });
    }
    if (found.length > 0) return found;
    // Fallback to any available Wild part if one was missing
    for (const pt of ['lead', 'loop', 'beat', 'bass']) {
      const key = `${base}_${pt}`;
      const blob = await OpenMixStorage.getAudioBlob(key);
      if (blob) return [{ key, part: pt, blob }];
    }
  }
  const direct = await OpenMixStorage.getAudioBlob(base);
  if (direct) return [{ key: base, part: card.type || 'loop', blob: direct }];
  if (card.imageKey && card.imageKey !== base) {
    const k = card.imageKey.toLowerCase();
    const b = await OpenMixStorage.getAudioBlob(k);
    if (b) return [{ key: k, part: card.type || 'loop', blob: b }];
  }
  return [];
};

engine.stingerResolver = async (card) => {
  const base = (card.audioKey || card.cid || '').toLowerCase();
  if (!base) return null;
  return await OpenMixStorage.getAudioBlob(`${base}_stinger`);
};

engine.onMasterChanged = () => {
  syncTempoKeyUi();
};

// Crisp vector instrument icons for Card Menu (right side) & Hand cards (Clash / Party / Puzzle)
function instrumentSvg(kind) {
  const k = String(kind || '').toLowerCase();
  if (k.includes('vox') || k.includes('voc') || k.includes('mic') || k.includes('lead')) {
    return `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0h-2a5 5 0 0 1-10 0H5zm6 8v4h2v-4h-2z"/></svg>`;
  }
  if (k.includes('drum') || k.includes('beat') || k.includes('perc')) {
    return `<svg viewBox="0 0 24 24" fill="currentColor"><ellipse cx="12" cy="8" rx="8" ry="3.5"/><path d="M4 9.5v6.5c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V9.5c-1.8 1.3-4.8 2-8 2s-6.2-.7-8-2z"/></svg>`;
  }
  if (k.includes('bass')) {
    return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.5 3.5l-4.2 4.2a4.8 4.8 0 0 0-6.6 6.6l-3.2 3.2 1.4 1.4 3.2-3.2a4.8 4.8 0 0 0 6.6-6.6l4.2-4.2-1.4-1.4zM10.5 14a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"/></svg>`;
  }
  if (k.includes('guit')) {
    return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M20.3 3.7l-1.4-1.4-5.2 5.2a5 5 0 0 0-6.4 6.4c-.7 1.3-.5 3 .6 4.1 1.1 1.1 2.8 1.3 4.1.6a5 5 0 0 0 6.4-6.4l1.9-8.5zM10 15.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"/></svg>`;
  }
  if (k.includes('key') || k.includes('piano') || k.includes('synth') || k.includes('loop')) {
    return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 5h18v14H3V5zm2 2v10h3v-5H7V7H5zm5 0v5h1v5h2v-5h1V7h-4zm6 0v5h-1v5h4V7h-3z"/></svg>`;
  }
  if (k.includes('horn') || k.includes('brass') || k.includes('sax')) {
    return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 10v4h5l9 5V5l-9 5H3zm16.5 2c0-1.8-.9-3.3-2.2-4.2v8.4c1.3-.9 2.2-2.4 2.2-4.2z"/></svg>`;
  }
  if (k.includes('str') || k.includes('viol')) {
    return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3l3 5-2 2 3 5-4 6-4-6 3-5-2-2 3-5z"/></svg>`;
  }
  if (k.includes('fx')) {
    return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L4 14h6l-1 8 11-12h-6l-1-8z"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.5A3.5 3.5 0 1 0 14 17V7h5V3h-7z"/></svg>`;
}

function getCardInstrumentMeta(card) {
  if (!card) return { label: '', html: '' };
  if (card.type === 'wild') {
    const parts = (card.instruments && card.instruments.length) ? card.instruments.slice(0, 4) : ['vocals', 'synth', 'drums', 'bass'];
    const cols = ['#FFF100', '#EB0C6D', '#00BFF3', '#50B048'];
    return {
      label: 'ALL 4',
      html: parts.map((p, i) => `<span style="color:${cols[i % 4]};display:inline-flex">${instrumentSvg(p)}</span>`).join(''),
    };
  }
  const raw = (card.instruments && card.instruments[0]) || (
    card.type === 'lead' ? 'Vocals'
    : card.type === 'loop' ? 'Synth'
    : card.type === 'beat' ? 'Drums'
    : card.type === 'bass' ? 'Bass'
    : card.type === 'fx' ? 'FX'
    : 'Instrument'
  );
  const clean = raw.replace(/^inst_/i, '').replace(/_/g, ' ');
  const col = TYPE_COLORS[card.type] || '#fff';
  return {
    label: clean,
    html: `<span style="color:${col};display:inline-flex">${instrumentSvg(clean)}</span><span>${escapeHtml(clean)}</span>`,
  };
}

let customCards = [];
let packCards = [];
let ctiBindings = {};
let savedMixes = [];
let selectedSlot = 0;
let tickerSlot = -1; // Tracks most recently played slot for the centered Freestyle ticker below the board
let drawerAutoSlot = true; // true when opened via bottom CARDS button -> auto-places Yellow/Red/Blue/Green into matching color slot!
let autoDjTimer = null;
let autoDjOn = false;
let deferredInstall = null;
let lastUnmappedCti = 0;

// Freestyle Card Menu Filter State
const cardFilter = {
  query: '',
  type: 'all',
  level: 0, // 0 = any, 1..3
  pack: 'all',
  sort: 'default',
  fitsSlot: false,
};

// ObjectURL caches for ZIP-imported HD & thumbnail card artwork
const artUrlCache = new Map();
const artPending = new Set();

async function resolveArtUrl(imageKey, preferHd = true) {
  if (!imageKey) return null;
  const cacheKey = (preferHd ? 'hd:' : 'thumb:') + imageKey;
  if (artUrlCache.has(cacheKey)) return artUrlCache.get(cacheKey);
  let blob = await OpenMixStorage.getArtBlob(preferHd ? 'hd:' + imageKey : 'thumb:' + imageKey);
  if (!blob) blob = await OpenMixStorage.getArtBlob(preferHd ? 'thumb:' + imageKey : 'hd:' + imageKey);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  artUrlCache.set(cacheKey, url);
  return url;
}

function getCardArtSrc(card, preferHd = true) {
  if (!card) return '';
  if (card.imageKey) {
    const k1 = (preferHd ? 'hd:' : 'thumb:') + card.imageKey;
    const k2 = (preferHd ? 'thumb:' : 'hd:') + card.imageKey;
    if (artUrlCache.has(k1)) return artUrlCache.get(k1);
    if (artUrlCache.has(k2)) return artUrlCache.get(k2);
    if (!artPending.has(k1)) {
      artPending.add(k1);
      resolveArtUrl(card.imageKey, preferHd).then((u) => {
        artPending.delete(k1);
        if (u) {
          document.querySelectorAll(`img[data-artkey="${CSS.escape(card.imageKey)}"]`).forEach((img) => { img.src = u; });
        }
      });
    }
  }
  if (card.art) return card.art;
  return BUILTIN_CARDS.find((c) => c.type === card.type)?.art || BUILTIN_CARDS[0].art;
}

// ---- Exact GPU-Composited OPENMIX -> OM + DogeManTen Boot Splash ----
function bootSplash(force = false) {
  if (!force && sessionStorage.getItem('om-web-booted')) return;
  try { sessionStorage.setItem('om-web-booted', '1'); } catch { }
  const prev = document.getElementById('boot');
  if (prev) prev.remove();

  const el = document.createElement('div');
  el.id = 'boot';
  el.innerHTML = `<style>
    #boot { position: fixed; inset: 0; z-index: 9999; display: flex; flex-direction: column; align-items: center; justify-content: center; cursor: pointer; overflow: hidden; contain: strict; }
    #boot .bt-bg { position: absolute; inset: 0; background: #000; will-change: opacity; }
    #boot .bt-bg::after { content: ""; position: absolute; inset: 0;
      background-image: radial-gradient(rgba(255,255,255,.15) 2px, transparent 2.6px);
      background-size: 16px 16px;
      -webkit-mask-image: radial-gradient(ellipse 68% 58% at 50% 48%, #000 0%, #0009 46%, transparent 82%);
      mask-image: radial-gradient(ellipse 68% 58% at 50% 48%, #000 0%, #0009 46%, transparent 82%); }
    #boot .bt-stage { position: relative; z-index: 1; width: min(76vw, 820px); height: min(26vh, 210px); display: grid; place-items: center; }
    #boot .bt-word { position: absolute; width: 100%; height: auto; opacity: 0; will-change: transform, opacity; transform: translate3d(0,0,0) scale3d(.94,.94,1); }
    #boot .bt-ring { position: absolute; width: 54px; height: 54px; opacity: 0; will-change: transform, opacity; }
    #boot .bt-om-wrap { position: relative; width: min(36vw, 310px); height: min(20vh, 175px); display: grid; place-items: center; pointer-events: none; }
    #boot .bt-part { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; will-change: transform, opacity; }
    #boot .bt-studio { position: relative; z-index: 1; margin-top: min(3.4vh, 28px); display: flex; align-items: center; justify-content: center; gap: 0.08em;
      font-family: 'Avenir Next', system-ui, sans-serif; font-weight: 900; font-size: min(4.2vh, 34px); letter-spacing: .16em; color: #fff;
      opacity: 0; will-change: transform, opacity; }
    #boot .bt-vo { display: inline-block; width: 0.86em; height: 0.86em; vertical-align: -0.08em; margin: 0 0.06em 0 -0.06em; }

    #boot.run .bt-bg      { animation: bt-bg 4.4s linear forwards; }
    #boot.run .bt-word    { animation: bt-word 4.4s cubic-bezier(.22,1,.36,1) forwards; }
    #boot.run .bt-ring    { animation: bt-ring 4.4s linear forwards; }
    #boot.run .bt-o-g1    { animation: bt-o-g1 4.4s cubic-bezier(.22,1,.36,1) forwards; }
    #boot.run .bt-m-g1    { animation: bt-m-g1 4.4s cubic-bezier(.22,1,.36,1) forwards; }
    #boot.run .bt-o-g2    { animation: bt-o-g2 4.4s cubic-bezier(.22,1,.36,1) forwards; }
    #boot.run .bt-m-g2    { animation: bt-m-g2 4.4s cubic-bezier(.22,1,.36,1) forwards; }
    #boot.run .bt-o-main  { animation: bt-o-main 4.4s cubic-bezier(.22,1,.36,1) forwards; }
    #boot.run .bt-m-main  { animation: bt-m-main 4.4s cubic-bezier(.22,1,.36,1) forwards; }
    #boot.run .bt-studio  { animation: bt-studio 4.4s cubic-bezier(.22,1,.36,1) forwards; }

    @keyframes bt-bg { 0%, 84% { opacity: 1; } 100% { opacity: 0; } }
    @keyframes bt-word {
      0% { opacity: 0; transform: translate3d(0, 6px, 0) scale3d(.94,.94,1); }
      14%, 36% { opacity: 1; transform: translate3d(0, 0, 0) scale3d(1,1,1); }
      43%, 53% { opacity: .36; transform: translate3d(0, 0, 0) scale3d(.99,.99,1); }
      60%, 100% { opacity: 0; transform: translate3d(0, 0, 0) scale3d(.28,.92,1); }
    }
    @keyframes bt-ring {
      0%, 38% { opacity: 0; transform: rotate(0deg) scale3d(.85,.85,1); }
      43% { opacity: .95; transform: rotate(90deg) scale3d(1,1,1); }
      53% { opacity: .95; transform: rotate(360deg) scale3d(1,1,1); }
      58%, 100% { opacity: 0; transform: rotate(460deg) scale3d(.7,.7,1); }
    }
    @keyframes bt-o-g1 { 0%, 54% { opacity: 0; transform: translate3d(-58%,0,0) scale3d(.96,.96,1); } 61% { opacity: .92; transform: translate3d(-24%,0,0) scale3d(1,1,1); } 68%, 100% { opacity: 0; transform: translate3d(0,0,0); } }
    @keyframes bt-m-g1 { 0%, 54% { opacity: 0; transform: translate3d(58%,0,0) scale3d(.96,.96,1); } 61% { opacity: .92; transform: translate3d(24%,0,0) scale3d(1,1,1); } 68%, 100% { opacity: 0; transform: translate3d(0,0,0); } }
    @keyframes bt-o-g2 { 0%, 56% { opacity: 0; transform: translate3d(-44%,0,0); } 63% { opacity: .55; transform: translate3d(-12%,0,0); } 70%, 100% { opacity: 0; transform: translate3d(0,0,0); } }
    @keyframes bt-m-g2 { 0%, 56% { opacity: 0; transform: translate3d(44%,0,0); } 63% { opacity: .55; transform: translate3d(12%,0,0); } 70%, 100% { opacity: 0; transform: translate3d(0,0,0); } }
    @keyframes bt-o-main {
      0%, 55% { opacity: 0; transform: translate3d(-34%,0,0) scale3d(.95,.95,1); }
      63% { opacity: 1; transform: translate3d(1.2%,0,0) scale3d(1.03,1.03,1); }
      69%, 85% { opacity: 1; transform: translate3d(0,0,0) scale3d(1,1,1); }
      100% { opacity: 0; transform: translate3d(0,0,0) scale3d(1.14,1.14,1); }
    }
    @keyframes bt-m-main {
      0%, 55% { opacity: 0; transform: translate3d(34%,0,0) scale3d(.95,.95,1); }
      63% { opacity: 1; transform: translate3d(-1.2%,0,0) scale3d(1.03,1.03,1); }
      69%, 85% { opacity: 1; transform: translate3d(0,0,0) scale3d(1,1,1); }
      100% { opacity: 0; transform: translate3d(0,0,0) scale3d(1.14,1.14,1); }
    }
    @keyframes bt-studio {
      0% { opacity: 0; transform: translate3d(0,10px,0); }
      14%, 36% { opacity: 1; transform: translate3d(0,0,0); }
      43%, 53% { opacity: .45; transform: translate3d(0,0,0); }
      62%, 83% { opacity: 1; transform: translate3d(0,0,0); }
      94%, 100% { opacity: 0; transform: translate3d(0,8px,0); }
    }
  </style>
  <div class="bt-bg"></div>
  <div class="bt-stage">
    <svg class="bt-word" viewBox="0 0 820 150" xmlns="http://www.w3.org/2000/svg" aria-label="OPENMIX">
      <defs>
        <linearGradient id="bt-grad-word" x1="0%" y1="45%" x2="100%" y2="55%">
          <stop offset="0%" stop-color="#FFF100"/><stop offset="18%" stop-color="#FFA600"/>
          <stop offset="36%" stop-color="#EB0C6D"/><stop offset="53%" stop-color="#8A4BFF"/>
          <stop offset="70%" stop-color="#00BFF3"/><stop offset="86%" stop-color="#19B58C"/>
          <stop offset="100%" stop-color="#50B048"/>
        </linearGradient>
      </defs>
      <text x="410" y="118" text-anchor="middle" fill="url(#bt-grad-word)"
        font-family="Avenir Next, Montserrat, Arial Black, sans-serif" font-weight="900" font-size="136" letter-spacing="-4">OPENMIX</text>
    </svg>
    <svg class="bt-ring" viewBox="0 0 64 64" fill="none">
      <circle cx="32" cy="32" r="24" stroke="rgba(255,255,255,.22)" stroke-width="5"/>
      <path d="M32 8a24 24 0 0 1 24 24" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
    </svg>
    <div class="bt-om-wrap">
      <svg class="bt-part bt-o-g1" viewBox="0 0 320 180"><path fill="#FFFFFF" fill-rule="evenodd" d="M88 26c-38 0-68 28-68 64s30 64 68 64 68-28 68-64-30-64-68-64zm0 35c17 0 30 13 30 29s-13 29-30 29-30-13-30-29 13-29 30-29z"/></svg>
      <svg class="bt-part bt-m-g1" viewBox="0 0 320 180"><path fill="#FFFFFF" d="M116 152L178 28h40v54l38-54h42v124h-38V82l-38 56h-22V88l-38 64h-46z"/></svg>
      <svg class="bt-part bt-o-g2" viewBox="0 0 320 180"><path fill="#FF8C1A" fill-rule="evenodd" d="M88 26c-38 0-68 28-68 64s30 64 68 64 68-28 68-64-30-64-68-64zm0 35c17 0 30 13 30 29s-13 29-30 29-30-13-30-29 13-29 30-29z"/></svg>
      <svg class="bt-part bt-m-g2" viewBox="0 0 320 180"><path fill="#00BFF3" d="M116 152L178 28h40v54l38-54h42v124h-38V82l-38 56h-22V88l-38 64h-46z"/></svg>
      <svg class="bt-part bt-o-main" viewBox="0 0 320 180">
        <defs><linearGradient id="bt-go" x1="8%" y1="65%" x2="92%" y2="22%"><stop offset="0%" stop-color="#FFF100"/><stop offset="48%" stop-color="#FF8C1A"/><stop offset="100%" stop-color="#EB0C6D"/></linearGradient></defs>
        <path fill="url(#bt-go)" fill-rule="evenodd" d="M88 26c-38 0-68 28-68 64s30 64 68 64 68-28 68-64-30-64-68-64zm0 35c17 0 30 13 30 29s-13 29-30 29-30-13-30-29 13-29 30-29z"/>
      </svg>
      <svg class="bt-part bt-m-main" viewBox="0 0 320 180">
        <defs><linearGradient id="bt-gm" x1="0%" y1="55%" x2="100%" y2="45%"><stop offset="0%" stop-color="#00BFF3"/><stop offset="52%" stop-color="#35C4A0"/><stop offset="100%" stop-color="#50B048"/></linearGradient></defs>
        <path fill="url(#bt-gm)" d="M116 152L178 28h40v54l38-54h42v124h-38V82l-38 56h-22V88l-38 64h-46z"/>
      </svg>
    </div>
  </div>
  <div class="bt-studio">
    <span>D</span><svg class="bt-vo" viewBox="0 0 40 40" fill="none"><circle cx="20" cy="20" r="15" stroke="#fff" stroke-width="6"/><circle cx="20" cy="20" r="5.5" fill="#fff"/></svg><span>GEMANTEN</span>
  </div>`;
  document.body.appendChild(el);
  let finished = false;
  let timer = null;
  const done = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    el.remove();
  };
  el.onclick = done;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (finished) return;
    el.classList.add('run');
    timer = setTimeout(done, 4460);
  }));
}

// ---- Classic Game Mode State ----
let currentMode = 'freestyle'; // freestyle | clash | party | puzzle
let pickedHandCard = null;
let gameTimer = null;

const clash = {
  phase: 'lobby', // lobby | play | over
  targetScore: 21,
  redScore: 0,
  blueScore: 0,
  turn: 'red',
  actionsLeft: 2,
  owners: [null, null, null, null, null],
  hands: { red: [], blue: [] },
};

let partyTileSeq = 1;
const party = {
  phase: 'lobby', // lobby | play | over
  difficulty: 'normal', // easy | normal | hard
  score: 0,
  bestScore: 0,
  combo: 1,
  round: 1,
  maxRounds: 5,
  completed: 0,
  tiles: [],
  hand: [],
};

const puzzle = {
  phase: 'lobby', // lobby | play | over
  difficulty: 'normal', // normal | fever
  score: 0,
  bestScore: 0,
  playsLeft: 12,
  lives: 3,
  timerLeft: 18,
  timerLen: 18,
  lanes: [[], [], [], [], []],
  hand: [],
};

// ---- Helpers ----
let toastTimer = null;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2300);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Once a ZIP pack is imported, hide/remove all base OpenMix starter cards & synth audio!
function allCards() {
  return packCards.length > 0 ? [...customCards, ...packCards] : [...customCards, ...BUILTIN_CARDS];
}
function cardById(id) { return allCards().find((c) => c.id === id) || null; }

function randomCards(count, excludeFx = true) {
  const pool = allCards().filter((c) => !excludeFx || c.type !== 'fx');
  const out = [];
  for (let i = 0; i < count; i++) out.push(pool[Math.floor(Math.random() * pool.length)]);
  return out;
}

function pickBestSlotForCard(card) {
  if (!card) return selectedSlot;
  const prefs = {
    lead: [0],
    loop: [1, 2, 0],
    beat: [3, 2, 4],
    bass: [4],
    fx: [selectedSlot, 2, 0, 1, 3, 4],
    wild: [selectedSlot, 0, 2, 4, 1, 3],
  }[card.type] || [selectedSlot];
  // Prefer an empty matching color slot first; otherwise the primary slot for that color!
  for (const p of prefs) {
    if (!engine.slots[p]?.card) return p;
  }
  return prefs[0];
}

function formatCardKey(card) {
  const ki = OpenMixEngine.parseKeyIndex(card.key);
  if (ki < 0) return 'KEYLESS';
  const md = String(card.mode || '').trim().toLowerCase();
  return `${KEY_NAMES[ki]} ${md === 'major' ? 'MAJOR' : (md === 'minor' ? 'MINOR' : '')}`.trim();
}

function cardFitsSlot(card, slotIdx) {
  if (!card) return false;
  if (card.type === 'wild' || card.type === 'fx') return true;
  return SLOT_RULES[slotIdx].accepts.includes(card.type);
}

function slotColors(slotIndex) {
  const map = [
    ['linear-gradient(135deg,#FFF100 0%,#EB0C6D 100%)', '#FFF100', '#FF7B38', '#FFF100', '#EB0C6D'],
    ['linear-gradient(135deg,#EB0C6D 0%,#EB0C6D 100%)', '#EB0C6D', '#EB0C6D', '#EB0C6D', '#EB0C6D'],
    ['linear-gradient(135deg,#EB0C6D 0%,#00BFF3 100%)', '#00BFF3', '#8D72FF', '#EB0C6D', '#00BFF3'],
    ['linear-gradient(135deg,#00BFF3 0%,#00BFF3 100%)', '#00BFF3', '#00BFF3', '#00BFF3', '#00BFF3'],
    ['linear-gradient(135deg,#00BFF3 0%,#50B048 100%)', '#50B048', '#1AD8A8', '#00BFF3', '#50B048'],
  ];
  return map[slotIndex] || map[0];
}

// Wild cards adopt the exact color(s) of the slot they sit in (Yellow/Red, Red, Red/Blue, Blue, Blue/Green)!
function visualColorsForCardInSlot(card, slotIndex) {
  const [slotGrad, slotGlow, diagCol, c1, c2] = slotColors(slotIndex);
  if (!card) return { grad: slotGrad, glow: slotGlow, diag: diagCol, c1, c2, vuGrad: `linear-gradient(to top, ${slotGlow}, #ffffffdd)` };
  if (card.type === 'wild') {
    const vuGrad = c1 !== c2
      ? `linear-gradient(to top, ${c1}, ${c2})`
      : `linear-gradient(to top, ${c1}, #ffffffdd)`;
    return { grad: slotGrad, glow: diagCol, diag: diagCol, c1, c2, vuGrad };
  }
  const col = TYPE_COLORS[card.type] || slotGlow;
  return {
    grad: `linear-gradient(135deg, ${col}, rgba(255,255,255,.5))`,
    glow: col,
    diag: diagCol,
    c1: col,
    c2: col,
    vuGrad: `linear-gradient(to top, ${col}, #ffffffdd)`,
  };
}

function reqIconSvg(req, darkMode = false) {
  const stroke = darkMode ? '#ffffff' : '#05060a';
  if (req.minPower) {
    const n = req.minPower;
    return `<svg viewBox="0 0 100 100">
      <polygon points="14,18 86,18 76,38 14,38" fill="${n >= 1 ? stroke : 'rgba(0,0,0,0.16)'}"/>
      <polygon points="14,44 72,44 62,64 14,64" fill="${n >= 2 ? stroke : 'rgba(0,0,0,0.16)'}"/>
      <polygon points="14,70 58,70 48,90 14,90" fill="${n >= 3 ? stroke : 'rgba(0,0,0,0.16)'}"/>
    </svg>`;
  }
  const col = req.type ? (TYPE_COLORS[req.type] || '#C878FF') : stroke;
  if (req.type === 'wild') {
    return `<svg viewBox="0 0 100 100">
      <defs><linearGradient id="wg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FFF100"/><stop offset="35%" stop-color="#EB0C6D"/><stop offset="70%" stop-color="#00BFF3"/><stop offset="100%" stop-color="#50B048"/></linearGradient></defs>
      <rect x="18" y="10" width="64" height="80" rx="10" fill="url(#wg)" stroke="${stroke}" stroke-width="5"/>
      <polygon points="50,24 58,44 78,44 62,56 68,76 50,64 32,76 38,56 22,44 42,44" fill="#fff"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 100 100">
    <rect x="18" y="10" width="64" height="80" rx="10" fill="${col}" stroke="${stroke}" stroke-width="5"/>
    <polygon points="22,14 54,14 22,48" fill="${stroke}" opacity=".85"/>
    <circle cx="52" cy="56" r="14" fill="${stroke}" opacity=".85"/>
  </svg>`;
}

function syncBoardLeds() {
  if (!bleBoard.connected) return;
  const cols = engine.slots.map((sl, idx) => {
    if (!sl.card || sl.muted) return null;
    const vis = visualColorsForCardInSlot(sl.card, idx);
    return { c1: vis.c1, c2: vis.c2, glow: vis.glow };
  });
  bleBoard.setSlotLeds(cols);
}
bleBoard.vuProvider = () => engine.slots.map((_, i) => engine.getSlotLevel(i));

// ---- Mode Switcher ----
function stopGameTimers() {
  if (gameTimer) { clearInterval(gameTimer); gameTimer = null; }
  if (autoDjTimer) { clearInterval(autoDjTimer); autoDjTimer = null; }
  autoDjOn = false;
  $('btnAutoDj').classList.remove('on');
}

function setMode() {
  stopGameTimers();
  currentMode = 'freestyle';
  engine.clearAll();
  $('btnAutoDj').style.display = 'inline-flex';
  $('btnCards').style.display = 'inline-flex';
  $('btnDrop').textContent = 'DROP';
  renderStage();
}

// ================================================================
// OG CLASH LOGIC (Pre-Start Lobby + First to Target Score)
// ================================================================
function openClashLobby() {
  stopGameTimers();
  clash.phase = 'lobby';
  clash.redScore = 0; clash.blueScore = 0; clash.turn = 'red'; clash.actionsLeft = 2;
  clash.owners = [null, null, null, null, null];
  clash.hands = { red: [], blue: [] };
  pickedHandCard = null;
  $('btnPassTurn').style.display = 'none';
  $('btnDrop').textContent = 'START';
  $('handDock').classList.remove('show');
  renderStage();
}

function startClash() {
  clash.phase = 'play';
  clash.redScore = 0; clash.blueScore = 0; clash.turn = 'red'; clash.actionsLeft = 2;
  clash.owners = [null, null, null, null, null];
  clash.hands = { red: randomCards(5), blue: randomCards(5) };
  pickedHandCard = null;
  $('btnPassTurn').style.display = 'inline-flex';
  $('btnDrop').textContent = 'SPIN';
  renderAll();
  toast(`CLASH! RED TEAM FIRST — FIRST TO ${clash.targetScore} WINS`);
}

function advanceClashTurn() {
  if (clash.phase !== 'play') return;
  const team = clash.turn;
  const controlled = clash.owners.filter((o) => o === team).length;
  const bonus = controlled === 5 ? 2 : 0;
  if (team === 'red') clash.redScore += controlled + bonus;
  else clash.blueScore += controlled + bonus;
  while (clash.hands[team].length < 5) clash.hands[team].push(randomCards(1)[0]);

  if (clash.redScore >= clash.targetScore || clash.blueScore >= clash.targetScore) {
    clash.phase = 'over';
    toast(`🏆 ${clash.redScore >= clash.targetScore ? 'RED TEAM' : 'BLUE TEAM'} WINS CLASH!`);
  } else {
    clash.turn = team === 'red' ? 'blue' : 'red';
    clash.actionsLeft = 2;
    pickedHandCard = null;
    toast(`${team.toUpperCase()} +${controlled + bonus} PTS · ${clash.turn.toUpperCase()} TURN!`);
  }
  renderAll();
}

async function handleClashPlay(slotIdx, card, fromHandIndex = -1) {
  if (clash.phase === 'lobby') { startClash(); return; }
  if (clash.phase === 'over') { openClashLobby(); return; }
  if (!cardFitsSlot(card, slotIdx)) { toast(`Slot ${slotIdx + 1} doesn't accept ${card.type.toUpperCase()}`); return; }
  const existing = engine.slots[slotIdx].card;
  if (existing && clash.owners[slotIdx] && clash.owners[slotIdx] !== clash.turn && card.type !== 'wild' && card.power < existing.power) {
    toast(`Need Power ${existing.power}+ or WILD to beat Slot ${slotIdx + 1}!`);
    return;
  }
  await engine.playCard(slotIdx, card);
  clash.owners[slotIdx] = clash.turn;
  if (fromHandIndex >= 0) clash.hands[clash.turn].splice(fromHandIndex, 1);
  pickedHandCard = null;
  clash.actionsLeft--;
  if (clash.actionsLeft <= 0) advanceClashTurn();
  else renderAll();
}

function spinClashEqualizer() {
  if (clash.phase === 'lobby') { startClash(); return; }
  if (clash.phase === 'over') { openClashLobby(); return; }
  engine.triggerMixDrop();
  const ov = $('clashWheelOv'), wh = $('clashWheel'), resEl = $('clashWheelRes');
  resEl.textContent = 'SPIN';
  wh.classList.add('spinning');
  ov.classList.add('open');
  setTimeout(() => {
    wh.classList.remove('spinning');
    const opp = clash.turn === 'red' ? 'blue' : 'red';
    let cleared = 0;
    for (let i = 0; i < 5; i++) {
      if (clash.owners[i] === opp && Math.random() < 0.55) { engine.stopSlot(i, true); clash.owners[i] = null; cleared++; }
    }
    const pts = cleared > 0 ? cleared + 1 : 1;
    if (clash.turn === 'red') clash.redScore += pts; else clash.blueScore += pts;
    resEl.textContent = cleared > 0 ? `-${cleared} · +${pts}` : `+${pts} PT`;
    setTimeout(() => {
      ov.classList.remove('open');
      clash.actionsLeft--;
      if (clash.actionsLeft <= 0) advanceClashTurn(); else renderAll();
    }, 950);
  }, 1100);
}

// ================================================================
// OG PARTY LOGIC (Lobby first — does NOT start until user taps START!)
// ================================================================
function openPartyLobby() {
  stopGameTimers();
  party.phase = 'lobby';
  party.score = 0;
  party.combo = 1;
  party.round = 1;
  party.completed = 0;
  party.tiles = [];
  party.hand = [];
  pickedHandCard = null;
  $('btnPassTurn').style.display = 'none';
  $('btnDrop').textContent = 'START';
  $('handDock').classList.remove('show');
  renderStage();
}

function makePartyTile(bonus = false) {
  const pool = [
    { type: 'lead', slot: 0, label: 'YELLOW · SLOT 1' },
    { type: 'loop', slot: 1, label: 'RED · SLOT 2' },
    { type: 'beat', slot: 3, label: 'BLUE · SLOT 4' },
    { type: 'bass', slot: 4, label: 'GREEN · SLOT 5' },
    { minPower: 2, label: 'LEVEL 2+ ANY' },
    { minPower: 3, label: 'LEVEL 3 ANY' },
    { type: 'wild', label: 'WILD CARD' },
  ];
  const pick = pool[Math.floor(Math.random() * pool.length)];
  const diffMult = party.difficulty === 'easy' ? 0.72 : party.difficulty === 'hard' ? 1.38 : 1.0;
  return {
    id: partyTileSeq++,
    ...pick,
    fill: 1.0,
    speed: (0.03 + party.round * 0.005) * diffMult,
    bonus,
    state: 'active',
    points: 0,
    fresh: true,
  };
}

function startPartyGame() {
  stopGameTimers();
  party.phase = 'play';
  party.score = 0;
  party.combo = 1;
  party.round = 1;
  party.completed = 0;
  party.hand = randomCards(6);
  party.tiles = [makePartyTile(false), makePartyTile(false)];
  pickedHandCard = null;
  $('btnDrop').textContent = 'DROP';
  renderAll();
  toast('HERE WE GO! FILL THE WHITE REQUEST TILES!');

  gameTimer = setInterval(() => {
    if (currentMode !== 'party' || party.phase !== 'play' || engine.paused) return;
    let needsFullRender = false;
    for (let i = 0; i < party.tiles.length; i++) {
      const t = party.tiles[i];
      if (t.state !== 'active') continue;
      t.fill = Math.max(0, t.fill - t.speed * 0.15);
      const el = document.querySelector(`.p-tile[data-tid="${t.id}"]`);
      if (el) {
        const pct = ((1 - t.fill) * 100).toFixed(1) + '%';
        const d = el.querySelector('.drain'), l = el.querySelector('.line');
        if (d) d.style.height = pct;
        if (l) l.style.top = pct;
      }
      if (t.fill <= 0) {
        t.state = 'failed';
        party.combo = 1;
        needsFullRender = true;
        setTimeout(() => {
          if (currentMode !== 'party' || party.phase !== 'play') return;
          party.tiles[i] = makePartyTile(party.round === party.maxRounds);
          renderStage();
        }, 900);
      }
    }
    if (needsFullRender) renderStage();
  }, 150);
}

async function handlePartyPlay(slotIdx, card, fromHandIndex = -1) {
  if (party.phase === 'lobby') { startPartyGame(); return; }
  if (party.phase === 'over') { openPartyLobby(); return; }
  if (!cardFitsSlot(card, slotIdx)) { toast(`Slot ${slotIdx + 1} doesn't accept ${card.type.toUpperCase()}`); return; }
  await engine.playCard(slotIdx, card);
  if (fromHandIndex >= 0) {
    party.hand.splice(fromHandIndex, 1);
    party.hand.push(randomCards(1)[0]);
  }
  pickedHandCard = null;

  const matchIdx = party.tiles.findIndex((t) => {
    if (t.state !== 'active') return false;
    const okType = !t.type || card.type === t.type || card.type === 'wild';
    const okSlot = t.slot == null || t.slot === slotIdx;
    const okPow = !t.minPower || card.power >= t.minPower;
    return okType && okSlot && okPow;
  });

  if (matchIdx >= 0) {
    const t = party.tiles[matchIdx];
    const pts = Math.round((t.bonus ? 300 : 150) * party.combo * (0.5 + t.fill * 0.8));
    t.state = 'perfect';
    t.points = pts;
    party.score += pts;
    if (party.score > party.bestScore) {
      party.bestScore = party.score;
      OpenMixStorage.setPrefs({ partyBest: party.bestScore });
    }
    party.combo = Math.min(5, party.combo + 1);
    party.completed++;
    if (party.completed % 3 === 0) {
      if (party.round >= party.maxRounds) {
        party.phase = 'over';
        stopGameTimers();
        toast(`🎉 PARTY COMPLETE! SCORE: ${party.score.toLocaleString()}`);
      } else {
        party.round++;
        toast(`ROUND ${party.round} · ×${party.combo} COMBO!`);
      }
    }
    renderAll();
    if (party.phase === 'play') {
      setTimeout(() => {
        if (currentMode !== 'party' || party.phase !== 'play') return;
        party.tiles[matchIdx] = makePartyTile(party.round === party.maxRounds);
        renderStage();
      }, 850);
    }
  } else {
    party.score += 20;
    renderAll();
  }
}

// ================================================================
// OG PUZZLE / LANES LOGIC (Pre-Start Lobby + Normal / Fever Mode)
// ================================================================
function openPuzzleLobby() {
  stopGameTimers();
  puzzle.phase = 'lobby';
  puzzle.score = 0;
  puzzle.playsLeft = 12;
  puzzle.lives = 3;
  puzzle.lanes = [[], [], [], [], []];
  puzzle.hand = [];
  pickedHandCard = null;
  $('btnPassTurn').style.display = 'none';
  $('btnDrop').textContent = 'START';
  $('handDock').classList.remove('show');
  renderStage();
}

function spawnPuzzleColumn() {
  const laneTypes = [['lead', 'loop'], ['loop'], ['loop', 'beat'], ['beat'], ['beat', 'bass']];
  const count = Math.random() < 0.5 ? 2 : 3;
  const picks = [0, 1, 2, 3, 4].sort(() => Math.random() - 0.5).slice(0, count);
  let overflow = false;
  for (let k = 0; k < 5; k++) {
    if (picks.includes(k)) {
      const opts = laneTypes[k];
      const useLevel = Math.random() < 0.25;
      puzzle.lanes[k].push(useLevel
        ? { type: opts[0], minPower: 2, isLevel: true }
        : { type: opts[Math.floor(Math.random() * opts.length)], minPower: 0, isLevel: false });
      if (puzzle.lanes[k].length > 6) overflow = true;
    }
  }
  if (overflow) {
    puzzle.lives--;
    for (let k = 0; k < 5; k++) if (puzzle.lanes[k].length > 6) puzzle.lanes[k].shift();
    if (puzzle.lives <= 0) {
      puzzle.phase = 'over';
      stopGameTimers();
      toast(`PUZZLE OVER! FINAL SCORE: ${puzzle.score.toLocaleString()}`);
    } else toast(`LANE OVERFLOW! ${puzzle.lives} ♥ LEFT`);
  }
}

function startPuzzle() {
  stopGameTimers();
  puzzle.phase = 'play';
  puzzle.score = 0; puzzle.playsLeft = 12; puzzle.lives = 3;
  puzzle.timerLen = puzzle.difficulty === 'fever' ? 12 : 18;
  puzzle.timerLeft = puzzle.timerLen;
  puzzle.lanes = [[], [], [], [], []];
  spawnPuzzleColumn(); spawnPuzzleColumn();
  puzzle.hand = randomCards(6);
  pickedHandCard = null;
  $('btnPassTurn').style.display = 'none';
  $('btnDrop').textContent = 'DROP';
  renderAll();
  gameTimer = setInterval(() => {
    if (currentMode !== 'puzzle' || puzzle.phase !== 'play' || engine.paused) return;
    puzzle.timerLeft = Math.max(0, puzzle.timerLeft - 0.2);
    const pct = (Math.max(0, Math.min(1, 1 - puzzle.timerLeft / puzzle.timerLen)) * 44).toFixed(1) + '%';
    const topF = document.querySelector('.l-timer .tfill.top');
    const botF = document.querySelector('.l-timer .tfill.bot');
    if (topF) topF.style.height = pct;
    if (botF) botF.style.height = pct;
    if (puzzle.timerLeft <= 0) { puzzle.timerLeft = puzzle.timerLen; spawnPuzzleColumn(); renderStage(); }
  }, 200);
}

async function handlePuzzlePlay(slotIdx, card, fromHandIndex = -1) {
  if (puzzle.phase === 'lobby') { startPuzzle(); return; }
  if (puzzle.phase === 'over') { openPuzzleLobby(); return; }
  if (!cardFitsSlot(card, slotIdx)) { toast(`Slot ${slotIdx + 1} doesn't accept ${card.type.toUpperCase()}`); return; }
  await engine.playCard(slotIdx, card);
  if (fromHandIndex >= 0) { puzzle.hand.splice(fromHandIndex, 1); puzzle.hand.push(randomCards(1)[0]); }
  pickedHandCard = null;
  const lane = puzzle.lanes[slotIdx];
  let cleared = 0;
  while (lane.length > 0) {
    const front = lane[0];
    const match = card.type === 'wild' || (front.isLevel ? card.power >= front.minPower : card.type === front.type);
    if (!match) break;
    lane.shift(); cleared++;
    if (cleared >= 2) break;
  }
  if (cleared > 0) {
    const pts = (cleared * 150 + (cleared > 1 ? 100 : 0)) * (puzzle.difficulty === 'fever' ? 2 : 1);
    puzzle.score += pts;
    if (puzzle.score > puzzle.bestScore) {
      puzzle.bestScore = puzzle.score;
      OpenMixStorage.setPrefs({ puzzleBest: puzzle.bestScore });
    }
    puzzle.playsLeft = Math.max(0, puzzle.playsLeft - 1);
    puzzle.timerLeft = Math.min(puzzle.timerLen, puzzle.timerLeft + 3);
    if (puzzle.playsLeft === 0) {
      puzzle.playsLeft = 12; puzzle.score += 500; puzzle.timerLen = Math.max(9, puzzle.timerLen - 2);
      engine.triggerMixDrop(); toast('★ FINALE BONUS +500! SPEED UP!');
    } else toast(`CLEARED ${cleared}! +${pts}`);
  } else toast('Place a matching color/level card to clear that lane!');
  if (puzzle.lanes.every((l) => l.length === 0)) spawnPuzzleColumn();
  renderAll();
}

// ================================================================
// STAGE RENDERERS
// ================================================================
function syncTempoKeyUi() {
  const bpmTxt = `${engine.bpm} BPM`;
  const keyName = KEY_NAMES[engine.keyIndex] || 'C';
  const keyShort = `${keyName} ${engine.minor ? 'MIN' : 'MAJ'}`;
  const keyFull = `${keyName} ${engine.minor ? 'MINOR' : 'MAJOR'}`;
  const cPos = engine.getCirclePos();
  $('btnBpmToggle').textContent = bpmTxt;
  $('btnKey').textContent = keyShort;
  $('studioBpmLbl').textContent = bpmTxt;
  $('studioKeyLbl').textContent = keyFull;
  $('sliderBpm').value = String(engine.bpm);
  $('sliderKey').value = String(cPos);
  $('btnPause').textContent = engine.paused ? '▶' : '⏸';
  const ticks = $('keyTicks');
  if (ticks && ticks.children.length === 12) {
    for (let i = 0; i < 12; i++) ticks.children[i].classList.toggle('on', i === cPos);
  }
}

function renderAll() { renderStage(); renderHand(); }

function renderStage() {
  const stage = $('modeStage');
  syncTempoKeyUi();
  if (currentMode === 'clash') renderOgClash(stage);
  else if (currentMode === 'party') renderOgParty(stage);
  else if (currentMode === 'puzzle') renderOgPuzzle(stage);
  else renderOgFreestyle(stage);
  syncBoardLeds();
}

function cardImgTag(card, preferHd = true, cls = 'slot-art') {
  const src = getCardArtSrc(card, preferHd);
  const attr = card.imageKey ? ` data-artkey="${escapeHtml(card.imageKey)}"` : '';
  return `<img class="${cls}" src="${src}"${attr} alt="" />`;
}

function renderOgFreestyle(stage) {
  const wrap = document.createElement('div');
  wrap.className = 'freestyle-wrap';

  const board = document.createElement('div');
  board.className = 'board';
  engine.slots.forEach((sl, idx) => {
    const card = sl.card;
    const vis = visualColorsForCardInSlot(card, idx);
    const isDual = idx === 0 || idx === 2 || idx === 4;

    const col = document.createElement('div');
    col.className = 'slot-col';
    const vu = document.createElement('div');
    vu.className = 'slot-vu' + (card && !sl.muted ? ' active' : '');
    vu.id = `vu-${idx}`;
    vu.style.setProperty('--vu-c', vis.glow);
    vu.style.setProperty('--vu-grad', vis.vuGrad);
    vu.innerHTML = '<i></i><i></i><i></i>';
    col.appendChild(vu);

    const cardEl = document.createElement('div');
    cardEl.className = 'slot-card' + (idx === selectedSlot ? ' selected' : '') + (sl.muted ? ' muted' : '');
    cardEl.style.setProperty('--slot-grad', vis.grad);
    cardEl.style.setProperty('--slot-glow', vis.glow);
    cardEl.style.setProperty('--slot-diag-c', vis.diag);

    if (!card) {
      cardEl.innerHTML = `<div class="slot-inner">${isDual ? '<div class="slot-diag"></div>' : ''}</div>`;
    } else {
      const badges = [sl.muted ? '<span class="sbadge mute">M</span>' : '', sl.solo ? '<span class="sbadge solo">S</span>' : ''].join('');
      const isDualWild = card.type === 'wild' && isDual;
      const volBarHtml = isDualWild
        ? `<div class="slot-vol-dual">
            <div><i style="width:${Math.round((sl.partVolumes?.[0] ?? 0.85) * 100)}%;background:${vis.c1}"></i></div>
            <div><i style="width:${Math.round((sl.partVolumes?.[1] ?? 0.85) * 100)}%;background:${vis.c2}"></i></div>
          </div>`
        : `<div class="slot-vol-bar"><div class="slot-vol-fill" style="width:${Math.round(sl.volume * 100)}%;background:${vis.grad}"></div></div>`;
      // Clean full-bleed card art with NO text covering the artwork!
      cardEl.innerHTML = `
        <div class="slot-inner">
          ${cardImgTag(card, true, 'slot-art')}
          <div class="slot-badges">${badges}</div>
          ${volBarHtml}
        </div>`;
    }
    cardEl.onclick = () => { selectedSlot = idx; if (card) tickerSlot = idx; renderStage(); if (!card) openCardsDrawer(idx, false); else openSlotSheet(idx); };
    col.appendChild(cardEl);
    board.appendChild(col);
  });

  // Centered Song Ticker directly beneath the 5 slots (matches native OpenMix: ARTIST — SONG + instrument icon!)
  let tCard = (tickerSlot >= 0 && engine.slots[tickerSlot]?.card) ? engine.slots[tickerSlot].card : null;
  if (!tCard && engine.slots[selectedSlot]?.card) tCard = engine.slots[selectedSlot].card;
  if (!tCard) tCard = engine.slots.map((s) => s.card).filter(Boolean).pop() || null;

  const ticker = document.createElement('div');
  if (tCard) {
    const im = getCardInstrumentMeta(tCard);
    const col = TYPE_COLORS[tCard.type] || '#fff';
    const icoHtml = tCard.type === 'wild'
      ? im.html
      : `<span style="color:${col};display:inline-flex">${instrumentSvg(im.label)}</span>`;
    ticker.className = 'board-ticker';
    ticker.innerHTML = `<span class="tk-artist">${escapeHtml(tCard.artist || tCard.name)}</span><span class="tk-sep">—</span><span class="tk-title">${escapeHtml(tCard.name)}</span><span class="tk-inst">${icoHtml}</span>`;
  } else {
    ticker.className = 'board-ticker empty';
    ticker.textContent = 'TAP ANY SLOT OR CARDS TO START MIXING';
  }

  wrap.appendChild(board);
  wrap.appendChild(ticker);
  stage.innerHTML = '';
  stage.appendChild(wrap);
}

function renderOgClash(stage) {
  if (clash.phase === 'lobby') {
    const slotsHtml = engine.slots.map((sl, idx) => {
      const [grad, glow, diagCol] = slotColors(idx);
      const isDual = idx === 0 || idx === 2 || idx === 4;
      if (idx === 2) {
        return `<div style="display:grid;place-items:center;font:900 clamp(26px,5vw,44px)/1 system-ui,sans-serif;letter-spacing:.12em;color:#fff;text-shadow:0 0 22px #fff8">VS</div>`;
      }
      return `<div class="slot-card" style="--slot-grad:${grad};--slot-glow:${glow};--slot-diag-c:${diagCol}"><div class="slot-inner">${isDual ? '<div class="slot-diag"></div>' : ''}</div></div>`;
    }).join('');
    stage.innerHTML = `
      <div class="og-party">
        <div class="p-lobby">
          <div class="sub">1v1 / 2v2 HEAD-TO-HEAD · RED VS BLUE</div>
          <h1><span style="color:var(--team-red)">RED</span> VS <span style="color:var(--team-blue)">BLUE</span></h1>
          <div style="display:flex;gap:8px;justify-content:center">
            ${[15, 21, 30].map((pts) => `<button class="pill${clash.targetScore === pts ? ' on' : ''}" data-cpts="${pts}">FIRST TO ${pts}</button>`).join('')}
          </div>
          <button id="btnClashStart" class="p-start-btn">▶ START CLASH</button>
          <div class="sub" style="opacity:.7">TAP START OR PRESS YOUR BLUETOOTH BOARD BUTTON</div>
        </div>
        <div class="p-bottom-slots">${slotsHtml}</div>
      </div>`;
    $('btnClashStart').onclick = startClash;
    stage.querySelectorAll('[data-cpts]').forEach((b) => { b.onclick = () => { clash.targetScore = Number(b.dataset.cpts); renderStage(); }; });
    return;
  }

  const tgt = clash.targetScore;
  const rPct = Math.min(100, (clash.redScore / tgt) * 100);
  const bPct = Math.min(100, (clash.blueScore / tgt) * 100);
  const mp = clash.redScore >= tgt - 3 || clash.blueScore >= tgt - 3;
  const circ = 2 * Math.PI * 94;
  const rOff = circ * (1 - Math.min(1, clash.redScore / tgt));
  const bOff = circ * (1 - Math.min(1, clash.blueScore / tgt));
  const isOver = clash.phase === 'over';
  const pipsHtml = (team) => clash.turn === team && !isOver ? [0, 1].map((i) => `<b class="${i < clash.actionsLeft ? '' : 'used'}"></b>`).join('') : '';

  const rowsHtml = engine.slots.map((sl, idx) => {
    const card = sl.card;
    const vis = visualColorsForCardInSlot(card, idx);
    const owner = clash.owners[idx];
    const pow = card ? Math.max(1, Math.min(3, card.power || 1)) : 0;
    const isDual = idx === 0 || idx === 2 || idx === 4;
    const canDrop = pickedHandCard && cardFitsSlot(pickedHandCard.card, idx);
    const bars = (side) => {
      const show = card && owner === side;
      return `<div class="c-bars ${side === 'red' ? 'l' : 'r'}${show ? '' : ' hidden'}">${[0, 1, 2].map((b) => `<i style="${b < pow ? `background:${vis.grad};box-shadow:0 0 8px ${vis.glow}` : ''}"></i>`).join('')}</div>`;
    };
    return `<div class="c-row">
      ${bars('red')}
      <div class="c-slot${canDrop ? ' target-pulse' : ''}" data-cslot="${idx}" style="--slot-grad:${vis.grad};--slot-glow:${vis.glow};--slot-diag-c:${vis.diag}">
        <div class="slot-inner">${card ? cardImgTag(card, true, 'slot-art') : (isDual ? '<div class="slot-diag"></div>' : '')}</div>
      </div>
      ${bars('blue')}
    </div>`;
  }).join('');

  stage.innerHTML = `
    <div class="og-clash">
      <div class="c-surge">
        <div class="sbar r ${clash.redScore >= tgt - 3 ? 'mp' : ''}"><i style="width:${rPct}%"></i></div>
        <div class="vs ${mp ? 'mp' : ''}">${isOver ? (clash.redScore >= tgt ? 'RED WINS!' : 'BLUE WINS!') : (mp ? 'MATCH POINT' : `VS · ${tgt}`)}</div>
        <div class="sbar b ${clash.blueScore >= tgt - 3 ? 'mp' : ''}"><i style="width:${bPct}%"></i></div>
      </div>
      <div class="c-arena">
        <div class="c-side red ${clash.turn === 'red' && !isOver ? 'turn' : ''}">
          <div class="c-orb-wrap"><div class="c-glow"></div><div class="c-circle ${clash.turn === 'red' && !isOver ? 'on' : 'off'}"><svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="94" fill="none" stroke="rgba(255,42,95,0.22)" stroke-width="8"/><circle cx="100" cy="100" r="94" fill="none" stroke="#FF2A5F" stroke-width="8" stroke-dasharray="${circ}" stroke-dashoffset="${rOff}" stroke-linecap="round"/></svg><span class="n">${clash.redScore}</span></div></div>
          <div class="c-team-lbl">RED TEAM</div><div class="c-pips">${pipsHtml('red')}</div>
        </div>
        <div class="c-tower">${rowsHtml}</div>
        <div class="c-side blue ${clash.turn === 'blue' && !isOver ? 'turn' : ''}">
          <div class="c-orb-wrap"><div class="c-glow"></div><div class="c-circle ${clash.turn === 'blue' && !isOver ? 'on' : 'off'}"><svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="94" fill="none" stroke="rgba(0,200,255,0.22)" stroke-width="8"/><circle cx="100" cy="100" r="94" fill="none" stroke="#00C8FF" stroke-width="8" stroke-dasharray="${circ}" stroke-dashoffset="${bOff}" stroke-linecap="round"/></svg><span class="n">${clash.blueScore}</span></div></div>
          <div class="c-team-lbl">BLUE TEAM</div><div class="c-pips">${pipsHtml('blue')}</div>
        </div>
      </div>
      ${isOver ? `<div style="text-align:center;padding-bottom:6px"><button id="btnClashRematch" class="p-start-btn" style="padding:11px 24px;font-size:13px">PLAY AGAIN</button></div>` : ''}
    </div>`;

  const rm = $('btnClashRematch');
  if (rm) rm.onclick = openClashLobby;
  stage.querySelectorAll('[data-cslot]').forEach((el) => {
    el.onclick = async () => {
      const idx = Number(el.dataset.cslot);
      if (isOver) { openClashLobby(); return; }
      if (!pickedHandCard) { toast('Pick a card from your hand below first!'); return; }
      await handleClashPlay(idx, pickedHandCard.card, pickedHandCard.index);
    };
  });
}

function renderOgParty(stage) {
  const slotsHtml = engine.slots.map((sl, idx) => {
    const card = sl.card;
    const vis = visualColorsForCardInSlot(card, idx);
    const pow = card ? Math.max(1, Math.min(3, card.power || 1)) : 0;
    const isDual = idx === 0 || idx === 2 || idx === 4;
    const canDrop = party.phase === 'play' && pickedHandCard && cardFitsSlot(pickedHandCard.card, idx);
    const lvlOverlay = card
      ? `<div class="hcard-lvl" style="--hc:${vis.glow}" title="Level ${pow}">${[1, 2, 3].map((n) => `<i class="${n <= pow ? 'on' : ''}"></i>`).join('')}</div><span class="sbadge" style="position:absolute;top:5px;right:5px;border-color:${vis.glow};color:${vis.glow}">L${pow}</span>`
      : '';
    return `<div class="slot-card${canDrop ? ' target-pulse' : ''}" data-pslot="${idx}" style="--slot-grad:${vis.grad};--slot-glow:${vis.glow};--slot-diag-c:${vis.diag}">
      <div class="slot-inner">${card ? `${cardImgTag(card, true, 'slot-art')}${lvlOverlay}` : (isDual ? '<div class="slot-diag"></div>' : '')}</div>
    </div>`;
  }).join('');

  // OG Party Lobby — does NOT start until user taps START PARTY!
  if (party.phase === 'lobby') {
    stage.innerHTML = `
      <div class="og-party">
        <div class="p-lobby">
          <div class="sub">CO-OP HIGH SCORE · 5 ROUNDS · BEST: ${party.bestScore.toLocaleString()}</div>
          <h1>READY TO PARTY?</h1>
          <div style="display:flex;gap:8px;justify-content:center">
            ${['easy', 'normal', 'hard'].map((d) => `<button class="pill${party.difficulty === d ? ' on' : ''}" data-pdiff="${d}">${d.toUpperCase()}</button>`).join('')}
          </div>
          <button id="btnPartyStart" class="p-start-btn">▶ START PARTY</button>
          <div class="sub" style="opacity:.7">TAP START OR PRESS YOUR BLUETOOTH BOARD BUTTON</div>
        </div>
        <div class="p-bottom-slots">${slotsHtml}</div>
      </div>`;
    $('btnPartyStart').onclick = startPartyGame;
    stage.querySelectorAll('[data-pdiff]').forEach((b) => {
      b.onclick = () => { party.difficulty = b.dataset.pdiff; renderStage(); };
    });
    return;
  }

  const pips = Array.from({ length: party.maxRounds }, (_, i) => {
    const r = i + 1;
    const cls = r < party.round ? 'done' : (r === party.round ? (r === party.maxRounds ? 'bonus live' : 'live') : (r === party.maxRounds ? 'bonus' : ''));
    return `<i class="${cls}"></i>`;
  }).join('');

  const tilesHtml = party.phase === 'over'
    ? `<div style="text-align:center">
         <div style="font:900 clamp(28px,6vw,52px)/1 system-ui,sans-serif;letter-spacing:.08em">PARTY COMPLETE!</div>
         <div style="font:900 clamp(44px,8vw,74px)/1.2 system-ui,sans-serif;color:var(--yellow)">${party.score.toLocaleString()}</div>
         <div style="font-size:12px;color:var(--dim);margin-bottom:12px">BEST: ${party.bestScore.toLocaleString()}</div>
         <button id="btnPartyRestart" class="p-start-btn">PLAY AGAIN</button>
       </div>`
    : party.tiles.map((t) => {
      const pct = ((1 - t.fill) * 100).toFixed(1) + '%';
      const enter = t.fresh ? ' enter' : '';
      t.fresh = false;
      if (t.state === 'perfect') return `<div class="p-tile perfect${t.bonus ? ' bonus' : ''}" data-tid="${t.id}"><div class="res-pop">✓<br>+${t.points}</div></div>`;
      if (t.state === 'failed') return `<div class="p-tile failed" data-tid="${t.id}"><div class="res-pop">✕</div></div>`;
      return `<div class="p-tile${t.bonus ? ' bonus' : ''}${enter}" data-tid="${t.id}">
        <div class="drain-wrap"><div class="drain" style="height:${pct}"></div></div>
        <div class="line" style="top:${pct}"></div>
        <div class="ico">${reqIconSvg(t, false)}</div>
        <div class="lab">${escapeHtml(t.label)}</div>
      </div>`;
    }).join('');

  stage.innerHTML = `
    <div class="og-party">
      <div class="p-head">
        <div class="p-score-box"><small>SCORE</small>${party.score.toLocaleString()}</div>
        <div class="p-pips">${pips}</div>
        <div class="p-score-box" style="color:var(--yellow)">×${party.combo}</div>
      </div>
      <div class="p-tiles">${tilesHtml}</div>
      <div class="p-bottom-slots">${slotsHtml}</div>
    </div>`;

  const rst = $('btnPartyRestart');
  if (rst) rst.onclick = openPartyLobby;
  stage.querySelectorAll('[data-pslot]').forEach((el) => {
    el.onclick = async () => {
      const idx = Number(el.dataset.pslot);
      if (party.phase === 'over') { openPartyLobby(); return; }
      if (!pickedHandCard) { toast('Pick a card from your hand below first!'); return; }
      await handlePartyPlay(idx, pickedHandCard.card, pickedHandCard.index);
    };
  });
}

function renderOgPuzzle(stage) {
  if (puzzle.phase === 'lobby') {
    const slotsHtml = engine.slots.map((sl, idx) => {
      const [grad, glow, diagCol] = slotColors(idx);
      const isDual = idx === 0 || idx === 2 || idx === 4;
      return `<div class="slot-card" style="--slot-grad:${grad};--slot-glow:${glow};--slot-diag-c:${diagCol};opacity:${idx === 2 ? '1' : '.42'}"><div class="slot-inner">${isDual ? '<div class="slot-diag"></div>' : ''}</div></div>`;
    }).join('');
    stage.innerHTML = `
      <div class="og-party">
        <div class="p-lobby">
          <div class="sub">SOLO LANES CHALLENGE · 3 LIVES · BEST: ${puzzle.bestScore.toLocaleString()}</div>
          <h1>PUZZLE LANES</h1>
          <div style="display:flex;gap:8px;justify-content:center">
            ${['normal', 'fever'].map((d) => `<button class="pill${puzzle.difficulty === d ? ' on' : ''}" data-pzdiff="${d}">${d === 'fever' ? '🔥 FEVER (2× PTS)' : 'NORMAL'}</button>`).join('')}
          </div>
          <button id="btnPuzzleStart" class="p-start-btn">▶ START PUZZLE</button>
          <div class="sub" style="opacity:.7">TAP START OR PRESS YOUR BLUETOOTH BOARD BUTTON</div>
        </div>
        <div class="p-bottom-slots">${slotsHtml}</div>
      </div>`;
    $('btnPuzzleStart').onclick = startPuzzle;
    stage.querySelectorAll('[data-pzdiff]').forEach((b) => { b.onclick = () => { puzzle.difficulty = b.dataset.pzdiff; renderStage(); }; });
    return;
  }

  const laneCols = ['#FFF100', '#EB0C6D', '#EB0C6D', '#00BFF3', '#50B048'];
  const fillPct = (Math.max(0, Math.min(1, 1 - puzzle.timerLeft / puzzle.timerLen)) * 44).toFixed(1) + '%';
  const hearts = '♥'.repeat(Math.max(0, puzzle.lives)) + '♡'.repeat(Math.max(0, 3 - puzzle.lives));

  const rowsHtml = engine.slots.map((sl, k) => {
    const card = sl.card;
    const vis = visualColorsForCardInSlot(card, k);
    const pow = card ? Math.max(1, Math.min(3, card.power || 1)) : 0;
    const lane = puzzle.lanes[k] || [];
    const danger = lane.length >= 5;
    const isDual = k === 0 || k === 2 || k === 4;
    const canDrop = pickedHandCard && cardFitsSlot(pickedHandCard.card, k);
    const bars = `<div class="l-bars">${[0, 1, 2].map((b) => `<i style="${card && b < pow ? `background:${vis.grad}` : ''}"></i>`).join('')}</div>`;
    const cells = Array.from({ length: 6 }, (_, ci) => {
      const r = lane[ci];
      if (!r) return `<div class="l-cell"></div>`;
      const rc = r.isLevel ? '#ffffff' : (TYPE_COLORS[r.type] || '#fff');
      return `<div class="l-cell req${danger && ci === 0 ? ' danger' : ''}" style="--rc:${rc}">${reqIconSvg(r, true)}</div>`;
    }).join('');
    return `<div class="l-row">
      ${bars}
      <div class="l-slot${canDrop ? ' target-pulse' : ''}" data-lslot="${k}" style="--slot-grad:${vis.grad};--slot-glow:${vis.glow};--slot-diag-c:${vis.diag}">
        <div class="slot-inner">${card ? cardImgTag(card, true, 'slot-art') : (isDual ? '<div class="slot-diag"></div>' : '')}</div>
      </div>
      <div class="l-lane${danger ? ' danger' : ''}" data-lslot="${k}" style="--lc:${laneCols[k]}">${cells}</div>
    </div>`;
  }).join('');

  stage.innerHTML = `
    <div class="og-puzzle">
      <div class="l-top">
        <div class="l-plays"><b>${puzzle.playsLeft}</b><span>PLAYS<br>LEFT</span></div>
        <div class="l-score">${puzzle.phase === 'over' ? `<button id="btnPuzRestart" class="pill install">GAME OVER · RETRY</button>` : puzzle.score.toLocaleString()}</div>
        <div class="l-lives">${hearts}</div>
      </div>
      <div class="l-main">
        <div class="l-rows">${rowsHtml}</div>
        <div class="l-timer" id="btnLaneTimer" title="Tap for Mix Drop">
          <div class="tfill top" style="height:${fillPct}"></div>
          <div class="tfill bot" style="height:${fillPct}"></div>
          <div class="tring"></div>
        </div>
      </div>
    </div>`;

  const rst = $('btnPuzRestart');
  if (rst) rst.onclick = openPuzzleLobby;
  const tm = $('btnLaneTimer');
  if (tm) tm.onclick = () => { engine.triggerMixDrop(); toast('MIX DROP!'); };
  stage.querySelectorAll('[data-lslot]').forEach((el) => {
    el.onclick = async () => {
      const idx = Number(el.dataset.lslot);
      if (puzzle.phase === 'over') { openPuzzleLobby(); return; }
      if (!pickedHandCard) { toast('Pick a card from your hand below first!'); return; }
      await handlePuzzlePlay(idx, pickedHandCard.card, pickedHandCard.index);
    };
  });
}

function renderHand() {
  const inLobby = (currentMode === 'clash' && clash.phase !== 'play')
    || (currentMode === 'party' && party.phase !== 'play')
    || (currentMode === 'puzzle' && puzzle.phase !== 'play');
  if (currentMode === 'freestyle' || inLobby) {
    $('handDock').classList.remove('show');
    return;
  }
  $('handDock').classList.add('show');
  let cards = [];
  if (currentMode === 'clash') { cards = clash.hands[clash.turn]; $('handLabel').textContent = `${clash.turn.toUpperCase()} TEAM HAND — TAP CARD, THEN CENTER SLOT`; }
  else if (currentMode === 'party') { cards = party.hand; $('handLabel').textContent = 'PARTY HAND — MATCH THE WHITE DRAINING TILES'; }
  else if (currentMode === 'puzzle') { cards = puzzle.hand; $('handLabel').textContent = 'PUZZLE HAND — MATCH THE FRONT BLOCK OF ANY LANE'; }

  const strip = $('handStrip');
  strip.innerHTML = '';
  cards.forEach((c, i) => {
    const col = TYPE_COLORS[c.type] || '#fff';
    const pow = Math.max(1, Math.min(3, c.power || 1));
    const im = getCardInstrumentMeta(c);
    const lvlBars = [1, 2, 3].map((n) => `<i class="${n <= pow ? 'on' : ''}"></i>`).join('');
    const el = document.createElement('div');
    el.className = 'hcard' + (pickedHandCard && pickedHandCard.index === i ? ' picked' : '');
    el.style.setProperty('--hc', col);
    el.innerHTML = `
      ${cardImgTag(c, false, '')}
      <div class="hcard-lvl" title="Level ${pow}">${lvlBars}</div>
      <div class="hcard-foot">
        <div class="ht">${escapeHtml(c.name)}</div>
        <div class="hcard-inst" title="${escapeHtml(im.label)}">${c.type === 'wild' ? im.html : instrumentSvg(im.label)}</div>
      </div>`;
    el.onclick = () => { pickedHandCard = (pickedHandCard && pickedHandCard.index === i) ? null : { card: c, index: i }; renderHand(); renderStage(); };
    strip.appendChild(el);
  });
}

// ---- Modals ----
function openModal(id) { $(id).classList.add('open'); }
function closeModal(id) { $(id).classList.remove('open'); }
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
document.querySelectorAll('.overlay').forEach((ov) => ov.addEventListener('click', (e) => { if (e.target === ov) ov.classList.remove('open'); }));

// ================================================================
// FREESTYLE CARD MENU WITH FULL FILTERS (Search, Color, Power, Pack, Sort, Fits Slot)
// ================================================================
function openCardsDrawer(slotIdx = selectedSlot, autoSlot = true) {
  selectedSlot = slotIdx;
  drawerAutoSlot = autoSlot;
  populatePackDropdown();
  renderCardsDrawer();
  openModal('modalCards');
}

function populatePackDropdown() {
  const sel = $('selPackFilter');
  const packs = Array.from(new Set(allCards().map((c) => c.pack || 'Starter').filter(Boolean))).sort();
  const prev = cardFilter.pack;
  sel.innerHTML = `<option value="all">ALL PACKS (${packs.length})</option>` + packs.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
  sel.value = packs.includes(prev) ? prev : 'all';
  cardFilter.pack = sel.value;
}

const LIB_SLOT_META = [
  { sub: 'Y / R', color: '#FFE11D' },
  { sub: 'RED',   color: '#EB0C6D' },
  { sub: 'R / B', color: '#EB0C6D' },
  { sub: 'BLUE',  color: '#00BFF3' },
  { sub: 'B / G', color: '#00BFF3' },
];

function renderCardsDrawer() {
  const slotBar = $('slotTargetBar');
  slotBar.innerHTML = '';
  for (let i = 0; i < 5; i++) {
    const sl = engine.slots[i];
    const meta = LIB_SLOT_META[i];
    const col = sl.card ? visualColorsForCardInSlot(sl.card, i).glow : meta.color;
    const active = !drawerAutoSlot && i === selectedSlot;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lib-slot-box' + (active ? ' active' : '');
    b.style.setProperty('--sc', col);
    b.innerHTML = `
      <div class="lib-slot-num${sl.card ? ' filled' : ''}">${sl.card ? cardImgTag(sl.card, false, '') : (i + 1)}</div>
      <div class="lib-slot-meta">
        <div class="lib-slot-t">SLOT ${i + 1}</div>
        <div class="lib-slot-sub">${sl.card ? escapeHtml(sl.card.name) : meta.sub}</div>
      </div>`;
    b.onclick = () => { drawerAutoSlot = false; selectedSlot = i; renderCardsDrawer(); renderStage(); };
    slotBar.appendChild(b);
  }

  $('btnAutoSlotMode').classList.toggle('on', drawerAutoSlot);
  $('btnFitsSlot').classList.toggle('on', cardFilter.fitsSlot);
  $('btnFitsSlot').textContent = `FITS SLOT ${selectedSlot + 1}`;
  $('btnClearSearch').style.visibility = cardFilter.query ? 'visible' : 'hidden';

  const types = [
    ['all',    'ALL',    '#ffffff'],
    ['wild',   'WILD',   '#d6dae6'],
    ['lead',   'LEAD',   '#FFE11D'],
    ['loop',   'LOOP',   '#EB0C6D'],
    ['beat',   'BEAT',   '#00BFF3'],
    ['bass',   'BASS',   '#50B048'],
    ['fx',     'FX',     '#b8c0d4'],
    ['custom', `CUSTOM (${customCards.length})`, '#C878FF'],
  ];
  const filterBar = $('typeFilterBar');
  filterBar.innerHTML = '';
  for (const [k, label, col] of types) {
    if (k === 'custom' && customCards.length === 0) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lib-pill' + (cardFilter.type === k ? ' on' : '');
    b.style.setProperty('--pc', col);
    b.textContent = label;
    b.onclick = () => { cardFilter.type = k; renderCardsDrawer(); const sw = $('cardsScrollWrap'); if (sw) sw.scrollTop = 0; };
    filterBar.appendChild(b);
  }

  const lvlBar = $('levelFilterBar');
  lvlBar.innerHTML = '';
  for (const [lv, lbl] of [[0, 'ALL LVL'], [1, 'L1'], [2, 'L2'], [3, 'L3']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lib-pill sm' + (cardFilter.level === lv ? ' on' : '');
    b.style.setProperty('--pc', '#00E5FF');
    b.textContent = lbl;
    b.onclick = () => { cardFilter.level = lv; renderCardsDrawer(); };
    lvlBar.appendChild(b);
  }

  const q = cardFilter.query.trim().toLowerCase();
  const full = allCards();
  let list = full.filter((c) => {
    if (cardFilter.type === 'custom' && !c.isCustom) return false;
    if (cardFilter.type === 'pack' && !c.isPackCard) return false;
    if (!['all', 'custom', 'pack'].includes(cardFilter.type) && c.type !== cardFilter.type) return false;
    if (cardFilter.level > 0 && (c.power || 1) !== cardFilter.level) return false;
    if (cardFilter.pack !== 'all' && (c.pack || 'Starter') !== cardFilter.pack) return false;
    if (cardFilter.fitsSlot && !cardFitsSlot(c, selectedSlot)) return false;
    if (q) {
      const hay = `${c.name} ${c.artist} ${c.pack || ''} ${c.genre || ''} ${c.type}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (cardFilter.sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
  else if (cardFilter.sort === 'artist') list.sort((a, b) => a.artist.localeCompare(b.artist));
  else if (cardFilter.sort === 'bpm') list.sort((a, b) => (a.bpm || 120) - (b.bpm || 120));
  else if (cardFilter.sort === 'power') list.sort((a, b) => (b.power || 1) - (a.power || 1));

  $('cardCountLbl').textContent = `${list.length} / ${full.length}`;
  const grid = $('cardGrid');
  grid.innerHTML = '';
  if (list.length === 0) {
    grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:var(--dim);padding:20px;font-size:13px">No matching cards. Clear filters or tap <b>+ IMPORT / ZIP</b>!</div>`;
    return;
  }

  // Render up to 160 cards cleanly for silky 60fps scrolling on mobile
  const slice = list.slice(0, 160);
  for (const card of slice) {
    const col = TYPE_COLORS[card.type] || '#ffffff';
    const barBg = card.type === 'wild'
      ? 'linear-gradient(90deg, #FFF100 0%, #EB0C6D 35%, #00BFF3 70%, #50B048 100%)'
      : col;
    const pow = Math.max(1, Math.min(3, card.power || 1));
    const im = getCardInstrumentMeta(card);
    const instIconsHtml = card.type === 'wild'
      ? im.html
      : `<span style="color:${col};display:inline-flex" title="${escapeHtml(im.label)}">${instrumentSvg(im.label)}</span>`;
    const subBpm = card.nativeBpm || card.bpm || 120;
    const subPack = (card.pack || 'Starter').toUpperCase();
    const powBars = [1, 2, 3].map((n) => `<i class="${n <= pow ? 'on' : ''}"></i>`).join('');

    const topBadge = card.type === 'wild'
      ? `<div class="pick-wild-badge">WILD · L${pow}</div>`
      : `<div class="pick-pow-badge" title="Level ${pow}">${powBars}</div>`;

    const el = document.createElement('div');
    el.className = 'pick-card';
    el.style.setProperty('--cc', col);
    el.style.setProperty('--cc-bar', barBg);
    el.innerHTML = `
      <div class="pick-art-wrap">
        ${cardImgTag(card, false, '')}
        ${topBadge}
      </div>
      <div class="pick-color-bar"></div>
      <div class="pm">
        <div class="pick-title-row">
          <div class="pt">${escapeHtml(card.name)}</div>
          <span class="pinst">${instIconsHtml}</span>
        </div>
        <div class="pa">${escapeHtml(card.artist)}</div>
        <div class="psub">${escapeHtml(subPack)} · ${subBpm} BPM</div>
      </div>`;
    el.onclick = async () => {
      // Auto-route digital Yellow/Red/Blue/Green cards to their matching color slot (unless user picked a valid explicit slot)!
      let targetSlot = selectedSlot;
      if (drawerAutoSlot || !cardFitsSlot(card, selectedSlot)) {
        targetSlot = pickBestSlotForCard(card);
        selectedSlot = targetSlot;
      }
      await engine.playCard(targetSlot, card);
      tickerSlot = targetSlot;
      renderStage();
      renderCardsDrawer();
      toast(`SLOT ${targetSlot + 1} · ${card.name}`);
      closeModal('modalCards');
    };
    grid.appendChild(el);
  }
  if (list.length > slice.length) {
    const more = document.createElement('div');
    more.style.cssText = 'grid-column:1/-1;text-align:center;color:var(--dim);font-size:11px;padding:8px';
    more.textContent = `Showing first ${slice.length} of ${list.length} matches — use Search or Filters to narrow down.`;
    grid.appendChild(more);
  }
}

$('cardSearchIn').oninput = (e) => { cardFilter.query = e.target.value; renderCardsDrawer(); };
$('btnClearSearch').onclick = () => { cardFilter.query = ''; $('cardSearchIn').value = ''; renderCardsDrawer(); $('cardSearchIn').focus(); };
$('btnAutoSlotMode').onclick = () => { drawerAutoSlot = !drawerAutoSlot; renderCardsDrawer(); };
$('btnFitsSlot').onclick = () => { cardFilter.fitsSlot = !cardFilter.fitsSlot; renderCardsDrawer(); };
$('btnLibRandomMix').onclick = async () => { await seedStarterMix(); renderCardsDrawer(); toast('🎲 RANDOM MIX!'); };
$('btnLibClear').onclick = () => { engine.clearAll(); renderStage(); renderCardsDrawer(); toast('BOARD CLEARED'); };
$('selPackFilter').onchange = (e) => { cardFilter.pack = e.target.value; renderCardsDrawer(); };
$('selSortCards').onchange = (e) => { cardFilter.sort = e.target.value; renderCardsDrawer(); };

// ---- Centered Native-Style Card Inspector & Extended Mixer Modal ----
function openSlotSheet(idx) {
  const sl = engine.slots[idx];
  if (!sl.card) { openCardsDrawer(idx, false); return; }
  const c = sl.card;
  const vis = visualColorsForCardInSlot(c, idx);
  const col = vis.glow;
  const nativeBpm = c.nativeBpm || c.bpm || 120;
  const keyText = formatCardKey(c);
  const wildParts = c.type === 'wild' ? (WILD_SLOT_PARTS[idx] || ['lead']) : [];
  const isDualWild = c.type === 'wild' && wildParts.length === 2;

  // Format official-style CID & Illustrator line (e.g. "S01 C241 · ART: TODD SLATER")
  const cidMatch = String(c.cid || '').match(/^(s\d+)[_\-](c\d+)/i);
  const cidLabel = cidMatch ? `${cidMatch[1].toUpperCase()} ${cidMatch[2].toUpperCase()}` : '';
  const creditsLine = [cidLabel, c.illustrator ? `ART: ${c.illustrator}` : ''].filter(Boolean).join(' · ');
  const genreYear = [c.genre ? c.genre.toUpperCase() : '', c.year || ''].filter(Boolean).join(' · ');

  // Instrument icon row (all 4 for Wild, or card's instruments in crisp white just like the app!)
  const instList = (c.instruments && c.instruments.length)
    ? c.instruments
    : (c.type === 'wild' ? ['guitar', 'drums', 'horns', 'vocals'] : [getCardInstrumentMeta(c).label]);
  const instRowHtml = instList
    .filter((x, i, a) => a.indexOf(x) === i)
    .map((x) => `<span title="${escapeHtml(x)}">${instrumentSvg(x)}</span>`)
    .join('');

  const volSectionHtml = isDualWild
    ? `<div class="wild-vol-grid">
        <div class="wild-vol-box" style="border-color:${vis.c1}66">
          <label><span><i class="wild-vol-dot" style="background:${vis.c1}"></i>${wildParts[0].toUpperCase()} STEM</span><span id="svPct0">${Math.round((sl.partVolumes?.[0] ?? 0.85) * 100)}%</span></label>
          <input id="svSlider0" type="range" min="0" max="100" value="${Math.round((sl.partVolumes?.[0] ?? 0.85) * 100)}" style="width:100%;accent-color:${vis.c1}" />
        </div>
        <div class="wild-vol-box" style="border-color:${vis.c2}66">
          <label><span><i class="wild-vol-dot" style="background:${vis.c2}"></i>${wildParts[1].toUpperCase()} STEM</span><span id="svPct1">${Math.round((sl.partVolumes?.[1] ?? 0.85) * 100)}%</span></label>
          <input id="svSlider1" type="range" min="0" max="100" value="${Math.round((sl.partVolumes?.[1] ?? 0.85) * 100)}" style="width:100%;accent-color:${vis.c2}" />
        </div>
      </div>`
    : `<div class="field" style="gap:6px">
        <label style="display:flex;justify-content:space-between"><span>SLOT ${idx + 1} VOLUME</span><span id="svPct" style="color:#fff">${Math.round(sl.volume * 100)}%</span></label>
        <input id="svSlider" type="range" min="0" max="100" value="${Math.round(sl.volume * 100)}" style="width:100%;accent-color:${col}" />
      </div>`;

  const cardWrap = $('modalSlot').querySelector('.slot-modal-card');
  if (cardWrap) cardWrap.style.setProperty('--modal-glow', col);

  const body = $('slotSheetBody');
  body.innerHTML = `
    <div class="sm-top" style="--sm-grad:${vis.grad}">
      ${cardImgTag(c, true, 'sm-art')}
      <div class="sm-info">
        <div class="sm-title">${escapeHtml(c.name)}</div>
        <div class="sm-artist">${escapeHtml(c.artist)}</div>
        <div class="sm-row"><span class="sm-type-chip"></span><span>${c.type.toUpperCase()} · LEVEL ${c.power || 2}</span></div>
        ${c.pack ? `<div class="sm-row"><span>◆ ${escapeHtml(c.pack)}</span></div>` : ''}
        <div class="sm-row"><span>${escapeHtml(keyText)} · ${nativeBpm} BPM</span></div>
        <div class="sm-inst-row">${instRowHtml}</div>
        ${genreYear ? `<div class="sm-row dim">${escapeHtml(genreYear)}</div>` : ''}
        ${creditsLine ? `<div class="sm-row dim">${escapeHtml(creditsLine)}</div>` : ''}
        <div class="sm-pills">
          <button id="ssSolo" class="sm-btn${sl.solo ? ' on' : ''}">${sl.solo ? 'UNSOLO' : 'SOLO'}</button>
          <button id="ssMute" class="sm-btn${sl.muted ? ' muted' : ''}">${sl.muted ? 'UNMUTE' : 'MUTE'}</button>
        </div>
      </div>
    </div>
    <div class="sm-extra">
      ${volSectionHtml}
      <div class="sm-pills" style="justify-content:space-between;margin-top:0">
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          <button id="ssMatchMaster" class="sm-btn" title="Set mix BPM & Key to this card">⚡ MATCH BPM &amp; KEY</button>
          <button id="ssResetVol" class="sm-btn" title="Reset volume to default">0 dB</button>
          <button id="ssSwap" class="sm-btn">🃏 SWAP</button>
        </div>
        <button id="ssRemove" class="sm-btn danger">✕ REMOVE</button>
      </div>
    </div>`;

  if (isDualWild) {
    $('svSlider0').oninput = (e) => { const v = Number(e.target.value) / 100; $('svPct0').textContent = `${e.target.value}%`; engine.setSlotPartVolume(idx, 0, v); renderStage(); };
    $('svSlider1').oninput = (e) => { const v = Number(e.target.value) / 100; $('svPct1').textContent = `${e.target.value}%`; engine.setSlotPartVolume(idx, 1, v); renderStage(); };
  } else {
    $('svSlider').oninput = (e) => { const v = Number(e.target.value) / 100; $('svPct').textContent = `${e.target.value}%`; engine.setSlotVolume(idx, v); renderStage(); };
  }
  $('ssMute').onclick = () => { engine.toggleMute(idx); renderStage(); openSlotSheet(idx); };
  $('ssSolo').onclick = () => { engine.toggleSolo(idx); renderStage(); openSlotSheet(idx); };
  $('ssMatchMaster').onclick = () => {
    engine.setBpm(nativeBpm, true);
    const ki = OpenMixEngine.parseKeyIndex(c.key);
    if (ki >= 0) engine.setKeyIndex(ki, true);
    const md = String(c.mode || '').toLowerCase();
    if (md === 'major') engine.setMinor(false);
    else if (md === 'minor') engine.setMinor(true);
    syncTempoKeyUi();
    toast(`MASTER → ${nativeBpm} BPM · ${keyText}`);
  };
  $('ssResetVol').onclick = () => {
    if (isDualWild) { engine.setSlotPartVolume(idx, 0, 0.85); engine.setSlotPartVolume(idx, 1, 0.85); }
    else engine.setSlotVolume(idx, 0.85);
    renderStage();
    openSlotSheet(idx);
  };
  $('ssSwap').onclick = () => { closeModal('modalSlot'); openCardsDrawer(idx, false); };
  $('ssRemove').onclick = () => { engine.stopSlot(idx, true); renderStage(); closeModal('modalSlot'); };
  openModal('modalSlot');
}

// ---- ZIP Pack Importer & Permanent Storage Status UI ----
async function refreshZipStats() {
  const [st, stor] = await Promise.all([
    OpenMixStorage.getPackStats(),
    OpenMixStorage.getStorageStatus(),
  ]);
  const lockBadge = stor.persisted
    ? '🔒 Locked permanently (won\'t auto-clear)'
    : 'Tip: Install as PWA (Add to Home Screen) so Chrome locks your ZIP forever';
  const txt = packCards.length || st.hd || st.thumb || st.audio
    ? `Local Pack: ${packCards.length} cards · ${st.audio} audio loops · ${st.hd} HD arts · ${lockBadge}`
    : `100% local in your browser — supports full asset ZIPs, card art, HD art & audio packs. ${lockBadge}`;
  $('zipStatsText').textContent = txt;
  $('settingsZipStats').textContent = packCards.length || st.hd || st.thumb || st.audio
    ? `${packCards.length} cards · ${st.audio} audio loops · ${st.hd} HD arts`
    : 'No ZIP pack imported yet';
  const pEl = $('settingsPersistStatus');
  const pBtn = $('btnLockStorage');
  if (pEl) {
    const quotaTxt = stor.quotaMB >= 1024 ? `${(stor.quotaMB / 1024).toFixed(1)} GB` : `${stor.quotaMB} MB`;
    const usageTxt = stor.usageMB >= 1024 ? `${(stor.usageMB / 1024).toFixed(2)} GB` : `${stor.usageMB} MB`;
    pEl.textContent = stor.persisted
      ? `🔒 LOCKED PERMANENTLY (${usageTxt} / ${quotaTxt} used) — Chrome will not auto-evict your ZIP`
      : `⚠️ Best-Effort (${usageTxt} / ${quotaTxt}) — Install to Home Screen (PWA) + tap LOCK to prevent auto-clearing`;
    pEl.style.color = stor.persisted ? 'var(--green)' : '#ffd54f';
  }
  if (pBtn) {
    pBtn.textContent = stor.persisted ? '🔒 LOCKED' : 'LOCK';
    pBtn.classList.toggle('on', stor.persisted);
  }
}

$('impZipFile').onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const wrap = $('zipProgWrap');
  const fill = $('zipProgFill');
  const ptxt = $('zipProgText');
  wrap.classList.add('show');
  ptxt.style.display = 'block';
  fill.style.width = '4%';
  ptxt.textContent = `Opening ${file.name}…`;

  try {
    // Request non-evictable Persistent Storage before unpacking the ZIP
    await OpenMixStorage.requestPersistentStorage();
    // Stop & purge all base OpenMix synth audio immediately on ZIP upload
    engine.clearAll();
    engine.clearBufferCache();
    await OpenMixStorage.clearImportedPack();

    const res = await importAssetZip(file, OpenMixStorage, (pct, msg) => {
      fill.style.width = pct + '%';
      ptxt.textContent = msg;
    });
    const locked = await OpenMixStorage.requestPersistentStorage();
    packCards = await OpenMixStorage.listPackCards();
    ctiBindings = await OpenMixStorage.getAllCtiBindings();
    artUrlCache.clear();
    await refreshZipStats();
    populatePackDropdown();
    setMode(currentMode);
    toast(`IMPORTED ${res.cards} CARDS · ${res.audios} LOOPS · ${res.hdArts} HD ARTS!`);
    ptxt.textContent = locked
      ? `Done! ${res.cards} cards, ${res.audios} loops, ${res.hdArts} HD arts locked in permanent storage!`
      : `Done! ${res.cards} cards, ${res.audios} loops saved locally. Tap ⬇ INSTALL (Add to Home Screen) so Chrome keeps it forever!`;
  } catch (err) {
    ptxt.textContent = 'ZIP import failed: ' + (err?.message || err);
    toast('ZIP error: ' + (err?.message || err));
  } finally {
    e.target.value = '';
  }
};

$('btnSettingsImportZip').onclick = () => { closeModal('modalSettings'); openModal('modalImport'); };
$('btnLockStorage').onclick = async () => {
  const ok = await OpenMixStorage.requestPersistentStorage();
  await refreshZipStats();
  toast(ok
    ? '🔒 PERMANENT STORAGE LOCKED!'
    : 'Install to Home Screen (Chrome menu → Install app) so Chrome grants permanent storage!');
};
$('btnClearZipPack').onclick = async () => {
  engine.clearAll();
  engine.clearBufferCache();
  await OpenMixStorage.clearImportedPack();
  packCards = [];
  artUrlCache.clear();
  await refreshZipStats();
  populatePackDropdown();
  setMode(currentMode);
  toast('IMPORTED ZIP PACK CLEARED');
};

// ---- Auto-DJ ----
async function seedStarterMix() {
  const pool = allCards();
  const pickType = (t) => {
    const m = pool.filter((c) => c.type === t);
    return m.length ? m[Math.floor(Math.random() * m.length)] : null;
  };
  for (const [s, t] of [[0, 'lead'], [1, 'loop'], [3, 'beat'], [4, 'bass']]) {
    const c = pickType(t);
    if (c) await engine.playCard(s, c);
  }
  renderStage();
}

function toggleAutoDj() {
  if (currentMode !== 'freestyle') setMode('freestyle');
  autoDjOn = !autoDjOn;
  $('btnAutoDj').classList.toggle('on', autoDjOn);
  if (autoDjTimer) { clearInterval(autoDjTimer); autoDjTimer = null; }
  if (autoDjOn) {
    toast('AUTO-DJ STARTED');
    if (engine.slots.filter((s) => s.card).length < 3) seedStarterMix();
    autoDjTimer = setInterval(async () => {
      if (!autoDjOn || engine.paused || currentMode !== 'freestyle' || document.visibilityState !== 'visible' || !document.hasFocus()) return;
      const idx = Math.floor(Math.random() * 5);
      const allowed = SLOT_RULES[idx].accepts;
      const pool = allCards().filter((c) => allowed.includes(c.type) && c.type !== 'fx' && c.id !== engine.slots[idx].card?.id);
      const next = pool[Math.floor(Math.random() * pool.length)];
      if (next) { await engine.playCard(idx, next); tickerSlot = idx; renderStage(); toast(`AUTO-DJ · ${next.name}`); }
    }, Math.round((60 / engine.bpm) * 16 * 1000));
  } else toast('AUTO-DJ STOPPED');
}

// ---- Single Custom Card Import & Saved Mixes ----
function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(file); });
}

$('btnSaveImport').onclick = async () => {
  const audioFile = $('impAudio').files?.[0];
  if (!audioFile) { toast('Pick an audio file first (or upload a .ZIP above)'); return; }
  const name = ($('impName').value || audioFile.name.replace(/\.[^.]+$/, '')).trim();
  const artist = ($('impArtist').value || 'Custom').trim();
  const type = $('impType').value || 'loop';
  const bpm = Math.max(70, Math.min(150, Number($('impBpm').value) || 120));
  const ctiVal = Number($('impCti').value) || 0;
  let artUrl = BUILTIN_CARDS.find((c) => c.type === type)?.art || BUILTIN_CARDS[0].art;
  const artFile = $('impArt').files?.[0];
  if (artFile) { try { artUrl = await readFileAsDataUrl(artFile); } catch { } }

  const card = { id: 'custom_' + Date.now(), name, artist, type, power: 2, bpm, key: 'C', mode: 'minor', pack: 'My Custom Cards', art: artUrl, audioBlob: audioFile, isCustom: true, cti: ctiVal || null };
  await OpenMixStorage.saveCustomCard(card);
  if (ctiVal > 0) { await OpenMixStorage.setCtiBinding(ctiVal, card.id); ctiBindings[ctiVal] = card.id; }
  customCards = await OpenMixStorage.listCustomCards();
  $('impAudio').value = ''; $('impArt').value = ''; $('impName').value = ''; $('impCti').value = '';
  closeModal('modalImport');
  await engine.playCard(selectedSlot, card);
  renderStage();
  toast(`IMPORTED · ${card.name}`);
};

function renderMixesList() {
  const list = $('mixList');
  list.innerHTML = '';
  if (savedMixes.length === 0) { list.innerHTML = `<div style="text-align:center;color:var(--dim);padding:16px;font-size:13px">No saved mixes yet.</div>`; return; }
  for (const m of savedMixes) {
    const row = document.createElement('div');
    row.className = 'mix-row';
    row.innerHTML = `<div style="min-width:0;flex:1"><div style="font-weight:800;font-size:14px">${escapeHtml(m.name)}</div><div style="font-size:11px;color:var(--dim)">${m.bpm} BPM · ${KEY_NAMES[m.keyIndex || 0]} MIN · ${(m.slots || []).filter(Boolean).length} cards</div></div><div style="display:flex;gap:6px"><button class="pill on" data-load="${m.id}">LOAD</button><button class="pill" data-del="${m.id}">✕</button></div>`;
    row.querySelector('[data-load]').onclick = async () => {
      if (currentMode !== 'freestyle') setMode('freestyle');
      engine.clearAll();
      for (let i = 0; i < 5; i++) {
        const s = m.slots?.[i];
        if (!s?.cardId) continue;
        const c = cardById(s.cardId);
        if (c) {
          await engine.playCard(i, c);
          if (Array.isArray(s.partVolumes) && s.partVolumes.length === 2) {
            engine.setSlotPartVolume(i, 0, s.partVolumes[0]);
            engine.setSlotPartVolume(i, 1, s.partVolumes[1]);
          } else {
            engine.setSlotVolume(i, s.volume ?? 0.85);
          }
        }
      }
      engine.setBpm(m.bpm || 120, true);
      engine.setKeyIndex(m.keyIndex || 0, true);
      renderStage(); closeModal('modalMixes'); toast(`LOADED · ${m.name}`);
    };
    row.querySelector('[data-del]').onclick = async () => { await OpenMixStorage.deleteMix(m.id); savedMixes = await OpenMixStorage.listMixes(); renderMixesList(); };
    list.appendChild(row);
  }
}

$('btnSaveMix').onclick = async () => {
  if (!engine.slots.some((s) => s.card)) { toast('Add at least 1 card first'); return; }
  const name = ($('mixNameIn').value || `Mix ${savedMixes.length + 1}`).trim();
  await OpenMixStorage.saveMix({ id: 'mix_' + Date.now(), name, bpm: engine.bpm, keyIndex: engine.keyIndex, savedAt: Date.now(), slots: engine.slots.map((s) => (s.card ? { cardId: s.card.id, volume: s.volume, partVolumes: [...s.partVolumes] } : null)) });
  savedMixes = await OpenMixStorage.listMixes(); $('mixNameIn').value = ''; renderMixesList(); toast(`SAVED · ${name}`);
};

// ---- Web Bluetooth ----
async function connectOrToggleBle() {
  // CRITICAL: Unlock Web Audio synchronously inside this user gesture so physical cards dropped on the board play immediately!
  engine.ensureContext();
  engine.setFocusActive(true, false);
  if (bleBoard.connected) { bleBoard.disconnect(); toast('BOARD DISCONNECTED'); return; }
  if (!WebNfcBoard.isSupported()) {
    const isHttpLan = location.protocol === 'http:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1';
    toast(isHttpLan
      ? 'Chrome requires HTTPS (live GitHub Pages) or localhost for Bluetooth boards'
      : 'Open in Chrome on Android or Desktop for Bluetooth board pairing');
    return;
  }
  try {
    toast('SELECT YOUR BLUETOOTH BOARD…');
    await bleBoard.connect();
    engine.ensureContext();
    engine.setFocusActive(true, false);
    ensureWakeLock();
    syncBoardLeds();
  } catch (err) {
    if (err?.name !== 'NotFoundError') toast('Bluetooth: ' + (err?.message || err));
  }
}

bleBoard.addEventListener('status', (e) => {
  const { connected, name, battery, firmware } = e.detail;
  $('btnBle').classList.toggle('ble-on', connected);
  $('bleDiagText').textContent = connected ? `Connected: ${name} · FW ${firmware || '?'} · Battery ${battery >= 0 ? battery + '%' : '—'}` : 'Not connected — tap 📡 in top bar';
  $('btnBleAction').textContent = connected ? 'DISCONNECT' : 'PAIR';
  if (connected) toast(`CONNECTED · ${name}`);
});
bleBoard.addEventListener('button', () => {
  engine.triggerMixDrop();
  toast('BOARD BUTTON · MIX DROP!');
});
bleBoard.addEventListener('slot', async (e) => {
  const { slot, topCti } = e.detail;
  if (!topCti) { engine.stopSlot(slot, true); renderStage(); return; }
  const ctiNum = Number(topCti);
  const mappedId = ctiBindings[ctiNum] || ctiBindings[String(ctiNum)];
  let card = mappedId ? cardById(mappedId) : null;
  if (!card) {
    card = allCards().find((c) => Number(c.cti) === ctiNum) || null;
  }
  if (!card) {
    lastUnmappedCti = ctiNum;
    const pool = allCards().filter((c) => SLOT_RULES[slot].accepts.includes(c.type) && c.type !== 'fx');
    card = pool[ctiNum % pool.length] || allCards()[ctiNum % allCards().length];
    $('impCti').value = String(ctiNum);
  }
  if (card) {
    ensureWakeLock();
    await engine.playCard(slot, card);
    tickerSlot = slot;
    renderStage();
    toast(`BOARD SLOT ${slot + 1} · ${card.name}`);
  }
});

// ---- 60 fps Pulsing Neon Wave Lines + Per-Slot Slanted VU Bars ----
const canvas = $('pulseLines');
const ctx2d = canvas.getContext('2d');
function resizeCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = canvas.clientWidth * dpr;
  canvas.height = canvas.clientHeight * dpr;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

const RIBBON_COLORS = ['#FFF100', '#EB0C6D', '#C878FF', '#00BFF3', '#50B048'];
function animatePulse(nowMs) {
  requestAnimationFrame(animatePulse);
  const w = canvas.width, h = canvas.height;
  ctx2d.clearRect(0, 0, w, h);

  const beatPhase = engine.getBeatPhase();
  const beatPulse = Math.pow(Math.max(0, 1 - beatPhase * 2.2), 2);
  const { level, bass } = engine.getEnergy();
  const anyPlaying = engine.slots.some((s) => s.card && !s.muted) && !engine.paused;
  const ampBase = anyPlaying ? (0.35 + level * 1.45 + bass * 0.9 + beatPulse * 0.65) : 0.14;
  const t = nowMs * 0.0022;

  const centerY = h * 0.52;
  for (let r = 0; r < 5; r++) {
    const sl = engine.slots[r];
    const slotLv = engine.getSlotLevel(r);
    const active = sl.card && !sl.muted && !engine.paused;
    const col = active ? visualColorsForCardInSlot(sl.card, r).glow : RIBBON_COLORS[r];
    const yOff = (r - 2) * (h * 0.045);
    const amp = (active ? (14 + slotLv * 48 + beatPulse * 18) : 6) * (h / 600) * ampBase;

    ctx2d.save();
    ctx2d.beginPath();
    const steps = 64;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = u * w;
      const env = Math.sin(u * Math.PI);
      const y = centerY + yOff + Math.sin(u * (5 + r * 1.1) + t * (1.2 + r * 0.25)) * amp * env + Math.cos(u * 11 - t * 2.4 + r) * (amp * 0.28) * env;
      if (i === 0) ctx2d.moveTo(x, y); else ctx2d.lineTo(x, y);
    }
    ctx2d.strokeStyle = col;
    ctx2d.lineWidth = (active ? 2.6 + slotLv * 2.4 : 1.2) * (w / 1000 + 0.6);
    ctx2d.globalAlpha = active ? (0.38 + slotLv * 0.42) : 0.14;
    ctx2d.shadowColor = col;
    ctx2d.shadowBlur = active ? 16 : 6;
    ctx2d.stroke();
    ctx2d.restore();
  }

  for (let i = 0; i < 5; i++) {
    const vu = document.getElementById(`vu-${i}`);
    if (!vu) continue;
    const lv = engine.getSlotLevel(i);
    const bars = vu.children;
    if (bars.length === 3) {
      bars[0].style.setProperty('--lvl', Math.min(1, lv * 1.25 + (lv > 0.02 ? beatPulse * 0.18 : 0)).toFixed(3));
      bars[1].style.setProperty('--lvl', Math.min(1, lv * 1.05 + (lv > 0.02 ? Math.sin(t * 3 + i) * 0.1 : 0)).toFixed(3));
      bars[2].style.setProperty('--lvl', Math.min(1, lv * 0.92 + (lv > 0.02 ? beatPulse * 0.28 : 0)).toFixed(3));
    }
  }
}
requestAnimationFrame(animatePulse);

// ---- Bindings ----
$('btnAutoDj').onclick = toggleAutoDj;
$('btnBle').onclick = connectOrToggleBle;
$('btnBleAction').onclick = connectOrToggleBle;
$('btnMixes').onclick = () => { renderMixesList(); openModal('modalMixes'); };
$('btnImport').onclick = () => { if (lastUnmappedCti) $('impCti').value = String(lastUnmappedCti); refreshZipStats(); openModal('modalImport'); };
$('btnOpenImportFromLib').onclick = () => { closeModal('modalCards'); refreshZipStats(); openModal('modalImport'); };
$('btnSettings').onclick = () => { refreshZipStats(); openModal('modalSettings'); };
$('btnCards').onclick = () => openCardsDrawer(selectedSlot, true);
$('btnReplayIntro').onclick = () => { closeModal('modalSettings'); bootSplash(true); };

function toggleStudioBar() {
  const open = $('studioBar').classList.toggle('open');
  $('btnStudioToggle').textContent = open ? '⌄' : '⌃';
  $('btnBpmToggle').classList.toggle('open', open);
  $('btnKey').classList.toggle('open', open);
}
$('btnStudioToggle').onclick = toggleStudioBar;
$('btnBpmToggle').onclick = toggleStudioBar;
$('btnKey').onclick = toggleStudioBar;

// Build exact 12 Circle-of-Fifths key ticks (C, G, D, A, E, B, Gb, Db, Ab, Eb, Bb, F — no # sharps!)
const keyTicksEl = $('keyTicks');
if (keyTicksEl) {
  keyTicksEl.innerHTML = '';
  CIRCLE_KEYS.forEach((lbl, pos) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = lbl;
    b.onclick = () => { engine.setCirclePos(pos, true); syncTempoKeyUi(); };
    keyTicksEl.appendChild(b);
  });
}

$('sliderBpm').oninput = (e) => {
  engine.setBpm(Number(e.target.value), false);
  syncTempoKeyUi();
};
$('sliderBpm').onchange = (e) => {
  engine.setBpm(Number(e.target.value), true);
  syncTempoKeyUi();
};
$('btnBpmDown').onclick = () => { engine.setBpm(engine.bpm - 1, true); syncTempoKeyUi(); };
$('btnBpmUp').onclick = () => { engine.setBpm(engine.bpm + 1, true); syncTempoKeyUi(); };

$('sliderKey').oninput = (e) => {
  engine.setCirclePos(Number(e.target.value), false);
  syncTempoKeyUi();
};
$('sliderKey').onchange = (e) => {
  engine.setCirclePos(Number(e.target.value), true);
  syncTempoKeyUi();
};
$('btnKeyDown').onclick = () => { engine.shiftKey(-1); syncTempoKeyUi(); };
$('btnKeyUp').onclick = () => { engine.shiftKey(1); syncTempoKeyUi(); };

$('btnScaleMode').onclick = () => {
  engine.setMinor(!engine.minor);
  syncTempoKeyUi();
};

$('btnDrop').onclick = () => {
  engine.triggerMixDrop();
  toast('MIX DROP!');
};
$('btnPause').onclick = () => { engine.setPaused(!engine.paused); renderStage(); };
$('btnClearTop').onclick = () => { engine.clearAll(); renderStage(); toast('BOARD CLEARED'); };
$('btnClearBoard').onclick = () => { engine.clearAll(); renderStage(); closeModal('modalSettings'); toast('BOARD CLEARED'); };

$('selDimmer').onchange = (e) => { bleBoard.dimmer = Number(e.target.value); OpenMixStorage.setPrefs({ dimmer: bleBoard.dimmer }); syncBoardLeds(); };
const APP_VERSION = 27;
let swRegRef = null;
let lastUpdateCheckAt = 0;

async function forceUpdateApp() {
  toast('UPDATING OPENMIX WEB…');
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch { }
  const cleanUrl = location.origin + location.pathname;
  location.replace(cleanUrl);
}

// ---- Forced Landscape Orientation Lock ----
async function lockLandscape(withFullscreen = false) {
  try {
    if (withFullscreen && !document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    }
    if (screen.orientation?.lock) {
      await screen.orientation.lock('landscape');
    }
  } catch { }
}
$('btnForceLandscape').onclick = async () => {
  await lockLandscape(true);
  ensureWakeLock();
};
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) lockLandscape(false);
});

// ---- Automatic Update Checker & OS Notifications ----
function syncNotifUi() {
  const statusEl = $('settingsNotifStatus');
  const btnEl = $('btnToggleNotifs');
  if (!statusEl || !btnEl) return;
  if (!('Notification' in window)) {
    statusEl.textContent = 'Browser notifications are not supported on this device (in-app update banner still works!)';
    btnEl.textContent = 'N/A';
    btnEl.classList.remove('on');
    btnEl.disabled = true;
    return;
  }
  const perm = Notification.permission;
  if (perm === 'granted') {
    statusEl.textContent = '🔔 ENABLED — You will be notified whenever a new OpenMix Web update drops';
    statusEl.style.color = '#50B048';
    btnEl.textContent = '✓ ON';
    btnEl.classList.add('on');
  } else if (perm === 'denied') {
    statusEl.textContent = 'Blocked in Chrome site settings — allow notifications for this site to enable alerts';
    statusEl.style.color = '#ff7b8a';
    btnEl.textContent = 'BLOCKED';
    btnEl.classList.remove('on');
  } else {
    statusEl.textContent = 'Tap ENABLE to get phone notifications whenever a new OpenMix Web version drops';
    statusEl.style.color = '';
    btnEl.textContent = '🔔 ENABLE';
    btnEl.classList.add('on');
  }
}

async function registerPeriodicUpdateCheck(reg) {
  try {
    if (!reg || !('periodicSync' in reg)) return;
    if (navigator.permissions?.query) {
      const st = await navigator.permissions.query({ name: 'periodic-background-sync' });
      if (st.state !== 'granted') return;
    }
    await reg.periodicSync.register('openmix-update-check', { minInterval: 12 * 60 * 60 * 1000 });
  } catch { }
}

async function sendOsNotification(title, body, data = {}) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  const opts = {
    body,
    icon: './pwa-icon-192.png',
    badge: './pwa-icon-192.png',
    tag: data.tag || 'openmix-web-update',
    renotify: true,
    data,
  };
  try {
    const reg = swRegRef || (navigator.serviceWorker ? await navigator.serviceWorker.ready.catch(() => null) : null);
    if (reg?.showNotification) {
      await reg.showNotification(title, opts);
      return true;
    }
    new Notification(title, opts);
    return true;
  } catch {
    return false;
  }
}

function showUpdateBanner(label, notes) {
  const txt = notes ? `✨ ${label} AVAILABLE · ${notes}` : `✨ OPENMIX WEB ${label} AVAILABLE`;
  $('updateBannerText').textContent = txt;
  $('updateBanner').classList.add('show');
  const st = $('settingsUpdateStatus');
  if (st) {
    st.textContent = `New version ${label} is ready! Tap ↻ UPDATE to install (keeps your ZIP & mixes)`;
    st.style.color = 'var(--accent)';
  }
}

async function notifyUpdateAvailable(version, label, notes, forceNotify = false) {
  showUpdateBanner(label, notes);
  const lastNotified = Number(localStorage.getItem('openmix_notified_ver') || 0);
  if (forceNotify || version > lastNotified) {
    localStorage.setItem('openmix_notified_ver', String(version));
    const body = notes ? `${notes} — Tap to update OpenMix Web.` : 'A new version of OpenMix Web is ready. Tap to update.';
    await sendOsNotification(`OpenMix Web ${label} Available`, body, {
      action: 'update',
      url: './?applyUpdate=1',
      version,
      tag: 'openmix-web-update',
    });
  }
}

async function checkForAppUpdate(manual = false) {
  const now = Date.now();
  if (!manual && now - lastUpdateCheckAt < 5 * 60 * 1000) return;
  lastUpdateCheckAt = now;
  try {
    if (swRegRef) swRegRef.update().catch(() => {});
    const resp = await fetch(`./version.json?t=${now}`, { cache: 'no-store' });
    if (!resp.ok) {
      if (manual) toast('COULD NOT REACH UPDATE SERVER');
      return;
    }
    const data = await resp.json();
    const remoteVer = Number(data?.version || 0);
    if (remoteVer > APP_VERSION) {
      const label = data.label || `v${remoteVer}`;
      await notifyUpdateAvailable(remoteVer, label, data.notes || '', manual);
      if (manual) toast(`UPDATE ${label} AVAILABLE!`);
    } else if (manual) {
      toast(`UP TO DATE (v${APP_VERSION})`);
      const st = $('settingsUpdateStatus');
      if (st) { st.textContent = `You're on the latest version (v${APP_VERSION})`; st.style.color = '#50B048'; }
    }
  } catch {
    if (manual) toast('OFFLINE — COULD NOT CHECK UPDATES');
  }
}

$('btnForceUpdateApp').onclick = forceUpdateApp;
$('btnBannerUpdate').onclick = forceUpdateApp;
$('btnBannerDismiss').onclick = () => $('updateBanner').classList.remove('show');
$('btnCheckUpdateNow').onclick = () => checkForAppUpdate(true);
$('btnToggleNotifs').onclick = async () => {
  if (!('Notification' in window)) { toast('Notifications not supported on this browser'); return; }
  if (Notification.permission === 'denied') {
    toast('Enable Notifications in Chrome Site Settings for this site');
    return;
  }
  if (Notification.permission === 'granted') {
    await sendOsNotification('OpenMix Web Notifications Active', `You're on v${APP_VERSION}. We'll notify you as soon as a new update drops!`, { tag: 'openmix-web-test' });
    toast('TEST NOTIFICATION SENT!');
    return;
  }
  try {
    const res = await Notification.requestPermission();
    syncNotifUi();
    if (res === 'granted') {
      if (swRegRef) registerPeriodicUpdateCheck(swRegRef);
      await sendOsNotification('OpenMix Web Notifications Enabled', `You'll get notified whenever a new OpenMix Web update drops!`, { tag: 'openmix-web-welcome' });
      toast('UPDATE NOTIFICATIONS ENABLED!');
    } else {
      toast('Notifications permission declined');
    }
  } catch {
    toast('Could not request notification permission');
  }
};

$('btnOpenLiveHost').onclick = () => {
  let u = ($('liveHostUrl').value || '').trim();
  if (!u) { toast('Enter your PC or Android OpenMix IP / Online Room URL'); return; }
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  OpenMixStorage.setPrefs({ liveHostUrl: u });
  location.href = u;
};

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  let swRefreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swRefreshing) return;
    swRefreshing = true;
    location.reload();
  });
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'OPENMIX_APPLY_UPDATE') forceUpdateApp();
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    swRegRef = reg;
    reg.update().catch(() => {});
    registerPeriodicUpdateCheck(reg);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          checkForAppUpdate(false);
          showUpdateBanner(`v${APP_VERSION + 1}`, 'New update downloaded');
        }
      });
    });
  }).catch(() => {});
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; $('btnInstall').style.display = 'inline-flex'; });
$('btnInstall').onclick = async () => { if (!deferredInstall) return; deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch { } deferredInstall = null; $('btnInstall').style.display = 'none'; };
window.addEventListener('appinstalled', async () => {
  $('btnInstall').style.display = 'none';
  const locked = await OpenMixStorage.requestPersistentStorage();
  await refreshZipStats();
  toast(locked ? 'OPENMIX INSTALLED · STORAGE LOCKED FOREVER!' : 'OPENMIX INSTALLED!');
});

// ---- Always-On Screen Wake Lock (keeps phone/tablet screen awake while OpenMix Web is open!) ----
let wakeLockSentinel = null;
let wakeLockPending = false;

async function ensureWakeLock() {
  if (document.visibilityState !== 'visible') return;
  if (!('wakeLock' in navigator) || !navigator.wakeLock?.request) return;
  if ((wakeLockSentinel && !wakeLockSentinel.released) || wakeLockPending) return;
  wakeLockPending = true;
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    wakeLockSentinel = sentinel;
    sentinel.addEventListener('release', () => {
      if (wakeLockSentinel === sentinel) wakeLockSentinel = null;
    });
  } catch { } finally {
    wakeLockPending = false;
  }
}

function releaseWakeLock() {
  const s = wakeLockSentinel;
  wakeLockSentinel = null;
  if (s && !s.released) {
    try { s.release().catch(() => {}); } catch { }
  }
}

// ---- Strict Tab-Visibility Audio Playback (Never Plays in Background or Closed!) ----
// Uses visibilitychange / pagehide / beforeunload / freeze (NOT window.blur, which falsely fires on
// Chrome's Bluetooth device picker & file picker dialogs while the user is still inside OpenMix Web!).
function syncAudioFocus() {
  const visible = document.visibilityState === 'visible';
  engine.setFocusActive(visible, false);
  if (visible) {
    ensureWakeLock();
    lockLandscape(false);
    checkForAppUpdate(false);
  } else {
    releaseWakeLock();
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') {
    engine.setFocusActive(false, false);
    releaseWakeLock();
  } else {
    syncAudioFocus();
  }
});
window.addEventListener('focus', syncAudioFocus);
window.addEventListener('pointerdown', () => {
  if (document.visibilityState === 'visible') {
    engine.ensureContext();
    if (engine._focusSuspended) engine.setFocusActive(true, false);
    ensureWakeLock();
    lockLandscape(false);
  }
}, { passive: true });
window.addEventListener('pagehide', () => { engine.setFocusActive(false, true); releaseWakeLock(); });
window.addEventListener('beforeunload', () => { engine.setFocusActive(false, true); releaseWakeLock(); });
document.addEventListener('freeze', () => { engine.setFocusActive(false, true); releaseWakeLock(); });
window.addEventListener('pageshow', (e) => {
  if (e.persisted) { engine.setFocusActive(false, true); releaseWakeLock(); }
  else syncAudioFocus();
});

async function boot() {
  if (new URLSearchParams(location.search).get('applyUpdate') === '1') {
    await forceUpdateApp();
    return;
  }
  bootSplash(false);
  ensureWakeLock();
  lockLandscape(false);
  syncNotifUi();
  setTimeout(() => checkForAppUpdate(false), 2200);
  setInterval(() => { if (document.visibilityState === 'visible') checkForAppUpdate(false); }, 15 * 60 * 1000);
  OpenMixStorage.requestPersistentStorage().catch(() => {});
  const prefs = OpenMixStorage.getPrefs();
  if (prefs.liveHostUrl) $('liveHostUrl').value = prefs.liveHostUrl;
  if (typeof prefs.dimmer === 'number') { bleBoard.dimmer = prefs.dimmer; $('selDimmer').value = String(prefs.dimmer); }
  if (typeof prefs.partyBest === 'number') party.bestScore = prefs.partyBest;
  if (typeof prefs.puzzleBest === 'number') puzzle.bestScore = prefs.puzzleBest;
  customCards = await OpenMixStorage.listCustomCards();
  packCards = await OpenMixStorage.listPackCards();

  // Auto-heal RefKey / RefBpm / KeyShifts / StingerEndBeat / Types directly from already-stored OPFS ZIP (~10ms!)
  let catalogRepaired = false;
  if (packCards.length > 0 && (!packCards.some((c) => c.hasExplicitRef) || !packCards.some((c) => c.stingerEndBeat))) {
    const opfsZip = await OpenMixStorage.getOpfsZipFile();
    if (opfsZip) {
      const freshCatalog = await readCardsCatalogFromZip(opfsZip);
      if (freshCatalog && freshCatalog.length > 0 && (freshCatalog.some((c) => c.hasExplicitRef) || freshCatalog.some((c) => c.stingerEndBeat))) {
        const byId = new Map(freshCatalog.map((c) => [c.id, c]));
        for (const c of packCards) {
          const f = byId.get(c.id);
          if (!f) continue;
          c.type = f.type;
          c.key = f.key;
          c.mode = f.mode;
          c.nativeBpm = f.nativeBpm;
          c.refKey = f.refKey;
          c.refBpm = f.refBpm;
          c.bpm = f.refBpm;
          c.hasExplicitRef = f.hasExplicitRef;
          c.keyShifts = f.keyShifts || null;
          c.stingerEndBeat = f.stingerEndBeat || null;
        }
        catalogRepaired = true;
      }
    }
  }

  // Also auto-repair any previously imported cards misclassified by filename substring (18 FX cards + lossleader_bass)
  for (const c of packCards) {
    const cidLow = String(c.cid || '').toLowerCase();
    const imgLow = String(c.imageKey || '').toLowerCase();
    let expected = null;
    if (cidLow.endsWith('_fx') || imgLow.startsWith('fx_')) expected = 'fx';
    else if (cidLow.endsWith('_wild')) expected = 'wild';
    else if (cidLow.endsWith('_lead')) expected = 'lead';
    else if (cidLow.endsWith('_loop')) expected = 'loop';
    else if (cidLow.endsWith('_beat')) expected = 'beat';
    else if (cidLow.endsWith('_bass')) expected = 'bass';
    if (expected && c.type !== expected) {
      c.type = expected;
      catalogRepaired = true;
    }
  }
  if (catalogRepaired) {
    await OpenMixStorage.savePackCards(packCards);
    engine.clearBufferCache();
  }
  ctiBindings = await OpenMixStorage.getAllCtiBindings();
  savedMixes = await OpenMixStorage.listMixes();
  await refreshZipStats();
  setMode('freestyle');
}

boot();
