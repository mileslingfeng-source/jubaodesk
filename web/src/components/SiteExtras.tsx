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
                disabled={items.length === 0}
                onClick={handleTrigger}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 text-sm font-semibold text-white shadow-lg hover:from-blue-700 hover:to-sky-600 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {done ? (
                  <motion.span initial={{ scale: 0.6 }} animate={{ scale: 1 }} className="inline-flex items-center gap-1.5">
                    <Check className="h-4 w-4 text-emerald-200" />
                    已开始获取 v1.9.3 安装包
                  </motion.span>
                ) : (
                  <>
                    <Download className="h-4 w-4" />
                    {items.length === 0 ? '请先添加可下载版本' : '立即免费下载所选版本'}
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
