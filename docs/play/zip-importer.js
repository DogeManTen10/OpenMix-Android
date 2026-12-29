// Zero-dependency streaming ZIP reader & local asset pack importer for OpenMix Web
// Reads Central Directory via File.slice() so even 600 MB ZIPs unpack cleanly on mobile Chrome
// with zero server uploads — everything stays strictly local in IndexedDB.

const IMG_EXT = /\.(jpg|jpeg|png|webp)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|flac|webm)$/i;

function baseStem(path) {
  const name = path.split('/').pop() || '';
  return name.replace(/\.[^.]+$/, '').toLowerCase();
}

function guessTypeFromName(name, rawType = '') {
  // 1. Always trust explicit CSV/JSON Type column first (prevents FX images like fx_bonus_vocals,
  //    fx_clear_beat, fx_bonus_bass, or fx_cards_redrawhand from being misclassified!)
  const rt = String(rawType || '').trim().toLowerCase();
  if (rt) {
    if (rt === 'fx' || rt.includes('fx')) return 'fx';
    if (rt === 'wild' || rt.includes('wild')) return 'wild';
    if (rt === 'lead' || rt.includes('lead') || rt.includes('vocal') || rt.includes('yellow')) return 'lead';
    if (rt === 'loop' || rt.includes('loop') || rt.includes('red')) return 'loop';
    if (rt === 'beat' || rt.includes('beat') || rt.includes('drum') || rt.includes('blue')) return 'beat';
    if (rt === 'bass' || rt.includes('bass') || rt.includes('green')) return 'bass';
  }
  // 2. Fallback heuristic on filename/CID when no explicit Type column exists — check FX first!
  const s = String(name || '').toLowerCase();
  if (/(^|[_\-\s/])fx([_\-\s/.]|$)/.test(s) || s.startsWith('fx_')) return 'fx';
  if (/(^|[_\-\s/])wild([_\-\s/.]|$)/.test(s)) return 'wild';
  if (s.includes('lead') || s.includes('vocal') || s.includes('yellow')) return 'lead';
  if (s.includes('loop') || s.includes('red')) return 'loop';
  if (s.includes('beat') || s.includes('drum') || s.includes('blue')) return 'beat';
  if (s.includes('bass') || s.includes('green')) return 'bass';
  return 'loop';
}

function defaultSynthForType(type, idx = 0) {
  const map = {
    lead: ['lead_vox', 'lead_pluck', 'lead_laser', 'lead_bell'],
    loop: ['loop_chords', 'loop_riff', 'loop_arp', 'loop_rhodes'],
    beat: ['beat_trap', 'beat_house', 'beat_break', 'beat_half'],
    bass: ['bass_808', 'bass_acid', 'bass_funk', 'bass_reese'],
    fx: ['fx_riser', 'fx_dub'],
    wild: ['wild_anthem', 'wild_prism'],
  };
  const arr = map[type] || map.loop;
  return arr[Math.abs(idx) % arr.length];
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseCardsCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const header = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const idxOf = (...names) => {
    for (const n of names) {
      const i = header.indexOf(n.toLowerCase());
      if (i >= 0) return i;
    }
    return -1;
  };
  const iCid = idxOf('cid');
  const iCti = idxOf('cti');
  const iName = idxOf('name', 'song', 'title');
  const iArtist = idxOf('artist');
  const iType = idxOf('type', 'cardtype');
  const iKey = idxOf('key');
  const iMode = idxOf('mode');
  const iTempo = idxOf('tempo', 'bpm');
  const iPower = idxOf('power', 'level');
  const iImage = idxOf('image', 'imagename');
  const iPack = idxOf('pack', 'playlist', 'set');
  const iGenre = idxOf('genre', 'genres');
  const iYear = idxOf('year');
  const iIll = idxOf('illustrator', 'artby', 'artist_art');
  const iInstr = idxOf('instruments', 'instrument', 'instrument 1', 'instrument1');

  const cards = [];
  for (let r = 1; r < lines.length; r++) {
    const cols = parseCsvLine(lines[r]);
    const get = (i) => (i >= 0 && i < cols.length ? cols[i].trim() : '');
    const cid = get(iCid) || `zip_${r}`;
    const name = get(iName);
    const img = get(iImage) || cid;
    if (!name && !img) continue;
    const type = guessTypeFromName(cid + ' ' + img, get(iType));
    const ctiNum = parseInt(get(iCti), 10) || 0;
    const power = Math.max(1, Math.min(3, Math.round(parseFloat(get(iPower)) || 2)));
    const nativeBpm = Math.max(70, Math.min(150, Math.round(parseFloat(get(iTempo)) || 120)));
    const rawKey = get(iKey);
    const rawMode = get(iMode).toLowerCase();
    const rawInstr = get(iInstr);
    const instruments = rawInstr ? rawInstr.split('|').map((x) => x.trim()).filter(Boolean) : [];
    cards.push({
      id: 'pack_' + cid.toLowerCase(),
      cid,
      cti: ctiNum > 0 ? ctiNum : null,
      name: name || img.replace(/_/g, ' '),
      artist: get(iArtist) || 'Imported Pack',
      type,
      power,
      bpm: 120,            // rendered audio loop reference BPM
      nativeBpm,           // card's true native BPM (used when first card / Wild sets mix tempo!)
      key: rawKey || 'None',
      mode: rawMode || 'minor',
      genre: get(iGenre) || '',
      year: get(iYear) || '',
      illustrator: get(iIll) || '',
      instruments,
      pack: get(iPack) || 'Imported Pack',
      imageKey: baseStem(img),
      synth: defaultSynthForType(type, r),
      isPackCard: true,
    });
  }
  return cards;
}

// ---- Streaming ZIP Central Directory Parser ----
async function listZipEntries(file) {
  const tailSize = Math.min(file.size, 65557);
  const tailBuf = new Uint8Array(await file.slice(file.size - tailSize, file.size).arrayBuffer());
  const tailView = new DataView(tailBuf.buffer);

  // Locate End of Central Directory signature 0x06054b50
  let eocd = -1;
  for (let i = tailBuf.length - 22; i >= 0; i--) {
    if (tailView.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a valid ZIP archive.');

  const totalEntries = tailView.getUint16(eocd + 10, true);
  const cdSize = tailView.getUint32(eocd + 12, true);
  const cdOffset = tailView.getUint32(eocd + 16, true);

  if (cdOffset + cdSize > file.size) {
    throw new Error('ZIP64 archives larger than 4 GB are not supported.');
  }

  const cdBuf = new Uint8Array(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const cdView = new DataView(cdBuf.buffer);
  const dec = new TextDecoder('utf-8');
  const entries = [];

  let pos = 0;
  for (let n = 0; n < totalEntries && pos + 46 <= cdBuf.length; n++) {
    if (cdView.getUint32(pos, true) !== 0x02014b50) break;
    const method = cdView.getUint16(pos + 10, true);
    const compSize = cdView.getUint32(pos + 20, true);
    const uncompSize = cdView.getUint32(pos + 24, true);
    const nameLen = cdView.getUint16(pos + 28, true);
    const extraLen = cdView.getUint16(pos + 30, true);
    const commentLen = cdView.getUint16(pos + 32, true);
    const localHeaderOff = cdView.getUint32(pos + 42, true);
    const name = dec.decode(cdBuf.subarray(pos + 46, pos + 46 + nameLen)).replace(/\\/g, '/');

    if (!name.endsWith('/') && uncompSize > 0) {
      entries.push({ name, method, compSize, uncompSize, localHeaderOff });
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function extractEntryBytes(file, entry) {
  const lhBuf = new Uint8Array(await file.slice(entry.localHeaderOff, entry.localHeaderOff + 30).arrayBuffer());
  const lhView = new DataView(lhBuf.buffer);
  if (lhView.getUint32(0, true) !== 0x04034b50) throw new Error('Corrupt ZIP entry: ' + entry.name);
  const fnLen = lhView.getUint16(26, true);
  const exLen = lhView.getUint16(28, true);
  const dataStart = entry.localHeaderOff + 30 + fnLen + exLen;
  const compBlob = file.slice(dataStart, dataStart + entry.compSize);

  if (entry.method === 0) {
    return new Uint8Array(await compBlob.arrayBuffer());
  }
  if (entry.method === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser does not support ZIP decompression (use Chrome or Edge).');
    }
    const ds = new DecompressionStream('deflate-raw');
    const outStream = compBlob.stream().pipeThrough(ds);
    return new Uint8Array(await new Response(outStream).arrayBuffer());
  }
  throw new Error(`Unsupported ZIP compression method ${entry.method}`);
}

function mimeForPath(p) {
  const low = p.toLowerCase();
  if (low.endsWith('.png')) return 'image/png';
  if (low.endsWith('.webp')) return 'image/webp';
  if (low.endsWith('.jpg') || low.endsWith('.jpeg')) return 'image/jpeg';
  if (low.endsWith('.mp3')) return 'audio/mpeg';
  if (low.endsWith('.wav')) return 'audio/wav';
  if (low.endsWith('.ogg')) return 'audio/ogg';
  if (low.endsWith('.m4a')) return 'audio/mp4';
  return 'application/octet-stream';
}

// ---- Main Local Asset ZIP Importer ----
export async function importAssetZip(file, storage, onProgress) {
  onProgress?.(2, 'Scanning ZIP directory…');
  const entries = await listZipEntries(file);

  // Categorize entries we care about (skip unused giant unpack directories unless direct card audio)
  const csvEntry = entries.find((e) => /(^|\/)cards\.csv$/i.test(e.name));
  const jsonEntry = entries.find((e) => /(^|\/)(cards|remaps)\.json$/i.test(e.name));

  const hdArtEntries = [];
  const thumbArtEntries = [];
  const audioEntries = [];

  for (const e of entries) {
    const low = e.name.toLowerCase();
    if (low.startsWith('__macosx/') || low.includes('/.')) continue;
    if (IMG_EXT.test(low)) {
      if (low.includes('card_hd/') || low.includes('/hd/') || low.startsWith('hd/')) {
        hdArtEntries.push(e);
      } else if (low.includes('card_thumb/') || low.includes('card_art') || low.includes('cardassets/') || !low.includes('assets_raw/')) {
        thumbArtEntries.push(e);
      }
    } else if (AUDIO_EXT.test(low)) {
      // Skip tiny individual MIDI sample slices inside audio_unpacked/*/samples/*; keep full loops!
      if (!low.includes('/samples/') && e.uncompSize >= 18000) {
        audioEntries.push(e);
      }
    }
  }

  let parsedCards = [];
  if (csvEntry) {
    onProgress?.(6, 'Reading card catalog…');
    const bytes = await extractEntryBytes(file, csvEntry);
    parsedCards = parseCardsCsv(new TextDecoder('utf-8').decode(bytes));
  } else if (jsonEntry) {
    onProgress?.(6, 'Reading JSON metadata…');
    try {
      const bytes = await extractEntryBytes(file, jsonEntry);
      const raw = JSON.parse(new TextDecoder('utf-8').decode(bytes));
      const arr = Array.isArray(raw) ? raw : (raw.cards || Object.values(raw.remaps || {}));
      if (Array.isArray(arr)) {
        parsedCards = arr.map((c, i) => ({
          id: 'pack_' + String(c.id || c.cid || i).toLowerCase(),
          cid: c.cid || '',
          cti: Number(c.cti) || null,
          name: c.name || c.title || `Card ${i + 1}`,
          artist: c.artist || 'Imported Pack',
          type: guessTypeFromName(c.name || '', c.type || ''),
          power: Math.max(1, Math.min(3, Number(c.power) || 2)),
          bpm: Math.max(60, Math.min(200, Number(c.bpm || c.tempo) || 120)),
          key: c.key || 'C',
          mode: (c.mode || 'minor').toLowerCase(),
          genre: c.genre || c.genres || '',
          pack: c.pack || c.customPack || 'Imported Pack',
          imageKey: baseStem(c.image || c.art || c.cid || c.name || `card_${i}`),
          synth: defaultSynthForType(guessTypeFromName(c.name || '', c.type || ''), i),
          isPackCard: true,
        }));
      }
    } catch { }
  }

  // Extract thumbnails & HD art in batches into IndexedDB
  const totalWork = thumbArtEntries.length + hdArtEntries.length + audioEntries.length;
  let doneWork = 0;
  let thumbCount = 0;
  let hdCount = 0;
  let audioCount = 0;
  const artKeysSeen = new Set();

  const report = (label) => {
    const pct = totalWork > 0 ? Math.min(96, 8 + Math.round((doneWork / totalWork) * 88)) : 90;
    onProgress?.(pct, label);
  };

  // 1. Standard / Thumb card art
  const thumbBatch = [];
  for (const e of thumbArtEntries) {
    const key = baseStem(e.name);
    try {
      const bytes = await extractEntryBytes(file, e);
      thumbBatch.push({ key: 'thumb:' + key, blob: new Blob([bytes], { type: mimeForPath(e.name) }) });
      artKeysSeen.add(key);
      thumbCount++;
    } catch { }
    doneWork++;
    if (thumbBatch.length >= 25) {
      await storage.saveArtBatch(thumbBatch.splice(0, thumbBatch.length));
      report(`Importing card art (${thumbCount}/${thumbArtEntries.length})…`);
    }
  }
  if (thumbBatch.length) await storage.saveArtBatch(thumbBatch);

  // 2. HD card art
  const hdBatch = [];
  for (const e of hdArtEntries) {
    const key = baseStem(e.name);
    try {
      const bytes = await extractEntryBytes(file, e);
      hdBatch.push({ key: 'hd:' + key, blob: new Blob([bytes], { type: mimeForPath(e.name) }) });
      artKeysSeen.add(key);
      hdCount++;
    } catch { }
    doneWork++;
    if (hdBatch.length >= 16) {
      await storage.saveArtBatch(hdBatch.splice(0, hdBatch.length));
      report(`Importing HD card art (${hdCount}/${hdArtEntries.length})…`);
    }
  }
  if (hdBatch.length) await storage.saveArtBatch(hdBatch);

  // 3. Full audio loops stored in IndexedDB audioStore (fast metadata, on-demand decode!)
  const audioKeysSeen = new Set();
  const audioBatch = [];
  for (const e of audioEntries) {
    const key = baseStem(e.name);
    try {
      const bytes = await extractEntryBytes(file, e);
      audioBatch.push({ key, blob: new Blob([bytes], { type: mimeForPath(e.name) }) });
      audioKeysSeen.add(key);
      audioCount++;
    } catch { }
    doneWork++;
    if (audioBatch.length >= 20) {
      await storage.saveAudioBatch(audioBatch.splice(0, audioBatch.length));
      report(`Importing audio loops (${audioCount}/${audioEntries.length})…`);
    }
  }
  if (audioBatch.length) await storage.saveAudioBatch(audioBatch);

  // If the ZIP only had card images / audio loops without cards.csv, synthesize card records for them!
  if (parsedCards.length === 0) {
    const stems = new Set([...artKeysSeen, ...audioKeysSeen]);
    let idx = 0;
    for (const stem of stems) {
      const type = guessTypeFromName(stem);
      const pretty = stem.replace(/_(lead|loop|beat|bass|wild|fx)$/i, '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      parsedCards.push({
        id: 'pack_' + stem,
        cid: stem,
        cti: null,
        name: pretty || stem,
        artist: 'Imported ZIP',
        type,
        power: 2,
        bpm: 120,
        key: 'C',
        mode: 'minor',
        genre: '',
        pack: file.name.replace(/\.zip$/i, ''),
        imageKey: stem,
        audioKey: stem,
        hasRealAudio: audioKeysSeen.has(stem),
        synth: defaultSynthForType(type, idx++),
        isPackCard: true,
      });
    }
  } else {
    for (const c of parsedCards) {
      const cidLow = (c.cid || '').toLowerCase();
      const imgLow = (c.imageKey || '').toLowerCase();
      if (audioKeysSeen.has(cidLow) || audioKeysSeen.has(cidLow + '_lead') || audioKeysSeen.has(cidLow + '_loop') || audioKeysSeen.has(cidLow + '_beat') || audioKeysSeen.has(cidLow + '_bass')) {
        c.audioKey = cidLow;
        c.hasRealAudio = true;
        c.hasStinger = audioKeysSeen.has(cidLow + '_stinger');
        c.bpm = 120; // pre-rendered beat-locked reference BPM (nativeBpm preserved!)
      } else if (audioKeysSeen.has(imgLow)) {
        c.audioKey = imgLow;
        c.hasRealAudio = true;
        c.bpm = 120;
      }
    }
  }

  onProgress?.(98, 'Saving catalog & NFC mappings locally…');
  if (parsedCards.length > 0) {
    await storage.savePackCards(parsedCards);
    for (const c of parsedCards) {
      if (c.cti) await storage.setCtiBinding(c.cti, c.id);
    }
  }

  onProgress?.(100, 'Import complete!');
  return {
    cards: parsedCards.length,
    thumbs: thumbCount,
    hdArts: hdCount,
    audios: audioCount,
  };
}
