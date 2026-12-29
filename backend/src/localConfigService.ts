import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  decryptCredential,
  decryptWithPassphrase,
  encryptCredential,
  encryptWithPassphrase,
  generateOpaqueToken,
  hashBridgeToken,
  type PassphraseEncryptedVault,
} from './crypto.ts';
import {
  db,
  getDataDir,
  getGlobalProtectionSettings,
  getOrCreateTelegramSettingsRow,
  getPlatformSettings,
  getTelegramMediaDir,
  saveGlobalProtectionSettings,
  syncAndGetUserSubscription,
} from './db.ts';
import type {
  LocalConfigImportResult,
  LocalConfigInspectResult,
  LocalConfigModulesSelection,
  LocalConfigStatus,
} from './types.ts';

export const LOCAL_CONFIG_SCHEMA_VERSION = 1;
const LOCAL_CONFIG_DIR = path.resolve(getDataDir(), 'local_config');
if (!fs.existsSync(LOCAL_CONFIG_DIR)) {
  fs.mkdirSync(LOCAL_CONFIG_DIR, { recursive: true });
}

function isValidSha256Hex(val: unknown): val is string {
  return typeof val === 'string' && /^[0-9a-f]{64}$/i.test(val.trim());
}

function resolveSafeConfigFile(fileName: string): string {
  if (!/^[a-z0-9_.-]+$/i.test(fileName)) {
    throw new Error('Nom de fichier de configuration local invalide.');
  }
  const resolved = path.resolve(LOCAL_CONFIG_DIR, fileName);
  if (!resolved.startsWith(LOCAL_CONFIG_DIR + path.sep)) {
    throw new Error('Chemin de configuration hors répertoire autorisé.');
  }
  return resolved;
}

function writeJsonAtomic(filePath: string, payload: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function checkpointSqliteWal(): void {
  try {
    db.pragma('wal_checkpoint(PASSIVE)');
  } catch {
    // Ignore busy checkpoint
  }
}

interface StoredTelegramConfig {
  telegram_enabled: boolean;
  bot_token_prefix: string;
  bot_username: string;
  personal_api_id: number | null;
  personal_phone: string;
  personal_username: string;
  personal_connected: boolean;
  webhook_secret: string;
  global_execution_mode: 'auto' | 'manual';
  default_lot: number;
  default_tp_mode: 'split_lot' | 'full_lot' | 'partial_close';
  auto_tp_rr_ratio: number;
  max_tp_count: number;
  auto_close_pending_on_last_tp?: boolean;
  polling_interval_sec: number;
  server_secrets?: {
    bot_token_enc?: string;
    personal_api_hash_enc?: string;
    personal_session_enc?: string;
  };
}

interface StoredChannelConfig {
  channel_identifier: string;
  normalized_identifier: string;
  channel_type: 'username' | 'id';
  label: string;
  source_mode: string;
  signal_content_mode: string;
  enabled: boolean;
  execution_mode: string;
  tp_mode: string;
  max_tp_count: number | null;
  auto_close_pending_on_last_tp?: 'inherit' | 'enabled' | 'disabled';
  master_lot: number | null;
  target_account_ids: number[];
}

interface StoredAiAgentConfig {
  parsing_priority: string;
  byok_provider: string;
  byok_key_prefix: string;
  byok_model: string;
  byok_base_url: string;
  server_secrets?: {
    byok_api_key_enc?: string;
  };
  learned_formats: Array<{
    signature: string;
    template_preview: string;
    extraction_rules_json: string;
    sample_raw: string;
    sample_symbol: string;
    sample_action: string;
    has_zone: boolean;
    tp_count: number;
    enabled: boolean;
    source_type: string;
    decision_note: string;
    use_count: number;
    created_by_name: string;
  }>;
  visual_examples?: Array<{
    channel_normalized_identifier?: string;
    image_kind: string;
    image_sha256: string;
    image_rel_path?: string;
    image_base64?: string;
    caption_sample: string;
    expected_json: string;
    visual_notes: string;
    enabled: boolean;
    use_count: number;
    created_by_name: string;
  }>;
}

interface StoredMt5AccountConfig {
  role: 'master' | 'client';
  label: string;
  login: string;
  server: string;
  currency: string;
  leverage: number;
  copy_enabled: boolean;
  direct_copy_selected: boolean;
  telegram_enabled: boolean;
  lot_mode: string;
  lot_value: number;
  max_lot: number;
  risk_basis: string;
  investor_risk_level: number;
  bridge_token_prefix: string;
  bridge_token_validity_mode: string;
  bridge_token_validity_days: number | null;
  bridge_token_expires_at: string | null;
  is_simulated: boolean;
  daily_profit_limit_enabled?: boolean;
  daily_profit_limit_mode?: string;
  daily_profit_limit_value?: number;
  daily_profit_limit_action?: string;
  daily_drawdown_mode?: 'inherit_global' | 'manual' | 'disabled';
  daily_drawdown_enabled?: boolean;
  daily_drawdown_percent?: number;
  daily_drawdown_action?: string;
  master_be_enabled?: boolean;
  master_be_trigger_mode?: string;
  master_be_trigger_value?: number;
  master_be_offset_pips?: number;
  master_trailing_enabled?: boolean;
  master_trailing_mode?: string;
  master_trailing_activation_mode?: string;
  master_trailing_activation_value?: number;
  master_trailing_value?: number;
  global_fallback_enabled?: boolean;
  server_secrets?: {
    password_enc?: string;
    bridge_token_hash?: string;
  };
}

interface StoredPlatformSaasConfig {
  platform_settings: {
    mobile_money_network: string;
    mobile_money_number: string;
    mobile_money_name: string;
    payment_instructions: string;
  };
  subscription_profiles: Array<{
    name: string;
    description: string;
    max_master_accounts: number;
    max_client_accounts: number;
    duration_days: number;
    price: number;
    currency: string;
    active: boolean;
    sort_order: number;
  }>;
  payment_methods: Array<{
    type: 'mobile_money' | 'crypto';
    provider_name: string;
    network_or_chain: string;
    account_number: string;
    account_holder: string;
    instructions: string;
    active: boolean;
    sort_order: number;
  }>;
}

interface PlaintextSecretVaultPayload {
  telegram?: {
    bot_token?: string;
    personal_api_hash?: string;
    personal_session?: string;
  };
  ai_agent?: {
    byok_api_key?: string;
  };
  mt5_accounts?: Array<{
    login: string;
    server: string;
    password: string;
  }>;
}

export interface LocalConfigBundleFile {
  schemaVersion: number;
  appName: string;
  exportedAt: string;
  exportedBy: string;
  storageKind: 'local_disk_snapshot' | 'portable_export';
  encryptionMode: 'server_key' | 'passphrase_aes256_gcm' | 'none';
  telegram?: {
    settings: StoredTelegramConfig;
    channels: StoredChannelConfig[];
  };
  ai_agent?: StoredAiAgentConfig;
  mt5_accounts?: StoredMt5AccountConfig[];
  global_protection?: {
    global_be_enabled: boolean;
    global_be_trigger_mode: 'pips' | 'percent';
    global_be_trigger_value: number;
    global_be_offset_pips: number;
    global_trailing_enabled: boolean;
    global_trailing_mode: 'pips' | 'percent';
    global_trailing_activation_mode: 'pips' | 'percent';
    global_trailing_activation_value: number;
    global_trailing_value: number;
    pending_expiry_enabled?: boolean;
    pending_expiry_value?: number;
    pending_expiry_unit?: 'minutes' | 'hours' | 'days';
    global_daily_drawdown_enabled?: boolean;
    global_daily_drawdown_percent?: number;
    global_daily_drawdown_action?: 'close_and_block' | 'block_only';
  };
  owner_account?: {
    id: number;
    matricule: string | null;
    name: string;
    email: string;
    phone: string;
    password_hash: string;
    role: string;
    active: number;
    subscription?: {
      profile_id: number | null;
      profile_name: string;
      matricule: string;
      max_master_accounts: number;
      max_client_accounts: number;
      duration_days: number;
      amount: number;
      currency: string;
      payment_method_id: number | null;
      payment_phone: string;
      payment_reference: string;
      payment_status: string;
      subscription_status: string;
      starts_at: string | null;
      expires_at: string | null;
      notes: string;
    } | null;
  };
  platform_saas?: StoredPlatformSaasConfig;
  secret_vault?: PassphraseEncryptedVault;
}

function getUserConfigFileName(ownerUserId: number): string {
  return `config_user_${Math.floor(ownerUserId)}.json`;
}

const PLATFORM_CONFIG_FILE_NAME = 'platform_global.json';

function collectUserTelegramBlock(ownerUserId: number, includeServerEnc: boolean) {
  const row = getOrCreateTelegramSettingsRow(ownerUserId);
  const channels = db
    .prepare('SELECT * FROM telegram_channels WHERE owner_user_id = ? ORDER BY id ASC')
    .all(ownerUserId) as Record<string, unknown>[];

  const settings: StoredTelegramConfig = {
    telegram_enabled: Boolean(row.telegram_enabled),
    bot_token_prefix: String(row.bot_token_prefix || ''),
    bot_username: String(row.bot_username || ''),
    personal_api_id: row.personal_api_id ? Number(row.personal_api_id) : null,
    personal_phone: String(row.personal_phone || ''),
    personal_username: String(row.personal_username || ''),
    personal_connected: Boolean(row.personal_connected),
    webhook_secret: String(row.webhook_secret || ''),
    global_execution_mode: String(row.global_execution_mode) === 'auto' ? 'auto' : 'manual',
    default_lot: Number(row.default_lot ?? 0.1),
    default_tp_mode:
      row.default_tp_mode === 'full_lot' || row.default_tp_mode === 'partial_close'
        ? row.default_tp_mode
        : 'split_lot',
    auto_tp_rr_ratio: Number(row.auto_tp_rr_ratio ?? 2.0),
    max_tp_count: Number(row.max_tp_count ?? 0),
    auto_close_pending_on_last_tp:
      row.auto_close_pending_on_last_tp === undefined || row.auto_close_pending_on_last_tp === null
        ? true
        : Boolean(Number(row.auto_close_pending_on_last_tp)),
    polling_interval_sec: Number(row.polling_interval_sec ?? 15),
    ...(includeServerEnc
      ? {
          server_secrets: {
            bot_token_enc: String(row.bot_token_enc || ''),
            personal_api_hash_enc: String(row.personal_api_hash_enc || ''),
            personal_session_enc: String(row.personal_session_enc || ''),
          },
        }
      : {}),
  };

  const mappedChannels: StoredChannelConfig[] = channels.map((ch) => {
    let targets: number[] = [];
    try {
      const parsed = JSON.parse(String(ch.target_account_ids || '[]'));
      if (Array.isArray(parsed)) targets = parsed.map(Number).filter(Number.isFinite);
    } catch {
      targets = [];
    }
    return {
      channel_identifier: String(ch.channel_identifier || ''),
      normalized_identifier: String(ch.normalized_identifier || ''),
      channel_type: String(ch.channel_type) === 'id' ? 'id' : 'username',
      label: String(ch.label || ''),
      source_mode: String(ch.source_mode || 'auto'),
      signal_content_mode: String(ch.signal_content_mode || 'both'),
      enabled: Boolean(ch.enabled),
      execution_mode: String(ch.execution_mode || 'inherit'),
      tp_mode: String(ch.tp_mode || 'inherit'),
      max_tp_count:
        ch.max_tp_count !== null && ch.max_tp_count !== undefined ? Number(ch.max_tp_count) : null,
      auto_close_pending_on_last_tp:
        ch.auto_close_pending_on_last_tp === 'enabled' || ch.auto_close_pending_on_last_tp === 'disabled'
          ? ch.auto_close_pending_on_last_tp
          : 'inherit',
      master_lot: ch.master_lot !== null && ch.master_lot !== undefined ? Number(ch.master_lot) : null,
      target_account_ids: targets,
    };
  });

  return { row, settings, channels: mappedChannels };
}

function collectUserAiAgentBlock(ownerUserId: number, includeServerEnc: boolean) {
  const row = getOrCreateTelegramSettingsRow(ownerUserId);
  const formats = db
    .prepare(
      `SELECT * FROM telegram_signal_formats
       WHERE owner_user_id = ? OR owner_user_id IS NULL
       ORDER BY use_count DESC, id ASC`
    )
    .all(ownerUserId) as Record<string, unknown>[];

  const visualRows = db
    .prepare(
      `SELECT ve.*, tc.normalized_identifier AS channel_normalized_identifier
       FROM telegram_visual_examples ve
       LEFT JOIN telegram_channels tc ON tc.id = ve.channel_id
       WHERE ve.owner_user_id = ? OR ve.owner_user_id IS NULL
       ORDER BY ve.use_count DESC, ve.id ASC`
    )
    .all(ownerUserId) as Record<string, unknown>[];

  const mediaDir = getTelegramMediaDir();
  const visualExamples = visualRows.map((v) => {
    const relPath = String(v.image_rel_path || '').trim();
    let imageBase64: string | undefined;
    if (!includeServerEnc && relPath) {
      try {
        const safeName = path.basename(relPath);
        const resolved = path.resolve(mediaDir, safeName);
        if (resolved.startsWith(mediaDir + path.sep) && fs.existsSync(resolved)) {
          const buf = fs.readFileSync(resolved);
          if (buf.length > 0 && buf.length <= 5 * 1024 * 1024) {
            imageBase64 = buf.toString('base64');
          }
        }
      } catch {
        imageBase64 = undefined;
      }
    }
    return {
      channel_normalized_identifier: v.channel_normalized_identifier
        ? String(v.channel_normalized_identifier)
        : undefined,
      image_kind: String(v.image_kind || 'chart'),
      image_sha256: String(v.image_sha256 || ''),
      ...(includeServerEnc && relPath ? { image_rel_path: relPath } : {}),
      ...(imageBase64 ? { image_base64: imageBase64 } : {}),
      caption_sample: String(v.caption_sample || ''),
      expected_json: String(v.expected_json || '{}'),
      visual_notes: String(v.visual_notes || ''),
      enabled: v.enabled === undefined ? true : Boolean(v.enabled),
      use_count: Number(v.use_count ?? 0),
      created_by_name: String(v.created_by_name || ''),
    };
  });

  const block: StoredAiAgentConfig = {
    parsing_priority: String(row.parsing_priority || 'regex_smart_then_byok'),
    byok_provider: String(row.byok_provider || 'gemini'),
    byok_key_prefix: String(row.byok_key_prefix || ''),
    byok_model: String(row.byok_model || ''),
    byok_base_url: String(row.byok_base_url || ''),
    ...(includeServerEnc
      ? {
          server_secrets: {
            byok_api_key_enc: String(row.byok_api_key_enc || ''),
          },
        }
      : {}),
    learned_formats: formats.map((f) => ({
      signature: String(f.signature || ''),
      template_preview: String(f.template_preview || ''),
      extraction_rules_json: String(f.extraction_rules_json || '{}'),
      sample_raw: String(f.sample_raw || ''),
      sample_symbol: String(f.sample_symbol || ''),
      sample_action: String(f.sample_action || ''),
      has_zone: Boolean(f.has_zone),
      tp_count: Number(f.tp_count ?? 0),
      enabled: f.enabled === undefined ? true : Boolean(f.enabled),
      source_type: String(f.source_type || 'auto_agent'),
      decision_note: String(f.decision_note || ''),
      use_count: Number(f.use_count ?? 1),
      created_by_name: String(f.created_by_name || ''),
    })),
    visual_examples: visualExamples,
  };

  return { row, block };
}

function collectUserMt5AccountsBlock(ownerUserId: number, includeServerEnc: boolean) {
  const rows = db
    .prepare('SELECT * FROM mt5_accounts WHERE owner_user_id = ? ORDER BY role DESC, id ASC')
    .all(ownerUserId) as Record<string, unknown>[];

  const mapped: StoredMt5AccountConfig[] = rows.map((a) => ({
    role: String(a.role) === 'master' ? 'master' : 'client',
    label: String(a.label || ''),
    login: String(a.login || ''),
    server: String(a.server || ''),
    currency: String(a.currency || 'USD'),
    leverage: Number(a.leverage ?? 100),
    copy_enabled: Boolean(a.copy_enabled),
    direct_copy_selected: Boolean(a.direct_copy_selected),
    telegram_enabled: a.telegram_enabled === undefined ? true : Boolean(a.telegram_enabled),
    lot_mode: String(a.lot_mode || 'proportional'),
    lot_value: Number(a.lot_value ?? 1.0),
    max_lot: Number(a.max_lot ?? 10.0),
    risk_basis: String(a.risk_basis || 'equity'),
    investor_risk_level: Number(a.investor_risk_level ?? 1.0),
    bridge_token_prefix: String(a.bridge_token_prefix || ''),
    bridge_token_validity_mode: String(a.bridge_token_validity_mode || 'unlimited'),
    bridge_token_validity_days:
      a.bridge_token_validity_days !== null && a.bridge_token_validity_days !== undefined
        ? Number(a.bridge_token_validity_days)
        : null,
    bridge_token_expires_at: a.bridge_token_expires_at ? String(a.bridge_token_expires_at) : null,
    is_simulated: Boolean(a.is_simulated),
    daily_profit_limit_enabled: Boolean(a.daily_profit_limit_enabled),
    daily_profit_limit_mode: String(a.daily_profit_limit_mode || 'amount') === 'percent' ? 'percent' : 'amount',
    daily_profit_limit_value: Number(a.daily_profit_limit_value ?? 0),
    daily_profit_limit_action:
      String(a.daily_profit_limit_action || 'close_and_block') === 'block_only'
        ? 'block_only'
        : 'close_and_block',
    daily_drawdown_mode:
      a.daily_drawdown_mode === 'manual' || a.daily_drawdown_mode === 'disabled'
        ? a.daily_drawdown_mode
        : a.daily_drawdown_mode === 'inherit_global'
          ? 'inherit_global'
          : Boolean(a.daily_drawdown_enabled) && Number(a.daily_drawdown_percent ?? 0) > 0
            ? 'manual'
            : 'inherit_global',
    daily_drawdown_enabled: Boolean(a.daily_drawdown_enabled),
    daily_drawdown_percent: Number(a.daily_drawdown_percent ?? 0),
    daily_drawdown_action:
      String(a.daily_drawdown_action || 'close_and_block') === 'block_only'
        ? 'block_only'
        : 'close_and_block',
    master_be_enabled: Boolean(a.master_be_enabled),
    master_be_trigger_mode: String(a.master_be_trigger_mode || 'pips') === 'percent' ? 'percent' : 'pips',
    master_be_trigger_value: Number(a.master_be_trigger_value ?? 20),
    master_be_offset_pips: Number(a.master_be_offset_pips ?? 2),
    master_trailing_enabled: Boolean(a.master_trailing_enabled),
    master_trailing_mode: String(a.master_trailing_mode || 'percent') === 'pips' ? 'pips' : 'percent',
    master_trailing_activation_mode:
      String(a.master_trailing_activation_mode || 'pips') === 'percent' ? 'percent' : 'pips',
    master_trailing_activation_value: Number(a.master_trailing_activation_value ?? 30),
    master_trailing_value: Number(a.master_trailing_value ?? 50),
    global_fallback_enabled:
      a.global_fallback_enabled === undefined ? true : Boolean(a.global_fallback_enabled),
    ...(includeServerEnc
      ? {
          server_secrets: {
            password_enc: String(a.password_enc || ''),
            bridge_token_hash: String(a.bridge_token_hash || ''),
          },
        }
      : {}),
  }));

  return { rows, accounts: mapped };
}

function collectPlatformSaasBlock(): StoredPlatformSaasConfig {
  const settings = getPlatformSettings();
  const profiles = db
    .prepare('SELECT * FROM subscription_profiles ORDER BY sort_order ASC, id ASC')
    .all() as Record<string, unknown>[];
  const methods = db
    .prepare('SELECT * FROM payment_methods ORDER BY sort_order ASC, id ASC')
    .all() as Record<string, unknown>[];

  return {
    platform_settings: {
      mobile_money_network: settings.mobile_money_network,
      mobile_money_number: settings.mobile_money_number,
      mobile_money_name: settings.mobile_money_name,
      payment_instructions: settings.payment_instructions,
    },
    subscription_profiles: profiles.map((p) => ({
      name: String(p.name || ''),
      description: String(p.description || ''),
      max_master_accounts: Number(p.max_master_accounts ?? 1),
      max_client_accounts: Number(p.max_client_accounts ?? 5),
      duration_days: Number(p.duration_days ?? 30),
      price: Number(p.price ?? 0),
      currency: String(p.currency || 'USD'),
      active: Boolean(p.active),
      sort_order: Number(p.sort_order ?? 0),
    })),
    payment_methods: methods.map((m) => ({
      type: String(m.type) === 'crypto' ? 'crypto' : 'mobile_money',
      provider_name: String(m.provider_name || ''),
      network_or_chain: String(m.network_or_chain || ''),
      account_number: String(m.account_number || ''),
      account_holder: String(m.account_holder || ''),
      instructions: String(m.instructions || ''),
      active: Boolean(m.active),
      sort_order: Number(m.sort_order ?? 0),
    })),
  };
}

export function syncLocalConfigSnapshot(
  ownerUserId: number,
  options?: { includePlatform?: boolean; checkpointWal?: boolean; actorName?: string }
): LocalConfigStatus {
  const nowIso = new Date().toISOString();
  const tg = collectUserTelegramBlock(ownerUserId, true);
  const ai = collectUserAiAgentBlock(ownerUserId, true);
  const mt5 = collectUserMt5AccountsBlock(ownerUserId, true);

  const ownerRow = db
    .prepare('SELECT id, matricule, name, email, phone, password_hash, role, active FROM users WHERE id = ? LIMIT 1')
    .get(ownerUserId) as
    | {
        id: number;
        matricule: string | null;
        name: string;
        email: string;
        phone: string;
        password_hash: string;
        role: string;
        active: number;
      }
    | undefined;
  const subRow = ownerRow
    ? (db
        .prepare(
          `SELECT profile_id, profile_name, matricule, max_master_accounts, max_client_accounts,
                  duration_days, amount, currency, payment_method_id, payment_phone, payment_reference,
                  payment_status, subscription_status, starts_at, expires_at, notes
           FROM subscriptions WHERE user_id = ? LIMIT 1`
        )
        .get(ownerUserId) as
        | {
            profile_id: number | null;
            profile_name: string;
            matricule: string;
            max_master_accounts: number;
            max_client_accounts: number;
            duration_days: number;
            amount: number;
            currency: string;
            payment_method_id: number | null;
            payment_phone: string;
            payment_reference: string;
            payment_status: string;
            subscription_status: string;
            starts_at: string | null;
            expires_at: string | null;
            notes: string;
          }
        | undefined)
    : undefined;

  const userSnapshot: LocalConfigBundleFile = {
    schemaVersion: LOCAL_CONFIG_SCHEMA_VERSION,
    appName: 'Account Manager',
    exportedAt: nowIso,
    exportedBy: options?.actorName || `user_${ownerUserId}`,
    storageKind: 'local_disk_snapshot',
    encryptionMode: 'server_key',
    telegram: {
      settings: tg.settings,
      channels: tg.channels,
    },
    ai_agent: ai.block,
    mt5_accounts: mt5.accounts,
    global_protection: getGlobalProtectionSettings(ownerUserId),
    ...(ownerRow
      ? {
          owner_account: {
            ...ownerRow,
            subscription: subRow || null,
          },
        }
      : {}),
  };

  const userFilePath = resolveSafeConfigFile(getUserConfigFileName(ownerUserId));
  writeJsonAtomic(userFilePath, userSnapshot);

  if (options?.includePlatform) {
    const platformSnapshot: LocalConfigBundleFile = {
      schemaVersion: LOCAL_CONFIG_SCHEMA_VERSION,
      appName: 'Account Manager',
      exportedAt: nowIso,
      exportedBy: options?.actorName || 'Super Admin',
      storageKind: 'local_disk_snapshot',
      encryptionMode: 'server_key',
      platform_saas: collectPlatformSaasBlock(),
    };
    const platformFilePath = resolveSafeConfigFile(PLATFORM_CONFIG_FILE_NAME);
    writeJsonAtomic(platformFilePath, platformSnapshot);
  }

  if (options?.checkpointWal !== false) {
    checkpointSqliteWal();
  }

  return getLocalConfigStatus(ownerUserId, Boolean(options?.includePlatform));
}

const syncTimers = new Map<number, ReturnType<typeof setTimeout>>();

export function scheduleLocalConfigSync(
  ownerUserId: number | null | undefined,
  options?: { includePlatform?: boolean; actorName?: string }
): void {
  if (!ownerUserId || !Number.isFinite(ownerUserId)) return;
  const existing = syncTimers.get(ownerUserId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    syncTimers.delete(ownerUserId);
    try {
      syncLocalConfigSnapshot(ownerUserId, {
        includePlatform: options?.includePlatform,
        checkpointWal: true,
        actorName: options?.actorName,
      });
    } catch (err) {
      console.error('Erreur synchronisation configuration locale JSON :', err);
    }
  }, 200);
  syncTimers.set(ownerUserId, timer);
}

export function autoRestoreSnapshotsIfEmpty(): number {
  let restoredUsers = 0;
  try {
    const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    if (userCount > 0) return 0;

    if (!fs.existsSync(LOCAL_CONFIG_DIR)) return 0;

    // 1. Restore platform SaaS profiles/settings first (for subscription FK integrity)
    const platformPath = resolveSafeConfigFile(PLATFORM_CONFIG_FILE_NAME);
    if (fs.existsSync(platformPath)) {
      try {
        const platBundle = JSON.parse(fs.readFileSync(platformPath, 'utf8')) as LocalConfigBundleFile;
        const saas = platBundle.platform_saas;
        if (saas) {
          if (saas.platform_settings) {
            const upsertSetting = db.prepare(
              'INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)'
            );
            upsertSetting.run(
              'mobile_money_network',
              String(saas.platform_settings.mobile_money_network || 'Mobile Money')
            );
            upsertSetting.run(
              'mobile_money_number',
              String(saas.platform_settings.mobile_money_number || '')
            );
            upsertSetting.run(
              'mobile_money_name',
              String(saas.platform_settings.mobile_money_name || '')
            );
            upsertSetting.run(
              'payment_instructions',
              String(saas.platform_settings.payment_instructions || '')
            );
          }
          if (Array.isArray(saas.subscription_profiles)) {
            for (const p of saas.subscription_profiles) {
              const exists = db
                .prepare('SELECT id FROM subscription_profiles WHERE name = ? LIMIT 1')
                .get(String(p.name)) as { id: number } | undefined;
              if (!exists) {
                db.prepare(
                  `INSERT INTO subscription_profiles (
                    name, description, max_master_accounts, max_client_accounts, duration_days, price, currency, active, sort_order
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
                ).run(
                  String(p.name),
                  String(p.description || ''),
                  Math.max(1, Number(p.max_master_accounts || 1)),
                  Math.max(1, Number(p.max_client_accounts || 5)),
                  Math.max(1, Number(p.duration_days || 30)),
                  Math.max(0, Number(p.price || 0)),
                  String(p.currency || 'USD'),
                  p.active === false ? 0 : 1,
                  Number(p.sort_order || 0)
                );
              }
            }
          }
          if (Array.isArray(saas.payment_methods)) {
            for (const pm of saas.payment_methods) {
              const exists = db
                .prepare('SELECT id FROM payment_methods WHERE provider_name = ? AND account_number = ? LIMIT 1')
                .get(String(pm.provider_name), String(pm.account_number)) as { id: number } | undefined;
              if (!exists) {
                db.prepare(
                  `INSERT INTO payment_methods (
                    type, provider_name, network_or_chain, account_number, account_holder, instructions, active, sort_order
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
                ).run(
                  pm.type === 'crypto' ? 'crypto' : 'mobile_money',
                  String(pm.provider_name),
                  String(pm.network_or_chain || ''),
                  String(pm.account_number),
                  String(pm.account_holder || ''),
                  String(pm.instructions || ''),
                  pm.active === false ? 0 : 1,
                  Number(pm.sort_order || 0)
                );
              }
            }
          }
        }
      } catch (err) {
        console.error('Erreur auto-restauration plateforme :', err);
      }
    }

    // 2. Restore owner accounts, subscriptions, MT5 accounts (exact bridge_token_hash), and protection settings
    const files = fs
      .readdirSync(LOCAL_CONFIG_DIR)
      .map((name) => {
        const m = /^config_user_(\d+)\.json$/.exec(name);
        return m ? { name, id: Number(m[1]) } : null;
      })
      .filter((x): x is { name: string; id: number } => Boolean(x))
      .sort((a, b) => a.id - b.id);

    for (const entry of files) {
      try {
        const filePath = resolveSafeConfigFile(entry.name);
        const bundle = JSON.parse(fs.readFileSync(filePath, 'utf8')) as LocalConfigBundleFile;
        const owner = bundle.owner_account;
        if (!owner || !owner.email || !owner.password_hash) continue;

        const safeRole = ['super_admin', 'master_trader', 'operator', 'viewer'].includes(owner.role)
          ? owner.role
          : 'master_trader';

        db.prepare(
          `INSERT OR IGNORE INTO users (id, matricule, name, email, phone, password_hash, role, active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          Number(owner.id || entry.id),
          owner.matricule || `AM-26-${String(owner.id || entry.id).padStart(4, '0')}`,
          String(owner.name || owner.email),
          String(owner.email).toLowerCase(),
          String(owner.phone || ''),
          String(owner.password_hash),
          safeRole,
          owner.active === 0 ? 0 : 1
        );

        const insertedUser = db
          .prepare('SELECT id, name, role FROM users WHERE id = ? LIMIT 1')
          .get(Number(owner.id || entry.id)) as { id: number; name: string; role: string } | undefined;
        if (!insertedUser) continue;

        if (owner.subscription && insertedUser.role === 'master_trader') {
          const s = owner.subscription;
          const validProfileId =
            s.profile_id &&
            (db
              .prepare('SELECT id FROM subscription_profiles WHERE id = ? LIMIT 1')
              .get(s.profile_id) as { id: number } | undefined)
              ? s.profile_id
              : (db.prepare('SELECT id FROM subscription_profiles ORDER BY id ASC LIMIT 1').get() as
                  | { id: number }
                  | undefined)?.id ?? null;
          const matricule = String(
            s.matricule || owner.matricule || `AM-26-${String(insertedUser.id).padStart(4, '0')}`
          );
          db.prepare(
            `INSERT OR IGNORE INTO subscriptions (
              user_id, profile_id, profile_name, matricule, max_master_accounts, max_client_accounts,
              duration_days, amount, currency, payment_method_id, payment_phone, payment_reference,
              payment_status, subscription_status, starts_at, expires_at, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            insertedUser.id,
            validProfileId,
            String(s.profile_name || 'Standard'),
            matricule,
            Math.max(1, Number(s.max_master_accounts || 1)),
            Math.max(1, Number(s.max_client_accounts || 5)),
            Math.max(1, Number(s.duration_days || 30)),
            Math.max(0, Number(s.amount || 0)),
            String(s.currency || 'USD'),
            s.payment_method_id ?? null,
            String(s.payment_phone || ''),
            String(s.payment_reference || ''),
            ['pending', 'paid', 'rejected'].includes(s.payment_status) ? s.payment_status : 'paid',
            ['pending_payment', 'active', 'expired', 'suspended'].includes(s.subscription_status)
              ? s.subscription_status
              : 'active',
            s.starts_at || null,
            s.expires_at || null,
            String(s.notes || '')
          );
        }

        importConfigBundle({
          ownerUserId: insertedUser.id,
          userName: insertedUser.name,
          userRole: insertedUser.role,
          bundle,
          modules: {
            telegram: Boolean(bundle.telegram),
            ai_agent: Boolean(bundle.ai_agent),
            mt5_accounts: Boolean(bundle.mt5_accounts && bundle.mt5_accounts.length > 0),
            platform_saas: false,
          },
          mergeMode: 'merge',
        });
        restoredUsers++;
      } catch (err) {
        console.error(`Erreur auto-restauration ${entry.name} :`, err);
      }
    }

    if (restoredUsers > 0) {
      console.log(
        `[Persistence] Auto-restauration effectuée : ${restoredUsers} espace(s) et jetons Bridge MT5 rétablis depuis ${LOCAL_CONFIG_DIR}.`
      );
    }
  } catch (err) {
    console.error('Erreur auto-restauration au démarrage :', err);
  }
  return restoredUsers;
}

export function initLocalConfigSnapshots(): void {
  try {
    const users = db
      .prepare("SELECT id, name, role FROM users WHERE active = 1 AND role IN ('super_admin', 'master_trader')")
      .all() as Array<{ id: number; name: string; role: string }>;

    for (const u of users) {
      syncLocalConfigSnapshot(u.id, {
        includePlatform: u.role === 'super_admin',
        checkpointWal: false,
        actorName: u.name,
      });
    }

    const platformPath = resolveSafeConfigFile(PLATFORM_CONFIG_FILE_NAME);
    if (!fs.existsSync(platformPath)) {
      writeJsonAtomic(platformPath, {
        schemaVersion: LOCAL_CONFIG_SCHEMA_VERSION,
        appName: 'Account Manager',
        exportedAt: new Date().toISOString(),
        exportedBy: 'Système',
        storageKind: 'local_disk_snapshot',
        encryptionMode: 'server_key',
        platform_saas: collectPlatformSaasBlock(),
      });
    }
  } catch (err) {
    console.error('Erreur initialisation snapshots locaux :', err);
  }
}

export function getLocalConfigStatus(ownerUserId: number, isSuperAdmin: boolean): LocalConfigStatus {
  const userFileName = getUserConfigFileName(ownerUserId);
  const userFilePath = resolveSafeConfigFile(userFileName);
  const platformFilePath = resolveSafeConfigFile(PLATFORM_CONFIG_FILE_NAME);

  const userExists = fs.existsSync(userFilePath);
  const platformExists = fs.existsSync(platformFilePath);

  let lastSavedAt: string | null = null;
  let fileSizeBytes = 0;

  if (userExists) {
    try {
      const stat = fs.statSync(userFilePath);
      fileSizeBytes = stat.size;
      const parsed = JSON.parse(fs.readFileSync(userFilePath, 'utf8')) as Partial<LocalConfigBundleFile>;
      lastSavedAt = parsed.exportedAt || stat.mtime.toISOString();
    } catch {
      lastSavedAt = null;
    }
  }

  const tgRow = getOrCreateTelegramSettingsRow(ownerUserId);
  const channelsCount = (
    db.prepare('SELECT COUNT(*) as c FROM telegram_channels WHERE owner_user_id = ?').get(ownerUserId) as {
      c: number;
    }
  ).c;
  const formatsCount = (
    db
      .prepare(
        'SELECT COUNT(*) as c FROM telegram_signal_formats WHERE owner_user_id = ? OR owner_user_id IS NULL'
      )
      .get(ownerUserId) as { c: number }
  ).c;
  const accountsCount = (
    db.prepare('SELECT COUNT(*) as c FROM mt5_accounts WHERE owner_user_id = ?').get(ownerUserId) as {
      c: number;
    }
  ).c;

  let profilesCount = 0;
  let methodsCount = 0;
  if (isSuperAdmin) {
    profilesCount = (
      db.prepare('SELECT COUNT(*) as c FROM subscription_profiles').get() as { c: number }
    ).c;
    methodsCount = (db.prepare('SELECT COUNT(*) as c FROM payment_methods').get() as { c: number }).c;
  }

  return {
    storageDir: 'data/local_config',
    userConfigFileName: userFileName,
    userConfigExists: userExists,
    platformConfigExists: platformExists,
    lastSavedAt,
    fileSizeBytes,
    counts: {
      telegram_channels: channelsCount,
      ai_formats: formatsCount,
      mt5_accounts: accountsCount,
      has_byok_key: Boolean(String(tgRow.byok_api_key_enc || '').trim()),
      has_bot_token: Boolean(String(tgRow.bot_token_enc || '').trim()),
      personal_connected: Boolean(tgRow.personal_connected),
      subscription_profiles: profilesCount,
      payment_methods: methodsCount,
    },
    autoSyncActive: true,
  };
}

export function exportPortableConfigBundle(params: {
  ownerUserId: number;
  userName: string;
  userRole: string;
  modules: LocalConfigModulesSelection;
  mode: 'passphrase' | 'none';
  passphrase?: string;
}): LocalConfigBundleFile {
  const { ownerUserId, userName, userRole, modules, mode, passphrase } = params;

  if (mode === 'passphrase' && (!passphrase || passphrase.length < 8)) {
    throw new Error('Le mot de passe de protection doit contenir au moins 8 caractères.');
  }

  const bundle: LocalConfigBundleFile = {
    schemaVersion: LOCAL_CONFIG_SCHEMA_VERSION,
    appName: 'Account Manager',
    exportedAt: new Date().toISOString(),
    exportedBy: userName,
    storageKind: 'portable_export',
    encryptionMode: mode === 'passphrase' ? 'passphrase_aes256_gcm' : 'none',
  };

  const secretPayload: PlaintextSecretVaultPayload = {};

  if (modules.telegram) {
    const tg = collectUserTelegramBlock(ownerUserId, false);
    bundle.telegram = {
      settings: tg.settings,
      channels: tg.channels,
    };
    if (mode === 'passphrase') {
      const botTok = tg.row.bot_token_enc ? decryptCredential(String(tg.row.bot_token_enc)) : null;
      const pHash = tg.row.personal_api_hash_enc
        ? decryptCredential(String(tg.row.personal_api_hash_enc))
        : null;
      const pSess = tg.row.personal_session_enc
        ? decryptCredential(String(tg.row.personal_session_enc))
        : null;
      if (botTok || pHash || pSess) {
        secretPayload.telegram = {
          ...(botTok ? { bot_token: botTok } : {}),
          ...(pHash ? { personal_api_hash: pHash } : {}),
          ...(pSess ? { personal_session: pSess } : {}),
        };
      }
    }
  }

  if (modules.ai_agent) {
    const ai = collectUserAiAgentBlock(ownerUserId, false);
    bundle.ai_agent = ai.block;
    if (mode === 'passphrase') {
      const byokKey = ai.row.byok_api_key_enc
        ? decryptCredential(String(ai.row.byok_api_key_enc))
        : null;
      if (byokKey) {
        secretPayload.ai_agent = { byok_api_key: byokKey };
      }
    }
  }

  if (modules.mt5_accounts) {
    const mt5 = collectUserMt5AccountsBlock(ownerUserId, false);
    bundle.mt5_accounts = mt5.accounts;
    bundle.global_protection = getGlobalProtectionSettings(ownerUserId);
    if (mode === 'passphrase') {
      const accountSecrets: Array<{ login: string; server: string; password: string }> = [];
      for (const r of mt5.rows) {
        const plainPass = r.password_enc ? decryptCredential(String(r.password_enc)) : null;
        if (plainPass) {
          accountSecrets.push({
            login: String(r.login || ''),
            server: String(r.server || ''),
            password: plainPass,
          });
        }
      }
      if (accountSecrets.length > 0) {
        secretPayload.mt5_accounts = accountSecrets;
      }
    }
  }

  if (modules.platform_saas && userRole === 'super_admin') {
    bundle.platform_saas = collectPlatformSaasBlock();
  }

  if (mode === 'passphrase' && passphrase) {
    bundle.secret_vault = encryptWithPassphrase(JSON.stringify(secretPayload), passphrase);
  }

  return bundle;
}

export function inspectPortableConfigBundle(rawInput: unknown): LocalConfigInspectResult {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new Error('Fichier JSON de configuration invalide.');
  }
  const obj = rawInput as Partial<LocalConfigBundleFile>;
  if (obj.schemaVersion !== LOCAL_CONFIG_SCHEMA_VERSION || obj.appName !== 'Account Manager') {
    throw new Error('Ce fichier n’est pas une sauvegarde Account Manager compatible (schéma v1 attendu).');
  }

  const hasVault = Boolean(
    obj.secret_vault &&
      obj.secret_vault.algorithm === 'scrypt-aes-256-gcm' &&
      obj.secret_vault.ciphertextHex
  );

  return {
    schemaVersion: obj.schemaVersion,
    exportedAt: String(obj.exportedAt || ''),
    exportedBy: String(obj.exportedBy || 'Inconnu'),
    appName: String(obj.appName || 'Account Manager'),
    encryptionMode: hasVault ? 'passphrase_aes256_gcm' : 'none',
    hasSecretVault: hasVault,
    modulesPresent: {
      telegram: Boolean(obj.telegram),
      ai_agent: Boolean(obj.ai_agent),
      mt5_accounts: Array.isArray(obj.mt5_accounts),
      platform_saas: Boolean(obj.platform_saas),
    },
    summary: {
      telegram_channels: Array.isArray(obj.telegram?.channels) ? obj.telegram!.channels.length : 0,
      ai_formats: Array.isArray(obj.ai_agent?.learned_formats) ? obj.ai_agent!.learned_formats.length : 0,
      mt5_accounts: Array.isArray(obj.mt5_accounts) ? obj.mt5_accounts.length : 0,
      subscription_profiles: Array.isArray(obj.platform_saas?.subscription_profiles)
        ? obj.platform_saas!.subscription_profiles.length
        : 0,
      payment_methods: Array.isArray(obj.platform_saas?.payment_methods)
        ? obj.platform_saas!.payment_methods.length
        : 0,
      has_telegram_settings: Boolean(obj.telegram?.settings),
      has_byok_config: Boolean(obj.ai_agent),
    },
  };
}

export function importConfigBundle(params: {
  ownerUserId: number;
  userName: string;
  userRole: string;
  bundle: unknown;
  modules: LocalConfigModulesSelection;
  mergeMode: 'merge' | 'replace';
  passphrase?: string;
  allowSkipSecrets?: boolean;
}): LocalConfigImportResult {
  const { ownerUserId, userName, userRole, bundle, modules, mergeMode, passphrase, allowSkipSecrets } =
    params;

  inspectPortableConfigBundle(bundle);
  const parsedBundle = bundle as LocalConfigBundleFile;

  const warnings: string[] = [];
  let plainSecrets: PlaintextSecretVaultPayload | null = null;
  let secretsRestored = false;

  if (parsedBundle.secret_vault) {
    if (passphrase && passphrase.trim().length > 0) {
      const jsonStr = decryptWithPassphrase(parsedBundle.secret_vault, passphrase);
      if (!jsonStr) {
        throw new Error('Mot de passe de déchiffrement incorrect ou fichier altéré.');
      }
      try {
        plainSecrets = JSON.parse(jsonStr) as PlaintextSecretVaultPayload;
        secretsRestored = true;
      } catch {
        throw new Error('Contenu du coffre chiffré illisible.');
      }
    } else if (allowSkipSecrets) {
      warnings.push(
        'Le fichier contient un coffre chiffré mais aucun mot de passe n’a été fourni : seuls les paramètres non sensibles ont été restaurés.'
      );
    } else {
      throw new Error(
        'Ce fichier contient des données sensibles chiffrées. Saisissez le mot de passe ou cochez « Ignorer les secrets ».'
      );
    }
  }

  let restoredTelegramSettings = false;
  let restoredChannels = 0;
  let restoredFormats = 0;
  let restoredMt5 = 0;
  let restoredPlatform = false;

  const isLocalSnapshot =
    parsedBundle.storageKind === 'local_disk_snapshot' && parsedBundle.encryptionMode === 'server_key';

  const runTx = db.transaction(() => {
    const tgRow = getOrCreateTelegramSettingsRow(ownerUserId);

    // 1. Restore Telegram Settings & Channels
    if (modules.telegram && parsedBundle.telegram) {
      const s = parsedBundle.telegram.settings;
      if (s) {
        let nextBotEnc = String(tgRow.bot_token_enc || '');
        let nextBotPrefix = String(tgRow.bot_token_prefix || '');
        let nextApiHashEnc = String(tgRow.personal_api_hash_enc || '');
        let nextSessEnc = String(tgRow.personal_session_enc || '');
        let nextPersonalConnected = Number(tgRow.personal_connected || 0);

        if (isLocalSnapshot && s.server_secrets) {
          if (s.server_secrets.bot_token_enc && decryptCredential(s.server_secrets.bot_token_enc)) {
            nextBotEnc = s.server_secrets.bot_token_enc;
            nextBotPrefix = s.bot_token_prefix || nextBotPrefix;
            secretsRestored = true;
          }
          if (
            s.server_secrets.personal_api_hash_enc &&
            decryptCredential(s.server_secrets.personal_api_hash_enc)
          ) {
            nextApiHashEnc = s.server_secrets.personal_api_hash_enc;
          }
          if (
            s.server_secrets.personal_session_enc &&
            decryptCredential(s.server_secrets.personal_session_enc)
          ) {
            nextSessEnc = s.server_secrets.personal_session_enc;
            nextPersonalConnected = s.personal_connected ? 1 : 0;
          }
        } else if (plainSecrets?.telegram) {
          if (plainSecrets.telegram.bot_token) {
            nextBotEnc = encryptCredential(plainSecrets.telegram.bot_token);
            nextBotPrefix = `${plainSecrets.telegram.bot_token.slice(0, 10)}••••`;
          }
          if (plainSecrets.telegram.personal_api_hash) {
            nextApiHashEnc = encryptCredential(plainSecrets.telegram.personal_api_hash);
          }
          if (plainSecrets.telegram.personal_session) {
            nextSessEnc = encryptCredential(plainSecrets.telegram.personal_session);
            nextPersonalConnected = s.personal_connected ? 1 : 0;
          }
        }

        const nextWebhookSecret =
          s.webhook_secret && s.webhook_secret.length >= 12
            ? s.webhook_secret
            : String(tgRow.webhook_secret || crypto.randomBytes(18).toString('hex'));

        db.prepare(
          `UPDATE telegram_settings
           SET telegram_enabled = ?, bot_token_enc = ?, bot_token_prefix = ?, bot_username = ?,
               personal_api_id = ?, personal_api_hash_enc = ?, personal_phone = ?,
               personal_session_enc = ?, personal_username = ?, personal_connected = ?,
               webhook_secret = ?, global_execution_mode = ?, default_lot = ?,
               default_tp_mode = ?, auto_tp_rr_ratio = ?, max_tp_count = ?, auto_close_pending_on_last_tp = ?, polling_interval_sec = ?,
               updated_at = datetime('now')
           WHERE owner_user_id = ?`
        ).run(
          s.telegram_enabled ? 1 : 0,
          nextBotEnc,
          nextBotPrefix,
          String(s.bot_username || ''),
          s.personal_api_id ? Number(s.personal_api_id) : null,
          nextApiHashEnc,
          String(s.personal_phone || ''),
          nextSessEnc,
          String(s.personal_username || ''),
          nextPersonalConnected,
          nextWebhookSecret,
          s.global_execution_mode === 'auto' ? 'auto' : 'manual',
          Math.max(0.01, Number(s.default_lot) || 0.1),
          s.default_tp_mode === 'full_lot' || s.default_tp_mode === 'partial_close'
            ? s.default_tp_mode
            : 'split_lot',
          Math.min(10, Math.max(0.5, Number(s.auto_tp_rr_ratio) || 2.0)),
          Math.min(20, Math.max(0, Math.floor(Number(s.max_tp_count) || 0))),
          s.auto_close_pending_on_last_tp === false ? 0 : 1,
          Math.min(300, Math.max(5, Math.round(Number(s.polling_interval_sec) || 15))),
          ownerUserId
        );
        restoredTelegramSettings = true;
      }

      if (Array.isArray(parsedBundle.telegram.channels)) {
        if (mergeMode === 'replace') {
          db.prepare('DELETE FROM telegram_channels WHERE owner_user_id = ?').run(ownerUserId);
        }
        const upsertChannel = db.prepare(`
          INSERT INTO telegram_channels (
            owner_user_id, channel_identifier, normalized_identifier, channel_type, label,
            source_mode, signal_content_mode, enabled, execution_mode, tp_mode,
            max_tp_count, auto_close_pending_on_last_tp, master_lot, target_account_ids
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(owner_user_id, normalized_identifier) DO UPDATE SET
            channel_identifier = excluded.channel_identifier,
            label = excluded.label,
            source_mode = excluded.source_mode,
            signal_content_mode = excluded.signal_content_mode,
            enabled = excluded.enabled,
            execution_mode = excluded.execution_mode,
            tp_mode = excluded.tp_mode,
            max_tp_count = excluded.max_tp_count,
            auto_close_pending_on_last_tp = excluded.auto_close_pending_on_last_tp,
            master_lot = excluded.master_lot,
            target_account_ids = excluded.target_account_ids
        `);

        for (const ch of parsedBundle.telegram.channels) {
          if (!ch.normalized_identifier) continue;
          upsertChannel.run(
            ownerUserId,
            String(ch.channel_identifier || ch.normalized_identifier),
            String(ch.normalized_identifier),
            ch.channel_type === 'id' ? 'id' : 'username',
            String(ch.label || ch.channel_identifier || ''),
            ['auto', 'public_web', 'bot_api', 'personal_account'].includes(ch.source_mode)
              ? ch.source_mode
              : 'auto',
            ['text', 'image', 'both'].includes(ch.signal_content_mode) ? ch.signal_content_mode : 'both',
            ch.enabled === false ? 0 : 1,
            ['inherit', 'auto', 'manual'].includes(ch.execution_mode) ? ch.execution_mode : 'inherit',
            ['inherit', 'split_lot', 'full_lot', 'partial_close'].includes(ch.tp_mode)
              ? ch.tp_mode
              : 'inherit',
            ch.max_tp_count !== null && ch.max_tp_count !== undefined
              ? Math.min(20, Math.max(0, Math.floor(Number(ch.max_tp_count))))
              : null,
            ch.auto_close_pending_on_last_tp === 'enabled' || ch.auto_close_pending_on_last_tp === 'disabled'
              ? ch.auto_close_pending_on_last_tp
              : 'inherit',
            ch.master_lot !== null && ch.master_lot !== undefined && Number(ch.master_lot) > 0
              ? Number(Number(ch.master_lot).toFixed(2))
              : null,
            JSON.stringify(Array.isArray(ch.target_account_ids) ? ch.target_account_ids : [])
          );
          restoredChannels++;
        }
      }
    }

    // 2. Restore AI Agent (BYOK + Learned Formats)
    if (modules.ai_agent && parsedBundle.ai_agent) {
      const ai = parsedBundle.ai_agent;
      const freshTgRow = getOrCreateTelegramSettingsRow(ownerUserId);

      let nextByokEnc = String(freshTgRow.byok_api_key_enc || '');
      let nextByokPrefix = String(freshTgRow.byok_key_prefix || '');

      if (isLocalSnapshot && ai.server_secrets?.byok_api_key_enc) {
        if (decryptCredential(ai.server_secrets.byok_api_key_enc)) {
          nextByokEnc = ai.server_secrets.byok_api_key_enc;
          nextByokPrefix = ai.byok_key_prefix || nextByokPrefix;
          secretsRestored = true;
        }
      } else if (plainSecrets?.ai_agent?.byok_api_key) {
        const cleanKey = plainSecrets.ai_agent.byok_api_key;
        nextByokEnc = encryptCredential(cleanKey);
        nextByokPrefix =
          cleanKey.length > 10
            ? `${cleanKey.slice(0, 6)}••••${cleanKey.slice(-4)}`
            : `${cleanKey.slice(0, 4)}••••`;
      }

      const validPriority = [
        'regex_smart_then_byok',
        'byok_then_regex',
        'regex_only',
        'byok_only',
      ].includes(ai.parsing_priority)
        ? ai.parsing_priority
        : 'regex_smart_then_byok';

      const validProvider = ['gemini', 'openai', 'groq', 'openrouter', 'openai_compatible'].includes(
        ai.byok_provider
      )
        ? ai.byok_provider
        : 'gemini';

      db.prepare(
        `UPDATE telegram_settings
         SET parsing_priority = ?, byok_provider = ?, byok_api_key_enc = ?,
             byok_key_prefix = ?, byok_model = ?, byok_base_url = ?,
             ai_provider = ?, updated_at = datetime('now')
         WHERE owner_user_id = ?`
      ).run(
        validPriority,
        validProvider,
        nextByokEnc,
        nextByokPrefix,
        String(ai.byok_model || '').slice(0, 120),
        String(ai.byok_base_url || '').slice(0, 240),
        validPriority === 'byok_only' || validPriority === 'byok_then_regex' ? 'gemini' : 'local_parser',
        ownerUserId
      );

      if (Array.isArray(ai.learned_formats)) {
        const upsertFormat = db.prepare(`
          INSERT INTO telegram_signal_formats (
            owner_user_id, created_by_name, signature, template_preview, extraction_rules_json,
            sample_raw, sample_symbol, sample_action, has_zone, tp_count,
            enabled, source_type, decision_note, use_count, last_used_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(signature) DO UPDATE SET
            template_preview = excluded.template_preview,
            extraction_rules_json = excluded.extraction_rules_json,
            sample_raw = excluded.sample_raw,
            sample_symbol = excluded.sample_symbol,
            sample_action = excluded.sample_action,
            has_zone = excluded.has_zone,
            tp_count = excluded.tp_count,
            enabled = excluded.enabled,
            source_type = excluded.source_type,
            decision_note = excluded.decision_note,
            use_count = MAX(telegram_signal_formats.use_count, excluded.use_count),
            last_used_at = datetime('now')
        `);

        for (const fmt of ai.learned_formats) {
          if (!fmt.signature || !fmt.template_preview) continue;
          upsertFormat.run(
            ownerUserId,
            String(fmt.created_by_name || userName),
            String(fmt.signature),
            String(fmt.template_preview),
            String(fmt.extraction_rules_json || '{}'),
            String(fmt.sample_raw || ''),
            String(fmt.sample_symbol || ''),
            String(fmt.sample_action || ''),
            fmt.has_zone ? 1 : 0,
            Math.max(0, Number(fmt.tp_count || 0)),
            fmt.enabled === false ? 0 : 1,
            String(fmt.source_type || 'auto_agent'),
            String(fmt.decision_note || ''),
            Math.max(1, Number(fmt.use_count || 1))
          );
          restoredFormats++;
        }
      }

      if (Array.isArray(ai.visual_examples)) {
        const mediaDir = getTelegramMediaDir();
        for (const ve of ai.visual_examples) {
          if (!ve.image_sha256) continue;
          let targetChannelId: number | null = null;
          if (ve.channel_normalized_identifier) {
            const chRow = db
              .prepare(
                'SELECT id FROM telegram_channels WHERE owner_user_id = ? AND normalized_identifier = ? LIMIT 1'
              )
              .get(ownerUserId, String(ve.channel_normalized_identifier)) as { id: number } | undefined;
            if (chRow) targetChannelId = Number(chRow.id);
          }

          let relPath = ve.image_rel_path ? path.basename(String(ve.image_rel_path)) : '';
          if (relPath) {
            const resolved = path.resolve(mediaDir, relPath);
            if (!resolved.startsWith(mediaDir + path.sep) || !fs.existsSync(resolved)) {
              relPath = '';
            }
          }
          if (!relPath && ve.image_base64) {
            try {
              const buf = Buffer.from(String(ve.image_base64), 'base64');
              if (buf.length > 0 && buf.length <= 5 * 1024 * 1024) {
                const fileName = `tg_vis_${ownerUserId}_${crypto.randomBytes(8).toString('hex')}.jpg`;
                const resolved = path.resolve(mediaDir, fileName);
                if (resolved.startsWith(mediaDir + path.sep)) {
                  fs.writeFileSync(resolved, buf);
                  relPath = fileName;
                }
              }
            } catch {
              relPath = '';
            }
          }
          if (!relPath) continue;

          const existingVe = db
            .prepare(
              'SELECT id FROM telegram_visual_examples WHERE owner_user_id = ? AND image_sha256 = ? AND COALESCE(channel_id, 0) = COALESCE(?, 0) LIMIT 1'
            )
            .get(ownerUserId, String(ve.image_sha256), targetChannelId) as { id: number } | undefined;

          const validKind = ['chart', 'text_card', 'non_signal'].includes(ve.image_kind)
            ? ve.image_kind
            : 'chart';

          if (existingVe) {
            db.prepare(
              `UPDATE telegram_visual_examples
               SET image_kind = ?, image_rel_path = ?, caption_sample = ?, expected_json = ?,
                   visual_notes = ?, enabled = ?, use_count = MAX(use_count, ?), updated_at = datetime('now')
               WHERE id = ?`
            ).run(
              validKind,
              relPath,
              String(ve.caption_sample || ''),
              String(ve.expected_json || '{}'),
              String(ve.visual_notes || ''),
              ve.enabled === false ? 0 : 1,
              Math.max(0, Number(ve.use_count || 0)),
              existingVe.id
            );
          } else {
            db.prepare(
              `INSERT INTO telegram_visual_examples (
                owner_user_id, created_by_name, channel_id, image_kind, image_sha256, image_rel_path,
                caption_sample, expected_json, visual_notes, enabled, use_count
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).run(
              ownerUserId,
              String(ve.created_by_name || userName),
              targetChannelId,
              validKind,
              String(ve.image_sha256),
              relPath,
              String(ve.caption_sample || ''),
              String(ve.expected_json || '{}'),
              String(ve.visual_notes || ''),
              ve.enabled === false ? 0 : 1,
              Math.max(0, Number(ve.use_count || 0))
            );
          }
        }
      }
    }

    // 3. Restore MT5 Accounts
    if (modules.mt5_accounts && Array.isArray(parsedBundle.mt5_accounts)) {
      const sub = userRole === 'master_trader' ? syncAndGetUserSubscription(ownerUserId) : null;
      let currentMasters = (
        db
          .prepare("SELECT COUNT(*) as c FROM mt5_accounts WHERE owner_user_id = ? AND role = 'master'")
          .get(ownerUserId) as { c: number }
      ).c;
      let currentClients = (
        db
          .prepare("SELECT COUNT(*) as c FROM mt5_accounts WHERE owner_user_id = ? AND role = 'client'")
          .get(ownerUserId) as { c: number }
      ).c;

      for (const acc of parsedBundle.mt5_accounts) {
        if (!acc.login || !acc.server) continue;
        const role: 'master' | 'client' = acc.role === 'master' ? 'master' : 'client';
        const existingAcc = db
          .prepare(
            'SELECT * FROM mt5_accounts WHERE owner_user_id = ? AND login = ? AND server = ? LIMIT 1'
          )
          .get(ownerUserId, String(acc.login), String(acc.server)) as Record<string, unknown> | undefined;

        const vaultPass = plainSecrets?.mt5_accounts?.find(
          (s) => s.login === acc.login && s.server === acc.server
        )?.password;

        let nextPassEnc: string | null = null;
        if (isLocalSnapshot && acc.server_secrets?.password_enc) {
          if (decryptCredential(acc.server_secrets.password_enc)) {
            nextPassEnc = acc.server_secrets.password_enc;
            secretsRestored = true;
          }
        } else if (vaultPass) {
          nextPassEnc = encryptCredential(vaultPass);
        }

        const dailyLimitEnabled = acc.daily_profit_limit_enabled ? 1 : 0;
        const dailyLimitMode = acc.daily_profit_limit_mode === 'percent' ? 'percent' : 'amount';
        const dailyLimitValue = Math.max(0, Number(acc.daily_profit_limit_value ?? 0));
        const dailyLimitAction = acc.daily_profit_limit_action === 'block_only' ? 'block_only' : 'close_and_block';
        const ddMode: 'inherit_global' | 'manual' | 'disabled' =
          acc.daily_drawdown_mode === 'manual' ||
          acc.daily_drawdown_mode === 'disabled' ||
          acc.daily_drawdown_mode === 'inherit_global'
            ? acc.daily_drawdown_mode
            : Boolean(acc.daily_drawdown_enabled) && Number(acc.daily_drawdown_percent ?? 0) > 0
              ? 'manual'
              : 'inherit_global';
        const ddEnabled = ddMode === 'manual' ? 1 : 0;
        const ddPercent =
          ddMode === 'manual' ? Math.max(0, Math.min(100, Number(acc.daily_drawdown_percent ?? 0))) : 0;
        const ddAction = acc.daily_drawdown_action === 'block_only' ? 'block_only' : 'close_and_block';
        const beEnabled = acc.master_be_enabled ? 1 : 0;
        const beTriggerMode = acc.master_be_trigger_mode === 'percent' ? 'percent' : 'pips';
        const beTriggerValue = Math.max(0, Number(acc.master_be_trigger_value ?? 20));
        const beOffsetPips = Number.isFinite(Number(acc.master_be_offset_pips))
          ? Number(acc.master_be_offset_pips)
          : 2;
        const trailingEnabled = acc.master_trailing_enabled ? 1 : 0;
        const trailingMode = acc.master_trailing_mode === 'pips' ? 'pips' : 'percent';
        const trailingActMode = acc.master_trailing_activation_mode === 'percent' ? 'percent' : 'pips';
        const trailingActValue = Math.max(0, Number(acc.master_trailing_activation_value ?? 30));
        const trailingValue = Math.max(0.1, Number(acc.master_trailing_value ?? 50));
        const globalFallbackEnabled =
          role === 'client' ? (acc.global_fallback_enabled === false ? 0 : 1) : 1;

        if (existingAcc) {
          db.prepare(
            `UPDATE mt5_accounts
             SET role = ?, label = ?, currency = ?, leverage = ?, copy_enabled = ?,
                 direct_copy_selected = ?, telegram_enabled = ?, lot_mode = ?, lot_value = ?,
                 max_lot = ?, risk_basis = ?, investor_risk_level = ?,
                 password_enc = COALESCE(?, password_enc),
                 bridge_token_validity_mode = ?, bridge_token_validity_days = ?, bridge_token_expires_at = ?,
                 daily_profit_limit_enabled = ?, daily_profit_limit_mode = ?, daily_profit_limit_value = ?, daily_profit_limit_action = ?,
                 daily_drawdown_mode = ?, daily_drawdown_enabled = ?, daily_drawdown_percent = ?, daily_drawdown_action = ?,
                 master_be_enabled = ?, master_be_trigger_mode = ?, master_be_trigger_value = ?, master_be_offset_pips = ?,
                 master_trailing_enabled = ?, master_trailing_mode = ?, master_trailing_activation_mode = ?, master_trailing_activation_value = ?, master_trailing_value = ?,
                 global_fallback_enabled = ?
             WHERE id = ?`
          ).run(
            role,
            String(acc.label || acc.login),
            String(acc.currency || 'USD'),
            Math.max(1, Number(acc.leverage || 100)),
            acc.copy_enabled === false ? 0 : 1,
            acc.direct_copy_selected === false ? 0 : 1,
            acc.telegram_enabled === false ? 0 : 1,
            ['fixed', 'multiplier', 'risk_percent', 'proportional'].includes(acc.lot_mode)
              ? acc.lot_mode
              : 'proportional',
            Math.max(0.01, Number(acc.lot_value || 1.0)),
            Math.max(0.01, Number(acc.max_lot || 10.0)),
            acc.risk_basis === 'balance' ? 'balance' : 'equity',
            Math.min(5, Math.max(0.1, Number(acc.investor_risk_level || 1.0))),
            nextPassEnc,
            ['unlimited', 'days', 'date'].includes(acc.bridge_token_validity_mode)
              ? acc.bridge_token_validity_mode
              : 'unlimited',
            acc.bridge_token_validity_days ?? null,
            acc.bridge_token_expires_at ?? null,
            dailyLimitEnabled,
            dailyLimitMode,
            dailyLimitValue,
            dailyLimitAction,
            ddMode,
            ddEnabled,
            ddPercent,
            ddAction,
            beEnabled,
            beTriggerMode,
            beTriggerValue,
            beOffsetPips,
            trailingEnabled,
            trailingMode,
            trailingActMode,
            trailingActValue,
            trailingValue,
            globalFallbackEnabled,
            Number(existingAcc.id)
          );
          restoredMt5++;
        } else {
          if (sub) {
            if (role === 'master' && currentMasters >= sub.max_master_accounts) {
              warnings.push(
                `Compte Maître ${acc.login} ignoré : quota abonnement (${sub.max_master_accounts}) atteint.`
              );
              continue;
            }
            if (role === 'client' && currentClients >= sub.max_client_accounts) {
              warnings.push(
                `Compte Client ${acc.login} ignoré : quota abonnement (${sub.max_client_accounts}) atteint.`
              );
              continue;
            }
          }

          let tokenHash = '';
          let tokenPrefix = '';
          if (isValidSha256Hex(acc.server_secrets?.bridge_token_hash)) {
            tokenHash = acc.server_secrets.bridge_token_hash.trim().toLowerCase();
            tokenPrefix = acc.bridge_token_prefix || 'am_restored••••';
          } else {
            const gen = generateOpaqueToken(role === 'master' ? 'mt5m' : 'mt5c');
            tokenHash = hashBridgeToken(gen.token);
            tokenPrefix = `${gen.token.slice(0, 12)}••••`;
          }

          const fallbackPassEnc = nextPassEnc || encryptCredential('A_DEFINIR_MT5');
          if (!nextPassEnc) {
            warnings.push(
              `Mot de passe MT5 non inclus pour ${acc.login} (${acc.server}) : veuillez le mettre à jour dans Comptes MT5.`
            );
          }

          db.prepare(
            `INSERT INTO mt5_accounts (
              owner_user_id, role, label, login, password_enc, server, currency,
              balance, equity, margin_free, leverage, open_positions, pending_orders,
              mt5_open, balance_synced, copy_enabled, direct_copy_selected, telegram_enabled,
              lot_mode, lot_value, max_lot, risk_basis, investor_risk_level,
              bridge_token_hash, bridge_token_prefix,
              bridge_token_validity_mode, bridge_token_validity_days, bridge_token_expires_at,
              is_simulated,
              daily_profit_limit_enabled, daily_profit_limit_mode, daily_profit_limit_value, daily_profit_limit_action,
              daily_drawdown_mode, daily_drawdown_enabled, daily_drawdown_percent, daily_drawdown_action,
              master_be_enabled, master_be_trigger_mode, master_be_trigger_value, master_be_offset_pips,
              master_trailing_enabled, master_trailing_mode, master_trailing_activation_mode, master_trailing_activation_value, master_trailing_value,
              global_fallback_enabled,
              last_heartbeat_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, 0, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          ).run(
            ownerUserId,
            role,
            String(acc.label || acc.login),
            String(acc.login),
            fallbackPassEnc,
            String(acc.server),
            String(acc.currency || 'USD'),
            Math.max(1, Number(acc.leverage || 100)),
            acc.copy_enabled === false ? 0 : 1,
            acc.direct_copy_selected === false ? 0 : 1,
            acc.telegram_enabled === false ? 0 : 1,
            ['fixed', 'multiplier', 'risk_percent', 'proportional'].includes(acc.lot_mode)
              ? acc.lot_mode
              : 'proportional',
            Math.max(0.01, Number(acc.lot_value || 1.0)),
            Math.max(0.01, Number(acc.max_lot || 10.0)),
            acc.risk_basis === 'balance' ? 'balance' : 'equity',
            Math.min(5, Math.max(0.1, Number(acc.investor_risk_level || 1.0))),
            tokenHash,
            tokenPrefix,
            ['unlimited', 'days', 'date'].includes(acc.bridge_token_validity_mode)
              ? acc.bridge_token_validity_mode
              : 'unlimited',
            acc.bridge_token_validity_days ?? null,
            acc.bridge_token_expires_at ?? null,
            acc.is_simulated ? 1 : 0,
            dailyLimitEnabled,
            dailyLimitMode,
            dailyLimitValue,
            dailyLimitAction,
            ddMode,
            ddEnabled,
            ddPercent,
            ddAction,
            beEnabled,
            beTriggerMode,
            beTriggerValue,
            beOffsetPips,
            trailingEnabled,
            trailingMode,
            trailingActMode,
            trailingActValue,
            trailingValue,
            globalFallbackEnabled
          );

          if (role === 'master') currentMasters++;
          else currentClients++;
          restoredMt5++;
        }
      }
      if (parsedBundle.global_protection) {
        saveGlobalProtectionSettings(ownerUserId, parsedBundle.global_protection);
      }
    }

    // 4. Restore Platform SaaS Settings (Super Admin Only)
    if (modules.platform_saas && parsedBundle.platform_saas) {
      if (userRole !== 'super_admin') {
        warnings.push('Bloc Plateforme SaaS ignoré (réservé au Super Admin).');
      } else {
        const ps = parsedBundle.platform_saas;
        if (ps.platform_settings) {
          const upsertSetting = db.prepare('INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)');
          upsertSetting.run('mobile_money_network', String(ps.platform_settings.mobile_money_network || ''));
          upsertSetting.run('mobile_money_number', String(ps.platform_settings.mobile_money_number || ''));
          upsertSetting.run('mobile_money_name', String(ps.platform_settings.mobile_money_name || ''));
          upsertSetting.run('payment_instructions', String(ps.platform_settings.payment_instructions || ''));
        }

        if (Array.isArray(ps.subscription_profiles)) {
          for (const prof of ps.subscription_profiles) {
            if (!prof.name) continue;
            const existingProf = db
              .prepare('SELECT id FROM subscription_profiles WHERE name = ? LIMIT 1')
              .get(prof.name) as { id: number } | undefined;
            if (existingProf) {
              db.prepare(
                `UPDATE subscription_profiles
                 SET description = ?, max_master_accounts = ?, max_client_accounts = ?,
                     duration_days = ?, price = ?, currency = ?, active = ?, sort_order = ?
                 WHERE id = ?`
              ).run(
                String(prof.description || ''),
                Math.max(1, Number(prof.max_master_accounts || 1)),
                Math.max(1, Number(prof.max_client_accounts || 5)),
                Math.max(1, Number(prof.duration_days || 30)),
                Math.max(0, Number(prof.price || 0)),
                String(prof.currency || 'USD'),
                prof.active === false ? 0 : 1,
                Number(prof.sort_order || 0),
                existingProf.id
              );
            } else {
              db.prepare(
                `INSERT INTO subscription_profiles (
                  name, description, max_master_accounts, max_client_accounts,
                  duration_days, price, currency, active, sort_order
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
              ).run(
                String(prof.name),
                String(prof.description || ''),
                Math.max(1, Number(prof.max_master_accounts || 1)),
                Math.max(1, Number(prof.max_client_accounts || 5)),
                Math.max(1, Number(prof.duration_days || 30)),
                Math.max(0, Number(prof.price || 0)),
                String(prof.currency || 'USD'),
                prof.active === false ? 0 : 1,
                Number(prof.sort_order || 0)
              );
            }
          }
        }

        if (Array.isArray(ps.payment_methods)) {
          for (const pm of ps.payment_methods) {
            if (!pm.provider_name || !pm.account_number) continue;
            const existingPm = db
              .prepare('SELECT id FROM payment_methods WHERE provider_name = ? AND account_number = ? LIMIT 1')
              .get(pm.provider_name, pm.account_number) as { id: number } | undefined;
            if (existingPm) {
              db.prepare(
                `UPDATE payment_methods
                 SET type = ?, network_or_chain = ?, account_holder = ?, instructions = ?, active = ?, sort_order = ?
                 WHERE id = ?`
              ).run(
                pm.type === 'crypto' ? 'crypto' : 'mobile_money',
                String(pm.network_or_chain || ''),
                String(pm.account_holder || ''),
                String(pm.instructions || ''),
                pm.active === false ? 0 : 1,
                Number(pm.sort_order || 0),
                existingPm.id
              );
            } else {
              db.prepare(
                `INSERT INTO payment_methods (
                  type, provider_name, network_or_chain, account_number, account_holder, instructions, active, sort_order
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
              ).run(
                pm.type === 'crypto' ? 'crypto' : 'mobile_money',
                String(pm.provider_name),
                String(pm.network_or_chain || ''),
                String(pm.account_number),
                String(pm.account_holder || ''),
                String(pm.instructions || ''),
                pm.active === false ? 0 : 1,
                Number(pm.sort_order || 0)
              );
            }
          }
        }
        restoredPlatform = true;
      }
    }
  });

  runTx();
  syncLocalConfigSnapshot(ownerUserId, {
    includePlatform: userRole === 'super_admin',
    checkpointWal: true,
    actorName: userName,
  });

  return {
    ok: true,
    restored: {
      telegram_settings: restoredTelegramSettings,
      telegram_channels: restoredChannels,
      ai_formats: restoredFormats,
      mt5_accounts: restoredMt5,
      platform_saas: restoredPlatform,
      secrets_restored: secretsRestored,
    },
    warnings,
  };
}

export function restoreFromLocalDiskSnapshot(params: {
  ownerUserId: number;
  userName: string;
  userRole: string;
  modules: LocalConfigModulesSelection;
  mergeMode: 'merge' | 'replace';
}): LocalConfigImportResult {
  const { ownerUserId, userName, userRole, modules, mergeMode } = params;
  const userFilePath = resolveSafeConfigFile(getUserConfigFileName(ownerUserId));
  if (!fs.existsSync(userFilePath)) {
    throw new Error('Aucun fichier de configuration local trouvé pour ce compte.');
  }
  const userBundle = JSON.parse(fs.readFileSync(userFilePath, 'utf8')) as LocalConfigBundleFile;

  if (modules.platform_saas && userRole === 'super_admin') {
    const platformPath = resolveSafeConfigFile(PLATFORM_CONFIG_FILE_NAME);
    if (fs.existsSync(platformPath)) {
      const platBundle = JSON.parse(fs.readFileSync(platformPath, 'utf8')) as LocalConfigBundleFile;
      if (platBundle.platform_saas) {
        userBundle.platform_saas = platBundle.platform_saas;
      }
    }
  }

  return importConfigBundle({
    ownerUserId,
    userName,
    userRole,
    bundle: userBundle,
    modules,
    mergeMode,
  });
}
