import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Zap,
  ShieldCheck,
  Layers,
  FolderSync,
  ChevronLeft,
  ChevronRight,
  Heart,
  Play,
  Pause,
  X,
  Check,
  Monitor,
} from 'lucide-react';
import heroImg from '../assets/hero-bright.jpg';
import { TiltSpotlightCard, TooltipBadge } from './MotionKit';

interface Edition {
  id: string;
  name: string;
  tag: string;
  os: string;
  size: string;
  summary: string;
  highlights: string[];
  available: boolean;
}

const EDITIONS: Edition[] = [
  {
    id: 'win-x64',
    name: 'Windows 专业版 v1.9.2 (x64)',
    tag: '主推 · 永久免费',
    os: 'Windows 10 / 11 (64位)',
    size: '133.2 MB',
    summary: '原生 60fps 硬件编解码、快捷访问免密直连、UAC 提权与系统级无人值守。',
    highlights: ['60fps AV1/H.265 流畅画质', '支持随机密码与自定义固定密码', '多显示器切换与双向文件传输', '全功能永久免费无广告'],
    available: true,
  },
  {
    id: 'mac-arm',
    name: 'macOS 通用版 (Apple Silicon / Intel)',
    tag: '即将发布 · 免费',
    os: 'macOS 12+ 通用架构',
    size: '28.1 MB',
    summary: '专为 Retina 显示屏优化的色彩还原，丝滑适配触控板与快捷键映射。',
    highlights: ['Retina HiDPI 无损清晰度', '原生 Metal 硬件加速渲染', '云端设备与分组毫秒同步'],
    available: false,
  },
  {
    id: 'mobile-app',
    name: '移动端随身控 (Android / iOS)',
    tag: '规划中 · 免费',
    os: 'Android 10+ / iOS 15+',
    size: '18.6 MB',
    summary: '随时随地用手机控制办公室或家里的电脑，支持触控手势与快捷工具栏。',
    highlights: ['手势缩放与虚拟鼠标模式', '低流量自适应清晰度', '一键唤醒托管设备'],
    available: false,
  },
];

const CAROUSEL_SLIDES = [
  {
    title: '允许远程控制 & 控制远程设备',
    desc: '极简双栏布局：9 位设备 ID、一键刷新随机密码、勾选即开启固定密码快捷访问。',
    badge: '核心工作台',
  },
  {
    title: '树状分组设备管理 & 一键快速连接',
    desc: '按「我的电脑」「办公设备」自由分组；已配置固定密码的设备点击即秒连。',
    badge: '设备资产管理',
  },
  {
    title: '端到端加密与全链路低延迟体验',
    desc: '自动优选直连通道，兼顾高帧率办公操作、双向文件传输与远程声音同步。',
    badge: '安全与流畅',
  },
];

const SPEC_TABS = [
  {
    key: 'perf',
    label: '性能规格',
    items: ['最高 60fps 硬件编解码 (VP9 / AV1 / H.265)', '毫秒级 P2P 智能打洞直连', '自适应弱网码率调节，办公不卡顿'],
  },
  {
    key: 'sec',
    label: '安全机制',
    items: ['端到端 Ed25519 非对称密钥认证', '支持随机临时密码 + 自定义固定密码双轨机制', '账号登录 IP 与地理位置安全审计'],
  },
  {
    key: 'free',
    label: '永久免费承诺',
    items: ['全用户 100% 免费，无商业版限制', '不限连接时长、不限设备数量', '无弹窗广告、无强制升级捆绑'],
  },
];

export function SiteShowcase({ onAddToBag }: { onAddToBag: (edition: Edition) => void }) {
  const [stageTilt, setStageTilt] = useState({ rx: 0, ry: 0 });
  const [activeEdition, setActiveEdition] = useState<Edition | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [specTab, setSpecTab] = useState('perf');
  const [playing, setPlaying] = useState(true);
  const [liked, setLiked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!playing) return;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    const timer = window.setInterval(() => {
      setSlideIdx((i) => (i + 1) % CAROUSEL_SLIDES.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [playing]);

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-28 px-8 py-20 lg:px-14">
      {/* 4. Mouse-Follow 3D Product Stage + 13. Carousel + 14. Tabs + 15. Icon Morphing */}
      <section id="features" className="grid grid-cols-1 items-center gap-14 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <TooltipBadge label="零配置直连" tip="安装打开即可获得 9 位设备 ID，无需理解任何网络参数" />
            <TooltipBadge label="一键快捷访问" tip="为常用设备配置固定密码后，后续点击即可免密秒连" />
          </div>
          <h2 className="text-4xl leading-tight font-extrabold tracking-tight text-slate-900">
            专为流畅体验打造的
            <br />
            <span className="bg-gradient-to-r from-blue-600 to-sky-500 bg-clip-text text-transparent">
              新一代远程控制工作台
            </span>
          </h2>
          <p className="text-base leading-relaxed text-slate-600">
            参考国际一线桌面远控交互，去除一切冗余复杂概念。无论是协助家人还是管理多台办公主机，打开即用、丝滑顺畅。
          </p>

          {/* 14. Sliding Indicator Tabs */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_10px_35px_rgba(15,23,42,0.04)]">
            <div className="relative flex gap-4 border-b border-slate-100 pb-3">
              {SPEC_TABS.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setSpecTab(t.key)}
                  className={`relative px-2 py-1 text-sm font-semibold transition-colors ${
                    specTab === t.key ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {t.label}
                  {specTab === t.key && (
                    <motion.span
                      layoutId="spec-tab-underline"
                      className="absolute inset-x-0 -bottom-3 h-0.5 rounded-full bg-blue-600"
                    />
                  )}
                </button>
              ))}
            </div>
            <AnimatePresence mode="wait">
              <motion.ul
                key={specTab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="mt-4 space-y-3 text-sm text-slate-700"
              >
                {SPEC_TABS.find((t) => t.key === specTab)?.items.map((line) => (
                  <li key={line} className="flex items-center gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
              </motion.ul>
            </AnimatePresence>
          </div>
        </div>

        {/* Right: 4. Wide 3D Stage + 13. Carousel */}
        <div
          className="lg:col-span-7"
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const px = (e.clientX - r.left) / r.width - 0.5;
            const py = (e.clientY - r.top) / r.height - 0.5;
            setStageTilt({ rx: -py * 8, ry: px * 10 });
          }}
          onMouseLeave={() => setStageTilt({ rx: 0, ry: 0 })}
        >
          <div
            style={{
              transform: `perspective(1200px) rotateX(${stageTilt.rx}deg) rotateY(${stageTilt.ry}deg)`,
              transition: 'transform 160ms ease-out',
            }}
            className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white p-6 shadow-[0_28px_80px_rgba(37,99,235,0.12)]"
          >
            <div className="relative overflow-hidden rounded-2xl border border-slate-100 bg-gradient-to-br from-blue-50 via-white to-sky-50">
              <img src={heroImg} alt="JubaoDesk 界面演示" className="h-[360px] w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-900/75 via-slate-900/10 to-transparent" />

              {/* 15. Icon Morphing Play/Pause */}
              <button
                onClick={() => setPlaying((p) => !p)}
                aria-label="切换演示状态"
                className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full border border-white/40 bg-white/90 text-blue-600 shadow-lg backdrop-blur-md transition-transform hover:scale-105"
              >
                <motion.span key={playing ? 'pause' : 'play'} initial={{ scale: 0.6, rotate: -30 }} animate={{ scale: 1, rotate: 0 }}>
                  {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </motion.span>
              </button>

              <div className="absolute inset-x-0 bottom-0 p-6">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={slideIdx}
                    initial={{ opacity: 0, x: 18 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -18 }}
                    transition={{ duration: 0.22 }}
                  >
                    <span className="rounded-full bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white">
                      {CAROUSEL_SLIDES[slideIdx].badge}
                    </span>
                    <h3 className="mt-2 text-xl font-bold text-white">{CAROUSEL_SLIDES[slideIdx].title}</h3>
                    <p className="mt-1 text-sm text-slate-200">{CAROUSEL_SLIDES[slideIdx].desc}</p>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                {CAROUSEL_SLIDES.map((_, i) => (
                  <button
                    key={i}
                    onClick={() => setSlideIdx(i)}
                    aria-label={`切换到第 ${i + 1} 张`}
                    className={`h-2.5 rounded-full transition-all ${
                      slideIdx === i ? 'w-9 bg-blue-600' : 'w-2.5 bg-slate-200 hover:bg-blue-300'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSlideIdx((i) => (i - 1 + CAROUSEL_SLIDES.length) % CAROUSEL_SLIDES.length)}
                  className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setSlideIdx((i) => (i + 1) % CAROUSEL_SLIDES.length)}
                  className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 8. 3D Tilt + 9. Hover Reveal + 11. Spotlight Feature Cards (Wide 4-col Enterprise Grid) */}
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
        {[
          { icon: Zap, title: '一键快捷访问', desc: '为常用设备配置固定密码后，点击列表即可秒速直连，无需每次重新输入。', badge: '高频效率' },
          { icon: Layers, title: '树状分组管理', desc: '支持多分组、搜索、筛选与托管设备在线状态实时展示，一目了然。', badge: '清晰有序' },
          { icon: FolderSync, title: '高速双向文件传输', desc: '远程办公与文件同步一体完成，大文件直传稳定不中断。', badge: '满速直传' },
          { icon: Monitor, title: '60FPS 超清画质', desc: '硬件级编解码自适应弱网优化，文字锐利、拖拽如丝般顺滑。', badge: '极致流畅' },
        ].map((f) => {
          const Icon = f.icon;
          return (
            <TiltSpotlightCard key={f.title} className="p-7">
              <div className="flex items-center justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 transition-colors duration-200 group-hover:bg-blue-600 group-hover:text-white">
                  <Icon className="h-6 w-6" />
                </span>
                {/* 9. Hover Reveal Badge */}
                <span className="translate-y-1 rounded-full bg-blue-50 px-3 py-1 text-[11px] font-semibold text-blue-700 opacity-0 transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100">
                  {f.badge}
                </span>
              </div>
              <h3 className="mt-5 text-lg font-bold text-slate-900">{f.title}</h3>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-500 transition-colors group-hover:text-slate-700">
                {f.desc}
              </p>
            </TiltSpotlightCard>
          );
        })}
      </section>

      {/* 11. Spotlight + 12. Shared Element Transition Edition Picker */}
      <section id="versions" className="space-y-10">
        <div className="text-center">
          <span className="rounded-full border border-blue-200 bg-blue-50 px-3.5 py-1 text-xs font-semibold text-blue-700">
            全平台客户端矩阵
          </span>
          <h2 className="mt-4 text-4xl font-extrabold tracking-tight text-slate-900">选择适合您的客户端版本</h2>
          <p className="mt-3 text-base text-slate-500">点击任意卡片平滑展开完整规格，全平台永久免费使用</p>
        </div>

        <div className="grid grid-cols-1 gap-7 md:grid-cols-3">
          {EDITIONS.map((ed) => {
            const isLiked = Boolean(liked[ed.id]);
            return (
              <TiltSpotlightCard
                key={ed.id}
                layoutId={`edition-card-${ed.id}`}
                onClick={() => setActiveEdition(ed)}
                className="cursor-pointer p-8"
              >
                <div className="flex items-center justify-between">
                  <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                    {ed.tag}
                  </span>
                  <motion.button
                    whileTap={{ scale: 1.35 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setLiked((prev) => ({ ...prev, [ed.id]: !prev[ed.id] }));
                    }}
                    className="rounded-xl p-2 hover:bg-slate-100"
                    aria-label="收藏版本"
                  >
                    <Heart className={`h-5 w-5 transition-colors ${isLiked ? 'fill-rose-500 text-rose-500' : 'text-slate-400'}`} />
                  </motion.button>
                </div>
                <motion.h3 layoutId={`edition-title-${ed.id}`} className="mt-5 text-xl font-extrabold text-slate-900">
                  {ed.name}
                </motion.h3>
                <p className="mt-1.5 text-sm font-medium text-blue-600">
                  {ed.os} · {ed.size}
                </p>
                <p className="mt-4 text-sm leading-relaxed text-slate-500">{ed.summary}</p>
                <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-5 text-sm">
                  <span className="font-bold text-emerald-600">¥0 永久免费</span>
                  <span className="font-semibold text-blue-600 group-hover:translate-x-1 transition-transform">查看详情 →</span>
                </div>
              </TiltSpotlightCard>
            );
          })}
        </div>

        {/* 12. Shared Element Transition Detail Modal */}
        <AnimatePresence>
          {activeEdition && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setActiveEdition(null)}
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm"
            >
              <motion.div
                layoutId={`edition-card-${activeEdition.id}`}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-8 shadow-2xl"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                      {activeEdition.tag}
                    </span>
                    <motion.h3 layoutId={`edition-title-${activeEdition.id}`} className="mt-3 text-2xl font-extrabold text-slate-900">
                      {activeEdition.name}
                    </motion.h3>
                  </div>
                  <button
                    onClick={() => setActiveEdition(null)}
                    className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">{activeEdition.summary}</p>
                <ul className="mt-6 space-y-3 rounded-2xl border border-slate-100 bg-slate-50 p-5 text-sm text-slate-700">
                  {activeEdition.highlights.map((h) => (
                    <li key={h} className="flex items-center gap-2.5">
                      <ShieldCheck className="h-4.5 w-4.5 shrink-0 text-blue-600" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-7 flex justify-end gap-3">
                  <button
                    onClick={() => setActiveEdition(null)}
                    className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
                  >
                    关闭
                  </button>
                  <button
                    disabled={!activeEdition.available}
                    onClick={() => {
                      if (!activeEdition.available) return;
                      onAddToBag(activeEdition);
                      setActiveEdition(null);
                    }}
                    className={`rounded-xl px-6 py-2.5 text-sm font-semibold text-white transition-all ${
                      activeEdition.available
                        ? 'bg-gradient-to-r from-blue-600 to-sky-500 shadow-lg hover:from-blue-700 hover:to-sky-600'
                        : 'cursor-not-allowed bg-slate-300 text-slate-600 shadow-none'
                    }`}
                  >
                    {activeEdition.available ? '加入下载清单（免费）' : '即将发布，敬请期待'}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}
