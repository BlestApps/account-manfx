import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  Lock,
  Moon,
  PanelLeft,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
  Upload,
} from 'lucide-react';
import { api, formatDateTime } from '../lib/api';
import { MysqlSyncPanel } from './MysqlSyncPanel';
import type {
  AuthUser,
  LocalConfigImportResult,
  LocalConfigInspectResult,
  LocalConfigModulesSelection,
  LocalConfigStatus,
} from '../types';

interface SettingsViewProps {
  user: AuthUser;
  theme: 'dark' | 'light';
  onChangeTheme: (theme: 'dark' | 'light') => void;
  sidebarCollapsed: boolean;
  onChangeSidebarCollapsed: (collapsed: boolean) => void;
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 o';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

function getPassphraseStrength(pass: string): { label: string; colorClass: string } {
  if (!pass) return { label: 'Non défini', colorClass: 'text-slate-400' };
  if (pass.length < 8) return { label: 'Trop court (min. 8 car.)', colorClass: 'text-red-500' };
  let score = 0;
  if (pass.length >= 12) score++;
  if (/[A-Z]/.test(pass) && /[a-z]/.test(pass)) score++;
  if (/\d/.test(pass)) score++;
  if (/[^A-Za-z0-9]/.test(pass)) score++;
  if (score >= 3) return { label: 'Fort', colorClass: 'text-emerald-600 dark:text-emerald-400' };
  if (score >= 2) return { label: 'Correct', colorClass: 'text-amber-600 dark:text-amber-400' };
  return { label: 'Moyen', colorClass: 'text-amber-600 dark:text-amber-400' };
}

export function SettingsView({
  user,
  theme,
  onChangeTheme,
  sidebarCollapsed,
  onChangeSidebarCollapsed,
  onRefresh,
  onNotify,
}: SettingsViewProps) {
  const isSuperAdmin = user.role === 'super_admin';
  const canManageLocalConfig = user.role === 'super_admin' || user.role === 'master_trader';

  const [status, setStatus] = useState<LocalConfigStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [restoreMergeMode, setRestoreMergeMode] = useState<'merge' | 'replace'>('merge');
  const [restoringLocal, setRestoringLocal] = useState(false);

  // Export state
  const [exportModules, setExportModules] = useState<LocalConfigModulesSelection>({
    telegram: true,
    ai_agent: true,
    mt5_accounts: true,
    platform_saas: isSuperAdmin,
  });
  const [exportMode, setExportMode] = useState<'passphrase' | 'none'>('passphrase');
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [exportPassphraseConfirm, setExportPassphraseConfirm] = useState('');
  const [showExportPass, setShowExportPass] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Import state
  const [importFileName, setImportFileName] = useState('');
  const [importBundle, setImportBundle] = useState<unknown | null>(null);
  const [inspectResult, setInspectResult] = useState<LocalConfigInspectResult | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [importModules, setImportModules] = useState<LocalConfigModulesSelection>({
    telegram: true,
    ai_agent: true,
    mt5_accounts: true,
    platform_saas: false,
  });
  const [importMergeMode, setImportMergeMode] = useState<'merge' | 'replace'>('merge');
  const [importPassphrase, setImportPassphrase] = useState('');
  const [showImportPass, setShowImportPass] = useState(false);
  const [allowSkipSecrets, setAllowSkipSecrets] = useState(false);
  const [importing, setImporting] = useState(false);
  const [lastImportReport, setLastImportReport] = useState<LocalConfigImportResult | null>(null);

  const loadStatus = useCallback(async () => {
    if (!canManageLocalConfig) return;
    setStatusLoading(true);
    try {
      const res = await api.request<{ status: LocalConfigStatus }>('/api/local-config/status');
      setStatus(res.status);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de charger l’état du stockage local.',
        'error'
      );
    } finally {
      setStatusLoading(false);
    }
  }, [canManageLocalConfig, onNotify]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      const res = await api.request<{ ok: boolean; status: LocalConfigStatus }>('/api/local-config/sync', {
        method: 'POST',
      });
      setStatus(res.status);
      onNotify('Configuration sauvegardée dans les fichiers JSON locaux.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde locale.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleRestoreLocal = async () => {
    setRestoringLocal(true);
    try {
      const res = await api.request<LocalConfigImportResult>('/api/local-config/restore-local', {
        method: 'POST',
        body: JSON.stringify({
          modules: {
            telegram: true,
            ai_agent: true,
            mt5_accounts: true,
            platform_saas: isSuperAdmin,
          },
          merge_mode: restoreMergeMode,
        }),
      });
      setRestoreConfirmOpen(false);
      setLastImportReport(res);
      await loadStatus();
      onRefresh();
      onNotify('Configuration restaurée depuis le disque local avec succès.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Échec de la restauration depuis le disque local.',
        'error'
      );
    } finally {
      setRestoringLocal(false);
    }
  };

  const handleExportDownload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !exportModules.telegram &&
      !exportModules.ai_agent &&
      !exportModules.mt5_accounts &&
      !(isSuperAdmin && exportModules.platform_saas)
    ) {
      onNotify('Sélectionnez au moins un module à exporter.', 'error');
      return;
    }

    if (exportMode === 'passphrase') {
      if (exportPassphrase.length < 8) {
        onNotify('Le mot de passe de protection doit contenir au moins 8 caractères.', 'error');
        return;
      }
      if (exportPassphrase !== exportPassphraseConfirm) {
        onNotify('Les deux mots de passe de protection ne correspondent pas.', 'error');
        return;
      }
    }

    setExporting(true);
    try {
      const res = await api.request<{ ok: boolean; bundle: unknown }>('/api/local-config/export', {
        method: 'POST',
        body: JSON.stringify({
          modules: {
            ...exportModules,
            platform_saas: isSuperAdmin && exportModules.platform_saas,
          },
          mode: exportMode,
          passphrase: exportMode === 'passphrase' ? exportPassphrase : '',
        }),
      });

      const jsonStr = JSON.stringify(res.bundle, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const dateSlug = new Date().toISOString().slice(0, 10);
      const link = document.createElement('a');
      link.href = url;
      link.download = `account-manager-config-${dateSlug}.amconfig.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setExportPassphrase('');
      setExportPassphraseConfirm('');
      onNotify(
        exportMode === 'passphrase'
          ? 'Sauvegarde chiffrée (.amconfig.json) téléchargée.'
          : 'Sauvegarde structurelle (sans secrets) téléchargée.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur lors de l’exportation.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleImportFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      onNotify('Le fichier dépasse la taille maximale autorisée de 5 Mo.', 'error');
      return;
    }

    setImportFileName(file.name);
    setInspectResult(null);
    setImportBundle(null);
    setLastImportReport(null);
    setImportPassphrase('');
    setAllowSkipSecrets(false);

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const parsed = JSON.parse(text);
        setInspecting(true);
        const res = await api.request<{ ok: boolean; inspect: LocalConfigInspectResult }>(
          '/api/local-config/inspect',
          {
            method: 'POST',
            body: JSON.stringify({ bundle: parsed }),
          }
        );
        setImportBundle(parsed);
        setInspectResult(res.inspect);
        setImportModules({
          telegram: res.inspect.modulesPresent.telegram,
          ai_agent: res.inspect.modulesPresent.ai_agent,
          mt5_accounts: res.inspect.modulesPresent.mt5_accounts,
          platform_saas: isSuperAdmin && res.inspect.modulesPresent.platform_saas,
        });
      } catch (err) {
        setImportFileName('');
        setImportBundle(null);
        setInspectResult(null);
        onNotify(
          err instanceof Error ? err.message : 'Fichier JSON invalide ou incompatible.',
          'error'
        );
      } finally {
        setInspecting(false);
      }
    };
    reader.onerror = () => {
      onNotify('Erreur lors de la lecture du fichier sélectionné.', 'error');
    };
    reader.readAsText(file);
  };

  const handleApplyImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importBundle || !inspectResult) return;

    if (
      !importModules.telegram &&
      !importModules.ai_agent &&
      !importModules.mt5_accounts &&
      !(isSuperAdmin && importModules.platform_saas)
    ) {
      onNotify('Sélectionnez au moins un module à restaurer.', 'error');
      return;
    }

    if (inspectResult.hasSecretVault && !allowSkipSecrets && !importPassphrase.trim()) {
      onNotify(
        'Saisissez le mot de passe du fichier ou cochez « Ignorer les secrets chiffrés ».',
        'error'
      );
      return;
    }

    setImporting(true);
    try {
      const res = await api.request<LocalConfigImportResult>('/api/local-config/import', {
        method: 'POST',
        body: JSON.stringify({
          bundle: importBundle,
          modules: {
            ...importModules,
            platform_saas: isSuperAdmin && importModules.platform_saas,
          },
          merge_mode: importMergeMode,
          passphrase: importPassphrase,
          allow_skip_secrets: allowSkipSecrets,
        }),
      });
      setLastImportReport(res);
      setImportPassphrase('');
      await loadStatus();
      onRefresh();
      onNotify('Configuration importée et appliquée avec succès.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Échec de l’importation.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const passStrength = getPassphraseStrength(exportPassphrase);

  return (
    <div className="space-y-6 max-w-5xl">
      {isSuperAdmin && (
        <MysqlSyncPanel onRefresh={onRefresh} onNotify={onNotify} />
      )}
      {canManageLocalConfig ? (
        <>
          {/* Section 1: Automatic Local Disk Storage Status */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <HardDrive className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Stockage Local Automatique (Fichiers JSON &amp; SQLite)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Synchronisation automatique après chaque modification avec chiffrement serveur des secrets.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleManualSync}
                  disabled={syncing || statusLoading}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{syncing ? 'Sauvegarde...' : 'Sauvegarder maintenant'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreConfirmOpen((v) => !v)}
                  disabled={!status?.userConfigExists || restoringLocal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restaurer depuis le disque local</span>
                </button>
              </div>
            </div>

            {restoreConfirmOpen && (
              <div className="px-6 py-4 bg-amber-50/70 dark:bg-amber-950/20 border-b border-amber-200 dark:border-amber-900/50 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 text-xs">
                  <div className="font-semibold text-amber-900 dark:text-amber-300">
                    Confirmer la restauration depuis <span className="font-mono">{status?.userConfigFileName}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-amber-800 dark:text-amber-200/80 pt-1">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="restoreLocalMode"
                        checked={restoreMergeMode === 'merge'}
                        onChange={() => setRestoreMergeMode('merge')}
                      />
                      <span>Fusionner / mettre à jour</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="restoreLocalMode"
                        checked={restoreMergeMode === 'replace'}
                        onChange={() => setRestoreMergeMode('replace')}
                      />
                      <span>Remplacer les canaux suivis</span>
                    </label>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRestoreConfirmOpen(false)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={handleRestoreLocal}
                    disabled={restoringLocal}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    {restoringLocal ? 'Restauration...' : 'Confirmer la restauration'}
                  </button>
                </div>
              </div>
            )}

            <div className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Répertoire local</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100 mt-1">
                    {status ? `${status.storageDir}/${status.userConfigFileName}` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Dernière sauvegarde</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                    {status?.lastSavedAt ? formatDateTime(status.lastSavedAt) : 'En attente'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Taille du fichier</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                    {status ? formatFileSize(status.fileSizeBytes) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Sauvegarde automatique</div>
                  <div className="font-medium text-emerald-600 dark:text-emerald-400 mt-1">
                    {status?.autoSyncActive ? 'Active (disque + WAL)' : 'Inactive'}
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Canaux Telegram</div>
                  <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                    {status?.counts.telegram_channels ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Bot / Perso MTProto</div>
                  <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                    {status?.counts.has_bot_token ? 'Bot OK' : 'Sans bot'} ·{' '}
                    {status?.counts.personal_connected ? 'Perso OK' : 'Perso off'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Formats Agent IA</div>
                  <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                    {status?.counts.ai_formats ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Clé API BYOK</div>
                  <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                    {status?.counts.has_byok_key ? 'Chiffrée localement' : 'Non configurée'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Comptes MT5</div>
                  <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                    {status?.counts.mt5_accounts ?? 0}
                  </div>
                </div>
                {isSuperAdmin && (
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">SaaS (Profils / Paiements)</div>
                    <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                      {status?.counts.subscription_profiles ?? 0} / {status?.counts.payment_methods ?? 0}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Section 2 & 3 Grid: Export & Import */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Section 2: Export Portable */}
            <form
              onSubmit={handleExportDownload}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-col"
            >
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
                <Download className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Exporter la configuration (.amconfig.json)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Archive portable chiffrée pour sauvegarder ou migrer votre poste.
                  </p>
                </div>
              </div>

              <div className="p-6 space-y-5 flex-1 text-xs">
                <div className="space-y-2">
                  <div className="font-medium text-slate-700 dark:text-slate-300">
                    Modules à inclure
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={exportModules.telegram}
                        onChange={(e) =>
                          setExportModules((m) => ({ ...m, telegram: e.target.checked }))
                        }
                      />
                      <span>Telegram (Bot, MTProto, Canaux)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={exportModules.ai_agent}
                        onChange={(e) =>
                          setExportModules((m) => ({ ...m, ai_agent: e.target.checked }))
                        }
                      />
                      <span>API BYOK &amp; Formats Agent IA</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={exportModules.mt5_accounts}
                        onChange={(e) =>
                          setExportModules((m) => ({ ...m, mt5_accounts: e.target.checked }))
                        }
                      />
                      <span>Comptes MT5 &amp; Règles lots</span>
                    </label>
                    {isSuperAdmin && (
                      <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={exportModules.platform_saas}
                          onChange={(e) =>
                            setExportModules((m) => ({ ...m, platform_saas: e.target.checked }))
                          }
                        />
                        <span>Plateforme SaaS (Profils &amp; Paiements)</span>
                      </label>
                    )}
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
                  <div className="font-medium text-slate-700 dark:text-slate-300">
                    Protection des données sensibles
                  </div>
                  <div className="space-y-2">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="exportProtection"
                        className="mt-0.5"
                        checked={exportMode === 'passphrase'}
                        onChange={() => setExportMode('passphrase')}
                      />
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          Protégé par mot de passe (AES-256-GCM)
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Chiffre les clés BYOK, jetons Telegram, sessions MTProto et mots de passe MT5 dans un coffre dédié.
                        </div>
                      </div>
                    </label>
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="exportProtection"
                        className="mt-0.5"
                        checked={exportMode === 'none'}
                        onChange={() => setExportMode('none')}
                      />
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          Structure uniquement (sans secrets)
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Exporte canaux, formats appris et comptes MT5 sans aucune clé API ni mot de passe.
                        </div>
                      </div>
                    </label>
                  </div>
                </div>

                {exportMode === 'passphrase' && (
                  <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                    <div className="flex items-center justify-between">
                      <label className="font-medium text-slate-700 dark:text-slate-300">
                        Mot de passe de chiffrement
                      </label>
                      <span className={`text-[11px] font-medium ${passStrength.colorClass}`}>
                        {passStrength.label}
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type={showExportPass ? 'text' : 'password'}
                        value={exportPassphrase}
                        onChange={(e) => setExportPassphrase(e.target.value)}
                        placeholder="Minimum 8 caractères"
                        className="w-full px-3 py-2 pr-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => setShowExportPass((s) => !s)}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                        aria-label="Afficher ou masquer le mot de passe"
                      >
                        {showExportPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Confirmer le mot de passe
                      </label>
                      <input
                        type={showExportPass ? 'text' : 'password'}
                        value={exportPassphraseConfirm}
                        onChange={(e) => setExportPassphraseConfirm(e.target.value)}
                        placeholder="Répétez le mot de passe"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end">
                <button
                  type="submit"
                  disabled={exporting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exporting ? 'Génération...' : 'Télécharger la sauvegarde'}</span>
                </button>
              </div>
            </form>

            {/* Section 3: Import & Restauration */}
            <form
              onSubmit={handleApplyImport}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-col"
            >
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
                <Upload className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Importer &amp; Restaurer un fichier
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Inspectez le contenu d’une sauvegarde avant de l’appliquer en fusion ou remplacement.
                  </p>
                </div>
              </div>

              <div className="p-6 space-y-4 flex-1 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Fichier de sauvegarde (.amconfig.json ou .json)
                  </label>
                  <input
                    type="file"
                    accept=".json,.amconfig.json,application/json"
                    onChange={handleImportFileSelect}
                    className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-200 dark:file:border-slate-700 file:text-xs file:font-medium file:bg-slate-50 dark:file:bg-[#0B0F17] file:text-slate-700 dark:file:text-slate-200 hover:file:bg-slate-100 dark:hover:file:bg-slate-800"
                  />
                  {importFileName && (
                    <div className="mt-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      Fichier chargé : {importFileName}
                    </div>
                  )}
                </div>

                {inspecting && (
                  <div className="py-3 text-slate-500 dark:text-slate-400">
                    Inspection du fichier en cours...
                  </div>
                )}

                {inspectResult && (
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-4">
                    <div className="grid grid-cols-2 gap-3 text-[11px]">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Exporté le : </span>
                        <span className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatDateTime(inspectResult.exportedAt)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Auteur : </span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {inspectResult.exportedBy}
                        </span>
                      </div>
                      <div className="col-span-2 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span className="text-slate-700 dark:text-slate-300 font-medium">
                          {inspectResult.hasSecretVault
                            ? 'Coffre de secrets chiffré AES-256-GCM détecté'
                            : 'Fichier sans coffre de secrets (paramètres structurels uniquement)'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="font-medium text-slate-700 dark:text-slate-300">
                        Modules détectés à restaurer
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {inspectResult.modulesPresent.telegram && (
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={importModules.telegram}
                              onChange={(e) =>
                                setImportModules((m) => ({ ...m, telegram: e.target.checked }))
                              }
                            />
                            <span>
                              Telegram ({inspectResult.summary.telegram_channels} canaux)
                            </span>
                          </label>
                        )}
                        {inspectResult.modulesPresent.ai_agent && (
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={importModules.ai_agent}
                              onChange={(e) =>
                                setImportModules((m) => ({ ...m, ai_agent: e.target.checked }))
                              }
                            />
                            <span>
                              API &amp; Agent IA ({inspectResult.summary.ai_formats} formats)
                            </span>
                          </label>
                        )}
                        {inspectResult.modulesPresent.mt5_accounts && (
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={importModules.mt5_accounts}
                              onChange={(e) =>
                                setImportModules((m) => ({ ...m, mt5_accounts: e.target.checked }))
                              }
                            />
                            <span>
                              Comptes MT5 ({inspectResult.summary.mt5_accounts} comptes)
                            </span>
                          </label>
                        )}
                        {isSuperAdmin && inspectResult.modulesPresent.platform_saas && (
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={importModules.platform_saas}
                              onChange={(e) =>
                                setImportModules((m) => ({ ...m, platform_saas: e.target.checked }))
                              }
                            />
                            <span>
                              SaaS ({inspectResult.summary.subscription_profiles} profils)
                            </span>
                          </label>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5 border-t border-slate-200 dark:border-slate-800 pt-3">
                      <div className="font-medium text-slate-700 dark:text-slate-300">
                        Mode d’importation
                      </div>
                      <div className="flex flex-wrap gap-4">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="importMergeMode"
                            checked={importMergeMode === 'merge'}
                            onChange={() => setImportMergeMode('merge')}
                          />
                          <span>Fusionner / Mettre à jour</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="importMergeMode"
                            checked={importMergeMode === 'replace'}
                            onChange={() => setImportMergeMode('replace')}
                          />
                          <span>Remplacer les canaux existants</span>
                        </label>
                      </div>
                    </div>

                    {inspectResult.hasSecretVault && (
                      <div className="space-y-2.5 border-t border-slate-200 dark:border-slate-800 pt-3">
                        <label className="block font-medium text-slate-700 dark:text-slate-300">
                          Mot de passe de déchiffrement
                        </label>
                        <div className="relative">
                          <input
                            type={showImportPass ? 'text' : 'password'}
                            value={importPassphrase}
                            disabled={allowSkipSecrets}
                            onChange={(e) => setImportPassphrase(e.target.value)}
                            placeholder="Mot de passe saisi lors de l’export"
                            className="w-full px-3 py-2 pr-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 disabled:opacity-50"
                          />
                          <button
                            type="button"
                            onClick={() => setShowImportPass((s) => !s)}
                            className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                            aria-label="Afficher ou masquer le mot de passe"
                          >
                            {showImportPass ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                        <label className="inline-flex items-center gap-2 cursor-pointer text-[11px] text-slate-500 dark:text-slate-400">
                          <input
                            type="checkbox"
                            checked={allowSkipSecrets}
                            onChange={(e) => setAllowSkipSecrets(e.target.checked)}
                          />
                          <span>Ignorer les secrets chiffrés (restaurer uniquement les réglages non sensibles)</span>
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {lastImportReport && (
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1.5 text-[11px]">
                    <div className="flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        Restauré : {lastImportReport.restored.telegram_channels} canaux ·{' '}
                        {lastImportReport.restored.ai_formats} formats IA ·{' '}
                        {lastImportReport.restored.mt5_accounts} comptes MT5
                        {lastImportReport.restored.secrets_restored ? ' · Secrets déchiffrés' : ''}
                      </span>
                    </div>
                    {lastImportReport.warnings.map((w, idx) => (
                      <div key={idx} className="text-amber-600 dark:text-amber-400">
                        • {w}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end">
                <button
                  type="submit"
                  disabled={!inspectResult || importing}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white whitespace-nowrap shrink-0"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{importing ? 'Application...' : 'Appliquer la configuration'}</span>
                </button>
              </div>
            </form>
          </div>
        </>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 text-xs text-slate-600 dark:text-slate-300">
          La sauvegarde locale et l’export/import de configuration (Telegram, Agent IA, comptes MT5) sont réservés aux comptes Super Admin et Trader Maître.
        </div>
      )}

      {/* Section 4: Local UI Preferences */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
          <PanelLeft className="w-5 h-5 text-slate-600 dark:text-slate-300 shrink-0" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Préférences Interface (Navigateur local)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ces préférences d’affichage sont mémorisées localement dans votre navigateur.
            </p>
          </div>
        </div>
        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
          <div className="space-y-2">
            <div className="font-medium text-slate-700 dark:text-slate-300">Thème visuel</div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChangeTheme('light')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border font-medium whitespace-nowrap shrink-0 ${
                  theme === 'light'
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Mode clair</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeTheme('dark')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border font-medium whitespace-nowrap shrink-0 ${
                  theme === 'dark'
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Mode sombre</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-medium text-slate-700 dark:text-slate-300">
              Barre latérale (bureau)
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChangeSidebarCollapsed(true)}
                className={`px-3.5 py-2 rounded-lg border font-medium whitespace-nowrap shrink-0 ${
                  sidebarCollapsed
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Réduite (icônes)
              </button>
              <button
                type="button"
                onClick={() => onChangeSidebarCollapsed(false)}
                className={`px-3.5 py-2 rounded-lg border font-medium whitespace-nowrap shrink-0 ${
                  !sidebarCollapsed
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Dépliée (complète)
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
