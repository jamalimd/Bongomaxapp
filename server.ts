import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { db, initializeDatabase, mediaUploadsDirectory, uploadsDirectory } from './src/server/db.ts';
import {
  analyzeRepository,
  controlHerokuApp,
  fetchHerokuLogs,
  getConfigVars,
  getHerokuApiKey,
  getHerokuKeyStatus,
  getHerokuTeam,
  normalizeHerokuApiKey,
  parseGithubUrl,
  runDeployment,
  updateConfigVars,
  verifyHerokuAccount,
  type DeploymentJob,
} from './src/server/heroku.ts';
import {
  buildHarakaWebhookUrl,
  getHarakaPayApiKey,
  getHarakaPayStatus,
  HARAKAPAY_MAX_AMOUNT_TZS,
  HARAKAPAY_MIN_AMOUNT_TZS,
  harakaCheckStatus,
  harakaCollect,
  harakaGetBalance,
  newHarakaReference,
  normalizeHarakaPhone,
} from './src/server/harakapay.ts';
import { ensureSampleMp4, ensureSampleWav, streamFileWithRange } from './src/server/mediaAssets.ts';
import {
  encryptSecret,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  isValidGithubRepoUrl,
  isValidSafeHttpUrl,
  resolveSafePath,
  sanitizeText,
  validatePublicUrlWithDns,
  verifyPassword,
} from './src/server/security.ts';
import {
  deleteSessionFromSupabase,
  getSupabaseCredentials,
  getSupabaseStatus,
  restoreFromSupabaseOnStartup,
  syncAllTablesToSupabase,
  syncRowInBackground,
  testSupabaseConnection,
  uploadBufferToSupabaseStorage,
} from './src/server/supabase.ts';

initializeDatabase();

function resolvePort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const parsed = Number(process.argv[portFlagIdx + 1]);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT);
  if (Number.isInteger(defaultAppPort) && defaultAppPort > 0) {
    return defaultAppPort;
  }
  const nginxPort = Number(process.env.NGINX_PORT);
  const envPort = Number(process.env.PORT);
  if (Number.isInteger(envPort) && envPort > 0 && envPort !== nginxPort) {
    return envPort;
  }
  return 3000;
}

const COIN_PRICE_TZS = 100;
const MIN_COINS_TOPUP = 5;
const MAX_COINS_TOPUP = 200;
const BOT_DEPLOY_COST_COINS = 10;

const app = express();
const PORT = resolvePort();

app.set('trust proxy', 1);
app.disable('x-powered-by');

interface RawBodyRequest extends Request {
  rawBody?: string;
}

interface AuthUser {
  id: number;
  name: string;
  username?: string;
  email: string;
  phone: string;
  role: 'user' | 'moderator' | 'admin' | 'super_admin';
  tier: 'FREE' | 'PREMIUM' | 'VIP';
  wallet_balance_tzs: number;
  coins_balance: number;
  service_credits: number;
  is_banned: number;
  created_at: string;
}

interface AuthRequest extends RawBodyRequest {
  authUser?: AuthUser;
  authTokenHash?: string;
}

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(
  express.json({
    limit: '64mb',
    verify: (req, _res, buf) => {
      (req as RawBodyRequest).rawBody = buf.toString('utf8');
    },
  }),
);

// Sliding-window rate limiter
const rateBuckets = new Map<string, number[]>();
function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.ip || 'unknown'}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const history = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    history.push(now);
    rateBuckets.set(key, history);
    next();
  };
}

const authLimiter = createRateLimiter(25, 60_000);
const apiLimiter = createRateLimiter(180, 60_000);
app.use('/api', apiLimiter);

const SESSION_COOKIE_NAME = 'bpa_session';
const SESSION_MAX_AGE_SEC = 7 * 24 * 60 * 60;

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
    'HttpOnly',
    ...(isHttps ? ['Secure', 'SameSite=None', 'Partitioned'] : ['SameSite=Lax']),
  ];
  res.append('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    ...(isHttps ? ['Secure', 'SameSite=None', 'Partitioned'] : ['SameSite=Lax']),
  ];
  res.append('Set-Cookie', attrs.join('; '));
}

function hasValidCookieCsrf(req: Request): boolean {
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
    const host = String(req.headers.host || '').trim().toLowerCase();
    return Boolean(originHost && (originHost === forwardedHost || originHost === host));
  } catch {
    return false;
  }
}

function getUserFromBearer(req: Request): { user: AuthUser; tokenHash: string; source: 'bearer' | 'cookie' } | null {
  let rawToken = '';
  let source: 'bearer' | 'cookie' = 'bearer';

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice('Bearer '.length).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      rawToken = cookies[SESSION_COOKIE_NAME];
      source = 'cookie';
    }
  }
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.username, u.email, u.phone, u.role, u.tier, u.wallet_balance_tzs, COALESCE(u.coins_balance, 0) as coins_balance, u.service_credits, u.is_banned, u.created_at
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > datetime('now')`,
    )
    .get(tokenHash) as AuthUser | undefined;
  if (!row || row.is_banned) return null;
  return { user: row, tokenHash, source };
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const resolved = getUserFromBearer(req);
  if (!resolved) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  if (
    resolved.source === 'cookie' &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase()) &&
    !hasValidCookieCsrf(req)
  ) {
    res.status(403).json({ error: 'Request origin check failed.' });
    return;
  }
  req.authUser = resolved.user;
  req.authTokenHash = resolved.tokenHash;
  next();
}

function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!['admin', 'super_admin', 'moderator'].includes(req.authUser.role)) {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

function requireSuperOrAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!['admin', 'super_admin'].includes(req.authUser.role)) {
    res.status(403).json({ error: 'Full Admin privileges required.' });
    return;
  }
  next();
}

function createSessionForUser(userId: number): string {
  const token = generateOpaqueToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SEC * 1000).toISOString();
  const info = db
    .prepare('INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(tokenHash, userId, expiresAt);
  const sessRow = db
    .prepare('SELECT id, token_hash, user_id, expires_at, created_at FROM auth_sessions WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as Record<string, unknown> | undefined;
  syncRowInBackground('auth_sessions', sessRow);
  return token;
}

function tierRank(tier: string): number {
  if (tier === 'VIP') return 3;
  if (tier === 'PREMIUM') return 2;
  return 1;
}

function getUserBotQuota(userId: number, userTier: string): { maxBots: number; activeBots: number } {
  let maxBots = userTier === 'VIP' ? 3 : userTier === 'PREMIUM' ? 1 : 0;
  const activePlans = db
    .prepare(
      `SELECT sp.max_bots
       FROM user_subscriptions us
       JOIN subscription_plans sp ON sp.id = us.plan_id
       WHERE us.user_id = ? AND us.status = 'active' AND us.expires_at > datetime('now')`,
    )
    .all(userId) as Array<{ max_bots: number }>;

  for (const p of activePlans) {
    maxBots = Math.max(maxBots, p.max_bots);
  }
  const activeBots = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM bot_deployments WHERE user_id = ? AND status != 'deleted'")
      .get(userId) as { cnt: number }
  ).cnt;
  return { maxBots, activeBots };
}

function getPublicSettings(): Record<string, string> {
  const rows = db
    .prepare('SELECT key, value FROM platform_settings WHERE is_secret = 0')
    .all() as Array<{ key: string; value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

// ==========================================
// AUTHENTICATION & SECRET ADMIN LOGIN (/jamal)
// ==========================================

app.post('/api/jamal/login', authLimiter, (req, res) => {
  const username = sanitizeText(req.body?.username, 60).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }

  const envUser = (process.env.ADMIN_USERNAME || '').trim().toLowerCase();
  const envPass = (process.env.ADMIN_PASSWORD || '').trim();

  let row = db
    .prepare(
      "SELECT id, name, username, email, phone, password_hash, role, tier, wallet_balance_tzs, COALESCE(coins_balance, 0) as coins_balance, service_credits, is_banned, created_at FROM users WHERE LOWER(username) = ? AND role IN ('admin', 'super_admin', 'moderator')",
    )
    .get(username) as (AuthUser & { password_hash: string }) | undefined;

  let valid = false;
  if (envUser && envPass) {
    const uMatch = username === envUser;
    const a = Buffer.from(password);
    const b = Buffer.from(envPass);
    valid = uMatch && a.length === b.length && crypto.timingSafeEqual(a, b);
    if (valid && !row) {
      db.prepare(
        `INSERT INTO users (name, username, email, phone, password_hash, role, tier, wallet_balance_tzs, coins_balance, service_credits)
         VALUES (?, ?, ?, '', ?, 'super_admin', 'VIP', 100000, 100, 10)
         ON CONFLICT(email) DO UPDATE SET username = excluded.username, role = 'super_admin', tier = 'VIP', coins_balance = MAX(coins_balance, 100)`,
      ).run('BongoPlay Administrator', envUser, `${envUser}@jamalitech.local`, hashPassword(envPass));
      row = db
        .prepare(
          "SELECT id, name, username, email, phone, password_hash, role, tier, wallet_balance_tzs, COALESCE(coins_balance, 0) as coins_balance, service_credits, is_banned, created_at FROM users WHERE LOWER(username) = ? AND role IN ('admin', 'super_admin', 'moderator')",
        )
        .get(envUser) as (AuthUser & { password_hash: string }) | undefined;
    }
  } else if (row) {
    valid = verifyPassword(password, row.password_hash);
  }

  if (!valid || !row) {
    res.status(401).json({ error: 'Invalid administrator credentials.' });
    return;
  }
  if (row.is_banned) {
    res.status(403).json({ error: 'Administrator account is disabled.' });
    return;
  }

  const token = createSessionForUser(row.id);
  setSessionCookie(req, res, token);
  const { password_hash: _pw, ...safeUser } = row;
  res.json({ token, user: safeUser });
});

app.post('/api/auth/register', authLimiter, (req, res) => {
  const name = sanitizeText(req.body?.name, 80);
  const email = sanitizeText(req.body?.email, 120).toLowerCase();
  const phone = sanitizeText(req.body?.phone, 24);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!name || !email || !email.includes('@')) {
    res.status(400).json({ error: 'Please provide your full name and a valid email address.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const pwHash = hashPassword(password);
  const info = db
    .prepare(
      "INSERT INTO users (name, email, phone, password_hash, role, tier, wallet_balance_tzs, service_credits) VALUES (?, ?, ?, ?, 'user', 'FREE', 0, 0)",
    )
    .run(name, email, phone, pwHash);
  const userId = Number(info.lastInsertRowid);

  const notifInfo = db
    .prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)')
    .run(
      userId,
      'Welcome to BongoPlayApp',
      'Your account is active. Stream movies & Live TV, browse Services, or top up Coins to deploy WhatsApp bots.',
    );

  const fullUserRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  syncRowInBackground('users', fullUserRow);
  const notifRow = db
    .prepare('SELECT * FROM notifications WHERE id = ?')
    .get(Number(notifInfo.lastInsertRowid)) as Record<string, unknown> | undefined;
  syncRowInBackground('notifications', notifRow);

  const user = db
    .prepare(
      'SELECT id, name, email, phone, role, tier, wallet_balance_tzs, COALESCE(coins_balance, 0) as coins_balance, service_credits, is_banned, created_at FROM users WHERE id = ?',
    )
    .get(userId) as unknown as AuthUser;
  const token = createSessionForUser(user.id);
  setSessionCookie(req, res, token);
  res.status(201).json({ token, user });
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const email = sanitizeText(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const row = db
    .prepare(
      'SELECT id, name, email, phone, password_hash, role, tier, wallet_balance_tzs, COALESCE(coins_balance, 0) as coins_balance, service_credits, is_banned, created_at FROM users WHERE email = ?',
    )
    .get(email) as (AuthUser & { password_hash: string }) | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  if (row.is_banned) {
    res.status(403).json({ error: 'This account has been suspended. Contact support@jamalitech.co.tz.' });
    return;
  }

  const token = createSessionForUser(row.id);
  setSessionCookie(req, res, token);
  const { password_hash: _pw, ...safeUser } = row;
  res.json({ token, user: safeUser });
});

app.post('/api/auth/logout', requireAuth, (req: AuthRequest, res) => {
  if (req.authTokenHash) {
    db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(req.authTokenHash);
    deleteSessionFromSupabase(req.authTokenHash);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
  const quota = getUserBotQuota(req.authUser!.id, req.authUser!.tier);
  res.json({ user: req.authUser, quota });
});

app.patch('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
  const name = sanitizeText(req.body?.name, 80);
  const phone = sanitizeText(req.body?.phone, 24);
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (name) {
    db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(
      name,
      phone,
      req.authUser!.id,
    );
  }
  if (newPassword) {
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      hashPassword(newPassword),
      req.authUser!.id,
    );
  }
  const fullUpdated = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(req.authUser!.id) as Record<string, unknown> | undefined;
  syncRowInBackground('users', fullUpdated);
  const updated = db
    .prepare(
      'SELECT id, name, email, phone, role, tier, wallet_balance_tzs, COALESCE(coins_balance, 0) as coins_balance, service_credits, is_banned, created_at FROM users WHERE id = ?',
    )
    .get(req.authUser!.id) as unknown as AuthUser;
  res.json({ user: updated });
});

// ==========================================
// BOOTSTRAP & PUBLIC CONTENT ROUTES
// ==========================================

app.get('/api/bootstrap', (req, res) => {
  const resolved = getUserFromBearer(req);
  const settings = getPublicSettings();

  const plans = db
    .prepare('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY category, price_tzs ASC')
    .all();
  const channels = db.prepare('SELECT * FROM channels ORDER BY is_featured DESC, id ASC').all();
  const announcements = db
    .prepare('SELECT * FROM announcements ORDER BY is_pinned DESC, id DESC LIMIT 10')
    .all();
  const advertisements = db
    .prepare('SELECT * FROM advertisements WHERE is_active = 1 ORDER BY id DESC')
    .all();
  const media = db.prepare('SELECT * FROM media_items ORDER BY is_trending DESC, id DESC').all();
  const products = db.prepare('SELECT * FROM digital_products ORDER BY id DESC').all();

  const isStaff = Boolean(resolved && ['admin', 'super_admin', 'moderator'].includes(resolved.user.role));
  const rawTemplates = db
    .prepare('SELECT * FROM bot_templates WHERE is_active = 1 ORDER BY id ASC')
    .all() as Array<Record<string, unknown>>;
  const botTemplates = isStaff
    ? rawTemplates
    : rawTemplates.map(({ github_repo: _hiddenRepo, ...rest }) => rest);

  if (!resolved) {
    res.json({
      settings,
      plans,
      channels,
      announcements,
      advertisements,
      botTemplates,
      media,
      products,
      herokuStatus: { configured: false, masked: '', source: 'none', team: '' },
      harakaPayStatus: { configured: getHarakaPayStatus().configured, webhookConfigured: false },
      user: null,
      quota: null,
    });
    return;
  }

  const unreadNotificationsCount = (
    db
      .prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(resolved.user.id) as { cnt: number }
  ).cnt;

  res.json({
    settings,
    plans,
    channels,
    announcements,
    advertisements,
    botTemplates,
    media,
    products,
    herokuStatus: isStaff
      ? getHerokuKeyStatus()
      : { configured: getHerokuKeyStatus().configured, masked: '', source: 'none', team: '' },
    harakaPayStatus: isStaff
      ? getHarakaPayStatus()
      : { configured: getHarakaPayStatus().configured, webhookConfigured: false },
    supabaseStatus: isStaff ? getSupabaseStatus() : undefined,
    unreadNotificationsCount,
    user: resolved.user,
    quota: getUserBotQuota(resolved.user.id, resolved.user.tier),
  });
});

// ==========================================
// MEDIA STREAMING & AUTHORIZED DOWNLOADS
// ==========================================

app.post('/api/media/:id/view', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid media ID' });
    return;
  }
  db.prepare('UPDATE media_items SET views_count = views_count + 1 WHERE id = ?').run(id);
  const item = db.prepare('SELECT * FROM media_items WHERE id = ?').get(id);
  if (!item) {
    res.status(404).json({ error: 'Media item not found' });
    return;
  }
  res.json({ item });
});

function extractDriveFileId(rawUrl: string): string | null {
  const m =
    rawUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/) ||
    rawUrl.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/) ||
    rawUrl.match(/drive\.usercontent\.google\.com\/download\?id=([a-zA-Z0-9_-]+)/) ||
    rawUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  return m?.[1] || null;
}

app.get('/api/media/stream-proxy/:id', async (req, res) => {
  const id = Number(req.params.id);
  const item = db
    .prepare('SELECT id, type, slug, stream_url, download_url, access_level FROM media_items WHERE id = ?')
    .get(id) as
    | { id: number; type: string; slug: string; stream_url: string; download_url: string; access_level: string }
    | undefined;

  if (!item) {
    res.status(404).json({ error: 'Media item not found.' });
    return;
  }

  try {
    if (item.stream_url.startsWith('/api/media/uploaded/')) {
      const filename = item.stream_url.replace('/api/media/uploaded/', '');
      const safePath = resolveSafePath(mediaUploadsDirectory, filename);
      if (fs.existsSync(safePath)) {
        streamFileWithRange(req, res, safePath, 'video/mp4');
        return;
      }
    }

    const rawUrl = item.stream_url || item.download_url;
    if (!rawUrl) {
      res.status(404).json({ error: 'Stream URL unavailable.' });
      return;
    }

    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : 'bytes=0-';
    const driveId = rawUrl.includes('drive.google.com') || rawUrl.includes('drive.usercontent.google.com')
      ? extractDriveFileId(rawUrl)
      : null;

    let targetUrl = rawUrl;
    if (driveId) {
      targetUrl = `https://drive.usercontent.google.com/download?id=${driveId}&export=download&confirm=t`;
    }

    const safeTarget = await validatePublicUrlWithDns(targetUrl);
    if (!safeTarget) {
      res.status(400).json({ error: 'Unsafe or invalid stream target.' });
      return;
    }

    const reqHeaders: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    };
    if (req.headers.range) {
      reqHeaders.Range = rangeHeader;
    }

    let upstream = await fetch(safeTarget.toString(), {
      headers: reqHeaders,
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });

    let ct = (upstream.headers.get('content-type') || '').toLowerCase();

    // Handle Google Drive virus-scan confirm form HTML if returned
    if (driveId && ct.includes('text/html')) {
      const setCookies = upstream.headers.getSetCookie?.() || [];
      const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
      const html = await upstream.text();

      if (/quota exceeded|too many users/i.test(html)) {
        res.status(422).json({
          error: 'Google Drive bandwidth quota reached for this shared link. Please try again later or upload an alternate MP4/HLS link.',
          code: 'DRIVE_QUOTA',
        });
        return;
      }

      const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/i);
      const confirmMatch = html.match(/name="confirm"\s+value="([^"]+)"/i);
      const atMatch = html.match(/name="at"\s+value="([^"]+)"/i);
      if (uuidMatch?.[1]) {
        const params = new URLSearchParams({
          id: driveId,
          export: 'download',
          confirm: confirmMatch?.[1] || 't',
          uuid: uuidMatch[1],
        });
        if (atMatch?.[1]) params.set('at', atMatch[1]);
        const confirmUrl = `https://drive.usercontent.google.com/download?${params.toString()}`;
        const safeConfirm = await validatePublicUrlWithDns(confirmUrl);
        if (safeConfirm) {
          upstream = await fetch(safeConfirm.toString(), {
            headers: {
              ...reqHeaders,
              ...(cookieHeader ? { Cookie: cookieHeader } : {}),
            },
            redirect: 'follow',
            signal: AbortSignal.timeout(20000),
          });
          ct = (upstream.headers.get('content-type') || '').toLowerCase();
        }
      }
    }

    if (ct.includes('text/html')) {
      res.status(422).json({
        error: 'Upstream returned a webpage instead of a direct video stream.',
        code: 'UPSTREAM_HTML',
      });
      return;
    }

    const outStatus = upstream.status === 206 ? 206 : 200;
    const contentType = ct.includes('octet-stream') || !ct ? 'video/mp4' : ct;
    res.status(outStatus);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    const cr = upstream.headers.get('content-range');
    const cl = upstream.headers.get('content-length');
    if (cr) res.setHeader('Content-Range', cr);
    if (cl) res.setHeader('Content-Length', cl);
    res.setHeader('Cache-Control', 'no-store');

    if (!upstream.body) {
      res.end();
      return;
    }

    const reader = upstream.body.getReader();
    req.on('close', () => {
      void reader.cancel().catch(() => {});
    });

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const canContinue = res.write(Buffer.from(value));
        if (!canContinue) {
          await new Promise<void>((resolve) => res.once('drain', resolve));
        }
      }
    }
    res.end();
  } catch (err) {
    if (!res.headersSent) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to proxy media stream.',
      });
    } else {
      res.end();
    }
  }
});

app.get('/api/media/hls-proxy', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  const safeTarget = await validatePublicUrlWithDns(rawUrl);
  if (!safeTarget) {
    res.status(400).json({ error: 'Invalid HLS stream URL.' });
    return;
  }

  try {
    const upstream = await fetch(safeTarget.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
    });

    if (!upstream.ok) {
      res.status(upstream.status).json({ error: `Stream upstream returned ${upstream.status}` });
      return;
    }

    const finalUrl = upstream.url || safeTarget.toString();
    const ct = (upstream.headers.get('content-type') || '').toLowerCase();

    if (ct.includes('mpegurl') || finalUrl.toLowerCase().includes('.m3u8')) {
      const playlist = await upstream.text();
      const rewritten = playlist
        .split(/\r?\n/)
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return line;
          if (trimmed.startsWith('#')) {
            return trimmed.replace(/URI="([^"]+)"/g, (_m, uri) => {
              try {
                const abs = new URL(uri, finalUrl).toString();
                return `URI="/api/media/hls-proxy?url=${encodeURIComponent(abs)}"`;
              } catch {
                return `URI="${uri}"`;
              }
            });
          }
          try {
            const abs = new URL(trimmed, finalUrl).toString();
            return `/api/media/hls-proxy?url=${encodeURIComponent(abs)}`;
          } catch {
            return line;
          }
        })
        .join('\n');

      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(rewritten);
      return;
    }

    res.setHeader('Content-Type', ct || 'video/mp2t');
    const cl = upstream.headers.get('content-length');
    if (cl) res.setHeader('Content-Length', cl);
    if (!upstream.body) {
      res.end();
      return;
    }
    const reader = upstream.body.getReader();
    req.on('close', () => void reader.cancel().catch(() => {}));
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) res.write(Buffer.from(value));
    }
    res.end();
  } catch (err) {
    if (!res.headersSent) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'HLS proxy error.' });
    } else {
      res.end();
    }
  }
});

app.get('/api/media/stream-sample/:slug', async (req, res) => {
  try {
    const filePath = await ensureSampleMp4(req.params.slug);
    streamFileWithRange(req, res, filePath, 'video/mp4');
  } catch (err) {
    console.error('Video stream error:', err);
    res.status(500).json({ error: 'Unable to prepare authorized stream.' });
  }
});

app.get('/api/media/audio-sample/:id', async (req, res) => {
  try {
    const filePath = await ensureSampleWav(req.params.id);
    streamFileWithRange(req, res, filePath, 'audio/wav');
  } catch (err) {
    console.error('Audio stream error:', err);
    res.status(500).json({ error: 'Unable to prepare authorized audio stream.' });
  }
});

app.get('/api/media/uploaded/:filename', (req, res) => {
  try {
    const safePath = resolveSafePath(mediaUploadsDirectory, req.params.filename);
    if (!fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Uploaded media file not found.' });
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.mov': 'video/quicktime',
      '.mkv': 'video/x-matroska',
      '.avi': 'video/x-msvideo',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.ogg': 'audio/ogg',
      '.m4a': 'audio/mp4',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.pdf': 'application/pdf',
      '.zip': 'application/zip',
      '.json': 'application/json; charset=utf-8',
      '.txt': 'text/plain; charset=utf-8',
      '.apk': 'application/vnd.android.package-archive',
    };
    if (['.pdf', '.zip', '.json', '.txt', '.apk'].includes(ext)) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.download(safePath, path.basename(safePath));
      return;
    }
    streamFileWithRange(req, res, safePath, mimeMap[ext] || 'application/octet-stream');
  } catch {
    res.status(400).json({ error: 'Invalid media file path.' });
  }
});

app.get('/api/media/download/:id', async (req, res) => {
  const id = Number(req.params.id);
  const item = db.prepare('SELECT * FROM media_items WHERE id = ?').get(id) as
    | {
        id: number;
        type: string;
        title: string;
        slug: string;
        stream_url: string;
        download_url: string;
        access_level: string;
        downloadable: number;
      }
    | undefined;
  if (!item) {
    res.status(404).json({ error: 'Media not found' });
    return;
  }
  if (!item.downloadable) {
    res.status(403).json({ error: 'Offline download is disabled for this title.' });
    return;
  }

  // Enforce entitlement for PREMIUM/VIP downloads via Authorization header
  if (item.access_level !== 'FREE') {
    const resolved = getUserFromBearer(req);
    if (!resolved) {
      res.status(401).json({ error: 'Sign in required for Premium/VIP downloads.' });
      return;
    }
    if (tierRank(resolved.user.tier) < tierRank(item.access_level)) {
      res.status(403).json({ error: `${item.access_level} membership required to download this title.` });
      return;
    }
  }

  try {
    if (item.stream_url.startsWith('/api/media/uploaded/')) {
      const filename = item.stream_url.replace('/api/media/uploaded/', '');
      const uploadedPath = resolveSafePath(mediaUploadsDirectory, filename);
      if (fs.existsSync(uploadedPath)) {
        res.download(uploadedPath, `${item.slug}${path.extname(uploadedPath)}`);
        return;
      }
    }

    const externalTarget =
      item.download_url && isValidSafeHttpUrl(item.download_url)
        ? item.download_url
        : item.stream_url && isValidSafeHttpUrl(item.stream_url)
        ? item.stream_url
        : '';
    if (externalTarget) {
      res.json({ redirectUrl: externalTarget, title: item.title });
      return;
    }

    if (item.type === 'music') {
      const wavPath = await ensureSampleWav(String(item.id));
      res.download(wavPath, `${item.slug}.wav`);
    } else {
      const mp4Path = await ensureSampleMp4(item.slug);
      res.download(mp4Path, `${item.slug}.mp4`);
    }
  } catch {
    res.status(500).json({ error: 'Download preparation failed.' });
  }
});

app.get('/api/products/:id/download', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const product = db.prepare('SELECT * FROM digital_products WHERE id = ?').get(id) as
    | {
        id: number;
        title: string;
        category: string;
        preview_url: string;
        external_url?: string;
        file_name: string;
        price_tzs: number;
        required_tier: string;
        license_type: string;
      }
    | undefined;

  if (!product) {
    res.status(404).json({ error: 'Digital product not found.' });
    return;
  }

  const user = req.authUser!;
  const purchased = db
    .prepare(
      "SELECT id FROM purchases WHERE user_id = ? AND item_type = 'product' AND item_id = ? AND status = 'completed'",
    )
    .get(user.id, product.id);
  const tierAuthorized =
    (product.price_tzs === 0 && product.required_tier === 'FREE') ||
    (tierRank(user.tier) >= tierRank(product.required_tier) && user.tier !== 'FREE');

  if (!purchased && !tierAuthorized && user.role !== 'admin' && user.role !== 'super_admin') {
    res.status(403).json({ error: 'Purchase or upgrade membership to download this resource.' });
    return;
  }

  db.prepare('UPDATE digital_products SET downloads_count = downloads_count + 1 WHERE id = ?').run(product.id);

  const safeName = product.file_name.replace(/[^a-zA-Z0-9._-]/g, '_');

  // Serve directly uploaded store files if external_url points to local upload
  if (product.external_url && product.external_url.startsWith('/api/media/uploaded/')) {
    try {
      const uploadedName = product.external_url.replace('/api/media/uploaded/', '');
      const uploadedPath = resolveSafePath(mediaUploadsDirectory, uploadedName);
      if (fs.existsSync(uploadedPath)) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.download(uploadedPath, safeName);
        return;
      }
    } catch {
      // fall through
    }
  }

  // If wallpaper or uploaded image preview_url, stream real image bytes so users get an actual JPEG/PNG file
  if (product.category === 'wallpaper' && product.preview_url) {
    try {
      if (product.preview_url.startsWith('/api/media/uploaded/')) {
        const uploadedName = product.preview_url.replace('/api/media/uploaded/', '');
        const uploadedPath = resolveSafePath(mediaUploadsDirectory, uploadedName);
        if (fs.existsSync(uploadedPath)) {
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.download(uploadedPath, safeName);
          return;
        }
      }
      if (product.preview_url.startsWith('/assets/')) {
        const localAssetPath = resolveSafePath(path.resolve(process.cwd(), 'public'), product.preview_url.replace(/^\/+/, ''));
        if (fs.existsSync(localAssetPath)) {
          res.download(localAssetPath, safeName);
          return;
        }
      }
      if (isValidSafeHttpUrl(product.preview_url)) {
        const safeUrl = await validatePublicUrlWithDns(product.preview_url);
        if (safeUrl) {
          const imgRes = await fetch(safeUrl.toString(), { signal: AbortSignal.timeout(12000) });
          if (imgRes.ok) {
            const ct = imgRes.headers.get('content-type') || 'image/jpeg';
            const buf = Buffer.from(await imgRes.arrayBuffer());
            res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
            res.setHeader('Content-Type', ct);
            res.send(buf);
            return;
          }
        }
      }
    } catch {
      // fall through to authorized manifest
    }
  }

  const payload = JSON.stringify(
    {
      platform: 'BongoPlayApp',
      product: product.title,
      category: product.category,
      license: product.license_type,
      link: product.external_url || undefined,
      licensedTo: user.email,
      downloadedAt: new Date().toISOString(),
      contents: {
        readme: `Authorized release bundle for ${product.title}.`,
        notes: product.external_url
          ? `Open official resource link: ${product.external_url}`
          : 'Ready for authorized offline use on your device.',
      },
    },
    null,
    2,
  );
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.send(payload);
});

// ==========================================
// COUPONS, WALLET, PAYMENTS & WEBHOOKS
// ==========================================

app.post('/api/coupons/validate', requireAuth, (req, res) => {
  const code = sanitizeText(req.body?.code, 40).toUpperCase();
  if (!code) {
    res.status(400).json({ error: 'Enter a coupon code.' });
    return;
  }
  const coupon = db
    .prepare(
      "SELECT id, code, discount_percent, max_uses, used_count, expires_at, is_active FROM coupons WHERE code = ? AND is_active = 1 AND expires_at > datetime('now')",
    )
    .get(code) as
    | { id: number; code: string; discount_percent: number; max_uses: number; used_count: number }
    | undefined;

  if (!coupon || coupon.used_count >= coupon.max_uses) {
    res.status(404).json({ error: 'Coupon code is invalid, expired, or exhausted.' });
    return;
  }
  res.json({ valid: true, code: coupon.code, discountPercent: coupon.discount_percent });
});

const activeHarakaWatchers = new Set<string>();

function settleHarakaTransaction(params: {
  orderId: string;
  targetStatus: 'verified' | 'failed';
  source: 'webhook' | 'status_poll' | 'background_watch';
  rawStatus: string;
  reportedAmount?: number;
  feeAmount?: number;
  netAmount?: number;
}): { settled: boolean; status: string; receiptNumber?: string; reason?: string } {
  const tx = db
    .prepare(
      "SELECT id, reference, user_id, type, amount_tzs, net_amount_tzs, status, receipt_number, metadata_json FROM transactions WHERE (gateway_tx_id = ? OR reference = ?) AND provider = 'harakapay'",
    )
    .get(params.orderId, params.orderId) as
    | {
        id: number;
        reference: string;
        user_id: number;
        type: string;
        amount_tzs: number;
        net_amount_tzs: number;
        status: string;
        receipt_number: string;
        metadata_json: string;
      }
    | undefined;

  if (!tx) {
    return { settled: false, status: 'not_found' };
  }
  if (tx.status !== 'pending') {
    return { settled: false, status: tx.status, receiptNumber: tx.receipt_number || '' };
  }

  if (
    params.targetStatus === 'verified' &&
    params.reportedAmount !== undefined &&
    Number.isFinite(params.reportedAmount) &&
    params.reportedAmount < tx.net_amount_tzs
  ) {
    db.prepare(
      'INSERT INTO payment_audit_logs (transaction_id, event_type, provider, payload_json, signature_valid) VALUES (?, ?, ?, ?, 0)',
    ).run(
      tx.id,
      'harakapay_amount_mismatch',
      'harakapay',
      JSON.stringify({
        orderId: params.orderId,
        source: params.source,
        expected: tx.net_amount_tzs,
        reported: params.reportedAmount,
      }),
    );
    return { settled: false, status: 'pending', reason: 'amount_mismatch' };
  }

  let meta: {
    coins?: number;
    itemType?: 'product' | 'plan' | 'bot_package';
    itemId?: number;
    itemTitle?: string;
    couponCode?: string;
    harakaFee?: number;
    harakaNetAmount?: number;
  } = {};
  try {
    meta = JSON.parse(tx.metadata_json || '{}');
  } catch {
    meta = {};
  }
  if (params.feeAmount !== undefined) meta.harakaFee = params.feeAmount;
  if (params.netAmount !== undefined) meta.harakaNetAmount = params.netAmount;

  db.exec('BEGIN IMMEDIATE;');
  try {
    let receiptNumber = '';
    if (params.targetStatus === 'verified') {
      receiptNumber = `RCPT-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const claimed = db
        .prepare(
          "UPDATE transactions SET status = 'verified', receipt_number = ?, webhook_verified_at = datetime('now'), metadata_json = ? WHERE id = ? AND status = 'pending'",
        )
        .run(receiptNumber, JSON.stringify(meta), tx.id);

      if (claimed.changes !== 1) {
        db.exec('ROLLBACK;');
        return { settled: false, status: 'already_processed' };
      }

      if (tx.type === 'coin_topup') {
        const coinsToAdd = Math.max(1, Math.floor(Number(meta.coins) || tx.net_amount_tzs / COIN_PRICE_TZS));
        db.prepare('UPDATE users SET coins_balance = COALESCE(coins_balance, 0) + ? WHERE id = ?').run(
          coinsToAdd,
          tx.user_id,
        );
        db.prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)').run(
          tx.user_id,
          'Coins Zimejazwa',
          `+${coinsToAdd} Coins zimejazwa automatic kupitia HarakaPay. Risiti: ${receiptNumber}`,
        );
      } else if (tx.type === 'deposit') {
        db.prepare('UPDATE users SET wallet_balance_tzs = wallet_balance_tzs + ? WHERE id = ?').run(
          tx.net_amount_tzs,
          tx.user_id,
        );
        db.prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)').run(
          tx.user_id,
          'Wallet Imejazwa',
          `TZS ${tx.net_amount_tzs.toLocaleString()} zimejazwa automatic kupitia HarakaPay. Risiti: ${receiptNumber}`,
        );
      } else if (meta.itemType && meta.itemId && meta.itemTitle) {
        db.prepare(
          'INSERT INTO purchases (user_id, item_type, item_id, item_title, amount_tzs, coupon_code, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).run(
          tx.user_id,
          meta.itemType,
          meta.itemId,
          meta.itemTitle,
          tx.net_amount_tzs,
          meta.couponCode || '',
          'completed',
        );

        if (meta.couponCode) {
          db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE code = ?').run(meta.couponCode);
        }
        if (meta.itemType !== 'product') {
          const planRow = db
            .prepare('SELECT id, slug, max_bots FROM subscription_plans WHERE id = ?')
            .get(meta.itemId) as { id: number; slug: string; max_bots: number } | undefined;
          if (planRow) {
            const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
            db.prepare(
              "INSERT INTO user_subscriptions (user_id, plan_id, status, expires_at) VALUES (?, ?, 'active', ?)",
            ).run(tx.user_id, planRow.id, expiresAt);
            if (planRow.slug === 'VIP' || planRow.slug === 'PREMIUM') {
              db.prepare('UPDATE users SET tier = ? WHERE id = ?').run(planRow.slug, tx.user_id);
            }
            if (planRow.max_bots > 0) {
              db.prepare('UPDATE users SET service_credits = service_credits + ? WHERE id = ?').run(
                planRow.max_bots,
                tx.user_id,
              );
            }
          }
        }
        db.prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)').run(
          tx.user_id,
          'Malipo Yamekamilika',
          `${meta.itemTitle} imewashwa automatic kupitia HarakaPay. Risiti: ${receiptNumber}`,
        );
      }
    } else {
      const claimed = db
        .prepare(
          "UPDATE transactions SET status = 'failed', admin_note = ?, webhook_verified_at = datetime('now'), metadata_json = ? WHERE id = ? AND status = 'pending'",
        )
        .run(`HarakaPay status: ${params.rawStatus}`, JSON.stringify(meta), tx.id);
      if (claimed.changes !== 1) {
        db.exec('ROLLBACK;');
        return { settled: false, status: 'already_processed' };
      }
      db.prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)').run(
        tx.user_id,
        'Malipo Hayakukamilika',
        `Malipo ${tx.reference} hayakukamilika (${params.rawStatus}). Jaribu tena.`,
      );
    }

    db.prepare(
      'INSERT INTO payment_audit_logs (transaction_id, event_type, provider, payload_json, signature_valid) VALUES (?, ?, ?, ?, 1)',
    ).run(
      tx.id,
      `harakapay_${params.targetStatus}`,
      'harakapay',
      JSON.stringify({ orderId: params.orderId, source: params.source, rawStatus: params.rawStatus }),
    );
    db.exec('COMMIT;');
    console.log(
      '[HARAKAPAY] settled:',
      JSON.stringify({
        orderId: params.orderId,
        source: params.source,
        status: params.targetStatus,
        type: tx.type,
        amount: tx.net_amount_tzs,
      }),
    );
    return { settled: true, status: params.targetStatus, receiptNumber };
  } catch (err) {
    db.exec('ROLLBACK;');
    console.warn('[HARAKAPAY] settlement error:', err instanceof Error ? err.message : err);
    return { settled: false, status: 'error', reason: err instanceof Error ? err.message : 'db_error' };
  }
}

function watchHarakaOrder(orderId: string): void {
  if (!orderId || activeHarakaWatchers.has(orderId)) return;
  activeHarakaWatchers.add(orderId);
  void (async () => {
    try {
      for (let attempt = 0; attempt < 36; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5000));
        const tx = db
          .prepare("SELECT status FROM transactions WHERE gateway_tx_id = ? AND provider = 'harakapay'")
          .get(orderId) as { status: string } | undefined;
        if (!tx || tx.status !== 'pending') return;

        const check = await harakaCheckStatus(orderId);
        if (!check.ok) continue;

        if (check.status === 'completed') {
          settleHarakaTransaction({
            orderId,
            targetStatus: 'verified',
            source: 'background_watch',
            rawStatus: check.rawStatus || 'completed',
            reportedAmount: check.amount,
            feeAmount: check.feeAmount,
            netAmount: check.netAmount,
          });
          return;
        }
        if (check.status === 'failed') {
          settleHarakaTransaction({
            orderId,
            targetStatus: 'failed',
            source: 'background_watch',
            rawStatus: check.rawStatus || 'failed',
            feeAmount: check.feeAmount,
            netAmount: check.netAmount,
          });
          return;
        }
      }
    } finally {
      activeHarakaWatchers.delete(orderId);
    }
  })();
}

app.post('/api/payments/harakapay-deposit', requireAuth, async (req: AuthRequest, res) => {
  const apiKey = getHarakaPayApiKey();
  if (!apiKey) {
    res.status(503).json({ error: 'HarakaPay haipo configured bado. Weka HARAKAPAY_API_KEY kwenye Secrets.' });
    return;
  }
  const amountTzs = Math.round(Number(req.body?.amountTzs));
  const phoneRaw = sanitizeText(req.body?.phoneNumber, 24);
  if (!Number.isFinite(amountTzs) || amountTzs < HARAKAPAY_MIN_AMOUNT_TZS || amountTzs > HARAKAPAY_MAX_AMOUNT_TZS) {
    res.status(400).json({ error: `Weka kiasi kati ya TZS ${HARAKAPAY_MIN_AMOUNT_TZS} na TZS ${HARAKAPAY_MAX_AMOUNT_TZS.toLocaleString()}.` });
    return;
  }
  const phone = normalizeHarakaPhone(phoneRaw);
  if (!phone) {
    res.status(400).json({ error: 'Weka namba sahihi ya Tanzania (mfano 0712345678 au 0612345678).' });
    return;
  }
  const reference = newHarakaReference('JML-WLT');
  const info = db
    .prepare(
      `INSERT INTO transactions (reference, user_id, type, provider, phone_number, amount_tzs, discount_tzs, net_amount_tzs, status, metadata_json)
       VALUES (?, ?, 'deposit', 'harakapay', ?, ?, 0, ?, 'pending', ?)`,
    )
    .run(reference, req.authUser!.id, phone, amountTzs, amountTzs, JSON.stringify({ automatic: true, haraka: true }));
  const txId = Number(info.lastInsertRowid);

  db.prepare(
    'INSERT INTO payment_audit_logs (transaction_id, event_type, provider, payload_json, signature_valid) VALUES (?, ?, ?, ?, 1)',
  ).run(txId, 'harakapay_collect_requested', 'harakapay', JSON.stringify({ reference, amountTzs, phone }));

  const result = await harakaCollect({
    apiKey,
    phone,
    amount: amountTzs,
    description: `BongoPlayApp Wallet ${reference}`,
    webhookUrl: buildHarakaWebhookUrl(req),
  });

  if (!result.ok || !result.orderId) {
    const errMsg = result.error || 'Imeshindikana kutuma ombi la USSD kwenye HarakaPay.';
    db.prepare("UPDATE transactions SET status = 'failed', admin_note = ?, metadata_json = ? WHERE id = ?").run(
      errMsg,
      JSON.stringify({ automatic: true, haraka: true, error: errMsg }),
      txId,
    );
    db.prepare(
      'INSERT INTO payment_audit_logs (transaction_id, event_type, provider, payload_json, signature_valid) VALUES (?, ?, ?, ?, 0)',
    ).run(txId, 'harakapay_collect_failed', 'harakapay', JSON.stringify({ reference, error: errMsg }));
    res.status(502).json({ error: errMsg, reference, status: 'failed' });
    return;
  }

  db.prepare('UPDATE transactions SET gateway_tx_id = ?, metadata_json = ? WHERE id = ?').run(
    result.orderId,
    JSON.stringify({ automatic: true, haraka: true, harakaFee: result.fee, harakaNetAmount: result.netAmount }),
    txId,
  );
  watchHarakaOrder(result.orderId);
  console.log('[HARAKAPAY] wallet deposit collect:', JSON.stringify({ reference, amountTzs, orderId: result.orderId }));

  res.status(201).json({
    ok: true,
    reference,
    orderId: result.orderId,
    amountTzs,
    fee: result.fee,
    netAmount: result.netAmount,
    status: 'pending',
    message: `USSD push imetumwa kwa ${phone}. Ingiza PIN yako — wallet yako itajazwa automatic mara malipo yakikamilika.`,
  });
});

app.post('/api/coins/buy-wallet', requireAuth, (req: AuthRequest, res) => {
  const coins = Math.floor(Number(req.body?.coins));
  if (!Number.isFinite(coins) || coins < MIN_COINS_TOPUP || coins > MAX_COINS_TOPUP) {
    res.status(400).json({
      error: `Choose between ${MIN_COINS_TOPUP} Coins (TZS 500) and ${MAX_COINS_TOPUP} Coins (TZS 20,000).`,
    });
    return;
  }

  const costTzs = coins * COIN_PRICE_TZS;
  const user = db
    .prepare('SELECT id, wallet_balance_tzs, COALESCE(coins_balance, 0) as coins_balance FROM users WHERE id = ?')
    .get(req.authUser!.id) as { id: number; wallet_balance_tzs: number; coins_balance: number };

  if (user.wallet_balance_tzs < costTzs) {
    res.status(402).json({
      error: `Insufficient wallet balance. Need ${formatTzsServer(costTzs)} for ${coins} Coins.`,
      requiredTzs: costTzs,
    });
    return;
  }

  const reference = `BPA-COIN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const receiptNumber = `RCPT-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  db.exec('BEGIN IMMEDIATE;');
  try {
    const upd = db
      .prepare(
        'UPDATE users SET wallet_balance_tzs = wallet_balance_tzs - ?, coins_balance = COALESCE(coins_balance, 0) + ? WHERE id = ? AND wallet_balance_tzs >= ?',
      )
      .run(costTzs, coins, user.id, costTzs);
    if (upd.changes === 0) {
      throw new Error('Insufficient wallet balance.');
    }

    const txInfo = db
      .prepare(
        `INSERT INTO transactions (reference, user_id, type, provider, amount_tzs, discount_tzs, net_amount_tzs, status, receipt_number, webhook_verified_at, metadata_json)
         VALUES (?, ?, 'coin_topup', 'wallet', ?, 0, ?, 'verified', ?, datetime('now'), ?)`,
      )
      .run(reference, user.id, costTzs, costTzs, receiptNumber, JSON.stringify({ coins }));

    db.prepare(
      'INSERT INTO payment_audit_logs (transaction_id, event_type, provider, payload_json, signature_valid) VALUES (?, ?, ?, ?, 1)',
    ).run(Number(txInfo.lastInsertRowid), 'coin_wallet_topup', 'wallet', JSON.stringify({ coins, costTzs }));

    db.prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)').run(
      user.id,
      'Coins Added',
      `+${coins} Coins credited to your account (${costTzs.toLocaleString()} TZS). Receipt: ${receiptNumber}`,
    );

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Coin purchase failed.' });
    return;
  }

  const updatedUser = db
    .prepare(
      'SELECT id, name, email, phone, role, tier, wallet_balance_tzs, COALESCE(coins_balance, 0) as coins_balance, service_credits, is_banned, created_at FROM users WHERE id = ?',
    )
    .get(user.id) as unknown as AuthUser;

  res.json({ ok: true, coinsAdded: coins, receiptNumber, reference, user: updatedUser });
});

app.post('/api/coins/buy-harakapay', requireAuth, async (req: AuthRequest, res) => {
  const apiKey = getHarakaPayApiKey();
  if (!apiKey) {
    res.status(503).json({ error: 'HarakaPay haipo configured bado. Weka HARAKAPAY_API_KEY kwenye Secrets.' });
    return;
  }
  const coins = Math.floor(Number(req.body?.coins));
  const phoneRaw = sanitizeText(req.body?.phoneNumber, 24);
  if (!Number.isFinite(coins) || coins < MIN_COINS_TOPUP || coins > MAX_COINS_TOPUP) {
    res.status(400).json({
      error: `Chagua kati ya ${MIN_COINS_TOPUP} Coins (TZS 500) na ${MAX_COINS_TOPUP} Coins (TZS 20,000).`,
    });
    return;
  }
  const phone = normalizeHarakaPhone(phoneRaw);
  if (!phone) {
    res.status(400).json({ error: 'Weka namba sahihi ya Tanzania (mfano 0712345678 au 0612345678).' });
    return;
  }
  const amountTzs = coins * COIN_PRICE_TZS;
  const reference = newHarakaReference('BPA-COIN');
  const info = db
    .prepare(
      `INSERT INTO transactions (reference, user_id, type, provider, phone_number, amount_tzs, discount_tzs, net_amount_tzs, status, metadata_json)
       VALUES (?, ?, 'coin_topup', 'harakapay', ?, ?, 0, ?, 'pending', ?)`,
    )
    .run(reference, req.authUser!.id, phone, amountTzs, amountTzs, JSON.stringify({ coins, automatic: true, haraka: true }));
  const txId = Number(info.lastInsertRowid);

  db.prepare(
    'INSERT INTO payment_audit_logs (transaction_id, event_type, provider, payload_json, signature_valid) VALUES (?, ?, ?, ?, 1)',
  ).run(txId, 'harakapay_coin_collect_requested', 'harakapay', JSON.stringify({ reference, coins, amountTzs, phone }));

  const result = await harakaCollect({
    apiKey,
    phone,
    amount: amountTzs,
    description: `BongoPlayApp ${coins} Coins ${reference}`,
    webhookUrl: buildHarakaWebhookUrl(req),
  });

  if (!result.ok || !result.orderId) {
    const errMsg = result.error || 'Imeshindikana kutuma ombi la USSD kwenye HarakaPay.';
    db.prepare("UPDATE transactions SET status = 'failed', admin_note = ?, metadata_json = ? WHERE id = ?").run(
      errMsg,
      JSON.stringify({ coins, automatic: true, haraka: true, error: errMsg }),
      txId,
    );
    db.prepare(
      'INSERT INTO payment_audit_logs (transaction_id, event_type, provider, payload_json, signature_valid) VALUES (?, ?, ?, ?, 0)',
    ).run(txId, 'harakapay_coin_collect_failed', 'harakapay', JSON.stringify({ reference, error: errMsg }));
    res.status(502).json({ error: errMsg, reference, status: 'failed' });
    return;
  }

  db.prepare('UPDATE transactions SET gateway_tx_id = ?, metadata_json = ? WHERE id = ?').run(
    result.orderId,
    JSON.stringify({ coins, automatic: true, haraka: true, harakaFee: result.fee, harakaNetAmount: result.netAmount }),
    txId,
  );
  watchHarakaOrder(result.orderId);
  console.log('[HARAKAPAY] coin deposit collect:', JSON.stringify({ reference, coins, amountTzs, orderId: result.orderId }));

  res.status(201).json({
    ok: true,
    reference,
    orderId: result.orderId,
    coins,
    amountTzs,
    fee: result.fee,
    netAmount: result.netAmount,
    status: 'pending',
    message: `USSD push imetumwa kwa ${phone}. Ingiza PIN — ${coins} Coins zitajazwa automatic mara malipo yakikamilika.`,
  });
});

app.post('/api/payments/harakapay-checkout', requireAuth, async (req: AuthRequest, res) => {
  const apiKey = getHarakaPayApiKey();
  if (!apiKey) {
    res.status(503).json({ error: 'HarakaPay haipo configured bado. Weka HARAKAPAY_API_KEY kwenye Secrets.' });
    return;
  }
  const itemType = sanitizeText(req.body?.itemType, 20) as 'product' | 'plan' | 'bot_package';
  const itemId = Number(req.body?.itemId);
  const couponCode = sanitizeText(req.body?.couponCode, 40).toUpperCase();
  const phone = normalizeHarakaPhone(sanitizeText(req.body?.phoneNumber, 24));

  if (!['product', 'plan', 'bot_package'].includes(itemType) || !Number.isInteger(itemId) || itemId <= 0) {
    res.status(400).json({ error: 'Invalid checkout item.' });
    return;
  }
  if (!phone) {
    res.status(400).json({ error: 'Weka namba sahihi ya Tanzania (mfano 0712345678 au 0612345678).' });
    return;
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.authUser!.id) as unknown as AuthUser;
  let itemTitle = '';
  let basePrice = 0;

  if (itemType === 'product') {
    const prod = db.prepare('SELECT id, title, price_tzs FROM digital_products WHERE id = ?').get(itemId) as
      | { id: number; title: string; price_tzs: number }
      | undefined;
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    itemTitle = prod.title;
    basePrice = prod.price_tzs;
  } else {
    const planRow = db
      .prepare('SELECT id, name, price_tzs FROM subscription_plans WHERE id = ? AND is_active = 1')
      .get(itemId) as { id: number; name: string; price_tzs: number } | undefined;
    if (!planRow) {
      res.status(404).json({ error: 'Plan not found.' });
      return;
    }
    itemTitle = planRow.name;
    basePrice = planRow.price_tzs;
  }

  let discountTzs = 0;
  let appliedCouponCode = '';
  if (couponCode) {
    const coupon = db
      .prepare(
        "SELECT code, discount_percent, max_uses, used_count FROM coupons WHERE code = ? AND is_active = 1 AND expires_at > datetime('now')",
      )
      .get(couponCode) as
      | { code: string; discount_percent: number; max_uses: number; used_count: number }
      | undefined;
    if (!coupon || coupon.used_count >= coupon.max_uses) {
      res.status(400).json({ error: 'Coupon code is invalid or expired.' });
      return;
    }
    discountTzs = Math.floor((basePrice * coupon.discount_percent) / 100);
    appliedCouponCode = coupon.code;
  }

  if (itemType === 'product' && user.tier === 'VIP' && discountTzs === 0) {
    discountTzs = Math.floor(basePrice * 0.2);
  }

  const netAmount = Math.max(0, basePrice - discountTzs);
  if (netAmount < HARAKAPAY_MIN_AMOUNT_TZS) {
    res.status(400).json({ error: `Kiasi cha chini kwa HarakaPay ni TZS ${HARAKAPAY_MIN_AMOUNT_TZS}. Tumia Wallet kwa bidhaa chini ya TZS ${HARAKAPAY_MIN_AMOUNT_TZS}.` });
    return;
  }

  const reference = newHarakaReference('JML-ORD');
  const txType = itemType === 'product' ? 'purchase' : 'subscription';
  const info = db
    .prepare(
      `INSERT INTO transactions (reference, user_id, type, provider, phone_number, amount_tzs, discount_tzs, net_amount_tzs, status, metadata_json)
       VALUES (?, ?, ?, 'harakapay', ?, ?, ?, ?, 'pending', ?)`,
    )
    .run(
      reference,
      user.id,
      txType,
      phone,
      basePrice,
      discountTzs,
      netAmount,
      JSON.stringify({ itemType, itemId, itemTitle, couponCode: appliedCouponCode, automatic: true, haraka: true }),
    );
  const txId = Number(info.lastInsertRowid);

  db.prepare(
    'INSERT INTO payment_audit_logs (transaction_id, event_type, provider, payload_json, signature_valid) VALUES (?, ?, ?, ?, 1)',
  ).run(txId, 'harakapay_checkout_requested', 'harakapay', JSON.stringify({ reference, itemType, itemId, netAmount, phone }));

  const result = await harakaCollect({
    apiKey,
    phone,
    amount: netAmount,
    description: `BongoPlayApp ${itemTitle} ${reference}`,
    webhookUrl: buildHarakaWebhookUrl(req),
  });

  if (!result.ok || !result.orderId) {
    const errMsg = result.error || 'Imeshindikana kutuma ombi la USSD kwenye HarakaPay.';
    db.prepare("UPDATE transactions SET status = 'failed', admin_note = ? WHERE id = ?").run(errMsg, txId);
    db.prepare(
      'INSERT INTO payment_audit_logs (transaction_id, event_type, provider, payload_json, signature_valid) VALUES (?, ?, ?, ?, 0)',
    ).run(txId, 'harakapay_checkout_failed', 'harakapay', JSON.stringify({ reference, error: errMsg }));
    res.status(502).json({ error: errMsg, reference, status: 'failed' });
    return;
  }

  db.prepare('UPDATE transactions SET gateway_tx_id = ?, metadata_json = ? WHERE id = ?').run(
    result.orderId,
    JSON.stringify({
      itemType,
      itemId,
      itemTitle,
      couponCode: appliedCouponCode,
      automatic: true,
      haraka: true,
      harakaFee: result.fee,
      harakaNetAmount: result.netAmount,
    }),
    txId,
  );
  watchHarakaOrder(result.orderId);
  console.log('[HARAKAPAY] checkout collect:', JSON.stringify({ reference, itemType, itemId, netAmount, orderId: result.orderId }));

  res.status(201).json({
    ok: true,
    reference,
    orderId: result.orderId,
    amountTzs: netAmount,
    fee: result.fee,
    netAmount: result.netAmount,
    status: 'pending',
    message: `USSD push imetumwa kwa ${phone}. Ingiza PIN yako — ${itemTitle} itafunguka automatic.`,
  });
});

app.get('/api/payments/status/:reference', requireAuth, async (req: AuthRequest, res) => {
  const reference = sanitizeText(req.params.reference, 64);
  if (!reference) {
    res.status(400).json({ error: 'Invalid payment reference.' });
    return;
  }

  let tx = db
    .prepare(
      'SELECT id, reference, type, provider, phone_number, gateway_tx_id, net_amount_tzs, status, receipt_number, admin_note, webhook_verified_at, metadata_json FROM transactions WHERE reference = ? AND user_id = ?',
    )
    .get(reference, req.authUser!.id) as
    | {
        id: number;
        reference: string;
        type: string;
        provider: string;
        phone_number: string;
        gateway_tx_id: string;
        net_amount_tzs: number;
        status: string;
        receipt_number: string;
        admin_note: string;
        webhook_verified_at: string;
        metadata_json: string;
      }
    | undefined;

  if (!tx) {
    res.status(404).json({ error: 'Payment not found.' });
    return;
  }

  // Actively verify pending HarakaPay order against GET /api/v1/status/{order_id}
  // so services unlock instantaneously even if a webhook is delayed or unreachable.
  if (tx.status === 'pending' && tx.provider === 'harakapay' && tx.gateway_tx_id) {
    const check = await harakaCheckStatus(tx.gateway_tx_id);
    if (check.ok && check.status === 'completed') {
      settleHarakaTransaction({
        orderId: tx.gateway_tx_id,
        targetStatus: 'verified',
        source: 'status_poll',
        rawStatus: check.rawStatus || 'completed',
        reportedAmount: check.amount,
        feeAmount: check.feeAmount,
        netAmount: check.netAmount,
      });
    } else if (check.ok && check.status === 'failed') {
      settleHarakaTransaction({
        orderId: tx.gateway_tx_id,
        targetStatus: 'failed',
        source: 'status_poll',
        rawStatus: check.rawStatus || 'failed',
        feeAmount: check.feeAmount,
        netAmount: check.netAmount,
      });
    }
    tx = db
      .prepare(
        'SELECT id, reference, type, provider, phone_number, gateway_tx_id, net_amount_tzs, status, receipt_number, admin_note, webhook_verified_at, metadata_json FROM transactions WHERE id = ?',
      )
      .get(tx.id) as typeof tx;
  }

  let meta: { itemType?: string; itemId?: number; itemTitle?: string; coins?: number } = {};
  try {
    meta = JSON.parse(tx.metadata_json || '{}');
  } catch {
    meta = {};
  }

  const freshUser = db
    .prepare(
      'SELECT wallet_balance_tzs, COALESCE(coins_balance, 0) as coins_balance, tier, service_credits FROM users WHERE id = ?',
    )
    .get(req.authUser!.id) as
    | { wallet_balance_tzs: number; coins_balance: number; tier: string; service_credits: number }
    | undefined;

  res.json({
    reference: tx.reference,
    orderId: tx.gateway_tx_id || '',
    type: tx.type,
    provider: tx.provider,
    phoneNumber: tx.phone_number,
    amountTzs: tx.net_amount_tzs,
    status: tx.status,
    receiptNumber: tx.receipt_number || '',
    note: tx.admin_note || '',
    verifiedAt: tx.webhook_verified_at || '',
    itemType: meta.itemType || '',
    itemId: meta.itemId || 0,
    itemTitle: meta.itemTitle || '',
    coins: meta.coins || 0,
    unlocked: tx.status === 'verified',
    walletBalanceTzs: freshUser?.wallet_balance_tzs ?? 0,
    coinsBalance: freshUser?.coins_balance ?? 0,
    tier: freshUser?.tier ?? 'FREE',
  });
});

// ==========================================
// HARAKAPAY WEBHOOK (server-verified auto-settlement)
// ==========================================

app.post('/api/harakapay-webhook', async (req: Request, res) => {
  const orderId = String(req.body?.order_id || req.body?.orderId || '').trim();
  const rawStatus = String(req.body?.status || req.body?.payment_status || '').trim().toLowerCase();
  const successStatuses = ['completed', 'successful', 'success', 'paid'];
  const failureStatuses = ['failed', 'cancelled', 'canceled', 'expired', 'rejected'];

  if (!orderId || (!successStatuses.includes(rawStatus) && !failureStatuses.includes(rawStatus))) {
    res.status(200).json({ received: true });
    return;
  }

  let verifiedStatus: 'verified' | 'failed' = failureStatuses.includes(rawStatus) ? 'failed' : 'verified';
  let reportedAmount = req.body?.amount !== undefined ? Number(req.body.amount) : undefined;
  let feeAmount = req.body?.fee_amount !== undefined ? Number(req.body.fee_amount) : undefined;
  let netAmount = req.body?.net_amount !== undefined ? Number(req.body.net_amount) : undefined;
  let effectiveRawStatus = rawStatus;

  // Independently verify payment state directly with HarakaPay GET /api/v1/status/{order_id}
  // so unverified external POSTs cannot forge a completed payment.
  const apiKey = getHarakaPayApiKey();
  if (apiKey) {
    const check = await harakaCheckStatus(orderId, apiKey);
    if (!check.ok) {
      res.status(200).json({ received: true, verified: false });
      return;
    }
    if (check.status === 'pending') {
      res.status(200).json({ received: true, status: 'pending' });
      return;
    }
    verifiedStatus = check.status === 'completed' ? 'verified' : 'failed';
    effectiveRawStatus = check.rawStatus || rawStatus;
    if (check.amount !== undefined) reportedAmount = check.amount;
    if (check.feeAmount !== undefined) feeAmount = check.feeAmount;
    if (check.netAmount !== undefined) netAmount = check.netAmount;
  }

  settleHarakaTransaction({
    orderId,
    targetStatus: verifiedStatus,
    source: 'webhook',
    rawStatus: effectiveRawStatus,
    reportedAmount,
    feeAmount,
    netAmount,
  });

  res.status(200).json({ received: true });
});

function formatTzsServer(n: number): string {
  return `TZS ${Math.round(n).toLocaleString('en-US')}`;
}

app.post('/api/checkout', requireAuth, (req: AuthRequest, res) => {
  const itemType = sanitizeText(req.body?.itemType, 20) as 'product' | 'plan' | 'bot_package';
  const itemId = Number(req.body?.itemId);
  const couponCode = sanitizeText(req.body?.couponCode, 40).toUpperCase();

  if (!['product', 'plan', 'bot_package'].includes(itemType) || !Number.isInteger(itemId) || itemId <= 0) {
    res.status(400).json({ error: 'Invalid checkout item.' });
    return;
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.authUser!.id) as unknown as AuthUser;
  let itemTitle = '';
  let basePrice = 0;
  let planRow:
    | { id: number; slug: string; name: string; category: string; price_tzs: number; max_bots: number }
    | undefined;

  if (itemType === 'product') {
    const prod = db.prepare('SELECT * FROM digital_products WHERE id = ?').get(itemId) as
      | { id: number; title: string; price_tzs: number }
      | undefined;
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    itemTitle = prod.title;
    basePrice = prod.price_tzs;
  } else {
    planRow = db.prepare('SELECT * FROM subscription_plans WHERE id = ? AND is_active = 1').get(itemId) as
      | { id: number; slug: string; name: string; category: string; price_tzs: number; max_bots: number }
      | undefined;
    if (!planRow) {
      res.status(404).json({ error: 'Plan not found.' });
      return;
    }
    itemTitle = planRow.name;
    basePrice = planRow.price_tzs;
  }

  let discountTzs = 0;
  let appliedCouponId: number | null = null;
  if (couponCode) {
    const coupon = db
      .prepare(
        "SELECT id, discount_percent, max_uses, used_count FROM coupons WHERE code = ? AND is_active = 1 AND expires_at > datetime('now')",
      )
      .get(couponCode) as
      | { id: number; discount_percent: number; max_uses: number; used_count: number }
      | undefined;
    if (!coupon || coupon.used_count >= coupon.max_uses) {
      res.status(400).json({ error: 'Coupon code is invalid or expired.' });
      return;
    }
    discountTzs = Math.floor((basePrice * coupon.discount_percent) / 100);
    appliedCouponId = coupon.id;
  }

  // VIP users get automatic 20% discount on products if no better coupon applied
  if (itemType === 'product' && user.tier === 'VIP' && discountTzs === 0) {
    discountTzs = Math.floor(basePrice * 0.2);
  }

  const netAmount = Math.max(0, basePrice - discountTzs);
  if (user.wallet_balance_tzs < netAmount) {
    res.status(402).json({
      error: `Insufficient wallet balance. Required TZS ${netAmount.toLocaleString()}, available TZS ${user.wallet_balance_tzs.toLocaleString()}. Pay directly with HarakaPay or fund your wallet first.`,
      requiredTzs: netAmount,
    });
    return;
  }

  const reference = `JML-ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const receiptNumber = `RCPT-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  db.exec('BEGIN IMMEDIATE;');
  try {
    const updateWallet = db
      .prepare(
        'UPDATE users SET wallet_balance_tzs = wallet_balance_tzs - ? WHERE id = ? AND wallet_balance_tzs >= ?',
      )
      .run(netAmount, user.id, netAmount);
    if (updateWallet.changes === 0) {
      throw new Error('Insufficient wallet balance');
    }

    if (appliedCouponId) {
      db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?').run(appliedCouponId);
    }

    const txType = itemType === 'product' ? 'purchase' : 'subscription';
    const txInfo = db
      .prepare(
        `INSERT INTO transactions (reference, user_id, type, provider, amount_tzs, discount_tzs, net_amount_tzs, status, receipt_number, webhook_verified_at, metadata_json)
         VALUES (?, ?, ?, 'wallet', ?, ?, ?, 'verified', ?, datetime('now'), ?)`,
      )
      .run(
        reference,
        user.id,
        txType,
        basePrice,
        discountTzs,
        netAmount,
        receiptNumber,
        JSON.stringify({ itemType, itemId, itemTitle, couponCode }),
      );

    db.prepare(
      'INSERT INTO payment_audit_logs (transaction_id, event_type, provider, payload_json, signature_valid) VALUES (?, ?, ?, ?, 1)',
    ).run(Number(txInfo.lastInsertRowid), 'wallet_checkout_settled', 'wallet', JSON.stringify({ reference, netAmount }));

    db.prepare(
      'INSERT INTO purchases (user_id, item_type, item_id, item_title, amount_tzs, coupon_code, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(user.id, itemType, itemId, itemTitle, netAmount, couponCode, 'completed');

    if (planRow) {
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      db.prepare(
        "INSERT INTO user_subscriptions (user_id, plan_id, status, expires_at) VALUES (?, ?, 'active', ?)",
      ).run(user.id, planRow.id, expiresAt);

      if (planRow.slug === 'VIP' || planRow.slug === 'PREMIUM') {
        db.prepare('UPDATE users SET tier = ? WHERE id = ?').run(planRow.slug, user.id);
      }
      if (planRow.max_bots > 0) {
        db.prepare('UPDATE users SET service_credits = service_credits + ? WHERE id = ?').run(
          planRow.max_bots,
          user.id,
        );
      }
    }

    db.prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)').run(
      user.id,
      'Service Activated',
      `${itemTitle} activated (TZS ${netAmount.toLocaleString()}). Receipt: ${receiptNumber}`,
    );

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Checkout failed.' });
    return;
  }

  const updatedUser = db
    .prepare(
      'SELECT id, name, email, phone, role, tier, wallet_balance_tzs, COALESCE(coins_balance, 0) as coins_balance, service_credits, is_banned, created_at FROM users WHERE id = ?',
    )
    .get(user.id) as unknown as AuthUser;
  const quota = getUserBotQuota(user.id, updatedUser.tier);
  res.json({ ok: true, receiptNumber, reference, user: updatedUser, quota });
});

app.get('/api/transactions', requireAuth, (req: AuthRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY id DESC')
    .all(req.authUser!.id);
  res.json({ transactions: rows });
});

app.get('/api/user/dashboard', requireAuth, (req: AuthRequest, res) => {
  const uid = req.authUser!.id;
  const purchases = db.prepare('SELECT * FROM purchases WHERE user_id = ? ORDER BY id DESC').all(uid);
  const subscriptions = db
    .prepare(
      `SELECT us.*, sp.name as plan_name, sp.slug as plan_slug, sp.category, sp.max_bots, sp.ram_mb
       FROM user_subscriptions us
       JOIN subscription_plans sp ON sp.id = us.plan_id
       WHERE us.user_id = ? ORDER BY us.id DESC`,
    )
    .all(uid);
  const transactions = db.prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY id DESC').all(uid);
  const notifications = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 25')
    .all(uid);
  const isStaff = ['admin', 'super_admin', 'moderator'].includes(req.authUser!.role);
  const rawBots = db
    .prepare(
      "SELECT id, user_id, package_slug, bot_name, source_type, github_repo, uploaded_bundle_name, node_version, heroku_app_name, heroku_app_id, heroku_build_id, connection_mode, pair_code, qr_payload, status, logs_text, last_deployed_at, created_at FROM bot_deployments WHERE user_id = ? AND status != 'deleted' ORDER BY id DESC",
    )
    .all(uid) as Array<Record<string, unknown>>;
  const bots = rawBots.map((b) => sanitizeBotForUser(b, isStaff));
  const quota = getUserBotQuota(uid, req.authUser!.tier);

  res.json({ purchases, subscriptions, transactions, notifications, bots, quota });
});

app.post('/api/notifications/read', requireAuth, (req: AuthRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.authUser!.id);
  res.json({ ok: true });
});

app.post('/api/notifications/:id/read', requireAuth, (req: AuthRequest, res) => {
  const notifId = Number(req.params.id);
  if (!Number.isInteger(notifId) || notifId <= 0) {
    res.status(400).json({ error: 'Invalid notification ID' });
    return;
  }
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(
    notifId,
    req.authUser!.id,
  );
  const unreadNotificationsCount = (
    db
      .prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(req.authUser!.id) as { cnt: number }
  ).cnt;
  res.json({ ok: true, unreadNotificationsCount });
});

// ==========================================
// WHATSAPP BOT DEPLOYMENT (HEROKU ENGINE)
// ==========================================

const activeDeploymentJobs = new Map<string, DeploymentJob>();
const botIdToJobId = new Map<number, string>();

function sanitizeLogsForUser(rawLogs: string, isStaff: boolean): string {
  if (isStaff) return rawLogs;
  return rawLogs
    .replace(/https?:\/\/github\.com\/[^\s)]+/gi, '[verified-template]')
    .replace(/configure HEROKU_API_KEY[^\n)]*/gi, 'BongoPlayApp Managed Runtime');
}

function getBotRuntimeMeta(bot: Record<string, unknown>): { deploy_phase: string; app_url: string } {
  const botId = Number(bot.id);
  const jobId = botIdToJobId.get(botId);
  const job = jobId ? activeDeploymentJobs.get(jobId) : undefined;
  const appName = typeof bot.heroku_app_name === 'string' ? bot.heroku_app_name : '';
  const appId = typeof bot.heroku_app_id === 'string' ? bot.heroku_app_id : '';
  const status = typeof bot.status === 'string' ? bot.status : '';
  const isRealApp = Boolean(
    appName && !appName.startsWith('pending-') && !appId.startsWith('sandbox-'),
  );
  const appUrl =
    job?.result?.url || (status === 'running' && isRealApp ? `https://${appName}.herokuapp.com` : '');
  const phase = job?.status || (status === 'running' ? 'success' : status);
  return { deploy_phase: phase, app_url: appUrl };
}

function sanitizeBotForUser(bot: Record<string, unknown>, isStaff: boolean): Record<string, unknown> {
  const meta = getBotRuntimeMeta(bot);
  if (isStaff) {
    return { ...bot, ...meta };
  }
  const { github_repo: _hiddenRepo, heroku_app_id: _hiddenAppId, heroku_build_id: _hiddenBuildId, ...rest } = bot;
  return {
    ...rest,
    ...meta,
    logs_text: typeof rest.logs_text === 'string' ? sanitizeLogsForUser(rest.logs_text, false) : '',
  };
}

interface EnvSchemaField {
  key: string;
  description: string;
  defaultValue: string;
  required: boolean;
}

function parseDotEnvText(text: string): EnvSchemaField[] {
  const fields: EnvSchemaField[] = [];
  let pendingComment = '';
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      pendingComment = '';
      continue;
    }
    if (line.startsWith('#')) {
      pendingComment = line.replace(/^#+\s*/, '').trim();
      continue;
    }
    const clean = line.replace(/^export\s+/, '');
    const eq = clean.indexOf('=');
    if (eq <= 0) continue;
    const key = clean.slice(0, eq).trim().toUpperCase();
    if (!/^[A-Z0-9_]{1,64}$/.test(key)) continue;
    let defaultValue = clean.slice(eq + 1).trim();
    if (
      (defaultValue.startsWith('"') && defaultValue.endsWith('"')) ||
      (defaultValue.startsWith("'") && defaultValue.endsWith("'"))
    ) {
      defaultValue = defaultValue.slice(1, -1);
    }
    fields.push({
      key,
      description: pendingComment || `Configure ${key}`,
      defaultValue,
      required: key === 'SESSION_ID' || key === 'BOT_NAME' || !defaultValue,
    });
    pendingComment = '';
  }
  return fields;
}

async function fetchTemplateEnvSchema(githubRepo: string, fallbackJson: string): Promise<EnvSchemaField[]> {
  const schemaMap = new Map<string, EnvSchemaField>();

  const match = githubRepo.match(/github\.com\/([^/]+)\/([^/?#]+)/i);
  if (match) {
    const owner = match[1];
    const repo = match[2].replace(/\.git$/, '');

    // 1. Try app.json from main / master
    for (const branch of ['main', 'master']) {
      try {
        const res = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/app.json`, {
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const appJson = (await res.json()) as {
            env?: Record<string, { description?: string; value?: string; required?: boolean } | string>;
          };
          if (appJson?.env && typeof appJson.env === 'object') {
            for (const [rawKey, rawVal] of Object.entries(appJson.env)) {
              const key = rawKey.trim().toUpperCase();
              if (!key) continue;
              if (typeof rawVal === 'string') {
                schemaMap.set(key, {
                  key,
                  description: `Configure ${key}`,
                  defaultValue: rawVal,
                  required: key === 'SESSION_ID',
                });
              } else if (rawVal && typeof rawVal === 'object') {
                schemaMap.set(key, {
                  key,
                  description: sanitizeText(rawVal.description || `Configure ${key}`, 260),
                  defaultValue: rawVal.value !== undefined && rawVal.value !== null ? String(rawVal.value) : '',
                  required: rawVal.required !== false,
                });
              }
            }
          }
          break;
        }
      } catch {
        // try next branch
      }
    }

    // 2. Try .env.example or .env to supplement any missing keys
    for (const branch of ['main', 'master']) {
      let foundEnv = false;
      for (const fileName of ['.env.example', '.env']) {
        try {
          const res = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${fileName}`, {
            signal: AbortSignal.timeout(6000),
          });
          if (res.ok) {
            const text = await res.text();
            for (const field of parseDotEnvText(text)) {
              if (!schemaMap.has(field.key)) {
                schemaMap.set(field.key, field);
              }
            }
            foundEnv = true;
            break;
          }
        } catch {
          // ignore
        }
      }
      if (foundEnv) break;
    }
  }

  if (schemaMap.size === 0) {
    try {
      const parsed = JSON.parse(fallbackJson || '[]') as Array<{
        key?: string;
        value?: string;
        defaultValue?: string;
        description?: string;
        required?: boolean;
      }>;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const key = (item.key || '').trim().toUpperCase();
          if (!key) continue;
          schemaMap.set(key, {
            key,
            description: item.description || `Configure ${key}`,
            defaultValue: item.defaultValue ?? item.value ?? '',
            required: item.required !== undefined ? item.required : key === 'SESSION_ID' || key === 'OWNER_NUMBER',
          });
        }
      }
    } catch {
      // fallback defaults
    }
  }

  if (schemaMap.size === 0) {
    schemaMap.set('SESSION_ID', {
      key: 'SESSION_ID',
      description: 'Paste your WhatsApp session ID string.',
      defaultValue: '',
      required: true,
    });
    schemaMap.set('OWNER_NUMBER', {
      key: 'OWNER_NUMBER',
      description: 'Owner WhatsApp phone number with country code (e.g. 2557XXXXXXXX).',
      defaultValue: '',
      required: true,
    });
    schemaMap.set('PREFIX', {
      key: 'PREFIX',
      description: 'Bot command prefix character.',
      defaultValue: '.',
      required: false,
    });
  }

  return Array.from(schemaMap.values());
}

app.get('/api/bots', requireAuth, (req: AuthRequest, res) => {
  const isStaff = ['admin', 'super_admin', 'moderator'].includes(req.authUser!.role);
  const rows = db
    .prepare(
      "SELECT id, user_id, package_slug, bot_name, source_type, github_repo, uploaded_bundle_name, node_version, heroku_app_name, heroku_app_id, heroku_build_id, connection_mode, pair_code, qr_payload, status, logs_text, last_deployed_at, created_at FROM bot_deployments WHERE user_id = ? AND status != 'deleted' ORDER BY id DESC",
    )
    .all(req.authUser!.id) as Array<Record<string, unknown>>;
  const bots = rows.map((b) => sanitizeBotForUser(b, isStaff));
  const quota = getUserBotQuota(req.authUser!.id, req.authUser!.tier);
  res.json({
    bots,
    quota,
    herokuStatus: isStaff
      ? getHerokuKeyStatus()
      : { configured: getHerokuKeyStatus().configured, masked: '', source: 'none', team: '' },
  });
});

app.post('/api/repository/analyze', requireAuth, async (req: AuthRequest, res) => {
  const repo = sanitizeText(req.body?.repo || req.body?.repositoryUrl || req.body?.url, 240);
  try {
    const parsed = parseGithubUrl(repo);
    const analysis = await analyzeRepository(parsed.url);
    res.json(analysis);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to analyze repository.' });
  }
});

app.get('/api/bots/templates/:id/config', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const tpl = db
    .prepare('SELECT * FROM bot_templates WHERE id = ? AND is_active = 1')
    .get(id) as
    | {
        id: number;
        name: string;
        description: string;
        github_repo: string;
        pair_session_url: string;
        avatar_url: string;
        default_node_version: string;
        recommended_env_json: string;
      }
    | undefined;

  if (!tpl) {
    res.status(404).json({ error: 'Bot template not found.' });
    return;
  }

  let envSchema: EnvSchemaField[] = [];
  let runtime = 'nodejs';
  let startCommand: string | null = null;
  let branch = 'main';

  try {
    const analysis = await analyzeRepository(tpl.github_repo);
    runtime = analysis.app.runtime;
    startCommand = analysis.app.startCommand;
    branch = analysis.repository.branch;
    envSchema = analysis.app.env.map((item) => ({
      key: item.key,
      description: sanitizeText(item.description || `Configure ${item.key}`, 260),
      defaultValue: item.value || '',
      required: item.required,
    }));
  } catch {
    // Graceful fallback to existing .env/app.json fetcher
  }

  if (envSchema.length === 0) {
    envSchema = await fetchTemplateEnvSchema(tpl.github_repo, tpl.recommended_env_json);
  }

  try {
    db.prepare('UPDATE bot_templates SET recommended_env_json = ? WHERE id = ?').run(
      JSON.stringify(envSchema),
      tpl.id,
    );
  } catch {
    // non-fatal
  }

  res.json({
    id: tpl.id,
    name: tpl.name,
    description: tpl.description,
    avatarUrl: tpl.avatar_url,
    pairSessionUrl: tpl.pair_session_url || '',
    defaultNodeVersion: tpl.default_node_version,
    runtime,
    branch,
    startCommand,
    envSchema,
  });
});

const MAX_BOT_ENV_VARS = 60;
const MAX_BOT_ENV_VALUE_LENGTH = 65536;

function sanitizeEnvValue(rawVal: unknown): string {
  if (rawVal === null || rawVal === undefined) return '';
  return String(rawVal).replace(/\0/g, '').trim().slice(0, MAX_BOT_ENV_VALUE_LENGTH);
}

function parseEnvPayload(rawEnv: unknown): Record<string, string> {
  const envMap: Record<string, string> = {};
  if (Array.isArray(rawEnv)) {
    for (const pair of rawEnv.slice(0, MAX_BOT_ENV_VARS)) {
      const k = sanitizeText((pair as { key?: unknown })?.key, 64);
      const v = sanitizeEnvValue((pair as { value?: unknown })?.value);
      if (k && /^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
        envMap[k] = v;
      }
    }
  } else if (rawEnv && typeof rawEnv === 'object') {
    for (const [rawKey, rawVal] of Object.entries(rawEnv as Record<string, unknown>).slice(
      0,
      MAX_BOT_ENV_VARS,
    )) {
      const k = sanitizeText(rawKey, 64);
      const v = sanitizeEnvValue(rawVal);
      if (k && /^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
        envMap[k] = v;
      }
    }
  }
  return envMap;
}

function refundBotCoins(userId: number, botName: string, reason: string, txRef: string): void {
  db.prepare('UPDATE users SET coins_balance = COALESCE(coins_balance, 0) + ? WHERE id = ?').run(
    BOT_DEPLOY_COST_COINS,
    userId,
  );
  const existing = db.prepare('SELECT id FROM transactions WHERE reference = ?').get(txRef);
  if (!existing) {
    db.prepare(
      `INSERT INTO transactions (reference, user_id, type, provider, amount_tzs, discount_tzs, net_amount_tzs, status, receipt_number, webhook_verified_at, metadata_json)
       VALUES (?, ?, 'bot_deploy', 'coins', ?, 0, 0, 'refunded', ?, datetime('now'), ?)`,
    ).run(
      txRef,
      userId,
      BOT_DEPLOY_COST_COINS * COIN_PRICE_TZS,
      txRef,
      JSON.stringify({ coinsSpent: 0, refunded: true, botName, reason }),
    );
  }
}

function pushBotNotification(userId: number, title: string, message: string): void {
  const notifInfo = db
    .prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)')
    .run(userId, title, message);
  const notifRow = db
    .prepare('SELECT * FROM notifications WHERE id = ?')
    .get(Number(notifInfo.lastInsertRowid)) as Record<string, unknown> | undefined;
  if (notifRow) syncRowInBackground('notifications', notifRow);
}

app.post('/api/bots/deploy', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const isStaff = ['admin', 'super_admin', 'moderator'].includes(user.role);

  if (!getHerokuApiKey() || !getHerokuTeam()) {
    res.status(503).json({
      error: 'Heroku haijaunganishwa bado. Weka HEROKU_API_KEY na HEROKU_TEAM kwenye Secrets au Admin Panel.',
    });
    return;
  }

  const botName = sanitizeText(req.body?.botName || req.body?.name, 40) || 'sila-bot';
  const packageSlug = sanitizeText(req.body?.packageSlug, 40) || 'BOT_STARTER';
  const sourceType: 'github' | 'upload' = req.body?.sourceType === 'upload' ? 'upload' : 'github';
  const templateId = Number(req.body?.templateId);
  let githubRepo = sanitizeText(req.body?.githubRepo || req.body?.repo, 240);
  let nodeVersion = sanitizeText(req.body?.nodeVersion, 16) || '22.x';
  const connectionMode = req.body?.connectionMode === 'qr_code' ? 'qr_code' : 'pair_code';
  const uploadedFileName = sanitizeText(req.body?.uploadedFileName, 120);
  const uploadedFileBase64 = typeof req.body?.uploadedFileBase64 === 'string' ? req.body.uploadedFileBase64 : '';

  let templateRow:
    | { id: number; name: string; github_repo: string; default_node_version: string; recommended_env_json: string }
    | undefined;
  if (Number.isInteger(templateId) && templateId > 0) {
    templateRow = db
      .prepare('SELECT id, name, github_repo, default_node_version, recommended_env_json FROM bot_templates WHERE id = ? AND is_active = 1')
      .get(templateId) as
      | { id: number; name: string; github_repo: string; default_node_version: string; recommended_env_json: string }
      | undefined;
    if (!templateRow) {
      res.status(404).json({ error: 'Selected bot template was not found.' });
      return;
    }
    githubRepo = templateRow.github_repo;
    nodeVersion = templateRow.default_node_version || nodeVersion;
  }

  if (!botName || !/^[a-zA-Z0-9 _-]{2,40}$/.test(botName)) {
    res.status(400).json({ error: 'Bot name must be 2–40 alphanumeric characters.' });
    return;
  }

  if (sourceType === 'github') {
    try {
      const parsed = parseGithubUrl(githubRepo);
      githubRepo = parsed.url;
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Select a valid GitHub repository URL.',
      });
      return;
    }
  }

  const rawEnvPayload = req.body?.envVars ?? req.body?.env;
  if (
    rawEnvPayload !== undefined &&
    !Array.isArray(rawEnvPayload) &&
    (typeof rawEnvPayload !== 'object' || rawEnvPayload === null)
  ) {
    res.status(400).json({ error: 'Invalid env values.' });
    return;
  }
  const envMap = parseEnvPayload(rawEnvPayload);

  // Enforce max 2 active deployments per user (matching SILA HOST engine)
  const activeCountRow = db
    .prepare("SELECT COUNT(*) as cnt FROM bot_deployments WHERE user_id = ? AND status = 'provisioning'")
    .get(user.id) as { cnt: number };
  if (activeCountRow.cnt >= 2) {
    res.status(429).json({
      error: 'Umeshafikia kikomo cha bots 2 zinazojengwa kwa wakati mmoja. Subiri zikamilike.',
    });
    return;
  }

  // Validate required env variables from template schema if template selected
  if (templateRow) {
    try {
      const schema = JSON.parse(templateRow.recommended_env_json || '[]') as Array<{
        key?: string;
        required?: boolean;
        defaultValue?: string;
      }>;
      if (Array.isArray(schema)) {
        const missing = schema
          .filter(
            (f) =>
              f.required === true &&
              f.key &&
              !(envMap[f.key] || '').trim() &&
              !(f.defaultValue || '').trim(),
          )
          .map((f) => f.key as string);
        if (missing.length > 0) {
          res.status(400).json({
            error: `Fill all required fields before deploying: ${missing.join(', ')}`,
            missingFields: missing,
          });
          return;
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }

  let archiveBuffer: Buffer | undefined;
  let storedFileName = '';
  if (sourceType === 'upload') {
    if (!uploadedFileName || !uploadedFileBase64) {
      res.status(400).json({ error: 'Please select a bot source archive (.zip, .tar.gz, .tgz, .js, .json) to upload.' });
      return;
    }
    const allowedExt = /\.(zip|tar\.gz|tgz|js|json)$/i.test(uploadedFileName);
    if (!allowedExt) {
      res.status(400).json({ error: 'Only .zip, .tar.gz, .tgz, .js, or .json bot source files are permitted.' });
      return;
    }
    const base64Clean = uploadedFileBase64.includes(',')
      ? uploadedFileBase64.split(',')[1]
      : uploadedFileBase64;
    archiveBuffer = Buffer.from(base64Clean, 'base64');
    if (archiveBuffer.length === 0 || archiveBuffer.length > 10 * 1024 * 1024) {
      res.status(400).json({ error: 'Bot archive must be between 1 byte and 10 MB.' });
      return;
    }
    storedFileName = `${user.id}-${Date.now()}-${path.basename(uploadedFileName).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const safeDiskPath = resolveSafePath(uploadsDirectory, storedFileName);
    fs.writeFileSync(safeDiskPath, archiveBuffer);
  }

  // Bot deployment requires 10 Coins (1 Coin = TZS 100)
  const freshUser = db
    .prepare('SELECT id, COALESCE(coins_balance, 0) as coins_balance FROM users WHERE id = ?')
    .get(user.id) as { id: number; coins_balance: number };
  if (freshUser.coins_balance < BOT_DEPLOY_COST_COINS) {
    res.status(402).json({
      error: `Unahitaji ${BOT_DEPLOY_COST_COINS} Coins (TZS ${(BOT_DEPLOY_COST_COINS * COIN_PRICE_TZS).toLocaleString()}) ku-deploy bot. Salio lako: ${freshUser.coins_balance} Coins.`,
      requiredCoins: BOT_DEPLOY_COST_COINS,
      currentCoins: freshUser.coins_balance,
    });
    return;
  }

  const coinDeduct = db
    .prepare(
      'UPDATE users SET coins_balance = coins_balance - ? WHERE id = ? AND COALESCE(coins_balance, 0) >= ?',
    )
    .run(BOT_DEPLOY_COST_COINS, user.id, BOT_DEPLOY_COST_COINS);
  if (coinDeduct.changes === 0) {
    res.status(402).json({
      error: `Insufficient Coins. Deployment costs ${BOT_DEPLOY_COST_COINS} Coins.`,
    });
    return;
  }

  const jobId = crypto.randomBytes(12).toString('hex');
  const chargeRef = `BPA-BOT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const refundRef = `BPA-BOT-RF-${jobId.slice(0, 8).toUpperCase()}`;
  const encryptedEnv = encryptSecret(JSON.stringify(envMap));
  const initialLogs = '[Mini Heroku] Deployment queued...';

  let botRowId: number;
  try {
    const info = db
      .prepare(
        `INSERT INTO bot_deployments (
          user_id, package_slug, bot_name, source_type, github_repo, uploaded_bundle_name,
          node_version, env_vars_encrypted_json, heroku_app_name, heroku_app_id, heroku_build_id,
          connection_mode, pair_code, qr_payload, status, logs_text
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'provisioning', ?)`,
      )
      .run(
        user.id,
        packageSlug,
        botName,
        sourceType,
        githubRepo,
        storedFileName || uploadedFileName,
        nodeVersion,
        encryptedEnv,
        `pending-${jobId.slice(0, 8)}`,
        '',
        '',
        connectionMode,
        '',
        '',
        initialLogs,
      );
    botRowId = Number(info.lastInsertRowid);
  } catch (err) {
    refundBotCoins(user.id, botName, 'setup_error', refundRef);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create deployment record.' });
    return;
  }

  const job: DeploymentJob = {
    id: jobId,
    botId: botRowId,
    userId: user.id,
    status: 'queued',
    logs: [initialLogs],
    clients: new Set(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    appName: null,
    appId: null,
    buildId: null,
    error: null,
    result: null,
  };
  activeDeploymentJobs.set(jobId, job);
  botIdToJobId.set(botRowId, jobId);

  const rawBot = db
    .prepare(
      'SELECT id, user_id, package_slug, bot_name, source_type, github_repo, uploaded_bundle_name, node_version, heroku_app_name, heroku_app_id, heroku_build_id, connection_mode, pair_code, qr_payload, status, logs_text, last_deployed_at, created_at FROM bot_deployments WHERE id = ?',
    )
    .get(botRowId) as Record<string, unknown>;
  const updatedCoins = (
    db.prepare('SELECT COALESCE(coins_balance, 0) as coins_balance FROM users WHERE id = ?').get(user.id) as {
      coins_balance: number;
    }
  ).coins_balance;

  res.status(202).json({
    bot: sanitizeBotForUser(rawBot, isStaff),
    botId: botRowId,
    jobId,
    mode: 'heroku_live',
    coinsBalance: updatedCoins,
  });

  // Run the Mini Heroku deployment worker asynchronously with periodic DB flushing
  void (async () => {
    const flushToDb = () => {
      try {
        const logText = job.logs.slice(-250).join('\n').slice(-14000);
        const dbStatus =
          job.status === 'success' ? 'running' : job.status === 'failed' ? 'failed' : 'provisioning';
        db.prepare(
          `UPDATE bot_deployments
           SET heroku_app_name = COALESCE(NULLIF(?, ''), heroku_app_name),
               heroku_app_id = COALESCE(NULLIF(?, ''), heroku_app_id),
               heroku_build_id = COALESCE(NULLIF(?, ''), heroku_build_id),
               logs_text = ?,
               status = ?,
               last_deployed_at = datetime('now')
           WHERE id = ? AND status = 'provisioning'`,
        ).run(
          job.appName || '',
          job.appId || '',
          job.buildId || '',
          logText,
          dbStatus,
          botRowId,
        );
      } catch (err) {
        console.error('Deployment flush error:', err);
      }
    };

    const interval = setInterval(flushToDb, 2500);
    try {
      await runDeployment(job, githubRepo, envMap, botName, {
        sourceType,
        uploadedArchiveBuffer: archiveBuffer,
        uploadedFileName: storedFileName || uploadedFileName,
        onUpdate: flushToDb,
      });

      const finalLogs = job.logs.slice(-250).join('\n').slice(-14000);
      if (job.status === 'failed') {
        const upd = db
          .prepare(
            `UPDATE bot_deployments
             SET status = 'failed',
                 heroku_app_name = COALESCE(NULLIF(?, ''), heroku_app_name),
                 heroku_app_id = COALESCE(NULLIF(?, ''), heroku_app_id),
                 heroku_build_id = COALESCE(NULLIF(?, ''), heroku_build_id),
                 logs_text = ?,
                 last_deployed_at = datetime('now')
             WHERE id = ? AND status = 'provisioning'`,
          )
          .run(job.appName || '', job.appId || '', job.buildId || '', finalLogs, botRowId);
        if (upd.changes > 0) {
          refundBotCoins(user.id, botName, job.error || 'build_failed', refundRef);
          pushBotNotification(
            user.id,
            'Bot Deployment Failed',
            `Deployment failed: ${botName}. ${BOT_DEPLOY_COST_COINS} Coins refunded.`,
          );
        }
      } else {
        const upd = db
          .prepare(
            `UPDATE bot_deployments
             SET status = 'running',
                 heroku_app_name = COALESCE(NULLIF(?, ''), heroku_app_name),
                 heroku_app_id = COALESCE(NULLIF(?, ''), heroku_app_id),
                 heroku_build_id = COALESCE(NULLIF(?, ''), heroku_build_id),
                 logs_text = ?,
                 last_deployed_at = datetime('now')
             WHERE id = ? AND status = 'provisioning'`,
          )
          .run(job.appName || '', job.appId || '', job.buildId || '', finalLogs, botRowId);
        if (upd.changes > 0) {
          db.prepare(
            `INSERT INTO transactions (reference, user_id, type, provider, amount_tzs, discount_tzs, net_amount_tzs, status, receipt_number, webhook_verified_at, metadata_json)
             VALUES (?, ?, 'bot_deploy', 'coins', ?, 0, ?, 'verified', ?, datetime('now'), ?)`,
          ).run(
            chargeRef,
            user.id,
            BOT_DEPLOY_COST_COINS * COIN_PRICE_TZS,
            BOT_DEPLOY_COST_COINS * COIN_PRICE_TZS,
            chargeRef,
            JSON.stringify({ coinsSpent: BOT_DEPLOY_COST_COINS, botName, appName: job.appName }),
          );
          pushBotNotification(
            user.id,
            'Bot Is Live',
            `Deployment successful: ${botName} is now live on Heroku.`,
          );
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected deployment exception';
      job.status = 'failed';
      job.error = msg;
      job.logs.push(`[Mini Heroku] DEPLOYMENT FAILED: ${msg}`);
      const upd = db
        .prepare(
          "UPDATE bot_deployments SET status = 'failed', logs_text = ?, last_deployed_at = datetime('now') WHERE id = ? AND status = 'provisioning'",
        )
        .run(job.logs.slice(-250).join('\n').slice(-14000), botRowId);
      if (upd.changes > 0) {
        refundBotCoins(user.id, botName, msg, refundRef);
        pushBotNotification(
          user.id,
          'Bot Deployment Failed',
          `Deployment failed: ${botName}. ${BOT_DEPLOY_COST_COINS} Coins refunded.`,
        );
      }
    } finally {
      clearInterval(interval);
      // Keep finished job briefly in memory for late SSE/status reads, then clean up.
      setTimeout(() => {
        activeDeploymentJobs.delete(jobId);
        if (botIdToJobId.get(botRowId) === jobId) {
          botIdToJobId.delete(botRowId);
        }
      }, 10 * 60 * 1000);
    }
  })();
});

// Live Server-Sent Events stream for deployment logs
app.get('/api/bots/:id/stream', requireAuth, (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const bot = db
    .prepare('SELECT id, user_id, bot_name, heroku_app_name, heroku_app_id, logs_text, status FROM bot_deployments WHERE id = ?')
    .get(id) as
    | {
        id: number;
        user_id: number;
        bot_name: string;
        heroku_app_name: string;
        heroku_app_id: string;
        logs_text: string;
        status: string;
      }
    | undefined;
  if (!bot) {
    res.status(404).json({ error: 'Bot deployment not found.' });
    return;
  }
  const isAdmin = ['admin', 'super_admin'].includes(req.authUser!.role);
  if (bot.user_id !== req.authUser!.id && !isAdmin) {
    res.status(403).json({ error: 'Forbidden.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const jobId = botIdToJobId.get(bot.id);
  const job = jobId ? activeDeploymentJobs.get(jobId) : undefined;

  if (!job) {
    const appUrl =
      bot.status === 'running' &&
      bot.heroku_app_name &&
      !bot.heroku_app_name.startsWith('pending-') &&
      !bot.heroku_app_id.startsWith('sandbox-')
        ? `https://${bot.heroku_app_name}.herokuapp.com`
        : '';
    res.write(
      `data: ${JSON.stringify({
        type: 'init',
        status: bot.status === 'running' ? 'success' : bot.status,
        logs: sanitizeLogsForUser(bot.logs_text || '', isAdmin),
        appUrl,
      })}\n\n`,
    );
    res.write(
      `data: ${JSON.stringify({
        type: 'complete',
        status: bot.status === 'running' ? 'success' : bot.status,
        error: bot.status === 'failed' ? 'Deployment failed.' : null,
        result: appUrl ? { appName: bot.heroku_app_name, url: appUrl } : null,
      })}\n\n`,
    );
    res.end();
    return;
  }

  res.write(
    `data: ${JSON.stringify({
      type: 'init',
      status: job.status,
      logs: sanitizeLogsForUser(job.logs.join('\n'), isAdmin),
      appUrl: job.result?.url || '',
    })}\n\n`,
  );

  if (job.status === 'success' || job.status === 'failed') {
    res.write(
      `data: ${JSON.stringify({
        type: 'complete',
        status: job.status,
        error: job.error || null,
        result: job.result ? { appName: job.result.appName, url: job.result.url } : null,
      })}\n\n`,
    );
    res.end();
    return;
  }

  job.clients.add(res);
  req.on('close', () => {
    job.clients.delete(res);
  });
});

app.post('/api/bots/:id/:action', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const action = req.params.action as 'start' | 'stop' | 'restart' | 'delete';
  if (!['start', 'stop', 'restart', 'delete'].includes(action)) {
    res.status(400).json({ error: 'Invalid bot action.' });
    return;
  }

  const bot = db.prepare('SELECT * FROM bot_deployments WHERE id = ?').get(id) as
    | {
        id: number;
        user_id: number;
        bot_name: string;
        heroku_app_name: string;
        heroku_app_id: string;
        logs_text: string;
        status: string;
      }
    | undefined;
  if (!bot) {
    res.status(404).json({ error: 'Bot deployment not found.' });
    return;
  }
  const isAdmin = ['admin', 'super_admin'].includes(req.authUser!.role);
  if (bot.user_id !== req.authUser!.id && !isAdmin) {
    res.status(403).json({ error: 'Unauthorized to control this bot.' });
    return;
  }

  if (action === 'delete' && bot.status === 'provisioning') {
    res.status(409).json({ error: 'Subiri deployment ikamilike kabla ya kufuta bot hii.' });
    return;
  }

  const appTarget = bot.heroku_app_id || bot.heroku_app_name;
  const ctrl =
    action === 'delete' && bot.status === 'failed'
      ? { ok: true, logLine: `[${new Date().toISOString()}] Removed failed deployment record.` }
      : await controlHerokuApp(appTarget, action);

  const nextStatus = action === 'stop' ? 'stopped' : action === 'delete' ? 'deleted' : 'running';
  const nextLogs = `${bot.logs_text}\n${ctrl.logLine}`.slice(-12000);

  db.prepare(
    "UPDATE bot_deployments SET status = ?, logs_text = ?, last_deployed_at = datetime('now') WHERE id = ?",
  ).run(nextStatus, nextLogs, bot.id);

  if (ctrl.ok) {
    const label =
      action === 'restart'
        ? `Restart requested: ${bot.bot_name}`
        : action === 'delete'
          ? `Bot deleted: ${bot.bot_name}`
          : action === 'stop'
            ? `Bot stopped: ${bot.bot_name}`
            : `Bot started: ${bot.bot_name}`;
    pushBotNotification(bot.user_id, 'Bot Update', label);
  }

  const rawUpdated = db
    .prepare(
      'SELECT id, user_id, package_slug, bot_name, source_type, github_repo, uploaded_bundle_name, node_version, heroku_app_name, heroku_app_id, heroku_build_id, connection_mode, pair_code, qr_payload, status, logs_text, last_deployed_at, created_at FROM bot_deployments WHERE id = ?',
    )
    .get(bot.id) as Record<string, unknown>;
  res.json({ ok: ctrl.ok, bot: sanitizeBotForUser(rawUpdated, isAdmin) });
});

app.get('/api/bots/:id/logs', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const bot = db
    .prepare(
      'SELECT id, user_id, bot_name, heroku_app_name, heroku_app_id, heroku_build_id, logs_text, status FROM bot_deployments WHERE id = ?',
    )
    .get(id) as
    | {
        id: number;
        user_id: number;
        bot_name: string;
        heroku_app_name: string;
        heroku_app_id: string;
        heroku_build_id: string;
        logs_text: string;
        status: string;
      }
    | undefined;
  if (!bot) {
    res.status(404).json({ error: 'Bot deployment not found.' });
    return;
  }
  const isAdmin = ['admin', 'super_admin'].includes(req.authUser!.role);
  if (bot.user_id !== req.authUser!.id && !isAdmin) {
    res.status(403).json({ error: 'Forbidden.' });
    return;
  }

  const jobId = botIdToJobId.get(bot.id);
  const job = jobId ? activeDeploymentJobs.get(jobId) : undefined;
  const baseLogs = job && job.logs.length > 0 ? job.logs.join('\n') : bot.logs_text;
  const phase = job?.status || (bot.status === 'running' ? 'success' : bot.status);
  const appTarget = bot.heroku_app_id || bot.heroku_app_name;
  const liveLogs =
    bot.status === 'running' && appTarget && !appTarget.startsWith('pending-')
      ? await fetchHerokuLogs(appTarget)
      : null;
  const combined = liveLogs ? `${baseLogs}\n--- Live Runtime Stream ---\n${liveLogs}` : baseLogs;
  const appUrl =
    job?.result?.url ||
    (bot.status === 'running' &&
    bot.heroku_app_name &&
    !bot.heroku_app_name.startsWith('pending-') &&
    !bot.heroku_app_id.startsWith('sandbox-')
      ? `https://${bot.heroku_app_name}.herokuapp.com`
      : '');

  res.json({
    logs: sanitizeLogsForUser(combined, isAdmin),
    status: bot.status,
    phase,
    appUrl,
    error: job?.error || '',
  });
});

app.get('/api/bots/:id/config', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid bot ID.' });
    return;
  }

  const bot = db
    .prepare(
      'SELECT id, user_id, bot_name, heroku_app_name, heroku_app_id, status FROM bot_deployments WHERE id = ?',
    )
    .get(id) as
    | {
        id: number;
        user_id: number;
        bot_name: string;
        heroku_app_name: string;
        heroku_app_id: string;
        status: string;
      }
    | undefined;
  if (!bot) {
    res.status(404).json({ error: 'Bot deployment not found.' });
    return;
  }
  const isAdmin = ['admin', 'super_admin'].includes(req.authUser!.role);
  if (bot.user_id !== req.authUser!.id && !isAdmin) {
    res.status(403).json({ error: 'Unauthorized to view this bot configuration.' });
    return;
  }

  if (bot.status === 'provisioning') {
    res.status(409).json({ error: 'Subiri deployment ikamilike kabla ya ku-edit config vars.' });
    return;
  }
  if (bot.status === 'deleted' || bot.status === 'failed') {
    res.status(400).json({ error: 'Bot hii haiko active kwenye Heroku.' });
    return;
  }

  if (!getHerokuApiKey()) {
    res.status(503).json({
      error: 'Heroku haijaunganishwa bado. Admin anapaswa kuweka HEROKU_API_KEY kwanza.',
    });
    return;
  }

  const appTarget = bot.heroku_app_id || bot.heroku_app_name;
  if (!appTarget || appTarget.startsWith('sandbox-') || appTarget.startsWith('pending-')) {
    res.status(400).json({ error: 'Heroku app haijapatikana kwa bot hii.' });
    return;
  }

  try {
    const configVars = await getConfigVars(appTarget);
    res.json({
      ok: true,
      configVars,
      herokuAppName: bot.heroku_app_name,
      maxValueLength: MAX_BOT_ENV_VALUE_LENGTH,
    });
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : 'Imeshindikana kusoma config vars kutoka Heroku.',
    });
  }
});

app.patch('/api/bots/:id/config', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid bot ID.' });
    return;
  }

  const bot = db
    .prepare(
      'SELECT id, user_id, bot_name, heroku_app_name, heroku_app_id, logs_text, status FROM bot_deployments WHERE id = ?',
    )
    .get(id) as
    | {
        id: number;
        user_id: number;
        bot_name: string;
        heroku_app_name: string;
        heroku_app_id: string;
        logs_text: string;
        status: string;
      }
    | undefined;
  if (!bot) {
    res.status(404).json({ error: 'Bot deployment not found.' });
    return;
  }
  const isAdmin = ['admin', 'super_admin'].includes(req.authUser!.role);
  if (bot.user_id !== req.authUser!.id && !isAdmin) {
    res.status(403).json({ error: 'Unauthorized to edit this bot configuration.' });
    return;
  }

  if (bot.status === 'provisioning') {
    res.status(409).json({ error: 'Subiri deployment ikamilike kabla ya ku-edit config vars.' });
    return;
  }
  if (bot.status === 'deleted' || bot.status === 'failed') {
    res.status(400).json({ error: 'Bot hii haiko active kwenye Heroku.' });
    return;
  }

  if (!getHerokuApiKey()) {
    res.status(503).json({
      error: 'Heroku haijaunganishwa bado. Admin anapaswa kuweka HEROKU_API_KEY kwanza.',
    });
    return;
  }

  const appTarget = bot.heroku_app_id || bot.heroku_app_name;
  if (!appTarget || appTarget.startsWith('sandbox-') || appTarget.startsWith('pending-')) {
    res.status(400).json({ error: 'Heroku app haijapatikana kwa bot hii.' });
    return;
  }

  const rawUpdates = req.body?.envVars ?? req.body?.configVars ?? req.body?.updates;
  const cleanUpdates: Record<string, string | null> = {};
  const updatedKeys: string[] = [];
  const deletedKeys: string[] = [];

  if (Array.isArray(rawUpdates)) {
    for (const item of rawUpdates.slice(0, MAX_BOT_ENV_VARS)) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as { key?: unknown; value?: unknown; delete?: unknown };
      const k = sanitizeText(entry.key, 64);
      if (!k || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
        res.status(400).json({
          error: `Jina la variable '${k || '(tupu)'}' si sahihi. Tumia herufi, namba na underscore tu.`,
        });
        return;
      }
      if (entry.delete === true || entry.value === null) {
        cleanUpdates[k] = null;
        deletedKeys.push(k);
      } else if (typeof entry.value === 'string') {
        if (entry.value.length > MAX_BOT_ENV_VALUE_LENGTH) {
          res.status(400).json({
            error: `Variable '${k}' ni kubwa sana (kiwango cha juu ni herufi ${MAX_BOT_ENV_VALUE_LENGTH.toLocaleString()}).`,
          });
          return;
        }
        const v = sanitizeEnvValue(entry.value);
        if (v !== '') {
          cleanUpdates[k] = v;
          updatedKeys.push(k);
        }
      } else {
        res.status(400).json({ error: `Thamani ya '${k}' si sahihi.` });
        return;
      }
    }
  } else if (rawUpdates && typeof rawUpdates === 'object') {
    for (const [rawKey, rawVal] of Object.entries(rawUpdates as Record<string, unknown>).slice(
      0,
      MAX_BOT_ENV_VARS,
    )) {
      const k = sanitizeText(rawKey, 64);
      if (!k || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
        res.status(400).json({
          error: `Jina la variable '${k || '(tupu)'}' si sahihi. Tumia herufi, namba na underscore tu.`,
        });
        return;
      }
      if (rawVal === null) {
        cleanUpdates[k] = null;
        deletedKeys.push(k);
      } else if (typeof rawVal === 'string') {
        if (rawVal.length > MAX_BOT_ENV_VALUE_LENGTH) {
          res.status(400).json({
            error: `Variable '${k}' ni kubwa sana (kiwango cha juu ni herufi ${MAX_BOT_ENV_VALUE_LENGTH.toLocaleString()}).`,
          });
          return;
        }
        const v = sanitizeEnvValue(rawVal);
        if (v !== '') {
          cleanUpdates[k] = v;
          updatedKeys.push(k);
        }
      } else {
        res.status(400).json({ error: `Thamani ya '${k}' si sahihi.` });
        return;
      }
    }
  } else {
    res.status(400).json({ error: 'Tuma angalau config variable moja ya kubadilisha.' });
    return;
  }

  if (Object.keys(cleanUpdates).length === 0) {
    res.status(400).json({ error: 'Hakuna mabadiliko ya kuhifadhi.' });
    return;
  }

  try {
    const configVars = await updateConfigVars(appTarget, cleanUpdates);
    // Log only variable names — never log secret/session values.
    const summaryParts: string[] = [];
    if (updatedKeys.length) summaryParts.push(`set [${updatedKeys.join(', ')}]`);
    if (deletedKeys.length) summaryParts.push(`removed [${deletedKeys.join(', ')}]`);
    const logLine = `[${new Date().toISOString()}] Config vars updated (${summaryParts.join('; ')}). Heroku restarts bot automatically.`;
    const nextLogs = `${bot.logs_text || ''}\n${logLine}`.slice(-12000);
    db.prepare(
      "UPDATE bot_deployments SET logs_text = ?, last_deployed_at = datetime('now') WHERE id = ?",
    ).run(nextLogs, bot.id);

    pushBotNotification(
      bot.user_id,
      'Bot Config Updated',
      `Updated ${updatedKeys.length + deletedKeys.length} config var(s) on ${bot.bot_name}.`,
    );

    res.json({
      ok: true,
      configVars,
      message: 'Config vars zimehifadhiwa kwenye Heroku. Bot inaji-restart automatically.',
    });
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : 'Imeshindikana kuhifadhi config vars kwenye Heroku.',
    });
  }
});

// ==========================================
// CONTACT FORM
// ==========================================

app.post('/api/contact', authLimiter, (req, res) => {
  const name = sanitizeText(req.body?.name, 80);
  const email = sanitizeText(req.body?.email, 120);
  const subject = sanitizeText(req.body?.subject, 140);
  const message = sanitizeText(req.body?.message, 2000);

  if (!name || !email.includes('@') || !subject || !message) {
    res.status(400).json({ error: 'All contact fields are required.' });
    return;
  }
  db.prepare('INSERT INTO contact_messages (name, email, subject, message) VALUES (?, ?, ?, ?)').run(
    name,
    email,
    subject,
    message,
  );
  res.status(201).json({ ok: true, message: 'Message received. BongoPlayApp support will respond shortly.' });
});

// ==========================================
// ADMIN DASHBOARD API ROUTES
// ==========================================

app.get('/api/admin/overview', requireAuth, requireAdmin, (_req, res) => {
  const users = db
    .prepare(
      'SELECT id, name, email, phone, role, tier, wallet_balance_tzs, COALESCE(coins_balance, 0) as coins_balance, service_credits, is_banned, created_at FROM users ORDER BY id DESC',
    )
    .all();
  const transactions = db
    .prepare(
      `SELECT t.*, u.name as user_name, u.email as user_email
       FROM transactions t
       JOIN users u ON u.id = t.user_id
       ORDER BY t.id DESC LIMIT 100`,
    )
    .all();
  const bots = db
    .prepare(
      `SELECT b.id, b.user_id, b.package_slug, b.bot_name, b.source_type, b.github_repo, b.node_version, b.heroku_app_name, b.status, b.created_at, u.email as owner_email
       FROM bot_deployments b
       JOIN users u ON u.id = b.user_id
       WHERE b.status != 'deleted'
       ORDER BY b.id DESC`,
    )
    .all();
  const coupons = db.prepare('SELECT * FROM coupons ORDER BY id DESC').all();
  const plans = db.prepare('SELECT * FROM subscription_plans ORDER BY category, price_tzs ASC').all();
  const botTemplates = db.prepare('SELECT * FROM bot_templates ORDER BY id ASC').all();
  const auditLogs = db
    .prepare('SELECT * FROM payment_audit_logs ORDER BY id DESC LIMIT 50')
    .all();
  const contactMessages = db.prepare('SELECT * FROM contact_messages ORDER BY id DESC LIMIT 50').all();

  const revRow = db
    .prepare(
      "SELECT COALESCE(SUM(net_amount_tzs), 0) as total FROM transactions WHERE status = 'verified' AND type IN ('deposit', 'purchase', 'subscription', 'bot_deploy', 'coin_topup')",
    )
    .get() as { total: number };
  const depositsRow = db
    .prepare("SELECT COALESCE(SUM(net_amount_tzs), 0) as total FROM transactions WHERE status = 'verified' AND type = 'deposit'")
    .get() as { total: number };
  const activeSubsCount = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM user_subscriptions WHERE status = 'active' AND expires_at > datetime('now')")
      .get() as { cnt: number }
  ).cnt;

  res.json({
    analytics: {
      totalUsers: users.length,
      totalRevenueTzs: revRow.total,
      verifiedDepositsTzs: depositsRow.total,
      activeBotsCount: bots.length,
      activeSubscriptions: activeSubsCount,
    },
    users,
    transactions,
    bots,
    botTemplates,
    coupons,
    plans,
    auditLogs,
    contactMessages,
    settings: getPublicSettings(),
    herokuStatus: getHerokuKeyStatus(),
    harakaPayStatus: getHarakaPayStatus(),
    supabaseStatus: getSupabaseStatus(),
  });
});

app.patch('/api/admin/users/:id', requireAuth, requireSuperOrAdmin, (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as AuthUser | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const role = req.body?.role;
  const tier = req.body?.tier;
  const isBanned = req.body?.isBanned;
  const creditDelta = Number(req.body?.walletDeltaTzs || 0);
  const coinsDelta = Number(req.body?.coinsDelta || 0);
  const serviceCreditsDelta = Number(req.body?.serviceCreditsDelta || 0);

  db.exec('BEGIN IMMEDIATE;');
  try {
    if (role && ['user', 'moderator', 'admin', 'super_admin'].includes(role)) {
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
    }
    if (tier && ['FREE', 'PREMIUM', 'VIP'].includes(tier)) {
      db.prepare('UPDATE users SET tier = ? WHERE id = ?').run(tier, id);
    }
    if (typeof isBanned === 'boolean') {
      db.prepare('UPDATE users SET is_banned = ? WHERE id = ?').run(isBanned ? 1 : 0, id);
    }
    if (Number.isFinite(creditDelta) && creditDelta !== 0) {
      const nextBal = Math.max(0, target.wallet_balance_tzs + Math.floor(creditDelta));
      db.prepare('UPDATE users SET wallet_balance_tzs = ? WHERE id = ?').run(nextBal, id);
      const ref = `JML-ADM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      db.prepare(
        "INSERT INTO transactions (reference, user_id, type, provider, amount_tzs, discount_tzs, net_amount_tzs, status, receipt_number, webhook_verified_at) VALUES (?, ?, 'admin_credit', 'admin', ?, 0, ?, 'verified', ?, datetime('now'))",
      ).run(ref, id, Math.abs(Math.floor(creditDelta)), Math.floor(creditDelta), ref);
    }
    if (Number.isFinite(coinsDelta) && coinsDelta !== 0) {
      const curCoins = Number((target as unknown as { coins_balance?: number }).coins_balance || 0);
      const nextCoins = Math.max(0, curCoins + Math.floor(coinsDelta));
      db.prepare('UPDATE users SET coins_balance = ? WHERE id = ?').run(nextCoins, id);
    }
    if (Number.isFinite(serviceCreditsDelta) && serviceCreditsDelta !== 0) {
      const nextCredits = Math.max(0, target.service_credits + Math.floor(serviceCreditsDelta));
      db.prepare('UPDATE users SET service_credits = ? WHERE id = ?').run(nextCredits, id);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update user.' });
    return;
  }

  const fullUpdated = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  syncRowInBackground('users', fullUpdated);
  const updated = db
    .prepare(
      'SELECT id, name, email, phone, role, tier, wallet_balance_tzs, COALESCE(coins_balance, 0) as coins_balance, service_credits, is_banned, created_at FROM users WHERE id = ?',
    )
    .get(id);
  res.json({ user: updated });
});

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .trim();
}

function parseIsoDurationSeconds(raw: string): number {
  if (!raw) return 0;
  if (/^\d+$/.test(raw.trim())) return Number(raw.trim());
  const m = raw.match(/^P(?:T)?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return 0;
  const h = Number(m[1] || 0);
  const mins = Number(m[2] || 0);
  const secs = Number(m[3] || 0);
  return h * 3600 + mins * 60 + secs;
}

function extractMetaTag(html: string, keys: string[]): string {
  for (const key of keys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const r1 = new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`,
      'i',
    );
    const m1 = html.match(r1);
    if (m1?.[1]) return decodeHtmlEntities(m1[1]);

    const r2 = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
      'i',
    );
    const m2 = html.match(r2);
    if (m2?.[1]) return decodeHtmlEntities(m2[1]);
  }
  return '';
}

app.post('/api/admin/fetch-url-metadata', requireAuth, requireAdmin, async (req, res) => {
  const rawUrl = sanitizeText(req.body?.url, 500);
  const safeUrl = await validatePublicUrlWithDns(rawUrl);
  if (!safeUrl) {
    res.status(400).json({ error: 'Enter a valid public HTTPS/HTTP link.' });
    return;
  }

  const host = safeUrl.hostname.toLowerCase();

  // 1. Google Drive file handler
  const driveMatch =
    rawUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/) ||
    rawUrl.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/) ||
    rawUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (host.includes('drive.google.com') && driveMatch?.[1]) {
    const fileId = driveMatch[1];
    let title = 'Google Drive Video';
    let durationSec = 0;
    try {
      const resp = await fetch(`https://drive.google.com/file/d/${fileId}/view`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; JamaliTechBot/1.0)' },
        signal: AbortSignal.timeout(6000),
      });
      if (resp.ok) {
        const html = await resp.text();
        const ogTitle = extractMetaTag(html, ['og:title', 'twitter:title']);
        const titleTag = html.match(/<title>([^<]+)<\/title>/i)?.[1] || '';
        const candidate = (ogTitle || decodeHtmlEntities(titleTag))
          .replace(/\s*-\s*Google Drive$/i, '')
          .replace(/\.(mp4|avi|mkv|mov|mp3|wav)$/i, '')
          .trim();
        if (candidate && candidate.toLowerCase() !== 'google drive') {
          title = candidate;
        }
        const durMeta = extractMetaTag(html, ['video:duration', 'og:video:duration']);
        if (durMeta) durationSec = parseIsoDurationSeconds(durMeta);
      }
    } catch {
      // Keep default fallback metadata if Drive blocks fetch
    }
    res.json({
      title,
      description: `Hosted media file on Google Drive (${title}).`,
      posterUrl: `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`,
      imageUrl: `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`,
      streamUrl: `https://drive.google.com/file/d/${fileId}/preview`,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${fileId}`,
      durationSec,
      creator: 'Google Drive',
      platform: 'movie',
    });
    return;
  }

  // 2. GitHub Repository handler
  if (host === 'github.com') {
    const segments = safeUrl.pathname.split('/').filter(Boolean);
    if (segments.length >= 2) {
      const owner = segments[0];
      const repo = segments[1].replace(/\.git$/, '');
      try {
        const ghResp = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'JamaliTech-Platform',
          },
          signal: AbortSignal.timeout(6000),
        });
        if (ghResp.ok) {
          const data = (await ghResp.json()) as {
            name?: string;
            description?: string;
            owner?: { login?: string; avatar_url?: string };
          };
          res.json({
            title: data.name || repo,
            description: data.description || `GitHub repository ${owner}/${repo}`,
            posterUrl: data.owner?.avatar_url || '',
            imageUrl: data.owner?.avatar_url || '',
            streamUrl: rawUrl,
            downloadUrl: '',
            durationSec: 0,
            creator: data.owner?.login || owner,
            platform: 'github',
          });
          return;
        }
      } catch {
        // fallback below
      }
    }
  }

  // 3. YouTube handler via oEmbed
  if (host.includes('youtube.com') || host === 'youtu.be') {
    try {
      const ytRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(rawUrl)}&format=json`,
        { signal: AbortSignal.timeout(6000) },
      );
      if (ytRes.ok) {
        const yt = (await ytRes.json()) as {
          title?: string;
          thumbnail_url?: string;
          author_name?: string;
        };
        res.json({
          title: yt.title || 'YouTube Video',
          description: yt.author_name ? `Video by ${yt.author_name}` : '',
          posterUrl: yt.thumbnail_url || '',
          imageUrl: yt.thumbnail_url || '',
          streamUrl: rawUrl,
          downloadUrl: '',
          durationSec: 0,
          creator: yt.author_name || 'YouTube',
          platform: 'youtube',
        });
        return;
      }
    } catch {
      // fallback below
    }
  }

  // 4. Generic URL / Channel / Group / Direct Video/Audio Link
  let title = '';
  let description = '';
  let imageUrl = '';
  let durationSec = 0;
  let creator = safeUrl.hostname.replace(/^www\./, '');
  let note = '';

  const detectedPlatform = host.includes('whatsapp.com')
    ? 'whatsapp'
    : host.includes('t.me') || host.includes('telegram.')
    ? 'telegram'
    : host.includes('youtube.') || host.includes('youtu.be')
    ? 'youtube'
    : host.includes('instagram.')
    ? 'instagram'
    : host.includes('x.com') || host.includes('twitter.')
    ? 'x'
    : 'web';

  try {
    const resp = await fetch(safeUrl.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; JamaliTechBot/1.0)',
        Accept: 'text/html,application/xhtml+xml,*/*',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(7000),
    });

    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (ct.startsWith('video/') || ct.startsWith('audio/') || ct.includes('mpegurl')) {
      const filePart = decodeURIComponent(path.basename(safeUrl.pathname) || safeUrl.hostname)
        .replace(/\.[^.]+$/, '')
        .replace(/[-_]+/g, ' ')
        .trim();
      title = filePart || 'Direct Media Stream';
      res.json({
        title,
        description: `Direct stream (${ct}) from ${safeUrl.hostname}`,
        posterUrl: '',
        imageUrl: '',
        streamUrl: rawUrl,
        downloadUrl: ct.includes('mpegurl') ? '' : rawUrl,
        durationSec: 0,
        creator,
        platform: detectedPlatform,
      });
      return;
    }

    if (resp.ok) {
      const html = (await resp.text()).slice(0, 350_000);
      title =
        extractMetaTag(html, ['og:title', 'twitter:title']) ||
        decodeHtmlEntities(html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '');
      description = extractMetaTag(html, ['og:description', 'description', 'twitter:description']);
      imageUrl = extractMetaTag(html, ['og:image', 'og:image:secure_url', 'twitter:image']);
      if (imageUrl && !imageUrl.startsWith('http')) {
        try {
          imageUrl = new URL(imageUrl, safeUrl.origin).toString();
        } catch {
          imageUrl = '';
        }
      }
      const rawDur =
        extractMetaTag(html, ['video:duration', 'og:video:duration', 'music:duration']) ||
        html.match(/"duration"\s*:\s*"([^"]+)"/i)?.[1] ||
        '';
      durationSec = parseIsoDurationSeconds(rawDur);
    } else {
      note = `Source returned HTTP ${resp.status}; fallback metadata applied.`;
    }
  } catch {
    note = 'Remote site blocked automated scraping; fallback metadata applied.';
  }

  if (!title) {
    title =
      detectedPlatform === 'whatsapp'
        ? 'WhatsApp Channel / Group'
        : detectedPlatform === 'telegram'
        ? `Telegram: ${safeUrl.pathname.replace(/\//g, '')}`
        : safeUrl.hostname.replace(/^www\./, '');
  }

  res.json({
    title,
    description: description || `${title} (${safeUrl.hostname})`,
    posterUrl: imageUrl,
    imageUrl,
    streamUrl: rawUrl,
    downloadUrl: '',
    durationSec,
    creator,
    platform: detectedPlatform,
    note,
  });
});

app.post('/api/admin/media/upload', requireAuth, requireAdmin, async (req, res) => {
  const fileName = sanitizeText(req.body?.fileName, 160);
  const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : '';
  const kind = req.body?.kind === 'poster' ? 'poster' : req.body?.kind === 'store' ? 'store' : 'media';

  if (!fileName || !fileBase64) {
    res.status(400).json({ error: 'Select a file to upload.' });
    return;
  }

  const allowedExt =
    kind === 'poster'
      ? /\.(jpg|jpeg|png|webp)$/i
      : kind === 'store'
      ? /\.(jpg|jpeg|png|webp|pdf|zip|json|txt|apk|mp4|webm|mp3|wav|ogg|m4a)$/i
      : /\.(mp4|webm|mov|mkv|avi|mp3|wav|ogg|m4a|jpg|jpeg|png|webp)$/i;
  if (!allowedExt.test(fileName)) {
    res.status(400).json({
      error:
        kind === 'poster'
          ? 'Allowed poster formats: .jpg, .jpeg, .png, .webp'
          : kind === 'store'
          ? 'Allowed store formats: .jpg, .png, .webp, .pdf, .zip, .json, .txt, .apk, .mp4, .mp3'
          : 'Allowed media formats: .mp4, .webm, .mov, .mp3, .wav, .ogg, .m4a',
    });
    return;
  }

  const cleanB64 = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
  const buffer = Buffer.from(cleanB64, 'base64');
  if (buffer.length === 0 || buffer.length > 42 * 1024 * 1024) {
    res.status(400).json({ error: 'Uploaded file must be between 1 byte and 42 MB.' });
    return;
  }

  const storedName = `${Date.now()}-${path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const diskPath = resolveSafePath(mediaUploadsDirectory, storedName);
  fs.writeFileSync(diskPath, buffer);

  const ext = path.extname(storedName).toLowerCase();
  const mime =
    ext === '.mp4'
      ? 'video/mp4'
      : ext === '.webm'
      ? 'video/webm'
      : ext === '.mp3'
      ? 'audio/mpeg'
      : ext === '.wav'
      ? 'audio/wav'
      : ext === '.jpg' || ext === '.jpeg'
      ? 'image/jpeg'
      : ext === '.png'
      ? 'image/png'
      : ext === '.webp'
      ? 'image/webp'
      : ext === '.pdf'
      ? 'application/pdf'
      : ext === '.zip'
      ? 'application/zip'
      : ext === '.json'
      ? 'application/json'
      : ext === '.txt'
      ? 'text/plain'
      : ext === '.apk'
      ? 'application/vnd.android.package-archive'
      : 'application/octet-stream';

  // Mirror upload to Supabase Storage if configured
  const supabasePublicUrl = await uploadBufferToSupabaseStorage(
    'jamali-media',
    storedName,
    buffer,
    mime,
  );

  const localUrl = `/api/media/uploaded/${storedName}`;
  res.status(201).json({
    url: supabasePublicUrl || localUrl,
    localUrl,
    supabasePublicUrl,
    fileName: storedName,
    sizeMb: (buffer.length / (1024 * 1024)).toFixed(2),
  });
});

app.post('/api/admin/media', requireAuth, requireAdmin, (req, res) => {
  const type = sanitizeText(req.body?.type, 20);
  const title = sanitizeText(req.body?.title, 120);
  const description = sanitizeText(req.body?.description, 1000);
  const category = sanitizeText(req.body?.category, 60) || 'Originals';
  const genre = sanitizeText(req.body?.genre, 60) || 'Featured';
  const artistOrDirector = sanitizeText(req.body?.artistOrDirector, 80) || 'Jamali Studio';
  const accessLevel = sanitizeText(req.body?.accessLevel, 20) || 'FREE';
  const posterUrl =
    sanitizeText(req.body?.posterUrl, 500) || '/src/assets/images/hero_jamali_showcase_1797514437687.jpg';
  const streamUrl = sanitizeText(req.body?.streamUrl, 500);
  const downloadUrl = sanitizeText(req.body?.downloadUrl, 500);
  const durationSec = Math.max(0, Math.floor(Number(req.body?.durationSec) || 0));
  const releaseYear = Math.max(1950, Math.min(2099, Math.floor(Number(req.body?.releaseYear) || 2026)));
  const isTrending = req.body?.isTrending ? 1 : 0;
  const downloadable = req.body?.downloadable === false ? 0 : 1;

  if (!['movie', 'music', 'comedy', 'video', 'adult18'].includes(type) || !title || !description) {
    res.status(400).json({ error: 'Type, title, and description are required.' });
    return;
  }
  if (!streamUrl) {
    res.status(400).json({ error: 'Upload a media file or paste a stream link.' });
    return;
  }
  if (streamUrl && !streamUrl.startsWith('/api/') && !isValidSafeHttpUrl(streamUrl)) {
    res.status(400).json({ error: 'Invalid external stream URL.' });
    return;
  }
  if (downloadUrl && !downloadUrl.startsWith('/api/') && !isValidSafeHttpUrl(downloadUrl)) {
    res.status(400).json({ error: 'Invalid download URL.' });
    return;
  }

  const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${crypto.randomBytes(2).toString('hex')}`;

  const info = db
    .prepare(
      `INSERT INTO media_items (type, title, slug, description, category, genre, artist_or_director, duration_sec, release_year, poster_url, stream_url, download_url, access_level, is_trending, downloadable)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      type,
      title,
      slug,
      description,
      category,
      genre,
      artistOrDirector,
      durationSec,
      releaseYear,
      posterUrl,
      streamUrl,
      downloadUrl || (streamUrl.startsWith('/api/media/uploaded/') ? streamUrl : ''),
      ['FREE', 'PREMIUM', 'VIP'].includes(accessLevel) ? accessLevel : 'FREE',
      isTrending,
      downloadable,
    );

  const item = db.prepare('SELECT * FROM media_items WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ item });
});

app.delete('/api/admin/media/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM media_items WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/admin/products', requireAuth, requireAdmin, (req, res) => {
  const title = sanitizeText(req.body?.title, 120);
  const category = sanitizeText(req.body?.category, 30);
  const description = sanitizeText(req.body?.description, 1000);
  const rawExternalUrl = sanitizeText(req.body?.externalUrl, 600);
  const rawPreviewUrl = sanitizeText(req.body?.previewUrl, 600);
  const fileName =
    sanitizeText(req.body?.fileName, 120) ||
    `${(title || 'jamali-resource').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}${category === 'wallpaper' ? '.jpg' : '.json'}`;
  const fileSizeLabel = sanitizeText(req.body?.fileSizeLabel, 40) || (rawExternalUrl ? 'Web Link' : '4K HD');
  const priceTzs = Math.max(0, Math.floor(Number(req.body?.priceTzs) || 0));
  const requiredTier = sanitizeText(req.body?.requiredTier, 20) || 'FREE';
  const licenseType = sanitizeText(req.body?.licenseType, 80) || (rawExternalUrl ? 'Official Resource Link' : 'Authorized Release');

  if (!title || !['wallpaper', 'app', 'template', 'tutorial', 'resource'].includes(category) || !description) {
    res.status(400).json({ error: 'Valid product title, category, and description are required.' });
    return;
  }

  let externalUrl = '';
  if (rawExternalUrl) {
    if (rawExternalUrl.startsWith('/api/media/uploaded/') || rawExternalUrl.startsWith('/assets/')) {
      externalUrl = rawExternalUrl;
    } else if (isValidSafeHttpUrl(rawExternalUrl)) {
      externalUrl = rawExternalUrl;
    } else {
      res.status(400).json({ error: 'Link lazima ianze na https:// au http://.' });
      return;
    }
  }

  let previewUrl = '/assets/wallpapers/obsidian-silk-waves.jpg';
  if (rawPreviewUrl) {
    if (
      rawPreviewUrl.startsWith('/api/media/uploaded/') ||
      rawPreviewUrl.startsWith('/assets/') ||
      rawPreviewUrl.startsWith('/src/assets/') ||
      isValidSafeHttpUrl(rawPreviewUrl)
    ) {
      previewUrl = rawPreviewUrl;
    } else {
      res.status(400).json({ error: 'Preview/wallpaper URL lazima iwe sahihi (https:// au uploaded file).' });
      return;
    }
  }

  const info = db
    .prepare(
      'INSERT INTO digital_products (title, category, description, preview_url, external_url, file_name, file_size_label, price_tzs, required_tier, license_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(title, category, description, previewUrl, externalUrl, fileName, fileSizeLabel, priceTzs, requiredTier, licenseType);
  res.status(201).json({ product: db.prepare('SELECT * FROM digital_products WHERE id = ?').get(Number(info.lastInsertRowid)) });
});

app.delete('/api/admin/products/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM digital_products WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.put('/api/admin/plans/:id', requireAuth, requireSuperOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const priceTzs = Math.max(0, Math.floor(Number(req.body?.priceTzs) || 0));
  const maxBots = Math.max(0, Math.floor(Number(req.body?.maxBots) || 0));
  const ramMb = Math.max(0, Math.floor(Number(req.body?.ramMb) || 512));
  const name = sanitizeText(req.body?.name, 80);
  if (!name) {
    res.status(400).json({ error: 'Plan name is required.' });
    return;
  }
  db.prepare(
    "UPDATE subscription_plans SET name = ?, price_tzs = ?, max_bots = ?, ram_mb = ?, updated_at = datetime('now') WHERE id = ?",
  ).run(name, priceTzs, maxBots, ramMb, id);
  res.json({ plan: db.prepare('SELECT * FROM subscription_plans WHERE id = ?').get(id) });
});

app.post('/api/admin/coupons', requireAuth, requireSuperOrAdmin, (req, res) => {
  const code = sanitizeText(req.body?.code, 30).toUpperCase();
  const discountPercent = Math.min(90, Math.max(1, Math.floor(Number(req.body?.discountPercent) || 10)));
  const maxUses = Math.max(1, Math.floor(Number(req.body?.maxUses) || 100));
  const expiresAt = sanitizeText(req.body?.expiresAt, 40) || '2027-12-31T23:59:59Z';
  if (!code) {
    res.status(400).json({ error: 'Coupon code is required.' });
    return;
  }
  try {
    const info = db
      .prepare('INSERT INTO coupons (code, discount_percent, max_uses, expires_at) VALUES (?, ?, ?, ?)')
      .run(code, discountPercent, maxUses, expiresAt);
    res.status(201).json({ coupon: db.prepare('SELECT * FROM coupons WHERE id = ?').get(Number(info.lastInsertRowid)) });
  } catch {
    res.status(409).json({ error: 'Coupon code already exists.' });
  }
});

app.delete('/api/admin/coupons/:id', requireAuth, requireSuperOrAdmin, (req, res) => {
  db.prepare('DELETE FROM coupons WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/admin/announcements', requireAuth, requireAdmin, (req, res) => {
  const title = sanitizeText(req.body?.title, 120);
  const body = sanitizeText(req.body?.body, 1000);
  const category = sanitizeText(req.body?.category, 40) || 'Announcement';
  const isPinned = req.body?.isPinned ? 1 : 0;
  if (!title || !body) {
    res.status(400).json({ error: 'Title and message are required.' });
    return;
  }
  const info = db
    .prepare('INSERT INTO announcements (title, body, category, is_pinned) VALUES (?, ?, ?, ?)')
    .run(title, body, category, isPinned);
  // Notify all registered users
  const userIds = db.prepare('SELECT id FROM users WHERE is_banned = 0').all() as Array<{ id: number }>;
  const insertNotif = db.prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)');
  for (const u of userIds) {
    insertNotif.run(u.id, title, body);
  }
  res.status(201).json({ announcement: db.prepare('SELECT * FROM announcements WHERE id = ?').get(Number(info.lastInsertRowid)) });
});

app.delete('/api/admin/announcements/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM announcements WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/admin/bot-templates', requireAuth, requireSuperOrAdmin, (req, res) => {
  const name = sanitizeText(req.body?.name, 80);
  const githubRepo = sanitizeText(req.body?.githubRepo, 240);
  const pairSessionUrl = sanitizeText(req.body?.pairSessionUrl, 300);
  const description = sanitizeText(req.body?.description, 400);
  const avatarUrl = sanitizeText(req.body?.avatarUrl, 400);
  const defaultNodeVersion = sanitizeText(req.body?.defaultNodeVersion, 16) || '22.x';

  if (!name || !isValidGithubRepoUrl(githubRepo)) {
    res.status(400).json({ error: 'Valid template name and HTTPS GitHub URL are required.' });
    return;
  }
  if (pairSessionUrl && !isValidSafeHttpUrl(pairSessionUrl)) {
    res.status(400).json({ error: 'Pair Session Link must be a valid HTTPS URL.' });
    return;
  }

  const defaultEnvs = JSON.stringify([
    { key: 'SESSION_ID', value: '', required: true, description: 'Paste your WhatsApp session ID.' },
    { key: 'OWNER_NUMBER', value: '', required: true, description: 'Owner WhatsApp phone number.' },
    { key: 'PREFIX', value: '.', required: false, description: 'Bot command prefix.' },
  ]);

  try {
    const info = db
      .prepare(
        `INSERT INTO bot_templates (name, description, github_repo, pair_session_url, avatar_url, default_node_version, recommended_env_json, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(name, description, githubRepo, pairSessionUrl, avatarUrl, defaultNodeVersion, defaultEnvs);
    res.status(201).json({
      template: db.prepare('SELECT * FROM bot_templates WHERE id = ?').get(Number(info.lastInsertRowid)),
    });
  } catch {
    res.status(409).json({ error: 'This GitHub template is already added.' });
  }
});

app.patch('/api/admin/bot-templates/:id', requireAuth, requireSuperOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const pairSessionUrl = sanitizeText(req.body?.pairSessionUrl, 300);
  if (pairSessionUrl && !isValidSafeHttpUrl(pairSessionUrl)) {
    res.status(400).json({ error: 'Pair Session Link must be a valid HTTPS URL.' });
    return;
  }
  db.prepare('UPDATE bot_templates SET pair_session_url = ? WHERE id = ?').run(pairSessionUrl, id);
  res.json({ template: db.prepare('SELECT * FROM bot_templates WHERE id = ?').get(id) });
});

app.delete('/api/admin/bot-templates/:id', requireAuth, requireSuperOrAdmin, (req, res) => {
  db.prepare('DELETE FROM bot_templates WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/admin/ads', requireAuth, requireAdmin, (req, res) => {
  const title = sanitizeText(req.body?.title, 120);
  const subtitle = sanitizeText(req.body?.subtitle, 300);
  const ctaLabel = sanitizeText(req.body?.ctaLabel, 40) || 'Explore';
  const targetView = sanitizeText(req.body?.targetView, 40) || 'channels';
  const externalUrl = sanitizeText(req.body?.externalUrl, 400);
  const imageUrl =
    sanitizeText(req.body?.imageUrl, 400) || '/src/assets/images/hero_jamali_showcase_1797514437687.jpg';

  if (!title || !subtitle) {
    res.status(400).json({ error: 'Advertisement title and subtitle required.' });
    return;
  }
  if (externalUrl && !isValidSafeHttpUrl(externalUrl)) {
    res.status(400).json({ error: 'Invalid external ad URL.' });
    return;
  }
  const info = db
    .prepare(
      "INSERT INTO advertisements (title, subtitle, cta_label, target_view, external_url, image_url, placement, is_active) VALUES (?, ?, ?, ?, ?, ?, 'home_banner', 1)",
    )
    .run(title, subtitle, ctaLabel, targetView, externalUrl, imageUrl);
  res.status(201).json({ ad: db.prepare('SELECT * FROM advertisements WHERE id = ?').get(Number(info.lastInsertRowid)) });
});

app.delete('/api/admin/ads/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM advertisements WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/admin/channels', requireAuth, requireAdmin, (req, res) => {
  const name = sanitizeText(req.body?.name, 80);
  const platform = sanitizeText(req.body?.platform, 20) || 'whatsapp';
  const url = sanitizeText(req.body?.url, 300);
  const imageUrl = sanitizeText(req.body?.imageUrl, 500);
  const description = sanitizeText(req.body?.description, 300);
  const memberCount = sanitizeText(req.body?.memberCount, 20) || 'Official';
  if (!name || !['whatsapp', 'telegram', 'youtube', 'instagram', 'x'].includes(platform) || !isValidSafeHttpUrl(url)) {
    res.status(400).json({ error: 'Valid channel name, platform, and HTTPS URL are required.' });
    return;
  }
  if (imageUrl && !imageUrl.startsWith('/src/') && !imageUrl.startsWith('/api/') && !isValidSafeHttpUrl(imageUrl)) {
    res.status(400).json({ error: 'Invalid channel image URL.' });
    return;
  }
  const info = db
    .prepare('INSERT INTO channels (name, platform, url, image_url, description, member_count) VALUES (?, ?, ?, ?, ?, ?)')
    .run(name, platform, url, imageUrl, description, memberCount);
  res.status(201).json({ channel: db.prepare('SELECT * FROM channels WHERE id = ?').get(Number(info.lastInsertRowid)) });
});

app.delete('/api/admin/channels/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM channels WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.put('/api/admin/settings', requireAuth, requireSuperOrAdmin, (req, res) => {
  const rawSupabaseUrl = sanitizeText(req.body?.supabaseUrl, 300);
  if (rawSupabaseUrl && !isValidSafeHttpUrl(rawSupabaseUrl)) {
    res.status(400).json({ error: 'Invalid Supabase Project URL.' });
    return;
  }

  const updates: Array<[string, string, number]> = [
    ['site_name', sanitizeText(req.body?.siteName, 80) || 'BongoPlayApp', 0],
    ['tagline', sanitizeText(req.body?.tagline, 160) || 'ONE PLATFORM. UNLIMITED DIGITAL EXPERIENCE.', 0],
    ['maintenance_mode', req.body?.maintenanceMode === true || req.body?.maintenanceMode === 'true' ? 'true' : 'false', 0],
    ['contact_email', sanitizeText(req.body?.contactEmail, 120) || 'support@bongoplayapp.com', 0],
    ['contact_phone', sanitizeText(req.body?.contactPhone, 40) || '+255 798 172 655', 0],
    ['support_whatsapp_url', sanitizeText(req.body?.supportWhatsappUrl, 200) || 'https://wa.me/255798172655', 0],
    ['official_channel_url', sanitizeText(req.body?.officialChannelUrl, 200) || 'https://whatsapp.com/channel/0029Vb8cgKp1iUxiGTv9fU0v', 0],
    ['heroku_default_region', req.body?.herokuDefaultRegion === 'eu' ? 'eu' : 'us', 0],
    ['heroku_team', sanitizeText(req.body?.herokuTeam, 80) || 'new-team2028', 0],
    ['supabase_url', rawSupabaseUrl || 'https://egrlorbefptkndwazduz.supabase.co', 0],
  ];

  const upsert = db.prepare(
    "INSERT INTO platform_settings (key, value, is_secret, updated_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
  );
  for (const [k, v, isSec] of updates) {
    upsert.run(k, v, isSec);
  }

  const newHerokuKey =
    typeof req.body?.herokuApiKey === 'string' ? normalizeHerokuApiKey(req.body.herokuApiKey) : '';
  if (newHerokuKey) {
    upsert.run('heroku_api_key_encrypted', encryptSecret(newHerokuKey), 1);
  } else if (req.body?.clearHerokuKey === true) {
    upsert.run('heroku_api_key_encrypted', '', 1);
  }

  const newSupabaseKey = typeof req.body?.supabaseServiceRoleKey === 'string' ? req.body.supabaseServiceRoleKey.trim() : '';
  if (newSupabaseKey) {
    upsert.run('supabase_service_role_encrypted', encryptSecret(newSupabaseKey), 1);
  } else if (req.body?.clearSupabaseKey === true) {
    upsert.run('supabase_service_role_encrypted', '', 1);
  }

  res.json({
    settings: getPublicSettings(),
    herokuStatus: getHerokuKeyStatus(),
    supabaseStatus: getSupabaseStatus(),
  });
});

app.post('/api/admin/heroku/test', requireAuth, requireSuperOrAdmin, async (req, res) => {
  const overrideKey =
    typeof req.body?.herokuApiKey === 'string'
      ? normalizeHerokuApiKey(req.body.herokuApiKey) || undefined
      : undefined;
  const overrideTeam = typeof req.body?.herokuTeam === 'string' ? req.body.herokuTeam.trim() : undefined;
  const result = await verifyHerokuAccount(overrideKey, overrideTeam);
  res.json(result);
});

app.post('/api/admin/supabase/test', requireAuth, requireSuperOrAdmin, async (req, res) => {
  const overrideUrl = typeof req.body?.supabaseUrl === 'string' ? req.body.supabaseUrl.trim() : undefined;
  const overrideKey =
    typeof req.body?.supabaseServiceRoleKey === 'string' ? req.body.supabaseServiceRoleKey.trim() : undefined;
  const result = await testSupabaseConnection(overrideUrl, overrideKey);
  res.json(result);
});

app.post('/api/admin/supabase/sync', requireAuth, requireSuperOrAdmin, async (_req, res) => {
  const result = await syncAllTablesToSupabase();
  res.json(result);
});

app.get('/api/admin/harakapay/balance', requireAuth, requireAdmin, async (_req, res) => {
  const result = await harakaGetBalance();
  if (!result.ok) {
    res.status(502).json({ ok: false, error: result.error || 'Imeshindikana kupata salio la HarakaPay.' });
    return;
  }
  res.json({
    ok: true,
    walletBalance: result.walletBalance ?? 0,
    floatBalance: result.floatBalance ?? 0,
  });
});

app.get('/api/admin/backup', requireAuth, requireSuperOrAdmin, (_req, res) => {
  const snapshot = {
    exportedAt: new Date().toISOString(),
    platform: 'BongoPlayApp',
    users: db.prepare('SELECT id, name, email, role, tier, wallet_balance_tzs, coins_balance, created_at FROM users').all(),
    plans: db.prepare('SELECT * FROM subscription_plans').all(),
    media: db.prepare('SELECT * FROM media_items').all(),
    products: db.prepare('SELECT * FROM digital_products').all(),
    transactions: db.prepare('SELECT * FROM transactions').all(),
    bots: db
      .prepare(
        'SELECT id, user_id, package_slug, bot_name, source_type, github_repo, heroku_app_name, status, created_at FROM bot_deployments',
      )
      .all(),
  };
  res.setHeader('Content-Disposition', `attachment; filename="bongoplayapp-backup-${Date.now()}.json"`);
  res.setHeader('Content-Type', 'application/json');
  res.send(JSON.stringify(snapshot, null, 2));
});

// ==========================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC
// ==========================================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vitePromise = createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : true,
      },
      appType: 'spa',
    });
    vitePromise.catch((err) => {
      console.error('Vite middleware initialization failed:', err);
    });
    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BongoPlayApp server running on http://0.0.0.0:${PORT}`);
    // Supabase continuous sync: once at startup, then every 60s, non-blocking.
    if (getSupabaseCredentials().serviceRoleKey) {
      const runSupabaseSync = () =>
        syncAllTablesToSupabase()
          .then((r) => {
            if (r.ok) console.log('[SUPABASE] sync ok:', JSON.stringify(r.syncedCounts));
            else console.warn('[SUPABASE] sync errors:', r.errors.join(' | '));
          })
          .catch((err) => console.warn('[SUPABASE] sync failed:', err instanceof Error ? err.message : err));
      runSupabaseSync();
      setInterval(runSupabaseSync, 60_000).unref();
    }
    // Automatically restore persisted users, sessions & platform data from Supabase if configured
    void restoreFromSupabaseOnStartup()
      .then((result) => {
        if (result.restored) {
          console.log('Supabase startup restore completed:', result.counts);
          if (result.errors.length > 0) {
            console.warn('Supabase restore warnings:', result.errors);
          }
        }
      })
      .catch((err) => {
        console.warn('Supabase startup restore skipped:', err instanceof Error ? err.message : err);
      });
  });
}

startServer().catch((err) => {
  console.error('Failed to start BongoPlayApp server:', err);
  process.exit(1);
});
