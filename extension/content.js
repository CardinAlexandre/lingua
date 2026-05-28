// content.js — Injecté dans toutes les pages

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
let overlayEl = null;

const LANGUAGES = [
  { value: "Français",             label: "Français" },
  { value: "Anglais",              label: "Anglais" },
  { value: "Espagnol",             label: "Espagnol" },
  { value: "Allemand",             label: "Allemand" },
  { value: "Arabe",                label: "Arabe" },
  { value: "Chinois simplifié",    label: "Chinois (simplifié)" },
  { value: "Chinois traditionnel", label: "Chinois (traditionnel)" },
  { value: "Coréen",               label: "Coréen" },
  { value: "Danois",               label: "Danois" },
  { value: "Grec",                 label: "Grec" },
  { value: "Hébreu",               label: "Hébreu" },
  { value: "Hindi",                label: "Hindi" },
  { value: "Hongrois",             label: "Hongrois" },
  { value: "Indonésien",           label: "Indonésien" },
  { value: "Italien",              label: "Italien" },
  { value: "Japonais",             label: "Japonais" },
  { value: "Néerlandais",          label: "Néerlandais" },
  { value: "Norvégien",            label: "Norvégien" },
  { value: "Persan",               label: "Persan" },
  { value: "Polonais",             label: "Polonais" },
  { value: "Portugais",            label: "Portugais" },
  { value: "Roumain",              label: "Roumain" },
  { value: "Russe",                label: "Russe" },
  { value: "Suédois",              label: "Suédois" },
  { value: "Thaï",                 label: "Thaï" },
  { value: "Turc",                 label: "Turc" },
  { value: "Ukrainien",            label: "Ukrainien" },
  { value: "Vietnamien",           label: "Vietnamien" },
];

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GET_SELECTION") {
    const selection = window.getSelection()?.toString()?.trim() || "";
    sendResponse({ text: selection });
  }
  if (message.type === "CORRECT_INLINE")   handleInlineCorrection(message.text);
  if (message.type === "TRANSLATE_INLINE") handleInlineTranslation(message.text);
  if (message.type === "REWRITE_INLINE")   handleInlineRewrite(message.text);
  return true;
});

// ── Helpers pour le streaming via port ────────────────────────────────────────

function streamViaPort(prompt, onChunk, onDone, onError) {
  const port = chrome.runtime.connect({ name: "lingua-stream" });
  port.onMessage.addListener(({ chunk, done, error }) => {
    if (error)  { onError(error); port.disconnect(); return; }
    if (chunk)  { onChunk(chunk); }
    if (done)   { onDone(); port.disconnect(); }
  });
  port.postMessage({ prompt });
  return port;
}

async function addToHistory(entry) {
  const { history = [] } = await chrome.storage.local.get("history");
  const updated = [{ ...entry, id: Date.now(), ts: Date.now() }, ...history].slice(0, 30);
  chrome.storage.local.set({ history: updated });
}

// ── Translation ───────────────────────────────────────────────────────────────

async function handleInlineTranslation(originalText) {
  savedActiveElement = document.activeElement;
  const sel = window.getSelection();
  savedRange = sel?.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null;
  const rect = savedRange ? savedRange.getBoundingClientRect() : null;

  const { contextMenuLangB } = await chrome.storage.sync.get(["contextMenuLangB"]);
  const targetLang = contextMenuLangB || "Anglais";

  buildTranslationOverlay(originalText, targetLang, rect);
  runTranslationStream(originalText, targetLang, rect);
}

function runTranslationStream(originalText, targetLang, rect) {
  const prompt = `Traduis le texte suivant vers le ${targetLang}. Retourne uniquement la traduction, sans explication ni commentaire.\n\nTexte :\n${originalText}`;
  let accumulated = "";

  streamViaPort(
    prompt,
    (chunk) => {
      accumulated += chunk;
      setOverlayStreamText(accumulated);
    },
    () => {
      const result = accumulated.trim();
      setOverlayResult(result, () => {
        replaceSelection(result);
        removeOverlay();
      });
      addToHistory({ type: "translate", input: originalText, output: result, meta: `→ ${targetLang}` });
    },
    (error) => setOverlayError(error)
  );
}

function buildTranslationOverlay(originalText, selectedLang, rect) {
  removeOverlay();
  const { top, left } = overlayPosition(rect, 240);
  const div = document.createElement("div");
  div.id = "lingua-overlay";
  div.style.cssText = overlayStyle(top, left);

  const langOptions = LANGUAGES.map(l =>
    `<option value="${l.value}" ${l.value === selectedLang ? "selected" : ""}>${l.label}</option>`
  ).join("");

  const selectStyle = `all:initial;box-sizing:border-box;width:100%;max-width:308px;background:#222228;border:1px solid #2e2e38;border-radius:8px;color:#f0ede8;font-family:system-ui,sans-serif;font-size:12.5px;padding:7px 10px;cursor:pointer;margin-bottom:10px;display:block;`;

  div.innerHTML = `
    <div style="all:initial;display:block;font-family:system-ui,sans-serif;font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#7a7880;margin-bottom:8px;">Traduire vers</div>
    <select id="lingua-lang-select" style="${selectStyle}">${langOptions}</select>
    <div id="lingua-overlay-body">${spinner("Traduction en cours…")}</div>
    <style>@keyframes lingua-spin{to{transform:rotate(360deg)}}</style>
  `;

  document.body.appendChild(div);
  overlayEl = div;

  div.querySelector("#lingua-lang-select")?.addEventListener("change", (e) => {
    const newLang = e.target.value;
    setOverlaySpinner("Traduction en cours…");
    runTranslationStream(originalText, newLang, rect);
  });

  setTimeout(() => document.addEventListener("mousedown", onOutsideClick), 100);
}

// ── Correction ────────────────────────────────────────────────────────────────

async function handleInlineCorrection(originalText) {
  savedActiveElement = document.activeElement;
  const sel = window.getSelection();
  savedRange = sel?.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null;
  const rect = savedRange ? savedRange.getBoundingClientRect() : null;

  buildActionOverlay("Correction en cours…", rect);

  const langName = await detectInputLanguage(originalText);
  const langInstruction = langName
    ? `IMPORTANT: Your response must be in ${langName}. Do not translate.`
    : `IMPORTANT: Ta réponse doit être dans la même langue que le texte dans les balises <input>. Ne traduis pas.`;
  const prompt = `Corrige le texte ci-dessous : orthographe, grammaire, conjugaison, accords et cohérence sémantique. Ne reformule pas les phrases, ne change pas le style ni le vocabulaire intentionnel de l'auteur. Retourne uniquement le texte corrigé, sans explication.\n\n<input>\n${originalText}\n</input>\n\n${langInstruction}`;
  let accumulated = "";

  streamViaPort(
    prompt,
    (chunk) => { accumulated += chunk; setOverlayStreamText(accumulated); },
    () => {
      const corrected = accumulated.trim();
      if (corrected === originalText) {
        setOverlayInfo("✓ Aucune faute détectée.");
      } else {
        setOverlayResult(corrected, () => { replaceSelection(corrected); removeOverlay(); });
        addToHistory({ type: "correct", input: originalText, output: corrected, meta: "Neutre" });
      }
    },
    (error) => setOverlayError(error)
  );
}

// ── Reformulation ─────────────────────────────────────────────────────────────

async function handleInlineRewrite(originalText) {
  savedActiveElement = document.activeElement;
  const sel = window.getSelection();
  savedRange = sel?.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null;
  const rect = savedRange ? savedRange.getBoundingClientRect() : null;

  buildActionOverlay("Reformulation en cours…", rect);

  const langName = await detectInputLanguage(originalText);
  const langInstruction = langName
    ? `IMPORTANT: Your response must be in ${langName}. Do not translate.`
    : `IMPORTANT: Ta réponse doit être dans la même langue que le texte dans les balises <input>. Ne traduis pas.`;
  const prompt = `Reformule le texte ci-dessous en améliorant le style et la fluidité, sans changer le sens ni les idées. Retourne uniquement le texte reformulé, sans explication.\n\n<input>\n${originalText}\n</input>\n\n${langInstruction}`;
  let accumulated = "";

  streamViaPort(
    prompt,
    (chunk) => { accumulated += chunk; setOverlayStreamText(accumulated); },
    () => {
      const rewritten = accumulated.trim();
      setOverlayResult(rewritten, () => { replaceSelection(rewritten); removeOverlay(); });
      addToHistory({ type: "rewrite", input: originalText, output: rewritten, meta: "Neutre" });
    },
    (error) => setOverlayError(error)
  );
}

// ── Gestion de l'overlay body ─────────────────────────────────────────────────

function buildActionOverlay(loadingLabel, rect) {
  removeOverlay();
  const { top, left } = overlayPosition(rect, 200);
  const div = document.createElement("div");
  div.id = "lingua-overlay";
  div.style.cssText = overlayStyle(top, left);
  div.innerHTML = `
    <div id="lingua-overlay-body">${spinner(loadingLabel)}</div>
    <style>@keyframes lingua-spin{to{transform:rotate(360deg)}}</style>
  `;
  document.body.appendChild(div);
  overlayEl = div;
  setTimeout(() => document.addEventListener("mousedown", onOutsideClick), 100);
}

function setOverlaySpinner(label) {
  const body = overlayEl?.querySelector("#lingua-overlay-body");
  if (body) body.innerHTML = spinner(label);
}

function setOverlayStreamText(text) {
  const body = overlayEl?.querySelector("#lingua-overlay-body");
  if (!body) return;
  let el = body.querySelector("#lingua-stream-text");
  if (!el) {
    body.innerHTML = `<div id="lingua-stream-text" style="all:initial;display:block;background:#222228;border:1px solid #2e2e38;border-radius:8px;padding:10px 12px;font-family:system-ui,sans-serif;font-size:13.5px;color:#f0ede8;line-height:1.6;white-space:pre-wrap;opacity:0.85;"></div>`;
    el = body.querySelector("#lingua-stream-text");
  }
  el.textContent = text;
}

function setOverlayResult(result, onAccept) {
  const body = overlayEl?.querySelector("#lingua-overlay-body");
  if (!body) return;
  body.innerHTML = `
    <div style="all:initial;display:block;background:#222228;border:1px solid #2e2e38;border-radius:8px;padding:10px 12px;font-family:system-ui,sans-serif;font-size:13.5px;color:#f0ede8;line-height:1.6;margin-bottom:12px;white-space:pre-wrap;">${escapeHtml(result)}</div>
    <div style="all:initial;display:flex;gap:8px;">
      <button id="lingua-accept" style="${btnStyle("#c8a96e","none","#0e0e10",true)}">Accepter</button>
      <button id="lingua-copy"   style="${btnStyle("#222228","1px solid #2e2e38","#7a7880",false)}">Copier</button>
      <button id="lingua-cancel" style="${btnStyle("rgba(224,108,117,0.12)","1px solid rgba(224,108,117,0.4)","#e06c75",false)}">Annuler</button>
    </div>
  `;
  body.querySelector("#lingua-accept")?.addEventListener("click", onAccept);
  body.querySelector("#lingua-copy")?.addEventListener("click", (e) => {
    navigator.clipboard.writeText(result);
    e.target.textContent = "Copié !";
    setTimeout(removeOverlay, 900);
  });
  body.querySelector("#lingua-cancel")?.addEventListener("click", removeOverlay);
}

function setOverlayError(msg) {
  const body = overlayEl?.querySelector("#lingua-overlay-body");
  if (!body) return;
  body.innerHTML = `
    <div style="all:initial;font-family:system-ui,sans-serif;font-size:13px;color:#e06c75;margin-bottom:12px;">⚠ ${escapeHtml(msg)}</div>
    <button id="lingua-cancel" style="${btnStyle("rgba(224,108,117,0.12)","1px solid rgba(224,108,117,0.4)","#e06c75",false)}">Fermer</button>
  `;
  body.querySelector("#lingua-cancel")?.addEventListener("click", removeOverlay);
}

function setOverlayInfo(msg) {
  const body = overlayEl?.querySelector("#lingua-overlay-body");
  if (!body) return;
  body.innerHTML = `
    <div style="all:initial;font-family:system-ui,sans-serif;font-size:13px;color:#5dbf8a;margin-bottom:12px;">${msg}</div>
    <button id="lingua-cancel" style="${btnStyle("rgba(224,108,117,0.12)","1px solid rgba(224,108,117,0.4)","#e06c75",false)}">Fermer</button>
  `;
  body.querySelector("#lingua-cancel")?.addEventListener("click", removeOverlay);
}

// ── Bouton flottant de sélection ──────────────────────────────────────────────

let floatingBtn  = null;
let floatingMenu = null;
let hideFloatingTimer = null;

function getSelectionRect() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  return sel.getRangeAt(0).getBoundingClientRect();
}

function showFloatingButton(rect) {
  removeFloatingButton();

  const iconUrl = chrome.runtime.getURL("icons/icon48.png");
  const btn = document.createElement("div");
  btn.id = "lingua-floating-btn";

  const top  = rect.top  - 38;
  const left = rect.left + rect.width / 2 - 14;

  btn.style.cssText = `all:initial;position:fixed;top:${Math.max(4, top)}px;left:${Math.max(4, left)}px;z-index:2147483646;width:28px;height:28px;border-radius:6px;background:#18181c;border:1.5px solid #2e2e38;box-shadow:0 2px 10px rgba(0,0,0,0.45);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:transform 0.12s ease,box-shadow 0.12s ease;overflow:hidden;`;

  const img = document.createElement("img");
  img.src = iconUrl;
  img.style.cssText = "all:initial;width:20px;height:20px;display:block;pointer-events:none;";
  btn.appendChild(img);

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

  document.body.appendChild(btn);
  floatingBtn = btn;
}

function showFloatingMenu(anchorEl) {
  removeFloatingMenu();

  const menu = document.createElement("div");
  menu.id = "lingua-floating-menu";

  const anchorRect = anchorEl.getBoundingClientRect();
  const top  = anchorRect.bottom + 4;
  const left = anchorRect.left   - 60;

  menu.style.cssText = `all:initial;position:fixed;top:${top}px;left:${Math.max(4, left)}px;z-index:2147483647;background:#18181c;border:1px solid #2e2e38;border-radius:10px;padding:5px;box-shadow:0 6px 24px rgba(0,0,0,0.5);display:flex;flex-direction:column;gap:3px;`;

  const btnTranslate = menuItem("🌐", "Traduire");
  const btnCorrect   = menuItem("✏️", "Corriger");
  const btnRewrite   = menuItem("✦",  "Reformuler");

  btnTranslate.addEventListener("click", (e) => {
    e.stopPropagation();
    const text = window.getSelection()?.toString()?.trim();
    if (text) { removeFloatingButton(); handleInlineTranslation(text); }
  });
  btnCorrect.addEventListener("click", (e) => {
    e.stopPropagation();
    const text = window.getSelection()?.toString()?.trim();
    if (text) { removeFloatingButton(); handleInlineCorrection(text); }
  });
  btnRewrite.addEventListener("click", (e) => {
    e.stopPropagation();
    const text = window.getSelection()?.toString()?.trim();
    if (text) { removeFloatingButton(); handleInlineRewrite(text); }
  });

  menu.appendChild(btnTranslate);
  menu.appendChild(btnCorrect);
  menu.appendChild(btnRewrite);

  menu.addEventListener("mouseenter", () => clearTimeout(hideFloatingTimer));
  menu.addEventListener("mouseleave", scheduleHideFloating);

  document.body.appendChild(menu);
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
  if (e.target.closest?.("#lingua-floating-btn, #lingua-floating-menu, #lingua-overlay")) return;
  setTimeout(() => {
    const sel = window.getSelection();
    const text = sel?.toString()?.trim();
    if (!text) { removeFloatingButton(); return; }
    const rect = getSelectionRect();
    if (rect && rect.width > 0) showFloatingButton(rect);
  }, 10);
});

document.addEventListener("mousedown", (e) => {
  if (e.target.closest?.("#lingua-floating-btn, #lingua-floating-menu")) return;
  removeFloatingButton();
});

document.addEventListener("selectionchange", () => {
  const text = window.getSelection()?.toString()?.trim();
  if (!text) removeFloatingButton();
});

// ── Helpers ────────────────────────────────────────────────────────────────────

function overlayPosition(rect, minHeight) {
  const top  = rect
    ? Math.min(rect.bottom + window.scrollY + 8, window.scrollY + window.innerHeight - minHeight)
    : window.scrollY + 80;
  const left = rect
    ? Math.max(8, Math.min(rect.left + window.scrollX, window.scrollX + window.innerWidth - 360))
    : 20;
  return { top, left };
}

function overlayStyle(top, left) {
  return `all:initial;position:absolute;top:${top}px;left:${left}px;z-index:2147483647;width:340px;background:#18181c;border:1px solid #2e2e38;border-radius:12px;padding:16px;box-shadow:0 8px 32px rgba(0,0,0,0.5);font-family:system-ui,sans-serif;font-size:13.5px;color:#f0ede8;line-height:1.5;`;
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
  if (overlayEl && !overlayEl.contains(e.target)) removeOverlay();
}

function removeOverlay() {
  if (overlayEl) { overlayEl.remove(); overlayEl = null; }
  document.removeEventListener("mousedown", onOutsideClick);
}

function replaceSelection(newText) {
  const el = savedActiveElement;
  if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) {
    const start = el.selectionStart;
    const end   = el.selectionEnd;
    el.focus();
    el.value = el.value.slice(0, start) + newText + el.value.slice(end);
    el.setSelectionRange(start, start + newText.length);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (savedRange) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(savedRange);
    savedRange.deleteContents();
    savedRange.insertNode(document.createTextNode(newText));
    sel.removeAllRanges();
    return;
  }
  document.execCommand("insertText", false, newText);
}

function escapeHtml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
