import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Coins,
  Copy,
  Cpu,
  CreditCard,
  Eye,
  FileText,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Power,
  Radio,
  Search,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Sun,
  Upload,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { api, copyToClipboard, formatDateTime, formatMoney, formatSignedMoney, readPaymentProofFile, resolveWsUrl } from './lib/api';
import { PublicSiteView } from './components/PublicSiteView';
import { SubscriptionGateView } from './components/SubscriptionGateView';
import { SuperAdminSaaSView } from './components/SuperAdminSaaSView';
import { PerformanceCharts } from './components/PerformanceCharts';
import { MasterConsoleView } from './components/MasterConsoleView';
import { AccountsView } from './components/AccountsView';
import { BridgeSimulatorView } from './components/BridgeSimulatorView';
import { LogsAndErrorsView } from './components/LogsAndErrorsView';
import { TelegramSignalsView } from './components/TelegramSignalsView';
import { UsersRbacView } from './components/UsersRbacView';
import { AgentSkillView } from './components/AgentSkillView';
import { SettingsView } from './components/SettingsView';
import { TablePaginationBar } from './components/TablePaginationBar';
import { CommandPalette } from './components/CommandPalette';
import { DetailDrawer, type DrawerSelection } from './components/DetailDrawer';
import { TabErrorBoundary } from './components/TabErrorBoundary';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { getSymbolSpec, isBuyDirection } from './shared/lotCalculator';
import {
  LOT_MODE_LABELS,
  PAYMENT_METHOD_TYPE_LABELS,
  PAYMENT_STATUS_LABELS,
  ROLE_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  type AuthUser,
  type DashboardState,
  type PaymentMethod,
  type PlatformPaymentSettings,
  type SubscriberUsage,
  type SubscriptionProfile,
  type SubscriptionRecord,
} from './types';

type TabKey =
  | 'saas'
  | 'dashboard'
  | 'master'
  | 'telegram'
  | 'accounts'
  | 'logs'
  | 'bridge'
  | 'users'
  | 'agent_skill'
  | 'settings';

const TAB_TITLES: Record<TabKey, string> = {
  saas: 'Super Admin SaaS — Abonnés, Paiements & Profils',
  dashboard: 'Tableau de bord MAM & Suivi Global',
  master: 'Console Maître MAM (Exécution & Réplication Auto)',
  telegram: 'Signaux Telegram — Smart Parser & BYOK',
  accounts: 'Comptes MT5 Clients & Maître',
  logs: 'Erreurs Terminaux & Logs',
  bridge: 'Bridge MQL5 & Moniteur Heartbeat',
  users: 'Gestion Multi-Utilisateurs RBAC',
  agent_skill: 'Agent Skill & Suivi d’Évolution IA',
  settings: 'Paramètres & Sauvegarde Locale',
};

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('am_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('am_theme', theme);
  }, [theme]);

  const [authStatus, setAuthStatus] = useState<{
    checked: boolean;
    needsBootstrap: boolean;
    requiresPasscode: boolean;
    runtime?: string;
  }>({ checked: false, needsBootstrap: false, requiresPasscode: false });
  const [initError, setInitError] = useState<string | null>(null);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [subscription, setSubscription] = useState<SubscriptionRecord | null>(null);
  const [usage, setUsage] = useState<SubscriberUsage>({ master_count: 0, client_count: 0 });
  const [subBlocked, setSubBlocked] = useState(false);
  const [subInfoModalOpen, setSubInfoModalOpen] = useState(false);
  const [subRenewProfiles, setSubRenewProfiles] = useState<SubscriptionProfile[]>([]);
  const [subRenewMethods, setSubRenewMethods] = useState<PaymentMethod[]>([]);
  const [subRenewSettings, setSubRenewSettings] = useState<PlatformPaymentSettings | null>(null);
  const [renewProfileId, setRenewProfileId] = useState('');
  const [renewMethodId, setRenewMethodId] = useState('');
  const [renewPhone, setRenewPhone] = useState('');
  const [renewReference, setRenewReference] = useState('');
  const [renewProofImage, setRenewProofImage] = useState<string | null>(null);
  const [renewProofName, setRenewProofName] = useState('');
  const [copiedRenewMethodId, setCopiedRenewMethodId] = useState<number | null>(null);
  const [existingProofUrl, setExistingProofUrl] = useState<string | null>(null);
  const [existingProofLoading, setExistingProofLoading] = useState(false);
  const [renewSubmitting, setRenewSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<TabKey>(() => {
    const saved = localStorage.getItem('am_active_tab');
    const validTabs: TabKey[] = [
      'saas',
      'dashboard',
      'master',
      'telegram',
      'accounts',
      'logs',
      'bridge',
      'users',
      'agent_skill',
      'settings',
    ];
    return validTabs.includes(saved as TabKey) ? (saved as TabKey) : 'dashboard';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    const saved = localStorage.getItem('am_sidebar_collapsed');
    return saved === 'false' ? false : true;
  });
  const [selectedBridgeAccountId, setSelectedBridgeAccountId] = useState<number | null>(null);
  const [sessionBridgeTokens, setSessionBridgeTokens] = useState<Record<number, string>>({});
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [drawerSelection, setDrawerSelection] = useState<DrawerSelection>(null);

  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  useEffect(() => {
    localStorage.setItem('am_sidebar_collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  const [state, setState] = useState<DashboardState>({
    accounts: [],
    signals: [],
    trades: [],
    errors: [],
    logs: [],
    equitySnapshots: [],
    marketPrices: {},
    bridgeDiagnostics: [],
    telegramChannels: [],
    telegramMessages: [],
    telegramFormats: [],
    telegramVisualExamples: [],
  });
  const [wsConnected, setWsConnected] = useState(false);

  const [tradeFilter, setTradeFilter] = useState<'ALL' | 'OPEN' | 'PENDING' | 'CLOSED' | 'REJECTED'>('ALL');
  const [tradesLimit, setTradesLimit] = useState<10 | 20 | 50>(10);
  const [tradesPage, setTradesPage] = useState<number>(1);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4500);
  }, []);

  const handleTokenRevealed = useCallback((accountId: number, rawToken: string) => {
    setSessionBridgeTokens((prev) => ({ ...prev, [accountId]: rawToken }));
  }, []);

  useEffect(() => {
    if (authenticated && user) {
      localStorage.setItem('am_active_tab', activeTab);
    }
  }, [authenticated, user, activeTab]);

  const checkAuthStatus = useCallback(async () => {
    setInitError(null);
    try {
      const [statusRes, meRes] = await Promise.all([
        api.request<{ needsBootstrap: boolean; requiresPasscode: boolean; runtime?: string }>(
          '/api/auth/status'
        ),
        api
          .request<{ user: AuthUser; subscription: SubscriptionRecord | null; usage: SubscriberUsage }>(
            '/api/auth/me'
          )
          .catch(() => null),
      ]);

      if (meRes && meRes.user) {
        setUser(meRes.user);
        setAuthenticated(true);
        setSubscription(meRes.subscription ?? null);
        setUsage(meRes.usage ?? { master_count: 0, client_count: 0 });
        setSubBlocked(false);

        const savedTab = localStorage.getItem('am_active_tab') as TabKey | null;
        const allowedForRole: TabKey[] =
          meRes.user.role === 'super_admin'
            ? ['saas', 'dashboard', 'master', 'telegram', 'accounts', 'logs', 'bridge', 'users', 'agent_skill', 'settings']
            : meRes.user.role === 'master_trader' || meRes.user.role === 'operator'
              ? ['dashboard', 'master', 'telegram', 'accounts', 'logs', 'bridge', 'settings']
              : ['dashboard', 'accounts', 'logs', 'bridge', 'settings'];
        if (savedTab && allowedForRole.includes(savedTab)) {
          setActiveTab(savedTab);
        } else {
          setActiveTab(meRes.user.role === 'super_admin' ? 'saas' : 'dashboard');
        }
      }

      setAuthStatus({
        checked: true,
        needsBootstrap: statusRes.needsBootstrap,
        requiresPasscode: statusRes.requiresPasscode,
        runtime: statusRes.runtime,
      });
    } catch (err) {
      setInitError(
        err instanceof Error
          ? err.message
          : 'Impossible de joindre le serveur backend Account Manager.'
      );
      setAuthStatus({ checked: true, needsBootstrap: false, requiresPasscode: false });
    }
  }, []);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  const isSubscriberBlocked = useMemo(() => {
    if (!user || user.role !== 'master_trader') return false;
    if (subBlocked) return true;
    if (!subscription) return true;
    if (subscription.subscription_status !== 'active' || subscription.payment_status !== 'paid') {
      return true;
    }
    if (subscription.expires_at) {
      const norm = subscription.expires_at.includes('T')
        ? subscription.expires_at
        : subscription.expires_at.replace(' ', 'T') + 'Z';
      const ms = Date.parse(norm);
      if (!Number.isNaN(ms) && ms <= Date.now()) return true;
    }
    return false;
  }, [user, subscription, subBlocked]);

  const fetchState = useCallback(async () => {
    if (!authenticated || isSubscriberBlocked) return;
    try {
      const data = await api.request<DashboardState>('/api/state');
      setState(data);
      if (data.subscription !== undefined) setSubscription(data.subscription);
      if (data.usage) setUsage(data.usage);
    } catch (err) {
      if (err instanceof Error && (err.message.includes('401') || err.message.includes('Authentification'))) {
        api.setToken(null);
        setAuthenticated(false);
        setUser(null);
        setSubscription(null);
        return;
      }
      if (user?.role === 'master_trader') {
        try {
          const me = await api.request<{
            subscription: SubscriptionRecord | null;
            usage: SubscriberUsage;
          }>('/api/subscription/me');
          setSubscription(me.subscription);
          if (me.usage) setUsage(me.usage);
          if (
            !me.subscription ||
            me.subscription.subscription_status !== 'active' ||
            me.subscription.payment_status !== 'paid'
          ) {
            setSubBlocked(true);
          }
        } catch (meErr) {
          if (meErr instanceof Error && meErr.message.includes('401')) {
            api.setToken(null);
            setAuthenticated(false);
            setUser(null);
            setSubscription(null);
          }
        }
      }
    }
  }, [authenticated, isSubscriberBlocked, user?.role]);

  useEffect(() => {
    if (!authenticated || isSubscriberBlocked) {
      setWsConnected(false);
      return;
    }

    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pollTimer: number | null = null;
    let disposed = false;
    let wsEverOpened = false;
    let consecutiveFailures = 0;

    const realtimeMode = String(
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_REALTIME_MODE || 'auto'
    )
      .trim()
      .toLowerCase();

    const startHttpPolling = () => {
      if (disposed || pollTimer !== null) return;
      pollTimer = window.setInterval(() => {
        if (!disposed && !document.hidden) {
          fetchState();
        }
      }, 8000);
    };

    const stopHttpPolling = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const handleVisibilityChange = () => {
      if (!disposed && !document.hidden && pollTimer !== null) {
        fetchState();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const connect = () => {
      if (
        disposed ||
        realtimeMode === 'polling' ||
        authStatus.runtime === 'cloudflare-workers'
      ) {
        startHttpPolling();
        return;
      }
      const wsUrl = resolveWsUrl(api.getToken());
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        startHttpPolling();
        return;
      }

      ws.onopen = () => {
        wsEverOpened = true;
        consecutiveFailures = 0;
        stopHttpPolling();
        setWsConnected(true);
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'subscription:locked') {
            if (msg.subscription) setSubscription(msg.subscription);
            setSubBlocked(true);
            return;
          }
          if (msg.type === 'market:ticks' && msg.marketPrices) {
            setState((prev) => ({
              ...prev,
              marketPrices: msg.marketPrices,
            }));
            return;
          }
          if (msg.type === 'state:sync' && msg.payload) {
            setState(msg.payload);
            if (msg.payload.subscription !== undefined) {
              setSubscription(msg.payload.subscription);
            }
            if (msg.payload.usage) {
              setUsage(msg.payload.usage);
            }
          }
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        consecutiveFailures += 1;
        if (!disposed) {
          // On serverless runtimes without WebSocket (e.g. Cloudflare Workers),
          // switch gracefully to HTTP polling instead of aggressive reconnect loops.
          if (!wsEverOpened && consecutiveFailures >= 2) {
            startHttpPolling();
            return;
          }
          if (consecutiveFailures >= 2) {
            startHttpPolling();
          }
          reconnectTimer = window.setTimeout(connect, wsEverOpened ? 2500 : 15000);
        }
      };
    };

    fetchState();
    connect();

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      stopHttpPolling();
      if (ws) ws.close();
    };
  }, [authenticated, isSubscriberBlocked, fetchState, authStatus.runtime]);

  const handleAuthenticated = (
    newToken: string,
    authedUser: AuthUser,
    authedSub: SubscriptionRecord | null = null,
    authedUsage?: SubscriberUsage
  ) => {
    api.setToken(newToken);
    setAuthenticated(true);
    setUser(authedUser);
    setSubscription(authedSub);
    setUsage(authedUsage ?? { master_count: 0, client_count: 0 });
    setSubBlocked(false);
    setAuthStatus((prev) => ({ ...prev, needsBootstrap: false }));
    const nextTab: TabKey = authedUser.role === 'super_admin' ? 'saas' : 'dashboard';
    setActiveTab(nextTab);
    localStorage.setItem('am_active_tab', nextTab);
  };

  const handleLogout = async () => {
    try {
      await api.request('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    api.setToken(null);
    setAuthenticated(false);
    setUser(null);
    setSubscription(null);
    setUsage({ master_count: 0, client_count: 0 });
    setSubBlocked(false);
    setSubInfoModalOpen(false);
    localStorage.removeItem('am_active_tab');
    checkAuthStatus();
  };

  const closeSubInfoModal = () => {
    setSubInfoModalOpen(false);
    setExistingProofUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  useEffect(() => {
    return () => {
      if (existingProofUrl) URL.revokeObjectURL(existingProofUrl);
    };
  }, [existingProofUrl]);

  const openSubscriberInfoModal = async () => {
    setSubInfoModalOpen(true);
    setRenewProofImage(null);
    setRenewProofName('');
    setExistingProofUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    try {
      const res = await api.request<{
        subscription: SubscriptionRecord | null;
        usage: SubscriberUsage;
        profiles: SubscriptionProfile[];
        paymentMethods?: PaymentMethod[];
        paymentSettings: PlatformPaymentSettings;
      }>('/api/subscription/me');
      const methods = res.paymentMethods || [];
      setSubRenewMethods(methods);
      if (res.subscription) {
        setSubscription(res.subscription);
        setRenewProfileId(res.subscription.profile_id ? String(res.subscription.profile_id) : '');
        setRenewMethodId(
          res.subscription.payment_method_id
            ? String(res.subscription.payment_method_id)
            : methods[0]
              ? String(methods[0].id)
              : ''
        );
        setRenewPhone(res.subscription.payment_phone || user?.phone || '');
        setRenewReference('');
      } else if (methods[0]) {
        setRenewMethodId(String(methods[0].id));
      }
      if (res.usage) setUsage(res.usage);
      setSubRenewProfiles(res.profiles || []);
      setSubRenewSettings(res.paymentSettings || null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur chargement abonnement.', 'error');
    }
  };

  const handleLoadExistingProof = async () => {
    if (!subscription) return;
    setExistingProofLoading(true);
    try {
      const url = await api.fetchProtectedImageUrl(`/api/payment-proofs/${subscription.id}`);
      setExistingProofUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Impossible de charger la capture.', 'error');
    } finally {
      setExistingProofLoading(false);
    }
  };

  const selectedRenewMethod =
    subRenewMethods.find((m) => String(m.id) === renewMethodId) || subRenewMethods[0] || null;
  const isRenewCrypto =
    selectedRenewMethod
      ? selectedRenewMethod.type === 'crypto'
      : subscription?.payment_method_type === 'crypto';

  const handleRenewFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readPaymentProofFile(file);
      setRenewProofImage(dataUrl);
      setRenewProofName(file.name);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Capture invalide.', 'error');
    }
  };

  const handleCopyRenewAccount = async (method: PaymentMethod) => {
    const ok = await copyToClipboard(method.account_number);
    if (ok) {
      setCopiedRenewMethodId(method.id);
      window.setTimeout(() => setCopiedRenewMethodId((curr) => (curr === method.id ? null : curr)), 2000);
    } else {
      notify('Copie automatique bloquée par le navigateur.', 'error');
    }
  };

  const handleEarlyRenewalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRef = renewReference.trim();
    const cleanPhone = renewPhone.trim();
    if (!renewProofImage && cleanRef.length < 3) {
      notify(
        'Veuillez renseigner une référence / TXID (min. 3 car.) ou importer une capture.',
        'error'
      );
      return;
    }
    if (!isRenewCrypto && !renewProofImage && cleanPhone.replace(/[^0-9]/g, '').length < 6) {
      notify(
        'Pour Mobile Money sans capture jointe, indiquez le numéro expéditeur.',
        'error'
      );
      return;
    }

    setRenewSubmitting(true);
    try {
      const res = await api.request<{ subscription: SubscriptionRecord; usage: SubscriberUsage }>(
        '/api/subscription/submit-payment',
        {
          method: 'POST',
          body: JSON.stringify({
            profile_id: renewProfileId ? Number(renewProfileId) : undefined,
            payment_method_id: selectedRenewMethod?.id ?? undefined,
            payment_phone: cleanPhone,
            payment_reference: cleanRef,
            payment_proof_image: renewProofImage || undefined,
          }),
        }
      );
      setSubscription(res.subscription);
      if (res.usage) setUsage(res.usage);
      closeSubInfoModal();
      setSubBlocked(true);
      notify('Justificatif de renouvellement transmis au Super Admin.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur soumission renouvellement.', 'error');
    } finally {
      setRenewSubmitting(false);
    }
  };

  const handleToggleCopy = async (accountId: number) => {
    try {
      await api.request(`/api/accounts/${accountId}/toggle-copy`, { method: 'POST' });
      fetchState();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur', 'error');
    }
  };

  const handleCloseTrade = async (tradeId: number) => {
    try {
      const res = await api.request<{ ok: boolean; pendingConfirmation?: boolean }>(
        `/api/trades/${tradeId}/close`,
        { method: 'POST' }
      );
      notify(
        res.pendingConfirmation
          ? 'Demande de clôture/annulation envoyée au terminal MT5 (attente confirmation EA).'
          : 'Ordre clôturé.',
        'success'
      );
      fetchState();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur clôture.', 'error');
    }
  };

  const handleSeedDemo = async () => {
    try {
      const res = await api.request<{ seeded: boolean }>('/api/admin/seed-demo', { method: 'POST' });
      if (res.seeded) {
        notify('Environnement MAM de démonstration chargé.', 'success');
        fetchState();
      } else {
        notify('Des comptes existent déjà dans la base de données.', 'error');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur', 'error');
    }
  };

  const clientAccounts = useMemo(
    () => state.accounts.filter((a) => a.role === 'client'),
    [state.accounts]
  );
  const masterAccount = useMemo(
    () => state.accounts.find((a) => a.role === 'master') || null,
    [state.accounts]
  );
  const unresolvedErrorsCount = useMemo(
    () => state.errors.filter((e) => !e.resolved).length,
    [state.errors]
  );

  const syncedClients = clientAccounts.filter((a) => a.balance_synced);
  const totalClientBalance = syncedClients.reduce((acc, a) => acc + a.balance, 0);
  const totalClientEquity = syncedClients.reduce((acc, a) => acc + a.equity, 0);
  const openTerminalsCount = clientAccounts.filter((a) => a.mt5_open).length;
  const totalOpenPositions = state.accounts.reduce((acc, a) => acc + a.open_positions, 0);
  const totalPendingOrders = state.accounts.reduce((acc, a) => acc + a.pending_orders, 0);

  const filteredTrades = useMemo(() => {
    if (tradeFilter === 'ALL') return state.trades;
    if (tradeFilter === 'CLOSED') {
      return state.trades.filter((t) => t.status === 'CLOSED' || t.status === 'CANCELLED');
    }
    return state.trades.filter((t) => t.status === tradeFilter);
  }, [state.trades, tradeFilter]);

  useEffect(() => {
    setTradesPage(1);
  }, [tradeFilter, tradesLimit]);

  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(filteredTrades.length / tradesLimit));
    if (tradesPage > totalPages) setTradesPage(totalPages);
  }, [filteredTrades.length, tradesLimit, tradesPage]);

  const displayedTrades = useMemo(() => {
    const start = (tradesPage - 1) * tradesLimit;
    return filteredTrades.slice(start, start + tradesLimit);
  }, [filteredTrades, tradesPage, tradesLimit]);

  if (!authStatus.checked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B0F17] text-slate-500 text-sm">
        Initialisation d’Account Manager...
      </div>
    );
  }

  if (initError && !authenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B0F17] p-6">
        <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-red-200 dark:border-red-900/70 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-red-600 dark:text-red-400">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h1 className="font-display text-base font-semibold">
              Connexion au serveur API impossible
            </h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {initError}
          </p>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setAuthStatus((prev) => ({ ...prev, checked: false }));
                checkAuthStatus();
              }}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors"
            >
              Réessayer
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Recharger la page
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user || !authenticated) {
    return (
      <PublicSiteView
        needsBootstrap={authStatus.needsBootstrap}
        requiresPasscode={authStatus.requiresPasscode}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (isSubscriberBlocked) {
    return (
      <SubscriptionGateView
        user={user}
        subscription={subscription}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onSubscriptionUpdated={(updatedSub, updatedUsage) => {
          setSubscription(updatedSub);
          if (updatedUsage) setUsage(updatedUsage);
          if (
            updatedSub &&
            updatedSub.subscription_status === 'active' &&
            updatedSub.payment_status === 'paid'
          ) {
            setSubBlocked(false);
          }
        }}
        onLogout={handleLogout}
      />
    );
  }

  const canManageCopy =
    user.role === 'super_admin' || user.role === 'master_trader' || user.role === 'operator';
  const isSuperAdmin = user.role === 'super_admin';
  const pendingTelegramCount = (state.telegramMessages || []).filter(
    (m) => m.status === 'PENDING_VALIDATION'
  ).length;

  const navItems: { key: TabKey; label: string; icon: React.ReactNode; badge?: number }[] = [
    ...(isSuperAdmin
      ? [
          {
            key: 'saas' as TabKey,
            label: 'Abonnés & Paiements',
            icon: <ShieldCheck className="w-4 h-4" />,
          },
        ]
      : []),
    { key: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="w-4 h-4" /> },
    { key: 'master', label: 'Console Maître', icon: <Send className="w-4 h-4" /> },
    {
      key: 'telegram',
      label: 'Signaux Telegram',
      icon: <MessageSquareText className="w-4 h-4" />,
      badge: pendingTelegramCount > 0 ? pendingTelegramCount : undefined,
    },
    { key: 'accounts', label: 'Comptes MT5', icon: <Users className="w-4 h-4" /> },
    {
      key: 'logs',
      label: 'Erreurs & Logs',
      icon: <FileText className="w-4 h-4" />,
      badge: unresolvedErrorsCount > 0 ? unresolvedErrorsCount : undefined,
    },
    { key: 'bridge', label: 'Bridge MQL5', icon: <Cpu className="w-4 h-4" /> },
    ...(isSuperAdmin
      ? [
          { key: 'users' as TabKey, label: 'Utilisateurs RBAC', icon: <Shield className="w-4 h-4" /> },
          { key: 'agent_skill' as TabKey, label: 'Agent Skill', icon: <BookOpen className="w-4 h-4" /> },
        ]
      : []),
    { key: 'settings', label: 'Paramètres', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar (Collapsed by default, expandable) */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div
          className={`h-16 flex items-center border-b border-slate-200 dark:border-slate-800 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!sidebarCollapsed && (
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap truncate">
              Account Manager
            </span>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            title={sidebarCollapsed ? 'Déplier le menu' : 'Réduire le menu'}
            aria-label={sidebarCollapsed ? 'Déplier le menu' : 'Réduire le menu'}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 btn-press"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className={`flex-1 space-y-1 ${sidebarCollapsed ? 'p-2' : 'p-3'}`}>
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                title={item.label}
                onClick={() => setActiveTab(item.key)}
                className={`relative w-full flex items-center rounded-lg text-sm font-medium transition-colors ${
                  sidebarCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between px-3 py-2.5'
                } ${
                  active
                    ? 'text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebar-active-indicator"
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0 rounded-lg bg-blue-600 shadow-sm"
                  />
                )}
                <span className="relative z-10 flex items-center gap-2.5 whitespace-nowrap">
                  {item.icon}
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </span>
                {item.badge !== undefined &&
                  (sidebarCollapsed ? (
                    <span
                      className={`absolute top-1 right-1 font-mono text-[9px] leading-none font-bold px-1 py-0.5 rounded ${
                        active
                          ? 'bg-white text-blue-600'
                          : 'bg-red-600 text-white'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : (
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        active ? 'text-white' : 'text-red-600 dark:text-red-400 font-semibold'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ))}
              </button>
            );
          })}
        </nav>

        {sidebarCollapsed ? (
          user.role === 'master_trader' && subscription ? (
            <div className="p-2 border-t border-slate-200 dark:border-slate-800 flex justify-center">
              <button
                type="button"
                onClick={openSubscriberInfoModal}
                title={`Mon abonnement (${subscription.matricule})`}
                className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <CreditCard className="w-4 h-4" />
              </button>
            </div>
          ) : null
        ) : (
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            {user.role === 'master_trader' && subscription && (
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Matricule</span>
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                    {subscription.matricule}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400">Quotas</span>
                  <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                    {usage.master_count}/{subscription.max_master_accounts} M · {usage.client_count}/
                    {subscription.max_client_accounts} C
                  </span>
                </div>
                <button
                  type="button"
                  onClick={openSubscriberInfoModal}
                  className="w-full mt-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Mon abonnement</span>
                </button>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Cotations temps réel</span>
                <span className="font-mono text-[10px]">
                  {Object.values(state.marketPrices).some((p) => p.source === 'mt5')
                    ? 'MT5 + Live'
                    : 'Marché live'}
                </span>
              </div>
              {['XAUUSD', 'EURUSD', 'NAS100', 'BTCUSD'].map((sym) => {
                const q = state.marketPrices[sym];
                const digits = getSymbolSpec(sym).digits;
                return (
                  <div key={sym} className="flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                        {sym}
                      </span>
                      {q?.source && (
                        <span
                          className={`text-[10px] font-mono ${
                            q.source === 'mt5'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {q.source === 'mt5' ? 'MT5' : q.source === 'online' ? 'Live' : ''}
                        </span>
                      )}
                    </div>
                    <span
                      className="font-mono text-slate-900 dark:text-slate-100 tabular-nums"
                      title={q ? `Bid ${q.bid.toFixed(digits)} · Ask ${q.ask.toFixed(digits)}` : undefined}
                    >
                      {q ? q.bid.toFixed(digits) : '—'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-64 bg-white dark:bg-[#111827] border-r border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="font-display text-lg font-bold">Account Manager</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.key);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium ${
                    activeTab === item.key
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    {item.label}
                  </span>
                  {item.badge !== undefined && (
                    <span className="font-mono text-xs tabular-nums">{item.badge}</span>
                  )}
                </button>
              ))}
            </nav>
            {user.role === 'master_trader' && subscription && (
              <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Matricule</span>
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                    {subscription.matricule}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    openSubscriberInfoModal();
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Mon abonnement</span>
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">Account Manager</span>
              <span className="text-slate-400 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {TAB_TITLES[activeTab]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              title="Recherche rapide (Ctrl+K)"
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700/90 bg-slate-50 dark:bg-[#0B0F17] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-300 dark:hover:border-slate-600 transition-colors whitespace-nowrap shrink-0 btn-press"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Rechercher…</span>
              <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                ⌘K
              </kbd>
            </button>

            <div
              className="hidden md:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap"
              title="Flux temps réel WebSocket"
            >
              <Activity
                className={`w-3.5 h-3.5 ${wsConnected ? 'text-emerald-500' : 'text-amber-500'}`}
              />
              <span>{wsConnected ? 'Flux direct' : 'Reconnexion'}</span>
            </div>

            {unresolvedErrorsCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('logs')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 whitespace-nowrap btn-press"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span className="tabular-nums">{unresolvedErrorsCount} alerte(s)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title="Basculer thème sombre / clair"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap btn-press"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{theme === 'dark' ? 'Clair' : 'Sombre'}</span>
            </button>

            <div className="hidden sm:flex items-center gap-2.5 pl-2.5 border-l border-slate-200 dark:border-slate-800 text-xs">
              <div className="text-right">
                <div className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {user.name}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap font-mono">
                  {ROLE_LABELS[user.role]}
                  {user.matricule ? ` · ${user.matricule}` : ''}
                </div>
              </div>
              <div
                aria-hidden="true"
                className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-slate-800 border border-slate-700/40 text-white text-[11px] font-display font-semibold flex items-center justify-center shrink-0"
              >
                {(user.name || 'U')
                  .split(' ')
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((p) => p[0].toUpperCase())
                  .join('')}
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              title="Se déconnecter"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <AnimatePresence>
          {toast && (
            <motion.div
              key="app-toast"
              initial={{ opacity: 0, y: 14, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.98 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="fixed bottom-5 right-5 z-50 max-w-md px-4 py-3 rounded-xl border shadow-lg text-xs font-medium flex items-center gap-2.5 bg-white dark:bg-[#161F30] border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              {toast.type === 'error' ? (
                <XCircle className="w-4 h-4 text-red-500 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              )}
              <span>{toast.msg}</span>
            </motion.div>
          )}
        </AnimatePresence>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-6"
            >
          <TabErrorBoundary
            resetKey={activeTab}
            onResetToDashboard={() => setActiveTab('dashboard')}
          >
          {activeTab === 'saas' && isSuperAdmin && (
            <SuperAdminSaaSView
              onNotify={notify}
              telegramFormats={state.telegramFormats || []}
              onRefreshFormats={fetchState}
            />
          )}

          {activeTab === 'dashboard' && (
            <>
              {state.accounts.length === 0 && (user.role === 'super_admin' || user.role === 'master_trader') && (
                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      Aucun compte MT5 configuré
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {isSuperAdmin
                        ? 'Ajoutez votre Compte Maître et vos Comptes Clients pour démarrer la détection EA MQL5, ou chargez la démonstration MAM.'
                        : 'Ajoutez votre Compte Maître et vos sous-comptes Clients dans l’onglet Comptes MT5, puis générez vos Expert Advisors MQL5.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('accounts')}
                      className={`px-4 py-2 text-xs font-semibold rounded-lg ${
                        isSuperAdmin
                          ? 'border border-slate-200 dark:border-slate-700'
                          : 'bg-blue-600 hover:bg-blue-700 text-white'
                      }`}
                    >
                      {isSuperAdmin ? 'Ajouter manuellement' : 'Configurer mes comptes MT5'}
                    </button>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={handleSeedDemo}
                        className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
                      >
                        Charger démo MAM
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Global MAM KPI Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="surface-kpi p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Equity Globale Comptes Clients
                  </div>
                  <div className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums mt-1.5">
                    {formatMoney(totalClientEquity)}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 font-mono tabular-nums">
                    Solde : {formatMoney(totalClientBalance)} ·{' '}
                    <span
                      className={
                        totalClientEquity - totalClientBalance >= 0
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : 'text-red-600 dark:text-red-400 font-semibold'
                      }
                    >
                      {formatSignedMoney(totalClientEquity - totalClientBalance)}
                    </span>
                  </div>
                </div>

                <div
                  role={masterAccount ? 'button' : undefined}
                  tabIndex={masterAccount ? 0 : undefined}
                  onClick={() =>
                    masterAccount &&
                    setDrawerSelection({ type: 'account', account: masterAccount })
                  }
                  onKeyDown={(e) => {
                    if (masterAccount && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      setDrawerSelection({ type: 'account', account: masterAccount });
                    }
                  }}
                  className={`surface-kpi p-4 ${masterAccount ? 'cursor-pointer' : ''}`}
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Compte Maître MAM
                  </div>
                  <div className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums mt-1.5">
                    {masterAccount
                      ? masterAccount.balance_synced
                        ? formatMoney(masterAccount.equity, masterAccount.currency)
                        : 'Attente EA'
                      : 'Non configuré'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                    {masterAccount
                      ? `${masterAccount.login} · ${
                          !masterAccount.balance_synced
                            ? 'En attente heartbeat'
                            : masterAccount.mt5_open
                              ? 'MT5 Ouvert'
                              : 'MT5 Fermé'
                        }`
                      : 'Ajoutez un compte Maître'}
                  </div>
                </div>

                <div className="surface-kpi p-4 space-y-2">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Terminaux Clients Synchronisés
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums mt-1.5">
                      {openTerminalsCount} / {clientAccounts.length}
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                      style={{
                        width: `${
                          clientAccounts.length > 0
                            ? Math.round((openTerminalsCount / clientAccounts.length) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {syncedClients.length} capital(aux) détecté(s) via EA MQL5
                  </div>
                </div>

                <div className="surface-kpi p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Positions &amp; Ordres Globaux
                  </div>
                  <div className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums mt-1.5">
                    {totalOpenPositions} ouv. · {totalPendingOrders} att.
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                    {unresolvedErrorsCount === 0
                      ? 'Aucune alerte terminal active'
                      : `${unresolvedErrorsCount} alerte(s) terminal à traiter`}
                  </div>
                </div>
              </div>

              <PerformanceCharts
                snapshots={state.equitySnapshots}
                accounts={state.accounts}
                trades={state.trades}
                onSelectAccount={(acc) => setDrawerSelection({ type: 'account', account: acc })}
              />

              {/* Live MAM Accounts Monitoring Table */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      Supervision MAM & Détection Solde / Equity par EA MQL5
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Répartition proportionnelle des comptes clients, détection d’ouverture MT5 et contrôle du copy trading
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('master')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Console Maître MAM
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 pr-3">Compte MT5</th>
                        <th className="py-2.5 pr-3">État EA MT5</th>
                        <th className="py-2.5 pr-3 text-right">Solde Détecté</th>
                        <th className="py-2.5 pr-3 text-right">Equity Détectée</th>
                        <th className="py-2.5 pr-3 text-right">Part MAM</th>
                        <th className="py-2.5 pr-3 text-right">Pos. / Att.</th>
                        <th className="py-2.5 pr-3">Allocation</th>
                        <th className="py-2.5 text-right">Copy Trading</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {state.accounts.map((acc) => {
                        const mamShare =
                          acc.role === 'client' && acc.balance_synced && totalClientEquity > 0
                            ? (acc.equity / totalClientEquity) * 100
                            : null;

                        return (
                          <tr
                            key={acc.id}
                            onClick={() => setDrawerSelection({ type: 'account', account: acc })}
                            className="interactive-row hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                          >
                            <td className="py-2.5 pr-3">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {acc.label}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {acc.role === 'master' ? 'Maître' : 'Client'} · {acc.login} · {acc.server}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              {(() => {
                                const expMs =
                                  acc.bridge_token_validity_mode !== 'unlimited' && acc.bridge_token_expires_at
                                    ? Date.parse(
                                        acc.bridge_token_expires_at.includes('T')
                                          ? acc.bridge_token_expires_at.endsWith('Z') ||
                                            acc.bridge_token_expires_at.includes('+')
                                            ? acc.bridge_token_expires_at
                                            : `${acc.bridge_token_expires_at}Z`
                                          : `${acc.bridge_token_expires_at.replace(' ', 'T')}Z`
                                      )
                                    : null;
                                const tokenExpired = expMs !== null && !Number.isNaN(expMs) && expMs <= Date.now();
                                if (tokenExpired) {
                                  return (
                                    <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400 font-medium">
                                      <XCircle className="w-3.5 h-3.5" />
                                      Jeton expiré
                                    </span>
                                  );
                                }
                                if (!acc.balance_synced) {
                                  return (
                                    <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-medium">
                                      <Radio className="w-3.5 h-3.5" />
                                      Attente Heartbeat
                                    </span>
                                  );
                                }
                                return acc.mt5_open ? (
                                  <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    MT5 Ouvert
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400 font-medium">
                                    <XCircle className="w-3.5 h-3.5" />
                                    MT5 Fermé
                                  </span>
                                );
                              })()}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                              {acc.balance_synced ? formatMoney(acc.balance, acc.currency) : '—'}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {acc.balance_synced ? formatMoney(acc.equity, acc.currency) : '—'}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                              {mamShare !== null ? `${mamShare.toFixed(1)}%` : '—'}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                              {acc.open_positions} / {acc.pending_orders}
                            </td>
                            <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                              {LOT_MODE_LABELS[acc.lot_mode]} · {acc.investor_risk_level.toFixed(2)}x
                            </td>
                            <td className="py-2.5 text-right">
                              {acc.role === 'master' ? (
                                <span className="text-[11px] text-blue-600 dark:text-blue-400 font-medium">
                                  Émetteur MAM
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={!canManageCopy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleCopy(acc.id);
                                  }}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                                    acc.copy_enabled
                                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                      : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  <Power className="w-3 h-3" />
                                  {acc.copy_enabled ? 'Actif' : 'Pause'}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Active Positions & Trade History */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      Positions Ouvertes, Ordres en Attente & Historique des Trades
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Suivi des exécutions sur le Compte Maître et chaque Compte Client MT5 · Affichage{' '}
                      <span className="font-mono tabular-nums">
                        {displayedTrades.length}/{filteredTrades.length}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                      {(
                        [
                          ['ALL', 'Tous'],
                          ['OPEN', 'Ouvertes'],
                          ['PENDING', 'En attente'],
                          ['CLOSED', 'Clôturés'],
                          ['REJECTED', 'Rejetés'],
                        ] as const
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setTradeFilter(k)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            tradeFilter === k
                              ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                              : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                      {([10, 20, 50] as const).map((lim) => (
                        <button
                          key={lim}
                          type="button"
                          onClick={() => setTradesLimit(lim)}
                          className={`px-2.5 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap ${
                            tradesLimit === lim
                              ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                              : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {lim}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 pr-3">Ticket</th>
                        <th className="py-2.5 pr-3">Compte MT5</th>
                        <th className="py-2.5 pr-3">Symbole / Type</th>
                        <th className="py-2.5 pr-3 text-right">Lot</th>
                        <th className="py-2.5 pr-3 text-right">Entrée</th>
                        <th className="py-2.5 pr-3 text-right">Prix actuel</th>
                        <th className="py-2.5 pr-3 text-right">SL / TP</th>
                        <th className="py-2.5 pr-3 text-right">Profit</th>
                        <th className="py-2.5 pr-3">Statut</th>
                        <th className="py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {displayedTrades.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="py-8 text-center text-slate-500">
                            Aucun trade correspondant à ce filtre.
                          </td>
                        </tr>
                      ) : (
                        displayedTrades.map((tr) => {
                          const digits = getSymbolSpec(tr.symbol).digits;
                          const buy = isBuyDirection(tr.order_type);
                          const tpValues = (
                            tr.tp_targets && tr.tp_targets.length > 0
                              ? tr.tp_targets
                              : [tr.tp1, tr.tp2, tr.tp3]
                          )
                            .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0)
                            .map((v) => v.toFixed(digits));
                          return (
                            <tr
                              key={tr.id}
                              onClick={() => setDrawerSelection({ type: 'trade', trade: tr })}
                              className="interactive-row hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                            >
                              <td className="py-2.5 pr-3 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                                {tr.ticket}
                                {tr.tp_label ? (
                                  <span className="ml-1.5 text-[10px] text-blue-600 dark:text-blue-400">
                                    · {tr.tp_label}
                                  </span>
                                ) : null}
                                <div className="text-[10px]">{formatDateTime(tr.opened_at)}</div>
                              </td>
                              <td className="py-2.5 pr-3">
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {tr.account_label}
                                </div>
                                <div className="font-mono text-[11px] text-slate-400">
                                  {tr.account_login}
                                </div>
                              </td>
                              <td className="py-2.5 pr-3 whitespace-nowrap">
                                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 mr-2">
                                  {tr.symbol}
                                </span>
                                <span
                                  className={`font-mono text-[11px] font-semibold ${
                                    buy
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400'
                                  }`}
                                >
                                  {tr.order_type}
                                </span>
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                                {tr.lot.toFixed(2)}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                                {tr.entry_price.toFixed(digits)}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                                {tr.current_price.toFixed(digits)}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-[11px]">
                                <div>
                                  <span className="text-red-500">
                                    {tr.sl ? tr.sl.toFixed(digits) : '—'}
                                  </span>
                                  {' / '}
                                  <span className="text-emerald-500">
                                    {tpValues.length > 0 ? tpValues.join(' · ') : '—'}
                                  </span>
                                </div>
                                {(tr.be_applied || tr.trailing_active || (tr.peak_profit_pips ?? 0) > 0) && (
                                  <div className="text-[10px] text-blue-600 dark:text-blue-400 font-sans">
                                    {tr.trailing_active
                                      ? 'Trailing actif'
                                      : tr.be_applied
                                        ? 'BE actif'
                                        : ''}
                                    {(tr.be_applied || tr.trailing_active) && (tr.peak_profit_pips ?? 0) > 0
                                      ? ' · '
                                      : ''}
                                    {(tr.peak_profit_pips ?? 0) > 0
                                      ? `Pic +${Number(tr.peak_profit_pips).toFixed(1)}p`
                                      : ''}
                                  </div>
                                )}
                              </td>
                              <td
                                className={`py-2.5 pr-3 text-right font-mono font-semibold tabular-nums ${
                                  tr.profit > 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : tr.profit < 0
                                      ? 'text-red-600 dark:text-red-400'
                                      : 'text-slate-500'
                                }`}
                              >
                                <div>{formatSignedMoney(tr.profit)}</div>
                                {(tr.commission !== 0 || tr.swap !== 0) && (
                                  <div className="text-[10px] font-normal text-slate-400">
                                    Frais {formatSignedMoney(tr.commission + tr.swap)}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 pr-3 whitespace-nowrap">
                                {(() => {
                                  const isClosingPending =
                                    (tr.status === 'OPEN' || tr.status === 'PENDING') &&
                                    (tr.pending_action === 'CLOSE' || tr.pending_action === 'CANCEL');
                                  return (
                                    <>
                                      <div
                                        className={`font-medium ${
                                          isClosingPending
                                            ? 'text-amber-600 dark:text-amber-400'
                                            : tr.status === 'OPEN'
                                              ? 'text-blue-600 dark:text-blue-400'
                                              : tr.status === 'PENDING'
                                                ? 'text-amber-600 dark:text-amber-400'
                                                : tr.status === 'REJECTED'
                                                  ? 'text-red-600 dark:text-red-400'
                                                  : 'text-slate-500'
                                        }`}
                                      >
                                        {isClosingPending
                                          ? tr.pending_action === 'CANCEL'
                                            ? 'Annulation en cours (EA)'
                                            : 'Clôture en cours (EA)'
                                          : tr.status === 'OPEN'
                                            ? 'Ouverte'
                                            : tr.status === 'PENDING'
                                              ? 'En attente'
                                              : tr.status === 'CLOSED'
                                                ? 'Clôturée'
                                                : tr.status === 'REJECTED'
                                                  ? 'Rejetée'
                                                  : 'Annulée'}
                                      </div>
                                      {(tr.status === 'OPEN' || tr.status === 'PENDING') && (
                                        <div
                                          className={`text-[10px] font-mono ${
                                            isClosingPending
                                              ? tr.last_error
                                                ? 'text-red-500'
                                                : 'text-amber-600 dark:text-amber-400'
                                              : tr.execution_verified
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : 'text-amber-600 dark:text-amber-400'
                                          }`}
                                          title={isClosingPending && tr.last_error ? tr.last_error : undefined}
                                        >
                                          {isClosingPending
                                            ? tr.last_error
                                              ? tr.last_error
                                              : 'Attente confirmation MT5'
                                            : tr.execution_verified
                                              ? 'Vérifiée MT5'
                                              : 'En file EA'}
                                        </div>
                                      )}
                                    </>
                                  );
                                })()}
                                {tr.status === 'CLOSED' && tr.closed_at && (
                                  <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                                    {formatDateTime(tr.closed_at)}
                                  </div>
                                )}
                                {tr.status === 'REJECTED' && tr.last_error && (
                                  <div
                                    title={tr.last_error}
                                    className="text-[10px] text-red-500 max-w-[160px] truncate"
                                  >
                                    {tr.last_error}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 text-right whitespace-nowrap">
                                {(tr.status === 'OPEN' || tr.status === 'PENDING') &&
                                user.role !== 'viewer' ? (
                                  tr.pending_action === 'CLOSE' || tr.pending_action === 'CANCEL' ? (
                                    tr.last_error ? (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleCloseTrade(tr.id);
                                        }}
                                        className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 btn-press"
                                      >
                                        Réessayer
                                      </button>
                                    ) : (
                                      <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                                        Attente EA...
                                      </span>
                                    )
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleCloseTrade(tr.id);
                                      }}
                                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
                                    >
                                      {tr.status === 'PENDING' ? 'Annuler' : 'Clôturer'}
                                    </button>
                                  )
                                ) : (
                                  <span className="text-[11px] text-slate-400">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {filteredTrades.length > 0 && (
                  <TablePaginationBar
                    page={tradesPage}
                    limit={tradesLimit}
                    totalItems={filteredTrades.length}
                    onPageChange={setTradesPage}
                    itemLabel="trades"
                  />
                )}
              </div>
            </>
          )}

          {activeTab === 'master' && (
            <MasterConsoleView
              user={user}
              accounts={state.accounts}
              signals={state.signals}
              marketPrices={state.marketPrices}
              onRefresh={fetchState}
              onNotify={notify}
            />
          )}

          {activeTab === 'telegram' && (
            <TelegramSignalsView
              user={user}
              accounts={state.accounts}
              marketPrices={state.marketPrices}
              telegramSettings={state.telegramSettings}
              telegramChannels={state.telegramChannels || []}
              telegramMessages={state.telegramMessages || []}
              telegramFormats={state.telegramFormats || []}
              telegramVisualExamples={state.telegramVisualExamples || []}
              onRefresh={fetchState}
              onNotify={notify}
              onOpenMasterConsole={() => setActiveTab('master')}
            />
          )}

          {activeTab === 'accounts' && (
            <AccountsView
              user={user}
              accounts={state.accounts}
              globalProtection={state.globalProtection}
              subscription={subscription}
              onRefresh={fetchState}
              onNotify={notify}
              onTokenRevealed={handleTokenRevealed}
              onOpenBridge={(accountId) => {
                setSelectedBridgeAccountId(accountId);
                setActiveTab('bridge');
              }}
            />
          )}

          {activeTab === 'logs' && (
            <LogsAndErrorsView
              user={user}
              accounts={state.accounts}
              errors={state.errors}
              logs={state.logs}
              onRefresh={fetchState}
              onNotify={notify}
            />
          )}

          {activeTab === 'bridge' && (
            <BridgeSimulatorView
              user={user}
              accounts={state.accounts}
              selectedAccountId={selectedBridgeAccountId}
              onSelectAccount={setSelectedBridgeAccountId}
              sessionTokens={sessionBridgeTokens}
              onTokenRevealed={handleTokenRevealed}
              bridgeDiagnostics={state.bridgeDiagnostics || []}
              onRefresh={fetchState}
              onNotify={notify}
            />
          )}

          {activeTab === 'users' && isSuperAdmin && (
            <UsersRbacView currentUser={user} onNotify={notify} />
          )}

          {activeTab === 'agent_skill' && isSuperAdmin && (
            <AgentSkillView onNotify={notify} />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              user={user}
              theme={theme}
              onChangeTheme={setTheme}
              sidebarCollapsed={sidebarCollapsed}
              onChangeSidebarCollapsed={setSidebarCollapsed}
              onRefresh={fetchState}
              onNotify={notify}
            />
          )}
          </TabErrorBoundary>
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Subscriber Subscription Details & Renewal Modal */}
      {subInfoModalOpen && subscription && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Mon abonnement Trader Maître
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Matricule <span className="font-mono font-semibold">{subscription.matricule}</span> · Profil {subscription.profile_name}
                </p>
              </div>
              <button type="button" onClick={closeSubInfoModal}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Statut</div>
                <div className="font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {SUBSCRIPTION_STATUS_LABELS[subscription.subscription_status]}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Paiement</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {PAYMENT_STATUS_LABELS[subscription.payment_status]}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Échéance</div>
                <div className="font-mono text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                  {subscription.expires_at ? formatDateTime(subscription.expires_at) : '—'}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Comptes Maître</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                  {usage.master_count} / {subscription.max_master_accounts}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Sous-comptes Clients</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                  {usage.client_count} / {subscription.max_client_accounts}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Dernier justificatif</div>
                <div className="font-mono text-slate-800 dark:text-slate-200 mt-0.5 truncate">
                  {subscription.payment_reference || subscription.payment_method || '—'}
                </div>
                {subscription.has_payment_proof && (
                  <button
                    type="button"
                    onClick={handleLoadExistingProof}
                    disabled={existingProofLoading}
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <Eye className="w-3 h-3" />
                    {existingProofLoading ? 'Chargement...' : 'Voir ma capture'}
                  </button>
                )}
              </div>
            </div>

            {existingProofUrl && (
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Capture enregistrée
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(existingProofUrl);
                      setExistingProofUrl(null);
                    }}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    Fermer
                  </button>
                </div>
                <img
                  src={existingProofUrl}
                  alt="Capture enregistrée"
                  className="max-h-56 w-auto mx-auto rounded object-contain"
                />
              </div>
            )}

            <form onSubmit={handleEarlyRenewalSubmit} className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Demander un renouvellement ou changement de profil
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Choisissez une méthode (Mobile Money ou Crypto) puis envoyez votre référence / TXID ou une capture d’écran.
                </p>
              </div>

              {selectedRenewMethod ? (
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    {selectedRenewMethod.type === 'crypto' ? (
                      <Coins className="w-4 h-4 text-amber-500 shrink-0" />
                    ) : (
                      <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {selectedRenewMethod.provider_name}
                        {selectedRenewMethod.network_or_chain
                          ? ` (${selectedRenewMethod.network_or_chain})`
                          : ''}
                      </div>
                      <div className="font-mono font-bold text-blue-600 dark:text-blue-400 break-all">
                        {selectedRenewMethod.account_number}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyRenewAccount(selectedRenewMethod)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    {copiedRenewMethodId === selectedRenewMethod.id ? 'Copié' : 'Copier'}
                  </button>
                </div>
              ) : subRenewSettings ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {`Envoyez votre règlement via ${subRenewSettings.mobile_money_network} au ${subRenewSettings.mobile_money_number} (${subRenewSettings.mobile_money_name}).`}
                </p>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Profil souhaité
                  </label>
                  <select
                    value={renewProfileId}
                    onChange={(e) => setRenewProfileId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  >
                    <option value="">Conserver le profil actuel ({subscription.profile_name})</option>
                    {subRenewProfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.max_master_accounts}M / {p.max_client_accounts}C · {p.duration_days}j · {p.price} {p.currency})
                      </option>
                    ))}
                  </select>
                </div>

                {subRenewMethods.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Méthode de paiement
                    </label>
                    <select
                      value={selectedRenewMethod?.id ?? ''}
                      onChange={(e) => setRenewMethodId(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    >
                      {subRenewMethods.map((m) => (
                        <option key={m.id} value={m.id}>
                          {PAYMENT_METHOD_TYPE_LABELS[m.type]} — {m.provider_name}
                          {m.network_or_chain ? ` (${m.network_or_chain})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {isRenewCrypto
                      ? 'Adresse wallet expéditeur (optionnel)'
                      : `N° expéditeur Mobile Money${renewProofImage ? ' (optionnel)' : ' *'}`}
                  </label>
                  <div className="relative">
                    {isRenewCrypto ? (
                      <Wallet className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    ) : (
                      <Smartphone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    )}
                    <input
                      type={isRenewCrypto ? 'text' : 'tel'}
                      value={renewPhone}
                      onChange={(e) => setRenewPhone(e.target.value)}
                      placeholder={isRenewCrypto ? 'Adresse wallet' : 'N° qui a envoyé l’argent'}
                      className="w-full pl-8 pr-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {isRenewCrypto
                      ? 'Hash TXID (ou capture ci-dessous)'
                      : 'Référence Mobile Money (ou capture ci-dessous)'}
                  </label>
                  <input
                    type="text"
                    value={renewReference}
                    onChange={(e) => setRenewReference(e.target.value)}
                    placeholder={isRenewCrypto ? 'TXID Crypto' : 'Référence de transaction'}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Capture d’écran de la transaction (PNG, JPG, WEBP · max 5 Mo)
                </label>
                {!renewProofImage ? (
                  <label className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 cursor-pointer text-xs text-slate-600 dark:text-slate-300">
                    <Upload className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>Importer une capture de paiement</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleRenewFileChange}
                      className="hidden"
                    />
                  </label>
                ) : (
                  <div className="flex items-center justify-between gap-3 p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={renewProofImage}
                        alt="Aperçu capture renouvellement"
                        className="w-10 h-10 rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400 truncate">
                        <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                        {renewProofName || 'Capture prête'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRenewProofImage(null);
                        setRenewProofName('');
                      }}
                      className="text-[11px] font-medium text-red-600 dark:text-red-400 px-2 py-1"
                    >
                      Retirer
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeSubInfoModal}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  Fermer
                </button>
                <button
                  type="submit"
                  disabled={renewSubmitting}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
                >
                  {renewSubmitting ? 'Envoi...' : 'Transmettre le renouvellement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        navItems={navItems}
        accounts={state.accounts}
        trades={state.trades}
        theme={theme}
        onNavigate={(key) => setActiveTab(key as TabKey)}
        onSelectAccount={(acc) => setDrawerSelection({ type: 'account', account: acc })}
        onSelectTrade={(tr) => setDrawerSelection({ type: 'trade', trade: tr })}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onRefresh={() => void fetchState()}
        onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
      />

      <DetailDrawer
        selection={drawerSelection}
        totalClientEquity={totalClientEquity}
        canCloseTrade={user.role !== 'viewer'}
        onClose={() => setDrawerSelection(null)}
        onOpenAccounts={() => setActiveTab('accounts')}
        onOpenBridge={(accountId) => {
          setSelectedBridgeAccountId(accountId);
          setActiveTab('bridge');
        }}
        onCloseTrade={(tradeId) => void handleCloseTrade(tradeId)}
      />
    </div>
    </MotionConfig>
  );
}
