// popup.js

let currentTab  = "translate";
let currentTone = "neutre";
let isFromContext = false;
let contextMenuLangA = "Français";
let contextMenuLangB = "Anglais";

// Noms de langues pour l'affichage de la détection automatique
const LANG_NAMES = {
  fr: "Français", en: "Anglais", es: "Espagnol", de: "Allemand",
  it: "Italien",  pt: "Portugais", zh: "Chinois", ja: "Japonais",
  ar: "Arabe",    ru: "Russe",    nl: "Néerlandais", pl: "Polonais",
  ko: "Coréen",   sv: "Suédois",  tr: "Turc",    he: "Hébreu",
  hi: "Hindi",    uk: "Ukrainien", da: "Danois",  fi: "Finnois",
  no: "Norvégien", ro: "Roumain", hu: "Hongrois", cs: "Tchèque",
  th: "Thaï",     vi: "Vietnamien", id: "Indonésien",
};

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

// ── Init ──────────────────────────────────────────────────────────────────────

async function init() {
  const {
    contextMenuLangA: langA, contextMenuLangB: langB,
    lastLangFrom, lastLangTo, chatHistory: savedChat,
  } = await chrome.storage.sync.get([
    "contextMenuLangA", "contextMenuLangB", "lastLangFrom", "lastLangTo", "chatHistory",
  ]);

  if (savedChat?.length) { chatHistory = savedChat; }

  const { groqApiKey } = await chrome.storage.sync.get("groqApiKey");
  apiWarning.classList.toggle("hidden", !!groqApiKey);

  if (langA) contextMenuLangA = langA;
  if (langB) contextMenuLangB = langB;

  // Restaurer les dernières langues choisies
  if (lastLangFrom) document.getElementById("langFrom").value = lastLangFrom;
  if (lastLangTo)   document.getElementById("langTo").value   = lastLangTo;

  // Pré-remplissage depuis le menu contextuel
  const params = new URLSearchParams(window.location.search);
  isFromContext = params.get("from") === "context";
  const contextAction = params.get("action");

  if (isFromContext) {
    const { pendingText, pendingAction } = await chrome.storage.session.get(["pendingText", "pendingAction"]);
    if (pendingText) { inputText.value = pendingText; updateCharCount(); chrome.storage.session.remove(["pendingText", "pendingAction"]); }
    if (pendingAction) switchTab(pendingAction === "correct" ? "correct" : pendingAction === "rewrite" ? "rewrite" : "translate");
    run();
  }
}

init();

// ── Tabs ──────────────────────────────────────────────────────────────────────

document.querySelectorAll(".tab").forEach(tab => {
  tab.addEventListener("click", () => switchTab(tab.dataset.tab));
});

function switchTab(name) {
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
  const from = document.getElementById("langFrom");
  const to   = document.getElementById("langTo");
  if (from.value === "auto") return;
  [from.value, to.value] = [to.value, from.value];
  saveLangPrefs();
});

document.getElementById("langFrom").addEventListener("change", saveLangPrefs);
document.getElementById("langTo").addEventListener("change", () => { saveLangPrefs(); hideDetectedLang(); });

function saveLangPrefs() {
  chrome.storage.sync.set({
    lastLangFrom: document.getElementById("langFrom").value,
    lastLangTo:   document.getElementById("langTo").value,
  });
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
  const text = inputText.value.trim();
  if (!text) { showError("Veuillez saisir du texte."); return; }

  const langName = (currentTab === "correct" || currentTab === "rewrite")
    ? await detectInputLanguage(text)
    : null;
  const prompt = buildPrompt(text, langName);
  setLoading(true);
  hideError();
  hideDetectedLang();
  showLoadingResult();

  let accumulated = "";
  let langExtracted  = false;
  let langPrefix     = "";
  let isAutoDetect   = currentTab === "translate" && document.getElementById("langFrom")?.value === "auto";

  const port = chrome.runtime.connect({ name: "lingua-stream" });

  port.onMessage.addListener(({ chunk, done, error }) => {
    if (error) {
      setLoading(false);
      showError(error || "Erreur inconnue.");
      hideResult();
      return;
    }

    if (chunk) {
      accumulated += chunk;

      // Extraction du préfixe [LANG:xx] en mode détection automatique
      if (isAutoDetect && !langExtracted) {
        const match = accumulated.match(/^\[LANG:([a-z]{2,5})\]\n?/i);
        if (match) {
          langExtracted = true;
          langPrefix    = match[0];
          showDetectedLang(match[1]);
        } else if (accumulated.length > 25 || accumulated.includes("\n")) {
          langExtracted = true; // pas de préfixe, on affiche tout
        }
      }

      const displayText = accumulated.slice(langPrefix.length);
      if (displayText) updateStreamResult(displayText);
    }

    if (done) {
      setLoading(false);
      const finalText = accumulated.slice(langPrefix.length).trim();
      showResult(finalText);
      saveToHistory(currentTab, text, finalText, buildMeta());
    }
  });

  port.postMessage({ prompt });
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

function buildPrompt(text, langName) {
  if (currentTab === "translate") {
    const langFrom = document.getElementById("langFrom");
    const langTo   = document.getElementById("langTo");
    const toLabel  = langTo.options[langTo.selectedIndex].text;

    if (isFromContext) {
      return `Traduis le texte suivant vers le ${contextMenuLangB} s'il est en ${contextMenuLangA}, ou vers le ${contextMenuLangA} s'il est en ${contextMenuLangB}. Retourne uniquement la traduction.\n\nTexte :\n${text}`;
    }

    if (langFrom.value === "auto") {
      return `Détecte la langue du texte source, écris "[LANG:code]" sur la première ligne (ex: "[LANG:fr]" pour français), puis traduis vers le ${toLabel} sur la ligne suivante. Retourne uniquement le tag et la traduction, rien d'autre.\n\nTexte :\n${text}`;
    }

    const fromLabel = langFrom.options[langFrom.selectedIndex].text;
    return `Traduis le texte suivant depuis le ${fromLabel} vers le ${toLabel}. Retourne uniquement la traduction, sans explication.\n\nTexte :\n${text}`;
  }

  const langInstruction = langName
    ? `IMPORTANT: Your response must be in ${langName}. Do not translate.`
    : `IMPORTANT: Ta réponse doit être dans la même langue que le texte dans les balises <input>. Ne traduis pas.`;

  if (currentTab === "correct") {
    return `Corrige le texte ci-dessous : orthographe, grammaire, conjugaison, accords et cohérence sémantique. Ne reformule pas les phrases, ne change pas le style ni le vocabulaire intentionnel de l'auteur. Retourne uniquement le texte corrigé, sans explication.\n\n<input>\n${text}\n</input>\n\n${langInstruction}`;
  }

  if (currentTab === "rewrite") {
    const styleMap = {
      neutre:       "",
      percutant:    "Rends-le plus percutant, direct et convaincant. ",
      decontracte:  "Adopte un ton naturel et conversationnel. ",
      formel:       "Adopte un registre formel et soutenu. ",
    };
    const guide = styleMap[currentTone] || "";
    return `Reformule le texte ci-dessous en améliorant le style et la fluidité sans changer le sens. ${guide}Retourne uniquement le texte reformulé, sans explication.\n\n<input>\n${text}\n</input>\n\n${langInstruction}`;
  }

  return text;
}

function buildMeta() {
  if (currentTab === "translate") {
    const from = document.getElementById("langFrom");
    const to   = document.getElementById("langTo");
    const fromLabel = from.value === "auto" ? "auto" : from.options[from.selectedIndex].text;
    return `${fromLabel} → ${to.options[to.selectedIndex].text}`;
  }
  if (currentTab === "correct" || currentTab === "rewrite") {
    const activeBtn = document.querySelector(`#panel-${currentTab} .tone-btn.active`);
    return activeBtn?.textContent || currentTone;
  }
  return "";
}

// ── Historique ────────────────────────────────────────────────────────────────

async function saveToHistory(type, input, output, meta) {
  const { history = [] } = await chrome.storage.local.get("history");
  const entry = { id: Date.now(), type, input: input.slice(0, 500), output: output.slice(0, 500), meta, ts: Date.now() };
  await chrome.storage.local.set({ history: [entry, ...history].slice(0, 30) });
}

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
        <span class="history-meta-text">${e.meta || e.type}</span>
        <span class="history-time">${formatTime(e.ts)}</span>
        <button class="history-delete" data-index="${i}" title="Supprimer">✕</button>
      </div>
      <div class="history-input">${truncate(e.input, 80)}</div>
      <div class="history-output">${truncate(e.output, 80)}</div>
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

function showDetectedLang(code) {
  if (!detectedLang) return;
  const name = LANG_NAMES[code.toLowerCase()] || code.toUpperCase();
  detectedLang.textContent = `Détecté : ${name}`;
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

document.getElementById("clearChatBtn").addEventListener("click", () => {
  chatHistory = [];
  chrome.storage.sync.set({ chatHistory: [] });
  renderChatMessages();
});

function saveChatHistory() {
  // On ne garde que les messages finalisés (role user ou assistant avec contenu)
  const toSave = chatHistory.filter(m => m.content).slice(-40);
  chrome.storage.sync.set({ chatHistory: toSave });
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
      : escapeHtml(msg.content);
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

function escapeHtml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function sendChat() {
  const text = chatInput.value.trim();
  if (!text || chatStreaming) return;

  chatInput.value = "";
  chatStreaming = true;
  chatSendBtn.disabled = true;

  chatHistory.push({ role: "user", content: text });
  const messagesForAPI = [
    { role: "system", content: "Tu es un assistant IA intégré à l'extension Lingua. Réponds de manière concise et claire. Réponds toujours dans la même langue que le message de l'utilisateur." },
    ...chatHistory,
  ];
  chatHistory.push({ role: "assistant", content: "" });
  renderChatMessages();

  const port = chrome.runtime.connect({ name: "lingua-stream" });
  let accumulated = "";

  port.onMessage.addListener(({ chunk, done, error }) => {
    if (error) {
      chatHistory[chatHistory.length - 1].content = "⚠ " + error;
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
