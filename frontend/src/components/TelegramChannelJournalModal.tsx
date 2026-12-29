import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  Image as ImageIcon,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { api, formatDateTime, formatSignedMoney } from '../lib/api';
import type {
  TelegramChannel,
  TelegramChannelJournalEntry,
  TelegramChannelJournalResponse,
} from '../types';

interface TelegramChannelJournalModalProps {
  channel: TelegramChannel | null;
  parseSourceLabels: Record<string, { label: string; className: string }>;
  onClose: () => void;
  onOpenMessageImage?: (entry: TelegramChannelJournalEntry) => void;
}

type ClosedOutcomeFilter = 'all' | 'win' | 'loss';
type JournalSortBy = 'date' | 'profit' | 'message_id';
type SortDirection = 'desc' | 'asc';

function toTimestampMs(isoOrSql: string | null | undefined): number {
  if (!isoOrSql) return 0;
  const normalized = isoOrSql.includes('T') ? isoOrSql : `${isoOrSql.replace(' ', 'T')}Z`;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : 0;
}

export const TelegramChannelJournalModal: React.FC<TelegramChannelJournalModalProps> = ({
  channel,
  parseSourceLabels,
  onClose,
  onOpenMessageImage,
}) => {
  const [data, setData] = useState<TelegramChannelJournalResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcomeFilter, setOutcomeFilter] = useState<ClosedOutcomeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<JournalSortBy>('date');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [pageLimit, setPageLimit] = useState<10 | 20 | 50>(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [previewEntry, setPreviewEntry] = useState<TelegramChannelJournalEntry | null>(null);

  const fetchJournal = useCallback(async () => {
    if (!channel) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.request<TelegramChannelJournalResponse>(
        `/api/telegram/channels/${channel.id}/journal`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger le journal du canal.');
    } finally {
      setLoading(false);
    }
  }, [channel]);

  useEffect(() => {
    if (!channel) {
      setData(null);
      setError(null);
      setOutcomeFilter('all');
      setSearchQuery('');
      setSortBy('date');
      setSortDirection('desc');
      setPageLimit(10);
      setCurrentPage(1);
      setPreviewEntry(null);
      return;
    }
    fetchJournal();
  }, [channel, fetchJournal]);

  useEffect(() => {
    setCurrentPage(1);
  }, [channel?.id, outcomeFilter, searchQuery, sortBy, sortDirection, pageLimit]);

  const effectiveChannel = data?.channel ?? channel;
  const stats = effectiveChannel?.stats ?? {
    closed_trades: 0,
    winning_trades: 0,
    losing_trades: 0,
    winrate: 0,
    total_profit: 0,
    signals_count: 0,
  };

  const closedEntries = data?.closed_entries ?? [];
  const activeEntries = data?.active_entries ?? [];
  const unclosedSignalsCount = data?.unclosed_signals_count ?? 0;

  const matchesSearch = useCallback(
    (entry: TelegramChannelJournalEntry, q: string) => {
      if (!q) return true;
      const msgToken =
        entry.external_message_id > 0
          ? `msg #${entry.external_message_id}`
          : `#${entry.message_id}`;
      const sigToken = `#${entry.signal_id}`;
      const sourceLabel = parseSourceLabels[entry.parse_source]?.label || entry.parse_source;
      const hay = [
        msgToken,
        sigToken,
        entry.symbol,
        entry.order_type,
        entry.raw_text,
        sourceLabel,
        entry.learned_format_id ? `#${entry.learned_format_id}` : '',
        entry.ticket,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    },
    [parseSourceLabels]
  );

  const compareEntries = useCallback(
    (a: TelegramChannelJournalEntry, b: TelegramChannelJournalEntry) => {
      const dir = sortDirection === 'asc' ? 1 : -1;
      if (sortBy === 'profit') {
        if (a.net_profit !== b.net_profit) {
          return (a.net_profit - b.net_profit) * dir;
        }
      } else if (sortBy === 'message_id') {
        const idA = a.external_message_id > 0 ? a.external_message_id : a.message_id;
        const idB = b.external_message_id > 0 ? b.external_message_id : b.message_id;
        if (idA !== idB) {
          return (idA - idB) * dir;
        }
      } else {
        const tA = toTimestampMs(a.message_date || a.closed_at || a.opened_at);
        const tB = toTimestampMs(b.message_date || b.closed_at || b.opened_at);
        if (tA !== tB) {
          return (tA - tB) * dir;
        }
      }
      if (a.message_id !== b.message_id) return (a.message_id - b.message_id) * dir;
      return (a.signal_id - b.signal_id) * dir;
    },
    [sortBy, sortDirection]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const sortedClosedEntries = useMemo(() => {
    const filtered = closedEntries.filter((entry) => {
      if (outcomeFilter === 'win' && !(entry.net_profit > 0)) return false;
      if (outcomeFilter === 'loss' && !(entry.net_profit <= 0)) return false;
      return matchesSearch(entry, normalizedQuery);
    });
    return [...filtered].sort(compareEntries);
  }, [closedEntries, outcomeFilter, matchesSearch, normalizedQuery, compareEntries]);

  const totalClosedFiltered = sortedClosedEntries.length;
  const totalPages = Math.max(1, Math.ceil(totalClosedFiltered / pageLimit));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = totalClosedFiltered === 0 ? 0 : (safePage - 1) * pageLimit + 1;
  const endIndex = totalClosedFiltered === 0 ? 0 : Math.min(safePage * pageLimit, totalClosedFiltered);

  const paginatedClosedEntries = useMemo(() => {
    const start = (safePage - 1) * pageLimit;
    return sortedClosedEntries.slice(start, start + pageLimit);
  }, [sortedClosedEntries, safePage, pageLimit]);

  const sortedActiveEntries = useMemo(() => {
    return [...activeEntries.filter((entry) => matchesSearch(entry, normalizedQuery))].sort(
      compareEntries
    );
  }, [activeEntries, matchesSearch, normalizedQuery, compareEntries]);

  const openFloatingTotal = useMemo(() => {
    const sum = activeEntries
      .filter((e) => e.status === 'OPEN')
      .reduce((acc, e) => acc + e.net_profit, 0);
    return Number(sum.toFixed(2));
  }, [activeEntries]);

  if (!channel || !effectiveChannel) return null;

  const renderSourceText = (entry: TelegramChannelJournalEntry) => {
    const meta = parseSourceLabels[entry.parse_source] ?? {
      label: entry.parse_source || '—',
      className: 'text-slate-500',
    };
    return (
      <span className={`font-medium ${meta.className}`}>
        {meta.label}
        {entry.learned_format_id ? ` #${entry.learned_format_id}` : ''}
      </span>
    );
  };

  const renderEntryRow = (entry: TelegramChannelJournalEntry, isClosedSection: boolean) => {
    const isWin = entry.net_profit > 0;
    const isZero = entry.net_profit === 0;
    const msgIdLabel =
      entry.external_message_id > 0
        ? `Msg #${entry.external_message_id}`
        : `Msg #${entry.message_id} (interne)`;

    return (
      <div
        key={entry.entry_key}
        className="px-4 py-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors flex flex-wrap items-center justify-between gap-3"
      >
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {msgIdLabel}
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
              {formatDateTime(entry.message_date)}
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-700 dark:text-slate-300">
              Analyse : {renderSourceText(entry)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            <span className="font-mono font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
              Ordre maître : #{entry.signal_id}
              {entry.tp_label ? ` (${entry.tp_label})` : ''}
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
              {entry.symbol} · {entry.order_type.replace('_', ' ')} · {entry.lot.toFixed(2)} lot
            </span>
            {entry.account_role === 'client' && entry.account_label && (
              <>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Repli client ({entry.account_label})
                </span>
              </>
            )}
            {entry.ticket && (
              <>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Ticket {entry.ticket}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right">
            {isClosedSection ? (
              <>
                <div
                  className={`font-mono text-sm font-bold tabular-nums ${
                    isWin
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : isZero
                        ? 'text-slate-600 dark:text-slate-300'
                        : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {formatSignedMoney(entry.net_profit, entry.currency)}
                </div>
                <div
                  className={`text-[11px] font-medium ${
                    isWin
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : isZero
                        ? 'text-slate-500 dark:text-slate-400'
                        : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {isWin ? 'Gain' : isZero ? 'Neutre (0,00)' : 'Perte'}
                  {entry.closed_at ? ` · ${formatDateTime(entry.closed_at)}` : ''}
                </div>
              </>
            ) : (
              <>
                <div
                  className={`font-mono text-sm font-semibold tabular-nums ${
                    entry.status === 'OPEN'
                      ? entry.net_profit >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {entry.status === 'OPEN'
                    ? formatSignedMoney(entry.net_profit, entry.currency)
                    : '—'}
                </div>
                <div className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                  {entry.status === 'OPEN'
                    ? 'Position ouverte'
                    : entry.status === 'PENDING_VALIDATION'
                      ? 'À valider'
                      : 'Ordre en attente'}
                </div>
              </>
            )}
          </div>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPreviewEntry(entry)}
              title="Afficher l’aperçu du message Telegram"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Aperçu
            </button>
            {entry.has_image && onOpenMessageImage && (
              <button
                type="button"
                onClick={() => onOpenMessageImage(entry)}
                title="Voir la capture image Telegram"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ImageIcon className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4">
        <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {/* Header */}
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Journal des signaux · {effectiveChannel.label}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                  {effectiveChannel.channel_identifier} · {stats.signals_count} signal(ux) lié(s)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={fetchJournal}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Actualiser
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fermer le journal"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Reconciliation Summary Strip */}
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] grid grid-cols-2 sm:grid-cols-4 gap-4 shrink-0">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Winrate (clôturés)</div>
              <div
                className={`font-mono text-base font-bold tabular-nums ${
                  stats.closed_trades === 0
                    ? 'text-slate-400'
                    : stats.winrate >= 50
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : stats.winrate >= 40
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-red-600 dark:text-red-400'
                }`}
              >
                {stats.closed_trades > 0 ? `${stats.winrate.toFixed(1)}%` : '—'}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Profit / Perte net</div>
              <div
                className={`font-mono text-base font-bold tabular-nums ${
                  stats.closed_trades === 0
                    ? 'text-slate-400'
                    : stats.total_profit >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                }`}
              >
                {stats.closed_trades > 0 ? formatSignedMoney(stats.total_profit) : '—'}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Bilan clôturé</div>
              <div className="font-mono text-sm font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                <span className="text-emerald-600 dark:text-emerald-400">{stats.winning_trades}G</span>
                {' / '}
                <span className="text-red-600 dark:text-red-400">{stats.losing_trades}P</span>
                {' · '}
                <span>{stats.closed_trades} clôturé(s)</span>
              </div>
            </div>

            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">En cours (hors Winrate)</div>
              <div className="font-mono text-sm font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                {activeEntries.length} actif(s)
                {activeEntries.some((e) => e.status === 'OPEN') && (
                  <span
                    className={`ml-1.5 ${
                      openFloatingTotal >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    ({formatSignedMoney(openFloatingTotal)})
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Filter, Sort & Limit Controls */}
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setOutcomeFilter('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  outcomeFilter === 'all'
                    ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Tous ({closedEntries.length})
              </button>
              <button
                type="button"
                onClick={() => setOutcomeFilter('win')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  outcomeFilter === 'win'
                    ? 'bg-white dark:bg-[#111827] text-emerald-600 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Gagnants ({stats.winning_trades})
              </button>
              <button
                type="button"
                onClick={() => setOutcomeFilter('loss')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  outcomeFilter === 'loss'
                    ? 'bg-white dark:bg-[#111827] text-red-600 dark:text-red-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Perdants ({stats.losing_trades})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-48 sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Msg #, #ordre, symbole..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as JournalSortBy)}
                aria-label="Critère de tri du journal"
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-800 dark:text-slate-200"
              >
                <option value="date">Trier : Date</option>
                <option value="profit">Trier : Profit / Perte</option>
                <option value="message_id">Trier : ID message</option>
              </select>

              <button
                type="button"
                onClick={() => setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                title={sortDirection === 'desc' ? 'Tri décroissant actif' : 'Tri croissant actif'}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {sortDirection === 'desc' ? (
                  <ArrowDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                ) : (
                  <ArrowUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                )}
                <span>{sortDirection === 'desc' ? 'Décroissant' : 'Croissant'}</span>
              </button>

              <select
                value={pageLimit}
                onChange={(e) => setPageLimit(Number(e.target.value) as 10 | 20 | 50)}
                aria-label="Limite de lignes par page"
                className="px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-800 dark:text-slate-200"
              >
                <option value={10}>10 / page</option>
                <option value={20}>20 / page</option>
                <option value={50}>50 / page</option>
              </select>
            </div>
          </div>

          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
            {loading && !data ? (
              <div className="p-8 space-y-3">
                <div className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
                <div className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
                <div className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
              </div>
            ) : error ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
                <button
                  type="button"
                  onClick={fetchJournal}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Réessayer
                </button>
              </div>
            ) : (
              <>
                {/* Section 1: Closed Trades */}
                <div>
                  <div className="px-5 py-2.5 bg-slate-50/60 dark:bg-[#0B0F17]/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Ordres clôturés (comptabilisés dans le Winrate &amp; Profit/Perte)
                    </h4>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {totalClosedFiltered} résultat(s)
                    </span>
                  </div>

                  {paginatedClosedEntries.length === 0 ? (
                    <div className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                      {closedEntries.length === 0
                        ? 'Aucun ordre clôturé pour ce canal pour le moment.'
                        : 'Aucun ordre clôturé ne correspond aux filtres sélectionnés.'}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {paginatedClosedEntries.map((entry) => renderEntryRow(entry, true))}
                    </div>
                  )}

                  {/* Pagination Footer */}
                  <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] flex flex-wrap items-center justify-between gap-3">
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {totalClosedFiltered === 0 ? (
                        <span>Aucun ordre clôturé affiché</span>
                      ) : (
                        <span>
                          Affichage{' '}
                          <span className="text-slate-800 dark:text-slate-200 font-semibold">
                            {startIndex}–{endIndex}
                          </span>{' '}
                          sur{' '}
                          <span className="text-slate-800 dark:text-slate-200 font-semibold">
                            {totalClosedFiltered}
                          </span>{' '}
                          ordre(s)
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={safePage <= 1 || totalClosedFiltered === 0}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Précédent</span>
                      </button>

                      <span className="px-2.5 py-1 text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-lg">
                        Page {safePage} / {totalPages}
                      </span>

                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={safePage >= totalPages || totalClosedFiltered === 0}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors"
                      >
                        <span>Suivant</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Section 2: Active / Open / Pending Signals */}
                <div>
                  <div className="px-5 py-2.5 bg-slate-50/60 dark:bg-[#0B0F17]/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Positions &amp; ordres en cours (hors Winrate clôturé)
                    </h4>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {sortedActiveEntries.length} actif(s)
                      {unclosedSignalsCount > 0 ? ` · ${unclosedSignalsCount} annulé(s)/expiré(s)` : ''}
                    </span>
                  </div>

                  {sortedActiveEntries.length === 0 ? (
                    <div className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      {activeEntries.length === 0
                        ? 'Aucune position ouverte ou en attente sur ce canal.'
                        : 'Aucun ordre en cours ne correspond à votre recherche.'}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {sortedActiveEntries.map((entry) => renderEntryRow(entry, false))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Lightweight Telegram Message Preview Modal */}
      {previewEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {previewEntry.external_message_id > 0
                    ? `Msg #${previewEntry.external_message_id}`
                    : `Msg interne #${previewEntry.message_id}`}{' '}
                  · {effectiveChannel.label}
                </h4>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatDateTime(previewEntry.message_date)} · Ordre maître #{previewEntry.signal_id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewEntry(null)}
                aria-label="Fermer l'aperçu du message"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-300">
                  Analyse &amp; source : {renderSourceText(previewEntry)}
                </span>
                {previewEntry.status === 'CLOSED' ? (
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      previewEntry.net_profit > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : previewEntry.net_profit === 0
                          ? 'text-slate-600 dark:text-slate-300'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatSignedMoney(previewEntry.net_profit, previewEntry.currency)}
                  </span>
                ) : (
                  <span className="font-mono text-amber-600 dark:text-amber-400 font-medium">
                    {previewEntry.status === 'OPEN'
                      ? `Ouvert (${formatSignedMoney(previewEntry.net_profit, previewEntry.currency)})`
                      : previewEntry.status === 'PENDING_VALIDATION'
                        ? 'En attente de validation'
                        : 'Ordre limite en attente'}
                  </span>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3 max-h-72 overflow-y-auto">
                <pre className="text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                  {previewEntry.raw_text.trim()
                    ? previewEntry.raw_text
                    : previewEntry.has_image
                      ? '[Signal transmis par capture image sans légende texte]'
                      : '—'}
                </pre>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  {previewEntry.symbol} · {previewEntry.order_type.replace('_', ' ')} ·{' '}
                  {previewEntry.lot.toFixed(2)} lot @ {previewEntry.entry_price}
                </span>
                {previewEntry.has_image && onOpenMessageImage && (
                  <button
                    type="button"
                    onClick={() => onOpenMessageImage(previewEntry)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-sans font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                    Voir capture
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
