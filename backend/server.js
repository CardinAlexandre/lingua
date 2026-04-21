require("dotenv").config();
const express = require("express");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 3000;

// Vérification de la clé API au démarrage
if (!process.env.GROQ_API_KEY) {
  console.error("ERREUR: GROQ_API_KEY manquante dans le fichier .env");
  process.exit(1);
}

// Configuration CORS pour accepter les requêtes de l'extension
app.use(cors({
  origin: (origin, callback) => {
    // Autoriser les extensions Chrome (chrome-extension://...)
    // et les origines personnalisées si configurées
    const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(",").map(o => o.trim()) || [];

    if (!origin || origin.startsWith("chrome-extension://") || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error("Non autorisé par CORS"));
    }
  }
}));

app.use(express.json());

// Stockage en mémoire des stats de rate limit par modèle
const rateLimitStats = {};

function captureRateLimitHeaders(headers, model) {
  rateLimitStats[model] = {
    model,
    limitRequests:      parseInt(headers.get("x-ratelimit-limit-requests"))     || null,
    remainingRequests:  parseInt(headers.get("x-ratelimit-remaining-requests"))  || null,
    limitTokens:        parseInt(headers.get("x-ratelimit-limit-tokens"))        || null,
    remainingTokens:    parseInt(headers.get("x-ratelimit-remaining-tokens"))    || null,
    resetRequests:      headers.get("x-ratelimit-reset-requests")                || null,
    resetTokens:        headers.get("x-ratelimit-reset-tokens")                  || null,
    updatedAt:          new Date().toISOString()
  };
}

async function callGroq(model, prompt, max_tokens) {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${process.env.GROQ_API_KEY}`
    },
    body: JSON.stringify({ model, max_tokens, messages: [{ role: "user", content: prompt }] })
  });

  captureRateLimitHeaders(response.headers, model);

  if (response.status === 429) {
    const fallback = "llama-3.1-8b-instant";
    console.warn(`Rate limit atteint sur ${model}, fallback sur ${fallback}`);
    return callGroq(fallback, prompt, max_tokens);
  }

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Erreur API Groq (${response.status})`);
  }

  const data = await response.json();
  return { text: data.choices?.[0]?.message?.content || "", model };
}

// Endpoint principal pour appeler Groq
app.post("/api/chat", async (req, res) => {
  const { prompt, model = "llama-3.3-70b-versatile", max_tokens = 1024 } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: "Le prompt est requis" });
  }

  try {
    const { text, model: usedModel } = await callGroq(model, prompt, max_tokens);
    res.json({ success: true, text, model: usedModel });
  } catch (error) {
    console.error("Erreur:", error);
    res.status(500).json({ error: error.message || "Erreur serveur interne" });
  }
});

// Stats de consommation
app.get("/stats", (req, res) => {
  res.json(rateLimitStats);
});

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

// Config exposée à l'extension pour auto-configuration
app.get("/config", (req, res) => {
  res.json({ backendUrl: process.env.BACKEND_URL || `http://localhost:${PORT}` });
});

app.listen(PORT, () => {
  console.log(`Serveur Lingua démarré sur http://localhost:${PORT}`);
});
