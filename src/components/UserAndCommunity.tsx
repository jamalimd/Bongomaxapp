import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Bot,
  CheckCircle2,
  ChevronRight,
  Clapperboard,
  Coins,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Flame,
  KeyRound,
  Laugh,
  LayoutGrid,
  Lock,
  LogOut,
  Mail,
  MailOpen,
  Megaphone,
  MessageCircle,
  Music,
  Network,
  Play,
  Rocket,
  Send,
  Settings,
  Shield,
  ShoppingBag,
  Star,
  User as UserIcon,
  Wallet,
} from 'lucide-react';
import { apiFetch, formatTzs, setAuthToken } from '../lib/api.ts';
import type {
  Announcement,
  BotDeployment,
  BotQuota,
  ChannelItem,
  DigitalProduct,
  MediaItem,
  PageId,
  Transaction,
  User,
} from '../types.ts';

export function BongoPlayMark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const dims = size === 'lg' ? 'w-16 h-16' : size === 'sm' ? 'w-9 h-9' : 'w-11 h-11';
  return (
    <span className={`${dims} inline-flex items-center justify-center shrink-0`}>
      <svg viewBox="0 0 64 64" fill="none" className="w-full h-full drop-shadow-[0_0_16px_rgba(139,92,246,0.55)]" aria-hidden="true">
        <defs>
          <linearGradient id="bpCyanViolet" x1="6" y1="10" x2="58" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#22d3ee" />
            <stop offset="50%" stopColor="#8b5cf6" />
            <stop offset="100%" stopColor="#ec4899" />
          </linearGradient>
        </defs>
        <ellipse
          cx="32"
          cy="34"
          rx="27"
          ry="13"
          transform="rotate(-24 32 34)"
          stroke="url(#bpCyanViolet)"
          strokeWidth="2.8"
          opacity="0.9"
        />
        <text
          x="32"
          y="42"
          textAnchor="middle"
          fontFamily="Outfit, sans-serif"
          fontWeight="800"
          fontSize="30"
          fill="url(#bpCyanViolet)"
          letterSpacing="-2"
        >
          BP
        </text>
      </svg>
    </span>
  );
}

export function AuthGateView({
  onAuthSuccess,
  onBack,
  notify,
}: {
  onAuthSuccess: (user: User) => Promise<void>;
  onBack?: () => void;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [tab, setTab] = useState<'register' | 'login'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      if (tab === 'login') {
        const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setAuthToken(res.token);
        await onAuthSuccess(res.user);
        notify('success', `Karibu tena, ${res.user.name}.`);
      } else {
        const res = await apiFetch<{ token: string; user: User }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, email, phone, password }),
        });
        setAuthToken(res.token);
        await onAuthSuccess(res.user);
        notify('success', 'Akaunti imeundwa! Karibu BongoPlayApp.');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div id="auth-gate" className="relative py-4 sm:py-8 max-w-md mx-auto space-y-5">
      {/* Decorative subtle background glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 w-80 h-80 rounded-full bg-violet-600/20 blur-[95px]"
      />

      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="relative z-10 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/5 border border-white/15 hover:border-cyan-400/50 text-xs font-medium text-slate-200 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Rudi Nyuma</span>
        </button>
      )}

      {/* Brand Masthead */}
      <div className="relative z-10 text-center space-y-2 pt-1">
        <div className="flex flex-col items-center">
          <BongoPlayMark size="lg" />
          <p className="font-display font-extrabold text-xl tracking-wide text-white -mt-1">
            BONGO <span className="bg-gradient-to-r from-cyan-400 via-violet-400 to-fuchsia-400 bg-clip-text text-transparent">PLAY</span>
          </p>
          <p className="text-[10px] tracking-[0.42em] text-slate-400 font-semibold -mt-0.5">APP</p>
        </div>

        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white pt-1">
          Karibu Sana{' '}
          <span className="bg-gradient-to-r from-cyan-400 via-sky-300 to-fuchsia-400 bg-clip-text text-transparent">
            Bongo Play
          </span>
        </h1>
        <p className="text-xs sm:text-sm text-slate-300 max-w-xs mx-auto leading-relaxed">
          Filamu Kali, Katuni, Muziki, Comedy na Zaidi — Vyote Mahali Pamoja
        </p>
      </div>

      {/* Luminous Glass Auth Card */}
      <div className="relative z-10 bp-auth-glass rounded-3xl p-6 sm:p-7 space-y-5">
        <div className="text-center space-y-1.5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-500/15 border border-violet-400/35 text-[10px] font-bold tracking-wider uppercase text-cyan-300">
            <Play className="w-3 h-3" />
            <span>{tab === 'login' ? 'Welcome Back' : 'New Member'}</span>
          </span>
          <h2 className="font-display text-xl font-bold text-white pt-1">
            {tab === 'login' ? 'Ingia kwenye Akaunti Yako' : 'Fungua Akaunti Bure'}
          </h2>
          <p className="text-xs text-slate-400">
            {tab === 'login'
              ? 'Karibu tena! Ingia ili kuendelea kutazama.'
              : 'Jisajili sasa kufungua filamu, muziki na bot cloud.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {tab === 'register' && (
            <div className="relative">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-violet-500/20 border border-violet-400/45 flex items-center justify-center text-cyan-300">
                <UserIcon className="w-4 h-4" />
              </span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jina lako kamili (mf. Asha Juma)"
                className="w-full pl-13 pr-4 py-3 rounded-2xl bg-[#070815]/80 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-400"
              />
            </div>
          )}

          <div className="relative">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-violet-500/20 border border-cyan-400/45 flex items-center justify-center text-cyan-300">
              <Mail className="w-4 h-4" />
            </span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Barua pepe (you@example.com)"
              className="w-full pl-13 pr-4 py-3 rounded-2xl bg-[#070815]/80 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          {tab === 'register' && (
            <div className="relative">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-emerald-500/15 border border-emerald-400/45 flex items-center justify-center text-emerald-300">
                <MessageCircle className="w-4 h-4" />
              </span>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Namba ya simu (07XXXXXXXX) - hiari"
                className="w-full pl-13 pr-4 py-3 rounded-2xl bg-[#070815]/80 border border-white/15 text-sm text-white font-mono placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
              />
            </div>
          )}

          <div className="relative">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-fuchsia-500/20 border border-violet-400/45 flex items-center justify-center text-violet-300">
              <Lock className="w-4 h-4" />
            </span>
            <input
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={tab === 'register' ? 'Password (angalau herufi 8)' : 'Password'}
              className="w-full pl-13 pr-11 py-3 rounded-2xl bg-[#070815]/80 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-400"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Ficha password' : 'Onyesha password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-white"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {tab === 'login' && (
            <div className="flex items-center justify-between text-xs pt-0.5">
              <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-white/20 bg-white/5 accent-violet-500"
                />
                <span>Remember Me</span>
              </label>
              <button
                type="button"
                onClick={() => notify('info', 'Wasiliana na BongoPlayApp Support kuweka password mpya.')}
                className="text-cyan-300 hover:text-cyan-200 font-medium"
              >
                Umesahau Password?
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-full bg-gradient-to-r from-violet-600 via-purple-500 to-fuchsia-500 hover:brightness-110 disabled:opacity-60 text-white text-sm font-extrabold tracking-wide shadow-[0_0_28px_rgba(168,85,247,0.5)] transition-all flex items-center justify-center gap-2 mt-2"
          >
            <span>{loading ? 'Tafadhali subiri...' : tab === 'login' ? 'INGIA' : 'JISAJILI BURE'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setTab((prev) => (prev === 'login' ? 'register' : 'login'))}
            className="w-full py-3 rounded-full border border-white/25 hover:border-cyan-400/50 bg-white/[0.03] hover:bg-white/[0.07] text-white text-xs sm:text-sm font-bold tracking-wide transition-colors"
          >
            {tab === 'login' ? 'JISAJILI BURE' : 'NINA AKAUNTI, INGIA'}
          </button>
        </form>
      </div>
    </div>
  );
}

interface DashboardPayload {
  purchases: Array<{ id: number; item_type: string; item_id: number; item_title: string; amount_tzs: number; created_at: string }>;
  subscriptions: Array<{ id: number; plan_name: string; plan_slug: string; status: string; expires_at: string }>;
  transactions: Transaction[];
  notifications: Array<{ id: number; title: string; message: string; is_read: number; created_at: string }>;
  bots: BotDeployment[];
}

export function UserDashboardView({
  user,
  quota,
  media = [],
  onNavigate,
  onPlayVideo,
  onOpenPremiumModal,
}: {
  user: User;
  quota: BotQuota | null;
  media?: MediaItem[];
  products?: DigitalProduct[];
  onNavigate: (page: PageId) => void;
  onPlayVideo?: (item: MediaItem) => void;
  onOpenPremiumModal?: (title?: string, posterUrl?: string) => void;
  onRefreshBootstrap?: () => Promise<void>;
  notify?: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [data, setData] = useState<DashboardPayload | null>(null);

  useEffect(() => {
    let active = true;
    void apiFetch<DashboardPayload>('/api/user/dashboard')
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.id, user.coins_balance, user.wallet_balance_tzs]);

  const firstName = (user.name || 'Mwanachama').split(' ')[0];
  const trendingMedia = media.filter((m) => m.is_trending === 1).slice(0, 8);
  const displayTrending = trendingMedia.length >= 4 ? trendingMedia : media.slice(0, 8);

  const categoryTiles: Array<{
    id: PageId;
    title: string;
    subtitle: string;
    gradient: string;
    icon: React.ReactNode;
    accentBadge?: string;
  }> = [
    {
      id: 'movies',
      title: 'MOVIE KALI',
      subtitle: 'ZILIZOTAFSIRIWA',
      gradient: 'from-violet-600 via-purple-600 to-indigo-700',
      icon: <Clapperboard className="w-7 h-7 sm:w-8 sm:h-8 text-white drop-shadow" />,
    },
    {
      id: 'videos',
      title: 'KATUNI &',
      subtitle: 'ANIMATION',
      gradient: 'from-teal-500 via-cyan-500 to-emerald-500',
      icon: <Rocket className="w-7 h-7 sm:w-8 sm:h-8 text-white drop-shadow" />,
    },
    {
      id: 'music',
      title: 'MUSIC',
      subtitle: 'BONGO & AFRO',
      gradient: 'from-pink-500 via-rose-500 to-fuchsia-600',
      icon: <Music className="w-7 h-7 sm:w-8 sm:h-8 text-white drop-shadow" />,
    },
    {
      id: 'comedy',
      title: 'COMEDY',
      subtitle: 'SKITS & REELS',
      gradient: 'from-amber-400 via-orange-500 to-orange-600',
      icon: <Laugh className="w-7 h-7 sm:w-8 sm:h-8 text-white drop-shadow" />,
    },
    {
      id: 'adult18',
      title: 'VIDEO ZONE',
      subtitle: '18+',
      gradient: 'from-red-600 via-rose-700 to-red-900',
      icon: <Lock className="w-7 h-7 sm:w-8 sm:h-8 text-white drop-shadow" />,
      accentBadge: '18+',
    },
    {
      id: 'channels',
      title: 'WAKUBWA',
      subtitle: 'CONNECTION',
      gradient: 'from-purple-600 via-indigo-600 to-blue-600',
      icon: <Network className="w-7 h-7 sm:w-8 sm:h-8 text-white drop-shadow" />,
    },
  ];

  const utilityCards: Array<{
    id: PageId;
    title: string;
    subtitle?: string;
    icon: React.ReactNode;
    accent: string;
  }> = [
    {
      id: 'store',
      title: 'DIGITAL SHOP',
      icon: <ShoppingBag className="w-5 h-5 text-white" />,
      accent: 'from-violet-600 to-indigo-600',
    },
    {
      id: 'profile',
      title: 'MY ACCOUNT',
      icon: <UserIcon className="w-5 h-5 text-sky-300" />,
      accent: 'from-sky-500/25 to-blue-600/20',
    },
    {
      id: 'services',
      title: 'SERVICES HUB',
      icon: <Settings className="w-5 h-5 text-violet-300" />,
      accent: 'from-purple-500/25 to-violet-600/20',
    },
    {
      id: 'wallet',
      title: 'WALLET',
      subtitle: `${user.coins_balance} coins`,
      icon: <Wallet className="w-5 h-5 text-amber-300" />,
      accent: 'from-amber-500/25 to-orange-500/20',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Greeting Header matching mockup */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Karibu, {firstName}
            </h1>
            <button
              type="button"
              onClick={() => onOpenPremiumModal?.()}
              className="bp-gold-badge px-2.5 py-1 rounded-lg text-[10px] sm:text-xs font-extrabold uppercase tracking-wider inline-flex items-center gap-1 hover:brightness-110 transition-all"
            >
              <Crown className="w-3.5 h-3.5 text-amber-300" />
              <span>{user.tier === 'VIP' ? 'VIP PREMIUM' : user.tier === 'PREMIUM' ? 'PREMIUM' : 'GET VIP'}</span>
            </button>
          </div>
          <p className="text-xs sm:text-sm text-slate-300">Uko tayari ku-enjoy leo?</p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('wallet')}
          className="px-3.5 py-2 rounded-xl bg-amber-400/15 border border-amber-400/35 hover:bg-amber-400/25 text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 tabular-nums transition-colors"
        >
          <Coins className="w-4 h-4" />
          <span>{user.coins_balance} Coins</span>
        </button>
      </div>

      {/* 6 Vivid Gradient Category Tiles (3x2 on tablet/desktop, 2x3 on narrow mobile) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        {categoryTiles.map((tile) => (
          <button
            key={tile.id}
            type="button"
            onClick={() => onNavigate(tile.id)}
            className={`bp-tile-shadow group relative overflow-hidden rounded-2xl bg-gradient-to-br ${tile.gradient} p-3.5 sm:p-4 min-h-[90px] sm:min-h-[104px] text-left flex items-center gap-3 hover:brightness-110 active:scale-[0.98] transition-all`}
          >
            {/* Subtle sheen accent circle */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-5 -bottom-6 w-20 h-20 rounded-full bg-white/15 blur-[2px]"
            />

            <div className="relative z-10 shrink-0">
              {tile.icon}
              {tile.accentBadge && (
                <span className="absolute -bottom-1.5 -right-2 px-1 py-0.5 rounded bg-red-950/90 border border-white/40 text-[9px] font-extrabold text-white leading-none">
                  {tile.accentBadge}
                </span>
              )}
            </div>

            <div className="relative z-10 min-w-0 flex-1">
              <p className="font-display text-sm sm:text-base font-extrabold text-white leading-tight drop-shadow truncate">
                {tile.title}
              </p>
              <p
                className={`font-semibold leading-tight mt-0.5 truncate ${
                  tile.accentBadge ? 'text-base sm:text-lg font-extrabold text-white' : 'text-[10px] sm:text-[11px] text-white/85 uppercase tracking-wide'
                }`}
              >
                {tile.subtitle}
              </p>
            </div>

            {tile.id === 'movies' && (
              <ChevronRight className="relative z-10 w-5 h-5 text-white/75 group-hover:translate-x-0.5 transition-transform shrink-0 hidden sm:block" />
            )}
          </button>
        ))}
      </div>

      {/* TRENDING LEO Row */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-base sm:text-lg font-extrabold text-white uppercase tracking-wide flex items-center gap-2">
            <Flame className="w-5 h-5 text-rose-500 fill-rose-500/30" />
            <span>Trending Leo</span>
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('movies')}
            className="text-xs font-semibold text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-0.5"
          >
            <span>See All</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {displayTrending.length === 0 ? (
          <div className="jamali-surface rounded-2xl p-6 text-center text-xs text-slate-400">
            Video mpya zitaonekana hapa hivi karibuni.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            {displayTrending.slice(0, 4).map((item, idx) => {
              const rating = (8.3 + ((idx * 3 + item.id) % 9) * 0.1).toFixed(1);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (onPlayVideo) onPlayVideo(item);
                    else onNavigate('movies');
                  }}
                  className="group relative aspect-[3/4] rounded-2xl overflow-hidden bg-slate-900 border border-white/10 hover:border-cyan-400/60 text-left shadow-lg transition-all"
                >
                  {item.poster_url ? (
                    <img
                      src={item.poster_url}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-violet-950 via-[#0b0d1f] to-slate-950 flex flex-col items-center justify-center p-3 text-center">
                      <Film className="w-8 h-8 text-violet-400 mb-2" />
                      <span className="text-xs font-bold text-white line-clamp-2">{item.title}</span>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
                  {item.access_level !== 'FREE' && (
                    <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-extrabold uppercase">
                      {item.access_level}
                    </span>
                  )}
                  <div className="absolute inset-x-0 bottom-0 p-2.5 flex items-end justify-between gap-2">
                    <p className="font-display text-xs sm:text-sm font-extrabold text-white line-clamp-2 leading-tight drop-shadow">
                      {item.title}
                    </p>
                    <span className="px-1.5 py-0.5 rounded bg-black/65 border border-white/15 text-[10px] font-bold text-amber-300 inline-flex items-center gap-0.5 shrink-0 tabular-nums">
                      <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                      <span>{rating}</span>
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Glowing Emerald WhatsApp Bot Deploy Banner */}
      <button
        type="button"
        onClick={() => onNavigate('bots')}
        className="w-full group relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-600 via-green-500 to-emerald-600 border border-emerald-300/60 p-4 sm:p-5 text-left flex items-center justify-between gap-4 shadow-[0_0_32px_rgba(16,185,129,0.3)] hover:brightness-110 active:scale-[0.99] transition-all"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <span className="w-11 h-11 rounded-2xl bg-white/18 border border-white/30 flex items-center justify-center shrink-0">
            <MessageCircle className="w-6 h-6 text-white fill-white/20" />
          </span>
          <div className="min-w-0">
            <p className="font-display text-sm sm:text-lg font-extrabold text-white uppercase tracking-wide truncate">
              Deploy Your WhatsApp Bot
            </p>
            <p className="text-xs font-semibold text-emerald-50/90 mt-0.5">
              24/7 Cloud Hosting · {quota ? quota.activeBots : data?.bots.length || 0} active · 10 Coins / deploy
            </p>
          </div>
        </div>
        <span className="w-9 h-9 rounded-full bg-white/18 border border-white/30 flex items-center justify-center shrink-0 group-hover:translate-x-1 transition-transform">
          <ChevronRight className="w-5 h-5 text-white" />
        </span>
      </button>

      {/* 4 Quick Utility Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {utilityCards.map((card) => (
          <button
            key={card.title}
            type="button"
            onClick={() => onNavigate(card.id)}
            className="jamali-surface rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-2 hover:border-cyan-400/50 transition-colors"
          >
            <span className={`w-10 h-10 rounded-xl bg-gradient-to-br ${card.accent} border border-white/15 flex items-center justify-center`}>
              {card.icon}
            </span>
            <div>
              <p className="text-[11px] font-bold text-white uppercase tracking-wider">{card.title}</p>
              {card.subtitle && (
                <p className="text-[11px] font-semibold text-amber-300 mt-0.5 tabular-nums inline-flex items-center gap-1">
                  <Coins className="w-3 h-3" />
                  <span>{card.subtitle}</span>
                </p>
              )}
            </div>
          </button>
        ))}
      </div>

      {/* Compact Active Subscriptions & Bots */}
      {((data?.subscriptions || []).length > 0 || (data?.bots || []).length > 0) && (
        <div className="jamali-surface rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Bot className="w-4 h-4 text-cyan-400" />
              <span>Active Subscriptions &amp; Bots</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('bots')}
              className="text-xs text-cyan-400 hover:text-cyan-300 font-semibold"
            >
              Manage Bots
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
            {data?.subscriptions.map((sub) => (
              <div key={sub.id} className="p-3 rounded-xl bg-white/5 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-white">{sub.plan_name}</p>
                  <p className="text-slate-400 tabular-nums">Expires: {sub.expires_at.slice(0, 10)}</p>
                </div>
                <span className="text-emerald-400 font-semibold uppercase">{sub.status}</span>
              </div>
            ))}
            {data?.bots.map((bot) => (
              <div key={bot.id} className="p-3 rounded-xl bg-white/5 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-white">{bot.bot_name}</p>
                  <p className="text-slate-400 uppercase text-[11px]">{bot.status}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('bots')}
                  className="text-cyan-400 hover:text-cyan-300 font-medium"
                >
                  Open
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function NotificationsView({
  user,
  onRefreshBootstrap,
  notify,
}: {
  user: User;
  onRefreshBootstrap: () => Promise<void>;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [notifications, setNotifications] = useState<DashboardPayload['notifications']>([]);
  const [loading, setLoading] = useState(true);
  const [selectedNotif, setSelectedNotif] = useState<DashboardPayload['notifications'][number] | null>(null);

  async function loadNotifications() {
    setLoading(true);
    try {
      const res = await apiFetch<DashboardPayload>('/api/user/dashboard');
      setNotifications(res.notifications || []);
    } catch {
      notify('error', 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadNotifications();
  }, [user.id]);

  async function openMessage(item: DashboardPayload['notifications'][number]) {
    const readItem = { ...item, is_read: 1 };
    setSelectedNotif(readItem);
    if (!item.is_read) {
      setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, is_read: 1 } : n)));
      try {
        await apiFetch(`/api/notifications/${item.id}/read`, { method: 'POST' });
        await onRefreshBootstrap();
      } catch {
        // ignore read sync error
      }
    }
  }

  async function markAllRead() {
    try {
      await apiFetch('/api/notifications/read', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
      await onRefreshBootstrap();
      notify('success', 'All notifications marked as read.');
    } catch {
      notify('error', 'Failed to update notifications.');
    }
  }

  if (selectedNotif) {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <button
          type="button"
          onClick={() => setSelectedNotif(null)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-white/15 hover:border-cyan-400/50 text-xs font-semibold text-slate-200 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Notifications</span>
        </button>

        <div className="jamali-surface-elevated rounded-2xl p-6 sm:p-8 space-y-4 border border-cyan-500/25">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center shrink-0">
                <MailOpen className="w-5 h-5 text-amber-300" />
              </div>
              <div>
                <p className="text-[11px] font-semibold text-cyan-400 uppercase">Notification Message</p>
                <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                  {selectedNotif.created_at.replace('T', ' ').slice(0, 16)}
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold uppercase">
              Read
            </span>
          </div>

          <div className="pt-3 border-t border-white/10 space-y-3">
            <h1 className="text-xl sm:text-2xl font-bold text-white">{selectedNotif.title}</h1>
            <p className="text-sm sm:text-base text-slate-200 leading-relaxed whitespace-pre-line">
              {selectedNotif.message}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-cyan-400 uppercase">INBOX &amp; ALERTS</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1 flex items-center gap-2.5">
            <Bell className="w-6 h-6 text-amber-300" />
            <span>Notifications</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Tap any notification message below to read the full update.
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void markAllRead()}
            className="px-4 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-300 text-xs font-bold"
          >
            Mark All Read ({unreadCount})
          </button>
        )}
      </div>

      {loading ? (
        <div className="space-y-3 animate-pulse">
          <div className="h-20 rounded-2xl bg-white/5" />
          <div className="h-20 rounded-2xl bg-white/5" />
        </div>
      ) : notifications.length === 0 ? (
        <div className="jamali-surface rounded-2xl p-10 text-center space-y-2">
          <Bell className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-base font-semibold text-white">No notifications yet</p>
          <p className="text-xs text-slate-400">Your account updates and alerts will appear here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => void openMessage(n)}
              className={`w-full text-left p-4 sm:p-5 rounded-2xl border transition-colors flex items-start justify-between gap-4 ${
                n.is_read
                  ? 'jamali-surface border-white/10 hover:border-cyan-400/40'
                  : 'bg-violet-500/12 border-violet-400/40 hover:border-cyan-400/60'
              }`}
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <span
                  className={`mt-1 w-2.5 h-2.5 rounded-full shrink-0 ${
                    n.is_read ? 'bg-slate-600' : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]'
                  }`}
                />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm sm:text-base font-bold text-white line-clamp-1">{n.title}</h2>
                    {!n.is_read && (
                      <span className="px-2 py-0.5 rounded bg-amber-400/20 text-amber-300 text-[10px] font-bold uppercase">
                        New
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 line-clamp-2">{n.message}</p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {n.created_at.replace('T', ' ').slice(0, 16)}
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-cyan-400 shrink-0 self-center">Open</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProfileView({
  user,
  onNavigate,
  onRefreshBootstrap,
  onLogout,
  notify,
}: {
  user: User;
  onNavigate: (page: PageId) => void;
  onRefreshBootstrap: () => Promise<void>;
  onLogout: () => Promise<void>;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [profileName, setProfileName] = useState(user.name);
  const [profilePhone, setProfilePhone] = useState(user.phone);
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setProfileName(user.name);
    setProfilePhone(user.phone);
  }, [user.id, user.name, user.phone]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          name: profileName,
          phone: profilePhone,
          newPassword: newPassword || undefined,
        }),
      });
      setNewPassword('');
      await onRefreshBootstrap();
      notify('success', 'Profile and account settings saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save profile');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-violet-600 via-cyan-500 to-amber-400 p-[2px]">
            <div className="w-full h-full rounded-[14px] bg-[#0b0c18] flex items-center justify-center">
              <UserIcon className="w-6 h-6 text-amber-300" />
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold text-cyan-400">MEMBER PROFILE</p>
            <h1 className="text-2xl sm:text-3xl font-bold text-white">{user.name}</h1>
            <p className="text-xs text-slate-400">
              {user.email} · <span className="text-amber-300 font-semibold">{user.tier}</span>
            </p>
          </div>
        </div>

        <button
          onClick={() => void onLogout()}
          className="px-4 py-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-semibold inline-flex items-center gap-2"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>

      {/* Coins & Wallet Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="jamali-surface-elevated rounded-2xl p-6 flex items-center justify-between gap-4 border border-amber-400/25">
          <div>
            <p className="text-xs text-amber-300 font-medium">Available Coins</p>
            <p className="text-3xl font-bold text-white mt-1 tabular-nums">{user.coins_balance} Coins</p>
            <p className="text-xs text-slate-400 mt-1">Deploy 1 Bot = 10 Coins (TZS 1,000)</p>
          </div>
          <button
            onClick={() => onNavigate('wallet')}
            className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
          >
            <Coins className="w-4 h-4" />
            <span>Buy Coins</span>
          </button>
        </div>

        <div className="jamali-surface rounded-2xl p-6 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs text-slate-400">Wallet Balance (TZS)</p>
            <p className="text-3xl font-bold text-white mt-1 tabular-nums">
              {formatTzs(user.wallet_balance_tzs)}
            </p>
            <p className="text-xs text-slate-400 mt-1">Service Credits: {user.service_credits}</p>
          </div>
          <button
            onClick={() => onNavigate('wallet')}
            className="px-4 py-2.5 rounded-xl border border-cyan-400/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
          >
            <Wallet className="w-4 h-4" />
            <span>Wallet</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={saveProfile} className="lg:col-span-7 jamali-surface rounded-2xl p-6 space-y-4">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-violet-400" />
            <span>Account Settings</span>
          </h2>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Display Name</label>
            <input
              type="text"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Mobile Money Phone</label>
            <input
              type="tel"
              value={profilePhone}
              onChange={(e) => setProfilePhone(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">New Password (optional)</label>
            <input
              type="password"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Leave blank to keep current"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold"
          >
            {saving ? 'Saving...' : 'Save Account Settings'}
          </button>
        </form>

        <div className="lg:col-span-5 jamali-surface rounded-2xl p-6 space-y-4">
          <h2 className="text-lg font-bold text-white">Account Shortcuts</h2>
          <div className="space-y-2.5 text-xs">
            <button
              onClick={() => onNavigate('transactions')}
              className="w-full px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-left text-slate-200 font-medium flex items-center justify-between"
            >
              <span>Transaction History &amp; Receipts</span>
              <span className="text-cyan-400">Open</span>
            </button>
            <button
              onClick={() => onNavigate('pricing')}
              className="w-full px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-left text-slate-200 font-medium flex items-center justify-between"
            >
              <span>Premium &amp; VIP Upgrades</span>
              <span className="text-amber-300">Explore</span>
            </button>
            <button
              onClick={() => onNavigate('contact')}
              className="w-full px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-left text-slate-200 font-medium flex items-center justify-between"
            >
              <span>Support &amp; Help Center</span>
              <span className="text-cyan-400">Contact</span>
            </button>
            <div className="grid grid-cols-3 gap-2 pt-2">
              <button
                onClick={() => onNavigate('about')}
                className="py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white"
              >
                About
              </button>
              <button
                onClick={() => onNavigate('terms')}
                className="py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white"
              >
                Terms
              </button>
              <button
                onClick={() => onNavigate('privacy')}
                className="py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white"
              >
                Privacy
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ChannelsView({
  channels,
  announcements,
}: {
  channels: ChannelItem[];
  announcements: Announcement[];
}) {
  return (
    <div className="space-y-10">
      <div>
        <p className="text-xs font-medium text-cyan-400">COMMUNITY &amp; UPDATES</p>
        <h1 className="text-3xl font-bold text-white mt-1">BongoPlayApp Channels &amp; Announcements</h1>
        <p className="text-sm text-slate-400 mt-1">
          Join official WhatsApp &amp; Telegram communities for releases, coupons, and bot deployment help.
        </p>
      </div>

      {/* 2-Column Tall Poster Channel Cards */}
      <div className="grid grid-cols-2 gap-4 sm:gap-6">
        {channels.map((ch) => (
          <a
            key={ch.id}
            href={ch.url}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex flex-col"
          >
            {/* Full-fitting Tall Poster Container */}
            <div className="relative aspect-[2/3] w-full rounded-2xl overflow-hidden bg-slate-950 border border-white/10 group-hover:border-cyan-400/60 shadow-lg transition-all">
              {ch.image_url ? (
                <img
                  src={ch.image_url}
                  alt={ch.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#0e152b] via-[#0b0c1a] to-[#1a1333] flex flex-col items-center justify-center p-4 text-center">
                  <MessageCircle className="w-12 h-12 text-cyan-400 mb-2" />
                  <span className="text-sm font-bold text-white">{ch.name}</span>
                </div>
              )}
            </div>

            {/* Channel Title, Caption & Join Button Outside Below Poster */}
            <div className="pt-2.5 px-1 flex-1 flex flex-col justify-between space-y-2.5">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase text-cyan-400 truncate">
                  {ch.platform} · {ch.member_count}
                </p>
                <h3 className="text-sm sm:text-base font-bold text-white line-clamp-1 group-hover:text-amber-300 transition-colors">
                  {ch.name}
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400 line-clamp-2 leading-relaxed">
                  {ch.description}
                </p>
              </div>

              <span className="w-full py-2.5 rounded-xl bg-cyan-500/15 group-hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors">
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Join Channel</span>
                <ExternalLink className="w-3 h-3" />
              </span>
            </div>
          </a>
        ))}
      </div>

      <section className="space-y-4">
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Megaphone className="w-5 h-5 text-amber-300" />
          <span>Latest Announcements &amp; Promotions</span>
        </h2>
        <div className="space-y-3">
          {announcements.map((a) => (
            <div key={a.id} className="jamali-surface rounded-xl p-5 space-y-1.5">
              <p className="text-xs text-cyan-400 font-medium">
                {a.category} · {a.created_at.slice(0, 10)}
              </p>
              <h3 className="text-base font-semibold text-white">{a.title}</h3>
              <p className="text-sm text-slate-300 leading-relaxed">{a.body}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function StaticPagesView({
  page,
  settings,
  notify,
}: {
  page: 'contact' | 'about' | 'terms' | 'privacy';
  settings: Record<string, string>;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);

  async function submitContact(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/contact', {
        method: 'POST',
        body: JSON.stringify({ name, email, subject, message }),
      });
      setSent(true);
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
      notify('success', 'Inquiry sent to BongoPlayApp support.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to send message');
    }
  }

  if (page === 'contact') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-5 space-y-4">
          <p className="text-xs font-medium text-cyan-400">SUPPORT &amp; PARTNERSHIPS</p>
          <h1 className="text-3xl font-bold text-white">Contact BongoPlayApp</h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            Need help with Heroku bot deployments, Coins top-ups, or mobile money verification? Send our team a direct message.
          </p>
          <div className="jamali-surface rounded-xl p-5 space-y-3 text-xs">
            <p className="text-slate-300 flex items-center gap-2">
              <Mail className="w-4 h-4 text-cyan-400" />
              <span>{settings.contact_email || 'support@bongoplayapp.com'}</span>
            </p>
            <a
              href={settings.support_whatsapp_url || 'https://wa.me/255798172655'}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 inline-flex items-center gap-2 font-medium"
            >
              <MessageCircle className="w-4 h-4 text-emerald-400" />
              <span>WhatsApp Support</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <a
              href={settings.official_channel_url || 'https://whatsapp.com/channel/0029Vb8cgKp1iUxiGTv9fU0v'}
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan-300 hover:text-cyan-200 flex items-center gap-2 font-medium"
            >
              <Megaphone className="w-4 h-4 text-cyan-400" />
              <span>Official BongoPlayApp WhatsApp Channel</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <form onSubmit={submitContact} className="lg:col-span-7 jamali-surface rounded-2xl p-6 space-y-4">
          {sent ? (
            <div className="py-10 text-center space-y-3">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
              <h2 className="text-xl font-bold text-white">Message Received</h2>
              <p className="text-sm text-slate-300">Our support team will reply via email shortly.</p>
              <button
                type="button"
                onClick={() => setSent(false)}
                className="px-4 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold"
              >
                Send Another Message
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your Name"
                  className="px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
                />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Your Email"
                  className="px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
                />
              </div>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject (e.g. Bot Deployment / Coins Top-Up)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
              />
              <textarea
                rows={5}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe how we can assist..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
              />
              <button
                type="submit"
                className="px-6 py-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
                <span>Send Message</span>
              </button>
            </>
          )}
        </form>
      </div>
    );
  }

  if (page === 'about') {
    return (
      <div className="max-w-3xl space-y-6 jamali-surface rounded-2xl p-8">
        <p className="text-xs font-medium text-cyan-400">ABOUT BONGOPLAYAPP</p>
        <h1 className="text-3xl font-bold text-white">One Platform. Unlimited Digital Experience.</h1>
        <p className="text-sm text-slate-300 leading-relaxed">
          BongoPlayApp unites East African digital entertainment, authorized creator resources, Coins &amp; Tanzanian mobile money payments, and isolated Heroku WhatsApp bot hosting inside one unified platform.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div className="p-4 rounded-xl bg-white/5">
            <h3 className="text-sm font-semibold text-white">Native Cinema &amp; Live TV</h3>
            <p className="text-xs text-slate-400 mt-1">
              Every movie, Live TV feed, audio release, and digital kit streams cleanly inside our built-in player.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-white/5">
            <h3 className="text-sm font-semibold text-white">Isolated Bot Execution</h3>
            <p className="text-xs text-slate-400 mt-1">
              Customer Node.js bots run inside isolated Heroku containers (10 Coins/bot) with encrypted config variables.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (page === 'terms') {
    return (
      <div className="max-w-3xl space-y-4 jamali-surface rounded-2xl p-8 text-sm text-slate-300 leading-relaxed">
        <h1 className="text-2xl font-bold text-white">Terms and Conditions</h1>
        <p>1. Acceptable Use: Users may only deploy lawful, authorized Node.js automation bots and must respect WhatsApp and Heroku terms of service.</p>
        <p>2. Coins &amp; Bot Deployment: 1 Coin equals TZS 100. Each WhatsApp Bot deployment deducts 10 Coins (TZS 1,000).</p>
        <p>3. Automatic Payments: Mobile money deposits, Coin top-ups, and direct orders are processed automatically through HarakaPay USSD push and activated upon confirmation.</p>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-4 jamali-surface rounded-2xl p-8 text-sm text-slate-300 leading-relaxed">
      <div className="flex items-center gap-2 text-cyan-400">
        <Shield className="w-5 h-5" />
        <h1 className="text-2xl font-bold text-white">Privacy Policy</h1>
      </div>
      <p>1. Data Encryption: User passwords are hashed with salted scrypt, and bot environment variables plus Heroku API credentials are encrypted with AES-256-GCM at rest.</p>
      <p>2. Minimal Collection: We store only account details, transaction records, and deployment metadata required to operate your services.</p>
      <p>3. Security: Session tokens are kept securely in memory and never exposed in client storage.</p>
    </div>
  );
}
