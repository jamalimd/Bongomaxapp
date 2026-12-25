export type PageId =
  | 'home'
  | 'movies'
  | 'music'
  | 'comedy'
  | 'videos'
  | 'adult18'
  | 'services'
  | 'bots'
  | 'store'
  | 'wallpapers'
  | 'channels'
  | 'pricing'
  | 'dashboard'
  | 'wallet'
  | 'checkout'
  | 'transactions'
  | 'profile'
  | 'notifications'
  | 'contact'
  | 'about'
  | 'terms'
  | 'privacy';

export interface User {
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

export interface BotQuota {
  maxBots: number;
  activeBots: number;
}

export interface SubscriptionPlan {
  id: number;
  slug: string;
  name: string;
  audience: string;
  category: 'membership' | 'bot';
  price_tzs: number;
  billing_cycle: string;
  max_bots: number;
  ram_mb: number;
  features_json: string;
  is_active: number;
}

export interface MediaItem {
  id: number;
  type: 'movie' | 'music' | 'comedy' | 'video' | 'adult18';
  title: string;
  slug: string;
  description: string;
  category: string;
  genre: string;
  artist_or_director: string;
  duration_sec: number;
  release_year: number;
  poster_url: string;
  stream_url: string;
  trailer_url: string;
  download_url: string;
  access_level: 'FREE' | 'PREMIUM' | 'VIP';
  is_trending: number;
  downloadable: number;
  license_note: string;
  views_count: number;
  created_at: string;
}

export interface DigitalProduct {
  id: number;
  title: string;
  category: 'wallpaper' | 'app' | 'template' | 'tutorial' | 'resource';
  description: string;
  preview_url: string;
  external_url?: string;
  file_name: string;
  file_size_label: string;
  price_tzs: number;
  required_tier: 'FREE' | 'PREMIUM' | 'VIP';
  license_type: string;
  downloads_count: number;
  created_at: string;
}

export interface HarakaPayStatus {
  configured: boolean;
  webhookConfigured: boolean;
}

export interface Transaction {
  id: number;
  reference: string;
  user_id: number;
  user_name?: string;
  user_email?: string;
  type: string;
  provider: string;
  phone_number: string;
  amount_tzs: number;
  discount_tzs: number;
  net_amount_tzs: number;
  status: 'pending' | 'verified' | 'failed' | 'refunded';
  receipt_number: string;
  gateway_tx_id: string;
  manual_reference?: string;
  admin_note?: string;
  webhook_verified_at: string;
  metadata_json: string;
  created_at: string;
}

export interface BotDeployment {
  id: number;
  user_id: number;
  owner_email?: string;
  package_slug: string;
  bot_name: string;
  source_type: 'github' | 'upload';
  github_repo?: string;
  uploaded_bundle_name: string;
  node_version: string;
  heroku_app_name: string;
  heroku_app_id: string;
  heroku_build_id: string;
  connection_mode: 'pair_code' | 'qr_code';
  pair_code: string;
  qr_payload: string;
  status: 'provisioning' | 'running' | 'stopped' | 'failed' | 'deleted';
  deploy_phase?: string;
  app_url?: string;
  logs_text: string;
  last_deployed_at: string;
  created_at: string;
}

export interface RepositoryAnalysis {
  success: boolean;
  repository: {
    name: string;
    full_name: string;
    description: string;
    branch: string;
    url: string;
    html_url: string;
    private: boolean;
  };
  app: {
    name: string;
    description: string;
    runtime: 'nodejs' | 'python' | 'custom' | 'unknown';
    env: Array<{
      key: string;
      required: boolean;
      description: string;
      value: string;
    }>;
    buildpacks: Array<{ url?: string } | string>;
    formation: Record<string, { quantity?: number; size?: string }>;
    processes: Record<string, string>;
    startCommand: string | null;
    hasAppJson: boolean;
    hasPackageJson: boolean;
    hasProcfile: boolean;
  };
}

export interface BotEnvSchemaField {
  key: string;
  description: string;
  defaultValue: string;
  required: boolean;
}

export interface BotTemplate {
  id: number;
  name: string;
  description: string;
  github_repo?: string;
  pair_session_url?: string;
  avatar_url: string;
  default_node_version: string;
  recommended_env_json: string;
  is_active: number;
  created_at: string;
}

export interface ChannelItem {
  id: number;
  name: string;
  platform: 'whatsapp' | 'telegram' | 'youtube' | 'instagram' | 'x';
  url: string;
  image_url?: string;
  description: string;
  member_count: string;
  is_featured: number;
}

export interface Announcement {
  id: number;
  title: string;
  body: string;
  category: string;
  is_pinned: number;
  created_at: string;
}

export interface Advertisement {
  id: number;
  title: string;
  subtitle: string;
  cta_label: string;
  target_view: PageId;
  external_url?: string;
  image_url: string;
  placement: string;
  is_active: number;
}

export interface HerokuStatus {
  configured: boolean;
  masked: string;
  source: 'env' | 'settings' | 'none';
  team?: string;
}

export interface SupabaseStatus {
  configured: boolean;
  url: string;
  maskedKey: string;
  source: 'env' | 'settings' | 'none';
}

export interface BootstrapData {
  settings: Record<string, string>;
  plans: SubscriptionPlan[];
  channels: ChannelItem[];
  announcements: Announcement[];
  advertisements: Advertisement[];
  botTemplates: BotTemplate[];
  media: MediaItem[];
  products: DigitalProduct[];
  herokuStatus: HerokuStatus;
  harakaPayStatus?: HarakaPayStatus;
  supabaseStatus?: SupabaseStatus;
  unreadNotificationsCount?: number;
  user: User | null;
  quota: BotQuota | null;
}

export interface CheckoutTarget {
  itemType: 'product' | 'plan' | 'bot_package';
  itemId: number;
  title: string;
  priceTzs: number;
  subtitle: string;
}

export interface ToastNotice {
  id: string;
  kind: 'success' | 'error' | 'info';
  message: string;
}
