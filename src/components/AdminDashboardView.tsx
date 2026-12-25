import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bot,
  CheckCircle2,
  CreditCard,
  Database,
  Download,
  Film,
  KeyRound,
  Link2,
  LogOut,
  Megaphone,
  Menu,
  RefreshCw,
  Settings,
  Shield,
  ShoppingBag,
  Tag,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatDuration, formatTzs, getAuthToken, setAuthToken } from '../lib/api.ts';
import type {
  Advertisement,
  Announcement,
  BotDeployment,
  BotTemplate,
  ChannelItem,
  DigitalProduct,
  HarakaPayStatus,
  HerokuStatus,
  MediaItem,
  SubscriptionPlan,
  SupabaseStatus,
  Transaction,
  User,
} from '../types.ts';

interface AdminOverview {
  analytics: {
    totalUsers: number;
    totalRevenueTzs: number;
    verifiedDepositsTzs: number;
    activeBotsCount: number;
    activeSubscriptions: number;
  };
  users: User[];
  transactions: Transaction[];
  bots: BotDeployment[];
  botTemplates: BotTemplate[];
  coupons: Array<{
    id: number;
    code: string;
    discount_percent: number;
    max_uses: number;
    used_count: number;
    expires_at: string;
  }>;
  plans: SubscriptionPlan[];
  auditLogs: Array<{
    id: number;
    transaction_id: number;
    event_type: string;
    provider: string;
    signature_valid: number;
    created_at: string;
  }>;
  contactMessages: Array<{
    id: number;
    name: string;
    email: string;
    subject: string;
    message: string;
    created_at: string;
  }>;
  settings: Record<string, string>;
  herokuStatus: HerokuStatus;
  harakaPayStatus?: HarakaPayStatus;
  supabaseStatus: SupabaseStatus;
}

type AdminTab =
  | 'overview'
  | 'users'
  | 'media'
  | 'store'
  | 'bots'
  | 'payments'
  | 'marketing'
  | 'settings';

export function AdminDashboardView({
  user,
  media,
  products,
  announcements,
  advertisements,
  channels,
  onExitAdmin,
  onLogout,
  onRefreshBootstrap,
  notify,
}: {
  user: User | null;
  media: MediaItem[];
  products: DigitalProduct[];
  announcements: Announcement[];
  advertisements: Advertisement[];
  channels: ChannelItem[];
  onExitAdmin: () => void;
  onLogout: () => Promise<void>;
  onRefreshBootstrap: () => Promise<void>;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [overviewError, setOverviewError] = useState('');
  const [harakaBalance, setHarakaBalance] = useState<{
    walletBalance: number;
    floatBalance: number;
  } | null>(null);
  const [loadingHarakaBalance, setLoadingHarakaBalance] = useState(false);

  // Admin Login Form state
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // Forms state
  const [walletCreditInputs, setWalletCreditInputs] = useState<Record<number, string>>({});
  const [coinsCreditInputs, setCoinsCreditInputs] = useState<Record<number, string>>({});

  // Media add form (upload or external link with metadata auto-fetch)
  const [mediaType, setMediaType] = useState<'movie' | 'music' | 'comedy' | 'video' | 'adult18'>('movie');
  const [mediaSourceMode, setMediaSourceMode] = useState<'link' | 'upload'>('link');
  const [mediaLinkInput, setMediaLinkInput] = useState('');
  const [fetchingMediaMeta, setFetchingMediaMeta] = useState(false);
  const [uploadingMediaFile, setUploadingMediaFile] = useState(false);
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaPosterUrl, setMediaPosterUrl] = useState('');
  const [mediaStreamUrl, setMediaStreamUrl] = useState('');
  const [mediaDownloadUrl, setMediaDownloadUrl] = useState('');
  const [mediaDurationSec, setMediaDurationSec] = useState('0');
  const [mediaCategory, setMediaCategory] = useState('Originals');
  const [mediaGenre, setMediaGenre] = useState('Featured');
  const [mediaCreator, setMediaCreator] = useState('BongoPlayApp Studio');
  const [mediaAccess, setMediaAccess] = useState<'FREE' | 'PREMIUM' | 'VIP'>('FREE');
  const [mediaDesc, setMediaDesc] = useState('');

  // Product & Wallpaper add form
  const [prodTitle, setProdTitle] = useState('');
  const [prodCat, setProdCat] = useState<'wallpaper' | 'app' | 'template' | 'tutorial' | 'resource'>('tutorial');
  const [prodPrice, setProdPrice] = useState('0');
  const [prodTier, setProdTier] = useState<'FREE' | 'PREMIUM' | 'VIP'>('FREE');
  const [prodFile, setProdFile] = useState('');
  const [prodSizeLabel, setProdSizeLabel] = useState('Web Link');
  const [prodPreviewUrl, setProdPreviewUrl] = useState('');
  const [prodExternalUrl, setProdExternalUrl] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [uploadingProdImg, setUploadingProdImg] = useState(false);
  const [uploadingProdFile, setUploadingProdFile] = useState(false);
  const [storeFilter, setStoreFilter] = useState<'all' | 'store' | 'wallpaper'>('all');

  // Bot Templates form
  const [tplRepoUrl, setTplRepoUrl] = useState('');
  const [tplName, setTplName] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [tplAvatarUrl, setTplAvatarUrl] = useState('');
  const [tplPairUrl, setTplPairUrl] = useState('');
  const [tplPairDrafts, setTplPairDrafts] = useState<Record<number, string>>({});
  const [fetchingTplMeta, setFetchingTplMeta] = useState(false);

  // Coupon form
  const [couponCode, setCouponCode] = useState('');
  const [couponPct, setCouponPct] = useState('15');

  // Announcement & Ad & Channel forms
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [adTitle, setAdTitle] = useState('');
  const [adSub, setAdSub] = useState('');
  const [adCtaLabel, setAdCtaLabel] = useState('Join Channel');
  const [adExternalUrl, setAdExternalUrl] = useState('');
  const [chName, setChName] = useState('');
  const [chPlatform, setChPlatform] = useState<'whatsapp' | 'telegram' | 'youtube' | 'instagram' | 'x'>('whatsapp');
  const [chUrl, setChUrl] = useState('');
  const [chImageUrl, setChImageUrl] = useState('');
  const [chDesc, setChDesc] = useState('');
  const [fetchingChMeta, setFetchingChMeta] = useState(false);

  // Settings & Heroku API Key / Team / Supabase
  const [siteName, setSiteName] = useState('BongoPlayApp');
  const [tagline, setTagline] = useState('ONE PLATFORM. UNLIMITED DIGITAL EXPERIENCE.');
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [contactEmail, setContactEmail] = useState('support@bongoplayapp.com');
  const [contactPhone, setContactPhone] = useState('+255 798 172 655');
  const [herokuRegion, setHerokuRegion] = useState('us');
  const [herokuTeam, setHerokuTeam] = useState('new-team2028');
  const [herokuApiKeyInput, setHerokuApiKeyInput] = useState('');
  const [testingHeroku, setTestingHeroku] = useState(false);
  const [detectedTeams, setDetectedTeams] = useState<string[]>([]);
  const [supabaseUrlInput, setSupabaseUrlInput] = useState('https://egrlorbefptkndwazduz.supabase.co');
  const [supabaseKeyInput, setSupabaseKeyInput] = useState('');
  const [testingSupabase, setTestingSupabase] = useState(false);
  const [syncingSupabase, setSyncingSupabase] = useState(false);
  const [supabaseTestResult, setSupabaseTestResult] = useState<{
    ok: boolean;
    readyTables: string[];
    missingTables: string[];
    error?: string;
  } | null>(null);
  const [adminSidebarOpen, setAdminSidebarOpen] = useState(false);

  const isAuthorizedAdmin =
    user && ['admin', 'super_admin', 'moderator'].includes(user.role);

  async function loadOverview() {
    if (!isAuthorizedAdmin) return;
    setLoading(true);
    setOverviewError('');
    try {
      const res = await apiFetch<AdminOverview>('/api/admin/overview');
      setOverview(res);
      setSiteName(res.settings.site_name || 'BongoPlayApp');
      setTagline(res.settings.tagline || '');
      setMaintenanceMode(res.settings.maintenance_mode === 'true');
      setContactEmail(res.settings.contact_email || '');
      setContactPhone(res.settings.contact_phone || '+255 798 172 655');
      setHerokuRegion(res.settings.heroku_default_region || 'us');
      setHerokuTeam(res.settings.heroku_team || 'new-team2028');
      setSupabaseUrlInput(res.settings.supabase_url || res.supabaseStatus?.url || 'https://egrlorbefptkndwazduz.supabase.co');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load admin overview';
      setOverviewError(msg);
      notify('error', msg);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (isAuthorizedAdmin) {
      void loadOverview();
    }
  }, [user?.id, user?.role]);

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError('');
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/jamal/login', {
        method: 'POST',
        body: JSON.stringify({ username: adminUsername, password: adminPassword }),
      });
      setAuthToken(res.token);
      setAdminPassword('');
      await onRefreshBootstrap();
      notify('success', 'Administrator session authenticated.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid administrator credentials.';
      setLoginError(msg);
      notify('error', msg);
    } finally {
      setLoggingIn(false);
    }
  }

  async function checkHarakaBalance() {
    setLoadingHarakaBalance(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        walletBalance: number;
        floatBalance: number;
      }>('/api/admin/harakapay/balance');
      setHarakaBalance({
        walletBalance: Number(res.walletBalance || 0),
        floatBalance: Number(res.floatBalance || 0),
      });
      notify('success', 'Salio la HarakaPay limesasishwa.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Imeshindwa kuangalia salio la HarakaPay.');
    } finally {
      setLoadingHarakaBalance(false);
    }
  }

  async function updateUser(id: number, patch: Record<string, unknown>) {
    try {
      await apiFetch(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      notify('success', 'User updated.');
      await Promise.all([loadOverview(), onRefreshBootstrap()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'User update failed');
    }
  }

  async function fetchMediaMetadata() {
    if (!mediaLinkInput.trim()) {
      notify('error', 'Paste a media or Google Drive link first.');
      return;
    }
    setFetchingMediaMeta(true);
    try {
      const res = await apiFetch<{
        title: string;
        description: string;
        posterUrl: string;
        streamUrl: string;
        downloadUrl: string;
        durationSec: number;
        creator: string;
      }>('/api/admin/fetch-url-metadata', {
        method: 'POST',
        body: JSON.stringify({ url: mediaLinkInput.trim() }),
      });
      if (res.title) setMediaTitle(res.title);
      if (res.posterUrl) setMediaPosterUrl(res.posterUrl);
      if (res.streamUrl) setMediaStreamUrl(res.streamUrl);
      if (res.downloadUrl) setMediaDownloadUrl(res.downloadUrl);
      if (res.durationSec) setMediaDurationSec(String(res.durationSec));
      if (res.creator) setMediaCreator(res.creator);
      if (res.description && !mediaDesc) setMediaDesc(res.description);
      notify('success', `Fetched title, thumbnail & stream link for "${res.title}".`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not fetch link metadata.');
    } finally {
      setFetchingMediaMeta(false);
    }
  }

  function handleMediaFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 40 * 1024 * 1024) {
      notify('error', 'File must be 40 MB or smaller.');
      return;
    }
    // Extract duration locally for audio/video
    const objectUrl = URL.createObjectURL(file);
    const probeEl = document.createElement(file.type.startsWith('audio/') ? 'audio' : 'video');
    probeEl.preload = 'metadata';
    probeEl.src = objectUrl;
    probeEl.onloadedmetadata = () => {
      if (Number.isFinite(probeEl.duration) && probeEl.duration > 0) {
        setMediaDurationSec(String(Math.round(probeEl.duration)));
      }
      URL.revokeObjectURL(objectUrl);
    };
    probeEl.onerror = () => URL.revokeObjectURL(objectUrl);

    if (!mediaTitle) {
      setMediaTitle(file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
    }

    setUploadingMediaFile(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiFetch<{ url: string; sizeMb: string }>('/api/admin/media/upload', {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            fileBase64: reader.result,
            kind: 'media',
          }),
        });
        setMediaStreamUrl(res.url);
        setMediaDownloadUrl(res.url);
        notify('success', `Uploaded ${file.name} (${res.sizeMb} MB) ready to publish.`);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Media upload failed');
      } finally {
        setUploadingMediaFile(false);
      }
    };
    reader.readAsDataURL(file);
  }

  function handlePosterFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiFetch<{ url: string }>('/api/admin/media/upload', {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            fileBase64: reader.result,
            kind: 'poster',
          }),
        });
        setMediaPosterUrl(res.url);
        notify('success', 'Thumbnail / logo uploaded.');
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Poster upload failed');
      }
    };
    reader.readAsDataURL(file);
  }

  async function addMedia(e: React.FormEvent) {
    e.preventDefault();
    const resolvedStream = mediaStreamUrl.trim() || mediaLinkInput.trim();
    if (!resolvedStream) {
      notify('error', 'Upload a file or paste a stream URL first.');
      return;
    }
    try {
      await apiFetch('/api/admin/media', {
        method: 'POST',
        body: JSON.stringify({
          type: mediaType,
          title: mediaTitle,
          category: mediaCategory,
          genre: mediaGenre,
          artistOrDirector: mediaCreator,
          accessLevel: mediaAccess,
          posterUrl: mediaPosterUrl,
          streamUrl: resolvedStream,
          downloadUrl: mediaDownloadUrl,
          durationSec: Number(mediaDurationSec) || 0,
          description: mediaDesc || mediaTitle,
          isTrending: true,
        }),
      });
      setMediaTitle('');
      setMediaLinkInput('');
      setMediaPosterUrl('');
      setMediaStreamUrl('');
      setMediaDownloadUrl('');
      setMediaDurationSec('0');
      setMediaDesc('');
      notify('success', 'Media item published.');
      await Promise.all([loadOverview(), onRefreshBootstrap()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to add media');
    }
  }

  async function removeMedia(id: number) {
    await apiFetch(`/api/admin/media/${id}`, { method: 'DELETE' });
    notify('info', 'Media item removed.');
    await Promise.all([loadOverview(), onRefreshBootstrap()]);
  }

  function handleProductImageSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      notify('error', 'Picha lazima iwe chini ya 20 MB.');
      return;
    }
    if (!prodTitle) {
      setProdTitle(file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
    }
    if (prodCat === 'wallpaper') {
      setProdFile(file.name);
      setProdSizeLabel(`${(file.size / (1024 * 1024)).toFixed(1)} MB · 4K HD`);
    }
    setUploadingProdImg(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiFetch<{ url: string }>('/api/admin/media/upload', {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            fileBase64: reader.result,
            kind: 'poster',
          }),
        });
        setProdPreviewUrl(res.url);
        notify('success', `Picha "${file.name}" imepakiwa!`);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Imeshindwa kupakia picha.');
      } finally {
        setUploadingProdImg(false);
      }
    };
    reader.readAsDataURL(file);
  }

  function handleProductFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 40 * 1024 * 1024) {
      notify('error', 'Faili lazima liwe chini ya 40 MB.');
      return;
    }
    setProdFile(file.name);
    setProdSizeLabel(`${(file.size / (1024 * 1024)).toFixed(1)} MB`);
    if (!prodTitle) {
      setProdTitle(file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
    }
    setUploadingProdFile(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiFetch<{ url: string; sizeMb: string }>('/api/admin/media/upload', {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            fileBase64: reader.result,
            kind: 'store',
          }),
        });
        setProdExternalUrl(res.url);
        setProdSizeLabel(`${res.sizeMb} MB`);
        notify('success', `Faili "${file.name}" limepakiwa!`);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Imeshindwa kupakia faili.');
      } finally {
        setUploadingProdFile(false);
      }
    };
    reader.readAsDataURL(file);
  }

  async function addProduct(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/products', {
        method: 'POST',
        body: JSON.stringify({
          title: prodTitle,
          category: prodCat,
          priceTzs: Number(prodPrice) || 0,
          requiredTier: prodTier,
          fileName: prodFile || undefined,
          fileSizeLabel: prodSizeLabel || (prodExternalUrl ? 'Web Link' : '4K HD'),
          previewUrl: prodPreviewUrl.trim(),
          externalUrl: prodExternalUrl.trim(),
          description: prodDesc,
        }),
      });
      setProdTitle('');
      setProdDesc('');
      setProdPreviewUrl('');
      setProdExternalUrl('');
      setProdFile('');
      notify('success', prodCat === 'wallpaper' ? 'Wallpaper imechapishwa!' : 'Bidhaa / Link imechapishwa!');
      await Promise.all([loadOverview(), onRefreshBootstrap()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to publish product');
    }
  }

  async function removeProduct(id: number) {
    await apiFetch(`/api/admin/products/${id}`, { method: 'DELETE' });
    notify('info', 'Product deleted.');
    await Promise.all([loadOverview(), onRefreshBootstrap()]);
  }

  async function updatePlan(plan: SubscriptionPlan, priceTzs: number, maxBots: number) {
    try {
      await apiFetch(`/api/admin/plans/${plan.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: plan.name,
          priceTzs,
          maxBots,
          ramMb: plan.ram_mb,
        }),
      });
      notify('success', `Updated pricing for ${plan.name}.`);
      await Promise.all([loadOverview(), onRefreshBootstrap()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Plan update failed');
    }
  }

  async function createCoupon(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({ code: couponCode, discountPercent: Number(couponPct) }),
      });
      setCouponCode('');
      notify('success', 'Coupon created.');
      await loadOverview();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Coupon error');
    }
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          siteName,
          tagline,
          maintenanceMode,
          contactEmail,
          contactPhone,
          herokuDefaultRegion: herokuRegion,
          herokuTeam,
          herokuApiKey: herokuApiKeyInput || undefined,
          supabaseUrl: supabaseUrlInput.trim() || undefined,
          supabaseServiceRoleKey: supabaseKeyInput.trim() || undefined,
        }),
      });
      setHerokuApiKeyInput('');
      setSupabaseKeyInput('');
      notify('success', 'Platform, Heroku & Supabase settings saved securely.');
      await Promise.all([loadOverview(), onRefreshBootstrap()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Settings save failed');
    }
  }

  async function testSupabase() {
    setTestingSupabase(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        url?: string;
        readyTables: string[];
        missingTables: string[];
        error?: string;
      }>('/api/admin/supabase/test', {
        method: 'POST',
        body: JSON.stringify({
          supabaseUrl: supabaseUrlInput.trim() || undefined,
          supabaseServiceRoleKey: supabaseKeyInput.trim() || undefined,
        }),
      });
      setSupabaseTestResult(res);
      if (res.ok) {
        notify(
          res.missingTables.length === 0 ? 'success' : 'info',
          res.missingTables.length === 0
            ? `Supabase connected! All ${res.readyTables.length} tables ready.`
            : `Supabase key verified (${res.readyTables.length} tables ready, ${res.missingTables.length} need SQL setup).`,
        );
      } else {
        notify('error', res.error || 'Supabase connection failed.');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Supabase test failed.');
    } finally {
      setTestingSupabase(false);
    }
  }

  async function syncSupabase() {
    setSyncingSupabase(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        syncedCounts: Record<string, number>;
        errors: string[];
      }>('/api/admin/supabase/sync', { method: 'POST' });
      if (res.ok) {
        const totalRows = Object.values(res.syncedCounts).reduce((a, b) => a + b, 0);
        notify('success', `Synced ${totalRows} records across all tables to Supabase.`);
      } else {
        notify('error', res.errors[0] || 'Partial Supabase sync error. Run supabase_schema.sql in Supabase SQL Editor first.');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Supabase sync failed');
    } finally {
      setSyncingSupabase(false);
    }
  }

  async function testHeroku() {
    setTestingHeroku(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        email?: string;
        team?: string;
        teams?: string[];
        error?: string;
      }>('/api/admin/heroku/test', {
        method: 'POST',
        body: JSON.stringify({
          herokuApiKey: herokuApiKeyInput || undefined,
          herokuTeam: herokuTeam || undefined,
        }),
      });
      if (res.teams) {
        setDetectedTeams(res.teams);
      }
      if (res.ok) {
        const teamLabel = res.team ? ` · Team: ${res.team}` : '';
        notify('success', `Heroku API verified! Account: ${res.email || 'Active'}${teamLabel}`);
      } else {
        notify('error', res.error || 'Heroku verification failed.');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Heroku test error');
    } finally {
      setTestingHeroku(false);
    }
  }

  async function downloadBackup() {
    const token = getAuthToken();
    const res = await fetch('/api/admin/backup', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      notify('error', 'Backup export failed.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bongoplayapp-backup-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify('success', 'Platform database backup downloaded.');
  }

  const pendingCount = overview
    ? overview.transactions.filter((t) => t.status === 'pending').length
    : 0;

  const sidebarGroups: Array<{
    title: string;
    items: Array<{ id: AdminTab; label: string; icon: React.ReactNode; badge?: number }>;
  }> = [
    {
      title: 'Operations',
      items: [
        { id: 'overview', label: 'Analytics & Approvals', icon: <Activity className="w-4 h-4" />, badge: pendingCount },
        { id: 'users', label: 'Users & Wallets', icon: <Users className="w-4 h-4" /> },
        { id: 'bots', label: 'Bot Deployments', icon: <Bot className="w-4 h-4" /> },
      ],
    },
    {
      title: 'Content & Store',
      items: [
        { id: 'media', label: 'Movies & Music', icon: <Film className="w-4 h-4" /> },
        { id: 'store', label: 'Digital Store', icon: <ShoppingBag className="w-4 h-4" /> },
        { id: 'marketing', label: 'Ads & Channels', icon: <Megaphone className="w-4 h-4" /> },
      ],
    },
    {
      title: 'Finance & Infrastructure',
      items: [
        { id: 'payments', label: 'Pricing', icon: <CreditCard className="w-4 h-4" /> },
        { id: 'settings', label: 'Heroku Team & Site', icon: <Settings className="w-4 h-4" /> },
      ],
    },
  ];

  const selectAdminTab = (next: AdminTab) => {
    setTab(next);
    setAdminSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (!isAuthorizedAdmin) {
    return (
      <div className="min-h-[68vh] flex items-center justify-center px-4 py-10">
        <div className="jamali-surface-elevated rounded-2xl p-6 sm:p-8 w-full max-w-md space-y-6 border border-amber-400/20">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center mx-auto">
              <Shield className="w-6 h-6 text-amber-300" />
            </div>
            <p className="text-xs font-semibold text-amber-300 tracking-wide uppercase">
              BONGOPLAYAPP CONTROL PANEL
            </p>
            <h1 className="text-2xl font-bold text-white">Administrator Sign In</h1>
            <p className="text-xs text-slate-400">
              {user
                ? `Umeingia kama "${user.email}" (${user.role}). Ingia na akaunti ya Admin kufungua panel.`
                : 'Ingiza username na password ya Admin kufungua dashboard ya usimamizi.'}
            </p>
          </div>

          {loginError && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
              <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleAdminLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Admin Username
              </label>
              <input
                type="text"
                required
                autoComplete="username"
                value={adminUsername}
                onChange={(e) => setAdminUsername(e.target.value)}
                placeholder="Enter admin username"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Admin Password
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Enter admin password"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
            </div>

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 disabled:opacity-50 text-slate-950 text-sm font-bold flex items-center justify-center gap-2 transition-all"
            >
              <KeyRound className="w-4 h-4" />
              <span>{loggingIn ? 'Authenticating...' : 'Sign In to Admin Panel'}</span>
            </button>
          </form>

          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full py-2.5 rounded-xl border border-white/10 hover:border-white/25 text-xs font-medium text-slate-300 flex items-center justify-center gap-2 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Website</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-row gap-8 items-start">
      {/* Desktop Admin Sidebar Navigation */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col justify-between jamali-surface rounded-2xl p-4 space-y-6 sticky top-24">
        <div className="space-y-5">
          <div className="px-2 pb-3 border-b border-white/10">
            <p className="text-[11px] font-semibold text-amber-300 tracking-wide">CONTROL PANEL</p>
            <p className="text-sm font-bold text-white mt-0.5 truncate">{user?.name}</p>
          </div>

          {sidebarGroups.map((group) => (
            <div key={group.title} className="space-y-1">
              <p className="px-3 text-[11px] font-semibold text-slate-500 tracking-wide">
                {group.title}
              </p>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  onClick={() => selectAdminTab(item.id)}
                  className={`w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between gap-2 transition-colors ${
                    tab === item.id
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[10px] font-bold tabular-nums">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ))}
        </div>

        <div className="space-y-2 pt-3 border-t border-white/10">
          <button
            onClick={downloadBackup}
            className="w-full px-3 py-2 rounded-xl border border-white/10 hover:border-cyan-400/50 text-xs font-medium text-slate-200 flex items-center gap-2"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>Export Backup JSON</span>
          </button>
          <button
            onClick={onExitAdmin}
            className="w-full px-3 py-2 rounded-xl border border-white/10 hover:border-white/30 text-xs font-medium text-slate-200 flex items-center gap-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Website</span>
          </button>
          <button
            onClick={() => void onLogout()}
            className="w-full px-3 py-2 rounded-xl border border-rose-500/30 hover:bg-rose-500/10 text-xs font-medium text-rose-300 flex items-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Admin Slide-out Sidebar */}
      {adminSidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-black/75 backdrop-blur-sm flex">
          <div className="w-72 bg-[#0b0c18] border-r border-white/10 p-5 overflow-y-auto space-y-6">
            <div className="flex items-center justify-between">
              <span className="font-display font-bold text-amber-300 text-sm">ADMIN MENU</span>
              <button onClick={() => setAdminSidebarOpen(false)} className="p-1.5 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            {sidebarGroups.map((group) => (
              <div key={group.title} className="space-y-1">
                <p className="px-2 text-[11px] font-semibold text-slate-500">{group.title}</p>
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => selectAdminTab(item.id)}
                    className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2 ${
                      tab === item.id ? 'bg-violet-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {item.badge && item.badge > 0 ? (
                      <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[10px] font-bold">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            ))}
            <div className="space-y-2 pt-3 border-t border-white/10">
              <button
                onClick={downloadBackup}
                className="w-full px-3 py-2 rounded-xl border border-white/10 text-xs text-slate-200 flex items-center gap-2"
              >
                <Download className="w-3.5 h-3.5 text-cyan-400" />
                <span>Export Backup JSON</span>
              </button>
              <button
                onClick={onExitAdmin}
                className="w-full px-3 py-2 rounded-xl border border-white/10 text-xs text-slate-200 flex items-center gap-2"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Website</span>
              </button>
              <button
                onClick={() => void onLogout()}
                className="w-full px-3 py-2 rounded-xl border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
          <div className="flex-1" onClick={() => setAdminSidebarOpen(false)} />
        </div>
      )}

      {/* Main Admin Workspace */}
      <div className="flex-1 min-w-0 w-full space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setAdminSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-white/5 border border-white/10 text-slate-200"
              aria-label="Open admin menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div>
              <p className="text-xs font-medium text-amber-300">BONGOPLAYAPP ADMIN</p>
              <h1 className="text-2xl sm:text-3xl font-bold text-white">
                {sidebarGroups.flatMap((g) => g.items).find((i) => i.id === tab)?.label || 'Operations'}
              </h1>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

      {loading && !overview ? (
        <div className="jamali-surface rounded-2xl p-10 text-center text-sm text-slate-400">
          Loading control panel metrics...
        </div>
      ) : null}

      {!loading && overviewError && !overview ? (
        <div className="jamali-surface rounded-2xl p-8 text-center space-y-4 border border-rose-500/30">
          <XCircle className="w-8 h-8 text-rose-400 mx-auto" />
          <p className="text-sm text-rose-200">{overviewError}</p>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white"
          >
            Retry Loading Admin Panel
          </button>
        </div>
      ) : null}

      {/* ANALYTICS OVERVIEW */}
      {tab === 'overview' && overview && (
        <div className="space-y-8">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="jamali-surface rounded-xl p-5">
              <p className="text-xs text-slate-400">Total Revenue</p>
              <p className="text-xl font-bold text-white mt-1 tabular-nums">
                {formatTzs(overview.analytics.totalRevenueTzs)}
              </p>
            </div>
            <div className="jamali-surface rounded-xl p-5">
              <p className="text-xs text-slate-400">Verified Deposits</p>
              <p className="text-xl font-bold text-cyan-400 mt-1 tabular-nums">
                {formatTzs(overview.analytics.verifiedDepositsTzs)}
              </p>
            </div>
            <div className="jamali-surface rounded-xl p-5">
              <p className="text-xs text-slate-400">Registered Users</p>
              <p className="text-xl font-bold text-white mt-1 tabular-nums">
                {overview.analytics.totalUsers}
              </p>
            </div>
            <div className="jamali-surface rounded-xl p-5">
              <p className="text-xs text-slate-400">Active Bots</p>
              <p className="text-xl font-bold text-amber-300 mt-1 tabular-nums">
                {overview.analytics.activeBotsCount}
              </p>
            </div>
            <div className="jamali-surface rounded-xl p-5">
              <p className="text-xs text-slate-400">Active Subscriptions</p>
              <p className="text-xl font-bold text-emerald-400 mt-1 tabular-nums">
                {overview.analytics.activeSubscriptions}
              </p>
            </div>
          </div>

          <div className="jamali-surface rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-white">Malipo ya Automatic (HarakaPay)</h2>
              <div className="flex flex-wrap items-center gap-2">
                {overview.harakaPayStatus?.configured && (
                  <button
                    type="button"
                    onClick={() => void checkHarakaBalance()}
                    disabled={loadingHarakaBalance}
                    className="px-3 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-[11px] font-semibold text-cyan-200 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingHarakaBalance ? 'animate-spin' : ''}`} />
                    <span>{loadingHarakaBalance ? 'Inakagua...' : 'Angalia Salio'}</span>
                  </button>
                )}
                <span
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                    overview.harakaPayStatus?.configured
                      ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-400/30 text-amber-300'
                  }`}
                >
                  {overview.harakaPayStatus?.configured ? 'HarakaPay Connected' : 'Needs HARAKAPAY_API_KEY'}
                </span>
              </div>
            </div>
            <p className="text-xs text-slate-400">
              Malipo yote hufanyika automatic kupitia HarakaPay USSD Push — wallet, Coins, na orders zina-update mara moja.
            </p>
            {harakaBalance && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl bg-white/5 border border-emerald-400/20">
                  <p className="text-[11px] text-slate-400">HarakaPay Wallet Balance</p>
                  <p className="text-base font-bold text-emerald-300 tabular-nums mt-0.5">
                    {formatTzs(harakaBalance.walletBalance)}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-white/5 border border-cyan-400/20">
                  <p className="text-[11px] text-slate-400">HarakaPay Float Balance</p>
                  <p className="text-base font-bold text-cyan-300 tabular-nums mt-0.5">
                    {formatTzs(harakaBalance.floatBalance)}
                  </p>
                </div>
              </div>
            )}
            <div className="divide-y divide-white/10 text-xs">
              {overview.transactions.slice(0, 5).map((tx) => (
                <div key={tx.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-white">
                    {formatTzs(tx.net_amount_tzs)} · {tx.provider.toUpperCase()} · {tx.type.toUpperCase()}
                  </p>
                  <span className={`text-xs font-semibold ${tx.status === 'verified' ? 'text-emerald-300' : tx.status === 'pending' ? 'text-amber-300' : 'text-rose-300'}`}>
                    {tx.status.toUpperCase()} · {tx.reference}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="jamali-surface rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-bold text-white">Recent Payment Audit Logs</h2>
              <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                {overview.auditLogs.map((log) => (
                  <div key={log.id} className="p-3 rounded-lg bg-white/5 flex items-center justify-between">
                    <div>
                      <p className="font-medium text-white">{log.event_type}</p>
                      <p className="text-slate-400">
                        {log.provider} · TX #{log.transaction_id} · {log.created_at}
                      </p>
                    </div>
                    <span className={log.signature_valid ? 'text-emerald-400' : 'text-rose-400'}>
                      {log.signature_valid ? 'SIG VALID' : 'INVALID'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="jamali-surface rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-bold text-white">Recent Contact Inquiries</h2>
              <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                {overview.contactMessages.length === 0 ? (
                  <p className="text-slate-400">No contact inquiries yet.</p>
                ) : (
                  overview.contactMessages.map((msg) => (
                    <div key={msg.id} className="p-3 rounded-lg bg-white/5 space-y-1">
                      <p className="font-semibold text-white">
                        {msg.subject} <span className="text-slate-400 font-normal">({msg.email})</span>
                      </p>
                      <p className="text-slate-300">{msg.message}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* USER MANAGEMENT */}
      {tab === 'users' && overview && (
        <div className="jamali-surface rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400">
                <tr>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Tier</th>
                  <th className="py-3 px-4 text-right">Coins</th>
                  <th className="py-3 px-4 text-right">Add Coins</th>
                  <th className="py-3 px-4 text-right">Wallet (TZS)</th>
                  <th className="py-3 px-4 text-right">Credit Wallet</th>
                  <th className="py-3 px-4 text-right">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {overview.users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-white">{u.name}</p>
                      <p className="text-slate-400">{u.email}</p>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        onChange={(e) => void updateUser(u.id, { role: e.target.value })}
                        className="px-2 py-1 rounded bg-[#0c0d1b] border border-white/10 text-white"
                      >
                        <option value="user">user</option>
                        <option value="moderator">moderator</option>
                        <option value="admin">admin</option>
                        <option value="super_admin">super_admin</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={u.tier}
                        onChange={(e) => void updateUser(u.id, { tier: e.target.value })}
                        className="px-2 py-1 rounded bg-[#0c0d1b] border border-white/10 text-white"
                      >
                        <option value="FREE">FREE</option>
                        <option value="PREMIUM">PREMIUM</option>
                        <option value="VIP">VIP</option>
                      </select>
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-amber-300 tabular-nums">
                      {u.coins_balance ?? 0}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          placeholder="10"
                          value={coinsCreditInputs[u.id] || ''}
                          onChange={(e) =>
                            setCoinsCreditInputs((prev) => ({ ...prev, [u.id]: e.target.value }))
                          }
                          className="w-16 px-2 py-1 rounded bg-white/5 border border-white/10 text-white font-mono"
                        />
                        <button
                          onClick={() => {
                            const delta = Number(coinsCreditInputs[u.id] || 0);
                            if (delta) {
                              void updateUser(u.id, { coinsDelta: delta });
                              setCoinsCreditInputs((prev) => ({ ...prev, [u.id]: '' }));
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-amber-400 text-slate-950 font-semibold"
                        >
                          +Coins
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-white tabular-nums">
                      {formatTzs(u.wallet_balance_tzs)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          placeholder="10000"
                          value={walletCreditInputs[u.id] || ''}
                          onChange={(e) =>
                            setWalletCreditInputs((prev) => ({ ...prev, [u.id]: e.target.value }))
                          }
                          className="w-20 px-2 py-1 rounded bg-white/5 border border-white/10 text-white font-mono"
                        />
                        <button
                          onClick={() => {
                            const delta = Number(walletCreditInputs[u.id] || 0);
                            if (delta) {
                              void updateUser(u.id, { walletDeltaTzs: delta });
                              setWalletCreditInputs((prev) => ({ ...prev, [u.id]: '' }));
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-cyan-500 text-slate-950 font-semibold"
                        >
                          Add
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => void updateUser(u.id, { isBanned: !u.is_banned })}
                        className={`px-2.5 py-1 rounded text-xs font-semibold ${
                          u.is_banned ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {u.is_banned ? 'Unban' : 'Suspend'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MEDIA MANAGEMENT */}
      {tab === 'media' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={addMedia} className="lg:col-span-6 jamali-surface rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">Upload Media or Paste Link</h2>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-white/5 border border-white/10">
              <button
                type="button"
                onClick={() => setMediaSourceMode('link')}
                className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  mediaSourceMode === 'link' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Link + Auto-Fetch</span>
              </button>
              <button
                type="button"
                onClick={() => setMediaSourceMode('upload')}
                className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  mediaSourceMode === 'upload' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload File</span>
              </button>
            </div>

            {mediaSourceMode === 'link' ? (
              <div className="space-y-2">
                <label className="block text-xs text-slate-300">
                  Media / Google Drive / YouTube / HLS Link
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={mediaLinkInput}
                    onChange={(e) => {
                      setMediaLinkInput(e.target.value);
                      if (!mediaStreamUrl) setMediaStreamUrl(e.target.value);
                    }}
                    placeholder="https://drive.google.com/file/d/... or .mp4/.mp3/.m3u8"
                    className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
                  />
                  <button
                    type="button"
                    disabled={fetchingMediaMeta}
                    onClick={() => void fetchMediaMetadata()}
                    className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold shrink-0 flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${fetchingMediaMeta ? 'animate-spin' : ''}`} />
                    <span>{fetchingMediaMeta ? 'Fetching...' : 'Fetch Details'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center gap-2 border border-dashed border-white/20 rounded-xl p-5 cursor-pointer hover:border-cyan-400/60 transition-colors">
                <Upload className="w-6 h-6 text-cyan-400" />
                <span className="text-xs text-slate-200 font-medium text-center">
                  {uploadingMediaFile
                    ? 'Uploading media file...'
                    : mediaStreamUrl.startsWith('/api/media/uploaded/') || mediaStreamUrl.includes('supabase')
                    ? `Uploaded: ${mediaStreamUrl}`
                    : 'Choose MP4, WebM, MP3, WAV, or M4A (max 40 MB)'}
                </span>
                <input
                  type="file"
                  accept="video/*,audio/*,.mp4,.webm,.mov,.mp3,.wav,.m4a,.ogg"
                  onChange={handleMediaFileSelect}
                  className="hidden"
                />
              </label>
            )}

            <div className="grid grid-cols-2 gap-3">
              <select
                value={mediaType}
                onChange={(e) =>
                  setMediaType(e.target.value as 'movie' | 'music' | 'comedy' | 'video' | 'adult18')
                }
                className="px-3 py-2 rounded-xl bg-[#0c0d1b] border border-white/10 text-xs text-white"
              >
                <option value="movie">Movie / Live TV</option>
                <option value="music">Music</option>
                <option value="comedy">Comedy</option>
                <option value="video">Video</option>
                <option value="adult18">18+ Video</option>
              </select>
              <select
                value={mediaAccess}
                onChange={(e) => setMediaAccess(e.target.value as 'FREE' | 'PREMIUM' | 'VIP')}
                className="px-3 py-2 rounded-xl bg-[#0c0d1b] border border-white/10 text-xs text-white"
              >
                <option value="FREE">FREE</option>
                <option value="PREMIUM">PREMIUM</option>
                <option value="VIP">VIP</option>
              </select>
            </div>

            <input
              type="text"
              required
              value={mediaTitle}
              onChange={(e) => setMediaTitle(e.target.value)}
              placeholder="Title (auto-filled when fetched)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
            />

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
              <div className="sm:col-span-8 space-y-1">
                <label className="block text-[11px] text-slate-400">Logo / Thumbnail URL</label>
                <input
                  type="text"
                  value={mediaPosterUrl}
                  onChange={(e) => setMediaPosterUrl(e.target.value)}
                  placeholder="Fetched automatically or paste image URL"
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
                />
              </div>
              <div className="sm:col-span-4 space-y-1">
                <label className="block text-[11px] text-slate-400">Upload Logo</label>
                <label className="w-full py-2 px-3 rounded-xl border border-white/15 hover:border-cyan-400/50 text-xs text-cyan-300 flex items-center justify-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Image</span>
                  <input type="file" accept="image/*" onChange={handlePosterFileSelect} className="hidden" />
                </label>
              </div>
            </div>

            {mediaPosterUrl && (
              <div className="flex items-center gap-3 p-2.5 rounded-xl bg-black/40 border border-white/10">
                <img
                  src={mediaPosterUrl}
                  alt="Preview"
                  referrerPolicy="no-referrer"
                  className="w-16 h-12 rounded-lg object-cover border border-white/10"
                />
                <div className="text-xs text-slate-300 min-w-0">
                  <p className="font-medium text-white truncate">{mediaTitle || 'Thumbnail preview'}</p>
                  <p className="text-slate-400 tabular-nums">
                    Duration: {formatDuration(Number(mediaDurationSec) || 0)}
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <input
                type="text"
                value={mediaCategory}
                onChange={(e) => setMediaCategory(e.target.value)}
                placeholder="Category"
                className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
              />
              <input
                type="text"
                value={mediaGenre}
                onChange={(e) => setMediaGenre(e.target.value)}
                placeholder="Genre"
                className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
              />
              <input
                type="number"
                min={0}
                value={mediaDurationSec}
                onChange={(e) => setMediaDurationSec(e.target.value)}
                placeholder="Seconds"
                title="Duration in seconds"
                className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={mediaCreator}
                onChange={(e) => setMediaCreator(e.target.value)}
                placeholder="Artist / Director"
                className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
              />
              <input
                type="text"
                value={mediaStreamUrl}
                onChange={(e) => setMediaStreamUrl(e.target.value)}
                placeholder="Resolved Stream URL"
                className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
              />
            </div>

            <textarea
              rows={2}
              required
              value={mediaDesc}
              onChange={(e) => setMediaDesc(e.target.value)}
              placeholder="Synopsis / authorized release description"
              className="w-full px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
            />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold">
              Publish Media Title
            </button>
          </form>

          <div className="lg:col-span-6 jamali-surface rounded-2xl p-6 space-y-3">
            <h2 className="text-lg font-bold text-white">Published Media ({media.length})</h2>
            <div className="divide-y divide-white/10 max-h-[600px] overflow-y-auto">
              {media.map((m) => (
                <div key={m.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={m.poster_url}
                      alt={m.title}
                      referrerPolicy="no-referrer"
                      className="w-12 h-9 rounded-lg object-cover border border-white/10 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{m.title}</p>
                      <p className="text-xs text-slate-400">
                        {m.type.toUpperCase()} · {m.genre} · {formatDuration(m.duration_sec)} · {m.access_level}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => void removeMedia(m.id)}
                    className="p-2 text-slate-400 hover:text-rose-400 shrink-0"
                    title="Delete media"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* DIGITAL STORE & WALLPAPERS MANAGEMENT */}
      {tab === 'store' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={addProduct} className="lg:col-span-5 jamali-surface rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold text-white">Post Store Link, Faili au Wallpaper</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Weka link za kozi za bure, upload faili (.pdf/.zip/.apk), au post wallpaper kama Pinterest.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <select
                value={prodCat}
                onChange={(e) => {
                  const next = e.target.value as 'wallpaper' | 'app' | 'template' | 'tutorial' | 'resource';
                  setProdCat(next);
                  if (next === 'wallpaper') {
                    setProdSizeLabel('4K HD');
                    setProdPrice('0');
                  } else if (next === 'tutorial' || next === 'resource') {
                    setProdSizeLabel('Kozi / Link');
                  }
                }}
                className="px-3.5 py-2.5 rounded-xl bg-[#0c0d1b] border border-white/10 text-sm text-white"
              >
                <option value="tutorial">Kozi / Tutorial</option>
                <option value="resource">Link / Resource</option>
                <option value="wallpaper">Wallpaper (Pinterest)</option>
                <option value="app">Application</option>
                <option value="template">Template</option>
              </select>
              <select
                value={prodTier}
                onChange={(e) => setProdTier(e.target.value as 'FREE' | 'PREMIUM' | 'VIP')}
                className="px-3.5 py-2.5 rounded-xl bg-[#0c0d1b] border border-white/10 text-sm text-white"
              >
                <option value="FREE">FREE</option>
                <option value="PREMIUM">PREMIUM</option>
                <option value="VIP">VIP</option>
              </select>
            </div>

            <input
              type="text"
              required
              value={prodTitle}
              onChange={(e) => setProdTitle(e.target.value)}
              placeholder={prodCat === 'wallpaper' ? 'Jina la Wallpaper' : 'Jina la Kozi / Link / App'}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
            />

            {/* Preview / Wallpaper Image Upload or URL */}
            <div className="space-y-2 p-3 rounded-xl bg-white/5 border border-white/10">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-cyan-300">
                  {prodCat === 'wallpaper' ? 'Picha ya Wallpaper (Lazima)' : 'Picha ya Cover (Hiari)'}
                </span>
                <label className="cursor-pointer px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/30 text-[11px] font-semibold text-cyan-200 inline-flex items-center gap-1">
                  <Upload className="w-3 h-3" />
                  <span>{uploadingProdImg ? 'Inapakia...' : 'Upload Picha'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleProductImageSelect}
                    className="hidden"
                  />
                </label>
              </div>
              <input
                type="text"
                value={prodPreviewUrl}
                onChange={(e) => setProdPreviewUrl(e.target.value)}
                placeholder="Au paste image URL (https://...)"
                className="w-full px-3 py-2 rounded-lg bg-black/30 border border-white/10 text-xs text-white font-mono"
              />
              {prodPreviewUrl && (
                <img
                  src={prodPreviewUrl}
                  alt="Preview"
                  className="w-full max-h-40 object-cover rounded-lg border border-white/10"
                />
              )}
            </div>

            {/* External Link or Uploaded Store File (hidden for pure wallpaper) */}
            {prodCat !== 'wallpaper' && (
              <div className="space-y-2 p-3 rounded-xl bg-white/5 border border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-amber-300">
                    Link (URL) au Upload Faili
                  </span>
                  <label className="cursor-pointer px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/30 text-[11px] font-semibold text-amber-200 inline-flex items-center gap-1">
                    <Upload className="w-3 h-3" />
                    <span>{uploadingProdFile ? 'Inapakia...' : 'Upload Faili'}</span>
                    <input
                      type="file"
                      accept=".pdf,.zip,.json,.txt,.apk,.mp4,.mp3,.jpg,.png,.webp"
                      onChange={handleProductFileSelect}
                      className="hidden"
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={prodExternalUrl}
                  onChange={(e) => setProdExternalUrl(e.target.value)}
                  placeholder="https://www.freecodecamp.org au uploaded file"
                  className="w-full px-3 py-2 rounded-lg bg-black/30 border border-white/10 text-xs text-white font-mono"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                min={0}
                value={prodPrice}
                onChange={(e) => setProdPrice(e.target.value)}
                placeholder="Bei (TZS, 0 = Bure)"
                className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white font-mono"
              />
              <input
                type="text"
                value={prodSizeLabel}
                onChange={(e) => setProdSizeLabel(e.target.value)}
                placeholder="Mfano: Kozi Bure / 4K"
                className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
              />
            </div>

            <textarea
              rows={3}
              required
              value={prodDesc}
              onChange={(e) => setProdDesc(e.target.value)}
              placeholder="Maelezo mafupi..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
            />
            <button
              type="submit"
              disabled={uploadingProdImg || uploadingProdFile}
              className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {prodCat === 'wallpaper' ? 'Post Wallpaper' : 'Chapisha kwenye Store'}
            </button>
          </form>

          <div className="lg:col-span-7 jamali-surface rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-white">Store &amp; Wallpapers ({products.length})</h2>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ['all', 'Zote'],
                    ['store', 'Store & Links'],
                    ['wallpaper', 'Wallpapers'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setStoreFilter(id)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-semibold ${
                      storeFilter === id ? 'bg-violet-600 text-white' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="divide-y divide-white/10 max-h-[640px] overflow-y-auto pr-1">
              {products
                .filter((p) =>
                  storeFilter === 'all'
                    ? true
                    : storeFilter === 'wallpaper'
                    ? p.category === 'wallpaper'
                    : p.category !== 'wallpaper',
                )
                .map((p) => (
                  <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={p.preview_url}
                        alt={p.title}
                        className="w-12 h-12 rounded-lg object-cover bg-slate-900 shrink-0 border border-white/10"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{p.title}</p>
                        <p className="text-xs text-slate-400 tabular-nums truncate">
                          {p.category} · {p.price_tzs === 0 ? 'Bure' : formatTzs(p.price_tzs)} · {p.required_tier}
                          {p.external_url ? ' · Link/File' : ''}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => void removeProduct(p.id)}
                      className="p-2 text-slate-400 hover:text-rose-400 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* BOT DEPLOYMENTS & TEMPLATES */}
      {tab === 'bots' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 jamali-surface rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-bold text-white">Add WhatsApp Bot Template</h2>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={tplRepoUrl}
                  onChange={(e) => setTplRepoUrl(e.target.value)}
                  placeholder="https://github.com/Sila-Md/SILA-MD-v1"
                  className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
                />
                <button
                  type="button"
                  disabled={fetchingTplMeta}
                  onClick={async () => {
                    if (!tplRepoUrl.trim()) return;
                    setFetchingTplMeta(true);
                    try {
                      const res = await apiFetch<{
                        title: string;
                        description: string;
                        imageUrl: string;
                      }>('/api/admin/fetch-url-metadata', {
                        method: 'POST',
                        body: JSON.stringify({ url: tplRepoUrl.trim() }),
                      });
                      if (res.title) setTplName(res.title);
                      if (res.description) setTplDesc(res.description);
                      if (res.imageUrl) setTplAvatarUrl(res.imageUrl);
                      notify('success', `Fetched GitHub repo info for ${res.title}`);
                    } catch (err) {
                      notify('error', err instanceof Error ? err.message : 'GitHub fetch failed');
                    } finally {
                      setFetchingTplMeta(false);
                    }
                  }}
                  className="px-3 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-semibold shrink-0"
                >
                  {fetchingTplMeta ? 'Fetching...' : 'Fetch GitHub'}
                </button>
              </div>
              <input
                type="text"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="Template Name (e.g. SILA-MD v1)"
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
              />
              <input
                type="text"
                value={tplAvatarUrl}
                onChange={(e) => setTplAvatarUrl(e.target.value)}
                placeholder="Avatar / Logo URL"
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
              />
              <input
                type="url"
                value={tplPairUrl}
                onChange={(e) => setTplPairUrl(e.target.value)}
                placeholder="Pair / Session Generator Link (e.g. https://...)"
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
              />
              <textarea
                rows={2}
                value={tplDesc}
                onChange={(e) => setTplDesc(e.target.value)}
                placeholder="Template description"
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch('/api/admin/bot-templates', {
                      method: 'POST',
                      body: JSON.stringify({
                        name: tplName,
                        githubRepo: tplRepoUrl,
                        description: tplDesc,
                        avatarUrl: tplAvatarUrl,
                        pairSessionUrl: tplPairUrl.trim(),
                      }),
                    });
                    setTplRepoUrl('');
                    setTplName('');
                    setTplDesc('');
                    setTplAvatarUrl('');
                    setTplPairUrl('');
                    notify('success', 'Bot template added.');
                    await Promise.all([loadOverview(), onRefreshBootstrap()]);
                  } catch (err) {
                    notify('error', err instanceof Error ? err.message : 'Failed to add template');
                  }
                }}
                className="w-full py-2.5 rounded-xl bg-violet-600 text-white text-xs font-semibold"
              >
                Save Bot Template
              </button>
            </div>

            <div className="lg:col-span-7 jamali-surface rounded-2xl p-6 space-y-3">
              <h2 className="text-lg font-bold text-white">
                Active Bot Templates ({overview.botTemplates.length})
              </h2>
              <div className="divide-y divide-white/10 text-xs">
                {overview.botTemplates.map((tpl) => {
                  const pairValue =
                    tplPairDrafts[tpl.id] !== undefined
                      ? tplPairDrafts[tpl.id]
                      : tpl.pair_session_url || '';
                  return (
                    <div key={tpl.id} className="py-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {tpl.avatar_url && (
                            <img
                              src={tpl.avatar_url}
                              alt={tpl.name}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-lg object-cover border border-white/10 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white">{tpl.name}</p>
                            <p className="text-cyan-400 font-mono truncate">{tpl.github_repo}</p>
                          </div>
                        </div>
                        <button
                          onClick={() =>
                            void apiFetch(`/api/admin/bot-templates/${tpl.id}`, { method: 'DELETE' }).then(() =>
                              Promise.all([loadOverview(), onRefreshBootstrap()]),
                            )
                          }
                          className="text-rose-400 hover:text-rose-300 shrink-0"
                        >
                          Remove
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          value={pairValue}
                          onChange={(e) =>
                            setTplPairDrafts((prev) => ({ ...prev, [tpl.id]: e.target.value }))
                          }
                          placeholder="Pair / Session Link URL (hidden on public site)"
                          className="flex-1 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-white font-mono"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiFetch(`/api/admin/bot-templates/${tpl.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ pairSessionUrl: pairValue.trim() }),
                              });
                              notify('success', `Saved Pair Link for ${tpl.name}.`);
                              await Promise.all([loadOverview(), onRefreshBootstrap()]);
                            } catch (err) {
                              notify(
                                'error',
                                err instanceof Error ? err.message : 'Failed to save Pair Link',
                              );
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-300 font-semibold shrink-0"
                        >
                          Save Pair Link
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="jamali-surface rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">All Customer Bot Deployments</h2>
            {overview.bots.length === 0 ? (
              <p className="text-xs text-slate-400">No active customer bots deployed yet.</p>
            ) : (
              <div className="divide-y divide-white/10 text-xs">
                {overview.bots.map((b) => (
                  <div key={b.id} className="py-3.5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-white">{b.bot_name}</p>
                      <p className="text-slate-400 font-mono">
                        {b.heroku_app_name} · Owner: {b.owner_email} · {b.status.toUpperCase()}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() =>
                          void apiFetch(`/api/bots/${b.id}/restart`, { method: 'POST' }).then(() => loadOverview())
                        }
                        className="px-3 py-1.5 rounded-lg bg-white/10 text-white"
                      >
                        Restart
                      </button>
                      <button
                        onClick={() =>
                          void apiFetch(`/api/bots/${b.id}/stop`, { method: 'POST' }).then(() => loadOverview())
                        }
                        className="px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-300"
                      >
                        Stop
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PRICING, PAYMENT METHODS & COUPONS */}
      {tab === 'payments' && overview && (
        <div className="space-y-8">
          <div className="jamali-surface rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">Dynamic Plan &amp; Package Pricing</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {overview.plans.map((p) => (
                <PlanPriceEditor key={p.id} plan={p} onSave={updatePlan} />
              ))}
            </div>
          </div>

          <div className="jamali-surface rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-white">HarakaPay &amp; Recent Transactions</h2>
              <span
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                  overview.harakaPayStatus?.configured
                    ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-400/30 text-amber-300'
                }`}
              >
                {overview.harakaPayStatus?.configured ? 'HarakaPay Active' : 'Needs HARAKAPAY_API_KEY'}
              </span>
            </div>
            <div className="divide-y divide-white/10 text-xs max-h-80 overflow-y-auto">
              {overview.transactions.slice(0, 25).map((tx) => (
                <div key={tx.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-white">
                      {tx.reference} · {formatTzs(tx.net_amount_tzs)} ·{' '}
                      <span
                        className={
                          tx.status === 'verified'
                            ? 'text-emerald-400'
                            : tx.status === 'pending'
                            ? 'text-amber-300'
                            : 'text-rose-400'
                        }
                      >
                        {tx.status.toUpperCase()}
                      </span>
                    </p>
                    <p className="text-slate-400">
                      {tx.user_email} · {tx.provider} · {tx.phone_number}
                    </p>
                  </div>
                  <span className="font-mono text-slate-400">{tx.receipt_number || tx.admin_note || '-'}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="jamali-surface rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Tag className="w-4 h-4 text-amber-300" />
                <span>Coupon Codes</span>
              </h2>
              <form onSubmit={createCoupon} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="CODE25"
                  className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
                />
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={couponPct}
                  onChange={(e) => setCouponPct(e.target.value)}
                  className="w-20 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
                />
                <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
                  Create
                </button>
              </form>
              <div className="divide-y divide-white/10 text-xs">
                {overview.coupons.map((c) => (
                  <div key={c.id} className="py-2.5 flex items-center justify-between">
                    <span className="font-mono font-semibold text-amber-300">
                      {c.code} ({c.discount_percent}% off · {c.used_count}/{c.max_uses} used)
                    </span>
                    <button
                      onClick={() =>
                        void apiFetch(`/api/admin/coupons/${c.id}`, { method: 'DELETE' }).then(() =>
                          loadOverview(),
                        )
                      }
                      className="text-slate-400 hover:text-rose-400"
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ANNOUNCEMENTS, ADS & CHANNELS */}
      {tab === 'marketing' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="jamali-surface rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">Send Announcement</h2>
            <input
              type="text"
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder="Announcement Title"
              className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
            />
            <textarea
              rows={3}
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              placeholder="Broadcast message to all users"
              className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
            />
            <button
              onClick={async () => {
                await apiFetch('/api/admin/announcements', {
                  method: 'POST',
                  body: JSON.stringify({ title: annTitle, body: annBody }),
                });
                setAnnTitle('');
                setAnnBody('');
                notify('success', 'Announcement broadcasted.');
                await onRefreshBootstrap();
              }}
              className="w-full py-2.5 rounded-xl bg-violet-600 text-white text-xs font-semibold"
            >
              Publish Announcement
            </button>
            <div className="space-y-2 pt-2 text-xs">
              {announcements.map((a) => (
                <div key={a.id} className="flex justify-between items-center text-slate-300">
                  <span className="truncate">{a.title}</span>
                  <button
                    onClick={() =>
                      void apiFetch(`/api/admin/announcements/${a.id}`, { method: 'DELETE' }).then(() =>
                        onRefreshBootstrap(),
                      )
                    }
                    className="text-rose-400 ml-2 shrink-0"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="jamali-surface rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">Manage Advertisements (Matangazo)</h2>
            <input
              type="text"
              value={adTitle}
              onChange={(e) => setAdTitle(e.target.value)}
              placeholder="Banner Headline"
              className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
            />
            <textarea
              rows={2}
              value={adSub}
              onChange={(e) => setAdSub(e.target.value)}
              placeholder="Banner Copy"
              className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={adCtaLabel}
                onChange={(e) => setAdCtaLabel(e.target.value)}
                placeholder="Button Label"
                className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
              />
              <input
                type="url"
                value={adExternalUrl}
                onChange={(e) => setAdExternalUrl(e.target.value)}
                placeholder="Link URL (optional)"
                className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
              />
            </div>
            <button
              onClick={async () => {
                await apiFetch('/api/admin/ads', {
                  method: 'POST',
                  body: JSON.stringify({
                    title: adTitle,
                    subtitle: adSub,
                    ctaLabel: adCtaLabel || 'Explore',
                    targetView: 'channels',
                    externalUrl: adExternalUrl.trim(),
                  }),
                });
                setAdTitle('');
                setAdSub('');
                setAdExternalUrl('');
                notify('success', 'Ad banner added.');
                await onRefreshBootstrap();
              }}
              className="w-full py-2.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-semibold"
            >
              Add Banner
            </button>
            <div className="space-y-2 pt-2 text-xs">
              {advertisements.map((ad) => (
                <div key={ad.id} className="flex justify-between items-center text-slate-300">
                  <span className="truncate">{ad.title}</span>
                  <button
                    onClick={() =>
                      void apiFetch(`/api/admin/ads/${ad.id}`, { method: 'DELETE' }).then(() =>
                        onRefreshBootstrap(),
                      )
                    }
                    className="text-rose-400 ml-2 shrink-0"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="jamali-surface rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">Channels, Groups &amp; Links</h2>
            <div className="flex gap-2">
              <input
                type="url"
                value={chUrl}
                onChange={(e) => setChUrl(e.target.value)}
                placeholder="Paste channel, group, or social link..."
                className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
              />
              <button
                type="button"
                disabled={fetchingChMeta}
                onClick={async () => {
                  if (!chUrl.trim()) {
                    notify('error', 'Paste a channel/group link first.');
                    return;
                  }
                  setFetchingChMeta(true);
                  try {
                    const res = await apiFetch<{
                      title: string;
                      description: string;
                      imageUrl: string;
                      platform: string;
                      note?: string;
                    }>('/api/admin/fetch-url-metadata', {
                      method: 'POST',
                      body: JSON.stringify({ url: chUrl.trim() }),
                    });
                    if (res.title) setChName(res.title);
                    if (res.imageUrl) setChImageUrl(res.imageUrl);
                    if (res.description) setChDesc(res.description);
                    if (['whatsapp', 'telegram', 'youtube', 'instagram', 'x'].includes(res.platform)) {
                      setChPlatform(res.platform as 'whatsapp' | 'telegram' | 'youtube' | 'instagram' | 'x');
                    }
                    notify(
                      'info',
                      res.note
                        ? `${res.note} You can refine the name/image below.`
                        : `Fetched image & name for "${res.title}".`,
                    );
                  } catch (err) {
                    notify('error', err instanceof Error ? err.message : 'Unable to fetch link info');
                  } finally {
                    setFetchingChMeta(false);
                  }
                }}
                className="px-3 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-semibold shrink-0"
              >
                {fetchingChMeta ? 'Fetching...' : 'Fetch Photo & Name'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={chName}
                onChange={(e) => setChName(e.target.value)}
                placeholder="Channel / Group Name"
                className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
              />
              <select
                value={chPlatform}
                onChange={(e) =>
                  setChPlatform(e.target.value as 'whatsapp' | 'telegram' | 'youtube' | 'instagram' | 'x')
                }
                className="px-3 py-2 rounded-xl bg-[#0c0d1b] border border-white/10 text-xs text-white"
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="telegram">Telegram</option>
                <option value="youtube">YouTube</option>
                <option value="instagram">Instagram</option>
                <option value="x">X / Twitter</option>
              </select>
            </div>
            <input
              type="text"
              value={chImageUrl}
              onChange={(e) => setChImageUrl(e.target.value)}
              placeholder="Fetched image URL (optional)"
              className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
            />
            {chImageUrl && (
              <div className="flex items-center gap-3 p-2 rounded-xl bg-black/40 border border-white/10">
                <img
                  src={chImageUrl}
                  alt={chName || 'Channel preview'}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-lg object-cover border border-white/10"
                />
                <span className="text-xs text-slate-300 truncate">{chName || 'Channel Image Preview'}</span>
              </div>
            )}
            <input
              type="text"
              value={chDesc}
              onChange={(e) => setChDesc(e.target.value)}
              placeholder="Short description"
              className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
            />
            <button
              onClick={async () => {
                try {
                  await apiFetch('/api/admin/channels', {
                    method: 'POST',
                    body: JSON.stringify({
                      name: chName,
                      platform: chPlatform,
                      url: chUrl,
                      imageUrl: chImageUrl,
                      description: chDesc || 'Official Community Channel',
                    }),
                  });
                  setChName('');
                  setChUrl('');
                  setChImageUrl('');
                  setChDesc('');
                  notify('success', 'Channel added.');
                  await onRefreshBootstrap();
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'Unable to add channel');
                }
              }}
              className="w-full py-2.5 rounded-xl bg-cyan-500 text-slate-950 text-xs font-semibold"
            >
              Add Channel
            </button>
            <div className="space-y-2 pt-2 text-xs">
              {channels.map((ch) => (
                <div key={ch.id} className="flex justify-between items-center text-slate-300 gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {ch.image_url && (
                      <img
                        src={ch.image_url}
                        alt={ch.name}
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 rounded object-cover shrink-0"
                      />
                    )}
                    <span className="truncate">{ch.name}</span>
                  </div>
                  <button
                    onClick={() =>
                      void apiFetch(`/api/admin/channels/${ch.id}`, { method: 'DELETE' }).then(() =>
                        onRefreshBootstrap(),
                      )
                    }
                    className="text-rose-400 ml-2 shrink-0"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* PLATFORM SETTINGS & HEROKU API KEY */}
      {tab === 'settings' && overview && (
        <form onSubmit={saveSettings} className="jamali-surface rounded-2xl p-6 max-w-3xl space-y-6">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-amber-300" />
              <span>Website Settings &amp; Heroku API Key</span>
            </h2>
            <p className="text-xs text-slate-400">
              Your Heroku API Key is encrypted with AES-256-GCM on the server and never sent back to browsers.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Platform Name</label>
              <input
                type="text"
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Tagline</label>
              <input
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Support Email</label>
              <input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Support Phone</label>
              <input
                type="text"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white font-mono"
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-white">Heroku Platform API Key &amp; Team</p>
                <p className="text-xs text-slate-400">
                  Current Status:{' '}
                  <span className={overview.herokuStatus.configured ? 'text-emerald-400' : 'text-amber-300'}>
                    {overview.herokuStatus.configured
                      ? `Configured (${overview.herokuStatus.masked} via ${overview.herokuStatus.source}${overview.herokuStatus.team ? ` · Team: ${overview.herokuStatus.team}` : ' · Personal'})`
                      : 'Not configured'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={testHeroku}
                disabled={testingHeroku}
                className="px-4 py-2 rounded-lg border border-cyan-400/40 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/10"
              >
                {testingHeroku ? 'Testing...' : 'Test Heroku & Team'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Heroku API Key (leave blank to keep existing)
                </label>
                <input
                  type="password"
                  value={herokuApiKeyInput}
                  onChange={(e) => setHerokuApiKeyInput(e.target.value)}
                  placeholder="Paste Heroku API key (HRKU-...)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
                />
                {overview.herokuStatus.configured && overview.herokuStatus.source === 'env' && (
                  <p className="text-[11px] text-slate-400 mt-1">
                    Ukiweka key mpya hapa na ku-save, itachukua nafasi ya ile ya env mara moja.
                  </p>
                )}
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Heroku Team Name (leave empty for personal apps)
                </label>
                <input
                  type="text"
                  value={herokuTeam}
                  onChange={(e) => setHerokuTeam(e.target.value)}
                  placeholder="new-team2028"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
                />
              </div>
            </div>

            {detectedTeams.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-400">Detected Heroku Teams:</span>
                {detectedTeams.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setHerokuTeam(t)}
                    className={`px-2.5 py-1 rounded-lg border font-mono ${
                      herokuTeam === t
                        ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-semibold'
                        : 'bg-white/5 border-white/10 text-cyan-300 hover:border-cyan-400/50'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Default Heroku Region</label>
              <select
                value={herokuRegion}
                onChange={(e) => setHerokuRegion(e.target.value)}
                className="w-full sm:w-56 px-3.5 py-2.5 rounded-xl bg-[#0c0d1b] border border-white/10 text-xs text-white"
              >
                <option value="us">Region: US</option>
                <option value="eu">Region: EU</option>
              </select>
            </div>
          </div>

          {/* SUPABASE DATABASE & STORAGE PANEL */}
          <div className="p-4 rounded-xl bg-black/40 border border-emerald-500/20 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-white flex items-center gap-2">
                  <Database className="w-4 h-4 text-emerald-400" />
                  <span>Supabase Database &amp; Storage</span>
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Status:{' '}
                  <span className={overview.supabaseStatus?.configured ? 'text-emerald-400' : 'text-amber-300'}>
                    {overview.supabaseStatus?.configured
                      ? `Connected (${overview.supabaseStatus.maskedKey} via ${overview.supabaseStatus.source})`
                      : 'Needs service_role key (set SUPABASE_SERVICE_ROLE_KEY in Secrets or paste below)'}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void testSupabase()}
                  disabled={testingSupabase}
                  className="px-3.5 py-2 rounded-lg border border-emerald-400/40 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/10"
                >
                  {testingSupabase ? 'Testing...' : 'Test Supabase & Tables'}
                </button>
                <button
                  type="button"
                  onClick={() => void syncSupabase()}
                  disabled={syncingSupabase}
                  className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
                >
                  {syncingSupabase ? 'Syncing...' : 'Sync Data to Supabase'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Supabase Project URL</label>
                <input
                  type="url"
                  value={supabaseUrlInput}
                  onChange={(e) => setSupabaseUrlInput(e.target.value)}
                  placeholder="https://egrlorbefptkndwazduz.supabase.co"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  service_role Secret (encrypted at rest, never echoed)
                </label>
                <input
                  type="password"
                  value={supabaseKeyInput}
                  onChange={(e) => setSupabaseKeyInput(e.target.value)}
                  placeholder="Paste service_role JWT or leave blank to keep"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono"
                />
              </div>
            </div>

            {supabaseTestResult && (
              <div className="p-3 rounded-lg bg-white/5 text-xs space-y-1">
                {supabaseTestResult.error ? (
                  <p className="text-rose-300">{supabaseTestResult.error}</p>
                ) : (
                  <>
                    <p className="text-emerald-300">
                      Ready tables ({supabaseTestResult.readyTables.length}):{' '}
                      {supabaseTestResult.readyTables.join(', ') || 'None'}
                    </p>
                    {supabaseTestResult.missingTables.length > 0 && (
                      <p className="text-amber-300">
                        Missing tables ({supabaseTestResult.missingTables.length}):{' '}
                        {supabaseTestResult.missingTables.join(', ')} — Run <span className="font-mono">supabase_schema.sql</span> in Supabase SQL Editor.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <label className="flex items-center gap-3 text-sm text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={maintenanceMode}
              onChange={(e) => setMaintenanceMode(e.target.checked)}
              className="w-4 h-4 rounded accent-violet-500"
            />
            <span>Enable Maintenance Mode Banner for non-admin visitors</span>
          </label>

          <button
            type="submit"
            className="px-6 py-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold"
          >
            Save Platform Configuration
          </button>
        </form>
      )}
      </div>
    </div>
  );
}

function PlanPriceEditor({
  plan,
  onSave,
}: {
  plan: SubscriptionPlan;
  onSave: (plan: SubscriptionPlan, priceTzs: number, maxBots: number) => Promise<void>;
}) {
  const [price, setPrice] = useState(String(plan.price_tzs));
  const [bots, setBots] = useState(String(plan.max_bots));

  return (
    <div className="p-4 rounded-xl bg-white/5 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-white">{plan.name}</p>
          <p className="text-xs text-slate-400">{plan.slug}</p>
        </div>
        <button
          onClick={() => void onSave(plan, Number(price), Number(bots))}
          className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-semibold"
        >
          Update
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 text-xs">
        <div>
          <label className="text-slate-400 block mb-1">Price (TZS)</label>
          <input
            type="number"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded bg-black/40 border border-white/10 text-white font-mono"
          />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Max Bot Slots</label>
          <input
            type="number"
            value={bots}
            onChange={(e) => setBots(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded bg-black/40 border border-white/10 text-white font-mono"
          />
        </div>
      </div>
    </div>
  );
}
