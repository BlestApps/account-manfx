import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Radio,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { formatDateTime, formatMoney, formatSignedMoney } from '../lib/api';
import { getSymbolSpec, isBuyDirection } from '../shared/lotCalculator';
import { LOT_MODE_LABELS, type Mt5Account, type TradeExecution } from '../types';

export type DrawerSelection =
  | { type: 'account'; account: Mt5Account }
  | { type: 'trade'; trade: TradeExecution }
  | null;

interface DetailDrawerProps {
  selection: DrawerSelection;
  totalClientEquity: number;
  canCloseTrade: boolean;
  onClose: () => void;
  onOpenAccounts: () => void;
  onOpenBridge: (accountId: number) => void;
  onCloseTrade: (tradeId: number) => void;
}

export const DetailDrawer: React.FC<DetailDrawerProps> = ({
  selection,
  totalClientEquity,
  canCloseTrade,
  onClose,
  onOpenAccounts,
  onOpenBridge,
  onCloseTrade,
}) => {
  useEffect(() => {
    if (!selection) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection, onClose]);

  return (
    <AnimatePresence>
      {selection && (
        <motion.div
          key="drawer-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex justify-end"
        >
          <motion.aside
            key="drawer-panel"
            role="dialog"
            aria-modal="true"
            aria-label={
              selection.type === 'account' ? 'Détails du compte MT5' : 'Détails du trade'
            }
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full bg-white dark:bg-[#111827] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
          >
            {selection.type === 'account' ? (
              <AccountDrawerContent
                account={selection.account}
                totalClientEquity={totalClientEquity}
                onClose={onClose}
                onOpenAccounts={onOpenAccounts}
                onOpenBridge={onOpenBridge}
              />
            ) : (
              <TradeDrawerContent
                trade={selection.trade}
                canCloseTrade={canCloseTrade}
                onClose={onClose}
                onCloseTrade={onCloseTrade}
              />
            )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

const AccountDrawerContent: React.FC<{
  account: Mt5Account;
  totalClientEquity: number;
  onClose: () => void;
  onOpenAccounts: () => void;
  onOpenBridge: (accountId: number) => void;
}> = ({ account, totalClientEquity, onClose, onOpenAccounts, onOpenBridge }) => {
  const floating = account.equity - account.balance;
  const floatingPct = account.balance > 0 ? (floating / account.balance) * 100 : 0;
  const mamShare =
    account.role === 'client' && account.balance_synced && totalClientEquity > 0
      ? (account.equity / totalClientEquity) * 100
      : null;

  const expMs =
    account.bridge_token_validity_mode !== 'unlimited' && account.bridge_token_expires_at
      ? Date.parse(
          account.bridge_token_expires_at.includes('T')
            ? account.bridge_token_expires_at.endsWith('Z') ||
              account.bridge_token_expires_at.includes('+')
              ? account.bridge_token_expires_at
              : `${account.bridge_token_expires_at}Z`
            : `${account.bridge_token_expires_at.replace(' ', 'T')}Z`
        )
      : null;
  const tokenExpired = expMs !== null && !Number.isNaN(expMs) && expMs <= Date.now();

  const hasDailyLimit =
    Boolean(account.daily_profit_limit_enabled) && Number(account.daily_profit_limit_value ?? 0) > 0;
  const dailyTarget = account.daily_profit_target_amount ?? null;
  const dailyPnl = Number(account.daily_pnl_today ?? 0);
  const dailyProgressPct =
    hasDailyLimit && dailyTarget && dailyTarget > 0
      ? Math.max(0, Math.min(100, (dailyPnl / dailyTarget) * 100))
      : 0;

  return (
    <>
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {account.role === 'master' ? 'Compte Maître' : 'Sous-compte Client'} · {account.login}
          </div>
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50 truncate mt-0.5">
            {account.label}
          </h3>
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
            {account.server} · Levier 1:{account.leverage || 100}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer le panneau"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
        {/* Connection Status */}
        <div className="flex items-center justify-between py-2.5 border-b border-slate-200 dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400">État terminal MT5</span>
          {tokenExpired ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-red-600 dark:text-red-400">
              <XCircle className="w-3.5 h-3.5" />
              Jeton expiré
            </span>
          ) : !account.balance_synced ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-amber-600 dark:text-amber-400">
              <Radio className="w-3.5 h-3.5" />
              Attente Heartbeat
            </span>
          ) : account.mt5_open ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              MT5 Ouvert
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-red-600 dark:text-red-400">
              <XCircle className="w-3.5 h-3.5" />
              MT5 Fermé
            </span>
          )}
        </div>

        {/* Financial Summary */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="text-slate-500 dark:text-slate-400">Equity détectée</div>
            <div className="font-mono text-lg font-bold text-slate-900 dark:text-slate-50 tabular-nums mt-0.5">
              {account.balance_synced ? formatMoney(account.equity, account.currency) : '—'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Solde détecté</div>
            <div className="font-mono text-lg font-semibold text-slate-700 dark:text-slate-200 tabular-nums mt-0.5">
              {account.balance_synced ? formatMoney(account.balance, account.currency) : '—'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">PnL flottant</div>
            <div
              className={`font-mono text-sm font-semibold tabular-nums mt-0.5 ${
                floating > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : floating < 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-500'
              }`}
            >
              {account.balance_synced
                ? `${formatSignedMoney(floating, account.currency)} (${floatingPct >= 0 ? '+' : ''}${floatingPct.toFixed(2)}%)`
                : '—'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Marge libre</div>
            <div className="font-mono text-sm font-medium text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
              {account.balance_synced ? formatMoney(account.margin_free, account.currency) : '—'}
            </div>
          </div>
        </div>

        {/* Daily Profit Limit Gauge */}
        {hasDailyLimit && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-900 dark:text-slate-100">
                Plafond de gain journalier
              </span>
              <span
                className={`font-mono tabular-nums font-semibold ${
                  account.daily_limit_locked
                    ? 'text-amber-600 dark:text-amber-400'
                    : dailyPnl >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatSignedMoney(dailyPnl, account.currency)}
                {dailyTarget ? ` / +${dailyTarget.toFixed(0)}` : ''}
                {account.daily_limit_locked ? ' · Bloqué' : ''}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  account.daily_limit_locked ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${dailyProgressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Daily Drawdown Gauge (%) */}
        {account.daily_drawdown_source &&
          account.daily_drawdown_source !== 'none' &&
          Number(account.effective_daily_drawdown_percent ?? 0) > 0 && (() => {
            const limitPct = Number(account.effective_daily_drawdown_percent ?? 0);
            const curPct = Number(account.daily_drawdown_current_pct ?? 0);
            const ratioPct = limitPct > 0 ? Math.max(0, Math.min(100, (curPct / limitPct) * 100)) : 0;
            const locked = Boolean(account.daily_drawdown_locked);
            const near = !locked && curPct >= limitPct * 0.7;
            return (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    Drawdown journalier (%)
                    {account.daily_drawdown_source === 'global_inherited'
                      ? ' · Global'
                      : account.daily_drawdown_source === 'global_fallback'
                        ? ' · Secours'
                        : ' · Manuel'}
                  </span>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      locked
                        ? 'text-red-600 dark:text-red-400'
                        : near
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    -{curPct.toFixed(2)}% / -{limitPct.toFixed(2)}%
                    {locked ? ' · Bloqué' : ''}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      locked ? 'bg-red-600' : near ? 'bg-amber-500' : 'bg-blue-500'
                    }`}
                    style={{ width: `${ratioPct}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {account.daily_drawdown_limit_amount
                    ? `Seuil estimé : -${formatMoney(account.daily_drawdown_limit_amount, account.currency)} · `
                    : ''}
                  {account.effective_daily_drawdown_action === 'block_only'
                    ? 'Bloquer nouveaux ordres'
                    : 'Fermer & bloquer jusqu’à minuit UTC'}
                </div>
              </div>
            );
          })()}

        {/* Specs List */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/70">
          <div className="py-2 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Allocation / Lot</span>
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {LOT_MODE_LABELS[account.lot_mode]} · {account.investor_risk_level.toFixed(2)}x
            </span>
          </div>
          {mamShare !== null && (
            <div className="py-2 flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Part MAM</span>
              <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                {mamShare.toFixed(1)}%
              </span>
            </div>
          )}
          <div className="py-2 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Positions / Ordres en attente</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {account.open_positions} / {account.pending_orders}
            </span>
          </div>
          <div className="py-2 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Copy Trading</span>
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {account.copy_enabled ? 'Actif' : 'En pause'}
            </span>
          </div>
          {account.role === 'client' && (
            <div className="py-2 flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Protection globale secours</span>
              <span className="inline-flex items-center gap-1 font-medium text-slate-900 dark:text-slate-100">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                {account.global_fallback_enabled !== false ? 'Activée' : 'Désactivée'}
              </span>
            </div>
          )}
          <div className="py-2 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Validité jeton Bridge</span>
            <span className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
              {account.bridge_token_validity_mode === 'unlimited'
                ? 'Lié à l’abonnement'
                : account.bridge_token_expires_at
                  ? formatDateTime(account.bridge_token_expires_at)
                  : 'Définie'}
            </span>
          </div>
          <div className="py-2 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Dernier heartbeat</span>
            <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
              {account.last_heartbeat_at ? formatDateTime(account.last_heartbeat_at) : '—'}
            </span>
          </div>
        </div>
      </div>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 bg-slate-50/70 dark:bg-[#0B0F17]/50">
        <button
          type="button"
          onClick={() => {
            onOpenBridge(account.id);
            onClose();
          }}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
        >
          <Cpu className="w-3.5 h-3.5" />
          Bridge MQL5
        </button>
        <button
          type="button"
          onClick={() => {
            onOpenAccounts();
            onClose();
          }}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white btn-press"
        >
          Gérer le compte
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </>
  );
};

const TradeDrawerContent: React.FC<{
  trade: TradeExecution;
  canCloseTrade: boolean;
  onClose: () => void;
  onCloseTrade: (tradeId: number) => void;
}> = ({ trade, canCloseTrade, onClose, onCloseTrade }) => {
  const spec = getSymbolSpec(trade.symbol);
  const digits = spec.digits;
  const buy = isBuyDirection(trade.order_type);
  const tpList =
    trade.tp_targets && trade.tp_targets.length > 0
      ? trade.tp_targets
      : [trade.tp1, trade.tp2, trade.tp3].filter((v): v is number => v !== null && v !== undefined);
  const netPnl = trade.profit + trade.commission + trade.swap;

  return (
    <>
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 font-mono">
            Ticket #{trade.ticket || trade.id} · Signal #{trade.signal_id}
          </div>
          <div className="flex items-center gap-2 mt-0.5">
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50">
              {trade.symbol}
            </h3>
            <span
              className={`font-mono text-xs font-semibold ${
                buy ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
              }`}
            >
              {trade.order_type}
            </span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {trade.account_label} · {trade.account_login}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer le panneau"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
        {/* Net PnL Highlight */}
        <div className="grid grid-cols-2 gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-slate-500 dark:text-slate-400">PnL Net</div>
            <div
              className={`font-mono text-xl font-bold tabular-nums mt-0.5 ${
                netPnl > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : netPnl < 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {formatSignedMoney(netPnl)}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Volume / Lot</div>
            <div className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums mt-0.5">
              {trade.lot.toFixed(2)}
            </div>
          </div>
        </div>

        {/* Prices */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="text-slate-500 dark:text-slate-400">Prix d’entrée</div>
            <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
              {trade.entry_price.toFixed(digits)}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Prix actuel</div>
            <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
              {trade.current_price.toFixed(digits)}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Stop Loss</div>
            <div className="font-mono text-sm font-medium text-red-600 dark:text-red-400 tabular-nums mt-0.5">
              {trade.sl ? trade.sl.toFixed(digits) : '—'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Take Profit</div>
            <div className="font-mono text-sm font-medium text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
              {tpList.length > 0 ? tpList.map((v) => v.toFixed(digits)).join(' · ') : '—'}
            </div>
          </div>
        </div>

        {/* Breakdown & Protection */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/70">
          <div className="py-2 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Statut</span>
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {trade.status === 'OPEN'
                ? 'Ouverte'
                : trade.status === 'PENDING'
                  ? 'En attente'
                  : trade.status === 'CLOSED'
                    ? 'Clôturée'
                    : trade.status === 'REJECTED'
                      ? 'Rejetée'
                      : 'Annulée'}
            </span>
          </div>
          <div className="py-2 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Profit brut</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatSignedMoney(trade.profit)}
            </span>
          </div>
          <div className="py-2 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Commission / Swap</span>
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
              {formatSignedMoney(trade.commission)} / {formatSignedMoney(trade.swap)}
            </span>
          </div>
          <div className="py-2 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Break-Even / Trailing</span>
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {trade.trailing_active
                ? 'Trailing actif'
                : trade.be_applied
                  ? 'BE appliqué'
                  : 'En veille'}
            </span>
          </div>
          {(trade.peak_profit_pips ?? 0) > 0 && (
            <div className="py-2 flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Pic de gain atteint</span>
              <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400 font-semibold">
                +{Number(trade.peak_profit_pips).toFixed(1)} pips
              </span>
            </div>
          )}
          <div className="py-2 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Ouvert le</span>
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
              {formatDateTime(trade.opened_at)}
            </span>
          </div>
          {trade.closed_at && (
            <div className="py-2 flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Clôturé le</span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {formatDateTime(trade.closed_at)}
              </span>
            </div>
          )}
          {trade.last_error && (
            <div className="py-2.5 space-y-1">
              <div className="text-red-600 dark:text-red-400 font-medium">Erreur signalée</div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {trade.last_error}
              </p>
            </div>
          )}
        </div>
      </div>

      {canCloseTrade && (trade.status === 'OPEN' || trade.status === 'PENDING') && (
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/50">
          <button
            type="button"
            onClick={() => {
              onCloseTrade(trade.id);
              onClose();
            }}
            className="w-full px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white btn-press"
          >
            {trade.status === 'PENDING' ? 'Annuler l’ordre en attente' : 'Clôturer la position'}
          </button>
        </div>
      )}
    </>
  );
};
