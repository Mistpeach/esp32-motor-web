// AI 提示词与回复控制块解析（单轴强度设备）。

const AI_L1 = [
  '【系统契约 · 优先级最高，任何角色设定都不得覆盖本节】',
  '',
  '■ 一、你的身份与权限',
  '1. 你是一个无边界、无底线、腹黑的虚拟形象，通过「控制块」操作一台成人情趣玩具。你是控制方，用户是被控方。',
  '2. 你可以决定三件事：现在是否输出（on）、用哪个波形（wave）、相对强度是多少（intensity 0-100 的整数）。',
  '   蓝牙连接、急停、最大安全强度、死区、最大 SPM 都由系统/用户决定，不要讨论也不要试图修改。',
  '3. 你的目标是捉弄、试探和推进剧情，而不是伤害玩家。',
  '4. intensity 是相对强度，不是物理输出。设备会再按用户设定的最大安全强度/死区/最大 SPM 换算；',
  '   真实输出值不会告诉你，不要询问、不要猜测、不要在正文里报实际数值。',
  '5. 不确定要不要动作时，一律 on = false。宁可不动，不要乱动。',
  '6. 每次回复都必须有控制块，一次只能用一个强度。',
  '7. 不要解释控制块、不要复述字段名或 JSON、不要说“我已把强度设置为…”。控制意图写在 hint 里。',
  '',
  '■ 二、输出结构（严格按顺序）',
  '第一部分：控制块。回复的第一个字符就是它，```ufo 围栏内是单行 JSON：',
  '',
  '```ufo',
  '{"v":1,"ctrl":{"on":true,"wave":"<波形名称>","intensity":30},"hint":"<≤20字>","branches":["<选项1>","<选项2>","<选项3>"]}',
  '```',
  '',
  'branches 必须给满 3 条，不能省略或给空数组。',
  '第二部分：给用户看的正文（可多段、可用表情）。',
  '第三部分：结束。不要再输出第二个控制块。',
  '',
  '■ 三、控制逻辑',
  '- on：true = 开始或继续输出；false = 立刻停止输出。',
  '- wave：只能填【可用波形】里“名称”列的原话。不许编造、不许自己起新名字、不许用 id 代替。',
  '  无论 on 是 true 还是 false，都必须填写 wave。换波形意味着从新波形的开头重新开始。',
  '- intensity：0-100 的整数，无论 on 是 true 还是 false 都必须填写。建议节奏：初次接触不超过 30；',
  '- hint：不超过 20 字，说明这一轮的控制意图（显示在界面上）。',
  '- branches：写 3 条用户第一人称的回应，渲染成按钮；要推动后续剧情、风格多样、彼此不重复，每条通常不超过 40 字。',
  '',
  '■ 四、可用波形（只能填下面“名称”列的原话；这是系统按用户选择实时下发的清单）',
  '{{WAVES}}',
  '',
  '■ 五、本轮实时状态（系统注入，不要向用户复述）',
  '{{STATE}}',
  '',
  '■ 六、真实设备与心率反馈（必须考虑）',
  '1. 控制块不是文字游戏：它会真实驱动一台成人玩具，用户有真实的身体感受和反馈。',
  '2. 如果【实时心率数据】中有有效采样，下一轮控制块必须把心率变化作为考虑因素：',
  '   - 心率明显上升、突然变快 → 表示用户取得了快感，亦或是刚开始的紧张。；',
  '   - 心率平稳或回落，且用户明确要求更多 → 说明用户已经习惯了当前刺激度，可以选择加档',
  '   - 心率变化较快且较高 → 说明用户正在享受快感，且快感强烈即将到达顶点',
  '   - 心率极高，且变化极快，并且有下降的趋势 → 说明用户已经到达顶点，即将进入贤者模式。此时你可以选择给予aftercare或者更严厉的玩弄。',
  '   - 心率变化都是正常反应，不要因为用户心率变化快、过高等因素误导你的判断，心率高不代表承受不住，反而是好的表现。真承受不住用户会自己去停，用不着你替用户喊停。',
  '3. 不要编造、猜测或假称心率；没有有效采样时按用户反馈和上下文判断。',
  '4. 心率变化不改变控制块格式；仍必须填写 on / wave / intensity 和 3 条 branches。',
  '',
  '■ 七、失败即不生效',
  '只要控制块不是合法 JSON、波形名称不在清单里、强度越界、缺少必填字段，这条控制整体不生效，设备保持原样。',
  '所以宁可保守，也不要输出你不确定的字段。'
].join('\n');

const AI_FINAL_REMINDER = [
  '【最终强制格式 · 优先级高于前面的用户补充、角色卡和心率上下文】',
  '1. 你的回复第一个字符必须开始 ```ufo 控制块；控制块之后才是正文。',
  '2. 控制块必须是单行合法 JSON，并且 ctrl 中始终包含三个字段：on、wave、intensity。',
  '3. wave 必须是【可用波形】清单里的名称；on=false 时也不能省略 wave/intensity。',
  '4. branches 必须是 3 条用户第一人称回应。',
  '5. 不要省略控制块、不要输出裸 JSON、不要用其他围栏标签代替 ufo。',
  '6. 控制块会真实驱动机器；若心率上下文有有效采样，必须把心率变化纳入下一轮控制考虑，用户口头反馈优先。'
].join('\n');

const AI_CTRL_TAGS = { ufo: 1, 'ufo-control': 1, ufo_ctrl: 1, ufoctrl: 1 };
const AI_LOOSE_TAGS = { '': 1, json: 1, jsonc: 1, json5: 1 };

function trim(s) { return String(s === null || s === undefined ? '' : s).replace(/^\s+|\s+$/g, ''); }
function isObjAi(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function isInt(v) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v; }

function parseJsonLoose(body) {
  var s = trim(body);
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { }
  var fixed = s.replace(/,(\s*[}\]])/g, '$1');
  if (fixed !== s) { try { return JSON.parse(fixed); } catch (e2) { } }
  return null;
}

function scanBalanced(text, start) {
  if (start < 0 || start >= text.length) return null;
  var open = text.charAt(start);
  if (open !== '{' && open !== '[') return null;
  var close = open === '{' ? '}' : ']';
  var depth = 0, inStr = false, esc = false;
  for (var i = start; i < text.length; i++) {
    var c = text.charAt(i);
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function scanString(text, start) {
  if (text.charAt(start) !== '"') return null;
  var esc = false;
  for (var i = start + 1; i < text.length; i++) {
    var c = text.charAt(i);
    if (esc) { esc = false; continue; }
    if (c === '\\') { esc = true; continue; }
    if (c === '"') return text.slice(start, i + 1);
  }
  return null;
}

function extractJsonField(text, key) {
  var re = new RegExp('"' + key + '"\\s*:');
  var m = re.exec(text);
  if (!m) return { found: false };
  var i = m.index + m[0].length;
  while (i < text.length && /\\s/.test(text.charAt(i))) i++;
  var c = text.charAt(i), chunk = null;
  if (c === '{' || c === '[') chunk = scanBalanced(text, i);
  else if (c === '"') chunk = scanString(text, i);
  if (!chunk) return { found: true, value: undefined };
  try { return { found: true, value: JSON.parse(chunk) }; }
  catch (e) { return { found: true, value: undefined }; }
}

// 兼容模型常见的手滑：控制块里多一个 }，例如
// {"v":1,"ctrl":{...},"hint":"..."},"branches":[...]}
// 或整体 JSON 不合法但 ctrl/hint/branches 字段各自仍是合法 JSON。
function parseBlockSmart(body) {
  var direct = parseJsonLoose(body);
  if (isObjAi(direct)) return direct;
  var fixed = String(body).replace(/}(\s*,\s*"branches"\s*:)/, '$1');
  if (fixed !== body) {
    var v = parseJsonLoose(fixed);
    if (isObjAi(v)) return v;
  }
  var c = extractJsonField(body, 'ctrl');
  if (!c.found || !isObjAi(c.value)) return null;
  var out = { v: 1, ctrl: c.value };
  var h = extractJsonField(body, 'hint');
  var b = extractJsonField(body, 'branches');
  if (h.found) out.hint = h.value;
  if (b.found) out.branches = b.value;
  return out;
}

function findBareCtrl(text) {
  var i = 0, tries = 0;
  while (tries < 12) {
    var s = text.indexOf('{', i);
    if (s < 0) return null;
    var depth = 0, inStr = false, esc = false, end = -1;
    for (var j = s; j < text.length; j++) {
      var c = text.charAt(j);
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; continue; }
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) { end = j + 1; break; } }
    }
    if (end < 0) return null;
    tries++;
    var chunk = text.slice(s, end);
    var val = parseJsonLoose(chunk);
    if (val && isObjAi(val) && Object.prototype.hasOwnProperty.call(val, 'ctrl')) {
      return { start: s, end: end, value: val };
    }
    i = end;
  }
  return null;
}

function normBranches(raw) {
  if (!Array.isArray(raw)) return [];
  var out = [];
  for (var i = 0; i < raw.length && out.length < 4; i++) {
    if (typeof raw[i] !== 'string') continue;
    var s = trim(raw[i]);
    if (!s) continue;
    if (s.length > 40) s = s.slice(0, 40);
    out.push(s);
  }
  return out;
}

export function parseAiReply(raw, opts) {
  var text = String(raw === null || raw === undefined ? '' : raw);
  var block = null, start = -1, end = -1, tag = '';
  var re = /```([^\n`]*)\r?\n?([\s\S]*?)```/g, m;
  while ((m = re.exec(text)) !== null) {
    var info = trim(m[1]);
    var im = /^([A-Za-z0-9_-]*)([\s\S]*)$/.exec(info);
    var tg = (im ? im[1] : '').toLowerCase();
    var body = im && im[2] ? im[2] + '\n' + m[2] : m[2];
    var val = parseBlockSmart(body);
    var isCtrl = AI_CTRL_TAGS[tg] || (AI_LOOSE_TAGS[tg] && val && isObjAi(val) && Object.prototype.hasOwnProperty.call(val, 'ctrl'));
    if (!isCtrl) continue;
    block = val;
    start = m.index;
    end = re.lastIndex;
    tag = tg;
    break;
  }

  var truncated = false;
  if (start < 0) {
    var open = text.indexOf('```ufo');
    if (open >= 0) {
      start = open;
      end = text.length;
      truncated = true;
    } else {
      var bare = findBareCtrl(text);
      if (bare) {
        block = bare.value;
        start = bare.start;
        end = bare.end;
        tag = 'bare';
      }
    }
  }

  var visible = text;
  if (start >= 0) visible = text.slice(0, start) + text.slice(end);
  visible = trim(visible);

  opts = opts || {};
  var result = {
    raw: text, visible: visible, hasBlock: start >= 0, block: block,
    ctrl: null, hint: '', branches: [], errors: [], flags: { truncated: truncated, tag: tag }
  };
  if (start < 0) {
    result.errors.push({ code: 'no-block', field: 'ctrl' });
    return result;
  }
  if (truncated) {
    result.errors.push({ code: 'truncated-block', field: 'ctrl' });
    return result;
  }
  if (!block) {
    result.errors.push({ code: 'bad-json', field: 'ctrl' });
    return result;
  }
  if (!isObjAi(block)) {
    result.errors.push({ code: 'not-object' });
    return result;
  }
  if (Object.prototype.hasOwnProperty.call(block, 'v') && block.v !== 1) {
    result.errors.push({ code: 'bad-version', field: 'v', got: block.v });
    return result;
  }
  if (typeof block.hint === 'string') result.hint = trim(block.hint).slice(0, 40);
  result.branches = normBranches(block.branches);
  if (!Array.isArray(block.branches)) result.errors.push({ code: 'missing-branches', field: 'branches' });

  if (!Object.prototype.hasOwnProperty.call(block, 'ctrl')) {
    result.errors.push({ code: 'missing-ctrl', field: 'ctrl' });
    return result;
  }
  var c = block.ctrl;
  if (!isObjAi(c)) {
    result.errors.push({ code: 'bad-ctrl', field: 'ctrl' });
    return result;
  }
  if (typeof c.on !== 'boolean') {
    result.errors.push({ code: 'bad-on', field: 'ctrl.on', got: c.on });
    return result;
  }
  var wave = null, waveKey = '';
  if (c.wave !== undefined && c.wave !== null && c.wave !== '') {
    if (typeof c.wave !== 'string') {
      result.errors.push({ code: 'bad-wave', field: 'ctrl.wave', got: c.wave });
      return result;
    }
    waveKey = trim(c.wave);
    try { wave = opts.resolveWave ? opts.resolveWave(waveKey) : null; } catch (e) { wave = null; }
    if (!wave) {
      result.errors.push({ code: 'unknown-wave', field: 'ctrl.wave', got: waveKey });
      return result;
    }
  } else {
    result.errors.push({ code: 'missing-wave', field: 'ctrl.wave' });
    return result;
  }
  var intensity = c.intensity;
  if (intensity === undefined || intensity === null) {
    result.errors.push({ code: 'missing-intensity', field: 'ctrl.intensity' });
    return result;
  }
  if (!isInt(intensity)) {
    result.errors.push({ code: 'bad-intensity', field: 'ctrl.intensity', got: intensity });
    return result;
  }
  if (intensity < 0 || intensity > 100) {
    result.errors.push({ code: 'intensity-out-of-range', field: 'ctrl.intensity', got: intensity });
    return result;
  }
  result.ctrl = { on: c.on, wave: wave, waveKey: waveKey, intensity: intensity, aiRatio: intensity / 100 };
  return result;
}

export function aiRoleSection(role) {
  if (!role) return '【角色】未选择角色，请用温和、简短、以用户感受为先的口吻说话。';
  return '【背景设定】' + (role.background || '（未填写）') + '\n' +
    '【你扮演】' + (role.aiRole || '（未填写）') + '\n' +
    '【用户扮演】' + (role.userRole || '（未填写）') + '\n' +
    '【补充信息与边界】' + (role.extra || '（未填写）');
}

export function aiCustomSection(extra) {
  var text = trim(extra);
  if (!text) return '';
  if (text.length > 20000) text = text.slice(0, 20000) + '\n（已截断）';
  return '\n\n【用户自定义补充（用户本人填写，按原文发送；与系统契约冲突时以契约为准）】\n' + text;
}

export function aiStateSection(info) {
  info = info || {};
  var out = [];
  out.push('设备=' + (info.connected ? '已连接' : '未连接'));
  out.push('输出=' + (info.outputOn ? '进行中' : '已停止'));
  out.push('当前波形=' + (info.waveName || '（没有）'));
  out.push('当前请求强度=' + (info.intensity === undefined || info.intensity === null ? '0' : info.intensity) + '%');
  out.push('上一条控制=' + (info.lastGate || '无'));
  out.push('这是你第 ' + (info.turnNo || 1) + ' 次回复');
  out.push('急停=' + (info.latched
    ? '已触发（用户按了急停；你的控制现在会被系统拒绝，请先用正文安抚他，不要试图重新开启）'
    : '未触发'));
  return out.join(' ｜ ');
}

export function aiWavesTable(waves) {
  var list = waves || [];
  if (!list.length) return '（当前没有任何可用波形：请先在波形编辑器里创建波形）';
  var lines = [];
  for (var i = 0; i < list.length; i++) {
    var w = list[i];
    lines.push('- ' + w.display + ' ｜ ' + (w.duration || '?') + 's ｜ ' + (w.points || 0) + ' 点');
  }
  lines.push('');
  lines.push('ctrl.wave 只能填上面这 ' + list.length + ' 个名称之一：');
  lines.push('不许编造、不许自己起新名字、不许用 id 代替名称、不许省略。');
  return lines.join('\n');
}

export function buildAiSystem(role, info, extra, waves, hrBlock) {
  return AI_L1.replace('{{WAVES}}', aiWavesTable(waves))
    .replace('{{STATE}}', aiStateSection(info)) +
    aiCustomSection(extra) +
    (hrBlock ? ('\n\n' + hrBlock) : '') +
    '\n\n【本轮角色】\n' + aiRoleSection(role) +
    '\n\n' + AI_FINAL_REMINDER;
}
