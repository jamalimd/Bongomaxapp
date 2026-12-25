import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  Share2,
  Smartphone,
  Tag,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatTzs, getAuthToken } from '../lib/api.ts';
import type {
  CheckoutTarget,
  DigitalProduct,
  PageId,
  SubscriptionPlan,
  Transaction,
  User,
} from '../types.ts';
import { MediaPoster } from './MediaSections.tsx';

export async function downloadDigitalProduct(
  product: DigitalProduct,
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void,
): Promise<void> {
  try {
    const token = getAuthToken();
    if (!token) {
      notify('error', 'Please sign in to download digital products.');
      return;
    }
    const res = await fetch(`/api/products/${product.id}/download`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({ error: 'Download blocked' }));
      throw new Error(errData.error || 'Download failed');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = product.file_name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify('success', `Downloaded "${product.title}".`);
  } catch (err) {
    notify('error', err instanceof Error ? err.message : 'Unable to download file.');
  }
}

function isSafeExternalUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function StoreView({
  user,
  products,
  purchasedIds,
  initialCategory,
  onCheckout,
  notify,
}: {
  user: User;
  products: DigitalProduct[];
  purchasedIds: number[];
  initialCategory?: 'all' | 'wallpaper' | 'app' | 'template' | 'tutorial' | 'resource';
  onCheckout: (target: CheckoutTarget) => void;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [category, setCategory] = useState<string>(initialCategory || 'all');
  const [query, setQuery] = useState('');
  const [activePin, setActivePin] = useState<DigitalProduct | null>(null);

  useEffect(() => {
    if (initialCategory) {
      setCategory(initialCategory);
    }
  }, [initialCategory]);

  const categories = [
    { id: 'all', label: 'Zote' },
    { id: 'tutorial', label: 'Kozi za Bure' },
    { id: 'resource', label: 'Links & Kits' },
    { id: 'wallpaper', label: 'Wallpapers' },
    { id: 'app', label: 'Apps' },
    { id: 'template', label: 'Templates' },
  ];

  const filtered = useMemo(() => {
    return products.filter((p) => {
      const catOk = category === 'all' || p.category === category;
      const q = query.trim().toLowerCase();
      const qOk =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (p.external_url || '').toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [products, category, query]);

  function isUnlocked(product: DigitalProduct): boolean {
    if (user.role === 'admin' || user.role === 'super_admin') return true;
    if (purchasedIds.includes(product.id)) return true;
    if (product.price_tzs === 0 && product.required_tier === 'FREE') return true;
    if (product.required_tier === 'PREMIUM' && (user.tier === 'PREMIUM' || user.tier === 'VIP')) return true;
    if (product.required_tier === 'VIP' && user.tier === 'VIP') return true;
    return false;
  }

  const isWallpaperBoard = category === 'wallpaper';

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-cyan-400">
            {isWallpaperBoard ? 'PINTEREST-STYLE 4K WALLPAPERS' : 'DIGITAL STORE, KOZI ZA BURE & LINKS'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1">
            {isWallpaperBoard ? '4K & HD Wallpapers' : 'BongoPlayApp Digital Store'}
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {isWallpaperBoard
              ? 'Bonyeza picha yoyote kuiona kwa ukubwa kamili na ku-download HD/4K bure.'
              : 'Kozi za bure, links muhimu, apps, templates, na rasilimali za kidijitali.'}
          </p>
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isWallpaperBoard ? 'Tafuta wallpaper...' : 'Tafuta kozi, link, app...'}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
        </div>
      </div>

      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {categories.map((cat) => (
          <button
            key={cat.id}
            onClick={() => setCategory(cat.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              category === cat.id
                ? 'bg-violet-600 text-white'
                : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="jamali-surface rounded-2xl p-10 text-center space-y-2">
          <ImageIcon className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-sm font-semibold text-white">Hakuna kitu kilichopatikana.</p>
          <p className="text-xs text-slate-400">Jaribu neno lingine la kutafuta au badilisha kipengele.</p>
        </div>
      ) : isWallpaperBoard ? (
        /* TRUE PINTEREST-STYLE MASONRY WALLPAPER BOARD */
        <div className="columns-2 sm:columns-3 lg:columns-4 xl:columns-5 gap-3 sm:gap-4 [column-fill:_balance]">
          {filtered.map((product) => {
            const unlocked = isUnlocked(product);
            return (
              <div
                key={product.id}
                className="break-inside-avoid mb-3 sm:mb-4 group cursor-pointer"
                onClick={() => setActivePin(product)}
              >
                <div className="relative rounded-2xl overflow-hidden bg-slate-900 border border-white/10 shadow-md hover:border-cyan-400/50 transition-colors">
                  <img
                    src={product.preview_url}
                    alt={product.title}
                    loading="lazy"
                    className="w-full h-auto block transition-transform duration-500 group-hover:scale-[1.03]"
                  />

                  {/* Pinterest Hover Overlay */}
                  <div className="opacity-0 group-hover:opacity-100 transition-opacity duration-200 absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/80 flex flex-col justify-between p-2.5 sm:p-3">
                    <div className="flex justify-end">
                      {unlocked ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void downloadDigitalProduct(product, notify);
                          }}
                          className="px-3 py-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-lg"
                        >
                          <Download className="w-3 h-3" />
                          <span>Save</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCheckout({
                              itemType: 'product',
                              itemId: product.id,
                              title: product.title,
                              priceTzs: product.price_tzs,
                              subtitle: `${product.category} · ${product.license_type}`,
                            });
                          }}
                          className="px-3 py-1.5 rounded-full bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-bold shadow-lg"
                        >
                          {formatTzs(product.price_tzs)}
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] font-semibold text-white line-clamp-1 drop-shadow">
                      {product.file_size_label}
                    </p>
                  </div>
                </div>

                {/* Minimal Pinterest-style caption row under pin */}
                <div className="mt-1.5 px-1 flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-slate-200 truncate">{product.title}</p>
                  <button
                    type="button"
                    aria-label={`Download ${product.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (unlocked) {
                        void downloadDigitalProduct(product, notify);
                      } else {
                        onCheckout({
                          itemType: 'product',
                          itemId: product.id,
                          title: product.title,
                          priceTzs: product.price_tzs,
                          subtitle: `${product.category} · ${product.license_type}`,
                        });
                      }
                    }}
                    className="p-1.5 rounded-full hover:bg-white/10 text-slate-300 hover:text-cyan-300 shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* STORE GRID WITH REAL EXTERNAL LINKS, FREE COURSES & FILE DOWNLOADS */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {filtered.map((product) => {
            const unlocked = isUnlocked(product);
            const hasWebLink = isSafeExternalUrl(product.external_url);
            const isUploadedFile = Boolean(product.external_url?.startsWith('/api/media/uploaded/'));

            return (
              <div
                key={product.id}
                className="jamali-surface rounded-2xl overflow-hidden flex flex-col justify-between border border-white/10 hover:border-cyan-400/35 transition-colors"
              >
                <div
                  className="aspect-[16/10] bg-slate-900 overflow-hidden relative cursor-pointer"
                  onClick={() => product.category === 'wallpaper' && setActivePin(product)}
                >
                  <MediaPoster
                    src={product.preview_url}
                    alt={product.title}
                    kind="store"
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-black/70 backdrop-blur-md text-[10px] font-semibold text-cyan-300 border border-white/15">
                    {product.category === 'tutorial'
                      ? 'Kozi / Tutorial'
                      : product.category === 'resource'
                      ? 'Link & Resource'
                      : product.category.toUpperCase()}
                  </span>
                </div>

                <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <p className="text-[11px] text-slate-400 truncate">
                      {product.file_size_label} · <span className="text-amber-300">{product.required_tier}</span>
                    </p>
                    <h3 className="text-sm sm:text-base font-semibold text-white mt-1 line-clamp-1">
                      {product.title}
                    </h3>
                    <p className="text-xs text-slate-300 mt-1 leading-relaxed line-clamp-2">
                      {product.description}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs sm:text-sm font-bold text-white tabular-nums">
                        {product.price_tzs === 0 ? 'Bure' : formatTzs(product.price_tzs)}
                      </p>
                      <p className="text-[10px] text-slate-400 tabular-nums">
                        {hasWebLink ? 'Official Link' : `${product.downloads_count.toLocaleString()} downloads`}
                      </p>
                    </div>

                    {unlocked ? (
                      hasWebLink ? (
                        <a
                          href={product.external_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Fungua Link</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void downloadDigitalProduct(product, notify)}
                          className="px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                        >
                          {isUploadedFile ? <Download className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                          <span>Download</span>
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          onCheckout({
                            itemType: 'product',
                            itemId: product.id,
                            title: product.title,
                            priceTzs: product.price_tzs,
                            subtitle: `${product.category} · ${product.license_type}`,
                          })
                        }
                        className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        Buy Now
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* PINTEREST-STYLE FULL PIN LIGHTBOX MODAL */}
      {activePin && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md p-4 sm:p-8 flex items-center justify-center overflow-y-auto"
          onClick={() => setActivePin(null)}
        >
          <div
            className="relative w-full max-w-4xl rounded-3xl bg-[#0c0e1c] border border-white/15 overflow-hidden shadow-2xl grid grid-cols-1 md:grid-cols-12"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setActivePin(null)}
              aria-label="Close preview"
              className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full bg-black/65 hover:bg-black text-white border border-white/20 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="md:col-span-7 bg-black flex items-center justify-center max-h-[75dvh]">
              <img
                src={activePin.preview_url}
                alt={activePin.title}
                className="w-full h-full max-h-[75dvh] object-contain"
              />
            </div>

            <div className="md:col-span-5 p-6 flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                <span className="inline-block px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-[11px] font-semibold text-amber-300">
                  {activePin.file_size_label}
                </span>
                <h2 className="text-xl sm:text-2xl font-bold text-white leading-snug">{activePin.title}</h2>
                <p className="text-sm text-slate-300 leading-relaxed">{activePin.description}</p>
                <div className="pt-2 text-xs text-slate-400 space-y-1">
                  <p>Leseni: <span className="text-slate-200">{activePin.license_type}</span></p>
                  <p>Downloads: <span className="text-slate-200 tabular-nums">{activePin.downloads_count.toLocaleString()}</span></p>
                </div>
              </div>

              <div className="space-y-2.5">
                {isUnlocked(activePin) ? (
                  <button
                    type="button"
                    onClick={() => void downloadDigitalProduct(activePin, notify)}
                    className="w-full py-3 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download 4K Bure</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const target = activePin;
                      setActivePin(null);
                      onCheckout({
                        itemType: 'product',
                        itemId: target.id,
                        title: target.title,
                        priceTzs: target.price_tzs,
                        subtitle: `${target.category} · ${target.license_type}`,
                      });
                    }}
                    className="w-full py-3 rounded-2xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-bold"
                  >
                    Nunua kwa {formatTzs(activePin.price_tzs)}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (navigator.clipboard) {
                      void navigator.clipboard.writeText(window.location.href);
                    }
                    notify('info', `Link ya "${activePin.title}" imenakiliwa!`);
                  }}
                  className="w-full py-2.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 inline-flex items-center justify-center gap-2"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share Pin</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function PricingView({
  user,
  plans,
  onCheckout,
}: {
  user: User;
  plans: SubscriptionPlan[];
  onCheckout: (target: CheckoutTarget) => void;
}) {
  const membershipPlans = plans.filter((p) => p.category === 'membership');
  const botPlans = plans.filter((p) => p.category === 'bot');

  const renderPlanCard = (plan: SubscriptionPlan) => {
    const features = JSON.parse(plan.features_json || '[]') as string[];
    const isCurrent = user.tier === plan.slug;
    return (
      <div
        key={plan.id}
        className={`rounded-2xl p-6 flex flex-col justify-between space-y-6 ${
          plan.slug === 'VIP' || plan.slug === 'BOT_PRO' ? 'jamali-surface-elevated' : 'jamali-surface'
        }`}
      >
        <div>
          <p className="text-xs text-cyan-400 font-medium">{plan.audience}</p>
          <h3 className="text-xl font-bold text-white mt-1">{plan.name}</h3>
          <p className="text-3xl font-bold text-white mt-4 tabular-nums">
            {plan.price_tzs === 0 ? 'Free' : formatTzs(plan.price_tzs)}
            {plan.price_tzs > 0 && (
              <span className="text-xs font-normal text-slate-400"> / {plan.billing_cycle}</span>
            )}
          </p>
          <p className="text-xs text-slate-400 mt-1 tabular-nums">
            {plan.max_bots > 0
              ? `Includes ${plan.max_bots} bot slot(s) · ${plan.ram_mb} MB RAM`
              : 'Streaming & community access'}
          </p>
          <ul className="mt-5 space-y-2.5 text-xs text-slate-300">
            {features.map((f, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </div>

        <button
          disabled={isCurrent}
          onClick={() => {
            if (plan.price_tzs === 0) return;
            onCheckout({
              itemType: plan.category === 'bot' ? 'bot_package' : 'plan',
              itemId: plan.id,
              title: plan.name,
              priceTzs: plan.price_tzs,
              subtitle: `${plan.audience} · ${plan.billing_cycle}`,
            });
          }}
          className={`w-full py-3 rounded-xl text-xs font-semibold transition-colors ${
            isCurrent
              ? 'bg-white/10 text-slate-400 cursor-default'
              : 'bg-violet-600 hover:bg-violet-500 text-white'
          }`}
        >
          {isCurrent ? 'Current Active Plan' : plan.price_tzs === 0 ? 'Included on Signup' : 'Select & Checkout'}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-10">
      <div>
        <p className="text-xs font-medium text-cyan-400">SUBSCRIPTIONS &amp; BOT PACKAGES</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1">Go VIP &amp; Transparent Pricing</h1>
        <p className="text-sm text-slate-400 mt-1">
          Pay automatically via HarakaPay USSD Push or instantly from your Wallet balance.
        </p>
      </div>

      <section className="space-y-4">
        <h2 className="text-xl font-bold text-white">Platform Membership Tiers</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {membershipPlans.map(renderPlanCard)}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-bold text-white">WhatsApp Bot Hosting Packages</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {botPlans.map(renderPlanCard)}
        </div>
      </section>
    </div>
  );
}

const COIN_PACKS = [
  { coins: 5, tzs: 500, badge: 'Starter' },
  { coins: 10, tzs: 1000, badge: '1 Bot Deploy' },
  { coins: 20, tzs: 2000, badge: '2 Bots' },
  { coins: 50, tzs: 5000, badge: 'Popular' },
  { coins: 100, tzs: 10000, badge: '10 Bots' },
  { coins: 200, tzs: 20000, badge: 'Max Pack' },
];

interface PendingHarakaPayment {
  reference: string;
  label: string;
  amountTzs: number;
  phone: string;
  status: 'pending' | 'verified' | 'failed';
  receiptNumber?: string;
  message: string;
}

interface PaymentStatusResponse {
  reference: string;
  orderId?: string;
  type: string;
  provider: string;
  phoneNumber: string;
  amountTzs: number;
  status: 'pending' | 'verified' | 'failed' | 'refunded';
  receiptNumber: string;
  note: string;
  verifiedAt: string;
  unlocked?: boolean;
  walletBalanceTzs: number;
  coinsBalance: number;
  tier: string;
}

function usePaymentPolling(
  activePayment: PendingHarakaPayment | null,
  onUpdate: (next: PendingHarakaPayment) => void,
  onVerified: () => Promise<void>,
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void,
) {
  const attemptsRef = useRef(0);
  const resolvedRef = useRef<string | null>(null);
  const labelRef = useRef<string>(activePayment?.label || 'Payment');

  useEffect(() => {
    labelRef.current = activePayment?.label || 'Payment';
  }, [activePayment?.label]);

  const checkNow = useCallback(
    async (refCode: string) => {
      if (resolvedRef.current === refCode) return;
      try {
        const res = await apiFetch<PaymentStatusResponse>(`/api/payments/status/${encodeURIComponent(refCode)}`);
        if (resolvedRef.current === refCode) return;
        if (res.status === 'verified') {
          resolvedRef.current = refCode;
          onUpdate({
            reference: res.reference,
            label: labelRef.current,
            amountTzs: res.amountTzs,
            phone: res.phoneNumber,
            status: 'verified',
            receiptNumber: res.receiptNumber,
            message: res.receiptNumber
              ? `Malipo yamekamilika na huduma imefunguliwa! Risiti: ${res.receiptNumber}`
              : 'Malipo yamekamilika na huduma imefunguliwa papo hapo!',
          });
          await onVerified();
          notify('success', 'Malipo yamethibitishwa! Huduma yako imewashwa papo hapo.');
        } else if (res.status === 'failed') {
          resolvedRef.current = refCode;
          onUpdate({
            reference: res.reference,
            label: labelRef.current,
            amountTzs: res.amountTzs,
            phone: res.phoneNumber,
            status: 'failed',
            message: res.note || 'Malipo hayakukamilika. Tafadhali jaribu tena.',
          });
          notify('error', res.note || 'Malipo hayakukamilika.');
        }
      } catch {
        // Ignore transient poll errors; next tick retries immediately
      }
    },
    [notify, onUpdate, onVerified],
  );

  useEffect(() => {
    if (!activePayment || activePayment.status !== 'pending') {
      attemptsRef.current = 0;
      return;
    }
    if (resolvedRef.current === activePayment.reference) {
      return;
    }
    const refCode = activePayment.reference;
    const initialTimer = setTimeout(() => {
      void checkNow(refCode);
    }, 1500);
    const timer = setInterval(() => {
      attemptsRef.current += 1;
      if (attemptsRef.current > 72) {
        clearInterval(timer);
        return;
      }
      void checkNow(refCode);
    }, 2500);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(timer);
    };
  }, [activePayment?.reference, activePayment?.status, checkNow]);

  return { checkNow };
}

export function WalletView({
  user,
  harakaPayConfigured,
  onNavigate,
  onRefreshBootstrap,
  notify,
}: {
  user: User;
  harakaPayConfigured: boolean;
  onNavigate: (page: PageId) => void;
  onRefreshBootstrap: () => Promise<void>;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  // Coin top-up state (5..200 Coins, 1 Coin = TZS 100)
  const [coinsCount, setCoinsCount] = useState(10);
  const [coinPayMode, setCoinPayMode] = useState<'wallet' | 'harakapay'>('harakapay');
  const [coinPhone, setCoinPhone] = useState(user.phone || '');
  const [buyingCoins, setBuyingCoins] = useState(false);

  // HarakaPay wallet deposit state
  const [phoneNumber, setPhoneNumber] = useState(user.phone || '');
  const [amountTzs, setAmountTzs] = useState('5000');
  const [submitting, setSubmitting] = useState(false);
  const [activePayment, setActivePayment] = useState<PendingHarakaPayment | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);

  const { checkNow } = usePaymentPolling(activePayment, setActivePayment, onRefreshBootstrap, notify);

  const coinTotalTzs = coinsCount * 100;

  async function handleBuyCoins(e: React.FormEvent) {
    e.preventDefault();
    const qty = Math.min(200, Math.max(5, Math.floor(Number(coinsCount) || 5)));
    setBuyingCoins(true);
    try {
      if (coinPayMode === 'wallet') {
        const res = await apiFetch<{
          coinsAdded: number;
          receiptNumber: string;
          user: { coins_balance: number };
        }>('/api/coins/buy-wallet', {
          method: 'POST',
          body: JSON.stringify({ coins: qty }),
        });
        await onRefreshBootstrap();
        notify('success', `Purchased ${res.coinsAdded} Coins! New balance: ${res.user.coins_balance} Coins.`);
      } else {
        const res = await apiFetch<{
          reference: string;
          coins: number;
          amountTzs: number;
          message: string;
        }>('/api/coins/buy-harakapay', {
          method: 'POST',
          body: JSON.stringify({
            coins: qty,
            phoneNumber: coinPhone,
          }),
        });
        setActivePayment({
          reference: res.reference,
          label: `${res.coins} Coins Top-Up`,
          amountTzs: res.amountTzs,
          phone: coinPhone,
          status: 'pending',
          message: res.message,
        });
        notify('success', 'USSD push imetumwa — ingiza PIN kwenye simu yako.');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Coin top-up failed.');
    } finally {
      setBuyingCoins(false);
    }
  }

  async function handleHarakaDeposit(e: React.FormEvent) {
    e.preventDefault();
    const amt = Math.round(Number(amountTzs));
    if (!Number.isFinite(amt) || amt < 100) {
      notify('error', 'Kiasi cha chini ni TZS 100.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ reference: string; amountTzs: number; message: string }>(
        '/api/payments/harakapay-deposit',
        {
          method: 'POST',
          body: JSON.stringify({ amountTzs: amt, phoneNumber }),
        },
      );
      setActivePayment({
        reference: res.reference,
        label: 'Wallet Deposit',
        amountTzs: res.amountTzs,
        phone: phoneNumber,
        status: 'pending',
        message: res.message,
      });
      notify('success', 'USSD push imetumwa — kamilisha kwa PIN yako.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to start HarakaPay payment.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleManualCheck() {
    if (!activePayment) return;
    setCheckingStatus(true);
    try {
      await checkNow(activePayment.reference);
    } finally {
      setCheckingStatus(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-amber-300">HARAKAPAY AUTOMATIC PAYMENTS</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1">BongoPlayApp Coins &amp; Wallet</h1>
        </div>
        <button
          onClick={() => onNavigate('transactions')}
          className="px-4 py-2 rounded-xl border border-white/15 text-xs font-medium text-slate-200 hover:border-cyan-400/50"
        >
          Transaction History
        </button>
      </div>

      {!harakaPayConfigured && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-200">
          HarakaPay haipo configured bado kwenye server. Admin anapaswa kuweka <span className="font-mono">HARAKAPAY_API_KEY</span> kwenye Secrets ili malipo ya automatic yafanye kazi.
        </div>
      )}

      {/* Balance Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="jamali-surface-elevated rounded-xl p-5 border border-amber-400/30">
          <p className="text-xs text-amber-300 font-medium">Available Coins</p>
          <p className="text-2xl font-bold text-white mt-1 tabular-nums flex items-center gap-2">
            <Coins className="w-6 h-6 text-amber-300" />
            <span>{user.coins_balance} Coins</span>
          </p>
          <p className="text-[11px] text-slate-400 mt-1">1 Coin = TZS 100 · Bot Deploy = 10 Coins</p>
        </div>
        <div className="jamali-surface rounded-xl p-5">
          <p className="text-xs text-slate-400">Wallet Balance (TZS)</p>
          <p className="text-2xl font-bold text-white mt-1 tabular-nums">
            {formatTzs(user.wallet_balance_tzs)}
          </p>
        </div>
        <div className="jamali-surface rounded-xl p-5">
          <p className="text-xs text-slate-400">Active Tier</p>
          <p className="text-2xl font-bold text-cyan-400 mt-1">{user.tier}</p>
        </div>
      </div>

      {/* Live HarakaPay Status Banner */}
      {activePayment && (
        <div
          className={`jamali-surface-elevated rounded-2xl p-5 border flex flex-wrap items-center justify-between gap-4 ${
            activePayment.status === 'verified'
              ? 'border-emerald-400/40 bg-emerald-500/5'
              : activePayment.status === 'failed'
              ? 'border-rose-400/40 bg-rose-500/5'
              : 'border-cyan-400/40 bg-cyan-500/5'
          }`}
        >
          <div className="flex items-start gap-3">
            {activePayment.status === 'verified' ? (
              <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
            ) : activePayment.status === 'failed' ? (
              <XCircle className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <Loader2 className="w-6 h-6 text-cyan-400 shrink-0 mt-0.5 animate-spin" />
            )}
            <div className="space-y-1">
              <p className="text-sm font-bold text-white">
                {activePayment.label} · {formatTzs(activePayment.amountTzs)} ({activePayment.status.toUpperCase()})
              </p>
              <p className="text-xs text-slate-300">{activePayment.message}</p>
              <p className="text-[11px] text-slate-400 font-mono">
                Ref: {activePayment.reference} · {activePayment.phone}
                {activePayment.receiptNumber ? ` · Receipt: ${activePayment.receiptNumber}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {activePayment.status === 'pending' && (
              <button
                type="button"
                onClick={handleManualCheck}
                disabled={checkingStatus}
                className="px-3.5 py-2 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-xs font-semibold text-cyan-200 inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                <span>Check Status</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActivePayment(null)}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* TOP UP COINS SECTION (5 - 200 COINS / TZS 500 - 20,000) */}
      <form onSubmit={handleBuyCoins} className="jamali-surface-elevated rounded-2xl p-6 space-y-5 border border-amber-400/20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <Coins className="w-5 h-5 text-amber-300" />
              <span>Top Up Bot Coins (5 – 200 Coins)</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              1 Coin = TZS 100. Minimum 5 Coins (TZS 500) up to 200 Coins (TZS 20,000). 10 Coins deploy 1 WhatsApp Bot.
            </p>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-amber-400/15 border border-amber-400/30 text-right">
            <p className="text-[11px] text-amber-200">Total Cost</p>
            <p className="text-lg font-bold text-white tabular-nums">{formatTzs(coinTotalTzs)}</p>
          </div>
        </div>

        {/* Preset Packs */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {COIN_PACKS.map((pack) => (
            <button
              key={pack.coins}
              type="button"
              onClick={() => setCoinsCount(pack.coins)}
              className={`p-3 rounded-xl border text-left transition-colors ${
                coinsCount === pack.coins
                  ? 'border-amber-400 bg-amber-400/15'
                  : 'border-white/10 bg-white/5 hover:border-white/25'
              }`}
            >
              <span className="text-[10px] font-semibold text-cyan-300 block">{pack.badge}</span>
              <span className="text-sm font-bold text-white block mt-0.5 tabular-nums">
                {pack.coins} Coins
              </span>
              <span className="text-[11px] text-amber-300 font-semibold tabular-nums">
                {formatTzs(pack.tzs)}
              </span>
            </button>
          ))}
        </div>

        {/* Slider & Exact Input */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
          <div className="sm:col-span-8 space-y-1.5">
            <label className="block text-xs text-slate-300">
              Slide or pick Coins amount ({coinsCount} Coins = {formatTzs(coinTotalTzs)})
            </label>
            <input
              type="range"
              min={5}
              max={200}
              step={1}
              value={coinsCount}
              onChange={(e) => setCoinsCount(Number(e.target.value))}
              className="w-full accent-amber-400"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-xs text-slate-300 mb-1">Exact Coins (5–200)</label>
            <input
              type="number"
              min={5}
              max={200}
              value={coinsCount}
              onChange={(e) => setCoinsCount(Math.min(200, Math.max(5, Number(e.target.value) || 5)))}
              className="w-full px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white font-mono tabular-nums"
            />
          </div>
        </div>

        {/* Payment Mode Switcher */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-white/5 border border-white/10">
          <button
            type="button"
            onClick={() => setCoinPayMode('harakapay')}
            className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
              coinPayMode === 'harakapay' ? 'bg-violet-600 text-white' : 'text-slate-300'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>HarakaPay (USSD)</span>
          </button>
          <button
            type="button"
            onClick={() => setCoinPayMode('wallet')}
            className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
              coinPayMode === 'wallet' ? 'bg-violet-600 text-white' : 'text-slate-300'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>Wallet ({formatTzs(user.wallet_balance_tzs)})</span>
          </button>
        </div>

        {coinPayMode === 'harakapay' ? (
          <div className="space-y-1.5">
            <label className="block text-xs text-slate-300">Namba ya Simu (Tanzania)</label>
            <input
              type="tel"
              required
              value={coinPhone}
              onChange={(e) => setCoinPhone(e.target.value)}
              placeholder="0712345678"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white font-mono focus:outline-none focus:border-cyan-400"
            />
          </div>
        ) : user.wallet_balance_tzs < coinTotalTzs ? (
          <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl p-3">
            Wallet balance is lower than {formatTzs(coinTotalTzs)}. Use HarakaPay above or top up your wallet below.
          </p>
        ) : null}

        <button
          type="submit"
          disabled={
            buyingCoins ||
            (coinPayMode === 'wallet' && user.wallet_balance_tzs < coinTotalTzs) ||
            (coinPayMode === 'harakapay' && !harakaPayConfigured)
          }
          className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 text-sm font-bold transition-colors"
        >
          {buyingCoins
            ? 'Inatuma ombi...'
            : coinPayMode === 'wallet'
            ? `Buy ${coinsCount} Coins Instantly (${formatTzs(coinTotalTzs)})`
            : `Lipa ${coinsCount} Coins kupitia HarakaPay (${formatTzs(coinTotalTzs)})`}
        </button>
      </form>

      {/* Wallet Deposit via HarakaPay */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <form onSubmit={handleHarakaDeposit} className="lg:col-span-7 jamali-surface rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-white">Jaza Wallet (HarakaPay)</h2>
            <span className="text-[11px] font-semibold text-emerald-300">Automatic USSD Push</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Namba ya Simu</label>
              <input
                type="tel"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="0712345678"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Kiasi (Min TZS 100)</label>
              <input
                type="number"
                min={100}
                step={100}
                required
                value={amountTzs}
                onChange={(e) => setAmountTzs(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {[100, 500, 1000, 5000, 10000, 20000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAmountTzs(String(preset))}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-200 tabular-nums"
              >
                {formatTzs(preset)}
              </button>
            ))}
          </div>

          <button
            type="submit"
            disabled={submitting || !harakaPayConfigured}
            className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
          >
            {submitting ? 'Inatuma USSD...' : 'Jaza Wallet kwa HarakaPay'}
          </button>
        </form>

        <div className="lg:col-span-5 jamali-surface rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-emerald-300">
            <Clock className="w-5 h-5" />
            <h2 className="text-lg font-bold text-white">Jinsi Inavyofanya Kazi</h2>
          </div>
          <ol className="text-xs text-slate-300 space-y-2.5 leading-relaxed list-decimal list-inside">
            <li>Weka namba yako ya simu (07XX au 06XX) na kiasi unachotaka.</li>
            <li>Bonyeza kulipa — utapokea ujumbe wa USSD kwenye simu yako.</li>
            <li>Ingiza PIN yako kuthibitisha malipo.</li>
            <li>Coins au Wallet yako itaongezwa automatic papo hapo.</li>
          </ol>
        </div>
      </div>
    </div>
  );
}

export function CheckoutView({
  user,
  target,
  harakaPayConfigured,
  onNavigate,
  onRefreshBootstrap,
  notify,
}: {
  user: User;
  target: CheckoutTarget | null;
  harakaPayConfigured: boolean;
  onNavigate: (page: PageId) => void;
  onRefreshBootstrap: () => Promise<void>;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [couponCode, setCouponCode] = useState('');
  const [discountPercent, setDiscountPercent] = useState(0);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [payMode, setPayMode] = useState<'wallet' | 'harakapay'>(
    user.wallet_balance_tzs > 0 ? 'wallet' : 'harakapay',
  );
  const [phoneNumber, setPhoneNumber] = useState(user.phone || '');
  const [processing, setProcessing] = useState(false);
  const [receipt, setReceipt] = useState<{ receiptNumber?: string; reference: string } | null>(null);
  const [activePayment, setActivePayment] = useState<PendingHarakaPayment | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);

  const handlePaymentUpdate = useCallback((next: PendingHarakaPayment) => {
    setActivePayment(next);
    if (next.status === 'verified') {
      setReceipt({ receiptNumber: next.receiptNumber, reference: next.reference });
    }
  }, []);

  const { checkNow } = usePaymentPolling(activePayment, handlePaymentUpdate, onRefreshBootstrap, notify);

  if (!target) {
    return (
      <div className="jamali-surface rounded-2xl p-10 text-center space-y-4 max-w-lg mx-auto">
        <CreditCard className="w-10 h-10 text-violet-400 mx-auto" />
        <h2 className="text-xl font-bold text-white">Your checkout queue is empty</h2>
        <p className="text-sm text-slate-400">
          Choose a digital resource from the Store or a subscription package from Premium.
        </p>
        <div className="flex justify-center gap-3">
          <button
            onClick={() => onNavigate('store')}
            className="px-5 py-2.5 rounded-xl bg-violet-600 text-white text-xs font-semibold"
          >
            Browse Store
          </button>
          <button
            onClick={() => onNavigate('pricing')}
            className="px-5 py-2.5 rounded-xl border border-white/15 text-slate-200 text-xs font-semibold"
          >
            View Plans
          </button>
        </div>
      </div>
    );
  }

  const effectiveDiscountPct =
    discountPercent > 0
      ? discountPercent
      : target.itemType === 'product' && user.tier === 'VIP'
      ? 20
      : 0;
  const discountTzs = Math.floor((target.priceTzs * effectiveDiscountPct) / 100);
  const finalPrice = Math.max(0, target.priceTzs - discountTzs);
  const insufficientWallet = user.wallet_balance_tzs < finalPrice;

  async function applyCoupon() {
    if (!couponCode.trim()) return;
    setValidatingCoupon(true);
    try {
      const res = await apiFetch<{ valid: boolean; discountPercent: number; code: string }>(
        '/api/coupons/validate',
        {
          method: 'POST',
          body: JSON.stringify({ code: couponCode }),
        },
      );
      setDiscountPercent(res.discountPercent);
      notify('success', `Coupon ${res.code} applied (${res.discountPercent}% off).`);
    } catch (err) {
      setDiscountPercent(0);
      notify('error', err instanceof Error ? err.message : 'Invalid coupon');
    } finally {
      setValidatingCoupon(false);
    }
  }

  async function completeWalletPurchase() {
    if (!target) return;
    setProcessing(true);
    try {
      const res = await apiFetch<{ receiptNumber: string; reference: string }>('/api/checkout', {
        method: 'POST',
        body: JSON.stringify({
          itemType: target.itemType,
          itemId: target.itemId,
          couponCode: discountPercent > 0 ? couponCode : '',
        }),
      });
      setReceipt({ receiptNumber: res.receiptNumber, reference: res.reference });
      await onRefreshBootstrap();
      notify('success', `Payment complete! ${target.title} activated.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setProcessing(false);
    }
  }

  async function startHarakaCheckout() {
    if (!target) return;
    setProcessing(true);
    try {
      const res = await apiFetch<{ reference: string; amountTzs: number; message: string }>(
        '/api/payments/harakapay-checkout',
        {
          method: 'POST',
          body: JSON.stringify({
            itemType: target.itemType,
            itemId: target.itemId,
            couponCode: discountPercent > 0 ? couponCode : '',
            phoneNumber,
          }),
        },
      );
      setActivePayment({
        reference: res.reference,
        label: target.title,
        amountTzs: res.amountTzs,
        phone: phoneNumber,
        status: 'pending',
        message: res.message,
      });
      notify('success', 'USSD push imetumwa — ingiza PIN kwenye simu yako.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'HarakaPay checkout failed');
    } finally {
      setProcessing(false);
    }
  }

  if (receipt) {
    return (
      <div className="jamali-surface-elevated rounded-2xl p-8 max-w-xl mx-auto space-y-5 text-center">
        <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
        <h2 className="text-2xl font-bold text-white">Service Activated</h2>
        <p className="text-sm text-slate-300">{target.title} has been unlocked on your account.</p>
        <div className="p-4 rounded-xl bg-black/40 border border-white/10 text-xs space-y-2 text-left">
          {receipt.receiptNumber && (
            <div className="flex justify-between">
              <span className="text-slate-400">Receipt Number</span>
              <span className="font-mono text-amber-300">{receipt.receiptNumber}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-slate-400">Order Reference</span>
            <span className="font-mono text-slate-200">{receipt.reference}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Total Amount</span>
            <span className="font-bold text-white tabular-nums">{formatTzs(finalPrice)}</span>
          </div>
        </div>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <button
            onClick={() => onNavigate('transactions')}
            className="px-5 py-2.5 rounded-xl bg-violet-600 text-white text-xs font-semibold"
          >
            View Transaction History
          </button>
          <button
            onClick={() => onNavigate('dashboard')}
            className="px-5 py-2.5 rounded-xl border border-white/15 text-slate-200 text-xs font-semibold"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto jamali-surface rounded-2xl p-6 sm:p-8 space-y-6">
      <div>
        <p className="text-xs text-cyan-400 font-medium">CHECKOUT &amp; HARAKAPAY</p>
        <h1 className="text-2xl font-bold text-white mt-1">{target.title}</h1>
        <p className="text-xs text-slate-400 mt-1">{target.subtitle}</p>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Tag className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={couponCode}
            onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
            placeholder="Enter coupon code"
            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
          />
        </div>
        <button
          type="button"
          onClick={applyCoupon}
          disabled={validatingCoupon}
          className="px-4 py-2.5 rounded-xl border border-white/15 hover:border-cyan-400/50 text-xs font-medium text-white shrink-0"
        >
          {validatingCoupon ? 'Checking...' : 'Apply'}
        </button>
      </div>

      <div className="space-y-2.5 pt-3 border-t border-white/10 text-sm">
        <div className="flex justify-between text-slate-300">
          <span>Subtotal</span>
          <span className="tabular-nums">{formatTzs(target.priceTzs)}</span>
        </div>
        {discountTzs > 0 && (
          <div className="flex justify-between text-emerald-400">
            <span>Discount ({effectiveDiscountPct}%)</span>
            <span className="tabular-nums">-{formatTzs(discountTzs)}</span>
          </div>
        )}
        <div className="flex justify-between text-white font-bold text-base pt-2 border-t border-white/10">
          <span>Total Due</span>
          <span className="tabular-nums">{formatTzs(finalPrice)}</span>
        </div>
      </div>

      {/* Payment mode switch: HarakaPay or Wallet */}
      <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-white/5 border border-white/10">
        <button
          type="button"
          onClick={() => setPayMode('harakapay')}
          className={`py-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
            payMode === 'harakapay' ? 'bg-violet-600 text-white' : 'text-slate-300'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>HarakaPay (USSD)</span>
        </button>
        <button
          type="button"
          onClick={() => setPayMode('wallet')}
          className={`py-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
            payMode === 'wallet' ? 'bg-violet-600 text-white' : 'text-slate-300'
          }`}
        >
          <Wallet className="w-3.5 h-3.5" />
          <span>Wallet ({formatTzs(user.wallet_balance_tzs)})</span>
        </button>
      </div>

      {activePayment && (
        <div
          className={`p-4 rounded-xl border text-xs space-y-2 ${
            activePayment.status === 'failed'
              ? 'border-rose-400/40 bg-rose-500/10 text-rose-200'
              : 'border-cyan-400/40 bg-cyan-500/10 text-cyan-100'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold flex items-center gap-2">
              {activePayment.status === 'pending' && <Loader2 className="w-4 h-4 animate-spin" />}
              {activePayment.status === 'failed' && <XCircle className="w-4 h-4 text-rose-300" />}
              {activePayment.message}
            </span>
            {activePayment.status === 'pending' && (
              <button
                type="button"
                disabled={checkingStatus}
                onClick={async () => {
                  setCheckingStatus(true);
                  try {
                    await checkNow(activePayment.reference);
                  } finally {
                    setCheckingStatus(false);
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold shrink-0"
              >
                Check
              </button>
            )}
          </div>
          <p className="font-mono text-[11px] opacity-80">Ref: {activePayment.reference}</p>
        </div>
      )}

      {payMode === 'harakapay' ? (
        <div className="space-y-4">
          {!harakaPayConfigured && (
            <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-xl p-3">
              HarakaPay haipo configured bado kwenye server. Weka <span className="font-mono">HARAKAPAY_API_KEY</span> kwenye Secrets.
            </p>
          )}
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Namba ya Simu (Tanzania)</label>
            <input
              type="tel"
              required
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="0712345678"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white font-mono focus:outline-none focus:border-cyan-400"
            />
          </div>
          <button
            type="button"
            onClick={startHarakaCheckout}
            disabled={processing || !harakaPayConfigured || !phoneNumber.trim() || finalPrice < 100}
            className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
          >
            {processing ? 'Inatuma USSD...' : `Lipa ${formatTzs(finalPrice)} kwa HarakaPay`}
          </button>
          {finalPrice < 100 && finalPrice > 0 && (
            <p className="text-[11px] text-amber-300">Kiasi cha chini kwa HarakaPay ni TZS 100. Tumia Wallet kulipia.</p>
          )}
        </div>
      ) : insufficientWallet ? (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-3">
          <p className="text-xs text-rose-200">
            Wallet balance is lower than {formatTzs(finalPrice)}. Lipa moja kwa moja na HarakaPay au jaza wallet kwanza.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPayMode('harakapay')}
              className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
            >
              Lipa na HarakaPay
            </button>
            <button
              type="button"
              onClick={() => onNavigate('wallet')}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
            >
              Jaza Wallet
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={completeWalletPurchase}
          disabled={processing}
          className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
        >
          {processing ? 'Activating Service...' : `Pay ${formatTzs(finalPrice)} from Wallet`}
        </button>
      )}
    </div>
  );
}

export function TransactionsView({
  onNavigate,
}: {
  onNavigate: (page: PageId) => void;
}) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<Transaction | null>(null);

  const loadTransactions = useCallback(() => {
    setLoading(true);
    apiFetch<{ transactions: Transaction[] }>('/api/transactions')
      .then((res) => setTransactions(res.transactions))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Transaction History &amp; Receipts</h1>
          <p className="text-sm text-slate-400 mt-1">
            HarakaPay mobile money deposits, Coin top-ups, subscriptions, and store purchases.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadTransactions}
            className="px-3.5 py-2 rounded-xl border border-white/15 text-xs font-medium text-slate-200 hover:border-cyan-400/50 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={() => onNavigate('wallet')}
            className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold"
          >
            Buy Coins / Deposit
          </button>
        </div>
      </div>

      <div className="jamali-surface rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-slate-400">
              <tr>
                <th className="py-3.5 px-4 font-medium">Reference</th>
                <th className="py-3.5 px-4 font-medium">Type</th>
                <th className="py-3.5 px-4 font-medium">Method</th>
                <th className="py-3.5 px-4 font-medium text-right">Amount</th>
                <th className="py-3.5 px-4 font-medium">Status</th>
                <th className="py-3.5 px-4 font-medium text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Loading ledger...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No transactions recorded yet.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-mono text-slate-200">{tx.reference}</td>
                    <td className="py-3 px-4 capitalize text-slate-300">{tx.type.replace('_', ' ')}</td>
                    <td className="py-3 px-4 text-slate-300">
                      <span className="uppercase">{tx.provider.replace('_', ' ')}</span>
                      {tx.phone_number ? (
                        <span className="block font-mono text-[11px] text-cyan-300">{tx.phone_number}</span>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-white tabular-nums">
                      {formatTzs(tx.net_amount_tzs)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          tx.status === 'verified'
                            ? 'text-emerald-400 font-medium'
                            : tx.status === 'pending'
                            ? 'text-amber-300 font-medium'
                            : 'text-rose-400 font-medium'
                        }
                      >
                        {tx.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {tx.receipt_number ? (
                        <button
                          onClick={() => setSelectedReceipt(tx)}
                          className="text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>{tx.receipt_number}</span>
                        </button>
                      ) : tx.status === 'failed' ? (
                        <span className="text-rose-400">Failed</span>
                      ) : (
                        <span className="text-slate-500">Pending</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedReceipt && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="jamali-surface-elevated rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <p className="text-xs text-cyan-400">BONGOPLAYAPP PAYMENT RECEIPT</p>
                <h3 className="text-lg font-bold text-white">{selectedReceipt.receipt_number}</h3>
              </div>
              <button onClick={() => setSelectedReceipt(null)} className="p-1.5 text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Transaction Reference</span>
                <span className="font-mono text-white">{selectedReceipt.reference}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Payment Method</span>
                <span className="uppercase text-slate-200">{selectedReceipt.provider.replace('_', ' ')}</span>
              </div>
              {selectedReceipt.phone_number && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Phone Number</span>
                  <span className="font-mono text-cyan-300">{selectedReceipt.phone_number}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-400">Verified At</span>
                <span className="text-slate-200 tabular-nums">{selectedReceipt.webhook_verified_at || selectedReceipt.created_at}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-white/10 text-sm font-bold text-white">
                <span>Net Amount</span>
                <span className="tabular-nums">{formatTzs(selectedReceipt.net_amount_tzs)}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
