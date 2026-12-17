import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Download, Sparkles, CheckCircle2 } from 'lucide-react';
import { InteractiveDotCanvas, MagneticRippleButton, RollingCounter } from '../components/MotionKit';
import { SiteShowcase } from '../components/SiteShowcase';
import { AccordionFaq } from '../components/SiteExtras';

export function OfficialSite({
  onNavigate,
  onOpenDownload,
  onAddToBag,
}: {
  onNavigate: (path: string) => void;
  onOpenDownload: () => void;
  onAddToBag: (ed: { id: string; name: string; size: string }) => void;
}) {
  const [statsLoading, setStatsLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setStatsLoading(false), 450);
    return () => clearTimeout(t);
  }, []);

  return (
    <div id="top" className="relative overflow-x-hidden bg-[#F8FAFC] text-slate-900">
      {/* Full-Width Grand Bright Hero Band */}
      <section className="relative overflow-hidden border-b border-slate-200/80 bg-gradient-to-b from-[#EFF6FF] via-[#F8FAFC] to-white">
        <InteractiveDotCanvas />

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
            <span>JubaoDesk v1.4.0 正式发布 · 全用户永久免费 · 零广告不限速</span>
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

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="mt-10 flex flex-wrap items-center justify-center gap-4"
          >
            <MagneticRippleButton
              onClick={onOpenDownload}
              className="group rounded-2xl bg-gradient-to-r from-blue-600 to-sky-500 px-9 py-4 text-base font-bold text-white shadow-[0_14px_38px_rgba(37,99,235,0.34)] hover:from-blue-700 hover:to-sky-600"
            >
              <Download className="h-5 w-5" />
              <span>免费下载 Windows v1.4.0</span>
              <ArrowRight className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-1" />
            </MagneticRippleButton>

            <button
              type="button"
              onClick={() => onNavigate('/register')}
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

      <SiteShowcase onAddToBag={onAddToBag} />
      <AccordionFaq />
    </div>
  );
}
