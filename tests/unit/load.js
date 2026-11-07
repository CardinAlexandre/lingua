// Charge les scripts de l'extension dans un contexte isolé, avec un faux chrome.storage.

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function storageArea(initial = {}) {
  const data = { ...initial };
  return {
    data,
    async get(keys) {
      return Object.fromEntries([].concat(keys).filter((k) => k in data).map((k) => [k, data[k]]));
    },
    async set(values) { Object.assign(data, values); },
    async remove(keys) { for (const key of [].concat(keys)) delete data[key]; },
  };
}

function load(files, { local, sync, fetch } = {}) {
  const chrome = { storage: { local: storageArea(local), sync: storageArea(sync) } };
  const context = vm.createContext({ chrome, fetch, TextDecoder, AbortController, console });
  for (const file of files) {
    const source = fs.readFileSync(path.join(__dirname, "../../extension", file), "utf8");
    vm.runInContext(source, context, { filename: file });
  }
  return context;
}

// Les objets créés dans le contexte isolé n'ont pas le même prototype : on compare leur contenu
const plain = (value) => JSON.parse(JSON.stringify(value));

module.exports = { load, plain };
