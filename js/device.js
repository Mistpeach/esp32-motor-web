import { DEFAULTS } from './config.js';
import { createTransport } from './transport.js';
import {
  rateCmd, intensityCmd, stopCmd, haltCmd, pingCmd, capsCmd, estopCmd, clearEstopCmd, statusCmd,
  parseLine, parseCapsText
} from './protocol.js';
import { clamp } from './util.js';

export class Device {
  constructor() {
    this.transport = null;
    this.kind = '';
    this.connected = false;
    this.connecting = false;
    this.caps = {
      max: DEFAULTS.maxSpm,
      min: DEFAULTS.minSpm,
      ramp: DEFAULTS.rampMs,
      fw: '?',
      profile: ''
    };
    this.lastSentSpm = 0;
    this.lastSentIntensity = -1;
    this.estopLatched = false;
    this.currentSpm = 0;
    this.targetSpm = 0;
    this.lastPongMs = 0;
    this.onUpdate = null;
    this.onLog = null;
    this.onConfig = null;
    this.configPending = false;
    this.heartbeat = null;
    this.label = '';
  }

  log(msg, kind) {
    if (this.onLog) this.onLog(msg, kind || 'info');
  }

  emit() {
    if (this.onUpdate) this.onUpdate(this);
  }

  async connect(kind, opts) {
    if (this.connecting) return;
    this.lastConnectOpt = opts;
    this.connecting = true;
    this.emit();

    try {
      await this.disconnect(true);

      var t = createTransport(kind);
      this.transport = t;
      this.kind = kind;
      this.label = kind === 'ble' ? 'BLE' : (kind === 'wifi' ? 'WiFi' : 'USB');

      var self = this;
      t.onState = function (state, detail) {
        if (state === 'connected') {
          self.connected = true;
          self.connecting = false;
          self.lastPongMs = Date.now();
          self.lastSentSpm = 0;
          self.configPending = false;
          self.lastSentIntensity = -1;
          self.estopLatched = false;
          try {
            localStorage.setItem('tcrate.lastConn', kind);
            if (kind === 'wifi' && opts) localStorage.setItem('tcrate.wsUrl', opts);
          } catch (e) { /* file:// or private mode */ }
          self.log(self.label + ' 已连接：' + detail, 'ok');
          self.startHeartbeat();
          self.bootstrapCaps();
          self.emit();
        } else if (state === 'disconnected') {
          var was = self.connected;
          self.connected = false;
          self.connecting = false;
          self.stopHeartbeat();
          self.log(self.label + ' 断开' + (detail ? '：' + detail : ''), 'warn');
          if (was) self.emit();
        } else if (state === 'connecting') {
          self.log(self.label + '：' + detail, 'info');
        }
      };

      t.onLine = function (line) {
        self.handleLine(line);
      };

      await t.connect(opts);
    } catch (e) {
      this.connected = false;
      this.connecting = false;
      this.stopHeartbeat();
      this.log('连接失败：' + (e && e.message ? e.message : e), 'error');
      try { if (this.transport) this.transport.disconnect(); } catch (err) { /* ignore */ }
      this.transport = null;
      this.emit();
      throw e;
    } finally {
      this.connecting = false;
      this.emit();
    }
  }

  async bootstrapCaps() {
    if (!this.transport) return;
    try {
      if (this.kind === 'ble' && this.transport.readCaps) {
        var text = await this.transport.readCaps();
        if (text) this.applyCapsText(text);
      } else {
        this.send(capsCmd());
      }
      this.send(pingCmd());
    } catch (e) {
      this.log('读取能力失败：' + (e.message || e), 'warn');
    }
  }

  applyCapsText(text) {
    var p = parseCapsText(text);
    if (p && p.type === 'caps') {
      this.caps.max = p.max > 0 ? p.max : this.caps.max;
      this.caps.min = p.min >= 0 ? p.min : this.caps.min;
      this.caps.ramp = p.ramp >= 0 ? p.ramp : this.caps.ramp;
      this.caps.fw = p.fw || this.caps.fw;
      this.caps.profile = p.profile || this.caps.profile;
      this.emit();
    }
  }

  handleLine(line) {
    var p = parseLine(line);
    this.log('← ' + line, 'rx');

    if (p.type === 'caps') {
      this.caps.max = p.max > 0 ? p.max : this.caps.max;
      this.caps.min = p.min >= 0 ? p.min : this.caps.min;
      this.caps.ramp = p.ramp >= 0 ? p.ramp : this.caps.ramp;
      this.caps.fw = p.fw || this.caps.fw;
      this.caps.profile = p.profile || this.caps.profile;
      this.emit();
    } else if (p.type === 'pong') {
      this.lastPongMs = Date.now();
    } else if (/^OK\s+CFG/i.test(line)) {
      this.configPending = false;
      if (this.onConfig) this.onConfig(line);
      this.emit();
    } else if (p.type === 'status') {
      var f = String(p.text || '').split(',');
      this.currentSpm = parseFloat(f[1]) || 0;
      this.targetSpm = parseFloat(f[2]) || 0;
      this.estopLatched = f[5] === '1';
      this.emit();
    } else if (p.type === 'limit') {
      this.log('设备限幅到 ' + p.spm + ' SPM', 'warn');
    } else if (p.type === 'error') {
      this.log('设备错误码 ' + p.code, 'error');
    } else if (p.type === 'busy') {
      this.log('设备忙：已有其他连接占用', 'warn');
    }
  }

  startHeartbeat() {
    var self = this;
    this.stopHeartbeat();
    this.heartbeat = setInterval(function () {
      if (!self.connected) return;
      try { self.send(pingCmd()); } catch (e) { /* ignore */ }
      if (self.lastPongMs && Date.now() - self.lastPongMs > 4000) {
        self.log('心跳超时（4s）', 'warn');
      }
    }, 1000);
  }

  stopHeartbeat() {
    if (this.heartbeat) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
  }

  send(line) {
    if (!this.transport || !this.connected) throw new Error('设备未连接');
    var ret = this.transport.send(line);
    if (ret && typeof ret.catch === 'function') {
      ret.catch(function (e) {
        // Keep the UI alive; the next tick will retry.
        console.warn('send failed', e);
      });
    }
    return ret;
  }

  sendIntensity(x) {
    if (!this.connected) return false;
    var v = clamp(Number(x) || 0, 0, 1);
    var n = Math.round(v * 1000);
    if (n === this.lastSentIntensity) return true;
    this.lastSentIntensity = n;
    this.lastSentSpm = (n / 1000) * this.caps.max;
    try { this.send(intensityCmd(n / 1000)); return true; } catch (e) { return false; }
  }

  sendConfig(cfg) {
    if (!this.connected) return false;
    var c = cfg || {};
    var maxSpm = clamp(Number(c.maxSpm) || 180, 10, 300);
    var maxSafe = clamp(Number(c.maxSafe) || 0.8, 0.05, 1);
    var dead = clamp(Number(c.dead) || 0, 0, Math.max(0, maxSafe - 0.001));
    try {
      this.send('A' + Math.round(maxSpm));
      this.send('D' + Math.round(maxSafe * 1000));
      this.send('Z' + Math.round(dead * 1000));
      if (c.ssid) this.send('W' + b64utf8(c.ssid));
      if (c.pass) this.send('U' + b64utf8(c.pass));
      this.send('K');
      this.send(capsCmd());
      this.configPending = true;
      return true;
    } catch (e) {
      this.configPending = false;
      return false;
    }
  }

  requestStatus() {
    if (!this.connected) return;
    try { this.send(statusCmd()); } catch (e) { /* ignore */ }
  }

  sendRate(spm, rampMs) {
    if (!this.connected) return false;
    var v = clamp(Number(spm) || 0, 0, this.caps.max);
    if (v > 0 && v < this.caps.min) v = 0;
    v = Math.round(v * 10) / 10;
    // Avoid flooding BLE at 20 Hz with unchanged values. The host heartbeat
    // keeps the device alive; a real change is sent immediately.
    if (Math.abs(v - this.lastSentSpm) < 0.5) return true;
    this.lastSentSpm = v;
    try {
      this.send(rateCmd(v, typeof rampMs === 'number' ? rampMs : undefined));
      return true;
    } catch (e) {
      return false;
    }
  }

  stop() {
    this.lastSentSpm = 0;
    this.lastSentIntensity = -1;
    this.currentSpm = 0;
    this.targetSpm = 0;
    if (!this.connected) return;
    try { this.send(stopCmd()); } catch (e) { /* ignore */ }
  }

  halt() {
    this.lastSentSpm = 0;
    this.lastSentIntensity = -1;
    this.currentSpm = 0;
    this.targetSpm = 0;
    if (!this.connected) return;
    try { this.send(haltCmd()); } catch (e) { /* ignore */ }
  }

  estop() {
    this.lastSentSpm = 0;
    this.lastSentIntensity = -1;
    this.estopLatched = true;
    this.currentSpm = 0;
    this.targetSpm = 0;
    if (!this.connected) return;
    try { this.send(estopCmd()); } catch (e) { /* ignore */ }
  }

  clearEstop() {
    this.estopLatched = false;
    if (!this.connected) return;
    try { this.send(clearEstopCmd()); } catch (e) { /* ignore */ }
  }

  async disconnect(silent) {
    this.stopHeartbeat();
    var t = this.transport;
    this.transport = null;
    this.connected = false;
    this.connecting = false;
    if (t) {
      try { await t.disconnect(); } catch (e) { /* ignore */ }
    }
    if (!silent) this.emit();
  }
}


function b64utf8(str) {
  var bytes = new TextEncoder().encode(String(str));
  var bin = '';
  for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
