// OpenMix Web — Ultra-Fast OPFS Direct-ZIP Writer Worker
// Uses FileSystemFileHandle.createSyncAccessHandle() (supported on Chrome Android 102+, Safari, Firefox, Edge)
// to stream the entire ZIP into ONE single file at raw flash speed (~150-400 MB/s = ~2-4 sec on mobile!)

self.onmessage = async (e) => {
  const { cmd, file, filename } = e.data || {};
  if (cmd === 'probe') {
    try {
      const root = await navigator.storage.getDirectory();
      const fh = await root.getFileHandle('__om_probe__', { create: true });
      const ok = typeof fh.createSyncAccessHandle === 'function';
      if (ok) {
        const h = await fh.createSyncAccessHandle();
        h.close();
      }
      await root.removeEntry('__om_probe__').catch(() => {});
      self.postMessage({ type: 'probe', ok });
    } catch {
      self.postMessage({ type: 'probe', ok: false });
    }
    return;
  }

  if (cmd === 'write' && file && filename) {
    let access = null;
    try {
      const root = await navigator.storage.getDirectory();
      const fh = await root.getFileHandle(filename, { create: true });
      access = await fh.createSyncAccessHandle();
      access.truncate(0);

      const total = Math.max(1, file.size);
      const CHUNK = 8 * 1024 * 1024; // 8 MB sequential blocks = ~49 direct pwrite() calls, tiny RAM
      let offset = 0;
      const t0 = performance.now();

      for (let pos = 0; pos < file.size; pos += CHUNK) {
        const end = Math.min(file.size, pos + CHUNK);
        const buf = await file.slice(pos, end).arrayBuffer();
        const u8 = new Uint8Array(buf);
        access.write(u8, { at: offset });
        offset += u8.byteLength;
        const sec = Math.max(0.05, (performance.now() - t0) / 1000);
        self.postMessage({
          type: 'progress',
          written: offset,
          total,
          mbps: (offset / 1048576) / sec,
        });
      }

      access.flush();
      access.close();
      access = null;
      self.postMessage({ type: 'done' });
    } catch (err) {
      try { access?.close(); } catch { }
      self.postMessage({ type: 'error', message: String(err?.message || err) });
    }
  }
};
