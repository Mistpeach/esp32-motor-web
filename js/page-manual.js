import { Device } from './device.js';
import { ConnectionUI } from './connui.js';
import { $, toast } from './util.js';

export class ManualPage {
  constructor() {
    this.device = new Device();
    this.value = 0;
    this.el = {
      btnBle: $('#btnBle'), bleLabel: $('#bleLabel'),
      slider: $('#manualSlider'), value: $('#manualValue'),
      max: $('#manualMax'), deviceMax: $('#deviceMax'),
      btnSend: $('#btnSend'), btnStop: $('#btnStop'),
      btnEstop: $('#btnEstop'), btnClearEstop: $('#btnClearEstop'),
      log: $('#manualLog')
    };
    this.bind();
    this.device.onUpdate = this.update.bind(this);
    this.device.onLog = this.log.bind(this);
    this.conn = new ConnectionUI(this.device, { button: this.el.btnBle, badge: this.el.bleLabel });
    this.update();
    this.log('手动测试页面已启动。');
  }

  bind() {
    var self = this;
    this.el.slider.addEventListener('input', function () {
      self.value = Number(self.el.slider.value) || 0;
      self.el.value.textContent = String(self.value);
      self.device.sendIntensity(self.value / Math.max(1, self.device.caps.max));
    });
    this.el.btnSend.addEventListener('click', function () {
      self.device.sendIntensity(self.value / Math.max(1, self.device.caps.max));
      toast('目标 ' + self.value + ' SPM');
    });
    this.el.btnStop.addEventListener('click', function () { self.stop(); });
    this.el.btnEstop.addEventListener('click', function () {
      self.device.estop();
      self.setValue(0);
      toast('已发送急停', 'ok');
    });
    this.el.btnClearEstop.addEventListener('click', function () {
      self.device.clearEstop();
      toast('已发送解除急停');
    });
    Array.prototype.forEach.call(document.querySelectorAll('.presets button'), function (b) {
      b.addEventListener('click', function () {
        var pct = Number(b.getAttribute('data-pct')) || 0;
        var max = self.safeMax();
        var v = Math.round(max * pct / 100);
        self.setValue(v);
        self.device.sendIntensity(v / Math.max(1, self.device.caps.max));
      });
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') self.stop();
    });
    window.addEventListener('pagehide', function () { self.device.stop(); });
  }

  safeMax() {
    return Math.max(1, Math.round(this.device.caps.max));
  }

  setValue(v) {
    var max = this.safeMax();
    this.value = Math.max(0, Math.min(max, Math.round(v)));
    this.el.slider.value = String(this.value);
    this.el.value.textContent = String(this.value);
  }

  stop() {
    this.device.stop();
    this.setValue(0);
    this.el.value.textContent = '0';
  }

  updateLimits() {
    var max = this.safeMax();
    this.el.slider.max = String(max);
    this.el.max.textContent = String(max);
    this.el.deviceMax.textContent = String(Math.round(this.device.caps.max));
    if (this.value > max) this.stop();
  }

  update() {
    this.el.deviceMax.textContent = String(Math.round(this.device.caps.max));
    this.updateLimits();
  }

  log(msg, kind) {
    if (!this.el.log) return;
    var d = document.createElement('div');
    if (kind === 'error') d.className = 'logErr';
    else if (kind === 'warn') d.className = 'logWarn';
    d.textContent = msg;
    this.el.log.appendChild(d);
    while (this.el.log.childNodes.length > 160) this.el.log.removeChild(this.el.log.firstChild);
    this.el.log.scrollTop = this.el.log.scrollHeight;
  }
}
