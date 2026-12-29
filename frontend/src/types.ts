import type { LotMode, OrderType, RiskBasis, TpMode, UserRole } from './shared/lotCalculator';
import type { IpdaCompactResult } from './shared/ipdaFormatter';

export type PaymentStatus = 'pending' | 'paid' | 'rejected';
export type SubscriptionStatus = 'pending_payment' | 'active' | 'expired' | 'suspended';
export type PaymentMethodType = 'mobile_money' | 'crypto';

export interface AuthUser {
  id: number;
  matricule: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  active: boolean;
  created_at: string;
}

export interface SubscriptionProfile {
  id: number;
  name: string;
  description: string;
  max_master_accounts: number;
  max_client_accounts: number;
  duration_days: number;
  price: number;
  currency: string;
  active: boolean;
  sort_order: number;
  created_at: string;
}

export interface PaymentMethod {
  id: number;
  type: PaymentMethodType;
  provider_name: string;
  network_or_chain: string;
  account_number: string;
  account_holder: string;
  instructions: string;
  active: boolean;
  sort_order: number;
  created_at: string;
}

export interface PlatformPaymentSettings {
  mobile_money_network: string;
  mobile_money_number: string;
  mobile_money_name: string;
  payment_instructions: string;
}

export interface SubscriptionRecord {
  id: number;
  user_id: number;
  profile_id: number | null;
  profile_name: string;
  matricule: string;
  max_master_accounts: number;
  max_client_accounts: number;
  duration_days: number;
  amount: number;
  currency: string;
  payment_method_id: number | null;
  payment_method_type: PaymentMethodType;
  payment_method: string;
  payment_phone: string;
  payment_reference: string;
  has_payment_proof: boolean;
  payment_status: PaymentStatus;
  validated_by: number | null;
  validated_by_name: string | null;
  validated_at: string | null;
  subscription_status: SubscriptionStatus;
  starts_at: string | null;
  expires_at: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface SubscriberUsage {
  master_count: number;
  client_count: number;
}

export interface SubscriberDirectoryItem {
  user: AuthUser;
  subscription: SubscriptionRecord;
  usage: SubscriberUsage;
}

export type BridgeTokenValidityMode = 'unlimited' | 'days' | 'date';
export type DailyProfitLimitMode = 'amount' | 'percent';
export type DailyProfitLimitAction = 'block_only' | 'close_and_block';
export type DailyDrawdownMode = 'inherit_global' | 'manual' | 'disabled';
export type MasterBeTriggerMode = 'pips' | 'percent';
export type MasterTrailingMode = 'pips' | 'percent';
export type PendingExpiryUnit = 'minutes' | 'hours' | 'days';

export interface GlobalProtectionSettings {
  owner_user_id: number;
  global_be_enabled: boolean;
  global_be_trigger_mode: MasterBeTriggerMode;
  global_be_trigger_value: number;
  global_be_offset_pips: number;
  global_trailing_enabled: boolean;
  global_trailing_mode: MasterTrailingMode;
  global_trailing_activation_mode: MasterBeTriggerMode;
  global_trailing_activation_value: number;
  global_trailing_value: number;
  pending_expiry_enabled?: boolean;
  pending_expiry_value?: number;
  pending_expiry_unit?: PendingExpiryUnit;
  global_daily_drawdown_enabled?: boolean;
  global_daily_drawdown_percent?: number;
  global_daily_drawdown_action?: DailyProfitLimitAction;
  updated_at: string;
  fallback_active?: boolean;
  fallback_reason?: string;
  fallback_client_trades_count?: number;
  drawdown_fallback_active?: boolean;
  drawdown_fallback_reason?: string;
  drawdown_fallback_accounts_count?: number;
}

export interface Mt5Account {
  id: number;
  owner_user_id?: number | null;
  role: 'master' | 'client';
  label: string;
  login: string;
  server: string;
  currency: string;
  balance: number;
  equity: number;
  margin_free: number;
  leverage: number;
  open_positions: number;
  pending_orders: number;
  mt5_open: boolean;
  balance_synced: boolean;
  copy_enabled: boolean;
  direct_copy_selected: boolean;
  telegram_enabled: boolean;
  lot_mode: LotMode;
  lot_value: number;
  max_lot: number;
  risk_basis: RiskBasis;
  investor_risk_level: number;
  bridge_token_prefix: string;
  bridge_token_validity_mode: BridgeTokenValidityMode;
  bridge_token_validity_days: number | null;
  bridge_token_expires_at: string | null;
  is_simulated: boolean;
  public_ip?: string;
  public_ip_updated_at?: string | null;
  local_ip?: string;
  local_relay_url?: string;
  sync_route?: 'LAN' | 'WAN';
  last_heartbeat_at: string;
  created_at: string;
  has_password: boolean;
  daily_profit_limit_enabled?: boolean;
  daily_profit_limit_mode?: DailyProfitLimitMode;
  daily_profit_limit_value?: number;
  daily_profit_limit_action?: DailyProfitLimitAction;
  daily_tracking_date?: string;
  daily_reference_balance?: number;
  daily_limit_locked_date?: string;
  daily_lock_bypass_date?: string;
  daily_pnl_today?: number;
  daily_profit_target_amount?: number | null;
  daily_limit_locked?: boolean;
  daily_drawdown_mode?: DailyDrawdownMode;
  daily_drawdown_enabled?: boolean;
  daily_drawdown_percent?: number;
  daily_drawdown_action?: DailyProfitLimitAction;
  daily_drawdown_locked_date?: string;
  daily_drawdown_bypass_date?: string;
  daily_drawdown_limit_amount?: number | null;
  daily_drawdown_current_pct?: number;
  daily_drawdown_locked?: boolean;
  daily_drawdown_source?: 'account' | 'global_inherited' | 'global_fallback' | 'none';
  effective_daily_drawdown_percent?: number;
  effective_daily_drawdown_action?: DailyProfitLimitAction;
  master_be_enabled?: boolean;
  master_be_trigger_mode?: MasterBeTriggerMode;
  master_be_trigger_value?: number;
  master_be_offset_pips?: number;
  master_trailing_enabled?: boolean;
  master_trailing_mode?: MasterTrailingMode;
  master_trailing_activation_mode?: MasterBeTriggerMode;
  master_trailing_activation_value?: number;
  master_trailing_value?: number;
  global_fallback_enabled?: boolean;
}

export interface BridgeDiagnosticEvent {
  id: number;
  owner_user_id?: number | null;
  timestamp: string;
  method: string;
  path: string;
  status: number;
  accountLabel: string | null;
  login: string | null;
  tokenPrefix: string | null;
  detail: string;
}

export interface SignalExecutionSummary {
  execution_state:
    | 'PENDING_VALIDATION'
    | 'CONFIRMED_OPEN'
    | 'CONFIRMED_PENDING'
    | 'PARTIAL_EXECUTED'
    | 'QUEUED'
    | 'CLOSING'
    | 'FAILED'
    | 'CLOSED'
    | 'CANCELLED';
  master_status: string;
  total_targets: number;
  executed_count: number;
  open_count: number;
  pending_count: number;
  queued_count: number;
  closing_count?: number;
  failed_count: number;
  closed_count: number;
  last_error: string | null;
}

export interface SignalItem {
  id: number;
  master_account_id: number;
  master_ticket?: string | null;
  telegram_message_id?: number | null;
  symbol: string;
  order_type: OrderType;
  lot: number;
  entry_price: number;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  tp_targets?: number[];
  tp_mode?: TpMode;
  comment: string;
  status: 'PENDING_VALIDATION' | 'ACTIVE' | 'UPDATED' | 'CANCELLED' | 'CLOSED';
  target_account_ids: number[];
  created_by: number | null;
  created_at: string;
  updated_at: string;
  execution_summary?: SignalExecutionSummary;
}

export interface TradeExecution {
  id: number;
  signal_id: number;
  account_id: number;
  account_label: string;
  account_login: string;
  account_role: 'master' | 'client';
  ticket: string;
  symbol: string;
  order_type: OrderType;
  lot: number;
  entry_price: number;
  current_price: number;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  tp_targets?: number[];
  tp_index?: number;
  tp_label?: string;
  profit: number;
  commission: number;
  swap: number;
  status: 'OPEN' | 'PENDING' | 'CLOSED' | 'CANCELLED' | 'REJECTED';
  pending_action?: '' | 'CLOSE' | 'CANCEL' | 'MODIFY';
  execution_verified?: boolean;
  last_error?: string;
  comment: string;
  opened_at: string;
  closed_at: string | null;
  peak_price?: number | null;
  peak_profit_pips?: number;
  be_applied?: boolean;
  trailing_active?: boolean;
}

export interface AccountJournalNote {
  id: number;
  account_id: number;
  title: string;
  mood_tag: string;
  note: string;
  linked_trade_id: number | null;
  linked_trade_label?: string | null;
  equity_at_note: number | null;
  created_at: string;
  updated_at: string;
}

export interface AccountJournalCurvePoint {
  index: number;
  timestamp: string;
  trade_id: number | null;
  symbol: string;
  trade_pnl: number;
  cumulative_pnl: number;
  equity_estimate: number;
}

export interface AccountJournalStats {
  total_trades: number;
  open_trades: number;
  pending_trades: number;
  closed_trades: number;
  winning_trades: number;
  losing_trades: number;
  winrate: number;
  net_realized_pnl: number;
  gross_profit: number;
  gross_loss: number;
  profit_factor: number | null;
  max_drawdown: number;
  floating_pnl: number;
}

export interface AccountJournalData {
  account: Mt5Account;
  stats: AccountJournalStats;
  curve: AccountJournalCurvePoint[];
  trades: TradeExecution[];
  notes: AccountJournalNote[];
}

export interface TerminalError {
  id: number;
  account_id: number;
  account_label: string | null;
  account_login: string | null;
  signal_id: number | null;
  code: string;
  severity: 'critical' | 'warning' | 'info';
  message: string;
  resolved: number;
  created_at: string;
  resolved_at: string | null;
}

export interface ExecutionLog {
  id: number;
  level: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR';
  category: string;
  account_id: number | null;
  account_label: string | null;
  account_login: string | null;
  signal_id: number | null;
  actor: string;
  message: string;
  details: string;
  created_at: string;
}

export interface EquitySnapshot {
  id: number;
  timestamp: string;
  total_balance: number;
  total_equity: number;
  master_equity: number;
  realized_pnl: number;
}

export interface MarketPrice {
  bid: number;
  ask: number;
  updatedAt: string;
  source?: 'mt5' | 'online' | 'fallback';
}

export type TelegramExecutionMode = 'auto' | 'manual';
export type TelegramChannelExecutionMode = 'inherit' | 'auto' | 'manual';
export type TelegramChannelTpMode = 'inherit' | TpMode;
export type TelegramChannelLastTpPolicy = 'inherit' | 'enabled' | 'disabled';
export type TelegramSourceMode = 'auto' | 'public_web' | 'bot_api' | 'personal_account';
export type TelegramSignalContentMode = 'text' | 'image' | 'both';
export type TelegramMediaKind = 'text' | 'image' | 'image+text';
export type TelegramParsingPriority =
  | 'regex_smart_then_byok'
  | 'byok_then_regex'
  | 'regex_only'
  | 'byok_only';
export type TelegramByokProvider =
  | 'gemini'
  | 'openai'
  | 'groq'
  | 'openrouter'
  | 'openai_compatible';

export interface TelegramPersonalDialog {
  id: string;
  title: string;
  username: string | null;
  is_channel: boolean;
}

export interface TelegramSettings {
  owner_user_id: number;
  telegram_enabled: boolean;
  has_bot_token: boolean;
  bot_token_prefix: string;
  bot_username?: string;
  bot_token_needs_rekey?: boolean;
  personal_connected?: boolean;
  personal_api_id?: number | null;
  personal_phone_prefix?: string;
  personal_username?: string;
  personal_needs_rekey?: boolean;
  webhook_secret: string;
  gemini_configured?: boolean;
  parsing_priority: TelegramParsingPriority;
  byok_provider: TelegramByokProvider;
  has_byok_key: boolean;
  byok_key_prefix: string;
  byok_key_needs_rekey?: boolean;
  byok_model: string;
  byok_base_url: string;
  global_execution_mode: TelegramExecutionMode;
  default_lot: number;
  default_tp_mode: TpMode;
  auto_tp_rr_ratio?: number;
  max_tp_count?: number;
  auto_close_pending_on_last_tp?: boolean;
  polling_interval_sec: number;
  updated_at: string;
  runtime_mode?: string;
}

export interface TelegramChannelStats {
  closed_trades: number;
  winning_trades: number;
  losing_trades: number;
  winrate: number;
  total_profit: number;
  signals_count: number;
}

export interface TelegramChannel {
  id: number;
  owner_user_id: number;
  channel_identifier: string;
  normalized_identifier: string;
  channel_type: 'username' | 'id';
  label: string;
  source_mode: TelegramSourceMode;
  signal_content_mode: TelegramSignalContentMode;
  enabled: boolean;
  execution_mode: TelegramChannelExecutionMode;
  tp_mode: TelegramChannelTpMode;
  max_tp_count?: number | null;
  auto_close_pending_on_last_tp?: TelegramChannelLastTpPolicy;
  master_lot: number | null;
  target_account_ids: number[];
  last_external_message_id: number;
  last_synced_at: string | null;
  last_error: string;
  created_at: string;
  stats?: TelegramChannelStats;
}

export interface TelegramChannelJournalEntry {
  entry_key: string;
  message_id: number;
  external_message_id: number;
  message_date: string;
  raw_text: string;
  media_kind: TelegramMediaKind;
  has_image: boolean;
  parse_source: TelegramParseSource;
  learned_format_id: number | null;
  signal_id: number;
  symbol: string;
  order_type: OrderType;
  lot: number;
  entry_price: number;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  trade_id: number | null;
  ticket: string;
  account_role: 'master' | 'client';
  account_label: string;
  currency: string;
  tp_label: string;
  status: 'CLOSED' | 'OPEN' | 'PENDING' | 'PENDING_VALIDATION';
  net_profit: number;
  opened_at: string;
  closed_at: string | null;
}

export interface TelegramChannelJournalResponse {
  channel: TelegramChannel;
  closed_entries: TelegramChannelJournalEntry[];
  active_entries: TelegramChannelJournalEntry[];
  unclosed_signals_count: number;
}

export interface TelegramPlannedOrderPreview {
  order_type: OrderType;
  entry_price: number;
  lot: number;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  tp_targets?: number[];
  zone_role: 'min' | 'mid' | 'max' | 'zone' | 'single';
  tp_label?: string;
  tp_auto_calculated?: boolean;
}

export interface TelegramChartSetup {
  action: 'BUY' | 'SELL';
  execution_kind: 'MARKET' | 'LIMIT' | 'STOP';
  entry_price: number;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  tp_targets?: number[];
  label?: string;
}

export interface TelegramSignalFormatRules {
  has_zone: boolean;
  tp_count: number;
  has_sl: boolean;
  execution_kind: 'MARKET' | 'LIMIT' | 'STOP' | 'ZONE';
  buy_keywords?: string[];
  sell_keywords?: string[];
  sl_labels?: string[];
  tp_labels?: string[];
  entry_labels?: string[];
  default_symbol?: string;
  agent_note?: string;
  learned_by?: 'regex_smart' | 'byok' | 'manual';
  ipda_compact?: IpdaCompactResult;
}

export interface TelegramParsedSignal {
  is_valid_signal: boolean;
  rejection_reason: string;
  should_save_signal?: boolean;
  should_learn_format?: boolean;
  decision_reason?: string;
  format_hints?: Partial<TelegramSignalFormatRules>;
  symbol: string;
  broker_symbol?: string;
  image_kind?: 'chart' | 'text_card' | 'non_signal';
  preanalysis?: {
    total_lines: number;
    kept_lines: number;
    noise_lines_filtered: number;
    has_management_noise?: boolean;
  };
  action: 'BUY' | 'SELL' | '';
  execution_kind: 'MARKET' | 'LIMIT' | 'STOP' | 'ZONE';
  entry_min: number | null;
  entry_max: number | null;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  tp_targets?: number[];
  chart_current_price?: number | null;
  setups?: TelegramChartSetup[];
  visual_example_ids?: number[];
  confidence: number;
  notes: string;
  ipda?: IpdaCompactResult;
  planned_orders?: TelegramPlannedOrderPreview[];
}

export type TelegramVisualExampleKind = 'chart' | 'text_card' | 'non_signal';

export interface TelegramVisualExample {
  id: number;
  owner_user_id: number | null;
  created_by_name?: string;
  channel_id: number | null;
  channel_label?: string;
  channel_identifier?: string;
  source_message_id?: number | null;
  image_kind: TelegramVisualExampleKind;
  image_sha256: string;
  has_image: boolean;
  caption_sample: string;
  expected_signal: TelegramParsedSignal;
  visual_notes: string;
  enabled: boolean;
  use_count: number;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
}

export type TelegramMessageStatus =
  | 'PARSING'
  | 'VALID_EXECUTED'
  | 'PENDING_VALIDATION'
  | 'REJECTED_MANUAL'
  | 'IGNORED_NON_SIGNAL'
  | 'INVALID_PRICES'
  | 'AI_ERROR';

export type TelegramParseSource =
  | 'gemini'
  | 'gemini_vision'
  | 'byok'
  | 'byok_vision'
  | 'local_parser'
  | 'learned_format'
  | 'none';

export type TelegramFormatSourceType = 'auto_agent' | 'manual_training' | 'local_parser' | 'byok';

export interface TelegramSignalFormat {
  id: number;
  owner_user_id: number | null;
  created_by_name?: string;
  signature: string;
  template_preview: string;
  sample_raw: string;
  sample_symbol: string;
  sample_action: 'BUY' | 'SELL' | '';
  has_zone: boolean;
  tp_count: number;
  enabled: boolean;
  source_type?: TelegramFormatSourceType;
  decision_note?: string;
  extraction_rules?: Partial<TelegramSignalFormatRules>;
  use_count: number;
  last_used_at: string | null;
  created_at: string;
}

export interface LanNetworkInfo {
  port: number;
  lanIps: string[];
  lanUrls: string[];
}

export interface TelegramMessageRecord {
  id: number;
  owner_user_id: number;
  channel_id: number | null;
  channel_label: string;
  channel_identifier: string;
  external_message_id: number;
  raw_text: string;
  media_kind?: TelegramMediaKind;
  has_image?: boolean;
  message_date: string;
  status: TelegramMessageStatus;
  parse_source?: TelegramParseSource;
  learned_format_id?: number | null;
  parsed_data: TelegramParsedSignal | null;
  error_message: string;
  created_signal_ids: number[];
  created_at: string;
  updated_at: string;
}

export interface DashboardState {
  accounts: Mt5Account[];
  signals: SignalItem[];
  trades: TradeExecution[];
  errors: TerminalError[];
  logs: ExecutionLog[];
  equitySnapshots: EquitySnapshot[];
  marketPrices: Record<string, MarketPrice>;
  bridgeDiagnostics: BridgeDiagnosticEvent[];
  telegramSettings?: TelegramSettings;
  telegramChannels?: TelegramChannel[];
  telegramMessages?: TelegramMessageRecord[];
  telegramFormats?: TelegramSignalFormat[];
  telegramVisualExamples?: TelegramVisualExample[];
  globalProtection?: GlobalProtectionSettings;
  subscription?: SubscriptionRecord | null;
  usage?: SubscriberUsage;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  master_trader: 'Trader Maître',
  operator: 'Opérateur',
  viewer: 'Lecteur',
};

export const LOT_MODE_LABELS: Record<LotMode, string> = {
  fixed: 'Lot fixe',
  multiplier: 'Multiplicateur',
  risk_percent: 'Risque % (SL)',
  proportional: 'Proportionnel capital',
};

export const TP_MODE_LABELS: Record<TpMode, string> = {
  split_lot: 'Lot divisé par TP',
  full_lot: 'Lot complet par TP',
  partial_close: 'Clôture partielle EA',
};

export const PAYMENT_METHOD_TYPE_LABELS: Record<PaymentMethodType, string> = {
  mobile_money: 'Mobile Money',
  crypto: 'Crypto',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending: 'En attente de validation',
  paid: 'Payé & Validé',
  rejected: 'Rejeté',
};

export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = {
  pending_payment: 'En attente de paiement',
  active: 'Actif',
  expired: 'Expiré',
  suspended: 'Suspendu',
};

export interface LocalConfigModulesSelection {
  telegram: boolean;
  ai_agent: boolean;
  mt5_accounts: boolean;
  platform_saas: boolean;
}

export interface LocalConfigStatus {
  storageDir: string;
  userConfigFileName: string;
  userConfigExists: boolean;
  platformConfigExists: boolean;
  lastSavedAt: string | null;
  fileSizeBytes: number;
  counts: {
    telegram_channels: number;
    ai_formats: number;
    mt5_accounts: number;
    has_byok_key: boolean;
    has_bot_token: boolean;
    personal_connected: boolean;
    subscription_profiles: number;
    payment_methods: number;
  };
  autoSyncActive: boolean;
}

export interface LocalConfigInspectResult {
  schemaVersion: number;
  exportedAt: string;
  exportedBy: string;
  appName: string;
  encryptionMode: 'passphrase_aes256_gcm' | 'none';
  hasSecretVault: boolean;
  modulesPresent: LocalConfigModulesSelection;
  summary: {
    telegram_channels: number;
    ai_formats: number;
    mt5_accounts: number;
    subscription_profiles: number;
    payment_methods: number;
    has_telegram_settings: boolean;
    has_byok_config: boolean;
  };
}

export interface LocalConfigImportResult {
  ok: boolean;
  restored: {
    telegram_settings: boolean;
    telegram_channels: number;
    ai_formats: number;
    mt5_accounts: number;
    platform_saas: boolean;
    secrets_restored: boolean;
  };
  warnings: string[];
}

export type AgentSkillTaskCategory =
  | 'mt5_bridge'
  | 'protection'
  | 'security'
  | 'interface'
  | 'architecture';

export type AgentSkillTaskStatus = 'done' | 'in_progress' | 'planned';

export interface AgentSkillTask {
  id: number;
  version: string;
  title: string;
  category: AgentSkillTaskCategory;
  summary: string;
  impact_area: string;
  status: AgentSkillTaskStatus;
  completed_at: string;
  created_by: string;
  created_at: string;
}

export interface AgentSkillPayload {
  skill_name: string;
  skill_path: string;
  document: string;
  updated_at: string;
  tasks: AgentSkillTask[];
}

export const AGENT_SKILL_CATEGORY_LABELS: Record<AgentSkillTaskCategory, string> = {
  mt5_bridge: 'MT5 / Bridge',
  protection: 'Protection',
  security: 'Sécurité',
  interface: 'Interface',
  architecture: 'Architecture',
};

export const AGENT_SKILL_STATUS_LABELS: Record<AgentSkillTaskStatus, string> = {
  done: 'Terminée',
  in_progress: 'En cours',
  planned: 'Planifiée',
};

export interface MysqlSyncTableStat {
  table: string;
  pushed: number;
  pulled: number;
  deleted: number;
  conflictsResolved: number;
}

export interface MysqlSyncStatus {
  driver: 'sqlite' | 'mysql';
  configured: boolean;
  host: string | null;
  port: number | null;
  database: string | null;
  ssl: boolean;
  autoSyncEnabled: boolean;
  intervalSec: number;
  state: 'unconfigured' | 'idle' | 'syncing' | 'paused' | 'error';
  connected: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  lastSummary: {
    pushed: number;
    pulled: number;
    deleted: number;
    conflictsResolved: number;
    durationMs: number;
    tables: MysqlSyncTableStat[];
  } | null;
}
