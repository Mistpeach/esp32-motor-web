import { clamp } from './util.js';

export class Wave {
  constructor(opts) {
    var o = opts || {};
    this.name = o.name || '未命名波形';
    this.duration = o.duration || 2;
    this.mode = o.mode === 'hold' ? 'hold' : 'linear';
    this.gain = typeof o.gain === 'number' ? o.gain : 1;
    this.points = o.points ? o.points.map(function (p) { return [Number(p[0]), Number(p[1])]; }) : [[0, 0], [1, 1], [2, 0]];
    this.normalize();
  }

  normalize() {
    this.duration = clamp(Number(this.duration) || 2, 0.1, 120);
    this.mode = this.mode === 'hold' ? 'hold' : 'linear';
    this.gain = clamp(Number(this.gain) || 1, 0, 2);

    var pts = [];
    for (var i = 0; i < this.points.length; i++) {
      var t = clamp(Number(this.points[i][0]), 0, this.duration);
      var v = clamp(Number(this.points[i][1]), 0, 1);
      pts.push([t, v]);
    }
    pts.sort(function (a, b) { return a[0] - b[0]; });

    var out = [];
    for (var j = 0; j < pts.length; j++) {
      if (out.length && Math.abs(out[out.length - 1][0] - pts[j][0]) < 0.00001) {
        out[out.length - 1] = pts[j];
      } else {
        out.push(pts[j]);
      }
    }
    if (!out.length) out.push([0, 0]);
    if (out[0][0] > 0) out.unshift([0, out[0][1]]);
    if (out[out.length - 1][0] < this.duration) out.push([this.duration, out[out.length - 1][1]]);
    this.points = out;
  }

  sample(t) {
    if (!this.points.length) return 0;
    var d = this.duration;
    var x = ((t % d) + d) % d;
    var pts = this.points;
    if (x <= pts[0][0]) return pts[0][1];
    for (var i = 1; i < pts.length; i++) {
      if (x <= pts[i][0]) {
        var a = pts[i - 1];
        var b = pts[i];
        if (this.mode === 'hold') return a[1];
        var span = b[0] - a[0];
        if (span <= 0) return b[1];
        return a[1] + (b[1] - a[1]) * ((x - a[0]) / span);
      }
    }
    return pts[pts.length - 1][1];
  }

  toJSON() {
    return {
      format: 'thrust-wave/1',
      name: this.name,
      duration: this.duration,
      mode: this.mode,
      gain: this.gain,
      loop: true,
      points: this.points.map(function (p) { return [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]; })
    };
  }

  static fromJSON(obj) {
    if (!obj || typeof obj !== 'object') throw new Error('不是有效的波形 JSON');
    var pts = obj.points;
    if (!Array.isArray(pts)) throw new Error('缺少 points 数组');
    var w = new Wave({
      name: obj.name || '导入波形',
      duration: obj.duration || 2,
      mode: obj.mode,
      gain: obj.gain,
      points: pts
    });
    return w;
  }
}

export function preset(name) {
  var d = 2;
  var pts = [];
  var label = { sine: '正弦', ramp: '斜坡', pulse: '脉冲', random: '随机' }[name] || name;
  if (name === 'ramp') {
    pts = [[0, 0], [1, 1], [2, 0]];
  } else if (name === 'pulse') {
    pts = [[0, 0], [0.08, 1], [0.22, 1], [0.30, 0], [2, 0]];
  } else if (name === 'random') {
    var n = 24;
    for (var i = 0; i <= n; i++) {
      pts.push([(i / n) * d, Math.random()]);
    }
  } else {
    var steps = 40;
    for (var j = 0; j <= steps; j++) {
      var t = (j / steps) * d;
      pts.push([t, 0.5 + 0.5 * Math.sin((j / steps) * Math.PI * 2)]);
    }
  }
  return new Wave({ name: label, duration: d, mode: 'linear', points: pts });
}

export class WaveEditor {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = opts || {};
    this.wave = opts && opts.wave ? opts.wave : preset('sine');
    this.onChange = this.opts.onChange || null;
    this.maxSpm = 90;
    this.selected = -1;
    this.drag = false;
    this.drawing = false;
    this.lastDrawT = 0;
    this.playhead = -1;
    this.undoStack = [];
    this.redoStack = [];
    this.dpr = 1;

    this._bind();
    this.resize();
  }

  _bind() {
    var self = this;
    this.canvas.addEventListener('pointerdown', function (e) { self.onDown(e); });
    this.canvas.addEventListener('pointermove', function (e) { self.onMove(e); });
    window.addEventListener('pointerup', function (e) { self.onUp(e); });
    this.canvas.addEventListener('dblclick', function (e) { self.onDbl(e); });
    window.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && self.selected >= 0) {
        e.preventDefault();
        self.deleteSelected();
      }
    });
    window.addEventListener('resize', function () { self.resize(); });
  }

  setWave(w) {
    this.wave = w;
    this.wave.normalize();
    this.selected = -1;
    this.undoStack = [];
    this.redoStack = [];
    this.draw();
  }

  setMaxSpm(v) {
    this.maxSpm = Math.max(1, Number(v) || 90);
    this.draw();
  }

  resize() {
    var rect = this.canvas.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    var w = Math.max(300, Math.floor(rect.width * this.dpr));
    var h = Math.max(180, Math.floor(rect.height * this.dpr));
    this.canvas.width = w;
    this.canvas.height = h;
    this.draw();
  }

  _geom() {
    var w = this.canvas.width;
    var h = this.canvas.height;
    var m = Math.round(48 * this.dpr);
    return { w: w, h: h, m: m, iw: w - 2 * m, ih: h - 2 * m };
  }

  xOf(t) {
    var g = this._geom();
    return g.m + (t / this.wave.duration) * g.iw;
  }

  yOf(v) {
    var g = this._geom();
    return g.h - g.m - v * g.ih;
  }

  tOf(x) {
    var g = this._geom();
    return clamp(((x - g.m) / g.iw) * this.wave.duration, 0, this.wave.duration);
  }

  vOf(y) {
    var g = this._geom();
    return clamp((g.h - g.m - y) / g.ih, 0, 1);
  }

  _pos(e) {
    var rect = this.canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * this.dpr,
      y: (e.clientY - rect.top) * this.dpr
    };
  }

  hit(x, y) {
    var g = this._geom();
    var best = -1;
    var bestD = (12 * this.dpr) * (12 * this.dpr);
    for (var i = 0; i < this.wave.points.length; i++) {
      var dx = this.xOf(this.wave.points[i][0]) - x;
      var dy = this.yOf(this.wave.points[i][1]) - y;
      var d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  onDown(e) {
    e.preventDefault();
    var p = this._pos(e);
    var i = this.hit(p.x, p.y);
    if (i >= 0) {
      this.selected = i;
      this.drag = true;
      this.drawing = false;
    } else {
      this.snapshot();
      var t = Math.round(this.tOf(p.x) * 100) / 100;
      var v = Math.round(this.vOf(p.y) * 100) / 100;
      this.wave.points.push([t, v]);
      this.selected = this.wave.points.length - 1;
      this.drag = true;
      this.drawing = true;
      this.lastDrawT = t;
      this.emit();
    }
    this.draw();
  }

  onMove(e) {
    if (!this.drag) return;
    var p = this._pos(e);
    var t = Math.round(this.tOf(p.x) * 100) / 100;
    var v = Math.round(this.vOf(p.y) * 100) / 100;

    if (this.drawing) {
      // Freehand: append points left-to-right on a ~50 ms grid.
      if (t > this.lastDrawT + 0.03) {
        this.wave.points.push([t, v]);
        this.selected = this.wave.points.length - 1;
        this.lastDrawT = t;
        this.draw();
      }
      return;
    }

    if (this.selected < 0) return;
    this.wave.points[this.selected] = [t, v];
    this.draw();
  }

  onUp() {
    if (!this.drag) return;
    this.drag = false;
    this.drawing = false;
    var sel = this.selected;
    this.wave.normalize();
    this.selected = Math.min(sel, this.wave.points.length - 1);
    this.emit();
    this.draw();
  }

  onDbl(e) {
    var p = this._pos(e);
    var i = this.hit(p.x, p.y);
    if (i >= 0) {
      this.snapshot();
      this.wave.points.splice(i, 1);
      this.wave.normalize();
      this.selected = -1;
      this.emit();
      this.draw();
    }
  }

  snapshot() {
    this.undoStack.push(JSON.stringify(this.wave.toJSON()));
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(JSON.stringify(this.wave.toJSON()));
    var s = this.undoStack.pop();
    this.wave = Wave.fromJSON(JSON.parse(s));
    this.selected = -1;
    this.emit();
    this.draw();
  }

  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(JSON.stringify(this.wave.toJSON()));
    var s = this.redoStack.pop();
    this.wave = Wave.fromJSON(JSON.parse(s));
    this.selected = -1;
    this.emit();
    this.draw();
  }

  deleteSelected() {
    if (this.selected < 0) return;
    this.snapshot();
    this.wave.points.splice(this.selected, 1);
    this.wave.normalize();
    this.selected = -1;
    this.emit();
    this.draw();
  }

  clear() {
    this.snapshot();
    this.wave.points = [[0, 0], [this.wave.duration, 0]];
    this.selected = -1;
    this.emit();
    this.draw();
  }

  setDuration(d) {
    this.snapshot();
    this.wave.duration = clamp(Number(d) || 2, 0.1, 120);
    this.wave.normalize();
    this.selected = -1;
    this.emit();
    this.draw();
  }

  setMode(m) {
    this.wave.mode = m === 'hold' ? 'hold' : 'linear';
    this.emit();
    this.draw();
  }

  setPreset(name) {
    this.snapshot();
    this.wave = preset(name);
    this.selected = -1;
    this.emit();
    this.draw();
  }

  emit() {
    if (this.onChange) this.onChange(this.wave);
  }

  setPlayhead(t) {
    this.playhead = t;
    this.draw();
  }

  draw() {
    var ctx = this.ctx;
    var g = this._geom();
    var w = g.w;
    var h = g.h;
    var m = g.m;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#101828';
    ctx.fillRect(0, 0, w, h);

    // grid
    ctx.strokeStyle = '#1b2a4a';
    ctx.lineWidth = Math.max(1, Math.floor(this.dpr));
    var i;
    for (i = 0; i <= 10; i++) {
      var x = m + (i / 10) * g.iw;
      ctx.beginPath();
      ctx.moveTo(x, m);
      ctx.lineTo(x, h - m);
      ctx.stroke();
    }
    for (i = 0; i <= 4; i++) {
      var y = m + (i / 4) * g.ih;
      ctx.beginPath();
      ctx.moveTo(m, y);
      ctx.lineTo(w - m, y);
      ctx.stroke();
    }

    // axes labels
    ctx.fillStyle = '#888';
    ctx.font = Math.round(11 * this.dpr) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (i = 0; i <= 5; i++) {
      var tt = (i / 5) * this.wave.duration;
      ctx.fillText(tt.toFixed(1) + 's', m + (i / 5) * g.iw, h - m + 6 * this.dpr);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText((this.maxSpm).toFixed(0), m - 8 * this.dpr, m);
    ctx.fillText((this.maxSpm / 2).toFixed(0), m - 8 * this.dpr, m + g.ih / 2);
    ctx.fillText('0', m - 8 * this.dpr, h - m);

    // curve
    var self = this;
    ctx.beginPath();
    var steps = Math.max(80, Math.round(g.iw / this.dpr));
    for (i = 0; i <= steps; i++) {
      var t = (i / steps) * this.wave.duration;
      var v = this.wave.sample(t);
      var px = self.xOf(t);
      var py = self.yOf(v);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#4fd1c5';
    ctx.lineWidth = Math.max(2, Math.round(2 * this.dpr));
    ctx.stroke();

    // fill under curve
    ctx.lineTo(this.xOf(this.wave.duration), this.yOf(0));
    ctx.lineTo(this.xOf(0), this.yOf(0));
    ctx.closePath();
    ctx.fillStyle = 'rgba(79, 209, 197, 0.08)';
    ctx.fill();

    // points
    for (i = 0; i < this.wave.points.length; i++) {
      var p = this.wave.points[i];
      var x = this.xOf(p[0]);
      var y = this.yOf(p[1]);
      ctx.beginPath();
      ctx.arc(x, y, (i === this.selected ? 5.5 : 3.5) * this.dpr, 0, Math.PI * 2);
      ctx.fillStyle = i === this.selected ? '#a855f7' : '#e0e0e0';
      ctx.fill();
      ctx.strokeStyle = '#101828';
      ctx.lineWidth = 1 * this.dpr;
      ctx.stroke();
    }

    // playhead
    if (this.playhead >= 0 && this.playhead <= this.wave.duration) {
      var ph = this.xOf(this.playhead);
      ctx.beginPath();
      ctx.moveTo(ph, m);
      ctx.lineTo(ph, h - m);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.8)';
      ctx.lineWidth = Math.max(1, Math.round(1.5 * this.dpr));
      ctx.stroke();
    }

    // border
    ctx.strokeStyle = '#0f3460';
    ctx.strokeRect(m, m, g.iw, g.ih);
  }
}
