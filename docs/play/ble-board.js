// Web Bluetooth driver for compatible 5-slot NFC mixing boards (Chrome Android / Desktop)
// Implements the GATT UUIDs & A3/A5/LED wire protocol.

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
    this._pollTimer = null;
    this._polling = false;
    this._busy = false;
    this._pendingResolve = null;
    this._fragPayload = [];
    this._fragOpcode = 0;
    this._fragStarted = false;
    // Last known summary per game slot 0..4
    this._lastSummary = Array.from({ length: 5 }, () => ({ count: 0, xor: 0 }));
    this._slotStacks = Array.from({ length: 5 }, () => []);
    this._lastBattRead = 0;
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && !!navigator.bluetooth;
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

    if (this.chars.ledTime) {
      try { await this._write(this.chars.ledTime, new Uint8Array([0x14])); } catch { }
    }

    this._emit('status', { connected: true, name: device.name || 'NFC Mixing Board', battery: this.battery, firmware: this.firmware });
    this._startPolling();
  }

  disconnect() {
    this._stopPolling();
    try { this.device?.gatt?.disconnect(); } catch { }
    this._handleDisconnect();
  }

  _handleDisconnect() {
    const was = this.connected;
    this._stopPolling();
    this.connected = false;
    this._busy = false;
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
      const v = await this.chars.battery.readValue();
      this.battery = v.getUint8(0);
      this._lastBattRead = Date.now();
      this._emit('battery', { battery: this.battery });
    } catch { }
    return this.battery;
  }

  _onButton(e) {
    const dv = e.target.value;
    if (!dv || dv.byteLength < 1) return;
    const b0 = dv.getUint8(0);
    // Board EQ button press is non-zero in byte 0 (release is 0x00)
    if (b0 !== 0) {
      this._emit('button', { code: b0 });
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
    if (!char) return;
    if (char.properties?.writeWithoutResponse && char.writeValueWithoutResponse) {
      await char.writeValueWithoutResponse(bytes);
    } else if (char.writeValueWithResponse) {
      await char.writeValueWithResponse(bytes);
    } else {
      await char.writeValue(bytes);
    }
  }

  async _sendRequest(cmd, timeoutMs = 900) {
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
    return waitFrame;
  }

  _startPolling() {
    this._stopPolling();
    this._polling = true;
    const tick = async () => {
      if (!this._polling || !this.connected) return;
      if (!this._busy) {
        this._busy = true;
        try {
          await this._pollOnce();
          if (Date.now() - this._lastBattRead > 30000) await this.readBattery();
        } catch { }
        this._busy = false;
      }
      if (this._polling && this.connected) {
        this._pollTimer = setTimeout(tick, 180);
      }
    };
    this._pollTimer = setTimeout(tick, 220);
  }

  _stopPolling() {
    this._polling = false;
    if (this._pollTimer) { clearTimeout(this._pollTimer); this._pollTimer = null; }
  }

  async _pollOnce() {
    // A3 poll: Tiny read size (4 << 5) | all 5 slots (0x1F)
    const pollCmd = new Uint8Array([OP_POLL, (4 << 5) | 0x1f, 0, 0, 0, 0, 0, 0]);
    const frame = await this._sendRequest(pollCmd, 800);
    if (!frame || frame.payload.length < 15) return;

    const p = frame.payload;
    for (let gameSlot = 0; gameSlot < 5; gameSlot++) {
      // Board hardware numbers slots in reverse: gameSlot s <-> boardIndex 4 - s
      const b = 4 - gameSlot;
      const rawCount = p[b];
      if ((rawCount & 0x80) !== 0) continue; // read error on this slot, wait for next poll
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

  // Update the physical NFC board LEDs to match the 5 active slots
  async setSlotLeds(slotHexColors) {
    if (!this.connected || !this.chars.imdLed || !this.chars.ledBrtSeq) return;
    const hexToRgb = (hex) => {
      if (!hex) return [0, 0, 0];
      const h = hex.replace('#', '');
      const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    };
    const q4 = (v) => Math.max(0, Math.min(15, Math.floor(v * 15)));
    const imd = new Uint8Array(20);
    const brt = new Uint8Array(20);
    const dimNib = Math.max(0, Math.min(15, Math.round(this.dimmer * 15)));
    const dimByte = (dimNib << 4) | dimNib;

    for (let s = 0; s < 5; s++) {
      const [r, g, b] = hexToRgb(slotHexColors[s]);
      const hi = 0x10 | q4(r);
      const lo = (q4(g) << 4) | q4(b);
      // Blue side (0..4) and Red side (5..9) both illuminated with slot color
      imd[s * 2] = hi;
      imd[s * 2 + 1] = lo;
      imd[(s + 5) * 2] = hi;
      imd[(s + 5) * 2 + 1] = lo;

      const on = !!slotHexColors[s];
      const val = on ? dimByte : 0x00;
      for (let k = 0; k < 4; k++) brt[s * 4 + k] = val;
    }

    try {
      await this._write(this.chars.imdLed, imd);
      await this._write(this.chars.ledBrtSeq, brt);
    } catch { }
  }

  _emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }
}
