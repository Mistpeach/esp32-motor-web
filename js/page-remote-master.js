import { RelayClient } from './relay.js';
import { listWaves, loadWave, lastWaveId, setLastWaveId } from './library.js';
import { $, toast, clamp } from './util.js';

export class RemoteMasterPage {
  constructor() {
    this.rc = null;
    this.joined = false;
    this.remoteDevice = false;
    this.remoteMax = 0;
    this.estop = false;
    this.playing = false;
    this.cycles = 0;
    this.intensity = 0.8;
    this.wave = null;
    this.waveId = '';
    this.lastIntensitySend = 0;
    this.lastPing = 0;
    this.tryTimer = null;
    this.timers = [];

    this.el = {
      relayUrl: $('#relayUrl'), room: $('#roomCode'), btnJoin: $('#btnJoin'), btnLeave: $('#btnLeave'),
      badge: $('#relayBadge'), device: $('#remoteDevice'), max: $('#remoteMax'),
      latency: $('#latency'), estopBox: $('#remoteEstop'),
      select: $('#masterWave'), meta: $('#masterWaveMeta'),
      canvas: $('#masterPreview'), playState: $('#masterPlayState'),
      intensity: $('#masterIntensity'), intensityVal: $('#masterIntensityVal'),
      btnTry: $('#btnTry'), btnLoop: $('#btnLoop'), btnStop: $('#btnStop'), btnEstop: $('#btnEstop'),
      log: $('#remoteLog')
    };

    this.loadLibrary();
    this.bind();
    this.drawPreview();
    this.setControls(false);
    this.updatePlayState();
    this.log('远程主控：输入房号加入，选波形后用试听/循环下发。');
  }

  loadLibrary() {
    var arr = listWaves();
    var opts = arr.map(function (w) {
      return '<option value="' + w.id + '">' + w.name + '</option>';
    }).join('');
    this.el.select.innerHTML = opts;
    var id = lastWaveId();
    if (!arr.some(function (w) { return w.id === id; })) id = 'b:sine';
    this.el.select.value = id;
    this.loadWave(id);
  }

  loadWave(id) {
    try {
      this.wave = loadWave(id);
      this.waveId = id;
      this.el.select.value = id;
      setLastWaveId(id);
      this.el.meta.textContent = this.wave.duration + 's · ' + this.wave.points.length + ' 点';
      this.drawPreview();
    } catch (e) {
      toast('波形读取失败：' + (e.message || e), 'error');
    }
  }

  bind() {
    var self = this;
    this.el.btnJoin.addEventListener('click', function () { self.join(); });
    this.el.btnLeave.addEventListener('click', function () { self.leave(true); });
    this.el.room.addEventListener('keydown', function (e) { if (e.key === 'Enter') self.join(); });
    this.el.select.addEventListener('change', function () {
      self.loadWave(self.el.select.value);
      if (self.playing) self.sendWave();
    });
    this.el.intensity.addEventListener('input', function () {
      self.intensity = clamp(Number(self.el.intensity.value) / 100, 0, 1);
      self.el.intensityVal.textContent = Math.round(self.intensity * 100) + '%';
      if (self.playing) self.sendIntensity();
    });
    this.el.btnTry.addEventListener('click', function () { self.play(2); });
    this.el.btnLoop.addEventListener('click', function () { self.play(0); });
    this.el.btnStop.addEventListener('click', function () { self.stop(); });
    this.el.btnEstop.addEventListener('click', function () { self.estopSend(); });
    window.addEventListener('resize', function () { self.drawPreview(); });
    window.addEventListener('pagehide', function () { self.leave(false); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && self.playing) {
        self.send({ t: 'stop', reason: 'master-hidden' });
        self.playing = false;
        self.updatePlayState();
        self.log('页面进入后台，已发送停止。', 'warn');
      }
    });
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

  setBadge(text, cls) {
    this.el.badge.textContent = text;
    this.el.badge.className = 'badge ' + (cls || 'off');
  }

  updatePlayState() {
    var txt = '未播放';
    if (this.playing) txt = this.cycles > 0 ? ('试听 ' + this.cycles + ' 周期') : '循环中';
    else if (this.estop) txt = '急停锁定';
    this.el.playState.textContent = txt;
    this.el.playState.classList.toggle('on', !!this.playing);
    if (this.el.btnLoop) {
      this.el.btnLoop.textContent = (this.playing && this.cycles === 0) ? '正在循环' : '循环';
    }
  }

  setControls(ready) {
    var canPlay = this.joined && this.remoteDevice && !this.estop;
    this.el.btnTry.disabled = !canPlay;
    this.el.btnLoop.disabled = !canPlay;
    this.el.btnStop.disabled = !this.joined;
    this.el.btnEstop.disabled = !this.joined;
    this.el.btnLeave.disabled = !this.joined;
  }

  drawPreview() {
    var c = this.el.canvas;
    if (!c || !this.wave) return;
    var dpr = window.devicePixelRatio || 1;
    var w = c.clientWidth || 600;
    var h = c.clientHeight || 150;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    var ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0d1424';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1e2a40';
    ctx.lineWidth = 1;
    for (var i = 1; i < 4; i++) {
      var y = (h * i) / 4;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    var steps = Math.max(80, Math.round(w / 4));
    for (var j = 0; j <= steps; j++) {
      var t = (j / steps) * this.wave.duration;
      var v = clamp(this.wave.sample(t), 0, 1);
      var x = (j / steps) * w;
      var yy = h - 8 - v * (h - 16);
      if (j === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
    }
    ctx.stroke();
    ctx.fillStyle = '#667085';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('0s', 8, h - 6);
    ctx.fillText(this.wave.duration + 's', w - 30, h - 6);
  }

  async join() {
    var room = (this.el.room.value || '').trim();
    var relayUrl = (this.el.relayUrl.value || '').trim();
    if (!relayUrl) { toast('请填写中继服务器', 'error'); return; }
    if (!/^\d{8}$/.test(room)) { toast('房号必须是 8 位数字', 'error'); return; }
    this.el.btnJoin.disabled = true;
    this.setBadge('连接中继…', 'busy');

    var self = this;
    this.rc = new RelayClient(relayUrl);
    this.rc.onOpen = function () { self.rc.joinRoom(room); };
    this.rc.onJoined = function (m) {
      self.joined = true;
      self.setBadge('已加入房间 ' + m.room, 'on');
      self.setControls(false);
      self.log('已加入房间 ' + m.room + '，等待被控设备…');
      self.rc.sendPayload({ t: 'hello', v: 1, role: 'master' });
      self.startTimers();
    };
    this.rc.onPeer = function (m) {
      if (m.event === 'joined') self.log('被控方已加入。');
      else if (m.event === 'left') {
        self.log('被控方已离开。', 'warn');
        self.remoteDevice = false;
        self.remoteMax = 0;
        self.estop = false;
        self.playing = false;
        self.updatePlayState();
        self.updateRemoteUI();
      }
    };
    this.rc.onPayload = function (p) { self.onPayload(p); };
    this.rc.onError = function (code) {
      self.log('中继错误：' + code, 'err');
      toast('中继错误：' + code, 'error');
      self.setBadge('中继错误', 'off');
      self.el.btnJoin.disabled = false;
      self.setControls(false);
    };
    this.rc.onClose = function () {
      self.joined = false;
      self.stopTimers();
      self.setBadge('中继已断开', 'off');
      self.el.btnJoin.disabled = false;
      self.setControls(false);
      self.log('中继连接已断开。', 'warn');
    };
    this.rc.onPong = function () {
      if (self.lastPing) self.el.latency.textContent = Math.max(0, Date.now() - self.lastPing) + ' ms';
    };

    try {
      await this.rc.connect();
      this.setBadge('已连接中继', 'on');
    } catch (e) {
      this.setBadge('中继连接失败', 'off');
      this.el.btnJoin.disabled = false;
      this.log('连接失败：' + (e.message || e), 'err');
      toast('连接失败：' + (e.message || e), 'error');
    }
  }

  startTimers() {
    var self = this;
    this.stopTimers();
    this.timers.push(setInterval(function () {
      if (!self.rc || !self.rc.open) return;
      self.lastPing = Date.now();
      self.rc.ping();
    }, 2000));
    this.timers.push(setInterval(function () {
      if (self.joined) self.send({ t: 'ka' });
    }, 2000));
    this.timers.push(setInterval(function () {
      if (self.joined) self.send({ t: 'status-request' });
    }, 3000));
  }

  stopTimers() {
    this.timers.forEach(function (t) { clearInterval(t); });
    this.timers = [];
  }

  onPayload(p) {
    if (!p || !p.t) return;
    if (p.t === 'status') {
      this.remoteDevice = !!p.device;
      this.remoteMax = Math.max(0, Math.min(240, Number(p.maxSpm) || 0));
      this.estop = !!p.estop;
      this.el.max.textContent = String(this.remoteMax || '-');
      this.el.device.textContent = this.remoteDevice ? '已连接' : '未连接';
      this.el.estopBox.classList.toggle('hidden', !this.estop);
      if (this.estop && this.playing) {
        this.playing = false;
        this.updatePlayState();
      }
      this.setControls(this.remoteDevice);
      return;
    }
    if (p.t === 'resume') {
      this.estop = false;
      this.el.estopBox.classList.add('hidden');
      this.setControls(this.remoteDevice);
      this.log('对方已解除急停。');
      return;
    }
    if (p.t === 'error') this.log('被控错误：' + (p.message || p.code || ''), 'warn');
  }

  send(obj) {
    if (!this.rc || !this.rc.open) return false;
    return this.rc.sendPayload(obj);
  }

  play(cycles) {
    if (!this.joined || !this.remoteDevice || this.estop) { toast('对方设备未就绪', 'error'); return; }
    this.playing = true;
    this.cycles = cycles;
    this.sendWave();
    this.updatePlayState();
    if (this.tryTimer) clearTimeout(this.tryTimer);
    if (cycles > 0 && this.wave) {
      var self = this;
      this.tryTimer = setTimeout(function () {
        if (self.playing && self.cycles === cycles) {
          self.playing = false;
          self.updatePlayState();
        }
      }, cycles * this.wave.duration * 1000 + 300);
    }
  }

  sendWave() {
    if (!this.wave) return;
    this.send({
      t: 'wave', playing: true,
      wave: this.wave.toJSON(),
      intensity: this.intensity,
      cycles: this.cycles,
      at: Date.now()
    });
  }

  sendIntensity() {
    var now = Date.now();
    if (now - this.lastIntensitySend < 80) return;
    this.lastIntensitySend = now;
    this.send({ t: 'intensity', value: this.intensity });
  }

  stop() {
    if (this.joined) this.send({ t: 'stop', reason: 'master' });
    this.playing = false;
    if (this.tryTimer) { clearTimeout(this.tryTimer); this.tryTimer = null; }
    this.updatePlayState();
  }

  estopSend() {
    if (this.joined) this.send({ t: 'estop', reason: 'master' });
    this.playing = false;
    this.updatePlayState();
    this.log('已发送急停，等待对方解除。', 'warn');
  }

  updateRemoteUI() {
    this.el.max.textContent = this.remoteMax ? String(this.remoteMax) : '-';
    this.el.device.textContent = this.remoteDevice ? '已连接' : '未加入';
    this.el.estopBox.classList.toggle('hidden', !this.estop);
    this.setControls(this.remoteDevice);
  }

  leave(notify) {
    if (notify && this.joined) this.send({ t: 'bye', reason: 'master-leave' });
    this.joined = false;
    this.remoteDevice = false;
    this.remoteMax = 0;
    this.estop = false;
    this.playing = false;
    if (this.tryTimer) { clearTimeout(this.tryTimer); this.tryTimer = null; }
    this.stopTimers();
    if (this.rc) { this.rc.close(); this.rc = null; }
    this.setBadge('中继未连接', 'off');
    this.el.btnJoin.disabled = false;
    this.setControls(false);
    this.updatePlayState();
    this.updateRemoteUI();
  }
}
