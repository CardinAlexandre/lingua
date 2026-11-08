const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load");

const BIG = "openai/gpt-oss-120b";
const SMALL = "openai/gpt-oss-20b";

// Faux serveur Groq : `replies` associe un modèle à sa réponse
function setup(replies, models = [BIG, SMALL]) {
  const asked = [];
  const fetch = async (url, options) => {
    if (url.endsWith("/models")) return Response.json({ data: models.map((id) => ({ id })) });
    const { model } = JSON.parse(options.body);
    asked.push(model);
    return replies[model]();
  };
  const context = load(["api-key.js", "groq.js"], { local: { groqApiKey: "cle-test" }, fetch });
  return { asked, context };
}

const event = (content, finish_reason = null) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason }] })}\n\n`;

function stream(...parts) {
  const bytes = parts.map((part) => (typeof part === "string" ? new TextEncoder().encode(part) : part));
  return () => new Response(new ReadableStream({
    start(controller) {
      bytes.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  }));
}

const failure = (status, code, headers) => () => Response.json({ error: { code, message: code } }, { status, headers });

async function run(context) {
  let text = "";
  const result = await context.streamGroq([], (chunk) => { text += chunk; });
  return { text, ...result };
}

describe("lecture du flux", () => {
  test("assemble les morceaux reçus", async () => {
    const { context } = setup({ [BIG]: stream(event("Bon"), event("jour"), "data: [DONE]\n\n") });
    assert.deepEqual(await run(context), { text: "Bonjour", truncated: false });
  });

  test("supporte une coupure au milieu d'un événement et d'un caractère accentué", async () => {
    const bytes = new TextEncoder().encode(event("été"));
    const cut = bytes.indexOf(0xc3) + 1; // entre les deux octets du « é »
    const { context } = setup({ [BIG]: stream(bytes.slice(0, cut), bytes.slice(cut)) });
    assert.equal((await run(context)).text, "été");
  });

  test("signale une réponse tronquée", async () => {
    const { context } = setup({ [BIG]: stream(event("Début", "length")) });
    assert.equal((await run(context)).truncated, true);
  });
});

describe("choix du modèle", () => {
  test("passe au modèle suivant quand le quota est épuisé, puis évite le premier", async () => {
    const { asked, context } = setup({
      [BIG]: failure(429, "rate_limit", { "retry-after": "30" }),
      [SMALL]: stream(event("ok")),
    });
    assert.equal((await run(context)).text, "ok");
    await run(context);
    assert.deepEqual(asked, [BIG, SMALL, SMALL]);
  });

  test("passe au modèle suivant quand un modèle est retiré", async () => {
    const { asked, context } = setup({ [BIG]: failure(400, "model_decommissioned"), [SMALL]: stream(event("ok")) });
    assert.equal((await run(context)).text, "ok");
    assert.deepEqual(asked, [BIG, SMALL]);
  });

  test("utilise un autre modèle de chat si aucun favori n'existe, sans prendre un modèle audio", async () => {
    const { asked, context } = setup({ "autre-modele": stream(event("ok")) }, ["whisper-large-v3", "autre-modele"]);
    await run(context);
    assert.deepEqual(asked, ["autre-modele"]);
  });
});

describe("erreurs", () => {
  test("clé refusée : s'arrête sans essayer les autres modèles", async () => {
    const { asked, context } = setup({ [BIG]: failure(401, "invalid_api_key") });
    await assert.rejects(run(context), { code: "auth" });
    assert.deepEqual(asked, [BIG]);
  });

  test("quota épuisé partout : annonce le délai le plus court", async () => {
    const { context } = setup({
      [BIG]: failure(429, "rate_limit", { "retry-after": "300" }),
      [SMALL]: failure(429, "rate_limit", { "retry-after": "20" }),
    });
    await assert.rejects(run(context), { code: "rate_limit", retryAfter: 20 });
  });

  test("clé absente", async () => {
    await assert.rejects(run(load(["api-key.js", "groq.js"])), { code: "no_key" });
  });
});
