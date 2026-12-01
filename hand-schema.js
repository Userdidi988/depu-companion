(function () {
  const schemaVersion = "hand-review-v1";

  function amountToNumber(value) {
    const numbers = String(value || "").match(/\d+(?:\.\d+)?/g) || [];
    const number = Number.parseFloat(numbers[numbers.length - 1] || "");
    return Number.isFinite(number) ? number : null;
  }

  function normalizeAmount(value) {
    const amount = amountToNumber(value);
    return amount === null ? null : amount;
  }

  function normalizeBoard(hand) {
    const flop = Array.isArray(hand.board) ? hand.board.slice(0, 3) : [];
    return {
      flop,
      turn: hand.turn || null,
      river: hand.river || null,
    };
  }

  function normalizeActions(hand) {
    const legacyActions = Array.isArray(hand.actions) ? hand.actions : [];
    let currentStreet = "preflop";
    return legacyActions.map(([actor, action], index) => {
      const inferredStreet = inferStreet(actor);
      if (inferredStreet !== "action") currentStreet = inferredStreet;
      return {
        id: index + 1,
        street: inferredStreet === "action" ? currentStreet : inferredStreet,
        actor: normalizeActor(actor, hand),
        label: actor,
        action: String(action || ""),
        amount: normalizeActor(actor, hand) === "system" ? null : normalizeAmount(action),
      };
    });
  }

  function inferStreet(label) {
    if (/翻牌/.test(label)) return "flop";
    if (/转牌/.test(label)) return "turn";
    if (/河牌/.test(label)) return "river";
    if (/摊牌/.test(label)) return "showdown";
    return "action";
  }

  function normalizeActor(label, hand) {
    if (/我|Hero/i.test(label)) return "hero";
    if (hand.villainPosition && String(label).includes(hand.villainPosition)) return "villain";
    return "system";
  }

  function hasResultText(hand, rawText) {
    const resultText = String(hand.result?.text || "");
    return Boolean(hand.result?.heroLostBigPot)
      || Boolean(hand.result?.heroWon)
      || hand.result?.finalAction === "fold"
      || /输掉|输了|输给|赢了|赢下|赢他|赢对手|反超|拿下|收下|弃牌|弃了/.test(`${rawText} ${resultText}`);
  }

  function hasMissing(missingFields, pattern) {
    return missingFields.some((field) => pattern.test(field));
  }

  function hasDecisionQuestion(rawText) {
    return /(问题|想知道|复盘|该不该|能不能|会不会|有没有必要|是否|是不是|还是|应该|哪里|路线|怎么打|如何打|能抓|抓诈|抓诈唬|跟不跟|弃不弃|加不加)/i.test(rawText);
  }

  function hasActionLine(hand, rawText) {
    const rawHasActionLine = /(open|3bet|4bet|下注|打|跟注|call|加注|raise|过牌|check|全下|all\s*in|弃牌|fold)/i.test(rawText);
    if (String(rawText || "").trim()) return rawHasActionLine;

    const actions = Array.isArray(hand.actions) ? hand.actions : [];
    const meaningfulActions = actions.filter((item) => {
      const action = Array.isArray(item) ? item[1] : item?.action;
      return /(open|3bet|4bet|下注|打|跟注|call|加注|raise|过牌|check|全下|all\s*in|弃牌|fold)/i.test(String(action || ""));
    });
    return meaningfulActions.length >= 2;
  }

  function hasFacingBet(hand, rawText) {
    return Boolean(hand.focusBet || hand.riverBet || hand.turnBet || hand.flopBet)
      || /(面对|打了?|下注|加注|超池|满池|半池|全下|all\s*in|推|推了?|check-raise|过牌加注)\s*\d*/i.test(rawText);
  }

  function clarificationFromHand(hand, missingFields) {
    const rawText = String(hand.rawText || "");
    const missingFieldCodes = [];
    const questions = [];
    const pushQuestion = (code, question) => {
      missingFieldCodes.push(code);
      questions.push(question);
    };

    if (hasMissing(missingFields, /Hero手牌|手牌/)) {
      pushQuestion("heroCards", "请补充你的手牌，例如 A♠K♠ 或黑桃A红桃K。");
    }
    if (hasMissing(missingFields, /Hero位置|位置/) && !hand.heroPosition) {
      pushQuestion("heroPosition", "请补充你的位置，例如 BTN、CO、HJ、SB、BB。");
    }
    if (hasMissing(missingFields, /公共牌|翻牌/) || !Array.isArray(hand.board) || hand.board.length < 3) {
      pushQuestion("board", "请补充公共牌到你要复盘的那一街，例如翻牌、转牌、河牌。");
    }
    if (hasMissing(missingFields, /对手位置/) && !hand.villainName && !hand.villainPosition) {
      pushQuestion("villainIdentity", "请补充主要对手的位置或昵称，例如大盲、按钮位、老王。");
    }
    if (hasMissing(missingFields, /有效筹码|筹码/) && !hand.stack) {
      pushQuestion("effectiveStack", "请补充有效后手或大概筹码深度，例如后手3000分。");
    }
    if (!hasActionLine(hand, rawText)) {
      pushQuestion("actionLine", "请补充关键行动线：谁下注、谁跟注、谁加注、每次大概多少分。");
    }
    if (hasDecisionQuestion(rawText) && !hasFacingBet(hand, rawText)) {
      pushQuestion("facingBet", "请补充当前你面对的下注或全下大概是多少分。");
    }
    return {
      needsClarification: questions.length > 0,
      missingFieldCodes: [...new Set(missingFieldCodes)],
      clarificationQuestions: [...new Set(questions)].slice(0, 3),
    };
  }

  function qualityFromConfidence(parseConfidence = [], hand = {}) {
    const missingFields = parseConfidence
      .filter((item) => item?.tone === "warn" || item?.status === "默认/推测")
      .map((item) => item.label)
      .filter(Boolean);
    const clarification = clarificationFromHand(hand, missingFields);
    const confidence = Math.max(0.35, Math.min(0.96, 1 - missingFields.length * 0.08));
    const quality = {
      confidence: Number(confidence.toFixed(2)),
      missingFields,
      needsUserCorrection: missingFields.length > 0,
      ...clarification,
      warnings: [
        ...missingFields.map((field) => `${field}未完全确认，请在牌局描述中核对。`),
        ...(clarification.needsClarification ? ["关键信息不足，请先补充最少必要信息。"] : []),
      ],
    };
    return window.DPQualityClassifier?.classifyQuality ? window.DPQualityClassifier.classifyQuality(quality) : quality;
  }

  function buildSource(hand, options = {}) {
    return {
      inputType: options.inputType || "text",
      language: "zh-CN",
      rawText: options.rawText || hand.rawText || "",
      parserMode: hand.parserMode || "lightweight",
    };
  }

  function buildHandFacts(hand) {
    return {
      gameType: hand.gameType || "积分局",
      stakes: hand.stakes || null,
      potType: hand.fourBet ? "4bet底池" : hand.threeBet ? "3bet底池" : "单加注底池",
      effectiveStack: normalizeAmount(hand.stack),
      hero: {
        position: hand.heroPosition || null,
        cards: Array.isArray(hand.heroCards) ? hand.heroCards.slice(0, 2) : [],
        stack: normalizeAmount(hand.stack),
        state: hand.heroState || null,
      },
      villain: {
        profileKey:
          hand.opponentProfileKey ||
          hand.opponentProfileSnapshot?.profileKey ||
          hand.opponentProfileSnapshot?.key ||
          (hand.villainName ? `name:${hand.villainName}` : `temporary:${hand.villainPosition || "unknown"}`),
        name: hand.villainName || hand.opponentProfileSnapshot?.name || null,
        position: hand.villainPosition || null,
        cards: hand.showdown?.villainCards || [],
        stack: null,
        style: hand.villainStyle || hand.opponentProfileSnapshot?.style || null,
      },
      board: normalizeBoard(hand),
      actions: normalizeActions(hand),
      result: {
        heroResult: hand.result?.heroLostBigPot ? "lose" : hand.result?.heroWon ? "win" : hand.result?.finalAction === "fold" ? "fold" : "unknown",
        potSizeType: hand.result?.heroLostBigPot ? "大底池" : "普通底池",
        showdown: Boolean(hand.showdown),
        summary: hand.result?.text || null,
      },
    };
  }

  function buildAnalysisInput(hand) {
    return {
      focusStreet: hand.focusStreet || "flop",
      focusBoard: hand.focusBoard?.length ? hand.focusBoard : hand.board || [],
      focusBet: normalizeAmount(hand.focusBet || hand.flopBet),
      focusPot: normalizeAmount(hand.focusPot || hand.pot),
      potType: hand.fourBet ? "4bet底池" : hand.threeBet ? "3bet底池" : "单加注底池",
      effectiveStack: normalizeAmount(hand.stack),
      heroStateLevel: hand.heroState?.level || null,
      opponentProfileKey:
        hand.opponentProfileKey ||
        hand.opponentProfileSnapshot?.profileKey ||
        hand.opponentProfileSnapshot?.key ||
        (hand.villainName ? `name:${hand.villainName}` : `temporary:${hand.villainPosition || "unknown"}`),
      focusQuestions: hand.focusQuestions || [],
      semanticAssumptions: Array.isArray(hand.semanticAssumptions) ? hand.semanticAssumptions : [],
    };
  }

  function normalizeHand(hand, options = {}) {
    return {
      schemaVersion,
      source: buildSource(hand, options),
      hand: buildHandFacts(hand),
      analysisInput: buildAnalysisInput(hand),
      quality: qualityFromConfidence(hand.parseConfidence || [], hand),
    };
  }

  function attachSchema(hand, options = {}) {
    return {
      ...hand,
      schema: normalizeHand(hand, options),
    };
  }

  window.DPHandSchema = {
    schemaVersion,
    amountToNumber,
    normalizeHand,
    attachSchema,
  };
})();
