import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

export function AuthPage({
  initialMode = 'login',
  onNavigate,
  onToast,
}: {
  initialMode?: 'login' | 'register' | 'forgot';
  onNavigate: (path: string) => void;
  onToast: (msg: string) => void;
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(initialMode);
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

  useEffect(() => {
    setMode(initialMode);
    setErr('');
  }, [initialMode]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const switchMode = (next: 'login' | 'register' | 'forgot') => {
    setMode(next);
    setErr('');
    onNavigate(next === 'login' ? '/login' : next === 'register' ? '/register' : '/forgot');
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
        if (r.status === 429 && typeof d.retryAfter === 'number' && d.retryAfter > 0) setCooldown(d.retryAfter);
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
            : { account: email.trim(), password, deviceName: '官网 Web', osInfo: navigator.platform };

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
          if (d.token) {
            try {
              if (keepSignedIn) {
                localStorage.setItem('jubaodesk_web_token', d.token);
              } else {
                sessionStorage.setItem('jubaodesk_web_token', d.token);
              }
              if (d.user?.username) {
                localStorage.setItem('jubaodesk_web_user', String(d.user.username));
              }
              window.dispatchEvent(new Event('jb-web-auth-change'));
            } catch {}
          }
          onToast(mode === 'register' ? `注册成功！欢迎加入 JubaoDesk，${d.user?.username}` : `登录成功，${d.user?.username}`);
          onNavigate('/');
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
    <div className="min-h-[calc(100vh-80px)] bg-gradient-to-b from-[#EFF6FF] via-[#F8FAFC] to-white px-6 py-14">
      <div className="mx-auto grid w-full max-w-[1040px] grid-cols-1 items-center gap-10 lg:grid-cols-12">
        {/* Left Brand Highlights */}
        <div className="space-y-6 lg:col-span-6">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回官网首页
          </button>
          <div className="flex items-center gap-3">
            <BrandLogo size={42} />
            <span className="text-2xl font-black tracking-tight text-slate-900">JubaoDesk</span>
          </div>
          <h1 className="text-3xl leading-tight font-black tracking-tight text-slate-900 sm:text-4xl">
            一个账号，跨设备同步
            <br />
            <span className="text-blue-600">永久免费 · 无商业限速</span>
          </h1>
          <p className="text-sm leading-relaxed text-slate-600">
            登录 JubaoDesk 云端账号，即可在任意电脑间同步您的托管设备列表、树状分组与一键快捷访问配置。
          </p>
          <ul className="space-y-2.5 text-xs font-medium text-slate-600">
            {[
              '6 位安全邮箱验证码注册与找回密码，防盗号更安心',
              'AES-256-GCM 加密托管快捷访问密码，零明文落盘',
              '改密自动吊销其他端会话，完整 IP 与设备安全审计',
            ].map((item) => (
              <li key={item} className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Right Standalone Auth Card */}
        <div className="lg:col-span-6">
          <motion.form
            key={shake}
            initial={{ opacity: 0, y: 10, x: shake > 0 ? -8 : 0 }}
            animate={{ opacity: 1, y: 0, x: 0 }}
            transition={{ type: 'spring', stiffness: 460, damping: 28 }}
            onSubmit={handleSubmit}
            className="mx-auto w-full max-w-[440px] rounded-3xl border border-slate-200 bg-white px-8 py-8 shadow-[0_20px_50px_rgba(15,23,42,0.08)]"
          >
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              {mode === 'login' ? '登录 JubaoDesk' : mode === 'register' ? '注册 JubaoDesk 账号' : '找回密码'}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {mode === 'login'
                ? '使用账号密码登录，同步您的云端设备列表'
                : mode === 'register'
                  ? '全用户永久免费 · 验证邮箱即可立即使用'
                  : '输入注册邮箱获取 6 位验证码重置登录密码'}
            </p>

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
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/80 px-4 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
              {(mode === 'register' || mode === 'forgot') && (
                <div className="relative">
                  <input
                    required
                    maxLength={6}
                    value={emailCode}
                    onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="输入 6 位邮箱验证码"
                    className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/80 pr-28 pl-4 font-mono text-sm tracking-[0.2em] text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                  <button
                    type="button"
                    disabled={sendingCode || cooldown > 0}
                    onClick={handleSendCode}
                    className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-600 transition-colors hover:bg-blue-100 disabled:opacity-50"
                  >
                    {sendingCode ? '发送中...' : cooldown > 0 ? `${cooldown}s` : '获取验证码'}
                  </button>
                </div>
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

            {(mode === 'login' || mode === 'register') && (
              <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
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
                        onNavigate('/terms');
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
              className={`mt-5 h-11 w-full rounded-xl text-sm font-semibold text-white transition-all ${
                canSubmit
                  ? 'bg-[#2563EB] shadow-[0_8px_20px_rgba(37,99,235,0.28)] hover:bg-[#1D4ED8]'
                  : 'cursor-not-allowed bg-[#93B4FF] shadow-none'
              }`}
            >
              {submitting ? '处理中...' : mode === 'login' ? '登录' : mode === 'register' ? '注册' : '重置密码'}
            </button>

            <div className="mt-5 text-center text-xs text-slate-500">
              {mode === 'login' && (
                <div className="inline-flex items-center gap-3">
                  <span>
                    忘记密码？{' '}
                    <button type="button" onClick={() => switchMode('forgot')} className="font-semibold text-blue-600 hover:underline">
                      找回密码
                    </button>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span>
                    还没有账号？{' '}
                    <button type="button" onClick={() => switchMode('register')} className="font-semibold text-blue-600 hover:underline">
                      注册
                    </button>
                  </span>
                </div>
              )}
              {mode === 'register' && (
                <span>
                  已有账号？{' '}
                  <button type="button" onClick={() => switchMode('login')} className="font-semibold text-blue-600 hover:underline">
                    返回登录
                  </button>
                </span>
              )}
              {mode === 'forgot' && (
                <span>
                  想起密码了？{' '}
                  <button type="button" onClick={() => switchMode('login')} className="font-semibold text-blue-600 hover:underline">
                    返回登录
                  </button>
                </span>
              )}
            </div>

            <div className="mt-5 flex items-center justify-center gap-1.5 border-t border-slate-100 pt-4 text-[11px] text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              <span>端到端加密保护 · 阅读</span>
              <button type="button" onClick={() => onNavigate('/privacy')} className="text-blue-600 hover:underline">
                《隐私政策》
              </button>
            </div>
          </motion.form>
        </div>
      </div>
    </div>
  );
}
