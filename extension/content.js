// content.js — Injecté dans toutes les pages (après shared.js)

let savedRange = null;
let savedActiveElement = null;
let savedInputSelection = null;
let overlayEl = null;
let currentPort = null;

// ── Conteneur isolé (Shadow DOM) ──────────────────────────────────────────────
// Les styles de la page ne peuvent pas atteindre les éléments de Lingua

let shadowHost = null;
let shadowRoot = null;

function getShadowRoot() {
  if (shadowRoot && shadowHost.isConnected) return shadowRoot;
  shadowHost = document.createElement("lingua-root");
  shadowHost.style.cssText = "all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647;";
  shadowRoot = shadowHost.attachShadow({ mode: "closed" });
  shadowRoot.innerHTML = `<style>
    @keyframes lingua-spin { to { transform: rotate(360deg) } }
    button:focus-visible, select:focus-visible { outline: 2px solid #c8a96e; outline-offset: 1px; }
  </style>`;
  document.documentElement.appendChild(shadowHost);
  return shadowRoot;
}

function isInsideLingua(e) {
  return !!shadowHost && e.composedPath().includes(shadowHost);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GET_SELECTION") {
    sendResponse({ text: getSelectedText() });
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
    onError("Lingua a été mis à jour. Rechargez la page pour continuer.");
    return;
  }
  currentPort = port;
  port.onMessage.addListener(({ chunk, done, error, truncated: t }) => {
    if (port !== currentPort) return;
    if (error)  { stopStream(); onError(error); return; }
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
  const el = document.activeElement;
  if (isTextInput(el) && el.selectionStart !== el.selectionEnd) {
    return el.value.slice(el.selectionStart, el.selectionEnd).trim();
  }
  return window.getSelection()?.toString()?.trim() || "";
}

function isTextInput(el) {
  if (!el) return false;
  if (el.tagName === "TEXTAREA") return true;
  return el.tagName === "INPUT" && /^(text|search|url|email|tel)$/i.test(el.type || "text");
}

// ── Translation ───────────────────────────────────────────────────────────────

const PAIR_VALUE = "__pair__";

async function handleInlineTranslation(originalText) {
  const rect = saveSelectionContext();

  const { contextMenuLangA, contextMenuLangB } = await chrome.storage.sync.get(["contextMenuLangA", "contextMenuLangB"]);
  const pair = [
    linguaNormalizeLang(contextMenuLangA) || "Français",
    linguaNormalizeLang(contextMenuLangB) || "Anglais",
  ];

  buildTranslationOverlay(originalText, pair, rect);
  runTranslationStream(originalText, PAIR_VALUE, pair);
}

function runTranslationStream(originalText, target, pair) {
  const usePair = target === PAIR_VALUE;
  const messages = linguaBuildMessages("translate", originalText, usePair ? { pair } : { to: target });
  const meta = usePair ? `${pair[0]} ⇄ ${pair[1]}` : `→ ${target}`;
  let accumulated = "";

  setOverlaySpinner("Traduction en cours…");
  streamViaPort(messages, {
    onChunk: (chunk) => {
      accumulated += chunk;
      setOverlayStreamText(accumulated);
    },
    onDone: ({ truncated }) => {
      const result = linguaCleanOutput(accumulated);
      setOverlayResult(result, truncated);
      linguaAddHistory({ type: "translate", input: originalText, output: result, meta });
    },
    onError: setOverlayError,
  });
}

function buildTranslationOverlay(originalText, pair, rect) {
  const div = createOverlay(rect, 240);

  const selectStyle = `all:initial;box-sizing:border-box;width:100%;background:#222228;border:1px solid #2e2e38;border-radius:8px;color:#f0ede8;font-family:system-ui,sans-serif;font-size:12.5px;padding:7px 10px;cursor:pointer;margin-bottom:10px;display:block;`;

  div.innerHTML = `
    <div style="all:initial;display:block;font-family:system-ui,sans-serif;font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#7a7880;margin-bottom:8px;">Traduire vers</div>
    <select id="lingua-lang-select" style="${selectStyle}">
      <option value="${PAIR_VALUE}" selected>Auto (${linguaEscape(pair[0])} ⇄ ${linguaEscape(pair[1])})</option>
      ${linguaLangOptionsHtml(null)}
    </select>
    <div id="lingua-overlay-body"></div>
  `;

  div.querySelector("#lingua-lang-select").addEventListener("change", (e) => {
    runTranslationStream(originalText, e.target.value, pair);
  });
}

// ── Correction ────────────────────────────────────────────────────────────────

function handleInlineCorrection(originalText) {
  const rect = saveSelectionContext();
  buildActionOverlay("Correction en cours…", rect);

  let accumulated = "";
  streamViaPort(linguaBuildMessages("correct", originalText), {
    onChunk: (chunk) => { accumulated += chunk; setOverlayStreamText(accumulated); },
    onDone: ({ truncated }) => {
      const corrected = linguaCleanOutput(accumulated);
      if (!truncated && linguaSameText(corrected, originalText)) {
        setOverlayInfo("✓ Aucune faute détectée.");
        return;
      }
      setOverlayResult(corrected, truncated);
      linguaAddHistory({ type: "correct", input: originalText, output: corrected, meta: "Correction" });
    },
    onError: setOverlayError,
  });
}

// ── Reformulation ─────────────────────────────────────────────────────────────

function handleInlineRewrite(originalText) {
  const rect = saveSelectionContext();
  buildActionOverlay("Reformulation en cours…", rect);

  let accumulated = "";
  streamViaPort(linguaBuildMessages("rewrite", originalText, { tone: "neutre" }), {
    onChunk: (chunk) => { accumulated += chunk; setOverlayStreamText(accumulated); },
    onDone: ({ truncated }) => {
      const rewritten = linguaCleanOutput(accumulated);
      setOverlayResult(rewritten, truncated);
      linguaAddHistory({ type: "rewrite", input: originalText, output: rewritten, meta: LINGUA_TONE_LABELS.neutre });
    },
    onError: setOverlayError,
  });
}

// ── Gestion de l'overlay ──────────────────────────────────────────────────────

function createOverlay(rect, minHeight) {
  removeOverlay();
  const { top, left } = overlayPosition(rect, minHeight);
  const div = document.createElement("div");
  div.style.cssText = overlayStyle(top, left);
  getShadowRoot().appendChild(div);
  overlayEl = div;
  setTimeout(() => document.addEventListener("mousedown", onOutsideClick), 100);
  return div;
}

function buildActionOverlay(loadingLabel, rect) {
  const div = createOverlay(rect, 200);
  div.innerHTML = `<div id="lingua-overlay-body">${spinner(loadingLabel)}</div>`;
}

function overlayBody() {
  return overlayEl?.querySelector("#lingua-overlay-body") || null;
}

function setOverlaySpinner(label) {
  const body = overlayBody();
  if (body) body.innerHTML = spinner(label);
}

function setOverlayStreamText(text) {
  const body = overlayBody();
  if (!body) return;
  let el = body.querySelector("#lingua-stream-text");
  if (!el) {
    body.innerHTML = `<div id="lingua-stream-text" style="${resultBoxStyle()}opacity:0.85;"></div>`;
    el = body.querySelector("#lingua-stream-text");
  }
  el.textContent = text;
}

function setOverlayResult(result, truncated) {
  const body = overlayBody();
  if (!body) return;
  const truncatedNote = truncated
    ? `<div style="all:initial;display:block;font-family:system-ui,sans-serif;font-size:12px;color:#e0b46c;margin:-4px 0 12px;">⚠ Résultat incomplet : le texte est trop long, essayez de le découper.</div>`
    : "";
  body.innerHTML = `
    <div style="${resultBoxStyle()}margin-bottom:12px;">${linguaEscape(result)}</div>
    ${truncatedNote}
    <div style="all:initial;display:flex;gap:8px;">
      <button id="lingua-accept" style="${btnStyle("#c8a96e","none","#0e0e10",true)}">Accepter</button>
      <button id="lingua-copy"   style="${btnStyle("#222228","1px solid #2e2e38","#7a7880",false)}">Copier</button>
      <button id="lingua-cancel" style="${btnStyle("rgba(224,108,117,0.12)","1px solid rgba(224,108,117,0.4)","#e06c75",false)}">Annuler</button>
    </div>
  `;
  body.querySelector("#lingua-accept").addEventListener("click", () => {
    replaceSelection(result);
    removeOverlay();
  });
  body.querySelector("#lingua-copy").addEventListener("click", (e) => {
    navigator.clipboard.writeText(result);
    e.target.textContent = "Copié !";
    setTimeout(removeOverlay, 900);
  });
  body.querySelector("#lingua-cancel").addEventListener("click", removeOverlay);
}

function setOverlayError(msg) {
  setOverlayMessage(`⚠ ${linguaEscape(msg)}`, "#e06c75");
}

function setOverlayInfo(msg) {
  setOverlayMessage(linguaEscape(msg), "#5dbf8a");
}

function setOverlayMessage(html, color) {
  const body = overlayBody();
  if (!body) return;
  body.innerHTML = `
    <div style="all:initial;display:block;font-family:system-ui,sans-serif;font-size:13px;color:${color};margin-bottom:12px;">${html}</div>
    <button id="lingua-cancel" style="${btnStyle("#222228","1px solid #2e2e38","#7a7880",false)}">Fermer</button>
  `;
  body.querySelector("#lingua-cancel").addEventListener("click", removeOverlay);
}

// ── Bouton flottant de sélection ──────────────────────────────────────────────

let floatingBtn  = null;
let floatingMenu = null;
let hideFloatingTimer = null;

function getSelectionRect() {
  const el = document.activeElement;
  if (isTextInput(el)) {
    if (el.selectionStart === el.selectionEnd) return null;
    // Pas de rectangle précis pour une sélection dans un champ : on se cale sur le champ
    return el.getBoundingClientRect();
  }
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  return sel.getRangeAt(0).getBoundingClientRect();
}

function showFloatingButton(rect) {
  removeFloatingButton();

  const iconUrl = chrome.runtime.getURL("icons/icon48.png");
  const btn = document.createElement("div");

  const top  = rect.top  - 38;
  const left = rect.left + rect.width / 2 - 14;

  btn.style.cssText = `all:initial;position:fixed;top:${Math.max(4, top)}px;left:${Math.max(4, Math.min(left, window.innerWidth - 32))}px;z-index:2147483646;width:28px;height:28px;border-radius:6px;background:#18181c;border:1.5px solid #2e2e38;box-shadow:0 2px 10px rgba(0,0,0,0.45);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:transform 0.12s ease,box-shadow 0.12s ease;overflow:hidden;`;

  const img = document.createElement("img");
  img.src = iconUrl;
  img.style.cssText = "all:initial;width:20px;height:20px;display:block;pointer-events:none;";
  btn.appendChild(img);

  btn.addEventListener("mousedown", (e) => e.preventDefault());
  btn.addEventListener("mouseenter", () => {
    clearTimeout(hideFloatingTimer);
    btn.style.transform = "scale(1.12)";
    btn.style.boxShadow = "0 4px 16px rgba(0,0,0,0.6)";
    showFloatingMenu(btn);
  });
  btn.addEventListener("mouseleave", () => {
    btn.style.transform = "";
    btn.style.boxShadow = "";
    scheduleHideFloating();
  });

  getShadowRoot().appendChild(btn);
  floatingBtn = btn;
}

function showFloatingMenu(anchorEl) {
  removeFloatingMenu();

  const menu = document.createElement("div");

  const anchorRect = anchorEl.getBoundingClientRect();
  const top  = anchorRect.bottom + 4;
  const left = anchorRect.left   - 60;

  menu.style.cssText = `all:initial;position:fixed;top:${top}px;left:${Math.max(4, Math.min(left, window.innerWidth - 150))}px;z-index:2147483647;background:#18181c;border:1px solid #2e2e38;border-radius:10px;padding:5px;box-shadow:0 6px 24px rgba(0,0,0,0.5);display:flex;flex-direction:column;gap:3px;`;

  const actions = [
    ["🌐", "Traduire",   handleInlineTranslation],
    ["✏️", "Corriger",   handleInlineCorrection],
    ["✦",  "Reformuler", handleInlineRewrite],
  ];
  for (const [icon, label, handler] of actions) {
    const item = menuItem(icon, label);
    item.addEventListener("click", (e) => {
      e.stopPropagation();
      const text = getSelectedText();
      if (text) { removeFloatingButton(); handler(text); }
    });
    menu.appendChild(item);
  }

  // Garde le focus et la sélection dans la page au clic sur le menu
  menu.addEventListener("mousedown", (e) => e.preventDefault());
  menu.addEventListener("mouseenter", () => clearTimeout(hideFloatingTimer));
  menu.addEventListener("mouseleave", scheduleHideFloating);

  getShadowRoot().appendChild(menu);
  floatingMenu = menu;
}

function menuItem(icon, label) {
  const btn = document.createElement("button");
  btn.style.cssText = "all:initial;display:flex;align-items:center;gap:7px;padding:7px 12px;border-radius:7px;cursor:pointer;font-family:system-ui,sans-serif;font-size:13px;color:#f0ede8;white-space:nowrap;width:100%;box-sizing:border-box;";
  btn.innerHTML = `<span style="all:initial;font-size:13px;">${icon}</span><span style="all:initial;font-family:system-ui,sans-serif;font-size:13px;color:#f0ede8;">${label}</span>`;
  btn.addEventListener("mouseenter", () => { btn.style.background = "#2a2a32"; });
  btn.addEventListener("mouseleave", () => { btn.style.background = ""; });
  return btn;
}

function scheduleHideFloating() {
  hideFloatingTimer = setTimeout(removeFloatingButton, 220);
}

function removeFloatingMenu() {
  if (floatingMenu) { floatingMenu.remove(); floatingMenu = null; }
}

function removeFloatingButton() {
  clearTimeout(hideFloatingTimer);
  removeFloatingMenu();
  if (floatingBtn) { floatingBtn.remove(); floatingBtn = null; }
}

document.addEventListener("mouseup", (e) => {
  if (isInsideLingua(e)) return;
  setTimeout(() => {
    if (!getSelectedText()) { removeFloatingButton(); return; }
    const rect = getSelectionRect();
    if (rect && rect.width > 0) showFloatingButton(rect);
  }, 10);
});

document.addEventListener("mousedown", (e) => {
  if (isInsideLingua(e)) return;
  removeFloatingButton();
});

document.addEventListener("selectionchange", () => {
  if (!getSelectedText()) removeFloatingButton();
});

// ── Helpers ────────────────────────────────────────────────────────────────────

function overlayPosition(rect, minHeight) {
  const top  = rect
    ? Math.max(window.scrollY + 8, Math.min(rect.bottom + window.scrollY + 8, window.scrollY + window.innerHeight - minHeight))
    : window.scrollY + 80;
  const left = rect
    ? Math.max(window.scrollX + 8, Math.min(rect.left + window.scrollX, window.scrollX + window.innerWidth - 360))
    : window.scrollX + 20;
  return { top, left };
}

function overlayStyle(top, left) {
  return `all:initial;box-sizing:border-box;position:absolute;top:${top}px;left:${left}px;z-index:2147483647;width:340px;background:#18181c;border:1px solid #2e2e38;border-radius:12px;padding:16px;box-shadow:0 8px 32px rgba(0,0,0,0.5);font-family:system-ui,sans-serif;font-size:13.5px;color:#f0ede8;line-height:1.5;display:block;`;
}

function resultBoxStyle() {
  return "all:initial;display:block;box-sizing:border-box;max-height:320px;overflow-y:auto;background:#222228;border:1px solid #2e2e38;border-radius:8px;padding:10px 12px;font-family:system-ui,sans-serif;font-size:13.5px;color:#f0ede8;line-height:1.6;white-space:pre-wrap;word-break:break-word;";
}

function btnStyle(bg, border, color, bold) {
  return `all:initial;flex:1;padding:9px;background:${bg};border:${border};border-radius:8px;color:${color};font-family:system-ui,sans-serif;font-size:13px;${bold ? "font-weight:600;" : ""}cursor:pointer;text-align:center;`;
}

function spinner(label) {
  return `<div style="all:initial;display:flex;align-items:center;gap:10px;color:#7a7880;font-family:system-ui,sans-serif;font-size:13px;">
    <div style="all:initial;width:16px;height:16px;border:2px solid #2e2e38;border-top-color:#c8a96e;border-radius:50%;animation:lingua-spin 0.7s linear infinite;flex-shrink:0;"></div>
    <span style="all:initial;font-family:system-ui,sans-serif;font-size:13px;color:#7a7880;">${label}</span>
  </div>`;
}

function onOutsideClick(e) {
  if (overlayEl && !isInsideLingua(e)) removeOverlay();
}

function removeOverlay() {
  stopStream();
  if (overlayEl) { overlayEl.remove(); overlayEl = null; }
  document.removeEventListener("mousedown", onOutsideClick);
}

function replaceSelection(newText) {
  const el = savedActiveElement;

  // Champ texte : execCommand garde l'historique d'annulation (Ctrl+Z) et prévient les frameworks
  if (isTextInput(el) && savedInputSelection) {
    const { start, end } = savedInputSelection;
    el.focus();
    el.setSelectionRange(start, end);
    if (!document.execCommand("insertText", false, newText)) {
      el.value = el.value.slice(0, start) + newText + el.value.slice(end);
      el.setSelectionRange(start, start + newText.length);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return;
  }

  if (!savedRange) return;
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(savedRange);

  // Zone éditable (Gmail, Notion…) : on passe par l'éditeur pour qu'il enregistre le changement
  const container = savedRange.commonAncestorContainer;
  const editableEl = (container.nodeType === Node.ELEMENT_NODE ? container : container.parentElement)
    ?.closest('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
  if (editableEl) {
    editableEl.focus();
    sel.removeAllRanges();
    sel.addRange(savedRange);
    if (document.execCommand("insertText", false, newText)) return;
  }

  // Texte non éditable de la page : remplacement direct dans le DOM
  savedRange.deleteContents();
  savedRange.insertNode(document.createTextNode(newText));
  sel.removeAllRanges();
}
