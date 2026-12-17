import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Download, Shield, Monitor, Smartphone, Globe, ArrowRight } from 'lucide-react';
import { MagneticRippleButton } from './MotionKit';

interface Props {
  onOpenDownloadDrawer: () => void;
  onOpenAuthModal: () => void;
  onOpenLegal: (type: 'about' | 'contact' | 'terms' | 'privacy') => void;
}

const PRODUCT_ITEMS = [
  { icon: Monitor, title: 'Windows 桌面客户端 v1.2.2', desc: '原生 60fps 硬件编解码，支持快捷访问与无人值守' },
  { icon: Globe, title: '全平台永久免费策略', desc: '个人与企业均免费使用，无时长限制、无广告弹窗' },
  { icon: Shield, title: '端到端安全加密隧道', desc: 'Ed25519 密钥校验与全链路加密，安全可靠' },
  { icon: Smartphone, title: '多端设备云同步', desc: '一套账号同步所有设备列表、自定义分组与快捷连接' },
];

export function SiteHeader({ onOpenDownloadDrawer, onOpenAuthModal, onOpenLegal }: Props) {
  const [dropOpen, setDropOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/85 backdrop-blur-xl">
      <div className="mx-auto flex h-20 w-full max-w-[1440px] items-center justify-between px-8 lg:px-14">
        {/* Brand SVG */}
        <a href="#top" className="flex items-center gap-3">
          <svg width="34" height="34" viewBox="0 0 40 40" fill="none">
            <defs>
              <linearGradient id="site-bright-bg" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#2563EB" />
                <stop offset="100%" stopColor="#0284C7" />
              </linearGradient>
            </defs>
            <rect x="2" y="2" width="36" height="36" rx="10" fill="url(#site-bright-bg)" />
            <rect x="9" y="10.5" width="22" height="15" rx="3" fill="#FFFFFF" fillOpacity="0.18" stroke="white" strokeWidth="2" />
            <path d="M16 29.5H24M20 25.5V29.5" stroke="white" strokeWidth="2" strokeLinecap="round" />
            <path d="M14.5 15.5L18.5 18L14.5 20.5" stroke="#BAE6FD" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="30.5" cy="10.5" r="3" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.5" />
          </svg>
          <span className="text-lg font-extrabold tracking-tight text-slate-900">JubaoDesk</span>
          <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
            v1.2.2 · 永久免费
          </span>
        </a>

        {/* Nav with #1 Hover underline & #2 Staggered Dropdown */}
        <nav className="hidden items-center gap-10 text-sm text-slate-600 md:flex">
          <div
            className="relative"
            onMouseEnter={() => setDropOpen(true)}
            onMouseLeave={() => setDropOpen(false)}
          >
            <button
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
                        <motion.a
                          key={item.title}
                          href="#features"
                          onClick={() => setDropOpen(false)}
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: idx * 0.045 }}
                          className="flex items-start gap-3.5 rounded-xl p-3 transition-colors hover:bg-blue-50/70"
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-600">
                            <Icon className="h-4.5 w-4.5" />
                          </span>
                          <div>
                            <div className="text-sm font-semibold text-slate-900">{item.title}</div>
                            <div className="mt-0.5 text-xs text-slate-500">{item.desc}</div>
                          </div>
                        </motion.a>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <a href="#versions" className="nav-hover-link font-semibold text-slate-700 hover:text-blue-600">
            下载版本
          </a>
          <a href="#faq" className="nav-hover-link font-semibold text-slate-700 hover:text-blue-600">
            常见问题
          </a>
          <button
            type="button"
            onClick={() => onOpenLegal('about')}
            className="nav-hover-link font-semibold text-slate-700 hover:text-blue-600"
          >
            关于我们
          </button>
          <button
            type="button"
            onClick={() => onOpenLegal('contact')}
            className="nav-hover-link font-semibold text-slate-700 hover:text-blue-600"
          >
            联系我们
          </button>
        </nav>

        {/* Actions */}
        <div className="flex items-center gap-3.5">
          <button
            onClick={onOpenAuthModal}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-xs transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700"
          >
            免费注册 / 登录
          </button>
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
