// SPDX-License-Identifier: AGPL-3.0-only
// 甜窝同款 · Love Studio（情侣版「剪同款」模板工坊）
// 选一个模板 → 放入相册里的照片 → 写一句话 → Canvas 生成海报/头像/壁纸 → 保存或发到我们的相册（TA 立即可见）
// 所有模板与装饰均为本项目 Canvas 自绘（系统字体 + emoji）；无外部素材、无网络字体。
import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import { api, mediaUrl } from "../api.js";
const VideoStudio = lazy(() => import("./VideoStudio.jsx"));

const SANS = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';
const SERIF = '"Songti SC", "STSong", "Noto Serif SC", Georgia, serif';

const PALETTES = {
  peach: { name: "奶油蜜桃", bg: ["#fff1e6", "#ffd9e8"], ink: "#5a3140", soft: "#a3717e", accent: "#f472b6", accent2: "#fb923c", card: "#fffdfb" },
  ballet: { name: "芭蕾粉", bg: ["#fff0f6", "#f4dcec"], ink: "#5b2a49", soft: "#a86d8c", accent: "#ec4899", accent2: "#c084fc", card: "#fff9fc" },
  soda: { name: "多巴胺", bg: ["#fff7cc", "#ffd6e0"], ink: "#5a2b2b", soft: "#a3625c", accent: "#fb7185", accent2: "#38bdf8", card: "#fffdf5" },
  mint: { name: "薄荷奶油", bg: ["#eefbf4", "#d8f3e7"], ink: "#284b40", soft: "#5f8a7c", accent: "#34d399", accent2: "#f9a8d4", card: "#fbfffd" },
  dusk: { name: "晚霞紫", bg: ["#ffe7d6", "#e8d9ff"], ink: "#40285a", soft: "#8a74a8", accent: "#c084fc", accent2: "#fb7185", card: "#fdfbff" },
};

const STICKERS = ["🎀", "💗", "🧸", "🍓", "🌸", "🦋", "✨", "🫧"];

const FILTERS = [
  { id: "none", label: "原图", css: "none" },
  { id: "cream", label: "奶油", css: "brightness(1.06) saturate(1.08) sepia(0.08)" },
  { id: "film", label: "胶片", css: "contrast(1.08) saturate(0.92) sepia(0.18)" },
  { id: "pink", label: "粉黛", css: "hue-rotate(-8deg) saturate(1.12) brightness(1.04)" },
  { id: "cool", label: "冷白", css: "brightness(1.08) saturate(0.92) hue-rotate(8deg)" },
  { id: "bw", label: "黑白", css: "grayscale(1) contrast(1.06)" },
];

// 只作用于照片的滤镜（不影响文字/背景/贴纸）；Canvas 2D filter，Chrome/Android WebView 支持，不支持时自动忽略
let activePhotoFilterCss = "none";

const EXTRA_POSITIONS = [
  [0.16, 0.16],
  [0.84, 0.18],
  [0.17, 0.82],
  [0.82, 0.84],
  [0.5, 0.1],
  [0.5, 0.9],
];

const TEMPLATES = [
  {
    id: "duo",
    name: "双向奔赴",
    tag: "情侣海报",
    need: 2,
    emoji: "💗",
    desc: "两张照片 + 名字 + 在一起天数",
    palette: "peach",
    size: [1080, 1440],
    defaultTitle: "双向奔赴",
    defaultQuote: "世界很大，幸福很小，有你在刚刚好。",
  },
  {
    id: "polaroid",
    name: "蝴蝶结拍立得",
    tag: "拍立得",
    need: 2,
    emoji: "🎀",
    desc: "双拍立得 + 胶带 + 手写感标题",
    palette: "ballet",
    size: [1080, 1440],
    defaultTitle: "和你在一起的今天",
    defaultQuote: "想把每个普通的日子，都拍成喜欢的样子。",
  },
  {
    id: "purikura",
    name: "甜妹大头贴",
    tag: "大头贴",
    need: 1,
    emoji: "🧸",
    desc: "贴纸边框 + 想说的话",
    palette: "soda",
    size: [1080, 1080],
    defaultTitle: "甜妹日记",
    defaultQuote: "今天也是被偏爱的一天～",
  },
  {
    id: "film",
    name: "恋爱胶卷",
    tag: "胶片",
    need: 4,
    emoji: "🎞️",
    desc: "四格胶片，记下最近的四个瞬间",
    palette: "dusk",
    size: [1080, 1440],
    defaultTitle: "恋爱胶卷",
    defaultQuote: "和你在一起，连日子都会发光。",
  },
  {
    id: "avatar",
    name: "情头配对",
    tag: "情侣头像",
    need: 2,
    emoji: "👩‍❤️‍👨",
    desc: "一张图两枚圆头像，一人一半刚好",
    palette: "ballet",
    size: [1080, 540],
    defaultTitle: "情头配对",
    defaultQuote: "一人一半，刚好是喜欢。",
  },
  {
    id: "wallpaper",
    name: "心动壁纸",
    tag: "壁纸",
    need: 1,
    emoji: "🖼️",
    desc: "照片 + 情话，做成你们的手机壁纸",
    palette: "dusk",
    size: [1080, 1920],
    defaultTitle: "今天也很喜欢你",
    defaultQuote: "想把你放进我每一天的屏幕里。",
  },
  {
    id: "anniv",
    name: "纪念日信笺",
    tag: "纪念日",
    need: 1,
    emoji: "💌",
    desc: "大天数 + 手写情话 + 一张合照",
    palette: "peach",
    size: [1080, 1440],
    defaultTitle: "又更喜欢你一点",
    defaultQuote: "谢谢你出现，让平常的日子有了纪念的意义。",
  },
  {
    id: "nine",
    name: "九宫格甜妹",
    tag: "拼图",
    need: 1,
    emoji: "🍓",
    desc: "一张照片，切成九宫格发圈",
    palette: "soda",
    size: [1080, 1080],
    defaultTitle: "",
    defaultQuote: "",
  },
  {
    id: "travel",
    name: "旅行小记",
    tag: "旅行",
    need: 2,
    emoji: "🧳",
    desc: "两张沿途 / 合照 + 地点感手账",
    palette: "mint",
    size: [1080, 1440],
    defaultTitle: "和你去看过的风景",
    defaultQuote: "想去的地方很多，最想和你一起。",
  },
  {
    id: "ootd",
    name: "今日 OOTD",
    tag: "OOTD",
    need: 1,
    emoji: "👗",
    desc: "今日穿搭 + 手写标签 + 可爱贴纸",
    palette: "ballet",
    size: [1080, 1440],
    defaultTitle: "今日份好看",
    defaultQuote: "今天的可爱，也是特意穿给你看的。",
  },
  {
    id: "birthday",
    name: "生日小卡",
    tag: "生日",
    need: 1,
    emoji: "🎂",
    desc: "一张照片 + 生日祝福 + 蛋糕与小旗",
    palette: "soda",
    size: [1080, 1440],
    defaultTitle: "生日快乐呀",
    defaultQuote: "又陪你长大一岁，新的一年也请多指教。",
  },
  {
    id: "note",
    name: "手账便签",
    tag: "手账",
    need: 2,
    emoji: "📒",
    desc: "两张照片手账拼贴 + 胶带便签纸",
    palette: "peach",
    size: [1080, 1440],
    defaultTitle: "我们的小日子",
    defaultQuote: "把今天记下来，等以后一起翻。",
  },
];

/* ------------------------------ 基础绘制工具 ------------------------------ */
function hexA(hex, alpha) {
  const h = String(hex || "").replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full || "f472b6", 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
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

function strokeRR(ctx, x, y, w, h, r, color, width = 2, dash = []) {
  rrPath(ctx, x, y, w, h, r);
  ctx.save();
  ctx.setLineDash(dash);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}

function fontOf(size, weight = 600, family = SANS) {
  return `${weight} ${Math.round(size)}px ${family}`;
}

function drawText(ctx, text, x, y, opts = {}) {
  const { size = 32, weight = 600, family = SANS, color = "#000", align = "center", alpha = 1, baseline = "middle" } = opts;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = fontOf(size, weight, family);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(String(text || ""), x, y);
  ctx.restore();
}

function fitText(ctx, text, x, y, maxW, opts = {}) {
  const { size = 72, min = 34, weight = 700, family = SERIF, color = "#000", align = "center" } = opts;
  let s = size;
  const value = String(text || "");
  ctx.save();
  while (s > min) {
    ctx.font = fontOf(s, weight, family);
    if (ctx.measureText(value).width <= maxW) break;
    s -= 2;
  }
  ctx.restore();
  drawText(ctx, value, x, y, { size: s, weight, family, color, align });
}

function wrapLines(ctx, text, maxW, size, weight = 500, family = SERIF) {
  const value = String(text || "").trim();
  if (!value) return [];
  ctx.save();
  ctx.font = fontOf(size, weight, family);
  const lines = [];
  let line = "";
  for (const ch of value) {
    if (ch === "\n") {
      lines.push(line);
      line = "";
      continue;
    }
    const test = line + ch;
    if (line && ctx.measureText(test).width > maxW) {
      lines.push(line);
      line = ch;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  ctx.restore();
  return lines;
}

function drawWrap(ctx, text, x, y, maxW, opts = {}) {
  const { size = 38, weight = 600, family = SERIF, color = "#000", lineHeight = size * 1.5, maxLines = 3 } = opts;
  const lines = wrapLines(ctx, text, maxW, size, weight, family).slice(0, maxLines);
  lines.forEach((line, i) => {
    drawText(ctx, line, x, y + i * lineHeight, { size, weight, family, color });
  });
  return lines.length;
}

function drawEmoji(ctx, emoji, x, y, size, rotate = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.font = `${Math.round(size)}px "Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emoji, 0, 0);
  ctx.restore();
}

function drawImageCover(ctx, img, x, y, w, h, r = 0) {
  ctx.save();
  rrPath(ctx, x, y, w, h, r);
  ctx.clip();
  if (img) {
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.filter = activePhotoFilterCss || "none";
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.filter = "none";
  } else {
    ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

function drawPlaceholder(ctx, x, y, w, h, r, pal, label = "点选照片") {
  fillRR(ctx, x, y, w, h, r, hexA(pal.card, 0.62));
  strokeRR(ctx, x + 6, y + 6, w - 12, h - 12, Math.max(2, r - 6), hexA(pal.accent, 0.6), 4, [16, 14]);
  drawEmoji(ctx, "📷", x + w / 2, y + h / 2 - 26, Math.min(76, h * 0.26));
  drawText(ctx, label, x + w / 2, y + h / 2 + Math.min(60, h * 0.2), {
    size: Math.max(24, Math.min(34, w * 0.075)),
    weight: 600,
    color: pal.soft,
  });
}

function paintBackdrop(ctx, W, H, pal) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, pal.bg[0]);
  g.addColorStop(1, pal.bg[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const blobs = [
    [0.1, 0.08, 0.42, pal.accent, 0.2],
    [0.94, 0.16, 0.36, pal.accent2, 0.18],
    [0.5, 0.98, 0.46, pal.accent, 0.12],
  ];
  for (const [bx, by, br, c, a] of blobs) {
    const rad = Math.min(W, H) * br;
    const rg = ctx.createRadialGradient(W * bx, H * by, 0, W * bx, H * by, rad);
    rg.addColorStop(0, hexA(c, a));
    rg.addColorStop(1, hexA(c, 0));
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  }

  ctx.save();
  ctx.fillStyle = hexA(pal.accent2, 0.2);
  for (let i = 0; i < 46; i += 1) {
    const x = (i * 197.3 + 41) % W;
    const y = (i * 131.7 + 29) % H;
    ctx.beginPath();
    ctx.arc(x, y, (i % 3) + 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPill(ctx, text, cx, cy, opts = {}) {
  const { size = 30, weight = 600, bg = "#fff", color = "#c2416b", padX = 34, h = null, border = null } = opts;
  ctx.save();
  ctx.font = fontOf(size, weight, SANS);
  const tw = ctx.measureText(String(text)).width;
  ctx.restore();
  const w = tw + padX * 2;
  const ph = h || Math.round(size * 1.9);
  fillRR(ctx, cx - w / 2, cy - ph / 2, w, ph, ph / 2, bg);
  if (border) strokeRR(ctx, cx - w / 2, cy - ph / 2, w, ph, ph / 2, border, 2);
  drawText(ctx, text, cx, cy + 1, { size, weight, color, weight2: undefined });
  return w;
}

function drawPhotoFrame(ctx, img, cx, cy, w, h, angle, pal, opts = {}) {
  // 白框圆角照片（可旋转，带投影）
  const { frame = 14, radius = 26, placeholder = "点选照片", caption = "", captionSize = 30, frameBottom = 0 } = opts;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.shadowColor = "rgba(90, 40, 55, 0.22)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 20;
  fillRR(ctx, -w / 2, -h / 2, w, h, radius, "#fffdfb");
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  const iw = w - frame * 2;
  const ih = h - frame * 2 - frameBottom;
  if (img) {
    drawImageCover(ctx, img, -w / 2 + frame, -h / 2 + frame, iw, ih, Math.max(4, radius - 8));
  } else {
    drawPlaceholder(ctx, -w / 2 + frame, -h / 2 + frame, iw, ih, Math.max(6, radius - 8), pal, placeholder);
  }
  if (frameBottom > 0 && caption) {
    drawText(ctx, caption, 0, h / 2 - frameBottom / 2 - 2, { size: captionSize, weight: 600, family: SERIF, color: pal.ink });
  }
  ctx.restore();
}

function drawTape(ctx, x, y, w = 128, h = 38, angle = -3, color = "rgba(255, 226, 176, 0.86)") {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.fillStyle = color;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = "rgba(170, 130, 90, 0.28)";
  ctx.setLineDash([6, 5]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-w / 2 + 8, -h / 2 + 3);
  ctx.lineTo(w / 2 - 8, -h / 2 + 3);
  ctx.moveTo(-w / 2 + 8, h / 2 - 3);
  ctx.lineTo(w / 2 - 8, h / 2 - 3);
  ctx.stroke();
  ctx.restore();
}

function drawFilmStrip(ctx, x, y, w, h, pal) {
  fillRR(ctx, x, y, w, h, 34, "rgba(44, 28, 40, 0.93)");
  ctx.save();
  ctx.fillStyle = "rgba(255, 255, 255, 0.19)";
  const step = 46;
  const holeW = 26;
  const holeH = 18;
  for (let yy = y + 26; yy < y + h - 24; yy += step) {
    fillRR(ctx, x + 16, yy, holeW, holeH, 5, "rgba(255, 255, 255, 0.2)");
    fillRR(ctx, x + w - 16 - holeW, yy, holeW, holeH, 5, "rgba(255, 255, 255, 0.2)");
  }
  ctx.restore();
  // 胶片上的淡色反光
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, hexA(pal.accent, 0.18));
  g.addColorStop(1, hexA(pal.accent2, 0.12));
  fillRR(ctx, x, y, w, h, 34, g);
}

function drawHeart(ctx, cx, cy, size, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(size / 24, size / 24);
  ctx.beginPath();
  ctx.moveTo(0, 9);
  ctx.bezierCurveTo(-14, -2, -10, -13, -2, -8);
  ctx.bezierCurveTo(0, -7, 0, -5, 0, -4);
  ctx.bezierCurveTo(0, -5, 0, -7, 2, -8);
  ctx.bezierCurveTo(10, -13, 14, -2, 0, 9);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

/* ------------------------------ 八个模板 ------------------------------ */

function drawDuo(ctx, W, H, tpl, o) {
  const { pal, imgs, title, quote, sticker, names, days, sinceText } = o;
  paintBackdrop(ctx, W, H, pal);
  drawText(ctx, "O U R   L I T T L E   S T O R Y", W / 2, 92, { size: 22, weight: 600, color: pal.soft });
  fitText(ctx, title, W / 2, 186, 880, { size: 86, weight: 800, family: SERIF, color: pal.ink });

  drawPhotoFrame(ctx, imgs[0], 300, 612, 430, 540, -4, pal, { frame: 14, radius: 26, placeholder: "选第 1 张照片" });
  drawPhotoFrame(ctx, imgs[1], 780, 642, 430, 540, 4, pal, { frame: 14, radius: 26, placeholder: "选第 2 张照片" });

  // 中间爱心徽章
  ctx.save();
  ctx.shadowColor = "rgba(90, 40, 55, 0.22)";
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  ctx.beginPath();
  ctx.arc(W / 2, 760, 64, 0, Math.PI * 2);
  ctx.fillStyle = "#fffdfb";
  ctx.fill();
  ctx.restore();
  drawEmoji(ctx, "💞", W / 2, 760, 62);

  drawEmoji(ctx, sticker, 950, 130, 94, 10);
  drawEmoji(ctx, "✨", 110, 250, 54, -8);

  // 名字
  const nameLine = `${names.mine}  ❤  ${names.partner}`;
  drawText(ctx, nameLine, W / 2, 1010, { size: 46, weight: 700, family: SERIF, color: pal.ink });
  drawWrap(ctx, quote, W / 2, 1090, 860, { size: 38, weight: 600, family: SERIF, color: hexA(pal.ink, 0.86), lineHeight: 58, maxLines: 2 });
  drawPill(ctx, days ? `在一起的第 ${days} 天` : "一直在一起", W / 2, 1262, { size: 30, bg: pal.card, color: pal.accent, border: hexA(pal.accent, 0.32) });
  drawText(ctx, `Since ${sinceText}`, W / 2, 1336, { size: 24, weight: 500, color: pal.soft });
  drawHeart(ctx, 116, 1310, 30, hexA(pal.accent, 0.5));
  drawHeart(ctx, 964, 1310, 30, hexA(pal.accent, 0.5));
}

function drawPolaroidTemplate(ctx, W, H, tpl, o) {
  const { pal, imgs, title, quote, sticker, names, sinceText } = o;
  paintBackdrop(ctx, W, H, pal);
  drawText(ctx, "O U R   P O L A R O I D   D I A R Y", W / 2, 84, { size: 21, weight: 600, color: pal.soft });
  fitText(ctx, title, W / 2, 176, 880, { size: 78, weight: 800, family: SERIF, color: pal.ink });

  const frame1 = { cx: 300, cy: 580, w: 400, h: 520, angle: -5, cap: names.mine };
  const frame2 = { cx: 780, cy: 660, w: 400, h: 520, angle: 5, cap: names.partner };
  [frame1, frame2].forEach((f, i) => {
    drawPhotoFrame(ctx, imgs[i], f.cx, f.cy, f.w, f.h, f.angle, pal, {
      frame: 16,
      radius: 10,
      placeholder: i === 0 ? "选第 1 张照片" : "选第 2 张照片",
      caption: f.cap || "我们",
      captionSize: 34,
      frameBottom: 96,
    });
    // 胶带
    ctx.save();
    ctx.translate(f.cx, f.cy);
    ctx.rotate((f.angle * Math.PI) / 180);
    drawTape(ctx, 0, -f.h / 2 + 4, 130, 40, f.angle * -1 - 2);
    ctx.restore();
  });

  drawEmoji(ctx, sticker, 938, 176, 92, 12);
  drawHeartsRow(ctx, W / 2, 960, pal, 3);
  drawWrap(ctx, quote, W / 2, 1038, 840, { size: 38, weight: 600, family: SERIF, color: hexA(pal.ink, 0.88), lineHeight: 58, maxLines: 2 });
  drawText(ctx, `${names.mineFull}  ❤  ${names.partnerFull}`, W / 2, 1224, { size: 36, weight: 700, family: SERIF, color: pal.ink });
  drawText(ctx, `Since ${sinceText}  ·  ${o.dateText}`, W / 2, 1296, { size: 24, weight: 500, color: pal.soft });
}

function drawHeartsRow(ctx, cx, y, pal, n = 3) {
  for (let i = 0; i < n; i += 1) {
    drawHeart(ctx, cx + (i - (n - 1) / 2) * 46, y, i === Math.floor(n / 2) ? 30 : 20, i === Math.floor(n / 2) ? pal.accent : hexA(pal.accent, 0.45));
  }
}

function drawPurikura(ctx, W, H, tpl, o) {
  const { pal, imgs, title, quote, sticker, names, dateText } = o;
  paintBackdrop(ctx, W, H, pal);
  // 顶部缎带
  ctx.save();
  fillRR(ctx, W / 2 - 250, 46, 500, 94, 47, "rgba(255, 253, 251, 0.86)");
  strokeRR(ctx, W / 2 - 250, 46, 500, 94, 47, hexA(pal.accent, 0.4), 3, [10, 8]);
  ctx.restore();
  fitText(ctx, title, W / 2, 96, 410, { size: 50, weight: 800, family: SERIF, color: pal.accent });

  // 大照片（白色圆角相框 + 虚线内框）
  ctx.save();
  ctx.shadowColor = "rgba(90, 40, 55, 0.24)";
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 20;
  fillRR(ctx, 180, 148, 720, 720, 46, "#fffdfb");
  ctx.restore();
  drawImageCover(ctx, imgs[0], 196, 164, 688, 688, 34);
  if (!imgs[0]) drawPlaceholder(ctx, 196, 164, 688, 688, 34, pal, "选一张好看的照片");
  strokeRR(ctx, 196, 164, 688, 688, 34, hexA(pal.accent, 0.45), 5, [16, 12]);

  // 角落贴纸
  drawEmoji(ctx, "🎀", 72, 280, 76, -14);
  drawEmoji(ctx, sticker, 1012, 280, 84, 12);
  drawEmoji(ctx, "✨", 80, 770, 60, -8);
  drawEmoji(ctx, "🧸", 1010, 776, 70, 10);

  drawWrap(ctx, quote || "今天也是可可爱爱的一天", W / 2, 946, 760, { size: 32, weight: 600, family: SERIF, color: pal.ink, lineHeight: 46, maxLines: 1 });
  drawText(ctx, `${names.mine}  &  ${names.partner}  ·  ${dateText}`, W / 2, 1024, { size: 24, weight: 600, color: pal.soft });
}

function drawFilm(ctx, W, H, tpl, o) {
  const { pal, imgs, title, quote, sticker, names, dateText } = o;
  paintBackdrop(ctx, W, H, pal);
  fitText(ctx, title, W / 2, 138, 860, { size: 76, weight: 800, family: SERIF, color: pal.ink });
  drawText(ctx, `ROLL 01  ·  ${dateText}`, W / 2, 206, { size: 24, weight: 600, color: pal.soft });
  drawEmoji(ctx, sticker, 930, 120, 80, 10);

  drawFilmStrip(ctx, 60, 262, 960, 880, pal);
  const cells = [
    [138, 322],
    [554, 322],
    [138, 706],
    [554, 706],
  ];
  cells.forEach(([x, y], i) => {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 8;
    fillRR(ctx, x - 10, y - 10, 388, 368, 10, "#fffdfb");
    ctx.restore();
    if (imgs[i]) drawImageCover(ctx, imgs[i], x, y, 368, 348, 4);
    else drawPlaceholder(ctx, x, y, 368, 348, 4, pal, `第 ${i + 1} 张`);
    drawText(ctx, `${String(i + 1).padStart(2, "0")}`, x + 6, y + 372 + 16, {
      size: 20,
      weight: 600,
      color: "rgba(255, 253, 251, 0.72)",
      align: "left",
    });
  });

  drawWrap(ctx, quote, W / 2, 1228, 840, { size: 38, weight: 600, family: SERIF, color: hexA(pal.ink, 0.88), lineHeight: 58, maxLines: 2 });
  drawText(ctx, `${names.mineFull}  ❤  ${names.partnerFull}`, W / 2, 1338, { size: 32, weight: 700, family: SERIF, color: pal.ink });
}

function drawAvatar(ctx, W, H, tpl, o) {
  const { pal, imgs, quote, sticker, names } = o;
  paintBackdrop(ctx, W, H, pal);
  const cy = 232;
  const r = 182;

  const one = (img, cx, who, angle) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.shadowColor = "rgba(90, 40, 55, 0.24)";
    ctx.shadowBlur = 36;
    ctx.shadowOffsetY = 16;
    ctx.beginPath();
    ctx.arc(0, 0, r + 14, 0, Math.PI * 2);
    ctx.fillStyle = "#fffdfb";
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    if (img) {
      const iw = img.naturalWidth || img.width || 1;
      const ih = img.naturalHeight || img.height || 1;
      const s = Math.max((r * 2) / iw, (r * 2) / ih);
      ctx.filter = activePhotoFilterCss || "none";
      ctx.drawImage(img, cx - (iw * s) / 2, cy - (ih * s) / 2, iw * s, ih * s);
      ctx.filter = "none";
    } else {
      ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      drawEmoji(ctx, "📷", cx, cy - 8, 64);
      drawText(ctx, "选照片", cx, cy + 56, { size: 26, weight: 600, color: pal.soft });
    }
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 10, 0, Math.PI * 2);
    ctx.setLineDash([12, 12]);
    ctx.lineWidth = 5;
    ctx.strokeStyle = hexA(pal.accent, 0.55);
    ctx.stroke();
    ctx.restore();
    drawText(ctx, who, cx, cy + r + 58, { size: 40, weight: 800, family: SERIF, color: pal.ink });
  };
  one(imgs[0], 272, names.mine || "我", -3);
  one(imgs[1], 808, names.partner || "TA", 3);

  // 中间爱心徽章
  ctx.save();
  ctx.shadowColor = "rgba(90, 40, 55, 0.2)";
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  ctx.beginPath();
  ctx.arc(540, cy, 56, 0, Math.PI * 2);
  ctx.fillStyle = "#fffdfb";
  ctx.fill();
  ctx.restore();
  drawEmoji(ctx, "💞", 540, cy, 56);
  drawEmoji(ctx, sticker, 540, 44, 44, 0);
  drawEmoji(ctx, "✨", 1010, 64, 40, 8);
  drawText(ctx, quote ? quote.slice(0, 26) : "一人一半，刚好是喜欢", 540, 508, { size: 24, weight: 600, family: SERIF, color: hexA(pal.ink, 0.7) });
}

function drawWallpaper(ctx, W, H, tpl, o) {
  const { pal, imgs, title, quote, sticker, names, days, sinceText } = o;
  paintBackdrop(ctx, W, H, pal);
  // 星星装饰
  drawEmoji(ctx, "✨", 120, 130, 52, -8);
  drawEmoji(ctx, sticker, 950, 110, 84, 10);
  drawText(ctx, "M Y   E V E R Y D A Y   W A L L P A P E R", W / 2, 96, { size: 21, weight: 600, color: pal.soft });

  // 大照片
  ctx.save();
  ctx.shadowColor = "rgba(90, 40, 55, 0.26)";
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 24;
  fillRR(ctx, 70, 160, 940, 1040, 48, "#fffdfb");
  ctx.restore();
  if (imgs[0]) drawImageCover(ctx, imgs[0], 94, 184, 892, 992, 34);
  else drawPlaceholder(ctx, 94, 184, 892, 992, 34, pal, "选一张你们的合照/自拍");

  // 下方玻璃卡
  ctx.save();
  ctx.shadowColor = "rgba(90, 40, 55, 0.16)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 16;
  fillRR(ctx, 70, 1236, 940, 592, 50, "rgba(255, 253, 251, 0.9)");
  ctx.restore();
  strokeRR(ctx, 70, 1236, 940, 592, 50, hexA(pal.accent, 0.3), 3);

  fitText(ctx, title, W / 2, 1310, 760, { size: 46, weight: 800, family: SERIF, color: pal.accent });
  drawWrap(ctx, quote, W / 2, 1404, 780, { size: 50, weight: 700, family: SERIF, color: pal.ink, lineHeight: 76, maxLines: 3 });
  drawText(ctx, `${names.mine}  ❤  ${names.partner}`, W / 2, 1664, { size: 40, weight: 700, family: SERIF, color: pal.ink });
  drawText(ctx, days ? `在一起的第 ${days} 天  ·  Since ${sinceText}` : `Since ${sinceText}`, W / 2, 1734, {
    size: 26,
    weight: 500,
    color: pal.soft,
  });
  drawHeartsRow(ctx, W / 2, 1786, pal, 3);
}

function drawAnniv(ctx, W, H, tpl, o) {
  const { pal, imgs, title, quote, sticker, names, days, sinceText, dateText } = o;
  paintBackdrop(ctx, W, H, pal);
  // 信纸横线
  ctx.save();
  ctx.strokeStyle = hexA(pal.soft, 0.26);
  ctx.lineWidth = 2;
  for (let y = 860; y <= 1270; y += 68) {
    ctx.beginPath();
    ctx.moveTo(120, y);
    ctx.lineTo(960, y);
    ctx.stroke();
  }
  ctx.restore();

  drawEmoji(ctx, sticker, 110, 126, 76, -10);
  // 照片（略旋转）
  ctx.save();
  ctx.translate(W / 2, 306);
  ctx.rotate((-2 * Math.PI) / 180);
  ctx.shadowColor = "rgba(90, 40, 55, 0.22)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  fillRR(ctx, -266, -210, 532, 420, 18, "#fffdfb");
  ctx.restore();
  drawImageCover(ctx, imgs[0], W / 2 - 250, 112, 500, 388, 10);
  if (!imgs[0]) drawPlaceholder(ctx, W / 2 - 250, 112, 500, 388, 10, pal, "选一张你们的照片");
  drawTape(ctx, W / 2, 118, 150, 40, -2);

  drawText(ctx, title, W / 2, 584, { size: 44, weight: 700, family: SERIF, color: pal.ink });
  // 大天数
  const num = days ? String(days) : "∞";
  fitText(ctx, num, W / 2, 722, 720, { size: 210, min: 96, weight: 800, family: SERIF, color: pal.accent });
  drawText(ctx, days ? `我们在一起的第 ${days} 天` : "我们在一起的第 ∞ 天", W / 2, 846, { size: 32, weight: 600, color: pal.soft });

  drawWrap(ctx, quote, W / 2, 986, 800, { size: 42, weight: 600, family: SERIF, color: hexA(pal.ink, 0.9), lineHeight: 68, maxLines: 3 });
  drawText(ctx, `—— ${names.mineFull}  &  ${names.partnerFull}`, W / 2, 1246, { size: 34, weight: 700, family: SERIF, color: pal.ink });
  drawText(ctx, `Since ${sinceText}  ·  ${dateText}`, W / 2, 1312, { size: 24, weight: 500, color: pal.soft });

  // 爱心火漆
  ctx.save();
  ctx.shadowColor = "rgba(200, 60, 100, 0.35)";
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 8;
  ctx.beginPath();
  ctx.arc(904, 1256, 54, 0, Math.PI * 2);
  ctx.fillStyle = pal.accent;
  ctx.fill();
  ctx.restore();
  drawEmoji(ctx, "❤", 904, 1254, 48);
}

function drawNine(ctx, W, H, tpl, o) {
  const { pal, imgs } = o;
  ctx.fillStyle = pal.bg[0];
  ctx.fillRect(0, 0, W, H);
  const X = 54;
  const Y = 54;
  const S = 972;
  const cell = S / 3;
  ctx.save();
  rrPath(ctx, X, Y, S, S, 8);
  ctx.clip();
  if (imgs[0]) {
    const iw = imgs[0].naturalWidth || imgs[0].width || 1;
    const ih = imgs[0].naturalHeight || imgs[0].height || 1;
    const scale = Math.max(S / iw, S / ih);
    ctx.filter = activePhotoFilterCss || "none";
    ctx.drawImage(imgs[0], X + (S - iw * scale) / 2, Y + (S - ih * scale) / 2, iw * scale, ih * scale);
    ctx.filter = "none";
  } else {
    ctx.fillStyle = hexA(pal.card, 0.8);
    ctx.fillRect(X, Y, S, S);
    drawPlaceholder(ctx, X + 60, Y + 60, S - 120, S - 120, 40, pal, "选一张照片，切九宫格");
  }
  // 白色九宫格缝隙
  ctx.strokeStyle = "rgba(255, 253, 251, 0.96)";
  ctx.lineWidth = 12;
  for (let i = 1; i < 3; i += 1) {
    ctx.beginPath();
    ctx.moveTo(X + cell * i, Y);
    ctx.lineTo(X + cell * i, Y + S);
    ctx.moveTo(X, Y + cell * i);
    ctx.lineTo(X + S, Y + cell * i);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = "rgba(255, 253, 251, 0.96)";
  ctx.lineWidth = 12;
  rrPath(ctx, X, Y, S, S, 8);
  ctx.stroke();
}

function drawTravel(ctx, W, H, tpl, o) {
  const { pal, imgs, title, quote, sticker, names, dateText } = o;
  paintBackdrop(ctx, W, H, pal);
  drawText(ctx, "O U R   L I T T L E   J O U R N E Y", W / 2, 86, { size: 21, weight: 600, color: pal.soft });
  fitText(ctx, title, W / 2, 170, 860, { size: 76, weight: 800, family: SERIF, color: pal.ink });
  drawEmoji(ctx, sticker, 944, 150, 88, 10);
  drawEmoji(ctx, "✈️", 112, 150, 60, -10);
  drawPhotoFrame(ctx, imgs[0], 370, 590, 560, 470, -3, pal, { frame: 14, radius: 24, placeholder: "选第 1 张风景 / 合照" });
  drawPhotoFrame(ctx, imgs[1], 720, 760, 440, 420, 3, pal, { frame: 14, radius: 24, placeholder: "选第 2 张风景 / 合照" });
  drawPill(ctx, `📍 ${(title || "下一站").slice(0, 14)}`, 320, 948, { size: 28, bg: pal.card, color: pal.accent, border: hexA(pal.accent, 0.3) });
  drawEmoji(ctx, "🧳", 100, 980, 56, -8);
  drawWrap(ctx, quote, W / 2, 1092, 820, { size: 38, weight: 600, family: SERIF, color: hexA(pal.ink, 0.88), lineHeight: 58, maxLines: 2 });
  drawText(ctx, `${names.mine}  ❤  ${names.partner}`, W / 2, 1242, { size: 38, weight: 700, family: SERIF, color: pal.ink });
  drawPill(ctx, `旅行小记 · ${dateText}`, W / 2, 1320, { size: 26, bg: pal.card, color: pal.accent });
}

function drawOotd(ctx, W, H, tpl, o) {
  const { pal, imgs, title, quote, sticker, names, dateText } = o;
  paintBackdrop(ctx, W, H, pal);
  drawText(ctx, "T O D A Y ' S   O O T D", W / 2, 84, { size: 22, weight: 600, color: pal.soft });
  fitText(ctx, title, W / 2, 172, 860, { size: 80, weight: 800, family: SERIF, color: pal.ink });
  drawPhotoFrame(ctx, imgs[0], 540, 680, 620, 850, -2, pal, { frame: 18, radius: 30, placeholder: "选一张今天的穿搭 / 自拍" });
  drawEmoji(ctx, sticker, 76, 264, 76, -14);
  drawEmoji(ctx, "🫧", 1008, 244, 62, 12);
  drawEmoji(ctx, "👗", 86, 1140, 66, -8);
  drawEmoji(ctx, "✨", 990, 1136, 64, 10);
  drawPill(ctx, "今日份漂亮 · 好好爱自己", 540, 1124, { size: 28, bg: pal.card, color: pal.accent, border: hexA(pal.accent, 0.35) });
  drawWrap(ctx, quote, W / 2, 1222, 820, { size: 34, weight: 600, family: SERIF, color: hexA(pal.ink, 0.86), lineHeight: 50, maxLines: 2 });
  drawText(ctx, `${names.mine}  ❤  ${names.partner}  ·  ${dateText}`, W / 2, 1340, { size: 26, weight: 600, color: pal.soft });
}

function drawBirthday(ctx, W, H, tpl, o) {
  const { pal, imgs, title, quote, sticker, names, dateText } = o;
  paintBackdrop(ctx, W, H, pal);
  drawEmoji(ctx, "🎈", 104, 132, 78, -8);
  drawEmoji(ctx, "🎉", 992, 120, 80, 10);
  drawEmoji(ctx, "🎂", 540, 96, 72, 0);
  drawText(ctx, "H A P P Y   B I R T H D A Y", W / 2, 168, { size: 22, weight: 600, color: pal.soft });
  fitText(ctx, title, W / 2, 262, 900, { size: 92, weight: 800, family: SERIF, color: pal.ink });
  drawPhotoFrame(ctx, imgs[0], 540, 680, 600, 620, -2, pal, {
    frame: 18, radius: 36, placeholder: "选一张寿星 / 合照", caption: "生日快乐 🎂", captionSize: 32, frameBottom: 84,
  });
  drawEmoji(ctx, sticker, 900, 880, 84, 12);
  drawEmoji(ctx, "🎁", 150, 880, 68, -10);
  drawWrap(ctx, quote, W / 2, 1060, 840, { size: 38, weight: 600, family: SERIF, color: hexA(pal.ink, 0.88), lineHeight: 58, maxLines: 2 });
  drawText(ctx, `${names.mine}  ❤  ${names.partner}`, W / 2, 1224, { size: 40, weight: 700, family: SERIF, color: pal.ink });
  drawPill(ctx, `又长一岁啦 · ${dateText}`, W / 2, 1304, { size: 26, bg: pal.card, color: pal.accent, border: hexA(pal.accent, 0.3) });
}

function drawNote(ctx, W, H, tpl, o) {
  const { pal, imgs, title, quote, sticker, names, dateText } = o;
  paintBackdrop(ctx, W, H, pal);
  ctx.save();
  ctx.shadowColor = "rgba(90, 40, 55, 0.22)";
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 22;
  fillRR(ctx, 64, 96, 952, 1252, 30, "#fffdf8");
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = hexA(pal.accent, 0.22);
  ctx.lineWidth = 2;
  for (let y = 330; y <= 1290; y += 64) {
    ctx.beginPath();
    ctx.moveTo(150, y);
    ctx.lineTo(966, y);
    ctx.stroke();
  }
  ctx.strokeStyle = hexA(pal.accent, 0.38);
  ctx.beginPath();
  ctx.moveTo(150, 150);
  ctx.lineTo(150, 1310);
  ctx.stroke();
  for (let y = 170; y <= 1290; y += 120) {
    ctx.beginPath();
    ctx.arc(104, y, 12, 0, Math.PI * 2);
    ctx.fillStyle = hexA(pal.ink, 0.14);
    ctx.fill();
  }
  ctx.restore();
  drawTape(ctx, 470, 108, 150, 34, -4);
  drawTape(ctx, 760, 108, 150, 34, 4);
  fitText(ctx, title, 568, 190, 760, { size: 62, weight: 800, family: SERIF, color: pal.ink });
  drawEmoji(ctx, sticker, 944, 196, 76, 10);
  drawPhotoFrame(ctx, imgs[0], 336, 480, 360, 380, -4, pal, { frame: 12, radius: 16, placeholder: "选第 1 张" });
  drawPhotoFrame(ctx, imgs[1], 700, 690, 400, 430, 3, pal, { frame: 12, radius: 16, placeholder: "选第 2 张" });
  drawTape(ctx, 430, 316, 110, 28, -6);
  drawTape(ctx, 780, 506, 110, 28, 6);
  drawWrap(ctx, quote, 565, 1010, 700, { size: 38, weight: 600, family: SERIF, color: hexA(pal.ink, 0.9), lineHeight: 58, maxLines: 2 });
  drawText(ctx, `${names.mine}  ❤  ${names.partner}`, 750, 1176, { size: 36, weight: 700, family: SERIF, color: pal.ink });
  drawText(ctx, dateText, 750, 1238, { size: 24, weight: 500, color: pal.soft });
  drawEmoji(ctx, "📒", 890, 1210, 62, 8);
}

function drawFreeExtras(ctx, W, H, extras = []) {
  const minSide = Math.min(W, H);
  for (const ex of extras) {
    ctx.save();
    ctx.font = `${Math.round((ex.size || 0.075) * minSide)}px "Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(ex.emoji, ex.x * W, ex.y * H);
    ctx.restore();
  }
}

function drawTemplate(ctx, W, H, tpl, opts) {
  switch (tpl.id) {
    case "duo":
      drawDuo(ctx, W, H, tpl, opts);
      break;
    case "polaroid":
      drawPolaroidTemplate(ctx, W, H, tpl, opts);
      break;
    case "purikura":
      drawPurikura(ctx, W, H, tpl, opts);
      break;
    case "film":
      drawFilm(ctx, W, H, tpl, opts);
      break;
    case "avatar":
      drawAvatar(ctx, W, H, tpl, opts);
      break;
    case "wallpaper":
      drawWallpaper(ctx, W, H, tpl, opts);
      break;
    case "anniv":
      drawAnniv(ctx, W, H, tpl, opts);
      break;
    case "nine":
      drawNine(ctx, W, H, tpl, opts);
      break;
    case "travel":
      drawTravel(ctx, W, H, tpl, opts);
      break;
    case "ootd":
      drawOotd(ctx, W, H, tpl, opts);
      break;
    case "birthday":
      drawBirthday(ctx, W, H, tpl, opts);
      break;
    case "note":
      drawNote(ctx, W, H, tpl, opts);
      break;
    default:
      paintBackdrop(ctx, W, H, opts.pal);
      drawText(ctx, tpl.name, W / 2, H / 2, { size: 80, family: SERIF, color: opts.pal.ink });
  }
}

/* ------------------------------ 图片加载 ------------------------------ */
const IMG_CACHE = new Map();

function loadPhotoByUrl(src) {
  if (!src) return Promise.resolve(null);
  if (IMG_CACHE.has(src)) return IMG_CACHE.get(src);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  IMG_CACHE.set(src, p);
  return p;
}

function todayText() {
  const d = new Date();
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

function dateTextOf(iso) {
  const m = String(iso || "").match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : "";
}

function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function cleanWorkTitle(caption) {
  return String(caption || "").replace(/^#同款\s*/, "").replace(/｜.*$/, "").trim() || "我们的同款";
}

/* ------------------------------ 组件 ------------------------------ */
export default function LoveStudio({ photos = [], user, partner, togetherDays, together, onPublished, showToast, onOpenAlbum }) {
  const [tag, setTag] = useState("全部");
  const [editorTpl, setEditorTpl] = useState(null);
  const [slots, setSlots] = useState([]);
  const [activeSlot, setActiveSlot] = useState(null);
  const [title, setTitle] = useState("");
  const [quote, setQuote] = useState("");
  const [paletteId, setPaletteId] = useState("peach");
  const [sticker, setSticker] = useState("🎀");
  const [publishing, setPublishing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [canvasReady, setCanvasReady] = useState(false);
  const [filterId, setFilterId] = useState("none");
  const [extras, setExtras] = useState([]);
  const [selectedExtra, setSelectedExtra] = useState(null);
  const [ghost, setGhost] = useState(null);
  const [uses, setUses] = useState({});
  const [workId, setWorkId] = useState(null);
  const [workComments, setWorkComments] = useState([]);
  const [commentText, setCommentText] = useState("");
  const [commentSending, setCommentSending] = useState(false);
  const [liking, setLiking] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [mode, setMode] = useState("image");
  const canvasRef = useRef(null);
  const fileRef = useRef(null);
  const drawSeqRef = useRef(0);
  const dragRef = useRef(null);
  const extraIdRef = useRef(1);

  const photoPool = useMemo(() => {
    // 相册里的原始照片优先排前面；之前生成的「#同款」成品放最后（仍可手动选作素材）
    const imgs = (photos || []).filter((p) => p.mediaType !== "video" && p.url);
    return [...imgs].sort(
      (a, b) => Number(String(a.caption || "").startsWith("#同款")) - Number(String(b.caption || "").startsWith("#同款")),
    );
  }, [photos]);
  const tags = useMemo(() => ["全部", ...TEMPLATES.map((t) => t.tag)], []);
  const filtered = useMemo(
    () => (tag === "全部" ? TEMPLATES : TEMPLATES.filter((t) => t.tag === tag)),
    [tag],
  );
  const works = useMemo(
    () => (photos || []).filter((p) => String(p.caption || "").startsWith("#同款")).slice(0, 8),
    [photos],
  );
  const filter = FILTERS.find((f) => f.id === filterId) || FILTERS[0];
  const work = workId != null ? (photos || []).find((p) => p.id === workId) || null : null;
  const shareSupported = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const tpl = editorTpl;
  const pal = PALETTES[paletteId] || PALETTES.peach;
  const names = useMemo(
    () => ({
      mine: user?.name?.slice(-1) || "我",
      partner: partner?.name?.slice(-1) || "TA",
      mineFull: user?.name || "我",
      partnerFull: partner?.name || "TA",
    }),
    [user?.name, partner?.name],
  );
  const dateText = todayText();
  const sinceText = dateTextOf(together?.date) || dateText;

  const closeEditor = useCallback(() => {
    setEditorTpl(null);
    setActiveSlot(null);
    setError("");
    setPublishing(false);
  }, []);

  const openEditor = (tplItem) => {
    const need = tplItem.need;
    const pool = photoPool;
    const preset = Array.from({ length: need }, (_, i) => pool[i] || null);
    setEditorTpl(tplItem);
    setSlots(preset);
    setActiveSlot(preset.findIndex((s) => !s) >= 0 ? preset.findIndex((s) => !s) : null);
    setTitle(tplItem.defaultTitle || "");
    setQuote(tplItem.defaultQuote || "");
    setPaletteId(tplItem.palette || "peach");
    setSticker(tplItem.id === "purikura" ? "🧸" : tplItem.id === "polaroid" ? "🎀" : tplItem.id === "film" ? "🎞️" : "💗");
    setFilterId("none");
    setExtras([]);
    setSelectedExtra(null);
    setGhost(null);
    dragRef.current = null;
    setError("");
    setCanvasReady(false);
  };

  // 实时重绘预览
  useEffect(() => {
    if (!tpl) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const seq = drawSeqRef.current + 1;
    drawSeqRef.current = seq;
    const [W, H] = tpl.size;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    let cancelled = false;
    (async () => {
      const imgs = await Promise.all(
        Array.from({ length: tpl.need }, (_, i) => {
          const s = slots[i];
          return s ? loadPhotoByUrl(mediaUrl(s.url)) : Promise.resolve(null);
        }),
      );
      if (cancelled || drawSeqRef.current !== seq) return;
      ctx.clearRect(0, 0, W, H);
      activePhotoFilterCss = filter.css;
      drawTemplate(ctx, W, H, tpl, {
        pal,
        paletteId,
        imgs,
        title: title.trim() || tpl.defaultTitle || tpl.name,
        quote: quote.trim(),
        sticker,
        names,
        days: togetherDays || null,
        sinceText,
        dateText,
      });
      drawFreeExtras(ctx, W, H, extras);
      setCanvasReady(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tpl, slots, paletteId, title, quote, sticker, togetherDays, sinceText, dateText, names, filterId, extras]);

  // ESC 关闭
  useEffect(() => {
    if (!tpl && workId == null) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (!tpl && workId != null) setWorkId(null);
      else closeEditor();
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [tpl, workId, closeEditor]);

  // 模板累计「已拍 N 次」（两人合计）
  useEffect(() => {
    api("/api/studio/stats")
      .then((d) => setUses(d.uses || {}))
      .catch(() => {});
  }, []);

  // 打开作品小窗时读取留言
  useEffect(() => {
    if (workId == null) {
      setWorkComments([]);
      setCommentText("");
      return undefined;
    }
    let cancelled = false;
    setCommentText("");
    api(`/api/photos/${workId}/comments`)
      .then((d) => {
        if (!cancelled) setWorkComments(d.items || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [workId]);

  const pickPhoto = (photo) => {
    if (activeSlot == null) {
      const idx = slots.findIndex((s) => !s);
      if (idx < 0) return;
      setActiveSlot(idx);
      setSlots((prev) => prev.map((s, i) => (i === idx ? photo : s)));
      setActiveSlot(null);
      return;
    }
    setSlots((prev) => prev.map((s, i) => (i === activeSlot ? photo : s)));
    setActiveSlot(null);
  };

  async function uploadMaterial(file) {
    if (!file || !file.type.startsWith("image/")) {
      showToast?.("请选择一张图片");
      return;
    }
    if (!tpl) return;
    setUploading(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", file, file.name || "photo.jpg");
      const uploaded = await api("/api/upload", { method: "POST", form });
      const photo = { id: `upload-${Date.now()}`, url: uploaded.url, caption: "", mediaType: "image" };
      const idx = activeSlot != null ? activeSlot : Math.max(0, slots.findIndex((s) => !s));
      setSlots((prev) => prev.map((s, i) => (i === idx ? photo : s)));
      setActiveSlot(null);
    } catch (err) {
      setError(err.message || "上传失败");
    } finally {
      setUploading(false);
    }
  }

  function triggerUpload() {
    if (activeSlot == null) {
      const idx = slots.findIndex((s) => !s);
      if (idx < 0) return;
      setActiveSlot(idx);
    }
    fileRef.current?.click();
  }

  const canvasToBlob = () =>
    new Promise((resolve) => {
      const canvas = canvasRef.current;
      if (!canvas) resolve(null);
      else canvas.toBlob((blob) => resolve(blob), "image/png");
    });

  async function saveImage() {
    if (!tpl || saving) return;
    if (slots.slice(0, tpl.need).some((s) => !s)) {
      showToast?.("先把照片都选好哦～");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const blob = await canvasToBlob();
      if (!blob) throw new Error("生成图片失败，请重试");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `couple-${tpl.id}-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast?.("已保存图片到本地（若没开始下载，可长按预览图保存）");
    } catch (err) {
      setError(err.message || "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function publishWork() {
    if (!tpl || publishing) return;
    if (slots.slice(0, tpl.need).some((s) => !s)) {
      showToast?.("先把照片都选好哦～");
      return;
    }
    setPublishing(true);
    setError("");
    try {
      const blob = await canvasToBlob();
      if (!blob) throw new Error("生成图片失败，请重试");
      const form = new FormData();
      form.append("file", blob, `couple-${tpl.id}-${Date.now()}.png`);
      const uploaded = await api("/api/upload", { method: "POST", form });
      const cleanTitle = (title.trim() || tpl.name).slice(0, 36);
      const cleanQuote = quote.trim().slice(0, 60);
      const caption = `#同款 ${cleanTitle}${cleanQuote ? `｜${cleanQuote}` : ""}`.slice(0, 180);
      await api("/api/photos", {
        method: "POST",
        body: { url: uploaded.url, caption, mediaType: "image" },
      });
      api("/api/studio/used", { method: "POST", body: { templateId: tpl.id } })
        .then((d) => setUses((prev) => ({ ...prev, [tpl.id]: d.uses })))
        .catch(() => {});
      showToast?.("已发到我们的相册 💗 TA 马上也能看到");
      closeEditor();
      await onPublished?.();
    } catch (err) {
      setError(err.message || "发布失败");
      showToast?.(err.message || "发布失败");
    } finally {
      setPublishing(false);
    }
  }

  const addExtra = () => {
    if (!tpl) return;
    if (extras.length >= 8) {
      showToast?.("最多贴 8 枚自由贴纸啦～");
      return;
    }
    const pos = EXTRA_POSITIONS[extras.length % EXTRA_POSITIONS.length];
    const id = extraIdRef.current;
    extraIdRef.current += 1;
    setExtras((prev) => [...prev, { id, emoji: sticker, x: pos[0], y: pos[1], size: 0.075 }]);
    setSelectedExtra(id);
  };

  const removeSelectedExtra = () => {
    if (selectedExtra == null) return;
    setExtras((prev) => prev.filter((ex) => ex.id !== selectedExtra));
    setSelectedExtra(null);
  };

  const clampPos = (v) => Math.min(0.97, Math.max(0.03, v));

  function onCanvasPointerDown(e) {
    if (!tpl) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    if (px < 0 || px > 1 || py < 0 || py > 1) return;
    const minSide = Math.min(rect.width, rect.height);
    let hit = null;
    for (let i = extras.length - 1; i >= 0; i -= 1) {
      const ex = extras[i];
      const dx = (ex.x - px) * rect.width;
      const dy = (ex.y - py) * rect.height;
      if (Math.hypot(dx, dy) <= ex.size * minSide * 0.75) {
        hit = ex;
        break;
      }
    }
    if (!hit) {
      setSelectedExtra(null);
      return;
    }
    dragRef.current = { id: hit.id, offX: hit.x - px, offY: hit.y - py };
    setSelectedExtra(hit.id);
    setGhost({ ...hit, dispMin: minSide });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
  }

  function onCanvasPointerMove(e) {
    const drag = dragRef.current;
    if (!drag) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = clampPos((e.clientX - rect.left) / rect.width + drag.offX);
    const py = clampPos((e.clientY - rect.top) / rect.height + drag.offY);
    setGhost((prev) => (prev ? { ...prev, x: px, y: py } : prev));
    e.preventDefault();
  }

  function onCanvasPointerUp(e) {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    const g = ghost;
    if (g && g.id === drag.id) {
      setExtras((prev) => prev.map((ex) => (ex.id === drag.id ? { ...ex, x: g.x, y: g.y } : ex)));
    }
    setGhost(null);
    try {
      canvasRef.current?.releasePointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  async function shareImage() {
    if (!tpl || sharing) return;
    if (slots.slice(0, tpl.need).some((s) => !s)) {
      showToast?.("先把照片都选好哦～");
      return;
    }
    setSharing(true);
    try {
      const blob = await canvasToBlob();
      if (!blob) throw new Error("生成图片失败，请重试");
      const file = new File([blob], `双人小窝-${tpl.name}-${Date.now()}.png`, { type: "image/png" });
      if (typeof navigator.canShare === "function" && !navigator.canShare({ files: [file] })) {
        throw new Error("这台设备不支持直接分享图片，可以先保存图片再发送");
      }
      await navigator.share({ files: [file], title: `双人小窝 · ${tpl.name}`, text: `我们做的「${tpl.name}」💗` });
      showToast?.("已打开分享～");
    } catch (err) {
      if (err && err.name === "AbortError") return;
      showToast?.(err?.message || "分享失败，可先保存图片");
    } finally {
      setSharing(false);
    }
  }

  async function toggleLike() {
    if (workId == null || liking) return;
    setLiking(true);
    try {
      await api(`/api/photos/${workId}/like`, { method: "POST" });
      await onPublished?.();
    } catch (err) {
      showToast?.(err.message || "操作失败，请重试");
    } finally {
      setLiking(false);
    }
  }

  async function postComment() {
    const text = commentText.trim();
    if (workId == null || !text || commentSending) return;
    setCommentSending(true);
    try {
      const data = await api(`/api/photos/${workId}/comments`, { method: "POST", body: { text } });
      if (data.comment) setWorkComments((prev) => [...prev, data.comment]);
      setCommentText("");
      showToast?.("留言已送达 💬");
      await onPublished?.();
    } catch (err) {
      showToast?.(err.message || "留言失败，请重试");
    } finally {
      setCommentSending(false);
    }
  }

  const modeTabs = (
    <div className="studio-modes" role="tablist" aria-label="同款方式">
      <button
        type="button"
        role="tab"
        aria-selected={mode === "image"}
        className={`studio-mode ${mode === "image" ? "active" : ""}`}
        onClick={() => setMode("image")}
      >
        🖼️ 图片同款
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "video"}
        className={`studio-mode ${mode === "video" ? "active" : ""}`}
        onClick={() => setMode("video")}
      >
        🎬 视频同款 <em>NEW</em>
      </button>
    </div>
  );

  if (mode === "video") {
    return (
      <div className="studio">
        {modeTabs}
        <Suspense fallback={<div className="tab-loading" role="status">加载中…</div>}>
          <VideoStudio
            photos={photos}
            user={user}
            partner={partner}
            togetherDays={togetherDays}
            onPublished={onPublished}
            showToast={showToast}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="studio">
      {modeTabs}
      <section className="studio-hero">
        <div className="studio-hero-kicker">LOVE STUDIO · 甜窝同款</div>
        <h2>
          把你们的好看瞬间
          <br />
          做成头像、壁纸和小海报
        </h2>
        <p>选一个模板，放进照片、挑个滤镜、把贴纸拖到喜欢的位置，写句话——一键生成，发到相册 TA 马上能看到。</p>
        <div className="studio-hero-pills" aria-hidden="true">
          <span>🎀 情头配对</span>
          <span>🖼️ 心动壁纸</span>
          <span>🎞️ 恋爱胶卷</span>
          <span>🧳 旅行小记</span>
          <span>🎂 生日小卡</span>
        </div>
      </section>

      <div className="studio-tags" role="tablist" aria-label="模板分类">
        {tags.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tag === t}
            className={`studio-tag ${tag === t ? "active" : ""}`}
            onClick={() => setTag(t)}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="studio-grid">
        {filtered.map((item) => {
          const p = PALETTES[item.palette] || PALETTES.peach;
          return (
            <button
              key={item.id}
              type="button"
              className="studio-card"
              aria-label={`${item.name}，拍同款`}
              onClick={() => openEditor(item)}
            >
              <span
                className={`studio-card-art art-${item.id}`}
                style={{ background: `linear-gradient(150deg, ${p.bg[0]} 0%, ${p.bg[1]} 100%)` }}
              >
                <span className="studio-card-tag">{item.tag}</span>
                <span className="studio-card-emoji" aria-hidden="true">
                  {item.emoji}
                </span>
                <span className="studio-card-frames" aria-hidden="true">
                  <i />
                  <i />
                </span>
              </span>
              <span className="studio-card-body">
                <strong>{item.name}</strong>
                <em>{item.desc}</em>
                <span className="studio-card-foot">
                  <span className="studio-card-need">{uses[item.id] ? `已拍 ${uses[item.id]} 次` : `需要 ${item.need} 张照片`}</span>
                  <span className="studio-card-go">拍同款 →</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <section className="studio-works">
        <div className="studio-works-head">
          <h3>我们的同款作品</h3>
          {onOpenAlbum && (
            <button type="button" className="btn ghost small" onClick={onOpenAlbum}>
              去相册看全部 →
            </button>
          )}
        </div>
        {works.length === 0 ? (
          <p className="muted studio-works-empty">还没有同款作品～挑一个模板，拍下第一张吧 💗</p>
        ) : (
          <div className="studio-works-grid">
            {works.map((w) => (
              <button
                key={w.id}
                type="button"
                className="studio-work"
                title={w.caption || "同款作品"}
                onClick={() => setWorkId(w.id)}
              >
                {w.mediaType === "video" ? (
                  <>
                    <video className="studio-work-video" src={`${mediaUrl(w.url)}#t=0.1`} muted playsInline preload="metadata" aria-hidden="true" />
                    <span className="studio-work-play" aria-hidden="true">▶</span>
                  </>
                ) : (
                  <img src={mediaUrl(w.url)} alt={w.caption || "同款作品"} loading="lazy" />
                )}
                <span className="studio-work-stats" aria-hidden="true">
                  <i>❤ {w.likeCount || 0}</i>
                  <i>💬 {w.commentCount || 0}</i>
                </span>
                <span className="studio-work-title">
                  {String(w.caption || "").replace(/^#同款\s*/, "").replace(/｜.*$/, "") || "同款"}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {tpl && (
        <div
          className="studio-modal"
          role="dialog"
          aria-modal="true"
          aria-label={`${tpl.name} 拍同款`}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeEditor();
          }}
        >
          <div className="studio-sheet">
            <div className="studio-sheet-head">
              <div>
                <div className="studio-sheet-kicker">
                  {tpl.emoji} 拍同款 · {tpl.tag}
                </div>
                <h3>{tpl.name}</h3>
              </div>
              <button type="button" className="btn icon studio-close" aria-label="关闭" onClick={closeEditor}>
                ✕
              </button>
            </div>
            <div className="studio-sheet-body">
              <div className="studio-preview">
                <div className="studio-canvas-wrap">
                  <canvas
                    ref={canvasRef}
                    width={tpl.size[0]}
                    height={tpl.size[1]}
                    aria-label={`${tpl.name} 预览`}
                    data-filter={filterId}
                    onPointerDown={onCanvasPointerDown}
                    onPointerMove={onCanvasPointerMove}
                    onPointerUp={onCanvasPointerUp}
                    onPointerCancel={onCanvasPointerUp}
                  />
                  {ghost && (
                    <span
                      className="studio-ghost"
                      aria-hidden="true"
                      style={{
                        left: `${ghost.x * 100}%`,
                        top: `${ghost.y * 100}%`,
                        fontSize: `${Math.max(12, ghost.size * (ghost.dispMin || 40))}px`,
                      }}
                    >
                      {ghost.emoji}
                    </span>
                  )}
                </div>
                {!canvasReady && <span className="studio-preview-loading">正在生成预览…</span>}
              </div>
              <div
                className="studio-controls"
                data-extras={JSON.stringify(extras.map((e) => [e.emoji, Math.round(e.x * 1000), Math.round(e.y * 1000)]))}
              >
                <div className="studio-field">
                  <span className="studio-field-label">
                    照片（{slots.slice(0, tpl.need).filter(Boolean).length}/{tpl.need}）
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
                              {tpl.need > 1 ? `第 ${i + 1} 张` : "选照片"}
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
                      <button type="button" className="btn small" onClick={triggerUpload} disabled={uploading}>
                        {uploading ? "上传中…" : "＋ 上传新照片"}
                      </button>
                    </div>
                    {photoPool.length === 0 ? (
                      <p className="muted studio-picker-empty">相册还没有照片，点「＋ 上传新照片」选一张吧。</p>
                    ) : (
                      <div className="studio-picker-grid">
                        {photoPool.slice(0, 30).map((photo) => (
                          <button
                            key={photo.id}
                            type="button"
                            className="studio-pick"
                            aria-label={photo.caption || "相册照片"}
                            onClick={() => pickPhoto(photo)}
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
                  <input
                    type="text"
                    value={title}
                    maxLength={24}
                    placeholder={tpl.defaultTitle || tpl.name}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <label className="studio-field">
                  <span className="studio-field-label">情话 / 小字</span>
                  <input
                    type="text"
                    value={quote}
                    maxLength={60}
                    placeholder={tpl.defaultQuote || "写一句想对 TA 说的话"}
                    onChange={(e) => setQuote(e.target.value)}
                  />
                </label>

                <div className="studio-field">
                  <span className="studio-field-label">配色</span>
                  <div className="studio-palettes">
                    {Object.entries(PALETTES).map(([id, p]) => (
                      <button
                        key={id}
                        type="button"
                        className={`studio-pal ${paletteId === id ? "active" : ""}`}
                        title={p.name}
                        aria-label={`配色 ${p.name}`}
                        aria-pressed={paletteId === id}
                        style={{ background: `linear-gradient(135deg, ${p.bg[0]}, ${p.bg[1]})` }}
                        onClick={() => setPaletteId(id)}
                      >
                        <i style={{ background: p.accent }} />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="studio-field">
                  <span className="studio-field-label">滤镜</span>
                  <div className="studio-chips studio-filters">
                    {FILTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={`studio-chip ${filterId === f.id ? "active" : ""}`}
                        aria-pressed={filterId === f.id}
                        onClick={() => setFilterId(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="studio-field">
                  <span className="studio-field-label">贴纸</span>
                  <div className="studio-stickers">
                    {STICKERS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className={`studio-sticker ${sticker === s ? "active" : ""}`}
                        aria-label={`贴纸 ${s}`}
                        aria-pressed={sticker === s}
                        onClick={() => setSticker(s)}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="studio-extra-row">
                  <button type="button" className="btn small studio-extra-add" onClick={addExtra} disabled={extras.length >= 8}>
                    ＋ 贴到画面上（{sticker}）
                  </button>
                  {extras.length > 0 && (
                    <>
                      <span className="studio-extra-hint">已贴 {extras.length} 枚 · 可在预览上拖动</span>
                      {extras.map((ex) => (
                        <button
                          key={ex.id}
                          type="button"
                          className={`studio-extra-chip ${selectedExtra === ex.id ? "active" : ""}`}
                          aria-label={`自由贴纸 ${ex.emoji}`}
                          aria-pressed={selectedExtra === ex.id}
                          onClick={() => setSelectedExtra(ex.id)}
                        >
                          {ex.emoji}
                        </button>
                      ))}
                      <button type="button" className="studio-extra-remove" onClick={removeSelectedExtra} disabled={selectedExtra == null}>
                        移除选中
                      </button>
                    </>
                  )}
                </div>

                {error && (
                  <div className="form-error" role="alert">
                    {error}
                  </div>
                )}

                <div className="studio-actions">
                  <button type="button" className="btn" onClick={saveImage} disabled={saving || publishing}>
                    {saving ? "保存中…" : "保存图片"}
                  </button>
                  <button type="button" className="btn primary" onClick={publishWork} disabled={publishing || saving}>
                    {publishing ? "发布中…" : "发到我们的相册 💗"}
                  </button>
                </div>
                {shareSupported && (
                  <button
                    type="button"
                    className="btn full studio-share-btn"
                    onClick={shareImage}
                    disabled={sharing || publishing || saving}
                  >
                    {sharing ? "准备分享…" : "📤 分享图片（发给好友 / 朋友圈）"}
                  </button>
                )}
                <p className="studio-note">发布后 TA 马上能在相册看到；保存下来的图还能当情侣头像 / 手机壁纸。滤镜与自由贴纸只作用在作品上，不会改动相册原图。</p>
              </div>
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              uploadMaterial(file);
            }}
          />
        </div>
      )}

      {work && !tpl && (
        <div
          className="studio-modal"
          role="dialog"
          aria-modal="true"
          aria-label="同款作品"
          onClick={(e) => {
            if (e.target === e.currentTarget) setWorkId(null);
          }}
        >
          <div className="studio-sheet studio-work-sheet">
            <div className="studio-sheet-head">
              <div>
                <div className="studio-sheet-kicker">💗 我们的同款作品 · {work.authorName || "我们"}</div>
                <h3>{cleanWorkTitle(work.caption)}</h3>
              </div>
              <button type="button" className="btn icon studio-close" aria-label="关闭" onClick={() => setWorkId(null)}>
                ✕
              </button>
            </div>
            <div className="studio-work-body">
              <div className="studio-work-photo">
                {work.mediaType === "video" ? (
                  <video src={`${mediaUrl(work.url)}#t=0.1`} controls playsInline preload="metadata" />
                ) : (
                  <img src={mediaUrl(work.url)} alt={work.caption || "同款作品"} />
                )}
              </div>
              <div className="studio-work-side">
                <div className="studio-work-actions">
                  <button
                    type="button"
                    className={`btn studio-like-btn ${work.likedByMe ? "liked" : ""}`}
                    onClick={toggleLike}
                    disabled={liking}
                    aria-pressed={Boolean(work.likedByMe)}
                  >
                    {work.likedByMe ? "❤ 已喜欢" : "🤍 喜欢"} <em>{work.likeCount || 0}</em>
                  </button>
                  {onOpenAlbum && (
                    <button type="button" className="btn" onClick={onOpenAlbum}>
                      去相册看大图
                    </button>
                  )}
                </div>
                <p className="studio-work-meta">{formatWhen(work.createdAt)} · 来自我们的相册</p>
                <div className="studio-comments">
                  <div className="studio-comments-title">
                    💬 留言 <em>{workComments.length}</em>
                  </div>
                  {workComments.length === 0 ? (
                    <p className="muted studio-comments-empty">还没有留言～说点什么甜甜的吧</p>
                  ) : (
                    <div className="studio-comment-list">
                      {workComments.map((c) => (
                        <div key={c.id} className="studio-comment">
                          <span className="studio-comment-avatar" aria-hidden="true">
                            {String(c.authorName || "?").slice(0, 1)}
                          </span>
                          <div>
                            <strong>
                              {c.authorName}
                              <time>{formatWhen(c.createdAt)}</time>
                            </strong>
                            <p>{c.text}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="studio-comment-form">
                    <input
                      type="text"
                      maxLength={120}
                      value={commentText}
                      placeholder="夸夸这张 / 留句话给 TA…"
                      onChange={(e) => setCommentText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          postComment();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn primary"
                      onClick={postComment}
                      disabled={!commentText.trim() || commentSending}
                    >
                      {commentSending ? "发送中…" : "留言"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
