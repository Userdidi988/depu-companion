(function (global) {
  const analysisVersion = "review-harness-v4";
  const storageKey = "dp-companion-stable-reports-v1";
  const maxEntries = 30;

  function canonicalFacts(hand = {}) {
    const schemaHand = hand.schema?.hand || {};
    const board = schemaHand.board || {};
    const actions = Array.isArray(schemaHand.actions) ? schemaHand.actions : [];
    return {
      source: String(hand.schema?.source?.rawText || hand.rawText || "").replace(/\s+/g, " ").trim(),
      hero: schemaHand.hero || { position: hand.heroPosition || null, cards: hand.heroCards || [] },
      villain: { position: schemaHand.villain?.position || hand.villainPosition || null },
      board: { flop: board.flop || hand.board || [], turn: board.turn || hand.turn || null, river: board.river || hand.river || null },
      effectiveStack: schemaHand.effectiveStack ?? hand.stack ?? null,
      actions: actions.map((item) => [item.street, item.actor, item.action, item.amount ?? null]),
      semanticAssumptions: (hand.semanticAssumptions || []).map((item) => [item.street, item.type, item.phrase]),
    };
  }

  function hash(value) {
    let result = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      result ^= value.charCodeAt(index);
      result = Math.imul(result, 16777619);
    }
    return (result >>> 0).toString(36);
  }

  function identify(hand = {}) {
    return { analysisVersion, analysisFingerprint: `hr2-${hash(JSON.stringify(canonicalFacts(hand)))}` };
  }

  function read() {
    try {
      const items = JSON.parse(global.localStorage?.getItem(storageKey) || "[]");
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
  }

  function write(entries) {
    try {
      global.localStorage?.setItem(storageKey, JSON.stringify(entries.slice(0, maxEntries)));
    } catch {
      // Storage can be unavailable in private browser sessions; the review still works.
    }
  }

  function isEligible(hand = {}) {
    return Boolean(hand.modelReportStatus === "applied" && hand.report?.modelReportApplied && !hand.schema?.quality?.needsClarification && hand.factAudit?.ok !== false);
  }

  function save(hand = {}) {
    if (!isEligible(hand)) return false;
    const identity = identify(hand);
    const entry = { ...identity, savedAt: new Date().toISOString(), hand: { ...hand, ...identity } };
    const entries = read().filter((item) => !(item.analysisVersion === identity.analysisVersion && item.analysisFingerprint === identity.analysisFingerprint));
    entries.unshift(entry);
    write(entries);
    return true;
  }

  function find(hand = {}) {
    const identity = identify(hand);
    const entry = read().find((item) => item.analysisVersion === identity.analysisVersion && item.analysisFingerprint === identity.analysisFingerprint);
    return entry?.hand ? { ...entry.hand, ...identity, stableReportReused: true } : null;
  }

  global.DPReviewVersioning = { analysisVersion, identify, isEligible, save, find };
})(typeof window !== "undefined" ? window : globalThis);
