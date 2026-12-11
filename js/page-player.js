import { Device } from './device.js';
import { parseScriptText, buildEnvelope, sampleEnvelope } from './rate.js';
import { ConnectionUI } from './connui.js';
import { $, toast, fmtTime, clamp, nowMs } from './util.js';

const MEDIA_EXT = ['.mp4', '.mkv', '.webm', '.mov', '.avi', '.m4v', '.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac'];
const SCRIPT_EXT = ['.funscript', '.csv', '.json'];

function baseName(name) {
  var dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}
function extName(name) {
  var dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

export class PlayerPage {
  constructor() {
    this.device = new Device();
    this.playlist = [];
    this.current = -1;
    this.script = null;
    this.env = null;
    this.mediaUrl = null;
    this.playing = false;
    this.raf = null;
    this.lastSend = 0;
    this.offsetMs = 0;
    this.currentIdx = -1;

    this.el = {
      media: $('#player'), placeholder: $('#placeholder'),
      btnBle: $('#btnBle'), bleLabel: $('#bleLabel'),
      btnFolder: $('#btnFolder'), folderLabel: $('#folderLabel'),
      btnDrawer: $('#btnDrawer'), drawerClose: $('#drawerClose'),
      sidebar: $('#sidebar'), backdrop: $('#drawerBackdrop'),
      playlist: $('#playlist'), plCount: $('#plCount'),
      btnPlay: $('#btnPlay'), btnStop: $('#btnStop'),
      waveCanvas: $('#waveCanvas'), wavePos: $('#wavePos'),
      timeText: $('#timeText'), actionText: $('#actionText'),
      offset: $('#offset'), offsetVal: $('#offsetVal'),
      playerSpm: $('#playerSpm')
    };
    this.bind();
    this.device.onUpdate = this.updateDevice.bind(this);
    this.device.onLog = function () {};
    this.conn = new ConnectionUI(this.device, { button: this.el.btnBle, badge: this.el.bleLabel });
    this.updateDevice();
  }

  bind() {
    var self = this;
    this.el.btnFolder.addEventListener('click', function () { self.openFolder(); });
    this.el.btnDrawer.addEventListener('click', function () { self.openDrawer(true); });
    this.el.drawerClose.addEventListener('click', function () { self.openDrawer(false); });
    this.el.backdrop.addEventListener('click', function () { self.openDrawer(false); });
    this.el.btnPlay.addEventListener('click', function () { self.playing ? self.pause() : self.play(); });
    this.el.btnStop.addEventListener('click', function () { self.stop(); });
    this.el.offset.addEventListener('input', function () {
      self.offsetMs = Number(self.el.offset.value) || 0;
      self.el.offsetVal.textContent = self.offsetMs + ' ms';
    });

    this.el.media.addEventListener('play', function () {
      if (!self.playing) { self.playing = true; self.startLoop(); self.updatePlayBtn(); }
    });
    this.el.media.addEventListener('pause', function () {
      if (self.playing) self.pause();
    });
    this.el.media.addEventListener('ended', function () { self.onEnded(); });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && self.playing) self.pause();
    });
    window.addEventListener('pagehide', function () { self.device.stop(); });
    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') self.openDrawer(false);
    });
  }

  updateDevice() {
    var b = this.el.bleLabel;
    if (this.device.connecting) { b.className = 'badge busy'; b.textContent = '连接中…'; }
    else if (this.device.connected) { b.className = 'badge on'; b.textContent = '已连接'; }
    else { b.className = 'badge off'; b.textContent = '未连接'; }
    if (this.env && this.script) this.rebuild();
    this.el.playerSpm.textContent = 'SPM ' + Math.round(this.device.lastSentSpm || 0);
  }

  openDrawer(open) {
    this.el.sidebar.classList.toggle('open', open);
    this.el.backdrop.classList.toggle('open', open);
    this.el.sidebar.setAttribute('aria-hidden', open ? 'false' : 'true');
  }

  async openFolder() {
    try {
      if (window.showDirectoryPicker) {
        var dir = await window.showDirectoryPicker({ mode: 'read' });
        await this.loadFromDirectory(dir);
      } else {
        await this.loadFromInput();
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      toast('打开文件夹失败：' + (e.message || e), 'error');
    }
  }

  async loadFromDirectory(dir) {
    var map = {};
    var it = dir.entries();
    while (true) {
      var r = await it.next();
      if (r.done) break;
      var name = r.value[0];
      var handle = r.value[1];
      if (handle.kind !== 'file') continue;
      var base = baseName(name);
      if (!map[base]) map[base] = {};
      var ext = extName(name);
      if (MEDIA_EXT.indexOf(ext) >= 0 && !map[base].media) map[base].media = { name: name, getFile: handle.getFile.bind(handle) };
      else if (SCRIPT_EXT.indexOf(ext) >= 0) {
        if (!map[base].script || ext === '.funscript') map[base].script = { name: name, getFile: handle.getFile.bind(handle) };
      }
    }
    this.buildPlaylist(map, dir.name);
  }

  async loadFromInput() {
    var input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.webkitdirectory = true;
    input.style.display = 'none';
    document.body.appendChild(input);
    var files = await new Promise(function (resolve) {
      input.onchange = function () { resolve(Array.prototype.slice.call(input.files || [])); };
      input.click();
    });
    input.remove();
    var map = {};
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var name = (f.webkitRelativePath || f.name).split('/').pop();
      var base = baseName(name);
      if (!map[base]) map[base] = {};
      var ext = extName(name);
      var handle = (function (file) { return { name: name, getFile: function () { return Promise.resolve(file); } }; })(f);
      if (MEDIA_EXT.indexOf(ext) >= 0 && !map[base].media) map[base].media = handle;
      else if (SCRIPT_EXT.indexOf(ext) >= 0) {
        if (!map[base].script || ext === '.funscript') map[base].script = handle;
      }
    }
    this.buildPlaylist(map, '本地文件夹');
  }

  buildPlaylist(map, label) {
    var list = [];
    Object.keys(map).forEach(function (base) {
      if (map[base].media) list.push({ base: base, media: map[base].media, script: map[base].script || null });
    });
    list.sort(function (a, b) { return a.base.localeCompare(b.base); });
    this.playlist = list;
    this.el.folderLabel.textContent = label ? (label + ' · ' + list.length + ' 项') : '';
    this.renderPlaylist();
    if (list.length) this.select(0, true);
    this.openDrawer(true);
    if (!list.length) toast('没有找到媒体文件', 'error');
  }

  renderPlaylist() {
    var self = this;
    this.el.plCount.textContent = '(' + this.playlist.length + ')';
    this.el.playlist.innerHTML = '';
    if (!this.playlist.length) {
      this.el.playlist.innerHTML = '<div style="padding:18px;color:#666;">未找到媒体文件</div>';
      return;
    }
    this.playlist.forEach(function (p, i) {
      var d = document.createElement('div');
      d.className = 'pl-item' + (i === self.current ? ' active' : '');
      d.textContent = p.base;
      var tag = document.createElement('span');
      tag.className = 'tag' + (p.script ? ' script' : '');
      tag.textContent = p.script ? p.script.name.split('.').pop().toUpperCase() : '无脚本';
      d.appendChild(tag);
      d.addEventListener('click', function () { self.select(i, false); });
      self.el.playlist.appendChild(d);
    });
  }

  async select(idx, keepOpen) {
    var p = this.playlist[idx];
    if (!p) return;
    this.pause();
    this.current = idx;
    this.renderPlaylist();
    if (!keepOpen) this.openDrawer(false);

    var mediaFile = await p.media.getFile();
    if (this.mediaUrl) URL.revokeObjectURL(this.mediaUrl);
    this.mediaUrl = URL.createObjectURL(mediaFile);
    this.el.media.src = this.mediaUrl;
    this.el.media.hidden = false;
    this.el.media.style.display = 'block';
    this.el.placeholder.style.display = 'none';
    this.el.media.load();

    this.script = null;
    this.env = null;
    this.el.actionText.textContent = '无脚本';
    if (p.script) {
      try {
        var text = await (await p.script.getFile()).text();
        this.script = parseScriptText(text, p.script.name);
        this.rebuild();
        this.el.actionText.textContent = this.script.format + ' · ' + this.script.axis + ' · ' + this.script.points.length + ' 点';
      } catch (e) {
        this.el.actionText.textContent = '脚本解析失败：' + (e.message || e);
      }
    }
    this.el.timeText.textContent = '00:00 / ' + fmtTime((this.script ? this.script.durationMs : 0) / 1000);
    this.el.wavePos.style.left = '0%';
    this.drawPreview(-1);
  }

  rebuild() {
    if (!this.script) return;
    this.env = buildEnvelope(this.script, {
      maxSpm: this.device.caps.max,
      minSpm: this.device.caps.min,
      gain: 1
    });
    this.drawPreview(-1);
  }

  async play() {
    if (this.current < 0) { toast('先打开文件夹并选择一项', 'error'); return; }
    if (!this.script) { toast('这一项没有脚本', 'error'); return; }
    try {
      await this.el.media.play();
      this.playing = true;
      this.startLoop();
      this.updatePlayBtn();
    } catch (e) {
      toast('播放失败：' + (e.message || e), 'error');
    }
  }

  pause() {
    this.playing = false;
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = null; }
    try { if (!this.el.media.paused) this.el.media.pause(); } catch (e) { /* ignore */ }
    this.device.stop();
    this.updatePlayBtn();
  }

  stop() {
    this.pause();
    try { this.el.media.currentTime = 0; } catch (e) { /* ignore */ }
    this.el.playerSpm.textContent = 'SPM 0';
    this.el.wavePos.style.left = '0%';
  }

  startLoop() {
    var self = this;
    if (this.raf) cancelAnimationFrame(this.raf);
    function loop() {
      if (!self.playing) return;
      self.tick();
      self.raf = requestAnimationFrame(loop);
    }
    this.raf = requestAnimationFrame(loop);
  }

  tick() {
    var media = this.el.media;
    if (media.paused || media.ended) { this.pause(); return; }
    var dur = this.script ? this.script.durationMs : media.duration * 1000;
    var t = media.currentTime * 1000 + this.offsetMs;
    if (t < 0) t = 0;
    if (t > dur) t = dur;
    var base = this.env ? sampleEnvelope(this.env, t) : 0;
    var max = this.device.caps.max;
    var x = max > 0 ? clamp(base / max, 0, 1) : 0;
    var spm = x * max;
    var now = nowMs();
    if (now - this.lastSend >= 45) {
      this.lastSend = now;
      this.device.sendIntensity(x);
      this.el.playerSpm.textContent = 'SPM ' + Math.round(spm);
    }
    this.el.timeText.textContent = fmtTime(media.currentTime) + ' / ' + fmtTime(dur / 1000);
    var pct = dur > 0 ? clamp(t / dur, 0, 1) * 100 : 0;
    this.el.wavePos.style.left = pct.toFixed(2) + '%';
  }

  onEnded() {
    this.device.stop();
    if (this.current + 1 < this.playlist.length) {
      this.select(this.current + 1, true).then(() => this.play());
    } else {
      this.pause();
      this.el.playerSpm.textContent = 'SPM 0';
    }
  }

  updatePlayBtn() {
    this.el.btnPlay.textContent = this.playing ? '⏸ 暂停' : '▶ 播放';
  }

  drawPreview(t) {
    var c = this.el.waveCanvas;
    if (!c) return;
    var dpr = window.devicePixelRatio || 1;
    var rect = c.getBoundingClientRect();
    var w = Math.max(300, Math.floor(rect.width * dpr));
    var h = Math.max(54, Math.floor(rect.height * dpr));
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#101828';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1b2a4a';
    ctx.lineWidth = 1;
    for (var gx = 0; gx < w; gx += 40) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
    }
    if (!this.env || !this.env.spm.length) return;
    var n = this.env.spm.length;
    ctx.beginPath();
    for (var i = 0; i < n; i++) {
      var x = (i / (n - 1)) * w;
      var y = h - (this.env.spm[i] / Math.max(1, this.device.caps.max)) * (h - 4) - 2;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#4fd1c5';
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();
    if (t >= 0 && this.script && this.script.durationMs > 0) {
      var px = (t / this.script.durationMs) * w;
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h);
      ctx.strokeStyle = 'rgba(251,191,36,.8)'; ctx.stroke();
    }
  }
}
