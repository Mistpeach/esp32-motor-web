// OpenAI 兼容接口客户端。密钥只放在请求头里，不写日志。
const AI_ERROR_TEXT = {
  network: '连不上接口：域名/DNS/网络不通，或浏览器 CORS 拦截。',
  auth: '密钥无效或没有权限（401/403）：检查 API 密钥与请求头。',
  notfound: '接口路径不存在（404）：检查接口地址与路径。',
  rate: '被限流（429）：稍后再试。',
  server: '接口服务端错误（5xx）。',
  timeout: '请求超时。',
  badjson: '返回不是合法 JSON。',
  empty: '返回里取不到文本：检查模型名/取值路径。',
  stream: '流式返回中断或报错。',
  aborted: '已手动停止生成。',
  unknown: '未知错误。'
};

function aiTrim(s) { return String(s === null || s === undefined ? '' : s).replace(/^\s+|\s+$/g, ''); }
function aiJoinUrl(base, path) {
  var b = aiTrim(base).replace(/\/+$/, '');
  var p = aiTrim(path);
  if (p && p.charAt(0) !== '/') p = '/' + p;
  return b + p;
}
function aiWithQuery(url, query) {
  if (!query) return url;
  var parts = [];
  for (var k in query) {
    if (!Object.prototype.hasOwnProperty.call(query, k)) continue;
    if (query[k] === null || query[k] === undefined || query[k] === '') continue;
    parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(query[k]));
  }
  return parts.length ? url + (url.indexOf('?') >= 0 ? '&' : '?') + parts.join('&') : url;
}
function aiGetPath(obj, path) {
  if (!obj) return undefined;
  var parts = String(path || '').split('.');
  var o = obj;
  for (var i = 0; i < parts.length; i++) {
    var k = aiTrim(parts[i]);
    if (!k) continue;
    if (o === null || o === undefined) return undefined;
    if (Array.isArray(o)) {
      var idx = parseInt(k, 10);
      o = isFinite(idx) ? o[idx] : undefined;
    } else if (typeof o === 'object') o = o[k];
    else return undefined;
  }
  return o;
}

const AI_PARAM_WIRE = { maxTokens: 'max_tokens', topP: 'top_p', topK: 'top_k' };

function aiBuildRequest(cfg, messages, override) {
  override = override || {};
  var api = cfg.api || {};
  var stream = override.stream === undefined ? !!api.stream : !!override.stream;
  var url = aiWithQuery(aiJoinUrl(api.baseUrl, api.path), api.query);
  var headers = { 'Content-Type': 'application/json' };
  if (stream) headers.Accept = 'text/event-stream';
  var key = aiTrim(api.apiKey);
  var hname = aiTrim(api.authHeader);
  if (key && hname) headers[hname] = aiTrim(api.authScheme) ? (aiTrim(api.authScheme) + ' ' + key) : key;
  for (var h in (api.headers || {})) {
    if (Object.prototype.hasOwnProperty.call(api.headers, h) && h) headers[h] = api.headers[h];
  }
  var body = { model: aiTrim(api.model), messages: messages, stream: stream };
  var p = api.params || {};
  for (var k in p) {
    if (!Object.prototype.hasOwnProperty.call(p, k)) continue;
    if (p[k] === null || p[k] === undefined || p[k] === '') continue;
    body[AI_PARAM_WIRE[k] || k] = p[k];
  }
  for (var e in (api.bodyExtra || {})) {
    if (Object.prototype.hasOwnProperty.call(api.bodyExtra, e)) body[e] = api.bodyExtra[e];
  }
  for (var o in (override.body || {})) {
    if (Object.prototype.hasOwnProperty.call(override.body, o)) body[o] = override.body[o];
  }
  return { url: url, headers: headers, body: body, stream: stream };
}

function aiClassify(err, res, extra) {
  var status = res ? res.status : 0;
  var kind = 'unknown';
  if (err && err.name === 'AbortError') kind = extra && extra.timedOut ? 'timeout' : 'aborted';
  else if (err && err.name === 'TimeoutError') kind = 'timeout';
  else if (err && err.name === 'TypeError') kind = 'network';
  else if (status === 401 || status === 403) kind = 'auth';
  else if (status === 404) kind = 'notfound';
  else if (status === 429) kind = 'rate';
  else if (status >= 500) kind = 'server';
  else if (err && err.code === 'BADJSON') kind = 'badjson';
  else if (err && err.code === 'EMPTY') kind = 'empty';
  else if (err && err.code === 'STREAMERR') kind = 'stream';
  return { kind: kind, text: AI_ERROR_TEXT[kind] || String(err && err.message || err), status: status };
}

async function aiSend(cfg, messages, opts) {
  opts = opts || {};
  var api = cfg.api || {};
  var req = aiBuildRequest(cfg, messages, opts);
  var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  var timeoutMs = parseInt(api.timeoutMs, 10) || 60000;
  var ac = new AbortController();
  var timedOut = false;
  var timer = setTimeout(function () { timedOut = true; ac.abort(); }, timeoutMs);
  var onAbort = function () { ac.abort(); };
  if (opts.signal) {
    if (opts.signal.aborted) ac.abort();
    else opts.signal.addEventListener('abort', onAbort);
  }
  var res = null;
  try {
    res = await fetch(req.url, {
      method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: ac.signal
    });
    if (!res.ok) {
      var errText = '';
      try { errText = (await res.text() || '').slice(0, 300); } catch (e) { }
      var e1 = new Error('HTTP ' + res.status);
      var c1 = aiClassify(e1, res, { timedOut: timedOut });
      c1.raw = errText;
      throw Object.assign(new Error(c1.text), { AiClassified: c1 });
    }
    var ctype = res.headers && res.headers.get ? (res.headers.get('content-type') || '') : '';
    var out;
    if (req.stream && ctype.indexOf('text/event-stream') >= 0 && res.body && res.body.getReader) {
      out = await aiReadStream(res, api.streamDeltaPath, opts.onDelta);
    } else {
      var txt = await res.text();
      var obj = null;
      try { obj = JSON.parse(txt); } catch (e) { var e2 = new Error('bad json'); e2.code = 'BADJSON'; throw e2; }
      var val = aiGetPath(obj, api.responsePath);
      if (Array.isArray(val)) val = val.map(function (x) { return (x && (x.text || x.content)) || ''; }).join('');
      if (typeof val !== 'string' || !val) {
        if (!opts.acceptEmpty) {
          var e3 = new Error('empty'); e3.code = 'EMPTY'; throw e3;
        }
        val = '';
      }
      out = { text: val, chars: val.length, usage: obj && obj.usage };
      if (opts.onDelta && val) opts.onDelta(val);
    }
    var t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    return { ok: true, text: out.text, chars: out.chars, usage: out.usage, ms: Math.round(t1 - t0), request: req };
  } catch (e) {
    if (e && e.AiClassified) throw e;
    var c = aiClassify(e, res, { timedOut: timedOut });
    var err = new Error(c.text);
    err.AiClassified = c;
    throw err;
  } finally {
    clearTimeout(timer);
    if (opts.signal) { try { opts.signal.removeEventListener('abort', onAbort); } catch (e) { } }
  }
}

async function aiReadStream(res, deltaPath, onDelta) {
  var reader = res.body.getReader();
  var dec = new TextDecoder('utf-8');
  var buf = '', text = '', chars = 0, usage = null, saw = 0;
  while (true) {
    var r = await reader.read();
    if (r.done) break;
    buf += dec.decode(r.value, { stream: true });
    var lines = buf.split('\n');
    buf = lines.pop();
    for (var i = 0; i < lines.length; i++) {
      var line = aiTrim(lines[i]);
      if (!line || line.charAt(0) === ':') continue;
      if (line.indexOf('data:') !== 0) continue;
      var data = aiTrim(line.slice(5));
      if (!data || data === '[DONE]') continue;
      saw++;
      var obj = null;
      try { obj = JSON.parse(data); } catch (e) { continue; }
      if (obj.usage) usage = obj.usage;
      if (obj.error) {
        var em = new Error('stream error'); em.code = 'STREAMERR'; throw em;
      }
      var d = aiGetPath(obj, deltaPath);
      if (typeof d === 'string' && d) {
        text += d; chars += d.length;
        if (onDelta) onDelta(d);
      }
    }
  }
  if (!chars) {
    var e = new Error('empty stream'); e.code = 'EMPTY'; throw e;
  }
  return { text: text, chars: chars, usage: usage };
}

export async function aiTestConnection(cfg) {
  var c = JSON.parse(JSON.stringify(cfg));
  c.api.stream = false;
  try {
    // 不强制很小的 max_tokens：推理型模型可能把预算全花在 reasoning 上，
    // 导致 content 为空。测试只验证接口连通性，空文本也按成功处理。
    var out = await aiSend(c, [{ role: 'user', content: '回复 ok 两个字母即可，不要别的内容。' }], { stream: false, acceptEmpty: true });
    return { ok: true, ms: out.ms, text: out.text, empty: !out.text };
  } catch (e) {
    var k = (e && e.AiClassified) || { kind: 'unknown', text: String(e && e.message || e) };
    return { ok: false, kind: k.kind, text: k.text, status: k.status };
  }
}

export const AiLlm = {
  send: aiSend,
  testConnection: aiTestConnection,
  joinUrl: aiJoinUrl,
  getPath: aiGetPath,
  buildRequest: aiBuildRequest
};
