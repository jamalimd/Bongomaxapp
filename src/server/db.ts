import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const MEDIA_UPLOADS_DIR = path.resolve(DATA_DIR, 'media_uploads');
const DB_PATH = path.resolve(DATA_DIR, 'jamali.db');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
if (!fs.existsSync(MEDIA_UPLOADS_DIR)) {
  fs.mkdirSync(MEDIA_UPLOADS_DIR, { recursive: true });
}

export const uploadsDirectory = UPLOADS_DIR;
export const mediaUploadsDirectory = MEDIA_UPLOADS_DIR;
export const dbPath = DB_PATH;
function openHealthyDatabase(filePath: string): DatabaseSync {
  const tryOpen = () => {
    const instance = new DatabaseSync(filePath);
    instance.exec('PRAGMA busy_timeout = 5000;');
    instance.exec('PRAGMA foreign_keys = ON;');
    instance.exec('PRAGMA journal_mode = WAL;');
    return instance;
  };

  try {
    return tryOpen();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/malformed|corrupt/i.test(msg)) {
      throw err;
    }
    console.warn('Recovering from corrupted/mismatched SQLite WAL files:', msg);
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(filePath + suffix)) {
          fs.unlinkSync(filePath + suffix);
        }
      } catch {
        // ignore cleanup error
      }
    }
    return tryOpen();
  }
}

export const db = openHealthyDatabase(DB_PATH);

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT UNIQUE,
      email TEXT NOT NULL UNIQUE,
      phone TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'moderator', 'admin', 'super_admin')),
      tier TEXT NOT NULL DEFAULT 'FREE' CHECK (tier IN ('FREE', 'PREMIUM', 'VIP')),
      wallet_balance_tzs INTEGER NOT NULL DEFAULT 0,
      coins_balance INTEGER NOT NULL DEFAULT 0,
      service_credits INTEGER NOT NULL DEFAULT 0,
      is_banned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subscription_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      audience TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('membership', 'bot')),
      price_tzs INTEGER NOT NULL,
      billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      max_bots INTEGER NOT NULL DEFAULT 0,
      ram_mb INTEGER NOT NULL DEFAULT 512,
      features_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_id INTEGER NOT NULL REFERENCES subscription_plans(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled')),
      starts_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS media_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK (type IN ('movie', 'music', 'comedy', 'video', 'adult18')),
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      genre TEXT NOT NULL,
      artist_or_director TEXT NOT NULL,
      duration_sec INTEGER NOT NULL DEFAULT 180,
      release_year INTEGER NOT NULL DEFAULT 2026,
      poster_url TEXT NOT NULL,
      stream_url TEXT NOT NULL,
      trailer_url TEXT DEFAULT '',
      download_url TEXT DEFAULT '',
      access_level TEXT NOT NULL DEFAULT 'FREE' CHECK (access_level IN ('FREE', 'PREMIUM', 'VIP')),
      is_trending INTEGER NOT NULL DEFAULT 0,
      downloadable INTEGER NOT NULL DEFAULT 1,
      license_note TEXT NOT NULL DEFAULT 'Authorized Jamali Tech Original / CC License',
      views_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS digital_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('wallpaper', 'app', 'template', 'tutorial', 'resource')),
      description TEXT NOT NULL,
      preview_url TEXT NOT NULL,
      external_url TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL,
      file_size_label TEXT NOT NULL,
      price_tzs INTEGER NOT NULL DEFAULT 0,
      required_tier TEXT NOT NULL DEFAULT 'FREE' CHECK (required_tier IN ('FREE', 'PREMIUM', 'VIP')),
      license_type TEXT NOT NULL DEFAULT 'Commercial & Personal Authorized License',
      downloads_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      instructions TEXT NOT NULL,
      paybill_or_till TEXT NOT NULL,
      min_amount_tzs INTEGER NOT NULL DEFAULT 500,
      max_amount_tzs INTEGER NOT NULL DEFAULT 5000000,
      is_enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      discount_percent INTEGER NOT NULL CHECK (discount_percent BETWEEN 1 AND 90),
      max_uses INTEGER NOT NULL DEFAULT 100,
      used_count INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('deposit', 'purchase', 'subscription', 'bot_deploy', 'admin_credit', 'coin_topup')),
      provider TEXT NOT NULL,
      phone_number TEXT DEFAULT '',
      amount_tzs INTEGER NOT NULL,
      discount_tzs INTEGER NOT NULL DEFAULT 0,
      net_amount_tzs INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'failed', 'refunded')),
      receipt_number TEXT DEFAULT '',
      gateway_tx_id TEXT DEFAULT '',
      manual_reference TEXT DEFAULT '',
      admin_note TEXT DEFAULT '',
      webhook_verified_at TEXT DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      provider TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      signature_valid INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_type TEXT NOT NULL CHECK (item_type IN ('product', 'plan', 'bot_package')),
      item_id INTEGER NOT NULL,
      item_title TEXT NOT NULL,
      amount_tzs INTEGER NOT NULL,
      coupon_code TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'completed',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bot_deployments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      package_slug TEXT NOT NULL,
      bot_name TEXT NOT NULL,
      source_type TEXT NOT NULL CHECK (source_type IN ('github', 'upload')),
      github_repo TEXT DEFAULT '',
      uploaded_bundle_name TEXT DEFAULT '',
      node_version TEXT NOT NULL DEFAULT '22.x',
      env_vars_encrypted_json TEXT NOT NULL DEFAULT '',
      heroku_app_name TEXT NOT NULL,
      heroku_app_id TEXT DEFAULT '',
      heroku_build_id TEXT DEFAULT '',
      connection_mode TEXT NOT NULL DEFAULT 'pair_code' CHECK (connection_mode IN ('pair_code', 'qr_code')),
      pair_code TEXT DEFAULT '',
      qr_payload TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'provisioning' CHECK (status IN ('provisioning', 'running', 'stopped', 'failed', 'deleted')),
      logs_text TEXT NOT NULL DEFAULT '',
      last_deployed_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bot_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      github_repo TEXT NOT NULL UNIQUE,
      pair_session_url TEXT NOT NULL DEFAULT '',
      avatar_url TEXT DEFAULT '',
      default_node_version TEXT NOT NULL DEFAULT '22.x',
      recommended_env_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      platform TEXT NOT NULL CHECK (platform IN ('whatsapp', 'telegram', 'youtube', 'instagram', 'x')),
      url TEXT NOT NULL,
      image_url TEXT DEFAULT '',
      description TEXT NOT NULL,
      member_count TEXT NOT NULL DEFAULT '1.2K',
      is_featured INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Update',
      is_pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS advertisements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      cta_label TEXT NOT NULL,
      target_view TEXT NOT NULL DEFAULT 'pricing',
      external_url TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      placement TEXT NOT NULL DEFAULT 'banner',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      is_secret INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  runColumnMigrations();
  seedInitialData();
}

function runColumnMigrations(): void {
  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === 'username')) {
    db.exec('ALTER TABLE users ADD COLUMN username TEXT;');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username);');
  }
  if (!userCols.some((c) => c.name === 'coins_balance')) {
    db.exec('ALTER TABLE users ADD COLUMN coins_balance INTEGER NOT NULL DEFAULT 0;');
  }

  const tplCols = db.prepare('PRAGMA table_info(bot_templates)').all() as Array<{ name: string }>;
  if (!tplCols.some((c) => c.name === 'pair_session_url')) {
    db.exec("ALTER TABLE bot_templates ADD COLUMN pair_session_url TEXT NOT NULL DEFAULT '';");
  }

  const productCols = db.prepare('PRAGMA table_info(digital_products)').all() as Array<{ name: string }>;
  if (!productCols.some((c) => c.name === 'external_url')) {
    db.exec("ALTER TABLE digital_products ADD COLUMN external_url TEXT NOT NULL DEFAULT '';");
  }

  // Ensure media_items allows 'adult18'
  const mediaTblSql = (
    db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'media_items'").get() as
      | { sql: string }
      | undefined
  )?.sql;
  if (mediaTblSql && !mediaTblSql.includes('adult18')) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN IMMEDIATE;
      CREATE TABLE media_items_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL CHECK (type IN ('movie', 'music', 'comedy', 'video', 'adult18')),
        title TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL,
        category TEXT NOT NULL,
        genre TEXT NOT NULL,
        artist_or_director TEXT NOT NULL,
        duration_sec INTEGER NOT NULL DEFAULT 180,
        release_year INTEGER NOT NULL DEFAULT 2026,
        poster_url TEXT NOT NULL,
        stream_url TEXT NOT NULL,
        trailer_url TEXT DEFAULT '',
        download_url TEXT DEFAULT '',
        access_level TEXT NOT NULL DEFAULT 'FREE' CHECK (access_level IN ('FREE', 'PREMIUM', 'VIP')),
        is_trending INTEGER NOT NULL DEFAULT 0,
        downloadable INTEGER NOT NULL DEFAULT 1,
        license_note TEXT NOT NULL DEFAULT 'Authorized BongoPlayApp Original / CC License',
        views_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO media_items_new SELECT * FROM media_items;
      DROP TABLE media_items;
      ALTER TABLE media_items_new RENAME TO media_items;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }

  // Ensure transactions allows 'coin_topup'
  const txTblSql = (
    db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'transactions'").get() as
      | { sql: string }
      | undefined
  )?.sql;
  if (txTblSql && !txTblSql.includes('coin_topup')) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN IMMEDIATE;
      CREATE TABLE transactions_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL CHECK (type IN ('deposit', 'purchase', 'subscription', 'bot_deploy', 'admin_credit', 'coin_topup')),
        provider TEXT NOT NULL,
        phone_number TEXT DEFAULT '',
        amount_tzs INTEGER NOT NULL,
        discount_tzs INTEGER NOT NULL DEFAULT 0,
        net_amount_tzs INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'failed', 'refunded')),
        receipt_number TEXT DEFAULT '',
        gateway_tx_id TEXT DEFAULT '',
        manual_reference TEXT DEFAULT '',
        admin_note TEXT DEFAULT '',
        webhook_verified_at TEXT DEFAULT '',
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO transactions_new (id, reference, user_id, type, provider, phone_number, amount_tzs, discount_tzs, net_amount_tzs, status, receipt_number, gateway_tx_id, manual_reference, admin_note, webhook_verified_at, metadata_json, created_at)
      SELECT id, reference, user_id, type, provider, phone_number, amount_tzs, discount_tzs, net_amount_tzs, status, receipt_number, gateway_tx_id, COALESCE(manual_reference, ''), COALESCE(admin_note, ''), webhook_verified_at, metadata_json, created_at FROM transactions;
      DROP TABLE transactions;
      ALTER TABLE transactions_new RENAME TO transactions;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }

  const txCols = db.prepare('PRAGMA table_info(transactions)').all() as Array<{ name: string }>;
  if (!txCols.some((c) => c.name === 'manual_reference')) {
    db.exec("ALTER TABLE transactions ADD COLUMN manual_reference TEXT DEFAULT '';");
  }
  if (!txCols.some((c) => c.name === 'admin_note')) {
    db.exec("ALTER TABLE transactions ADD COLUMN admin_note TEXT DEFAULT '';");
  }
  // Remove legacy manual/Selcom payment methods — HarakaPay is the sole gateway
  db.prepare("DELETE FROM payment_methods WHERE provider != 'harakapay'").run();

  const chCols = db.prepare('PRAGMA table_info(channels)').all() as Array<{ name: string }>;
  if (!chCols.some((c) => c.name === 'image_url')) {
    db.exec("ALTER TABLE channels ADD COLUMN image_url TEXT DEFAULT '';");
  }
  const adCols = db.prepare('PRAGMA table_info(advertisements)').all() as Array<{ name: string }>;
  if (!adCols.some((c) => c.name === 'external_url')) {
    db.exec("ALTER TABLE advertisements ADD COLUMN external_url TEXT DEFAULT '';");
  }

  // One-time removal of all legacy sample/demo catalog entries
  const cleanupDone = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'sample_cleanup_v2'")
    .get() as { value: string } | undefined;
  if (!cleanupDone) {
    db.exec(`
      DELETE FROM media_items WHERE slug IN (
        'beyond-ring-zanzibar',
        'midnight-samora-avenue',
        'obsidian-frequency-doc',
        'swahili-wave-master',
        'gold-violet-skyline',
        'dar-rain-echoes',
        'mlimani-comedy-night',
        'bot-replies-boss',
        'nodejs-bot-architecture'
      );
      DELETE FROM digital_products WHERE file_name IN (
        'jamali-obsidian-wallpapers.json',
        'jamali-wa-bot-starter.json',
        'jamali-stream-ui-kit.json',
        'tz-mobile-money-handbook.txt',
        'jamali-sync-cli.json'
      );
      DELETE FROM channels WHERE url IN (
        'https://t.me/jamalitech_bots',
        'https://youtube.com/@jamalitech'
      ) OR name IN (
        'Jamali Bot Builders Hub',
        'Jamali Cinema & Comedy Alerts',
        'Jamali Studio Visuals'
      );
      DELETE FROM announcements WHERE title IN (
        'Heroku Dyno Deployment v2 Now Live',
        'Use Code JAMALI20 for 20% Off Bot Packages'
      );
      DELETE FROM advertisements WHERE title IN (
        'Deploy Your WhatsApp Bot in 60 Seconds'
      );
    `);
    db.prepare(
      "INSERT OR REPLACE INTO platform_settings (key, value, is_secret) VALUES ('sample_cleanup_v2', 'true', 0)",
    ).run();
  }
}

function seedInitialData(): void {
  const planCount = (db.prepare('SELECT COUNT(*) as cnt FROM subscription_plans').get() as { cnt: number }).cnt;
  if (planCount === 0) {
    const insertPlan = db.prepare(`
      INSERT INTO subscription_plans (slug, name, audience, category, price_tzs, billing_cycle, max_bots, ram_mb, features_json, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    insertPlan.run(
      'FREE',
      'Free Explorer',
      'For casual viewers & newcomers',
      'membership',
      0,
      'monthly',
      0,
      0,
      JSON.stringify([
        'Stream authorized free movies & comedy clips',
        'Listen to Jamali Wave radio & free tracks',
        'Download free community wallpapers & guides',
        'Access WhatsApp & Telegram community channels',
      ]),
    );
    insertPlan.run(
      'PREMIUM',
      'Jamali Premium',
      'For daily streamers & digital creators',
      'membership',
      12000,
      'monthly',
      1,
      512,
      JSON.stringify([
        'Unlimited HD & HLS movie & comedy streaming',
        'Lossless audio downloads for licensed music',
        'Full access to templates, apps & tutorials',
        '1 Starter Heroku Bot slot & priority support',
      ]),
    );
    insertPlan.run(
      'VIP',
      'Jamali VIP',
      'For power users & studio partners',
      'membership',
      28000,
      'monthly',
      3,
      1024,
      JSON.stringify([
        'Early access to Jamali Originals & 4K streams',
        'All Premium store items included at zero fee',
        '3 isolated Heroku Bot slots + VIP WhatsApp channel',
        '20% automatic store discount & priority queue',
      ]),
    );
    insertPlan.run(
      'BOT_STARTER',
      'Bot Starter Dyno',
      'For single Node.js WhatsApp bots',
      'bot',
      8000,
      'monthly',
      1,
      512,
      JSON.stringify([
        '1 isolated Heroku Eco/Basic dyno container',
        'GitHub repo or ZIP source bundle deployment',
        'Pair code & QR session output streaming',
        'Encrypted environment variable vault',
      ]),
    );
    insertPlan.run(
      'BOT_PRO',
      'Bot Pro Cluster',
      'For multi-group automation bots',
      'bot',
      18000,
      'monthly',
      3,
      1024,
      JSON.stringify([
        'Up to 3 isolated Heroku Standard-1X dynos',
        'Real-time build & runtime log streaming',
        'Automated restart & crash recovery',
        'Custom Node.js 20/22 runtime selection',
      ]),
    );
    insertPlan.run(
      'BOT_ENTERPRISE',
      'Bot Enterprise Fleet',
      'For agencies & commercial bot operators',
      'bot',
      45000,
      'monthly',
      10,
      2048,
      JSON.stringify([
        '10 isolated Heroku Standard-2X dynos',
        'Dedicated webhook & session persistence',
        'Priority Heroku API build queue',
        'Direct engineering & onboarding support',
      ]),
    );
  }

  const userMoviesSeeded = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'user_movies_seeded_v1'")
    .get() as { value: string } | undefined;

  if (!userMoviesSeeded) {
    const insertMedia = db.prepare(`
      INSERT OR IGNORE INTO media_items (type, title, slug, description, category, genre, artist_or_director, duration_sec, release_year, poster_url, stream_url, trailer_url, download_url, access_level, is_trending, downloadable, license_note, views_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertMedia.run(
      'movie',
      'The Forbidden Kingdom',
      'the-forbidden-kingdom',
      'Martial arts fantasy action feature hosted on Google Drive for streaming and download.',
      'Action Cinema',
      'Action · Martial Arts',
      'Jamali Cinema',
      6240,
      2008,
      'https://drive.google.com/thumbnail?id=1yaZEbdvFYkl5XF7HXwkpZWYEsXpmt4JB&sz=w800',
      'https://drive.google.com/file/d/1yaZEbdvFYkl5XF7HXwkpZWYEsXpmt4JB/preview',
      '',
      'https://drive.google.com/uc?export=download&id=1yaZEbdvFYkl5XF7HXwkpZWYEsXpmt4JB',
      'FREE',
      1,
      1,
      'Google Drive Hosted Feature',
      0,
    );
    insertMedia.run(
      'movie',
      'Boiuna (Horror)',
      'boiuna-horror',
      'Folklore horror feature film hosted on Google Drive for members.',
      'Horror',
      'Horror · Thriller',
      'Jamali Cinema',
      5400,
      2024,
      'https://drive.google.com/thumbnail?id=1xf1P-CRCIk7wJ7dDVegbDoiCq6gtOIOs&sz=w800',
      'https://drive.google.com/file/d/1xf1P-CRCIk7wJ7dDVegbDoiCq6gtOIOs/preview',
      '',
      'https://drive.google.com/uc?export=download&id=1xf1P-CRCIk7wJ7dDVegbDoiCq6gtOIOs',
      'FREE',
      1,
      1,
      'Google Drive Hosted Feature',
      0,
    );
    insertMedia.run(
      'movie',
      'Kung fuu Soccer',
      'kung-fuu-soccer',
      'High-energy martial arts comedy action movie hosted on Google Drive.',
      'Comedy Action',
      'Comedy · Martial Arts',
      'Jamali Cinema',
      6120,
      2001,
      'https://drive.google.com/thumbnail?id=18CpmGubfqKe0SX5kFi5kw1RrHcpFDC-u&sz=w800',
      'https://drive.google.com/file/d/18CpmGubfqKe0SX5kFi5kw1RrHcpFDC-u/preview',
      '',
      'https://drive.google.com/uc?export=download&id=18CpmGubfqKe0SX5kFi5kw1RrHcpFDC-u',
      'FREE',
      1,
      1,
      'Google Drive Hosted Feature',
      0,
    );
    insertMedia.run(
      'video',
      'Red Bull TV Live',
      'red-bull-tv-live',
      'Live sports, motorsports, and adventure broadcasting stream from Red Bull TV.',
      'Live TV',
      'Sports · Live Stream',
      'Red Bull Media House',
      0,
      2026,
      'https://upload.wikimedia.org/wikipedia/en/thumb/5/5e/Red_Bull_TV_logo.svg/512px-Red_Bull_TV_logo.svg.png',
      'https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master_1660.m3u8',
      '',
      '',
      'FREE',
      1,
      0,
      'Official Public HLS Live Stream',
      0,
    );
    db.prepare(
      "INSERT OR REPLACE INTO platform_settings (key, value, is_secret) VALUES ('user_movies_seeded_v1', 'true', 0)",
    ).run();
  }

  // Seed all 9 Live TV streams + Google Drive movies under Movies / Live TV
  const liveTvSeeded = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'user_livetv_seeded_v2'")
    .get() as { value: string } | undefined;
  if (!liveTvSeeded) {
    db.prepare("UPDATE media_items SET type = 'movie' WHERE slug = 'red-bull-tv-live'").run();
    const insertLiveTv = db.prepare(`
      INSERT OR IGNORE INTO media_items (type, title, slug, description, category, genre, artist_or_director, duration_sec, release_year, poster_url, stream_url, trailer_url, download_url, access_level, is_trending, downloadable, license_note, views_count)
      VALUES ('movie', ?, ?, ?, 'Live TV', ?, 'Live Broadcast', 0, 2026, ?, ?, '', '', 'FREE', ?, 0, 'Live TV Stream', 0)
    `);
    const liveChannels: Array<[string, string, string, string, string, string, number]> = [
      [
        'Red Bull TV',
        'red-bull-tv-live',
        'Sports and adventure entertainment.',
        'Sports · Live TV',
        '/assets/aistudio/IMG-20261217-WA0066_e4e97d88.jpg',
        'https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master_1660.m3u8',
        1,
      ],
      [
        'Cartoon Network 1',
        'cartoon-network-1',
        'Animated television entertainment.',
        'Kids · Live TV',
        '',
        'https://cdn4.skygo.mn/live/disk1/Cartoon_Network/HLSv3-FTA/Cartoon_Network-avc1_2000000=13-mp4a_256000_eng=6.m3u8',
        1,
      ],
      [
        'Cartoon Network 2',
        'cartoon-network-2',
        'Alternative Cartoon Network stream.',
        'Kids · Live TV',
        '',
        'https://cdn4.skygo.mn/live/disk1/Cartoon_Network/HLSv3-FTA/Cartoon_Network-avc1_3000000=12-mp4a_256000_eng=6.m3u8',
        0,
      ],
      [
        'Polar TV',
        'polar-tv',
        'Live television.',
        'General · Live TV',
        '',
        'https://stream.polar.cz/vctv/vctvlive-1/chunklist_w379495516.m3u8',
        0,
      ],
      [
        'Rakuten Entertainment',
        'rakuten-entertainment',
        'Entertainment channel.',
        'Entertainment · Live TV',
        '',
        'https://amg00793-amg00793c40-rakuten-es-5444.playouts.now.amagi.tv/1080p/index.m3u8',
        1,
      ],
      [
        'BBC Top Gear',
        'bbc-top-gear',
        'Automotive entertainment.',
        'Entertainment · Live TV',
        '',
        'https://amg00793-amg00793c5-xumo-us-2664.playouts.now.amagi.tv/bbcstudios-bbctopgear8min-all/240p-en-cc/index.m3u8',
        1,
      ],
      [
        'Baby Shark TV',
        'baby-shark-tv',
        'Animated entertainment.',
        'Kids · Live TV',
        '',
        'https://c0c65b821b3542c3a4dca92702f59944.mediatailor.us-east-1.amazonaws.com/v1/manifest/04fd913bb278d8775298c26fdca9d9841f37601f/RakutenTV-eu_BabySharkTV/1a4a07f8-d53d-4f1c-8748-8dad74799eb3/0.m3u8',
        0,
      ],
      [
        'Dry Bar Comedy',
        'dry-bar-comedy',
        'Comedy entertainment.',
        'Comedy · Live TV',
        '',
        'https://drybar-drybarcomedy-1-au.samsung.wurl.tv/2000.m3u8',
        1,
      ],
      [
        'Encrypted DASH Test',
        'encrypted-dash-test',
        'Encrypted DASH requiring authorized DRM playback.',
        'Test · Live Stream',
        '',
        'https://otte.live.fly.ww.aiv-cdn.net/iad-nitro/live/clients/dash/enc/worucjnctz/out/v1/20ac5ecdc9b848dc92e7f1188bdf6ff6/cenc.mpd',
        0,
      ],
    ];
    for (const [title, slug, desc, genre, poster, url, trending] of liveChannels) {
      insertLiveTv.run(title, slug, desc, genre, poster, url, trending);
    }
    db.prepare(
      "INSERT OR REPLACE INTO platform_settings (key, value, is_secret) VALUES ('user_livetv_seeded_v2', 'true', 0)",
    ).run();
  }

  // Seed user's 3 WhatsApp Bot Templates (SILA-MD)
  const templateCount = (db.prepare('SELECT COUNT(*) as cnt FROM bot_templates').get() as { cnt: number }).cnt;
  if (templateCount === 0) {
    const insertTpl = db.prepare(`
      INSERT OR IGNORE INTO bot_templates (name, description, github_repo, avatar_url, default_node_version, recommended_env_json, is_active)
      VALUES (?, ?, ?, ?, '22.x', ?, 1)
    `);
    const defaultEnvs = JSON.stringify([
      { key: 'SESSION_ID', value: '' },
      { key: 'OWNER_NUMBER', value: '' },
      { key: 'PREFIX', value: '.' },
    ]);
    insertTpl.run(
      'SILA-MD v1',
      'Powerful WhatsApp Bot with Multi-Device Support created by Sila MD.',
      'https://github.com/Sila-Md/SILA-MD-v1',
      'https://avatars.githubusercontent.com/u/238521828?v=4',
      defaultEnvs,
    );
    insertTpl.run(
      'SILA-MD',
      'Powerful WhatsApp Bot with Multi-Device Support by Sila MD.',
      'https://github.com/Sila-Md/SILA-MD',
      'https://avatars.githubusercontent.com/u/238521828?v=4',
      defaultEnvs,
    );
    insertTpl.run(
      'SILA-M.D',
      'Powerful WhatsApp Bot with Multi-Device Support created by SILA MD.',
      'https://github.com/Sila-Md/SILA-M.D',
      'https://avatars.githubusercontent.com/u/238521828?v=4',
      defaultEnvs,
    );
  }

  db.prepare(
    `INSERT OR REPLACE INTO payment_methods (provider, display_name, instructions, paybill_or_till, min_amount_tzs, max_amount_tzs, is_enabled)
     VALUES ('harakapay', 'HarakaPay (Automatic Mobile Money)', 'Enter your Tanzanian mobile number (07XXXXXXXX / 06XXXXXXXX) to receive an instant USSD PIN prompt. Wallet, Coins, and orders activate automatically after confirmation.', 'Automatic USSD Push', 500, 5000000, 1)`,
  ).run();

  // Seed hidden /jamal admin account if not yet present
  const adminUsername = (process.env.ADMIN_USERNAME || 'jamalijuma').trim().toLowerCase();
  const adminInitialPass = (process.env.ADMIN_PASSWORD || 'jamalitech').trim();
  const existingJamal = db
    .prepare('SELECT id, username, coins_balance FROM users WHERE LOWER(username) = ? OR email = ?')
    .get(adminUsername, 'jamali@jamalitech.local') as
    | { id: number; username: string | null; coins_balance: number }
    | undefined;
  if (!existingJamal) {
    db.prepare(
      `INSERT INTO users (name, username, email, phone, password_hash, role, tier, wallet_balance_tzs, coins_balance, service_credits)
       VALUES (?, ?, ?, '', ?, 'super_admin', 'VIP', 100000, 100, 10)
       ON CONFLICT(email) DO UPDATE SET username = excluded.username, password_hash = excluded.password_hash, role = 'super_admin', tier = 'VIP', coins_balance = MAX(coins_balance, 100)`,
    ).run('BongoPlay Administrator', adminUsername, `${adminUsername}@jamalitech.local`, hashPassword(adminInitialPass));
  } else {
    db.prepare(
      `UPDATE users
       SET username = ?, password_hash = ?, role = 'super_admin', tier = 'VIP', is_banned = 0, coins_balance = MAX(COALESCE(coins_balance, 0), 100)
       WHERE id = ?`,
    ).run(adminUsername, hashPassword(adminInitialPass), existingJamal.id);
  }

  const couponCount = (db.prepare('SELECT COUNT(*) as cnt FROM coupons').get() as { cnt: number }).cnt;
  if (couponCount === 0) {
    db.prepare(`
      INSERT INTO coupons (code, discount_percent, max_uses, used_count, expires_at, is_active)
      VALUES (?, ?, ?, 0, ?, 1)
    `).run('JAMALI20', 20, 500, '2027-12-31T23:59:59Z');
  }

  const channelSeeded = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'official_channel_seeded_v1'")
    .get() as { value: string } | undefined;
  if (!channelSeeded) {
    const hasOfficial = db
      .prepare("SELECT id FROM channels WHERE url = 'https://whatsapp.com/channel/0029Vb8cgKp1iUxiGTv9fU0v'")
      .get();
    if (!hasOfficial) {
      db.prepare(
        `INSERT INTO channels (name, platform, url, image_url, description, member_count, is_featured)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      ).run(
        'Jamali Tech Official Channel',
        'whatsapp',
        'https://whatsapp.com/channel/0029Vb8cgKp1iUxiGTv9fU0v',
        '/src/assets/images/hero_jamali_showcase_1797514437687.jpg',
        'Official WhatsApp Channel for movies, bot scripts, tech updates, and announcements.',
        'Official',
      );
    }
    db.prepare(
      "INSERT OR REPLACE INTO platform_settings (key, value, is_secret) VALUES ('official_channel_seeded_v1', 'true', 0)",
    ).run();
  }

  const announcementSeeded = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'official_ann_seeded_v1'")
    .get() as { value: string } | undefined;
  if (!announcementSeeded) {
    const annCnt = (db.prepare('SELECT COUNT(*) as cnt FROM announcements').get() as { cnt: number }).cnt;
    if (annCnt === 0) {
      db.prepare(`
        INSERT INTO announcements (title, body, category, is_pinned)
        VALUES (?, ?, ?, 1)
      `).run(
        'Jiunge na Official Jamali Tech WhatsApp Channel',
        'Pata taarifa za movies mpya, bot templates za SILA-MD, na matangazo yote moja kwa moja kupitia WhatsApp Channel yetu rasmi.',
        'Matangazo',
      );
    }
    db.prepare(
      "INSERT OR REPLACE INTO platform_settings (key, value, is_secret) VALUES ('official_ann_seeded_v1', 'true', 0)",
    ).run();
  }

  const adSeeded = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'official_ad_seeded_v1'")
    .get() as { value: string } | undefined;
  if (!adSeeded) {
    const adCnt = (db.prepare('SELECT COUNT(*) as cnt FROM advertisements').get() as { cnt: number }).cnt;
    if (adCnt === 0) {
      db.prepare(`
        INSERT INTO advertisements (title, subtitle, cta_label, target_view, external_url, image_url, placement, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      `).run(
        'Official Jamali Tech WhatsApp Channel',
        'Follow our WhatsApp Channel for latest movie uploads, SILA-MD WhatsApp bot updates, and community news.',
        'Join WhatsApp Channel',
        'channels',
        'https://whatsapp.com/channel/0029Vb8cgKp1iUxiGTv9fU0v',
        '/src/assets/images/hero_jamali_showcase_1797514437687.jpg',
        'home_banner',
      );
    }
    db.prepare(
      "INSERT OR REPLACE INTO platform_settings (key, value, is_secret) VALUES ('official_ad_seeded_v1', 'true', 0)",
    ).run();
  }

  const upsertDefaultSetting = db.prepare(
    `INSERT OR IGNORE INTO platform_settings (key, value, is_secret) VALUES (?, ?, ?)`,
  );
  upsertDefaultSetting.run('site_name', 'BongoPlayApp', 0);
  upsertDefaultSetting.run('tagline', 'ONE PLATFORM. UNLIMITED DIGITAL EXPERIENCE.', 0);
  upsertDefaultSetting.run('maintenance_mode', 'false', 0);
  upsertDefaultSetting.run('contact_email', 'support@bongoplayapp.com', 0);
  upsertDefaultSetting.run('contact_phone', '+255 798 172 655', 0);
  upsertDefaultSetting.run('support_whatsapp_url', 'https://wa.me/255798172655', 0);
  upsertDefaultSetting.run('official_channel_url', 'https://whatsapp.com/channel/0029Vb8cgKp1iUxiGTv9fU0v', 0);
  upsertDefaultSetting.run('heroku_default_region', 'us', 0);
  upsertDefaultSetting.run('heroku_default_stack', 'heroku-24', 0);
  upsertDefaultSetting.run('heroku_team', 'new-team2028', 0);
  upsertDefaultSetting.run('heroku_api_key_encrypted', '', 1);
  upsertDefaultSetting.run('supabase_url', 'https://egrlorbefptkndwazduz.supabase.co', 0);
  upsertDefaultSetting.run('supabase_service_role_encrypted', '', 1);

  db.prepare(
    "UPDATE platform_settings SET value = 'new-team2028' WHERE key = 'heroku_team' AND TRIM(value) = ''",
  ).run();
  db.prepare(
    "UPDATE platform_settings SET value = 'heroku-24' WHERE key = 'heroku_default_stack' AND (TRIM(value) = '' OR value = 'heroku-22')",
  ).run();

  const brandMigrated = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'brand_bongoplay_v1'")
    .get() as { value: string } | undefined;
  if (!brandMigrated) {
    db.prepare("UPDATE platform_settings SET value = 'BongoPlayApp' WHERE key = 'site_name'").run();
    db.prepare(
      "INSERT OR REPLACE INTO platform_settings (key, value, is_secret) VALUES ('brand_bongoplay_v1', 'true', 0)",
    ).run();
  }

  db.prepare(
    "UPDATE platform_settings SET value = '+255 798 172 655' WHERE key = 'contact_phone' AND value = '+255 700 000 000'",
  ).run();

  // Seed verified real media, store, wallpapers, and channels (5+ per service)
  const realCatalogSeeded = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'real_catalog_v1'")
    .get() as { value: string } | undefined;

  if (!realCatalogSeeded) {
    const insertMedia = db.prepare(`
      INSERT OR IGNORE INTO media_items (type, title, slug, description, category, genre, artist_or_director, duration_sec, release_year, poster_url, stream_url, trailer_url, download_url, access_level, is_trending, downloadable, license_note, views_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 'FREE', ?, ?, ?, ?)
    `);

    // 1. Archive.org Direct MP4 Movies (supplement Google Drive + Live TV)
    insertMedia.run(
      'movie',
      'Charlie Chaplin Film Festival',
      'charlie-chaplin-film-festival',
      'Classic comedy silent-cinema compilation in crisp MP4 direct playback.',
      'Classic Comedy',
      'Classic · Comedy',
      'Charlie Chaplin',
      3120,
      1920,
      'https://upload.wikimedia.org/wikipedia/commons/3/34/Charlie_Chaplin_portrait.jpg',
      'https://archive.org/download/charlie_chaplin_film_fest/charlie_chaplin_film_fest.mp4',
      'https://archive.org/download/charlie_chaplin_film_fest/charlie_chaplin_film_fest.mp4',
      1,
      1,
      'Public Domain Cinema MP4',
      142,
    );
    insertMedia.run(
      'movie',
      'His Girl Friday (Full Film)',
      'his-girl-friday-classic',
      'Fast-talking classic newspaper comedy film streaming in direct HD MP4.',
      'Classic Cinema',
      'Drama · Comedy',
      'Howard Hawks',
      5520,
      1940,
      'https://upload.wikimedia.org/wikipedia/commons/b/bc/Dar_es_Salaam_City_Skyline.jpg',
      'https://archive.org/download/his_girl_friday/his_girl_friday.mp4',
      'https://archive.org/download/his_girl_friday/his_girl_friday.mp4',
      1,
      1,
      'Public Domain Feature Film',
      118,
    );

    // 2. Music (6 verified YouTube Official Music Videos)
    const musicVideos: Array<[string, string, string, string, string, number, number]> = [
      [
        'Diamond Platnumz, Harmonize, Rayvanny - Zilipendwa',
        'yt-music-zilipendwa',
        'Classic WCB Wasafi Bongo Flava hit official music video.',
        'Bongo Flava',
        'dpFpApiQ5dk',
        318,
        1240,
      ],
      [
        'Diamond Platnumz ft Jux - JOY (Ikweji)',
        'yt-music-joy-ikweji',
        'Official Afrobeat & Bongo Flava collaboration music video.',
        'Bongo Flava',
        'XTLh3XZeVs4',
        224,
        980,
      ],
      [
        'Diamond Platnumz - Nitafanyaje (Official Video)',
        'yt-music-nitafanyaje',
        'Trending East African Bongo Flava official music video.',
        'Bongo Flava',
        'sc0UDKEvqfg',
        215,
        890,
      ],
      [
        'Diamond Platnumz - Natulizana (Official Video)',
        'yt-music-natulizana',
        'Melodic Bongo Flava official music release.',
        'Afro-Pop',
        'BoMELShy1_o',
        208,
        740,
      ],
      [
        'Harmonize x Burna Boy x Diamond - Kainama',
        'yt-music-kainama',
        'East & West Africa Afrobeat official music video.',
        'Afrobeats',
        'teejx562wxg',
        235,
        1510,
      ],
      [
        'Alikiba & Harmonize - Utanionea (Official Video)',
        'yt-music-utanionea',
        'Top Tanzania vocal duet official music video.',
        'Bongo Flava',
        'dytel8byILM',
        242,
        860,
      ],
    ];
    for (const [title, slug, desc, genre, ytId, dur, views] of musicVideos) {
      insertMedia.run(
        'music',
        title,
        slug,
        desc,
        'YouTube Music',
        genre,
        title.split(' - ')[0] || 'Official Artist',
        dur,
        2025,
        `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        `https://www.youtube.com/watch?v=${ytId}`,
        `https://www.youtube.com/watch?v=${ytId}`,
        1,
        0,
        'YouTube Official Release',
        views,
      );
    }

    // 3. Comedy Shorts & Reels (6 verified YouTube Shorts/Comedy Clips)
    const comedyReels: Array<[string, string, string, string, string, number, number]> = [
      [
        'Bongo School Comedy Skit',
        'yt-comedy-bongo-school',
        'Trending Swahili classroom comedy reel.',
        'Mama Mawigi',
        'fYJrHofL0f4',
        55,
        1640,
      ],
      [
        'African Neighbour Comedy Skit',
        'yt-comedy-african-skit',
        'Hilarious daily life short comedy reel.',
        'Eze Munachiso',
        '_PDNiNzMHN4',
        58,
        1320,
      ],
      [
        "They Couldn't Stop Laughing Prank",
        'yt-comedy-laugh-prank',
        'Candid street prank comedy short reel.',
        'HumorBagel',
        'GAbvfGZXuyk',
        48,
        1180,
      ],
      [
        'Hilarious Street Surprise Gag',
        'yt-comedy-street-gag',
        'Fast funny reaction prank clip.',
        'Just For Laughs',
        'PS7xbs7KNq4',
        52,
        940,
      ],
      [
        'The Escaping Prisoner Comedy',
        'yt-comedy-escaping-prisoner',
        'Mark Angel, Sabinus & BrainJotter comedy feature.',
        'Mark Angel Comedy',
        'iGJHRjHWv3M',
        340,
        2150,
      ],
      [
        'Mark Angel Top Skits Compilation',
        'yt-comedy-mark-angel-best',
        'Classic African comedy skits collection.',
        'Mark Angel Comedy',
        '3-G5yncxvzo',
        420,
        1890,
      ],
    ];
    for (const [title, slug, desc, creator, ytId, dur, views] of comedyReels) {
      insertMedia.run(
        'comedy',
        title,
        slug,
        desc,
        'Comedy Reels',
        'Skits · Pranks',
        creator,
        dur,
        2026,
        `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        `https://www.youtube.com/shorts/${ytId}`,
        `https://www.youtube.com/watch?v=${ytId}`,
        1,
        0,
        'Verified Comedy Reel',
        views,
      );
    }

    // 4. Trending Videos (5 verified YouTube Entertainment/Tech Videos)
    const trendingVideos: Array<[string, string, string, string, string, number, number]> = [
      [
        'Dlala Thukzin & Sun-El Musician | Red Bull Symphonic',
        'yt-video-redbull-symphonic',
        'Live orchestral Afro-house & amapiano concert performance.',
        'Red Bull Music',
        'X3T7O6zMSQk',
        1840,
        1120,
      ],
      [
        'CES 2026 Highlights | Future of Technology',
        'yt-video-ces-2026',
        'Latest smartphones, AI wearables, and future tech showcase.',
        'TechUtopia',
        'lKFoSV9QzGE',
        780,
        840,
      ],
      [
        'Top 17 New Technology Trends 2026',
        'yt-video-tech-trends-2026',
        'Breakthrough gadgets and software innovations shaping 2026.',
        'AI Uncovered',
        'Otim2mDjsYM',
        920,
        760,
      ],
      [
        'Seeking Intelligence: Past, Present & Future (Full Film)',
        'yt-video-seeking-intelligence',
        'Feature documentary exploring digital technology evolution.',
        'Studio Dome',
        'dnamEgQ0UCc',
        2640,
        690,
      ],
      [
        'Trending Entertainment & Funny Highlights',
        'yt-video-bidik-highlights',
        'Viral entertainment clips and reaction compilation.',
        'Bidik Fun TV',
        'BKt4Au93TC4',
        540,
        930,
      ],
    ];
    for (const [title, slug, desc, creator, ytId, dur, views] of trendingVideos) {
      insertMedia.run(
        'video',
        title,
        slug,
        desc,
        'Trending Clips',
        'Music · Tech · Live',
        creator,
        dur,
        2026,
        `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        `https://www.youtube.com/watch?v=${ytId}`,
        `https://www.youtube.com/watch?v=${ytId}`,
        1,
        0,
        'Verified Video Stream',
        views,
      );
    }

    // 5. 18+ Mature Nightlife & Afro-Dance Entertainment (5 verified safe mature clips)
    const adult18Videos: Array<[string, string, string, string, string, number, number]> = [
      [
        'Afro Dance Night Club Challenge (18+)',
        'yt-18-afro-club-challenge',
        'High-energy late-night Afro dance performance & club challenge.',
        'AfroDance Nightlife',
        '9u3ymxWJow4',
        260,
        1480,
      ],
      [
        'Vawulence Late Night Afro Dance (18+)',
        'yt-18-vawulence-dance',
        'Mature nightclub choreography and party showcase.',
        'AfroDance Nightlife',
        'clFgpsH3D9E',
        245,
        1290,
      ],
      [
        'Chop Daily AfroBeats Party Showcase (18+)',
        'yt-18-chop-daily-showcase',
        'Adult club dance showcase set to Afrobeats rhythms.',
        'Chop Daily',
        'gtUlnktKTS4',
        290,
        1710,
      ],
      [
        'Midadi Afro Dance Choreography Special (18+)',
        'yt-18-midadi-special',
        'After-hours Afro-pop choreography session.',
        'AfroDance Nightlife',
        'IoDRrWvPhH0',
        230,
        1100,
      ],
      [
        'Midnight Lounge Dance Performance (18+)',
        'yt-18-midnight-lounge',
        'Late-night music and choreography performance.',
        'Nightlife Studio',
        'rJhwJctz0ME',
        215,
        980,
      ],
    ];
    for (const [title, slug, desc, creator, ytId, dur, views] of adult18Videos) {
      insertMedia.run(
        'adult18',
        title,
        slug,
        desc,
        '18+ Nightlife',
        '18+ Dance · Party',
        creator,
        dur,
        2026,
        `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        `https://www.youtube.com/watch?v=${ytId}`,
        '',
        1,
        0,
        'Age-Verified 18+ Entertainment',
        views,
      );
    }

    // 6. Store Products: 10 Pinterest-style 4K Wallpapers + Free Courses & Links + Apps + Kits
    const insertProduct = db.prepare(`
      INSERT INTO digital_products (title, category, description, preview_url, external_url, file_name, file_size_label, price_tzs, required_tier, license_type, downloads_count)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM digital_products WHERE file_name = ?)
    `);

    const wallpapers: Array<[string, string, string, string, string]> = [
      [
        'Neon Cyberpunk Alley 4K',
        'Rain-soaked Tokyo neon alley reflections tailored for OLED dark phone screens.',
        '/assets/wallpapers/neon-cyberpunk-alley.jpg',
        'neon-cyberpunk-alley-4k.jpg',
        '1.1 MB · 9:16 Vertical 4K',
      ],
      [
        'Kilimanjaro Golden Dawn',
        'Snow-capped Mount Kilimanjaro glowing above pink morning clouds and savannah acacia.',
        '/assets/wallpapers/kilimanjaro-golden-dawn.jpg',
        'kilimanjaro-golden-dawn-4k.jpg',
        '719 KB · 3:4 Aesthetic 4K',
      ],
      [
        'Dark Supercar Tunnel 4K',
        'Matte black performance coupe under dramatic cyan and gold tunnel lights.',
        '/assets/wallpapers/dark-supercar-tunnel.jpg',
        'dark-supercar-tunnel-4k.jpg',
        '920 KB · 9:16 Vertical 4K',
      ],
      [
        'Cosmic Eclipse Nebula',
        'Deep space indigo and magenta nebula surrounding a luminous solar eclipse ring.',
        '/assets/wallpapers/cosmic-eclipse-nebula.jpg',
        'cosmic-eclipse-nebula-4k.jpg',
        '967 KB · 2:3 Portrait 4K',
      ],
      [
        'Zanzibar Dhow Sunset',
        'Traditional wooden dhow sailing across mirror-calm twilight waters in Zanzibar.',
        '/assets/wallpapers/zanzibar-dhow-sunset.jpg',
        'zanzibar-dhow-sunset-4k.jpg',
        '864 KB · 3:4 Travel 4K',
      ],
      [
        'Obsidian Silk Waves',
        'Minimalist 3D dark silk waves with subtle iridescent violet, gold, and cyan edges.',
        '/assets/wallpapers/obsidian-silk-waves.jpg',
        'obsidian-silk-waves-4k.jpg',
        '598 KB · 2:3 OLED Dark',
      ],
      [
        'Misty Emerald Forest',
        'Aerial pine canopy veiled in serene morning fog — calm minimalist nature aesthetic.',
        '/assets/wallpapers/misty-emerald-forest.jpg',
        'misty-emerald-forest-4k.jpg',
        '713 KB · 9:16 Nature 4K',
      ],
      [
        'Golden African Lion',
        'Close-up wildlife portrait illuminated by warm golden rim light on deep velvet shadow.',
        '/assets/wallpapers/golden-african-lion.jpg',
        'golden-african-lion-4k.jpg',
        '843 KB · 3:4 Wildlife 4K',
      ],
      [
        'Architectural Neon Atrium',
        'Symmetrical concrete atrium lit by intersecting warm amber and cool cyan beams.',
        '/assets/wallpapers/architectural-neon-atrium.jpg',
        'architectural-neon-atrium-4k.jpg',
        '783 KB · 1:1 Square 4K',
      ],
      [
        'Sapphire Black Sand Waves',
        'Overhead view of deep blue ocean surf meeting volcanic black sand shoreline.',
        '/assets/wallpapers/sapphire-black-sand.jpg',
        'sapphire-black-sand-4k.jpg',
        '1.1 MB · 2:3 Ocean 4K',
      ],
    ];
    for (const [title, desc, preview, fileName, sizeLabel] of wallpapers) {
      insertProduct.run(
        title,
        'wallpaper',
        desc,
        preview,
        '',
        fileName,
        sizeLabel,
        0,
        'FREE',
        'Personal 4K Wallpaper',
        120,
        fileName,
      );
    }

    // Remove legacy external Wikimedia wallpapers that may break/404 in some regions
    db.prepare(`
      DELETE FROM digital_products WHERE file_name IN (
        'serengeti-lion-4k.jpg',
        'savannah-skyline-4k.jpg',
        'dar-es-salaam-4k.jpg',
        'symphonic-stage-4k.jpg'
      )
    `).run();

    // 10+ Verified Free Courses & Useful Digital Links
    const freeCoursesAndLinks: Array<[string, 'tutorial' | 'resource', string, string, string, string, string]> = [
      [
        'freeCodeCamp — Full-Stack Web Dev (Vyeti Bure)',
        'tutorial',
        'Jifunze HTML, CSS, JavaScript, React, Python na SQL bure kabisa na upate vyeti vinavyotambulika duniani.',
        '/assets/wallpapers/neon-cyberpunk-alley.jpg',
        'https://www.freecodecamp.org',
        'freecodecamp-free-course.link',
        'Kozi Bure · Cheti',
      ],
      [
        'Harvard CS50 — Computer Science & Python',
        'tutorial',
        'Kozi maarufu ya Chuo Kikuu cha Harvard (CS50x, Python, Web, AI) yenye cheti cha bure ukifaulu masomo.',
        '/assets/wallpapers/architectural-neon-atrium.jpg',
        'https://cs50.harvard.edu',
        'harvard-cs50-free-course.link',
        'Kozi Bure · Harvard',
      ],
      [
        'Grow with Google — Digital Marketing & AI',
        'tutorial',
        'Mafunzo ya bure kutoka Google kuhusu Digital Marketing, AI, Data Analytics, na kukuza biashara mtandaoni.',
        '/assets/wallpapers/kilimanjaro-golden-dawn.jpg',
        'https://grow.google',
        'grow-with-google-skills.link',
        'Kozi Bure · Google',
      ],
      [
        'The Odin Project — Full-Stack Curriculum',
        'tutorial',
        'Mtaala kamili wa bure unaokufundisha kuwa Web Developer wa miradi halisi (Git, Linux, Node.js, React).',
        '/assets/wallpapers/obsidian-silk-waves.jpg',
        'https://www.theodinproject.com',
        'the-odin-project.link',
        'Kozi Bure · Full-Stack',
      ],
      [
        'MIT OpenCourseWare — Mihadhara ya Bure',
        'tutorial',
        'Masomo, video, na mitihani halisi kutoka MIT kuhusu programu, hisabati, uhandisi, na biashara bure.',
        '/assets/wallpapers/cosmic-eclipse-nebula.jpg',
        'https://ocw.mit.edu',
        'mit-opencourseware.link',
        'Kozi Bure · MIT',
      ],
      [
        'Khan Academy — Hisabati, Sayansi & Tech',
        'tutorial',
        'Masomo rahisi na mazoezi ya bure kwa wanafunzi, walimu, na wanaojifunza misingi ya kompyuta na fedha.',
        '/assets/wallpapers/misty-emerald-forest.jpg',
        'https://www.khanacademy.org',
        'khan-academy-free.link',
        'Kozi Bure · 100% Free',
      ],
      [
        'Kaggle Learn — Python, SQL & Data Science',
        'tutorial',
        'Kozi fupi za vitendo za Data Science, Machine Learning, Python, na Pandas moja kwa moja kwenye kivinjari.',
        '/assets/wallpapers/dark-supercar-tunnel.jpg',
        'https://www.kaggle.com/learn',
        'kaggle-learn-courses.link',
        'Kozi Bure · Data & AI',
      ],
      [
        'MDN Web Docs — Mwongozo wa Web Dev',
        'resource',
        'Maktaba rasmi ya Mozilla yenye mafunzo na marejeleo bora zaidi ya HTML, CSS, JavaScript, na Web APIs.',
        '/assets/wallpapers/sapphire-black-sand.jpg',
        'https://developer.mozilla.org',
        'mdn-web-docs.link',
        'Link Muhimu · Reference',
      ],
      [
        'Microsoft Learn — Cloud, Azure & DevOps',
        'resource',
        'Mafunzo ya bure na sandbox environments za kujifunza Cloud, Azure, AI, na zana za watengenezaji programu.',
        '/assets/wallpapers/zanzibar-dhow-sunset.jpg',
        'https://learn.microsoft.com',
        'microsoft-learn-cloud.link',
        'Link Muhimu · Cloud',
      ],
      [
        'Canva Design School — Graphic Design Bure',
        'resource',
        'Jifunze ubunifu wa michoro, branding, posters, na rangi za kisasa kwa biashara na mitandao ya kijamii.',
        '/assets/wallpapers/golden-african-lion.jpg',
        'https://www.canva.com/designschool',
        'canva-design-school.link',
        'Link Muhimu · Design',
      ],
      [
        'GitHub Skills — Jifunze Git & Collaboration',
        'resource',
        'Mazoezi ya moja kwa moja ndani ya GitHub ya kujifunza Git, Markdown, Actions, na kufanya kazi kwenye timu.',
        '/assets/wallpapers/obsidian-silk-waves.jpg',
        'https://skills.github.com',
        'github-skills-interactive.link',
        'Link Muhimu · GitHub',
      ],
    ];
    for (const [title, category, desc, preview, extUrl, fileName, sizeLabel] of freeCoursesAndLinks) {
      insertProduct.run(
        title,
        category,
        desc,
        preview,
        extUrl,
        fileName,
        sizeLabel,
        0,
        'FREE',
        'Official Free Resource Link',
        95,
        fileName,
      );
    }

    const apps: Array<[string, string, string, string, string]> = [
      [
        'VLC Media Player (Android)',
        'Open-source HD video, MP4 & HLS stream player for Android devices.',
        'https://upload.wikimedia.org/wikipedia/commons/e/e6/VLC_Icon.svg',
        'vlc-android-release.json',
        '42 MB · Android APK Guide',
      ],
      [
        'NewPipe Lightweight Streamer',
        'Ad-free privacy player & audio background tool for Android.',
        'https://f-droid.org/assets/fdroid-logo-text.svg',
        'newpipe-android-guide.json',
        '14 MB · Android Release',
      ],
      [
        'Termux Mobile Terminal',
        'Full Linux terminal emulator for running scripts and utilities on Android.',
        '/assets/aistudio/IMG-20261217-WA0066_e4e97d88.jpg',
        'termux-android-pack.json',
        '31 MB · Android Package',
      ],
      [
        'KeePassDX Password Vault',
        'Offline encrypted password manager for Android smartphones.',
        '/assets/aistudio/IMG-20261217-WA0066_e4e97d88.jpg',
        'keepassdx-android-pack.json',
        '12 MB · Android Security',
      ],
      [
        'AntennaPod Podcast Player',
        'Open-source podcast manager and offline audio streamer.',
        '/assets/aistudio/IMG-20261217-WA0066_e4e97d88.jpg',
        'antennapod-android-pack.json',
        '18 MB · Android Audio',
      ],
    ];
    for (const [title, desc, preview, fileName, sizeLabel] of apps) {
      insertProduct.run(
        title,
        'app',
        desc,
        preview,
        '',
        fileName,
        sizeLabel,
        0,
        'FREE',
        'Open Source Freeware',
        64,
        fileName,
      );
    }

    const kits: Array<[string, 'template' | 'tutorial' | 'resource', string, string, string, number]> = [
      [
        'WhatsApp Bot Setup & Pair Code Guide',
        'tutorial',
        'Step-by-step instructions for generating a Session ID and launching your bot with 10 Coins.',
        'whatsapp-bot-setup-guide.json',
        '1.2 MB · PDF/JSON Kit',
        0,
      ],
      [
        'SILA-MD Custom Commands Pack',
        'template',
        'Ready-to-use auto-reply, sticker maker, and group moderation command presets.',
        'sila-md-commands-pack.json',
        '2.4 MB · Command Kit',
        0,
      ],
      [
        'Mobile Video Editing LUTs Pack',
        'resource',
        'Cinematic color grading presets for CapCut & Premiere mobile reels.',
        'mobile-reels-lut-pack.json',
        '8.5 MB · Creator Kit',
        1500,
      ],
      [
        'Creator Thumbnail Overlay Bundle',
        'template',
        'Clean typography & neon frame overlays for YouTube and Reels creators.',
        'creator-thumbnail-bundle.json',
        '6.1 MB · Design Kit',
        2000,
      ],
      [
        'MP4 & HLS Mobile Streaming Handbook',
        'tutorial',
        'Optimize bitrate and buffering for fast mobile streaming across East Africa.',
        'mobile-streaming-handbook.json',
        '1.8 MB · Guide',
        0,
      ],
    ];
    for (const [title, category, desc, fileName, sizeLabel, price] of kits) {
      insertProduct.run(
        title,
        category,
        desc,
        '/assets/aistudio/IMG-20261217-WA0066_e4e97d88.jpg',
        '',
        fileName,
        sizeLabel,
        price,
        price > 0 ? 'PREMIUM' : 'FREE',
        'Creator Standard License',
        42,
        fileName,
      );
    }

    // 7. Channels (ensure 5 real community/media channels)
    const insertChannel = db.prepare(`
      INSERT INTO channels (name, platform, url, image_url, description, member_count, is_featured)
      SELECT ?, ?, ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM channels WHERE url = ?)
    `);
    const extraChannels: Array<[string, string, string, string, string, string, number]> = [
      [
        'Diamond Platnumz Official',
        'youtube',
        'https://www.youtube.com/@DiamondPlatnumz',
        'https://i.ytimg.com/vi/dpFpApiQ5dk/hqdefault.jpg',
        'Official music releases, live concert footage, and WCB Wasafi premieres.',
        '9.5M+ Subs',
        1,
      ],
      [
        'Mark Angel Comedy Official',
        'youtube',
        'https://www.youtube.com/@MarkAngelComedy',
        'https://i.ytimg.com/vi/iGJHRjHWv3M/hqdefault.jpg',
        'Weekly African comedy skits and family entertainment specials.',
        '9.2M+ Subs',
        1,
      ],
      [
        'Red Bull TV Sports & Music',
        'youtube',
        'https://www.youtube.com/@redbull',
        'https://i.ytimg.com/vi/X3T7O6zMSQk/hqdefault.jpg',
        'Live motorsports, extreme sports events, and Red Bull Symphonic sessions.',
        '15M+ Subs',
        0,
      ],
      [
        'BongoPlayApp WhatsApp Support',
        'whatsapp',
        'https://wa.me/255798172655',
        '/assets/aistudio/IMG-20261217-WA0066_e4e97d88.jpg',
        'Direct WhatsApp help desk for Coin top-ups, bot hosting, and member assistance.',
        '24/7 Help',
        1,
      ],
    ];
    for (const [name, platform, url, img, desc, members, feat] of extraChannels) {
      insertChannel.run(name, platform, url, img, desc, members, feat, url);
    }

    db.prepare(
      "INSERT OR REPLACE INTO platform_settings (key, value, is_secret) VALUES ('real_catalog_v1', 'true', 0)",
    ).run();
  }

  // Catalog Expansion v2: Direct MP3 Audio Releases + 30 Verified Comedy Reels
  const realCatalogV2 = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'real_catalog_v2'")
    .get() as { value: string } | undefined;

  if (!realCatalogV2) {
    const insertMedia = db.prepare(`
      INSERT OR IGNORE INTO media_items (type, title, slug, description, category, genre, artist_or_director, duration_sec, release_year, poster_url, stream_url, trailer_url, download_url, access_level, is_trending, downloadable, license_note, views_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 'FREE', ?, ?, ?, ?)
    `);

    // 5 Direct MP3 Audio Tracks for Music Library Audio Player
    const audioTracks: Array<[string, string, string, string, string, string, string, number, number]> = [
      [
        'Africa Bola Ngombi (Afro Jazz)',
        'audio-afro-jazz-ngombi',
        'Classic African jazz guitar and rhythm instrumental MP3 audio.',
        'Afro Jazz',
        'Grand Kalle & African Jazz',
        'https://upload.wikimedia.org/wikipedia/commons/4/42/Serengeti_Lion_1.jpg',
        'https://archive.org/download/03-linda-linda/01%20-%20Africa%20Bola%20Ngombi.mp3',
        214,
        1420,
      ],
      [
        'New Afro Beat Instrumental (MP3)',
        'audio-new-afro-beat',
        'Crisp Afrobeat studio beat audio release ready to stream and download.',
        'Afrobeats Audio',
        'MM Mizzy Beats',
        '/assets/aistudio/IMG-20261217-WA0066_e4e97d88.jpg',
        'https://archive.org/download/newafrobeatprodbymmmizzyviainstrumentals.com.ng/NEW%20AFRO%20BEAT%20(PROD%20BY%20MM%20MIZZY)%20via%20instrumentals.com.ng.mp3',
        196,
        1180,
      ],
      [
        'Ngoma Ku Afro Rock Percussion',
        'audio-ngoma-ku-percussion',
        'Vibrant brass and Afro percussion studio track in MP3 format.',
        'Afro Percussion',
        'Luis Vecchio Ensemble',
        'https://upload.wikimedia.org/wikipedia/commons/b/bc/Dar_es_Salaam_City_Skyline.jpg',
        'https://archive.org/download/10-luis-vecchio-ngoma-ku/01%20-%20Peter%20Reno%20-%20Megaton.mp3',
        188,
        960,
      ],
      [
        'Smooth Chill Grooves Vol. 1 (Audio)',
        'audio-smooth-chill-grooves',
        'Relaxing late-night lounge saxophone & chill beats MP3 audio.',
        'Chill Audio',
        'Bongo Lounge Collective',
        'https://upload.wikimedia.org/wikipedia/commons/d/d2/Buffalo_Nairobi_Skyline_Savannah_Kenya_May19_R1600769.jpg',
        'https://archive.org/download/smooth-jazz-grooves-vol.-1-relaxing-chill-jazz-music/Smooth%20Jazz%20Grooves%20vol.1%20(Relaxing%20Chill%20Jazz%20Music).mp3',
        310,
        890,
      ],
      [
        'Midnight Instrumental Session (MP3)',
        'audio-midnight-instrumental',
        'Instrumental jazz session for studying, driving, or relaxing.',
        'Instrumental Audio',
        'Studio Session Artists',
        '/assets/aistudio/IMG-20261217-WA0066_e4e97d88.jpg',
        'https://archive.org/download/75-best-instrumental-jazz-hits-smooth-jazz-instrumental-jazz/75%20Best%20Instrumental%20Jazz%20Hits%20%5BSmooth%20Jazz%2C%20Instrumental%20Jazz%5D.mp3',
        285,
        1050,
      ],
    ];
    for (const [title, slug, desc, genre, artist, poster, url, dur, views] of audioTracks) {
      insertMedia.run(
        'music',
        title,
        slug,
        desc,
        'Audio Tracks',
        genre,
        artist,
        dur,
        2026,
        poster,
        url,
        url,
        1,
        1,
        'Direct MP3 Audio Stream',
        views,
      );
    }

    // 24 Verified Comedy Reels (adding to existing 6 = 30 verified Comedy Reels)
    const extraComedyReels: Array<[string, string, string, string, number, number]> = [
      ['New Soldier Episode 516', 'yt-comedy-new-soldier-516', 'Mark Angel Comedy', '_YdPiKSQXSQ', 58, 2410],
      ['Soldier Drill Skit Episode 516', 'yt-comedy-soldier-drill', 'Mark Angel Comedy', 'lKj8tz16NUg', 54, 1980],
      ['Stay Away From My Wine', 'yt-comedy-stay-away-wine', 'Mark Angel Comedy', 'MdmjFIr4IMo', 49, 2240],
      ['The One Who Sees The Future', 'yt-comedy-sees-future', 'Mark Angel Comedy', 'bnkE_gyffRg', 56, 1870],
      ['Christmas Plans House Keeper', 'yt-comedy-christmas-plans', 'Mark Angel Comedy', 'Ljh5uT3a8MU', 59, 1730],
      ["I'm Not Your Father Skit", 'yt-comedy-not-father', 'Mark Angel Comedy', 'yCvbELUhtaA', 47, 2560],
      ['Body Is Tea Comedy Short', 'yt-comedy-body-is-tea', 'Mark Angel Comedy', 'iYKIHffR9XU', 45, 1690],
      ['World Stingiest Uncle', 'yt-comedy-stingiest-uncle', 'Mark Angel Comedy', 'uD0pLYDG6tM', 58, 2890],
      ['You Drank Fuel Prank Skit', 'yt-comedy-drank-fuel', 'Mark Angel Comedy', 'dr4L7DG_BQU', 51, 2120],
      ['The House Flower Comedy', 'yt-comedy-house-flower', 'Mark Angel Comedy', 'GxIaIBxobWE', 53, 1540],
      ['Hilarious Candid Street Gags', 'yt-comedy-gags-special', 'Just For Laughs', 'v7mHFSOoh7o', 59, 1480],
      ['Nobody Was Safe Dog Prank', 'yt-comedy-nobody-safe-dog', 'HumorBagel', 'SuL7XgZGj9A', 46, 1820],
      ['Flight Has Been Achieved Prank', 'yt-comedy-flight-prank', 'HumorBagel', 'pnXnohF-0_k', 44, 1640],
      ['The Look of Pure Disbelief', 'yt-comedy-pure-disbelief', 'HumorBagel', 'jwQIvtTkWjA', 48, 1950],
      ['Whole Group Was Stunned', 'yt-comedy-group-stunned', 'HumorBagel', '0hMjI9YIAx8', 45, 1780],
      ['She Jumped Out Laughing', 'yt-comedy-jumped-skin', 'HumorBagel', 'CVxllQB5lXc', 47, 2030],
      ['The Way They Froze Instantly', 'yt-comedy-froze-instantly', 'HumorBagel', 'JwMq9fHlURQ', 46, 1670],
      ['Direct Eye Contact Reaction', 'yt-comedy-eye-contact', 'HumorBagel', 'TmxV-KI8IwM', 49, 1910],
      ['NYC Street Prank Perfection', 'yt-comedy-nyc-prank', 'HumorBagel', 'WhmZWkaq-lw', 55, 1740],
      ['The Whole Squad Jumped', 'yt-comedy-squad-jumped', 'HumorBagel', '1_BkJZ6ouW4', 44, 2190],
      ['We All Deserve a Second Chance', 'yt-comedy-shaggi-second-chance', 'Broda Shaggi', 'vU4cBVDqVuw', 57, 2310],
      ['Abeg Who Dance Pass Comedy', 'yt-comedy-shaggi-dance-pass', 'Broda Shaggi', 'JfxZtU4jEMM', 52, 2450],
      ['Broda Shaggi Comedy Special', 'yt-comedy-shaggi-special', 'Broda Shaggi', '8RUPwsb2rcs', 59, 1840],
      ['God of Second Chance Skit', 'yt-comedy-shaggi-god-second', 'Broda Shaggi', 'qhfHquasvmE', 50, 1760],
    ];
    for (const [title, slug, creator, ytId, dur, views] of extraComedyReels) {
      insertMedia.run(
        'comedy',
        title,
        slug,
        `${creator} funny comedy reel.`,
        'Comedy Reels',
        'Skits · Pranks',
        creator,
        dur,
        2026,
        `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        `https://www.youtube.com/shorts/${ytId}`,
        `https://www.youtube.com/watch?v=${ytId}`,
        1,
        0,
        'Verified Comedy Reel',
        views,
      );
    }

    db.prepare(
      "INSERT OR REPLACE INTO platform_settings (key, value, is_secret) VALUES ('real_catalog_v2', 'true', 0)",
    ).run();
  }

  // v3: Pinterest-style 4K Wallpapers (10 local guaranteed images) + 11 Verified Free Courses & Links
  const catalogV3 = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'real_catalog_v3'")
    .get() as { value: string } | undefined;

  if (!catalogV3) {
    const insertProductV3 = db.prepare(`
      INSERT INTO digital_products (title, category, description, preview_url, external_url, file_name, file_size_label, price_tzs, required_tier, license_type, downloads_count)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM digital_products WHERE file_name = ?)
    `);

    const wallpapersV3: Array<[string, string, string, string, string]> = [
      [
        'Neon Cyberpunk Alley 4K',
        'Rain-soaked Tokyo neon alley reflections tailored for OLED dark phone screens.',
        '/assets/wallpapers/neon-cyberpunk-alley.jpg',
        'neon-cyberpunk-alley-4k.jpg',
        '1.1 MB · 9:16 Vertical 4K',
      ],
      [
        'Kilimanjaro Golden Dawn',
        'Snow-capped Mount Kilimanjaro glowing above pink morning clouds and savannah acacia.',
        '/assets/wallpapers/kilimanjaro-golden-dawn.jpg',
        'kilimanjaro-golden-dawn-4k.jpg',
        '719 KB · 3:4 Aesthetic 4K',
      ],
      [
        'Dark Supercar Tunnel 4K',
        'Matte black performance coupe under dramatic cyan and gold tunnel lights.',
        '/assets/wallpapers/dark-supercar-tunnel.jpg',
        'dark-supercar-tunnel-4k.jpg',
        '920 KB · 9:16 Vertical 4K',
      ],
      [
        'Cosmic Eclipse Nebula',
        'Deep space indigo and magenta nebula surrounding a luminous solar eclipse ring.',
        '/assets/wallpapers/cosmic-eclipse-nebula.jpg',
        'cosmic-eclipse-nebula-4k.jpg',
        '967 KB · 2:3 Portrait 4K',
      ],
      [
        'Zanzibar Dhow Sunset',
        'Traditional wooden dhow sailing across mirror-calm twilight waters in Zanzibar.',
        '/assets/wallpapers/zanzibar-dhow-sunset.jpg',
        'zanzibar-dhow-sunset-4k.jpg',
        '864 KB · 3:4 Travel 4K',
      ],
      [
        'Obsidian Silk Waves',
        'Minimalist 3D dark silk waves with subtle iridescent violet, gold, and cyan edges.',
        '/assets/wallpapers/obsidian-silk-waves.jpg',
        'obsidian-silk-waves-4k.jpg',
        '598 KB · 2:3 OLED Dark',
      ],
      [
        'Misty Emerald Forest',
        'Aerial pine canopy veiled in serene morning fog — calm minimalist nature aesthetic.',
        '/assets/wallpapers/misty-emerald-forest.jpg',
        'misty-emerald-forest-4k.jpg',
        '713 KB · 9:16 Nature 4K',
      ],
      [
        'Golden African Lion',
        'Close-up wildlife portrait illuminated by warm golden rim light on deep velvet shadow.',
        '/assets/wallpapers/golden-african-lion.jpg',
        'golden-african-lion-4k.jpg',
        '843 KB · 3:4 Wildlife 4K',
      ],
      [
        'Architectural Neon Atrium',
        'Symmetrical concrete atrium lit by intersecting warm amber and cool cyan beams.',
        '/assets/wallpapers/architectural-neon-atrium.jpg',
        'architectural-neon-atrium-4k.jpg',
        '783 KB · 1:1 Square 4K',
      ],
      [
        'Sapphire Black Sand Waves',
        'Overhead view of deep blue ocean surf meeting volcanic black sand shoreline.',
        '/assets/wallpapers/sapphire-black-sand.jpg',
        'sapphire-black-sand-4k.jpg',
        '1.1 MB · 2:3 Ocean 4K',
      ],
    ];
    for (const [title, desc, preview, fileName, sizeLabel] of wallpapersV3) {
      insertProductV3.run(
        title,
        'wallpaper',
        desc,
        preview,
        '',
        fileName,
        sizeLabel,
        0,
        'FREE',
        'Personal 4K Wallpaper',
        120,
        fileName,
      );
    }

    db.prepare(`
      DELETE FROM digital_products WHERE file_name IN (
        'serengeti-lion-4k.jpg',
        'savannah-skyline-4k.jpg',
        'dar-es-salaam-4k.jpg',
        'symphonic-stage-4k.jpg'
      )
    `).run();

    const freeCoursesV3: Array<[string, 'tutorial' | 'resource', string, string, string, string, string]> = [
      [
        'freeCodeCamp — Full-Stack Web Dev (Vyeti Bure)',
        'tutorial',
        'Jifunze HTML, CSS, JavaScript, React, Python na SQL bure kabisa na upate vyeti vinavyotambulika duniani.',
        '/assets/wallpapers/neon-cyberpunk-alley.jpg',
        'https://www.freecodecamp.org',
        'freecodecamp-free-course.link',
        'Kozi Bure · Cheti',
      ],
      [
        'Harvard CS50 — Computer Science & Python',
        'tutorial',
        'Kozi maarufu ya Chuo Kikuu cha Harvard (CS50x, Python, Web, AI) yenye cheti cha bure ukifaulu masomo.',
        '/assets/wallpapers/architectural-neon-atrium.jpg',
        'https://cs50.harvard.edu',
        'harvard-cs50-free-course.link',
        'Kozi Bure · Harvard',
      ],
      [
        'Grow with Google — Digital Marketing & AI',
        'tutorial',
        'Mafunzo ya bure kutoka Google kuhusu Digital Marketing, AI, Data Analytics, na kukuza biashara mtandaoni.',
        '/assets/wallpapers/kilimanjaro-golden-dawn.jpg',
        'https://grow.google',
        'grow-with-google-skills.link',
        'Kozi Bure · Google',
      ],
      [
        'The Odin Project — Full-Stack Curriculum',
        'tutorial',
        'Mtaala kamili wa bure unaokufundisha kuwa Web Developer wa miradi halisi (Git, Linux, Node.js, React).',
        '/assets/wallpapers/obsidian-silk-waves.jpg',
        'https://www.theodinproject.com',
        'the-odin-project.link',
        'Kozi Bure · Full-Stack',
      ],
      [
        'MIT OpenCourseWare — Mihadhara ya Bure',
        'tutorial',
        'Masomo, video, na mitihani halisi kutoka MIT kuhusu programu, hisabati, uhandisi, na biashara bure.',
        '/assets/wallpapers/cosmic-eclipse-nebula.jpg',
        'https://ocw.mit.edu',
        'mit-opencourseware.link',
        'Kozi Bure · MIT',
      ],
      [
        'Khan Academy — Hisabati, Sayansi & Tech',
        'tutorial',
        'Masomo rahisi na mazoezi ya bure kwa wanafunzi, walimu, na wanaojifunza misingi ya kompyuta na fedha.',
        '/assets/wallpapers/misty-emerald-forest.jpg',
        'https://www.khanacademy.org',
        'khan-academy-free.link',
        'Kozi Bure · 100% Free',
      ],
      [
        'Kaggle Learn — Python, SQL & Data Science',
        'tutorial',
        'Kozi fupi za vitendo za Data Science, Machine Learning, Python, na Pandas moja kwa moja kwenye kivinjari.',
        '/assets/wallpapers/dark-supercar-tunnel.jpg',
        'https://www.kaggle.com/learn',
        'kaggle-learn-courses.link',
        'Kozi Bure · Data & AI',
      ],
      [
        'MDN Web Docs — Mwongozo wa Web Dev',
        'resource',
        'Maktaba rasmi ya Mozilla yenye mafunzo na marejeleo bora zaidi ya HTML, CSS, JavaScript, na Web APIs.',
        '/assets/wallpapers/sapphire-black-sand.jpg',
        'https://developer.mozilla.org',
        'mdn-web-docs.link',
        'Link Muhimu · Reference',
      ],
      [
        'Microsoft Learn — Cloud, Azure & DevOps',
        'resource',
        'Mafunzo ya bure na sandbox environments za kujifunza Cloud, Azure, AI, na zana za watengenezaji programu.',
        '/assets/wallpapers/zanzibar-dhow-sunset.jpg',
        'https://learn.microsoft.com',
        'microsoft-learn-cloud.link',
        'Link Muhimu · Cloud',
      ],
      [
        'Canva Design School — Graphic Design Bure',
        'resource',
        'Jifunze ubunifu wa michoro, branding, posters, na rangi za kisasa kwa biashara na mitandao ya kijamii.',
        '/assets/wallpapers/golden-african-lion.jpg',
        'https://www.canva.com/designschool',
        'canva-design-school.link',
        'Link Muhimu · Design',
      ],
      [
        'GitHub Skills — Jifunze Git & Collaboration',
        'resource',
        'Mazoezi ya moja kwa moja ndani ya GitHub ya kujifunza Git, Markdown, Actions, na kufanya kazi kwenye timu.',
        '/assets/wallpapers/obsidian-silk-waves.jpg',
        'https://skills.github.com',
        'github-skills-interactive.link',
        'Link Muhimu · GitHub',
      ],
    ];
    for (const [title, category, desc, preview, extUrl, fileName, sizeLabel] of freeCoursesV3) {
      insertProductV3.run(
        title,
        category,
        desc,
        preview,
        extUrl,
        fileName,
        sizeLabel,
        0,
        'FREE',
        'Official Free Resource Link',
        95,
        fileName,
      );
    }

    db.prepare(
      "INSERT OR REPLACE INTO platform_settings (key, value, is_secret) VALUES ('real_catalog_v3', 'true', 0)",
    ).run();
  }
}
