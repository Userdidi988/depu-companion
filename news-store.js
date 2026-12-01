(function () {
  const NEWS_STORAGE_KEY = "dp-companion-news-v2";
  const apiOrigin = ["127.0.0.1", "localhost", ""].includes(window.location.hostname)
    ? "http://127.0.0.1:8787"
    : window.location.origin;

  const seedNews = [
    {
      id: "seed-news-001",
      title: "华语选手闯入国际主赛决赛桌",
      category: "德扑新闻",
      summary: "公开赛果显示，华语选手在大型赛事中取得亮眼成绩，决赛桌表现稳定。",
      body: "本条为演示内容。正式版本只发布公开来源可核验的数据，包括赛事名称、选手姓名、名次、奖金、参赛人次和来源链接。",
      source: "赛事公开信息整理",
      sourceUrl: "",
      status: "published",
      pinned: true,
      tags: ["德扑新闻", "华语选手", "决赛桌"],
      publishedAt: "2026-10-12",
      updatedAt: "2026-10-12",
    },
    {
      id: "seed-preview-001",
      title: "本周赛事预告：亚洲巡回赛与城市邀请赛",
      category: "赛事预告",
      summary: "以官方海报或公开赛程图为主，补充日期、城市、主赛买入和报名入口。",
      body: "本条为演示内容。正式版本优先展示官网海报、合作方海报或公开赛程图，再配一段简单介绍。",
      source: "赛事公开信息整理",
      sourceUrl: "",
      status: "published",
      pinned: true,
      tags: ["赛事预告", "海报", "亚洲巡回赛"],
      publishedAt: "2026-10-12",
      updatedAt: "2026-10-12",
    },
    {
      id: "seed-event-001",
      title: "华南城市扑克公开赛",
      category: "赛事预告",
      summary: "深圳 / 主赛多日赛程 / 官方海报待上传",
      body: "演示赛事预告。正式版本以海报贴图加短介绍为主，避免过长文字影响浏览效率。",
      source: "合作方投稿",
      sourceUrl: "",
      status: "published",
      pinned: false,
      tags: ["深圳", "赛事预告", "海报"],
      publishedAt: "2026-10-12",
      updatedAt: "2026-10-12",
    },
    {
      id: "seed-event-002",
      title: "亚洲巡回赛赛事介绍",
      category: "赛事介绍",
      summary: "赛事品牌、赛制结构、城市信息与上一期公开排名整理。",
      body: "演示赛事介绍。正式版本只引用公开发布的数据，包含赛事背景、主办方、赛制结构、城市信息和上一期排名。上一期排名示例：冠军A、亚军B、季军C。",
      source: "赛事公开信息整理",
      sourceUrl: "",
      status: "published",
      pinned: false,
      tags: ["赛事介绍", "上一期排名", "公开数据"],
      publishedAt: "2026-10-12",
      updatedAt: "2026-10-12",
    },
    {
      id: "seed-video-001",
      title: "德扑视频：决赛桌关键手回顾",
      category: "德扑视频",
      summary: "收录公开发布的视频链接、标题、来源和简短简介，先做展示，不做自动解析。",
      body: "演示德扑视频。正式版本会记录视频标题、来源、链接、发布时间和简介；自研大模型视频解析作为后续增强功能，暂不进入本轮栏目。",
      source: "公开视频整理",
      sourceUrl: "",
      status: "published",
      pinned: false,
      tags: ["德扑视频", "公开视频", "决赛桌"],
      publishedAt: "2026-10-12",
      updatedAt: "2026-10-12",
    },
  ];

  function today() {
    return new Date().toISOString().slice(0, 10);
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function readAll() {
    try {
      const stored = JSON.parse(localStorage.getItem(NEWS_STORAGE_KEY));
      if (Array.isArray(stored)) return stored;
    } catch {
      // Fall through to seed data.
    }
    writeAll(seedNews);
    return clone(seedNews);
  }

  function writeAll(items) {
    localStorage.setItem(NEWS_STORAGE_KEY, JSON.stringify(items));
  }

  function normalizeItem(item) {
    const date = today();
    return {
      id: item.id || `news-${Date.now()}`,
      title: item.title?.trim() || "未命名资讯",
      category: item.category || "赛事预告",
      summary: item.summary?.trim() || "等待补充摘要。",
      body: item.body?.trim() || "",
      source: item.source?.trim() || "人工录入",
      sourceUrl: item.sourceUrl?.trim() || "",
      imageUrl: item.imageUrl?.trim() || "",
      status: item.status || "draft",
      pinned: Boolean(item.pinned),
      tags: Array.isArray(item.tags)
        ? item.tags
        : String(item.tags || "")
            .split(/[,，、\s]+/)
            .map((tag) => tag.trim())
            .filter(Boolean),
      publishedAt: item.publishedAt || (item.status === "published" ? date : ""),
      updatedAt: date,
      agent: item.agent || null,
      verification: item.verification || null,
      sourceSnapshot: item.sourceSnapshot || null,
      reviewFeedback: item.reviewFeedback || null,
    };
  }

  function upsert(item) {
    const normalized = normalizeItem(item);
    const items = readAll();
    const index = items.findIndex((existing) => existing.id === normalized.id);
    if (index >= 0) {
      items[index] = { ...items[index], ...normalized };
    } else {
      items.unshift(normalized);
    }
    writeAll(items);
    return normalized;
  }

  function setStatus(id, status) {
    const items = readAll();
    const item = items.find((candidate) => candidate.id === id);
    if (!item) return null;
    item.status = status;
    item.updatedAt = today();
    if (status === "published" && !item.publishedAt) item.publishedAt = today();
    writeAll(items);
    return item;
  }

  function remove(id) {
    writeAll(readAll().filter((item) => item.id !== id));
  }

  function getPublished() {
    return readAll()
      .filter((item) => item.status === "published")
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || String(b.publishedAt).localeCompare(String(a.publishedAt)));
  }

  async function syncFromServer({ pushIfEmpty = false, admin = false } = {}) {
    try {
      const endpoint = admin ? `${apiOrigin}/api/news?scope=admin` : `${apiOrigin}/api/news`;
      const response = await fetch(endpoint, { credentials: "include" });
      if (!response.ok) throw new Error(`news ${response.status}`);
      const payload = await response.json();
      const remoteItems = Array.isArray(payload?.data?.items) ? payload.data.items : [];
      if (remoteItems.length) {
        writeAll(remoteItems);
        return remoteItems;
      }
      if (pushIfEmpty) {
        const localItems = readAll();
        await fetch(`${apiOrigin}/api/news`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: localItems }),
        });
        return localItems;
      }
    } catch {
      return readAll();
    }
    return readAll();
  }

  async function syncItemToServer(item) {
    try {
      await fetch(`${apiOrigin}/api/news`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item }),
      });
    } catch {
      // Local storage remains the offline fallback.
    }
  }

  async function removeItemFromServer(id) {
    try {
      await fetch(`${apiOrigin}/api/news`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deleteId: id }),
      });
    } catch {
      // Local storage remains the offline fallback.
    }
  }

  function buildAgentDraft() {
    return normalizeItem({
      id: `agent-${Date.now()}`,
      title: "智能体草稿：华语选手本周公开赛果整理",
      category: "德扑新闻",
      summary: "智能体发现多条公开德扑新闻线索，建议整理华语选手晋级、奖励圈和决赛桌表现，待人工核验来源后发布。",
      body: "这是模拟智能体草稿。正式接入后，智能体会记录来源链接、抓取时间、原文摘要和可信度，不直接发布到客户端。",
      source: "智能体模拟采集",
      sourceUrl: "",
      status: "draft",
      pinned: false,
      tags: ["智能体草稿", "待核验", "德扑新闻"],
    });
  }

  window.DPNewsStore = {
    readAll,
    writeAll,
    upsert,
    setStatus,
    remove,
    getPublished,
    buildAgentDraft,
    syncFromServer,
    syncItemToServer,
    removeItemFromServer,
    today,
  };
})();
