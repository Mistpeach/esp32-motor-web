import { Wave, preset } from './wave.js';

const WAVES_KEY = 'tcrate.waves.v1';
const LAST = 'tcrate.lastWave.v1';

function read() {
  try {
    var raw = localStorage.getItem(WAVES_KEY);
    var arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function write(arr) {
  localStorage.setItem(WAVES_KEY, JSON.stringify(arr));
}

export const BUILTINS = [
  { id: 'b:sine', name: '正弦', factory: function () { return preset('sine'); } },
  { id: 'b:ramp', name: '斜坡', factory: function () { return preset('ramp'); } },
  { id: 'b:pulse', name: '脉冲', factory: function () { return preset('pulse'); } },
  { id: 'b:random', name: '随机', factory: function () { return preset('random'); } }
];

export function listWaves() {
  var out = BUILTINS.map(function (b) {
    var w = b.factory();
    return { id: b.id, name: b.name, builtin: true, duration: w.duration, mode: w.mode, points: w.points.length };
  });
  var user = read();
  for (var i = 0; i < user.length; i++) {
    out.push({
      id: user[i].id,
      name: user[i].name || '未命名',
      builtin: false,
      duration: user[i].duration,
      mode: user[i].mode,
      points: (user[i].points || []).length
    });
  }
  return out;
}

export function loadWave(id) {
  var b = BUILTINS.find(function (x) { return x.id === id; });
  if (b) return b.factory();
  var user = read();
  var hit = user.find(function (x) { return x.id === id; });
  if (!hit) return null;
  return Wave.fromJSON(hit);
}

export function lastWaveId() {
  return localStorage.getItem(LAST) || '';
}

export function setLastWaveId(id) {
  localStorage.setItem(LAST, id || '');
}

export function saveWave(wave, id) {
  var arr = read();
  var obj = wave.toJSON();
  var target = id || '';
  if (target && target.indexOf('b:') === 0) target = '';
  if (!target) {
    target = 'w_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  obj.id = target;
  obj.updated = Date.now();
  var idx = arr.findIndex(function (x) { return x.id === target; });
  if (idx >= 0) arr[idx] = obj;
  else arr.push(obj);
  write(arr);
  setLastWaveId(target);
  return target;
}

export function deleteWave(id) {
  if (!id || id.indexOf('b:') === 0) return false;
  var arr = read().filter(function (x) { return x.id !== id; });
  write(arr);
  if (lastWaveId() === id) setLastWaveId('');
  return true;
}

export function duplicateWave(id) {
  var w = loadWave(id);
  if (!w) return '';
  w.name = (w.name || '波形') + ' 副本';
  return saveWave(w, '');
}
