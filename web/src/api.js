// SPDX-License-Identifier: AGPL-3.0-only
const TOKEN_KEY = "couple_token";

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* 忽略隐私模式下的存储失败 */
  }
}

// 服务器地址：Web 端默认同源；原生 App（Capacitor WebView）默认连作者实例的 HTTPS 入口，
// 并可在登录页「服务器地址」里改成任意自部署地址（localStorage 记忆；构建时可用 VITE_API_BASE 覆盖默认值）。
const API_BASE_KEY = "couple_api_base";

function normalizeBase(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

function readStoredBase() {
  try {
    return normalizeBase(localStorage.getItem(API_BASE_KEY) || "");
  } catch {
    return "";
  }
}

function computeDefaultBase() {
  const injected = import.meta.env.VITE_API_BASE;
  if (injected) return normalizeBase(injected);
  const isCapacitor =
    window.location.protocol === "capacitor:" ||
    (window.location.hostname === "localhost" && !window.location.port);
  if (isCapacitor) return "https://couple.ppcat.online";
  return "";
}

let apiBase = readStoredBase() || computeDefaultBase();

export function getApiBase() {
  return apiBase;
}

// 传入空串 = 恢复默认地址；返回实际生效的地址
export function setApiBase(value) {
  const next = normalizeBase(value);
  apiBase = next || computeDefaultBase();
  try {
    if (next) localStorage.setItem(API_BASE_KEY, next);
    else localStorage.removeItem(API_BASE_KEY);
  } catch {
    /* 忽略隐私模式下的存储失败 */
  }
  return apiBase;
}

export async function api(path, { method = "GET", body, form, auth = true } = {}) {
  const headers = {};
  if (auth) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  let payload;
  if (form) {
    payload = form;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(apiBase + path, { method, headers, body: payload });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const error = new Error(data?.error || `请求失败（${res.status}）`);
    error.status = res.status;
    throw error;
  }
  return data;
}

export function mediaUrl(path) {
  const token = getToken();
  const sep = path.includes("?") ? "&" : "?";
  return `${apiBase}${path}${sep}token=${encodeURIComponent(token)}`;
}

export function wsUrl() {
  const base = apiBase || window.location.origin;
  return `${base.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(getToken())}`;
}

export function formatTime(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function formatClock(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
