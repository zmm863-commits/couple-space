// SPDX-License-Identifier: AGPL-3.0-only
// 哄哄急救站：台阶卡（认错信 + 补偿券 + 她的三档回应）
import { query } from "./db.mjs";
import { authMiddleware } from "./auth.mjs";
import { notifyAll, isUserOnline } from "./ws.mjs";
import { notifyPartner } from "./push.mjs";

const TONES = new Set(["gentle", "sweet", "direct"]);
const REACTIONS = new Set(["more", "soft", "love"]);

function cleanText(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim();
}

function mapCard(row) {
  return {
    id: Number(row.id),
    fromId: row.from_id,
    toId: row.to_id,
    fromName: row.from_name,
    toName: row.to_name,
    scene: row.scene,
    tone: row.tone,
    apology: row.apology,
    giftEmoji: row.gift_emoji,
    gift: row.gift,
    giftClaimed: Boolean(row.gift_claimed),
    reaction: row.reaction || null,
    reply: row.reply || "",
    createdAt: row.created_at,
    reactedAt: row.reacted_at,
  };
}

const CARD_SELECT = `select s.*, f.name as from_name, t.name as to_name
  from soothe_cards s
  join users f on f.id = s.from_id
  join users t on t.id = s.to_id`;

async function getCard(id) {
  const r = await query(`${CARD_SELECT} where s.id = $1`, [id]);
  return r.rows[0] ? mapCard(r.rows[0]) : null;
}

async function findPartner(userId) {
  const r = await query("select id, name from users where id <> $1 order by created_at asc limit 1", [userId]);
  return r.rows[0] || null;
}

export function registerSootheRoutes(app, { asyncRoute }) {
  app.get(
    "/api/soothe",
    authMiddleware,
    asyncRoute(async (_req, res) => {
      const r = await query(`${CARD_SELECT} order by s.id desc limit 50`);
      res.json({ items: r.rows.map(mapCard) });
    }),
  );

  // 递台阶卡（道歉信 + 补偿券）
  app.post(
    "/api/soothe",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const partner = await findPartner(req.user.id);
      if (!partner) {
        res.status(400).json({ error: "还没有另一位成员，等 TA 加入后再递台阶卡" });
        return;
      }
      const body = req.body || {};
      const apology = cleanText(body.apology).slice(0, 1200);
      if (apology.length < 4) {
        res.status(400).json({ error: "先写一句真心话再递给她吧" });
        return;
      }
      const scene = cleanText(body.scene).slice(0, 60) || "惹她生气了";
      const tone = TONES.has(body.tone) ? body.tone : "gentle";
      const gift = cleanText(body.gift).slice(0, 40) || "奶茶券 · 随时兑换";
      const giftEmoji = cleanText(body.giftEmoji).slice(0, 8) || "🧋";
      const r = await query(
        "insert into soothe_cards(from_id, to_id, scene, tone, apology, gift_emoji, gift) values($1,$2,$3,$4,$5,$6,$7) returning id",
        [req.user.id, partner.id, scene, tone, apology, giftEmoji, gift],
      );
      const card = await getCard(r.rows[0].id);
      notifyAll({ type: "soothe:new", card });
      try {
        if (!isUserOnline(card.toId)) {
          await notifyPartner(req.user.id, {
            title: "双人小窝 · TA 给你递了台阶卡 💌",
            body: `${req.user.name}：「${apology.slice(0, 64)}${apology.length > 64 ? "…" : ""}」`,
            url: "/",
            tag: `soothe-${card.id}`,
          });
        }
      } catch {
        /* 离线推送失败不影响主流程 */
      }
      res.json({ card });
    }),
  );

  // 只有收到台阶卡的人可以回应 / 收下补偿券 / 回一句话
  app.patch(
    "/api/soothe/:id",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "台阶卡编号不对" });
        return;
      }
      const current = await query("select * from soothe_cards where id = $1", [id]);
      const row = current.rows[0];
      if (!row) {
        res.status(404).json({ error: "这张台阶卡不存在了" });
        return;
      }
      if (row.to_id !== req.user.id) {
        res.status(403).json({ error: "只有收到台阶卡的人可以回应哦" });
        return;
      }
      const body = req.body || {};
      const sets = [];
      const values = [];
      if (typeof body.giftClaimed === "boolean") {
        values.push(body.giftClaimed);
        sets.push(`gift_claimed = $${values.length}`);
      }
      if (typeof body.reaction === "string") {
        if (!REACTIONS.has(body.reaction)) {
          res.status(400).json({ error: "回应方式不支持" });
          return;
        }
        values.push(body.reaction);
        sets.push(`reaction = $${values.length}`);
        sets.push("reacted_at = now()");
      }
      if (typeof body.reply === "string") {
        values.push(cleanText(body.reply).slice(0, 200));
        sets.push(`reply = $${values.length}`);
      }
      if (!sets.length) {
        res.status(400).json({ error: "没有要更新的内容" });
        return;
      }
      values.push(id);
      const upd = await query(`update soothe_cards set ${sets.join(", ")} where id = $${values.length} returning id`, values);
      const card = await getCard(upd.rows[0].id);
      notifyAll({ type: "soothe:update", card });
      res.json({ card });
    }),
  );
}
