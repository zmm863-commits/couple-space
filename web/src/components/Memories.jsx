import { useCallback, useEffect, useRef, useState } from "react";
import { api, mediaUrl } from "../api.js";
import { isNativeApp, pickNativeImage } from "../photo.js";

const MOODS = ["😊", "😍", "🥰", "😢", "😴", "🤔", "😡", "🥳", "🌧️", "☀️"];

function parseDateText(value) {
  const [y, m, d] = String(value || "").split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function startOfToday() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function daysBetween(a, b) {
  return Math.round((b - a) / 86400000);
}

function nextOccurrence(dateText) {
  const origin = parseDateText(dateText);
  const today = startOfToday();
  let next = new Date(today.getFullYear(), origin.getMonth(), origin.getDate());
  if (next < today) next = new Date(today.getFullYear() + 1, origin.getMonth(), origin.getDate());
  return { date: next, days: daysBetween(today, next) };
}

function formatDateCN(dateText) {
  const d = parseDateText(dateText);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

function formatDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes(),
  ).padStart(2, "0")}`;
}

export default function Memories({ refreshTick, user, partner, showToast }) {
  const [section, setSection] = useState("photos");
  const [photos, setPhotos] = useState([]);
  const [dates, setDates] = useState([]);
  const [wishes, setWishes] = useState([]);
  const [diaries, setDiaries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lightbox, setLightbox] = useState(null);
  const [pending, setPending] = useState(null);
  const [caption, setCaption] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [togetherDate, setTogetherDate] = useState(null);
  const [newDate, setNewDate] = useState({ title: "", date: "", kind: "custom" });
  const [newWish, setNewWish] = useState("");
  const [diaryMood, setDiaryMood] = useState("😊");
  const [diaryText, setDiaryText] = useState("");
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  const loadDates = useCallback(async () => {
    try {
      const data = await api("/api/couple/dates");
      setDates(data.items || []);
    } catch (err) {
      showToast(err.message);
    }
  }, [showToast]);

  const loadPhotos = useCallback(async () => {
    try {
      const data = await api("/api/photos");
      setPhotos(data.items || []);
    } catch (err) {
      showToast(err.message);
    }
  }, [showToast]);

  const loadWishes = useCallback(async () => {
    try {
      const data = await api("/api/wishes");
      setWishes(data.items || []);
    } catch (err) {
      showToast(err.message);
    }
  }, [showToast]);

  const loadDiaries = useCallback(async () => {
    try {
      const data = await api("/api/diaries");
      setDiaries(data.items || []);
    } catch (err) {
      showToast(err.message);
    }
  }, [showToast]);

  useEffect(() => {
    loadDates();
  }, [loadDates, refreshTick]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      if (section === "photos") await loadPhotos();
      else if (section === "dates") await loadDates();
      else if (section === "wishes") await loadWishes();
      else await loadDiaries();
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [section, refreshTick, loadPhotos, loadDates, loadWishes, loadDiaries]);

  // —— 照片 ——
  function setPendingFile(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("请选择图片文件");
      return;
    }
    if (pending?.preview) URL.revokeObjectURL(pending.preview);
    setPending({ file, preview: URL.createObjectURL(file) });
    setCaption("");
  }

  async function choosePhoto(source) {
    if (isNativeApp()) {
      try {
        const file = await pickNativeImage(source);
        if (file) setPendingFile(file);
      } catch (err) {
        const message = String(err?.message || err || "");
        if (!/cancel/i.test(message)) showToast(`打开相机/相册失败：${message}`);
      }
      return;
    }
    if (source === "camera") cameraInputRef.current?.click();
    else galleryInputRef.current?.click();
  }

  function onFileChosen(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) setPendingFile(file);
  }

  function cancelPending() {
    if (pending?.preview) URL.revokeObjectURL(pending.preview);
    setPending(null);
    setCaption("");
  }

  async function publishPhoto() {
    if (!pending) return;
    setPublishing(true);
    try {
      const form = new FormData();
      form.append("file", pending.file, pending.file.name || "photo.jpg");
      const uploaded = await api("/api/upload", { method: "POST", form });
      await api("/api/photos", {
        method: "POST",
        body: { url: uploaded.url, caption: caption.trim() },
      });
      cancelPending();
      showToast("已分享到我们的相册");
      await loadPhotos();
    } catch (err) {
      showToast(err.message);
    } finally {
      setPublishing(false);
    }
  }

  async function deletePhoto(photo) {
    try {
      await api(`/api/photos/${photo.id}`, { method: "DELETE" });
      setLightbox(null);
      showToast("照片已删除");
      await loadPhotos();
    } catch (err) {
      showToast(err.message);
    }
  }

  // —— 纪念日 ——
  async function saveTogether() {
    const date = togetherDate ?? together?.date ?? "";
    if (!date) {
      showToast("请先选择在一起的第一天");
      return;
    }
    setBusy(true);
    try {
      await api("/api/couple/dates", {
        method: "POST",
        body: { kind: "together", title: "在一起的第一天", date },
      });
      setTogetherDate(null);
      showToast("已保存在一起的第一天");
      await loadDates();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function addDate(event) {
    event.preventDefault();
    if (!newDate.date) {
      showToast("请选择日期");
      return;
    }
    if (newDate.kind === "custom" && !newDate.title.trim()) {
      showToast("请填写纪念日名称");
      return;
    }
    setBusy(true);
    try {
      await api("/api/couple/dates", { method: "POST", body: newDate });
      setNewDate({ title: "", date: "", kind: "custom" });
      showToast("纪念日已添加");
      await loadDates();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteDate(item) {
    try {
      await api(`/api/couple/dates/${item.id}`, { method: "DELETE" });
      await loadDates();
    } catch (err) {
      showToast(err.message);
    }
  }

  // —— 一起做的事 ——
  async function addWish(event) {
    event.preventDefault();
    const title = newWish.trim();
    if (!title) return;
    try {
      await api("/api/wishes", { method: "POST", body: { title } });
      setNewWish("");
      await loadWishes();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function toggleWish(item) {
    try {
      await api(`/api/wishes/${item.id}`, { method: "PATCH", body: { done: !item.done } });
      await loadWishes();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function deleteWish(item) {
    try {
      await api(`/api/wishes/${item.id}`, { method: "DELETE" });
      await loadWishes();
    } catch (err) {
      showToast(err.message);
    }
  }

  // —— 日记 ——
  async function publishDiary(event) {
    event.preventDefault();
    const text = diaryText.trim();
    if (!text) {
      showToast("写点什么再保存吧");
      return;
    }
    setBusy(true);
    try {
      await api("/api/diaries", { method: "POST", body: { mood: diaryMood, text } });
      setDiaryText("");
      showToast("已记录今天");
      await loadDiaries();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteDiary(item) {
    try {
      await api(`/api/diaries/${item.id}`, { method: "DELETE" });
      await loadDiaries();
    } catch (err) {
      showToast(err.message);
    }
  }

  const together = dates.find((item) => item.kind === "together") || null;
  const today = startOfToday();
  const togetherStart = together ? parseDateText(together.date) : null;
  const togetherDays =
    together && togetherStart <= today ? daysBetween(togetherStart, today) + 1 : null;
  const daysUntilStart =
    together && togetherStart > today ? daysBetween(today, togetherStart) : null;
  const upcoming = dates
    .map((item) => {
      const next = nextOccurrence(item.date);
      const origin = parseDateText(item.date);
      return { ...item, next, years: next.date.getFullYear() - origin.getFullYear() };
    })
    .sort((a, b) => a.next.days - b.next.days)
    .slice(0, 3);
  const otherDates = dates.filter((item) => item.kind !== "together");
  const doneWishes = wishes.filter((item) => item.done).length;

  function anniversaryLabel(item) {
    if (item.kind === "together") {
      return item.years > 0 ? `在一起 ${item.years} 周年` : "在一起纪念日";
    }
    return item.title;
  }

  return (
    <div className="memories-page">
      <div className="memories-hero">
        <div className="together-card">
          {together ? (
            togetherDays !== null ? (
              <>
                <div className="together-number">{togetherDays}</div>
                <div className="together-label">我们在一起的第 {togetherDays} 天</div>
                <div className="together-sub">从 {formatDateCN(together.date)} 开始</div>
              </>
            ) : (
              <>
                <div className="together-label">距在一起还有 {daysUntilStart} 天</div>
                <div className="together-sub">{formatDateCN(together.date)}</div>
              </>
            )
          ) : (
            <>
              <div className="together-label">还没有设置在一起的第一天</div>
              <button type="button" className="btn small" onClick={() => setSection("dates")}>
                去设置纪念日
              </button>
            </>
          )}
        </div>
        <div className="anniversary-panel">
          <div className="anniversary-title">最近的纪念日</div>
          {upcoming.length === 0 ? (
            <p className="muted">添加纪念日后，这里会显示倒计时。</p>
          ) : (
            <ul className="anniversary-list">
              {upcoming.map((item) => (
                <li key={item.id}>
                  <div>
                    <div className="anniversary-name">{anniversaryLabel(item)}</div>
                    <div className="anniversary-date">{formatDateCN(item.date)}</div>
                  </div>
                  <span className={`countdown ${item.next.days === 0 ? "today" : ""}`}>
                    {item.next.days === 0 ? "就是今天 🎉" : `${item.next.days} 天后`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="section-tabs" role="tablist" aria-label="回忆分类">
        {[
          ["photos", "📸 相册"],
          ["dates", "📅 纪念日"],
          ["wishes", "✨ 一起做的事"],
          ["diaries", "📖 日记"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`section-tab ${section === id ? "active" : ""}`}
            onClick={() => setSection(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {section === "photos" && (
        <section className="panel memory-panel">
          <div className="photo-toolbar">
            <div className="photo-toolbar-actions">
              <button type="button" className="btn primary" onClick={() => choosePhoto("camera")}>
                📷 拍照
              </button>
              <button type="button" className="btn" onClick={() => choosePhoto("photos")}>
                🖼️ 从相册选
              </button>
            </div>
            <span className="meta">拍下此刻，第一时间分享给 TA · 共 {photos.length} 张</span>
          </div>
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={onFileChosen}
          />
          <input ref={galleryInputRef} type="file" accept="image/*" hidden onChange={onFileChosen} />

          {pending && (
            <div className="pending-photo">
              <img src={pending.preview} alt="待分享照片" />
              <div className="pending-form">
                <input
                  type="text"
                  maxLength={100}
                  placeholder="写一句话（可选）"
                  value={caption}
                  onChange={(event) => setCaption(event.target.value)}
                />
                <div className="pending-actions">
                  <button
                    type="button"
                    className="btn primary"
                    onClick={publishPhoto}
                    disabled={publishing}
                  >
                    {publishing ? "分享中…" : "分享到相册"}
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={cancelPending}
                    disabled={publishing}
                  >
                    取消
                  </button>
                </div>
              </div>
            </div>
          )}

          {photos.length === 0 ? (
            <div className="memory-empty">
              <div className="memory-empty-icon">📸</div>
              <p>
                {loading
                  ? "加载中…"
                  : isNativeApp()
                    ? "还没有照片。点「拍照」或「从相册选」，分享第一张属于你们的照片吧。"
                    : "还没有照片。点「拍照」调用手机相机，或点「从相册选」挑一张照片分享吧。"}
              </p>
              {!isNativeApp() && (
                <p className="muted small-text">手机浏览器里「拍照」会直接打开系统相机；桌面端可选择图片文件。</p>
              )}
            </div>
          ) : (
            <div className="photo-grid">
              {photos.map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  className="photo-card"
                  onClick={() => setLightbox(photo)}
                >
                  <img src={mediaUrl(photo.url)} alt={photo.caption || "我们的照片"} loading="lazy" />
                  {photo.caption && <span className="photo-caption">{photo.caption}</span>}
                  <span className="photo-meta">
                    {photo.authorName} · {formatDateTime(photo.createdAt)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {section === "dates" && (
        <section className="panel memory-panel">
          <h3>在一起的第一天</h3>
          <div className="inline-form">
            <input
              type="date"
              value={togetherDate ?? together?.date ?? ""}
              onChange={(event) => setTogetherDate(event.target.value)}
            />
            <button type="button" className="btn primary" onClick={saveTogether} disabled={busy}>
              {together ? "更新" : "保存"}
            </button>
          </div>
          <p className="muted small-text">
            设置后，顶部会显示「在一起第 N 天」，每年这一天也会自动计算周年倒计时。
          </p>

          <h3 className="mt">添加纪念日</h3>
          <form className="date-form" onSubmit={addDate}>
            <input
              type="text"
              maxLength={60}
              placeholder="名称（例如：第一次约会、小红的生日）"
              value={newDate.title}
              onChange={(event) => setNewDate({ ...newDate, title: event.target.value })}
            />
            <input
              type="date"
              value={newDate.date}
              onChange={(event) => setNewDate({ ...newDate, date: event.target.value })}
            />
            <select
              value={newDate.kind}
              onChange={(event) => setNewDate({ ...newDate, kind: event.target.value })}
              aria-label="纪念日类型"
            >
              <option value="custom">纪念日</option>
              <option value="birthday">生日</option>
            </select>
            <button type="submit" className="btn primary" disabled={busy}>
              添加
            </button>
          </form>

          {otherDates.length === 0 ? (
            <div className="empty-line">还没有其他纪念日。生日、第一次约会、周年纪念都可以加在这里。</div>
          ) : (
            <ul className="date-list">
              {otherDates.map((item) => {
                const next = nextOccurrence(item.date);
                const origin = parseDateText(item.date);
                const years = next.date.getFullYear() - origin.getFullYear();
                return (
                  <li key={item.id} className="date-item">
                    <div>
                      <div className="date-name">
                        {item.title}{" "}
                        <span className="badge-soft">
                          {item.kind === "birthday" ? "生日" : "纪念日"}
                        </span>
                      </div>
                      <div className="date-sub">
                        {formatDateCN(item.date)} · 第 {years > 0 ? years : 1} 个 ·{" "}
                        {next.days === 0 ? "就是今天 🎉" : `${next.days} 天后`}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => deleteDate(item)}
                    >
                      删除
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {section === "wishes" && (
        <section className="panel memory-panel">
          <form className="wish-form" onSubmit={addWish}>
            <input
              type="text"
              maxLength={80}
              placeholder="写下一件想一起做的事，例如：一起去看一次日出"
              value={newWish}
              onChange={(event) => setNewWish(event.target.value)}
            />
            <button type="submit" className="btn primary">
              添加
            </button>
          </form>
          <div className="wish-progress">
            <span>
              已完成 {doneWishes} / {wishes.length} 件
            </span>
            <div className="progress">
              <div
                className="progress-bar"
                style={{
                  width: `${wishes.length ? Math.round((doneWishes / wishes.length) * 100) : 0}%`,
                }}
              />
            </div>
          </div>
          {wishes.length === 0 ? (
            <div className="memory-empty">
              <div className="memory-empty-icon">✨</div>
              <p>把想一起做的事写下来，完成一件就打个勾。</p>
            </div>
          ) : (
            <ul className="wish-list">
              {wishes.map((item) => (
                <li key={item.id} className={`wish-item ${item.done ? "done" : ""}`}>
                  <input
                    type="checkbox"
                    checked={item.done}
                    onChange={() => toggleWish(item)}
                    aria-label={item.done ? "标记为未完成" : "标记为已完成"}
                  />
                  <div className="wish-main">
                    <div className="wish-title">{item.title}</div>
                    <div className="wish-meta">
                      {item.done
                        ? `${item.doneByName || "我们"} 在 ${formatDateTime(item.doneAt)} 完成了`
                        : `${item.createdByName || "我们"} 添加`}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => deleteWish(item)}
                  >
                    删除
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {section === "diaries" && (
        <section className="panel memory-panel">
          <form className="diary-form" onSubmit={publishDiary}>
            <div className="mood-row">
              <span className="muted">今天的心情：</span>
              {MOODS.map((mood) => (
                <button
                  key={mood}
                  type="button"
                  className={`mood-btn ${diaryMood === mood ? "active" : ""}`}
                  onClick={() => setDiaryMood(mood)}
                  aria-label={`心情 ${mood}`}
                >
                  {mood}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              maxLength={2000}
              placeholder="今天发生了什么？想对 TA 说点什么？"
              value={diaryText}
              onChange={(event) => setDiaryText(event.target.value)}
            />
            <div className="diary-actions">
              <button type="submit" className="btn primary" disabled={busy}>
                写下今天
              </button>
            </div>
          </form>
          {diaries.length === 0 ? (
            <div className="memory-empty">
              <div className="memory-empty-icon">📖</div>
              <p>还没有日记。记下今天的心情吧。</p>
            </div>
          ) : (
            <ul className="diary-list">
              {diaries.map((item) => (
                <li key={item.id} className="diary-card">
                  <div className="diary-head">
                    <span className={`avatar ${item.authorId === user.id ? "mine" : "partner"}`}>
                      {(item.authorName || "?").slice(0, 1)}
                    </span>
                    <div className="diary-who">
                      <div className="diary-author">
                        {item.authorId === user.id ? "我" : item.authorName}
                      </div>
                      <div className="diary-time">{formatDateTime(item.createdAt)}</div>
                    </div>
                    <span className="diary-mood">{item.mood}</span>
                  </div>
                  <p className="diary-text">{item.text}</p>
                  {item.authorId === user.id && (
                    <button
                      type="button"
                      className="btn ghost small diary-delete"
                      onClick={() => deleteDiary(item)}
                    >
                      删除
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {lightbox && (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="查看照片"
          onClick={() => setLightbox(null)}
        >
          <div className="lightbox-inner" onClick={(event) => event.stopPropagation()}>
            <img src={mediaUrl(lightbox.url)} alt={lightbox.caption || "我们的照片"} />
            <div className="lightbox-info">
              <div>
                <p className="lightbox-caption">{lightbox.caption || "我们的照片"}</p>
                <p className="meta">
                  {lightbox.authorName} · {formatDateTime(lightbox.createdAt)}
                </p>
              </div>
              <div className="lightbox-actions">
                <a
                  className="btn small"
                  href={mediaUrl(lightbox.url)}
                  download
                  target="_blank"
                  rel="noreferrer"
                >
                  保存原图
                </a>
                {lightbox.authorId === user.id && (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => deletePhoto(lightbox)}
                  >
                    删除
                  </button>
                )}
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => setLightbox(null)}
                >
                  关闭
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
