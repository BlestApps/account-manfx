# Persistance Directe Supabase & Correction des Erreurs MT5 (502, 401, 1003)

Cette mise à jour connecte directement le backend Render à votre base **Supabase PostgreSQL** comme source de vérité durable — afin qu'aucun redéploiement ou mise à jour ne remette vos données à zéro — tout en éliminant les causes serveur et réseau des erreurs **502**, **401** et **1003** observées dans le journal Expert MetaTrader 5.

## User Review & Critical Decisions

> [!IMPORTANT]
> **Décisions confirmées** :
> - **Diagnostic ciblé** : Erreurs **502**, **401** et **1003** localisées dans le **Journal Expert MetaTrader 5 (EA Bridge)**.
> - **Protection des données** : Bascule du backend vers **Supabase PostgreSQL directement** comme stockage principal durable (plus de dépendance au disque local Render qui pouvait se réinitialiser lors des mises à jour).
> - **Comportement en migration** : **Ignorer les lignes déjà présentes** dans Supabase sans jamais les écraser (`ON CONFLICT DO NOTHING`, schéma `IF NOT EXISTS`, aucune suppression destructive).

> [!NOTE]
> **Choix recommandé inclus** : Pendant les 1 à 2 secondes de chargement initial depuis Supabase au démarrage de Render, l'API Bridge renverra une réponse temporaire `503` (reprise automatique) au lieu d'un faux `401` « serveur vide ». Votre EA MT5 ne purgera donc plus jamais un jeton valide lors d'un redéploiement.

---

## 1. Overview & Core Concept

- **Objectif principal** : Garantir la survie intégrale de tous vos comptes MT5, jetons Bridge, utilisateurs, abonnements, signaux, exécutions et réglages Telegram à travers toutes les mises à jour Vercel et Render grâce à Supabase PostgreSQL.
- **Utilisateurs concernés** : Administrateur et traders connectant des terminaux MT5 distants (Maître et Clients) à la plateforme hébergée.
- **Valeur clé** :
  - **Zéro réinitialisation** lors des redéploiements Render ou ré-exécutions de scripts SQL.
  - **Stabilité MT5 renforcée** : fin des faux `401` après redémarrage, élimination des coupures `502` liées aux sockets inactifs Render et gestion résiliente des erreurs `1003` (timeout / coupure réseau TLS / réveil serveur).

---

## 2. User Experience & Visual Design

### Parcours clés & Retours visibles
- **Au démarrage / mise à jour de Render** :
  - La plateforme lit immédiatement vos données existantes depuis Supabase sans rien effacer ni injecter de données de démonstration si la base contient déjà des lignes.
  - L'écran de diagnostic / santé du serveur indique clairement l'état réel de connexion **Supabase PostgreSQL** (connecté, hydraté, nombre de lignes et opérations en attente).
- **Dans MetaTrader 5 (EA Bridge v4.33 & Journal Expert)** :
  - **Erreur `401`** : Message clair en français distinguant un jeton réellement invalide d'un serveur en cours d'initialisation, avec préfixe masqué du jeton et source (`compiled`, `input`, `cache`). Les anciennes références de version (`v3.60`, `v4.31`) sont remplacées par **v4.33**.
  - **Erreur `502` / `503` / `504`** : Identifiée explicitement comme un redémarrage ou réveil du serveur Render — aucun jeton valide n'est supprimé, et l'EA applique une reprise progressive (**5 s → 10 s → 20 s → 30 s**) pour ne pas saturer le journal.
  - **Erreur `1003` / `5202` / `5203`** : Identifiée explicitement comme un timeout ou une coupure réseau/TLS entre MT5 et Render (avec délai porté à **10 s** et en-tête `User-Agent` standard pour éviter les rejets proxy).
- **Direction visuelle** : Aucune refonte graphique — nous conservons l'esthétique sombre/sobre existante de la plateforme et enrichissons uniquement les indicateurs d'état Supabase et les messages de diagnostic déjà présents.

---

## 3. Key Product Decisions & Trade-Offs

- **Décision 1 — Stratégie de bascule vers Supabase PostgreSQL**
  - *Approche choisie* : Moteur de persistance **hybride autoritaire** piloté par Supabase PostgreSQL : au démarrage, le serveur charge l'intégralité des 24 tables depuis Supabase (incluant la clé de chiffrement persistante `platform_secrets`) ; chaque écriture/suppression métier (compte, jeton, signal, exécution, réglage, session) est répliquée immédiatement vers Supabase ; un arrêt propre (`SIGTERM`/`SIGINT`) vide toute file d'attente restante avant fermeture.
  - *Pourquoi* : Le backend compte près de 500 opérations SQL synchrones critiques. Ce moteur garantit immédiatement la persistance 100 % durable dans Supabase sans risque de régression lié à une réécriture massive en aveugle de milliers de lignes.
  - *Alternatives écartées* : Réécriture intégrale asynchrone de tout le serveur en une seule passe (risque élevé d'appels non attendus et de bugs silencieux sur les ordres MT5).

- **Décision 2 — Migrations strictement additives & sans écrasement**
  - *Approche choisie* : Schéma SQL Supabase entièrement idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, contraintes protégées contre les doublons, **zéro** `DROP TABLE` / `TRUNCATE`) et script de migration forcé en `ON CONFLICT DO NOTHING`.
  - *Pourquoi* : Garantit qu'une ré-exécution accidentelle ou une mise à jour de plateforme ne réinitialise ni n'écrase jamais une ligne déjà présente dans Supabase.
  - *Alternatives écartées* : Conserver `ON CONFLICT DO UPDATE` (risque d'écraser des jetons ou balances récents avec une vieille copie locale).

- **Décision 3 — Correction ciblée des erreurs 502, 401 et 1003**
  - *Approche choisie* :
    1. **Render HTTP Keep-Alive** : Aligner les délais de sockets Node.js (`keepAliveTimeout = 65s`, `headersTimeout = 66s`) au-dessus du proxy Render et ajouter des garde-fous globaux contre les crashs non interceptés (cause fréquente des `502`).
    2. **Verrou anti-faux-401 au boot** : Exposer le statut d'hydratation Supabase et renvoyer `503` (reprise automatique) au lieu de `401` tant que le chargement initial n'est pas terminé.
    3. **EA MT5 v4.33** : Ajouter un en-tête `User-Agent`, augmenter le timeout `WebRequest` de `5 s` à `10 s` (réveil Render / TLS lent), gérer la reprise progressive sur `502`/`503`/`504`/`1003` et protéger le cache du jeton sur toute erreur transitoire.
  - *Pourquoi* : Élimine simultanément les causes côté serveur Render, côté base Supabase et côté terminal MT5.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Diagramme d'architecture et de flux de données

```text
┌───────────────────────┐         HTTPS / WSS          ┌──────────────────────────────┐
│   MetaTrader 5 (EA)   │ ───────────────────────────► │   Backend Render (Node.js)   │
│     Bridge v4.33      │  User-Agent + 10s timeout    │  keepAlive 65s / guards 502  │
│  Backoff 502 / 1003   │ ◄─────────────────────────── │  Verrou 503 pendant le boot  │
└───────────────────────┘    JSON (jamais faux 401)    └──────────────┬───────────────┘
                                                                      │
┌───────────────────────┐         HTTPS / WSS                         │
│   Frontend Vercel     │ ────────────────────────────────────────────┤
│  Statut Santé Réel    │                                             ▼
└───────────────────────┘                              ┌──────────────────────────────┐
                                                       │  Cache Exécution + Intercept │
                                                       │  Écriture & Suppression      │
                                                       └──────────────┬───────────────┘
                                                                      │
                                                       ┌──────────────┴───────────────┐
                                                       │  Boot : Hydratation (PG → DB)│
                                                       │  Runtime : Réplication FIFO  │
                                                       │  Migration : DO NOTHING      │
                                                       └──────────────┬───────────────┘
                                                                      ▼
                                                       ┌──────────────────────────────┐
                                                       │    Supabase PostgreSQL       │
                                                       │   Source de vérité unique    │
                                                       │  24 tables (IF NOT EXISTS)   │
                                                       └──────────────────────────────┘
```

### Modèle de données et cycles de vie
- **24 tables protégées** : Secrets système (`platform_secrets`, clé de chiffrement persistante), utilisateurs, sessions, abonnements, profils, paramètres plateforme, moyens de paiement, comptes MT5 (avec `bridge_token_hash` et `bridge_token_enc`), signaux, exécutions, commandes bridge, journaux, erreurs terminaux, snapshots d'équité, configuration et formats Telegram.
- **Séquence de démarrage sans perte** :
  1. Ouverture immédiate du port HTTP (`0.0.0.0:PORT`) avec `keepAliveTimeout = 65s` pour satisfaire rapidement la sonde Render (pas de `502` de démarrage).
  2. Vérification/création additive des tables manquantes dans Supabase (`CREATE TABLE IF NOT EXISTS`, jamais de suppression).
  3. Chargement intégral des lignes existantes depuis Supabase (en commençant par `platform_secrets` pour conserver le déchiffrement des jetons et identifiants MT5).
  4. Interdiction formelle de tout *seed* de démo ou d'écrasement si Supabase contient déjà des données.
  5. Ouverture du verrou de trafic `/api/bridge/*` dès la fin de l'hydratation.
- **Séquence d'écriture temps réel & arrêt propre** :
  - Toute création, modification ou suppression déclenchée par l'API ou l'EA MT5 est mise en file et répliquée de façon paramétrée vers Supabase (immédiat pour comptes, jetons, utilisateurs, secrets, suppressions et signaux ; regroupé pour les heartbeats haute fréquence afin de ménager le pool PostgreSQL).
  - À l'arrêt du conteneur (`SIGTERM`/`SIGINT`), la file est vidée intégralement vers Supabase avant la sortie du processus.
- **Gestion des erreurs MT5** :
  - `503` (hydratation en cours) / `502` / `504` → conservation du jeton et reprise progressive côté EA.
  - `1003` / `5202` / `5203` → diagnostic explicite timeout/TLS/réseau dans le journal Expert + reprise progressive sans blocage.
  - `401` réel → diagnostic masqué (`token_prefix`, `token_len`, `source`, réponse JSON serveur) avec version **v4.33**.

### Points d'attention & Vérifications prévues
- Vérifier que **aucune** requête destructive (`DROP TABLE`, `TRUNCATE`) ne subsiste dans le schéma SQL ou le démarrage Supabase.
- Vérifier que le script de migration vers Supabase ignore strictement les lignes existantes (`ON CONFLICT DO NOTHING`) et met à jour les séquences d'identifiants PostgreSQL (`setval`) sans écraser de données.
- Vérifier le gabarit EA **v4.33** (9 paramètres `input` conservés, accolades équilibrées, en-tête `User-Agent`, timeout `10000 ms`, reprise `502`/`503`/`1003`, diagnostic `401` à jour, zéro mention Cloudflare).
- Vérifier la compilation et le typage complet frontend + backend.
- **Configuration requise côté Render** : S'assurer que `DATABASE_URL` (Transaction Pooler port `6543`) et `DIRECT_URL` (port `5432`) pointent vers votre projet Supabase, et que `MT5_CREDENTIAL_KEY` reste identique entre deux déploiements.
