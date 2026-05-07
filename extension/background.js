// background.js — Service Worker

const GROQ_URL   = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "llama-3.3-70b-versatile";

// Cache en mémoire — vit tant que le service worker est actif
const responseCache = new Map();

// ── Menu contextuel ────────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(() => {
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
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] })
      .then(() => chrome.tabs.sendMessage(tab.id, { type, text: info.selectionText }))
      .catch(() => {});
  });
});

// ── Streaming via port (popup + content script) ────────────────────────────────

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "lingua-stream") return;

  port.onMessage.addListener(async ({ prompt, messages, noCache }) => {
    const cacheKey = !noCache && prompt ? prompt : null;

    if (cacheKey) {
      const cached = responseCache.get(cacheKey);
      if (cached) {
        try { port.postMessage({ chunk: cached }); port.postMessage({ done: true }); } catch {}
        return;
      }
    }

    const msgs = messages || [{ role: "user", content: prompt }];
    let fullText = "";
    const onChunk = (chunk) => {
      fullText += chunk;
      try { port.postMessage({ chunk }); } catch {}
    };

    try {
      await streamGroq(msgs, onChunk);
      if (cacheKey) {
        responseCache.set(cacheKey, fullText);
        if (responseCache.size > 50) responseCache.delete(responseCache.keys().next().value);
      }
      try { port.postMessage({ done: true }); } catch {}
    } catch (err) {
      try { port.postMessage({ error: err.message }); } catch {}
    }
  });
});

// ── Groq streaming ─────────────────────────────────────────────────────────────

async function streamGroq(messages, onChunk) {
  const { groqApiKey } = await chrome.storage.sync.get("groqApiKey");
  if (!groqApiKey) throw new Error("Aucune clé API configurée. Ouvrez les paramètres pour en ajouter une.");

  const res = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${groqApiKey}`
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      max_tokens: 1024,
      stream: true,
      messages
    })
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new Error(e?.error?.message || `Erreur Groq (${res.status})`);
  }
  await consumeSSE(res, (data) => {
    if (data === "[DONE]") return;
    try { const c = JSON.parse(data).choices?.[0]?.delta?.content; if (c) onChunk(c); } catch {}
  });
}

async function consumeSSE(res, onData) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.startsWith("data: ")) onData(line.slice(6).trim());
    }
  }
}
