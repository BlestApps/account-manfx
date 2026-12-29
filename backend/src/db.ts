import crypto from 'crypto';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { decryptCredential, encryptCredential, hashBridgeToken, setFallbackCredentialKey } from './crypto.ts';
import type { LotMode, OrderType, RiskBasis, TpMode, UserRole } from './shared/lotCalculator.ts';
import type {
  AgentSkillTask,
  AgentSkillTaskCategory,
  AgentSkillTaskStatus,
  BridgeTokenValidityMode,
  DailyDrawdownMode,
  DailyProfitLimitAction,
  DailyProfitLimitMode,
  GlobalProtectionSettings,
  MasterBeTriggerMode,
  MasterTrailingMode,
  PaymentMethod,
  PaymentMethodType,
  PaymentStatus,
  PlatformPaymentSettings,
  SubscriberUsage,
  SubscriptionProfile,
  SubscriptionRecord,
  SubscriptionStatus,
  TelegramByokProvider,
  TelegramChannel,
  TelegramChannelExecutionMode,
  TelegramChannelJournalEntry,
  TelegramChannelJournalResponse,
  TelegramChannelLastTpPolicy,
  TelegramChannelStats,
  TelegramChannelTpMode,
  TelegramExecutionMode,
  TelegramMediaKind,
  TelegramMessageRecord,
  TelegramMessageStatus,
  TelegramParseSource,
  TelegramParsedSignal,
  TelegramParsingPriority,
  TelegramSettings,
  TelegramSignalContentMode,
  TelegramSignalFormat,
  TelegramSignalFormatRules,
  TelegramFormatSourceType,
  TelegramSourceMode,
  TelegramVisualExample,
  TelegramVisualExampleKind,
} from './types.ts';

const RAW_DATA_DIR = process.env.DATA_DIR?.trim();
const DATA_DIR = RAW_DATA_DIR ? path.resolve(RAW_DATA_DIR) : path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function getDataDir(): string {
  return DATA_DIR;
}

const PAYMENT_PROOFS_DIR = path.resolve(DATA_DIR, 'payment_proofs');
if (!fs.existsSync(PAYMENT_PROOFS_DIR)) {
  fs.mkdirSync(PAYMENT_PROOFS_DIR, { recursive: true });
}

export function getPaymentProofsDir(): string {
  return PAYMENT_PROOFS_DIR;
}

const TELEGRAM_MEDIA_DIR = path.resolve(DATA_DIR, 'telegram_media');
if (!fs.existsSync(TELEGRAM_MEDIA_DIR)) {
  fs.mkdirSync(TELEGRAM_MEDIA_DIR, { recursive: true });
}

export function getTelegramMediaDir(): string {
  return TELEGRAM_MEDIA_DIR;
}

const DB_PATH = path.join(DATA_DIR, 'account_manager.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('synchronous = FULL');
db.pragma('foreign_keys = ON');

export function checkpointDatabase(mode: 'PASSIVE' | 'FULL' | 'TRUNCATE' = 'TRUNCATE'): void {
  try {
    db.pragma(`wal_checkpoint(${mode})`);
  } catch {
    // Ignore busy checkpoint during concurrent access
  }
}

db.exec(`
  CREATE TABLE IF NOT EXISTS platform_secrets (
    secret_name TEXT PRIMARY KEY,
    secret_value TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

(function initPersistentFallbackKey() {
  const existing = db
    .prepare("SELECT secret_value FROM platform_secrets WHERE secret_name = 'credential_key' LIMIT 1")
    .get() as { secret_value: string } | undefined;
  let hex = existing?.secret_value?.trim() || '';
  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    hex = crypto.randomBytes(32).toString('hex');
    db.prepare(
      "INSERT OR REPLACE INTO platform_secrets (secret_name, secret_value) VALUES ('credential_key', ?)"
    ).run(hex);
  }
  setFallbackCredentialKey(Buffer.from(hex, 'hex'));
})();

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    matricule TEXT UNIQUE,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('super_admin', 'master_trader', 'operator', 'viewer')),
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS subscription_profiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    max_master_accounts INTEGER NOT NULL DEFAULT 1,
    max_client_accounts INTEGER NOT NULL DEFAULT 5,
    duration_days INTEGER NOT NULL DEFAULT 30,
    price REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'USD',
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS platform_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS payment_methods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK(type IN ('mobile_money', 'crypto')),
    provider_name TEXT NOT NULL,
    network_or_chain TEXT NOT NULL DEFAULT '',
    account_number TEXT NOT NULL,
    account_holder TEXT NOT NULL DEFAULT '',
    instructions TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE,
    profile_id INTEGER,
    profile_name TEXT NOT NULL DEFAULT 'Personnalisé',
    matricule TEXT NOT NULL UNIQUE,
    max_master_accounts INTEGER NOT NULL DEFAULT 1,
    max_client_accounts INTEGER NOT NULL DEFAULT 5,
    duration_days INTEGER NOT NULL DEFAULT 30,
    amount REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'USD',
    payment_method_id INTEGER,
    payment_method_type TEXT NOT NULL DEFAULT 'mobile_money',
    payment_method TEXT NOT NULL DEFAULT 'Mobile Money',
    payment_phone TEXT NOT NULL DEFAULT '',
    payment_reference TEXT NOT NULL DEFAULT '',
    payment_proof_path TEXT NOT NULL DEFAULT '',
    payment_status TEXT NOT NULL DEFAULT 'pending' CHECK(payment_status IN ('pending', 'paid', 'rejected')),
    validated_by INTEGER,
    validated_by_name TEXT,
    validated_at TEXT,
    subscription_status TEXT NOT NULL DEFAULT 'pending_payment' CHECK(subscription_status IN ('pending_payment', 'active', 'expired', 'suspended')),
    starts_at TEXT,
    expires_at TEXT,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (profile_id) REFERENCES subscription_profiles(id) ON DELETE SET NULL,
    FOREIGN KEY (payment_method_id) REFERENCES payment_methods(id) ON DELETE SET NULL,
    FOREIGN KEY (validated_by) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS mt5_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER,
    role TEXT NOT NULL CHECK(role IN ('master', 'client')),
    label TEXT NOT NULL,
    login TEXT NOT NULL,
    password_enc TEXT NOT NULL,
    server TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    balance REAL NOT NULL DEFAULT 0,
    equity REAL NOT NULL DEFAULT 0,
    margin_free REAL NOT NULL DEFAULT 0,
    leverage INTEGER NOT NULL DEFAULT 100,
    open_positions INTEGER NOT NULL DEFAULT 0,
    pending_orders INTEGER NOT NULL DEFAULT 0,
    mt5_open INTEGER NOT NULL DEFAULT 0,
    balance_synced INTEGER NOT NULL DEFAULT 0,
    copy_enabled INTEGER NOT NULL DEFAULT 1,
    direct_copy_selected INTEGER NOT NULL DEFAULT 1,
    telegram_enabled INTEGER NOT NULL DEFAULT 1,
    lot_mode TEXT NOT NULL DEFAULT 'proportional' CHECK(lot_mode IN ('fixed', 'multiplier', 'risk_percent', 'proportional')),
    lot_value REAL NOT NULL DEFAULT 1.0,
    max_lot REAL NOT NULL DEFAULT 10.0,
    risk_basis TEXT NOT NULL DEFAULT 'equity' CHECK(risk_basis IN ('balance', 'equity')),
    investor_risk_level REAL NOT NULL DEFAULT 1.0,
    last_reconciled_pnl REAL NOT NULL DEFAULT 0,
    bridge_token_hash TEXT NOT NULL,
    bridge_token_prefix TEXT NOT NULL,
    bridge_token_enc TEXT NOT NULL DEFAULT '',
    bridge_token_validity_mode TEXT NOT NULL DEFAULT 'unlimited',
    bridge_token_validity_days INTEGER,
    bridge_token_expires_at TEXT,
    is_simulated INTEGER NOT NULL DEFAULT 0,
    daily_profit_limit_enabled INTEGER NOT NULL DEFAULT 0,
    daily_profit_limit_mode TEXT NOT NULL DEFAULT 'amount',
    daily_profit_limit_value REAL NOT NULL DEFAULT 0,
    daily_profit_limit_action TEXT NOT NULL DEFAULT 'close_and_block',
    daily_tracking_date TEXT NOT NULL DEFAULT '',
    daily_reference_balance REAL NOT NULL DEFAULT 0,
    daily_limit_locked_date TEXT NOT NULL DEFAULT '',
    daily_lock_bypass_date TEXT NOT NULL DEFAULT '',
    daily_drawdown_mode TEXT NOT NULL DEFAULT 'inherit_global',
    daily_drawdown_enabled INTEGER NOT NULL DEFAULT 0,
    daily_drawdown_percent REAL NOT NULL DEFAULT 0,
    daily_drawdown_action TEXT NOT NULL DEFAULT 'close_and_block',
    daily_drawdown_locked_date TEXT NOT NULL DEFAULT '',
    daily_drawdown_bypass_date TEXT NOT NULL DEFAULT '',
    master_be_enabled INTEGER NOT NULL DEFAULT 0,
    master_be_trigger_mode TEXT NOT NULL DEFAULT 'pips',
    master_be_trigger_value REAL NOT NULL DEFAULT 20,
    master_be_offset_pips REAL NOT NULL DEFAULT 2,
    master_trailing_enabled INTEGER NOT NULL DEFAULT 0,
    master_trailing_mode TEXT NOT NULL DEFAULT 'percent',
    master_trailing_activation_mode TEXT NOT NULL DEFAULT 'pips',
    master_trailing_activation_value REAL NOT NULL DEFAULT 30,
    master_trailing_value REAL NOT NULL DEFAULT 50,
    global_fallback_enabled INTEGER NOT NULL DEFAULT 1,
    public_ip TEXT NOT NULL DEFAULT '',
    public_ip_updated_at TEXT,
    local_ip TEXT NOT NULL DEFAULT '',
    local_relay_url TEXT NOT NULL DEFAULT '',
    sync_route TEXT NOT NULL DEFAULT 'WAN',
    last_heartbeat_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS signals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER,
    master_account_id INTEGER NOT NULL,
    master_ticket TEXT,
    telegram_message_id INTEGER,
    symbol TEXT NOT NULL,
    order_type TEXT NOT NULL CHECK(order_type IN ('BUY', 'SELL', 'BUY_LIMIT', 'SELL_LIMIT', 'BUY_STOP', 'SELL_STOP')),
    lot REAL NOT NULL,
    entry_price REAL NOT NULL,
    sl REAL,
    tp1 REAL,
    tp2 REAL,
    tp3 REAL,
    tp_targets_json TEXT NOT NULL DEFAULT '[]',
    tp_mode TEXT NOT NULL DEFAULT 'split_lot',
    comment TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('PENDING_VALIDATION', 'ACTIVE', 'UPDATED', 'CANCELLED', 'CLOSED')),
    target_account_ids TEXT NOT NULL DEFAULT '[]',
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (master_account_id) REFERENCES mt5_accounts(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS trade_executions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    signal_id INTEGER NOT NULL,
    account_id INTEGER NOT NULL,
    ticket TEXT NOT NULL,
    symbol TEXT NOT NULL,
    order_type TEXT NOT NULL,
    lot REAL NOT NULL,
    entry_price REAL NOT NULL,
    current_price REAL NOT NULL,
    sl REAL,
    tp1 REAL,
    tp2 REAL,
    tp3 REAL,
    tp_targets_json TEXT NOT NULL DEFAULT '[]',
    tp_index INTEGER NOT NULL DEFAULT 1,
    tp_label TEXT NOT NULL DEFAULT '',
    profit REAL NOT NULL DEFAULT 0,
    commission REAL NOT NULL DEFAULT 0,
    swap REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'PENDING', 'CLOSED', 'CANCELLED', 'REJECTED')),
    pending_action TEXT NOT NULL DEFAULT '',
    execution_verified INTEGER NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    comment TEXT NOT NULL DEFAULT '',
    peak_price REAL,
    peak_profit_pips REAL NOT NULL DEFAULT 0,
    be_applied INTEGER NOT NULL DEFAULT 0,
    trailing_active INTEGER NOT NULL DEFAULT 0,
    opened_at TEXT NOT NULL DEFAULT (datetime('now')),
    closed_at TEXT,
    FOREIGN KEY (signal_id) REFERENCES signals(id) ON DELETE CASCADE,
    FOREIGN KEY (account_id) REFERENCES mt5_accounts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS bridge_commands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    signal_id INTEGER,
    action TEXT NOT NULL CHECK(action IN ('OPEN', 'MODIFY', 'CLOSE', 'CANCEL')),
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'QUEUED' CHECK(status IN ('QUEUED', 'DELIVERED', 'EXECUTED', 'FAILED')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (account_id) REFERENCES mt5_accounts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS terminal_errors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER,
    account_id INTEGER NOT NULL,
    signal_id INTEGER,
    code TEXT NOT NULL,
    severity TEXT NOT NULL CHECK(severity IN ('critical', 'warning', 'info')),
    message TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT,
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (account_id) REFERENCES mt5_accounts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS execution_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER,
    level TEXT NOT NULL CHECK(level IN ('INFO', 'SUCCESS', 'WARN', 'ERROR')),
    category TEXT NOT NULL,
    account_id INTEGER,
    signal_id INTEGER,
    actor TEXT NOT NULL DEFAULT 'Système',
    message TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS equity_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER,
    timestamp TEXT NOT NULL DEFAULT (datetime('now')),
    total_balance REAL NOT NULL,
    total_equity REAL NOT NULL,
    master_equity REAL NOT NULL,
    realized_pnl REAL NOT NULL,
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS telegram_settings (
    owner_user_id INTEGER PRIMARY KEY,
    telegram_enabled INTEGER NOT NULL DEFAULT 0,
    bot_token_enc TEXT NOT NULL DEFAULT '',
    bot_token_prefix TEXT NOT NULL DEFAULT '',
    bot_username TEXT NOT NULL DEFAULT '',
    personal_api_id INTEGER,
    personal_api_hash_enc TEXT NOT NULL DEFAULT '',
    personal_phone TEXT NOT NULL DEFAULT '',
    personal_session_enc TEXT NOT NULL DEFAULT '',
    personal_username TEXT NOT NULL DEFAULT '',
    personal_connected INTEGER NOT NULL DEFAULT 0,
    webhook_secret TEXT NOT NULL DEFAULT '',
    bot_update_offset INTEGER NOT NULL DEFAULT 0,
    ai_provider TEXT NOT NULL DEFAULT 'local_parser',
    ollama_text_model TEXT NOT NULL DEFAULT '',
    ollama_vision_model TEXT NOT NULL DEFAULT '',
    ai_fallback_local INTEGER NOT NULL DEFAULT 1,
    parsing_priority TEXT NOT NULL DEFAULT 'regex_smart_then_byok',
    byok_provider TEXT NOT NULL DEFAULT 'gemini',
    byok_api_key_enc TEXT NOT NULL DEFAULT '',
    byok_key_prefix TEXT NOT NULL DEFAULT '',
    byok_model TEXT NOT NULL DEFAULT '',
    byok_base_url TEXT NOT NULL DEFAULT '',
    global_execution_mode TEXT NOT NULL DEFAULT 'manual' CHECK(global_execution_mode IN ('auto', 'manual')),
    default_lot REAL NOT NULL DEFAULT 0.10,
    default_tp_mode TEXT NOT NULL DEFAULT 'split_lot' CHECK(default_tp_mode IN ('split_lot', 'full_lot', 'partial_close')),
    auto_tp_rr_ratio REAL NOT NULL DEFAULT 2.0,
    max_tp_count INTEGER NOT NULL DEFAULT 0,
    auto_close_pending_on_last_tp INTEGER NOT NULL DEFAULT 1,
    polling_interval_sec INTEGER NOT NULL DEFAULT 15,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS telegram_channels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    channel_identifier TEXT NOT NULL,
    normalized_identifier TEXT NOT NULL,
    channel_type TEXT NOT NULL CHECK(channel_type IN ('username', 'id')),
    label TEXT NOT NULL DEFAULT '',
    source_mode TEXT NOT NULL DEFAULT 'auto' CHECK(source_mode IN ('auto', 'public_web', 'bot_api', 'personal_account')),
    signal_content_mode TEXT NOT NULL DEFAULT 'both' CHECK(signal_content_mode IN ('text', 'image', 'both')),
    enabled INTEGER NOT NULL DEFAULT 1,
    execution_mode TEXT NOT NULL DEFAULT 'inherit' CHECK(execution_mode IN ('inherit', 'auto', 'manual')),
    tp_mode TEXT NOT NULL DEFAULT 'inherit' CHECK(tp_mode IN ('inherit', 'split_lot', 'full_lot', 'partial_close')),
    max_tp_count INTEGER,
    auto_close_pending_on_last_tp TEXT NOT NULL DEFAULT 'inherit' CHECK(auto_close_pending_on_last_tp IN ('inherit', 'enabled', 'disabled')),
    master_lot REAL,
    target_account_ids TEXT NOT NULL DEFAULT '[]',
    last_external_message_id INTEGER NOT NULL DEFAULT 0,
    last_synced_at TEXT,
    last_error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(owner_user_id, normalized_identifier),
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS telegram_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    channel_id INTEGER,
    channel_label TEXT NOT NULL DEFAULT '',
    channel_identifier TEXT NOT NULL DEFAULT '',
    external_message_id INTEGER NOT NULL DEFAULT 0,
    content_hash TEXT NOT NULL DEFAULT '',
    raw_text TEXT NOT NULL,
    media_kind TEXT NOT NULL DEFAULT 'text',
    image_sha256 TEXT NOT NULL DEFAULT '',
    image_rel_path TEXT NOT NULL DEFAULT '',
    message_date TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT NOT NULL DEFAULT 'PARSING' CHECK(status IN ('PARSING', 'VALID_EXECUTED', 'PENDING_VALIDATION', 'REJECTED_MANUAL', 'IGNORED_NON_SIGNAL', 'INVALID_PRICES', 'AI_ERROR')),
    parse_source TEXT NOT NULL DEFAULT 'none',
    learned_format_id INTEGER,
    parsed_json TEXT NOT NULL DEFAULT '',
    error_message TEXT NOT NULL DEFAULT '',
    created_signal_ids TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (channel_id) REFERENCES telegram_channels(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS telegram_signal_formats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER,
    created_by_name TEXT NOT NULL DEFAULT '',
    signature TEXT NOT NULL UNIQUE,
    template_preview TEXT NOT NULL,
    extraction_rules_json TEXT NOT NULL DEFAULT '{}',
    sample_raw TEXT NOT NULL DEFAULT '',
    sample_symbol TEXT NOT NULL DEFAULT '',
    sample_action TEXT NOT NULL DEFAULT '',
    has_zone INTEGER NOT NULL DEFAULT 0,
    tp_count INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    source_type TEXT NOT NULL DEFAULT 'auto_agent',
    decision_note TEXT NOT NULL DEFAULT '',
    use_count INTEGER NOT NULL DEFAULT 1,
    last_used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS telegram_visual_examples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER,
    created_by_name TEXT NOT NULL DEFAULT '',
    channel_id INTEGER,
    source_message_id INTEGER,
    image_kind TEXT NOT NULL DEFAULT 'chart' CHECK(image_kind IN ('chart', 'text_card', 'non_signal')),
    image_sha256 TEXT NOT NULL DEFAULT '',
    image_rel_path TEXT NOT NULL DEFAULT '',
    caption_sample TEXT NOT NULL DEFAULT '',
    expected_json TEXT NOT NULL DEFAULT '{}',
    visual_notes TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    use_count INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (channel_id) REFERENCES telegram_channels(id) ON DELETE SET NULL,
    FOREIGN KEY (source_message_id) REFERENCES telegram_messages(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS account_journal_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    account_id INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    mood_tag TEXT NOT NULL DEFAULT 'Analyse',
    note TEXT NOT NULL,
    linked_trade_id INTEGER,
    equity_at_note REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (account_id) REFERENCES mt5_accounts(id) ON DELETE CASCADE,
    FOREIGN KEY (linked_trade_id) REFERENCES trade_executions(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS user_protection_settings (
    owner_user_id INTEGER PRIMARY KEY,
    global_be_enabled INTEGER NOT NULL DEFAULT 0,
    global_be_trigger_mode TEXT NOT NULL DEFAULT 'pips' CHECK(global_be_trigger_mode IN ('pips', 'percent')),
    global_be_trigger_value REAL NOT NULL DEFAULT 20,
    global_be_offset_pips REAL NOT NULL DEFAULT 2,
    global_trailing_enabled INTEGER NOT NULL DEFAULT 0,
    global_trailing_mode TEXT NOT NULL DEFAULT 'percent' CHECK(global_trailing_mode IN ('pips', 'percent')),
    global_trailing_activation_mode TEXT NOT NULL DEFAULT 'pips' CHECK(global_trailing_activation_mode IN ('pips', 'percent')),
    global_trailing_activation_value REAL NOT NULL DEFAULT 30,
    global_trailing_value REAL NOT NULL DEFAULT 50,
    pending_expiry_enabled INTEGER NOT NULL DEFAULT 0,
    pending_expiry_value REAL NOT NULL DEFAULT 24,
    pending_expiry_unit TEXT NOT NULL DEFAULT 'hours' CHECK(pending_expiry_unit IN ('minutes', 'hours', 'days')),
    global_daily_drawdown_enabled INTEGER NOT NULL DEFAULT 0,
    global_daily_drawdown_percent REAL NOT NULL DEFAULT 0,
    global_daily_drawdown_action TEXT NOT NULL DEFAULT 'close_and_block' CHECK(global_daily_drawdown_action IN ('close_and_block', 'block_only')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS agent_skill_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version TEXT NOT NULL DEFAULT '1.0.0',
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'architecture' CHECK(category IN ('mt5_bridge', 'protection', 'security', 'interface', 'architecture')),
    summary TEXT NOT NULL,
    impact_area TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'done' CHECK(status IN ('done', 'in_progress', 'planned')),
    completed_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_by TEXT NOT NULL DEFAULT 'Agent IA',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_telegram_messages_owner ON telegram_messages(owner_user_id, id DESC);
  CREATE INDEX IF NOT EXISTS idx_telegram_messages_channel_ext ON telegram_messages(channel_id, external_message_id);
  CREATE INDEX IF NOT EXISTS idx_telegram_formats_global ON telegram_signal_formats(use_count DESC, id DESC);
  CREATE INDEX IF NOT EXISTS idx_telegram_visual_examples_owner ON telegram_visual_examples(owner_user_id, enabled, channel_id, use_count DESC, id DESC);
  CREATE INDEX IF NOT EXISTS idx_account_journal_notes_acc ON account_journal_notes(account_id, id DESC);
  CREATE INDEX IF NOT EXISTS idx_agent_skill_logs_date ON agent_skill_logs(completed_at DESC, id DESC);
`);

(function runMigrations() {
  // Tighten legacy users table if needed
  const usersTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'")
    .get() as { sql: string } | undefined;

  if (usersTable && usersTable.sql.includes("'investor'")) {
    db.pragma('foreign_keys = OFF');
    const migrateUsers = db.transaction(() => {
      db.exec(`UPDATE users SET role = 'viewer' WHERE role = 'investor'`);
      db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          matricule TEXT UNIQUE,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          phone TEXT NOT NULL DEFAULT '',
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('super_admin', 'master_trader', 'operator', 'viewer')),
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO users_new (id, name, email, password_hash, role, active, created_at)
        SELECT id, name, email, password_hash, role, active, created_at FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `);
    });
    migrateUsers();
    db.pragma('foreign_keys = ON');
  }

  const userCols = (db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name);
  if (!userCols.includes('matricule')) {
    db.exec('ALTER TABLE users ADD COLUMN matricule TEXT');
  }
  if (!userCols.includes('phone')) {
    db.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_matricule ON users(matricule)');

  // Backfill matricules for existing users that don't have one
  const missingMatUsers = db
    .prepare("SELECT id, role FROM users WHERE matricule IS NULL OR trim(matricule) = ''")
    .all() as { id: number; role: string }[];
  for (const u of missingMatUsers) {
    const code =
      u.role === 'super_admin'
        ? `AM-SA-${String(u.id).padStart(4, '0')}`
        : `AM-26-${String(u.id).padStart(4, '0')}`;
    db.prepare('UPDATE users SET matricule = ? WHERE id = ?').run(code, u.id);
  }

  const accCols = (db.prepare('PRAGMA table_info(mt5_accounts)').all() as { name: string }[]).map(
    (c) => c.name
  );
  if (!accCols.includes('leverage')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN leverage INTEGER NOT NULL DEFAULT 100');
  }
  if (!accCols.includes('balance_synced')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN balance_synced INTEGER NOT NULL DEFAULT 1');
  }
  if (!accCols.includes('investor_risk_level')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN investor_risk_level REAL NOT NULL DEFAULT 1.0');
  }
  if (!accCols.includes('last_reconciled_pnl')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN last_reconciled_pnl REAL NOT NULL DEFAULT 0');
  }
  if (!accCols.includes('owner_user_id')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN owner_user_id INTEGER');
  }
  if (!accCols.includes('direct_copy_selected')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN direct_copy_selected INTEGER NOT NULL DEFAULT 1');
  }
  if (!accCols.includes('telegram_enabled')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN telegram_enabled INTEGER NOT NULL DEFAULT 1');
  }
  if (!accCols.includes('bridge_token_enc')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN bridge_token_enc TEXT NOT NULL DEFAULT ''");
  }
  if (!accCols.includes('bridge_token_validity_mode')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN bridge_token_validity_mode TEXT NOT NULL DEFAULT 'unlimited'");
  }
  db.exec('DROP TABLE IF EXISTS ea_enrollments');
  db.exec("DELETE FROM platform_settings WHERE key = 'ea_enrollment_mode'");
  if (!accCols.includes('bridge_token_validity_days')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN bridge_token_validity_days INTEGER');
  }
  if (!accCols.includes('bridge_token_expires_at')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN bridge_token_expires_at TEXT');
  }
  if (!accCols.includes('daily_profit_limit_enabled')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN daily_profit_limit_enabled INTEGER NOT NULL DEFAULT 0');
  }
  if (!accCols.includes('daily_profit_limit_mode')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN daily_profit_limit_mode TEXT NOT NULL DEFAULT 'amount'");
  }
  if (!accCols.includes('daily_profit_limit_value')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN daily_profit_limit_value REAL NOT NULL DEFAULT 0');
  }
  if (!accCols.includes('daily_profit_limit_action')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN daily_profit_limit_action TEXT NOT NULL DEFAULT 'close_and_block'");
  }
  if (!accCols.includes('daily_tracking_date')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN daily_tracking_date TEXT NOT NULL DEFAULT ''");
  }
  if (!accCols.includes('daily_reference_balance')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN daily_reference_balance REAL NOT NULL DEFAULT 0');
  }
  if (!accCols.includes('daily_limit_locked_date')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN daily_limit_locked_date TEXT NOT NULL DEFAULT ''");
  }
  if (!accCols.includes('daily_lock_bypass_date')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN daily_lock_bypass_date TEXT NOT NULL DEFAULT ''");
  }
  if (!accCols.includes('daily_drawdown_mode')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN daily_drawdown_mode TEXT NOT NULL DEFAULT 'inherit_global'");
  }
  if (!accCols.includes('daily_drawdown_enabled')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN daily_drawdown_enabled INTEGER NOT NULL DEFAULT 0');
  }
  if (!accCols.includes('daily_drawdown_percent')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN daily_drawdown_percent REAL NOT NULL DEFAULT 0');
  }
  if (!accCols.includes('daily_drawdown_action')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN daily_drawdown_action TEXT NOT NULL DEFAULT 'close_and_block'");
  }
  if (!accCols.includes('daily_drawdown_locked_date')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN daily_drawdown_locked_date TEXT NOT NULL DEFAULT ''");
  }
  if (!accCols.includes('daily_drawdown_bypass_date')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN daily_drawdown_bypass_date TEXT NOT NULL DEFAULT ''");
  }
  if (!accCols.includes('master_be_enabled')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN master_be_enabled INTEGER NOT NULL DEFAULT 0');
  }
  if (!accCols.includes('master_be_trigger_mode')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN master_be_trigger_mode TEXT NOT NULL DEFAULT 'pips'");
  }
  if (!accCols.includes('master_be_trigger_value')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN master_be_trigger_value REAL NOT NULL DEFAULT 20');
  }
  if (!accCols.includes('master_be_offset_pips')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN master_be_offset_pips REAL NOT NULL DEFAULT 2');
  }
  if (!accCols.includes('master_trailing_enabled')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN master_trailing_enabled INTEGER NOT NULL DEFAULT 0');
  }
  if (!accCols.includes('master_trailing_mode')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN master_trailing_mode TEXT NOT NULL DEFAULT 'percent'");
  }
  if (!accCols.includes('master_trailing_activation_mode')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN master_trailing_activation_mode TEXT NOT NULL DEFAULT 'pips'");
  }
  if (!accCols.includes('master_trailing_activation_value')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN master_trailing_activation_value REAL NOT NULL DEFAULT 30');
  }
  if (!accCols.includes('master_trailing_value')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN master_trailing_value REAL NOT NULL DEFAULT 50');
  }
  if (!accCols.includes('global_fallback_enabled')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN global_fallback_enabled INTEGER NOT NULL DEFAULT 1');
  }
  if (!accCols.includes('public_ip')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN public_ip TEXT NOT NULL DEFAULT ''");
  }
  if (!accCols.includes('public_ip_updated_at')) {
    db.exec('ALTER TABLE mt5_accounts ADD COLUMN public_ip_updated_at TEXT');
  }
  if (!accCols.includes('local_ip')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN local_ip TEXT NOT NULL DEFAULT ''");
  }
  if (!accCols.includes('local_relay_url')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN local_relay_url TEXT NOT NULL DEFAULT ''");
  }
  if (!accCols.includes('sync_route')) {
    db.exec("ALTER TABLE mt5_accounts ADD COLUMN sync_route TEXT NOT NULL DEFAULT 'WAN'");
  }

  const tgSetCols = (db.prepare('PRAGMA table_info(telegram_settings)').all() as { name: string }[]).map(
    (c) => c.name
  );
  if (!tgSetCols.includes('bot_username')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN bot_username TEXT NOT NULL DEFAULT ''");
  }
  if (!tgSetCols.includes('auto_tp_rr_ratio')) {
    db.exec('ALTER TABLE telegram_settings ADD COLUMN auto_tp_rr_ratio REAL NOT NULL DEFAULT 2.0');
  }
  if (!tgSetCols.includes('personal_api_id')) {
    db.exec('ALTER TABLE telegram_settings ADD COLUMN personal_api_id INTEGER');
  }
  if (!tgSetCols.includes('personal_api_hash_enc')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN personal_api_hash_enc TEXT NOT NULL DEFAULT ''");
  }
  if (!tgSetCols.includes('personal_phone')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN personal_phone TEXT NOT NULL DEFAULT ''");
  }
  if (!tgSetCols.includes('personal_session_enc')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN personal_session_enc TEXT NOT NULL DEFAULT ''");
  }
  if (!tgSetCols.includes('personal_username')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN personal_username TEXT NOT NULL DEFAULT ''");
  }
  if (!tgSetCols.includes('personal_connected')) {
    db.exec('ALTER TABLE telegram_settings ADD COLUMN personal_connected INTEGER NOT NULL DEFAULT 0');
  }
  if (!tgSetCols.includes('ai_provider')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN ai_provider TEXT NOT NULL DEFAULT 'gemini'");
  }
  if (!tgSetCols.includes('ollama_text_model')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN ollama_text_model TEXT NOT NULL DEFAULT 'qwen2.5:7b'");
  }
  if (!tgSetCols.includes('ollama_vision_model')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN ollama_vision_model TEXT NOT NULL DEFAULT 'llama3.2-vision'");
  }
  if (!tgSetCols.includes('ai_fallback_local')) {
    db.exec('ALTER TABLE telegram_settings ADD COLUMN ai_fallback_local INTEGER NOT NULL DEFAULT 1');
  }
  if (!tgSetCols.includes('max_tp_count')) {
    db.exec('ALTER TABLE telegram_settings ADD COLUMN max_tp_count INTEGER NOT NULL DEFAULT 0');
  }
  if (!tgSetCols.includes('parsing_priority')) {
    db.exec(
      "ALTER TABLE telegram_settings ADD COLUMN parsing_priority TEXT NOT NULL DEFAULT 'regex_smart_then_byok'"
    );
  }
  if (!tgSetCols.includes('byok_provider')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN byok_provider TEXT NOT NULL DEFAULT 'gemini'");
  }
  if (!tgSetCols.includes('byok_api_key_enc')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN byok_api_key_enc TEXT NOT NULL DEFAULT ''");
  }
  if (!tgSetCols.includes('byok_key_prefix')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN byok_key_prefix TEXT NOT NULL DEFAULT ''");
  }
  if (!tgSetCols.includes('byok_model')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN byok_model TEXT NOT NULL DEFAULT ''");
  }
  if (!tgSetCols.includes('byok_base_url')) {
    db.exec("ALTER TABLE telegram_settings ADD COLUMN byok_base_url TEXT NOT NULL DEFAULT ''");
  }
  if (!tgSetCols.includes('auto_close_pending_on_last_tp')) {
    db.exec('ALTER TABLE telegram_settings ADD COLUMN auto_close_pending_on_last_tp INTEGER NOT NULL DEFAULT 1');
  }

  const tgChCols = (db.prepare('PRAGMA table_info(telegram_channels)').all() as { name: string }[]).map(
    (c) => c.name
  );
  if (!tgChCols.includes('signal_content_mode')) {
    db.exec("ALTER TABLE telegram_channels ADD COLUMN signal_content_mode TEXT NOT NULL DEFAULT 'both'");
  }
  if (!tgChCols.includes('max_tp_count')) {
    db.exec('ALTER TABLE telegram_channels ADD COLUMN max_tp_count INTEGER');
  }
  if (!tgChCols.includes('auto_close_pending_on_last_tp')) {
    db.exec(
      "ALTER TABLE telegram_channels ADD COLUMN auto_close_pending_on_last_tp TEXT NOT NULL DEFAULT 'inherit'"
    );
  }

  const tgChannelsTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='telegram_channels'")
    .get() as { sql: string } | undefined;
  if (tgChannelsTable && !tgChannelsTable.sql.includes("'personal_account'")) {
    db.pragma('foreign_keys = OFF');
    const migrateChannels = db.transaction(() => {
      db.exec(`
        CREATE TABLE telegram_channels_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          owner_user_id INTEGER NOT NULL,
          channel_identifier TEXT NOT NULL,
          normalized_identifier TEXT NOT NULL,
          channel_type TEXT NOT NULL CHECK(channel_type IN ('username', 'id')),
          label TEXT NOT NULL DEFAULT '',
          source_mode TEXT NOT NULL DEFAULT 'auto' CHECK(source_mode IN ('auto', 'public_web', 'bot_api', 'personal_account')),
          signal_content_mode TEXT NOT NULL DEFAULT 'both' CHECK(signal_content_mode IN ('text', 'image', 'both')),
          enabled INTEGER NOT NULL DEFAULT 1,
          execution_mode TEXT NOT NULL DEFAULT 'inherit' CHECK(execution_mode IN ('inherit', 'auto', 'manual')),
          tp_mode TEXT NOT NULL DEFAULT 'inherit' CHECK(tp_mode IN ('inherit', 'split_lot', 'full_lot', 'partial_close')),
          master_lot REAL,
          target_account_ids TEXT NOT NULL DEFAULT '[]',
          last_external_message_id INTEGER NOT NULL DEFAULT 0,
          last_synced_at TEXT,
          last_error TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(owner_user_id, normalized_identifier),
          FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        INSERT INTO telegram_channels_new (
          id, owner_user_id, channel_identifier, normalized_identifier, channel_type, label,
          source_mode, signal_content_mode, enabled, execution_mode, tp_mode, master_lot,
          target_account_ids, last_external_message_id, last_synced_at, last_error, created_at
        )
        SELECT
          id, owner_user_id, channel_identifier, normalized_identifier, channel_type, label,
          source_mode, COALESCE(signal_content_mode, 'both'), enabled, execution_mode, tp_mode, master_lot,
          target_account_ids, last_external_message_id, last_synced_at, last_error, created_at
        FROM telegram_channels;
        DROP TABLE telegram_channels;
        ALTER TABLE telegram_channels_new RENAME TO telegram_channels;
      `);
    });
    migrateChannels();
    db.pragma('foreign_keys = ON');
  }

  const tgMsgCols = (db.prepare('PRAGMA table_info(telegram_messages)').all() as { name: string }[]).map(
    (c) => c.name
  );
  if (!tgMsgCols.includes('parse_source')) {
    db.exec("ALTER TABLE telegram_messages ADD COLUMN parse_source TEXT NOT NULL DEFAULT 'none'");
  }
  if (!tgMsgCols.includes('learned_format_id')) {
    db.exec('ALTER TABLE telegram_messages ADD COLUMN learned_format_id INTEGER');
  }
  if (!tgMsgCols.includes('media_kind')) {
    db.exec("ALTER TABLE telegram_messages ADD COLUMN media_kind TEXT NOT NULL DEFAULT 'text'");
  }
  if (!tgMsgCols.includes('image_sha256')) {
    db.exec("ALTER TABLE telegram_messages ADD COLUMN image_sha256 TEXT NOT NULL DEFAULT ''");
  }
  if (!tgMsgCols.includes('image_rel_path')) {
    db.exec("ALTER TABLE telegram_messages ADD COLUMN image_rel_path TEXT NOT NULL DEFAULT ''");
  }

  // Migrate telegram_signal_formats to global signature uniqueness + created_by_name if legacy per-owner constraint exists
  const tgFormatsTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='telegram_signal_formats'")
    .get() as { sql: string } | undefined;
  if (tgFormatsTable && tgFormatsTable.sql.includes('UNIQUE(owner_user_id, signature)')) {
    db.pragma('foreign_keys = OFF');
    const migrateFormats = db.transaction(() => {
      db.exec(`
        CREATE TABLE telegram_signal_formats_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          owner_user_id INTEGER,
          created_by_name TEXT NOT NULL DEFAULT '',
          signature TEXT NOT NULL UNIQUE,
          template_preview TEXT NOT NULL,
          extraction_rules_json TEXT NOT NULL DEFAULT '{}',
          sample_raw TEXT NOT NULL DEFAULT '',
          sample_symbol TEXT NOT NULL DEFAULT '',
          sample_action TEXT NOT NULL DEFAULT '',
          has_zone INTEGER NOT NULL DEFAULT 0,
          tp_count INTEGER NOT NULL DEFAULT 0,
          use_count INTEGER NOT NULL DEFAULT 1,
          last_used_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL
        );
      `);
      const legacyRows = db
        .prepare(
          `SELECT f.*, COALESCE(u.name, 'Trader Maître') as owner_name
           FROM telegram_signal_formats f
           LEFT JOIN users u ON u.id = f.owner_user_id
           ORDER BY f.use_count DESC, f.id ASC`
        )
        .all() as Array<Record<string, unknown>>;

      const seenSigToNewId = new Map<string, number>();
      for (const r of legacyRows) {
        const sig = String(r.signature || '');
        const oldId = Number(r.id);
        const existingNewId = seenSigToNewId.get(sig);
        if (existingNewId) {
          db.prepare(
            "UPDATE telegram_signal_formats_new SET use_count = use_count + ?, last_used_at = COALESCE(MAX(last_used_at, ?), last_used_at, ?) WHERE id = ?"
          ).run(Number(r.use_count || 1), r.last_used_at || null, r.last_used_at || null, existingNewId);
          db.prepare('UPDATE telegram_messages SET learned_format_id = ? WHERE learned_format_id = ?').run(
            existingNewId,
            oldId
          );
        } else {
          const ins = db
            .prepare(
              `INSERT INTO telegram_signal_formats_new (
                owner_user_id, created_by_name, signature, template_preview, extraction_rules_json,
                sample_raw, sample_symbol, sample_action, has_zone, tp_count, use_count, last_used_at, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              r.owner_user_id ?? null,
              String(r.owner_name || 'Trader Maître'),
              sig,
              String(r.template_preview || ''),
              String(r.extraction_rules_json || '{}'),
              String(r.sample_raw || ''),
              String(r.sample_symbol || ''),
              String(r.sample_action || ''),
              Number(r.has_zone || 0),
              Number(r.tp_count || 0),
              Number(r.use_count || 1),
              r.last_used_at || null,
              String(r.created_at || new Date().toISOString())
            );
          const newId = Number(ins.lastInsertRowid);
          seenSigToNewId.set(sig, newId);
          db.prepare('UPDATE telegram_messages SET learned_format_id = ? WHERE learned_format_id = ?').run(
            newId,
            oldId
          );
        }
      }

      db.exec(`
        DROP INDEX IF EXISTS idx_telegram_formats_owner;
        DROP TABLE telegram_signal_formats;
        ALTER TABLE telegram_signal_formats_new RENAME TO telegram_signal_formats;
        CREATE INDEX IF NOT EXISTS idx_telegram_formats_global ON telegram_signal_formats(use_count DESC, id DESC);
      `);
    });
    migrateFormats();
    db.pragma('foreign_keys = ON');
  } else {
    const fmtCols = (db.prepare('PRAGMA table_info(telegram_signal_formats)').all() as { name: string }[]).map(
      (c) => c.name
    );
    if (!fmtCols.includes('created_by_name')) {
      db.exec("ALTER TABLE telegram_signal_formats ADD COLUMN created_by_name TEXT NOT NULL DEFAULT ''");
    }
    if (!fmtCols.includes('enabled')) {
      db.exec('ALTER TABLE telegram_signal_formats ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1');
    }
    if (!fmtCols.includes('source_type')) {
      db.exec("ALTER TABLE telegram_signal_formats ADD COLUMN source_type TEXT NOT NULL DEFAULT 'auto_agent'");
    }
    if (!fmtCols.includes('decision_note')) {
      db.exec("ALTER TABLE telegram_signal_formats ADD COLUMN decision_note TEXT NOT NULL DEFAULT ''");
    }
    db.exec('CREATE INDEX IF NOT EXISTS idx_telegram_formats_global ON telegram_signal_formats(use_count DESC, id DESC)');
  }

  const sigCols = (db.prepare('PRAGMA table_info(signals)').all() as { name: string }[]).map(
    (c) => c.name
  );
  if (!sigCols.includes('master_ticket')) {
    db.exec('ALTER TABLE signals ADD COLUMN master_ticket TEXT');
  }
  if (!sigCols.includes('tp_mode')) {
    db.exec("ALTER TABLE signals ADD COLUMN tp_mode TEXT NOT NULL DEFAULT 'split_lot'");
  }
  if (!sigCols.includes('owner_user_id')) {
    db.exec('ALTER TABLE signals ADD COLUMN owner_user_id INTEGER');
  }
  if (!sigCols.includes('telegram_message_id')) {
    db.exec('ALTER TABLE signals ADD COLUMN telegram_message_id INTEGER');
  }
  if (!sigCols.includes('tp_targets_json')) {
    db.exec("ALTER TABLE signals ADD COLUMN tp_targets_json TEXT NOT NULL DEFAULT '[]'");
  }

  const trCols = (db.prepare('PRAGMA table_info(trade_executions)').all() as { name: string }[]).map(
    (c) => c.name
  );
  if (!trCols.includes('tp_targets_json')) {
    db.exec("ALTER TABLE trade_executions ADD COLUMN tp_targets_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!trCols.includes('tp_index')) {
    db.exec('ALTER TABLE trade_executions ADD COLUMN tp_index INTEGER NOT NULL DEFAULT 1');
  }
  if (!trCols.includes('tp_label')) {
    db.exec("ALTER TABLE trade_executions ADD COLUMN tp_label TEXT NOT NULL DEFAULT ''");
  }
  if (!trCols.includes('execution_verified')) {
    db.exec('ALTER TABLE trade_executions ADD COLUMN execution_verified INTEGER NOT NULL DEFAULT 0');
    db.exec(
      `UPDATE trade_executions
       SET execution_verified = 1
       WHERE account_id IN (SELECT id FROM mt5_accounts WHERE is_simulated = 1)`
    );
  }
  if (!trCols.includes('last_error')) {
    db.exec("ALTER TABLE trade_executions ADD COLUMN last_error TEXT NOT NULL DEFAULT ''");
  }
  if (!trCols.includes('pending_action')) {
    db.exec("ALTER TABLE trade_executions ADD COLUMN pending_action TEXT NOT NULL DEFAULT ''");
  }
  if (!trCols.includes('peak_price')) {
    db.exec('ALTER TABLE trade_executions ADD COLUMN peak_price REAL');
  }
  if (!trCols.includes('peak_profit_pips')) {
    db.exec('ALTER TABLE trade_executions ADD COLUMN peak_profit_pips REAL NOT NULL DEFAULT 0');
  }
  if (!trCols.includes('be_applied')) {
    db.exec('ALTER TABLE trade_executions ADD COLUMN be_applied INTEGER NOT NULL DEFAULT 0');
  }
  if (!trCols.includes('trailing_active')) {
    db.exec('ALTER TABLE trade_executions ADD COLUMN trailing_active INTEGER NOT NULL DEFAULT 0');
  }

  const errCols = (db.prepare('PRAGMA table_info(terminal_errors)').all() as { name: string }[]).map(
    (c) => c.name
  );
  if (!errCols.includes('owner_user_id')) {
    db.exec('ALTER TABLE terminal_errors ADD COLUMN owner_user_id INTEGER');
  }

  const logCols = (db.prepare('PRAGMA table_info(execution_logs)').all() as { name: string }[]).map(
    (c) => c.name
  );
  if (!logCols.includes('owner_user_id')) {
    db.exec('ALTER TABLE execution_logs ADD COLUMN owner_user_id INTEGER');
  }

  const snapCols = (db.prepare('PRAGMA table_info(equity_snapshots)').all() as { name: string }[]).map(
    (c) => c.name
  );
  if (!snapCols.includes('owner_user_id')) {
    db.exec('ALTER TABLE equity_snapshots ADD COLUMN owner_user_id INTEGER');
  }

  const protCols = (db.prepare('PRAGMA table_info(user_protection_settings)').all() as { name: string }[]).map(
    (c) => c.name
  );
  if (!protCols.includes('pending_expiry_enabled')) {
    db.exec('ALTER TABLE user_protection_settings ADD COLUMN pending_expiry_enabled INTEGER NOT NULL DEFAULT 0');
  }
  if (!protCols.includes('pending_expiry_value')) {
    db.exec('ALTER TABLE user_protection_settings ADD COLUMN pending_expiry_value REAL NOT NULL DEFAULT 24');
  }
  if (!protCols.includes('pending_expiry_unit')) {
    db.exec("ALTER TABLE user_protection_settings ADD COLUMN pending_expiry_unit TEXT NOT NULL DEFAULT 'hours'");
  }
  if (!protCols.includes('global_daily_drawdown_enabled')) {
    db.exec('ALTER TABLE user_protection_settings ADD COLUMN global_daily_drawdown_enabled INTEGER NOT NULL DEFAULT 0');
  }
  if (!protCols.includes('global_daily_drawdown_percent')) {
    db.exec('ALTER TABLE user_protection_settings ADD COLUMN global_daily_drawdown_percent REAL NOT NULL DEFAULT 0');
  }
  if (!protCols.includes('global_daily_drawdown_action')) {
    db.exec("ALTER TABLE user_protection_settings ADD COLUMN global_daily_drawdown_action TEXT NOT NULL DEFAULT 'close_and_block'");
  }

  // Backfill legacy single-tenant rows to the primary super_admin if any exists
  const primaryAdmin = db
    .prepare("SELECT id FROM users WHERE role = 'super_admin' ORDER BY id ASC LIMIT 1")
    .get() as { id: number } | undefined;
  if (primaryAdmin) {
    db.prepare('UPDATE mt5_accounts SET owner_user_id = ? WHERE owner_user_id IS NULL').run(primaryAdmin.id);
    db.prepare('UPDATE signals SET owner_user_id = ? WHERE owner_user_id IS NULL').run(primaryAdmin.id);
    db.prepare('UPDATE terminal_errors SET owner_user_id = ? WHERE owner_user_id IS NULL').run(primaryAdmin.id);
    db.prepare('UPDATE execution_logs SET owner_user_id = ? WHERE owner_user_id IS NULL').run(primaryAdmin.id);
    db.prepare('UPDATE equity_snapshots SET owner_user_id = ? WHERE owner_user_id IS NULL').run(primaryAdmin.id);
  }

  // Seed default editable subscription profiles ONLY if empty
  const profileCount = (db.prepare('SELECT COUNT(*) as c FROM subscription_profiles').get() as { c: number }).c;
  if (profileCount === 0) {
    const insertProfile = db.prepare(`
      INSERT INTO subscription_profiles (
        name, description, max_master_accounts, max_client_accounts, duration_days, price, currency, active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    insertProfile.run(
      'Starter MAM',
      'Pour démarrer un terminal Maître avec réplication sur un cercle restreint de sous-comptes clients.',
      1,
      3,
      30,
      49,
      'USD',
      1
    );
    insertProfile.run(
      'Trader Maître Pro',
      'Profil recommandé pour gérer jusqu’à 10 sous-comptes MT5 clients avec exécution multi-TP complète.',
      1,
      10,
      30,
      99,
      'USD',
      2
    );
    insertProfile.run(
      'Desk Multi-Maître',
      'Capacité étendue multi-stratégies avec 3 comptes Maître et 30 sous-comptes clients sur 90 jours.',
      3,
      30,
      90,
      249,
      'USD',
      3
    );
  }

  const subCols = (db.prepare('PRAGMA table_info(subscriptions)').all() as { name: string }[]).map(
    (c) => c.name
  );
  if (!subCols.includes('payment_method_id')) {
    db.exec('ALTER TABLE subscriptions ADD COLUMN payment_method_id INTEGER');
  }
  if (!subCols.includes('payment_method_type')) {
    db.exec("ALTER TABLE subscriptions ADD COLUMN payment_method_type TEXT NOT NULL DEFAULT 'mobile_money'");
  }
  if (!subCols.includes('payment_proof_path')) {
    db.exec("ALTER TABLE subscriptions ADD COLUMN payment_proof_path TEXT NOT NULL DEFAULT ''");
  }

  // Seed default editable payment methods ONLY if empty
  const pmCount = (db.prepare('SELECT COUNT(*) as c FROM payment_methods').get() as { c: number }).c;
  if (pmCount === 0) {
    const insertPm = db.prepare(`
      INSERT INTO payment_methods (
        type, provider_name, network_or_chain, account_number, account_holder, instructions, active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    `);
    insertPm.run(
      'mobile_money',
      'Orange Money',
      'Orange',
      '+261 32 00 000 00',
      'Account Manager SaaS',
      'Transférez le montant exact puis saisissez le numéro expéditeur et la référence ou joignez votre capture d’écran.',
      1
    );
    insertPm.run(
      'mobile_money',
      'Airtel Money',
      'Airtel',
      '+261 33 00 000 00',
      'Account Manager SaaS',
      'Effectuez le dépôt Airtel Money et indiquez la référence SMS ou importez la capture du reçu.',
      2
    );
    insertPm.run(
      'crypto',
      'USDT (Tether)',
      'TRC20',
      'TXyzExampleWalletAddressConfigureInAdmin999',
      'Account Manager Treasury',
      'Envoyez uniquement en USDT sur le réseau TRC20 puis renseignez le Hash TXID ou importez une capture.',
      3
    );
  }

  // Seed default Mobile Money receiver settings if absent (legacy fallback)
  const upsertSetting = db.prepare('INSERT OR IGNORE INTO platform_settings (key, value) VALUES (?, ?)');
  upsertSetting.run('mobile_money_network', 'Mobile Money (Orange Money / Airtel Money)');
  upsertSetting.run('mobile_money_number', 'À configurer par le Super Admin');
  upsertSetting.run('mobile_money_name', 'Account Manager SaaS');
  upsertSetting.run(
    'payment_instructions',
    'Effectuez le transfert correspondant au profil choisi, puis renseignez votre référence de transaction ou importez la capture d’écran.'
  );

  // One-time tracked migrations
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_migrations (
      key TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  const hasDefaultBothMig = db
    .prepare("SELECT 1 FROM app_migrations WHERE key = 'tg_default_content_both_v1' LIMIT 1")
    .get();
  if (!hasDefaultBothMig) {
    db.transaction(() => {
      db.prepare("UPDATE telegram_channels SET signal_content_mode = 'both' WHERE signal_content_mode = 'text'").run();
      db.prepare("INSERT OR IGNORE INTO app_migrations (key) VALUES ('tg_default_content_both_v1')").run();
    })();
  }

  // Migrate existing accounts to explicit daily_drawdown_mode:
  // accounts with an active manual % rule become 'manual', others default to 'inherit_global'.
  const hasDdModeMig = db
    .prepare("SELECT 1 FROM app_migrations WHERE key = 'dd_mode_inherit_global_v1' LIMIT 1")
    .get();
  if (!hasDdModeMig) {
    db.transaction(() => {
      db.prepare(
        "UPDATE mt5_accounts SET daily_drawdown_mode = 'manual' WHERE daily_drawdown_enabled = 1 AND daily_drawdown_percent > 0"
      ).run();
      db.prepare(
        "UPDATE mt5_accounts SET daily_drawdown_mode = 'inherit_global' WHERE daily_drawdown_enabled = 0 OR daily_drawdown_percent <= 0"
      ).run();
      db.prepare("INSERT OR IGNORE INTO app_migrations (key) VALUES ('dd_mode_inherit_global_v1')").run();
    })();
  }

  // Bidirectional SQLite <-> MySQL sync tombstones and metadata columns
  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_tombstones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_name TEXT NOT NULL,
      sync_uid TEXT NOT NULL,
      deleted_at TEXT NOT NULL,
      UNIQUE(table_name, sync_uid)
    );
  `);

  const syncedMetaTables = [
    'users',
    'subscription_profiles',
    'platform_settings',
    'payment_methods',
    'subscriptions',
    'mt5_accounts',
    'signals',
    'trade_executions',
    'bridge_commands',
    'terminal_errors',
    'execution_logs',
    'equity_snapshots',
    'telegram_settings',
    'telegram_channels',
    'telegram_messages',
    'telegram_signal_formats',
    'telegram_visual_examples',
    'account_journal_notes',
    'user_protection_settings',
    'agent_skill_logs',
  ];

  const nowUtc = new Date().toISOString();
  const getSyncPkColumn = (tbl: string): 'key' | 'owner_user_id' | 'id' => {
    if (tbl === 'platform_settings') return 'key';
    if (tbl === 'telegram_settings' || tbl === 'user_protection_settings') return 'owner_user_id';
    return 'id';
  };

  for (const tbl of syncedMetaTables) {
    const tCols = (db.prepare(`PRAGMA table_info(${tbl})`).all() as Array<{ name: string }>).map(
      (c) => c.name
    );
    if (!tCols.includes('sync_uid')) {
      db.exec(`ALTER TABLE ${tbl} ADD COLUMN sync_uid TEXT NOT NULL DEFAULT ''`);
    }
    if (!tCols.includes('updated_at')) {
      db.exec(`ALTER TABLE ${tbl} ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''`);
    }
    const pkCol = getSyncPkColumn(tbl);
    const missingPkRows = db
      .prepare(`SELECT ${pkCol} AS pk FROM ${tbl} WHERE sync_uid IS NULL OR sync_uid = ''`)
      .all() as Array<{ pk: number | string }>;
    if (missingPkRows.length > 0) {
      const updUid = db.prepare(`UPDATE ${tbl} SET sync_uid = ? WHERE ${pkCol} = ?`);
      for (const r of missingPkRows) {
        const uid =
          tbl === 'platform_settings'
            ? `setting:${String(r.pk)}`
            : tbl === 'telegram_settings' || tbl === 'user_protection_settings'
            ? `${tbl}:${String(r.pk)}`
            : crypto.randomUUID();
        updUid.run(uid, r.pk);
      }
    }
    db.prepare(`UPDATE ${tbl} SET updated_at = ? WHERE updated_at IS NULL OR updated_at = ''`).run(
      nowUtc
    );
  }
})();

export function ensureSyncUid(tableName: string, rowId: number): string {
  const allowed = new Set([
    'users',
    'subscription_profiles',
    'payment_methods',
    'subscriptions',
    'mt5_accounts',
    'signals',
    'trade_executions',
    'bridge_commands',
    'terminal_errors',
    'execution_logs',
    'equity_snapshots',
    'telegram_settings',
    'telegram_channels',
    'telegram_messages',
    'telegram_signal_formats',
    'telegram_visual_examples',
    'account_journal_notes',
    'user_protection_settings',
    'agent_skill_logs',
  ]);
  if (!allowed.has(tableName)) return '';
  const pkCol =
    tableName === 'telegram_settings' || tableName === 'user_protection_settings'
      ? 'owner_user_id'
      : 'id';
  const row = db
    .prepare(`SELECT sync_uid FROM ${tableName} WHERE ${pkCol} = ? LIMIT 1`)
    .get(rowId) as { sync_uid?: string } | undefined;
  if (row?.sync_uid) return row.sync_uid;
  const uid =
    tableName === 'telegram_settings' || tableName === 'user_protection_settings'
      ? `${tableName}:${rowId}`
      : crypto.randomUUID();
  db.prepare(`UPDATE ${tableName} SET sync_uid = ?, updated_at = ? WHERE ${pkCol} = ?`).run(
    uid,
    new Date().toISOString(),
    rowId
  );
  return uid;
}

export function recordSyncTombstone(tableName: string, syncUid: string): void {
  if (!tableName || !syncUid) return;
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO sync_tombstones (table_name, sync_uid, deleted_at)
     VALUES (?, ?, ?)
     ON CONFLICT(table_name, sync_uid) DO UPDATE SET deleted_at = excluded.deleted_at`
  ).run(tableName, syncUid, nowIso);
}

export function touchTableUpdatedAt(tableName: string, idValue: number | string, pkCol = 'id'): void {
  const allowedTables = new Set([
    'users',
    'subscription_profiles',
    'platform_settings',
    'payment_methods',
    'subscriptions',
    'mt5_accounts',
    'signals',
    'trade_executions',
    'bridge_commands',
    'terminal_errors',
    'execution_logs',
    'equity_snapshots',
    'telegram_settings',
    'telegram_channels',
    'telegram_messages',
    'telegram_signal_formats',
    'telegram_visual_examples',
    'account_journal_notes',
    'user_protection_settings',
    'agent_skill_logs',
  ]);
  const allowedPk = new Set(['id', 'key', 'owner_user_id', 'user_id']);
  if (!allowedTables.has(tableName) || !allowedPk.has(pkCol)) return;
  db.prepare(`UPDATE ${tableName} SET updated_at = ? WHERE ${pkCol} = ?`).run(
    new Date().toISOString(),
    idValue
  );
}

export interface DbUser {
  id: number;
  matricule: string | null;
  name: string;
  email: string;
  phone: string;
  password_hash: string;
  role: UserRole;
  active: number;
  created_at: string;
}

export interface SafeUser {
  id: number;
  matricule: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  active: boolean;
  created_at: string;
}

export interface SafeMt5Account {
  id: number;
  owner_user_id: number | null;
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
  last_heartbeat_at: string;
  created_at: string;
  has_password: boolean;
  daily_profit_limit_enabled: boolean;
  daily_profit_limit_mode: DailyProfitLimitMode;
  daily_profit_limit_value: number;
  daily_profit_limit_action: DailyProfitLimitAction;
  daily_tracking_date: string;
  daily_reference_balance: number;
  daily_limit_locked_date: string;
  daily_lock_bypass_date: string;
  daily_pnl_today: number;
  daily_profit_target_amount: number | null;
  daily_limit_locked: boolean;
  daily_drawdown_mode: DailyDrawdownMode;
  daily_drawdown_enabled: boolean;
  daily_drawdown_percent: number;
  daily_drawdown_action: DailyProfitLimitAction;
  daily_drawdown_locked_date: string;
  daily_drawdown_bypass_date: string;
  daily_drawdown_limit_amount: number | null;
  daily_drawdown_current_pct: number;
  daily_drawdown_locked: boolean;
  daily_drawdown_source: 'account' | 'global_inherited' | 'global_fallback' | 'none';
  effective_daily_drawdown_percent: number;
  effective_daily_drawdown_action: DailyProfitLimitAction;
  master_be_enabled: boolean;
  master_be_trigger_mode: MasterBeTriggerMode;
  master_be_trigger_value: number;
  master_be_offset_pips: number;
  master_trailing_enabled: boolean;
  master_trailing_mode: MasterTrailingMode;
  master_trailing_activation_mode: MasterBeTriggerMode;
  master_trailing_activation_value: number;
  master_trailing_value: number;
  global_fallback_enabled: boolean;
}

export function serializeUser(row: DbUser): SafeUser {
  return {
    id: row.id,
    matricule: row.matricule || `AM-26-${String(row.id).padStart(4, '0')}`,
    name: row.name,
    email: row.email,
    phone: row.phone || '',
    role: row.role,
    active: Boolean(row.active),
    created_at: row.created_at,
  };
}

export function serializeProfile(row: Record<string, unknown>): SubscriptionProfile {
  return {
    id: Number(row.id),
    name: String(row.name),
    description: String(row.description || ''),
    max_master_accounts: Number(row.max_master_accounts),
    max_client_accounts: Number(row.max_client_accounts),
    duration_days: Number(row.duration_days),
    price: Number(row.price),
    currency: String(row.currency || 'USD'),
    active: Boolean(row.active),
    sort_order: Number(row.sort_order ?? 0),
    created_at: String(row.created_at),
  };
}

export function serializePaymentMethod(row: Record<string, unknown>): PaymentMethod {
  return {
    id: Number(row.id),
    type: (row.type === 'crypto' ? 'crypto' : 'mobile_money') as PaymentMethodType,
    provider_name: String(row.provider_name),
    network_or_chain: String(row.network_or_chain || ''),
    account_number: String(row.account_number),
    account_holder: String(row.account_holder || ''),
    instructions: String(row.instructions || ''),
    active: Boolean(row.active),
    sort_order: Number(row.sort_order ?? 0),
    created_at: String(row.created_at),
  };
}

export function serializeTelegramSettings(row: Record<string, unknown>): TelegramSettings {
  const rawMode = String(row.global_execution_mode || 'manual');
  const rawTp = String(row.default_tp_mode || 'split_lot');
  const botTokenEnc = String(row.bot_token_enc || '').trim();
  const hasBotToken = botTokenEnc.length > 0;
  const botTokenNeedsRekey = hasBotToken && decryptCredential(botTokenEnc) === null;
  const personalSessionEnc = String(row.personal_session_enc || '').trim();
  const hasPersonalSession = personalSessionEnc.length > 0;
  const personalNeedsRekey = hasPersonalSession && decryptCredential(personalSessionEnc) === null;
  const rawPhone = String(row.personal_phone || '').trim();
  const phonePrefix = rawPhone
    ? rawPhone.length > 6
      ? `${rawPhone.slice(0, 4)}••••${rawPhone.slice(-2)}`
      : rawPhone
    : '';
  const rawPriority = String(row.parsing_priority || '').trim();
  const parsingPriority: TelegramParsingPriority =
    rawPriority === 'byok_then_regex' ||
    rawPriority === 'regex_only' ||
    rawPriority === 'byok_only' ||
    rawPriority === 'regex_smart_then_byok'
      ? rawPriority
      : 'regex_smart_then_byok';

  const rawByokProv = String(row.byok_provider || 'gemini').trim();
  const byokProvider: TelegramByokProvider =
    rawByokProv === 'openai' ||
    rawByokProv === 'groq' ||
    rawByokProv === 'openrouter' ||
    rawByokProv === 'openai_compatible'
      ? rawByokProv
      : 'gemini';

  const byokKeyEnc = String(row.byok_api_key_enc || '').trim();
  const hasByokKey = byokKeyEnc.length > 0;
  const byokKeyNeedsRekey = hasByokKey && decryptCredential(byokKeyEnc) === null;

  const rawRr = Number(row.auto_tp_rr_ratio ?? 2.0);
  const autoTpRrRatio = Number.isFinite(rawRr) ? Math.min(10, Math.max(0.5, Number(rawRr.toFixed(2)))) : 2.0;
  const rawMaxTp = Number(row.max_tp_count ?? 0);
  const maxTpCount = Number.isFinite(rawMaxTp) && rawMaxTp > 0 ? Math.min(20, Math.floor(rawMaxTp)) : 0;
  return {
    owner_user_id: Number(row.owner_user_id),
    telegram_enabled: Boolean(row.telegram_enabled),
    has_bot_token: hasBotToken,
    bot_token_prefix: String(row.bot_token_prefix || ''),
    bot_username: String(row.bot_username || ''),
    bot_token_needs_rekey: botTokenNeedsRekey,
    personal_connected: Boolean(row.personal_connected) && hasPersonalSession && !personalNeedsRekey,
    personal_api_id:
      row.personal_api_id !== null && row.personal_api_id !== undefined ? Number(row.personal_api_id) : null,
    personal_phone_prefix: phonePrefix,
    personal_username: String(row.personal_username || ''),
    personal_needs_rekey: personalNeedsRekey,
    webhook_secret: String(row.webhook_secret || ''),
    gemini_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    parsing_priority: parsingPriority,
    byok_provider: byokProvider,
    has_byok_key: hasByokKey,
    byok_key_prefix: String(row.byok_key_prefix || ''),
    byok_key_needs_rekey: byokKeyNeedsRekey,
    byok_model: String(row.byok_model || ''),
    byok_base_url: String(row.byok_base_url || ''),
    global_execution_mode: (rawMode === 'auto' ? 'auto' : 'manual') as TelegramExecutionMode,
    default_lot: Math.max(0.01, Number(row.default_lot || 0.1)),
    default_tp_mode: (
      rawTp === 'full_lot' || rawTp === 'partial_close' ? rawTp : 'split_lot'
    ) as TpMode,
    auto_tp_rr_ratio: autoTpRrRatio,
    max_tp_count: maxTpCount,
    auto_close_pending_on_last_tp:
      row.auto_close_pending_on_last_tp === undefined || row.auto_close_pending_on_last_tp === null
        ? true
        : Boolean(Number(row.auto_close_pending_on_last_tp)),
    polling_interval_sec: Math.min(300, Math.max(5, Number(row.polling_interval_sec || 15))),
    updated_at: String(row.updated_at || new Date().toISOString()),
  };
}

export function getOrCreateTelegramSettingsRow(ownerUserId: number): Record<string, unknown> {
  let row = db
    .prepare('SELECT * FROM telegram_settings WHERE owner_user_id = ?')
    .get(ownerUserId) as Record<string, unknown> | undefined;
  if (!row) {
    const secret = `tgwh_${crypto.randomBytes(18).toString('hex')}`;
    db.prepare(
      `INSERT OR IGNORE INTO telegram_settings (owner_user_id, webhook_secret)
       VALUES (?, ?)`
    ).run(ownerUserId, secret);
    row = db
      .prepare('SELECT * FROM telegram_settings WHERE owner_user_id = ?')
      .get(ownerUserId) as Record<string, unknown>;
  } else if (!row.webhook_secret) {
    const secret = `tgwh_${crypto.randomBytes(18).toString('hex')}`;
    db.prepare('UPDATE telegram_settings SET webhook_secret = ? WHERE owner_user_id = ?').run(
      secret,
      ownerUserId
    );
    row.webhook_secret = secret;
  }
  return row;
}

export function getTelegramSettings(ownerUserId: number): TelegramSettings {
  return serializeTelegramSettings(getOrCreateTelegramSettingsRow(ownerUserId));
}

export function getOrCreateGlobalProtectionSettingsRow(ownerUserId: number): Record<string, unknown> {
  let row = db
    .prepare('SELECT * FROM user_protection_settings WHERE owner_user_id = ?')
    .get(ownerUserId) as Record<string, unknown> | undefined;
  if (!row) {
    db.prepare(
      `INSERT OR IGNORE INTO user_protection_settings (owner_user_id) VALUES (?)`
    ).run(ownerUserId);
    row = db
      .prepare('SELECT * FROM user_protection_settings WHERE owner_user_id = ?')
      .get(ownerUserId) as Record<string, unknown>;
  }
  return row;
}

export function serializeGlobalProtectionSettings(
  row: Record<string, unknown>
): GlobalProtectionSettings {
  const trailingMode: MasterTrailingMode =
    String(row.global_trailing_mode || 'percent') === 'pips' ? 'pips' : 'percent';
  const rawTrailVal = Number(row.global_trailing_value ?? 50);
  const clampedTrailVal =
    trailingMode === 'percent'
      ? Math.min(95, Math.max(1, Number.isFinite(rawTrailVal) ? rawTrailVal : 50))
      : Math.min(100_000, Math.max(0.5, Number.isFinite(rawTrailVal) ? rawTrailVal : 15));

  const rawExpUnit = String(row.pending_expiry_unit || 'hours');
  const pendingExpiryUnit: 'minutes' | 'hours' | 'days' =
    rawExpUnit === 'minutes' || rawExpUnit === 'days' ? rawExpUnit : 'hours';
  const maxExpVal =
    pendingExpiryUnit === 'days' ? 365 : pendingExpiryUnit === 'hours' ? 8760 : 525600;
  const rawExpVal = Number(row.pending_expiry_value ?? 24);
  const pendingExpiryValue =
    Number.isFinite(rawExpVal) && rawExpVal >= 1
      ? Math.min(maxExpVal, Math.round(rawExpVal))
      : 24;

  return {
    owner_user_id: Number(row.owner_user_id),
    global_be_enabled: Boolean(row.global_be_enabled),
    global_be_trigger_mode:
      String(row.global_be_trigger_mode || 'pips') === 'percent' ? 'percent' : 'pips',
    global_be_trigger_value: Math.max(0.1, Number(row.global_be_trigger_value ?? 20)),
    global_be_offset_pips: Math.max(0, Number(row.global_be_offset_pips ?? 2)),
    global_trailing_enabled: Boolean(row.global_trailing_enabled),
    global_trailing_mode: trailingMode,
    global_trailing_activation_mode:
      String(row.global_trailing_activation_mode || 'pips') === 'percent' ? 'percent' : 'pips',
    global_trailing_activation_value: Math.max(
      0.1,
      Number(row.global_trailing_activation_value ?? 30)
    ),
    global_trailing_value: clampedTrailVal,
    pending_expiry_enabled: Boolean(row.pending_expiry_enabled),
    pending_expiry_value: pendingExpiryValue,
    pending_expiry_unit: pendingExpiryUnit,
    global_daily_drawdown_enabled: Boolean(row.global_daily_drawdown_enabled),
    global_daily_drawdown_percent: Math.max(
      0,
      Math.min(100, Number.isFinite(Number(row.global_daily_drawdown_percent)) ? Number(row.global_daily_drawdown_percent) : 0)
    ),
    global_daily_drawdown_action:
      String(row.global_daily_drawdown_action || 'close_and_block') === 'block_only'
        ? 'block_only'
        : 'close_and_block',
    updated_at: String(row.updated_at || new Date().toISOString()),
  };
}

export function getGlobalProtectionSettings(ownerUserId: number): GlobalProtectionSettings {
  return serializeGlobalProtectionSettings(getOrCreateGlobalProtectionSettingsRow(ownerUserId));
}

export function saveGlobalProtectionSettings(
  ownerUserId: number,
  input: Partial<GlobalProtectionSettings>
): GlobalProtectionSettings {
  const existing = getGlobalProtectionSettings(ownerUserId);
  const beEnabled =
    input.global_be_enabled !== undefined
      ? Boolean(input.global_be_enabled)
      : existing.global_be_enabled;
  const beTriggerMode: MasterBeTriggerMode =
    input.global_be_trigger_mode === 'percent' || input.global_be_trigger_mode === 'pips'
      ? input.global_be_trigger_mode
      : existing.global_be_trigger_mode;
  const beTriggerValue =
    input.global_be_trigger_value !== undefined && Number.isFinite(Number(input.global_be_trigger_value))
      ? Math.max(0.1, Math.min(100_000, Number(input.global_be_trigger_value)))
      : existing.global_be_trigger_value;
  const beOffsetPips =
    input.global_be_offset_pips !== undefined && Number.isFinite(Number(input.global_be_offset_pips))
      ? Math.max(0, Math.min(10_000, Number(input.global_be_offset_pips)))
      : existing.global_be_offset_pips;

  const trailingEnabled =
    input.global_trailing_enabled !== undefined
      ? Boolean(input.global_trailing_enabled)
      : existing.global_trailing_enabled;
  const trailingMode: MasterTrailingMode =
    input.global_trailing_mode === 'pips' || input.global_trailing_mode === 'percent'
      ? input.global_trailing_mode
      : existing.global_trailing_mode;
  const trailingActMode: MasterBeTriggerMode =
    input.global_trailing_activation_mode === 'percent' ||
    input.global_trailing_activation_mode === 'pips'
      ? input.global_trailing_activation_mode
      : existing.global_trailing_activation_mode;
  const trailingActValue =
    input.global_trailing_activation_value !== undefined &&
    Number.isFinite(Number(input.global_trailing_activation_value))
      ? Math.max(0.1, Math.min(100_000, Number(input.global_trailing_activation_value)))
      : existing.global_trailing_activation_value;
  const rawTrailVal =
    input.global_trailing_value !== undefined && Number.isFinite(Number(input.global_trailing_value))
      ? Number(input.global_trailing_value)
      : existing.global_trailing_value;
  const trailingValue =
    trailingMode === 'percent'
      ? Math.min(95, Math.max(1, rawTrailVal))
      : Math.min(100_000, Math.max(0.5, rawTrailVal));

  const pendingExpiryEnabled =
    input.pending_expiry_enabled !== undefined
      ? Boolean(input.pending_expiry_enabled)
      : Boolean(existing.pending_expiry_enabled);
  const pendingExpiryUnit: 'minutes' | 'hours' | 'days' =
    input.pending_expiry_unit === 'minutes' ||
    input.pending_expiry_unit === 'hours' ||
    input.pending_expiry_unit === 'days'
      ? input.pending_expiry_unit
      : existing.pending_expiry_unit === 'minutes' || existing.pending_expiry_unit === 'days'
        ? existing.pending_expiry_unit
        : 'hours';
  const rawExpVal =
    input.pending_expiry_value !== undefined && Number.isFinite(Number(input.pending_expiry_value))
      ? Number(input.pending_expiry_value)
      : Number(existing.pending_expiry_value ?? 24);
  const pendingExpiryValue = Math.max(1, Math.min(pendingExpiryUnit === 'days' ? 365 : pendingExpiryUnit === 'hours' ? 8760 : 525600, Math.round(rawExpVal)));

  const globalDrawdownEnabled =
    input.global_daily_drawdown_enabled !== undefined
      ? Boolean(input.global_daily_drawdown_enabled)
      : Boolean(existing.global_daily_drawdown_enabled);
  const rawGlobalDdPct =
    input.global_daily_drawdown_percent !== undefined &&
    Number.isFinite(Number(input.global_daily_drawdown_percent))
      ? Number(input.global_daily_drawdown_percent)
      : Number(existing.global_daily_drawdown_percent ?? 0);
  const globalDrawdownPercent = Math.max(0, Math.min(100, Number(rawGlobalDdPct.toFixed(2))));
  const globalDrawdownAction: DailyProfitLimitAction =
    input.global_daily_drawdown_action === 'block_only' ||
    input.global_daily_drawdown_action === 'close_and_block'
      ? input.global_daily_drawdown_action
      : existing.global_daily_drawdown_action === 'block_only'
        ? 'block_only'
        : 'close_and_block';

  db.prepare(
    `UPDATE user_protection_settings
     SET global_be_enabled = ?,
         global_be_trigger_mode = ?,
         global_be_trigger_value = ?,
         global_be_offset_pips = ?,
         global_trailing_enabled = ?,
         global_trailing_mode = ?,
         global_trailing_activation_mode = ?,
         global_trailing_activation_value = ?,
         global_trailing_value = ?,
         pending_expiry_enabled = ?,
         pending_expiry_value = ?,
         pending_expiry_unit = ?,
         global_daily_drawdown_enabled = ?,
         global_daily_drawdown_percent = ?,
         global_daily_drawdown_action = ?,
         updated_at = datetime('now')
     WHERE owner_user_id = ?`
  ).run(
    beEnabled ? 1 : 0,
    beTriggerMode,
    beTriggerValue,
    beOffsetPips,
    trailingEnabled ? 1 : 0,
    trailingMode,
    trailingActMode,
    trailingActValue,
    trailingValue,
    pendingExpiryEnabled ? 1 : 0,
    pendingExpiryValue,
    pendingExpiryUnit,
    globalDrawdownEnabled ? 1 : 0,
    globalDrawdownPercent,
    globalDrawdownAction,
    ownerUserId
  );

  return getGlobalProtectionSettings(ownerUserId);
}

export function parseTpTargetsJson(
  rawJson: unknown,
  fallbackTps: Array<unknown> = []
): number[] {
  let parsed: number[] = [];
  if (typeof rawJson === 'string' && rawJson.trim()) {
    try {
      const arr = JSON.parse(rawJson);
      if (Array.isArray(arr)) {
        parsed = arr
          .map((v) => Number(v))
          .filter((v) => Number.isFinite(v) && v > 0);
      }
    } catch {
      parsed = [];
    }
  }
  if (parsed.length > 0) return parsed;
  return fallbackTps
    .map((v) => (v !== null && v !== undefined && v !== '' ? Number(v) : NaN))
    .filter((v) => Number.isFinite(v) && v > 0);
}

function normalizeTelegramParseSource(raw: unknown): TelegramParseSource {
  const rawSource = String(raw || 'none');
  if (
    rawSource === 'gemini' ||
    rawSource === 'gemini_vision' ||
    rawSource === 'byok' ||
    rawSource === 'byok_vision' ||
    rawSource === 'local_parser' ||
    rawSource === 'learned_format'
  ) {
    return rawSource;
  }
  if (rawSource === 'ollama') return 'local_parser';
  if (rawSource === 'ollama_vision') return 'byok_vision';
  return 'none';
}

function normalizeTelegramMediaKind(raw: unknown): TelegramMediaKind {
  const rawMedia = String(raw || 'text');
  return rawMedia === 'image' || rawMedia === 'image+text' ? rawMedia : 'text';
}

interface ChannelJournalBuildResult {
  statsMap: Map<number, TelegramChannelStats>;
  closedEntries: TelegramChannelJournalEntry[];
  activeEntries: TelegramChannelJournalEntry[];
  unclosedSignalsCount: number;
}

function collectTelegramChannelCanonicalData(
  ownerUserId: number,
  targetChannelId?: number
): ChannelJournalBuildResult {
  const statsMap = new Map<number, TelegramChannelStats>();
  const ensure = (chId: number): TelegramChannelStats => {
    let s = statsMap.get(chId);
    if (!s) {
      s = {
        closed_trades: 0,
        winning_trades: 0,
        losing_trades: 0,
        winrate: 0,
        total_profit: 0,
        signals_count: 0,
      };
      statsMap.set(chId, s);
    }
    return s;
  };

  type MsgRow = {
    id: number;
    channel_id: number;
    external_message_id: number;
    raw_text: string;
    media_kind: string;
    image_rel_path: string;
    message_date: string;
    created_at: string;
    parse_source: string;
    learned_format_id: number | null;
    created_signal_ids: string;
  };

  const messages = (
    targetChannelId !== undefined
      ? db
          .prepare(
            `SELECT id, channel_id, external_message_id, raw_text, media_kind, image_rel_path,
                    message_date, created_at, parse_source, learned_format_id, created_signal_ids
             FROM telegram_messages
             WHERE owner_user_id = ? AND channel_id = ?`
          )
          .all(ownerUserId, targetChannelId)
      : db
          .prepare(
            `SELECT id, channel_id, external_message_id, raw_text, media_kind, image_rel_path,
                    message_date, created_at, parse_source, learned_format_id, created_signal_ids
             FROM telegram_messages
             WHERE owner_user_id = ? AND channel_id IS NOT NULL`
          )
          .all(ownerUserId)
  ) as MsgRow[];

  const msgById = new Map<number, MsgRow>();
  const signalToChannel = new Map<number, number>();
  const signalToMessageId = new Map<number, number>();

  for (const m of messages) {
    const chId = Number(m.channel_id);
    if (!Number.isFinite(chId)) continue;
    const msgId = Number(m.id);
    msgById.set(msgId, m);
    try {
      const ids = JSON.parse(String(m.created_signal_ids || '[]'));
      if (Array.isArray(ids)) {
        for (const sid of ids) {
          const n = Number(sid);
          if (Number.isFinite(n) && n > 0) {
            signalToChannel.set(n, chId);
            if (!signalToMessageId.has(n)) {
              signalToMessageId.set(n, msgId);
            }
          }
        }
      }
    } catch {
      // ignore malformed JSON
    }
  }

  type SigRow = {
    id: number;
    telegram_message_id: number | null;
    symbol: string;
    order_type: string;
    lot: number;
    entry_price: number;
    sl: number | null;
    tp1: number | null;
    tp2: number | null;
    tp3: number | null;
    status: string;
    created_at: string;
  };

  const sigRows = db
    .prepare(
      `SELECT id, telegram_message_id, symbol, order_type, lot, entry_price, sl, tp1, tp2, tp3, status, created_at
       FROM signals
       WHERE owner_user_id = ?`
    )
    .all(ownerUserId) as SigRow[];

  const signalById = new Map<number, SigRow>();
  for (const s of sigRows) {
    const sid = Number(s.id);
    if (s.telegram_message_id !== null && s.telegram_message_id !== undefined) {
      const msg = msgById.get(Number(s.telegram_message_id));
      if (msg) {
        signalToChannel.set(sid, Number(msg.channel_id));
        signalToMessageId.set(sid, Number(msg.id));
      }
    }
    if (signalToChannel.has(sid)) {
      signalById.set(sid, s);
    }
  }

  for (const chId of signalToChannel.values()) {
    ensure(chId).signals_count += 1;
  }

  const closedEntries: TelegramChannelJournalEntry[] = [];
  const activeEntries: TelegramChannelJournalEntry[] = [];
  let unclosedSignalsCount = 0;

  if (signalToChannel.size === 0) {
    return { statsMap, closedEntries, activeEntries, unclosedSignalsCount };
  }

  type TradeLegRow = {
    id: number;
    signal_id: number;
    ticket: string;
    symbol: string;
    order_type: string;
    lot: number;
    entry_price: number;
    sl: number | null;
    tp1: number | null;
    tp2: number | null;
    tp3: number | null;
    tp_label: string;
    profit: number;
    commission: number;
    swap: number;
    status: 'OPEN' | 'PENDING' | 'CLOSED';
    opened_at: string;
    closed_at: string | null;
    account_role: 'master' | 'client';
    account_label: string;
    account_currency: string;
  };

  const tradeRows = db
    .prepare(
      `SELECT t.id, t.signal_id, t.ticket, t.symbol, t.order_type, t.lot, t.entry_price,
              t.sl, t.tp1, t.tp2, t.tp3, t.tp_label, t.profit, t.commission, t.swap,
              t.status, t.opened_at, t.closed_at,
              a.role as account_role, a.label as account_label, a.currency as account_currency
       FROM trade_executions t
       JOIN mt5_accounts a ON a.id = t.account_id
       WHERE a.owner_user_id = ? AND t.status IN ('CLOSED', 'OPEN', 'PENDING')
       ORDER BY t.id ASC`
    )
    .all(ownerUserId) as TradeLegRow[];

  const closedBySignal = new Map<number, { master: TradeLegRow[]; client: TradeLegRow[] }>();
  const activeBySignal = new Map<number, { master: TradeLegRow[]; client: TradeLegRow[] }>();

  for (const row of tradeRows) {
    const sid = Number(row.signal_id);
    if (!signalToChannel.has(sid)) continue;
    const map = row.status === 'CLOSED' ? closedBySignal : activeBySignal;
    let bucket = map.get(sid);
    if (!bucket) {
      bucket = { master: [], client: [] };
      map.set(sid, bucket);
    }
    if (row.account_role === 'master') {
      bucket.master.push(row);
    } else {
      bucket.client.push(row);
    }
  }

  for (const [sid, chId] of signalToChannel.entries()) {
    const st = ensure(chId);
    const closedBucket = closedBySignal.get(sid);
    const relevantClosed = closedBucket
      ? closedBucket.master.length > 0
        ? closedBucket.master
        : closedBucket.client.slice(0, 1)
      : [];

    for (const leg of relevantClosed) {
      const netRaw = Number(leg.profit || 0) + Number(leg.commission || 0) + Number(leg.swap || 0);
      st.closed_trades += 1;
      if (netRaw > 0) {
        st.winning_trades += 1;
      } else {
        st.losing_trades += 1;
      }
      st.total_profit = Number((st.total_profit + netRaw).toFixed(2));

      if (targetChannelId === undefined || chId === targetChannelId) {
        const msgId = signalToMessageId.get(sid);
        const msg = msgId ? msgById.get(msgId) : undefined;
        const sig = signalById.get(sid);
        if (msg) {
          closedEntries.push({
            entry_key: `closed-${sid}-${leg.id}`,
            message_id: Number(msg.id),
            external_message_id: Number(msg.external_message_id || 0),
            message_date: String(msg.message_date || msg.created_at),
            raw_text: String(msg.raw_text || ''),
            media_kind: normalizeTelegramMediaKind(msg.media_kind),
            has_image: Boolean(String(msg.image_rel_path || '').trim()),
            parse_source: normalizeTelegramParseSource(msg.parse_source),
            learned_format_id:
              msg.learned_format_id !== null && msg.learned_format_id !== undefined
                ? Number(msg.learned_format_id)
                : null,
            signal_id: sid,
            symbol: String(leg.symbol || sig?.symbol || ''),
            order_type: String(leg.order_type || sig?.order_type || 'BUY') as OrderType,
            lot: Number(leg.lot ?? sig?.lot ?? 0),
            entry_price: Number(leg.entry_price ?? sig?.entry_price ?? 0),
            sl: leg.sl !== null && leg.sl !== undefined ? Number(leg.sl) : sig?.sl ?? null,
            tp1: leg.tp1 !== null && leg.tp1 !== undefined ? Number(leg.tp1) : sig?.tp1 ?? null,
            tp2: leg.tp2 !== null && leg.tp2 !== undefined ? Number(leg.tp2) : sig?.tp2 ?? null,
            tp3: leg.tp3 !== null && leg.tp3 !== undefined ? Number(leg.tp3) : sig?.tp3 ?? null,
            trade_id: Number(leg.id),
            ticket: String(leg.ticket || ''),
            account_role: leg.account_role,
            account_label: String(leg.account_label || ''),
            currency: String(leg.account_currency || 'USD'),
            tp_label: String(leg.tp_label || ''),
            status: 'CLOSED',
            net_profit: Number(netRaw.toFixed(2)),
            opened_at: String(leg.opened_at || sig?.created_at || msg.created_at),
            closed_at: leg.closed_at ? String(leg.closed_at) : null,
          });
        }
      }
    }

    if (targetChannelId !== undefined && chId === targetChannelId) {
      const msgId = signalToMessageId.get(sid);
      const msg = msgId ? msgById.get(msgId) : undefined;
      const sig = signalById.get(sid);
      const activeBucket = activeBySignal.get(sid);
      const relevantActive = activeBucket
        ? activeBucket.master.length > 0
          ? activeBucket.master
          : activeBucket.client.slice(0, 1)
        : [];

      if (msg && relevantActive.length > 0) {
        for (const leg of relevantActive) {
          const netRaw = Number(leg.profit || 0) + Number(leg.commission || 0) + Number(leg.swap || 0);
          activeEntries.push({
            entry_key: `active-${sid}-${leg.id}`,
            message_id: Number(msg.id),
            external_message_id: Number(msg.external_message_id || 0),
            message_date: String(msg.message_date || msg.created_at),
            raw_text: String(msg.raw_text || ''),
            media_kind: normalizeTelegramMediaKind(msg.media_kind),
            has_image: Boolean(String(msg.image_rel_path || '').trim()),
            parse_source: normalizeTelegramParseSource(msg.parse_source),
            learned_format_id:
              msg.learned_format_id !== null && msg.learned_format_id !== undefined
                ? Number(msg.learned_format_id)
                : null,
            signal_id: sid,
            symbol: String(leg.symbol || sig?.symbol || ''),
            order_type: String(leg.order_type || sig?.order_type || 'BUY') as OrderType,
            lot: Number(leg.lot ?? sig?.lot ?? 0),
            entry_price: Number(leg.entry_price ?? sig?.entry_price ?? 0),
            sl: leg.sl !== null && leg.sl !== undefined ? Number(leg.sl) : sig?.sl ?? null,
            tp1: leg.tp1 !== null && leg.tp1 !== undefined ? Number(leg.tp1) : sig?.tp1 ?? null,
            tp2: leg.tp2 !== null && leg.tp2 !== undefined ? Number(leg.tp2) : sig?.tp2 ?? null,
            tp3: leg.tp3 !== null && leg.tp3 !== undefined ? Number(leg.tp3) : sig?.tp3 ?? null,
            trade_id: Number(leg.id),
            ticket: String(leg.ticket || ''),
            account_role: leg.account_role,
            account_label: String(leg.account_label || ''),
            currency: String(leg.account_currency || 'USD'),
            tp_label: String(leg.tp_label || ''),
            status: leg.status === 'OPEN' ? 'OPEN' : 'PENDING',
            net_profit: Number(netRaw.toFixed(2)),
            opened_at: String(leg.opened_at || sig?.created_at || msg.created_at),
            closed_at: null,
          });
        }
      } else if (msg && sig && relevantClosed.length === 0) {
        if (sig.status === 'PENDING_VALIDATION' || sig.status === 'ACTIVE' || sig.status === 'UPDATED') {
          activeEntries.push({
            entry_key: `signal-${sid}`,
            message_id: Number(msg.id),
            external_message_id: Number(msg.external_message_id || 0),
            message_date: String(msg.message_date || msg.created_at),
            raw_text: String(msg.raw_text || ''),
            media_kind: normalizeTelegramMediaKind(msg.media_kind),
            has_image: Boolean(String(msg.image_rel_path || '').trim()),
            parse_source: normalizeTelegramParseSource(msg.parse_source),
            learned_format_id:
              msg.learned_format_id !== null && msg.learned_format_id !== undefined
                ? Number(msg.learned_format_id)
                : null,
            signal_id: sid,
            symbol: String(sig.symbol || ''),
            order_type: String(sig.order_type || 'BUY') as OrderType,
            lot: Number(sig.lot ?? 0),
            entry_price: Number(sig.entry_price ?? 0),
            sl: sig.sl !== null && sig.sl !== undefined ? Number(sig.sl) : null,
            tp1: sig.tp1 !== null && sig.tp1 !== undefined ? Number(sig.tp1) : null,
            tp2: sig.tp2 !== null && sig.tp2 !== undefined ? Number(sig.tp2) : null,
            tp3: sig.tp3 !== null && sig.tp3 !== undefined ? Number(sig.tp3) : null,
            trade_id: null,
            ticket: '',
            account_role: 'master',
            account_label: 'Ordre Maître',
            currency: 'USD',
            tp_label: '',
            status: sig.status === 'PENDING_VALIDATION' ? 'PENDING_VALIDATION' : 'PENDING',
            net_profit: 0,
            opened_at: String(sig.created_at || msg.created_at),
            closed_at: null,
          });
        } else {
          unclosedSignalsCount += 1;
        }
      }
    }
  }

  for (const st of statsMap.values()) {
    st.winrate =
      st.closed_trades > 0
        ? Number(((st.winning_trades / st.closed_trades) * 100).toFixed(1))
        : 0;
  }

  const sortNewest = (a: TelegramChannelJournalEntry, b: TelegramChannelJournalEntry) => {
    const tA = parseSqlUtcMs(a.closed_at || a.message_date || a.opened_at) || 0;
    const tB = parseSqlUtcMs(b.closed_at || b.message_date || b.opened_at) || 0;
    if (tB !== tA) return tB - tA;
    if (b.message_id !== a.message_id) return b.message_id - a.message_id;
    return b.signal_id - a.signal_id;
  };

  closedEntries.sort(sortNewest);
  activeEntries.sort(sortNewest);

  return { statsMap, closedEntries, activeEntries, unclosedSignalsCount };
}

export function getTelegramChannelStatsMap(ownerUserId: number): Map<number, TelegramChannelStats> {
  return collectTelegramChannelCanonicalData(ownerUserId).statsMap;
}

export function getTelegramChannelJournal(
  ownerUserId: number,
  channelId: number
): TelegramChannelJournalResponse | null {
  const channelRow = db
    .prepare('SELECT * FROM telegram_channels WHERE id = ? AND owner_user_id = ? LIMIT 1')
    .get(channelId, ownerUserId) as Record<string, unknown> | undefined;
  if (!channelRow) return null;

  const built = collectTelegramChannelCanonicalData(ownerUserId, channelId);
  return {
    channel: serializeTelegramChannel(channelRow, built.statsMap),
    closed_entries: built.closedEntries,
    active_entries: built.activeEntries,
    unclosed_signals_count: built.unclosedSignalsCount,
  };
}

export interface PendingLastTpGroupToClose {
  ownerId: number;
  telegramMessageId: number;
  channelId: number | null;
  channelLabel: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  lastTp: number;
  marketPrice: number;
  signalIds: number[];
  pendingTradeCount: number;
  openTradeCount: number;
}

export function findTelegramPendingLastTpGroupsToClose(
  ownerIdFilter: number | undefined,
  getRealQuote: (symbol: string, ownerUserId: number) => { bid: number; ask: number } | null
): PendingLastTpGroupToClose[] {
  type CandidateSignalRow = {
    id: number;
    owner_user_id: number;
    telegram_message_id: number;
    symbol: string;
    order_type: string;
    entry_price: number;
    tp1: number | null;
    tp2: number | null;
    tp3: number | null;
    tp_targets_json: string;
    channel_id: number | null;
    channel_label: string;
    parsed_json: string;
    channel_policy: string | null;
    global_policy: number | null;
  };

  const baseSql = `
    SELECT s.id, s.owner_user_id, s.telegram_message_id, s.symbol, s.order_type,
           s.entry_price, s.tp1, s.tp2, s.tp3, s.tp_targets_json,
           tm.channel_id, tm.channel_label, tm.parsed_json,
           tc.auto_close_pending_on_last_tp AS channel_policy,
           ts.auto_close_pending_on_last_tp AS global_policy
    FROM signals s
    JOIN telegram_messages tm ON tm.id = s.telegram_message_id
    LEFT JOIN telegram_channels tc ON tc.id = tm.channel_id
    LEFT JOIN telegram_settings ts ON ts.owner_user_id = s.owner_user_id
    WHERE s.telegram_message_id IS NOT NULL
      AND s.status IN ('ACTIVE', 'UPDATED')
      AND s.order_type IN ('BUY_LIMIT', 'SELL_LIMIT', 'BUY_STOP', 'SELL_STOP')
  `;

  const rows = (
    ownerIdFilter !== undefined
      ? db.prepare(`${baseSql} AND s.owner_user_id = ?`).all(ownerIdFilter)
      : db.prepare(baseSql).all()
  ) as CandidateSignalRow[];

  if (rows.length === 0) return [];

  type GroupAccumulator = {
    ownerId: number;
    telegramMessageId: number;
    channelId: number | null;
    channelLabel: string;
    symbol: string;
    direction: 'BUY' | 'SELL';
    channelPolicy: string;
    globalPolicyEnabled: boolean;
    parsedJson: string;
    signalIds: number[];
    entryPrices: number[];
    tps: number[];
  };

  const groups = new Map<string, GroupAccumulator>();

  for (const row of rows) {
    const ownerId = Number(row.owner_user_id);
    const msgId = Number(row.telegram_message_id);
    const sym = String(row.symbol || '').trim().toUpperCase();
    const direction: 'BUY' | 'SELL' = String(row.order_type).startsWith('BUY') ? 'BUY' : 'SELL';
    const key = `${ownerId}:${msgId}:${sym}:${direction}`;

    let group = groups.get(key);
    if (!group) {
      group = {
        ownerId,
        telegramMessageId: msgId,
        channelId: row.channel_id !== null && row.channel_id !== undefined ? Number(row.channel_id) : null,
        channelLabel: String(row.channel_label || 'Telegram'),
        symbol: sym,
        direction,
        channelPolicy: String(row.channel_policy || 'inherit'),
        globalPolicyEnabled:
          row.global_policy === undefined || row.global_policy === null
            ? true
            : Boolean(Number(row.global_policy)),
        parsedJson: String(row.parsed_json || ''),
        signalIds: [],
        entryPrices: [],
        tps: [],
      };
      groups.set(key, group);
    }

    group.signalIds.push(Number(row.id));
    if (Number.isFinite(Number(row.entry_price)) && Number(row.entry_price) > 0) {
      group.entryPrices.push(Number(row.entry_price));
    }
    const sigTps = parseTpTargetsJson(row.tp_targets_json, [row.tp1, row.tp2, row.tp3]);
    group.tps.push(...sigTps);
  }

  const results: PendingLastTpGroupToClose[] = [];

  for (const group of groups.values()) {
    const policyEnabled =
      group.channelPolicy === 'enabled'
        ? true
        : group.channelPolicy === 'disabled'
          ? false
          : group.globalPolicyEnabled;
    if (!policyEnabled) continue;

    const placeholders = group.signalIds.map(() => '?').join(',');
    const activeTrades = db
      .prepare(
        `SELECT id, status, entry_price, tp1, tp2, tp3, tp_targets_json
         FROM trade_executions
         WHERE signal_id IN (${placeholders}) AND status IN ('PENDING', 'OPEN')`
      )
      .all(...group.signalIds) as Array<{
      id: number;
      status: string;
      entry_price: number;
      tp1: number | null;
      tp2: number | null;
      tp3: number | null;
      tp_targets_json: string;
    }>;

    const pendingCount = activeTrades.filter((t) => t.status === 'PENDING').length;
    if (pendingCount === 0) continue;
    const openCount = activeTrades.filter((t) => t.status === 'OPEN').length;

    for (const tr of activeTrades) {
      if (Number.isFinite(Number(tr.entry_price)) && Number(tr.entry_price) > 0) {
        group.entryPrices.push(Number(tr.entry_price));
      }
      group.tps.push(...parseTpTargetsJson(tr.tp_targets_json, [tr.tp1, tr.tp2, tr.tp3]));
    }

    if (group.parsedJson.trim()) {
      try {
        const parsed = JSON.parse(group.parsedJson) as {
          tp1?: unknown;
          tp2?: unknown;
          tp3?: unknown;
          tp_targets?: unknown;
        };
        if (Array.isArray(parsed.tp_targets)) {
          for (const v of parsed.tp_targets) {
            const n = Number(v);
            if (Number.isFinite(n) && n > 0) group.tps.push(n);
          }
        }
        for (const v of [parsed.tp1, parsed.tp2, parsed.tp3]) {
          const n = Number(v);
          if (Number.isFinite(n) && n > 0) group.tps.push(n);
        }
      } catch {
        // Ignore malformed parsed_json
      }
    }

    if (group.entryPrices.length === 0 || group.tps.length === 0) continue;
    const isBuy = group.direction === 'BUY';
    const minEntry = Math.min(...group.entryPrices);
    const maxEntry = Math.max(...group.entryPrices);
    const validTps = group.tps.filter(
      (tp) => Number.isFinite(tp) && tp > 0 && (isBuy ? tp > minEntry : tp < maxEntry)
    );
    if (validTps.length === 0) continue;

    const lastTp = isBuy ? Math.max(...validTps) : Math.min(...validTps);
    const quote = getRealQuote(group.symbol, group.ownerId);
    if (!quote) continue;

    const marketPrice = isBuy ? quote.bid : quote.ask;
    const hitLastTp = isBuy ? marketPrice >= lastTp : marketPrice <= lastTp;
    if (!hitLastTp) continue;

    results.push({
      ownerId: group.ownerId,
      telegramMessageId: group.telegramMessageId,
      channelId: group.channelId,
      channelLabel: group.channelLabel,
      symbol: group.symbol,
      direction: group.direction,
      lastTp,
      marketPrice,
      signalIds: group.signalIds,
      pendingTradeCount: pendingCount,
      openTradeCount: openCount,
    });
  }

  return results;
}

export function serializeTelegramChannel(
  row: Record<string, unknown>,
  statsMap?: Map<number, TelegramChannelStats>
): TelegramChannel {
  let targets: number[] = [];
  try {
    const parsed = JSON.parse(String(row.target_account_ids || '[]'));
    if (Array.isArray(parsed)) targets = parsed.map(Number).filter((n) => Number.isFinite(n));
  } catch {
    targets = [];
  }
  const rawSource = String(row.source_mode || 'auto');
  const rawSignalContent = String(row.signal_content_mode || 'both');
  const rawExec = String(row.execution_mode || 'inherit');
  const rawTp = String(row.tp_mode || 'inherit');
  const id = Number(row.id);
  const stats = statsMap?.get(id) ?? {
    closed_trades: 0,
    winning_trades: 0,
    losing_trades: 0,
    winrate: 0,
    total_profit: 0,
    signals_count: 0,
  };
  return {
    id,
    owner_user_id: Number(row.owner_user_id),
    channel_identifier: String(row.channel_identifier),
    normalized_identifier: String(row.normalized_identifier),
    channel_type: row.channel_type === 'id' ? 'id' : 'username',
    label: String(row.label || row.channel_identifier),
    source_mode: (
      rawSource === 'public_web' || rawSource === 'bot_api' || rawSource === 'personal_account'
        ? rawSource
        : 'auto'
    ) as TelegramSourceMode,
    signal_content_mode: (
      rawSignalContent === 'text' || rawSignalContent === 'image' || rawSignalContent === 'both'
        ? rawSignalContent
        : 'both'
    ) as TelegramSignalContentMode,
    enabled: Boolean(row.enabled),
    execution_mode: (
      rawExec === 'auto' || rawExec === 'manual' ? rawExec : 'inherit'
    ) as TelegramChannelExecutionMode,
    tp_mode: (
      rawTp === 'split_lot' || rawTp === 'full_lot' || rawTp === 'partial_close' ? rawTp : 'inherit'
    ) as TelegramChannelTpMode,
    max_tp_count:
      row.max_tp_count !== null && row.max_tp_count !== undefined && row.max_tp_count !== ''
        ? Math.min(20, Math.max(0, Math.floor(Number(row.max_tp_count) || 0)))
        : null,
    auto_close_pending_on_last_tp: (
      row.auto_close_pending_on_last_tp === 'enabled' || row.auto_close_pending_on_last_tp === 'disabled'
        ? row.auto_close_pending_on_last_tp
        : 'inherit'
    ) as TelegramChannelLastTpPolicy,
    master_lot: row.master_lot !== null && row.master_lot !== undefined ? Number(row.master_lot) : null,
    target_account_ids: targets,
    last_external_message_id: Number(row.last_external_message_id || 0),
    last_synced_at: row.last_synced_at ? String(row.last_synced_at) : null,
    last_error: String(row.last_error || ''),
    created_at: String(row.created_at),
    stats,
  };
}

export function serializeTelegramMessage(row: Record<string, unknown>): TelegramMessageRecord {
  let parsedData: TelegramParsedSignal | null = null;
  if (row.parsed_json && String(row.parsed_json).trim()) {
    try {
      parsedData = JSON.parse(String(row.parsed_json)) as TelegramParsedSignal;
    } catch {
      parsedData = null;
    }
  }
  let createdIds: number[] = [];
  try {
    const arr = JSON.parse(String(row.created_signal_ids || '[]'));
    if (Array.isArray(arr)) createdIds = arr.map(Number).filter((n) => Number.isFinite(n));
  } catch {
    createdIds = [];
  }
  const rawSource = String(row.parse_source || 'none');
  const parseSource: TelegramParseSource =
    rawSource === 'gemini' ||
    rawSource === 'gemini_vision' ||
    rawSource === 'byok' ||
    rawSource === 'byok_vision' ||
    rawSource === 'local_parser' ||
    rawSource === 'learned_format'
      ? rawSource
      : rawSource === 'ollama'
        ? 'local_parser'
        : rawSource === 'ollama_vision'
          ? 'byok_vision'
          : 'none';
  const rawMedia = String(row.media_kind || 'text');
  const mediaKind: TelegramMediaKind =
    rawMedia === 'image' || rawMedia === 'image+text' ? rawMedia : 'text';
  return {
    id: Number(row.id),
    owner_user_id: Number(row.owner_user_id),
    channel_id: row.channel_id !== null && row.channel_id !== undefined ? Number(row.channel_id) : null,
    channel_label: String(row.channel_label || ''),
    channel_identifier: String(row.channel_identifier || ''),
    external_message_id: Number(row.external_message_id || 0),
    raw_text: String(row.raw_text || ''),
    media_kind: mediaKind,
    has_image: Boolean(String(row.image_rel_path || '').trim()),
    message_date: String(row.message_date || row.created_at),
    status: String(row.status || 'PARSING') as TelegramMessageStatus,
    parse_source: parseSource,
    learned_format_id:
      row.learned_format_id !== null && row.learned_format_id !== undefined
        ? Number(row.learned_format_id)
        : null,
    parsed_data: parsedData,
    error_message: String(row.error_message || ''),
    created_signal_ids: createdIds,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at || row.created_at),
  };
}

export function serializeTelegramFormat(row: Record<string, unknown>): TelegramSignalFormat {
  const rawAction = String(row.sample_action || '').toUpperCase();
  const rawSourceType = String(row.source_type || 'auto_agent');
  const sourceType: TelegramFormatSourceType =
    rawSourceType === 'manual_training' ||
    rawSourceType === 'local_parser' ||
    rawSourceType === 'byok'
      ? rawSourceType
      : 'auto_agent';
  let extractionRules: Partial<TelegramSignalFormatRules> | undefined;
  try {
    if (row.extraction_rules_json && String(row.extraction_rules_json).trim()) {
      extractionRules = JSON.parse(String(row.extraction_rules_json)) as Partial<TelegramSignalFormatRules>;
    }
  } catch {
    extractionRules = undefined;
  }
  return {
    id: Number(row.id),
    owner_user_id:
      row.owner_user_id !== null && row.owner_user_id !== undefined ? Number(row.owner_user_id) : null,
    created_by_name: String(row.created_by_name || row.creator_name || 'Trader Maître'),
    signature: String(row.signature || ''),
    template_preview: String(row.template_preview || ''),
    sample_raw: String(row.sample_raw || ''),
    sample_symbol: String(row.sample_symbol || ''),
    sample_action: rawAction === 'BUY' || rawAction === 'SELL' ? rawAction : '',
    has_zone: Boolean(row.has_zone),
    tp_count: Number(row.tp_count || 0),
    enabled: row.enabled === undefined || row.enabled === null ? true : Boolean(Number(row.enabled)),
    source_type: sourceType,
    decision_note: String(row.decision_note || ''),
    extraction_rules: extractionRules,
    use_count: Number(row.use_count || 1),
    last_used_at: row.last_used_at ? String(row.last_used_at) : null,
    created_at: String(row.created_at || new Date().toISOString()),
  };
}

export function serializeTelegramVisualExample(
  row: Record<string, unknown>
): TelegramVisualExample {
  const rawKind = String(row.image_kind || 'chart').trim().toLowerCase();
  const imageKind: TelegramVisualExampleKind =
    rawKind === 'text_card' || rawKind === 'non_signal' ? rawKind : 'chart';

  let expectedSignal: TelegramParsedSignal = {
    is_valid_signal: imageKind !== 'non_signal',
    should_save_signal: imageKind !== 'non_signal',
    rejection_reason: imageKind === 'non_signal' ? 'Image hors-signal' : '',
    symbol: '',
    image_kind: imageKind,
    action: '',
    execution_kind: 'MARKET',
    entry_min: null,
    entry_max: null,
    sl: null,
    tp1: null,
    tp2: null,
    tp3: null,
    tp_targets: [],
    setups: [],
    confidence: 1,
    notes: '',
  };

  try {
    if (row.expected_json && String(row.expected_json).trim()) {
      const parsed = JSON.parse(String(row.expected_json)) as TelegramParsedSignal;
      expectedSignal = {
        ...expectedSignal,
        ...parsed,
        image_kind: imageKind,
      };
    }
  } catch {
    // keep fallback
  }

  return {
    id: Number(row.id),
    owner_user_id:
      row.owner_user_id !== null && row.owner_user_id !== undefined ? Number(row.owner_user_id) : null,
    created_by_name: String(row.created_by_name || row.creator_name || 'Trader Maître'),
    channel_id: row.channel_id !== null && row.channel_id !== undefined ? Number(row.channel_id) : null,
    channel_label: row.channel_label ? String(row.channel_label) : undefined,
    channel_identifier: row.channel_identifier ? String(row.channel_identifier) : undefined,
    source_message_id:
      row.source_message_id !== null && row.source_message_id !== undefined
        ? Number(row.source_message_id)
        : null,
    image_kind: imageKind,
    image_sha256: String(row.image_sha256 || ''),
    has_image: Boolean(String(row.image_rel_path || '').trim()),
    caption_sample: String(row.caption_sample || ''),
    expected_signal: expectedSignal,
    visual_notes: String(row.visual_notes || ''),
    enabled: row.enabled === undefined || row.enabled === null ? true : Boolean(Number(row.enabled)),
    use_count: Number(row.use_count || 0),
    last_used_at: row.last_used_at ? String(row.last_used_at) : null,
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

export function listPaymentMethods(onlyActive = false): PaymentMethod[] {
  const sql = onlyActive
    ? 'SELECT * FROM payment_methods WHERE active = 1 ORDER BY sort_order ASC, id ASC'
    : 'SELECT * FROM payment_methods ORDER BY sort_order ASC, id ASC';
  return (db.prepare(sql).all() as Record<string, unknown>[]).map(serializePaymentMethod);
}

export function serializeSubscription(row: Record<string, unknown>): SubscriptionRecord {
  const proofPath = String(row.payment_proof_path || '').trim();
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    profile_id: row.profile_id !== null && row.profile_id !== undefined ? Number(row.profile_id) : null,
    profile_name: String(row.profile_name || 'Personnalisé'),
    matricule: String(row.matricule),
    max_master_accounts: Number(row.max_master_accounts),
    max_client_accounts: Number(row.max_client_accounts),
    duration_days: Number(row.duration_days),
    amount: Number(row.amount),
    currency: String(row.currency || 'USD'),
    payment_method_id:
      row.payment_method_id !== null && row.payment_method_id !== undefined
        ? Number(row.payment_method_id)
        : null,
    payment_method_type: (row.payment_method_type === 'crypto' ? 'crypto' : 'mobile_money') as PaymentMethodType,
    payment_method: String(row.payment_method || 'Mobile Money'),
    payment_phone: String(row.payment_phone || ''),
    payment_reference: String(row.payment_reference || ''),
    has_payment_proof: Boolean(proofPath),
    payment_status: row.payment_status as PaymentStatus,
    validated_by: row.validated_by !== null && row.validated_by !== undefined ? Number(row.validated_by) : null,
    validated_by_name: row.validated_by_name ? String(row.validated_by_name) : null,
    validated_at: row.validated_at ? String(row.validated_at) : null,
    subscription_status: row.subscription_status as SubscriptionStatus,
    starts_at: row.starts_at ? String(row.starts_at) : null,
    expires_at: row.expires_at ? String(row.expires_at) : null,
    notes: String(row.notes || ''),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function getTodayUtcDateString(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function syncAccountDailyTrackingDate(
  accountId: number,
  currentBalance: number,
  now = new Date()
): { trackingDate: string; referenceBalance: number } {
  const todayUtc = getTodayUtcDateString(now);
  const row = db
    .prepare(
      'SELECT daily_tracking_date, daily_reference_balance, daily_limit_locked_date, daily_lock_bypass_date, balance FROM mt5_accounts WHERE id = ?'
    )
    .get(accountId) as
    | {
        daily_tracking_date: string;
        daily_reference_balance: number;
        daily_limit_locked_date: string;
        daily_lock_bypass_date: string;
        balance: number;
      }
    | undefined;
  if (!row) return { trackingDate: todayUtc, referenceBalance: currentBalance };

  const safeBal = Number.isFinite(currentBalance) && currentBalance > 0 ? currentBalance : Number(row.balance || 0);
  const existingDate = String(row.daily_tracking_date || '');
  const existingRef = Number(row.daily_reference_balance || 0);

  if (existingDate !== todayUtc) {
    db.prepare(
      `UPDATE mt5_accounts
       SET daily_tracking_date = ?,
           daily_reference_balance = ?,
           daily_limit_locked_date = CASE WHEN daily_limit_locked_date = ? THEN daily_limit_locked_date ELSE '' END,
           daily_lock_bypass_date = CASE WHEN daily_lock_bypass_date = ? THEN daily_lock_bypass_date ELSE '' END
       WHERE id = ?`
    ).run(todayUtc, safeBal, todayUtc, todayUtc, accountId);
    return { trackingDate: todayUtc, referenceBalance: safeBal };
  }

  if (existingRef <= 0 && safeBal > 0) {
    db.prepare('UPDATE mt5_accounts SET daily_reference_balance = ? WHERE id = ?').run(safeBal, accountId);
    return { trackingDate: todayUtc, referenceBalance: safeBal };
  }

  return { trackingDate: todayUtc, referenceBalance: existingRef > 0 ? existingRef : safeBal };
}

export function getAccountDailyStats(
  row: Record<string, unknown>,
  todayUtc = getTodayUtcDateString()
): {
  dailyPnlToday: number;
  realizedToday: number;
  floatingOpen: number;
  referenceBalance: number;
  targetAmount: number | null;
  isLocked: boolean;
} {
  const accountId = Number(row.id);
  const realizedRow = db
    .prepare(
      `SELECT COALESCE(SUM(profit + commission + swap), 0) as total
       FROM trade_executions
       WHERE account_id = ? AND status = 'CLOSED' AND substr(closed_at, 1, 10) = ?`
    )
    .get(accountId, todayUtc) as { total: number } | undefined;
  const floatingRow = db
    .prepare(
      `SELECT COALESCE(SUM(profit + commission + swap), 0) as total
       FROM trade_executions
       WHERE account_id = ? AND status = 'OPEN'`
    )
    .get(accountId) as { total: number } | undefined;

  const realizedToday = Number(realizedRow?.total ?? 0);
  const floatingOpen = Number(floatingRow?.total ?? 0);
  const dailyPnlToday = Number((realizedToday + floatingOpen).toFixed(2));

  const trackingDate = String(row.daily_tracking_date || '');
  const storedRef = Number(row.daily_reference_balance || 0);
  const currentBal = Number(row.balance || 0);
  const referenceBalance =
    trackingDate === todayUtc && storedRef > 0 ? storedRef : currentBal > 0 ? currentBal : 0;

  const enabled = Boolean(row.daily_profit_limit_enabled);
  const limitMode: DailyProfitLimitMode =
    String(row.daily_profit_limit_mode || 'amount') === 'percent' ? 'percent' : 'amount';
  const limitVal = Math.max(0, Number(row.daily_profit_limit_value ?? 0));

  let targetAmount: number | null = null;
  if (enabled && limitVal > 0) {
    if (limitMode === 'percent') {
      targetAmount = referenceBalance > 0 ? Number(((referenceBalance * limitVal) / 100).toFixed(2)) : null;
    } else {
      targetAmount = Number(limitVal.toFixed(2));
    }
  }

  const lockedDate = String(row.daily_limit_locked_date || '');
  const bypassDate = String(row.daily_lock_bypass_date || '');
  const isLocked = enabled && lockedDate === todayUtc && bypassDate !== todayUtc;

  return {
    dailyPnlToday,
    realizedToday,
    floatingOpen,
    referenceBalance,
    targetAmount,
    isLocked,
  };
}

export function isAccountDailyProfitLocked(
  row: Record<string, unknown>,
  todayUtc = getTodayUtcDateString()
): boolean {
  return (
    Boolean(row.daily_profit_limit_enabled) &&
    String(row.daily_limit_locked_date || '') === todayUtc &&
    String(row.daily_lock_bypass_date || '') !== todayUtc
  );
}

export interface EffectiveDailyDrawdownRule {
  enabled: boolean;
  percent: number;
  action: DailyProfitLimitAction;
  source: 'account' | 'global_inherited' | 'global_fallback' | 'none';
}

export function normalizeDailyDrawdownMode(
  rawMode: unknown,
  legacyEnabled?: unknown,
  legacyPercent?: unknown
): DailyDrawdownMode {
  const modeStr = String(rawMode || '').trim().toLowerCase();
  if (modeStr === 'manual' || modeStr === 'disabled' || modeStr === 'inherit_global') {
    return modeStr;
  }
  if (Boolean(legacyEnabled) && Number(legacyPercent ?? 0) > 0) {
    return 'manual';
  }
  return 'inherit_global';
}

export function resolveEffectiveDailyDrawdown(
  row: Record<string, unknown>
): EffectiveDailyDrawdownRule {
  const mode = normalizeDailyDrawdownMode(
    row.daily_drawdown_mode,
    row.daily_drawdown_enabled,
    row.daily_drawdown_percent
  );
  const ownPct = Math.max(0, Math.min(100, Number(row.daily_drawdown_percent ?? 0)));
  const ownAction: DailyProfitLimitAction =
    String(row.daily_drawdown_action || 'close_and_block') === 'block_only'
      ? 'block_only'
      : 'close_and_block';

  // Explicit opt-out: ignores both own and global drawdown rules
  if (mode === 'disabled') {
    return {
      enabled: false,
      percent: 0,
      action: ownAction,
      source: 'none',
    };
  }

  // Explicit manual rule configured directly on this MT5 account
  if (mode === 'manual') {
    if (ownPct > 0) {
      return {
        enabled: true,
        percent: ownPct,
        action: ownAction,
        source: 'account',
      };
    }
    return {
      enabled: false,
      percent: 0,
      action: ownAction,
      source: 'none',
    };
  }

  // Default mode: 'inherit_global' — inherits the owner's global daily drawdown limit directly
  const ownerId =
    row.owner_user_id !== null && row.owner_user_id !== undefined
      ? Number(row.owner_user_id)
      : null;

  if (ownerId && Number.isFinite(ownerId)) {
    const globalCfg = getGlobalProtectionSettings(ownerId);
    const gEnabled = Boolean(globalCfg.global_daily_drawdown_enabled);
    const gPct = Math.max(0, Math.min(100, Number(globalCfg.global_daily_drawdown_percent ?? 0)));
    const gAction: DailyProfitLimitAction =
      globalCfg.global_daily_drawdown_action === 'block_only' ? 'block_only' : 'close_and_block';

    if (gEnabled && gPct > 0) {
      return {
        enabled: true,
        percent: gPct,
        action: gAction,
        source: 'global_inherited',
      };
    }
  }

  return {
    enabled: false,
    percent: 0,
    action: ownAction,
    source: 'none',
  };
}

export function isAccountDailyDrawdownLocked(
  row: Record<string, unknown>,
  todayUtc = getTodayUtcDateString()
): boolean {
  if (String(row.daily_drawdown_locked_date || '') !== todayUtc) return false;
  if (String(row.daily_drawdown_bypass_date || '') === todayUtc) return false;
  const eff = resolveEffectiveDailyDrawdown(row);
  return eff.enabled;
}

export function isAccountDailyTradingBlocked(
  row: Record<string, unknown>,
  todayUtc = getTodayUtcDateString()
): boolean {
  return isAccountDailyProfitLocked(row, todayUtc) || isAccountDailyDrawdownLocked(row, todayUtc);
}

export function serializeAccount(row: Record<string, unknown>): SafeMt5Account {
  const rawMode = String(row.bridge_token_validity_mode || 'unlimited');
  const validityMode: BridgeTokenValidityMode =
    rawMode === 'days' || rawMode === 'date' ? rawMode : 'unlimited';
  const dailyMode: DailyProfitLimitMode =
    String(row.daily_profit_limit_mode || 'amount') === 'percent' ? 'percent' : 'amount';
  const dailyAction: DailyProfitLimitAction =
    String(row.daily_profit_limit_action || 'close_and_block') === 'block_only'
      ? 'block_only'
      : 'close_and_block';
  const beTriggerMode: MasterBeTriggerMode =
    String(row.master_be_trigger_mode || 'pips') === 'percent' ? 'percent' : 'pips';
  const trailingMode: MasterTrailingMode =
    String(row.master_trailing_mode || 'percent') === 'pips' ? 'pips' : 'percent';
  const trailingActivationMode: MasterBeTriggerMode =
    String(row.master_trailing_activation_mode || 'pips') === 'percent' ? 'percent' : 'pips';

  const dailyStats = getAccountDailyStats(row);
  const ddAction: DailyProfitLimitAction =
    String(row.daily_drawdown_action || 'close_and_block') === 'block_only'
      ? 'block_only'
      : 'close_and_block';
  const effDd = resolveEffectiveDailyDrawdown(row);
  const ddLimitAmount =
    effDd.enabled && effDd.percent > 0 && dailyStats.referenceBalance > 0
      ? Number(((dailyStats.referenceBalance * effDd.percent) / 100).toFixed(2))
      : null;
  const ddCurrentPct =
    dailyStats.referenceBalance > 0 && dailyStats.dailyPnlToday < 0
      ? Number(((-dailyStats.dailyPnlToday / dailyStats.referenceBalance) * 100).toFixed(2))
      : 0;
  const ddLocked = isAccountDailyDrawdownLocked(row);

  const hbRaw = String(row.last_heartbeat_at || '').trim();
  const hbIso = hbRaw
    ? hbRaw.includes('T')
      ? hbRaw.endsWith('Z') || hbRaw.includes('+')
        ? hbRaw
        : `${hbRaw}Z`
      : `${hbRaw.replace(' ', 'T')}Z`
    : '';
  const hbMs = hbIso ? Date.parse(hbIso) : NaN;
  const isLiveMt5 = Boolean(row.balance_synced) && Boolean(row.mt5_open) && Number.isFinite(hbMs) && Date.now() - hbMs <= 45_000;

  return {
    id: Number(row.id),
    owner_user_id: row.owner_user_id !== null && row.owner_user_id !== undefined ? Number(row.owner_user_id) : null,
    role: row.role as 'master' | 'client',
    label: String(row.label),
    login: String(row.login),
    server: String(row.server),
    currency: String(row.currency),
    balance: Number(row.balance),
    equity: Number(row.equity),
    margin_free: Number(row.margin_free),
    leverage: Number(row.leverage ?? 100),
    open_positions: Number(row.open_positions),
    pending_orders: Number(row.pending_orders),
    mt5_open: isLiveMt5,
    balance_synced: Boolean(row.balance_synced),
    copy_enabled: Boolean(row.copy_enabled),
    direct_copy_selected: row.direct_copy_selected !== undefined ? Boolean(row.direct_copy_selected) : true,
    telegram_enabled: row.telegram_enabled !== undefined ? Boolean(row.telegram_enabled) : true,
    lot_mode: row.lot_mode as LotMode,
    lot_value: Number(row.lot_value),
    max_lot: Number(row.max_lot),
    risk_basis: row.risk_basis as RiskBasis,
    investor_risk_level: Number(row.investor_risk_level ?? 1.0),
    bridge_token_prefix: String(row.bridge_token_prefix),
    bridge_token_validity_mode: validityMode,
    bridge_token_validity_days:
      row.bridge_token_validity_days !== null && row.bridge_token_validity_days !== undefined
        ? Number(row.bridge_token_validity_days)
        : null,
    bridge_token_expires_at: row.bridge_token_expires_at ? String(row.bridge_token_expires_at) : null,
    is_simulated: Boolean(row.is_simulated),
    last_heartbeat_at: String(row.last_heartbeat_at),
    created_at: String(row.created_at),
    has_password: Boolean(row.password_enc),
    daily_profit_limit_enabled: Boolean(row.daily_profit_limit_enabled),
    daily_profit_limit_mode: dailyMode,
    daily_profit_limit_value: Number(row.daily_profit_limit_value ?? 0),
    daily_profit_limit_action: dailyAction,
    daily_tracking_date: String(row.daily_tracking_date || ''),
    daily_reference_balance: dailyStats.referenceBalance,
    daily_limit_locked_date: String(row.daily_limit_locked_date || ''),
    daily_lock_bypass_date: String(row.daily_lock_bypass_date || ''),
    daily_pnl_today: dailyStats.dailyPnlToday,
    daily_profit_target_amount: dailyStats.targetAmount,
    daily_limit_locked: dailyStats.isLocked,
    daily_drawdown_mode: normalizeDailyDrawdownMode(
      row.daily_drawdown_mode,
      row.daily_drawdown_enabled,
      row.daily_drawdown_percent
    ),
    daily_drawdown_enabled: Boolean(row.daily_drawdown_enabled),
    daily_drawdown_percent: Number(row.daily_drawdown_percent ?? 0),
    daily_drawdown_action: ddAction,
    daily_drawdown_locked_date: String(row.daily_drawdown_locked_date || ''),
    daily_drawdown_bypass_date: String(row.daily_drawdown_bypass_date || ''),
    daily_drawdown_limit_amount: ddLimitAmount,
    daily_drawdown_current_pct: ddCurrentPct,
    daily_drawdown_locked: ddLocked,
    daily_drawdown_source: effDd.source,
    effective_daily_drawdown_percent: effDd.percent,
    effective_daily_drawdown_action: effDd.action,
    master_be_enabled: Boolean(row.master_be_enabled),
    master_be_trigger_mode: beTriggerMode,
    master_be_trigger_value: Number(row.master_be_trigger_value ?? 20),
    master_be_offset_pips: Number(row.master_be_offset_pips ?? 2),
    master_trailing_enabled: Boolean(row.master_trailing_enabled),
    master_trailing_mode: trailingMode,
    master_trailing_activation_mode: trailingActivationMode,
    master_trailing_activation_value: Number(row.master_trailing_activation_value ?? 30),
    master_trailing_value: Number(row.master_trailing_value ?? 50),
    global_fallback_enabled:
      row.global_fallback_enabled !== undefined ? Boolean(row.global_fallback_enabled) : true,
  };
}

export function parseSqlUtcMs(sqlOrIso: string | null | undefined): number {
  if (!sqlOrIso) return 0;
  const normalized = sqlOrIso.includes('T') ? sqlOrIso : sqlOrIso.replace(' ', 'T') + 'Z';
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? 0 : ms;
}

export function formatSqlUtc(date: Date): string {
  return date.toISOString().replace('T', ' ').slice(0, 19);
}

export function generateUniqueMatricule(prefix = 'AM-26'): string {
  const maxUserRow = db.prepare('SELECT COALESCE(MAX(id), 0) as m FROM users').get() as { m: number };
  let seq = Number(maxUserRow.m) + 1;
  while (true) {
    const candidate = `${prefix}-${String(seq).padStart(4, '0')}`;
    const uExists = db.prepare('SELECT 1 FROM users WHERE matricule = ? LIMIT 1').get(candidate);
    const sExists = db.prepare('SELECT 1 FROM subscriptions WHERE matricule = ? LIMIT 1').get(candidate);
    if (!uExists && !sExists) {
      return candidate;
    }
    seq++;
  }
}

export function getPlatformSettings(): PlatformPaymentSettings {
  const rows = db.prepare('SELECT key, value FROM platform_settings').all() as { key: string; value: string }[];
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    mobile_money_network: map.get('mobile_money_network') || 'Mobile Money',
    mobile_money_number: map.get('mobile_money_number') || 'À configurer par le Super Admin',
    mobile_money_name: map.get('mobile_money_name') || 'Account Manager SaaS',
    payment_instructions: map.get('payment_instructions') || '',
  };
}

export function savePlatformSettings(patch: Partial<PlatformPaymentSettings>): PlatformPaymentSettings {
  const upsert = db.prepare(`
    INSERT INTO platform_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
  const allowed: (keyof PlatformPaymentSettings)[] = [
    'mobile_money_network',
    'mobile_money_number',
    'mobile_money_name',
    'payment_instructions',
  ];
  for (const key of allowed) {
    if (typeof patch[key] === 'string') {
      upsert.run(key, patch[key]!.trim());
    }
  }
  return getPlatformSettings();
}

export function syncAndGetUserSubscription(userId: number): SubscriptionRecord | null {
  const row = db.prepare('SELECT * FROM subscriptions WHERE user_id = ? LIMIT 1').get(userId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;

  const sub = serializeSubscription(row);
  if (sub.subscription_status === 'active' && sub.expires_at) {
    const expMs = parseSqlUtcMs(sub.expires_at);
    if (expMs > 0 && expMs <= Date.now()) {
      db.prepare(
        "UPDATE subscriptions SET subscription_status = 'expired', updated_at = datetime('now') WHERE id = ?"
      ).run(sub.id);
      const updated = db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(sub.id) as Record<string, unknown>;
      return serializeSubscription(updated);
    }
  }
  return sub;
}

export function isSubscriptionCurrentlyActive(sub: SubscriptionRecord | null): boolean {
  if (!sub) return false;
  if (sub.subscription_status !== 'active' || sub.payment_status !== 'paid') return false;
  if (sub.expires_at && parseSqlUtcMs(sub.expires_at) <= Date.now()) return false;
  return true;
}

export function getUserAccountUsage(userId: number): SubscriberUsage {
  const row = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN role = 'master' THEN 1 ELSE 0 END), 0) as master_count,
         COALESCE(SUM(CASE WHEN role = 'client' THEN 1 ELSE 0 END), 0) as client_count
       FROM mt5_accounts
       WHERE owner_user_id = ?`
    )
    .get(userId) as { master_count: number; client_count: number };
  return {
    master_count: Number(row?.master_count ?? 0),
    client_count: Number(row?.client_count ?? 0),
  };
}

function resolveOwnerForAccount(accountId: number | null | undefined): number | null {
  if (!accountId) return null;
  const row = db.prepare('SELECT owner_user_id FROM mt5_accounts WHERE id = ? LIMIT 1').get(accountId) as
    | { owner_user_id: number | null }
    | undefined;
  return row?.owner_user_id ?? null;
}

export function addLog(params: {
  ownerUserId?: number | null;
  level: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR';
  category: string;
  accountId?: number | null;
  signalId?: number | null;
  actor?: string;
  message: string;
  details?: string;
}) {
  const ownerId =
    params.ownerUserId !== undefined ? params.ownerUserId : resolveOwnerForAccount(params.accountId);
  const stmt = db.prepare(`
    INSERT INTO execution_logs (owner_user_id, level, category, account_id, signal_id, actor, message, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `);
  const info = stmt.run(
    ownerId ?? null,
    params.level,
    params.category,
    params.accountId ?? null,
    params.signalId ?? null,
    params.actor ?? 'Système',
    params.message,
    params.details ?? ''
  );
  return db.prepare('SELECT * FROM execution_logs WHERE id = ?').get(info.lastInsertRowid);
}

export function addTerminalError(params: {
  ownerUserId?: number | null;
  accountId: number;
  signalId?: number | null;
  code: string;
  severity: 'critical' | 'warning' | 'info';
  message: string;
}) {
  const existing = db
    .prepare(
      'SELECT id FROM terminal_errors WHERE account_id = ? AND code = ? AND resolved = 0 LIMIT 1'
    )
    .get(params.accountId, params.code);
  if (existing) return null;

  const ownerId =
    params.ownerUserId !== undefined ? params.ownerUserId : resolveOwnerForAccount(params.accountId);

  const info = db
    .prepare(
      `INSERT INTO terminal_errors (owner_user_id, account_id, signal_id, code, severity, message, resolved, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, datetime('now'))`
    )
    .run(
      ownerId ?? null,
      params.accountId,
      params.signalId ?? null,
      params.code,
      params.severity,
      params.message
    );
  return db.prepare('SELECT * FROM terminal_errors WHERE id = ?').get(info.lastInsertRowid);
}

export function recalculateAccountCounts(accountId: number) {
  const acc = db
    .prepare('SELECT balance, is_simulated, balance_synced FROM mt5_accounts WHERE id = ?')
    .get(accountId) as { balance: number; is_simulated: number; balance_synced: number } | undefined;
  if (!acc) return;

  const openCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM trade_executions WHERE account_id = ? AND status = 'OPEN'")
      .get(accountId) as { c: number }
  ).c;
  const pendingCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM trade_executions WHERE account_id = ? AND status = 'PENDING'")
      .get(accountId) as { c: number }
  ).c;

  if (acc.is_simulated) {
    const floatingSum = (
      db
        .prepare(
          "SELECT COALESCE(SUM(profit), 0) as p FROM trade_executions WHERE account_id = ? AND status = 'OPEN'"
        )
        .get(accountId) as { p: number }
    ).p;
    const equity = Number((acc.balance + floatingSum).toFixed(2));
    const marginFree = Number(Math.max(0, equity - openCount * 285).toFixed(2));
    db.prepare(
      'UPDATE mt5_accounts SET open_positions = ?, pending_orders = ?, equity = ?, margin_free = ? WHERE id = ?'
    ).run(openCount, pendingCount, equity, marginFree, accountId);
  } else if (acc.balance_synced) {
    const verifiedOpenCount = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM trade_executions WHERE account_id = ? AND status = 'OPEN' AND execution_verified = 1"
        )
        .get(accountId) as { c: number }
    ).c;
    const verifiedPendingCount = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM trade_executions WHERE account_id = ? AND status = 'PENDING' AND execution_verified = 1"
        )
        .get(accountId) as { c: number }
    ).c;
    db.prepare('UPDATE mt5_accounts SET open_positions = ?, pending_orders = ? WHERE id = ?').run(
      verifiedOpenCount,
      verifiedPendingCount,
      accountId
    );
  }
}

export function recordEquitySnapshot(ownerUserId?: number | null) {
  if (!ownerUserId) return;

  const totals = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN role = 'client' AND balance_synced = 1 THEN balance ELSE 0 END), 0) as client_bal,
         COALESCE(SUM(CASE WHEN role = 'client' AND balance_synced = 1 THEN equity ELSE 0 END), 0) as client_eq,
         COALESCE(SUM(CASE WHEN role = 'master' AND balance_synced = 1 THEN equity ELSE 0 END), 0) as master_eq
       FROM mt5_accounts
       WHERE owner_user_id = ?`
    )
    .get(ownerUserId) as { client_bal: number; client_eq: number; master_eq: number };

  const realized = (
    db
      .prepare(
        `SELECT COALESCE(SUM(t.profit), 0) as p
         FROM trade_executions t
         JOIN mt5_accounts a ON a.id = t.account_id
         WHERE a.owner_user_id = ? AND t.status = 'CLOSED'`
      )
      .get(ownerUserId) as { p: number }
  ).p;

  db.prepare(
    `INSERT INTO equity_snapshots (owner_user_id, timestamp, total_balance, total_equity, master_equity, realized_pnl)
     VALUES (?, datetime('now'), ?, ?, ?, ?)`
  ).run(
    ownerUserId,
    Number(totals.client_bal.toFixed(2)),
    Number(totals.client_eq.toFixed(2)),
    Number(totals.master_eq.toFixed(2)),
    Number(realized.toFixed(2))
  );

  db.prepare(
    `DELETE FROM equity_snapshots
     WHERE owner_user_id = ?
       AND id NOT IN (SELECT id FROM equity_snapshots WHERE owner_user_id = ? ORDER BY id DESC LIMIT 120)`
  ).run(ownerUserId, ownerUserId);
}

export function seedDemoEnvironment(actorName = 'Système', ownerUserId: number) {
  const existingCount = (
    db.prepare('SELECT COUNT(*) as c FROM mt5_accounts WHERE owner_user_id = ?').get(ownerUserId) as {
      c: number;
    }
  ).c;
  if (existingCount > 0) return false;

  const insertAccount = db.prepare(`
    INSERT INTO mt5_accounts (
      owner_user_id, role, label, login, password_enc, server, currency,
      balance, equity, margin_free, leverage, open_positions, pending_orders,
      mt5_open, balance_synced, copy_enabled, lot_mode, lot_value, max_lot, risk_basis,
      investor_risk_level, bridge_token_hash, bridge_token_prefix, is_simulated, last_heartbeat_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'USD', ?, ?, ?, 100, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
  `);

  const mkToken = (suffix: string) => {
    const raw = `am_demo_${ownerUserId}_${suffix}`;
    return { hash: hashBridgeToken(raw), prefix: `${raw.slice(0, 12)}••••` };
  };

  const tMaster = mkToken('master01');
  const masterId = Number(
    insertAccount.run(
      ownerUserId,
      'master',
      'Compte Maître Principal',
      '50948210',
      encryptCredential('DemoMasterPass!2026'),
      'ICMarketsSC-MT5-02',
      50000,
      50642.5,
      48920.0,
      1,
      1,
      1,
      1,
      'fixed',
      1.0,
      20.0,
      'balance',
      1.0,
      tMaster.hash,
      tMaster.prefix
    ).lastInsertRowid
  );

  const tC1 = mkToken('client01');
  const c1Id = Number(
    insertAccount.run(
      ownerUserId,
      'client',
      'Client Alpha — Proportionnel',
      '71029441',
      encryptCredential('ClientAlphaPass#1'),
      'FTMO-Server3',
      25000,
      25321.25,
      24450.0,
      1,
      1,
      1,
      1,
      'proportional',
      1.0,
      10.0,
      'equity',
      1.0,
      tC1.hash,
      tC1.prefix
    ).lastInsertRowid
  );

  const tC2 = mkToken('client02');
  const c2Id = Number(
    insertAccount.run(
      ownerUserId,
      'client',
      'Client Beta — Risque 1.5%',
      '88412055',
      encryptCredential('ClientBetaPass#2'),
      'Pepperstone-Live04',
      15000,
      15288.4,
      14610.0,
      1,
      1,
      1,
      1,
      'risk_percent',
      1.5,
      8.0,
      'equity',
      1.0,
      tC2.hash,
      tC2.prefix
    ).lastInsertRowid
  );

  const tC3 = mkToken('client03');
  const c3Id = Number(
    insertAccount.run(
      ownerUserId,
      'client',
      'Client Gamma — Multiplicateur 0.5x',
      '60194832',
      encryptCredential('ClientGammaPass#3'),
      'Exness-MT5Real8',
      10000,
      10160.6,
      9840.0,
      1,
      0,
      1,
      1,
      'multiplier',
      0.5,
      5.0,
      'balance',
      1.0,
      tC3.hash,
      tC3.prefix
    ).lastInsertRowid
  );

  const tC4 = mkToken('client04');
  const c4Id = Number(
    insertAccount.run(
      ownerUserId,
      'client',
      'Client Delta — MT5 Fermé',
      '44209118',
      encryptCredential('ClientDeltaPass#4'),
      'VantageInternational-Live',
      8500,
      8500.0,
      8500.0,
      0,
      0,
      0,
      1,
      'fixed',
      0.25,
      5.0,
      'balance',
      1.0,
      tC4.hash,
      tC4.prefix
    ).lastInsertRowid
  );

  const insertSignal = db.prepare(`
    INSERT INTO signals (
      owner_user_id, master_account_id, master_ticket, symbol, order_type, lot, entry_price, sl, tp1, tp2, tp3,
      comment, status, target_account_ids, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?), datetime('now', ?))
  `);

  const sig1Id = Number(
    insertSignal.run(
      ownerUserId,
      masterId,
      'MT5-901240',
      'XAUUSD',
      'BUY',
      1.0,
      2642.10,
      2634.00,
      2651.00,
      2658.50,
      2668.00,
      'Cassure London Open',
      'ACTIVE',
      JSON.stringify([c1Id, c2Id, c3Id]),
      '-45 minutes',
      '-45 minutes'
    ).lastInsertRowid
  );

  const sig2Id = Number(
    insertSignal.run(
      ownerUserId,
      masterId,
      'MT5-901250',
      'EURUSD',
      'BUY_LIMIT',
      1.2,
      1.08150,
      1.07850,
      1.08550,
      1.08850,
      null,
      'Repli institutionnel',
      'ACTIVE',
      JSON.stringify([c1Id, c2Id]),
      '-20 minutes',
      '-20 minutes'
    ).lastInsertRowid
  );

  const sigClosed1 = Number(
    insertSignal.run(
      ownerUserId,
      masterId,
      'MT5-900810',
      'GBPUSD',
      'SELL',
      1.0,
      1.27180,
      1.27480,
      1.26720,
      null,
      null,
      'Rejet résistance H4',
      'CLOSED',
      JSON.stringify([c1Id, c2Id, c3Id]),
      '-18 hours',
      '-14 hours'
    ).lastInsertRowid
  );

  const insertTrade = db.prepare(`
    INSERT INTO trade_executions (
      signal_id, account_id, ticket, symbol, order_type, lot,
      entry_price, current_price, sl, tp1, tp2, tp3, profit, commission, swap, status, execution_verified, comment, opened_at, closed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?, datetime('now', ?), ?)
  `);

  insertTrade.run(sig1Id, masterId, 'MT5-901240', 'XAUUSD', 'BUY', 1.0, 2642.10, 2648.50, 2634.00, 2651.00, 2658.50, 2668.00, 642.50, -7.0, 'OPEN', 'Cassure London Open', '-45 minutes', null);
  insertTrade.run(sig1Id, c1Id, 'MT5-901241', 'XAUUSD', 'BUY', 0.50, 2642.15, 2648.50, 2634.00, 2651.00, 2658.50, 2668.00, 321.25, -3.5, 'OPEN', 'Cassure London Open', '-45 minutes', null);
  insertTrade.run(sig1Id, c2Id, 'MT5-901242', 'XAUUSD', 'BUY', 0.45, 2642.20, 2648.50, 2634.00, 2651.00, 2658.50, 2668.00, 288.40, -3.15, 'OPEN', 'Cassure London Open', '-45 minutes', null);
  insertTrade.run(sig1Id, c3Id, 'MT5-901243', 'XAUUSD', 'BUY', 0.50, 2642.12, 2648.50, 2634.00, 2651.00, 2658.50, 2668.00, 160.60, -3.5, 'OPEN', 'Cassure London Open', '-45 minutes', null);

  insertTrade.run(sig2Id, masterId, 'MT5-901250', 'EURUSD', 'BUY_LIMIT', 1.2, 1.08150, 1.08450, 1.07850, 1.08550, 1.08850, null, 0, 0, 'PENDING', 'Repli institutionnel', '-20 minutes', null);
  insertTrade.run(sig2Id, c1Id, 'MT5-901251', 'EURUSD', 'BUY_LIMIT', 0.60, 1.08150, 1.08450, 1.07850, 1.08550, 1.08850, null, 0, 0, 'PENDING', 'Repli institutionnel', '-20 minutes', null);
  insertTrade.run(sig2Id, c2Id, 'MT5-901252', 'EURUSD', 'BUY_LIMIT', 0.54, 1.08150, 1.08450, 1.07850, 1.08550, 1.08850, null, 0, 0, 'PENDING', 'Repli institutionnel', '-20 minutes', null);

  insertTrade.run(sigClosed1, masterId, 'MT5-900810', 'GBPUSD', 'SELL', 1.0, 1.27180, 1.26720, 1.27480, 1.26720, null, null, 460.0, -7.0, 'CLOSED', 'Rejet résistance H4', '-18 hours', new Date(Date.now() - 14 * 3600 * 1000).toISOString());
  insertTrade.run(sigClosed1, c1Id, 'MT5-900811', 'GBPUSD', 'SELL', 0.50, 1.27180, 1.26720, 1.27480, 1.26720, null, null, 230.0, -3.5, 'CLOSED', 'Rejet résistance H4', '-18 hours', new Date(Date.now() - 14 * 3600 * 1000).toISOString());
  insertTrade.run(sigClosed1, c2Id, 'MT5-900812', 'GBPUSD', 'SELL', 0.45, 1.27178, 1.26720, 1.27480, 1.26720, null, null, 207.0, -3.15, 'CLOSED', 'Rejet résistance H4', '-18 hours', new Date(Date.now() - 14 * 3600 * 1000).toISOString());
  insertTrade.run(sigClosed1, c3Id, 'MT5-900813', 'GBPUSD', 'SELL', 0.50, 1.27175, 1.26720, 1.27480, 1.26720, null, null, 227.5, -3.5, 'CLOSED', 'Rejet résistance H4', '-18 hours', new Date(Date.now() - 14 * 3600 * 1000).toISOString());

  const insertSnap = db.prepare(`
    INSERT INTO equity_snapshots (owner_user_id, timestamp, total_balance, total_equity, master_equity, realized_pnl)
    VALUES (?, datetime('now', ?), ?, ?, ?, ?)
  `);
  const historyPoints = [
    ['-24 hours', 57200, 57200, 49345, 0],
    ['-20 hours', 57200, 57420, 49480, 0],
    ['-16 hours', 57200, 57890, 49710, 0],
    ['-14 hours', 58001, 58001, 49805, 664.5],
    ['-6 hours', 58500, 58500, 50050, 664.5],
    ['-1 hour', 58500, 58920, 50310, 664.5],
    ['-15 minutes', 58500, 59270.25, 50642.5, 664.5],
  ] as const;

  for (const [offset, bal, eq, meq, pnl] of historyPoints) {
    insertSnap.run(ownerUserId, offset, bal, eq, meq, pnl);
  }

  addTerminalError({
    ownerUserId,
    accountId: c4Id,
    code: 'MT5_TERMINAL_CLOSED',
    severity: 'critical',
    message:
      'Terminal MT5 déconnecté ou fermé sur « Client Delta — MT5 Fermé » (login 44209118). Ouvrez MT5 pour reprendre l’exécution des ordres.',
  });

  addLog({
    ownerUserId,
    level: 'INFO',
    category: 'BRIDGE',
    accountId: masterId,
    actor: actorName,
    message: 'Solde & Equity du Compte Maître 50948210 détectés via EA MQL5',
    details: 'Solde 50 000.00 USD · Equity 50 642.50 USD · Levier 1:100',
  });
  addLog({
    ownerUserId,
    level: 'SUCCESS',
    category: 'COPY_ENGINE',
    accountId: masterId,
    signalId: sig1Id,
    actor: actorName,
    message: 'Réplication automatique exécutée pour Signal #1 (XAUUSD BUY)',
    details: '3 terminaux clients répliqués selon leur configuration de lot',
  });

  recalculateAccountCounts(masterId);
  recalculateAccountCounts(c1Id);
  recalculateAccountCounts(c2Id);
  recalculateAccountCounts(c3Id);
  recalculateAccountCounts(c4Id);

  return true;
}

const AGENT_SKILL_BASE_DIR = path.resolve(process.cwd(), 'skills', 'account-manager-mam');
const AGENT_SKILL_FILE_PATH = path.resolve(AGENT_SKILL_BASE_DIR, 'SKILL.md');
const EVOLUTION_START_MARKER = '<!-- EVOLUTION_LOG_START -->';
const EVOLUTION_END_MARKER = '<!-- EVOLUTION_LOG_END -->';

const DEFAULT_AGENT_SKILL_DOC = `---
name: account-manager-mam
description: >-
  Référentiel d'évolution et conventions métier d'Account Manager MAM (copie de
  signaux MT5 Maître/Clients, protection BE & Trailing, expiration des ordres
  en attente, confidentialité des terminaux clients et sécurité Bridge).
---

# Account Manager MAM — Agent Skill & Suivi d'Évolution

Ce document centralise les règles métier critiques de la plateforme **Account Manager MAM** ainsi que l'historique chronologique des tâches réalisées par l'agent IA. Il est réservé au **Super Admin** et synchronisé automatiquement avec la base de suivi de l'application.

## Conventions métier & garde-fous

- **Architecture multi-comptes MAM** : Isolation stricte des données par propriétaire (\`owner_user_id\`), rôles RBAC (\`super_admin\`, \`master_trader\`, \`operator\`, \`viewer\`).
- **Confidentialité EA MT5 Client** : L'EA client (\`role === 'client'\`) n'affiche jamais la durée ni le statut de l'abonnement du compte Maître sur le graphique MT5. Seul l'EA Maître affiche la ligne « Abonnement ».
- **Sécurité du Bridge MT5** : Jetons stockés sous forme d'empreinte SHA-256 uniquement, jamais journalisés en clair. Stockage EA en \`FILE_UNICODE\` indexé par identifiant de compte valide (\`> 0\`). Validation explicite de la validité illimitée (\`unlimited\`).
- **Protection BE & Trailing** : Calcul unifié en pips (\`0.0001\` EURUSD, \`0.1\` XAUUSD, \`1.0\` US30). Protection globale de secours activable par sous-compte lorsque le Maître est fermé ou sa position clôturée.
- **Expiration globale des ordres en attente** : S'applique aux ordres \`LIMIT\`/\`STOP\` en statut \`PENDING\` sur tous les comptes MT5 (Maître et Clients), avec unité configurable (\`minutes\`, \`hours\`, \`days\`).
- **Gouvernance Agent Skill** : Lecture, ajout, édition, suppression et export du fichier \`SKILL.md\` strictement réservés au rôle \`super_admin\` côté interface et côté API.

## Journal d'évolution des tâches IA

${EVOLUTION_START_MARKER}
${EVOLUTION_END_MARKER}
`;

function ensureConfinedSkillPath(): string {
  const resolved = path.resolve(AGENT_SKILL_FILE_PATH);
  if (!resolved.startsWith(AGENT_SKILL_BASE_DIR + path.sep)) {
    throw new Error('Chemin de fichier Agent Skill non autorisé.');
  }
  return resolved;
}

const VALID_SKILL_CATEGORIES = new Set<AgentSkillTaskCategory>([
  'mt5_bridge',
  'protection',
  'security',
  'interface',
  'architecture',
]);
const VALID_SKILL_STATUSES = new Set<AgentSkillTaskStatus>(['done', 'in_progress', 'planned']);

const SKILL_CATEGORY_LABEL_MAP: Record<AgentSkillTaskCategory, string> = {
  mt5_bridge: 'MT5 / Bridge',
  protection: 'Protection',
  security: 'Sécurité',
  interface: 'Interface',
  architecture: 'Architecture',
};

const SKILL_STATUS_LABEL_MAP: Record<AgentSkillTaskStatus, string> = {
  done: 'Terminée',
  in_progress: 'En cours',
  planned: 'Planifiée',
};

function serializeAgentSkillTask(row: Record<string, unknown>): AgentSkillTask {
  const rawCat = String(row.category || 'architecture') as AgentSkillTaskCategory;
  const rawStatus = String(row.status || 'done') as AgentSkillTaskStatus;
  return {
    id: Number(row.id),
    version: String(row.version || '1.0.0'),
    title: String(row.title || ''),
    category: VALID_SKILL_CATEGORIES.has(rawCat) ? rawCat : 'architecture',
    summary: String(row.summary || ''),
    impact_area: String(row.impact_area || ''),
    status: VALID_SKILL_STATUSES.has(rawStatus) ? rawStatus : 'done',
    completed_at: String(row.completed_at || ''),
    created_by: String(row.created_by || 'Agent IA'),
    created_at: String(row.created_at || ''),
  };
}

function seedInitialAgentSkillTasksIfEmpty(): void {
  const existingVersions = new Set(
    (
      db.prepare('SELECT version FROM agent_skill_logs').all() as Array<{
        version?: string;
      }>
    ).map((r) => String(r.version || '').trim())
  );

  const insert = db.prepare(
    `INSERT INTO agent_skill_logs (version, title, category, summary, impact_area, status, completed_at, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const initialMilestones: Array<{
    version: string;
    title: string;
    category: AgentSkillTaskCategory;
    summary: string;
    impact_area: string;
    status: AgentSkillTaskStatus;
    completed_at: string;
  }> = [
    {
      version: '3.20',
      title: 'Correction des champs globaux BE & Trailing',
      category: 'protection',
      summary:
        'Maintien de l’ouverture du panneau de configuration globale lors des rafraîchissements en temps réel afin que les seuils BE et Trailing restent modifiables après activation.',
      impact_area: 'Comptes MT5 · Protection Globale',
      status: 'done',
      completed_at: '2026-12-20 10:00:00',
    },
    {
      version: '3.30',
      title: 'Case à cocher de protection globale de secours par sous-compte',
      category: 'protection',
      summary:
        'Ajout de l’option global_fallback_enabled cochée par défaut pour les sous-comptes existants et nouveaux, dans le tableau Comptes MT5 et dans la fiche du sous-compte, activée automatiquement si le Maître ou sa position est fermé.',
      impact_area: 'Comptes MT5 · Moteur de Secours',
      status: 'done',
      completed_at: '2026-12-20 14:30:00',
    },
    {
      version: '3.40',
      title: 'Panneau HUD coloré intégré dans l’EA MetaTrader 5',
      category: 'mt5_bridge',
      summary:
        'Affichage temps réel dans le graphique MT5 de l’abonnement, validité du jeton Bridge, états BE/Trailing (ON/OFF et déclenchement effectif), bilan global (profit/perte/winrate) et gain/plafond journalier.',
      impact_area: 'EA MQL5 · API Bridge',
      status: 'done',
      completed_at: '2026-12-20 18:15:00',
    },
    {
      version: '3.50',
      title: 'Correction HTTP 403 jeton Bridge & expiration des ordres en attente',
      category: 'security',
      summary:
        'Passage du cache EA en FILE_UNICODE avec validation de l’identifiant de compte, priorité au jeton non masqué au redémarrage, court-circuit explicite du mode illimité côté serveur et expiration globale automatique des ordres Limit/Stop (minutes/heures/jours) sur tous les comptes MT5.',
      impact_area: 'EA MQL5 · Serveur Bridge · Protection Globale',
      status: 'done',
      completed_at: '2026-12-21 09:45:00',
    },
    {
      version: '3.60',
      title: 'Confidentialité EA client & Agent Skill d’évolution Super Admin',
      category: 'interface',
      summary:
        'Masquage complet de la durée d’abonnement du compte Maître sur le panneau HUD de l’EA MT5 client (panneau compacté à 176 px) et création de l’Agent Skill (SKILL.md synchronisé + onglet de suivi strictement réservé au Super Admin).',
      impact_area: 'EA MQL5 Client · SKILL.md · Super Admin',
      status: 'done',
      completed_at: '2026-12-21 11:25:00',
    },
    {
      version: '3.70',
      title: 'Migration Cloudflare D1, stabilité UI & suivi IP publique MT5',
      category: 'architecture',
      summary:
        'Déploiement Cloudflare Workers + D1 + Prisma (Hono + cron de nettoyage des sessions), script cross-plateforme cf:deploy (npm uniquement) et remplacement de __dirname par import.meta.dirname dans Vite. Désactivation propre du handshake /ws (HTTP 426 + bascule automatique en polling HTTP 8 s), ajout de TabErrorBoundary, mode Webhook HTTPS pour Telegram sur Cloudflare et ajout des colonnes public_ip / public_ip_updated_at (Prisma, migration D1 0003_mt5_public_ip.sql, SQLite local) affichées sur Comptes MT5 et Bridge MQL5.',
      impact_area: 'Cloudflare Workers · D1/Prisma · Interface · Comptes MT5',
      status: 'done',
      completed_at: '2026-12-24 18:00:00',
    },
    {
      version: '3.80',
      title: 'Optimisation CPU Bridge, cf-connecting-ip, synchro EA & standardisation IPDA/ICT',
      category: 'mt5_bridge',
      summary:
        'Retrait complet d’ipify.org dans l’EA MQL5 v3.80 (une seule URL à autoriser dans WebRequest) et lecture serveur de l’en-tête cf-connecting-ip (repli x-forwarded-for/socket) avec écriture en base uniquement si l’IP change. Court-circuit des 3 routes temps réel (/api/bridge/commands, /heartbeat, /report) en SQL D1 direct + Web Crypto SHA-256 avant Prisma WASM afin d’éliminer Exceeded CPU Limit. Réalignement complet de ea_hud (hud_*, durée Master jamais exposée aux Clients) et acceptation snake_case + camelCase sur /api/bridge/report. Ajout du module partagé ipdaFormatter.ts (extraction stricte TF/BSL/SSL/FVG/OB/OTE, entrée, SL, TP sans rejeter les signaux classiques ni ajouter de migration D1, compaction JSON sans bruit de sample_raw et affichage des repères techniques dans Signaux Telegram).',
      impact_area: 'Cloudflare Worker Bridge · EA MQL5 v3.80 · Signaux Telegram IPDA/ICT',
      status: 'done',
      completed_at: '2026-12-27 09:20:00',
    },
  ];

  const missing = initialMilestones.filter((m) => !existingVersions.has(m.version));
  if (missing.length === 0) return;

  const tx = db.transaction(() => {
    for (const m of missing) {
      insert.run(
        m.version,
        m.title,
        m.category,
        m.summary,
        m.impact_area,
        m.status,
        m.completed_at,
        'Agent IA'
      );
    }
  });
  tx();
}

export function listAgentSkillTasks(): AgentSkillTask[] {
  seedInitialAgentSkillTasksIfEmpty();
  const rows = db
    .prepare('SELECT * FROM agent_skill_logs ORDER BY completed_at DESC, id DESC')
    .all() as Record<string, unknown>[];
  return rows.map(serializeAgentSkillTask);
}

function buildEvolutionMarkdownSection(tasks: AgentSkillTask[]): string {
  if (tasks.length === 0) {
    return `${EVOLUTION_START_MARKER}\n\n_Aucune tâche enregistrée pour le moment._\n\n${EVOLUTION_END_MARKER}`;
  }
  const lines: string[] = [EVOLUTION_START_MARKER, ''];
  for (const t of tasks) {
    const datePart = t.completed_at ? t.completed_at.slice(0, 10) : '';
    const cat = SKILL_CATEGORY_LABEL_MAP[t.category] || t.category;
    const st = SKILL_STATUS_LABEL_MAP[t.status] || t.status;
    lines.push(`### v${t.version} — ${t.title}`);
    lines.push(`- **Date** : ${datePart || 'N/A'} · **Catégorie** : ${cat} · **Statut** : ${st}`);
    if (t.impact_area) {
      lines.push(`- **Périmètre** : ${t.impact_area}`);
    }
    lines.push(`- **Résumé** : ${t.summary}`);
    lines.push('');
  }
  lines.push(EVOLUTION_END_MARKER);
  return lines.join('\n');
}

export function getAgentSkillDocument(): { content: string; updatedAt: string } {
  const filePath = ensureConfinedSkillPath();
  if (!fs.existsSync(filePath)) {
    fs.mkdirSync(AGENT_SKILL_BASE_DIR, { recursive: true });
    fs.writeFileSync(filePath, DEFAULT_AGENT_SKILL_DOC, 'utf8');
  }
  const content = fs.readFileSync(filePath, 'utf8');
  const stat = fs.statSync(filePath);
  return { content, updatedAt: stat.mtime.toISOString() };
}

export function syncAgentSkillMarkdownFile(): { content: string; updatedAt: string } {
  const filePath = ensureConfinedSkillPath();
  const tasks = listAgentSkillTasks();
  let current = getAgentSkillDocument().content;
  const section = buildEvolutionMarkdownSection(tasks);
  const startIdx = current.indexOf(EVOLUTION_START_MARKER);
  const endIdx = current.indexOf(EVOLUTION_END_MARKER);

  if (startIdx >= 0 && endIdx > startIdx) {
    current =
      current.slice(0, startIdx) +
      section +
      current.slice(endIdx + EVOLUTION_END_MARKER.length);
  } else {
    current = `${current.trimEnd()}\n\n## Journal d'évolution des tâches IA\n\n${section}\n`;
  }

  fs.mkdirSync(AGENT_SKILL_BASE_DIR, { recursive: true });
  fs.writeFileSync(filePath, current, 'utf8');
  const stat = fs.statSync(filePath);
  return { content: current, updatedAt: stat.mtime.toISOString() };
}

export function saveAgentSkillDocument(rawContent: string): { content: string; updatedAt: string } {
  const filePath = ensureConfinedSkillPath();
  fs.mkdirSync(AGENT_SKILL_BASE_DIR, { recursive: true });
  fs.writeFileSync(filePath, rawContent, 'utf8');
  const stat = fs.statSync(filePath);
  return { content: rawContent, updatedAt: stat.mtime.toISOString() };
}

export function createAgentSkillTask(input: {
  version: string;
  title: string;
  category: AgentSkillTaskCategory;
  summary: string;
  impact_area: string;
  status: AgentSkillTaskStatus;
  completed_at?: string;
  created_by: string;
}): AgentSkillTask {
  seedInitialAgentSkillTasksIfEmpty();
  const completedAt = input.completed_at && input.completed_at.trim()
    ? input.completed_at.trim().slice(0, 19)
    : formatSqlUtc(new Date());
  const res = db
    .prepare(
      `INSERT INTO agent_skill_logs (version, title, category, summary, impact_area, status, completed_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.version,
      input.title,
      input.category,
      input.summary,
      input.impact_area,
      input.status,
      completedAt,
      input.created_by
    );
  const row = db
    .prepare('SELECT * FROM agent_skill_logs WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as Record<string, unknown>;
  syncAgentSkillMarkdownFile();
  return serializeAgentSkillTask(row);
}

export function updateAgentSkillTask(
  id: number,
  input: Partial<{
    version: string;
    title: string;
    category: AgentSkillTaskCategory;
    summary: string;
    impact_area: string;
    status: AgentSkillTaskStatus;
    completed_at: string;
  }>
): AgentSkillTask | null {
  const existing = db
    .prepare('SELECT * FROM agent_skill_logs WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (!existing) return null;

  const cur = serializeAgentSkillTask(existing);
  const version = input.version !== undefined ? input.version : cur.version;
  const title = input.title !== undefined ? input.title : cur.title;
  const category =
    input.category !== undefined && VALID_SKILL_CATEGORIES.has(input.category)
      ? input.category
      : cur.category;
  const summary = input.summary !== undefined ? input.summary : cur.summary;
  const impactArea = input.impact_area !== undefined ? input.impact_area : cur.impact_area;
  const status =
    input.status !== undefined && VALID_SKILL_STATUSES.has(input.status)
      ? input.status
      : cur.status;
  const completedAt =
    input.completed_at !== undefined && input.completed_at.trim()
      ? input.completed_at.trim().slice(0, 19)
      : cur.completed_at;

  db.prepare(
    `UPDATE agent_skill_logs
     SET version = ?, title = ?, category = ?, summary = ?, impact_area = ?, status = ?, completed_at = ?
     WHERE id = ?`
  ).run(version, title, category, summary, impactArea, status, completedAt, id);

  const updated = db
    .prepare('SELECT * FROM agent_skill_logs WHERE id = ?')
    .get(id) as Record<string, unknown>;
  syncAgentSkillMarkdownFile();
  return serializeAgentSkillTask(updated);
}

export function deleteAgentSkillTask(id: number): boolean {
  const info = db.prepare('DELETE FROM agent_skill_logs WHERE id = ?').run(id);
  if (info.changes > 0) {
    syncAgentSkillMarkdownFile();
    return true;
  }
  return false;
}

// Keep SKILL.md synchronized on boot
try {
  syncAgentSkillMarkdownFile();
} catch {
  // Ignore filesystem write issues during read-only inspection
}

