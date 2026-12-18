// SPDX-License-Identifier: AGPL-3.0-only
// 通话信令事件总线：App 的 WebSocket 收到 call:* 消息后转发给 CallOverlay
const listeners = new Set();

export const callBus = {
  on(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  emit(msg) {
    for (const fn of listeners) {
      try {
        fn(msg);
      } catch {
        /* 忽略单个监听器错误 */
      }
    }
  },
};
