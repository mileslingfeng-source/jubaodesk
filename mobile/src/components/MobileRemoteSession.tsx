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
  SlidersHorizontal,
  RotateCw,
  ZoomIn,
  X,
  ChevronUp,
  ChevronDown,
  Send,
  Sparkles,
} from 'lucide-react';
import { StatusBar } from '@capacitor/status-bar';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { API_BASE, formatDeviceId } from '../lib/api';

export type DisplayQuality = 'auto' | 'best' | 'speed';

interface Props {
  remoteId: string;
  alias: string;
  mode: 'desktop' | 'file' | 'view';
  sessionTicket: string;
  displayQuality: DisplayQuality;
  touchMode: 'touchpad' | 'direct';
  onDisconnect: () => void;
  onReconnect?: () => Promise<string | null>;
  onChangeQuality?: (quality: DisplayQuality) => void;
  onToast: (msg: string) => void;
}

type ConnState = 'connecting' | 'streaming' | 'error' | 'ended';

interface ViewportState {
  scale: number;
  tx: number;
  ty: number;
}

interface FabPos {
  side: 'left' | 'right';
  yRatio: number; // 0.12 .. 0.88
}

interface TwoFingerState {
  initDist: number;
  initMid: { x: number; y: number };
  initViewport: ViewportState;
  lastMidY: number;
  startTime: number;
  moved: boolean;
  isPinching: boolean;
}

const FAB_POS_KEY = 'jb_mobile_fab_pos_v1';
const FAB_SIZE = 44;
const FAB_MARGIN = 12;
const MIN_SCALE = 1.0;
const MAX_SCALE = 4.0;
const ZOOM_STEPS = [1.0, 1.6, 2.5];

const HOTKEYS = [
  'Esc',
  'Win',
  'Enter',
  'Backspace',
  'Tab',
  'Ctrl+C',
  'Ctrl+V',
  'Ctrl+Z',
  'Alt+Tab',
  'Win+D',
  'Ctrl+Alt+Del',
];

const KBD_QUICK_KEYS = ['Esc', 'Enter', 'Backspace', 'Tab', 'Ctrl+C', 'Ctrl+V'];

function loadFabPos(): FabPos {
  try {
    const raw = localStorage.getItem(FAB_POS_KEY);
    if (!raw) return { side: 'right', yRatio: 0.5 };
    const parsed = JSON.parse(raw) as Partial<FabPos>;
    const side = parsed.side === 'left' ? 'left' : 'right';
    const yRatio =
      typeof parsed.yRatio === 'number' && Number.isFinite(parsed.yRatio)
        ? Math.max(0.12, Math.min(0.88, parsed.yRatio))
        : 0.5;
    return { side, yRatio };
  } catch {
    return { side: 'right', yRatio: 0.5 };
  }
}

function saveFabPos(pos: FabPos) {
  try {
    localStorage.setItem(FAB_POS_KEY, JSON.stringify(pos));
  } catch {
    // ignore storage quota errors
  }
}

async function safeHaptic(style: ImpactStyle = ImpactStyle.Light) {
  try {
    await Haptics.impact({ style });
  } catch {
    // web fallback ignore
  }
}

export function MobileRemoteSession({
  remoteId,
  alias,
  mode,
  sessionTicket,
  displayQuality: initialQuality,
  touchMode: initialTouchMode,
  onDisconnect,
  onReconnect,
  onChangeQuality,
  onToast,
}: Props) {
  const [elapsed, setElapsed] = useState('00:00');
  const [connState, setConnState] = useState<ConnState>('connecting');
  const [statusMsg, setStatusMsg] = useState('正在建立端到端实时通道...');
  const [touchMode, setTouchMode] = useState<'touchpad' | 'direct'>(initialTouchMode);
  const [quality, setQuality] = useState<DisplayQuality>(initialQuality);
  const [activeTicket, setActiveTicket] = useState(sessionTicket);
  const [reconnecting, setReconnecting] = useState(false);

  const [hasFrame, setHasFrame] = useState(false);
  const [frameSize, setFrameSize] = useState<{ w: number; h: number } | null>(null);
  const [useWebRtc, setUseWebRtc] = useState(false);
  const [fps, setFps] = useState(0);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [cursor, setCursor] = useState({ x: 0.5, y: 0.5 });
  const [retrySeq, setRetrySeq] = useState(0);

  // Immersive UI states
  const [panelOpen, setPanelOpen] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [kbdText, setKbdText] = useState('');
  const [kbdBottomOffset, setKbdBottomOffset] = useState(0);
  const [pillFaded, setPillFaded] = useState(false);
  const [fabFaded, setFabFaded] = useState(false);
  const [isLandscape, setIsLandscape] = useState(
    () => typeof window !== 'undefined' && window.innerWidth > window.innerHeight
  );

  // Viewport transform state
  const [viewport, setViewport] = useState<ViewportState>({ scale: 1, tx: 0, ty: 0 });
  const transformRef = useRef<ViewportState>({ scale: 1, tx: 0, ty: 0 });

  // FAB position & drag state
  const [fabPos, setFabPos] = useState<FabPos>(loadFabPos);
  const [fabDragXY, setFabDragXY] = useState<{ x: number; y: number } | null>(null);
  const fabDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    curX: number;
    curY: number;
    dragging: boolean;
  } | null>(null);
  const fabIdleTimerRef = useRef<number | null>(null);
  const pillFadeTimerRef = useRef<number | null>(null);
  const fabTouchHandledAtRef = useRef(0);
  const switchingQualityRef = useRef(false);

  // Core refs
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const dcFastRef = useRef<RTCDataChannel | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.cloudflare.com:3478' }]);
  const useWebRtcRef = useRef(false);
  const qualityRef = useRef<DisplayQuality>(initialQuality);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const latestBlobRef = useRef<Blob | null>(null);
  const decodingRef = useRef(false);
  const mountedRef = useRef(true);
  const startedAt = useRef(Date.now());
  const frameCountRef = useRef(0);
  const lastMoveSentRef = useRef(0);
  const cursorRef = useRef({ x: 0.5, y: 0.5 });
  const kbdInputRef = useRef<HTMLInputElement | null>(null);

  // Touch gesture state machine refs
  const touchStartRef = useRef<{ x: number; y: number; time: number; moved: boolean } | null>(null);
  const lastTouchRef = useRef<{ x: number; y: number } | null>(null);
  const twoFingerRef = useRef<TwoFingerState | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const lastTapAtRef = useRef(0);

  // Sync external ticket / quality changes
  useEffect(() => {
    setActiveTicket(sessionTicket);
  }, [sessionTicket]);

  useEffect(() => {
    setQuality(initialQuality);
    qualityRef.current = initialQuality;
  }, [initialQuality]);

  // Hide StatusBar on mount, restore StatusBar & ScreenOrientation on unmount
  useEffect(() => {
    try {
      StatusBar.hide().catch(() => {});
    } catch {
      // web fallback ignore
    }
    return () => {
      try {
        StatusBar.show().catch(() => {});
      } catch {
        // ignore
      }
      try {
        ScreenOrientation.unlock().catch(() => {});
      } catch {
        // ignore
      }
    };
  }, []);

  // Clamp viewport strictly inside stage bounds so PC screen cannot be dragged off into black space
  const clampViewport = useCallback((scale: number, tx: number, ty: number): ViewportState => {
    const clampedScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale));
    if (clampedScale <= 1.02) {
      return { scale: 1, tx: 0, ty: 0 };
    }
    const stage = stageRef.current;
    const mediaEl = useWebRtcRef.current ? videoRef.current : canvasRef.current;
    const stageW = stage?.clientWidth || window.innerWidth;
    const stageH = stage?.clientHeight || window.innerHeight;
    const baseW = mediaEl?.offsetWidth || stageW;
    const baseH = mediaEl?.offsetHeight || stageH;

    const maxTx = Math.max(0, (baseW * clampedScale - stageW) / 2);
    const maxTy = Math.max(0, (baseH * clampedScale - stageH) / 2);

    return {
      scale: clampedScale,
      tx: Math.max(-maxTx, Math.min(maxTx, tx)),
      ty: Math.max(-maxTy, Math.min(maxTy, ty)),
    };
  }, []);

  const applyViewport = useCallback((next: ViewportState) => {
    transformRef.current = next;
    setViewport(next);
  }, []);

  // Re-clamp viewport & update landscape flag on resize / orientationchange
  useEffect(() => {
    const handleResize = () => {
      setIsLandscape(window.innerWidth > window.innerHeight);
      window.requestAnimationFrame(() => {
        const cur = transformRef.current;
        applyViewport(clampViewport(cur.scale, cur.tx, cur.ty));
      });
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, [applyViewport, clampViewport]);

  // Track visualViewport so keyboard bar floats cleanly above soft keyboard
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const updateOffset = () => {
      const keyboardH = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKbdBottomOffset(keyboardH);
    };
    updateOffset();
    vv.addEventListener('resize', updateOffset);
    vv.addEventListener('scroll', updateOffset);
    return () => {
      vv.removeEventListener('resize', updateOffset);
      vv.removeEventListener('scroll', updateOffset);
    };
  }, []);

  // Auto-fade status pill 4s after stable streaming
  useEffect(() => {
    if (pillFadeTimerRef.current !== null) {
      window.clearTimeout(pillFadeTimerRef.current);
      pillFadeTimerRef.current = null;
    }
    if (connState === 'streaming' && !panelOpen) {
      setPillFaded(false);
      pillFadeTimerRef.current = window.setTimeout(() => {
        setPillFaded(true);
      }, 4000);
    } else {
      setPillFaded(false);
    }
    return () => {
      if (pillFadeTimerRef.current !== null) {
        window.clearTimeout(pillFadeTimerRef.current);
      }
    };
  }, [connState, panelOpen]);

  // FAB idle auto-fade (3s)
  const resetFabIdleTimer = useCallback(() => {
    setFabFaded(false);
    if (fabIdleTimerRef.current !== null) {
      window.clearTimeout(fabIdleTimerRef.current);
      fabIdleTimerRef.current = null;
    }
    if (!panelOpen) {
      fabIdleTimerRef.current = window.setTimeout(() => {
        setFabFaded(true);
      }, 3000);
    }
  }, [panelOpen]);

  useEffect(() => {
    resetFabIdleTimer();
    return () => {
      if (fabIdleTimerRef.current !== null) {
        window.clearTimeout(fabIdleTimerRef.current);
      }
    };
  }, [resetFabIdleTimer]);

  const sendCmd = useCallback((payload: Record<string, unknown>) => {
    const raw = JSON.stringify(payload);
    const pc = pcRef.current;
    const iceHealthy =
      Boolean(pc) &&
      (pc!.iceConnectionState === 'connected' || pc!.iceConnectionState === 'completed');

    if (payload.type === 'move') {
      const fast = dcFastRef.current;
      if (iceHealthy && fast && fast.readyState === 'open' && fast.bufferedAmount < 4096) {
        try {
          fast.send(raw);
          return;
        } catch {
          // fallback
        }
      }
    }

    const dc = dcRef.current;
    if (iceHealthy && dc && dc.readyState === 'open' && dc.bufferedAmount < 4096) {
      try {
        dc.send(raw);
        return;
      } catch {
        // fallback to WebSocket
      }
    }

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(raw);
      } catch {
        // ignore closed socket
      }
    }
  }, []);

  // Session timer & real-time FPS/RTT stats (WebRTC getStats + JPEG counter)
  useEffect(() => {
    const t = window.setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt.current) / 1000);
      const m = String(Math.floor(sec / 60)).padStart(2, '0');
      const s = String(sec % 60).padStart(2, '0');
      setElapsed(`${m}:${s}`);
      const pc = pcRef.current;
      if (useWebRtcRef.current && pc && pc.connectionState !== 'closed') {
        pc.getStats()
          .then((stats) => {
            stats.forEach((report) => {
              if (report.type === 'inbound-rtp' && report.kind === 'video') {
                const rf = Number((report as Record<string, unknown>).framesPerSecond);
                if (Number.isFinite(rf) && rf >= 0) setFps(Math.round(rf));
              } else if (
                report.type === 'candidate-pair' &&
                (report as Record<string, unknown>).state === 'succeeded'
              ) {
                const rtt = Number((report as Record<string, unknown>).currentRoundTripTime);
                if (Number.isFinite(rtt) && rtt > 0) setLatencyMs(Math.max(1, Math.round(rtt * 1000)));
              }
            });
          })
          .catch(() => {});
      } else {
        setFps(frameCountRef.current);
        frameCountRef.current = 0;
      }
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
      `&ticket=${encodeURIComponent(activeTicket)}` +
      `&mode=${encodeURIComponent(mode)}` +
      `&quality=${encodeURIComponent(qualityRef.current)}` +
      `&clientName=${encodeURIComponent(clientName)}`;

    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'blob';
    wsRef.current = ws;

    let lastWsActivityAt = Date.now();
    let wsOpened = false;
    let autoReconnecting = false;

    const pingTimer = window.setInterval(() => {
      if (closed) return;
      if (wsOpened && Date.now() - lastWsActivityAt > 12_000 && !autoReconnecting) {
        // Half-open zombie WebSocket on weak 4G/Wi-Fi: refresh ticket (if expired >120s) and reconnect cleanly
        autoReconnecting = true;
        setConnState('connecting');
        setStatusMsg('网络波动，正在自动恢复实时连接...');
        try {
          ws.close();
        } catch {
          // ignore
        }
        if (onReconnect) {
          onReconnect()
            .then((freshTicket) => {
              if (closed) return;
              if (freshTicket && freshTicket !== activeTicket) {
                setActiveTicket(freshTicket);
              } else {
                setRetrySeq((n) => n + 1);
              }
            })
            .catch(() => {
              if (!closed) setRetrySeq((n) => n + 1);
            });
        } else {
          setRetrySeq((n) => n + 1);
        }
        return;
      }
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
        } catch {
          // ignore
        }
      }
    }, 4000);

    let gotFirstFrame = false;
    let webrtcFallbackRequested = false;
    let webrtcWatchdogTimer: number | null = null;

    const clearWebRtcWatchdog = () => {
      if (webrtcWatchdogTimer !== null) {
        window.clearTimeout(webrtcWatchdogTimer);
        webrtcWatchdogTimer = null;
      }
    };

    let firstFrameTimer: number | null = window.setTimeout(() => {
      if (!gotFirstFrame) {
        setConnState((prev) => (prev === 'streaming' ? prev : 'error'));
        setStatusMsg('等待目标电脑画面超时，请确认电脑已解锁桌面且已打开最新版 JubaoDesk');
      }
    }, 15_000);

    const clearFirstFrameTimer = () => {
      if (firstFrameTimer !== null) {
        window.clearTimeout(firstFrameTimer);
        firstFrameTimer = null;
      }
    };

    ws.onopen = () => {
      wsOpened = true;
      lastWsActivityAt = Date.now();
      setStatusMsg('已连接中继，等待桌面首帧画面...');
    };

    mountedRef.current = true;
    let closed = false;

    const drawToCanvas = (drawable: CanvasImageSource, w: number, h: number) => {
      const canvas = canvasRef.current;
      if (!canvas || closed || !mountedRef.current) return;
      if (w <= 0 || h <= 0) return;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        setFrameSize({ w, h });
      }
      const ctx = canvas.getContext('2d', { alpha: false });
      if (ctx) {
        ctx.drawImage(drawable, 0, 0, w, h);
      }
      frameCountRef.current += 1;
      setHasFrame((prev) => (prev ? prev : true));
      setConnState((prev) => (prev === 'streaming' ? prev : 'streaming'));
    };

    const decodeViaImg = (blob: Blob): Promise<void> =>
      new Promise((resolve) => {
        const url = URL.createObjectURL(blob);
        const im = new Image();
        im.onload = () => {
          try {
            drawToCanvas(im, im.naturalWidth, im.naturalHeight);
          } finally {
            URL.revokeObjectURL(url);
            resolve();
          }
        };
        im.onerror = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        im.src = url;
      });

    const pumpDecode = () => {
      if (decodingRef.current || closed || !mountedRef.current) return;
      const nextBlob = latestBlobRef.current;
      if (!nextBlob) return;
      latestBlobRef.current = null;
      decodingRef.current = true;

      const finish = () => {
        decodingRef.current = false;
        if (!closed && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send('{"type":"frame_ack"}');
          } catch {
            // ignore
          }
        }
        if (!closed && mountedRef.current && latestBlobRef.current) {
          pumpDecode();
        }
      };

      if (typeof createImageBitmap === 'function') {
        createImageBitmap(nextBlob)
          .then((bmp) => {
            try {
              drawToCanvas(bmp, bmp.width, bmp.height);
            } finally {
              bmp.close();
            }
          })
          .catch(() => decodeViaImg(nextBlob))
          .finally(finish);
      } else {
        decodeViaImg(nextBlob).finally(finish);
      }
    };

    let pendingIce: RTCIceCandidateInit[] = [];
    let remoteOfferApplied = false;
    let iceDisconnectTimer: number | null = null;

    const clearIceDisconnectTimer = () => {
      if (iceDisconnectTimer !== null) {
        window.clearTimeout(iceDisconnectTimer);
        iceDisconnectTimer = null;
      }
    };

    const closeWebRtc = () => {
      clearIceDisconnectTimer();
      remoteOfferApplied = false;
      pendingIce = [];
      if (dcFastRef.current) {
        try {
          dcFastRef.current.close();
        } catch {
          // ignore
        }
        dcFastRef.current = null;
      }
      if (dcRef.current) {
        try {
          dcRef.current.close();
        } catch {
          // ignore
        }
        dcRef.current = null;
      }
      if (pcRef.current) {
        try {
          pcRef.current.close();
        } catch {
          // ignore
        }
        pcRef.current = null;
      }
      if (videoRef.current) {
        try {
          videoRef.current.onloadedmetadata = null;
          videoRef.current.onplaying = null;
          videoRef.current.onresize = null;
          videoRef.current.srcObject = null;
        } catch {
          // ignore
        }
      }
      useWebRtcRef.current = false;
      setUseWebRtc(false);
    };

    const handleWebRtcOffer = async (sdp: string) => {
      if (closed || typeof RTCPeerConnection === 'undefined') {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'webrtc_fallback' }));
        }
        return;
      }
      closeWebRtc();
      try {
        const pc = new RTCPeerConnection({
          iceServers: iceServersRef.current,
          bundlePolicy: 'max-bundle',
          rtcpMuxPolicy: 'require',
        });
        pcRef.current = pc;

        pc.ondatachannel = (ev) => {
          if (ev.channel.label === 'input-fast') {
            dcFastRef.current = ev.channel;
          } else {
            dcRef.current = ev.channel;
          }
        };

        pc.ontrack = (ev) => {
          // Minimize WebRTC playout jitter buffer for snappy interactive remote desktop
          try {
            const rx = ev.receiver as RTCRtpReceiver & {
              playoutDelayHint?: number;
              jitterBufferTarget?: number;
            };
            if (rx) {
              if ('playoutDelayHint' in rx) rx.playoutDelayHint = 0;
              if ('jitterBufferTarget' in rx) rx.jitterBufferTarget = 0;
            }
          } catch {
            // ignore
          }
          const stream = ev.streams?.[0] || new MediaStream([ev.track]);
          const v = videoRef.current;
          if (!v || closed) return;
          v.srcObject = stream;
          const markLive = () => {
            if (closed) return;
            gotFirstFrame = true;
            clearFirstFrameTimer();
            clearWebRtcWatchdog();
            useWebRtcRef.current = true;
            setUseWebRtc(true);
            setHasFrame(true);
            setConnState('streaming');
            if (v.videoWidth > 0 && v.videoHeight > 0) {
              setFrameSize({ w: v.videoWidth, h: v.videoHeight });
            }
          };
          v.onloadedmetadata = markLive;
          v.onplaying = markLive;
          v.onresize = () => {
            if (!closed && v.videoWidth > 0 && v.videoHeight > 0) {
              setFrameSize({ w: v.videoWidth, h: v.videoHeight });
            }
          };
          v.play().then(markLive).catch(() => {});
        };

        pc.onicecandidate = (ev) => {
          if (ev.candidate && ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'webrtc_ice',
                candidate: ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate,
              })
            );
          }
        };

        pc.oniceconnectionstatechange = () => {
          if (closed || pcRef.current !== pc) return;
          const st = pc.iceConnectionState;
          if (st === 'connected' || st === 'completed') {
            clearIceDisconnectTimer();
          } else if (st === 'disconnected') {
            if (iceDisconnectTimer === null) {
              iceDisconnectTimer = window.setTimeout(() => {
                iceDisconnectTimer = null;
                if (!closed && pcRef.current === pc && pc.iceConnectionState === 'disconnected') {
                  closeWebRtc();
                  if (ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({ type: 'webrtc_fallback' }));
                  }
                }
              }, 4000);
            }
          } else if (st === 'failed') {
            clearIceDisconnectTimer();
            closeWebRtc();
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'webrtc_fallback' }));
            }
          }
        };

        await pc.setRemoteDescription({ type: 'offer', sdp });
        remoteOfferApplied = true;
        const queued = pendingIce.splice(0, pendingIce.length);
        for (const c of queued) {
          try {
            await pc.addIceCandidate(c);
          } catch {
            // ignore
          }
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (!closed && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'webrtc_answer',
              sdp: pc.localDescription ? pc.localDescription.sdp : answer.sdp,
            })
          );
        }
      } catch {
        closeWebRtc();
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'webrtc_fallback' }));
        }
      }
    };

    ws.onmessage = (evt) => {
      lastWsActivityAt = Date.now();
      if (evt.data instanceof Blob || evt.data instanceof ArrayBuffer) {
        gotFirstFrame = true;
        clearFirstFrameTimer();
        clearWebRtcWatchdog();
        if (useWebRtcRef.current || pcRef.current) {
          closeWebRtc();
        }
        // Explicitly tag MIME as image/jpeg and use latest-frame-wins offscreen decode
        const raw = evt.data;
        if (latestBlobRef.current && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send('{"type":"frame_ack"}');
          } catch {
            // ignore
          }
        }
        latestBlobRef.current =
          raw instanceof Blob && raw.type === 'image/jpeg'
            ? raw
            : new Blob([raw], { type: 'image/jpeg' });
        pumpDecode();
        return;
      }
      if (typeof evt.data === 'string') {
        try {
          const msg = JSON.parse(evt.data) as Record<string, unknown>;
          if (msg.type === 'pong' && typeof msg.ts === 'number') {
            if (!useWebRtcRef.current) {
              setLatencyMs(Math.max(1, Date.now() - msg.ts));
            }
          } else if (msg.type === 'connected') {
            if (Array.isArray(msg.iceServers) && msg.iceServers.length > 0) {
              iceServersRef.current = msg.iceServers as RTCIceServer[];
            }
            setStatusMsg('握手成功，正在建立高清视频通道...');
            // Fast fallback on weak networks: if WebRTC first frame doesn't arrive within 4.5s, switch to compatible JPEG stream before 15s timeout
            clearWebRtcWatchdog();
            webrtcWatchdogTimer = window.setTimeout(() => {
              webrtcWatchdogTimer = null;
              if (!closed && !gotFirstFrame && !webrtcFallbackRequested) {
                webrtcFallbackRequested = true;
                closeWebRtc();
                setStatusMsg('当前网络波动，已自动切换极速兼容画面流...');
                if (ws.readyState === WebSocket.OPEN) {
                  try {
                    ws.send(JSON.stringify({ type: 'webrtc_fallback', reason: 'mobile_4500ms_timeout' }));
                  } catch {
                    // ignore
                  }
                }
              }
            }, 4500);
          } else if (msg.type === 'webrtc_offer' && typeof msg.sdp === 'string') {
            handleWebRtcOffer(msg.sdp);
          } else if (msg.type === 'webrtc_ice' && msg.candidate) {
            const cand = msg.candidate as RTCIceCandidateInit;
            if (remoteOfferApplied && pcRef.current) {
              pcRef.current.addIceCandidate(cand).catch(() => {});
            } else {
              pendingIce.push(cand);
            }
          } else if (msg.type === 'error') {
            clearFirstFrameTimer();
            setConnState('error');
            setStatusMsg(String(msg.message || '目标主机暂不可达'));
          } else if (msg.type === 'session_end') {
            clearFirstFrameTimer();
            setConnState('ended');
            setStatusMsg(String(msg.reason || '远程会话已结束'));
          }
        } catch {
          // ignore
        }
      }
    };

    ws.onerror = () => {
      clearFirstFrameTimer();
      setConnState((prev) => (prev === 'ended' ? prev : 'error'));
      setStatusMsg('实时通道连接异常，请检查网络或确认目标电脑已启动新版 JubaoDesk');
    };

    ws.onclose = () => {
      clearFirstFrameTimer();
      setConnState((prev) => (prev === 'error' || prev === 'ended' ? prev : 'ended'));
    };

    return () => {
      closed = true;
      mountedRef.current = false;
      latestBlobRef.current = null;
      decodingRef.current = false;
      closeWebRtc();
      window.clearInterval(pingTimer);
      clearWebRtcWatchdog();
      clearFirstFrameTimer();
      try {
        ws.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    };
  }, [remoteId, activeTicket, mode, retrySeq]);

  // Reconnect with fresh sessionTicket if onReconnect callback is provided
  const handleReconnect = useCallback(async () => {
    if (reconnecting) return;
    if (onReconnect) {
      setReconnecting(true);
      setConnState('connecting');
      setStatusMsg('正在重新验证并获取加密通道...');
      try {
        const freshTicket = await onReconnect();
        if (freshTicket) {
          if (freshTicket === activeTicket) {
            setRetrySeq((n) => n + 1);
          } else {
            setActiveTicket(freshTicket);
          }
        } else {
          setConnState('error');
          setStatusMsg('无法刷新连接凭证，请返回列表重新发起连接');
        }
      } catch {
        setConnState('error');
        setStatusMsg('网络异常，请稍后重试');
      } finally {
        setReconnecting(false);
      }
    } else {
      setRetrySeq((n) => n + 1);
    }
  }, [activeTicket, onReconnect, reconnecting]);

  // Clear all gesture timers cleanly (used on touchcancel & unmount)
  const clearAllGestureTimers = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearAllGestureTimers();
    };
  }, [clearAllGestureTimers]);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const mapPointToNormalized = (clientX: number, clientY: number): { x: number; y: number } => {
    const el = (useWebRtcRef.current ? videoRef.current : canvasRef.current) || stageRef.current;
    if (!el) return cursorRef.current;
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    return { x: nx, y: ny };
  };

  // Edge Auto-Pan when zoomed in & moving cursor in touchpad mode
  const maybeEdgeAutoPan = useCallback(
    (pt: { x: number; y: number }) => {
      const cur = transformRef.current;
      if (cur.scale <= 1.05) return;
      const stage = stageRef.current;
      const mediaEl = useWebRtcRef.current ? videoRef.current : canvasRef.current;
      if (!stage || !mediaEl) return;
      const stageRect = stage.getBoundingClientRect();
      const imgRect = mediaEl.getBoundingClientRect();
      const screenX = imgRect.left + pt.x * imgRect.width;
      const screenY = imgRect.top + pt.y * imgRect.height;

      const marginX = stageRect.width * 0.12;
      const marginY = stageRect.height * 0.12;
      let panDx = 0;
      let panDy = 0;

      if (screenX < stageRect.left + marginX) {
        panDx = (stageRect.left + marginX - screenX) * 0.35;
      } else if (screenX > stageRect.right - marginX) {
        panDx = (stageRect.right - marginX - screenX) * 0.35;
      }
      if (screenY < stageRect.top + marginY) {
        panDy = (stageRect.top + marginY - screenY) * 0.35;
      } else if (screenY > stageRect.bottom - marginY) {
        panDy = (stageRect.bottom - marginY - screenY) * 0.35;
      }

      if (panDx !== 0 || panDy !== 0) {
        applyViewport(clampViewport(cur.scale, cur.tx + panDx, cur.ty + panDy));
      }
    },
    [applyViewport, clampViewport]
  );

  // Stage Touch Handlers (Zero-Conflict Gesture State Machine)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    // Tapping blank canvas closes open floating panel cleanly without triggering remote click
    if (panelOpen) {
      setPanelOpen(false);
      setConfirmDisconnect(false);
      return;
    }

    clearLongPress();

    // Two fingers down: pinch-zoom / pan / scroll / two-finger right-click
    if (e.touches.length === 2) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      touchStartRef.current = null;
      lastTouchRef.current = null;
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const initDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const initMid = { x: (t0.clientX + t1.clientX) / 2, y: (t0.clientY + t1.clientY) / 2 };
      twoFingerRef.current = {
        initDist: Math.max(1, initDist),
        initMid,
        initViewport: { ...transformRef.current },
        lastMidY: initMid.y,
        startTime: Date.now(),
        moved: false,
        isPinching: false,
      };
      return;
    }

    if (e.touches.length > 2) return;
    if (mode === 'view') return;

    const t = e.touches[0];
    if (!t) return;
    twoFingerRef.current = null;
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
        touchStartRef.current.moved = true;
        safeHaptic(ImpactStyle.Medium);
        onToast('已触发右键菜单');
      }
    }, 480);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    // Two-finger gesture handling (allowed even in view mode for zoom/pan)
    if (e.touches.length === 2 && twoFingerRef.current) {
      const tf = twoFingerRef.current;
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const mid = { x: (t0.clientX + t1.clientX) / 2, y: (t0.clientY + t1.clientY) / 2 };

      if (!tf.isPinching && Math.abs(dist - tf.initDist) > 8) {
        tf.isPinching = true;
        tf.moved = true;
      }

      if (tf.isPinching) {
        const stage = stageRef.current;
        const stageRect = stage?.getBoundingClientRect();
        const cx = stageRect ? stageRect.left + stageRect.width / 2 : window.innerWidth / 2;
        const cy = stageRect ? stageRect.top + stageRect.height / 2 : window.innerHeight / 2;

        const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, tf.initViewport.scale * (dist / tf.initDist)));
        const ratio = nextScale / tf.initViewport.scale;
        const ox = tf.initMid.x - cx;
        const oy = tf.initMid.y - cy;
        const rawTx = mid.x - cx - (ox - tf.initViewport.tx) * ratio;
        const rawTy = mid.y - cy - (oy - tf.initViewport.ty) * ratio;

        applyViewport(clampViewport(nextScale, rawTx, rawTy));
        return;
      }

      // Parallel two-finger drag
      const dragDist = Math.hypot(mid.x - tf.initMid.x, mid.y - tf.initMid.y);
      if (dragDist > 8) {
        tf.moved = true;
      }

      if (transformRef.current.scale > 1.05) {
        // Pan zoomed viewport
        const rawTx = tf.initViewport.tx + (mid.x - tf.initMid.x);
        const rawTy = tf.initViewport.ty + (mid.y - tf.initMid.y);
        applyViewport(clampViewport(tf.initViewport.scale, rawTx, rawTy));
      } else if (mode !== 'view') {
        // PC mouse wheel scroll when at 1x scale
        const dy = mid.y - tf.lastMidY;
        if (Math.abs(dy) >= 6) {
          tf.lastMidY = mid.y;
          sendCmd({ type: 'wheel', deltaY: Math.round(dy * 4) });
        }
      }
      return;
    }

    if (mode === 'view') return;
    if (twoFingerRef.current) return;

    const t = e.touches[0];
    if (!t) return;

    if (touchStartRef.current) {
      const dist = Math.hypot(t.clientX - touchStartRef.current.x, t.clientY - touchStartRef.current.y);
      if (dist > 14) {
        touchStartRef.current.moved = true;
        clearLongPress();
      }
    }

    let nextPt = cursorRef.current;
    if (touchMode === 'direct') {
      nextPt = mapPointToNormalized(t.clientX, t.clientY);
    } else if (lastTouchRef.current) {
      const rect = (stageRef.current || canvasRef.current)?.getBoundingClientRect();
      const w = Math.max(240, rect?.width || 390);
      const h = Math.max(240, rect?.height || 600);
      const dxPx = t.clientX - lastTouchRef.current.x;
      const dyPx = t.clientY - lastTouchRef.current.y;
      // Slight pointer acceleration curve + inverse zoom damping for precision when zoomed in
      const speed = Math.hypot(dxPx, dyPx);
      const accel = 1 + Math.min(0.85, speed / 28);
      const zoomDamp = Math.max(1, transformRef.current.scale * 0.85);
      const dx = (dxPx * accel) / (w * 0.72 * zoomDamp);
      const dy = (dyPx * accel) / (h * 0.72 * zoomDamp);
      nextPt = {
        x: Math.max(0, Math.min(1, cursorRef.current.x + dx)),
        y: Math.max(0, Math.min(1, cursorRef.current.y + dy)),
      };
      maybeEdgeAutoPan(nextPt);
    }

    lastTouchRef.current = { x: t.clientX, y: t.clientY };
    cursorRef.current = nextPt;
    setCursor(nextPt);

    const now = Date.now();
    if (now - lastMoveSentRef.current >= 16) {
      lastMoveSentRef.current = now;
      sendCmd({ type: 'move', x: nextPt.x, y: nextPt.y });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    clearLongPress();

    // Two-finger release
    if (twoFingerRef.current) {
      if (e.touches.length === 0) {
        const tf = twoFingerRef.current;
        twoFingerRef.current = null;
        if (!tf.moved && Date.now() - tf.startTime < 260 && mode !== 'view') {
          const pt = cursorRef.current;
          sendCmd({ type: 'click', x: pt.x, y: pt.y, button: 'right' });
          safeHaptic(ImpactStyle.Light);
        }
      }
      return;
    }

    if (mode === 'view') {
      touchStartRef.current = null;
      lastTouchRef.current = null;
      return;
    }

    const start = touchStartRef.current;
    touchStartRef.current = null;
    lastTouchRef.current = null;

    if (start && !start.moved && Date.now() - start.time < 460) {
      // Zero-delay left-click (460ms ceiling seamlessly meets 480ms long-press right-click, zero dead zone)
      const pt = { ...cursorRef.current };
      sendCmd({ type: 'click', x: pt.x, y: pt.y, button: 'left' });
    }
  };

  const handleTouchCancel = () => {
    clearAllGestureTimers();
    touchStartRef.current = null;
    lastTouchRef.current = null;
    twoFingerRef.current = null;
  };

  // Actions
  const triggerClick = (button: 'left' | 'right' | 'double') => {
    if (mode === 'view') return onToast('当前为仅查看模式');
    const pt = cursorRef.current;
    sendCmd({ type: 'click', x: pt.x, y: pt.y, button });
    safeHaptic(ImpactStyle.Light);
  };

  const triggerHotkey = (key: string) => {
    if (mode === 'view') return onToast('当前为仅查看模式');
    sendCmd({ type: 'hotkey', key });
    safeHaptic(ImpactStyle.Light);
    onToast(`已发送 ${key}`);
  };

  const triggerWheel = (deltaY: number) => {
    if (mode === 'view') return onToast('当前为仅查看模式');
    sendCmd({ type: 'wheel', deltaY });
    safeHaptic(ImpactStyle.Light);
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'view' || !kbdText) return;
    sendCmd({ type: 'text', text: kbdText });
    setKbdText('');
    onToast('文本已输入至远程主机');
  };

  const cycleZoom = () => {
    const curScale = transformRef.current.scale;
    const nextScale =
      ZOOM_STEPS.find((s) => s > curScale + 0.08) ?? ZOOM_STEPS[0];
    const next = clampViewport(nextScale, nextScale <= 1.02 ? 0 : transformRef.current.tx, nextScale <= 1.02 ? 0 : transformRef.current.ty);
    applyViewport(next);
    safeHaptic(ImpactStyle.Light);
    onToast(nextScale <= 1.02 ? '画面已适应屏幕 (1.0x)' : `已缩放至 ${nextScale.toFixed(1)}x`);
  };

  const toggleOrientation = async () => {
    safeHaptic(ImpactStyle.Light);
    const target: 'landscape' | 'portrait' = isLandscape ? 'portrait' : 'landscape';
    try {
      await ScreenOrientation.lock({ orientation: target });
      setIsLandscape(target === 'landscape');
      return;
    } catch {
      // Fallback to Web Screen Orientation API
      try {
        const ori = screen.orientation as unknown as { lock?: (t: string) => Promise<void> };
        if (ori?.lock) {
          await ori.lock(target);
          setIsLandscape(target === 'landscape');
          return;
        }
      } catch {
        // ignore
      }
      onToast('请关闭手机系统旋转锁定并横置手机');
    }
  };

  const handleSelectQuality = async (q: DisplayQuality) => {
    if (q === quality || switchingQualityRef.current) return;
    safeHaptic(ImpactStyle.Light);
    qualityRef.current = q;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      // Dynamic live bitrate/quality switch without dropping WebRTC or WebSocket stream
      setQuality(q);
      onChangeQuality?.(q);
      try {
        ws.send(JSON.stringify({ type: 'quality_change', quality: q }));
      } catch {
        // ignore
      }
      const label = q === 'auto' ? '自动' : q === 'best' ? '高清' : '流畅';
      onToast(`画质已实时切换为「${label}」`);
      return;
    }
    setQuality(q);
    onChangeQuality?.(q);
    const label = q === 'auto' ? '自动' : q === 'best' ? '高清' : '流畅';
    onToast(`画质已切换为「${label}」`);
  };

  const handleToggleKeyboard = () => {
    if (mode === 'view') {
      onToast('当前为仅查看模式，无法输入');
      return;
    }
    setShowKeyboard((prev) => {
      const next = !prev;
      if (next) {
        setPanelOpen(false);
        window.setTimeout(() => kbdInputRef.current?.focus(), 60);
      }
      return next;
    });
  };

  // Draggable FAB handlers (auto-snap to left/right edge + localStorage persistence)
  const getFabRestCoords = () => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    const x = fabPos.side === 'left' ? FAB_MARGIN : vw - FAB_SIZE - FAB_MARGIN;
    const y = Math.max(48, Math.min(vh - FAB_SIZE - 48, Math.round(vh * fabPos.yRatio - FAB_SIZE / 2)));
    return { x, y };
  };

  const handleFabTouchStart = (e: React.TouchEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    resetFabIdleTimer();
    const t = e.touches[0];
    if (!t) return;
    const rest = getFabRestCoords();
    fabDragRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      origX: rest.x,
      origY: rest.y,
      curX: rest.x,
      curY: rest.y,
      dragging: false,
    };
  };

  const handleFabTouchMove = (e: React.TouchEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const drag = fabDragRef.current;
    const t = e.touches[0];
    if (!drag || !t) return;
    const dx = t.clientX - drag.startX;
    const dy = t.clientY - drag.startY;
    if (!drag.dragging && Math.hypot(dx, dy) > 8) {
      drag.dragging = true;
    }
    if (drag.dragging) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const nextX = Math.max(FAB_MARGIN, Math.min(vw - FAB_SIZE - FAB_MARGIN, drag.origX + dx));
      const nextY = Math.max(36, Math.min(vh - FAB_SIZE - 36, drag.origY + dy));
      drag.curX = nextX;
      drag.curY = nextY;
      setFabDragXY({ x: nextX, y: nextY });
    }
  };

  const handleFabTouchEnd = (e: React.TouchEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    fabTouchHandledAtRef.current = Date.now();
    const drag = fabDragRef.current;
    fabDragRef.current = null;
    if (drag?.dragging) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const centerX = drag.curX + FAB_SIZE / 2;
      const nextSide: 'left' | 'right' = centerX < vw / 2 ? 'left' : 'right';
      const nextYRatio = Math.max(0.12, Math.min(0.88, (drag.curY + FAB_SIZE / 2) / Math.max(1, vh)));
      const snapped: FabPos = { side: nextSide, yRatio: nextYRatio };
      setFabPos(snapped);
      saveFabPos(snapped);
      setFabDragXY(null);
      safeHaptic(ImpactStyle.Light);
    } else {
      setFabDragXY(null);
      setPanelOpen((v) => !v);
      setConfirmDisconnect(false);
      safeHaptic(ImpactStyle.Light);
    }
    resetFabIdleTimer();
  };

  const handleFabTouchCancel = (e: React.TouchEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    fabDragRef.current = null;
    setFabDragXY(null);
    resetFabIdleTimer();
  };

  const fabStyle: React.CSSProperties = fabDragXY
    ? { left: `${fabDragXY.x}px`, top: `${fabDragXY.y}px` }
    : {
        top: `clamp(48px, calc(${(fabPos.yRatio * 100).toFixed(1)}vh - ${FAB_SIZE / 2}px), calc(100vh - ${FAB_SIZE + 48}px))`,
        ...(fabPos.side === 'left'
          ? { left: `calc(env(safe-area-inset-left, 0px) + ${FAB_MARGIN}px)` }
          : { right: `calc(env(safe-area-inset-right, 0px) + ${FAB_MARGIN}px)` }),
      };

  const isZoomed = viewport.scale > 1.02;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black text-white select-none touch-none">
      {/* 100% Fullscreen Interactive Stage */}
      <div
        ref={stageRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        className="relative flex h-full w-full items-center justify-center overflow-hidden bg-black touch-none"
      >
        {(() => {
          const fittedStyle: React.CSSProperties | undefined = frameSize
            ? (() => {
                const vw = stageRef.current?.clientWidth || window.innerWidth;
                const vh = stageRef.current?.clientHeight || window.innerHeight;
                const ratio = Math.min(vw / frameSize.w, vh / frameSize.h);
                return {
                  width: `${Math.round(frameSize.w * ratio)}px`,
                  height: `${Math.round(frameSize.h * ratio)}px`,
                };
              })()
            : undefined;
          return (
            <div
              style={{
                transform: `translate3d(${viewport.tx}px, ${viewport.ty}px, 0) scale(${viewport.scale})`,
                transformOrigin: 'center center',
                visibility: hasFrame ? 'visible' : 'hidden',
              }}
              className="relative flex max-h-full max-w-full items-center justify-center will-change-transform"
            >
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                style={fittedStyle}
                aria-label="远程桌面实时画面"
                className={`pointer-events-none max-h-dvh max-w-screen object-contain ${useWebRtc ? 'block' : 'hidden'}`}
              />
              <canvas
                ref={canvasRef}
                style={fittedStyle}
                aria-label="远程桌面实时画面"
                className={`pointer-events-none ${useWebRtc ? 'hidden' : 'block'}`}
              />
              {hasFrame && mode !== 'view' && (
                <div
                  style={{
                    left: `${cursor.x * 100}%`,
                    top: `${cursor.y * 100}%`,
                    transform: `translate(-50%, -50%) scale(${1 / viewport.scale})`,
                  }}
                  className="pointer-events-none absolute"
                >
                  <div className="h-5 w-5 rounded-full border-2 border-sky-400 bg-sky-400/25 shadow-[0_0_12px_rgba(56,189,248,0.85)]" />
                  <div className="absolute top-1/2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Minimal Top-Left Status Pill (<=24px, pointer-events-none, auto-fades after 4s streaming) */}
      <div
        style={{
          top: 'calc(env(safe-area-inset-top, 0px) + 8px)',
          left: 'calc(env(safe-area-inset-left, 0px) + 10px)',
        }}
        className={`pointer-events-none fixed z-20 flex h-6 items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 text-[10.5px] font-medium backdrop-blur-md transition-opacity duration-500 ${
          pillFaded && !panelOpen ? 'opacity-20' : 'opacity-100'
        }`}
      >
        <span
          className={`h-2 w-2 rounded-full ${
            connState === 'streaming'
              ? 'bg-emerald-400'
              : connState === 'connecting'
              ? 'animate-pulse bg-amber-400'
              : 'bg-rose-500'
          }`}
        />
        {connState === 'streaming' && (
          <span
            className={`rounded px-1 py-0.5 text-[9px] leading-none font-bold tracking-wide ${
              useWebRtc
                ? 'bg-emerald-500/25 text-emerald-300'
                : 'bg-amber-500/25 text-amber-300'
            }`}
          >
            {useWebRtc ? 'HD' : '兼容'}
          </span>
        )}
        <span className="font-mono text-emerald-300">{fps} FPS</span>
        {latencyMs !== null && <span className="font-mono text-sky-300">{latencyMs}ms</span>}
        {isZoomed && (
          <span className="font-mono text-amber-300">{viewport.scale.toFixed(1)}x</span>
        )}
      </div>

      {/* Virtual Scroll Micro-Buttons when Zoomed In (2-finger drag pans when scale > 1.05) */}
      {isZoomed && !panelOpen && !showKeyboard && mode !== 'view' && (
        <div
          style={{
            bottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)',
            ...(fabPos.side === 'left'
              ? { left: 'calc(env(safe-area-inset-left, 0px) + 12px)' }
              : { right: 'calc(env(safe-area-inset-right, 0px) + 12px)' }),
          }}
          className="fixed z-20 flex flex-col gap-1.5 rounded-2xl border border-white/15 bg-slate-950/70 p-1 backdrop-blur-md"
        >
          <button
            type="button"
            aria-label="向上滚动"
            onClick={() => triggerWheel(160)}
            className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white active:bg-blue-600"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="向下滚动"
            onClick={() => triggerWheel(-160)}
            className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white active:bg-blue-600"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Draggable Edge-Snapping FAB (44x44px) - hidden while keyboard or control panel is open */}
      {!showKeyboard && !panelOpen && (
        <button
          type="button"
          aria-label="打开远控菜单"
          style={fabStyle}
          onTouchStart={handleFabTouchStart}
          onTouchMove={handleFabTouchMove}
          onTouchEnd={handleFabTouchEnd}
          onTouchCancel={handleFabTouchCancel}
          onClick={() => {
            // Desktop mouse / accessibility click fallback (ignore synthetic click right after touch)
            if (Date.now() - fabTouchHandledAtRef.current < 450) return;
            setPanelOpen((v) => !v);
            setConfirmDisconnect(false);
            resetFabIdleTimer();
          }}
          className={`fixed z-40 flex h-[44px] w-[44px] items-center justify-center rounded-full border border-white/25 bg-slate-900/80 text-white shadow-[0_6px_24px_rgba(0,0,0,0.6)] backdrop-blur-xl transition-opacity duration-300 active:scale-95 ${
            fabFaded ? 'opacity-40' : 'opacity-100'
          }`}
        >
          <SlidersHorizontal className="h-5 w-5" />
          {isZoomed && (
            <span className="pointer-events-none absolute -top-1.5 -right-1 rounded-full bg-blue-600 px-1.5 py-0.5 font-mono text-[9px] font-bold leading-none text-white shadow">
              {viewport.scale.toFixed(1)}x
            </span>
          )}
        </button>
      )}

      {/* Floating Control Drawer / Compact Bar (only when panelOpen) */}
      {panelOpen && (
        <div
          onTouchStart={(e) => e.stopPropagation()}
          style={{
            paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 10px)',
            paddingLeft: 'calc(env(safe-area-inset-left, 0px) + 12px)',
            paddingRight: 'calc(env(safe-area-inset-right, 0px) + 12px)',
          }}
          className={`fixed inset-x-0 bottom-0 z-30 border-t border-white/15 bg-[#0B1120]/90 pt-2.5 backdrop-blur-xl ${
            isLandscape ? 'mx-auto max-w-3xl rounded-t-2xl border-x' : 'rounded-t-3xl'
          }`}
        >
          {/* Top Info Bar (only visible when panel is expanded) */}
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  connState === 'streaming'
                    ? 'bg-emerald-400'
                    : connState === 'connecting'
                    ? 'animate-pulse bg-amber-400'
                    : 'bg-rose-500'
                }`}
              />
              <span className="truncate text-xs font-semibold text-white">{alias}</span>
              <span className="font-mono text-[10.5px] text-slate-300">{formatDeviceId(remoteId)}</span>
              <span className="font-mono text-[10.5px] text-slate-400">{elapsed}</span>
              <span className="font-mono text-[10.5px] text-emerald-400">{fps} FPS</span>
              {latencyMs !== null && (
                <span className="font-mono text-[10.5px] text-sky-400">{latencyMs}ms</span>
              )}
            </div>

            {/* Quality Switcher + Explicit Panel Close Button */}
            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1 rounded-xl bg-white/5 p-0.5">
                <Sparkles className="ml-1.5 h-3 w-3 text-sky-400" />
                {(
                  [
                    { key: 'auto', label: '自动' },
                    { key: 'best', label: '高清' },
                    { key: 'speed', label: '流畅' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectQuality(item.key)}
                    className={`rounded-lg px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                      quality === item.key
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-label="收起远控菜单"
                onClick={() => {
                  setPanelOpen(false);
                  setConfirmDisconnect(false);
                }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-slate-200 active:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Row 1: Core Action Bar */}
          <div
            className={`no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-2 ${
              isLandscape ? 'justify-between' : ''
            }`}
          >
            <button
              type="button"
              disabled={mode === 'view'}
              onClick={handleToggleKeyboard}
              className={`flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium disabled:opacity-40 ${
                showKeyboard
                  ? 'border-blue-500 bg-blue-600 text-white'
                  : 'border-white/15 bg-white/10 text-white active:bg-blue-600'
              }`}
            >
              <Keyboard className="h-3.5 w-3.5" />
              <span>键盘</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = touchMode === 'touchpad' ? 'direct' : 'touchpad';
                setTouchMode(next);
                safeHaptic(ImpactStyle.Light);
                onToast(next === 'direct' ? '已切换：直接点击模式' : '已切换：触控板指针模式');
              }}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-medium text-sky-300 active:bg-white/20"
            >
              {touchMode === 'touchpad' ? <Touchpad className="h-3.5 w-3.5" /> : <Pointer className="h-3.5 w-3.5" />}
              <span>{touchMode === 'touchpad' ? '触控板' : '直点'}</span>
            </button>

            <button
              type="button"
              onClick={toggleOrientation}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-medium text-white active:bg-white/20"
            >
              <RotateCw className="h-3.5 w-3.5 text-sky-300" />
              <span>{isLandscape ? '切竖屏' : '切横屏'}</span>
            </button>

            <button
              type="button"
              onClick={cycleZoom}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-medium text-white active:bg-white/20"
            >
              <ZoomIn className="h-3.5 w-3.5 text-amber-300" />
              <span>{isZoomed ? `${viewport.scale.toFixed(1)}x` : '放大'}</span>
            </button>

            <button
              type="button"
              disabled={mode === 'view'}
              onClick={() => triggerClick('left')}
              className="flex h-9 shrink-0 items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-2.5 text-xs font-medium text-white active:bg-blue-600 disabled:opacity-40"
            >
              <MousePointerClick className="h-3.5 w-3.5 text-sky-300" />
              <span>左键</span>
            </button>

            <button
              type="button"
              disabled={mode === 'view'}
              onClick={() => triggerClick('right')}
              className="flex h-9 shrink-0 items-center rounded-xl border border-white/15 bg-white/10 px-2.5 text-xs font-medium text-white active:bg-blue-600 disabled:opacity-40"
            >
              右键
            </button>

            {isZoomed && mode !== 'view' && (
              <>
                <button
                  type="button"
                  onClick={() => triggerWheel(160)}
                  className="flex h-9 shrink-0 items-center gap-0.5 rounded-xl border border-white/15 bg-white/10 px-2.5 text-xs font-medium text-white active:bg-blue-600"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                  <span>上滚</span>
                </button>
                <button
                  type="button"
                  onClick={() => triggerWheel(-160)}
                  className="flex h-9 shrink-0 items-center gap-0.5 rounded-xl border border-white/15 bg-white/10 px-2.5 text-xs font-medium text-white active:bg-blue-600"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span>下滚</span>
                </button>
              </>
            )}

            {/* Separated Disconnect Zone with anti-misclick confirmation */}
            <div className="ml-auto flex shrink-0 items-center pl-1.5">
              {confirmDisconnect ? (
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="flex h-9 items-center gap-1 rounded-xl bg-rose-600 px-3 text-xs font-bold text-white shadow active:scale-95"
                >
                  <PhoneOff className="h-3.5 w-3.5" />
                  <span>确认断开</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDisconnect(true);
                    safeHaptic(ImpactStyle.Light);
                  }}
                  className="flex h-9 items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-600/20 px-3 text-xs font-semibold text-rose-300 active:bg-rose-600 active:text-white"
                >
                  <PhoneOff className="h-3.5 w-3.5" />
                  <span>断开</span>
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Horizontally Scrollable PC Hotkeys */}
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pt-0.5">
            {HOTKEYS.map((key) => (
              <button
                key={key}
                type="button"
                disabled={mode === 'view'}
                onClick={() => triggerHotkey(key)}
                className="shrink-0 rounded-lg border border-white/15 bg-white/8 px-2.5 py-1.5 text-[11px] font-medium text-slate-100 active:bg-blue-600 disabled:opacity-40"
              >
                {key}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Floating Keyboard Input Bar (sticks cleanly above soft keyboard via visualViewport) */}
      {showKeyboard && mode !== 'view' && (
        <div
          onTouchStart={(e) => e.stopPropagation()}
          style={{
            bottom: kbdBottomOffset > 0 ? `${kbdBottomOffset}px` : 'env(safe-area-inset-bottom, 0px)',
            paddingLeft: 'calc(env(safe-area-inset-left, 0px) + 10px)',
            paddingRight: 'calc(env(safe-area-inset-right, 0px) + 10px)',
          }}
          className="fixed inset-x-0 z-40 border-t border-white/15 bg-[#0C1324]/95 py-2 backdrop-blur-xl"
        >
          <div className="no-scrollbar mb-1.5 flex items-center gap-1.5 overflow-x-auto">
            {KBD_QUICK_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => triggerHotkey(key)}
                className="shrink-0 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-100 active:bg-blue-600"
              >
                {key}
              </button>
            ))}
          </div>
          <form onSubmit={handleSendText} className="flex items-center gap-2">
            <input
              ref={kbdInputRef}
              autoFocus
              value={kbdText}
              onChange={(e) => setKbdText(e.target.value)}
              placeholder="输入中英文文本，点击发送直达电脑焦点..."
              className="h-10 flex-1 rounded-xl border border-white/20 bg-[#060A14] px-3 text-sm text-white placeholder:text-slate-400 focus:border-sky-400 focus:outline-none"
            />
            <button
              type="submit"
              className="flex h-10 items-center gap-1 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white active:scale-95"
            >
              <Send className="h-3.5 w-3.5" />
              <span>发送</span>
            </button>
            <button
              type="button"
              aria-label="关闭键盘"
              onClick={() => setShowKeyboard(false)}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-slate-200 active:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}

      {/* Independent Connecting / Error / Ended Overlay (never hidden behind last stale frame) */}
      {connState !== 'streaming' && (
        <div
          onTouchStart={(e) => e.stopPropagation()}
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
        >
          <div className="w-full max-w-xs rounded-3xl border border-white/15 bg-[#0E1629]/95 p-6 text-center shadow-2xl">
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
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{statusMsg}</p>
            {(connState === 'error' || connState === 'ended') && (
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  disabled={reconnecting}
                  onClick={handleReconnect}
                  className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 text-xs font-semibold text-white active:scale-95 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${reconnecting ? 'animate-spin' : ''}`} />
                  <span>{reconnecting ? '重连中...' : '重新连接'}</span>
                </button>
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="h-10 flex-1 rounded-xl border border-white/20 bg-white/5 text-xs font-semibold text-slate-200 active:bg-white/15"
                >
                  返回列表
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
