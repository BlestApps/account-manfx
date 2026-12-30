import React, { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Download,
  Globe,
  KeyRound,
  Laptop,
  Radio,
  Server,
} from 'lucide-react';
import { api, copyToClipboard, formatTime, getApiBaseUrl } from '../lib/api';
import type {
  AuthUser,
  BridgeDiagnosticEvent,
  BridgeTokenValidityMode,
  LanNetworkInfo,
  Mt5Account,
} from '../types';

function isPrivateLanHostname(hostname: string): boolean {
  if (!hostname) return false;
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' || h.endsWith('.local')) {
    return true;
  }
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

type BridgeMode = 'local' | 'hosting';
type RotateValidityPreset = 'keep' | 'unlimited' | '7' | '30' | '90';

function parseTokenExpiryMs(isoOrSql: string | null | undefined): number | null {
  if (!isoOrSql) return null;
  const normalized = isoOrSql.includes('T')
    ? isoOrSql.endsWith('Z') || isoOrSql.includes('+')
      ? isoOrSql
      : `${isoOrSql}Z`
    : `${isoOrSql.replace(' ', 'T')}Z`;
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? null : ms;
}

function getTokenValidityMeta(acc: Mt5Account | null): {
  text: string;
  expired: boolean;
} {
  if (!acc || acc.bridge_token_validity_mode === 'unlimited' || !acc.bridge_token_expires_at) {
    return { text: 'Validité : Illimitée', expired: false };
  }
  const ms = parseTokenExpiryMs(acc.bridge_token_expires_at);
  if (ms === null) return { text: 'Validité : Illimitée', expired: false };
  const dateStr = new Date(ms).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  });
  if (ms <= Date.now()) {
    return { text: `Jeton expiré le ${dateStr}`, expired: true };
  }
  const days = Math.ceil((ms - Date.now()) / 86_400_000);
  return { text: `Expire dans ${days}j (${dateStr})`, expired: false };
}

interface LocalRelayScriptsResponse {
  ps1Content: string;
  batContent: string;
  windowsStartBat: string;
  port: number;
}

interface BridgeSimulatorViewProps {
  user: AuthUser;
  accounts: Mt5Account[];
  selectedAccountId: number | null;
  onSelectAccount: (id: number) => void;
  sessionTokens: Record<number, string>;
  onTokenRevealed: (accountId: number, token: string) => void;
  bridgeDiagnostics: BridgeDiagnosticEvent[];
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

function triggerTextDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const BridgeSimulatorView: React.FC<BridgeSimulatorViewProps> = ({
  user,
  accounts,
  selectedAccountId,
  onSelectAccount,
  sessionTokens,
  onTokenRevealed,
  bridgeDiagnostics,
  onRefresh,
  onNotify,
}) => {
  const canOperate =
    user.role === 'super_admin' || user.role === 'master_trader' || user.role === 'operator';
  const activeId = selectedAccountId ?? accounts[0]?.id ?? null;
  const activeAccount = accounts.find((a) => a.id === activeId) || null;

  const currentHostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const currentPort = typeof window !== 'undefined' && window.location.port ? window.location.port : '3000';
  const isDirectLoopback = currentHostname === 'localhost' || currentHostname === '127.0.0.1';
  const isPrivateLanHost = isPrivateLanHostname(currentHostname);
  const isLocalBrowser = isDirectLoopback || isPrivateLanHost;
  const isAiStudioDev = currentHostname.includes('ais-dev-');

  const localServerDefault =
    isPrivateLanHost && !isDirectLoopback
      ? `http://${currentHostname}:${currentPort}`
      : `http://127.0.0.1:${isLocalBrowser ? currentPort : '3000'}`;
  const configuredBackendUrl = getApiBaseUrl();
  const isVercelHost = currentHostname.toLowerCase().endsWith('.vercel.app');
  const hostingDefault = configuredBackendUrl
    ? configuredBackendUrl
    : !isLocalBrowser && !isAiStudioDev && !isVercelHost && currentOrigin
      ? currentOrigin
      : '';

  const [mode, setMode] = useState<BridgeMode>(() => (isLocalBrowser ? 'local' : 'hosting'));

  const [hostingUrl, setHostingUrl] = useState<string>(hostingDefault);
  const [serverUrl, setServerUrl] = useState<string>(() =>
    isLocalBrowser ? localServerDefault : hostingDefault
  );

  const [eaCode, setEaCode] = useState('');
  const [checklist, setChecklist] = useState<string[]>([]);
  const [tokenInjected, setTokenInjected] = useState(false);
  const [needsTokenRotation, setNeedsTokenRotation] = useState(false);
  const [effectiveServerUrl, setEffectiveServerUrl] = useState<string>('');
  const [tokenCheck, setTokenCheck] = useState<{
    tokenPrefix: string;
    hashPresent: boolean;
    encDecryptsAndMatches: boolean;
    duplicateLoginCount: number;
    duplicateLabels: string[];
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [loadingCode, setLoadingCode] = useState(false);
  const [downloadingScript, setDownloadingScript] = useState(false);
  const [lanInfo, setLanInfo] = useState<LanNetworkInfo | null>(null);
  const [copiedLanUrl, setCopiedLanUrl] = useState<string | null>(null);

  // Heartbeat diagnostic payload state
  const [diagBalance, setDiagBalance] = useState('15000');
  const [diagEquity, setDiagEquity] = useState('15240');
  const [diagMarginFree, setDiagMarginFree] = useState('14500');
  const [diagLeverage, setDiagLeverage] = useState('100');
  const [diagCurrency, setDiagCurrency] = useState('USD');
  const [sendingDiag, setSendingDiag] = useState(false);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [rotatePreset, setRotatePreset] = useState<RotateValidityPreset>('keep');

  const activeValidity = getTokenValidityMeta(activeAccount);

  const handleSelectMode = (nextMode: BridgeMode) => {
    setMode(nextMode);
    if (nextMode === 'local') {
      setServerUrl(localServerDefault);
    } else {
      setServerUrl(hostingUrl);
    }
  };

  const handleRotateAndInject = async (overridePreset?: RotateValidityPreset) => {
    if (!activeId) return;
    const chosen = overridePreset ?? rotatePreset;
    setRotatingToken(true);
    try {
      const payload: {
        bridge_token_validity_mode?: BridgeTokenValidityMode;
        bridge_token_validity_days?: number | null;
      } = {};
      if (chosen === 'unlimited') {
        payload.bridge_token_validity_mode = 'unlimited';
        payload.bridge_token_validity_days = null;
      } else if (chosen === '7' || chosen === '30' || chosen === '90') {
        payload.bridge_token_validity_mode = 'days';
        payload.bridge_token_validity_days = Number(chosen);
      }

      const res = await api.request<{ bridgeToken: string }>(`/api/accounts/${activeId}/rotate-token`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setEaCode('');
      onTokenRevealed(activeId, res.bridgeToken);
      onNotify('Nouveau jeton généré et injecté automatiquement dans le code MQL5 v4.33.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur régénération jeton.', 'error');
    } finally {
      setRotatingToken(false);
    }
  };

  const cachedToken = activeId ? sessionTokens[activeId] || '' : '';

  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    setLoadingCode(true);
    setEaCode('');
    const params = new URLSearchParams();
    if (serverUrl.trim()) params.set('serverUrl', serverUrl.trim());
    if (cachedToken) params.set('token', cachedToken);

    api
      .request<{
        code: string;
        serverUrl?: string;
        checklist: string[];
        tokenInjected?: boolean;
        needsTokenRotation?: boolean;
      }>(`/api/bridge/ea-code/${activeId}?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        setEaCode(res.code || '');
        if (res.serverUrl) {
          setEffectiveServerUrl(res.serverUrl);
        }
        setChecklist(Array.isArray(res.checklist) ? res.checklist : []);
        setTokenInjected(Boolean(res.tokenInjected));
        setNeedsTokenRotation(Boolean(res.needsTokenRotation));
      })
      .catch((err) => {
        if (!cancelled) onNotify(err.message, 'error');
      })
      .finally(() => {
        if (!cancelled) setLoadingCode(false);
      });

    api
      .request<{
        tokenPrefix: string;
        hashPresent: boolean;
        encDecryptsAndMatches: boolean;
        duplicateLoginCount: number;
        duplicateLabels: string[];
      }>(`/api/bridge/token-check/${activeId}`)
      .then((res) => {
        if (!cancelled) setTokenCheck(res);
      })
      .catch(() => {
        if (!cancelled) setTokenCheck(null);
      });

    return () => {
      cancelled = true;
    };
  }, [activeId, serverUrl, cachedToken, onNotify]);

  useEffect(() => {
    if (activeAccount && activeAccount.balance_synced) {
      setDiagBalance(String(activeAccount.balance));
      setDiagEquity(String(activeAccount.equity));
      setDiagMarginFree(String(activeAccount.margin_free));
      setDiagLeverage(String(activeAccount.leverage));
      setDiagCurrency(activeAccount.currency);
    }
  }, [activeAccount?.id]);

  useEffect(() => {
    if (!isLocalBrowser) return;
    let active = true;
    api
      .request<LanNetworkInfo>('/api/network/lan-info')
      .then((info) => {
        if (active) setLanInfo(info);
      })
      .catch(() => {
        // Silencieux si non disponible
      });
    return () => {
      active = false;
    };
  }, [isLocalBrowser]);

  const fetchScripts = async (): Promise<LocalRelayScriptsResponse> => {
    const originParam = encodeURIComponent(currentOrigin || 'http://127.0.0.1:3000');
    return api.request<LocalRelayScriptsResponse>(`/api/bridge/local-relay-script?origin=${originParam}`);
  };

  const handleDownloadWindowsStartBat = async () => {
    setDownloadingScript(true);
    try {
      const res = await fetchScripts();
      triggerTextDownload('lancer-local-windows.bat', res.windowsStartBat);
      onNotify('Lanceur local téléchargé (lancer-local-windows.bat).', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur téléchargement lanceur.', 'error');
    } finally {
      setDownloadingScript(false);
    }
  };

  const handleCopyToken = async () => {
    if (!cachedToken) {
      onNotify(
        'Aucun jeton complet en mémoire pour cette session. Cliquez sur « Régénérer & injecter » ou révélez le jeton depuis Comptes MT5.',
        'error'
      );
      return;
    }
    const ok = await copyToClipboard(cachedToken);
    if (ok) {
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
      onNotify('Jeton Bridge copié dans le presse-papiers.', 'success');
    } else {
      onNotify('Copie automatique bloquée par le navigateur.', 'error');
    }
  };

  const handleCopyLanUrl = async (url: string) => {
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopiedLanUrl(url);
      setTimeout(() => setCopiedLanUrl((prev) => (prev === url ? null : prev)), 1800);
      onNotify(`URL réseau local copiée : ${url}`, 'success');
    } else {
      onNotify('Copie automatique bloquée par le navigateur.', 'error');
    }
  };

  const handleCopy = async () => {
    if (!eaCode) return;
    const ok = await copyToClipboard(eaCode);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      onNotify('Code MQL5 copié dans le presse-papiers.', 'success');
    } else {
      onNotify(
        'Copie automatique bloquée par le navigateur : utilisez « Télécharger .mq5 ».',
        'error'
      );
    }
  };

  const handleDownload = () => {
    triggerTextDownload(`AccountManager_Bridge_${activeAccount?.login || 'MT5'}.mq5`, eaCode);
  };

  const handleSendDiagnosticHeartbeat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeId) return;
    setSendingDiag(true);
    try {
      await api.request<{ ok: boolean }>('/api/bridge/test-heartbeat', {
        method: 'POST',
        body: JSON.stringify({
          account_id: activeId,
          balance: Number(diagBalance),
          equity: Number(diagEquity),
          margin_free: Number(diagMarginFree),
          leverage: Number(diagLeverage),
          currency: diagCurrency,
          mt5_open: true,
        }),
      });
      onNotify('Trame heartbeat reçue : Solde et Equity synchronisés.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur diagnostic heartbeat.', 'error');
    } finally {
      setSendingDiag(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: MQL5 Expert Advisor Bridge */}
        <div className="xl:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Connecteur Expert Advisor MQL5 (Détection & Exécution CTrade)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Attachez cet EA sur votre terminal MT5 Maître ou Client pour synchroniser Solde/Equity et exécuter les ordres automatiquement.
              </p>
            </div>
            <select
              value={activeId ?? ''}
              onChange={(e) => onSelectAccount(Number(e.target.value))}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  [{a.role === 'master' ? 'MAÎTRE' : 'CLIENT'}] {a.label} ({a.login})
                </option>
              ))}
            </select>
          </div>

          {/* 2 Explicit Connection Profiles */}
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                <Server className="w-3.5 h-3.5 text-blue-500" />
                Mode de liaison MT5 ↔ Application Web
              </span>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span
                  className={`font-mono tabular-nums ${
                    activeValidity.expired
                      ? 'text-red-600 dark:text-red-400 font-semibold'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {activeValidity.text}
                </span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                {(activeAccount?.public_ip || activeAccount?.local_ip) && (
                  <>
                    <span
                      className="inline-flex items-center gap-1.5 font-mono text-blue-600 dark:text-blue-400 tabular-nums"
                      title={
                        activeAccount.public_ip_updated_at
                          ? `IP publique MT5 · MAJ ${formatTime(activeAccount.public_ip_updated_at)}`
                          : 'IP publique MT5'
                      }
                    >
                      <Globe className="w-3 h-3" />
                      {activeAccount.public_ip ? `IP MT5 : ${activeAccount.public_ip}` : 'IP MT5'}
                      {activeAccount.local_ip && (
                        <span className="text-emerald-600 dark:text-emerald-400">
                          · LAN {activeAccount.local_ip}
                        </span>
                      )}
                      {activeAccount.role !== 'master' && activeAccount.sync_route && (
                        <span className="text-slate-500 dark:text-slate-400">
                          [{activeAccount.sync_route}]
                        </span>
                      )}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                  </>
                )}
                {cachedToken || tokenInjected ? (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                    <KeyRound className="w-3 h-3" />
                    EA clé en main · jeton intégré
                  </span>
                ) : (
                  <span className="text-amber-600 dark:text-amber-400 font-mono">
                    Jeton : {activeAccount?.bridge_token_prefix || '—'}
                  </span>
                )}
                {canOperate && activeId && (
                  <div className="inline-flex flex-wrap items-center gap-1.5">
                    <select
                      value={rotatePreset}
                      onChange={(e) => setRotatePreset(e.target.value as RotateValidityPreset)}
                      aria-label="Validité lors de la régénération du jeton"
                      className="px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200"
                    >
                      <option value="keep">Validité actuelle</option>
                      <option value="unlimited">Illimitée</option>
                      <option value="7">7 jours</option>
                      <option value="30">30 jours</option>
                      <option value="90">90 jours</option>
                    </select>
                    <button
                      type="button"
                      disabled={rotatingToken}
                      onClick={() => handleRotateAndInject()}
                      className="px-2 py-0.5 text-[11px] font-medium rounded border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 whitespace-nowrap"
                    >
                      {rotatingToken ? 'Génération...' : 'Régénérer & injecter'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyToken}
                      title={
                        cachedToken
                          ? 'Copier le jeton complet en mémoire'
                          : 'Cliquez sur « Régénérer & injecter » pour révéler puis copier le jeton'
                      }
                      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border whitespace-nowrap transition-colors ${
                        cachedToken
                          ? 'border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300 bg-blue-50/70 dark:bg-blue-950/30 hover:bg-blue-100 dark:hover:bg-blue-950/60'
                          : 'border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {copiedToken ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedToken ? 'Jeton copié' : 'Copier le jeton'}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {needsTokenRotation && (
              <div className="p-2.5 rounded-lg border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
                <span>
                  Ce compte a été créé avant le stockage chiffré du jeton. Régénérez-le une seule fois pour obtenir un EA .mq5 prêt à l’emploi (valide et réutilisable ensuite).
                </span>
                {canOperate && activeId && (
                  <button
                    type="button"
                    disabled={rotatingToken}
                    onClick={() => handleRotateAndInject()}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded bg-amber-600 hover:bg-amber-700 text-white whitespace-nowrap"
                  >
                    {rotatingToken ? 'Préparation...' : 'Régénérer & préparer l’EA'}
                  </button>
                )}
              </div>
            )}

            {activeValidity.expired && (
              <div className="p-2.5 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-2 text-xs text-red-700 dark:text-red-300">
                <span>
                  Ce jeton Bridge est expiré : l’EA MT5 est bloqué jusqu’à prolongation ou régénération du jeton.
                </span>
                {canOperate && activeId && (
                  <button
                    type="button"
                    disabled={rotatingToken}
                    onClick={() => handleRotateAndInject('30')}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded bg-red-600 hover:bg-red-700 text-white whitespace-nowrap"
                  >
                    Renouveler (30 jours)
                  </button>
                )}
              </div>
            )}

            {/* Mode Segmented Buttons (2 Modes) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleSelectMode('local')}
                className={`flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors ${
                  mode === 'local'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Laptop className="w-3.5 h-3.5 shrink-0" />
                <span>1. Serveur Local PC</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectMode('hosting')}
                className={`flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors ${
                  mode === 'hosting'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <span>2. Hébergeur / VPS</span>
              </button>
            </div>

            {/* Active Mode Details */}
            {mode === 'local' && (
              <div className="space-y-3 pt-1">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Le serveur écoute sur toutes les interfaces (<span className="font-mono">0.0.0.0:{lanInfo?.port || 3000}</span>). Ouvrez{' '}
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    http://127.0.0.1:{lanInfo?.port || 3000}
                  </span>{' '}
                  sur ce PC ou utilisez une adresse LAN ci-dessous depuis un autre appareil ou terminal MT5 du même réseau local.
                </p>

                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      Accès Réseau Local (LAN · même sous-réseau)
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Cliquez sur une adresse pour l’injecter dans l’EA
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {[`http://127.0.0.1:${lanInfo?.port || 3000}`, ...(lanInfo?.lanUrls || [])].map((url) => {
                      const isSelected = serverUrl === url;
                      const isLan = !url.includes('127.0.0.1');
                      return (
                        <div key={url} className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setServerUrl(url)}
                            className={`px-2.5 py-1 text-[11px] font-mono transition-colors whitespace-nowrap ${
                              isSelected
                                ? 'bg-blue-600 text-white font-semibold'
                                : 'bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {isLan ? `LAN · ${url}` : `Ce PC · ${url}`}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyLanUrl(url)}
                            title={`Copier ${url}`}
                            className="px-2 py-1 text-[11px] border-l border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            {copiedLanUrl === url ? (
                              <Check className="w-3 h-3 text-emerald-500" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Si un autre PC du même réseau ne parvient pas à ouvrir l’URL LAN, autorisez le port TCP{' '}
                    <span className="font-mono font-semibold">{lanInfo?.port || 3000}</span> en entrée dans le pare-feu Windows et passez votre réseau Wi-Fi/Ethernet en profil « Privé ».
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!canOperate || downloadingScript}
                    onClick={handleDownloadWindowsStartBat}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Télécharger lancer-local-windows.bat
                  </button>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    URL EA : {serverUrl}
                  </span>
                </div>
              </div>
            )}

            {mode === 'hosting' && (
              <div className="space-y-2 pt-1">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Lorsque le backend est déployé sur <strong>Render.com</strong> (avec <strong>Supabase PostgreSQL</strong>), saisissez l’URL publique HTTPS de votre service Render ci-dessous :
                </p>
                <input
                  type="url"
                  value={hostingUrl}
                  onChange={(e) => {
                    setHostingUrl(e.target.value);
                    setServerUrl(e.target.value);
                  }}
                  placeholder="https://mam.votre-domaine.com"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                />
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>URL backend injectée dans InpServerUrl :</span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{effectiveServerUrl || serverUrl || 'Détection automatique Render...'}</span>
            </div>
          </div>

          {Array.isArray(checklist) && checklist.length > 0 && (
            <ol className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 list-decimal list-inside">
              {checklist.map((step, i) => (
                <li key={i} className="leading-relaxed">
                  {step}
                </li>
              ))}
            </ol>
          )}

          {tokenCheck && (
            <div
              className={`rounded-lg border px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                tokenCheck.duplicateLoginCount > 1 || !tokenCheck.hashPresent
                  ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-slate-600 dark:text-slate-300'
              }`}
            >
              <span className="font-mono">
                Contrôle jeton : {tokenCheck.tokenPrefix || 'absent'} ·{' '}
                {tokenCheck.encDecryptsAndMatches
                  ? 'clé en main vérifié'
                  : 'régénérez une fois pour injecter'}
              </span>
              {tokenCheck.duplicateLoginCount > 1 && (
                <span className="font-semibold">
                  Alerte doublon login : {tokenCheck.duplicateLoginCount} comptes ({tokenCheck.duplicateLabels.join(', ')})
                </span>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              AccountManager_MT5_Bridge.mq5 (v4.33 · clé en main · login verrouillé)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                disabled={!eaCode || loadingCode || rotatingToken}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copié' : 'Copier le code'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={!eaCode || loadingCode || rotatingToken}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
              >
                <Download className="w-3.5 h-3.5" />
                Télécharger .mq5
              </button>
            </div>
          </div>

          <pre className="p-4 rounded-lg bg-[#0B0F17] text-slate-200 border border-slate-800 text-[11px] font-mono overflow-x-auto max-h-[380px] leading-relaxed">
            {loadingCode || rotatingToken ? 'Génération du code MQL5 v4.33...' : eaCode || 'Sélectionnez un compte MT5.'}
          </pre>
        </div>

        {/* Right: Heartbeat Telemetry & Diagnostic Tester */}
        <div className="xl:col-span-5 space-y-5">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                État de Synchronisation Heartbeat
              </h2>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {accounts.map((acc) => {
                const tokenMeta = getTokenValidityMeta(acc);
                return (
                  <div key={acc.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {acc.label}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {acc.login} ·{' '}
                        {tokenMeta.expired
                          ? tokenMeta.text
                          : !acc.balance_synced
                            ? 'En attente de premier heartbeat'
                            : acc.mt5_open
                              ? `MT5 Ouvert (${formatTime(acc.last_heartbeat_at)})`
                              : 'Terminal MT5 Fermé'}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-medium whitespace-nowrap tabular-nums ${
                        tokenMeta.expired
                          ? 'text-red-600 dark:text-red-400'
                          : !acc.balance_synced
                            ? 'text-amber-600 dark:text-amber-400'
                            : acc.mt5_open
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {acc.balance_synced ? `${acc.equity.toFixed(2)} ${acc.currency}` : 'Attente EA'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {isLocalBrowser ? (
          <form
            onSubmit={handleSendDiagnosticHeartbeat}
            className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5"
          >
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-emerald-500" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Diagnostic Trame Heartbeat EA (local uniquement)
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Outil de test local uniquement : simule une trame heartbeat pour le compte ({activeAccount?.login || '—'}). Le statut « MT5 Ouvert » expire automatiquement après 45 s sans nouveau heartbeat réel.
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Balance détectée
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={diagBalance}
                  onChange={(e) => setDiagBalance(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Equity détectée
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={diagEquity}
                  onChange={(e) => setDiagEquity(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Marge libre
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={diagMarginFree}
                  onChange={(e) => setDiagMarginFree(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Levier
                </label>
                <input
                  type="number"
                  value={diagLeverage}
                  onChange={(e) => setDiagLeverage(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Devise
                </label>
                <input
                  type="text"
                  maxLength={5}
                  value={diagCurrency}
                  onChange={(e) => setDiagCurrency(e.target.value.toUpperCase())}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={!canOperate || !activeId || sendingDiag}
              className="w-full py-2 px-4 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
            >
              {sendingDiag ? 'Envoi de la trame...' : 'Envoyer trame Heartbeat EA'}
            </button>
          </form>
          ) : (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-sky-500" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Synchronisation HTTPS Render réelle
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                En mode hébergé, la simulation locale de heartbeat est désactivée pour éviter tout faux statut « MT5 Ouvert ». Envoyez directement le fichier <code className="font-mono">.mq5</code> v4.33 pré-configuré au client : dès qu’il l’attache sur le bon login MT5, l’EA transmet son IP publique et ses informations vers le backend Render, et le compte passe automatiquement actif (expiration après 45 s d’inactivité). En cas de HTTP 401, tout ancien jeton en cache MT5 est purgé et le journal affiche le préfixe masqué ainsi que l’erreur serveur exacte ; en cas de 502/503 ou erreur réseau 1003, le jeton valide est conservé et l’EA réessaie automatiquement.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Live Bridge Request Diagnostics Monitor */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="mb-3">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Moniteur de Requêtes Bridge en Direct
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Journal temps réel des appels HTTP reçus par le serveur depuis vos terminaux MT5 (/heartbeat, /commands, /report, /master-signal).
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3">Heure</th>
                <th className="py-2 pr-3">HTTP</th>
                <th className="py-2 pr-3">Endpoint</th>
                <th className="py-2 pr-3">Compte MT5</th>
                <th className="py-2 pr-3">Jeton</th>
                <th className="py-2">Détail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {bridgeDiagnostics.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    {isLocalBrowser
                      ? 'Aucune requête Bridge reçue pour le moment. Autorisez votre URL locale (http://127.0.0.1:3000) ou HTTPS Render dans MT5.'
                      : 'Aucune requête Bridge reçue pour le moment. Ajoutez votre URL backend HTTPS Render dans MT5 (Outils → Options → Expert Advisors → WebRequest).'}
                  </td>
                </tr>
              ) : (
                bridgeDiagnostics.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                      {formatTime(ev.timestamp)}
                    </td>
                    <td
                      className={`py-2 pr-3 font-mono font-semibold tabular-nums whitespace-nowrap ${
                        ev.status >= 200 && ev.status < 300
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {ev.status}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {ev.method} {ev.path}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {ev.accountLabel ? (
                        <span className="text-slate-800 dark:text-slate-200 font-medium">
                          {ev.accountLabel} <span className="font-mono text-slate-400">({ev.login})</span>
                        </span>
                      ) : (
                        <span className="font-mono text-slate-400">{ev.login || '—'}</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {ev.tokenPrefix || '—'}
                    </td>
                    <td className="py-2 text-slate-600 dark:text-slate-300">{ev.detail}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
