// SPDX-License-Identifier: AGPL-3.0-only
// 回忆模块：共享相册（拍照分享）、纪念日、一起做的事、情侣日记
import { query } from "./db.mjs";
import { authMiddleware } from "./auth.mjs";
import { notifyAll, isUserOnline } from "./ws.mjs";
import { notifyPartner } from "./push.mjs";

function cleanText(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim();
}

function isValidDateText(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function mapPhoto(row) {
  return {
    id: row.id,
    url: row.url,
    caption: row.caption,
    authorId: row.author_id,
    authorName: row.author_name,
    favorite: Boolean(row.favorite),
    mediaType: row.media_type || "image",
    createdAt: row.created_at,
    likeCount: Number(row.like_count || 0),
    likedByMe: Boolean(row.liked_by_me),
    commentCount: Number(row.comment_count || 0),
  };
}

function mapPhotoComment(row) {
  return {
    id: Number(row.id),
    photoId: Number(row.photo_id),
    authorId: row.author_id,
    authorName: row.author_name,
    text: row.text,
    createdAt: row.created_at,
  };
}

async function notifyOfflinePartner(userId, payload) {
  try {
    const partner = await query(
      "select id from users where id <> $1 order by created_at asc limit 1",
      [userId],
    );
    const partnerId = partner.rows[0]?.id;
    if (partnerId && !isUserOnline(partnerId)) await notifyPartner(userId, payload);
  } catch {
    /* 推送失败不影响主流程 */
  }
}

function mapDate(row) {
  return {
    id: row.id,
    title: row.title,
    date: row.date_text,
    kind: row.kind,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

function mapWish(row) {
  return {
    id: row.id,
    title: row.title,
    done: row.done,
    doneBy: row.done_by,
    doneByName: row.done_by_name,
    doneAt: row.done_at,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
  };
}

function mapDiary(row) {
  return {
    id: row.id,
    authorId: row.author_id,
    authorName: row.author_name,
    mood: row.mood,
    text: row.text,
    createdAt: row.created_at,
  };
}

// $1 = 当前查看者（用于 likedByMe）；无查看者时传 null
const PHOTO_SELECT = `select p.id, p.url, p.caption, p.author_id, p.created_at, p.favorite, p.media_type, u.name as author_name,
    (select count(*)::int from photo_likes l where l.photo_id = p.id) as like_count,
    exists(select 1 from photo_likes l where l.photo_id = p.id and l.user_id = $1) as liked_by_me,
    (select count(*)::int from photo_comments c where c.photo_id = p.id) as comment_count
  from photos p join users u on u.id = p.author_id`;

async function fetchPhoto(id, viewerId = null) {
  const r = await query(`${PHOTO_SELECT} where p.id = $2`, [viewerId, id]);
  return r.rows[0] ? mapPhoto(r.rows[0]) : null;
}

async function fetchDate(id) {
  const r = await query("select * from couple_dates where id = $1", [id]);
  return r.rows[0] ? mapDate(r.rows[0]) : null;
}

const WISH_SELECT = `select w.id, w.title, w.done, w.done_by, w.done_at, w.created_by, w.created_at,
    du.name as done_by_name, cu.name as created_by_name
  from wishes w
  left join users du on du.id = w.done_by
  left join users cu on cu.id = w.created_by`;

async function fetchWish(id) {
  const r = await query(`${WISH_SELECT} where w.id = $1`, [id]);
  return r.rows[0] ? mapWish(r.rows[0]) : null;
}

export function registerMemoryRoutes(app, { asyncRoute }) {
  // —— 共享相册 ——
  app.get(
    "/api/photos",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const r = await query(`${PHOTO_SELECT} order by p.id desc limit 300`, [req.user.id]);
      res.json({ items: r.rows.map(mapPhoto) });
    }),
  );

  app.post(
    "/api/photos",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const { url, caption } = req.body || {};
      if (typeof url !== "string" || !/^\/uploads\/[A-Za-z0-9._-]+$/.test(url)) {
        res.status(400).json({ error: "请先上传照片" });
        return;
      }
      const text = cleanText(caption).slice(0, 200) || null;
      const mediaType =
        (req.body || {}).mediaType === "video" ||
        /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(url)
          ? "video"
          : "image";
      const r = await query(
        "insert into photos(url, caption, author_id, media_type) values($1, $2, $3, $4) returning id",
        [url, text, req.user.id, mediaType],
      );
      const photo = await fetchPhoto(r.rows[0].id, req.user.id);
      notifyAll({ type: "photo:new", photo });
      notifyOfflinePartner(req.user.id, {
        title: "双人小窝 · 新照片",
        body: text ? `${req.user.name}：${text}` : `${req.user.name} 分享了一张新照片`,
        url: "/",
        tag: `photo-${photo.id}`,
      });
      res.json({ photo });
    }),
  );

  app.patch(
    "/api/photos/:id",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const id = Number(req.params.id);
      const favorite = Boolean((req.body || {}).favorite);
      const r = await query("update photos set favorite = $1 where id = $2 returning id", [
        favorite,
        id,
      ]);
      if (r.rowCount === 0) {
        res.status(404).json({ error: "照片不存在" });
        return;
      }
      const photo = await fetchPhoto(id, req.user.id);
      notifyAll({ type: "couple:changed", scope: "photos" });
      res.json({ photo });
    }),
  );

  app.delete(
    "/api/photos/:id",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const id = Number(req.params.id);
      const r = await query("select id, author_id from photos where id = $1", [id]);
      if (r.rowCount === 0) {
        res.status(404).json({ error: "照片不存在" });
        return;
      }
      if (r.rows[0].author_id !== req.user.id) {
        res.status(403).json({ error: "只能删除自己分享的照片" });
        return;
      }
      await query("delete from photos where id = $1", [id]);
      notifyAll({ type: "photo:removed", id });
      res.json({ ok: true });
    }),
  );

  // —— 同款作品的喜欢（两人各自可点）与留言（周期 014） ——
  app.post(
    "/api/photos/:id/like",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "作品编号不对" });
        return;
      }
      const exists = await query("select id from photos where id = $1", [id]);
      if (exists.rowCount === 0) {
        res.status(404).json({ error: "作品不存在了" });
        return;
      }
      const mine = await query("select 1 from photo_likes where photo_id = $1 and user_id = $2", [id, req.user.id]);
      let liked;
      if (mine.rowCount) {
        await query("delete from photo_likes where photo_id = $1 and user_id = $2", [id, req.user.id]);
        liked = false;
      } else {
        await query(
          "insert into photo_likes(photo_id, user_id) values($1, $2) on conflict (photo_id, user_id) do nothing",
          [id, req.user.id],
        );
        liked = true;
      }
      const cnt = await query("select count(*)::int as c from photo_likes where photo_id = $1", [id]);
      const likeCount = cnt.rows[0].c;
      notifyAll({ type: "photo:like", photoId: id, likeCount, liked, by: req.user.id });
      res.json({ likedByMe: liked, likeCount });
    }),
  );

  app.get(
    "/api/photos/:id/comments",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "作品编号不对" });
        return;
      }
      const r = await query(
        `select c.id, c.photo_id, c.author_id, c.text, c.created_at, u.name as author_name
         from photo_comments c join users u on u.id = c.author_id
         where c.photo_id = $1 order by c.id asc limit 100`,
        [id],
      );
      res.json({ items: r.rows.map(mapPhotoComment) });
    }),
  );

  app.post(
    "/api/photos/:id/comments",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "作品编号不对" });
        return;
      }
      const text = cleanText((req.body || {}).text).slice(0, 200);
      if (text.length < 1) {
        res.status(400).json({ error: "写句话再留言吧" });
        return;
      }
      const exists = await query("select id from photos where id = $1", [id]);
      if (exists.rowCount === 0) {
        res.status(404).json({ error: "作品不存在了" });
        return;
      }
      const ins = await query(
        "insert into photo_comments(photo_id, author_id, text) values($1, $2, $3) returning id",
        [id, req.user.id, text],
      );
      const cr = await query(
        `select c.id, c.photo_id, c.author_id, c.text, c.created_at, u.name as author_name
         from photo_comments c join users u on u.id = c.author_id where c.id = $1`,
        [ins.rows[0].id],
      );
      const comment = mapPhotoComment(cr.rows[0]);
      const cnt = await query("select count(*)::int as c from photo_comments where photo_id = $1", [id]);
      notifyAll({ type: "photo:comment", photoId: id, comment });
      res.json({ comment, commentCount: cnt.rows[0].c });
    }),
  );

  // —— 纪念日 / 在一起的第一天 ——
  app.get(
    "/api/couple/dates",
    authMiddleware,
    asyncRoute(async (_req, res) => {
      const r = await query(
        "select * from couple_dates order by case when kind = 'together' then 0 else 1 end, id asc",
      );
      res.json({ items: r.rows.map(mapDate) });
    }),
  );

  app.post(
    "/api/couple/dates",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const body = req.body || {};
      const kind = ["together", "birthday", "custom"].includes(body.kind) ? body.kind : "custom";
      const date = String(body.date || "").trim();
      if (!isValidDateText(date)) {
        res.status(400).json({ error: "请选择有效的日期" });
        return;
      }
      const defaultTitle = kind === "together" ? "在一起的第一天" : kind === "birthday" ? "生日" : "";
      const title = cleanText(body.title).slice(0, 60) || defaultTitle;
      if (!title) {
        res.status(400).json({ error: "请填写纪念日名称" });
        return;
      }
      if (kind === "together") {
        const existing = await query(
          "select id from couple_dates where kind = 'together' order by id asc limit 1",
        );
        if (existing.rowCount > 0) {
          await query("update couple_dates set title = $1, date_text = $2 where id = $3", [
            title,
            date,
            existing.rows[0].id,
          ]);
          const item = await fetchDate(existing.rows[0].id);
          notifyAll({ type: "couple:changed", scope: "dates" });
          res.json({ item });
          return;
        }
      }
      const r = await query(
        "insert into couple_dates(title, date_text, kind, created_by) values($1, $2, $3, $4) returning id",
        [title, date, kind, req.user.id],
      );
      const item = await fetchDate(r.rows[0].id);
      notifyAll({ type: "couple:changed", scope: "dates" });
      res.json({ item });
    }),
  );

  app.delete(
    "/api/couple/dates/:id",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const id = Number(req.params.id);
      await query("delete from couple_dates where id = $1", [id]);
      notifyAll({ type: "couple:changed", scope: "dates" });
      res.json({ ok: true });
    }),
  );

  // —— 一起做的事（愿望清单） ——
  app.get(
    "/api/wishes",
    authMiddleware,
    asyncRoute(async (_req, res) => {
      const r = await query(`${WISH_SELECT} order by w.done asc, w.id desc limit 500`);
      res.json({ items: r.rows.map(mapWish) });
    }),
  );

  app.post(
    "/api/wishes",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const title = cleanText((req.body || {}).title).slice(0, 80);
      if (!title) {
        res.status(400).json({ error: "请写下一件想一起做的事" });
        return;
      }
      const r = await query("insert into wishes(title, created_by) values($1, $2) returning id", [
        title,
        req.user.id,
      ]);
      const item = await fetchWish(r.rows[0].id);
      notifyAll({ type: "couple:changed", scope: "wishes" });
      res.json({ item });
    }),
  );

  app.patch(
    "/api/wishes/:id",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const id = Number(req.params.id);
      const done = Boolean((req.body || {}).done);
      const r = await query(
        "update wishes set done = $1, done_by = $2, done_at = $3 where id = $4 returning id",
        [done, done ? req.user.id : null, done ? new Date() : null, id],
      );
      if (r.rowCount === 0) {
        res.status(404).json({ error: "愿望不存在" });
        return;
      }
      const item = await fetchWish(id);
      notifyAll({ type: "couple:changed", scope: "wishes" });
      if (done) {
        notifyOfflinePartner(req.user.id, {
          title: "双人小窝 · 一起做的事",
          body: `${req.user.name} 完成了「${item.title}」`,
          url: "/",
          tag: "wish",
        });
      }
      res.json({ item });
    }),
  );

  app.delete(
    "/api/wishes/:id",
    authMiddleware,
    asyncRoute(async (req, res) => {
      await query("delete from wishes where id = $1", [Number(req.params.id)]);
      notifyAll({ type: "couple:changed", scope: "wishes" });
      res.json({ ok: true });
    }),
  );

  // —— 情侣日记 ——
  app.get(
    "/api/diaries",
    authMiddleware,
    asyncRoute(async (_req, res) => {
      const r = await query(
        `select d.id, d.author_id, d.mood, d.text, d.created_at, u.name as author_name
         from diaries d join users u on u.id = d.author_id order by d.id desc limit 300`,
      );
      res.json({ items: r.rows.map(mapDiary) });
    }),
  );

  app.post(
    "/api/diaries",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const body = req.body || {};
      const mood = cleanText(body.mood).slice(0, 8) || "😊";
      const text = cleanText(body.text).slice(0, 2000);
      if (!text) {
        res.status(400).json({ error: "写点什么再保存吧" });
        return;
      }
      const r = await query(
        "insert into diaries(author_id, mood, text) values($1, $2, $3) returning id, created_at",
        [req.user.id, mood, text],
      );
      const item = {
        id: r.rows[0].id,
        authorId: req.user.id,
        authorName: req.user.name,
        mood,
        text,
        createdAt: r.rows[0].created_at,
      };
      notifyAll({ type: "couple:changed", scope: "diaries" });
      notifyOfflinePartner(req.user.id, {
        title: "双人小窝 · 日记",
        body: `${req.user.name} 写了今天的日记`,
        url: "/",
        tag: "diary",
      });
      res.json({ item });
    }),
  );

  app.delete(
    "/api/diaries/:id",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const id = Number(req.params.id);
      const r = await query("select id, author_id from diaries where id = $1", [id]);
      if (r.rowCount === 0) {
        res.status(404).json({ error: "日记不存在" });
        return;
      }
      if (r.rows[0].author_id !== req.user.id) {
        res.status(403).json({ error: "只能删除自己的日记" });
        return;
      }
      await query("delete from diaries where id = $1", [id]);
      notifyAll({ type: "couple:changed", scope: "diaries" });
      res.json({ ok: true });
    }),
  );
}
