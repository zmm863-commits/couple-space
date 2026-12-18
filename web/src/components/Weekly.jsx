// SPDX-License-Identifier: AGPL-3.0-only
// 小窝周报（周期 016）：把最近 7 天两人的点点滴滴排成一张 A4 报纸——
// 头版主图 + 头条/导语 + 本周瞬间 + 一起做的事 + 下周预告 + 本周甜话 + 数字里的一周 + 宜忌 + 主编寄语；
// 可换头图、改头条/寄语，点「打印 / 存为 PDF」直接打印（@media print 只输出报纸，A4 单页，适合男生打印出来收藏）。
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, mediaUrl } from "../api.js";

const LOVE_QUOTES = [
  "喜欢你这件事，我打算一直做下去。",
  "想把每一个普通的日子，都和你过成纪念日。",
  "世界很大，幸福很小，有你在刚刚好。",
  "和你的每一天，都是值得收藏的头版。",
  "不用什么大新闻，你在我身边就是最好的事。",
  "今天的风很温柔，刚好够我把想你吹到你耳边。",
];

const WEEKDAYS = "日一二三四五六";

function parseYMD(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(text || ""));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function md(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}.${String(d.getDate()).padStart(2, "0")}`;
}

function mdCN(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function trimQuote(text, max = 56) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function upcomingWithin(dates, now, days = 7) {
  const today = startOfDay(now);
  const out = [];
  for (const item of dates || []) {
    const d0 = parseYMD(item.date);
    if (!d0) continue;
    const mm = d0.getMonth();
    const dd = d0.getDate();
    for (let y = today.getFullYear(); y <= today.getFullYear() + 1; y += 1) {
      const dt = new Date(y, mm, dd);
      const diff = Math.round((startOfDay(dt) - today) / 86400000);
      if (diff < 0) continue;
      if (diff <= days) out.push({ title: item.title || "纪念日", days: diff, month: mm + 1, day: dd, kind: item.kind });
      break;
    }
  }
  return out.sort((a, b) => a.days - b.days).slice(0, 3);
}

export default function Weekly({ chat = [], user, partner, showToast, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [headline, setHeadline] = useState("这一周，也很喜欢你。");
  const [note, setNote] = useState("谢谢你这一周都在我身边，下周也请多指教。");
  const [heroId, setHeroId] = useState(null);
  const [zoomed, setZoomed] = useState(false);
  const [fitScale, setFitScale] = useState(1);
  const [now] = useState(() => new Date());

  // 进入周报：锁页面滚动、给 body 标记（打印时只输出周报门户）
  useEffect(() => {
    document.body.classList.add("printing-weekly");
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.classList.remove("printing-weekly");
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const compute = () => {
      const w = typeof window !== "undefined" ? window.innerWidth : 390;
      setFitScale(Math.min(1, Math.max(0.3, (w - 26) / 800)));
    };
    compute();
    window.addEventListener("resize", compute);
    return () => window.removeEventListener("resize", compute);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [p, d, w, dt, s] = await Promise.all([
          api("/api/photos"),
          api("/api/diaries"),
          api("/api/wishes"),
          api("/api/couple/dates"),
          api("/api/soothe"),
        ]);
        if (cancelled) return;
        setData({
          photos: p.items || [],
          diaries: d.items || [],
          wishes: w.items || [],
          dates: dt.items || [],
          cards: s.items || [],
        });
      } catch (err) {
        if (!cancelled) setError(err.message || "周报数据加载失败");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const view = useMemo(() => {
    const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
    const inWeek = (iso) => {
      const t = new Date(iso).getTime();
      return Number.isFinite(t) && t >= weekStart.getTime() && t <= now.getTime() + 120000;
    };
    const empty = { photos: [], diaries: [], wishes: [], dates: [], cards: [] };
    const d = data || empty;
    const weekPhotos = d.photos.filter((p) => inWeek(p.createdAt));
    const weekImages = weekPhotos.filter((p) => p.mediaType !== "video");
    const videos = weekPhotos.filter((p) => p.mediaType === "video");
    const weekChats = (chat || []).filter((m) => inWeek(m.createdAt));
    const weekDiaries = d.diaries.filter((x) => inWeek(x.createdAt));
    const weekWishes = d.wishes.filter((w) => w.done && inWeek(w.doneAt || w.createdAt));
    const pendingWishes = d.wishes.filter((w) => !w.done);
    const weekCards = d.cards.filter((c) => inWeek(c.createdAt));
    const workCount = weekPhotos.filter((p) => String(p.caption || "").startsWith("#同款")).length;
    const loveCount = weekCards.filter((c) => c.reaction === "love").length;

    const heroList = weekImages.length ? weekImages : d.photos.filter((p) => p.mediaType !== "video");
    const hero = heroList.find((p) => p.id === heroId) || heroList[0] || null;
    const wall = weekImages.filter((p) => !hero || p.id !== hero.id).slice(0, 4);

    // 本期甜话：优先本周日记 → 台阶卡 → 聊天 → 编辑部私藏
    let quote = null;
    if (weekDiaries.length) {
      const first = weekDiaries[0];
      const t = trimQuote(first.text);
      if (t) quote = { text: t, src: `摘自 ${first.authorName || "我们"} 的日记` };
    }
    if (!quote && weekCards.length) {
      const card = weekCards.find((c) => c.reaction === "love") || weekCards[0];
      const firstLine = String(card.apology || "").split("\n").map((x) => x.trim()).filter(Boolean)[0] || "";
      const t = trimQuote(firstLine);
      if (t) quote = { text: t, src: `摘自 ${card.fromName || "TA"} 的台阶卡` };
    }
    if (!quote) {
      const msg = [...weekChats]
        .reverse()
        .find((m) => m.kind !== "image" && m.kind !== "audio" && String(m.text || "").trim().length >= 5 && !/^https?:/i.test(String(m.text).trim()));
      if (msg) quote = { text: trimQuote(msg.text), src: `摘自 ${msg.authorName || "我们"} 的聊天` };
    }
    if (!quote) {
      const idx = Math.floor(startOfDay(now).getTime() / 86400000) % LOVE_QUOTES.length;
      quote = { text: LOVE_QUOTES[idx], src: "—— 编辑部私藏情话" };
    }

    // 在一起天数 / 期号
    const together = (d.dates || []).find((x) => x.kind === "together");
    const start = parseYMD(together?.date);
    let days = null;
    if (start && start <= startOfDay(now)) days = Math.round((startOfDay(now) - start) / 86400000) + 1;
    const issue = Math.max(1, Math.floor(((days || 1) - 1) / 7) + 1);
    const range = `${weekStart.getMonth() + 1}.${String(weekStart.getDate()).padStart(2, "0")} — ${now.getMonth() + 1}.${String(now.getDate()).padStart(2, "0")}`;

    const upcoming = upcomingWithin(d.dates, now, 7);
    const parts = [];
    if (weekImages.length) parts.push(`${weekImages.length} 张照片`);
    if (videos.length) parts.push(`${videos.length} 段视频`);
    if (workCount) parts.push(`${workCount} 件同款作品`);
    if (weekChats.length) parts.push(`${weekChats.length} 条聊天`);
    if (weekDiaries.length) parts.push(`${weekDiaries.length} 篇日记`);
    if (weekWishes.length) parts.push(`${weekWishes.length} 件一起做的事`);
    if (weekCards.length) parts.push(`${weekCards.length} 张台阶卡`);
    const deck = parts.length
      ? `这一周，我们留下了 ${parts.join("、")}。${loveCount ? `还好好地和好了 ${loveCount} 次。` : ""}日子平平常常，但每一格，都是和你的。`
      : "这一周安安静静，没有太多大事发生——但你还在我身边，这就是最重要的新闻。";

    const numbers = [
      { n: weekImages.length, u: "张", label: "照片" },
      { n: videos.length, u: "段", label: "视频" },
      { n: weekChats.length, u: "条", label: "聊天" },
      { n: weekDiaries.length, u: "篇", label: "日记" },
      { n: weekWishes.length, u: "件", label: "一起做的事" },
      { n: weekCards.length, u: "张", label: "台阶卡" },
    ];

    return {
      weekStart,
      weekPhotos,
      weekImages,
      heroList,
      hero,
      wall,
      weekDiaries,
      weekWishes,
      pendingWishes,
      weekChats,
      weekCards,
      workCount,
      loveCount,
      quote,
      togetherDays: days,
      issue,
      range,
      upcoming,
      deck,
      numbers,
    };
  }, [data, chat, now, heroId]);

  const dateCN = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日 · 星期${WEEKDAYS[now.getDay()]}`;
  const editorNames = `${user?.name || "我"} & ${partner?.name || "TA"}`;

  function doPrint() {
    showToast?.("打印面板里选 A4 / 纵向 / 无边距，可另存为 PDF");
    setTimeout(() => {
      try {
        window.print();
      } catch {
        /* ignore */
      }
    }, 60);
  }

  const paper = (
    <article className="weekly-paper" aria-label="小窝周报">
      <header className="weekly-masthead">
        <div className="weekly-topline">
          <span>只发行两份 · 独家</span>
          <span>第 {String(view.issue).padStart(3, "0")} 期</span>
          <span>{dateCN}</span>
        </div>
        <h1>小窝周报</h1>
        <div className="weekly-masthead-en">THE LITTLE NEST WEEKLY · 2026</div>
        <div className="weekly-subline">
          <span>{view.togetherDays ? `在一起第 ${view.togetherDays} 天` : "正在一起"}</span>
          <span>本期区间 {view.range}（近 7 天）</span>
          <span>主编：{editorNames}</span>
        </div>
      </header>

      <section className="weekly-lead">
        <div className="weekly-lead-main">
          <span className="weekly-kicker">头版头条 · THIS WEEK</span>
          <h2>{headline.trim() || "这一周，也很喜欢你。"}</h2>
          <p className="weekly-deck">{view.deck}</p>
          <div className="weekly-lead-tags">
            <span>✦ 本周关键词</span>
            <b>#好好在一起</b>
            <b>#把日子过甜</b>
            <b>#下一周也请多指教</b>
          </div>
        </div>
        <figure className="weekly-hero">
          {view.hero ? (
            <img src={mediaUrl(view.hero.url)} alt="本周头版图" />
          ) : (
            <div className="weekly-hero-empty">这一周还没有新照片，先留一个版面给下次的我们。</div>
          )}
          <figcaption>
            <span>本期头版图 · {view.hero ? trimQuote(String(view.hero.caption || "").replace(/^#同款\s*/, ""), 26) || "我们的瞬间" : "等待第一张照片"}</span>
            <span>{view.hero ? md(view.hero.createdAt) : md(new Date().toISOString())}</span>
          </figcaption>
        </figure>
      </section>

      <section className="weekly-columns">
        <div className="weekly-col">
          <h3>本周瞬间 <em>IN FRAMES</em></h3>
          {view.wall.length ? (
            <div className="weekly-photos">
              {view.wall.map((p) => (
                <figure key={p.id} className="weekly-photo">
                  <img src={mediaUrl(p.url)} alt="" />
                  <span>{md(p.createdAt)}</span>
                </figure>
              ))}
            </div>
          ) : view.hero ? (
            <p className="weekly-empty">这一张头版，就是本周最想留下的瞬间。</p>
          ) : (
            <p className="weekly-empty">本周还没有新照片——去相册拍一张，下周就能上头版。</p>
          )}
          <div className="weekly-yiji">
            <div><b>宜</b>抱抱、说想你、一起好好吃饭、早点睡</div>
            <div><b className="ji">忌</b>生闷气、熬夜、忘记回消息</div>
          </div>
        </div>

        <div className="weekly-col">
          <h3>一起做的事 <em>TO-DO · DONE</em></h3>
          {view.weekWishes.length ? (
            <ul className="weekly-list">
              {view.weekWishes.slice(0, 5).map((w) => (
                <li key={w.id}>
                  <i>✓</i>
                  <span>{w.title} {w.doneByName ? <small>· {w.doneByName}</small> : null}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="weekly-empty">这一周没有新打卡——下周挑一件小事，一起去完成吧。</p>
          )}

          {view.pendingWishes.length > 0 && (
            <>
              <h3>还想和你做的事 <em>WISHLIST</em></h3>
              <ul className="weekly-list weekly-list-pending">
                {view.pendingWishes.slice(0, 4).map((w) => (
                  <li key={w.id}>
                    <i>○</i>
                    <span>{w.title}{w.createdByName ? <small> · {w.createdByName} 许的</small> : null}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3>下周预告 <em>NEXT WEEK</em></h3>
          {view.upcoming.length ? (
            <ul className="weekly-list">
              {view.upcoming.map((u, i) => (
                <li key={`${u.title}-${i}`}>
                  <i>◆</i>
                  <span>
                    {u.title} · {u.days === 0 ? "就是今天" : `${u.days} 天后`}（{u.month} 月 {u.day} 日）
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="weekly-empty">下周没有纪念日——把普通的日子，过成我们的纪念日。</p>
          )}
        </div>

        <div className="weekly-col">
          <h3>本周甜话 <em>SWEET WORDS</em></h3>
          <blockquote className="weekly-blockquote">
            “{view.quote.text}”
            <cite>{view.quote.src}</cite>
          </blockquote>

          <h3>数字里的一周 <em>BY THE NUMBERS</em></h3>
          <div className="weekly-numbers">
            {view.numbers.map((item) => (
              <div key={item.label}>
                <strong>{item.n}</strong>
                <span>{item.u} · {item.label}</span>
              </div>
            ))}
          </div>
          <div className="weekly-yiji">
            <div><b>题</b>本期写于在一起的第 {view.togetherDays || "—"} 天，共 {view.weekPhotos.length} 个新瞬间。</div>
          </div>
        </div>
      </section>

      {view.weekDiaries.length > 0 && (
        <section className="weekly-diaries">
          <h3>本周小事记 <em>LITTLE NOTES</em></h3>
          <div className="weekly-diary-list">
            {view.weekDiaries.slice(0, 3).map((d) => (
              <div className="weekly-diary" key={d.id}>
                <span className="weekly-diary-mood" aria-hidden="true">{d.mood || "✎"}</span>
                <p>{trimQuote(d.text, 80)}</p>
                <small>{d.authorName || "我们"} · {md(d.createdAt)}</small>
              </div>
            ))}
          </div>
        </section>
      )}

      <footer className="weekly-footer">
        <div className="weekly-footer-note">
          <strong>主编寄语</strong>
          {note.trim() || "这一周辛苦了，下周见。"}
        </div>
        <div className="weekly-footer-meta">
          <em>{editorNames} 的编辑部</em>
          <span>小窝周报 · 第 {String(view.issue).padStart(3, "0")} 期</span>
          <span>手工排版 · 独家发行 2 份 · 请好好收藏</span>
        </div>
      </footer>
    </article>
  );

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="weekly-overlay" role="dialog" aria-modal="true" aria-label="小窝周报">
      <div className="weekly-toolbar">
        <button type="button" className="btn small" onClick={onClose}>
          ← 返回回忆
        </button>
        <div className="weekly-toolbar-title">📰 小窝周报 · 第 {String(view.issue).padStart(3, "0")} 期</div>
        <div className="weekly-toolbar-actions">
          <button type="button" className="btn small weekly-zoom-btn" onClick={() => setZoomed((z) => !z)}>
            {zoomed ? "适合屏幕" : "放大查看"}
          </button>
          <button type="button" className="btn primary weekly-print-btn" onClick={doPrint}>
            🖨️ 打印 / 存为 PDF
          </button>
        </div>
      </div>
      <div className="weekly-options">
        <label>
          <span>头版大标题</span>
          <input type="text" value={headline} maxLength={22} onChange={(e) => setHeadline(e.target.value)} placeholder="这一周，也很喜欢你。" />
        </label>
        <label>
          <span>主编寄语</span>
          <input type="text" value={note} maxLength={48} onChange={(e) => setNote(e.target.value)} placeholder="谢谢你这一周都在我身边。" />
        </label>
        {view.heroList.length > 0 && (
          <div className="weekly-hero-pick">
            <span>本期头图</span>
            <div className="weekly-pick-list">
              {view.heroList.slice(0, 8).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`weekly-pick-thumb ${view.hero && view.hero.id === p.id ? "active" : ""}`}
                  aria-label="换这张做头版图"
                  aria-pressed={view.hero && view.hero.id === p.id}
                  onClick={() => setHeroId(p.id)}
                >
                  <img src={mediaUrl(p.url)} alt="" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="weekly-hint">
        打印：A4 纵向 · 边距「无」/最小 · 勾选背景图形；手机可在系统打印面板存 PDF。打印时只输出报纸，不带 App 界面。
      </div>
      <div className="weekly-viewport">
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        {!data && !error ? (
          <div className="weekly-loading">正在排版本期周报…</div>
        ) : (
          <div className="weekly-frame" style={{ zoom: zoomed ? 1 : fitScale }}>
            {paper}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
