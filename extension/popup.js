// popup.js

const MAX_INPUT     = 4000;
const LIVE_DELAY_MS = 700; // délai après la dernière frappe avant la traduction automatique

let currentTab  = "translate";
let currentTone = "neutre";
let langPair    = ["Français", "Anglais"];
let settings    = { ...LINGUA_SETTINGS_DEFAULTS };

let activeRun      = null; // { port, finish } — traitement en cours
let lastRunKey     = null; // évite de relancer la même traduction automatique
let lastResult     = null; // { text, tab, input, langCode, diffHtml }
let liveHistory    = null; // { id, input } — entrée d'historique mise à jour pendant la saisie
let liveTimer      = null;
let selectionTabId = null; // onglet d'où vient le texte, pour « Remplacer dans la page »
let showDiff       = true;

const inputText    = document.getElementById("inputText");
const runBtn       = document.getElementById("runBtn");
const runBtnIcon   = document.getElementById("runBtnIcon");
const runBtnLabel  = document.getElementById("runBtnLabel");
const resultWrap   = document.getElementById("resultWrap");
const resultBox    = document.getElementById("resultBox");
const resultFooter = document.getElementById("resultFooter");
const diffToggle   = document.getElementById("diffToggle");
const errorMsg     = document.getElementById("errorMsg");
const errorText    = document.getElementById("errorText");
const errorAction  = document.getElementById("errorAction");
const charCount    = document.getElementById("charCount");
const copyBtn      = document.getElementById("copyBtn");
const copyLabel    = document.getElementById("copyLabel");
const replaceBtn   = document.getElementById("replaceBtn");
const speakBtn     = document.getElementById("speakBtn");
const speakLabel   = document.getElementById("speakLabel");
const reuseBtn     = document.getElementById("reuseBtn");
const detectedLang = document.getElementById("detectedLang");
const langFromSel  = document.getElementById("langFrom");
const langToSel    = document.getElementById("langTo");

const RUN_LABELS = { translate: "Traduire", correct: "Corriger", rewrite: "Reformuler" };

// ── Init ──────────────────────────────────────────────────────────────────────

async function init() {
  const { translateFrom, translateTo, groqApiKey } =
    await chrome.storage.sync.get(["translateFrom", "translateTo", "groqApiKey"]);

  settings = await linguaGetSettings();
  langPair = await linguaGetPair();

  // Par défaut : détection auto + paire de langues (A → B, tout le reste → A)
  const from = linguaNormalizeLang(translateFrom) || "auto";
  const to   = translateTo === LINGUA_PAIR_VALUE ? LINGUA_PAIR_VALUE : linguaNormalizeLang(translateTo) || LINGUA_PAIR_VALUE;
  langFromSel.innerHTML = `<option value="auto">Détection auto</option>` + linguaLangOptionsHtml(from);
  langFromSel.value = from;
  langToSel.innerHTML =
    `<option value="${LINGUA_PAIR_VALUE}">Auto (${linguaEscape(langPair[0])} ⇄ ${linguaEscape(langPair[1])})</option>` +
    linguaLangOptionsHtml(to, { favorites: true });
  langToSel.value = to;

  chatHistory = await loadChatHistory();

  if (!groqApiKey) {
    showOnboarding();
    return;
  }
  await loadPageSelection();
}

init();

// ── Premier lancement ─────────────────────────────────────────────────────────

const onboarding       = document.getElementById("onboarding");
const onboardingKey    = document.getElementById("onboardingKey");
const onboardingSave   = document.getElementById("onboardingSave");
const onboardingStatus = document.getElementById("onboardingStatus");

function showOnboarding() {
  onboarding.classList.remove("hidden");
  document.getElementById("mainUi").classList.add("hidden");
  onboardingKey.focus();
}

onboardingKey.addEventListener("keydown", (e) => { if (e.key === "Enter") saveOnboardingKey(); });
onboardingSave.addEventListener("click", saveOnboardingKey);

async function saveOnboardingKey() {
  const key = onboardingKey.value.trim();
  if (!key) { setOnboardingStatus("Collez votre clé API.", "error"); return; }

  onboardingSave.disabled = true;
  setOnboardingStatus("Vérification de la clé…", "");
  const result = await chrome.runtime.sendMessage({ type: "TEST_KEY", key });
  onboardingSave.disabled = false;

  if (!result?.ok) { setOnboardingStatus(result?.error || "Clé invalide.", "error"); return; }

  await chrome.storage.sync.set({ groqApiKey: key });
  setOnboardingStatus("✓ Clé enregistrée.", "success");
  setTimeout(async () => {
    onboarding.classList.add("hidden");
    document.getElementById("mainUi").classList.remove("hidden");
    inputText.focus();
    await loadPageSelection();
  }, 600);
}

function setOnboardingStatus(msg, type) {
  onboardingStatus.textContent = msg;
  onboardingStatus.className = `onboarding-status ${type}`;
}

// ── Sélection de la page ──────────────────────────────────────────────────────

async function getPageSelection() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return null;
    const response = await chrome.tabs.sendMessage(tab.id, { type: "GET_SELECTION" });
    return response?.text ? { text: response.text, tabId: tab.id } : null;
  } catch {
    return null; // page sans content script (chrome://, Web Store…)
  }
}

// À l'ouverture : le texte sélectionné dans la page est repris et traité directement
async function loadPageSelection() {
  const sel = await getPageSelection();
  if (!sel || inputText.value.trim()) { inputText.focus(); return; }
  setInputText(sel.text);
  selectionTabId = sel.tabId;
  run();
}

function setInputText(text) {
  inputText.value = text.slice(0, MAX_INPUT);
  updateCharCount();
}

// ── Tabs ──────────────────────────────────────────────────────────────────────

document.querySelectorAll(".tab").forEach(tab => {
  tab.addEventListener("click", () => switchTab(tab.dataset.tab));
});

function switchTab(name) {
  stopRun();
  clearTimeout(liveTimer);
  lastRunKey = null;
  currentTab = name;
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.tab === name));
  document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === `panel-${name}`));

  const hiddenInput = name === "history" || name === "chat";
  document.getElementById("inputArea").style.display = hiddenInput ? "none" : "";
  if (name === "history") loadHistoryPanel();
  if (name === "chat") renderChatMessages();

  runBtnLabel.textContent = RUN_LABELS[name] || "Traduire";
  hideError();
  hideResult();
  hideDetectedLang();
}

// ── Tone ─────────────────────────────────────────────────────────────────────

document.querySelectorAll(".tone-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    btn.closest(".tone-row").querySelectorAll(".tone-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    currentTone = btn.dataset.tone;
  });
});

// ── Langues ──────────────────────────────────────────────────────────────────

document.getElementById("swapLangs").addEventListener("click", () => {
  if (langFromSel.value === "auto" || langToSel.value === LINGUA_PAIR_VALUE) return;
  [langFromSel.value, langToSel.value] = [langToSel.value, langFromSel.value];
  onLangChange();
});

langFromSel.addEventListener("change", onLangChange);
langToSel.addEventListener("change", onLangChange);

function onLangChange() {
  chrome.storage.sync.set({ translateFrom: langFromSel.value, translateTo: langToSel.value });
  hideDetectedLang();
  scheduleLive(0);
}

// ── Textarea ─────────────────────────────────────────────────────────────────

inputText.addEventListener("input", () => {
  updateCharCount();
  scheduleLive();
});

function updateCharCount() {
  const len = inputText.value.length;
  charCount.textContent = `${len} / ${MAX_INPUT}`;
  charCount.className = "char-count" + (len > 3800 ? " danger" : len > 3000 ? " warn" : "");
}

// Traduction pendant la saisie
function scheduleLive(delay = LIVE_DELAY_MS) {
  clearTimeout(liveTimer);
  if (currentTab !== "translate" || !settings.liveTranslate) return;
  if (!inputText.value.trim()) {
    stopRun();
    hideResult();
    hideDetectedLang();
    lastRunKey = null;
    return;
  }
  liveTimer = setTimeout(() => run({ live: true }), delay);
}

document.getElementById("clearBtn").addEventListener("click", () => {
  stopRun();
  setInputText("");
  selectionTabId = null;
  liveHistory = null;
  lastRunKey = null;
  hideResult();
  hideError();
  hideDetectedLang();
  inputText.focus();
});

document.getElementById("pasteBtn").addEventListener("click", async () => {
  try {
    setInputText(await navigator.clipboard.readText());
    selectionTabId = null;
    scheduleLive(0);
  } catch {}
});

document.getElementById("getSelBtn").addEventListener("click", async () => {
  const sel = await getPageSelection();
  if (!sel) { showError("Aucun texte sélectionné dans la page."); return; }
  setInputText(sel.text);
  selectionTabId = sel.tabId;
  hideError();
  scheduleLive(0);
});

// ── Settings / Stats ─────────────────────────────────────────────────────────

document.getElementById("settingsBtn").addEventListener("click", () => chrome.runtime.openOptionsPage());
document.getElementById("statsBtn").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("stats.html") }));

// ── Run ───────────────────────────────────────────────────────────────────────

runBtn.addEventListener("click", () => run());
inputText.addEventListener("keydown", e => { if (e.ctrlKey && e.key === "Enter") { e.preventDefault(); run(); } });

async function run({ live = false } = {}) {
  // Pendant un traitement, le bouton sert à l'arrêter
  if (activeRun && !live) {
    const stopped = activeRun;
    stopRun();
    stopped.finish({ stopped: true });
    return;
  }

  const text = inputText.value.trim();
  if (!text) { if (!live) showError("Veuillez saisir du texte."); return; }

  const tab = currentTab;
  const messages = buildMessages(text);
  const runKey = JSON.stringify(messages);
  if (live && runKey === lastRunKey) return;
  lastRunKey = runKey;

  const isAutoDetect = tab === "translate" && langFromSel.value === "auto";
  const usePair = tab === "translate" && langToSel.value === LINGUA_PAIR_VALUE;

  stopRun();
  clearTimeout(liveTimer);
  setLoading(true);
  hideError();
  hideDetectedLang();
  showLoadingResult(live);

  const state = { accumulated: "", code: null, truncated: false };
  const port = chrome.runtime.connect({ name: "lingua-stream" });

  const parse = () => isAutoDetect ? linguaParseLangTag(state.accumulated) : { text: state.accumulated, code: null };

  const finish = ({ stopped = false } = {}) => {
    const finalText = linguaCleanOutput(parse().text);
    if (!finalText) { hideResult(); return; }

    const target = translationTarget(state.code);
    lastResult = { text: finalText, tab, input: text, langCode: target ? linguaLangCode(target) : null, diffHtml: null };

    if (tab === "correct") {
      if (linguaSameText(finalText, text)) {
        showInfoResult("✓ Aucune faute détectée.");
        return;
      }
      lastResult.diffHtml = linguaDiffHtml(text, finalText);
    }
    showResult();

    if (state.truncated) showError("Résultat incomplet : le texte est trop long, essayez de le découper.");
    if (stopped) return;
    saveHistory(tab, text, finalText, buildMeta(state.code, target));
  };

  activeRun = { port, finish };

  port.onMessage.addListener(({ chunk, done, error, errorCode, truncated }) => {
    if (activeRun?.port !== port) return;

    if (error) {
      stopRun();
      lastRunKey = null; // permet de relancer la même requête
      hideResult();
      showError(error, errorCode);
      return;
    }

    if (truncated) state.truncated = true;

    if (chunk) {
      state.accumulated += chunk;
      const parsed = parse();
      if (parsed.code && !state.code) {
        state.code = parsed.code;
        showDetectedLang(parsed.code, usePair);
      }
      if (parsed.text) updateStreamResult(parsed.text);
    }

    if (done) {
      stopRun();
      finish();
    }
  });

  port.postMessage({ messages });
}

function stopRun() {
  if (activeRun) {
    try { activeRun.port.disconnect(); } catch {}
    activeRun = null;
  }
  setLoading(false);
}

// Une saisie qui se poursuit met à jour la même entrée d'historique au lieu d'en créer une par frappe
async function saveHistory(tab, input, output, meta) {
  const continues = tab === "translate" && liveHistory &&
    input.slice(0, 15) === liveHistory.input.slice(0, 15);
  const id = await linguaAddHistory({ type: tab, input, output, meta, replaceId: continues ? liveHistory.id : null });
  liveHistory = tab === "translate" ? { id, input } : null;
}

// ── Language detection ────────────────────────────────────────────────────────

function detectInputLanguage(text) {
  return new Promise(resolve => {
    chrome.i18n.detectLanguage(text, result => {
      const code = result?.languages?.[0]?.language;
      const names = {
        en:"English", fr:"French", es:"Spanish", de:"German", it:"Italian",
        pt:"Portuguese", nl:"Dutch", ru:"Russian", zh:"Chinese", ja:"Japanese",
        ar:"Arabic", ko:"Korean", pl:"Polish", sv:"Swedish", tr:"Turkish",
      };
      resolve(names[code] || null);
    });
  });
}

// ── Prompt builder ────────────────────────────────────────────────────────────

function buildMessages(text) {
  if (currentTab === "translate") {
    const from = langFromSel.value === "auto" ? null : langFromSel.value;
    if (langToSel.value === LINGUA_PAIR_VALUE) {
      // Langue source connue : la cible se déduit directement de la paire
      return from
        ? linguaBuildMessages("translate", text, { from, to: linguaPairTarget(langPair, from) })
        : linguaBuildMessages("translate", text, { pair: langPair, detect: true });
    }
    return from
      ? linguaBuildMessages("translate", text, { from, to: langToSel.value })
      : linguaBuildMessages("translate", text, { to: langToSel.value, detect: true });
  }
  if (currentTab === "rewrite") return linguaBuildMessages("rewrite", text, { tone: currentTone });
  return linguaBuildMessages("correct", text);
}

// Langue cible de la traduction (connue après détection en mode paire)
function translationTarget(detectedCode) {
  if (currentTab !== "translate") return null;
  const from = langFromSel.value === "auto" ? null : langFromSel.value;
  if (langToSel.value !== LINGUA_PAIR_VALUE) return langToSel.value;
  if (from) return linguaPairTarget(langPair, from);
  return detectedCode ? linguaPairTarget(langPair, detectedCode) : null;
}

function buildMeta(detectedCode, target) {
  if (currentTab === "translate") {
    const from = langFromSel.value === "auto"
      ? (detectedCode ? linguaLangNameFromCode(detectedCode) : "auto")
      : langFromSel.value;
    return target ? `${from} → ${target}` : `${langPair[0]} ⇄ ${langPair[1]}`;
  }
  if (currentTab === "rewrite") return LINGUA_TONE_LABELS[currentTone];
  return "Correction";
}

// ── Historique ────────────────────────────────────────────────────────────────

let historyEntries = [];

async function loadHistoryPanel() {
  const { history = [] } = await chrome.storage.local.get("history");
  historyEntries = history;
  renderHistory();
}

function renderHistory() {
  const list = document.getElementById("historyList");
  if (!historyEntries.length) {
    list.innerHTML = `<div class="history-empty">Aucune entrée dans l'historique.<br/>Effectuez une traduction, correction ou reformulation.</div>`;
    return;
  }
  list.innerHTML = historyEntries.map((e, i) => `
    <div class="history-entry" data-index="${i}">
      <div class="history-meta-row">
        <span class="history-icon">${typeIcon(e.type)}</span>
        <span class="history-meta-text">${linguaEscape(e.meta || e.type)}</span>
        <span class="history-time">${formatTime(e.ts)}</span>
        <button class="history-delete" data-index="${i}" title="Supprimer">✕</button>
      </div>
      <div class="history-input">${linguaEscape(truncate(e.input, 80))}</div>
      <div class="history-output">${linguaEscape(truncate(e.output, 80))}</div>
      <button class="history-copy" data-index="${i}">Copier le résultat</button>
    </div>
  `).join("");

  list.querySelectorAll(".history-copy").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const entry = historyEntries[+btn.dataset.index];
      if (!entry) return;
      await navigator.clipboard.writeText(entry.output);
      btn.textContent = "Copié !";
      setTimeout(() => { btn.textContent = "Copier le résultat"; }, 1500);
    });
  });

  list.querySelectorAll(".history-delete").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const idx = +btn.dataset.index;
      historyEntries.splice(idx, 1);
      await chrome.storage.local.set({ history: historyEntries });
      renderHistory();
    });
  });

  list.querySelectorAll(".history-entry").forEach(entry => {
    entry.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      entry.classList.toggle("expanded");
    });
  });
}

document.getElementById("clearHistoryBtn").addEventListener("click", async () => {
  if (!confirm("Effacer tout l'historique ?")) return;
  historyEntries = [];
  await chrome.storage.local.set({ history: [] });
  renderHistory();
});

function typeIcon(type) {
  return { translate: "🌐", correct: "✏️", rewrite: "✦" }[type] || "•";
}

function formatTime(ts) {
  const d = new Date(ts);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
}

function truncate(str, max) {
  if (!str) return "";
  const s = str.replace(/\n/g, " ").trim();
  return s.length > max ? s.slice(0, max) + "…" : s;
}

// ── Langue détectée ───────────────────────────────────────────────────────────

function showDetectedLang(code, usePair) {
  if (!detectedLang) return;
  const target = usePair ? ` → ${linguaPairTarget(langPair, code)}` : "";
  detectedLang.textContent = `Détecté : ${linguaLangNameFromCode(code)}${target}`;
  detectedLang.classList.remove("hidden");
}

function hideDetectedLang() {
  detectedLang?.classList.add("hidden");
}

// ── UI helpers ────────────────────────────────────────────────────────────────

// Pendant un traitement, le bouton principal devient « Arrêter »
function setLoading(loading) {
  runBtn.classList.toggle("stop", loading);
  runBtnIcon.textContent  = loading ? "■" : "✦";
  runBtnLabel.textContent = loading ? "Arrêter" : (RUN_LABELS[currentTab] || "Traduire");
}

function showLoadingResult(live) {
  resultWrap.classList.add("visible");
  resultFooter.style.visibility = "hidden";
  diffToggle.classList.add("hidden");
  // En saisie continue, on garde l'ancien résultat grisé plutôt qu'un spinner qui clignote
  if (live && resultBox.textContent && !resultBox.classList.contains("loading")) {
    resultBox.classList.add("stale");
    return;
  }
  resultBox.className = "result-box loading";
  resultBox.innerHTML = `<span class="spinner"></span><span>Génération en cours…</span>`;
}

function updateStreamResult(text) {
  resultWrap.classList.add("visible");
  resultBox.className = "result-box streaming";
  resultBox.textContent = text;
  resultBox.scrollTop = resultBox.scrollHeight;
  resultFooter.style.visibility = "hidden";
}

function showResult() {
  resultWrap.classList.add("visible");
  resultBox.className = "result-box";
  renderResultBody();
  resultFooter.style.visibility = "visible";
  replaceBtn.classList.toggle("hidden", !selectionTabId);
  speakBtn.classList.remove("hidden");
  reuseBtn.classList.remove("hidden");
  diffToggle.classList.toggle("hidden", !lastResult?.diffHtml);
  resetSpeak();
}

function renderResultBody() {
  if (lastResult?.diffHtml && showDiff) {
    resultBox.innerHTML = lastResult.diffHtml;
    diffToggle.textContent = "Voir le texte corrigé";
  } else {
    resultBox.textContent = lastResult?.text || "";
    diffToggle.textContent = "Voir les modifications";
  }
}

function showInfoResult(msg) {
  resultWrap.classList.add("visible");
  resultBox.className = "result-box info";
  resultBox.textContent = msg;
  resultFooter.style.visibility = "visible";
  replaceBtn.classList.add("hidden");
  speakBtn.classList.add("hidden");
  reuseBtn.classList.add("hidden");
  diffToggle.classList.add("hidden");
}

function hideResult() {
  resultWrap.classList.remove("visible");
  resultBox.textContent = "";
  lastResult = null;
  resetSpeak();
}

// `code` (erreur du background) détermine le bouton proposé : paramètres ou réessayer
function showError(msg, code) {
  errorText.textContent = "⚠ " + msg;
  const action = code ? linguaErrorAction(code) : null;
  errorAction.classList.toggle("hidden", !action);
  errorAction.dataset.action = action || "";
  errorAction.textContent = action === "settings" ? "Ouvrir les paramètres" : "Réessayer";
  errorMsg.classList.add("visible");
}

function hideError() {
  errorMsg.classList.remove("visible");
}

errorAction.addEventListener("click", () => {
  if (errorAction.dataset.action === "settings") {
    chrome.runtime.openOptionsPage();
    return;
  }
  hideError();
  lastRunKey = null;
  run();
});

// ── Actions sur le résultat ───────────────────────────────────────────────────

diffToggle.addEventListener("click", () => {
  showDiff = !showDiff;
  renderResultBody();
});

copyBtn.addEventListener("click", async () => {
  if (!lastResult) return;
  await navigator.clipboard.writeText(lastResult.text);
  copyLabel.textContent = "Copié !";
  copyBtn.classList.add("done");
  setTimeout(() => { copyLabel.textContent = "Copier"; copyBtn.classList.remove("done"); }, 1800);
});

replaceBtn.addEventListener("click", async () => {
  if (!lastResult || !selectionTabId) return;
  try {
    const res = await chrome.tabs.sendMessage(selectionTabId, { type: "REPLACE_SELECTION", text: lastResult.text });
    if (res?.ok) { window.close(); return; }
  } catch {}
  showError("Impossible de remplacer le texte : la sélection n'est plus disponible dans la page.");
});

speakBtn.addEventListener("click", () => {
  if (!lastResult) return;
  if (speechSynthesis.speaking) { speechSynthesis.cancel(); resetSpeak(); return; }
  const utterance = new SpeechSynthesisUtterance(lastResult.text);
  if (lastResult.langCode) utterance.lang = lastResult.langCode.replace(/-(\w+)$/, (_, r) => "-" + r.toUpperCase());
  utterance.onend = utterance.onerror = resetSpeak;
  speechSynthesis.speak(utterance);
  speakLabel.textContent = "Stop";
  speakBtn.classList.add("done");
});

function resetSpeak() {
  if (speechSynthesis.speaking) speechSynthesis.cancel();
  speakLabel.textContent = "Écouter";
  speakBtn.classList.remove("done");
}

// Le résultat devient le texte d'entrée (ex : corriger puis traduire)
reuseBtn.addEventListener("click", () => {
  if (!lastResult) return;
  setInputText(lastResult.text);
  lastRunKey = null;
  hideResult();
  hideDetectedLang();
  inputText.focus();
});

// ── Chat ─────────────────────────────────────────────────────────────────────

let chatHistory = []; // [{ role: "user"|"assistant", content: string }]
let chatStreaming = false;

const chatInput   = document.getElementById("chatInput");
const chatSendBtn = document.getElementById("chatSendBtn");

chatInput.addEventListener("keydown", e => {
  if (e.ctrlKey && e.key === "Enter") { e.preventDefault(); sendChat(); }
});
chatSendBtn.addEventListener("click", sendChat);

const CHAT_SAVE_MAX    = 40; // messages conservés
const CHAT_CONTEXT_MAX = 20; // messages envoyés au modèle

document.getElementById("clearChatBtn").addEventListener("click", () => {
  chatHistory = [];
  chrome.storage.local.set({ chatHistory: [] });
  renderChatMessages();
});

// storage.sync limite chaque entrée à 8 Ko : le chat est stocké dans storage.local
async function loadChatHistory() {
  const { chatHistory: local } = await chrome.storage.local.get("chatHistory");
  if (local) return local;
  const { chatHistory: legacy } = await chrome.storage.sync.get("chatHistory");
  if (legacy?.length) await chrome.storage.local.set({ chatHistory: legacy });
  chrome.storage.sync.remove("chatHistory");
  return legacy || [];
}

function saveChatHistory() {
  // On ne garde que les messages finalisés, hors erreurs
  const toSave = chatHistory.filter(m => m.content && !m.error).slice(-CHAT_SAVE_MAX);
  chrome.storage.local.set({ chatHistory: toSave });
}

function renderChatMessages() {
  const container = document.getElementById("chatMessages");
  if (!chatHistory.length) {
    container.innerHTML = `<div class="chat-empty">Posez n'importe quelle question à l'IA…</div>`;
    return;
  }
  container.innerHTML = chatHistory.map((msg, i) => {
    const isEmpty = msg.role === "assistant" && !msg.content;
    const bubbleClass = isEmpty ? "chat-bubble chat-bubble-loading" : "chat-bubble";
    const inner = isEmpty
      ? `<span class="spinner"></span><span>Génération en cours…</span>`
      : linguaEscape(msg.content);
    const copyBtn = (!isEmpty && msg.role === "assistant")
      ? `<button class="chat-copy-btn" data-index="${i}" title="Copier">📋</button>`
      : "";
    return `<div class="chat-msg chat-msg-${msg.role}"><div class="${bubbleClass}">${inner}${copyBtn}</div></div>`;
  }).join("");

  container.querySelectorAll(".chat-copy-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
      const entry = chatHistory[+btn.dataset.index];
      if (!entry) return;
      await navigator.clipboard.writeText(entry.content);
      btn.textContent = "✓";
      setTimeout(() => { btn.textContent = "📋"; }, 1500);
    });
  });

  container.scrollTop = container.scrollHeight;
}

async function sendChat() {
  const text = chatInput.value.trim();
  if (!text || chatStreaming) return;

  chatInput.value = "";
  chatStreaming = true;
  chatSendBtn.disabled = true;

  chatHistory.push({ role: "user", content: text });
  const messagesForAPI = [
    { role: "system", content: "Tu es un assistant IA intégré à l'extension Lingua. Réponds de manière concise et claire." },
    ...chatHistory.filter(m => !m.error).slice(-CHAT_CONTEXT_MAX).map(({ role, content }) => ({ role, content })),
  ];
  chatHistory.push({ role: "assistant", content: "" });
  renderChatMessages();

  const port = chrome.runtime.connect({ name: "lingua-stream" });
  let accumulated = "";

  port.onMessage.addListener(({ chunk, done, error }) => {
    if (error) {
      Object.assign(chatHistory[chatHistory.length - 1], { content: "⚠ " + error, error: true });
      renderChatMessages();
      chatStreaming = false;
      chatSendBtn.disabled = false;
      return;
    }
    if (chunk) {
      accumulated += chunk;
      chatHistory[chatHistory.length - 1].content = accumulated;
      renderChatMessages();
    }
    if (done) {
      chatHistory[chatHistory.length - 1].content = accumulated.trim() || "(pas de réponse)";
      renderChatMessages();
      saveChatHistory();
      chatStreaming = false;
      chatSendBtn.disabled = false;
    }
  });

  port.postMessage({ messages: messagesForAPI, noCache: true });
}
