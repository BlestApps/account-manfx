import pg from 'pg';

const { Pool } = pg;

let sharedPool: pg.Pool | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean((process.env.DATABASE_URL || process.env.DIRECT_URL || '').trim());
}

export function getSupabasePool(): pg.Pool | null {
  const connectionString = (process.env.DATABASE_URL || process.env.DIRECT_URL || '').trim();
  if (!connectionString) return null;
  if (!sharedPool) {
    const needsSsl =
      /supabase\.co|pooler\.supabase\.com/i.test(connectionString) ||
      /sslmode=require/i.test(connectionString);
    sharedPool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 8_000,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
    });
  }
  return sharedPool;
}

export async function checkSupabaseHealth(): Promise<{
  configured: boolean;
  reachable: boolean;
  tablesFound?: number;
  error?: string;
}> {
  if (!isSupabaseConfigured()) {
    return { configured: false, reachable: false };
  }
  const pool = getSupabasePool();
  if (!pool) return { configured: false, reachable: false };
  try {
    const res = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM information_schema.tables WHERE table_schema = 'public'`
    );
    return {
      configured: true,
      reachable: true,
      tablesFound: Number(res.rows[0]?.cnt || 0),
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      error: err instanceof Error ? err.message.slice(0, 140) : 'Erreur connexion PostgreSQL',
    };
  }
}
