import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { formatMoney, formatSignedMoney, formatTime } from '../lib/api';
import type { EquitySnapshot, Mt5Account, TradeExecution } from '../types';

interface PerformanceChartsProps {
  snapshots: EquitySnapshot[];
  accounts: Mt5Account[];
  trades: TradeExecution[];
  onSelectAccount?: (account: Mt5Account) => void;
}

type TimeframeKey = 'all' | '24h' | '6h' | '1h';
type SeriesMode = 'clients' | 'master' | 'compare';

const TIMEFRAME_MS: Record<TimeframeKey, number | null> = {
  all: null,
  '24h': 24 * 3_600_000,
  '6h': 6 * 3_600_000,
  '1h': 3_600_000,
};

function parseSnapMs(ts: string): number {
  if (!ts) return 0;
  const iso = ts.includes('T')
    ? ts.endsWith('Z') || ts.includes('+')
      ? ts
      : `${ts}Z`
    : `${ts.replace(' ', 'T')}Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export const PerformanceCharts: React.FC<PerformanceChartsProps> = ({
  snapshots,
  accounts,
  trades,
  onSelectAccount,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [seriesMode, setSeriesMode] = useState<SeriesMode>('clients');
  const [timeframe, setTimeframe] = useState<TimeframeKey>('all');

  const points = useMemo(() => {
    if (snapshots.length === 0) return [];
    const windowMs = TIMEFRAME_MS[timeframe];
    if (!windowMs) return snapshots;
    const latestMs = parseSnapMs(snapshots[snapshots.length - 1].timestamp) || Date.now();
    const cutoff = latestMs - windowMs;
    const filtered = snapshots.filter((s) => parseSnapMs(s.timestamp) >= cutoff);
    return filtered.length >= 2 ? filtered : snapshots.slice(-Math.min(snapshots.length, 6));
  }, [snapshots, timeframe]);

  const width = 760;
  const height = 248;
  const padL = 68;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const {
    minVal,
    maxVal,
    equityPath,
    balancePath,
    masterPath,
    areaPath,
    coords,
    periodDelta,
    periodDeltaPct,
  } = useMemo(() => {
    if (points.length === 0) {
      return {
        minVal: 0,
        maxVal: 100,
        equityPath: '',
        balancePath: '',
        masterPath: '',
        areaPath: '',
        coords: [],
        periodDelta: 0,
        periodDeltaPct: 0,
      };
    }
    const vals = points.flatMap((p) => {
      if (seriesMode === 'clients') return [p.total_equity, p.total_balance];
      if (seriesMode === 'master') return [p.master_equity];
      return [p.total_equity, p.master_equity];
    });
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const span = Math.max(50, rawMax - rawMin);
    const minV = rawMin - span * 0.12;
    const maxV = rawMax + span * 0.12;

    const getX = (i: number) =>
      points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
    const getY = (v: number) => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;

    const eqCoords = points.map((p, i) => ({
      x: getX(i),
      yClient: getY(p.total_equity),
      yMaster: getY(p.master_equity),
      y: getY(seriesMode === 'master' ? p.master_equity : p.total_equity),
      yBal: getY(p.total_balance),
      snapshot: p,
    }));

    const buildPath = (pts: Array<{ x: number; v: number }>) =>
      pts.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.v.toFixed(1)}`).join(' ');

    const eqPath = buildPath(eqCoords.map((c) => ({ x: c.x, v: c.y })));
    const balPath = buildPath(eqCoords.map((c) => ({ x: c.x, v: c.yBal })));
    const mPath = buildPath(eqCoords.map((c) => ({ x: c.x, v: c.yMaster })));
    const arPath =
      eqCoords.length > 0
        ? `${eqPath} L ${eqCoords[eqCoords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${eqCoords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : '';

    const firstVal =
      seriesMode === 'master' ? points[0].master_equity : points[0].total_equity;
    const lastVal =
      seriesMode === 'master'
        ? points[points.length - 1].master_equity
        : points[points.length - 1].total_equity;
    const delta = lastVal - firstVal;
    const deltaPct = firstVal > 0 ? (delta / firstVal) * 100 : 0;

    return {
      minVal: minV,
      maxVal: maxV,
      equityPath: eqPath,
      balancePath: balPath,
      masterPath: mPath,
      areaPath: arPath,
      coords: eqCoords,
      periodDelta: delta,
      periodDeltaPct: deltaPct,
    };
  }, [points, seriesMode, plotW, plotH]);

  const clientAccounts = accounts.filter((a) => a.role === 'client');
  const closedTrades = trades.filter((t) => t.status === 'CLOSED');
  const wins = closedTrades.filter((t) => t.profit + t.commission > 0).length;
  const losses = closedTrades.length - wins;
  const winRate = closedTrades.length > 0 ? (wins / closedTrades.length) * 100 : 0;
  const totalRealized = closedTrades.reduce((acc, t) => acc + t.profit + t.commission, 0);
  const totalFloating = trades
    .filter((t) => t.status === 'OPEN')
    .reduce((acc, t) => acc + t.profit, 0);

  const activePoint =
    hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : coords[coords.length - 1];
  const tooltipLeftPct = activePoint ? (activePoint.x / width) * 100 : 50;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
      {/* Main Interactive Equity Curve */}
      <div className="xl:col-span-2 surface-panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Courbe de Performance &amp; Equity
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              <span>Suivi temps réel WebSocket</span>
              {coords.length >= 2 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`font-mono font-semibold ${
                      periodDelta >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    Δ {formatSignedMoney(periodDelta)} ({periodDeltaPct >= 0 ? '+' : ''}
                    {periodDeltaPct.toFixed(2)}%)
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Timeframe Selector */}
            <div className="flex items-center gap-0.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              {(['all', '24h', '6h', '1h'] as const).map((tf) => {
                const active = timeframe === tf;
                return (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => {
                      setTimeframe(tf);
                      setHoverIdx(null);
                    }}
                    className={`relative px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'text-slate-900 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="chart-tf-pill"
                        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-0 rounded-md bg-white dark:bg-[#1E293B] shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{tf === 'all' ? 'Tout' : tf}</span>
                  </button>
                );
              })}
            </div>

            {/* Series Mode Switcher */}
            <div className="flex items-center gap-0.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              {(
                [
                  { id: 'clients', label: 'Clients' },
                  { id: 'master', label: 'Maître' },
                  { id: 'compare', label: 'Comparatif' },
                ] as const
              ).map((m) => {
                const active = seriesMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSeriesMode(m.id)}
                    className={`relative px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'text-slate-900 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="chart-series-pill"
                        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-0 rounded-md bg-white dark:bg-[#1E293B] shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Interactive Readout Legend Strip */}
        {activePoint && (
          <div className="flex flex-wrap items-center gap-5 mb-3 text-xs tabular-nums">
            {seriesMode !== 'master' && (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-0.5 bg-blue-500 rounded-full" aria-hidden="true" />
                <span className="text-slate-500 dark:text-slate-400">Equity clients :</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(activePoint.snapshot.total_equity)}
                </span>
              </div>
            )}
            {seriesMode === 'clients' && (
              <div className="flex items-center gap-2">
                <span
                  className="w-2.5 h-0.5 bg-slate-400 border-t border-dashed border-slate-400"
                  aria-hidden="true"
                />
                <span className="text-slate-500 dark:text-slate-400">Solde :</span>
                <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                  {formatMoney(activePoint.snapshot.total_balance)}
                </span>
              </div>
            )}
            {(seriesMode === 'master' || seriesMode === 'compare') && (
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-0.5 rounded-full ${
                    seriesMode === 'compare' ? 'bg-emerald-500' : 'bg-blue-500'
                  }`}
                  aria-hidden="true"
                />
                <span className="text-slate-500 dark:text-slate-400">Equity maître :</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(activePoint.snapshot.master_equity)}
                </span>
              </div>
            )}
            <div className="text-slate-500 dark:text-slate-400 font-mono ml-auto">
              {formatTime(activePoint.snapshot.timestamp)}
            </div>
          </div>
        )}

        {coords.length === 0 ? (
          <div className="h-[248px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
            Aucune donnée d’equity enregistrée pour le moment.
          </div>
        ) : (
          <div className="relative w-full overflow-hidden">
            {/* Floating Interactive Tooltip */}
            {hoverIdx !== null && activePoint && (
              <div
                style={{
                  left: `${Math.min(Math.max(tooltipLeftPct, 14), 86)}%`,
                }}
                className="pointer-events-none absolute top-2 -translate-x-1/2 z-10 px-3 py-2 rounded-lg bg-slate-900/95 dark:bg-[#0B0F17]/95 text-slate-50 border border-slate-700/80 shadow-lg text-[11px] font-mono tabular-nums whitespace-nowrap"
              >
                <div className="text-slate-400 mb-0.5">
                  {formatTime(activePoint.snapshot.timestamp)}
                </div>
                {seriesMode !== 'master' && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-blue-300">Clients</span>
                    <span className="font-semibold">
                      {formatMoney(activePoint.snapshot.total_equity)}
                    </span>
                  </div>
                )}
                {seriesMode === 'clients' && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-300">Solde</span>
                    <span>{formatMoney(activePoint.snapshot.total_balance)}</span>
                  </div>
                )}
                {(seriesMode === 'master' || seriesMode === 'compare') && (
                  <div className="flex items-center justify-between gap-4">
                    <span className={seriesMode === 'compare' ? 'text-emerald-300' : 'text-blue-300'}>
                      Maître
                    </span>
                    <span className="font-semibold">
                      {formatMoney(activePoint.snapshot.master_equity)}
                    </span>
                  </div>
                )}
              </div>
            )}

            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full h-[248px] select-none cursor-crosshair"
              onMouseLeave={() => setHoverIdx(null)}
            >
              <defs>
                <linearGradient id="equityGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563EB" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#2563EB" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const y = padT + t * plotH;
                const val = maxVal - t * (maxVal - minVal);
                return (
                  <g key={t}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={width - padR}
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
                      {Math.round(val).toLocaleString('fr-FR')}
                    </text>
                  </g>
                );
              })}

              <path d={areaPath} fill="url(#equityGrad)" />

              {seriesMode === 'clients' && (
                <path
                  d={balancePath}
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
              )}

              {seriesMode === 'compare' && (
                <path
                  d={masterPath}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              <path
                d={equityPath}
                fill="none"
                stroke="#3B82F6"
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
                    className="stroke-slate-300 dark:stroke-slate-600"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  {hoverIdx !== null && (
                    <circle
                      cx={activePoint.x}
                      cy={activePoint.y}
                      r="9"
                      fill="#3B82F6"
                      fillOpacity="0.16"
                    />
                  )}
                  <circle
                    cx={activePoint.x}
                    cy={activePoint.y}
                    r="4"
                    className="fill-blue-600 stroke-white dark:stroke-[#111827]"
                    strokeWidth="2"
                  />
                  {seriesMode === 'compare' && (
                    <circle
                      cx={activePoint.x}
                      cy={activePoint.yMaster}
                      r="3.5"
                      className="fill-emerald-500 stroke-white dark:stroke-[#111827]"
                      strokeWidth="2"
                    />
                  )}
                </g>
              )}

              {coords.map((c, idx) => {
                const sliceW = plotW / Math.max(1, coords.length);
                return (
                  <rect
                    key={c.snapshot.id}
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

      {/* Per-account Performance & Win Rate Breakdown */}
      <div className="surface-panel p-5 flex flex-col justify-between">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Performance par Compte Client
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Cliquez sur un compte pour ouvrir sa fiche détaillée
          </p>

          <div className="mt-4 space-y-2">
            {clientAccounts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                Ajoutez un compte client MT5 pour afficher sa performance relative.
              </p>
            ) : (
              clientAccounts.map((acc) => {
                const diff = acc.equity - acc.balance;
                const pct = acc.balance > 0 ? (diff / acc.balance) * 100 : 0;
                const barWidth = Math.min(100, Math.max(5, Math.abs(pct) * 14));
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => onSelectAccount?.(acc)}
                    className={`w-full text-left p-2 -mx-2 rounded-lg space-y-1.5 interactive-row ${
                      onSelectAccount ? 'hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {acc.label}
                      </span>
                      <span
                        className={`font-mono font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                          diff >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatSignedMoney(diff)} ({pct >= 0 ? '+' : ''}
                        {pct.toFixed(2)}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          diff >= 0 ? 'bg-emerald-500' : 'bg-red-500'
                        }`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          {closedTrades.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span>{wins} gain(s)</span>
                <span>{losses} perte(s)</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-red-500/30 overflow-hidden flex">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${winRate}%` }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Win Rate</div>
              <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                {winRate.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">PnL Réalisé</div>
              <div
                className={`font-mono text-sm font-semibold tabular-nums mt-0.5 ${
                  totalRealized >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatSignedMoney(totalRealized)}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Flottant</div>
              <div
                className={`font-mono text-sm font-semibold tabular-nums mt-0.5 ${
                  totalFloating >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatSignedMoney(totalFloating)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
