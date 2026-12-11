import { toast } from './util.js';
import { loadSettings, saveSettings } from './settings.js';

const CONN_LAST = 'tcrate.lastConn';
const URL_KEY = 'tcrate.wsUrl';
const DEFAULT_URL = 'ws://tcrate.local:81/';

export class ConnectionUI {
  constructor(device, opts) {
    this.device = device;
    this.button = opts && opts.button ? opts.button : null;
    this.badge = opts && opts.badge ? opts.badge : null;
    this.mode = 'wifi';
    this.built = false;

    var self = this;
    var prev = device.onUpdate;
    device.onUpdate = function () {
      if (prev) prev();
      self.refresh();
    };

    this.build();
    this.syncSafety();
    this.refresh();
    if (this.button) {
      this.button.addEventListener('click', function () { self.open(); });
    }
    setTimeout(function () { self.auto(); }, 350);
  }

  build() {
    var ovl = document.createElement('div');
    ovl.className = 'connOvl';
    ovl.innerHTML =
      '<div class="connBox" role="dialog" aria-modal="true" aria-label="连接设备">' +
        '<div class="connHead"><span>🔌 连接 / 安全设置</span><button class="connClose" title="关闭">×</button></div>' +
        '<div class="connTabs">' +
          '<button data-mode="wifi" class="on">WiFi（同一局域网）</button>' +
          '<button data-mode="ble">蓝牙 BLE</button>' +
          '<button data-mode="serial">USB 串口</button>' +
          '<button data-mode="safety">参数配置</button>' +
        '</div>' +
        '<div class="connPane" data-pane="wifi">' +
          '<p class="connHint">设备以 STA 加入你在“参数配置”里设置的 WiFi，不会发射 AP。填设备 IP 或 <code>tcrate.local</code>。</p>' +
          '<div class="connRow"><input class="connUrl" type="text" placeholder="ws://tcrate.local:81/"><button class="connGo">连接</button></div>' +
        '</div>' +
        '<div class="connPane" data-pane="ble" style="display:none">' +
          '<p class="connHint">浏览器弹出设备选择，选 <code>TC-Rate-XXXX</code> 或 <code>LVS-Lush3</code>。</p>' +
          '<button class="connGo">扫描 / 连接 BLE</button>' +
        '</div>' +
        '<div class="connPane" data-pane="serial" style="display:none">' +
          '<p class="connHint">桌面 Chrome/Edge 的 Web Serial，选 ESP32-C3 的 USB CDC 串口。</p>' +
          '<button class="connGo">选择串口</button>' +
        '</div>' +
        '<div class="connPane" data-pane="safety" style="display:none">' +
          '<p class="connHint">实际输出由 ESP32 计算：0 → 0；x &gt; 0 → 死区 + (最大安全强度 - 死区) × x。Lovense / Intiface 也走同一套保护。</p>' +
          '<div class="settingsRow"><span>最大 SPM</span><input class="connMaxSpm" type="range" min="30" max="240" step="5" value="180"><span class="connMaxSpmVal num">180</span></div>' +
          '<div class="settingsRow"><span>最大安全强度</span><input class="connMaxSafe" type="range" min="10" max="100" step="1" value="80"><span class="connMaxSafeVal num">80%</span></div>' +
          '<div class="settingsRow"><span>低速死区</span><input class="connDead" type="range" min="0" max="60" step="1" value="10"><span class="connDeadVal num">10%</span></div>' +
          '<div class="connSection">WiFi（可选；留空保留设备当前配置）</div>' +
          '<div class="connRow"><label class="connLabel">SSID</label><input class="connSsid" type="text" autocomplete="off"></div>' +
          '<div class="connRow"><label class="connLabel">密码</label><input class="connPass" type="password" autocomplete="new-password"></div>' +
          '<div class="connSyncRow"><button class="connSync btn primary small" disabled>同步到下位机</button><span class="connSyncMsg"></span></div>' +
        '</div>' +
        '<div class="connStatus">未连接</div>' +
        '<div class="connFoot"><button class="connDisconnect" disabled>断开连接</button></div>' +
      '</div>';
    document.body.appendChild(ovl);
    this.ovl = ovl;
    this.box = ovl.querySelector('.connBox');
    this.url = ovl.querySelector('.connUrl');
    this.status = ovl.querySelector('.connStatus');
    this.disconnectBtn = ovl.querySelector('.connDisconnect');
    this.tabs = Array.prototype.slice.call(ovl.querySelectorAll('.connTabs button'));
    this.panes = Array.prototype.slice.call(ovl.querySelectorAll('.connPane'));
    this.url.value = localStorage.getItem(URL_KEY) || DEFAULT_URL;
    this.maxSpm = ovl.querySelector('.connMaxSpm');
    this.maxSpmVal = ovl.querySelector('.connMaxSpmVal');
    this.safeMax = ovl.querySelector('.connMaxSafe');
    this.safeMaxVal = ovl.querySelector('.connMaxSafeVal');
    this.dead = ovl.querySelector('.connDead');
    this.deadVal = ovl.querySelector('.connDeadVal');
    this.ssid = ovl.querySelector('.connSsid');
    this.pass = ovl.querySelector('.connPass');
    this.syncBtn = ovl.querySelector('.connSync');
    this.syncMsg = ovl.querySelector('.connSyncMsg');

    var self = this;
    ovl.addEventListener('click', function (e) { if (e.target === ovl) self.close(); });
    ovl.querySelector('.connClose').addEventListener('click', function () { self.close(); });
    this.tabs.forEach(function (b) {
      b.addEventListener('click', function () { self.setMode(b.getAttribute('data-mode')); });
    });
    this.disconnectBtn.addEventListener('click', function () { self.device.disconnect(); });
    this.disconnectBtn.addEventListener('click', function () { self.close(); });
    this.ovl.querySelectorAll('.connGo').forEach(function (b) {
      b.addEventListener('click', function () { self.connectCurrent(); });
    });
    this.url.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') self.connectCurrent();
    });
    this.safeMax.addEventListener('input', function () { self.onSafety(); });
    this.dead.addEventListener('input', function () { self.onSafety(); });
    this.maxSpm.addEventListener('input', function () { self.onSafety(); });
    this.syncBtn.addEventListener('click', function () { self.syncToDevice(); });
    var prevConfig = this.device.onConfig;
    this.device.onConfig = function (line) {
      if (prevConfig) prevConfig(line);
      self.onConfigResult(line);
    };
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') self.close();
    });
  }

  setMode(mode) {
    this.mode = mode;
    this.tabs.forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === mode); });
    this.panes.forEach(function (p) { p.style.display = p.getAttribute('data-pane') === mode ? '' : 'none'; });
  }

  open() {
    this.ovl.classList.add('open');
    this.refresh();
  }

  close() {
    this.ovl.classList.remove('open');
  }

  refresh() {
    var connected = this.device.connected;
    var connecting = this.device.connecting;
    if (this.badge) {
      if (connecting) { this.badge.className = 'badge busy'; this.badge.textContent = '连接中…'; }
      else if (connected) { this.badge.className = 'badge on'; this.badge.textContent = '已连接'; }
      else { this.badge.className = 'badge off'; this.badge.textContent = '未连接'; }
    }
    this.disconnectBtn.disabled = !connected && !connecting;
    if (this.syncBtn) this.syncBtn.disabled = !connected || this.device.configPending;
    if (!connected && this.device.configPending && this.syncMsg && !this.syncMsg.textContent) {
      this.syncMsg.textContent = '配置已发送，设备重启中…';
    }
    this.renderSafety();
    if (connecting) this.status.textContent = '正在连接…';
    else if (connected) this.status.textContent = (this.device.label || '设备') + ' 已连接';
    else this.status.textContent = '未连接';
  }

  auto() {
    var last = localStorage.getItem(CONN_LAST);
    if (last === 'wifi') {
      var url = localStorage.getItem(URL_KEY) || DEFAULT_URL;
      this.url.value = url;
      this.setStatus('自动重连 WiFi…');
      this.connectWifi(url, true);
    } else if (last === 'ble' || last === 'serial') {
      this.status.textContent = '上次使用 ' + (last === 'ble' ? 'BLE' : 'USB') + '，点上方按钮重连';
    }
  }

  setStatus(s) {
    if (this.status) this.status.textContent = s;
  }

  connectCurrent() {
    if (this.mode === 'wifi') {
      var url = (this.url.value || '').trim() || DEFAULT_URL;
      this.connectWifi(url, false);
    } else if (this.mode === 'ble') {
      this.connectBle();
    } else {
      this.connectUsb();
    }
  }

  connectWifi(url, quiet) {
    var self = this;
    try { localStorage.setItem(URL_KEY, url); } catch (e) { /* ignore */ }
    this.setStatus('连接 ' + url);
    this.device.connect('wifi', url).then(function () {
      self.close();
    }).catch(function (e) {
      self.setStatus('连接失败：' + (e.message || e));
      if (!quiet) toast('WiFi 连接失败：' + (e.message || e), 'error');
    });
  }

  connectBle() {
    var self = this;
    this.setStatus('正在选择 BLE 设备…');
    this.device.connect('ble').then(function () {
      self.close();
    }).catch(function (e) {
      self.setStatus('BLE 连接失败：' + (e.message || e));
      toast('BLE 连接失败：' + (e.message || e), 'error');
    });
  }

  connectUsb() {
    var self = this;
    this.setStatus('正在选择串口…');
    this.device.connect('serial').then(function () {
      self.close();
    }).catch(function (e) {
      self.setStatus('USB 连接失败：' + (e.message || e));
      toast('USB 连接失败：' + (e.message || e), 'error');
    });
  }

  syncSafety() {
    var s = loadSettings();
    this.maxSpm.value = Math.round(s.maxSpm);
    this.safeMax.value = Math.round(s.maxSafe * 100);
    this.dead.value = Math.round(s.dead * 100);
    this.dead.max = String(Math.max(0, Math.round(s.maxSafe * 100) - 1));
    this.renderSafety();
  }

  onSafety() {
    var maxSafe = Number(this.safeMax.value) / 100;
    var dead = Number(this.dead.value) / 100;
    var maxSpm = Number(this.maxSpm.value);
    if (dead >= maxSafe) dead = Math.max(0, maxSafe - 0.01);
    saveSettings({ maxSafe: maxSafe, dead: dead, maxSpm: maxSpm });
    this.syncSafety();
  }

  renderSafety() {
    if (!this.safeMax) return;
    var s = loadSettings();
    this.maxSpmVal.textContent = Math.round(s.maxSpm) + '';
    this.safeMaxVal.textContent = Math.round(s.maxSafe * 100) + '%';
    this.deadVal.textContent = Math.round(s.dead * 100) + '%';
  }

  syncToDevice() {
    if (!this.device.connected) { this.syncMsg.textContent = '设备未连接'; return; }
    var s = loadSettings();
    var ssid = (this.ssid.value || '').trim();
    var pass = this.pass.value || '';
    if ((ssid && !pass) || (!ssid && pass)) {
      this.syncMsg.textContent = 'SSID 和密码要一起填，或都留空';
      return;
    }
    if (s.dead >= s.maxSafe) {
      this.syncMsg.textContent = '死区必须小于最大安全强度';
      return;
    }
    var ok = this.device.sendConfig({
      maxSpm: s.maxSpm,
      maxSafe: s.maxSafe,
      dead: s.dead,
      ssid: ssid,
      pass: pass
    });
    if (!ok) { this.syncMsg.textContent = '发送失败'; return; }
    this.syncMsg.textContent = '正在下发配置…';
    this.syncBtn.disabled = true;
  }

  onConfigResult(line) {
    if (/reboot=1/i.test(line)) {
      this.syncMsg.textContent = '配置已保存，设备正在重启…';
      toast('配置已保存，设备重启中，请稍后重新连接', 'ok');
    } else {
      this.syncMsg.textContent = '配置已同步，已生效';
      toast('配置已同步到下位机', 'ok');
      this.syncBtn.disabled = !this.device.connected;
    }
  }

}
