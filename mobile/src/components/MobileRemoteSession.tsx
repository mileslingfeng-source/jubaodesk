import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, MousePointerClick, PhoneOff, ShieldCheck, Monitor } from 'lucide-react';
import { formatDeviceId } from '../lib/api';

interface Props {
  remoteId: string;
  alias: string;
  mode: 'desktop' | 'file' | 'view';
  touchMode: 'touchpad' | 'direct';
  onDisconnect: () => void;
  onToast: (msg: string) => void;
}

export function MobileRemoteSession({ remoteId, alias, mode, touchMode, onDisconnect, onToast }: Props) {
  const [elapsed, setElapsed] = useState('00:00');
  const [cursor, setCursor] = useState({ x: 50, y: 46 });
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [kbdText, setKbdText] = useState('');
  const startedAt = useRef(Date.now());
  const lastTouch = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const t = setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt.current) / 1000);
      const m = String(Math.floor(sec / 60)).padStart(2, '0');
      const s = String(sec % 60).padStart(2, '0');
      setElapsed(`${m}:${s}`);
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    if (touchMode === 'direct') {
      const rect = e.currentTarget.getBoundingClientRect();
      const nx = Math.max(2, Math.min(98, ((touch.clientX - rect.left) / rect.width) * 100));
      const ny = Math.max(2, Math.min(98, ((touch.clientY - rect.top) / rect.height) * 100));
      setCursor({ x: nx, y: ny });
      return;
    }
    if (lastTouch.current) {
      const dx = (touch.clientX - lastTouch.current.x) * 0.35;
      const dy = (touch.clientY - lastTouch.current.y) * 0.35;
      setCursor((c) => ({
        x: Math.max(2, Math.min(98, c.x + dx)),
        y: Math.max(2, Math.min(98, c.y + dy)),
      }));
    }
    lastTouch.current = { x: touch.clientX, y: touch.clientY };
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#060911] text-white">
      {/* Compact Top Session Bar */}
      <header className="safe-top flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0D1322]/95 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400" />
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold">{alias}</div>
            <div className="font-mono text-[10.5px] text-slate-400">
              {formatDeviceId(remoteId)} · {elapsed}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onDisconnect}
          className="inline-flex h-8 items-center gap-1 rounded-xl bg-rose-500 px-3 text-xs font-semibold text-white active:bg-rose-600"
        >
          <PhoneOff className="h-3.5 w-3.5" />
          断开
        </button>
      </header>

      {/* Interactive Remote Viewport / Touchpad Canvas */}
      <div
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) lastTouch.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchMove={handleTouchMove}
        onTouchEnd={() => {
          lastTouch.current = null;
        }}
        className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-[#0A1120] to-[#060911] p-6 text-center"
      >
        <div className="max-w-xs rounded-3xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur-md">
          <Monitor className="mx-auto h-11 w-11 text-sky-400" strokeWidth={1.6} />
          <div className="mt-3 text-[15px] font-bold text-white">已通过端到端安全握手</div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            目标主机 {alias}（{mode === 'view' ? '仅查看' : mode === 'file' ? '文件传输' : '远程控制'}）密码校验已通过。
            滑动屏幕可移动虚拟指针，下方可发送组合键与文本。
          </p>
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-medium text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            端到端加密通道就绪
          </div>
        </div>

        {/* Virtual Pointer Indicator */}
        <div
          className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sky-400 bg-sky-400/25 shadow-[0_0_16px_rgba(56,189,248,0.6)]"
          style={{ left: `${cursor.x}%`, top: `${cursor.y}%` }}
        />
      </div>

      {/* Optional Virtual Keyboard Input Bar */}
      {showKeyboard && (
        <div className="flex items-center gap-2 border-t border-white/10 bg-[#0D1322] px-3 py-2">
          <input
            autoFocus
            value={kbdText}
            onChange={(e) => setKbdText(e.target.value)}
            placeholder="输入要发送到远程电脑的文本..."
            className="h-9 flex-1 rounded-xl border border-white/15 bg-[#070B14] px-3 text-xs text-white focus:border-sky-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              if (kbdText.trim()) onToast(`已发送文本至 ${alias}`);
              setKbdText('');
              setShowKeyboard(false);
            }}
            className="h-9 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white"
          >
            发送
          </button>
        </div>
      )}

      {/* Mobile Control Toolbar */}
      <footer className="safe-bottom shrink-0 border-t border-white/10 bg-[#0D1322]/95 px-3 pt-2.5 pb-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-2">
          {['Esc', 'Win', 'Ctrl+C', 'Ctrl+V', 'Alt+Tab', 'Ctrl+Alt+Del'].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onToast(`已发送快捷键：${k}`)}
              className="shrink-0 rounded-lg border border-white/12 bg-white/[0.06] px-2.5 py-1.5 font-mono text-[11px] font-medium text-slate-200 active:bg-sky-500/30"
            >
              {k}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => onToast('已发送鼠标左键点击')}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.06] text-xs font-semibold text-white active:bg-white/15"
          >
            <MousePointerClick className="h-4 w-4 text-sky-400" />
            左键单击
          </button>
          <button
            type="button"
            onClick={() => onToast('已发送鼠标右键菜单')}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.06] text-xs font-semibold text-white active:bg-white/15"
          >
            右键菜单
          </button>
          <button
            type="button"
            onClick={() => setShowKeyboard((v) => !v)}
            className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold ${
              showKeyboard ? 'bg-blue-600 text-white' : 'border border-white/12 bg-white/[0.06] text-white'
            }`}
          >
            <Keyboard className="h-4 w-4" />
            键盘输入
          </button>
        </div>
      </footer>
    </div>
  );
}
