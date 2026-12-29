import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { api, formatDateTime, formatMoney, formatSignedMoney } from '../lib/api';
import { getSymbolSpec, isBuyDirection } from '../shared/lotCalculator';
import type { AccountJournalData, AuthUser, Mt5Account } from '../types';

interface AccountJournalModalProps {
  account: Mt5Account;
  user: AuthUser;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type JournalTradeFilter = 'ALL' | 'OPEN' | 'PENDING' | 'CLOSED' | 'WINS' | 'LOSSES';

const NOTE_TAGS = ['Analyse', 'Plan', 'Psychologie', 'Erreur', 'Revue'] as const;

export const AccountJournalModal: React.FC<AccountJournalModalProps> = ({
  account,
  user,
  onClose,
  onNotify,
}) => {
  const canEditNotes = user.role !== 'viewer';
  const [data, setData] = useState<AccountJournalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<'cumulative' | 'equity'>('cumulative');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [tradeFilter, setTradeFilter] = useState<JournalTradeFilter>('ALL');

  // Note form state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteTag, setNoteTag] = useState<string>('Analyse');
  const [noteBody, setNoteBody] = useState('');
  const [linkedTradeId, setLinkedTradeId] = useState<string>('');
  const [savingNote, setSavingNote] = useState(false);
  const [deletingNoteId, setDeletingNoteId] = useState<number | null>(null);

  const loadJournal = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.request<AccountJournalData>(`/api/accounts/${account.id}/journal`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger le journal.');
    } finally {
      setLoading(false);
    }
  }, [account.id]);

  useEffect(() => {
    loadJournal();
  }, [loadJournal]);

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditNotes || !noteBody.trim()) return;
    setSavingNote(true);
    try {
      const updated = await api.request<AccountJournalData>(
        `/api/accounts/${account.id}/journal/notes`,
        {
          method: 'POST',
          body: JSON.stringify({
            title: noteTitle.trim(),
            mood_tag: noteTag,
            note: noteBody.trim(),
            linked_trade_id: linkedTradeId ? Number(linkedTradeId) : null,
          }),
        }
      );
      setData(updated);
      setNoteTitle('');
      setNoteBody('');
      setLinkedTradeId('');
      onNotify('Note ajoutée au journal de trading.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur ajout note.', 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteNote = async (noteId: number) => {
    if (!canEditNotes) return;
    setDeletingNoteId(noteId);
    try {
      const updated = await api.request<AccountJournalData>(
        `/api/accounts/${account.id}/journal/notes/${noteId}`,
        { method: 'DELETE' }
      );
      setData(updated);
      onNotify('Note supprimée.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur suppression note.', 'error');
    } finally {
      setDeletingNoteId(null);
    }
  };

  const filteredTrades = useMemo(() => {
    if (!data) return [];
    switch (tradeFilter) {
      case 'OPEN':
        return data.trades.filter((t) => t.status === 'OPEN');
      case 'PENDING':
        return data.trades.filter((t) => t.status === 'PENDING');
      case 'CLOSED':
        return data.trades.filter((t) => t.status === 'CLOSED' || t.status === 'CANCELLED');
      case 'WINS':
        return data.trades.filter(
          (t) => t.status === 'CLOSED' && t.profit + t.commission + t.swap > 0
        );
      case 'LOSSES':
        return data.trades.filter(
          (t) => t.status === 'CLOSED' && t.profit + t.commission + t.swap <= 0
        );
      default:
        return data.trades;
    }
  }, [data, tradeFilter]);

  // SVG Curve math
  const svgW = 760;
  const svgH = 210;
  const padL = 68;
  const padR = 16;
  const padT = 16;
  const padB = 24;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const curveGeometry = useMemo(() => {
    const pts = data?.curve || [];
    if (pts.length === 0) {
      return { minVal: 0, maxVal: 100, linePath: '', areaPath: '', zeroY: null as number | null, coords: [] };
    }
    const vals = pts.map((p) => (chartMode === 'cumulative' ? p.cumulative_pnl : p.equity_estimate));
    const rawMin = Math.min(...vals, chartMode === 'cumulative' ? 0 : vals[0]);
    const rawMax = Math.max(...vals, chartMode === 'cumulative' ? 0 : vals[0]);
    const span = Math.max(20, rawMax - rawMin);
    const minV = rawMin - span * 0.12;
    const maxV = rawMax + span * 0.12;

    const getX = (i: number) =>
      pts.length === 1 ? padL + plotW / 2 : padL + (i / (pts.length - 1)) * plotW;
    const getY = (v: number) => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;

    const coords = pts.map((p, idx) => {
      const val = chartMode === 'cumulative' ? p.cumulative_pnl : p.equity_estimate;
      return { x: getX(idx), y: getY(val), point: p, value: val };
    });

    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      coords.length > 0
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : '';
    const zeroY = chartMode === 'cumulative' && minV <= 0 && maxV >= 0 ? getY(0) : null;

    return { minVal: minV, maxVal: maxV, linePath, areaPath, zeroY, coords };
  }, [data?.curve, chartMode, plotW, plotH]);

  const activePoint =
    hoverIdx !== null && curveGeometry.coords[hoverIdx]
      ? curveGeometry.coords[hoverIdx]
      : curveGeometry.coords[curveGeometry.coords.length - 1];

  const liveAcc = data?.account || account;
  const stats = data?.stats;
  const isPositiveNet = (stats?.net_realized_pnl ?? 0) >= 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-5">
      <div className="w-full max-w-5xl max-h-[92vh] bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                Journal de Trading · {liveAcc.label}
              </h3>
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums truncate">
                {liveAcc.role === 'master' ? 'Maître' : 'Client'} · Login {liveAcc.login} · {liveAcc.server}
                {liveAcc.balance_synced
                  ? ` · Solde ${formatMoney(liveAcc.balance, liveAcc.currency)} · Equity ${formatMoney(liveAcc.equity, liveAcc.currency)}`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadJournal}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualiser
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Fermer le journal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {loading && !data ? (
            <div className="py-16 text-center text-xs text-slate-500">
              Chargement du journal et de la courbe d’évolution...
            </div>
          ) : error && !data ? (
            <div className="py-12 text-center text-xs text-red-500">{error}</div>
          ) : data && stats ? (
            <>
              {/* 4 KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    PnL Net Réalisé
                  </div>
                  <div
                    className={`font-mono text-lg font-bold tabular-nums mt-0.5 ${
                      stats.net_realized_pnl >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatSignedMoney(stats.net_realized_pnl, liveAcc.currency)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                    Brut +{stats.gross_profit.toFixed(2)} / -{stats.gross_loss.toFixed(2)}
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Winrate ({stats.closed_trades} clôturés)
                  </div>
                  <div className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                    {stats.closed_trades > 0 ? `${stats.winrate.toFixed(1)}%` : '—'}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums mt-0.5">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {stats.winning_trades}G
                    </span>
                    <span className="text-slate-400"> / </span>
                    <span className="text-red-600 dark:text-red-400">{stats.losing_trades}P</span>
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Profit Factor / Drawdown Max
                  </div>
                  <div className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                    {stats.profit_factor !== null
                      ? stats.profit_factor >= 99
                        ? '∞'
                        : stats.profit_factor.toFixed(2)
                      : '—'}
                  </div>
                  <div className="text-[11px] font-mono text-red-600 dark:text-red-400 tabular-nums mt-0.5">
                    DD Max : -{formatMoney(stats.max_drawdown, liveAcc.currency)}
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Positions & Flottant
                  </div>
                  <div
                    className={`font-mono text-lg font-bold tabular-nums mt-0.5 ${
                      stats.floating_pnl >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatSignedMoney(stats.floating_pnl, liveAcc.currency)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                    {stats.open_trades} ouv. · {stats.pending_trades} att. · {stats.total_trades} total
                  </div>
                </div>
              </div>

              {/* Evolution Curve */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Courbe d’Évolution du Compte
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Progression chronologique sur les trades clôturés
                    </p>
                  </div>

                  <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setChartMode('cumulative')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        chartMode === 'cumulative'
                          ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      PnL Cumulé
                    </button>
                    <button
                      type="button"
                      onClick={() => setChartMode('equity')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        chartMode === 'equity'
                          ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Courbe Capital
                    </button>
                  </div>
                </div>

                {activePoint && (
                  <div className="flex flex-wrap items-center gap-5 text-xs">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 mr-1.5">Point #{activePoint.point.index} :</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {activePoint.point.symbol}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 mr-1.5">Trade :</span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          activePoint.point.trade_pnl >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatSignedMoney(activePoint.point.trade_pnl, liveAcc.currency)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 mr-1.5">
                        {chartMode === 'cumulative' ? 'Cumul :' : 'Capital estimé :'}
                      </span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {chartMode === 'cumulative'
                          ? formatSignedMoney(activePoint.point.cumulative_pnl, liveAcc.currency)
                          : formatMoney(activePoint.point.equity_estimate, liveAcc.currency)}
                      </span>
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 font-mono text-[11px] tabular-nums">
                      {formatDateTime(activePoint.point.timestamp)}
                    </div>
                  </div>
                )}

                {curveGeometry.coords.length === 0 ? (
                  <div className="h-[190px] flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                    Aucun trade clôturé pour tracer la courbe d’évolution de ce compte.
                  </div>
                ) : (
                  <div className="w-full overflow-hidden">
                    <svg
                      viewBox={`0 0 ${svgW} ${svgH}`}
                      className="w-full h-[210px] select-none"
                      onMouseLeave={() => setHoverIdx(null)}
                    >
                      <defs>
                        <linearGradient id={`journalGrad-${account.id}`} x1="0" y1="0" x2="0" y2="1">
                          <stop
                            offset="0%"
                            stopColor={isPositiveNet ? '#16A34A' : '#DC2626'}
                            stopOpacity="0.22"
                          />
                          <stop
                            offset="100%"
                            stopColor={isPositiveNet ? '#16A34A' : '#DC2626'}
                            stopOpacity="0.01"
                          />
                        </linearGradient>
                      </defs>

                      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                        const y = padT + t * plotH;
                        const val =
                          curveGeometry.maxVal -
                          t * (curveGeometry.maxVal - curveGeometry.minVal);
                        return (
                          <g key={t}>
                            <line
                              x1={padL}
                              y1={y}
                              x2={svgW - padR}
                              y2={y}
                              className="stroke-slate-200 dark:stroke-slate-800"
                              strokeDasharray="3 3"
                            />
                            <text
                              x={padL - 8}
                              y={y + 4}
                              textAnchor="end"
                              className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
                            >
                              {val.toFixed(0)}
                            </text>
                          </g>
                        );
                      })}

                      {curveGeometry.zeroY !== null && (
                        <line
                          x1={padL}
                          y1={curveGeometry.zeroY}
                          x2={svgW - padR}
                          y2={curveGeometry.zeroY}
                          className="stroke-slate-400 dark:stroke-slate-600"
                          strokeDasharray="4 2"
                          strokeWidth="1"
                        />
                      )}

                      <path d={curveGeometry.areaPath} fill={`url(#journalGrad-${account.id})`} />
                      <path
                        d={curveGeometry.linePath}
                        fill="none"
                        stroke={isPositiveNet ? '#16A34A' : '#DC2626'}
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />

                      {activePoint && (
                        <g>
                          <line
                            x1={activePoint.x}
                            y1={padT}
                            x2={activePoint.x}
                            y2={padT + plotH}
                            className="stroke-slate-300 dark:stroke-slate-700"
                            strokeWidth="1"
                          />
                          <circle
                            cx={activePoint.x}
                            cy={activePoint.y}
                            r="4"
                            fill={isPositiveNet ? '#16A34A' : '#DC2626'}
                            className="stroke-white dark:stroke-[#111827]"
                            strokeWidth="2"
                          />
                        </g>
                      )}

                      {curveGeometry.coords.map((c, idx) => {
                        const sliceW = plotW / Math.max(1, curveGeometry.coords.length);
                        return (
                          <rect
                            key={c.point.index}
                            x={c.x - sliceW / 2}
                            y={padT}
                            width={sliceW}
                            height={plotH}
                            fill="transparent"
                            onMouseEnter={() => setHoverIdx(idx)}
                          />
                        );
                      })}
                    </svg>
                  </div>
                )}
              </div>

              {/* Bottom 2-column split: Trade History + Personal Trader Notes */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Account Trade History */}
                <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Historique du Compte ({filteredTrades.length})
                    </h4>
                    <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                      {(
                        [
                          ['ALL', 'Tous'],
                          ['CLOSED', 'Clôturés'],
                          ['WINS', 'Gagnants'],
                          ['LOSSES', 'Perdants'],
                          ['OPEN', 'Ouverts'],
                        ] as const
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setTradeFilter(k)}
                          className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                            tradeFilter === k
                              ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                              : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-2 pr-2">Date / Symbole</th>
                          <th className="py-2 pr-2 text-right">Lot</th>
                          <th className="py-2 pr-2 text-right">Entrée</th>
                          <th className="py-2 pr-2 text-right">PnL Net</th>
                          <th className="py-2 text-right">Statut</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                        {filteredTrades.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-slate-500">
                              Aucun trade pour ce filtre sur ce compte.
                            </td>
                          </tr>
                        ) : (
                          filteredTrades.map((tr) => {
                            const digits = getSymbolSpec(tr.symbol).digits;
                            const buy = isBuyDirection(tr.order_type);
                            const netPnl = tr.profit + tr.commission + tr.swap;
                            return (
                              <tr key={tr.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                                <td className="py-2 pr-2">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                      {tr.symbol}
                                    </span>
                                    <span
                                      className={`font-mono text-[10px] font-semibold ${
                                        buy
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : 'text-red-600 dark:text-red-400'
                                      }`}
                                    >
                                      {tr.order_type}
                                    </span>
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                                    {formatDateTime(tr.closed_at || tr.opened_at)}
                                  </div>
                                </td>
                                <td className="py-2 pr-2 text-right font-mono tabular-nums">
                                  {tr.lot.toFixed(2)}
                                </td>
                                <td className="py-2 pr-2 text-right font-mono tabular-nums">
                                  {tr.entry_price.toFixed(digits)}
                                </td>
                                <td
                                  className={`py-2 pr-2 text-right font-mono font-semibold tabular-nums ${
                                    netPnl > 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : netPnl < 0
                                        ? 'text-red-600 dark:text-red-400'
                                        : 'text-slate-500'
                                  }`}
                                >
                                  {formatSignedMoney(netPnl, liveAcc.currency)}
                                </td>
                                <td className="py-2 text-right text-[11px] text-slate-500">
                                  {tr.status === 'OPEN'
                                    ? 'Ouvert'
                                    : tr.status === 'PENDING'
                                      ? 'Attente'
                                      : tr.status === 'CLOSED'
                                        ? 'Clôturé'
                                        : tr.status === 'REJECTED'
                                          ? 'Rejeté'
                                          : 'Annulé'}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Personal Trader Notes */}
                <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 flex flex-col">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Notes & Observations ({data.notes.length})
                    </h4>
                  </div>

                  {canEditNotes && (
                    <form
                      onSubmit={handleAddNote}
                      className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-2"
                    >
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={noteTitle}
                          onChange={(e) => setNoteTitle(e.target.value)}
                          placeholder="Titre (ex. Setup Londres)"
                          maxLength={120}
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                        />
                        <select
                          value={noteTag}
                          onChange={(e) => setNoteTag(e.target.value)}
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                        >
                          {NOTE_TAGS.map((tag) => (
                            <option key={tag} value={tag}>
                              {tag}
                            </option>
                          ))}
                        </select>
                      </div>

                      {data.trades.length > 0 && (
                        <select
                          value={linkedTradeId}
                          onChange={(e) => setLinkedTradeId(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                        >
                          <option value="">Lier à un trade (optionnel)</option>
                          {data.trades.slice(0, 30).map((t) => (
                            <option key={t.id} value={String(t.id)}>
                              {t.symbol} {t.order_type} ({t.ticket}) · {formatSignedMoney(t.profit + t.commission + t.swap, liveAcc.currency)}
                            </option>
                          ))}
                        </select>
                      )}

                      <textarea
                        rows={2}
                        required
                        value={noteBody}
                        onChange={(e) => setNoteBody(e.target.value)}
                        placeholder="Observation, contexte de marché, discipline, leçon apprise..."
                        maxLength={2000}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                      />

                      <button
                        type="submit"
                        disabled={savingNote || !noteBody.trim()}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {savingNote ? 'Enregistrement...' : 'Ajouter au journal'}
                      </button>
                    </form>
                  )}

                  <div className="space-y-2.5 max-h-[260px] overflow-y-auto flex-1">
                    {data.notes.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        Aucune note personnelle enregistrée pour ce compte.
                      </div>
                    ) : (
                      data.notes.map((n) => (
                        <div
                          key={n.id}
                          className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {n.title || n.mood_tag}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                {n.mood_tag} · {formatDateTime(n.created_at)}
                                {n.equity_at_note !== null
                                  ? ` · Eq. ${formatMoney(n.equity_at_note, liveAcc.currency)}`
                                  : ''}
                              </div>
                            </div>
                            {canEditNotes && (
                              <button
                                type="button"
                                disabled={deletingNoteId === n.id}
                                onClick={() => handleDeleteNote(n.id)}
                                title="Supprimer cette note"
                                className="p-1 text-slate-400 hover:text-red-500 disabled:opacity-40 shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          {n.linked_trade_label && (
                            <div className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                              Trade lié : {n.linked_trade_label}
                            </div>
                          )}
                          <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                            {n.note}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
