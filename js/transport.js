import { UUIDS } from './config.js';

export class LineBuffer {
  constructor() {
    this.buf = '';
  }

  push(text) {
    this.buf += String(text || '');
    var out = [];
    var idx;
    while ((idx = this.buf.indexOf('\n')) >= 0) {
      var line = this.buf.slice(0, idx).replace(/\r/g, '').trim();
      this.buf = this.buf.slice(idx + 1);
      if (line) out.push(line);
    }
    if (this.buf.length > 4096) this.buf = this.buf.slice(-1024);
    return out;
  }
}

export class Transport {
  constructor() {
    this.onLine = null;
    this.onState = null;
    this.name = 'none';
  }

  emitLine(line) {
    if (this.onLine) this.onLine(line);
  }

  emitState(state, detail) {
    if (this.onState) this.onState(state, detail || '');
  }

  async connect() { throw new Error('not implemented'); }
  disconnect() {}
  send() {}
  async readCaps() { return null; }
}

export class BleTransport extends Transport {
  constructor() {
    super();
    this.name = 'BLE';
    this.device = null;
    this.rx = null;
    this.tx = null;
    this.capsChar = null;
    this.buf = new LineBuffer();
    this.queue = Promise.resolve();
  }

  async connect() {
    if (!navigator.bluetooth) {
      throw new Error('此浏览器不支持 Web Bluetooth（请用 Chrome/Edge 桌面版或 Android Chrome）');
    }
    this.emitState('connecting', '正在选择设备…');
    this.device = await navigator.bluetooth.requestDevice({
      filters: [
        { namePrefix: 'TC-Rate' },
        { namePrefix: 'LVS-' }
      ],
      optionalServices: [UUIDS.customService]
    });

    var self = this;
    this.device.addEventListener('gattserverdisconnected', function () {
      self.emitState('disconnected', 'BLE 已断开');
    });

    this.emitState('connecting', '正在连接 GATT…');
    var server = await this.device.gatt.connect();
    var service = await server.getPrimaryService(UUIDS.customService);
    this.rx = await service.getCharacteristic(UUIDS.rx);
    this.tx = await service.getCharacteristic(UUIDS.tx);
    this.capsChar = await service.getCharacteristic(UUIDS.caps);

    await this.tx.startNotifications();
    this.tx.addEventListener('characteristicvaluechanged', function (e) {
      var value = e.target.value;
      var text = new TextDecoder().decode(value);
      var lines = self.buf.push(text);
      for (var i = 0; i < lines.length; i++) self.emitLine(lines[i]);
    });

    var name = this.device.name || 'BLE';
    this.emitState('connected', name);
  }

  send(line) {
    var self = this;
    this.queue = this.queue.catch(function () {}).then(function () {
      return self._write(String(line) + '\n');
    });
    return this.queue;
  }

  async _write(text) {
    if (!this.rx) throw new Error('BLE 未连接');
    var data = new TextEncoder().encode(text);
    // Keep each ATT write <= 20 bytes. The firmware keeps a line buffer across
    // writes, so long commands (e.g. WiFi config) are reassembled correctly.
    var chunk = 20;
    for (var i = 0; i < data.length; i += chunk) {
      var part = data.slice(i, i + chunk);
      if (this.rx.writeValueWithoutResponse) {
        await this.rx.writeValueWithoutResponse(part);
      } else {
        await this.rx.writeValue(part);
      }
      if (i + chunk < data.length) {
        await new Promise(function (r) { setTimeout(r, 4); });
      }
    }
  }

  async readCaps() {
    if (!this.capsChar) return null;
    var value = await this.capsChar.readValue();
    return new TextDecoder().decode(value).trim();
  }

  disconnect() {
    try {
      if (this.device && this.device.gatt && this.device.gatt.connected) {
        this.device.gatt.disconnect();
      }
    } catch (e) { /* ignore */ }
    this.rx = null;
    this.tx = null;
    this.capsChar = null;
    this.device = null;
    this.emitState('disconnected', '已断开');
  }
}

export class WsTransport extends Transport {
  constructor() {
    super();
    this.name = 'WiFi';
    this.ws = null;
    this.buf = new LineBuffer();
  }

  async connect(url) {
    var u = String(url || '').trim();
    if (!u) throw new Error('请填写 WebSocket 地址');
    if (!/^wss?:\/\//i.test(u)) u = 'ws://' + u;
    if (!/\/$/.test(u)) u += '/';

    this.emitState('connecting', '正在连接 ' + u);
    var self = this;
    await new Promise(function (resolve, reject) {
      var ws = new WebSocket(u);
      self.ws = ws;
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        try { ws.close(); } catch (e) { /* ignore */ }
        reject(new Error('连接超时'));
      }, 8000);

      ws.onopen = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        self.emitState('connected', u);
        resolve();
      };
      ws.onerror = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error('WebSocket 连接失败'));
      };
      ws.onclose = function () {
        self.emitState('disconnected', 'WiFi 已断开');
      };
      ws.onmessage = function (ev) {
        var lines = self.buf.push(ev.data);
        for (var i = 0; i < lines.length; i++) self.emitLine(lines[i]);
      };
    });
  }

  send(line) {
    if (!this.ws || this.ws.readyState !== 1) throw new Error('WiFi 未连接');
    this.ws.send(String(line));
  }

  disconnect() {
    try { if (this.ws) this.ws.close(); } catch (e) { /* ignore */ }
    this.ws = null;
    this.emitState('disconnected', '已断开');
  }
}

export class SerialTransport extends Transport {
  constructor() {
    super();
    this.name = 'USB';
    this.port = null;
    this.writer = null;
    this.reader = null;
    this.closed = false;
    this.buf = new LineBuffer();
  }

  async connect() {
    if (!navigator.serial) {
      throw new Error('此浏览器不支持 Web Serial（请用桌面版 Chrome/Edge）');
    }
    this.emitState('connecting', '正在选择串口…');
    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate: 115200 });
    this.writer = this.port.writable.getWriter();
    this.closed = false;
    this.emitState('connected', 'USB CDC');
    this.readLoop();
  }

  async readLoop() {
    var self = this;
    var decoder = new TextDecoder();
    try {
      while (!this.closed && this.port && this.port.readable) {
        this.reader = this.port.readable.getReader();
        try {
          while (true) {
            var res = await this.reader.read();
            if (res.done) break;
            var text = decoder.decode(res.value, { stream: true });
            var lines = self.buf.push(text);
            for (var i = 0; i < lines.length; i++) self.emitLine(lines[i]);
          }
        } finally {
          try { this.reader.releaseLock(); } catch (e) { /* ignore */ }
          this.reader = null;
        }
      }
    } catch (e) {
      if (!this.closed) this.emitState('disconnected', 'USB 读取失败：' + (e.message || e));
    }
  }

  async send(line) {
    if (!this.writer) throw new Error('USB 未连接');
    await this.writer.write(new TextEncoder().encode(String(line) + '\n'));
  }

  async disconnect() {
    this.closed = true;
    try { if (this.reader) await this.reader.cancel(); } catch (e) { /* ignore */ }
    try { if (this.writer) await this.writer.close(); } catch (e) { /* ignore */ }
    try { if (this.port) await this.port.close(); } catch (e) { /* ignore */ }
    this.port = null;
    this.writer = null;
    this.reader = null;
    this.emitState('disconnected', '已断开');
  }
}

export function createTransport(kind) {
  if (kind === 'ble') return new BleTransport();
  if (kind === 'wifi') return new WsTransport();
  if (kind === 'serial') return new SerialTransport();
  throw new Error('未知连接类型：' + kind);
}
