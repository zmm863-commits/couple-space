// SPDX-License-Identifier: AGPL-3.0-only
// 视频同款（周期 015）：3 个视频模板 + 内置 WebAudio 合成配乐（或本地音乐）+ Canvas 动画预览
// + MediaRecorder 本地录制导出（720×1280 / 30fps / 8 秒）→ 保存或发到我们的相册
// 全部图形/动画/配乐为项目内自写代码（系统字体 + emoji + WebAudio 振荡器合成），无第三方素材/音乐/字体。
import { useEffect, useMemo, useRef, useState } from "react";
import { api, mediaUrl } from "../api.js";

const VW = 720;
const VH = 1280;
const FPS = 30;
const SANS = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';
const SERIF = '"Songti SC", "STSong", "Noto Serif SC", Georgia, serif';
const EMOJI_FONT = '"Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", sans-serif';

const VIDEO_TEMPLATES = [
  {
    id: "beat",
    name: "心动卡点",
    tag: "卡点",
    emoji: "💓",
    need: 5,
    duration: 8,
    desc: "5 张照片跟着鼓点切换，弹跳贴纸 + 白闪",
    music: "beat",
    defaultTitle: "心动卡点",
    defaultQuote: "每一拍，都是喜欢你。",
    art: ["#ffd9e6", "#ffe1cd", "#f2d9ff"],
    ink: "#5a2c3a",
    accent: "#f472b6",
  },
  {
    id: "film",
    name: "恋爱电影",
    tag: "电影感",
    emoji: "🎞️",
    need: 4,
    duration: 8,
    desc: "宽银幕黑边 + 慢推镜 + 字幕，八音盒配乐",
    music: "musicbox",
    defaultTitle: "我们的电影",
    defaultQuote: "主角是你，也是我。",
    art: ["#1d1425", "#3a2440", "#5b3a57"],
    ink: "#fff6ea",
    accent: "#f4c77a",
  },
  {
    id: "party",
    name: "生日快乐",
    tag: "生日",
    emoji: "🎂",
    need: 3,
    duration: 8,
    desc: "彩带泡泡 + 生日祝福 + 欢快配乐",
    music: "party",
    defaultTitle: "生日快乐呀",
    defaultQuote: "又陪你长大一岁，新的一岁也要一起。",
    art: ["#fff0bf", "#ffd7e3", "#dfe6ff"],
    ink: "#5a2b2b",
    accent: "#fb7185",
  },
];

const BGM_OPTIONS = [
  { id: "beat", label: "💓 心动节拍" },
  { id: "musicbox", label: "🎶 八音盒" },
  { id: "party", label: "🎉 欢快派对" },
];

/* ------------------------------ 绘制工具 ------------------------------ */
function hexA(hex, alpha) {
  const h = String(hex || "").replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full || "f472b6", 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

function easeOut(x) {
  const v = clamp01(x);
  return 1 - Math.pow(1 - v, 3);
}

function rrPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillRR(ctx, x, y, w, h, r, fill) {
  rrPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawText(ctx, text, x, y, opts = {}) {
  const { size = 30, weight = 600, family = SANS, color = "#000", align = "center", alpha = 1, baseline = "middle" } = opts;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = `${weight} ${Math.round(size)}px ${family}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(String(text || ""), x, y);
  ctx.restore();
}

function fitText(ctx, text, x, y, maxW, opts = {}) {
  const { size = 48, min = 24, weight = 700, family = SERIF, color = "#000", align = "center", alpha = 1 } = opts;
  let s = size;
  const value = String(text || "");
  ctx.save();
  while (s > min) {
    ctx.font = `${weight} ${Math.round(s)}px ${family}`;
    if (ctx.measureText(value).width <= maxW) break;
    s -= 2;
  }
  ctx.restore();
  drawText(ctx, value, x, y, { size: s, weight, family, color, align, alpha });
}

function wrap2(ctx, text, maxW, size, weight, family) {
  ctx.save();
  ctx.font = `${weight} ${size}px ${family}`;
  const lines = [];
  let line = "";
  for (const ch of String(text || "").trim()) {
    if (ch === "\n") {
      lines.push(line);
      line = "";
      continue;
    }
    if (line && ctx.measureText(line + ch).width > maxW) {
      lines.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  if (line) lines.push(line);
  ctx.restore();
  return lines.slice(0, 2);
}

function drawEmoji(ctx, emoji, x, y, size, rotate = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.font = `${Math.round(size)}px ${EMOJI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emoji, 0, 0);
  ctx.restore();
}

function drawCoverZoom(ctx, img, x, y, w, h, r = 0, zoom = 1, px = 0.5, py = 0.5) {
  ctx.save();
  rrPath(ctx, x, y, w, h, r);
  ctx.clip();
  if (img) {
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const s = Math.max(w / iw, h / ih) * zoom;
    const dw = iw * s;
    const dh = ih * s;
    ctx.drawImage(img, x + (w - dw) * px, y + (h - dh) * py, dw, dh);
  } else {
    ctx.fillStyle = "rgba(255,255,255,.45)";
    ctx.fillRect(x, y, w, h);
    ctx.save();
    ctx.font = `${Math.round(Math.min(w, h) * 0.16)}px ${EMOJI_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("📷", x + w / 2, y + h / 2);
    ctx.restore();
  }
  ctx.restore();
}

/* ------------------------------ 三个视频模板画面 ------------------------------ */
function drawBeat(ctx, W, H, t, tpl, o) {
  const { imgs, title, quote, names, dateText } = o;
  const n = tpl.need;
  const segLen = tpl.duration / n;
  const idx = Math.min(n - 1, Math.floor(t / segLen));
  const local = clamp01((t - idx * segLen) / segLen);
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#ffe4ec");
  bg.addColorStop(0.55, "#ffe1d2");
  bg.addColorStop(1, "#f5dcff");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const blobs = [
    [0.16 + 0.04 * Math.sin(t * 1.3), 0.14, "rgba(244,114,182,.28)"],
    [0.86, 0.22 + 0.05 * Math.cos(t), "rgba(251,146,60,.22)"],
    [0.5, 0.92, "rgba(192,132,252,.2)"],
  ];
  for (const [bx, by, c] of blobs) {
    const rg = ctx.createRadialGradient(W * bx, H * by, 0, W * bx, H * by, W * 0.55);
    rg.addColorStop(0, c);
    rg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  }
  drawText(ctx, "H E A R T B E A T", W / 2, 78, { size: 18, weight: 600, color: "#b5738a" });
  fitText(ctx, title, W / 2, 150, 600, { size: 58, weight: 800, family: SERIF, color: tpl.ink });
  for (let i = 0; i < 5; i += 1) {
    ctx.beginPath();
    ctx.arc(W / 2 - 44 + i * 22, 200, 4, 0, Math.PI * 2);
    ctx.fillStyle = i <= idx ? tpl.accent : "rgba(90,44,58,.18)";
    ctx.fill();
  }
  const angle = (idx % 2 === 0 ? -1 : 1) * (2 + (idx % 3));
  const popIn = 1 - easeOut(Math.min(1, local / 0.14)) * 0.09;
  const zoom = 1.04 + 0.08 * local;
  ctx.save();
  ctx.translate(W / 2, 560);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.scale(popIn, popIn);
  ctx.shadowColor = "rgba(90, 44, 58, 0.25)";
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 14;
  fillRR(ctx, -248, -296, 496, 592, 34, "#fffdfb");
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  drawCoverZoom(ctx, imgs[idx], -232, -280, 464, 560, 22, zoom, 0.5 + 0.12 * (idx % 2 ? 1 : -1) * (local - 0.5), 0.45 + 0.1 * local);
  ctx.restore();
  if (local < 0.09) {
    ctx.fillStyle = `rgba(255,255,255,${0.42 * (1 - local / 0.09)})`;
    ctx.fillRect(0, 0, W, H);
  }
  const emojis = ["💗", "✨", "🎀", "🫧", "💞", "🌸"];
  const spots = [[88, 270], [640, 330], [72, 870], [652, 860], [606, 222], [98, 430]];
  for (let i = 0; i < emojis.length; i += 1) {
    const phase = ((t + i * 0.31) / 1.0) % 1;
    const sc = Math.sin(Math.PI * phase);
    if (sc <= 0.05) continue;
    ctx.save();
    ctx.globalAlpha = 0.9 * sc;
    ctx.translate(spots[i][0], spots[i][1] + Math.sin(t * 2 + i) * 8);
    ctx.rotate((i % 2 ? 1 : -1) * 0.25 + Math.sin(t * 2 + i) * 0.12);
    ctx.font = `${Math.round(38 + 16 * sc)}px ${EMOJI_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emojis[i], 0, 0);
    ctx.restore();
  }
  const lines = wrap2(ctx, quote, 600, 30, 600, SERIF);
  lines.forEach((l, i) => drawText(ctx, l, W / 2, 1030 + i * 44, { size: 30, weight: 600, family: SERIF, color: hexA(tpl.ink, 0.9) }));
  drawText(ctx, `${names.mine}  ❤  ${names.partner}`, W / 2, 1140, { size: 28, weight: 700, family: SERIF, color: tpl.ink });
  const pillText = `${dateText} · 心动卡点`;
  ctx.save();
  ctx.font = `600 20px ${SANS}`;
  const tw = ctx.measureText(pillText).width;
  ctx.restore();
  fillRR(ctx, W / 2 - tw / 2 - 20, 1170, tw + 40, 38, 19, "rgba(255,253,251,.85)");
  drawText(ctx, pillText, W / 2, 1190, { size: 20, weight: 600, color: "#b5456d" });
  for (let i = 0; i < n; i += 1) fillRR(ctx, W / 2 - 5 * 34 + i * 36 + 5, 1232, 26, 5, 3, i <= idx ? tpl.accent : "rgba(90,44,58,.16)");
}

function drawFilm(ctx, W, H, t, tpl, o) {
  const { imgs, title, quote, names, dateText } = o;
  const n = tpl.need;
  const segLen = tpl.duration / n;
  const idx = Math.min(n - 1, Math.floor(t / segLen));
  const local = clamp01((t - idx * segLen) / segLen);
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#18101f");
  bg.addColorStop(1, "#2f1c33");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const top = 132;
  const bottom = H - 132;
  ctx.fillStyle = "#0c0812";
  ctx.fillRect(0, 0, W, top);
  ctx.fillRect(0, bottom, W, 132);
  const fh = bottom - top;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, W, fh);
  ctx.clip();
  const zoom = 1.08 + 0.1 * local;
  const pan = (idx % 2 ? 1 : -1) * (local - 0.5) * 24;
  drawCoverZoom(ctx, imgs[idx], 0, top, W, fh, 0, zoom, 0.5 + pan / W, 0.5);
  ctx.fillStyle = "rgba(244,199,122,0.10)";
  ctx.fillRect(0, top, W, fh);
  const vg = ctx.createRadialGradient(W / 2, top + fh / 2, W * 0.25, W / 2, top + fh / 2, W * 0.78);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(8,4,12,0.55)");
  ctx.fillStyle = vg;
  ctx.fillRect(0, top, W, fh);
  if (local < 0.32) {
    ctx.fillStyle = `rgba(10,6,14,${0.55 * (1 - local / 0.32)})`;
    ctx.fillRect(0, top, W, fh);
  }
  const alphaT = easeOut(Math.min(1, local / 0.35));
  ctx.save();
  ctx.globalAlpha = 0.6 + 0.4 * alphaT;
  fitText(ctx, title, W / 2, top + fh - 240, 600, { size: 50, weight: 700, family: SERIF, color: "#fff6ea" });
  const lines = wrap2(ctx, quote, 580, 28, 500, SERIF);
  lines.forEach((l, i) => drawText(ctx, l, W / 2, top + fh - 168 + i * 40, { size: 28, weight: 500, family: SERIF, color: "rgba(255,246,234,.88)" }));
  ctx.restore();
  for (let i = 0; i < 90; i += 1) {
    ctx.fillStyle = `rgba(255,255,255,${0.03 + ((i * 7) % 5) * 0.012})`;
    ctx.fillRect((i * 137 + Math.floor(t * 60) * 53) % W, top + ((i * 211 + Math.floor(t * 60) * 97) % fh), 2, 2);
  }
  ctx.restore();
  drawText(ctx, "O U R   L I T T L E   F I L M", W / 2, 66, { size: 19, weight: 600, color: "rgba(255,246,234,.62)" });
  drawText(ctx, `00:0${Math.min(9, Math.floor(t))} / 00:08`, W - 48, 66, { size: 16, weight: 600, color: "rgba(244,199,122,.7)", align: "right" });
  drawText(ctx, `${names.mine}  ❤  ${names.partner}`, W / 2, bottom + 58, { size: 28, weight: 700, family: SERIF, color: "#fff6ea" });
  drawText(ctx, `${dateText} · 恋爱电影`, W / 2, bottom + 100, { size: 19, weight: 500, color: "rgba(244,199,122,.7)" });
  for (let x = 24; x < W - 24; x += 36) {
    fillRR(ctx, x, 26, 16, 10, 3, "rgba(255,255,255,.1)");
    fillRR(ctx, x, bottom + 22, 16, 10, 3, "rgba(255,255,255,.1)");
  }
}

function drawParty(ctx, W, H, t, tpl, o) {
  const { imgs, title, quote, names, dateText } = o;
  const n = tpl.need;
  const segLen = tpl.duration / n;
  const idx = Math.min(n - 1, Math.floor(t / segLen));
  const local = clamp01((t - idx * segLen) / segLen);
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#fff3c9");
  bg.addColorStop(0.55, "#ffdbe6");
  bg.addColorStop(1, "#e3e8ff");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const colors = ["#fb7185", "#fbbf24", "#60a5fa", "#f472b6", "#34d399", "#a78bfa"];
  for (let i = 0; i < 34; i += 1) {
    const x = (i * 89 + 40 + Math.sin(t * (0.8 + (i % 4) * 0.3) + i) * 26 + W) % W;
    const y = (((i * 67 + 30) + t * (70 + (i % 5) * 26)) % (H + 40)) - 20;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * (1 + (i % 3) * 0.7) + i);
    ctx.fillStyle = colors[i % colors.length];
    ctx.globalAlpha = 0.78;
    ctx.fillRect(-5, -3, 10, 6);
    ctx.restore();
  }
  for (let i = 0; i < 7; i += 1) {
    const bx = (i * 113 + 60 + Math.sin(t * 0.9 + i) * 18) % W;
    const by = H - ((t * (34 + i * 7) + i * 120) % (H + 80));
    ctx.beginPath();
    ctx.arc(bx, by, 14 + (i % 3) * 9, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,255,255,.55)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  drawText(ctx, "H A P P Y   B I R T H D A Y", W / 2, 82, { size: 20, weight: 700, color: "#b45a6c" });
  const bounce = Math.sin(t * 4.2) * 6;
  fitText(ctx, title, W / 2, 170 + bounce, 620, { size: 72, weight: 800, family: SERIF, color: tpl.ink });
  drawEmoji(ctx, "🎂", 92, 190, 54, -8);
  drawEmoji(ctx, "🎈", 634, 178, 50, 8);
  drawEmoji(ctx, "🎉", 594, 260, 38, 12);
  const popIn = 1 - easeOut(Math.min(1, local / 0.16)) * 0.1;
  const angle = (idx % 2 ? 1 : -1) * 2.5;
  ctx.save();
  ctx.translate(W / 2, 580);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.scale(popIn, popIn);
  ctx.shadowColor = "rgba(120,60,80,.22)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 12;
  fillRR(ctx, -268, -268, 536, 536, 44, "#fffdfb");
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  fillRR(ctx, -252, -252, 504, 504, 30, "#ffe9ef");
  drawCoverZoom(ctx, imgs[idx], -252, -252, 504, 504, 30, 1.05 + 0.06 * local, 0.5, 0.5);
  ctx.restore();
  drawEmoji(ctx, "🎁", 78, 820, 50, -10);
  drawEmoji(ctx, "🎈", 646, 800, 44, 8);
  const lines = wrap2(ctx, quote, 600, 30, 600, SERIF);
  lines.forEach((l, i) => drawText(ctx, l, W / 2, 928 + i * 44, { size: 30, weight: 600, family: SERIF, color: hexA(tpl.ink, 0.9) }));
  drawText(ctx, `${names.mine}  ❤  ${names.partner}`, W / 2, 1044, { size: 30, weight: 700, family: SERIF, color: tpl.ink });
  const pillText = `又长一岁啦 · ${dateText}`;
  ctx.save();
  ctx.font = `600 20px ${SANS}`;
  const tw = ctx.measureText(pillText).width;
  ctx.restore();
  fillRR(ctx, W / 2 - tw / 2 - 22, 1080, tw + 44, 40, 20, "rgba(255,253,251,.88)");
  drawText(ctx, pillText, W / 2, 1101, { size: 20, weight: 600, color: "#be185d" });
  for (let i = 0; i < n; i += 1) fillRR(ctx, W / 2 - 5 * 34 + i * 36 + 5, 1174, 26, 5, 3, i <= idx ? tpl.accent : "rgba(90,43,43,.16)");
}

function drawVideoFrame(ctx, W, H, tpl, opts, t) {
  const time = Math.min(tpl.duration, Math.max(0, t));
  if (tpl.id === "film") drawFilm(ctx, W, H, time, tpl, opts);
  else if (tpl.id === "party") drawParty(ctx, W, H, time, tpl, opts);
  else drawBeat(ctx, W, H, time, tpl, opts);
}

/* ------------------------------ 配乐（WebAudio 合成，无版权） ------------------------------ */
function makeNoiseBuffer(ctx) {
  const len = Math.floor(ctx.sampleRate * 0.25);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) d[i] = Math.random() * 2 - 1;
  return buf;
}

// kind: beat / musicbox / party / file（buffer=AudioBuffer）；out：默认扬声器，录制时传 MediaStreamAudioDestinationNode；返回 stop()
function scheduleBgm(ctx, kind, buffer, startAt, out, seconds = 8) {
  const dest = out || ctx.destination;
  const stops = [];
  const tone = (freq, t, dur, opts = {}) => {
    const { type = "sine", gain = 0.1, attack = 0.01 } = opts;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack + 0.02, dur));
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.06);
    stops.push(() => {
      try {
        o.stop();
      } catch {
        /* ignore */
      }
      try {
        o.disconnect();
      } catch {
        /* ignore */
      }
    });
  };
  const noise = (t, dur, gain = 0.06, freq = 5000, q = 0.9) => {
    const src = ctx.createBufferSource();
    src.buffer = makeNoiseBuffer(ctx);
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(dest);
    src.start(t);
    src.stop(t + dur + 0.02);
    stops.push(() => {
      try {
        src.stop();
      } catch {
        /* ignore */
      }
      try {
        src.disconnect();
      } catch {
        /* ignore */
      }
    });
  };
  const kick = (t, gain = 0.3) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.16);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + 0.26);
    stops.push(() => {
      try {
        o.stop();
      } catch {
        /* ignore */
      }
      try {
        o.disconnect();
      } catch {
        /* ignore */
      }
    });
  };

  if (kind === "file" && buffer) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.85, startAt);
    g.gain.setValueAtTime(0.85, startAt + Math.max(0, seconds - 0.7));
    g.gain.exponentialRampToValueAtTime(0.0001, startAt + seconds + 0.25);
    src.connect(g);
    g.connect(dest);
    src.start(startAt, 0, seconds + 0.4);
    stops.push(() => {
      try {
        src.stop();
      } catch {
        /* ignore */
      }
      try {
        src.disconnect();
      } catch {
        /* ignore */
      }
    });
    return () => stops.forEach((fn) => fn());
  }

  if (kind === "film" || kind === "musicbox") {
    const chords = [
      [523.25, 659.25, 783.99, 1046.5],
      [440.0, 523.25, 659.25, 880.0],
      [349.23, 440.0, 523.25, 698.46],
      [392.0, 493.88, 587.33, 783.99],
    ];
    const melody = [1046.5, 1318.5, 1174.66, 1046.5, 880.0, 1046.5, 1174.66, 1318.5, 1396.9, 1318.5, 1174.66, 1046.5, 987.77, 880.0, 783.99, 880.0];
    for (let bar = 0; bar < 4; bar += 1) {
      const t0 = startAt + bar * 2;
      const ch = chords[bar];
      for (let i = 0; i < 8; i += 1) tone(ch[i % 4] * 2, t0 + i * 0.25, 0.5, { type: "sine", gain: 0.032, attack: 0.006 });
      tone(ch[0] / 2, t0, 1.9, { type: "sine", gain: 0.05, attack: 0.25 });
      tone(ch[2] / 2, t0, 1.9, { type: "sine", gain: 0.03, attack: 0.3 });
    }
    for (let i = 0; i < 16; i += 1) tone(melody[i], startAt + i * 0.5, 0.55, { type: "sine", gain: 0.055, attack: 0.008 });
    return () => stops.forEach((fn) => fn());
  }

  if (kind === "party") {
    const B = 0.4;
    const chords = [
      [261.63, 329.63, 392.0],
      [349.23, 440.0, 523.25],
      [392.0, 493.88, 587.33],
      [261.63, 329.63, 392.0],
    ];
    const mel = [783.99, 783.99, 880.0, 1046.5, 880.0, 783.99, 659.25, 783.99, 880.0, 880.0, 1046.5, 1174.66, 1046.5, 880.0, 783.99, 880.0, 1046.5, 1046.5, 1174.66, 1318.5];
    for (let bar = 0; bar < 4; bar += 1) {
      const t0 = startAt + bar * 2;
      const ch = chords[bar];
      for (let b = 0; b < 5; b += 1) {
        const tb = t0 + b * B;
        kick(tb, 0.22);
        if (b % 2 === 1) noise(tb, 0.08, 0.055, 1800, 0.8);
        noise(tb + B / 2, 0.03, 0.028, 9000, 1.1);
        tone(ch[b % 3] * 2, tb, 0.22, { type: "square", gain: 0.026 });
      }
      tone(ch[0] / 2, t0, 1.9, { type: "triangle", gain: 0.05, attack: 0.03 });
    }
    for (let i = 0; i < 20; i += 1) tone(mel[i], startAt + i * B, 0.3, { type: "triangle", gain: 0.06, attack: 0.01 });
    return () => stops.forEach((fn) => fn());
  }

  // beat（默认）
  const chords = [
    [261.63, 329.63, 392.0, 523.25],
    [196.0, 246.94, 293.66, 392.0],
    [220.0, 261.63, 329.63, 440.0],
    [174.61, 220.0, 261.63, 349.23],
  ];
  const lead = [659.25, 783.99, 880.0, 783.99, 659.25, 587.33, 523.25, 587.33, 659.25, 783.99, 1046.5, 880.0, 783.99, 659.25, 587.33, 523.25];
  for (let bar = 0; bar < 4; bar += 1) {
    const t0 = startAt + bar * 2;
    const ch = chords[bar];
    for (let i = 0; i < 8; i += 1) tone(ch[i % 4] * 2, t0 + i * 0.25, 0.2, { type: "triangle", gain: 0.04 });
    tone(ch[0] / 2, t0, 1.8, { type: "sine", gain: 0.06, attack: 0.05 });
    for (let b = 0; b < 4; b += 1) {
      const tb = t0 + b * 0.5;
      if (b === 0 || b === 2) kick(tb, 0.28);
      else noise(tb, 0.09, 0.06, 2200, 0.7);
      noise(tb + 0.25, 0.04, 0.022, 8000, 1.2);
    }
  }
  for (let i = 0; i < 16; i += 1) tone(lead[i], startAt + i * 0.5, 0.32, { type: "triangle", gain: 0.048, attack: 0.02 });
  return () => stops.forEach((fn) => fn());
}

/* ------------------------------ 图片加载 ------------------------------ */
const V_IMG_CACHE = new Map();
function loadVImg(src) {
  if (!src) return Promise.resolve(null);
  if (V_IMG_CACHE.has(src)) return V_IMG_CACHE.get(src);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  V_IMG_CACHE.set(src, p);
  return p;
}

function loadSlotImages(slots, need) {
  return Promise.all(Array.from({ length: need }, (_, i) => (slots[i] ? loadVImg(mediaUrl(slots[i].url)) : Promise.resolve(null))));
}

function pickVideoMime() {
  if (typeof MediaRecorder === "undefined") return "";
  const cands = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4"];
  for (const m of cands) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch {
      /* ignore */
    }
  }
  return "";
}

function dateTextNow() {
  const d = new Date();
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

/* ------------------------------ 组件 ------------------------------ */
export default function VideoStudio({ photos = [], user, partner, onPublished, showToast }) {
  const [activeTpl, setActiveTpl] = useState(null);
  const [slots, setSlots] = useState([]);
  const [activeSlot, setActiveSlot] = useState(null);
  const [title, setTitle] = useState("");
  const [quote, setQuote] = useState("");
  const [musicKind, setMusicKind] = useState("beat");
  const [userMusic, setUserMusic] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [phase, setPhase] = useState("edit");
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef(null);
  const musicInputRef = useRef(null);
  const audioCtxRef = useRef(null);
  const playRafRef = useRef(0);
  const playStopRef = useRef(null);
  const recRafRef = useRef(0);
  const recordingRef = useRef(false);
  const resultRef = useRef(null);

  const photoPool = useMemo(() => {
    const imgs = (photos || []).filter((p) => p.mediaType !== "video" && p.url);
    return [...imgs].sort(
      (a, b) => Number(String(a.caption || "").startsWith("#同款")) - Number(String(b.caption || "").startsWith("#同款")),
    );
  }, [photos]);

  const names = useMemo(
    () => ({
      mine: user?.name?.slice(-1) || "我",
      partner: partner?.name?.slice(-1) || "TA",
    }),
    [user?.name, partner?.name],
  );
  const dateText = dateTextNow();
  const tpl = activeTpl;

  const musicFor = (id) => {
    if (id === "file" && userMusic) return { kind: "file", buffer: userMusic.buffer };
    return { kind: BGM_OPTIONS.some((b) => b.id === id) ? id : "beat", buffer: null };
  };

  const frameOpts = (imgs, t) => ({
    imgs,
    title: (title.trim() || t?.defaultTitle || "").slice(0, 24),
    quote: (quote.trim() || t?.defaultQuote || "").slice(0, 60),
    names,
    dateText,
  });

  const stopPreview = () => {
    cancelAnimationFrame(playRafRef.current);
    if (playStopRef.current) {
      try {
        playStopRef.current();
      } catch {
        /* ignore */
      }
      playStopRef.current = null;
    }
    setPreviewing(false);
  };

  const closeEditor = () => {
    if (recordingRef.current || phase === "rendering") return;
    stopPreview();
    if (resultRef.current) {
      URL.revokeObjectURL(resultRef.current);
      resultRef.current = null;
    }
    setActiveTpl(null);
    setPhase("edit");
    setResult(null);
    setProgress(0);
    setPreviewing(false);
    setError("");
    setActiveSlot(null);
  };

  const openEditor = (item) => {
    stopPreview();
    const preset = Array.from({ length: item.need }, (_, i) => (photoPool.length ? photoPool[i % photoPool.length] : null));
    setActiveTpl(item);
    setSlots(preset);
    setActiveSlot(null);
    setTitle(item.defaultTitle);
    setQuote(item.defaultQuote);
    setMusicKind(item.music);
    setUserMusic(null);
    setPhase("edit");
    setProgress(0);
    setResult(null);
    setPreviewing(false);
    setError("");
  };

  // 静态首帧（编辑时实时更新）
  useEffect(() => {
    if (!tpl || phase !== "edit" || previewing) return undefined;
    let cancelled = false;
    (async () => {
      const imgs = await loadSlotImages(slots, tpl.need);
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      drawVideoFrame(ctx, VW, VH, tpl, frameOpts(imgs, tpl), 0.4);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tpl, slots, title, quote, phase, previewing, names, dateText]);

  // Esc / 锁滚动
  useEffect(() => {
    if (!tpl) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !recordingRef.current) closeEditor();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tpl, phase]);

  // 卸载清理
  useEffect(
    () => () => {
      cancelAnimationFrame(playRafRef.current);
      cancelAnimationFrame(recRafRef.current);
      if (playStopRef.current) {
        try {
          playStopRef.current();
        } catch {
          /* ignore */
        }
      }
      if (resultRef.current) URL.revokeObjectURL(resultRef.current);
      if (audioCtxRef.current) {
        try {
          audioCtxRef.current.close();
        } catch {
          /* ignore */
        }
      }
    },
    [],
  );

  const ensureAudioCtx = async () => {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtxRef.current) audioCtxRef.current = new AC();
    try {
      await audioCtxRef.current.resume();
    } catch {
      /* ignore */
    }
    return audioCtxRef.current;
  };

  async function playPreview() {
    if (!tpl || previewing || phase === "rendering") return;
    stopPreview();
    setError("");
    const canvas = canvasRef.current;
    if (!canvas) return;
    const imgs = await loadSlotImages(slots, tpl.need);
    const actx = await ensureAudioCtx();
    const use = musicFor(musicKind);
    const music = actx ? scheduleBgm(actx, use.kind, use.buffer, actx.currentTime + 0.12, actx.destination, tpl.duration) : null;
    const opts = frameOpts(imgs, tpl);
    const ctx = canvas.getContext("2d");
    const t0 = performance.now();
    setPreviewing(true);
    playStopRef.current = () => {
      if (music) music();
      cancelAnimationFrame(playRafRef.current);
    };
    const tick = () => {
      const elapsed = (performance.now() - t0) / 1000;
      drawVideoFrame(ctx, VW, VH, tpl, opts, Math.min(elapsed, tpl.duration));
      if (elapsed >= tpl.duration) {
        if (music) music();
        playRafRef.current = 0;
        playStopRef.current = null;
        setPreviewing(false);
        drawVideoFrame(ctx, VW, VH, tpl, opts, 0.4);
        return;
      }
      playRafRef.current = requestAnimationFrame(tick);
    };
    playRafRef.current = requestAnimationFrame(tick);
  }

  async function generateVideo() {
    if (!tpl || phase === "rendering" || recordingRef.current || previewing) return;
    const filled = slots.slice(0, tpl.need).filter(Boolean).length;
    if (filled < tpl.need) {
      setError(`还差 ${tpl.need - filled} 张照片，点上面的照片格补上吧～`);
      return;
    }
    setError("");
    setProgress(0);
    setPhase("rendering");
    recordingRef.current = true;
    let stream = null;
    let rec = null;
    let stopMusic = null;
    let recycle = null;
    try {
      if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement === "undefined" || !HTMLCanvasElement.prototype.captureStream) {
        throw new Error("这台设备暂不支持视频生成（需要新版 Chrome / Edge / Safari）");
      }
      const mime = pickVideoMime();
      if (!mime) throw new Error("当前浏览器不支持录制视频格式");
      const canvas = canvasRef.current;
      if (!canvas) throw new Error("预览画布未准备好");
      canvas.width = VW;
      canvas.height = VH;
      const ctx = canvas.getContext("2d");
      const imgs = await loadSlotImages(slots, tpl.need);
      const opts = frameOpts(imgs, tpl);
      const actx = await ensureAudioCtx();
      const dest = actx ? actx.createMediaStreamDestination() : null;
      stream = canvas.captureStream(FPS);
      if (dest) {
        for (const track of dest.stream.getAudioTracks()) stream.addTrack(track);
      }
      rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2600000 });
      const chunks = [];
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size) chunks.push(e.data);
      };
      const stopped = new Promise((resolve) => {
        rec.onstop = resolve;
      });
      rec.start(200);
      const t0 = performance.now();
      const use = musicFor(musicKind);
      if (actx && dest) stopMusic = scheduleBgm(actx, use.kind, use.buffer, actx.currentTime + 0.12, dest, tpl.duration);
      await new Promise((resolve) => {
        let lastPct = -1;
        const tick = () => {
          const elapsed = (performance.now() - t0) / 1000;
          const pct = Math.floor(Math.min(1, elapsed / tpl.duration) * 24);
          if (pct !== lastPct) {
            lastPct = pct;
            setProgress(pct / 24);
          }
          drawVideoFrame(ctx, VW, VH, tpl, opts, Math.min(elapsed, tpl.duration));
          if (elapsed >= tpl.duration + 0.25) {
            resolve();
            return;
          }
          recRafRef.current = requestAnimationFrame(tick);
        };
        recRafRef.current = requestAnimationFrame(tick);
      });
      rec.stop();
      await stopped;
      const type = mime.split(";")[0];
      const blob = new Blob(chunks, { type });
      if (!blob.size) throw new Error("生成失败（没有录到内容），请重试");
      const ext = type.includes("mp4") ? "mp4" : "webm";
      if (resultRef.current) URL.revokeObjectURL(resultRef.current);
      const url = URL.createObjectURL(blob);
      resultRef.current = url;
      // 取一帧好看的中段画面做 poster（结果视频不需要点播放就能看到内容）
      let poster = "";
      try {
        drawVideoFrame(ctx, VW, VH, tpl, opts, Math.min(1.15, tpl.duration / 3));
        poster = canvas.toDataURL("image/jpeg", 0.84);
      } catch {
        poster = "";
      }
      setResult({ blob, url, ext, size: blob.size, mime: type, poster });
      setPhase("done");
    } catch (err) {
      setError(err.message || "视频生成失败，请重试");
      setPhase("edit");
    } finally {
      if (stopMusic) {
        try {
          stopMusic();
        } catch {
          /* ignore */
        }
      }
      if (stream) {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            /* ignore */
          }
        }
      }
      recordingRef.current = false;
      if (recycle) recycle();
    }
  }

  async function saveVideo() {
    if (!result || saving) return;
    if (!tpl) return;
    setSaving(true);
    try {
      const a = document.createElement("a");
      a.href = result.url;
      a.download = `双人小窝-${tpl.name}-${Date.now()}.${result.ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast?.("视频已开始保存～（如未开始，可长按/另存上方预览）");
    } catch {
      showToast?.("保存失败，可以长按预览视频另存");
    } finally {
      setSaving(false);
    }
  }

  async function publishVideo() {
    if (!result || publishing || !tpl) return;
    setPublishing(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", result.blob, `couple-video-${tpl.id}-${Date.now()}.${result.ext}`);
      const uploaded = await api("/api/upload", { method: "POST", form });
      const cleanTitle = (title.trim() || tpl.name).slice(0, 36);
      const cleanQuote = (quote.trim() || tpl.defaultQuote).slice(0, 50);
      await api("/api/photos", {
        method: "POST",
        body: {
          url: uploaded.url,
          caption: `#同款 视频·${cleanTitle}｜${cleanQuote}`.slice(0, 180),
          mediaType: "video",
        },
      });
      api("/api/studio/used", { method: "POST", body: { templateId: `video-${tpl.id}` } }).catch(() => {});
      showToast?.("视频已发到我们的相册 🎬 TA 马上也能看到");
      await onPublished?.();
      setPublishing(false);
      closeEditor();
    } catch (err) {
      setError(err.message || "视频发布失败，请重试");
      setPublishing(false);
    }
  }

  async function onPickMusic(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/^audio\//.test(file.type || "")) {
      setError("请选择音频文件（mp3 / m4a / wav 等）");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("音乐文件太大了（≤20MB）");
      return;
    }
    try {
      const actx = await ensureAudioCtx();
      if (!actx) throw new Error("no audio context");
      const arr = await file.arrayBuffer();
      const buffer = await actx.decodeAudioData(arr);
      setUserMusic({ buffer, name: file.name.replace(/\.[^.]+$/, "").slice(0, 22) || "我的音乐" });
      setMusicKind("file");
      setError("");
      showToast?.("已选本地音乐，记得预览听听～");
    } catch {
      setError("这个音乐文件解码失败，换一首试试（mp3 / m4a / wav 更稳）");
    }
  }

  /* ---------- 视频模板广场 ---------- */
  if (!tpl) {
    return (
      <div className="vstudio">
        <section className="vstudio-hero">
          <div className="studio-hero-kicker">VIDEO STUDIO · 视频同款</div>
          <h2>
            把我们的照片
            <br />
            剪成一小段电影
          </h2>
          <p>选一个视频模板，配上内置合成小曲或你喜欢的音乐——生成 8 秒小视频，发到我们的相册，TA 马上就能看。</p>
          <div className="studio-hero-pills" aria-hidden="true">
            <span>💓 心动卡点</span>
            <span>🎞️ 恋爱电影</span>
            <span>🎂 生日快乐</span>
            <span>🎵 内置配乐 / 本地音乐</span>
          </div>
        </section>
        <div className="vstudio-grid">
          {VIDEO_TEMPLATES.map((item) => (
            <button key={item.id} type="button" className="vstudio-card" aria-label={`${item.name}，视频同款`} onClick={() => openEditor(item)}>
              <span className="vstudio-card-art" style={{ background: `linear-gradient(150deg, ${item.art[0]}, ${item.art[1]} 55%, ${item.art[2]})` }}>
                <span className="vstudio-card-emoji" aria-hidden="true">{item.emoji}</span>
                <span className="vstudio-card-play" aria-hidden="true">▶</span>
                <span className="vstudio-card-tag">{item.tag} · {item.duration}s</span>
              </span>
              <span className="studio-card-body">
                <strong>{item.name}</strong>
                <em>{item.desc}</em>
                <span className="studio-card-foot">
                  <span className="studio-card-need">需要 {item.need} 张照片</span>
                  <span className="studio-card-go">拍同款 →</span>
                </span>
              </span>
            </button>
          ))}
        </div>
        <p className="studio-note">
          小提示：视频在本机浏览器/手机里生成（720×1280 · 30fps · 8 秒，约 1–4 MB），不需要服务器转码；配乐为内置合成旋律（无版权）或你上传的本地音乐。出来后会被放进「我们的同款作品」，TA 也能在相册里播放。
        </p>
      </div>
    );
  }

  const filledCount = slots.slice(0, tpl.need).filter(Boolean).length;
  const busy = phase === "rendering";

  return (
    <div
      className="studio-modal vstudio-modal"
      role="dialog"
      aria-modal="true"
      aria-label={`${tpl.name} 视频同款`}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeEditor();
      }}
    >
      <div className="studio-sheet vstudio-sheet">
        <div className="studio-sheet-head">
          <div>
            <div className="studio-sheet-kicker">🎬 视频同款 · {tpl.tag} · {tpl.duration} 秒</div>
            <h3>{tpl.name}</h3>
          </div>
          <button type="button" className="btn icon studio-close" aria-label="关闭" onClick={closeEditor} disabled={busy}>
            ✕
          </button>
        </div>
        <div className="vstudio-body">
          <div className="vstudio-preview-col">
            <div className="vstudio-canvas-wrap">
              <canvas ref={canvasRef} width={VW} height={VH} aria-label={`${tpl.name} 视频预览`} data-phase={phase} data-music={musicKind} />
              {previewing && <span className="vstudio-badge">▶ 预览中…</span>}
              {busy && <span className="vstudio-badge">🎬 正在生成 {Math.round(progress * 100)}%</span>}
            </div>
            <div className="vstudio-preview-actions">
              <button type="button" className="btn vstudio-play-btn" onClick={playPreview} disabled={previewing || busy || phase === "done"}>
                {previewing ? "播放中…" : "▶ 预览 8 秒"}
              </button>
              <button type="button" className="btn primary vstudio-generate-btn" onClick={generateVideo} disabled={busy || previewing}>
                {busy ? `生成中 ${Math.round(progress * 100)}%` : "🎬 生成视频"}
              </button>
            </div>
            {busy && (
              <div className="vstudio-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
                <i style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
            )}
            {phase === "done" && result && (
              <div className="vstudio-result">
                <div className="vstudio-result-title">✅ 生成好啦 · {tpl.duration} 秒 · {(result.size / 1024 / 1024).toFixed(2)} MB · {result.ext.toUpperCase()}</div>
                <video className="vstudio-result-video" src={result.url} poster={result.poster || undefined} controls playsInline preload="metadata" />
                <div className="vstudio-result-actions">
                  <button type="button" className="btn vstudio-save-btn" onClick={saveVideo} disabled={saving}>
                    {saving ? "保存中…" : "⬇️ 保存视频"}
                  </button>
                  <button type="button" className="btn primary vstudio-publish-btn" onClick={publishVideo} disabled={publishing}>
                    {publishing ? "发布中…" : "📤 发到我们的小窝 🎬"}
                  </button>
                  <button
                    type="button"
                    className="btn vstudio-redo-btn"
                    onClick={() => {
                      setPhase("edit");
                      setResult(null);
                      setError("");
                      setActiveSlot(null);
                    }}
                    disabled={publishing}
                  >
                    ↺ 重新调整
                  </button>
                </div>
                <p className="studio-note">安卓/Chrome 一般输出 WebM（相册页可直接播放）；iOS Safari 可能输出 MP4。发布后会出现在相册与「我们的同款作品」里。</p>
              </div>
            )}
            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
          </div>

          <div className="vstudio-controls">
            <div className="studio-field">
              <span className="studio-field-label">
                照片（{filledCount}/{tpl.need}）· 点格子可以换照片
              </span>
              <div className="studio-slots">
                {Array.from({ length: tpl.need }, (_, i) => {
                  const s = slots[i];
                  return (
                    <button
                      key={i}
                      type="button"
                      className={`studio-slot ${s ? "filled" : ""} ${activeSlot === i ? "active" : ""}`}
                      aria-label={`选择第 ${i + 1} 张照片`}
                      aria-pressed={activeSlot === i}
                      onClick={() => setActiveSlot(activeSlot === i ? null : i)}
                    >
                      {s ? (
                        <img src={mediaUrl(s.url)} alt="" />
                      ) : (
                        <span>
                          ＋<br />
                          第 {i + 1} 张
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {activeSlot != null && (
              <div className="studio-picker">
                <div className="studio-picker-head">
                  <span>从相册选一张（第 {activeSlot + 1} 张）</span>
                  <button type="button" className="btn small" onClick={() => setActiveSlot(null)}>
                    收起
                  </button>
                </div>
                {photoPool.length === 0 ? (
                  <p className="muted studio-picker-empty">相册还没有照片，先去相册拍一张 / 传一张吧～</p>
                ) : (
                  <div className="studio-picker-grid">
                    {photoPool.slice(0, 30).map((photo) => (
                      <button
                        key={photo.id}
                        type="button"
                        className="studio-pick"
                        aria-label={photo.caption || "相册照片"}
                        onClick={() => {
                          setSlots((prev) => prev.map((s, idx) => (idx === activeSlot ? photo : s)));
                          setActiveSlot(null);
                        }}
                      >
                        <img src={mediaUrl(photo.url)} alt="" loading="lazy" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <label className="studio-field">
              <span className="studio-field-label">标题</span>
              <input type="text" value={title} maxLength={24} placeholder={tpl.defaultTitle} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="studio-field">
              <span className="studio-field-label">情话 / 字幕</span>
              <input type="text" value={quote} maxLength={60} placeholder={tpl.defaultQuote} onChange={(e) => setQuote(e.target.value)} />
            </label>

            <div className="studio-field">
              <span className="studio-field-label">配乐</span>
              <div className="studio-chips vstudio-musics">
                {BGM_OPTIONS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`studio-chip vstudio-music-chip ${musicKind === b.id ? "active" : ""}`}
                    aria-pressed={musicKind === b.id}
                    onClick={() => setMusicKind(b.id)}
                  >
                    {b.label}
                  </button>
                ))}
                {userMusic && (
                  <button
                    type="button"
                    className={`studio-chip vstudio-music-chip ${musicKind === "file" ? "active" : ""}`}
                    aria-pressed={musicKind === "file"}
                    onClick={() => setMusicKind("file")}
                  >
                    🎵 {userMusic.name}
                  </button>
                )}
                <button type="button" className="studio-chip vstudio-upload-music" onClick={() => musicInputRef.current?.click()}>
                  ＋ 本地音乐
                </button>
                <input ref={musicInputRef} type="file" accept="audio/*" hidden onChange={onPickMusic} />
              </div>
              <span className="studio-field-foot">
                <em>内置配乐为本机合成小曲（无版权）；也可以选一首你们喜欢的歌</em>
              </span>
            </div>

            <p className="vstudio-tip">
              建议先点「▶ 预览 8 秒」看画面听音乐；满意再点「🎬 生成视频」。生成过程中请留在本页（约 8 秒），别锁屏或切后台。
              {photoPool.length === 0 && (
                <>
                  <br />
                  <strong>相册里还没有照片：先去相册发布一张，再回来做视频同款。</strong>
                </>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
