import { Device } from './device.js';
import { ConnectionUI } from './connui.js';
import { $, toast } from './util.js';
import { loadAiSettings, saveAiSettings } from './ai-store.js';
import {
  listAiRoles, getAiRole, saveAiRole, deleteAiRole, isBuiltinAiRole, newAiRoleId
} from './ai-roles.js';
import { buildAiSystem, parseAiReply } from './ai-prompt.js';
import { AiLlm } from './ai-llm.js';
import { listWaves, loadWave } from './library.js';

const HR_SERVICE_UUID = '0000180d-0000-1000-8000-00805f9b34fb';
const HR_MEASUREMENT_UUID = '00002a37-0000-1000-8000-00805f9b34fb';

export class AiPage {
  constructor() {
    window.__AI_PAGE__ = this;
    this.device = new Device();
    this.settings = loadAiSettings();
    this.role = getAiRole(this.settings.ui.roleId);
    this.messages = [];
    this.turnNo = 0;
    this.streaming = false;
    this.draft = null;
    this.abortCtl = null;
    this.latched = false;
    this.outputOn = false;
    this.intensity = 0;
    this.lastGate = '无';
    this.lastRecord = null;
    this.waveCatalog = [];
    this.wave = null;
    this.waveName = '';
    this.waveId = '';
    this.waveTimer = null;
    this.waveStart = 0;
    this.hrDevice = null;
    this.hrChar = null;
    this.hrConnected = false;
    this.hrSamples = [];
    this.hrLastBpm = 0;
    this.hrSessionStart = Date.now();
    this.lastControlBlockParsedAt = 0;
    this.pendingHr = null;
    this.logs = [];
    this.lastTurnData = null;
    this.hrSupported = !!(navigator.bluetooth && navigator.bluetooth.requestDevice);
    this.hrDebug = false;
    this.hrDebugBpm = 75;
    this.hrDebugTimer = null;
    this.editRoleId = '';
    this.askCb = null;
    this.renderTimer = null;

    this.el = {
      btnBle: $('#btnBle'), bleLabel: $('#bleLabel'),
      btnRole: $('#btnRole'), btnSettings: $('#btnSettings'), btnEstop: $('#btnEstop'),
      stDev: $('#aiStDev'), stOut: $('#aiStOut'), stInt: $('#aiStInt'), stWave: $('#aiStWave'), stRole: $('#aiStRole'),
      ctlQuick: $('#aiCtlQuick'),
      chat: $('#aiChat'), list: $('#aiList'), input: $('#aiInput'),
      btnHR: $('#btnHR'), hrNow: $('#aiHrNow'), hrState: $('#aiHrState'),
      hrDebug: $('#aiHrDebug'), hrDebugBar: $('#aiHrDebugBar'),
      hrDebugRange: $('#aiHrDebugRange'), hrDebugVal: $('#aiHrDebugVal'),
      btnLog: $('#btnAiLog'), logOvl: $('#aiLogOvl'), logBody: $('#aiLogBody'),
      logClose: $('#aiLogClose'), logDone: $('#aiLogDone'),
      btnTurnData: $('#btnTurnData'), turnOvl: $('#aiTurnOvl'), turnMeta: $('#aiTurnMeta'),
      turnBody: $('#aiTurnBody'), turnClose: $('#aiTurnClose'), turnDone: $('#aiTurnDone'), turnCopy: $('#aiTurnCopy'),
      send: $('#aiSend'), stop: $('#aiStop'),
      cfgOvl: $('#aiCfgOvl'), cfgClose: $('#aiCfgClose'), cfgCancel: $('#aiCfgCancel'), cfgSave: $('#aiCfgSave'),
      baseUrl: $('#aiBaseUrl'), path: $('#aiPath'), apiKey: $('#aiApiKey'), showKey: $('#aiShowKey'),
      model: $('#aiModel'), authHeader: $('#aiAuthHeader'), authScheme: $('#aiAuthScheme'),
      temp: $('#aiTemp'), maxTokens: $('#aiMaxTokens'), topP: $('#aiTopP'), timeout: $('#aiTimeout'),
      stream: $('#aiStream'), testBtn: $('#aiTestBtn'), testMsg: $('#aiTestMsg'),
      promptExtra: $('#aiPromptExtra'), promptCount: $('#aiPromptCount'), previewBtn: $('#aiPreviewPrompt'),
      previewMsg: $('#aiPreviewMsg'), preview: $('#aiPromptPreview'),
      ctlEnabled: $('#aiCtlEnabled'), keepRunning: $('#aiKeepRunning'),
      cfgEstop: $('#aiCfgEstop'), cfgResume: $('#aiCfgResume'), exportBtn: $('#aiExport'), clearBtn: $('#aiClear'),
      roleOvl: $('#aiRoleOvl'), roleClose: $('#aiRoleClose'), roleDone: $('#aiRoleDone'),
      roleList: $('#aiRoleList'), rName: $('#aiRName'), rEmoji: $('#aiREmoji'),
      rBackground: $('#aiRBackground'), rAiRole: $('#aiRAiRole'), rUserRole: $('#aiRUserRole'),
      rExtra: $('#aiRExtra'), rSave: $('#aiRSave'), rDup: $('#aiRDup'), rUse: $('#aiRUse'),
      rDel: $('#aiRDel'), rState: $('#aiRState'),
      askOvl: $('#aiAskOvl'), askTitle: $('#aiAskTitle'), askText: $('#aiAskText'),
      askCancel: $('#aiAskCancel'), askOk: $('#aiAskOk')
    };

    this.bind();
    this.device.onUpdate = this.updateDevice.bind(this);
    this.device.onLog = function () {};
    this.conn = new ConnectionUI(this.device, { button: this.el.btnBle, badge: this.el.bleLabel });
    this.loadWaveCatalog();
    this.syncSettingsUI();
    this.renderRoles();
    this.editRole(this.role.id);
    this.updateRoleLabel();
    this.updateDevice();
    this.renderChat();
    try {
      this.hrDebug = localStorage.getItem('tcrate.ai.hrDebug') === '1';
      this.hrDebugBpm = Math.max(40, Math.min(200, Number(localStorage.getItem('tcrate.ai.hrDebugBpm')) || 75));
    } catch (e) { this.hrDebug = false; }
    this.el.hrDebug.checked = this.hrDebug;
    this.el.hrDebugRange.value = String(this.hrDebugBpm);
    this.el.hrDebugVal.textContent = this.hrDebugBpm + ' BPM';
    this.el.hrDebugBar.style.display = this.hrDebug ? 'flex' : 'none';
    if (this.hrDebug) this.startHrDebug();
    this.updateHrUI();
    this.addSys('AI 控制器已就绪。先配置接口，再选择角色；没有连接设备也可以聊天。');
    this.statusTimer = setInterval(function () {
      if (this.device.connected) this.device.requestStatus();
    }.bind(this), 1000);
  }

  bind() {
    var self = this;
    this.el.btnRole.addEventListener('click', function () { self.openRoles(); });
    this.el.btnSettings.addEventListener('click', function () { self.openSettings(); });
    this.el.btnEstop.addEventListener('click', function () { self.estop(); });
    this.el.btnHR.addEventListener('click', function () { self.toggleHeartRate(); });
    this.el.hrDebug.addEventListener('change', function () { self.setHrDebug(!!self.el.hrDebug.checked); });
    this.el.hrDebugRange.addEventListener('input', function () {
      self.hrDebugBpm = Math.max(40, Math.min(200, Number(self.el.hrDebugRange.value) || 75));
      self.el.hrDebugVal.textContent = self.hrDebugBpm + ' BPM';
      try { localStorage.setItem('tcrate.ai.hrDebugBpm', String(self.hrDebugBpm)); } catch (e) { /* ignore */ }
      if (self.hrDebug) self.recordHeartRate(self.hrDebugBpm);
    });
    this.el.btnLog.addEventListener('click', function () { self.el.logOvl.classList.add('open'); self.renderLog(); });
    this.el.btnTurnData.addEventListener('click', function () { self.openTurnData(); });
    this.el.turnClose.addEventListener('click', function () { self.el.turnOvl.classList.remove('open'); });
    this.el.turnDone.addEventListener('click', function () { self.el.turnOvl.classList.remove('open'); });
    this.el.turnOvl.addEventListener('click', function (e) { if (e.target === self.el.turnOvl) self.el.turnOvl.classList.remove('open'); });
    this.el.turnCopy.addEventListener('click', function () { self.copyTurnData(); });
    this.el.logClose.addEventListener('click', function () { self.el.logOvl.classList.remove('open'); });
    this.el.logDone.addEventListener('click', function () { self.el.logOvl.classList.remove('open'); });
    this.el.logOvl.addEventListener('click', function (e) { if (e.target === self.el.logOvl) self.el.logOvl.classList.remove('open'); });
    this.el.send.addEventListener('click', function () { self.sendFromInput(); });
    this.el.stop.addEventListener('click', function () { self.stopGenerate(); });
    this.el.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') self.sendFromInput();
    });
    this.el.ctlQuick.addEventListener('change', function () {
      self.settings.safety.aiControlEnabled = !!self.el.ctlQuick.checked;
      saveAiSettings(self.settings);
      self.el.ctlEnabled.checked = self.settings.safety.aiControlEnabled;
      if (!self.settings.safety.aiControlEnabled) self.stopAiOutput(true);
      self.updateDevice();
    });
    this.el.cfgClose.addEventListener('click', function () { self.closeSettings(); });
    this.el.cfgCancel.addEventListener('click', function () { self.closeSettings(); });
    this.el.cfgSave.addEventListener('click', function () { self.saveSettingsFromUI(); });
    this.el.showKey.addEventListener('change', function () {
      self.el.apiKey.type = self.el.showKey.checked ? 'text' : 'password';
    });
    this.el.testBtn.addEventListener('click', function () { self.testConnection(); });
    this.el.previewBtn.addEventListener('click', function () { self.previewPrompt(); });
    this.el.promptExtra.addEventListener('input', function () { self.updatePromptCount(); });
    this.el.cfgEstop.addEventListener('click', function () { self.estop(); });
    this.el.cfgResume.addEventListener('click', function () { self.resume(); });
    this.el.exportBtn.addEventListener('click', function () { self.exportChat(); });
    this.el.clearBtn.addEventListener('click', function () {
      self.ask('清空对话', '清空当前对话？这不会改变设备输出或角色设置。', '清空', function () {
        self.messages = [];
        self.turnNo = 0;
        self.lastRecord = null;
        self.renderChat();
      });
    });
    this.el.cfgOvl.addEventListener('click', function (e) { if (e.target === self.el.cfgOvl) self.closeSettings(); });
    this.el.roleOvl.addEventListener('click', function (e) { if (e.target === self.el.roleOvl) self.closeRoles(); });
    this.el.askOvl.addEventListener('click', function (e) { if (e.target === self.el.askOvl) self.closeAsk(); });
    this.el.askCancel.addEventListener('click', function () { self.closeAsk(); });
    this.el.askOk.addEventListener('click', function () {
      var fn = self.askCb;
      self.closeAsk();
      if (fn) fn();
    });
    this.el.roleClose.addEventListener('click', function () { self.closeRoles(); });
    this.el.roleDone.addEventListener('click', function () { self.closeRoles(); });
    this.el.roleList.addEventListener('click', function (e) {
      var item = e.target.closest('.aiRoleItem');
      if (item) self.editRole(item.getAttribute('data-id'));
    });
    this.el.rSave.addEventListener('click', function () { self.saveRoleFromUI(); });
    this.el.rDup.addEventListener('click', function () { self.duplicateRole(); });
    this.el.rUse.addEventListener('click', function () { self.useRole(); });
    this.el.rDel.addEventListener('click', function () { self.removeRole(); });
    Array.prototype.forEach.call(document.querySelectorAll('.aiTabs button'), function (b) {
      b.addEventListener('click', function () { self.setTab(b.getAttribute('data-ai-tab')); });
    });
    window.addEventListener('pagehide', function () { self.device.stop(); self.stopHrDebug(); });
  }

  setTab(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.aiTabs button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-ai-tab') === name);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.aiPane'), function (p) {
      p.style.display = p.getAttribute('data-ai-pane') === name ? '' : 'none';
    });
  }

  syncSettingsUI() {
    var a = this.settings.api;
    this.el.baseUrl.value = a.baseUrl || '';
    this.el.path.value = a.path || '/chat/completions';
    this.el.apiKey.value = a.apiKey || '';
    this.el.model.value = a.model || '';
    this.el.authHeader.value = a.authHeader || 'Authorization';
    this.el.authScheme.value = a.authScheme || 'Bearer';
    this.el.temp.value = a.params && a.params.temperature !== undefined && a.params.temperature !== null ? a.params.temperature : '';
    this.el.maxTokens.value = a.params && a.params.maxTokens !== undefined && a.params.maxTokens !== null ? a.params.maxTokens : '';
    this.el.topP.value = a.params && a.params.topP !== undefined && a.params.topP !== null ? a.params.topP : '';
    this.el.timeout.value = a.timeoutMs || 60000;
    this.el.stream.checked = !!a.stream;
    this.el.promptExtra.value = this.settings.prompt.extra || '';
    this.el.ctlEnabled.checked = !!this.settings.safety.aiControlEnabled;
    this.el.keepRunning.checked = !!this.settings.safety.keepRunningWhileWaiting;
    this.el.ctlQuick.checked = !!this.settings.safety.aiControlEnabled;
    this.updatePromptCount();
  }

  collectSettings() {
    var prev = this.settings;
    var num = function (v) {
      var s = String(v === null || v === undefined ? '' : v).trim();
      if (!s) return null;
      var n = Number(s);
      return isFinite(n) ? n : null;
    };
    return {
      v: 1,
      api: {
        baseUrl: this.el.baseUrl.value.trim(),
        path: this.el.path.value.trim() || '/chat/completions',
        apiKey: this.el.apiKey.value.trim(),
        authHeader: this.el.authHeader.value.trim(),
        authScheme: this.el.authScheme.value.trim(),
        model: this.el.model.value.trim(),
        headers: prev.api.headers || {},
        query: prev.api.query || {},
        bodyExtra: prev.api.bodyExtra || {},
        params: {
          temperature: num(this.el.temp.value),
          maxTokens: num(this.el.maxTokens.value),
          topP: num(this.el.topP.value)
        },
        stream: !!this.el.stream.checked,
        timeoutMs: num(this.el.timeout.value) || 60000,
        responsePath: prev.api.responsePath || 'choices.0.message.content',
        streamDeltaPath: prev.api.streamDeltaPath || 'choices.0.delta.content'
      },
      safety: {
        aiControlEnabled: !!this.el.ctlEnabled.checked,
        keepRunningWhileWaiting: !!this.el.keepRunning.checked
      },
      ui: {
        historyLimit: prev.ui.historyLimit || 20,
        roleId: this.settings.ui.roleId || this.role.id
      },
      prompt: { extra: this.el.promptExtra.value }
    };
  }

  openSettings() {
    this.syncSettingsUI();
    this.el.cfgOvl.classList.add('open');
  }

  closeSettings() {
    this.el.cfgOvl.classList.remove('open');
  }

  saveSettingsFromUI() {
    var wasEnabled = !!(this.settings.safety && this.settings.safety.aiControlEnabled);
    this.settings = this.collectSettings();
    saveAiSettings(this.settings);
    if (wasEnabled && !this.settings.safety.aiControlEnabled) this.stopAiOutput(true);
    this.role = getAiRole(this.settings.ui.roleId);
    this.updateRoleLabel();
    this.updateDevice();
    this.closeSettings();
    toast('AI 配置已保存', 'ok');
  }

  updatePromptCount() {
    var n = (this.el.promptExtra.value || '').length;
    this.el.promptCount.textContent = n + ' / 20000';
  }

  previewPrompt() {
    this.loadWaveCatalog();
    var hr = this.buildHrContext(Date.now());
    var sys = buildAiSystem(this.role, this.l3info(), this.el.promptExtra.value, this.waveCatalog, hr.text);
    this.el.preview.textContent = sys;
    this.el.preview.style.display = '';
    this.el.previewMsg.textContent = sys.length + ' 字';
  }

  async testConnection() {
    var temp = this.collectSettings();
    if (!temp.api.baseUrl || !temp.api.model) {
      this.el.testMsg.textContent = '先填接口地址和模型';
      return;
    }
    this.el.testMsg.textContent = '测试中…';
    this.el.testBtn.disabled = true;
    var r = await AiLlm.testConnection(temp);
    this.el.testBtn.disabled = false;
    this.el.testMsg.textContent = r.ok ? ('连接成功，用时 ' + r.ms + ' ms' + (r.empty ? '（模型返回空文本，但接口可用）' : '')) : ('失败：' + r.text);
  }

  log(msg) {
    var line = '[' + formatHrTime(Date.now()) + '] ' + String(msg);
    this.logs.push(line);
    if (this.logs.length > 500) this.logs.shift();
    this.renderLog();
    try { console.log('[AI] ' + msg); } catch (e) { /* ignore */ }
  }

  renderLog() {
    if (this.el.logBody) this.el.logBody.textContent = this.logs.join('\n') || '（暂无日志）';
    if (this.el.logBody) this.el.logBody.scrollTop = this.el.logBody.scrollHeight;
  }

  updateHrUI() {
    var supported = this.hrSupported;
    var connected = this.hrConnected;
    if (this.el.btnHR) {
      this.el.btnHR.textContent = connected ? '❤️ 断开心率' : (supported ? '❤️ 连接心率' : '❤️ 不支持 HR');
    }
    if (this.el.hrNow) this.el.hrNow.textContent = (connected || this.hrDebug) && this.hrLastBpm ? (this.hrLastBpm + ' BPM') : '--';
    if (this.el.hrState) {
      if (this.hrDebug) {
        this.el.hrState.textContent = '调试输入（滑块）';
        this.el.hrState.className = 'aiHrState warn';
      } else {
        this.el.hrState.textContent = connected ? '已连接' : (supported ? '未连接' : '浏览器不支持 Web Bluetooth');
        this.el.hrState.className = 'aiHrState ' + (connected ? 'on' : (supported ? '' : 'warn'));
      }
    }
  }

  toggleHeartRate() {
    if (this.hrDebug) {
      toast('调试心率开启中；先关闭“调试心率”再连接实时手环', 'warn');
      return;
    }
    if (this.hrConnected) {
      this.disconnectHeartRate('用户断开');
    } else {
      this.connectHeartRate();
    }
  }

  setHrDebug(on) {
    this.hrDebug = !!on;
    try { localStorage.setItem('tcrate.ai.hrDebug', this.hrDebug ? '1' : '0'); } catch (e) { /* ignore */ }
    this.el.hrDebugBar.style.display = this.hrDebug ? 'flex' : 'none';
    this.hrSamples = [];
    this.hrLastBpm = 0;
    if (this.hrDebug) {
      if (!this.lastControlBlockParsedAt) this.hrSessionStart = Date.now();
      this.startHrDebug();
      this.log('[HR] 调试心率已开启：使用滑块输入，不读取实时手环');
    } else {
      this.stopHrDebug();
      this.log('[HR] 调试心率已关闭：恢复实时心率输入');
    }
    this.updateHrUI();
  }

  startHrDebug() {
    var self = this;
    this.stopHrDebug();
    this.recordHeartRate(this.hrDebugBpm);
    this.hrDebugTimer = setInterval(function () { self.recordHeartRate(self.hrDebugBpm); }, 1000);
  }

  stopHrDebug() {
    if (this.hrDebugTimer) {
      clearInterval(this.hrDebugTimer);
      this.hrDebugTimer = null;
    }
  }

  async connectHeartRate() {
    if (this.hrDebug) {
      toast('调试心率开启中；先关闭“调试心率”再连接实时手环', 'warn');
      return;
    }
    if (!this.hrSupported) {
      toast('浏览器不支持 Web Bluetooth，或页面不是 HTTPS/localhost', 'error');
      this.log('[HR] 浏览器不支持 Web Bluetooth，无法连接心率手环');
      return;
    }
    if (this.hrConnected) return;
    this.el.hrState.textContent = '选择设备…';
    this.el.hrState.className = 'aiHrState warn';
    this.log('[HR] 请求选择小米手环（标准 HRS 0x180D / 0x2A37）');
    try {
      var device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [HR_SERVICE_UUID] }],
        optionalServices: [HR_SERVICE_UUID]
      });
      var server = await device.gatt.connect();
      var service = await server.getPrimaryService(HR_SERVICE_UUID);
      var ch = await service.getCharacteristic(HR_MEASUREMENT_UUID);
      await ch.startNotifications();
      var self = this;
      ch.addEventListener('characteristicvaluechanged', function (e) { self.handleHrNotification(e); });
      device.addEventListener('gattserverdisconnected', function () { self.onHrDisconnected(); });
      this.hrDevice = device;
      this.hrChar = ch;
      this.hrConnected = true;
      if (this.turnNo === 0 && !this.hrSamples.length && !this.lastControlBlockParsedAt) {
        this.hrSessionStart = Date.now();
      }
      this.updateHrUI();
      this.log('[HR] 已连接：' + (device.name || 'Heart Rate Monitor') + '；开始记录');
      toast('心率手环已连接', 'ok');
    } catch (e) {
      this.hrConnected = false;
      this.updateHrUI();
      this.log('[HR] 连接失败：' + (e && e.message || e));
      toast('心率连接失败：' + (e && e.message || e), 'error');
    }
  }

  disconnectHeartRate(reason) {
    var d = this.hrDevice;
    this.hrDevice = null;
    this.hrChar = null;
    this.hrConnected = false;
    this.updateHrUI();
    if (d && d.gatt && d.gatt.connected) {
      try { d.gatt.disconnect(); } catch (e) { /* ignore */ }
    }
    this.log('[HR] 已断开' + (reason ? '：' + reason : ''));
  }

  onHrDisconnected() {
    this.hrConnected = false;
    this.hrDevice = null;
    this.hrChar = null;
    this.updateHrUI();
    this.log('[HR] 手环连接断开；缓存保留，等待重新连接');
  }

  handleHrNotification(e) {
    if (this.hrDebug) return;
    try {
      var dv = e && e.target ? e.target.value : null;
      if (!dv || typeof dv.getUint8 !== 'function' || dv.byteLength < 2) return;
      var flags = dv.getUint8(0);
      var bpm = (flags & 0x01) ? dv.getUint16(1, true) : dv.getUint8(1);
      if (!isFinite(bpm) || bpm <= 0 || bpm > 300) {
        this.log('[HR] 丢弃异常心率值：' + bpm);
        return;
      }
      this.recordHeartRate(bpm);
    } catch (err) {
      this.log('[HR] 解析通知失败：' + (err && err.message || err));
    }
  }

  recordHeartRate(bpm) {
    var v = Number(bpm);
    if (!isFinite(v) || v <= 0 || v > 300) return;
    this.hrSamples.push({ ts: Date.now(), bpm: Math.round(v * 10) / 10 });
    if (this.hrSamples.length > 20000) this.hrSamples.shift();
    this.hrLastBpm = Math.round(v);
    this.updateHrUI();
  }

  buildHrContext(tNow) {
    tNow = Number(tNow) || Date.now();
    var tStart = this.lastControlBlockParsedAt || this.hrSessionStart || tNow;
    if (tStart > tNow) tStart = tNow;
    var first = !this.lastControlBlockParsedAt;
    var dur = tNow - tStart;
    var split = dur > 60000;
    var sorted = this.hrSamples.slice().sort(function (a, b) { return a.ts - b.ts; });
    var raw = [];
    var firstRange = null, lastRange = null;

    function inRange(a, b) {
      return sorted.filter(function (s) { return s.ts >= a && s.ts <= b; });
    }
    function uniq(arr) {
      var m = {};
      arr.forEach(function (s) { m[s.ts] = s; });
      return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return a.ts - b.ts; });
    }

    if (split) {
      var fs = tStart, fe = tStart + 30000;
      var ls = tNow - 30000, le = tNow;
      firstRange = { start: fs, end: fe };
      lastRange = { start: ls, end: le };
      raw = uniq(inRange(fs, fe).concat(inRange(ls, le)));
    } else {
      raw = uniq(inRange(tStart, tNow));
    }

    var maxSamples = 300;
    var chosen = raw;
    var summaryNote = '';
    if (raw.length > maxSamples) {
      chosen = [];
      var step = raw.length / maxSamples;
      var seen = {};
      for (var i = 0; i < maxSamples; i++) {
        var idx = Math.min(raw.length - 1, Math.floor(i * step));
        if (seen[idx]) continue;
        seen[idx] = 1;
        chosen.push(raw[idx]);
      }
      if (chosen[chosen.length - 1] !== raw[raw.length - 1]) chosen.push(raw[raw.length - 1]);
      summaryNote = '原始 ' + raw.length + ' 条，已等间隔抽取 ' + chosen.length + ' 条（均保留原始时间点）。';
    }

    var modeText = split ? '首尾30秒模式' : '完整区间';
    var lines = [];
    lines.push('[实时心率数据]');
    lines.push('模式：' + modeText);
    lines.push('总体范围：' + formatHrTime(tStart) + ' ~ ' + formatHrTime(tNow));
    if (split) {
      lines.push('首段：' + formatHrTime(firstRange.start) + ' ~ ' + formatHrTime(firstRange.end));
      lines.push('尾段：' + formatHrTime(lastRange.start) + ' ~ ' + formatHrTime(lastRange.end));
    }
    lines.push('首次对话：' + (first ? '是（起始时间为心率采集会话开始）' : '否（起始时间为上一轮控制块解析成功时刻）'));
    lines.push('心率设备：' + ((this.hrConnected || this.hrDebug) ? '已连接' : (this.hrSupported ? '未连接' : '浏览器不支持 Web Bluetooth')));
    var sampleText = chosen.map(function (s) {
      return '{time:"' + formatHrTime(s.ts) + '",bpm:' + s.bpm + '}';
    }).join(', ');
    lines.push('采样：[' + sampleText + ']');
    if (summaryNote) lines.push('采样摘要：' + summaryNote);
    if (!chosen.length) {
      lines.push('说明：' + (split
        ? '无可用心率数据；本次仅提供首尾30秒，中间数据未提供且已作废。'
        : '无可用心率数据。'));
    } else if (split) {
      lines.push('说明：本次仅提供首尾30秒，中间数据未提供且已作废。');
    } else {
      lines.push('说明：本次提供完整数据。');
    }
    if (chosen.length) {
      lines.push('提示：本轮存在有效心率数据；请在下一步控制中结合心率变化趋势，用户口头反馈优先。');
    } else {
      lines.push('提示：本轮没有有效心率数据；不要猜测、编造或假设心率。');
    }
    return {
      text: lines.join('\n'), mode: modeText, first: first,
      tStart: tStart, tNow: tNow, rawCount: raw.length, count: chosen.length,
      firstRange: firstRange, lastRange: lastRange
    };
  }

  cleanupHr(hr) {
    if (!hr) return 0;
    var before = this.hrSamples.length;
    this.hrSamples = this.hrSamples.filter(function (s) {
      return s.ts < hr.tStart || s.ts > hr.tNow;
    });
    var removed = before - this.hrSamples.length;
    this.log('[HR] 清理：删除 [' + formatHrTime(hr.tStart) + ' ~ ' + formatHrTime(hr.tNow) + '] 内 ' + removed + ' 条（剩余 ' + this.hrSamples.length + ' 条）');
    return removed;
  }

  updateRoleLabel() {
    this.el.stRole.textContent = (this.role.emoji || '') + ' ' + (this.role.name || '—');
  }

  updateDevice() {
    var d = this.device;
    var b = this.el.bleLabel;
    if (d.connecting) { b.className = 'badge busy'; b.textContent = '连接中…'; }
    else if (d.connected) { b.className = 'badge on'; b.textContent = '已连接'; }
    else { b.className = 'badge off'; b.textContent = '未连接'; }
    if (d.estopLatched) this.latched = true;
    if (!d.connected || this.latched) {
      this.stopAiWaveTimer();
      this.outputOn = false;
      this.intensity = 0;
    }
    this.el.stDev.textContent = d.connected ? '已连接' : '未连接';
    this.el.stOut.textContent = this.outputOn
      ? ('进行中' + (d.currentSpm ? ' · ' + Math.round(d.currentSpm) + ' SPM' : ''))
      : '停止';
    this.el.stInt.textContent = Math.round(this.intensity) + '%';
    if (this.el.stWave) this.el.stWave.textContent = this.waveName || '—';
    this.el.stRole.textContent = (this.role.emoji || '') + ' ' + (this.role.name || '—');
  }

  l3info() {
    return {
      connected: this.device.connected,
      outputOn: this.outputOn,
      intensity: this.intensity,
      waveName: this.waveName,
      turnNo: this.turnNo + 1,
      latched: this.latched || this.device.estopLatched,
      lastGate: this.lastGate
    };
  }

  isLatched() {
    return !!(this.latched || this.device.estopLatched);
  }

  addSys(text) {
    this.messages.push({ role: 'sys', text: text, ts: Date.now() });
    this.renderChat();
  }

  pushMessage(m) {
    m.ts = Date.now();
    this.messages.push(m);
    this.renderChat();
    return m;
  }

  renderChat() {
    var list = this.el.list;
    if (!list) return;
    list.innerHTML = '';
    var self = this;
    this.messages.forEach(function (m) {
      var wrap = document.createElement('div');
      wrap.className = 'aiMsg ' + m.role;
      var bubble = document.createElement('div');
      bubble.className = 'aiBubble';
      bubble.textContent = m.role === 'assistant' && !m.text && m.streaming ? '…' : (m.text || '（没有正文）');
      wrap.appendChild(bubble);
      if (m.role === 'assistant' && m.record) {
        var meta = document.createElement('div');
        meta.className = 'aiMeta';
        var rec = m.record;
        if (rec.ctrl) {
          var badge = document.createElement('span');
          badge.className = 'aiCtrlBadge ' + (rec.gate && rec.gate.status === 'applied' ? 'ok' : (rec.gate && rec.gate.status === 'display-only' ? 'warn' : 'err'));
          var text = 'AI ' + rec.ctrl.intensity + '%' + (rec.ctrl.waveKey ? ' · ' + rec.ctrl.waveKey : '');
          if (rec.gate) {
            text += ' · ' + (rec.gate.status === 'applied' ? '已下发' : (rec.gate.status === 'display-only' ? '仅显示' : '未生效'));
            if (rec.gate.code === 'no-ble') text += '（未连接）';
            if (rec.gate.code === 'latched') text += '（急停）';
            if (rec.gate.code === 'ai-off') text += '（AI 控制关闭）';
          }
          badge.textContent = text;
          if (rec.gate && rec.gate.reason) badge.title = rec.gate.reason;
          meta.appendChild(badge);
        } else if (rec.errors && rec.errors.length) {
          var nb = document.createElement('span');
          nb.className = 'aiCtrlBadge warn';
          nb.textContent = '无有效控制';
          nb.title = rec.errors[0].code || '';
          meta.appendChild(nb);
        }
        if (rec.hint) {
          var hb = document.createElement('span');
          hb.className = 'aiHintBadge';
          hb.textContent = '“' + rec.hint + '”';
          meta.appendChild(hb);
        }
        wrap.appendChild(meta);
        if (rec.branches && rec.branches.length && !m.streaming) {
          var br = document.createElement('div');
          br.className = 'aiBranches';
          rec.branches.forEach(function (t) {
            var btn = document.createElement('button');
            btn.className = 'aiBranch';
            btn.textContent = t;
            btn.addEventListener('click', function () { self.sendText(t, true); });
            br.appendChild(btn);
          });
          wrap.appendChild(br);
        }
      }
      list.appendChild(wrap);
    });
    this.scrollChat();
  }

  scheduleRender() {
    if (this.renderTimer) return;
    var self = this;
    this.renderTimer = setTimeout(function () {
      self.renderTimer = null;
      self.renderChat();
    }, 60);
  }

  scrollChat() {
    var c = this.el.chat;
    if (c) c.scrollTop = c.scrollHeight;
  }

  sendFromInput() {
    var t = this.el.input.value;
    this.el.input.value = '';
    this.sendText(t, false);
  }

  buildMessages(hrBlock) {
    var sys = buildAiSystem(this.role, this.l3info(), this.settings.prompt.extra, this.waveCatalog, hrBlock);
    var limit = Math.max(1, parseInt(this.settings.ui.historyLimit, 10) || 20);
    var hist = this.messages.filter(function (m) {
      return m.role !== 'sys' && !m.streaming;
    }).slice(-limit * 2);
    var out = [{ role: 'system', content: sys }];
    hist.forEach(function (m) {
      out.push({
        role: m.role,
        content: m.role === 'assistant' ? (m.raw || m.text) : m.text
      });
    });
    return out;
  }

  async sendText(text, viaBranch) {
    if (this.streaming) { toast('还在生成中…'); return; }
    var t = String(text === null || text === undefined ? '' : text).trim();
    if (!t) return;
    var c = this.settings;
    if (!String(c.api.baseUrl || '').trim() || !String(c.api.model || '').trim()) {
      this.openSettings();
      toast('先配置接口地址和模型', 'error');
      return;
    }
    this.pushMessage({ role: 'user', text: t, viaBranch: !!viaBranch });

    if (!c.safety.keepRunningWhileWaiting && this.outputOn) {
      this.stopAiOutput(true);
      this.lastGate = '等待中已停止';
      this.updateDevice();
    }

    this.loadWaveCatalog();
    var hr = this.buildHrContext(Date.now());
    this.pendingHr = hr;
    this.log('[HR] 请求注入：模式=' + hr.mode + '，范围=[' + formatHrTime(hr.tStart) + ' ~ ' + formatHrTime(hr.tNow) + ']，原始=' + hr.rawCount + '，注入=' + hr.count);
    var msgs = this.buildMessages(hr.text);
    var reqForView = AiLlm.buildRequest(c, msgs, {});
    this.lastTurnData = {
      at: Date.now(), url: reqForView.url, model: reqForView.body.model,
      stream: !!reqForView.stream, requestBody: JSON.parse(JSON.stringify(reqForView.body)),
      hrText: hr.text, hrMeta: { mode: hr.mode, count: hr.count, rawCount: hr.rawCount, tStart: hr.tStart, tNow: hr.tNow },
      status: 'sending'
    };
    this.streaming = true;
    this.draft = { raw: '', record: null };
    var assistant = { role: 'assistant', text: '', raw: '', streaming: true, record: null };
    this.pushMessage(assistant);
    this.el.send.disabled = true;
    this.el.stop.disabled = false;
    this.abortCtl = new AbortController();

    var self = this;
    try {
      var out = await AiLlm.send(c, msgs, {
        signal: this.abortCtl.signal,
        onDelta: function (delta) {
          if (!self.draft) return;
          self.draft.raw += delta;
          var r = parseAiReply(self.draft.raw, { resolveWave: self.resolveAiWave.bind(self) });
          self.draft.record = r;
          assistant.raw = self.draft.raw;
          assistant.text = r.visible;
          assistant.record = r;
          assistant.streaming = true;
          self.scheduleRender();
        }
      });
      if (this.lastTurnData) {
        this.lastTurnData.status = 'ok';
        this.lastTurnData.responseRaw = out.text;
        this.lastTurnData.ms = out.ms;
        this.lastTurnData.usage = out.usage || null;
        this.lastTurnData.finishedAt = Date.now();
      }
      this.cleanupHr(hr);
      this.pendingHr = null;
      var rec = parseAiReply(out.text, { resolveWave: this.resolveAiWave.bind(this) });
      if (this.lastTurnData) {
        this.lastTurnData.parsed = rec;
        this.lastTurnData.gate = rec.gate;
      }
      if (rec.ctrl) {
        this.lastControlBlockParsedAt = Date.now();
        this.log('[HR] 控制块解析成功，lastControlBlockParsedAt 已更新');
      }
      assistant.raw = out.text;
      assistant.text = rec.visible;
      assistant.record = rec;
      assistant.streaming = false;
      rec.gate = this.applyControl(rec);
      if (this.lastTurnData) this.lastTurnData.gate = rec.gate;
      this.turnNo++;
      this.lastRecord = rec;
      this.lastGate = rec.gate.status;
      this.updateDevice();
      this.renderChat();
    } catch (e) {
      if (this.lastTurnData) {
        this.lastTurnData.status = 'error';
        this.lastTurnData.error = e && e.AiClassified ? e.AiClassified.text : (e && e.message || String(e));
        if (assistant.raw) this.lastTurnData.responseRaw = assistant.raw;
        this.lastTurnData.finishedAt = Date.now();
      }
      this.log('[HR] 发送失败，保留本区间心率缓存');
      assistant.streaming = false;
      assistant.text = '（生成失败）';
      assistant.record = null;
      this.addSys('⚠ ' + (e && e.AiClassified ? e.AiClassified.text : (e && e.message || e)));
      this.renderChat();
    } finally {
      this.streaming = false;
      this.draft = null;
      this.pendingHr = null;
      this.abortCtl = null;
      this.el.send.disabled = false;
      this.el.stop.disabled = true;
      this.renderChat();
    }
  }

  applyControl(rec) {
    if (!rec.ctrl) {
      return { status: 'none', code: rec.errors && rec.errors[0] ? rec.errors[0].code : 'no-block', reason: '本条没有有效控制信息（设备保持原状）' };
    }
    if (this.isLatched()) {
      return { status: 'rejected', code: 'latched', reason: '已急停：本条控制未生效，需要用户手动解除' };
    }
    if (!this.settings.safety.aiControlEnabled) {
      return { status: 'display-only', code: 'ai-off', reason: 'AI 控制已关闭：本条只显示不执行' };
    }
    if (!this.device.connected) {
      return { status: 'display-only', code: 'no-ble', reason: '设备未连接：本条控制未发到设备' };
    }
    if (rec.ctrl.on) {
      if (!rec.ctrl.wave) {
        return { status: 'rejected', code: 'missing-wave', reason: '开启输出时必须给出可用波形' };
      }
      var changed = !this.wave || this.waveId !== (rec.ctrl.wave.aiId || rec.ctrl.waveKey);
      this.wave = rec.ctrl.wave;
      this.waveName = rec.ctrl.waveKey || rec.ctrl.wave.name || '';
      this.waveId = rec.ctrl.wave.aiId || rec.ctrl.waveKey || '';
      this.intensity = rec.ctrl.intensity;
      this.outputOn = true;
      if (changed || !this.waveTimer) this.startAiWaveTimer();
      this.tickAiWave();
      return { status: 'applied', code: 'ok', reason: '' };
    }
    this.stopAiWaveTimer();
    this.outputOn = false;
    this.intensity = 0;
    this.device.stop();
    return { status: 'applied', code: 'ok', reason: '' };
  }

  loadWaveCatalog() {
    var raw = listWaves();
    var used = {};
    var norm = function (s) {
      return String(s || '').replace(/[\uFF01-\uFF5E]/g, function (c) {
        return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
      }).replace(/[\s\u3000\u00A0]+/g, '').toLowerCase();
    };
    this.waveCatalog = raw.map(function (w) {
      var base = w.name || '未命名波形';
      var disp = base, n = 2, k = norm(disp);
      while (used[k]) { disp = base + ' (' + (n++) + ')'; k = norm(disp); }
      used[k] = 1;
      return {
        id: w.id, name: base, display: disp, duration: w.duration,
        points: w.points || 0, builtin: !!w.builtin
      };
    });
  }

  resolveAiWave(nameOrId) {
    var raw = String(nameOrId === null || nameOrId === undefined ? '' : nameOrId);
    var norm = function (s) {
      return String(s || '').replace(/[\uFF01-\uFF5E]/g, function (c) {
        return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
      }).replace(/[\s\u3000\u00A0]+/g, '').toLowerCase();
    };
    var k = norm(raw);
    var hit = this.waveCatalog.find(function (w) {
      return norm(w.display) === k || norm(w.name) === k || w.id === raw;
    });
    if (!hit) return null;
    var wave = loadWave(hit.id);
    if (!wave) return null;
    wave.aiId = hit.id;
    wave.aiDisplay = hit.display;
    return wave;
  }

  startAiWaveTimer() {
    var self = this;
    this.stopAiWaveTimer();
    this.waveStart = performance.now();
    this.waveTimer = setInterval(function () { self.tickAiWave(); }, 50);
  }

  stopAiWaveTimer() {
    if (this.waveTimer) {
      clearInterval(this.waveTimer);
      this.waveTimer = null;
    }
  }

  tickAiWave() {
    if (!this.outputOn || !this.wave || !this.device.connected || this.isLatched()) return;
    var elapsed = (performance.now() - this.waveStart) / 1000;
    var sample = this.wave.sample(elapsed % this.wave.duration);
    var demand = Math.max(0, Math.min(1, sample * (this.intensity / 100)));
    this.device.sendIntensity(demand);
  }

  stopAiOutput(sendStop) {
    this.stopAiWaveTimer();
    this.outputOn = false;
    this.intensity = 0;
    if (sendStop) this.device.stop();
    this.updateDevice();
  }

  stopGenerate() {
    if (this.abortCtl) {
      try { this.abortCtl.abort(); } catch (e) { /* ignore */ }
    }
  }

  estop() {
    this.latched = true;
    this.stopAiWaveTimer();
    this.outputOn = false;
    this.intensity = 0;
    this.lastGate = '急停';
    this.device.estop();
    this.updateDevice();
    toast('已发送急停', 'warn');
  }

  resume() {
    this.latched = false;
    this.device.clearEstop();
    this.lastGate = '已解除';
    this.updateDevice();
    toast('已解除急停', 'ok');
  }

  openRoles() {
    this.renderRoles();
    this.editRole(this.editRoleId || this.role.id);
    this.el.roleOvl.classList.add('open');
  }

  closeRoles() {
    this.el.roleOvl.classList.remove('open');
  }

  renderRoles() {
    var all = listAiRoles();
    var self = this;
    var html = '';
    all.forEach(function (r) {
      html += '<div class="aiRoleItem' + (r.id === self.editRoleId ? ' on' : '') + '" data-id="' + r.id + '">' +
        '<div>' + (r.emoji || '🎭') + ' ' + escapeHtml(r.name || '未命名') + '</div>' +
        '<div class="aiRoleSub">' + (isBuiltinAiRole(r.id) ? '内置 · 只读' : '自定义') + (r.id === self.role.id ? ' · 当前' : '') + '</div></div>';
    });
    this.el.roleList.innerHTML = html;
  }

  editRole(id) {
    var all = listAiRoles();
    var r = all.find(function (x) { return x.id === id; }) || all[0];
    if (!r) return;
    this.editRoleId = r.id;
    var readOnly = isBuiltinAiRole(r.id);
    this.el.rName.value = r.name || '';
    this.el.rEmoji.value = r.emoji || '🎭';
    this.el.rBackground.value = r.background || '';
    this.el.rAiRole.value = r.aiRole || '';
    this.el.rUserRole.value = r.userRole || '';
    this.el.rExtra.value = r.extra || '';
    [this.el.rName, this.el.rEmoji, this.el.rBackground, this.el.rAiRole, this.el.rUserRole, this.el.rExtra].forEach(function (el) {
      el.readOnly = readOnly;
    });
    this.el.rSave.disabled = readOnly;
    this.el.rDel.disabled = readOnly;
    this.el.rState.textContent = readOnly ? '内置角色只读，可点“另存副本”后编辑。' : '自定义角色，可保存、使用或删除。';
    this.renderRoles();
  }

  roleFromUI() {
    return {
      id: this.editRoleId,
      name: this.el.rName.value.trim() || '未命名角色',
      emoji: this.el.rEmoji.value.trim() || '🎭',
      background: this.el.rBackground.value,
      aiRole: this.el.rAiRole.value,
      userRole: this.el.rUserRole.value,
      extra: this.el.rExtra.value
    };
  }

  saveRoleFromUI() {
    if (isBuiltinAiRole(this.editRoleId)) {
      toast('内置角色只读，请先用“另存副本”', 'error');
      return;
    }
    var r = saveAiRole(this.roleFromUI());
    this.editRoleId = r.id;
    this.el.rState.textContent = '已保存。';
    this.renderRoles();
    toast('角色已保存', 'ok');
  }

  duplicateRole() {
    var r = this.roleFromUI();
    r.id = newAiRoleId();
    r.name = (r.name || '未命名') + ' 副本';
    var saved = saveAiRole(r);
    this.editRoleId = saved.id;
    this.editRole(saved.id);
    toast('已另存为自定义角色', 'ok');
  }

  useRole() {
    var id = this.editRoleId;
    var r = getAiRole(id);
    this.settings.ui.roleId = r.id;
    saveAiSettings(this.settings);
    this.role = r;
    this.updateRoleLabel();
    this.renderRoles();
    toast('已切换角色：' + r.name, 'ok');
  }

  removeRole() {
    var id = this.editRoleId;
    if (isBuiltinAiRole(id)) { toast('内置角色不能删除', 'error'); return; }
    var self = this;
    this.ask('删除角色', '删除这个自定义角色？', '删除', function () {
      deleteAiRole(id);
      if (self.settings.ui.roleId === id) {
        self.settings.ui.roleId = 'ai-role-gentle';
        saveAiSettings(self.settings);
        self.role = getAiRole('ai-role-gentle');
      }
      self.editRole(self.role.id);
      self.renderRoles();
      self.updateRoleLabel();
    });
  }

  ask(title, text, okLabel, fn) {
    this.el.askTitle.textContent = title || '确认';
    this.el.askText.textContent = text || '';
    this.el.askOk.textContent = okLabel || '确定';
    this.askCb = fn;
    this.el.askOvl.classList.add('open');
  }

  closeAsk() {
    this.el.askOvl.classList.remove('open');
    this.askCb = null;
  }

  openTurnData() {
    this.renderTurnData();
    this.el.turnOvl.classList.add('open');
  }

  turnDataText() {
    var d = this.lastTurnData;
    if (!d) return '还没有发送过对话。';
    var lines = [];
    lines.push('=== 本轮真实请求 ===');
    lines.push('发送时间：' + formatHrTime(d.at));
    lines.push('接口：' + d.url);
    lines.push('模型：' + d.model);
    lines.push('流式：' + (d.stream ? '是' : '否'));
    lines.push('状态：' + ({ sending: '发送中', ok: '已返回', error: '失败' }[d.status] || d.status));
    if (d.ms !== undefined) lines.push('耗时：' + d.ms + ' ms');
    if (d.finishedAt) lines.push('完成时间：' + formatHrTime(d.finishedAt));
    if (d.turnNo !== undefined) lines.push('回合：' + d.turnNo);
    lines.push('');
    lines.push('=== 实际请求 body（API 密钥不在 body；此视图不显示密钥） ===');
    lines.push(JSON.stringify(d.requestBody, null, 2));
    lines.push('');
    lines.push('=== 本轮心率上下文 ===');
    lines.push(d.hrText || '（无）');
    lines.push('');
    lines.push('=== AI 原文 ===');
    lines.push(d.responseRaw !== undefined ? d.responseRaw : '（尚未返回）');
    lines.push('');
    lines.push('=== 控制块解析结果 ===');
    if (d.parsed) {
      var p = d.parsed;
      lines.push('hasBlock=' + !!p.hasBlock + '；visible=' + JSON.stringify(p.visible || ''));
      if (p.ctrl) {
        lines.push('ctrl.on=' + p.ctrl.on + '；ctrl.wave=' + (p.ctrl.waveKey || '') +
          '；ctrl.intensity=' + p.ctrl.intensity);
      } else {
        lines.push('ctrl=null');
      }
      lines.push('hint=' + JSON.stringify(p.hint || ''));
      lines.push('branches=' + JSON.stringify(p.branches || []));
      lines.push('errors=' + JSON.stringify(p.errors || []));
      lines.push('gate=' + JSON.stringify(d.gate || null));
    } else {
      lines.push('（还没有解析结果）');
    }
    if (d.error) {
      lines.push('');
      lines.push('=== 错误 ===');
      lines.push(String(d.error));
    }
    lines.push('');
    lines.push('=== 用量 ===');
    lines.push(JSON.stringify(d.usage || null, null, 2));
    return lines.join('\n');
  }

  renderTurnData() {
    var d = this.lastTurnData;
    if (!d) {
      this.el.turnMeta.textContent = '还没有发送过对话。';
      this.el.turnBody.textContent = '还没有发送过对话。';
      return;
    }
    this.el.turnMeta.innerHTML = '本轮：' + formatHrTime(d.at) + ' · 状态：' +
      ({ sending: '发送中', ok: '已返回', error: '失败' }[d.status] || d.status) +
      ' · 密钥不显示（API 密钥在请求头中，不在 body）';
    this.el.turnBody.textContent = this.turnDataText();
    this.el.turnBody.scrollTop = 0;
  }

  copyTurnData() {
    var text = this.turnDataText();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('本轮真实数据已复制', 'ok'); });
    } else {
      toast('当前浏览器不支持复制', 'error');
    }
  }

  exportChat() {
    var lines = ['# AI 控制器 · 对话记录', '', '导出时间：' + new Date().toLocaleString(), ''];
    this.messages.forEach(function (m) {
      if (m.role === 'user') lines.push('## 我', '', m.text, '');
      else if (m.role === 'assistant') {
        lines.push('## AI', '', m.text || '（没有正文）', '');
        if (m.record && m.record.ctrl) {
          lines.push('> 控制：' + (m.record.ctrl.on ? ('强度 ' + m.record.ctrl.intensity + '%') : '停止') +
            (m.record.gate ? ' · ' + m.record.gate.status : '') +
            (m.record.hint ? ' · ' + m.record.hint : ''), '');
        }
        if (m.record && m.record.branches && m.record.branches.length) {
          lines.push('> 选项：' + m.record.branches.join(' / '), '');
        }
      } else if (m.role === 'sys') lines.push('> ' + m.text, '');
    });
    var blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    a.download = 'ai-controler-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.md';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) { } }, 0);
  }
}

function formatHrTime(ts) {
  var d = new Date(ts);
  function p(n) { return (n < 10 ? '0' : '') + n; }
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
    p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + '.' +
    String(d.getMilliseconds()).padStart(3, '0');
}

function escapeHtml(s) {
  return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
