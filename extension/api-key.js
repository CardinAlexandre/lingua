// api-key.js — Stockage de la clé API, partagé entre l'extension et l'application web
// La clé reste sur l'appareil : storage.local, contrairement à storage.sync, n'est pas copié dans le compte Google.

async function linguaGetApiKey() {
  const { groqApiKey } = await chrome.storage.local.get("groqApiKey");
  if (groqApiKey) return groqApiKey;

  // Les versions jusqu'à la 1.2 enregistraient la clé dans storage.sync : on la déplace
  const { groqApiKey: synced } = await chrome.storage.sync.get("groqApiKey");
  if (!synced) return null;
  await linguaSetApiKey(synced);
  return synced;
}

async function linguaSetApiKey(key) {
  await chrome.storage.local.set({ groqApiKey: key });
  await chrome.storage.sync.remove("groqApiKey");
}

async function linguaClearApiKey() {
  await chrome.storage.local.remove("groqApiKey");
  await chrome.storage.sync.remove("groqApiKey");
}
