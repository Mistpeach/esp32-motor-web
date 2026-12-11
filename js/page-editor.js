import { Wave, WaveEditor, preset } from './wave.js';
import { listWaves, loadWave, lastWaveId, setLastWaveId, saveWave, deleteWave, duplicateWave } from './library.js';
import { $, toast, downloadText, pickFile, readFileText } from './util.js';

export class EditorPage {
  constructor() {
    this.currentId = '';
    this.dirty = false;
    this.el = {
      btnLib: $('#btnLib'), libClose: $('#libClose'), sidebar: $('#sidebar'),
      backdrop: $('#drawerBackdrop'), libList: $('#libList'), libSearch: $('#libSearch'),
      libCount: $('#libCount'),
      btnNew: $('#btnNew'), btnUndo: $('#btnUndo'), btnRedo: $('#btnRedo'),
      btnSave: $('#btnSave'), btnCopy: $('#btnCopy'), btnDel: $('#btnDel'),
      btnExport: $('#btnExport'), btnImport: $('#btnImport'), btnJson: $('#btnJson'),
      jsonPane: $('#jsonPane'), jsonText: $('#jsonText'), btnApplyJson: $('#btnApplyJson'),
      waveName: $('#waveName'), waveDuration: $('#waveDuration'), waveMode: $('#waveMode'),
      canvas: $('#waveCanvas'), pointCount: $('#pointCount'), dirtyLabel: $('#dirtyLabel'),
      cursorInfo: $('#cursorInfo')
    };
    this.editor = new WaveEditor(this.el.canvas, {});
    this.editor.onChange = this.onEditorChange.bind(this);
    this.bind();
    this.buildConfirm();
    this.loadInitial();
  }

  bind() {
    var self = this;
    this.el.btnLib.addEventListener('click', function () { self.openLib(true); });
    this.el.libClose.addEventListener('click', function () { self.openLib(false); });
    this.el.backdrop.addEventListener('click', function () { self.openLib(false); });
    this.el.libSearch.addEventListener('input', function () { self.renderLib(); });
    this.el.btnNew.addEventListener('click', function () { self.newWave(); });
    this.el.btnUndo.addEventListener('click', function () { self.editor.undo(); });
    this.el.btnRedo.addEventListener('click', function () { self.editor.redo(); });
    this.el.btnSave.addEventListener('click', function () { self.save(false); });
    this.el.btnCopy.addEventListener('click', function () { self.save(true); });
    this.el.btnDel.addEventListener('click', function () { self.remove(); });
    this.el.btnExport.addEventListener('click', function () { self.exportJson(); });
    this.el.btnImport.addEventListener('click', function () { self.importJson(); });
    this.el.btnJson.addEventListener('click', function () { self.toggleJson(); });
    this.el.btnApplyJson.addEventListener('click', function () { self.applyJson(); });
    this.el.waveName.addEventListener('input', function () {
      self.editor.wave.name = self.el.waveName.value || '未命名波形';
      self.markDirty();
    });
    this.el.waveDuration.addEventListener('change', function () { self.editor.setDuration(Number(self.el.waveDuration.value)); });
    this.el.waveMode.addEventListener('change', function () { self.editor.setMode(self.el.waveMode.value); });
    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') self.openLib(false);
    });
  }

  buildConfirm() {
    var ovl = document.createElement('div');
    ovl.className = 'confirmOvl';
    ovl.innerHTML = '<div class="confirmBox"><div class="confirmHead"><span class="confirmTitle">确认</span><button class="confirmClose">×</button></div>' +
      '<div class="confirmBody"></div><div class="confirmFoot"><button class="confirmCancel btn small">取消</button><button class="confirmOk btn primary small">确定</button></div></div>';
    document.body.appendChild(ovl);
    this.confirmOvl = ovl;
    this.confirmTitle = ovl.querySelector('.confirmTitle');
    this.confirmBody = ovl.querySelector('.confirmBody');
    this.confirmOk = ovl.querySelector('.confirmOk');
    var self = this;
    ovl.addEventListener('click', function (e) { if (e.target === ovl) self.closeConfirm(); });
    ovl.querySelector('.confirmClose').addEventListener('click', function () { self.closeConfirm(); });
    ovl.querySelector('.confirmCancel').addEventListener('click', function () { self.closeConfirm(); });
    this.confirmOk.addEventListener('click', function () {
      var fn = self._onConfirm;
      self.closeConfirm();
      if (fn) fn();
    });
    window.addEventListener('keydown', function (e) { if (e.key === 'Escape') self.closeConfirm(); });
  }

  ask(title, text, okLabel, onOk) {
    this.confirmTitle.textContent = title || '确认';
    this.confirmBody.textContent = text || '';
    this.confirmOk.textContent = okLabel || '确定';
    this._onConfirm = onOk;
    this.confirmOvl.classList.add('open');
  }

  closeConfirm() {
    if (this.confirmOvl) this.confirmOvl.classList.remove('open');
    this._onConfirm = null;
  }

  loadInitial() {
    var id = lastWaveId();
    var w = id ? loadWave(id) : null;
    if (!w) w = preset('sine');
    this.currentId = w ? id : '';
    this.loadWave(w, this.currentId);
  }

  loadWave(w, id) {
    this.currentId = id || '';
    this.editor.setWave(w);
    this.editor.setMaxSpm(180);
    this.el.waveName.value = w.name || '未命名波形';
    this.el.waveDuration.value = w.duration;
    this.el.waveMode.value = w.mode;
    this.el.pointCount.textContent = w.points.length;
    this.dirty = false;
    this.el.dirtyLabel.textContent = id ? '已保存' : '未保存';
    this.el.jsonState && (this.el.jsonState.textContent = '');
    this.renderLib();
  }

  onEditorChange(w) {
    this.el.pointCount.textContent = w.points.length;
    this.el.waveDuration.value = w.duration;
    this.el.waveMode.value = w.mode;
    if (document.activeElement !== this.el.waveName) this.el.waveName.value = w.name || '未命名波形';
    this.markDirty();
  }

  markDirty() {
    this.dirty = true;
    this.el.dirtyLabel.textContent = '未保存';
  }

  openLib(open) {
    this.el.sidebar.classList.toggle('open', open);
    this.el.backdrop.classList.toggle('open', open);
    if (open) this.renderLib();
  }

  renderLib() {
    var q = (this.el.libSearch.value || '').trim().toLowerCase();
    var arr = listWaves().filter(function (x) { return !q || x.name.toLowerCase().indexOf(q) >= 0; });
    this.el.libCount.textContent = '(' + arr.length + ')';
    this.el.libList.innerHTML = '';
    var self = this;
    arr.forEach(function (x) {
      var d = document.createElement('div');
      d.className = 'libItem' + (x.id === self.currentId ? ' active' : '');
      d.innerHTML = '<div class="libName">' + x.name + '</div><div class="libMeta">' + x.duration.toFixed(1) + 's · ' + (x.mode === 'hold' ? '阶梯' : '线性') + ' · ' + x.points + ' 点</div>';
      var tag = document.createElement('span');
      tag.className = 'tag' + (x.builtin ? '' : ' user');
      tag.textContent = x.builtin ? '内置' : '我的';
      d.appendChild(tag);
      d.addEventListener('click', function () {
        var w = loadWave(x.id);
        if (!w) return;
        self.loadWave(w, x.id === 'b:sine' ? '' : x.id);
        setLastWaveId(x.id);
        self.openLib(false);
      });
      self.el.libList.appendChild(d);
    });
  }

  newWave() {
    var self = this;
    if (this.dirty) {
      this.ask('有未保存的修改', '当前波形未保存，继续新建会丢失修改。', '放弃并新建', function () { self.createNew(); });
      return;
    }
    this.createNew();
  }

  createNew() {
    var w = new Wave({ name: '未命名波形', duration: 2, mode: 'linear', points: [[0, 0], [1, 1], [2, 0]] });
    this.loadWave(w, '');
    this.markDirty();
  }

  save(asCopy) {
    var w = this.editor.wave;
    w.name = this.el.waveName.value || w.name || '未命名波形';
    var id = asCopy ? '' : this.currentId;
    if (id && id.indexOf('b:') === 0) id = '';
    var saved = saveWave(w, id);
    this.currentId = saved;
    this.dirty = false;
    this.el.dirtyLabel.textContent = '已保存';
    this.renderLib();
    toast(asCopy ? '已另存副本' : '已保存到浏览器 localStorage', 'ok');
  }

  remove() {
    if (!this.currentId) { toast('这是新建/内置波形，先保存再删除', 'error'); return; }
    var self = this;
    this.ask('删除波形', '确定删除这个波形？删除后无法恢复。', '删除', function () { self.doRemove(); });
  }

  doRemove() {
    deleteWave(this.currentId);
    this.currentId = '';
    this.loadWave(preset('sine'), '');
    this.renderLib();
    toast('已删除', 'ok');
  }

  exportJson() {
    var w = this.editor.wave;
    var name = (w.name || 'wave').replace(/[\\/:*?"<>|]+/g, '_');
    downloadText(name + '.json', JSON.stringify(w.toJSON(), null, 2), 'application/json');
  }

  async importJson() {
    var f = await pickFile('.json,application/json');
    if (!f) return;
    try {
      var obj = JSON.parse(await readFileText(f));
      var w = Wave.fromJSON(obj);
      this.loadWave(w, '');
      this.markDirty();
      toast('已导入，记得保存', 'ok');
    } catch (e) {
      toast('导入失败：' + (e.message || e), 'error');
    }
  }

  toggleJson() {
    var on = this.el.jsonPane.classList.toggle('on');
    if (on) this.el.jsonText.value = JSON.stringify(this.editor.wave.toJSON(), null, 2);
  }

  applyJson() {
    try {
      var obj = JSON.parse(this.el.jsonText.value);
      var w = Wave.fromJSON(obj);
      this.loadWave(w, this.currentId);
      this.markDirty();
      toast('JSON 已应用', 'ok');
    } catch (e) {
      toast('JSON 错误：' + (e.message || e), 'error');
    }
  }
}
