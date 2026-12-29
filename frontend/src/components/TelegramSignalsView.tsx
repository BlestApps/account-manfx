import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Bot,
  CheckCircle2,
  Copy,
  Cpu,
  Edit3,
  ExternalLink,
  Eye,
  History,
  Image as ImageIcon,
  KeyRound,
  List,
  Phone,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { api, copyToClipboard, formatDateTime, formatSignedMoney, readPaymentProofFile } from '../lib/api';
import { getSymbolSpec, type TpMode } from '../shared/lotCalculator';
import {
  formatCompactIpdaJson,
  parseCompactIpdaFromJsonString,
  type IpdaCompactResult,
} from '../shared/ipdaFormatter';
import { TablePaginationBar } from './TablePaginationBar';
import {
  TelegramVisualCorrectionModal,
  TelegramVisualExamplesLibrary,
  TelegramVisualStudioSection,
} from './TelegramVisualTraining';
import { TelegramChannelJournalModal } from './TelegramChannelJournalModal';
import {
  TP_MODE_LABELS,
  type AuthUser,
  type MarketPrice,
  type Mt5Account,
  type TelegramByokProvider,
  type TelegramChannel,
  type TelegramChannelExecutionMode,
  type TelegramChannelJournalEntry,
  type TelegramChannelLastTpPolicy,
  type TelegramChannelTpMode,
  type TelegramExecutionMode,
  type TelegramMessageRecord,
  type TelegramMessageStatus,
  type TelegramParseSource,
  type TelegramParsedSignal,
  type TelegramParsingPriority,
  type TelegramPersonalDialog,
  type TelegramSettings,
  type TelegramSignalContentMode,
  type TelegramSignalFormat,
  type TelegramSourceMode,
  type TelegramVisualExample,
} from '../types';

type TelegramSubTab = 'config' | 'history' | 'formats';

interface TelegramSignalsViewProps {
  user: AuthUser;
  accounts: Mt5Account[];
  marketPrices: Record<string, MarketPrice>;
  telegramSettings?: TelegramSettings;
  telegramChannels: TelegramChannel[];
  telegramMessages: TelegramMessageRecord[];
  telegramFormats: TelegramSignalFormat[];
  telegramVisualExamples?: TelegramVisualExample[];
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onOpenMasterConsole: () => void;
}

const SAMPLE_ZONE_SIGNAL = `GOLD BUY ZONE 2645 - 2655
SL: 2635
TP1: 2665
TP2: 2678
TP3: 2695`;

const SAMPLE_ZONE_6TP_SIGNAL = `XAUUSD Sell 3775/3778

TP1. = 3772
TP2. = 3769
TP3. = 3766
TP4. = 3763
TP5. = 3760
TP6. = 3755

SL = 3788`;

const SAMPLE_MARKET_SIGNAL = `EURUSD SELL NOW @ 1.0850
SL 1.0890
TP1 1.0820
TP2 1.0790
TP3 1.0750`;

const SAMPLE_DERIV_MULTILINE_SIGNAL = `🔥 SIGNAL VIP SYNTHÉTIQUE #482
📊 Boom 1000 Index — BUY NOW
Zone d'entrée: 14250 - 14265
SL: 14190
TP1: 14320
TP2: 14380
TP3: 14450
Risque 1% · Rejoignez @vip_channel`;

const SAMPLE_NON_SIGNAL = `Bonjour l'équipe, le NFP est prévu à 14h30 aujourd'hui, restez prudents sur le dollar.`;

const MSG_STATUS_META: Record<TelegramMessageStatus, { label: string; className: string }> = {
  PARSING: { label: 'Analyse...', className: 'text-blue-600 dark:text-blue-400' },
  VALID_EXECUTED: { label: 'Envoyé Ordres Maîtres', className: 'text-emerald-600 dark:text-emerald-400' },
  PENDING_VALIDATION: { label: 'En attente validation', className: 'text-amber-600 dark:text-amber-400' },
  REJECTED_MANUAL: { label: 'Rejeté', className: 'text-slate-500 dark:text-slate-400' },
  IGNORED_NON_SIGNAL: { label: 'Ignoré (non-signal)', className: 'text-slate-500 dark:text-slate-400' },
  INVALID_PRICES: { label: 'Prix invalides', className: 'text-red-600 dark:text-red-400' },
  AI_ERROR: { label: 'Erreur analyse', className: 'text-red-600 dark:text-red-400' },
};

const SOURCE_MODE_LABELS: Record<TelegramSourceMode, string> = {
  auto: 'Auto (Bot / Public / Perso)',
  personal_account: 'Compte Telegram Personnel (Simple Abonné)',
  public_web: 'Canal public suivi (sans jeton Bot)',
  bot_api: 'Mon Bot Telegram (ID privé)',
};

const SIGNAL_CONTENT_MODE_LABELS: Record<TelegramSignalContentMode, string> = {
  text: 'Texte uniquement',
  image: 'Image uniquement',
  both: 'Texte & Image (Défaut)',
};

const EXEC_MODE_LABELS: Record<TelegramChannelExecutionMode, string> = {
  inherit: 'Hériter global',
  auto: 'Automatique',
  manual: 'Validation manuelle',
};

const LAST_TP_POLICY_LABELS: Record<TelegramChannelLastTpPolicy, string> = {
  inherit: 'Hériter global',
  enabled: 'TP Final: Actif',
  disabled: 'TP Final: Désactivé',
};

const ZONE_ROLE_LABELS: Record<string, string> = {
  min: 'Borne Min',
  mid: 'Milieu Zone',
  max: 'Borne Max',
  zone: 'Niveau Zone',
  single: 'Setup / Entrée',
};

const MAX_TP_PRESET_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20];

const PARSE_SOURCE_LABELS: Record<string, { label: string; className: string }> = {
  learned_format: {
    label: 'Format appris (local)',
    className: 'text-emerald-600 dark:text-emerald-400',
  },
  local_parser: {
    label: 'Regex + Smart Parser (Node.js)',
    className: 'text-teal-600 dark:text-teal-400',
  },
  byok: {
    label: 'BYOK IA',
    className: 'text-blue-600 dark:text-blue-400',
  },
  byok_vision: {
    label: 'BYOK Vision (Image)',
    className: 'text-violet-600 dark:text-violet-400',
  },
  gemini: {
    label: 'Analyse IA Gemini',
    className: 'text-blue-600 dark:text-blue-400',
  },
  gemini_vision: {
    label: 'Vision IA Gemini (Image)',
    className: 'text-violet-600 dark:text-violet-400',
  },
  none: {
    label: '—',
    className: 'text-slate-400',
  },
};

const PARSING_PRIORITY_META: Record<TelegramParsingPriority, { label: string; desc: string }> = {
  regex_smart_then_byok: {
    label: 'Regex + Smart Parser → BYOK',
    desc: 'Par défaut : extraction Node.js ultra-rapide (< 1 ms), puis repli sur votre clé BYOK si nécessaire',
  },
  byok_then_regex: {
    label: 'BYOK IA → Regex + Smart Parser',
    desc: 'Priorité à votre clé BYOK (texte & captures MT5) avec repli local instantané',
  },
  regex_only: {
    label: 'Regex + Smart Parser uniquement',
    desc: '100 % Node.js sans appel API externe (signaux texte uniquement, latence nulle)',
  },
  byok_only: {
    label: 'BYOK IA uniquement',
    desc: 'Utilise exclusivement votre fournisseur BYOK configuré (texte & images MT5)',
  },
};

const BYOK_PROVIDER_META: Record<
  TelegramByokProvider,
  {
    label: string;
    defaultModel: string;
    defaultBaseUrl: string;
    keyPlaceholder: string;
  }
> = {
  gemini: {
    label: 'Google Gemini',
    defaultModel: 'gemini-4-hydrogen',
    defaultBaseUrl: '',
    keyPlaceholder: 'AIzaSy...',
  },
  openai: {
    label: 'OpenAI (GPT)',
    defaultModel: 'gpt-4o-mini',
    defaultBaseUrl: 'https://api.openai.com/v1',
    keyPlaceholder: 'sk-proj-...',
  },
  groq: {
    label: 'Groq (Ultra-rapide)',
    defaultModel: 'llama-3.3-70b-versatile',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    keyPlaceholder: 'gsk_...',
  },
  openrouter: {
    label: 'OpenRouter',
    defaultModel: 'google/gemini-2.5-flash',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    keyPlaceholder: 'sk-or-v1-...',
  },
  openai_compatible: {
    label: 'API Compatible OpenAI',
    defaultModel: 'gpt-4o-mini',
    defaultBaseUrl: '',
    keyPlaceholder: 'sk-...',
  },
};

export const TelegramSignalsView: React.FC<TelegramSignalsViewProps> = ({
  user,
  accounts,
  marketPrices,
  telegramSettings,
  telegramChannels,
  telegramMessages,
  telegramFormats,
  telegramVisualExamples = [],
  onRefresh,
  onNotify,
  onOpenMasterConsole,
}) => {
  const canEdit = user.role === 'super_admin' || user.role === 'master_trader';
  const canDeleteFormats = user.role === 'super_admin';
  const clientAccounts = useMemo(() => accounts.filter((a) => a.role === 'client'), [accounts]);
  const masterAccounts = useMemo(() => accounts.filter((a) => a.role === 'master'), [accounts]);
  const disabledMasterWarning =
    masterAccounts.length > 0 && masterAccounts.every((m) => !m.telegram_enabled);

  const [subTab, setSubTab] = useState<TelegramSubTab>('config');

  // Global settings form state
  const [globalExecMode, setGlobalExecMode] = useState<TelegramExecutionMode>(
    telegramSettings?.global_execution_mode || 'manual'
  );
  const [defaultLot, setDefaultLot] = useState(
    telegramSettings ? telegramSettings.default_lot.toFixed(2) : '0.10'
  );
  const [defaultTpMode, setDefaultTpMode] = useState<TpMode>(
    telegramSettings?.default_tp_mode || 'split_lot'
  );
  const [autoTpRrRatio, setAutoTpRrRatio] = useState(
    String(telegramSettings?.auto_tp_rr_ratio ?? 2.0)
  );
  const [maxTpCount, setMaxTpCount] = useState(
    String(telegramSettings?.max_tp_count ?? 0)
  );
  const [autoCloseLastTp, setAutoCloseLastTp] = useState(
    telegramSettings?.auto_close_pending_on_last_tp !== false
  );
  const [pollingSec, setPollingSec] = useState(
    String(telegramSettings?.polling_interval_sec ?? 15)
  );
  const [botTokenInput, setBotTokenInput] = useState('');
  const [parsingPriority, setParsingPriority] = useState<TelegramParsingPriority>(
    telegramSettings?.parsing_priority || 'regex_smart_then_byok'
  );
  const [byokProvider, setByokProvider] = useState<TelegramByokProvider>(
    telegramSettings?.byok_provider || 'gemini'
  );
  const [byokApiKeyInput, setByokApiKeyInput] = useState('');
  const [byokModel, setByokModel] = useState(
    telegramSettings?.byok_model || BYOK_PROVIDER_META[telegramSettings?.byok_provider || 'gemini'].defaultModel
  );
  const [byokBaseUrl, setByokBaseUrl] = useState(
    telegramSettings?.byok_base_url || BYOK_PROVIDER_META[telegramSettings?.byok_provider || 'gemini'].defaultBaseUrl
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingBot, setTestingBot] = useState(false);
  const [botTestResult, setBotTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingByok, setTestingByok] = useState(false);
  const [byokTestResult, setByokTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [togglingEnabled, setTogglingEnabled] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Personal Telegram (MTProto) login wizard state
  const [personalApiId, setPersonalApiId] = useState(
    telegramSettings?.personal_api_id ? String(telegramSettings.personal_api_id) : ''
  );
  const [personalApiHash, setPersonalApiHash] = useState('');
  const [personalPhone, setPersonalPhone] = useState('');
  const [personalStep, setPersonalStep] = useState<'idle' | 'code_sent' | 'needs_password'>('idle');
  const [personalCode, setPersonalCode] = useState('');
  const [personalPassword, setPersonalPassword] = useState('');
  const [personalHint, setPersonalHint] = useState('');
  const [personalBusy, setPersonalBusy] = useState(false);
  const [personalStatusMsg, setPersonalStatusMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [loadingDialogs, setLoadingDialogs] = useState(false);
  const [personalDialogs, setPersonalDialogs] = useState<TelegramPersonalDialog[] | null>(null);
  const [addingDialogId, setAddingDialogId] = useState<string | null>(null);

  useEffect(() => {
    if (!telegramSettings) return;
    setGlobalExecMode(telegramSettings.global_execution_mode);
    setDefaultLot(telegramSettings.default_lot.toFixed(2));
    setDefaultTpMode(telegramSettings.default_tp_mode);
    setAutoTpRrRatio(String(telegramSettings.auto_tp_rr_ratio ?? 2.0));
    setMaxTpCount(String(telegramSettings.max_tp_count ?? 0));
    setAutoCloseLastTp(telegramSettings.auto_close_pending_on_last_tp !== false);
    setPollingSec(String(telegramSettings.polling_interval_sec));
    const prov = telegramSettings.byok_provider || 'gemini';
    setParsingPriority(telegramSettings.parsing_priority || 'regex_smart_then_byok');
    setByokProvider(prov);
    setByokModel(telegramSettings.byok_model || BYOK_PROVIDER_META[prov].defaultModel);
    setByokBaseUrl(telegramSettings.byok_base_url || BYOK_PROVIDER_META[prov].defaultBaseUrl);
    if (telegramSettings.personal_api_id) {
      setPersonalApiId(String(telegramSettings.personal_api_id));
    }
  }, [
    telegramSettings?.global_execution_mode,
    telegramSettings?.default_lot,
    telegramSettings?.default_tp_mode,
    telegramSettings?.auto_tp_rr_ratio,
    telegramSettings?.max_tp_count,
    telegramSettings?.auto_close_pending_on_last_tp,
    telegramSettings?.polling_interval_sec,
    telegramSettings?.parsing_priority,
    telegramSettings?.byok_provider,
    telegramSettings?.byok_model,
    telegramSettings?.byok_base_url,
    telegramSettings?.personal_api_id,
  ]);

  // Add channel state
  const [newIdentifier, setNewIdentifier] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newSourceMode, setNewSourceMode] = useState<TelegramSourceMode>('auto');
  const [newSignalContentMode, setNewSignalContentMode] = useState<TelegramSignalContentMode>('both');
  const [newExecMode, setNewExecMode] = useState<TelegramChannelExecutionMode>('inherit');
  const [newTpMode, setNewTpMode] = useState<TelegramChannelTpMode>('inherit');
  const [newMaxTpCount, setNewMaxTpCount] = useState('');
  const [newLastTpPolicy, setNewLastTpPolicy] = useState<TelegramChannelLastTpPolicy>('inherit');
  const [newMasterLot, setNewMasterLot] = useState('');
  const [newTargets, setNewTargets] = useState<number[]>([]);
  const [showNewTargets, setShowNewTargets] = useState(false);
  const [addingChannel, setAddingChannel] = useState(false);

  // Edit channel modal state
  const [editingChannel, setEditingChannel] = useState<TelegramChannel | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editSourceMode, setEditSourceMode] = useState<TelegramSourceMode>('auto');
  const [editSignalContentMode, setEditSignalContentMode] = useState<TelegramSignalContentMode>('both');
  const [editExecMode, setEditExecMode] = useState<TelegramChannelExecutionMode>('inherit');
  const [editTpMode, setEditTpMode] = useState<TelegramChannelTpMode>('inherit');
  const [editMaxTpCount, setEditMaxTpCount] = useState('');
  const [editLastTpPolicy, setEditLastTpPolicy] = useState<TelegramChannelLastTpPolicy>('inherit');
  const [editMasterLot, setEditMasterLot] = useState('');
  const [editTargets, setEditTargets] = useState<number[]>([]);
  const [savingChannelEdit, setSavingChannelEdit] = useState(false);

  // Syncing state
  const [syncingChannelId, setSyncingChannelId] = useState<number | 'all' | null>(null);

  // AI tester state
  const [testText, setTestText] = useState(SAMPLE_ZONE_SIGNAL);
  const [testImageDataUrl, setTestImageDataUrl] = useState<string | null>(null);
  const [testImageName, setTestImageName] = useState('');
  const [testChannelId, setTestChannelId] = useState<string>('');
  const [testLot, setTestLot] = useState('');
  const [testTpMode, setTestTpMode] = useState<TpMode | 'inherit'>('inherit');
  const [testExecMode, setTestExecMode] = useState<'auto' | 'manual' | 'inherit'>('inherit');
  const [testMaxTpCount, setTestMaxTpCount] = useState<string>('');
  const [parsingPreview, setParsingPreview] = useState(false);
  const [forcingAiPreview, setForcingAiPreview] = useState(false);
  const [sendingParsed, setSendingParsed] = useState(false);
  const [previewResult, setPreviewResult] = useState<{
    parsed: TelegramParsedSignal;
    validationError: string | null;
    parseSource?: TelegramParseSource;
    formatSaved?: boolean;
  } | null>(null);

  // History filters, pagination, row actions & protected image lightbox
  const [statusFilter, setStatusFilter] = useState<'ALL' | TelegramMessageStatus>('ALL');
  const [channelFilter, setChannelFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [messagesLimit, setMessagesLimit] = useState<10 | 20 | 50>(10);
  const [messagesPage, setMessagesPage] = useState<number>(1);
  const [busyMsgId, setBusyMsgId] = useState<number | null>(null);
  const [journalChannel, setJournalChannel] = useState<TelegramChannel | null>(null);
  const [viewingImageMsg, setViewingImageMsg] = useState<TelegramMessageRecord | null>(null);
  const [viewingImageUrl, setViewingImageUrl] = useState<string | null>(null);
  const [loadingImage, setLoadingImage] = useState(false);
  const [imageLoadError, setImageLoadError] = useState<string | null>(null);

  // Learned formats filters, manual training studio & actions
  const [formatQuery, setFormatQuery] = useState('');
  const [formatIdSort, setFormatIdSort] = useState<'desc' | 'asc'>('desc');
  const [deletingFormatId, setDeletingFormatId] = useState<number | null>(null);
  const [togglingFormatId, setTogglingFormatId] = useState<number | null>(null);
  const [showTrainerForm, setShowTrainerForm] = useState(true);
  const [trainRawText, setTrainRawText] = useState('');
  const [trainDefaultSymbol, setTrainDefaultSymbol] = useState('');
  const [trainBuyKeywords, setTrainBuyKeywords] = useState('');
  const [trainSellKeywords, setTrainSellKeywords] = useState('');
  const [trainSlLabels, setTrainSlLabels] = useState('');
  const [trainTpLabels, setTrainTpLabels] = useState('');
  const [trainAgentNote, setTrainAgentNote] = useState('');
  const [trainLoading, setTrainLoading] = useState(false);
  const [trainSaving, setTrainSaving] = useState(false);
  const [trainResult, setTrainResult] = useState<{
    saved: boolean;
    signature: string;
    template_preview: string;
    ipda_compact?: IpdaCompactResult;
    ipda_json?: string;
    parse_source: TelegramParseSource;
    parsed: TelegramParsedSignal;
    validationError: string | null;
    learned_format_id: number | null;
  } | null>(null);
  const [trainerMode, setTrainerMode] = useState<'text' | 'image'>('text');
  const [editingVisualExample, setEditingVisualExample] = useState<TelegramVisualExample | null>(null);
  const [correctingVisualMsg, setCorrectingVisualMsg] = useState<TelegramMessageRecord | null>(null);
  const trainerSectionRef = useRef<HTMLDivElement | null>(null);

  const isEnabled = Boolean(telegramSettings?.telegram_enabled);
  const webhookUrl = useMemo(() => {
    if (!telegramSettings?.webhook_secret) return '';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/api/telegram/webhook/${telegramSettings.webhook_secret}`;
  }, [telegramSettings?.webhook_secret]);

  const pendingCount = useMemo(
    () => telegramMessages.filter((m) => m.status === 'PENDING_VALIDATION').length,
    [telegramMessages]
  );

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return telegramMessages.filter((m) => {
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (channelFilter !== 'ALL' && String(m.channel_id ?? '') !== channelFilter) return false;
      if (q) {
        const hay =
          `${m.channel_label} ${m.channel_identifier} ${m.raw_text} ${m.parsed_data?.symbol || ''} ${m.error_message}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [telegramMessages, statusFilter, channelFilter, searchQuery]);

  useEffect(() => {
    setMessagesPage(1);
  }, [statusFilter, channelFilter, searchQuery, messagesLimit]);

  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(filteredMessages.length / messagesLimit));
    if (messagesPage > totalPages) setMessagesPage(totalPages);
  }, [filteredMessages.length, messagesLimit, messagesPage]);

  const displayedMessages = useMemo(() => {
    const start = (messagesPage - 1) * messagesLimit;
    return filteredMessages.slice(start, start + messagesLimit);
  }, [filteredMessages, messagesPage, messagesLimit]);

  const filteredFormats = useMemo(() => {
    const q = formatQuery.trim().toLowerCase();
    const list = !q
      ? telegramFormats
      : telegramFormats.filter((fmt) =>
          `${fmt.id} #${fmt.id} ${fmt.sample_symbol} ${fmt.sample_action} ${fmt.created_by_name || ''} ${fmt.template_preview} ${fmt.sample_raw}`
            .toLowerCase()
            .includes(q)
        );
    return [...list].sort((a, b) => (formatIdSort === 'asc' ? a.id - b.id : b.id - a.id));
  }, [telegramFormats, formatQuery, formatIdSort]);

  const handleToggleEnabled = async () => {
    if (!canEdit) return;
    setTogglingEnabled(true);
    try {
      await api.request('/api/telegram/settings', {
        method: 'PUT',
        body: JSON.stringify({ telegram_enabled: !isEnabled }),
      });
      onNotify(
        !isEnabled
          ? 'Module Telegram activé : le suivi et la réception des signaux sont opérationnels.'
          : 'Module Telegram désactivé : aucun nouveau signal Telegram ne sera exécuté.',
        'success'
      );
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur changement état Telegram.', 'error');
    } finally {
      setTogglingEnabled(false);
    }
  };

  useEffect(() => {
    return () => {
      if (viewingImageUrl) {
        URL.revokeObjectURL(viewingImageUrl);
      }
    };
  }, [viewingImageUrl]);

  const openMessageImageModal = async (msg: TelegramMessageRecord) => {
    if (viewingImageUrl) {
      URL.revokeObjectURL(viewingImageUrl);
      setViewingImageUrl(null);
    }
    setViewingImageMsg(msg);
    setImageLoadError(null);
    setLoadingImage(true);
    try {
      const objUrl = await api.fetchProtectedImageUrl(`/api/telegram/messages/${msg.id}/image`);
      setViewingImageUrl(objUrl);
    } catch (err) {
      setImageLoadError(err instanceof Error ? err.message : 'Impossible de charger la capture.');
    } finally {
      setLoadingImage(false);
    }
  };

  const closeMessageImageModal = () => {
    if (viewingImageUrl) {
      URL.revokeObjectURL(viewingImageUrl);
      setViewingImageUrl(null);
    }
    setViewingImageMsg(null);
    setImageLoadError(null);
  };

  const handleSelectByokProvider = (nextProv: TelegramByokProvider) => {
    setByokProvider(nextProv);
    setByokModel(BYOK_PROVIDER_META[nextProv].defaultModel);
    setByokBaseUrl(BYOK_PROVIDER_META[nextProv].defaultBaseUrl);
    setByokTestResult(null);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSavingSettings(true);
    try {
      const parsedMaxTp = Number(maxTpCount);
      const payload: Record<string, unknown> = {
        global_execution_mode: globalExecMode,
        default_lot: Math.max(0.01, Number(defaultLot) || 0.1),
        default_tp_mode: defaultTpMode,
        auto_tp_rr_ratio: Math.min(10, Math.max(0.5, Number(autoTpRrRatio) || 2.0)),
        max_tp_count: Number.isFinite(parsedMaxTp)
          ? Math.min(20, Math.max(0, Math.floor(parsedMaxTp)))
          : 0,
        auto_close_pending_on_last_tp: autoCloseLastTp,
        polling_interval_sec: Math.min(300, Math.max(5, Number(pollingSec) || 15)),
        parsing_priority: parsingPriority,
        byok_provider: byokProvider,
        byok_model: byokModel.trim() || BYOK_PROVIDER_META[byokProvider].defaultModel,
        byok_base_url: byokBaseUrl.trim(),
      };
      if (botTokenInput.trim()) {
        payload.bot_token = botTokenInput.trim();
      }
      if (byokApiKeyInput.trim()) {
        payload.byok_api_key = byokApiKeyInput.trim();
      }
      await api.request('/api/telegram/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setBotTokenInput('');
      setByokApiKeyInput('');
      onNotify('Paramètres Telegram, Regex Smart Parser et BYOK enregistrés.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur sauvegarde paramètres.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleClearBotToken = async () => {
    if (!canEdit) return;
    setSavingSettings(true);
    try {
      await api.request('/api/telegram/settings', {
        method: 'PUT',
        body: JSON.stringify({ clear_bot_token: true }),
      });
      setBotTestResult(null);
      onNotify('Jeton Bot Telegram supprimé.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur suppression jeton.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleClearByokKey = async () => {
    if (!canEdit) return;
    setSavingSettings(true);
    try {
      await api.request('/api/telegram/settings', {
        method: 'PUT',
        body: JSON.stringify({ clear_byok_key: true }),
      });
      setByokApiKeyInput('');
      setByokTestResult(null);
      onNotify('Clé API BYOK supprimée.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur suppression clé BYOK.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestBot = async () => {
    if (!canEdit) return;
    setTestingBot(true);
    setBotTestResult(null);
    try {
      const payload = botTokenInput.trim() ? { bot_token: botTokenInput.trim() } : {};
      const res = await api.request<{ ok: boolean; message: string }>('/api/telegram/test-bot', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (botTokenInput.trim()) setBotTokenInput('');
      setBotTestResult({ ok: true, message: res.message || 'Mon Bot Telegram connecté.' });
      onNotify(res.message || 'Mon Bot Telegram connecté.', 'success');
      onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Échec du test Bot Telegram.';
      setBotTestResult({ ok: false, message: msg });
      onNotify(msg, 'error');
    } finally {
      setTestingBot(false);
    }
  };

  const handleTestByok = async () => {
    if (!canEdit) return;
    setTestingByok(true);
    setByokTestResult(null);
    try {
      const payload: Record<string, unknown> = {
        byok_provider: byokProvider,
        byok_model: byokModel.trim() || BYOK_PROVIDER_META[byokProvider].defaultModel,
        byok_base_url: byokBaseUrl.trim(),
      };
      if (byokApiKeyInput.trim()) {
        payload.byok_api_key = byokApiKeyInput.trim();
      }
      const res = await api.request<{ ok: boolean; message: string }>('/api/telegram/test-byok', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setByokTestResult({ ok: true, message: res.message || 'Clé BYOK opérationnelle.' });
      onNotify(res.message || 'Clé BYOK opérationnelle.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Échec du test BYOK.';
      setByokTestResult({ ok: false, message: msg });
      onNotify(msg, 'error');
    } finally {
      setTestingByok(false);
    }
  };

  const handleSendPersonalCode = async () => {
    if (!canEdit) return;
    setPersonalBusy(true);
    setPersonalStatusMsg(null);
    try {
      const res = await api.request<{ ok: boolean; message: string }>('/api/telegram/personal/send-code', {
        method: 'POST',
        body: JSON.stringify({
          api_id: personalApiId.trim() ? Number(personalApiId.trim()) : undefined,
          api_hash: personalApiHash.trim() || undefined,
          phone: personalPhone.trim(),
        }),
      });
      setPersonalStep('code_sent');
      setPersonalCode('');
      setPersonalPassword('');
      setPersonalHint('');
      setPersonalStatusMsg({ ok: true, message: res.message });
      onNotify(res.message, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Échec envoi du code Telegram.';
      setPersonalStatusMsg({ ok: false, message: msg });
      onNotify(msg, 'error');
    } finally {
      setPersonalBusy(false);
    }
  };

  const handleVerifyPersonalCode = async () => {
    if (!canEdit) return;
    setPersonalBusy(true);
    setPersonalStatusMsg(null);
    try {
      const res = await api.request<{
        ok: boolean;
        status: 'needs_password' | 'connected';
        hint?: string;
        message: string;
      }>('/api/telegram/personal/verify-code', {
        method: 'POST',
        body: JSON.stringify({
          code: personalCode.trim(),
          password: personalPassword,
        }),
      });

      if (res.status === 'needs_password') {
        setPersonalStep('needs_password');
        setPersonalHint(res.hint || '');
        setPersonalStatusMsg({ ok: true, message: res.message });
        return;
      }

      setPersonalStep('idle');
      setPersonalApiHash('');
      setPersonalCode('');
      setPersonalPassword('');
      setPersonalStatusMsg({ ok: true, message: res.message });
      onNotify(res.message, 'success');
      onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Code ou mot de passe Telegram invalide.';
      setPersonalStatusMsg({ ok: false, message: msg });
      onNotify(msg, 'error');
    } finally {
      setPersonalBusy(false);
    }
  };

  const handleDisconnectPersonal = async () => {
    if (!canEdit) return;
    setPersonalBusy(true);
    try {
      await api.request('/api/telegram/personal/disconnect', { method: 'POST', body: JSON.stringify({}) });
      setPersonalStep('idle');
      setPersonalDialogs(null);
      setPersonalStatusMsg(null);
      onNotify('Compte Telegram personnel déconnecté.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur déconnexion Telegram.', 'error');
    } finally {
      setPersonalBusy(false);
    }
  };

  const handleLoadPersonalDialogs = async () => {
    if (!canEdit) return;
    setLoadingDialogs(true);
    try {
      const res = await api.request<{ ok: boolean; dialogs: TelegramPersonalDialog[] }>(
        '/api/telegram/personal/dialogs'
      );
      setPersonalDialogs(res.dialogs || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Impossible de lister vos canaux Telegram.', 'error');
    } finally {
      setLoadingDialogs(false);
    }
  };

  const handleQuickFollowDialog = async (dlg: TelegramPersonalDialog) => {
    if (!canEdit) return;
    const identifier = dlg.username || dlg.id;
    setAddingDialogId(dlg.id);
    try {
      await api.request('/api/telegram/channels', {
        method: 'POST',
        body: JSON.stringify({
          channel_identifier: identifier,
          label: dlg.title,
          source_mode: 'personal_account',
          signal_content_mode: newSignalContentMode,
          execution_mode: newExecMode,
          tp_mode: newTpMode,
          max_tp_count: newMaxTpCount !== '' ? Number(newMaxTpCount) : null,
          auto_close_pending_on_last_tp: newLastTpPolicy,
        }),
      });
      onNotify(`Canal ${dlg.title} (${identifier}) ajouté via Compte Personnel.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur ajout canal rejoint.', 'error');
    } finally {
      setAddingDialogId(null);
    }
  };

  const handleCopyWebhook = async () => {
    if (!webhookUrl) return;
    const ok = await copyToClipboard(webhookUrl);
    if (ok) {
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 1800);
    } else {
      onNotify('Copie automatique bloquée par le navigateur.', 'error');
    }
  };

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !newIdentifier.trim()) return;
    setAddingChannel(true);
    try {
      await api.request('/api/telegram/channels', {
        method: 'POST',
        body: JSON.stringify({
          channel_identifier: newIdentifier.trim(),
          label: newLabel.trim(),
          source_mode: newSourceMode,
          signal_content_mode: newSignalContentMode,
          execution_mode: newExecMode,
          tp_mode: newTpMode,
          max_tp_count: newMaxTpCount !== '' ? Number(newMaxTpCount) : null,
          auto_close_pending_on_last_tp: newLastTpPolicy,
          master_lot: newMasterLot.trim() ? Number(newMasterLot) : null,
          target_account_ids: newTargets,
        }),
      });
      setNewIdentifier('');
      setNewLabel('');
      setNewSourceMode('auto');
      setNewSignalContentMode('both');
      setNewMaxTpCount('');
      setNewLastTpPolicy('inherit');
      setNewMasterLot('');
      setNewTargets([]);
      setShowNewTargets(false);
      onNotify('Canal Telegram ajouté au suivi.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur ajout canal.', 'error');
    } finally {
      setAddingChannel(false);
    }
  };

  const handleToggleChannel = async (ch: TelegramChannel) => {
    if (!canEdit) return;
    try {
      await api.request(`/api/telegram/channels/${ch.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !ch.enabled }),
      });
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur modification canal.', 'error');
    }
  };

  const handleDeleteChannel = async (ch: TelegramChannel) => {
    if (!canEdit) return;
    try {
      await api.request(`/api/telegram/channels/${ch.id}`, { method: 'DELETE' });
      onNotify(`Canal ${ch.channel_identifier} supprimé.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur suppression canal.', 'error');
    }
  };

  const openEditChannel = (ch: TelegramChannel) => {
    setEditingChannel(ch);
    setEditLabel(ch.label);
    setEditSourceMode(ch.source_mode);
    setEditSignalContentMode(ch.signal_content_mode || 'both');
    setEditExecMode(ch.execution_mode);
    setEditTpMode(ch.tp_mode);
    setEditMaxTpCount(
      ch.max_tp_count !== null && ch.max_tp_count !== undefined ? String(ch.max_tp_count) : ''
    );
    setEditLastTpPolicy(ch.auto_close_pending_on_last_tp || 'inherit');
    setEditMasterLot(ch.master_lot !== null ? ch.master_lot.toFixed(2) : '');
    setEditTargets(ch.target_account_ids || []);
  };

  const handleSaveChannelEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingChannel || !canEdit) return;
    setSavingChannelEdit(true);
    try {
      await api.request(`/api/telegram/channels/${editingChannel.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          label: editLabel.trim(),
          source_mode: editSourceMode,
          signal_content_mode: editSignalContentMode,
          execution_mode: editExecMode,
          tp_mode: editTpMode,
          max_tp_count: editMaxTpCount !== '' ? Number(editMaxTpCount) : null,
          auto_close_pending_on_last_tp: editLastTpPolicy,
          master_lot: editMasterLot.trim() ? Number(editMasterLot) : null,
          target_account_ids: editTargets,
        }),
      });
      setEditingChannel(null);
      onNotify('Canal Telegram mis à jour.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur mise à jour canal.', 'error');
    } finally {
      setSavingChannelEdit(false);
    }
  };

  const handleSyncChannels = async (channelId?: number) => {
    if (!canEdit) return;
    setSyncingChannelId(channelId ?? 'all');
    try {
      const res = await api.request<{ syncedChannels?: number; fetchedCount?: number; newMessagesCount?: number; errors?: string[] }>(
        '/api/telegram/sync',
        {
          method: 'POST',
          body: JSON.stringify(channelId ? { channel_id: channelId } : {}),
        }
      );
      const count = res.newMessagesCount ?? 0;
      onNotify(
        `Synchronisation terminée (${count} nouveau(x) message(s) importé(s)).`,
        res.errors && res.errors.length > 0 && count === 0 ? 'error' : 'success'
      );
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur synchronisation Telegram.', 'error');
    } finally {
      setSyncingChannelId(null);
    }
  };

  const handleTestImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readPaymentProofFile(file);
      setTestImageDataUrl(dataUrl);
      setTestImageName(file.name);
      if (
        testText === SAMPLE_ZONE_SIGNAL ||
        testText === SAMPLE_ZONE_6TP_SIGNAL ||
        testText === SAMPLE_MARKET_SIGNAL ||
        testText === SAMPLE_DERIV_MULTILINE_SIGNAL ||
        testText === SAMPLE_NON_SIGNAL
      ) {
        setTestText('');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur lecture image.', 'error');
    }
  };

  const hasTestInput = Boolean(testImageDataUrl || testText.trim());

  const handleParsePreview = async (execute: boolean, forceAi = false) => {
    if (!canEdit || !hasTestInput) return;
    if (execute) setSendingParsed(true);
    else if (forceAi) setForcingAiPreview(true);
    else setParsingPreview(true);

    try {
      const res = await api.request<{
        executed: boolean;
        parsed?: TelegramParsedSignal;
        validationError?: string | null;
        parse_source?: TelegramParseSource;
        format_saved?: boolean;
        message?: TelegramMessageRecord;
        signalIds?: number[];
      }>('/api/telegram/parse-test', {
        method: 'POST',
        body: JSON.stringify({
          text: testText,
          image_base64: testImageDataUrl || undefined,
          channel_id: testChannelId ? Number(testChannelId) : undefined,
          execute,
          force_ai: forceAi,
          lot: testLot.trim() ? Number(testLot) : undefined,
          tp_mode: testTpMode !== 'inherit' ? testTpMode : undefined,
          execution_mode: testExecMode !== 'inherit' ? testExecMode : undefined,
          max_tp_count: testMaxTpCount !== '' ? Number(testMaxTpCount) : undefined,
        }),
      });

      if (!execute && res.parsed) {
        setPreviewResult({
          parsed: res.parsed,
          validationError: res.validationError || null,
          parseSource: res.parse_source,
          formatSaved: res.format_saved,
        });
        const sourceNote =
          res.parse_source === 'learned_format'
            ? 'Format appris (extraction locale sans IA)'
            : res.parse_source === 'local_parser'
              ? res.format_saved
                ? 'Regex + Smart Parser (Node.js) · Nouveau format enregistré'
                : 'Regex + Smart Parser (Node.js)'
              : res.parse_source === 'byok_vision'
                ? 'BYOK Vision (Capture MT5)'
                : res.parse_source === 'byok'
                  ? res.format_saved
                    ? 'BYOK IA · Nouveau format enregistré'
                    : 'BYOK IA'
                  : res.parse_source === 'gemini_vision'
                    ? 'Vision IA Gemini (Capture MT5)'
                    : res.format_saved
                      ? 'Analyse Gemini IA · Nouveau format enregistré'
                      : 'Analyse Gemini IA';
        onNotify(
          res.parsed.is_valid_signal
            ? `${sourceNote} : ${res.parsed.symbol} ${res.parsed.action} · ${res.parsed.planned_orders?.length || 0} ordre(s).`
            : `Non reconnu comme signal : ${res.parsed.rejection_reason || 'message informatif'}`,
          res.parsed.is_valid_signal ? 'success' : 'error'
        );
        if (res.format_saved || res.parse_source === 'learned_format') {
          onRefresh();
        }
      } else if (execute && res.message) {
        if (res.message.parsed_data) {
          setPreviewResult({
            parsed: res.message.parsed_data,
            validationError: res.message.error_message || null,
            parseSource: res.message.parse_source,
            formatSaved: res.format_saved,
          });
        }
        const count = res.signalIds?.length || res.message.created_signal_ids.length;
        if (count > 0) {
          onNotify(
            `${count} ordre(s) créé(s) dans Ordres Maîtres Répliqués (${res.message.status === 'PENDING_VALIDATION' ? 'En attente de validation' : 'Exécution lancée'})${res.format_saved ? ' · Nouveau format appris enregistré' : ''}.`,
            'success'
          );
        } else {
          onNotify(
            res.message.error_message || 'Message enregistré dans l’historique sans ordre exécuté.',
            'error'
          );
        }
        onRefresh();
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur analyse signal Telegram.', 'error');
    } finally {
      setParsingPreview(false);
      setForcingAiPreview(false);
      setSendingParsed(false);
    }
  };

  const handleMessageAction = async (msgId: number, action: 'approve' | 'reject' | 'reparse') => {
    if (!canEdit) return;
    setBusyMsgId(msgId);
    try {
      await api.request(`/api/telegram/messages/${msgId}/${action}`, { method: 'POST' });
      onNotify(
        action === 'approve'
          ? 'Signal Telegram validé et transmis aux sous-comptes.'
          : action === 'reject'
            ? 'Signal Telegram rejeté.'
            : 'Message réanalysé avec le moteur configuré.',
        'success'
      );
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur action message Telegram.', 'error');
    } finally {
      setBusyMsgId(null);
    }
  };

  const handleDeleteFormat = async (fmt: TelegramSignalFormat) => {
    if (!canDeleteFormats) return;
    setDeletingFormatId(fmt.id);
    try {
      await api.request(`/api/telegram/formats/${fmt.id}`, { method: 'DELETE' });
      onNotify(`Format #${fmt.id} (${fmt.sample_symbol || 'modèle'}) supprimé.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur suppression format.', 'error');
    } finally {
      setDeletingFormatId(null);
    }
  };

  const handleToggleFormatEnabled = async (fmt: TelegramSignalFormat) => {
    if (!canEdit) return;
    setTogglingFormatId(fmt.id);
    try {
      await api.request(`/api/telegram/formats/${fmt.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !fmt.enabled }),
      });
      onNotify(
        `Format #${fmt.id} (${fmt.sample_symbol || 'modèle'}) ${!fmt.enabled ? 'activé' : 'mis en pause'}.`,
        'success'
      );
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur modification état format.', 'error');
    } finally {
      setTogglingFormatId(null);
    }
  };

  const handleRetrainFromExisting = (fmt: TelegramSignalFormat) => {
    setTrainRawText(fmt.sample_raw || '');
    setTrainDefaultSymbol(fmt.extraction_rules?.default_symbol || '');
    setTrainBuyKeywords(fmt.extraction_rules?.buy_keywords?.join(', ') || '');
    setTrainSellKeywords(fmt.extraction_rules?.sell_keywords?.join(', ') || '');
    setTrainSlLabels(fmt.extraction_rules?.sl_labels?.join(', ') || '');
    setTrainTpLabels(fmt.extraction_rules?.tp_labels?.join(', ') || '');
    setTrainAgentNote(fmt.decision_note || fmt.extraction_rules?.agent_note || '');
    setTrainResult(null);
    setShowTrainerForm(true);
    setTimeout(() => {
      trainerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleTrainFormat = async (saveFormat: boolean, forceAi: boolean) => {
    if (!canEdit) return;
    if (trainRawText.trim().length < 6) {
      onNotify('Saisissez un exemple de signal d’au moins 6 caractères.', 'error');
      return;
    }
    if (saveFormat) setTrainSaving(true);
    else setTrainLoading(true);
    try {
      const res = await api.request<{
        ok: boolean;
        saved: boolean;
        signature: string;
        template_preview: string;
        parse_source: TelegramParseSource;
        parsed: TelegramParsedSignal;
        validationError: string | null;
        learned_format_id: number | null;
      }>('/api/telegram/formats/train', {
        method: 'POST',
        body: JSON.stringify({
          raw_text: trainRawText,
          save_format: saveFormat,
          force_ai: forceAi,
          default_symbol: trainDefaultSymbol.trim() || undefined,
          buy_keywords: trainBuyKeywords.trim() || undefined,
          sell_keywords: trainSellKeywords.trim() || undefined,
          sl_labels: trainSlLabels.trim() || undefined,
          tp_labels: trainTpLabels.trim() || undefined,
          agent_note: trainAgentNote.trim() || undefined,
        }),
      });
      setTrainResult(res);
      if (saveFormat) {
        if (res.saved && res.learned_format_id) {
          onNotify(
            `Format #${res.learned_format_id} (${res.parsed.symbol} ${res.parsed.action}) entraîné et enregistré.`,
            'success'
          );
          onRefresh();
        } else {
          onNotify(
            res.parsed.decision_reason ||
              res.parsed.rejection_reason ||
              'L’Agent IA a ignoré ce message : aucun format enregistré.',
            'error'
          );
        }
      } else {
        onNotify(
          res.parsed.is_valid_signal && res.parsed.should_save_signal !== false
            ? `Agent IA : signal retenu (${res.parsed.symbol} ${res.parsed.action}).`
            : `Agent IA : message ignoré (${res.parsed.decision_reason || res.parsed.rejection_reason || 'non-signal'}).`,
          res.parsed.is_valid_signal && res.parsed.should_save_signal !== false ? 'success' : 'error'
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur entraînement Agent IA.', 'error');
    } finally {
      setTrainLoading(false);
      setTrainSaving(false);
    }
  };

  const toggleTargetSelection = (list: number[], id: number) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  return (
    <div className="space-y-5">
      {/* Header & Global Enable Switch + Segmented Sub-Tabs */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Signaux Telegram, Regex Smart Parser & BYOK IA
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Réception des canaux → Formats appris → Regex + Smart Parser Node.js / BYOK (priorité paramétrable) → Ordres Maîtres
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <div
                className={`text-xs font-semibold ${
                  isEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {isEnabled ? 'Telegram ACTIVÉ' : 'Telegram DÉSACTIVÉ'}
              </div>
              <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                {telegramFormats.length} format(s) texte · {telegramVisualExamples.length} visuel(s) · {pendingCount} en attente
              </div>
            </div>
            <button
              type="button"
              disabled={!canEdit || togglingEnabled}
              onClick={handleToggleEnabled}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                isEnabled
                  ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
              } disabled:opacity-50`}
            >
              <Power className="w-3.5 h-3.5" />
              {togglingEnabled ? '...' : isEnabled ? 'Désactiver' : 'Activer'}
            </button>
          </div>
        </div>

        {/* Sub-Tabs Navigation */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('config')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
              subTab === 'config'
                ? 'bg-blue-600 border-blue-600 text-white'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            Configuration & Canaux ({telegramChannels.length})
          </button>

          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
              subTab === 'history'
                ? 'bg-blue-600 border-blue-600 text-white'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Historique & Testeur IA</span>
            {pendingCount > 0 && (
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  subTab === 'history' ? 'text-white' : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                ({pendingCount})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('formats')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
              subTab === 'formats'
                ? 'bg-blue-600 border-blue-600 text-white'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Formats appris ({telegramFormats.length + telegramVisualExamples.length})
          </button>
        </div>
      </div>

      {/* Warning Banners */}
      {!isEnabled && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/70 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>Module Telegram désactivé.</strong> La synchronisation des canaux et l’envoi d’ordres vers Ordres Maîtres Répliqués sont en pause.
            </span>
          </div>
          {canEdit && (
            <button
              type="button"
              disabled={togglingEnabled}
              onClick={handleToggleEnabled}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white whitespace-nowrap"
            >
              {togglingEnabled ? 'Activation...' : 'Activer Telegram'}
            </button>
          )}
        </div>
      )}

      {disabledMasterWarning && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/70 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            <strong>Compte Maître exclu de Telegram :</strong> l’utilisation de Telegram est actuellement désactivée sur votre compte Maître MT5 dans le menu <strong>Comptes MT5</strong>. Réactivez-la pour exécuter les signaux Telegram.
          </span>
        </div>
      )}

      {/* ==================== TAB 1: CONFIGURATION ==================== */}
      {subTab === 'config' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Configuration Telegram, Regex Smart Parser & Clé BYOK
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Paramétrez le jeton Bot Telegram, la priorité d’analyse et votre clé API personnelle (BYOK)
              </p>
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Mode global vers Ordres Maîtres
                  </label>
                  <select
                    disabled={!canEdit}
                    value={globalExecMode}
                    onChange={(e) => setGlobalExecMode(e.target.value as TelegramExecutionMode)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  >
                    <option value="manual">Validation manuelle (Attente)</option>
                    <option value="auto">Exécution automatique immédiate</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Stratégie Multi-TP par défaut
                  </label>
                  <select
                    disabled={!canEdit}
                    value={defaultTpMode}
                    onChange={(e) => setDefaultTpMode(e.target.value as TpMode)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  >
                    <option value="split_lot">{TP_MODE_LABELS.split_lot}</option>
                    <option value="full_lot">{TP_MODE_LABELS.full_lot}</option>
                    <option value="partial_close">{TP_MODE_LABELS.partial_close}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Max TP par signal (0 = tous)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="20"
                    step="1"
                    disabled={!canEdit}
                    value={maxTpCount}
                    onChange={(e) => setMaxTpCount(e.target.value)}
                    title="Nombre maximum de Take Profits exécutés par signal (0 = respecter tous les TP du signal)"
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Lot Maître par défaut
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    disabled={!canEdit}
                    value={defaultLot}
                    onChange={(e) => setDefaultLot(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Ratio TP auto (1:X)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.5"
                    max="10"
                    disabled={!canEdit}
                    value={autoTpRrRatio}
                    onChange={(e) => setAutoTpRrRatio(e.target.value)}
                    title="Ratio Risque/Récompense utilisé si aucun TP n'est visible sur une capture MT5 ou un signal texte"
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Intervalle de scan (sec)
                  </label>
                  <input
                    type="number"
                    min="5"
                    max="300"
                    disabled={!canEdit}
                    value={pollingSec}
                    onChange={(e) => setPollingSec(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Ordres limites si dernier TP touché
                  </label>
                  <select
                    disabled={!canEdit}
                    value={autoCloseLastTp ? 'enabled' : 'disabled'}
                    onChange={(e) => setAutoCloseLastTp(e.target.value === 'enabled')}
                    title="Fermer/annuler automatiquement tous les ordres limites en attente d'un signal dès que le marché touche déjà son dernier TP"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  >
                    <option value="enabled">Annuler / fermer auto</option>
                    <option value="disabled">Désactivé (garder en attente)</option>
                  </select>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={!canEdit || savingSettings}
                    className="w-full sm:w-auto px-5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white whitespace-nowrap"
                  >
                    {savingSettings ? 'Enregistrement...' : 'Enregistrer paramètres'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                {/* Bloc Mon Bot Telegram (personnel au Trader Maître) */}
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Mon Bot Telegram personnel (Canaux privés & Webhook)
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Optionnel pour les canaux publics <span className="font-mono">@nomcanal</span> (synchronisés sans jeton). Requis uniquement pour vos canaux privés <span className="font-mono">-100…</span> ou le Webhook.
                      </p>
                    </div>
                    {telegramSettings?.has_bot_token && (
                      <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                        {telegramSettings.bot_username ? `${telegramSettings.bot_username} · ` : ''}
                        {telegramSettings.bot_token_prefix}
                      </span>
                    )}
                  </div>

                  {telegramSettings?.bot_token_needs_rekey && (
                    <div className="px-2.5 py-1.5 rounded border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-700 dark:text-amber-300">
                      Ancien jeton non déchiffrable suite à un changement de clé. Saisissez votre jeton <span className="font-mono">@BotFather</span> puis cliquez sur « Tester & Enregistrer ».
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="password"
                      autoComplete="off"
                      disabled={!canEdit}
                      value={botTokenInput}
                      onChange={(e) => setBotTokenInput(e.target.value)}
                      placeholder={
                        telegramSettings?.has_bot_token
                          ? 'Saisir un nouveau jeton pour remplacer...'
                          : 'Ex: 123456789:ABCdefGHIjklMNO...'
                      }
                      className="flex-1 min-w-[180px] px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    />
                    {canEdit && (
                      <button
                        type="button"
                        disabled={testingBot || (!botTokenInput.trim() && !telegramSettings?.has_bot_token)}
                        onClick={handleTestBot}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Bot className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        {testingBot
                          ? 'Test...'
                          : botTokenInput.trim()
                            ? 'Tester & Enregistrer'
                            : 'Tester le Bot'}
                      </button>
                    )}
                    {telegramSettings?.has_bot_token && canEdit && (
                      <button
                        type="button"
                        onClick={handleClearBotToken}
                        className="px-2.5 py-2 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
                      >
                        Effacer
                      </button>
                    )}
                  </div>

                  {botTestResult && (
                    <div
                      className={`text-[11px] font-medium ${
                        botTestResult.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {botTestResult.message}
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      URL Webhook Telegram dédiée à votre compte
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={webhookUrl || 'Générée automatiquement'}
                        className="flex-1 px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400"
                      />
                      <button
                        type="button"
                        onClick={handleCopyWebhook}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {copiedWebhook ? 'Copié' : 'Copier'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Bloc Compte Telegram Personnel (MTProto · Simple Abonné) */}
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        Compte Telegram Personnel (Simple Abonné)
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Lisez les canaux privés ou sans aperçu web (ex. <span className="font-mono">@forexelitetrader9</span>) simplement parce que votre compte y est abonné, sans droits admin Bot.
                      </p>
                    </div>
                    {telegramSettings?.personal_connected && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {telegramSettings.personal_username || 'Connecté'}
                      </span>
                    )}
                  </div>

                  {telegramSettings?.personal_needs_rekey && (
                    <div className="px-2.5 py-1.5 rounded border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-700 dark:text-amber-300">
                      Session Telegram personnelle à ré-authentifier suite à un changement de clé serveur.
                    </div>
                  )}

                  {telegramSettings?.personal_connected ? (
                    <div className="space-y-2.5">
                      <div className="px-3 py-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-[#111827] flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {telegramSettings.personal_username}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {telegramSettings.personal_phone_prefix} · API ID {telegramSettings.personal_api_id}
                          </div>
                        </div>
                        {canEdit && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={loadingDialogs}
                              onClick={handleLoadPersonalDialogs}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                            >
                              <List className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                              {loadingDialogs ? 'Chargement...' : 'Lister mes canaux rejoints'}
                            </button>
                            <button
                              type="button"
                              disabled={personalBusy}
                              onClick={handleDisconnectPersonal}
                              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                            >
                              Déconnecter
                            </button>
                          </div>
                        )}
                      </div>

                      {personalDialogs && (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                          {personalDialogs.length === 0 ? (
                            <div className="p-3 text-xs text-slate-500 text-center">
                              Aucun canal ou groupe trouvé sur ce compte Telegram.
                            </div>
                          ) : (
                            personalDialogs.map((dlg) => {
                              const targetId = dlg.username || dlg.id;
                              const alreadyTracked = telegramChannels.some(
                                (c) =>
                                  c.normalized_identifier === targetId.toLowerCase() ||
                                  c.normalized_identifier === dlg.id
                              );
                              return (
                                <div
                                  key={dlg.id}
                                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                                      {dlg.title}
                                    </div>
                                    <div className="font-mono text-[10px] text-slate-500 truncate">
                                      {dlg.username ? `${dlg.username} · ` : ''}
                                      {dlg.id}
                                    </div>
                                  </div>
                                  {alreadyTracked ? (
                                    <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                                      Déjà suivi
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={addingDialogId === dlg.id}
                                      onClick={() => handleQuickFollowDialog(dlg)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 shrink-0 disabled:opacity-50"
                                    >
                                      <Plus className="w-3 h-3" />
                                      {addingDialogId === dlg.id ? '...' : 'Suivre'}
                                    </button>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  ) : telegramSettings?.runtime_mode === 'cloudflare-webhook-only' ? (
                    <div className="px-3 py-2.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-[11px] text-blue-800 dark:text-blue-200 leading-relaxed">
                      <strong>Mode Cloudflare Workers actif :</strong> la connexion MTProto personnelle
                      (socket TCP permanent) n’est pas disponible sur Cloudflare Workers. Utilisez
                      l’URL <strong>Webhook HTTPS</strong> ci-dessus pour recevoir vos signaux en
                      temps réel sur D1, ou lancez le serveur local <span className="font-mono">npm run dev</span> pour MTProto.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="number"
                          disabled={!canEdit || personalBusy}
                          value={personalApiId}
                          onChange={(e) => setPersonalApiId(e.target.value)}
                          placeholder="API ID (my.telegram.org)"
                          className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                        />
                        <input
                          type="password"
                          autoComplete="off"
                          disabled={!canEdit || personalBusy}
                          value={personalApiHash}
                          onChange={(e) => setPersonalApiHash(e.target.value)}
                          placeholder="API Hash"
                          className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                        />
                        <input
                          type="tel"
                          disabled={!canEdit || personalBusy}
                          value={personalPhone}
                          onChange={(e) => setPersonalPhone(e.target.value)}
                          placeholder="Tél. ex: +33612345678"
                          className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                        />
                      </div>

                      {personalStep !== 'idle' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            disabled={!canEdit || personalBusy}
                            value={personalCode}
                            onChange={(e) => setPersonalCode(e.target.value)}
                            placeholder="Code reçu dans Telegram (ex: 12345)"
                            className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                          />
                          {personalStep === 'needs_password' && (
                            <input
                              type="password"
                              disabled={!canEdit || personalBusy}
                              value={personalPassword}
                              onChange={(e) => setPersonalPassword(e.target.value)}
                              placeholder={
                                personalHint
                                  ? `Mot de passe 2FA (indice : ${personalHint})`
                                  : 'Mot de passe 2FA Telegram'
                              }
                              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                            />
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {canEdit && (
                          <button
                            type="button"
                            disabled={personalBusy || !personalPhone.trim() || !personalApiId.trim()}
                            onClick={handleSendPersonalCode}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            {personalBusy && personalStep === 'idle'
                              ? 'Envoi...'
                              : personalStep === 'idle'
                                ? 'Envoyer le code Telegram'
                                : 'Renvoyer le code'}
                          </button>
                        )}
                        {personalStep !== 'idle' && canEdit && (
                          <button
                            type="button"
                            disabled={personalBusy}
                            onClick={handleVerifyPersonalCode}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {personalBusy ? 'Vérification...' : 'Valider la connexion'}
                          </button>
                        )}
                      </div>

                      {personalStatusMsg && (
                        <div
                          className={`text-[11px] font-medium ${
                            personalStatusMsg.ok
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {personalStatusMsg.message}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Bloc Priorité d'Analyse (Regex + Smart Parser Node.js & BYOK) */}
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      Priorité d’Analyse : Regex + Smart Parser (Node.js) & BYOK
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Par défaut, le moteur Regex + Smart Parser Node.js extrait instantanément le signal (&lt; 1 ms), avec repli optionnel vers votre propre clé API (BYOK) pour les formats atypiques ou captures MT5.
                    </p>
                  </div>
                </div>

                {/* 4-way Priority Selector */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2">
                  {(
                    [
                      'regex_smart_then_byok',
                      'byok_then_regex',
                      'regex_only',
                      'byok_only',
                    ] as TelegramParsingPriority[]
                  ).map((prio) => {
                    const active = parsingPriority === prio;
                    return (
                      <button
                        key={prio}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => setParsingPriority(prio)}
                        className={`text-left px-3 py-2.5 rounded-lg border transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/30 dark:border-blue-500'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-semibold ${
                              active ? 'text-blue-700 dark:text-blue-300' : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {PARSING_PRIORITY_META[prio].label}
                          </span>
                          {active && (
                            <span className="text-[10px] font-mono uppercase text-blue-600 dark:text-blue-400 shrink-0">
                              Actif
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          {PARSING_PRIORITY_META[prio].desc}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* BYOK Configuration Panel */}
                {parsingPriority !== 'regex_only' ? (
                  <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        <KeyRound className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>Clé API Personnelle (BYOK · Bring Your Own Key)</span>
                      </div>
                      <div className="text-[11px] font-mono">
                        {telegramSettings?.has_byok_key ? (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            Clé enregistrée ({telegramSettings.byok_key_prefix || 'chiffrée'})
                          </span>
                        ) : telegramSettings?.byok_key_needs_rekey ? (
                          <span className="text-amber-600 dark:text-amber-400">
                            Re-saisie requise suite à rotation clé serveur
                          </span>
                        ) : byokProvider === 'gemini' && telegramSettings?.gemini_configured ? (
                          <span className="text-blue-600 dark:text-blue-400">
                            Clé serveur GEMINI_API_KEY disponible en repli
                          </span>
                        ) : (
                          <span className="text-slate-400">Aucune clé personnelle enregistrée</span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                      <div className="md:col-span-3">
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Fournisseur BYOK
                        </label>
                        <select
                          disabled={!canEdit}
                          value={byokProvider}
                          onChange={(e) => handleSelectByokProvider(e.target.value as TelegramByokProvider)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        >
                          {(Object.keys(BYOK_PROVIDER_META) as TelegramByokProvider[]).map((provKey) => (
                            <option key={provKey} value={provKey}>
                              {BYOK_PROVIDER_META[provKey].label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-5">
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Clé API BYOK ({BYOK_PROVIDER_META[byokProvider].label})
                        </label>
                        <input
                          type="password"
                          autoComplete="off"
                          disabled={!canEdit}
                          value={byokApiKeyInput}
                          onChange={(e) => setByokApiKeyInput(e.target.value)}
                          placeholder={
                            telegramSettings?.has_byok_key
                              ? 'Saisir une nouvelle clé pour remplacer...'
                              : BYOK_PROVIDER_META[byokProvider].keyPlaceholder
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Modèle IA
                        </label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={byokModel}
                          onChange={(e) => setByokModel(e.target.value)}
                          placeholder={BYOK_PROVIDER_META[byokProvider].defaultModel}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>
                    </div>

                    {byokProvider !== 'gemini' && (
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          URL Base API compatible OpenAI{' '}
                          {byokProvider === 'openai_compatible' ? '(obligatoire)' : '(optionnel — défaut prérempli)'}
                        </label>
                        <input
                          type="url"
                          disabled={!canEdit}
                          value={byokBaseUrl}
                          onChange={(e) => setByokBaseUrl(e.target.value)}
                          placeholder={
                            BYOK_PROVIDER_META[byokProvider].defaultBaseUrl || 'https://api.votre-fournisseur.com/v1'
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {canEdit && (
                          <button
                            type="button"
                            disabled={testingByok}
                            onClick={handleTestByok}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                            {testingByok ? 'Test BYOK...' : 'Tester clé BYOK'}
                          </button>
                        )}
                        {telegramSettings?.has_byok_key && canEdit && (
                          <button
                            type="button"
                            disabled={savingSettings}
                            onClick={handleClearByokKey}
                            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
                          >
                            Supprimer la clé
                          </button>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Cliquez sur <strong>Enregistrer paramètres</strong> pour sauvegarder la clé chiffrée et la priorité.
                      </span>
                    </div>

                    {byokTestResult && (
                      <div
                        className={`text-[11px] font-medium ${
                          byokTestResult.ok
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {byokTestResult.message}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-[11px] text-slate-600 dark:text-slate-300">
                    <strong>Mode 100 % Node.js sans appel externe :</strong> le moteur Regex + Smart Parser extrait instantanément les signaux texte (symbole, BUY/SELL, entrée simple ou zone, SL et TP1..TPN) en moins d’1 ms. Sélectionnez un mode avec BYOK si vous souhaitez analyser des captures d’écran MT5.
                  </div>
                )}

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    L’Agent IA (Regex + Smart Parser Node.js & BYOK) décide seul de retenir ou d’ignorer chaque message et d’enregistrer les nouveaux formats.
                  </span>
                  <span>
                    Zone : répartit <span className="font-mono">N</span> entrées uniformément (<span className="font-mono">N</span> = nb de TP exécutés), du plus proche (<span className="font-mono">TP1</span>) au plus éloigné (<span className="font-mono">TPN</span>) avec le même SL
                  </span>
                </div>
              </div>
            </form>
          </div>

          {/* Followed Telegram Channels */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Canaux Telegram Suivis ({telegramChannels.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Canal public (<span className="font-mono">@nomcanal</span>) : sans jeton Bot. Canal simple abonné sans aperçu web (ex. <span className="font-mono">@forexelitetrader9</span>) : via votre <strong>Compte Telegram Personnel</strong>.
                </p>
              </div>
              <button
                type="button"
                disabled={!canEdit || !isEnabled || syncingChannelId !== null || telegramChannels.length === 0}
                onClick={() => handleSyncChannels()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingChannelId === 'all' ? 'animate-spin' : ''}`} />
                {syncingChannelId === 'all' ? 'Synchronisation...' : 'Synchroniser maintenant'}
              </button>
            </div>

            {canEdit && (
              <form
                onSubmit={handleAddChannel}
                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      @nomcanal public ou -IDCanal privé
                    </label>
                    <input
                      type="text"
                      required
                      value={newIdentifier}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewIdentifier(val);
                        if (/^-?\d+$/.test(val.trim()) && newSourceMode === 'public_web') {
                          setNewSourceMode(telegramSettings?.personal_connected ? 'personal_account' : 'auto');
                        }
                      }}
                      placeholder="@forexelitetrader9 ou -1001234567890"
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Libellé (optionnel)
                    </label>
                    <input
                      type="text"
                      value={newLabel}
                      onChange={(e) => setNewLabel(e.target.value)}
                      placeholder="Ex: Forex Elite Trader"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Source de lecture
                    </label>
                    <select
                      value={newSourceMode}
                      onChange={(e) => setNewSourceMode(e.target.value as TelegramSourceMode)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    >
                      <option value="auto">Auto (Bot / Public / Perso)</option>
                      <option value="personal_account">Compte Telegram Personnel (Simple Abonné)</option>
                      <option value="public_web">Canal public suivi (sans jeton Bot)</option>
                      <option value="bot_api">Mon Bot Telegram (ID privé -100…)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Type de signal du canal
                    </label>
                    <select
                      value={newSignalContentMode}
                      onChange={(e) => setNewSignalContentMode(e.target.value as TelegramSignalContentMode)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    >
                      <option value="both">Texte & Image (Défaut · Graphiques & Cartes)</option>
                      <option value="text">Texte uniquement</option>
                      <option value="image">Image uniquement (Graphiques & Cartes)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Mode exécution
                    </label>
                    <select
                      value={newExecMode}
                      onChange={(e) => setNewExecMode(e.target.value as TelegramChannelExecutionMode)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    >
                      <option value="inherit">Hériter global</option>
                      <option value="auto">Automatique</option>
                      <option value="manual">Validation manuelle</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Mode Multi-TP
                    </label>
                    <select
                      value={newTpMode}
                      onChange={(e) => setNewTpMode(e.target.value as TelegramChannelTpMode)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    >
                      <option value="inherit">Hériter global</option>
                      <option value="split_lot">{TP_MODE_LABELS.split_lot}</option>
                      <option value="full_lot">{TP_MODE_LABELS.full_lot}</option>
                      <option value="partial_close">{TP_MODE_LABELS.partial_close}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Max TP canal (opt.)
                    </label>
                    <select
                      value={newMaxTpCount}
                      onChange={(e) => setNewMaxTpCount(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    >
                      <option value="">Hériter global</option>
                      <option value="0">Tous les TP (0)</option>
                      {MAX_TP_PRESET_OPTIONS.map((n) => (
                        <option key={n} value={String(n)}>
                          Max {n} TP
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Limite si dernier TP touché
                    </label>
                    <select
                      value={newLastTpPolicy}
                      onChange={(e) => setNewLastTpPolicy(e.target.value as TelegramChannelLastTpPolicy)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    >
                      <option value="inherit">Hériter global</option>
                      <option value="enabled">Annuler / fermer auto</option>
                      <option value="disabled">Désactivé</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Lot Maître canal (opt.)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={newMasterLot}
                      onChange={(e) => setNewMasterLot(e.target.value)}
                      placeholder={`Défaut (${defaultLot})`}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={addingChannel}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {addingChannel ? 'Ajout...' : 'Ajouter canal'}
                  </button>
                </div>

                {clientAccounts.length > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowNewTargets((v) => !v)}
                      className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {showNewTargets
                        ? 'Masquer le ciblage sous-comptes'
                        : `Ciblage sous-comptes (${newTargets.length === 0 ? 'comptes actifs Telegram par défaut' : `${newTargets.length} sélectionné(s)`})`}
                    </button>
                    {showNewTargets && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {clientAccounts.map((acc) => (
                          <label
                            key={acc.id}
                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-[11px] cursor-pointer ${
                              !acc.telegram_enabled ? 'opacity-60' : ''
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={newTargets.includes(acc.id)}
                              onChange={() => setNewTargets((prev) => toggleTargetSelection(prev, acc.id))}
                              className="rounded border-slate-300 text-blue-600"
                            />
                            <span>
                              {acc.label}
                              {!acc.telegram_enabled ? ' (Telegram exclu)' : ''}
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3">Canal</th>
                    <th className="py-2 pr-3">Source / Règles</th>
                    <th className="py-2 pr-3 text-right">Winrate & Profit/Perte</th>
                    <th className="py-2 pr-3">Dernière synchro</th>
                    <th className="py-2 pr-3">Statut</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {telegramChannels.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        Aucun canal Telegram suivi. Ajoutez <span className="font-mono">@nomcanal</span> ou un ID <span className="font-mono">-100…</span> ci-dessus.
                      </td>
                    </tr>
                  ) : (
                    telegramChannels.map((ch) => (
                      <tr key={ch.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{ch.label}</div>
                          <div className="font-mono text-[11px] text-slate-500">{ch.channel_identifier}</div>
                        </td>
                        <td className="py-2.5 pr-3 text-[11px]">
                          <div className="text-slate-700 dark:text-slate-300">
                            {SOURCE_MODE_LABELS[ch.source_mode]} · {SIGNAL_CONTENT_MODE_LABELS[ch.signal_content_mode || 'both']} · {EXEC_MODE_LABELS[ch.execution_mode]}
                          </div>
                          <div className="font-mono text-slate-500 tabular-nums">
                            {ch.tp_mode === 'inherit' ? 'TP global' : TP_MODE_LABELS[ch.tp_mode]} ·{' '}
                            {ch.max_tp_count === null || ch.max_tp_count === undefined
                              ? 'Max TP global'
                              : ch.max_tp_count === 0
                                ? 'Tous TP'
                                : `Max ${ch.max_tp_count} TP`}{' '}
                            · Lot {ch.master_lot !== null && ch.master_lot !== undefined ? Number(ch.master_lot).toFixed(2) : 'global'}
                            {ch.auto_close_pending_on_last_tp && ch.auto_close_pending_on_last_tp !== 'inherit'
                              ? ` · ${LAST_TP_POLICY_LABELS[ch.auto_close_pending_on_last_tp]}`
                              : ''}
                            {(ch.target_account_ids || []).length > 0 ? ` · ${(ch.target_account_ids || []).length} compte(s)` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setJournalChannel(ch)}
                            title="Voir le journal détaillé des signaux et profits/pertes de ce canal"
                            className="inline-block text-right rounded-md px-1.5 py-1 -mx-1.5 -my-1 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                          >
                            {ch.stats && ch.stats.closed_trades > 0 ? (
                              <div>
                                <div>
                                  <span
                                    className={`font-semibold ${
                                      ch.stats.winrate >= 50
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : ch.stats.winrate >= 40
                                          ? 'text-amber-600 dark:text-amber-400'
                                          : 'text-red-600 dark:text-red-400'
                                    }`}
                                  >
                                    {ch.stats.winrate.toFixed(1)}%
                                  </span>
                                  <span className="text-slate-400 mx-1">·</span>
                                  <span
                                    className={`font-semibold ${
                                      ch.stats.total_profit >= 0
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-red-600 dark:text-red-400'
                                    }`}
                                  >
                                    {formatSignedMoney(ch.stats.total_profit)}
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                  <span className="text-emerald-600 dark:text-emerald-400">
                                    {ch.stats.winning_trades}G
                                  </span>
                                  {' / '}
                                  <span className="text-red-600 dark:text-red-400">
                                    {ch.stats.losing_trades}P
                                  </span>
                                  {' · '}
                                  {ch.stats.closed_trades} clôturé(s)
                                </div>
                              </div>
                            ) : (
                              <div>
                                <div className="text-slate-400">—</div>
                                <div className="text-[10px] text-slate-400">
                                  {ch.stats?.signals_count || 0} signal(ux)
                                </div>
                              </div>
                            )}
                          </button>
                        </td>
                        <td className="py-2.5 pr-3 text-[11px] font-mono text-slate-500 tabular-nums">
                          <div>{ch.last_synced_at ? formatDateTime(ch.last_synced_at) : 'Jamais'}</div>
                          {ch.last_external_message_id > 0 && (
                            <div className="text-[10px] text-slate-400">Msg #{ch.last_external_message_id}</div>
                          )}
                          {ch.last_error && (
                            <div title={ch.last_error} className="text-[10px] font-sans text-red-500 max-w-[200px] truncate">
                              {ch.last_error}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => handleToggleChannel(ch)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border ${
                              ch.enabled
                                ? 'border-emerald-200 dark:border-emerald-900 text-emerald-600 dark:text-emerald-400'
                                : 'border-slate-300 dark:border-slate-700 text-slate-400'
                            }`}
                          >
                            <Power className="w-3 h-3" />
                            {ch.enabled ? 'Actif' : 'Pause'}
                          </button>
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setJournalChannel(ch)}
                              title="Journal détaillé des signaux et profits/pertes"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              <BookOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                              Journal
                            </button>
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  disabled={!isEnabled || syncingChannelId !== null}
                                  onClick={() => handleSyncChannels(ch.id)}
                                  title="Synchroniser ce canal"
                                  className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                                >
                                  <RefreshCw
                                    className={`w-3.5 h-3.5 ${syncingChannelId === ch.id ? 'animate-spin' : ''}`}
                                  />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditChannel(ch)}
                                  title="Configurer"
                                  className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteChannel(ch)}
                                  title="Supprimer"
                                  className="p-1.5 rounded border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: HISTORIQUE & TESTEUR IA ==================== */}
      {subTab === 'history' && (
        <div className="space-y-5">
          {/* AI Gemini & Cache Tester */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Testeur d’Analyse ({PARSING_PRIORITY_META[parsingPriority].label}) & Cache Formats
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Vérifie d’abord si un format enregistré correspond (extraction locale), sinon applique la priorité configurée ({PARSING_PRIORITY_META[parsingPriority].label})
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setTestText(SAMPLE_DERIV_MULTILINE_SIGNAL)}
                  className="px-2 py-1 text-[11px] rounded border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 whitespace-nowrap"
                >
                  Exemple Deriv Multi-Ligne
                </button>
                <button
                  type="button"
                  onClick={() => setTestText(SAMPLE_ZONE_6TP_SIGNAL)}
                  className="px-2 py-1 text-[11px] rounded border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/30 whitespace-nowrap"
                >
                  Exemple Zone 6 TPs
                </button>
                <button
                  type="button"
                  onClick={() => setTestText(SAMPLE_ZONE_SIGNAL)}
                  className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Exemple Zone + 3 TPs
                </button>
                <button
                  type="button"
                  onClick={() => setTestText(SAMPLE_MARKET_SIGNAL)}
                  className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Exemple Marché
                </button>
                <button
                  type="button"
                  onClick={() => setTestText(SAMPLE_NON_SIGNAL)}
                  className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Exemple Non-Signal
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              <div className="xl:col-span-6 space-y-3">
                <textarea
                  rows={4}
                  value={testText}
                  onChange={(e) => setTestText(e.target.value)}
                  placeholder="Collez un message Telegram multi-lignes (Forex, Or, Deriv Boom/Crash/Step/Volatility ou légende d’image)..."
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />

                {/* Telegram Image (MT5 chart or text card) upload zone */}
                <div className="p-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B0F17]">
                  {testImageDataUrl ? (
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={testImageDataUrl}
                          alt="Aperçu image Telegram"
                          className="w-12 h-12 object-cover rounded border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                            {testImageName || 'Image Telegram prête pour analyse Vision'}
                          </div>
                          <div className="text-[11px] text-violet-600 dark:text-violet-400">
                            Analyse Vision activée (graphique MT5 ou carte texte · TP Auto 1:{autoTpRrRatio})
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setTestImageDataUrl(null);
                          setTestImageName('');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                      >
                        <X className="w-3 h-3" />
                        Retirer
                      </button>
                    </div>
                  ) : (
                    <label className="flex items-center justify-between gap-2 cursor-pointer text-xs text-slate-600 dark:text-slate-300">
                      <div className="flex items-center gap-2">
                        <Upload className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                        <span>
                          Importer une image Telegram (Graphique MT5 ou Carte texte){' '}
                          <span className="text-slate-400">(PNG, JPG, WEBP · max 5 Mo)</span>
                        </span>
                      </div>
                      <span className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] whitespace-nowrap">
                        Choisir image
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={handleTestImageChange}
                        className="sr-only"
                      />
                    </label>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Canal (opt.)</label>
                    <select
                      value={testChannelId}
                      onChange={(e) => setTestChannelId(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    >
                      <option value="">Manuel</option>
                      {telegramChannels.map((ch) => (
                        <option key={ch.id} value={String(ch.id)}>
                          {ch.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Lot Maître</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={testLot}
                      onChange={(e) => setTestLot(e.target.value)}
                      placeholder={defaultLot}
                      className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Multi-TP</label>
                    <select
                      value={testTpMode}
                      onChange={(e) => setTestTpMode(e.target.value as TpMode | 'inherit')}
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    >
                      <option value="inherit">Défaut</option>
                      <option value="split_lot">Divisé</option>
                      <option value="full_lot">Complet</option>
                      <option value="partial_close">Partiel</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Max TP</label>
                    <select
                      value={testMaxTpCount}
                      onChange={(e) => setTestMaxTpCount(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    >
                      <option value="">Défaut</option>
                      <option value="0">Tous (0)</option>
                      {MAX_TP_PRESET_OPTIONS.map((n) => (
                        <option key={n} value={String(n)}>
                          {n} TP
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Passage</label>
                    <select
                      value={testExecMode}
                      onChange={(e) => setTestExecMode(e.target.value as 'auto' | 'manual' | 'inherit')}
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    >
                      <option value="inherit">Défaut</option>
                      <option value="manual">Validation</option>
                      <option value="auto">Auto</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={!canEdit || parsingPreview || forcingAiPreview || sendingParsed || !hasTestInput}
                    onClick={() => handleParsePreview(false, false)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    {parsingPreview
                      ? 'Analyse...'
                      : testImageDataUrl
                        ? 'Analyser Image (Vision)'
                        : 'Analyser (Cache / Agent)'}
                  </button>
                  <button
                    type="button"
                    disabled={
                      !canEdit ||
                      parsingPreview ||
                      forcingAiPreview ||
                      sendingParsed ||
                      !hasTestInput ||
                      Boolean(testImageDataUrl) ||
                      parsingPriority === 'regex_only'
                    }
                    onClick={() => handleParsePreview(false, true)}
                    title="Ignorer le cache formats et forcer l’analyse via votre clé BYOK"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {forcingAiPreview ? 'Analyse...' : `Forcer BYOK (${BYOK_PROVIDER_META[byokProvider].label})`}
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit || !isEnabled || parsingPreview || forcingAiPreview || sendingParsed || !hasTestInput}
                    onClick={() => handleParsePreview(true, false)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {sendingParsed ? 'Envoi...' : 'Envoyer Ordres Maîtres'}
                  </button>
                </div>
              </div>

              <div className="xl:col-span-6">
                {previewResult ? (
                  <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-2.5 text-xs h-full">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold flex items-center gap-1.5">
                        {previewResult.parsed.is_valid_signal ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                            <span>
                              {previewResult.parsed.symbol} · {previewResult.parsed.action} ({previewResult.parsed.execution_kind})
                            </span>
                            {previewResult.parsed.broker_symbol &&
                              previewResult.parsed.broker_symbol !== previewResult.parsed.symbol && (
                                <span className="font-mono text-[11px] text-teal-600 dark:text-teal-400">
                                  → MT5: {previewResult.parsed.broker_symbol}
                                </span>
                              )}
                          </>
                        ) : (
                          <>
                            <XCircle className="w-4 h-4 text-slate-500" />
                            <span>Non-signal ignoré</span>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[11px]">
                        {previewResult.parseSource && previewResult.parseSource !== 'none' && (
                          <span
                            className={`font-semibold ${
                              PARSE_SOURCE_LABELS[previewResult.parseSource]?.className || 'text-slate-500'
                            }`}
                          >
                            {PARSE_SOURCE_LABELS[previewResult.parseSource]?.label || previewResult.parseSource}
                          </span>
                        )}
                        {previewResult.parsed.image_kind && previewResult.parsed.image_kind !== 'non_signal' && (
                          <span className="font-mono text-violet-600 dark:text-violet-400">
                            · {previewResult.parsed.image_kind === 'chart' ? 'Graphique MT5' : 'Carte texte'}
                          </span>
                        )}
                        <span className="font-mono text-slate-500 tabular-nums">
                          · Confiance {(previewResult.parsed.confidence * 100).toFixed(0)}%
                        </span>
                      </div>
                    </div>

                    {previewResult.parsed.preanalysis && (
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        Pré-analyse multi-ligne : {previewResult.parsed.preanalysis.kept_lines}/
                        {previewResult.parsed.preanalysis.total_lines} ligne(s) utile(s)
                        {previewResult.parsed.preanalysis.noise_lines_filtered > 0
                          ? ` (${previewResult.parsed.preanalysis.noise_lines_filtered} bruit filtré)`
                          : ''}
                      </div>
                    )}

                    {previewResult.formatSaved && (
                      <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        Décision Agent IA : signal retenu et format entraîné dans « Formats appris » pour extraction locale instantanée.
                      </div>
                    )}

                    {previewResult.parsed.decision_reason && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="font-medium text-slate-700 dark:text-slate-200">Décision Agent :</span>{' '}
                        {previewResult.parsed.decision_reason}
                      </div>
                    )}

                    {!previewResult.parsed.is_valid_signal &&
                      previewResult.parsed.rejection_reason &&
                      previewResult.parsed.rejection_reason !== previewResult.parsed.decision_reason && (
                        <div className="text-slate-600 dark:text-slate-300">{previewResult.parsed.rejection_reason}</div>
                      )}

                    {previewResult.validationError && (
                      <div className="text-red-600 dark:text-red-400 font-medium">{previewResult.validationError}</div>
                    )}

                    {previewResult.parsed.is_valid_signal && (
                      <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums flex flex-wrap gap-x-3 gap-y-1">
                        {previewResult.parsed.chart_current_price ? (
                          <span>
                            Prix capture :{' '}
                            {previewResult.parsed.chart_current_price.toFixed(
                              getSymbolSpec(previewResult.parsed.symbol).digits
                            )}
                          </span>
                        ) : (
                          <span>
                            Prix marché :{' '}
                            {marketPrices[previewResult.parsed.symbol]
                              ? `${marketPrices[previewResult.parsed.symbol].bid.toFixed(getSymbolSpec(previewResult.parsed.symbol).digits)} / ${marketPrices[previewResult.parsed.symbol].ask.toFixed(getSymbolSpec(previewResult.parsed.symbol).digits)}`
                              : 'Réf.'}
                          </span>
                        )}
                        <span>SL : {previewResult.parsed.sl ?? '—'}</span>
                        <span>
                          TPs :{' '}
                          {(() => {
                            const list =
                              previewResult.parsed.tp_targets && previewResult.parsed.tp_targets.length > 0
                                ? previewResult.parsed.tp_targets
                                : [previewResult.parsed.tp1, previewResult.parsed.tp2, previewResult.parsed.tp3].filter(
                                    (v): v is number => v !== null
                                  );
                            return list.length > 0
                              ? `${list.length} TP (${list.join(' / ')})`
                              : `Auto 1:${autoTpRrRatio}`;
                          })()}
                        </span>
                      </div>
                    )}

                    {previewResult.parsed.planned_orders && previewResult.parsed.planned_orders.length > 0 && (
                      <div className="overflow-x-auto pt-1">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] text-slate-500">
                              <th className="py-1 pr-2">Zone & TP attribué</th>
                              <th className="py-1 pr-2">Type</th>
                              <th className="py-1 pr-2 text-right">Entrée</th>
                              <th className="py-1 pr-2 text-right">Lot</th>
                              <th className="py-1 text-right">SL / TP cible</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800 text-[11px] font-mono tabular-nums">
                            {previewResult.parsed.planned_orders.map((po, idx) => {
                              const digits = getSymbolSpec(previewResult.parsed.symbol || 'EURUSD').digits;
                              const rowTps =
                                po.tp_targets && po.tp_targets.length > 0
                                  ? po.tp_targets
                                  : [po.tp1, po.tp2, po.tp3].filter((v): v is number => v !== null);
                              return (
                                <tr key={idx}>
                                  <td className="py-1 pr-2 font-sans text-slate-600 dark:text-slate-300">
                                    <span>{po.tp_label || ZONE_ROLE_LABELS[po.zone_role] || po.zone_role}</span>
                                    {po.tp_auto_calculated && (
                                      <span className="ml-1.5 font-mono text-[10px] font-semibold text-violet-600 dark:text-violet-400">
                                        (Auto)
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-1 pr-2 font-semibold">{po.order_type}</td>
                                  <td className="py-1 pr-2 text-right">{po.entry_price.toFixed(digits)}</td>
                                  <td className="py-1 pr-2 text-right">{po.lot.toFixed(2)}</td>
                                  <td className="py-1 text-right">
                                    <span className="text-red-500">{po.sl ? po.sl.toFixed(digits) : '—'}</span>
                                    {' / '}
                                    <span className="text-emerald-600 dark:text-emerald-400">
                                      {rowTps.map((v) => v.toFixed(digits)).join('·') || '—'}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-5 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center h-full text-center">
                    Saisissez un message texte ou importez une capture MT5 puis cliquez sur « Analyser » pour prévisualiser les ordres, les niveaux SL et le TP automatique (1:{autoTpRrRatio}).
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Followed Telegram Message History */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Historique des Messages Telegram Suivis ({displayedMessages.length}/{filteredMessages.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Traçabilité complète des messages reçus, source d’analyse (Format appris ou Agent IA) et liens vers Ordres Maîtres Répliqués
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | TelegramMessageStatus)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="ALL">Tous les statuts</option>
                  <option value="PENDING_VALIDATION">En attente validation</option>
                  <option value="VALID_EXECUTED">Exécutés</option>
                  <option value="IGNORED_NON_SIGNAL">Ignorés (non-signal)</option>
                  <option value="INVALID_PRICES">Prix invalides</option>
                  <option value="AI_ERROR">Erreurs analyse</option>
                  <option value="REJECTED_MANUAL">Rejetés</option>
                </select>

                <select
                  value={channelFilter}
                  onChange={(e) => setChannelFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="ALL">Tous les canaux</option>
                  {telegramChannels.map((ch) => (
                    <option key={ch.id} value={String(ch.id)}>
                      {ch.label} ({ch.channel_identifier})
                    </option>
                  ))}
                </select>

                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher symbole, texte..."
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />

                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                  {([10, 20, 50] as const).map((lim) => (
                    <button
                      key={lim}
                      type="button"
                      onClick={() => setMessagesLimit(lim)}
                      className={`px-2 py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap ${
                        messagesLimit === lim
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
                    <th className="py-2.5 pr-3">Date / Canal</th>
                    <th className="py-2.5 pr-3">Message Telegram</th>
                    <th className="py-2.5 pr-3">Analyse & Source</th>
                    <th className="py-2.5 pr-3">Statut</th>
                    <th className="py-2.5 pr-3">Ordres Maîtres</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {displayedMessages.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        Aucun message Telegram enregistré pour ces filtres.
                      </td>
                    </tr>
                  ) : (
                    displayedMessages.map((msg) => {
                      const statusMeta = MSG_STATUS_META[msg.status] || {
                        label: msg.status,
                        className: 'text-slate-500',
                      };
                      const parseMeta =
                        PARSE_SOURCE_LABELS[msg.parse_source || 'none'] ?? {
                          label: '—',
                          className: 'text-slate-400',
                        };
                      const parsed = msg.parsed_data;
                      const digits = parsed?.symbol ? getSymbolSpec(parsed.symbol).digits : 2;
                      const isBusy = busyMsgId === msg.id;

                      return (
                        <tr key={msg.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 align-top">
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <div className="font-medium text-slate-900 dark:text-slate-100">{msg.channel_label}</div>
                            <div className="font-mono text-[10px] text-slate-400">{msg.channel_identifier}</div>
                            <div className="font-mono text-[10px] text-slate-500 tabular-nums mt-0.5">
                              {formatDateTime(msg.message_date || msg.created_at)}
                            </div>
                          </td>

                          <td className="py-2.5 pr-3 max-w-[300px]">
                            <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 dark:text-slate-200 line-clamp-4">
                              {msg.raw_text}
                            </pre>
                            {msg.has_image && (
                              <button
                                type="button"
                                onClick={() => openMessageImageModal(msg)}
                                className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border border-violet-200 dark:border-violet-900/70 text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/30"
                              >
                                <Eye className="w-3 h-3" />
                                Voir image signal
                              </button>
                            )}
                          </td>

                          <td className="py-2.5 pr-3">
                            {msg.parse_source && msg.parse_source !== 'none' && (
                              <div className={`text-[10px] font-semibold mb-0.5 ${parseMeta.className}`}>
                                {parseMeta.label}
                                {msg.learned_format_id ? ` #${msg.learned_format_id}` : ''}
                                {parsed?.image_kind && parsed.image_kind !== 'non_signal'
                                  ? ` · ${parsed.image_kind === 'chart' ? 'Graphique MT5' : 'Carte texte'}`
                                  : ''}
                              </div>
                            )}
                            {parsed?.visual_example_ids && parsed.visual_example_ids.length > 0 && (
                              <div className="font-mono text-[10px] text-violet-600 dark:text-violet-400 mb-0.5 tabular-nums">
                                Few-shot visuel : #{parsed.visual_example_ids.join(', #')}
                              </div>
                            )}
                            {parsed?.preanalysis && parsed.preanalysis.noise_lines_filtered > 0 && (
                              <div className="font-mono text-[10px] text-slate-400 mb-0.5 tabular-nums">
                                {parsed.preanalysis.kept_lines}/{parsed.preanalysis.total_lines} lignes utiles
                              </div>
                            )}
                            {parsed?.is_valid_signal ? (
                              <div className="space-y-0.5 font-mono text-[11px] tabular-nums">
                                <div>
                                  <span className="font-semibold text-slate-900 dark:text-slate-100 mr-1.5">
                                    {parsed.symbol}
                                  </span>
                                  {parsed.broker_symbol && parsed.broker_symbol !== parsed.symbol && (
                                    <span className="text-[10px] text-teal-600 dark:text-teal-400 mr-1.5">
                                      → {parsed.broker_symbol}
                                    </span>
                                  )}
                                  <span
                                    className={`font-semibold ${
                                      parsed.action === 'BUY'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-red-600 dark:text-red-400'
                                    }`}
                                  >
                                    {parsed.action}
                                  </span>
                                  <span className="text-slate-400 ml-1.5">({parsed.execution_kind})</span>
                                </div>
                                <div className="text-slate-600 dark:text-slate-300">
                                  Entrée :{' '}
                                  {parsed.entry_min !== null && parsed.entry_max !== null && parsed.entry_min !== parsed.entry_max
                                    ? `${parsed.entry_min.toFixed(digits)} – ${parsed.entry_max.toFixed(digits)}${
                                        parsed.planned_orders && parsed.planned_orders.length > 0
                                          ? ` (${parsed.planned_orders.length} ordres)`
                                          : ''
                                      }`
                                    : parsed.entry_min !== null
                                      ? parsed.entry_min.toFixed(digits)
                                      : 'Marché'}
                                </div>
                                <div>
                                  <span className="text-red-500">SL {parsed.sl ? parsed.sl.toFixed(digits) : '—'}</span>
                                  {' · '}
                                  <span className="text-emerald-600 dark:text-emerald-400">
                                    TP{' '}
                                    {(parsed.tp_targets && parsed.tp_targets.length > 0
                                      ? parsed.tp_targets
                                      : [parsed.tp1, parsed.tp2, parsed.tp3].filter((v): v is number => v !== null)
                                    )
                                      .map((v) => v.toFixed(digits))
                                      .join(' / ') || '—'}
                                  </span>
                                </div>
                                {parsed.planned_orders && parsed.planned_orders.length > 0 && (
                                  <div className="text-[10px] font-sans text-slate-400">
                                    {parsed.planned_orders.map((po) => `${po.order_type}@${po.entry_price.toFixed(digits)}`).join(' · ')}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {parsed?.decision_reason || parsed?.rejection_reason || 'Ignoré par l’Agent IA'}
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 pr-3">
                            <div className={`font-medium ${statusMeta.className}`}>{statusMeta.label}</div>
                            {msg.error_message && (
                              <div title={msg.error_message} className="text-[10px] text-red-500 max-w-[200px] truncate mt-0.5">
                                {msg.error_message}
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 pr-3">
                            {msg.created_signal_ids.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {msg.created_signal_ids.map((sid) => (
                                  <button
                                    key={sid}
                                    type="button"
                                    onClick={onOpenMasterConsole}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[11px] rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-blue-600 dark:text-blue-400"
                                  >
                                    #{sid}
                                    <ExternalLink className="w-2.5 h-2.5" />
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="py-2.5 text-right whitespace-nowrap">
                            {canEdit && (
                              <div className="inline-flex items-center gap-1.5">
                                {(msg.status === 'PENDING_VALIDATION' ||
                                  (msg.status === 'IGNORED_NON_SIGNAL' && parsed?.is_valid_signal)) && (
                                  <button
                                    type="button"
                                    disabled={isBusy || !isEnabled}
                                    onClick={() => handleMessageAction(msg.id, 'approve')}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                                  >
                                    <Play className="w-3 h-3" />
                                    Valider & Exécuter
                                  </button>
                                )}
                                {msg.status === 'PENDING_VALIDATION' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleMessageAction(msg.id, 'reject')}
                                    className="px-2 py-1 text-[11px] font-medium rounded-md border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                                  >
                                    Rejeter
                                  </button>
                                )}
                                {(msg.status === 'AI_ERROR' ||
                                  msg.status === 'IGNORED_NON_SIGNAL' ||
                                  msg.status === 'INVALID_PRICES') && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleMessageAction(msg.id, 'reparse')}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    Réanalyser IA
                                  </button>
                                )}
                                {msg.has_image && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setCorrectingVisualMsg(msg)}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-violet-200 dark:border-violet-900/70 text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/30 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <Sparkles className="w-3 h-3" />
                                    Corriger &amp; Entraîner IA
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {filteredMessages.length > 0 && (
              <TablePaginationBar
                page={messagesPage}
                limit={messagesLimit}
                totalItems={filteredMessages.length}
                onPageChange={setMessagesPage}
                itemLabel="messages"
              />
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: FORMATS APPRIS & ENTRAÎNEMENT AGENT IA ==================== */}
      {subTab === 'formats' && (
        <div className="space-y-5">
          {canEdit && (
            <div
              ref={trainerSectionRef}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Atelier d’Entraînement Manuel de l’Agent IA
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {trainerMode === 'image'
                      ? 'Importez une capture d’écran (graphique MT5 ou carte texte), testez Vision et enregistrez les valeurs exactes en few-shot pour votre canal ou en global.'
                      : 'Testez un message signal personnalisé, ajustez si besoin les mots-clés d’extraction, puis laissez l’Agent IA (Regex + Smart Parser & BYOK) enregistrer le format appris.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-[#0B0F17]">
                    <button
                      type="button"
                      onClick={() => {
                        setTrainerMode('text');
                        setShowTrainerForm(true);
                      }}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                        trainerMode === 'text'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Signal Texte
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTrainerMode('image');
                        setShowTrainerForm(true);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                        trainerMode === 'image'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <ImageIcon className="w-3 h-3" />
                      Capture Image
                    </button>
                  </div>
                  {trainerMode === 'text' && (
                    <button
                      type="button"
                      onClick={() => {
                        setTrainRawText(`OR HAUSSIER 2710 - 2716\nProtection 2702\nObjectif 1 : 2724\nObjectif 2 : 2735`);
                        setTrainBuyKeywords('HAUSSIER, ACHETER');
                        setTrainSlLabels('Protection');
                        setTrainTpLabels('Objectif');
                        setTrainDefaultSymbol('');
                        setTrainAgentNote('Format FR personnalisé');
                        setTrainResult(null);
                      }}
                      className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      Exemple FR personnalisé
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowTrainerForm((v) => !v)}
                    className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    {showTrainerForm ? 'Réduire' : 'Déplier'}
                  </button>
                </div>
              </div>

              {showTrainerForm && trainerMode === 'image' && (
                <TelegramVisualStudioSection
                  canEdit={canEdit}
                  channels={telegramChannels}
                  editingExample={editingVisualExample}
                  onClearEditing={() => setEditingVisualExample(null)}
                  onSaved={onRefresh}
                  onNotify={onNotify}
                />
              )}

              {showTrainerForm && trainerMode === 'text' && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                  <div className="xl:col-span-7 space-y-3">
                    <textarea
                      rows={4}
                      value={trainRawText}
                      onChange={(e) => setTrainRawText(e.target.value)}
                      placeholder="Collez ici l’exemple exact de signal Telegram à apprendre à l’Agent IA..."
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Symbole par défaut (opt.)
                        </label>
                        <input
                          type="text"
                          value={trainDefaultSymbol}
                          onChange={(e) => setTrainDefaultSymbol(e.target.value.toUpperCase())}
                          placeholder="Ex: XAUUSD"
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Mots-clés BUY (opt., CSV)
                        </label>
                        <input
                          type="text"
                          value={trainBuyKeywords}
                          onChange={(e) => setTrainBuyKeywords(e.target.value)}
                          placeholder="ACHETER, HAUSSIER, ACHAT"
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Mots-clés SELL (opt., CSV)
                        </label>
                        <input
                          type="text"
                          value={trainSellKeywords}
                          onChange={(e) => setTrainSellKeywords(e.target.value)}
                          placeholder="VENDRE, BAISSIER, VENTE"
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Libellés SL (opt., CSV)
                        </label>
                        <input
                          type="text"
                          value={trainSlLabels}
                          onChange={(e) => setTrainSlLabels(e.target.value)}
                          placeholder="Protection, Invalidation"
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Libellés TP (opt., CSV)
                        </label>
                        <input
                          type="text"
                          value={trainTpLabels}
                          onChange={(e) => setTrainTpLabels(e.target.value)}
                          placeholder="Objectif, Cible"
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Note Agent (opt.)
                        </label>
                        <input
                          type="text"
                          value={trainAgentNote}
                          onChange={(e) => setTrainAgentNote(e.target.value)}
                          placeholder="Ex: Canal VIP Gold"
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={trainLoading || trainSaving || trainRawText.trim().length < 6}
                        onClick={() => handleTrainFormat(false, false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        {trainLoading ? 'Analyse...' : 'Tester avec l’Agent IA'}
                      </button>
                      <button
                        type="button"
                        disabled={
                          trainLoading ||
                          trainSaving ||
                          trainRawText.trim().length < 6 ||
                          parsingPriority === 'regex_only'
                        }
                        onClick={() => handleTrainFormat(false, true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Tester via BYOK
                      </button>
                      <button
                        type="button"
                        disabled={trainLoading || trainSaving || trainRawText.trim().length < 6}
                        onClick={() => handleTrainFormat(true, false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 whitespace-nowrap"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        {trainSaving ? 'Enregistrement...' : 'Entraîner & Enregistrer le format'}
                      </button>
                    </div>
                  </div>

                  <div className="xl:col-span-5">
                    {trainResult ? (
                      <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-2 text-xs h-full">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`font-semibold inline-flex items-center gap-1.5 ${
                              trainResult.parsed.is_valid_signal && trainResult.parsed.should_save_signal !== false
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {trainResult.parsed.is_valid_signal && trainResult.parsed.should_save_signal !== false ? (
                              <>
                                <CheckCircle2 className="w-4 h-4" />
                                Signal retenu · {trainResult.parsed.symbol} {trainResult.parsed.action}
                              </>
                            ) : (
                              <>
                                <XCircle className="w-4 h-4" />
                                Non retenu comme signal
                              </>
                            )}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {PARSE_SOURCE_LABELS[trainResult.parse_source]?.label || trainResult.parse_source}
                            {trainResult.saved && trainResult.learned_format_id
                              ? ` · Format #${trainResult.learned_format_id}`
                              : ''}
                          </span>
                        </div>

                        {trainResult.parsed.decision_reason && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">
                            {trainResult.parsed.decision_reason}
                          </div>
                        )}

                        {trainResult.validationError && (
                          <div className="text-[11px] text-red-600 dark:text-red-400">
                            {trainResult.validationError}
                          </div>
                        )}

                        {trainResult.parsed.is_valid_signal && (
                          <div className="font-mono text-[11px] text-slate-700 dark:text-slate-200 tabular-nums space-y-0.5">
                            <div>
                              Entrée :{' '}
                              {trainResult.parsed.entry_min !== null &&
                              trainResult.parsed.entry_max !== null &&
                              trainResult.parsed.entry_min !== trainResult.parsed.entry_max
                                ? `${trainResult.parsed.entry_min} – ${trainResult.parsed.entry_max}`
                                : trainResult.parsed.entry_min ?? 'Marché'}{' '}
                              · SL : {trainResult.parsed.sl ?? '—'}
                            </div>
                            <div>
                              TPs :{' '}
                              {(trainResult.parsed.tp_targets && trainResult.parsed.tp_targets.length > 0
                                ? trainResult.parsed.tp_targets
                                : [trainResult.parsed.tp1, trainResult.parsed.tp2, trainResult.parsed.tp3].filter(
                                    (v): v is number => v !== null
                                  )
                              ).join(' / ') || 'Auto'}{' '}
                              · {trainResult.parsed.planned_orders?.length || 0} ordre(s)
                            </div>
                          </div>
                        )}

                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-1">
                            Empreinte structurelle compacte (IPDA/ICT)
                          </div>
                          <pre className="whitespace-pre-wrap break-all font-mono text-[11px] text-blue-700 dark:text-blue-300 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded p-2">
                            {trainResult.template_preview}
                          </pre>
                        </div>

                        {(trainResult.ipda_compact || trainResult.parsed?.ipda) && (() => {
                          const ipda = trainResult.ipda_compact || trainResult.parsed.ipda!;
                          const jsonStr = trainResult.ipda_json || formatCompactIpdaJson(ipda);
                          const tags = ipda.is_valid_ipda_signal
                            ? [
                                ipda.tf ? `TF ${ipda.tf}` : null,
                                ipda.bsl?.length ? `BSL ${ipda.bsl.length}` : null,
                                ipda.ssl?.length ? `SSL ${ipda.ssl.length}` : null,
                                ipda.fvg?.length ? `FVG ${ipda.fvg.length}` : null,
                                ipda.ob?.length ? `OB ${ipda.ob.length}` : null,
                                ipda.ote !== undefined ? 'OTE' : null,
                              ].filter((x): x is string => Boolean(x))
                            : [];
                          return (
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                <span className="text-[10px] uppercase tracking-wide text-slate-400">
                                  Format IPDA enregistré
                                </span>
                                {tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-mono text-[10px] font-semibold"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                              <pre className="whitespace-pre-wrap break-all font-mono text-[10px] text-emerald-700 dark:text-emerald-300 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded p-2">
                                {jsonStr}
                              </pre>
                            </div>
                          );
                        })()}
                      </div>
                    ) : (
                      <div className="p-4 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center h-full text-center">
                        Collez un exemple de signal puis testez ou enregistrez pour vérifier la détection autonome de l’Agent IA.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          <TelegramVisualExamplesLibrary
            canEdit={canEdit}
            examples={telegramVisualExamples}
            channels={telegramChannels}
            onEdit={(ex) => {
              setEditingVisualExample(ex);
              setTrainerMode('image');
              setShowTrainerForm(true);
              setTimeout(() => {
                trainerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 50);
            }}
            onRefresh={onRefresh}
            onNotify={onNotify}
          />

          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Formats de Signaux Appris Globaux ({filteredFormats.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Base mutualisée : l’Agent IA décide seul d’enregistrer et d’appliquer ces formats (ou via vos entraînements manuels ci-dessus).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFormatIdSort((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                  title="Trier les formats appris par ID croissant ou décroissant"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {formatIdSort === 'desc' ? (
                    <ArrowDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  ) : (
                    <ArrowUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  )}
                  <span>ID : {formatIdSort === 'desc' ? 'Décroissant' : 'Croissant'}</span>
                </button>
                <input
                  type="search"
                  value={formatQuery}
                  onChange={(e) => setFormatQuery(e.target.value)}
                  placeholder="Filtrer par ID, symbole, créateur..."
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-3">ID & Caractéristiques</th>
                    <th className="py-2.5 pr-3">Origine / Décision</th>
                    <th className="py-2.5 pr-3">Modèle Structurel Enregistré</th>
                    <th className="py-2.5 pr-3">Exemple d’origine</th>
                    <th className="py-2.5 pr-3 text-right">Réutilisations</th>
                    {(canEdit || canDeleteFormats) && <th className="py-2.5 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {filteredFormats.length === 0 ? (
                    <tr>
                      <td colSpan={canEdit || canDeleteFormats ? 6 : 5} className="py-10 text-center text-slate-500">
                        Aucun format enregistré pour le moment. Entraînez un exemple ci-dessus ou recevez un signal Telegram valide.
                      </td>
                    </tr>
                  ) : (
                    filteredFormats.map((fmt) => {
                      const sourceLabel =
                        fmt.source_type === 'manual_training'
                          ? 'Entraînement manuel'
                          : fmt.source_type === 'byok'
                            ? 'Agent BYOK'
                            : fmt.source_type === 'local_parser'
                              ? 'Regex + Smart Parser'
                              : 'Agent autonome';
                      return (
                        <tr
                          key={fmt.id}
                          className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 align-top ${
                            !fmt.enabled ? 'opacity-60' : ''
                          }`}
                        >
                          <td className="py-3 pr-3 whitespace-nowrap">
                            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              #{fmt.id} · {fmt.sample_symbol || '—'}{' '}
                              <span
                                className={
                                  fmt.sample_action === 'BUY'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : fmt.sample_action === 'SELL'
                                      ? 'text-red-600 dark:text-red-400'
                                      : ''
                                }
                              >
                                {fmt.sample_action}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {fmt.has_zone ? 'Zone dynamique' : 'Entrée simple'} · {fmt.tp_count} TP(s) ·{' '}
                              <span
                                className={
                                  fmt.enabled
                                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                    : 'text-slate-400 font-medium'
                                }
                              >
                                {fmt.enabled ? 'Actif' : 'Pause'}
                              </span>
                            </div>
                            <div className="font-mono text-[10px] text-slate-400 mt-0.5">
                              Sig: {(fmt.signature || '').slice(0, 12)}
                            </div>
                          </td>

                          <td className="py-3 pr-3 max-w-[210px] text-[11px] text-slate-600 dark:text-slate-300">
                            <div className="font-medium text-slate-800 dark:text-slate-200">{sourceLabel}</div>
                            <div className="text-slate-500 dark:text-slate-400">
                              Par {fmt.created_by_name || 'Agent IA'}
                            </div>
                            {fmt.decision_note && (
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                                {fmt.decision_note}
                              </div>
                            )}
                          </td>

                          <td className="py-3 pr-3 max-w-[300px]">
                            <pre className="whitespace-pre-wrap font-mono text-[11px] text-blue-700 dark:text-blue-300 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg p-2">
                              {fmt.template_preview}
                            </pre>
                          </td>

                          <td className="py-3 pr-3 max-w-[260px]">
                            {(() => {
                              const decodedIpda =
                                fmt.extraction_rules?.ipda_compact ||
                                parseCompactIpdaFromJsonString(fmt.sample_raw);
                              const ipdaTags =
                                decodedIpda && decodedIpda.is_valid_ipda_signal
                                  ? [
                                      decodedIpda.tf ? `TF ${decodedIpda.tf}` : null,
                                      decodedIpda.bsl?.length ? 'BSL' : null,
                                      decodedIpda.ssl?.length ? 'SSL' : null,
                                      decodedIpda.fvg?.length ? 'FVG' : null,
                                      decodedIpda.ob?.length ? 'OB' : null,
                                      decodedIpda.ote !== undefined ? 'OTE' : null,
                                    ].filter((x): x is string => Boolean(x))
                                  : [];
                              return (
                                <div className="space-y-1">
                                  {ipdaTags.length > 0 && (
                                    <div className="flex flex-wrap gap-1">
                                      {ipdaTags.map((t) => (
                                        <span
                                          key={t}
                                          className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-mono text-[9px] font-semibold"
                                        >
                                          {t}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  <pre
                                    className={`whitespace-pre-wrap break-all text-[11px] line-clamp-5 ${
                                      decodedIpda
                                        ? 'font-mono text-emerald-700 dark:text-emerald-300'
                                        : 'font-sans text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    {fmt.sample_raw}
                                  </pre>
                                </div>
                              );
                            })()}
                          </td>

                          <td className="py-3 pr-3 text-right whitespace-nowrap font-mono tabular-nums">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {fmt.use_count} fois
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              {fmt.last_used_at ? formatDateTime(fmt.last_used_at) : formatDateTime(fmt.created_at)}
                            </div>
                          </td>

                          {(canEdit || canDeleteFormats) && (
                            <td className="py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {canEdit && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={togglingFormatId === fmt.id}
                                      onClick={() => handleToggleFormatEnabled(fmt)}
                                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border whitespace-nowrap ${
                                        fmt.enabled
                                          ? 'border-emerald-200 dark:border-emerald-900 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                                          : 'border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                                      }`}
                                    >
                                      <Power className="w-3 h-3" />
                                      {fmt.enabled ? 'Actif' : 'Pause'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRetrainFromExisting(fmt)}
                                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                                    >
                                      <Edit3 className="w-3 h-3" />
                                      Ré-entraîner
                                    </button>
                                  </>
                                )}
                                {canDeleteFormats && (
                                  <button
                                    type="button"
                                    disabled={deletingFormatId === fmt.id}
                                    onClick={() => handleDeleteFormat(fmt)}
                                    title="Supprimer ce format global enregistré"
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    Supprimer
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Edit Channel Modal */}
      {editingChannel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSaveChannelEdit}
            className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Configurer {editingChannel.channel_identifier}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Paramètres spécifiques à ce canal Telegram
                </p>
              </div>
              <button type="button" onClick={() => setEditingChannel(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Libellé
              </label>
              <input
                type="text"
                required
                value={editLabel}
                onChange={(e) => setEditLabel(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Source de lecture
                </label>
                <select
                  value={editSourceMode}
                  onChange={(e) => setEditSourceMode(e.target.value as TelegramSourceMode)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="auto">Auto (Bot / Public / Perso)</option>
                  <option value="personal_account">Compte Personnel (Simple Abonné)</option>
                  {editingChannel.channel_type === 'username' && (
                    <option value="public_web">Canal public (@nom)</option>
                  )}
                  <option value="bot_api">Bot API</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Type de signal du canal
                </label>
                <select
                  value={editSignalContentMode}
                  onChange={(e) => setEditSignalContentMode(e.target.value as TelegramSignalContentMode)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="both">Texte & Image (Défaut · Graphiques & Cartes)</option>
                  <option value="text">Texte uniquement</option>
                  <option value="image">Image uniquement (Graphiques & Cartes)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Mode exécution
                </label>
                <select
                  value={editExecMode}
                  onChange={(e) => setEditExecMode(e.target.value as TelegramChannelExecutionMode)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="inherit">Hériter global</option>
                  <option value="auto">Automatique</option>
                  <option value="manual">Validation manuelle</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Mode Multi-TP
                </label>
                <select
                  value={editTpMode}
                  onChange={(e) => setEditTpMode(e.target.value as TelegramChannelTpMode)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="inherit">Hériter global</option>
                  <option value="split_lot">{TP_MODE_LABELS.split_lot}</option>
                  <option value="full_lot">{TP_MODE_LABELS.full_lot}</option>
                  <option value="partial_close">{TP_MODE_LABELS.partial_close}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Max TP par signal
                </label>
                <select
                  value={editMaxTpCount}
                  onChange={(e) => setEditMaxTpCount(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="">Hériter global</option>
                  <option value="0">Tous les TP (0)</option>
                  {MAX_TP_PRESET_OPTIONS.map((n) => (
                    <option key={n} value={String(n)}>
                      Max {n} TP
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Lot Maître (opt.)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={editMasterLot}
                  onChange={(e) => setEditMasterLot(e.target.value)}
                  placeholder={`Global (${defaultLot})`}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>

              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ordres limites si dernier TP déjà touché
                </label>
                <select
                  value={editLastTpPolicy}
                  onChange={(e) => setEditLastTpPolicy(e.target.value as TelegramChannelLastTpPolicy)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="inherit">
                    Hériter global ({autoCloseLastTp ? 'Annuler / fermer auto' : 'Désactivé'})
                  </option>
                  <option value="enabled">Annuler / fermer auto tous les ordres du signal</option>
                  <option value="disabled">Désactivé (conserver les ordres limites en attente)</option>
                </select>
              </div>
            </div>

            {clientAccounts.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Sous-comptes cibles (vide = comptes actifs Telegram par défaut)
                </label>
                <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
                  {clientAccounts.map((acc) => (
                    <label
                      key={acc.id}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] cursor-pointer ${
                        !acc.telegram_enabled ? 'opacity-60' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={editTargets.includes(acc.id)}
                        onChange={() => setEditTargets((prev) => toggleTargetSelection(prev, acc.id))}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>
                        {acc.label}
                        {!acc.telegram_enabled ? ' (Telegram exclu)' : ''}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingChannel(null)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingChannelEdit}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
              >
                {savingChannelEdit ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Detailed Signal Journal Modal per Followed Telegram Channel */}
      <TelegramChannelJournalModal
        channel={journalChannel}
        parseSourceLabels={PARSE_SOURCE_LABELS}
        onClose={() => setJournalChannel(null)}
        onOpenMessageImage={(entry: TelegramChannelJournalEntry) => {
          const existing = telegramMessages.find((m) => m.id === entry.message_id);
          if (existing) {
            openMessageImageModal(existing);
            return;
          }
          const ch = journalChannel;
          openMessageImageModal({
            id: entry.message_id,
            owner_user_id: ch?.owner_user_id ?? user.id,
            channel_id: ch?.id ?? null,
            channel_label: ch?.label ?? '',
            channel_identifier: ch?.channel_identifier ?? '',
            external_message_id: entry.external_message_id,
            raw_text: entry.raw_text,
            media_kind: entry.media_kind,
            has_image: entry.has_image,
            message_date: entry.message_date,
            status: 'VALID_EXECUTED',
            parse_source: entry.parse_source,
            learned_format_id: entry.learned_format_id,
            parsed_data: null,
            error_message: '',
            created_signal_ids: [entry.signal_id],
            created_at: entry.message_date,
            updated_at: entry.message_date,
          });
        }}
      />

      {/* Protected Telegram Capture Viewer Modal */}
      {viewingImageMsg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Image Telegram · {viewingImageMsg.channel_label || viewingImageMsg.channel_identifier}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500">
                    Message #{viewingImageMsg.id} · {formatDateTime(viewingImageMsg.message_date || viewingImageMsg.created_at)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingImageMsg;
                      closeMessageImageModal();
                      setCorrectingVisualMsg(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-violet-200 dark:border-violet-900/70 text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/30 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Corriger &amp; Entraîner IA
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeMessageImageModal}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] min-h-[240px] max-h-[70vh] flex items-center justify-center overflow-auto p-2">
              {loadingImage ? (
                <div className="text-xs text-slate-500">Chargement sécurisé de la capture...</div>
              ) : imageLoadError ? (
                <div className="text-xs text-red-500">{imageLoadError}</div>
              ) : viewingImageUrl ? (
                <img
                  src={viewingImageUrl}
                  alt={`Capture MT5 message #${viewingImageMsg.id}`}
                  className="max-w-full max-h-[64vh] object-contain rounded"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Visual Training & Ground-Truth Correction Modal from History */}
      <TelegramVisualCorrectionModal
        message={correctingVisualMsg}
        channels={telegramChannels}
        onClose={() => setCorrectingVisualMsg(null)}
        onSaved={onRefresh}
        onNotify={onNotify}
      />
    </div>
  );
};
