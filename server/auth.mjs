// SPDX-License-Identifier: AGPL-3.0-only
import crypto from "node:crypto";
import { query, getSetting, setSetting } from "./db.mjs";
import { config } from "./config.mjs";

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const calc = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hash, "hex");
  return calc.length === expected.length && crypto.timingSafeEqual(calc, expected);
}

export async function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  await query(
    "insert into sessions(token_hash, user_id, expires_at) values($1, $2, now() + interval '30 days')",
    [tokenHash, userId],
  );
  return token;
}

export async function deleteSession(token) {
  if (!token) return;
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  await query("delete from sessions where token_hash = $1", [tokenHash]);
}

export async function getUserByToken(token) {
  if (!token) return null;
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const r = await query(
    "select u.id, u.name, s.expires_at from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()",
    [tokenHash],
  );
  return r.rows[0] || null;
}

export function extractToken(req) {
  const auth = req.headers?.authorization || "";
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  if (req.query && typeof req.query.token === "string" && req.query.token) return req.query.token;
  const cookie = req.headers?.cookie || "";
  const m = /(?:^|;\s*)couple_session=([^;]+)/.exec(cookie);
  return m ? decodeURIComponent(m[1]) : null;
}

export async function authMiddleware(req, res, next) {
  try {
    const token = extractToken(req);
    const user = await getUserByToken(token);
    if (!user) {
      res.status(401).json({ error: "未登录或会话已过期" });
      return;
    }
    req.user = user;
    req.token = token;
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuth(req, _res, next) {
  try {
    const token = extractToken(req);
    req.user = (await getUserByToken(token)) || null;
    req.token = token;
  } catch {
    req.user = null;
  }
  next();
}

export async function getInviteCode() {
  let code = await getSetting("invite_code");
  if (!code) {
    code = config.inviteCode || crypto.randomBytes(4).toString("hex").toUpperCase();
    await setSetting("invite_code", code);
  }
  return code;
}

export async function getUserCount() {
  const r = await query("select count(*)::int as c from users");
  return r.rows[0].c;
}

export async function listUsers() {
  const r = await query("select id, name, created_at from users order by created_at asc");
  return r.rows;
}

export async function registerUser({ name, password, inviteCode }) {
  const cleanName = String(name || "").trim();
  if (cleanName.length < 1 || cleanName.length > 20) {
    return { error: "昵称需要 1–20 个字" };
  }
  if (typeof password !== "string" || password.length < 4 || password.length > 64) {
    return { error: "口令需要 4–64 位" };
  }
  const expected = await getInviteCode();
  if (!inviteCode || String(inviteCode).trim().toUpperCase() !== expected.toUpperCase()) {
    return { error: "邀请码不正确" };
  }
  const count = await getUserCount();
  if (count >= 2) return { error: "房间已经有两个成员了" };
  const exists = await query("select 1 from users where name = $1", [cleanName]);
  if (exists.rowCount > 0) return { error: "昵称已被使用" };
  const id = crypto.randomUUID();
  await query("insert into users(id, name, password_hash) values($1, $2, $3)", [
    id,
    cleanName,
    hashPassword(password),
  ]);
  const token = await createSession(id);
  return { token, user: { id, name: cleanName } };
}

export async function loginUser({ name, password }) {
  const cleanName = String(name || "").trim();
  const r = await query("select id, name, password_hash from users where name = $1", [cleanName]);
  const row = r.rows[0];
  if (!row || !verifyPassword(password, row.password_hash)) {
    return { error: "昵称或口令不正确" };
  }
  const token = await createSession(row.id);
  return { token, user: { id: row.id, name: row.name } };
}
