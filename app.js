const navButtons = document.querySelectorAll("[data-view]");
const viewButtons = document.querySelectorAll("[data-view-target]");
const views = document.querySelectorAll(".view");
const inputTabs = document.querySelectorAll(".input-tab");
const entryMethods = document.querySelectorAll(".entry-method");
const libraryFilters = document.querySelectorAll(".library-filters button");
const textEntry = document.querySelector(".text-entry");
const handEditor = document.querySelector("[data-hand-editor]");
const inputState = document.querySelector("[data-input-state]");
const inputStateTitle = document.querySelector("[data-input-state-title]");
const inputStateText = document.querySelector("[data-input-state-text]");
const voiceControls = document.createElement("div");
voiceControls.className = "voice-controls";
voiceControls.hidden = true;
voiceControls.innerHTML = `
  <span aria-live="polite">正在听，请自然描述牌局。</span>
  <button class="ghost-button" type="button" data-stop-voice>结束录音</button>
`;
inputState?.after(voiceControls);
const stopVoiceButton = voiceControls.querySelector("[data-stop-voice]");
let voiceRecognition = null;
let voiceListening = false;
let voiceTranscript = "";
let voiceFailureMessage = "";
const reviewDecisionLabel = document.querySelector(".decision-label");
const reviewDecisionTitle = document.querySelector(".decision-block h4");
const reviewDecisionText = document.querySelector(".decision-block p");
const coreConflict = document.querySelector("[data-core-conflict]");
const professionalAnalysis = document.querySelector("[data-professional-analysis]");
const finalAdvice = document.querySelector("[data-final-advice]");
const keyErrors = document.querySelector("[data-key-errors]");
const gtoAction = document.querySelector("[data-gto-action]");
const gtoReason = document.querySelector("[data-gto-reason]");
const playerQuestion = document.querySelector("[data-player-question]");
const exploitTitle = document.querySelector("[data-exploit-title]");
const exploitAction = document.querySelector("[data-exploit-action]");
const exploitReason = document.querySelector("[data-exploit-reason]");
const reminderTone = document.querySelector("[data-reminder-tone]");
const reportTitle = document.querySelector("[data-report-title]");
const reportSubtitle = document.querySelector("[data-report-subtitle]");
const reportHero = document.querySelector("[data-report-hero]");
const reportBoard = document.querySelector("[data-report-board]");
const reportVillain = document.querySelector("[data-report-villain]");
const reportParser = document.querySelector("[data-report-parser]");
const reportAssumptions = document.querySelector("[data-report-assumptions]");
const reportSpot = document.querySelector("[data-report-spot]");
const reportStrength = document.querySelector("[data-report-strength]");
const reportTexture = document.querySelector("[data-report-texture]");
const reportBetSize = document.querySelector("[data-report-bet-size]");
const reportProfileName = document.querySelector("[data-report-profile-name]");
const reportProfileNote = document.querySelector("[data-report-profile-note]");
const reportProfileTags = document.querySelector("[data-report-profile-tags]");
const reportTags = document.querySelector("[data-report-tags]");
const reportCoach = document.querySelector("[data-report-coach]");
const planChanges = document.querySelector("[data-plan-changes]");
const memoryPoint = document.querySelector("[data-memory-point]");
const routeHeading = document.querySelector("[data-route-heading]");
const libraryCount = document.querySelector("[data-library-count]");
const libraryTotal = document.querySelector("[data-library-total]");
const libraryVillain = document.querySelector("[data-library-villain]");
const libraryTopTag = document.querySelector("[data-library-top-tag]");
const libraryFocus = document.querySelector("[data-library-focus]");
const opponentCount = document.querySelector("[data-opponent-count]");
const opponentFocus = document.querySelector("[data-opponent-focus]");
const opponentProfileCard = document.querySelector("[data-opponent-profile-card]");
const handLibrary = document.querySelector("[data-hand-library]");
const memoryCount = document.querySelector("[data-memory-count]");
const memoryFavoriteCount = document.querySelector("[data-memory-favorite-count]");
const memoryTopTag = document.querySelector("[data-memory-top-tag]");
const memoryFocusText = document.querySelector("[data-memory-focus-text]");
const quotaUsed = document.querySelector("[data-quota-used]");
const quotaBar = document.querySelector("[data-quota-bar]");
const actionRoute = document.querySelector("[data-action-route]");
const newsHeadlines = document.querySelector("[data-news-headlines]");
const newsFeed = document.querySelector("[data-news-feed]");
const newsFilters = document.querySelector("[data-news-filters]");
const newsPublishedCount = document.querySelector("[data-news-published-count]");
const newsResultCount = document.querySelector("[data-news-result-count]");
const newsSectionTitle = document.querySelector("[data-news-section-title]");
const reportFeedbackForm = document.querySelector("[data-report-feedback-form]");
const reportFeedbackButtons = document.querySelectorAll("[data-report-feedback-helpful]");
const reportFeedbackStatus = document.querySelector("[data-report-feedback-status]");
let activeNewsFilter = "德扑新闻";
let activeLibraryFilter = "全部";
let activeReportHand = null;
let selectedFeedbackHelpful = "";
const MemoryStore = window.DPMemoryStore;
const readMemory = (...args) => MemoryStore.readMemory(...args);
const migrateLocalMemory = (...args) => MemoryStore.migrateLocalMemory(...args);
const getOpponentProfile = (...args) => MemoryStore.getOpponentProfile(...args);
const pickReviewTags = (...args) => MemoryStore.pickReviewTags(...args);
const rememberReview = (...args) => MemoryStore.rememberReview(...args);
const topItemsFromCountMap = (...args) => MemoryStore.topItemsFromCountMap(...args);
const buildOpponentNote = (...args) => MemoryStore.buildOpponentNote(...args);
const FeedbackStore = window.DPReportFeedbackStore;
const ReportBuilder = window.DPReportBuilder;
const reviewFlowMode = "beta-model-first";
const attachReport = (...args) => ReportBuilder.attachReport(...args);
const apiOrigin = ["127.0.0.1", "localhost", ""].includes(window.location.hostname)
  ? "http://127.0.0.1:8787"
  : window.location.origin;
const localModelProxyEndpoint = `${apiOrigin}/api/llm/parse-hand`;
const localModelProxyHealthEndpoint = `${apiOrigin}/api/llm/health`;
const localReviewArchiveEndpoint = `${apiOrigin}/api/reviews/archive`;
let localModelProxyState = {
  checkedAt: 0,
  ready: false,
  mode: "unknown",
  provider: "",
  model: "",
  error: "",
};
const demoRecognizedHandText =
  "我在BTN拿到K♠Q♠，有效筹码100积分。前面弃牌，我在按钮位开到2.5积分，小盲弃牌，大盲3bet到9积分，我跟注。翻牌Q♦J♦6♣，大盲下注11积分，我跟注。";

const sampleHands = [
  {
    title: "顶对干燥面小注",
    level: "基础",
    text: "我在CO拿到A♠Q♠，100积分。前面弃牌，我开到2.5积分，按钮位3bet到8积分，我跟注。翻牌Q♥7♦2♣，我过牌，对手下注6积分，我跟注。",
  },
  {
    title: "顶对动态面中注",
    level: "中等",
    text: "我在BTN拿到K♠Q♠，有效筹码100积分。前面弃牌，我在按钮位开到2.5积分，小盲弃牌，大盲3bet到9积分，我跟注。翻牌Q♦J♦6♣，大盲下注11积分，我跟注。",
  },
  {
    title: "A高面对大注",
    level: "中等",
    text: "我在CO拿到A♠K♠，100积分。前面弃牌，我开到2.5积分，按钮位3bet到8积分，我跟注。翻牌Q♥7♦2♣，我过牌，对手下注16积分，我弃牌。",
  },
  {
    title: "中对面对小注",
    level: "基础",
    text: "我在CO拿到J♠T♠，100积分。前面弃牌，我开到2.5积分，按钮位3bet到8积分，我跟注。翻牌Q♥T♦3♣，我过牌，对手下注5积分，我跟注。",
  },
  {
    title: "顶对弱踢脚大注",
    level: "进阶",
    text: "我在BTN拿到Q♣9♣，100积分。前面弃牌，我在按钮位开到2.5积分，大盲3bet到9积分，我跟注。翻牌Q♠8♠4♦，大盲下注15积分，我跟注。",
  },
  {
    title: "动态面无成牌",
    level: "进阶",
    text: "我在CO拿到A♥K♣，100积分。前面弃牌，我开到2.5积分，按钮位3bet到8积分，我跟注。翻牌J♦T♦6♣，我过牌，对手下注12积分，我弃牌。",
  },
];

const parserTestCases = [
  {
    title: "积分单位基础样例",
    input: sampleHands[0].text,
    expected: {
      heroPosition: "CO",
      heroCards: ["A♠", "Q♠"],
      board: ["Q♥", "7♦", "2♣"],
      villainPosition: "BTN",
      stack: "100积分",
      openSize: "2.5积分",
      threeBet: "8积分",
      flopBet: "6积分",
    },
  },
  {
    title: "动态面大盲防守",
    input: sampleHands[1].text,
    expected: {
      heroPosition: "BTN",
      heroCards: ["K♠", "Q♠"],
      board: ["Q♦", "J♦", "6♣"],
      villainPosition: "BB",
      stack: "100积分",
      openSize: "2.5积分",
      threeBet: "9积分",
      flopBet: "11积分",
    },
  },
  {
    title: "旧bb输入兼容",
    input: "我在CO拿到A♠K♠，100bb。前面弃牌，我开到2.5bb，按钮位3bet到8bb，我跟注。翻牌Q♥7♦2♣，对手下注16bb，我弃牌。",
    expected: {
      heroPosition: "CO",
      heroCards: ["A♠", "K♠"],
      board: ["Q♥", "7♦", "2♣"],
      villainPosition: "BTN",
      stack: "100积分",
      openSize: "2.5积分",
      threeBet: "8积分",
      flopBet: "16积分",
    },
  },
  {
    title: "中文花色前置",
    input: "我在BTN拿黑桃K黑桃Q，100积分。按钮开到2.5积分，大盲3bet到9积分我跟。翻牌Q方块J方块6梅花，大盲下注11积分。",
    expected: {
      heroPosition: "BTN",
      heroCards: ["K♠", "Q♠"],
      board: ["Q♦", "J♦", "6♣"],
      villainPosition: "BB",
      stack: "100积分",
      openSize: "2.5积分",
      threeBet: "9积分",
      flopBet: "11积分",
    },
  },
  {
    title: "KQ同花和两方块",
    input: "我在按钮位拿KQ同花，有效筹码100积分。前面弃牌，我开到2.5积分，大盲反加到9积分，我跟注。翻牌QJ6两方块，大盲打了半池。",
    expected: {
      heroPosition: "BTN",
      heroCards: ["K♠", "Q♠"],
      board: ["Q♦", "J♦", "6♠"],
      villainPosition: "BB",
      stack: "100积分",
      openSize: "2.5积分",
      threeBet: "9积分",
      flopBet: "9.3积分",
    },
  },
  {
    title: "三分之一池估算",
    input: "我在CO拿到J♠T♠，100积分，开到2.5积分，按钮位3bet到8积分，我跟。翻牌Q♥T♦3♣，对手打三分之一池。",
    expected: {
      heroPosition: "CO",
      heroCards: ["J♠", "T♠"],
      board: ["Q♥", "T♦", "3♣"],
      villainPosition: "BTN",
      stack: "100积分",
      openSize: "2.5积分",
      threeBet: "8积分",
      flopBet: "6.2积分",
    },
  },
];

const defaultHand = {
  heroPosition: "CO",
  heroCards: ["A♠", "Q♠"],
  stack: "100积分",
  pot: "18.5积分",
  board: ["Q♥", "7♦", "2♣"],
  villainPosition: "BTN",
  villainStyle: "偏激进",
  heroState: {
    level: 3,
    label: "3状态｜尚佳",
    note: "状态尚佳，形象偏正面，打法以标准路线为主。",
  },
  actions: [
    ["UTG", "弃牌"],
    ["HJ", "弃牌"],
    ["CO 我", "加注 2.5积分"],
    ["BTN", "3bet 8积分"],
    ["CO 我", "跟注"],
    ["翻牌", "Q♥ 7♦ 2♣"],
    ["BTN", "下注 6积分"],
    ["CO 我", "跟注"],
  ],
  report: {
    title: "过牌跟注是主线，低频过牌加注。",
    body: "我方在CO跟注3bet后，顶对好踢脚有充足摊牌价值。面对三分之一池下注，保留对手空气牌和较弱Qx更合适。",
    call: 72,
    raise: 18,
    fold: 10,
    gtoBaseline: {
      title: "过牌跟注是主线，低频过牌加注。",
      action: "过牌跟注",
      reason: "顶对好踢脚有摊牌价值，跟注能保留对手空气牌。",
      frequencies: { call: 72, raise: 18, fold: 10 },
    },
    practicalAdjustment: {
      title: "实战偏离：保留抓诈，不主动放大底池",
      action: "过牌跟注",
      reason: "对手偏激进时可以让他继续下注，没必要用加注把空气牌赶走。",
    },
    exploitThought: {
      title: "Exploit思路（针对性打法）",
      action: "针对对手激进倾向保留抓诈",
      reason: "如果对手频繁下注和施压，可以比标准打法多保留一部分跟注；如果对手少诈唬，则反向收紧。",
    },
    practicalReminder: {
      tone: "confidence",
      title: "气势提醒",
      text: "这个位置和范围可以支撑你继续防守。不是硬扛，是把优势留在自己手里。",
      reason: "Hero牌力和对手画像支持继续。",
    },
    route: [
      {
        stage: "当前最佳行动",
        action: "过牌跟注",
        note: "保留对手空气牌，保护我方跟注范围。",
      },
      {
        stage: "转牌计划",
        action: "多数安全转牌继续评估下注尺度",
        note: "A/K或同花完成牌需要降低自动跟注频率。",
      },
      {
        stage: "河牌计划",
        action: "面对极化大注结合对手画像决策",
        note: "激进玩家可保留抓诈，紧凶玩家要尊重大注价值范围。",
      },
    ],
    verdict: {
      reason: "顶对好踢脚有摊牌价值，跟注能保留对手空气牌。",
      risk: "转牌高张或同花完成时，不要自动继续跟注。",
      profile: "面对BTN激进玩家，可以保留更多抓诈组合。",
    },
    tags: ["3bet底池", "翻牌防守", "顶对好踢脚"],
  },
};

function makeButton(label, className) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  return button;
}

const reviewActions = document.createElement("div");
reviewActions.className = "review-actions";
const analyzeButton = makeButton("解析并确认牌局", "primary-button");
const clearButton = makeButton("恢复示例", "ghost-button");
const parseStatus = document.createElement("span");
parseStatus.className = "parse-status";
parseStatus.textContent = "等待输入";
reviewActions.append(analyzeButton, parseStatus);
textEntry?.after(reviewActions);
reviewActions.hidden = true;

const clarificationPanel = document.createElement("div");
clarificationPanel.className = "clarification-panel";
clarificationPanel.hidden = true;
clarificationPanel.innerHTML = `
  <strong>还差一点关键信息</strong>
  <p data-clarification-interpretation hidden></p>
  <p>请在牌局描述里补充下面信息，再生成报告。</p>
  <ul data-clarification-list></ul>
  <button class="ghost-button" type="button" data-clarification-focus>去补充</button>
`;
reviewActions.after(clarificationPanel);
const clarificationList = clarificationPanel.querySelector("[data-clarification-list]");
const clarificationFocusButton = clarificationPanel.querySelector("[data-clarification-focus]");
const clarificationInterpretation = clarificationPanel.querySelector("[data-clarification-interpretation]");

const confirmationPanel = document.createElement("section");
confirmationPanel.className = "hand-confirmation";
confirmationPanel.hidden = true;
confirmationPanel.innerHTML = `
  <div class="hand-confirmation-head">
    <div>
      <span>生成前确认</span>
      <strong>我先这样理解这手牌</strong>
    </div>
    <small data-confirmation-source>正在核对</small>
  </div>
  <div class="hand-confirmation-facts" data-confirmation-facts></div>
  <p class="hand-confirmation-action" data-confirmation-action></p>
  <p class="hand-confirmation-warning" data-confirmation-warning hidden></p>
  <p class="hand-confirmation-note" data-confirmation-note></p>
  <div class="hand-confirmation-actions">
    <button class="primary-button" type="button" data-confirmation-submit>确认并生成复盘</button>
    <button class="ghost-button" type="button" data-confirmation-edit>改一改</button>
  </div>
`;
clarificationPanel.before(confirmationPanel);
const confirmationFacts = confirmationPanel.querySelector("[data-confirmation-facts]");
const confirmationAction = confirmationPanel.querySelector("[data-confirmation-action]");
const confirmationWarning = confirmationPanel.querySelector("[data-confirmation-warning]");
const confirmationNote = confirmationPanel.querySelector("[data-confirmation-note]");
const confirmationSource = confirmationPanel.querySelector("[data-confirmation-source]");
const confirmationSubmitButton = confirmationPanel.querySelector("[data-confirmation-submit]");
const confirmationEditButton = confirmationPanel.querySelector("[data-confirmation-edit]");
let pendingConfirmedHand = null;
let pendingConfirmedRawText = "";

function showView(viewId) {
  views.forEach((view) => {
    view.classList.toggle("active", view.id === viewId);
  });

  navButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.view === viewId);
  });

    if (viewId === "news") {
      renderNewsFeed();
      window.DPNewsStore?.syncFromServer().then(() => renderNewsFeed());
    }
}

navButtons.forEach((button) => {
  button.addEventListener("click", () => showView(button.dataset.view));
});

viewButtons.forEach((button) => {
  button.addEventListener("click", () => showView(button.dataset.viewTarget));
});

document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-view-target]");
  if (!target) return;
  showView(target.dataset.viewTarget);
});

inputTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    inputTabs.forEach((item) => item.classList.remove("active"));
    tab.classList.add("active");
  });
});

function setInputState(title, text, tone = "ready") {
  if (!inputState) return;
  inputState.hidden = false;
  inputState.classList.toggle("recording", tone === "recording");
  if (inputStateTitle) inputStateTitle.textContent = title;
  if (inputStateText) inputStateText.textContent = text;
}

function revealHandInput(mode = "text", fillText = "", options = {}) {
  if (textEntry) textEntry.hidden = false;
  reviewActions.hidden = false;
  hideClarificationPanel();
  if (options.clear) setHandText("");
  if (fillText) setHandText(fillText);
  colorizeHandEditor();

  const statusText = {
    text: "请补充牌局描述",
    voice: "请补充语音转写内容",
  };
  parseStatus.textContent = statusText[mode] || statusText.text;
  parseStatus.classList.remove("ready");
  if (options.focus !== false) handEditor?.focus();
}

function stopVoiceRecognition({ silent = false } = {}) {
  if (!voiceRecognition || !voiceListening) return;
  voiceListening = false;
  voiceRecognition.stop();
  if (!silent) setInputState("正在整理语音", "识别结束后会自动填入牌局描述。");
}

function voiceErrorText(error) {
  const messages = {
    'not-allowed': '未获得麦克风权限。你可以允许权限后重试，或直接改用文字输入。',
    'service-not-allowed': '浏览器当前不允许使用语音识别，请改用文字输入。',
    'no-speech': '没有识别到语音，请靠近麦克风后再试一次。',
    'audio-capture': '没有检测到可用麦克风，请检查设备后重试。',
    network: '语音识别服务暂时不可用，请稍后重试或改用文字输入。',
  };
  return messages[error] || '语音识别没有完成，请改用文字输入或再试一次。';
}

function startVoiceInput() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    setInputState("当前浏览器不支持语音输入", "请使用最新版 Chrome，或直接用文字描述牌局。");
    revealHandInput("voice", "", { clear: true });
    return;
  }

  stopVoiceRecognition({ silent: true });
  voiceTranscript = "";
  voiceFailureMessage = "";
  revealHandInput("voice", "", { clear: true, focus: false });
  reviewActions.hidden = true;
  setInputState("准备语音输入", "浏览器将请求麦克风权限。允许后，请直接描述这手牌。", "recording");

  const recognition = new SpeechRecognition();
  voiceRecognition = recognition;
  recognition.lang = "zh-CN";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    voiceListening = true;
    voiceControls.hidden = false;
    setInputState("正在听", "请自然描述位置、手牌、筹码、公共牌和行动。", "recording");
  };
  recognition.onresult = (event) => {
    let interim = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const text = event.results[index][0]?.transcript?.trim() || "";
      if (event.results[index].isFinal) voiceTranscript += text;
      else interim += text;
    }
    setHandText(`${voiceTranscript}${interim}`.trim());
    setInputState("正在听", interim ? "正在识别中，结束后可以再修改文字。" : "已识别部分内容，请继续描述或结束录音。", "recording");
  };
  recognition.onerror = (event) => {
    voiceFailureMessage = voiceErrorText(event.error);
  };
  recognition.onend = () => {
    if (voiceRecognition !== recognition) return;
    voiceListening = false;
    voiceControls.hidden = true;
    reviewActions.hidden = false;
    if (voiceFailureMessage) {
      setInputState("语音输入未完成", voiceFailureMessage);
      return;
    }
    if (voiceTranscript.trim()) {
      setHandText(voiceTranscript.trim());
      setInputState("语音已转写", "请快速核对文字，再解析并确认牌局。");
      parseStatus.textContent = "请核对语音转写";
      return;
    }
    setInputState("没有识别到内容", "请重试语音输入，或直接用文字描述牌局。");
  };

  try {
    recognition.start();
  } catch {
    setInputState("语音输入未启动", "请稍后重试，或直接用文字描述牌局。");
    reviewActions.hidden = false;
  }
}

entryMethods.forEach((method) => {
  method.addEventListener("click", () => {
    stopVoiceRecognition({ silent: true });
    entryMethods.forEach((item) => item.classList.remove("active"));
    method.classList.add("active");
    const mode = method.dataset.inputMode || "text";
    if (mode === "voice") {
      startVoiceInput();
      return;
    }
    setInputState("文字输入", "请把这手牌用文字描述出来。");
    revealHandInput("text", "", { clear: true });
  });
});

stopVoiceButton?.addEventListener("click", () => stopVoiceRecognition());

libraryFilters.forEach((filter) => {
  filter.addEventListener("click", () => {
    libraryFilters.forEach((item) => item.classList.remove("active"));
    filter.classList.add("active");
    activeLibraryFilter = filter.dataset.filter || filter.textContent.trim();
    renderLibrary();
  });
});

handLibrary?.addEventListener("click", (event) => {
  const card = event.target.closest("[data-review-id]");
  if (!card) return;
  const action = event.target.closest("[data-library-action]")?.dataset.libraryAction || "open";
  if (action === "favorite") {
    toggleLibraryFavorite(card.dataset.reviewId);
    return;
  }
  openLibraryReview(card.dataset.reviewId);
});

function cardSuitClass(card) {
  const suit = card.slice(-1);
  if (suit === "♥") return "heart";
  if (suit === "♦") return "diamond";
  if (suit === "♣") return "club";
  if (suit === "♠") return "spade";
  return "unknown";
}

function cardToken(card) {
  return `<span class="card-token ${cardSuitClass(card)}">${card}</span>`;
}

function renderCards(cards) {
  return cards.map(cardToken).join("");
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function compactText(text, maxLength = 78) {
  const value = String(text || "").trim();
  if (value.length <= maxLength) return value;
  const sentence = value.split(/[。！？]/)[0];
  if (sentence && sentence.length <= maxLength) return `${sentence}。`;
  return `${value.slice(0, maxLength - 1)}…`;
}

function renderInlineCards(text) {
  return escapeHtml(text).replace(/[AKQJT2-9][♠♥♦♣]/g, (card) => cardToken(card));
}

function getHandText() {
  return handEditor?.innerText?.trim() || "";
}

function setHandText(text) {
  if (!handEditor) return;
  handEditor.textContent = text;
  hideConfirmationPanel();
  hideClarificationPanel();
  colorizeHandEditor();
}

function colorizeHandEditor() {
  if (!handEditor) return;
  const text = getHandText();
  handEditor.innerHTML = renderInlineCards(text);
}

const HandParser = window.DPHandParser;
HandParser.configure({ defaultHand });

function hasExplicitSizingInText(rawText = "") {
  const text = String(rawText);
  return /\d+(?:\.\d+)?\s*(?:积分|分|bb|大盲|个盲|盲注)|(?:开到|开池到|加注到|下注|下了|打了|bet|raise|3\s*bet|全下|all\s*in)[^，。,.\n]{0,12}\d+(?:\.\d+)?/i.test(text);
}

function removeUnstatedSizing(hand, rawText) {
  if (hasExplicitSizingInText(rawText)) return hand;

  const replaceAmount = (value) => String(value || "")
    .replace(/\b(?:open|raise|下注|下注|跟注|call|加注到)\s*\d+(?:\.\d+)?\s*(?:积分|分|BB|bb)?/gi, (match) => {
      const action = match.match(/^(?:open|raise|下注|下注|跟注|call|加注到)/i)?.[0] || "行动";
      return `${action}（尺度未注明）`;
    })
    .replace(/\d+(?:\.\d+)?\s*(?:积分|分|BB|bb)/gi, "尺度未注明");

  const confidence = Array.isArray(hand.parseConfidence) ? hand.parseConfidence : [];
  const hasSizingWarning = confidence.some((item) => item?.label === "下注尺度");
  return {
    ...hand,
    stack: "",
    openSize: "",
    threeBet: "",
    fourBet: "",
    flopBet: "",
    turnBet: "",
    riverBet: "",
    focusBet: "",
    focusPot: "",
    pot: "",
    preflopLine: replaceAmount(hand.preflopLine),
    preflopTimeline: replaceAmount(hand.preflopTimeline),
    flopLine: replaceAmount(hand.flopLine),
    flopTimeline: replaceAmount(hand.flopTimeline),
    analysisNode: replaceAmount(hand.analysisNode),
    actions: Array.isArray(hand.actions)
      ? hand.actions.map((action) => Array.isArray(action) ? action.map(replaceAmount) : replaceAmount(action))
      : hand.actions,
    parseConfidence: hasSizingWarning
      ? confidence
      : [...confidence, {
          label: "下注尺度",
          status: "未提供",
          tone: "warn",
          note: "原文未写具体金额，报告将按相对尺度分析",
        }],
  };
}

function parseHandInput(rawText) {
  // Demo defaults may help the parser infer a route, but must never become user facts.
  return removeUnstatedSizing(HandParser.parseHandInput(rawText), rawText);
}

function attachReviewContext(hand, rawText) {
  const semanticAssumptions = window.DPStreetSemantics?.infer?.(rawText) || [];
  const withSemantics = { ...hand, semanticAssumptions };
  const withSchema = window.DPHandSchema?.attachSchema
    ? window.DPHandSchema.attachSchema(withSemantics, { rawText })
    : withSemantics;
  const identity = window.DPReviewVersioning?.identify?.(withSchema) || {};
  return { ...withSchema, ...identity };
}

function hideClarificationPanel() {
  if (clarificationPanel) clarificationPanel.hidden = true;
  parseStatus?.classList.remove("needs-attention");
}

function hideConfirmationPanel() {
  if (confirmationPanel) confirmationPanel.hidden = true;
  pendingConfirmedHand = null;
  pendingConfirmedRawText = "";
}

function confirmationFact(label, value, confidence) {
  const uncertain = confidence?.tone === "warn";
  const displayValue = uncertain ? "未识别" : value || "未识别";
  return `
    <div class="hand-confirmation-fact${uncertain ? " is-uncertain" : ""}">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(displayValue)}</strong>
      ${uncertain ? '<em>待确认</em>' : ""}
    </div>
  `;
}

function getMaterialConfirmationIssues(hand) {
  const materialPattern = /(Hero手牌|heroCards|Hero位置|heroPosition|公共牌|board|关键行动|行动线|actionLine)/i;
  const parseConfidence = Array.isArray(hand?.parseConfidence) ? hand.parseConfidence : [];
  const quality = hand?.schema?.quality || {};
  const fromParser = parseConfidence
    .filter((item) => item?.tone === "warn" && materialPattern.test(String(item.label || "")))
    .map((item) => ({ label: item.label, note: item.note || "未完全确认" }));
  const fromModel = Array.isArray(quality.missingFields)
    ? quality.missingFields
        .filter((item) => materialPattern.test(String(item)))
        .map((item) => ({ label: String(item), note: "模型建议核对" }))
    : [];
  return [...fromParser, ...fromModel].filter(
    (item, index, items) => items.findIndex((candidate) => candidate.label === item.label) === index,
  );
}

function requiresFactConfirmation(hand) {
  return getMaterialConfirmationIssues(hand).length > 0;
}

function showConfirmationPanel(hand, rawText) {
  if (!confirmationPanel || !confirmationFacts) return false;
  const confidenceByLabel = new Map((hand.parseConfidence || []).map((item) => [item.label, item]));
  const heroCards = hand.heroCards?.join(" ") || "未识别";
  const board = hand.focusBoard?.length ? hand.focusBoard.join(" ") : hand.board?.join(" ") || "未识别";
  const uncertainFacts = getMaterialConfirmationIssues(hand);
  const action = uncertainFacts.length ? "请先补充待确认事实" : hand.analysisNode || hand.flopLine || hand.preflopLine || "关键行动待确认";
  const source = hand.modelReportStatus === "fallback" ? "基础识别" : "模型已解析";

  confirmationFacts.innerHTML = [
    confirmationFact("Hero", heroCards, confidenceByLabel.get("Hero手牌")),
    confirmationFact("位置", hand.heroPosition || "未识别", confidenceByLabel.get("Hero位置")),
    confirmationFact("有效筹码", hand.stack || "未识别", confidenceByLabel.get("有效筹码")),
    confirmationFact("公共牌", board, confidenceByLabel.get("公共牌")),
  ].join("");
  confirmationAction.textContent = `关键节点：${action}`;
  confirmationSource.textContent = source;
  if (confirmationWarning) {
    confirmationWarning.textContent = uncertainFacts.length
      ? `这一项会影响复盘结论：${uncertainFacts.map((item) => `${item.label}（${item.note}）`).join("；")}`
      : "";
    confirmationWarning.hidden = !uncertainFacts.length;
  }
    confirmationNote.textContent = uncertainFacts.length
      ? "请先补充红色待确认项，再重新解析；此时不能直接生成报告。"
      : "确认无误后生成复盘。";
  confirmationPanel.classList.toggle("has-uncertainty", Boolean(uncertainFacts.length));
  confirmationPanel.hidden = false;
  pendingConfirmedHand = hand;
  pendingConfirmedRawText = rawText;
    parseStatus.textContent = "请确认关键牌局信息";
  parseStatus.classList.add("ready");
  parseStatus.classList.toggle("needs-attention", Boolean(uncertainFacts.length));
  return true;
}

function getClarificationQuestions(hand) {
  const quality = hand?.schema?.quality || {};
  if (!quality.needsClarification) return [];
  return (quality.clarificationQuestions || []).filter(Boolean).slice(0, 3);
}

function isSizingOnlyClarification(quality = {}) {
  if (!quality.needsClarification) return false;
  const evidence = [
    ...(quality.missingFields || []),
    ...(quality.clarificationQuestions || []),
  ].join(" ");
  return evidence && !/(手牌|hero.?cards|位置|position|公共牌|翻牌|转牌|河牌|行动线|action.?line|行动顺序|矛盾|冲突|谁在.*(?:下注|加注|跟注)|当前面对)/i.test(evidence);
}

function showClarificationPanel(hand) {
  const questions = getClarificationQuestions(hand);
  if (!questions.length || !clarificationPanel || !clarificationList) return false;
  const summary = hand?.modelInterpretation?.summary || "";
  if (clarificationInterpretation) {
    clarificationInterpretation.textContent = summary ? `我先这样理解：${summary}` : "";
    clarificationInterpretation.hidden = !summary;
  }
  clarificationList.innerHTML = questions.map((question) => `<li>${escapeHtml(question)}</li>`).join("");
  clarificationPanel.hidden = false;
  parseStatus.textContent = "需要补充信息";
  parseStatus.classList.remove("ready");
  parseStatus.classList.add("needs-attention");
  handEditor?.focus();
  return true;
}

function buildLLMClarificationHand(hand, result = {}) {
  const responseQuality = result.response?.quality || {};
  const interpretedHand = window.DPLLMAdapter?.applyModelInterpretation
    ? window.DPLLMAdapter.applyModelInterpretation(hand, result.response)
    : hand;
  const baseQuality = interpretedHand.schema?.quality || {};
  const clarificationQuestions = (responseQuality.clarificationQuestions || baseQuality.clarificationQuestions || [])
    .filter(Boolean)
    .slice(0, 3);
  return {
    ...interpretedHand,
    modelReportStatus: "needs_clarification",
    modelReportFallbackReason: "模型判断核心牌局信息不足，需要用户补充后再生成报告",
    llmDraft: {
      ...(hand.llmDraft || {}),
      ...result,
      status: "needs_clarification",
    },
    schema: {
      ...(hand.schema || {}),
      quality: {
        ...baseQuality,
        ...responseQuality,
        needsClarification: true,
        needsUserCorrection: true,
        clarificationQuestions,
        missingFields: responseQuality.missingFields || baseQuality.missingFields || [],
      },
    },
  };
}

async function fetchWithUiTimeout(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function detectLocalModelProxy({ force = false } = {}) {
  const now = Date.now();
  if (!force && now - localModelProxyState.checkedAt < 5000) return localModelProxyState;

  try {
    const response = await fetchWithUiTimeout(localModelProxyHealthEndpoint);
    if (!response.ok) throw new Error(`health ${response.status}`);
    const payload = await response.json();
    const data = payload.data || {};
    const config = data.config || {};
    const ready = data.status === "ok" && data.mode === "real";
    localModelProxyState = {
      checkedAt: now,
      ready,
      mode: data.mode || "unknown",
      provider: data.provider || "",
      model: config.model || "",
      error: ready ? "" : "复盘模型服务已连接，但暂未开启分析模式",
    };

    if (ready && window.DPLLMAdapter?.configure) {
      window.DPLLMAdapter.configure({
        provider: "custom",
        enabled: true,
        endpoint: localModelProxyEndpoint,
        model: config.model || "deepseek",
        timeoutMs: Math.max(Number(config.timeoutMs) || 15000, 95000),
      });
    }
  } catch (error) {
    localModelProxyState = {
      checkedAt: now,
      ready: false,
      mode: "offline",
      provider: "",
      model: "",
      error: error?.name === "AbortError" ? "复盘模型服务连接超时" : "复盘模型服务暂未启动",
    };
  }

  return localModelProxyState;
}

async function archiveReviewToBackend(hand, rawText) {
  try {
    const response = await fetch(localReviewArchiveEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceType: "text",
        rawText,
        hand,
        clientContext: {
          app: "web-demo",
          version: "beta-model-first-v1",
          archivedFrom: "review-flow",
          reviewFlowMode,
          modelFirst: true,
        },
      }),
    });
    if (!response.ok) throw new Error(`archive ${response.status}`);
    return true;
  } catch (error) {
    console.warn("Review archive skipped.", error);
    return false;
  }
}

function updateModelProxyStatus(state = localModelProxyState) {
  if (!parseStatus) return;
  if (state.ready) {
    parseStatus.textContent = "自研复盘模型已就绪";
    parseStatus.classList.add("ready");
    parseStatus.classList.remove("needs-attention");
    return;
  }
  if (state.mode === "offline") {
    parseStatus.textContent = "复盘模型暂未连接";
    parseStatus.classList.remove("ready");
    parseStatus.classList.add("needs-attention");
  }
}

function isComplexHandText(text) {
  return HandParser.isComplexHandText(text);
}

function runParserTests() {
  return HandParser.runParserTests(parserTestCases);
}

window.RiverNoteDevTests = {
  runParserTests,
  parserTestCases,
  parseHandInput,
  isComplexHandText,
};

function renderReport(hand) {
  activeReportHand = hand;
  document.querySelectorAll("#review details[open]").forEach((details) => {
    details.open = false;
  });
  const profile = getOpponentProfile(hand);
  const report = hand.report || defaultHand.report;
  const focusStreetLabel = hand.focusStreet === "turn" ? "转牌" : hand.focusStreet === "river" ? "河牌" : "翻牌";
  const focusBoard = hand.focusBoard?.length ? hand.focusBoard : hand.board;
  const potLabel = hand.fourBet ? "4bet底池" : hand.threeBet ? "3bet底池" : "单加注底池";
  const firstRoute = report.route?.[0];
  const reportCoreConflict =
    report.coreConflict || `${report.meta?.strength || "当前牌力"} vs ${report.meta?.texture || "当前牌面"}的${focusStreetLabel}压力`;
  const reportFinalAdvice =
    report.finalAdvice || `${report.practicalAdjustment?.action || firstRoute?.action || report.gtoBaseline?.action || "按计划执行"}。${report.memoryPoint || ""}`;
  const reportProfessionalAnalysis =
    report.professionalAnalysis || report.verdict?.reason || report.gtoBaseline?.reason || report.body || "先看牌局事实，再看下注线和对手画像。";
  const reportKeyErrors = (report.keyMistakes?.length ? report.keyMistakes : report.risks?.map((item) => item.title) || [])
    .filter(Boolean)
    .slice(0, 3);
  if (reportTitle) reportTitle.textContent = `${hand.heroPosition} vs ${hand.villainPosition} ${potLabel}，${report.meta?.strength || "翻牌决策"}`;
  if (reportSubtitle) reportSubtitle.textContent = reportCoreConflict;
  if (reportHero) reportHero.innerHTML = `${hand.heroPosition} ${renderCards(hand.heroCards)}`;
  if (reportBoard) reportBoard.innerHTML = renderCards(focusBoard);
  if (reportVillain) reportVillain.textContent = `${hand.villainPosition} ${profile.name}`;
  if (reportParser) {
    reportParser.textContent =
      hand.stableReportReused
        ? "稳定报告"
        : hand.modelReportStatus === "applied" || hand.report?.modelReportApplied
        ? "自研模型"
        : hand.parserMode === "simulated-llm"
          ? "白话完整解析"
          : "轻量兜底";
  }
  if (reportAssumptions) {
    const semanticNotes = window.DPStreetSemantics?.describe?.(hand.semanticAssumptions || []) || [];
    const modelNotes = (hand.analysisAssumptions || report.analysisAssumptions || []).filter(Boolean);
    const notes = [...new Set([...semanticNotes, ...modelNotes])].slice(0, 2);
    reportAssumptions.textContent = notes.length ? `本次分析假设：${notes.join("；")}。` : "";
    reportAssumptions.hidden = notes.length === 0;
  }
  if (reportSpot) reportSpot.textContent = report.spotLabel || `${hand.heroPosition} vs ${hand.villainPosition} 3bet底池`;
  if (reportStrength) reportStrength.textContent = report.meta?.strength || "待判断";
  if (reportTexture) reportTexture.textContent = report.meta?.texture || "待判断";
  if (reportBetSize) reportBetSize.textContent = report.meta?.betSize || "待判断";
  if (reportProfileName) reportProfileName.textContent = profile.name;
  if (reportProfileNote) reportProfileNote.textContent = profile.note;
  if (reportProfileTags) {
    reportProfileTags.innerHTML = profile.tags.map((tag) => `<span>${tag}</span>`).join("");
  }
  if (reviewDecisionLabel) reviewDecisionLabel.textContent = "核心矛盾";
  if (coreConflict || reviewDecisionTitle) (coreConflict || reviewDecisionTitle).textContent = reportCoreConflict;
  if (professionalAnalysis || reviewDecisionText) {
    (professionalAnalysis || reviewDecisionText).textContent = reportProfessionalAnalysis;
  }
  if (finalAdvice) finalAdvice.textContent = reportFinalAdvice;
  if (keyErrors) {
    keyErrors.innerHTML = (reportKeyErrors.length ? reportKeyErrors : ["这手牌没有明显结构性错误，重点是按计划执行。"])
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join("");
  }
  if (gtoAction) gtoAction.textContent = report.gtoBaseline?.action || firstRoute?.action || "按GTO基准执行";
  if (gtoReason) gtoReason.textContent = report.gtoBaseline?.reason || "用标准范围守住最低防守频率，再根据牌面和对手画像调整。";
  if (playerQuestion) playerQuestion.textContent = hand.rawText || "这手牌暂无原始文字提问。";
  if (exploitTitle) exploitTitle.textContent = "Exploit思路（针对性打法）";
  if (exploitAction) exploitAction.textContent = report.exploitThought?.action || "先观察对手是否有明显漏洞";
  if (exploitReason) exploitReason.textContent = report.exploitThought?.reason || "没有稳定画像时先按GTO基准执行；发现对手过度诈唬或过度保守后，再做针对性调整。";
  if (reportCoach) {
    const reminder = report.practicalReminder || {
      tone: "discipline",
      title: "纪律提醒",
      text: report.coachTakeaway || "先判断当前牌力是否有摊牌价值，再决定是防守范围还是及时止损。",
    };
    reportCoach.dataset.tone = reminder.tone || "discipline";
    reportCoach.innerHTML = `
      <span>${escapeHtml(reminder.title || "纪律提醒")}</span>
      <strong>${escapeHtml(reminder.text || "")}</strong>
    `;
  }
  if (reminderTone) reminderTone.textContent = report.practicalReminder?.title || "纪律提醒";
  if (reportTags) {
    const visibleTags = pickReviewTags(hand);
    reportTags.innerHTML = (visibleTags.length ? visibleTags : report.tags || defaultHand.report.tags || [])
      .slice(0, 3)
      .map((tag) => `<span>${escapeHtml(tag)}</span>`)
      .join("");
  }
  if (actionRoute) {
    const routeItems = (report.route || defaultHand.report.route || []).slice(0, 3);
    actionRoute.hidden = routeItems.length === 0;
    if (routeHeading) routeHeading.hidden = routeItems.length === 0;
    actionRoute.innerHTML = routeItems
      .map(
        (item, index) => `
          <article>
            <i>${index + 1}</i>
            <div>
              <span>${escapeHtml(item.stage)}</span>
              <strong>${escapeHtml(item.action)}</strong>
              <small>${escapeHtml(item.note)}</small>
            </div>
          </article>
        `,
      )
      .join("");
  }
  if (planChanges) {
    const adjustments = (report.adjustments || []).map((item) => ({
      condition: item.condition,
      advice: item.advice,
      tone: "adjustment",
    }));
    const distinctRisks = (report.risks || [])
      .filter((risk) => !reportKeyErrors.some((error) => error.includes(risk.title) || risk.title.includes(error)))
      .map((risk) => ({ condition: risk.title, advice: risk.text, tone: "risk" }));
    const changeItems = [...adjustments, ...distinctRisks].filter((item) => item.condition && item.advice).slice(0, 4);
    const visibleChanges = changeItems.length
      ? changeItems
      : [
          { condition: "如果对手明显偏激进", advice: "保留更多抓诈组合，但不要主动放大底池。", tone: "adjustment" },
          { condition: "如果对手的大注明显偏价值", advice: "降低边缘牌的继续频率。", tone: "risk" },
        ];
    planChanges.innerHTML = visibleChanges
      .map(
        (item) => `
          <article data-tone="${item.tone}">
            <span>${escapeHtml(item.condition)}</span>
            <strong>${escapeHtml(item.advice)}</strong>
          </article>
        `,
      )
      .join("");
  }
  if (memoryPoint) memoryPoint.textContent = report.memoryPoint || "把这手牌归类到同类局面，下次先判断牌力、牌面和下注尺度。";
  renderReportFeedback(hand);
}

function createFeedbackReportKey(hand) {
  const source = [hand.rawText, hand.heroPosition, ...(hand.heroCards || []), hand.villainPosition, ...(hand.board || [])].join("|");
  let hash = 0;
  for (let index = 0; index < source.length; index += 1) hash = (hash * 31 + source.charCodeAt(index)) | 0;
  return `report-${Math.abs(hash)}`;
}

function feedbackContextForHand(hand) {
  return {
    title: `${hand.heroPosition || "Hero"} vs ${hand.villainPosition || "对手"}`,
    tags: pickReviewTags(hand).slice(0, 3),
    focusStreet: hand.focusStreet || "flop",
    modelStatus: hand.modelReportStatus || "fallback",
  };
}

function renderReportFeedback(hand) {
  if (!reportFeedbackForm || !FeedbackStore) return;
  const existing = FeedbackStore.findByReportKey(createFeedbackReportKey(hand));
  selectedFeedbackHelpful = existing?.helpful || "";
  reportFeedbackButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.reportFeedbackHelpful === selectedFeedbackHelpful);
    button.setAttribute("aria-pressed", String(button.dataset.reportFeedbackHelpful === selectedFeedbackHelpful));
  });
  reportFeedbackForm.elements.issue.value = existing?.issue || "";
  reportFeedbackForm.elements.note.value = existing?.note || "";
  reportFeedbackStatus.textContent = existing ? "这份报告的反馈已保存，可以随时修改。" : "";
}

reportFeedbackButtons.forEach((button) => {
  button.addEventListener("click", () => {
    selectedFeedbackHelpful = button.dataset.reportFeedbackHelpful || "";
    reportFeedbackButtons.forEach((item) => {
      const active = item === button;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    if (reportFeedbackStatus) reportFeedbackStatus.textContent = "";
  });
});

reportFeedbackForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!activeReportHand || !FeedbackStore) return;
  if (!selectedFeedbackHelpful) {
    reportFeedbackStatus.textContent = "请先选择这份复盘是否有帮助。";
    return;
  }
  const data = new FormData(reportFeedbackForm);
  FeedbackStore.saveFeedback({
    reportKey: createFeedbackReportKey(activeReportHand),
    helpful: selectedFeedbackHelpful,
    issue: data.get("issue"),
    note: data.get("note"),
    context: feedbackContextForHand(activeReportHand),
  });
  reportFeedbackStatus.textContent = "反馈已保存在本机，感谢你帮我们把报告做得更准。";
});

function renderMemory() {
  const memory = readMemory();
  const reviews = memory.reviews || [];
  const favoriteCount = reviews.filter((review) => review.favorite).length;
  const tagCounts = reviews.reduce((counts, review) => {
    (review.tags || []).forEach((tag) => {
      counts[tag] = (counts[tag] || 0) + 1;
    });
    return counts;
  }, {});
  const topTag = Object.entries(tagCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "暂无";
  if (memoryCount) memoryCount.textContent = String(reviews.length);
  if (memoryFavoriteCount) memoryFavoriteCount.textContent = String(favoriteCount);
  if (memoryTopTag) memoryTopTag.textContent = topTag;
  if (memoryFocusText) {
    memoryFocusText.textContent =
      reviews.length === 0
        ? "完成一次复盘后，这里会生成你的近期重点。"
        : topTag === "暂无"
          ? "继续积累复盘记录，系统会帮你找出高频局面。"
          : `你最近复盘最多的是${topTag}类局面，建议优先回看同类牌局。`;
  }
  const percent = Math.min(100, reviews.length);
  if (quotaUsed) quotaUsed.textContent = String(reviews.length);
  if (quotaBar) quotaBar.style.width = `${percent}%`;
}

function renderOpponentProfileSummary(profile) {
  if (!opponentProfileCard) return;
  if (!profile) {
    opponentProfileCard.innerHTML = `
      <div class="opponent-profile-head">
        <span>对</span>
        <div>
          <small>重点对手画像</small>
          <strong>等待积累</strong>
        </div>
      </div>
      <p>生成复盘后，这里会显示对手的长期倾向。</p>
    `;
    return;
  }

  const tags = topItemsFromCountMap(profile.tagCounts, 3);
  const position = topItemsFromCountMap(profile.positionCounts, 1)[0] || profile.position || "未知";
  const stats = profile.stats || {};
  opponentProfileCard.innerHTML = `
    <div class="opponent-profile-head">
      <span>${escapeHtml((profile.name || "对").slice(0, 1))}</span>
      <div>
        <small>重点对手画像</small>
        <strong>${escapeHtml(profile.name || "未知对手")}</strong>
      </div>
    </div>
    <div class="opponent-profile-metrics">
      <div><span>复盘</span><strong>${profile.hands || 0}手</strong></div>
      <div><span>常见位置</span><strong>${escapeHtml(position)}</strong></div>
      <div><span>3bet</span><strong>${stats.threeBetCount || 0}</strong></div>
      <div><span>大底池</span><strong>${stats.bigPotCount || 0}</strong></div>
    </div>
    <p>${escapeHtml(profile.note || buildOpponentNote(profile))}</p>
    <div class="opponent-profile-tags">
      ${(tags.length ? tags : ["继续观察"]).map((tag) => `<em>${escapeHtml(tag)}</em>`).join("")}
    </div>
  `;
}

function renderLibrary() {
  const memory = readMemory();
  const reviews = memory.reviews || [];
  const opponents = Object.values(memory.opponents || {});
  const primaryOpponent = opponents.sort((a, b) => (b.hands || 0) - (a.hands || 0))[0];
  const tagCounts = reviews.reduce((counts, review) => {
    (review.tags || []).forEach((tag) => {
      counts[tag] = (counts[tag] || 0) + 1;
    });
    return counts;
  }, {});
  const topTag = Object.entries(tagCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "暂无";
  const filteredReviews =
    activeLibraryFilter === "全部"
      ? reviews
      : reviews.filter((review) =>
          activeLibraryFilter === "已收藏"
            ? review.favorite
            : (review.tags || []).some((tag) => tag === activeLibraryFilter || tag.includes(activeLibraryFilter)),
        );

  if (libraryCount) libraryCount.textContent = `${reviews.length} 手牌`;
  if (libraryTotal) libraryTotal.textContent = String(reviews.length);
  if (libraryVillain) libraryVillain.textContent = reviews[0]?.villain || primaryOpponent?.name || "暂无";
  if (libraryTopTag) libraryTopTag.textContent = topTag;
  if (libraryFocus) libraryFocus.textContent = topTag === "暂无" ? "等待生成" : `继续复盘${topTag}`;
  if (opponentCount) opponentCount.textContent = String(opponents.length);
  if (opponentFocus) {
    const topTags = topItemsFromCountMap(primaryOpponent?.tagCounts, 2);
    opponentFocus.textContent = primaryOpponent ? `${primaryOpponent.name}｜${topTags.join("、") || primaryOpponent.style || "继续观察"}` : "等待积累";
  }
  renderOpponentProfileSummary(primaryOpponent);
  if (!handLibrary) return;

  handLibrary.innerHTML = filteredReviews.length
    ? filteredReviews
        .map(
          (review) => `
            <article class="library-review-card" data-review-id="${review.id}">
              <div class="library-card-main">
                <div class="library-card-head">
                  <strong>${escapeHtml(review.title)}</strong>
                  <small>${review.createdAt || "今天"} · ${review.source || "复盘"}</small>
                </div>
                <div class="library-card-board">
                  <span>手牌 ${renderCards(review.heroCards || review.hand?.heroCards || [])}</span>
                  <span>公共牌 ${renderCards(review.board || review.hand?.board || [])}</span>
                </div>
                <div class="library-card-action">
                  <span>最佳行动</span>
                  <strong>${escapeHtml(review.bestAction || review.hand?.report?.route?.[0]?.action || "查看报告")}</strong>
                </div>
                <p>${escapeHtml(review.memory || review.hand?.report?.memoryPoint || review.detail || "这手牌已保存到牌库。")}</p>
                <div class="library-tags">${(review.tags || ["3bet底池", "翻牌防守"]).slice(0, 3).map((tag) => `<em>${escapeHtml(tag)}</em>`).join("")}</div>
              </div>
              <div class="library-card-actions">
                <button class="ghost-button" type="button" data-library-action="favorite">${review.favorite ? "已收藏" : "收藏"}</button>
                <button class="secondary-button" type="button" data-library-action="open">查看报告</button>
              </div>
            </article>
          `,
        )
        .join("")
    : `
      <article>
        <div>
          <strong>${reviews.length ? "当前筛选暂无牌局" : "暂无牌局"}</strong>
          <span>${reviews.length ? "换一个标签看看，或者继续复盘更多手牌。" : "从复盘模块生成报告后，牌局会自动归档到这里。"}</span>
        </div>
      </article>
    `;
}

function openLibraryReview(reviewId) {
  const memory = readMemory();
  const review = (memory.reviews || []).find((item) => String(item.id) === String(reviewId));
  if (!review) return;
  const hand = review.hand;
  if (hand) {
    renderReport(hand);
    localStorage.setItem("river-note-last-hand", JSON.stringify(hand));
  }
  showView("review");
}

function toggleLibraryFavorite(reviewId) {
  MemoryStore.toggleFavorite(reviewId);
  renderLibrary();
}

function formatNewsDate(value) {
  if (!value) return "待定";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric" }).format(date);
}

function safeNewsUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function renderNewsSource(item, label = "查看来源") {
  const sourceUrl = safeNewsUrl(item.sourceUrl);
  return sourceUrl
    ? `<a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
    : "";
}

function renderNewsImage(item, className) {
  const imageUrl = safeNewsUrl(item.imageUrl);
  return imageUrl
    ? `<figure class="${className}"><img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(item.title)}" loading="lazy" referrerpolicy="no-referrer" /></figure>`
    : "";
}

function bindNewsImageFallbacks() {
  document.querySelectorAll("[data-news-headlines] img, [data-news-feed] img").forEach((image) => {
    image.addEventListener("error", () => image.closest("figure")?.remove(), { once: true });
  });
}

function renderNewsFeed() {
  if (!window.DPNewsStore) return;
  const published = window.DPNewsStore.getPublished().filter((item) => item.category !== "德扑视频");
  const filtered = published.filter((item) => {
    if (activeNewsFilter === "赛事预告") {
      return item.category === "赛事预告" || item.category === "赛事介绍";
    }
    return item.category === activeNewsFilter;
  });
  const featured = filtered[0] || null;
  const feedItems = featured ? filtered.slice(1) : [];
  const newsFeedSection = newsFeed?.closest(".news-feed-section");

  if (newsPublishedCount) newsPublishedCount.textContent = String(published.length);
  if (newsResultCount) newsResultCount.textContent = `${filtered.length} 条`;
  if (newsSectionTitle) newsSectionTitle.textContent = activeNewsFilter;
  if (newsFeedSection) newsFeedSection.hidden = Boolean(featured && feedItems.length === 0);

  newsFilters?.querySelectorAll("[data-news-filter]").forEach((button) => {
    const active = button.dataset.newsFilter === activeNewsFilter;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  if (newsHeadlines) {
    newsHeadlines.innerHTML = featured
      ? `
        <article class="news-feature-card" data-category="${escapeHtml(featured.category)}">
          <div class="news-feature-copy">
            <div class="news-item-meta">
              <span>${escapeHtml(featured.category)}</span>
              <time datetime="${escapeHtml(featured.publishedAt || "")}">${escapeHtml(formatNewsDate(featured.publishedAt))}</time>
            </div>
            <h3>${escapeHtml(featured.title)}</h3>
            <p>${escapeHtml(featured.summary)}</p>
            <footer>
              <small>来源：${escapeHtml(featured.source || "公开信息整理")}</small>
              ${renderNewsSource(featured)}
            </footer>
          </div>
          ${renderNewsImage(featured, "news-feature-media") || `<div class="news-feature-mark" aria-hidden="true"><span>${escapeHtml(featured.category.slice(0, 2))}</span></div>`}
        </article>
      `
      : `
        <div class="news-empty">
          <strong>这个栏目还没有内容</strong>
          <span>发布后会自动出现在这里。</span>
        </div>
      `;
  }

  if (newsFeed) {
    newsFeed.innerHTML = feedItems.length
      ? feedItems
          .map(
            (item) => `
              <article class="news-feed-item" data-category="${escapeHtml(item.category)}">
                ${renderNewsImage(item, "news-feed-media")}
                <div class="news-item-meta">
                  <span>${escapeHtml(item.category)}</span>
                  <time datetime="${escapeHtml(item.publishedAt || "")}">${escapeHtml(formatNewsDate(item.publishedAt))}</time>
                </div>
                <h4>${escapeHtml(item.title)}</h4>
                <p>${escapeHtml(item.summary)}</p>
                <footer>
                  <small>${escapeHtml(item.source || "公开信息整理")}</small>
                  ${renderNewsSource(item)}
                </footer>
              </article>
            `,
          )
          .join("")
      : `
        <div class="news-feed-empty">
          <span>${filtered.length ? "当前栏目暂无更多内容" : "等待内容发布"}</span>
        </div>
      `;
  }
  bindNewsImageFallbacks();
}

newsFilters?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-news-filter]");
  if (!button) return;
  activeNewsFilter = button.dataset.newsFilter || "全部";
  renderNewsFeed();
});

window.addEventListener("storage", (event) => {
  if (event.key === "dp-companion-news-v2") renderNewsFeed();
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) renderNewsFeed();
});

function generateReportFromHand(hand, rawText = getHandText(), { archive = true } = {}) {
  hideConfirmationPanel();
  hideClarificationPanel();
  rememberReview(hand);
  renderReport(hand);
  renderMemory();
  renderLibrary();
  const modelApplied = hand.modelReportStatus === "applied" || hand.report?.modelReportApplied;
  parseStatus.textContent = modelApplied ? "自研复盘模型已生成报告" : "复盘模型暂未接管，已用基础分析";
  parseStatus.classList.toggle("ready", modelApplied);
  parseStatus.classList.toggle("needs-attention", !modelApplied);
  localStorage.setItem("river-note-last-hand", JSON.stringify(hand));
  window.DPReviewVersioning?.save?.(hand);
  if (archive) archiveReviewToBackend(hand, rawText);
  showView("review");
}

async function enrichHandWithLLM(hand, rawText, knownProxyState = null) {
  const adapter = window.DPLLMAdapter;
  if (!adapter?.parseWithLLM) return hand;
  const proxyState = knownProxyState || (await detectLocalModelProxy({ force: true }));
  if (!proxyState.ready) {
    updateModelProxyStatus(proxyState);
    return {
      ...hand,
      modelReportStatus: "fallback",
      modelReportFallbackReason: proxyState.error || "复盘模型暂未连接",
    };
  }

  const result = await adapter.parseWithLLM(rawText, {
    inputType: "text",
    lightweightHand: hand,
    opponentProfile: hand.opponentProfileSnapshot || null,
    reviewFlowMode,
    modelFirst: true,
  });
  if (isSizingOnlyClarification(result?.response?.quality)) {
    result.response.quality = {
      ...result.response.quality,
      needsClarification: false,
      needsUserCorrection: false,
      clarificationQuestions: [],
      warnings: [
        ...(result.response.quality.warnings || []),
        "未提供精确筹码或下注尺度，已按相对尺度作条件化分析。",
      ],
    };
  }
  const interpretedHand = !result?.fallbackReason && adapter.applyModelInterpretation
    ? adapter.applyModelInterpretation(hand, result.response)
    : hand;
  const withDraft = {
    ...interpretedHand,
    llmDraft: {
      ...(hand.llmDraft || {}),
      ...result,
      status: result?.fallbackReason
        ? "fallback"
        : result?.response?.quality?.needsClarification
          ? "needs_clarification"
          : "ready",
    },
  };
  const factAudit = window.DPFactAudit?.auditHandFacts?.({ rawText, hand: withDraft });
  if (factAudit && !factAudit.ok) {
    const response = {
      ...(result.response || {}),
      quality: {
        ...(result.response?.quality || {}),
        needsClarification: true,
        needsUserCorrection: true,
        warnings: [...(result.response?.quality?.warnings || []), ...factAudit.issues.map((item) => item.title)],
        clarificationQuestions: factAudit.questions,
      },
    };
    return buildLLMClarificationHand(withDraft, { ...result, response, factAudit });
  }
  const modelClarificationQuestions = (result?.response?.quality?.clarificationQuestions || [])
    .map((question) => String(question || "").trim())
    .filter(Boolean);
  if (result?.response?.quality?.needsClarification && modelClarificationQuestions.length) {
    return buildLLMClarificationHand(withDraft, result);
  }
  const reportHand = window.DPReportBuilder?.applyModelReport ? window.DPReportBuilder.applyModelReport(withDraft, result) : withDraft;
  const identity = window.DPReviewVersioning?.identify?.(reportHand) || {};
  return { ...reportHand, ...identity, factAudit: factAudit || { ok: true, issues: [], questions: [] } };
}

async function analyzeCurrentHand() {
  colorizeHandEditor();
  const rawText = getHandText();
  const hand = attachReviewContext(parseHandInput(rawText), rawText);
  if (!rawText.trim()) {
    showClarificationPanel(hand);
    return;
  }
  hideConfirmationPanel();
  hideClarificationPanel();
  analyzeButton.disabled = true;
  parseStatus.textContent = "正在连接自研复盘模型";
  parseStatus.classList.remove("ready");
  parseStatus.classList.remove("needs-attention");
  try {
    const stableHand = window.DPReviewVersioning?.find?.(hand);
    if (stableHand) {
      parseStatus.textContent = "已复用同一事实与版本下的已校验报告";
      parseStatus.classList.add("ready");
      parseStatus.classList.remove("needs-attention");
      generateReportFromHand(stableHand, rawText, { archive: false });
      return;
    }
    const proxyState = await detectLocalModelProxy({ force: true });
    parseStatus.textContent = proxyState.ready ? "自研复盘模型正在分析牌局" : "复盘模型暂未连接，准备基础分析";
    const enrichedHand = await enrichHandWithLLM(hand, rawText, proxyState);
    if (enrichedHand.modelReportStatus === "needs_clarification" || enrichedHand.schema?.quality?.needsClarification) {
      showClarificationPanel(enrichedHand);
      return;
    }
    if (requiresFactConfirmation(enrichedHand)) {
      showConfirmationPanel(enrichedHand, rawText);
    } else {
      generateReportFromHand(enrichedHand, rawText);
    }
  } catch (error) {
    console.warn("LLM enrichment failed, using lightweight report.", error);
    const fallbackHand = {
      ...hand,
      modelReportStatus: "fallback",
      modelReportFallbackReason: "模型暂未接管，当前展示基础识别结果。",
    };
    if (requiresFactConfirmation(fallbackHand)) {
      showConfirmationPanel(fallbackHand, rawText);
    } else {
      generateReportFromHand(fallbackHand, rawText);
    }
  } finally {
    analyzeButton.disabled = false;
  }
}

analyzeButton.addEventListener("click", analyzeCurrentHand);

handEditor?.addEventListener("blur", colorizeHandEditor);
handEditor?.addEventListener("input", () => {
  hideConfirmationPanel();
  hideClarificationPanel();
});
clarificationFocusButton?.addEventListener("click", () => handEditor?.focus());
confirmationEditButton?.addEventListener("click", () => {
  hideConfirmationPanel();
  parseStatus.textContent = "请修改后重新解析";
  parseStatus.classList.remove("ready", "needs-attention");
  handEditor?.focus();
});
confirmationSubmitButton?.addEventListener("click", () => {
  if (!pendingConfirmedHand) return;
  if (getMaterialConfirmationIssues(pendingConfirmedHand).length) {
    parseStatus.textContent = "请先补充待确认事实，再重新解析";
    parseStatus.classList.add("needs-attention");
    handEditor?.focus();
    return;
  }
  generateReportFromHand(pendingConfirmedHand, pendingConfirmedRawText);
});

clearButton.addEventListener("click", () => {
  localStorage.removeItem("river-note-last-hand");
  hideConfirmationPanel();
  hideClarificationPanel();
  renderReport(defaultHand);
  parseStatus.textContent = "已恢复示例";
  parseStatus.classList.remove("ready");
});

migrateLocalMemory();

const savedHand = localStorage.getItem("river-note-last-hand");
if (savedHand) {
  try {
    const parsed = JSON.parse(savedHand);
    renderReport(parsed);
    parseStatus.textContent = "已载入上次复盘";
    parseStatus.classList.add("ready");
  } catch {
    localStorage.removeItem("river-note-last-hand");
  }
}

renderMemory();
renderLibrary();
renderNewsFeed();
window.DPNewsStore?.syncFromServer().then(() => renderNewsFeed());
detectLocalModelProxy().then(updateModelProxyStatus);

