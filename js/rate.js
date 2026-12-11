// Script parsing + "position -> intensity -> SPM" conversion.
//
// Funscript positions are 0..100 (or 0..1 in some files). Internally we use
// 0..1. SPM is derived from the smoothed slope of the position curve:
//   speed = |dp/dt| in full-strokes/second
//   SPM   = speed * 30        (a full 0->1->0 cycle at 1 Hz is 60 SPM)
// This naturally includes amplitude: a small fast wiggle produces less
// intensity than a full-stroke oscillation at the same frequency.

var STEP_MS = 50;

function clamp01(v) {
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function toNumber(v, fallback) {
  var n = Number(v);
  return isFinite(n) ? n : fallback;
}

function normalizePoints(raw) {
  var out = [];
  for (var i = 0; i < raw.length; i++) {
    var p = raw[i];
    var t = 0;
    var v = 0;
    if (Array.isArray(p)) {
      t = toNumber(p[0], 0);
      v = toNumber(p[1], 0);
    } else if (p && typeof p === 'object') {
      t = toNumber(p.at != null ? p.at : (p.time != null ? p.time : p.t), 0);
      v = toNumber(p.pos != null ? p.pos : (p.value != null ? p.value : p.v), 0);
    } else {
      continue;
    }
    out.push({ at: t, pos: v });
  }

  out.sort(function (a, b) { return a.at - b.at; });

  var dedup = [];
  for (var j = 0; j < out.length; j++) {
    if (dedup.length && Math.abs(dedup[dedup.length - 1].at - out[j].at) < 0.0001) {
      dedup[dedup.length - 1] = out[j];
    } else {
      dedup.push(out[j]);
    }
  }

  var maxPos = 0;
  for (var k = 0; k < dedup.length; k++) {
    if (dedup[k].pos > maxPos) maxPos = dedup[k].pos;
  }
  var scale = maxPos <= 1.0001 ? 1 : (maxPos <= 100.5 ? 100 : 9999);
  for (var m = 0; m < dedup.length; m++) {
    dedup[m].pos = clamp01(dedup[m].pos / scale);
  }
  return dedup;
}

function pointsFromActions(actions) {
  if (!Array.isArray(actions)) return [];
  var raw = [];
  for (var i = 0; i < actions.length; i++) {
    var a = actions[i];
    if (!a) continue;
    if (Array.isArray(a)) raw.push(a);
    else raw.push({ at: a.at != null ? a.at : a.time, pos: a.pos != null ? a.pos : a.value });
  }
  return normalizePoints(raw);
}

function axisName(axis) {
  if (!axis) return '';
  return String(axis.id || axis.name || axis.axis || axis.channel || '').toUpperCase();
}

function pickL0(axes) {
  if (!Array.isArray(axes)) return null;
  for (var i = 0; i < axes.length; i++) {
    if (axisName(axes[i]) === 'L0') return axes[i];
  }
  return axes.length ? axes[0] : null;
}

function parseFunscript(obj) {
  var warnings = [];
  var pts = [];
  var axis = 'L0';

  if (Array.isArray(obj.actions)) {
    pts = pointsFromActions(obj.actions);
  } else if (Array.isArray(obj.axes)) {
    var a = pickL0(obj.axes);
    if (a) {
      pts = pointsFromActions(a.actions);
      axis = axisName(a) || 'L0';
      if (obj.axes.length > 1) warnings.push('检测到多轴脚本，仅使用 ' + axis + '，其他轴已忽略。');
    }
  } else if (Array.isArray(obj.channels)) {
    var c = pickL0(obj.channels);
    if (c) {
      pts = pointsFromActions(c.actions || c.points);
      axis = axisName(c) || 'L0';
      if (obj.channels.length > 1) warnings.push('检测到多通道脚本，仅使用 ' + axis + '，其他通道已忽略。');
    }
  } else if (obj.channels && typeof obj.channels === 'object') {
    var keys = Object.keys(obj.channels);
    var key = keys.indexOf('L0') >= 0 ? 'L0' : keys[0];
    if (key) {
      var ch = obj.channels[key];
      pts = pointsFromActions(ch.actions || ch.points || ch);
      axis = key;
      if (keys.length > 1) warnings.push('检测到多通道脚本，仅使用 ' + key + '，其他通道已忽略。');
    }
  }

  if (!pts.length) throw new Error('脚本中没有可用的位置点（actions/axes/channels 均为空）');
  return {
    format: 'funscript',
    axis: axis,
    points: pts,
    durationMs: pts[pts.length - 1].at,
    warnings: warnings,
    title: obj.title || obj.name || ''
  };
}

function parseCsv(text) {
  var lines = String(text || '').split(/\r?\n/);
  var rows = [];
  var unit = 'auto';
  var delim = ',';

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (!line) continue;
    if (line.charAt(0) === '#') {
      var low = line.toLowerCase();
      if (low.indexOf('unit=ms') >= 0) unit = 'ms';
      if (low.indexOf('unit=s') >= 0) unit = 's';
      continue;
    }
    if (!rows.length) {
      var c = (line.match(/,/g) || []).length;
      var sc = (line.match(/;/g) || []).length;
      var tb = (line.match(/\t/g) || []).length;
      if (sc > c && sc >= tb) delim = ';';
      else if (tb > c) delim = '\t';
    }
    rows.push(line);
  }

  if (!rows.length) throw new Error('CSV 为空');

  var start = 0;
  var first = rows[0].toLowerCase();
  if (/[a-z]/.test(first) && (first.indexOf('time') >= 0 || first.indexOf('pos') >= 0 || first.indexOf('at') >= 0)) {
    start = 1;
  }

  var raw = [];
  for (var j = start; j < rows.length; j++) {
    var cols = rows[j].split(delim);
    if (cols.length < 2) continue;
    var t = Number(cols[0].trim());
    var p = Number(cols[1].trim());
    if (!isFinite(t) || !isFinite(p)) continue;
    raw.push({ at: t, pos: p });
  }
  if (!raw.length) throw new Error('CSV 中没有有效的 时间,位置 行');

  var maxT = 0;
  for (var k = 0; k < raw.length; k++) if (raw[k].at > maxT) maxT = raw[k].at;
  var ms = unit === 'ms' || (unit === 'auto' && maxT > 1000);
  if (unit === 'auto' && maxT <= 1000) {
    // Most CSVs written in seconds use decimals; integer 0..1000 is ambiguous.
    var hasDecimals = false;
    for (var q = 0; q < raw.length; q++) {
      if (Math.abs(raw[q].at - Math.round(raw[q].at)) > 0.0001) { hasDecimals = true; break; }
    }
    ms = !hasDecimals && maxT > 120;
  }
  if (!ms) {
    for (var r = 0; r < raw.length; r++) raw[r].at *= 1000;
  }

  var pts = normalizePoints(raw);
  if (!pts.length) throw new Error('CSV 解析后没有有效点');
  return {
    format: 'csv',
    axis: 'L0',
    points: pts,
    durationMs: pts[pts.length - 1].at,
    warnings: [],
    title: ''
  };
}

export function parseScriptText(text, filename) {
  var s = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!s) throw new Error('文件为空');
  if (s.charAt(0) === '{' || s.charAt(0) === '[') {
    var obj = JSON.parse(s);
    if (Array.isArray(obj)) obj = { actions: obj };
    return parseFunscript(obj);
  }
  return parseCsv(s);
}

function posAt(points, tMs) {
  if (!points.length) return 0;
  if (tMs <= points[0].at) return points[0].pos;
  var last = points.length - 1;
  if (tMs >= points[last].at) return points[last].pos;
  var lo = 0;
  var hi = last;
  while (lo + 1 < hi) {
    var mid = (lo + hi) >> 1;
    if (points[mid].at <= tMs) lo = mid;
    else hi = mid;
  }
  var a = points[lo];
  var b = points[hi];
  var span = b.at - a.at;
  if (span <= 0) return b.pos;
  return a.pos + (b.pos - a.pos) * ((tMs - a.at) / span);
}

export function buildEnvelope(script, opts) {
  var o = opts || {};
  var maxSpm = toNumber(o.maxSpm, 180);
  var minSpm = toNumber(o.minSpm, 10);
  var gain = toNumber(o.gain, 1);
  var step = toNumber(o.stepMs, STEP_MS);
  var duration = Math.max(0, toNumber(script.durationMs, 0));
  var n = Math.max(2, Math.ceil(duration / step) + 1);

  var pos = new Float64Array(n);
  for (var i = 0; i < n; i++) {
    pos[i] = posAt(script.points, i * step);
  }

  var speed = new Float64Array(n);
  for (var j = 0; j < n - 1; j++) {
    speed[j] = Math.abs(pos[j + 1] - pos[j]) / (step / 1000);
  }
  speed[n - 1] = speed[Math.max(0, n - 2)];

  // 250 ms moving average to remove the zero-speed dip at direction reversals.
  var win = 5;
  var smooth = new Float64Array(n);
  for (var k = 0; k < n; k++) {
    var sum = 0;
    var cnt = 0;
    for (var d = -win; d <= win; d++) {
      var idx = k + d;
      if (idx >= 0 && idx < n) { sum += speed[idx]; cnt++; }
    }
    smooth[k] = cnt ? sum / cnt : 0;
  }

  var spm = new Float32Array(n);
  var held = 0;
  for (var m = 0; m < n; m++) {
    var v = smooth[m] * 30 * gain;
    if (v > maxSpm) v = maxSpm;
    if (v < minSpm) v = 0;
    held = Math.max(v, held * 0.94);
    if (held > maxSpm) held = maxSpm;
    if (held < minSpm) held = 0;
    spm[m] = held;
  }

  return {
    spm: spm,
    stepMs: step,
    durationMs: duration,
    maxSpm: maxSpm,
    minSpm: minSpm,
    gain: gain
  };
}

export function sampleEnvelope(env, tMs) {
  if (!env || !env.spm || env.spm.length === 0) return 0;
  var n = env.spm.length;
  var step = env.stepMs;
  var x = tMs / step;
  if (x <= 0) return env.spm[0];
  if (x >= n - 1) return env.spm[n - 1];
  var i = Math.floor(x);
  var f = x - i;
  return env.spm[i] + (env.spm[i + 1] - env.spm[i]) * f;
}
