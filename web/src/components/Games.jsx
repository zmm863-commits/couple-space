// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import ActivityCards from "./ActivityCards.jsx";
import DailyQuestion from "./DailyQuestion.jsx";

function normalize(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
}

export default function Games({ game, user, partner, send, showToast, refreshTick }) {
  const active = game?.game || null;
  const [extra, setExtra] = useState(null);
  const [quizAnswers, setQuizAnswers] = useState([]);
  const [quizStartedAt, setQuizStartedAt] = useState(null);

  useEffect(() => {
    if (game?.game === "quiz") {
      if (quizStartedAt !== game.startedAt) {
        setQuizStartedAt(game.startedAt);
        const mine = game.answers?.[user.id];
        setQuizAnswers(mine ? [...mine] : Array(game.questions.length).fill(""));
      }
    } else if (quizStartedAt !== null) {
      setQuizStartedAt(null);
      setQuizAnswers([]);
    }
  }, [game, user.id, quizStartedAt]);

  const startGame = (g) => send({ type: "game:action", game: g, action: "start" });
  const resetGame = (g) => send({ type: "game:action", game: g, action: "reset" });
  const closeGame = () => send({ type: "game:action", game: "none", action: "close" });

  if (extra === "activities") {
    return (
      <div className="games-page">
        <div className="game-head">
          <div>
            <h2>抽活动卡</h2>
            <p className="muted">今天一起做点什么？从「宅家」「出门」两堆里抽一张，别想太多。</p>
          </div>
          <div className="game-actions">
            <button type="button" className="btn ghost" onClick={() => setExtra(null)}>
              返回游戏列表
            </button>
          </div>
        </div>
        <ActivityCards refreshTick={refreshTick} user={user} showToast={showToast} />
      </div>
    );
  }

  if (extra === "daily") {
    return (
      <div className="games-page">
        <div className="game-head">
          <div>
            <h2>每日一问</h2>
            <p className="muted">每天一道问题，各自回答之后一起揭晓。</p>
          </div>
          <div className="game-actions">
            <button type="button" className="btn ghost" onClick={() => setExtra(null)}>
              返回游戏列表
            </button>
          </div>
        </div>
        <DailyQuestion
          refreshTick={refreshTick}
          user={user}
          partner={partner}
          showToast={showToast}
        />
      </div>
    );
  }

  if (!active) {
    return (
      <div className="games-page">
        <div className="page-head">
          <h2>一起玩点什么</h2>
          <p className="muted">选一个小游戏，两个人轮流或者同时来一局。</p>
        </div>
        <div className="game-cards">
          <div className="game-card">
            <div className="game-icon">⚫</div>
            <h3>五子棋</h3>
            <p className="muted">15×15 棋盘，轮流落子，先连成五子的人获胜。</p>
            <button type="button" className="btn primary" onClick={() => startGame("gomoku")}>
              开始对局
            </button>
          </div>
          <div className="game-card">
            <div className="game-icon">💞</div>
            <h3>默契问答</h3>
            <p className="muted">各自回答 8 个问题，提交后一起揭晓，看看有多默契。</p>
            <button type="button" className="btn primary" onClick={() => startGame("quiz")}>
              开始问答
            </button>
          </div>
          <div className="game-card">
            <div className="game-icon">🎴</div>
            <h3>抽活动卡</h3>
            <p className="muted">不知道今天做什么？抽一张活动卡，立刻有主意。</p>
            <button type="button" className="btn primary" onClick={() => setExtra("activities")}>
              去抽一张
            </button>
          </div>
          <div className="game-card">
            <div className="game-icon">📝</div>
            <h3>每日一问</h3>
            <p className="muted">每天一道问题，各自回答后一起揭晓。</p>
            <button type="button" className="btn primary" onClick={() => setExtra("daily")}>
              回答今天的问题
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (active === "gomoku") {
    const me = game.players?.[1] === user.id ? 1 : game.players?.[2] === user.id ? 2 : 0;
    const myTurn = !game.winner && !game.draw && game.turn === me;
    const status = game.winner
      ? `🎉 ${game.names?.[game.winner] || "玩家"} 获胜！`
      : game.draw
        ? "平局，再来一局？"
        : game.turn === me
          ? "轮到你了"
          : `等待 ${game.names?.[game.turn] || "对方"} 落子`;
    const move = (row, col) => {
      if (game.winner || game.draw) return;
      if (!me) {
        showToast("这局没有你的位置");
        return;
      }
      if (game.turn !== me) {
        showToast("还没轮到你");
        return;
      }
      if (game.board[row][col] !== 0) return;
      send({ type: "game:action", game: "gomoku", action: "move", row, col });
    };
    return (
      <div className="games-page">
        <div className="game-head">
          <div>
            <h2>五子棋</h2>
            <p className="muted">
              {game.names?.[1]}（黑） vs {game.names?.[2]}（白）
            </p>
          </div>
          <div className="game-actions">
            <button type="button" className="btn" onClick={() => resetGame("gomoku")}>
              重新开始
            </button>
            <button type="button" className="btn ghost" onClick={closeGame}>
              返回游戏列表
            </button>
          </div>
        </div>
        <div className={`game-status ${myTurn ? "my-turn" : ""}`}>{status}</div>
        <div className="gomoku-wrap">
          <div className="gomoku-board" role="grid" aria-label="五子棋棋盘">
            {game.board.map((row, r) =>
              row.map((cell, c) => (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  className={`gomoku-cell ${cell ? (cell === 1 ? "black" : "white") : ""} ${
                    game.lastMove?.row === r && game.lastMove?.col === c ? "last" : ""
                  }`}
                  onClick={() => move(r, c)}
                  aria-label={`第 ${r + 1} 行第 ${c + 1} 列${cell ? (cell === 1 ? "黑子" : "白子") : "空"}`}
                >
                  {cell ? <span className="stone" /> : null}
                </button>
              )),
            )}
          </div>
        </div>
      </div>
    );
  }

  if (active === "quiz") {
    const submitted = game.submitted?.includes(user.id);
    const partnerSubmitted = partner ? game.submitted?.includes(partner.id) : false;
    const myAnswers = game.answers?.[user.id];
    const p1 = game.players?.[1];
    const p2 = game.players?.[2];
    const a1 = game.answers?.[p1] || [];
    const a2 = game.answers?.[p2] || [];
    const names = [game.names?.[1] || "玩家 1", game.names?.[2] || "玩家 2"];

    const submitQuiz = () => {
      if (quizAnswers.length !== game.questions.length || quizAnswers.some((a) => !String(a || "").trim())) {
        showToast("请完整回答所有题目");
        return;
      }
      send({
        type: "game:action",
        game: "quiz",
        action: "answer",
        answers: quizAnswers.map((a) => String(a).trim()),
      });
    };

    return (
      <div className="games-page">
        <div className="game-head">
          <div>
            <h2>默契问答</h2>
            <p className="muted">
              {names[0]} vs {names[1]} · 共 {game.questions.length} 题
            </p>
          </div>
          <div className="game-actions">
            <button type="button" className="btn" onClick={() => resetGame("quiz")}>
              重新开始
            </button>
            <button type="button" className="btn ghost" onClick={closeGame}>
              返回游戏列表
            </button>
          </div>
        </div>

        {!game.revealed ? (
          <div className="quiz-panel">
            <div className="quiz-progress">
              {submitted
                ? partnerSubmitted
                  ? "双方都已提交，正在揭晓…"
                  : `已提交，等待 ${partner?.name || "对方"} 作答…`
                : `回答下面的问题，对方提交前看不到你的答案。${partnerSubmitted ? " 对方已经提交了。" : ""}`}
            </div>
            {game.questions.map((question, index) => (
              <div className="quiz-question" key={index}>
                <label htmlFor={`quiz-${index}`}>
                  {index + 1}. {question}
                </label>
                {submitted ? (
                  <div className="quiz-answer-readonly">{myAnswers?.[index] || "—"}</div>
                ) : (
                  <input
                    id={`quiz-${index}`}
                    type="text"
                    maxLength={100}
                    value={quizAnswers[index] || ""}
                    placeholder="你的答案"
                    onChange={(event) => {
                      const value = event.target.value;
                      setQuizAnswers((prev) => {
                        const next = [...prev];
                        next[index] = value;
                        return next;
                      });
                    }}
                  />
                )}
              </div>
            ))}
            {!submitted && (
              <button type="button" className="btn primary" onClick={submitQuiz}>
                提交答案
              </button>
            )}
          </div>
        ) : (
          <div className="quiz-panel">
            <div className="quiz-score">
              默契度 <b>{game.score}</b> / {game.questions.length}
            </div>
            {game.questions.map((question, index) => {
              const same = normalize(a1[index]) === normalize(a2[index]);
              return (
                <div className={`quiz-result ${same ? "same" : ""}`} key={index}>
                  <div className="quiz-result-q">
                    {index + 1}. {question} {same && <span className="same-badge">默契 +1</span>}
                  </div>
                  <div className="quiz-pair">
                    <div>
                      <span className="quiz-name">{names[0]}</span>
                      <p>{a1[index] || "—"}</p>
                    </div>
                    <div>
                      <span className="quiz-name">{names[1]}</span>
                      <p>{a2[index] || "—"}</p>
                    </div>
                  </div>
                </div>
              );
            })}
            <button type="button" className="btn primary" onClick={() => resetGame("quiz")}>
              再来一局
            </button>
          </div>
        )}
      </div>
    );
  }

  return null;
}
