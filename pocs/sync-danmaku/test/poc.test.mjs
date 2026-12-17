// Phase 0 POC 自动化验收：用两个 WebSocket 客户端模拟房主与跟随者，
// 验证房间同步、权限、版本冲突、弹幕校验/广播/历史、断线重连与 HTTP Range。
import { test } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { createPocServer } from "../server.mjs";

function connect(url) {
  const ws = new WebSocket(url);
  const queue = [];
  const waiters = [];

  ws.on("message", (raw) => {
    const msg = JSON.parse(raw.toString());
    for (let i = 0; i < waiters.length; i++) {
      if (waiters[i].predicate(msg)) {
        const w = waiters.splice(i, 1)[0];
        clearTimeout(w.timer);
        w.resolve(msg);
        return;
      }
    }
    queue.push(msg);
  });

  return {
    ws,
    open: () =>
      new Promise((resolve, reject) => {
        if (ws.readyState === 1) return resolve();
        ws.once("open", resolve);
        ws.once("error", reject);
      }),
    send: (msg) => ws.send(JSON.stringify(msg)),
    next(predicate = () => true, timeoutMs = 3000) {
      return new Promise((resolve, reject) => {
        const idx = queue.findIndex(predicate);
        if (idx >= 0) {
          const [msg] = queue.splice(idx, 1);
          resolve(msg);
          return;
        }
        const waiter = { predicate, resolve };
        waiter.timer = setTimeout(() => {
          const i = waiters.indexOf(waiter);
          if (i >= 0) waiters.splice(i, 1);
          reject(new Error(`等待消息超时: ${predicate}`));
        }, timeoutMs);
        waiters.push(waiter);
      });
    },
    close: () =>
      new Promise((resolve) => {
        if (ws.readyState === 3) return resolve();
        ws.once("close", resolve);
        ws.close();
      }),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("Phase 0 POC：同步观影 + 弹幕全流程", async (t) => {
  const { server, close } = createPocServer({ port: 0, host: "127.0.0.1" });
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(close);
  const port = server.address().port;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  const httpUrl = `http://127.0.0.1:${port}`;

  // —— 1. 加入房间：第一个加入者是房主 ——
  const host = connect(wsUrl);
  await host.open();
  host.send({ type: "hello", name: "小明", roomId: "home" });
  const hostWelcome = await host.next((m) => m.type === "welcome");
  assert.equal(hostWelcome.isHost, true);
  assert.equal(hostWelcome.hostId, hostWelcome.clientId);
  assert.equal(hostWelcome.snapshot.playing, false);
  assert.equal(hostWelcome.snapshot.revision, 0);
  assert.deepEqual(hostWelcome.danmaku, []);

  const follower = connect(wsUrl);
  await follower.open();
  follower.send({ type: "hello", name: "小红", roomId: "home" });
  const followerWelcome = await follower.next((m) => m.type === "welcome");
  assert.equal(followerWelcome.isHost, false);
  assert.equal(followerWelcome.hostId, hostWelcome.clientId);
  assert.equal(followerWelcome.snapshot.hostId, hostWelcome.clientId);
  const hostSeesJoin = await host.next((m) => m.type === "peer:join");
  assert.equal(hostSeesJoin.peer.name, "小红");
  assert.equal(hostSeesJoin.peers.length, 2);

  // —— 2. 时钟同步 ——
  const t0 = Date.now();
  host.send({ type: "sync:ping", t0 });
  const pong = await host.next((m) => m.type === "sync:pong");
  assert.equal(pong.t0, t0);
  assert.ok(Math.abs(pong.tServer - Date.now()) < 1000);

  // —— 3. 房主播放 → 双方收到权威状态 ——
  host.send({
    type: "room:command",
    commandId: "cmd-play",
    expectedRevision: 0,
    action: "play",
  });
  const hostState1 = await host.next((m) => m.type === "room:state");
  const followerState1 = await follower.next((m) => m.type === "room:state");
  assert.equal(hostState1.playing, true);
  assert.equal(hostState1.revision, 1);
  assert.equal(hostState1.commandId, "cmd-play");
  assert.equal(followerState1.playing, true);
  assert.equal(followerState1.revision, 1);
  assert.equal(followerState1.hostId, hostWelcome.clientId);

  // —— 4. 跟随者不能控制播放 ——
  follower.send({
    type: "room:command",
    commandId: "cmd-illegal",
    expectedRevision: 1,
    action: "pause",
  });
  const notHost = await follower.next((m) => m.type === "room:error");
  assert.equal(notHost.code, "NOT_HOST");
  assert.equal(hostWelcome.snapshot.playing, false);

  // —— 5. 房主 seek 到 30s，双方状态推进 ——
  host.send({
    type: "room:command",
    commandId: "cmd-seek",
    expectedRevision: 1,
    action: "seek",
    positionMs: 30_000,
  });
  const hostState2 = await host.next((m) => m.type === "room:state" && m.revision === 2);
  const followerState2 = await follower.next((m) => m.type === "room:state" && m.revision === 2);
  assert.ok(Math.abs(hostState2.positionMs - 30_000) < 500);
  assert.ok(Math.abs(followerState2.positionMs - 30_000) < 500);
  assert.equal(followerState2.playing, true);

  // —— 6. 版本冲突：旧 revision 的命令被拒绝并回发最新状态 ——
  host.send({
    type: "room:command",
    commandId: "cmd-stale",
    expectedRevision: 1,
    action: "pause",
  });
  const conflict = await host.next((m) => m.type === "room:error");
  assert.equal(conflict.code, "REVISION_CONFLICT");
  const resync = await host.next((m) => m.type === "room:state");
  assert.equal(resync.revision, 2);
  assert.equal(resync.playing, true);

  // —— 7. 弹幕：广播、校验、历史 ——
  host.send({ type: "danmaku:send", text: "  一起看呀  ", positionMs: 31_000, color: "#ffd166" });
  const dmHost = await host.next((m) => m.type === "danmaku:new");
  const dmFollower = await follower.next((m) => m.type === "danmaku:new");
  assert.equal(dmHost.item.text, "一起看呀");
  assert.equal(dmHost.item.name, "小明");
  assert.equal(dmHost.item.positionMs, 31_000);
  assert.equal(dmHost.item.color, "#ffd166");
  assert.equal(dmFollower.item.id, dmHost.item.id);

  follower.send({ type: "danmaku:send", text: "好呀好呀", positionMs: 32_000 });
  const dm2 = await host.next((m) => m.type === "danmaku:new" && m.item.text === "好呀好呀");
  assert.equal(dm2.item.color, "#ffffff");
  assert.equal(dm2.item.name, "小红");

  follower.send({ type: "danmaku:send", text: "   ", positionMs: 1000 });
  const emptyErr = await follower.next((m) => m.type === "room:error");
  assert.equal(emptyErr.code, "INVALID_DANMAKU");

  follower.send({ type: "danmaku:send", text: "长".repeat(61), positionMs: 1000 });
  const longErr = await follower.next((m) => m.type === "room:error");
  assert.equal(longErr.code, "INVALID_DANMAKU");

  follower.send({ type: "danmaku:send", text: "缺时间点" });
  const posErr = await follower.next((m) => m.type === "room:error");
  assert.equal(posErr.code, "INVALID_DANMAKU");

  follower.send({ type: "danmaku:history", mediaId: "demo" });
  const history = await follower.next((m) => m.type === "danmaku:history");
  assert.equal(history.items.length, 2);
  assert.deepEqual(
    history.items.map((i) => i.text),
    ["一起看呀", "好呀好呀"],
  );

  // —— 8. 弹幕频率限制（每分钟 30 条） ——
  // 此前已成功发送 1 条（好呀好呀），再发 29 条正好达到上限 30 条，下一条应被限流。
  for (let i = 0; i < 29; i++) {
    follower.send({ type: "danmaku:send", text: `刷屏 ${i}`, positionMs: 1000 + i });
  }
  follower.send({ type: "danmaku:send", text: "第 31 条", positionMs: 2000 });
  const rateErr = await follower.next((m) => m.type === "room:error", 3000);
  assert.equal(rateErr.code, "RATE_LIMITED");

  // —— 9. 跟随者断线重连：welcome 带回权威快照与弹幕历史 ——
  await follower.close();
  await host.next((m) => m.type === "peer:leave");
  const follower2 = connect(wsUrl);
  await follower2.open();
  follower2.send({ type: "hello", name: "小红", roomId: "home" });
  const welcome2 = await follower2.next((m) => m.type === "welcome");
  assert.equal(welcome2.isHost, false);
  assert.equal(welcome2.snapshot.revision, 2);
  assert.equal(welcome2.snapshot.playing, true);
  assert.ok(welcome2.snapshot.positionMs >= 30_000);
  assert.ok(welcome2.danmaku.length >= 2);

  // —— 10. 房主离开：控制权自动转给下一位 ——
  await host.close();
  const hostChanged = await follower2.next((m) => m.type === "host:changed");
  assert.equal(hostChanged.hostId, welcome2.clientId);
  const promoted = await follower2.next((m) => m.type === "room:state");
  assert.equal(promoted.hostId, welcome2.clientId);

  // —— 11. HTTP 静态资源与视频 Range ——
  const health = await fetch(`${httpUrl}/healthz`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);

  const page = await fetch(`${httpUrl}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type") ?? "", /text\/html/);
  assert.match(await page.text(), /同步观影/);

  const range = await fetch(`${httpUrl}/media/demo.mp4`, {
    headers: { range: "bytes=0-99" },
  });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get("content-length"), "100");
  assert.equal(range.headers.get("accept-ranges"), "bytes");
  assert.match(range.headers.get("content-range") ?? "", /^bytes 0-99\/\d+$/);
  const bytes = new Uint8Array(await range.arrayBuffer());
  assert.equal(bytes.length, 100);
  // MP4 的 ftyp box：前 4 字节是长度，随后是 "ftyp"
  assert.equal(Buffer.from(bytes.subarray(4, 8)).toString("ascii"), "ftyp");

  const fullHead = await fetch(`${httpUrl}/media/demo.mp4`, { method: "HEAD" });
  assert.equal(fullHead.status, 200);
  assert.ok(Number(fullHead.headers.get("content-length")) > 100_000);

  const traversal = await fetch(`${httpUrl}/..%2f..%2fpackage.json`);
  assert.ok([403, 404].includes(traversal.status));

  await follower2.close();
  await sleep(20);
});
