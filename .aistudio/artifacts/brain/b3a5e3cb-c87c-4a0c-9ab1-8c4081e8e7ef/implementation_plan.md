# Correction de l'EA MQL5 et détection d'IP publique via ipify.org

Ce correctif remplace le code EA simplifié généré sur Cloudflare Workers par le véritable générateur MQL5 complet (synchronisé avec le serveur local), ajoute la détection automatique de l'adresse IP publique de chaque terminal MT5 via **`https://api.ipify.org`**, et enregistre/affiche cette IP dans **Comptes MT5** et **Bridge MQL5**.

## User Review & Critical Decisions

> [!IMPORTANT]
> **Décisions confirmées :**
> - **Usage de l'IP publique** : enregistrer l'adresse IP publique envoyée par l'EA et l'afficher dans **Comptes MT5** et **Bridge MQL5**.
> - **Persistance** : ajouter les colonnes d'IP publique (`public_ip` et `public_ip_updated_at`) dans **Prisma**, dans une **migration SQL Cloudflare D1** dédiée (`0003_mt5_public_ip.sql`), et dans **SQLite local**.

> [!NOTE]
> Après le déploiement, il faudra exécuter la nouvelle migration SQL D1 (une seule commande `npx wrangler d1 execute ...`) afin d'ajouter les deux colonnes sur votre base Cloudflare existante, et autoriser `https://api.ipify.org` dans les paramètres *WebRequest* de MetaTrader 5.

## 1. Overview & Core Concept

- **Code EA corrigé & unifié** : le Worker Cloudflare générera désormais l'EA MQL5 complet (exécution `CTrade`, synchronisation solde/equity/positions, commandes, protection Break-Even/Trailing/Drawdown et panneau HUD), exactement comme le serveur local `npm run dev`.
- **Détection IP publique dans l'EA** : chaque EA interroge `https://api.ipify.org` au démarrage puis périodiquement (toutes les 10 minutes, sans ralentir le heartbeat de 2,5 s), valide que la réponse est bien une adresse IPv4 ou IPv6, et l'envoie au serveur via le champ `public_ip` du heartbeat.
- **Visibilité immédiate** : l'IP publique et son heure de mise à jour s'affichent clairement dans la table **Comptes MT5** et dans le panneau du compte actif de **Bridge MQL5**.

## 2. User Experience & Visual Design

L'esthétique, le thème clair/sombre et la structure des pages restent identiques ; seuls des indicateurs discrets en police monospace sont ajoutés :

- **Onglet Comptes MT5** : sous le statut de connexion/heartbeat de chaque compte, affichage de l'IP publique détectée (ex. `IP 102.xx.xx.xx`) avec infobulle indiquant l'horodatage de dernière détection. Tant qu'aucune IP n'est remontée, la ligne reste neutre sans bruit visuel.
- **Onglet Bridge MQL5** :
  - Carte d'information rapide du compte sélectionné affichant l'IP publique reçue depuis MT5 (`public_ip`).
  - Checklist d'installation mise à jour pour rappeler d'autoriser à la fois l'URL du serveur Account Manager **et** `https://api.ipify.org` dans *MT5 → Outils → Options → Expert Advisors → WebRequest*.
  - Paramètres d'entrée EA clairs pour activer/configurer la détection IP publique (`InpDetectPublicIp`, `InpPublicIpUrl`, `InpPublicIpRefreshSec`).
- **Compatibilité totale** : si `api.ipify.org` est temporairement injoignable ou non autorisé dans WebRequest, l'EA conserve la dernière IP connue (ou chaîne vide) et continue son heartbeat et ses trades sans aucun blocage.

## 3. Key Product Decisions & Trade-Offs

- **Décision 1 — Unifier le générateur EA entre serveur local et Cloudflare Workers**
  - *Approche retenue* : réutiliser directement le générateur MQL5 complet depuis le Worker Cloudflare au lieu d'un gabarit minimal séparé.
  - *Pourquoi* : corrige le code EA trop limité sur Cloudflare et garantit un comportement identique entre `npm run dev` et la production Cloudflare Workers.

- **Décision 2 — Cache périodique de l'IP dans l'EA**
  - *Approche retenue* : appel `WebRequest("GET", "https://api.ipify.org")` au démarrage (`OnInit`), puis rafraîchissement toutes les 10 minutes (avec nouvel essai espacé en cas d'échec), et validation stricte du format IPv4/IPv6 avant envoi.
  - *Pourquoi* : évite d'interroger `api.ipify.org` toutes les 2,5 secondes (risque de ralentissement ou de limitation de débit) et empêche toute valeur invalide (page HTML d'erreur) d'écraser l'adresse stockée.

- **Décision 3 — Validation serveur + migration additive sans perte de données**
  - *Approche retenue* : ajouter deux colonnes avec valeur par défaut vide/nulle dans Prisma, SQLite local et une nouvelle migration SQL D1 (`ALTER TABLE`), et valider côté serveur (Node & Worker) le format IP avant enregistrement.
  - *Pourquoi* : préserve l'ensemble des comptes, jetons Bridge et historiques existants, et reste strictement compatible avec un export futur vers MySQL/PostgreSQL via Prisma.

## 4. Technical Architecture & Data Strategy

```text
  Terminal MT5 (EA MQL5 v3.70)
     │
     ├─► GET  https://api.ipify.org           (au démarrage + toutes les 10 min)
     │         └─► valide IPv4/IPv6 en cache
     │
     └─► POST /api/bridge/heartbeat           (toutes les 2,5 s)
               │  payload + "public_ip": "x.x.x.x"
               ▼
        Worker Cloudflare (D1 + Prisma)  /  Serveur local (SQLite)
               │  valide format IP + met à jour mt5_accounts.public_ip
               ▼
        GET /api/state
               ├─► Comptes MT5   (affiche IP publique + dernière MAJ)
               └─► Bridge MQL5   (affiche IP + génère EA complet + checklist ipify)
```

- **Évolution du modèle de données** :
  - `mt5_accounts.public_ip` : texte, défaut `""` (adresse IPv4/IPv6 envoyée par l'EA via `ipify.org`).
  - `mt5_accounts.public_ip_updated_at` : texte horodaté UTC (nullable), mis à jour dès que l'EA remonte une IP valide.
- **Sécurité** : validation stricte du format IP côté EA et côté serveur (aucune injection de chaîne ou caractère spécial dans les logs ou l'interface), authentification du heartbeat inchangée via jeton Bridge haché, et masquage inchangé de la durée d'abonnement Master sur le HUD client.
- **Vérification après approbation** : compilation TypeScript/Vite, vérification à blanc Wrangler (`npm run cf:deploy -- --dry-run`), validation du schéma Prisma et de la migration SQL D1, contrôle syntaxique du code MQL5 généré et test du heartbeat avec `public_ip` valide/invalide.
