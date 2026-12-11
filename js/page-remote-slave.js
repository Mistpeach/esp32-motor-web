import { Device } from './device.js';
import { ConnectionUI } from './connui.js';
import { RelayClient } from './relay.js';
import { Wave } from './wave.js';
import { $, toast, clamp } from './util.js';

export class RemoteSlavePage {
  constructor() {
    this.device = new Device();
    this.rc = null;
    this.room = '';
    this.masterJoined = false;
    this.estop = false;
    this.paused = false;
    this.lastRx = 0;
    this.lastStatus = 0;
    this.wave = null;
    this.intensity = 0;
    this.playing = false;
    this.cycles = 0;
    this.waveStart = 0;
    this.waveTimer = null;
    this.timers = [];

    this.el = {
      relayUrl: $('#relayUrl'), btnCreate: $('#btnCreate'), btnLeave: $('#btnLeave'),
      room: $('#roomCode'), btnCopy: $('#btnCopy'),
      relayBadge: $('#relayBadge'), localStatus: $('#localStatus'),
      localMax: $('#localMax'), masterStatus: $('#masterStatus'),
      estopBox: $('#slaveEstop'), btnStop: $('#btnStop'), btnClear: $('#btnClear'),
      btnBle: $('#btnBle'), bleLabel: $('#bleLabel'), log: $('#remoteLog'),
      waveName: $('#remoteWaveName'), waveState: $('#remoteWaveState'), intensity: $('#remoteIntensity')
    };

    this.bind();
    this.device.onUpdate = this.updateLocal.bind(this);
    this.device.onLog = this.log.bind(this);
    this.conn = new ConnectionUI(this.device, { button: this.el.btnBle, badge: this.el.bleLabel });
    this.updateLocal();
    this.log('远程被控：先连接本地设备，再创建房间。');
  }

  bind() {
    var self = this;
    this.el.btnCreate.addEventListener('click', function () { self.createRoom(); });
    this.el.btnLeave.addEventListener('click', function () { self.leave(true); });
    this.el.btnCopy.addEventListener('click', function () { self.copyRoom(); });
    this.el.btnStop.addEventListener('click', function () { self.stopWave(true); });
    this.el.btnClear.addEventListener('click', function () { self.clearEstop(); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && self.room) {
        self.paused = true;
        self.stopWave(true);
        self.log('页面进入后台，已停止本地设备。', 'warn');
      } else if (document.visibilityState === 'visible') {
        self.paused = false;
      }
    });
    window.addEventListener('pagehide', function () {
      self.device.stop();
      if (self.rc && self.room) self.rc.sendPayload({ t: 'bye', reason: 'slave-pagehide' });
      if (self.rc) self.rc.close();
    });
  }

  safeMax() {
    return Math.max(1, Math.round(this.device.caps.max));
  }

  log(msg, kind) {
    if (!this.el.log) return;
    var d = document.createElement('div');
    if (kind === 'warn') d.className = 'logWarn';
    else if (kind === 'err') d.className = 'logErr';
    d.textContent = msg;
    this.el.log.appendChild(d);
    while (this.el.log.childNodes.length > 120) this.el.log.removeChild(this.el.log.firstChild);
    this.el.log.scrollTop = this.el.log.scrollHeight;
  }

  setBadge(el, text, cls) {
    el.textContent = text;
    el.className = 'badge ' + (cls || 'off');
  }

  updateLocal() {
    this.el.localStatus.textContent = this.device.connected ? '已连接' : '未连接';
    this.el.localMax.textContent = String(Math.round(this.device.caps.max));
    this.el.btnStop.disabled = !this.room;
    this.el.btnClear.disabled = !this.estop;
    this.el.estopBox.classList.toggle('hidden', !this.estop);
    if (!this.device.connected && this.playing) this.stopWave(false);
    this.sendStatus(true);
  }

  updateWaveUI() {
    this.el.waveName.textContent = this.wave ? this.wave.name : '未接收';
    this.el.waveState.textContent = this.estop ? '急停' : (this.playing ? (this.cycles > 0 ? '试听' : '循环中') : '停止');
    this.el.waveState.classList.toggle('on', !!this.playing);
    this.el.intensity.textContent = Math.round(this.intensity * 100) + '%';
  }

  async createRoom() {
    var relayUrl = (this.el.relayUrl.value || '').trim();
    if (!relayUrl) { toast('请填写中继服务器', 'error'); return; }
    this.el.btnCreate.disabled = true;
    this.setBadge(this.el.relayBadge, '连接中继…', 'busy');

    var self = this;
    this.rc = new RelayClient(relayUrl);
    this.rc.onOpen = function () {
      self.setBadge(self.el.relayBadge, '已连接中继', 'on');
      self.rc.createRoom();
    };
    this.rc.onCreated = function (m) {
      self.room = String(m.room || '');
      self.el.room.textContent = self.room;
      self.el.btnCopy.disabled = false;
      self.el.btnLeave.disabled = false;
      self.el.btnCreate.disabled = true;
      self.el.btnStop.disabled = false;
      self.setBadge(self.el.relayBadge, '房间 ' + self.room, 'on');
      self.log('房间已创建：' + self.room + '，等待主控加入。');
      self.startTimers();
      self.sendStatus(true);
    };
    this.rc.onPeer = function (m) {
      if (m.event === 'joined') {
        self.masterJoined = true;
        self.lastRx = Date.now();
        self.el.masterStatus.textContent = '已加入';
        self.log('主控已加入。');
        self.sendStatus(true);
      } else if (m.event === 'left') {
        self.masterJoined = false;
        self.el.masterStatus.textContent = '已离开';
        self.stopWave(true);
        self.log('主控已离开，已停止设备。', 'warn');
      }
    };
    this.rc.onPayload = function (p) { self.onPayload(p); };
    this.rc.onError = function (code) {
      self.log('中继错误：' + code, 'err');
      toast('中继错误：' + code, 'error');
      self.setBadge(self.el.relayBadge, '中继错误', 'off');
      self.el.btnCreate.disabled = false;
    };
    this.rc.onClose = function () {
      self.room = '';
      self.masterJoined = false;
      self.stopWave(false);
      self.stopTimers();
      self.setBadge(self.el.relayBadge, '中继已断开', 'off');
      self.el.btnCreate.disabled = false;
      self.el.btnLeave.disabled = true;
      self.el.btnStop.disabled = true;
      self.el.btnClear.disabled = true;
      self.el.masterStatus.textContent = '未加入';
      self.log('中继连接已断开，已停止设备。', 'warn');
    };

    try {
      await this.rc.connect();
    } catch (e) {
      this.el.btnCreate.disabled = false;
      this.setBadge(this.el.relayBadge, '中继连接失败', 'off');
      this.log('连接失败：' + (e.message || e), 'err');
      toast('连接失败：' + (e.message || e), 'error');
    }
  }

  startTimers() {
    var self = this;
    this.stopTimers();
    this.timers.push(setInterval(function () {
      if (!self.room) return;
      if (self.masterJoined && Date.now() - self.lastRx > 8000) {
        self.masterJoined = false;
        self.el.masterStatus.textContent = '超时';
        self.stopWave(false);
        self.log('主控心跳超时，已停止设备。', 'warn');
        self.sendStatus(true);
      }
      self.sendStatus(false);
    }, 1000));
  }

  stopTimers() {
    this.timers.forEach(function (t) { clearInterval(t); });
    this.timers = [];
  }

  onPayload(p) {
    if (!p || !p.t) return;
    this.lastRx = Date.now();
    if (p.t === 'wave') {
      if (!this.masterJoined || this.paused || !this.device.connected || this.estop) {
        this.sendStatus(true);
        return;
      }
      try {
        this.wave = new Wave(p.wave);
      } catch (e) {
        this.log('波形格式错误：' + (e.message || e), 'err');
        return;
      }
      this.intensity = clamp(Number(p.intensity) || 0, 0, 1);
      this.cycles = Math.max(0, Number(p.cycles) || 0);
      this.waveStart = performance.now();
      this.playing = !!p.playing;
      if (this.playing) this.startWave(); else this.stopWave(false);
      this.updateWaveUI();
      this.log('收到波形「' + this.wave.name + '」' + (this.playing ? (this.cycles ? '，试听 ' + this.cycles + ' 周期' : '，开始循环') : '，已停止'));
      this.sendStatus(true);
      return;
    }
    if (p.t === 'intensity') {
      this.intensity = clamp(Number(p.value) || 0, 0, 1);
      this.updateWaveUI();
      return;
    }
    if (p.t === 'rate') {
      if (!this.masterJoined || this.paused || !this.device.connected || this.estop) return;
      this.stopWave(false);
      var v = Math.max(0, Math.min(1, (Number(p.spm) || 0) / Math.max(1, this.device.caps.max)));
      this.device.sendIntensity(v);
      return;
    }
    if (p.t === 'ka' || p.t === 'hello') {
      if (p.t === 'hello') this.log('主控握手：v' + (p.v || '?'));
      return;
    }
    if (p.t === 'status-request') { this.sendStatus(true); return; }
    if (p.t === 'stop') {
      this.stopWave(true);
      this.log('主控要求停止。', 'warn');
      return;
    }
    if (p.t === 'estop') {
      this.stopWave(false);
      this.device.estop();
      this.estop = true;
      this.updateWaveUI();
      this.el.estopBox.classList.remove('hidden');
      this.el.btnClear.disabled = false;
      this.log('主控触发急停（已锁存）。', 'warn');
      this.sendStatus(true);
      return;
    }
    if (p.t === 'bye') {
      this.masterJoined = false;
      this.el.masterStatus.textContent = '已离开';
      this.stopWave(true);
      this.log('主控已离开，已停止设备。', 'warn');
      return;
    }
    if (p.t === 'clear-request') {
      this.log('主控请求解除急停；请在本页点“解除急停”。', 'warn');
    }
  }

  startWave() {
    var self = this;
    this.stopWaveTimer();
    if (!this.wave || !this.device.connected || this.estop) { this.playing = false; return; }
    this.playing = true;
    this.waveTimer = setInterval(function () { self.tickWave(); }, 50);
    this.tickWave();
  }

  stopWaveTimer() {
    if (this.waveTimer) { clearInterval(this.waveTimer); this.waveTimer = null; }
  }

  tickWave() {
    if (!this.playing || !this.wave || !this.device.connected || this.estop) {
      if (this.playing) this.stopWave(true);
      return;
    }
    var elapsed = (performance.now() - this.waveStart) / 1000;
    if (this.cycles > 0 && elapsed >= this.wave.duration * this.cycles) {
      this.playing = false;
      this.stopWaveTimer();
      this.device.stop();
      this.updateWaveUI();
      this.sendStatus(true);
      return;
    }
    var phase = elapsed % this.wave.duration;
    var sample = clamp(this.wave.sample(phase), 0, 1);
    var v = clamp(sample * this.intensity, 0, 1);
    this.device.sendIntensity(v);
  }

  stopWave(sendStatus) {
    this.stopWaveTimer();
    this.playing = false;
    this.device.stop();
    this.updateWaveUI();
    if (sendStatus) this.sendStatus(true);
  }

  sendStatus(force) {
    if (!this.rc || !this.rc.open || !this.room) return;
    var now = Date.now();
    if (!force && now - this.lastStatus < 900) return;
    this.lastStatus = now;
    this.rc.sendPayload({
      t: 'status',
      device: this.device.connected,
      maxSpm: Math.round(this.device.caps.max),
      deviceMax: Math.round(this.device.caps.max),
      estop: this.estop,
      playing: this.playing,
      wave: this.wave ? this.wave.name : '',
      intensity: this.intensity,
      at: now
    });
  }

  stop() {
    this.stopWave(true);
  }

  clearEstop() {
    this.device.clearEstop();
    this.estop = false;
    this.el.estopBox.classList.add('hidden');
    this.el.btnClear.disabled = true;
    if (this.rc && this.room) this.rc.sendPayload({ t: 'resume', reason: 'slave-unlock' });
    this.log('急停已由被控方解除。');
    this.sendStatus(true);
  }

  copyRoom() {
    if (!this.room) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(this.room).then(function () { toast('房号已复制', 'ok'); });
    } else {
      toast('房号：' + this.room);
    }
  }

  leave(notify) {
    if (notify && this.rc && this.room) this.rc.sendPayload({ t: 'bye', reason: 'slave-leave' });
    this.stopWave(false);
    this.stopTimers();
    if (this.rc) { this.rc.close(); this.rc = null; }
    this.room = '';
    this.masterJoined = false;
    this.el.room.textContent = '未创建';
    this.el.btnCopy.disabled = true;
    this.el.btnLeave.disabled = true;
    this.el.btnCreate.disabled = false;
    this.el.btnStop.disabled = true;
    this.el.btnClear.disabled = true;
    this.el.masterStatus.textContent = '未加入';
    this.updateWaveUI();
    this.setBadge(this.el.relayBadge, '中继未连接', 'off');
  }
}
