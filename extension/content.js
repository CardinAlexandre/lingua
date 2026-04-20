// content.js — Injecté dans toutes les pages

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
  if (message.type === "CORRECT_INLINE")  handleInlineCorrection(message.text);
  if (message.type === "TRANSLATE_INLINE") handleInlineTranslation(message.text);
  return true;
});

// ── Translation ──────────────────────────────────────────────────────────────

async function handleInlineTranslation(originalText) {
  savedActiveElement = document.activeElement;
  const sel = window.getSelection();
  savedRange = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null;
  const rect = savedRange ? savedRange.getBoundingClientRect() : null;

  const { contextMenuLangB } = await chrome.storage.sync.get(["contextMenuLangB"]);
  const defaultLang = contextMenuLangB || "Anglais";

  showTranslationOverlay(originalText, null, defaultLang, true, rect);
  runTranslation(originalText, defaultLang, rect);
}

function runTranslation(originalText, targetLang, rect) {
  const prompt = `Traduis le texte suivant vers le ${targetLang}. Retourne uniquement la traduction, sans explication ni commentaire.\n\nTexte :\n${originalText}`;

  chrome.runtime.sendMessage({ type: "CALL_AI", prompt }, (response) => {
    if (!overlayEl) return;
    if (response && response.success) {
      showTranslationOverlay(originalText, response.text.trim(), targetLang, false, rect);
    } else {
      showTranslationOverlay(originalText, null, targetLang, false, rect, response?.error || "Erreur inconnue");
    }
  });
}

function showTranslationOverlay(originalText, result, selectedLang, loading, rect, error) {
  removeOverlay();

  const div = document.createElement("div");
  div.id = "lingua-overlay";

  const top  = rect ? Math.min(rect.bottom + window.scrollY + 8, window.scrollY + window.innerHeight - 240) : window.scrollY + 80;
  const left = rect ? Math.max(8, Math.min(rect.left + window.scrollX, window.scrollX + window.innerWidth - 360)) : 20;

  div.style.cssText = overlayStyle(top, left);

  const langOptions = LANGUAGES.map(l =>
    `<option value="${l.value}" ${l.value === selectedLang ? "selected" : ""}>${l.label}</option>`
  ).join("");

  const selectStyle = `all:initial;box-sizing:border-box;width:100%;max-width:308px;background:#222228;border:1px solid #2e2e38;border-radius:8px;color:#f0ede8;font-family:system-ui,sans-serif;font-size:12.5px;padding:7px 10px;cursor:pointer;margin-bottom:10px;display:block;`;

  let bodyHtml = "";
  if (loading) {
    bodyHtml = spinner("Traduction en cours…");
  } else if (error) {
    bodyHtml = `<div style="all:initial;font-family:system-ui,sans-serif;font-size:13px;color:#e06c75;margin-bottom:12px;">⚠ ${error}</div>`;
  } else {
    bodyHtml = `
      <div style="all:initial;display:block;background:#222228;border:1px solid #2e2e38;border-radius:8px;padding:10px 12px;font-family:system-ui,sans-serif;font-size:13.5px;color:#f0ede8;line-height:1.6;margin-bottom:12px;white-space:pre-wrap;">${escapeHtml(result)}</div>
      <div style="all:initial;display:flex;gap:8px;">
        <button id="lingua-accept" style="${btnStyle("#c8a96e", "none", "#0e0e10", true)}">Accepter</button>
        <button id="lingua-copy" style="${btnStyle("#222228", "1px solid #2e2e38", "#7a7880", false)}">Copier</button>
        <button id="lingua-cancel" style="${btnStyle("rgba(224,108,117,0.12)", "1px solid rgba(224,108,117,0.4)", "#e06c75", false)}">Annuler</button>
      </div>
    `;
  }

  div.innerHTML = `
    <div style="all:initial;display:block;font-family:system-ui,sans-serif;font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#7a7880;margin-bottom:8px;">Traduire vers</div>
    <select id="lingua-lang-select" style="${selectStyle}">${langOptions}</select>
    ${bodyHtml}
    <style>@keyframes lingua-spin{to{transform:rotate(360deg)}}</style>
  `;

  document.body.appendChild(div);
  overlayEl = div;

  div.querySelector("#lingua-lang-select")?.addEventListener("change", (e) => {
    const newLang = e.target.value;
    showTranslationOverlay(originalText, null, newLang, true, rect);
    runTranslation(originalText, newLang, rect);
  });

  div.querySelector("#lingua-accept")?.addEventListener("click", () => {
    replaceSelection(result);
    removeOverlay();
  });

  div.querySelector("#lingua-copy")?.addEventListener("click", (e) => {
    navigator.clipboard.writeText(result);
    e.target.textContent = "Copié !";
    setTimeout(removeOverlay, 900);
  });

  div.querySelector("#lingua-cancel")?.addEventListener("click", removeOverlay);

  setTimeout(() => document.addEventListener("mousedown", onOutsideClick), 100);
}

// ── Correction ───────────────────────────────────────────────────────────────

function handleInlineCorrection(originalText) {
  savedActiveElement = document.activeElement;
  const sel = window.getSelection();
  savedRange = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null;
  const rect = savedRange ? savedRange.getBoundingClientRect() : null;

  showCorrectionOverlay(null, true, rect);

  const prompt = `Corrige le texte suivant : orthographe, grammaire, conjugaison, accords et cohérence sémantique (ex: "je n'est pas" → "je n'ai pas"). Ne reformule pas les phrases, ne change pas le style ni le vocabulaire intentionnel de l'auteur. Retourne uniquement le texte corrigé, sans explication.\n\nTexte :\n${originalText}`;

  chrome.runtime.sendMessage({ type: "CALL_AI", prompt }, (response) => {
    if (!overlayEl) return;
    if (response && response.success) {
      const corrected = response.text.trim();
      showCorrectionOverlay(corrected === originalText ? "none" : corrected, false, rect);
    } else {
      showCorrectionOverlay(null, false, rect, response?.error || "Erreur inconnue");
    }
  });
}

function showCorrectionOverlay(corrected, loading, rect, error) {
  removeOverlay();

  const div = document.createElement("div");
  div.id = "lingua-overlay";

  const top  = rect ? Math.min(rect.bottom + window.scrollY + 8, window.scrollY + window.innerHeight - 200) : window.scrollY + 80;
  const left = rect ? Math.max(8, Math.min(rect.left + window.scrollX, window.scrollX + window.innerWidth - 360)) : 20;

  div.style.cssText = overlayStyle(top, left);

  let html = "";
  if (loading) {
    html = spinner("Correction en cours…");
  } else if (error) {
    html = `<div style="all:initial;font-family:system-ui,sans-serif;font-size:13px;color:#e06c75;margin-bottom:12px;">⚠ ${error}</div>${cancelBtn()}`;
  } else if (corrected === "none") {
    html = `<div style="all:initial;font-family:system-ui,sans-serif;font-size:13px;color:#5dbf8a;margin-bottom:12px;">✓ Aucune faute détectée.</div>${cancelBtn()}`;
  } else {
    html = `
      <div style="all:initial;display:block;font-family:system-ui,sans-serif;font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#7a7880;margin-bottom:8px;">Correction proposée</div>
      <div style="all:initial;display:block;background:#222228;border:1px solid #2e2e38;border-radius:8px;padding:10px 12px;font-family:system-ui,sans-serif;font-size:13.5px;color:#f0ede8;line-height:1.6;margin-bottom:12px;white-space:pre-wrap;">${escapeHtml(corrected)}</div>
      <div style="all:initial;display:flex;gap:8px;">
        <button id="lingua-accept" style="${btnStyle("#c8a96e", "none", "#0e0e10", true)}">Accepter</button>
        <button id="lingua-cancel" style="${btnStyle("rgba(224,108,117,0.12)", "1px solid rgba(224,108,117,0.4)", "#e06c75", false)}">Annuler</button>
      </div>
    `;
  }

  div.innerHTML = html + `<style>@keyframes lingua-spin{to{transform:rotate(360deg)}}</style>`;
  document.body.appendChild(div);
  overlayEl = div;

  div.querySelector("#lingua-accept")?.addEventListener("click", () => {
    replaceSelection(corrected);
    removeOverlay();
  });
  div.querySelector("#lingua-cancel")?.addEventListener("click", removeOverlay);

  setTimeout(() => document.addEventListener("mousedown", onOutsideClick), 100);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function overlayStyle(top, left) {
  return `all:initial;position:absolute;top:${top}px;left:${left}px;z-index:2147483647;width:340px;background:#18181c;border:1px solid #2e2e38;border-radius:12px;padding:16px;box-shadow:0 8px 32px rgba(0,0,0,0.5);font-family:system-ui,sans-serif;font-size:13.5px;color:#f0ede8;line-height:1.5;`;
}

function btnStyle(bg, border, color, bold) {
  return `all:initial;flex:1;padding:9px;background:${bg};border:${border};border-radius:8px;color:${color};font-family:system-ui,sans-serif;font-size:13px;${bold ? "font-weight:600;" : ""}cursor:pointer;text-align:center;`;
}

function cancelBtn() {
  return `<button id="lingua-cancel" style="${btnStyle("rgba(224,108,117,0.12)", "1px solid rgba(224,108,117,0.4)", "#e06c75", false)}">Annuler</button>`;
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
    const end = el.selectionEnd;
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
