import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, Globe, Database, Users, Lock, User, ArrowLeft, ArrowRight } from 'lucide-react';
import { InteractiveDotCanvas, MagneticRippleButton } from './MotionKit';

interface Props {
  onSuccess: (token: string) => void;
  onBackHome: () => void;
}

export function AdminLogin({ onSuccess, onBackHome }: Props) {
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [shake, setShake] = useState(0);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setLoading(true);
    const r = await fetch('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account, password, deviceName: '总后台 Web 控制台', osInfo: navigator.platform }),
    });
    const d = await r.json().catch(() => ({}));
    setLoading(false);
    if (r.ok && d.token && d.user?.role === 'admin') {
      localStorage.setItem('jb_admin_token', d.token);
      onSuccess(d.token);
    } else {
      setErr(d.message || '账号或密码错误，或非超级管理员账号');
      setShake((k) => k + 1);
    }
  };

  return (
    <div className="grid min-h-screen w-full grid-cols-1 bg-[#F8FAFC] lg:grid-cols-12">
      {/* Left 7 cols: Grand Cobalt-Blue Enterprise Showcase Canvas */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#1E3A8A] via-[#2563EB] to-[#0284C7] p-14 text-white lg:col-span-7 lg:flex">
        <InteractiveDotCanvas dark />

        {/* Ambient Soft Glow */}
        <div
          className="pointer-events-none absolute -right-32 -bottom-32 h-[500px] w-[500px] rounded-full opacity-40 blur-3xl"
          style={{ background: 'radial-gradient(circle, #7DD3FC 0%, transparent 70%)' }}
        />

        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg width="36" height="36" viewBox="0 0 40 40" fill="none">
              <rect x="2" y="2" width="36" height="36" rx="10" fill="white" fillOpacity="0.16" stroke="white" strokeOpacity="0.35" />
              <rect x="9" y="10.5" width="22" height="15" rx="3" fill="white" fillOpacity="0.18" stroke="white" strokeWidth="2" />
              <path d="M16 29.5H24M20 25.5V29.5" stroke="white" strokeWidth="2" strokeLinecap="round" />
              <path d="M14.5 15.5L18.5 18L14.5 20.5" stroke="#BAE6FD" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <div>
              <div className="text-lg font-extrabold tracking-tight">JubaoDesk Console</div>
              <div className="text-xs text-blue-100">全局运营与安全审计总后台 · v1.2.2</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/20"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回官网首页
          </button>
        </div>

        <div className="relative z-10 max-w-xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3.5 py-1 text-xs font-semibold text-sky-100">
            <ShieldCheck className="h-3.5 w-3.5" />
            全用户永久免费平台治理中心
          </span>
          <h1 className="mt-6 text-4xl leading-tight font-black tracking-tight xl:text-5xl">
            全局掌控每一位用户、
            <br />
            每一台设备与每一次连接
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-blue-100/90">
            实时洞察全球用户登录 IP、国家与省市地理分布、设备在线状态与 SQLite 生产数据库结构，一键导出完整安全审计报表。
          </p>

          <div className="mt-10 grid grid-cols-3 gap-4">
            {[
              { icon: Users, title: '全量用户管理', desc: '状态管控与设备画像' },
              { icon: Globe, title: 'IP / 国家审计', desc: '登录时间与地理定位' },
              { icon: Database, title: '数据库直视', desc: '表结构与记录实时审查' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur-md transition-transform hover:-translate-y-0.5"
                >
                  <Icon className="h-5 w-5 text-sky-200" />
                  <div className="mt-3 text-sm font-bold">{item.title}</div>
                  <div className="mt-1 text-xs text-blue-100/80">{item.desc}</div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="relative z-10 text-xs text-blue-100/75">
          © 2026 JubaoDesk Enterprise Governance · 256-bit 安全令牌保护
        </div>
      </div>

      {/* Right 5 cols: Crisp Pure-White Elevated Login Card */}
      <div className="flex flex-col items-center justify-center p-8 sm:p-14 lg:col-span-5">
        <motion.form
          key={shake}
          initial={{ opacity: 0, y: 12, x: shake > 0 ? -10 : 0 }}
          animate={{ opacity: 1, y: 0, x: 0 }}
          transition={{ type: 'spring', stiffness: 460, damping: 26 }}
          onSubmit={handleSubmit}
          className="w-full max-w-md rounded-3xl border border-slate-200/90 bg-white p-10 shadow-[0_24px_60px_rgba(15,23,42,0.08)]"
        >
          <div className="flex items-center justify-between lg:hidden">
            <span className="text-base font-extrabold text-blue-600">JubaoDesk 总后台</span>
            <button type="button" onClick={onBackHome} className="text-xs font-semibold text-blue-600">
              返回官网
            </button>
          </div>

          <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">管理员身份认证</h2>
          <p className="mt-1.5 text-sm text-slate-500">请使用超级管理员账号登录全局控制台</p>

          {err && (
            <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-600">
              {err}
            </div>
          )}

          <div className="mt-7 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">管理员账号</label>
              <div className="relative">
                <User className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  required
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                  placeholder="输入管理员用户名"
                  className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 pr-4 pl-11 text-sm text-slate-900 transition-colors focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-500/10"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">管理员密码</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="输入管理员密码"
                  className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 pr-4 pl-11 text-sm text-slate-900 transition-colors focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-500/10"
                />
              </div>
            </div>

            <div className="pt-2">
              <MagneticRippleButton
                type="submit"
                className="group h-12 w-full rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 text-sm font-bold text-white shadow-[0_10px_28px_rgba(37,99,235,0.3)] hover:from-blue-700 hover:to-sky-600"
              >
                <span>{loading ? '正在验证身份...' : '安全进入总后台'}</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </MagneticRippleButton>
            </div>
          </div>

          <div className="mt-6 border-t border-slate-100 pt-5 text-center text-xs text-slate-400">
            所有管理员登录行为均自动记录 IP、地理位置与时间戳
          </div>
        </motion.form>
      </div>
    </div>
  );
}
