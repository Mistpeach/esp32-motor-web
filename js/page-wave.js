import { Device } from './device.js';
import { Wave, preset } from './wave.js';
import { listWaves, loadWave, lastWaveId, setLastWaveId } from './library.js';
import { ConnectionUI } from './connui.js';
import { $, toast, clamp, nowMs } from './util.js';

export class WavePage {
  constructor() {
    this.device = new Device();
    this.wave = preset('sine');
    this.waveId = 'b:sine';
    this.intensity = 1.0;
    this.mode = 'idle';
    this.startAt = 0;
    this.timer = null;
    this.playT = 0;

    this.el = {
      btnBle: $('#btnBle'), bleLabel: $('#bleLabel'),
      btnLib: $('#btnLib'), libClose: $('#libClose'), sidebar: $('#sidebar'),
      backdrop: $('#drawerBackdrop'), libList: $('#libList'), libSearch: $('#libSearch'),
      libCount: $('#libCount'),
      btnPickWave: $('#btnPickWave'), waveName: $('#waveName'),
      intensity: $('#intensity'), intensityVal: $('#intensityVal'),
      btnTry: $('#btnTry'), btnLoop: $('#btnLoop'), btnStop: $('#btnStop'),
      scope: $('#scope'), waveSpm: $('#waveSpm'), waveMax: $('#waveMax'),
      waveDur: $('#waveDur'), waveMode: $('#waveMode'), wavePts: $('#wavePts'),
      waveState: $('#waveState')
    };
    this.bind();
    this.device.onUpdate = this.updateDevice.bind(this);
    this.device.onLog = function () {};
    this.conn = new ConnectionUI(this.device, { button: this.el.btnBle, badge: this.el.bleLabel });
    var id = lastWaveId();
    var w = id ? loadWave(id) : null;
    if (w) { this.wave = w; this.waveId = id; }
    this.setWave(this.wave);
    this.updateDevice();
  }

  bind() {
    var self = this;
    this.el.btnLib.addEventListener('click', function () { self.openLib(true); });
    this.el.btnPickWave.addEventListener('click', function () { self.openLib(true); });
    this.el.libClose.addEventListener('click', function () { self.openLib(false); });
    this.el.backdrop.addEventListener('click', function () { self.openLib(false); });
    this.el.libSearch.addEventListener('input', function () { self.renderLib(); });
    this.el.intensity.addEventListener('input', function () {
      self.intensity = clamp(Number(self.el.intensity.value) / 100, 0, 1.5);
      self.el.intensityVal.textContent = Math.round(self.intensity * 100) + '%';
    });
    this.el.btnTry.addEventListener('click', function () { self.start('try'); });
    this.el.btnLoop.addEventListener('click', function () { self.mode === 'loop' ? self.stop() : self.start('loop'); });
    this.el.btnStop.addEventListener('click', function () { self.stop(); });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') self.stop();
    });
    window.addEventListener('pagehide', function () { self.device.stop(); });
    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') self.openLib(false);
    });
    window.addEventListener('storage', function (e) {
      if (e.key === 'tcrate.waves.v1') self.renderLib();
    });
    window.addEventListener('resize', function () { self.draw(); });
  }

  updateDevice() {
    var b = this.el.bleLabel;
    if (this.device.connecting) { b.className = 'badge busy'; b.textContent = '连接中…'; }
    else if (this.device.connected) { b.className = 'badge on'; b.textContent = '已连接'; }
    else { b.className = 'badge off'; b.textContent = '未连接'; }
    this.el.waveMax.textContent = Math.round(this.device.caps.max);
    this.el.waveSpm.textContent = Math.round(this.device.lastSentSpm || 0);
  }

  setWave(w, id) {
    this.wave = w;
    if (id) this.waveId = id;
    this.wave.normalize();
    this.el.btnPickWave.textContent = this.wave.name || '选择波形…';
    this.el.btnPickWave.classList.remove('empty');
    this.el.waveName.textContent = this.wave.name;
    this.el.waveDur.textContent = this.wave.duration.toFixed(1) + 's';
    this.el.waveMode.textContent = this.wave.mode === 'hold' ? '阶梯' : '线性';
    this.el.wavePts.textContent = this.wave.points.length;
    this.draw();
  }

  openLib(open) {
    this.el.sidebar.classList.toggle('open', open);
    this.el.backdrop.classList.toggle('open', open);
    if (open) this.renderLib();
  }

  renderLib() {
    var q = (this.el.libSearch.value || '').trim().toLowerCase();
    var arr = listWaves().filter(function (x) { return !q || x.name.toLowerCase().indexOf(q) >= 0; });
    this.el.libCount.textContent = '(' + arr.length + ')';
    this.el.libList.innerHTML = '';
    var self = this;
    arr.forEach(function (x) {
      var d = document.createElement('div');
      d.className = 'libItem' + (x.id === self.waveId ? ' active' : '');
      d.innerHTML = '<div class="libName">' + x.name + '</div><div class="libMeta">' + x.duration.toFixed(1) + 's · ' + (x.mode === 'hold' ? '阶梯' : '线性') + ' · ' + x.points + ' 点</div>';
      var tag = document.createElement('span');
      tag.className = 'tag' + (x.builtin ? '' : ' user');
      tag.textContent = x.builtin ? '内置' : '我的';
      d.appendChild(tag);
      d.addEventListener('click', function () {
        var w = loadWave(x.id);
        if (!w) return;
        self.setWave(w, x.id);
        setLastWaveId(x.id);
        self.openLib(false);
      });
      self.el.libList.appendChild(d);
    });
  }

  start(mode) {
    if (!this.wave) return;
    this.mode = mode;
    this.startAt = nowMs();
    this.playT = 0;
    var self = this;
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(function () { self.tick(); }, 50);
    this.el.btnLoop.textContent = mode === 'loop' ? '⏸ 暂停' : '🔁 循环';
    this.el.waveState.textContent = mode === 'loop' ? '循环中' : '试听 2 个周期';
    this.tick();
  }

  stop() {
    this.mode = 'idle';
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    this.device.stop();
    this.el.waveSpm.textContent = '0';
    this.el.btnLoop.textContent = '🔁 循环';
    this.el.waveState.textContent = '已停止';
    this.draw();
  }

  tick() {
    if (this.mode === 'idle') return;
    var dur = this.wave.duration;
    var t = ((nowMs() - this.startAt) / 1000);
    if (this.mode === 'try' && t >= dur * 2) { this.stop(); return; }
    this.playT = dur > 0 ? (t % dur) : 0;
    var x = clamp(this.wave.sample(this.playT) * this.intensity, 0, 1);
    var spm = x * this.device.caps.max;
    this.device.sendIntensity(x);
    this.el.waveSpm.textContent = Math.round(spm);
    this.draw();
  }

  draw() {
    var c = this.el.scope;
    if (!c) return;
    var dpr = window.devicePixelRatio || 1;
    var rect = c.getBoundingClientRect();
    var w = Math.max(300, Math.floor(rect.width * dpr));
    var h = Math.max(180, Math.floor(rect.height * dpr));
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    var ctx = c.getContext('2d');
    var m = 40 * dpr;
    var iw = w - 2 * m;
    var ih = h - 2 * m;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#101828';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1b2a4a';
    ctx.lineWidth = 1;
    var i;
    for (i = 0; i <= 10; i++) {
      var gx = m + i / 10 * iw;
      ctx.beginPath(); ctx.moveTo(gx, m); ctx.lineTo(gx, h - m); ctx.stroke();
    }
    for (i = 0; i <= 4; i++) {
      var gy = m + i / 4 * ih;
      ctx.beginPath(); ctx.moveTo(m, gy); ctx.lineTo(w - m, gy); ctx.stroke();
    }
    ctx.fillStyle = '#888';
    ctx.font = Math.round(11 * dpr) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (i = 0; i <= 4; i++) {
      ctx.fillText((this.wave.duration * i / 4).toFixed(1) + 's', m + i / 4 * iw, h - m + 6 * dpr);
    }
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText(Math.round(this.device.caps.max) + '', m - 8 * dpr, m);
    ctx.fillText('0', m - 8 * dpr, h - m);

    ctx.beginPath();
    var steps = Math.max(120, Math.round(iw / dpr));
    for (i = 0; i <= steps; i++) {
      var t = this.wave.duration * i / steps;
      var v = clamp(this.wave.sample(t) * this.intensity, 0, 1);
      var px = m + i / steps * iw;
      var py = h - m - v * ih;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#4fd1c5';
    ctx.lineWidth = Math.max(2, 2 * dpr);
    ctx.stroke();
    ctx.lineTo(w - m, h - m);
    ctx.lineTo(m, h - m);
    ctx.closePath();
    ctx.fillStyle = 'rgba(79,209,197,.08)';
    ctx.fill();

    if (this.mode !== 'idle') {
      var ph = m + (this.playT / this.wave.duration) * iw;
      ctx.beginPath(); ctx.moveTo(ph, m); ctx.lineTo(ph, h - m);
      ctx.strokeStyle = 'rgba(251,191,36,.8)';
      ctx.lineWidth = Math.max(1, 1.5 * dpr);
      ctx.stroke();
    }
    ctx.strokeStyle = '#0f3460';
    ctx.strokeRect(m, m, iw, ih);
  }
}
