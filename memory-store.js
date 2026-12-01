(function () {
  const memoryVersion = "2026-09-27-library-v1";
  const maxLocalReviews = 100;

  const playerProfiles = {
    BTN: {
      name: "BTN玩家",
      style: "松凶型 / 3bet偏高",
      note: "历史记录显示：该玩家BTN位置3bet频率高，翻后持续下注积极，河牌大注偏极化。",
      tags: ["BTN 3bet高", "翻后激进", "河牌极化"],
    },
    BB: {
      name: "BB玩家",
      style: "紧凶型 / 河牌少诈唬",
      note: "历史记录显示：该玩家翻前范围稳定，河牌大注偏价值，面对持续施压不轻易乱跟。",
      tags: ["翻前稳", "河牌价值多", "少诈唬"],
    },
    SB: {
      name: "SB玩家",
      style: "被动跟注型 / 防守偏宽",
      note: "历史记录显示：该玩家小盲防守偏宽，翻后喜欢跟到转牌，但主动加注通常较强。",
      tags: ["防守宽", "主动加注强", "转牌跟注多"],
    },
    default: {
      name: "对手A",
      style: "暂无稳定画像",
      note: "数据库里还没有足够样本。当前复盘会先按位置和行动线给出建议，后续牌局会逐步补全画像。",
      tags: ["样本不足", "先按局面分析"],
    },
  };

  function readMemory() {
    try {
      const memory = JSON.parse(localStorage.getItem("river-note-memory")) || {};
      return {
        reviews: Array.isArray(memory.reviews) ? memory.reviews : [],
        opponents: memory.opponents && typeof memory.opponents === "object" ? memory.opponents : {},
      };
    } catch {
      return { reviews: [], opponents: {} };
    }
  }

  function writeMemory(memory) {
    localStorage.setItem("river-note-memory", JSON.stringify(memory));
  }

  function migrateLocalMemory() {
    if (localStorage.getItem("river-note-memory-version") === memoryVersion) return;
    localStorage.removeItem("river-note-last-hand");
    localStorage.setItem("river-note-memory-version", memoryVersion);
  }

  function getOpponentKey(hand) {
    const name = hand.villainName?.trim();
    return name ? `name:${name}` : `position:${hand.villainPosition || "unknown"}`;
  }

  function hasNamedOpponent(hand) {
    return Boolean(hand.villainName?.trim());
  }

  function getFallbackProfile(hand) {
    const fallback = playerProfiles[hand.villainPosition] || playerProfiles.default;
    return {
      ...fallback,
      style: hand.villainStyle || fallback.style,
    };
  }

  function buildTemporaryProfile(hand, fallback = getFallbackProfile(hand)) {
    const position = hand.villainPosition || "未知位置";
    const key = `temporary:${hand.villainPosition || "unknown"}`;
    return {
      ...fallback,
      key,
      profileKey: key,
      name: `${position}临时对手`,
      style: hand.villainStyle || fallback.style || "本手临时画像",
      note: "未给对手命名或编号，本手只生成临时画像，不写入长期记忆。建议下次写“对手是老王 / 3号玩家 / 常客A”。",
      tags: ["临时画像", ...(fallback.tags || [])].slice(0, 3),
      position,
      positionCounts: {},
      tagCounts: {},
      stats: {
        threeBetCount: 0,
        fourBetPotCount: 0,
        bigPotCount: 0,
        showdownCount: 0,
        heroLostCount: 0,
      },
      recentReviewIds: [],
      lastPlayedAt: "",
      hands: 0,
      source: "temporary",
    };
  }

  function topItemsFromCountMap(countMap, limit = 3) {
    return Object.entries(countMap || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([key]) => key);
  }

  function buildOpponentNote(profile) {
    if (!profile?.hands) return profile?.note || "数据库里还没有足够样本。当前复盘会先按位置和行动线给出建议。";
    const topTags = topItemsFromCountMap(profile.tagCounts, 2);
    const position = topItemsFromCountMap(profile.positionCounts, 1)[0] || profile.position || "未知位置";
    const tendencies = [];
    if (profile.stats?.threeBetCount) tendencies.push("出现过3bet");
    if (profile.stats?.bigPotCount) tendencies.push("参与过大底池");
    if (profile.stats?.heroLostCount) tendencies.push("曾让Hero输大底池");
    const tendencyText = tendencies.length ? `，${tendencies.join("，")}` : "";
    const tagText = topTags.length ? `，高频标签：${topTags.join("、")}` : "";
    return `本地画像：已复盘${profile.hands}手，常见位置${position}${tagText}${tendencyText}。`;
  }

  function buildStoredProfileView(profile, fallback) {
    if (!profile) return fallback;
    const tags = topItemsFromCountMap(profile.tagCounts, 3);
    return {
      key: profile.key || null,
      profileKey: profile.key || null,
      name: profile.name || fallback.name,
      style: profile.style || fallback.style,
      note: buildOpponentNote(profile),
      tags: tags.length ? tags : fallback.tags,
      position: profile.position || null,
      tagCounts: profile.tagCounts || {},
      positionCounts: profile.positionCounts || {},
      stats: profile.stats || {},
      recentReviewIds: profile.recentReviewIds || [],
      lastPlayedAt: profile.lastPlayedAt || "",
      hands: profile.hands || 0,
      source: "local-db",
    };
  }

  function getOpponentProfile(hand) {
    const fallback = getFallbackProfile(hand);
    const memory = readMemory();
    const stored = hasNamedOpponent(hand) ? memory.opponents?.[getOpponentKey(hand)] : null;
    if (stored) return buildStoredProfileView(stored, fallback);
    if (hand.opponentProfileSnapshot) return { ...fallback, ...hand.opponentProfileSnapshot };
    if (hand.villainName) {
      return {
        ...fallback,
        name: hand.villainName,
        note: `这是第一次记录${hand.villainName}。当前先按这手牌的行动线和位置给出建议，后续会逐步形成画像。`,
        tags: ["新对手", ...(fallback.tags || [])].slice(0, 3),
      };
    }
    return buildTemporaryProfile(hand, fallback);
  }

  function pickReviewTags(hand) {
    const report = hand.report || {};
    const tags = [];
    const addTag = (tag) => {
      if (tag && !tags.includes(tag) && tags.length < 3) tags.push(tag);
    };
    const strength = report.meta?.strength || "";
    const texture = report.meta?.texture || "";
    const betSize = report.meta?.betSize || "";

    if (hand.result?.heroLostBigPot) addTag("大底池");
    if (strength.includes("超对")) addTag("超对");
    else if (strength.includes("顶对")) addTag("顶对");
    else if (strength.includes("中对") || strength.includes("底对")) addTag("中等牌力");
    else if (strength.includes("无成牌")) addTag("无成牌");
    else addTag(strength);

    if (betSize === "大注") addTag("大注压力");
    else if (texture && texture !== "干燥面") addTag(texture);

    addTag("3bet底池");
    addTag("翻牌防守");
    addTag(hand.gameType || "积分局");

    return tags.slice(0, 3);
  }

  function buildReviewRecord(hand) {
    const profile = getOpponentProfile(hand);
    const tags = pickReviewTags(hand);
    const bestAction = hand.report?.route?.[0]?.action || "跟注主线";
    const memory = hand.report?.memoryPoint || "下次先看牌力、牌面和下注尺度。";
    const potLabel = hand.fourBet ? "4bet底池" : "3bet底池";
    return {
      id: Date.now(),
      title: `${hand.heroPosition} ${hand.heroCards.join("")} vs ${hand.villainPosition}`,
      detail: `翻牌 ${hand.board.join(" ")} / 建议：${bestAction}`,
      heroPosition: hand.heroPosition,
      heroCards: hand.heroCards,
      board: hand.board,
      bestAction,
      memory,
      training: `${hand.heroPosition} vs ${hand.villainPosition} ${potLabel}`,
      villain: `${hand.villainPosition} ${profile.name}`,
      createdAt: new Date().toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" }),
      source: "文字复盘",
      favorite: false,
      tags,
      schema: hand.schema || null,
      report: hand.report || null,
      hand,
    };
  }

  function createOpponentProfile(hand, fallback) {
    const key = getOpponentKey(hand);
    return {
      key,
      name: hand.villainName || fallback.name || hand.villainPosition || "未知对手",
      position: hand.villainPosition || "未知",
      style: hand.villainStyle || fallback.style || "暂无稳定画像",
      hands: 0,
      lastPlayedAt: "",
      positionCounts: {},
      tagCounts: {},
      stats: {
        threeBetCount: 0,
        fourBetPotCount: 0,
        bigPotCount: 0,
        showdownCount: 0,
        heroLostCount: 0,
      },
      recentReviewIds: [],
    };
  }

  function updateOpponentProfile(memory, hand, reviewRecord) {
    const fallback = getFallbackProfile(hand);
    if (!hasNamedOpponent(hand)) {
      const temporaryProfile = buildTemporaryProfile(hand, fallback);
      hand.opponentProfileKey = `temporary:${hand.villainPosition || "unknown"}`;
      hand.opponentProfileSnapshot = temporaryProfile;
      return temporaryProfile;
    }

    const key = getOpponentKey(hand);
    const opponents = memory.opponents || {};
    const profile = opponents[key] || createOpponentProfile(hand, fallback);
    const tags = reviewRecord.tags || pickReviewTags(hand);

    profile.name = hand.villainName || profile.name || fallback.name;
    profile.position = hand.villainPosition || profile.position;
    profile.style = hand.villainStyle || profile.style || fallback.style;
    profile.hands = (profile.hands || 0) + 1;
    profile.lastPlayedAt = new Date().toISOString();
    profile.positionCounts = profile.positionCounts || {};
    profile.positionCounts[hand.villainPosition || "未知"] = (profile.positionCounts[hand.villainPosition || "未知"] || 0) + 1;
    profile.tagCounts = profile.tagCounts || {};
    tags.forEach((tag) => {
      profile.tagCounts[tag] = (profile.tagCounts[tag] || 0) + 1;
    });
    profile.stats = profile.stats || {};
    if (hand.threeBet) profile.stats.threeBetCount = (profile.stats.threeBetCount || 0) + 1;
    if (hand.fourBet) profile.stats.fourBetPotCount = (profile.stats.fourBetPotCount || 0) + 1;
    if (hand.result?.heroLostBigPot) profile.stats.bigPotCount = (profile.stats.bigPotCount || 0) + 1;
    if (hand.showdown) profile.stats.showdownCount = (profile.stats.showdownCount || 0) + 1;
    if (hand.result?.heroLostBigPot) profile.stats.heroLostCount = (profile.stats.heroLostCount || 0) + 1;
    profile.recentReviewIds = [reviewRecord.id, ...(profile.recentReviewIds || []).filter((id) => id !== reviewRecord.id)].slice(0, 5);
    profile.note = buildOpponentNote(profile);

    opponents[key] = profile;
    memory.opponents = opponents;
    hand.opponentProfileKey = key;
    hand.opponentProfileSnapshot = buildStoredProfileView(profile, fallback);
    return profile;
  }

  function rememberReview(hand) {
    const memory = readMemory();
    const reviewRecord = buildReviewRecord(hand);
    updateOpponentProfile(memory, hand, reviewRecord);
    reviewRecord.hand = hand;
    reviewRecord.villain = `${hand.villainPosition} ${hand.opponentProfileSnapshot?.name || getOpponentProfile(hand).name}`;
    memory.reviews = [reviewRecord, ...(memory.reviews || [])].slice(0, maxLocalReviews);
    writeMemory(memory);
    return reviewRecord;
  }

  function findReview(reviewId) {
    const memory = readMemory();
    return (memory.reviews || []).find((item) => String(item.id) === String(reviewId));
  }

  function toggleFavorite(reviewId) {
    const memory = readMemory();
    memory.reviews = (memory.reviews || []).map((review) =>
      String(review.id) === String(reviewId) ? { ...review, favorite: !review.favorite } : review,
    );
    writeMemory(memory);
    return memory;
  }

  window.DPMemoryStore = {
    readMemory,
    writeMemory,
    migrateLocalMemory,
    getOpponentProfile,
    pickReviewTags,
    rememberReview,
    findReview,
    toggleFavorite,
    topItemsFromCountMap,
    buildOpponentNote,
  };
})();
