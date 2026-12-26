# motor-controler Web 上位机

> UI 品牌名：**motor-controler**。设备广播名仍是 **TC-Rate-XXXX**（固件未重烧，连接时不要找错）。
>
> **类型：web（静态网页）**，不是 Electron / 不是原生 App / 不是服务端程序。  
> 纯 HTML + CSS + 原生 ES Modules；`index.html` 及所有分页加载自动生成的 `js/bundle.js`（classic script），所以 **file:// 双击也能用**。  
> 改完 `js/*.js` 后运行 `python build_bundle.py` 重新生成 bundle。  
> 视觉/布局参考 `Web-UFO-Player`：深海军蓝 `#1a1a2e`、面板 `#16213e`、边框 `#0f3460`、紫色强调 `#a855f7`、13px 紧凑 UI。

---

## 1. 页面结构（分开的页面）

| 页面 | 路径 | 作用 |
|---|---|---|
| 首页 | `index.html` | 各分页面入口 + GitHub 链接 |
| 脚本播放器 | `player/index.html` | 选择文件夹，自动配对媒体与脚本，播放 |
| 波形控制器 | `wave/index.html` | 选波形、调强度、循环/试听 |
| 波形编辑器 | `editor/index.html` | 画波形、保存到 localStorage、导入导出 |
| 手动测试 | `manual/index.html` | 直接给目标 SPM，带安全上限、停止/急停 |
| AI 控制器 | `ai/index.html` | 接口/密钥、角色、提示词补充、AI 对话控制 |
| 远程主控 | `remote/master.html` | 加入房间，下发波形控制对方设备 |
| 远程被控 | `remote/slave.html` | 创建房间，让对方控制本地设备 |

没有历史版本/归档入口。连接、最大安全强度、低速死区都在 **脚本播放器/波形控制器右上角的浮窗** 里设置。

---

## 2. 运行

### 双击

直接双击 `index.html` 即可；如果遇到跨页配置不生效，改用下面的 `start.bat`/HTTP 更稳。

### 本地服务（推荐）

```bash
cd esp32-motor-web
python -m http.server 8080
# http://127.0.0.1:8080
```

### Cloudflare Pages

构建命令留空，输出目录 `esp32-motor-web`（仓库根目录）。

> 页面是 `https://` 时，浏览器会拦明文 `ws://`；局域网 WiFi 设备控制建议用本地 `http://127.0.0.1` 打开。远程中继必须用 `wss://`。

---

## 3. 脚本播放器（视频/音频联动）

- 点 **📁 打开文件夹**，自动扫描：
  - 媒体：`.mp4 .mkv .webm .mov .avi .m4v .mp3 .wav .flac .m4a .ogg .aac`
  - 脚本：`.funscript` 优先，其次 `.csv`、`.json`
- 按 **同名 base** 自动配对，例如 `video1.mp4` + `video1.funscript`。
- 播放列表抽屉选择；播放结束自动切下一项。
- 底部有脚本强度预览、时间、当前 SPM、延迟补偿。
- 只取 L0；多轴脚本会告警并忽略其他轴。

> 浏览器支持 `showDirectoryPicker` 时用文件夹选择器；不支持时退化为 `webkitdirectory` 文件选择。

---

## 4. 波形控制器与编辑器

### 波形控制器

- 点 **选择波形…** 从波形库选；选波形不会立刻输出。
- **强度** 0–150%；**试一下** 播 2 个周期后自动停；**循环** 持续输出；**急停** 立即停。
- 波形库 = 4 个内置（正弦/斜坡/脉冲/随机）+ 用户波形（localStorage）。

### 波形编辑器

- 空白处按住拖动 = 自由绘制；点选圆点拖动 = 改点；双击 = 删除；`Delete` 删除选中点。
- 时长、线性/阶梯、撤销/重做、JSON 源码、导入/导出。
- **保存** 写入 localStorage；内置示例只读，用 **另存副本** 修改。
- 刷新/换浏览器会丢 localStorage，重要波形请导出 JSON 备份。

数据键：

| 键 | 内容 |
|---|---|
| `tcrate.waves.v1` | 用户波形数组 |
| `tcrate.lastWave.v1` | 上次选中的波形 id |
| `tcrate.settings.v1` | 最大 SPM / 最大安全强度 / 死区 |
| `tcrate.wsUrl` | 上次 WiFi WebSocket 地址 |
| `tcrate.ai.settings.v1` | AI 接口 / 提示词 / 角色选择 |
| `tcrate.ai.roles.v1` | 用户自定义 AI 角色 |

---

## 5. 最大安全强度与低速死区（重要）

在脚本播放器/波形控制器的右上角点 **🔌 连接/配置**，切到 **参数配置** 标签：

- **最大 SPM**：设备物理上限。
- **最大安全强度**：身体能接受的上限，例如 80%。
- **低速死区**：电机开始转的最低强度，例如 10%。
- **WiFi SSID / 密码**：可选；留空保留设备当前配置。

这些值现在**由 ESP32 执行**，网页不再计算实际输出：

```
0 强度        → 0（强制停车）
x > 0         → 死区 + (最大安全强度 - 死区) × x
```

网页只把设置通过 **同步到下位机** 写进 NVS；Lovense / Intiface 也走同一套固件保护。

- 只改安全参数：立即生效，不重启。
- 改了 WiFi：设备保存后自动重启，网页会提示“设备重启中”。
- 死区必须小于最大安全强度。
- 0 必须由固件特判为 0，否则“脚本 0%”会变成 10% 一直转。

固件默认上限 180 SPM（24 V 带载 3 个完整来回/秒）。改标定见固件 README。

---

## 6. 连接

### BLE

- 设备广播 `TC-Rate-XXXX` / `LVS-Lush3` 轮换；页面按钮选择任一即可。
- 使用自定义服务 UUID；连接后读 CAPS。
- 浏览器：桌面 Chrome/Edge、Android Chrome；iOS 无 Web Bluetooth。

### USB

- 桌面 Chrome/Edge 的 Web Serial，选 C3 的 USB CDC，115200。
- USB 与 BLE 二选一（先连上的独占运动通道）。

### WiFi（同一局域网，无 AP）

- 固件不再写死 WiFi；在浮窗“参数配置”里填 SSID/密码并同步，设备重启后加入。**不发射 AP**。
- 没有 WiFi 凭据时，先用 BLE/USB 配置。
- 设备从路由器拿 IP；在浮窗 WiFi 页填 `ws://<设备IP>:81/`，或试 `ws://tcrate.local:81/`。
- 设备 IP 可连接 BLE/USB 后发 `?`，看 `STATUS` 里的 IP。
- 同一时刻只接受一个 WebSocket 客户端；BLE/USB 激活时 WS 服务器关闭，STA 关联保持。

---

## 7. AI 控制器

入口：首页 **🤖 AI 控制器**。

### 连接

工具栏 **🔌 连接/配置** 复用同一套 WiFi / BLE / USB 连接浮窗；未连接设备时仍可聊天，但 AI 的控制只显示、不发到设备。

### 接口与密钥

设置 → **接口**：

- 接口地址（OpenAI 兼容，不含 `/chat/completions`）
- 路径（默认 `/chat/completions`）
- API 密钥（只存本机 localStorage，只发给你填的接口）
- 模型
- 请求头名称 / 前缀（可接 `api-key` / `x-api-key` 等）
- temperature / max_tokens / top_p / 超时 / 流式
- 测试连接

页面是纯静态的，请求直接从浏览器发到你的接口；接口需要允许 CORS。

### 角色

设置/工具栏 → **🎭 角色**：

- 5 个内置角色（只读）：温柔引导者、严格教练、共犯密友、冷面实验员、随机点单。
- 可另存副本后编辑：背景设定、你扮演、用户扮演、补充信息与边界。
- 自定义角色存 localStorage；可保存、使用、删除。
- 当前角色存 `tcrate.ai.settings.v1`。

### 提示词

系统提示词每次请求重新拼装：

```text
L1 固定契约（on / wave / intensity 控制块 / 可用波形清单 / 安全边界 / 3 条 branches）
L1.5 用户在“提示词”页填写的补充（原样追加）
L2 当前角色卡
L3 实时状态（设备/输出/当前波形/当前请求强度/上一条控制/回合/急停）
```

L1 里的【可用波形】由浏览器 localStorage 实时生成：4 个内置波形 + 用户在波形编辑器里保存的全部波形；重名会自动显示为 `名称 (2)`。

“提示词”页的补充只能追加，不能改 L1 契约；可点“预览完整提示词”。

为了保证用户补充不会让模型丢掉控制块，系统提示词最后还会追加一段【最终强制格式】：要求 `on / wave / intensity` 三个字段和 3 条 `branches` 始终存在，优先级高于自定义补充、角色卡和心率上下文。

### AI 控制块

AI 每次回复第一个 ```ufo 围栏内必须给：

```json
{"v":1,"ctrl":{"on":true,"wave":"正弦","intensity":30},"hint":"试探","branches":["再强一点","轻一点","先停"]}
```

- `on`：是否输出
- `wave`：可用波形名称；无论 on 为 true/false 都必须填，只能填清单里的原话
- `intensity`：相对强度 0-100；无论 on 为 true/false 都必须填；ESP32 固件再按最大安全强度/死区/最大 SPM 限幅
- `hint`：≤20 字
- `branches`：3 条用户第一人称选项
- `branches`/`hint` 与正文分离；控制块不上屏
- JSON 不合法、波形不在清单、强度越界、缺字段 → 这条控制整体不生效
- 解析器会温和修复模型常见的“多一个 `}`”手滑（`ctrl`/`hint`/`branches` 字段仍合法时），不会放宽字段校验
- 没有控制块 → 设备保持原状
- 换波形会从新波形开头开始；只改强度不会重播波形
- AI 控制器在本机按 20 Hz 采样选中的波形，再把归一化强度通过 `N` 发给 ESP32

门禁顺序：急停 → AI 控制开关 → 控制块合法性（含波形解析）→ 设备连接 → 本地播放波形并下发 `N`。急停只能由用户手动解除。

### 实时心率上下文（HRS）

AI 工具栏/状态栏有 **❤️ 连接心率**。使用小米手环的**心率广播**（标准 HRS）：

- Service `0x180D`
- Measurement `0x2A37`
- Web Bluetooth / GATT 订阅 Notify
- 采集必须和 AI 控制器在**同一个浏览器标签页**运行；不另开心率页面/标签页
- 每条记录：`{timestamp, bpm}`；异常/0/超过 300 的 BPM 丢弃
- 浏览器不支持 Web Bluetooth 或页面不是 HTTPS/localhost 时，会明确提示，不伪造数据
- 状态栏 **调试心率** 开关：打开后用滑块 BPM 代替实时 HRS 输入，每 1 秒写入一条采样，实时手环通知会被忽略；关闭后清空调试采样并恢复实时心率。该模式只影响本地采集源，**不会出现在给 AI 的提示词里**，AI 仍按正常的实时心率数据块读取。

每次发送对话前生成心率上下文，注入到**系统提示词**（不覆盖用户输入）：

```text
[实时心率数据]
模式：完整区间 / 首尾30秒模式
总体范围：2026-... ~ 2026-...
首段：...（仅首尾模式）
尾段：...（仅首尾模式）
首次对话：是/否
心率设备：已连接 / 未连接 / 不支持
采样：[{time:"...",bpm:72}, ...]
说明：本次提供完整数据 / 本次仅提供首尾30秒，中间数据未提供且已作废 / 无可用心率数据。
```

时间规则：

- `t_start`：上一轮 AI 回复完成且**控制块解析成功**的时刻（`lastControlBlockParsedAt`）
- 首次对话没有上一轮控制块：使用心率采集会话开始时间，并标注“首次对话”
- `t_now`：本次发送时刻
- 总范围 ≤ 60 秒：完整区间
- 总范围 > 60 秒：`t_start` 起 30 秒 + `t_now` 前 30 秒；中间段不发送并作废
- 没有采样时仍然发送空数据块并写“无可用心率数据”

清理：

- 发送**成功**后删除整个 `[t_start, t_now]` 缓存；首尾模式中间段也一起删除
- 发送失败/取消时保留缓存
- 控制块解析成功后更新 `lastControlBlockParsedAt`
- 日志按钮 **🐞** 记录：模式、时间范围、采样数、清理条数、连接/断开/解析失败

> Web Bluetooth 需要 Chromium（Chrome/Edge，桌面或 Android），且通常是 HTTPS 或 localhost。iOS 不支持 Web Bluetooth。

系统提示词会强调：控制块驱动的是真实成人玩具，用户有真实身体反馈。只要有有效心率采样，AI 下一轮 `on/wave/intensity` 必须把心率变化趋势纳入考虑；心率只是参考，用户口头反馈优先。没有有效心率时不得猜测或编造。

### 本轮真实数据

AI 状态栏 **🔎 本轮数据** 打开最近一轮发送的真实数据：

- 实际请求 body（system + 历史 + 当前用户消息）
- 本轮心率上下文
- AI 原文（含控制块）
- 控制块解析结果：ctrl / hint / branches / errors
- gate 结果、耗时、usage
- 接口/模型/是否流式
- 不显示 API 密钥（密钥只在请求头，不在 body）
- 可一键复制



---

## 8. 远程控制（公网中继）

首页 **📡 远程控制** → 选择：

| 角色 | 页面 | 做什么 |
|---|---|---|
| 主控 | `remote/master.html` | 输入 8 位房号加入，滑杆控制对方设备 |
| 被控 | `remote/slave.html` | 先连接本地设备，创建房间，把房号给对方 |

中继服务器由使用者自行部署；主控和被控双方各自填写同一个地址。仓库不内置公共中继。

- 服务器只做房间配对和原样转发，不解析业务内容。
- 主控选波形、调强度，发 `wave` / `intensity` / `stop` / `estop`；被控在本机生成波形并下发 SPM。
- 双方必须填写同一个中继服务器；页面不预填、不保存地址。
- 被控按收到的波形在本地采样，发送归一化强度 `N`，由 ESP32 再做安全映射。
- 被控 8 秒收不到主控心跳会自动停机；主控关页/断线由服务器 `peer left` 触发停机。
- 急停只能由被控方在本页解除；主控无法自行解除。
- 被控页进入后台会主动停止，远程会话需要保持前台。
- 房号就是凭证，没有账号系统；不要把房号公开。

> 这是公网 WSS，不是局域网直连。双方都必须能访问部署好的中继服务。

---

## 9. 文件结构

```
host/web/
├── index.html                 # 首页
├── player/index.html          # 脚本播放器
├── wave/index.html            # 波形控制器
├── editor/index.html          # 波形编辑器
├── manual/index.html          # 手动测试
├── ai/index.html              # AI 控制器
├── remote/master.html         # 远程主控
├── remote/slave.html          # 远程被控
├── css/styles.css
├── js/
│   ├── config.js / util.js / protocol.js / transport.js / device.js
│   ├── rate.js                # Funscript/CSV → SPM
│   ├── wave.js                # Wave + Canvas 编辑器
│   ├── settings.js            # 最大 SPM / 安全强度 / 死区（仅用于同步）
│   ├── library.js             # localStorage 波形库
│   ├── connui.js              # 连接/安全浮窗
│   ├── page-player.js / page-wave.js / page-editor.js / page-manual.js
│   ├── ai-store.js / ai-roles.js / ai-prompt.js / ai-llm.js
│   ├── page-ai.js
│   ├── relay.js               # 公网中继客户端
│   ├── page-remote-master.js / page-remote-slave.js
│   ├── app.js                 # 按 data-page 初始化
│   └── bundle.js              # 自动生成，页面实际加载
├── build_bundle.py
├── start.bat
└── examples/
```

---

## 10. 点击没反应 / 页面空白

1. 旧缓存：`Ctrl+F5` 强制刷新，或关掉旧标签重开。
2. 打开的是 `index.html`，不是 `js/app.js`。
3. F12 → Network 应看到 `bundle.js?v=14`，不是 `app.js`。
4. 仍空白：双击 `start.bat`，或 `python -m http.server 8080`。
5. `manifest.webmanifest` 在 `file://` 下失败正常，不影响页面。

---

## 11. 已知限制

- 单轴、无正反转；多轴只取 L0。
- 没有 TCode / OSR2 位置兼容；这是“节奏/强度设备”。
- 最大 SPM 180 是当前标称值，实际以电机/负载标定为准。
- xToys/Intiface 走 Lovense 模式时也经过固件的最大安全强度/死区；平台自己的强度上限仍建议保留。
- iOS 无 Web Bluetooth，只能 WiFi WS。
- 参考过 `Web-UFO-Player` 的布局/交互，代码为独立实现；参考项目是 CC BY-NC-SA 4.0，商用/闭源请勿直接复制其代码。
