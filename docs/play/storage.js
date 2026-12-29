// IndexedDB offline persistence for OpenMix Web PWA
// Stores custom cards, ZIP-imported card packs, HD/thumb art blobs, audio loop blobs, saved mixes & NFC bindings.

const DB_NAME = 'openmix-web-db';
const DB_VERSION = 3;

function openDb() {
  return new Promise((resolve, reject) => {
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
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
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

  async getArtBlob(key) {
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

  async getAudioBlob(key) {
    const db = await openDb();
    return new Promise((resolve) => {
      const t = db.transaction('audioStore', 'readonly');
      const req = t.objectStore('audioStore').get(key);
      req.onsuccess = () => resolve(req.result?.blob || null);
      req.onerror = () => resolve(null);
    });
  },

  async getPackStats() {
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

  getPrefs() {
    try { return JSON.parse(localStorage.getItem('om-web-prefs') || '{}'); } catch { return {}; }
  },
  setPrefs(patch) {
    const next = { ...this.getPrefs(), ...patch };
    try { localStorage.setItem('om-web-prefs', JSON.stringify(next)); } catch { }
    return next;
  }
};
