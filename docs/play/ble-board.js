// Web Bluetooth driver for compatible 5-slot NFC mixing boards (Chrome Android / Desktop)
// Implements exact GATT UUIDs, serialized GATT command queue (zero collisions), A3/A5 card polling,
// official 3-frame startup rainbow sweep, and continuous ~650ms LED_BRT_SEQ keepalive streaming.

export const BOARD_UUIDS = {
  service: '0001cfd4-2730-4bb8-b160-502596e4c2fe',
  reqOp: '0002cfd4-2730-4bb8-b160-502596e4c2fe',
  dataTx: '0003cfd4-2730-4bb8-b160-502596e4c2fe',
  opSts: '0004cfd4-2730-4bb8-b160-502596e4c2fe',
  btnSts: '0005cfd4-2730-4bb8-b160-502596e4c2fe',
  imdLed: '0006cfd4-2730-4bb8-b160-502596e4c2fe',
  ledBrtSeq: '0007cfd4-2730-4bb8-b160-502596e4c2fe',
  ledTime: '0008cfd4-2730-4bb8-b160-502596e4c2fe',
  batteryService: 0x180f,
  batteryLevel: 0x2a19,
  deviceInfoService: 0x180a,
  firmwareRevision: 0x2a26,
};

const OP_POLL = 0xa3;
const OP_READ_CTIS = 0xa5;
const CONTINUE_CMD = new Uint8Array([0x60, 0x00]);

// Official startup colors: Blue side [lead, loop, loop, beat, beat], Red side [loop, loop, beat, beat, bass]
const STARTUP_BLUE = ['#FFF100', '#EB0C6D', '#EB0C6D', '#00BFF3', '#00BFF3'];
const STARTUP_RED  = ['#EB0C6D', '#EB0C6D', '#00BFF3', '#00BFF3', '#50B048'];
const STARTUP_FRAMES = [
  [0xff, 0xee, 0xdd, 0xcb],
  [0xbb, 0xcd, 0xde, 0xef],
  [0xec, 0xa8, 0x64, 0x20],
];

function hexToRgb01(hex) {
  if (!hex) return [0, 0, 0];
  const h = String(hex).replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function encodeImdLeds(blueColors5, redColors5) {
  const q4 = (v) => Math.max(0, Math.min(15, Math.floor(v * 15)));
  const buf = new Uint8Array(20);
  for (let s = 0; s < 5; s++) {
    const [br, bg, bb] = hexToRgb01(blueColors5[s]);
    buf[s * 2] = 0x10 | q4(br);
    buf[s * 2 + 1] = (q4(bg) << 4) | q4(bb);
    const [rr, rg, rb] = hexToRgb01(redColors5[s]);
    buf[(s + 5) * 2] = 0x10 | q4(rr);
    buf[(s + 5) * 2 + 1] = (q4(rg) << 4) | q4(rb);
  }
  return buf;
}

export class WebNfcBoard extends EventTarget {
  constructor() {
    super();
    this.device = null;
    this.server = null;
    this.chars = {};
    this.connected = false;
    this.battery = -1;
    this.firmware = '';
    this.dimmer = 1.0;

    // Serialized GATT write queue (prevents Chrome "GATT operation already in progress" errors!)
    this._gattChain = Promise.resolve();
    this._loopTimer = null;
    this._running = false;
    this._pendingResolve = null;
    this._fragPayload = [];
    this._fragOpcode = 0;
    this._fragStarted = false;

    this._lastSummary = Array.from({ length: 5 }, () => ({ count: -1, xor: -1 }));
    this._slotStacks = Array.from({ length: 5 }, () => []);
    this._lastBattRead = 0;

    // Desired board LED state (streamed continuously every ~650ms because hardware expires each frame after ~0.8s!)
    this._slotColors = [null, null, null, null, null];
    this._slotColorsRed = [null, null, null, null, null];
    this._ledsDirty = false;
    this._lastLedBrtAt = 0;
    this._ledsWereLit = false;
    this.vuProvider = null; // optional () => [v0..v4] in 0..1 for beat-reactive board LEDs
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && !!navigator.bluetooth;
  }

  _enqueue(fn) {
    const next = this._gattChain.then(fn, fn);
    this._gattChain = next.catch(() => {});
    return next;
  }

  async connect() {
    if (!WebNfcBoard.isSupported()) {
      throw new Error('Web Bluetooth is not supported in this browser. Open OpenMix in Chrome on Android or Desktop.');
    }

    const device = await navigator.bluetooth.requestDevice({
      filters: [
        { services: [BOARD_UUIDS.service] },
        { namePrefix: 'DropMix' },
      ],
      optionalServices: [
        BOARD_UUIDS.service,
        BOARD_UUIDS.batteryService,
        BOARD_UUIDS.deviceInfoService,
      ],
    });

    this.device = device;
    device.addEventListener('gattserverdisconnected', () => this._handleDisconnect());

    this.server = await device.gatt.connect();
    const svc = await this.server.getPrimaryService(BOARD_UUIDS.service);

    const getC = async (uuid) => {
      try { return await svc.getCharacteristic(uuid); } catch { return null; }
    };

    this.chars = {
      reqOp: await getC(BOARD_UUIDS.reqOp),
      dataTx: await getC(BOARD_UUIDS.dataTx),
      opSts: await getC(BOARD_UUIDS.opSts),
      btnSts: await getC(BOARD_UUIDS.btnSts),
      imdLed: await getC(BOARD_UUIDS.imdLed),
      ledBrtSeq: await getC(BOARD_UUIDS.ledBrtSeq),
      ledTime: await getC(BOARD_UUIDS.ledTime),
    };

    if (!this.chars.reqOp || !this.chars.dataTx || !this.chars.opSts) {
      throw new Error('Compatible NFC mixing board characteristics not found.');
    }

    this.chars.dataTx.addEventListener('characteristicvaluechanged', (e) => this._onDataTx(e));
    await this.chars.dataTx.startNotifications();
    try { await this.chars.opSts.startNotifications(); } catch { }

    if (this.chars.btnSts) {
      this.chars.btnSts.addEventListener('characteristicvaluechanged', (e) => this._onButton(e));
      try { await this.chars.btnSts.startNotifications(); } catch { }
    }

    // Optional battery & firmware services
    try {
      const bs = await this.server.getPrimaryService(BOARD_UUIDS.batteryService);
      this.chars.battery = await bs.getCharacteristic(BOARD_UUIDS.batteryLevel);
      await this.readBattery();
    } catch { }
    try {
      const dis = await this.server.getPrimaryService(BOARD_UUIDS.deviceInfoService);
      const fw = await dis.getCharacteristic(BOARD_UUIDS.firmwareRevision);
      const val = await fw.readValue();
      this.firmware = new TextDecoder().decode(val).replace(/\0/g, '').trim();
    } catch { }

    this.connected = true;
    this._lastSummary = Array.from({ length: 5 }, () => ({ count: -1, xor: -1 }));
    this._slotStacks = Array.from({ length: 5 }, () => []);
    this._ledsDirty = true;
    this._lastLedBrtAt = 0;

    // Initialize LED step timing (0x14) and play the iconic 3-frame rainbow startup sweep!
    await this._enqueue(async () => {
      if (this.chars.ledTime) {
        try { await this._write(this.chars.ledTime, new Uint8Array([0x14])); } catch { }
      }
      if (this.chars.imdLed && this.chars.ledBrtSeq) {
        try {
          await this._write(this.chars.imdLed, encodeImdLeds(STARTUP_BLUE, STARTUP_RED));
          for (const pat of STARTUP_FRAMES) {
            if (!this.connected) break;
            const frame = new Uint8Array(20);
            for (let s = 0; s < 5; s++) frame.set(pat, s * 4);
            await this._write(this.chars.ledBrtSeq, frame);
            await new Promise((r) => setTimeout(r, 260));
          }
        } catch { }
      }
    });

    this._emit('status', { connected: true, name: device.name || 'NFC Mixing Board', battery: this.battery, firmware: this.firmware });
    this._startLoop();
  }

  disconnect() {
    this._stopLoop();
    try { this.device?.gatt?.disconnect(); } catch { }
    this._handleDisconnect();
  }

  _handleDisconnect() {
    const was = this.connected;
    this._stopLoop();
    this.connected = false;
    if (this._pendingResolve) {
      this._pendingResolve(null);
      this._pendingResolve = null;
    }
    if (was) {
      this._emit('status', { connected: false, name: '', battery: -1, firmware: '' });
    }
  }

  async readBattery() {
    if (!this.chars.battery) return this.battery;
    try {
      const v = await this._enqueue(() => this.chars.battery.readValue());
      if (v) {
        this.battery = v.getUint8(0);
        this._lastBattRead = Date.now();
        this._emit('battery', { battery: this.battery });
      }
    } catch { }
    return this.battery;
  }

  _onButton(e) {
    const dv = e.target.value;
    if (!dv || dv.byteLength < 1) return;
    if (dv.getUint8(0) !== 0) {
      this._emit('button', { code: dv.getUint8(0) });
    }
  }

  _onDataTx(e) {
    const dv = e.target.value;
    if (!dv || dv.byteLength < 3) return;
    const raw = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
    const more = (raw[1] & 0x80) !== 0;
    const len = raw[1] & 0x3f;
    const end = Math.min(len + 2, raw.length);

    if (!this._fragStarted) {
      this._fragOpcode = raw[2];
      this._fragStarted = true;
      this._fragPayload = [];
      for (let i = 3; i < end; i++) this._fragPayload.push(raw[i]);
    } else {
      for (let i = 2; i < end; i++) this._fragPayload.push(raw[i]);
    }

    if (more) {
      // Continue command must be sent immediately to pull the remaining fragment of the current request
      this._write(this.chars.opSts, CONTINUE_CMD).catch(() => {});
      return;
    }

    const frame = { opcode: this._fragOpcode, payload: new Uint8Array(this._fragPayload) };
    this._fragStarted = false;
    this._fragPayload = [];
    if (this._pendingResolve) {
      const res = this._pendingResolve;
      this._pendingResolve = null;
      res(frame);
    }
  }

  async _write(char, bytes) {
    if (!char || !this.connected && char !== this.chars.ledTime && char !== this.chars.imdLed && char !== this.chars.ledBrtSeq) return;
    // Official board characteristics (REQ_OP, IMD_LED, LED_BRT_SEQ, LED_TIME) expect Write-With-Response!
    if (char.properties?.write && char.writeValueWithResponse) {
      await char.writeValueWithResponse(bytes);
    } else if (char.properties?.writeWithoutResponse && char.writeValueWithoutResponse) {
      await char.writeValueWithoutResponse(bytes);
    } else if (char.writeValue) {
      await char.writeValue(bytes);
    }
  }

  _sendRequest(cmd, timeoutMs = 900) {
    return this._enqueue(async () => {
      if (!this.connected || !this.chars.reqOp) return null;
      this._fragStarted = false;
      this._fragPayload = [];
      const waitFrame = new Promise((resolve) => {
        const t = setTimeout(() => {
          if (this._pendingResolve === done) this._pendingResolve = null;
          resolve(null);
        }, timeoutMs);
        const done = (f) => { clearTimeout(t); resolve(f); };
        this._pendingResolve = done;
      });
      await this._write(this.chars.reqOp, cmd);
      return await waitFrame;
    });
  }

  _startLoop() {
    this._stopLoop();
    this._running = true;
    const tick = async () => {
      if (!this._running || !this.connected) return;
      try {
        await this._pollOnce();
        await this._pumpLeds();
        if (Date.now() - this._lastBattRead > 30000) await this.readBattery();
      } catch { }
      if (this._running && this.connected) {
        this._loopTimer = setTimeout(tick, 240);
      }
    };
    this._loopTimer = setTimeout(tick, 180);
  }

  _stopLoop() {
    this._running = false;
    if (this._loopTimer) { clearTimeout(this._loopTimer); this._loopTimer = null; }
  }

  async _pollOnce() {
    const pollCmd = new Uint8Array([OP_POLL, (4 << 5) | 0x1f, 0, 0, 0, 0, 0, 0]);
    const frame = await this._sendRequest(pollCmd, 850);
    if (!frame || frame.payload.length < 15) return;

    const p = frame.payload;
    for (let gameSlot = 0; gameSlot < 5; gameSlot++) {
      // Board hardware numbers slots in reverse: gameSlot s <-> boardIndex 4 - s
      const b = 4 - gameSlot;
      const rawCount = p[b];
      if ((rawCount & 0x80) !== 0) continue; // transient NFC read error; retry next poll
      const count = rawCount & 0x7f;
      const xor = (p[5 + b * 2] << 8) | p[6 + b * 2];
      const prev = this._lastSummary[gameSlot];

      if (count !== prev.count || xor !== prev.xor) {
        this._lastSummary[gameSlot] = { count, xor };
        if (count === 0) {
          this._slotStacks[gameSlot] = [];
          this._emit('slot', { slot: gameSlot, ctis: [], topCti: 0 });
        } else {
          const mask = 1 << b;
          const readCmd = new Uint8Array([OP_READ_CTIS, mask, 0, 0, 0, 0, 0, 0]);
          const rf = await this._sendRequest(readCmd, 1100);
          if (rf && rf.payload.length >= 2) {
            const ctis = [];
            for (let i = 0; i + 1 < rf.payload.length; i += 2) {
              const cti = (rf.payload[i] << 8) | rf.payload[i + 1];
              if (cti > 0) ctis.push(cti);
            }
            this._slotStacks[gameSlot] = ctis;
            this._emit('slot', { slot: gameSlot, ctis, topCti: ctis[ctis.length - 1] || 0 });
          }
        }
      }
    }
  }

  // Called by app.js whenever cards/mute/dimmer change; accepts either [hex0..hex4] or [{c1, c2}..]!
  setSlotLeds(slotColors) {
    const blue = [null, null, null, null, null];
    const red = [null, null, null, null, null];
    for (let s = 0; s < 5; s++) {
      const item = slotColors?.[s];
      if (!item) continue;
      if (typeof item === 'string') {
        blue[s] = item;
        red[s] = item;
      } else {
        blue[s] = item.c1 || item.glow || null;
        red[s] = item.c2 || item.c1 || item.glow || null;
      }
    }
    this._slotColors = blue;
    this._slotColorsRed = red;
    this._ledsDirty = true;
    this._lastLedBrtAt = 0; // force immediate refresh on next pump
    if (this.connected) this._pumpLeds().catch(() => {});
  }

  // Streams IMD_LED (on change) + LED_BRT_SEQ continuously every ~650ms (hardware frame duration ~0.8s!)
  async _pumpLeds() {
    if (!this.connected || !this.chars.imdLed || !this.chars.ledBrtSeq) return;
    const anyLit = this._slotColors.some(Boolean) && this.dimmer > 0.01;
    const now = performance.now();

    if (this._ledsDirty) {
      this._ledsDirty = false;
      const imd = encodeImdLeds(this._slotColors, this._slotColorsRed);
      await this._enqueue(async () => {
        if (!this.connected) return;
        try { await this._write(this.chars.imdLed, imd); } catch { }
      });
    }

    // Must keep sending LED_BRT_SEQ every ~650ms while any slot is lit, otherwise hardware turns LEDs off!
    if (anyLit && (now - this._lastLedBrtAt >= 620)) {
      this._lastLedBrtAt = now;
      this._ledsWereLit = true;
      const vus = typeof this.vuProvider === 'function' ? this.vuProvider() : null;
      const brt = new Uint8Array(20);
      for (let s = 0; s < 5; s++) {
        if (!this._slotColors[s]) continue;
        const lv = vus ? Math.max(0, Math.min(1, vus[s] || 0)) : 0.85;
        // Gentle reactive glow between 45% and 100% scaled by user dimmer
        const base = (0.45 + lv * 0.55) * this.dimmer;
        for (let step = 0; step < 8; step++) {
          const wave = Math.max(0.25, Math.min(1, base + Math.sin((step / 8) * Math.PI * 2) * 0.12 * lv));
          const nib = Math.max(1, Math.min(15, Math.round(wave * 15)));
          const bi = s * 4 + (step >> 1);
          brt[bi] |= (step % 2 === 0) ? (nib << 4) : nib;
        }
      }
      await this._enqueue(async () => {
        if (!this.connected) return;
        try { await this._write(this.chars.ledBrtSeq, brt); } catch { }
      });
    } else if (!anyLit && this._ledsWereLit) {
      this._ledsWereLit = false;
      this._lastLedBrtAt = now;
      await this._enqueue(async () => {
        if (!this.connected) return;
        try { await this._write(this.chars.ledBrtSeq, new Uint8Array(20)); } catch { }
      });
    }
  }

  _emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }
}
