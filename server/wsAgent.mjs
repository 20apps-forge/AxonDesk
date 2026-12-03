import crypto from "node:crypto";

const WS_MAGIC_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const HEARTBEAT_STALE_MS = 30_000;
const MAX_TIMEOUT_MS = 30_000;
const MAX_WS_PAYLOAD_BYTES = 16 * 1024 * 1024;
const AUTH_TIMEOUT_MS = 10_000;

function encodeWsFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(payloadBuf || "");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function tryDecodeWsFrame(buffer) {
  if (buffer.length < 2) return null;
  const first = buffer[0];
  const second = buffer[1];
  const fin = (first & 0x80) !== 0;
  const opcode = first & 0x0f;
  const masked = (second & 0x80) !== 0;
  let payloadLen = second & 0x7f;
  let offset = 2;

  if (payloadLen === 126) {
    if (buffer.length < offset + 2) return null;
    payloadLen = buffer.readUInt16BE(offset);
    offset += 2;
  } else if (payloadLen === 127) {
    if (buffer.length < offset + 8) return null;
    const bigLen = buffer.readBigUInt64BE(offset);
    if (bigLen > BigInt(MAX_WS_PAYLOAD_BYTES)) {
      throw new Error("WebSocket frame exceeds 16 MB limit.");
    }
    payloadLen = Number(bigLen);
    offset += 8;
  }

  const maskLen = masked ? 4 : 0;
  if (buffer.length < offset + maskLen + payloadLen) return null;

  let payload = buffer.subarray(offset + maskLen, offset + maskLen + payloadLen);
  if (masked) {
    const mask = buffer.subarray(offset, offset + 4);
    const unmasked = Buffer.allocUnsafe(payloadLen);
    for (let i = 0; i < payloadLen; i++) {
      unmasked[i] = payload[i] ^ mask[i & 3];
    }
    payload = unmasked;
  }

  return {
    fin,
    opcode,
    payload,
    bytesConsumed: offset + maskLen + payloadLen,
  };
}

class NodeWsClient {
  constructor(socket) {
    this.socket = socket;
    this.closed = false;
    this.authenticated = false;
    this.deviceId = "";
    this.userId = "";
    this.lastActivityAt = Date.now();
    this._buffer = Buffer.alloc(0);
    this._fragments = [];
    this._fragmentBytes = 0;
    this._fragmentOpcode = null;
    this._authTimer = null;
  }

  sendJson(obj) {
    if (this.closed || this.socket.destroyed) return false;
    try {
      const data = Buffer.from(JSON.stringify(obj), "utf8");
      this.socket.write(encodeWsFrame(0x1, data));
      return true;
    } catch {
      return false;
    }
  }

  sendPing() {
    if (this.closed || this.socket.destroyed) return false;
    try {
      this.socket.write(encodeWsFrame(0x9, Buffer.alloc(0)));
      return true;
    } catch {
      return false;
    }
  }

  close(code = 1000, reason = "") {
    if (this.closed) return;
    this.closed = true;
    try {
      const reasonBuf = Buffer.from(String(reason || "").slice(0, 120), "utf8");
      const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
      payload.writeUInt16BE(code, 0);
      reasonBuf.copy(payload, 2);
      this.socket.write(encodeWsFrame(0x8, payload));
    } catch {
      /* ignore */
    }
    try {
      this.socket.end();
    } catch {
      /* ignore */
    }
  }
}

export function createAgentBroker(
  authDb,
  {
    authTimeoutMs = AUTH_TIMEOUT_MS,
    heartbeatStaleMs = HEARTBEAT_STALE_MS,
    pingIntervalMs = 10_000,
  } = {}
) {
  /** @type {Map<string, Set<NodeWsClient>>} */
  const deviceSockets = new Map();
  /** @type {Map<string, (res: any) => void>} */
  const pending = new Map();
  /** @type {Map<string, string>} */
  const pendingDevice = new Map();

  function getSockets(deviceId) {
    return Array.from(deviceSockets.get(deviceId) || []);
  }

  function hasLiveSocket(deviceId) {
    const now = Date.now();
    return getSockets(deviceId).some(
      (c) => c.authenticated && !c.closed && now - (c.lastActivityAt || 0) <= heartbeatStaleMs
    );
  }

  function addSocket(deviceId, client) {
    let set = deviceSockets.get(deviceId);
    if (!set) {
      set = new Set();
      deviceSockets.set(deviceId, set);
    }
    set.add(client);
  }

  function failPendingForDevice(deviceId) {
    const msg = "DeviceDisconnected: Agent disconnected before completing request.";
    for (const [reqId, devId] of Array.from(pendingDevice.entries())) {
      if (devId === deviceId) {
        pendingDevice.delete(reqId);
        const resolver = pending.get(reqId);
        if (resolver) {
          resolver({ ok: false, message: msg, error: msg });
        }
      }
    }
  }

  function removeSocket(client) {
    if (client._authTimer) {
      clearTimeout(client._authTimer);
      client._authTimer = null;
    }
    if (!client.deviceId) return;
    const set = deviceSockets.get(client.deviceId);
    if (set) {
      set.delete(client);
      if (set.size === 0) {
        deviceSockets.delete(client.deviceId);
        authDb.markDeviceDisconnected(client.deviceId);
        failPendingForDevice(client.deviceId);
      }
    }
  }

  function reapStaleSockets() {
    const now = Date.now();
    for (const [, set] of Array.from(deviceSockets.entries())) {
      for (const client of Array.from(set)) {
        if (client.closed || client.socket.destroyed) {
          removeSocket(client);
          continue;
        }
        if (now - (client.lastActivityAt || 0) > heartbeatStaleMs) {
          client.close(4008, "Heartbeat timeout");
          removeSocket(client);
          continue;
        }
        if (client.authenticated) {
          client.sendPing();
        }
      }
    }
  }

  const reaperTimer = setInterval(reapStaleSockets, pingIntervalMs);
  reaperTimer.unref?.();

  function shutdown() {
    clearInterval(reaperTimer);
    for (const [, set] of Array.from(deviceSockets.entries())) {
      for (const client of Array.from(set)) {
        try {
          client.close(1001, "Server shutting down");
        } catch {
          /* ignore */
        }
        removeSocket(client);
      }
    }
    for (const [reqId, resolver] of Array.from(pending.entries())) {
      pending.delete(reqId);
      pendingDevice.delete(reqId);
      try {
        resolver({ ok: false, message: "Server shutting down." });
      } catch {
        /* ignore */
      }
    }
  }

  function closeDeviceSockets(deviceId, code = 1000, reason = "Disconnected", controlFrame = null) {
    for (const client of getSockets(deviceId)) {
      if (controlFrame) client.sendJson(controlFrame);
      client.close(code, reason);
    }
  }

  // Register automatic WS disconnection hook on user suspend/delete (AUDIT-08)
  if (typeof authDb?.setOnDevicesRevoked === "function") {
    authDb.setOnDevicesRevoked((deviceIds, reason) => {
      for (const devId of deviceIds) {
        closeDeviceSockets(devId, 4003, reason || "Access revoked by administrator");
      }
    });
  }

  function sendControlToDevice(deviceId, frame) {
    let sent = 0;
    for (const client of getSockets(deviceId)) {
      if (client.authenticated && client.sendJson(frame)) sent += 1;
    }
    return sent;
  }

  function dispatchToAgent(deviceId, requestId, frame, timeoutMs = 15_000) {
    const clients = getSockets(deviceId).filter((c) => c.authenticated && !c.closed);
    const client = clients[clients.length - 1];
    if (!client) {
      return Promise.resolve({ ok: false, message: `Device '${deviceId}' is offline.` });
    }

    const bounded = Math.min(Math.max(Number(timeoutMs) || 15_000, 1000), MAX_TIMEOUT_MS + 3000);

    return new Promise((resolve) => {
      let settled = false;
      const finish = (res) => {
        if (settled) return;
        settled = true;
        pending.delete(requestId);
        pendingDevice.delete(requestId);
        clearTimeout(timer);
        resolve(res);
      };

      pending.set(requestId, finish);
      pendingDevice.set(requestId, deviceId);

      const timer = setTimeout(() => {
        finish({
          ok: false,
          timedOut: true,
          message: `Timed out waiting for device '${deviceId}' after ${Math.round(bounded / 1000)}s.`,
        });
      }, bounded);

      const ok = client.sendJson(frame);
      if (!ok) {
        finish({ ok: false, message: "WebSocket send failed." });
      }
    });
  }

  function handleAgentMessage(client, rawText) {
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    const type = String(msg.type || "");

    if (type === "auth") {
      const deviceId = String(msg.device_id || msg.deviceId || client.deviceId || "").trim();
      const token = String(msg.token || "").trim();
      const check = authDb.verifyDeviceCredentials(deviceId, token);
      if (!check.ok) {
        client.sendJson({ type: "auth_failed", message: check.message });
        client.close(1008, check.message);
        return;
      }

      for (const existing of getSockets(deviceId)) {
        if (existing !== client) {
          existing.close(1000, "Superseded by new connection");
        }
      }

      if (client._authTimer) {
        clearTimeout(client._authTimer);
        client._authTimer = null;
      }
      client.authenticated = true;
      client.deviceId = deviceId;
      client.userId = check.userId;
      client.lastActivityAt = Date.now();
      addSocket(deviceId, client);

      authDb.markDeviceAuthenticated(deviceId, {
        name: typeof msg.name === "string" && msg.name.trim() ? msg.name.trim() : null,
        osInfo: typeof msg.os_info === "string" && msg.os_info.trim() ? msg.os_info.trim() : null,
      });

      const settings = authDb.readSettings();
      client.sendJson({
        type: "auth_ok",
        device_id: deviceId,
        paused: Boolean(check.paused),
        guardrails: {
          max_ram_percent: Number(settings.default_max_ram || 85),
          max_cpu_percent: Number(settings.default_max_cpu || 90),
          default_timeout_sec: Number(settings.default_timeout_sec || 15),
        },
      });
      return;
    }

    if (!client.authenticated || !client.deviceId) {
      client.sendJson({ type: "auth_failed", message: "Unauthenticated socket." });
      client.close(1008, "Unauthenticated");
      return;
    }

    if (type === "heartbeat") {
      authDb.recordDeviceHeartbeat(client.deviceId, msg);
      return;
    }

    if (type === "tool_response" || type === "result" || type === "file_chunk_ack") {
      const requestId = String(msg.request_id || msg.requestId || msg.transfer_id || "");
      if (!requestId) return;
      const resolver = pending.get(requestId);
      if (!resolver) return;

      const ok = Boolean(msg.ok);
      const errText =
        typeof msg.error === "string" && msg.error
          ? msg.error
          : typeof msg.message === "string" && msg.message
            ? msg.message
            : ok
              ? "Completed."
              : "Tool execution failed.";

      resolver({
        ok,
        message: ok
          ? typeof msg.message === "string" && msg.message
            ? msg.message
            : "Completed."
          : errText,
        result: msg.result ?? (msg.output !== undefined ? { output: msg.output } : undefined),
        error: ok ? null : errText,
        output: typeof msg.output === "string" ? msg.output : undefined,
      });
    }
  }

  function attachToServer(httpServer) {
    httpServer.on("upgrade", (req, socket) => {
      let url;
      try {
        url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      } catch {
        socket.destroy();
        return;
      }

      if (url.pathname !== "/ws/agent" && url.pathname !== "/ws") {
        socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }

      const key = req.headers["sec-websocket-key"];
      if (!key || String(req.headers.upgrade || "").toLowerCase() !== "websocket") {
        socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }

      const deviceId = (url.searchParams.get("device_id") || url.searchParams.get("deviceId") || "").trim();
      const token = (url.searchParams.get("token") || "").trim();
      if (!deviceId) {
        const body = JSON.stringify({ ok: false, message: "Missing device_id query parameter." });
        socket.write(
          `HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`
        );
        socket.destroy();
        return;
      }

      let preAuth = false;
      let preUserId = "";
      let prePaused = false;
      if (token) {
        const check = authDb.verifyDeviceCredentials(deviceId, token);
        if (!check.ok) {
          const body = JSON.stringify({ ok: false, message: check.message });
          const status = check.status || 401;
          socket.write(
            `HTTP/1.1 ${status} Unauthorized\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`
          );
          socket.destroy();
          return;
        }
        preAuth = true;
        preUserId = check.userId;
        prePaused = Boolean(check.paused);
      }

      const accept = crypto
        .createHash("sha1")
        .update(`${key}${WS_MAGIC_GUID}`)
        .digest("base64");

      socket.write(
        [
          "HTTP/1.1 101 Switching Protocols",
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Accept: ${accept}`,
          "",
          "",
        ].join("\r\n")
      );

      const client = new NodeWsClient(socket);
      client.deviceId = deviceId;
      client.userId = preUserId;
      client.authenticated = preAuth;
      client.lastActivityAt = Date.now();

      if (preAuth) {
        for (const existing of getSockets(deviceId)) {
          existing.close(1000, "Superseded by new connection");
        }
        addSocket(deviceId, client);
        authDb.markDeviceAuthenticated(deviceId, {});
        const settings = authDb.readSettings();
        client.sendJson({
          type: "auth_ok",
          device_id: deviceId,
          paused: prePaused,
          guardrails: {
            max_ram_percent: Number(settings.default_max_ram || 85),
            max_cpu_percent: Number(settings.default_max_cpu || 90),
            default_timeout_sec: Number(settings.default_timeout_sec || 15),
          },
        });
      } else {
        client._authTimer = setTimeout(() => {
          if (!client.authenticated && !client.closed) {
            client.sendJson({ type: "auth_failed", message: "Authentication timeout." });
            client.close(4008, "Authentication timeout");
          }
        }, authTimeoutMs);
        client._authTimer.unref?.();
      }

      socket.on("data", (chunk) => {
        if (client.closed) return;
        if (client._buffer.length + chunk.length > MAX_WS_PAYLOAD_BYTES) {
          client._buffer = Buffer.alloc(0);
          client.close(1009, "Message too big");
          return;
        }
        client._buffer = Buffer.concat([client._buffer, chunk]);
        try {
          while (!client.closed) {
            const frame = tryDecodeWsFrame(client._buffer);
            if (!frame) break;
            client.lastActivityAt = Date.now();
            client._buffer = client._buffer.subarray(frame.bytesConsumed);

            if (frame.opcode === 0x8) {
              client.close(1000, "Normal closure");
              break;
            }
            if (frame.opcode === 0x9) {
              if (!client.closed && !socket.destroyed) {
                socket.write(encodeWsFrame(0xA, frame.payload));
              }
              continue;
            }
            if (frame.opcode === 0xA) {
              continue;
            }
            if (frame.opcode === 0x1 || frame.opcode === 0x2) {
              if (client._fragmentOpcode !== null) {
                client._fragments = [];
                client._fragmentBytes = 0;
                client._fragmentOpcode = null;
                client.close(1002, "Protocol error");
                break;
              }
              client._fragmentOpcode = frame.opcode;
              client._fragments = [frame.payload];
              client._fragmentBytes = frame.payload.length;
            } else if (frame.opcode === 0x0 && client._fragmentOpcode !== null) {
              client._fragments.push(frame.payload);
              client._fragmentBytes += frame.payload.length;
            } else {
              continue;
            }

            if (client._fragmentBytes > MAX_WS_PAYLOAD_BYTES) {
              client._fragments = [];
              client._fragmentBytes = 0;
              client._fragmentOpcode = null;
              client.close(1009, "Message too big");
              break;
            }

            if (frame.fin) {
              const full = Buffer.concat(client._fragments);
              client._fragments = [];
              client._fragmentBytes = 0;
              client._fragmentOpcode = null;
              handleAgentMessage(client, full.toString("utf8"));
            }
          }
        } catch {
          client.close(1009, "Frame error");
        }
      });

      const cleanup = () => {
        client.closed = true;
        removeSocket(client);
      };
      socket.on("close", cleanup);
      socket.on("error", cleanup);
    });
  }

  return {
    HEARTBEAT_STALE_MS: heartbeatStaleMs,
    getSockets,
    hasLiveSocket,
    reapStaleSockets,
    shutdown,
    closeDeviceSockets,
    sendControlToDevice,
    dispatchToAgent,
    attachToServer,
  };
}
