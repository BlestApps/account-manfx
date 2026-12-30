import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  Edit3,
  KeyRound,
  Lock,
  Plus,
  Power,
  Radio,
  ShieldCheck,
  Trash2,
  Unlock,
  XCircle,
} from 'lucide-react';
import { api, copyToClipboard, formatMoney, formatTime, getApiBaseUrl } from '../lib/api';
import { AccountJournalModal } from './AccountJournalModal';
import type { LotMode, RiskBasis } from '../shared/lotCalculator';
import {
  LOT_MODE_LABELS,
  type AuthUser,
  type BridgeTokenValidityMode,
  type DailyDrawdownMode,
  type DailyProfitLimitAction,
  type DailyProfitLimitMode,
  type GlobalProtectionSettings,
  type MasterBeTriggerMode,
  type MasterTrailingMode,
  type Mt5Account,
  type PendingExpiryUnit,
  type SubscriptionRecord,
} from '../types';

function parseExpiryMs(isoOrSql: string | null | undefined): number | null {
  if (!isoOrSql) return null;
  const normalized = isoOrSql.includes('T')
    ? isoOrSql.endsWith('Z') || isoOrSql.includes('+')
      ? isoOrSql
      : `${isoOrSql}Z`
    : `${isoOrSql.replace(' ', 'T')}Z`;
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? null : ms;
}

function defaultFutureDatetimeLocal(daysAhead = 30): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toDatetimeLocalValue(isoOrSql: string | null | undefined): string {
  const ms = parseExpiryMs(isoOrSql);
  if (ms === null) return defaultFutureDatetimeLocal(30);
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatBridgeTokenValidity(acc: Mt5Account): {
  label: string;
  expired: boolean;
  soon: boolean;
} {
  if (acc.bridge_token_validity_mode === 'unlimited' || !acc.bridge_token_expires_at) {
    return { label: 'Jeton : Lié à l’abonnement', expired: false, soon: false };
  }
  const ms = parseExpiryMs(acc.bridge_token_expires_at);
  if (ms === null) {
    return { label: 'Jeton : Lié à l’abonnement', expired: false, soon: false };
  }
  const diffMs = ms - Date.now();
  const formattedDate = new Date(ms).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  });
  if (diffMs <= 0) {
    return { label: `Jeton expiré (${formattedDate})`, expired: true, soon: false };
  }
  const daysLeft = Math.ceil(diffMs / 86_400_000);
  const soon = daysLeft <= 3;
  return {
    label: daysLeft <= 1 ? `Expire < 24h (${formattedDate})` : `Valide ${daysLeft}j (${formattedDate})`,
    expired: false,
    soon,
  };
}

interface AccountsViewProps {
  user: AuthUser;
  accounts: Mt5Account[];
  globalProtection?: GlobalProtectionSettings;
  subscription?: SubscriptionRecord | null;
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onOpenBridge: (accountId: number) => void;
  onTokenRevealed: (accountId: number, token: string) => void;
}

export const AccountsView: React.FC<AccountsViewProps> = ({
  user,
  accounts,
  globalProtection,
  subscription,
  onRefresh,
  onNotify,
  onOpenBridge,
  onTokenRevealed,
}) => {
  const canManage = user.role === 'super_admin' || user.role === 'master_trader' || user.role === 'operator';
  const canDelete = user.role === 'super_admin' || user.role === 'master_trader';

  const masterCount = accounts.filter((a) => a.role === 'master').length;
  const clientCount = accounts.filter((a) => a.role === 'client').length;
  const masterLimitReached =
    user.role === 'master_trader' && subscription ? masterCount >= subscription.max_master_accounts : false;
  const clientLimitReached =
    user.role === 'master_trader' && subscription ? clientCount >= subscription.max_client_accounts : false;

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Mt5Account | null>(null);
  const [journalAccount, setJournalAccount] = useState<Mt5Account | null>(null);
  const [revealedToken, setRevealedToken] = useState<{
    label: string;
    token: string;
    validityText: string;
  } | null>(null);

  // Form fields (Balance & Equity are detected exclusively via EA MQL5)
  const [role, setRole] = useState<'master' | 'client'>('client');
  const [label, setLabel] = useState('');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServer] = useState('ICMarketsSC-MT5');
  const [lotMode, setLotMode] = useState<LotMode>('proportional');
  const [lotValue, setLotValue] = useState('1.0');
  const [maxLot, setMaxLot] = useState('10.0');
  const [riskBasis, setRiskBasis] = useState<RiskBasis>('equity');
  const [investorRiskLevel, setInvestorRiskLevel] = useState('1.0');
  const [directCopySelected, setDirectCopySelected] = useState(true);
  const [telegramEnabled, setTelegramEnabled] = useState(true);
  const [validityMode, setValidityMode] = useState<BridgeTokenValidityMode>('unlimited');
  const [validityDays, setValidityDays] = useState('30');
  const [validityExpiresAt, setValidityExpiresAt] = useState(() => defaultFutureDatetimeLocal(30));
  const [dailyLimitEnabled, setDailyLimitEnabled] = useState(false);
  const [dailyLimitMode, setDailyLimitMode] = useState<DailyProfitLimitMode>('amount');
  const [dailyLimitValue, setDailyLimitValue] = useState('500');
  const [dailyLimitAction, setDailyLimitAction] = useState<DailyProfitLimitAction>('close_and_block');
  const [dailyDdMode, setDailyDdMode] = useState<DailyDrawdownMode>('inherit_global');
  const [dailyDdPercent, setDailyDdPercent] = useState('3');
  const [dailyDdAction, setDailyDdAction] = useState<DailyProfitLimitAction>('close_and_block');
  const [masterBeEnabled, setMasterBeEnabled] = useState(false);
  const [masterBeTriggerMode, setMasterBeTriggerMode] = useState<MasterBeTriggerMode>('pips');
  const [masterBeTriggerValue, setMasterBeTriggerValue] = useState('20');
  const [masterBeOffsetPips, setMasterBeOffsetPips] = useState('2');
  const [masterTrailingEnabled, setMasterTrailingEnabled] = useState(false);
  const [masterTrailingMode, setMasterTrailingMode] = useState<MasterTrailingMode>('percent');
  const [masterTrailingActMode, setMasterTrailingActMode] = useState<MasterBeTriggerMode>('pips');
  const [masterTrailingActValue, setMasterTrailingActValue] = useState('30');
  const [masterTrailingValue, setMasterTrailingValue] = useState('50');
  const [globalFallbackEnabled, setGlobalFallbackEnabled] = useState(true);
  const [togglingFallbackId, setTogglingFallbackId] = useState<number | null>(null);
  const [unlockingId, setUnlockingId] = useState<number | null>(null);
  const [unlockingDdId, setUnlockingDdId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  // Global fallback BE & Trailing panel state
  const [globalPanelOpen, setGlobalPanelOpen] = useState(false);
  const globalPanelOpenRef = useRef(false);
  globalPanelOpenRef.current = globalPanelOpen;
  const [globalSaving, setGlobalSaving] = useState(false);
  const [globalBeEnabled, setGlobalBeEnabled] = useState(false);
  const [globalBeTriggerMode, setGlobalBeTriggerMode] = useState<MasterBeTriggerMode>('pips');
  const [globalBeTriggerValue, setGlobalBeTriggerValue] = useState('20');
  const [globalBeOffsetPips, setGlobalBeOffsetPips] = useState('2');
  const [globalTrailingEnabled, setGlobalTrailingEnabled] = useState(false);
  const [globalTrailingMode, setGlobalTrailingMode] = useState<MasterTrailingMode>('percent');
  const [globalTrailingActMode, setGlobalTrailingActMode] = useState<MasterBeTriggerMode>('pips');
  const [globalTrailingActValue, setGlobalTrailingActValue] = useState('30');
  const [globalTrailingValue, setGlobalTrailingValue] = useState('50');
  const [globalPendingExpiryEnabled, setGlobalPendingExpiryEnabled] = useState(false);
  const [globalPendingExpiryValue, setGlobalPendingExpiryValue] = useState('24');
  const [globalPendingExpiryUnit, setGlobalPendingExpiryUnit] = useState<PendingExpiryUnit>('hours');
  const [globalDdEnabled, setGlobalDdEnabled] = useState(false);
  const [globalDdPercent, setGlobalDdPercent] = useState('3');
  const [globalDdAction, setGlobalDdAction] = useState<DailyProfitLimitAction>('close_and_block');

  const syncGlobalFormFromProps = (gp?: GlobalProtectionSettings) => {
    if (!gp) return;
    setGlobalBeEnabled(Boolean(gp.global_be_enabled));
    setGlobalBeTriggerMode(gp.global_be_trigger_mode === 'percent' ? 'percent' : 'pips');
    setGlobalBeTriggerValue(String(gp.global_be_trigger_value ?? 20));
    setGlobalBeOffsetPips(String(gp.global_be_offset_pips ?? 2));
    setGlobalTrailingEnabled(Boolean(gp.global_trailing_enabled));
    setGlobalTrailingMode(gp.global_trailing_mode === 'pips' ? 'pips' : 'percent');
    setGlobalTrailingActMode(
      gp.global_trailing_activation_mode === 'percent' ? 'percent' : 'pips'
    );
    setGlobalTrailingActValue(String(gp.global_trailing_activation_value ?? 30));
    setGlobalTrailingValue(String(gp.global_trailing_value ?? 50));
    setGlobalPendingExpiryEnabled(Boolean(gp.pending_expiry_enabled));
    setGlobalPendingExpiryValue(String(gp.pending_expiry_value ?? 24));
    setGlobalPendingExpiryUnit(
      gp.pending_expiry_unit === 'minutes' || gp.pending_expiry_unit === 'days'
        ? gp.pending_expiry_unit
        : 'hours'
    );
    setGlobalDdEnabled(Boolean(gp.global_daily_drawdown_enabled));
    setGlobalDdPercent(
      gp.global_daily_drawdown_percent && gp.global_daily_drawdown_percent > 0
        ? String(gp.global_daily_drawdown_percent)
        : '3'
    );
    setGlobalDdAction(
      gp.global_daily_drawdown_action === 'block_only' ? 'block_only' : 'close_and_block'
    );
  };

  useEffect(() => {
    if (!globalProtection || globalPanelOpenRef.current) return;
    syncGlobalFormFromProps(globalProtection);
  }, [globalProtection]);

  const handleSaveGlobalProtection = async (e: React.FormEvent) => {
    e.preventDefault();
    const beTrig = Number(globalBeTriggerValue);
    const beOff = Number(globalBeOffsetPips);
    const trAct = Number(globalTrailingActValue);
    const trVal = Number(globalTrailingValue);
    const expVal = Number(globalPendingExpiryValue);
    const expMax =
      globalPendingExpiryUnit === 'days'
        ? 365
        : globalPendingExpiryUnit === 'hours'
          ? 8760
          : 525600;

    if (globalBeEnabled && (!Number.isFinite(beTrig) || beTrig <= 0)) {
      onNotify('Le seuil minimum du Break-Even global doit être strictement positif.', 'error');
      return;
    }
    if (globalBeEnabled && (!Number.isFinite(beOff) || beOff < 0)) {
      onNotify('Le décalage Break-Even global ne peut pas être négatif.', 'error');
      return;
    }
    if (globalTrailingEnabled && (!Number.isFinite(trAct) || trAct <= 0)) {
      onNotify('Le seuil minimum d’activation du Trailing global doit être strictement positif.', 'error');
      return;
    }
    if (globalTrailingEnabled && (!Number.isFinite(trVal) || trVal <= 0)) {
      onNotify('La valeur du Trailing suiveur global doit être strictement positive.', 'error');
      return;
    }
    if (globalTrailingEnabled && globalTrailingMode === 'percent' && (trVal < 1 || trVal > 95)) {
      onNotify('Le pourcentage de retracement Trailing global doit être compris entre 1% et 95%.', 'error');
      return;
    }
    if (globalPendingExpiryEnabled && (!Number.isFinite(expVal) || expVal < 1 || expVal > expMax)) {
      onNotify(
        `La période d’expiration des ordres en attente doit être comprise entre 1 et ${expMax}.`,
        'error'
      );
      return;
    }
    const gDdVal = Number(globalDdPercent);
    if (globalDdEnabled && (!Number.isFinite(gDdVal) || gDdVal <= 0 || gDdVal > 100)) {
      onNotify('Le drawdown journalier global (%) doit être compris entre 0.1 et 100.', 'error');
      return;
    }

    setGlobalSaving(true);
    try {
      await api.request('/api/accounts/global-protection', {
        method: 'PUT',
        body: JSON.stringify({
          global_be_enabled: globalBeEnabled,
          global_be_trigger_mode: globalBeTriggerMode,
          global_be_trigger_value: Math.max(0.1, beTrig || 20),
          global_be_offset_pips: Math.max(0, beOff || 0),
          global_trailing_enabled: globalTrailingEnabled,
          global_trailing_mode: globalTrailingMode,
          global_trailing_activation_mode: globalTrailingActMode,
          global_trailing_activation_value: Math.max(0.1, trAct || 30),
          global_trailing_value:
            globalTrailingMode === 'percent'
              ? Math.min(95, Math.max(1, trVal || 50))
              : Math.max(0.5, trVal || 15),
          pending_expiry_enabled: globalPendingExpiryEnabled,
          pending_expiry_value: Math.min(expMax, Math.max(1, Math.round(expVal || 24))),
          pending_expiry_unit: globalPendingExpiryUnit,
          global_daily_drawdown_enabled: globalDdEnabled,
          global_daily_drawdown_percent: globalDdEnabled ? Math.min(100, Math.max(0.1, gDdVal || 3)) : 0,
          global_daily_drawdown_action: globalDdAction,
        }),
      });
      onNotify('Protection globale, drawdown de secours et expiration des ordres enregistrés.', 'success');
      setGlobalPanelOpen(false);
      onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erreur lors de l’enregistrement de la protection globale.',
        'error'
      );
    } finally {
      setGlobalSaving(false);
    }
  };

  const totalClientAum = accounts
    .filter((a) => a.role === 'client' && a.balance_synced)
    .reduce((sum, a) => sum + a.equity, 0);

  const openCreateModal = (defaultRole: 'master' | 'client') => {
    setEditing(null);
    setRole(defaultRole);
    setLabel('');
    setLogin('');
    setPassword('');
    setServer('ICMarketsSC-MT5');
    setLotMode(defaultRole === 'master' ? 'fixed' : 'proportional');
    setLotValue('1.0');
    setMaxLot('10.0');
    setRiskBasis('equity');
    setInvestorRiskLevel('1.0');
    setDirectCopySelected(true);
    setTelegramEnabled(true);
    setValidityMode('unlimited');
    setValidityDays('30');
    setValidityExpiresAt(defaultFutureDatetimeLocal(30));
    setDailyLimitEnabled(false);
    setDailyLimitMode('amount');
    setDailyLimitValue('500');
    setDailyLimitAction('close_and_block');
    setDailyDdMode('inherit_global');
    setDailyDdPercent('3');
    setDailyDdAction('close_and_block');
    setMasterBeEnabled(false);
    setMasterBeTriggerMode('pips');
    setMasterBeTriggerValue('20');
    setMasterBeOffsetPips('2');
    setMasterTrailingEnabled(false);
    setMasterTrailingMode('percent');
    setMasterTrailingActMode('pips');
    setMasterTrailingActValue('30');
    setMasterTrailingValue('50');
    setGlobalFallbackEnabled(true);
    setModalOpen(true);
  };

  const openEditModal = (acc: Mt5Account) => {
    setEditing(acc);
    setRole(acc.role);
    setLabel(acc.label);
    setLogin(acc.login);
    setPassword('');
    setServer(acc.server);
    setLotMode(acc.lot_mode);
    setLotValue(String(acc.lot_value));
    setMaxLot(String(acc.max_lot));
    setRiskBasis(acc.risk_basis);
    setInvestorRiskLevel(String(acc.investor_risk_level ?? 1.0));
    setDirectCopySelected(acc.direct_copy_selected ?? true);
    setTelegramEnabled(acc.telegram_enabled ?? true);
    setValidityMode(acc.bridge_token_validity_mode || 'unlimited');
    setValidityDays(acc.bridge_token_validity_days ? String(acc.bridge_token_validity_days) : '30');
    setValidityExpiresAt(toDatetimeLocalValue(acc.bridge_token_expires_at));
    setDailyLimitEnabled(Boolean(acc.daily_profit_limit_enabled));
    setDailyLimitMode(acc.daily_profit_limit_mode === 'percent' ? 'percent' : 'amount');
    setDailyLimitValue(
      acc.daily_profit_limit_value && acc.daily_profit_limit_value > 0
        ? String(acc.daily_profit_limit_value)
        : '500'
    );
    setDailyLimitAction(
      acc.daily_profit_limit_action === 'block_only' ? 'block_only' : 'close_and_block'
    );
    const resolvedDdMode: DailyDrawdownMode =
      acc.daily_drawdown_mode === 'manual' ||
      acc.daily_drawdown_mode === 'disabled' ||
      acc.daily_drawdown_mode === 'inherit_global'
        ? acc.daily_drawdown_mode
        : acc.daily_drawdown_enabled && (acc.daily_drawdown_percent ?? 0) > 0
          ? 'manual'
          : 'inherit_global';
    setDailyDdMode(resolvedDdMode);
    setDailyDdPercent(
      acc.daily_drawdown_percent && acc.daily_drawdown_percent > 0
        ? String(acc.daily_drawdown_percent)
        : '3'
    );
    setDailyDdAction(
      acc.daily_drawdown_action === 'block_only' ? 'block_only' : 'close_and_block'
    );
    setMasterBeEnabled(Boolean(acc.master_be_enabled));
    setMasterBeTriggerMode(acc.master_be_trigger_mode === 'percent' ? 'percent' : 'pips');
    setMasterBeTriggerValue(String(acc.master_be_trigger_value ?? 20));
    setMasterBeOffsetPips(String(acc.master_be_offset_pips ?? 2));
    setMasterTrailingEnabled(Boolean(acc.master_trailing_enabled));
    setMasterTrailingMode(acc.master_trailing_mode === 'pips' ? 'pips' : 'percent');
    setMasterTrailingActMode(acc.master_trailing_activation_mode === 'percent' ? 'percent' : 'pips');
    setMasterTrailingActValue(String(acc.master_trailing_activation_value ?? 30));
    setMasterTrailingValue(String(acc.master_trailing_value ?? 50));
    setGlobalFallbackEnabled(acc.global_fallback_enabled ?? true);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    let expiresAtIso: string | null = null;
    if (validityMode === 'date') {
      const parsed = new Date(validityExpiresAt);
      if (!validityExpiresAt || Number.isNaN(parsed.getTime())) {
        onNotify('Veuillez saisir une date d’expiration valide pour le jeton Bridge.', 'error');
        return;
      }
      expiresAtIso = parsed.toISOString();
    }

    if (dailyLimitEnabled && (!Number.isFinite(Number(dailyLimitValue)) || Number(dailyLimitValue) <= 0)) {
      onNotify('Veuillez saisir un seuil de profit max journalier strictement positif.', 'error');
      return;
    }
    if (
      dailyDdMode === 'manual' &&
      (!Number.isFinite(Number(dailyDdPercent)) || Number(dailyDdPercent) <= 0 || Number(dailyDdPercent) > 100)
    ) {
      onNotify('Veuillez saisir un drawdown journalier (%) compris entre 0.1 et 100.', 'error');
      return;
    }

    setSaving(true);
    try {
      const validityPayload = {
        bridge_token_validity_mode: validityMode,
        bridge_token_validity_days: validityMode === 'days' ? Math.max(1, Number(validityDays) || 30) : null,
        bridge_token_expires_at: validityMode === 'date' ? expiresAtIso : null,
      };
      const protectionPayload = {
        daily_profit_limit_enabled: dailyLimitEnabled,
        daily_profit_limit_mode: dailyLimitMode,
        daily_profit_limit_value: dailyLimitEnabled ? Math.max(0, Number(dailyLimitValue) || 0) : 0,
        daily_profit_limit_action: dailyLimitAction,
        daily_drawdown_mode: dailyDdMode,
        daily_drawdown_enabled: dailyDdMode === 'manual',
        daily_drawdown_percent:
          dailyDdMode === 'manual' ? Math.min(100, Math.max(0.1, Number(dailyDdPercent) || 3)) : 0,
        daily_drawdown_action: dailyDdAction,
        ...(role === 'master'
          ? {
              master_be_enabled: masterBeEnabled,
              master_be_trigger_mode: masterBeTriggerMode,
              master_be_trigger_value: Math.max(0.1, Number(masterBeTriggerValue) || 20),
              master_be_offset_pips: Math.max(0, Number(masterBeOffsetPips) || 0),
              master_trailing_enabled: masterTrailingEnabled,
              master_trailing_mode: masterTrailingMode,
              master_trailing_activation_mode: masterTrailingActMode,
              master_trailing_activation_value: Math.max(0.1, Number(masterTrailingActValue) || 30),
              master_trailing_value:
                masterTrailingMode === 'percent'
                  ? Math.min(95, Math.max(1, Number(masterTrailingValue) || 50))
                  : Math.max(0.5, Number(masterTrailingValue) || 15),
            }
          : {}),
      };

      if (editing) {
        await api.request(`/api/accounts/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            label,
            login,
            password: password || undefined,
            server,
            lot_mode: lotMode,
            lot_value: Number(lotValue),
            max_lot: Number(maxLot),
            risk_basis: riskBasis,
            investor_risk_level: Number(investorRiskLevel) || 1.0,
            telegram_enabled: telegramEnabled,
            ...(role === 'client'
              ? {
                  direct_copy_selected: directCopySelected,
                  global_fallback_enabled: globalFallbackEnabled,
                }
              : {}),
            ...validityPayload,
            ...protectionPayload,
          }),
        });
        onNotify(`Compte « ${label} » mis à jour.`, 'success');
      } else {
        const res = await api.request<{ account: Mt5Account; bridgeToken: string }>('/api/accounts', {
          method: 'POST',
          body: JSON.stringify({
            role,
            label,
            login,
            password,
            server,
            lot_mode: lotMode,
            lot_value: Number(lotValue),
            max_lot: Number(maxLot),
            risk_basis: riskBasis,
            investor_risk_level: Number(investorRiskLevel) || 1.0,
            telegram_enabled: telegramEnabled,
            ...(role === 'client'
              ? {
                  direct_copy_selected: directCopySelected,
                  global_fallback_enabled: globalFallbackEnabled,
                }
              : {}),
            ...validityPayload,
            ...protectionPayload,
          }),
        });
        const validityInfo = formatBridgeTokenValidity(res.account);
        setRevealedToken({
          label: res.account.label,
          token: res.bridgeToken,
          validityText: validityInfo.label,
        });
        onTokenRevealed(res.account.id, res.bridgeToken);
        onNotify(
          `Compte MT5 « ${label} » ajouté. Connectez l’EA MQL5 pour détecter automatiquement son Solde & Equity.`,
          'success'
        );
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur d’enregistrement.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCopy = async (id: number) => {
    try {
      await api.request(`/api/accounts/${id}/toggle-copy`, { method: 'POST' });
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur', 'error');
    }
  };

  const handleToggleDirectCopy = async (id: number) => {
    try {
      await api.request(`/api/accounts/${id}/toggle-direct-copy`, { method: 'POST' });
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur', 'error');
    }
  };

  const handleToggleTelegram = async (acc: Mt5Account) => {
    try {
      const res = await api.request<{ telegram_enabled: boolean }>(
        `/api/accounts/${acc.id}/toggle-telegram`,
        { method: 'POST' }
      );
      onNotify(
        res.telegram_enabled
          ? `Signaux Telegram activés pour « ${acc.label} ».`
          : `« ${acc.label} » exclu des ordres Telegram uniquement (le copy trading direct MT5 reste inchangé).`,
        'success'
      );
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur', 'error');
    }
  };

  const handleToggleGlobalFallback = async (acc: Mt5Account) => {
    const nextValue = !(acc.global_fallback_enabled ?? true);
    setTogglingFallbackId(acc.id);
    try {
      await api.request(`/api/accounts/${acc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ global_fallback_enabled: nextValue }),
      });
      onNotify(
        nextValue
          ? `Protection globale de secours activée pour « ${acc.label} ».`
          : `Protection globale de secours désactivée pour « ${acc.label} ».`,
        'success'
      );
      onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erreur lors de la mise à jour de la protection globale.',
        'error'
      );
    } finally {
      setTogglingFallbackId(null);
    }
  };

  const handleDownloadReadyEa = async (acc: Mt5Account) => {
    try {
      const apiBase = getApiBaseUrl();
      const origin =
        typeof window !== 'undefined' && !window.location.hostname.endsWith('.vercel.app')
          ? window.location.origin
          : '';
      const targetServerUrl = apiBase || origin;
      const params = new URLSearchParams();
      if (targetServerUrl) params.set('serverUrl', targetServerUrl);
      const res = await api.request<{
        code: string;
        filename?: string;
        tokenInjected?: boolean;
        needsTokenRotation?: boolean;
      }>(`/api/bridge/ea-code/${acc.id}?${params.toString()}`);
      if (res.needsTokenRotation || !res.tokenInjected) {
        onNotify(
          'Ancien compte sans jeton chiffré : ouvrez l’onglet EA MQL5 et cliquez une fois sur « Régénérer & injecter ».',
          'error'
        );
        onOpenBridge(acc.id);
        return;
      }
      const blob = new Blob([res.code], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename || `AccountManager_${acc.role}_${acc.login}.mq5`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify(`EA clé en main téléchargé pour #${acc.login} (jeton et login intégrés).`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur téléchargement EA.', 'error');
    }
  };

  const handleRotateToken = async (acc: Mt5Account) => {
    try {
      const res = await api.request<{
        bridgeToken: string;
        bridge_token_validity_mode?: BridgeTokenValidityMode;
        bridge_token_expires_at?: string | null;
      }>(`/api/accounts/${acc.id}/rotate-token`, {
        method: 'POST',
      });
      const validityText =
        res.bridge_token_validity_mode === 'unlimited' || !res.bridge_token_expires_at
          ? 'Jeton : Lié à l’abonnement'
          : `Expire le ${new Date(parseExpiryMs(res.bridge_token_expires_at) || Date.now()).toLocaleDateString('fr-FR')}`;
      setRevealedToken({ label: acc.label, token: res.bridgeToken, validityText });
      onTokenRevealed(acc.id, res.bridgeToken);
      onNotify(`Nouveau jeton Bridge généré pour ${acc.label}.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur', 'error');
    }
  };

  const handleDelete = async (acc: Mt5Account) => {
    try {
      await api.request(`/api/accounts/${acc.id}`, { method: 'DELETE' });
      onNotify(`Compte « ${acc.label} » supprimé.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur suppression.', 'error');
    }
  };

  const handleUnlockDailyLimit = async (acc: Mt5Account) => {
    setUnlockingId(acc.id);
    try {
      await api.request(`/api/accounts/${acc.id}/unlock-daily-limit`, { method: 'POST' });
      onNotify(`Compte « ${acc.label} » débloqué jusqu’à minuit UTC.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur lors du déblocage.', 'error');
    } finally {
      setUnlockingId(null);
    }
  };

  const handleUnlockDailyDrawdown = async (acc: Mt5Account) => {
    setUnlockingDdId(acc.id);
    try {
      await api.request(`/api/accounts/${acc.id}/unlock-daily-drawdown`, { method: 'POST' });
      onNotify(`Drawdown journalier débloqué pour « ${acc.label} » jusqu’à minuit UTC.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur lors du déblocage drawdown.', 'error');
    } finally {
      setUnlockingDdId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Comptes MT5 MAM (Maître & Sous-Comptes Clients)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Le solde, l’equity, la devise et les positions de chaque compte sont détectés automatiquement par le heartbeat EA MQL5.
            {user.role === 'master_trader' && subscription && (
              <span className="ml-2 font-mono text-blue-600 dark:text-blue-400 tabular-nums">
                · Quotas : {masterCount}/{subscription.max_master_accounts} Maître · {clientCount}/{subscription.max_client_accounts} Sous-comptes
              </span>
            )}
          </p>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={masterLimitReached}
              onClick={() => openCreateModal('master')}
              title={masterLimitReached ? 'Quota de comptes Maître atteint' : 'Ajouter un Compte Maître MT5'}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
            >
              + Compte Maître
            </button>
            <button
              type="button"
              disabled={clientLimitReached}
              onClick={() => openCreateModal('client')}
              title={clientLimitReached ? 'Quota de sous-comptes Client atteint' : 'Ajouter un Compte Client MT5'}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter Compte Client
            </button>
          </div>
        )}
      </div>

      {revealedToken && (
        <div className="p-4 rounded-xl border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs">
            <div className="font-semibold text-blue-900 dark:text-blue-200">
              Jeton Bridge MQL5 pour « {revealedToken.label} » ({revealedToken.validityText}) · Pré-rempli dans l’onglet Bridge MQL5
            </div>
            <div className="font-mono mt-1 text-blue-800 dark:text-blue-300 select-all">
              {revealedToken.token}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const ok = await copyToClipboard(revealedToken.token);
                onNotify(
                  ok
                    ? 'Jeton copié dans le presse-papiers.'
                    : 'Copie automatique bloquée par le navigateur.',
                  ok ? 'success' : 'error'
                );
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
            >
              Copier le jeton
            </button>
            <button
              type="button"
              onClick={() => setRevealedToken(null)}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <ShieldCheck
                className={`w-4 h-4 shrink-0 ${
                  globalProtection?.fallback_active
                    ? 'text-amber-600 dark:text-amber-400'
                    : globalProtection?.global_be_enabled ||
                        globalProtection?.global_trailing_enabled ||
                        globalProtection?.pending_expiry_enabled
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-400'
                }`}
              />
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Protection Globale de Secours (BE & Trailing · Pips)
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              {globalProtection?.fallback_active ? (
                <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {globalProtection.fallback_reason}
                </span>
              ) : globalProtection?.global_be_enabled ||
                globalProtection?.global_trailing_enabled ||
                globalProtection?.pending_expiry_enabled ? (
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  {globalProtection.fallback_reason || 'Actif en veille'}
                </span>
              ) : (
                <span className="text-slate-500 dark:text-slate-400">Désactivé</span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums flex flex-wrap items-center gap-2">
              <span>
                BE secours :{' '}
                {globalProtection?.global_be_enabled
                  ? `min ${globalProtection.global_be_trigger_value}${globalProtection.global_be_trigger_mode === 'percent' ? '%' : ' pips'} → +${globalProtection.global_be_offset_pips} pips`
                  : 'OFF'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Trailing secours :{' '}
                {globalProtection?.global_trailing_enabled
                  ? `min ${globalProtection.global_trailing_activation_value}${globalProtection.global_trailing_activation_mode === 'percent' ? '%' : ' pips'} · suivi ${globalProtection.global_trailing_value}${globalProtection.global_trailing_mode === 'percent' ? '% du pic' : ' pips'}`
                  : 'OFF'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Exp. attente :{' '}
                {globalProtection?.pending_expiry_enabled
                  ? `${globalProtection.pending_expiry_value ?? 24} ${
                      globalProtection.pending_expiry_unit === 'days'
                        ? 'j'
                        : globalProtection.pending_expiry_unit === 'minutes'
                          ? 'min'
                          : 'h'
                    } (Tous comptes)`
                  : 'OFF'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                DD secours :{' '}
                {globalProtection?.global_daily_drawdown_enabled &&
                (globalProtection.global_daily_drawdown_percent ?? 0) > 0
                  ? `-${globalProtection.global_daily_drawdown_percent}% (${
                      globalProtection.global_daily_drawdown_action === 'block_only'
                        ? 'Bloquer'
                        : 'Fermer & bloquer'
                    })${globalProtection.drawdown_fallback_active ? ' · Actif' : ''}`
                  : 'OFF'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-sans">
                BE/Trailing &amp; DD en secours si le Maître est hors ligne ou sans règle ; expiration appliquée à tous les ordres Limit/Stop
              </span>
            </div>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={() => {
                if (!globalPanelOpen && globalProtection) {
                  syncGlobalFormFromProps(globalProtection);
                }
                setGlobalPanelOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {globalPanelOpen ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  Masquer
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  Configurer Secours Global
                </>
              )}
            </button>
          )}
        </div>

        {globalPanelOpen && canManage && (
          <form
            onSubmit={handleSaveGlobalProtection}
            className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4"
          >
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Break-Even Global de Secours
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Déplace le Stop Loss des clients au point d’entrée + décalage en pips.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={globalBeEnabled}
                      onChange={(e) => setGlobalBeEnabled(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                    />
                    Activer BE
                  </label>
                </div>

                {globalBeEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Unité seuil min.
                      </label>
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
                        <button
                          type="button"
                          onClick={() => setGlobalBeTriggerMode('pips')}
                          className={`py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                            globalBeTriggerMode === 'pips'
                              ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          Pips
                        </button>
                        <button
                          type="button"
                          onClick={() => setGlobalBeTriggerMode('percent')}
                          className={`py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                            globalBeTriggerMode === 'percent'
                              ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          % Profit
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Seuil min. ({globalBeTriggerMode === 'percent' ? '%' : 'pips'})
                      </label>
                      <input
                        type="number"
                        step={globalBeTriggerMode === 'percent' ? '0.1' : '0.5'}
                        min="0.1"
                        value={globalBeTriggerValue}
                        onChange={(e) => setGlobalBeTriggerValue(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Décalage BE (pips)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={globalBeOffsetPips}
                        onChange={(e) => setGlobalBeOffsetPips(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-3 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Trailing Suiveur Global de Secours
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Verrouille les gains en distance fixe (pips) ou en % de retracement du pic.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={globalTrailingEnabled}
                      onChange={(e) => setGlobalTrailingEnabled(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                    />
                    Activer Trailing
                  </label>
                </div>

                {globalTrailingEnabled && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Activation min. ({globalTrailingActMode === 'percent' ? '% profit' : 'pips'})
                        </label>
                        <div className="flex items-center gap-2">
                          <select
                            value={globalTrailingActMode}
                            onChange={(e) =>
                              setGlobalTrailingActMode(e.target.value === 'percent' ? 'percent' : 'pips')
                            }
                            className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                          >
                            <option value="pips">Pips</option>
                            <option value="percent">% Profit</option>
                          </select>
                          <input
                            type="number"
                            step={globalTrailingActMode === 'percent' ? '0.1' : '0.5'}
                            min="0.1"
                            value={globalTrailingActValue}
                            onChange={(e) => setGlobalTrailingActValue(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          {globalTrailingMode === 'percent'
                            ? 'Retracement autorisé (% du pic)'
                            : 'Distance de suivi (pips)'}
                        </label>
                        <div className="flex items-center gap-2">
                          <select
                            value={globalTrailingMode}
                            onChange={(e) =>
                              setGlobalTrailingMode(e.target.value === 'pips' ? 'pips' : 'percent')
                            }
                            className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                          >
                            <option value="percent">% du pic</option>
                            <option value="pips">Pips</option>
                          </select>
                          <input
                            type="number"
                            step={globalTrailingMode === 'percent' ? '1' : '0.5'}
                            min={globalTrailingMode === 'percent' ? '1' : '0.5'}
                            max={globalTrailingMode === 'percent' ? '95' : undefined}
                            value={globalTrailingValue}
                            onChange={(e) => setGlobalTrailingValue(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                      {globalTrailingMode === 'percent' ? (
                        <>
                          Aperçu : si pic = +100 pips et trailing{' '}
                          {Math.min(95, Math.max(1, Number(globalTrailingValue) || 50))}% → SL verrouillé à +
                          {(100 * (1 - Math.min(95, Math.max(1, Number(globalTrailingValue) || 50)) / 100)).toFixed(1)}{' '}
                          pips
                        </>
                      ) : (
                        <>
                          Aperçu : si pic = +100 pips et distance {Math.max(0.5, Number(globalTrailingValue) || 15)} pips
                          → SL verrouillé à +
                          {(100 - Math.max(0.5, Number(globalTrailingValue) || 15)).toFixed(1)} pips
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Expiration automatique des ordres en attente (Limit / Stop)
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Annule automatiquement les ordres Limit et Stop non exécutés dépassant ce délai sur le compte Maître et tous les sous-comptes clients.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={globalPendingExpiryEnabled}
                    onChange={(e) => setGlobalPendingExpiryEnabled(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                  />
                  Activer l’expiration
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-xl">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Durée maximale
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    max={
                      globalPendingExpiryUnit === 'days'
                        ? 365
                        : globalPendingExpiryUnit === 'hours'
                          ? 8760
                          : 525600
                    }
                    value={globalPendingExpiryValue}
                    onChange={(e) => setGlobalPendingExpiryValue(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Unité
                  </label>
                  <select
                    value={globalPendingExpiryUnit}
                    onChange={(e) => {
                      const val = e.target.value;
                      setGlobalPendingExpiryUnit(
                        val === 'minutes' || val === 'days' ? val : 'hours'
                      );
                    }}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  >
                    <option value="minutes">Minutes</option>
                    <option value="hours">Heures</option>
                    <option value="days">Jours</option>
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Portée : Maître &amp; tous les sous-comptes
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Drawdown journalier global par défaut (%)
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Appliqué automatiquement aux sous-comptes clients sans règle propre uniquement si le compte Maître est hors ligne ou sans drawdown configuré.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={globalDdEnabled}
                    onChange={(e) => setGlobalDdEnabled(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600 text-red-600"
                  />
                  Activer le drawdown de secours
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-xl">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Perte max / jour (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="100"
                    value={globalDdPercent}
                    onChange={(e) => setGlobalDdPercent(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Action à l’atteinte
                  </label>
                  <select
                    value={globalDdAction}
                    onChange={(e) => setGlobalDdAction(e.target.value as DailyProfitLimitAction)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  >
                    <option value="close_and_block">Tout fermer &amp; bloquer</option>
                    <option value="block_only">Bloquer nouveaux ordres</option>
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {globalProtection?.drawdown_fallback_reason || 'Base : solde début de jour UTC'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Base drawdown : solde début de journée UTC (PnL réalisé + flottant) · Expiration globale active uniquement sur les ordres Limit/Stop en attente.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setGlobalPanelOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Fermer
                </button>
                <button
                  type="submit"
                  disabled={globalSaving}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white whitespace-nowrap"
                >
                  {globalSaving ? 'Enregistrement...' : 'Enregistrer la protection globale'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/60 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Compte & Serveur</th>
                <th className="py-3 px-3 text-right">Solde Détecté</th>
                <th className="py-3 px-3 text-right">Equity Détectée</th>
                <th className="py-3 px-3 text-right">Part MAM / Pos.</th>
                <th className="py-3 px-3">Statut EA MT5</th>
                <th className="py-3 px-3">Copy & Telegram</th>
                <th className="py-3 px-3">Allocation & Risque</th>
                <th className="py-3 px-3">Profit Jour & Protection</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {accounts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    Aucun compte MT5 configuré. Ajoutez votre Compte Maître et vos Comptes Clients.
                  </td>
                </tr>
              ) : (
                accounts.map((acc) => {
                  const mamShare =
                    acc.role === 'client' && acc.balance_synced && totalClientAum > 0
                      ? (acc.equity / totalClientAum) * 100
                      : null;

                  return (
                    <tr key={acc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-semibold uppercase tracking-wide ${
                              acc.role === 'master'
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {acc.role === 'master' ? 'Maître' : 'Client'}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {acc.label}
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          Login {acc.login} · {acc.server} · 1:{acc.leverage}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {acc.balance_synced ? (
                          formatMoney(acc.balance, acc.currency)
                        ) : (
                          <span className="text-amber-600 dark:text-amber-400 text-[11px]">
                            En attente EA
                          </span>
                        )}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono font-semibold tabular-nums ${
                          !acc.balance_synced
                            ? 'text-amber-600 dark:text-amber-400'
                            : acc.equity > acc.balance
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : acc.equity < acc.balance
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {acc.balance_synced ? (
                          formatMoney(acc.equity, acc.currency)
                        ) : (
                          <span className="text-[11px] font-normal">Non synchronisé</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        <div>
                          {mamShare !== null ? `${mamShare.toFixed(1)}% AUM` : acc.role === 'master' ? 'Émetteur' : '—'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {acc.open_positions} ouv. / {acc.pending_orders} att.
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {(() => {
                          const validityInfo = formatBridgeTokenValidity(acc);
                          return (
                            <div className="space-y-0.5">
                              {!acc.balance_synced ? (
                                <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-medium">
                                  <Radio className="w-3.5 h-3.5" />
                                  Attente Heartbeat
                                </span>
                              ) : acc.mt5_open ? (
                                <div>
                                  <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    MT5 Ouvert
                                  </span>
                                  <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                                    Ping {formatTime(acc.last_heartbeat_at)}
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400 font-medium">
                                    <XCircle className="w-3.5 h-3.5" />
                                    MT5 Fermé
                                  </span>
                                  <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                                    Dernier {formatTime(acc.last_heartbeat_at)}
                                  </div>
                                </div>
                              )}
                              {(acc.public_ip || acc.local_ip) && (
                                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono tabular-nums">
                                  {acc.public_ip && (
                                    <span
                                      className="text-blue-600 dark:text-blue-400"
                                      title={
                                        acc.public_ip_updated_at
                                          ? `IP publique MT5 · MAJ ${formatTime(acc.public_ip_updated_at)}`
                                          : 'IP publique MT5'
                                      }
                                    >
                                      IP {acc.public_ip}
                                    </span>
                                  )}
                                  {acc.local_ip && (
                                    <span
                                      className="text-emerald-600 dark:text-emerald-400"
                                      title={
                                        acc.local_relay_url
                                          ? `IP locale LAN · Relais ${acc.local_relay_url}`
                                          : 'IP locale LAN'
                                      }
                                    >
                                      LAN {acc.local_ip}
                                    </span>
                                  )}
                                  {acc.role !== 'master' && acc.sync_route && (
                                    <span
                                      className={
                                        acc.sync_route === 'LAN'
                                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                          : 'text-slate-500 dark:text-slate-400 font-semibold'
                                      }
                                    >
                                      [{acc.sync_route}]
                                    </span>
                                  )}
                                </div>
                              )}
                              <div className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums">
                                <span
                                  className={
                                    validityInfo.expired
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : validityInfo.soon
                                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                                        : 'text-slate-500 dark:text-slate-400'
                                  }
                                >
                                  {validityInfo.label}
                                </span>
                                {validityInfo.expired && canManage && (
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(acc)}
                                    className="text-blue-600 dark:text-blue-400 underline hover:no-underline font-sans"
                                  >
                                    Renouveler
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-3">
                        {acc.role === 'master' ? (
                          <div className="space-y-1">
                            <div className="text-slate-400 text-[11px]">Source Maître</div>
                            <div>
                              <button
                                type="button"
                                disabled={!canDelete}
                                onClick={() => handleToggleTelegram(acc)}
                                title="Autoriser ou bloquer l’exécution des signaux Telegram sur ce compte Maître"
                                className={`text-[10px] font-mono whitespace-nowrap hover:underline ${
                                  acc.telegram_enabled
                                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                    : 'text-amber-600 dark:text-amber-400 font-medium'
                                }`}
                              >
                                {acc.telegram_enabled ? 'Telegram : Actif' : 'Telegram : Exclu'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <button
                              type="button"
                              disabled={!canDelete}
                              onClick={() => handleToggleCopy(acc.id)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap ${
                                acc.copy_enabled
                                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                  : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              <Power className="w-3 h-3" />
                              {acc.copy_enabled ? 'Actif' : 'Pause'}
                            </button>
                            <div>
                              <button
                                type="button"
                                disabled={!canDelete}
                                onClick={() => handleToggleDirectCopy(acc.id)}
                                title="Inclure automatiquement ce sous-compte pour les ordres ouverts directement sur MT5 Maître"
                                className={`text-[10px] font-mono whitespace-nowrap hover:underline ${
                                  acc.direct_copy_selected
                                    ? 'text-blue-600 dark:text-blue-400 font-medium'
                                    : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                {acc.direct_copy_selected ? 'Direct MT5 : Actif' : 'Direct MT5 : Exclu'}
                              </button>
                            </div>
                            <div>
                              <button
                                type="button"
                                disabled={!canDelete}
                                onClick={() => handleToggleTelegram(acc)}
                                title="Exclure ou autoriser ce sous-compte pour les ordres issus des signaux Telegram uniquement"
                                className={`text-[10px] font-mono whitespace-nowrap hover:underline ${
                                  acc.telegram_enabled
                                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                    : 'text-amber-600 dark:text-amber-400 font-medium'
                                }`}
                              >
                                {acc.telegram_enabled ? 'Telegram : Actif' : 'Telegram : Exclu'}
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-800 dark:text-slate-200 font-medium">
                          {LOT_MODE_LABELS[acc.lot_mode]}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          Facteur {acc.investor_risk_level.toFixed(2)}x · Max {acc.max_lot} · {acc.risk_basis === 'equity' ? 'Equity' : 'Solde'}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {(() => {
                          const pnlToday = Number(acc.daily_pnl_today ?? 0);
                          const hasLimit = Boolean(acc.daily_profit_limit_enabled && (acc.daily_profit_limit_value ?? 0) > 0);
                          const targetAmt = acc.daily_profit_target_amount;
                          const isLocked = Boolean(acc.daily_limit_locked);
                          const bypassedToday =
                            Boolean(acc.daily_lock_bypass_date) &&
                            acc.daily_lock_bypass_date === acc.daily_tracking_date;

                          return (
                            <div className="space-y-0.5">
                              <div className="font-mono text-[11px] tabular-nums">
                                <span
                                  className={
                                    pnlToday > 0
                                      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                      : pnlToday < 0
                                        ? 'text-red-600 dark:text-red-400 font-semibold'
                                        : 'text-slate-600 dark:text-slate-300'
                                  }
                                >
                                  Jour {pnlToday >= 0 ? '+' : ''}
                                  {formatMoney(pnlToday, acc.currency)}
                                </span>
                                {hasLimit && (
                                  <span className="text-slate-400">
                                    {' / '}
                                    {targetAmt !== null && targetAmt !== undefined
                                      ? `+${formatMoney(targetAmt, acc.currency)}`
                                      : `+${acc.daily_profit_limit_value}%`}
                                  </span>
                                )}
                              </div>

                              {isLocked ? (
                                <div className="flex items-center gap-1.5 text-[10px]">
                                  <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                                    <Lock className="w-3 h-3" />
                                    Objectif atteint · Bloqué
                                  </span>
                                  {canManage && (
                                    <button
                                      type="button"
                                      disabled={unlockingId === acc.id}
                                      onClick={() => handleUnlockDailyLimit(acc)}
                                      className="text-blue-600 dark:text-blue-400 underline hover:no-underline disabled:opacity-50"
                                    >
                                      {unlockingId === acc.id ? 'Déblocage...' : 'Débloquer'}
                                    </button>
                                  )}
                                </div>
                              ) : hasLimit ? (
                                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums flex items-center gap-1">
                                  {bypassedToday ? (
                                    <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-sans">
                                      <Unlock className="w-3 h-3" />
                                      Débloqué ce jour
                                    </span>
                                  ) : (
                                    <span>
                                      {acc.daily_profit_limit_mode === 'percent'
                                        ? `${acc.daily_profit_limit_value}%`
                                        : formatMoney(acc.daily_profit_limit_value || 0, acc.currency)}{' '}
                                      · {acc.daily_profit_limit_action === 'block_only' ? 'Bloquer' : 'Fermer & bloquer'}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <div className="text-[10px] text-slate-400">Sans plafond profit</div>
                              )}

                              {(() => {
                                const ddSource = acc.daily_drawdown_source || 'none';
                                const ddLimitPct = Number(acc.effective_daily_drawdown_percent ?? 0);
                                const ddCurPct = Number(acc.daily_drawdown_current_pct ?? 0);
                                const ddLocked = Boolean(acc.daily_drawdown_locked);
                                const ddBypassed =
                                  Boolean(acc.daily_drawdown_bypass_date) &&
                                  acc.daily_drawdown_bypass_date === acc.daily_tracking_date;
                                if (ddSource === 'none' || ddLimitPct <= 0) return null;
                                const nearLimit = !ddLocked && ddCurPct >= ddLimitPct * 0.7;
                                return (
                                  <div className="pt-0.5 space-y-0.5">
                                    <div className="text-[10px] font-mono tabular-nums flex items-center gap-1.5">
                                      <span
                                        className={
                                          ddLocked
                                            ? 'text-red-600 dark:text-red-400 font-semibold'
                                            : nearLimit
                                              ? 'text-amber-600 dark:text-amber-400 font-medium'
                                              : 'text-slate-500 dark:text-slate-400'
                                        }
                                      >
                                        DD -{ddCurPct.toFixed(2)}% / -{ddLimitPct.toFixed(2)}%
                                        {ddSource === 'global_inherited'
                                          ? ' · Global'
                                          : ddSource === 'global_fallback'
                                            ? ' · Secours'
                                            : ' · Manuel'}
                                      </span>
                                    </div>
                                    {ddLocked ? (
                                      <div className="flex items-center gap-1.5 text-[10px]">
                                        <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400">
                                          <Lock className="w-3 h-3" />
                                          Drawdown atteint · Bloqué
                                        </span>
                                        {canManage && (
                                          <button
                                            type="button"
                                            disabled={unlockingDdId === acc.id}
                                            onClick={() => handleUnlockDailyDrawdown(acc)}
                                            className="text-blue-600 dark:text-blue-400 underline hover:no-underline disabled:opacity-50"
                                          >
                                            {unlockingDdId === acc.id ? 'Déblocage...' : 'Débloquer'}
                                          </button>
                                        )}
                                      </div>
                                    ) : ddBypassed ? (
                                      <div className="text-[10px] text-blue-600 dark:text-blue-400 inline-flex items-center gap-1">
                                        <Unlock className="w-3 h-3" />
                                        DD débloqué ce jour
                                      </div>
                                    ) : null}
                                  </div>
                                );
                              })()}

                              {acc.role === 'master' &&
                                (acc.master_be_enabled || acc.master_trailing_enabled) && (
                                  <div className="text-[10px] font-mono text-blue-600 dark:text-blue-400 tabular-nums flex items-center gap-1 pt-0.5">
                                    <ShieldCheck className="w-3 h-3 shrink-0" />
                                    <span>
                                      {acc.master_be_enabled
                                        ? `BE ${acc.master_be_trigger_value}${acc.master_be_trigger_mode === 'percent' ? '%' : 'p'}(+${acc.master_be_offset_pips}p)`
                                        : ''}
                                      {acc.master_be_enabled && acc.master_trailing_enabled ? ' · ' : ''}
                                      {acc.master_trailing_enabled
                                        ? `Trail min ${acc.master_trailing_activation_value}${acc.master_trailing_activation_mode === 'percent' ? '%' : 'p'}→${acc.master_trailing_value}${acc.master_trailing_mode === 'percent' ? '%' : 'p'}`
                                        : ''}
                                    </span>
                                  </div>
                                )}

                              {acc.role === 'client' && (
                                <label
                                  title="Appliquer le BE & Trailing global de secours si le compte Maître ou sa position se ferme"
                                  className={`inline-flex items-center gap-1.5 text-[10px] pt-0.5 select-none ${
                                    !canDelete || togglingFallbackId === acc.id
                                      ? 'opacity-60 cursor-not-allowed'
                                      : 'cursor-pointer'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={acc.global_fallback_enabled ?? true}
                                    disabled={!canDelete || togglingFallbackId === acc.id}
                                    onChange={() => handleToggleGlobalFallback(acc)}
                                    className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                                  />
                                  <span
                                    className={
                                      (acc.global_fallback_enabled ?? true)
                                        ? 'text-blue-600 dark:text-blue-400 font-medium'
                                        : 'text-slate-400 dark:text-slate-500'
                                    }
                                  >
                                    {togglingFallbackId === acc.id
                                      ? 'Mise à jour...'
                                      : 'Secours global BE/Trail'}
                                  </span>
                                </label>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setJournalAccount(acc)}
                            title="Journal de trading & courbe d’évolution"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <BookOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                            Journal
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownloadReadyEa(acc)}
                            title="Télécharger l’EA .mq5 déjà configuré (URL + jeton + login)"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-emerald-200 dark:border-emerald-800/80 text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-950/60"
                          >
                            <Download className="w-3.5 h-3.5" />
                            EA .mq5
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenBridge(acc.id)}
                            title="Configurer & Moniteur Bridge MT5"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Cpu className="w-3.5 h-3.5" />
                            Bridge
                          </button>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleRotateToken(acc)}
                                title="Régénérer jeton Bridge"
                                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(acc)}
                                title="Modifier le compte"
                                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDelete(acc)}
                              title="Supprimer le compte"
                              className="p-1.5 rounded-md border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Account Modal (Auto-detected balance via EA MQL5) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div>
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                {editing
                  ? `Modifier : ${editing.label}`
                  : role === 'master'
                    ? 'Ajouter un Compte Maître MT5'
                    : 'Ajouter un Compte Client MT5'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Le solde, l’equity et la devise seront détectés automatiquement dès la connexion de l’Expert Advisor MQL5.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nom du compte
                </label>
                <input
                  type="text"
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Ex. Compte Client #1"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Serveur Broker MT5
                </label>
                <input
                  type="text"
                  required
                  value={server}
                  onChange={(e) => setServer(e.target.value)}
                  placeholder="Ex. ICMarketsSC-MT5"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Login MT5
                </label>
                <input
                  type="text"
                  required
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  placeholder="50129481"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Mot de passe MT5 {editing && '(laisser vide si inchangé)'}
                </label>
                <input
                  type="password"
                  required={!editing}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Mode d’allocation des lots
                </label>
                <select
                  value={lotMode}
                  onChange={(e) => setLotMode(e.target.value as LotMode)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="proportional">MAM Proportionnel au capital</option>
                  <option value="risk_percent">Pourcentage de risque % (SL)</option>
                  <option value="multiplier">Multiplicateur</option>
                  <option value="fixed">Lot fixe</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Base de calcul MAM
                </label>
                <select
                  value={riskBasis}
                  onChange={(e) => setRiskBasis(e.target.value as RiskBasis)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="equity">Equity en temps réel</option>
                  <option value="balance">Solde du compte</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lotMode === 'risk_percent'
                    ? 'Risque (%)'
                    : lotMode === 'fixed'
                      ? 'Lot fixe'
                      : 'Facteur base'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={lotValue}
                  onChange={(e) => setLotValue(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Facteur risque
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="5.0"
                  value={investorRiskLevel}
                  onChange={(e) => setInvestorRiskLevel(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Lot max
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={maxLot}
                  onChange={(e) => setMaxLot(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Validité du jeton Bridge EA
                </span>
                {editing && (
                  <span className="text-[10px] font-mono text-slate-400">
                    {formatBridgeTokenValidity(editing).label}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['unlimited', 'Lié abonnement'],
                    ['days', 'Durée (jours)'],
                    ['date', 'Date précise'],
                  ] as const
                ).map(([mKey, mLabel]) => (
                  <button
                    key={mKey}
                    type="button"
                    onClick={() => setValidityMode(mKey)}
                    className={`px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                      validityMode === mKey
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {mLabel}
                  </button>
                ))}
              </div>

              {validityMode === 'days' && (
                <div className="flex flex-wrap items-center gap-2">
                  {[7, 30, 90].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setValidityDays(String(preset))}
                      className={`px-2.5 py-1 text-[11px] font-mono rounded border ${
                        Number(validityDays) === preset
                          ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {preset}j
                    </button>
                  ))}
                  <div className="flex items-center gap-1.5 ml-auto">
                    <input
                      type="number"
                      min="1"
                      max="3650"
                      required
                      value={validityDays}
                      onChange={(e) => setValidityDays(e.target.value)}
                      className="w-20 px-2.5 py-1 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    />
                    <span className="text-[11px] text-slate-500">jours</span>
                  </div>
                </div>
              )}

              {validityMode === 'date' && (
                <div>
                  <input
                    type="datetime-local"
                    required
                    value={validityExpiresAt}
                    onChange={(e) => setValidityExpiresAt(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                  />
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {validityMode === 'unlimited'
                  ? 'Le jeton Bridge reste valide tant que l’abonnement du propriétaire est actif (ou jusqu’à rotation manuelle).'
                  : 'À expiration manuelle ou fin d’abonnement, l’EA est automatiquement bloqué jusqu’au renouvellement.'}
              </p>
            </div>

            {/* Daily Profit Limit (Per Account: Master & Client) */}
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-3">
              <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
                <div>
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Profit max journalier (Protection journalière)
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    Cumul réalisé du jour + flottant ouvert. Réinitialisation automatique à minuit UTC.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={dailyLimitEnabled}
                  onChange={(e) => setDailyLimitEnabled(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                />
              </label>

              {dailyLimitEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Unité du seuil
                    </label>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          ['amount', editing?.currency || 'USD'],
                          ['percent', '% Solde'],
                        ] as const
                      ).map(([mKey, mLabel]) => (
                        <button
                          key={mKey}
                          type="button"
                          onClick={() => setDailyLimitMode(mKey)}
                          className={`px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                            dailyLimitMode === mKey
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {mLabel}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Objectif max ({dailyLimitMode === 'percent' ? '%' : editing?.currency || 'USD'})
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      max={dailyLimitMode === 'percent' ? 1000 : undefined}
                      required={dailyLimitEnabled}
                      value={dailyLimitValue}
                      onChange={(e) => setDailyLimitValue(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Action à l’atteinte
                    </label>
                    <select
                      value={dailyLimitAction}
                      onChange={(e) => setDailyLimitAction(e.target.value as DailyProfitLimitAction)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    >
                      <option value="close_and_block">Tout fermer & bloquer</option>
                      <option value="block_only">Bloquer nouveaux ordres</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Daily Drawdown Limit (%) — Inherit Global / Manual / Disabled */}
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-3">
              <div className="space-y-1">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 block">
                  Drawdown journalier maximal (%)
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Calculé sur le solde de référence début de journée UTC (PnL réalisé + flottant).
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['inherit_global', 'Hérité globale'],
                    ['manual', 'Manuel'],
                    ['disabled', 'Désactivé'],
                  ] as const
                ).map(([mKey, mLabel]) => (
                  <button
                    key={mKey}
                    type="button"
                    onClick={() => setDailyDdMode(mKey)}
                    className={`px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                      dailyDdMode === mKey
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {mLabel}
                  </button>
                ))}
              </div>

              {dailyDdMode === 'inherit_global' && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {globalProtection?.global_daily_drawdown_enabled &&
                    (globalProtection.global_daily_drawdown_percent ?? 0) > 0 ? (
                      <>
                        Limite héritée :{' '}
                        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          -{Number(globalProtection.global_daily_drawdown_percent).toFixed(2)}%
                        </span>{' '}
                        ·{' '}
                        {globalProtection.global_daily_drawdown_action === 'block_only'
                          ? 'Bloquer nouveaux ordres'
                          : 'Tout fermer & bloquer'}
                      </>
                    ) : (
                      'Aucun drawdown global actif pour le moment (héritera dès activation).'
                    )}
                  </span>
                </div>
              )}

              {dailyDdMode === 'manual' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Perte maximale / jour (%)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      max="100"
                      required={dailyDdMode === 'manual'}
                      value={dailyDdPercent}
                      onChange={(e) => setDailyDdPercent(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Action à l’atteinte
                    </label>
                    <select
                      value={dailyDdAction}
                      onChange={(e) => setDailyDdAction(e.target.value as DailyProfitLimitAction)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    >
                      <option value="close_and_block">Tout fermer &amp; bloquer</option>
                      <option value="block_only">Bloquer nouveaux ordres</option>
                    </select>
                  </div>
                </div>
              )}

              {dailyDdMode === 'disabled' && (
                <p className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                  Aucune limite de drawdown journalier ne sera appliquée sur ce compte (la règle globale est ignorée).
                </p>
              )}
            </div>

            {/* Master Break-Even & Trailing Stop (Propagated to Client Sub-Accounts) */}
            {role === 'master' && (
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-3">
                <div>
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Protection Maître : Break-Even & Trailing Suiveur
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    Appliqués sur les positions ouvertes du Maître puis propagés automatiquement à tous les sous-comptes clients.
                  </span>
                </div>

                {/* Break-Even */}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                      Break-Even (BE) automatique
                    </span>
                    <input
                      type="checkbox"
                      checked={masterBeEnabled}
                      onChange={(e) => setMasterBeEnabled(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                    />
                  </label>
                  {masterBeEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Seuil d’activation
                        </label>
                        <div className="grid grid-cols-2 gap-1">
                          {(
                            [
                              ['pips', 'Pips'],
                              ['percent', '% Solde'],
                            ] as const
                          ).map(([mKey, mLabel]) => (
                            <button
                              key={mKey}
                              type="button"
                              onClick={() => setMasterBeTriggerMode(mKey)}
                              className={`px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                                masterBeTriggerMode === mKey
                                  ? 'bg-blue-600 border-blue-600 text-white'
                                  : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {mLabel}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Minimum ({masterBeTriggerMode === 'percent' ? '%' : 'pips'})
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min="0.1"
                          required={masterBeEnabled}
                          value={masterBeTriggerValue}
                          onChange={(e) => setMasterBeTriggerValue(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Décalage SL (+pips)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={masterBeOffsetPips}
                          onChange={(e) => setMasterBeOffsetPips(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Trailing Suiveur */}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                      Trailing suiveur automatique
                    </span>
                    <input
                      type="checkbox"
                      checked={masterTrailingEnabled}
                      onChange={(e) => setMasterTrailingEnabled(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                    />
                  </label>
                  {masterTrailingEnabled && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Minimum pour activer le trailing
                          </label>
                          <div className="flex items-center gap-1.5">
                            <select
                              value={masterTrailingActMode}
                              onChange={(e) =>
                                setMasterTrailingActMode(e.target.value as MasterBeTriggerMode)
                              }
                              className="px-2 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                            >
                              <option value="pips">Pips</option>
                              <option value="percent">% Solde</option>
                            </select>
                            <input
                              type="number"
                              step="0.1"
                              min="0.1"
                              required={masterTrailingEnabled}
                              value={masterTrailingActValue}
                              onChange={(e) => setMasterTrailingActValue(e.target.value)}
                              className="flex-1 px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Mode de suivi
                          </label>
                          <div className="flex items-center gap-1.5">
                            <select
                              value={masterTrailingMode}
                              onChange={(e) => setMasterTrailingMode(e.target.value as MasterTrailingMode)}
                              className="px-2 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                            >
                              <option value="percent">% du profit (pic)</option>
                              <option value="pips">Distance (pips)</option>
                            </select>
                            <input
                              type="number"
                              step={masterTrailingMode === 'percent' ? '1' : '0.5'}
                              min={masterTrailingMode === 'percent' ? '1' : '0.5'}
                              max={masterTrailingMode === 'percent' ? '95' : undefined}
                              required={masterTrailingEnabled}
                              value={masterTrailingValue}
                              onChange={(e) => setMasterTrailingValue(e.target.value)}
                              className="w-20 px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                            />
                          </div>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {masterTrailingMode === 'percent'
                          ? (() => {
                              const pct = Math.min(95, Math.max(1, Number(masterTrailingValue) || 50));
                              const locked = (100 * (1 - pct / 100)).toFixed(0);
                              return `Ex. à +100 pips de pic avec ${pct}% : le SL protège +${locked} pips (clôture si retour de ${pct}%).`;
                            })()
                          : `Ex. à +100 pips de pic avec ${Number(masterTrailingValue) || 15}p : le SL suit à +${Math.max(0, 100 - (Number(masterTrailingValue) || 15)).toFixed(1)} pips.`}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={telegramEnabled}
                onChange={(e) => setTelegramEnabled(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-blue-600"
              />
              <span>
                Autoriser l’utilisation des signaux Telegram sur ce compte
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Si décoché, ce compte est exclu uniquement des ordres issus de Telegram (sans affecter le copy trading MT5 direct ni la Console Maître).
                </span>
              </span>
            </label>

            {role === 'client' && (
              <>
                <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={directCopySelected}
                    onChange={(e) => setDirectCopySelected(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                  />
                  <span>
                    Recevoir automatiquement les ordres directs ouverts depuis MT5 Maître (marché et attente)
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={globalFallbackEnabled}
                    onChange={(e) => setGlobalFallbackEnabled(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-blue-600"
                  />
                  <span>
                    Appliquer la protection globale de secours (BE & Trailing)
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                      Protège automatiquement les positions encore ouvertes sur ce sous-compte si le compte Maître ou sa position se ferme.
                    </span>
                  </span>
                </label>
              </>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
              >
                {saving ? 'Enregistrement...' : editing ? 'Mettre à jour' : 'Créer et générer le jeton Bridge'}
              </button>
            </div>
          </form>
        </div>
      )}

      {journalAccount && (
        <AccountJournalModal
          account={journalAccount}
          user={user}
          onClose={() => setJournalAccount(null)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
