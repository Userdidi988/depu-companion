(function () {
  const adapterVersion = "llm-adapter-v4";
  const modelContract = "hand-review-v1";
  const promptVersion = "prompt-v11-decision-node-ledger";
  const defaultConfig = {
    provider: "mock",
    enabled: false,
    model: "",
    endpoint: "",
    apiKey: "",
    timeoutMs: 15000,
  };
  const currentHostname = window.location?.hostname || "";
  const apiOrigin = ["127.0.0.1", "localhost", ""].includes(currentHostname)
    ? "http://127.0.0.1:8787"
    : window.location.origin;
  const localMockProxyEndpoint = `${apiOrigin}/api/llm/parse-hand`;
  const traceStoreKey = "depu-llm-traces-v1";
  const defaultTraceConfig = {
    enabled: false,
    maxEntries: 30,
  };
  let runtimeConfig = { ...defaultConfig };
  let traceConfig = { ...defaultTraceConfig };

  const systemPrompt = [
    "你是德扑伴侣的专用牌局解析器，只处理德州扑克积分局赛后复盘。",
    "你不是通用聊天机器人，不回答天气、写作、娱乐、金融、闲聊或任何非牌局复盘问题。",
    "你必须只输出符合 hand-review-v1 的 JSON 对象，不能输出 Markdown、解释文字、寒暄或代码块。",
    "如果输入不是德州扑克复盘内容，返回 status=out_of_scope，并在 quality.clarificationQuestions 中提示用户只输入需要复盘的德州扑克手牌。",
    "必须读取 source.rawText、lightweightParse 和 memoryContext；数据库画像只能影响实战偏离和追问重点，不能改写用户提供的牌局事实。",
    "不能凭空编造缺失事实。关键信息缺失时，设置 quality.needsClarification=true，并给出最多3个用户能直接回答的问题。",
    "筹码单位规则：用户明确写 BB、bb、个盲或大盲时按 BB 理解；未写单位时默认按积分理解，数值大于500时直接按积分处理，不为单位单独追问。牌面使用 ♠ ♥ ♦ ♣ 四色牌字符。",
    "不要伪装成精确 GTO solver；V1 只给理论基准、实战偏离、纪律提醒和记忆点。",
  ].join("\n");

  const userPromptTemplate = [
    "请根据以下 JSON 请求生成 hand-review-v1 JSON。",
    "硬性要求：",
    "1. 只输出 JSON。",
    "2. 若 source.rawText 不是德州扑克牌局复盘，返回 out_of_scope。",
    "3. 若缺最终行动、输赢结果或关键公共牌，先追问，不要强行生成最终结论。",
    "4. 必须保留用户确认过的事实；轻量解析和数据库画像只是参考。",
    "5. memoryContext.opponentProfile 必须进入判断依据，但不能覆盖 hand 事实。",
    "6. tags 最多 3 个。",
    "",
    "请求 JSON：",
  ].join("\n");

  const tunedSystemPrompt = [
    "Decision-node review rule: if the user is asking whether to call, fold, raise, or whether the line is correct at the current decision point, produce a full review even if final action or showdown result is missing.",
    "Only set quality.needsClarification=true when missing facts would change the conclusion: hero cards, board cards, position, or the key action line. Missing an exact stack or bet size alone must not block a report.",
    "你是德扑伴侣的专用牌局复盘模型，只处理德州扑克积分局赛后复盘。",
    "你不是通用聊天机器人。非德州扑克复盘内容必须返回 status=out_of_scope，不要回答闲聊、金融、娱乐或无关问题。",
    "你必须只输出 JSON 对象，且必须符合 hand-review-v1。不要输出 Markdown、解释文字、代码块或寒暄。",
    "你必须读取 source.rawText、lightweightParse 和 memoryContext。用户确认过的牌局事实优先级最高。",
    "数据库对手画像只能影响 Exploit思路（针对性打法）、实战偏离、纪律提醒和追问重点，不能改写手牌、公共牌、行动线或结果。",
    "GTO 是理论底线；Exploit思路是结合对手画像、位置、筹码深度、下注线和 Hero 状态后的实战偏离。",
    "如果用户是在问当前节点该不该跟、弃、加，或路线是否有问题，只要手牌、位置、公共牌、有效后手、当前下注和关键行动线足够，就直接生成完整复盘；不要因为缺少最终输赢结果而追问。",
    "只有缺少会改变结论的核心事实时才设置 quality.needsClarification=true：Hero手牌、位置、公共牌或关键行动线。单独缺少精确有效后手或下注额时不能阻断报告。",
    "如果信息足够，不要追问；必须输出可接管报告字段。不要空泛复述轻量报告。",
    "筹码单位规则：明确 BB、bb、个盲或大盲时按 BB 理解；未写单位时按积分理解，数值大于500时直接视为积分，不要为单位单独追问。tags 最多 3 个。",
  ].join("\n");

  const tunedUserPromptTemplate = [
    "Decision-node review: questions like should I call/fold/raise here, or what is wrong with this line, are valid review requests. Do not require final action or final result for these.",
    "If the current decision point has enough facts, set quality.needsClarification=false and output full analysis.",
    "请根据下面 JSON 请求生成 hand-review-v1 JSON。",
    "",
    "强制要求：",
    "1. 只能输出 JSON。",
    "2. schemaVersion 必须是 hand-review-v1。",
    "3. 如果不是德州扑克复盘，返回 status=out_of_scope。",
    "4. 如果 quality.needsClarification=false，analysis 必须包含以下固定字段：parserMode, focusStreet, focusBoard, spotLabel, coreConflict, professionalAnalysis, finalAdvice, keyMistakes, gtoBaseline, exploitThought, practicalAdjustment, practicalReminder, frequencies, route, risks, adjustments, memoryPoint, tags。",
    "5. gtoBaseline、exploitThought、practicalAdjustment 必须都是 { title, action, reason }。",
    "6. gtoBaseline.reason 必须说明理论底线；exploitThought.reason 必须说明针对哪个对手特征或下注线偏离；finalAdvice 必须是具体行动建议，不能少于 18 个汉字。",
    "7. 不要输出这些非合同字段：summary、streetByStreet、theoryBaseline、practicalDeviation、disciplineReminders、memoryPoints、exploitNotes。",
    "8. 如果你想逐街分析，请压缩进 professionalAnalysis 或 route，不要新增字段。",
    "9. keyMistakes 最多 3 条，每条必须是可执行错误点。",
    "10. practicalReminder 可以有纪律提醒和一句气势话，但必须有牌局逻辑支撑。",
    "",
    "输出骨架示例，只能按这个字段体系扩写：",
    "{",
    "  \"schemaVersion\": \"hand-review-v1\",",
    "  \"provider\": \"deepseek\",",
    "  \"analysis\": {",
    "    \"parserMode\": \"llm\",",
    "    \"focusStreet\": \"turn|river|flop|preflop\",",
    "    \"focusBoard\": [],",
    "    \"spotLabel\": \"简短局面标签\",",
    "    \"coreConflict\": \"这手牌的核心矛盾\",",
    "    \"professionalAnalysis\": \"专业玩家分析，短而具体\",",
    "    \"finalAdvice\": \"最终行动建议\",",
    "    \"keyMistakes\": [\"错误点1\", \"错误点2\"],",
    "    \"gtoBaseline\": { \"title\": \"GTO基准\", \"action\": \"行动\", \"reason\": \"理论理由\", \"frequencies\": { \"call\": 0, \"raise\": 0, \"fold\": 0 } },",
    "    \"exploitThought\": { \"title\": \"Exploit思路（针对性打法）\", \"action\": \"行动\", \"reason\": \"结合对手画像、下注线或筹码深度的理由\" },",
    "    \"practicalAdjustment\": { \"title\": \"实战偏离\", \"action\": \"行动\", \"reason\": \"实战理由\" },",
    "    \"practicalReminder\": { \"tone\": \"discipline\", \"title\": \"纪律提醒\", \"text\": \"提醒内容\", \"reason\": \"为什么这样提醒\" },",
    "    \"frequencies\": { \"call\": 0, \"raise\": 0, \"fold\": 0 },",
    "    \"route\": [{ \"stage\": \"当前节点\", \"action\": \"行动\", \"note\": \"一句说明\" }],",
    "    \"risks\": [{ \"title\": \"风险\", \"text\": \"说明\" }],",
    "    \"adjustments\": [{ \"condition\": \"条件\", \"advice\": \"调整\" }],",
    "    \"memoryPoint\": \"下次记忆点\",",
    "    \"tags\": [\"最多三个标签\"]",
    "  },",
    "  \"memory\": {",
    "    \"memoryPoint\": \"下次记忆点\",",
    "    \"leakCandidate\": \"可能漏洞\",",
    "    \"libraryTitle\": \"牌库标题\",",
    "    \"librarySubtitle\": \"牌库副标题\"",
    "  },",
    "  \"quality\": {",
    "    \"confidence\": 0.8,",
    "    \"missingFields\": [],",
    "    \"needsUserCorrection\": false,",
    "    \"needsClarification\": false,",
    "    \"clarificationQuestions\": [],",
    "    \"warnings\": []",
    "  }",
    "}",
    "",
    "请求 JSON：",
  ].join("\n");

  const liteSystemPrompt = [
    "你是德扑伴侣的专用复盘模型，只处理德州扑克积分局赛后复盘。",
    "只输出 hand-review-v1 JSON，不要 Markdown、寒暄或代码块。非德州扑克复盘返回 status=out_of_scope。",
    "source.rawText 是唯一事实权威；lightweightParse 只是可能出错的本地提示，它的 missingFields、默认牌和 clarificationQuestions 都不能直接复制。若冲突，以原文为准。",
    "factLedger 是从用户原文提取出的明确事实账本。账本中出现的公共牌和摊牌牌必须逐张保留；账本未写出的内容保持未知。不得用常见牌面、解析器默认值或自己的推测覆盖账本。",
    "先独立理解玩家白话和语音转写。常见说法包括：D位=BTN，CK=check/过牌，中Q=击中一对Q，买花=同花听牌，买顺=顺子听牌，空气/空白牌=没有改变核心牌力的牌。",
    "数字后面的BB、bb、个BB表示筹码单位，不是大盲位置；只有BB作为独立位置或行动者出现时才表示大盲位。按1BB=1积分换算展示，不改变用户输入的数值。",
    "没有明确提出问题时，默认 reviewScope=full_line，复盘整条行动线；从行动线中按影响力选择1至3个关键决策点，优先筹码影响大、范围变化大或最容易重复犯错的节点。没有明显问题时不要为了凑满3条而编造错误，也不要因此追问用户想复盘哪一街。",
    "由你最终判断是否需要补充。只有缺失内容会实质改变战略结论时才追问；精确花色、河牌点数或有效筹码不影响方向时，可以在 assumptions 中透明记录后继续分析。",
    "semanticHints 是用户对未知公共牌的口语描述，例如无关张、砖牌、白板、没补到、没发花、没配对或安全牌。它们是用户声明的条件，不是具体牌面事实：不得补成某张牌；先检查条件是否足以维持结论。若条件不影响结论，继续复盘并在 interpretation.assumptions 写明；若会改变同花、顺子、牌面配对、范围或关键行动结论，才追问具体牌。特别是“KQ小”“88小”这类说法，只确认已写出的两张点数和另一张未知低张；禁止把未知低张写成K、Q或任何具体牌。",
    "确需追问时最多提出3个针对原文不确定点的问题，不要让用户重新提供已经说过的手牌、公共牌或行动。",
    "每次都输出 interpretation，概括你对牌局的理解和假设；不能凭空补成确定事实。interpretation.actions 必须按 preflop、flop、turn、river、showdown 顺序输出逐街行动事件，每项含 street、actor(hero|villain|system)、action、amount、evidence；evidence 必须是原文中的短句。",
    "对手画像只用于 Exploit思路（针对性打法）和实战偏离，不能改写牌局事实。",
    "如果用户是在问当前节点该跟、弃、加或路线是否有问题，即使没有最终输赢，也必须给完整复盘；不要把缺少最终结果写入 warnings。",
    "只有缺少会改变结论的核心事实时才 needsClarification=true：Hero手牌、公共牌、位置或关键行动线。单独缺少精确有效后手或下注额时不能阻断报告。",
    "GTO行动必须符合当前节点：对手过牌给Hero时只能建议过牌或下注尺度；Hero面对下注时才能建议弃牌、跟注或加注。不要用固定的跟注/加注/弃牌模板套所有局面。",
    "标题、spotLabel、summary、GTO行动和route第一项必须描述同一个当前节点。若对手在河牌过牌且Hero问如何价值下注，必须写成Hero主动薄价值节点；禁止出现‘面对下注’、‘跟注一次’或把前一街Hero自己的下注误写成当前面对的下注。",
    "route 按当前节点、下一街、河牌条件依次书写；当前行动与后续计划必须分开。没有求解器数据时不要声称百分比是精确GTO频率。",
    "条件行动必须写清触发条件，例如“若对手下注则弃牌”；不要把“过牌弃牌”或“过牌跟注”写成同一时刻的含糊动作。",
    "筹码单位规则：明确 BB、bb、个盲或大盲时按 BB 理解；未写单位时按积分理解，数值大于500时直接视为积分，不要为单位单独追问。输出要短、直接、能执行。tags 最多 3 个。",
  ].join("\n");

  const liteUserPromptTemplate = [
    "根据请求 JSON 生成一份简洁可用的复盘。只输出 JSON。",
    "字段规则：schemaVersion 必须是 hand-review-v1；每次必须输出 interpretation.actions（逐街行动数组，字段为 street、actor、action、amount、evidence）；不需要追问时 analysis 必须包含 parserMode, focusStreet, focusBoard, spotLabel, coreConflict, professionalAnalysis, finalAdvice, keyMistakes, gtoBaseline, exploitThought, practicalAdjustment, practicalReminder, route, risks, adjustments, memoryPoint, tags。",
    "长度规则：coreConflict 25字以内；professionalAnalysis 90-160字；finalAdvice 25-70字；每个 reason 30-80字；keyMistakes 最多3条；route、risks、adjustments 最多3条。",
    "追问规则：你拥有最终追问权。缺少最终输赢、没有显式提问、只记得河牌是空白牌，均不应单独触发追问。用户未写单位时默认按积分理解，数值大于500直接按积分处理，不应为此追问；明确 BB、bb、个盲或大盲时按 BB 理解。只有无法可靠确定Hero手牌/关键公共牌/关键行动，或缺失信息会改变结论时，才 needsClarification=true。",
    "自然语言规则：识别D位、CK、中Q、买花、买顺、空气、平跟、打一枪等常见扑克口语。识别无关张、无关牌、空白牌、白板、砖牌、废牌、安全牌、没补到、没连上、没发花、没配对、低张、牌面很干等描述；对不影响结论的未知细节写入 interpretation.assumptions，不能补成具体牌。",
    "内容规则：GTO给理论底线并使用当前节点合法行动；Exploit思路（针对性打法）结合对手画像、下注线、位置和筹码深度；最终建议必须区分当前行动和条件行动。若原文没有明确金额、底池或有效后手，禁止编造具体积分、BB或赔率；只能使用小/中/大尺度或底池比例，并说明数值无法精确计算。",
    "禁止字段：summary、streetByStreet、theoryBaseline、practicalDeviation、disciplineReminders、memoryPoints、exploitNotes。",
    "输出骨架：",
    "{\"schemaVersion\":\"hand-review-v1\",\"provider\":\"deepseek\",\"interpretation\":{\"summary\":\"一句话复述\",\"confidence\":0.8,\"reviewScope\":\"full_line\",\"assumptions\":[],\"hero\":{\"position\":\"BTN\",\"cards\":[\"K♥\",\"Q♥\"]},\"villain\":{\"position\":\"SB\",\"cards\":[]},\"board\":{\"flop\":[\"A♠\",\"Q♥\",\"5♣\"],\"turn\":\"J♥\",\"river\":null},\"effectiveStack\":null,\"actions\":[{\"street\":\"flop\",\"actor\":\"hero\",\"action\":\"下注\",\"amount\":300,\"evidence\":\"我打300\"}]},\"analysis\":{\"parserMode\":\"llm\",\"focusStreet\":\"river\",\"focusBoard\":[],\"spotLabel\":\"简短局面标签\",\"coreConflict\":\"核心矛盾\",\"professionalAnalysis\":\"90-160字专业分析\",\"finalAdvice\":\"当前行动与条件行动\",\"keyMistakes\":[\"最多三条\"],\"gtoBaseline\":{\"title\":\"GTO基准\",\"action\":\"当前节点合法行动与尺度\",\"reason\":\"理论理由\"},\"exploitThought\":{\"title\":\"Exploit思路（针对性打法）\",\"action\":\"行动\",\"reason\":\"针对性理由\"},\"practicalAdjustment\":{\"title\":\"实战偏离\",\"action\":\"行动\",\"reason\":\"实战理由\"},\"practicalReminder\":{\"tone\":\"discipline\",\"title\":\"纪律提醒\",\"text\":\"一句提醒\",\"reason\":\"逻辑支撑\"},\"route\":[{\"stage\":\"当前节点\",\"action\":\"合法行动\",\"note\":\"一句说明\"}],\"risks\":[],\"adjustments\":[],\"memoryPoint\":\"下次记忆点\",\"tags\":[]},\"memory\":{},\"quality\":{\"confidence\":0.8,\"missingFields\":[],\"needsUserCorrection\":false,\"needsClarification\":false,\"clarificationQuestions\":[],\"warnings\":[]}}",
    "请求 JSON：",
  ].join("\n");

  function clone(value) {
    return JSON.parse(JSON.stringify(value || null));
  }

  function classifyQuality(quality = {}) {
    return window.DPQualityClassifier?.classifyQuality ? window.DPQualityClassifier.classifyQuality(quality) : quality;
  }

  function normalizeResponseQuality(response) {
    if (!response || typeof response !== "object" || !response.quality) return response;
    const quality = classifyQuality(response.quality);
    const clarificationQuestions = Array.isArray(quality.clarificationQuestions)
      ? quality.clarificationQuestions.map((question) => String(question || "").trim()).filter(Boolean).slice(0, 3)
      : [];
    const hasEmptyClarification = quality.needsClarification && !clarificationQuestions.length;
    return {
      ...response,
      quality: {
        ...quality,
        clarificationQuestions,
        // A clarification state without a question traps the user on an empty page.
        // Treat it as an invalid model response so the normal validation fallback can continue.
        needsClarification: hasEmptyClarification ? false : quality.needsClarification,
        needsUserCorrection: hasEmptyClarification ? false : quality.needsUserCorrection,
        warnings: hasEmptyClarification
          ? [...(quality.warnings || []), "模型未给出可执行的补充问题，已按现有事实继续分析。"]
          : quality.warnings || [],
      },
    };
  }

  function sanitizeConfig(config = {}) {
    const provider = ["mock", "custom", "openai"].includes(config.provider) ? config.provider : "mock";
    return {
      ...defaultConfig,
      ...config,
      provider,
      enabled: Boolean(config.enabled) && provider !== "mock",
      timeoutMs: Number(config.timeoutMs) > 0 ? Number(config.timeoutMs) : defaultConfig.timeoutMs,
    };
  }

  function configure(config = {}) {
    runtimeConfig = sanitizeConfig({ ...runtimeConfig, ...config });
    return getConfig();
  }

  function getConfig() {
    return {
      ...runtimeConfig,
      apiKey: runtimeConfig.apiKey ? "[configured]" : "",
    };
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function createTraceId() {
    return `trace_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function getStorage() {
    try {
      return typeof localStorage !== "undefined" ? localStorage : null;
    } catch {
      return null;
    }
  }

  function readTraces() {
    const storage = getStorage();
    if (!storage) return [];
    try {
      const parsed = JSON.parse(storage.getItem(traceStoreKey) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeTraces(traces) {
    const storage = getStorage();
    if (!storage) return false;
    storage.setItem(traceStoreKey, JSON.stringify(traces));
    return true;
  }

  function maskConfig(config = {}) {
    return {
      ...config,
      apiKey: config.apiKey ? "[configured]" : "",
    };
  }

  function createTraceEntry({ traceId, startedAt, endedAt, durationMs, rawText, config, request, messages, result }) {
    return {
      id: traceId,
      createdAt: startedAt,
      completedAt: endedAt,
      durationMs,
      adapterVersion,
      promptVersion,
      modelContract,
      provider: result?.provider || config.provider,
      mode: result?.mode || null,
      ok: Boolean(result?.ok),
      fallbackReason: result?.fallbackReason || null,
      validation: result?.validation || null,
      rawText: String(rawText || request?.source?.rawText || ""),
      config: maskConfig(config),
      request: clone(request),
      messages: clone(messages),
      response: clone(result?.response),
    };
  }

  function saveTrace(entry) {
    if (!traceConfig.enabled) return false;
    const maxEntries = Number(traceConfig.maxEntries) > 0 ? Number(traceConfig.maxEntries) : defaultTraceConfig.maxEntries;
    const traces = [entry, ...readTraces()].slice(0, maxEntries);
    return writeTraces(traces);
  }

  function traceSummary(entry) {
    return {
      id: entry.id,
      createdAt: entry.createdAt,
      provider: entry.provider,
      mode: entry.mode,
      ok: entry.ok,
      fallbackReason: entry.fallbackReason,
      durationMs: entry.durationMs,
      rawTextPreview: String(entry.rawText || "").slice(0, 80),
    };
  }

  function compactHand(hand = {}) {
    return {
      parserMode: hand.parserMode || "lightweight",
      gameType: hand.gameType || "积分局",
      hero: {
        position: hand.heroPosition || null,
        cards: hand.heroCards || [],
        stack: hand.stack || null,
        state: hand.heroState || null,
      },
      villain: {
        position: hand.villainPosition || null,
        name: hand.villainName || null,
        style: hand.villainStyle || null,
        profileKey: hand.opponentProfileKey || null,
      },
      board: {
        flop: hand.board || [],
        turn: hand.turn || null,
        river: hand.river || null,
      },
      potType: hand.fourBet ? "4bet底池" : hand.threeBet ? "3bet底池" : "单加注底池",
      actions: hand.actions || [],
      result: hand.result || null,
      quality: hand.schema?.quality || null,
    };
  }

  function compactOpponentProfile(profile = {}) {
    const tagCounts = profile.tagCounts || {};
    const topTags = Object.entries(tagCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([tag]) => tag);
    return {
      profileKey: profile.profileKey || profile.key || null,
      name: profile.name || null,
      hands: profile.hands || 0,
      position: profile.position || null,
      commonPositions: profile.positionCounts || {},
      style: profile.style || null,
      tags: (profile.tags || topTags || []).slice(0, 3),
      tagCounts,
      stats: profile.stats || {},
      recentReviewIds: profile.recentReviewIds || [],
      lastPlayedAt: profile.lastPlayedAt || null,
      note: profile.note || null,
      source: profile.source || null,
    };
  }

  function createParseRequest(rawText, lightweightHand = {}, context = {}) {
    const opponentProfile = context.opponentProfile || lightweightHand.opponentProfileSnapshot || null;
    const semanticHints = Array.isArray(lightweightHand.semanticAssumptions)
      ? lightweightHand.semanticAssumptions
      : window.DPStreetSemantics?.infer?.(rawText) || [];
    const factLedger = window.DPFactAudit?.createFactLedger?.(rawText) || null;
    return {
      adapterVersion,
      task: "parse-hand-review",
      contract: modelContract,
      language: "zh-CN",
      source: {
        inputType: context.inputType || "text",
        rawText: String(rawText || lightweightHand.rawText || ""),
      },
      constraints: {
        domainOnly: true,
        gameType: "积分局",
        chipsUnit: "积分",
        maxTags: 3,
        outputJsonOnly: true,
        noRealtimeAdvice: true,
        doNotInventMissingFacts: true,
        reviewFlowMode: context.reviewFlowMode || "beta-model-first",
        modelFirst: context.modelFirst !== false,
        lightweightParseRole: "qa_and_fallback_only",
        outOfScopeStatus: "out_of_scope",
        analysisVersion: lightweightHand.analysisVersion || window.DPReviewVersioning?.analysisVersion || "review-harness-v3",
      },
      clarificationPolicy: {
        authority: "model",
        maxQuestions: 3,
        defaultReviewScope: "full_line",
        lightweightQualityIsAdvisory: true,
        acceptSemanticBlankCards: true,
        askOnlyWhenConclusionWouldChange: true,
      },
      lightweightParse: compactHand(lightweightHand),
      semanticHints,
      factLedger,
      memoryContext: {
        opponentProfile: opponentProfile ? compactOpponentProfile(opponentProfile) : null,
        heroState: lightweightHand.heroState || null,
      },
      expectedOutput: {
        schemaVersion: modelContract,
        jsonOnly: true,
        outOfScopeShape: {
          schemaVersion: modelContract,
          status: "out_of_scope",
          quality: {
            needsUserCorrection: true,
            needsClarification: true,
            clarificationQuestions: ["请只输入需要复盘的德州扑克牌局。"],
          },
        },
        needsClarificationPath: "quality.needsClarification",
        clarificationQuestionsPath: "quality.clarificationQuestions",
      },
    };
  }

  function createPromptMessages(request) {
    return [
      {
        role: "system",
        content: liteSystemPrompt,
      },
      {
        role: "user",
        content: `${liteUserPromptTemplate}\n${JSON.stringify(request)}`,
      },
    ];
  }

  function normalizeInterpretedCard(value) {
    const normalized = String(value || "")
      .trim()
      .toUpperCase()
      .replace(/^10/, "T")
      .replace(/黑桃/g, "♠")
      .replace(/红桃/g, "♥")
      .replace(/方块/g, "♦")
      .replace(/梅花|草花/g, "♣");
    return /^[AKQJT2-9](?:[♠♥♦♣])?$/.test(normalized) ? normalized : null;
  }

  function normalizeInterpretedCards(values, maxCards) {
    if (!Array.isArray(values)) return [];
    return values.map(normalizeInterpretedCard).filter(Boolean).slice(0, maxCards);
  }

  function normalizeInterpretedPosition(value) {
    const normalized = String(value || "").trim().toUpperCase();
    const aliases = {
      D: "BTN",
      DEALER: "BTN",
      按钮: "BTN",
      按钮位: "BTN",
      庄位: "BTN",
      小盲: "SB",
      小盲位: "SB",
      大盲: "BB",
      大盲位: "BB",
    };
    const position = aliases[normalized] || normalized;
    return /^(UTG|MP|LJ|HJ|CO|BTN|SB|BB)$/.test(position) ? position : null;
  }

  function normalizeModelActions(values) {
    if (!Array.isArray(values)) return [];
    const validStreets = new Set(["preflop", "flop", "turn", "river", "showdown"]);
    const validActors = new Set(["hero", "villain", "system"]);
    return values
      .map((item, index) => {
        const street = String(item?.street || "").toLowerCase();
        const actor = String(item?.actor || "").toLowerCase();
        const action = String(item?.action || "").trim();
        const amount = Number(item?.amount);
        if (!validStreets.has(street) || !validActors.has(actor) || !action) return null;
        return {
          id: index + 1,
          street,
          actor,
          label: actor === "hero" ? "Hero" : actor === "villain" ? "对手" : "系统",
          action,
          amount: Number.isFinite(amount) ? amount : null,
          evidence: String(item?.evidence || "").trim().slice(0, 80),
        };
      })
      .filter(Boolean);
  }

  function normalizeModelInterpretation(response = {}) {
    const raw = response?.interpretation;
    if (!raw || typeof raw !== "object") return null;
    const board = raw.board && typeof raw.board === "object" ? raw.board : {};
    const hero = raw.hero && typeof raw.hero === "object" ? raw.hero : {};
    const villain = raw.villain && typeof raw.villain === "object" ? raw.villain : {};
    const confidence = Number(raw.confidence);
    return {
      summary: String(raw.summary || "").trim(),
      confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : null,
      reviewScope: raw.reviewScope === "decision_node" ? "decision_node" : "full_line",
      assumptions: Array.isArray(raw.assumptions) ? raw.assumptions.map((item) => String(item || "").trim()).filter(Boolean).slice(0, 4) : [],
      hero: {
        position: normalizeInterpretedPosition(hero.position),
        cards: normalizeInterpretedCards(hero.cards, 2),
      },
      villain: {
        position: normalizeInterpretedPosition(villain.position),
        cards: normalizeInterpretedCards(villain.cards, 2),
      },
      board: {
        flop: normalizeInterpretedCards(board.flop, 3),
        turn: normalizeInterpretedCard(board.turn),
        river: normalizeInterpretedCard(board.river),
        riverSemantic: String(board.riverSemantic || "").trim().toLowerCase() || null,
      },
      effectiveStack: raw.effectiveStack ?? null,
      actionSummary: String(raw.actionSummary || "").trim(),
      actions: normalizeModelActions(raw.actions),
    };
  }

  function formatInterpretedStack(value) {
    if (value === null || value === undefined || value === "") return null;
    const amount = String(value).match(/\d+(?:\.\d+)?/)?.[0];
    return amount ? `${amount}积分` : null;
  }

  function applyModelInterpretation(hand = {}, response = {}) {
    const interpretation = normalizeModelInterpretation(response);
    const modelQuality = response?.quality && typeof response.quality === "object" ? classifyQuality(response.quality) : null;
    if (!interpretation && !modelQuality) return hand;
    const heroCards = interpretation?.hero.cards.length === 2 ? interpretation.hero.cards : hand.heroCards;
    const lowBoardHint = (hand.semanticAssumptions || []).find((item) => item.type === "low_board" && item.street === "flop" && item.knownRanks?.length);
    const interpretedFlop = interpretation?.board.flop || [];
    // KQ小这类原文只确认部分点数。不能因模型没有三张具体牌而回退到本地默认牌面。
    const semanticFlop = lowBoardHint
      ? lowBoardHint.knownRanks.map((rank) => interpretedFlop.find((card) => String(card || "").toUpperCase()[0] === rank) || rank)
      : interpretedFlop.length === 3
        ? interpretedFlop
        : hand.board;
    const rawBoard = {
      flop: semanticFlop,
      turn: interpretation?.board.turn || hand.turn || "",
      river: interpretation?.board.river || hand.river || "",
    };
    const sanitizedBoard = window.DPStreetSemantics?.sanitizeBoard?.(rawBoard, hand.semanticAssumptions || []) || rawBoard;
    const board = sanitizedBoard.flop;
    const turn = sanitizedBoard.turn || "";
    const river = sanitizedBoard.river || "";
    const villainCards = interpretation?.villain.cards.length === 2 ? interpretation.villain.cards : hand.showdown?.villainCards || [];
    const focusStreet = response.analysis?.focusStreet || hand.focusStreet;
    const completeBoard = [...(board || []), turn, river].filter(Boolean);
    const focusBoard = focusStreet === "flop" ? completeBoard.slice(0, 3) : focusStreet === "turn" ? completeBoard.slice(0, 4) : completeBoard;
    const heroPosition = interpretation?.hero.position || hand.heroPosition;
    const villainPosition = interpretation?.villain.position || hand.villainPosition;
    const schemaHand = hand.schema?.hand;
    const modelActions = interpretation?.actions || [];
    const schemaQuality = modelQuality
      ? {
          ...(hand.schema?.quality || {}),
          ...modelQuality,
          clarificationQuestions: modelQuality.clarificationQuestions || [],
          missingFields: modelQuality.missingFields || [],
          missingFieldCodes: modelQuality.missingFieldCodes || [],
        }
      : hand.schema?.quality;
    const schema = hand.schema
      ? {
          ...hand.schema,
          hand: schemaHand
            ? {
                ...schemaHand,
                hero: {
                  ...(schemaHand.hero || {}),
                  position: heroPosition,
                  cards: heroCards,
                },
                villain: {
                  ...(schemaHand.villain || {}),
                  position: villainPosition,
                  ...(villainCards.length === 2 ? { cards: villainCards } : {}),
                },
                board: {
                  ...(schemaHand.board || {}),
                  flop: board,
                  turn: turn || null,
                  river: river || null,
                },
                actions: modelActions.length ? modelActions : schemaHand.actions,
                analysisInput: {
                  ...(schemaHand.analysisInput || {}),
                  focusStreet,
                  focusBoard,
                  semanticAssumptions: hand.semanticAssumptions || [],
                },
              }
            : schemaHand,
          quality: schemaQuality,
        }
      : hand.schema;
    return {
      ...hand,
      parserMode: "llm-interpreted",
      heroPosition,
      heroCards,
      board,
      turn,
      river,
      riverSemantic: interpretation?.board.riverSemantic || hand.riverSemantic || null,
      semanticAssumptions: hand.semanticAssumptions || [],
      analysisAssumptions: interpretation?.assumptions || hand.analysisAssumptions || [],
      villainPosition,
      stack: formatInterpretedStack(interpretation?.effectiveStack) || hand.stack,
      showdown: villainCards.length === 2 ? { ...(hand.showdown || {}), villainCards, heroCards } : hand.showdown,
      focusStreet,
      // 不完整牌面也应如实呈现，不能为了展示而混入旧默认牌。
      focusBoard: focusBoard.length ? focusBoard : hand.focusBoard,
      modelInterpretation: interpretation || hand.modelInterpretation || null,
      schema,
    };
  }

  function createClarificationDraft(lightweightHand = {}) {
    const quality = lightweightHand.schema?.quality || {};
    return {
      schemaVersion: modelContract,
      quality: classifyQuality({
        confidence: quality.confidence ?? null,
        missingFields: quality.missingFieldCodes || quality.missingFields || [],
        needsUserCorrection: Boolean(quality.needsUserCorrection),
        needsClarification: Boolean(quality.needsClarification),
        clarificationQuestions: quality.clarificationQuestions || [],
        warnings: quality.warnings || [],
      }),
    };
  }

  function validateParseResponse(response) {
    const errors = [];
    if (!response || typeof response !== "object") errors.push("模型返回不是JSON对象");
    if (response?.schemaVersion !== modelContract) errors.push("schemaVersion不匹配");
    if (!response?.quality || typeof response.quality !== "object") errors.push("quality缺失");
    if (response?.quality?.needsClarification && !Array.isArray(response?.quality?.clarificationQuestions)) {
      errors.push("clarificationQuestions必须是数组");
    }
    if (response?.quality && !response.quality.needsClarification && response?.status !== "out_of_scope") {
      const analysis = response.analysis || {};
      ["finalAdvice", "professionalAnalysis", "coreConflict"].forEach((field) => {
        if (typeof analysis[field] !== "string" || analysis[field].trim().length < 8) errors.push(`${field} missing_or_short`);
      });
      ["gtoBaseline", "exploitThought", "practicalAdjustment"].forEach((field) => {
        const value = analysis[field] || {};
        if (typeof value.action !== "string" || typeof value.reason !== "string" || value.reason.trim().length < 8) {
          errors.push(`${field} action_or_reason_missing`);
        }
      });
      if (!Array.isArray(analysis.keyMistakes)) errors.push("keyMistakes must_be_array");
    }
    return {
      ok: errors.length === 0,
      errors,
    };
  }

  function stripJsonFence(content) {
    return String(content || "")
      .replace(/^\uFEFF/, "")
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
  }

  function extractJsonBlock(content) {
    const text = stripJsonFence(content);
    const start = Math.min(
      ...["{", "["].map((token) => {
        const index = text.indexOf(token);
        return index >= 0 ? index : Number.POSITIVE_INFINITY;
      }),
    );
    if (!Number.isFinite(start)) return text;

    const opener = text[start];
    const closer = opener === "{" ? "}" : "]";
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < text.length; index += 1) {
      const char = text[index];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = inString;
        continue;
      }
      if (char === "\"") {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (char === opener) depth += 1;
      if (char === closer) depth -= 1;
      if (depth === 0) return text.slice(start, index + 1).trim();
    }
    return text.slice(start).trim();
  }

  function replaceOutsideStrings(text, replacer) {
    let output = "";
    let inString = false;
    let escaped = false;
    for (const char of String(text || "")) {
      if (escaped) {
        output += char;
        escaped = false;
        continue;
      }
      if (char === "\\") {
        output += char;
        escaped = inString;
        continue;
      }
      if (char === "\"") {
        output += char;
        inString = !inString;
        continue;
      }
      output += inString ? char : replacer(char);
    }
    return output;
  }

  function repairJsonText(content) {
    const extracted = extractJsonBlock(content).replace(/[“”]/g, "\"").replace(/[‘’]/g, "'");
    const normalizedPunctuation = replaceOutsideStrings(extracted, (char) => {
      if (char === "：") return ":";
      if (char === "，") return ",";
      return char;
    });
    const quotedKeys = normalizedPunctuation.replace(
      /([{,]\s*)([A-Za-z_$][\w$-]*)\s*:/g,
      '$1"$2":',
    );
    return quotedKeys
      .replace(/,\s*([}\]])/g, "$1")
      .replace(/"([A-Za-z_$][\w$-]*)"\s+(?=(?:"|\{|\[|-?\d|true|false|null))/g, "\"$1\": ")
      .replace(/(["}\]])\s+(?=(?:"|\{|\[))/g, "$1, ")
      .replace(/\b(true|false|null|-?\d+(?:\.\d+)?)\s+(?=(?:"|\{|\[))/g, "$1, ");
  }

  function parseJsonContent(content) {
    if (content && typeof content === "object") return content;
    if (typeof content !== "string") throw new Error("模型返回内容不是JSON字符串");

    const candidates = [stripJsonFence(content), extractJsonBlock(content), repairJsonText(content)];
    let lastError = null;
    for (const candidate of candidates) {
      if (!candidate) continue;
      try {
        return JSON.parse(candidate);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("模型返回内容不是JSON字符串");
  }

  function createMockResult(lightweightHand, request, messages, fallbackReason = null) {
    const response = createClarificationDraft(lightweightHand);
    const validation = validateParseResponse(response);
    return {
      ok: validation.ok,
      provider: "mock",
      mode: "simulated",
      adapterVersion,
      promptVersion,
      request,
      messages,
      response,
      validation,
      fallbackReason,
    };
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = defaultConfig.timeoutMs) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      return await fetch(url, {
        ...options,
        signal: controller?.signal,
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function invokeRemoteProvider(request, messages, config) {
    const endpoint = config.endpoint || (config.provider === "openai" ? "https://api.openai.com/v1/chat/completions" : "");
    if (!endpoint) throw new Error("未配置模型接口地址");
    if (config.provider === "openai" && !config.model) throw new Error("未配置模型名称");

    const headers = {
      "Content-Type": "application/json",
    };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

    const body =
      config.provider === "openai"
        ? {
            model: config.model,
            messages,
            temperature: 0.2,
            response_format: { type: "json_object" },
          }
        : {
            model: config.model || "",
            messages,
            request,
          };

    const response = await fetchWithTimeout(
      endpoint,
      {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      },
      config.timeoutMs,
    );
    if (!response.ok) throw new Error(`模型接口返回HTTP ${response.status}`);

    const data = await response.json();
    const content =
      config.provider === "openai"
        ? data?.choices?.[0]?.message?.content
        : data?.response || data?.output || data?.content || data;
    const parsed = normalizeResponseQuality(parseJsonContent(content));
    const proxyMeta = config.provider === "openai" ? null : data?.data || null;
    const proxyFallback = proxyMeta?.mode === "mock-fallback" || parsed?.provider === "mock-proxy";
    const validation = validateParseResponse(parsed);
    return {
      ok: validation.ok && !proxyFallback,
      provider: config.provider,
      mode: proxyFallback ? "mock-fallback" : "remote",
      proxyFallback,
      adapterVersion,
      promptVersion,
      request,
      messages,
      response: parsed,
      validation,
      fallbackReason: proxyFallback
        ? proxyMeta?.fallbackReason || "真实模型调用失败，服务器返回了基础分析"
        : validation.ok
          ? null
          : validation.errors.join("；"),
    };
  }

  async function parseWithLLM(rawText, context = {}) {
    const startedAt = nowIso();
    const startedMs = Date.now();
    const traceId = createTraceId();
    const lightweightHand = context.lightweightHand || {};
    const request = createParseRequest(rawText, lightweightHand, context);
    const messages = createPromptMessages(request);
    const config = sanitizeConfig({ ...runtimeConfig, ...(context.llmConfig || {}) });
    let result;

    if (!config.enabled || config.provider === "mock") {
      result = createMockResult(lightweightHand, request, messages);
      saveTrace(
        createTraceEntry({
          traceId,
          startedAt,
          endedAt: nowIso(),
          durationMs: Date.now() - startedMs,
          rawText,
          config,
          request,
          messages,
          result,
        }),
      );
      return {
        ...result,
        traceId,
      };
    }

    try {
      const remoteResult = await invokeRemoteProvider(request, messages, config);
      result = remoteResult.proxyFallback
        ? remoteResult
        : remoteResult.validation.ok
        ? remoteResult
        : createMockResult(lightweightHand, request, messages, remoteResult.fallbackReason || "模型返回结构未通过校验");
    } catch (error) {
      result = createMockResult(lightweightHand, request, messages, error?.message || "模型调用失败");
    }

    saveTrace(
      createTraceEntry({
        traceId,
        startedAt,
        endedAt: nowIso(),
        durationMs: Date.now() - startedMs,
        rawText,
        config,
        request,
        messages,
        result,
      }),
    );
    return {
      ...result,
      traceId,
    };
  }

  function attachDraft(lightweightHand, context = {}) {
    const request = createParseRequest(context.rawText || lightweightHand?.rawText || "", lightweightHand, context);
    const messages = createPromptMessages(request);
    const response = createClarificationDraft(lightweightHand);
    const validation = validateParseResponse(response);
    return {
      ...lightweightHand,
      llmDraft: {
        provider: "mock",
        mode: "simulated",
        adapterVersion,
        promptVersion,
        status: response.quality.needsClarification ? "needs_clarification" : "ready",
        request,
        messages,
        response,
        validation,
      },
    };
  }

  function useLocalMock() {
    return configure({
      provider: "mock",
      enabled: false,
      model: "",
      endpoint: "",
      apiKey: "",
    });
  }

  function useMockProxy(endpoint = localMockProxyEndpoint) {
    return configure({
      provider: "custom",
      enabled: true,
      model: "mock-proxy",
      endpoint,
      apiKey: "",
      timeoutMs: defaultConfig.timeoutMs,
    });
  }

  function status() {
    return {
      ...getConfig(),
      adapterVersion,
      promptVersion,
      modelContract,
      localMockProxyEndpoint,
      trace: traceStatus(),
    };
  }

  function enableTrace(options = {}) {
    const maxEntries = typeof options === "number" ? options : options.maxEntries;
    traceConfig = {
      enabled: true,
      maxEntries: Number(maxEntries) > 0 ? Number(maxEntries) : traceConfig.maxEntries,
    };
    return traceStatus();
  }

  function disableTrace() {
    traceConfig = {
      ...traceConfig,
      enabled: false,
    };
    return traceStatus();
  }

  function traceStatus() {
    return {
      ...traceConfig,
      count: readTraces().length,
      storeKey: traceStoreKey,
    };
  }

  function listTraces(limit = 10) {
    return readTraces()
      .slice(0, Number(limit) > 0 ? Number(limit) : 10)
      .map(traceSummary);
  }

  function getTrace(id) {
    return readTraces().find((entry) => entry.id === id) || null;
  }

  function clearTraces() {
    writeTraces([]);
    return traceStatus();
  }

  async function replayTrace(id, overrides = {}) {
    const entry = getTrace(id);
    if (!entry) throw new Error(`Trace not found: ${id}`);
    const request = entry.request || {};
    return parseWithLLM(overrides.rawText || entry.rawText || request.source?.rawText || "", {
      inputType: overrides.inputType || request.source?.inputType || "text",
      lightweightHand: overrides.lightweightHand || request.lightweightParse || {},
      opponentProfile: overrides.opponentProfile || request.memoryContext?.opponentProfile || null,
      llmConfig: overrides.llmConfig,
    });
  }

  async function testParse(rawText = "我在按钮位拿到A♠K♠，翻牌A♣9♠6♠，对手下注我跟注，河牌我弃牌。") {
    return parseWithLLM(rawText, {
      inputType: "text",
      lightweightHand: {
        rawText,
        gameType: "积分局",
        schema: {
          quality: {
            confidence: 0.5,
            needsUserCorrection: false,
            needsClarification: false,
            clarificationQuestions: [],
            warnings: [],
          },
        },
      },
    });
  }

  window.DPLLMAdapter = {
    adapterVersion,
    promptVersion,
    modelContract,
    systemPrompt: liteSystemPrompt,
    userPromptTemplate: liteUserPromptTemplate,
    configure,
    getConfig,
    createParseRequest,
    createPromptMessages,
    normalizeModelInterpretation,
    applyModelInterpretation,
    validateParseResponse,
    classifyQuality,
    normalizeResponseQuality,
    parseWithLLM,
    attachDraft,
  };

  window.DPDevLLM = {
    useLocalMock,
    useMockProxy,
    status,
    enableTrace,
    disableTrace,
    traceStatus,
    listTraces,
    getTrace,
    clearTraces,
    replayTrace,
    testParse,
  };
})();
