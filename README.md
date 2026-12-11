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

## 7. 远程控制（公网中继）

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

## 8. 文件结构

```
host/web/
├── index.html                 # 首页
├── player/index.html          # 脚本播放器
├── wave/index.html            # 波形控制器
├── editor/index.html          # 波形编辑器
├── manual/index.html          # 手动测试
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
│   ├── relay.js               # 公网中继客户端
│   ├── page-remote-master.js / page-remote-slave.js
│   ├── app.js                 # 按 data-page 初始化
│   └── bundle.js              # 自动生成，页面实际加载
├── build_bundle.py
├── start.bat
└── examples/
```

---

## 9. 点击没反应 / 页面空白

1. 旧缓存：`Ctrl+F5` 强制刷新，或关掉旧标签重开。
2. 打开的是 `index.html`，不是 `js/app.js`。
3. F12 → Network 应看到 `bundle.js?v=14`，不是 `app.js`。
4. 仍空白：双击 `start.bat`，或 `python -m http.server 8080`。
5. `manifest.webmanifest` 在 `file://` 下失败正常，不影响页面。

---

## 10. 已知限制

- 单轴、无正反转；多轴只取 L0。
- 没有 TCode / OSR2 位置兼容；这是“节奏/强度设备”。
- 最大 SPM 180 是当前标称值，实际以电机/负载标定为准。
- xToys/Intiface 走 Lovense 模式时也经过固件的最大安全强度/死区；平台自己的强度上限仍建议保留。
- iOS 无 Web Bluetooth，只能 WiFi WS。
- 参考过 `Web-UFO-Player` 的布局/交互，代码为独立实现；参考项目是 CC BY-NC-SA 4.0，商用/闭源请勿直接复制其代码。
