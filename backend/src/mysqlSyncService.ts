import crypto from 'crypto';
import mysql from 'mysql2/promise';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { db } from './db.ts';
import type { MysqlSyncStatus, MysqlSyncTableStat } from './types.ts';

/**
 * Strict allowlist of synchronized tables in dependency order (parents before children).
 * Excluded intentionally:
 *  - platform_secrets: server-local encryption keys stay on the host / env
 *  - sessions: node-local auth session tokens
 *  - app_migrations: engine-specific migration ledger
 */
export const SYNCED_TABLES = [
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
] as const;

export type SyncedTableName = (typeof SYNCED_TABLES)[number];

const SYNCED_TABLE_SET = new Set<string>(SYNCED_TABLES);

const INDEXED_VARCHAR_COLUMNS = new Set<string>([
  'key',
  'sync_uid',
  'matricule',
  'email',
  'phone',
  'role',
  'login',
  'server',
  'currency',
  'payment_status',
  'subscription_status',
  'payment_method_type',
  'bridge_token_hash',
  'bridge_token_prefix',
  'bridge_token_validity_mode',
  'daily_profit_limit_mode',
  'daily_profit_limit_action',
  'daily_drawdown_mode',
  'daily_drawdown_action',
  'daily_tracking_date',
  'daily_limit_locked_date',
  'daily_lock_bypass_date',
  'daily_drawdown_locked_date',
  'daily_drawdown_bypass_date',
  'master_be_trigger_mode',
  'master_trailing_mode',
  'master_trailing_activation_mode',
  'symbol',
  'order_type',
  'ticket',
  'status',
  'pending_action',
  'tp_mode',
  'tp_label',
  'type',
  'provider_name',
  'network_or_chain',
  'account_number',
  'category',
  'version',
  'pending_expiry_unit',
  'global_daily_drawdown_action',
  'global_be_trigger_mode',
  'global_trailing_mode',
  'global_trailing_activation_mode',
  'source_mode',
  'channel_key',
  'chat_id',
  'username',
  'table_name',
  'updated_at',
  'created_at',
  'deleted_at',
  'opened_at',
  'closed_at',
  'last_heartbeat_at',
  'starts_at',
  'expires_at',
  'validated_at',
  'completed_at',
  'timestamp',
]);

export interface MysqlEnvConfig {
  driver: 'sqlite' | 'mysql';
  configured: boolean;
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: boolean;
  autoSyncEnabled: boolean;
  intervalSec: number;
}

export function getMysqlEnvConfig(): MysqlEnvConfig {
  const driverRaw = (process.env.DB_DRIVER || 'sqlite').trim().toLowerCase();
  const driver: 'sqlite' | 'mysql' = driverRaw === 'mysql' ? 'mysql' : 'sqlite';
  const host = (process.env.MYSQL_HOST || '').trim();
  const portNum = Number.parseInt((process.env.MYSQL_PORT || '3306').trim(), 10);
  const port = Number.isFinite(portNum) && portNum > 0 && portNum <= 65535 ? portNum : 3306;
  const database = (process.env.MYSQL_DATABASE || '').trim();
  const user = (process.env.MYSQL_USER || '').trim();
  const password = process.env.MYSQL_PASSWORD || '';
  const ssl = ['1', 'true', 'yes', 'require'].includes(
    (process.env.MYSQL_SSL || '').trim().toLowerCase()
  );
  const autoSyncEnabled = ['1', 'true', 'yes'].includes(
    (process.env.MYSQL_SYNC_ENABLED || '').trim().toLowerCase()
  );
  const rawInterval = Number.parseInt((process.env.MYSQL_SYNC_INTERVAL_SEC || '30').trim(), 10);
  const intervalSec =
    Number.isFinite(rawInterval) && rawInterval >= 10 ? Math.min(3600, rawInterval) : 30;
  const configured = Boolean(host && database && user);
  return {
    driver,
    configured,
    host,
    port,
    database,
    user,
    password,
    ssl,
    autoSyncEnabled,
    intervalSec,
  };
}

function sanitizeDbError(err: unknown): string {
  const cfg = getMysqlEnvConfig();
  let msg = err instanceof Error ? err.message : String(err);
  if (cfg.password) {
    msg = msg.split(cfg.password).join('***');
  }
  msg = msg.replace(/mysql:\/\/[^@\s]+@/gi, 'mysql://***@');
  return msg.slice(0, 320);
}

interface SqliteColumnInfo {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

function getSqliteTableColumns(tableName: string): SqliteColumnInfo[] {
  if (!SYNCED_TABLE_SET.has(tableName) && tableName !== 'sync_tombstones') {
    throw new Error(`Table non autorisée : ${tableName}`);
  }
  return db.prepare(`PRAGMA table_info(${tableName})`).all() as SqliteColumnInfo[];
}

function getPrimaryKeyColumn(tableName: string): 'key' | 'owner_user_id' | 'id' {
  if (tableName === 'platform_settings') return 'key';
  if (tableName === 'telegram_settings' || tableName === 'user_protection_settings') {
    return 'owner_user_id';
  }
  return 'id';
}

function mapSqliteTypeToMysql(col: SqliteColumnInfo, tableName: string): string {
  const rawType = (col.type || 'TEXT').toUpperCase();
  const isPk = col.pk === 1;

  if (tableName === 'platform_settings' && col.name === 'key') {
    return 'VARCHAR(191) NOT NULL';
  }
  if (
    (tableName === 'telegram_settings' || tableName === 'user_protection_settings') &&
    col.name === 'owner_user_id'
  ) {
    return 'BIGINT NOT NULL';
  }
  if (isPk && rawType.includes('INT')) {
    return 'BIGINT NOT NULL AUTO_INCREMENT';
  }
  if (rawType.includes('INT')) {
    return col.notnull ? 'BIGINT NOT NULL' : 'BIGINT NULL';
  }
  if (rawType.includes('REAL') || rawType.includes('DOUBLE') || rawType.includes('FLOAT')) {
    return col.notnull ? 'DOUBLE NOT NULL' : 'DOUBLE NULL';
  }
  if (rawType.includes('BLOB')) {
    return col.notnull ? 'LONGBLOB NOT NULL' : 'LONGBLOB NULL';
  }
  if (
    col.name === 'sync_uid' ||
    INDEXED_VARCHAR_COLUMNS.has(col.name)
  ) {
    const len = col.name === 'bridge_token_hash' || col.name === 'sync_uid' ? 191 : 191;
    return col.notnull ? `VARCHAR(${len}) NOT NULL` : `VARCHAR(${len}) NULL`;
  }
  return col.notnull ? 'LONGTEXT NOT NULL' : 'LONGTEXT NULL';
}

function buildMysqlDefaultClause(col: SqliteColumnInfo, mysqlType: string): string {
  if (col.pk === 1 || col.dflt_value === null || col.dflt_value === undefined) return '';
  if (mysqlType.startsWith('LONGTEXT') || mysqlType.startsWith('LONGBLOB')) return '';
  const d = String(col.dflt_value).trim();
  if (/datetime\s*\(/i.test(d) || /current_timestamp/i.test(d)) {
    return '';
  }
  if (/^-?\d+(\.\d+)?$/.test(d)) {
    return ` DEFAULT ${d}`;
  }
  if (/^'.*'$/.test(d)) {
    return ` DEFAULT ${d}`;
  }
  return '';
}

function quoteIdent(ident: string): string {
  if (!/^[a-zA-Z0-9_]+$/.test(ident)) {
    throw new Error(`Identifiant SQL invalide : ${ident}`);
  }
  return `\`${ident}\``;
}

export function buildCreateTableMysql(tableName: string): string {
  const cols = getSqliteTableColumns(tableName);
  const lines: string[] = [];
  let pkCol = '';

  for (const col of cols) {
    const mysqlType = mapSqliteTypeToMysql(col, tableName);
    const defaultClause = buildMysqlDefaultClause(col, mysqlType);
    lines.push(`  ${quoteIdent(col.name)} ${mysqlType}${defaultClause}`);
    if (col.pk === 1) pkCol = col.name;
  }

  if (pkCol) {
    lines.push(`  PRIMARY KEY (${quoteIdent(pkCol)})`);
  }

  if (tableName === 'sync_tombstones') {
    lines.push('  UNIQUE KEY `uniq_sync_tombstones_pair` (`table_name`, `sync_uid`)');
  } else {
    if (cols.some((c) => c.name === 'sync_uid')) {
      lines.push(`  KEY ${quoteIdent(`idx_${tableName}_sync_uid`)} (\`sync_uid\`)`);
    }
    if (cols.some((c) => c.name === 'updated_at')) {
      lines.push(`  KEY ${quoteIdent(`idx_${tableName}_updated_at`)} (\`updated_at\`)`);
    }
    if (tableName === 'users') {
      lines.push('  UNIQUE KEY `uniq_users_email` (`email`)');
    } else if (tableName === 'subscriptions') {
      lines.push('  UNIQUE KEY `uniq_subscriptions_user_id` (`user_id`)');
      lines.push('  UNIQUE KEY `uniq_subscriptions_matricule` (`matricule`)');
    } else if (tableName === 'mt5_accounts') {
      lines.push('  KEY `idx_mt5_owner` (`owner_user_id`)');
      lines.push('  KEY `idx_mt5_token_hash` (`bridge_token_hash`)');
    }
  }

  return [
    `CREATE TABLE IF NOT EXISTS ${quoteIdent(tableName)} (`,
    lines.join(',\n'),
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;',
  ].join('\n');
}

function escapeMysqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '0';
  }
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) {
    return `X'${Buffer.from(value).toString('hex')}'`;
  }
  const str = String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\u0000/g, '\\0')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/'/g, "\\'")
    .replace(/\u001a/g, '\\Z');
  return `'${str}'`;
}

export function generateMysqlDumpSql(options?: { includeData?: boolean }): string {
  const includeData = Boolean(options?.includeData);
  const nowIso = new Date().toISOString();
  const out: string[] = [
    '-- ====================================================================',
    '-- Account Manager — Export SQL MySQL 8+ / MariaDB 10.6+ (UTF8MB4)',
    `-- Généré le (UTC) : ${nowIso}`,
    `-- Contenu : ${includeData ? 'Structure complète + Données' : 'Structure complète uniquement'}`,
    '-- Import compatible phpMyAdmin, MySQL Workbench et CLI mysql.',
    '-- ====================================================================',
    '',
    'SET NAMES utf8mb4;',
    "SET time_zone = '+00:00';",
    'SET FOREIGN_KEY_CHECKS = 0;',
    '',
  ];

  const tablesToDump = [...SYNCED_TABLES, 'sync_tombstones'] as const;

  for (const tbl of tablesToDump) {
    out.push(`-- Table : ${tbl}`);
    out.push(buildCreateTableMysql(tbl));
    out.push('');

    if (includeData) {
      const cols = getSqliteTableColumns(tbl).map((c) => c.name);
      const rows = db.prepare(`SELECT * FROM ${tbl}`).all() as Array<Record<string, unknown>>;
      if (rows.length > 0) {
        const quotedCols = cols.map(quoteIdent).join(', ');
        const updateCols = cols
          .filter((c) => c !== getPrimaryKeyColumn(tbl))
          .map((c) => `${quoteIdent(c)} = VALUES(${quoteIdent(c)})`)
          .join(', ');

        const chunkSize = 100;
        for (let i = 0; i < rows.length; i += chunkSize) {
          const chunk = rows.slice(i, i + chunkSize);
          const tuples = chunk.map((r) => `(${cols.map((c) => escapeMysqlLiteral(r[c])).join(', ')})`);
          out.push(
            `INSERT INTO ${quoteIdent(tbl)} (${quotedCols}) VALUES\n${tuples.join(',\n')}\nON DUPLICATE KEY UPDATE ${updateCols};`
          );
        }
        out.push('');
      }
    }
  }

  out.push('SET FOREIGN_KEY_CHECKS = 1;');
  out.push('-- Fin de l’export SQL.');
  return out.join('\n');
}

// ---------- Runtime Pool & Scheduler State ----------

let pool: Pool | null = null;
let poolKey = '';
let isSyncRunning = false;
let runtimeAutoSyncOverride: boolean | null = null;
let runtimeIntervalOverrideSec: number | null = null;
let syncTimer: NodeJS.Timeout | null = null;

const syncState: {
  connected: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  lastSummary: MysqlSyncStatus['lastSummary'];
} = {
  connected: false,
  lastSyncAt: null,
  lastError: null,
  lastSummary: null,
};

function getEffectiveAutoSync(): boolean {
  if (runtimeAutoSyncOverride !== null) return runtimeAutoSyncOverride;
  return getMysqlEnvConfig().autoSyncEnabled;
}

function getEffectiveIntervalSec(): number {
  if (runtimeIntervalOverrideSec !== null) return runtimeIntervalOverrideSec;
  return getMysqlEnvConfig().intervalSec;
}

async function getMysqlPool(): Promise<Pool> {
  const cfg = getMysqlEnvConfig();
  if (!cfg.configured) {
    throw new Error(
      'MySQL non configuré. Renseignez MYSQL_HOST, MYSQL_DATABASE et MYSQL_USER dans les variables d’environnement serveur.'
    );
  }
  const nextKey = `${cfg.host}:${cfg.port}:${cfg.database}:${cfg.user}:${cfg.ssl}`;
  if (pool && poolKey === nextKey) return pool;

  if (pool) {
    try {
      await pool.end();
    } catch {
      // ignore close errors
    }
    pool = null;
  }

  pool = mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    ssl: cfg.ssl ? { rejectUnauthorized: true } : undefined,
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 20,
    connectTimeout: 8000,
    charset: 'utf8mb4',
    timezone: 'Z',
    supportBigNumbers: true,
    bigNumberStrings: false,
  });
  poolKey = nextKey;
  return pool;
}

export function getMysqlSyncStatus(): MysqlSyncStatus {
  const cfg = getMysqlEnvConfig();
  const autoSync = getEffectiveAutoSync();
  const intervalSec = getEffectiveIntervalSec();
  let state: MysqlSyncStatus['state'] = 'idle';
  if (!cfg.configured) {
    state = 'unconfigured';
  } else if (isSyncRunning) {
    state = 'syncing';
  } else if (syncState.lastError) {
    state = 'error';
  } else if (!autoSync) {
    state = 'paused';
  }

  return {
    driver: cfg.driver,
    configured: cfg.configured,
    host: cfg.configured ? cfg.host : null,
    port: cfg.configured ? cfg.port : null,
    database: cfg.configured ? cfg.database : null,
    ssl: cfg.ssl,
    autoSyncEnabled: autoSync,
    intervalSec,
    state,
    connected: syncState.connected,
    lastSyncAt: syncState.lastSyncAt,
    lastError: syncState.lastError,
    lastSummary: syncState.lastSummary,
  };
}

export async function testMysqlConnection(): Promise<{ ok: boolean; latencyMs: number; version?: string; error?: string }> {
  const start = Date.now();
  try {
    const p = await getMysqlPool();
    const [rows] = await p.query<RowDataPacket[]>('SELECT VERSION() AS version');
    syncState.connected = true;
    syncState.lastError = null;
    return {
      ok: true,
      latencyMs: Date.now() - start,
      version: String(rows?.[0]?.version || 'MySQL'),
    };
  } catch (err) {
    const sanitized = sanitizeDbError(err);
    syncState.connected = false;
    syncState.lastError = sanitized;
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: sanitized,
    };
  }
}

export async function ensureMysqlSchema(p: Pool): Promise<void> {
  const tablesToEnsure = [...SYNCED_TABLES, 'sync_tombstones'] as const;
  await p.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const tbl of tablesToEnsure) {
      await p.query(buildCreateTableMysql(tbl));
      const [remoteColsRaw] = await p.query<RowDataPacket[]>(`SHOW COLUMNS FROM ${quoteIdent(tbl)}`);
      const remoteCols = new Set(remoteColsRaw.map((r) => String(r.Field)));
      const localCols = getSqliteTableColumns(tbl);
      for (const col of localCols) {
        if (!remoteCols.has(col.name)) {
          const mysqlType = mapSqliteTypeToMysql(col, tbl).replace(/\s+AUTO_INCREMENT/i, '');
          const def = buildMysqlDefaultClause(col, mysqlType);
          await p.query(
            `ALTER TABLE ${quoteIdent(tbl)} ADD COLUMN ${quoteIdent(col.name)} ${mysqlType}${def}`
          );
        }
      }
    }
  } finally {
    await p.query('SET FOREIGN_KEY_CHECKS = 1');
  }
}

// ---------- Adapter-Based Bidirectional Last-Write-Wins Sync ----------

export interface RemoteSyncAdapter {
  ensureSchema(): Promise<void>;
  beginBatch(): Promise<void>;
  endBatch(): Promise<void>;
  listTombstones(): Promise<Array<{ table_name: string; sync_uid: string; deleted_at: string }>>;
  upsertTombstone(tableName: string, syncUid: string, deletedAt: string): Promise<void>;
  listRows(tableName: string): Promise<Array<Record<string, unknown>>>;
  upsertRow(tableName: string, cols: string[], row: Record<string, unknown>): Promise<void>;
  deleteBySyncUid(tableName: string, syncUid: string): Promise<void>;
}

function parseUtcTimestampMs(raw: unknown): number {
  if (!raw) return 0;
  const s = String(raw).trim();
  if (!s) return 0;
  // Normalize SQLite "YYYY-MM-DD HH:MM:SS" to UTC ISO
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)
    ? `${s.replace(' ', 'T')}Z`
    : s;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : 0;
}

function createMysqlAdapter(p: Pool): RemoteSyncAdapter {
  return {
    async ensureSchema() {
      await ensureMysqlSchema(p);
    },
    async beginBatch() {
      await p.query('SET FOREIGN_KEY_CHECKS = 0');
    },
    async endBatch() {
      await p.query('SET FOREIGN_KEY_CHECKS = 1');
    },
    async listTombstones() {
      const [rows] = await p.query<RowDataPacket[]>(
        'SELECT table_name, sync_uid, deleted_at FROM sync_tombstones'
      );
      return rows.map((r) => ({
        table_name: String(r.table_name),
        sync_uid: String(r.sync_uid),
        deleted_at: String(r.deleted_at || ''),
      }));
    },
    async upsertTombstone(tableName, syncUid, deletedAt) {
      await p.execute(
        `INSERT INTO sync_tombstones (table_name, sync_uid, deleted_at)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE deleted_at = GREATEST(deleted_at, VALUES(deleted_at))`,
        [tableName, syncUid, deletedAt]
      );
    },
    async listRows(tableName) {
      if (!SYNCED_TABLE_SET.has(tableName)) {
        throw new Error(`Table non autorisée : ${tableName}`);
      }
      const [rows] = await p.query<RowDataPacket[]>(`SELECT * FROM ${quoteIdent(tableName)}`);
      return rows as Array<Record<string, unknown>>;
    },
    async upsertRow(tableName, cols, row) {
      if (!SYNCED_TABLE_SET.has(tableName)) {
        throw new Error(`Table non autorisée : ${tableName}`);
      }
      const pkCol = getPrimaryKeyColumn(tableName);
      const quotedCols = cols.map(quoteIdent).join(', ');
      const placeholders = cols.map(() => '?').join(', ');
      const updateClause = cols
        .filter((c) => c !== pkCol)
        .map((c) => `${quoteIdent(c)} = VALUES(${quoteIdent(c)})`)
        .join(', ');
      const values: Array<string | number | Buffer | null> = cols.map((c) => {
        const v = row[c];
        if (v === undefined || v === null) return null;
        if (typeof v === 'boolean') return v ? 1 : 0;
        if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
        if (typeof v === 'string') return v;
        if (Buffer.isBuffer(v)) return v;
        if (v instanceof Uint8Array) return Buffer.from(v);
        return String(v);
      });
      await p.execute(
        `INSERT INTO ${quoteIdent(tableName)} (${quotedCols}) VALUES (${placeholders})
         ON DUPLICATE KEY UPDATE ${updateClause}`,
        values
      );
    },
    async deleteBySyncUid(tableName, syncUid) {
      if (!SYNCED_TABLE_SET.has(tableName)) return;
      await p.execute(`DELETE FROM ${quoteIdent(tableName)} WHERE sync_uid = ?`, [syncUid]);
    },
  };
}

function ensureLocalRowsHaveSyncMeta(tableName: string): void {
  const pkCol = getPrimaryKeyColumn(tableName);
  const nowIso = new Date().toISOString();
  const missingUids = db
    .prepare(`SELECT ${pkCol} AS pk FROM ${tableName} WHERE sync_uid IS NULL OR sync_uid = ''`)
    .all() as Array<{ pk: number | string }>;
  if (missingUids.length > 0) {
    const upd = db.prepare(`UPDATE ${tableName} SET sync_uid = ?, updated_at = ? WHERE ${pkCol} = ?`);
    for (const r of missingUids) {
      const uid =
        tableName === 'platform_settings'
          ? `setting:${String(r.pk)}`
          : tableName === 'telegram_settings' || tableName === 'user_protection_settings'
          ? `${tableName}:${String(r.pk)}`
          : crypto.randomUUID();
      upd.run(uid, nowIso, r.pk);
    }
  }
  db.prepare(`UPDATE ${tableName} SET updated_at = ? WHERE updated_at IS NULL OR updated_at = ''`).run(
    nowIso
  );
}

function upsertRowIntoSqlite(tableName: string, cols: string[], row: Record<string, unknown>): void {
  const pkCol = getPrimaryKeyColumn(tableName);
  const syncUid = String(row.sync_uid || '').trim();
  const existingByUid = syncUid
    ? (db.prepare(`SELECT ${pkCol} AS pk FROM ${tableName} WHERE sync_uid = ? LIMIT 1`).get(syncUid) as
        | { pk: number | string }
        | undefined)
    : undefined;

  let targetPk: number | string | undefined = existingByUid?.pk;

  // Fallback match on natural unique keys to avoid UNIQUE constraint conflicts across nodes
  if (targetPk === undefined) {
    if (tableName === 'users' && row.email) {
      const byEmail = db
        .prepare('SELECT id AS pk FROM users WHERE lower(email) = lower(?) LIMIT 1')
        .get(String(row.email)) as { pk: number } | undefined;
      if (byEmail) targetPk = byEmail.pk;
    } else if (tableName === 'subscriptions' && row.user_id !== undefined) {
      const byUser = db
        .prepare('SELECT id AS pk FROM subscriptions WHERE user_id = ? LIMIT 1')
        .get(Number(row.user_id)) as { pk: number } | undefined;
      if (byUser) targetPk = byUser.pk;
    } else if (tableName === 'user_protection_settings' && row.owner_user_id !== undefined) {
      const byOwner = db
        .prepare('SELECT owner_user_id AS pk FROM user_protection_settings WHERE owner_user_id = ? LIMIT 1')
        .get(Number(row.owner_user_id)) as { pk: number } | undefined;
      if (byOwner) targetPk = byOwner.pk;
    } else if (tableName === 'telegram_settings' && row.owner_user_id !== undefined) {
      const byOwner = db
        .prepare('SELECT owner_user_id AS pk FROM telegram_settings WHERE owner_user_id = ? LIMIT 1')
        .get(Number(row.owner_user_id)) as { pk: number } | undefined;
      if (byOwner) targetPk = byOwner.pk;
    } else if (tableName === 'platform_settings' && row.key) {
      const byKey = db
        .prepare('SELECT key AS pk FROM platform_settings WHERE key = ? LIMIT 1')
        .get(String(row.key)) as { pk: string } | undefined;
      if (byKey) targetPk = byKey.pk;
    }
  }

  const writableCols = cols.filter((c) => c !== pkCol);
  if (targetPk !== undefined) {
    const setClause = writableCols.map((c) => `${c} = ?`).join(', ');
    const vals = writableCols.map((c) => {
      const v = row[c];
      if (v === undefined) return null;
      if (typeof v === 'boolean') return v ? 1 : 0;
      return v;
    });
    db.prepare(`UPDATE ${tableName} SET ${setClause} WHERE ${pkCol} = ?`).run(...vals, targetPk);
    return;
  }

  const quotedCols = cols.join(', ');
  const placeholders = cols.map(() => '?').join(', ');
  const vals = cols.map((c) => {
    const v = row[c];
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  });
  db.prepare(`INSERT OR REPLACE INTO ${tableName} (${quotedCols}) VALUES (${placeholders})`).run(...vals);
}

/**
 * Bidirectional last-write-wins (UTC updated_at) synchronization between local SQLite
 * and any remote adapter (MySQL pool in production, in-memory adapter in automated tests).
 */
export async function syncBidirectionalWithAdapter(
  adapter: RemoteSyncAdapter
): Promise<NonNullable<MysqlSyncStatus['lastSummary']>> {
  const startMs = Date.now();
  await adapter.ensureSchema();

  const tableStats: MysqlSyncTableStat[] = [];
  let totalPushed = 0;
  let totalPulled = 0;
  let totalDeleted = 0;
  let totalConflicts = 0;

  await adapter.beginBatch();
  db.pragma('foreign_keys = OFF');
  try {
    // 1. Merge tombstones bidirectionally
    const localTombs = db
      .prepare('SELECT table_name, sync_uid, deleted_at FROM sync_tombstones')
      .all() as Array<{ table_name: string; sync_uid: string; deleted_at: string }>;
    const remoteTombs = await adapter.listTombstones();

    const mergedTombs = new Map<string, { table_name: string; sync_uid: string; deleted_at: string }>();
    const tombKey = (t: string, u: string) => `${t}::${u}`;

    for (const lt of localTombs) {
      mergedTombs.set(tombKey(lt.table_name, lt.sync_uid), lt);
    }
    for (const rt of remoteTombs) {
      const k = tombKey(rt.table_name, rt.sync_uid);
      const cur = mergedTombs.get(k);
      if (!cur || parseUtcTimestampMs(rt.deleted_at) > parseUtcTimestampMs(cur.deleted_at)) {
        mergedTombs.set(k, rt);
        db.prepare(
          `INSERT INTO sync_tombstones (table_name, sync_uid, deleted_at)
           VALUES (?, ?, ?)
           ON CONFLICT(table_name, sync_uid) DO UPDATE SET deleted_at = excluded.deleted_at`
        ).run(rt.table_name, rt.sync_uid, rt.deleted_at);
      }
    }
    const remoteTombKeys = new Set(remoteTombs.map((t) => tombKey(t.table_name, t.sync_uid)));
    for (const lt of localTombs) {
      if (!remoteTombKeys.has(tombKey(lt.table_name, lt.sync_uid))) {
        await adapter.upsertTombstone(lt.table_name, lt.sync_uid, lt.deleted_at);
      }
    }

    // 2. Sync each table using UTC updated_at last-write-wins
    for (const tbl of SYNCED_TABLES) {
      ensureLocalRowsHaveSyncMeta(tbl);
      const cols = getSqliteTableColumns(tbl).map((c) => c.name);
      const localRows = db.prepare(`SELECT * FROM ${tbl}`).all() as Array<Record<string, unknown>>;
      const remoteRows = await adapter.listRows(tbl);

      const localByUid = new Map<string, Record<string, unknown>>();
      for (const r of localRows) {
        const uid = String(r.sync_uid || '').trim();
        if (uid) localByUid.set(uid, r);
      }

      const remoteByUid = new Map<string, Record<string, unknown>>();
      for (const r of remoteRows) {
        const uid = String(r.sync_uid || '').trim();
        if (uid) remoteByUid.set(uid, r);
      }

      const stat: MysqlSyncTableStat = {
        table: tbl,
        pushed: 0,
        pulled: 0,
        deleted: 0,
        conflictsResolved: 0,
      };

      const allUids = new Set<string>([...localByUid.keys(), ...remoteByUid.keys()]);

      for (const uid of allUids) {
        const tomb = mergedTombs.get(tombKey(tbl, uid));
        const lr = localByUid.get(uid);
        const rr = remoteByUid.get(uid);

        if (tomb) {
          const tombMs = parseUtcTimestampMs(tomb.deleted_at);
          const localMs = lr ? parseUtcTimestampMs(lr.updated_at) : 0;
          const remoteMs = rr ? parseUtcTimestampMs(rr.updated_at) : 0;
          const latestAliveMs = Math.max(localMs, remoteMs);

          // If deletion is at least as recent as the latest row update, delete everywhere
          if (tombMs >= latestAliveMs) {
            if (lr) {
              db.prepare(`DELETE FROM ${tbl} WHERE sync_uid = ?`).run(uid);
              stat.deleted++;
            }
            if (rr) {
              await adapter.deleteBySyncUid(tbl, uid);
              stat.deleted++;
            }
            continue;
          }
        }

        if (lr && !rr) {
          await adapter.upsertRow(tbl, cols, lr);
          stat.pushed++;
        } else if (!lr && rr) {
          upsertRowIntoSqlite(tbl, cols, rr);
          stat.pulled++;
        } else if (lr && rr) {
          const localMs = parseUtcTimestampMs(lr.updated_at);
          const remoteMs = parseUtcTimestampMs(rr.updated_at);
          if (localMs > remoteMs) {
            await adapter.upsertRow(tbl, cols, lr);
            stat.pushed++;
            stat.conflictsResolved++;
          } else if (remoteMs > localMs) {
            upsertRowIntoSqlite(tbl, cols, rr);
            stat.pulled++;
            stat.conflictsResolved++;
          }
        }
      }

      totalPushed += stat.pushed;
      totalPulled += stat.pulled;
      totalDeleted += stat.deleted;
      totalConflicts += stat.conflictsResolved;
      if (stat.pushed > 0 || stat.pulled > 0 || stat.deleted > 0 || stat.conflictsResolved > 0) {
        tableStats.push(stat);
      }
    }
  } finally {
    db.pragma('foreign_keys = ON');
    await adapter.endBatch();
  }

  return {
    pushed: totalPushed,
    pulled: totalPulled,
    deleted: totalDeleted,
    conflictsResolved: totalConflicts,
    durationMs: Date.now() - startMs,
    tables: tableStats,
  };
}

export async function runMysqlBidirectionalSync(reason = 'manual'): Promise<MysqlSyncStatus> {
  const cfg = getMysqlEnvConfig();
  if (!cfg.configured) {
    syncState.connected = false;
    syncState.lastError = null;
    return getMysqlSyncStatus();
  }
  if (isSyncRunning) {
    return getMysqlSyncStatus();
  }
  isSyncRunning = true;
  try {
    const p = await getMysqlPool();
    const adapter = createMysqlAdapter(p);
    const summary = await syncBidirectionalWithAdapter(adapter);
    syncState.connected = true;
    syncState.lastSyncAt = new Date().toISOString();
    syncState.lastError = null;
    syncState.lastSummary = summary;
    if (reason === 'startup' || summary.pushed > 0 || summary.pulled > 0 || summary.deleted > 0) {
      console.log(
        `[MySQL Sync:${reason}] OK (${summary.durationMs}ms) — push:${summary.pushed} pull:${summary.pulled} del:${summary.deleted} conflicts:${summary.conflictsResolved}`
      );
    }
  } catch (err) {
    const sanitized = sanitizeDbError(err);
    syncState.connected = false;
    syncState.lastError = sanitized;
    console.warn(`[MySQL Sync:${reason}] Indisponible (SQLite local reste actif) :`, sanitized);
  } finally {
    isSyncRunning = false;
  }
  return getMysqlSyncStatus();
}

export function configureMysqlAutoSync(params: { enabled?: boolean; intervalSec?: number }): MysqlSyncStatus {
  if (typeof params.enabled === 'boolean') {
    runtimeAutoSyncOverride = params.enabled;
  }
  if (typeof params.intervalSec === 'number' && Number.isFinite(params.intervalSec)) {
    runtimeIntervalOverrideSec = Math.max(10, Math.min(3600, Math.round(params.intervalSec)));
  }
  restartMysqlSyncTimer();
  return getMysqlSyncStatus();
}

function restartMysqlSyncTimer(): void {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  const cfg = getMysqlEnvConfig();
  if (!cfg.configured || !getEffectiveAutoSync()) return;
  const intervalMs = getEffectiveIntervalSec() * 1000;
  syncTimer = setInterval(() => {
    void runMysqlBidirectionalSync('auto');
  }, intervalMs);
  if (typeof syncTimer.unref === 'function') syncTimer.unref();
}

export function startMysqlSyncScheduler(): void {
  const cfg = getMysqlEnvConfig();
  if (!cfg.configured) {
    return;
  }
  if (getEffectiveAutoSync()) {
    void runMysqlBidirectionalSync('startup');
    restartMysqlSyncTimer();
  }
}

export function stopMysqlSyncScheduler(): void {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  if (pool) {
    void pool.end().catch(() => {});
    pool = null;
  }
}
