import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Minus, X, Check, Trash2, Download, CheckCircle2 } from 'lucide-react';

export interface BagItem {
  id: string;
  name: string;
  size: string;
}

const FAQS = [
  {
    q: 'JubaoDesk 真的全用户永久免费吗？会不会突然弹出商业版限制？',
    a: '是的，JubaoDesk 承诺全用户永久免费，不限制连接时长、不限制绑定设备数量，无广告弹窗，也不会以“疑似商业用途”中断你的会话。',
  },
  {
    q: '什么是“快捷访问”？怎么做到添加设备后不用每次输入密码？',
    a: '在目标电脑的 JubaoDesk 主界面勾选「为此设备授予快捷访问」并设置自定义固定密码；之后在您的设备列表中添加该设备并填写该固定密码，即可实现一键快速连接。如果目标电脑未配置固定密码，连接时系统会自动提示输入临时密码。',
  },
  {
    q: '我需要自己懂服务器、端口或网络配置吗？',
    a: '完全不需要。安装打开 JubaoDesk 即可直接使用，系统在后台全自动为您匹配最优加密直连或高速通道。',
  },
  {
    q: '忘记账号密码怎么办？',
    a: '在客户端或官网登录框点击「找回密码」，输入注册邮箱获取 6 位安全验证码即可在 1 分钟内完成密码重置。',
  },
];

/** 22. Accordion FAQ (Bright White & Blue) */
export function AccordionFaq() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  return (
    <section id="faq" className="mx-auto w-full max-w-[1140px] px-8 py-20 lg:px-14">
      <div className="text-center">
        <span className="rounded-full border border-blue-200 bg-blue-50 px-3.5 py-1 text-xs font-semibold text-blue-700">
          FAQ
        </span>
        <h2 className="mt-4 text-3xl font-extrabold text-slate-900">常见问题解答</h2>
        <p className="mt-2 text-sm text-slate-500">关于免费政策、快捷访问与安全隐私的一切说明</p>
      </div>
      <div className="mt-10 space-y-3.5">
        {FAQS.map((item, idx) => {
          const isOpen = openIdx === idx;
          return (
            <div
              key={item.q}
              className={`overflow-hidden rounded-2xl border bg-white transition-all ${
                isOpen ? 'border-blue-300 shadow-[0_12px_32px_rgba(37,99,235,0.08)]' : 'border-slate-200'
              }`}
            >
              <button
                onClick={() => setOpenIdx(isOpen ? null : idx)}
                className="flex w-full items-center justify-between px-6 py-5 text-left text-base font-semibold text-slate-900 hover:bg-slate-50/70"
              >
                <span>{item.q}</span>
                <span className="ml-4 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  {isOpen ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                </span>
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.22 }}
                    className="overflow-hidden"
                  >
                    <p className="border-t border-slate-100 px-6 py-5 text-sm leading-relaxed text-slate-600">{item.a}</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** 20. Slide-out Drawer + 21. Layout Animation List + 17. Success Feedback */
export function DownloadDrawer({
  open,
  items,
  onClose,
  onRemove,
  onDownloadAll,
}: {
  open: boolean;
  items: BagItem[];
  onClose: () => void;
  onRemove: (id: string) => void;
  onDownloadAll: () => void;
}) {
  const [done, setDone] = useState(false);

  const handleTrigger = () => {
    setDone(true);
    onDownloadAll();
    setTimeout(() => setDone(false), 1800);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-sm"
        >
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white p-7 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">客户端下载清单</h3>
                <p className="text-xs text-slate-500">全平台版本永久免费 · 共 {items.length} 项</p>
              </div>
              <button onClick={onClose} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 flex-1 space-y-3 overflow-y-auto">
              <AnimatePresence initial={false}>
                {items.length === 0 ? (
                  <p className="py-14 text-center text-sm text-slate-400">下载清单为空，点击任意版本卡片添加</p>
                ) : (
                  items.map((item) => (
                    <motion.div
                      key={item.id}
                      layout
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: 40 }}
                      className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-4"
                    >
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{item.name}</div>
                        <div className="mt-0.5 text-xs text-slate-500">{item.size} · ¥0 免费</div>
                      </div>
                      <button
                        onClick={() => onRemove(item.id)}
                        className="rounded-xl p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </motion.div>
                  ))
                )}
              </AnimatePresence>
            </div>

            <div className="border-t border-slate-100 pt-5">
              <div className="mb-4 flex items-center justify-between text-sm">
                <span className="text-slate-500">合计费用</span>
                <span className="font-mono text-lg font-extrabold text-emerald-600">¥0.00</span>
              </div>
              <button
                onClick={handleTrigger}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 text-sm font-semibold text-white shadow-lg hover:from-blue-700 hover:to-sky-600"
              >
                {done ? (
                  <motion.span initial={{ scale: 0.6 }} animate={{ scale: 1 }} className="inline-flex items-center gap-1.5">
                    <Check className="h-4 w-4 text-emerald-200" />
                    已开始获取 v1.2.2 安装包
                  </motion.span>
                ) : (
                  <>
                    <Download className="h-4 w-4" />
                    立即免费下载所选版本
                  </>
                )}
              </button>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** 24. Modal + 25. Error Shake Form (Web Register/Login - Bright Theme) */
export function WebAuthModal({
  open,
  onClose,
  onToast,
  onOpenTerms,
}: {
  open: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
  onOpenTerms?: () => void;
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(true);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [cooldown, setCooldown] = useState(0);
  const [sendingCode, setSendingCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');
  const [shake, setShake] = useState(0);

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const switchMode = (next: 'login' | 'register' | 'forgot') => {
    setMode(next);
    setErr('');
  };

  const handleSendCode = async () => {
    setErr('');
    if (!email.trim()) {
      setErr('请先输入电子邮箱地址');
      setShake((k) => k + 1);
      return;
    }
    setSendingCode(true);
    try {
      const endpoint = mode === 'forgot' ? '/api/v1/auth/forgot-password' : '/api/v1/auth/send-register-code';
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setCooldown(60);
        onToast(d.message || '验证码已发送，请查收邮件');
      } else {
        if (r.status === 429 && typeof d.retryAfter === 'number' && d.retryAfter > 0) {
          setCooldown(d.retryAfter);
        }
        setErr(d.message || '验证码发送失败');
        setShake((k) => k + 1);
      }
    } catch {
      setErr('网络连接异常，请稍后重试');
      setShake((k) => k + 1);
    } finally {
      setSendingCode(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if ((mode === 'login' || mode === 'register') && !agreed) {
      setErr('请先阅读并同意《用户服务协议》');
      setShake((k) => k + 1);
      return;
    }
    setSubmitting(true);
    try {
      const endpoint =
        mode === 'register'
          ? '/api/v1/auth/register'
          : mode === 'forgot'
            ? '/api/v1/auth/reset-password'
            : '/api/v1/auth/login';
      const body =
        mode === 'register'
          ? { username: username.trim(), email: email.trim(), emailCode: emailCode.trim(), password, deviceName: '官网 Web', osInfo: navigator.platform }
          : mode === 'forgot'
            ? { email: email.trim(), code: emailCode.trim(), newPassword: password }
            : { account: (email || username).trim(), password, deviceName: '官网 Web', osInfo: navigator.platform };

      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        if (mode === 'forgot') {
          onToast('密码重置成功，请使用新密码登录');
          setEmailCode('');
          setPassword('');
          switchMode('login');
        } else {
          if (keepSignedIn && d.token) {
            try {
              localStorage.setItem('jubaodesk_web_token', d.token);
            } catch {}
          }
          onToast(mode === 'register' ? `注册成功！欢迎加入 JubaoDesk，${d.user?.username}` : `登录成功，${d.user?.username}`);
          onClose();
        }
      } else {
        setErr(d.message || '请检查输入信息');
        setShake((k) => k + 1);
      }
    } catch {
      setErr('网络连接异常，请稍后重试');
      setShake((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit = !submitting && (mode === 'forgot' || agreed);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm"
        >
          <motion.form
            key={shake}
            initial={{ opacity: 0, scale: 0.96, y: 6, x: shake > 0 ? -10 : 0 }}
            animate={{ opacity: 1, scale: 1, y: 0, x: 0 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 480, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmit}
            className="w-full max-w-[420px] max-h-[88vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white px-8 py-7 shadow-[0_24px_60px_rgba(15,23,42,0.16)]"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-xl font-bold tracking-tight text-slate-900">
                  {mode === 'login' ? '登录 JubaoDesk' : mode === 'register' ? '注册 JubaoDesk 账号' : '找回密码'}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {mode === 'login'
                    ? '使用账号密码登录，同步您的云端设备列表'
                    : mode === 'register'
                      ? '全用户永久免费 · 验证邮箱即可立即使用'
                      : '输入注册邮箱获取 6 位验证码重置登录密码'}
                </p>
              </div>
              <button type="button" onClick={onClose} className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>

            {err && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-600">
                {err}
              </div>
            )}

            <div className="mt-5 space-y-3.5">
              {mode === 'register' && (
                <input
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="设置用户名（2–32 位字符）"
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/80 px-4 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              )}
              <div className="relative">
                <input
                  required
                  type={mode === 'login' ? 'text' : 'email'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    mode === 'register'
                      ? '电子邮箱（接收验证码）'
                      : mode === 'forgot'
                        ? '输入注册时绑定的邮箱'
                        : '用户名或电子邮箱'
                  }
                  className={`h-11 w-full rounded-xl border border-slate-200 bg-slate-50/80 pl-4 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                    mode === 'register' || mode === 'forgot' ? 'pr-28' : 'pr-4'
                  }`}
                />
                {(mode === 'register' || mode === 'forgot') && (
                  <button
                    type="button"
                    disabled={sendingCode || cooldown > 0}
                    onClick={handleSendCode}
                    className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-600 hover:bg-blue-100 disabled:opacity-50"
                  >
                    {sendingCode ? '发送中...' : cooldown > 0 ? `${cooldown}s` : '获取验证码'}
                  </button>
                )}
              </div>
              {(mode === 'register' || mode === 'forgot') && (
                <input
                  required
                  maxLength={6}
                  value={emailCode}
                  onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="输入 6 位邮箱验证码"
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/80 px-4 font-mono text-sm tracking-[0.2em] text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              )}
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'forgot' ? '设置新密码（至少 6 位）' : '登录密码（至少 6 位）'}
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/80 px-4 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div className="mt-4 space-y-3.5">
              {(mode === 'login' || mode === 'register') && (
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <label className="inline-flex cursor-pointer items-center gap-2 select-none">
                    <input
                      type="checkbox"
                      checked={agreed}
                      onChange={(e) => setAgreed(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 accent-blue-600"
                    />
                    <span>
                      我已阅读并同意{' '}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          onOpenTerms?.();
                        }}
                        className="font-medium text-blue-600 hover:underline"
                      >
                        《用户服务协议》
                      </button>
                    </span>
                  </label>
                  {mode === 'login' && (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
                      <input
                        type="checkbox"
                        checked={keepSignedIn}
                        onChange={(e) => setKeepSignedIn(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 accent-blue-600"
                      />
                      <span>保持登录</span>
                    </label>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={!canSubmit}
                className={`h-11 w-full rounded-xl text-sm font-semibold text-white transition-all ${
                  canSubmit
                    ? 'bg-[#2563EB] shadow-[0_8px_20px_rgba(37,99,235,0.28)] hover:bg-[#1D4ED8]'
                    : 'cursor-not-allowed bg-[#93B4FF] shadow-none'
                }`}
              >
                {submitting
                  ? '处理中...'
                  : mode === 'login'
                    ? '登录'
                    : mode === 'register'
                      ? '注册'
                      : '重置密码'}
              </button>

              <div className="pt-1 text-center text-xs text-slate-500">
                {mode === 'login' && (
                  <div className="inline-flex items-center gap-3">
                    <span>
                      忘记密码？{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="font-semibold text-blue-600 hover:underline"
                      >
                        找回密码
                      </button>
                    </span>
                    <span className="text-slate-300">|</span>
                    <span>
                      还没有账号？{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('register')}
                        className="font-semibold text-blue-600 hover:underline"
                      >
                        注册
                      </button>
                    </span>
                  </div>
                )}
                {mode === 'register' && (
                  <span>
                    已有账号？{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-blue-600 hover:underline"
                    >
                      返回登录
                    </button>
                  </span>
                )}
                {mode === 'forgot' && (
                  <span>
                    想起密码了？{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-blue-600 hover:underline"
                    >
                      返回登录
                    </button>
                  </span>
                )}
              </div>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** 19. Toast Notification with Auto-Dismiss Progress Bar */
export function ProgressToast({ message }: { message: string | null }) {
  return (
    <AnimatePresence>
      {message && (
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.95 }}
          className="fixed right-6 bottom-6 z-50 w-96 overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-[0_20px_50px_rgba(15,23,42,0.16)]"
        >
          <div className="flex items-center gap-3 px-5 py-3.5 text-sm font-medium text-slate-800">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-500" />
            <span>{message}</span>
          </div>
          <motion.div
            initial={{ scaleX: 1 }}
            animate={{ scaleX: 0 }}
            transition={{ duration: 2.8, ease: 'linear' }}
            style={{ transformOrigin: 'left' }}
            className="h-1 w-full bg-gradient-to-r from-blue-600 to-sky-400"
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
