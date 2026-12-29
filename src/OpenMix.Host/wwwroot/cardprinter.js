// OpenMix — Authentic DropMix Physical Card Printer (63x88mm @ 300 DPI = 744x1039px)
// Matches real Hasbro/Harmonix DropMix cards:
//  • Wild Cards: 4-color gradient 3-slice level triangle (filled/hollow) + 4 colored bottom-left instrument icons
//  • Standard Cards (Lead/Loop/Beat/Bass/FX): single-color 3-slice level triangle + single colored bottom-left instrument icon
//  • Pack Icon Picker with every pack/playlist in the game + Automatic Custom Remap import!
(() => {
  const CARD_W = 744;  // 63mm at 300 DPI
  const CARD_H = 1039; // 88mm at 300 DPI
  const BLEED = 36;    // ~3mm print bleed

  const TYPE_COLORS = {
    Lead: { col: '#FFF100', label: 'LEAD', defInst: 'Vocal'   },
    Loop: { col: '#EB0C6D', label: 'LOOP', defInst: 'Guitar'  },
    Beat: { col: '#00BFF3', label: 'BEAT', defInst: 'Drums'   },
    Bass: { col: '#50B048', label: 'BASS', defInst: 'Guitar'  },
    Fx:   { col: '#FFFFFF', label: 'FX',   defInst: 'Sampler' },
    Wild: { col: '#FFFFFF', label: 'WILD', defInst: 'Vocal', wild: true },
  };
  const WILD_SLOTS = [
    { idx: 0, label: 'LEAD', col: '#FFF100', def: 'Vocal'  },
    { idx: 1, label: 'LOOP', col: '#EB0C6D', def: 'Guitar' },
    { idx: 2, label: 'BEAT', col: '#00BFF3', def: 'Drums'  },
    { idx: 3, label: 'BASS', col: '#50B048', def: 'Guitar' },
  ];
  const ALL_INSTRUMENTS = ['Vocal', 'Guitar', 'Synth', 'Drums', 'Horns', 'Strings', 'Sampler'];

  // 24 Bold DropMix-Style Custom Vector Logos / Pack Icons (crisp white monochrome silhouettes at 300 DPI!)
  const CUSTOM_PACK_ICONS = [
    { id: 'custom:om', name: 'OPENMIX', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path d="M16 14c-8.8 0-14 7.5-14 18s5.2 18 14 18 14-7.5 14-18-5.2-18-14-18zm0 28c-4.2 0-6.5-4.1-6.5-10S11.8 22 16 22s6.5 4.1 6.5 10-2.3 10-6.5 10zM33 49V15h8.2l6.8 17.5L54.8 15H62v34h-7.2V28.5L48 45h-4.8l-6.8-16.5V49H33z"/></svg>' },
    { id: 'custom:vinyl', name: 'VINYL', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path fill-rule="evenodd" d="M32 4a28 28 0 1 0 0 56 28 28 0 0 0 0-56zm0 19a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm-18 4a18 18 0 0 1 9.5-15.9l2 3.5A14 14 0 0 0 18 32h-4zm32 0a14 14 0 0 1-7.5 12.4l2 3.5A18 18 0 0 0 50 32h-4z"/></svg>' },
    { id: 'custom:eq', name: 'EQ BARS', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><rect x="6" y="30" width="10" height="26" rx="3"/><rect x="20" y="10" width="10" height="46" rx="3"/><rect x="34" y="20" width="10" height="36" rx="3"/><rect x="48" y="6" width="10" height="50" rx="3"/></svg>' },
    { id: 'custom:bolt', name: 'BOLT', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><polygon points="36,4 11,36 29,36 24,60 53,27 35,27"/></svg>' },
    { id: 'custom:crown', name: 'CROWN', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path d="M6 48L10 18l13 13 9-17 9 17 13-13 4 30H6zm2 5h48v5H8v-5z"/></svg>' },
    { id: 'custom:skull', name: 'SKULL', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path fill-rule="evenodd" d="M32 6C17 6 8 16 8 29c0 8 4 14 10 17v8c0 2.2 1.8 4 4 4h20c2.2 0 4-1.8 4-4v-8c6-3 10-9 10-17C56 16 47 6 32 6zM22 33a5.5 5.5 0 1 1 0-11 5.5 5.5 0 0 1 0 11zm20 0a5.5 5.5 0 1 1 0-11 5.5 5.5 0 0 1 0 11zm-10 2l4 7h-8l4-7zm-6 13h3v6h-3v-6zm6 0h3v6h-3v-6zm6 0h3v6h-3v-6z"/></svg>' },
    { id: 'custom:flame', name: 'FLAME', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path fill-rule="evenodd" d="M35 4c3 11-4 17-4 24 4-3 7-8 7-13 8 7 14 16 14 26 0 11-9 19-20 19S12 52 12 41c0-13 10-24 23-37zm-3 48c5 0 9-4 9-9 0-4-2-8-6-11 0 4-2 7-5 9-3-3-3-7-2-10-4 3-6 8-6 12 0 5 4 9 10 9z"/></svg>' },
    { id: 'custom:star', name: 'STAR', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><polygon points="32,4 40.5,22 60,24.5 45.5,38 49.5,58 32,48 14.5,58 18.5,38 4,24.5 23.5,22"/></svg>' },
    { id: 'custom:diamond', name: 'DIAMOND', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><polygon points="16,10 48,10 60,26 32,58 4,26"/></svg>' },
    { id: 'custom:phones', name: 'PHONES', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path d="M32 8C17.6 8 6 19.6 6 34v14a8 8 0 0 0 8 8h6V36h-7v-2c0-10.5 8.5-19 19-19s19 8.5 19 19v2h-7v20h6a8 8 0 0 0 8-8V34C58 19.6 46.4 8 32 8z"/></svg>' },
    { id: 'custom:tape', name: 'TAPE', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path fill-rule="evenodd" d="M6 14h52a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4zm14 10a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm24 0a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm-17 4h10v6H27v-6zm-9 18l3-5h22l3 5H18z"/></svg>' },
    { id: 'custom:gamepad', name: 'ARCADE', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path fill-rule="evenodd" d="M18 18h28c8.8 0 15 6.8 15 15.5 0 7.2-4.8 12.5-10.8 12.5-4.3 0-7.4-2.5-9.8-5.5H23.6c-2.4 3-5.5 5.5-9.8 5.5C7.8 46 3 40.7 3 33.5 3 24.8 9.2 18 18 18zm1 7v5h-5v5h5v5h5v-5h5v-5h-5v-5h-5zm23 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm6 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/></svg>' },
    { id: 'custom:rocket', name: 'ROCKET', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path fill-rule="evenodd" d="M32 4c10 7 15 18 15 31l7 8-12 2-3 7H25l-3-7-12-2 7-8C17 22 22 11 32 4zm0 15a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zm-5 35h10l-5 8-5-8z"/></svg>' },
    { id: 'custom:ufo', name: 'UFO', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path fill-rule="evenodd" d="M32 10c9 0 15 6 16 14 7 2 12 6 12 10 0 6-12.5 11-28 11S4 40 4 34c0-4 5-8 12-10 1-8 7-14 16-14zm0 5c-5 0-9 3.5-10 8h20c-1-4.5-5-8-10-8zm-15 17a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm15 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm15-2a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM20 48l-4 10h32l-4-10H20z"/></svg>' },
    { id: 'custom:alien', name: 'ALIEN', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path fill-rule="evenodd" d="M32 5C16 5 8 17 8 31c0 14 12 28 24 28s24-14 24-28C56 17 48 5 32 5zM15 29c2-4 8-4 13 1 3 3 3 8 0 10-5 2-12-2-13-11zm34 0c-1 9-8 13-13 11-3-2-3-7 0-10 5-5 11-5 13-1z"/></svg>' },
    { id: 'custom:moon', name: 'MOON', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path d="M38 6C22.5 6 10 18.5 10 34s12.5 28 28 28c7.4 0 14.1-2.8 19.1-7.5A22 22 0 0 1 36 14.2c0-2.9.6-5.7 2-8.2z"/><polygon points="48,10 50,15 55,16 51,19 52,24 48,21 44,24 45,19 41,16 46,15"/></svg>' },
    { id: 'custom:sun', name: 'SUNBURST', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><circle cx="32" cy="32" r="14"/><path d="M29 4h6v10h-6zM29 50h6v10h-6zM4 29h10v6H4zM50 29h10v6H50zM10.8 15l4.2-4.2 7.1 7.1-4.2 4.2zM41.9 46.1l4.2-4.2 7.1 7.1-4.2 4.2zM46.1 10.8l4.2 4.2-7.1 7.1-4.2-4.2zM15 41.9l4.2 4.2-7.1 7.1-4.2-4.2z"/></svg>' },
    { id: 'custom:heart', name: 'HEART', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path d="M32 57C29 54 6 39 6 22c0-9 7-15 15-15 5.4 0 9.4 2.8 11 6.5C33.6 9.8 37.6 7 43 7c8 0 15 6 15 15 0 17-23 32-26 35z"/></svg>' },
    { id: 'custom:note', name: 'NOTES', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path d="M22 12v30.5a9.5 9.5 0 1 0 6 8.8V24l24-5v19.5a9.5 9.5 0 1 0 6 8.8V6L22 12z"/></svg>' },
    { id: 'custom:wave', name: 'WAVE', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="#fff" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 32h7l5-14 7 28 8-34 8 36 7-26 5 10h7"/></svg>' },
    { id: 'custom:8ball', name: '8-BALL', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path fill-rule="evenodd" d="M32 4a28 28 0 1 0 0 56 28 28 0 0 0 0-56zm0 11a14 14 0 1 1 0 28 14 14 0 0 1 0-28z"/><text x="32" y="36" text-anchor="middle" font-family="Arial Black,sans-serif" font-weight="900" font-size="22" fill="#fff">8</text></svg>' },
    { id: 'custom:sakura', name: 'SAKURA', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><g transform="translate(32,32)"><path d="M0-28c7 0 12 10 9 18L0-4l-9-6c-3-8 2-18 9-18z"/><path d="M0-28c7 0 12 10 9 18L0-4l-9-6c-3-8 2-18 9-18z" transform="rotate(72)"/><path d="M0-28c7 0 12 10 9 18L0-4l-9-6c-3-8 2-18 9-18z" transform="rotate(144)"/><path d="M0-28c7 0 12 10 9 18L0-4l-9-6c-3-8 2-18 9-18z" transform="rotate(216)"/><path d="M0-28c7 0 12 10 9 18L0-4l-9-6c-3-8 2-18 9-18z" transform="rotate(288)"/></g></svg>' },
    { id: 'custom:ghost', name: 'GHOST', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path fill-rule="evenodd" d="M32 6C17.6 6 10 16 10 30v26l8-6 7 6 7-6 7 6 7-6 8 6V30C54 16 46.4 6 32 6zm-9 24a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9zm18 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z"/></svg>' },
    { id: 'custom:speaker', name: 'SUBWOOFER', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path fill-rule="evenodd" d="M32 4a28 28 0 1 0 0 56 28 28 0 0 0 0-56zm0 9a19 19 0 1 1 0 38 19 19 0 0 1 0-38zm0 9a10 10 0 1 0 0 20 10 10 0 0 0 0-20z"/></svg>' },
  ];
  const customIconUrl = id => {
    const hit = CUSTOM_PACK_ICONS.find(x => x.id === id);
    return hit ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(hit.svg) : '';
  };

  let layer = null;
  let curCard = null;
  let opts = { bleed: false, side: 'front' }; // 'front' | 'back' | 'pair'
  let pickerLayer = null;
  let pickerCards = null;
  let remappedCards = [];
  let allDecks = []; // { icon, name, season }
  let pickerTab = 'remaps';
  let pickerQuery = '';

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function ensureStyle() {
    if (document.getElementById('om-cp-style')) return;
    const s = document.createElement('style');
    s.id = 'om-cp-style';
    s.textContent = `
      #om-cp-layer{position:fixed;inset:0;z-index:9620;background:rgba(4,5,12,.95);color:#fff;
        font-family:var(--o-avenir,system-ui,sans-serif);display:flex;flex-direction:column;backdrop-filter:blur(10px)}
      #om-cp-layer .cp-hd{display:flex;align-items:center;gap:8px;padding:10px 16px;background:#11131d;border-bottom:1px solid #ffffff1e;flex-wrap:wrap}
      #om-cp-layer .cp-hd b{font:900 15px/1 inherit;letter-spacing:.14em;flex:1;min-width:160px}
      #om-cp-layer .cp-btn{padding:8px 13px;border-radius:999px;border:1.5px solid #ffffff38;background:#1b1e2c;color:#fff;
        font:900 11px/1 inherit;letter-spacing:.1em;cursor:pointer;white-space:nowrap}
      #om-cp-layer .cp-btn:active{transform:scale(.95)}
      #om-cp-layer .cp-btn.pri{background:#fff;color:#000;border-color:#fff}
      #om-cp-layer .cp-btn.on{border-color:#00E5FF;color:#00E5FF;background:rgba(0,229,255,.12)}
      #om-cp-layer .cp-main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(220px,1fr) minmax(280px,420px);gap:14px;padding:12px 16px;overflow:auto}
      @media (max-width:620px){ #om-cp-layer .cp-main{grid-template-columns:1fr;padding:10px 12px} }
      @media (max-height:540px){
        #om-cp-layer .cp-hd{padding:6px 10px;gap:5px}
        #om-cp-layer .cp-hd b{font-size:12.5px;min-width:110px}
        #om-cp-layer .cp-btn{padding:6px 9px;font-size:9.5px}
        #om-cp-layer .cp-main{grid-template-columns:minmax(160px,36vw) 1fr;gap:10px;padding:7px 10px;overflow:hidden}
        #om-cp-layer .cp-left{gap:6px}
        #om-cp-layer canvas{max-height:60vh;max-width:34vw;border-radius:10px}
        #om-cp-layer .cp-right{max-height:100%;overflow-y:auto;padding:8px 10px;gap:7px;border-radius:12px}
        #om-cp-layer .cp-fld input,#om-cp-layer .cp-fld select{padding:5px 8px;font-size:11.5px}
        #om-cp-layer .cp-chip{padding:4px 7px;font-size:9.5px}
        #om-cp-layer .cp-packs{max-height:110px}
        #om-cp-picker .cpp-hd{padding:7px 10px;gap:6px}
        #om-cp-picker .cpp-hd b{font-size:12.5px}
        #om-cp-picker .cpp-btn{padding:6px 10px;font-size:9.5px}
        #om-cp-picker .cpp-bar{padding:6px 10px 4px}
        #om-cp-picker input{padding:7px 10px;font-size:12px}
        #om-cp-picker .cpp-grid{grid-template-columns:repeat(auto-fill,minmax(108px,1fr));gap:7px;padding:7px 10px 14px}
      }
      #om-cp-layer .cp-left{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;min-height:0}
      #om-cp-layer canvas{max-height:66vh;max-width:92vw;width:auto;height:auto;border-radius:16px;box-shadow:0 24px 64px rgba(0,0,0,.9);background:transparent}
      #om-cp-layer .cp-opts{display:flex;align-items:center;justify-content:center;gap:7px;flex-wrap:wrap}
      #om-cp-layer .cp-right{background:#111420;border:1.5px solid #ffffff1c;border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:10px;overflow-y:auto}
      #om-cp-layer .cp-sec{font:900 10.5px/1 inherit;letter-spacing:.15em;color:#8f9ab4;margin-top:2px}
      #om-cp-layer .cp-fld{display:flex;flex-direction:column;gap:4px}
      #om-cp-layer .cp-fld label{font:800 10px/1 inherit;letter-spacing:.12em;color:#99a4be}
      #om-cp-layer .cp-fld input,#om-cp-layer .cp-fld select{padding:7px 10px;border-radius:8px;border:1.5px solid #ffffff26;background:#090b12;color:#fff;font:700 13px/1.2 inherit;outline:none}
      #om-cp-layer .cp-row2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
      #om-cp-layer .cp-insts{display:flex;flex-wrap:wrap;gap:5px}
      #om-cp-layer .cp-chip{padding:6px 9px;border-radius:999px;border:1.5px solid #ffffff26;background:#0b0d16;color:#9aa4bc;font:800 10.5px/1 inherit;letter-spacing:.08em;cursor:pointer}
      #om-cp-layer .cp-chip.on{border-color:#00E5FF;color:#fff;background:rgba(0,229,255,.18)}
      #om-cp-layer .cp-wgrid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
      #om-cp-layer .cp-wbox{display:flex;flex-direction:column;gap:3px;padding:6px 8px;border-radius:9px;background:#0a0c14;border:1.5px solid var(--wc,#fff4)}
      #om-cp-layer .cp-wbox label{font:900 9.5px/1 inherit;letter-spacing:.12em;color:var(--wc,#fff)}
      #om-cp-layer .cp-wbox select{padding:5px 6px;font-size:12px;border-color:#ffffff22}
      #om-cp-layer .cp-packs{display:grid;grid-template-columns:repeat(auto-fill,minmax(52px,1fr));gap:6px;max-height:152px;overflow-y:auto;padding:4px;background:#080a10;border:1px solid #ffffff1a;border-radius:10px}
      #om-cp-layer .cp-pk{display:flex;flex-direction:column;align-items:center;gap:3px;padding:6px 3px;border-radius:8px;border:1.5px solid #ffffff18;background:#121522;cursor:pointer}
      #om-cp-layer .cp-pk.on{border-color:#00E5FF;background:rgba(0,229,255,.18);box-shadow:0 0 12px rgba(0,229,255,.35)}
      #om-cp-layer .cp-pk i{width:28px;height:28px;background:#fff;-webkit-mask:center/contain no-repeat;mask:center/contain no-repeat;display:block}
      #om-cp-layer .cp-pk span{font:800 8px/1 inherit;color:#b8c2da;text-align:center;max-width:48px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-transform:uppercase}
      #om-cp-layer .cp-tip{font:600 11px/1.35 inherit;color:#93a0bc}

      #om-cp-picker{position:fixed;inset:0;z-index:9615;background:#070910;color:#fff;font-family:var(--o-avenir,system-ui,sans-serif);
        display:flex;flex-direction:column;overflow:hidden}
      #om-cp-picker .cpp-hd{display:flex;align-items:center;gap:8px;padding:12px 16px;background:#111420;border-bottom:1px solid #ffffff1c;flex-wrap:wrap}
      #om-cp-picker .cpp-hd b{font:900 15px/1 inherit;letter-spacing:.14em;flex:1;min-width:160px}
      #om-cp-picker .cpp-btn{padding:8px 14px;border-radius:999px;border:1.5px solid #ffffff38;background:#1b1e2c;color:#fff;
        font:900 11px/1 inherit;letter-spacing:.1em;cursor:pointer}
      #om-cp-picker .cpp-btn.on{border-color:#00E5FF;color:#00E5FF;background:rgba(0,229,255,.14)}
      #om-cp-picker .cpp-bar{padding:10px 16px 6px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
      #om-cp-picker input{flex:1;min-width:200px;padding:10px 14px;border-radius:12px;border:1.5px solid #ffffff28;background:#0d1018;color:#fff;
        font:600 14px/1.2 inherit;outline:none;box-sizing:border-box}
      #om-cp-picker .cpp-grid{flex:1;min-height:0;overflow-y:auto;padding:10px 16px 20px;display:grid;
        grid-template-columns:repeat(auto-fill,minmax(138px,1fr));gap:10px;align-content:start}
      #om-cp-picker .cpp-card{position:relative;background:#121522;border:1.5px solid #ffffff1c;border-radius:11px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column}
      #om-cp-picker .cpp-card.custom{border-color:#00E5FF88}
      #om-cp-picker .cpp-card:active{transform:scale(.96)}
      #om-cp-picker .cpp-card img{width:100%;aspect-ratio:1/1;object-fit:cover;display:block;background:#000}
      #om-cp-picker .cpp-card .bar{height:4px}
      #om-cp-picker .cpp-card .cm{padding:6px 8px}
      #om-cp-picker .cpp-card .cm b{display:block;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-cp-picker .cpp-card .cm span{display:block;font-size:10px;color:#9aa4bc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #om-cp-picker .cpp-tag{position:absolute;top:6px;left:6px;padding:3px 7px;border-radius:999px;background:#00E5FF;color:#000;font:900 9px/1 inherit;letter-spacing:.09em}
    `;
    document.head.appendChild(s);
  }

  function loadImg(url) {
    return new Promise(resolve => {
      if (!url) { resolve(null); return; }
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = url;
    });
  }

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawTintedIcon(ctx, img, x, y, w, h, color) {
    const tmp = document.createElement('canvas');
    tmp.width = Math.max(1, Math.round(w));
    tmp.height = Math.max(1, Math.round(h));
    const tctx = tmp.getContext('2d');
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const sc = Math.min(tmp.width / iw, tmp.height / ih);
    const dw = iw * sc, dh = ih * sc;
    tctx.drawImage(img, (tmp.width - dw) / 2, (tmp.height - dh) / 2, dw, dh);
    tctx.globalCompositeOperation = 'source-in';
    tctx.fillStyle = color;
    tctx.fillRect(0, 0, tmp.width, tmp.height);
    ctx.drawImage(tmp, x, y, w, h);
  }

  function measureTracked(ctx, text, tracking) {
    const s = String(text || '');
    if (!s) return 0;
    let w = 0;
    for (let i = 0; i < s.length; i++) w += ctx.measureText(s[i]).width;
    return w + Math.max(0, s.length - 1) * tracking;
  }

  function drawTrackedText(ctx, text, x, y, tracking, align) {
    const s = String(text || '');
    if (!s) return 0;
    const totalW = measureTracked(ctx, s, tracking);
    let cx = x;
    if (align === 'center') cx = x - totalW / 2;
    else if (align === 'right') cx = x - totalW;
    const prevAlign = ctx.textAlign;
    ctx.textAlign = 'left';
    for (let i = 0; i < s.length; i++) {
      ctx.fillText(s[i], cx, y);
      cx += ctx.measureText(s[i]).width + tracking;
    }
    ctx.textAlign = prevAlign;
    return totalW;
  }

  function drawCropMarks(ctx, x, y, w, h) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.68)';
    ctx.lineWidth = 2;
    const len = 22, gap = 8;
    const corners = [
      [x, y, -1, -1], [x + w, y, 1, -1],
      [x, y + h, -1, 1], [x + w, y + h, 1, 1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * gap, cy); ctx.lineTo(cx + dx * (gap + len), cy);
      ctx.moveTo(cx, cy + dy * gap); ctx.lineTo(cx, cy + dy * (gap + len));
      ctx.stroke();
    }
    ctx.restore();
  }

  function remapEntryToCard(entry) {
    const r = entry.remap || {};
    const eff = entry.effective || {};
    const orig = entry.original || {};
    const insts = (Array.isArray(r.customInstruments) && r.customInstruments.length)
      ? r.customInstruments
      : ((Array.isArray(eff.instruments) && eff.instruments.length) ? eff.instruments : (orig.instruments || []));
    return {
      uid: entry.uid || r.uid || '',
      cid: r.targetCid || eff.cid || orig.cid || 'CUSTOM',
      name: r.customName || eff.name || orig.name || 'CUSTOM TRACK',
      artist: r.customArtist || eff.artist || orig.artist || 'CUSTOM ARTIST',
      type: r.customType || eff.type || orig.type || 'Lead',
      power: Number(r.customPower) || Number(eff.power) || Number(orig.power) || 2,
      bpm: Number(r.customBpm) || Number(eff.bpm) || Number(orig.bpm) || 120,
      key: r.customKey || eff.key || orig.key || '',
      mode: r.customMode || eff.mode || orig.mode || '',
      image: r.customImage || eff.image || orig.image || '',
      icon: eff.icon || orig.icon || '',
      instruments: insts,
      serial: `OM ${(entry.uid || r.uid || 'CUSTOM').slice(-6).toUpperCase()}`,
      num: '01/15',
      isCustom: true,
    };
  }

  async function fetchRemapsList() {
    try {
      const d = await fetch('/api/remaps').then(r => r.json());
      const out = [];
      const seen = new Set();
      for (const e of (d.remaps || [])) {
        if (!e || !e.uid || seen.has(e.uid)) continue;
        seen.add(e.uid);
        out.push(remapEntryToCard(e));
      }
      for (const e of (d.onBoard || [])) {
        if (!e || !e.uid || !e.isRemapped || seen.has(e.uid)) continue;
        seen.add(e.uid);
        out.push(remapEntryToCard(e));
      }
      remappedCards = out;
    } catch { remappedCards = []; }
    return remappedCards;
  }

  async function fetchAllDecks() {
    if (allDecks.length) return allDecks;
    try {
      const d = await fetch('/api/decks').then(r => r.json());
      if (d && Array.isArray(d.decks)) {
        allDecks = d.decks.filter(x => x && x.icon).map(x => ({
          icon: x.icon,
          name: x.name || x.icon,
          season: x.season || 1,
        }));
      }
    } catch {}
    return allDecks;
  }

  // ---- Draw the Iconic 3-Band DropMix Right-Triangle Level Indicator (Top-Left Corner!) ----
  // Level 1 = bottom triangle, Level 2 = middle trapezoid, Level 3 = top trapezoid
  // Lit levels = SOLID FILL; Unlit levels = HOLLOW BLACK INTERIOR with crisp colored/gradient outline!
  function drawLevelTriangle(ctx, power, isWild, solidColor) {
    const tx = 36, ty = 36;
    const tw = 166; // horizontal leg at top
    const th = 228; // vertical leg on left
    const gap = 11; // crisp black separator between the 3 slices
    const strokeW = 9;

    // Right edge X on the hypotenuse at any Y in [ty, ty + th]
    const rx = y => tx + tw * Math.max(0, 1 - (y - ty) / th);

    // Build shared brush (4-color Wild gradient matching Disturbed card, OR solid card color!)
    let brush = solidColor;
    if (isWild) {
      const g = ctx.createLinearGradient(tx, ty, tx + 24, ty + th);
      g.addColorStop(0.00, '#FFF100'); // Yellow top
      g.addColorStop(0.28, '#EB0C6D'); // Magenta/Pink upper-mid
      g.addColorStop(0.54, '#8A78FF'); // Soft Violet transition
      g.addColorStop(0.74, '#00BFF3'); // Cyan-Blue lower-mid
      g.addColorStop(1.00, '#50B048'); // Green bottom tip
      brush = g;
    }

    // 3 slices from bottom (Level 1) to top (Level 3)
    const slices = [
      { level: 3, y0: ty,           y1: ty + 62 },
      { level: 2, y0: ty + 62 + gap, y1: ty + 136 },
      { level: 1, y0: ty + 136 + gap, y1: ty + th, tip: true },
    ];

    for (const sl of slices) {
      const lit = sl.level <= power;
      ctx.save();
      ctx.beginPath();
      if (sl.tip) {
        // Bottom triangle tip
        ctx.moveTo(tx, sl.y0);
        ctx.lineTo(rx(sl.y0), sl.y0);
        ctx.lineTo(tx, sl.y1);
      } else {
        // Upper / middle trapezoid (rounded very slightly on outer top-left corner for Level 3)
        const rTop = sl.level === 3 ? 10 : 0;
        if (rTop) {
          ctx.moveTo(tx + rTop, sl.y0);
          ctx.lineTo(rx(sl.y0), sl.y0);
          ctx.lineTo(rx(sl.y1), sl.y1);
          ctx.lineTo(tx, sl.y1);
          ctx.lineTo(tx, sl.y0 + rTop);
          ctx.quadraticCurveTo(tx, sl.y0, tx + rTop, sl.y0);
        } else {
          ctx.moveTo(tx, sl.y0);
          ctx.lineTo(rx(sl.y0), sl.y0);
          ctx.lineTo(rx(sl.y1), sl.y1);
          ctx.lineTo(tx, sl.y1);
        }
      }
      ctx.closePath();

      if (lit) {
        ctx.fillStyle = brush;
        ctx.fill();
      } else {
        // Unlit level: hollow black interior + crisp inner border (clip + 2*strokeW = razor-sharp!)
        ctx.fillStyle = '#08090C';
        ctx.fill();
        ctx.clip();
        ctx.lineWidth = strokeW * 2;
        ctx.strokeStyle = brush;
        ctx.lineJoin = 'miter';
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // ---- Authentic Physical DropMix Card Front (Wild & Standard Templates!) ----
  async function drawFront(ctx, ox, oy, card) {
    const tc = TYPE_COLORS[card.type] || TYPE_COLORS.Lead;
    const isWild = !!tc.wild;
    const power = Math.max(1, Math.min(3, Number(card.power) || 2));
    const W = CARD_W, H = CARD_H;

    ctx.save();
    ctx.translate(ox, oy);

    // 1) Satin Matte-Black Card Body (exact real card finish)
    rr(ctx, 0, 0, W, H, 38);
    const bodyGrad = ctx.createLinearGradient(0, 0, W * 0.4, H);
    bodyGrad.addColorStop(0.00, '#1B1C20');
    bodyGrad.addColorStop(0.32, '#0B0C0F');
    bodyGrad.addColorStop(1.00, '#040406');
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // 2) Cut-Corner Artwork Window
    const ax = 36, ay = 36, aw = 672, ah = 720; // right=708, bottom=756
    const cutX = 222; // matches diagonal slope of the 3-slice triangle with clean ~18px black channel!
    const cutY = 294;

    const artPath = () => {
      ctx.beginPath();
      ctx.moveTo(cutX, ay);
      ctx.lineTo(ax + aw - 12, ay);
      ctx.quadraticCurveTo(ax + aw, ay, ax + aw, ay + 12);
      ctx.lineTo(ax + aw, ay + ah);
      ctx.lineTo(ax, ay + ah);
      ctx.lineTo(ax, cutY);
      ctx.closePath();
    };

    let artImg = null;
    if (card.artUrl) artImg = await loadImg(card.artUrl);
    if (!artImg && card.image) {
      artImg = await loadImg('/art/' + encodeURIComponent(card.image) + '?q=hd')
        || await loadImg('/art/' + encodeURIComponent(card.image));
    }

    ctx.save();
    artPath();
    ctx.fillStyle = '#121318';
    ctx.fill();
    ctx.clip();
    if (artImg) {
      const iw = artImg.naturalWidth || artImg.width;
      const ih = artImg.naturalHeight || artImg.height;
      const scale = Math.max(aw / iw, ah / ih);
      const dw = iw * scale, dh = ih * scale;
      ctx.drawImage(artImg, ax + (aw - dw) / 2, ay + (ah - dh) / 2, dw, dh);
    }
    ctx.restore();

    // Standard cards (Lead/Loop/Beat/Bass/FX) get the subtle crisp colored edge framing the art window (like Weezer/Nightfeels);
    // Wild cards keep the clean black cut border (like Disturbed)!
    if (!isWild) {
      ctx.save();
      artPath();
      ctx.lineWidth = 4;
      ctx.strokeStyle = tc.col;
      ctx.stroke();
      ctx.restore();
    }

    // 3) Top-Left Iconic 3-Slice Level Triangle (Wild = 4-color gradient; Standard = solid card color!)
    drawLevelTriangle(ctx, power, isWild, tc.col);

    // 4) Bottom Black Typography Strip — Official DropMixAvenir-Heavy (Artist) & DropMixAvenir-Book (Title) with wide DropMix tracking!
    try {
      if (document.fonts && document.fonts.load) {
        await Promise.all([
          document.fonts.load('800 32px "DropMix Avenir"'),
          document.fonts.load('400 31px "DropMix Avenir"'),
        ]);
      }
    } catch {}
    const DM_FONT = '"DropMix Avenir", "Avenir Next", "Avenir", "Century Gothic", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    ctx.fillStyle = '#FFFFFF';
    let aSz = 33, aTr = 2.4;
    const artistTxt = String(card.artist || 'ARTIST').toUpperCase();
    ctx.font = `800 ${aSz}px ${DM_FONT}`;
    while (aSz > 20 && measureTracked(ctx, artistTxt, aTr) > 650) {
      aSz -= 1.5;
      aTr = Math.max(1.2, aTr - 0.12);
      ctx.font = `800 ${aSz}px ${DM_FONT}`;
    }
    drawTrackedText(ctx, artistTxt, 38, 774, aTr, 'left');

    ctx.fillStyle = '#F2F4F8';
    let tSz = 31, tTr = 2.4;
    const titleTxt = String(card.name || 'TITLE').toUpperCase();
    ctx.font = `400 ${tSz}px ${DM_FONT}`;
    while (tSz > 19 && measureTracked(ctx, titleTxt, tTr) > 650) {
      tSz -= 1.5;
      tTr = Math.max(1.2, tTr - 0.12);
      ctx.font = `400 ${tSz}px ${DM_FONT}`;
    }
    drawTrackedText(ctx, titleTxt, 38, 818, tTr, 'left');

    // 5) Bottom-Left Colored Instrument Icons!
    // Wild Cards -> 4 colored icons (Yellow Lead, Magenta Loop, Cyan Beat, Green Bass)
    // Standard Cards -> 1 colored icon matching the card's color!
    const instY = 900;
    const instSz = 68;
    const rawInsts = Array.isArray(card.instruments) ? card.instruments : [];

    if (isWild) {
      const wInsts = Array.isArray(card.wildInstruments) && card.wildInstruments.length === 4
        ? card.wildInstruments
        : [
            rawInsts[3] || rawInsts[0] || 'Vocal',
            rawInsts[2] || rawInsts[1] || 'Guitar',
            rawInsts[1] || rawInsts[2] || 'Drums',
            rawInsts[0] || rawInsts[3] || 'Guitar',
          ];
      for (let i = 0; i < 4; i++) {
        const name = String(wInsts[i] || WILD_SLOTS[i].def).toLowerCase();
        const im = await loadImg('/ui/instrument_' + encodeURIComponent(name));
        if (im) drawTintedIcon(ctx, im, 38 + i * 86, instY, instSz, instSz, WILD_SLOTS[i].col);
      }
    } else {
      const name = String(rawInsts[0] || tc.defInst).toLowerCase();
      const im = await loadImg('/ui/instrument_' + encodeURIComponent(name));
      if (im) drawTintedIcon(ctx, im, 38, instY, instSz, instSz, tc.col);
    }

    // 6) Bottom-Right White Pack / Playlist Icon (custom vector logos OR any official game pack!)
    let pkImg = null;
    if (card.icon) {
      if (String(card.icon).startsWith('custom:')) {
        pkImg = await loadImg(customIconUrl(card.icon));
      } else {
        pkImg = await loadImg('/ui/' + encodeURIComponent(card.icon))
          || await loadImg('/ui/i_' + encodeURIComponent(card.icon));
      }
    }
    if (pkImg) {
      drawTintedIcon(ctx, pkImg, 622, 892, 82, 82, '#FFFFFF');
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.font = '900 48px "DropMixAvenir", "Segoe UI", system-ui, sans-serif';
      ctx.fillText('DM', 704, 956);
    }

    // 7) Very Bottom Serial & Card Number Line (official DropMix Avenir weight + tracking!)
    ctx.textBaseline = 'alphabetic';
    const serial = card.serial || (card.isCustom ? 'OM CUSTOM' : String(card.cid || 'S01 C001').toUpperCase());
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 18.5px ${DM_FONT}`;
    const serW = drawTrackedText(ctx, serial, 38, 1004, 1.3, 'left');

    const legal = card.isCustom
      ? '  OPENMIX CUSTOM CARD · ' + (card.bpm ? `${Math.round(card.bpm)} BPM` : 'DROPMIX')
      : '  OPENMIX · ' + (card.bpm ? `${Math.round(card.bpm)} BPM` : 'DROPMIX');
    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.font = `400 14.5px ${DM_FONT}`;
    drawTrackedText(ctx, legal, 38 + serW + 6, 1004, 1.15, 'left');

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 18.5px ${DM_FONT}`;
    drawTrackedText(ctx, card.num || '01/15', 663, 1004, 1.4, 'center');

    ctx.restore();
  }

  function drawBack(ctx, ox, oy) {
    const W = CARD_W, H = CARD_H;
    ctx.save();
    ctx.translate(ox, oy);

    rr(ctx, 0, 0, W, H, 38);
    const bodyGrad = ctx.createLinearGradient(0, 0, W, H);
    bodyGrad.addColorStop(0, '#1D1F25');
    bodyGrad.addColorStop(0.5, '#0A0B0F');
    bodyGrad.addColorStop(1, '#040406');
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    const wg = ctx.createLinearGradient(0, 0, W, H);
    wg.addColorStop(0.0, '#FFF100');
    wg.addColorStop(0.33, '#EB0C6D');
    wg.addColorStop(0.66, '#00BFF3');
    wg.addColorStop(1.0, '#50B048');
    rr(ctx, 20, 20, W - 40, H - 40, 26);
    ctx.lineWidth = 8;
    ctx.strokeStyle = wg;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 58px "DropMix Avenir", "Avenir Next", sans-serif';
    ctx.fillText('OPENMIX', W / 2, H / 2 - 22);
    ctx.fillStyle = wg;
    ctx.fillRect(W / 2 - 140, H / 2 + 24, 280, 7);

    ctx.fillStyle = '#9BA6C2';
    ctx.font = '800 20px "DropMix Avenir", "Avenir Next", sans-serif';
    ctx.fillText('63 × 88 mm · CUSTOM DROPMIX CARD', W / 2, H - 110);
    ctx.restore();
  }

  async function renderPreview() {
    if (!layer || !curCard) return;
    const cvs = layer.querySelector('#cp-cvs');
    if (!cvs) return;
    const pad = opts.bleed ? BLEED : 0;

    if (opts.side === 'pair') {
      const gap = 48;
      cvs.width = CARD_W * 2 + gap + pad * 2;
      cvs.height = CARD_H + pad * 2;
      const ctx = cvs.getContext('2d');
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      if (opts.bleed) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cvs.width, cvs.height); }
      await drawFront(ctx, pad, pad, curCard);
      drawBack(ctx, pad + CARD_W + gap, pad);
      if (opts.bleed) {
        drawCropMarks(ctx, pad, pad, CARD_W, CARD_H);
        drawCropMarks(ctx, pad + CARD_W + gap, pad, CARD_W, CARD_H);
      }
    } else {
      cvs.width = CARD_W + pad * 2;
      cvs.height = CARD_H + pad * 2;
      const ctx = cvs.getContext('2d');
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      if (opts.bleed) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cvs.width, cvs.height); }
      if (opts.side === 'back') drawBack(ctx, pad, pad);
      else await drawFront(ctx, pad, pad, curCard);
      if (opts.bleed) drawCropMarks(ctx, pad, pad, CARD_W, CARD_H);
    }

    layer.querySelectorAll('[data-cp-side]').forEach(b => b.classList.toggle('on', b.dataset.cpSide === opts.side));
    const bl = layer.querySelector('#cp-bleed');
    if (bl) bl.classList.toggle('on', opts.bleed);
  }

  function downloadPng() {
    const cvs = layer && layer.querySelector('#cp-cvs');
    if (!cvs || !curCard) return;
    const safe = String(curCard.name || 'openmix_card').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '').toLowerCase();
    const fname = `OpenMix_Card_${safe}_${opts.side}_63x88mm_300dpi.png`;
    try {
      const a = document.createElement('a');
      a.download = fname;
      a.href = cvs.toDataURL('image/png');
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.OMToast?.('🖨️ SAVED PRINT-READY PNG (63×88mm 300 DPI)');
    } catch {
      window.OMToast?.('COULD NOT EXPORT PNG');
    }
  }

  function close() { if (layer) { layer.remove(); layer = null; } }
  function closePicker() { if (pickerLayer) { pickerLayer.remove(); pickerLayer = null; } }

  async function openPicker() {
    ensureStyle();
    closePicker();
    pickerLayer = document.createElement('div');
    pickerLayer.id = 'om-cp-picker';
    document.body.appendChild(pickerLayer);

    const drawList = () => {
      if (!pickerLayer) return;
      const g = pickerLayer.querySelector('#cpp-grid');
      const tabRem = pickerLayer.querySelector('#cpp-tab-rem');
      const tabAll = pickerLayer.querySelector('#cpp-tab-all');
      if (tabRem) { tabRem.textContent = `⭐ CUSTOM REMAPS (${remappedCards.length})`; tabRem.classList.toggle('on', pickerTab === 'remaps'); }
      if (tabAll) { tabAll.textContent = `ALL 440 CARDS`; tabAll.classList.toggle('on', pickerTab === 'all'); }
      if (!g) return;

      const srcList = pickerTab === 'remaps' ? remappedCards : (pickerCards || []);
      if (pickerTab === 'all' && !pickerCards) {
        g.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:#9aa4bc;padding:28px">Loading 440 cards…</div>';
        return;
      }
      if (pickerTab === 'remaps' && !remappedCards.length) {
        g.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:#9aa4bc;padding:34px;line-height:1.5"><b>No custom remapped cards saved yet!</b><br>Create one in <b>Settings → Card Remapper</b> to auto-import its Title, Artist, Art, Level, Type &amp; Instrument here — or tap <b>ALL 440 CARDS</b> above!</div>`;
        return;
      }

      const q = pickerQuery.trim().toLowerCase();
      const list = srcList.filter(c => !q || (c.name || '').toLowerCase().includes(q) || (c.artist || '').toLowerCase().includes(q) || (c.type || '').toLowerCase().includes(q) || (c.deck || '').toLowerCase().includes(q));
      g.innerHTML = list.slice(0, 120).map((c, i) => {
        const tc = TYPE_COLORS[c.type] || TYPE_COLORS.Lead;
        const barBg = tc.wild ? 'linear-gradient(90deg,#FFF100,#EB0C6D,#00BFF3,#50B048)' : tc.col;
        return `<div class="cpp-card${c.isCustom ? ' custom' : ''}" data-cpidx="${i}">
          ${c.isCustom ? '<span class="cpp-tag">CUSTOM REMAP</span>' : ''}
          <img src="/art/${encodeURIComponent(c.image || '')}" loading="lazy" alt="">
          <div class="bar" style="background:${barBg}"></div>
          <div class="cm"><b>${esc(c.name)}</b><span>${esc(c.artist)}</span></div>
        </div>`;
      }).join('') + (list.length > 120 ? `<div style="grid-column:1/-1;text-align:center;color:#8f9ab4;padding:10px;font-size:12px">Showing 120 of ${list.length} — type to search</div>` : '');

      g.querySelectorAll('[data-cpidx]').forEach(el => {
        el.onclick = () => {
          const card = list[Number(el.dataset.cpidx)];
          if (card) open(card);
        };
      });
    };

    pickerLayer.innerHTML = `
      <div class="cpp-hd">
        <b>🖨️ CARD PRINTER · AUTO-IMPORT REMAP OR PICK CARD</b>
        <button class="cpp-btn" id="cpp-close">✕ CLOSE</button>
      </div>
      <div class="cpp-bar">
        <button class="cpp-btn on" id="cpp-tab-rem">⭐ CUSTOM REMAPS (0)</button>
        <button class="cpp-btn" id="cpp-tab-all">ALL 440 CARDS</button>
        <input id="cpp-q" type="search" placeholder="Search song, artist, type…" value="${esc(pickerQuery)}">
      </div>
      <div class="cpp-grid" id="cpp-grid"></div>`;

    pickerLayer.querySelector('#cpp-close').onclick = closePicker;
    pickerLayer.querySelector('#cpp-tab-rem').onclick = () => { pickerTab = 'remaps'; drawList(); };
    pickerLayer.querySelector('#cpp-tab-all').onclick = () => { pickerTab = 'all'; drawList(); };
    pickerLayer.querySelector('#cpp-q').oninput = ev => { pickerQuery = ev.target.value; drawList(); };

    await Promise.all([fetchRemapsList(), fetchAllDecks()]);
    pickerTab = remappedCards.length ? 'remaps' : 'all';
    drawList();

    if (!pickerCards) {
      fetch('/api/cards').then(r => r.json()).then(d => {
        pickerCards = Array.isArray(d) ? d : [];
        drawList();
      }).catch(() => {});
    }
  }

  function ensureWildInstruments(c) {
    if (Array.isArray(c.wildInstruments) && c.wildInstruments.length === 4) return c.wildInstruments;
    const raw = Array.isArray(c.instruments) ? c.instruments : [];
    c.wildInstruments = [
      raw[3] || raw[0] || 'Vocal',
      raw[2] || raw[1] || 'Guitar',
      raw[1] || raw[2] || 'Drums',
      raw[0] || raw[3] || 'Guitar',
    ];
    return c.wildInstruments;
  }

  async function open(card) {
    if (!card) return;
    curCard = Object.assign({ instruments: [], num: '01/15' }, card);
    if (!Array.isArray(curCard.instruments)) curCard.instruments = [];
    ensureStyle();
    close();
    await Promise.all([fetchRemapsList(), fetchAllDecks()]);

    const rebuildUi = () => {
      if (!layer) return;
      const isWild = curCard.type === 'Wild';
      const remapOptions = remappedCards.length
        ? `<option value="">— Import Saved Custom Remap (${remappedCards.length}) —</option>` +
          remappedCards.map((rc, i) => `<option value="${i}">${esc(rc.artist)} — ${esc(rc.name)} (${esc(rc.type)} Lvl ${rc.power})</option>`).join('')
        : '<option value="">No saved custom remaps yet</option>';

      const activeInst = (curCard.instruments && curCard.instruments[0]) || (TYPE_COLORS[curCard.type]?.defInst || 'Synth');
      const wInsts = ensureWildInstruments(curCard);

      const instSectionHtml = isWild
        ? `<div class="cp-fld">
            <label>4 WILD INSTRUMENTS (BOTTOM-LEFT)</label>
            <div class="cp-wgrid">
              ${WILD_SLOTS.map(ws => `<div class="cp-wbox" style="--wc:${ws.col}">
                <label>${ws.label}</label>
                <select data-cpwi="${ws.idx}">${ALL_INSTRUMENTS.map(ins => `<option value="${ins}"${String(wInsts[ws.idx]).toLowerCase() === ins.toLowerCase() ? ' selected' : ''}>${ins}</option>`).join('')}</select>
              </div>`).join('')}
            </div>
          </div>`
        : `<div class="cp-fld">
            <label>INSTRUMENT ICON (BOTTOM-LEFT)</label>
            <div class="cp-insts">
              ${ALL_INSTRUMENTS.map(inst => `<button type="button" class="cp-chip${String(activeInst).toLowerCase() === inst.toLowerCase() ? ' on' : ''}" data-cpinst="${inst}">${inst.toUpperCase()}</button>`).join('')}
            </div>
          </div>`;

      const packPickerHtml = `<div class="cp-fld">
        <label>PACK ICON / LOGO (BOTTOM-RIGHT · ${CUSTOM_PACK_ICONS.length} CUSTOM + ${allDecks.length} PACKS)</label>
        <div class="cp-packs">
          <div class="cp-pk${!curCard.icon ? ' on' : ''}" data-cppk="" title="Default DM Logo">
            <div style="width:28px;height:28px;display:grid;place-items:center;font:900 13px/1 inherit;color:#fff">DM</div>
            <span>DEFAULT</span>
          </div>
          ${CUSTOM_PACK_ICONS.map(ci => `<div class="cp-pk${curCard.icon === ci.id ? ' on' : ''}" data-cppk="${esc(ci.id)}" title="Custom Logo: ${esc(ci.name)}" style="border-color:${curCard.icon === ci.id ? '#00E5FF' : 'rgba(0,229,255,.28)'}">
            <img src="${customIconUrl(ci.id)}" style="width:28px;height:28px;object-fit:contain;display:block" alt="">
            <span>${esc(ci.name)}</span>
          </div>`).join('')}
          ${allDecks.map(pk => `<div class="cp-pk${String(curCard.icon || '').toLowerCase() === pk.icon.toLowerCase() ? ' on' : ''}" data-cppk="${esc(pk.icon)}" title="${esc(pk.name)}">
            <i style="-webkit-mask-image:url('/ui/${esc(pk.icon)}');mask-image:url('/ui/${esc(pk.icon)}')"></i>
            <span>${esc(pk.name)}</span>
          </div>`).join('')}
        </div>
      </div>`;

      layer.innerHTML = `
        <div class="cp-hd">
          <b>🖨️ DROPMIX CARD PRINTER · 63×88mm (300 DPI)</b>
          <button class="cp-btn" id="cp-stylize" style="border-color:#FFF100;color:#FFF100;background:rgba(255,241,0,.1)">🎨 GENERATE ART</button>
          ${curCard._stylized ? '<button class="cp-btn" id="cp-reset-art">↺ OG ART</button>' : ''}
          <button class="cp-btn pri" id="cp-dl">⬇ DOWNLOAD PNG</button>
          <button class="cp-btn" id="cp-close">✕ CLOSE</button>
        </div>
        <div class="cp-main">
          <div class="cp-left">
            <canvas id="cp-cvs"></canvas>
            <div class="cp-opts">
              <button class="cp-btn on" data-cp-side="front">CARD FRONT</button>
              <button class="cp-btn" data-cp-side="back">CARD BACK</button>
              <button class="cp-btn" data-cp-side="pair">FRONT + BACK</button>
              <button class="cp-btn" id="cp-bleed">✂️ CROP MARKS</button>
            </div>
          </div>
          <div class="cp-right">
            <div class="cp-sec">AUTO-IMPORT FROM CUSTOM REMAPPER</div>
            <div class="cp-fld"><select id="cp-import-rem">${remapOptions}</select></div>

            <div class="cp-sec">CARD DETAILS (LIVE PREVIEW)</div>
            <div class="cp-row2">
              <div class="cp-fld"><label>ARTIST</label><input id="cp-artist" value="${esc(curCard.artist || '')}" placeholder="Artist"></div>
              <div class="cp-fld"><label>TITLE</label><input id="cp-name" value="${esc(curCard.name || '')}" placeholder="Song Title"></div>
            </div>
            <div class="cp-row2">
              <div class="cp-fld">
                <label>CARD TYPE</label>
                <select id="cp-type">${['Wild', 'Lead', 'Loop', 'Beat', 'Bass', 'Fx'].map(t => `<option value="${t}"${curCard.type === t ? ' selected' : ''}>${t.toUpperCase()}</option>`).join('')}</select>
              </div>
              <div class="cp-fld">
                <label>LEVEL (1–3)</label>
                <select id="cp-pow">${[1, 2, 3].map(p => `<option value="${p}"${Number(curCard.power || 2) === p ? ' selected' : ''}>LEVEL ${p}</option>`).join('')}</select>
              </div>
            </div>
            ${instSectionHtml}
            ${packPickerHtml}
            <div class="cp-row2">
              <div class="cp-fld"><label>SERIAL</label><input id="cp-ser" value="${esc(curCard.serial || curCard.cid || 'S01 C001')}" placeholder="S01 C001"></div>
              <div class="cp-fld"><label>CARD #</label><input id="cp-num" value="${esc(curCard.num || '01/15')}" placeholder="01/15"></div>
            </div>
          </div>
        </div>`;

      layer.querySelector('#cp-close').onclick = close;
      layer.querySelector('#cp-dl').onclick = downloadPng;
      layer.querySelector('#cp-stylize').onclick = () => {
        window.OMArtGenerator?.open({
          cardType: curCard.type || 'Lead',
          songName: curCard.name || '',
          artist: curCard.artist || '',
          cid: curCard.cid || '',
          instrument: (curCard.instruments && curCard.instruments[0]) || '',
          audioLabel: curCard.isCustom ? `Custom Card: ${curCard.name || curCard.cid}` : '',
          onApply: dataUrl => {
            if (!curCard._origArtUrl && curCard.artUrl) curCard._origArtUrl = curCard.artUrl;
            curCard.artUrl = dataUrl;
            curCard._stylized = true;
            window.OMToast?.('🎨 GENERATED DROPMIX ART FOR CARD PRINT!');
            rebuildUi();
          },
        });
      };
      const resetArtBtn = layer.querySelector('#cp-reset-art');
      if (resetArtBtn) resetArtBtn.onclick = () => {
        curCard.artUrl = curCard._origArtUrl || '';
        curCard._stylized = false;
        rebuildUi();
      };
      layer.querySelectorAll('[data-cp-side]').forEach(b => {
        b.onclick = () => { opts.side = b.dataset.cpSide; renderPreview(); };
      });
      layer.querySelector('#cp-bleed').onclick = () => { opts.bleed = !opts.bleed; renderPreview(); };

      layer.querySelector('#cp-import-rem').onchange = ev => {
        const idx = ev.target.value;
        if (idx === '') return;
        const picked = remappedCards[Number(idx)];
        if (picked) {
          curCard = Object.assign({ num: '01/15' }, picked);
          window.OMToast?.(`📥 IMPORTED: ${curCard.artist} — ${curCard.name}`);
          rebuildUi();
        }
      };
      layer.querySelector('#cp-artist').oninput = ev => { curCard.artist = ev.target.value; renderPreview(); };
      layer.querySelector('#cp-name').oninput = ev => { curCard.name = ev.target.value; renderPreview(); };
      layer.querySelector('#cp-ser').oninput = ev => { curCard.serial = ev.target.value; renderPreview(); };
      layer.querySelector('#cp-num').oninput = ev => { curCard.num = ev.target.value; renderPreview(); };
      layer.querySelector('#cp-type').onchange = ev => { curCard.type = ev.target.value; rebuildUi(); };
      layer.querySelector('#cp-pow').onchange = ev => { curCard.power = Number(ev.target.value) || 2; renderPreview(); };
      layer.querySelectorAll('[data-cpinst]').forEach(btn => {
        btn.onclick = () => {
          curCard.instruments = [btn.dataset.cpinst];
          layer.querySelectorAll('[data-cpinst]').forEach(x => x.classList.toggle('on', x === btn));
          renderPreview();
        };
      });
      layer.querySelectorAll('[data-cpwi]').forEach(sel => {
        sel.onchange = ev => {
          const w = ensureWildInstruments(curCard);
          w[Number(sel.dataset.cpwi)] = ev.target.value;
          renderPreview();
        };
      });
      layer.querySelectorAll('[data-cppk]').forEach(pkEl => {
        pkEl.onclick = () => {
          curCard.icon = pkEl.dataset.cppk || '';
          layer.querySelectorAll('[data-cppk]').forEach(x => x.classList.toggle('on', x === pkEl));
          renderPreview();
        };
      });

      renderPreview();
    };

    layer = document.createElement('div');
    layer.id = 'om-cp-layer';
    document.body.appendChild(layer);
    rebuildUi();
  }

  window.OMCardPrinter = { open, close, openPicker, closePicker, isOpen: () => !!(layer || pickerLayer) };
})();
