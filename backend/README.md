# Lingua — Backend

Serveur proxy Node.js/Express qui fait le lien entre l'extension Chrome et les fournisseurs d'IA. Il garde la clé API côté serveur, hors de portée de l'extension.

## Rôle

L'extension envoie uniquement les prompts au backend. C'est le backend qui détient la clé API et qui appelle Groq (ou tout autre fournisseur configuré). Cela évite d'exposer la clé dans le navigateur de l'utilisateur.

## Endpoints

| Méthode | Route | Description |
|---|---|---|
| `POST` | `/api/chat` | Envoie un prompt au modèle IA et retourne la réponse |
| `GET` | `/health` | Vérifie que le serveur est en ligne |
| `GET` | `/config` | Retourne l'URL publique du backend (auto-configuration de l'extension) |

## Installation

```bash
npm install
cp .env.example .env
# Éditez .env avec vos valeurs
npm run dev
```

## Variables d'environnement

| Variable | Obligatoire | Description |
|---|---|---|
| `GROQ_API_KEY` | Oui | Clé API Groq (obtenez-en une sur console.groq.com) |
| `BACKEND_URL` | Non | URL publique du serveur (défaut: `http://localhost:3000`) |
| `PORT` | Non | Port d'écoute (défaut: `3000`) |
| `ALLOWED_ORIGINS` | Non | Origines CORS supplémentaires séparées par des virgules |

## Déploiement avec Docker

```bash
# Build multi-plateforme (amd64 + arm64)
docker buildx create --use --name multibuilder --driver docker-container
docker buildx build --platform linux/amd64,linux/arm64 \
  -t votre-registry/lingua-backend:latest \
  --push .

# Lancer le container
docker run -p 3000:3000 \
  -e GROQ_API_KEY=gsk_xxxxx \
  -e BACKEND_URL=https://votre-domaine.com \
  votre-registry/lingua-backend:latest
```

## Déploiement avec Docker Compose (Portainer)

Utilisez le fichier `docker-compose.yml` fourni. Configurez les variables d'environnement directement dans l'interface Portainer (onglet **Env**).
