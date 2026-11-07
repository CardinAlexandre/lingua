const { test, expect, saveKey } = require("./fixtures");

test("premier lancement : refuse une mauvaise clé, garde la bonne sur l'appareil", async ({ context, worker, groq, popupUrl }) => {
  const popup = await context.newPage();
  await popup.goto(popupUrl);

  await popup.fill("#onboardingKey", "cle-fausse");
  await popup.click("#onboardingSave");
  await expect(popup.locator("#onboardingStatus")).toHaveText("Clé refusée par Groq.");

  await popup.fill("#onboardingKey", "cle-valide");
  await popup.click("#onboardingSave");
  await expect(popup.locator("#inputText")).toBeVisible();

  const stored = await worker.evaluate(async () => ({
    local: (await chrome.storage.local.get("groqApiKey")).groqApiKey,
    sync: await chrome.storage.sync.get("groqApiKey"),
  }));
  expect(stored).toEqual({ local: "cle-valide", sync: {} });
});

test("popup : corrige un texte et surligne les modifications", async ({ context, worker, groq, popupUrl }) => {
  await saveKey(worker);
  groq.reply = "Je n'ai pas reçu votre message.";

  const popup = await context.newPage();
  await popup.goto(popupUrl);
  await popup.fill("#inputText", "Je n'est pas reçu votre message.");
  await popup.click("#runBtn");

  await expect(popup.locator("#resultBox del")).toHaveText("n'est");
  await expect(popup.locator("#resultBox ins")).toHaveText("n'ai");
});

test("page : corrige la sélection, la remplace, puis annule", async ({ context, worker, groq }) => {
  await saveKey(worker);
  groq.reply = "Merci pour votre retour.";

  await context.route("https://exemple.test/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<meta charset=utf-8><textarea>Merci pour votre retours.</textarea>" }));
  const page = await context.newPage();
  await page.goto("https://exemple.test/");
  const field = page.locator("textarea");
  await field.selectText();

  // Même message que le menu du clic droit, que Playwright ne sait pas ouvrir
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await chrome.tabs.sendMessage(tab.id, { type: "CORRECT_INLINE", text: "Merci pour votre retours." });
  });

  // L'interface est dans un Shadow DOM fermé : on l'utilise au clavier, une fois le focus sur « Accepter »
  await page.waitForFunction(() => document.activeElement?.tagName === "LINGUA-ROOT");
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("Merci pour votre retour.");
  expect(groq.requests).toHaveLength(1);

  await field.press("ControlOrMeta+z");
  await expect(field).toHaveValue("Merci pour votre retours.");
});
