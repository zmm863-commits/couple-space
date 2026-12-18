// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";

function formatWhen(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes(),
  ).padStart(2, "0")}`;
}

export default function ActivityCards({ refreshTick, user, showToast }) {
  const [decks, setDecks] = useState(null);
  const [history, setHistory] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [drawn, setDrawn] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api("/api/activities");
      setDecks(data.decks || null);
      setHistory(data.history || []);
      setFavorites(data.favorites || []);
    } catch (err) {
      showToast(err.message);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  async function draw(pile) {
    if (busy) return;
    setBusy(true);
    try {
      const data = await api("/api/activities/draw", { method: "POST", body: { pile } });
      setDrawn(data);
      await load();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleFavorite(item) {
    try {
      const data = await api(`/api/activities/${item.id}`, {
        method: "PATCH",
        body: { favorite: !item.favorite },
      });
      setDrawn((prev) =>
        prev?.draw && String(prev.draw.id) === String(item.id)
          ? { ...prev, draw: data.item }
          : prev,
      );
      await load();
    } catch (err) {
      showToast(err.message);
    }
  }

  const pileLabel = (pile) => (pile === "home" ? "🏠 宅家" : "🌤️ 出门");

  return (
    <div className="activity-cards">
      <div className="activity-intro">
        <p className="muted">
          {decks
            ? `宅家 ${decks.home?.cards?.length || 0} 张 · 出门 ${decks.outdoor?.cards?.length || 0} 张。抽到的卡会记下来，两个人都能看到。`
            : "正在加载卡池…"}
        </p>
      </div>

      <div className="activity-piles">
        <button
          type="button"
          className="activity-pile home"
          onClick={() => draw("home")}
          disabled={busy}
        >
          <span className="pile-icon">🏠</span>
          <span className="pile-name">宅家堆</span>
          <span className="pile-sub">在家也能一起做的事</span>
          <span className="pile-cta">抽一张 →</span>
        </button>
        <button
          type="button"
          className="activity-pile outdoor"
          onClick={() => draw("outdoor")}
          disabled={busy}
        >
          <span className="pile-icon">🌤️</span>
          <span className="pile-name">出门堆</span>
          <span className="pile-sub">一起出门走走吧</span>
          <span className="pile-cta">抽一张 →</span>
        </button>
      </div>

      {drawn?.card && (
        <div className="activity-result" data-pile={drawn.card.pile}>
          <div className="activity-result-tag">
            {pileLabel(drawn.card.pile)} 抽到
          </div>
          <h3>{drawn.card.title}</h3>
          {drawn.card.hint && <p className="activity-hint">{drawn.card.hint}</p>}
          <div className="activity-result-actions">
            <button
              type="button"
              className={`btn small ${drawn.draw?.favorite ? "primary" : ""}`}
              onClick={() => drawn.draw && toggleFavorite(drawn.draw)}
            >
              {drawn.draw?.favorite ? "★ 已收藏" : "☆ 收藏这个"}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => draw(drawn.card.pile)}
              disabled={busy}
            >
              再抽一张
            </button>
          </div>
        </div>
      )}

      {favorites.length > 0 && (
        <div className="activity-section">
          <h4>★ 收藏的活动</h4>
          <ul className="activity-history">
            {favorites.map((item) => (
              <li key={`fav-${item.id}`} className="activity-history-item">
                <div>
                  <div className="activity-history-title">{item.title}</div>
                  <div className="activity-history-meta">
                    {pileLabel(item.pile)} · {item.userName || "我们"} 抽到 · {formatWhen(item.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => toggleFavorite(item)}
                >
                  取消收藏
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="activity-section">
        <h4>最近的抽卡记录</h4>
        {history.length === 0 ? (
          <div className="empty-line">还没有抽过卡，选一堆抽一张吧。</div>
        ) : (
          <ul className="activity-history">
            {history.slice(0, 12).map((item) => (
              <li key={item.id} className="activity-history-item">
                <div>
                  <div className="activity-history-title">
                    {item.favorite ? "★ " : ""}
                    {item.title}
                  </div>
                  <div className="activity-history-meta">
                    {pileLabel(item.pile)} · {item.userName || "我们"} 抽到 · {formatWhen(item.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  className={`btn small ${item.favorite ? "primary" : ""}`}
                  onClick={() => toggleFavorite(item)}
                >
                  {item.favorite ? "★ 已收藏" : "☆ 收藏"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
