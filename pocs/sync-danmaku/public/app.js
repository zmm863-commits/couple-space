// 双人小窝 · Phase 0 POC 客户端
// 负责：连接房间、按服务端权威快照同步 <video>、渲染/发送时间轴弹幕。
const params = new URLSearchParams(location.search);
const ROOM_ID = (params.get("room") || "home").slice(0, 40);
const NAME = (params.get("name") || "").trim() || `访客${Math.floor(1000 + Math.random() * 9000)}`;
const MEDIA_DURATION_MS = 60_000;
const DANMAKU_TRAVEL_MS = 8000;
const TRACK_HEIGHT = 34;

const els = {
  video: document.getElementById("video"),
  layer: document.getElementById("danmakuLayer"),
  stageHint: document.getElementById("stageHint"),
  playBtn: document.getElementById("playBtn"),
  seekBar: document.getElementById("seekBar"),
  timeLabel: document.getElementById("timeLabel"),
  danmakuToggle: document.getElementById("danmakuToggle"),
  soundBtn: document.getElementById("soundBtn"),
  input: document.getElementById("danmakuInput"),
  sendBtn: document.getElementById("sendBtn"),
  colorRow: document.getElementById("colorRow"),
  history: document.getElementById("historyList"),
  count: document.getElementById("danmakuCount"),
  conn: document.getElementById("connStatus"),
  role: document.getElementById("roleStatus"),
  peers: document.getElementById("peersMeta"),
  clockOffset: document.getElementById("clockOffset"),
  syncDiff: document.getElementById("syncDiff"),
  hint: document.getElementById("controlHint"),
};

const state = {
  ws: null,
  connected: false,
  clientId: null,
  roomState: null,
  serverOffsetMs: 0,
  offsetBest: null,
  peers: [],
  danmaku: [],
  shown: new Set(),
  active: [],
  color: "#ffffff",
  nextTrack: 0,
  draggingSeek: false,
  lastVideoMs: 0,
  hintTimer: null,
  pingTimer: null,
};

function send(payload) {
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(payload));
  }
}

function setConn(text, cls) {
  els.conn.textContent = text;
  els.conn.className = `pill ${cls}`;
}

function formatTime(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(total / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function serverNow() {
  return Date.now() + state.serverOffsetMs;
}

function computeTargetMs(s) {
  if (!s) return 0;
  if (!s.playing) return s.positionMs;
  return Math.min(
    MEDIA_DURATION_MS,
    s.positionMs + (serverNow() - s.anchorServerTimeMs) * (s.playbackRate || 1),
  );
}

function flashHint(text, durationMs = 2600) {
  clearTimeout(state.hintTimer);
  els.hint.textContent = text;
  els.hint.style.color = "#fbbf24";
  state.hintTimer = setTimeout(() => {
    els.hint.style.color = "";
    updateRoleUi();
  }, durationMs);
}

// —— WebSocket 连接与重连 ——
function connect() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${proto}//${location.host}/ws`);
  state.ws = ws;
  setConn("连接中…", "pill-off");

  ws.addEventListener("open", () => {
    state.connected = true;
    setConn("已连接", "pill-on");
    send({ type: "hello", name: NAME, roomId: ROOM_ID });
    syncClock();
    clearInterval(state.pingTimer);
    state.pingTimer = setInterval(syncClock, 10_000);
  });

  ws.addEventListener("message", (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    handleMessage(msg);
  });

  ws.addEventListener("close", () => {
    state.connected = false;
    clearInterval(state.pingTimer);
    setConn("已断开，重连中…", "pill-off");
    updateRoleUi();
    setTimeout(connect, 1500);
  });

  ws.addEventListener("error", () => ws.close());
}

function syncClock() {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
  send({ type: "sync:ping", t0: Date.now() });
}

function handleMessage(msg) {
  switch (msg.type) {
    case "welcome": {
      state.clientId = msg.clientId;
      state.peers = msg.peers || [];
      state.roomState = msg.snapshot;
      state.danmaku = Array.isArray(msg.danmaku) ? msg.danmaku : [];
      state.shown.clear();
      clearActive();
      state.lastVideoMs = els.video.currentTime * 1000;
      renderPeers();
      renderHistory();
      applyRoomState(msg.snapshot, true);
      break;
    }
    case "room:state":
      state.roomState = msg;
      applyRoomState(msg, false);
      break;
    case "room:error":
      flashHint(msg.message || msg.code);
      break;
    case "host:changed":
      if (state.roomState) state.roomState.hostId = msg.hostId;
      updateRoleUi();
      break;
    case "peer:join":
    case "peer:leave":
      state.peers = msg.peers || state.peers;
      renderPeers();
      break;
    case "danmaku:new": {
      const item = msg.item;
      if (!item) break;
      state.danmaku.push(item);
      if (state.danmaku.length > 5000) state.danmaku.shift();
      renderHistory();
      const nowVideoMs = els.video.currentTime * 1000;
      if (Math.abs(nowVideoMs - item.positionMs) < 2000) {
        spawnDanmaku(item, Math.max(0, nowVideoMs - 600));
      }
      break;
    }
    case "danmaku:history":
      state.danmaku = msg.items || [];
      renderHistory();
      break;
    case "sync:pong": {
      const t1 = Date.now();
      const rtt = t1 - msg.t0;
      const offset = msg.tServer - (msg.t0 + t1) / 2;
      if (!state.offsetBest || rtt <= state.offsetBest.rtt) {
        state.offsetBest = { rtt, offset };
      }
      state.serverOffsetMs = state.offsetBest.offset;
      els.clockOffset.textContent = String(Math.round(state.serverOffsetMs));
      break;
    }
    case "error":
      console.warn("[server error]", msg.code, msg.message);
      break;
    default:
      break;
  }
}

// —— 播放同步 ——
function seekVideoTo(ms) {
  const video = els.video;
  const seconds = Math.max(0, Math.min(MEDIA_DURATION_MS, ms)) / 1000;
  if (video.readyState >= 1) {
    try {
      video.currentTime = seconds;
    } catch {
      /* 忽略元数据未就绪时的赋值失败 */
    }
  } else {
    video.addEventListener(
      "loadedmetadata",
      () => {
        try {
          video.currentTime = seconds;
        } catch {
          /* 同上 */
        }
      },
      { once: true },
    );
  }
}

function correctDrift(targetMs, baseRate) {
  const video = els.video;
  if (video.readyState < 1 || state.draggingSeek) return;
  const currentMs = video.currentTime * 1000;
  const diff = targetMs - currentMs;
  els.syncDiff.textContent = String(Math.round(diff));
  if (Math.abs(diff) > 1000) {
    // 偏差超过 1 秒：直接跳转到目标位置
    try {
      video.currentTime = Math.max(0, targetMs) / 1000;
    } catch {
      /* 忽略 */
    }
    video.playbackRate = baseRate;
  } else if (Math.abs(diff) > 200) {
    // 200ms–1s：微调播放速度追上去
    video.playbackRate = diff > 0 ? baseRate * 1.08 : baseRate * 0.92;
  } else {
    video.playbackRate = baseRate;
  }
}

function applyRoomState(s, isWelcome) {
  if (!s) return;
  updateRoleUi();
  const video = els.video;
  const rate = s.playbackRate || 1;
  if (Math.abs(video.playbackRate - rate) > 0.001) video.playbackRate = rate;

  if (s.playing) {
    if (video.paused) {
      const p = video.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          els.stageHint.textContent = "浏览器阻止了自动播放，点一下页面再试";
          els.stageHint.classList.add("show");
        });
      }
    }
  } else if (!video.paused) {
    video.pause();
  }

  if (isWelcome || !s.playing) {
    const targetMs = computeTargetMs(s);
    if (Math.abs(video.currentTime * 1000 - targetMs) > 150) seekVideoTo(targetMs);
  } else {
    correctDrift(computeTargetMs(s), rate);
  }
  updateControls();
}

function updateControls() {
  const s = state.roomState;
  const playing = Boolean(s && s.playing);
  els.playBtn.textContent = playing ? "暂停" : "播放";
  if (s) {
    els.seekBar.max = String(MEDIA_DURATION_MS);
    if (!state.draggingSeek) {
      els.seekBar.value = String(Math.round(els.video.currentTime * 1000));
    }
  }
  const label = `${formatTime(els.video.currentTime * 1000)} / ${formatTime(MEDIA_DURATION_MS)}`;
  if (els.timeLabel.textContent !== label) els.timeLabel.textContent = label;
  if (playing) {
    els.stageHint.classList.remove("show");
  } else if (s) {
    els.stageHint.classList.add("show");
    els.stageHint.textContent =
      els.video.currentTime * 1000 > MEDIA_DURATION_MS - 500 ? "已播完" : "已暂停";
  }
}

function updateRoleUi() {
  const s = state.roomState;
  if (!state.connected || !s) {
    els.role.textContent = "…";
    els.role.className = "pill";
    els.playBtn.disabled = true;
    els.seekBar.disabled = true;
    els.hint.textContent = "连接中…";
    return;
  }
  const isHost = s.hostId === state.clientId;
  els.role.textContent = isHost ? "房主 · 可控制播放" : "跟随者 · 自动同步";
  els.role.className = isHost ? "pill pill-host" : "pill pill-follow";
  els.playBtn.disabled = !isHost;
  els.seekBar.disabled = !isHost;
  els.hint.textContent = isHost
    ? "你是房主：播放、暂停、拖动进度都会实时同步给对方。"
    : "你正在跟随房主：播放进度自动对齐，偏差大时直接跳转、小时微调速度。";
  updateControls();
}

function sendCommand(action, extra = {}) {
  const s = state.roomState;
  if (!s) return;
  if (s.hostId !== state.clientId) {
    flashHint("只有房主可以控制播放");
    return;
  }
  send({
    type: "room:command",
    commandId: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    expectedRevision: s.revision,
    action,
    ...extra,
  });
}

// —— 弹幕 ——
function clearActive() {
  for (const d of state.active) d.el.remove();
  state.active = [];
}

function spawnDanmaku(item, startMs) {
  if (state.shown.has(item.id)) return;
  state.shown.add(item.id);
  if (!els.danmakuToggle.checked) return;
  const el = document.createElement("div");
  el.className = "danmaku";
  el.textContent = item.text;
  el.style.color = item.color || "#ffffff";
  els.layer.appendChild(el);
  const layerHeight = els.layer.clientHeight || 300;
  const tracks = Math.max(2, Math.floor(layerHeight / TRACK_HEIGHT));
  const track = state.nextTrack++ % tracks;
  el.style.top = `${8 + track * TRACK_HEIGHT}px`;
  const width = el.offsetWidth;
  state.active.push({ item, el, startMs, width });
}

function renderHistory() {
  els.count.textContent = String(state.danmaku.length);
  const items = state.danmaku.slice(-60).reverse();
  if (items.length === 0) {
    const li = document.createElement("li");
    li.className = "history-empty";
    li.textContent = "还没有弹幕，发一条试试～";
    els.history.replaceChildren(li);
    return;
  }
  els.history.replaceChildren(
    ...items.map((item) => {
      const li = document.createElement("li");
      li.className = "history-item";
      const time = document.createElement("span");
      time.className = "history-time";
      time.textContent = formatTime(item.positionMs);
      const name = document.createElement("span");
      name.className = "history-name";
      name.textContent = `${item.name}：`;
      const text = document.createElement("span");
      text.className = "history-text";
      text.textContent = item.text;
      if (item.color) text.style.color = item.color;
      li.append(time, name, text);
      return li;
    }),
  );
}

function renderPeers() {
  els.peers.textContent = `${state.peers.length} 人在线`;
}

function sendDanmaku() {
  const text = els.input.value.trim();
  if (!text) return;
  if (!state.connected) {
    flashHint("尚未连接，无法发送");
    return;
  }
  const positionMs = Math.round(els.video.currentTime * 1000);
  send({ type: "danmaku:send", text, positionMs, color: state.color });
  els.input.value = "";
}

// —— 逐帧循环：触发到点弹幕、移动弹幕、刷新时间 ——
function tick() {
  const videoMs = els.video.currentTime * 1000;
  if (els.danmakuToggle.checked && state.roomState) {
    for (const item of state.danmaku) {
      if (state.shown.has(item.id)) continue;
      if (item.positionMs > state.lastVideoMs && item.positionMs <= videoMs) {
        spawnDanmaku(item, item.positionMs);
      }
    }
  }
  state.lastVideoMs = videoMs;

  const layerWidth = els.layer.clientWidth || 1;
  for (let i = state.active.length - 1; i >= 0; i--) {
    const d = state.active[i];
    const elapsed = videoMs - d.startMs;
    if (elapsed < 0) continue;
    if (elapsed > DANMAKU_TRAVEL_MS) {
      d.el.remove();
      state.active.splice(i, 1);
      continue;
    }
    const x = layerWidth - (elapsed / DANMAKU_TRAVEL_MS) * (layerWidth + d.width);
    d.el.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
  }

  updateControls();
  requestAnimationFrame(tick);
}

// —— 事件绑定 ——
els.playBtn.addEventListener("click", () => {
  const s = state.roomState;
  if (!s) return;
  sendCommand(s.playing ? "pause" : "play");
});

els.seekBar.addEventListener("input", () => {
  state.draggingSeek = true;
  els.timeLabel.textContent = `${formatTime(Number(els.seekBar.value))} / ${formatTime(MEDIA_DURATION_MS)}`;
});

els.seekBar.addEventListener("change", () => {
  state.draggingSeek = false;
  sendCommand("seek", { positionMs: Number(els.seekBar.value) });
});

els.danmakuToggle.addEventListener("change", () => {
  if (!els.danmakuToggle.checked) clearActive();
});

els.soundBtn.addEventListener("click", () => {
  els.video.muted = !els.video.muted;
  els.soundBtn.textContent = els.video.muted ? "开启声音" : "静音";
});

els.sendBtn.addEventListener("click", sendDanmaku);
els.input.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    sendDanmaku();
  }
});

els.colorRow.addEventListener("click", (event) => {
  const btn = event.target.closest(".color-dot");
  if (!btn) return;
  state.color = btn.dataset.color || "#ffffff";
  for (const dot of els.colorRow.querySelectorAll(".color-dot")) {
    dot.classList.toggle("active", dot === btn);
  }
});

els.video.addEventListener("loadedmetadata", () => {
  if (state.roomState) {
    const targetMs = computeTargetMs(state.roomState);
    if (Math.abs(els.video.currentTime * 1000 - targetMs) > 150) seekVideoTo(targetMs);
  }
});

els.video.addEventListener("seeked", () => {
  clearActive();
  state.shown.clear();
  state.lastVideoMs = els.video.currentTime * 1000;
});

els.video.addEventListener("play", updateControls);
els.video.addEventListener("pause", updateControls);
els.video.addEventListener("ended", updateControls);

// 每 500ms 做一次漂移校准（播放中）
setInterval(() => {
  const s = state.roomState;
  if (!s || !s.playing || !state.connected) return;
  if (els.video.readyState < 1) return;
  correctDrift(computeTargetMs(s), s.playbackRate || 1);
}, 500);

renderHistory();
updateRoleUi();
connect();
requestAnimationFrame(tick);
