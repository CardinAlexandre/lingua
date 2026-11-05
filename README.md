# Lingua

Correction, traduction et reformulation de texte propulsées par l'IA, disponibles en extension Chrome et en application mobile installable.

## Fonctionnalités

- **Traduction** — Traduisez vers 28 langues avec détection automatique de la langue source, pendant la saisie
- **Correction** — Corrigez orthographe, grammaire, conjugaison et cohérence sémantique (style préservé), avec les modifications surlignées
- **Reformulation** — Améliorez le style et la fluidité d'un texte sans en changer le sens (tons : Neutre, Percutant, Décontracté, Formel)
- **Chat** — Posez n'importe quelle question à l'IA depuis le popup
- **Bouton flottant** — Surlignez du texte sur n'importe quelle page pour faire apparaître le logo Lingua et choisir l'action
- **Overlay inline** — Résultats affichés directement sur la page avec streaming en temps réel, sans changer d'onglet
- **Historique** — Les 30 dernières opérations sont conservées et accessibles depuis le popup
- **Choix automatique du modèle** — Lingua utilise le meilleur modèle Groq disponible et bascule sur un autre en cas de quota épuisé ou de modèle retiré

## Installation de l'extension

1. Téléchargez ou clonez ce dépôt
2. Ouvrez Chrome et allez sur `chrome://extensions/`
3. Activez le **Mode développeur** (interrupteur en haut à droite)
4. Cliquez sur **Charger l'extension non empaquetée**
5. Sélectionnez le dossier `extension/`
6. L'icône Lingua apparaît dans la barre d'outils Chrome

## Configuration

Lingua utilise l'API [Groq](https://console.groq.com), qui propose un niveau gratuit.

1. Créez une clé sur https://console.groq.com/keys
2. Cliquez sur l'icône Lingua puis sur ⚙
3. Collez la clé et enregistrez

La clé est stockée dans votre navigateur et n'est envoyée qu'à l'API Groq.

### Modèles

Les modèles sont essayés dans l'ordre défini par `MODEL_PRIORITY` dans `extension/groq.js` (par défaut `openai/gpt-oss-120b`, puis `openai/gpt-oss-20b`). Si aucun n'est disponible, Lingua utilise un autre modèle de chat proposé par Groq.

## Utilisation

### Depuis le popup

1. Cliquez sur l'icône Lingua dans la barre d'outils
2. Le popup s'ouvre sur l'onglet **Corriger** ; choisissez **Traduire** ou **Reformuler** si besoin
3. Saisissez ou collez votre texte (ou cliquez sur ↖ pour récupérer la sélection active)
4. Cliquez sur le bouton ou appuyez sur `Ctrl+Entrée`

Si du texte est sélectionné dans la page, il est repris et corrigé dès l'ouverture du popup. Dans l'onglet **Traduire**, la traduction se met à jour automatiquement pendant la saisie (désactivable dans les paramètres).

Sous le résultat : **Copier**, **Remplacer** (remplace la sélection d'origine dans la page), **Écouter** et **Réutiliser** (le résultat devient le texte d'entrée, par exemple pour corriger puis traduire). Pendant la génération, le bouton principal permet d'**arrêter**.

Les langues choisies sont mémorisées d'une session à l'autre. En mode **Détection auto**, la langue source identifiée s'affiche sous le sélecteur.

### Depuis le bouton flottant (recommandé)

1. Surlignez du texte sur n'importe quelle page
2. Le logo Lingua apparaît au-dessus de la sélection
3. Survolez-le pour choisir **Traduire**, **Corriger** ou **Reformuler**
4. L'overlay s'ouvre avec le résultat en streaming directement sur la page
5. **Accepter** (ou `Entrée`) remplace le texte sélectionné, y compris dans Gmail, Notion et les autres éditeurs. Une notification permet d'annuler. `Échap` ferme l'overlay, que l'on peut déplacer par son en-tête.

Le bouton flottant peut être masqué sur un site depuis son menu, ou désactivé partout dans les paramètres.

### Depuis le clic droit

1. Sélectionnez du texte sur n'importe quelle page
2. Faites un clic droit et choisissez **Traduire**, **Corriger** ou **Reformuler avec Lingua**

Sur la page, la traduction utilise par défaut votre paire de langues (paramètres) : un texte en langue A est traduit en langue B, tout autre texte en langue A. Le sélecteur de l'overlay permet de choisir une autre langue cible.

### Historique

L'onglet **🕐 Historique** dans le popup conserve les 30 dernières opérations. Cliquez sur une entrée pour la développer, copiez le résultat ou supprimez-la individuellement.

## Application mobile

Le dossier `web/` contient une application web installable (PWA) : mêmes fonctions que le popup (correction, traduction, reformulation, chat, historique), adaptées au téléphone. Elle réutilise `popup.js`, `shared.js`, `groq.js` et `popup.css` de l'extension ; `web/chrome-shim.js` y remplace les API `chrome.*`.

### Hébergement

C'est un site statique, sans serveur ni étape de compilation : il suffit de publier **la racine du dépôt** en HTTPS (`web/` charge des fichiers de `extension/`). L'application se trouve alors sur `/web/`, et la racine y redirige.

`sh deploy/deploy.sh <hôte-ssh>` publie l'application sur le serveur par SSH : un conteneur nginx sur le réseau Docker `proxy`, à exposer en HTTPS via le reverse proxy.

Pour l'essayer en local :

```sh
python -m http.server 8000
# puis ouvrir http://localhost:8000/web/
```

### Installation sur le téléphone

1. Ouvrez l'adresse du site dans Samsung Internet
2. Touchez le menu **≡**, puis **Ajouter la page à** et **Écran d'accueil** (ou l'icône d'installation de la barre d'adresse)
3. Lancez Lingua depuis l'écran d'accueil et collez votre clé Groq

La clé reste sur le téléphone et n'est envoyée qu'à l'API Groq. L'application s'ouvre sans réseau, mais les traitements ont besoin d'une connexion.
