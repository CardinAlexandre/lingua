// Lance Chromium avec l'extension chargée. Seules les réponses de Groq sont simulées.

const path = require("node:path");
const { test: base, chromium } = require("@playwright/test");

const EXTENSION = path.join(__dirname, "../../extension");

const sse = (text) =>
  text.match(/\S+\s*|\s+/g)
    .map((content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
    .join("") + "data: [DONE]\n\n";

const test = base.extend({
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
    });
    await use(context);
    await context.close();
  },

  worker: async ({ context }, use) => {
    await use(context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker")));
  },

  // groq.reply : texte renvoyé par le faux modèle ; groq.requests : demandes reçues
  groq: async ({ context, worker }, use) => {
    const groq = { reply: "", requests: [] };
    await context.route("https://api.groq.com/**", async (route) => {
      const request = route.request();
      const key = request.headers().authorization;
      if (key !== "Bearer cle-valide") return route.fulfill({ status: 401, json: {} });
      if (request.url().endsWith("/models")) return route.fulfill({ json: { data: [{ id: "openai/gpt-oss-120b" }] } });
      groq.requests.push(request.postDataJSON());
      return route.fulfill({ contentType: "text/event-stream", body: sse(groq.reply) });
    });
    await use(groq);
  },

  popupUrl: async ({ worker }, use) => {
    await use(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  },
});

const saveKey = (worker) => worker.evaluate(() => chrome.storage.local.set({ groqApiKey: "cle-valide" }));

module.exports = { test, expect: base.expect, saveKey };
