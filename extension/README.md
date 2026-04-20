# Lingua — Extension Chrome

Extension Chrome de traduction et correction de texte propulsée par l'IA, directement dans votre navigateur.

## Fonctionnalités

- **Traduction** — Traduisez du texte vers 28 langues depuis le popup ou via le clic droit
- **Correction** — Corrigez orthographe, grammaire, conjugaison et cohérence sémantique
- **Overlay inline** — Résultats affichés directement sur la page, sans changer d'onglet
- **Multi-fournisseurs** — Groq, Gemini, Mistral, OpenAI, ou un modèle auto-hébergé

## Installation

1. Téléchargez ou clonez ce dépôt
2. Ouvrez Chrome et allez sur `chrome://extensions/`
3. Activez le **Mode développeur** (interrupteur en haut à droite)
4. Cliquez sur **Charger l'extension non empaquetée**
5. Sélectionnez le dossier `extension/`
6. L'icône Lingua apparaît dans la barre d'outils Chrome

## Configuration

Cliquez sur l'icône Lingua puis sur ⚙ pour accéder aux paramètres.

### Mode Backend sécurisé (recommandé, gratuit)

Utilise notre serveur avec une clé Groq partagée. Aucune configuration requise, sélectionnez simplement **Backend sécurisé** et enregistrez.

### Mode Appel direct

Utilisez votre propre clé API auprès d'un fournisseur :

| Fournisseur | Tier gratuit | Lien |
|---|---|---|
| Groq | Oui | https://console.groq.com/keys |
| Google Gemini | Oui | https://aistudio.google.com/apikey |
| Mistral AI | Non | https://console.mistral.ai/api-keys |
| OpenAI | Non | https://platform.openai.com/api-keys |

### Mode Auto-hébergé

Si vous disposez d'un modèle local (Ollama, LM Studio…) exposant une API compatible OpenAI, sélectionnez **Auto-hébergé** et renseignez l'URL de votre endpoint (ex: `http://localhost:11434/v1`).

## Utilisation

### Depuis le popup
1. Cliquez sur l'icône Lingua dans la barre d'outils
2. Choisissez l'onglet **Traduire** ou **Corriger**
3. Saisissez ou collez votre texte
4. Cliquez sur le bouton ou appuyez sur `Ctrl+Entrée`

### Depuis le clic droit
1. Sélectionnez du texte sur n'importe quelle page
2. Faites un clic droit
3. Choisissez **Traduire avec Lingua** ou **Corriger avec Lingua**
4. Un overlay apparaît directement sur la page avec le résultat

Pour la traduction via clic droit, la paire de langues utilisée est configurable dans les paramètres (section *Menu contextuel*).
