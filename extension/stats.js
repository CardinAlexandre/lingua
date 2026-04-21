const MODEL_LABELS = {
  "llama-3.3-70b-versatile": "Llama 3.3 · 70B Versatile",
  "llama-3.1-8b-instant":    "Llama 3.1 · 8B Instant (fallback 429)",
};

async function loadStats() {
  const container = document.getElementById("statsContainer");
  container.innerHTML = `<div class="empty-state"><span class="spinner"></span>Chargement…</div>`;

  try {
    const { backendUrl } = await chrome.storage.sync.get("backendUrl");
    const url = backendUrl || "https://lingua-api.example.com";
    const res = await fetch(`${url}/stats`);
    if (!res.ok) throw new Error(`Erreur serveur (${res.status})`);
    const data = await res.json();

    const models = Object.values(data);

    if (models.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="icon">💤</div>
          Aucune donnée disponible.<br/>
          Effectuez une traduction ou correction d'abord.
        </div>`;
      return;
    }

    container.innerHTML = models.map(renderModelCard).join("");
  } catch (err) {
    container.innerHTML = `<div class="error-box">⚠ Impossible de contacter le backend.<br/>${err.message}</div>`;
  }
}

function renderModelCard(stat) {
  const label = MODEL_LABELS[stat.model] || stat.model;
  const updatedAt = stat.updatedAt ? new Date(stat.updatedAt).toLocaleTimeString("fr-FR") : "—";

  const reqUsed      = (stat.limitRequests ?? 0) - (stat.remainingRequests ?? 0);
  const reqLimit     = stat.limitRequests ?? 0;
  const reqPercent   = reqLimit > 0 ? Math.min(100, Math.round((reqUsed / reqLimit) * 100)) : 0;

  const tokUsed      = (stat.limitTokens ?? 0) - (stat.remainingTokens ?? 0);
  const tokLimit     = stat.limitTokens ?? 0;
  const tokPercent   = tokLimit > 0 ? Math.min(100, Math.round((tokUsed / tokLimit) * 100)) : 0;

  return `
    <div class="model-card">
      <div class="model-header">
        <span class="model-name">${label}</span>
        <span class="model-updated">Mis à jour à ${updatedAt}</span>
      </div>

      <div class="stat-row">
        <div class="stat-label">
          <span>Requêtes (aujourd'hui)</span>
          <span class="stat-value">${reqUsed.toLocaleString()} / ${reqLimit.toLocaleString()}</span>
        </div>
        <div class="progress-track">
          <div class="progress-bar ${barColor(reqPercent)}" style="width:${reqPercent}%"></div>
        </div>
        ${stat.resetRequests ? `<div class="reset-hint">Réinitialisation dans ${stat.resetRequests}</div>` : ""}
      </div>

      <div class="stat-row">
        <div class="stat-label">
          <span>Tokens (par minute)</span>
          <span class="stat-value">${tokUsed.toLocaleString()} / ${tokLimit.toLocaleString()}</span>
        </div>
        <div class="progress-track">
          <div class="progress-bar ${barColor(tokPercent)}" style="width:${tokPercent}%"></div>
        </div>
        ${stat.resetTokens ? `<div class="reset-hint">Réinitialisation dans ${stat.resetTokens}</div>` : ""}
      </div>
    </div>
  `;
}

function barColor(percent) {
  if (percent >= 90) return "bar-red";
  if (percent >= 70) return "bar-yellow";
  return "bar-green";
}

document.getElementById("refreshBtn").addEventListener("click", loadStats);

loadStats();
