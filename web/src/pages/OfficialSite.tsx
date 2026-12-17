import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Download, ShieldCheck, Sparkles, CheckCircle2 } from 'lucide-react';
import { InteractiveDotCanvas, MagneticRippleButton, RollingCounter } from '../components/MotionKit';
import { SiteHeader } from '../components/SiteHeader';
import { SiteShowcase } from '../components/SiteShowcase';
import { AccordionFaq, DownloadDrawer, WebAuthModal, ProgressToast, type BagItem } from '../components/SiteExtras';
import {
  LegalContactModal,
  type LegalModalType,
  TG_GROUP_URL,
  TG_SUPPORT_HANDLE,
  TG_SUPPORT_URL,
  GITHUB_REPO_URL,
} from '../components/LegalContactModals';

export function OfficialSite() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [legalModal, setLegalModal] = useState<LegalModalType>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [bag, setBag] = useState<BagItem[]>([{ id: 'win-x64', name: 'Windows 专业版 v1.2.2 (x64)', size: '133.2 MB' }]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  };

  useEffect(() => {
    const t = setTimeout(() => setStatsLoading(false), 550);
    // Silent visitor analytics beacon (PV/UV, IP, GeoIP, Device)
    try {
      let vid = localStorage.getItem('jb_vid');
      if (!vid) {
        vid = 'v_' + Math.random().toString(36).slice(2, 12);
        localStorage.setItem('jb_vid', vid);
      }
      fetch('/api/v1/analytics/visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId: vid,
          path: window.location.pathname || '/',
          referrer: document.referrer || '',
        }),
      }).catch(() => {});
    } catch {}
    return () => clearTimeout(t);
  }, []);

  const handleAddToBag = (ed: { id: string; name: string; size: string }) => {
    setBag((prev) => (prev.some((i) => i.id === ed.id) ? prev : [...prev, ed]));
    setDrawerOpen(true);
    showToast(`已将 ${ed.name} 加入下载清单`);
  };

  return (
    <div id="top" className="relative min-h-screen overflow-x-hidden bg-[#F8FAFC] text-slate-900">
      <SiteHeader
        onOpenDownloadDrawer={() => setDrawerOpen(true)}
        onOpenAuthModal={() => setAuthOpen(true)}
        onOpenLegal={(t) => setLegalModal(t)}
      />

      {/* Full-Width Grand Bright Hero Band */}
      <section className="relative overflow-hidden border-b border-slate-200/80 bg-gradient-to-b from-[#EFF6FF] via-[#F8FAFC] to-white">
        {/* 6. Interactive Pointer-Responsive Dot-Matrix Canvas */}
        <InteractiveDotCanvas />

        {/* Soft Royal-Blue Top Aura */}
        <div
          className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[1100px] -translate-x-1/2 rounded-full opacity-60 blur-3xl"
          style={{ background: 'radial-gradient(circle, rgba(37,99,235,0.2) 0%, rgba(14,165,233,0.08) 50%, transparent 75%)' }}
        />

        <div className="relative z-10 mx-auto w-full max-w-[1440px] px-8 pt-24 pb-24 text-center lg:px-14">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white/90 px-4 py-1.5 text-xs font-semibold text-blue-700 shadow-xs backdrop-blur-sm"
          >
            <Sparkles className="h-3.5 w-3.5 text-blue-600" />
            <span>JubaoDesk v1.2.2 正式发布 · 全用户永久免费 · 零广告不限速</span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08 }}
            className="mx-auto mt-7 max-w-5xl text-5xl leading-[1.14] font-black tracking-tight text-slate-900 sm:text-6xl lg:text-[68px]"
          >
            像本地操作一样流畅的
            <br />
            <span className="bg-gradient-to-r from-blue-700 via-blue-600 to-sky-500 bg-clip-text text-transparent">
              企业级免费远程控制平台
            </span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.14 }}
            className="mx-auto mt-6 max-w-3xl text-base leading-relaxed text-slate-600 sm:text-lg"
          >
            JubaoDesk 为个人与团队提供 60fps 超清低延迟远程桌面、一键快捷访问、树状分组设备管理与高速双向文件传输。开箱即用，永久免费。
          </motion.p>

          {/* Primary Magnetic + Ripple CTAs */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="mt-10 flex flex-wrap items-center justify-center gap-4"
          >
            <MagneticRippleButton
              onClick={() => setDrawerOpen(true)}
              className="group rounded-2xl bg-gradient-to-r from-blue-600 to-sky-500 px-9 py-4 text-base font-bold text-white shadow-[0_14px_38px_rgba(37,99,235,0.34)] hover:from-blue-700 hover:to-sky-600"
            >
              <Download className="h-5 w-5" />
              <span>免费下载 Windows v1.2.2</span>
              <ArrowRight className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-1" />
            </MagneticRippleButton>

            <button
              onClick={() => setAuthOpen(true)}
              className="rounded-2xl border border-slate-200 bg-white px-8 py-4 text-base font-semibold text-slate-700 shadow-xs transition-all hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700"
            >
              免费注册云同步账号
            </button>
          </motion.div>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-6 text-xs font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-blue-600" />
              无需信用卡与订阅
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-blue-600" />
              支持 Windows 10 / 11 (64位)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-blue-600" />
              端到端 Ed25519 安全加密
            </span>
          </div>

          {/* 23. Skeleton Shimmer -> 18. Wide Metric Ribbon */}
          <div className="mx-auto mt-16 grid max-w-5xl grid-cols-1 gap-6 rounded-3xl border border-slate-200/90 bg-white/95 p-7 shadow-[0_18px_50px_rgba(15,23,42,0.06)] backdrop-blur-md sm:grid-cols-4">
            {statsLoading ? (
              <>
                <div className="skeleton-shimmer h-16 rounded-2xl" />
                <div className="skeleton-shimmer h-16 rounded-2xl" />
                <div className="skeleton-shimmer h-16 rounded-2xl" />
                <div className="skeleton-shimmer h-16 rounded-2xl" />
              </>
            ) : (
              <>
                <div>
                  <div className="text-3xl font-black text-blue-600">
                    <RollingCounter target={60} suffix=" FPS" />
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-500">硬件编解码超清帧率</div>
                </div>
                <div className="sm:border-l sm:border-slate-100">
                  <div className="text-3xl font-black text-emerald-600">
                    ¥<RollingCounter target={0} />
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-500">全用户永久免费使用</div>
                </div>
                <div className="sm:border-l sm:border-slate-100">
                  <div className="text-3xl font-black text-slate-900">
                    <RollingCounter target={256} suffix="-bit" />
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-500">端到端全链路加密</div>
                </div>
                <div className="sm:border-l sm:border-slate-100">
                  <div className="text-3xl font-black text-sky-600">
                    <RollingCounter target={99} suffix=".9%" />
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-500">直连与智能通道可用率</div>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Main Interactive Showcase */}
      <SiteShowcase onAddToBag={handleAddToBag} />

      {/* 22. Accordion FAQ */}
      <AccordionFaq />

      {/* Enterprise Compliance & Community Footer (Zero admin links exposed) */}
      <footer className="border-t border-slate-200 bg-white pt-14 pb-10 text-sm text-slate-500">
        <div className="mx-auto w-full max-w-[1440px] px-8 lg:px-14">
          <div className="grid grid-cols-1 gap-10 pb-10 md:grid-cols-12">
            <div className="md:col-span-5">
              <div className="flex items-center gap-2.5 font-extrabold text-slate-900">
                <ShieldCheck className="h-5 w-5 text-blue-600" />
                <span>JubaoDesk v1.2.2</span>
              </div>
              <p className="mt-3 max-w-md text-xs leading-relaxed text-slate-500">
                专业、流畅、全用户永久免费的开源远程控制平台。提供 60fps 低延迟远程桌面、一键快捷访问、树状分组设备云同步与端到端加密保护。
              </p>
            </div>

            <div className="space-y-2.5 text-xs md:col-span-2">
              <div className="font-bold text-slate-900">产品与资源</div>
              <div className="flex flex-col gap-2">
                <a href="#features" className="hover:text-blue-600">核心特性</a>
                <a href="#versions" className="hover:text-blue-600">免费下载</a>
                <a href="#faq" className="hover:text-blue-600">常见问题</a>
                <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="hover:text-blue-600">GitHub 开源仓库</a>
              </div>
            </div>

            <div className="space-y-2.5 text-xs md:col-span-3">
              <div className="font-bold text-slate-900">官方社区与客服</div>
              <div className="flex flex-col gap-2">
                <a href={TG_GROUP_URL} target="_blank" rel="noreferrer" className="font-medium text-blue-600 hover:underline">
                  加入 Telegram 官方交流群 (t.me/jubaodesk)
                </a>
                <a href={TG_SUPPORT_URL} target="_blank" rel="noreferrer" className="hover:text-blue-600">
                  Telegram 官方客服：{TG_SUPPORT_HANDLE}
                </a>
                <button type="button" onClick={() => setLegalModal('contact')} className="text-left hover:text-blue-600">
                  联系我们 / 商务与技术支持
                </button>
              </div>
            </div>

            <div className="space-y-2.5 text-xs md:col-span-2">
              <div className="font-bold text-slate-900">合规与法律</div>
              <div className="flex flex-col gap-2">
                <button type="button" onClick={() => setLegalModal('about')} className="text-left hover:text-blue-600">关于我们</button>
                <button type="button" onClick={() => setLegalModal('terms')} className="text-left hover:text-blue-600">用户服务协议</button>
                <button type="button" onClick={() => setLegalModal('privacy')} className="text-left hover:text-blue-600">隐私政策</button>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-6 text-xs text-slate-400 sm:flex-row">
            <span>© 2026 JubaoDesk · MIT Open Source · 端到端加密传输</span>
            <span>Telegram 客服：{TG_SUPPORT_HANDLE} · 官方交流群：t.me/jubaodesk</span>
          </div>
        </div>
      </footer>

      <DownloadDrawer
        open={drawerOpen}
        items={bag}
        onClose={() => setDrawerOpen(false)}
        onRemove={(id) => setBag((prev) => prev.filter((i) => i.id !== id))}
        onDownloadAll={() => {
          fetch('/api/v1/analytics/download', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              version: '1.2.2',
              fileName: 'JubaoDesk-Setup-1.2.2-x64.exe',
              bytesSize: 139690000,
              referrer: document.referrer || '',
            }),
          }).catch(() => {});
          const a = document.createElement('a');
          a.href = '/download/JubaoDesk-Setup-1.2.2-x64.exe';
          a.download = 'JubaoDesk-Setup-1.2.2-x64.exe';
          a.click();
          showToast('正在下载 JubaoDesk-Setup-1.2.2-x64.exe（官方高速通道）');
        }}
      />

      <WebAuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onToast={showToast}
        onOpenTerms={() => setLegalModal('terms')}
      />
      <LegalContactModal type={legalModal} onClose={() => setLegalModal(null)} onToast={showToast} />
      <ProgressToast message={toast} />
    </div>
  );
}
