// SPDX-License-Identifier: AGPL-3.0-only
import { WebSocketServer } from "ws";
import { query } from "./db.mjs";
import { extractToken, getUserByToken } from "./auth.mjs";
import { gameStateForUser, handleGameAction } from "./games.mjs";
import { notifyPartner } from "./push.mjs";

const clients = new Set();
const online = new Map(); // userId -> { user, sockets: Set<ws> }
const danmakuTimes = new Map(); // userId -> [timestamps]

const room = {
  mediaId: null,
  mediaType: null,
  mediaTitle: null,
  mediaArtist: null,
  mediaDurationMs: null,
  playing: false,
  positionMs: 0,
  playbackRate: 1,
  anchorServerTimeMs: Date.now(),
  revision: 0,
  hostId: null,
};

function cleanText(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim();
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function send(ws, payload) {
  if (ws.readyState === 1) ws.send(JSON.stringify(payload));
}

function onlineList() {
  return [...online.values()].map((entry) => ({ id: entry.user.id, name: entry.user.name }));
}

function broadcast(payload, exceptWs = null) {
  const raw = JSON.stringify(payload);
  for (const client of clients) {
    if (client.ws !== exceptWs && client.ws.readyState === 1) client.ws.send(raw);
  }
}

function roomError(ws, code, message) {
  send(ws, { type: "room:error", code, message });
}

export function isUserOnline(userId) {
  return online.has(userId);
}

// 只发给房间里的另一方（不发给发起者自己，也不发给自己的其他设备）
function sendToOthers(userId, payload, exceptWs = null) {
  const raw = JSON.stringify(payload);
  for (const client of clients) {
    if (client.userId !== userId && client.ws !== exceptWs && client.ws.readyState === 1) {
      client.ws.send(raw);
    }
  }
}

export async function initRoom() {
  const r = await query("select * from room_state where id = 1");
  const row = r.rows[0];
  if (!row) return;
  const now = Date.now();
  room.mediaId = row.media_id;
  room.mediaType = row.media_type;
  room.mediaTitle = row.media_title;
  room.mediaArtist = row.media_artist;
  room.mediaDurationMs = row.media_duration_ms ? Number(row.media_duration_ms) : null;
  room.playing = Boolean(row.playing);
  room.positionMs = Number(row.position_ms) || 0;
  room.playbackRate = Number(row.playback_rate) || 1;
  room.anchorServerTimeMs = Number(row.anchor_server_time_ms) || now;
  room.revision = Number(row.revision) || 0;
  room.hostId = row.host_id;
  // 服务重启后把进度推进到当前时刻并暂停，等待房主重新播放
  if (room.playing) {
    const pos = currentPosition(now);
    room.positionMs = clamp(pos, 0, room.mediaDurationMs || pos);
    room.playing = false;
    room.anchorServerTimeMs = now;
  }
}

async function saveRoom() {
  await query(
    `update room_state set media_id = $1, media_type = $2, media_title = $3, media_artist = $4,
       media_duration_ms = $5, playing = $6, position_ms = $7, playback_rate = $8,
       anchor_server_time_ms = $9, revision = $10, host_id = $11, updated_at = now()
     where id = 1`,
    [
      room.mediaId,
      room.mediaType,
      room.mediaTitle,
      room.mediaArtist,
      room.mediaDurationMs,
      room.playing,
      Math.round(room.positionMs),
      room.playbackRate,
      room.anchorServerTimeMs,
      room.revision,
      room.hostId,
    ],
  );
}

function currentPosition(now = Date.now()) {
  if (!room.playing) return room.positionMs;
  return room.positionMs + (now - room.anchorServerTimeMs) * room.playbackRate;
}

function buildRoomState(now = Date.now()) {
  const max = room.mediaDurationMs || 24 * 3600 * 1000;
  const positionMs = clamp(currentPosition(now), 0, max);
  return {
    mediaId: room.mediaId,
    mediaType: room.mediaType,
    mediaTitle: room.mediaTitle,
    mediaArtist: room.mediaArtist,
    mediaDurationMs: room.mediaDurationMs,
    playing: room.playing,
    positionMs,
    playbackRate: room.playbackRate,
    anchorServerTimeMs: now,
    serverTimeMs: now,
    revision: room.revision,
    hostId: room.hostId,
  };
}

async function getDanmakuHistory(mediaId) {
  if (!mediaId) return [];
  const r = await query(
    "select id, media_id, author_id, author_name, text, position_ms, color, created_at from danmaku where media_id = $1 order by position_ms asc, id asc limit 1000",
    [mediaId],
  );
  return r.rows.map((row) => ({
    id: row.id,
    mediaId: row.media_id,
    authorId: row.author_id,
    authorName: row.author_name,
    text: row.text,
    positionMs: Number(row.position_ms),
    color: row.color,
    createdAt: row.created_at,
  }));
}

async function getRecentChat(limit = 50) {
  const r = await query(
    `select m.id, m.author_id, m.kind, m.text, m.attachment, m.created_at, u.name as author_name
     from messages m join users u on u.id = m.author_id order by m.id desc limit $1`,
    [limit],
  );
  return r.rows.reverse().map((row) => ({
    id: row.id,
    authorId: row.author_id,
    authorName: row.author_name,
    kind: row.kind,
    text: row.text,
    attachment: row.attachment,
    createdAt: row.created_at,
  }));
}

async function sendWelcome(ws, user) {
  const danmaku = room.mediaId ? await getDanmakuHistory(room.mediaId) : [];
  const chat = await getRecentChat(50);
  send(ws, {
    type: "welcome",
    clientId: user.id,
    user: { id: user.id, name: user.name },
    online: onlineList(),
    roomState: buildRoomState(),
    danmaku,
    chat,
    game: gameStateForUser(user.id),
    serverTimeMs: Date.now(),
  });
}

function broadcastGameState() {
  for (const client of clients) {
    send(client.ws, { type: "game:state", state: gameStateForUser(client.userId) });
  }
}

async function handleRoomCommand(client, msg, now) {
  const { ws, userId } = client;
  if (userId !== room.hostId) {
    roomError(ws, "NOT_HOST", "只有房主可以控制播放");
    return;
  }
  if (msg.expectedRevision !== room.revision) {
    roomError(ws, "REVISION_CONFLICT", "状态已变化，已同步最新状态");
    send(ws, { type: "room:state", ...buildRoomState(now) });
    return;
  }
  const action = msg.action;
  if (action === "play") {
    const pos = currentPosition(now);
    room.positionMs =
      msg.restart || (room.mediaDurationMs && pos >= room.mediaDurationMs - 500) ? 0 : pos;
    room.playing = true;
    room.anchorServerTimeMs = now;
  } else if (action === "pause") {
    room.positionMs = currentPosition(now);
    room.playing = false;
    room.anchorServerTimeMs = now;
  } else if (action === "seek") {
    const pos = Number(msg.positionMs);
    if (!Number.isFinite(pos)) {
      roomError(ws, "INVALID_SEEK", "无效的进度位置");
      return;
    }
    room.positionMs = clamp(pos, 0, room.mediaDurationMs || 24 * 3600 * 1000);
    room.anchorServerTimeMs = now;
  } else if (action === "rate") {
    const rate = Number(msg.rate);
    if (!Number.isFinite(rate)) {
      roomError(ws, "INVALID_RATE", "无效的播放速度");
      return;
    }
    room.positionMs = currentPosition(now);
    room.anchorServerTimeMs = now;
    room.playbackRate = clamp(rate, 0.5, 2);
  } else if (action === "media") {
    const media = msg.media || {};
    if (!media.id) {
      roomError(ws, "INVALID_MEDIA", "缺少媒体信息");
      return;
    }
    room.mediaId = String(media.id);
    room.mediaType = media.type === "music" ? "music" : "movie";
    room.mediaTitle = cleanText(media.title).slice(0, 200) || "未命名";
    room.mediaArtist = media.artist ? cleanText(media.artist).slice(0, 200) : null;
    room.mediaDurationMs = Number(media.durationMs) > 0 ? Number(media.durationMs) : null;
    room.positionMs = 0;
    room.playing = false;
    room.playbackRate = 1;
    room.anchorServerTimeMs = now;
  } else {
    roomError(ws, "UNKNOWN_ACTION", `未知操作: ${String(action)}`);
    return;
  }
  room.revision += 1;
  await saveRoom();
  broadcast({
    type: "room:state",
    ...buildRoomState(now),
    commandId: msg.commandId ?? null,
    ackClientId: userId,
  });
  if (action === "media") {
    const items = await getDanmakuHistory(room.mediaId);
    broadcast({ type: "danmaku:history", mediaId: room.mediaId, items });
  }
}

async function handleDanmakuSend(client, msg, now) {
  const { ws, userId, name } = client;
  const text = cleanText(msg.text);
  if (text.length < 1 || text.length > 60) {
    roomError(ws, "INVALID_DANMAKU", "弹幕需要 1–60 个字");
    return;
  }
  if (!room.mediaId) {
    roomError(ws, "NO_MEDIA", "当前没有正在播放的媒体");
    return;
  }
  const positionMs = Number(msg.positionMs);
  if (!Number.isFinite(positionMs)) {
    roomError(ws, "INVALID_DANMAKU", "弹幕缺少有效的播放时间点");
    return;
  }
  const color =
    typeof msg.color === "string" && /^#[0-9a-fA-F]{6}$/.test(msg.color) ? msg.color : "#ffffff";
  const times = (danmakuTimes.get(userId) || []).filter((t) => now - t < 60_000);
  if (times.length >= 30) {
    roomError(ws, "RATE_LIMITED", "弹幕发得太快了，稍后再试");
    return;
  }
  times.push(now);
  danmakuTimes.set(userId, times);

  const max = room.mediaDurationMs || 24 * 3600 * 1000;
  const pos = Math.round(clamp(positionMs, 0, max));
  const r = await query(
    "insert into danmaku(media_id, author_id, author_name, text, position_ms, color) values($1,$2,$3,$4,$5,$6) returning id, created_at",
    [room.mediaId, userId, name, text, pos, color],
  );
  const item = {
    id: r.rows[0].id,
    mediaId: room.mediaId,
    authorId: userId,
    authorName: name,
    text,
    positionMs: pos,
    color,
    createdAt: r.rows[0].created_at,
  };
  broadcast({ type: "danmaku:new", item });
}

async function handleChatSend(client, msg) {
  const { ws, userId, name } = client;
  const kind = msg.kind === "image" ? "image" : msg.kind === "audio" ? "audio" : "text";
  const text = cleanText(msg.text).slice(0, 2000);
  const attachment =
    typeof msg.attachment === "string" && msg.attachment.startsWith("/uploads/")
      ? msg.attachment.slice(0, 300)
      : null;
  if (kind === "text" && !text) {
    roomError(ws, "INVALID_CHAT", "消息不能为空");
    return;
  }
  if ((kind === "image" || kind === "audio") && !attachment) {
    roomError(ws, "INVALID_CHAT", `${kind === "image" ? "图片" : "语音"}消息缺少附件`);
    return;
  }
  const r = await query(
    "insert into messages(author_id, kind, text, attachment) values($1,$2,$3,$4) returning id, created_at",
    [userId, kind, text || null, attachment],
  );
  const clientId = typeof msg.clientId === "string" ? msg.clientId.slice(0, 48) : null;
  const message = {
    id: r.rows[0].id,
    authorId: userId,
    authorName: name,
    kind,
    text: text || null,
    attachment,
    createdAt: r.rows[0].created_at,
    ...(clientId ? { clientId } : {}),
  };
  broadcast({ type: "chat:new", message });
  try {
    const partner = (
      await query("select id from users where id <> $1 order by created_at asc limit 1", [userId])
    ).rows[0];
    if (partner && !online.has(partner.id)) {
      notifyPartner(userId, {
        title: "双人小窝 · 新消息",
        body:
          message.kind === "text"
            ? (message.text || "").slice(0, 80)
            : message.kind === "image"
              ? "[图片]"
              : "[语音]",
        url: "/",
        tag: "chat",
      }).catch(() => {});
    }
  } catch {
    /* 推送失败不影响聊天 */
  }
}

async function handleMessage(client, msg, now) {
  const { ws, userId, name } = client;
  switch (msg.type) {
    case "sync:ping":
      send(ws, { type: "sync:pong", t0: Number(msg.t0) || now, tServer: now });
      break;
    case "room:command":
      await handleRoomCommand(client, msg, now);
      break;
    case "danmaku:send":
      await handleDanmakuSend(client, msg, now);
      break;
    case "danmaku:history": {
      const mediaId = String(msg.mediaId || room.mediaId || "");
      const items = await getDanmakuHistory(mediaId);
      send(ws, { type: "danmaku:history", mediaId, items });
      break;
    }
    case "chat:send":
      await handleChatSend(client, msg);
      break;
    case "player:buffer": {
      // 观影缓冲状态：客户端在 waiting/stalled 时上报，服务端原样广播给同房间所有人（不落库）。
      // 房主端据此自动暂停并在双方缓冲完成后恢复，避免一方卡顿后越拖越远、反复 seek。
      broadcast({
        type: "player:buffer",
        userId,
        name,
        buffering: Boolean(msg.buffering),
        at: now,
      });
      break;
    }
    case "game:action": {
      const result = await handleGameAction({ id: userId, name }, msg);
      if (result.error) {
        roomError(ws, "GAME_ERROR", result.error);
      } else {
        broadcastGameState();
      }
      break;
    }
    case "call:invite": {
      if (online.size < 2) {
        send(ws, {
          type: "call:error",
          code: "PARTNER_OFFLINE",
          message: "对方不在线，暂时无法通话",
        });
        break;
      }
      sendToOthers(userId, { ...msg, from: { id: userId, name } }, ws);
      break;
    }
    case "call:accept":
    case "call:reject":
    case "call:cancel":
    case "call:hangup":
    case "call:offer":
    case "call:answer":
    case "call:ice":
    case "call:screen":
      sendToOthers(userId, { ...msg, from: { id: userId, name } }, ws);
      break;
    default:
      break;
  }
}

export function attachWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });

  server.on("upgrade", async (req, socket, head) => {
    try {
      const url = new URL(req.url || "/", "http://localhost");
      if (url.pathname !== "/ws") {
        socket.destroy();
        return;
      }
      const token = url.searchParams.get("token") || extractToken(req);
      const user = await getUserByToken(token);
      if (!user) {
        socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req, user));
    } catch {
      socket.destroy();
    }
  });

  wss.on("connection", (ws, _req, user) => {
    const client = { ws, userId: user.id, name: user.name };
    clients.add(client);
    let entry = online.get(user.id);
    if (!entry) {
      entry = { user: { id: user.id, name: user.name }, sockets: new Set() };
      online.set(user.id, entry);
    }
    entry.sockets.add(ws);
    ws.isAlive = true;
    ws.on("pong", () => {
      ws.isAlive = true;
    });

    (async () => {
      if (!room.hostId || !online.has(room.hostId)) {
        const changed = room.hostId !== user.id;
        room.hostId = user.id;
        if (changed) {
          await saveRoom();
          broadcast({ type: "host:changed", hostId: room.hostId });
          broadcast({ type: "room:state", ...buildRoomState() });
        }
      }
      await sendWelcome(ws, user);
      broadcast({ type: "presence", online: onlineList() });
      broadcast(
        { type: "peer:join", peer: { id: user.id, name: user.name }, online: onlineList() },
        ws,
      );
    })().catch((err) => console.error("[ws] init failed:", err.message));

    ws.on("message", async (raw) => {
      const now = Date.now();
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== "string") return;
      try {
        await handleMessage(client, msg, now);
      } catch (err) {
        console.error("[ws] message failed:", msg.type, err.message);
        roomError(ws, "SERVER_ERROR", "服务端处理失败，请重试");
      }
    });

    ws.on("close", () => {
      clients.delete(client);
      const current = online.get(user.id);
      if (current) {
        current.sockets.delete(ws);
        if (current.sockets.size === 0) online.delete(user.id);
      }
      (async () => {
        if (room.hostId === user.id && !online.has(user.id)) {
          const next = online.keys().next().value ?? null;
          room.hostId = next;
          await saveRoom();
          broadcast({ type: "host:changed", hostId: room.hostId });
          broadcast({ type: "room:state", ...buildRoomState() });
        }
        broadcast({ type: "presence", online: onlineList() });
        broadcast({ type: "peer:leave", peerId: user.id, online: onlineList() });
      })().catch(() => {});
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

  return {
    wss,
    close: () => {
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}

export function notifyAll(payload) {
  broadcast(payload);
}

export function getOnlineUsers() {
  return onlineList();
}
