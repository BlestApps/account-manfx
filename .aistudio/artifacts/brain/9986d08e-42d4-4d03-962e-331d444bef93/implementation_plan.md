# Compatibilité locale Windows et déploiement Vercel / Render (`frontend/` & `backend/`)

Ce plan corrige l'erreur `'vite' n'est pas reconnu` en local sous Windows et rend l'ensemble des scripts d'installation, de build et de nettoyage strictement multiplateformes (Windows, macOS, Linux, Vercel et Render), tout en conservant deux dossiers `frontend/` et `backend/` totalement indépendants.

## User Review & Critical Decisions

> [!IMPORTANT] Décisions confirmées :
> - **Compatible local Windows ET déploiement** : Tous les scripts fonctionnent à l'identique sous Windows (cmd / PowerShell), Linux/macOS, Vercel et Render.
> - **Deux installations séparées conservées** : `frontend/` et `backend/` gardent chacun leur propre `package.json` et leur propre dossier `node_modules` (aucun npm workspace fusionné), exactement comme sur Vercel et Render.

## 1. Overview & Core Concept

- **Cause exacte de l'erreur** : Le dossier `frontend/` dispose de son propre `package.json` indépendant (pour Vercel). Exécuter `npm run build` dans `frontend/` sans y avoir d'abord lancé `npm install` empêche Windows de trouver `vite`. De plus, certains scripts racine utilisaient des commandes Unix (`rm -rf`, `cp -r`) incompatibles avec l'invite de commandes Windows.
- **Objectif** : Garantir un démarrage et un build fiables aussi bien en local sur Windows qu'en production sur Vercel et Render, sans dupliquer de configuration fragile.
- **Valeur clé** : Une seule procédure claire d'installation, zéro commande spécifique à Linux, et alignement strict des versions de paquets entre la racine et `backend/`.

## 2. User Experience & Visual Design

- **Aucune modification visuelle de l'interface** : Le parcours concerne exclusivement les commandes de développement local et de déploiement.
- **Parcours développeur simplifié** :
  - Option rapide depuis la racine : `npm run install:all` puis `npm run build` ou `npm run dev`.
  - Option séparée identique au cloud : `npm install` puis `npm run build` dans `frontend/`, et `npm install` puis `npm start` dans `backend/`.
  - Guide local mis à jour avec les commandes exactes pour Windows (cmd / PowerShell), macOS et Linux.

## 3. Key Product Decisions & Trade-Offs

- **Décision 1 — Scripts multiplateformes via Node.js**
  - *Approche choisie* : Remplacer les commandes shell Unix (`rm -rf`, `cp -r`) dans le `package.json` racine par un court appel Node.js (`fs.rmSync` / `fs.cpSync`).
  - *Pourquoi* : Fonctionne nativement sur Windows PowerShell, cmd.exe, Git Bash, macOS et Linux sans installer de dépendance supplémentaire (`rimraf`, `shx`, etc.).
- **Décision 2 — Installations séparées conservées + raccourci `install:all`**
  - *Approche choisie* : Conserver les deux installations distinctes (`frontend/` et `backend/`) et ajouter simplement un raccourci `install:all` à la racine pour les développeurs locaux.
  - *Pourquoi* : Reproduit fidèlement le comportement réel de Vercel (`Root Directory: frontend`) et de Render (`Root Directory: backend`) tout en évitant les oublis d'installation.
- **Décision 3 — Alignement strict des dépendances et scripts Prisma**
  - *Approche choisie* : Aligner les versions `pg` / `@types/pg` entre la racine et le backend, ajouter `--config prisma.config.ts` au script `supabase:sql` du backend, et vérifier que les outils de build (`vite`, `tsx`, `prisma`) restent déclarés en dépendances exécutables partout.
  - *Pourquoi* : Évite tout écart de version entre un test local Windows, l'aperçu AI Studio et le déploiement Render/Vercel.

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

```
┌────────────────────────────────────────────────────────────────────┐
│  Racine (aperçu AI Studio & raccourcis multiplateformes Windows)   │
│  - install:all  (root + frontend + backend séparés)                │
│  - build / clean via Node fs (zéro rm/cp Unix)                     │
│  - dev / start -> backend/server.ts + Vite middleware (frontend/)  │
└──────────────┬────────────────────────────────────┬────────────────┘
               │                                    │
               ▼                                    ▼
┌──────────────────────────────┐     ┌───────────────────────────────┐
│  frontend/ (Vercel)          │     │  backend/ (Render)            │
│  - package.json indépendant  │     │  - package.json indépendant   │
│  - npm install -> vite build │     │  - pg / prisma alignés        │
│  - dist/ autonome            │     │  - supabase:sql avec --config │
└──────────────────────────────┘     └───────────────────────────────┘
```

- **Vérifications prévues après approbation** :
  - Exécution réelle des commandes de build multiplateformes depuis la racine (`build`, `clean`).
  - Test d'installation et de compilation autonome dans `frontend/` (`npm run build` résolvant `vite` localement) et vérification TypeScript de `backend/`.
  - Validation de l'absence de commandes Unix (`rm -rf`, `cp -r`) dans tous les `package.json`, puis `compile_applet` + `lint_applet`.
