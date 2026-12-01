(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.DPPokerVocabulary = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const suitVocabulary = [
    { symbol: "♠", canonical: "黑桃", aliases: ["黑桃", "spade", "spades"], contextualAliases: ["葵扇"] },
    { symbol: "♥", canonical: "红桃", aliases: ["红桃", "红心", "heart", "hearts"], contextualAliases: [] },
    { symbol: "♦", canonical: "方块", aliases: ["方块", "方片", "方板", "diamond", "diamonds"], contextualAliases: ["钻石", "菱形", "红砖", "砖块", "阶砖", "方角", "巴片"] },
    { symbol: "♣", canonical: "梅花", aliases: ["梅花", "草花", "club", "clubs"], contextualAliases: ["三叶草"] },
  ];

  const rankPattern = /^(10|[2-9TJQKA])/i;
  const suitAliases = suitVocabulary
    .flatMap((entry) => [
      ...entry.aliases.map((alias) => ({ alias, symbol: entry.symbol, contextual: false })),
      ...entry.contextualAliases.map((alias) => ({ alias, symbol: entry.symbol, contextual: true })),
      { alias: entry.symbol, symbol: entry.symbol, contextual: false },
    ])
    .sort((left, right) => right.alias.length - left.alias.length);

  function readRank(text, start) {
    const match = String(text || "").slice(start).match(rankPattern);
    if (!match) return null;
    return { value: match[1].toUpperCase().replace("10", "T"), end: start + match[1].length };
  }

  function readSuit(text, start) {
    const source = String(text || "").slice(start).toLowerCase();
    const entry = suitAliases.find((item) => source.startsWith(item.alias.toLowerCase()));
    return entry ? { ...entry, end: start + entry.alias.length } : null;
  }

  function skipSpaces(text, index) {
    let cursor = index;
    while (/\s/.test(text[cursor] || "")) cursor += 1;
    return cursor;
  }

  // Tokenize cards left-to-right. This prevents adjacent cards from being crossed,
  // such as reading "方块Q黑桃5" as a single Q-black-spade card.
  function normalizeCardText(value) {
    const text = String(value || "");
    let output = "";
    let index = 0;

    while (index < text.length) {
      const suit = readSuit(text, index);
      if (suit) {
        const rank = readRank(text, skipSpaces(text, suit.end));
        if (rank) {
          output += `${rank.value}${suit.symbol}`;
          index = rank.end;
          continue;
        }
      }

      const rank = readRank(text, index);
      if (rank) {
        const next = readSuit(text, skipSpaces(text, rank.end));
        if (next) {
          output += `${rank.value}${next.symbol}`;
          index = next.end;
          continue;
        }
      }

      output += text[index];
      index += 1;
    }

    return output;
  }

  function extractCards(value) {
    const normalized = normalizeCardText(value);
    const seen = new Set();
    return (normalized.match(/[2-9TJQKA][♠♥♦♣]/gi) || []).filter((card) => {
      const normalizedCard = card.toUpperCase();
      if (seen.has(normalizedCard)) return false;
      seen.add(normalizedCard);
      return true;
    });
  }

  function listSuitVocabulary() {
    return suitVocabulary.map((entry) => ({
      symbol: entry.symbol,
      canonical: entry.canonical,
      aliases: [...entry.aliases],
      contextualAliases: [...entry.contextualAliases],
    }));
  }

  return { normalizeCardText, extractCards, listSuitVocabulary };
});
