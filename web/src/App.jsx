// SPDX-License-Identifier: AGPL-3.0-only
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { api, getToken, setToken, wsUrl } from "./api.js";
import Login from "./components/Login.jsx";
import Cinema from "./components/Cinema.jsx";
import CallOverlay from "./CallOverlay.jsx";
import { callBus } from "./callBus.js";
import { Petals } from "./components/Decor.jsx";
import { getPushStatus, enablePush, disablePush, sendTestPush } from "./push.js";

// 非首屏 tab 与较重浮层按需加载（代码分割）：登录/首屏只加载主壳 + 一起看
const Chat = lazy(() => import("./components/Chat.jsx"));
const Games = lazy(() => import("./components/Games.jsx"));
const Downloads = lazy(() => import("./components/Downloads.jsx"));
const Memories = lazy(() => import("./components/Memories.jsx"));
const SootheLayer = lazy(() => import("./components/Soothe.jsx"));

const THEME_KEY = "couple_theme";

function getInitialTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "sweet";
  } catch {
    return "sweet";
  }
}

const TABS = [
  { id: "cinema", label: "一起看", icon: "cinema" },
  { id: "music", label: "一起听", icon: "music" },
  { id: "chat", label: "聊天", icon: "chat" },
  { id: "games", label: "游戏", icon: "games" },
  { id: "memories", label: "回忆", icon: "memories" },
  { id: "downloads", label: "下载", icon: "downloads" },
];

// 底部导航用的线性 SVG 图标（统一 stroke 风格，移动端 Dock 与桌面 tab 共用）
const TAB_ICON_PATHS = {
  cinema: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3.2" />
      <path d="M10 9.3v5.4l4.6-2.7z" fill="currentColor" stroke="none" />
    </>
  ),
  music: (
    <>
      <path d="M9 18V6.5l10-2v11" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="16.5" cy="15.5" r="2.5" />
    </>
  ),
  chat: (
    <>
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7A2.5 2.5 0 0 1 17.5 16H10l-4.5 3.5V16H6.5A2.5 2.5 0 0 1 4 13.5z" />
      <path d="M8.5 9.5h7M8.5 12.5h4" />
    </>
  ),
  games: (
    <>
      <path d="M7 8h10a4 4 0 0 1 3.9 4.9l-.8 3.4a2.4 2.4 0 0 1-4.2 1L14 15h-4l-1.9 2.3a2.4 2.4 0 0 1-4.2-1l-.8-3.4A4 4 0 0 1 7 8z" />
      <path d="M8 11v2.4M6.8 12.2h2.4M15.4 11.4h.01M17.4 13.2h.01" />
    </>
  ),
  memories: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="3.2" />
      <circle cx="8.6" cy="9.6" r="1.3" />
      <path d="M4.5 16.5l4.2-3.7 3.1 2.6 2.6-2.1 4.6 3.4" />
    </>
  ),
  downloads: (
    <>
      <path d="M12 4v10.5M8 11l4 4 4-4" />
      <path d="M5 19.5h14" />
    </>
  ),
};

function TabIcon({ name }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {TAB_ICON_PATHS[name] || null}
    </svg>
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState(null);
  const [partner, setPartner] = useState(null);
  const [tab, setTab] = useState("cinema");
  const [theme, setTheme] = useState(getInitialTheme);
  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === "sweet" ? "dark" : "sweet"));
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* 隐私模式等忽略 */
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "sweet" ? "#fff8f3" : "#0b0d14");
  }, [theme]);

  const [unread, setUnread] = useState(0);
  const [memoriesUnread, setMemoriesUnread] = useState(0);
  const [memoriesTick, setMemoriesTick] = useState(0);
  const [connected, setConnected] = useState(false);
  const [online, setOnline] = useState([]);
  const [bufferStates, setBufferStates] = useState({});
  const [roomState, setRoomState] = useState(null);
  const [danmaku, setDanmaku] = useState([]);
  const [chat, setChat] = useState([]);
  const [game, setGame] = useState(null);
  const [media, setMedia] = useState({ items: [], loading: true, error: null });
  const [clockOffset, setClockOffset] = useState(0);
  const [netRtt, setNetRtt] = useState(null);
  const [toast, setToast] = useState("");
  const [mediaTick, setMediaTick] = useState(0);
  const [pushState, setPushState] = useState({ supported: false, subscribed: false, permission: "default", secure: false });
  const [sootheCards, setSootheCards] = useState([]);
  const [sootheOpen, setSootheOpen] = useState(false);

  const wsRef = useRef(null);
  const roomRef = useRef(null);
  const tabRef = useRef("cinema");
  const offsetBestRef = useRef(null);
  const clockSamplesRef = useRef([]);
  const toastTimer = useRef(null);

  const showToast = useCallback((text) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3200);
  }, []);

  const loadMedia = useCallback(async () => {
    setMedia((prev) => ({ ...prev, loading: true }));
    try {
      const data = await api("/api/media");
      setMedia({ items: data.items || [], loading: false, error: data.error || null });
    } catch (err) {
      setMedia({ items: [], loading: false, error: err.message });
    }
  }, []);

  // 系统通知状态（Web Push：需要 HTTPS 访问）
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    getPushStatus()
      .then((state) => {
        if (!cancelled) setPushState(state);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user]);

  const togglePush = useCallback(async () => {
    try {
      if (pushState.subscribed) {
        await disablePush();
        setPushState(await getPushStatus());
        showToast("已关闭系统通知");
        return;
      }
      if (!window.isSecureContext) {
        showToast("系统通知需要 HTTPS 访问（请用 https:// 域名打开）");
        return;
      }
      await enablePush();
      setPushState(await getPushStatus());
      showToast("通知已开启，正在发送测试通知…");
      const result = await sendTestPush().catch(() => null);
      if (result && result.sent === 0) {
        showToast("通知已开启（测试推送暂未送达，请检查系统通知权限）");
      }
    } catch (err) {
      showToast(err.message);
    }
  }, [pushState.subscribed, showToast]);

  // 启动：检查本地登录态
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!getToken()) {
        setBooting(false);
        return;
      }
      try {
        const data = await api("/api/auth/me");
        if (cancelled) return;
        setUser(data.user);
        setPartner(data.partner);
      } catch {
        setToken("");
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);

  useEffect(() => {
    if (user) loadMedia();
  }, [user, loadMedia, mediaTick]);

  const send = useCallback(
    (payload) => {
      const ws = wsRef.current;
      if (!(ws && ws.readyState === WebSocket.OPEN)) {
        showToast("连接已断开，正在重连…");
        return false;
      }
      // 聊天乐观发送：本地立即出现气泡（发送中…），服务端广播回来时用 clientId 对账替换
      if (payload && payload.type === "chat:send" && user) {
        const clientId = String(
          payload.clientId || `c-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        ).slice(0, 48);
        const optimistic = {
          id: `pending-${clientId}`,
          clientId,
          pending: true,
          authorId: user.id,
          authorName: user.name,
          kind: payload.kind === "image" ? "image" : payload.kind === "audio" ? "audio" : "text",
          text: typeof payload.text === "string" ? payload.text : "",
          attachment: payload.attachment || null,
          createdAt: new Date().toISOString(),
        };
        setChat((prev) => [
          ...prev.filter((m) => !(m.clientId && m.clientId === clientId)),
          optimistic,
        ]);
        setTimeout(() => {
          setChat((prev) =>
            prev.map((m) => (m.id === optimistic.id && m.pending ? { ...m, pending: false, failed: true } : m)),
          );
        }, 12000);
        ws.send(JSON.stringify({ ...payload, clientId }));
        return true;
      }
      ws.send(JSON.stringify(payload));
      return true;
    },
    [showToast, user],
  );

  const sendCommand = useCallback(
    (action, extra = {}) => {
      const s = roomRef.current;
      if (!s) return;
      if (s.hostId !== user?.id) {
        showToast("只有房主可以控制播放");
        return;
      }
      send({
        type: "room:command",
        commandId: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        expectedRevision: s.revision,
        action,
        ...extra,
      });
    },
    [send, user, showToast],
  );

  // WebSocket 连接与消息处理
  useEffect(() => {
    if (!user) return undefined;
    let closed = false;
    let retryTimer = null;
    let pingTimer = null;
    let retryCount = 0;
    let burstTimers = [];
    clockSamplesRef.current = [];

    const handleMessage = (msg) => {
      switch (msg.type) {
        case "welcome":
          api("/api/soothe")
            .then((d) => setSootheCards(d.items || []))
            .catch(() => {});
          roomRef.current = msg.roomState;
          setRoomState(msg.roomState);
          setDanmaku(msg.danmaku || []);
          setChat(msg.chat || []);
          setGame(msg.game || null);
          setOnline(msg.online || []);
          setBufferStates({});
          if (typeof msg.serverTimeMs === "number" && !clockSamplesRef.current.length) {
            // 首包只有单向延迟误差，先作临时偏移；sync:pong 的首批样本（min-RTT）到达后替换
            const provisional = msg.serverTimeMs - Date.now();
            offsetBestRef.current = { rtt: Infinity, off: provisional };
            setClockOffset(provisional);
          }
          break;
        case "room:state":
          roomRef.current = msg;
          setRoomState(msg);
          break;
        case "danmaku:new":
          setDanmaku((prev) => [...prev, msg.item]);
          break;
        case "danmaku:history":
          setDanmaku(msg.items || []);
          break;
        case "chat:new": {
          const incoming = msg.message;
          setChat((prev) => {
            const idx = incoming?.clientId
              ? prev.findIndex((m) => m.clientId && m.clientId === incoming.clientId)
              : -1;
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = incoming;
              return next;
            }
            if (incoming && prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
          if (tabRef.current !== "chat") setUnread((n) => n + 1);
          break;
        }
        case "game:state":
          setGame(msg.state || null);
          break;
        case "photo:new":
        case "photo:removed":
        case "photo:like":
        case "photo:comment":
          setMemoriesTick((n) => n + 1);
          if (
            msg.type === "photo:new" &&
            tabRef.current !== "memories" &&
            msg.photo?.authorId !== user?.id
          ) {
            setMemoriesUnread((n) => n + 1);
          }
          break;
        case "couple:changed":
          setMemoriesTick((n) => n + 1);
          break;
        case "soothe:new":
        case "soothe:update": {
          setSootheCards((prev) => {
            const exists = prev.some((c) => c.id === msg.card.id);
            return exists ? prev.map((c) => (c.id === msg.card.id ? msg.card : c)) : [msg.card, ...prev];
          });
          if (msg.type === "soothe:new" && msg.card.fromId === user?.id) {
            showToast("台阶卡已送出，等她的回应 💌");
          }
          if (msg.type === "soothe:update" && msg.card.fromId === user?.id) {
            const notes = {
              more: "她还在生气，但愿意再给你一次机会——继续哄哄她 🥺",
              soft: "她回了「勉强原谅你」😌 快谢谢她，好好表现！",
              love: "她回「好啦，不气了」💗 和好啦！",
            };
            showToast(notes[msg.card.reaction] || "她回应了你的台阶卡");
          }
          break;
        }
        case "player:buffer":
          setBufferStates((prev) => ({
            ...prev,
            [msg.userId]: {
              buffering: Boolean(msg.buffering),
              at: Number(msg.at) || Date.now(),
              name: msg.name || "",
            },
          }));
          break;
        case "presence":
        case "peer:join":
        case "peer:leave": {
          const list = msg.online || [];
          setOnline(list);
          const ids = new Set(list.map((o) => String(o.id)));
          setBufferStates((prev) => {
            let changed = false;
            const next = {};
            for (const [id, st] of Object.entries(prev)) {
              if (ids.has(String(id))) next[id] = st;
              else changed = true;
            }
            return changed ? next : prev;
          });
          break;
        }
        case "host:changed":
          setRoomState((prev) => {
            const next = prev ? { ...prev, hostId: msg.hostId } : prev;
            roomRef.current = next;
            return next;
          });
          break;
        case "room:error":
          showToast(msg.message || msg.code);
          break;
        case "sync:pong": {
          const t0 = Number(msg.t0);
          const tServer = Number(msg.tServer);
          const t1 = Date.now();
          if (!Number.isFinite(t0) || !Number.isFinite(tServer)) break;
          const rtt = Math.max(0, t1 - t0);
          const off = tServer - (t0 + t1) / 2;
          if (!Number.isFinite(off) || rtt > 5000) break;
          // 连续时钟同步（类 Cristian/NTP 思路）：保留 120s 窗口内的最近样本，取 RTT 最小者，
          // 抵消单向延迟对称性的误差；每 5s 一次，连接建立时连发 3 次快速收敛。
          const now = Date.now();
          const samples = clockSamplesRef.current.filter((x) => now - x.at < 120000 && x.rtt < 5000);
          samples.push({ rtt, off, at: now });
          if (samples.length > 10) samples.splice(0, samples.length - 10);
          clockSamplesRef.current = samples;
          let best = samples[0];
          for (const x of samples) if (x.rtt <= best.rtt) best = x;
          const prevBest = offsetBestRef.current;
          offsetBestRef.current = best;
          // 迟滞：偏移/延迟变化 <3ms 不触发 App 重渲染
          if (!prevBest || Math.abs(prevBest.off - best.off) > 3) setClockOffset(best.off);
          if (!prevBest || Math.abs((prevBest.rtt ?? 0) - best.rtt) >= 3) setNetRtt(Math.round(best.rtt));
          break;
        }
        default:
          if (typeof msg.type === "string" && msg.type.startsWith("call:")) {
            callBus.emit(msg);
          }
          break;
      }
    };

    const syncClock = () => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "sync:ping", t0: Date.now() }));
      }
    };

    const burstSync = () => {
      for (const delay of [0, 250, 600]) burstTimers.push(setTimeout(syncClock, delay));
    };

    // 指数退避 + 随机抖动（上限 8s）；网络恢复/回到前台时立即重连，不等退避计时
    const scheduleRetry = () => {
      if (closed) return;
      clearTimeout(retryTimer);
      const base = Math.min(8000, 600 * 1.7 ** retryCount);
      const delay = Math.round(base + Math.random() * 300);
      retryCount += 1;
      retryTimer = setTimeout(connect, delay);
    };

    const connect = () => {
      let ws;
      try {
        ws = new WebSocket(wsUrl());
      } catch {
        scheduleRetry();
        return;
      }
      wsRef.current = ws;
      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        retryCount = 0;
        setConnected(true);
        clearInterval(pingTimer);
        burstSync();
        pingTimer = setInterval(syncClock, 5000);
      };
      ws.onmessage = (event) => {
        if (wsRef.current !== ws) return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        handleMessage(msg);
      };
      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        setConnected(false);
        clearInterval(pingTimer);
        scheduleRetry();
      };
      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          /* 忽略 */
        }
      };
    };

    const reconnectNow = () => {
      if (closed) return;
      const cur = wsRef.current;
      if (cur && (cur.readyState === 0 || cur.readyState === 1)) return;
      clearTimeout(retryTimer);
      retryCount = 0;
      connect();
    };
    const onOnline = () => reconnectNow();
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      reconnectNow();
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        clearInterval(pingTimer);
        burstSync();
        pingTimer = setInterval(syncClock, 5000);
      }
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);

    connect();
    return () => {
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      for (const t of burstTimers) clearTimeout(t);
      burstTimers = [];
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
      if (wsRef.current) {
        const ws = wsRef.current;
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        ws.onerror = null;
        wsRef.current = null;
        try {
          ws.close();
        } catch {
          /* 忽略 */
        }
      }
    };
  }, [user, showToast]);

  // 登录后空闲时预取懒加载 tab/浮层分块：首次切换几乎即时，同时不拖慢首屏
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    const prefetch = () => {
      if (cancelled) return;
      const loads = [
        import("./components/Chat.jsx"),
        import("./components/Games.jsx"),
        import("./components/Downloads.jsx"),
        import("./components/Memories.jsx"),
        import("./components/Soothe.jsx"),
        import("./components/LoveStudio.jsx"),
        import("./components/VideoStudio.jsx"),
        import("./components/Weekly.jsx"),
      ];
      for (const p of loads) p.catch(() => {});
    };
    const idleId = window.requestIdleCallback
      ? window.requestIdleCallback(prefetch, { timeout: 2500 })
      : setTimeout(prefetch, 900);
    return () => {
      cancelled = true;
      if (window.cancelIdleCallback) window.cancelIdleCallback(idleId);
      else clearTimeout(idleId);
    };
  }, [user]);

  const handleLogin = useCallback(async (data) => {
    setToken(data.token);
    setUser(data.user);
    try {
      const me = await api("/api/auth/me");
      setPartner(me.partner || null);
    } catch {
      setPartner(null);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch {
      /* 忽略 */
    }
    setToken("");
    setUser(null);
    setPartner(null);
    setRoomState(null);
    setDanmaku([]);
    setChat([]);
    setGame(null);
    setOnline([]);
    setBufferStates({});
    setUnread(0);
    setMemoriesUnread(0);
    setNetRtt(null);
    clockSamplesRef.current = [];
    setTab("cinema");
  }, []);

  if (booting) {
    return <div className="boot">正在打开双人小窝…</div>;
  }
  if (!user) {
    return <Login onLogin={handleLogin} theme={theme} onToggleTheme={toggleTheme} />;
  }

  const movies = media.items.filter((m) => m.type === "movie");
  const music = media.items.filter((m) => m.type === "music");
  const isHost = roomState?.hostId === user.id;

  return (
    <div className="app">
      <Petals />
      <header className="topbar">
        <div className="brand">
          <span aria-hidden="true">💞</span> 双人小窝
        </div>
        <div className="topbar-right">
          <button
            type="button"
            className="btn icon theme-toggle"
            title={theme === "sweet" ? "切换到夜幕极光" : "切换到奶油蜜桃"}
            aria-label="切换主题"
            onClick={toggleTheme}
          >
            {theme === "sweet" ? "🌙" : "☀️"}
          </button>
          <button
            type="button"
            className="btn icon"
            title="和 TA 通话（语音 / 视频 / 共享屏幕）"
            aria-label="通话"
            onClick={() => callBus.emit({ type: "ui:open" })}
          >
            📞
          </button>
          <button
            type="button"
            className="btn icon"
            title={pushState.subscribed ? "系统通知已开启（点击关闭）" : "开启系统通知"}
            aria-label="通知"
            onClick={togglePush}
          >
            {pushState.subscribed ? "🔔" : "🔕"}
          </button>
          <span className={`pill ${connected ? "pill-on" : "pill-off"}`}>
            {connected ? "已连接" : "重连中…"}
          </span>
          <span className="meta hide-sm">{online.length} 人在线</span>
          <span className="meta hide-sm">{isHost ? "你是房主" : "跟随中"}</span>
          <span className="user-chip">{user.name}</span>
          <button className="btn ghost small" type="button" onClick={logout}>
            退出
          </button>
        </div>
      </header>

      <nav className="tabs" aria-label="主导航">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tab ${tab === t.id ? "active" : ""}`}
            onClick={() => {
              tabRef.current = t.id;
              setTab(t.id);
              if (t.id === "chat") setUnread(0);
              if (t.id === "memories") setMemoriesUnread(0);
            }}
          >
            <span className="tab-icon" aria-hidden="true">
              <TabIcon name={t.icon} />
            </span>
            <span className="tab-label">{t.label}</span>
            {t.id === "chat" && unread > 0 && <span className="badge">{unread > 99 ? "99+" : unread}</span>}
            {t.id === "memories" && memoriesUnread > 0 && (
              <span className="badge">{memoriesUnread > 99 ? "99+" : memoriesUnread}</span>
            )}
          </button>
        ))}
      </nav>

      <main className="main">
        <Suspense fallback={<div className="tab-loading" role="status">加载中…</div>}>
        {(tab === "cinema" || tab === "music") && (
          <Cinema
            kind={tab === "music" ? "music" : "movie"}
            items={tab === "music" ? music : movies}
            mediaState={media}
            onRefresh={() => setMediaTick((n) => n + 1)}
            roomState={roomState}
            danmaku={danmaku}
            clockOffset={clockOffset}
            netRtt={netRtt}
            user={user}
            partner={partner}
            online={online}
            bufferStates={bufferStates}
            connected={connected}
            send={send}
            sendCommand={sendCommand}
            showToast={showToast}
          />
        )}
        {tab === "chat" && (
          <Chat
            messages={chat}
            user={user}
            partner={partner}
            online={online}
            send={send}
            showToast={showToast}
            sootheCards={sootheCards}
            onOpenSoothe={() => setSootheOpen(true)}
          />
        )}
        {tab === "games" && (
          <Games
            game={game}
            user={user}
            partner={partner}
            send={send}
            showToast={showToast}
            refreshTick={memoriesTick}
          />
        )}
        {tab === "memories" && (
          <Memories
            refreshTick={memoriesTick}
            user={user}
            partner={partner}
            showToast={showToast}
            chat={chat}
          />
        )}
        {tab === "downloads" && <Downloads showToast={showToast} />}
        </Suspense>
      </main>

      <CallOverlay
        send={send}
        showToast={showToast}
        user={user}
        partner={partner}
        online={online}
        connected={connected}
      />

      <Suspense fallback={null}>
        <SootheLayer
          cards={sootheCards}
          setCards={setSootheCards}
          user={user}
          partner={partner}
          showToast={showToast}
          open={sootheOpen}
          onOpenChange={setSootheOpen}
        />
      </Suspense>

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
