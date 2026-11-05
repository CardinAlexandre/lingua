// app.js — Ce qui est propre à l'application web : paramètres, installation, mode hors ligne.
// Le reste de l'interface (onglets, traitement, chat, historique) est géré par extension/popup.js.

// ── Paramètres (affichés via #settings pour que le bouton retour du téléphone les ferme) ─────

const settingsView      = document.getElementById("settings");
const settingsKey       = document.getElementById("settingsKey");
const settingsKeyToggle = document.getElementById("settingsKeyToggle");
const settingsLangA     = document.getElementById("settingsLangA");
const settingsLangB     = document.getElementById("settingsLangB");
const settingsLive      = document.getElementById("settingsLive");
const settingsSave      = document.getElementById("settingsSave");
const settingsStatus    = document.getElementById("settingsStatus");

let reloadOnClose = false;
let hiddenByKeyless = false; // onboarding affiché derrière les paramètres

async function openSettings() {
  const { groqApiKey } = await chrome.storage.sync.get("groqApiKey");
  const { liveTranslate } = await linguaGetSettings();
  const [langA, langB] = await linguaGetPair();

  settingsKey.value = groqApiKey || "";
  settingsLangA.innerHTML = linguaLangOptionsHtml(langA);
  settingsLangB.innerHTML = linguaLangOptionsHtml(langB);
  settingsLive.checked = liveTranslate;
  setSettingsStatus("", "");

  hiddenByKeyless = !onboarding.classList.contains("hidden");
  onboarding.classList.add("hidden");
  document.getElementById("mainUi").classList.add("hidden");
  settingsView.classList.remove("hidden");
  window.scrollTo(0, 0);
}

function closeSettings() {
  settingsView.classList.add("hidden");
  if (hiddenByKeyless) onboarding.classList.remove("hidden");
  else document.getElementById("mainUi").classList.remove("hidden");
  // popup.js lit les réglages au démarrage
  if (reloadOnClose) location.reload();
}

function syncSettingsWithHash() {
  if (location.hash === "#settings") openSettings();
  else if (!settingsView.classList.contains("hidden")) closeSettings();
}

window.addEventListener("hashchange", syncSettingsWithHash);

// Rechargement alors que les paramètres étaient ouverts : on repart de l'écran principal
if (location.hash) history.replaceState(null, "", location.pathname);

document.getElementById("settingsClose").addEventListener("click", () => history.back());

settingsKeyToggle.addEventListener("click", () => {
  const reveal = settingsKey.type === "password";
  settingsKey.type = reveal ? "text" : "password";
  settingsKeyToggle.textContent = reveal ? "🙈" : "👁";
});

settingsSave.addEventListener("click", async () => {
  const key = settingsKey.value.trim();
  if (!key) { setSettingsStatus("Collez votre clé API.", "error"); return; }
  if (settingsLangA.value === settingsLangB.value) {
    setSettingsStatus("Choisissez deux langues différentes.", "error");
    return;
  }

  settingsSave.disabled = true;
  setSettingsStatus("Vérification de la clé…", "");
  const result = await testApiKey(key);
  settingsSave.disabled = false;
  if (!result.ok) { setSettingsStatus(result.error, "error"); return; }

  await chrome.storage.sync.set({
    groqApiKey: key,
    contextMenuLangA: settingsLangA.value,
    contextMenuLangB: settingsLangB.value,
    liveTranslate: settingsLive.checked,
  });
  reloadOnClose = true;
  history.back();
});

function setSettingsStatus(message, type) {
  settingsStatus.textContent = message;
  settingsStatus.className = `settings-status ${type}`;
}

// ── Installation ──────────────────────────────────────────────────────────────

const installBtn = document.getElementById("installBtn");
let installPrompt = null;

// Le navigateur signale que le site est installable : on propose un bouton direct
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  installBtn.classList.remove("hidden");
});

installBtn.addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  installBtn.classList.add("hidden");
});

window.addEventListener("appinstalled", () => installBtn.classList.add("hidden"));

if (matchMedia("(display-mode: standalone)").matches) {
  document.getElementById("installHelp").classList.add("hidden");
}

// ── Mode hors ligne ───────────────────────────────────────────────────────────

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js");
}
