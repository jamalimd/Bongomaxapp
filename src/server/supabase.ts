import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { db } from './db.ts';
import { decryptSecret, isValidSafeHttpUrl, maskSecret } from './security.ts';

export function getSupabaseCredentials(): {
  url: string;
  serviceRoleKey: string;
  source: 'env' | 'settings' | 'none';
} {
  const envUrl = (process.env.SUPABASE_URL || '').trim();
  const envKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (envUrl && envKey && isValidSafeHttpUrl(envUrl)) {
    return { url: envUrl, serviceRoleKey: envKey, source: 'env' };
  }

  const urlRow = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'supabase_url'")
    .get() as { value: string } | undefined;
  const keyRow = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'supabase_service_role_encrypted'")
    .get() as { value: string } | undefined;

  const savedUrl = (urlRow?.value || '').trim();
  const savedKey = keyRow?.value ? decryptSecret(keyRow.value).trim() : '';

  if (savedUrl && savedKey && isValidSafeHttpUrl(savedUrl)) {
    return { url: savedUrl, serviceRoleKey: savedKey, source: 'settings' };
  }

  return { url: savedUrl || envUrl, serviceRoleKey: '', source: 'none' };
}

export function getSupabaseStatus(): {
  configured: boolean;
  url: string;
  maskedKey: string;
  source: 'env' | 'settings' | 'none';
} {
  const creds = getSupabaseCredentials();
  return {
    configured: Boolean(creds.url && creds.serviceRoleKey),
    url: creds.url,
    maskedKey: maskSecret(creds.serviceRoleKey),
    source: creds.source,
  };
}

export function getSupabaseAdminClient(
  overrideUrl?: string,
  overrideKey?: string,
): SupabaseClient | null {
  const creds = getSupabaseCredentials();
  const url = (overrideUrl !== undefined ? overrideUrl : creds.url).trim();
  const key = (overrideKey !== undefined ? overrideKey : creds.serviceRoleKey).trim();
  if (!url || !key || !isValidSafeHttpUrl(url)) return null;

  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

const SYNC_TABLES = [
  'users',
  'auth_sessions',
  'notifications',
  'subscription_plans',
  'media_items',
  'digital_products',
  'bot_templates',
  'channels',
  'announcements',
  'advertisements',
  'payment_methods',
  'transactions',
  'purchases',
  'bot_deployments',
] as const;

// --- after-write sync hook ---------------------------------------------------
let syncSoonTimer: ReturnType<typeof setTimeout> | null = null;
const syncedTablePattern = new RegExp(
  `^\\s*(?:INSERT\\s+INTO|UPDATE|DELETE\\s+FROM|REPLACE\\s+INTO)\\s+["']?(${SYNC_TABLES.join('|')})["']?\\b`,
  'i',
);

export function scheduleSupabaseSyncSoon(delayMs = 5000): void {
  if (syncSoonTimer) return;
  syncSoonTimer = setTimeout(() => {
    syncSoonTimer = null;
    syncAllTablesToSupabase().catch(() => {});
  }, delayMs);
  syncSoonTimer.unref?.();
}

// Wrap db.prepare so writes on synced tables trigger a debounced sync shortly after.
const __originalPrepare = db.prepare.bind(db) as (sql: string, options?: unknown) => ReturnType<typeof db.prepare>;
type PreparedStatement = ReturnType<typeof db.prepare>;
db.prepare = ((sql: string, options?: unknown) => {
  const stmt = __originalPrepare(sql, options);
  if (!syncedTablePattern.test(sql)) return stmt;
  const run = stmt.run.bind(stmt);
  return new Proxy(stmt, {
    get(target, prop) {
      if (prop === 'run') {
        return (...a: unknown[]) => {
          const r = (run as (...x: unknown[]) => unknown)(...a);
          scheduleSupabaseSyncSoon();
          return r;
        };
      }
      const v = Reflect.get(target, prop);
      return typeof v === 'function' ? (v as Function).bind(target) : v;
    },
  }) as PreparedStatement;
}) as typeof db.prepare;

// Self-healing schema cache: when Supabase lacks a table/column (schema drift),
// remember it and exclude from sync/restore so data keeps flowing.
const missingTables = new Set<string>();
const missingColumns: Record<string, Set<string>> = {};
const conflictTargets: Record<string, string> = {};  // table -> unique column for upsert

function conflictTargetFor(tableName: string): string {
  return conflictTargets[tableName] || 'id';
}

function noteSyncError(tableName: string, message: string): void {
  const colM = message.match(/Could not find the '([A-Za-z0-9_]+)' column/);
  if (colM) {
    (missingColumns[tableName] ||= new Set()).add(colM[1]);
    return;
  }
  const uqM = message.match(/unique constraint ["'](?:[a-z0-9_]+)_([a-z0-9_]+)_key["']/);
  if (uqM && uqM[1] !== 'id') {
    conflictTargets[tableName] = uqM[1];   // e.g. media_items_slug_key -> 'slug'
    return;
  }
  if (/does not exist|Could not find the table|schema cache/.test(message)) {
    missingTables.add(tableName);
  }
}

function colsForSupabase(tableName: string): readonly string[] {
  const skip = missingColumns[tableName];
  if (!skip || !skip.size) return RESTORE_COLUMNS[tableName] || [];
  return (RESTORE_COLUMNS[tableName] || []).filter((c) => !skip.has(c));
}

function sanitizeRowForSupabase(tableName: string, row: Record<string, unknown>): Record<string, unknown> {
  const allowed = colsForSupabase(tableName);
  const out: Record<string, unknown> = {};
  for (const col of allowed) {
    if (col in row) {
      out[col] = row[col] === undefined ? null : row[col];
    }
  }
  return out;
}

// media_items has a UNIQUE(slug): dedupe by slug, keep the highest id
function dedupeBySlug(rows: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const bySlug = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    const slug = typeof r.slug === 'string' ? r.slug : '';
    if (!slug) continue;
    const prev = bySlug.get(slug);
    if (!prev || Number(r.id) > Number(prev.id)) bySlug.set(slug, r);
  }
  return [...bySlug.values()];
}

const RESTORE_COLUMNS: Record<string, readonly string[]> = {
  users: [
    'id',
    'name',
    'username',
    'email',
    'phone',
    'password_hash',
    'role',
    'tier',
    'wallet_balance_tzs',
    'coins_balance',
    'service_credits',
    'is_banned',
    'created_at',
  ],
  auth_sessions: ['id', 'token_hash', 'user_id', 'expires_at', 'created_at'],
  notifications: ['id', 'user_id', 'title', 'message', 'is_read', 'created_at'],
  subscription_plans: [
    'id',
    'slug',
    'name',
    'audience',
    'category',
    'price_tzs',
    'billing_cycle',
    'max_bots',
    'ram_mb',
    'features_json',
    'is_active',
    'updated_at',
  ],
  media_items: [
    'id',
    'type',
    'title',
    'slug',
    'description',
    'category',
    'genre',
    'artist_or_director',
    'duration_sec',
    'release_year',
    'poster_url',
    'stream_url',
    'trailer_url',
    'download_url',
    'access_level',
    'is_trending',
    'downloadable',
    'license_note',
    'views_count',
    'created_at',
  ],
  digital_products: [
    'id',
    'title',
    'category',
    'description',
    'preview_url',
    'external_url',
    'file_name',
    'file_size_label',
    'price_tzs',
    'required_tier',
    'license_type',
    'downloads_count',
    'created_at',
  ],
  bot_templates: [
    'id',
    'name',
    'description',
    'github_repo',
    'pair_session_url',
    'avatar_url',
    'default_node_version',
    'recommended_env_json',
    'is_active',
    'created_at',
  ],
  channels: [
    'id',
    'name',
    'platform',
    'url',
    'image_url',
    'description',
    'member_count',
    'is_featured',
  ],
  announcements: ['id', 'title', 'body', 'category', 'is_pinned', 'created_at'],
  advertisements: [
    'id',
    'title',
    'subtitle',
    'cta_label',
    'target_view',
    'external_url',
    'image_url',
    'placement',
    'is_active',
    'created_at',
  ],
  payment_methods: [
    'id',
    'provider',
    'display_name',
    'instructions',
    'paybill_or_till',
    'min_amount_tzs',
    'max_amount_tzs',
    'is_enabled',
  ],
  transactions: [
    'id',
    'reference',
    'user_id',
    'type',
    'provider',
    'phone_number',
    'amount_tzs',
    'discount_tzs',
    'net_amount_tzs',
    'status',
    'receipt_number',
    'gateway_tx_id',
    'manual_reference',
    'admin_note',
    'metadata_json',
    'created_at',
  ],
  purchases: [
    'id',
    'user_id',
    'item_type',
    'item_id',
    'item_title',
    'amount_tzs',
    'coupon_code',
    'status',
    'created_at',
  ],
  bot_deployments: [
    'id',
    'user_id',
    'package_slug',
    'bot_name',
    'source_type',
    'github_repo',
    'uploaded_bundle_name',
    'node_version',
    'heroku_app_name',
    'heroku_app_id',
    'heroku_build_id',
    'connection_mode',
    'pair_code',
    'qr_payload',
    'status',
    'logs_text',
    'last_deployed_at',
    'created_at',
  ],
};

export async function testSupabaseConnection(
  overrideUrl?: string,
  overrideKey?: string,
): Promise<{
  ok: boolean;
  url?: string;
  readyTables: string[];
  missingTables: string[];
  error?: string;
}> {
  const creds = getSupabaseCredentials();
  const url = (overrideUrl !== undefined ? overrideUrl : creds.url).trim();
  const client = getSupabaseAdminClient(overrideUrl, overrideKey);
  if (!client) {
    return {
      ok: false,
      readyTables: [],
      missingTables: [...SYNC_TABLES],
      error: 'Valid SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.',
    };
  }

  try {
    const readyTables: string[] = [];
    const missingTables: string[] = [];

    for (const tbl of SYNC_TABLES) {
      const { error } = await client.from(tbl).select('id', { count: 'exact', head: true });
      if (error) {
        if (error.message.includes('Invalid API key') || error.code === 'PGRST301') {
          return {
            ok: false,
            url,
            readyTables: [],
            missingTables: [...SYNC_TABLES],
            error: `Supabase rejected service_role key: ${error.message}`,
          };
        }
        missingTables.push(tbl);
      } else {
        readyTables.push(tbl);
      }
    }

    return {
      ok: true,
      url,
      readyTables,
      missingTables,
    };
  } catch (err) {
    return {
      ok: false,
      url,
      readyTables: [],
      missingTables: [...SYNC_TABLES],
      error: err instanceof Error ? err.message : 'Unable to reach Supabase project',
    };
  }
}

export async function syncTableRowsToSupabase(
  tableName: string,
  rows: Array<Record<string, unknown>>,
): Promise<void> {
  if (!rows.length || !RESTORE_COLUMNS[tableName]) return;
  const client = getSupabaseAdminClient();
  if (!client) return;
  try {
    let cleanRows = rows.map((r) => sanitizeRowForSupabase(tableName, r));
    if (tableName === 'media_items') cleanRows = dedupeBySlug(cleanRows);
    if (!cleanRows.length || missingTables.has(tableName)) return;
    const { error } = await client.from(tableName).upsert(cleanRows, { onConflict: conflictTargetFor(tableName) });
    if (error) noteSyncError(tableName, error.message);
  } catch {
    // Non-blocking background sync
  }
}

export function syncRowInBackground(tableName: string, row: Record<string, unknown> | undefined): void {
  if (!row) return;
  void syncTableRowsToSupabase(tableName, [row]);
}

export function deleteSessionFromSupabase(tokenHash: string): void {
  const client = getSupabaseAdminClient();
  if (!client || !tokenHash) return;
  void (async () => {
    try {
      await client.from('auth_sessions').delete().eq('token_hash', tokenHash);
    } catch {
      // Non-blocking delete
    }
  })();
}

export async function restoreFromSupabaseOnStartup(): Promise<{
  restored: boolean;
  counts: Record<string, number>;
  errors: string[];
}> {
  const client = getSupabaseAdminClient();
  if (!client) {
    return { restored: false, counts: {}, errors: [] };
  }

  const counts: Record<string, number> = {};
  const errors: string[] = [];

  for (const tbl of SYNC_TABLES) {
    if (missingTables.has(tbl)) { counts[tbl] = 0; continue; }
    try {
      const { data, error } = await client.from(tbl).select('*').limit(5000);
      if (error) {
        noteSyncError(tbl, error.message);
        errors.push(`${tbl}: ${error.message}`);
        continue;
      }
      if (!data || data.length === 0) {
        counts[tbl] = 0;
        continue;
      }

      const cols = RESTORE_COLUMNS[tbl];
      if (!cols || cols.length === 0) {
        counts[tbl] = 0;
        continue;
      }

      // Build safe parameterized upsert statement from allowlisted column names only
      const activeCols = cols.filter((c) => !(missingColumns[tbl] || new Set()).has(c));
      if (activeCols.length === 0) {
        counts[tbl] = 0;
        continue;
      }
      const placeholders2 = activeCols.map(() => '?').join(', ');
      const updateClause2 = activeCols
        .filter((c) => c !== 'id')
        .map((c) => `${c} = excluded.${c}`)
        .join(', ');
      const sql2 =
        tbl === 'users'
          ? `INSERT INTO users (${activeCols.join(', ')}) VALUES (${placeholders2})
             ON CONFLICT(id) DO UPDATE SET ${updateClause2}`
          : tbl === 'auth_sessions'
          ? `INSERT OR REPLACE INTO auth_sessions (${activeCols.join(', ')}) VALUES (${placeholders2})`
          : `INSERT INTO ${tbl} (${activeCols.join(', ')}) VALUES (${placeholders2})
             ON CONFLICT(id) DO UPDATE SET ${updateClause2}`;
      const stmt = db.prepare(sql2);
      let restoredCount = 0;

      for (const remoteRow of data as Array<Record<string, unknown>>) {
        try {
          if (tbl === 'users') {
            const email = typeof remoteRow.email === 'string' ? remoteRow.email : '';
            const remoteId = Number(remoteRow.id);
            const username =
              typeof remoteRow.username === 'string' && remoteRow.username.trim()
                ? remoteRow.username.trim()
                : null;
            // Remove conflicting local seed user with same email/username but different ID
            if (email) {
              const dup = db
                .prepare('SELECT id FROM users WHERE email = ? AND id != ?')
                .get(email, remoteId) as { id: number } | undefined;
              if (dup) {
                db.prepare('DELETE FROM users WHERE id = ?').run(dup.id);
              }
            }
            if (username) {
              const dupU = db
                .prepare('SELECT id FROM users WHERE username = ? AND id != ?')
                .get(username, remoteId) as { id: number } | undefined;
              if (dupU) {
                db.prepare('DELETE FROM users WHERE id = ?').run(dupU.id);
              }
            }
          }

          const values = activeCols.map((col) => {
            const val = remoteRow[col];
            if (val === undefined || val === null) {
              if (col === 'username') return null;
              if (col === 'coins_balance' || col === 'wallet_balance_tzs' || col === 'service_credits' || col === 'is_banned' || col === 'is_read' || col === 'is_active' || col === 'is_trending' || col === 'downloadable' || col === 'views_count' || col === 'duration_sec' || col === 'downloads_count' || col === 'is_featured' || col === 'is_pinned' || col === 'is_enabled') return 0;
              return '';
            }
            if (typeof val === 'boolean') return val ? 1 : 0;
            if (typeof val === 'object') return JSON.stringify(val);
            return val as string | number;
          });
          stmt.run(...values);
          restoredCount += 1;
        } catch {
          // Skip individual incompatible row without halting startup
        }
      }

      counts[tbl] = restoredCount;
    } catch (err) {
      errors.push(`${tbl}: ${err instanceof Error ? err.message : 'Restore failed'}`);
    }
  }

  return { restored: true, counts, errors };
}

export async function syncAllTablesToSupabase(): Promise<{
  ok: boolean;
  syncedCounts: Record<string, number>;
  errors: string[];
}> {
  const client = getSupabaseAdminClient();
  if (!client) {
    return { ok: false, syncedCounts: {}, errors: ['Supabase credentials not configured.'] };
  }

  const syncedCounts: Record<string, number> = {};
  const errors: string[] = [];

  for (const tbl of SYNC_TABLES) {
    if (missingTables.has(tbl)) { syncedCounts[tbl] = 0; continue; }
    try {
      const rows = db.prepare(`SELECT * FROM ${tbl}`).all() as Array<Record<string, unknown>>;
      if (rows.length > 0) {
        let cleanRows = rows.map((r) => sanitizeRowForSupabase(tbl, r));
        if (tbl === 'media_items') {
          cleanRows = dedupeBySlug(cleanRows);
          // same slug with different local id -> delete stale remote rows first (avoids pkey conflict)
          const mismatchIds: number[] = [];
          for (const r of cleanRows) {
            const slug = typeof r.slug === 'string' ? r.slug : '';
            const rid = Number(r.id);
            if (!slug) continue;
            const { data } = await client.from('media_items').select('id,slug').eq('slug', slug);
            for (const d of data || []) {
              if (Number(d.id) !== rid) mismatchIds.push(Number(d.id));
            }
          }
          if (mismatchIds.length) {
            await client.from('media_items').delete().in('id', mismatchIds);
          }
        }
        const { error } = await client.from(tbl).upsert(cleanRows, { onConflict: conflictTargetFor(tbl) });
        if (error) {
          noteSyncError(tbl, error.message);
          errors.push(`${tbl}: ${error.message}`);
        } else {
          syncedCounts[tbl] = cleanRows.length;
        }
      } else {
        syncedCounts[tbl] = 0;
      }
    } catch (err) {
      errors.push(`${tbl}: ${err instanceof Error ? err.message : 'Sync failed'}`);
    }
  }

  return { ok: errors.length === 0, syncedCounts, errors };
}

export async function uploadBufferToSupabaseStorage(
  bucket: string,
  objectPath: string,
  buffer: Buffer,
  contentType: string,
): Promise<string | null> {
  const client = getSupabaseAdminClient();
  if (!client) return null;
  try {
    await client.storage.createBucket(bucket, { public: true }).catch(() => {});
    const { error } = await client.storage.from(bucket).upload(objectPath, buffer, {
      contentType,
      upsert: true,
    });
    if (error) return null;
    const { data } = client.storage.from(bucket).getPublicUrl(objectPath);
    return data.publicUrl || null;
  } catch {
    return null;
  }
}
