// SPDX-License-Identifier: AGPL-3.0-only
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { api, mediaUrl } from "../api.js";
import { isNativeApp, pickNativeImage } from "../photo.js";
import CameraModal, { canUseLiveCamera } from "../CameraModal.jsx";
// 同款工坊 / 视频同款 / 周报体积较大：切到对应分段再加载，回忆首屏更快
const LoveStudio = lazy(() => import("./LoveStudio.jsx"));
const Weekly = lazy(() => import("./Weekly.jsx"));

const MOODS = ["😊", "😍", "🥰", "😢", "😴", "🤔", "😡", "🥳", "🌧️", "☀️"];

const PHOTO_VIEW_KEY = "couple_photo_view";
const LOVE_QUOTES = [
  "想把每一个普通的日子，都和你过成纪念日。",
  "世界很大，幸福很小，有你在刚刚好。",
  "和你在一起之后，连晚风都变甜了。",
  "日子很长，我们慢慢走，每一程都有彼此。",
  "所谓浪漫，就是和你一起把柴米油盐过成诗。",
  "晚霞很好看，但不如你笑起来的样子。",
  "想把快乐都存起来，留着以后和你一起慢慢花。",
  "希望以后的每一次日落，都有人陪我一起看。",
  "我见过最好的风景，是和你并肩走过的那条路。",
  "你是我平淡生活里，最闪闪发光的那一部分。",
  "愿我们像现在这样，一年又一年，一直在一起。",
  "只要想到你，连等待都变成了甜的。",
  "最好的事情，是明天醒来还能和你说早安。",
  "陪你把日子过成我们喜欢的样子。",
  "今天也想认真告诉你：遇见你真好。",
];

function todayQuote() {
  const d = new Date();
  const dayNo = Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86400000);
  return LOVE_QUOTES[((dayNo % LOVE_QUOTES.length) + LOVE_QUOTES.length) % LOVE_QUOTES.length];
}

function todayDateText() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getInitialPhotoView() {
  try {
    return localStorage.getItem(PHOTO_VIEW_KEY) === "grid" ? "grid" : "polaroid";
  } catch {
    return "polaroid";
  }
}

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

function timeUntil(iso) {
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return "已解锁";
  const days = Math.floor(diff / 86400000);
  if (days >= 1) return `${days} 天`;
  const hours = Math.floor(diff / 3600000);
  if (hours >= 1) return `${hours} 小时`;
  return `${Math.max(1, Math.floor(diff / 60000))} 分钟`;
}

function localDateTimeInput(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function groupTimeline(events) {
  const groups = new Map();
  for (const event of events) {
    const d = new Date(event.at);
    if (Number.isNaN(d.getTime())) continue;
    const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    const label = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
    if (!groups.has(key)) groups.set(key, { key, label, items: [] });
    groups.get(key).items.push(event);
  }
  return [...groups.values()];
}

export default function Memories({ refreshTick, user, partner, showToast, chat = [] }) {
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
  const capsulePhotoRef = useRef(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoFilter, setPhotoFilter] = useState("all");
  const [photoView, setPhotoView] = useState(getInitialPhotoView);

  const togglePhotoView = useCallback(() => {
    setPhotoView((view) => {
      const next = view === "polaroid" ? "grid" : "polaroid";
      try {
        localStorage.setItem(PHOTO_VIEW_KEY, next);
      } catch {
        /* 忽略 */
      }
      return next;
    });
  }, []);
  const [slideshow, setSlideshow] = useState(false);
  const [timeline, setTimeline] = useState([]);
  const [capsules, setCapsules] = useState([]);
  const [capsuleForm, setCapsuleForm] = useState({
    title: "",
    content: "",
    unlockAt: "",
    photoFile: null,
    photoPreview: "",
  });
  const [capsuleBusy, setCapsuleBusy] = useState(false);
  const [tree, setTree] = useState(null);
  const [treeBusy, setTreeBusy] = useState(false);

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
  const loadTimeline = useCallback(async () => {
    try {
      const [photoData, diaryData, wishData, capsuleData] = await Promise.all([
        api("/api/photos"),
        api("/api/diaries"),
        api("/api/wishes"),
        api("/api/capsules"),
      ]);
      const events = [];
      for (const photo of photoData.items || []) {
        events.push({
          at: photo.createdAt,
          kind: "photo",
          title: photo.caption || "分享了一张照片",
          by: photo.authorName,
          photo,
        });
      }
      for (const diary of diaryData.items || []) {
        events.push({
          at: diary.createdAt,
          kind: "diary",
          title: diary.text,
          by: diary.authorName,
          mood: diary.mood,
        });
      }
      for (const wish of wishData.items || []) {
        if (wish.done && wish.doneAt) {
          events.push({
            at: wish.doneAt,
            kind: "wish",
            title: `完成了「${wish.title}」`,
            by: wish.doneByName || "我们",
          });
        }
      }
      for (const capsule of capsuleData.items || []) {
        if (capsule.unlocked) {
          events.push({
            at: capsule.unlockAt,
            kind: "capsule",
            title: `时间胶囊「${capsule.title}」解锁`,
            by: capsule.authorName,
          });
        }
      }
      events.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
      setTimeline(events.filter((event) => event.at && !Number.isNaN(new Date(event.at).getTime())));
    } catch (err) {
      showToast(err.message);
    }
  }, [showToast]);

  const loadCapsules = useCallback(async () => {
    try {
      const data = await api("/api/capsules");
      setCapsules(data.items || []);
    } catch (err) {
      showToast(err.message);
    }
  }, [showToast]);

  const loadTree = useCallback(async () => {
    try {
      const data = await api("/api/love-tree");
      setTree(data);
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
      if (section === "photos" || section === "studio") await loadPhotos();
      else if (section === "dates") await loadDates();
      else if (section === "wishes") await loadWishes();
      else if (section === "diaries") await loadDiaries();
      else if (section === "timeline") await loadTimeline();
      else if (section === "capsules") await loadCapsules();
      else if (section === "tree") await loadTree();
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [section, refreshTick, loadPhotos, loadDates, loadWishes, loadDiaries, loadTimeline, loadCapsules, loadTree]);

  useEffect(() => {
    if (!slideshow) return undefined;
    const timer = setInterval(() => {
      setLightbox((current) => {
        if (!current) return current;
        const list = photos;
        if (list.length === 0) return current;
        const index = list.findIndex((item) => String(item.id) === String(current.id));
        for (let step = 1; step <= list.length; step += 1) {
          const candidate = list[(index + step) % list.length];
          if (candidate.mediaType !== "video") return candidate;
        }
        return current;
      });
    }, 4000);
    return () => clearInterval(timer);
  }, [slideshow, photos]);

  // —— 照片 ——
  function setPendingFile(file) {
    if (!file) return;
    if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
      showToast("请选择图片或视频文件");
      return;
    }
    if (file.size > 200 * 1024 * 1024) {
      showToast("文件太大了（最大 200MB）");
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
    if (source === "camera") {
      if (canUseLiveCamera()) {
        setCameraOpen(true);
        return;
      }
      cameraInputRef.current?.click();
      return;
    }
    galleryInputRef.current?.click();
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
        body: {
          url: uploaded.url,
          caption: caption.trim(),
          mediaType: pending.file.type.startsWith("video/") ? "video" : "image",
        },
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
      setSlideshow(false);
      setLightbox(null);
      showToast("照片已删除");
      await loadPhotos();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function toggleFavorite(photo) {
    try {
      const data = await api(`/api/photos/${photo.id}`, {
        method: "PATCH",
        body: { favorite: !photo.favorite },
      });
      setPhotos((prev) =>
        prev.map((item) => (String(item.id) === String(photo.id) ? data.photo : item)),
      );
      setLightbox((prev) =>
        prev && String(prev.id) === String(photo.id) ? data.photo : prev,
      );
      setTimeline((prev) =>
        prev.map((event) =>
          event.photo && String(event.photo.id) === String(photo.id)
            ? { ...event, photo: data.photo }
            : event,
        ),
      );
    } catch (err) {
      showToast(err.message);
    }
  }

  function stepLightbox(direction) {
    setLightbox((current) => {
      if (!current || photos.length === 0) return current;
      const index = photos.findIndex((item) => String(item.id) === String(current.id));
      for (let step = 1; step <= photos.length; step += 1) {
        const nextIndex = (((index + direction * step) % photos.length) + photos.length) % photos.length;
        const candidate = photos[nextIndex];
        if (candidate.mediaType !== "video") return candidate;
      }
      return current;
    });
  }

  function closeLightbox() {
    setSlideshow(false);
    setLightbox(null);
  }

  // —— 时间胶囊 ——
  async function submitCapsule(event) {
    event.preventDefault();
    if (!capsuleForm.title.trim() || !capsuleForm.content.trim() || !capsuleForm.unlockAt) {
      showToast("请填写标题、内容和解锁时间");
      return;
    }
    const unlockAt = new Date(capsuleForm.unlockAt);
    if (Number.isNaN(unlockAt.getTime()) || unlockAt.getTime() < Date.now() + 60000) {
      showToast("解锁时间需要晚于现在（至少 1 分钟后）");
      return;
    }
    setCapsuleBusy(true);
    try {
      let photoUrl = null;
      if (capsuleForm.photoFile) {
        const form = new FormData();
        form.append("file", capsuleForm.photoFile, capsuleForm.photoFile.name || "capsule.jpg");
        const uploaded = await api("/api/upload", { method: "POST", form });
        photoUrl = uploaded.url;
      }
      await api("/api/capsules", {
        method: "POST",
        body: {
          title: capsuleForm.title.trim(),
          content: capsuleForm.content.trim(),
          unlockAt: unlockAt.toISOString(),
          photoUrl,
        },
      });
      if (capsuleForm.photoPreview) URL.revokeObjectURL(capsuleForm.photoPreview);
      setCapsuleForm({ title: "", content: "", unlockAt: "", photoFile: null, photoPreview: "" });
      showToast("时间胶囊已封存");
      await loadCapsules();
    } catch (err) {
      showToast(err.message);
    } finally {
      setCapsuleBusy(false);
    }
  }

  function onCapsulePhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("时间胶囊的照片只支持图片");
      return;
    }
    if (capsuleForm.photoPreview) URL.revokeObjectURL(capsuleForm.photoPreview);
    setCapsuleForm((prev) => ({
      ...prev,
      photoFile: file,
      photoPreview: URL.createObjectURL(file),
    }));
  }

  function cancelCapsulePhoto() {
    if (capsuleForm.photoPreview) URL.revokeObjectURL(capsuleForm.photoPreview);
    setCapsuleForm((prev) => ({ ...prev, photoFile: null, photoPreview: "" }));
  }

  async function deleteCapsule(capsule) {
    try {
      await api(`/api/capsules/${capsule.id}`, { method: "DELETE" });
      showToast("时间胶囊已删除");
      await loadCapsules();
    } catch (err) {
      showToast(err.message);
    }
  }

  // —— 爱情树 ——
  async function waterTree() {
    if (treeBusy || tree?.wateredByMeToday) return;
    setTreeBusy(true);
    try {
      const data = await api("/api/love-tree/water", { method: "POST" });
      setTree(data);
      showToast("浇了水，小树又长大了一点");
    } catch (err) {
      showToast(err.message);
    } finally {
      setTreeBusy(false);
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
  const visiblePhotos =
    photoFilter === "favorite" ? photos.filter((item) => item.favorite) : photos;
  const minUnlock = localDateTimeInput(new Date(Date.now() + 60000));

  function anniversaryLabel(item) {
    if (item.kind === "together") {
      return item.years > 0 ? `在一起 ${item.years} 周年` : "在一起纪念日";
    }
    return item.title;
  }


  const coverPhoto = photos.find((photo) => photo.mediaType !== "video") || photos[0] || null;
  const todayLove = todayQuote();
  const celebrating = upcoming.some((item) => item.next.days === 0);
  return (
    <div className="memories-page">
      {celebrating && (
        <div className="celebrate" aria-hidden="true">
          {Array.from({ length: 12 }).map((_, i) => (
            <span
              key={i}
              className="confetti-piece"
              style={{
                left: `${4 + i * 8}%`,
                animationDelay: `${(i % 4) * 0.22}s`,
                background: ["#f472b6", "#fb923c", "#a78bfa", "#facc15", "#34d399"][i % 5],
              }}
            />
          ))}
        </div>
      )}
      <div className="memories-hero">
        <div className="together-card">
          {coverPhoto && (
            <>
              <div
                className="together-cover"
                style={{ backgroundImage: `url(${mediaUrl(coverPhoto.url)})` }}
                aria-hidden="true"
              />
              <div className="together-cover-shade" aria-hidden="true" />
            </>
          )}
          <div className="couple-avatars" aria-hidden="true">
            <span className="couple-avatar mine">{user?.name?.slice(-1) || "我"}</span>
            <span className="couple-heart">💞</span>
            <span className="couple-avatar partner">{partner?.name?.slice(-1) || "TA"}</span>
          </div>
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
          <div className="together-names">
            {user?.name || "我"} <span aria-hidden="true">❤</span> {partner?.name || "等 TA 来"}
          </div>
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

      <figure className="love-quote">
        <span className="love-quote-mark" aria-hidden="true">“</span>
        <blockquote>{todayLove}</blockquote>
        <figcaption>今日情话 · {formatDateCN(todayDateText())}</figcaption>
      </figure>

      <div className="section-tabs" role="tablist" aria-label="回忆分类">
        {[
          ["photos", "📸 相册"],
          ["studio", "🎨 同款"],
          ["dates", "📅 纪念日"],
          ["wishes", "✨ 一起做的事"],
          ["diaries", "📖 日记"],
          ["timeline", "🕰️ 时光轴"],
          ["capsules", "💌 时间胶囊"],
          ["tree", "🌳 爱情树"],
          ["weekly", "📰 周报"],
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

      {section === "studio" && (
        <Suspense fallback={<div className="tab-loading" role="status">加载中…</div>}>
          <LoveStudio
            photos={photos}
            user={user}
            partner={partner}
            togetherDays={togetherDays}
            together={together}
            onPublished={loadPhotos}
            showToast={showToast}
            onOpenAlbum={() => setSection("photos")}
          />
        </Suspense>
      )}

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
              <div className="photo-filter">
                <button
                  type="button"
                  className={`btn small ${photoFilter === "all" ? "primary" : ""}`}
                  onClick={() => setPhotoFilter("all")}
                >
                  全部
                </button>
                <button
                  type="button"
                  className={`btn small ${photoFilter === "favorite" ? "primary" : ""}`}
                  onClick={() => setPhotoFilter("favorite")}
                >
                  ★ 收藏
                </button>
              </div>
            </div>
            <div className="photo-bar">
              <span className="meta">拍下此刻，第一时间分享给 TA · 共 {photos.length} 张</span>
              <button
                type="button"
                className="btn small photo-view-btn"
                onClick={togglePhotoView}
                aria-label={photoView === "polaroid" ? "切换为网格视图" : "切换为拍立得视图"}
                title={photoView === "polaroid" ? "切换为网格视图" : "切换为拍立得视图"}
              >
                {photoView === "polaroid" ? "▦ 网格" : "📷 拍立得"}
              </button>
            </div>
          </div>
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={onFileChosen}
          />
          <input ref={galleryInputRef} type="file" accept="image/*,video/*" hidden onChange={onFileChosen} />

          {pending && (
            <div className="pending-photo">
              {pending.file.type.startsWith("video/") ? (
                <video src={pending.preview} controls playsInline muted />
              ) : (
                <img src={pending.preview} alt="待分享照片" />
              )}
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
                    : "还没有照片。点「拍照」或「从相册选」，分享第一张属于你们的照片或视频吧。"}
              </p>
              {!isNativeApp() && (
                <p className="muted small-text">
                  {canUseLiveCamera()
                    ? "当前是 HTTPS 连接：点「拍照」会在应用内打开相机，可切换前后摄像头；也可以从相册选照片或视频。"
                    : "手机浏览器里「拍照」会调起系统相机，桌面端选择文件；需要应用内实时取景、视频通话或系统通知，请使用 HTTPS 地址 https://couple.ppcat.online。"}
                </p>
              )}
            </div>
          ) : (
            <>
              {visiblePhotos.length === 0 ? (
                <div className="empty-line">
                  还没有收藏的照片。点照片右上角的 ☆ 收藏喜欢的照片吧。
                </div>
              ) : (
                <div className={`photo-grid ${photoView === "polaroid" ? "polaroid" : ""}`}>
                  {visiblePhotos.map((photo) => (
                    <div
                      key={photo.id}
                      className="photo-card"
                      role="button"
                      tabIndex={0}
                      onClick={() => setLightbox(photo)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") setLightbox(photo);
                      }}
                    >
                      {photo.mediaType === "video" ? (
                        <video
                          className="photo-video"
                          src={mediaUrl(photo.url)}
                          muted
                          playsInline
                          preload="metadata"
                        />
                      ) : (
                        <img
                          src={mediaUrl(photo.url)}
                          alt={photo.caption || "我们的照片"}
                          loading="lazy"
                        />
                      )}
                      {photo.mediaType === "video" && (
                        <span className="photo-video-badge" aria-hidden="true">▶</span>
                      )}
                      {photo.caption && <span className="photo-caption">{photo.caption}</span>}
                      <span className="photo-meta">
                        {photo.authorName} · {formatDateTime(photo.createdAt)}
                      </span>
                      <button
                        type="button"
                        className={`photo-star ${photo.favorite ? "active" : ""}`}
                        aria-label={photo.favorite ? "取消收藏" : "收藏"}
                        title={photo.favorite ? "取消收藏" : "收藏"}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleFavorite(photo);
                        }}
                      >
                        {photo.favorite ? "★" : "☆"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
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

      {section === "timeline" && (
        <section className="panel memory-panel">
          <div className="panel-title-row">
            <h3>我们的时光轴</h3>
            <span className="meta">照片、日记、完成的愿望、解锁的时间胶囊都汇聚在这里</span>
          </div>
          {loading && timeline.length === 0 ? (
            <div className="empty-line">加载中…</div>
          ) : timeline.length === 0 ? (
            <div className="memory-empty">
              <div className="memory-empty-icon">🕰️</div>
              <p>还没有回忆。拍一张照片、写一篇日记或完成一件事，这里就会留下记录。</p>
            </div>
          ) : (
            <div className="timeline">
              {groupTimeline(timeline).map((group) => (
                <div className="timeline-day" key={group.key}>
                  <div className="timeline-date">{group.label}</div>
                  <ul className="timeline-items">
                    {group.items.map((event, index) => (
                      <li key={`${group.key}-${index}`} className={`timeline-item kind-${event.kind}`}>
                        <span className="timeline-icon" aria-hidden="true">
                          {event.kind === "photo"
                            ? "📸"
                            : event.kind === "diary"
                              ? event.mood || "📖"
                              : event.kind === "wish"
                                ? "✨"
                                : "💌"}
                        </span>
                        <div className="timeline-body">
                          <div className="timeline-title">
                            {event.kind === "diary" ? event.title.slice(0, 120) : event.title}
                          </div>
                          <div className="timeline-meta">
                            {event.by}
                            {event.kind === "photo"
                              ? " · 分享了照片"
                              : event.kind === "diary"
                                ? " · 写了日记"
                                : ""}{" "}
                            · {formatDateTime(event.at)}
                          </div>
                          {event.kind === "photo" &&
                            event.photo &&
                            (event.photo.mediaType === "video" ? (
                              <video
                                className="timeline-thumb"
                                src={mediaUrl(event.photo.url)}
                                muted
                                playsInline
                                preload="metadata"
                              />
                            ) : (
                              <img
                                className="timeline-thumb"
                                src={mediaUrl(event.photo.url)}
                                alt={event.photo.caption || "照片"}
                                loading="lazy"
                                onClick={() => setLightbox(event.photo)}
                              />
                            ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {section === "capsules" && (
        <section className="panel memory-panel">
          <h3>写给未来 / 写给 TA 的时间胶囊</h3>
          <p className="muted small-text">
            封存一段话或一张照片，到解锁时间之前对方看不到内容。解锁当天双方都会收到提醒。
          </p>
          <form className="capsule-form" onSubmit={submitCapsule}>
            <input
              type="text"
              maxLength={60}
              placeholder="标题（例如：一周年快乐、下次吵架再看）"
              value={capsuleForm.title}
              onChange={(event) => setCapsuleForm({ ...capsuleForm, title: event.target.value })}
            />
            <textarea
              rows={3}
              maxLength={2000}
              placeholder="写点什么…（对方在解锁时间前看不到）"
              value={capsuleForm.content}
              onChange={(event) => setCapsuleForm({ ...capsuleForm, content: event.target.value })}
            />
            <div className="capsule-row">
              <label className="capsule-time">
                解锁时间
                <input
                  type="datetime-local"
                  value={capsuleForm.unlockAt}
                  min={minUnlock}
                  onChange={(event) =>
                    setCapsuleForm({ ...capsuleForm, unlockAt: event.target.value })
                  }
                />
              </label>
              <input
                ref={capsulePhotoRef}
                type="file"
                accept="image/*"
                hidden
                onChange={onCapsulePhoto}
              />
              <button
                type="button"
                className="btn small"
                onClick={() => capsulePhotoRef.current?.click()}
              >
                附一张照片（可选）
              </button>
              {capsuleForm.photoPreview && (
                <span className="capsule-photo-preview">
                  <img src={capsuleForm.photoPreview} alt="胶囊照片预览" />
                  <button type="button" className="btn ghost small" onClick={cancelCapsulePhoto}>
                    移除
                  </button>
                </span>
              )}
            </div>
            <div className="capsule-actions">
              <button type="submit" className="btn primary" disabled={capsuleBusy}>
                {capsuleBusy ? "封存中…" : "封存时间胶囊"}
              </button>
            </div>
          </form>

          {capsules.length === 0 ? (
            <div className="memory-empty">
              <div className="memory-empty-icon">💌</div>
              <p>还没有时间胶囊。写一封给未来或给 TA 的信吧。</p>
            </div>
          ) : (
            <ul className="capsule-list">
              {capsules.map((capsule) => (
                <li
                  key={capsule.id}
                  className={`capsule-card ${capsule.unlocked ? "unlocked" : "sealed"}`}
                >
                  <div className="capsule-head">
                    <div>
                      <div className="capsule-title">
                        {capsule.unlocked ? "🔓 " : "🔒 "}
                        {capsule.title}
                      </div>
                      <div className="capsule-meta">
                        {capsule.authorName} 封存 · 解锁时间 {formatDateTime(capsule.unlockAt)} ·{" "}
                        {capsule.unlocked ? "已解锁" : `还有 ${timeUntil(capsule.unlockAt)}`}
                      </div>
                    </div>
                    {capsule.mine && (
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => deleteCapsule(capsule)}
                      >
                        删除
                      </button>
                    )}
                  </div>
                  {capsule.locked ? (
                    <p className="capsule-locked">内容已封存，到解锁时间后双方才能看到。</p>
                  ) : (
                    <>
                      <p className="capsule-content">{capsule.content}</p>
                      {capsule.photoUrl && (
                        <img
                          className="capsule-photo"
                          src={mediaUrl(capsule.photoUrl)}
                          alt="时间胶囊照片"
                          loading="lazy"
                        />
                      )}
                      {capsule.mine && !capsule.unlocked && (
                        <p className="muted small-text">
                          这是你封存的内容；对方在解锁前看不到。
                        </p>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {section === "weekly" && (
        <Suspense fallback={<div className="tab-loading" role="status">加载中…</div>}>
          <Weekly chat={chat} user={user} partner={partner} showToast={showToast} onClose={() => setSection("photos")} />
        </Suspense>
      )}

      {section === "tree" && (
        <section className="panel memory-panel">
          {tree ? (
            <div className="love-tree">
              <div className="tree-visual" aria-hidden="true">
                <div className="tree-emoji">{tree.stage?.emoji || "🌱"}</div>
                <div className="tree-stage">{tree.stage?.name || "种子"}</div>
              </div>
              <div className="tree-info">
                <h3>我们的爱情树</h3>
                <p className="muted">
                  每天每人都可以浇一次水（+8 成长值），两个人一起把它养大；浇水记录会一直保留。
                </p>
                <div className="tree-progress">
                  <div className="tree-progress-label">
                    <span>成长值 {tree.growth}</span>
                    <span>
                      {tree.stage?.nextAt
                        ? `下一阶段「${tree.stage.nextName}」还差 ${Math.max(0, tree.stage.nextAt - tree.growth)}`
                        : "已长成，开花结果 🌸"}
                    </span>
                  </div>
                  <div className="progress">
                    <div
                      className="progress-bar"
                      style={{
                        width: tree.stage?.nextAt
                          ? `${Math.min(
                              100,
                              Math.max(
                                0,
                                Math.round(
                                  ((tree.growth - (tree.stage?.min ?? 0)) /
                                    (tree.stage.nextAt - (tree.stage?.min ?? 0))) *
                                    100,
                                ),
                              ),
                            )}%`
                          : "100%",
                      }}
                    />
                  </div>
                </div>
                <div className="tree-stats">
                  <span>💧 总浇水 {tree.waterCount} 次</span>
                  <span>📅 一起照顾 {tree.days} 天</span>
                  <span>
                    🌱 今天：
                    {tree.waterersToday?.length
                      ? `${tree.waterersToday.map((item) => item.name).join("、")} 浇过水`
                      : "还没有人浇水"}
                  </span>
                </div>
                <div className="tree-actions">
                  <button
                    type="button"
                    className="btn primary"
                    onClick={waterTree}
                    disabled={tree.wateredByMeToday || treeBusy}
                  >
                    {tree.wateredByMeToday
                      ? "今天已浇水，明天再来"
                      : treeBusy
                        ? "浇水…"
                        : "💧 浇水 +8"}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="empty-line">加载中…</div>
          )}
        </section>
      )}

      {cameraOpen && (
        <CameraModal
          title="拍照分享"
          onCapture={(file) => {
            setCameraOpen(false);
            setPendingFile(file);
          }}
          onClose={() => setCameraOpen(false)}
        />
      )}

      {lightbox && (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="查看照片"
          onClick={closeLightbox}
        >
          <div className="lightbox-inner" onClick={(event) => event.stopPropagation()}>
            {lightbox.mediaType === "video" ? (
              <video
                className="lightbox-media"
                src={mediaUrl(lightbox.url)}
                controls
                playsInline
                autoPlay
              />
            ) : (
              <img src={mediaUrl(lightbox.url)} alt={lightbox.caption || "我们的照片"} />
            )}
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
                <button
                  type="button"
                  className={`btn small ${lightbox.favorite ? "primary" : ""}`}
                  onClick={() => toggleFavorite(lightbox)}
                >
                  {lightbox.favorite ? "★ 已收藏" : "☆ 收藏"}
                </button>
                {lightbox.authorId === user.id && (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => deletePhoto(lightbox)}
                  >
                    删除
                  </button>
                )}
                <button type="button" className="btn ghost small" onClick={closeLightbox}>
                  关闭
                </button>
              </div>
            </div>
            <div className="lightbox-nav">
              <button type="button" className="btn small" onClick={() => stepLightbox(-1)}>
                ◀ 上一张
              </button>
              <button
                type="button"
                className="btn small"
                onClick={() => setSlideshow((value) => !value)}
              >
                {slideshow ? "⏸ 停止幻灯片" : "▶ 播放幻灯片"}
              </button>
              <button type="button" className="btn small" onClick={() => stepLightbox(1)}>
                下一张 ▶
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
