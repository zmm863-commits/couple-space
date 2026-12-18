// SPDX-License-Identifier: AGPL-3.0-only
// 哄哄急救站：她生气了怎么办 —— 选原因/语气 → 生成真诚道歉信（可改）→ 配一张补偿券 → 递台阶卡给她
// 她收到后可以收下券、回一句话，并选择「哼，再哄哄我 / 勉强原谅你 / 好啦，不气了 ❤」
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";

const TONES = [
  { id: "gentle", label: "认真诚恳", hint: "把错说具体，女生最想听" },
  { id: "sweet", label: "软萌撒娇", hint: "认错但别油，只对她软" },
  { id: "direct", label: "直男少字", hint: "不擅长表达也能用的短版" },
];

const SCENES = [
  {
    key: "ignored",
    label: "没及时回消息",
    gentle: "你找我说话的时候我在忙别的，没有及时回你，让你等久了，也让你觉得没被放在心上。",
    sweet: "刚才没有及时回你消息，让你等了那么久，我真的不是故意的！",
    direct: "刚才没及时回你消息，是我不好，让你等了。",
    fix: "看到消息尽快回，忙之前先跟你说一声",
  },
  {
    key: "words",
    label: "说话太直惹你难过",
    gentle: "我说话太直，只顾着讲道理，没有顾及你的感受，让你难过了。",
    sweet: "我嘴笨说话太直了，惹你难过了，我检讨！",
    direct: "我说话太冲了，没顾着你的感受。",
    fix: "先听听你的感受再开口，不顶嘴、不敷衍",
  },
  {
    key: "forgot",
    label: "忘了答应你的事",
    gentle: "我忘了答应你的事，让你空等了，也让你觉得我的承诺不算数。",
    sweet: "我居然把答应你的事忘了，该打！让你失望了，对不起～",
    direct: "答应你的事我忘了，是我的错。",
    fix: "把答应你的事记进提醒，说到做到",
  },
  {
    key: "game",
    label: "游戏没让着你",
    gentle: "打游戏的时候我太较真了，没让着你，还惹你不开心，是我不会看气氛。",
    sweet: "游戏哪有你重要呀，我还跟你较真，笨蛋是我～",
    direct: "打游戏没让着你，还较真，是我不对。",
    fix: "游戏先让你开心，赢了也不嘚瑟，输了陪你再来",
  },
  {
    key: "late",
    label: "约会迟到 / 放鸽子",
    gentle: "我迟到了，让你一个人等，是我时间观念不好，也没提前跟你说清楚。",
    sweet: "约会还迟到让你等，我罪加一等！下次换我提前到等你～",
    direct: "让你等我，是我不对。",
    fix: "出门提前，宁可我等久，也不让你等",
  },
  {
    key: "busy",
    label: "太忙忽略了你",
    gentle: "我最近太忙，忽略了你的情绪，没能好好陪你，让你一个人消化失望。",
    sweet: "最近忙得忽略你了，对不起嘛，可你在我心里一直排第一～",
    direct: "最近太忙忽略了你，是我不够用心。",
    fix: "再忙也每天好好陪你聊一会儿，不把忙当借口",
  },
  {
    key: "unknown",
    label: "说不清，但先认错",
    gentle: "不管具体是哪件事，只要让你不舒服了，就是我没做好。",
    sweet: "可能我哪里没做好惹你不开心了，我先认错，绝不狡辩！",
    direct: "不管哪件事，让你不高兴了就是我的问题。",
    fix: "先认真听你说完，不急着辩解",
  },
];

const GIFTS = [
  { emoji: "🧋", label: "奶茶券 · 随时兑换", short: "奶茶券" },
  { emoji: "🤗", label: "超长抱抱券 · 抱到消气", short: "超长抱抱券" },
  { emoji: "🍲", label: "好吃的大餐券 · 你来选店", short: "大餐券" },
  { emoji: "🎬", label: "陪看一部券 · 不玩手机", short: "陪看一部券" },
  { emoji: "🧹", label: "家务全包券 · 一天不偷懒", short: "家务全包券" },
  { emoji: "🎁", label: "心愿券 · 一个愿望", short: "心愿券" },
  { emoji: "🛍️", label: "逛街不喊累券 · 陪你逛到开心", short: "不喊累券" },
  { emoji: "💌", label: "认真检讨券 · 手写版", short: "认真检讨书" },
];

const REACTIONS = {
  more: { emoji: "😤", label: "哼，再哄哄我", hint: "还在生气，但愿意再给他一次机会" },
  soft: { emoji: "😌", label: "勉强原谅你", hint: "先记在账上，接下来看他表现" },
  love: { emoji: "💗", label: "好啦，不气了", hint: "和解成功，记得把补偿券兑现哦" },
};

function buildApology(tone, scene, giftLabel) {
  if (tone === "sweet") {
    return `小宝～我错啦 🥺 我已经在认真反省了！\n\n${scene.sweet}\n\n你怎么生气都行，但别自己一个人憋着难过，好不好？我保证下次不犯同一个错，还要认真补偿你！\n\n${giftLabel ? `${giftLabel}已经给你准备好啦，随时可以兑换～` : ""} 等你消气了，请给我一个贴贴的机会 🤗`;
  }
  if (tone === "direct") {
    return `我错了。\n\n${scene.direct}\n\n这件事是我不好，让你受委屈了。以后我会${scene.fix}。\n\n${giftLabel ? `补偿：${giftLabel}，随时有效。` : ""}\n\n你还在生气就直接告诉我，我改。`;
  }
  return `宝宝，对不起。\n\n${scene.gentle}\n\n我不是故意让你难过的，你不开心，我心里也一直不好受。你说的话我会认真听，也明白你为什么委屈。\n\n以后我会${scene.fix}。${giftLabel ? `这次先收下我的一点小诚意——${giftLabel}，随你什么时候兑换。` : ""}\n\n等你没那么生气了，可以骂我两句，也可以让我抱抱你。我等你。`;
}

function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;
}

function upsertCard(prev, card) {
  const list = Array.isArray(prev) ? prev : [];
  return list.some((c) => c.id === card.id)
    ? list.map((c) => (c.id === card.id ? card : c))
    : [card, ...list];
}

function PaperCard({ card, mini = false }) {
  return (
    <article className={`soothe-paper ${mini ? "soothe-paper-mini" : ""}`}>
      <header className="soothe-paper-head">
        <span className="soothe-paper-to">TO · 最可爱的 {card.toName || "宝宝"}</span>
        <span className="soothe-paper-stamp">台阶卡</span>
      </header>
      {card.scene && <div className="soothe-paper-scene">关于「{card.scene}」</div>}
      <div className="soothe-paper-text">{card.apology}</div>
      {card.gift && (
        <div className={`soothe-ticket ${card.giftClaimed ? "claimed" : ""}`}>
          <span className="soothe-ticket-emoji" aria-hidden="true">{card.giftEmoji || "🧋"}</span>
          <span className="soothe-ticket-info">
            <strong>补偿券</strong>
            <span>{card.gift}</span>
          </span>
          {mini ? (
            <span className="soothe-ticket-mark">{card.giftClaimed ? "已收下 ✓" : "待你收下"}</span>
          ) : card.giftClaimed ? (
            <span className="soothe-ticket-mark">已收下 ✓</span>
          ) : null}
        </div>
      )}
      <footer className="soothe-paper-sign">
        —— 知道错了的 {card.fromName || "我"}
        <span>{formatWhen(card.createdAt)}</span>
      </footer>
      {!mini && card.reaction && (
        <span className={`soothe-paper-seal seal-${card.reaction}`}>
          {REACTIONS[card.reaction].emoji} {REACTIONS[card.reaction].label}
        </span>
      )}
    </article>
  );
}

export default function SootheLayer({ cards = [], setCards, user, partner, showToast, open, onOpenChange }) {
  const [tab, setTab] = useState("write");
  const [sceneKey, setSceneKey] = useState("ignored");
  const [tone, setTone] = useState("gentle");
  const [apology, setApology] = useState("");
  const [edited, setEdited] = useState(false);
  const [giftIdx, setGiftIdx] = useState(0);
  const [customGift, setCustomGift] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [revealId, setRevealId] = useState(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [reacting, setReacting] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const dismissedRef = useRef(new Set());
  const lastRevealRef = useRef(null);

  const scene = SCENES.find((s) => s.key === sceneKey) || SCENES[0];
  const customLabel = customGift.trim().slice(0, 24);
  const gift = customLabel
    ? { emoji: GIFTS[giftIdx].emoji, label: customLabel, short: customLabel }
    : GIFTS[giftIdx];

  const latestPending = useMemo(
    () => cards.filter((c) => c.toId === user?.id && !c.reaction).sort((a, b) => b.id - a.id)[0] || null,
    [cards, user?.id],
  );
  const revealCard = revealId != null ? cards.find((c) => c.id === revealId) || null : null;

  // 收到新台阶卡（或打开 App 时有未回应的卡）→ 自动亮出来
  useEffect(() => {
    if (!latestPending) return;
    if (revealId != null) return;
    if (dismissedRef.current.has(latestPending.id)) return;
    setRevealId(latestPending.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestPending?.id]);

  // 写卡时自动填充 / 跟随选项重写道歉信（手动改过则保留）
  useEffect(() => {
    if (!open || edited) return;
    setApology(buildApology(tone, scene, gift.label));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tone, sceneKey, giftIdx, customLabel, edited]);

  // 打开弹层时锁滚动 + Esc 关闭
  useEffect(() => {
    if (!open && !revealCard) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (revealCard) {
        if (!revealCard.reaction) dismissedRef.current.add(revealCard.id);
        setRevealId(null);
      } else {
        onOpenChange?.(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, revealCard?.id, revealCard?.reaction]);

  // 切换显示的台阶卡时，同步「回一句话」草稿
  useEffect(() => {
    if (revealCard) setReplyDraft(revealCard.reply || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealId]);

  const refreshPreview = () => {
    setEdited(false);
    setError("");
    setApology(buildApology(tone, scene, gift.label));
  };

  const pickScene = (key) => {
    setSceneKey(key);
    if (!edited) {
      const next = SCENES.find((s) => s.key === key) || SCENES[0];
      setApology(buildApology(tone, next, gift.label));
    }
  };
  const pickTone = (id) => {
    setTone(id);
    if (!edited) setApology(buildApology(id, scene, gift.label));
  };
  const pickGift = (i) => {
    setGiftIdx(i);
    setCustomGift("");
    if (!edited) setApology(buildApology(tone, scene, GIFTS[i].label));
  };

  const closeReveal = () => {
    if (revealCard && !revealCard.reaction) dismissedRef.current.add(revealCard.id);
    setRevealId(null);
  };

  const openReveal = (card) => {
    setReplyDraft(card.reply || "");
    setRevealId(card.id);
  };

  async function sendCard() {
    if (sending) return;
    const text = apology.trim();
    if (text.length < 4) {
      setError("先写一句真心话再递给她吧");
      return;
    }
    if (!partner) {
      setError("还没有另一位成员，等 TA 加入后再递台阶卡");
      return;
    }
    setSending(true);
    setError("");
    try {
      const data = await api("/api/soothe", {
        method: "POST",
        body: { scene: scene.label, tone, apology: text, giftEmoji: gift.emoji, gift: gift.label },
      });
      if (data.card) setCards((prev) => upsertCard(prev, data.card));
      showToast?.("台阶卡已送出，等她的回应 💌");
      setEdited(false);
      setTab("history");
    } catch (err) {
      setError(err.message || "发送失败，请重试");
    } finally {
      setSending(false);
    }
  }

  async function react(card, reaction) {
    if (reacting) return;
    setReacting(true);
    try {
      const data = await api(`/api/soothe/${card.id}`, {
        method: "PATCH",
        body: { reaction, reply: (replyDraft || "").trim() },
      });
      if (data.card) setCards((prev) => upsertCard(prev, data.card));
      showToast?.(`已回给他：${REACTIONS[reaction].label}`);
    } catch (err) {
      showToast?.(err.message || "回应失败，请重试");
    } finally {
      setReacting(false);
    }
  }

  async function claimGift(card) {
    if (claiming) return;
    setClaiming(true);
    try {
      const data = await api(`/api/soothe/${card.id}`, {
        method: "PATCH",
        body: { giftClaimed: true },
      });
      if (data.card) setCards((prev) => upsertCard(prev, data.card));
      showToast?.("补偿券已收下，记得让他兑现 🧋");
    } catch (err) {
      showToast?.(err.message || "收下失败，请重试");
    } finally {
      setClaiming(false);
    }
  }

  const previewCard = {
    id: "preview",
    fromName: user?.name || "我",
    toName: partner?.name || "宝宝",
    scene: scene.label,
    apology: apology.trim() || "（写一句真心话，这里会实时预览）",
    giftEmoji: gift.emoji,
    gift: gift.label,
    giftClaimed: false,
    reaction: null,
    createdAt: new Date().toISOString(),
  };

  let node = null;

  if (revealCard) {
    const c = revealCard;
    node = (
      <div
        className="studio-modal soothe-modal"
        role="dialog"
        aria-modal="true"
        aria-label="台阶卡"
        onClick={(e) => {
          if (e.target === e.currentTarget) closeReveal();
        }}
      >
        <div className="studio-sheet soothe-sheet soothe-sheet-reveal">
          <div className="studio-sheet-head">
            <div>
              <div className="studio-sheet-kicker">💌 台阶卡 · {c.fromName} → {c.toName}</div>
              <h3>{c.reaction ? "这张台阶卡，你回应过啦" : `${c.fromName} 递来一张台阶卡`}</h3>
            </div>
            <button type="button" className="btn icon studio-close" aria-label="关闭" onClick={closeReveal}>
              ✕
            </button>
          </div>
          <div className="soothe-reveal-body">
            <div>
              <PaperCard card={c} />
              {c.gift && !c.giftClaimed && (
                <button
                  type="button"
                  className="btn primary soothe-claim"
                  disabled={claiming}
                  onClick={() => claimGift(c)}
                >
                  {claiming ? "收下中…" : `${c.giftEmoji} 收下这张补偿券`}
                </button>
              )}
            </div>
            <div className="soothe-respond">
              {c.reaction ? (
                <div className={`soothe-result react-${c.reaction}`}>
                  <span className="soothe-result-emoji" aria-hidden="true">{REACTIONS[c.reaction].emoji}</span>
                  <div>
                    <strong>你的回应：{REACTIONS[c.reaction].label}</strong>
                    <p>{REACTIONS[c.reaction].hint}</p>
                    {c.reply && <p className="soothe-result-reply">「{c.reply}」</p>}
                  </div>
                </div>
              ) : (
                <>
                  <p className="soothe-respond-tip">先看看他有没有说到你心里。还气着就直说，别自己憋着～</p>
                  <input
                    type="text"
                    className="soothe-reply-input"
                    maxLength={100}
                    placeholder="想回他一句（选填），比如：那要看你表现"
                    value={replyDraft}
                    onChange={(e) => setReplyDraft(e.target.value)}
                  />
                  <div className="soothe-reactions" role="group" aria-label="你的回应">
                    {Object.entries(REACTIONS).map(([key, r]) => (
                      <button
                        key={key}
                        type="button"
                        className={`soothe-reaction react-${key}`}
                        disabled={reacting}
                        onClick={() => react(c, key)}
                      >
                        <span aria-hidden="true">{r.emoji}</span>
                        <span>{r.label}</span>
                        <em>{r.hint}</em>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {c.reaction && (
                <div className="soothe-rechoose">
                  <span>改主意了？</span>
                  {Object.entries(REACTIONS).map(([key, r]) => (
                    <button
                      key={key}
                      type="button"
                      className={`soothe-mini ${c.reaction === key ? "active" : ""}`}
                      disabled={reacting}
                      onClick={() => react(c, key)}
                    >
                      {r.emoji} {r.label}
                    </button>
                  ))}
                </div>
              )}
              <div className="soothe-reveal-actions">
                <button type="button" className="btn" onClick={closeReveal}>
                  收起
                </button>
                {onOpenChange && !open && (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      setRevealId(null);
                      onOpenChange(true);
                    }}
                  >
                    看台阶记录 / 我也递一张
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  } else if (open) {
    node = (
      <div
        className="studio-modal soothe-modal"
        role="dialog"
        aria-modal="true"
        aria-label="哄哄急救站"
        onClick={(e) => {
          if (e.target === e.currentTarget) onOpenChange?.(false);
        }}
      >
        <div className="studio-sheet soothe-sheet">
          <div className="studio-sheet-head">
            <div>
              <div className="studio-sheet-kicker">🧸 哄哄急救站 · 先别讲道理，先递台阶</div>
              <h3>她生气了，怎么哄？</h3>
            </div>
            <button type="button" className="btn icon studio-close" aria-label="关闭" onClick={() => onOpenChange?.(false)}>
              ✕
            </button>
          </div>
          <div className="soothe-panel-body">
            <div className="soothe-tabs" role="tablist" aria-label="哄哄急救站">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "write"}
                className={`soothe-tab ${tab === "write" ? "active" : ""}`}
                onClick={() => setTab("write")}
              >
                ✍️ 写台阶卡
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "history"}
                className={`soothe-tab ${tab === "history" ? "active" : ""}`}
                onClick={() => setTab("history")}
              >
                🗂️ 台阶记录 <em>{cards.length}</em>
              </button>
            </div>

            {tab === "write" ? (
              <div className="soothe-compose">
                <div className="soothe-form">
                  <div className="soothe-field">
                    <span className="studio-field-label">1 · 她因为什么生气？</span>
                    <div className="soothe-chips">
                      {SCENES.map((s) => (
                        <button
                          key={s.key}
                          type="button"
                          className={`soothe-chip ${sceneKey === s.key ? "active" : ""}`}
                          aria-pressed={sceneKey === s.key}
                          onClick={() => pickScene(s.key)}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="soothe-field">
                    <span className="studio-field-label">2 · 选一种语气（切换会重写下面的信）</span>
                    <div className="soothe-chips">
                      {TONES.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          className={`soothe-chip ${tone === t.id ? "active" : ""}`}
                          aria-pressed={tone === t.id}
                          title={t.hint}
                          onClick={() => pickTone(t.id)}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="soothe-field">
                    <span className="studio-field-label">3 · 认错信（真诚最要紧，可以自己改）</span>
                    <textarea
                      rows={9}
                      maxLength={1200}
                      value={apology}
                      placeholder="写点真心话：错在哪、你懂她为什么委屈、以后怎么改…"
                      onChange={(e) => {
                        setApology(e.target.value);
                        setEdited(true);
                      }}
                    />
                    <span className="soothe-field-foot">
                      <em>{edited ? "已保留你改过的文字" : "跟着选项自动生成"}</em>
                      <button type="button" className="soothe-link" onClick={refreshPreview}>
                        ✨ 换一版
                      </button>
                    </span>
                  </label>
                  <div className="soothe-field">
                    <span className="studio-field-label">4 · 补偿券（选 1 张，她可以收下）</span>
                    <div className="soothe-chips">
                      {GIFTS.map((g, i) => (
                        <button
                          key={g.label}
                          type="button"
                          className={`soothe-chip ${giftIdx === i && !customLabel ? "active" : ""}`}
                          aria-pressed={giftIdx === i && !customLabel}
                          onClick={() => pickGift(i)}
                        >
                          {g.emoji} {g.short}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      className="soothe-custom-gift"
                      maxLength={24}
                      placeholder="或者自己写一张券（选填）：比如 陪你追完这部剧"
                      value={customGift}
                      onChange={(e) => setCustomGift(e.target.value)}
                    />
                  </div>
                  {error && (
                    <div className="form-error" role="alert">
                      {error}
                    </div>
                  )}
                  <button type="button" className="btn primary soothe-send" onClick={sendCard} disabled={sending}>
                    {sending ? "正在递台阶…" : `💌 递台阶 · 发给${partner?.name || "TA"}`}
                  </button>
                  <p className="studio-note">
                    递出后 TA 会收到这张台阶卡：可以「再哄哄」「勉强原谅」「好啦不气了」，也能收下补偿券、回你一句话。
                    小提示：先认真听她把委屈说完，再递这张卡，比什么话术都管用。
                  </p>
                </div>
                <aside className="soothe-preview">
                  <div className="soothe-preview-label">预览 · TA 会收到的样子</div>
                  <PaperCard card={previewCard} />
                </aside>
              </div>
            ) : (
              <div className="soothe-history">
                {cards.length === 0 ? (
                  <div className="soothe-empty">
                    <span aria-hidden="true">🧸</span>
                    <strong>还没有台阶卡</strong>
                    <p>写一张吧——认错不丢人，把她哄好才要紧。</p>
                    <button type="button" className="btn primary" onClick={() => setTab("write")}>
                      去写台阶卡
                    </button>
                  </div>
                ) : (
                  cards.map((c) => {
                    const incoming = c.toId === user?.id;
                    const r = c.reaction ? REACTIONS[c.reaction] : null;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className={`soothe-history-item ${incoming ? "incoming" : ""} ${r ? "" : "waiting"}`}
                        onClick={() => openReveal(c)}
                      >
                        <span className="soothe-history-top">
                          <strong>{incoming ? `${c.fromName} 递给你` : `我 → ${c.toName}`}</strong>
                          <time>{formatWhen(c.createdAt)}</time>
                        </span>
                        <span className="soothe-history-text">{c.apology}</span>
                        <span className="soothe-history-foot">
                          <span className={`soothe-badge badge-${c.reaction || "waiting"}`}>
                            {r ? `${r.emoji} ${r.label}` : incoming ? "等你回应" : "等 TA 回应…"}
                          </span>
                          <span className="soothe-history-gift">
                            {c.giftEmoji} {c.gift}
                            {c.giftClaimed ? " · 已收下 ✓" : ""}
                          </span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return node;
}
