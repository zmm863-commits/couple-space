// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";

function formatDay(dateStr) {
  const [y, m, d] = String(dateStr || "").split("-").map(Number);
  if (!y) return dateStr;
  return `${y}年${m}月${d}日`;
}

export default function DailyQuestion({ refreshTick, user, partner, showToast }) {
  const [data, setData] = useState(null);
  const [history, setHistory] = useState([]);
  const [answer, setAnswer] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [today, list] = await Promise.all([
        api("/api/daily-question"),
        api("/api/daily-questions/history?limit=14"),
      ]);
      setData(today);
      setHistory(list.items || []);
    } catch (err) {
      showToast(err.message);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  const submitted = Boolean(data?.myAnswer) && !editing;
  const canEdit = Boolean(data?.myAnswer) && editing;

  async function submit() {
    const text = answer.trim();
    if (!text) {
      showToast("写点什么再提交吧");
      return;
    }
    setBusy(true);
    try {
      const next = await api("/api/daily-question", { method: "POST", body: { answer: text } });
      setData(next);
      setAnswer("");
      setEditing(false);
      await load();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  function startEdit() {
    setAnswer(data?.myAnswer || "");
    setEditing(true);
  }

  if (!data) {
    return <div className="daily-question"><div className="empty-line">加载中…</div></div>;
  }

  return (
    <div className="daily-question">
      <div className="daily-card">
        <div className="daily-date">{formatDay(data.date)} · 今日一问</div>
        <h3 className="daily-q">{data.question}</h3>

        {!data.myAnswer || canEdit ? (
          <div className="daily-answer-form">
            <textarea
              rows={3}
              maxLength={300}
              placeholder="写下你的回答…（提交后才能看到对方的回答）"
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
            />
            <div className="daily-actions">
              <button type="button" className="btn primary" onClick={submit} disabled={busy}>
                {busy ? "提交中…" : canEdit ? "保存修改" : "提交答案"}
              </button>
              {canEdit && (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    setEditing(false);
                    setAnswer("");
                  }}
                >
                  取消
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="daily-answers">
            <div className="daily-answer-block mine">
              <span className="daily-who">我的回答</span>
              <p>{data.myAnswer}</p>
              <button type="button" className="btn ghost small" onClick={startEdit}>
                修改回答
              </button>
            </div>
            <div className={`daily-answer-block ${data.partnerAnswered ? "partner" : ""}`}>
              <span className="daily-who">{partner?.name || data.partnerName || "对方"} 的回答</span>
              {data.partnerAnswer ? (
                <p>{data.partnerAnswer}</p>
              ) : (
                <p className="muted">
                  {data.partnerAnswered ? "对方已回答（刷新后可见）" : "对方还没回答，等 TA 写下答案吧…"}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="daily-history">
        <h4>往期每日一问</h4>
        {history.length === 0 ? (
          <div className="empty-line">还没有历史记录。今天就是第一天。</div>
        ) : (
          <ul className="daily-history-list">
            {history.map((item) => (
              <li key={item.date} className="daily-history-item">
                <div className="daily-history-date">{formatDay(item.date)}</div>
                <div className="daily-history-q">{item.question}</div>
                <div className="daily-history-answers">
                  <div>
                    <span className="daily-who">我</span>
                    <p>{item.myAnswer || "没有回答"}</p>
                  </div>
                  <div>
                    <span className="daily-who">{partner?.name || item.partnerName || "对方"}</span>
                    <p>{item.partnerAnswer || (item.myAnswer ? "对方没有回答" : "先回答才能看到")}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
