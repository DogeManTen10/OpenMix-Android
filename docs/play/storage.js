// IndexedDB offline persistence for OpenMix Web PWA
// Stores custom cards, ZIP-imported card packs, HD/thumb art blobs, audio loop blobs, saved mixes & NFC bindings.

const DB_NAME = 'openmix-web-db';
const DB_VERSION = 3;
const OPFS_ZIP_NAME = 'openmix-pack.zip';
const OPFS_INDEX_KEY = '__opfs_index__';
let _dbPromise = null;
let _opfsLoaded = false;
let _opfsLoadPromise = null;
let _opfsFile = null;
let _opfsIndex = null;

async function ensureOpfsLoaded() {
  if (_opfsLoaded) return;
  if (_opfsLoadPromise) return _opfsLoadPromise;
  _opfsLoadPromise = (async () => {
    try {
      const db = await openDb();
      const idxRec = await new Promise((resolve) => {
        const t = db.transaction('artStore', 'readonly');
        const req = t.objectStore('artStore').get(OPFS_INDEX_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
      if (idxRec && idxRec.artMap && idxRec.audioMap && navigator.storage?.getDirectory) {
        const root = await navigator.storage.getDirectory();
        const fh = await root.getFileHandle(OPFS_ZIP_NAME);
        _opfsFile = await fh.getFile();
        _opfsIndex = idxRec;
      }
    } catch {
      _opfsFile = null;
      _opfsIndex = null;
    } finally {
      _opfsLoaded = true;
      _opfsLoadPromise = null;
    }
  })();
  return _opfsLoadPromise;
}

async function readOpfsEntry(entry) {
  if (!_opfsFile || !entry) return null;
  try {
    if (entry.dataOff == null) {
      const lhBuf = await _opfsFile.slice(entry.off, entry.off + 30).arrayBuffer();
      const v = new DataView(lhBuf);
      if (v.getUint32(0, true) !== 0x04034b50) return null;
      entry.dataOff = entry.off + 30 + v.getUint16(26, true) + v.getUint16(28, true);
    }
    const rawSlice = _opfsFile.slice(entry.dataOff, entry.dataOff + entry.compSize, entry.mime);
    if (entry.method === 0) return rawSlice; // Zero-copy instant Blob slice!
    if (entry.method === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const out = await new Response(rawSlice.stream().pipeThrough(ds)).arrayBuffer();
      return new Blob([out], { type: entry.mime });
    }
  } catch { }
  return null;
}

function openDb() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('cards')) db.createObjectStore('cards', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('packCards')) db.createObjectStore('packCards', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('artStore')) db.createObjectStore('artStore', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('audioStore')) db.createObjectStore('audioStore', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('mixes')) db.createObjectStore('mixes', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('ctiMap')) db.createObjectStore('ctiMap', { keyPath: 'cti' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => { _dbPromise = null; };
      db.onversionchange = () => { db.close(); _dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => {
      _dbPromise = null;
      reject(req.error);
    };
  });
  return _dbPromise;
}

async function tx(storeName, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    const store = t.objectStore(storeName);
    const res = fn(store);
    t.oncomplete = () => resolve(res?.result);
    t.onerror = () => reject(t.error);
  });
}

async function getAll(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeName, 'readonly');
    const req = t.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export const OpenMixStorage = {
  async listCustomCards() { return getAll('cards'); },
  async saveCustomCard(card) { await tx('cards', 'readwrite', (s) => s.put(card)); },
  async deleteCustomCard(id) { await tx('cards', 'readwrite', (s) => s.delete(id)); },

  async listPackCards() { return getAll('packCards'); },
  async savePackCards(cards) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction('packCards', 'readwrite');
      const s = t.objectStore('packCards');
      for (const c of cards) s.put(c);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  },

  async saveArtBatch(items) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction('artStore', 'readwrite');
      const s = t.objectStore('artStore');
      for (const it of items) s.put(it);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  },

  async supportsOpfs() {
    if (!navigator.storage?.getDirectory) return false;
    // 1. Check fast Worker createSyncAccessHandle() (works on ALL Chrome Android 102+, Safari, Firefox, Desktop!)
    const workerOk = await new Promise((resolve) => {
      try {
        const w = new Worker(new URL('./opfs-writer-worker.js', import.meta.url));
        const timer = setTimeout(() => { try { w.terminate(); } catch { } resolve(false); }, 2500);
        w.onmessage = (e) => { clearTimeout(timer); try { w.terminate(); } catch { } resolve(!!e.data?.ok); };
        w.onerror = () => { clearTimeout(timer); try { w.terminate(); } catch { } resolve(false); };
        w.postMessage({ cmd: 'probe' });
      } catch {
        resolve(false);
      }
    });
    if (workerOk) return true;
    // 2. Fallback check for main-thread createWritable()
    try {
      const root = await navigator.storage.getDirectory();
      const testFh = await root.getFileHandle('__om_probe__', { create: true });
      const ok = typeof testFh.createWritable === 'function';
      await root.removeEntry('__om_probe__').catch(() => {});
      return ok;
    } catch {
      return false;
    }
  },

  // Stream the ENTIRE .zip directly into ONE single OPFS file (zero 1,448-file unpack overhead on Android!)
  async saveZipDirectToOpfs(file, artMap, audioMap, stats, onProgress) {
    // Prefer Worker createSyncAccessHandle() — raw pwrite() speed on Android Chrome (2-4s for 394 MB!)
    let wroteViaWorker = false;
    try {
      await new Promise((resolve, reject) => {
        const w = new Worker(new URL('./opfs-writer-worker.js', import.meta.url));
        w.onmessage = (e) => {
          const msg = e.data || {};
          if (msg.type === 'progress') {
            onProgress?.(msg.written, msg.total, msg.mbps);
          } else if (msg.type === 'done') {
            w.terminate();
            resolve();
          } else if (msg.type === 'error') {
            w.terminate();
            reject(new Error(msg.message || 'OPFS worker write failed'));
          }
        };
        w.onerror = (err) => { w.terminate(); reject(err); };
        w.postMessage({ cmd: 'write', file, filename: OPFS_ZIP_NAME });
      });
      wroteViaWorker = true;
    } catch {
      wroteViaWorker = false;
    }

    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(OPFS_ZIP_NAME, { create: true });

    if (!wroteViaWorker) {
      const writable = await fh.createWritable();
      let written = 0;
      let lastUi = 0;
      const total = Math.max(1, file.size);
      const t0 = performance.now();

      if (typeof file.stream === 'function' && typeof TransformStream !== 'undefined') {
        const tracker = new TransformStream({
          transform(chunk, controller) {
            written += chunk.byteLength;
            const now = performance.now();
            if (now - lastUi > 110 || written >= total) {
              lastUi = now;
              const sec = Math.max(0.05, (now - t0) / 1000);
              onProgress?.(written, total, (written / 1048576) / sec);
            }
            controller.enqueue(chunk);
          }
        });
        await file.stream().pipeThrough(tracker).pipeTo(writable);
      } else {
        const CHUNK = 8 * 1024 * 1024;
        for (let pos = 0; pos < total; pos += CHUNK) {
          const buf = await file.slice(pos, Math.min(total, pos + CHUNK)).arrayBuffer();
          await writable.write(buf);
          written = Math.min(total, pos + CHUNK);
          const sec = Math.max(0.05, (performance.now() - t0) / 1000);
          onProgress?.(written, total, (written / 1048576) / sec);
        }
        await writable.close();
      }
    }

    const indexRec = { key: OPFS_INDEX_KEY, artMap, audioMap, stats, size: file.size };
    await tx('artStore', 'readwrite', (s) => s.put(indexRec));
    _opfsFile = await fh.getFile();
    _opfsIndex = indexRec;
    _opfsLoaded = true;
  },

  async getOpfsZipFile() {
    await ensureOpfsLoaded();
    return _opfsFile || null;
  },

  async getArtBlob(key) {
    await ensureOpfsLoaded();
    if (_opfsIndex?.artMap?.[key]) {
      const b = await readOpfsEntry(_opfsIndex.artMap[key]);
      if (b) return b;
    }
    const db = await openDb();
    return new Promise((resolve) => {
      const t = db.transaction('artStore', 'readonly');
      const req = t.objectStore('artStore').get(key);
      req.onsuccess = () => resolve(req.result?.blob || null);
      req.onerror = () => resolve(null);
    });
  },

  async saveAudioBatch(items) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction('audioStore', 'readwrite');
      const s = t.objectStore('audioStore');
      for (const it of items) s.put(it);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  },

  // Combined single-transaction write for art + audio chunks (slashes Android flash fsync stalls ~10x!)
  async savePackChunk(artItems, audioItems) {
    if (!artItems.length && !audioItems.length) return;
    const stores = [];
    if (artItems.length) stores.push('artStore');
    if (audioItems.length) stores.push('audioStore');
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction(stores, 'readwrite');
      if (artItems.length) {
        const s = t.objectStore('artStore');
        for (const it of artItems) s.put(it);
      }
      if (audioItems.length) {
        const s = t.objectStore('audioStore');
        for (const it of audioItems) s.put(it);
      }
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  },

  async getAudioBlob(key) {
    await ensureOpfsLoaded();
    if (_opfsIndex?.audioMap?.[key]) {
      const b = await readOpfsEntry(_opfsIndex.audioMap[key]);
      if (b) return b;
    }
    const db = await openDb();
    return new Promise((resolve) => {
      const t = db.transaction('audioStore', 'readonly');
      const req = t.objectStore('audioStore').get(key);
      req.onsuccess = () => resolve(req.result?.blob || null);
      req.onerror = () => resolve(null);
    });
  },

  async getPackStats() {
    await ensureOpfsLoaded();
    if (_opfsIndex?.stats) {
      return { ..._opfsIndex.stats };
    }
    const db = await openDb();
    return new Promise((resolve) => {
      const t = db.transaction(['artStore', 'audioStore'], 'readonly');
      let hd = 0, thumb = 0, audio = 0;
      const r1 = t.objectStore('artStore').getAllKeys();
      const r2 = t.objectStore('audioStore').count();
      r1.onsuccess = () => {
        for (const k of (r1.result || [])) {
          if (String(k).startsWith('hd:')) hd++;
          else if (String(k).startsWith('thumb:')) thumb++;
        }
      };
      r2.onsuccess = () => { audio = r2.result || 0; };
      t.oncomplete = () => resolve({ hd, thumb, audio });
      t.onerror = () => resolve({ hd: 0, thumb: 0, audio: 0 });
    });
  },

  async clearImportedPack() {
    _opfsFile = null;
    _opfsIndex = null;
    _opfsLoaded = true;
    try {
      if (navigator.storage?.getDirectory) {
        const root = await navigator.storage.getDirectory();
        await root.removeEntry(OPFS_ZIP_NAME).catch(() => {});
      }
    } catch { }
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction(['packCards', 'artStore', 'audioStore'], 'readwrite');
      t.objectStore('packCards').clear();
      t.objectStore('artStore').clear();
      t.objectStore('audioStore').clear();
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  },

  async listMixes() {
    const items = await getAll('mixes');
    items.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    return items;
  },
  async saveMix(mix) { await tx('mixes', 'readwrite', (s) => s.put(mix)); },
  async deleteMix(id) { await tx('mixes', 'readwrite', (s) => s.delete(id)); },

  async getAllCtiBindings() {
    const rows = await getAll('ctiMap');
    const map = {};
    for (const row of rows) map[row.cti] = row.cardId;
    return map;
  },
  async setCtiBinding(cti, cardId) { await tx('ctiMap', 'readwrite', (s) => s.put({ cti: Number(cti), cardId })); },

  async saveCatalogAndBindings(cards) {
    if (!cards.length) return;
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction(['packCards', 'ctiMap'], 'readwrite');
      const ps = t.objectStore('packCards');
      const cs = t.objectStore('ctiMap');
      for (const c of cards) {
        ps.put(c);
        if (c.cti) cs.put({ cti: Number(c.cti), cardId: c.id });
      }
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  },

  async requestPersistentStorage() {
    let persisted = false;
    try {
      if (navigator.storage?.persisted) {
        persisted = await navigator.storage.persisted();
      }
      if (!persisted && navigator.storage?.persist) {
        persisted = await navigator.storage.persist();
      }
    } catch { }
    return persisted;
  },

  async getStorageStatus() {
    let persisted = false;
    let usage = 0;
    let quota = 0;
    try {
      if (navigator.storage?.persisted) persisted = await navigator.storage.persisted();
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        usage = est?.usage || 0;
        quota = est?.quota || 0;
      }
    } catch { }
    return {
      persisted,
      usageMB: Math.round(usage / 1048576),
      quotaMB: Math.round(quota / 1048576),
      isInstalledPwa: window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true,
    };
  },

  getPrefs() {
    try { return JSON.parse(localStorage.getItem('om-web-prefs') || '{}'); } catch { return {}; }
  },
  setPrefs(patch) {
    const next = { ...this.getPrefs(), ...patch };
    try { localStorage.setItem('om-web-prefs', JSON.stringify(next)); } catch { }
    return next;
  }
};
