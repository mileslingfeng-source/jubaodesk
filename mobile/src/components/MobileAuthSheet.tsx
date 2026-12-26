import React, { useEffect, useState } from 'react';
import { X, User, Mail, KeyRound, Lock, Eye, EyeOff } from 'lucide-react';
import logoImg from '../assets/logo.png';
import { apiRequest, setStoredToken } from '../lib/api';
import type { AuthUser } from '../types';

type AuthMode = 'login' | 'register' | 'forgot';

interface Props {
  onClose: () => void;
  onSuccess: (user: AuthUser) => void;
  onToast: (msg: string) => void;
}

export function MobileAuthSheet({ onClose, onSuccess, onToast }: Props) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [account, setAccount] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const deviceLabel = /iPhone|iPad|iOS/i.test(navigator.userAgent) ? 'iPhone 客户端' : 'Android 客户端';

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setPassword('');
    setConfirmPwd('');
    setCode('');
    setError('');
    setShowPwd(false);
  };

  const handleSendCode = async () => {
    setError('');
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('请输入有效的电子邮箱地址');
      return;
    }
    setLoading(true);
    const endpoint = mode === 'forgot' ? '/api/v1/auth/forgot-password' : '/api/v1/auth/send-register-code';
    const res = await apiRequest(endpoint, { method: 'POST', body: { email: cleanEmail }, token: '' });
    setLoading(false);
    if (res.ok) {
      setCooldown(60);
      onToast(res.data.message || '验证码已发送，请查收邮件');
    } else {
      setError(res.data.message || '验证码发送失败');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'register') {
      if (!/^\d{6}$/.test(code.trim())) return setError('请输入 6 位邮箱验证码');
      if (password.length < 6) return setError('密码长度至少需要 6 位');
      if (password !== confirmPwd) return setError('两次输入的密码不一致');
    }
    if (mode === 'forgot') {
      if (!/^\d{6}$/.test(code.trim())) return setError('请输入 6 位邮箱重置验证码');
      if (password.length < 6) return setError('新密码长度至少需要 6 位');
    }
    setLoading(true);
    if (mode === 'login') {
      const res = await apiRequest<{ token?: string; user?: AuthUser }>('/api/v1/auth/login', {
        method: 'POST',
        token: '',
        body: { account: account.trim(), password, deviceName: deviceLabel, osInfo: navigator.platform || 'Mobile' },
      });
      setLoading(false);
      if (res.ok && res.data.token && res.data.user) {
        setStoredToken(res.data.token);
        onSuccess(res.data.user);
        onToast(`欢迎回来，${res.data.user.username}`);
        onClose();
      } else {
        setError(res.data.message || '账号或密码错误');
      }
      return;
    }

    if (mode === 'register') {
      const res = await apiRequest<{ token?: string; user?: AuthUser }>('/api/v1/auth/register', {
        method: 'POST',
        token: '',
        body: {
          username: username.trim(),
          email: email.trim(),
          emailCode: code.trim(),
          password,
          deviceName: deviceLabel,
          osInfo: navigator.platform || 'Mobile',
        },
      });
      setLoading(false);
      if (res.ok && res.data.token && res.data.user) {
        setStoredToken(res.data.token);
        onSuccess(res.data.user);
        onToast('注册成功并已自动登录');
        onClose();
      } else {
        setError(res.data.message || '注册失败');
      }
      return;
    }

    const res = await apiRequest('/api/v1/auth/reset-password', {
      method: 'POST',
      token: '',
      body: { email: email.trim(), code: code.trim(), newPassword: password },
    });
    setLoading(false);
    if (res.ok) {
      onToast('密码重置成功，请使用新密码登录');
      setAccount(email.trim());
      switchMode('login');
    } else {
      setError(res.data.message || '重置失败');
    }
  };

  const inputCls =
    'h-12 w-full rounded-2xl border border-slate-200 bg-slate-50 pr-4 pl-11 text-[14px] text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-white dark:placeholder:text-slate-500';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-xs sm:items-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="safe-bottom w-full max-w-md rounded-t-3xl border border-slate-200 bg-white px-6 pt-5 pb-7 shadow-2xl sm:rounded-3xl dark:border-white/10 dark:bg-[#11192B]"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src={logoImg} alt="JubaoDesk" className="h-9 w-9 rounded-xl object-contain" />
            <div>
              <h3 className="text-[17px] font-bold text-slate-900 dark:text-white">
                {mode === 'login' ? '登录 JubaoDesk' : mode === 'register' ? '免费注册账号' : '找回密码'}
              </h3>
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400">全端设备云同步 · 永久免费</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 active:bg-slate-100 dark:active:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="mt-5 space-y-3">
          {mode === 'login' && (
            <>
              <div className="relative">
                <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  required
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                  placeholder="用户名或电子邮箱"
                  className={inputCls}
                />
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  required
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="登录密码"
                  className={`${inputCls} pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute top-1/2 right-3.5 -translate-y-1/2 text-slate-400"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </>
          )}

          {(mode === 'register' || mode === 'forgot') && (
            <>
              {mode === 'register' && (
                <div className="relative">
                  <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="设置用户名（2–32 位）"
                    className={inputCls}
                  />
                </div>
              )}

              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={mode === 'register' ? '电子邮箱（接收验证码）' : '注册时绑定的电子邮箱'}
                  className={inputCls}
                />
              </div>

              {/* Guardrail: OTP send button strictly placed on the right side of the 6-digit OTP row */}
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  required
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="输入 6 位邮箱验证码"
                  className={`${inputCls} pr-28 font-mono tracking-[0.2em]`}
                />
                <button
                  type="button"
                  disabled={loading || cooldown > 0}
                  onClick={handleSendCode}
                  className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-xl bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-600 disabled:opacity-50 dark:bg-[#162544] dark:text-sky-300"
                >
                  {cooldown > 0 ? `${cooldown}s` : '获取验证码'}
                </button>
              </div>

              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  required
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'forgot' ? '设置新密码（≥6位）' : '设置登录密码（≥6位）'}
                  className={`${inputCls} pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute top-1/2 right-3.5 -translate-y-1/2 text-slate-400"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {mode === 'register' && (
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    required
                    type={showPwd ? 'text' : 'password'}
                    value={confirmPwd}
                    onChange={(e) => setConfirmPwd(e.target.value)}
                    placeholder="再次确认密码"
                    className={inputCls}
                  />
                </div>
              )}
            </>
          )}
        </div>

        <button
          type="submit"
          disabled={loading}
          className="mt-5 h-12 w-full rounded-2xl bg-[#2563EB] text-[14px] font-semibold text-white shadow-lg active:scale-[0.99] disabled:opacity-60"
        >
          {loading ? '处理中...' : mode === 'login' ? '立即登录' : mode === 'register' ? '完成注册' : '重置密码'}
        </button>

        <div className="mt-4 flex items-center justify-center gap-4 text-xs text-slate-500 dark:text-slate-400">
          {mode !== 'login' && (
            <button type="button" onClick={() => switchMode('login')} className="font-semibold text-blue-600 dark:text-sky-400">
              返回登录
            </button>
          )}
          {mode === 'login' && (
            <>
              <button type="button" onClick={() => switchMode('forgot')} className="font-semibold text-blue-600 dark:text-sky-400">
                忘记密码
              </button>
              <span className="text-slate-300 dark:text-white/15">|</span>
              <button type="button" onClick={() => switchMode('register')} className="font-semibold text-blue-600 dark:text-sky-400">
                免费注册账号
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
