export function $(sel, root) {
  return (root || document).querySelector(sel);
}

export function $$(sel, root) {
  return Array.prototype.slice.call((root || document).querySelectorAll(sel));
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function nowMs() {
  return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
}

export function fmt(v, digits) {
  var d = (typeof digits === 'number') ? digits : 1;
  return Number(v).toFixed(d);
}

export function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  var m = Math.floor(sec / 60);
  var s = Math.floor(sec % 60);
  var ms = Math.floor((sec - Math.floor(sec)) * 10);
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + ms;
}

export function toast(msg, kind) {
  var el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'toast show' + (kind ? (' ' + kind) : '');
  clearTimeout(el._timer);
  el._timer = setTimeout(function () {
    el.className = 'toast';
  }, 2600);
}

export function downloadText(filename, text, mime) {
  var blob = new Blob([text], { type: (mime || 'application/json') + ';charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () {
    URL.revokeObjectURL(url);
    a.remove();
  }, 2000);
}

export function readFileText(file) {
  if (file && typeof file.text === 'function') return file.text();
  return new Promise(function (resolve, reject) {
    var r = new FileReader();
    r.onload = function () { resolve(String(r.result || '')); };
    r.onerror = function () { reject(r.error || new Error('read failed')); };
    r.readAsText(file);
  });
}

export function pickFile(accept) {
  return new Promise(function (resolve) {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = accept || '';
    input.style.display = 'none';
    document.body.appendChild(input);
    input.onchange = function () {
      var f = input.files && input.files[0];
      input.remove();
      resolve(f || null);
    };
    input.click();
  });
}

export function isHidden() {
  return document.visibilityState === 'hidden';
}
