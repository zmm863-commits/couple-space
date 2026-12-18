// SPDX-License-Identifier: AGPL-3.0-only
import { query } from "./db.mjs";
import { listUsers } from "./auth.mjs";

const QUIZ_QUESTIONS = [
  "第一次约会去了哪里？",
  "对方最喜欢的食物是什么？",
  "对方最想去哪里旅行？",
  "对方最害怕什么？",
  "你觉得对方最可爱的小习惯是？",
  "我们第一次一起看的电影 / 剧是什么？",
  "对方心情不好时最需要什么？",
  "十年后我们最想住在哪里？",
];

let game = null;

export async function initGameState() {
  const r = await query("select game, state from game_state where id = 1");
  const row = r.rows[0];
  game = row?.game ? row.state : null;
}

async function saveGame() {
  await query(
    "update game_state set game = $1, state = $2::jsonb, updated_at = now() where id = 1",
    [game?.game ?? null, JSON.stringify(game ?? {})],
  );
}

export function getGameState() {
  return game;
}

export function gameStateForUser(userId) {
  if (!game) return null;
  if (game.game === "quiz" && !game.revealed) {
    return {
      ...game,
      answers: { [userId]: game.answers?.[userId] ?? null },
      submitted: [...(game.submitted || [])],
    };
  }
  return game;
}

function playerOf(state, userId) {
  if (state.players?.[1] === userId) return 1;
  if (state.players?.[2] === userId) return 2;
  return null;
}

function newGomoku(users) {
  return {
    game: "gomoku",
    board: Array.from({ length: 15 }, () => Array(15).fill(0)),
    players: { 1: users[0]?.id ?? null, 2: users[1]?.id ?? null },
    names: { 1: users[0]?.name ?? "等待加入", 2: users[1]?.name ?? "等待加入" },
    turn: 1,
    winner: null,
    draw: false,
    lastMove: null,
    startedAt: Date.now(),
  };
}

function newQuiz(users) {
  return {
    game: "quiz",
    questions: QUIZ_QUESTIONS,
    players: { 1: users[0]?.id ?? null, 2: users[1]?.id ?? null },
    names: { 1: users[0]?.name ?? "等待加入", 2: users[1]?.name ?? "等待加入" },
    answers: {},
    submitted: [],
    revealed: false,
    score: null,
    startedAt: Date.now(),
  };
}

function checkWin(board, row, col, player) {
  const dirs = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];
  for (const [dr, dc] of dirs) {
    let count = 1;
    for (const sign of [1, -1]) {
      let r = row + dr * sign;
      let c = col + dc * sign;
      while (r >= 0 && r < 15 && c >= 0 && c < 15 && board[r][c] === player) {
        count += 1;
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (count >= 5) return true;
  }
  return false;
}

export async function handleGameAction(user, msg) {
  const action = String(msg.action || "");
  const users = await listUsers();

  if (action === "close" || msg.game === "none") {
    game = null;
    await saveGame();
    return { ok: true };
  }

  if (msg.game === "gomoku") {
    if (action === "start" || action === "reset" || !game || game.game !== "gomoku") {
      game = newGomoku(users);
      await saveGame();
      return { ok: true };
    }
    if (action === "move") {
      const player = playerOf(game, user.id);
      if (!player) return { error: "你不是这局游戏的玩家" };
      if (game.winner) return { error: "本局已结束，点「重新开始」再来一局" };
      if (game.turn !== player) return { error: "还没轮到你" };
      const row = Number(msg.row);
      const col = Number(msg.col);
      if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row > 14 || col < 0 || col > 14) {
        return { error: "落子位置无效" };
      }
      if (game.board[row][col] !== 0) return { error: "这个位置已经有棋子了" };
      game.board[row][col] = player;
      game.lastMove = { row, col, player };
      if (checkWin(game.board, row, col, player)) {
        game.winner = player;
      } else if (game.board.every((line) => line.every((cell) => cell !== 0))) {
        game.draw = true;
      } else {
        game.turn = 3 - player;
      }
      await saveGame();
      return { ok: true };
    }
    return { error: "未知的五子棋操作" };
  }

  if (msg.game === "quiz") {
    if (action === "start" || action === "reset" || !game || game.game !== "quiz") {
      game = newQuiz(users);
      await saveGame();
      return { ok: true };
    }
    if (action === "answer") {
      if (game.revealed) return { error: "本轮已揭晓，重新开始一局吧" };
      if (playerOf(game, user.id) == null) return { error: "你不是这局游戏的玩家" };
      const answers = Array.isArray(msg.answers)
        ? msg.answers.map((a) => String(a ?? "").trim().slice(0, 100))
        : [];
      if (answers.length !== game.questions.length || answers.some((a) => !a)) {
        return { error: "请完整回答所有题目" };
      }
      if (game.submitted.includes(user.id)) return { error: "你已经提交过了" };
      game.answers[user.id] = answers;
      game.submitted.push(user.id);
      if (game.submitted.length >= 2) {
        game.revealed = true;
        const [a, b] = Object.values(game.answers);
        const normalize = (s) => String(s).trim().toLowerCase().replace(/\s+/g, "");
        let score = 0;
        for (let i = 0; i < game.questions.length; i++) {
          if (normalize(a[i]) === normalize(b[i])) score += 1;
        }
        game.score = score;
      }
      await saveGame();
      return { ok: true };
    }
    return { error: "未知的默契问答操作" };
  }

  return { error: "未知游戏" };
}
