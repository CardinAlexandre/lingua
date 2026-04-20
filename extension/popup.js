// popup.js

let currentTab = "translate";
let currentTone = "neutre";
let isFromContext = false;
let contextMenuLangA = "Français";
let contextMenuLangB = "Anglais";

const inputText   = document.getElementById("inputText");
const runBtn      = document.getElementById("runBtn");
const runBtnLabel = document.getElementById("runBtnLabel");
const resultWrap  = document.getElementById("resultWrap");
const resultBox   = document.getElementById("resultBox");
const errorMsg    = document.getElementById("errorMsg");
const charCount   = document.getElementById("charCount");
const apiWarning  = document.getElementById("apiWarning");
const copyBtn     = document.getElementById("copyBtn");
const copyLabel   = document.getElementById("copyLabel");

// ── Init ──────────────────────────────────────────────────────────────

async function init() {
  // Vérification configuration
  const { apiMode, directApiKey, deployType, selfHostedUrl, backendUrl, contextMenuLangA: langA, contextMenuLangB: langB } =
    await chrome.storage.sync.get(["apiMode", "directApiKey", "deployType", "selfHostedUrl", "backendUrl", "contextMenuLangA", "contextMenuLangB"]);

  if (langA) contextMenuLangA = langA;
  if (langB) contextMenuLangB = langB;

  const hasDirectKey = !!directApiKey;
  const hasSelfHosted = deployType === "selfhosted" && !!selfHostedUrl;
  const isConfigured = apiMode === "backend" ? !!backendUrl : (hasDirectKey || hasSelfHosted);

  if (!apiMode || apiMode === "backend") {
    document.getElementById("statsBtn").classList.remove("hidden");
  }
  if (!isConfigured) {
    apiWarning.classList.remove("hidden");
  }

  // Texte pré-rempli depuis le menu contextuel
  const params = new URLSearchParams(window.location.search);
  isFromContext = params.get("from") === "context";
  const contextAction = params.get("action");

  if (isFromContext) {
    const { pendingText, pendingAction } = await chrome.storage.session.get(["pendingText", "pendingAction"]);
    if (pendingText) {
      inputText.value = pendingText;
      updateCharCount();
      chrome.storage.session.remove(["pendingText", "pendingAction"]);
    }
    if (pendingAction) {
      switchTab(pendingAction === "correct" ? "correct" : "translate");
    }
    run();
  }
}

init();

// ── Tabs ──────────────────────────────────────────────────────────────

document.querySelectorAll(".tab").forEach(tab => {
  tab.addEventListener("click", () => switchTab(tab.dataset.tab));
});

function switchTab(name) {
  currentTab = name;
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.tab === name));
  document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === `panel-${name}`));
  runBtnLabel.textContent = name === "translate" ? "Traduire" : "Corriger";
  hideResult();
}

// ── Tone (correction) ────────────────────────────────────────────────

document.querySelectorAll(".tone-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tone-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    currentTone = btn.dataset.tone;
  });
});

// ── Lang swap ────────────────────────────────────────────────────────

document.getElementById("swapLangs").addEventListener("click", () => {
  const from = document.getElementById("langFrom");
  const to   = document.getElementById("langTo");
  if (from.value === "auto") return;
  [from.value, to.value] = [to.value, from.value];
});

// ── Textarea utilities ───────────────────────────────────────────────

inputText.addEventListener("input", updateCharCount);

function updateCharCount() {
  charCount.textContent = `${inputText.value.length} / 4000`;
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
    if (response?.text) {
      inputText.value = response.text.slice(0, 4000);
      updateCharCount();
    }
  } catch {}
});

// ── Settings ──────────────────────────────────────────────────────────

document.getElementById("settingsBtn").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

document.getElementById("statsBtn").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("stats.html") });
});

apiWarning.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

// ── Run (translate / correct) ─────────────────────────────────────────

runBtn.addEventListener("click", run);

inputText.addEventListener("keydown", e => {
  if (e.ctrlKey && e.key === "Enter") run();
});

async function run() {
  const text = inputText.value.trim();
  if (!text) { showError("Veuillez saisir du texte."); return; }

  // Vérifier la configuration
  const { apiMode, directApiKey, deployType, selfHostedUrl, backendUrl } =
    await chrome.storage.sync.get(["apiMode", "directApiKey", "deployType", "selfHostedUrl", "backendUrl"]);

  if (apiMode === "backend") {
    if (!backendUrl) {
      showError("Backend non configuré. Configurez-le dans les paramètres.");
      chrome.runtime.openOptionsPage();
      return;
    }
  } else {
    const hasKey = !!directApiKey;
    const hasSelfHosted = deployType === "selfhosted" && !!selfHostedUrl;
    if (!hasKey && !hasSelfHosted) {
      showError("Clé API manquante. Configurez-la dans les paramètres.");
      chrome.runtime.openOptionsPage();
      return;
    }
  }

  const prompt = buildPrompt(text);

  // UI loading state
  setLoading(true);
  hideError();
  showLoadingResult();

  chrome.runtime.sendMessage(
    { type: "CALL_AI", prompt },
    (response) => {
      setLoading(false);
      if (chrome.runtime.lastError) {
        showError("Erreur de communication avec l'extension.");
        hideResult();
        return;
      }
      if (response.success) {
        showResult(response.text);
      } else {
        showError(response.error || "Erreur inconnue.");
        hideResult();
      }
    }
  );
}

function buildPrompt(text) {
  if (currentTab === "translate") {
    if (isFromContext) {
      return `Traduis le texte suivant vers le ${contextMenuLangB} s'il est en ${contextMenuLangA}, ou vers le ${contextMenuLangA} s'il est en ${contextMenuLangB}. Retourne uniquement la traduction, sans explication ni commentaire.\n\nTexte :\n${text}`;
    }
    const langFrom = document.getElementById("langFrom");
    const langTo   = document.getElementById("langTo");
    const fromLabel = langFrom.options[langFrom.selectedIndex].text;
    const toLabel   = langTo.options[langTo.selectedIndex].text;
    const fromPart  = langFrom.value === "auto"
      ? "depuis la langue détectée automatiquement"
      : `depuis le ${fromLabel}`;
    return `Traduis le texte suivant ${fromPart} vers le ${toLabel}. Retourne uniquement la traduction, sans explication ni commentaire.\n\nTexte :\n${text}`;
  } else {
    if (isFromContext) {
      return `Corrige le texte suivant : orthographe, grammaire, conjugaison, accords et cohérence sémantique (ex: "je n'est pas" → "je n'ai pas"). Ne reformule pas les phrases, ne change pas le style ni le vocabulaire intentionnel de l'auteur. Retourne uniquement le texte corrigé, sans explication.\n\nTexte :\n${text}`;
    }
    const toneMap = {
      formel:        "en adoptant un registre formel",
      professionnel: "en adoptant un registre professionnel",
      simple:        "en simplifiant le langage pour qu'il soit accessible à tous"
    };
    if (currentTone === "neutre") {
      return `Corrige le texte suivant : orthographe, grammaire, conjugaison, accords et cohérence sémantique (ex: "je n'est pas" → "je n'ai pas"). Ne reformule pas les phrases, ne change pas le style ni le vocabulaire intentionnel de l'auteur. Retourne uniquement le texte corrigé, sans explication.\n\nTexte :\n${text}`;
    }
    return `Corrige les fautes d'orthographe, de grammaire et de ponctuation dans le texte suivant, puis adapte-le ${toneMap[currentTone]}. Retourne uniquement le texte corrigé, sans explication.\n\nTexte :\n${text}`;
  }
}

// ── UI helpers ────────────────────────────────────────────────────────

function setLoading(loading) {
  runBtn.disabled = loading;
  if (loading) {
    document.getElementById("runBtnIcon").textContent = "";
    runBtnLabel.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px"><span class="spinner"></span> Traitement…</span>`;
  } else {
    document.getElementById("runBtnIcon").textContent = "✦";
    runBtnLabel.textContent = currentTab === "translate" ? "Traduire" : "Corriger";
  }
}

function showLoadingResult() {
  resultWrap.classList.add("visible");
  resultBox.className = "result-box loading";
  resultBox.innerHTML = `<span class="spinner"></span><span>Génération en cours…</span>`;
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

// ── Copy result ───────────────────────────────────────────────────────

copyBtn.addEventListener("click", async () => {
  const text = resultBox.textContent;
  if (!text || resultBox.classList.contains("loading")) return;
  await navigator.clipboard.writeText(text);
  copyLabel.textContent = "Copié !";
  copyBtn.classList.add("copied");
  setTimeout(() => {
    copyLabel.textContent = "Copier";
    copyBtn.classList.remove("copied");
  }, 1800);
});
