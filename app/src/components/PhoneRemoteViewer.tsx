import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  ArrowLeft,
  Home,
  LayoutGrid,
  Bell,
  Volume2,
  Volume1,
  Lock,
  RotateCw,
  Camera,
  PhoneOff,
  RefreshCw,
  Send,
  CornerDownLeft,
  Delete,
  WifiOff,
  Loader2,
  Crosshair,
  Info,
} from 'lucide-react';
import type { PhoneViewerSessionState } from '../types';

type StreamStatus = 'loading' | 'connecting' | 'streaming' | 'ended' | 'error';
type QualityMode = 'auto' | 'best' | 'speed';

const QUALITY_OPTIONS: Array<{ key: QualityMode; label: string }> = [
  { key: 'auto', label: '自动' },
  { key: 'best', label: '高清' },
  { key: 'speed', label: '流畅' },
];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function toWsBase(apiBase: string): string {
  const clean = String(apiBase || 'https://desk.agentsai.top').replace(/\/+$/, '');
  if (clean.startsWith('https://')) return `wss://${clean.slice(8)}`;
  if (clean.startsWith('http://')) return `ws://${clean.slice(7)}`;
  return clean;
}

export const PhoneRemoteViewer: React.FC = () => {
  const [session, setSession] = useState<PhoneViewerSessionState | null>(null);
  const [status, setStatus] = useState<StreamStatus>('loading');
  const [statusMsg, setStatusMsg] = useState('正在初始化手机连接通道...');
  const [quality, setQuality] = useState<QualityMode>('auto');
  const [rotation, setRotation] = useState<0 | 90>(0);
  const [useWebRtc, setUseWebRtc] = useState(false);
  const [fps, setFps] = useState(0);
  const [latencyMs, setLatencyMs] = useState(0);
  const [reconnecting, setReconnecting] = useState(false);
  const [retrySeq, setRetrySeq] = useState(0);
  const [textInput, setTextInput] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [tapRipple, setTapRipple] = useState<{ x: number; y: number; id: number } | null>(null);
  const [laserDot, setLaserDot] = useState<{ x: number; y: number; active: boolean }>({
    x: 0.5,
    y: 0.5,
    active: false,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const iceServersRef = useRef<RTCIceServer[]>([]);
  const iceDisconnectTimerRef = useRef<number | null>(null);
  const useWebRtcRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaBoxRef = useRef<HTMLDivElement | null>(null);
  const frameSizeRef = useRef<{ w: number; h: number } | null>(null);
  const fpsCountRef = useRef(0);
  const pingSentAtRef = useRef(0);
  const frameSeqRef = useRef(0);
  const pendingJpegRef = useRef<ArrayBuffer | null>(null);
  const decodingRef = useRef(false);
  const qualityRef = useRef<QualityMode>('auto');
  const rotationRef = useRef<0 | 90>(0);
  const targetTypeRef = useRef<'android' | 'ios'>('android');

  // Pointer gesture tracking
  const dragRef = useRef<{
    active: boolean;
    startClientX: number;
    startClientY: number;
    startNormX: number;
    startNormY: number;
    startAt: number;
    moved: boolean;
    longPressFired: boolean;
    longPressTimer: number | null;
  } | null>(null);
  const lastWheelAtRef = useRef(0);
  const lastLaserAtRef = useRef(0);

  qualityRef.current = quality;
  rotationRef.current = rotation;
  if (session) targetTypeRef.current = session.targetType;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2200);
  }, []);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }, []);

  const closeWebRtc = useCallback(() => {
    pendingIceRef.current = [];
    if (iceDisconnectTimerRef.current !== null) {
      window.clearTimeout(iceDisconnectTimerRef.current);
      iceDisconnectTimerRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.onresize = null;
        videoRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }
    useWebRtcRef.current = false;
    setUseWebRtc(false);
  }, []);

  // Load initial state from main process and subscribe to session swaps
  useEffect(() => {
    let active = true;
    window.jubaodesk
      .phoneViewerGetState()
      .then((s) => {
        if (!active) return;
        if (s) {
          setSession(s);
          setStatus('connecting');
          setStatusMsg('正在连接加密实时通道...');
        } else {
          setStatus('error');
          setStatusMsg('未找到有效的手机会话信息，请从设备列表重新发起连接');
        }
      })
      .catch(() => {
        if (!active) return;
        setStatus('error');
        setStatusMsg('无法读取会话配置，请关闭窗口后重试');
      });

    const off = window.jubaodesk.onPhoneViewerState?.((next) => {
      if (!active || !next) return;
      setSession(next);
      setStatus('connecting');
      setStatusMsg('正在切换并建立加密实时通道...');
      setRotation(0);
    });
    return () => {
      active = false;
      off?.();
    };
  }, []);

  // Main WebSocket + WebRTC / JPEG lifecycle
  useEffect(() => {
    if (!session) return;
    let closed = false;
    let firstFrameReceived = false;

    setStatus('connecting');
    setStatusMsg('正在建立加密实时画面流...');
    setFps(0);
    setLatencyMs(0);
    closeWebRtc();
    pendingJpegRef.current = null;
    decodingRef.current = false;
    fpsCountRef.current = 0;

    const wsBase = toWsBase(session.apiBase);
    const qs = new URLSearchParams({
      role: 'controller',
      deviceId: session.remoteId,
      ticket: session.sessionTicket,
      mode: session.mode,
      quality: qualityRef.current,
      clientName: 'Windows 电脑主控',
    });
    const ws = new WebSocket(`${wsBase}/ws/mobile?${qs.toString()}`);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    const firstFrameTimer = window.setTimeout(() => {
      if (!closed && !firstFrameReceived) {
        setStatus('error');
        setStatusMsg('10 秒内未收到手机画面，请确认手机端已开启屏幕共享且网络通畅');
      }
    }, 10000);

    const fpsTimer = window.setInterval(() => {
      if (closed) return;
      setFps(fpsCountRef.current);
      fpsCountRef.current = 0;
    }, 1000);

    const pingTimer = window.setInterval(() => {
      if (closed || ws.readyState !== WebSocket.OPEN) return;
      pingSentAtRef.current = Date.now();
      try {
        ws.send(JSON.stringify({ type: 'ping' }));
      } catch {
        // ignore
      }
    }, 2500);

    // Count WebRTC video frames via requestVideoFrameCallback when active
    let vfcHandle: number | null = null;
    const scheduleVfc = (videoEl: HTMLVideoElement) => {
      const rvfc = (videoEl as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: () => void) => number;
      }).requestVideoFrameCallback;
      if (typeof rvfc !== 'function') return;
      const tick = () => {
        if (closed || !useWebRtcRef.current) return;
        fpsCountRef.current += 1;
        vfcHandle = rvfc.call(videoEl, tick);
      };
      vfcHandle = rvfc.call(videoEl, tick);
    };

    const drawLatestJpeg = async () => {
      if (decodingRef.current || closed) return;
      const buf = pendingJpegRef.current;
      if (!buf) return;
      pendingJpegRef.current = null;
      decodingRef.current = true;
      try {
        const blob = new Blob([buf], { type: 'image/jpeg' });
        const bmp = await createImageBitmap(blob);
        if (!closed && canvasRef.current) {
          const canvas = canvasRef.current;
          if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
            canvas.width = bmp.width;
            canvas.height = bmp.height;
          }
          frameSizeRef.current = { w: bmp.width, h: bmp.height };
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(bmp, 0, 0);
          }
          fpsCountRef.current += 1;
          if (!firstFrameReceived) {
            firstFrameReceived = true;
            window.clearTimeout(firstFrameTimer);
            setStatus('streaming');
          }
          frameSeqRef.current += 1;
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'frame_ack', seq: frameSeqRef.current }));
          }
        }
        bmp.close();
      } catch {
        // ignore malformed frame
      } finally {
        decodingRef.current = false;
        if (!closed && pendingJpegRef.current) {
          drawLatestJpeg();
        }
      }
    };

    const handleWebRtcOffer = async (sdp: string) => {
      closeWebRtc();
      try {
        const pc = new RTCPeerConnection({
          iceServers: iceServersRef.current.length > 0 ? iceServersRef.current : [{ urls: 'stun:stun.l.google.com:19302' }],
        });
        pcRef.current = pc;

        pc.onicecandidate = (ev) => {
          if (ev.candidate && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'webrtc_ice', candidate: ev.candidate.toJSON() }));
          }
        };

        pc.ontrack = (ev) => {
          if (closed) return;
          const receiver = ev.receiver as RTCRtpReceiver & { playoutDelayHint?: number };
          try {
            receiver.playoutDelayHint = 0;
          } catch {
            // ignore
          }
          const stream = ev.streams?.[0] || new MediaStream([ev.track]);
          const videoEl = videoRef.current;
          if (videoEl) {
            videoEl.srcObject = stream;
            videoEl.onresize = () => {
              if (!closed && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
                frameSizeRef.current = { w: videoEl.videoWidth, h: videoEl.videoHeight };
              }
            };
            videoEl
              .play()
              .then(() => {
                if (closed) return;
                useWebRtcRef.current = true;
                setUseWebRtc(true);
                if (!firstFrameReceived) {
                  firstFrameReceived = true;
                  window.clearTimeout(firstFrameTimer);
                  setStatus('streaming');
                }
                scheduleVfc(videoEl);
              })
              .catch(() => {
                // autoplay retry
              });
          }
        };

        const fallbackToJpeg = (reason: string) => {
          if (closed) return;
          closeWebRtc();
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'webrtc_fallback', reason }));
          }
        };

        pc.oniceconnectionstatechange = () => {
          if (closed || pcRef.current !== pc) return;
          const st = pc.iceConnectionState;
          if (st === 'connected' || st === 'completed') {
            if (iceDisconnectTimerRef.current !== null) {
              window.clearTimeout(iceDisconnectTimerRef.current);
              iceDisconnectTimerRef.current = null;
            }
          } else if (st === 'disconnected') {
            if (iceDisconnectTimerRef.current === null) {
              iceDisconnectTimerRef.current = window.setTimeout(() => {
                iceDisconnectTimerRef.current = null;
                if (!closed && pcRef.current === pc) {
                  fallbackToJpeg('ice_disconnected_timeout');
                }
              }, 4000);
            }
          } else if (st === 'failed' || st === 'closed') {
            fallbackToJpeg(`ice_${st}`);
          }
        };

        await pc.setRemoteDescription({ type: 'offer', sdp });
        const queuedIce = pendingIceRef.current.splice(0, pendingIceRef.current.length);
        for (const cand of queuedIce) {
          try {
            await pc.addIceCandidate(cand);
          } catch {
            // ignore stale candidate
          }
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (!closed && ws.readyState === WebSocket.OPEN && answer.sdp) {
          ws.send(JSON.stringify({ type: 'webrtc_answer', sdp: answer.sdp }));
        }
      } catch {
        closeWebRtc();
        if (!closed && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'webrtc_fallback', reason: 'answer_error' }));
        }
      }
    };

    ws.onmessage = (ev) => {
      if (closed) return;
      if (ev.data instanceof ArrayBuffer) {
        if (useWebRtcRef.current || pcRef.current) {
          closeWebRtc();
        }
        pendingJpegRef.current = ev.data;
        drawLatestJpeg();
        return;
      }
      if (typeof ev.data !== 'string') return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      const type = String(msg.type || '');
      if (type === 'pong') {
        if (pingSentAtRef.current > 0) {
          setLatencyMs(Math.max(1, Date.now() - pingSentAtRef.current));
        }
        return;
      }
      if (type === 'connected') {
        if (Array.isArray(msg.iceServers)) {
          iceServersRef.current = msg.iceServers as RTCIceServer[];
        }
        if (msg.hostType === 'android' || msg.hostType === 'ios') {
          setSession((prev) => (prev ? { ...prev, targetType: msg.hostType as 'android' | 'ios' } : prev));
        }
        setStatusMsg('握手成功，等待手机首帧画面...');
        return;
      }
      if (type === 'webrtc_offer' && typeof msg.sdp === 'string') {
        handleWebRtcOffer(msg.sdp);
        return;
      }
      if (type === 'webrtc_ice' && msg.candidate) {
        const cand = msg.candidate as RTCIceCandidateInit;
        if (pcRef.current && pcRef.current.remoteDescription) {
          pcRef.current.addIceCandidate(cand).catch(() => {});
        } else {
          pendingIceRef.current.push(cand);
        }
        return;
      }
      if (type === 'session_end') {
        closeWebRtc();
        setStatus('ended');
        setStatusMsg(String(msg.reason || '手机端已结束屏幕共享'));
        return;
      }
      if (type === 'error') {
        closeWebRtc();
        setStatus('error');
        setStatusMsg(String(msg.message || '连接已中断，请点击重新连接'));
      }
    };

    ws.onerror = () => {
      if (closed) return;
      setStatus('error');
      setStatusMsg('实时通道连接失败，请检查网络后重试');
    };

    ws.onclose = () => {
      if (closed) return;
      closeWebRtc();
      setStatus((cur) => (cur === 'ended' || cur === 'error' ? cur : 'ended'));
      setStatusMsg((cur) => (cur ? cur : '连接已断开'));
    };

    return () => {
      closed = true;
      window.clearTimeout(firstFrameTimer);
      window.clearInterval(fpsTimer);
      window.clearInterval(pingTimer);
      if (vfcHandle !== null && videoRef.current) {
        const cancelVfc = (videoRef.current as HTMLVideoElement & {
          cancelVideoFrameCallback?: (h: number) => void;
        }).cancelVideoFrameCallback;
        try {
          cancelVfc?.call(videoRef.current, vfcHandle);
        } catch {
          // ignore
        }
      }
      closeWebRtc();
      try {
        ws.close(1000, 'cleanup');
      } catch {
        // ignore
      }
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [session?.remoteId, session?.sessionTicket, session?.apiBase, session?.mode, retrySeq, closeWebRtc]);

  // Convert client mouse coordinates into normalized [0..1] phone coordinates (rotation-aware)
  const clientToNormalized = useCallback((clientX: number, clientY: number): { x: number; y: number } | null => {
    const el = useWebRtcRef.current ? videoRef.current : canvasRef.current;
    const box = el?.getBoundingClientRect() || mediaBoxRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return null;
    const rx = clamp01((clientX - box.left) / box.width);
    const ry = clamp01((clientY - box.top) / box.height);
    if (rotationRef.current === 90) {
      // Visual rotated +90deg clockwise => inverse map to unrotated phone space
      return { x: clamp01(ry), y: clamp01(1 - rx) };
    }
    return { x: rx, y: ry };
  }, []);

  const triggerRipple = useCallback((x: number, y: number) => {
    const id = Date.now();
    setTapRipple({ x, y, id });
    window.setTimeout(() => {
      setTapRipple((cur) => (cur && cur.id === id ? null : cur));
    }, 360);
  }, []);

  const handleStageMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (status !== 'streaming' || !session) return;
    if (e.button === 2) return; // handled by onContextMenu
    if (e.button !== 0) return;
    const norm = clientToNormalized(e.clientX, e.clientY);
    if (!norm) return;

    if (session.targetType === 'ios') {
      setLaserDot({ x: norm.x, y: norm.y, active: true });
      lastLaserAtRef.current = Date.now();
      sendWs({ type: 'pointer_hint', x: norm.x, y: norm.y, active: true });
      dragRef.current = {
        active: true,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startNormX: norm.x,
        startNormY: norm.y,
        startAt: Date.now(),
        moved: false,
        longPressFired: false,
        longPressTimer: null,
      };
      return;
    }

    // Android full control
    if (session.mode === 'view') return;
    const lpTimer = window.setTimeout(() => {
      const cur = dragRef.current;
      if (!cur || !cur.active || cur.moved) return;
      cur.longPressFired = true;
      triggerRipple(cur.startNormX, cur.startNormY);
      sendWs({ type: 'long_press', x: cur.startNormX, y: cur.startNormY, durationMs: 650 });
    }, 480);

    dragRef.current = {
      active: true,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startNormX: norm.x,
      startNormY: norm.y,
      startAt: Date.now(),
      moved: false,
      longPressFired: false,
      longPressTimer: lpTimer,
    };
  };

  const handleStageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !drag.active || !session) return;

    if (session.targetType === 'ios') {
      const norm = clientToNormalized(e.clientX, e.clientY);
      if (!norm) return;
      setLaserDot({ x: norm.x, y: norm.y, active: true });
      const now = Date.now();
      if (now - lastLaserAtRef.current >= 25) {
        lastLaserAtRef.current = now;
        sendWs({ type: 'pointer_hint', x: norm.x, y: norm.y, active: true });
      }
      return;
    }

    const dist = Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
    if (dist >= 8 && !drag.moved) {
      drag.moved = true;
      if (drag.longPressTimer !== null) {
        window.clearTimeout(drag.longPressTimer);
        drag.longPressTimer = null;
      }
    }
  };

  const finishPointer = useCallback(
    (clientX: number, clientY: number) => {
      const drag = dragRef.current;
      if (!drag || !drag.active) return;
      dragRef.current = null;
      if (drag.longPressTimer !== null) {
        window.clearTimeout(drag.longPressTimer);
      }

      if (targetTypeRef.current === 'ios') {
        const norm = clientToNormalized(clientX, clientY) || { x: drag.startNormX, y: drag.startNormY };
        setLaserDot({ x: norm.x, y: norm.y, active: false });
        sendWs({ type: 'pointer_hint', x: norm.x, y: norm.y, active: false });
        return;
      }

      if (drag.longPressFired) return;
      const norm = clientToNormalized(clientX, clientY) || { x: drag.startNormX, y: drag.startNormY };
      const dist = Math.hypot(clientX - drag.startClientX, clientY - drag.startClientY);
      const elapsed = Date.now() - drag.startAt;

      if (dist < 8 && elapsed < 450) {
        triggerRipple(norm.x, norm.y);
        sendWs({ type: 'tap', x: norm.x, y: norm.y });
      } else if (dist >= 8) {
        const durationMs = Math.max(120, Math.min(1200, elapsed));
        sendWs({
          type: 'swipe',
          x1: drag.startNormX,
          y1: drag.startNormY,
          x2: norm.x,
          y2: norm.y,
          durationMs,
        });
      }
    },
    [clientToNormalized, sendWs, triggerRipple]
  );

  const handleStageMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    finishPointer(e.clientX, e.clientY);
  };

  const handleStageMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragRef.current?.active) {
      finishPointer(e.clientX, e.clientY);
    }
  };

  const handleStageContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (status !== 'streaming' || !session) return;
    if (session.targetType === 'android' && session.mode !== 'view') {
      sendWs({ type: 'nav', action: 'back' });
    }
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (status !== 'streaming' || !session) return;
    if (session.targetType !== 'android' || session.mode === 'view') return;
    const now = Date.now();
    if (now - lastWheelAtRef.current < 120) return;
    lastWheelAtRef.current = now;
    const norm = clientToNormalized(e.clientX, e.clientY);
    if (!norm) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    const y1 = clamp01(norm.y + dir * 0.12);
    const y2 = clamp01(norm.y - dir * 0.12);
    sendWs({ type: 'swipe', x1: norm.x, y1, x2: norm.x, y2, durationMs: 180 });
  };

  const handleSelectQuality = (q: QualityMode) => {
    setQuality(q);
    sendWs({ type: 'quality_change', quality: q });
    showToast(`画质已切换为「${QUALITY_OPTIONS.find((o) => o.key === q)?.label || q}」`);
  };

  const handleScreenshot = () => {
    try {
      let dataUrl = '';
      if (useWebRtcRef.current && videoRef.current && videoRef.current.videoWidth > 0) {
        const v = videoRef.current;
        const c = document.createElement('canvas');
        c.width = v.videoWidth;
        c.height = v.videoHeight;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.drawImage(v, 0, 0, c.width, c.height);
          dataUrl = c.toDataURL('image/png');
        }
      } else if (canvasRef.current && canvasRef.current.width > 0) {
        dataUrl = canvasRef.current.toDataURL('image/png');
      }
      if (!dataUrl) {
        showToast('当前尚无画面可截图');
        return;
      }
      const a = document.createElement('a');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const safeAlias = (session?.alias || 'phone').replace(/[\\/:*?"<>|]/g, '_');
      a.href = dataUrl;
      a.download = `JubaoDesk-${safeAlias}-${stamp}.png`;
      a.click();
      showToast('截图已保存为 PNG');
    } catch {
      showToast('截图保存失败');
    }
  };

  const handleReconnect = async () => {
    if (reconnecting) return;
    setReconnecting(true);
    try {
      const res = await window.jubaodesk.phoneViewerReconnect();
      if (res.ok && res.sessionTicket) {
        setSession((prev) => {
          if (!prev) return prev;
          if (prev.sessionTicket === res.sessionTicket) {
            setRetrySeq((n) => n + 1);
            return prev;
          }
          return { ...prev, sessionTicket: res.sessionTicket! };
        });
      } else {
        setStatus('error');
        setStatusMsg(res.error || '重新连接失败，请确认手机端已保持「允许被控」开启');
      }
    } catch {
      setStatus('error');
      setStatusMsg('重新连接失败，请检查网络连接');
    } finally {
      setReconnecting(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      wsRef.current?.close(1000, 'user_disconnect');
    } catch {
      // ignore
    }
    closeWebRtc();
    await window.jubaodesk.phoneViewerClose();
  };

  const handleSendText = (e?: React.FormEvent) => {
    e?.preventDefault();
    const val = textInput;
    if (!val || !session || session.targetType !== 'android') return;
    if (sendWs({ type: 'text', text: val })) {
      setTextInput('');
      showToast('文本已发送到手机');
    }
  };

  const sendAndroidNav = (action: 'back' | 'home' | 'recents' | 'notifications' | 'vol_up' | 'vol_down' | 'lock' | 'enter' | 'backspace') => {
    if (!session || session.targetType !== 'android' || session.mode === 'view') return;
    sendWs({ type: 'nav', action });
  };

  const isIos = session?.targetType === 'ios';
  const isViewOnly = session?.mode === 'view';

  const androidNavButtons: Array<{
    action: 'back' | 'home' | 'recents' | 'notifications' | 'vol_up' | 'vol_down' | 'lock';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { action: 'back', label: '返回', icon: ArrowLeft },
    { action: 'home', label: '桌面', icon: Home },
    { action: 'recents', label: '多任务', icon: LayoutGrid },
    { action: 'notifications', label: '通知栏', icon: Bell },
    { action: 'vol_up', label: '音量+', icon: Volume2 },
    { action: 'vol_down', label: '音量-', icon: Volume1 },
    { action: 'lock', label: '锁屏', icon: Lock },
  ];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100 select-none">
      {/* Top Compact Status & Action Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              status === 'streaming'
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                : status === 'connecting' || status === 'loading'
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-rose-500'
            }`}
          />
          <span className="max-w-[130px] truncate text-xs font-semibold text-white">
            {session?.alias || '手机远控'}
          </span>
          {session && (
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                isIos
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
              }`}
            >
              {isIos ? 'iOS 高清观看 · 激光指引' : 'Android'}
            </span>
          )}
          {status === 'streaming' && (
            <>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                  useWebRtc
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {useWebRtc ? 'HD' : '兼容'}
              </span>
              <span className="font-mono text-[11px] text-slate-300">
                {fps} FPS · {latencyMs > 0 ? `${latencyMs}ms` : '--'}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Quality segmented selector */}
          <div className="flex items-center rounded-lg border border-slate-700/80 bg-slate-800/80 p-0.5">
            {QUALITY_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => handleSelectQuality(opt.key)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  quality === opt.key
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:bg-slate-700 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setRotation((r) => (r === 0 ? 90 : 0))}
            title="旋转画面 (0°/90°)"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 transition-colors hover:bg-slate-700 hover:text-white"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleScreenshot}
            title="截图保存 PNG"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 transition-colors hover:bg-slate-700 hover:text-white"
          >
            <Camera className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDisconnect}
            className="flex h-7 items-center gap-1 rounded-lg bg-rose-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-rose-500"
          >
            <PhoneOff className="h-3.5 w-3.5" />
            <span>断开</span>
          </button>
        </div>
      </header>

      {/* iOS Guidance Banner */}
      {isIos && (
        <div className="flex shrink-0 items-center gap-2 border-b border-sky-500/25 bg-sky-950/60 px-3 py-1.5 text-[11px] text-sky-200">
          <Crosshair className="h-3.5 w-3.5 shrink-0 text-rose-400" />
          <span>
            受苹果 iOS 系统沙盒限制，不支持远程注入触控；在画面上按住左键或移动，可向手机端投射实时红色激光圆点指引操作。
          </span>
        </div>
      )}

      {/* Main Content: Live Stage + Right Sidebar */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Live Video / Canvas Stage */}
        <div
          ref={mediaBoxRef}
          onMouseDown={handleStageMouseDown}
          onMouseMove={handleStageMouseMove}
          onMouseUp={handleStageMouseUp}
          onMouseLeave={handleStageMouseLeave}
          onContextMenu={handleStageContextMenu}
          onWheel={handleStageWheel}
          className={`relative flex flex-1 items-center justify-center overflow-hidden bg-black ${
            isIos ? 'cursor-crosshair' : isViewOnly ? 'cursor-default' : 'cursor-pointer'
          }`}
        >
          <div
            className="relative flex max-h-full max-w-full items-center justify-center transition-transform duration-200"
            style={{
              transform: rotation === 90 ? 'rotate(90deg)' : undefined,
            }}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`max-h-[calc(100vh-116px)] max-w-full object-contain ${
                useWebRtc ? 'block' : 'hidden'
              }`}
            />
            <canvas
              ref={canvasRef}
              className={`max-h-[calc(100vh-116px)] max-w-full object-contain ${
                useWebRtc ? 'hidden' : 'block'
              }`}
            />

            {/* Android tap / long-press visual ripple */}
            {tapRipple && !isIos && (
              <span
                key={tapRipple.id}
                className="pointer-events-none absolute h-8 w-8 -translate-x-1/2 -translate-y-1/2 animate-ping rounded-full border-2 border-blue-400 bg-blue-500/30"
                style={{ left: `${tapRipple.x * 100}%`, top: `${tapRipple.y * 100}%` }}
              />
            )}

            {/* iOS local laser dot mirror */}
            {isIos && laserDot.active && (
              <span
                className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-rose-400 bg-rose-500/50 shadow-[0_0_16px_rgba(244,63,94,0.95)]"
                style={{ left: `${laserDot.x * 100}%`, top: `${laserDot.y * 100}%` }}
              />
            )}
          </div>

          {/* Dedicated Overlay for Connecting / Ended / Error (Never freeze silently on stale frame) */}
          {status !== 'streaming' && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/85 px-6 text-center backdrop-blur-sm">
              {status === 'loading' || status === 'connecting' ? (
                <Loader2 className="mb-3 h-9 w-9 animate-spin text-blue-400" />
              ) : (
                <WifiOff className="mb-3 h-9 w-9 text-rose-400" />
              )}
              <p className="mb-1 text-sm font-semibold text-white">
                {status === 'loading' || status === 'connecting'
                  ? '正在建立手机实时画面流'
                  : status === 'ended'
                    ? '远程会话已结束'
                    : '连接异常'}
              </p>
              <p className="mb-5 max-w-xs text-xs leading-relaxed text-slate-300">{statusMsg}</p>
              {(status === 'ended' || status === 'error') && (
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={reconnecting}
                    onClick={handleReconnect}
                    className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${reconnecting ? 'animate-spin' : ''}`} />
                    <span>{reconnecting ? '重连中...' : '重新连接'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700"
                  >
                    关闭窗口
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Subtle Toast */}
          {toast && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 z-30 -translate-x-1/2 rounded-full border border-slate-700 bg-slate-900/95 px-3.5 py-1 text-xs font-medium text-white shadow-lg">
              {toast}
            </div>
          )}
        </div>

        {/* Right Vertical Quick Control Sidebar */}
        <aside className="flex w-[72px] shrink-0 flex-col items-center justify-between border-l border-slate-800 bg-slate-900/95 py-2.5 px-1.5">
          <div className="flex w-full flex-col items-center gap-1.5">
            {androidNavButtons.map((btn) => {
              const Icon = btn.icon;
              const disabled = isIos || isViewOnly || status !== 'streaming';
              return (
                <button
                  key={btn.action}
                  type="button"
                  disabled={disabled}
                  onClick={() => sendAndroidNav(btn.action)}
                  title={isIos ? 'iOS 系统限制不支持此导航键' : btn.label}
                  className="flex w-full flex-col items-center justify-center gap-0.5 rounded-lg border border-transparent py-1.5 text-[10px] font-medium text-slate-200 transition-colors hover:border-slate-700 hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <Icon className="h-4 w-4" />
                  <span>{btn.label}</span>
                </button>
              );
            })}
          </div>

          {isIos && (
            <div
              title="仅 Android 支持虚拟导航键，iOS 支持实时激光圆点指引"
              className="flex flex-col items-center gap-1 rounded-lg border border-sky-500/25 bg-sky-950/60 px-1 py-2 text-center text-[10px] leading-tight text-sky-300"
            >
              <Info className="h-3.5 w-3.5 shrink-0" />
              <span>仅观看与激光指引</span>
            </div>
          )}
        </aside>
      </div>

      {/* Bottom Compact Text Input Bar (Android Full Control) */}
      {!isIos && !isViewOnly && (
        <form
          onSubmit={handleSendText}
          className="flex shrink-0 items-center gap-2 border-t border-slate-800 bg-slate-900 px-3 py-2"
        >
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="输入要发送到手机的文字（支持中文/英文），按回车发送..."
            disabled={status !== 'streaming'}
            className="h-8 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs text-white placeholder-slate-400 focus:border-blue-500 focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={status !== 'streaming' || !textInput}
            className="flex h-8 items-center gap-1 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span>发送</span>
          </button>
          <button
            type="button"
            disabled={status !== 'streaming'}
            onClick={() => sendAndroidNav('enter')}
            title="发送回车键 (Enter)"
            className="flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 hover:text-white disabled:opacity-50"
          >
            <CornerDownLeft className="h-3.5 w-3.5" />
            <span>Enter</span>
          </button>
          <button
            type="button"
            disabled={status !== 'streaming'}
            onClick={() => sendAndroidNav('backspace')}
            title="发送退格键 (Backspace)"
            className="flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 hover:text-white disabled:opacity-50"
          >
            <Delete className="h-3.5 w-3.5" />
            <span>退格</span>
          </button>
        </form>
      )}
    </div>
  );
};
