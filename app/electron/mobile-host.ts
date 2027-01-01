import tls from 'node:tls';
import net from 'node:net';
import crypto from 'node:crypto';
import os from 'node:os';
import { clipboard, desktopCapturer, screen } from 'electron';
import { nativeMoveCursor, nativeMouseClick, nativeMouseWheel, nativeSendKeyCombo } from './win32-native';

function logHost(_msg: string): void {
  // no-op in production to guarantee zero sync disk I/O blocking main thread
}

export interface MobileHostCallbacks {
  getDeviceId: () => Promise<string>;
  getHostSecret: () => string;
  getBackendApi: () => string;
  getAppVersion: () => string;
  onSessionStart: (info: { clientName: string; mode: 'desktop' | 'file' | 'view' }) => void;
  onSessionEnd: () => void;
  onWebRtcStart?: (info: {
    sourceId: string;
    quality: 'auto' | 'best' | 'speed';
    iceServers: unknown[];
    maxWidth: number;
    maxHeight: number;
  }) => void;
  onWebRtcSignal?: (msg: Record<string, unknown>) => void;
  onWebRtcQuality?: (quality: 'auto' | 'best' | 'speed') => void;
  onWebRtcStop?: () => void;
}

function encodeClientFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  const mask = crypto.randomBytes(4);
  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | len;
    mask.copy(header, 2);
  } else if (len < 65536) {
    header = Buffer.alloc(8);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
    mask.copy(header, 4);
  } else {
    header = Buffer.alloc(14);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
    mask.copy(header, 10);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ mask[i & 3];
  }
  return Buffer.concat([header, masked]);
}

function getPrimaryPhysicalScreenSize(): { w: number; h: number } {
  const disp = screen.getPrimaryDisplay();
  const scale = disp.scaleFactor || 1;
  return {
    w: Math.max(1, Math.round(disp.size.width * scale)),
    h: Math.max(1, Math.round(disp.size.height * scale)),
  };
}

const HOTKEY_MAP: Record<string, number[]> = {
  Esc: [0x1b],
  Win: [0x5b],
  Enter: [0x0d],
  Backspace: [0x08],
  Tab: [0x09],
  Space: [0x20],
  Up: [0x26],
  Down: [0x28],
  Left: [0x25],
  Right: [0x27],
  'Ctrl+C': [0x11, 0x43],
  'Ctrl+V': [0x11, 0x56],
  'Ctrl+A': [0x11, 0x41],
  'Ctrl+Z': [0x11, 0x5a],
  'Ctrl+S': [0x11, 0x53],
  'Alt+Tab': [0x12, 0x09],
  'Alt+F4': [0x12, 0x73],
  'Win+D': [0x5b, 0x44],
  'Ctrl+Shift+Esc': [0x11, 0x10, 0x1b],
  'Ctrl+Alt+Del': [0x11, 0x10, 0x1b],
};

const MAX_FRAME_BYTES = 2 * 1024 * 1024;
const MAX_HEADER_BYTES = 16 * 1024;
const LIVENESS_TIMEOUT_MS = 75_000;
const INPUT_EVENT_TYPES = new Set(['move', 'click', 'mousedown', 'mouseup', 'wheel', 'hotkey', 'text']);

export class MobileRemoteHost {
  private cb: MobileHostCallbacks;
  private socket: tls.TLSSocket | net.Socket | null = null;
  private connected = false;
  private stopped = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private livenessTimer: NodeJS.Timeout | null = null;
  private lastActivityAt = 0;
  private reconnectDelayMs = 2000;
  private rxBuf: Buffer = Buffer.alloc(0);
  private streaming = false;
  private streamMode: 'desktop' | 'file' | 'view' = 'desktop';
  private streamQuality: 'auto' | 'best' | 'speed' = 'auto';
  private captureReady = false;
  private wgcTimer: NodeJS.Timeout | null = null;
  private wgcBusy = false;
  private wgcGeneration = 0;
  private wgcFirstLogged = false;
  private wgcFailCount = 0;
  private frameWatchdogTimer: NodeJS.Timeout | null = null;
  private lastFrameSentAt = 0;
  private captureRestartCount = 0;
  private inFlightFrames = 0;
  private clientSupportsAck = false;
  private lastAckAt = 0;
  private lastFrameSig = '';
  private lastUniqueFrameAt = 0;
  private webrtcActive = false;
  private webrtcFallbackTimer: NodeJS.Timeout | null = null;
  private jpegStarted = false;

  constructor(cb: MobileHostCallbacks) {
    this.cb = cb;
  }

  start(): void {
    this.stopped = false;
    this.connectSoon(200);
  }

  reconnectNow(): void {
    if (this.stopped) return;
    this.reconnectDelayMs = 2000;
    const wasStreaming = this.streaming;
    this.stopStreaming(wasStreaming);
    this.closeSocket();
    this.connectSoon(150);
  }

  stop(): void {
    this.stopped = true;
    this.stopStreaming(false);
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closeSocket();
  }

  disconnectActiveSession(): void {
    if (this.streaming) {
      this.sendJson({ type: 'session_end', reason: '电脑端已主动断开连接' });
      this.stopStreaming(true);
    }
  }

  sendWebRtcSignal(payload: Record<string, unknown>): void {
    if (!this.streaming) return;
    this.sendJson(payload);
  }

  notifyWebRtcState(state: string): void {
    if (!this.streaming) return;
    if (state === 'connected') {
      this.webrtcActive = true;
      if (this.webrtcFallbackTimer) {
        clearTimeout(this.webrtcFallbackTimer);
        this.webrtcFallbackTimer = null;
      }
      // Stop any fallback JPEG capturer once WebRTC H.264 stream is live
      this.stopJpegCapture();
      this.sendJson({ type: 'webrtc_ready' });
    } else if (state === 'failed') {
      this.webrtcActive = false;
      this.cb.onWebRtcStop?.();
      this.activateJpegFallback();
    }
  }

  handleRemoteInput(msg: Record<string, unknown>): void {
    const type = String(msg?.type || '');
    if (!INPUT_EVENT_TYPES.has(type)) return;
    this.handleMessage(msg);
  }

  private connectSoon(delayMs: number): void {
    if (this.stopped) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect().catch(() => this.scheduleReconnect());
    }, delayMs);
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    const wait = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(30_000, Math.floor(this.reconnectDelayMs * 1.5));
    this.connectSoon(wait);
  }

  private closeSocket(): void {
    this.connected = false;
    if (this.livenessTimer) {
      clearInterval(this.livenessTimer);
      this.livenessTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {
        // ignore
      }
      this.socket = null;
    }
    this.rxBuf = Buffer.alloc(0);
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    const deviceId = (await this.cb.getDeviceId()).replace(/\D/g, '');
    const hostSecret = this.cb.getHostSecret();
    if (deviceId.length < 6 || !hostSecret) {
      this.connectSoon(5000);
      return;
    }

    this.closeSocket();

    const apiUrl = new URL(this.cb.getBackendApi());
    const isTls = apiUrl.protocol === 'https:';
    const host = apiUrl.hostname;
    const port = apiUrl.port ? Number(apiUrl.port) : isTls ? 443 : 80;
    const path = `/ws/mobile?role=host&deviceId=${encodeURIComponent(deviceId)}&hostSecret=${encodeURIComponent(hostSecret)}`;
    const wsKey = crypto.randomBytes(16).toString('base64');
    const ua = `JubaoDesk-Desktop/${this.cb.getAppVersion()}`;

    const sock = isTls
      ? tls.connect({ host, port, servername: host, rejectUnauthorized: true })
      : net.connect({ host, port });

    this.socket = sock;
    sock.setNoDelay(true);
    sock.setKeepAlive(true, 30_000);

    let handshakeDone = false;
    let headerBuf = Buffer.alloc(0);

    const sendUpgrade = () => {
      const req =
        `GET ${path} HTTP/1.1\r\n` +
        `Host: ${apiUrl.host}\r\n` +
        `User-Agent: ${ua}\r\n` +
        `Upgrade: websocket\r\n` +
        `Connection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${wsKey}\r\n` +
        `Sec-WebSocket-Version: 13\r\n\r\n`;
      sock.write(req);
    };

    if (isTls) sock.on('secureConnect', sendUpgrade);
    else sock.on('connect', sendUpgrade);

    sock.on('data', (chunk: Buffer) => {
      this.lastActivityAt = Date.now();
      if (!handshakeDone) {
        headerBuf = Buffer.concat([headerBuf, chunk]);
        if (headerBuf.length > MAX_HEADER_BYTES) {
          this.closeSocket();
          this.scheduleReconnect();
          return;
        }
        const idx = headerBuf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const headStr = headerBuf.subarray(0, idx).toString('utf8');
        if (!headStr.startsWith('HTTP/1.1 101')) {
          this.closeSocket();
          this.scheduleReconnect();
          return;
        }
        handshakeDone = true;
        this.connected = true;
        this.lastActivityAt = Date.now();
        this.reconnectDelayMs = 2000;
        if (this.livenessTimer) clearInterval(this.livenessTimer);
        this.livenessTimer = setInterval(() => {
          if (!this.connected || !this.socket || this.socket.destroyed) return;
          const idleMs = Date.now() - this.lastActivityAt;
          if (idleMs > LIVENESS_TIMEOUT_MS) {
            this.closeSocket();
            this.scheduleReconnect();
            return;
          }
          if (idleMs > 30_000) {
            try {
              this.socket.write(encodeClientFrame(0x9, Buffer.alloc(0)));
            } catch {
              this.closeSocket();
              this.scheduleReconnect();
            }
          }
        }, 20_000);
        if (this.livenessTimer.unref) this.livenessTimer.unref();
        const rest = headerBuf.subarray(idx + 4);
        headerBuf = Buffer.alloc(0);
        if (rest.length > 0) this.onWsData(rest);
        return;
      }
      this.onWsData(chunk);
    });

    sock.on('close', () => {
      const wasStreaming = this.streaming;
      this.stopStreaming(wasStreaming);
      this.closeSocket();
      this.scheduleReconnect();
    });

    sock.on('error', () => {
      // handled by close
    });
  }

  private sendJson(obj: Record<string, unknown>): void {
    if (!this.connected || !this.socket || this.socket.destroyed) return;
    try {
      this.socket.write(encodeClientFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8')));
    } catch {
      this.closeSocket();
    }
  }

  private canSendNextFrame(): boolean {
    if (!this.connected || !this.socket || this.socket.destroyed) return false;
    if (this.socket.writableLength > 96 * 1024) return false;
    if (this.clientSupportsAck) {
      // Allow up to 2 frames in flight; auto-release if ACK delayed >1200ms (packet loss / stall guard)
      if (this.inFlightFrames >= 2) {
        if (Date.now() - this.lastAckAt > 1200 && Date.now() - this.lastFrameSentAt > 1200) {
          this.inFlightFrames = 0;
        } else {
          return false;
        }
      }
    }
    return true;
  }

  private computeFrameSig(buf: Buffer): string {
    const n = buf.length;
    if (n < 64) return `${n}`;
    const q1 = buf.readUInt32BE(n >> 2);
    const q2 = buf.readUInt32BE(n >> 1);
    const q3 = buf.readUInt32BE((n * 3) >> 2);
    const tail = buf.readUInt32BE(n - 16);
    return `${n}:${q1}:${q2}:${q3}:${tail}`;
  }

  private sendBinary(buf: Buffer): void {
    if (!this.canSendNextFrame()) return;
    const now = Date.now();
    const sig = this.computeFrameSig(buf);
    // Skip duplicate static frames to keep pipe empty; send periodic keepalive frame every 2.5s
    if (sig === this.lastFrameSig && now - this.lastUniqueFrameAt < 2500) {
      this.lastFrameSentAt = now;
      return;
    }
    this.lastFrameSig = sig;
    this.lastUniqueFrameAt = now;
    try {
      this.socket!.write(encodeClientFrame(0x2, buf));
      this.lastFrameSentAt = now;
      if (this.clientSupportsAck) {
        this.inFlightFrames += 1;
      }
    } catch {
      this.closeSocket();
    }
  }

  private onWsData(chunk: Buffer): void {
    this.rxBuf = this.rxBuf.length === 0 ? chunk : Buffer.concat([this.rxBuf, chunk]);
    while (this.rxBuf.length >= 2) {
      const b0 = this.rxBuf[0];
      const b1 = this.rxBuf[1];
      const opcode = b0 & 0x0f;
      const masked = Boolean(b1 & 0x80);
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.rxBuf.length < 4) return;
        payloadLen = this.rxBuf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.rxBuf.length < 10) return;
        const bigLen = this.rxBuf.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_FRAME_BYTES)) {
          this.closeSocket();
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_FRAME_BYTES) {
        this.closeSocket();
        return;
      }

      const maskLen = masked ? 4 : 0;
      const totalLen = offset + maskLen + payloadLen;
      if (this.rxBuf.length < totalLen) return;

      const payload = Buffer.from(this.rxBuf.subarray(offset + maskLen, totalLen));
      this.rxBuf = this.rxBuf.subarray(totalLen);

      if (opcode === 0x9) {
        if (this.socket && !this.socket.destroyed) {
          this.socket.write(encodeClientFrame(0xa, payload));
        }
        continue;
      }
      if (opcode === 0x8) {
        this.closeSocket();
        return;
      }
      if (opcode === 0x1) {
        try {
          const msg = JSON.parse(payload.toString('utf8')) as Record<string, unknown>;
          this.handleMessage(msg);
        } catch {
          // ignore malformed
        }
      }
    }
  }

  private handleMessage(msg: Record<string, unknown>): void {
    const type = String(msg.type || '');
    if (type === 'session_start') {
      const mode = msg.mode === 'file' || msg.mode === 'view' ? msg.mode : 'desktop';
      const quality = msg.quality === 'best' || msg.quality === 'speed' ? msg.quality : 'auto';
      const clientName = String(msg.clientName || '移动端设备');
      const iceServers = Array.isArray(msg.iceServers) ? msg.iceServers : [];
      this.streamMode = mode;
      this.streamQuality = quality;
      this.startStreaming(clientName, mode, iceServers);
      return;
    }
    if (type === 'session_end') {
      this.stopStreaming(true);
      return;
    }
    if (type === 'webrtc_answer' || type === 'webrtc_ice') {
      this.cb.onWebRtcSignal?.(msg);
      return;
    }
    if (type === 'quality_change') {
      const q = msg.quality === 'best' || msg.quality === 'speed' ? msg.quality : 'auto';
      this.streamQuality = q;
      this.cb.onWebRtcQuality?.(q);
      return;
    }
    if (type === 'webrtc_fallback') {
      this.webrtcActive = false;
      this.cb.onWebRtcStop?.();
      this.activateJpegFallback();
      return;
    }
    if (type === 'ping') {
      this.sendJson({ type: 'pong', ts: msg.ts });
      return;
    }
    if (type === 'frame_ack') {
      this.clientSupportsAck = true;
      this.lastAckAt = Date.now();
      this.inFlightFrames = Math.max(0, this.inFlightFrames - 1);
      // Immediately trigger next frame when pipe opens up (JPEG fallback mode only)
      if (this.streaming && this.jpegStarted && !this.webrtcActive && !this.captureReady && !this.wgcBusy) {
        this.scheduleWgcFrame(10);
      }
      return;
    }

    if (!this.streaming || this.streamMode === 'view') return;
    if (process.platform !== 'win32') return;

    if (type === 'move') {
      const { w, h } = getPrimaryPhysicalScreenSize();
      nativeMoveCursor(clamp01(Number(msg.x)) * w, clamp01(Number(msg.y)) * h);
    } else if (type === 'click') {
      const { w, h } = getPrimaryPhysicalScreenSize();
      nativeMoveCursor(clamp01(Number(msg.x)) * w, clamp01(Number(msg.y)) * h);
      if (msg.button === 'right') nativeMouseClick('right', 'click');
      else if (msg.button === 'double') nativeMouseClick('left', 'double');
      else nativeMouseClick('left', 'click');
    } else if (type === 'mousedown') {
      const { w, h } = getPrimaryPhysicalScreenSize();
      nativeMoveCursor(clamp01(Number(msg.x)) * w, clamp01(Number(msg.y)) * h);
      nativeMouseClick('left', 'down');
    } else if (type === 'mouseup') {
      const { w, h } = getPrimaryPhysicalScreenSize();
      nativeMoveCursor(clamp01(Number(msg.x)) * w, clamp01(Number(msg.y)) * h);
      nativeMouseClick('left', 'up');
    } else if (type === 'wheel') {
      const delta = Math.max(-600, Math.min(600, Math.round(Number(msg.deltaY) || 0)));
      if (delta !== 0) nativeMouseWheel(delta);
    } else if (type === 'hotkey') {
      const key = String(msg.key || '');
      const vks = HOTKEY_MAP[key];
      if (vks && vks.length > 0) {
        nativeSendKeyCombo(vks);
      }
    } else if (type === 'text') {
      const text = String(msg.text || '');
      if (text) {
        try {
          clipboard.writeText(text);
          nativeSendKeyCombo([0x11, 0x56]);
        } catch {
          // ignore
        }
      }
    }
  }

  private startStreaming(
    clientName: string,
    mode: 'desktop' | 'file' | 'view',
    iceServers: unknown[] = []
  ): void {
    this.streaming = true;
    this.wgcGeneration += 1;
    this.wgcBusy = false;
    this.wgcFirstLogged = false;
    this.wgcFailCount = 0;
    this.captureReady = false;
    this.captureRestartCount = 0;
    this.inFlightFrames = 0;
    this.clientSupportsAck = false;
    this.lastAckAt = Date.now();
    this.lastFrameSig = '';
    this.lastUniqueFrameAt = 0;
    this.lastFrameSentAt = Date.now();
    this.webrtcActive = false;
    this.jpegStarted = false;
    if (this.webrtcFallbackTimer) {
      clearTimeout(this.webrtcFallbackTimer);
      this.webrtcFallbackTimer = null;
    }
    this.cb.onSessionStart({ clientName, mode });

    const disp = screen.getPrimaryDisplay();
    const realW = Math.round(disp.size.width * (disp.scaleFactor || 1));
    const realH = Math.round(disp.size.height * (disp.scaleFactor || 1));
    this.sendJson({
      type: 'meta',
      width: realW,
      height: realH,
      hostname: os.hostname(),
      mode,
    });

    if (this.cb.onWebRtcStart) {
      logHost(`startStreaming WebRTC H.264 primary real=${realW}x${realH} quality=${this.streamQuality}`);
      const gen = this.wgcGeneration;
      desktopCapturer
        .getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 }, fetchWindowIcons: false })
        .then((sources) => {
          if (!this.streaming || gen !== this.wgcGeneration) return;
          const primary = sources[0];
          if (!primary) {
            this.activateJpegFallback();
            return;
          }
          this.cb.onWebRtcStart?.({
            sourceId: primary.id,
            quality: this.streamQuality,
            iceServers,
            maxWidth: realW,
            maxHeight: realH,
          });
          // Fallback to Frame-ACK JPEG if WebRTC ICE cannot establish within 4.5s (beats mobile timeout on weak networks)
          this.webrtcFallbackTimer = setTimeout(() => {
            this.webrtcFallbackTimer = null;
            if (this.streaming && gen === this.wgcGeneration && !this.webrtcActive) {
              this.cb.onWebRtcStop?.();
              this.activateJpegFallback();
            }
          }, 4500);
        })
        .catch(() => {
          if (this.streaming && gen === this.wgcGeneration) this.activateJpegFallback();
        });
      return;
    }

    this.activateJpegFallback();
  }

  private activateJpegFallback(): void {
    if (!this.streaming || this.webrtcActive || this.jpegStarted) return;
    this.jpegStarted = true;
    this.lastFrameSentAt = Date.now();
    this.scheduleWgcFrame(10);
    this.startFrameWatchdog();
  }

  private stopJpegCapture(): void {
    this.jpegStarted = false;
    this.wgcGeneration += 1;
    this.wgcBusy = false;
    if (this.frameWatchdogTimer) {
      clearInterval(this.frameWatchdogTimer);
      this.frameWatchdogTimer = null;
    }
    if (this.wgcTimer) {
      clearTimeout(this.wgcTimer);
      this.wgcTimer = null;
    }
    this.captureReady = false;
  }

  private startFrameWatchdog(): void {
    if (this.frameWatchdogTimer) {
      clearInterval(this.frameWatchdogTimer);
      this.frameWatchdogTimer = null;
    }
    this.frameWatchdogTimer = setInterval(() => {
      if (!this.streaming || !this.connected) return;
      const stallMs = Date.now() - this.lastFrameSentAt;
      if (stallMs <= 3500) return;
      this.lastFrameSentAt = Date.now();
      this.captureRestartCount += 1;
      logHost(`frame stall detected (${stallMs}ms), recovering capturer (attempt=${this.captureRestartCount})`);
      this.wgcGeneration += 1;
      this.wgcBusy = false;
      this.scheduleWgcFrame(20);
    }, 2000);
    if (this.frameWatchdogTimer.unref) this.frameWatchdogTimer.unref();
  }

  private scheduleWgcFrame(delayMs: number): void {
    if (!this.streaming || this.captureReady) return;
    if (this.wgcTimer) clearTimeout(this.wgcTimer);
    this.wgcTimer = setTimeout(() => {
      this.captureWgcFrame().finally(() => {
        if (this.streaming && !this.captureReady) {
          const interval = this.streamQuality === 'best' ? 120 : this.streamQuality === 'speed' ? 85 : 100;
          this.scheduleWgcFrame(interval);
        }
      });
    }, delayMs);
  }

  private async captureWgcFrame(): Promise<void> {
    if (!this.streaming || !this.connected || this.captureReady || this.wgcBusy) return;
    if (!this.canSendNextFrame()) return;
    this.wgcBusy = true;
    const gen = this.wgcGeneration;
    let timeoutHandle: NodeJS.Timeout | null = null;
    try {
      const disp = screen.getPrimaryDisplay();
      const aspect = disp.size.width / Math.max(1, disp.size.height);
      const targetW = this.streamQuality === 'best' ? 1280 : this.streamQuality === 'speed' ? 720 : 960;
      const targetH = Math.max(270, Math.round(targetW / aspect));
      const jpegQ = this.streamQuality === 'best' ? 62 : this.streamQuality === 'speed' ? 38 : 48;

      const sources = await Promise.race([
        desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: targetW, height: targetH },
          fetchWindowIcons: false,
        }),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => reject(new Error('WGC_TIMEOUT')), 2000);
        }),
      ]);
      if (gen !== this.wgcGeneration || !this.streaming || this.captureReady) return;
      if (!sources || sources.length === 0) {
        this.wgcFailCount += 1;
        logHost(`WGC returned empty sources (count=${this.wgcFailCount})`);
      } else {
        const jpg = sources[0].thumbnail.toJPEG(jpegQ);
        if (jpg && jpg.length > 0) {
          this.wgcFailCount = 0;
          if (!this.wgcFirstLogged) {
            this.wgcFirstLogged = true;
            logHost(`WGC first JPEG frame bytes=${jpg.length} size=${sources[0].thumbnail.getSize().width}x${sources[0].thumbnail.getSize().height}`);
          }
          this.sendBinary(jpg);
        } else {
          this.wgcFailCount += 1;
          logHost(`WGC empty thumbnail JPEG (count=${this.wgcFailCount})`);
        }
      }
      if (this.wgcFailCount >= 5 && this.streaming) {
        this.sendJson({
          type: 'error',
          code: 'SCREEN_UNAVAILABLE',
          message: '目标电脑当前处于锁屏或屏幕休眠状态，暂无法采集画面，请解锁电脑桌面后重试',
        });
        this.stopStreaming(true);
      }
    } catch (err) {
      this.wgcFailCount += 1;
      logHost(`WGC error (${this.wgcFailCount}): ${String(err)}`);
      if (this.wgcFailCount >= 5 && this.streaming) {
        this.sendJson({
          type: 'error',
          code: 'SCREEN_UNAVAILABLE',
          message: '目标电脑当前处于锁屏或屏幕休眠状态，暂无法采集画面，请解锁电脑桌面后重试',
        });
        this.stopStreaming(true);
      }
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      if (gen === this.wgcGeneration) {
        this.wgcBusy = false;
      }
    }
  }

  private stopStreaming(notify: boolean): void {
    this.streaming = false;
    this.webrtcActive = false;
    if (this.webrtcFallbackTimer) {
      clearTimeout(this.webrtcFallbackTimer);
      this.webrtcFallbackTimer = null;
    }
    this.cb.onWebRtcStop?.();
    this.stopJpegCapture();
    if (notify) {
      this.cb.onSessionEnd();
    }
  }
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0, Math.min(1, n));
}
