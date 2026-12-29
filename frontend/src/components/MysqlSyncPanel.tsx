import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  Pause,
  Play,
  RefreshCw,
  AlertTriangle,
  PlugZap,
} from 'lucide-react';
import { api, formatDateTime } from '../lib/api';
import type { MysqlSyncStatus } from '../types';

interface MysqlSyncPanelProps {
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function MysqlSyncPanel({ onRefresh, onNotify }: MysqlSyncPanelProps) {
  const [status, setStatus] = useState<MysqlSyncStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [exporting, setExporting] = useState<'schema' | 'full' | null>(null);
  const [intervalDraft, setIntervalDraft] = useState('30');
  const [testInfo, setTestInfo] = useState<{ ok: boolean; text: string } | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.request<{ status: MysqlSyncStatus }>('/api/database/mysql/status');
      setStatus(res.status);
      setIntervalDraft(String(res.status.intervalSec || 30));
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de charger le statut MySQL.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleTestConnection = async () => {
    setTesting(true);
    setTestInfo(null);
    try {
      const res = await api.request<{
        ok: boolean;
        latencyMs: number;
        version?: string;
        error?: string;
        status: MysqlSyncStatus;
      }>('/api/database/mysql/test', { method: 'POST' });
      setStatus(res.status);
      setTestInfo({
        ok: true,
        text: `Connexion réussie (${res.version || 'MySQL'} · ${res.latencyMs} ms).`,
      });
      onNotify('Connexion à la base MySQL externe confirmée.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Échec de connexion MySQL.';
      setTestInfo({ ok: false, text: msg });
      onNotify(msg, 'error');
      await loadStatus();
    } finally {
      setTesting(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await api.request<{ ok: boolean; status: MysqlSyncStatus }>(
        '/api/database/mysql/sync',
        { method: 'POST' }
      );
      setStatus(res.status);
      const s = res.status.lastSummary;
      if (s) {
        onNotify(
          `Synchronisation terminée : ${s.pushed} envoyés, ${s.pulled} reçus, ${s.deleted} supprimés (${s.conflictsResolved} conflit(s) résolu(s)).`,
          'success'
        );
      } else {
        onNotify('Synchronisation SQLite ↔ MySQL terminée.', 'success');
      }
      onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erreur de synchronisation SQLite ↔ MySQL.',
        'error'
      );
      await loadStatus();
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleAutoSync = async () => {
    if (!status) return;
    setSavingConfig(true);
    try {
      const nextEnabled = !status.autoSyncEnabled;
      const res = await api.request<{ ok: boolean; status: MysqlSyncStatus }>(
        '/api/database/mysql/config',
        {
          method: 'PUT',
          body: JSON.stringify({ autoSyncEnabled: nextEnabled }),
        }
      );
      setStatus(res.status);
      onNotify(
        nextEnabled
          ? 'Synchronisation automatique en arrière-plan activée.'
          : 'Synchronisation automatique mise en pause.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur configuration sync.', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveInterval = async () => {
    const parsed = Math.max(10, Math.min(3600, Math.round(Number(intervalDraft) || 30)));
    setSavingConfig(true);
    try {
      const res = await api.request<{ ok: boolean; status: MysqlSyncStatus }>(
        '/api/database/mysql/config',
        {
          method: 'PUT',
          body: JSON.stringify({ intervalSec: parsed }),
        }
      );
      setStatus(res.status);
      setIntervalDraft(String(res.status.intervalSec));
      onNotify(`Intervalle de synchronisation réglé sur ${res.status.intervalSec} s.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur intervalle sync.', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleExportSql = async (includeData: boolean) => {
    setExporting(includeData ? 'full' : 'schema');
    try {
      const sqlText = await api.request<string>(
        `/api/database/mysql/export-sql?includeData=${includeData ? 'true' : 'false'}`,
        { headers: { Accept: 'application/sql, text/plain' } }
      );
      const blob = new Blob([sqlText], { type: 'application/sql;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = includeData
        ? `account_manager_mysql_full_${stamp}.sql`
        : `account_manager_mysql_schema_${stamp}.sql`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify(
        includeData
          ? 'Export SQL complet (structure + données) téléchargé.'
          : 'Export du schéma SQL (structure seule) téléchargé.',
        'success'
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de générer le fichier SQL.',
        'error'
      );
    } finally {
      setExporting(null);
    }
  };

  const stateLabel = (() => {
    if (!status) return { text: 'Chargement...', cls: 'text-slate-500 dark:text-slate-400' };
    switch (status.state) {
      case 'unconfigured':
        return { text: 'Non configurée (SQLite local seul)', cls: 'text-amber-600 dark:text-amber-400' };
      case 'syncing':
        return { text: 'Synchronisation en cours', cls: 'text-blue-600 dark:text-blue-400' };
      case 'error':
        return { text: 'Erreur de connexion distante', cls: 'text-red-600 dark:text-red-400' };
      case 'paused':
        return { text: 'Synchronisation en pause', cls: 'text-amber-600 dark:text-amber-400' };
      default:
        return { text: 'Active · Dernière modif UTC gagne', cls: 'text-emerald-600 dark:text-emerald-400' };
    }
  })();

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Database className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Base MySQL Externe &amp; Synchronisation Bidirectionnelle
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Déploiement compatible hébergeurs MySQL 8+ / MariaDB sans SQLite · Règle de conflit : dernière modification UTC gagne.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={!status?.configured || testing || loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <PlugZap className="w-3.5 h-3.5" />
            <span>{testing ? 'Test...' : 'Tester'}</span>
          </button>
          <button
            type="button"
            onClick={handleSyncNow}
            disabled={!status?.configured || syncing || loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Synchronisation...' : 'Synchroniser maintenant'}</span>
          </button>
        </div>
      </div>

      <div className="p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-slate-500 dark:text-slate-400">État</div>
            <div className={`font-medium mt-1 ${stateLabel.cls}`}>{stateLabel.text}</div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Serveur MySQL cible</div>
            <div className="font-mono font-medium text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
              {status?.configured && status.host
                ? `${status.host}:${status.port ?? 3306} · ${status.database}`
                : 'Variables MYSQL_* non renseignées'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Dernière sync réussie</div>
            <div className="font-mono font-medium text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
              {status?.lastSyncAt ? formatDateTime(status.lastSyncAt) : 'Aucune encore'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Mode déployé</div>
            <div className="font-medium text-slate-900 dark:text-slate-100 mt-1">
              {status?.driver === 'mysql' ? 'MySQL principal' : 'SQLite local'}
              {status?.ssl ? ' · TLS/SSL' : ''}
            </div>
          </div>
        </div>

        {testInfo && (
          <div
            className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center gap-2 ${
              testInfo.ok
                ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300'
                : 'border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 text-red-700 dark:text-red-300'
            }`}
          >
            {testInfo.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{testInfo.text}</span>
          </div>
        )}

        {status?.lastError && !testInfo && (
          <div className="px-3.5 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Dernière erreur distante (SQLite local reste opérationnel) : {status.lastError}
            </span>
          </div>
        )}

        {!status?.configured && (
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-600 dark:text-slate-300 space-y-2">
            <div className="font-medium text-slate-800 dark:text-slate-100">
              Variables d’environnement serveur requises (aucun mot de passe stocké dans l’interface)
            </div>
            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              MYSQL_HOST · MYSQL_PORT · MYSQL_DATABASE · MYSQL_USER · MYSQL_PASSWORD · MYSQL_SSL · MYSQL_SYNC_ENABLED=true · MYSQL_SYNC_INTERVAL_SEC=30
            </p>
          </div>
        )}

        {status?.lastSummary && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Envoyées (SQLite → MySQL)</div>
              <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {status.lastSummary.pushed}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Reçues (MySQL → SQLite)</div>
              <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {status.lastSummary.pulled}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Suppressions propagées</div>
              <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {status.lastSummary.deleted}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Conflits résolus (UTC)</div>
              <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {status.lastSummary.conflictsResolved}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Durée cycle</div>
              <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {status.lastSummary.durationMs} ms
              </div>
            </div>
          </div>
        )}

        {/* Background Auto-Sync Controls & SQL Schema Export */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-4 flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <button
              type="button"
              onClick={handleToggleAutoSync}
              disabled={!status?.configured || savingConfig}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {status?.autoSyncEnabled ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Mettre en pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Activer sync auto</span>
                </>
              )}
            </button>
            <div className="flex items-end gap-1.5">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Intervalle (sec)
                </label>
                <input
                  type="number"
                  min={10}
                  max={3600}
                  value={intervalDraft}
                  onChange={(e) => setIntervalDraft(e.target.value)}
                  className="w-20 px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <button
                type="button"
                onClick={handleSaveInterval}
                disabled={savingConfig}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                Appliquer
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExportSql(false)}
              disabled={exporting !== null}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exporting === 'schema' ? 'Export...' : 'Schéma SQL (.sql)'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportSql(true)}
              disabled={exporting !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exporting === 'full' ? 'Export...' : 'Export SQL complet'}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
