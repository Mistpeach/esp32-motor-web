import { parseScriptText, buildEnvelope, sampleEnvelope } from './rate.js';
import { pickFile, readFileText, toast, fmtTime, clamp, nowMs } from './util.js';

export class Player {
  constructor(device, els) {
    this.device = device;
    this.el = els;
    this.script = null;
    this.env = null;
    this.gain = 1;
    this.offsetMs = 0;
    this.playing = false;
    this.raf = null;
    this.playToken = 0;
    this.lastSend = 0;
    this.standaloneStart = 0;
    this.currentMs = 0;
    this.videoUrl = null;
    this.bind();
  }

  bind() {
    var self = this;

    this.el.btnVideo.addEventListener('click', function () {
      pickFile('video/*').then(function (f) {
        if (f) self.loadVideo(f);
      });
    });

    this.el.btnScript.addEventListener('click', function () {
      pickFile('.json,.funscript,.csv,.txt,application/json,text/csv').then(function (f) {
        if (f) self.loadScript(f);
      });
    });

    this.el.btnPlay.addEventListener('click', function () {
      if (self.playing) self.pause();
      else self.play();
    });

    this.el.btnStop.addEventListener('click', function () {
      self.stop();
    });

    this.el.seek.addEventListener('input', function () {
      var dur = self.durationMs();
      if (dur <= 0) return;
      self.seek((Number(self.el.seek.value) / 1000) * dur);
    });

    this.el.offset.addEventListener('input', function () {
      self.offsetMs = Number(self.el.offset.value) || 0;
      self.el.offsetVal.textContent = self.offsetMs + ' ms';
    });

    this.el.gain.addEventListener('input', function () {
      self.gain = Number(self.el.gain.value) || 1;
      self.el.gainVal.textContent = self.gain.toFixed(2) + '×';
      self.rebuild();
    });

    this.el.video.addEventListener('loadedmetadata', function () {
      self.el.timeTotal.textContent = fmtTime(self.durationMs() / 1000 || self.el.video.duration || 0);
    });

    this.el.video.addEventListener('play', function () {
      if (!self.playing) {
        self.playing = true;
        self.startRaf();
        self.updatePlayButton();
      }
    });

    this.el.video.addEventListener('pause', function () {
      if (self.playing) self.pause();
    });

    this.el.video.addEventListener('ended', function () {
      self.pause();
    });
  }

  durationMs() {
    if (this.script) return Math.max(0, this.script.durationMs);
    if (this.el.video.duration && isFinite(this.el.video.duration)) return this.el.video.duration * 1000;
    return 0;
  }

  loadVideo(file) {
    this.pause();
    if (this.videoUrl) {
      URL.revokeObjectURL(this.videoUrl);
      this.videoUrl = null;
    }
    this.videoUrl = URL.createObjectURL(file);
    this.el.video.src = this.videoUrl;
    this.el.video.load();
    this.el.videoEmpty.classList.add('hidden');
    this.el.timeTotal.textContent = fmtTime(0);
  }

  async loadScript(file) {
    this.pause();
    try {
      var text = await readFileText(file);
      var script = parseScriptText(text, file.name);
      this.script = script;
      this.currentMs = 0;
      this.rebuild();
      this.el.scriptInfo.textContent = script.format + ' · ' + script.axis + ' · ' + script.points.length + ' 点 · ' + (script.durationMs / 1000).toFixed(1) + 's';
      var warns = script.warnings.slice();
      if (script.durationMs <= 0) warns.push('脚本时长为 0，无法播放');
      if (warns.length) {
        this.el.warn.textContent = warns.join('\n');
        this.el.warn.classList.remove('hidden');
      } else {
        this.el.warn.classList.add('hidden');
      }
      toast('脚本已载入：' + file.name, 'ok');
    } catch (e) {
      toast('脚本载入失败：' + (e.message || e), 'error');
      this.el.warn.textContent = String(e.message || e);
      this.el.warn.classList.remove('hidden');
    }
  }

  rebuild() {
    if (!this.script) return;
    this.env = buildEnvelope(this.script, {
      maxSpm: this.device.caps.max,
      minSpm: this.device.caps.min,
      gain: this.gain
    });
    this.el.playerMax.textContent = Math.round(this.device.caps.max);
    this.el.playerDur.textContent = (this.script.durationMs / 1000).toFixed(1) + 's';
    this.el.timeTotal.textContent = fmtTime(this.script.durationMs / 1000);
  }

  onCaps() {
    this.rebuild();
  }

  play() {
    if (!this.script) {
      toast('请先载入 Funscript 或 CSV', 'error');
      return;
    }
    if (this.durationMs() <= 0) {
      toast('脚本时长为 0', 'error');
      return;
    }
    var self = this;
    var token = ++this.playToken;

    if (this.el.video.src) {
      // Do not start the output loop until the element is actually playing,
      // otherwise the first tick sees video.paused and immediately pauses.
      var p = this.el.video.play();
      if (!p || !p.then) {
        this.playing = true;
        this.startRaf();
        this.updatePlayButton();
        return;
      }
      p.then(function () {
        if (token !== self.playToken) return;
        self.playing = true;
        self.startRaf();
        self.updatePlayButton();
      }).catch(function (e) {
        if (token !== self.playToken) return;
        toast('视频播放失败：' + (e.message || e), 'error');
      });
    } else {
      this.standaloneStart = nowMs() - this.currentMs;
      this.playing = true;
      this.startRaf();
      this.updatePlayButton();
    }
  }

  pause() {
    this.playToken++;
    this.playing = false;
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = null;
    }
    try {
      if (this.el.video.src && !this.el.video.paused) this.el.video.pause();
    } catch (e) { /* ignore */ }
    this.device.stop();
    this.el.playerSpm.textContent = '0';
    this.el.playerTarget.textContent = '0';
    this.updatePlayButton();
  }

  stop() {
    this.pause();
    this.currentMs = 0;
    if (this.el.video.src) {
      try { this.el.video.currentTime = 0; } catch (e) { /* ignore */ }
    }
    this.el.seek.value = 0;
    this.el.timeNow.textContent = fmtTime(0);
    this.el.playerSpm.textContent = '0';
    this.el.playerTarget.textContent = '0';
    this.device.stop();
  }

  startRaf() {
    var self = this;
    if (this.raf) cancelAnimationFrame(this.raf);
    var loop = function () {
      if (!self.playing) return;
      self.tick();
      self.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  tick() {
    var t = 0;
    if (this.el.video.src) {
      if (this.el.video.paused || this.el.video.ended) {
        this.pause();
        return;
      }
      t = this.el.video.currentTime * 1000 + this.offsetMs;
    } else {
      t = nowMs() - this.standaloneStart;
    }

    var dur = this.durationMs();
    if (t < 0) t = 0;
    if (t > dur) {
      this.pause();
      this.el.timeNow.textContent = fmtTime(dur / 1000);
      return;
    }
    this.currentMs = t;

    var spm = this.env ? sampleEnvelope(this.env, t) : 0;
    var now = nowMs();
    if (now - this.lastSend >= 45) {
      this.lastSend = now;
      this.device.sendRate(spm);
    }

    this.el.playerSpm.textContent = Math.round(spm);
    this.el.playerTarget.textContent = Math.round(spm);
    this.el.timeNow.textContent = fmtTime(t / 1000);
    if (dur > 0) this.el.seek.value = Math.round(clamp(t / dur, 0, 1) * 1000);
  }

  seek(ms) {
    var dur = this.durationMs();
    var t = clamp(ms, 0, dur);
    this.currentMs = t;
    if (this.el.video.src) {
      try { this.el.video.currentTime = t / 1000; } catch (e) { /* ignore */ }
    } else {
      this.standaloneStart = nowMs() - t;
    }
    this.el.timeNow.textContent = fmtTime(t / 1000);
    if (dur > 0) this.el.seek.value = Math.round((t / dur) * 1000);
    if (this.env && this.playing) {
      var spm = sampleEnvelope(this.env, t);
      this.device.sendRate(spm);
      this.el.playerSpm.textContent = Math.round(spm);
    }
  }

  updatePlayButton() {
    this.el.btnPlay.textContent = this.playing ? '⏸ 暂停' : '▶ 播放';
  }
}
