import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Bot,
  ChevronLeft,
  Clapperboard,
  Coins,
  Crown,
  Download,
  Film,
  Flame,
  Home,
  Image,
  Laugh,
  LayoutGrid,
  LifeBuoy,
  LogOut,
  Menu,
  MessageCircle,
  Music,
  Pause,
  Play,
  Receipt,
  Search,
  ShoppingBag,
  Sparkles,
  Tv,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import { AdminDashboardView } from './components/AdminDashboardView.tsx';
import { BotDeploymentView } from './components/BotDeploymentView.tsx';
import { ChristmasSplashScreen } from './components/ChristmasSplashScreen.tsx';
import { FloatingSantaWidget } from './components/FloatingSantaWidget.tsx';
import {
  ComedyReelsView,
  extractYouTubeId,
  FullVideoPlayerView,
  HomeView,
  MediaCatalogView,
  triggerAuthorizedMediaDownload,
} from './components/MediaSections.tsx';
import { PremiumUnlockModal } from './components/PremiumUnlockModal.tsx';
import {
  CheckoutView,
  PricingView,
  StoreView,
  TransactionsView,
  WalletView,
} from './components/StoreAndPayments.tsx';
import {
  AuthGateView,
  BongoPlayMark,
  ChannelsView,
  NotificationsView,
  ProfileView,
  StaticPagesView,
  UserDashboardView,
} from './components/UserAndCommunity.tsx';
import { apiFetch, formatTzs, setAuthToken } from './lib/api.ts';
import type {
  BootstrapData,
  CheckoutTarget,
  MediaItem,
  PageId,
  SubscriptionPlan,
  ToastNotice,
  User,
} from './types.ts';

function isJamalPathname(): boolean {
  return window.location.pathname.replace(/\/+$/, '') === '/jamal';
}

type MoviesTab = 'movies' | 'music' | 'comedy' | 'videos';
type WalletTab = 'coins' | 'premium' | 'history';

type ServicesSubPage =
  | 'store'
  | 'wallpapers'
  | 'channels'
  | 'contact';

export default function App() {
  const [isJamalRoute, setIsJamalRoute] = useState<boolean>(() => isJamalPathname());
  const [showChristmasSplash, setShowChristmasSplash] = useState<boolean>(false);
  const [showAuthPage, setShowAuthPage] = useState(false);
  const [page, setPage] = useState<PageId>('dashboard');
  const [moviesTab, setMoviesTab] = useState<MoviesTab>('movies');
  const [walletTab, setWalletTab] = useState<WalletTab>('coins');
  const [servicesSubPage, setServicesSubPage] = useState<ServicesSubPage>('store');
  const [supportSubTab, setSupportSubTab] = useState<'contact' | 'about' | 'terms' | 'privacy'>('contact');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bootstrap, setBootstrap] = useState<BootstrapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [purchasedProductIds, setPurchasedProductIds] = useState<number[]>([]);

  const [checkoutTarget, setCheckoutTarget] = useState<CheckoutTarget | null>(null);
  const [premiumModal, setPremiumModal] = useState<{ open: boolean; title?: string; posterUrl?: string }>({
    open: false,
  });
  const [activeVideo, setActiveVideo] = useState<MediaItem | null>(null);
  const [activeAudio, setActiveAudio] = useState<MediaItem | null>(null);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const openPremiumModal = useCallback((title?: string, posterUrl?: string) => {
    setPremiumModal({ open: true, title, posterUrl });
  }, []);

  const iconClickCountRef = useRef(0);
  const iconClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const notify = useCallback((kind: ToastNotice['kind'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setIsJamalRoute(isJamalPathname());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch<BootstrapData>('/api/bootstrap');
      setBootstrap(data);
      if (data.user) {
        const dash = await apiFetch<{
          purchases: Array<{ item_type: string; item_id: number }>;
        }>('/api/user/dashboard').catch(() => ({ purchases: [] }));
        setPurchasedProductIds(
          dash.purchases.filter((p) => p.item_type === 'product').map((p) => p.item_id),
        );
      } else {
        setPurchasedProductIds([]);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reach BongoPlayApp server');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  function openJamalPortal() {
    if (!isJamalPathname()) {
      window.history.pushState({}, '', '/jamal');
    }
    setIsJamalRoute(true);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function exitJamalPortal() {
    if (isJamalPathname()) {
      window.history.pushState({}, '', '/');
    }
    setIsJamalRoute(false);
    setActiveVideo(null);
    setPage('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleBrandIconClick() {
    if (iconClickTimerRef.current) {
      clearTimeout(iconClickTimerRef.current);
    }
    iconClickCountRef.current += 1;

    if (iconClickCountRef.current >= 7) {
      iconClickCountRef.current = 0;
      iconClickTimerRef.current = null;
      openJamalPortal();
      return;
    }

    iconClickTimerRef.current = setTimeout(() => {
      iconClickCountRef.current = 0;
      iconClickTimerRef.current = null;
    }, 4000);

    if (bootstrap?.user && !isJamalRoute) {
      setActiveVideo(null);
      navigateTo('dashboard');
    }
  }

  function navigateTo(next: PageId) {
    setActiveVideo(null);
    if (next === 'music' || next === 'comedy' || next === 'videos') {
      setPage('movies');
      setMoviesTab(next);
    } else if (next === 'movies') {
      setPage('movies');
      setMoviesTab('movies');
    } else if (next === 'wallet') {
      setPage('wallet');
      setWalletTab('coins');
    } else if (next === 'pricing') {
      setPage('wallet');
      setWalletTab('premium');
    } else if (next === 'transactions') {
      setPage('wallet');
      setWalletTab('history');
    } else {
      setPage(next);
    }
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openMoviesTab(tab: MoviesTab) {
    setActiveVideo(null);
    setPage('movies');
    setMoviesTab(tab);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openWalletTab(tab: WalletTab) {
    setActiveVideo(null);
    setPage('wallet');
    setWalletTab(tab);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openServiceSubPage(sub: ServicesSubPage) {
    setActiveVideo(null);
    setPage('services');
    setServicesSubPage(sub);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleAuthSuccess(_user: User) {
    setShowAuthPage(false);
    setActiveVideo(null);
    await loadBootstrap();
    navigateTo('dashboard');
  }

  function openFullAuthPage() {
    setShowAuthPage(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // clear client session regardless
    }
    setAuthToken(null);
    setShowAuthPage(false);
    audioRef.current?.pause();
    setActiveAudio(null);
    setActiveVideo(null);
    setIsAudioPlaying(false);
    await loadBootstrap();
    setPage('dashboard');
    notify('info', 'Signed out.');
  }

  function handlePlayVideo(item: MediaItem) {
    setActiveVideo(item);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void apiFetch(`/api/media/${item.id}/view`, { method: 'POST' }).catch(() => {});
  }

  function handlePlayAudio(item: MediaItem) {
    if (extractYouTubeId(item.stream_url)) {
      handlePlayVideo(item);
      return;
    }
    setActiveAudio(item);
    setIsAudioPlaying(true);
    void apiFetch(`/api/media/${item.id}/view`, { method: 'POST' }).catch(() => {});
    setTimeout(() => {
      if (audioRef.current) {
        audioRef.current.src = item.stream_url;
        void audioRef.current.play().catch(() => {});
      }
    }, 40);
  }

  function toggleAudio() {
    if (!audioRef.current) return;
    if (isAudioPlaying) {
      audioRef.current.pause();
      setIsAudioPlaying(false);
    } else {
      void audioRef.current.play().catch(() => {});
      setIsAudioPlaying(true);
    }
  }

  function startPlanCheckout(plan: SubscriptionPlan) {
    setCheckoutTarget({
      itemType: plan.category === 'bot' ? 'bot_package' : 'plan',
      itemId: plan.id,
      title: plan.name,
      priceTzs: plan.price_tzs,
      subtitle: `${plan.audience} · ${plan.billing_cycle}`,
    });
    navigateTo('checkout');
  }

  const user = bootstrap?.user || null;
  const settings = bootstrap?.settings || {};
  const isMaintenance =
    settings.maintenance_mode === 'true' &&
    (!user || !['admin', 'super_admin'].includes(user.role));

  // Complete slide-out sidebar listing ALL services
  const sidebarGroups: Array<{
    title: string;
    items: Array<{ id: PageId; label: string; icon: React.ReactNode }>;
  }> = [
    {
      title: 'Main',
      items: [
        { id: 'dashboard', label: 'Home Dashboard', icon: <Home className="w-4 h-4" /> },
        { id: 'movies', label: 'Movies & Entertainment', icon: <Film className="w-4 h-4" /> },
        { id: 'adult18', label: '18+ Video', icon: <Flame className="w-4 h-4 text-rose-400" /> },
        { id: 'bots', label: 'Bot Deployment (10 Coins)', icon: <Bot className="w-4 h-4 text-emerald-400" /> },
        { id: 'services', label: 'All Services Hub', icon: <LayoutGrid className="w-4 h-4 text-amber-300" /> },
      ],
    },
    {
      title: 'Store & Community',
      items: [
        { id: 'store', label: 'Digital Store', icon: <ShoppingBag className="w-4 h-4" /> },
        { id: 'wallpapers', label: '4K Wallpapers', icon: <Image className="w-4 h-4" /> },
        { id: 'channels', label: 'Channels & Links', icon: <MessageCircle className="w-4 h-4" /> },
      ],
    },
    {
      title: 'Coins & Account',
      items: [
        { id: 'notifications', label: 'Notifications', icon: <Bell className="w-4 h-4 text-amber-300" /> },
        { id: 'wallet', label: 'Coins, Premium & History', icon: <Coins className="w-4 h-4 text-amber-300" /> },
        { id: 'profile', label: 'Profile & Settings', icon: <UserIcon className="w-4 h-4" /> },
        { id: 'contact', label: 'Support & Help', icon: <LifeBuoy className="w-4 h-4" /> },
      ],
    },
  ];

  // BongoPlayApp Brand Logo (Glowing cyan-violet-magenta BP emblem; keeps 7-click /jamal trigger)
  const brandEmblemButton = (
    <button
      type="button"
      onClick={handleBrandIconClick}
      className="flex items-center gap-2 text-left whitespace-nowrap shrink-0 select-none group"
    >
      <BongoPlayMark size="sm" />
      <span className="leading-none flex flex-col">
        <span className="text-[15px] font-display font-extrabold tracking-tight text-white">
          BONGO <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-violet-400 to-amber-300">PLAY</span>
        </span>
        <span className="text-[9px] font-display font-bold tracking-[0.28em] text-amber-300/90 mt-0.5">
          APP
        </span>
      </span>
    </button>
  );

  // Determine if sub-section Bottom Bar is active
  const inMoviesMode = Boolean(user && !isJamalRoute && page === 'movies');
  const inWalletMode = Boolean(user && !isJamalRoute && page === 'wallet');
  const inServicesMode = Boolean(user && !isJamalRoute && page === 'services');
  const showMainBottomBar = Boolean(
    user && !isJamalRoute && !inMoviesMode && !inWalletMode && !inServicesMode,
  );

  const serviceSubLabels: Record<ServicesSubPage, string> = {
    store: 'Digital Store',
    wallpapers: '4K & HD Wallpapers',
    channels: 'Official Channels',
    contact: 'Support & Info',
  };

  function renderServicesSubContent() {
    if (!user || !bootstrap) return null;
    if (servicesSubPage === 'store') {
      return (
        <StoreView
          user={user}
          products={bootstrap.products}
          purchasedIds={purchasedProductIds}
          initialCategory="all"
          onCheckout={(target) => {
            setCheckoutTarget(target);
            navigateTo('checkout');
          }}
          notify={notify}
        />
      );
    }
    if (servicesSubPage === 'wallpapers') {
      return (
        <StoreView
          user={user}
          products={bootstrap.products}
          purchasedIds={purchasedProductIds}
          initialCategory="wallpaper"
          onCheckout={(target) => {
            setCheckoutTarget(target);
            navigateTo('checkout');
          }}
          notify={notify}
        />
      );
    }
    if (servicesSubPage === 'channels') {
      return <ChannelsView channels={bootstrap.channels} announcements={bootstrap.announcements} />;
    }
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['contact', 'Contact Support'],
              ['about', 'About Us'],
              ['terms', 'Terms'],
              ['privacy', 'Privacy'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSupportSubTab(id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                supportSubTab === id
                  ? 'bg-violet-600 text-white'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <StaticPagesView page={supportSubTab} settings={settings} notify={notify} />
      </div>
    );
  }

  const handleSplashComplete = useCallback(() => {
    setShowChristmasSplash(false);
  }, []);

  return (
    <div className="min-h-screen bg-[#05050d] text-slate-100 flex flex-col">
      {showChristmasSplash && !isJamalRoute && (
        <ChristmasSplashScreen onComplete={handleSplashComplete} />
      )}
      {/* Ambient Radial Lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="absolute -top-40 -left-40 w-[520px] h-[520px] rounded-full bg-violet-700/14 blur-[140px]" />
        <div className="absolute top-1/3 -right-40 w-[460px] h-[460px] rounded-full bg-cyan-500/10 blur-[140px]" />
      </div>

      {/* Top Header */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#05050d]/90 backdrop-blur-xl">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 shrink-0">
            {user && !isJamalRoute && (
              <button
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="lg:hidden p-2 rounded-lg text-slate-200 hover:bg-white/10 min-w-[44px] min-h-[44px] flex items-center justify-center"
                aria-label="Toggle navigation menu"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            )}
            {brandEmblemButton}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isJamalRoute ? (
              <button
                onClick={exitJamalPortal}
                className="px-4 py-2 rounded-xl border border-white/15 hover:border-white/30 text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Website
              </button>
            ) : user ? (
              <>
                <button
                  type="button"
                  onClick={() => openMoviesTab('movies')}
                  aria-label="Search movies"
                  className="min-w-[40px] min-h-[40px] rounded-full bg-white/[0.05] border border-white/12 hover:border-cyan-400/50 text-slate-200 hover:text-white flex items-center justify-center transition-colors shrink-0"
                >
                  <Search className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('notifications')}
                  aria-label="Open notifications"
                  className={`relative min-w-[40px] min-h-[40px] rounded-full border flex items-center justify-center transition-colors shrink-0 ${
                    page === 'notifications' && !activeVideo
                      ? 'bg-violet-600/30 border-violet-400/60 text-amber-300'
                      : 'bg-white/[0.05] border-white/12 hover:border-cyan-400/50 text-slate-200 hover:text-white'
                  }`}
                >
                  <Bell className="w-4 h-4" />
                  {(bootstrap?.unreadNotificationsCount || 0) > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow tabular-nums">
                      {(bootstrap?.unreadNotificationsCount || 0) > 99
                        ? '99+'
                        : bootstrap?.unreadNotificationsCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('profile')}
                  aria-label="Open profile"
                  className="min-w-[40px] min-h-[40px] rounded-full bg-gradient-to-br from-violet-600 to-cyan-500 border border-amber-300/45 text-white text-xs font-display font-extrabold flex items-center justify-center shadow shrink-0"
                >
                  {user.name ? user.name.trim().charAt(0).toUpperCase() : <UserIcon className="w-4 h-4" />}
                </button>
              </>
            ) : null}
          </div>
        </div>
      </header>

      {/* SECRET /jamal PORTAL */}
      {isJamalRoute ? (
        <main className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-8 py-8">
          {loading || !bootstrap ? (
            <div className="space-y-6 animate-pulse">
              <div className="h-48 rounded-2xl bg-white/5" />
            </div>
          ) : (
            <AdminDashboardView
              user={user}
              media={bootstrap.media}
              products={bootstrap.products}
              announcements={bootstrap.announcements}
              advertisements={bootstrap.advertisements}
              channels={bootstrap.channels}
              onExitAdmin={exitJamalPortal}
              onLogout={handleLogout}
              onRefreshBootstrap={loadBootstrap}
              notify={notify}
            />
          )}
        </main>
      ) : !user && !loading && bootstrap ? (
        showAuthPage ? (
          <main className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-8 py-8">
            <AuthGateView
              onAuthSuccess={handleAuthSuccess}
              onBack={() => {
                setShowAuthPage(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              notify={notify}
            />
          </main>
        ) : (
          /* PUBLIC FRONT FEATURES SHOWCASE (Before Account Signup) */
          <main className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-8 py-6 space-y-10">
            <HomeView
              user={null}
              media={bootstrap.media}
              products={bootstrap.products}
              announcements={bootstrap.announcements}
              advertisements={bootstrap.advertisements}
              onNavigate={navigateTo}
              onPlayVideo={handlePlayVideo}
              onPlayAudio={handlePlayAudio}
              onRequireAuth={openFullAuthPage}
            />
          </main>
        )
      ) : (
        /* AUTHENTICATED MEMBER WORKSPACE: Slide Sidebar + Full Content Viewport + WhatsApp Bottom Nav */
        <div className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto flex">
          {/* Desktop Sidebar (ALL Services) */}
          {user && (
            <aside className="hidden lg:flex w-64 shrink-0 flex-col justify-between border-r border-white/10 p-5 space-y-6 pb-24">
              <div className="space-y-6">
                {sidebarGroups.map((group) => (
                  <div key={group.title} className="space-y-1">
                    <p className="px-3 text-[11px] font-semibold text-slate-500 tracking-wide">
                      {group.title}
                    </p>
                    {group.items.map((item) => {
                      const isActive =
                        (page === item.id && !activeVideo) ||
                        (page === 'services' && servicesSubPage === item.id);
                      return (
                        <button
                          key={item.id}
                          onClick={() => navigateTo(item.id)}
                          className={`w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap ${
                            isActive
                              ? 'bg-violet-600/25 text-cyan-300 border border-violet-500/35'
                              : 'text-slate-300 hover:bg-white/5 hover:text-white'
                          }`}
                        >
                          {item.icon}
                          <span className="flex-1 text-left">{item.label}</span>
                          {item.id === 'notifications' && (bootstrap?.unreadNotificationsCount || 0) > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                              {bootstrap?.unreadNotificationsCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>

              <div className="jamali-surface rounded-xl p-3.5 space-y-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{user.name}</p>
                  <p className="text-[11px] text-amber-300 font-semibold tabular-nums">
                    {user.coins_balance} Coins · {formatTzs(user.wallet_balance_tzs)}
                  </p>
                </div>
                <button
                  onClick={handleLogout}
                  className="w-full py-1.5 rounded-lg border border-white/10 hover:border-rose-400/40 text-xs text-slate-300 hover:text-rose-300 flex items-center justify-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </aside>
          )}

          {/* Mobile Drawer (ALL Services) */}
          {mobileMenuOpen && user && (
            <div className="fixed inset-0 z-50 lg:hidden bg-black/75 backdrop-blur-sm flex">
              <div className="w-72 bg-[#0b0c18] border-r border-white/10 p-5 overflow-y-auto space-y-5">
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-white">BongoPlayApp</span>
                  <button
                    onClick={() => setMobileMenuOpen(false)}
                    className="p-2 text-slate-400"
                    aria-label="Close menu"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                {sidebarGroups.map((group) => (
                  <div key={group.title} className="space-y-1">
                    <p className="px-2 text-[11px] font-semibold text-slate-500">{group.title}</p>
                    {group.items.map((item) => {
                      const isActive =
                        (page === item.id && !activeVideo) ||
                        (page === 'services' && servicesSubPage === item.id);
                      return (
                        <button
                          key={item.id}
                          onClick={() => navigateTo(item.id)}
                          className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2.5 ${
                            isActive ? 'bg-violet-600 text-white' : 'text-slate-300'
                          }`}
                        >
                          {item.icon}
                          <span className="flex-1 text-left">{item.label}</span>
                          {item.id === 'notifications' && (bootstrap?.unreadNotificationsCount || 0) > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                              {bootstrap?.unreadNotificationsCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
                <button
                  onClick={handleLogout}
                  className="w-full py-2.5 rounded-xl border border-white/10 text-xs text-rose-300 flex items-center justify-center gap-2"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
              <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
            </div>
          )}

          {/* Primary Content Viewport (padded cleanly for fixed bottom nav) */}
          <main className={`flex-1 min-w-0 px-4 sm:px-8 py-6 ${activeAudio ? 'pb-40' : 'pb-24'}`}>
            {loading || !bootstrap || !user ? (
              <div className="space-y-6 animate-pulse">
                <div className="h-64 rounded-2xl bg-white/5" />
                <div className="grid grid-cols-2 gap-4">
                  <div className="h-44 rounded-xl bg-white/5" />
                  <div className="h-44 rounded-xl bg-white/5" />
                </div>
              </div>
            ) : isMaintenance ? (
              <div className="jamali-surface-elevated rounded-2xl p-12 text-center max-w-xl mx-auto space-y-4">
                <Sparkles className="w-10 h-10 text-amber-300 mx-auto" />
                <h1 className="text-2xl font-bold text-white">Scheduled Maintenance</h1>
                <p className="text-sm text-slate-300">
                  BongoPlayApp is undergoing a brief platform upgrade. Please check back shortly.
                </p>
              </div>
            ) : activeVideo ? (
              /* FULL-PAGE NATIVE CUSTOM VIDEO PLAYER + RELATED VIDEOS BELOW */
              <FullVideoPlayerView
                item={activeVideo}
                allMedia={bootstrap.media}
                user={user}
                onSelectVideo={handlePlayVideo}
                onBack={() => setActiveVideo(null)}
                onOpenPremiumModal={openPremiumModal}
                notify={notify}
              />
            ) : (
              <>
                {(page === 'home' || page === 'dashboard') && (
                  <UserDashboardView
                    user={user}
                    quota={bootstrap.quota}
                    products={bootstrap.products}
                    media={bootstrap.media}
                    onPlayVideo={handlePlayVideo}
                    onOpenPremiumModal={openPremiumModal}
                    onNavigate={navigateTo}
                    onRefreshBootstrap={loadBootstrap}
                    notify={notify}
                  />
                )}

                {page === 'movies' && (
                  <div className="space-y-5">
                    {moviesTab !== 'comedy' && (
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-white/10">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => navigateTo('dashboard')}
                            className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            <span>Home</span>
                          </button>
                          <div className="hidden sm:flex items-center gap-1.5 p-1 rounded-xl bg-white/5 border border-white/10">
                            {(
                              [
                                { id: 'movies', label: 'Movies', icon: Film },
                                { id: 'music', label: 'Music', icon: Music },
                                { id: 'comedy', label: 'Comedy', icon: Laugh },
                                { id: 'videos', label: 'Videos', icon: Tv },
                              ] as const
                            ).map((tab) => {
                              const Icon = tab.icon;
                              const active = moviesTab === tab.id;
                              return (
                                <button
                                  key={tab.id}
                                  type="button"
                                  onClick={() => openMoviesTab(tab.id)}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                                    active
                                      ? 'bg-violet-600 text-white'
                                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                                  }`}
                                >
                                  <Icon className="w-3.5 h-3.5" />
                                  <span>{tab.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <span className="text-[11px] font-medium text-cyan-300 capitalize">
                          {moviesTab === 'movies'
                            ? 'Movies & Live TV'
                            : moviesTab === 'music'
                              ? 'Music Library'
                              : 'Trending Videos'}
                        </span>
                      </div>
                    )}

                    {moviesTab === 'movies' && (
                      <MediaCatalogView
                        key="movies"
                        sectionType="movie"
                        user={user}
                        media={bootstrap.media}
                        onNavigate={navigateTo}
                        onPlayVideo={handlePlayVideo}
                        onPlayAudio={handlePlayAudio}
                        onOpenPremiumModal={openPremiumModal}
                        notify={notify}
                      />
                    )}

                    {moviesTab === 'music' && (
                      <MediaCatalogView
                        key="music"
                        sectionType="music"
                        user={user}
                        media={bootstrap.media}
                        onNavigate={navigateTo}
                        onPlayVideo={handlePlayVideo}
                        onPlayAudio={handlePlayAudio}
                        onOpenPremiumModal={openPremiumModal}
                        notify={notify}
                      />
                    )}

                    {moviesTab === 'comedy' && (
                      <ComedyReelsView
                        user={user}
                        media={bootstrap.media}
                        onNavigate={navigateTo}
                        onPlayVideo={handlePlayVideo}
                        onExit={() => openMoviesTab('movies')}
                        notify={notify}
                      />
                    )}

                    {moviesTab === 'videos' && (
                      <MediaCatalogView
                        key="videos"
                        sectionType="video"
                        user={user}
                        media={bootstrap.media}
                        onNavigate={navigateTo}
                        onPlayVideo={handlePlayVideo}
                        onPlayAudio={handlePlayAudio}
                        onOpenPremiumModal={openPremiumModal}
                        notify={notify}
                      />
                    )}
                  </div>
                )}

                {page === 'adult18' && (
                  <MediaCatalogView
                    key="adult18"
                    sectionType="adult18"
                    user={user}
                    media={bootstrap.media}
                    onNavigate={navigateTo}
                    onPlayVideo={handlePlayVideo}
                    onPlayAudio={handlePlayAudio}
                    onOpenPremiumModal={openPremiumModal}
                    notify={notify}
                  />
                )}

                {page === 'bots' && (
                  <BotDeploymentView
                    user={user}
                    quota={bootstrap.quota}
                    plans={bootstrap.plans}
                    botTemplates={bootstrap.botTemplates || []}
                    herokuStatus={bootstrap.herokuStatus}
                    onNavigate={navigateTo}
                    onSelectPlanCheckout={startPlanCheckout}
                    onRefreshBootstrap={loadBootstrap}
                    notify={notify}
                  />
                )}

                {page === 'store' && (
                  <StoreView
                    user={user}
                    products={bootstrap.products}
                    purchasedIds={purchasedProductIds}
                    initialCategory="all"
                    onCheckout={(target) => {
                      setCheckoutTarget(target);
                      navigateTo('checkout');
                    }}
                    notify={notify}
                  />
                )}

                {page === 'wallpapers' && (
                  <StoreView
                    user={user}
                    products={bootstrap.products}
                    purchasedIds={purchasedProductIds}
                    initialCategory="wallpaper"
                    onCheckout={(target) => {
                      setCheckoutTarget(target);
                      navigateTo('checkout');
                    }}
                    notify={notify}
                  />
                )}

                {page === 'channels' && (
                  <ChannelsView
                    channels={bootstrap.channels}
                    announcements={bootstrap.announcements}
                  />
                )}

                {page === 'wallet' && (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-white/10">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => navigateTo('dashboard')}
                          className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Home</span>
                        </button>
                        <div className="hidden sm:flex items-center gap-1.5 p-1 rounded-xl bg-white/5 border border-white/10">
                          {(
                            [
                              { id: 'coins', label: 'Coins', icon: Coins },
                              { id: 'premium', label: 'Premium', icon: Crown },
                              { id: 'history', label: 'History', icon: Receipt },
                            ] as const
                          ).map((tab) => {
                            const Icon = tab.icon;
                            const active = walletTab === tab.id;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => openWalletTab(tab.id)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                                  active
                                    ? 'bg-amber-400 text-slate-950'
                                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                                <span>{tab.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <span className="text-[11px] font-medium text-amber-300">
                        {walletTab === 'coins'
                          ? 'Coins & Wallet Top-Up'
                          : walletTab === 'premium'
                            ? 'Go VIP / Premium'
                            : 'Transaction History'}
                      </span>
                    </div>

                    {walletTab === 'coins' && (
                      <WalletView
                        user={user}
                        harakaPayConfigured={Boolean(bootstrap.harakaPayStatus?.configured)}
                        onNavigate={navigateTo}
                        onRefreshBootstrap={loadBootstrap}
                        notify={notify}
                      />
                    )}

                    {walletTab === 'premium' && (
                      <PricingView
                        user={user}
                        plans={bootstrap.plans}
                        onCheckout={(target) => {
                          setCheckoutTarget(target);
                          navigateTo('checkout');
                        }}
                      />
                    )}

                    {walletTab === 'history' && (
                      <TransactionsView onNavigate={navigateTo} />
                    )}
                  </div>
                )}

                {page === 'checkout' && (
                  <CheckoutView
                    user={user}
                    target={checkoutTarget}
                    harakaPayConfigured={Boolean(bootstrap.harakaPayStatus?.configured)}
                    onNavigate={navigateTo}
                    onRefreshBootstrap={loadBootstrap}
                    notify={notify}
                  />
                )}

                {page === 'notifications' && (
                  <NotificationsView
                    user={user}
                    onRefreshBootstrap={loadBootstrap}
                    notify={notify}
                  />
                )}

                {page === 'profile' && (
                  <ProfileView
                    user={user}
                    onNavigate={navigateTo}
                    onRefreshBootstrap={loadBootstrap}
                    onLogout={handleLogout}
                    notify={notify}
                  />
                )}

                {(page === 'contact' || page === 'about' || page === 'terms' || page === 'privacy') && (
                  <StaticPagesView page={page} settings={settings} notify={notify} />
                )}

                {/* SERVICES HUB (Self-contained sub-services + paginated 6-tab bottom bar) */}
                {page === 'services' && (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => navigateTo('dashboard')}
                          className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                        >
                          <ArrowLeft className="w-4 h-4" />
                          <span>Main Home</span>
                        </button>
                        <div>
                          <p className="text-[11px] font-semibold text-cyan-400">BONGOPLAYAPP SERVICES</p>
                          <h2 className="text-base sm:text-lg font-bold text-white">
                            {serviceSubLabels[servicesSubPage]}
                          </h2>
                        </div>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        Use bottom bar
                      </span>
                    </div>

                    {renderServicesSubContent()}
                  </div>
                )}

                <footer className="pt-8 pb-2 text-center select-none">
                  <p className="text-[10px] tracking-[0.28em] text-slate-500 uppercase font-display">
                    POWERED BY <span className="text-slate-400 font-bold">BONGOPLAYAPP</span>
                  </p>
                </footer>
              </>
            )}
          </main>
        </div>
      )}

      {/* Persistent Audio Player Bar (sits cleanly above bottom tab bar) */}
      <audio
        ref={audioRef}
        onEnded={() => setIsAudioPlaying(false)}
        onPause={() => setIsAudioPlaying(false)}
        onPlay={() => setIsAudioPlaying(true)}
      />
      {user && !isJamalRoute && activeAudio && (
        <div className="fixed bottom-16 inset-x-0 z-30 border-t border-white/10 bg-[#0b0c1b]/95 backdrop-blur-xl px-4 py-2">
          <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Clapperboard className="w-5 h-5 text-cyan-400 shrink-0 hidden sm:block" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">{activeAudio.title}</p>
                <p className="text-[11px] text-slate-400 truncate">
                  {activeAudio.artist_or_director} · {activeAudio.genre}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={toggleAudio}
                className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                {isAudioPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isAudioPlaying ? 'Pause' : 'Play'}</span>
              </button>
              {Boolean(activeAudio.downloadable) && (
                <button
                  onClick={() => triggerAuthorizedMediaDownload(activeAudio, notify)}
                  className="p-2 rounded-lg border border-white/15 text-cyan-300 hover:border-cyan-400/50"
                  title="Download audio"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                onClick={() => {
                  audioRef.current?.pause();
                  setActiveAudio(null);
                  setIsAudioPlaying(false);
                }}
                className="p-1.5 text-slate-400 hover:text-white"
                aria-label="Close audio bar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MAIN 6-TAB BOTTOM NAVIGATION BAR (Home, Movies, Music, 18+, Bots, Profile) */}
      {showMainBottomBar && (
        <nav
          aria-label="Primary Bottom Navigation"
          className="fixed bottom-0 inset-x-0 z-40 h-16 bg-[#070816]/95 backdrop-blur-xl border-t border-white/10"
        >
          <div className="max-w-3xl mx-auto h-full grid grid-cols-6">
            {(
              [
                { id: 'dashboard', label: 'Home', icon: Home },
                { id: 'movies', label: 'Movies', icon: Film },
                { id: 'music', label: 'Music', icon: Music },
                { id: 'adult18', label: '18+', icon: Flame },
                { id: 'bots', label: 'Bots', icon: Bot },
                { id: 'profile', label: 'Profile', icon: UserIcon },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active =
                (tab.id === 'dashboard' && (page === 'dashboard' || page === 'home')) ||
                (tab.id === 'music' && page === 'movies' && moviesTab === 'music') ||
                (tab.id === 'movies' && page === 'movies' && moviesTab !== 'music') ||
                page === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => navigateTo(tab.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                    active ? 'text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tab.id === 'adult18' ? (
                    <span
                      className={`w-8 h-7 rounded-full border flex items-center justify-center transition-colors ${
                        active
                          ? 'bg-rose-500/25 border-rose-400 text-rose-200 shadow-[0_0_12px_rgba(244,63,94,0.45)]'
                          : 'border-rose-500/60 text-rose-400'
                      }`}
                    >
                      <span className="text-[10px] font-extrabold leading-none">18+</span>
                    </span>
                  ) : (
                    <span
                      className={`px-3 py-1 rounded-full transition-colors ${
                        active ? 'bg-violet-600/35 text-cyan-200 shadow-[0_0_14px_rgba(139,92,246,0.35)]' : ''
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                  )}
                  <span className="truncate max-w-full px-0.5">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* MOVIES & ENTERTAINMENT BOTTOM NAVIGATION BAR (Movies, Music, Comedy, Videos) */}
      {inMoviesMode && (
        <nav
          aria-label="Movies Category Bottom Navigation"
          className="fixed bottom-0 inset-x-0 z-40 h-16 bg-[#0b0d1d]/95 backdrop-blur-xl border-t border-violet-500/30"
        >
          <div className="max-w-3xl mx-auto h-full grid grid-cols-5">
            <button
              type="button"
              onClick={() => navigateTo('dashboard')}
              className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-400 hover:text-white transition-colors"
            >
              <span className="px-2.5 py-1 rounded-full">
                <ChevronLeft className="w-4 h-4" />
              </span>
              <span className="truncate max-w-full px-0.5">Nyuma</span>
            </button>
            {(
              [
                { id: 'movies', label: 'Movies', icon: Film },
                { id: 'music', label: 'Music', icon: Music },
                { id: 'comedy', label: 'Comedy', icon: Laugh },
                { id: 'videos', label: 'Videos', icon: Tv },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = moviesTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => openMoviesTab(tab.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                    active ? 'text-cyan-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span
                    className={`px-2.5 py-1 rounded-full transition-colors ${
                      active ? 'bg-violet-600/30 text-cyan-300' : ''
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="truncate max-w-full px-0.5">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* COINS, PREMIUM & HISTORY BOTTOM NAVIGATION BAR */}
      {inWalletMode && (
        <nav
          aria-label="Coins Category Bottom Navigation"
          className="fixed bottom-0 inset-x-0 z-40 h-16 bg-[#0b0d1d]/95 backdrop-blur-xl border-t border-amber-400/30"
        >
          <div className="max-w-3xl mx-auto h-full grid grid-cols-4">
            <button
              type="button"
              onClick={() => navigateTo('dashboard')}
              className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-400 hover:text-white transition-colors"
            >
              <span className="px-2.5 py-1 rounded-full">
                <ChevronLeft className="w-4 h-4" />
              </span>
              <span className="truncate max-w-full px-0.5">Nyuma</span>
            </button>
            {(
              [
                { id: 'coins', label: 'Coins', icon: Coins },
                { id: 'premium', label: 'Premium', icon: Crown },
                { id: 'history', label: 'History', icon: Receipt },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = walletTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => openWalletTab(tab.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                    active ? 'text-amber-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span
                    className={`px-2.5 py-1 rounded-full transition-colors ${
                      active ? 'bg-amber-400/20 text-amber-300' : ''
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="truncate max-w-full px-0.5">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* WHATSAPP-STYLE SERVICES BOTTOM NAVIGATION BAR */}
      {inServicesMode && (
        <nav
          aria-label="Services Bottom Navigation"
          className="fixed bottom-0 inset-x-0 z-40 h-16 bg-[#0b0d1d]/95 backdrop-blur-xl border-t border-cyan-500/25"
        >
          <div className="max-w-3xl mx-auto h-full grid grid-cols-6">
            <button
              type="button"
              onClick={() => navigateTo('dashboard')}
              className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-400 hover:text-white transition-colors"
            >
              <span className="px-2.5 py-1 rounded-full">
                <ChevronLeft className="w-4 h-4" />
              </span>
              <span className="truncate max-w-full px-0.5">Nyuma</span>
            </button>
            {(
              [
                { id: 'store', label: 'Store', icon: ShoppingBag },
                { id: 'wallpapers', label: 'Wallpapers', icon: Image },
                { id: 'channels', label: 'Channels', icon: MessageCircle },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = servicesSubPage === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => openServiceSubPage(tab.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                    active ? 'text-cyan-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span className={`px-2.5 py-1 rounded-full ${active ? 'bg-cyan-500/20 text-cyan-300' : ''}`}>
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="truncate max-w-full px-0.5">{tab.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => navigateTo('wallet')}
              className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-amber-300 hover:text-amber-200 transition-colors"
            >
              <span className="px-2.5 py-1 rounded-full bg-amber-400/15">
                <Coins className="w-4 h-4" />
              </span>
              <span className="truncate max-w-full px-0.5">Coins</span>
            </button>
            <button
              type="button"
              onClick={() => openServiceSubPage('contact')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                servicesSubPage === 'contact' ? 'text-cyan-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <span
                className={`px-2.5 py-1 rounded-full ${
                  servicesSubPage === 'contact' ? 'bg-cyan-500/20 text-cyan-300' : ''
                }`}
              >
                <LifeBuoy className="w-4 h-4" />
              </span>
              <span className="truncate max-w-full px-0.5">Support</span>
            </button>
          </div>
        </nav>
      )}

      {/* Small Floating Santa & Gifts Widget */}
      {!isJamalRoute &&
        !showChristmasSplash &&
        !activeVideo &&
        !(page === 'movies' && moviesTab === 'comedy') && (
          <FloatingSantaWidget
            liftForAudio={Boolean(activeAudio)}
            onReplaySplash={() => setShowChristmasSplash(true)}
          />
        )}

      {/* Premium Unlock / HarakaPay Modal */}
      {bootstrap && (
        <PremiumUnlockModal
          open={premiumModal.open}
          title={premiumModal.title}
          posterUrl={premiumModal.posterUrl}
          user={user}
          plans={bootstrap.plans}
          settings={settings}
          harakaPayConfigured={Boolean(bootstrap.harakaPayStatus?.configured)}
          onClose={() => setPremiumModal({ open: false })}
          onRequireAuth={() => {
            setPremiumModal({ open: false });
            openFullAuthPage();
          }}
          onRefreshBootstrap={loadBootstrap}
          notify={notify}
        />
      )}

      {/* Toast Notifications */}
      <div className="fixed top-20 right-4 z-50 space-y-2 max-w-sm w-full pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto px-4 py-3 rounded-xl border text-xs font-medium shadow-lg backdrop-blur-xl ${
              t.kind === 'success'
                ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200'
                : t.kind === 'error'
                ? 'bg-rose-950/90 border-rose-500/40 text-rose-200'
                : 'bg-slate-900/95 border-cyan-500/40 text-cyan-100'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}
