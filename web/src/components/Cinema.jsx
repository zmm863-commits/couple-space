// SPDX-License-Identifier: AGPL-3.0-only
import { memo, useCallback, useEffect, useRef, useState } from "react";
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
  netRtt,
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
  const bufferingSinceRef = useRef(0);
  const lastSyncUiRef = useRef(0);
  const lastBufferUiRef = useRef(0);
  const retryRef = useRef({ count: 0, at: 0, timer: null });
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;
  // 诊断信息（同步偏差/延迟/缓冲）直接写 DOM，避免每秒 setState 触发整组件重渲染
  const statusRef = useRef(null);
  const syncTextRef = useRef(null);
  const bufferTextRef = useRef(null);
  const netRttRef = useRef(netRtt);
  netRttRef.current = netRtt;
  const lastDiffRef = useRef(0);
  const lastAheadRef = useRef(0);

  const [muted, setMuted] = useState(true);
  const [danmakuOn, setDanmakuOn] = useState(true);
  const [color, setColor] = useState("#ffffff");
  const [dragging, setDragging] = useState(false);
  const [dragValue, setDragValue] = useState(0);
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
    if (val) bufferingSinceRef.current = Date.now();
    else bufferingSinceRef.current = 0;
    setBuffering(val);
    if (connected) send({ type: "player:buffer", buffering: val });
  }

  // 当前已缓冲到播放位置前方多少秒（TimeRanges；MDN: HTMLMediaElement.buffered）
  function bufferAheadOf(el, at = el?.currentTime || 0) {
    try {
      for (let i = 0; i < el.buffered.length; i += 1) {
        if (el.buffered.start(i) <= at + 0.25 && el.buffered.end(i) >= at) {
          return el.buffered.end(i) - at;
        }
      }
    } catch {
      /* 忽略 */
    }
    return 0;
  }

  // 卡顿/中断自愈：保留房间进度，重新 load 后在 metadata 就绪时 seek 回目标位置并继续播放
  function recoverPlayback(reason) {
    const el = mediaRef.current;
    if (!el || !roomState?.mediaId) return;
    const now = Date.now();
    const state = retryRef.current;
    if (now - state.at > 30000) state.count = 0;
    if (state.count >= 3) {
      if (now - (state.gaveUp || 0) > 20000) {
        state.gaveUp = now;
        showToast("播放中断：请刷新页面，或让房主重新选片");
      }
      return;
    }
    state.count += 1;
    state.at = now;
    showToast(reason === "error" ? "播放中断，正在重连…" : "网络有点慢，正在重新加载…");
    const target = Math.max(0, computeTargetMs(roomState)) / 1000;
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      const v = mediaRef.current;
      if (!v) return;
      try {
        v.load();
        const seekOnReady = () => {
          try {
            v.currentTime = target;
          } catch {
            /* 忽略 */
          }
          v.removeEventListener("loadedmetadata", seekOnReady);
        };
        v.addEventListener("loadedmetadata", seekOnReady);
        const p = v.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } catch {
        /* 忽略 */
      }
    }, 500 * state.count);
  }

  function handleMediaError() {
    recoverPlayback("error");
  }

  function updateStatusUi(diffMs, aheadSec) {
    lastDiffRef.current = diffMs;
    lastAheadRef.current = aheadSec;
    if (document.visibilityState === "hidden") return;
    const now = Date.now();
    if (now - lastSyncUiRef.current < 2000) return;
    lastSyncUiRef.current = now;
    // 只在文本/数值真的变化时写 DOM，避免无谓的样式重算
    const absSync = Math.round(Math.abs(diffMs || 0) / 10) * 10;
    const rtt = Number.isFinite(netRttRef.current) ? Math.round(netRttRef.current) : null;
    const syncText = `同步偏差 ${absSync} ms${rtt != null ? ` · 延迟 ${rtt} ms` : ""}`;
    if (syncTextRef.current && syncTextRef.current.textContent !== syncText) {
      syncTextRef.current.textContent = syncText;
    }
    const aheadText = `缓冲 ${Number(aheadSec || 0).toFixed(1)}s`;
    if (bufferTextRef.current && bufferTextRef.current.textContent !== aheadText) {
      bufferTextRef.current.textContent = aheadText;
    }
    const st = statusRef.current;
    if (st) {
      const nextSync = String(absSync);
      const nextAhead = Number(aheadSec || 0).toFixed(1);
      if (st.dataset.syncMs !== nextSync) st.dataset.syncMs = nextSync;
      if (st.dataset.bufferAhead !== nextAhead) st.dataset.bufferAhead = nextAhead;
      const nextRtt = rtt != null ? String(rtt) : "";
      if (st.dataset.rttMs !== nextRtt) st.dataset.rttMs = nextRtt;
    }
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
    // 缓冲感知的追帧（周期 019 调优）：
    //  - 仅偏差 >150ms 才微变速，上限 ±12%（比旧版 ±18% 更不突兀）；
    //  - 落后时先看缓冲余量：前方不足 2.5s 不加速（避免越追越卡）；缓冲中不追帧；
    //  - 偏差 >3s 且已就绪、缓冲 >0.8s、未在 seek 时才硬对齐；
    //  - 刚载入正在播放的房间（晚加入/刷新/切媒体，currentTime<0.75s）直接定位当前进度。
    if (!el || el.readyState < 1 || dragging) return;
    const target = computeTargetMs(s);
    const diff = target - el.currentTime * 1000;
    if (el.seeking) return;
    const ahead = bufferAheadOf(el);
    updateStatusUi(diff, ahead);
    if (el.currentTime < 0.75 && Math.abs(diff) > 800) {
      try {
        el.currentTime = Math.max(0, target) / 1000;
      } catch {
        /* 忽略 */
      }
      el.playbackRate = baseRate;
      return;
    }
    const canHardSeek = el.readyState >= 3 && !bufferingRef.current && ahead > 0.8;
    if (Math.abs(diff) > 3000 && canHardSeek) {
      try {
        el.currentTime = Math.max(0, target) / 1000;
      } catch {
        /* 忽略 */
      }
      el.playbackRate = baseRate;
      return;
    }
    if (Math.abs(diff) > 150 && !bufferingRef.current) {
      let adjust = Math.max(-0.12, Math.min(0.12, diff / 6000));
      // 落后追帧会消耗前方缓冲：余量不足时先不加速（等缓冲追上来）
      if (diff > 0 && ahead < 2.5) adjust = Math.min(adjust, 0);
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

  // 媒体切换：清空弹幕状态；新片载入期间先上报「缓冲中」，房主点播放会等双方就绪再真正开播
  useEffect(() => {
    clearActive();
    shownRef.current = new Set();
    seenRef.current = new Set();
    lastVideoMsRef.current = 0;
    setTimeMs(0);
    lastSyncUiRef.current = 0;
    updateStatusUi(0, 0);
    setLocalDuration(0);
    setNeedsGesture(false);
    setDragging(false);
    bufferingRef.current = false;
    bufferingSinceRef.current = 0;
    setBuffering(false);
    autoPausedRef.current = false;
    clearTimeout(retryRef.current.timer);
    retryRef.current = { count: 0, at: 0, timer: null };
    if (connected && roomState?.mediaId) send({ type: "player:buffer", buffering: false });
    const readyTimer = setTimeout(() => {
      const el = mediaRef.current;
      if (el && roomState?.mediaId && el.readyState < 3 && !el.error) reportBuffering(true);
    }, 250);
    return () => clearTimeout(readyTimer);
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
      // 缓冲超过 15s 仍没恢复：自动重载流并从房间进度续播（卡死自愈）
      if (bufferingRef.current && bufferingSinceRef.current && Date.now() - bufferingSinceRef.current > 15000) {
        recoverPlayback("stall");
      }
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

  // 回到前台时立即重新对齐（后台标签页的定时器会被浏览器节流，不能等 500ms 轮询）
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const el = mediaRef.current;
      if (el && roomState?.mediaId) applyState(el, roomState);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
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

  // 逐帧循环：时间轴触发弹幕、移动弹幕、刷新时间（暂停时停掉 rAF，省电少占主线程）
  useEffect(() => {
    if (!roomState?.playing) return undefined;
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
      setTimeMs((prev) => (Math.abs(prev - videoMs) > 500 ? videoMs : prev));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [danmaku, danmakuOn, roomState?.mediaId, roomState?.playing]);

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
    setTimeMs(el ? el.currentTime * 1000 : 0);
    setNeedsGesture(false);
  };

  const handlePlaying = () => {
    reportBuffering(false);
    retryRef.current.count = 0;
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

  const chooseMedia = useCallback(
    (item) => {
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
    },
    [isHost, sendCommand, showToast],
  );
  const refreshStable = useCallback(() => refreshRef.current?.(), []);
  const onPosterError = useCallback((id) => setPosterFailed((prev) => ({ ...prev, [id]: true })), []);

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
                  onPlaying={handlePlaying}
                  onCanPlay={() => reportBuffering(false)}
                  onLoadedData={() => reportBuffering(false)}
                  onError={handleMediaError}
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
                  onPlaying={handlePlaying}
                  onCanPlay={() => reportBuffering(false)}
                  onLoadedData={() => reportBuffering(false)}
                  onError={handleMediaError}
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
          <div className="status-line" ref={statusRef} data-sync-ms="0" data-buffer-ahead="0">
            <span>
              {isHost ? "你是房主 · 可控制播放与选片" : "跟随房主 · 自动对齐播放进度"}
            </span>
            <span className="mono" ref={syncTextRef}>同步偏差 0 ms</span>
            <span className="mono" ref={bufferTextRef}>缓冲 0.0s</span>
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

      <MediaLibrary
        kind={kind}
        items={items}
        activeId={roomState?.mediaId}
        isHost={isHost}
        loading={Boolean(mediaState?.loading)}
        error={mediaState?.error}
        onRefresh={refreshStable}
        onChoose={chooseMedia}
        posterFailed={posterFailed}
        onPosterError={onPosterError}
      />
    </div>
  );
}

// 媒体库列表单独 memo：播放时的同步偏差/时间/缓冲等高频状态变化不会重渲染整个片库
const MediaLibrary = memo(function MediaLibrary({
  kind,
  items,
  activeId,
  isHost,
  loading,
  error,
  onRefresh,
  onChoose,
  posterFailed,
  onPosterError,
}) {
  const isMusic = kind === "music";
  return (
    <aside className="library">
      <div className="library-head">
        <h2>{isMusic ? "音乐库" : "电影库"}</h2>
        <button type="button" className="btn ghost small" onClick={onRefresh} disabled={loading}>
          {loading ? "刷新中…" : "刷新"}
        </button>
      </div>
      {error && (
        <div className="library-error">
          Jellyfin 暂时不可用：{error}
          <br />
          媒体下载入库后会自动出现在这里。
        </div>
      )}
      {!loading && !error && items.length === 0 && (
        <div className="library-empty">
          <p>媒体库里还没有{isMusic ? "音乐" : "电影"}。</p>
          <p className="muted">
            去「下载」页添加磁力或种子，下载完成后会自动入库；也可以把文件放进 NAS 的 media 目录并在
            Jellyfin 中扫描。
          </p>
        </div>
      )}
      <ul className="media-list">
        {items.map((item) => {
          const active = activeId === item.id;
          const failed = posterFailed[item.id];
          return (
            <li key={item.id}>
              <button
                type="button"
                className={`media-item ${active ? "active" : ""}`}
                onClick={() => onChoose(item)}
                title={isHost ? "播放这个" : "只有房主可以选择"}
              >
                <div className="poster">
                  {!failed && item.imageUrl ? (
                    <img
                      src={mediaUrl(item.imageUrl)}
                      alt=""
                      loading="lazy"
                      onError={() => onPosterError(item.id)}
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
  );
});
