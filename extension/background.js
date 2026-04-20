// background.js — Service Worker

// Création du menu contextuel au démarrage
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "lingua-translate",
    title: "🌐 Traduire avec Lingua",
    contexts: ["selection"]
  });
  chrome.contextMenus.create({
    id: "lingua-correct",
    title: "✏️ Corriger avec Lingua",
    contexts: ["selection"]
  });
});

// Gestion du clic sur le menu contextuel
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!info.selectionText) return;

  if (info.menuItemId === "lingua-correct") {
    chrome.tabs.sendMessage(tab.id, { type: "CORRECT_INLINE", text: info.selectionText });
  } else {
    chrome.tabs.sendMessage(tab.id, { type: "TRANSLATE_INLINE", text: info.selectionText });
  }
});

// Écoute des messages du popup pour appeler l'API d'IA
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "CALL_AI") {
    handleAiCall(message.prompt)
      .then(result => sendResponse({ success: true, text: result }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // Indique une réponse asynchrone
  }
});

const BACKEND_URL = "https://lingua-api.example.com";

async function handleAiCall(prompt) {
  const { apiMode, directApiKey, directProvider, deployType, selfHostedUrl } =
    await chrome.storage.sync.get(["apiMode", "directApiKey", "directProvider", "deployType", "selfHostedUrl"]);

  if (!apiMode || apiMode === "backend") {
    return callBackendAPI(BACKEND_URL, prompt);
  } else if (deployType === "selfhosted") {
    return callSelfHosted(selfHostedUrl, directApiKey, prompt);
  } else {
    return callDirectAPI(directApiKey, directProvider || "groq", prompt);
  }
}

async function callSelfHosted(baseUrl, apiKey, prompt) {
  if (!baseUrl) throw new Error("URL du modèle non configurée");
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ model: "default", max_tokens: 1024, messages: [{ role: "user", content: prompt }] })
  });
  if (!response.ok) { const e = await response.json().catch(() => ({})); throw new Error(e?.error?.message || `Erreur (${response.status})`); }
  const d = await response.json();
  return d.choices?.[0]?.message?.content || "";
}

async function callBackendAPI(backendUrl, prompt) {
  if (!backendUrl) {
    throw new Error("URL du backend non configurée");
  }

  const response = await fetch(`${backendUrl}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ prompt })
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err?.error || `Erreur backend (${response.status})`);
  }

  const data = await response.json();
  if (!data.success) {
    throw new Error(data.error || "Erreur inconnue du backend");
  }
  return data.text;
}

async function callDirectAPI(apiKey, provider, prompt) {
  if (!apiKey) throw new Error("Clé API non configurée");

  let response;

  if (provider === "gemini") {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 1024 } })
    });
    if (!response.ok) { const e = await response.json().catch(() => ({})); throw new Error(e?.error?.message || `Erreur Gemini (${response.status})`); }
    const d = await response.json();
    return d.candidates?.[0]?.content?.parts?.[0]?.text || "";
  }

  // Groq, OpenAI, Mistral (compatibles OpenAI)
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
  const url   = urlMap[provider]   || urlMap.groq;
  const model = modelMap[provider] || modelMap.groq;

  response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({ model, max_tokens: 1024, messages: [{ role: "user", content: prompt }] })
  });
  if (!response.ok) { const e = await response.json().catch(() => ({})); throw new Error(e?.error?.message || `Erreur API (${response.status})`); }
  const d = await response.json();
  return d.choices?.[0]?.message?.content || "";
}
