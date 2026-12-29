import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCheck, Download, Search, Trash2 } from 'lucide-react';
import { api, formatDateTime } from '../lib/api';
import type { AuthUser, ExecutionLog, Mt5Account, TerminalError } from '../types';
import { TablePaginationBar } from './TablePaginationBar';

interface LogsAndErrorsViewProps {
  user: AuthUser;
  accounts: Mt5Account[];
  errors: TerminalError[];
  logs: ExecutionLog[];
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const LogsAndErrorsView: React.FC<LogsAndErrorsViewProps> = ({
  user,
  accounts,
  errors,
  logs,
  onRefresh,
  onNotify,
}) => {
  const canResolve = user.role === 'super_admin' || user.role === 'master_trader' || user.role === 'operator';
  const [errorFilter, setErrorFilter] = useState<'unresolved' | 'all'>('unresolved');
  const [errorsLimit, setErrorsLimit] = useState<10 | 20 | 50>(10);
  const [errorsPage, setErrorsPage] = useState<number>(1);
  const [levelFilter, setLevelFilter] = useState<string>('ALL');
  const [accountFilter, setAccountFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [logsLimit, setLogsLimit] = useState<10 | 20 | 50>(10);
  const [logsPage, setLogsPage] = useState<number>(1);

  const filteredErrors = useMemo(() => {
    return errors.filter((e) => (errorFilter === 'unresolved' ? !e.resolved : true));
  }, [errors, errorFilter]);

  useEffect(() => {
    setErrorsPage(1);
  }, [errorFilter, errorsLimit]);

  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(filteredErrors.length / errorsLimit));
    if (errorsPage > totalPages) setErrorsPage(totalPages);
  }, [filteredErrors.length, errorsLimit, errorsPage]);

  const displayedErrors = useMemo(() => {
    const start = (errorsPage - 1) * errorsLimit;
    return filteredErrors.slice(start, start + errorsLimit);
  }, [filteredErrors, errorsPage, errorsLimit]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((l) => {
      if (levelFilter !== 'ALL' && l.level !== levelFilter) return false;
      if (accountFilter !== 'ALL' && String(l.account_id) !== accountFilter) return false;
      if (q) {
        const hay = `${l.message} ${l.details} ${l.category} ${l.actor} ${l.account_label || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, levelFilter, accountFilter, searchQuery]);

  useEffect(() => {
    setLogsPage(1);
  }, [levelFilter, accountFilter, searchQuery, logsLimit]);

  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(filteredLogs.length / logsLimit));
    if (logsPage > totalPages) setLogsPage(totalPages);
  }, [filteredLogs.length, logsLimit, logsPage]);

  const displayedLogs = useMemo(() => {
    const start = (logsPage - 1) * logsLimit;
    return filteredLogs.slice(start, start + logsLimit);
  }, [filteredLogs, logsPage, logsLimit]);

  const handleResolveError = async (id: number) => {
    try {
      await api.request(`/api/errors/${id}/resolve`, { method: 'POST' });
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur', 'error');
    }
  };

  const handleResolveAll = async () => {
    try {
      await api.request('/api/errors/resolve-all', { method: 'POST' });
      onNotify('Toutes les notifications d’erreurs ont été marquées comme résolues.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur', 'error');
    }
  };

  const handleExportCsv = async () => {
    try {
      const csv = await api.request<string>('/api/logs/export');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'account-manager-logs.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur export CSV.', 'error');
    }
  };

  const handleClearLogs = async () => {
    try {
      await api.request('/api/logs', { method: 'DELETE' });
      onNotify('Historique des journaux purgé.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur purge.', 'error');
    }
  };

  const unresolvedCount = errors.filter((e) => !e.resolved).length;

  return (
    <div className="space-y-6">
      {/* Terminal Error Notifications */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Notifications d’Erreurs des Terminaux Connectés ({unresolvedCount} actives)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Suivi des déconnexions MT5, erreurs de marge, requotes et rejets d’ordres ·{' '}
              <span className="font-mono tabular-nums">
                {displayedErrors.length}/{filteredErrors.length}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setErrorFilter('unresolved')}
                className={`px-3 py-1 text-xs font-medium rounded-md ${
                  errorFilter === 'unresolved'
                    ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                Non résolues ({unresolvedCount})
              </button>
              <button
                type="button"
                onClick={() => setErrorFilter('all')}
                className={`px-3 py-1 text-xs font-medium rounded-md ${
                  errorFilter === 'all'
                    ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                Toutes ({errors.length})
              </button>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              {([10, 20, 50] as const).map((lim) => (
                <button
                  key={lim}
                  type="button"
                  onClick={() => setErrorsLimit(lim)}
                  className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap ${
                    errorsLimit === lim
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {lim}
                </button>
              ))}
            </div>
            {canResolve && unresolvedCount > 0 && (
              <button
                type="button"
                onClick={handleResolveAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Tout résoudre
              </button>
            )}
          </div>
        </div>

        {filteredErrors.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
            Aucune erreur terminal active à signaler.
          </div>
        ) : (
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {displayedErrors.map((err) => (
                <div
                  key={err.id}
                  className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        err.resolved
                          ? 'text-slate-400'
                          : err.severity === 'critical'
                            ? 'text-red-500'
                            : 'text-amber-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {err.code}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {err.account_label || 'Terminal'} ({err.account_login || '—'})
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-slate-500 tabular-nums">
                          {formatDateTime(err.created_at)}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400 mt-1">{err.message}</p>
                    </div>
                  </div>
                  {err.resolved ? (
                    <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      Résolue
                    </span>
                  ) : (
                    canResolve && (
                      <button
                        type="button"
                        onClick={() => handleResolveError(err.id)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Marquer résolue
                      </button>
                    )
                  )}
                </div>
              ))}
            </div>
            <TablePaginationBar
              page={errorsPage}
              limit={errorsLimit}
              totalItems={filteredErrors.length}
              onPageChange={setErrorsPage}
              itemLabel="alertes"
            />
          </div>
        )}
      </div>

      {/* Execution Debug Logs */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Historique Complet des Logs d’Exécution
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Journal d’audit détaillé pour le débogage des signaux, calculs de lots et événements Bridge ·{' '}
              <span className="font-mono tabular-nums">
                {displayedLogs.length}/{filteredLogs.length}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              {([10, 20, 50] as const).map((lim) => (
                <button
                  key={lim}
                  type="button"
                  onClick={() => setLogsLimit(lim)}
                  className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap ${
                    logsLimit === lim
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {lim}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              Exporter CSV
            </button>
            {user.role === 'super_admin' && (
              <button
                type="button"
                onClick={handleClearLogs}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Purger
              </button>
            )}
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher dans les logs (symbole, ticket, erreur...)"
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
            />
          </div>
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
          >
            <option value="ALL">Tous les niveaux</option>
            <option value="INFO">INFO</option>
            <option value="SUCCESS">SUCCESS</option>
            <option value="WARN">WARN</option>
            <option value="ERROR">ERROR</option>
          </select>
          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
          >
            <option value="ALL">Tous les comptes MT5</option>
            {accounts.map((a) => (
              <option key={a.id} value={String(a.id)}>
                {a.label} ({a.login})
              </option>
            ))}
          </select>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3">Horodatage</th>
                  <th className="py-2.5 pr-3">Niveau</th>
                  <th className="py-2.5 pr-3">Catégorie</th>
                  <th className="py-2.5 pr-3">Compte / Acteur</th>
                  <th className="py-2.5 pr-3">Message & Détails</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {displayedLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Aucun journal correspondant aux filtres sélectionnés.
                    </td>
                  </tr>
                ) : (
                  displayedLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateTime(log.created_at)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] font-semibold whitespace-nowrap">
                        <span
                          className={
                            log.level === 'ERROR'
                              ? 'text-red-600 dark:text-red-400'
                              : log.level === 'WARN'
                                ? 'text-amber-600 dark:text-amber-400'
                                : log.level === 'SUCCESS'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-blue-600 dark:text-blue-400'
                          }
                        >
                          {log.level}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {log.category}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <div className="text-slate-900 dark:text-slate-100 font-medium">
                          {log.account_label || 'Plateforme'}
                        </div>
                        <div className="text-[11px] text-slate-500">{log.actor}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="text-slate-900 dark:text-slate-100">{log.message}</div>
                        {log.details && (
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {log.details}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {filteredLogs.length > 0 && (
            <TablePaginationBar
              page={logsPage}
              limit={logsLimit}
              totalItems={filteredLogs.length}
              onPageChange={setLogsPage}
              itemLabel="logs"
            />
          )}
        </div>
      </div>
    </div>
  );
};

