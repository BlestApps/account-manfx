# Réorganisation du Module Telegram, Apprentissage de Formats & Contrôle par Compte MT5

Ce plan structure le module **Signaux Telegram** en trois onglets dédiés, ajoute un moteur d’apprentissage structurel local qui réutilise automatiquement les formats de signaux déjà validés par Gemini sans nouvel appel IA, et ajoute un interrupteur Telegram individuel sur chaque compte MT5 dans le menu **Comptes MT5**.

## User Review & Critical Decisions

> [!IMPORTANT]
> Conformément aux règles de sécurité de la plateforme, la clé API Gemini (`GEMINI_API_KEY`) reste strictement gérée côté serveur via **Settings > Secrets** (aucun champ de saisie de clé API Gemini n’est exposé dans le navigateur). L’onglet **Configuration** affichera en lecture seule l’état de connexion du moteur Gemini serveur aux côtés du jeton Bot Telegram, de l’URL Webhook et des canaux suivis.

- **Réutilisation des formats connus (confirmé)** : Création de modèles structurels avec extraction locale par expressions régulières afin d’extraire symbole, direction, zone d’entrée, SL et TP1–TP3 instantanément lorsque la structure d’un message correspond à un format déjà appris.
- **Contrôle Telegram par compte MT5 (confirmé)** : Ajout d’un commutateur Actif/Inactif sur chaque compte MT5 qui exclut uniquement ce compte de l’exécution des signaux provenant de Telegram, sans perturber le copy trading direct MT5 ou manuel.
- **Gestion des formats appris (confirmé)** : Ajout d’un onglet consultable listant chaque format enregistré après analyse Gemini, avec compteur d’utilisations et action de suppression.

## 1. Overview & Core Concept

- **Ce que fait cette évolution** :
  - Sépare le module **Signaux Telegram** en sous-onglets clairs (**Configuration**, **Historique & Testeur IA**, **Formats appris**) afin d’alléger l’interface et d’isoler les réglages sensibles de l’exploitation quotidienne.
  - Automatise le pipeline de réception des messages des canaux suivis : recherche prioritaire d’un modèle structurel déjà enregistré ; si trouvé, extraction locale instantanée ; sinon, analyse via Gemini (`gemini-4-hydrogen`), enregistrement du nouveau format structurel si le signal est valide, puis envoi vers **Ordres Maîtres Répliqués**.
  - Ajoute dans **Comptes MT5** une option directe pour activer ou désactiver la réception des signaux Telegram sur chaque compte Maître et Client.
- **Public cible** : Traders Maîtres et Super Admins gérant des flux de signaux Telegram vers plusieurs comptes investisseurs MT5.
- **Bénéfice principal** : Latence quasi nulle et économie de quota IA sur les formats récurrents, interface plus lisible et contrôle granulaire des comptes MT5 exposés aux signaux Telegram.

## 2. User Experience & Visual Design

- **Parcours utilisateur clés** :
  1. **Onglet Configuration** : Interrupteur global Telegram, choix du mode global (auto/manuel), stratégie Multi-TP et lot par défaut, saisie chiffrée du jeton Bot Telegram, copie de l’URL Webhook, indicateur d’état serveur du moteur Gemini, et gestion complète des canaux Telegram suivis (`@nomcanal` / `-100...`).
  2. **Onglet Historique & Testeur IA** : Testeur permettant de coller un signal (affichant si le résultat provient du **Cache structurel local** ou de **Gemini IA**), prévisualisation des 3 ordres de zone et tableau filtrable de l’historique des messages avec actions Valider, Rejeter ou Réanalyser.
  3. **Onglet Formats appris** : Tableau haute densité affichant la signature structurelle, un exemple anonymisé/masqué du format, le symbole/action de référence, le nombre de réutilisations locales, la date de dernière utilisation et un bouton de suppression.
  4. **Menu Comptes MT5** : Chaque ligne de compte affiche un bouton compact **Telegram : Actif / Exclu** (plus une case à cocher dans la modale d’ajout/édition) permettant d’inclure ou d’exclure instantanément le compte des ordres issus de Telegram.
- **Identité visuelle & thème** :
  - Direction sobre de console SaaS financière cohérente avec les écrans existants (surfaces plates `1px` bordure claire/sombre, zéro cartes imbriquées, zéro pilules décoratives).
  - Typographie claire pour les titres et libellés, police monospace alignée (`tabular-nums`) pour tous les prix, lots, compteurs d’utilisation et horodatages.
  - États sémantiques accompagnés de texte explicite (ex. `Cache local`, `Analyse Gemini`, `Telegram : Actif` / `Telegram : Exclu`) avec support complet des thèmes Clair et Sombre.

## 3. Key Product Decisions & Trade-Offs

- **Empreinte structurelle vs correspondance exacte** :
  - *Approche choisie* : Normalisation de chaque message (remplacement des nombres par des jetons génériques, normalisation des symboles connus et conservation des mots-clés `BUY`, `SELL`, `ZONE`, `SL`, `TP1..TP3`) pour produire une empreinte structurelle déterministe, complétée par des extracteurs locaux validés par rapport au résultat initial de Gemini.
  - *Pourquoi* : Un canal envoie le même gabarit de signal à des prix différents à chaque trade ; la correspondance structurelle évite de rappeler Gemini tout en restant fiable grâce à une vérification stricte que les valeurs extraites concordent avec la structure apprise. En cas d’ambiguïté ou d’échec de validation prix, le flux bascule proprement vers Gemini.
  - *Alternatives écartées* : Le hachage exact du texte brut ne reconnaît que les doublons stricts et n’économise aucun appel sur de nouveaux signaux.
- **Clé API Gemini côté serveur uniquement** :
  - *Approche choisie* : Conserver la clé exclusivement côté serveur dans les secrets d’environnement et afficher son statut de disponibilité dans l’onglet Configuration.
  - *Pourquoi* : Empêche toute exposition ou fuite de clé dans le navigateur tout en informant clairement l’utilisateur que l’agent Gemini est prêt.

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

- **Diagramme d’architecture et flux de réception** :

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Interface Web (Onglets Telegram + Comptes MT5)                          │
│  ├─ Onglet Configuration (Bot Token, Webhook, Statut Gemini, Canaux)   │
│  ├─ Onglet Historique & Testeur IA (Source: Cache Local vs Gemini)     │
│  ├─ Onglet Formats Appris (Liste, Compteurs, Suppression)              │
│  └─ Menu Comptes MT5 (Bouton Telegram Actif / Exclu par compte)        │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ REST + WebSocket
┌───────────────────────────────▼─────────────────────────────────────────┐
│ Serveur API & Pipeline Telegram                                         │
│                                                                         │
│  Message entrant ──▶ 1. Normalisation structurelle & empreinte          │
│                            │                                            │
│               ┌────────────┴────────────┐                               │
│               ▼ (Format connu)          ▼ (Nouveau format)              │
│     Extraction locale rapide      Appel Gemini (gemini-4-hydrogen)      │
│     (Regex + Validation prix)           │                               │
│               │                         ▼ (Signal valide)               │
│               │               Enregistrement dans                       │
│               │               Formats Appris (SQLite)                   │
│               └────────────┬────────────┘                               │
│                            ▼                                            │
│        Création Ordres Maîtres (Zone 3 ordres + Multi-TP)               │
│        Filtrage des comptes où telegram_enabled = 1                     │
└─────────────────────────────────────────────────────────────────────────┘
```

- **Modèle de données** :
  - Nouvelle table des formats appris (`telegram_signal_formats`) : identifiant propriétaire, empreinte structurelle unique, gabarit normalisé, exemple représentatif, règles d’ordre des champs détectées (ordre TP/SL, présence de zone), compteur d’utilisations et horodatages.
  - Extension des messages Telegram : indicateur de source d’analyse (`gemini` ou `learned_format`) et référence vers le format utilisé.
  - Extension des comptes MT5 : booléen `telegram_enabled` (actif par défaut) inclus dans l’état temps réel et modifiable via une route dédiée ou l’édition de compte.
- **Interactions & sécurité** :
  - Tous les endpoints de formats appris et de bascule Telegram par compte vérifient l’authentification, l’abonnement actif, le rôle RBAC (`super_admin` / `master_trader`) et l’appartenance stricte au propriétaire (`owner_user_id`).
  - Les requêtes SQLite restent entièrement paramétrées et les secrets (jeton Bot Telegram, secret Webhook) restent chiffrés ou vérifiés à temps constant côté serveur.
  - La clé Gemini n’est jamais transmise ni modifiable depuis le navigateur ; seul un indicateur booléen de disponibilité est renvoyé.
