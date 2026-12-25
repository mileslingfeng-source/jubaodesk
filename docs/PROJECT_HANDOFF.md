# JubaoDesk 全景工程交接与踩坑复盘手册（AI 必读）

> **最后更新**：2026-12-25 · **当前版本**：`v1.8.2` + AI 守护双模型（DeepSeek + 通义千问）  
> **定位**：面向全球终端用户的永久免费、开源、全平台远程桌面控制软件（官网 `https://desk.agentsai.top`）。  
> **核心铁律**：新会话 AI 接手前必须先读 [AGENTS.md](../AGENTS.md)、[CHANGELOG.md](../CHANGELOG.md) 和本文档，严禁回退已有功能或重踩已解决的坑。

---

## 一、全栈架构与代码地图

| 模块 | 目录 / 关键文件 | 技术栈与职责 |
| :--- | :--- | :--- |
| **Windows 桌面端** | `app/src/`、`app/electron/main.ts`、`engine.ts`、`mobile-host.ts`、`telemetry.ts` | Electron 35 + React 19 + Tailwind 4 + 内嵌远控引擎；托盘常驻、30s 心跳、被控透明悬浮窗 `SessionHud`、WSS 移动端被控推流（WGC/DXGI 主引擎 + GDI+ 回退）与 Win32 键鼠执行器 |
| **移动端 (Android/iOS)** | `mobile/src/App.tsx`、`components/MobileAuthSheet.tsx`、`components/MobileRemoteSession.tsx`、`lib/api.ts` | React 19 + Vite 6 + Tailwind 4 + Capacitor 6；4-Tab 原生壳（远程/设备/账号/设置）、云端设备同步、实时 WSS 桌面画布（触控板/直点/滚轮/热键/文本）、离线设备自动禁连 |
| **零依赖后端平台** | `backend/server.mjs`、`db.mjs`、`ws-relay.mjs`、`ai-guardian.mjs`、`ai-llm.mjs`、`anymail.mjs`、`analytics-db.mjs`、`telemetry-*.mjs` | Node.js 22 原生 `node:http` + `node:sqlite` (WAL)；账号/OTP/设备/会话管理、RFC 6455 WSS 双工中继、AI-Native 遥测、7×24 AI 守护智能体（DeepSeek 主 + 通义千问热备） |
| **官网与隐藏总后台** | `web/src/pages/OfficialSite.tsx`、`pages/AdminPortal.tsx`、`components/AiGuardianPanel.tsx`、`components/AdminAnalyticsPanels.tsx` | React 19 + Vite 6；亮色白蓝独立路由官网（零后台入口链接）+ 隐藏运营总后台（数据大盘、AI 守护中心、增长/流量/安全中心、用户/设备/日志/AI 异常/DB 管理） |
| **打包与 CI 流水线** | `installer/JubaoDesk.iss`、`scripts/bump_version.ps1`、`.github/workflows/ci.yml`、`build-android-apk.yml`、`build-ios-ipa.yml` | Windows Inno Setup 6 (`JubaoDesk-Setup-x.y.z-x64.exe`)、GitHub Actions 自动出签名的 Android APK 与双模式 iOS IPA（无 Apple Secrets 出通用 `Unsigned.ipa`，配齐 Secrets 出 1 年 `AdHoc.ipa`） |

---

## 二、生产运行环境拓扑（零明文密钥说明）

- **公网域名**：`https://desk.agentsai.top`（经 Cloudflare，**严禁封禁中国大陆 IP**）
- **生产后端容器**：`jubaodesk-platform`（`node:22-alpine`，`--network host`，监听 `127.0.0.1:3800`）
  - 源码挂载：`/opt/jubaodesk/platform -> /app`
  - 数据挂载：`/opt/jubaodesk/platform-data -> /app/data`（SQLite WAL）
  - 私密环境变量：`/etc/jubaodesk/platform.env`（`chmod 600`，含 `JUBAODESK_SECRET`、`ANYMAIL_API_KEY`、`DEEPSEEK_API_KEY`、`QWEN_API_KEY`、`TELEMETRY_AI_KEY`，**严禁提交到 Git**）
- **官网与总后台静态产物**：`/opt/jubaodesk/web-dist`（零 `.map` 文件）
- **Nginx 反代与限流**：
  - 主站点配置：`/etc/nginx/sites-available/desk.agentsai.top.conf`
  - 限流区域：`/etc/nginx/conf.d/jubaodesk-ratelimit.conf`（认证接口 `10r/m burst=12`、普通 API `30r/s burst=60`、单 IP 并发连接 `40`）
  - 路径映射：`/api/v1/` & `/ws/mobile` & `/internal/ai/` → `127.0.0.1:3800`；`/ws/id` → `21118`；`/ws/relay` → `21119`

---

## 三、近期踩过的坑与永久正确解法（防重蹈覆辙 Top 10）

| # | 踩过的坑 / 症状 | 根本原因 | 正确解法与永久防线 |
| :--- | :--- | :--- | :--- |
| 1 | 桌面端登录报 403 / UI 吐出大段 Nginx HTML 代码 | Electron 请求未带 `User-Agent` 被 Nginx 防扫规则硬杀，且错误直接透传 HTML | 所有桌面请求必须带 `JubaoDesk-Desktop/<ver>` UA；前后端统一经过用户友好文案脱敏器，绝不吐 HTML/堆栈 |
| 2 | 黑夜模式导航栏/卡片出现「白底白字」 | Tailwind v4 中把 `bg-white`/`bg-blue-50` 与 `dark:bg-gradient-to-*` 混用未重置 `dark:bg-[#...]` | 暗色梯度必须显式重置深色底色；每次 UI 改动必须昼夜双主题核验 |
| 3 | 注册页「获取验证码」按钮放错在邮箱框里 | 表单布局偏差 | 永久约束：OTP 按钮必须放在 6 位验证码输入框右侧 |
| 4 | 被控端仍弹出第三方引擎控制窗口或出现第三方品牌名 | 仅配 `hide-cm='Y'` 不够，部分连接流程仍拉起原生 CM 窗口；PowerShell 输出含 CLIXML 污染 PID 解析 | 改为纯 C# `HideByPids` + CLIXML-safe `CMPID` 解析器静默隐藏，且仅在被控端显示右下角透明左缩进 `SessionHud` |
| 5 | 连接过程中弹窗再输一次密码 | 客户端未在启动前预校验，且手机端 `v1.8.0` 传参 `targetDeviceId` 与后端 `remoteId` 不一致 | 统一在发起远控前调 `POST /api/v1/devices/verify-password`（兼容 `remoteId` / `targetDeviceId`），通过后才签发 120s `sessionTicket` 或拉起远控 |
| 6 | 手机端连接 PC 一直停在静态画面或卡在「正在建立实时画面流」 | `v1.8.0` 无真实视频流；后续 `mobile-host.ts` 同步写盘日志阻塞 + PowerShell 5.1 不支持 `-shr` + 锁屏无交互桌面 DC | 落地零依赖 WSS 中继 `ws-relay.mjs` + PC 端 WGC/DXGI 主引擎 + GDI+（`BitConverter`）回退；移除同步写盘；手机端加 10s 首帧超时提示 |
| 7 | iOS IPA 安装报 `DuplicateIdentifier` (`CapacitorStatusBar.framework` 与 `Cordova.framework` 同 ID) | `xcodebuild` 命令行传了 `PRODUCT_BUNDLE_IDENTIFIER=...` 把所有 CocoaPods Framework 的 ID 都覆盖成了主 App ID | 在 `build-ios-ipa.yml` 中仅修改 `project.pbxproj` 里主 `App` target 的 `PRODUCT_BUNDLE_IDENTIFIER`，严禁传命令行全局覆盖 |
| 8 | 离线电脑在设备列表仍显示可点击「快速连接」 | 后端新增设备写死 `is_online=1` 且未联动 WSS 断连事件；前端未对 `!isOnline` 禁连 | 新增设备默认按真实在线态置 `0`；WSS 断连秒级置离线、心跳 TTL 收紧至 45s；PC/手机离线设备统一灰标「离线」且禁用按钮为「设备离线」 |
| 9 | 打包出来的 Windows 安装包内容还是旧版本 | `ISCC.exe` 打包的是 `stage_v120/` 目录，忘记先把新编译的 `app/dist` 和 `app/dist-electron` 同步进去 | 每次打 Windows 安装包前必须先同步 `app/dist`、`app/dist-electron`、`app/package.json` 到 `stage_v120/resources/app/` |
| 10 | 大流量注册/登录会雪崩 + 生产包泄漏 2.1 MB `.js.map` | 注册/登录同步 `await lookupGeoIp` 受限 45 req/min；Vite 配了 `sourcemap: 'hidden'` 且被拷贝进发布目录 | 认证热路径改用非阻塞 `getGeoFast`；全端 Vite 强制 `sourcemap: false` + 剥离 `console`/`debugger`；加 Nginx 三层限流 + AI 守护智能体 |

---

## 四、移动端 IPA 双包说明
- `dist/JubaoDesk-x.y.z-Unsigned.ipa`：**通用无签名母包**（GitHub Actions 产出，供外部用户或任何签名工具/开发者账号重签安装）。
- `dist/JubaoDesk-x.y.z-Signed.ipa`：**设备签名成品包**（仅含特定团队与已登记设备 UDID 的 365 天描述文件，供内部真机直装，不对外分发）。

---

## 五、标准验证与回归命令（每次改完必跑）

```powershell
# 1. 后端全部单元测试（Telemetry + AI Guardian）
node --test backend/telemetry.test.mjs backend/guardian.test.mjs

# 2. 官网/总后台、桌面端、移动端编译校验
cd web ; npm.cmd run build
cd ..\app ; npm.cmd run build
cd ..\mobile ; npm.cmd run build

# 3. 确认生产构建产物零 .map 泄漏
Get-ChildItem web\dist,app\dist,mobile\dist -Recurse -Filter "*.map"

# 4. 统一升版脚本（发版必用）
powershell -ExecutionPolicy Bypass -File scripts\bump_version.ps1 -Version <x.y.z>
```

---

## 六、后续可选演进路线（Backlog）
1. **跨平台桌面端**：在 Windows 完全稳定基础上，按需扩展 macOS (`.dmg`) 与 Linux (`.AppImage` / `.deb`) 桌面客户端打包流水线。
2. **移动端 H.264 / WebRTC 硬件编码升级**：当前 WSS 自适应 JPEG 流已实现全端真机可用，后续高帧率游戏/视频场景可平滑演进为 WebRTC DataChannel + H.264 硬编流。
3. **总后台 AI 守护定时巡检告警推送**：接入 Telegram Bot 告警，高危攻击或高防触发时自动推送摘要到管理员 TG。
