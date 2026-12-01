(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.DPFactAudit = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const vocabulary = typeof require === "function" ? require("./poker-vocabulary.js") : window.DPPokerVocabulary;
  const SUITS = { 黑桃: "♠", 红桃: "♥", 方块: "♦", 方片: "♦", 梅花: "♣", 草花: "♣" };
  const STREET_MARKERS = [
    ["flop", /(?:flop|翻牌)(?:发|是|为)?/i],
    ["turn", /(?:turn|转牌)(?:发|是|为)?/i],
    ["river", /(?:river|河牌)(?:发|是|为)?/i],
  ];

  function normalizeCard(value) {
    return String(value || "").trim().toUpperCase().replace(/^10/, "T").replace(/黑桃/g, "♠").replace(/红桃/g, "♥").replace(/方块|方片|梅花|草花/g, (match) => SUITS[match] || match);
  }

  function cardsFromText(value) {
    if (vocabulary?.extractCards) return vocabulary.extractCards(value);
    const text = String(value || "");
    const cards = [];
    const rank = "(?:10|[2-9TJQKA])";
    const suit = "(?:黑桃|红桃|方块|方片|梅花|草花|[♠♥♦♣])";
    const suitSymbol = (value) => SUITS[value] || value;
    const cardRank = (value) => String(value).toUpperCase().replace(/^10$/, "T");

    // Scan left to right so contiguous cards such as "红桃3红桃5黑桃8"
    // remain three separate cards instead of crossing a card boundary.
    const tokenPattern = new RegExp(`(${suit})\\s*(${rank})|(${rank})\\s*(${suit})`, "gi");
    for (const match of text.matchAll(tokenPattern)) {
      const suitFirst = Boolean(match[1]);
      const parsedRank = suitFirst ? match[2] : match[3];
      const parsedSuit = suitFirst ? match[1] : match[4];
      cards.push({ index: match.index, card: `${cardRank(parsedRank)}${suitSymbol(parsedSuit)}` });
    }

    const seen = new Set();
    return cards.sort((left, right) => left.index - right.index).map((item) => item.card).filter((card) => {
      if (seen.has(card)) return false;
      seen.add(card);
      return true;
    });
  }

  function streetSegments(rawText) {
    const text = String(rawText || "");
    const matches = STREET_MARKERS.map(([street, pattern]) => ({ street, index: text.search(pattern) })).filter((item) => item.index >= 0).sort((a, b) => a.index - b.index);
    const segments = { preflop: text.slice(0, matches.length ? matches[0].index : text.length) };
    matches.forEach((item, index) => { segments[item.street] = text.slice(item.index, matches[index + 1]?.index || text.length); });
    return segments;
  }

  function expectedBoard(rawText) {
    const segments = streetSegments(rawText);
    return { flop: cardsFromText(segments.flop).slice(0, 3), turn: cardsFromText(segments.turn).slice(0, 1), river: cardsFromText(segments.river).slice(0, 1) };
  }

  function createFactLedger(rawText = "") {
    const board = expectedBoard(rawText);
    const showdownCards = cardsFromText(String(rawText).split(/(?:秀出|摊牌)/i).slice(1).join(" ")).slice(0, 2);
    return {
      source: "user-explicit-text",
      immutableRules: [
        "只使用本账本中已明确的公共牌，不得补写未知牌。",
        "账本未写出的牌、花色、下注额或行动必须保持未知，不得猜测成事实。",
      ],
      board: {
        flop: board.flop,
        turn: board.turn[0] || null,
        river: board.river[0] || null,
      },
      showdownCards,
    };
  }

  function sameCards(left, right) {
    return left.length === right.length && left.every((card, index) => normalizeCard(card) === normalizeCard(right[index]));
  }

  function actionMatches(actions, street, actor, pattern, amount = null) {
    return actions.some((item) => {
      const parsedAmount = String(item.action || "").match(/\d+(?:\.\d+)?/)?.[0];
      const actualAmount = item.amount ?? parsedAmount;
      return item.street === street && item.actor === actor && pattern.test(String(item.action || "")) && (amount === null || Number(actualAmount) === Number(amount));
    });
  }

  function addIssue(issues, code, title, question) {
    if (!issues.some((item) => item.code === code)) issues.push({ code, title, question });
  }

  function auditActionClaims(rawText, actions, issues) {
    const segments = streetSegments(rawText);
    Object.entries(segments).forEach(([street, text]) => {
      for (const match of text.matchAll(/我[^，。；;\n]{0,18}(?:打|下注)\s*(\d+)/gi)) {
        if (!actionMatches(actions, street, "hero", /下注|打/, match[1])) addIssue(issues, `hero_bet_${street}_${match[1]}`, "Hero下注未能对应原文", `请确认${street}：Hero是否下注 ${match[1]}？`);
      }
      for (const match of text.matchAll(/(?:前位|大盲|他|对手)[^，。；;\n]{0,18}加注到\s*(\d+)/gi)) {
        if (!actionMatches(actions, street, "villain", /加注/, match[1])) addIssue(issues, `villain_raise_${street}_${match[1]}`, "对手加注归属冲突", `请确认${street}：加注到 ${match[1]} 的是对手吗？`);
      }
      const villainThenHeroCall = /(?:前位|大盲|他|对手)[^，。；;\n]{0,18}我[^，。；;\n]{0,8}(?:跟注|跟了|call)/i.test(text);
      if (/(?:前位|大盲|他|对手)[^，。；;\n]{0,18}(?:跟注|跟了)/i.test(text) && !villainThenHeroCall && !actionMatches(actions, street, "villain", /跟注|跟了|call/i)) addIssue(issues, `villain_call_${street}`, "对手跟注未进入行动线", `请确认${street}：对手是否跟注？`);
      if (/我[^，。；;\n]{0,18}(?:弃牌|弃了|fold)/i.test(text) && !actionMatches(actions, street, "hero", /弃牌|fold/i)) addIssue(issues, `hero_fold_${street}`, "Hero弃牌未进入行动线", `请确认${street}：Hero是否弃牌？`);
    });
  }

  function auditHandFacts({ rawText = "", hand = {} } = {}) {
    const schemaHand = hand.schema?.hand || {};
    const actions = Array.isArray(schemaHand.actions) ? schemaHand.actions : [];
    const issues = [];
    const board = expectedBoard(rawText);
    const actualBoard = schemaHand.board || {};
    [["flop", board.flop], ["turn", board.turn], ["river", board.river]].forEach(([street, expected]) => {
      if (!expected.length) return;
      const actual = street === "flop" ? (actualBoard.flop || []) : [actualBoard[street]].filter(Boolean);
      if (!sameCards(expected, actual)) addIssue(issues, `board_${street}`, "公共牌与原文冲突", `请确认${street}公共牌：${expected.join(" ")}。`);
      const systemAction = actions.find((item) => item.street === street && item.actor === "system");
      if (systemAction && !sameCards(expected, cardsFromText(systemAction.action))) addIssue(issues, `action_board_${street}`, "行动线公共牌与原文冲突", `请确认${street}公共牌：${expected.join(" ")}。`);
    });
    auditActionClaims(rawText, actions, issues);
    const showdownCards = cardsFromText(String(rawText).split(/(?:秀出|摊牌)/i).slice(1).join(" ")).slice(0, 2);
    if (showdownCards.length === 2) {
      const storedCards = schemaHand.villain?.cards || [];
      if (!sameCards(showdownCards, storedCards)) addIssue(issues, "showdown_cards", "摊牌手牌与原文冲突", `请确认对手摊牌：${showdownCards.join(" ")}。`);
      const showdownAction = actions.find((item) => item.street === "showdown");
      if (showdownAction && !showdownCards.every((card) => normalizeCard(showdownAction.action).includes(card))) addIssue(issues, "showdown_action", "摊牌行动线不完整", `请确认对手摊牌：${showdownCards.join(" ")}。`);
    }
    return { ok: issues.length === 0, issues, questions: issues.map((item) => item.question).filter(Boolean).slice(0, 3) };
  }

  return { auditHandFacts, createFactLedger };
});
