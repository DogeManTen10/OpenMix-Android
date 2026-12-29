// OpenMix Web Audio Engine — Sample-Accurate Beat-Locked 5-Slot Stem Mixer
// Uses Web Audio AudioBufferSourceNode + WSOLA Web Worker for independent tempo (70-150 BPM)
// and Circle-of-Fifths pitch transposition, plus dual-stem Wild mixing & harmonized Wild stingers.

export const SLOT_RULES = [
  { index: 0, colors: ['yellow', 'red'], accepts: ['lead', 'loop', 'wild', 'fx'], label: 'LEAD / LOOP' },
  { index: 1, colors: ['red', 'red'], accepts: ['loop', 'wild', 'fx'], label: 'LOOP' },
  { index: 2, colors: ['red', 'blue'], accepts: ['loop', 'beat', 'wild', 'fx'], label: 'LOOP / BEAT' },
  { index: 3, colors: ['blue', 'blue'], accepts: ['beat', 'wild', 'fx'], label: 'BEAT' },
  { index: 4, colors: ['blue', 'green'], accepts: ['beat', 'bass', 'wild', 'fx'], label: 'BEAT / BASS' },
];

export const TYPE_COLORS = {
  lead: '#FFE11D',
  loop: '#FF1754',
  beat: '#00C8FF',
  bass: '#2FE65E',
  fx: '#ECEEF6',
  wild: '#C878FF',
};

// Exact 12 official OpenMix / Circle-of-Fifths keys (flats only: Gb, Db, Ab, Eb, Bb — no # sharps)
export const KEY_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
export const CIRCLE_KEYS = ['C', 'G', 'D', 'A', 'E', 'B', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F'];
// Involution mapping slider position (0..11 in Circle of Fifths) <-> chromatic keyIndex (0..11, C=0)
export const CIRCLE_TO_KEY = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
export const KEY_TO_CIRCLE = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];

function makeCardSvg(bg1, bg2, accent, shape, power, type) {
  const col = TYPE_COLORS[type] || '#fff';
  const motifs = {
    wave: `<path d="M0 175 Q60 125 128 175 T256 175 L256 256 L0 256 Z" fill="${accent}" opacity=".85"/><circle cx="176" cy="94" r="48" fill="${col}" opacity=".9"/><circle cx="176" cy="94" r="24" fill="${bg1}"/>`,
    prism: `<polygon points="128,38 222,208 34,208" fill="none" stroke="${col}" stroke-width="10"/><polygon points="128,74 192,190 64,190" fill="${accent}" opacity=".85"/><line x1="18" y1="138" x2="238" y2="108" stroke="#fff" stroke-width="4" opacity=".6"/>`,
    rings: `<circle cx="128" cy="128" r="88" fill="none" stroke="${col}" stroke-width="8" opacity=".9"/><circle cx="128" cy="128" r="56" fill="${accent}" opacity=".85"/><circle cx="128" cy="128" r="22" fill="${bg1}"/>`,
    bars: `<rect x="34" y="138" width="28" height="84" rx="8" fill="${col}"/><rect x="78" y="96" width="28" height="126" rx="8" fill="${accent}"/><rect x="122" y="64" width="28" height="158" rx="8" fill="${col}"/><rect x="166" y="106" width="28" height="116" rx="8" fill="${accent}"/><rect x="210" y="148" width="22" height="74" rx="8" fill="${col}"/>`,
    bolt: `<polygon points="148,26 66,144 124,144 106,232 194,110 136,110" fill="${col}" stroke="${bg1}" stroke-width="6"/>`,
    vinyl: `<circle cx="128" cy="128" r="94" fill="#0d0e15" stroke="${col}" stroke-width="7"/><circle cx="128" cy="128" r="64" fill="none" stroke="#ffffff26" stroke-width="3"/><circle cx="128" cy="128" r="34" fill="${accent}"/><circle cx="128" cy="128" r="9" fill="#0d0e15"/>`,
    grid: `<path d="M0 156 L256 156 M0 186 L256 186 M0 218 L256 218 M64 156 L20 256 M128 156 L128 256 M192 156 L236 256" stroke="${col}" stroke-width="4" opacity=".8"/><circle cx="128" cy="108" r="54" fill="${accent}"/>`,
    diamond: `<polygon points="128,28 228,128 128,228 28,128" fill="${accent}" opacity=".85"/><polygon points="128,62 194,128 128,194 62,128" fill="none" stroke="${col}" stroke-width="8"/>`,
  };
  const bars = Array.from({ length: 3 }, (_, i) => {
    const y = 14 + i * 13;
    const w = 44 - i * 11;
    const fill = i < power ? (type === 'wild' ? ['#FFE11D', '#FF1754', '#00C8FF'][i] : col) : 'rgba(255,255,255,.16)';
    return `<polygon points="12,${y} ${12 + w},${y} ${12 + w - 7},${y + 9} 12,${y + 9}" fill="${fill}"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs>
    <rect width="256" height="256" fill="url(#g)"/>
    ${motifs[shape] || motifs.wave}
    <polygon points="0,0 82,0 0,88" fill="#07080d" opacity=".92"/>
    ${bars}
  </svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

export const BUILTIN_CARDS = [
  // LEAD (Yellow)
  { id: 'om_lead_1', name: 'Neon Vox Chop', artist: 'OpenMix Studio', type: 'lead', power: 2, bpm: 120, key: 'C', mode: 'minor', genre: 'Pop', pack: 'OpenMix Starter', synth: 'lead_vox', art: makeCardSvg('#2a1c04', '#5c3c00', '#ffb300', 'wave', 2, 'lead') },
  { id: 'om_lead_2', name: 'Prism Pluck', artist: 'OpenMix Studio', type: 'lead', power: 3, bpm: 120, key: 'C', mode: 'minor', genre: 'Electronic', pack: 'OpenMix Starter', synth: 'lead_pluck', art: makeCardSvg('#1f1238', '#4f2b00', '#ffd54f', 'prism', 3, 'lead') },
  { id: 'om_lead_3', name: 'Laser Synth Hook', artist: 'OpenMix Studio', type: 'lead', power: 2, bpm: 120, key: 'C', mode: 'minor', genre: 'Dance', pack: 'OpenMix Starter', synth: 'lead_laser', art: makeCardSvg('#0d1c2e', '#3e3300', '#ffe11d', 'bolt', 2, 'lead') },
  { id: 'om_lead_4', name: 'Velvet Bell Arp', artist: 'OpenMix Studio', type: 'lead', power: 1, bpm: 120, key: 'C', mode: 'minor', genre: 'R&B', pack: 'OpenMix Starter', synth: 'lead_bell', art: makeCardSvg('#181326', '#4a3d10', '#ffe97d', 'rings', 1, 'lead') },

  // LOOP (Red)
  { id: 'om_loop_1', name: 'Midnight Chords', artist: 'OpenMix Studio', type: 'loop', power: 2, bpm: 120, key: 'C', mode: 'minor', genre: 'R&B', pack: 'OpenMix Starter', synth: 'loop_chords', art: makeCardSvg('#2a0514', '#630828', '#ff4d7e', 'bars', 2, 'loop') },
  { id: 'om_loop_2', name: 'Sunset Guitar Riff', artist: 'OpenMix Studio', type: 'loop', power: 3, bpm: 120, key: 'C', mode: 'minor', genre: 'Pop', pack: 'OpenMix Starter', synth: 'loop_riff', art: makeCardSvg('#38091f', '#801730', '#ff6e40', 'wave', 3, 'loop') },
  { id: 'om_loop_3', name: 'Synthwave Arp 84', artist: 'OpenMix Studio', type: 'loop', power: 2, bpm: 120, key: 'C', mode: 'minor', genre: 'Electronic', pack: 'OpenMix Starter', synth: 'loop_arp', art: makeCardSvg('#16082c', '#690f3f', '#ff1754', 'grid', 2, 'loop') },
  { id: 'om_loop_4', name: 'Electric Rhodes', artist: 'OpenMix Studio', type: 'loop', power: 1, bpm: 120, key: 'C', mode: 'minor', genre: 'Hip-Hop', pack: 'OpenMix Starter', synth: 'loop_rhodes', art: makeCardSvg('#210912', '#4f1224', '#ff80ab', 'diamond', 1, 'loop') },

  // BEAT (Blue)
  { id: 'om_beat_1', name: '808 Trap Bounce', artist: 'OpenMix Studio', type: 'beat', power: 3, bpm: 120, key: 'None', mode: 'minor', genre: 'Hip-Hop', pack: 'OpenMix Starter', synth: 'beat_trap', art: makeCardSvg('#041b2c', '#004870', '#00e5ff', 'bars', 3, 'beat') },
  { id: 'om_beat_2', name: 'Club House 4x4', artist: 'OpenMix Studio', type: 'beat', power: 2, bpm: 120, key: 'None', mode: 'minor', genre: 'Dance', pack: 'OpenMix Starter', synth: 'beat_house', art: makeCardSvg('#06112a', '#003e6b', '#40c4ff', 'rings', 2, 'beat') },
  { id: 'om_beat_3', name: 'Breakbeat Funk', artist: 'OpenMix Studio', type: 'beat', power: 2, bpm: 120, key: 'None', mode: 'minor', genre: 'Funk', pack: 'OpenMix Starter', synth: 'beat_break', art: makeCardSvg('#051f24', '#0b5169', '#18ffff', 'vinyl', 2, 'beat') },
  { id: 'om_beat_4', name: 'Cyber Halftime', artist: 'OpenMix Studio', type: 'beat', power: 1, bpm: 120, key: 'None', mode: 'minor', genre: 'Electronic', pack: 'OpenMix Starter', synth: 'beat_half', art: makeCardSvg('#0b1026', '#0e3759', '#00c8ff', 'grid', 1, 'beat') },

  // BASS (Green)
  { id: 'om_bass_1', name: 'Sub 808 Glide', artist: 'OpenMix Studio', type: 'bass', power: 3, bpm: 120, key: 'C', mode: 'minor', genre: 'Hip-Hop', pack: 'OpenMix Starter', synth: 'bass_808', art: makeCardSvg('#042411', '#0d5729', '#39ff9e', 'wave', 3, 'bass') },
  { id: 'om_bass_2', name: 'Acid 303 Pulse', artist: 'OpenMix Studio', type: 'bass', power: 2, bpm: 120, key: 'C', mode: 'minor', genre: 'Electronic', pack: 'OpenMix Starter', synth: 'bass_acid', art: makeCardSvg('#071f14', '#18632d', '#76ff03', 'bolt', 2, 'bass') },
  { id: 'om_bass_3', name: 'Slap Funk Groove', artist: 'OpenMix Studio', type: 'bass', power: 2, bpm: 120, key: 'C', mode: 'minor', genre: 'Funk', pack: 'OpenMix Starter', synth: 'bass_funk', art: makeCardSvg('#052019', '#11543d', '#00e676', 'bars', 2, 'bass') },
  { id: 'om_bass_4', name: 'Deep Reese Drone', artist: 'OpenMix Studio', type: 'bass', power: 1, bpm: 120, key: 'C', mode: 'minor', genre: 'Dance', pack: 'OpenMix Starter', synth: 'bass_reese', art: makeCardSvg('#04170c', '#0d4023', '#2fe65e', 'rings', 1, 'bass') },

  // FX (White)
  { id: 'om_fx_1', name: 'Uplifter Sweep', artist: 'OpenMix Studio', type: 'fx', power: 2, bpm: 120, key: 'None', mode: 'minor', genre: 'FX', pack: 'OpenMix Starter', synth: 'fx_riser', art: makeCardSvg('#171a24', '#394054', '#ffffff', 'prism', 2, 'fx') },
  { id: 'om_fx_2', name: 'Laser Dub Echo', artist: 'OpenMix Studio', type: 'fx', power: 2, bpm: 120, key: 'C', mode: 'minor', genre: 'FX', pack: 'OpenMix Starter', synth: 'fx_dub', art: makeCardSvg('#121621', '#2c3347', '#b8f4ff', 'diamond', 2, 'fx') },

  // WILD (Multi-stem)
  { id: 'om_wild_1', name: 'OpenMix Anthem', artist: 'OpenMix Collective', type: 'wild', power: 3, bpm: 120, key: 'C', mode: 'minor', genre: 'Electronic', pack: 'OpenMix Starter', synth: 'wild_anthem', art: makeCardSvg('#21093a', '#06334a', '#c878ff', 'prism', 3, 'wild') },
  { id: 'om_wild_2', name: 'Prism Overdrive', artist: 'OpenMix Collective', type: 'wild', power: 3, bpm: 120, key: 'C', mode: 'minor', genre: 'Pop', pack: 'OpenMix Starter', synth: 'wild_prism', art: makeCardSvg('#380a2e', '#0a3b2e', '#ff6eff', 'diamond', 3, 'wild') },
];

// ---- Procedural Stereo Studio Loop Synthesizer (4 bars @ 120 BPM = 8.0s, C minor, 24kHz) ----
const MIDI_FREQ = (m) => 440 * Math.pow(2, (m - 69) / 12);

function renderLoopRaw(synthKind, partName = '') {
  if (synthKind === 'wild_anthem') {
    const map = { lead: 'lead_pluck', loop: 'loop_chords', beat: 'beat_house', bass: 'bass_808' };
    synthKind = map[partName] || 'lead_pluck';
  } else if (synthKind === 'wild_prism') {
    const map = { lead: 'lead_vox', loop: 'loop_arp', beat: 'beat_break', bass: 'bass_acid' };
    synthKind = map[partName] || 'lead_vox';
  }

  const sr = 24000;
  const bars = 4;
  const bpm = 120;
  const stepDur = 60 / bpm / 4; // 0.125s
  const totalSteps = bars * 16; // 64 steps
  const len = Math.round(sr * bars * 2.0); // exact 8.0s = 192,000 samples
  const L = new Float32Array(len);
  const R = new Float32Array(len);

  const roots = [48, 44, 51, 46];
  const chords = [
    [60, 63, 67, 70],
    [56, 60, 63, 67],
    [63, 67, 70, 74],
    [58, 62, 65, 70],
  ];

  let seed = 1337 + synthKind.length * 97;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };

  function addNote(startSec, durSec, freq, gain, wave = 'saw', pan = 0, attack = 0.008, cutoff = 2600) {
    const s0 = Math.floor(startSec * sr);
    const n = Math.floor(durSec * sr);
    const gL = gain * Math.cos((pan + 1) * Math.PI * 0.25);
    const gR = gain * Math.sin((pan + 1) * Math.PI * 0.25);
    const atkN = Math.max(1, Math.floor(attack * sr));
    const rc = 1 / (2 * Math.PI * cutoff);
    const dt = 1 / sr;
    const alpha = dt / (rc + dt);
    let lp = 0, ph1 = 0, ph2 = 0;
    const inc1 = (2 * Math.PI * freq) / sr;
    const inc2 = (2 * Math.PI * freq * 1.0045) / sr;

    for (let i = 0; i < n; i++) {
      const idx = (s0 + i) % len;
      const t = i / n;
      const env = (i < atkN ? i / atkN : 1) * Math.pow(1 - t, 1.4);
      let v = 0;
      if (wave === 'sine') v = Math.sin(ph1);
      else if (wave === 'tri') v = (2 / Math.PI) * Math.asin(Math.sin(ph1));
      else if (wave === 'square') v = (Math.sin(ph1) >= 0 ? 0.6 : -0.6) + (Math.sin(ph2) >= 0 ? 0.4 : -0.4);
      else if (wave === 'bell') v = Math.sin(ph1) * 0.65 + Math.sin(ph1 * 2.0) * 0.25 * (1 - t) + Math.sin(ph1 * 3.01) * 0.12 * Math.pow(1 - t, 3);
      else v = (((ph1 / Math.PI) % 2 - 1) + ((ph2 / Math.PI) % 2 - 1)) * 0.5;
      lp += alpha * (v - lp);
      const out = lp * env;
      L[idx] += out * gL;
      R[idx] += out * gR;
      ph1 += inc1;
      ph2 += inc2;
    }
  }

  function addKick(startSec, punch = 1.0, subLen = 0.28) {
    const s0 = Math.floor(startSec * sr);
    const n = Math.floor(subLen * sr);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const idx = (s0 + i) % len;
      const t = i / sr;
      const f = 46 + 135 * Math.exp(-t * 34);
      ph += (2 * Math.PI * f) / sr;
      const env = Math.exp(-t * (8.5 / Math.max(0.4, subLen * 3.5)));
      const click = i < 65 ? (1 - i / 65) * 0.35 : 0;
      const v = Math.tanh((Math.sin(ph) * env + click) * 1.35) * 0.62 * punch;
      L[idx] += v;
      R[idx] += v;
    }
  }

  function addSnare(startSec, gain = 0.5) {
    const s0 = Math.floor(startSec * sr);
    const n = Math.floor(0.22 * sr);
    let ph = 0, hp = 0, prev = 0;
    for (let i = 0; i < n; i++) {
      const idx = (s0 + i) % len;
      const t = i / sr;
      ph += (2 * Math.PI * (195 - 55 * Math.min(1, t * 14))) / sr;
      const body = Math.sin(ph) * Math.exp(-t * 22) * 0.55;
      const x = rand();
      hp = 0.82 * (hp + x - prev); prev = x;
      const snap = hp * Math.exp(-t * 16) * 0.85;
      const v = (body + snap) * gain;
      L[idx] += v;
      R[idx] += v * 0.96;
    }
  }

  function addHat(startSec, open = false, gain = 0.24, pan = 0.15) {
    const s0 = Math.floor(startSec * sr);
    const n = Math.floor((open ? 0.22 : 0.055) * sr);
    let hp = 0, prev = 0;
    const gL = gain * Math.cos((pan + 1) * Math.PI * 0.25);
    const gR = gain * Math.sin((pan + 1) * Math.PI * 0.25);
    for (let i = 0; i < n; i++) {
      const idx = (s0 + i) % len;
      const t = i / sr;
      const x = rand();
      hp = 0.9 * (hp + x - prev); prev = x;
      const env = Math.exp(-t * (open ? 14 : 68));
      L[idx] += hp * env * gL;
      R[idx] += hp * env * gR;
    }
  }

  if (synthKind === 'lead_vox') {
    const melody = [72, 0, 75, 0, 79, 0, 75, 72, 70, 0, 72, 75, 0, 79, 77, 75];
    for (let bar = 0; bar < 4; bar++) {
      for (let s = 0; s < 16; s++) {
        const m = melody[s];
        if (!m) continue;
        const shift = bar === 1 ? -4 : bar === 3 ? -2 : 0;
        addNote((bar * 16 + s) * stepDur, stepDur * 1.9, MIDI_FREQ(m + shift), 0.34, 'tri', (s % 2 ? 0.25 : -0.25), 0.015, 2200);
        addNote((bar * 16 + s) * stepDur, stepDur * 1.4, MIDI_FREQ(m + shift + 12), 0.12, 'sine', (s % 2 ? -0.3 : 0.3), 0.02, 3400);
      }
    }
  } else if (synthKind === 'lead_pluck') {
    const pat = [79, 75, 72, 75, 79, 82, 79, 75, 77, 74, 70, 74, 77, 79, 75, 72];
    for (let st = 0; st < totalSteps; st++) {
      if (st % 2 === 0 || st % 8 === 3) {
        const m = pat[st % pat.length] + (Math.floor(st / 16) === 1 ? -4 : 0);
        addNote(st * stepDur, stepDur * 1.6, MIDI_FREQ(m), 0.29, 'saw', Math.sin(st * 0.5) * 0.35, 0.004, 3000);
      }
    }
  } else if (synthKind === 'lead_laser') {
    const hits = [0, 3, 6, 10, 12, 14];
    const notes = [72, 75, 79, 82, 79, 77];
    for (let bar = 0; bar < 4; bar++) {
      hits.forEach((h, i) => {
        const m = notes[i] + (bar === 2 ? 3 : bar === 3 ? -2 : 0);
        addNote((bar * 16 + h) * stepDur, stepDur * 2.1, MIDI_FREQ(m), 0.28, 'square', (i % 2 ? 0.3 : -0.3), 0.005, 2100);
      });
    }
  } else if (synthKind === 'lead_bell') {
    for (let bar = 0; bar < 4; bar++) {
      const ch = chords[bar];
      [0, 4, 6, 10, 12].forEach((h, i) => {
        addNote((bar * 16 + h) * stepDur, stepDur * 3.8, MIDI_FREQ(ch[i % ch.length] + 12), 0.28, 'bell', (i % 2 ? 0.35 : -0.35), 0.004, 4800);
      });
    }
  } else if (synthKind === 'loop_chords') {
    for (let bar = 0; bar < 4; bar++) {
      const ch = chords[bar];
      [0, 6, 10].forEach((h) => {
        ch.forEach((m, idx) => addNote((bar * 16 + h) * stepDur, stepDur * 5.2, MIDI_FREQ(m), 0.14, 'saw', (idx - 1.5) * 0.22, 0.015, 1650));
      });
    }
  } else if (synthKind === 'loop_riff') {
    for (let bar = 0; bar < 4; bar++) {
      const ch = chords[bar];
      [0, 2, 3, 6, 8, 11, 14].forEach((h, i) => {
        addNote((bar * 16 + h) * stepDur, stepDur * 1.8, MIDI_FREQ(ch[i % ch.length]), 0.25, 'saw', (i % 2 ? -0.25 : 0.25), 0.005, 2500);
      });
    }
  } else if (synthKind === 'loop_arp') {
    for (let st = 0; st < totalSteps; st++) {
      const ch = chords[Math.floor(st / 16)];
      const m = ch[st % 4] + (st % 8 >= 4 ? 12 : 0);
      addNote(st * stepDur, stepDur * 0.95, MIDI_FREQ(m), 0.22, 'saw', Math.cos(st * 0.4) * 0.4, 0.004, 2900);
    }
  } else if (synthKind === 'loop_rhodes') {
    for (let bar = 0; bar < 4; bar++) {
      const ch = chords[bar];
      [0, 8].forEach((h) => {
        ch.forEach((m, idx) => addNote((bar * 16 + h) * stepDur, stepDur * 7.5, MIDI_FREQ(m), 0.16, 'bell', (idx - 1.5) * 0.2, 0.012, 1800));
      });
    }
  } else if (synthKind === 'beat_trap') {
    for (let bar = 0; bar < 4; bar++) {
      const b = bar * 16;
      [0, 7, 10].forEach((h) => addKick((b + h) * stepDur, 1.05, 0.34));
      [4, 12].forEach((h) => addSnare((b + h) * stepDur, 0.56));
      for (let h = 0; h < 16; h++) {
        addHat((b + h) * stepDur, h === 14, h % 2 === 0 ? 0.26 : 0.16, h % 2 ? 0.22 : -0.18);
        if (h === 11 || (bar === 3 && h === 15)) addHat((b + h + 0.5) * stepDur, false, 0.18, 0.3);
      }
    }
  } else if (synthKind === 'beat_house') {
    for (let bar = 0; bar < 4; bar++) {
      const b = bar * 16;
      [0, 4, 8, 12].forEach((h) => addKick((b + h) * stepDur, 1.0, 0.26));
      [4, 12].forEach((h) => addSnare((b + h) * stepDur, 0.44));
      [2, 6, 10, 14].forEach((h) => addHat((b + h) * stepDur, true, 0.26, 0.15));
      for (let h = 0; h < 16; h += 2) addHat((b + h) * stepDur, false, 0.13, -0.2);
    }
  } else if (synthKind === 'beat_break') {
    for (let bar = 0; bar < 4; bar++) {
      const b = bar * 16;
      [0, 2, 10].forEach((h) => addKick((b + h) * stepDur, 0.95, 0.25));
      [4, 7, 9, 12, 15].forEach((h, i) => addSnare((b + h) * stepDur, i === 0 || i === 3 ? 0.55 : 0.22));
      for (let h = 0; h < 16; h++) addHat((b + h) * stepDur, h === 6, 0.18, (h % 4 - 1.5) * 0.15);
    }
  } else if (synthKind === 'beat_half') {
    for (let bar = 0; bar < 4; bar++) {
      const b = bar * 16;
      [0, 10, 14].forEach((h) => addKick((b + h) * stepDur, 1.1, 0.38));
      addSnare((b + 8) * stepDur, 0.62);
      for (let h = 0; h < 16; h += 2) addHat((b + h) * stepDur, h === 12, 0.2, 0.1);
    }
  } else if (synthKind === 'bass_808') {
    for (let bar = 0; bar < 4; bar++) {
      const r = roots[bar] - 12;
      [0, 6, 10].forEach((h, i) => {
        addNote((bar * 16 + h) * stepDur, stepDur * (i === 0 ? 5.5 : 3.5), MIDI_FREQ(r + (i === 2 ? 7 : 0)), 0.55, 'sine', 0, 0.008, 420);
        addNote((bar * 16 + h) * stepDur, stepDur * 2.5, MIDI_FREQ(r + 12), 0.14, 'tri', 0, 0.006, 650);
      });
    }
  } else if (synthKind === 'bass_acid') {
    for (let st = 0; st < totalSteps; st++) {
      const r = roots[Math.floor(st / 16)] - 12;
      const off = (st % 4 === 2) ? 12 : (st % 8 === 7 ? 7 : 0);
      if (st % 2 === 0 || st % 8 === 3) {
        addNote(st * stepDur, stepDur * 1.1, MIDI_FREQ(r + off), 0.36, 'saw', 0, 0.004, 880);
      }
    }
  } else if (synthKind === 'bass_funk') {
    for (let bar = 0; bar < 4; bar++) {
      const r = roots[bar] - 12;
      [0, 3, 6, 8, 11, 14].forEach((h, i) => {
        addNote((bar * 16 + h) * stepDur, stepDur * 1.4, MIDI_FREQ(r + (i % 3 === 2 ? 12 : 0)), 0.42, 'tri', 0, 0.004, 1100);
      });
    }
  } else if (synthKind === 'bass_reese') {
    for (let bar = 0; bar < 4; bar++) {
      const r = roots[bar] - 12;
      addNote(bar * 16 * stepDur, stepDur * 15.8, MIDI_FREQ(r), 0.44, 'saw', 0, 0.04, 480);
    }
  } else if (synthKind === 'fx_riser') {
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(t, 2.2) * (1 - Math.max(0, (t - 0.95) * 20));
      const sweep = Math.sin(2 * Math.PI * (180 + t * t * 1400) * (i / sr)) * 0.25 + rand() * 0.18;
      L[i] += sweep * env * 0.55;
      R[i] += sweep * env * 0.55;
    }
  } else if (synthKind === 'fx_dub') {
    for (let bar = 0; bar < 4; bar++) {
      [0, 3, 6].forEach((h, i) => {
        addNote((bar * 16 + h) * stepDur, stepDur * 1.5, MIDI_FREQ(72 + (bar % 2 ? 7 : 0)), 0.25 * Math.pow(0.65, i), 'bell', i % 2 ? 0.5 : -0.5, 0.005, 3200);
      });
    }
  }

  for (let i = 0; i < len; i++) {
    L[i] = Math.tanh(L[i] * 0.92);
    R[i] = Math.tanh(R[i] * 0.92);
  }
  return { L, R, sampleRate: sr, bars, baseBpm: 120, isLoop: true };
}

// Keep bit-exact AudioContext native sample rate (ZERO aliasing resampling!)
// and snap beat-locked loops to exact bar frame counts so AAC trailing padding NEVER drifts!
function extractNormalizedPcm(audioBuf, baseBpm, snapBars, isLoop) {
  const sr = audioBuf.sampleRate;
  const ch0 = audioBuf.getChannelData(0);
  const ch1 = audioBuf.numberOfChannels > 1 ? audioBuf.getChannelData(1) : ch0;

  let bars = 4;
  let wantFrames = Math.max(64, Math.round(audioBuf.duration * sr));
  if (isLoop) {
    const barSec = (60 / (baseBpm || 120)) * 4;
    bars = Math.max(1, Math.round(audioBuf.duration / barSec));
    if (snapBars) {
      wantFrames = Math.max(64, Math.round(bars * barSec * sr));
    }
  }

  const L = new Float32Array(wantFrames);
  const R = new Float32Array(wantFrames);
  const copy = Math.min(wantFrames, ch0.length);
  L.set(ch0.subarray(0, copy));
  R.set(ch1.subarray(0, copy));

  return { L, R, sampleRate: sr, bars, baseBpm: baseBpm || 120, isLoop };
}

// Small 2-Worker pool for parallel off-thread WSOLA stretching
class StretchPool {
  constructor(size = 2) {
    this._workers = [];
    this._rr = 0;
    this._reqId = 1;
    this._pending = new Map();
    for (let i = 0; i < size; i++) {
      try {
        const w = new Worker(new URL('./stretch-worker.js', import.meta.url));
        w.onmessage = (e) => {
          const { id, outL, outR, sampleRate, error } = e.data;
          const p = this._pending.get(id);
          if (!p) return;
          this._pending.delete(id);
          if (error) p.reject(new Error(error));
          else p.resolve({ outL, outR, sampleRate });
        };
        w.onerror = () => {};
        this._workers.push(w);
      } catch { }
    }
  }

  stretch(L, R, factor, sampleRate, wrapSeamless = true, isPercussive = false) {
    if (Math.abs(factor - 1) < 0.002 || this._workers.length === 0) {
      return Promise.resolve({ outL: L, outR: R, sampleRate });
    }
    return new Promise((resolve, reject) => {
      const id = this._reqId++;
      this._pending.set(id, { resolve, reject });
      const w = this._workers[this._rr++ % this._workers.length];
      // Pass copies so raw PCM cache stays intact while transferable buffers avoid extra overhead
      const cL = new Float32Array(L);
      const cR = new Float32Array(R);
      w.postMessage(
        { id, srcL: cL, srcR: cR, factor, sampleRate, wrapSeamless, isPercussive },
        [cL.buffer, cR.buffer]
      );
    });
  }
}

const WILD_SLOT_PART_NAMES = [
  ['lead', 'loop'], // Slot 1: Yellow + Red
  ['loop'],         // Slot 2: Red
  ['loop', 'beat'], // Slot 3: Red + Blue
  ['beat'],         // Slot 4: Blue
  ['beat', 'bass'], // Slot 5: Blue + Green
];

// ---- Main 5-Slot Sample-Accurate Beat-Locked Web Audio Mixing Engine ----
export class OpenMixEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.dropFilter = null;
    this.analyser = null;
    this.bpm = 120;
    this.keyIndex = 0; // Chromatic 0..11 (C=0, Db=1, D=2, Eb=3, E=4, F=5, Gb=6, G=7, Ab=8, A=9, Bb=10, B=11)
    this.pitchSemis = 0; // Shortest transposition distance from C (-6..+5)
    this.minor = true;
    this.paused = false;

    this.slots = Array.from({ length: 5 }, (_, i) => ({
      index: i,
      card: null,
      volume: 0.85,
      partVolumes: [0.85, 0.85], // Independent per-stem volume for dual Wild slots (1, 3, 5)
      partNames: [],             // e.g. ['lead', 'loop'] or ['lead']
      muted: false,
      solo: false,
      sources: [],               // Active AudioBufferSourceNode[]
      partGains: [],             // GainNode[2] -> sl.gainNode
      gainNode: null,
      analyser: null,
      vuData: null,
      playGen: 0,
    }));

    this._rawCache = new Map();       // rawKey -> { L, R, sampleRate, bars, baseBpm, isLoop }
    this._stretchedCache = new Map(); // cacheKey -> AudioBuffer (LRU capped)
    this._stretchPool = new StretchPool(2);

    // Continuous musical beat clock (never jumps phase when BPM changes!)
    this._beatAnchorTime = 0;
    this._beatAnchorBeats = 0;

    this._transitionGen = 0;
    this._retimeGen = 0;
    this._retimeDebounce = null;
    this._activeStinger = null;

    this.audioResolver = null;   // async (card, slotIndex) => [{ key, part, blob }]
    this.stingerResolver = null; // async (card) => Blob | null
    this.onMasterChanged = null; // () => void
  }

  clearBufferCache() {
    this._rawCache.clear();
    this._stretchedCache.clear();
  }

  ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !this._focusSuspended && !this.paused && document.visibilityState === 'visible') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    this.ctx = ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.94;

    this.dropFilter = ctx.createBiquadFilter();
    this.dropFilter.type = 'lowpass';
    this.dropFilter.frequency.value = 20000;
    this.dropFilter.Q.value = 0.7;

    // Gentle mastering limiter so vocals & drums stay punchy and transparent (no pumping!)
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -5;
    this.compressor.knee.value = 10;
    this.compressor.ratio.value = 2.5;
    this.compressor.attack.value = 0.008;
    this.compressor.release.value = 0.16;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.78;

    this.masterGain.connect(this.dropFilter);
    this.dropFilter.connect(this.compressor);
    this.compressor.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    for (const sl of this.slots) {
      sl.gainNode = ctx.createGain();
      sl.gainNode.gain.value = sl.volume;
      sl.analyser = ctx.createAnalyser();
      sl.analyser.fftSize = 64;
      sl.analyser.smoothingTimeConstant = 0.72;
      sl.vuData = new Uint8Array(sl.analyser.frequencyBinCount);
      sl.gainNode.connect(sl.analyser);
      sl.analyser.connect(this.masterGain);

      sl.partGains = [ctx.createGain(), ctx.createGain()];
      sl.partGains[0].connect(sl.gainNode);
      sl.partGains[1].connect(sl.gainNode);
    }

    this._beatAnchorTime = ctx.currentTime;
    this._beatAnchorBeats = 0;
    return ctx;
  }

  // ---- Continuous Musical Beat Clock ----
  getCurrentBeats(atTime = null) {
    if (!this.ctx) return 0;
    const t = atTime != null ? atTime : this.ctx.currentTime;
    if (this.paused) return this._beatAnchorBeats;
    return this._beatAnchorBeats + Math.max(0, t - this._beatAnchorTime) * (this.bpm / 60);
  }

  _anchorClock(atTime = null, beats = null) {
    if (!this.ctx) return;
    const t = atTime != null ? atTime : this.ctx.currentTime;
    this._beatAnchorBeats = beats != null ? beats : this.getCurrentBeats(t);
    this._beatAnchorTime = t;
  }

  // ---- Key & Pitch Math ----
  static parseKeyIndex(rawKey) {
    if (!rawKey) return -1;
    const k = String(rawKey).trim().toLowerCase().replace('♭', 'b').replace('♯', '#');
    if (!k || k === 'none' || k === '-') return -1;
    const map = {
      'c': 0, 'c#': 1, 'cs': 1, 'db': 1, 'd': 2, 'd#': 3, 'ds': 3, 'eb': 3,
      'e': 4, 'f': 5, 'f#': 6, 'fs': 6, 'gb': 6, 'g': 7, 'g#': 8, 'gs': 8, 'ab': 8,
      'a': 9, 'a#': 10, 'as': 10, 'bb': 10, 'b': 11,
    };
    return k in map ? map[k] : -1;
  }

  static semisFromKeyIndex(ki) {
    if (ki < 0) return 0;
    const norm = ((ki % 12) + 12) % 12;
    return ((norm + 6) % 12) - 6; // [-6..+5] shortest shift from C
  }

  // Shortest signed semitone shift from refKeyIndex -> targetKeyIndex in [-6..+5]
  static semisDelta(refKeyIndex, targetKeyIndex) {
    const r = ((refKeyIndex % 12) + 12) % 12;
    const t = ((targetKeyIndex % 12) + 12) % 12;
    return (((t - r) % 12) + 18) % 12 - 6;
  }

  getCardRefKeyIndex(card) {
    if (!card) return 0;
    if (card.refKey) {
      const k = OpenMixEngine.parseKeyIndex(card.refKey);
      if (k >= 0) return k;
    }
    return 0; // Legacy C-rendered ZIP packs & built-in synths
  }

  getCardRefBpm(card) {
    return Number(card?.refBpm || card?.bpm || 120);
  }

  getCirclePos() {
    return KEY_TO_CIRCLE[this.keyIndex] ?? 0;
  }

  isPartPitched(card, partName) {
    if (!card) return false;
    if (card.type === 'beat' || card.type === 'fx') return false;
    if (partName === 'beat') return false;
    if (card.type === 'wild') return OpenMixEngine.parseKeyIndex(card.key) >= 0;
    return OpenMixEngine.parseKeyIndex(card.key) >= 0;
  }

  // ---- Raw PCM Decoding & WSOLA Caching ----
  async _loadRawStemsForCard(card, slotIndex) {
    const ctx = this.ensureContext();
    const stems = [];

    if (card.audioBlob) {
      const rk = `blob:${card.id}`;
      let raw = this._rawCache.get(rk);
      if (!raw) {
        const ab = await card.audioBlob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(ab.slice(0));
        raw = extractNormalizedPcm(decoded, card.bpm || 120, false, true);
        this._rawCache.set(rk, raw);
      }
      stems.push({ rawKey: rk, part: card.type || 'loop', raw });
      return stems;
    }

    if (this.audioResolver) {
      const res = await this.audioResolver(card, slotIndex);
      const list = Array.isArray(res) ? res : (res ? [res] : []);
      for (const item of list) {
        if (!item) continue;
        const blob = item instanceof Blob ? item : item.blob;
        const key = (item instanceof Blob ? `${card.id}@${slotIndex}` : item.key) || `${card.id}@${slotIndex}`;
        const part = item.part || (card.type === 'wild' ? (key.split('_').pop() || 'lead') : card.type);
        if (!blob) continue;

        const rk = `pack:${key}`;
        let raw = this._rawCache.get(rk);
        if (!raw) {
          const ab = await blob.arrayBuffer();
          const decoded = await ctx.decodeAudioData(ab.slice(0));
          raw = extractNormalizedPcm(decoded, this.getCardRefBpm(card), !!card.isPackCard, true);
          this._rawCache.set(rk, raw);
        }
        stems.push({ rawKey: rk, part, raw });
      }
      if (stems.length > 0) return stems;
    }

    // Fallback: procedural starter synths (ONLY when no ZIP pack is loaded)
    if (!card.isPackCard) {
      const parts = card.type === 'wild' ? (WILD_SLOT_PART_NAMES[slotIndex] || ['lead']) : [card.type || 'loop'];
      for (const pt of parts) {
        const rk = `synth:${card.id}:${pt}`;
        let raw = this._rawCache.get(rk);
        if (!raw) {
          raw = renderLoopRaw(card.synth || 'loop_chords', pt);
          this._rawCache.set(rk, raw);
        }
        stems.push({ rawKey: rk, part: pt, raw });
      }
    }
    return stems;
  }

  async _getStretchedBuffer(rawKey, raw, stretchFactor, wrapSeamless = true, isPercussive = false) {
    const ctx = this.ensureContext();
    const f = Math.max(0.45, Math.min(2.2, stretchFactor));
    const ck = `${rawKey}|f=${f.toFixed(4)}|w=${wrapSeamless ? 1 : 0}|p=${isPercussive ? 1 : 0}`;
    if (this._stretchedCache.has(ck)) {
      const hit = this._stretchedCache.get(ck);
      // Touch LRU order
      this._stretchedCache.delete(ck);
      this._stretchedCache.set(ck, hit);
      return hit;
    }

    const { outL, outR, sampleRate } = await this._stretchPool.stretch(raw.L, raw.R, f, raw.sampleRate, wrapSeamless, isPercussive);
    const buf = ctx.createBuffer(2, outL.length, sampleRate);
    buf.getChannelData(0).set(outL);
    buf.getChannelData(1).set(outR);

    this._stretchedCache.set(ck, buf);
    // Keep cache bounded so mobile RAM stays lean
    while (this._stretchedCache.size > 40) {
      const oldest = this._stretchedCache.keys().next().value;
      this._stretchedCache.delete(oldest);
    }
    return buf;
  }

  getSemisShiftForCard(card, targetKeyIndex) {
    const refKey = this.getCardRefKeyIndex(card);
    const nativeKey = OpenMixEngine.parseKeyIndex(card?.key);
    // If card has OpenMix's official 12-key transposition table AND was rendered in its native key,
    // use the exact official shift (preserves optimal vocal register & harmonies!)
    if (Array.isArray(card?.keyShifts) && card.keyShifts.length === 12 && nativeKey >= 0 && refKey === nativeKey) {
      const k = ((targetKeyIndex % 12) + 12) % 12;
      const official = card.keyShifts[k];
      if (typeof official === 'number' && Number.isFinite(official)) return official;
    }
    return OpenMixEngine.semisDelta(refKey, targetKeyIndex);
  }

  async _prepareSlotStems(card, slotIndex, targetBpm, targetKeyIndex) {
    const rawStems = await this._loadRawStemsForCard(card, slotIndex);
    const prepared = await Promise.all(rawStems.map(async (st) => {
      const pitched = this.isPartPitched(card, st.part);
      const semis = pitched ? this.getSemisShiftForCard(card, targetKeyIndex) : 0;
      const pitchRate = Math.pow(2, semis / 12);
      const tempoRatio = targetBpm / (st.raw.baseBpm || 120);
      const stretchFactor = pitchRate / tempoRatio;
      const isPercussive = card.type === 'beat' || st.part === 'beat';
      const buf = await this._getStretchedBuffer(st.rawKey, st.raw, stretchFactor, true, isPercussive);
      return {
        part: st.part,
        pitched,
        bars: st.raw.bars || 4,
        buf,
        pitchRate,
      };
    }));
    return prepared;
  }

  async _prepareStinger(card, targetKeyIndex) {
    const ctx = this.ensureContext();
    const rk = `stinger:${card.id}`;
    let raw = this._rawCache.get(rk);
    if (!raw && this.stingerResolver) {
      try {
        const blob = await this.stingerResolver(card);
        if (blob) {
          const ab = await blob.arrayBuffer();
          const decoded = await ctx.decodeAudioData(ab.slice(0));
          raw = extractNormalizedPcm(decoded, card.nativeBpm || 120, false, false);
          this._rawCache.set(rk, raw);
        }
      } catch { }
    }
    if (!raw) return null;

    // Wild stinger is authored in card's own native key (transpose=0) in 44.1kHz studio packs;
    // for legacy C-rendered packs (refKey === 'C'), transpose cleanly from C to targetKeyIndex.
    const refKey = this.getCardRefKeyIndex(card);
    const nativeKey = OpenMixEngine.parseKeyIndex(card.key);
    const semis = (nativeKey >= 0 && refKey !== targetKeyIndex)
      ? OpenMixEngine.semisDelta(refKey, targetKeyIndex)
      : 0;
    const pitchRate = Math.pow(2, semis / 12);
    const buf = await this._getStretchedBuffer(rk, raw, pitchRate, false);
    return { buf, pitchRate, wallDur: buf.duration / pitchRate };
  }

  // ---- Playback Scheduling ----
  _stopSlotSources(sl, atTime = 0) {
    const ctx = this.ctx;
    for (const src of sl.sources) {
      try {
        if (atTime > 0 && ctx && atTime > ctx.currentTime) src.stop(atTime);
        else src.stop();
      } catch { }
      try {
        if (!atTime) src.disconnect();
      } catch { }
    }
    sl.sources = [];
  }

  _startPreparedOnSlot(sl, prepared, startAt, forceBeatZero = false) {
    const ctx = this.ensureContext();
    const when = Math.max(ctx.currentTime + 0.01, startAt);
    this._stopSlotSources(sl, when);

    sl.partNames = prepared.map((p) => p.part);
    const curBeats = forceBeatZero ? 0 : this.getCurrentBeats(when);
    const newSources = [];

    prepared.slice(0, 2).forEach((p, idx) => {
      const src = ctx.createBufferSource();
      src.buffer = p.buf;
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = p.buf.duration;
      src.playbackRate.setValueAtTime(p.pitchRate, when);
      src.connect(sl.partGains[idx]);

      const loopBeats = Math.max(4, p.bars * 4);
      const beatInLoop = forceBeatZero ? 0 : (((curBeats % loopBeats) + loopBeats) % loopBeats);
      const bufOffset = (beatInLoop / loopBeats) * p.buf.duration;

      if (!this.paused && !this._focusSuspended && document.visibilityState === 'visible') {
        src.start(when, Math.max(0, Math.min(p.buf.duration - 0.002, bufOffset)));
      }
      newSources.push(src);
    });

    sl.sources = newSources;
    this._applySlotGains(when);
  }

  _applyCardMaster(card, setBpm = true, setKey = true) {
    if (setBpm) {
      const rawBpm = Number(card.nativeBpm || card.bpm || 0);
      if (rawBpm > 0) {
        this._anchorClock();
        this.bpm = Math.max(70, Math.min(150, Math.round(rawBpm)));
      }
    }
    if (setKey) {
      const ki = OpenMixEngine.parseKeyIndex(card.key);
      if (ki >= 0) {
        this.keyIndex = ki;
        this.pitchSemis = OpenMixEngine.semisFromKeyIndex(ki);
      }
      const md = String(card.mode || '').trim().toLowerCase();
      if (md === 'major') this.minor = false;
      else if (md === 'minor') this.minor = true;
    }
    this.onMasterChanged?.();
  }

  async playCard(slotIndex, card) {
    // If tab is visible when a physical Bluetooth card or tap plays, clear any stale blur-suspend (e.g. from Chrome's BLE picker!)
    if (document.visibilityState === 'visible' && this._focusSuspended) {
      this._focusSuspended = false;
    }
    const ctx = this.ensureContext();
    if (this.masterGain && !this._focusSuspended && !this.paused && document.visibilityState === 'visible') {
      try {
        this.masterGain.gain.cancelScheduledValues(ctx.currentTime);
        this.masterGain.gain.setValueAtTime(0.94, ctx.currentTime);
      } catch { }
    }
    const sl = this.slots[slotIndex];
    if (!sl) return;

    const prevCard = sl.card;
    const hadOtherCards = this.slots.some((s, i) => i !== slotIndex && s.card);
    const hadAnyCards = hadOtherCards || Boolean(prevCard);
    const isFirstCard = !hadAnyCards;

    // 1. WILD CARD TRANSITION onto ANY non-empty mix:
    //    Play Wild stinger in the Wild card's exact key & BPM, pre-stretch EVERY active slot + BOTH Wild stems
    //    to the Wild card's BPM & Key in parallel, then switch master BPM/Key/Mode and drop ALL slots together
    //    on Bar 1 Beat 1 the exact instant the stinger finishes!
    if (card.type === 'wild' && hadAnyCards) {
      const gen = ++this._transitionGen;
      clearTimeout(this._dropUiTimer);
      sl.card = card;
      sl.muted = false;
      sl.partVolumes = [0.85, 0.85];
      sl.partNames = [...(WILD_SLOT_PART_NAMES[slotIndex] || ['lead'])];

      // Compute exact Wild target BPM, Key & Mode (applied when the stinger finishes!)
      const rawBpm = Number(card.nativeBpm || card.bpm || 0);
      const targetBpm = rawBpm > 0 ? Math.max(70, Math.min(150, Math.round(rawBpm))) : this.bpm;
      const wildKey = OpenMixEngine.parseKeyIndex(card.key);
      const targetKey = wildKey >= 0 ? wildKey : this.keyIndex;
      const wildMode = String(card.mode || '').trim().toLowerCase();
      const targetMinor = wildMode === 'major' ? false : (wildMode === 'minor' ? true : this.minor);

      // Cancel any previous stinger
      if (this._activeStinger) {
        try { this._activeStinger.stop(); this._activeStinger.disconnect(); } catch { }
        this._activeStinger = null;
      }

      // Prepare stinger in the Wild card's exact native key & BPM
      const stinger = await this._prepareStinger(card, targetKey);
      if (gen !== this._transitionGen || sl.card?.id !== card.id) return;

      const now = ctx.currentTime;
      // Smoothly silence & stop outgoing loops so nothing bleeds during the stinger
      for (const s of this.slots) {
        if (s.gainNode) {
          s.gainNode.gain.cancelScheduledValues(now);
          s.gainNode.gain.setTargetAtTime(0, now, 0.025);
        }
        this._stopSlotSources(s, now + 0.08);
      }

      const stingerStart = now + 0.03;
      let dropDelaySec = 1.6;
      if (stinger && stinger.buf) {
        const src = ctx.createBufferSource();
        const g = ctx.createGain();
        g.gain.value = 1.0;
        src.buffer = stinger.buf;
        src.playbackRate.setValueAtTime(stinger.pitchRate, stingerStart);
        src.connect(g);
        g.connect(this.compressor);
        src.start(stingerStart);
        this._activeStinger = src;

        // Use exact MIDI transition_end beat from the Wild card (8, 12, or 16 beats) so drop lands right on the impact!
        const endBeats = Number(card.stingerEndBeat) > 0 ? Number(card.stingerEndBeat) : 8;
        const exactEndSec = (60 / targetBpm) * endBeats;
        dropDelaySec = Math.max(0.8, Math.min(stinger.wallDur - 0.05, exactEndSec));
      } else {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(140, stingerStart);
        osc.frequency.exponentialRampToValueAtTime(880, stingerStart + 0.9);
        g.gain.setValueAtTime(0.001, stingerStart);
        g.gain.linearRampToValueAtTime(0.22, stingerStart + 0.85);
        g.gain.exponentialRampToValueAtTime(0.001, stingerStart + 1.05);
        osc.connect(g);
        g.connect(this.compressor);
        osc.start(stingerStart);
        osc.stop(stingerStart + 1.08);
        dropDelaySec = 1.0;
      }

      const scheduledDrop = stingerStart + dropDelaySec;

      // Pre-stretch ALL active slots (existing cards + BOTH Wild stems!) to the Wild card's exact BPM & Key
      const activeSlots = this.slots.filter((s) => s.card);
      const preppedList = await Promise.all(activeSlots.map(async (s) => ({
        slot: s,
        cardId: s.card.id,
        prepared: await this._prepareSlotStems(s.card, s.index, targetBpm, targetKey),
      })));
      if (gen !== this._transitionGen) return;

      const dropAt = Math.max(scheduledDrop, ctx.currentTime + 0.04);
      const applyWildMaster = () => {
        if (gen !== this._transitionGen) return;
        this.bpm = targetBpm;
        this.keyIndex = targetKey;
        this.pitchSemis = OpenMixEngine.semisFromKeyIndex(targetKey);
        this.minor = targetMinor;
        this._anchorClock(dropAt, 0);
        this.onMasterChanged?.();
      };

      // Schedule every active slot to drop together on Bar 1 Beat 1 at the Wild card's exact BPM & Key
      for (const item of preppedList) {
        if (item.slot.card?.id !== item.cardId) continue;
        this._startPreparedOnSlot(item.slot, item.prepared, dropAt, true);
      }

      // Flip master BPM, Key & Mode right as the stinger finishes and the new mix drops!
      const msUntilDrop = Math.max(0, Math.round((dropAt - ctx.currentTime) * 1000));
      if (msUntilDrop <= 25) applyWildMaster();
      else this._dropUiTimer = setTimeout(applyWildMaster, msUntilDrop);
      return;
    }

    // 2. NORMAL CARD DROP (or first card / solo Wild card on empty board):
    const othersKeyed = this.slots.some((s, i) => i !== slotIndex && s.card && OpenMixEngine.parseKeyIndex(s.card.key) >= 0);
    const thisKeyed = OpenMixEngine.parseKeyIndex(card.key) >= 0;
    let masterChangedOtherSlots = false;

    if (isFirstCard || (!hadOtherCards && card.type === 'wild')) {
      this._applyCardMaster(card, true, true);
    } else if (thisKeyed && !othersKeyed) {
      // Drums were playing first, now user adds first melodic card -> lock Key/Mode to this card!
      this._applyCardMaster(card, false, true);
      masterChangedOtherSlots = false; // only drums were playing (unpitched)
    }

    const myGen = ++sl.playGen;
    this._stopSlotSources(sl);
    sl.card = card;
    sl.muted = false;
    sl.partVolumes = [0.85, 0.85];
    sl.partNames = card.type === 'wild' ? [...(WILD_SLOT_PART_NAMES[slotIndex] || ['lead'])] : [card.type || 'loop'];

    const prepared = await this._prepareSlotStems(card, slotIndex, this.bpm, this.keyIndex);
    if (sl.playGen !== myGen || sl.card?.id !== card.id) return;

    const startAt = ctx.currentTime + 0.03;
    if (isFirstCard || !hadOtherCards) {
      this._anchorClock(startAt, 0);
    }
    this._startPreparedOnSlot(sl, prepared, startAt, isFirstCard || !hadOtherCards);
    if (masterChangedOtherSlots) this._scheduleRetime(false);
  }

  stopSlot(slotIndex, clearCard = true) {
    const sl = this.slots[slotIndex];
    if (!sl) return;
    sl.playGen++;
    this._stopSlotSources(sl);
    if (clearCard) {
      sl.card = null;
      sl.partNames = [];
      sl.muted = false;
      sl.solo = false;
      sl.partVolumes = [0.85, 0.85];
      this._applySlotGains();
    }
  }

  clearAll() {
    this._transitionGen++;
    this._retimeGen++;
    clearTimeout(this._retimeDebounce);
    clearTimeout(this._dropUiTimer);
    if (this._activeStinger) {
      try { this._activeStinger.stop(); this._activeStinger.disconnect(); } catch { }
      this._activeStinger = null;
    }
    for (let i = 0; i < 5; i++) this.stopSlot(i, true);
  }

  setSlotVolume(slotIndex, vol) {
    const sl = this.slots[slotIndex];
    if (!sl) return;
    sl.volume = Math.max(0, Math.min(1, vol));
    this._applySlotGains();
  }

  setSlotPartVolume(slotIndex, partIdx, vol) {
    const sl = this.slots[slotIndex];
    if (!sl || partIdx < 0 || partIdx > 1) return;
    sl.partVolumes[partIdx] = Math.max(0, Math.min(1, vol));
    sl.volume = Math.max(sl.partVolumes[0], sl.partVolumes[1]);
    this._applySlotGains();
  }

  toggleMute(slotIndex) {
    const sl = this.slots[slotIndex];
    if (!sl) return;
    sl.muted = !sl.muted;
    this._applySlotGains();
  }

  toggleSolo(slotIndex) {
    const sl = this.slots[slotIndex];
    if (!sl) return;
    sl.solo = !sl.solo;
    this._applySlotGains();
  }

  _applySlotGains(atTime = null) {
    if (!this.ctx) return;
    const anySolo = this.slots.some((s) => s.card && s.solo);
    const t = atTime != null ? atTime : this.ctx.currentTime;
    const isFuture = atTime != null && atTime > this.ctx.currentTime + 0.015;

    const tc = isFuture ? 0.008 : 0.018;
    for (const sl of this.slots) {
      if (!sl.gainNode) continue;
      const audible = sl.card && !sl.muted && (!anySolo || sl.solo) && !this.paused;
      const isDualWild = sl.card?.type === 'wild' && sl.partNames.length >= 2;

      if (isDualWild) {
        sl.gainNode.gain.setTargetAtTime(audible ? 1.0 : 0, t, tc);
        sl.partGains[0].gain.setTargetAtTime(sl.partVolumes[0], t, tc);
        sl.partGains[1].gain.setTargetAtTime(sl.partVolumes[1], t, tc);
      } else {
        sl.gainNode.gain.setTargetAtTime(audible ? sl.volume : 0, t, tc);
        sl.partGains[0].gain.setTargetAtTime(1.0, t, tc);
        sl.partGains[1].gain.setTargetAtTime(1.0, t, tc);
      }
    }
  }

  setFocusActive(focused, hardClose = false) {
    clearTimeout(this._focusResumeTimer);
    if (!focused) {
      this._focusSuspended = true;
      if (hardClose) this.paused = true;
      if (!this.ctx) return;
      this._anchorClock();
      const now = this.ctx.currentTime;
      if (this.masterGain) {
        try {
          this.masterGain.gain.cancelScheduledValues(now);
          this.masterGain.gain.setValueAtTime(0, now);
        } catch { }
      }
      if (this._activeStinger) {
        try { this._activeStinger.stop(); this._activeStinger.disconnect(); } catch { }
        this._activeStinger = null;
      }
      for (const sl of this.slots) this._stopSlotSources(sl);
      this.ctx.suspend().catch(() => {});
      return;
    }

    // Debounce focus regain by 120ms & re-verify visibility so transient Chrome tab-restore spikes never leak audio!
    this._focusResumeTimer = setTimeout(async () => {
      if (document.visibilityState !== 'visible') {
        this._focusSuspended = true;
        return;
      }
      this._focusSuspended = false;
      if (!this.ctx || this.paused) return;
      try {
        if (this.ctx.state === 'suspended') await this.ctx.resume();
        if (document.visibilityState !== 'visible') {
          this.setFocusActive(false);
          return;
        }
        if (this.masterGain) {
          const now = this.ctx.currentTime;
          this.masterGain.gain.cancelScheduledValues(now);
          this.masterGain.gain.setValueAtTime(0.94, now);
        }
        this._beatAnchorTime = this.ctx.currentTime + 0.03;
        if (this.slots.some((s) => s.card)) {
          this._retimeActiveSlots(false);
        }
      } catch { }
    }, 120);
  }

  setPaused(p) {
    const next = !!p;
    if (next === this.paused) return;
    if (!this.ctx) { this.paused = next; return; }
    if (next) {
      this._anchorClock();
      this.paused = true;
      for (const sl of this.slots) this._stopSlotSources(sl);
      this._applySlotGains();
    } else {
      this.paused = false;
      this._beatAnchorTime = this.ctx.currentTime + 0.03;
      this._scheduleRetime(false, true);
    }
  }

  setBpm(nextBpm, immediate = false) {
    const clamped = Math.max(70, Math.min(150, Math.round(nextBpm)));
    if (clamped === this.bpm) return;
    this._anchorClock();
    this.bpm = clamped;
    this._scheduleRetime(false, immediate);
  }

  setKeyIndex(idx, immediate = false) {
    const norm = ((idx % 12) + 12) % 12;
    if (norm === this.keyIndex) return;
    this.keyIndex = norm;
    this.pitchSemis = OpenMixEngine.semisFromKeyIndex(norm);
    this._scheduleRetime(true, immediate);
  }

  setCirclePos(pos, immediate = false) {
    const norm = ((pos % 12) + 12) % 12;
    this.setKeyIndex(CIRCLE_TO_KEY[norm], immediate);
  }

  setMinor(isMinor) {
    this.minor = !!isMinor;
  }

  shiftKey(delta) {
    this.setCirclePos(this.getCirclePos() + delta, true);
  }

  _scheduleRetime(keyOnly = false, immediate = false) {
    clearTimeout(this._retimeDebounce);
    const delay = immediate ? 0 : 95;
    this._retimeDebounce = setTimeout(() => this._retimeActiveSlots(keyOnly), delay);
  }

  async _retimeActiveSlots(keyOnly = false) {
    if (!this.ctx || this.paused || this._focusSuspended || document.visibilityState !== 'visible') return;
    const gen = ++this._retimeGen;
    const targetBpm = this.bpm;
    const targetKey = this.keyIndex;

    const targets = this.slots.filter((sl) => {
      if (!sl.card) return false;
      if (!keyOnly) return true;
      // On Key-only change, skip unpitched drums/FX so drums never hiccup!
      const parts = sl.partNames.length ? sl.partNames : [sl.card.type];
      return parts.some((pt) => this.isPartPitched(sl.card, pt));
    });
    if (targets.length === 0) return;

    const preppedList = await Promise.all(targets.map(async (sl) => ({
      slot: sl,
      cardId: sl.card.id,
      prepared: await this._prepareSlotStems(sl.card, sl.index, targetBpm, targetKey),
    })));
    if (gen !== this._retimeGen || this.paused) return;

    const swapAt = this.ctx.currentTime + 0.035;
    for (const item of preppedList) {
      if (item.slot.card?.id !== item.cardId) continue;
      this._startPreparedOnSlot(item.slot, item.prepared, swapAt, false);
    }
  }

  // Center Mix Drop button: dramatic 2-beat resonant filter sweep + punchy drop!
  triggerMixDrop() {
    const ctx = this.ensureContext();
    const t = ctx.currentTime;
    const beat = 60 / this.bpm;
    this.dropFilter.type = 'highpass';
    this.dropFilter.Q.setValueAtTime(6.5, t);
    this.dropFilter.frequency.setValueAtTime(140, t);
    this.dropFilter.frequency.exponentialRampToValueAtTime(3400, t + beat * 1.75);
    this.dropFilter.frequency.setValueAtTime(20, t + beat * 1.9);
    setTimeout(() => {
      if (this.ctx) {
        this.dropFilter.type = 'lowpass';
        this.dropFilter.Q.setTargetAtTime(0.7, this.ctx.currentTime, 0.04);
        this.dropFilter.frequency.setTargetAtTime(20000, this.ctx.currentTime, 0.04);
      }
    }, Math.round(beat * 2000));
  }

  getSlotLevel(slotIndex) {
    const sl = this.slots[slotIndex];
    if (!sl || !sl.card || sl.muted || this.paused || !sl.analyser || !sl.vuData) return 0;
    sl.analyser.getByteFrequencyData(sl.vuData);
    let sum = 0;
    for (let i = 0; i < sl.vuData.length; i++) sum += sl.vuData[i];
    return Math.min(1, (sum / (sl.vuData.length * 165)) * sl.volume * 1.35);
  }

  getBeatPhase() {
    if (!this.ctx) return 0;
    const b = this.getCurrentBeats();
    return ((b % 1) + 1) % 1;
  }

  getEnergy() {
    if (!this.analyser) return { level: 0, bass: 0, bins: null };
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    let sum = 0, bass = 0;
    for (let i = 0; i < data.length; i++) {
      sum += data[i];
      if (i < 10) bass += data[i];
    }
    return { level: sum / (data.length * 255), bass: bass / (10 * 255), bins: data };
  }
}
