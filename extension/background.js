// background.js — Service Worker

const BACKEND_URL = "https://lingua-api.example.com";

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

  port.onMessage.addListener(async ({ prompt }) => {
    const cached = responseCache.get(prompt);
    if (cached) {
      try { port.postMessage({ chunk: cached }); port.postMessage({ done: true }); } catch {}
      return;
    }

    const settings = await chrome.storage.sync.get(["apiMode", "directApiKey", "directProvider", "deployType", "selfHostedUrl"]);

    let fullText = "";
    const onChunk = (chunk) => {
      fullText += chunk;
      try { port.postMessage({ chunk }); } catch {}
    };

    try {
      await dispatchStream(settings, prompt, onChunk);
      responseCache.set(prompt, fullText);
      if (responseCache.size > 50) responseCache.delete(responseCache.keys().next().value);
      try { port.postMessage({ done: true }); } catch {}
    } catch (err) {
      try { port.postMessage({ error: err.message }); } catch {}
    }
  });
});

// ── Routage du streaming ───────────────────────────────────────────────────────

async function dispatchStream(settings, prompt, onChunk) {
  if (!settings.apiMode || settings.apiMode === "backend") {
    // Le backend ne supporte pas le streaming — réponse unique simulée
    const text = await callBackendAPI(prompt);
    onChunk(text);
    return;
  }

  if (settings.deployType === "selfhosted") {
    return streamOpenAICompat(
      `${settings.selfHostedUrl}/chat/completions`,
      settings.directApiKey || "",
      "default",
      prompt,
      onChunk
    );
  }

  const provider = settings.directProvider || "groq";

  if (provider === "gemini") return streamGemini(settings.directApiKey, prompt, onChunk);

  const urlMap = {
    openai:  "https://api.openai.com/v1/chat/completions",
    mistral: "https://api.mistral.ai/v1/chat/completions",
    groq:    "https://api.groq.com/openai/v1/chat/completions",
  };
  const modelMap = {
    openai:  "gpt-4o-mini",
    mistral: "mistral-small-latest",
    groq:    "llama-3.3-70b-versatile",
  };
  return streamOpenAICompat(
    urlMap[provider]  || urlMap.groq,
    settings.directApiKey,
    modelMap[provider] || modelMap.groq,
    prompt,
    onChunk
  );
}

// ── Implémentations SSE ────────────────────────────────────────────────────────

async function streamOpenAICompat(url, apiKey, model, prompt, onChunk) {
  if (!apiKey) throw new Error("Clé API non configurée");
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({ model, max_tokens: 1024, stream: true, messages: [{ role: "user", content: prompt }] })
  });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e?.error?.message || `Erreur (${res.status})`); }
  await consumeSSE(res, (data) => {
    if (data === "[DONE]") return;
    try { const c = JSON.parse(data).choices?.[0]?.delta?.content; if (c) onChunk(c); } catch {}
  });
}

async function streamGemini(apiKey, prompt, onChunk) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?key=${apiKey}&alt=sse`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 1024 } })
    }
  );
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e?.error?.message || `Erreur Gemini (${res.status})`); }
  await consumeSSE(res, (data) => {
    try { const t = JSON.parse(data).candidates?.[0]?.content?.parts?.[0]?.text; if (t) onChunk(t); } catch {}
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

// ── Fallbacks non-streaming ────────────────────────────────────────────────────

async function callBackendAPI(prompt) {
  const res = await fetch(`${BACKEND_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt })
  });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e?.error || `Erreur backend (${res.status})`); }
  const d = await res.json();
  if (!d.success) throw new Error(d.error || "Erreur inconnue du backend");
  return d.text;
}

async function callSelfHosted(baseUrl, apiKey, prompt) {
  if (!baseUrl) throw new Error("URL du modèle non configurée");
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST", headers,
    body: JSON.stringify({ model: "default", max_tokens: 1024, messages: [{ role: "user", content: prompt }] })
  });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e?.error?.message || `Erreur (${res.status})`); }
  const d = await res.json();
  return d.choices?.[0]?.message?.content || "";
}

async function callDirectAPI(apiKey, provider, prompt) {
  if (!apiKey) throw new Error("Clé API non configurée");
  if (provider === "gemini") {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 1024 } })
    });
    if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e?.error?.message || `Erreur Gemini (${res.status})`); }
    const d = await res.json();
    return d.candidates?.[0]?.content?.parts?.[0]?.text || "";
  }
  const urlMap   = { openai: "https://api.openai.com/v1/chat/completions", mistral: "https://api.mistral.ai/v1/chat/completions", groq: "https://api.groq.com/openai/v1/chat/completions" };
  const modelMap = { openai: "gpt-4o-mini", mistral: "mistral-small-latest", groq: "llama-3.3-70b-versatile" };
  const res = await fetch(urlMap[provider] || urlMap.groq, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({ model: modelMap[provider] || modelMap.groq, max_tokens: 1024, messages: [{ role: "user", content: prompt }] })
  });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e?.error?.message || `Erreur API (${res.status})`); }
  const d = await res.json();
  return d.choices?.[0]?.message?.content || "";
}
