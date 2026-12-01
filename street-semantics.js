(function (global) {
  const semanticVersion = "street-semantics-v1";

  const patterns = [
    { type: "low_board", label: "未知低张", pattern: /(?:翻牌|flop)\s*[，,:：]?\s*([AKQJT2-9]{2,3})(?:小|低)(?:面|牌)?/gi, conditions: ["已知牌面点数之外还有一张未知低张", "未知牌不得被补成具体点数或花色"] },
    { type: "blank", label: "无关张", pattern: /无关(?:张|牌)?|空白(?:张|牌)?|白板(?:张|牌)?|砖牌|废牌|垃圾牌|河牌空气|转牌空气/gi, conditions: ["未让公共牌配对", "未完成已知同花或顺子听牌", "未显著改变主要牌力关系"] },
    { type: "safe", label: "安全牌", pattern: /安全(?:张|牌)?|好牌|干净(?:张|牌)?|没危险/gi, conditions: ["按Hero当前强牌视角未新增明显反超风险"] },
    { type: "missed_draw", label: "未补到听牌", pattern: /没补到|没中(?:听牌)?|没成(?:花|顺|牌)?|没连上|没成顺|不是顺子张/gi, conditions: ["未完成原文已提及的听牌"] },
    { type: "no_flush", label: "未补同花", pattern: /没发花|没有同花|不是同花牌|没补花/gi, conditions: ["未补足原文已提及的同花听牌"] },
    { type: "no_pair", label: "未让牌面配对", pattern: /没配对|没有对子牌|没让牌面配对/gi, conditions: ["公共牌未与已有公共牌同点数配对"] },
    { type: "low_card", label: "低张", pattern: /小白牌|小牌|低张/gi, conditions: ["新增公共牌点数较低；不代表天然无关"] },
    { type: "dry", label: "牌面仍干燥", pattern: /转牌很干|河牌很干|牌面还是干|牌面很干/gi, conditions: ["未显著增加可完成的抽牌组合"] },
  ];

  function inferStreet(text, index) {
    const before = text.slice(0, index);
    const matches = [...before.matchAll(/(?:翻牌|flop|转牌|turn|河牌|river)/gi)];
    const token = matches.length ? matches[matches.length - 1][0].toLowerCase() : "";
    if (/转牌|turn/.test(token)) return "turn";
    if (/河牌|river/.test(token)) return "river";
    return "flop";
  }

  function riskNote(type) {
    if (type === "low_card") return "低张在连张或同花面也可能完成强牌，需结合具体牌面核验。";
    if (type === "safe") return "“安全”是用户判断，系统会结合公共牌与范围核验，不直接当作事实。";
    return "若这张牌补同花、顺子或让牌面配对，策略结论可能改变。";
  }

  function infer(rawText = "") {
    const text = String(rawText || "");
    const hints = [];
    patterns.forEach((definition) => {
      definition.pattern.lastIndex = 0;
      let match;
      while ((match = definition.pattern.exec(text))) {
        const knownRanks = definition.type === "low_board" ? Array.from(match[1] || "") : [];
        hints.push({ street: inferStreet(text, match.index), type: definition.type, label: definition.label, phrase: match[0], knownRanks, conditions: definition.conditions, riskNote: riskNote(definition.type), source: "user-described" });
      }
    });
    return hints.filter((item, index, items) => items.findIndex((candidate) => candidate.street === item.street && candidate.type === item.type) === index);
  }

  function streetLabel(street) {
    return ({ flop: "翻牌", turn: "转牌", river: "河牌" })[street] || "该街";
  }

  function describe(hints = []) {
    return hints.map((item) => `${streetLabel(item.street)}按“${item.label}”处理`).slice(0, 2);
  }

  function rankOf(card) {
    const rank = String(card || "").toUpperCase().match(/10|[2-9TJQKA]/)?.[0] || "";
    return rank === "10" ? "T" : rank;
  }

  function keepKnownRanks(cards, ranks) {
    const remaining = [...ranks];
    return (cards || []).filter((card) => {
      const index = remaining.indexOf(rankOf(card));
      if (index < 0) return false;
      remaining.splice(index, 1);
      return true;
    });
  }

  function sanitizeBoard(board = {}, hints = []) {
    const next = { flop: [...(board.flop || [])], turn: board.turn || null, river: board.river || null };
    hints.filter((item) => item.type === "low_board" && item.knownRanks?.length).forEach((item) => {
      if (item.street === "flop") next.flop = keepKnownRanks(next.flop, item.knownRanks);
      if (item.street === "turn") next.turn = null;
      if (item.street === "river") next.river = null;
    });
    return next;
  }

  global.DPStreetSemantics = { semanticVersion, infer, describe, streetLabel, sanitizeBoard };
})(typeof window !== "undefined" ? window : globalThis);
