import { clamp } from './util.js';

const KEY = 'tcrate.settings.v1';
const SETTINGS_DEFAULTS = { maxSafe: 0.80, dead: 0.10, maxSpm: 180 };

export function loadSettings() {
  try {
    var raw = localStorage.getItem(KEY);
    if (!raw) return { maxSafe: SETTINGS_DEFAULTS.maxSafe, dead: SETTINGS_DEFAULTS.dead, maxSpm: SETTINGS_DEFAULTS.maxSpm };
    var o = JSON.parse(raw);
    return normalize(o);
  } catch (e) {
    return { maxSafe: SETTINGS_DEFAULTS.maxSafe, dead: SETTINGS_DEFAULTS.dead, maxSpm: SETTINGS_DEFAULTS.maxSpm };
  }
}

export function saveSettings(s) {
  var n = normalize(s);
  localStorage.setItem(KEY, JSON.stringify(n));
  try {
    window.dispatchEvent(new CustomEvent('tcrate-settings-changed', { detail: n }));
  } catch (e) { /* ignore */ }
  return n;
}

export function normalize(s) {
  var o = s || {};
  var maxSafe = clamp(Number(o.maxSafe), 0.05, 1);
  if (!isFinite(maxSafe)) maxSafe = SETTINGS_DEFAULTS.maxSafe;
  var dead = clamp(Number(o.dead), 0, Math.max(0, maxSafe - 0.001));
  if (!isFinite(dead)) dead = SETTINGS_DEFAULTS.dead;
  var maxSpm = clamp(Number(o.maxSpm), 30, 240);
  if (!isFinite(maxSpm)) maxSpm = SETTINGS_DEFAULTS.maxSpm;
  return { maxSafe: maxSafe, dead: dead, maxSpm: maxSpm };
}
