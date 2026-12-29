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
  const iRefKey = idxOf('refkey');
  const iRefBpm = idxOf('refbpm');
  const iKeyShifts = idxOf('keyshifts');
  const iStingerEnd = idxOf('stingerendbeat');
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
    const rawRefKey = get(iRefKey);
    const rawRefBpm = parseFloat(get(iRefBpm)) || 120;
    const rawShifts = get(iKeyShifts);
    const keyShifts = rawShifts
      ? rawShifts.split(/\s+/).map((x) => (x === '' || x === '-' ? null : parseInt(x, 10))).filter((_, idx) => idx < 12)
      : null;
    const stingerEndBeat = parseFloat(get(iStingerEnd)) || 0;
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
      bpm: rawRefBpm,      // rendered audio loop reference BPM (nativeBpm for 44.1kHz studio packs, 120 for legacy packs)
      refBpm: rawRefBpm,
      refKey: rawRefKey || 'C',
      hasExplicitRef: Boolean(rawRefKey || get(iRefBpm)),
      keyShifts: keyShifts && keyShifts.length === 12 ? keyShifts : null,
      stingerEndBeat: stingerEndBeat > 0 ? stingerEndBeat : null,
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
      entries.push({ name, method, compSize, uncompSize, nameLen, extraLen, localHeaderOff });
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function decompressRawBytes(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support ZIP decompression (use Chrome or Edge).');
  }
  const ds = new DecompressionStream('deflate-raw');
  const outStream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(outStream).arrayBuffer());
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

// Fast metadata re-read from an already-stored OPFS ZIP (10ms self-heal if imported under an older SW version!)
export async function readCardsCatalogFromZip(file) {
  if (!file) return null;
  try {
    const entries = await listZipEntries(file);
    const csvEntry = entries.find((e) => /(^|\/)cards\.csv$/i.test(e.name));
    if (!csvEntry) return null;
    const bytes = await extractEntryBytes(file, csvEntry);
    return parseCardsCsv(new TextDecoder('utf-8').decode(bytes));
  } catch {
    return null;
  }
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

  const artKeysSeen = new Set();
  const audioKeysSeen = new Set();
  let thumbCount = 0;
  let hdCount = 0;
  let audioCount = 0;

  // ULTRA-FAST PATH (Chrome Android / Desktop / Safari OPFS):
  // Instead of unpacking 1,448 separate Blob files into Android IndexedDB (1,448 flash fsyncs!),
  // stream the ZIP directly into ONE single OPFS file and slice art/audio lazily on demand (~2-5 sec total on mobile!)
  const useOpfs = typeof storage.supportsOpfs === 'function' && await storage.supportsOpfs();
  if (useOpfs) {
    const artMap = {};
    const audioMap = {};
    for (const e of thumbArtEntries) {
      const key = baseStem(e.name);
      artMap['thumb:' + key] = { off: e.localHeaderOff, compSize: e.compSize, method: e.method, mime: mimeForPath(e.name) };
      artKeysSeen.add(key);
      thumbCount++;
    }
    for (const e of hdArtEntries) {
      const key = baseStem(e.name);
      artMap['hd:' + key] = { off: e.localHeaderOff, compSize: e.compSize, method: e.method, mime: mimeForPath(e.name) };
      artKeysSeen.add(key);
      hdCount++;
    }
    for (const e of audioEntries) {
      const key = baseStem(e.name);
      audioMap[key] = { off: e.localHeaderOff, compSize: e.compSize, method: e.method, mime: mimeForPath(e.name) };
      audioKeysSeen.add(key);
      audioCount++;
    }

    onProgress?.(10, 'Turbo saving ZIP directly to device storage…');
    await storage.saveZipDirectToOpfs(
      file,
      artMap,
      audioMap,
      { hd: hdCount, thumb: thumbCount, audio: audioCount },
      (written, total, mbps) => {
        const pct = Math.min(96, 10 + Math.round((written / total) * 86));
        const mbDone = Math.round(written / 1048576);
        const mbTotal = Math.max(1, Math.round(total / 1048576));
        onProgress?.(pct, `Turbo save: ${mbDone}/${mbTotal} MB (${mbps.toFixed(0)} MB/s)…`);
      }
    );
  } else {
    // Fallback for browsers without OPFS writable streams: 20 MB sequential chunked IndexedDB import
    const workItems = [
      ...thumbArtEntries.map((e) => ({ kind: 'thumb', entry: e })),
      ...hdArtEntries.map((e) => ({ kind: 'hd', entry: e })),
      ...audioEntries.map((e) => ({ kind: 'audio', entry: e })),
    ].sort((a, b) => a.entry.localHeaderOff - b.entry.localHeaderOff);

    const totalWork = workItems.length;
    let doneWork = 0;

    const MAX_WINDOW = 20 * 1024 * 1024;
    const windows = [];
    let wIdx = 0;
    while (wIdx < workItems.length) {
      const startOff = workItems[wIdx].entry.localHeaderOff;
      const batch = [];
      let endOff = startOff;
      while (wIdx < workItems.length) {
        const it = workItems[wIdx];
        const e = it.entry;
        const estEnd = Math.min(file.size, e.localHeaderOff + 30 + (e.nameLen || e.name.length) + (e.extraLen || 0) + 512 + e.compSize);
        if (batch.length > 0 && (estEnd - startOff) > MAX_WINDOW) break;
        batch.push(it);
        if (estEnd > endOff) endOff = estEnd;
        wIdx++;
      }
      windows.push({ startOff, endOff, batch });
    }

    let pendingCommit = Promise.resolve();
    const t0 = performance.now();

    for (let wi = 0; wi < windows.length; wi++) {
      const win = windows[wi];
      const chunkBuf = await file.slice(win.startOff, win.endOff).arrayBuffer();
      const chunkU8 = new Uint8Array(chunkBuf);
      const chunkView = new DataView(chunkBuf);

      const artBatch = [];
      const audioBatch = [];
      const deflateJobs = [];

      for (const item of win.batch) {
        const e = item.entry;
        const rel = e.localHeaderOff - win.startOff;
        const mime = mimeForPath(e.name);
        const key = baseStem(e.name);

        let dataSlice = null;
        if (rel >= 0 && rel + 30 <= chunkU8.length && chunkView.getUint32(rel, true) === 0x04034b50) {
          const fnLen = chunkView.getUint16(rel + 26, true);
          const exLen = chunkView.getUint16(rel + 28, true);
          const dataRel = rel + 30 + fnLen + exLen;
          if (dataRel + e.compSize <= chunkU8.length) {
            dataSlice = chunkU8.subarray(dataRel, dataRel + e.compSize);
          }
        }

        const pushResult = (blob) => {
          if (item.kind === 'thumb') {
            artBatch.push({ key: 'thumb:' + key, blob });
            artKeysSeen.add(key);
            thumbCount++;
          } else if (item.kind === 'hd') {
            artBatch.push({ key: 'hd:' + key, blob });
            artKeysSeen.add(key);
            hdCount++;
          } else {
            audioBatch.push({ key, blob });
            audioKeysSeen.add(key);
            audioCount++;
          }
        };

        if (dataSlice && e.method === 0) {
          pushResult(new Blob([dataSlice], { type: mime }));
        } else {
          deflateJobs.push((async () => {
            try {
              const bytes = dataSlice && e.method === 8
                ? await decompressRawBytes(dataSlice)
                : await extractEntryBytes(file, e);
              pushResult(new Blob([bytes], { type: mime }));
            } catch { }
          })());
        }
        doneWork++;
      }

      if (deflateJobs.length) await Promise.all(deflateJobs);

      await pendingCommit;
      pendingCommit = storage.savePackChunk(artBatch, audioBatch);

      const pct = totalWork > 0 ? Math.min(96, 8 + Math.round((doneWork / totalWork) * 88)) : 90;
      const elapsedSec = Math.max(0.1, (performance.now() - t0) / 1000);
      const mbDone = Math.round((win.endOff / 1048576));
      const mbTotal = Math.max(1, Math.round(file.size / 1048576));
      const speed = (mbDone / elapsedSec).toFixed(0);
      onProgress?.(pct, `Fast import: ${doneWork}/${totalWork} files · ${mbDone}/${mbTotal} MB (${speed} MB/s)…`);
    }

    await pendingCommit;
  }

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
        c.bpm = c.refBpm || 120;
      } else if (audioKeysSeen.has(imgLow)) {
        c.audioKey = imgLow;
        c.hasRealAudio = true;
        c.bpm = c.refBpm || 120;
      }
    }
  }

  onProgress?.(98, 'Saving catalog & NFC mappings locally…');
  if (parsedCards.length > 0) {
    await storage.saveCatalogAndBindings(parsedCards);
  }

  onProgress?.(100, 'Import complete!');
  return {
    cards: parsedCards.length,
    thumbs: thumbCount,
    hdArts: hdCount,
    audios: audioCount,
  };
}
