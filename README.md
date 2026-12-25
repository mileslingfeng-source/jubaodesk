<div align="center">

<img src="assets/jubaodesk.png" alt="JubaoDesk Logo" width="112" height="112" />

# JubaoDesk

**Enterprise-Grade, 100% Free, Open-Source Remote Desktop Control Platform**  
**专业级 · 全用户永久免费 · 开源远程桌面控制软件（TeamViewer / ToDesk 开源平替）**

[![Official Website](https://img.shields.io/badge/Official_Website-desk.agentsai.top-2563EB?style=for-the-badge&logo=googlechrome&logoColor=white)](https://desk.agentsai.top)
[![Download Windows](https://img.shields.io/badge/Download_Windows_x64-v1.8.3_Free-10B981?style=for-the-badge&logo=windows&logoColor=white)](https://desk.agentsai.top)
[![License: MIT](https://img.shields.io/badge/License-MIT-0EA5E9?style=for-the-badge)](LICENSE)
[![CI Status](https://img.shields.io/github/actions/workflow/status/mileslingfeng-source/jubaodesk/ci.yml?style=for-the-badge&label=CI)](https://github.com/mileslingfeng-source/jubaodesk/actions)

**[🌐 访问官网立即免费下载 (Official Website)](https://desk.agentsai.top)** · **[📖 快速自建部署](#-quick-start-self-hosting)** · **[🐛 提交反馈](https://github.com/mileslingfeng-source/jubaodesk/issues/new/choose)**

</div>

---

## Why JubaoDesk? / 为什么选择 JubaoDesk？

大多数商业远程控制软件（TeamViewer / ToDesk 等）对个人与团队频繁施加时长限制、限速或「疑似商业用途」弹窗中断。**JubaoDesk 承诺全用户永久免费、零广告、不限速、代码完全开源透明**：

| 核心能力 | **JubaoDesk (开源免费)** | TeamViewer | ToDesk |
| :--- | :---: | :---: | :---: |
| **全用户永久免费 / 无商业中断弹窗** | **✅ 100% 永久免费** | ❌ 频繁误判商业限流 | ❌ 免费版限速/限时长 |
| **端到端加密 + 零明文密码存储** | **✅ Ed25519 + AES-256-GCM** | ✅ | ✅ |
| **一键快捷访问（固定密码免密直连）** | **✅ 免费开放** | 💰 付费 | 💰 付费 |
| **无限设备云同步 & 树状分组管理** | **✅ 免费开放** | 💰 付费 | 💰 付费 |
| **白天亮色 / 黑夜深色双主题** | **✅ 原生支持** | ✅ | ✅ |
| **完全开源 & 支持企业私有化自建** | **✅ MIT 开源** | ❌ 闭源 | ❌ 闭源 |
| **AI-Native 云端可观测性与异常诊断** | **✅ 内置开放** | ❌ | ❌ |

> **立即体验**：无需自己搭建服务器，前往官网 **[https://desk.agentsai.top](https://desk.agentsai.top)** 免费下载 Windows 客户端，安装打开即可使用！如果觉得好用，欢迎点亮右上角 **⭐ Star** 支持项目持续迭代！

---

## Core Architecture / 核心技术架构

- **Desktop Client (`app/`)**: Electron 35 + React 19 + Tailwind CSS 4 + Framer Motion
  - 默认白蓝清爽主题，支持顶部栏一键切换黑夜主题并持久记忆。
  - 允许远程控制（9 位 ID + 随机密码 + 自定义固定密码快捷访问）与控制远程设备（远程桌面 / 文件传输 / 仅查看）。
  - 系统托盘驻留、开机自动启动、30 秒实时在线心跳、软件内一键检查更新。
  - 严格消费者视角设计：客户端零暴露任何底层服务器参数或运维术语。
- **Zero-Dependency Backend (`backend/`)**: Node.js 22 (`node:http` + `node:sqlite` WAL)
  - 零第三方 npm 运行时依赖，4 核 8G 单机即可支撑高并发稳定运行。
  - 6 位邮箱验证码注册与找回密码（SHA-256 哈希存库 + 60s 冷却 + 10 次/小时 IP 防刷 + 5 次错误熔断）。
  - 全链路安全加固：Scrypt 密码哈希、`token_version` 改密吊销旧端会话、10 次登录失败锁定、1 MB 防 DoS 请求体限制。
- **AI-Native Observability & Data Center (`backend/telemetry-*.mjs` & `analytics-db.mjs`)**
  - OpenTelemetry 语义兼容 JSON Schema、W3C `traceparent` 透传、20 条 FIFO 面包屑、500 条分级环形缓冲、Gzip 批量上报 + 60s 熔断器。
  - 强制 PII 零信任脱敏（`password / token / authorization / cookie / email / phone / id_card` 统一替换为 `[REDACTED]`）。
  - 只读 AI 诊断接口：`/internal/ai/issues/top`、`/internal/ai/issues/{fingerprint}/context`、`/internal/ai/traces/{trace_id}`。
  - 企业级数据中台：每日访问量 (PV/UV)、安装包下载量、客户端装机量、远程使用次数、宿主机网卡实时流量监控与安全拦截审计。
- **Mobile Clients (`mobile/`)**: Android (`.apk`) & iOS (`.ipa`) via React 19 + Capacitor 6
  - 支持云端设备同步、实时 WSS 远程桌面画面渲染（FPS / 延迟监控）、触控板/直点双模式、长按右键、双指滚轮、常用 PC 组合键与离线设备自动禁连。
- **24/7 AI Security & Ops Guardian (`backend/ai-guardian.mjs` & `ai-llm.mjs`)**
  - 常驻 AI 守护智能体（支持 DeepSeek 主引擎 + 通义千问热备自动故障转移）：30s 自动运维巡检、0–100 安全健康评分、扫描探针/暴力注册/爆破自动封禁、一次性垃圾邮箱拦截、SQLite WAL 自动压缩自愈与总后台 AI 运维对话控制台。
- **Official Website & Hidden Operator Console (`web/`)**: React 19 + Vite 6
  - 宽屏白蓝现代官网，与运营总后台完全解耦（公开页面零后台入口链接；生产彻底关闭 SourceMap 与调试符号）。

---

## Quick Start (Self-Hosting) / 私有化自建指南

### 1. Backend Platform API

```bash
cp .env.example backend/.env
# Edit backend/.env with your own JUBAODESK_SECRET, ADMIN_INIT_PASSWORD, and mail settings
cd backend
node --experimental-sqlite server.mjs
```

### 2. Official Website & Hidden Console

```bash
cd web
npm ci
npm run build
# Serve web/dist behind Nginx and proxy /api/v1/ and /internal/ai/ to 127.0.0.1:3800
```

### 3. Desktop Client Build

```bash
cp .env.example app/.env.local
# Configure your own JUBAODESK_SERVER_HOST, JUBAODESK_SERVER_DOMAIN, JUBAODESK_SERVER_KEY
cd app
npm ci
npm run build
```

### 4. Run Automated Unit Tests

```bash
node --experimental-sqlite --test backend/telemetry.test.mjs backend/guardian.test.mjs
```

### 5. Documentation & Handoff

- **Version History**: [CHANGELOG.md](CHANGELOG.md)
- **Engineering Guardrails**: [AGENTS.md](AGENTS.md)
- **Full Architecture & Lessons Learned**: [docs/PROJECT_HANDOFF.md](docs/PROJECT_HANDOFF.md)

---

## Community & Support

- **Official Website & Free Download**: [https://desk.agentsai.top](https://desk.agentsai.top)
- **Telegram Official Group (官方交流群)**: [https://t.me/jubaodesk](https://t.me/jubaodesk)
- **Telegram Support (官方客服)**: [@vip8668668](https://t.me/vip8668668)
- **Bug Reports & Feature Requests**: [GitHub Issues](https://github.com/mileslingfeng-source/jubaodesk/issues)
- **Security Policy**: See [SECURITY.md](SECURITY.md)
- **License**: Released under the [MIT License](LICENSE)
