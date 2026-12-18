// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react";

export function canUseLiveCamera() {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
    Boolean(window.isSecureContext)
  );
}

/**
 * 应用内实时取景相机（getUserMedia）：需要 HTTPS（安全上下文）。
 * HTTP 下不可用，由调用方降级到系统相机（input capture）或 Capacitor Camera。
 */
export default function CameraModal({ onCapture, onClose, title = "拍照", facing = "environment" }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState(facing);

  function stopStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }

  async function start(facingMode) {
    stopStream();
    setReady(false);
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setReady(true);
    } catch (err) {
      if (err?.name === "NotAllowedError") {
        setError("相机权限被拒绝，请在浏览器里允许相机权限后重试");
      } else if (err?.name === "NotFoundError") {
        setError("没有找到可用的摄像头");
      } else {
        setError(`无法打开相机：${err?.message || err}`);
      }
    }
  }

  useEffect(() => {
    start(mode);
    return () => stopStream();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function switchCamera() {
    const next = mode === "environment" ? "user" : "environment";
    setMode(next);
    start(next);
  }

  async function capture() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    setBusy(true);
    try {
      const canvas = document.createElement("canvas");
      const maxSide = 1600;
      const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext("2d");
      if (mode === "user") {
        // 前置摄像头画面镜像，拍出的照片按所见即所得
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      if (!blob) throw new Error("拍照失败，请重试");
      const file = new File([blob], `camera-${Date.now()}.jpg`, { type: "image/jpeg" });
      stopStream();
      onCapture(file);
    } catch (err) {
      setError(err.message || "拍照失败");
      setBusy(false);
    }
  }

  function close() {
    stopStream();
    onClose();
  }

  return (
    <div className="camera-modal" role="dialog" aria-modal="true" aria-label={title}>
      <div className="camera-inner">
        <div className="camera-head">
          <span>{title}</span>
          <button type="button" className="btn ghost small" onClick={close}>
            关闭
          </button>
        </div>
        <div className="camera-stage">
          <video
            ref={videoRef}
            className={`camera-video ${mode === "user" ? "mirror" : ""}`}
            playsInline
            muted
            autoPlay
          />
          {!ready && !error && <div className="camera-hint">正在打开相机…</div>}
          {error && (
            <div className="camera-error">
              <p>{error}</p>
              <button type="button" className="btn small" onClick={() => start(mode)}>
                重试
              </button>
            </div>
          )}
        </div>
        <div className="camera-controls">
          <button type="button" className="btn" onClick={switchCamera} disabled={!ready}>
            切换摄像头
          </button>
          <button
            type="button"
            className="camera-shutter"
            onClick={capture}
            disabled={!ready || busy}
            aria-label="拍照"
            title="拍照"
          />
          <button type="button" className="btn ghost" onClick={close}>
            取消
          </button>
        </div>
      </div>
    </div>
  );
}
