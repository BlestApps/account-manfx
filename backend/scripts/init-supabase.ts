import 'dotenv/config';
import pg from 'pg';

const EXPECTED_TABLES = [
  'platform_secrets',
  'app_migrations',
  'sync_tombstones',
  'users',
  'sessions',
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

async function main() {
  const connectionString = (process.env.DIRECT_URL || process.env.DATABASE_URL || '').trim();
  if (!connectionString) {
    console.error('DIRECT_URL ou DATABASE_URL manquant dans .env (Supabase PostgreSQL).');
    process.exit(1);
  }

  const client = new pg.Client({
    connectionString,
    ssl: /supabase\.co|pooler\.supabase\.com|sslmode=require/i.test(connectionString)
      ? { rejectUnauthorized: false }
      : undefined,
  });

  await client.connect();
  try {
    const tablesRes = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
    );
    const existing = new Set(tablesRes.rows.map((r) => r.table_name));
    const missing = EXPECTED_TABLES.filter((t) => !existing.has(t));

    console.log(`Tables publiques trouvées : ${existing.size}/${EXPECTED_TABLES.length}`);
    if (missing.length > 0) {
      console.error(`Tables manquantes (${missing.length}) : ${missing.join(', ')}`);
      console.error('Exécutez backend/supabase/0001_init_supabase.sql dans Supabase SQL Editor.');
      process.exitCode = 1;
      return;
    }

    for (const table of ['users', 'mt5_accounts', 'signals', 'trade_executions', 'bridge_commands']) {
      const cnt = await client.query<{ c: string }>(`SELECT COUNT(*)::text AS c FROM "${table}"`);
      console.log(`- ${table}: ${cnt.rows[0]?.c || '0'} ligne(s)`);
    }

    const dupRes = await client.query<{ owner_user_id: number | null; login: string; cnt: string }>(
      `SELECT owner_user_id, login, COUNT(*)::text AS cnt
       FROM mt5_accounts
       GROUP BY owner_user_id, login
       HAVING COUNT(*) > 1`
    );
    if (dupRes.rows.length > 0) {
      console.warn('ATTENTION — Doublons de login MT5 détectés :');
      for (const row of dupRes.rows) {
        console.warn(`  owner=${row.owner_user_id} login=${row.login} (${row.cnt} comptes)`);
      }
    } else {
      console.log('Aucun doublon de login MT5 détecté.');
    }

    const encRes = await client.query<{ missing_enc: string }>(
      `SELECT COUNT(*)::text AS missing_enc FROM mt5_accounts WHERE COALESCE(bridge_token_enc, '') = ''`
    );
    if (Number(encRes.rows[0]?.missing_enc || 0) > 0) {
      console.warn(
        `Info : ${encRes.rows[0].missing_enc} compte(s) MT5 n'ont pas encore de bridge_token_enc (régénérez leur jeton une fois pour l'EA clé en main v4.31).`
      );
    }
    console.log('Vérification Supabase PostgreSQL OK.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Erreur vérification Supabase :', err instanceof Error ? err.message : err);
  process.exit(1);
});
