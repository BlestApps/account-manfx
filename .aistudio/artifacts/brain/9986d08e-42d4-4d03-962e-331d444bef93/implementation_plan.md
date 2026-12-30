# Correction de l'URL backend Render dans l'EA MT5 (**v4.32**) & Guide de connexion distante

L'erreur HTTP 405 (`/heartbeat`) et la réponse HTML HTTP 200 (`/commands`) dans MT5 viennent du fait que l'EA généré pointait vers le frontend **Vercel** (`https://account-managerfx.vercel.app`) au lieu du backend **Render** (`https://account-manfx.onrender.com`). Ce plan corrige automatiquement la génération d'URL côté frontend, backend et EA (**v4.32**), met à jour la checklist de connexion distante intégrée à l'application et supprime les derniers libellés Cloudflare résiduels.

## User Review & Critical Decisions

> [!IMPORTANT] Architecture réelle de connexion distante :
> - **Navigateur web (utilisateurs)** : `https://account-managerfx.vercel.app`
> - **Terminaux MT5 distants (Maître et Clients)** : **`https://account-manfx.onrender.com`** uniquement (jamais `vercel.app`, ni localhost, ni relais IP locale).
> - Tous les EAs (sur VPS ou PC distants) se connectent directement en **HTTPS** vers Render avec leur propre jeton Bridge pré-injecté et leur login MT5 verrouillé.

## 1. Overview & Core Concept

- **Ce que cela corrige** : Tout fichier `.mq5` téléchargé depuis *Comptes MT5* ou *Bridge MQL5* cible désormais automatiquement **`https://account-manfx.onrender.com`**.
- **Protection anti-cache MT5** : Si un terminal MT5 avait mémorisé `https://account-managerfx.vercel.app` dans `AM_Bridge_Config_<login>.cfg`, l'EA **v4.32** écrase automatiquement cette URL par la nouvelle URL backend compilée dès le démarrage.
- **Checklist distante intégrée** : La liste d'étapes affichée dans *Bridge MQL5* et dans le guide explique clairement quelle URL ajouter dans *WebRequest* (`https://account-manfx.onrender.com`), comment compiler dans MetaEditor et comment vérifier le statut vert **MT5 Ouvert**.

## 2. User Experience & Visual Design

- **Interface inchangée visuellement** : Seuls les textes techniques (mentionnant encore Cloudflare ou l'URL par défaut) et la checklist de connexion distante sont actualisés.
- **Parcours de connexion pour chaque EA MT5 distant (Maître ou Client)** :
  1. **Autoriser WebRequest dans MT5** : *Outils → Options → Expert Advisors* → cocher *Autoriser WebRequest pour l'URL listée* → ajouter `https://account-manfx.onrender.com` (et cocher *Autoriser le trading algorithmique*).
  2. **Télécharger l'EA clé en main** : depuis `https://account-managerfx.vercel.app` → **Comptes MT5** → bouton **EA .mq5** (ou **Bridge MQL5** → **Télécharger .mq5**).
  3. **Compiler dans MetaEditor** : placer le `.mq5` dans `MQL5/Experts/`, appuyer sur `F7` (0 erreur).
  4. **Attacher sur un graphique** : vérifier que le compte MT5 ouvert correspond au login verrouillé (`AM_DEF_EXPECTED_LOGIN`) — l'EA remonte automatiquement son IP publique, solde, équité et passe **MT5 Ouvert**.

## 3. Key Product Decisions & Trade-Offs

- **Décision 1 — Backend Render comme source de vérité de l'URL EA**
  - *Approche choisie* : Le backend résout son URL publique via `APP_URL` → `RENDER_EXTERNAL_URL` (fourni automatiquement par Render) → `protocol://host` de la requête. Tout paramètre `serverUrl` vide ou pointant vers `*.vercel.app` est automatiquement remplacé par l'URL backend Render.
  - *Pourquoi* : Empêche définitivement la génération d'un EA pointant vers le frontend statique Vercel, même si `VITE_API_URL` n'était pas défini au build Vercel.
- **Décision 2 — Frontend aligné sur `VITE_API_URL` et affichage de l'URL validée**
  - *Approche choisie* : *Comptes MT5* utilise `getApiBaseUrl()` au lieu de `window.location.origin` (et n'envoie jamais `*.vercel.app`). *Bridge MQL5* affiche l'URL réellement validée/injectée par le backend.
  - *Pourquoi* : Zéro divergence entre l'URL affichée à l'écran et celle compilée dans le fichier `.mq5`.
- **Décision 3 — Auto-correction de l'URL `.vercel.app` en cache dans l'EA v4.32**
  - *Approche choisie* : Dans `LoadAndResolveParameters()`, une nouvelle URL compilée (`defUrl != sDefUrl`) ou un cache contenant `.vercel.app` force automatiquement la mise à jour vers `AM_DEF_SERVER_URL`, tout en conservant `Heartbeat`, `Slippage`, `Magic` et tout jeton valide.
  - *Pourquoi* : L'utilisateur n'a pas à supprimer manuellement `AM_Bridge_Config_<login>.cfg` dans `MQL5/Files/Common`.

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

```
┌─────────────────────────────────┐      GET /api/bridge/ea-code      ┌────────────────────────────────────┐
│  Frontend Vercel (Navigateur)   │ ────────────────────────────────► │  Backend Render (API & Bridge)     │
│  account-managerfx.vercel.app   │                                   │  account-manfx.onrender.com        │
│  - Envoie getApiBaseUrl()       │ ◄──────────────────────────────── │  - Remplace automatiquement        │
│  - Checklist distante mise à jr │   .mq5 v4.32 + URL Render exacte  │    toute URL *.vercel.app          │
└─────────────────────────────────┘                                   └─────────────────┬──────────────────┘
                                                                                        │
┌─────────────────────────────────┐      HTTPS (X-Bridge-Token)                         │
│  Chaque MT5 distant (Maître &   │ ────────────────────────────────────────────────────┘
│  Clients sur PC / VPS)          │      POST /api/bridge/heartbeat (200 JSON)
│  - WebRequest: onrender.com     │      GET  /api/bridge/commands  (200 JSON)
│  - EA v4.32 (9 Inputs conservés)│      POST /api/bridge/report    (200 JSON)
│  - Purge auto cache .vercel.app │
└─────────────────────────────────┘
```

- **Changements prévus** :
  - *Backend (`GET /api/bridge/ea-code/:accountId`)* : helper `resolveBackendPublicUrl(req, requestedUrl)` avec rejet automatique de `*.vercel.app` et retour de l'URL effective dans le JSON.
  - *Frontend (`AccountsView`, `BridgeSimulatorView`)* : utilisation de `getApiBaseUrl()` au lieu de `window.location.origin`, affichage de l'URL réellement injectée, et remplacement des derniers textes *Cloudflare* par *Render*.
  - *EA MQL5 **v4.32*** : auto-correction de l'URL en cache si `defUrl != sDefUrl` ou si `sEffUrl` contient `.vercel.app`, mise à jour de `getBridgeChecklist()` et du message d'erreur HTML/non-JSON (remplace *Cloudflare* par *Render*).
- **Vérifications prévues après approbation** :
  - Tests automatisés du helper d'URL backend (URL Vercel, vide, Render, locale) et de l'EA **v4.32** (9 Inputs, auto-correction `.vercel.app`, zéro mention Cloudflare, préfixe masqué 401, accolades équilibrées).
  - Compilation `compile_applet`, `lint_applet` et vérification TypeScript `frontend/` + `backend/`.
