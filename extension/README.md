# Lingua — Extension Chrome

Extension Chrome de traduction, correction et reformulation de texte propulsée par l'IA, directement dans votre navigateur.

## Fonctionnalités

- **Traduction** — Traduisez vers 28 langues avec détection automatique de la langue source
- **Correction** — Corrigez orthographe, grammaire, conjugaison et cohérence sémantique (style préservé)
- **Reformulation** — Améliorez le style et la fluidité d'un texte sans en changer le sens (tons : Neutre, Percutant, Décontracté, Formel)
- **Bouton flottant** — Surlignez du texte sur n'importe quelle page pour faire apparaître le logo Lingua et choisir l'action
- **Overlay inline** — Résultats affichés directement sur la page avec streaming en temps réel, sans changer d'onglet
- **Historique** — Les 30 dernières opérations sont conservées et accessibles depuis le popup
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
2. Choisissez l'onglet **Traduire**, **Corriger** ou **Reformuler**
3. Saisissez ou collez votre texte (ou cliquez sur ↖ pour récupérer la sélection active)
4. Cliquez sur le bouton ou appuyez sur `Ctrl+Entrée`

Les langues choisies sont mémorisées d'une session à l'autre. En mode **Détection auto**, la langue source identifiée s'affiche sous le sélecteur.

### Depuis le bouton flottant (recommandé)

1. Surlignez du texte sur n'importe quelle page
2. Le logo Lingua apparaît au-dessus de la sélection
3. Survolez-le pour choisir **Traduire**, **Corriger** ou **Reformuler**
4. L'overlay s'ouvre avec le résultat en streaming directement sur la page

### Depuis le clic droit

1. Sélectionnez du texte sur n'importe quelle page
2. Faites un clic droit et choisissez **Traduire**, **Corriger** ou **Reformuler avec Lingua**

> Pour la traduction via clic droit, la paire de langues est configurable dans les paramètres (section *Menu contextuel*).

### Historique

L'onglet **🕐 Historique** dans le popup conserve les 30 dernières opérations. Cliquez sur une entrée pour la développer, copiez le résultat ou supprimez-la individuellement.
