import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Send, Users, ShieldCheck, FileText, Info, MessageCircle, ExternalLink, Copy } from 'lucide-react';

export type LegalModalType = 'about' | 'contact' | 'terms' | 'privacy' | null;

export const TG_SUPPORT_HANDLE = '@vip8668668';
export const TG_SUPPORT_URL = 'https://t.me/vip8668668';
export const TG_GROUP_URL = 'https://t.me/jubaodesk';
export const GITHUB_REPO_URL = 'https://github.com/mileslingfeng-source/jubaodesk';

export function LegalContactModal({
  type,
  onClose,
  onToast,
}: {
  type: LegalModalType;
  onClose: () => void;
  onToast?: (msg: string) => void;
}) {
  const copyHandle = () => {
    navigator.clipboard?.writeText(TG_SUPPORT_HANDLE).catch(() => {});
    onToast?.(`已复制 Telegram 客服号 ${TG_SUPPORT_HANDLE}`);
  };

  const titleMap: Record<Exclude<LegalModalType, null>, { title: string; subtitle: string; icon: React.ComponentType<{ className?: string }> }> = {
    about: { title: '关于 JubaoDesk', subtitle: '开源、专业、全用户永久免费的远程控制平台', icon: Info },
    contact: { title: '联系我们与官方社区', subtitle: '技术支持、功能建议与用户交流群', icon: MessageCircle },
    terms: { title: 'JubaoDesk 用户服务协议', subtitle: '生效日期：2026 年 12 月 · 版本 v1.2', icon: FileText },
    privacy: { title: 'JubaoDesk 隐私政策', subtitle: '端到端加密与最小必要数据保护声明', icon: ShieldCheck },
  };

  const meta = type ? titleMap[type] : null;
  const Icon = meta?.icon || Info;

  return (
    <AnimatePresence>
      {type && meta && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 460, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-[min(560px,84vh)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-7 py-5">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                  <Icon className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{meta.title}</h3>
                  <p className="text-xs text-slate-500">{meta.subtitle}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭"
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-7 py-6 text-sm leading-relaxed text-slate-600">
              {type === 'about' && (
                <>
                  <p>
                    <strong className="text-slate-900">JubaoDesk</strong> 是一款面向全球个人与团队用户的开源免费远程桌面控制软件，致力于提供媲美 TeamViewer / ToDesk 的流畅体验，同时彻底消除商业版弹窗中断、限速与高额订阅门槛。
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                      <div className="font-bold text-slate-900">全用户永久免费</div>
                      <p className="mt-1 text-xs text-slate-500">无广告、不限连接时长、不限设备数量，一键快捷访问与云同步分组全部免费开放。</p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                      <div className="font-bold text-slate-900">开源透明 · 端到端加密</div>
                      <p className="mt-1 text-xs text-slate-500">基于 MIT 协议开源，所有远程连接采用端到端安全加密，固定密码云端使用 AES-256-GCM 保护。</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3 pt-2">
                    <a
                      href={TG_GROUP_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <Users className="h-4 w-4" />
                      加入 Telegram 官方交流群
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <a
                      href={GITHUB_REPO_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-600"
                    >
                      访问 GitHub 开源仓库
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </>
              )}

              {type === 'contact' && (
                <>
                  <p>如果您在使用 JubaoDesk 过程中遇到任何问题、需要协助或有新功能建议，欢迎通过以下官方渠道联系我们：</p>
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/60 p-4">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
                          <Send className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-sm font-bold text-slate-900">Telegram 官方客服</div>
                          <div className="font-mono text-xs font-semibold text-blue-700">{TG_SUPPORT_HANDLE}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={copyHandle}
                          className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          复制账号
                        </button>
                        <a
                          href={TG_SUPPORT_URL}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                        >
                          立即联系
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500 text-white">
                          <Users className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-sm font-bold text-slate-900">Telegram 官方交流群</div>
                          <div className="font-mono text-xs text-slate-600">{TG_GROUP_URL}</div>
                        </div>
                      </div>
                      <a
                        href={TG_GROUP_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-600"
                      >
                        加入交流群
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                      <div>
                        <div className="text-sm font-bold text-slate-900">GitHub 开源社区 / Bug 反馈</div>
                        <div className="text-xs text-slate-500">提交 Issue 或参与 Pull Request 贡献代码</div>
                      </div>
                      <a
                        href={`${GITHUB_REPO_URL}/issues`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-600"
                      >
                        前往 Issues
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                </>
              )}

              {type === 'terms' && (
                <>
                  <p>欢迎使用 JubaoDesk。下载、安装、注册或使用本软件即表示您已阅读并同意遵守以下《用户服务协议》：</p>
                  <h4 className="font-bold text-slate-900">1. 免费许可与服务范围</h4>
                  <p>JubaoDesk 面向所有个人与组织用户免费提供远程桌面控制、文件传输、设备分组云同步与快捷访问功能。源码基于 MIT 协议开源。</p>
                  <h4 className="font-bold text-slate-900">2. 合法授权与合规红线</h4>
                  <p>您必须仅在获得目标设备所有者明确授权的前提下发起远程连接。严禁将本软件用于未经授权的远程侵入、数据窃取、隐蔽监控或任何违反当地法律法规的活动。一经发现，平台有权立即停用相关账号并保留依法配合追责的权利。</p>
                  <h4 className="font-bold text-slate-900">3. 账号与密码安全</h4>
                  <p>请妥善保管您的登录密码与设备固定访问密码。如发现异常登录，请立即通过邮箱验证码找回密码或修改密码（修改后其他终端会话将自动失效）。</p>
                  <h4 className="font-bold text-slate-900">4. 免责声明</h4>
                  <p>本软件按“现状 (AS IS)”提供，因不可抗力、第三方网络故障或用户操作不当导致的间接损失，项目方在法律允许范围内不承担连带赔偿责任。</p>
                </>
              )}

              {type === 'privacy' && (
                <>
                  <p>JubaoDesk 高度重视用户隐私与数据安全，遵循“最小必要原则”与“零信任脱敏”标准：</p>
                  <h4 className="font-bold text-slate-900">1. 远程画面与传输加密</h4>
                  <p>您的远程桌面画面、键鼠指令与传输文件均采用端到端安全加密通道，服务器不录制、不存储、不审查您的远程屏幕内容或传输文件。</p>
                  <h4 className="font-bold text-slate-900">2. 账号与设备云同步数据</h4>
                  <p>注册账号时仅收集用户名、电子邮箱（用于 6 位安全验证码与找回密码）与加密后的密码哈希（Scrypt，绝不存储明文）。您主动添加的设备固定密码均经 AES-256-GCM 加密落盘。</p>
                  <h4 className="font-bold text-slate-900">3. 安全审计与诊断日志脱敏</h4>
                  <p>为保障账号防盗与软件稳定性，系统会记录登录 IP、大致国家/城市及脱敏后的崩溃诊断日志；所有密码、Token、邮箱、手机号等敏感字段在离开客户端前均强制替换为 <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">[REDACTED]</code>。</p>
                  <h4 className="font-bold text-slate-900">4. 您的数据权利与联系方式</h4>
                  <p>您可以随时在客户端删除云端设备或通过 Telegram 官方客服 <strong className="text-blue-600">{TG_SUPPORT_HANDLE}</strong> 申请注销账号及彻底清除关联数据。</p>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="flex shrink-0 justify-end border-t border-slate-100 bg-slate-50/70 px-7 py-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-[#2563EB] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                关闭
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
