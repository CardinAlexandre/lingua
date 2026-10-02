// options.js

const langAInput  = document.getElementById("langAInput");
const langBInput  = document.getElementById("langBInput");
const apiKeyInput = document.getElementById("apiKeyInput");
const toggleKey   = document.getElementById("toggleKey");
const saveBtn     = document.getElementById("saveBtn");
const resetBtn    = document.getElementById("resetBtn");
const statusMsg   = document.getElementById("statusMsg");

langAInput.innerHTML = linguaLangOptionsHtml("Français");
langBInput.innerHTML = linguaLangOptionsHtml("Anglais");

chrome.storage.sync.get(["contextMenuLangA", "contextMenuLangB", "groqApiKey"], (data) => {
  langAInput.value  = linguaNormalizeLang(data.contextMenuLangA) || "Français";
  langBInput.value  = linguaNormalizeLang(data.contextMenuLangB) || "Anglais";
  if (data.groqApiKey) apiKeyInput.value = data.groqApiKey;
});

toggleKey.addEventListener("click", () => {
  const isHidden = apiKeyInput.type === "password";
  apiKeyInput.type = isHidden ? "text" : "password";
  toggleKey.textContent = isHidden ? "🙈" : "👁";
});

saveBtn.addEventListener("click", async () => {
  const key = apiKeyInput.value.trim();
  if (!key) {
    showStatus("⚠ Clé API manquante.", "error");
    return;
  }
  if (langAInput.value === langBInput.value) {
    showStatus("⚠ Choisissez deux langues différentes.", "error");
    return;
  }
  await chrome.storage.sync.set({
    contextMenuLangA: langAInput.value,
    contextMenuLangB: langBInput.value,
    groqApiKey: key,
  });
  showStatus("✓ Configuration enregistrée.", "success");
});

resetBtn.addEventListener("click", async () => {
  if (!confirm("Réinitialiser la configuration ? Cette action est irréversible.")) return;
  await chrome.storage.sync.clear();
  langAInput.value  = "Français";
  langBInput.value  = "Anglais";
  apiKeyInput.value = "";
  showStatus("✓ Configuration réinitialisée.", "success");
});

function showStatus(msg, type) {
  statusMsg.textContent = msg;
  statusMsg.className = `status ${type}`;
  setTimeout(() => {
    statusMsg.textContent = "";
    statusMsg.className = "status";
  }, 3500);
}
