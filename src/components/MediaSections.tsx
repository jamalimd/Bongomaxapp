import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Bot,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clapperboard,
  Coins,
  Crown,
  Download,
  Eye,
  Film,
  Flame,
  Heart,
  Image as ImageIcon,
  Laugh,
  Lock,
  Maximize,
  MessageCircle,
  Minimize,
  Music,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  RotateCcw,
  RotateCw,
  Search,
  Send,
  Share2,
  ShieldAlert,
  ShoppingBag,
  ThumbsUp,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch, formatDuration, getAuthToken } from '../lib/api.ts';
import type {
  Advertisement,
  Announcement,
  DigitalProduct,
  MediaItem,
  PageId,
  User,
} from '../types.ts';

export function extractYouTubeId(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const m =
    rawUrl.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/) ||
    rawUrl.match(/youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/) ||
    rawUrl.match(/youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/) ||
    rawUrl.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  return m?.[1] || null;
}

export function extractDriveId(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const m =
    rawUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/) ||
    rawUrl.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/) ||
    rawUrl.match(/drive\.usercontent\.google\.com\/download\?id=([a-zA-Z0-9_-]+)/) ||
    rawUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  return m?.[1] || null;
}

export function MediaPoster({
  src,
  alt,
  className = '',
  kind = 'movie',
}: {
  src: string;
  alt: string;
  className?: string;
  kind?: 'movie' | 'music' | 'comedy' | 'video' | 'adult18' | 'store';
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#141530] via-[#0b0c1a] to-[#1f1229] text-slate-300 ${className}`}
      >
        {kind === 'music' ? (
          <Music className="w-9 h-9 text-cyan-400/80 mb-2" />
        ) : kind === 'comedy' ? (
          <Laugh className="w-9 h-9 text-amber-400/80 mb-2" />
        ) : kind === 'adult18' ? (
          <Flame className="w-9 h-9 text-rose-400/80 mb-2" />
        ) : kind === 'store' ? (
          <ShoppingBag className="w-9 h-9 text-violet-400/80 mb-2" />
        ) : (
          <Film className="w-9 h-9 text-violet-400/80 mb-2" />
        )}
        <span className="text-xs font-medium text-slate-300 px-3 text-center line-clamp-2">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function canUserAccess(user: User | null, required: string): boolean {
  if (required === 'FREE') return true;
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'super_admin') return true;
  if (required === 'PREMIUM') return user.tier === 'PREMIUM' || user.tier === 'VIP';
  if (required === 'VIP') return user.tier === 'VIP';
  return false;
}

function isSafeClientHttpUrl(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function triggerAuthorizedMediaDownload(
  item: MediaItem,
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void,
): Promise<void> {
  try {
    const token = getAuthToken();
    const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
    const res = await fetch(`/api/media/download/${item.id}`, { headers });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({ error: 'Download blocked' }));
      throw new Error(errData.error || 'Download failed');
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('application/json')) {
      const data = (await res.json()) as { redirectUrl?: string };
      if (isSafeClientHttpUrl(data.redirectUrl)) {
        const a = document.createElement('a');
        a.href = data.redirectUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        notify('success', `Opening download for "${item.title}".`);
        return;
      }
      throw new Error('Download link unavailable');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = item.type === 'music' ? `${item.slug}.mp3` : `${item.slug}.mp4`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify('success', `Downloading "${item.title}".`);
  } catch (err) {
    notify('error', err instanceof Error ? err.message : 'Unable to download media.');
  }
}

export function HomeView({
  user,
  advertisements,
  onNavigate,
  onRequireAuth,
}: {
  user: User | null;
  media: MediaItem[];
  products: DigitalProduct[];
  announcements: Announcement[];
  advertisements: Advertisement[];
  onNavigate: (page: PageId) => void;
  onPlayVideo: (item: MediaItem) => void;
  onPlayAudio: (item: MediaItem) => void;
  onRequireAuth?: () => void;
}) {
  const featuredAd = advertisements[0];

  const handleAction = (targetPage: PageId) => {
    if (!user && onRequireAuth) {
      onRequireAuth();
      return;
    }
    onNavigate(targetPage);
  };

  const showcaseFeatures = [
    {
      title: 'Movies & Live TV',
      subtitle: 'Stream & Download',
      desc: 'Watch full cinema films, Live TV channels, and fast video playback.',
      icon: <Film className="w-5 h-5 text-violet-300" />,
      page: 'movies' as PageId,
    },
    {
      title: 'Music Library',
      subtitle: 'Listen & Watch',
      desc: 'Stream Bongo Flava, Afrobeat, and official music releases anytime.',
      icon: <Music className="w-5 h-5 text-cyan-300" />,
      page: 'music' as PageId,
    },
    {
      title: 'Comedy Reels & Videos',
      subtitle: 'Laugh Non-Stop',
      desc: 'Swipe through full-screen funny comedy reels and trending clips.',
      icon: <Laugh className="w-5 h-5 text-amber-300" />,
      page: 'comedy' as PageId,
    },
    {
      title: '18+ Video',
      subtitle: 'Age-Verified 18+',
      desc: 'Restricted mature video hub exclusively inside your member dashboard.',
      icon: <Flame className="w-5 h-5 text-rose-400" />,
      page: 'adult18' as PageId,
    },
    {
      title: 'Bot Deployment',
      subtitle: 'Deploy Your Bot (10 Coins)',
      desc: 'Configure and launch automated WhatsApp bots easily using Coins.',
      icon: <Bot className="w-5 h-5 text-emerald-400" />,
      page: 'bots' as PageId,
    },
    {
      title: 'Digital Store & 4K Wallpapers',
      subtitle: 'Apps, Files & HD',
      desc: 'Download verified apps, kits, tutorials, and 4K/HD wallpapers.',
      icon: <ImageIcon className="w-5 h-5 text-cyan-300" />,
      page: 'services' as PageId,
    },
    {
      title: 'Channels & Community',
      subtitle: 'Join & Follow',
      desc: 'Connect directly to official WhatsApp & community channels.',
      icon: <MessageCircle className="w-5 h-5 text-sky-300" />,
      page: 'services' as PageId,
    },
    {
      title: 'Coins & Mobile Money',
      subtitle: '1 Coin = TZS 100',
      desc: 'Top up 5 to 200 Coins automatically via HarakaPay USSD Push.',
      icon: <Coins className="w-5 h-5 text-amber-300" />,
      page: 'services' as PageId,
    },
  ];

  return (
    <div className="space-y-10">
      {/* Hero Split Showcase */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-between jamali-surface rounded-2xl p-6 sm:p-8">
          <div className="space-y-4">
            <p className="text-xs font-semibold tracking-wider text-amber-300 uppercase">
              BONGOPLAYAPP DIGITAL PLATFORM
            </p>
            <h1 className="jamali-headline text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.1]">
              One Platform. Unlimited Digital Experience.
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl">
              Stream movies &amp; Live TV, listen to music, swipe comedy reels, watch 18+ mature videos, download apps &amp; 4K wallpapers, and deploy WhatsApp bots with Coins — all from one account.
            </p>
          </div>

          <div className="pt-8 flex flex-wrap items-center gap-3">
            <button
              onClick={() => handleAction('dashboard')}
              className="px-6 py-3.5 rounded-xl bg-gradient-to-r from-amber-400 via-amber-500 to-violet-600 hover:brightness-110 text-slate-950 text-sm font-bold transition-all whitespace-nowrap shrink-0 flex items-center gap-2 shadow-lg shadow-amber-500/20"
            >
              <Crown className="w-4 h-4" />
              <span>Start Now — Create Account</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 jamali-surface rounded-2xl overflow-hidden relative min-h-[280px] sm:min-h-[340px]">
          <MediaPoster
            src="/assets/aistudio/IMG-20261217-WA0066_e4e97d88.jpg"
            alt="BongoPlayApp Platform Showcase"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#070710]/90 via-transparent to-transparent flex flex-col justify-end p-5 sm:p-6">
            <p className="text-xs text-amber-300 font-semibold">
              Watch · Download · Enjoy Anywhere, Anytime!
            </p>
            <h2 className="text-lg sm:text-xl font-bold text-white mt-1">
              Create your free account to unlock the member dashboard &amp; services
            </h2>
          </div>
        </div>
      </section>

      {/* Public Feature Cards (Only shown BEFORE user registers/signs in) */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-cyan-400 uppercase">Inside BongoPlayApp</p>
            <h2 className="text-xl sm:text-2xl font-bold text-white mt-0.5">
              Everything Available Once You Sign Up
            </h2>
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {showcaseFeatures.map((feat) => (
            <button
              key={feat.title}
              onClick={() => handleAction(feat.page)}
              className="text-left jamali-surface rounded-2xl p-4 sm:p-5 hover:border-cyan-400/50 transition-colors group space-y-2.5"
            >
              <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center">
                {feat.icon}
              </div>
              <div>
                <p className="text-[11px] font-semibold text-cyan-400">{feat.subtitle}</p>
                <h3 className="text-sm sm:text-base font-bold text-white group-hover:text-amber-300 transition-colors mt-0.5">
                  {feat.title}
                </h3>
                <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                  {feat.desc}
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Featured Advertisement / Matangazo Banner */}
      {featuredAd && (
        <section className="jamali-surface-elevated rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 border border-amber-400/20">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-xs font-semibold text-amber-300 tracking-wide">
              MATANGAZO · FEATURED CHANNEL &amp; UPDATES
            </p>
            <h2 className="text-xl sm:text-2xl font-bold text-white">{featuredAd.title}</h2>
            <p className="text-sm text-slate-300 leading-relaxed">{featuredAd.subtitle}</p>
          </div>
          {isSafeClientHttpUrl(featuredAd.external_url) ? (
            <a
              href={featuredAd.external_url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2"
            >
              <span>{featuredAd.cta_label || 'Open Link'}</span>
              <ArrowRight className="w-4 h-4" />
            </a>
          ) : (
            <button
              onClick={() => handleAction(featuredAd.target_view || 'channels')}
              className="px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2"
            >
              <span>{featuredAd.cta_label || 'Explore'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </section>
      )}
    </div>
  );
}

/**
 * Shared Tall Full-Poster Card (2 cards/row) with ZERO text/overlays stamped on the poster.
 * All titles, captions, metadata & action buttons appear cleanly OUTSIDE below the poster.
 */
function TallPosterCard({
  item,
  allowed,
  onSelect,
  onDownload,
}: {
  item: MediaItem;
  allowed: boolean;
  onSelect: () => void;
  onDownload?: () => void;
}) {
  const isLive = item.stream_url.includes('.m3u8') || item.category === 'Live TV';
  return (
    <div
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className="group cursor-pointer flex flex-col"
    >
      {/* Pure, Tall Full-Poster Container (zero text/overlays obscuring poster) */}
      <div className="relative aspect-[2/3] w-full rounded-2xl overflow-hidden bg-slate-950 border border-white/10 group-hover:border-cyan-400/60 shadow-lg transition-all">
        <MediaPoster
          src={item.poster_url}
          alt={item.title}
          kind={item.type}
          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
        />
        {!allowed && (
          <span className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-black/75 border border-amber-400/50 text-amber-300 flex items-center justify-center">
            <Lock className="w-3.5 h-3.5" />
          </span>
        )}
      </div>

      {/* Caption & Details Completely OUTSIDE Below the Poster Card */}
      <div className="pt-2.5 px-1 space-y-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm sm:text-base font-bold text-white line-clamp-1 group-hover:text-amber-300 transition-colors">
            {item.title}
          </h3>
          {Boolean(item.downloadable) && onDownload && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDownload();
              }}
              title="Download"
              className="p-1 rounded-lg border border-white/10 hover:border-cyan-400/50 text-cyan-300 transition-colors shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <p className="text-[11px] sm:text-xs text-slate-400 line-clamp-1">
          {isLive ? (
            <span className="text-rose-400 font-semibold">LIVE · </span>
          ) : null}
          <span>{item.genre || item.category}</span>
          {item.duration_sec > 0 && <span> · {formatDuration(item.duration_sec)}</span>}
        </p>

        <p className="text-[11px] text-slate-500 line-clamp-1">
          {item.artist_or_director} · {item.views_count.toLocaleString()} views
        </p>
      </div>
    </div>
  );
}

export function MediaCatalogView({
  sectionType,
  user,
  media,
  onNavigate,
  onPlayVideo,
  onPlayAudio,
  onOpenPremiumModal,
  notify,
}: {
  sectionType: 'movie' | 'music' | 'comedy' | 'video' | 'adult18';
  user: User | null;
  media: MediaItem[];
  onNavigate: (page: PageId) => void;
  onPlayVideo: (item: MediaItem) => void;
  onPlayAudio: (item: MediaItem) => void;
  onOpenPremiumModal?: (title?: string, posterUrl?: string) => void;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [accessFilter, setAccessFilter] = useState<'ALL' | 'FREE' | 'PREMIUM' | 'VIP'>('ALL');
  const [ageVerified, setAgeVerified] = useState(false);

  const items = useMemo(() => media.filter((m) => m.type === sectionType), [media, sectionType]);
  const categories = useMemo(
    () => ['All', ...Array.from(new Set(items.map((i) => i.category)))],
    [items],
  );

  const filtered = useMemo(() => {
    return items.filter((item) => {
      const matchesCat = selectedCategory === 'All' || item.category === selectedCategory;
      const matchesAccess = accessFilter === 'ALL' || item.access_level === accessFilter;
      const q = query.trim().toLowerCase();
      const matchesQ =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.genre.toLowerCase().includes(q) ||
        item.artist_or_director.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q);
      return matchesCat && matchesAccess && matchesQ;
    });
  }, [items, selectedCategory, accessFilter, query]);

  const headings: Record<typeof sectionType, { title: string; sub: string }> = {
    movie: {
      title: 'Movies & Live TV',
      sub: 'Tap any poster to watch in full HD with related videos below.',
    },
    music: {
      title: 'Music Library',
      sub: 'Official music videos and audio releases ready to stream.',
    },
    comedy: {
      title: 'Comedy & Stand-Up',
      sub: 'Original comedy specials, skits, and funny clips.',
    },
    video: {
      title: 'Trending Videos',
      sub: 'Live concerts, tech highlights, and creator entertainment.',
    },
    adult18: {
      title: '18+ Mature Video Hub',
      sub: 'Restricted age-verified entertainment for members 18 years and older.',
    },
  };

  if (sectionType === 'adult18' && !ageVerified) {
    return (
      <div className="max-w-lg mx-auto my-8 jamali-surface-elevated rounded-2xl p-6 sm:p-8 text-center space-y-5 border border-rose-500/30">
        <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-7 h-7 text-rose-400" />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-rose-400">Age Restricted (18+)</p>
          <h1 className="text-2xl font-bold text-white">Mature Content Verification</h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            This section contains mature 18+ video entertainment intended strictly for adults aged 18 and above. Confirm your age to continue.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button
            onClick={() => setAgeVerified(true)}
            className="flex-1 py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-colors"
          >
            I am 18+ — Enter
          </button>
          <button
            onClick={() => onNavigate('movies')}
            className="flex-1 py-3 px-4 rounded-xl border border-white/15 hover:border-white/30 text-slate-200 text-xs font-semibold"
          >
            Go to Movies
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white">{headings[sectionType].title}</h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">{headings[sectionType].sub}</p>
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${sectionType === 'adult18' ? '18+ videos' : sectionType}...`}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
        </div>
      </div>

      {/* Category & Access Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedCategory === cat
                  ? 'bg-violet-600 text-white'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-white/5 border border-white/10">
          {(['ALL', 'FREE', 'PREMIUM', 'VIP'] as const).map((tier) => (
            <button
              key={tier}
              onClick={() => setAccessFilter(tier)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                accessFilter === tier ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              {tier}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="jamali-surface rounded-2xl p-10 text-center space-y-3">
          <Tv className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-base font-semibold text-white">No matching titles yet</p>
          <p className="text-xs text-slate-400">
            {items.length === 0
              ? 'New titles published by Admin will appear here automatically.'
              : 'Try clearing your search or switching category filters.'}
          </p>
        </div>
      ) : (
        /* Tall Full-Poster Grid: 2 Cards Per Row scrolling downwards */
        <div className="grid grid-cols-2 gap-4 sm:gap-6">
          {filtered.map((item) => {
            const allowed = canUserAccess(user, item.access_level);
            return (
              <TallPosterCard
                key={item.id}
                item={item}
                allowed={allowed}
                onSelect={() => {
                  if (!allowed) {
                    if (onOpenPremiumModal) {
                      onOpenPremiumModal(item.title, item.poster_url);
                    } else {
                      onNavigate('pricing');
                    }
                    return;
                  }
                  if (item.type === 'music' && !extractYouTubeId(item.stream_url)) {
                    onPlayAudio(item);
                  } else {
                    onPlayVideo(item);
                  }
                }}
                onDownload={() => {
                  if (!allowed) {
                    if (onOpenPremiumModal) {
                      onOpenPremiumModal(item.title, item.poster_url);
                    } else {
                      onNavigate('pricing');
                    }
                  } else {
                    void triggerAuthorizedMediaDownload(item, notify);
                  }
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Pure TikTok-Style Full-Phone Vertical Scrolling Comedy Reels View
 * Opens directly into scrollable reels feed across all 30 comedy videos.
 */
export function ComedyReelsView({
  media,
  onExit,
  notify,
}: {
  user?: User | null;
  media: MediaItem[];
  onNavigate?: (page: PageId) => void;
  onPlayVideo?: (item: MediaItem) => void;
  onExit?: () => void;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [likedIds, setLikedIds] = useState<number[]>([]);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);

  const comedyItems = useMemo(() => media.filter((m) => m.type === 'comedy'), [media]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    if (comedyItems.length === 0) return;

    const root = feedRef.current;
    if (!root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idx = Number((entry.target as HTMLElement).dataset.reelIndex);
            if (Number.isInteger(idx)) {
              setActiveIndex(idx);
            }
          }
        }
      },
      { root, threshold: [0.6] },
    );

    slideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [comedyItems.length]);

  function scrollToReel(idx: number) {
    const bounded = Math.max(0, Math.min(comedyItems.length - 1, idx));
    const el = slideRefs.current[bounded];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function toggleLike(id: number) {
    setLikedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  if (comedyItems.length === 0) {
    return (
      <div className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center p-6 text-center space-y-4">
        <Laugh className="w-10 h-10 text-amber-300" />
        <p className="text-base text-white font-semibold">Hakuna video za comedy kwa sasa.</p>
        {onExit && (
          <button
            type="button"
            onClick={onExit}
            className="px-5 py-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Rudi Nyuma</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black w-screen h-[100dvh] overflow-hidden select-none">
      {/* Floating TikTok Top Overlay Bar */}
      <div className="pointer-events-none fixed top-0 inset-x-0 z-30 flex items-center justify-between px-4 pt-4 pb-8 bg-gradient-to-b from-black/70 via-black/30 to-transparent">
        <button
          type="button"
          onClick={() => onExit?.()}
          className="pointer-events-auto px-3.5 py-2 rounded-full bg-black/55 hover:bg-black/80 border border-white/20 backdrop-blur-md text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          aria-label="Toka kwenye Comedy"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Rudi</span>
        </button>

        <div className="flex items-center gap-2 text-sm font-bold text-white drop-shadow">
          <span className="text-white/60 text-xs">Comedy</span>
          <span className="w-1 h-1 rounded-full bg-white/40" />
          <span className="border-b-2 border-white pb-0.5">Kwa Ajili Yako</span>
        </div>

        <span className="px-3 py-1 rounded-full bg-black/50 border border-white/15 text-[11px] font-semibold text-amber-300 tabular-nums backdrop-blur-md">
          {activeIndex + 1}/{comedyItems.length}
        </span>
      </div>

      {/* True Full-Viewport Vertical Snap Scroll Feed */}
      <div
        ref={feedRef}
        className="w-full h-[100dvh] overflow-y-scroll snap-y snap-mandatory bg-black"
        style={{ scrollbarWidth: 'none' }}
      >
        {comedyItems.map((item, idx) => {
          const ytId = extractYouTubeId(item.stream_url);
          const isActive = idx === activeIndex;
          const isLiked = likedIds.includes(item.id);

          return (
            <div
              key={item.id}
              data-reel-index={idx}
              ref={(el) => {
                slideRefs.current[idx] = el;
              }}
              className="relative w-full h-[100dvh] snap-start snap-always bg-black flex items-center justify-center overflow-hidden"
            >
              {/* Soft Blurred Background on wide desktop viewports */}
              {item.poster_url && (
                <img
                  src={item.poster_url}
                  alt=""
                  aria-hidden="true"
                  className="hidden md:block absolute inset-0 w-full h-full object-cover blur-3xl opacity-30 scale-110 pointer-events-none"
                />
              )}

              {/* Full-Screen Reel Player */}
              <div className="relative z-10 w-full h-full md:w-auto md:max-w-[56.25dvh] md:aspect-[9/16] bg-black flex items-center justify-center overflow-hidden md:shadow-2xl">
                {isActive && ytId ? (
                  <iframe
                    src={`https://www.youtube.com/embed/${ytId}?autoplay=1&playsinline=1&loop=1&playlist=${ytId}&controls=1&rel=0&modestbranding=1`}
                    title={item.title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="w-full h-full border-0"
                  />
                ) : isActive && item.stream_url ? (
                  <video
                    src={item.stream_url.startsWith('/api/') ? item.stream_url : `/api/media/stream-proxy/${item.id}`}
                    poster={item.poster_url || undefined}
                    autoPlay
                    loop
                    playsInline
                    controls
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="relative w-full h-full cursor-pointer" onClick={() => scrollToReel(idx)}>
                    <MediaPoster
                      src={item.poster_url}
                      alt={item.title}
                      kind="comedy"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                      <div className="w-16 h-16 rounded-full bg-white/20 backdrop-blur-md border border-white/30 text-white flex items-center justify-center shadow-xl">
                        <Play className="w-7 h-7 fill-current ml-0.5" />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* TikTok-style Right Floating Action Rail */}
              <div className="absolute right-3 md:right-8 bottom-20 md:bottom-24 z-20 flex flex-col items-center gap-4">
                <button
                  type="button"
                  onClick={() => toggleLike(item.id)}
                  className="flex flex-col items-center gap-1 text-white"
                  aria-label="Like reel"
                >
                  <span
                    className={`w-12 h-12 rounded-full backdrop-blur-md flex items-center justify-center border transition-transform active:scale-90 ${
                      isLiked
                        ? 'bg-rose-500 border-rose-400 text-white shadow-lg shadow-rose-500/40'
                        : 'bg-black/50 border-white/25 text-white hover:bg-black/75'
                    }`}
                  >
                    <Heart className={`w-6 h-6 ${isLiked ? 'fill-current' : ''}`} />
                  </span>
                  <span className="text-[11px] font-bold drop-shadow tabular-nums">
                    {(item.views_count + (isLiked ? 1 : 0)).toLocaleString()}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (navigator.clipboard) {
                      void navigator.clipboard.writeText(window.location.href);
                    }
                    notify('info', `Umeshiriki "${item.title}"!`);
                  }}
                  className="flex flex-col items-center gap-1 text-white"
                  aria-label="Share reel"
                >
                  <span className="w-12 h-12 rounded-full bg-black/50 border border-white/25 backdrop-blur-md flex items-center justify-center hover:bg-black/75 transition-transform active:scale-90">
                    <Share2 className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-semibold drop-shadow">Share</span>
                </button>

                <button
                  type="button"
                  onClick={() => scrollToReel(idx - 1)}
                  disabled={idx === 0}
                  className="w-10 h-10 rounded-full bg-black/50 border border-white/20 backdrop-blur-md text-white flex items-center justify-center disabled:opacity-30 hover:bg-black/75"
                  aria-label="Previous reel"
                >
                  <ChevronUp className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollToReel(idx + 1)}
                  disabled={idx === comedyItems.length - 1}
                  className="w-10 h-10 rounded-full bg-black/50 border border-white/20 backdrop-blur-md text-white flex items-center justify-center disabled:opacity-30 hover:bg-black/75"
                  aria-label="Next reel"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
              </div>

              {/* Bottom-left Creator & Title Overlay */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 p-5 pb-7 pr-20 md:px-10 bg-gradient-to-t from-black/90 via-black/45 to-transparent">
                <p className="text-sm font-bold text-amber-300 drop-shadow">@{item.artist_or_director}</p>
                <p className="text-base font-bold text-white line-clamp-2 mt-1 max-w-xl drop-shadow">{item.title}</p>
                {item.description && (
                  <p className="text-xs text-slate-200/90 line-clamp-1 mt-1 max-w-lg drop-shadow">
                    {item.description}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Full-page Video Player View:
 * - Plays YouTube Music/Videos/Shorts directly in crisp framed player
 * - Plays MP4 & Live TV .m3u8 via custom HTML5 + hls.js player
 * - Automatically falls back to Google Drive /preview streaming viewer if Drive download proxy hits quota!
 * - Shows 2-column tall poster Related Videos below!
 */
export function FullVideoPlayerView({
  item,
  allMedia,
  user,
  onSelectVideo,
  onBack,
  onOpenPremiumModal,
  notify,
}: {
  item: MediaItem;
  allMedia: MediaItem[];
  user?: User | null;
  onSelectVideo: (next: MediaItem) => void;
  onBack: () => void;
  onOpenPremiumModal?: (title?: string, posterUrl?: string) => void;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [useDrivePreview, setUseDrivePreview] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  const [activeTab, setActiveTab] = useState<'details' | 'related' | 'comments'>('details');
  const [likedIds, setLikedIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem('bp_liked_media');
      return raw ? (JSON.parse(raw) as number[]) : [];
    } catch {
      return [];
    }
  });
  const [myListIds, setMyListIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem('bp_my_list_media');
      return raw ? (JSON.parse(raw) as number[]) : [];
    } catch {
      return [];
    }
  });
  const [comments, setComments] = useState<Array<{ id: string; author: string; text: string; createdAt: string }>>([]);
  const [commentInput, setCommentInput] = useState('');

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`bp_comments_${item.id}`);
      setComments(raw ? JSON.parse(raw) : []);
    } catch {
      setComments([]);
    }
    setActiveTab('details');
  }, [item.id]);

  const isLiked = likedIds.includes(item.id);
  const isInMyList = myListIds.includes(item.id);

  function toggleLikeMedia() {
    setLikedIds((prev) => {
      const next = prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id];
      try {
        localStorage.setItem('bp_liked_media', JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  }

  function toggleMyList() {
    setMyListIds((prev) => {
      const exists = prev.includes(item.id);
      const next = exists ? prev.filter((id) => id !== item.id) : [...prev, item.id];
      try {
        localStorage.setItem('bp_my_list_media', JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      notify('info', exists ? 'Imeondolewa kwenye orodha yako.' : 'Imeongezwa kwenye orodha yako.');
      return next;
    });
  }

  function handleShareMedia() {
    const shareText = `${item.title} — ${window.location.origin}`;
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(shareText).catch(() => {});
    }
    notify('success', `Link ya "${item.title}" imenakiliwa.`);
  }

  function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = commentInput.trim();
    if (!trimmed) return;
    const next = [
      {
        id: `${Date.now()}`,
        author: user?.name || 'Mwanachama',
        text: trimmed,
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
      ...comments,
    ];
    setComments(next);
    setCommentInput('');
    try {
      localStorage.setItem(`bp_comments_${item.id}`, JSON.stringify(next.slice(0, 50)));
    } catch {
      // ignore storage quota
    }
  }

  const youtubeId = extractYouTubeId(item.stream_url);
  const driveId = extractDriveId(item.stream_url);
  const isDrive = Boolean(driveId);
  const isHls = item.stream_url.toLowerCase().includes('.m3u8');
  const isDash = item.stream_url.toLowerCase().includes('.mpd');

  const resolvedNativeSrc = useMemo(() => {
    if (isDrive) return `/api/media/stream-proxy/${item.id}`;
    if (item.stream_url.startsWith('/api/')) return item.stream_url;
    if (isHls) return item.stream_url;
    return `/api/media/stream-proxy/${item.id}`;
  }, [item.id, item.stream_url, isDrive, isHls]);

  useEffect(() => {
    setUseDrivePreview(false);
    setStreamError(null);
    setBuffering(!youtubeId);
    setCurrentTime(0);
    setDuration(0);
  }, [item.id, youtubeId, retryToken]);

  useEffect(() => {
    if (youtubeId || useDrivePreview) return;

    const video = videoRef.current;
    if (!video) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (isDash) {
      setBuffering(false);
      setStreamError('Encrypted stream requires DRM playback license.');
      return;
    }

    let triedProxyFallback = false;

    const attachHls = (sourceUrl: string) => {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: true,
        });
        hlsRef.current = hls;
        hls.loadSource(sourceUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          setBuffering(false);
          void video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
        });
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) {
            if (!triedProxyFallback && sourceUrl === item.stream_url) {
              triedProxyFallback = true;
              hls.destroy();
              attachHls(`/api/media/hls-proxy?url=${encodeURIComponent(item.stream_url)}`);
            } else {
              setBuffering(false);
              setStreamError('Live stream temporarily unreachable from source server.');
            }
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = sourceUrl;
        void video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
      } else {
        setBuffering(false);
        setStreamError('HLS live playback is not supported in this browser.');
      }
    };

    if (isHls) {
      attachHls(item.stream_url);
    } else {
      video.src = resolvedNativeSrc;
      video.load();
      void video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [item.id, item.stream_url, isHls, isDash, resolvedNativeSrc, youtubeId, useDrivePreview, retryToken]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().then(() => setPlaying(true)).catch(() => {});
    } else {
      v.pause();
      setPlaying(false);
    }
  }

  function seekBy(seconds: number) {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + seconds));
  }

  function toggleMute() {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  }

  function handleVolumeChange(val: number) {
    const v = videoRef.current;
    if (!v) return;
    v.volume = val;
    v.muted = val === 0;
    setVolume(val);
    setMuted(val === 0);
  }

  function cycleSpeed() {
    const speeds = [0.75, 1, 1.25, 1.5, 2];
    const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
    if (videoRef.current) videoRef.current.playbackRate = next;
    setPlaybackRate(next);
  }

  async function togglePip() {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (v.requestPictureInPicture) {
        await v.requestPictureInPicture();
      }
    } catch {
      notify('info', 'Picture-in-Picture unavailable for this stream.');
    }
  }

  async function toggleFullscreen() {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // ignore
    }
  }

  const relatedVideos = useMemo(() => {
    const sameCategory = allMedia.filter(
      (m) => m.id !== item.id && m.type === item.type && m.category === item.category,
    );
    if (sameCategory.length > 0) {
      return sameCategory.slice(0, 12);
    }
    return allMedia
      .filter((m) => m.id !== item.id && m.type === item.type)
      .slice(0, 12);
  }, [allMedia, item.id, item.type, item.category]);

  const progressPct =
    Number.isFinite(duration) && duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const userHasAccess = canUserAccess(user || null, item.access_level);

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      {/* Compact Top Overlay-Style Bar */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-full bg-white/[0.06] border border-white/15 hover:border-cyan-400/50 text-white transition-colors shrink-0"
          aria-label="Back"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <div className="min-w-0 flex-1 text-center px-1">
          <p className="text-xs sm:text-sm font-display font-bold tracking-wide text-white truncate uppercase">
            {item.title}
            {item.access_level !== 'FREE' && (
              <span className="text-amber-300"> · {item.access_level}</span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (onOpenPremiumModal) {
              onOpenPremiumModal(item.title, item.poster_url);
            }
          }}
          aria-label="Premium access"
          className={`min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-full border transition-colors shrink-0 ${
            userHasAccess
              ? 'bg-amber-400/15 border-amber-400/40 text-amber-300'
              : 'bg-rose-500/15 border-rose-400/40 text-rose-300 hover:bg-rose-500/25'
          }`}
        >
          {userHasAccess ? <Crown className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
        </button>
      </div>

      {/* Player Container */}
      <div
        ref={containerRef}
        className="rounded-2xl overflow-hidden bg-black border border-white/12 shadow-[0_18px_48px_rgba(0,0,0,0.72)]"
      >
        {youtubeId ? (
          <div className="relative aspect-video bg-black">
            <iframe
              src={`https://www.youtube.com/embed/${youtubeId}?autoplay=1&playsinline=1&rel=0&modestbranding=1`}
              title={item.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0"
            />
          </div>
        ) : useDrivePreview && driveId ? (
          <div className="space-y-0">
            <div className="relative aspect-video bg-black">
              <iframe
                src={`https://drive.google.com/file/d/${driveId}/preview`}
                title={item.title}
                allow="autoplay; fullscreen"
                allowFullScreen
                className="w-full h-full border-0"
              />
            </div>
            <div className="bg-[#0b0c19] border-t border-white/10 px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-cyan-300 font-medium">Streaming via Cloud Cinema Player</span>
              <button
                type="button"
                onClick={() => {
                  setUseDrivePreview(false);
                  setRetryToken((n) => n + 1);
                }}
                className="px-3 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
              >
                Try Direct Mode
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="relative aspect-video bg-black flex items-center justify-center group">
              <video
                ref={videoRef}
                poster={item.poster_url || undefined}
                playsInline
                onClick={togglePlay}
                onPlaying={() => {
                  setPlaying(true);
                  setBuffering(false);
                }}
                onWaiting={() => setBuffering(true)}
                onCanPlay={() => setBuffering(false)}
                onPause={() => setPlaying(false)}
                onTimeUpdate={() => {
                  if (videoRef.current) setCurrentTime(videoRef.current.currentTime);
                }}
                onLoadedMetadata={() => {
                  if (videoRef.current && Number.isFinite(videoRef.current.duration)) {
                    setDuration(videoRef.current.duration);
                  }
                }}
                onError={async () => {
                  setBuffering(false);
                  if (isDrive && driveId) {
                    setUseDrivePreview(true);
                    setStreamError(null);
                    return;
                  }
                  setStreamError('Unable to decode or load this media stream.');
                }}
                className="w-full h-full object-contain cursor-pointer"
              />

              {streamError ? (
                <div className="absolute inset-0 bg-[#05050d]/92 flex flex-col items-center justify-center p-6 text-center space-y-3">
                  <AlertTriangle className="w-9 h-9 text-amber-400" />
                  <p className="text-sm font-semibold text-white max-w-md">{streamError}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setRetryToken((n) => n + 1)}
                      className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold"
                    >
                      Retry Stream
                    </button>
                    {Boolean(item.downloadable) && (
                      <button
                        type="button"
                        onClick={() => triggerAuthorizedMediaDownload(item, notify)}
                        className="px-4 py-2 rounded-xl border border-cyan-400/40 text-cyan-300 text-xs font-semibold"
                      >
                        Download File
                      </button>
                    )}
                  </div>
                </div>
              ) : buffering ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
                  <div className="w-11 h-11 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
                </div>
              ) : !playing ? (
                <button
                  type="button"
                  onClick={togglePlay}
                  className="absolute w-[68px] h-[68px] rounded-full bg-gradient-to-br from-cyan-400 via-violet-500 to-amber-400 p-[2px] shadow-[0_0_32px_rgba(139,92,246,0.65)] transition-transform hover:scale-105 active:scale-95"
                  aria-label="Play video"
                >
                  <span className="w-full h-full rounded-full bg-[#090a17]/85 backdrop-blur-md flex items-center justify-center text-white">
                    <Play className="w-7 h-7 fill-current ml-0.5" />
                  </span>
                </button>
              ) : null}
            </div>

            {/* Gradient Player Controls Bar */}
            <div className="bg-gradient-to-b from-[#0b0d1f] to-[#070712] border-t border-white/10 px-3 sm:px-5 py-3 space-y-2.5">
              <div className="flex items-center gap-3">
                <span className="text-[11px] font-mono text-slate-200 tabular-nums w-12">
                  {isHls && !Number.isFinite(duration) ? 'LIVE' : formatDuration(Math.floor(currentTime))}
                </span>
                <input
                  type="range"
                  min={0}
                  max={Number.isFinite(duration) && duration > 0 ? duration : 100}
                  value={Number.isFinite(duration) && duration > 0 ? currentTime : 0}
                  onChange={(e) => {
                    if (videoRef.current && Number.isFinite(duration) && duration > 0) {
                      const next = Number(e.target.value);
                      videoRef.current.currentTime = next;
                      setCurrentTime(next);
                    }
                  }}
                  aria-label="Seek video timeline"
                  style={{
                    background: `linear-gradient(90deg, #22d3ee 0%, #8b5cf6 ${Math.max(0, progressPct * 0.65)}%, #fbbf24 ${progressPct}%, rgba(255,255,255,0.16) ${progressPct}%)`,
                  }}
                  className="bp-player-range flex-1 cursor-pointer"
                />
                <span className="text-[11px] font-mono text-slate-400 tabular-nums w-12 text-right">
                  {Number.isFinite(duration) && duration > 0 ? formatDuration(Math.floor(duration)) : isHls ? 'HLS' : '--:--'}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="min-h-[40px] px-3.5 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 hover:brightness-110 text-white text-xs font-bold flex items-center gap-1.5 transition-all"
                  >
                    {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                    <span className="hidden sm:inline">{playing ? 'Pause' : 'Play'}</span>
                  </button>

                  {!isHls && (
                    <>
                      <button
                        type="button"
                        onClick={() => seekBy(-10)}
                        className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center gap-0.5 text-[10px] font-mono px-2"
                        title="Rewind 10s"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>10</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => seekBy(10)}
                        className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center gap-0.5 text-[10px] font-mono px-2"
                        title="Forward 10s"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        <span>10</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={toggleMute}
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center"
                    title={muted ? 'Unmute' : 'Mute'}
                  >
                    {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => handleVolumeChange(Number(e.target.value))}
                    aria-label="Volume"
                    className="hidden sm:block w-20 accent-cyan-400 h-1 cursor-pointer"
                  />
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={cycleSpeed}
                    className="min-h-[40px] px-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-mono text-cyan-300"
                    title="Playback Speed"
                  >
                    {playbackRate}x
                  </button>
                  <button
                    type="button"
                    onClick={() => void togglePip()}
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center"
                    title="Picture in Picture"
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center"
                    title="Fullscreen"
                  >
                    {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Title & Unboxed Meta */}
      <div className="space-y-1.5 px-0.5">
        <h1 className="text-xl sm:text-2xl font-display font-extrabold text-white tracking-tight">
          {item.title}
        </h1>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1 text-slate-300 tabular-nums">
            <Eye className="w-3.5 h-3.5 text-cyan-400" />
            {(item.views_count + (isLiked ? 1 : 0)).toLocaleString()} views
          </span>
          <span>·</span>
          <span>{item.category}</span>
          {item.genre && (
            <>
              <span>·</span>
              <span>{item.genre}</span>
            </>
          )}
          {item.duration_sec > 0 && (
            <>
              <span>·</span>
              <span className="tabular-nums">{formatDuration(item.duration_sec)}</span>
            </>
          )}
        </div>
      </div>

      {/* 4-Button Action Bar */}
      <div className="grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={toggleLikeMedia}
          className={`min-h-[54px] rounded-xl border flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-all ${
            isLiked
              ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
              : 'bg-white/[0.04] border-white/10 text-slate-200 hover:bg-white/[0.08]'
          }`}
        >
          <ThumbsUp className={`w-4 h-4 ${isLiked ? 'fill-current text-rose-300' : ''}`} />
          <span>{isLiked ? 'Liked' : 'Like'}</span>
        </button>

        <button
          type="button"
          onClick={toggleMyList}
          className={`min-h-[54px] rounded-xl border flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-all ${
            isInMyList
              ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
              : 'bg-white/[0.04] border-white/10 text-slate-200 hover:bg-white/[0.08]'
          }`}
        >
          {isInMyList ? <BookmarkCheck className="w-4 h-4 text-cyan-300" /> : <Bookmark className="w-4 h-4" />}
          <span className="whitespace-nowrap">{isInMyList ? 'Saved' : 'My List'}</span>
        </button>

        <button
          type="button"
          onClick={handleShareMedia}
          className="min-h-[54px] rounded-xl border bg-white/[0.04] border-white/10 hover:bg-white/[0.08] text-slate-200 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-all"
        >
          <Share2 className="w-4 h-4" />
          <span>Share</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (!userHasAccess && onOpenPremiumModal) {
              onOpenPremiumModal(item.title, item.poster_url);
              return;
            }
            if (item.downloadable) {
              void triggerAuthorizedMediaDownload(item, notify);
            } else {
              notify('info', 'Video hii ni ya kutazama online pekee.');
            }
          }}
          className="min-h-[54px] rounded-xl border bg-white/[0.04] border-white/10 hover:border-amber-400/40 hover:bg-amber-400/10 text-slate-200 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-all"
        >
          <Download className="w-4 h-4 text-amber-300" />
          <span>Download</span>
        </button>
      </div>

      {/* Gold Gradient Premium Access Banner */}
      <button
        type="button"
        onClick={() => {
          if (onOpenPremiumModal) {
            onOpenPremiumModal(item.title, item.poster_url);
          }
        }}
        className="w-full min-h-[56px] rounded-2xl px-4 py-3 bg-gradient-to-r from-[#5a3d0a] via-[#a36f14] to-[#523407] border border-amber-300/45 shadow-[0_0_24px_rgba(245,158,11,0.22)] flex items-center justify-between gap-3 text-left hover:brightness-110 transition-all"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-amber-300/20 border border-amber-200/40 flex items-center justify-center shrink-0">
            <Crown className="w-5 h-5 text-amber-200" />
          </span>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-display font-extrabold text-amber-50 tracking-wide uppercase truncate">
              {userHasAccess ? `${item.access_level} UNLOCKED` : 'FUNGA / PATA VIP PREMIUM'}
            </p>
            <p className="text-[11px] text-amber-100/85 truncate">
              {userHasAccess
                ? 'Una ruhusa kamili ya kutazama na kupakua maudhui yote.'
                : 'Kuanzia Tsh 500 tu kwa M-Pesa, Mixx by Yas, Airtel & Halopesa'}
            </p>
          </div>
        </div>
        <span className="shrink-0 w-8 h-8 rounded-full bg-black/30 border border-amber-200/35 flex items-center justify-center text-amber-200">
          {userHasAccess ? <ChevronRight className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
        </span>
      </button>

      {/* Tabs: Maelezo / Kama Hii / Comments */}
      <div className="space-y-4">
        <div className="flex items-center gap-1 border-b border-white/10">
          {(
            [
              { id: 'details', label: 'Maelezo' },
              { id: 'related', label: `Kama Hii (${relatedVideos.length})` },
              { id: 'comments', label: `Comments (${comments.length})` },
            ] as const
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`relative px-4 py-3 text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors ${
                  active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
                {active && (
                  <span className="absolute inset-x-2 bottom-0 h-[2.5px] rounded-full bg-gradient-to-r from-cyan-400 via-violet-500 to-amber-400" />
                )}
              </button>
            );
          })}
        </div>

        {activeTab === 'details' && (
          <div className="jamali-surface rounded-2xl p-4 sm:p-5 space-y-3">
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
              {item.description || 'Hakuna maelezo ya ziada kwa video hii kwa sasa.'}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t border-white/10 text-[11px] text-slate-400">
              <span>
                <strong className="text-slate-200">Msanii / Mkurugenzi:</strong> {item.artist_or_director}
              </span>
              <span>
                <strong className="text-slate-200">Aina:</strong> {item.genre || item.category}
              </span>
              <span>
                <strong className="text-amber-300">Kiwango:</strong> {item.access_level}
              </span>
            </div>
          </div>
        )}

        {activeTab === 'related' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
            {relatedVideos.map((rel) => (
              <button
                key={rel.id}
                type="button"
                onClick={() => {
                  onSelectVideo(rel);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="text-left group space-y-2"
              >
                <div className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-white/10 group-hover:border-cyan-400/60 transition-colors">
                  <MediaPoster
                    src={rel.poster_url}
                    alt={rel.title}
                    kind={rel.type}
                    className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300"
                  />
                  {rel.duration_sec > 0 && (
                    <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono text-white tabular-nums">
                      {formatDuration(rel.duration_sec)}
                    </span>
                  )}
                </div>
                <div>
                  <p className="text-xs font-bold text-white line-clamp-1 group-hover:text-cyan-300 transition-colors">
                    {rel.title}
                  </p>
                  <p className="text-[10px] text-slate-400 tabular-nums">
                    {rel.views_count.toLocaleString()} views
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}

        {activeTab === 'comments' && (
          <div className="space-y-4">
            <form onSubmit={handleAddComment} className="flex gap-2">
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder="Andika maoni yako..."
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-white/[0.05] border border-white/12 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                disabled={!commentInput.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 hover:brightness-110 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Tuma</span>
              </button>
            </form>

            {comments.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                Kuwa wa kwanza kutoa maoni kuhusu video hii.
              </p>
            ) : (
              <div className="space-y-2.5">
                {comments.map((c) => (
                  <div key={c.id} className="jamali-surface rounded-xl p-3.5 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-cyan-300">{c.author}</span>
                      <span className="text-slate-500 tabular-nums">{c.createdAt}</span>
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed">{c.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Next Videos 3-Column Thumbnail Grid */}
      {relatedVideos.length > 0 && (
        <section className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <h2 className="text-base sm:text-lg font-display font-bold text-white flex items-center gap-2">
              <Clapperboard className="w-4 h-4 text-cyan-400" />
              <span>Next Videos</span>
            </h2>
            <button
              type="button"
              onClick={() => setActiveTab('related')}
              className="text-xs font-semibold text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-0.5"
            >
              <span>See All</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
            {relatedVideos.slice(0, 6).map((rel) => (
              <button
                key={rel.id}
                type="button"
                onClick={() => {
                  onSelectVideo(rel);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="text-left group space-y-1.5"
              >
                <div className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-white/10 group-hover:border-amber-400/50 transition-colors">
                  <MediaPoster
                    src={rel.poster_url}
                    alt={rel.title}
                    kind={rel.type}
                    className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300"
                  />
                  {rel.duration_sec > 0 && (
                    <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono text-white tabular-nums">
                      {formatDuration(rel.duration_sec)}
                    </span>
                  )}
                  {!canUserAccess(user || null, rel.access_level) && (
                    <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/75 border border-amber-400/50 text-amber-300 flex items-center justify-center">
                      <Lock className="w-3 h-3" />
                    </span>
                  )}
                </div>
                <p className="text-xs font-bold text-white line-clamp-1 group-hover:text-amber-300 transition-colors">
                  {rel.title}
                </p>
                <p className="text-[10px] text-slate-400 tabular-nums">
                  {rel.views_count.toLocaleString()} views
                </p>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
