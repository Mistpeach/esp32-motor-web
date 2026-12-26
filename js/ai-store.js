// AI 控制器配置。API 密钥只保存在本机 localStorage。
const AI_SETTINGS_KEY = 'tcrate.ai.settings.v1';

export function aiDefaults() {
  return {
    v: 1,
    api: {
      baseUrl: '',
      path: '/chat/completions',
      apiKey: '',
      authHeader: 'Authorization',
      authScheme: 'Bearer',
      model: '',
      headers: {},
      query: {},
      bodyExtra: {},
      params: { temperature: 0.9, maxTokens: 800, topP: null },
      stream: true,
      timeoutMs: 60000,
      responsePath: 'choices.0.message.content',
      streamDeltaPath: 'choices.0.delta.content'
    },
    safety: {
      aiControlEnabled: true,
      keepRunningWhileWaiting: true
    },
    ui: {
      historyLimit: 20,
      roleId: 'ai-role-gentle'
    },
    prompt: {
      extra: ''
    }
  };
}

function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

function mergeAi(def, cur) {
  if (!isObj(cur)) return def;
  var out = {}, k;
  for (k in def) {
    if (!Object.prototype.hasOwnProperty.call(def, k)) continue;
    if (isObj(def[k])) out[k] = mergeAi(def[k], cur[k]);
    else out[k] = (cur[k] === undefined) ? def[k] : cur[k];
  }
  for (k in cur) {
    if (Object.prototype.hasOwnProperty.call(cur, k) && out[k] === undefined) out[k] = cur[k];
  }
  return out;
}

export function loadAiSettings() {
  var def = aiDefaults();
  try {
    var raw = localStorage.getItem(AI_SETTINGS_KEY);
    return raw ? mergeAi(def, JSON.parse(raw)) : def;
  } catch (e) {
    return def;
  }
}

export function saveAiSettings(settings) {
  localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify(settings));
  return settings;
}

export function resetAiSettings() {
  var def = aiDefaults();
  saveAiSettings(def);
  return def;
}
