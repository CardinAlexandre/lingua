// chrome-shim.js — Équivalent web des API chrome.* utilisées par popup.js, shared.js et groq.js.
// Stockage dans localStorage et appels à Groq directement depuis la page.
// À charger après extension/groq.js et avant extension/popup.js.

(() => {
  function storageArea(prefix) {
    const read = (key) => {
      const raw = localStorage.getItem(prefix + key);
      return raw === null ? undefined : JSON.parse(raw);
    };
    const storedKeys = () =>
      Object.keys(localStorage).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));

    return {
      async get(keys) {
        const wanted = keys == null ? storedKeys() : [].concat(keys);
        const result = {};
        for (const key of wanted) {
          const value = read(key);
          if (value !== undefined) result[key] = value;
        }
        return result;
      },
      async set(values) {
        for (const [key, value] of Object.entries(values)) {
          localStorage.setItem(prefix + key, JSON.stringify(value));
        }
      },
      async remove(keys) {
        for (const key of [].concat(keys)) localStorage.removeItem(prefix + key);
      },
      async clear() {
        for (const key of storedKeys()) localStorage.removeItem(prefix + key);
      },
    };
  }

  function listeners() {
    const list = [];
    return {
      addListener: (fn) => list.push(fn),
      emit: (...args) => list.forEach((fn) => fn(...args)),
    };
  }

  // Paire de ports reliés : le côté « client » pour popup.js, le côté « serveur » pour serveStreamPort
  function connect({ name } = {}) {
    const toClient = listeners();
    const toServer = listeners();
    const serverDisconnect = listeners();
    let open = true;

    // Remise asynchrone, comme les vrais ports de l'extension
    const deliver = (target, message) => queueMicrotask(() => { if (open) target.emit(message); });

    serveStreamPort({
      onMessage: toServer,
      onDisconnect: serverDisconnect,
      postMessage: (message) => deliver(toClient, message),
    });

    return {
      name,
      onMessage: toClient,
      onDisconnect: listeners(),
      postMessage: (message) => deliver(toServer, message),
      disconnect() {
        if (!open) return;
        open = false;
        serverDisconnect.emit();
      },
    };
  }

  window.chrome = {
    storage: {
      sync: storageArea("lingua.sync."),
      local: storageArea("lingua.local."),
    },
    runtime: {
      connect,
      sendMessage: async ({ type, key }) => (type === "TEST_KEY" ? testApiKey(key) : undefined),
      openOptionsPage: () => { location.hash = "settings"; },
    },
    // Pas d'onglets ni de sélection de page dans l'application : popup.js retombe sur la saisie manuelle
    tabs: {
      query: async () => [],
    },
  };
})();
