// SPDX-License-Identifier: AGPL-3.0-only
// 甜窝同款 2.0：模板使用次数（两人累计「已拍 N 次」）
import { query } from "./db.mjs";
import { authMiddleware } from "./auth.mjs";
import { notifyAll } from "./ws.mjs";

export function registerStudioRoutes(app, { asyncRoute }) {
  app.get(
    "/api/studio/stats",
    authMiddleware,
    asyncRoute(async (_req, res) => {
      const r = await query("select template_id, count(*)::int as uses from studio_uses group by template_id");
      const uses = {};
      for (const row of r.rows) uses[row.template_id] = row.uses;
      res.json({ uses });
    }),
  );

  app.post(
    "/api/studio/used",
    authMiddleware,
    asyncRoute(async (req, res) => {
      const tpl = String((req.body || {}).templateId || "").toLowerCase();
      if (!/^[a-z0-9_-]{2,24}$/.test(tpl)) {
        res.status(400).json({ error: "模板编号不对" });
        return;
      }
      await query("insert into studio_uses(template_id, user_id) values($1, $2)", [tpl, req.user.id]);
      const r = await query("select count(*)::int as uses from studio_uses where template_id = $1", [tpl]);
      const uses = r.rows[0].uses;
      notifyAll({ type: "studio:used", templateId: tpl, uses });
      res.json({ templateId: tpl, uses });
    }),
  );
}
