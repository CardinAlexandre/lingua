// options.js

const apiKeyInput     = document.getElementById("apiKeyInput");
const saveBtn         = document.getElementById("saveBtn");
const statusMsg       = document.getElementById("statusMsg");
const keyStatus       = document.getElementById("keyStatus");
const toggleVis       = document.getElementById("toggleVis");
const modeBackend     = document.getElementById("modeBackend");
const modeDirect      = document.getElementById("modeDirect");
const BACKEND_URL = "https://lingua-api.example.com";
const apiKeyField     = apiKeyInput.closest(".field");
const infoBoxDirect   = document.getElementById("infoBoxDirect");
const infoBoxBackend  = document.getElementById("infoBoxBackend");
const langAInput      = document.getElementById("langAInput");
const langBInput      = document.getElementById("langBInput");
const providerSelect       = document.getElementById("providerSelect");
const providerHint         = document.getElementById("providerHint");
const deployPublic         = document.getElementById("deployPublic");
const deploySelfHosted     = document.getElementById("deploySelfHosted");
const selfHostedUrlField   = document.getElementById("selfHostedUrlField");
const selfHostedUrl        = document.getElementById("selfHostedUrl");
const publicProviderSection= document.getElementById("publicProviderSection");
const keyOptionalLabel     = document.getElementById("keyOptionalLabel");

const PROVIDER_META = {
  groq:      { placeholder: "gsk_…",         hint: "🔑 Obtenez votre clé sur <a href='https://console.groq.com/keys' target='_blank'>console.groq.com</a>" },
  gemini:    { placeholder: "AIza…",          hint: "🔑 Obtenez votre clé sur <a href='https://aistudio.google.com/apikey' target='_blank'>aistudio.google.com</a>" },
  mistral:   { placeholder: "…",              hint: "🔑 Obtenez votre clé sur <a href='https://console.mistral.ai/api-keys' target='_blank'>console.mistral.ai</a>" },
  openai:    { placeholder: "sk-…",           hint: "🔑 Obtenez votre clé sur <a href='https://platform.openai.com/api-keys' target='_blank'>platform.openai.com</a>" },
};

function updateProviderUI() {
  const meta = PROVIDER_META[providerSelect.value];
  apiKeyInput.placeholder = meta.placeholder;
  providerHint.innerHTML  = meta.hint;
}

function updateDeployUI() {
  const isSelfHosted = deploySelfHosted.checked;
  selfHostedUrlField.style.display    = isSelfHosted ? "block" : "none";
  publicProviderSection.style.display = isSelfHosted ? "none" : "block";
  keyOptionalLabel.textContent        = isSelfHosted ? "(optionnel)" : "";

  // Auto-hébergé impose le mode Appel direct
  if (isSelfHosted) {
    modeDirect.checked = true;
    modeBackend.disabled = true;
    modeBackend.closest(".mode-option").style.opacity = "0.4";
    modeBackend.closest(".mode-option").style.pointerEvents = "none";
    apiKeyInput.placeholder = "Clé API si votre instance est protégée";
    providerHint.innerHTML  = "";
  } else {
    modeBackend.disabled = false;
    modeBackend.closest(".mode-option").style.opacity = "";
    modeBackend.closest(".mode-option").style.pointerEvents = "";
    updateProviderUI();
  }

  updateModeUI();
}

providerSelect.addEventListener("change", updateProviderUI);
deployPublic.addEventListener("change", updateDeployUI);
deploySelfHosted.addEventListener("change", updateDeployUI);

// Charger les paramètres existants
chrome.storage.sync.get(["directApiKey", "directProvider", "deployType", "selfHostedUrl", "apiMode", "backendUrl", "contextMenuLangA", "contextMenuLangB"], async (data) => {
  const key = data.directApiKey || "";
  if (key) { apiKeyInput.value = key; setKeyStatus(true); }
  if (data.directProvider) providerSelect.value = data.directProvider;
  if (data.selfHostedUrl) selfHostedUrl.value = data.selfHostedUrl;
  if (data.deployType === "selfhosted") deploySelfHosted.checked = true;
  updateDeployUI();

  const mode = data.apiMode || "backend";
  if (mode === "backend") {
    modeBackend.checked = true;
  } else {
    modeDirect.checked = true;
  }

  await chrome.storage.sync.set({ backendUrl: BACKEND_URL });

  if (data.contextMenuLangA) langAInput.value = data.contextMenuLangA;
  if (data.contextMenuLangB) langBInput.value = data.contextMenuLangB;

  updateModeUI();
});

// Toggle visibilité
toggleVis.addEventListener("click", () => {
  const isPassword = apiKeyInput.type === "password";
  apiKeyInput.type = isPassword ? "text" : "password";
  toggleVis.textContent = isPassword ? "🙈" : "👁";
});

// Switch mode
modeBackend.addEventListener("change", updateModeUI);
modeDirect.addEventListener("change", updateModeUI);

function updateModeUI() {
  const isBackend = modeBackend.checked;
  apiKeyField.classList.toggle("hidden", isBackend);
  infoBoxDirect.style.display = isBackend ? "none" : "block";
  infoBoxBackend.style.display = isBackend ? "block" : "none";
}

// Sauvegarde
saveBtn.addEventListener("click", async () => {
  const mode = modeBackend.checked ? "backend" : "direct";

  if (mode === "backend") {
    await chrome.storage.sync.set({ apiMode: mode, backendUrl: BACKEND_URL });
    showStatus("✓ Configuration backend enregistrée.", "success");
  } else {
    const key = apiKeyInput.value.trim();

    if (!key) {
      showStatus("Veuillez saisir une clé API.", "error");
      return;
    }

    const deployType = deploySelfHosted.checked ? "selfhosted" : "public";
    const hostUrl    = selfHostedUrl.value.trim().replace(/\/$/, "");

    if (deployType === "selfhosted" && !hostUrl) {
      showStatus("Veuillez saisir l'URL de votre modèle.", "error");
      return;
    }

    await chrome.storage.sync.set({
      apiMode: mode,
      directApiKey: key,
      directProvider: providerSelect.value,
      deployType,
      selfHostedUrl: hostUrl
    });
    setKeyStatus(!!key);
    showStatus("✓ Configuration enregistrée avec succès.", "success");
  }

  await chrome.storage.sync.set({
    contextMenuLangA: langAInput.value,
    contextMenuLangB: langBInput.value
  });
});

apiKeyInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") saveBtn.click();
});

document.getElementById("resetBtn").addEventListener("click", async () => {
  if (!confirm("Réinitialiser toute la configuration ? Cette action est irréversible.")) return;
  await chrome.storage.sync.clear();
  apiKeyInput.value = "";
  selfHostedUrl.value = "";
  providerSelect.value = "groq";
  deployPublic.checked = true;
  modeBackend.checked = true;
  langAInput.value = "Français";
  langBInput.value = "Anglais";
  setKeyStatus(false);
  updateDeployUI();
  showStatus("✓ Configuration réinitialisée.", "success");
});

function setKeyStatus(saved) {
  keyStatus.textContent = saved ? "● Configurée" : "● Non configurée";
  keyStatus.className = `key-status ${saved ? "saved" : "missing"}`;
}

function showStatus(msg, type) {
  statusMsg.textContent = msg;
  statusMsg.className = `status ${type}`;
  setTimeout(() => {
    statusMsg.textContent = "";
    statusMsg.className = "status";
  }, 3500);
}
