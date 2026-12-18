import { useCallback, useEffect, useRef, useState } from "react";
import { api, getToken, setToken, wsUrl } from "./api.js";
import Login from "./components/Login.jsx";
import Cinema from "./components/Cinema.jsx";
import Chat from "./components/Chat.jsx";
import Games from "./components/Games.jsx";
import Downloads from "./components/Downloads.jsx";
import Memories from "./components/Memories.jsx";

const TABS = [
  { id: "cinema", label: "一起看", icon: "🎬" },
  { id: "music", label: "一起听", icon: "🎵" },
  { id: "chat", label: "聊天", icon: "💬" },
  { id: "games", label: "游戏", icon: "🎮" },
  { id: "memories", label: "回忆", icon: "🖼️" },
  { id: "downloads", label: "下载", icon: "⬇️" },
];

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState(null);
  const [partner, setPartner] = useState(null);
  const [tab, setTab] = useState("cinema");
  const [unread, setUnread] = useState(0);
  const [memoriesUnread, setMemoriesUnread] = useState(0);
  const [memoriesTick, setMemoriesTick] = useState(0);
  const [connected, setConnected] = useState(false);
  const [online, setOnline] = useState([]);
  const [roomState, setRoomState] = useState(null);
  const [danmaku, setDanmaku] = useState([]);
  const [chat, setChat] = useState([]);
  const [game, setGame] = useState(null);
  const [media, setMedia] = useState({ items: [], loading: true, error: null });
  const [clockOffset, setClockOffset] = useState(0);
  const [toast, setToast] = useState("");
  const [mediaTick, setMediaTick] = useState(0);

  const wsRef = useRef(null);
  const roomRef = useRef(null);
  const tabRef = useRef("cinema");
  const offsetBestRef = useRef(null);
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
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
        return true;
      }
      showToast("连接已断开，正在重连…");
      return false;
    },
    [showToast],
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

    const handleMessage = (msg) => {
      switch (msg.type) {
        case "welcome":
          roomRef.current = msg.roomState;
          setRoomState(msg.roomState);
          setDanmaku(msg.danmaku || []);
          setChat(msg.chat || []);
          setGame(msg.game || null);
          setOnline(msg.online || []);
          if (typeof msg.serverTimeMs === "number") {
            const off = msg.serverTimeMs - Date.now();
            offsetBestRef.current = { rtt: 0, off };
            setClockOffset(off);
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
        case "chat:new":
          setChat((prev) => [...prev, msg.message]);
          if (tabRef.current !== "chat") setUnread((n) => n + 1);
          break;
        case "game:state":
          setGame(msg.state || null);
          break;
        case "photo:new":
        case "photo:removed":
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
        case "presence":
        case "peer:join":
        case "peer:leave":
          setOnline(msg.online || []);
          break;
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
          const t1 = Date.now();
          const rtt = t1 - msg.t0;
          const off = msg.tServer - (msg.t0 + t1) / 2;
          if (!offsetBestRef.current || rtt <= offsetBestRef.current.rtt) {
            offsetBestRef.current = { rtt, off };
          }
          setClockOffset(offsetBestRef.current.off);
          break;
        }
        default:
          break;
      }
    };

    const syncClock = () => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "sync:ping", t0: Date.now() }));
      }
    };

    const connect = () => {
      const ws = new WebSocket(wsUrl());
      wsRef.current = ws;
      ws.onopen = () => {
        setConnected(true);
        syncClock();
        clearInterval(pingTimer);
        pingTimer = setInterval(syncClock, 10000);
      };
      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        handleMessage(msg);
      };
      ws.onclose = () => {
        setConnected(false);
        clearInterval(pingTimer);
        if (!closed) retryTimer = setTimeout(connect, 1500);
      };
      ws.onerror = () => ws.close();
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, [user, showToast]);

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
    setUnread(0);
    setMemoriesUnread(0);
    setTab("cinema");
  }, []);

  if (booting) {
    return <div className="boot">正在打开双人窝…</div>;
  }
  if (!user) {
    return <Login onLogin={handleLogin} />;
  }

  const movies = media.items.filter((m) => m.type === "movie");
  const music = media.items.filter((m) => m.type === "music");
  const isHost = roomState?.hostId === user.id;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span aria-hidden="true">💞</span> 双人窝
        </div>
        <div className="topbar-right">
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
              {t.icon}
            </span>
            <span>{t.label}</span>
            {t.id === "chat" && unread > 0 && <span className="badge">{unread > 99 ? "99+" : unread}</span>}
            {t.id === "memories" && memoriesUnread > 0 && (
              <span className="badge">{memoriesUnread > 99 ? "99+" : memoriesUnread}</span>
            )}
          </button>
        ))}
      </nav>

      <main className="main">
        {(tab === "cinema" || tab === "music") && (
          <Cinema
            kind={tab === "music" ? "music" : "movie"}
            items={tab === "music" ? music : movies}
            mediaState={media}
            onRefresh={() => setMediaTick((n) => n + 1)}
            roomState={roomState}
            danmaku={danmaku}
            clockOffset={clockOffset}
            user={user}
            partner={partner}
            online={online}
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
          />
        )}
        {tab === "games" && (
          <Games game={game} user={user} partner={partner} send={send} showToast={showToast} />
        )}
        {tab === "memories" && (
          <Memories
            refreshTick={memoriesTick}
            user={user}
            partner={partner}
            showToast={showToast}
          />
        )}
        {tab === "downloads" && <Downloads showToast={showToast} />}
      </main>

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
