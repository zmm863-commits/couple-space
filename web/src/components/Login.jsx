// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { api } from "../api.js";
import { Petals } from "./Decor.jsx";
import { isNativeApp } from "../photo.js";

export default function Login({ onLogin, theme = "sweet", onToggleTheme }) {
  const [mode, setMode] = useState("login");
  const [status, setStatus] = useState(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState(
    () => new URLSearchParams(window.location.search).get("invite") || "",
  );
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [qrTarget, setQrTarget] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("/api/auth/status", { auth: false })
      .then((data) => {
        setStatus(data);
        if (data.userCount === 0 || (inviteCode && !data.full)) setMode("register");
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 扫码打开：登录模式只打开站点；注册模式且已填邀请码时把邀请码带进二维码
  useEffect(() => {
    let active = true;
    const url = new URL(window.location.origin + window.location.pathname);
    if (mode === "register" && inviteCode.trim()) url.searchParams.set("invite", inviteCode.trim());
    setQrTarget(url.toString());
    QRCode.toDataURL(url.toString(), {
      width: 240,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#0b0f17", light: "#ffffff" },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [mode, inviteCode]);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (!name.trim() || !password) {
      setError("请填写昵称和口令");
      return;
    }
    setBusy(true);
    try {
      const data =
        mode === "login"
          ? await api("/api/auth/login", {
              method: "POST",
              auth: false,
              body: { name: name.trim(), password },
            })
          : await api("/api/auth/register", {
              method: "POST",
              auth: false,
              body: { name: name.trim(), password, inviteCode: inviteCode.trim() },
            });
      await onLogin(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <Petals />
      <div className="login-orb orb-1" />
      <div className="login-orb orb-2" />
      {onToggleTheme && (
        <button
          type="button"
          className="login-theme-toggle"
          aria-label="切换主题"
          title={theme === "sweet" ? "切换到夜幕极光" : "切换到奶油蜜桃"}
          onClick={onToggleTheme}
        >
          {theme === "sweet" ? "🌙" : "☀️"}
        </button>
      )}
      <div className="login-card">
        <div className="login-brand">
          <span aria-hidden="true">💞</span> 双人小窝
        </div>
        <p className="login-sub">两个人，一个窝。一起看、一起听、一起玩。</p>

        <div className="login-switch">
          <button
            type="button"
            className={mode === "login" ? "active" : ""}
            onClick={() => {
              setMode("login");
              setError("");
            }}
          >
            登录
          </button>
          <button
            type="button"
            className={mode === "register" ? "active" : ""}
            onClick={() => {
              setMode("register");
              setError("");
            }}
          >
            创建账号
          </button>
        </div>

        <form onSubmit={submit} className="login-form">
          <label>
            <span>昵称</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={20}
              placeholder="例如：小明"
              autoComplete="username"
              autoFocus
            />
          </label>
          <label>
            <span>口令</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              maxLength={64}
              placeholder="至少 4 位"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
            />
          </label>
          {mode === "register" && (
            <label>
              <span>邀请码</span>
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                maxLength={40}
                placeholder="部署时设置的邀请码（见 .env 的 INVITE_CODE）"
                autoCapitalize="characters"
              />
            </label>
          )}
          {error && <div className="form-error">{error}</div>}
          <button className="btn primary full" type="submit" disabled={busy}>
            {busy ? "请稍候…" : mode === "login" ? "进入双人小窝" : "创建账号并进入"}
          </button>
        </form>

        {qrDataUrl && !isNativeApp() && (
          <div className="login-qr">
            <img src={qrDataUrl} alt="扫码在手机上打开双人小窝" />
            <div className="login-qr-text">
              <strong>手机扫码打开</strong>
              <span className="muted">
                用手机浏览器扫码访问；在 HTTPS 地址下可用应用内相机、视频通话与系统通知。
              </span>
              {mode === "register" && inviteCode.trim() && (
                <span className="muted">二维码已包含邀请码，对方扫码打开后会自动填入。</span>
              )}
              <code className="login-qr-url">{qrTarget.replace(/^https?:\/\//, "")}</code>
            </div>
          </div>
        )}

        <p className="login-hint">
          {status?.full
            ? "两位成员已经就位，直接登录即可。"
            : "两人共用同一个邀请码注册；满两位成员后不能再注册。"}
          <br />
          邀请码在部署文件的 <code>.env</code>（<code>INVITE_CODE</code>）或服务启动日志里。
        </p>
      </div>
      <p className="login-foot">自托管在极空间 · 只属于你们两个人</p>
    </div>
  );
}
