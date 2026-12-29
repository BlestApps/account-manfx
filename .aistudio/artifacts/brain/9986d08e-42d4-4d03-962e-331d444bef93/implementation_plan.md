# Migration vers Vercel, Render et Supabase + Correctif EA MT5 v4.31

Ce plan réorganise le projet en deux applications distinctes (`frontend/` pour Vercel et `backend/` pour Render), supprime intégralement les fichiers Cloudflare, prépare la base de données PostgreSQL pour Supabase (schéma Prisma, SQL complet, scripts de vérification et d'import) et inclut le correctif/diagnostic HTTP 401 de l'EA MT5 **v4.31** pour le compte Maître `#6142307`.

## User Review & Critical Decisions

> [!IMPORTANT] Décisions confirmées :
> - **Séparation physique avec scripts racine** : Le code sera déplacé dans `frontend/` et `backend/`, avec des scripts racine légers afin que l'aperçu AI Studio continue de démarrer sur le port `3000` sans interruption.
> - **Supabase PostgreSQL préparé clé en main** : Génération du schéma Prisma PostgreSQL (24 tables), du script SQL complet idempotent et des scripts CLI d'initialisation et d'import depuis SQLite vers Supabase.
> - **Suppression complète de Cloudflare** : Tous les fichiers, configurations, migrations D1 et dépendances Cloudflare/Wrangler/Hono sont supprimés immédiatement.
> - **Correctif EA MT5 v4.31 inclus** : Priorité au nouveau jeton compilé, nettoyage des caractères invisibles, diagnostic HTTP 401 masqué (préfixe, longueur, source, erreur serveur exacte), blocage des téléchargements obsolètes et contrôle de doublons de login.

> [!WARNING] Précision importante sur Supabase et l'exécution serveur :
> - AI Studio ne peut pas créer de projet directement dans votre compte Supabase personnel : vous créerez le projet Supabase (2 min), puis appliquerez le script SQL fourni et renseignerez `DATABASE_URL` / `DIRECT_URL` sur Render.
> - Le moteur métier actuel de trading/MT5 repose sur un grand ensemble de requêtes SQLite synchrones (~13 000 lignes). Pour éviter toute régression critique sur l'exécution des ordres, **la migration se fait en toute sécurité** : (1) dès maintenant, séparation Vercel/Render, suppression Cloudflare, schéma/SQL/scripts Supabase complets + couche de connexion/santé PostgreSQL Prisma + import des données SQLite vers Supabase ; (2) le runtime Render tourne immédiatement de manière fiable (disque persistant SQLite + synchronisation/export Supabase optionnel) et le portage intégral des routes métier vers des requêtes PostgreSQL asynchrones pourra être fait progressivement une fois votre instance Supabase branchée.

## 1. Overview & Core Concept

- **Ce que cela fait** : Remplace l'architecture Cloudflare Workers/D1 par une stack standard et facile à exploiter : **Vercel** héberge l'interface React/Vite (`frontend/`), **Render** héberge l'API Express + WebSocket + service Telegram + bridge MT5 (`backend/`), et **Supabase** accueille la base de données **PostgreSQL**.
- **Pour qui** : L'opérateur de la plateforme Account Manager MAM gérant les comptes Maître (`#6142307`) et clients MT5.
- **Valeur clé** : Débogage clair (logs Render en direct, console SQL Supabase native, aucun cold-crash Cloudflare 1101/CPU limit), séparation nette frontend/backend, et résolution définitive des erreurs 401 opaques sur MT5.

## 2. User Experience & Visual Design

- **Interface web inchangée visuellement** : Toute la charte graphique, les tableaux, modales, graphiques, thèmes clair/sombre et flux métier existants sont préservés à l'identique.
- **Parcours Bridge MT5 amélioré (v4.31)** :
  - Indicateur discret de cohérence du jeton (préfixe actif, statut clé en main, alerte immédiate si deux fiches partagent le même login `#6142307`).
  - Verrouillage automatique des boutons *Copier* et *Télécharger .mq5* tant que le nouveau code généré après rotation n'est pas arrivé.
  - Les 9 paramètres `input` visibles dans MT5 (sans code d'appairage) et la sauvegarde automatique des jetons valides sont conservés.
- **Connexion transparente entre Vercel et Render** :
  - Le client web utilise automatiquement `VITE_API_URL` (et `wss://` correspondant) en production Vercel, tout en restant en même origine dans l'aperçu local AI Studio.
  - Double support session sécurisée (cookie compatible cross-site + en-tête `Authorization: Bearer`) pour éviter les blocages de cookies tiers dans Safari/Chrome entre `*.vercel.app` et `*.onrender.com`.

## 3. Key Product Decisions & Trade-Offs

- **Décision 1 — Séparation `frontend/` + `backend/` avec orchestration racine**
  - *Approche choisie* : Deux applications autonomes avec chacune son `package.json`, son `tsconfig.json`, son `.env.example` et sa config de déploiement (`vercel.json` / `render.yaml`), pilotées depuis la racine pour l'aperçu AI Studio et le build global.
  - *Pourquoi* : Déploiement direct sur Vercel (Root Directory = `frontend`) et Render (Root Directory = `backend`), sans rien casser dans AI Studio.
  - *Alternative écartée* : Laisser tout à plat à la racine (rend les déploiements séparés confus et mélange dépendances navigateur/serveur).
- **Décision 2 — Nettoyage radical de Cloudflare**
  - *Approche choisie* : Suppression immédiate de la couche Worker, de la config Wrangler, des migrations D1, des scripts de déploiement CF et des paquets Cloudflare/Hono/adapter-d1.
  - *Pourquoi* : Plus aucune divergence entre deux backends concurrents (la cause principale des incohérences de jetons et de la friction rencontrée).
- **Décision 3 — Sécurité Supabase & CORS multi-origine**
  - *Approche choisie* : Accès à Supabase exclusivement côté `backend/` via `DATABASE_URL` (jamais exposé au navigateur), activation de la protection RLS par défaut sur les tables créées dans le SQL (aucun accès anonyme PostgREST), et liste blanche `CORS_ALLOWED_ORIGINS` sur Render.
  - *Pourquoi* : Les identifiants MT5 chiffrés, hashs de mots de passe et jetons bridge restent strictement côté serveur.
- **Décision 4 — Correctif EA v4.31 & diagnostics 401 masqués**
  - *Approche choisie* : Priorité au jeton fraîchement compilé sur tout Input figé par MT5, suppression des caractères invisibles, log unique masqué (`préfixe••••`, longueur, source, endpoint, erreur serveur exacte) et enrichissement JSON 401 serveur.
  - *Pourquoi* : Élimine la cause technique côté MT5 et rend tout futur écart d'environnement immédiatement visible.

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

```
┌────────────────────────────┐      HTTPS / WSS (CORS + Bearer)      ┌──────────────────────────────────┐
│   Vercel (frontend/)       │ ────────────────────────────────────► │   Render Web Service (backend/)  │
│   React 19 + Vite + TW4    │ ◄──────────────────────────────────── │   Express + WebSocket + MTProto  │
│   - VITE_API_URL           │      JSON API + Live WS Updates       │   - /api/* & /api/bridge/*       │
│   - vercel.json (SPA)      │                                       │   - EA v4.31 Generator (9 inputs)│
└────────────────────────────┘                                       │   - Token-check & masked 401     │
                                                                     └───────────────┬──────────────────┘
┌────────────────────────────┐      HTTPS (X-Bridge-Token)                           │
│   Terminaux MT5            │ ──────────────────────────────────────────────────────┤
│   Maître #6142307 & Clients│      /heartbeat, /commands, /report, /master-signal   │
│   EA v4.31 (clé en main)   │                                                       ▼
└────────────────────────────┘                                       ┌──────────────────────────────────┐
                                                                     │   Supabase (PostgreSQL)          │
                                                                     │   - 24 tables (Prisma PG + SQL)  │
                                                                     │   - RLS fermé (server-side only) │
                                                                     │   - Scripts init & import SQLite │
                                                                     └──────────────────────────────────┘
```

- **Modèle de données & portabilité** :
  - Schéma Prisma PostgreSQL couvrant les 24 tables métier existantes (`users`, `sessions`, `subscriptions`, `mt5_accounts` avec `bridge_token_hash` & `bridge_token_enc`, `signals`, `trade_executions`, `bridge_commands`, `terminal_errors`, `execution_logs`, `equity_snapshots`, tables Telegram, journal et paramètres de protection).
  - Les horodatages restent en chaînes UTC ISO et les booléens en entiers `0/1` pour garantir un import sans perte depuis SQLite.
  - Script SQL idempotent complet pour Supabase SQL Editor + script d'import préservant les identifiants, séquences PostgreSQL, mots de passe hachés et jetons Bridge.
- **Échanges & contrôle d'erreur** :
  - Backend Render : middleware CORS strict configurable (`CORS_ALLOWED_ORIGINS`), support `trust proxy`, endpoint `/api/health` rapportant l'état SQLite local et l'état de connexion Supabase PostgreSQL (sans exposer de secrets), endpoint `/api/bridge/token-check/:accountId` détectant les doublons de login et l'état du jeton chiffré, et réponses `401` enrichies (`token_prefix`, `token_len`, `hint`).
  - Frontend Vercel : client API centralisé utilisant `VITE_API_URL`, résolution dynamique `ws://` / `wss://`, stockage de session Bearer en secours pour les requêtes cross-origin, verrouillage du téléchargement EA pendant le rechargement après rotation.
  - EA MQL5 **v4.31** : ordre de priorité corrigé (`REASON_PARAMETERS` → `AM_DEF_BRIDGE_TOKEN` mis à jour → `InpBridgeToken` modifié → cache valide), nettoyage des caractères Unicode invisibles, traçage de `g_effTokenSource` et message 401 complet mais masqué.
- **Vérification prévue après approbation** :
  - Tests automatisés de génération et d'analyse MQL5 **v4.31** (9 Inputs, priorité compilé, accents/accolades, absence de fuites).
  - Vérification du schéma Prisma PostgreSQL (`prisma validate` + génération SQL idempotente) et des scripts Supabase.
  - Test de démarrage du serveur `backend/`, build complet `frontend/` + vérification TypeScript (`tsc --noEmit`), et contrôle d'absence totale de résidus Cloudflare.
