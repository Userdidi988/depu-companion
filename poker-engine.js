function amountToNumber(amount) {
  return Number.parseFloat(String(amount).replace(/[^\d.]/g, "")) || 0;
}

function rankValue(rank) {
  return "23456789TJQKA".indexOf(rank);
}

function cardRank(card) {
  return String(card || "")[0];
}

function cardSuit(card) {
  return String(card || "").slice(-1);
}

function countBy(items) {
  return items.reduce((counts, item) => {
    counts[item] = (counts[item] || 0) + 1;
    return counts;
  }, {});
}

function hasStraight(ranks) {
  const values = [...new Set(ranks.map(rankValue).filter((value) => value >= 0))].sort((a, b) => a - b);
  if (values.includes(12)) values.unshift(-1);
  let run = 1;
  for (let index = 1; index < values.length; index += 1) {
    run = values[index] === values[index - 1] + 1 ? run + 1 : 1;
    if (run >= 5) return true;
  }
  return false;
}

function classifyHandStrength(hand) {
  const heroCards = hand.heroCards || [];
  const board = hand.board || [];
  const heroRanks = heroCards.map(cardRank);
  const boardRanks = board.map(cardRank);
  const allCards = [...heroCards, ...board].filter(Boolean);
  const allRanks = allCards.map(cardRank);
  const rankCounts = countBy(allRanks);
  const suitCounts = countBy(allCards.map(cardSuit));
  const pairedRanks = Object.entries(rankCounts).filter(([, count]) => count >= 2).map(([rank]) => rank);
  const tripRanks = Object.entries(rankCounts).filter(([, count]) => count >= 3).map(([rank]) => rank);
  const quadRanks = Object.entries(rankCounts).filter(([, count]) => count >= 4).map(([rank]) => rank);
  const rankedBoard = [...new Set(boardRanks)].sort((a, b) => rankValue(b) - rankValue(a));
  const topBoardRank = rankedBoard[0];
  const pairRank = heroRanks.find((rank) => boardRanks.includes(rank));
  const heroContributesToFlush = Object.entries(suitCounts).some(([suit, count]) => count >= 5 && heroCards.some((card) => cardSuit(card) === suit));
  const heroContributesToStraight = hasStraight(allRanks) && !hasStraight(boardRanks);

  if (quadRanks.length) return { key: "quads", label: "四条" };
  if (tripRanks.length && pairedRanks.some((rank) => !tripRanks.includes(rank))) {
    const heroTrip = tripRanks.some((rank) => heroRanks.includes(rank));
    return { key: "fullHouse", label: heroTrip ? "葫芦" : "公共牌葫芦结构" };
  }
  if (heroContributesToFlush) {
    const flushSuit = Object.entries(suitCounts).find(([, count]) => count >= 5)?.[0];
    const heroFlushRanks = heroCards.filter((card) => cardSuit(card) === flushSuit).map(cardRank).sort((a, b) => rankValue(b) - rankValue(a));
    const high = heroFlushRanks[0];
    return { key: "flush", label: high === "A" ? "A高同花" : high === "K" ? "K高同花" : "同花" };
  }
  if (heroContributesToStraight) return { key: "straight", label: "顺子" };
  if (tripRanks.some((rank) => heroRanks.includes(rank))) return { key: "set", label: "三条 / set" };
  if (pairedRanks.filter((rank) => heroRanks.includes(rank)).length >= 2) return { key: "twoPair", label: "两对" };

  if (heroRanks[0] === heroRanks[1] && rankValue(heroRanks[0]) > rankValue(topBoardRank)) {
    return { key: "overPair", label: "超对" };
  }
  if (!pairRank) return { key: "air", label: "无成牌 / 高张" };
  if (pairRank === topBoardRank) {
    const kickerRank = heroRanks.find((rank) => rank !== pairRank);
    const strongKicker = ["A", "K", "Q", "J"].includes(kickerRank);
    return {
      key: strongKicker ? "topPairGoodKicker" : "topPairWeakKicker",
      label: strongKicker ? "顶对好踢脚" : "顶对弱踢脚",
    };
  }

  const kickerRank = heroRanks.find((rank) => rank !== pairRank);
  const strongKicker = ["A", "K", "Q", "J"].includes(kickerRank);
  const pairLevel = rankedBoard.indexOf(pairRank) === 1 ? "中对" : "底对";
  return {
    key: "middlePair",
    label: `${pairLevel}${strongKicker ? "好踢脚" : "弱踢脚"}`,
    pairLevel: pairLevel === "中对" ? "middle" : "bottom",
    kicker: strongKicker ? "good" : "weak",
  };
}

function classifyBoardTexture(board) {
  const suits = board.map((card) => card.slice(-1));
  const ranks = board.map((card) => "23456789TJQKA".indexOf(card[0])).sort((a, b) => a - b);
  const sameSuitCount = Math.max(...suits.map((suit) => suits.filter((item) => item === suit).length));
  const connected = ranks.some((rank, index) => index > 0 && rank - ranks[index - 1] <= 2);
  const paired = new Set(board.map((card) => card[0])).size < board.length;

  if (sameSuitCount >= 3 && paired) return { key: "flushPaired", label: "同花完成且牌面对子" };
  if (sameSuitCount >= 3) return { key: "flushMade", label: "同花完成面" };
  if (paired) return { key: "paired", label: "牌面对子面" };
  if (sameSuitCount >= 2 && connected) return { key: "wet", label: "同花顺子动态面" };
  if (sameSuitCount >= 2) return { key: "flushDraw", label: "同花听牌面" };
  if (connected) return { key: "connected", label: "顺子连接面" };
  return { key: "dry", label: "干燥面" };
}

function classifyBetSize(hand) {
  const bet = amountToNumber(hand.focusBet || hand.flopBet);
  const pot = amountToNumber(hand.focusPot || hand.pot) || 18.5;
  const ratio = bet / pot;

  if (ratio >= 0.75) return { key: "big", label: "大注", ratio };
  if (ratio >= 0.45) return { key: "medium", label: "中注", ratio };
  return { key: "small", label: "小注", ratio };
}

function normalizeHeroState(heroState) {
  return heroState || {
    level: 3,
    label: "3状态｜尚佳",
    note: "状态尚佳，形象偏正面，打法以标准路线为主。",
  };
}

function detectScenario(hand, texture) {
  const text = String(hand.rawText || "");
  const focusStreet = hand.focusStreet || "flop";
  return {
    deepStack: /400BB|600BB|800BB|1000BB|深筹码|超深|双方有效后手大概(?:8000|10000|12000|16000|20000)|有效后手大概(?:8000|10000|12000|16000|20000)/i.test(text),
    riverCheckRaise: focusStreet === "river" && /check-raise|check raise|突然check-raise|第三次check[\s\S]*(?:all in|全下|raise|加注)|突然(?:check-raise|加注|all in|全下)/i.test(text),
    blockBetRaised: focusStreet === "river" && /block bet|封锁下注|只下注.*(?:五分之一|1\/5)|小注[\s\S]*(?:raise|加注)|(?:5倍|五倍)raise|raise到2300/i.test(text),
    riverDonkAllIn: focusStreet === "river" && /河牌[\s\S]*(?:突然直接all in|直接all in|领先推|donk|直接推|突然.*全下)/i.test(text),
    riverAllInPressure: focusStreet === "river" && /河牌[\s\S]*(?:all in|全下|推|直接下|打光|下剩下)|(?:all in|全下|推|打光)\s*\d+/i.test(text),
    turnBarrelAfterFlopRaise: /翻牌[\s\S]*(?:raise|加注|满池|反打)[\s\S]*转牌[\s\S]*(?:继续下注|继续打|半池|大注|下注)/i.test(text),
    missedDrawBluff: /同花没有完成|同花没到|顺子也没有完成|顺子.*没到|全部miss|只有7高|空气.*诈唬|三枪诈唬|miss draw/i.test(text),
    multiwayColdCall: /多人底池|四个人看翻牌|冷call|庄位冷call|多人/i.test(text),
    blockerConcern: /阻断|挡住|不阻断|blocker|拿A|拿A[♣♠♥♦]|手里.*A[♣♠♥♦]/i.test(text),
    pairedDowngrade: focusStreet === "river" && ["paired", "flushPaired"].includes(texture.key),
  };
}

function evaluateSpot(hand, profile) {
  const focusStreet = hand.focusStreet || "flop";
  const focusStreetLabel = focusStreet === "turn" ? "转牌" : focusStreet === "river" ? "河牌" : "翻牌";
  const focusBoard = hand.focusBoard?.length ? hand.focusBoard : hand.board;
  const focusBet = hand.focusBet || hand.flopBet;
  const focusedHand = { ...hand, board: focusBoard };
  const strength = classifyHandStrength(focusedHand);
  const texture = classifyBoardTexture(focusBoard);
  const betSize = classifyBetSize(hand);
  const profileStats = profile.stats || {};
  const profileTags = profile.tags || [];
  const profileTagCounts = profile.tagCounts || {};
  const profilePositionCounts = profile.positionCounts || {};
  const profileRecentReviewIds = profile.recentReviewIds || [];
  const hasTag = (pattern) => profileTags.some((tag) => pattern.test(tag)) || Object.keys(profileTagCounts).some((tag) => pattern.test(tag));
  const passiveVillain = profile.style.includes("被动") || hasTag(/被动|跟注/i);
  const valueHeavyVillain =
    profile.style.includes("少诈唬") ||
    hasTag(/价值|少诈唬/i) ||
    (profileStats.showdownCount >= 2 && profileStats.heroLostCount >= 1);
  const aggressiveVillain =
    profile.style.includes("激进") ||
    profile.style.includes("3bet偏高") ||
    hasTag(/激进|3bet|大底池/i) ||
    profileStats.threeBetCount >= 2;
  const profileSource = profile.source || "unknown";
  const profileForTraining = {
    profileKey: profile.profileKey || profile.key || null,
    name: profile.name || null,
    source: profileSource,
    hands: profile.hands || 0,
    position: profile.position || null,
    positionCounts: profilePositionCounts,
    style: profile.style || null,
    tags: profileTags.slice(0, 3),
    tagCounts: profileTagCounts,
    stats: profileStats,
    recentReviewIds: profileRecentReviewIds,
    lastPlayedAt: profile.lastPlayedAt || null,
    note: profile.note || null,
  };
  const profileEvidence =
    profileSource === "local-db"
      ? `本手参考了${profile.name || "该对手"}的长期画像：${profile.note || `已复盘${profile.hands || 0}手。`}`
      : profileSource === "temporary"
        ? "本手只使用临时对手画像。若想长期追踪，请在牌局描述中给对手命名或编号。"
        : profile.note || "当前没有稳定长期画像，先按牌局事实和位置行动线判断。";
  const heroState = normalizeHeroState(hand.heroState);
  const scenario = detectScenario(hand, texture);
  const strongMadeHand = ["straight", "flush", "fullHouse", "quads", "set"].includes(strength.key);
  const mediumMadeHand = ["twoPair", "overPair"].includes(strength.key);
  const topPairHand = ["topPairGoodKicker", "topPairWeakKicker"].includes(strength.key);

  let action = "过牌跟注";
  let title = "过牌跟注是主线，低频过牌加注。";
  let body = `${strength.label}面对${betSize.label}，先保留对手范围，不急着做大底池。`;
  let frequencies = { call: 68, raise: 14, fold: 18 };

  if (strength.key === "air") {
    action = betSize.key === "small" && texture.key === "dry" ? "低频继续，主线谨慎弃牌" : "过牌弃牌";
    title = betSize.key === "small" ? "没有成牌时只能低频继续，不要硬扛多街。" : "面对压力下注，弃牌是主线。";
    body = `没有成牌面对${betSize.label}，继续范围要收紧，避免被拖进多街大底池。`;
    frequencies = betSize.key === "small" ? { call: 30, raise: 5, fold: 65 } : { call: 16, raise: 4, fold: 80 };
  }

  if (strength.key === "middlePair") {
    action = betSize.key === "big" ? "控制损失，偏向弃牌" : "过牌跟注一次";
    title = betSize.key === "big" ? "中等牌力面对大注要收紧。" : "中对可以跟注一次，但不适合多街自动跟。";
    body = `${strength.label}有摊牌价值，但抗压有限。重点是控池，不是主动加注。`;
    frequencies = betSize.key === "big" ? { call: 28, raise: 4, fold: 68 } : { call: 58, raise: 8, fold: 34 };
  }

  if (strength.key === "topPairWeakKicker") {
    action = betSize.key === "big" ? "谨慎跟注，降低频率" : "过牌跟注";
    title = "顶对弱踢脚可以防守，但不适合扩大底池。";
    body = `顶对弱踢脚可以防守，但加注会让更差牌退出、让更强牌继续。`;
    frequencies = betSize.key === "big" ? { call: 48, raise: 6, fold: 46 } : { call: 66, raise: 10, fold: 24 };
  }

  if (strength.key === "topPairGoodKicker") {
    action = betSize.key === "big" && valueHeavyVillain ? "谨慎跟注，减少河牌抓诈" : "过牌跟注";
    title = betSize.key === "big" ? "顶对好踢脚仍可防守，但要尊重大注。" : "过牌跟注是主线，低频过牌加注。";
    body = `${strength.label}面对${betSize.label}，跟注能保留空气牌和较弱成牌。`;
    frequencies = betSize.key === "big" ? { call: 56, raise: 8, fold: 36 } : { call: 72, raise: 18, fold: 10 };

    if (texture.key !== "dry" && betSize.key !== "small") {
      title = "顶对可以继续，但动态牌面不能舒服跟到底。";
      body = `${strength.label}可以继续，但${texture.label}不能舒服跟到底。转牌要重新评估。`;
      frequencies = { call: 60, raise: 10, fold: 30 };
    }
  }

  if (strength.key === "overPair") {
    action = texture.key !== "dry" || betSize.key === "big" ? "控制底池，谨慎继续" : "价值下注或跟注";
    title = texture.key !== "dry" ? "超对可以继续，但动态面不能打成自动全下。" : "超对有价值，但仍要看下注尺度。";
    body = texture.key !== "dry"
      ? `超对面对${texture.label}，重点是控池和看转牌，不是把一对打成无脑大底池。`
      : `超对通常领先，但仍要保留对手较差成牌和诈唬。`;
    frequencies = texture.key !== "dry" ? { call: 54, raise: 8, fold: 38 } : { call: 64, raise: 22, fold: 14 };
  }

  if (["quads", "fullHouse"].includes(strength.key)) {
    action = betSize.key === "big" ? "继续防守，谨慎评估是否反加" : "价值下注或诱导";
    title = `${strength.label}属于强价值牌，但深筹码仍要看更大葫芦和四条。`;
    body = `${strength.label}通常有很强摊牌价值。超深筹码或河牌超池时，重点不是能不能继续，而是对手还有多少更强价值组合。`;
    frequencies = { call: 58, raise: 24, fold: 18 };
  }

  if (["flush", "straight", "set"].includes(strength.key)) {
    action = texture.key.includes("paired") || texture.key === "flushPaired" ? "强牌谨慎防守" : "价值下注或跟注";
    title = `${strength.label}是强牌，但牌面变化决定能不能打满。`;
    body = texture.key.includes("paired") || texture.key === "flushPaired"
      ? `${strength.label}在对子或同花完成牌面上不再是无条件坚果。面对大注要考虑葫芦、更高同花和极化范围。`
      : `${strength.label}有明显价值，可以继续从较弱成牌和听牌中获取价值。`;
    frequencies = texture.key.includes("paired") || texture.key === "flushPaired"
      ? { call: 56, raise: 10, fold: 34 }
      : { call: 54, raise: 30, fold: 16 };
  }

  if (strength.key === "twoPair") {
    action = texture.key !== "dry" || betSize.key === "big" ? "价值变薄，控制底池" : "价值下注";
    title = "两对有价值，但在对子/同花/顺子完成面要降级。";
    body = `${strength.label}通常领先很多一对牌，但牌面对子或听牌完成后，价值下注会变薄，面对加注尤其要谨慎。`;
    frequencies = texture.key !== "dry" || betSize.key === "big" ? { call: 50, raise: 8, fold: 42 } : { call: 50, raise: 28, fold: 22 };
  }

  const gtoBaseline = {
    title,
    action,
    reason: body,
    frequencies: { ...frequencies },
  };

  if (hand.result?.heroLostBigPot && focusStreet !== "flop" && strength.key === "overPair" && texture.key !== "dry") {
    action = "降低跟注频率，优先控池";
    title = "转牌完成强听牌后，超对不能只按价格自动跟。";
    body = `Hero仍是${strength.label}，但${focusStreetLabel}${focusBoard.at(-1)}让牌面变成${texture.label}。这里要先问对手价值范围是不是明显变强，再决定是否继续。`;
    frequencies = { call: 42, raise: 3, fold: 55 };
  }

  if (hand.result?.finalAction === "fold" && focusStreet === "river") {
    action = "河牌弃牌";
    title = "河牌面对全下，弃牌是纪律性更强的选择。";
    body = strongMadeHand
      ? `Hero是${strength.label}，已经有很强摊牌价值。河牌${focusBoard.at(-1) || ""}后仍要区分对手是价值极化，还是有足够错过听牌在开火。`
      : `Hero是${strength.label}，但河牌${focusBoard.at(-1) || ""}后牌面已经是${texture.label}。面对全下，中等牌力不需要被底池牵着走。`;
    frequencies = strongMadeHand ? { call: 48, raise: 2, fold: 50 } : { call: 22, raise: 0, fold: 78 };
  }

  if (scenario.blockBetRaised) {
    action = "小注被大加注后收紧防守";
    title = "这手的核心不是一对Q能不能价值，而是block bet被大raise后范围被压缩。";
    body = "小注本来是为了便宜摊牌和薄价值，但被接近5倍加注后，问题变成：对手是否真的会拿错过听牌大量反击你的封锁下注。没有明确攻击倾向时，顶对类牌应明显降频防守。";
    frequencies = { call: 34, raise: 0, fold: 66 };
  }

  if (scenario.riverCheckRaise) {
    action = scenario.deepStack ? "河牌被check-raise后谨慎防守" : action;
    title = "河牌主动下注后被check-raise，先数价值组合，再谈抓诈。";
    body = scenario.deepStack
      ? "深筹码里河牌check-raise all in极度极化。你要先判断对手价值组合是否足够自然，再看诈唬是否有合适阻断牌和路线支撑；不能只因为自己牌面强就自动付。"
      : "河牌check-raise通常比普通下注更强。除非对手有明确过度诈唬倾向，否则抓诈频率要比面对普通下注更低。";
    frequencies = scenario.deepStack ? { call: 38, raise: 4, fold: 58 } : { call: 44, raise: 4, fold: 52 };
  }

  if (scenario.riverDonkAllIn) {
    action = "河牌领先全下给更高尊重";
    title = "河牌突然领先全下，不要只按牌力绝对值继续。";
    body = "普通玩家突然donk all in通常价值密度偏高。这里要问的是：他有没有足够自然的错过听牌会这样打？如果没有，强一对、两对甚至小同花都要降级。";
    frequencies = { call: 36, raise: 0, fold: 64 };
  }

  if (scenario.riverAllInPressure && scenario.turnBarrelAfterFlopRaise && ["topPairGoodKicker", "topPairWeakKicker", "overPair", "twoPair"].includes(strength.key)) {
    action = "河牌弃牌是主线";
    title = "翻牌被加注、转牌继续、河牌全下，顶对类牌已经不是普通防守。";
    body = `这条线不是单次大注，而是翻牌加压、转牌继续、河牌打光。Hero是${strength.label}，但${texture.label}让对手价值端明显变厚；没有明确过度诈唬记录时，弃牌不是软，是止损。`;
    frequencies = { call: 26, raise: 0, fold: 74 };
  }

  if (scenario.missedDrawBluff) {
    action = scenario.blockerConcern ? "阻断牌不足时减少三枪诈唬" : "诈唬需要对手弃牌范围支撑";
    title = "miss draw开大枪，关键不是故事能不能讲通，而是阻断牌和弃牌范围。";
    body = scenario.blockerConcern
      ? "这类河牌诈唬必须看你挡住了什么强牌、又没有挡住什么错过听牌。如果你不阻断对手继续范围，反而挡住他的miss draw，三枪诈唬的质量会明显下降。"
      : "如果对手河牌有大量一对或两对会弃，诈唬有空间；如果他范围集中在强成牌或不爱弃牌，故事再完整也不够。";
    frequencies = { call: 0, raise: 28, fold: 72 };
  }

  if (scenario.multiwayColdCall) {
    title = "多人底池的冷call范围要给更多尊重。";
    body = "多人底池里，冷call一个加注或河牌突然反打，通常比单挑池更少空气牌。报告建议先把对手范围往强听牌、慢打强牌和成牌价值端移动。";
    frequencies = { call: Math.max(28, frequencies.call - 12), raise: Math.max(0, frequencies.raise - 8), fold: Math.min(76, frequencies.fold + 20) };
  }

  if (passiveVillain && betSize.key !== "small") {
    frequencies = {
      call: Math.max(12, frequencies.call - 12),
      raise: Math.max(2, frequencies.raise - 4),
      fold: Math.min(86, frequencies.fold + 16),
    };
  }

  if (heroState.level <= 2 && !action.includes("弃牌")) {
    frequencies = {
      call: Math.max(16, frequencies.call - 8),
      raise: Math.max(2, frequencies.raise - 6),
      fold: Math.min(82, frequencies.fold + 14),
    };
  }

  gtoBaseline.title = title;
  gtoBaseline.action = action;
  gtoBaseline.reason = body;
  gtoBaseline.frequencies = { ...frequencies };

  const route = [
    {
      stage: "当前最佳行动",
      action,
      note:
        strength.key === "air"
          ? "没有稳定摊牌价值时，不要为了证明自己而进入多街大底池。"
          : texture.key !== "dry"
            ? "当前牌力可以防守，但动态牌面会放大转牌压力，不能把跟注理解成一路跟到底。"
            : "当前牌力有摊牌价值，跟注可以保留对手空气牌和较弱成牌。",
    },
    {
      stage: "转牌计划",
      action: action.includes("弃牌")
        ? "主线弃牌后不进入后续街"
        : texture.key === "dry"
          ? "安全转牌继续评估小中尺度下注"
          : "动态转牌降低自动跟注频率",
      note:
        action.includes("弃牌")
          ? "如果选择低频继续，也必须依赖转牌改善或对手明显放缓。"
          : texture.key === "dry"
            ? "干燥面变化少，可以更多按下注尺度和对手频率继续。"
            : "同花、顺子或高张完成时，对手持续下注范围会更强。",
    },
    {
      stage: "河牌计划",
      action: action.includes("弃牌")
        ? "避免被迫英雄跟注"
        : valueHeavyVillain
          ? "尊重大注，减少抓诈"
          : "面对极化大注结合阻断牌抓诈",
      note: action.includes("弃牌")
        ? "这类牌力的主要盈利来自翻牌及时止损，而不是后续街硬撑。"
        : valueHeavyVillain
          ? "对手画像偏价值下注，河牌大注不宜机械英雄跟注。"
          : "激进画像允许保留一部分抓诈，但要看下注尺度和公共牌变化。",
    },
  ];

  const tags = [];
  const addTag = (tag) => {
    if (tag && !tags.includes(tag) && tags.length < 3) tags.push(tag);
  };
  if (hand.result?.heroLostBigPot) addTag("大底池");
  addTag(strength.label);
  if (texture.key !== "dry") addTag(texture.label);
  addTag(hand.fourBet ? "4bet底池" : hand.threeBet ? "3bet底池" : "单加注底池");
  addTag(betSize.key === "big" ? "大注压力" : betSize.label);
  const verdict = {
    reason:
      strength.key === "air"
        ? "当前缺少摊牌价值，继续需要依赖后门权益和对手小尺度下注。"
        : texture.key !== "dry"
          ? `${strength.label}有摊牌价值，但${texture.label}会让对手的强听牌和强成牌更多，跟注是防守，不是放松。`
          : `${strength.label}有摊牌价值，跟注比加注更能保留对手空气牌。`,
    risk:
      texture.key === "dry"
        ? "转牌A/K或对手突然加大下注尺度时，要重新评估范围优势。"
        : "牌面存在明显变化，转牌同花、顺子或高张完成时要降低自动跟注频率。",
    profile: valueHeavyVillain
      ? "对手画像偏价值下注，河牌大注需要更谨慎，不能机械抓诈。"
      : "对手画像偏激进，可以保留一部分抓诈组合，但必须结合下注尺度。",
  };
  if (scenario.blockBetRaised) {
    verdict.reason = "你的block bet已经把自己范围暴露成薄价值/控池为主，对手大幅加注后，顶对类牌不再是普通价值防守牌。";
    verdict.risk = "如果对手不是明确会攻击小注的人，这类raise价值密度很高；没有梅花或关键阻断牌时，硬跟会很亏。";
    verdict.profile = "只有确认对手会专门攻击封锁下注，才扩大抓诈频率；未知对手先按价值偏重处理。";
  }
  if (scenario.riverCheckRaise) {
    verdict.reason = "河牌check-raise all in不是普通下注，它要求对手既有足够价值组合，也有足够自然诈唬组合。先数范围，再看价格。";
    verdict.risk = "深筹码下，很多玩家河牌check-raise诈唬不足。强牌也可能只是抓诈牌，不等于自动付清。";
    verdict.profile = aggressiveVillain ? "对手激进会增加抓诈空间，但仍要看他是否敢在河牌用大额全下诈唬。" : "无明确激进画像时，河牌check-raise应默认更偏价值。";
  }
  if (scenario.riverAllInPressure && scenario.turnBarrelAfterFlopRaise) {
    verdict.reason = "这手不是单看河牌价格，而是要看整条下注线：翻牌被加注、转牌继续开火、河牌全下，普通玩家的价值密度会明显上升。";
    verdict.risk = "顶对或超对在同花完成、牌面对子后会大幅降级。没有对手长期过度开火记录时，硬抓诈的长期收益很差。";
    verdict.profile = "只有牌库证明这个对手会用错过听牌三街猛打，才提高跟注频率；未知对手先按强价值处理。";
  }
  if (scenario.missedDrawBluff) {
    verdict.reason = "这手的重点是诈唬质量：故事线、阻断牌、对手弃牌范围三项必须同时过关。";
    verdict.risk = "如果你挡住了对手的miss draw，或者没有挡住他的强牌，河牌大额诈唬会变成漂亮但亏钱的故事。";
    verdict.profile = "对手能不能弃掉一对/两对，比你能不能代表强牌更重要。";
  }
  const practicalAdjustment = (() => {
    if (scenario.blockBetRaised) {
      return {
        title: "实战偏离：block bet被大raise后收紧",
        action,
        reason: "普通玩家面对小注很少无计划地大幅反击。除非牌库证明他会攻击封锁下注，否则实战要比理论防守更谨慎。",
      };
    }
    if (scenario.riverCheckRaise) {
      return {
        title: "实战偏离：河牌check-raise默认偏价值",
        action,
        reason: "尤其是深筹码局，河牌check-raise all in对心理和范围要求都很高。未知对手不要把它当普通极化下注处理。",
      };
    }
    if (scenario.riverAllInPressure && scenario.turnBarrelAfterFlopRaise) {
      const reason = strongMadeHand
        ? `${strength.label}是强牌，但连续三街压力会让对手范围更极化；实战重点是判断他有没有足够诈唬，不是把强牌自动打满。`
        : mediumMadeHand
          ? "普通玩家连续三街加压，尤其在同花完成或牌面对子后，空气比例通常不够。实战可以比理论更快给中等强牌降级。"
          : "普通玩家连续三街加压，尤其在同花完成或牌面对子后，空气比例通常不够。实战可以比理论更快放掉顶对类牌。";
      return {
        title: "实战偏离：连续施压线默认偏强",
        action,
        reason,
      };
    }
    if (scenario.missedDrawBluff) {
      return {
        title: "实战偏离：诈唬先看阻断牌质量",
        action,
        reason: "高阶诈唬不是把故事讲完，而是选择最适合讲故事的牌。阻断牌差时，宁愿减少大额诈唬频率。",
      };
    }
    if (heroState.level <= 2) {
      return {
        title: "实战偏离：状态不稳时收紧",
        action: "降低边缘跟注和加注频率",
        reason: `${heroState.label}下，复杂抓诈和薄价值下注容易变形。此时偏离不是变怂，而是先保护长期胜率。`,
      };
    }
    if (hand.result?.heroLostBigPot && focusStreet !== "flop" && texture.key !== "dry") {
      return {
        title: "实战偏离：深筹码动态面收紧",
        action,
        reason: "筹码深、牌面完成听牌、对手持续下注时，超对要比标准防守更谨慎，不能被底池价格牵着走。",
      };
    }
    if (valueHeavyVillain && betSize.key !== "small") {
      return {
        title: "实战偏离：尊重价值型大注",
        action: "减少英雄跟注",
        reason: "对手画像偏少诈唬时，大注的价值密度更高，实战路线应比理论频率更收紧。",
      };
    }
    if (aggressiveVillain && strength.key !== "air") {
      return {
        title: "实战偏离：保留抓诈，不主动放大底池",
        action,
        reason: "对手偏激进时可以保留一部分防守和抓诈，但仍要让对手继续犯错，不急着用加注把空气牌赶走。",
      };
    }
    return {
      title: "实战偏离：按基准执行",
      action,
      reason: "当前筹码、位置和对手画像没有明显要求大幅偏离，标准路线就是最稳的路线。",
    };
  })();
  const exploitThought = (() => {
    if (scenario.blockBetRaised) {
      return {
        title: "Exploit思路（针对性打法）",
        action: "只针对会攻击小注的人抓诈",
        reason: "如果对手平时看到小注就喜欢raise，可以用AQ这类牌保留一部分防守；如果他偏价值，block bet被大raise后应该大幅弃牌。",
      };
    }
    if (scenario.riverCheckRaise) {
      return {
        title: "Exploit思路（针对性打法）",
        action: "把河牌check-raise当成强信号",
        reason: "多数玩家河牌check-raise诈唬不足。只有对手有明确过度激进记录时，才把抓诈频率拉回去。",
      };
    }
    if (scenario.riverAllInPressure && scenario.turnBarrelAfterFlopRaise) {
      return {
        title: "Exploit思路（针对性打法）",
        action: "尊重连续三街压力",
        reason: "如果牌库里没有这个人用错过听牌连续开火的记录，就不要因为他看起来凶而硬抓。等他被记录成过度诈唬后，再针对性放宽跟注。",
      };
    }
    if (scenario.missedDrawBluff) {
      return {
        title: "Exploit思路（针对性打法）",
        action: "挑更好的阻断牌开大枪",
        reason: "面对会弃牌的玩家可以诈唬，但要优先选择阻断坚果、不过度阻断对手miss draw的组合。",
      };
    }
    if (valueHeavyVillain && betSize.key !== "small") {
      return {
        title: "Exploit思路（针对性打法）",
        action: "比GTO更少抓诈",
        reason: "如果这个对手平时很少诈唬，大注和多街持续下注往往更偏价值。这里可以故意偏离标准防守频率，少付边缘跟注。",
      };
    }
    if (aggressiveVillain && strength.key !== "air") {
      return {
        title: "Exploit思路（针对性打法）",
        action: "让激进玩家继续下注",
        reason: "如果对手喜欢施压或过度诈唬，不急着加注赶走空气牌。用跟注保留他的错误，让他在后续街继续把筹码放进来。",
      };
    }
    if (hand.result?.finalAction === "fold" && focusStreet === "river") {
      return {
        title: "Exploit思路（针对性打法）",
        action: "识别河牌全下是否价值过重",
        reason: "面对普通池里的突然全下，要看这个玩家有没有足够诈唬。如果现场池子里这类玩家很少拿空气牌全下，弃牌可以比理论更果断。",
      };
    }
    if (texture.key !== "dry" && betSize.key !== "small") {
      return {
        title: "Exploit思路（针对性打法）",
        action: "动态面尊重持续火力",
        reason: "很多普通玩家在听牌完成后持续下注偏价值。除非你确认他会过度诈唬，否则在动态面可以比GTO更收紧。",
      };
    }
    return {
      title: "Exploit思路（针对性打法）",
      action: "先按基准，等待画像变清楚",
      reason: "没有明确对手漏洞时，不要为了针对而针对。先用GTO基准保护自己，等牌库积累出对手偏差后再扩大偏离。",
    };
  })();
  const practicalReminder = (() => {
    if (heroState.level <= 2 || hand.result?.heroLostBigPot || action.includes("弃牌") || frequencies.fold >= 50) {
      return {
        tone: "discipline",
        title: "纪律提醒",
        text:
          strength.key === "overPair" && texture.key !== "dry"
            ? "别让一对大牌替你做决定。能放下大牌的人，才是真的能长期赢。"
            : "这不是怂，是止损。稳定盈利靠的不是每手都赢，而是知道哪一手不该再付。",
        reason: "牌面、下注尺度或自身状态已经要求降低波动。",
      };
    }
    if (heroState.level >= 4 || (texture.key === "dry" && strength.key !== "air" && aggressiveVillain)) {
      return {
        tone: "confidence",
        title: "气势提醒",
        text: "这类优势局面不用怕，位置、范围和形象都支持你把优势打出来。下注不是逞强，是兑现优势。",
        reason: "Hero状态和局面条件支持更主动的价值获取。",
      };
    }
    return {
      tone: "discipline",
      title: "纪律提醒",
      text: "按计划打，不被一张转牌或一次下注带走节奏。先守住正确决策，结果自然会回到长期里。",
      reason: "当前局面以标准路线和稳定执行为主。",
    };
  })();
  const score = Math.max(42, Math.min(92, Math.round(frequencies.call + frequencies.raise * 0.5 - frequencies.fold * 0.2 + (strength.key.includes("topPair") || strength.key === "overPair" ? 14 : 0))));
  const potLabel = hand.fourBet ? "4bet底池" : hand.threeBet ? "3bet底池" : "单加注底池";
  const summary = `${hand.gameType || "积分局"}｜${hand.heroPosition} ${hand.heroCards.join("")} vs ${hand.villainPosition}｜${focusStreetLabel} ${focusBoard.join(" ")}｜面对${betSize.label}下注 ${focusBet}`;
  const spotLabel = `${hand.heroPosition} vs ${hand.villainPosition} ${potLabel} ${focusStreetLabel}决策`;
  const coachTakeaway =
    hand.result?.heroLostBigPot
      ? "输大底池不一定错，关键是找出哪一街开始被价格和情绪绑住。"
      : strength.key === "air"
      ? "核心是及时止损，不用无摊牌价值的牌硬撑。"
      : texture.key !== "dry"
        ? `${texture.label}可以防守，但跟注不是承诺跟到底。`
        : "别急着证明自己，跟注保留对手空气牌。";
  const primaryRisk = (() => {
    if (strongMadeHand) {
      return {
        title: `不要把${strength.label}自动打满`,
        text: `${strength.label}是强价值牌，但在${texture.label}和大额压力下，仍要先评估对手更强组合与诈唬密度。`,
      };
    }
    if (strength.key === "overPair") {
      return {
        title: "不要把超对自动打成全部筹码",
        text: "深筹码动态面里，超对很强但不是坚果。转牌完成听牌后要重新估算对手范围。",
      };
    }
    if (strength.key === "twoPair") {
      return {
        title: "两对在动态面会快速降级",
        text: "两对能吃很多一对牌，但同花、顺子或牌面对子后，价值会被明显稀释。",
      };
    }
    if (topPairHand) {
      return {
        title: "不要把顶对过早转成加注",
        text: "加注会让空气牌和更差成牌退出，留下来的范围往往更强。",
      };
    }
    return {
      title: "不要用边缘牌硬扛多街",
      text: "当前牌力抗压能力有限，继续前要确认下注尺度、后门权益和对手倾向。",
    };
  })();
  const risks = [
    primaryRisk,
    {
      title: texture.key === "dry" ? "转牌高张仍要重新评估" : "动态转牌不能自动继续",
      text:
        texture.key === "dry"
          ? "A/K或突然加大下注尺度会改变双方范围优势，不能只因为翻牌跟了就继续跟。"
          : "同花、顺子或高张完成后，对手持续下注会更偏价值和强听牌。跟注频率要下降。",
    },
  ];
  const adjustments = [
    {
      condition: "如果对手偏激进",
      advice: aggressiveVillain ? "可以保留更多抓诈组合，但仍以跟注控制底池为主。" : "不要主动放大底池，先让对手用空气牌继续下注。",
    },
    {
      condition: "如果对手偏价值",
      advice: valueHeavyVillain ? "河牌大注要明显收紧，减少英雄跟注。" : "大注街仍要看牌面变化，不要把翻牌结论机械带到河牌。",
    },
  ];
  const memoryPoint =
    scenario.blockBetRaised
      ? "block bet被大raise后，先问对手是否会攻击小注；没有证据时，薄价值牌要快速降级。"
      : scenario.riverCheckRaise
        ? "河牌check-raise all in不是普通大注，先数价值组合和自然诈唬，再决定是否抓。"
        : scenario.riverAllInPressure && scenario.turnBarrelAfterFlopRaise
          ? strongMadeHand
            ? "强成牌遇到连续三街压力，要从“我牌很强”切换到“对手是否足够极化，且有没有更强组合”。"
            : mediumMadeHand
              ? "中等强牌面对连续三街压力要降级，不要只看最后一口价。"
              : "翻牌被加注、转牌继续、河牌全下是一整条压力线；顶对类牌要按整条线降级，不要只看最后一口价。"
        : scenario.missedDrawBluff
          ? "miss draw三枪诈唬要看阻断牌质量；故事讲得通，不代表这张牌适合开枪。"
          : strength.key === "air"
      ? "无成牌面对压力下注，盈利来自及时止损，不是硬撑到河牌。"
      : hand.result?.heroLostBigPot
        ? "输大底池后先复盘转牌和河牌是否被价格锁定，不要只怪最后一次跟注。"
      : strength.key === "overPair"
        ? "深筹码动态面，超对要会控池，转牌完成听牌后重新评估。"
      : strength.key === "middlePair"
        ? "中等摊牌价值可以跟一次，但不要自动付三条街。"
        : texture.key !== "dry"
          ? strongMadeHand
            ? `${strength.label}在动态面仍是强牌，但下注线变重时要评估更强组合和价值变薄。`
            : mediumMadeHand
              ? `${strength.label}在动态面要控制底池，转牌/河牌完成听牌后重新评估。`
              : topPairHand
                ? "动态面顶对能防守，但每张转牌都要重新问：对手范围是不是更强了？"
                : "动态面继续前先看权益和下注尺度，不要自动进入大底池。"
          : topPairHand
            ? "顶对好踢脚面对小注，先防守范围，不急着加注证明自己。"
            : `${strength.label}面对小注可按标准路线执行，但仍要保留转牌重新评估。`;
  const coreConflict = (() => {
    if (scenario.riverAllInPressure && scenario.turnBarrelAfterFlopRaise) return `${strength.label} vs 连续三街压力线`;
    if (scenario.riverCheckRaise) return `${strength.label} vs 河牌check-raise极化范围`;
    if (scenario.blockBetRaised) return `薄价值/block bet vs 河牌大幅加注`;
    if (scenario.missedDrawBluff) return `错过听牌诈唬 vs 阻断牌质量`;
    if (texture.key !== "dry") return `${strength.label} vs ${texture.label}持续变化`;
    return `${strength.label} vs ${betSize.label}压力`;
  })();
  const professionalAnalysis = (() => {
    if (scenario.riverAllInPressure && scenario.turnBarrelAfterFlopRaise) {
      return "这手要看整条下注线，不是只看河牌价格。翻牌被加注、转牌继续、河牌全下，会让普通玩家的价值密度明显变高。";
    }
    if (scenario.riverCheckRaise) return "河牌check-raise不是普通下注，它要求对手同时拥有足够价值组合和自然诈唬组合。先数范围，再看价格。";
    if (scenario.blockBetRaised) return "block bet被大幅加注后，自己的薄价值范围被压缩。没有对手会攻击小注的证据时，应明显收紧。";
    if (scenario.missedDrawBluff) return "诈唬质量取决于故事线、阻断牌和对手弃牌范围。只讲得通故事，不代表这张牌适合开枪。";
    return verdict.reason;
  })();
  const finalAdvice = `${practicalAdjustment.action || action}。${memoryPoint}`;
  const keyMistakes = [
    risks[0]?.title,
    risks[1]?.title,
    scenario.riverAllInPressure && scenario.turnBarrelAfterFlopRaise ? "不要只看河牌价格，要看整条压力线" : "",
    scenario.blockBetRaised ? "小注被大raise后不要机械按顶对防守" : "",
    scenario.missedDrawBluff ? "诈唬前先检查阻断牌是否真的合格" : "",
  ].filter(Boolean).slice(0, 3);
  const trainingData = {
    playerQuestion: hand.rawText || "",
    handFacts: summary,
    coreConflict,
    professionalAnalysis,
    profileEvidence,
    opponentProfile: profileForTraining,
    gtoThought: gtoBaseline.reason,
    exploitThought: exploitThought.reason,
    finalAdvice,
    keyMistakes,
    memoryPoint,
  };

  return {
    title,
    body,
    score,
    summary,
    spotLabel,
    coachTakeaway,
    gtoBaseline,
    exploitThought,
    practicalAdjustment,
    practicalReminder,
    heroState,
    call: frequencies.call,
    raise: frequencies.raise,
    fold: frequencies.fold,
    route,
    verdict,
    risks,
    adjustments,
    memoryPoint,
    coreConflict,
    professionalAnalysis,
    finalAdvice,
    keyMistakes,
    profileEvidence,
    trainingData,
    tags,
    meta: {
      strength: strength.label,
      texture: texture.label,
      betSize: betSize.label,
      focusStreet: focusStreetLabel,
    },
  };
}

window.PokerEngine = {
  classifyHandStrength,
  classifyBoardTexture,
  classifyBetSize,
  evaluateSpot,
};
