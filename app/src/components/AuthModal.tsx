import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { X, Mail, Lock, User, KeyRound, Eye, EyeOff } from 'lucide-react';
import { BrandMark } from './BrandMark';
import type { AuthUser } from '../types';

interface Props {
  onClose: () => void;
  onSuccess: (user: AuthUser) => void;
  onToast: (msg: string) => void;
}

type AuthMode = 'login' | 'register' | 'forgot';

export function AuthModal({ onClose, onSuccess, onToast }: Props) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [account, setAccount] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [agreed, setAgreed] = useState(true);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const [shakeKey, setShakeKey] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setShowPwd(false);
  };

  const triggerError = (msg: string) => {
    setError(msg);
    setShakeKey((k) => k + 1);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!agreed) {
      triggerError('请先阅读并同意《用户服务协议》');
      return;
    }
    setLoading(true);
    const res = await window.jubaodesk.login({ account: account.trim(), password });
    setLoading(false);
    if (res.ok && res.user) {
      onSuccess(res.user);
      onToast(`欢迎回来，${res.user.username}`);
      onClose();
    } else {
      triggerError(res.message || '账号或密码错误');
    }
  };

  const handleSendRegisterCode = async () => {
    setError('');
    if (!email.trim()) {
      triggerError('请先输入电子邮箱地址');
      return;
    }
    setLoading(true);
    const res = await window.jubaodesk.sendRegisterCode(email.trim());
    setLoading(false);
    if (res.ok) {
      setCooldown(60);
      onToast(res.message);
    } else {
      triggerError(res.message);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!agreed) {
      triggerError('请先阅读并同意《用户服务协议》');
      return;
    }
    if (!/^\d{6}$/.test(emailCode.trim())) {
      triggerError('请输入 6 位邮箱验证码');
      return;
    }
    if (password.length < 6) {
      triggerError('登录密码至少需要 6 位');
      return;
    }
    if (password !== confirmPwd) {
      triggerError('两次输入的密码不一致');
      return;
    }
    setLoading(true);
    const res = await window.jubaodesk.register({
      username: username.trim(),
      email: email.trim(),
      emailCode: emailCode.trim(),
      password,
    });
    setLoading(false);
    if (res.ok && res.user) {
      onSuccess(res.user);
      onToast('邮箱验证通过，注册成功并已自动登录');
      onClose();
    } else {
      triggerError(res.message || '注册失败');
    }
  };

  const handleSendResetCode = async () => {
    setError('');
    if (!email.trim()) {
      triggerError('请先输入注册邮箱');
      return;
    }
    setLoading(true);
    const res = await window.jubaodesk.forgotPassword(email.trim());
    setLoading(false);
    if (res.ok) {
      setCooldown(60);
      onToast(res.message);
    } else {
      triggerError(res.message);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const res = await window.jubaodesk.resetPassword({
      email: email.trim(),
      code: resetCode.trim(),
      newPassword: password,
    });
    setLoading(false);
    if (res.ok) {
      onToast(res.message);
      switchMode('login');
      setAccount(email);
      setPassword('');
    } else {
      triggerError(res.message);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    if (mode === 'login') return handleLogin(e);
    if (mode === 'register') return handleRegister(e);
    return handleResetPassword(e);
  };

  const canSubmit = !loading && (mode === 'forgot' || agreed);

  const inputCls =
    'h-11 w-full rounded-xl border border-slate-200 bg-slate-50/80 pr-3.5 pl-10 text-[13px] text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-white/10 dark:bg-[#090E1A] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-sky-400/60 dark:focus:bg-[#090E1A] dark:focus:ring-sky-500/15';

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm dark:bg-black/70"
    >
      <motion.form
        key={shakeKey}
        initial={{ opacity: 0, scale: 0.96, y: 6, x: shakeKey > 0 ? -8 : 0 }}
        animate={{ opacity: 1, scale: 1, y: 0, x: 0 }}
        transition={{ type: 'spring', stiffness: 480, damping: 28 }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleFormSubmit}
        className="w-full max-w-[420px] max-h-[88vh] overflow-y-auto rounded-2xl border border-slate-200/90 bg-white px-7 py-6 shadow-[0_24px_60px_rgba(15,23,42,0.16)] dark:border-white/10 dark:bg-[#11192B] dark:shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <BrandMark size={32} />
            <div>
              <h3 className="text-[18px] font-bold tracking-tight text-slate-900 dark:text-white">
                {mode === 'login' ? '登录 JubaoDesk' : mode === 'register' ? '注册 JubaoDesk 账号' : '找回密码'}
              </h3>
              <p className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400">
                {mode === 'login'
                  ? '全用户永久免费 · 多端设备云同步'
                  : mode === 'register'
                    ? '验证邮箱即可免费创建账号'
                    : '通过注册邮箱获取 6 位验证码重置密码'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/[0.07] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Error Banner */}
        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[12px] font-medium text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Form Fields (Compact, balanced spacing — zero empty cavern!) */}
        <div className="mt-5 space-y-3.5">
          {mode === 'login' && (
            <>
              <div className="relative">
                <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  required
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                  placeholder="请输入用户名或电子邮箱"
                  className={inputCls}
                />
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  required
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入登录密码"
                  className={`${inputCls} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? '隐藏密码' : '显示密码'}
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </>
          )}

          {mode === 'register' && (
            <>
              <div className="relative">
                <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="设置用户名（2–32 位字符）"
                  className={inputCls}
                />
              </div>

              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="电子邮箱（接收验证码）"
                  className={`${inputCls} pr-28`}
                />
                <button
                  type="button"
                  onClick={handleSendRegisterCode}
                  disabled={loading || cooldown > 0}
                  className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-600 transition-colors hover:bg-blue-100 disabled:opacity-50 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/25"
                >
                  {cooldown > 0 ? `${cooldown}s` : '获取验证码'}
                </button>
              </div>

              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  required
                  maxLength={6}
                  value={emailCode}
                  onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="输入 6 位邮箱验证码"
                  className={`${inputCls} font-mono tracking-[0.2em]`}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                  <input
                    required
                    type={showPwd ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="密码（≥6位）"
                    className={`${inputCls} pl-9 pr-3`}
                  />
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                  <input
                    required
                    type={showPwd ? 'text' : 'password'}
                    value={confirmPwd}
                    onChange={(e) => setConfirmPwd(e.target.value)}
                    placeholder="确认密码"
                    className={`${inputCls} pl-9 pr-9`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    aria-label={showPwd ? '隐藏密码' : '显示密码'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPwd ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </>
          )}

          {mode === 'forgot' && (
            <>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="输入注册时的电子邮箱"
                  className={`${inputCls} pr-28`}
                />
                <button
                  type="button"
                  onClick={handleSendResetCode}
                  disabled={loading || cooldown > 0}
                  className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-600 transition-colors hover:bg-blue-100 disabled:opacity-50 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/25"
                >
                  {cooldown > 0 ? `${cooldown}s` : '获取验证码'}
                </button>
              </div>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  required
                  maxLength={6}
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="输入 6 位重置验证码"
                  className={`${inputCls} font-mono tracking-[0.2em]`}
                />
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  required
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="设置新密码（至少 6 位）"
                  className={`${inputCls} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </>
          )}
        </div>

        {/* Agreement + Keep Signed In Row */}
        {(mode === 'login' || mode === 'register') && (
          <div className="mt-4 flex items-center justify-between text-[12px] text-slate-600 dark:text-slate-400">
            <label className="inline-flex cursor-pointer items-center gap-2 select-none">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-blue-600 dark:border-white/20"
              />
              <span>
                我已阅读并同意{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setShowTerms(true);
                  }}
                  className="font-medium text-blue-600 hover:underline dark:text-sky-400"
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
                  className="h-4 w-4 rounded border-slate-300 accent-blue-600 dark:border-white/20"
                />
                <span>保持登录</span>
              </label>
            )}
          </div>
        )}

        {/* Primary CTA Button */}
        <button
          type="submit"
          disabled={!canSubmit}
          className={`mt-4 h-11 w-full rounded-xl text-[14px] font-semibold text-white transition-all ${
            canSubmit
              ? 'bg-[#2563EB] shadow-[0_8px_22px_rgba(37,99,235,0.28)] hover:bg-[#1D4ED8]'
              : 'cursor-not-allowed bg-[#93B4FF] shadow-none dark:bg-[#2563EB]/40 dark:text-white/70'
          }`}
        >
          {loading
            ? '处理中...'
            : mode === 'login'
              ? '登录'
              : mode === 'register'
                ? '注册'
                : '重置密码'}
        </button>

        {/* Clean Centered Footer Switch Links */}
        <div className="mt-4 text-center text-[12px] text-slate-500 dark:text-slate-400">
          {mode === 'login' && (
            <div className="inline-flex items-center gap-3">
              <span>
                忘记密码？{' '}
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="font-semibold text-blue-600 hover:underline dark:text-sky-400"
                >
                  找回密码
                </button>
              </span>
              <span className="text-slate-300 dark:text-white/15">|</span>
              <span>
                还没有账号？{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-semibold text-blue-600 hover:underline dark:text-sky-400"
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
                className="font-semibold text-blue-600 hover:underline dark:text-sky-400"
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
                className="font-semibold text-blue-600 hover:underline dark:text-sky-400"
              >
                返回登录
              </button>
            </span>
          )}
        </div>
      </motion.form>

      {showTerms && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setShowTerms(false);
          }}
          className="fixed inset-0 z-60 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#11192B]"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-white/[0.07]">
              <h4 className="text-[15px] font-bold text-slate-900 dark:text-white">JubaoDesk 用户服务协议</h4>
              <button
                type="button"
                onClick={() => setShowTerms(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.07]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 max-h-60 space-y-2.5 overflow-y-auto pr-1 text-[12px] leading-relaxed text-slate-600 dark:text-slate-300">
              <p>1. <strong>免费政策</strong>：JubaoDesk 面向所有个人与团队用户永久免费开放基础远程控制、文件传输与设备云同步功能。</p>
              <p>2. <strong>合法授权</strong>：您仅可在获得目标设备明确授权的前提下发起远程连接，严禁用于未经授权的侵入、监控或违法用途。</p>
              <p>3. <strong>隐私与加密</strong>：所有远程桌面会话均采用端到端加密传输；固定密码在云端以 AES-256-GCM 加密存储，平台不保存明文登录密码。</p>
              <p>4. <strong>账号安全</strong>：请妥善保管您的账号密码与固定访问密码，如发现异常登录请及时通过邮箱找回或修改密码（修改后其他端会话将自动下线）。</p>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setAgreed(true);
                  setShowTerms(false);
                }}
                className="rounded-xl bg-[#2563EB] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#1D4ED8]"
              >
                我已知晓并同意
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
