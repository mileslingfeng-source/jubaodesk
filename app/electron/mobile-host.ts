import tls from 'node:tls';
import net from 'node:net';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { clipboard, desktopCapturer, screen } from 'electron';

export interface MobileHostCallbacks {
  getDeviceId: () => Promise<string>;
  getHostSecret: () => string;
  getBackendApi: () => string;
  getAppVersion: () => string;
  onSessionStart: (info: { clientName: string; mode: 'desktop' | 'file' | 'view' }) => void;
  onSessionEnd: () => void;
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

const PS_INPUT_INIT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class JbInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@
[JbInput]::SetProcessDPIAware() | Out-Null
$sw = [JbInput]::GetSystemMetrics(0)
$sh = [JbInput]::GetSystemMetrics(1)
if ($sw -le 0) { $sw = 1920 }
if ($sh -le 0) { $sh = 1080 }
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $parts = $line.Split('|')
    $cmd = $parts[0]
    if ($cmd -eq 'MOVE') {
      $x = [int]([double]$parts[1] * $sw)
      $y = [int]([double]$parts[2] * $sh)
      [JbInput]::SetCursorPos($x, $y) | Out-Null
    } elseif ($cmd -eq 'CLICK') {
      $x = [int]([double]$parts[1] * $sw)
      $y = [int]([double]$parts[2] * $sh)
      $btn = $parts[3]
      [JbInput]::SetCursorPos($x, $y) | Out-Null
      if ($btn -eq 'right') {
        [JbInput]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero)
        [JbInput]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)
      } elseif ($btn -eq 'double') {
        [JbInput]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
        [JbInput]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 40
        [JbInput]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
        [JbInput]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
      } else {
        [JbInput]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
        [JbInput]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
      }
    } elseif ($cmd -eq 'DOWN') {
      $x = [int]([double]$parts[1] * $sw)
      $y = [int]([double]$parts[2] * $sh)
      [JbInput]::SetCursorPos($x, $y) | Out-Null
      [JbInput]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
    } elseif ($cmd -eq 'UP') {
      $x = [int]([double]$parts[1] * $sw)
      $y = [int]([double]$parts[2] * $sh)
      [JbInput]::SetCursorPos($x, $y) | Out-Null
      [JbInput]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
    } elseif ($cmd -eq 'WHEEL') {
      $delta = [int]$parts[1]
      [JbInput]::mouse_event(0x0800, 0, 0, $delta, [UIntPtr]::Zero)
    } elseif ($cmd -eq 'KEYS') {
      $vks = $parts[1].Split(',') | ForEach-Object { [byte]$_ }
      foreach ($vk in $vks) { [JbInput]::keybd_event($vk, 0, 0, [UIntPtr]::Zero) }
      Start-Sleep -Milliseconds 20
      for ($i = $vks.Length - 1; $i -ge 0; $i--) {
        [JbInput]::keybd_event($vks[$i], 0, 2, [UIntPtr]::Zero)
      }
    }
  } catch {}
}
`;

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
  'Ctrl+Alt+Del': [0x11, 0x10, 0x1b], // opens Task Manager safely without SAS elevation block
};

export class MobileRemoteHost {
  private cb: MobileHostCallbacks;
  private socket: tls.TLSSocket | net.Socket | null = null;
  private connected = false;
  private stopped = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectDelayMs = 2000;
  private rxBuf = Buffer.alloc(0);
  private streaming = false;
  private streamMode: 'desktop' | 'file' | 'view' = 'desktop';
  private streamQuality: 'auto' | 'best' | 'speed' = 'auto';
  private streamLoopTimer: NodeJS.Timeout | null = null;
  private captureBusy = false;
  private inputProc: ChildProcessWithoutNullStreams | null = null;

  constructor(cb: MobileHostCallbacks) {
    this.cb = cb;
  }

  start(): void {
    this.stopped = false;
    this.connectSoon(200);
  }

  stop(): void {
    this.stopped = true;
    this.stopStreaming(false);
    this.killInputHelper();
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

    let handshakeDone = false;
    let headerBuf = Buffer.alloc(0);

    sock.on('connect', () => {
      const req =
        `GET ${path} HTTP/1.1\r\n` +
        `Host: ${apiUrl.host}\r\n` +
        `User-Agent: ${ua}\r\n` +
        `Upgrade: websocket\r\n` +
        `Connection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${wsKey}\r\n` +
        `Sec-WebSocket-Version: 13\r\n\r\n`;
      sock.write(req);
    });

    sock.on('data', (chunk: Buffer) => {
      if (!handshakeDone) {
        headerBuf = Buffer.concat([headerBuf, chunk]);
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
        this.reconnectDelayMs = 2000;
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

  private sendBinary(buf: Buffer): void {
    if (!this.connected || !this.socket || this.socket.destroyed) return;
    if (this.socket.writableLength > 512 * 1024) return;
    try {
      this.socket.write(encodeClientFrame(0x2, buf));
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
        payloadLen = Number(this.rxBuf.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      const totalLen = offset + maskLen + payloadLen;
      if (this.rxBuf.length < totalLen) return;

      const payload = Buffer.from(this.rxBuf.subarray(offset + maskLen, totalLen));
      this.rxBuf = this.rxBuf.subarray(totalLen);

      if (opcode === 0x9) {
        // Ping -> Pong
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
      this.streamMode = mode;
      this.streamQuality = quality;
      this.startStreaming(clientName, mode);
      return;
    }
    if (type === 'session_end') {
      this.stopStreaming(true);
      return;
    }
    if (type === 'quality') {
      const q = msg.quality;
      if (q === 'auto' || q === 'best' || q === 'speed') {
        this.streamQuality = q;
      }
      return;
    }
    if (type === 'ping') {
      this.sendJson({ type: 'pong', ts: msg.ts });
      return;
    }

    // Input control commands (disabled in view-only mode)
    if (!this.streaming || this.streamMode === 'view') return;
    if (process.platform !== 'win32') return;

    if (type === 'move') {
      const x = clamp01(Number(msg.x));
      const y = clamp01(Number(msg.y));
      this.sendInputCommand(`MOVE|${x.toFixed(4)}|${y.toFixed(4)}`);
    } else if (type === 'click') {
      const x = clamp01(Number(msg.x));
      const y = clamp01(Number(msg.y));
      const btn = msg.button === 'right' || msg.button === 'double' ? msg.button : 'left';
      this.sendInputCommand(`CLICK|${x.toFixed(4)}|${y.toFixed(4)}|${btn}`);
    } else if (type === 'mousedown') {
      const x = clamp01(Number(msg.x));
      const y = clamp01(Number(msg.y));
      this.sendInputCommand(`DOWN|${x.toFixed(4)}|${y.toFixed(4)}`);
    } else if (type === 'mouseup') {
      const x = clamp01(Number(msg.x));
      const y = clamp01(Number(msg.y));
      this.sendInputCommand(`UP|${x.toFixed(4)}|${y.toFixed(4)}`);
    } else if (type === 'wheel') {
      const delta = Math.max(-600, Math.min(600, Math.round(Number(msg.deltaY) || 0)));
      if (delta !== 0) this.sendInputCommand(`WHEEL|${delta}`);
    } else if (type === 'hotkey') {
      const key = String(msg.key || '');
      const vks = HOTKEY_MAP[key];
      if (vks && vks.length > 0) {
        this.sendInputCommand(`KEYS|${vks.join(',')}`);
      }
    } else if (type === 'text') {
      const text = String(msg.text || '');
      if (text) {
        try {
          clipboard.writeText(text);
          this.sendInputCommand('KEYS|17,86'); // Ctrl+V
        } catch {
          // ignore
        }
      }
    }
  }

  private ensureInputHelper(): void {
    if (this.inputProc && !this.inputProc.killed) return;
    try {
      const proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', '-'],
        { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] }
      );
      proc.on('exit', () => {
        if (this.inputProc === proc) this.inputProc = null;
      });
      proc.stdin.write(PS_INPUT_INIT + '\n');
      this.inputProc = proc;
    } catch {
      this.inputProc = null;
    }
  }

  private sendInputCommand(line: string): void {
    this.ensureInputHelper();
    try {
      this.inputProc?.stdin.write(line + '\n');
    } catch {
      this.killInputHelper();
    }
  }

  private killInputHelper(): void {
    if (this.inputProc) {
      try {
        this.inputProc.kill();
      } catch {
        // ignore
      }
      this.inputProc = null;
    }
  }

  private startStreaming(clientName: string, mode: 'desktop' | 'file' | 'view'): void {
    this.streaming = true;
    if (mode !== 'view' && process.platform === 'win32') {
      this.ensureInputHelper();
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

    if (this.streamLoopTimer) clearTimeout(this.streamLoopTimer);
    this.scheduleNextFrame(10);
  }

  private stopStreaming(notify: boolean): void {
    this.streaming = false;
    if (this.streamLoopTimer) {
      clearTimeout(this.streamLoopTimer);
      this.streamLoopTimer = null;
    }
    if (notify) {
      this.cb.onSessionEnd();
    }
  }

  private scheduleNextFrame(delayMs: number): void {
    if (!this.streaming) return;
    this.streamLoopTimer = setTimeout(() => {
      this.captureAndSendFrame().finally(() => {
        if (this.streaming) {
          const interval = this.streamQuality === 'best' ? 95 : this.streamQuality === 'speed' ? 85 : 80;
          this.scheduleNextFrame(interval);
        }
      });
    }, delayMs);
  }

  private async captureAndSendFrame(): Promise<void> {
    if (!this.streaming || !this.connected || this.captureBusy) return;
    if (this.socket && this.socket.writableLength > 256 * 1024) return;
    this.captureBusy = true;
    try {
      const disp = screen.getPrimaryDisplay();
      const aspect = disp.size.width / Math.max(1, disp.size.height);
      const targetW =
        this.streamQuality === 'best' ? 1440 : this.streamQuality === 'speed' ? 854 : 1152;
      const targetH = Math.max(360, Math.round(targetW / aspect));
      const jpegQ = this.streamQuality === 'best' ? 74 : this.streamQuality === 'speed' ? 48 : 60;

      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: targetW, height: targetH },
        fetchWindowIcons: false,
      });
      if (!sources || sources.length === 0 || !this.streaming) return;
      const jpg = sources[0].thumbnail.toJPEG(jpegQ);
      if (jpg && jpg.length > 0) {
        this.sendBinary(jpg);
      }
    } catch {
      // non-fatal single frame drop
    } finally {
      this.captureBusy = false;
    }
  }
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0, Math.min(1, n));
}
