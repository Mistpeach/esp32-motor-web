// Text protocol shared by BLE cusom service, USB CDC and WiFi WebSocket.
// Firmware: R<spm>[,ramp] / N<0-1000> / S / H / P / C / I / E / X / T<duty> / config

export function intensityCmd(x) {
  var n = Math.max(0, Math.min(1000, Math.round((Number(x) || 0) * 1000)));
  return 'N' + n;
}

export function rateCmd(spm, rampMs) {
  var n = Math.max(0, Math.round(spm));
  if (typeof rampMs === 'number' && isFinite(rampMs)) {
    return 'R' + n + ',' + Math.max(0, Math.round(rampMs));
  }
  return 'R' + n;
}

export function stopCmd() { return 'S'; }
export function haltCmd() { return 'H'; }
export function pingCmd() { return 'P'; }
export function capsCmd() { return 'C'; }
export function infoCmd() { return 'I'; }
export function statusCmd() { return '?'; }
export function estopCmd() { return 'E'; }
export function clearEstopCmd() { return 'X'; }
export function testDutyCmd(percent) { return 'T' + Math.max(0, Math.min(100, Math.round(percent))); }
export function modeCmd(mode) { return 'M' + Math.max(0, Math.min(2, Math.round(mode))); }
export function wifiCmd(ssid, pass) { return 'W' + ssid + ',' + pass; }

export function parseLine(line) {
  var s = String(line || '').trim();
  if (!s) return { type: 'empty' };

  if (s === 'OK') return { type: 'ok' };
  if (s === 'BUSY') return { type: 'busy' };

  var m = s.match(/^LIM\s+(\d+)/i);
  if (m) return { type: 'limit', spm: parseInt(m[1], 10) };

  m = s.match(/^PONG\s+(\d+)/i);
  if (m) return { type: 'pong', ms: parseInt(m[1], 10) };

  m = s.match(/^ERR\s+(\d+)/i);
  if (m) return { type: 'error', code: parseInt(m[1], 10) };

  m = s.match(/^CAPS\s+([\d.]+),([\d.]+),(\d+)(?:,([^,]+))?(?:,(.+))?$/i);
  if (m) {
    return {
      type: 'caps',
      max: parseFloat(m[1]),
      min: parseFloat(m[2]),
      ramp: parseInt(m[3], 10),
      fw: m[4] || '?',
      profile: m[5] || ''
    };
  }

  m = s.match(/^INFO\s+(.+)$/i);
  if (m) return { type: 'info', text: m[1] };

  m = s.match(/^STATUS\s+(.+)$/i);
  if (m) return { type: 'status', text: m[1] };

  return { type: 'other', text: s };
}

export function parseCapsText(text) {
  return parseLine(text);
}
