import { Wave, WaveEditor } from './wave.js';
import { pickFile, readFileText, downloadText, toast, nowMs, clamp } from './util.js';

export class Studio {
  constructor(device, editor, els) {
    this.device = device;
    this.editor = editor;
    this.el = els;
    this.playing = false;
    this.timer = null;
    this.startAt = 0;
    this.lastSpm = 0;
    this.bind();
    this.syncFromEditor();
  }

  bind() {
    var self = this;

    this.editor.onChange = function (w) { self.syncFromEditor(w); };

    this.el.btnWavePlay.addEventListener('click', function () {
      if (self.playing) self.stop();
      else self.start();
    });

    this.el.btnWaveStop.addEventListener('click', function () { self.stop(); });

    this.el.waveGain.addEventListener('input', function () {
      var v = Number(self.el.waveGain.value) || 1;
      self.editor.wave.gain = v;
      self.el.waveGainVal.textContent = v.toFixed(2) + '×';
      self.editor.draw();
    });

    this.el.waveName.addEventListener('input', function () {
      self.editor.wave.name = self.el.waveName.value || '未命名波形';
    });

    this.el.waveDuration.addEventListener('change', function () {
      self.editor.setDuration(Number(self.el.waveDuration.value));
    });

    this.el.waveMode.addEventListener('change', function () {
      self.editor.setMode(self.el.waveMode.value);
    });

    this.el.presetSel.addEventListener('change', function () {
      self.editor.setPreset(self.el.presetSel.value);
    });

    this.el.btnUndo.addEventListener('click', function () { self.editor.undo(); });
    this.el.btnRedo.addEventListener('click', function () { self.editor.redo(); });
    this.el.btnClear.addEventListener('click', function () { self.editor.clear(); });

    this.el.btnSaveWave.addEventListener('click', function () { self.save(); });

    this.el.btnLoadWave.addEventListener('click', function () {
      pickFile('.json,application/json').then(function (f) {
        if (f) self.load(f);
      });
    });
  }

  syncFromEditor(w) {
    var wave = w || this.editor.wave;
    if (document.activeElement !== this.el.waveName) this.el.waveName.value = wave.name;
    this.el.waveDuration.value = wave.duration;
    this.el.waveMode.value = wave.mode;
    this.el.waveGain.value = wave.gain;
    this.el.waveGainVal.textContent = wave.gain.toFixed(2) + '×';
    this.el.studioDur.textContent = wave.duration.toFixed(1) + 's';
    this.el.studioPts.textContent = wave.points.length;
    this.el.studioMax.textContent = Math.round(this.device.caps.max);
    this.editor.setMaxSpm(this.device.caps.max);
  }

  onCaps() {
    this.el.studioMax.textContent = Math.round(this.device.caps.max);
    this.editor.setMaxSpm(this.device.caps.max);
  }

  start() {
    if (this.playing) return;
    if (!this.editor.wave || this.editor.wave.duration <= 0) {
      toast('波形为空', 'error');
      return;
    }
    this.playing = true;
    this.startAt = nowMs();
    var self = this;
    this.timer = setInterval(function () { self.tick(); }, 50);
    this.tick();
    this.el.btnWavePlay.textContent = '⏸ 暂停';
  }

  stop() {
    this.playing = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.device.stop();
    this.editor.setPlayhead(-1);
    this.el.studioSpm.textContent = '0';
    this.el.btnWavePlay.textContent = '▶ 循环';
  }

  tick() {
    if (!this.playing) return;
    var wave = this.editor.wave;
    var dur = wave.duration;
    if (!dur || dur <= 0) return;
    var t = ((nowMs() - this.startAt) / 1000) % dur;
    var v = wave.sample(t);
    var spm = clamp(v * wave.gain * this.device.caps.max, 0, this.device.caps.max);
    if (spm > 0 && spm < this.device.caps.min) spm = 0;
    this.lastSpm = spm;
    this.device.sendRate(spm);
    this.editor.setPlayhead(t);
    this.el.studioSpm.textContent = Math.round(spm);
  }

  save() {
    var w = this.editor.wave;
    var name = (w.name || 'wave').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
    downloadText(name + '.json', JSON.stringify(w.toJSON(), null, 2), 'application/json');
    toast('已导出波形 JSON', 'ok');
  }

  async load(file) {
    try {
      var text = await readFileText(file);
      var obj = JSON.parse(text);
      var w = Wave.fromJSON(obj);
      this.editor.setWave(w);
      this.syncFromEditor(w);
      toast('已导入波形：' + file.name, 'ok');
    } catch (e) {
      toast('导入失败：' + (e.message || e), 'error');
    }
  }
}
