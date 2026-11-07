// background.js — Service Worker

importScripts("api-key.js", "groq.js");

// ── Menu contextuel ────────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(() => {
  linguaGetApiKey(); // déplace une clé enregistrée par une ancienne version
  chrome.contextMenus.create({ id: "lingua-translate", title: "🌐 Traduire avec Lingua",   contexts: ["selection"] });
  chrome.contextMenus.create({ id: "lingua-correct",   title: "✏️ Corriger avec Lingua",   contexts: ["selection"] });
  chrome.contextMenus.create({ id: "lingua-rewrite",   title: "✦ Reformuler avec Lingua",  contexts: ["selection"] });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!info.selectionText || !tab?.id) return;

  const typeMap = {
    "lingua-translate": "TRANSLATE_INLINE",
    "lingua-correct":   "CORRECT_INLINE",
    "lingua-rewrite":   "REWRITE_INLINE",
  };
  const type = typeMap[info.menuItemId];
  if (!type) return;

  chrome.tabs.sendMessage(tab.id, { type, text: info.selectionText }).catch(() => {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["shared.js", "content.js"] })
      .then(() => chrome.tabs.sendMessage(tab.id, { type, text: info.selectionText }))
      .catch(() => {});
  });
});

// ── Streaming via port (popup + content script) ────────────────────────────────

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "lingua-stream") serveStreamPort(port);
});

// ── Messages ponctuels ────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "OPEN_OPTIONS") {
    chrome.runtime.openOptionsPage();
    return;
  }
  if (message.type === "TEST_KEY") {
    testApiKey(message.key).then(sendResponse);
    return true; // réponse asynchrone
  }
});
