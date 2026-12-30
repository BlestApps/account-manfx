# Guide de Migration : Vercel + Render + Supabase

Ce projet est désormais séparé en deux applications indépendantes, sans aucune dépendance Cloudflare :
- **`frontend/`** — Application React 19 + Vite + Tailwind CSS (à déployer sur **Vercel**)
- **`backend/`** — Serveur Node.js + Express + WebSocket + MTProto + Bridge MT5 v4.31 (à déployer sur **Render.com**)
- **`backend/supabase/0001_init_supabase.sql`** — Schéma PostgreSQL complet (24 tables + index + RLS verrouillé) pour **Supabase**

---

## 1. Créer la base PostgreSQL sur Supabase (2 min)
1. Connectez-vous à [supabase.com](https://supabase.com) → **New Project**.
2. Choisissez la région la plus proche de votre serveur Render (ex. `eu-central-1` Francfort).
3. Une fois le projet prêt, ouvrez **SQL Editor** → collez et exécutez l'intégralité du fichier `backend/supabase/0001_init_supabase.sql`.
4. Dans **Project Settings → Database → Connection string**, récupérez :
   - `DATABASE_URL` (**Transaction Pooler**, port `6543`, avec `?pgbouncer=true&sslmode=require`)
   - `DIRECT_URL` (**Session / Direct**, port `5432`, avec `?sslmode=require`)

*(Optionnel — importer vos données SQLite existantes dans Supabase :)*
```bash
cd backend
export DIRECT_URL="postgresql://..."
export SQLITE_SOURCE_PATH="../data/account_manager.db"
npm run supabase:migrate
npm run supabase:check
```

---

## 2. Déployer le Backend sur Render.com
1. Poussez ce dépôt sur GitHub.
2. Sur [render.com](https://render.com) → **New → Blueprint** (détecte automatiquement `render.yaml`) **OU** **New → Web Service** :
   - **Root Directory** : `backend`
   - **Build Command** : `npm install && npm run prisma:generate`
   - **Start Command** : `npm start`
   - **Health Check Path** : `/api/health`
   - **Persistent Disk** : monté sur `/var/data` (1 Go)
3. Configurez les variables d'environnement Render (voir `backend/.env.example`) :
   - `NODE_ENV=production`
   - `DATA_DIR=/var/data`
   - `APP_URL=https://votre-backend.onrender.com`
   - `CORS_ALLOWED_ORIGINS=https://votre-app.vercel.app`
   - `SESSION_SECRET` *(généré aléatoirement, min 32 caractères)*
   - `MT5_CREDENTIAL_KEY` *(généré aléatoirement, min 32 caractères)*
   - `DATABASE_URL` & `DIRECT_URL` *(de Supabase)*
4. Vérifiez `https://votre-backend.onrender.com/api/health` (`"ok": true`).

---

## 3. Déployer le Frontend sur Vercel
1. Sur [vercel.com](https://vercel.com) → **Add New Project** → importez le même dépôt GitHub.
2. Paramètres :
   - **Root Directory** : `frontend`
   - **Framework Preset** : `Vite`
   - **Build Command** : `npm run build`
   - **Output Directory** : `dist`
3. Ajoutez la variable d'environnement :
   - `VITE_API_URL=https://votre-backend.onrender.com` *(sans slash final)*
4. Déployez puis reportez l'URL finale Vercel (ex. `https://mon-mam.vercel.app`) dans `CORS_ALLOWED_ORIGINS` sur Render.

---

## 4. Mettre à jour MetaTrader 5 (EA Bridge v4.31)
1. Dans MT5 : **Outils → Options → Expert Advisors → Autoriser WebRequest**, ajoutez `https://votre-backend.onrender.com`.
2. Ouvrez la plateforme web → onglet **Bridge MQL5** → vérifiez le bloc **Contrôle jeton** (aucun doublon de login `#6142307`).
3. Cliquez sur **Régénérer & injecter** si nécessaire, attendez la fin du chargement, puis téléchargez et recompilez le `.mq5` **v4.31** dans MetaEditor.
4. En cas de HTTP 401, le journal Expert MT5 affiche désormais : l'URL/endpoint, la source (`compiled`/`input`/`cache`), le préfixe masqué + longueur du jeton envoyé, et la réponse JSON exacte du serveur.

---

## Commandes locales (Windows / macOS / Linux)

> Les dossiers `frontend/` et `backend/` ont chacun leur propre `package.json` et leur propre `node_modules` (comme sur Vercel et Render). Si vous obtenez `'vite' n'est pas reconnu`, exécutez `npm install` dans `frontend/` (ou `npm run install:all` à la racine).

**Option rapide (depuis la racine du projet) :**
- `npm run install:all` : installe les dépendances à la racine, dans `frontend/` et dans `backend/`
- `npm run dev` : lance le backend + Vite middleware (`frontend/`) sur le port `3000`
- `npm run build` : compile `frontend/` et copie `frontend/dist` vers `dist/` (compatible Windows)
- `npm run clean` : supprime `dist/` et `frontend/dist/` (compatible Windows)
- `npm run lint` : vérifie TypeScript sur `frontend/` et `backend/`
- `npm run sync:shared` : resynchronise `frontend/src/shared` et `types.ts` vers `backend/src/`

**Option séparée (identique à Vercel / Render) :**
- Frontend : `cd frontend` → `npm install` → `npm run build` (ou `npm run dev`)
- Backend : `cd backend` → `npm install` → `npm run prisma:generate` → `npm start`
