// options.js

const langAInput  = document.getElementById("langAInput");
const langBInput  = document.getElementById("langBInput");
const apiKeyInput = document.getElementById("apiKeyInput");
const toggleKey   = document.getElementById("toggleKey");
const saveBtn     = document.getElementById("saveBtn");
const resetBtn    = document.getElementById("resetBtn");
const statusMsg   = document.getElementById("statusMsg");
const testKeyBtn  = document.getElementById("testKeyBtn");
const keyStatus   = document.getElementById("keyStatus");
const floatingToggle = document.getElementById("floatingToggle");
const liveToggle     = document.getElementById("liveToggle");
const siteList       = document.getElementById("siteList");
const siteEmpty      = document.getElementById("siteEmpty");
const savedHint      = document.getElementById("savedHint");

langAInput.innerHTML = linguaLangOptionsHtml("Français");
langBInput.innerHTML = linguaLangOptionsHtml("Anglais");

chrome.storage.sync.get(["contextMenuLangA", "contextMenuLangB"], (data) => {
  langAInput.value  = linguaNormalizeLang(data.contextMenuLangA) || "Français";
  langBInput.value  = linguaNormalizeLang(data.contextMenuLangB) || "Anglais";
});
linguaGetApiKey().then((key) => { if (key) apiKeyInput.value = key; });

// ── Comportement (enregistré immédiatement) ───────────────────────────────────

async function loadBehavior() {
  const s = await linguaGetSettings();
  floatingToggle.checked = s.floatingButton;
  liveToggle.checked = s.liveTranslate;
  renderSites(s.floatingDisabledSites);
}
loadBehavior();

floatingToggle.addEventListener("change", () => saveSetting({ floatingButton: floatingToggle.checked }));
liveToggle.addEventListener("change", () => saveSetting({ liveTranslate: liveToggle.checked }));

function renderSites(sites) {
  siteEmpty.hidden = sites.length > 0;
  siteList.innerHTML = sites.map((site) => `
    <li><span>${linguaEscape(site)}</span><button data-site="${linguaEscape(site)}">Réactiver</button></li>
  `).join("");
  siteList.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const { floatingDisabledSites } = await linguaGetSettings();
      const next = floatingDisabledSites.filter((s) => s !== btn.dataset.site);
      await saveSetting({ floatingDisabledSites: next });
      renderSites(next);
    });
  });
}

let savedHintTimer = null;
async function saveSetting(values) {
  await chrome.storage.sync.set(values);
  savedHint.textContent = "✓ Enregistré";
  clearTimeout(savedHintTimer);
  savedHintTimer = setTimeout(() => { savedHint.textContent = ""; }, 1500);
}

// ── Clé API ───────────────────────────────────────────────────────────────────

testKeyBtn.addEventListener("click", async () => {
  const key = apiKeyInput.value.trim();
  if (!key) { setKeyStatus("Saisissez une clé.", "error"); return; }
  testKeyBtn.disabled = true;
  setKeyStatus("Vérification…", "");
  const result = await chrome.runtime.sendMessage({ type: "TEST_KEY", key });
  testKeyBtn.disabled = false;
  setKeyStatus(result?.ok ? "✓ Clé valide." : `⚠ ${result?.error || "Clé invalide."}`, result?.ok ? "success" : "error");
});

function setKeyStatus(msg, type) {
  keyStatus.textContent = msg;
  keyStatus.className = `key-status ${type}`;
}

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
  });
  await linguaSetApiKey(key);
  showStatus("✓ Configuration enregistrée.", "success");
});

resetBtn.addEventListener("click", async () => {
  if (!confirm("Réinitialiser la configuration ? Cette action est irréversible.")) return;
  await chrome.storage.sync.clear();
  await linguaClearApiKey();
  langAInput.value  = "Français";
  langBInput.value  = "Anglais";
  apiKeyInput.value = "";
  loadBehavior();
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
