// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react";
import { callBus } from "./callBus.js";
import { canUseLiveCamera } from "./CameraModal.jsx";

const EMPTY = {
  phase: "idle", // idle | incoming | calling | connecting | active
  role: null, // caller | callee
  mode: "audio", // audio | video
  fromName: "",
  fromId: "",
  incoming: null,
  connectionState: "new",
  muted: false,
  camOn: true,
  sharing: false,
  remoteSharing: false,
  dataSaver: false,
  error: "",
};

function stopStream(stream) {
  try {
    stream?.getTracks().forEach((track) => track.stop());
  } catch {
    /* 忽略 */
  }
}

function acquireLocal(mode) {
  if (mode === "video") {
    return navigator.mediaDevices
      .getUserMedia({
        audio: true,
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      .catch(() => navigator.mediaDevices.getUserMedia({ audio: true, video: false }));
  }
  return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
}

export default function CallOverlay({ send, showToast, user, partner, online, connected }) {
  const [view, setView] = useState(EMPTY);
  const [panelOpen, setPanelOpen] = useState(false);

  const viewRef = useRef(EMPTY);
  const sendRef = useRef(send);
  const toastRef = useRef(showToast);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const pendingIceRef = useRef([]);
  const mediaPromiseRef = useRef(null);
  const callTimerRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localVideoRef = useRef(null);

  useEffect(() => {
    sendRef.current = send;
  }, [send]);

  useEffect(() => {
    toastRef.current = showToast;
  }, [showToast]);

  function updateView(patch) {
    setView((prev) => {
      const next = typeof patch === "function" ? patch(prev) : { ...prev, ...patch };
      viewRef.current = next;
      return next;
    });
  }

  function sendSignal(payload) {
    sendRef.current?.(payload);
  }

  function clearCallTimer() {
    if (callTimerRef.current) clearTimeout(callTimerRef.current);
    callTimerRef.current = null;
  }

  function closePeer() {
    const pc = pcRef.current;
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        /* 忽略 */
      }
      pcRef.current = null;
    }
    pendingIceRef.current = [];
  }

  function cleanup({ toast } = {}) {
    clearCallTimer();
    closePeer();
    stopStream(localStreamRef.current);
    stopStream(screenStreamRef.current);
    localStreamRef.current = null;
    screenStreamRef.current = null;
    remoteStreamRef.current = null;
    mediaPromiseRef.current = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    updateView({ ...EMPTY });
    if (toast) toastRef.current?.(toast);
  }

  async function ensureLocal(mode) {
    if (localStreamRef.current) return localStreamRef.current;
    if (!mediaPromiseRef.current) {
      mediaPromiseRef.current = acquireLocal(mode).then((stream) => {
        localStreamRef.current = stream;
        return stream;
      });
    }
    return mediaPromiseRef.current;
  }

  function createPeer() {
    const pc = new RTCPeerConnection({
      iceServers: [
        { urls: "stun:stun.cloudflare.com:3478" },
        { urls: "stun:stun.l.google.com:19302" },
      ],
    });
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal({ type: "call:ice", candidate: event.candidate.toJSON() });
      }
    };
    pc.ontrack = (event) => {
      const stream = event.streams?.[0];
      if (stream) {
        remoteStreamRef.current = stream;
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = stream;
          remoteVideoRef.current.play?.().catch(() => {});
        }
        updateView({});
      }
    };
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      updateView({ connectionState: state });
      if (state === "connected") {
        clearCallTimer();
        updateView((prev) => ({ ...prev, phase: "active", connectionState: state, error: "" }));
      }
      if (state === "failed") {
        toastRef.current?.("通话连接失败（可能需要同一网络/公网可达）");
      }
    };
    pcRef.current = pc;
    const stream = localStreamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) pc.addTrack(track, stream);
    }
    return pc;
  }

  async function flushPendingIce(pc) {
    const list = pendingIceRef.current;
    pendingIceRef.current = [];
    for (const candidate of list) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        /* 忽略单项失败 */
      }
    }
  }

  async function startCall(mode) {
    if (!canUseLiveCamera()) {
      toastRef.current?.("通话需要 HTTPS 访问（https://couple.ppcat.online）");
      return;
    }
    if (viewRef.current.phase !== "idle") return;
    cleanup();
    updateView({ ...EMPTY, phase: "calling", role: "caller", mode });
    sendSignal({ type: "call:invite", mode });
    callTimerRef.current = setTimeout(() => {
      if (viewRef.current.phase === "calling") {
        sendSignal({ type: "call:cancel" });
        cleanup({ toast: "对方没有接听" });
      }
    }, 45000);
  }

  async function acceptCall() {
    const current = viewRef.current;
    if (current.phase !== "incoming") return;
    const mode = current.mode;
    try {
      await ensureLocal(mode);
    } catch (err) {
      sendSignal({ type: "call:reject" });
      cleanup({ toast: `无法打开麦克风/摄像头：${err?.message || err}` });
      return;
    }
    updateView({ phase: "connecting", incoming: null });
    sendSignal({ type: "call:accept" });
  }

  function rejectIncoming() {
    if (viewRef.current.phase === "incoming") sendSignal({ type: "call:reject" });
    cleanup();
  }

  function hangup() {
    const current = viewRef.current;
    if (current.phase === "idle") return;
    const type =
      current.phase === "calling"
        ? "call:cancel"
        : current.phase === "incoming"
          ? "call:reject"
          : "call:hangup";
    sendSignal({ type });
    cleanup();
  }

  async function applyDataSaver(enabled) {
    const pc = pcRef.current;
    const sender = pc?.getSenders?.().find((s) => s.track && s.track.kind === "video");
    if (sender) {
      try {
        const params = sender.getParameters();
        if (params.encodings && params.encodings.length > 0) {
          params.encodings[0].maxBitrate = enabled ? 200000 : 2500000;
          params.encodings[0].scaleResolutionDownBy = enabled ? 2 : 1;
          params.degradationPreference = enabled ? "maintain-framerate" : "balanced";
          await sender.setParameters(params);
        }
      } catch {
        /* 部分浏览器不允许修改发送参数时，仅切换界面状态 */
      }
    }
    updateView({ dataSaver: enabled });
  }

  function toggleDataSaver() {
    applyDataSaver(!viewRef.current.dataSaver);
  }

  function toggleMute() {
    const track = localStreamRef.current?.getAudioTracks?.()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    updateView({ muted: !track.enabled });
  }

  function toggleCamera() {
    const track = localStreamRef.current?.getVideoTracks?.()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    updateView({ camOn: track.enabled });
  }

  async function toggleScreenShare() {
    const current = viewRef.current;
    const pc = pcRef.current;
    if (!pc || current.mode !== "video") return;
    if (current.sharing) {
      stopStream(screenStreamRef.current);
      screenStreamRef.current = null;
      const camTrack = localStreamRef.current?.getVideoTracks?.()[0] || null;
      const sender =
        pc.getSenders().find((s) => s.track && s.track.kind === "video") ||
        pc.getSenders().find((s) => s.track === null);
      if (sender && camTrack) {
        try {
          await sender.replaceTrack(camTrack);
        } catch {
          /* 忽略 */
        }
      }
      updateView({ sharing: false });
      sendSignal({ type: "call:screen", sharing: false });
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      toastRef.current?.("当前浏览器不支持屏幕共享");
      return;
    }
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      screenStreamRef.current = screenStream;
      const screenTrack = screenStream.getVideoTracks()[0];
      let sender =
        pc.getSenders().find((s) => s.track && s.track.kind === "video") ||
        pc.getSenders().find((s) => s.track === null);
      if (sender) {
        await sender.replaceTrack(screenTrack);
      } else {
        sender = pc.addTrack(screenTrack, screenStream);
      }
      screenTrack.onended = () => {
        if (viewRef.current.sharing) toggleScreenShare().catch(() => {});
      };
      updateView({ sharing: true });
      sendSignal({ type: "call:screen", sharing: true });
    } catch (err) {
      if (err?.name !== "NotAllowedError" && err?.name !== "AbortError") {
        toastRef.current?.(`无法共享屏幕：${err?.message || err}`);
      }
    }
  }

  useEffect(() => {
    const handleSignal = async (msg) => {
      switch (msg.type) {
        case "ui:open":
          if (viewRef.current.phase === "idle") setPanelOpen(true);
          break;
        case "call:invite": {
          if (viewRef.current.phase !== "idle") {
            sendSignal({ type: "call:reject" });
            break;
          }
          const mode = msg.mode === "video" ? "video" : "audio";
          updateView({
            ...EMPTY,
            phase: "incoming",
            role: "callee",
            mode,
            fromName: msg.from?.name || partner?.name || "对方",
            fromId: msg.from?.id || "",
            incoming: { mode, from: msg.from || null },
          });
          break;
        }
        case "call:accept": {
          const current = viewRef.current;
          if (!(current.phase === "calling" && current.role === "caller")) break;
          clearCallTimer();
          try {
            await ensureLocal(current.mode);
          } catch (err) {
            sendSignal({ type: "call:hangup" });
            cleanup({ toast: `无法打开麦克风/摄像头：${err?.message || err}` });
            break;
          }
          updateView({ phase: "connecting" });
          const pc = createPeer();
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendSignal({ type: "call:offer", sdp: pc.localDescription });
          break;
        }
        case "call:offer": {
          const current = viewRef.current;
          if (current.role !== "callee" || !["connecting", "active"].includes(current.phase)) break;
          try {
            await ensureLocal(current.mode);
          } catch (err) {
            sendSignal({ type: "call:hangup" });
            cleanup({ toast: `无法打开麦克风/摄像头：${err?.message || err}` });
            break;
          }
          const pc = pcRef.current || createPeer();
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            await flushPendingIce(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal({ type: "call:answer", sdp: pc.localDescription });
          } catch (err) {
            sendSignal({ type: "call:hangup" });
            cleanup({ toast: `建立通话失败：${err?.message || err}` });
          }
          break;
        }
        case "call:answer": {
          const pc = pcRef.current;
          if (!pc) break;
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            await flushPendingIce(pc);
          } catch {
            /* 忽略 */
          }
          break;
        }
        case "call:ice": {
          const candidate = msg.candidate;
          if (!candidate) break;
          const pc = pcRef.current;
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(candidate);
            } catch {
              /* 忽略 */
            }
          } else {
            pendingIceRef.current.push(candidate);
          }
          break;
        }
        case "call:reject": {
          const current = viewRef.current;
          if (["calling", "connecting"].includes(current.phase)) {
            cleanup({ toast: "对方拒绝了通话" });
          }
          break;
        }
        case "call:cancel": {
          if (viewRef.current.phase === "incoming") cleanup({ toast: "对方已取消呼叫" });
          break;
        }
        case "call:hangup": {
          if (viewRef.current.phase !== "idle") cleanup({ toast: "通话已结束" });
          break;
        }
        case "call:screen":
          updateView({ remoteSharing: Boolean(msg.sharing) });
          break;
        case "call:error":
          toastRef.current?.(msg.message || "通话失败");
          if (viewRef.current.phase === "calling") cleanup();
          break;
        default:
          break;
      }
    };
    const off = callBus.on(handleSignal);
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 视频元素挂载后绑定流
  useEffect(() => {
    const remote = remoteVideoRef.current;
    const local = localVideoRef.current;
    if (remote && remoteStreamRef.current && remote.srcObject !== remoteStreamRef.current) {
      remote.srcObject = remoteStreamRef.current;
      remote.play?.().catch(() => {});
    }
    if (local && localStreamRef.current && local.srcObject !== localStreamRef.current) {
      local.srcObject = localStreamRef.current;
      local.play?.().catch(() => {});
    }
  });

  // WebSocket 断开时结束通话
  useEffect(() => {
    if (!connected && viewRef.current.phase !== "idle") {
      cleanup({ toast: "连接断开，通话已结束" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  const partnerOnline = online?.some((item) => item.id === partner?.id);
  const title =
    view.phase === "incoming"
      ? `${view.fromName || "对方"} 邀请你${view.mode === "video" ? "视频" : "语音"}通话`
      : view.phase === "calling"
        ? `正在呼叫${view.mode === "video" ? "视频" : "语音"}…`
        : view.phase === "connecting"
          ? "正在连接…"
          : view.phase === "active"
            ? `${view.mode === "video" ? "视频" : "语音"}通话中`
            : "";

  return (
    <>
      {view.phase !== "idle" && (
        <div
          className="call-overlay"
          data-phase={view.phase}
          data-pc={view.connectionState}
          data-mode={view.mode}
          data-sharing={view.sharing ? "1" : "0"}
          data-saver={view.dataSaver ? "1" : "0"}
          role="dialog"
          aria-modal="true"
          aria-label="通话"
        >
          <div className="call-card">
            <div className="call-head">
              <span className="call-title">{title}</span>
              {view.phase === "active" && view.connectionState === "connected" && (
                <span className="call-live">● 通话中</span>
              )}
            </div>
            <div className="call-media">
              <video
                ref={remoteVideoRef}
                className={`call-remote ${view.mode === "video" ? "" : "audio-only"}`}
                autoPlay
                playsInline
              />
              {view.mode === "audio" && view.phase !== "incoming" && (
                <div className="call-avatar">
                  <span>🎧</span>
                  <p>{view.role === "caller" ? partner?.name || "对方" : view.fromName || "对方"}</p>
                </div>
              )}
              {view.mode === "video" &&
                (view.phase === "connecting" || view.phase === "active") && (
                  <video ref={localVideoRef} className="call-local" autoPlay playsInline muted />
                )}
              {view.phase === "connecting" && <div className="call-connecting">连接中…</div>}
              {view.remoteSharing && <div className="call-sharing-hint">对方正在共享屏幕</div>}
            </div>
            <div className="call-actions">
              {view.phase === "incoming" ? (
                <>
                  <button type="button" className="btn primary" onClick={acceptCall}>
                    接听
                  </button>
                  <button type="button" className="btn" onClick={rejectIncoming}>
                    拒绝
                  </button>
                </>
              ) : view.phase === "calling" ? (
                <button type="button" className="btn" onClick={hangup}>
                  取消呼叫
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className={`btn ${view.muted ? "primary" : ""}`}
                    onClick={toggleMute}
                  >
                    {view.muted ? "取消静音" : "静音"}
                  </button>
                  {view.mode === "video" && (
                    <button
                      type="button"
                      className={`btn ${!view.camOn ? "primary" : ""}`}
                      onClick={toggleCamera}
                    >
                      {view.camOn ? "关闭摄像头" : "开启摄像头"}
                    </button>
                  )}
                  {view.mode === "video" && view.phase === "active" && (
                    <button type="button" className="btn" onClick={toggleScreenShare}>
                      {view.sharing ? "停止共享" : "共享屏幕"}
                    </button>
                  )}
                  {view.mode === "video" && view.phase === "active" && (
                    <button
                      type="button"
                      className={`btn ${view.dataSaver ? "primary" : ""}`}
                      onClick={toggleDataSaver}
                      title="省流模式：降低视频码率与分辨率，适合移动网络；可随时切回高清"
                    >
                      {view.dataSaver ? "省流中 · 切高清" : "省流模式"}
                    </button>
                  )}
                  {view.phase === "connecting" && (
                    <button type="button" className="btn" onClick={hangup}>
                      取消
                    </button>
                  )}
                  {view.phase === "active" && (
                    <button type="button" className="btn danger" onClick={hangup}>
                      挂断
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {panelOpen && view.phase === "idle" && (
        <div className="call-panel-backdrop" onClick={() => setPanelOpen(false)}>
          <div className="call-panel" onClick={(event) => event.stopPropagation()}>
            <h3>和 TA 通话</h3>
            <p className="muted small-text">
              {canUseLiveCamera()
                ? `${partner?.name || "对方"}${partnerOnline ? "在线" : "不在线"} · 需要双方都在线；媒体为点对点直连（STUN）`
                : "需要 HTTPS 访问（https://couple.ppcat.online）才能使用麦克风/摄像头通话"}
            </p>
            <div className="call-panel-actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  setPanelOpen(false);
                  startCall("audio");
                }}
              >
                🎙️ 语音通话
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  setPanelOpen(false);
                  startCall("video");
                }}
              >
                🎥 视频通话
              </button>
              <button type="button" className="btn ghost" onClick={() => setPanelOpen(false)}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
