import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  Phone,
  ShieldCheck,
  Smartphone,
  User as UserIcon,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatTzs } from '../lib/api.ts';
import type { SubscriptionPlan, User } from '../types.ts';

interface PremiumPackageOption {
  id: string;
  label: string;
  priceTzs: number;
  icon: 'clock' | 'calendar';
  bestValue?: boolean;
  planMatchSlug: 'PREMIUM' | 'VIP';
}

const PREMIUM_PACKAGES: PremiumPackageOption[] = [
  { id: '1h', label: 'Saa 1', priceTzs: 500, icon: 'clock', planMatchSlug: 'PREMIUM' },
  { id: '1d', label: 'Siku 1', priceTzs: 1000, icon: 'calendar', planMatchSlug: 'PREMIUM' },
  { id: '1w', label: 'Wiki 1', priceTzs: 2500, icon: 'calendar', planMatchSlug: 'PREMIUM' },
  { id: '2w', label: 'Wiki 2', priceTzs: 5000, icon: 'calendar', planMatchSlug: 'PREMIUM' },
  { id: '1m', label: 'Mwezi 1', priceTzs: 10000, icon: 'calendar', bestValue: true, planMatchSlug: 'PREMIUM' },
];

export function PremiumUnlockModal({
  open,
  title,
  posterUrl,
  user,
  plans,
  settings,
  harakaPayConfigured,
  onClose,
  onRequireAuth,
  onRefreshBootstrap,
  notify,
}: {
  open: boolean;
  title?: string;
  posterUrl?: string;
  user: User | null;
  plans: SubscriptionPlan[];
  settings: Record<string, string>;
  harakaPayConfigured: boolean;
  onClose: () => void;
  onRequireAuth: () => void;
  onRefreshBootstrap: () => Promise<void>;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [selectedId, setSelectedId] = useState<string>('1h');
  const [phone, setPhone] = useState<string>(user?.phone || '');
  const [accessKey, setAccessKey] = useState<string>('');
  const [paying, setPaying] = useState(false);
  const [checkingKey, setCheckingKey] = useState(false);
  const [keyStatus, setKeyStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pendingRef, setPendingRef] = useState<string | null>(null);
  const [paymentState, setPaymentState] = useState<'idle' | 'pending' | 'verified' | 'failed'>('idle');
  const [paymentMessage, setPaymentMessage] = useState('');

  useEffect(() => {
    if (user?.phone && !phone) {
      setPhone(user.phone);
    }
  }, [user?.phone, phone]);

  useEffect(() => {
    if (!open) {
      setPaymentState('idle');
      setPendingRef(null);
      setPaymentMessage('');
      setKeyStatus(null);
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Poll HarakaPay transaction status when USSD push is sent
  useEffect(() => {
    if (!open || !pendingRef || paymentState !== 'pending') return;
    let cancelled = false;
    let attempts = 0;

    const timer = setInterval(async () => {
      attempts += 1;
      if (attempts > 72 || cancelled) {
        clearInterval(timer);
        return;
      }
      try {
        const res = await apiFetch<{ status: string; receiptNumber?: string; note?: string }>(
          `/api/payments/status/${encodeURIComponent(pendingRef)}`,
        );
        if (cancelled) return;
        if (res.status === 'verified') {
          setPaymentState('verified');
          setPaymentMessage(
            res.receiptNumber
              ? `Malipo yamekamilika! Risiti: ${res.receiptNumber}`
              : 'Malipo yamekamilika! Akaunti yako imewashwa.',
          );
          await onRefreshBootstrap();
          notify('success', 'Malipo yamethibitishwa! Furahia Premium.');
          clearInterval(timer);
        } else if (res.status === 'failed') {
          setPaymentState('failed');
          setPaymentMessage(res.note || 'Malipo hayakukamilika. Tafadhali jaribu tena.');
          notify('error', res.note || 'Malipo hayakukamilika.');
          clearInterval(timer);
        }
      } catch {
        // retry on next tick
      }
    }, 2500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [open, pendingRef, paymentState, onRefreshBootstrap, notify]);

  if (!open) return null;

  const selectedPkg = PREMIUM_PACKAGES.find((p) => p.id === selectedId) || PREMIUM_PACKAGES[0];
  const matchedPlan =
    plans.find((p) => p.slug === selectedPkg.planMatchSlug) ||
    plans.find((p) => p.category === 'membership' && p.price_tzs > 0);
  const heroBg = posterUrl || '/src/assets/images/hero_jamali_showcase_1797514437687.jpg';
  const supportPhone = (settings.contact_phone || '+255 798 172 655').trim();
  const supportWhatsApp = settings.support_whatsapp_url || 'https://wa.me/255798172655';

  async function handlePayNow(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onClose();
      onRequireAuth();
      return;
    }
    const cleanPhone = phone.replace(/\s+/g, '');
    if (!cleanPhone || cleanPhone.length < 9) {
      notify('error', 'Weka namba sahihi ya simu (07XXXXXXXX au 06XXXXXXXX).');
      return;
    }
    if (!harakaPayConfigured) {
      notify('error', 'HarakaPay haijaunganishwa bado. Tumia WhatsApp support hapa chini.');
      return;
    }

    setPaying(true);
    setPaymentMessage('');
    try {
      // Use direct plan checkout if user picked Monthly or HarakaPay deposit for flexible durations
      if (selectedPkg.id === '1m' && matchedPlan) {
        const res = await apiFetch<{ reference: string; message: string }>(
          '/api/payments/harakapay-checkout',
          {
            method: 'POST',
            body: JSON.stringify({
              itemType: 'plan',
              itemId: matchedPlan.id,
              phoneNumber: cleanPhone,
              couponCode: keyStatus?.kind === 'ok' ? accessKey.trim() : '',
            }),
          },
        );
        setPendingRef(res.reference);
        setPaymentState('pending');
        setPaymentMessage(res.message || 'USSD push imetumwa kwenye simu yako. Ingiza PIN kuthibitisha.');
        notify('success', 'Ombi la malipo limetumwa kwenye simu yako!');
      } else {
        const res = await apiFetch<{ reference: string; message: string }>(
          '/api/payments/harakapay-deposit',
          {
            method: 'POST',
            body: JSON.stringify({
              amountTzs: selectedPkg.priceTzs,
              phoneNumber: cleanPhone,
            }),
          },
        );
        setPendingRef(res.reference);
        setPaymentState('pending');
        setPaymentMessage(
          res.message ||
            `USSD push ya Tsh ${selectedPkg.priceTzs.toLocaleString()} imetumwa kwa kifurushi cha ${selectedPkg.label}.`,
        );
        notify('success', 'USSD push imetumwa — ingiza PIN kwenye simu yako.');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Imeshindikana kuanzisha malipo.');
    } finally {
      setPaying(false);
    }
  }

  async function handleRedeemKey(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onClose();
      onRequireAuth();
      return;
    }
    const trimmed = accessKey.trim().toUpperCase();
    if (!trimmed) {
      setKeyStatus({ kind: 'err', text: 'Weka Access Key au coupon code kwanza.' });
      return;
    }
    setCheckingKey(true);
    setKeyStatus(null);
    try {
      const res = await apiFetch<{ valid: boolean; code: string; discountPercent: number }>(
        '/api/coupons/validate',
        {
          method: 'POST',
          body: JSON.stringify({ code: trimmed }),
        },
      );
      setKeyStatus({
        kind: 'ok',
        text: `Key "${res.code}" ni sahihi! Punguzo la ${res.discountPercent}% limeongezwa.`,
      });
      notify('success', `Key ${res.code} imekubaliwa (${res.discountPercent}% punguzo).`);
    } catch (err) {
      setKeyStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Access Key si sahihi au imeisha muda.',
      });
    } finally {
      setCheckingKey(false);
    }
  }

  function copyValue(val: string, label: string) {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(val);
      notify('info', `${label} imenakiliwa.`);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Premium Access"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg rounded-3xl overflow-hidden bg-[#0a0a0f] border border-white/15 shadow-2xl my-auto max-h-[95dvh] overflow-y-auto bp-hide-scrollbar"
      >
        {/* Dramatic Hero Header with Glowing Crimson Lock */}
        <div className="relative h-52 sm:h-56 overflow-hidden">
          <img
            src={heroBg}
            alt={title || 'Premium Channel'}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/45 to-[#0a0a0f]" />

          {/* Top Bar inside Hero */}
          <div className="absolute top-3.5 inset-x-4 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-rose-500 to-orange-500 flex items-center justify-center shadow-lg">
                <Crown className="w-4 h-4 text-white" />
              </span>
              <span className="font-display font-extrabold text-sm tracking-tight text-white drop-shadow">
                BONGO <span className="text-rose-400">PLAY</span>
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Funga"
              className="w-9 h-9 rounded-full bg-black/60 hover:bg-black/85 border border-white/25 text-white flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Center Glowing Lock + Heading */}
          <div className="absolute inset-x-4 bottom-3 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-full bg-gradient-to-br from-rose-500 to-red-700 border-2 border-rose-300/80 shadow-[0_0_32px_rgba(244,63,94,0.8)] flex items-center justify-center mb-2.5">
              <Lock className="w-7 h-7 text-white" />
            </div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-white tracking-wide uppercase leading-tight drop-shadow">
              Channel ya Premium
              {title ? <span className="text-rose-500"> - {title}</span> : null}
            </h2>
            <p className="text-xs text-slate-300 mt-1 max-w-xs">
              Key moja tu hufungua channel zote za Premium kwenye tovuti nzima.
            </p>
          </div>
        </div>

        {/* Body Content */}
        <div className="p-4 sm:p-5 space-y-4">
          {/* Package Duration Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Crown className="w-4 h-4 text-amber-400" />
              <span>Chagua Kifurushi cha Premium</span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {PREMIUM_PACKAGES.map((pkg) => {
                const isSelected = selectedId === pkg.id;
                const isMonthly = pkg.bestValue;
                return (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => setSelectedId(pkg.id)}
                    className={`relative rounded-xl p-3.5 text-left transition-all border ${
                      isMonthly ? 'col-span-2' : ''
                    } ${
                      isSelected
                        ? isMonthly
                          ? 'bg-gradient-to-r from-amber-500/20 via-amber-900/20 to-[#141114] border-amber-400 shadow-[0_0_22px_rgba(251,191,36,0.28)]'
                          : 'bg-gradient-to-r from-rose-600/20 to-[#160c0f] border-rose-500 shadow-[0_0_22px_rgba(244,63,94,0.3)]'
                        : isMonthly
                          ? 'bg-[#17130a] border-amber-500/45 hover:border-amber-400'
                          : 'bg-[#141418] border-white/10 hover:border-white/25'
                    }`}
                  >
                    {isSelected && (
                      <span
                        className={`absolute -top-2.5 right-3 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase inline-flex items-center gap-1 ${
                          isMonthly ? 'bg-amber-400 text-slate-950' : 'bg-rose-600 text-white'
                        }`}
                      >
                        <Check className="w-2.5 h-2.5" />
                        <span>Imechaguliwa</span>
                      </span>
                    )}
                    {!isSelected && isMonthly && (
                      <span className="absolute -top-2.5 right-3 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/60 text-amber-300 text-[9px] font-bold uppercase inline-flex items-center gap-1">
                        <Crown className="w-2.5 h-2.5" />
                        <span>Best Value</span>
                      </span>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                            isSelected
                              ? isMonthly
                                ? 'bg-amber-400/25 text-amber-300'
                                : 'bg-rose-500/25 text-rose-300'
                              : 'bg-white/5 text-slate-300'
                          }`}
                        >
                          {pkg.icon === 'clock' ? (
                            <Clock className="w-4 h-4" />
                          ) : (
                            <Calendar className="w-4 h-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-200">{pkg.label}</p>
                          <p
                            className={`text-sm sm:text-base font-extrabold tabular-nums ${
                              isMonthly
                                ? 'text-amber-300'
                                : isSelected
                                  ? 'text-rose-400'
                                  : 'text-white'
                            }`}
                          >
                            Tsh {pkg.priceTzs.toLocaleString()}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? isMonthly
                              ? 'bg-amber-400 border-amber-300 text-slate-950'
                              : 'bg-rose-500 border-rose-400 text-white'
                            : 'border-white/25'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Direct Mobile Money Payment Card */}
          <form
            onSubmit={handlePayNow}
            className="rounded-2xl bg-[#111318] border border-white/15 p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-400 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-white leading-tight">Malipo ya Moja kwa Moja</h3>
                  <p className="text-[11px] text-slate-400">
                    M-Pesa, Mixx by Yas, Airtel Money, Halopesa
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[10px] text-slate-400">Jumla</p>
                <p className="text-base font-extrabold text-emerald-400 tabular-nums">
                  Tsh {selectedPkg.priceTzs.toLocaleString()}
                </p>
              </div>
            </div>

            {/* Network Labels */}
            <div className="grid grid-cols-4 gap-1.5 text-[10px] font-bold text-center">
              <span className="py-1.5 rounded-lg bg-emerald-700/90 text-white">M-Pesa</span>
              <span className="py-1.5 rounded-lg bg-rose-700/90 text-white">Mixx by Yas</span>
              <span className="py-1.5 rounded-lg bg-red-600/90 text-white">Airtel</span>
              <span className="py-1.5 rounded-lg bg-emerald-800/90 text-emerald-100">Halopesa</span>
            </div>

            {paymentState !== 'idle' && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                  paymentState === 'verified'
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                    : paymentState === 'failed'
                      ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                      : 'bg-cyan-500/10 border-cyan-400/35 text-cyan-200'
                }`}
              >
                {paymentState === 'verified' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                ) : paymentState === 'failed' ? (
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                ) : (
                  <Loader2 className="w-4 h-4 shrink-0 mt-0.5 animate-spin text-cyan-400" />
                )}
                <span>{paymentMessage}</span>
              </div>
            )}

            <div className="relative">
              <Phone className="w-4 h-4 text-emerald-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Namba ya simu (07XXXXXXXX)"
                className="w-full pl-10 pr-4 py-3 rounded-xl bg-black/50 border border-white/15 text-sm text-white placeholder:text-slate-500 font-mono focus:outline-none focus:border-emerald-400"
              />
            </div>

            <button
              type="submit"
              disabled={paying || paymentState === 'verified'}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-600 via-emerald-500 to-green-600 hover:brightness-110 disabled:opacity-60 text-white text-sm font-extrabold transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25"
            >
              {paying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Inatuma USSD...</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  <span>
                    Lipa {formatTzs(selectedPkg.priceTzs)} ({selectedPkg.label})
                  </span>
                </>
              )}
            </button>
          </form>

          {/* Redeem Access Key Card */}
          <form
            onSubmit={handleRedeemKey}
            className="rounded-2xl bg-[#121015] border border-white/12 p-4 space-y-3"
          >
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-full bg-rose-600/20 border border-rose-500/40 text-rose-400 flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </span>
              <p className="text-xs sm:text-sm font-bold text-white leading-snug">
                Weka <span className="text-rose-400">Access Key</span> Kufungua Channel Zote za{' '}
                <span className="text-rose-400">Premium</span>
              </p>
            </div>

            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={accessKey}
                onChange={(e) => setAccessKey(e.target.value)}
                placeholder="MF. BONGO-1D-ABCD1234"
                className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-black/50 border border-white/15 text-xs sm:text-sm text-white placeholder:text-slate-500 font-mono uppercase focus:outline-none focus:border-rose-400"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    const txt = await navigator.clipboard.readText();
                    if (txt) setAccessKey(txt.trim());
                  } catch {
                    notify('info', 'Bandika key yako moja kwa moja.');
                  }
                }}
                aria-label="Paste key"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <Copy className="w-4 h-4" />
              </button>
            </div>

            {keyStatus && (
              <p
                className={`text-xs font-medium ${
                  keyStatus.kind === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {keyStatus.text}
              </p>
            )}

            <button
              type="submit"
              disabled={checkingKey}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-rose-700 via-red-600 to-rose-700 hover:brightness-110 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-rose-900/40"
            >
              {checkingKey ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <KeyRound className="w-4 h-4" />
              )}
              <span>Washa Key</span>
            </button>
          </form>

          {/* Manual WhatsApp Support Footer */}
          <div className="rounded-2xl bg-gradient-to-br from-emerald-950/55 via-[#0d1212] to-[#0a0b10] border border-emerald-500/25 p-4 space-y-2.5">
            <a
              href={supportWhatsApp}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 text-sm font-bold text-white hover:text-emerald-300 transition-colors"
            >
              <span className="w-9 h-9 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0">
                <MessageCircle className="w-5 h-5" />
              </span>
              <span>Malipo ya Kawaida / WhatsApp</span>
            </a>

            <div className="space-y-1.5 text-xs text-slate-300 pl-1">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-slate-400">
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Namba:</span>
                </span>
                <button
                  type="button"
                  onClick={() => copyValue(supportPhone, 'Namba')}
                  className="inline-flex items-center gap-1.5 font-mono font-bold text-white hover:text-emerald-300"
                >
                  <span>{supportPhone}</span>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                </button>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-slate-400">
                  <UserIcon className="w-3.5 h-3.5" />
                  <span>Jina:</span>
                </span>
                <span className="font-semibold text-white">BongoPlayApp Support</span>
              </div>
            </div>

            <div className="pt-2 border-t border-white/10 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Malipo salama na uanzishaji wa papo hapo</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
