// popup.js

let currentTab  = "translate";
let currentTone = "neutre";
let currentPort = null;
let langPair    = ["Français", "Anglais"];

const inputText    = document.getElementById("inputText");
const runBtn       = document.getElementById("runBtn");
const runBtnLabel  = document.getElementById("runBtnLabel");
const resultWrap   = document.getElementById("resultWrap");
const resultBox    = document.getElementById("resultBox");
const errorMsg     = document.getElementById("errorMsg");
const charCount    = document.getElementById("charCount");
const apiWarning   = document.getElementById("apiWarning");
const copyBtn      = document.getElementById("copyBtn");
const copyLabel    = document.getElementById("copyLabel");
const detectedLang = document.getElementById("detectedLang");
const langFromSel  = document.getElementById("langFrom");
const langToSel    = document.getElementById("langTo");

// ── Init ──────────────────────────────────────────────────────────────────────

async function init() {
  const { translateFrom, translateTo, groqApiKey } =
    await chrome.storage.sync.get(["translateFrom", "translateTo", "groqApiKey"]);

  apiWarning.classList.toggle("hidden", !!groqApiKey);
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
}

init();

// ── Tabs ──────────────────────────────────────────────────────────────────────

document.querySelectorAll(".tab").forEach(tab => {
  tab.addEventListener("click", () => switchTab(tab.dataset.tab));
});

function switchTab(name) {
  stopRun();
  currentTab = name;
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.tab === name));
  document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === `panel-${name}`));

  const hiddenInput = name === "history" || name === "chat";
  document.getElementById("inputArea").style.display = hiddenInput ? "none" : "";
  if (name === "history") { loadHistoryPanel(); hideError(); }
  if (name === "chat") { hideError(); renderChatMessages(); }

  const labels = { translate: "Traduire", correct: "Corriger", rewrite: "Reformuler" };
  runBtnLabel.textContent = labels[name] || "Traduire";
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

// ── Lang swap ────────────────────────────────────────────────────────────────

document.getElementById("swapLangs").addEventListener("click", () => {
  if (langFromSel.value === "auto" || langToSel.value === LINGUA_PAIR_VALUE) return;
  [langFromSel.value, langToSel.value] = [langToSel.value, langFromSel.value];
  saveLangPrefs();
});

langFromSel.addEventListener("change", saveLangPrefs);
langToSel.addEventListener("change", () => { saveLangPrefs(); hideDetectedLang(); });

function saveLangPrefs() {
  chrome.storage.sync.set({ translateFrom: langFromSel.value, translateTo: langToSel.value });
}

// ── Textarea utilities ────────────────────────────────────────────────────────

inputText.addEventListener("input", updateCharCount);

function updateCharCount() {
  const len = inputText.value.length;
  charCount.textContent = `${len} / 4000`;
  charCount.className = "char-count" + (len > 3800 ? " danger" : len > 3000 ? " warn" : "");
}

document.getElementById("clearBtn").addEventListener("click", () => {
  inputText.value = "";
  updateCharCount();
  hideResult();
});

document.getElementById("pasteBtn").addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    inputText.value = text.slice(0, 4000);
    updateCharCount();
  } catch {}
});

document.getElementById("getSelBtn").addEventListener("click", async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    const response = await chrome.tabs.sendMessage(tab.id, { type: "GET_SELECTION" });
    if (response?.text) { inputText.value = response.text.slice(0, 4000); updateCharCount(); }
  } catch {}
});

// ── Settings / Stats ─────────────────────────────────────────────────────────

document.getElementById("settingsBtn").addEventListener("click", () => chrome.runtime.openOptionsPage());
document.getElementById("statsBtn").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("stats.html") }));
apiWarning.addEventListener("click", () => chrome.runtime.openOptionsPage());

// ── Run ───────────────────────────────────────────────────────────────────────

runBtn.addEventListener("click", run);
inputText.addEventListener("keydown", e => { if (e.ctrlKey && e.key === "Enter") run(); });

async function run() {
  if (runBtn.disabled) return;
  const text = inputText.value.trim();
  if (!text) { showError("Veuillez saisir du texte."); return; }

  const tab = currentTab;
  const messages = buildMessages(text);
  const meta = buildMeta();
  const isAutoDetect = tab === "translate" && langFromSel.value === "auto";
  const usePair = langToSel.value === LINGUA_PAIR_VALUE;

  stopRun();
  setLoading(true);
  hideError();
  hideDetectedLang();
  showLoadingResult();

  let accumulated = "";
  let langExtracted = false;
  let langPrefix    = "";
  let truncated     = false;

  const port = chrome.runtime.connect({ name: "lingua-stream" });
  currentPort = port;

  port.onMessage.addListener(({ chunk, done, error, truncated: t }) => {
    if (port !== currentPort) return;

    if (error) {
      stopRun();
      showError(error || "Erreur inconnue.");
      hideResult();
      return;
    }

    if (t) truncated = true;

    if (chunk) {
      accumulated += chunk;

      // Extraction du préfixe [LANG:xx] en mode détection automatique
      if (isAutoDetect && !langExtracted) {
        const match = accumulated.match(/^\s*\[LANG:([a-z]{2,3}(?:-[a-z]{2,4})?)\]\s*/i);
        if (match) {
          langExtracted = true;
          langPrefix    = match[0];
          showDetectedLang(match[1], usePair);
        } else if (accumulated.length > 25 || accumulated.includes("\n")) {
          langExtracted = true; // pas de préfixe, on affiche tout
        }
      }

      const displayText = accumulated.slice(langPrefix.length);
      if (displayText) updateStreamResult(displayText);
    }

    if (done) {
      stopRun();
      const finalText = linguaCleanOutput(accumulated.slice(langPrefix.length));
      showResult(finalText);
      if (truncated) showError("Résultat incomplet : le texte est trop long, essayez de le découper.");
      linguaAddHistory({ type: tab, input: text, output: finalText, meta });
    }
  });

  port.postMessage({ messages });
}

function stopRun() {
  if (currentPort) {
    try { currentPort.disconnect(); } catch {}
    currentPort = null;
  }
  setLoading(false);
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

function buildMeta() {
  if (currentTab === "translate") {
    const from = langFromSel.value === "auto" ? null : langFromSel.value;
    if (langToSel.value === LINGUA_PAIR_VALUE) {
      return from ? `${from} → ${linguaPairTarget(langPair, from)}` : `${langPair[0]} ⇄ ${langPair[1]}`;
    }
    return `${from || "auto"} → ${langToSel.value}`;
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

function setLoading(loading) {
  runBtn.disabled = loading;
  if (loading) {
    document.getElementById("runBtnIcon").textContent = "";
    runBtnLabel.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px"><span class="spinner"></span> Traitement…</span>`;
  } else {
    document.getElementById("runBtnIcon").textContent = "✦";
    const labels = { translate: "Traduire", correct: "Corriger", rewrite: "Reformuler" };
    runBtnLabel.textContent = labels[currentTab] || "Traduire";
  }
}

function showLoadingResult() {
  resultWrap.classList.add("visible");
  resultBox.className = "result-box loading";
  resultBox.innerHTML = `<span class="spinner"></span><span>Génération en cours…</span>`;
  document.querySelector(".result-footer").style.visibility = "hidden";
}

function updateStreamResult(text) {
  if (!resultWrap.classList.contains("visible")) resultWrap.classList.add("visible");
  resultBox.className = "result-box streaming";
  resultBox.textContent = text;
  document.querySelector(".result-footer").style.visibility = "hidden";
}

function showResult(text) {
  resultWrap.classList.add("visible");
  resultBox.className = "result-box";
  resultBox.textContent = text;
  document.querySelector(".result-footer").style.visibility = "visible";
}

function hideResult() {
  resultWrap.classList.remove("visible");
}

function showError(msg) {
  errorMsg.textContent = "⚠ " + msg;
  errorMsg.classList.add("visible");
}

function hideError() {
  errorMsg.classList.remove("visible");
}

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

// ── Copy result ───────────────────────────────────────────────────────────────

copyBtn.addEventListener("click", async () => {
  const text = resultBox.textContent;
  if (!text || resultBox.classList.contains("loading")) return;
  await navigator.clipboard.writeText(text);
  copyLabel.textContent = "Copié !";
  copyBtn.classList.add("copied");
  setTimeout(() => { copyLabel.textContent = "Copier"; copyBtn.classList.remove("copied"); }, 1800);
});
