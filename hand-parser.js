(function () {
  let defaultHand = null;
  const vocabulary = typeof require === "function" ? require("./poker-vocabulary.js") : window.DPPokerVocabulary;

  function configure(options = {}) {
    defaultHand = options.defaultHand || defaultHand;
  }

  function attachReport(hand) {
    const withReport = window.DPReportBuilder?.attachReport ? window.DPReportBuilder.attachReport(hand) : { ...hand };
    if (window.DPLLMAdapter?.attachDraft) return window.DPLLMAdapter.attachDraft(withReport, { rawText: hand.rawText });
    return withReport;
  }

  function normalizeTestValue(value) {
    return Array.isArray(value) ? value.join("") : String(value || "");
  }

  function compareParsedHand(hand, expected) {
    return Object.entries(expected).reduce((failures, [field, expectedValue]) => {
      const actualValue = hand[field];
      if (normalizeTestValue(actualValue) !== normalizeTestValue(expectedValue)) {
        failures.push(`${field}: 期望 ${normalizeTestValue(expectedValue)}，实际 ${normalizeTestValue(actualValue)}`);
      }
      return failures;
    }, []);
  }

function normalizeCards(text) {
  const normalized = vocabulary?.normalizeCardText
    ? vocabulary.normalizeCardText(text)
    : text;
  return normalized
    .replaceAll("同花", "S")
    .replace(/(^|[^AKQJT2-9])([♠♥♦♣])([AKQJT2-9])/gi, "$1$3$2")
    .replace(/\s+/g, "");
}

function normalizeHandText(text) {
  return String(text || "")
    .replace(/翻拍/g, "翻牌")
    .replace(/方片|方板/g, "方块")
    .replace(/进去发的|进去发牌|发出来是|发的是/g, "翻牌")
    .replace(/和牌(?=掉|是|发|来)/g, "河牌")
    .replace(/\bCK\b/gi, "过牌")
    .replace(/\bRS\b/gi, "加注")
    .replace(/D位置|D位/g, "按钮位")
    .replace(/ALL\s*IN/gi, "全下")
    .replace(/all\s*in/gi, "全下")
    .replace(/call住/gi, "跟注")
    .replace(/raise/gi, "加注");
}

function normalizePosition(position) {
  const value = String(position || "").toUpperCase();
  const positionMap = {
    D: "BTN",
    D位: "BTN",
    D位置: "BTN",
    按钮: "BTN",
    按钮位: "BTN",
    庄位: "BTN",
    庄家: "BTN",
    小盲: "SB",
    小盲位: "SB",
    大盲: "BB",
    大盲位: "BB",
    盲注位: "BB",
    中间位置: "MP",
    中间位: "MP",
    中位: "MP",
  };
  return positionMap[position] || positionMap[value] || value;
}

function withoutBlindUnitTokens(text) {
  return String(text || "").replace(/(\d+(?:\.\d+)?)\s*(?:个\s*)?BB\b/gi, "$1筹码");
}

function hasLatinPosition(text, position) {
  return new RegExp(`(^|[^A-Z0-9])${position}([^A-Z0-9]|$)`, "i").test(withoutBlindUnitTokens(text));
}

function hasAnyPositionMention(text) {
  const positionText = withoutBlindUnitTokens(text);
  return /(按钮位|按钮|庄位|庄家|小盲位|小盲|大盲位|大盲|盲注位|中间位置|中间位|中位)/i.test(positionText)
    || ["UTG", "MP", "LJ", "HJ", "CO", "BTN", "SB", "BB"].some((position) => hasLatinPosition(positionText, position));
}

function hasHeroPositionMention(text) {
  const positionText = withoutBlindUnitTokens(text);
  const positionPattern = "UTG|MP|LJ|HJ|CO|BTN|SB|BB|按钮位|按钮|庄位|庄家|小盲位|小盲|大盲位|大盲|盲注位|中间位置|中间位|中位";
  return new RegExp(`(?:我在|我从|hero在|hero从|本人在)\\s*(${positionPattern})`, "i").test(positionText)
    || new RegExp(`(?:^|[，。；;\\s])(${positionPattern})[^。；;\\n]{0,12}(?:拿到|拿|手牌)`, "i").test(positionText);
}

function pickHeroPosition(text) {
  const positionText = withoutBlindUnitTokens(text);
  const positionPattern = "UTG|MP|LJ|HJ|CO|BTN|SB|BB|按钮位|按钮|庄位|庄家|小盲位|小盲|大盲位|大盲|盲注位|中间位置|中间位|中位";
  const match =
    positionText.match(new RegExp(`(?:我在|我从|hero在|hero从|本人在)\\s*(${positionPattern})`, "i")) ||
    positionText.match(new RegExp(`(?:我|hero|Hero|本人)\\s*(?:是|坐在)?\\s*(${positionPattern})`, "i")) ||
    positionText.match(new RegExp(`(?:^|[，。；;\\s])(${positionPattern})[^。；;\\n]{0,12}(?:拿到|拿|手牌)`, "i"));
  return normalizePosition(match?.[2] || match?.[1] || defaultHand.heroPosition);
}

function makeConfidenceItem(label, found, fallbackText) {
  return {
    label,
    status: found ? "已识别" : "默认/推测",
    tone: found ? "ok" : "warn",
    note: found ? "来自用户输入" : fallbackText,
  };
}

function heroCardSegment(text) {
  const flopIndex = findActualStreetIndex(text, "翻牌");
  const firstActionIndex = text.search(/(?:\d+\s*\/\s*\d+|我在|我从|我|hero|Hero|本人)/i);
  const safeFlopIndex = flopIndex > Math.max(firstActionIndex, 0) ? flopIndex : -1;
  const introStart = firstActionIndex >= 0 ? firstActionIndex : 0;
  const intro = safeFlopIndex >= 0 ? text.slice(introStart, safeFlopIndex) : text.slice(introStart, introStart + 220);
  const positionPattern = "(?:UTG|MP|LJ|HJ|CO|BTN|SB|BB|按钮位|按钮|庄位|庄家|小盲位|小盲|大盲位|大盲|盲注位|中间位置|中间位|中位)";
  const match =
    intro.match(/(?:拿到|拿|手牌是)\s*([^。；;\n]{1,50})/i) ||
    intro.match(/(?:我是|我的手牌是)\s*([^。；;\n，,]{1,50})/i) ||
    intro.match(new RegExp(`(?:我|hero|Hero|本人)\\s*(?:在|从)?\\s*${positionPattern}\\s*(?:是|拿到|拿|手牌是)?\\s*([^。；;\\n，,]{1,50})`, "i"));
  if (!match) return "";
  return match[1]
    .replace(/^(?:了|一手|两张)\s*/i, "")
    .split(/(?:，|,|。|；|;|前面|有效|后手|我开|开到|打了|下注|call|跟注|跟庄位|跟按钮|跟大盲|翻牌)/i)[0]
    .trim();
}

function hasHeroCardsMention(text) {
  return Boolean(heroCardSegment(text));
}

function pickHeroCards(text) {
  const segment = heroCardSegment(text);
  if (!segment) return defaultHand.heroCards;
  const source = segment;
  const normalized = normalizeCards(source.toUpperCase());
  const sharedSuitCombo = normalized.match(/([AKQJT2-9]{2})([♠♥♦♣])/i);
  if (sharedSuitCombo) {
    const ranks = sharedSuitCombo[1].toUpperCase().split("");
    return [`${ranks[0]}${sharedSuitCombo[2]}`, `${ranks[1]}${sharedSuitCombo[2]}`];
  }

  const prefixedSharedSuitCombo = normalized.match(/([AKQJT2-9])([♠♥♦♣])([AKQJT2-9])/i);
  if (prefixedSharedSuitCombo) {
    return [
      `${prefixedSharedSuitCombo[1].toUpperCase()}${prefixedSharedSuitCombo[2]}`,
      `${prefixedSharedSuitCombo[3].toUpperCase()}${prefixedSharedSuitCombo[2]}`,
    ];
  }

  const explicitCards = normalized.match(/[AKQJT2-9][♠♥♦♣]/g);
  if (explicitCards?.length >= 2) return explicitCards.slice(0, 2);
  const pairMatch = normalized.match(/(?:一对|对)([AKQJT2-9])/i) || normalized.match(/([AKQJT2-9])([AKQJT2-9])同?花?/i);
  if (pairMatch?.[1] && pairMatch[1] === (pairMatch[2] || pairMatch[1])) {
    const rank = pairMatch[1].toUpperCase();
    const suits = [...normalized.matchAll(new RegExp(`${rank}[♠♥♦♣]`, "g"))].map((match) => match[0]);
    return suits.length >= 2 ? suits.slice(0, 2) : [`${rank}♠`, `${rank}♥`];
  }

  const combo = normalized.match(/([AKQJT2-9]{2})S?/);
  if (!combo) return defaultHand.heroCards;

  const ranks = combo[1].split("");
  const suited = /S/i.test(normalized);
  return suited ? [`${ranks[0]}♠`, `${ranks[1]}♠`] : [`${ranks[0]}♠`, `${ranks[1]}♥`];
}

function buildBoardFromRanks(ranks, text) {
  const suitHints = [
    ["两方块", "♦"],
    ["两个方块", "♦"],
    ["两红桃", "♥"],
    ["两个红桃", "♥"],
    ["两黑桃", "♠"],
    ["两个黑桃", "♠"],
    ["两梅花", "♣"],
    ["两草花", "♣"],
    ["两张梅花", "♣"],
    ["两张草花", "♣"],
    ["两张方块", "♦"],
    ["两张红桃", "♥"],
    ["两张黑桃", "♠"],
    ["两个梅花", "♣"],
    ["两个草花", "♣"],
  ];
  const hintedSuit = suitHints.find(([hint]) => text.includes(hint))?.[1];
  const fallbackSuits = hintedSuit
    ? [hintedSuit, hintedSuit, ["♠", "♥", "♦", "♣"].find((suit) => suit !== hintedSuit)]
    : ["♥", "♦", "♣"];
  return ranks.map((rank, index) => `${rank}${fallbackSuits[index] || "♣"}`);
}

function pickBoard(text) {
  const flopSegment = extractActualStreetSegment(text, "翻牌", ["转牌", "河牌", "摊牌", "结果"]);
  const normalized = normalizeCards((flopSegment || text).toUpperCase());
  const flopMatch = normalized.match(/翻牌[^AKQJT2-9♠♥♦♣]*((?:[AKQJT2-9][♠♥♦♣]\s*){3})/);
  if (flopMatch) {
    const board = flopMatch[1].match(/[AKQJT2-9][♠♥♦♣]/g);
    if (board?.length === 3) return board;
  }

  const allCards = normalized.match(/[AKQJT2-9][♠♥♦♣]/g);
  if (allCards?.length >= 3) return allCards.slice(0, 3);

  const rawFlopText = flopSegment || text.match(/翻牌([^。]+)/)?.[1] || "";
  const normalizedFlopText = normalizeCards(rawFlopText.toUpperCase());
  const compactRanks = normalizedFlopText.match(/[AKQJT2-9]/g);
  if (compactRanks?.length >= 3) return buildBoardFromRanks(compactRanks.slice(0, 3), text);

  return defaultHand.board;
}

function parseAmount(text, pattern, fallback) {
  const match = text.match(pattern);
  return match ? `${match[1]}积分` : fallback;
}

function parseStack(text) {
  return parseAmount(text, /(?:后手|有效筹码|我大概有|我有|筹码)\s*(\d+(?:\.\d+)?)\s*(?:积分|分|bb|个盲|盲|大盲)?/i, parseAmount(text, /(\d+(?:\.\d+)?)\s*(?:积分|分|bb|个盲|盲|大盲)/i, defaultHand.stack));
}

function parseEffectiveStack(text) {
  const patterns = [
    /(?:双方|我和对手|两边|有效)(?:[^。；;\n]{0,12})?(?:有效后手|有效筹码|后手)(?:大概|约|差不多|是|为)?\s*(\d+(?:\.\d+)?)\s*(?:积分|分|bb|个盲|盲|大盲)?/i,
    /(?:有效后手|有效筹码)(?:大概|约|差不多|是|为)?\s*(\d+(?:\.\d+)?)\s*(?:积分|分|bb|个盲|盲|大盲)?/i,
    /(?:我后手|我有|我大概有|我还有|我的后手)(?:大概|约|差不多|是|为)?\s*(\d+(?:\.\d+)?)\s*(?:积分|分|bb|个盲|盲|大盲)?/i,
  ];
  const match = patterns.map((pattern) => text.match(pattern)).find(Boolean);
  return match ? `${match[1]}积分` : parseStack(text);
}

function parseOpenSize(text) {
  return parseAmount(text, /(?:开到|开池到|加注到|我加到|加到|open到|raise到|打了)\s*(\d+(?:\.\d+)?)\s*(?:积分|分|bb|个盲|盲)?/i, "2.5积分");
}

function parseThreeBetSize(text) {
  return parseAmount(text, /(?:3\s*bet|三bet|反加|再加注)\s*(?:到)?\s*(\d+(?:\.\d+)?)\s*(?:积分|分|bb|个盲|盲)?/i, "8积分");
}

function hasThreeBetAction(text) {
  return /(?:3\s*bet|三bet|反加|再加注)/i.test(text);
}

function extractStreetSegment(text, startWord, endWords = []) {
  const start = text.indexOf(startWord);
  if (start < 0) return "";
  const rest = text.slice(start);
  const nextIndexes = endWords
    .map((word) => rest.indexOf(word, startWord.length))
    .filter((index) => index > -1);
  const end = nextIndexes.length ? Math.min(...nextIndexes) : rest.length;
  return rest.slice(0, end);
}

function findActualStreetIndex(text, street) {
  const indexes = [];
  let index = text.indexOf(street);
  while (index >= 0) {
    indexes.push(index);
    index = text.indexOf(street, index + street.length);
  }
  const cardLike = new RegExp(
    `${street}[^。；;\\n]{0,30}(?:是|来了|发出|出现|[AKQJT2-9](?:[♠♥♦♣]|黑桃|红桃|方块|梅花|草花)|10(?:[♠♥♦♣]|黑桃|红桃|方块|梅花|草花)|黑桃|红桃|方块|梅花|草花|♠|♥|♦|♣)`,
    "i",
  );
  return indexes.find((item) => cardLike.test(text.slice(item, item + 40))) ?? indexes[0] ?? -1;
}

function extractActualStreetSegment(text, street, endWords = []) {
  const start = findActualStreetIndex(text, street);
  if (start < 0) return "";
  const rest = text.slice(start);
  const nextIndexes = endWords
    .map((word) => findActualStreetIndex(rest.slice(street.length), word))
    .filter((index) => index > -1)
    .map((index) => index + street.length);
  const end = nextIndexes.length ? Math.min(...nextIndexes) : rest.length;
  return rest.slice(0, end);
}

function estimateFlopPot(openSize, threeBet) {
  const open = amountValue(openSize);
  const reRaise = amountValue(threeBet);
  if (reRaise) return reRaise * 2.2;
  if (open) return open * 2.1;
  return Number.parseFloat(defaultHand.pot) || 18.5;
}

function parseRatioBet(segment, pot, fallback = "") {
  if (/3分之一池|三分之一池|1\/3池|三分一池/.test(segment)) return formatPoints(pot / 3, fallback || "三分之一池");
  if (/半池|1\/2池|二分之一池/.test(segment)) return formatPoints(pot / 2, fallback || "半池");
  if (/三分之二池|2\/3池/.test(segment)) return formatPoints((pot * 2) / 3, fallback || "三分之二池");
  if (/满池|一池|pot/i.test(segment)) return formatPoints(pot, fallback || "满池");
  return "";
}

function parseFlopBetSize(text, potOverride) {
  const flopSegment = extractStreetSegment(text, "翻牌", ["转牌", "河牌", "摊牌", "结果"]);
  const pot = potOverride || Number.parseFloat(defaultHand.pot) || 18.5;
  const ratio = parseRatioBet(flopSegment || text, pot);
  if (ratio) return ratio;

  const explicit = (flopSegment || text).match(/(?:下注|下了|打了|打|bet)\s*(\d+(?:\.\d+)?)\s*(?:积分|分|bb|个盲|盲)?/i);
  if (explicit) return `${explicit[1]}积分`;

  if (/三分之一池|1\/3池|三分一池/.test(text)) return `${(pot / 3).toFixed(1)}积分`;
  if (/半池|1\/2池|二分之一池/.test(text)) return `${(pot / 2).toFixed(1)}积分`;
  if (/三分之二池|2\/3池/.test(text)) return `${((pot * 2) / 3).toFixed(1)}积分`;
  return "6积分";
}

function extractStreetCards(text, street) {
  const normalized = normalizeCards(text.toUpperCase());
  const match = normalized.match(new RegExp(`${street}[^AKQJT2-9♠♥♦♣]*((?:[AKQJT2-9][♠♥♦♣]\\s*){1,5})`));
  return match?.[1]?.match(/[AKQJT2-9][♠♥♦♣]/g) || [];
}

function parseAmountAfter(text, keyword, fallback) {
  return parseAmount(text, new RegExp(`${keyword}[^\\d]*(\\d+(?:\\.\\d+)?)\\s*(?:积分|分|bb|个盲|盲)?`, "i"), fallback);
}

function parseActionAmountAfter(text, keyword, fallback, pot = Number.parseFloat(defaultHand.pot) || 18.5) {
  const segment = extractStreetSegment(text, keyword, keyword === "转牌" ? ["河牌", "摊牌", "结果"] : ["摊牌", "结果"]);
  const explicit = segment.match(/(?:全下|下注|下了|继续下注|打了|打|加注到|加注|bet)\s*(\d+(?:\.\d+)?)\s*(?:积分|分|bb|个盲|盲)?/i);
  if (explicit) return `${explicit[1]}积分`;
  const ratio = parseRatioBet(segment, pot, fallback);
  return ratio || fallback;
}

function parseHeroState(text) {
  if (/状态很好|手感很好|手感好|很稳|掌控|自信|形象很好|形象鲜明|打得很凶|打法凶猛/i.test(text)) {
    return {
      level: 4,
      label: "4状态｜最佳",
      note: "状态最佳，形象鲜明，打法可以更有进攻性。",
    };
  }
  if (/上头|急了|着急|疲惫|累了|心态崩|状态差|有点乱|不冷静|被打急/i.test(text)) {
    return {
      level: 1,
      label: "1状态｜危险",
      note: "状态偏危险，优先降低波动和边缘决策。",
    };
  }
  if (/犹豫|纠结|没底|有点慌|不太舒服|形象模糊|被动/i.test(text)) {
    return {
      level: 2,
      label: "2状态｜波动",
      note: "状态存在波动，建议减少复杂操作。",
    };
  }
  return {
    level: 3,
    label: "3状态｜尚佳",
    note: "状态尚佳，形象偏正面，打法以标准路线为主。",
  };
}

function parseVillainName(text) {
  const patterns = [
    /(?:对手|玩家|反派)(?:是|叫|昵称是|名字叫)\s*([A-Za-z0-9_\-\u4e00-\u9fa5]{2,12})/i,
    /(?:这个人|那个人|按钮位|小盲|大盲|庄家|BTN|SB|BB)(?:叫|是)\s*([A-Za-z0-9_\-\u4e00-\u9fa5]{2,12})/i,
  ];
  const match = patterns.map((pattern) => text.match(pattern)).find(Boolean);
  if (!match) return "";
  const name = match[1].replace(/[，。,.；;：:？！?].*$/, "").trim();
  if (/一个|比较|挺|平时|经常|喜欢|反加|下注|跟注|全下|位置/.test(name)) return "";
  return name;
}

function actorLabel(position, heroPosition) {
  return position === heroPosition ? `${position} 我` : position;
}

function positionFromClause(clause, heroPosition) {
  const positionClause = withoutBlindUnitTokens(clause);
  const actionIndex = positionClause.search(/(?:冷?4\s*bet|四bet|再4\s*bet|3\s*bet|三bet|反加|开到|开池到|开(?!始)|open|下注|下了|打了|打|bet|check|过牌|call|跟注|弃牌|全下|all\s*in|加注|raise)/i);
  if (actionIndex >= 0) {
    const prefix = positionClause.slice(0, actionIndex);
    const explicitPositions = [...prefix.matchAll(/(UTG|MP|LJ|HJ|CO|BTN|SB|BB|按钮位|按钮|庄位|庄家|小盲位|小盲|大盲位|大盲|盲注位|中间位置|中间位|中位)/gi)];
    if (explicitPositions.length) return normalizePosition(explicitPositions[explicitPositions.length - 1][1]);
    if (/(?:我|hero|Hero|本人)/.test(prefix)) return heroPosition;
  }
  const positionMatch = positionClause.match(/(UTG|MP|LJ|HJ|CO|BTN|SB|BB|按钮位|按钮|庄位|庄家|小盲位|小盲|大盲位|大盲|盲注位|中间位置|中间位|中位)/i);
  if (positionMatch) return normalizePosition(positionMatch[1]);
  return "";
}

function formatAction(action, amount = "") {
  return amount ? `${action} ${amount}` : action;
}

function splitCompoundActionClause(clause) {
  return String(clause || "")
    .replace(
      /(.)(我|他|对手|反派|玩家|hero|Hero|本人)(?=[^。；;\n，,]{0,10}(?:冷?4\s*bet|四bet|再4\s*bet|3\s*bet|三bet|反加|开到|开池到|开(?!始)|open|下注|下了|打了|打|bet|check|过牌|call|跟注|跟了|弃牌|全下|all\s*in|加注|raise|推了|直接推))/g,
      "$1，$2",
    )
    .split(/，|,/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseActionClauses(segment, heroPosition, defaultActor = "") {
  const clauses = String(segment || "")
    .split(/(?:。|；|;|\n)/)
    .flatMap((line) => splitCompoundActionClause(line))
    .map((item) => item.trim())
    .filter(Boolean);
  const actions = [];
  let lastActor = defaultActor;
  const actionKeywordPattern = /(?:冷?4\s*bet|四bet|再4\s*bet|3\s*bet|三bet|反加|开到|开池到|开(?!始)|open|下注|下了|打了|打|bet|check|过牌|call|跟注|跟了|弃牌|全下|all\s*in|加注|raise|推了|直接推)/i;
  let lastNonHeroActor = defaultActor;

  function inferPronounActor(clause) {
    const actionIndex = clause.search(actionKeywordPattern);
    const prefix = actionIndex >= 0 ? clause.slice(0, actionIndex) : clause;
    const pronouns = [...prefix.matchAll(/(我|hero|Hero|本人|他|对手|反派|玩家)/g)];
    const latest = pronouns.at(-1)?.[1] || "";
    if (/^(?:我|hero|Hero|本人)$/.test(latest)) return heroPosition;
    if (/^(?:他|对手|反派|玩家)$/.test(latest)) return defaultActor || lastNonHeroActor;
    return "";
  }

  function appendFollowUpActions(clause, currentActor) {
    if (/(?:我|hero|Hero|本人)[^。；;\n，,]{0,16}(?:call|跟注|跟了|选择call)/i.test(clause) && currentActor !== heroPosition) {
      actions.push([actorLabel(heroPosition, heroPosition), "跟注"]);
    }
    if (/(?:他|对手|反派|玩家)[^。；;\n，,]{0,16}(?:call|跟注|跟了|选择call)/i.test(clause) && defaultActor && currentActor !== defaultActor) {
      actions.push([actorLabel(defaultActor, heroPosition), "跟注"]);
    }
    if (/(?:我|hero|Hero|本人)[^。；;\n，,]{0,16}(?:弃牌|弃了|fold)/i.test(clause) && currentActor !== heroPosition) {
      actions.push([actorLabel(heroPosition, heroPosition), "弃牌"]);
    }
    if (/(?:他|对手|反派|玩家)[^。；;\n，,]{0,16}(?:弃牌|弃了|fold)/i.test(clause) && defaultActor && currentActor !== defaultActor) {
      actions.push([actorLabel(defaultActor, heroPosition), "弃牌"]);
    }
  }

  clauses.forEach((clause) => {
    const pronounActor = inferPronounActor(clause);
    const actor = positionFromClause(clause, heroPosition) || pronounActor || lastActor;
    if (!actor) return;
    const hasActionKeyword = actionKeywordPattern.test(clause);
    const isHandIntro = /(?:拿到|手牌是)/i.test(clause);
    if (!hasActionKeyword) {
      const contextActor = inferPronounActor(clause);
      if (!isHandIntro && contextActor) lastActor = contextActor;
      else if (!isHandIntro && hasAnyPositionMention(clause)) {
        lastActor = actor;
        if (actor !== heroPosition) lastNonHeroActor = actor;
      }
      return;
    }

    const pushActorAction = (actionText) => {
      actions.push([actorLabel(actor, heroPosition), actionText]);
      lastActor = actor;
      if (actor !== heroPosition && !/弃牌|fold/i.test(actionText)) lastNonHeroActor = actor;
    };

    const fourBet = clause.match(/(?:冷?4\s*bet|四bet|再4\s*bet|又加到|再加到)\s*(?:到)?\s*(\d+(?:\.\d+)?)/i);
    if (fourBet) {
      pushActorAction(formatAction("4bet", `${fourBet[1]}积分`));
      appendFollowUpActions(clause, actor);
      return;
    }

    const threeBet = clause.match(/(?:3\s*bet|三bet|反加)\s*(?:到)?\s*(\d+(?:\.\d+)?)/i);
    if (threeBet) {
      pushActorAction(formatAction("3bet", `${threeBet[1]}积分`));
      appendFollowUpActions(clause, actor);
      return;
    }

    const raise = clause.match(/(?:check-raise|加注到|raise到|raise|加注)\s*(?:到)?\s*(\d+(?:\.\d+)?)/i);
    if (raise) {
      pushActorAction(formatAction("加注到", `${raise[1]}积分`));
      appendFollowUpActions(clause, actor);
      return;
    }

    const open = clause.match(/(?:开到|开池到|open到|open|开(?!始)|我开到)\s*(\d+(?:\.\d+)?)/i);
    if (open) {
      pushActorAction(formatAction("open", `${open[1]}积分`));
      appendFollowUpActions(clause, actor);
      return;
    }

    const allIn = clause.match(/(?:全下|all\s*in|推了|直接推)(?:[^0-9]{0,8})?(\d+(?:\.\d+)?)?/i);
    if (allIn) {
      pushActorAction(allIn[1] ? formatAction("全下", `${allIn[1]}积分`) : "全下");
      appendFollowUpActions(clause, actor);
      return;
    }

    const bet = clause.match(/(?:继续下注|下注|下了|打了|打|bet)\s*(\d+(?:\.\d+)?)/i);
    if (bet && !/(?:前注|5\/10|10\/20)/i.test(clause)) {
      pushActorAction(formatAction("下注", `${bet[1]}积分`));
      appendFollowUpActions(clause, actor);
      return;
    }

    if (/(?:check|过牌)/i.test(clause)) {
      pushActorAction("过牌");
      return;
    }

    if (/(?:call|跟注|跟了|选择call)/i.test(clause)) {
      pushActorAction("跟注");
      return;
    }

    if (/(?:弃牌|弃了|fold)/i.test(clause)) {
      pushActorAction("弃牌");
    }

    if (/^(?:我|hero|Hero|本人)/.test(clause)) lastActor = heroPosition;
    else if (/^(?:他|对手|反派|玩家)/.test(clause) && (defaultActor || lastNonHeroActor)) lastActor = defaultActor || lastNonHeroActor;
  });

  return actions;
}

function actionActorPosition(label) {
  return normalizePosition(String(label || "").replace(/\s*我$/, ""));
}

function pickActivePreflopVillain(heroPosition, preflopActions = []) {
  const activePositions = new Set();
  const aggressivePositions = [];
  preflopActions.forEach(([label, action]) => {
    const position = actionActorPosition(label);
    if (!position || position === heroPosition) return;
    if (/弃牌|fold/i.test(action)) {
      activePositions.delete(position);
      return;
    }
    activePositions.add(position);
    if (/open|3bet|4bet|加注|全下/i.test(action)) aggressivePositions.push(position);
  });
  const liveAggressor = [...aggressivePositions].reverse().find((position) => activePositions.has(position));
  return liveAggressor || [...activePositions].pop() || "";
}

function parsePreflopActions(text, heroPosition) {
  const flopIndex = findActualStreetIndex(text, "翻牌");
  const segment = flopIndex >= 0 ? text.slice(0, flopIndex) : text;
  const actions = parseActionClauses(segment, heroPosition);
  return actions.filter(([, action]) => /open|3bet|4bet|加注|raise|跟注|弃牌|全下/.test(action));
}

function pickPrimaryVillain(text, heroPosition, preflopActions = []) {
  const activePreflopVillain = pickActivePreflopVillain(heroPosition, preflopActions);
  const riverSegment = extractActualStreetSegment(text, "河牌", ["摊牌", "结果"]);
  const turnSegment = extractActualStreetSegment(text, "转牌", ["河牌", "摊牌", "结果"]);
  const flopSegment = extractActualStreetSegment(text, "翻牌", ["转牌", "河牌", "摊牌", "结果"]);
  const streetActor =
    [...parseActionClauses(riverSegment, heroPosition, activePreflopVillain || pickVillainPosition(text, heroPosition)).reverse(),
      ...parseActionClauses(turnSegment, heroPosition, activePreflopVillain || pickVillainPosition(text, heroPosition)).reverse(),
      ...parseActionClauses(flopSegment, heroPosition, activePreflopVillain || pickVillainPosition(text, heroPosition)).reverse()]
      .map(([label]) => actionActorPosition(label))
      .find((position) => position && position !== heroPosition);
  if (streetActor) return streetActor;

  return activePreflopVillain || pickVillainPosition(text, heroPosition);
}

function buildStreetActions(text, street, cards, heroPosition, villainPosition) {
  const endMap = {
    "翻牌": ["转牌", "河牌", "摊牌", "结果"],
    "转牌": ["河牌", "摊牌", "结果"],
    "河牌": ["摊牌", "结果"],
  };
  const segment = extractActualStreetSegment(text, street, endMap[street] || []);
  if (!segment) return [];
  const actions = [[street, cards.filter(Boolean).join(" ")]];
  actions.push(...parseActionClauses(segment, heroPosition, villainPosition));
  return actions;
}

function parseFinalAction(text) {
  const riverSegment = extractActualStreetSegment(text, "河牌", ["摊牌", "结果"]);
  const tail = riverSegment || text.slice(Math.max(0, text.length - 120));
  if (/该不该|能不能|是否|是不是|应该|问题|复盘/.test(tail)) return "";
  if (/(?:我|hero|Hero|本人)[^。；;\n]{0,20}(?:弃牌|弃了|fold)/i.test(tail)) return "fold";
  if (/(?:我|hero|Hero|本人)[^。；;\n]{0,20}(?:call|跟注|跟了|接了)/i.test(tail)) return "call";
  if (/(?:我|hero|Hero|本人)[^。；;\n]{0,20}(?:全下|all\s*in|加注|raise)/i.test(tail)) return "raise";
  return "";
}

function amountValue(amount) {
  return Number.parseFloat(String(amount || "").replace(/[^\d.]/g, "")) || 0;
}

function formatPoints(value, fallback) {
  return value ? `${Math.round(value)}积分` : fallback;
}

function estimateTurnPot({ fourBet, threeBet, flopBet, fallback }) {
  const preflopPot = fourBet ? amountValue(fourBet) * 2 : amountValue(threeBet) * 2.2;
  const flopAction = amountValue(flopBet) * 2;
  return formatPoints(preflopPot + flopAction, fallback);
}

function isComplexHandText(text) {
  const normalized = normalizeHandText(text);
  const streetCount = ["翻牌", "转牌", "河牌", "摊牌", "结果"].filter((word) => normalized.includes(word)).length;
  return streetCount >= 2 || /4bet|全下|输掉|赢下|亮出|复盘一下|价格绑架|阻断|一整买入|路线有什么问题/i.test(normalized);
}

function inferFocusStreet(text, turn, river, riverBet, finalAction) {
  if (finalAction === "fold" && riverBet) return "river";
  const riverSegment = extractStreetSegment(text, "河牌", ["摊牌", "结果"]);
  const riverQuestion = /河牌|check-raise|超池|3倍池|三倍池|5倍|五倍|block bet|封锁下注|all in|全下|突然|抓诈|抓诈唬/i.test(riverSegment)
    || /面对这个check-raise|河牌.*(?:能不能|该不该|应该|是不是|到底)|(?:能不能|该不该|应该|是不是|到底).*河牌/i.test(text);
  if (river && riverQuestion) return "river";
  if (turn) return "turn";
  return "flop";
}

function parseComplexHandInput(rawText) {
  const text = normalizeHandText(rawText.trim());
  const normalizedText = normalizeCards(text.toUpperCase());
  const heroPosition = pickHeroPosition(text);
  const hasHeroCards = hasHeroCardsMention(text);
  const heroCards = pickHeroCards(text);
  const board = pickBoard(text);
  const turn = extractStreetCards(text, "转牌")[0] || "";
  const river = extractStreetCards(text, "河牌")[0] || "";
  const preflopActions = parsePreflopActions(text, heroPosition);
  const showdownCards = (() => {
    const cards = normalizedText.match(/[AKQJT2-9][♠♥♦♣]/g) || [];
    return cards.filter((card) => !heroCards.includes(card) && !board.includes(card) && card !== turn && card !== river).slice(-2);
  })();
  const stack = parseEffectiveStack(text);
  const openSize = parseOpenSize(text);
  const threeBet = hasThreeBetAction(text) ? parseThreeBetSize(text) : "";
  const fourBet = parseAmountAfter(text, "(?:又加到|4\\s*bet到|四bet到|再加到)", "");
  const estimatedFlopPot = estimateFlopPot(openSize, threeBet);
  const flopBet = parseFlopBetSize(text, estimatedFlopPot);
  const turnPotEstimate = amountValue(flopBet) ? estimatedFlopPot + amountValue(flopBet) * 2 : estimatedFlopPot * 1.7;
  const turnBet = parseActionAmountAfter(text, "转牌", "", turnPotEstimate);
  const riverPotEstimate = turnPotEstimate + amountValue(turnBet) * 2;
  const riverBet = parseActionAmountAfter(text, "河牌", "", riverPotEstimate);
  const finalAction = parseFinalAction(text);
  const focusStreet = inferFocusStreet(text, turn, river, riverBet, finalAction);
  const focusBoard = focusStreet === "river" && river ? [...board, turn, river].filter(Boolean) : focusStreet === "turn" && turn ? [...board, turn] : board;
  const focusBet = riverBet || turnBet || flopBet;
  const focusPot = focusStreet === "river" ? formatPoints(riverPotEstimate, defaultHand.pot) : focusStreet === "turn" ? formatPoints(turnPotEstimate, defaultHand.pot) : formatPoints(estimatedFlopPot, defaultHand.pot);
  const villainPosition = pickPrimaryVillain(text, heroPosition, preflopActions);
  const villainName = parseVillainName(text);
  const heroState = parseHeroState(text);
  const heroLostBigPot = /输掉|输了|一整买入|大底池/i.test(text);
  const heroWon = /赢了|赢下|拿下|收下|对手弃牌/i.test(text);
  const villainStyle = /凶|激进|爱3bet|3bet频率高|持续施压|极化/i.test(text) ? "偏激进" : defaultHand.villainStyle;
  const focusQuestions = [...text.matchAll(/\d[.、]\s*([^？?。]+[？?]?)/g)].map((match) => match[1].trim());
  const parseConfidence = [
    makeConfidenceItem("完整牌局", true, "已进入白话完整牌谱解析"),
    makeConfidenceItem("Hero手牌", hasHeroCards && heroCards.length >= 2, `未识别手牌，暂按${heroCards.join("")}处理`),
    makeConfidenceItem("翻牌", board.length >= 3, `未识别完整翻牌，暂按${board.join(" ")}处理`),
    makeConfidenceItem("转牌/河牌", Boolean(turn || river), "未识别完整后续街"),
    makeConfidenceItem("结果", Boolean(heroLostBigPot || heroWon || finalAction), "未明确输赢结果"),
  ];
  const flopActions = buildStreetActions(text, "翻牌", board, heroPosition, villainPosition);
  const turnActions = turn ? buildStreetActions(text, "转牌", [turn], heroPosition, villainPosition) : [];
  const riverActions = river ? buildStreetActions(text, "河牌", [river], heroPosition, villainPosition) : [];
  const actions = [
    ...(preflopActions.length ? preflopActions : [[`${heroPosition} 我`, `open ${openSize}`], [villainPosition, threeBet ? `3bet ${threeBet}` : "跟注"]]),
    ...(flopActions.length ? flopActions : [["翻牌", board.join(" ")], [villainPosition, "过牌"], [`${heroPosition} 我`, `下注 ${flopBet}`]]),
    ...turnActions,
    ...riverActions,
  ];
  if (showdownCards.length) actions.push(["摊牌", `${villainPosition} ${showdownCards.join(" ")}`]);

  const hand = {
    ...defaultHand,
    parserMode: "simulated-llm",
    rawText,
    gameType: "积分局",
    heroPosition,
    heroCards,
    stack,
    board,
    turn,
    river,
    villainPosition,
    villainName,
    villainStyle,
    heroState,
    openSize,
    threeBet,
    fourBet,
    flopBet,
    turnBet,
    riverBet,
    focusStreet,
    focusBoard,
    focusBet,
    focusPot,
    pot: fourBet ? "95积分" : formatPoints(estimatedFlopPot, defaultHand.pot),
    preflopLine: preflopActions.length ? preflopActions.map(([actor, action]) => `${actor} ${action}`).join("，") : threeBet ? `${heroPosition} open ${openSize}，${villainPosition} 3bet ${threeBet}${fourBet ? `，${heroPosition} 4bet ${fourBet}，${villainPosition} call` : `，${heroPosition} call`}` : `${heroPosition} open ${openSize}，${villainPosition} call`,
    preflopTimeline: preflopActions.length ? preflopActions.map(([actor, action]) => `${actor} ${action}`).join(" → ") : threeBet ? `${heroPosition} open ${openSize} → ${villainPosition} 3bet ${threeBet}${fourBet ? ` → ${heroPosition} 4bet ${fourBet} → ${villainPosition} call` : ` → ${heroPosition} call`}` : `${heroPosition} open ${openSize} → ${villainPosition} call`,
    flopLine: flopActions.length ? flopActions.map(([actor, action]) => `${actor} ${action}`).join("，") : `${board.join(" ")}，${villainPosition} check，${heroPosition} bet ${flopBet}`,
    flopTimeline: flopActions.length ? flopActions.map(([actor, action]) => `${actor} ${action}`).join(" → ") : `${board.join(" ")}｜${villainPosition} check → ${heroPosition} bet ${flopBet}`,
    analysisNode: focusStreet === "river" ? `河牌 ${river} 面对 ${riverBet || "全下"} 是否弃牌` : turn ? `转牌 ${turn} 面对 ${turnBet || "对手下注"} 是否继续` : `${heroPosition} 翻牌面对 ${flopBet} 下注是否继续`,
    parseConfidence,
    actions,
    showdown: showdownCards.length ? { villainCards: showdownCards, heroCards } : null,
    result: {
      heroLostBigPot,
      heroWon,
      finalAction,
      text: finalAction === "fold" ? "Hero河牌弃牌" : heroLostBigPot ? "Hero输掉大底池" : heroWon ? "Hero赢下底池" : "结果待确认",
    },
    focusQuestions,
  };

  return attachReport(hand);
}

function normalizeAmountInput(value, fallback) {
  const match = String(value || "").match(/(\d+(?:\.\d+)?)/);
  return match ? `${match[1]}积分` : fallback;
}

function pickVillainPosition(text, heroPosition) {
  const positionText = withoutBlindUnitTokens(text);
  const actionPositions = [
    ["UTG", /(?:^|[^A-Z0-9])UTG[^。；;\n]*(?:开到|open|3\s*bet|4\s*bet|下注|打|加注|call|跟注|all in|全下)/i],
    ["HJ", /(?:^|[^A-Z0-9])HJ[^。；;\n]*(?:开到|open|3\s*bet|4\s*bet|下注|打|加注|call|跟注|all in|全下)/i],
    ["CO", /(?:^|[^A-Z0-9])CO[^。；;\n]*(?:开到|open|3\s*bet|4\s*bet|下注|打|加注|call|跟注|all in|全下)/i],
    ["BTN", /(?:庄位|按钮位|按钮|BTN)[^。；;\n]*(?:开到|open|3\s*bet|4\s*bet|下注|打|加注|call|跟注|all in|全下)/i],
    ["SB", /(?:小盲|小盲位|SB)[^。；;\n]*(?:开到|open|3\s*bet|4\s*bet|下注|打|加注|call|跟注|all in|全下)/i],
    ["BB", /(?:大盲|大盲位|BB)[^。；;\n]*(?:开到|open|3\s*bet|4\s*bet|下注|打|加注|call|跟注|all in|全下)/i],
  ];
  const actorPosition = actionPositions.find(([position, pattern]) => position !== heroPosition && pattern.test(positionText))?.[0];
  if (actorPosition) return actorPosition;
  if ((/(大盲|大盲位|盲注位)/i.test(positionText) || hasLatinPosition(positionText, "BB")) && heroPosition !== "BB") return "BB";
  if ((/(小盲|小盲位)/i.test(positionText) || hasLatinPosition(positionText, "SB")) && heroPosition !== "SB") return "SB";
  if ((/(按钮位|按钮|庄位|庄家)/i.test(positionText) || hasLatinPosition(positionText, "BTN")) && heroPosition !== "BTN") return "BTN";
  return defaultHand.villainPosition;
}

function completeHand(hand, confidence = hand.parseConfidence) {
  const normalizedPosition = normalizePosition(hand.heroPosition || defaultHand.heroPosition);
  const villainPosition = normalizePosition(hand.villainPosition || defaultHand.villainPosition);
  const heroCards = hand.heroCards?.length >= 2 ? hand.heroCards.slice(0, 2) : defaultHand.heroCards;
  const board = hand.board?.length >= 3 ? hand.board.slice(0, 3) : defaultHand.board;
  const stack = normalizeAmountInput(hand.stack, defaultHand.stack);
  const openSize = normalizeAmountInput(hand.openSize, "2.5积分");
  const threeBet = normalizeAmountInput(hand.threeBet, "8积分");
  const flopBet = normalizeAmountInput(hand.flopBet, "6积分");
  const heroInPosition = ["BTN", "CO", "HJ"].includes(normalizedPosition) && ["BB", "SB"].includes(villainPosition);
  const preflopLine = `${normalizedPosition} open ${openSize}，${villainPosition} 3bet ${threeBet}，${normalizedPosition} call`;
  const preflopTimeline = `${normalizedPosition} open ${openSize} → ${villainPosition} 3bet ${threeBet} → ${normalizedPosition} call`;
  const flopLine = heroInPosition
    ? `${board.join(" ")}，${villainPosition} bet ${flopBet}，${normalizedPosition} call`
    : `${board.join(" ")}，${normalizedPosition} check，${villainPosition} bet ${flopBet}，${normalizedPosition} call`;
  const flopTimeline = heroInPosition
    ? `${board.join(" ")}｜${villainPosition} bet ${flopBet} → ${normalizedPosition} call`
    : `${board.join(" ")}｜${normalizedPosition} check → ${villainPosition} bet ${flopBet} → ${normalizedPosition} call`;
  const completed = {
    ...defaultHand,
    ...hand,
    heroPosition: normalizedPosition,
    heroCards,
    stack,
    board,
    villainPosition,
    openSize,
    threeBet,
    flopBet,
    heroState: hand.heroState || defaultHand.heroState,
    gameType: hand.gameType || "积分局",
    preflopLine,
    preflopTimeline,
    flopLine,
    flopTimeline,
    analysisNode: `${normalizedPosition} 翻牌面对 ${flopBet} 下注是否继续`,
    parseConfidence: confidence,
    actions: [
      ["UTG", "弃牌"],
      ["HJ", "弃牌"],
      [`${normalizedPosition} 我`, `加注 ${openSize}`],
      [villainPosition, `3bet ${threeBet}`],
      [`${normalizedPosition} 我`, "跟注"],
      ["翻牌", board.join(" ")],
      [villainPosition, `下注 ${flopBet}`],
      [`${normalizedPosition} 我`, "跟注"],
    ],
  };

  return attachReport(completed);
}

function parseHandInput(rawText) {
  const text = normalizeHandText(rawText.trim());
  if (isComplexHandText(text)) return parseComplexHandInput(text);
  const normalizedText = normalizeCards(text.toUpperCase());
  const hasHeroPosition = hasHeroPositionMention(text);
  const hasHeroCards = hasHeroCardsMention(text);
  const hasBoard = /翻牌/.test(text) && (/[AKQJT2-9][♠♥♦♣]/.test(normalizedText) || /翻牌[^，。,.]*[AKQJT2-9].*[AKQJT2-9].*[AKQJT2-9]/i.test(text));
  const hasStack = /(\d+(?:\.\d+)?)\s*(?:积分|分|bb|个盲|盲|大盲)/i.test(text);
  const hasOpenSize = /(?:开到|开池到|加注到|open到|raise到)\s*(\d+(?:\.\d+)?)/i.test(text);
  const hasThreeBet = /(?:3\s*bet|三bet|反加|再加注)\s*(?:到)?\s*(\d+(?:\.\d+)?)/i.test(text);
  const hasFlopBet = /(?:下注|下了|打了|打|bet)\s*(\d+(?:\.\d+)?)/i.test(text) || /三分之一池|1\/3池|三分一池|半池|1\/2池|二分之一池|三分之二池|2\/3池/.test(text);
  const normalizedPosition = pickHeroPosition(text);
  const heroCards = pickHeroCards(text);
  const board = pickBoard(text);
  const stack = parseStack(text);
  const openSize = parseOpenSize(text);
  const threeBet = hasThreeBetAction(text) ? parseThreeBetSize(text) : "";
  const flopBet = parseFlopBetSize(text);
  const villainPosition = pickVillainPosition(text, normalizedPosition);
  const villainName = parseVillainName(text);
  const heroState = parseHeroState(text);
  const hasVillainPosition = villainPosition !== defaultHand.villainPosition || hasAnyPositionMention(text);
  const parseConfidence = [
    makeConfidenceItem("Hero位置", hasHeroPosition, `未明确位置，暂按${normalizedPosition}处理`),
    makeConfidenceItem("Hero手牌", hasHeroCards, `未识别手牌，暂按${heroCards.join("")}处理`),
    makeConfidenceItem("公共牌", hasBoard, `未识别完整翻牌，暂按${board.join(" ")}处理`),
    makeConfidenceItem("有效筹码", hasStack, `未识别有效筹码，暂按${stack}处理`),
    makeConfidenceItem("对手位置", hasVillainPosition, `未明确对手位置，暂按${villainPosition}处理`),
    makeConfidenceItem("翻前尺度", hasOpenSize && hasThreeBet, `未完整识别翻前尺度，暂按open ${openSize} / 3bet ${threeBet}处理`),
    makeConfidenceItem("翻牌下注", hasFlopBet, `未识别翻牌下注，暂按${flopBet}处理`),
  ];

  const preflopLine = threeBet ? `${normalizedPosition} open ${openSize}，${villainPosition} 3bet ${threeBet}，${normalizedPosition} call` : `${normalizedPosition} open ${openSize}，${villainPosition} call`;
  const preflopTimeline = threeBet ? `${normalizedPosition} open ${openSize} → ${villainPosition} 3bet ${threeBet} → ${normalizedPosition} call` : `${normalizedPosition} open ${openSize} → ${villainPosition} call`;
  const heroInPosition = ["BTN", "CO", "HJ"].includes(normalizedPosition) && ["BB", "SB"].includes(villainPosition);
  const flopLine = heroInPosition
    ? `${board.join(" ")}，${villainPosition} bet ${flopBet}，${normalizedPosition} call`
    : `${board.join(" ")}，${normalizedPosition} check，${villainPosition} bet ${flopBet}，${normalizedPosition} call`;
  const flopTimeline = heroInPosition
    ? `${board.join(" ")}｜${villainPosition} bet ${flopBet} → ${normalizedPosition} call`
    : `${board.join(" ")}｜${normalizedPosition} check → ${villainPosition} bet ${flopBet} → ${normalizedPosition} call`;
  const hand = {
    ...defaultHand,
    rawText,
    heroPosition: normalizedPosition,
    heroCards,
    stack,
    board,
    villainPosition,
    villainName,
    heroState,
    openSize,
    threeBet,
    flopBet,
    gameType: "积分局",
    preflopLine,
    preflopTimeline,
    flopLine,
    flopTimeline,
    analysisNode: `${normalizedPosition} 翻牌面对 ${flopBet} 下注是否继续`,
    parseConfidence,
    actions: [
      ["UTG", "弃牌"],
      ["HJ", "弃牌"],
      [`${normalizedPosition} 我`, `加注 ${openSize}`],
      [villainPosition, threeBet ? `3bet ${threeBet}` : "跟注"],
      ...(threeBet ? [[`${normalizedPosition} 我`, "跟注"]] : []),
      ["翻牌", board.join(" ")],
      [villainPosition, `下注 ${flopBet}`],
      [`${normalizedPosition} 我`, "跟注"],
    ],
  };

  return attachReport(hand);
}

  function runParserTests(parserTestCases = []) {
    return parserTestCases.map((testCase) => {
      const hand = parseHandInput(testCase.input);
      const failures = compareParsedHand(hand, testCase.expected);
      return {
        ...testCase,
        hand,
        failures,
        passed: failures.length === 0,
      };
    });
  }

  window.DPHandParser = {
    configure,
    parseHandInput,
    completeHand,
    isComplexHandText,
    runParserTests,
    normalizeCards,
    normalizePosition,
    pickHeroCards,
    pickBoard,
  };
})();
