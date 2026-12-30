import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type Database from 'better-sqlite3';
import pg from 'pg';
import { setFallbackCredentialKey } from './crypto.ts';
import { getSupabasePool, isSupabaseConfigured } from './pgClient.ts';

// Parent-before-child order matching all PostgreSQL foreign keys
export const SUPABASE_TABLES_IN_ORDER = [
  'platform_secrets',
  'app_migrations',
  'sync_tombstones',
  'subscription_profiles',
  'platform_settings',
  'payment_methods',
  'users',
  'sessions',
  'subscriptions',
  'user_protection_settings',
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
  'agent_skill_logs',
] as const;

type SyncTableName = (typeof SUPABASE_TABLES_IN_ORDER)[number];

const TABLE_PK_MAP: Record<SyncTableName, string> = {
  platform_secrets: 'secret_name',
  app_migrations: 'key',
  sync_tombstones: 'id',
  subscription_profiles: 'id',
  platform_settings: 'key',
  payment_methods: 'id',
  users: 'id',
  sessions: 'token_hash',
  subscriptions: 'id',
  user_protection_settings: 'owner_user_id',
  mt5_accounts: 'id',
  signals: 'id',
  trade_executions: 'id',
  bridge_commands: 'id',
  terminal_errors: 'id',
  execution_logs: 'id',
  equity_snapshots: 'id',
  telegram_settings: 'owner_user_id',
  telegram_channels: 'id',
  telegram_messages: 'id',
  telegram_signal_formats: 'id',
  telegram_visual_examples: 'id',
  account_journal_notes: 'id',
  agent_skill_logs: 'id',
};

const CRITICAL_TABLES = new Set<SyncTableName>([
  'platform_secrets',
  'users',
  'sessions',
  'subscription_profiles',
  'platform_settings',
  'payment_methods',
  'subscriptions',
  'mt5_accounts',
  'signals',
  'bridge_commands',
  'telegram_settings',
  'telegram_channels',
  'user_protection_settings',
  'sync_tombstones',
]);

const KNOWN_TABLE_SET = new Set<string>(SUPABASE_TABLES_IN_ORDER);
const TEXT_PK_TABLES = new Set<SyncTableName>(['platform_secrets', 'app_migrations', 'sessions', 'platform_settings']);
const NUMERIC_TABLES_EXCLUDED_FROM_ZERO_WIPE = new Set<SyncTableName>(['sessions', 'bridge_commands']);

const MUTATION_TABLE_REGEX =
  /^\s*(?:INSERT(?:\s+OR\s+(?:REPLACE|IGNORE|ABORT|FAIL|ROLLBACK))?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+(?:REPLACE|IGNORE|ABORT|FAIL|ROLLBACK))?|DELETE\s+FROM)\s+["`]?([a-zA-Z_][a-zA-Z0-9_]*)["`]?/i;

export interface SupabaseSyncStatus {
  configured: boolean;
  reachable: boolean;
  hydrated: boolean;
  hydrating: boolean;
  bridgeReady: boolean;
  pendingTables: number;
  lastHydratedAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  tableCounts: Record<string, number>;
}

let sqliteRef: Database.Database | null = null;
let interceptorInstalled = false;
let isHydrating = false;
let isFlushing = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectTimer: ReturnType<typeof setInterval> | null = null;

const dirtyUpsertTables = new Set<SyncTableName>();
const dirtyDeleteTables = new Set<SyncTableName>();
const knownRemotePks = new Map<SyncTableName, Set<string>>();
const pgColumnsCache = new Map<SyncTableName, string[]>();

const status: SupabaseSyncStatus = {
  configured: isSupabaseConfigured(),
  reachable: false,
  hydrated: !isSupabaseConfigured(),
  hydrating: false,
  bridgeReady: !isSupabaseConfigured(),
  pendingTables: 0,
  lastHydratedAt: null,
  lastSyncAt: null,
  lastError: null,
  tableCounts: {},
};

function resolveInitSqlPath(): string | null {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(currentDir, '..', 'supabase', '0001_init_supabase.sql'),
    path.resolve(process.cwd(), 'supabase', '0001_init_supabase.sql'),
    path.resolve(process.cwd(), 'backend', 'supabase', '0001_init_supabase.sql'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function getSqliteColumns(db: Database.Database, table: SyncTableName): string[] {
  try {
    const rows = db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[];
    return rows.map((r) => r.name);
  } catch {
    return [];
  }
}

async function getPgColumns(pool: pg.Pool, table: SyncTableName): Promise<string[]> {
  const cached = pgColumnsCache.get(table);
  if (cached && cached.length > 0) return cached;
  const res = await pool.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
    [table]
  );
  const cols = res.rows.map((r) => r.column_name);
  if (cols.length > 0) pgColumnsCache.set(table, cols);
  return cols;
}

function normalizePkKey(val: unknown): string {
  return val === null || val === undefined ? '' : String(val);
}

function getSafeErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message.slice(0, 200);
  return String(err).slice(0, 200);
}

export function getSupabaseSyncStatus(): SupabaseSyncStatus {
  return {
    ...status,
    pendingTables: new Set([...dirtyUpsertTables, ...dirtyDeleteTables]).size,
    tableCounts: { ...status.tableCounts },
  };
}

export function isBridgeStorageReady(): boolean {
  if (!isSupabaseConfigured()) return true;
  if (status.bridgeReady) return true;
  // Never falsely block MT5 forever with 401; only unlock once hydrated or if local SQLite already has accounts
  if (!status.hydrating && sqliteRef) {
    try {
      const cnt = (sqliteRef.prepare('SELECT COUNT(*) as c FROM mt5_accounts').get() as { c: number }).c;
      if (cnt > 0) return true;
    } catch {
      return false;
    }
  }
  return false;
}

async function ensureSupabaseSchema(pool: pg.Pool): Promise<void> {
  const sqlPath = resolveInitSqlPath();
  if (sqlPath) {
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const sqlWithoutComments = sql.replace(/--.*$/gm, '');
    // Strictly non-destructive guard: never execute DROP TABLE or TRUNCATE
    if (/\bDROP\s+TABLE\b/i.test(sqlWithoutComments) || /\bTRUNCATE\b/i.test(sqlWithoutComments)) {
      throw new Error('Schéma Supabase refusé : instruction destructive détectée.');
    }
    await pool.query(sql);
  }
  // Additive safety column for legacy deployments that predated bridge_token_enc
  await pool.query(
    `ALTER TABLE "mt5_accounts" ADD COLUMN IF NOT EXISTS "bridge_token_enc" TEXT NOT NULL DEFAULT ''`
  );
  // Reset column cache after additive schema check
  pgColumnsCache.clear();
}

async function countRemoteCoreRows(pool: pg.Pool): Promise<number> {
  let total = 0;
  for (const tbl of ['users', 'mt5_accounts', 'signals', 'platform_settings'] as const) {
    const res = await pool.query<{ c: string }>(`SELECT COUNT(*)::text AS c FROM "${tbl}"`);
    total += Number(res.rows[0]?.c || 0);
  }
  return total;
}

function countLocalCoreRows(db: Database.Database): number {
  let total = 0;
  for (const tbl of ['users', 'mt5_accounts', 'signals'] as const) {
    try {
      const row = db.prepare(`SELECT COUNT(*) AS c FROM "${tbl}"`).get() as { c: number };
      total += Number(row?.c || 0);
    } catch {
      // Ignore missing table
    }
  }
  return total;
}

async function seedEmptySupabaseFromLocal(pool: pg.Pool, db: Database.Database): Promise<void> {
  console.log('[Supabase] Base distante vierge détectée — import initial additif (ON CONFLICT DO NOTHING)...');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const table of SUPABASE_TABLES_IN_ORDER) {
      const pgCols = await getPgColumns(pool, table);
      const localCols = getSqliteColumns(db, table);
      const commonCols = localCols.filter((c) => pgCols.includes(c));
      if (commonCols.length === 0) continue;

      const rows = db.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[];
      const pkCol = TABLE_PK_MAP[table];
      const pkSet = new Set<string>();

      if (rows.length > 0) {
        const quotedCols = commonCols.map((c) => `"${c}"`).join(', ');
        const placeholders = commonCols.map((_, idx) => `$${idx + 1}`).join(', ');
        // Strict no-overwrite rule on migration / initial import
        const insertSql = `INSERT INTO "${table}" (${quotedCols}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`;
        for (const row of rows) {
          const vals = commonCols.map((c) => (row[c] === undefined ? null : row[c]));
          await client.query(insertSql, vals);
          pkSet.add(normalizePkKey(row[pkCol]));
        }
        if (pgCols.includes('id')) {
          await client.query(
            `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM "${table}"), 1), (SELECT COUNT(*) > 0 FROM "${table}"))`,
            [`public."${table}"`]
          );
        }
      }
      knownRemotePks.set(table, pkSet);
    }
    await client.query('COMMIT');
    console.log('[Supabase] Import initial sans écrasement terminé.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function hydrateLocalFromSupabase(pool: pg.Pool, db: Database.Database): Promise<void> {
  const remoteData = new Map<SyncTableName, Record<string, unknown>[]>();
  const remoteCounts: Record<string, number> = {};

  for (const table of SUPABASE_TABLES_IN_ORDER) {
    const res = await pool.query<Record<string, unknown>>(`SELECT * FROM "${table}"`);
    remoteData.set(table, res.rows);
    remoteCounts[table] = res.rows.length;
  }

  isHydrating = true;
  try {
    db.pragma('foreign_keys = OFF');
    const tx = db.transaction(() => {
      // Clear ONLY the local working SQLite cache (Supabase is untouched)
      for (const table of [...SUPABASE_TABLES_IN_ORDER].reverse()) {
        try {
          db.prepare(`DELETE FROM "${table}"`).run();
        } catch {
          // Ignore if local table differs
        }
      }

      for (const table of SUPABASE_TABLES_IN_ORDER) {
        const rows = remoteData.get(table) || [];
        const localCols = getSqliteColumns(db, table);
        const localColSet = new Set(localCols);
        const pkCol = TABLE_PK_MAP[table];
        const pkSet = new Set<string>();

        if (rows.length > 0 && localCols.length > 0) {
          const cols = Object.keys(rows[0]).filter((c) => localColSet.has(c));
          if (cols.length > 0) {
            const quotedCols = cols.map((c) => `"${c}"`).join(', ');
            const placeholders = cols.map(() => '?').join(', ');
            const stmt = db.prepare(`INSERT OR REPLACE INTO "${table}" (${quotedCols}) VALUES (${placeholders})`);
            for (const row of rows) {
              const vals = cols.map((c) => {
                const v = row[c];
                if (v === undefined) return null;
                if (typeof v === 'boolean') return v ? 1 : 0;
                return v;
              });
              stmt.run(...vals);
              pkSet.add(normalizePkKey(row[pkCol]));
            }
          }

          if (localColSet.has('id')) {
            try {
              const maxRow = db.prepare(`SELECT COALESCE(MAX(id), 0) AS m FROM "${table}"`).get() as { m: number };
              db.prepare(
                `INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET seq = MAX(sqlite_sequence.seq, excluded.seq)`
              ).run(table, Number(maxRow?.m || 0));
            } catch {
              // sqlite_sequence may not exist for tables without AUTOINCREMENT
            }
          }
        }
        knownRemotePks.set(table, pkSet);
      }
    });
    tx();
  } finally {
    db.pragma('foreign_keys = ON');
    isHydrating = false;
  }

  // Reload persistent fallback credential key from hydrated Supabase platform_secrets
  try {
    const keyRow = db
      .prepare("SELECT secret_value FROM platform_secrets WHERE secret_name = 'credential_key' LIMIT 1")
      .get() as { secret_value?: string } | undefined;
    const hex = keyRow?.secret_value?.trim() || '';
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      setFallbackCredentialKey(Buffer.from(hex, 'hex'));
    }
  } catch {
    // Keep existing env/fallback key
  }

  status.tableCounts = remoteCounts;
  status.lastHydratedAt = new Date().toISOString();
  console.log(
    `[Supabase] Hydratation terminée : ${remoteCounts.users ?? 0} utilisateur(s), ${remoteCounts.mt5_accounts ?? 0} compte(s) MT5, ${remoteCounts.signals ?? 0} signal(aux).`
  );
}

function scheduleFlush(immediate: boolean): void {
  if (!isSupabaseConfigured() || !status.hydrated || !status.reachable) return;
  const delay = immediate ? 120 : 1500;
  if (flushTimer) {
    if (immediate) {
      clearTimeout(flushTimer);
      flushTimer = setTimeout(() => {
        flushTimer = null;
        void flushSupabaseSyncNow();
      }, delay);
    }
    return;
  }
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushSupabaseSyncNow();
  }, delay);
}

function markTableMutated(sql: string): void {
  if (isHydrating || !isSupabaseConfigured()) return;
  const match = MUTATION_TABLE_REGEX.exec(sql);
  if (!match) return;
  const tableName = match[1].toLowerCase();
  if (!KNOWN_TABLE_SET.has(tableName)) return;
  const table = tableName as SyncTableName;

  if (/^\s*DELETE\b/i.test(sql)) {
    dirtyDeleteTables.add(table);
  } else {
    dirtyUpsertTables.add(table);
  }
  status.pendingTables = new Set([...dirtyUpsertTables, ...dirtyDeleteTables]).size;
  scheduleFlush(CRITICAL_TABLES.has(table) || /^\s*DELETE\b/i.test(sql));
}

export function installSupabaseWriteInterceptor(db: Database.Database): void {
  if (interceptorInstalled) return;
  sqliteRef = db;
  interceptorInstalled = true;

  const originalPrepare = db.prepare.bind(db);
  db.prepare = ((source: string) => {
    const stmt = originalPrepare(source);
    const isMutation = MUTATION_TABLE_REGEX.test(source);
    if (!isMutation) return stmt;

    const originalRun = stmt.run.bind(stmt);
    stmt.run = ((...args: unknown[]) => {
      const info = originalRun(...args);
      if (info && info.changes > 0) {
        markTableMutated(source);
      }
      return info;
    }) as typeof stmt.run;
    return stmt;
  }) as typeof db.prepare;

  const originalExec = db.exec.bind(db);
  db.exec = ((source: string) => {
    const result = originalExec(source);
    if (!isHydrating && isSupabaseConfigured() && /\b(INSERT|UPDATE|REPLACE|DELETE)\b/i.test(source)) {
      const statements = source.split(';');
      for (const s of statements) {
        if (s.trim()) markTableMutated(s);
      }
    }
    return result;
  }) as typeof db.exec;
}

async function syncOneTable(pool: pg.Pool, db: Database.Database, table: SyncTableName, doUpsert: boolean, doDelete: boolean): Promise<void> {
  const pgCols = await getPgColumns(pool, table);
  const localCols = getSqliteColumns(db, table);
  const commonCols = localCols.filter((c) => pgCols.includes(c));
  if (commonCols.length === 0) return;

  const pkCol = TABLE_PK_MAP[table];
  const localRows = db.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[];
  const localPkSet = new Set(localRows.map((r) => normalizePkKey(r[pkCol])));
  const knownPks = knownRemotePks.get(table) || new Set<string>();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (doUpsert && localRows.length > 0) {
      const quotedCols = commonCols.map((c) => `"${c}"`).join(', ');
      const placeholders = commonCols.map((_, idx) => `$${idx + 1}`).join(', ');
      const updateCols = commonCols.filter((c) => c !== pkCol);
      const sql =
        updateCols.length > 0
          ? `INSERT INTO "${table}" (${quotedCols}) VALUES (${placeholders}) ON CONFLICT ("${pkCol}") DO UPDATE SET ${updateCols
              .map((c) => `"${c}" = EXCLUDED."${c}"`)
              .join(', ')}`
          : `INSERT INTO "${table}" (${quotedCols}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`;

      for (const row of localRows) {
        const vals = commonCols.map((c) => (row[c] === undefined ? null : row[c]));
        await client.query(sql, vals);
      }

      if (pgCols.includes('id')) {
        await client.query(
          `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM "${table}"), 1), (SELECT COUNT(*) > 0 FROM "${table}"))`,
          [`public."${table}"`]
        );
      }
    }

    if (doDelete) {
      // Zero-wipe circuit breaker: refuse accidental full-table wipe on critical/core tables
      const isZeroWipeAttempt =
        localRows.length === 0 && knownPks.size > 1 && !NUMERIC_TABLES_EXCLUDED_FROM_ZERO_WIPE.has(table);
      if (isZeroWipeAttempt) {
        console.warn(
          `[Supabase] Protection anti-remise à zéro : suppression massive bloquée sur "${table}" (${knownPks.size} lignes distantes protégées).`
        );
      } else {
        const removedPks = [...knownPks].filter((pk) => pk !== '' && !localPkSet.has(pk));
        if (removedPks.length > 0) {
          if (TEXT_PK_TABLES.has(table)) {
            await client.query(`DELETE FROM "${table}" WHERE "${pkCol}" = ANY($1::text[])`, [removedPks]);
          } else {
            const numericIds = removedPks.map((v) => Number(v)).filter((n) => Number.isFinite(n));
            if (numericIds.length > 0) {
              await client.query(`DELETE FROM "${table}" WHERE "${pkCol}" = ANY($1::int[])`, [numericIds]);
            }
          }
        }
      }
    }

    await client.query('COMMIT');
    knownRemotePks.set(table, localPkSet);
    status.tableCounts[table] = localRows.length;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function flushSupabaseSyncNow(): Promise<void> {
  if (!isSupabaseConfigured() || !sqliteRef || !status.hydrated || isFlushing) return;
  const upsertList = SUPABASE_TABLES_IN_ORDER.filter((t) => dirtyUpsertTables.has(t));
  const deleteList = [...SUPABASE_TABLES_IN_ORDER].reverse().filter((t) => dirtyDeleteTables.has(t));
  if (upsertList.length === 0 && deleteList.length === 0) return;

  const pool = getSupabasePool();
  if (!pool) return;

  isFlushing = true;
  // Snapshot & clear queues before async flush so mutations occurring mid-flush get re-queued cleanly
  const toUpsert = new Set(upsertList);
  const toDelete = new Set(deleteList);
  dirtyUpsertTables.clear();
  dirtyDeleteTables.clear();

  try {
    for (const table of upsertList) {
      try {
        await syncOneTable(pool, sqliteRef, table, true, toDelete.has(table));
        toDelete.delete(table);
      } catch (err) {
        dirtyUpsertTables.add(table);
        if (toDelete.has(table)) dirtyDeleteTables.add(table);
        status.lastError = `[${table}] ${getSafeErrorMessage(err)}`;
        console.error(`[Supabase] Échec réplication table "${table}":`, getSafeErrorMessage(err));
      }
    }
    for (const table of deleteList) {
      if (!toDelete.has(table)) continue;
      try {
        await syncOneTable(pool, sqliteRef, table, false, true);
      } catch (err) {
        dirtyDeleteTables.add(table);
        status.lastError = `[${table}] ${getSafeErrorMessage(err)}`;
        console.error(`[Supabase] Échec suppression table "${table}":`, getSafeErrorMessage(err));
      }
    }
    status.reachable = true;
    status.lastSyncAt = new Date().toISOString();
    if (dirtyUpsertTables.size === 0 && dirtyDeleteTables.size === 0) {
      status.lastError = null;
    }
  } finally {
    isFlushing = false;
    status.pendingTables = new Set([...dirtyUpsertTables, ...dirtyDeleteTables]).size;
    if (status.pendingTables > 0) {
      scheduleFlush(false);
    }
  }
}

export async function initializeSupabasePersistence(db: Database.Database): Promise<void> {
  sqliteRef = db;
  status.configured = isSupabaseConfigured();
  if (!status.configured) {
    status.hydrated = true;
    status.hydrating = false;
    status.bridgeReady = true;
    return;
  }

  const pool = getSupabasePool();
  if (!pool) {
    status.hydrated = true;
    status.bridgeReady = true;
    return;
  }

  status.hydrating = true;
  status.bridgeReady = false;

  const attemptInit = async (): Promise<boolean> => {
    try {
      await ensureSupabaseSchema(pool);
      const remoteCoreCount = await countRemoteCoreRows(pool);
      const localCoreCount = countLocalCoreRows(db);

      if (remoteCoreCount > 0) {
        // Supabase already has data -> NEVER overwrite it, hydrate local runtime from Supabase
        await hydrateLocalFromSupabase(pool, db);
      } else if (localCoreCount > 0) {
        // Supabase is truly empty -> one-time additive seed (ON CONFLICT DO NOTHING)
        await seedEmptySupabaseFromLocal(pool, db);
      } else {
        // Both empty -> initialize empty PK tracking maps
        for (const table of SUPABASE_TABLES_IN_ORDER) {
          knownRemotePks.set(table, new Set());
          status.tableCounts[table] = 0;
        }
      }

      status.reachable = true;
      status.hydrated = true;
      status.hydrating = false;
      status.bridgeReady = true;
      status.lastError = null;
      status.lastSyncAt = new Date().toISOString();
      return true;
    } catch (err) {
      const msg = getSafeErrorMessage(err);
      status.reachable = false;
      status.lastError = msg;
      console.error('[Supabase] Connexion/hydratation échouée :', msg);
      return false;
    }
  };

  let ok = false;
  for (let i = 0; i < 3; i++) {
    ok = await attemptInit();
    if (ok) break;
    await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
  }

  if (!ok) {
    status.hydrating = false;
    // Keep bridgeReady false if local DB is empty so MT5 receives 503 retryable instead of fake 401
    status.bridgeReady = countLocalCoreRows(db) > 0;
    if (!reconnectTimer) {
      reconnectTimer = setInterval(async () => {
        if (status.hydrated && status.reachable) {
          if (reconnectTimer) {
            clearInterval(reconnectTimer);
            reconnectTimer = null;
          }
          return;
        }
        const reconnected = await attemptInit();
        if (reconnected && reconnectTimer) {
          clearInterval(reconnectTimer);
          reconnectTimer = null;
        }
      }, 15_000);
    }
  }
}
