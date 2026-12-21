// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react";
import { api, formatClock, mediaUrl } from "../api.js";
import CameraModal, { canUseLiveCamera } from "../CameraModal.jsx";
import { isNativeApp, pickNativeImage } from "../photo.js";

export default function Chat({ messages, user, partner, online, send, showToast, sootheCards = [], onOpenSoothe }) {
  const [text, setText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const listRef = useRef(null);
  const fileRef = useRef(null);
  const cameraRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);

  const partnerOnline = online.some((o) => o.id === partner?.id);
  const pendingSoothe =
    (sootheCards || []).filter((c) => c.toId === user.id && !c.reaction).sort((a, b) => b.id - a.id)[0] || null;

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const submit = () => {
    const value = text.trim();
    if (!value) return;
    if (send({ type: "chat:send", text: value })) setText("");
  };

  const uploadImage = async (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("请选择图片文件");
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const data = await api("/api/upload", { method: "POST", form });
      send({ type: "chat:send", kind: "image", attachment: data.url, text: "" });
    } catch (err) {
      showToast(err.message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const takePhoto = async () => {
    if (isNativeApp()) {
      try {
        const file = await pickNativeImage("camera");
        if (file) await uploadImage(file);
      } catch (err) {
        const message = String(err?.message || err || "");
        if (!/cancel/i.test(message)) showToast(`打开相机失败：${message}`);
      }
      return;
    }
    if (canUseLiveCamera()) {
      setCameraOpen(true);
      return;
    }
    cameraRef.current?.click();
  };

  const toggleRecord = async () => {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        showToast("当前环境不支持语音录制");
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (!blob.size) return;
        setUploading(true);
        try {
          const form = new FormData();
          const ext = blob.type.includes("mp4") ? "m4a" : "webm";
          form.append("file", blob, `voice.${ext}`);
          const data = await api("/api/upload", { method: "POST", form });
          send({ type: "chat:send", kind: "audio", attachment: data.url, text: "" });
        } catch (err) {
          showToast(err.message);
        } finally {
          setUploading(false);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      showToast(`无法使用麦克风：${err.message}`);
    }
  };

  return (
    <div className="chat-layout">
      <div className="chat-head">
        <div>
          <h2>我们的聊天</h2>
          <p className="muted">
            {partner ? `${partner.name} ${partnerOnline ? "在线" : "不在线"}` : "等待另一位成员加入"}
          </p>
        </div>
        <span className="meta">{messages.length} 条消息</span>
      </div>

      {onOpenSoothe && (
        <button
          type="button"
          className={`soothe-banner ${pendingSoothe ? "pending" : ""}`}
          onClick={onOpenSoothe}
        >
          <span className="soothe-banner-emoji" aria-hidden="true">{pendingSoothe ? "💌" : "🧸"}</span>
          <span className="soothe-banner-text">
            {pendingSoothe ? (
              <>
                <strong>{pendingSoothe.fromName || "TA"} 递给你一张台阶卡</strong>
                <em>看看 TA 说了什么，再决定要不要原谅～</em>
              </>
            ) : (
              <>
                <strong>她生气了？先别讲道理</strong>
                <em>写张认错信 + 补偿券，递一张台阶卡给她</em>
              </>
            )}
          </span>
          <span className="soothe-banner-go">{pendingSoothe ? "去收信 →" : "哄哄急救站 →"}</span>
        </button>
      )}

      <div className="chat-list" ref={listRef}>
        {messages.length === 0 && (
          <div className="chat-empty">
            <div className="chat-empty-icon">💬</div>
            <p>还没有聊天记录，打个招呼吧～</p>
          </div>
        )}
        {messages.map((message) => {
          const mine = message.authorId === user.id;
          return (
            <div
              key={message.id}
              className={`chat-row ${mine ? "mine" : ""} ${message.pending ? "pending" : ""} ${message.failed ? "failed" : ""}`}
            >
              <div className={`avatar ${mine ? "mine" : "partner"}`} aria-hidden="true">
                {(message.authorName || "?").slice(0, 1)}
              </div>
              <div className="chat-bubble-wrap">
                <div className="chat-meta">
                  <span>
                    {mine ? "我" : message.authorName}
                    {message.pending ? " · 发送中…" : message.failed ? " · 未送达" : ""}
                  </span>
                  <span>{formatClock(message.createdAt)}</span>
                </div>
                <div className={`chat-bubble ${message.kind}`}>
                  {message.text && <div className="chat-text">{message.text}</div>}
                  {message.kind === "image" && message.attachment && (
                    <a href={mediaUrl(message.attachment)} target="_blank" rel="noreferrer">
                      <img
                        className="chat-image"
                        src={mediaUrl(message.attachment)}
                        alt="聊天图片"
                        loading="lazy"
                      />
                    </a>
                  )}
                  {message.kind === "audio" && message.attachment && (
                    <audio controls preload="none" src={mediaUrl(message.attachment)} />
                  )}
                </div>
                {message.failed && mine && (
                  <button
                    type="button"
                    className="chat-retry"
                    onClick={() =>
                      send({
                        type: "chat:send",
                        kind: message.kind,
                        text: message.text || "",
                        attachment: message.attachment || undefined,
                        clientId: message.clientId,
                      })
                    }
                  >
                    发送失败，点这里重发
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="chat-input-bar">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            uploadImage(file);
          }}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            uploadImage(file);
          }}
        />
        <button
          type="button"
          className="btn icon"
          title="拍照发送"
          onClick={takePhoto}
          disabled={uploading}
        >
          📷
        </button>
        <button
          type="button"
          className="btn icon"
          title="从相册选图片发送"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
        >
          🖼️
        </button>
        <button
          type="button"
          className={`btn icon ${recording ? "recording" : ""}`}
          title={recording ? "停止录音并发送" : "录一段语音"}
          onClick={toggleRecord}
          disabled={uploading}
        >
          {recording ? "⏹" : "🎤"}
        </button>
        <textarea
          rows={1}
          value={text}
          maxLength={2000}
          placeholder="说点什么…"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <button type="button" className="btn primary" onClick={submit} disabled={uploading}>
          {uploading ? "发送中…" : "发送"}
        </button>
      </div>
      {cameraOpen && (
        <CameraModal
          title="拍照发送"
          onCapture={(file) => {
            setCameraOpen(false);
            uploadImage(file);
          }}
          onClose={() => setCameraOpen(false)}
        />
      )}
    </div>
  );
}
