// 双人小窝 · Phase 0 POC 服务端
// 职责：验证「房间权威播放状态 + 时钟同步 + 弹幕实时广播/历史回放」协议。
// 说明：POC 阶段使用内存存储与单个固定媒体（demo.mp4），Phase 1 会迁移到
// NestJS + PostgreSQL + Jellyfin。协议字段与错误码在这里先固化下来。
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const DEFAULT_PORT = Number(process.env.PORT || 8787);
const MEDIA_DURATION_MS = 60_000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mp4": "video/mp4",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const LIMITS = {
  nameMax: 20,
  roomIdMax: 40,
  danmakuTextMax: 60,
  danmakuPerMinute: 30,
  playbackRateMin: 0.5,
  playbackRateMax: 2,
  maxClientsPerRoom: 8,
  maxDanmakuPerRoom: 5000,
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function cleanText(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim();
}

function currentPositionMs(state, now) {
  if (!state.playing) return state.positionMs;
  return clamp(
    state.positionMs + (now - state.anchorServerTimeMs) * state.playbackRate,
    0,
    MEDIA_DURATION_MS,
  );
}

// 返回「截至 now」的房间状态。客户端拿到后用 anchorServerTimeMs + serverTimeMs
// 推算目标播放位置，因此每次广播都把 positionMs 推进到当前时刻。
function buildState(room, now) {
  const s = room.state;
  return {
    mediaId: s.mediaId,
    playing: s.playing,
    positionMs: currentPositionMs(s, now),
    playbackRate: s.playbackRate,
    anchorServerTimeMs: now,
    serverTimeMs: now,
    revision: s.revision,
    hostId: s.hostId,
  };
}

function send(client, payload) {
  if (client.ws.readyState === 1) {
    client.ws.send(JSON.stringify(payload));
  }
}

function broadcast(room, payload, exceptClientId = null) {
  const raw = JSON.stringify(payload);
  for (const client of room.clients.values()) {
    if (client.id !== exceptClientId && client.ws.readyState === 1) {
      client.ws.send(raw);
    }
  }
}

function sendError(client, code, message) {
  send(client, { type: "error", code, message });
}

function roomError(client, code, message) {
  send(client, { type: "room:error", code, message });
}

function peersOf(room) {
  return [...room.clients.values()].map((c) => ({ id: c.id, name: c.name }));
}

function createRoom(id) {
  return {
    id,
    clients: new Map(),
    state: {
      mediaId: "demo",
      playing: false,
      positionMs: 0,
      playbackRate: 1,
      anchorServerTimeMs: Date.now(),
      revision: 0,
      hostId: null,
    },
    danmaku: [],
    danmakuTimes: new Map(),
  };
}

function handleHello(room, client, msg, now) {
  if (client.joined) {
    sendError(client, "ALREADY_JOINED", "已经加入房间");
    return;
  }
  if (room.clients.size >= LIMITS.maxClientsPerRoom) {
    sendError(client, "ROOM_FULL", "房间人数已满");
    return;
  }
  const name = cleanText(msg.name).slice(0, LIMITS.nameMax) || `访客${client.id.slice(0, 4)}`;
  client.name = name;
  client.joined = true;
  client.room = room;
  room.clients.set(client.id, client);
  if (!room.state.hostId) room.state.hostId = client.id;

  send(client, {
    type: "welcome",
    clientId: client.id,
    name,
    roomId: room.id,
    hostId: room.state.hostId,
    isHost: room.state.hostId === client.id,
    snapshot: buildState(room, now),
    serverTimeMs: now,
    peers: peersOf(room),
    danmaku: room.danmaku,
  });
  broadcast(
    room,
    { type: "peer:join", peer: { id: client.id, name }, peers: peersOf(room) },
    client.id,
  );
}

function handleLeave(room, client, now) {
  if (!client.joined) return;
  client.joined = false;
  room.clients.delete(client.id);
  room.danmakuTimes.delete(client.id);
  broadcast(room, { type: "peer:leave", peerId: client.id, peers: peersOf(room) });
  if (room.state.hostId === client.id) {
    const next = room.clients.values().next().value ?? null;
    room.state.hostId = next ? next.id : null;
    broadcast(room, { type: "host:changed", hostId: room.state.hostId });
    if (next) {
      broadcast(room, { type: "room:state", ...buildState(room, now) });
    }
  }
}

function applyCommand(room, msg, now) {
  const s = room.state;
  if (msg.expectedRevision !== s.revision) {
    return { error: "REVISION_CONFLICT", message: "状态已变化，已同步最新状态" };
  }
  const action = msg.action;
  if (action === "play") {
    const pos = currentPositionMs(s, now);
    s.positionMs = pos >= MEDIA_DURATION_MS - 500 ? 0 : pos;
    s.playing = true;
    s.anchorServerTimeMs = now;
  } else if (action === "pause") {
    s.positionMs = currentPositionMs(s, now);
    s.playing = false;
    s.anchorServerTimeMs = now;
  } else if (action === "seek") {
    const pos = Number(msg.positionMs);
    if (!Number.isFinite(pos)) return { error: "INVALID_SEEK", message: "无效的进度位置" };
    s.positionMs = clamp(pos, 0, MEDIA_DURATION_MS);
    s.anchorServerTimeMs = now;
  } else if (action === "rate") {
    const rate = Number(msg.rate);
    if (!Number.isFinite(rate)) return { error: "INVALID_RATE", message: "无效的播放速度" };
    s.positionMs = currentPositionMs(s, now);
    s.anchorServerTimeMs = now;
    s.playbackRate = clamp(rate, LIMITS.playbackRateMin, LIMITS.playbackRateMax);
  } else {
    return { error: "UNKNOWN_ACTION", message: `未知操作: ${String(action)}` };
  }
  s.revision += 1;
  return {};
}

function handleCommand(room, client, msg, now) {
  if (client.id !== room.state.hostId) {
    roomError(client, "NOT_HOST", "只有房主可以控制播放");
    return;
  }
  const result = applyCommand(room, msg, now);
  if (result.error) {
    if (result.error === "REVISION_CONFLICT") {
      roomError(client, result.error, result.message);
      send(client, { type: "room:state", ...buildState(room, now), commandId: msg.commandId ?? null });
    } else {
      roomError(client, result.error, result.message);
    }
    return;
  }
  broadcast(room, {
    type: "room:state",
    ...buildState(room, now),
    commandId: msg.commandId ?? null,
    ackClientId: client.id,
  });
}

function handleDanmakuSend(room, client, msg, now) {
  const text = cleanText(msg.text);
  if (text.length < 1 || text.length > LIMITS.danmakuTextMax) {
    roomError(client, "INVALID_DANMAKU", `弹幕需要 1–${LIMITS.danmakuTextMax} 个字`);
    return;
  }
  const positionMs = Number(msg.positionMs);
  if (!Number.isFinite(positionMs)) {
    roomError(client, "INVALID_DANMAKU", "弹幕缺少有效的播放时间点");
    return;
  }
  const color =
    typeof msg.color === "string" && /^#[0-9a-fA-F]{6}$/.test(msg.color)
      ? msg.color
      : "#ffffff";

  const times = (room.danmakuTimes.get(client.id) ?? []).filter((t) => now - t < 60_000);
  if (times.length >= LIMITS.danmakuPerMinute) {
    roomError(client, "RATE_LIMITED", "弹幕发得太快了，稍后再试");
    return;
  }
  times.push(now);
  room.danmakuTimes.set(client.id, times);

  if (room.danmaku.length >= LIMITS.maxDanmakuPerRoom) room.danmaku.shift();
  const item = {
    id: crypto.randomUUID(),
    mediaId: room.state.mediaId,
    clientId: client.id,
    name: client.name,
    text,
    positionMs: clamp(positionMs, 0, MEDIA_DURATION_MS),
    color,
    createdAt: now,
  };
  room.danmaku.push(item);
  broadcast(room, { type: "danmaku:new", item });
}

function handleMessage(room, client, raw, now) {
  let msg;
  try {
    msg = JSON.parse(raw.toString());
  } catch {
    sendError(client, "BAD_JSON", "消息不是合法的 JSON");
    return;
  }
  if (!msg || typeof msg !== "object" || typeof msg.type !== "string") {
    sendError(client, "BAD_MESSAGE", "消息缺少 type");
    return;
  }

  if (msg.type === "hello") {
    handleHello(room, client, msg, now);
    return;
  }
  if (!client.joined) {
    sendError(client, "NOT_JOINED", "请先发送 hello 加入房间");
    return;
  }

  switch (msg.type) {
    case "sync:ping":
      send(client, { type: "sync:pong", t0: Number(msg.t0) || now, tServer: now });
      break;
    case "room:command":
      handleCommand(room, client, msg, now);
      break;
    case "danmaku:send":
      handleDanmakuSend(room, client, msg, now);
      break;
    case "danmaku:history":
      send(client, { type: "danmaku:history", mediaId: room.state.mediaId, items: room.danmaku });
      break;
    default:
      sendError(client, "UNKNOWN_TYPE", `未知消息类型: ${msg.type}`);
  }
}

function serveStatic(req, res) {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/healthz") {
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, uptime: process.uptime() }));
    return;
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/index.html";
  const filePath = path.join(PUBLIC_DIR, path.normalize(rel));
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    const type = MIME[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
    const range = req.headers.range;
    if (typeof range === "string" && range.startsWith("bytes=")) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match) {
        let start = match[1] === "" ? null : Number(match[1]);
        let end = match[2] === "" ? null : Number(match[2]);
        if (start === null && end !== null) {
          start = Math.max(0, stat.size - end);
          end = stat.size - 1;
        }
        if (start === null) start = 0;
        if (end === null || end >= stat.size) end = stat.size - 1;
        if (start > end || start >= stat.size) {
          res.writeHead(416, { "content-range": `bytes */${stat.size}` });
          res.end();
          return;
        }
        res.writeHead(206, {
          "content-type": type,
          "content-length": end - start + 1,
          "content-range": `bytes ${start}-${end}/${stat.size}`,
          "accept-ranges": "bytes",
          "cache-control": "no-cache",
        });
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, {
      "content-type": type,
      "content-length": stat.size,
      "accept-ranges": "bytes",
      "cache-control": "no-cache",
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

export function createPocServer({ port = DEFAULT_PORT, host = "0.0.0.0" } = {}) {
  const rooms = new Map();
  const server = http.createServer(serveStatic);
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 16 * 1024 });
  let clientSeq = 0;

  function getRoom(roomId) {
    let room = rooms.get(roomId);
    if (!room) {
      room = createRoom(roomId);
      rooms.set(roomId, room);
    }
    return room;
  }

  wss.on("connection", (ws) => {
    const client = {
      id: `c${++clientSeq}-${crypto.randomUUID().slice(0, 8)}`,
      name: "",
      ws,
      room: null,
      joined: false,
    };
    ws.isAlive = true;
    ws.on("pong", () => {
      ws.isAlive = true;
    });
    ws.on("message", (raw) => {
      const now = Date.now();
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        sendError(client, "BAD_JSON", "消息不是合法的 JSON");
        return;
      }
      if (!msg || typeof msg !== "object" || typeof msg.type !== "string") {
        sendError(client, "BAD_MESSAGE", "消息缺少 type");
        return;
      }
      if (msg.type === "hello") {
        if (client.room) {
          sendError(client, "ALREADY_JOINED", "已经加入房间");
          return;
        }
        const roomId = cleanText(msg.roomId).slice(0, LIMITS.roomIdMax) || "home";
        const room = getRoom(roomId);
        handleMessage(room, client, raw, now);
        return;
      }
      if (!client.room || !client.joined) {
        sendError(client, "NOT_JOINED", "请先发送 hello 加入房间");
        return;
      }
      handleMessage(client.room, client, raw, now);
    });
    ws.on("close", () => {
      if (client.room) handleLeave(client.room, client, Date.now());
    });
    ws.on("error", () => {});
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30_000);
  heartbeat.unref?.();

  const close = () =>
    new Promise((resolve) => {
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      wss.close(() => {
        server.close(() => resolve());
      });
    });

  server.listen(port, host);
  return { server, wss, rooms, close };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server } = createPocServer({ port: DEFAULT_PORT });
  server.on("listening", () => {
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : DEFAULT_PORT;
    console.log(`[couple-space POC] 服务已启动: http://127.0.0.1:${port}`);
  });
}
