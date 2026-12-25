import React, { useState } from 'react';
import { Gift, Sparkles, X } from 'lucide-react';

export function FloatingSantaWidget({
  liftForAudio = false,
  onReplaySplash,
}: {
  liftForAudio?: boolean;
  onReplaySplash?: () => void;
}) {
  const [showWish, setShowWish] = useState(false);

  return (
    <div
      className={`fixed right-3 sm:right-5 z-30 flex flex-col items-end gap-2 pointer-events-none transition-[bottom] duration-300 ${
        liftForAudio ? 'bottom-32' : 'bottom-20'
      }`}
    >
      {/* Compact Holiday Greeting Popover */}
      {showWish && (
        <div className="pointer-events-auto w-60 rounded-2xl bg-gradient-to-br from-[#8f1616] via-[#b91c1c] to-[#6e0e0e] border border-white/40 p-3.5 shadow-2xl shadow-red-950/60 text-white space-y-2">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-extrabold inline-flex items-center gap-1.5 text-amber-200">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Heri ya Krismasi!</span>
            </p>
            <button
              type="button"
              onClick={() => setShowWish(false)}
              aria-label="Funga salamu"
              className="p-0.5 rounded-full hover:bg-white/20 text-white/80"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-red-50">
            Tunakutakia furaha, amani na baraka tele msimu huu wa sikukuu!
          </p>
          {onReplaySplash && (
            <button
              type="button"
              onClick={() => {
                setShowWish(false);
                onReplaySplash();
              }}
              className="w-full py-1.5 rounded-xl bg-white text-[#991b1b] text-[11px] font-bold hover:bg-amber-100 transition-colors"
            >
              Fungua Zawadi Tena
            </button>
          )}
        </div>
      )}

      {/* Small Floating Santa + Mini Animated Gifts */}
      <div className="pointer-events-auto relative group">
        {/* Tiny Floating Gift 1 (Left) */}
        <span
          aria-hidden="true"
          className="xmas-gift-mini absolute -left-3 bottom-1 z-10 w-5 h-5 rounded-md bg-gradient-to-br from-rose-600 to-red-800 border border-amber-200/80 shadow-md flex items-center justify-center text-amber-200"
          style={{ animationDelay: '0.2s' }}
        >
          <Gift className="w-3 h-3" />
        </span>

        {/* Tiny Floating Gift 2 (Top Left) */}
        <span
          aria-hidden="true"
          className="xmas-gift-mini absolute -left-1.5 -top-2 z-10 w-4 h-4 rounded-md bg-white border border-amber-300 shadow-md flex items-center justify-center text-[#b91c1c]"
          style={{ animationDelay: '1.1s' }}
        >
          <Gift className="w-2.5 h-2.5" />
        </span>

        {/* Compact Floating Santa Button */}
        <button
          type="button"
          onClick={() => setShowWish((v) => !v)}
          aria-label="Salamu za Krismasi kutoka kwa Santa"
          title="Heri ya Krismasi!"
          className="xmas-santa-drift relative w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-b from-[#dc2626] to-[#7f1d1d] border-2 border-white shadow-xl shadow-red-950/50 flex items-center justify-center overflow-visible hover:scale-105 active:scale-95 transition-transform"
        >
          {/* Custom Crisp Mini Santa Illustration */}
          <svg viewBox="0 0 64 64" className="w-10 h-10 sm:w-11 sm:h-11" aria-hidden="true">
            {/* Santa Hat */}
            <path d="M14 27C16 11 33 7 47 16L49 27H14Z" fill="#dc2626" />
            <path d="M47 16C52 19 54 24 53 29L46 27Z" fill="#b91c1c" />
            {/* Pom-pom */}
            <circle cx="53" cy="29" r="4.5" fill="#ffffff" />
            {/* White Hat Trim */}
            <rect x="12" y="24" width="38" height="7" rx="3.5" fill="#ffffff" />
            {/* Face */}
            <circle cx="31" cy="36" r="11" fill="#fde0c8" />
            {/* Rosy Cheeks */}
            <circle cx="24.5" cy="38.5" r="2.2" fill="#f87171" opacity="0.7" />
            <circle cx="37.5" cy="38.5" r="2.2" fill="#f87171" opacity="0.7" />
            {/* Eyes */}
            <circle cx="27" cy="34.5" r="1.8" fill="#1e293b" />
            <circle cx="35" cy="34.5" r="1.8" fill="#1e293b" />
            {/* Nose */}
            <circle cx="31" cy="37.5" r="2" fill="#ef4444" />
            {/* Fluffy White Beard */}
            <path
              d="M17 39C17 50 23 57 31 57C39 57 45 50 45 39C42 42 38 43 31 43C24 43 20 42 17 39Z"
              fill="#ffffff"
            />
            {/* Mustache */}
            <path
              d="M23 41C25 39 29 40 31 41.5C33 40 37 39 39 41C37 44 33 43.5 31 42.5C29 43.5 25 44 23 41Z"
              fill="#f1f5f9"
            />
            {/* Belt Gold Sparkle */}
            <circle cx="16" cy="14" r="2" fill="#fde68a" />
          </svg>
        </button>
      </div>
    </div>
  );
}
