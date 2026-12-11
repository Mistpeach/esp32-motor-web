
// Public relay client for the web-ufo-player RemoteServer protocol.
// The server only relays opaque payloads; business messages are ours.
export class RelayClient {
  constructor(url) {
    this.url = String(url || '').trim();
    if (/^wss?:\/\/[^/]+\/?$/i.test(this.url)) this.url = this.url.replace(/\/?$/, '/ws');
    this.ws = null;
    this.open = false;
    this.onCreated = null;
    this.onJoined = null;
    this.onPeer = null;
    this.onPayload = null;
    this.onError = null;
    this.onClose = null;
    this.onPong = null;
    this.onOpen = null;
  }

  connect() {
    var self = this;
    if (this.ws) this.close();
    return new Promise(function (resolve, reject) {
      var url = self.url;
      if (!url) { reject(new Error('中继地址为空')); return; }
      if (!/^wss?:\/\//i.test(url)) url = 'wss://' + url;
      var ws;
      try { ws = new WebSocket(url); } catch (e) { reject(e); return; }
      self.ws = ws;
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch (e) { /* ignore */ }
        reject(new Error('中继连接超时'));
      }, 10000);

      ws.onopen = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        self.open = true;
        if (self.onOpen) self.onOpen();
        resolve();
      };
      ws.onerror = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('中继连接失败（检查地址/网络/证书）'));
      };
      ws.onclose = function (ev) {
        self.open = false;
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('中继连接被关闭'));
        }
        if (self.onClose) self.onClose(ev);
      };
      ws.onmessage = function (ev) {
        var msg = null;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (!msg || !msg.t) return;
        switch (msg.t) {
          case 'created': if (self.onCreated) self.onCreated(msg); break;
          case 'joined': if (self.onJoined) self.onJoined(msg); break;
          case 'peer': if (self.onPeer) self.onPeer(msg); break;
          case 'relay':
            if (self.onPayload && msg.payload && typeof msg.payload === 'object') self.onPayload(msg.payload);
            break;
          case 'error': if (self.onError) self.onError(msg.code || 'error'); break;
          case 'pong': if (self.onPong) self.onPong(msg); break;
          default: break;
        }
      };
    });
  }

  send(obj) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    try { this.ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
  }

  sendPayload(payload) {
    return this.send({ t: 'relay', payload: payload });
  }

  createRoom() { return this.send({ t: 'create' }); }
  joinRoom(room) { return this.send({ t: 'join', room: String(room) }); }
  ping() { return this.send({ t: 'ping', c: Date.now() }); }

  close() {
    this.open = false;
    if (this.ws) {
      try { this.ws.close(); } catch (e) { /* ignore */ }
      this.ws = null;
    }
  }
}
