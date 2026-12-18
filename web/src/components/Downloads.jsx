// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useRef, useState } from "react";
import { api, formatClock, formatSize } from "../api.js";

const STATUS_LABELS = {
  queued: "排队中",
  downloading: "下载中",
  completed: "已完成，等待入库",
  imported: "已入库",
  error: "出错",
  removed: "已移除",
};

export default function Downloads({ showToast }) {
  const [tasks, setTasks] = useState([]);
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState("");
  const [mediaType, setMediaType] = useState("movie");
  const [busy, setBusy] = useState(false);
  const [ruleBusy, setRuleBusy] = useState(false);
  const [ruleForm, setRuleForm] = useState({
    name: "",
    feedUrl: "",
    keywords: "",
    exclude: "",
    mediaType: "movie",
  });
  const torrentRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const [downloadsData, rulesData] = await Promise.all([
        api("/api/downloads"),
        api("/api/rss-rules"),
      ]);
      setTasks(downloadsData.items || []);
      setRules(rulesData.items || []);
    } catch (err) {
      showToast(err.message);
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [load]);

  const addDownload = async (event) => {
    event.preventDefault();
    if (!source.trim()) {
      showToast("请填写磁力链接或种子地址");
      return;
    }
    setBusy(true);
    try {
      const added = await api("/api/downloads", {
        method: "POST",
        body: { source: source.trim(), mediaType },
      });
      setSource("");
      showToast(added?.existing ? "这个任务已经在下载器里了，已同步到列表" : "已提交到下载器");
      await load();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  const uploadTorrent = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("mediaType", mediaType);
      const added = await api("/api/downloads/torrent", { method: "POST", form });
      showToast(added?.existing ? "这个种子已经在下载器里了，已同步到列表" : "种子已提交到下载器");
      await load();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
      if (torrentRef.current) torrentRef.current.value = "";
    }
  };

  const removeTask = async (task) => {
    try {
      await api(`/api/downloads/${task.id}`, { method: "DELETE" });
      showToast("任务已移除");
      await load();
    } catch (err) {
      showToast(err.message);
    }
  };

  const addRule = async (event) => {
    event.preventDefault();
    if (!ruleForm.name.trim() || !ruleForm.feedUrl.trim()) {
      showToast("请填写规则名称和 RSS 地址");
      return;
    }
    setRuleBusy(true);
    try {
      await api("/api/rss-rules", { method: "POST", body: ruleForm });
      setRuleForm({ name: "", feedUrl: "", keywords: "", exclude: "", mediaType: "movie" });
      showToast("RSS 规则已添加");
      await load();
    } catch (err) {
      showToast(err.message);
    } finally {
      setRuleBusy(false);
    }
  };

  const toggleRule = async (rule) => {
    try {
      await api(`/api/rss-rules/${rule.id}`, {
        method: "PATCH",
        body: { enabled: !rule.enabled },
      });
      await load();
    } catch (err) {
      showToast(err.message);
    }
  };

  const checkRule = async (rule) => {
    try {
      const data = await api(`/api/rss-rules/${rule.id}/check`, { method: "POST" });
      const result = data.results?.[0];
      if (result?.error) showToast(`检查失败：${result.error}`);
      else showToast(`检查完成，新增 ${result?.added ?? 0} 个下载任务`);
      await load();
    } catch (err) {
      showToast(err.message);
    }
  };

  const removeRule = async (rule) => {
    try {
      await api(`/api/rss-rules/${rule.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      showToast(err.message);
    }
  };

  return (
    <div className="downloads-page">
      <div className="page-head">
        <h2>下载与入库</h2>
        <p className="muted">
          支持磁力链接、种子文件与 RSS 自动下载。下载完成后自动入库到媒体库，并让 Jellyfin
          扫描。资源来源由你自行提供，软件不预置索引站。
        </p>
      </div>

      <section className="panel">
        <h3>添加下载</h3>
        <form className="download-form" onSubmit={addDownload}>
          <input
            type="text"
            value={source}
            placeholder="粘贴 magnet:?xt=... 或 https://.../xxx.torrent"
            onChange={(event) => setSource(event.target.value)}
          />
          <select value={mediaType} onChange={(event) => setMediaType(event.target.value)} aria-label="媒体类型">
            <option value="movie">电影</option>
            <option value="music">音乐</option>
          </select>
          <button type="submit" className="btn primary" disabled={busy}>
            添加磁力 / 种子地址
          </button>
          <input
            ref={torrentRef}
            type="file"
            accept=".torrent"
            hidden
            onChange={(event) => uploadTorrent(event.target.files?.[0])}
          />
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => torrentRef.current?.click()}
          >
            上传 .torrent 文件
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>下载任务</h3>
          <span className="meta">{tasks.length} 个任务</span>
        </div>
        {loading && tasks.length === 0 && <div className="empty-line">加载中…</div>}
        {!loading && tasks.length === 0 && (
          <div className="empty-line">还没有下载任务。粘贴一个磁力链接试试吧。</div>
        )}
        <ul className="task-list">
          {tasks.map((task) => {
            const percent = Math.round((task.progress || 0) * 100);
            return (
              <li key={task.id} className="task-item">
                <div className="task-main">
                  <div className="task-title">
                    <span className="task-name">{task.name || "正在解析任务…"}</span>
                    <span className={`status-badge status-${task.status}`}>
                      {STATUS_LABELS[task.status] || task.status}
                    </span>
                  </div>
                  <div className="task-meta">
                    <span>{task.source_type === "magnet" ? "磁力" : "种子"}</span>
                    <span>{task.media_type === "music" ? "音乐" : "电影"}</span>
                    <span>{formatSize(task.size)}</span>
                    <span>{formatClock(task.created_at)}</span>
                    {task.error && <span className="task-error">{task.error}</span>}
                  </div>
                  {task.status === "downloading" || task.status === "queued" ? (
                    <div className="progress">
                      <div className="progress-bar" style={{ width: `${Math.max(2, percent)}%` }} />
                      <span className="progress-label">{percent}%</span>
                    </div>
                  ) : null}
                </div>
                <button type="button" className="btn ghost small" onClick={() => removeTask(task)}>
                  移除
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="panel">
        <h3>RSS 自动下载</h3>
        <p className="muted small-text">
          规则每 15 分钟自动检查一次。关键词用逗号分隔（任一命中即下载），留空表示全部匹配；排除词任一命中则跳过。
        </p>
        <form className="rule-form" onSubmit={addRule}>
          <input
            type="text"
            placeholder="规则名称（例如：每周新番）"
            value={ruleForm.name}
            onChange={(event) => setRuleForm({ ...ruleForm, name: event.target.value })}
          />
          <input
            type="text"
            placeholder="RSS 地址（https://...）"
            value={ruleForm.feedUrl}
            onChange={(event) => setRuleForm({ ...ruleForm, feedUrl: event.target.value })}
          />
          <input
            type="text"
            placeholder="关键词（逗号分隔，可留空）"
            value={ruleForm.keywords}
            onChange={(event) => setRuleForm({ ...ruleForm, keywords: event.target.value })}
          />
          <input
            type="text"
            placeholder="排除词（逗号分隔，可留空）"
            value={ruleForm.exclude}
            onChange={(event) => setRuleForm({ ...ruleForm, exclude: event.target.value })}
          />
          <select
            value={ruleForm.mediaType}
            onChange={(event) => setRuleForm({ ...ruleForm, mediaType: event.target.value })}
            aria-label="规则媒体类型"
          >
            <option value="movie">电影</option>
            <option value="music">音乐</option>
          </select>
          <button type="submit" className="btn primary" disabled={ruleBusy}>
            添加规则
          </button>
        </form>

        {rules.length === 0 ? (
          <div className="empty-line">还没有 RSS 规则。</div>
        ) : (
          <ul className="rule-list">
            {rules.map((rule) => (
              <li key={rule.id} className="rule-item">
                <div className="rule-main">
                  <div className="rule-title">
                    <b>{rule.name}</b>
                    <span className={`status-badge ${rule.enabled ? "status-imported" : "status-removed"}`}>
                      {rule.enabled ? "已启用" : "已停用"}
                    </span>
                    <span className="meta">{rule.media_type === "music" ? "音乐" : "电影"}</span>
                  </div>
                  <div className="rule-url">{rule.feed_url}</div>
                  <div className="rule-meta">
                    {rule.keywords ? `关键词：${rule.keywords}` : "关键词：全部"}
                    {rule.exclude ? ` · 排除：${rule.exclude}` : ""}
                    {rule.last_checked ? ` · 上次检查：${formatClock(rule.last_checked)}` : " · 尚未检查"}
                    {rule.last_error ? ` · 错误：${rule.last_error}` : ""}
                  </div>
                </div>
                <div className="rule-actions">
                  <button type="button" className="btn small" onClick={() => checkRule(rule)}>
                    立即检查
                  </button>
                  <button type="button" className="btn small" onClick={() => toggleRule(rule)}>
                    {rule.enabled ? "停用" : "启用"}
                  </button>
                  <button type="button" className="btn ghost small" onClick={() => removeRule(rule)}>
                    删除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
