import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Lock,
  Play,
  Plus,
  Power,
  Radio,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  Unlock,
  XCircle,
} from 'lucide-react';
import { api, formatDateTime, formatMoney } from '../lib/api';
import { TablePaginationBar } from './TablePaginationBar';
import {
  buildMasterZonePlannedOrders,
  buildTpLegs,
  calculateClientLot,
  getSymbolSpec,
  isBuyDirection,
  SYMBOL_SPECS,
  type OrderType,
  type TpMode,
} from '../shared/lotCalculator';
import {
  LOT_MODE_LABELS,
  TP_MODE_LABELS,
  type AuthUser,
  type MarketPrice,
  type Mt5Account,
  type SignalItem,
} from '../types';

interface MasterConsoleViewProps {
  user: AuthUser;
  accounts: Mt5Account[];
  signals: SignalItem[];
  marketPrices: Record<string, MarketPrice>;
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const ORDER_TYPES: { value: OrderType; label: string }[] = [
  { value: 'BUY', label: 'BUY (Exécution marché)' },
  { value: 'SELL', label: 'SELL (Exécution marché)' },
  { value: 'BUY_LIMIT', label: 'BUY LIMIT' },
  { value: 'SELL_LIMIT', label: 'SELL LIMIT' },
  { value: 'BUY_STOP', label: 'BUY STOP' },
  { value: 'SELL_STOP', label: 'SELL STOP' },
];

function isBridgeTokenExpiredClient(acc: Mt5Account): boolean {
  if (!acc.bridge_token_expires_at || acc.bridge_token_validity_mode === 'unlimited') return false;
  const normalized = acc.bridge_token_expires_at.includes('T')
    ? acc.bridge_token_expires_at.endsWith('Z') || acc.bridge_token_expires_at.includes('+')
      ? acc.bridge_token_expires_at
      : `${acc.bridge_token_expires_at}Z`
    : `${acc.bridge_token_expires_at.replace(' ', 'T')}Z`;
  const ms = Date.parse(normalized);
  return !Number.isNaN(ms) && ms <= Date.now();
}

export const MasterConsoleView: React.FC<MasterConsoleViewProps> = ({
  user,
  accounts,
  signals,
  marketPrices,
  onRefresh,
  onNotify,
}) => {
  const canTrade = user.role === 'super_admin' || user.role === 'master_trader';
  const masterAccount = accounts.find((a) => a.role === 'master') || null;
  const clientAccounts = useMemo(() => accounts.filter((a) => a.role === 'client'), [accounts]);

  const totalClientAum = useMemo(
    () => clientAccounts.reduce((s, a) => s + (a.balance_synced ? a.equity : 0), 0),
    [clientAccounts]
  );

  // Composer State
  const [symbol, setSymbol] = useState('XAUUSD');
  const [orderType, setOrderType] = useState<OrderType>('BUY');
  const [entryMode, setEntryMode] = useState<'single' | 'zone'>('single');
  const [lot, setLot] = useState('1.00');
  const [entryPrice, setEntryPrice] = useState('');
  const [entryMin, setEntryMin] = useState('');
  const [entryMax, setEntryMax] = useState('');
  const [sl, setSl] = useState('');
  const [tpInputs, setTpInputs] = useState<string[]>(['', '', '']);
  const [tpMode, setTpMode] = useState<TpMode>('split_lot');
  const [comment, setComment] = useState('MAM Auto');
  const [signalsLimit, setSignalsLimit] = useState<10 | 20 | 50>(10);
  const [signalsPage, setSignalsPage] = useState<number>(1);

  const [submitting, setSubmitting] = useState(false);
  const [retryingSignalId, setRetryingSignalId] = useState<number | null>(null);
  const [updatingSelection, setUpdatingSelection] = useState(false);

  // Edit Signal Modal State
  const [editingSignal, setEditingSignal] = useState<SignalItem | null>(null);
  const [editEntry, setEditEntry] = useState('');
  const [editSl, setEditSl] = useState('');
  const [editTpTargets, setEditTpTargets] = useState<string[]>(['', '', '']);
  const [editComment, setEditComment] = useState('');

  const selectedClientIds = useMemo(
    () => clientAccounts.filter((c) => c.direct_copy_selected).map((c) => c.id),
    [clientAccounts]
  );

  const liveTick = marketPrices[symbol.toUpperCase()];
  const liveQuote = liveTick
    ? isBuyDirection(orderType)
      ? liveTick.ask
      : liveTick.bid
    : getSymbolSpec(symbol).defaultPrice;

  const resolvedEntry = entryPrice.trim() ? Number(entryPrice) : liveQuote;
  const resolvedSl = sl.trim() && Number(sl) > 0 ? Number(sl) : null;
  const resolvedTpTargets = useMemo(
    () =>
      tpInputs
        .map((v) => (v.trim() ? Number(v) : NaN))
        .filter((v) => Number.isFinite(v) && v > 0),
    [tpInputs]
  );
  const resolvedTp1 = resolvedTpTargets[0] ?? null;
  const resolvedTp2 = resolvedTpTargets[1] ?? null;
  const resolvedTp3 = resolvedTpTargets[2] ?? null;
  const resolvedLot = Math.max(0.01, Number(lot) || 0.01);
  const enteredTpCount = resolvedTpTargets.length;

  const zonePlan = useMemo(() => {
    if (entryMode !== 'zone') return null;
    const minVal = Number(entryMin);
    const maxVal = Number(entryMax);
    if (!entryMin.trim() || !entryMax.trim() || !Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
      return { orders: [], error: null };
    }
    return buildMasterZonePlannedOrders({
      symbol,
      action: isBuyDirection(orderType) ? 'BUY' : 'SELL',
      entryMin: minVal,
      entryMax: maxVal,
      marketRef: liveQuote,
      masterLot: resolvedLot,
      tpMode,
      tpTargets: resolvedTpTargets,
      sl: resolvedSl,
    });
  }, [entryMode, entryMin, entryMax, symbol, orderType, liveQuote, resolvedLot, tpMode, resolvedTpTargets, resolvedSl]);

  const masterLegsPreview = useMemo(
    () =>
      buildTpLegs({
        totalLot: resolvedLot,
        tpMode,
        tp1: resolvedTp1,
        tp2: resolvedTp2,
        tp3: resolvedTp3,
        tpTargets: resolvedTpTargets,
      }),
    [resolvedLot, tpMode, resolvedTp1, resolvedTp2, resolvedTp3, resolvedTpTargets]
  );

  const clientLotPreviews = useMemo(() => {
    const map = new Map<
      number,
      { lot: number; summary: string; clamped: boolean; zoneLots?: number[] }
    >();
    const refEntryForFormula =
      entryMode === 'zone' && zonePlan && zonePlan.orders.length > 0
        ? zonePlan.orders[0].entryPrice
        : resolvedEntry || liveQuote;

    for (const c of clientAccounts) {
      const res = calculateClientLot({
        masterLot: resolvedLot,
        masterBalance: masterAccount?.balance || 10000,
        masterEquity: masterAccount?.equity || 10000,
        clientBalance: c.balance,
        clientEquity: c.equity,
        lotMode: c.lot_mode,
        lotValue: c.lot_value,
        maxLot: c.max_lot,
        riskBasis: c.risk_basis,
        investorRiskLevel: c.investor_risk_level,
        symbol,
        entryPrice: refEntryForFormula,
        slPrice: resolvedSl,
      });

      let zoneLots: number[] | undefined;
      if (entryMode === 'zone' && zonePlan && zonePlan.orders.length > 0) {
        zoneLots = zonePlan.orders.map((zo) => {
          const zCalc = calculateClientLot({
            masterLot: zo.lot,
            masterBalance: masterAccount?.balance || 10000,
            masterEquity: masterAccount?.equity || 10000,
            clientBalance: c.balance,
            clientEquity: c.equity,
            lotMode: c.lot_mode,
            lotValue: c.lot_value,
            maxLot: c.max_lot,
            riskBasis: c.risk_basis,
            investorRiskLevel: c.investor_risk_level,
            symbol,
            entryPrice: zo.entryPrice,
            slPrice: zo.sl,
          });
          return zCalc.lot;
        });
      }

      map.set(c.id, { lot: res.lot, summary: res.formulaSummary, clamped: res.clamped, zoneLots });
    }
    return map;
  }, [clientAccounts, masterAccount, resolvedLot, symbol, resolvedEntry, liveQuote, resolvedSl, entryMode, zonePlan]);

  useEffect(() => {
    setSignalsPage(1);
  }, [signalsLimit]);

  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(signals.length / signalsLimit));
    if (signalsPage > totalPages) setSignalsPage(totalPages);
  }, [signals.length, signalsLimit, signalsPage]);

  const displayedSignals = useMemo(() => {
    const start = (signalsPage - 1) * signalsLimit;
    return signals.slice(start, start + signalsLimit);
  }, [signals, signalsPage, signalsLimit]);

  const fillMarketPrices = () => {
    const spec = getSymbolSpec(symbol);
    const p = liveQuote;
    const step = spec.pipSize * 25;
    const buy = isBuyDirection(orderType);

    if (entryMode === 'zone') {
      const z1 = buy ? p - step * 0.8 : p + step * 0.2;
      const z2 = buy ? p - step * 0.2 : p + step * 0.8;
      setEntryMin(Math.min(z1, z2).toFixed(spec.digits));
      setEntryMax(Math.max(z1, z2).toFixed(spec.digits));
      const anchor = buy ? Math.min(z1, z2) : Math.max(z1, z2);
      setSl((buy ? anchor - step * 1.4 : anchor + step * 1.4).toFixed(spec.digits));
    } else {
      setEntryPrice(p.toFixed(spec.digits));
      setSl((buy ? p - step * 1.6 : p + step * 1.6).toFixed(spec.digits));
    }

    const baseMultipliers = [1.5, 3.0, 5.0];
    setTpInputs((prev) =>
      prev.map((_, idx) => {
        const mult = idx < baseMultipliers.length ? baseMultipliers[idx] : 5.0 + (idx - 2) * 2.0;
        return (buy ? p + step * mult : p - step * mult).toFixed(spec.digits);
      })
    );
  };

  const selectAllValidClients = async () => {
    if (!canTrade) return;
    setUpdatingSelection(true);
    try {
      const eligibleIds = clientAccounts
        .filter(
          (c) =>
            c.copy_enabled &&
            c.mt5_open &&
            c.balance_synced &&
            !c.daily_limit_locked &&
            !c.daily_drawdown_locked &&
            !isBridgeTokenExpiredClient(c)
        )
        .map((c) => c.id);
      await api.request('/api/accounts/select-direct-copy', {
        method: 'POST',
        body: JSON.stringify({ account_ids: eligibleIds }),
      });
      onNotify(`${eligibleIds.length} sous-compte(s) éligible(s) sélectionné(s) pour la réplication directe.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur sélection sous-comptes.', 'error');
    } finally {
      setUpdatingSelection(false);
    }
  };

  const toggleClientSelect = async (acc: Mt5Account) => {
    if (!canTrade) return;
    try {
      await api.request(`/api/accounts/${acc.id}/toggle-direct-copy`, {
        method: 'POST',
        body: JSON.stringify({ selected: !acc.direct_copy_selected }),
      });
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur sélection sous-compte.', 'error');
    }
  };

  const handleToggleCopy = async (accountId: number) => {
    try {
      await api.request(`/api/accounts/${accountId}/toggle-copy`, { method: 'POST' });
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur', 'error');
    }
  };

  const handleExecuteMamOrder = async () => {
    if (entryMode === 'zone') {
      if (!entryMin.trim() || !entryMax.trim()) {
        onNotify('Veuillez saisir Entrée Min et Entrée Max pour le mode Zone d’entrée.', 'error');
        return;
      }
      if (zonePlan?.error) {
        onNotify(zonePlan.error, 'error');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await api.request<{
        signalId: number;
        signalIds?: number[];
        dispatchResult?: {
          executedCount: number;
          skippedClosedCount: number;
          skippedUnsyncedCount: number;
        };
      }>('/api/signals', {
        method: 'POST',
        body: JSON.stringify({
          master_account_id: masterAccount?.id,
          symbol,
          order_type: orderType,
          lot: resolvedLot,
          entry_mode: entryMode,
          entry_price: entryMode === 'single' ? resolvedEntry : undefined,
          entry_min: entryMode === 'zone' ? Number(entryMin) : undefined,
          entry_max: entryMode === 'zone' ? Number(entryMax) : undefined,
          sl: resolvedSl,
          tp1: resolvedTp1,
          tp2: resolvedTp2,
          tp3: resolvedTp3,
          tp_targets: resolvedTpTargets,
          tp_mode: tpMode,
          comment,
          target_account_ids: selectedClientIds,
        }),
      });
      if (res.dispatchResult) {
        if (entryMode === 'zone' && res.signalIds && res.signalIds.length > 0) {
          onNotify(
            `${res.signalIds.length} ordre(s) de Zone (#${res.signalIds.join(', #')}) envoyé(s) et répliqué(s) sur ${res.dispatchResult.executedCount} compte(s) client(s).`,
            'success'
          );
        } else {
          onNotify(
            `Ordre MAM #${res.signalId} (${masterLegsPreview.length} position(s) Maître) envoyé et répliqué sur ${res.dispatchResult.executedCount} compte(s) client(s).`,
            'success'
          );
        }
      }
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur lors de la réplication MAM.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelSignal = async (sigId: number) => {
    try {
      const res = await api.request<{ ok: boolean; status?: string }>(`/api/signals/${sigId}/cancel`, {
        method: 'POST',
      });
      if (res.status === 'CLOSING') {
        onNotify(
          `Ordre MAM #${sigId} : demande de clôture/annulation envoyée aux terminaux MT5 (attente confirmation EA).`,
          'success'
        );
      } else {
        onNotify(`Ordre MAM #${sigId} clôturé/annulé sur tous les sous-comptes.`, 'success');
      }
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur annulation.', 'error');
    }
  };

  const handleRetrySignal = async (sigId: number) => {
    setRetryingSignalId(sigId);
    try {
      const res = await api.request<{ retriedCount: number; skippedCount: number }>(
        `/api/signals/${sigId}/retry`,
        { method: 'POST' }
      );
      if (res.retriedCount > 0) {
        onNotify(
          `Ordre #${sigId} relancé sur ${res.retriedCount} exécution(s)${res.skippedCount > 0 ? ` (${res.skippedCount} ignorée(s))` : ''}.`,
          'success'
        );
      } else {
        onNotify(
          `Aucune exécution éligible à relancer pour #${sigId} (vérifiez que MT5 est ouvert et le jeton valide).`,
          'error'
        );
      }
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur lors de la relance.', 'error');
    } finally {
      setRetryingSignalId(null);
    }
  };

  const handleApprovePendingSignal = async (sigId: number) => {
    setRetryingSignalId(sigId);
    try {
      const res = await api.request<{ ok: boolean; dispatchResult?: { executedCount: number } }>(
        `/api/signals/${sigId}/approve`,
        { method: 'POST' }
      );
      onNotify(
        `Ordre Telegram #${sigId} validé et répliqué sur ${res.dispatchResult?.executedCount ?? 0} sous-compte(s).`,
        'success'
      );
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur validation ordre Telegram.', 'error');
    } finally {
      setRetryingSignalId(null);
    }
  };

  const handleRejectPendingSignal = async (sigId: number) => {
    setRetryingSignalId(sigId);
    try {
      await api.request(`/api/signals/${sigId}/reject`, { method: 'POST' });
      onNotify(`Ordre Telegram #${sigId} rejeté.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur rejet ordre Telegram.', 'error');
    } finally {
      setRetryingSignalId(null);
    }
  };

  const openEditModal = (sig: SignalItem) => {
    setEditingSignal(sig);
    setEditEntry(String(sig.entry_price));
    setEditSl(sig.sl !== null ? String(sig.sl) : '');
    const existingTps =
      sig.tp_targets && sig.tp_targets.length > 0
        ? sig.tp_targets.map(String)
        : [sig.tp1, sig.tp2, sig.tp3]
            .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0)
            .map(String);
    while (existingTps.length < 3) existingTps.push('');
    setEditTpTargets(existingTps);
    setEditComment(sig.comment || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSignal) return;
    setSubmitting(true);
    const parsedEditTps = editTpTargets
      .map((v) => (v.trim() ? Number(v) : NaN))
      .filter((v) => Number.isFinite(v) && v > 0);
    try {
      await api.request(`/api/signals/${editingSignal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          entry_price: Number(editEntry),
          sl: editSl.trim() ? Number(editSl) : null,
          tp1: parsedEditTps[0] ?? null,
          tp2: parsedEditTps[1] ?? null,
          tp3: parsedEditTps[2] ?? null,
          tp_targets: parsedEditTps,
          comment: editComment,
        }),
      });
      onNotify(`Ordre MAM #${editingSignal.id} mis à jour et propagé automatiquement.`, 'success');
      setEditingSignal(null);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur de mise à jour.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: MAM Master Order Terminal */}
        <div className="xl:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Terminal Maître MAM (Réplication Automatique)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {masterAccount
                  ? masterAccount.balance_synced
                    ? `${masterAccount.label} (${masterAccount.login}) · Capital ${formatMoney(masterAccount.equity)}`
                    : `${masterAccount.label} — En attente du heartbeat EA MQL5`
                  : 'Aucun compte Maître configuré'}
              </p>
              {masterAccount &&
                (masterAccount.master_be_enabled || masterAccount.master_trailing_enabled) && (
                  <p className="text-[11px] font-mono text-blue-600 dark:text-blue-400 mt-1 flex items-center gap-1.5 tabular-nums">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Protection active :{' '}
                      {masterAccount.master_be_enabled
                        ? `BE ≥ ${masterAccount.master_be_trigger_value}${masterAccount.master_be_trigger_mode === 'percent' ? '%' : 'p'} (+${masterAccount.master_be_offset_pips}p)`
                        : ''}
                      {masterAccount.master_be_enabled && masterAccount.master_trailing_enabled ? ' · ' : ''}
                      {masterAccount.master_trailing_enabled
                        ? `Trailing min ${masterAccount.master_trailing_activation_value}${masterAccount.master_trailing_activation_mode === 'percent' ? '%' : 'p'} (${masterAccount.master_trailing_value}${masterAccount.master_trailing_mode === 'percent' ? '%' : 'p'})`
                        : ''}
                    </span>
                  </p>
                )}
            </div>
            <button
              type="button"
              onClick={fillMarketPrices}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Remplir prix marché
            </button>
          </div>

          {masterAccount?.daily_drawdown_locked && (
            <div className="mb-3.5 p-3 rounded-lg border border-red-300 dark:border-red-800/70 bg-red-50 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-red-800 dark:text-red-200 font-medium">
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  Drawdown journalier maximal atteint sur {masterAccount.label} (
                  <span className="font-mono tabular-nums">
                    -{Number(masterAccount.daily_drawdown_current_pct ?? 0).toFixed(2)}% / -
                    {Number(masterAccount.effective_daily_drawdown_percent ?? 0).toFixed(2)}%
                  </span>
                  ) — nouveaux ordres bloqués jusqu’à minuit UTC.
                </span>
              </div>
              {canTrade && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await api.request(`/api/accounts/${masterAccount.id}/unlock-daily-drawdown`, {
                        method: 'POST',
                      });
                      onNotify(`Drawdown débloqué pour « ${masterAccount.label} » aujourd’hui.`, 'success');
                      onRefresh();
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'Erreur déblocage drawdown.', 'error');
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-red-400 dark:border-red-700 bg-white dark:bg-[#111827] text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/40 font-medium whitespace-nowrap"
                >
                  <Unlock className="w-3 h-3" />
                  Débloquer aujourd’hui
                </button>
              )}
            </div>
          )}

          {masterAccount?.daily_limit_locked && (
            <div className="mb-3.5 p-3 rounded-lg border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200 font-medium">
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  Profit max journalier atteint sur {masterAccount.label} (
                  <span className="font-mono tabular-nums">
                    +{formatMoney(masterAccount.daily_pnl_today ?? 0, masterAccount.currency)}
                  </span>
                  ) — nouveaux ordres bloqués jusqu’à minuit UTC.
                </span>
              </div>
              {canTrade && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await api.request(`/api/accounts/${masterAccount.id}/unlock-daily-limit`, {
                        method: 'POST',
                      });
                      onNotify(`Compte « ${masterAccount.label} » débloqué pour aujourd’hui.`, 'success');
                      onRefresh();
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'Erreur déblocage.', 'error');
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-amber-400 dark:border-amber-700 bg-white dark:bg-[#111827] text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 font-medium whitespace-nowrap"
                >
                  <Unlock className="w-3 h-3" />
                  Débloquer aujourd’hui
                </button>
              )}
            </div>
          )}

          <div className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Symbole MT5
                </label>
                <select
                  value={SYMBOL_SPECS[symbol] ? symbol : 'EURUSD'}
                  onChange={(e) => setSymbol(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  {Object.keys(SYMBOL_SPECS).map((sym) => (
                    <option key={sym} value={sym}>
                      {sym}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Type d’ordre
                </label>
                <select
                  value={orderType}
                  onChange={(e) => setOrderType(e.target.value as OrderType)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  {ORDER_TYPES.map((ot) => (
                    <option key={ot.value} value={ot.value}>
                      {ot.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Entry Mode Toggle: Single vs Entry Zone */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Mode d’entrée
                </span>
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {liveTick?.source === 'mt5'
                    ? 'MT5 Direct'
                    : liveTick?.source === 'online'
                      ? 'Live'
                      : 'Réf.'}{' '}
                  ·{' '}
                  {liveTick
                    ? `${liveTick.bid.toFixed(getSymbolSpec(symbol).digits)} / ${liveTick.ask.toFixed(getSymbolSpec(symbol).digits)}`
                    : liveQuote.toFixed(getSymbolSpec(symbol).digits)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEntryMode('single')}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    entryMode === 'single'
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Entrée unique
                </button>
                <button
                  type="button"
                  onClick={() => setEntryMode('zone')}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    entryMode === 'zone'
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Zone d’entrée (Min / Max)
                </button>
              </div>
            </div>

            {entryMode === 'single' ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Lot Maître de référence
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={lot}
                    onChange={(e) => setLot(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Prix d’entrée
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={entryPrice}
                    onChange={(e) => setEntryPrice(e.target.value)}
                    placeholder={liveQuote.toFixed(getSymbolSpec(symbol).digits)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Lot Maître
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={lot}
                      onChange={(e) => setLot(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Entrée Min
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={entryMin}
                      onChange={(e) => setEntryMin(e.target.value)}
                      placeholder={liveQuote.toFixed(getSymbolSpec(symbol).digits)}
                      className="w-full px-2.5 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Entrée Max
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={entryMax}
                      onChange={(e) => setEntryMax(e.target.value)}
                      placeholder={liveQuote.toFixed(getSymbolSpec(symbol).digits)}
                      className="w-full px-2.5 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    />
                  </div>
                </div>

                {zonePlan && (zonePlan.error || zonePlan.orders.length > 0) && (
                  <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <span className="font-medium">
                        Aperçu Zone (même logique Telegram · {isBuyDirection(orderType) ? 'BUY' : 'SELL'})
                      </span>
                      <span className="font-mono text-slate-400 tabular-nums">
                        {zonePlan.orders.length} ordre(s)
                      </span>
                    </div>
                    {zonePlan.error ? (
                      <div className="text-red-600 dark:text-red-400 font-medium">{zonePlan.error}</div>
                    ) : (
                      <div className="space-y-1 font-mono tabular-nums">
                        {zonePlan.orders.map((zo) => {
                          const d = getSymbolSpec(symbol).digits;
                          return (
                            <div
                              key={zo.zoneRole}
                              className="flex items-center justify-between text-slate-700 dark:text-slate-300"
                            >
                              <span>
                                {zo.zoneLabel} · {zo.orderType} @ {zo.entryPrice.toFixed(d)}
                              </span>
                              <span>
                                {zo.lot.toFixed(2)} lot
                                {zo.tpTargets.length > 0
                                  ? ` → ${zo.tpLabel} (${zo.tpTargets.map((v) => v.toFixed(d)).join('·')})`
                                  : ''}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Dynamic Stop Loss & Multi-TP (TP1..TPN, 3 by default) */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                <div>
                  <label className="block text-xs font-medium text-red-600 dark:text-red-400 mb-1">
                    Stop Loss
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={sl}
                    onChange={(e) => setSl(e.target.value)}
                    placeholder="Optionnel"
                    className="w-full px-2.5 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>
                <div className="sm:col-span-2 flex items-center justify-between gap-2 pb-1">
                  <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    Take Profits (TP1 – TP{tpInputs.length})
                  </span>
                  {tpInputs.length < 10 && (
                    <button
                      type="button"
                      onClick={() => setTpInputs((prev) => [...prev, ''])}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Plus className="w-3 h-3" />
                      Ajouter TP{tpInputs.length + 1}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {tpInputs.map((tpVal, idx) => (
                  <div key={idx} className="relative">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        TP {idx + 1}
                      </label>
                      {tpInputs.length > 1 && idx >= 3 && (
                        <button
                          type="button"
                          onClick={() =>
                            setTpInputs((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                          }
                          title={`Retirer TP${idx + 1}`}
                          className="text-slate-400 hover:text-red-500 p-0.5"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      step="any"
                      value={tpVal}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTpInputs((prev) =>
                          prev.map((item, itemIdx) => (itemIdx === idx ? val : item))
                        );
                      }}
                      placeholder="Optionnel"
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Multi-TP Strategy Selector */}
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Stratégie Multi-TP (Maître & Clients)
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {enteredTpCount} TP saisi(s)
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['split_lot', 'Diviser le lot'],
                    ['full_lot', 'Lot complet / TP'],
                    ['partial_close', 'Clôture partielle EA'],
                  ] as const
                ).map(([modeKey, modeLabel]) => (
                  <button
                    key={modeKey}
                    type="button"
                    onClick={() => setTpMode(modeKey)}
                    className={`px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                      tpMode === modeKey
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {modeLabel}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {entryMode === 'zone'
                  ? tpMode === 'full_lot'
                    ? `Zone : jusqu’à 3 ordres (${resolvedLot.toFixed(2)} lot chacun sur Maître), triés par proximité au marché avec TP1..TP${Math.max(1, enteredTpCount)}.`
                    : `Zone : le lot Maître (${resolvedLot.toFixed(2)}) est divisé sur les niveaux de zone (Min/Milieu/Max) et le plus proche reçoit TP1.`
                  : enteredTpCount <= 1
                    ? '1 position ouverte sur le Maître et chaque Client avec le TP saisi.'
                    : tpMode === 'split_lot'
                      ? `${masterLegsPreview.length} positions distinctes sur le Maître (${masterLegsPreview.map((l) => l.lot.toFixed(2)).join(' / ')} lot) et chaque Client · SL initial conservé.`
                      : tpMode === 'full_lot'
                        ? `${masterLegsPreview.length} positions distinctes (${resolvedLot.toFixed(2)} lot chacune sur Maître, total ${(resolvedLot * masterLegsPreview.length).toFixed(2)} lots) · SL initial conservé.`
                        : `1 position (${resolvedLot.toFixed(2)} lot Maître) avec TP broker final et clôture partielle EA automatique sur ${enteredTpCount} TP(s) · SL initial conservé.`}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Commentaire
              </label>
              <input
                type="text"
                maxLength={100}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <button
              type="button"
              disabled={
                !canTrade ||
                !masterAccount ||
                Boolean(masterAccount.daily_limit_locked) ||
                Boolean(masterAccount.daily_drawdown_locked) ||
                submitting ||
                (entryMode === 'zone' && (!zonePlan || zonePlan.orders.length === 0 || Boolean(zonePlan.error)))
              }
              onClick={handleExecuteMamOrder}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors"
            >
              <Send className="w-4 h-4" />
              {masterAccount?.daily_drawdown_locked
                ? 'Compte Maître bloqué (Drawdown max jour atteint)'
                : masterAccount?.daily_limit_locked
                  ? 'Compte Maître bloqué (Profit max jour atteint)'
                  : submitting
                    ? 'Envoi en cours...'
                    : entryMode === 'zone'
                      ? `Exécuter Zone (${zonePlan?.orders.length || 0} ordres) & Répliquer (${selectedClientIds.length})`
                      : `Exécuter sur Maître (${masterLegsPreview.length} pos.) & Répliquer (${selectedClientIds.length})`}
            </button>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Les ordres ouverts directement depuis votre terminal MT5 Maître (positions marché et ordres en attente Limit/Stop) sont répliqués automatiquement vers les{' '}
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                {selectedClientIds.length}
              </span>{' '}
              sous-compte(s) sélectionné(s) et actif(s).
            </p>
          </div>
        </div>

        {/* Right: Investor Sub-Accounts Proportional Matrix */}
        <div className="xl:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Sous-Comptes Investisseurs & Réplication Directe MT5
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                La sélection ci-dessous s’applique aux ordres manuels et aux ordres ouverts directement sur MT5 Maître
              </p>
            </div>
            <button
              type="button"
              disabled={!canTrade || updatingSelection}
              onClick={selectAllValidClients}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap"
            >
              {updatingSelection ? 'Mise à jour...' : 'Sélectionner éligibles'}
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3">Actif</th>
                  <th className="py-2.5 pr-3">Sous-Compte</th>
                  <th className="py-2.5 pr-3">Synchronisation EA</th>
                  <th className="py-2.5 pr-3 text-right">Part MAM</th>
                  <th className="py-2.5 pr-3">Risque / Formule</th>
                  <th className="py-2.5 text-right">Lot Répliqué</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {clientAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Aucun sous-compte investisseur configuré.
                    </td>
                  </tr>
                ) : (
                  clientAccounts.map((acc) => {
                    const checked = acc.direct_copy_selected;
                    const tokenExpired = isBridgeTokenExpiredClient(acc);
                    const preview = clientLotPreviews.get(acc.id);
                    const sharePct =
                      acc.balance_synced && totalClientAum > 0
                        ? (acc.equity / totalClientAum) * 100
                        : 0;

                    return (
                      <tr key={acc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 pr-3">
                          <input
                            type="checkbox"
                            disabled={!canTrade}
                            checked={checked}
                            onChange={() => toggleClientSelect(acc)}
                            className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                          />
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {acc.label}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {acc.login} ·{' '}
                            {acc.balance_synced ? formatMoney(acc.equity, acc.currency) : 'Attente EA'}
                          </div>
                          {acc.daily_profit_limit_enabled && (acc.daily_profit_limit_value ?? 0) > 0 && (
                            <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                              Jour {(acc.daily_pnl_today ?? 0) >= 0 ? '+' : ''}
                              {formatMoney(acc.daily_pnl_today ?? 0, acc.currency)}
                              {acc.daily_profit_target_amount !== null && acc.daily_profit_target_amount !== undefined
                                ? ` / +${formatMoney(acc.daily_profit_target_amount, acc.currency)}`
                                : ` / +${acc.daily_profit_limit_value}%`}
                            </div>
                          )}
                          {acc.daily_drawdown_source &&
                            acc.daily_drawdown_source !== 'none' &&
                            Number(acc.effective_daily_drawdown_percent ?? 0) > 0 && (
                              <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                                DD -{Number(acc.daily_drawdown_current_pct ?? 0).toFixed(2)}% / -
                                {Number(acc.effective_daily_drawdown_percent ?? 0).toFixed(2)}%
                                {acc.daily_drawdown_source === 'global_inherited'
                                  ? ' · Global'
                                  : acc.daily_drawdown_source === 'global_fallback'
                                    ? ' · Secours'
                                    : ' · Manuel'}
                              </div>
                            )}
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          {acc.daily_drawdown_locked ? (
                            <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400 font-medium">
                              <Lock className="w-3.5 h-3.5" />
                              Drawdown jour atteint
                            </span>
                          ) : acc.daily_limit_locked ? (
                            <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-medium">
                              <Lock className="w-3.5 h-3.5" />
                              Plafond jour atteint
                            </span>
                          ) : tokenExpired ? (
                            <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400 font-medium">
                              <XCircle className="w-3.5 h-3.5" />
                              Jeton expiré
                            </span>
                          ) : !acc.balance_synced ? (
                            <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-medium">
                              <Radio className="w-3.5 h-3.5" />
                              Attente EA
                            </span>
                          ) : acc.mt5_open ? (
                            <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              MT5 Ouvert
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400 font-medium">
                              <XCircle className="w-3.5 h-3.5" />
                              MT5 Fermé
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                          {sharePct.toFixed(1)}%
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="text-slate-700 dark:text-slate-300">
                              {LOT_MODE_LABELS[acc.lot_mode]}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleCopy(acc.id)}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border ${
                                acc.copy_enabled
                                  ? 'border-emerald-200 dark:border-emerald-900 text-emerald-600 dark:text-emerald-400'
                                  : 'border-slate-300 dark:border-slate-700 text-slate-400'
                              }`}
                            >
                              <Power className="w-2.5 h-2.5" />
                              {acc.copy_enabled ? 'ON' : 'OFF'}
                            </button>
                          </div>
                          <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                            {preview?.summary}
                          </div>
                        </td>
                        <td className="py-2.5 text-right font-mono font-semibold text-sm text-slate-900 dark:text-slate-100 tabular-nums">
                          {acc.balance_synced && preview ? (
                            entryMode === 'zone' && preview.zoneLots && preview.zoneLots.length > 0 ? (
                              <div>
                                <div>
                                  {preview.zoneLots.reduce((s, l) => s + l, 0).toFixed(2)}
                                </div>
                                <div className="text-[10px] font-normal text-slate-400">
                                  {preview.zoneLots.map((l) => l.toFixed(2)).join(' / ')}
                                </div>
                              </div>
                            ) : (
                              (() => {
                                const cLegs = buildTpLegs({
                                  totalLot: preview.lot,
                                  tpMode,
                                  tp1: resolvedTp1,
                                  tp2: resolvedTp2,
                                  tp3: resolvedTp3,
                                  tpTargets: resolvedTpTargets,
                                  maxLot: acc.max_lot,
                                });
                                if (enteredTpCount <= 1) {
                                  return preview.lot.toFixed(2);
                                }
                                if (tpMode === 'partial_close') {
                                  return (
                                    <div>
                                      <div>{preview.lot.toFixed(2)}</div>
                                      <div className="text-[10px] font-normal text-slate-400">
                                        Partiel {enteredTpCount} TPs
                                      </div>
                                    </div>
                                  );
                                }
                                const totalExp = cLegs.reduce((s, l) => s + l.lot, 0);
                                return (
                                  <div>
                                    <div>{totalExp.toFixed(2)}</div>
                                    <div className="text-[10px] font-normal text-slate-400">
                                      {cLegs.map((l) => l.lot.toFixed(2)).join(' / ')}
                                    </div>
                                  </div>
                                );
                              })()
                            )
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Signals Lifecycle Table */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Ordres Maîtres Répliqués (MT5 & Console)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Toute modification de SL/TP ou clôture se propage automatiquement à tous les sous-comptes associés · Affichage{' '}
              <span className="font-mono tabular-nums">
                {displayedSignals.length}/{signals.length}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            {([10, 20, 50] as const).map((lim) => (
              <button
                key={lim}
                type="button"
                onClick={() => setSignalsLimit(lim)}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap ${
                  signalsLimit === lim
                    ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {lim}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3">ID</th>
                <th className="py-2.5 pr-3">Symbole / Type</th>
                <th className="py-2.5 pr-3 text-right">Lot Maître</th>
                <th className="py-2.5 pr-3 text-right">Entrée</th>
                <th className="py-2.5 pr-3 text-right">SL</th>
                <th className="py-2.5 pr-3 text-right">TP1..TPN</th>
                <th className="py-2.5 pr-3">Statut</th>
                <th className="py-2.5 pr-3">Commentaire</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {displayedSignals.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    Aucun ordre maître enregistré.
                  </td>
                </tr>
              ) : (
                displayedSignals.map((sig) => {
                  const digits = getSymbolSpec(sig.symbol).digits;
                  const buy = isBuyDirection(sig.order_type);
                  const summary = sig.execution_summary;
                  const execState = summary?.execution_state;
                  const isPendingValidation =
                    sig.status === 'PENDING_VALIDATION' || execState === 'PENDING_VALIDATION';
                  const isAlive = sig.status === 'ACTIVE' || sig.status === 'UPDATED';
                  const isClosingState =
                    execState === 'CLOSING' ||
                    Boolean(summary && (summary.closing_count ?? 0) > 0 && summary.failed_count === 0);
                  const canRetry =
                    isAlive &&
                    Boolean(
                      summary &&
                        (summary.failed_count > 0 ||
                          summary.queued_count > 0 ||
                          ((summary.closing_count ?? 0) > 0 && Boolean(summary.last_error)))
                    );
                  const isPendingOnly =
                    execState === 'CONFIRMED_PENDING' ||
                    Boolean(summary && summary.open_count === 0 && summary.pending_count > 0);

                  let statusText =
                    sig.status === 'PENDING_VALIDATION'
                      ? 'En attente validation Telegram'
                      : sig.status === 'ACTIVE'
                        ? 'Actif'
                        : sig.status === 'UPDATED'
                          ? 'Mis à jour'
                          : sig.status === 'CLOSED'
                            ? 'Clôturé'
                            : 'Annulé';
                  let statusClass =
                    sig.status === 'PENDING_VALIDATION'
                      ? 'text-amber-600 dark:text-amber-400'
                      : sig.status === 'ACTIVE' || sig.status === 'UPDATED'
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-500 dark:text-slate-400';

                  if (summary && sig.status !== 'PENDING_VALIDATION') {
                    if (execState === 'PENDING_VALIDATION') {
                      statusText = 'En attente validation Telegram';
                      statusClass = 'text-amber-600 dark:text-amber-400';
                    } else if (execState === 'CONFIRMED_OPEN') {
                      statusText = `Exécuté · Ouvert (${summary.open_count}/${summary.total_targets})`;
                      statusClass = 'text-emerald-600 dark:text-emerald-400';
                    } else if (execState === 'CONFIRMED_PENDING') {
                      statusText = `Exécuté · En attente (${summary.pending_count}/${summary.total_targets})`;
                      statusClass = 'text-blue-600 dark:text-blue-400';
                    } else if (execState === 'CLOSING') {
                      statusText = `Clôture / annulation EA (${summary.closing_count ?? 0}/${summary.total_targets})`;
                      statusClass = 'text-amber-600 dark:text-amber-400';
                    } else if (execState === 'PARTIAL_EXECUTED') {
                      statusText = `Partiel (${summary.executed_count}/${summary.total_targets})`;
                      statusClass = 'text-amber-600 dark:text-amber-400';
                    } else if (execState === 'QUEUED') {
                      statusText = `En file EA (${summary.queued_count}/${summary.total_targets})`;
                      statusClass = 'text-amber-600 dark:text-amber-400';
                    } else if (execState === 'FAILED') {
                      statusText = `Échec exécution (${summary.failed_count}/${summary.total_targets})`;
                      statusClass = 'text-red-600 dark:text-red-400';
                    } else if (execState === 'CLOSED') {
                      statusText = 'Clôturé MT5';
                      statusClass = 'text-slate-500 dark:text-slate-400';
                    } else if (execState === 'CANCELLED') {
                      statusText = 'Annulé MT5';
                      statusClass = 'text-slate-500 dark:text-slate-400';
                    }
                  }

                  return (
                    <tr key={sig.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3 font-mono text-slate-500 tabular-nums">
                        <div>#{sig.id}</div>
                        {sig.master_ticket ? (
                          <div className="text-[10px] text-slate-400">MT5 {sig.master_ticket}</div>
                        ) : null}
                        {sig.telegram_message_id ? (
                          <div className="text-[10px] font-sans text-blue-600 dark:text-blue-400">
                            Telegram
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 mr-2">
                          {sig.symbol}
                        </span>
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            buy
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {sig.order_type}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        {sig.lot.toFixed(2)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        {sig.entry_price.toFixed(digits)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                        {sig.sl ? sig.sl.toFixed(digits) : '—'}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {(() => {
                          const tps =
                            sig.tp_targets && sig.tp_targets.length > 0
                              ? sig.tp_targets
                              : [sig.tp1, sig.tp2, sig.tp3].filter(
                                  (v): v is number => v !== null && Number.isFinite(v) && v > 0
                                );
                          return (
                            <>
                              <div>{tps.map((v) => v.toFixed(digits)).join(' / ') || '—'}</div>
                              {sig.tp_mode && tps.length > 1 && (
                                <div className="font-sans text-[10px] text-slate-400">
                                  {TP_MODE_LABELS[sig.tp_mode]}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <div className={`font-medium tabular-nums ${statusClass}`}>{statusText}</div>
                        {summary && (summary.queued_count > 0 || summary.failed_count > 0) && isAlive && (
                          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                            {summary.queued_count > 0 ? `${summary.queued_count} en file` : ''}
                            {summary.queued_count > 0 && summary.failed_count > 0 ? ' · ' : ''}
                            {summary.failed_count > 0 ? `${summary.failed_count} rejeté(s)` : ''}
                          </div>
                        )}
                        {summary?.last_error && (
                          <div
                            title={summary.last_error}
                            className="text-[10px] text-red-500 max-w-[200px] truncate"
                          >
                            {summary.last_error}
                          </div>
                        )}
                        <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                          {formatDateTime(sig.updated_at)}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300 max-w-[160px] truncate">
                        {sig.comment || '—'}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        {isPendingValidation && canTrade ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={retryingSignalId === sig.id}
                              onClick={() => handleApprovePendingSignal(sig.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                            >
                              <Play className="w-3 h-3" />
                              Valider & Exécuter
                            </button>
                            <button
                              type="button"
                              disabled={retryingSignalId === sig.id}
                              onClick={() => handleRejectPendingSignal(sig.id)}
                              className="px-2 py-1 text-[11px] font-medium rounded-md border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                            >
                              Rejeter
                            </button>
                          </div>
                        ) : isAlive && canTrade ? (
                          <div className="inline-flex items-center gap-1.5">
                            {canRetry && (
                              <button
                                type="button"
                                disabled={retryingSignalId === sig.id}
                                onClick={() => handleRetrySignal(sig.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-50"
                              >
                                <RotateCcw className="w-3 h-3" />
                                {retryingSignalId === sig.id ? 'Relance...' : 'Relancer'}
                              </button>
                            )}
                            {!isClosingState ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(sig)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  Modifier
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCancelSignal(sig.id)}
                                  className="px-2 py-1 text-[11px] font-medium rounded-md border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                                >
                                  {isPendingOnly ? 'Annuler' : 'Clôturer'}
                                </button>
                              </>
                            ) : (
                              <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium px-1.5">
                                Confirmation EA...
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[11px]">
                            {isAlive || isPendingValidation ? 'Lecture seule' : 'Archivé'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {signals.length > 0 && (
          <TablePaginationBar
            page={signalsPage}
            limit={signalsLimit}
            totalItems={signals.length}
            onPageChange={setSignalsPage}
            itemLabel="ordres"
          />
        )}
      </div>

      {/* Edit Signal Modal */}
      {editingSignal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div>
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Modifier l’Ordre MAM #{editingSignal.id} ({editingSignal.symbol})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Les niveaux de SL, TPs et commentaire seront mis à jour sur tous les sous-comptes répliqués.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Entrée
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={editEntry}
                  onChange={(e) => setEditEntry(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-red-600 dark:text-red-400 mb-1">
                  Stop Loss (SL)
                </label>
                <input
                  type="number"
                  step="any"
                  value={editSl}
                  onChange={(e) => setEditSl(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  Take Profits (TP1 – TP{editTpTargets.length})
                </span>
                {editTpTargets.length < 10 && (
                  <button
                    type="button"
                    onClick={() => setEditTpTargets((prev) => [...prev, ''])}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Plus className="w-3 h-3" />
                    Ajouter TP{editTpTargets.length + 1}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {editTpTargets.map((tpVal, idx) => (
                  <div key={idx}>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        TP {idx + 1}
                      </label>
                      {editTpTargets.length > 1 && idx >= 3 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditTpTargets((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                          }
                          className="text-slate-400 hover:text-red-500"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      step="any"
                      value={tpVal}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditTpTargets((prev) =>
                          prev.map((item, itemIdx) => (itemIdx === idx ? val : item))
                        );
                      }}
                      className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Commentaire
              </label>
              <input
                type="text"
                value={editComment}
                onChange={(e) => setEditComment(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingSignal(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
              >
                {submitting ? 'Mise à jour...' : 'Enregistrer et propager'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
