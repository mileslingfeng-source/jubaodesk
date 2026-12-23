import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  MousePointerClick,
  PhoneOff,
  RefreshCw,
  Touchpad,
  Pointer,
  AlertTriangle,
  Wifi,
} from 'lucide-react';
import { API_BASE, formatDeviceId } from '../lib/api';

interface Props {
  remoteId: string;
  alias: string;
  mode: 'desktop' | 'file' | 'view';
  sessionTicket: string;
  displayQuality: 'auto' | 'best' | 'speed';
  touchMode: 'touchpad' | 'direct';
  onDisconnect: () => void;
  onToast: (msg: string) => void;
}

type ConnState = 'connecting' | 'streaming' | 'error' | 'ended';

export function MobileRemoteSession({
  remoteId,
  alias,
  mode,
  sessionTicket,
  displayQuality,
  touchMode: initialTouchMode,
  onDisconnect,
  onToast,
}: Props) {
  const [elapsed, setElapsed] = useState('00:00');
  const [connState, setConnState] = useState<ConnState>('connecting');
  const [statusMsg, setStatusMsg] = useState('正在建立端到端实时通道...');
  const [touchMode, setTouchMode] = useState<'touchpad' | 'direct'>(initialTouchMode);
  const [frameUrl, setFrameUrl] = useState<string>('');
  const [fps, setFps] = useState(0);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [cursor, setCursor] = useState({ x: 0.5, y: 0.5 });
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [kbdText, setKbdText] = useState('');
  const [retrySeq, setRetrySeq] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const prevUrlRef = useRef<string>('');
  const startedAt = useRef(Date.now());
  const frameCountRef = useRef(0);
  const lastMoveSentRef = useRef(0);

  // Touch gesture refs
  const touchStartRef = useRef<{ x: number; y: number; time: number; moved: boolean } | null>(null);
  const lastTouchRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapTimeRef = useRef(0);
  const longPressTimerRef = useRef<number | null>(null);
  const twoFingerYRef = useRef<number | null>(null);
  const cursorRef = useRef({ x: 0.5, y: 0.5 });

  const sendCmd = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  // Session timer & FPS counter
  useEffect(() => {
    const t = window.setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt.current) / 1000);
      const m = String(Math.floor(sec / 60)).padStart(2, '0');
      const s = String(sec % 60).padStart(2, '0');
      setElapsed(`${m}:${s}`);
      setFps(frameCountRef.current);
      frameCountRef.current = 0;
    }, 1000);
    return () => window.clearInterval(t);
  }, []);

  // WebSocket live connection
  useEffect(() => {
    setConnState('connecting');
    setStatusMsg('正在连接目标电脑画面...');

    const wsBase = API_BASE.replace(/^http/i, 'ws');
    const clientName = /iPhone|iPad|iOS/i.test(navigator.userAgent) ? 'iPhone 远程控制' : 'Android 远程控制';
    const wsUrl =
      `${wsBase}/ws/mobile?role=controller` +
      `&deviceId=${encodeURIComponent(remoteId)}` +
      `&ticket=${encodeURIComponent(sessionTicket)}` +
      `&mode=${encodeURIComponent(mode)}` +
      `&quality=${encodeURIComponent(displayQuality)}` +
      `&clientName=${encodeURIComponent(clientName)}`;

    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'blob';
    wsRef.current = ws;

    const pingTimer = window.setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
      }
    }, 5000);

    let gotFirstFrame = false;
    const firstFrameTimer = window.setTimeout(() => {
      if (!gotFirstFrame) {
        setConnState((prev) => (prev === 'streaming' ? prev : 'error'));
        setStatusMsg('等待目标电脑画面超时，请确认电脑已解锁桌面且已打开最新版 JubaoDesk');
      }
    }, 10000);

    ws.onopen = () => {
      setStatusMsg('已连接中继，等待桌面首帧画面...');
    };

    ws.onmessage = (evt) => {
      if (evt.data instanceof Blob) {
        gotFirstFrame = true;
        window.clearTimeout(firstFrameTimer);
        const nextUrl = URL.createObjectURL(evt.data);
        const oldUrl = prevUrlRef.current;
        prevUrlRef.current = nextUrl;
        setFrameUrl(nextUrl);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        frameCountRef.current += 1;
        setConnState('streaming');
        return;
      }
      if (typeof evt.data === 'string') {
        try {
          const msg = JSON.parse(evt.data) as Record<string, unknown>;
          if (msg.type === 'pong' && typeof msg.ts === 'number') {
            setLatencyMs(Math.max(1, Date.now() - msg.ts));
          } else if (msg.type === 'connected') {
            setStatusMsg('握手成功，正在加载实时桌面...');
          } else if (msg.type === 'error') {
            setConnState('error');
            setStatusMsg(String(msg.message || '目标主机暂不可达'));
          } else if (msg.type === 'session_end') {
            setConnState('ended');
            setStatusMsg(String(msg.reason || '远程会话已结束'));
          }
        } catch {
          // ignore
        }
      }
    };

    ws.onerror = () => {
      setConnState((prev) => (prev === 'ended' ? prev : 'error'));
      setStatusMsg('实时通道连接异常，请检查网络或确认目标电脑已启动新版 JubaoDesk');
    };

    ws.onclose = () => {
      setConnState((prev) => (prev === 'error' || prev === 'ended' ? prev : 'ended'));
    };

    return () => {
      window.clearInterval(pingTimer);
      window.clearTimeout(firstFrameTimer);
      try {
        ws.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
      if (prevUrlRef.current) {
        URL.revokeObjectURL(prevUrlRef.current);
        prevUrlRef.current = '';
      }
    };
  }, [remoteId, sessionTicket, mode, displayQuality, retrySeq]);

  const mapPointToNormalized = (clientX: number, clientY: number): { x: number; y: number } => {
    const el = imgRef.current || stageRef.current;
    if (!el) return cursorRef.current;
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    return { x: nx, y: ny };
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (mode === 'view') return;
    clearLongPress();

    if (e.touches.length === 2) {
      const avgY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      twoFingerYRef.current = avgY;
      touchStartRef.current = null;
      return;
    }

    const t = e.touches[0];
    if (!t) return;
    twoFingerYRef.current = null;
    touchStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now(), moved: false };
    lastTouchRef.current = { x: t.clientX, y: t.clientY };

    if (touchMode === 'direct') {
      const pt = mapPointToNormalized(t.clientX, t.clientY);
      cursorRef.current = pt;
      setCursor(pt);
      sendCmd({ type: 'move', x: pt.x, y: pt.y });
    }

    longPressTimerRef.current = window.setTimeout(() => {
      if (touchStartRef.current && !touchStartRef.current.moved) {
        const pt = cursorRef.current;
        sendCmd({ type: 'click', x: pt.x, y: pt.y, button: 'right' });
        touchStartRef.current.moved = true; // prevent left click on touchend
        onToast('已触发右键菜单');
      }
    }, 480);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (mode === 'view') return;

    // Two-finger vertical scroll -> PC mouse wheel
    if (e.touches.length === 2 && twoFingerYRef.current !== null) {
      const avgY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const dy = avgY - twoFingerYRef.current;
      if (Math.abs(dy) >= 6) {
        twoFingerYRef.current = avgY;
        sendCmd({ type: 'wheel', deltaY: Math.round(dy * 4) });
      }
      return;
    }

    const t = e.touches[0];
    if (!t) return;

    if (touchStartRef.current) {
      const dist = Math.hypot(t.clientX - touchStartRef.current.x, t.clientY - touchStartRef.current.y);
      if (dist > 7) {
        touchStartRef.current.moved = true;
        clearLongPress();
      }
    }

    let nextPt = cursorRef.current;
    if (touchMode === 'direct') {
      nextPt = mapPointToNormalized(t.clientX, t.clientY);
    } else if (lastTouchRef.current) {
      const rect = (stageRef.current || imgRef.current)?.getBoundingClientRect();
      const w = Math.max(240, rect?.width || 390);
      const h = Math.max(240, rect?.height || 600);
      const dx = (t.clientX - lastTouchRef.current.x) / (w * 0.72);
      const dy = (t.clientY - lastTouchRef.current.y) / (h * 0.72);
      nextPt = {
        x: Math.max(0, Math.min(1, cursorRef.current.x + dx)),
        y: Math.max(0, Math.min(1, cursorRef.current.y + dy)),
      };
    }

    lastTouchRef.current = { x: t.clientX, y: t.clientY };
    cursorRef.current = nextPt;
    setCursor(nextPt);

    const now = Date.now();
    if (now - lastMoveSentRef.current >= 28) {
      lastMoveSentRef.current = now;
      sendCmd({ type: 'move', x: nextPt.x, y: nextPt.y });
    }
  };

  const handleTouchEnd = () => {
    clearLongPress();
    twoFingerYRef.current = null;
    if (mode === 'view') return;
    const start = touchStartRef.current;
    touchStartRef.current = null;
    lastTouchRef.current = null;

    if (start && !start.moved && Date.now() - start.time < 320) {
      const now = Date.now();
      const isDouble = now - lastTapTimeRef.current < 280;
      lastTapTimeRef.current = now;
      const pt = cursorRef.current;
      sendCmd({ type: 'click', x: pt.x, y: pt.y, button: isDouble ? 'double' : 'left' });
    }
  };

  const triggerClick = (button: 'left' | 'right' | 'double') => {
    if (mode === 'view') return onToast('当前为仅查看模式');
    const pt = cursorRef.current;
    sendCmd({ type: 'click', x: pt.x, y: pt.y, button });
  };

  const triggerHotkey = (key: string) => {
    if (mode === 'view') return onToast('当前为仅查看模式');
    sendCmd({ type: 'hotkey', key });
    onToast(`已发送 ${key}`);
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!kbdText) return;
    sendCmd({ type: 'text', text: kbdText });
    setKbdText('');
    onToast('文本已输入至远程主机');
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#050811] text-white select-none">
      {/* Top Session Bar */}
      <header className="safe-top flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0C1222]/95 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              connState === 'streaming'
                ? 'bg-emerald-400'
                : connState === 'connecting'
                ? 'animate-pulse bg-amber-400'
                : 'bg-rose-500'
            }`}
          />
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold">{alias}</div>
            <div className="flex items-center gap-1.5 font-mono text-[10.5px] text-slate-400">
              <span>{formatDeviceId(remoteId)}</span>
              <span>·</span>
              <span>{elapsed}</span>
              {connState === 'streaming' && (
                <>
                  <span>·</span>
                  <span className="text-emerald-400">{fps} FPS</span>
                  {latencyMs !== null && <span className="text-sky-400">{latencyMs}ms</span>}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = touchMode === 'touchpad' ? 'direct' : 'touchpad';
              setTouchMode(next);
              onToast(next === 'direct' ? '已切换：直接点击模式' : '已切换：触控板指针模式');
            }}
            className="flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-sky-300 active:bg-white/15"
          >
            {touchMode === 'touchpad' ? <Touchpad className="h-3.5 w-3.5" /> : <Pointer className="h-3.5 w-3.5" />}
            <span>{touchMode === 'touchpad' ? '触控板' : '直点'}</span>
          </button>
          <button
            type="button"
            onClick={onDisconnect}
            className="flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white active:scale-95"
          >
            <PhoneOff className="h-3.5 w-3.5" />
            断开
          </button>
        </div>
      </header>

      {/* Live Remote Desktop Stage */}
      <div
        ref={stageRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="relative flex flex-1 items-center justify-center overflow-hidden bg-black touch-none"
      >
        {frameUrl ? (
          <div className="relative flex max-h-full max-w-full items-center justify-center">
            <img
              ref={imgRef}
              src={frameUrl}
              alt="远程桌面实时画面"
              draggable={false}
              className="max-h-full max-w-full object-contain pointer-events-none"
            />
            {mode !== 'view' && (
              <div
                style={{
                  left: `${cursor.x * 100}%`,
                  top: `${cursor.y * 100}%`,
                }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
              >
                <div className="h-5 w-5 rounded-full border-2 border-sky-400 bg-sky-400/25 shadow-[0_0_12px_rgba(56,189,248,0.8)]" />
                <div className="absolute top-1/2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
              </div>
            )}
          </div>
        ) : (
          <div className="mx-6 max-w-xs rounded-3xl border border-white/10 bg-[#0E1629]/90 p-6 text-center">
            {connState === 'error' || connState === 'ended' ? (
              <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" />
            ) : (
              <Wifi className="mx-auto h-10 w-10 animate-pulse text-sky-400" />
            )}
            <div className="mt-3 text-sm font-bold text-white">
              {connState === 'connecting'
                ? '正在建立实时画面流...'
                : connState === 'error'
                ? '暂时无法连接电脑画面'
                : '远程会话已结束'}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{statusMsg}</p>
            {(connState === 'error' || connState === 'ended') && (
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setRetrySeq((n) => n + 1)}
                  className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 text-xs font-semibold text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  重新连接
                </button>
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="h-10 flex-1 rounded-xl border border-white/15 text-xs font-semibold text-slate-300"
                >
                  返回列表
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Text Input Bar */}
      {showKeyboard && (
        <form
          onSubmit={handleSendText}
          className="flex shrink-0 items-center gap-2 border-t border-white/10 bg-[#0F172A] px-3 py-2"
        >
          <input
            autoFocus
            value={kbdText}
            onChange={(e) => setKbdText(e.target.value)}
            placeholder="输入中英文文本，点击发送直达电脑焦点..."
            className="h-10 flex-1 rounded-xl border border-white/15 bg-[#070B14] px-3 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
          <button
            type="submit"
            className="h-10 rounded-xl bg-[#2563EB] px-4 text-xs font-semibold text-white"
          >
            发送
          </button>
        </form>
      )}

      {/* Bottom Control Dock */}
      <footer className="safe-bottom shrink-0 border-t border-white/10 bg-[#0C1222]/95 px-2.5 pt-2 pb-2.5">
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
          {['Esc', 'Win', 'Enter', 'Backspace', 'Ctrl+C', 'Ctrl+V', 'Alt+Tab', 'Win+D'].map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => triggerHotkey(key)}
              className="shrink-0 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 active:bg-blue-600"
            >
              {key}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() => triggerClick('left')}
            className="flex h-10 items-center justify-center gap-1 rounded-xl border border-white/10 bg-white/5 text-xs font-medium text-slate-100 active:bg-blue-600"
          >
            <MousePointerClick className="h-3.5 w-3.5 text-sky-400" />
            左键
          </button>
          <button
            type="button"
            onClick={() => triggerClick('double')}
            className="flex h-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-xs font-medium text-slate-100 active:bg-blue-600"
          >
            双击
          </button>
          <button
            type="button"
            onClick={() => triggerClick('right')}
            className="flex h-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-xs font-medium text-slate-100 active:bg-blue-600"
          >
            右键
          </button>
          <button
            type="button"
            onClick={() => setShowKeyboard((v) => !v)}
            className={`flex h-10 items-center justify-center gap-1 rounded-xl border text-xs font-medium ${
              showKeyboard
                ? 'border-blue-500 bg-blue-600 text-white'
                : 'border-white/10 bg-white/5 text-slate-100'
            }`}
          >
            <Keyboard className="h-3.5 w-3.5" />
            键盘
          </button>
        </div>
      </footer>
    </div>
  );
}
