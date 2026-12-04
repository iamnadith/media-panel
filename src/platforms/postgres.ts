import {
  ACTIVE_POSTGRES_URL,
  POSTGRES_PROVIDER,
  POSTGRES_SSL_ENABLED,
} from '@/app/config';
import { removeParamsFromUrl } from '@/utility/url';
import { Pool, type PoolClient, type PoolConfig, type QueryResultRow } from 'pg';

const SUPABASE_LOCK_LEASE_MS = 10 * 60 * 1000;
const SUPABASE_LOCK_RENEW_MS = 60 * 1000;
const SUPABASE_LOCK_WAIT_MS = 100;
const SUPABASE_LOCK_MAX_WAIT_MS = 10 * 60 * 1000;
const SUPABASE_TRANSACTION_POOL_IDLE_MS = 60_000;

const usesSupabaseTransactionPool = POSTGRES_PROVIDER === 'supabase' &&
  new URL(ACTIVE_POSTGRES_URL).port === '6543';

const poolOptions: PoolConfig = {
  // Keep the app-to-pooler socket warm between page visits. Supavisor returns
  // the database connection to its own pool after each transaction.
  ...(usesSupabaseTransactionPool && {
    idleTimeoutMillis: SUPABASE_TRANSACTION_POOL_IDLE_MS,
  }),
  ...ACTIVE_POSTGRES_URL && {
    connectionString: removeParamsFromUrl(
      ACTIVE_POSTGRES_URL,
      ['sslmode'],
    ),
  },
  // Supabase transaction poolers can present a certificate chain that Node's
  // bundled CA store cannot validate. Keep the connection encrypted while
  // accepting that provider-specific chain. Neon continues to use strict TLS.
  ...POSTGRES_SSL_ENABLED && {
    ssl: POSTGRES_PROVIDER === 'supabase'
      ? { rejectUnauthorized: false }
      : true,
  },
};

const createPool = () => {
  const pool = new Pool(poolOptions);
  pool.on('error', (error: Error & { code?: string }) => {
    // pg removes failed idle clients and reconnects on demand.
    console.warn('Idle Postgres connection closed', error.code ?? error.name);
  });
  return pool;
};

// A self-hosted Next.js process can load separate copies of this module for
// Proxy and route rendering. Share sockets, while each bundle still runs its
// own authorization and queries. Separate Node processes retain their own pool.
const registry = globalThis as typeof globalThis & {
  __mediaPanelPostgresPools?: Map<string, Pool>
};
const pools: Map<string, Pool> = registry.__mediaPanelPostgresPools ??= new Map();
const poolKey = JSON.stringify(poolOptions);
const pool = pools.get(poolKey) ?? createPool();
pools.set(poolKey, pool);

const connect = () => pool.connect().catch((error: unknown) => {
  // Supavisor can time out while authenticating a new socket. A single
  // reconnect here is safe because no statement has reached the database.
  if (usesSupabaseTransactionPool && error instanceof Error &&
    'code' in error && error.code === '08006' && error.message.startsWith('(EAUTHTIMEOUT)')) {
    return pool.connect();
  }
  throw error;
});

export type Primitive =
  | string
  | number
  | boolean
  | undefined
  | null
  | readonly (string | number | boolean | null)[];

export const query = async <T extends QueryResultRow = any>(
  queryString: string,
  values: Primitive[] = [],
) => {
  const client = await connect();
  try {
    return await client.query<T>(queryString, values);
  } finally {
    client.release();
  }
};

export const withPostgresAdvisoryLock = async <T>(
  lockA: number,
  lockB: number,
  callback: () => Promise<T>,
) => {
  if (POSTGRES_PROVIDER === 'supabase') {
    const token = crypto.randomUUID();
    await query(`
      CREATE TABLE IF NOT EXISTS media_panel_lock (
        lock_a INTEGER NOT NULL,
        lock_b INTEGER NOT NULL,
        lock_token TEXT NOT NULL,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        PRIMARY KEY (lock_a, lock_b)
      )
    `);
    await query('ALTER TABLE media_panel_lock ENABLE ROW LEVEL SECURITY');
    await query('REVOKE ALL ON TABLE media_panel_lock FROM PUBLIC');
    await query('REVOKE ALL ON TABLE media_panel_lock FROM anon, authenticated');

    const startedAt = Date.now();
    let acquired = false;
    while (!acquired) {
      const result = await query<{ lock_token: string }>(`
        INSERT INTO media_panel_lock (
          lock_a,
          lock_b,
          lock_token,
          expires_at
        ) VALUES ($1, $2, $3, now() + ($4 || ' milliseconds')::interval)
        ON CONFLICT (lock_a, lock_b) DO UPDATE SET
          lock_token=EXCLUDED.lock_token,
          expires_at=EXCLUDED.expires_at
        WHERE media_panel_lock.expires_at < now()
        RETURNING lock_token
      `, [lockA, lockB, token, String(SUPABASE_LOCK_LEASE_MS)]);
      acquired = result.rows[0]?.lock_token === token;
      if (acquired) { break; }
      if (Date.now() - startedAt >= SUPABASE_LOCK_MAX_WAIT_MS) {
        throw new Error('Timed out waiting for Supabase transaction-pool lock');
      }
      await new Promise(resolve => setTimeout(resolve, SUPABASE_LOCK_WAIT_MS));
    }

    const renewal = setInterval(() => {
      void query(`
        UPDATE media_panel_lock
        SET expires_at=now() + ($1 || ' milliseconds')::interval
        WHERE lock_a=$2 AND lock_b=$3 AND lock_token=$4
      `, [
        String(SUPABASE_LOCK_LEASE_MS),
        lockA,
        lockB,
        token,
      ]).catch(() => undefined);
    }, SUPABASE_LOCK_RENEW_MS);
    try {
      return await callback();
    } finally {
      clearInterval(renewal);
      await query(`
        DELETE FROM media_panel_lock
        WHERE lock_a=$1 AND lock_b=$2 AND lock_token=$3
      `, [lockA, lockB, token]).catch(() => undefined);
    }
  }
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1, $2)', [lockA, lockB]);
    return await callback();
  } finally {
    await client
      .query('SELECT pg_advisory_unlock($1, $2)', [lockA, lockB])
      .catch(() => undefined);
    client.release();
  }
};

export const withPostgresTransaction = async <T>(
  callback: (client: PoolClient) => Promise<T>,
) => {
  const client = await connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};

export const sql = <T extends QueryResultRow>(
  strings: TemplateStringsArray,
  ...values: Primitive[]
) => {
  if (!isTemplateStringsArray(strings) || !Array.isArray(values)) {
    throw new Error('Invalid template literal argument');
  }

  let result = strings[0] ?? '';

  for (let i = 1; i < strings.length; i++) {
    result += `$${i}${strings[i] ?? ''}`;
  }

  return query<T>(result, values);
};

const isTemplateStringsArray = (
  strings: unknown,
): strings is TemplateStringsArray => {
  return (
    Array.isArray(strings) && 'raw' in strings && Array.isArray(strings.raw)
  );
};

export const testDatabaseConnection = async () =>
  query('SELECt COUNT(*) FROM pg_stat_user_tables');
