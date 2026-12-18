// SPDX-License-Identifier: AGPL-3.0-only
// 扩展模块：时间胶囊、每日一问、抽活动卡、爱情树、Web Push 订阅
import { query } from "./db.mjs";
import { authMiddleware } from "./auth.mjs";
import { notifyAll } from "./ws.mjs";
import {
  isPushConfigured,
  getVapidPublicKey,
  saveSubscription,
  removeSubscription,
  sendPushToUser,
} from "./push.mjs";

function cleanText(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim();
}

function localDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// —— 每日一问 ——
const DAILY_QUESTIONS = [
  "如果只能和对方去一个城市生活一年，你们会选哪里？",
  "第一次见面时，你对 TA 的第一印象是什么？",
  "对方做过哪件小事让你特别心动？",
  "你们最想一起完成的一件疯狂的事是什么？",
  "如果明天放假一天，你们最想怎么过？",
  "你觉得对方最可爱的表情是什么？",
  "你们第一次一起吃饭吃的是什么？",
  "对方身上你最佩服的一个优点是什么？",
  "如果只能给对方做一顿饭，你会做什么？",
  "你们最想养一只什么宠物？起什么名字？",
  "最近一次被对方逗笑是什么时候？",
  "你们最想一起看的一场演唱会/演出是谁的？",
  "如果中了五百万，第一件事会一起做什么？",
  "你觉得你们最像的地方是什么？",
  "对方说什么话最能让你安心？",
  "你们最想一起去哪里看日出或日落？",
  "十年后的某一天，你们希望自己在哪里、在做什么？",
  "你觉得对方最需要被照顾的时候是什么时候？",
  "最近有什么想对对方说但还没说的谢谢？",
  "你们之间有什么只有彼此懂的暗号或梗？",
  "如果一起开一家小店，你们想开什么店？",
  "对方做了什么会让你觉得“有 TA 真好”？",
  "你们最想一起学的一项新技能是什么？",
  "如果能回到在一起的第一天，你想对那时的自己说什么？",
  "你最喜欢对方笑起来的样子，还是认真做事的样子？",
  "你们最想一起度过的一个节日是什么？怎么过？",
  "对方哪个习惯影响了你？",
  "如果给你们的爱情起一个名字，会叫什么？",
  "你们最想一起拍一张什么样的合照？",
  "今天你最想对对方说的一句话是什么？",
];

function dayNumber(dateStr) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86400000);
}

function questionIndexForDate(dateStr) {
  const n = DAILY_QUESTIONS.length;
  return ((dayNumber(dateStr) % n) + n) % n;
}

async function dailyState(userId) {
  const today = localDateStr();
  const index = questionIndexForDate(today);
  const rows = (
    await query(
      `select a.user_id, a.answer, u.name as author_name
       from daily_answers a join users u on u.id = a.user_id
       where a.question_date = $1`,
      [today],
    )
  ).rows;
  const mine = rows.find((r) => r.user_id === userId);
  const partner = rows.find((r) => r.user_id !== userId);
  return {
    date: today,
    index,
    question: DAILY_QUESTIONS[index],
    myAnswer: mine?.answer || null,
    partnerAnswered: Boolean(partner),
    partnerAnswer: mine ? partner?.answer || null : null,
    partnerName: partner?.author_name || null,
  };
}

// —— 活动卡 ——
const ACTIVITIES = {
  home: [
    { id: "home-01", title: "一起做一顿饭", hint: "从买菜开始，不许点外卖" },
    { id: "home-02", title: "在家看一部老电影", hint: "猜拳选片，谁都不许中途看手机" },
    { id: "home-03", title: "一起拼完一幅拼图", hint: "放点背景音乐，慢慢来" },
    { id: "home-04", title: "互相画一张对方的肖像", hint: "画得像不像不重要，开心最重要" },
    { id: "home-05", title: "一起做一次甜点", hint: "失败了也要一起吃完" },
    { id: "home-06", title: "躺着聊 30 分钟不看手机", hint: "从“最近最开心的一件事”开始" },
    { id: "home-07", title: "给对方按摩 10 分钟", hint: "可以轮着来" },
    { id: "home-08", title: "一起整理一遍相册", hint: "挑出最喜欢的 10 张" },
    { id: "home-09", title: "交换手机壁纸一天", hint: "互相挑一张照片设成壁纸" },
    { id: "home-10", title: "一起玩一局桌游或卡牌", hint: "输的人负责洗碗" },
    { id: "home-11", title: "一起录一段互相介绍对方的视频", hint: "三分钟后回看，会笑出声" },
    { id: "home-12", title: "模仿对方的一天", hint: "学对方说话和走路，看看谁最像" },
  ],
  outdoor: [
    { id: "outdoor-01", title: "去公园散步", hint: "不带耳机，聊到哪算哪" },
    { id: "outdoor-02", title: "看一场日落", hint: "提前查好日落时间，提前 20 分钟到" },
    { id: "outdoor-03", title: "逛一次菜市场", hint: "买一样没吃过的食材回家试做" },
    { id: "outdoor-04", title: "去海边捡贝壳", hint: "如果附近没有海，就找一条河边或湖边" },
    { id: "outdoor-05", title: "坐一班没坐过的公交到终点", hint: "路上拍三张照片" },
    { id: "outdoor-06", title: "逛书店，各挑一本书交换", hint: "看完要聊感想" },
    { id: "outdoor-07", title: "夜跑 3 公里", hint: "配速随意，重在一起出门" },
    { id: "outdoor-08", title: "去一家没去过的咖啡馆", hint: "各点一杯不常喝的" },
    { id: "outdoor-09", title: "拍一组双人合照", hint: "定好一个主题，比如“同款表情”" },
    { id: "outdoor-10", title: "去一次游乐园或夜市", hint: "至少玩一个以前没玩过的项目" },
    { id: "outdoor-11", title: "看一场现场演出或电影", hint: "提前选好场次，当作约会" },
    { id: "outdoor-12", title: "早起去爬一座不高的山", hint: "带上水和一点吃的，看一次日出" },
  ],
};

function mapActivity(row) {
  return {
    id: row.id,
    activityId: row.activity_id,
    pile: row.pile,
    title: row.title,
    favorite: row.favorite,
    userId: row.user_id,
    userName: row.user_name || null,
    createdAt: row.created_at,
  };
}

// —— 爱情树 ——
const TREE_STAGES = [
  { min: 0, name: "种子", emoji: "💗" },
  { min: 32, name: "嫩芽", emoji: "🌱" },
  { min: 96, name: "小树苗", emoji: "🪴" },
  { min: 200, name: "小树", emoji: "🌳" },
  { min: 400, name: "大树", emoji: "🌳" },
  { min: 700, name: "开花结果", emoji: "🌸" },
];

function treeStage(growth) {
  let index = 0;
  for (let i = 0; i < TREE_STAGES.length; i++) {
    if (growth >= TREE_STAGES[i].min) index = i;
  }
  const stage = TREE_STAGES[index];
  const next = TREE_STAGES[index + 1] || null;
  return {
    name: stage.name,
    emoji: stage.emoji,
    index,
    min: stage.min,
    nextAt: next?.min ?? null,
    nextName: next?.name ?? null,
  };
}

async function treeState(userId) {
  await query("insert into love_tree(id) values(1) on conflict (id) do nothing");
  const row = (await query("select * from love_tree where id = 1")).rows[0];
  const today = localDateStr();
  const waterers = (
    await query(
      `select w.user_id, u.name from love_tree_waterings w join users u on u.id = w.user_id
       where w.watered_on = $1 order by w.id asc`,
      [today],
    )
  ).rows;
  const daysRow = await query(
    "select count(distinct watered_on)::int as days from love_tree_waterings",
  );
  return {
    growth: row.growth || 0,
    stage: treeStage(row.growth || 0),
    waterCount: row.water_count || 0,
    days: daysRow.rows[0].days || 0,
    step: 8,
    waterersToday: waterers.map((r) => ({ id: r.user_id, name: r.name })),
    wateredByMeToday: waterers.some((r) => r.user_id === userId),
    lastWateredAt: row.last_watered_at,
    startedAt: row.started_at,
  };
}

function mapCapsule(row, userId, now) {
  const unlocked = new Date(row.unlock_at).getTime() <= now;
  const mine = row.author_id === userId;
  const visible = unlocked || mine;
  return {
    id: row.id,
    title: row.title,
    authorId: row.author_id,
    authorName: row.author_name,
    unlockAt: row.unlock_at,
    createdAt: row.created_at,
    mine,
    unlocked,
    locked: !visible,
    content: visible ? row.content : null,
    photoUrl: visible ? row.photo_url : null,
  };
}

export function registerExtraRoutes(app, { asyncRoute }) {
  // —— 时间胶囊 ——
  app.get(
    "/api/capsules",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const now = Date.now();
      const rows = (
        await query(
          `select c.*, u.name as author_name from time_capsules c
           join users u on u.id = c.author_id order by c.unlock_at asc limit 200`,
        )
      ).rows;
      res.json({ items: rows.map((row) => mapCapsule(row, req.user.id, now)) });
    }),
  );

  app.post(
    "/api/capsules",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const body = req.body || {};
      const title = cleanText(body.title).slice(0, 60);
      const content = cleanText(body.content).slice(0, 2000);
      const unlockAt = new Date(body.unlockAt);
      if (!title || !content) {
        res.status(400).json({ error: "请填写标题和内容" });
        return;
      }
      if (Number.isNaN(unlockAt.getTime()) || unlockAt.getTime() < Date.now() + 60_000) {
        res.status(400).json({ error: "解锁时间需要晚于现在（至少 1 分钟后）" });
        return;
      }
      let photoUrl = null;
      if (typeof body.photoUrl === "string" && body.photoUrl) {
        if (!/^\/uploads\/[A-Za-z0-9._-]+$/.test(body.photoUrl)) {
          res.status(400).json({ error: "照片地址无效" });
          return;
        }
        photoUrl = body.photoUrl.slice(0, 300);
      }
      const r = await query(
        `insert into time_capsules(author_id, title, content, photo_url, unlock_at)
         values($1, $2, $3, $4, $5) returning id`,
        [req.user.id, title, content, photoUrl, unlockAt.toISOString()],
      );
      const row = (
        await query(
          `select c.*, u.name as author_name from time_capsules c
           join users u on u.id = c.author_id where c.id = $1`,
          [r.rows[0].id],
        )
      ).rows[0];
      notifyAll({ type: "couple:changed", scope: "capsules" });
      res.json({ item: mapCapsule(row, req.user.id, Date.now()) });
    }),
  );

  app.delete(
    "/api/capsules/:id",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const id = Number(req.params.id);
      const r = await query("select author_id from time_capsules where id = $1", [id]);
      if (r.rowCount === 0) {
        res.status(404).json({ error: "胶囊不存在" });
        return;
      }
      if (r.rows[0].author_id !== req.user.id) {
        res.status(403).json({ error: "只能删除自己写的时间胶囊" });
        return;
      }
      await query("delete from time_capsules where id = $1", [id]);
      notifyAll({ type: "couple:changed", scope: "capsules" });
      res.json({ ok: true });
    }),
  );

  // —— 每日一问 ——
  app.get(
    "/api/daily-question",
    authMiddleware,
    asyncRoute(async (req, res) => {
      res.json(await dailyState(req.user.id));
    }),
  );

  app.post(
    "/api/daily-question",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const answer = cleanText((req.body || {}).answer).slice(0, 300);
      if (!answer) {
        res.status(400).json({ error: "写点什么再提交吧" });
        return;
      }
      const today = localDateStr();
      const index = questionIndexForDate(today);
      await query(
        `insert into daily_answers(question_date, question_index, user_id, answer) values($1, $2, $3, $4)
         on conflict(question_date, user_id) do update set answer = excluded.answer, question_index = excluded.question_index, created_at = now()`,
        [today, index, req.user.id, answer],
      );
      notifyAll({ type: "couple:changed", scope: "daily" });
      res.json(await dailyState(req.user.id));
    }),
  );

  app.get(
    "/api/daily-questions/history",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const limit = Math.min(60, Math.max(1, Number(req.query.limit) || 20));
      const dateRows = (
        await query("select distinct question_date from daily_answers order by question_date desc limit $1", [
          limit,
        ])
      ).rows;
      const dates = dateRows.map((r) => r.question_date);
      if (dates.length === 0) {
        res.json({ items: [] });
        return;
      }
      const rows = (
        await query(
          `select a.question_date, a.question_index, a.user_id, a.answer, u.name as author_name
           from daily_answers a join users u on u.id = a.user_id
           where a.question_date = any($1::text[])
           order by a.question_date desc, a.id asc`,
          [dates],
        )
      ).rows;
      const items = dates.map((date) => {
        const list = rows.filter((r) => r.question_date === date);
        const mine = list.find((r) => r.user_id === req.user.id);
        const partner = list.find((r) => r.user_id !== req.user.id);
        const index = list[0]?.question_index ?? questionIndexForDate(date);
        return {
          date,
          question: DAILY_QUESTIONS[index] || "",
          myAnswer: mine?.answer || null,
          partnerAnswer: mine ? partner?.answer || null : null,
          partnerName: partner?.author_name || null,
        };
      });
      res.json({ items });
    }),
  );

  // —— 抽活动卡 ——
  app.get(
    "/api/activities",
    authMiddleware,
    asyncRoute(async (_req, res) => {
      const history = (
        await query(
          `select d.*, u.name as user_name from activity_draws d join users u on u.id = d.user_id
           order by d.id desc limit 50`,
        )
      ).rows.map(mapActivity);
      const favorites = (
        await query(
          `select d.*, u.name as user_name from activity_draws d join users u on u.id = d.user_id
           where d.favorite = true order by d.id desc limit 50`,
        )
      ).rows.map(mapActivity);
      res.json({
        decks: {
          home: { label: "宅家", icon: "🏠", cards: ACTIVITIES.home },
          outdoor: { label: "出门", icon: "🌤️", cards: ACTIVITIES.outdoor },
        },
        history,
        favorites,
      });
    }),
  );

  app.post(
    "/api/activities/draw",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const pile = (req.body || {}).pile === "outdoor" ? "outdoor" : (req.body || {}).pile === "home" ? "home" : null;
      if (!pile) {
        res.status(400).json({ error: "请选择「宅家」或「出门」" });
        return;
      }
      const deck = ACTIVITIES[pile];
      const drawn = (
        await query("select distinct activity_id from activity_draws where user_id = $1 and pile = $2", [
          req.user.id,
          pile,
        ])
      ).rows.map((r) => r.activity_id);
      let pool = deck.filter((card) => !drawn.includes(card.id));
      if (pool.length === 0) pool = deck;
      const card = pool[Math.floor(Math.random() * pool.length)];
      const r = await query(
        "insert into activity_draws(user_id, activity_id, pile, title) values($1, $2, $3, $4) returning id, created_at",
        [req.user.id, card.id, pile, card.title],
      );
      notifyAll({ type: "couple:changed", scope: "activities" });
      res.json({
        card: { ...card, pile, pileLabel: pile === "home" ? "宅家" : "出门" },
        draw: {
          id: r.rows[0].id,
          activityId: card.id,
          pile,
          title: card.title,
          favorite: false,
          userId: req.user.id,
          userName: req.user.name,
          createdAt: r.rows[0].created_at,
        },
      });
    }),
  );

  app.patch(
    "/api/activities/:id",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const id = Number(req.params.id);
      const favorite = Boolean((req.body || {}).favorite);
      const r = await query("update activity_draws set favorite = $1 where id = $2 returning id", [
        favorite,
        id,
      ]);
      if (r.rowCount === 0) {
        res.status(404).json({ error: "抽卡记录不存在" });
        return;
      }
      const item = (
        await query(
          "select d.*, u.name as user_name from activity_draws d join users u on u.id = d.user_id where d.id = $1",
          [id],
        )
      ).rows[0];
      notifyAll({ type: "couple:changed", scope: "activities" });
      res.json({ item: mapActivity(item) });
    }),
  );

  app.delete(
    "/api/activities/:id",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const r = await query("delete from activity_draws where id = $1 and user_id = $2", [
        Number(req.params.id),
        req.user.id,
      ]);
      if (r.rowCount === 0) {
        res.status(404).json({ error: "记录不存在或不是你的" });
        return;
      }
      notifyAll({ type: "couple:changed", scope: "activities" });
      res.json({ ok: true });
    }),
  );

  // —— 爱情树 ——
  app.get(
    "/api/love-tree",
    authMiddleware,
    asyncRoute(async (req, res) => {
      res.json(await treeState(req.user.id));
    }),
  );

  app.post(
    "/api/love-tree/water",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const today = localDateStr();
      const existing = await query(
        "select 1 from love_tree_waterings where watered_on = $1 and user_id = $2",
        [today, req.user.id],
      );
      if (existing.rowCount > 0) {
        res.status(400).json({ error: "今天已经浇过水了，明天再来吧" });
        return;
      }
      try {
        await query("insert into love_tree_waterings(user_id, watered_on) values($1, $2)", [
          req.user.id,
          today,
        ]);
      } catch (err) {
        if (err.code === "23505") {
          res.status(400).json({ error: "今天已经浇过水了，明天再来吧" });
          return;
        }
        throw err;
      }
      await query("insert into love_tree(id) values(1) on conflict (id) do nothing");
      await query(
        `update love_tree set growth = growth + 8, water_count = water_count + 1,
           last_watered_by = $1, last_watered_at = now() where id = 1`,
        [req.user.id],
      );
      notifyAll({ type: "couple:changed", scope: "tree" });
      res.json(await treeState(req.user.id));
    }),
  );

  // —— Web Push 订阅 ——
  app.get(
    "/api/push/public-key",
    authMiddleware,
    asyncRoute(async (_req, res) => {
      res.json({ enabled: isPushConfigured(), publicKey: getVapidPublicKey() });
    }),
  );

  app.post(
    "/api/push/subscribe",
    authMiddleware,
    asyncRoute(async (req, res) => {
      try {
        const subscription = req.body?.subscription || req.body;
        await saveSubscription(req.user.id, subscription);
        res.json({ ok: true });
      } catch (err) {
        res.status(400).json({ error: err.message });
      }
    }),
  );

  app.post(
    "/api/push/unsubscribe",
    authMiddleware,
    asyncRoute(async (req, res) => {
      await removeSubscription(req.body?.endpoint);
      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/push/test",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const result = await sendPushToUser(req.user.id, {
        title: "双人小窝",
        body: "通知已开启，新照片、新消息和纪念日会在这里提醒你",
        url: "/",
        tag: "test",
      });
      res.json(result);
    }),
  );
}

export { DAILY_QUESTIONS };
