---
name: account-manager-mam
description: >-
  Référentiel d'évolution et conventions métier d'Account Manager MAM (copie de
  signaux MT5 Maître/Clients, protection BE & Trailing, expiration des ordres
  en attente, confidentialité des terminaux clients et sécurité Bridge).
---

# Account Manager MAM — Agent Skill & Suivi d'Évolution

Ce document centralise les règles métier critiques de la plateforme **Account Manager MAM** ainsi que l'historique chronologique des tâches réalisées par l'agent IA. Il est réservé au **Super Admin** et synchronisé automatiquement avec la base de suivi de l'application.

## Conventions métier & garde-fous

- **Architecture multi-comptes MAM** : Isolation stricte des données par propriétaire (`owner_user_id`), rôles RBAC (`super_admin`, `master_trader`, `operator`, `viewer`).
- **Confidentialité EA MT5 Client** : L'EA client (`role === 'client'`) n'affiche jamais la durée ni le statut de l'abonnement du compte Maître sur le graphique MT5. Seul l'EA Maître affiche la ligne « Abonnement ».
- **Sécurité du Bridge MT5** : Jetons stockés sous forme d'empreinte SHA-256 uniquement, jamais journalisés en clair. Stockage EA en `FILE_UNICODE` indexé par identifiant de compte valide (`> 0`). Validation explicite de la validité illimitée (`unlimited`).
- **Protection BE & Trailing** : Calcul unifié en pips (`0.0001` EURUSD, `0.1` XAUUSD, `1.0` US30). Protection globale de secours activable par sous-compte lorsque le Maître est fermé ou sa position clôturée.
- **Expiration globale des ordres en attente** : S'applique aux ordres `LIMIT`/`STOP` en statut `PENDING` sur tous les comptes MT5 (Maître et Clients), avec unité configurable (`minutes`, `hours`, `days`).
- **Gouvernance Agent Skill** : Lecture, ajout, édition, suppression et export du fichier `SKILL.md` strictement réservés au rôle `super_admin` côté interface et côté API.
- **Bridge Cloudflare faible CPU & IP publique** : Les routes temps réel `/api/bridge/commands`, `/api/bridge/heartbeat` et `/api/bridge/report` contournent Prisma WASM (SQL D1 direct paramétré + Web Crypto SHA-256). L'IP publique MT5 est lue côté serveur via `cf-connecting-ip` (jamais `ipify.org`) et écrite uniquement si elle change.
- **Standardisation IPDA/ICT compacte** : Le module partagé `src/shared/ipdaFormatter.ts` extrait `TF/BSL/SSL/FVG/OB/OTE`, entrée, `SL` et `TP` tout en restant compatible avec les signaux classiques. Les formats enregistrés (`sample_raw`, `template_preview`) sont compactés sans bruit ni migration SQL supplémentaire.

## Journal d'évolution des tâches IA

<!-- EVOLUTION_LOG_START -->

### v3.80 — Optimisation CPU Bridge, cf-connecting-ip, synchro EA & standardisation IPDA/ICT
- **Date** : 2026-12-27 · **Catégorie** : MT5 / Bridge · **Statut** : Terminée
- **Périmètre** : Cloudflare Worker Bridge · EA MQL5 v3.80 · Signaux Telegram IPDA/ICT
- **Résumé** : Retrait complet d’ipify.org dans l’EA MQL5 v3.80 (une seule URL à autoriser dans WebRequest) et lecture serveur de l’en-tête cf-connecting-ip (repli x-forwarded-for/socket) avec écriture en base uniquement si l’IP change. Court-circuit des 3 routes temps réel (/api/bridge/commands, /heartbeat, /report) en SQL D1 direct + Web Crypto SHA-256 avant Prisma WASM afin d’éliminer Exceeded CPU Limit. Réalignement complet de ea_hud (hud_*, durée Master jamais exposée aux Clients) et acceptation snake_case + camelCase sur /api/bridge/report. Ajout du module partagé ipdaFormatter.ts (extraction stricte TF/BSL/SSL/FVG/OB/OTE, entrée, SL, TP sans rejeter les signaux classiques ni ajouter de migration D1, compaction JSON sans bruit de sample_raw et affichage des repères techniques dans Signaux Telegram).

### v3.70 — Migration Cloudflare D1, stabilité UI & suivi IP publique MT5
- **Date** : 2026-12-24 · **Catégorie** : Architecture · **Statut** : Terminée
- **Périmètre** : Cloudflare Workers · D1/Prisma · Interface · Comptes MT5
- **Résumé** : Déploiement Cloudflare Workers + D1 + Prisma (Hono + cron de nettoyage des sessions), script cross-plateforme cf:deploy (npm uniquement) et remplacement de __dirname par import.meta.dirname dans Vite. Désactivation propre du handshake /ws (HTTP 426 + bascule automatique en polling HTTP 8 s), ajout de TabErrorBoundary, mode Webhook HTTPS pour Telegram sur Cloudflare et ajout des colonnes public_ip / public_ip_updated_at (Prisma, migration D1 0003_mt5_public_ip.sql, SQLite local) affichées sur Comptes MT5 et Bridge MQL5.

### v3.60 — Confidentialité EA client & Agent Skill d’évolution Super Admin
- **Date** : 2026-12-21 · **Catégorie** : Interface · **Statut** : Terminée
- **Périmètre** : EA MQL5 Client · SKILL.md · Super Admin
- **Résumé** : Masquage complet de la durée d’abonnement du compte Maître sur le panneau HUD de l’EA MT5 client (panneau compacté à 176 px) et création de l’Agent Skill (SKILL.md synchronisé + onglet de suivi strictement réservé au Super Admin).

### v3.50 — Correction HTTP 403 jeton Bridge & expiration des ordres en attente
- **Date** : 2026-12-21 · **Catégorie** : Sécurité · **Statut** : Terminée
- **Périmètre** : EA MQL5 · Serveur Bridge · Protection Globale
- **Résumé** : Passage du cache EA en FILE_UNICODE avec validation de l’identifiant de compte, priorité au jeton non masqué au redémarrage, court-circuit explicite du mode illimité côté serveur et expiration globale automatique des ordres Limit/Stop (minutes/heures/jours) sur tous les comptes MT5.

### v3.40 — Panneau HUD coloré intégré dans l’EA MetaTrader 5
- **Date** : 2026-12-20 · **Catégorie** : MT5 / Bridge · **Statut** : Terminée
- **Périmètre** : EA MQL5 · API Bridge
- **Résumé** : Affichage temps réel dans le graphique MT5 de l’abonnement, validité du jeton Bridge, états BE/Trailing (ON/OFF et déclenchement effectif), bilan global (profit/perte/winrate) et gain/plafond journalier.

### v3.30 — Case à cocher de protection globale de secours par sous-compte
- **Date** : 2026-12-20 · **Catégorie** : Protection · **Statut** : Terminée
- **Périmètre** : Comptes MT5 · Moteur de Secours
- **Résumé** : Ajout de l’option global_fallback_enabled cochée par défaut pour les sous-comptes existants et nouveaux, dans le tableau Comptes MT5 et dans la fiche du sous-compte, activée automatiquement si le Maître ou sa position est fermé.

### v3.20 — Correction des champs globaux BE & Trailing
- **Date** : 2026-12-20 · **Catégorie** : Protection · **Statut** : Terminée
- **Périmètre** : Comptes MT5 · Protection Globale
- **Résumé** : Maintien de l’ouverture du panneau de configuration globale lors des rafraîchissements en temps réel afin que les seuils BE et Trailing restent modifiables après activation.

<!-- EVOLUTION_LOG_END -->
