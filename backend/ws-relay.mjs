import crypto from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 2 * 1024 * 1024; // 2 MB frame guard
const TICKET_TTL_MS = 120 * 1000;
const MAX_TICKETS = 5000;

const tickets = new Map(); // ticket -> { remoteId, mode, expiresAt }
const hosts = new Map(); // remoteId -> WsConn

function pruneTickets() {
  const now = Date.now();
  for (const [k, v] of tickets) {
    if (v.expiresAt <= now) tickets.delete(k);
  }
}

export function issueMobileSessionTicket(remoteId, mode = 'desktop') {
  pruneTickets();
  while (tickets.size >= MAX_TICKETS) {
    const oldestKey = tickets.keys().next().value;
    if (oldestKey === undefined) break;
    tickets.delete(oldestKey);
  }
  const cleanId = String(remoteId || '').replace(/\D/g, '');
  const ticket = crypto.randomBytes(24).toString('hex');
  tickets.set(ticket, {
    remoteId: cleanId,
    mode: ['desktop', 'file', 'view'].includes(mode) ? mode : 'desktop',
    expiresAt: Date.now() + TICKET_TTL_MS,
  });
  return ticket;
}

export function isHostWsOnline(remoteId) {
  const cleanId = String(remoteId || '').replace(/\D/g, '');
  const conn = hosts.get(cleanId);
  return Boolean(conn && !conn.closed);
}

export function getWsRelayStats() {
  let activePairs = 0;
  for (const conn of hosts.values()) {
    if (!conn.closed && conn.peer && !conn.peer.closed) activePairs += 1;
  }
  return { hostsOnline: hosts.size, activePairs };
}

function encodeWsFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(payloadBuf);
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

class WsConn {
  constructor(socket, meta = {}) {
    this.socket = socket;
    this.meta = meta;
    this.closed = false;
    this.buffer = Buffer.alloc(0);
    this.fragOpcode = 0;
    this.fragChunks = [];
    this.fragBytes = 0;
    this.lastPong = Date.now();
    this.peer = null;
    this.onText = null;
    this.onBinary = null;
    this.onClose = null;

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._handleClose());
    socket.on('error', () => this._handleClose());
  }

  sendText(objOrStr) {
    if (this.closed || this.socket.destroyed) return false;
    const str = typeof objOrStr === 'string' ? objOrStr : JSON.stringify(objOrStr);
    try {
      this.socket.write(encodeWsFrame(0x1, Buffer.from(str, 'utf8')));
      return true;
    } catch {
      this._handleClose();
      return false;
    }
  }

  sendBinary(buf) {
    if (this.closed || this.socket.destroyed) return false;
    // Drop frame under socket backpressure (>96 KB) so live latency stays sub-second
    if (this.socket.writableLength > 96 * 1024) return false;
    try {
      this.socket.write(encodeWsFrame(0x2, buf));
      return true;
    } catch {
      this._handleClose();
      return false;
    }
  }

  ping() {
    if (this.closed || this.socket.destroyed) return;
    try {
      this.socket.write(encodeWsFrame(0x9, Buffer.alloc(0)));
    } catch {
      this._handleClose();
    }
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    try {
      const reasonBuf = Buffer.from(reason, 'utf8').subarray(0, 120);
      const payload = Buffer.alloc(2 + reasonBuf.length);
      payload.writeUInt16BE(code, 0);
      reasonBuf.copy(payload, 2);
      this.socket.write(encodeWsFrame(0x8, payload));
    } catch {
      // ignore
    }
    try {
      this.socket.end();
    } catch {
      // ignore
    }
    this._handleClose();
  }

  _handleClose() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.socket.destroy();
    } catch {
      // ignore
    }
    if (this.onClose) this.onClose();
  }

  _onData(chunk) {
    if (this.closed) return;
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = Boolean(b0 & 0x80);
      const opcode = b0 & 0x0f;
      const masked = Boolean(b1 & 0x80);
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_FRAME_BYTES)) {
          this.close(1009, 'Frame too large');
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_FRAME_BYTES) {
        this.close(1009, 'Frame too large');
        return;
      }

      const maskLen = masked ? 4 : 0;
      const totalLen = offset + maskLen + payloadLen;
      if (this.buffer.length < totalLen) return;

      let payload = this.buffer.subarray(offset + maskLen, totalLen);
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          unmasked[i] = payload[i] ^ mask[i & 3];
        }
        payload = unmasked;
      } else {
        payload = Buffer.from(payload);
      }

      this.buffer = this.buffer.subarray(totalLen);

      if (opcode === 0x8) {
        this.close(1000, 'bye');
        return;
      }
      if (opcode === 0x9) {
        // Ping -> Pong
        try {
          this.socket.write(encodeWsFrame(0xa, payload));
        } catch {
          this._handleClose();
        }
        continue;
      }
      if (opcode === 0xa) {
        this.lastPong = Date.now();
        continue;
      }

      if (opcode !== 0x0) {
        this.fragOpcode = opcode;
        this.fragChunks = [payload];
        this.fragBytes = payload.length;
      } else {
        this.fragChunks.push(payload);
        this.fragBytes += payload.length;
      }

      if (this.fragBytes > MAX_FRAME_BYTES) {
        this.fragChunks = [];
        this.fragBytes = 0;
        this.fragOpcode = 0;
        this.close(1009, 'Frame too large');
        return;
      }

      if (fin) {
        const full = this.fragChunks.length === 1 ? this.fragChunks[0] : Buffer.concat(this.fragChunks);
        const op = this.fragOpcode;
        this.fragChunks = [];
        this.fragBytes = 0;
        this.fragOpcode = 0;
        if (op === 0x1 && this.onText) {
          this.onText(full.toString('utf8'));
        } else if (op === 0x2 && this.onBinary) {
          this.onBinary(full);
        }
      }
    }
  }
}

const ipWsCounts = new Map();
const MAX_WS_PER_IP = 30;

const LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function defaultTrustedClientIp(req) {
  const remote = String(req.socket?.remoteAddress || '127.0.0.1').trim();
  if (LOOPBACK_ADDRS.has(remote)) {
    const realIp = req.headers['x-real-ip'];
    const cfIp = process.env.TRUST_CF_HEADER === 'true' ? req.headers['cf-connecting-ip'] : undefined;
    const picked = realIp || cfIp;
    if (picked) return String(Array.isArray(picked) ? picked[0] : picked).split(',')[0].trim();
  }
  const clean = remote.replace(/^::ffff:/, '');
  return clean === '::1' ? '127.0.0.1' : clean || '127.0.0.1';
}

export function attachMobileWsRelay(
  server,
  { verifyHostAuth, onHostStatusChange, onHostKeepalive, getClientIp, getIceServers } = {}
) {
  const resolveIp = typeof getClientIp === 'function' ? getClientIp : defaultTrustedClientIp;
  // Periodic keepalive ping
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [id, host] of hosts) {
      if (host.closed || now - host.lastPong > 90_000) {
        host.close(1001, 'timeout');
        hosts.delete(id);
        continue;
      }
      host.ping();
      if (onHostKeepalive) {
        try {
          onHostKeepalive(id);
        } catch {
          // ignore
        }
      }
      if (host.peer && !host.peer.closed) {
        if (now - host.peer.lastPong > 90_000) {
          const zombie = host.peer;
          host.peer = null;
          zombie.close(1001, 'timeout');
        } else {
          host.peer.ping();
        }
      }
    }
  }, 25_000);
  timer.unref();

  server.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', 'https://localhost');
      if (url.pathname !== '/ws/mobile') {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      const key = req.headers['sec-websocket-key'];
      if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const role = url.searchParams.get('role') || '';
      const deviceId = String(url.searchParams.get('deviceId') || '').replace(/\D/g, '');
      if (deviceId.length < 6 || (role !== 'host' && role !== 'controller')) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const wsIp = resolveIp(req);
      const curWsCount = ipWsCounts.get(wsIp) || 0;
      if (curWsCount >= MAX_WS_PER_IP) {
        socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
        socket.destroy();
        return;
      }
      ipWsCounts.set(wsIp, curWsCount + 1);
      socket.once('close', () => {
        const left = (ipWsCounts.get(wsIp) || 1) - 1;
        if (left <= 0) ipWsCounts.delete(wsIp);
        else ipWsCounts.set(wsIp, left);
      });

      let ticketRec = null;
      if (role === 'host') {
        const hostSecret = String(url.searchParams.get('hostSecret') || '');
        if (!verifyHostAuth(deviceId, hostSecret)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
      } else {
        pruneTickets();
        const ticket = String(url.searchParams.get('ticket') || '');
        const rec = tickets.get(ticket);
        if (!rec || rec.remoteId !== deviceId || rec.expiresAt <= Date.now()) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
        ticketRec = rec;
        // Keep ticket valid for brief reconnects within TTL
      }

      const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
      );

      const rawDeviceType = String(url.searchParams.get('deviceType') || '').trim().toLowerCase();
      const deviceType = ['windows', 'android', 'ios'].includes(rawDeviceType) ? rawDeviceType : 'windows';
      const conn = new WsConn(socket, role === 'host' ? { role, deviceId, deviceType } : { role, deviceId });
      if (head && head.length > 0) conn._onData(head);

      if (role === 'host') {
        const prev = hosts.get(deviceId);
        if (prev && prev !== conn) {
          prev.close(1000, 'replaced');
        }
        hosts.set(deviceId, conn);
        if (onHostStatusChange) {
          try {
            onHostStatusChange(deviceId, true);
          } catch {
            // ignore
          }
        }
        conn.sendText({ type: 'host_ready', deviceId });

        conn.onBinary = (buf) => {
          if (conn.peer && !conn.peer.closed) {
            conn.peer.sendBinary(buf);
          }
        };
        conn.onText = (txt) => {
          if (txt === '{"type":"ping"}') {
            conn.sendText({ type: 'pong' });
            return;
          }
          if (conn.peer && !conn.peer.closed) {
            conn.peer.sendText(txt);
          }
        };
        conn.onClose = () => {
          if (hosts.get(deviceId) === conn) {
            hosts.delete(deviceId);
            if (onHostStatusChange) {
              try {
                onHostStatusChange(deviceId, false);
              } catch {
                // ignore
              }
            }
          }
          if (conn.peer && !conn.peer.closed) {
            conn.peer.sendText({ type: 'session_end', reason: '目标主机已断开连接' });
            conn.peer.peer = null;
            conn.peer.close(1000, 'host_disconnected');
          }
          conn.peer = null;
        };
      } else {
        const mode = ticketRec.mode;
        const quality = url.searchParams.get('quality') || 'auto';
        const clientName = url.searchParams.get('clientName') || '移动端设备';
        const host = hosts.get(deviceId);
        if (!host || host.closed) {
          conn.sendText({
            type: 'error',
            code: 'HOST_OFFLINE',
            message: '目标电脑当前未在线或尚未升级至支持移动远控的桌面端',
          });
          conn.close(1000, 'host_offline');
          return;
        }

        if (host.peer && !host.peer.closed) {
          host.peer.sendText({ type: 'session_end', reason: '另一台移动设备接管了会话' });
          host.peer.peer = null;
          host.peer.close(1000, 'replaced');
        }

        host.peer = conn;
        conn.peer = host;
        const iceServers = typeof getIceServers === 'function' ? getIceServers(deviceId) : [];
        conn.sendText({
          type: 'connected',
          deviceId,
          mode,
          hostType: host.meta.deviceType || 'windows',
          iceServers,
        });
        host.sendText({ type: 'session_start', mode, quality, clientName, iceServers });

        conn.onText = (txt) => {
          if (host && !host.closed) {
            host.sendText(txt);
          }
        };
        conn.onClose = () => {
          if (host && host.peer === conn) {
            host.peer = null;
            host.sendText({ type: 'session_end', reason: '移动端已断开连接' });
          }
          conn.peer = null;
        };
      }
    } catch {
      try {
        socket.destroy();
      } catch {
        // ignore
      }
    }
  });
}
