// background.js — Service Worker

const GROQ_URL        = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models";

// Ordre de préférence : le premier disponible est utilisé, les suivants servent de repli
const MODEL_PRIORITY = [
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
];

// Modèles non conversationnels à ignorer dans la liste renvoyée par Groq
const NON_CHAT_MODEL = /whisper|tts|guard|safeguard|compound|orpheus|playai/i;

const MODELS_CACHE_TTL = 60 * 60 * 1000; // 1 h

// Modèles temporairement écartés (quota épuisé) : model -> timestamp de fin
const modelCooldown = new Map();

// Cache en mémoire — vit tant que le service worker est actif
const responseCache = new Map();

// Erreur typée pour que l'interface propose la bonne action (paramètres, réessayer)
class LinguaError extends Error {
  constructor(message, code, retryAfter) {
    super(message);
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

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
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["shared.js", "content.js"] })
      .then(() => chrome.tabs.sendMessage(tab.id, { type, text: info.selectionText }))
      .catch(() => {});
  });
});

// ── Streaming via port (popup + content script) ────────────────────────────────

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "lingua-stream") return;

  // Popup fermé ou overlay retiré : on coupe la requête pour ne pas consommer de tokens
  const controller = new AbortController();
  port.onDisconnect.addListener(() => controller.abort());

  const send = (msg) => { try { port.postMessage(msg); } catch {} };

  port.onMessage.addListener(async ({ messages, noCache }) => {
    const cacheKey = noCache ? null : JSON.stringify(messages);

    if (cacheKey) {
      const cached = responseCache.get(cacheKey);
      if (cached) {
        send({ chunk: cached });
        send({ done: true });
        return;
      }
    }

    let fullText = "";
    const onChunk = (chunk) => {
      fullText += chunk;
      send({ chunk });
    };

    try {
      const { truncated } = await streamGroq(messages, onChunk, controller.signal);
      if (truncated) {
        send({ truncated: true });
      } else if (cacheKey) {
        responseCache.set(cacheKey, fullText);
        if (responseCache.size > 50) responseCache.delete(responseCache.keys().next().value);
      }
      send({ done: true });
    } catch (err) {
      if (err.name === "AbortError") return;
      send({ error: err.message, errorCode: err.code || "unknown", retryAfter: err.retryAfter });
    }
  });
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

async function testApiKey(key) {
  try {
    const res = await fetch(GROQ_MODELS_URL, { headers: { "Authorization": `Bearer ${key}` } });
    if (res.ok) {
      // Clé valide : on profite de la réponse pour rafraîchir la liste des modèles
      const { data } = await res.json();
      const ids = (data || []).filter((m) => m.active !== false).map((m) => m.id);
      await chrome.storage.local.set({ groqModelsCache: { ids, fetchedAt: Date.now() } });
      return { ok: true };
    }
    if (res.status === 401 || res.status === 403) return { ok: false, error: "Clé refusée par Groq." };
    return { ok: false, error: `Groq a répondu avec une erreur (${res.status}).` };
  } catch {
    return { ok: false, error: "Impossible de joindre Groq. Vérifiez votre connexion." };
  }
}

// ── Groq streaming ─────────────────────────────────────────────────────────────

async function streamGroq(messages, onChunk, signal) {
  const { groqApiKey } = await chrome.storage.sync.get("groqApiKey");
  if (!groqApiKey) throw new LinguaError("Aucune clé API configurée.", "no_key");

  const candidates = await getCandidateModels(groqApiKey);
  let lastError = null;
  let minRetryAfter = Infinity;

  for (const model of candidates) {
    let res;
    try {
      res = await fetch(GROQ_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${groqApiKey}`
        },
        body: JSON.stringify(buildBody(model, messages)),
        signal
      });
    } catch (err) {
      if (err.name === "AbortError") throw err;
      throw new LinguaError("Impossible de joindre Groq. Vérifiez votre connexion.", "network");
    }

    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      lastError = new LinguaError(e?.error?.message || `Erreur Groq (${res.status})`, "unknown");

      if (res.status === 401 || res.status === 403) {
        throw new LinguaError("Clé API refusée par Groq. Vérifiez-la dans les paramètres.", "auth");
      }
      if (res.status === 429) {
        // Quota épuisé : on écarte ce modèle jusqu'à la fin du délai indiqué
        const retryAfter = parseFloat(res.headers.get("retry-after")) || 60;
        modelCooldown.set(model, Date.now() + retryAfter * 1000);
        minRetryAfter = Math.min(minRetryAfter, retryAfter);
        lastError = new LinguaError(
          `Quota Groq atteint. Réessayez dans ${formatDelay(retryAfter)}.`, "rate_limit", Math.ceil(retryAfter)
        );
        continue;
      }
      if (isModelUnavailable(res.status, e)) {
        // Modèle retiré ou inconnu : on force le rafraîchissement de la liste
        await chrome.storage.local.remove("groqModelsCache");
        continue;
      }
      throw lastError;
    }

    let truncated = false;
    await consumeSSE(res, (data) => {
      if (data === "[DONE]") return;
      try {
        const choice = JSON.parse(data).choices?.[0];
        if (choice?.delta?.content) onChunk(choice.delta.content);
        if (choice?.finish_reason === "length") truncated = true;
      } catch {}
    });
    return { truncated };
  }

  if (lastError?.code === "rate_limit" && minRetryAfter < Infinity) {
    throw new LinguaError(
      `Quota Groq atteint sur tous les modèles. Réessayez dans ${formatDelay(minRetryAfter)}.`, "rate_limit", Math.ceil(minRetryAfter)
    );
  }
  throw lastError || new LinguaError("Aucun modèle Groq disponible pour le moment.", "unknown");
}

function formatDelay(seconds) {
  if (seconds < 90) return `${Math.ceil(seconds)} s`;
  if (seconds < 5400) return `${Math.ceil(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
}

function buildBody(model, messages) {
  const body = { model, max_tokens: 4096, stream: true, messages };
  // Les modèles GPT-OSS raisonnent avant de répondre : effort réduit pour garder la vitesse
  if (model.startsWith("openai/gpt-oss")) body.reasoning_effort = "low";
  return body;
}

function isModelUnavailable(status, e) {
  const code = e?.error?.code || "";
  if (code === "model_not_found" || code === "model_decommissioned") return true;
  return status === 404 || (status === 400 && /model/i.test(e?.error?.message || ""));
}

// Modèles prioritaires disponibles, puis tout autre modèle de chat proposé par Groq
async function getCandidateModels(apiKey) {
  const available = await getAvailableModels(apiKey);
  const now = Date.now();
  const notCooling = (m) => !(modelCooldown.get(m) > now);

  let ordered;
  if (available) {
    const preferred = MODEL_PRIORITY.filter((m) => available.includes(m));
    const others = available.filter((m) => !MODEL_PRIORITY.includes(m) && !NON_CHAT_MODEL.test(m));
    ordered = [...preferred, ...others];
  } else {
    ordered = [...MODEL_PRIORITY];
  }

  const ready = ordered.filter(notCooling);
  // Si tous sont en pause, on retente quand même le meilleur plutôt que d'échouer d'office
  return ready.length ? ready : ordered.slice(0, 1);
}

async function getAvailableModels(apiKey) {
  const { groqModelsCache } = await chrome.storage.local.get("groqModelsCache");
  if (groqModelsCache && Date.now() - groqModelsCache.fetchedAt < MODELS_CACHE_TTL) {
    return groqModelsCache.ids;
  }
  try {
    const res = await fetch(GROQ_MODELS_URL, { headers: { "Authorization": `Bearer ${apiKey}` } });
    if (!res.ok) return null;
    const { data } = await res.json();
    const ids = (data || []).filter((m) => m.active !== false).map((m) => m.id);
    await chrome.storage.local.set({ groqModelsCache: { ids, fetchedAt: Date.now() } });
    return ids;
  } catch {
    return null;
  }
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
