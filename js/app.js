import { PlayerPage } from './page-player.js';
import { WavePage } from './page-wave.js';
import { EditorPage } from './page-editor.js';
import { ManualPage } from './page-manual.js';
import { RemoteMasterPage } from './page-remote-master.js';
import { RemoteSlavePage } from './page-remote-slave.js';
import { AiPage } from './page-ai.js';

(function () {
  'use strict';
  var page = document.body.getAttribute('data-page') || 'home';


  try {
    if (page === 'player') new PlayerPage();
    else if (page === 'wave') new WavePage();
    else if (page === 'editor') new EditorPage();
    else if (page === 'manual') new ManualPage();
    else if (page === 'remote-master') new RemoteMasterPage();
    else if (page === 'remote-slave') new RemoteSlavePage();
    else if (page === 'ai') new AiPage();
  } catch (e) {
    console.error('page init failed', e);
    var d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:99;background:#2a1a1a;border:1px solid #6b3030;color:#fca5a5;padding:12px 14px;border-radius:6px;font:13px/1.6 system-ui,sans-serif;';
    d.textContent = '页面初始化失败：' + (e && e.message ? e.message : e);
    document.body.appendChild(d);
  }

  window.__TC_RATE_READY__ = true;
})();
