// content.js — Injecté dans toutes les pages (après shared.js)

const FLOATING_DELAY_MS = 250; // délai avant l'apparition du bouton flottant
const FLOATING_MIN_CHARS = 3;  // pas de bouton pour les sélections très courtes

function detectInputLanguage(text) {
  return new Promise(resolve => {
    chrome.i18n.detectLanguage(text, result => {
      const code = result?.languages?.[0]?.language;
      const names = {
        en:"English", fr:"French", es:"Spanish", de:"German", it:"Italian",
        pt:"Portuguese", nl:"Dutch", ru:"Russian", zh:"Chinese", ja:"Japanese",
        ar:"Arabic", ko:"Korean", pl:"Polish", sv:"Swedish", tr:"Turkish",
      };
      resolve(names[code] || null);
    });
  });
}

let savedRange = null;
let savedActiveElement = null;
let savedInputSelection = null;
let overlayEl = null;
let currentPort = null;
let settings = { ...LINGUA_SETTINGS_DEFAULTS };

linguaGetSettings().then((s) => { settings = s; });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync") return;
  for (const key of Object.keys(LINGUA_SETTINGS_DEFAULTS)) {
    if (changes[key]) settings[key] = changes[key].newValue ?? LINGUA_SETTINGS_DEFAULTS[key];
  }
});

// ── Conteneur isolé (Shadow DOM) ──────────────────────────────────────────────
// Les styles de la page ne peuvent pas atteindre les éléments de Lingua

const LINGUA_CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  @keyframes lingua-spin { to { transform: rotate(360deg) } }
  @keyframes lingua-in { from { opacity: 0; transform: translateY(4px) } to { opacity: 1; transform: none } }

  .overlay {
    position: absolute; z-index: 2147483647; width: 340px;
    background: #18181c; border: 1px solid #2e2e38; border-radius: 12px;
    box-shadow: 0 8px 32px rgba(0,0,0,0.5);
    font: 13.5px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: #f0ede8;
    animation: lingua-in 0.15s ease;
  }
  .header {
    display: flex; align-items: center; gap: 8px; padding: 10px 10px 10px 14px;
    border-bottom: 1px solid #2e2e38; cursor: move; user-select: none;
  }
  .title { flex: 1; font-size: 12px; font-weight: 600; letter-spacing: 0.04em; color: #c8a96e; }
  .close {
    width: 24px; height: 24px; border: none; border-radius: 6px; background: transparent;
    color: #7a7880; font-size: 13px; cursor: pointer;
  }
  .close:hover { background: #2a2a32; color: #f0ede8; }
  .main { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 10px; }

  .lang-row { display: flex; align-items: center; gap: 8px; }
  .lang-label { font-size: 11px; color: #7a7880; text-transform: uppercase; letter-spacing: 0.08em; }
  select {
    flex: 1; background: #222228; border: 1px solid #2e2e38; border-radius: 8px; color: #f0ede8;
    font: inherit; font-size: 12.5px; padding: 6px 8px; cursor: pointer; outline: none;
  }
  select:focus { border-color: #c8a96e; }
  .detected { font-size: 11.5px; color: #c8a96e; margin-top: -4px; }

  .spinner-row { display: flex; align-items: center; gap: 10px; color: #7a7880; font-size: 13px; }
  .spinner {
    width: 16px; height: 16px; flex-shrink: 0; border-radius: 50%;
    border: 2px solid #2e2e38; border-top-color: #c8a96e; animation: lingua-spin 0.7s linear infinite;
  }
  .result {
    max-height: 320px; overflow-y: auto; background: #222228; border: 1px solid #2e2e38;
    border-radius: 8px; padding: 10px 12px; line-height: 1.6; white-space: pre-wrap; word-break: break-word;
  }
  .result.streaming { opacity: 0.85; }
  .result::-webkit-scrollbar { width: 5px; }
  .result::-webkit-scrollbar-thumb { background: #2e2e38; border-radius: 4px; }
  del { background: rgba(224,108,117,0.15); color: #e06c75; text-decoration: line-through; border-radius: 3px; padding: 0 1px; }
  ins { background: rgba(93,191,138,0.15); color: #5dbf8a; text-decoration: none; border-radius: 3px; padding: 0 1px; }
  .note { font-size: 12px; color: #e0b46c; }
  .message { font-size: 13px; }
  .message.error { color: #e06c75; }
  .message.info  { color: #5dbf8a; }
  .hint { font-size: 11px; color: #4a4855; text-align: right; margin-top: -4px; }

  .actions { display: flex; gap: 8px; }
  .btn {
    flex: 1; padding: 8px; border-radius: 8px; border: 1px solid #2e2e38; background: #222228;
    color: #a8a5ad; font: inherit; font-size: 13px; cursor: pointer; text-align: center;
  }
  .btn:hover { border-color: #3e3e4a; color: #f0ede8; }
  .btn.primary { background: #c8a96e; border-color: #c8a96e; color: #0e0e10; font-weight: 600; }
  .btn.primary:hover { background: #d9bc82; }
  .btn.danger { color: #e06c75; border-color: rgba(224,108,117,0.4); background: rgba(224,108,117,0.1); }
  button:focus-visible, select:focus-visible { outline: 2px solid #c8a96e; outline-offset: 1px; }

  .fab {
    position: fixed; z-index: 2147483646; width: 28px; height: 28px; border-radius: 6px;
    background: #18181c; border: 1.5px solid #2e2e38; box-shadow: 0 2px 10px rgba(0,0,0,0.45);
    cursor: pointer; display: flex; align-items: center; justify-content: center;
    transition: transform 0.12s ease, box-shadow 0.12s ease; animation: lingua-in 0.12s ease;
  }
  .fab:hover { transform: scale(1.12); box-shadow: 0 4px 16px rgba(0,0,0,0.6); }
  .fab img { width: 20px; height: 20px; display: block; pointer-events: none; }
  .menu {
    position: fixed; z-index: 2147483647; background: #18181c; border: 1px solid #2e2e38;
    border-radius: 10px; padding: 5px; box-shadow: 0 6px 24px rgba(0,0,0,0.5);
    display: flex; flex-direction: column; gap: 2px; min-width: 150px;
    font: 13px system-ui, -apple-system, "Segoe UI", sans-serif;
  }
  .menu-item {
    display: flex; align-items: center; gap: 8px; padding: 7px 12px; border: none; border-radius: 7px;
    background: transparent; color: #f0ede8; font: inherit; cursor: pointer; white-space: nowrap; text-align: left;
  }
  .menu-item:hover { background: #2a2a32; }
  .menu-sep { height: 1px; background: #2e2e38; margin: 3px 4px; }
  .menu-item.muted { color: #7a7880; font-size: 11.5px; }

  .toast {
    position: fixed; z-index: 2147483647; left: 50%; bottom: 24px; transform: translateX(-50%);
    display: flex; align-items: center; gap: 14px; padding: 10px 14px;
    background: #18181c; border: 1px solid #2e2e38; border-radius: 10px; box-shadow: 0 6px 24px rgba(0,0,0,0.5);
    font: 13px system-ui, -apple-system, "Segoe UI", sans-serif; color: #f0ede8; animation: lingua-in 0.15s ease;
  }
  .toast button { background: none; border: none; color: #c8a96e; font: inherit; font-weight: 600; cursor: pointer; }
  .toast button:hover { text-decoration: underline; }
`;

let shadowHost = null;
let shadowRoot = null;

function getShadowRoot() {
  if (shadowRoot && shadowHost.isConnected) return shadowRoot;
  shadowHost = document.createElement("lingua-root");
  shadowHost.style.cssText = "all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647;";
  shadowRoot = shadowHost.attachShadow({ mode: "closed" });
  shadowRoot.innerHTML = `<style>${LINGUA_CSS}</style>`;
  document.documentElement.appendChild(shadowHost);
  return shadowRoot;
}

function isInsideLingua(e) {
  return !!shadowHost && e.composedPath().includes(shadowHost);
}

function el(html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild;
}

// ── Messages ──────────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GET_SELECTION") {
    // Le popup peut ensuite demander de remplacer cette sélection
    const text = getSelectedText();
    if (text) saveSelectionContext();
    sendResponse({ text });
    return;
  }
  if (message.type === "REPLACE_SELECTION") {
    const undo = replaceSelection(message.text);
    if (undo) showToast("Texte remplacé", undo);
    sendResponse({ ok: !!undo });
    return;
  }
  if (message.type === "CORRECT_INLINE")   handleInlineCorrection(message.text);
  if (message.type === "TRANSLATE_INLINE") handleInlineTranslation(message.text);
  if (message.type === "REWRITE_INLINE")   handleInlineRewrite(message.text);
});

// ── Streaming via port ────────────────────────────────────────────────────────

function streamViaPort(messages, { onChunk, onDone, onError }) {
  // Une seule requête à la fois : la précédente est coupée côté background
  stopStream();
  let truncated = false;
  let port;
  try {
    port = chrome.runtime.connect({ name: "lingua-stream" });
  } catch {
    onError("Lingua a été mis à jour. Rechargez la page pour continuer.", "unknown");
    return;
  }
  currentPort = port;
  port.onMessage.addListener(({ chunk, done, error, errorCode, truncated: t }) => {
    if (port !== currentPort) return;
    if (error)  { stopStream(); onError(error, errorCode); return; }
    if (t)      truncated = true;
    if (chunk)  onChunk(chunk);
    if (done)   { stopStream(); onDone({ truncated }); }
  });
  port.postMessage({ messages });
}

function stopStream() {
  if (currentPort) {
    try { currentPort.disconnect(); } catch {}
    currentPort = null;
  }
}

// ── Sélection ─────────────────────────────────────────────────────────────────

// Mémorise la sélection avant d'ouvrir l'overlay, pour pouvoir la remplacer ensuite
function saveSelectionContext() {
  savedActiveElement = document.activeElement;
  savedInputSelection = isTextInput(savedActiveElement)
    ? { start: savedActiveElement.selectionStart, end: savedActiveElement.selectionEnd }
    : null;
  const sel = window.getSelection();
  savedRange = sel?.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null;

  if (savedInputSelection) return savedActiveElement.getBoundingClientRect();
  const rect = savedRange?.getBoundingClientRect();
  return rect && (rect.width || rect.height) ? rect : null;
}

function getSelectedText() {
  const active = document.activeElement;
  if (isTextInput(active) && active.selectionStart !== active.selectionEnd) {
    return active.value.slice(active.selectionStart, active.selectionEnd).trim();
  }
  return window.getSelection()?.toString()?.trim() || "";
}

function isTextInput(node) {
  if (!node) return false;
  if (node.tagName === "TEXTAREA") return true;
  return node.tagName === "INPUT" && /^(text|search|url|email|tel)$/i.test(node.type || "text");
}

// ── Traduction ────────────────────────────────────────────────────────────────

async function handleInlineTranslation(originalText) {
  const rect = saveSelectionContext();
  const pair = await linguaGetPair();

  const main = createOverlay(rect, "🌐 Traduction");
  main.innerHTML = `
    <div class="lang-row">
      <span class="lang-label">Vers</span>
      <select>
        <option value="${LINGUA_PAIR_VALUE}" selected>Auto (${linguaEscape(pair[0])} ⇄ ${linguaEscape(pair[1])})</option>
        ${linguaLangOptionsHtml(null)}
      </select>
    </div>
    <div class="detected" hidden></div>
    <div class="body"></div>
  `;
  main.querySelector("select").addEventListener("change", (e) => {
    runTranslationStream(originalText, e.target.value, pair);
  });

  runTranslationStream(originalText, LINGUA_PAIR_VALUE, pair);
}

function runTranslationStream(originalText, target, pair) {
  const usePair = target === LINGUA_PAIR_VALUE;
  const messages = linguaBuildMessages("translate", originalText, usePair ? { pair, detect: true } : { to: target });
  const detectedEl = overlayEl?.querySelector(".detected");
  if (detectedEl) detectedEl.hidden = true;

  let accumulated = "";
  let meta = usePair ? `${pair[0]} ⇄ ${pair[1]}` : `→ ${target}`;
  const parse = () => usePair ? linguaParseLangTag(accumulated) : { text: accumulated, code: null };

  setOverlaySpinner("Traduction en cours…");
  streamViaPort(messages, {
    onChunk: (chunk) => {
      accumulated += chunk;
      const parsed = parse();
      if (parsed.code && detectedEl?.hidden) {
        const to = linguaPairTarget(pair, parsed.code);
        const from = linguaLangNameFromCode(parsed.code);
        detectedEl.textContent = `Détecté : ${from} → ${to}`;
        detectedEl.hidden = false;
        meta = `${from} → ${to}`;
      }
      if (parsed.text) setOverlayStreamText(parsed.text);
    },
    onDone: ({ truncated }) => {
      const result = linguaCleanOutput(parse().text);
      setOverlayResult(result, { truncated });
      linguaAddHistory({ type: "translate", input: originalText, output: result, meta });
    },
    onError: (msg, code) => setOverlayError(msg, code, () => runTranslationStream(originalText, target, pair)),
  });
}

// ── Correction ────────────────────────────────────────────────────────────────

function handleInlineCorrection(originalText) {
  const rect = saveSelectionContext();
  const main = createOverlay(rect, "✏️ Correction");
  main.innerHTML = `<div class="body"></div>`;
  runCorrection(originalText);
}

function runCorrection(originalText) {
  let accumulated = "";
  setOverlaySpinner("Correction en cours…");
  streamViaPort(linguaBuildMessages("correct", originalText), {
    onChunk: (chunk) => { accumulated += chunk; setOverlayStreamText(accumulated); },
    onDone: ({ truncated }) => {
      const corrected = linguaCleanOutput(accumulated);
      if (!truncated && linguaSameText(corrected, originalText)) {
        setOverlayMessage("✓ Aucune faute détectée.", "info");
        return;
      }
      setOverlayResult(corrected, { truncated, diffHtml: linguaDiffHtml(originalText, corrected) });
      linguaAddHistory({ type: "correct", input: originalText, output: corrected, meta: "Correction" });
    },
    onError: (msg, code) => setOverlayError(msg, code, () => runCorrection(originalText)),
  });
}

// ── Reformulation ─────────────────────────────────────────────────────────────

function handleInlineRewrite(originalText) {
  const rect = saveSelectionContext();
  const main = createOverlay(rect, "✦ Reformulation");
  main.innerHTML = `<div class="body"></div>`;
  runRewrite(originalText);
}

function runRewrite(originalText) {
  let accumulated = "";
  setOverlaySpinner("Reformulation en cours…");
  streamViaPort(linguaBuildMessages("rewrite", originalText, { tone: "neutre" }), {
    onChunk: (chunk) => { accumulated += chunk; setOverlayStreamText(accumulated); },
    onDone: ({ truncated }) => {
      const rewritten = linguaCleanOutput(accumulated);
      setOverlayResult(rewritten, { truncated });
      linguaAddHistory({ type: "rewrite", input: originalText, output: rewritten, meta: LINGUA_TONE_LABELS.neutre });
    },
    onError: (msg, code) => setOverlayError(msg, code, () => runRewrite(originalText)),
  });
}

// ── Overlay ───────────────────────────────────────────────────────────────────

// Crée l'overlay (en-tête déplaçable + bouton fermer) et renvoie le conteneur principal
function createOverlay(rect, title) {
  removeOverlay();
  const { top, left } = overlayPosition(rect, 220);
  const div = el(`
    <div class="overlay" role="dialog" aria-label="Lingua">
      <div class="header">
        <span class="title">${title}</span>
        <button class="close" title="Fermer (Échap)" aria-label="Fermer">✕</button>
      </div>
      <div class="main"></div>
    </div>
  `);
  div.style.top = `${top}px`;
  div.style.left = `${left}px`;
  div.querySelector(".close").addEventListener("click", removeOverlay);
  makeDraggable(div, div.querySelector(".header"));

  getShadowRoot().appendChild(div);
  overlayEl = div;
  document.addEventListener("keydown", onOverlayKeydown, true);
  setTimeout(() => document.addEventListener("mousedown", onOutsideClick), 100);
  return div.querySelector(".main");
}

function makeDraggable(target, handle) {
  handle.addEventListener("mousedown", (e) => {
    if (e.target.closest("button")) return;
    e.preventDefault();
    const startX = e.pageX, startY = e.pageY;
    const startLeft = parseFloat(target.style.left), startTop = parseFloat(target.style.top);
    const onMove = (ev) => {
      target.style.left = `${startLeft + ev.pageX - startX}px`;
      target.style.top  = `${startTop + ev.pageY - startY}px`;
    };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  });
}

function onOverlayKeydown(e) {
  if (e.key === "Escape" && overlayEl) {
    e.preventDefault();
    e.stopPropagation();
    removeOverlay();
  }
}

function overlayBody() {
  return overlayEl?.querySelector(".body") || null;
}

function setOverlaySpinner(label) {
  const body = overlayBody();
  if (body) body.innerHTML = `<div class="spinner-row"><div class="spinner"></div><span>${linguaEscape(label)}</span></div>`;
}

function setOverlayStreamText(text) {
  const body = overlayBody();
  if (!body) return;
  let box = body.querySelector(".result.streaming");
  if (!box) {
    body.innerHTML = `<div class="result streaming"></div>`;
    box = body.querySelector(".result");
  }
  box.textContent = text;
  box.scrollTop = box.scrollHeight;
}

// diffHtml : affiche les modifications (correction) ; le texte accepté reste `result`
function setOverlayResult(result, { truncated = false, diffHtml = null } = {}) {
  const body = overlayBody();
  if (!body) return;
  body.style.cssText = "display:flex;flex-direction:column;gap:10px;";
  body.innerHTML = `
    <div class="result">${diffHtml || linguaEscape(result)}</div>
    ${truncated ? `<div class="note">⚠ Résultat incomplet : le texte est trop long, essayez de le découper.</div>` : ""}
    <div class="actions">
      <button class="btn primary" data-action="accept">Accepter</button>
      <button class="btn" data-action="copy">Copier</button>
      <button class="btn" data-action="cancel">Annuler</button>
    </div>
    <div class="hint">Entrée pour accepter · Échap pour fermer</div>
  `;
  const accept = body.querySelector('[data-action="accept"]');
  accept.addEventListener("click", () => {
    removeOverlay();
    const undo = replaceSelection(result);
    if (undo) showToast("Texte remplacé", undo);
  });
  body.querySelector('[data-action="copy"]').addEventListener("click", (e) => {
    navigator.clipboard.writeText(result);
    e.target.textContent = "Copié !";
    setTimeout(removeOverlay, 700);
  });
  body.querySelector('[data-action="cancel"]').addEventListener("click", removeOverlay);
  // Le focus sur « Accepter » permet de valider avec Entrée
  accept.focus({ preventScroll: true });
}

function setOverlayError(msg, code, retry) {
  const action = linguaErrorAction(code);
  setOverlayMessage(`⚠ ${msg}`, "error", {
    label: action === "settings" ? "Ouvrir les paramètres" : "Réessayer",
    onClick: action === "settings"
      ? () => { chrome.runtime.sendMessage({ type: "OPEN_OPTIONS" }); removeOverlay(); }
      : retry,
  });
}

function setOverlayMessage(msg, type, action = null) {
  const body = overlayBody();
  if (!body) return;
  body.style.cssText = "display:flex;flex-direction:column;gap:12px;";
  body.innerHTML = `
    <div class="message ${type}">${linguaEscape(msg)}</div>
    <div class="actions">
      ${action ? `<button class="btn primary" data-action="extra">${linguaEscape(action.label)}</button>` : ""}
      <button class="btn" data-action="close">Fermer</button>
    </div>
  `;
  if (action) body.querySelector('[data-action="extra"]').addEventListener("click", action.onClick);
  body.querySelector('[data-action="close"]').addEventListener("click", removeOverlay);
  body.querySelector(".btn").focus({ preventScroll: true });
}

function onOutsideClick(e) {
  if (overlayEl && !isInsideLingua(e)) removeOverlay();
}

function removeOverlay() {
  stopStream();
  if (overlayEl) { overlayEl.remove(); overlayEl = null; }
  document.removeEventListener("mousedown", onOutsideClick);
  document.removeEventListener("keydown", onOverlayKeydown, true);
}

function overlayPosition(rect, minHeight) {
  const top  = rect
    ? Math.max(window.scrollY + 8, Math.min(rect.bottom + window.scrollY + 8, window.scrollY + window.innerHeight - minHeight))
    : window.scrollY + 80;
  const left = rect
    ? Math.max(window.scrollX + 8, Math.min(rect.left + window.scrollX, window.scrollX + window.innerWidth - 360))
    : window.scrollX + 20;
  return { top, left };
}

// ── Notification (toast) ──────────────────────────────────────────────────────

let toastEl = null;
let toastTimer = null;

function showToast(message, undo) {
  clearTimeout(toastTimer);
  toastEl?.remove();
  toastEl = el(`<div class="toast" role="status"><span>${linguaEscape(message)}</span>${undo ? "<button>Annuler</button>" : ""}</div>`);
  toastEl.querySelector("button")?.addEventListener("click", () => {
    undo();
    hideToast();
  });
  getShadowRoot().appendChild(toastEl);
  toastTimer = setTimeout(hideToast, 5000);
}

function hideToast() {
  toastEl?.remove();
  toastEl = null;
}

// ── Bouton flottant de sélection ──────────────────────────────────────────────

let floatingBtn  = null;
let floatingMenu = null;
let hideFloatingTimer = null;
let showFloatingTimer = null;

function floatingAllowed() {
  return settings.floatingButton && !settings.floatingDisabledSites.includes(location.hostname);
}

function getSelectionRect() {
  const active = document.activeElement;
  if (isTextInput(active)) {
    if (active.selectionStart === active.selectionEnd) return null;
    // Pas de rectangle précis pour une sélection dans un champ : on se cale sur le champ
    return active.getBoundingClientRect();
  }
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  return sel.getRangeAt(0).getBoundingClientRect();
}

function showFloatingButton(rect) {
  removeFloatingButton();

  const btn = el(`<div class="fab" title="Lingua"><img alt="" /></div>`);
  btn.querySelector("img").src = chrome.runtime.getURL("icons/icon48.png");
  btn.style.top  = `${Math.max(4, rect.top - 38)}px`;
  btn.style.left = `${Math.max(4, Math.min(rect.left + rect.width / 2 - 14, window.innerWidth - 32))}px`;

  // Garde le focus et la sélection dans la page au clic
  btn.addEventListener("mousedown", (e) => e.preventDefault());
  btn.addEventListener("mouseenter", () => {
    clearTimeout(hideFloatingTimer);
    showFloatingMenu(btn);
  });
  btn.addEventListener("mouseleave", scheduleHideFloating);

  getShadowRoot().appendChild(btn);
  floatingBtn = btn;
}

function showFloatingMenu(anchorEl) {
  removeFloatingMenu();

  const anchorRect = anchorEl.getBoundingClientRect();
  const menu = el(`
    <div class="menu" role="menu">
      <button class="menu-item" data-action="translate">🌐 Traduire</button>
      <button class="menu-item" data-action="correct">✏️ Corriger</button>
      <button class="menu-item" data-action="rewrite">✦ Reformuler</button>
      <div class="menu-sep"></div>
      <button class="menu-item muted" data-action="hide">Masquer sur ce site</button>
    </div>
  `);
  menu.style.top  = `${anchorRect.bottom + 4}px`;
  menu.style.left = `${Math.max(4, Math.min(anchorRect.left - 60, window.innerWidth - 160))}px`;

  const handlers = {
    translate: handleInlineTranslation,
    correct:   handleInlineCorrection,
    rewrite:   handleInlineRewrite,
  };
  menu.addEventListener("mousedown", (e) => e.preventDefault());
  menu.addEventListener("click", (e) => {
    const action = e.target.closest("[data-action]")?.dataset.action;
    if (!action) return;
    e.stopPropagation();
    if (action === "hide") { hideOnThisSite(); return; }
    const text = getSelectedText();
    if (text) { removeFloatingButton(); handlers[action](text); }
  });
  menu.addEventListener("mouseenter", () => clearTimeout(hideFloatingTimer));
  menu.addEventListener("mouseleave", scheduleHideFloating);

  getShadowRoot().appendChild(menu);
  floatingMenu = menu;
}

async function hideOnThisSite() {
  removeFloatingButton();
  const sites = [...new Set([...settings.floatingDisabledSites, location.hostname])];
  await chrome.storage.sync.set({ floatingDisabledSites: sites });
  showToast("Bouton masqué sur ce site (réactivable dans les paramètres)");
}

function scheduleHideFloating() {
  hideFloatingTimer = setTimeout(removeFloatingButton, 220);
}

function removeFloatingMenu() {
  if (floatingMenu) { floatingMenu.remove(); floatingMenu = null; }
}

function removeFloatingButton() {
  clearTimeout(hideFloatingTimer);
  clearTimeout(showFloatingTimer);
  removeFloatingMenu();
  if (floatingBtn) { floatingBtn.remove(); floatingBtn = null; }
}

document.addEventListener("mouseup", (e) => {
  if (isInsideLingua(e)) return;
  clearTimeout(showFloatingTimer);
  // Court délai : évite le bouton pendant un double-clic ou une sélection rapide
  showFloatingTimer = setTimeout(() => {
    if (!floatingAllowed() || overlayEl) return;
    if (getSelectedText().length < FLOATING_MIN_CHARS) { removeFloatingButton(); return; }
    const rect = getSelectionRect();
    if (rect && rect.width > 0) showFloatingButton(rect);
  }, FLOATING_DELAY_MS);
});

document.addEventListener("mousedown", (e) => {
  if (isInsideLingua(e)) return;
  removeFloatingButton();
});

document.addEventListener("selectionchange", () => {
  if (!getSelectedText()) removeFloatingButton();
});

// ── Remplacement du texte ─────────────────────────────────────────────────────

// Remplace la sélection mémorisée et renvoie une fonction d'annulation (null si impossible)
function replaceSelection(newText) {
  const active = savedActiveElement;

  // Champ texte : execCommand garde l'historique d'annulation (Ctrl+Z) et prévient les frameworks
  if (isTextInput(active) && savedInputSelection && active.isConnected) {
    const { start, end } = savedInputSelection;
    const previous = active.value;
    active.focus();
    active.setSelectionRange(start, end);
    if (document.execCommand("insertText", false, newText)) {
      return () => { active.focus(); document.execCommand("undo"); };
    }
    active.value = previous.slice(0, start) + newText + previous.slice(end);
    active.setSelectionRange(start, start + newText.length);
    active.dispatchEvent(new Event("input", { bubbles: true }));
    return () => {
      active.value = previous;
      active.dispatchEvent(new Event("input", { bubbles: true }));
    };
  }

  if (!savedRange) return null;
  const sel = window.getSelection();

  // Zone éditable (Gmail, Notion…) : on passe par l'éditeur pour qu'il enregistre le changement
  const container = savedRange.commonAncestorContainer;
  const editableEl = (container.nodeType === Node.ELEMENT_NODE ? container : container.parentElement)
    ?.closest('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
  if (editableEl) {
    editableEl.focus();
    sel.removeAllRanges();
    sel.addRange(savedRange);
    if (document.execCommand("insertText", false, newText)) {
      return () => { editableEl.focus(); document.execCommand("undo"); };
    }
  }

  // Texte non éditable de la page : remplacement direct dans le DOM
  const original = savedRange.cloneContents();
  savedRange.deleteContents();
  const node = document.createTextNode(newText);
  savedRange.insertNode(node);
  sel.removeAllRanges();
  return () => node.replaceWith(original);
}
