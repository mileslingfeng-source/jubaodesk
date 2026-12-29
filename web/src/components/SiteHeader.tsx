import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Download, Shield, Monitor, Smartphone, Globe, ArrowRight, LogOut, UserCheck } from 'lucide-react';
import { MagneticRippleButton } from './MotionKit';
import { BrandLogo } from './BrandLogo';

interface Props {
  currentPath: string;
  onNavigate: (path: string) => void;
  onOpenDownloadDrawer: () => void;
  onToast?: (msg: string) => void;
}

const PRODUCT_ITEMS = [
  { icon: Monitor, title: 'Windows 桌面客户端 v1.9.2', desc: '原生 60fps 超清流畅远程桌面，支持快捷访问与无人值守' },
  { icon: Globe, title: '全平台永久免费策略', desc: '个人与企业均免费使用，无时长限制、无广告弹窗' },
  { icon: Shield, title: '端到端安全加密隧道', desc: 'Ed25519 密钥校验与全链路加密，安全可靠' },
  { icon: Smartphone, title: '多端设备云同步', desc: '一套账号同步所有设备列表、自定义分组与快捷连接' },
];

export function SiteHeader({ currentPath, onNavigate, onOpenDownloadDrawer, onToast }: Props) {
  const [dropOpen, setDropOpen] = useState(false);
  const [webAuth, setWebAuth] = useState<{ token: string; username: string } | null>(null);

  useEffect(() => {
    const syncAuth = () => {
      try {
        const token = localStorage.getItem('jubaodesk_web_token') || sessionStorage.getItem('jubaodesk_web_token') || '';
        const username = localStorage.getItem('jubaodesk_web_user') || '';
        setWebAuth(token ? { token, username } : null);
      } catch {
        setWebAuth(null);
      }
    };
    syncAuth();
    window.addEventListener('storage', syncAuth);
    window.addEventListener('jb-web-auth-change', syncAuth);
    return () => {
      window.removeEventListener('storage', syncAuth);
      window.removeEventListener('jb-web-auth-change', syncAuth);
    };
  }, [currentPath]);

  const handleWebLogout = async () => {
    const token = webAuth?.token;
    if (token) {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    try {
      localStorage.removeItem('jubaodesk_web_token');
      sessionStorage.removeItem('jubaodesk_web_token');
      localStorage.removeItem('jubaodesk_web_user');
    } catch {}
    setWebAuth(null);
    window.dispatchEvent(new Event('jb-web-auth-change'));
    onToast?.('已安全退出登录');
  };

  const goSection = (hash: string) => {
    setDropOpen(false);
    if (currentPath !== '/') {
      onNavigate('/');
      setTimeout(() => {
        document.querySelector(hash)?.scrollIntoView({ behavior: 'smooth' });
      }, 80);
    } else {
      document.querySelector(hash)?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/88 backdrop-blur-xl">
      <div className="mx-auto flex h-20 w-full max-w-[1440px] items-center justify-between px-8 lg:px-14">
        {/* Brand Logo */}
        <button type="button" onClick={() => onNavigate('/')} className="flex items-center gap-3 text-left">
          <BrandLogo size={36} />
          <span className="text-lg font-extrabold tracking-tight text-slate-900">JubaoDesk</span>
          <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
            v1.9.2 · 永久免费
          </span>
        </button>

        {/* Nav */}
        <nav className="hidden items-center gap-9 text-sm text-slate-600 md:flex">
          <div
            className="relative"
            onMouseEnter={() => setDropOpen(true)}
            onMouseLeave={() => setDropOpen(false)}
          >
            <button
              type="button"
              onClick={() => setDropOpen((v) => !v)}
              className="nav-hover-link inline-flex items-center gap-1.5 py-2 font-semibold text-slate-700 hover:text-blue-600"
            >
              <span>产品特性</span>
              <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${dropOpen ? 'rotate-180 text-blue-600' : ''}`} />
            </button>
            <AnimatePresence>
              {dropOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 12, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.98 }}
                  transition={{ duration: 0.2 }}
                  className="absolute top-full left-1/2 mt-2 w-[480px] -translate-x-1/2 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-[0_24px_60px_rgba(15,23,42,0.12)]"
                >
                  <div className="grid grid-cols-1 gap-1.5">
                    {PRODUCT_ITEMS.map((item, idx) => {
                      const Icon = item.icon;
                      return (
                        <motion.button
                          key={item.title}
                          type="button"
                          onClick={() => goSection('#features')}
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: idx * 0.045 }}
                          className="flex w-full items-start gap-3.5 rounded-xl p-3 text-left transition-colors hover:bg-blue-50/70"
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-600">
                            <Icon className="h-4.5 w-4.5" />
                          </span>
                          <div>
                            <div className="text-sm font-semibold text-slate-900">{item.title}</div>
                            <div className="mt-0.5 text-xs text-slate-500">{item.desc}</div>
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button type="button" onClick={() => goSection('#versions')} className="nav-hover-link font-semibold text-slate-700 hover:text-blue-600">
            下载版本
          </button>
          <button type="button" onClick={() => goSection('#faq')} className="nav-hover-link font-semibold text-slate-700 hover:text-blue-600">
            常见问题
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/about')}
            className={`nav-hover-link font-semibold ${currentPath === '/about' ? 'text-blue-600' : 'text-slate-700 hover:text-blue-600'}`}
          >
            关于我们
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/contact')}
            className={`nav-hover-link font-semibold ${currentPath === '/contact' ? 'text-blue-600' : 'text-slate-700 hover:text-blue-600'}`}
          >
            联系我们
          </button>
        </nav>

        {/* Actions */}
        <div className="flex items-center gap-3.5">
          {webAuth ? (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                <UserCheck className="h-3.5 w-3.5" />
                <span className="max-w-[96px] truncate">{webAuth.username || '已登录'}</span>
              </span>
              <button
                type="button"
                onClick={handleWebLogout}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
              >
                <LogOut className="h-3.5 w-3.5" />
                退出登录
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-xs transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700"
            >
              登录 / 注册
            </button>
          )}
          <MagneticRippleButton
            onClick={onOpenDownloadDrawer}
            className="group rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 px-5 py-2.5 text-sm font-semibold text-white shadow-[0_10px_28px_rgba(37,99,235,0.28)] hover:from-blue-700 hover:to-sky-600"
          >
            <Download className="h-4 w-4" />
            <span>免费下载</span>
            <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
          </MagneticRippleButton>
        </div>
      </div>
    </header>
  );
}
