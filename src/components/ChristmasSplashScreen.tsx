import React, { useEffect, useMemo, useState } from 'react';
import { Gift, Snowflake, Sparkles, Star, X } from 'lucide-react';

const SPLASH_DURATION_MS = 5000;
const EXIT_FADE_MS = 550;

const FESTIVE_MESSAGES = [
  'Tunafungua zawadi yako ya Krismasi...',
  'Tunaandaa filamu, muziki na comedy...',
  'Tunakutakia amani, furaha na baraka tele...',
  'Karibu kwenye BongoPlayApp!',
];

export function ChristmasSplashScreen({ onComplete }: { onComplete: () => void }) {
  const [progress, setProgress] = useState(0);
  const [exiting, setExiting] = useState(false);

  const snowflakes = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        id: i,
        left: `${(i * 37) % 100}%`,
        size: 6 + (i % 4) * 3,
        duration: 4.8 + (i % 5) * 1.15,
        delay: -(i * 0.45),
        opacity: 0.35 + (i % 3) * 0.22,
        isGold: i % 5 === 0,
      })),
    [],
  );

  const twinkleStars = useMemo(
    () => [
      { top: '12%', left: '14%', delay: '0s', size: 'w-4 h-4' },
      { top: '18%', right: '16%', delay: '0.5s', size: 'w-5 h-5' },
      { top: '34%', left: '8%', delay: '1.1s', size: 'w-3.5 h-3.5' },
      { top: '38%', right: '10%', delay: '0.8s', size: 'w-4 h-4' },
      { bottom: '22%', left: '15%', delay: '0.3s', size: 'w-4 h-4' },
      { bottom: '18%', right: '14%', delay: '1.4s', size: 'w-5 h-5' },
    ],
    [],
  );

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    let finished = false;
    const start = performance.now();

    const tick = (now: number) => {
      const elapsed = now - start;
      const pct = Math.min(100, (elapsed / SPLASH_DURATION_MS) * 100);
      setProgress(pct);

      if (elapsed >= SPLASH_DURATION_MS) {
        if (!finished) {
          finished = true;
          setExiting(true);
          window.setTimeout(onComplete, EXIT_FADE_MS);
        }
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [onComplete]);

  function handleSkip() {
    if (exiting) return;
    setProgress(100);
    setExiting(true);
    window.setTimeout(onComplete, 320);
  }

  const secondsLeft = Math.max(0, Math.ceil(((100 - progress) / 100) * (SPLASH_DURATION_MS / 1000)));
  const msgIdx = Math.min(
    FESTIVE_MESSAGES.length - 1,
    Math.floor((progress / 100) * FESTIVE_MESSAGES.length),
  );

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Heri ya Krismasi inapakia"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-[#7f1d1d] via-[#b91c1c] to-[#5c0b0b] px-5 py-8 transition-all duration-500 ${
        exiting ? 'opacity-0 scale-105 pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Santa Suit Velvet Crimson, Snowy White & Gold Ambient Glows */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-28 left-1/2 -translate-x-1/2 w-[560px] h-[560px] rounded-full bg-white/15 blur-[120px]" />
        <div className="absolute -bottom-32 -left-24 w-[480px] h-[480px] rounded-full bg-red-950/70 blur-[120px]" />
        <div className="absolute top-1/3 -right-24 w-[420px] h-[420px] rounded-full bg-amber-400/20 blur-[120px]" />
      </div>

      {/* Crisp Snowy-White Top & Bottom Trim like Santa's Coat */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-0 inset-x-0 h-2.5 bg-gradient-to-b from-white via-white/90 to-transparent opacity-90"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed bottom-0 inset-x-0 h-3 bg-gradient-to-t from-white via-white/85 to-transparent opacity-90"
      />

      {/* Falling Snowflakes & Gold Dust */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {snowflakes.map((flake) => (
          <span
            key={flake.id}
            className={`xmas-snowflake absolute -top-6 ${
              flake.isGold ? 'text-amber-200' : 'text-white'
            }`}
            style={{
              left: flake.left,
              animationDuration: `${flake.duration}s`,
              animationDelay: `${flake.delay}s`,
              opacity: flake.opacity,
            }}
          >
            {flake.isGold ? (
              <Sparkles style={{ width: flake.size + 2, height: flake.size + 2 }} />
            ) : (
              <Snowflake style={{ width: flake.size, height: flake.size }} />
            )}
          </span>
        ))}
      </div>

      {/* Twinkling Corner Stars */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {twinkleStars.map((st, idx) => (
          <Star
            key={idx}
            className={`xmas-twinkle absolute text-white/90 fill-amber-200/70 ${st.size}`}
            style={{
              top: st.top,
              left: st.left,
              right: st.right,
              bottom: st.bottom,
              animationDelay: st.delay,
            }}
          />
        ))}
      </div>

      {/* Skip Button */}
      <button
        type="button"
        onClick={handleSkip}
        className="absolute top-6 right-5 z-20 px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/40 backdrop-blur-md text-xs font-bold text-white inline-flex items-center gap-1.5 transition-colors shadow-md"
      >
        <span>Ruka</span>
        <X className="w-3.5 h-3.5" />
      </button>

      {/* Main Centered Holiday Showcase */}
      <div className="relative z-10 flex flex-col items-center text-center max-w-lg w-full space-y-6">
        {/* Top Season Badge (Santa White & Gold on Crimson) */}
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white text-[#991b1b] border-2 border-amber-300 shadow-lg shadow-red-950/40">
          <Snowflake className="w-3.5 h-3.5 text-[#b91c1c] animate-spin" style={{ animationDuration: '7s' }} />
          <span className="text-[11px] font-extrabold tracking-wider uppercase">
            Special Christmas Wish
          </span>
          <Sparkles className="w-3.5 h-3.5 text-amber-500" />
        </div>

        {/* Glowing Floating Christmas Gift Artwork (Snowy White Trim + Gold Ring) */}
        <div className="relative flex items-center justify-center">
          <div className="absolute -inset-4 rounded-[2.2rem] bg-gradient-to-tr from-white/40 via-amber-300/40 to-white/30 blur-xl opacity-85 animate-pulse" />
          <div className="xmas-float relative w-52 h-52 sm:w-64 sm:h-64 rounded-[1.85rem] p-[5px] bg-gradient-to-br from-white via-amber-200 to-white shadow-2xl shadow-red-950/60">
            <img
              src="/assets/christmas-gift-splash.jpg"
              alt="Glowing Christmas Gift"
              className="w-full h-full object-cover rounded-[1.55rem] bg-[#7f1d1d]"
            />
            {/* Animated Bouncing Gift Ribbon Badge */}
            <div className="xmas-gift-bounce absolute -bottom-4 -right-3 w-12 h-12 rounded-2xl bg-white border-2 border-amber-400 shadow-xl flex items-center justify-center text-[#b91c1c]">
              <Gift className="w-6 h-6" />
            </div>
          </div>
        </div>

        {/* Bilingual Christmas Wish Typography */}
        <div className="space-y-2.5 pt-2">
          <h1 className="xmas-gold-text font-display text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight drop-shadow-md">
            Merry Christmas!
          </h1>
          <p className="text-base sm:text-lg font-extrabold text-white drop-shadow">
            Heri ya Krismasi na Mwaka Mpya
          </p>
          <p className="text-xs sm:text-sm text-red-50/95 leading-relaxed max-w-md mx-auto">
            Msimu huu ukawe wa furaha, amani, upendo na baraka tele kwako na familia yako.
            Zawadi ya burudani bila kikomo kutoka{' '}
            <span className="font-extrabold text-amber-200">BongoPlayApp</span>!
          </p>
        </div>

        {/* 5-Second Santa Red/White/Gold Loading Progress Bar */}
        <div className="w-full max-w-sm space-y-2.5 pt-2">
          <div className="relative h-3.5 w-full rounded-full bg-red-950/60 border-2 border-white/60 overflow-hidden shadow-inner">
            <div
              className="xmas-progress-shimmer h-full rounded-full transition-[width] duration-75 ease-linear shadow-[0_0_16px_rgba(255,255,255,0.65)]"
              style={{ width: `${progress}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-semibold px-0.5">
            <span className="text-white truncate pr-3 drop-shadow">{FESTIVE_MESSAGES[msgIdx]}</span>
            <span className="text-amber-200 font-extrabold tabular-nums shrink-0 drop-shadow">
              {secondsLeft > 0 ? `${secondsLeft}s` : 'Karibu!'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
