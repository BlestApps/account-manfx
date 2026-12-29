import 'dotenv/config';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import pg from 'pg';

// Parent-before-child insertion order to satisfy all PostgreSQL foreign keys
const TABLES_IN_ORDER = [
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
];

function resolveSqlitePath(): string {
  const custom = (process.env.SQLITE_SOURCE_PATH || '').trim();
  if (custom) return path.resolve(custom);
  const dataDir = process.env.DATA_DIR?.trim()
    ? path.resolve(process.env.DATA_DIR.trim())
    : path.resolve(process.cwd(), '..', 'data');
  const candidates = [
    path.join(dataDir, 'account_manager.db'),
    path.resolve(process.cwd(), 'data', 'account_manager.db'),
    path.resolve(process.cwd(), '..', 'data', 'account_manager.db'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return candidates[0];
}

async function main() {
  const pgUrl = (process.env.DIRECT_URL || process.env.DATABASE_URL || '').trim();
  if (!pgUrl) {
    console.error('DIRECT_URL ou DATABASE_URL manquant dans .env.');
    process.exit(1);
  }
  const sqlitePath = resolveSqlitePath();
  if (!fs.existsSync(sqlitePath)) {
    console.error(`Base SQLite introuvable : ${sqlitePath}`);
    console.error('Définissez SQLITE_SOURCE_PATH=/chemin/vers/account_manager.db');
    process.exit(1);
  }

  console.log(`Source SQLite : ${sqlitePath}`);
  const sqlite = new Database(sqlitePath, { readonly: true });
  const pgClient = new pg.Client({
    connectionString: pgUrl,
    ssl: /supabase\.co|pooler\.supabase\.com|sslmode=require/i.test(pgUrl)
      ? { rejectUnauthorized: false }
      : undefined,
  });
  await pgClient.connect();

  try {
    await pgClient.query('BEGIN');
    for (const table of TABLES_IN_ORDER) {
      const existsRow = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table) as { name: string } | undefined;
      if (!existsRow) {
        console.log(`- [skip] ${table} (absente en SQLite)`);
        continue;
      }

      const pgColsRes = await pgClient.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
        [table]
      );
      const pgColSet = new Set(pgColsRes.rows.map((r) => r.column_name));
      if (pgColSet.size === 0) {
        console.log(`- [skip] ${table} (absente en PostgreSQL)`);
        continue;
      }

      const rows = sqlite.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[];
      if (rows.length === 0) {
        console.log(`- ${table}: 0 ligne`);
        continue;
      }

      const pkRes = await pgClient.query<{ attname: string }>(
        `SELECT a.attname
         FROM pg_index i
         JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
         WHERE i.indrelid = $1::regclass AND i.indisprimary`,
        [`public."${table}"`]
      );
      const pkCols = pkRes.rows.map((r) => r.attname);

      const commonCols = Object.keys(rows[0]).filter((c) => pgColSet.has(c));
      if (commonCols.length === 0) continue;

      const quotedCols = commonCols.map((c) => `"${c}"`).join(', ');
      const placeholders = commonCols.map((_, idx) => `$${idx + 1}`).join(', ');
      const conflictClause =
        pkCols.length > 0
          ? `ON CONFLICT (${pkCols.map((c) => `"${c}"`).join(', ')}) DO UPDATE SET ${commonCols
              .filter((c) => !pkCols.includes(c))
              .map((c) => `"${c}" = EXCLUDED."${c}"`)
              .join(', ')}`
          : 'ON CONFLICT DO NOTHING';
      const hasUpdatable = commonCols.some((c) => !pkCols.includes(c));
      const finalSql =
        `INSERT INTO "${table}" (${quotedCols}) VALUES (${placeholders}) ` +
        (hasUpdatable ? conflictClause : 'ON CONFLICT DO NOTHING');

      let migrated = 0;
      for (const row of rows) {
        const values = commonCols.map((c) => {
          const val = row[c];
          if (val === undefined) return null;
          return val;
        });
        await pgClient.query(finalSql, values);
        migrated++;
      }

      if (pgColSet.has('id')) {
        await pgClient.query(
          `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM "${table}"), 1), (SELECT COUNT(*) > 0 FROM "${table}"))`,
          [`public."${table}"`]
        );
      }

      console.log(`- ${table}: ${migrated} ligne(s) importée(s)`);
    }
    await pgClient.query('COMMIT');
    console.log('Migration SQLite -> Supabase PostgreSQL terminée avec succès.');
  } catch (err) {
    await pgClient.query('ROLLBACK');
    console.error('Migration annulée (ROLLBACK) :', err instanceof Error ? err.message : err);
    process.exit(1);
  } finally {
    sqlite.close();
    await pgClient.end();
  }
}

main();
