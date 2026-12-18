// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react";
import { formatTime, mediaUrl } from "../api.js";

const DANMAKU_TRAVEL_MS = 8000;
const TRACK_HEIGHT = 34;
const COLORS = ["#ffffff", "#ffd166", "#7bdff2", "#ff8fab", "#c4b5fd", "#86efac"];

export default function Cinema({
  kind,
  items,
  mediaState,
  onRefresh,
  roomState,
  danmaku,
  clockOffset,
  user,
  partner,
  online,
  bufferStates,
  connected,
  send,
  sendCommand,
  showToast,
}) {
  const mediaRef = useRef(null);
  const layerRef = useRef(null);
  const stageRef = useRef(null);
  const activeRef = useRef([]);
  const shownRef = useRef(new Set());
  const seenRef = useRef(new Set());
  const lastVideoMsRef = useRef(0);
  const nextTrackRef = useRef(0);
  const bufferingRef = useRef(false);
  const autoPausedRef = useRef(false);
  const anyBufferingRef = useRef(false);

  const [muted, setMuted] = useState(true);
  const [danmakuOn, setDanmakuOn] = useState(true);
  const [color, setColor] = useState("#ffffff");
  const [dragging, setDragging] = useState(false);
  const [dragValue, setDragValue] = useState(0);
  const [syncDiff, setSyncDiff] = useState(0);
  const [buffering, setBuffering] = useState(false);
  const [, bumpBufferTick] = useState(0);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [timeMs, setTimeMs] = useState(0);
  const [localDuration, setLocalDuration] = useState(0);
  const [text, setText] = useState("");
  const [posterFailed, setPosterFailed] = useState({});

  const isHost = Boolean(roomState && roomState.hostId === user.id);
  const hasMedia = Boolean(roomState?.mediaId);
  const isMusic = roomState?.mediaType === "music";
  const durationMs = Number(roomState?.mediaDurationMs) || localDuration || 0;
  const partnerOnline = online.some((o) => o.id === partner?.id);
  const currentItem = (items || []).find((it) => it.id === roomState?.mediaId) || null;
  const currentBitrate = Number(currentItem?.bitrate) || 0;
  const onlineIds = new Set((online || []).map((o) => String(o.id)));
  const peerBuffers = Object.entries(bufferStates || {}).filter(
    ([id, st]) =>
      String(id) !== String(user?.id) &&
      st?.buffering &&
      Date.now() - (Number(st.at) || 0) < 6000 &&
      onlineIds.has(String(id)),
  );
  const anyBuffering = hasMedia && (buffering || peerBuffers.length > 0);
  anyBufferingRef.current = anyBuffering;

  function reportBuffering(next) {
    const val = Boolean(next);
    if (bufferingRef.current === val) return;
    bufferingRef.current = val;
    setBuffering(val);
    if (connected) send({ type: "player:buffer", buffering: val });
  }

  function clearActive() {
    for (const d of activeRef.current) d.el.remove();
    activeRef.current = [];
  }

  function computeTargetMs(s) {
    if (!s) return 0;
    if (!s.playing) return s.positionMs;
    const max = s.mediaDurationMs || 24 * 3600 * 1000;
    return Math.min(
      max,
      s.positionMs + (Date.now() + clockOffset - s.anchorServerTimeMs) * (s.playbackRate || 1),
    );
  }

  function correctDrift(el, s, baseRate) {
    // 缓冲感知的追帧：缓冲中/未就绪时不硬跳（避免 seek 后重新拉流越卡越远）；
    // 小偏差用 ±12%~18% 的轻微变速追，只有偏差超过 3.5s 且已就绪、未在 seek 时才硬对齐。
    if (!el || el.readyState < 1 || dragging) return;
    const target = computeTargetMs(s);
    const diff = target - el.currentTime * 1000;
    setSyncDiff(diff);
    if (el.seeking) return;
    // 刚载入正在播放的房间（晚加入/刷新/刚切媒体）：直接定位到当前进度，
    // 不从 0 开始用 ±18% 微变速慢慢追（否则晚加入者会落后数秒、十几秒才追上）。
    if (el.currentTime < 0.75 && Math.abs(diff) > 800) {
      try {
        el.currentTime = Math.max(0, target) / 1000;
      } catch {
        /* 忽略 */
      }
      el.playbackRate = baseRate;
      return;
    }
    const canHardSeek = el.readyState >= 3 && !bufferingRef.current;
    if (Math.abs(diff) > 3500 && canHardSeek) {
      try {
        el.currentTime = Math.max(0, target) / 1000;
      } catch {
        /* 忽略 */
      }
      el.playbackRate = baseRate;
    } else if (Math.abs(diff) > 150 && !bufferingRef.current) {
      const adjust = Math.max(-0.12, Math.min(0.18, diff / 5000));
      el.playbackRate = baseRate * (1 + adjust);
    } else {
      el.playbackRate = baseRate;
    }
  }

  function applyState(el, s) {
    if (!el || !s) return;
    const rate = s.playbackRate || 1;
    if (Math.abs(el.playbackRate - rate) > 0.001) el.playbackRate = rate;
    if (s.playing) {
      if (el.paused) {
        const p = el.play();
        if (p && typeof p.catch === "function") {
          p.then(() => setNeedsGesture(false)).catch(() => setNeedsGesture(true));
        }
      }
    } else if (!el.paused) {
      el.pause();
    }
    if (!s.playing) {
      const target = computeTargetMs(s);
      if (el.readyState >= 1 && Math.abs(el.currentTime * 1000 - target) > 150) {
        try {
          el.currentTime = Math.max(0, target) / 1000;
        } catch {
          /* 忽略 */
        }
      }
    } else {
      correctDrift(el, s, rate);
    }
  }

  // 媒体切换：清空弹幕状态
  useEffect(() => {
    clearActive();
    shownRef.current = new Set();
    seenRef.current = new Set();
    lastVideoMsRef.current = 0;
    setTimeMs(0);
    setLocalDuration(0);
    setNeedsGesture(false);
    setDragging(false);
    bufferingRef.current = false;
    setBuffering(false);
    autoPausedRef.current = false;
    if (connected && roomState?.mediaId) send({ type: "player:buffer", buffering: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomState?.mediaId]);

  // 缓冲状态每秒刷新（用于对端缓冲心跳的 6s 超时）；缓冲中每 1.5s 重发心跳
  useEffect(() => {
    if (!hasMedia) return undefined;
    const timer = setInterval(() => bumpBufferTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [hasMedia]);

  useEffect(() => {
    if (!hasMedia) return undefined;
    const timer = setInterval(() => {
      if (bufferingRef.current && connected) send({ type: "player:buffer", buffering: true });
    }, 1500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMedia, connected]);

  // 房主自动等待：任意一方缓冲时暂停房间，等全员缓冲结束再自动继续（手动操作会接管）
  useEffect(() => {
    if (!isHost || !hasMedia || dragging) return undefined;
    if (anyBuffering && roomState?.playing && !autoPausedRef.current) {
      const t = setTimeout(() => {
        if (anyBufferingRef.current && roomState?.playing && !autoPausedRef.current) {
          autoPausedRef.current = true;
          sendCommand("pause");
        }
      }, 350);
      return () => clearTimeout(t);
    }
    if (!anyBuffering && !roomState?.playing && autoPausedRef.current) {
      const t = setTimeout(() => {
        if (!anyBufferingRef.current && autoPausedRef.current) {
          autoPausedRef.current = false;
          sendCommand("play");
        }
      }, 700);
      return () => clearTimeout(t);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, hasMedia, anyBuffering, roomState?.playing, dragging]);

  // 房间状态或时钟偏移变化时同步播放器
  useEffect(() => {
    const el = mediaRef.current;
    if (!el || !roomState?.mediaId) return;
    applyState(el, roomState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomState, clockOffset]);

  // 每 500ms 校准一次漂移
  useEffect(() => {
    const timer = setInterval(() => {
      const el = mediaRef.current;
      if (!el || !roomState?.mediaId || !roomState.playing) return;
      if (el.readyState < 1) return;
      correctDrift(el, roomState, roomState.playbackRate || 1);
    }, 500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomState, clockOffset, dragging]);

  function spawnDanmaku(item, startMs) {
    if (shownRef.current.has(item.id)) return;
    shownRef.current.add(item.id);
    if (!danmakuOn || !layerRef.current) return;
    const el = document.createElement("div");
    el.className = "danmaku";
    el.textContent = item.text;
    el.style.color = item.color || "#ffffff";
    layerRef.current.appendChild(el);
    const layerHeight = layerRef.current.clientHeight || 300;
    const tracks = Math.max(2, Math.floor(layerHeight / TRACK_HEIGHT));
    const track = nextTrackRef.current++ % tracks;
    el.style.top = `${8 + track * TRACK_HEIGHT}px`;
    const width = el.offsetWidth;
    activeRef.current.push({ item, el, startMs, width });
  }

  // 新收到的弹幕：如果时间点接近当前播放位置，立即显示
  useEffect(() => {
    const el = mediaRef.current;
    const videoMs = el ? el.currentTime * 1000 : 0;
    for (const item of danmaku) {
      if (seenRef.current.has(item.id)) continue;
      seenRef.current.add(item.id);
      if (shownRef.current.has(item.id)) continue;
      if (Math.abs(videoMs - item.positionMs) < 2000) {
        spawnDanmaku(item, Math.max(0, videoMs - 600));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [danmaku]);

  // 逐帧循环：时间轴触发弹幕、移动弹幕、刷新时间
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = mediaRef.current;
      const videoMs = el ? el.currentTime * 1000 : 0;
      if (danmakuOn && roomState?.mediaId) {
        for (const item of danmaku) {
          if (shownRef.current.has(item.id)) continue;
          if (item.positionMs > lastVideoMsRef.current && item.positionMs <= videoMs) {
            spawnDanmaku(item, item.positionMs);
          }
        }
      }
      lastVideoMsRef.current = videoMs;

      const layer = layerRef.current;
      if (layer) {
        const layerWidth = layer.clientWidth || 1;
        const list = activeRef.current;
        for (let i = list.length - 1; i >= 0; i--) {
          const d = list[i];
          const elapsed = videoMs - d.startMs;
          if (elapsed < 0) continue;
          if (elapsed > DANMAKU_TRAVEL_MS) {
            d.el.remove();
            list.splice(i, 1);
            continue;
          }
          const x = layerWidth - (elapsed / DANMAKU_TRAVEL_MS) * (layerWidth + d.width);
          d.el.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
        }
      }
      setTimeMs((prev) => (Math.abs(prev - videoMs) > 200 ? videoMs : prev));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [danmaku, danmakuOn, roomState?.mediaId]);

  const onLoadedMetadata = () => {
    const el = mediaRef.current;
    if (!el) return;
    if (el.duration && Number.isFinite(el.duration)) setLocalDuration(el.duration * 1000);
    if (roomState?.mediaType === "music") {
      el.muted = false;
      setMuted(false);
    } else {
      el.muted = muted;
    }
    if (roomState) applyState(el, roomState);
  };

  const onSeeked = () => {
    const el = mediaRef.current;
    reportBuffering(false);
    clearActive();
    shownRef.current = new Set();
    lastVideoMsRef.current = el ? el.currentTime * 1000 : 0;
    setNeedsGesture(false);
  };

  const togglePlay = () => {
    autoPausedRef.current = false;
    if (!hasMedia) return;
    if (!isHost) {
      showToast("只有房主可以控制播放");
      return;
    }
    if (roomState.playing) {
      sendCommand("pause");
      return;
    }
    const el = mediaRef.current;
    const nearEnd = Boolean(
      el && (el.ended || (durationMs > 0 && el.currentTime * 1000 >= durationMs - 500)),
    );
    sendCommand("play", nearEnd ? { restart: true } : {});
  };

  const commitSeek = (value) => {
    autoPausedRef.current = false;
    setDragging(false);
    if (!isHost) return;
    sendCommand("seek", { positionMs: Number(value) });
  };

  const toggleSound = () => {
    const el = mediaRef.current;
    if (!el) return;
    const next = !el.muted;
    el.muted = next;
    setMuted(next);
    if (roomState?.playing && el.paused) {
      el.play()
        .then(() => setNeedsGesture(false))
        .catch(() => setNeedsGesture(true));
    }
  };

  const unlockPlayback = () => {
    const el = mediaRef.current;
    if (!el) return;
    el.muted = isMusic ? false : muted;
    el.play()
      .then(() => setNeedsGesture(false))
      .catch(() => {});
    if (roomState) applyState(el, roomState);
  };

  const submitDanmaku = () => {
    const value = text.trim();
    if (!value) return;
    if (!hasMedia) {
      showToast("当前没有正在播放的媒体");
      return;
    }
    const el = mediaRef.current;
    const positionMs = Math.round((el?.currentTime || 0) * 1000);
    if (send({ type: "danmaku:send", text: value, positionMs, color })) {
      setText("");
    }
  };

  const chooseMedia = (item) => {
    if (!isHost) {
      showToast("只有房主可以选择播放内容");
      return;
    }
    sendCommand("media", {
      media: {
        id: item.id,
        type: item.type,
        title: item.title,
        artist: item.artist,
        durationMs: item.durationMs,
      },
    });
  };

  const showTime = dragging ? dragValue : timeMs;
  const maxTime = durationMs || Math.max(1000, showTime);

  return (
    <div className="cinema-layout">
      <section className="cinema-main">
        <div className={`stage ${isMusic ? "music" : ""}`} ref={stageRef}>
          {hasMedia ? (
            isMusic ? (
              <div className="music-stage">
                <div className="music-cover" aria-hidden="true">
                  <div className="music-disc" />
                  <span className="music-note">♪</span>
                </div>
                <div className="music-info">
                  <h2>{roomState.mediaTitle || "未命名音乐"}</h2>
                  <p>{roomState.mediaArtist || "未知艺术家"}</p>
                </div>
                <audio
                  key={roomState.mediaId}
                  ref={mediaRef}
                  src={mediaUrl(`/api/media/${roomState.mediaId}/stream`)}
                  preload="auto"
                  onLoadedMetadata={onLoadedMetadata}
                  onSeeked={onSeeked}
                  onPlay={() => setNeedsGesture(false)}
                  onEnded={() => setTimeMs(durationMs)}
                  onWaiting={() => reportBuffering(true)}
                  onStalled={() => reportBuffering(true)}
                  onPlaying={() => reportBuffering(false)}
                  onCanPlay={() => reportBuffering(false)}
                  onLoadedData={() => reportBuffering(false)}
                />
              </div>
            ) : (
              <>
                <video
                  key={roomState.mediaId}
                  ref={mediaRef}
                  src={mediaUrl(`/api/media/${roomState.mediaId}/stream`)}
                  playsInline
                  preload="auto"
                  onLoadedMetadata={onLoadedMetadata}
                  onSeeked={onSeeked}
                  onPlay={() => setNeedsGesture(false)}
                  onEnded={() => setTimeMs(durationMs)}
                  onWaiting={() => reportBuffering(true)}
                  onStalled={() => reportBuffering(true)}
                  onPlaying={() => reportBuffering(false)}
                  onCanPlay={() => reportBuffering(false)}
                  onLoadedData={() => reportBuffering(false)}
                />
                <div className="danmaku-layer" ref={layerRef} aria-hidden="true" />
                {(buffering || peerBuffers.length > 0) && (
                  <div className="buffer-flag" role="status">
                    <span className="buffer-dot" aria-hidden="true" />
                    {buffering
                      ? "缓冲中… 准备好会自动继续"
                      : `等 ${peerBuffers.map(([, st]) => st.name || "TA").join("、")} 缓冲一下…`}
                  </div>
                )}
                <div className="stage-title">{roomState.mediaTitle}</div>
              </>
            )
          ) : (
            <div className="stage-empty">
              <div className="stage-empty-icon">{isMusic ? "🎵" : "🎬"}</div>
              <h3>{isMusic ? "还没有选歌" : "还没有选片"}</h3>
              <p>
                {isHost
                  ? `从${isMusic ? "音乐" : "电影"}列表里选一个，两个人就会一起${isMusic ? "听" : "看"}。`
                  : "等房主选一个，然后你们就会一起开始。"}
              </p>
            </div>
          )}

          {hasMedia && needsGesture && (
            <button type="button" className="gesture-cover" onClick={unlockPlayback}>
              <span>▶</span> 点一下继续播放
            </button>
          )}
        </div>

        {hasMedia && (
          <div className="controls">
            <button
              type="button"
              className={`btn primary ${!isHost ? "locked" : ""}`}
              onClick={togglePlay}
              disabled={!hasMedia}
            >
              {roomState.playing ? "⏸ 暂停" : "▶ 播放"}
            </button>
            <div className="seek-wrap">
              <input
                type="range"
                className="seek"
                min={0}
                max={maxTime}
                step={100}
                value={Math.min(maxTime, Math.round(showTime))}
                disabled={!isHost}
                aria-label="播放进度"
                onPointerDown={(e) => {
                  if (!isHost) return;
                  setDragging(true);
                  setDragValue(Number(e.currentTarget.value));
                }}
                onChange={(e) => {
                  if (dragging) setDragValue(Number(e.target.value));
                }}
                onPointerUp={(e) => {
                  if (dragging) commitSeek(e.currentTarget.value);
                }}
                onPointerCancel={() => setDragging(false)}
              />
              <span className="time">
                {formatTime(showTime)} / {formatTime(durationMs)}
              </span>
            </div>
            <button type="button" className="btn" onClick={toggleSound}>
              {muted ? "开启声音" : "静音"}
            </button>
            {!isMusic && (
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={danmakuOn}
                  onChange={(e) => {
                    setDanmakuOn(e.target.checked);
                    if (!e.target.checked) clearActive();
                  }}
                />{" "}
                弹幕
              </label>
            )}
          </div>
        )}

        {hasMedia && (
          <div className="status-line">
            <span>
              {isHost ? "你是房主 · 可控制播放与选片" : "跟随房主 · 自动对齐播放进度"}
            </span>
            <span className="mono">
              同步偏差 {Math.round(Math.abs(syncDiff))} ms
            </span>
            <span>{partnerOnline ? `${partner?.name || "对方"} 在线` : `${partner?.name || "对方"} 不在线`}</span>
            {currentBitrate > 8000000 && (
              <span className="bitrate-tip">
                片源约 {(currentBitrate / 1000000).toFixed(1)} Mbps · 外网容易卡，建议局域网/直连观看，或换 1080p 片源
              </span>
            )}
          </div>
        )}

        {hasMedia && !isMusic && (
          <div className="danmaku-form">
            <input
              type="text"
              value={text}
              maxLength={60}
              placeholder="发一条弹幕…（60 字以内）"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitDanmaku();
                }
              }}
            />
            <div className="colors" role="group" aria-label="弹幕颜色">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`color-dot ${color === c ? "active" : ""}`}
                  style={{ "--c": c }}
                  aria-label={`颜色 ${c}`}
                  onClick={() => setColor(c)}
                />
              ))}
            </div>
            <button type="button" className="btn primary" onClick={submitDanmaku}>
              发送
            </button>
          </div>
        )}
      </section>

      <aside className="library">
        <div className="library-head">
          <h2>{kind === "music" ? "音乐库" : "电影库"}</h2>
          <button type="button" className="btn ghost small" onClick={onRefresh} disabled={mediaState?.loading}>
            {mediaState?.loading ? "刷新中…" : "刷新"}
          </button>
        </div>
        {mediaState?.error && (
          <div className="library-error">
            Jellyfin 暂时不可用：{mediaState.error}
            <br />
            媒体下载入库后会自动出现在这里。
          </div>
        )}
        {!mediaState?.loading && !mediaState?.error && items.length === 0 && (
          <div className="library-empty">
            <p>媒体库里还没有{kind === "music" ? "音乐" : "电影"}。</p>
            <p className="muted">
              去「下载」页添加磁力或种子，下载完成后会自动入库；也可以把文件放进 NAS 的 media 目录并在
              Jellyfin 中扫描。
            </p>
          </div>
        )}
        <ul className="media-list">
          {items.map((item) => {
            const active = roomState?.mediaId === item.id;
            const failed = posterFailed[item.id];
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={`media-item ${active ? "active" : ""}`}
                  onClick={() => chooseMedia(item)}
                  title={isHost ? "播放这个" : "只有房主可以选择"}
                >
                  <div className="poster">
                    {!failed && item.imageUrl ? (
                      <img
                        src={mediaUrl(item.imageUrl)}
                        alt=""
                        loading="lazy"
                        onError={() => setPosterFailed((prev) => ({ ...prev, [item.id]: true }))}
                      />
                    ) : (
                      <span>{(item.title || "?").slice(0, 1)}</span>
                    )}
                  </div>
                  <div className="media-info">
                    <div className="media-title">{item.title}</div>
                    <div className="media-sub">
                      {item.artist ? `${item.artist} · ` : ""}
                      {formatTime(item.durationMs)}
                      {Number(item.bitrate) > 0
                        ? ` · ${(Number(item.bitrate) / 1000000).toFixed(1)} Mbps`
                        : ""}
                    </div>
                  </div>
                  {active && <span className="now-badge">正在{isMusic ? "听" : "看"}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
    </div>
  );
}
