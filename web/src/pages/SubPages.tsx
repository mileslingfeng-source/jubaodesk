import React from 'react';
import { Send, Users, ShieldCheck, Globe, Code2, Lock, Copy, ExternalLink, ArrowLeft, CheckCircle2 } from 'lucide-react';

export const TG_SUPPORT_HANDLE = '@vip8668668';
export const TG_SUPPORT_URL = 'https://t.me/vip8668668';
export const TG_GROUP_URL = 'https://t.me/jubaodesk';
export const GITHUB_REPO_URL = 'https://github.com/mileslingfeng-source/jubaodesk';

function PageShell({
  badge,
  title,
  subtitle,
  onNavigate,
  children,
}: {
  badge: string;
  title: string;
  subtitle: string;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-[calc(100vh-80px)] bg-[#F8FAFC]">
      <section className="border-b border-slate-200/80 bg-gradient-to-b from-[#EFF6FF] via-[#F8FAFC] to-white py-16">
        <div className="mx-auto w-full max-w-[1200px] px-8 lg:px-14">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回首页
          </button>
          <div className="mt-5">
            <span className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
              {badge}
            </span>
            <h1 className="mt-4 text-4xl font-black tracking-tight text-slate-900 sm:text-5xl">{title}</h1>
            <p className="mt-3 max-w-2xl text-base text-slate-600">{subtitle}</p>
          </div>
        </div>
      </section>
      <div className="mx-auto w-full max-w-[1200px] px-8 py-14 lg:px-14">{children}</div>
    </div>
  );
}

export function AboutPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <PageShell
      badge="ABOUT JUBAODESK"
      title="关于 JubaoDesk"
      subtitle="打造全球个人与团队都能无门槛使用的开源、极速、永久免费远程控制平台。"
      onNavigate={onNavigate}
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-xs">
            <h2 className="text-xl font-extrabold text-slate-900">我们的使命</h2>
            <p className="mt-3 text-sm leading-7 text-slate-600">
              市面上主流商业远控工具长期通过「疑似商业用途」弹窗中断、人为限速和高额订阅门槛困扰个人开发者与小微团队。JubaoDesk 致力于以完全开源、透明、零广告的工程架构，提供媲美 TeamViewer 与 ToDesk 的 60fps 超清流畅远程控制体验，并承诺全用户永久免费。
            </p>
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
              {[
                { icon: Globe, title: '全用户永久免费', desc: '不限时长、不限速、不限托管设备数量' },
                { icon: Lock, title: '端到端安全加密', desc: 'Ed25519 密钥校验 + AES-256-GCM 凭据加密' },
                { icon: Code2, title: 'MIT 完全开源', desc: '代码全公开审查，支持企业私有化自建部署' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4">
                    <Icon className="h-5 w-5 text-blue-600" />
                    <div className="mt-3 text-sm font-bold text-slate-900">{item.title}</div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">{item.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-xs">
            <h2 className="text-xl font-extrabold text-slate-900">核心工程亮点</h2>
            <ul className="mt-4 space-y-3 text-sm text-slate-600">
              {[
                '独立桌面客户端支持白天亮色 / 黑夜深色双主题皮肤与系统托盘常驻、开机自启。',
                '一键快捷访问（自定义固定密码）+ 树状设备分组云同步，跨电脑管理零负担。',
                '内置 AI-Native 云端可观测性与零信任 PII 脱敏管道，持续保障 99.9% 连接稳定率。',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <aside className="space-y-5 lg:col-span-4">
          <div className="rounded-3xl border border-blue-200 bg-gradient-to-br from-blue-600 to-sky-500 p-7 text-white shadow-lg">
            <h3 className="text-lg font-extrabold">加入开源社区</h3>
            <p className="mt-2 text-xs leading-relaxed text-blue-50">
              第一时间获取版本更新、使用技巧与开发路线图，与全球用户交流互动。
            </p>
            <div className="mt-5 space-y-2.5">
              <a
                href={TG_GROUP_URL}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-blue-700 hover:bg-blue-50"
              >
                <Users className="h-4 w-4" />
                加入 Telegram 官方交流群
              </a>
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/20"
              >
                访问 GitHub 仓库
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </aside>
      </div>
    </PageShell>
  );
}

export function ContactPage({ onNavigate, onToast }: { onNavigate: (path: string) => void; onToast: (msg: string) => void }) {
  const copyHandle = () => {
    navigator.clipboard?.writeText(TG_SUPPORT_HANDLE).catch(() => {});
    onToast(`已复制 Telegram 客服号 ${TG_SUPPORT_HANDLE}`);
  };

  return (
    <PageShell
      badge="CONTACT & SUPPORT"
      title="联系我们与官方社区"
      subtitle="无论是安装协助、功能建议还是开源协作，我们随时为您提供支持。"
      onNavigate={onNavigate}
    >
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <div className="flex flex-col justify-between rounded-3xl border border-blue-200 bg-white p-7 shadow-xs">
          <div>
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-md">
              <Send className="h-5 w-5" />
            </span>
            <h2 className="mt-5 text-lg font-extrabold text-slate-900">Telegram 官方客服</h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              账号协助、隐私数据注销、定制化部署咨询请直接联系官方 Telegram 客服。
            </p>
            <div className="mt-4 rounded-xl bg-blue-50 px-3.5 py-2.5 font-mono text-sm font-bold text-blue-700">
              {TG_SUPPORT_HANDLE}
            </div>
          </div>
          <div className="mt-6 flex gap-2">
            <button
              type="button"
              onClick={copyHandle}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Copy className="h-3.5 w-3.5" />
              复制账号
            </button>
            <a
              href={TG_SUPPORT_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              立即联系
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-7 shadow-xs">
          <div>
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500 text-white shadow-md">
              <Users className="h-5 w-5" />
            </span>
            <h2 className="mt-5 text-lg font-extrabold text-slate-900">Telegram 官方交流群</h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              加入全球用户交流群，学习无人值守配置、获取最新版本发布通知并反馈体验建议。
            </p>
            <div className="mt-4 rounded-xl bg-slate-50 px-3.5 py-2.5 font-mono text-xs font-semibold text-slate-700">
              {TG_GROUP_URL}
            </div>
          </div>
          <a
            href={TG_GROUP_URL}
            target="_blank"
            rel="noreferrer"
            className="mt-6 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            立即加入交流群
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-7 shadow-xs">
          <div>
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md">
              <Code2 className="h-5 w-5" />
            </span>
            <h2 className="mt-5 text-lg font-extrabold text-slate-900">GitHub 开源社区</h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              遇到程序 Bug 或希望参与代码贡献？欢迎在 GitHub 仓库提交 Issue 或 Pull Request。
            </p>
            <div className="mt-4 rounded-xl bg-slate-50 px-3.5 py-2.5 font-mono text-xs font-semibold text-slate-700 truncate">
              mileslingfeng-source/jubaodesk
            </div>
          </div>
          <a
            href={`${GITHUB_REPO_URL}/issues`}
            target="_blank"
            rel="noreferrer"
            className="mt-6 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:border-blue-300 hover:text-blue-600"
          >
            前往 GitHub Issues
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </PageShell>
  );
}

export function TermsPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <PageShell
      badge="TERMS OF SERVICE"
      title="JubaoDesk 用户服务协议"
      subtitle="生效日期：2026 年 12 月 · 版本 v1.2 · 下载、安装或使用本软件即表示您同意本协议全部条款。"
      onNavigate={onNavigate}
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <aside className="hidden lg:col-span-3 lg:block">
          <div className="sticky top-28 rounded-2xl border border-slate-200 bg-white p-5 text-xs">
            <div className="font-bold text-slate-900">条款目录</div>
            <ul className="mt-3 space-y-2.5 text-slate-600">
              <li><a href="#t1" className="hover:text-blue-600">1. 免费许可与服务范围</a></li>
              <li><a href="#t2" className="hover:text-blue-600">2. 合法授权与合规红线</a></li>
              <li><a href="#t3" className="hover:text-blue-600">3. 账号与凭据安全责任</a></li>
              <li><a href="#t4" className="hover:text-blue-600">4. 知识产权与开源许可</a></li>
              <li><a href="#t5" className="hover:text-blue-600">5. 免责声明与协议更新</a></li>
            </ul>
          </div>
        </aside>
        <article className="space-y-8 rounded-3xl border border-slate-200 bg-white p-8 text-sm leading-7 text-slate-600 shadow-xs lg:col-span-9">
          <section id="t1">
            <h2 className="text-lg font-extrabold text-slate-900">1. 免费许可与服务范围</h2>
            <p className="mt-2">JubaoDesk 面向全球个人与组织用户永久免费提供远程桌面控制、双向文件传输、设备分组云同步与快捷访问服务，不设商业用途弹窗中断或人工限速。</p>
          </section>
          <section id="t2">
            <h2 className="text-lg font-extrabold text-slate-900">2. 合法授权与合规红线</h2>
            <p className="mt-2">您承诺仅在获得目标设备合法所有者明确授权的前提下发起远程连接。严禁将本软件用于未经授权的计算机侵入、数据窃取、隐蔽监控、恶意传播或任何违反适用法律法规的行为。一经发现违规，平台有权立即停用相关账号并保留依法配合追责的权利。</p>
          </section>
          <section id="t3">
            <h2 className="text-lg font-extrabold text-slate-900">3. 账号与凭据安全责任</h2>
            <p className="mt-2">请妥善保管您的账号登录密码及目标设备的固定访问密码。如发现账号异常登录，请第一时间通过注册邮箱验证码找回密码或修改密码；密码更新后，所有旧终端登录会话将自动失效下线。</p>
          </section>
          <section id="t4">
            <h2 className="text-lg font-extrabold text-slate-900">4. 知识产权与开源许可</h2>
            <p className="mt-2">JubaoDesk 源代码基于 MIT License 开源发布。您可以在遵守 MIT 协议的前提下自由使用、修改与私有化部署，但不得冒用官方名义分发植入恶意代码的篡改安装包。</p>
          </section>
          <section id="t5">
            <h2 className="text-lg font-extrabold text-slate-900">5. 免责声明与协议更新</h2>
            <p className="mt-2">本软件按“现状 (AS IS)”提供，因不可抗力、运营商网络故障或用户操作不当造成的间接损失，项目方在法律允许范围内不承担连带赔偿责任。如有疑问请联系 Telegram 官方客服 <strong className="text-blue-600">{TG_SUPPORT_HANDLE}</strong>。</p>
          </section>
        </article>
      </div>
    </PageShell>
  );
}

export function PrivacyPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <PageShell
      badge="PRIVACY POLICY"
      title="JubaoDesk 隐私政策"
      subtitle="我们遵循最小必要原则与零信任数据脱敏标准，全力保护您的远程会话与账号隐私。"
      onNavigate={onNavigate}
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <aside className="hidden lg:col-span-3 lg:block">
          <div className="sticky top-28 rounded-2xl border border-slate-200 bg-white p-5 text-xs">
            <div className="font-bold text-slate-900">隐私目录</div>
            <ul className="mt-3 space-y-2.5 text-slate-600">
              <li><a href="#p1" className="hover:text-blue-600">1. 远程画面与文件零留存</a></li>
              <li><a href="#p2" className="hover:text-blue-600">2. 账号与设备云同步数据</a></li>
              <li><a href="#p3" className="hover:text-blue-600">3. 零信任日志脱敏管道</a></li>
              <li><a href="#p4" className="hover:text-blue-600">4. 用户数据控制与注销权</a></li>
            </ul>
          </div>
        </aside>
        <article className="space-y-8 rounded-3xl border border-slate-200 bg-white p-8 text-sm leading-7 text-slate-600 shadow-xs lg:col-span-9">
          <section id="p1">
            <h2 className="text-lg font-extrabold text-slate-900">1. 远程画面与文件零留存</h2>
            <p className="mt-2">所有远程桌面视频流、键鼠控制指令与文件传输均采用端到端安全加密通道。服务器仅负责点对点打洞信令与加密中继转发，绝不录制、不存储、不审查您的远程画面或任何传输文件内容。</p>
          </section>
          <section id="p2">
            <h2 className="text-lg font-extrabold text-slate-900">2. 账号与设备云同步数据</h2>
            <p className="mt-2">注册云同步账号时仅收集用户名与电子邮箱（用于 6 位安全验证码及密码找回）。登录密码使用高强度 Scrypt 加盐哈希存储，绝不保存明文；您主动保存的设备固定密码均经 AES-256-GCM 加密后落盘。</p>
          </section>
          <section id="p3">
            <h2 className="text-lg font-extrabold text-slate-900">3. 零信任日志脱敏管道</h2>
            <p className="mt-2">为保障账号防盗与软件稳定性，系统会记录登录 IP、大致国家/城市以及经脱敏处理的崩溃诊断信息。所有密码、令牌、邮箱、手机号等敏感字段在离开客户端前均会被强制替换为 <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">[REDACTED]</code>。</p>
          </section>
          <section id="p4">
            <h2 className="text-lg font-extrabold text-slate-900">4. 用户数据控制与注销权</h2>
            <p className="mt-2">您可随时在客户端移除托管设备或重置密码。如需彻底注销账号及清除云端关联记录，请通过 Telegram 官方客服 <strong className="text-blue-600">{TG_SUPPORT_HANDLE}</strong> 联系我们，我们将在核验身份后及时处理。</p>
          </section>
        </article>
      </div>
    </PageShell>
  );
}
