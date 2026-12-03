import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';

const OFFICIAL_LOGO_SRC =
  '/assets/aistudio/file_000000005f648211950f8ba992aaa1ec_0a1a5f1e.png';

type SplashPhase =
  | 'awakening'
  | 'market'
  | 'transform'
  | 'reveal'
  | 'exit'
  | 'done';

interface CandleDatum {
  id: number;
  x: number;
  wickTop: number;
  wickBottom: number;
  bodyTop: number;
  bodyBottom: number;
  bullish: boolean;
  liveShiftY: number;
}

// 12 minimalist Japanese candlesticks in 380x180 SVG space:
// Consolidation/dip -> higher-low accumulation -> ascending breakout
const CANDLES: CandleDatum[] = [
  { id: 0, x: 42, wickTop: 94, wickBottom: 132, bodyTop: 102, bodyBottom: 122, bullish: true, liveShiftY: 0 },
  { id: 1, x: 68, wickTop: 98, wickBottom: 138, bodyTop: 106, bodyBottom: 128, bullish: false, liveShiftY: 0 },
  { id: 2, x: 94, wickTop: 108, wickBottom: 146, bodyTop: 116, bodyBottom: 136, bullish: false, liveShiftY: 0 },
  { id: 3, x: 120, wickTop: 92, wickBottom: 136, bodyTop: 100, bodyBottom: 126, bullish: true, liveShiftY: -1 },
  { id: 4, x: 146, wickTop: 80, wickBottom: 118, bodyTop: 88, bodyBottom: 108, bullish: true, liveShiftY: -2 },
  { id: 5, x: 172, wickTop: 86, wickBottom: 120, bodyTop: 92, bodyBottom: 110, bullish: false, liveShiftY: 1 },
  { id: 6, x: 198, wickTop: 68, wickBottom: 108, bodyTop: 76, bodyBottom: 98, bullish: true, liveShiftY: -3 },
  { id: 7, x: 224, wickTop: 56, wickBottom: 94, bodyTop: 64, bodyBottom: 84, bullish: true, liveShiftY: -4 },
  { id: 8, x: 250, wickTop: 60, wickBottom: 92, bodyTop: 68, bodyBottom: 82, bullish: false, liveShiftY: -2 },
  { id: 9, x: 276, wickTop: 44, wickBottom: 82, bodyTop: 50, bodyBottom: 72, bullish: true, liveShiftY: -5 },
  { id: 10, x: 302, wickTop: 32, wickBottom: 68, bodyTop: 38, bodyBottom: 58, bullish: true, liveShiftY: -6 },
  { id: 11, x: 328, wickTop: 22, wickBottom: 56, bodyTop: 28, bodyBottom: 46, bullish: true, liveShiftY: -8 },
];

const STAGE_CENTER_X = 190;
const STAGE_CENTER_Y = 90;

// Guard so SPA page switches never replay the launch splash
let splashCompletedThisLoad = false;

export const SplashScreen: React.FC = () => {
  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const [phase, setPhase] = useState<SplashPhase>(() => {
    if (splashCompletedThisLoad) return 'done';
    return prefersReducedMotion ? 'reveal' : 'awakening';
  });

  useEffect(() => {
    if (phase === 'done') return;

    if (prefersReducedMotion) {
      const exitTimer = window.setTimeout(() => setPhase('exit'), 650);
      const doneTimer = window.setTimeout(() => {
        splashCompletedThisLoad = true;
        setPhase('done');
      }, 950);
      return () => {
        window.clearTimeout(exitTimer);
        window.clearTimeout(doneTimer);
      };
    }

    const timers = [
      window.setTimeout(() => setPhase('market'), 520),
      window.setTimeout(() => setPhase('transform'), 1750),
      window.setTimeout(() => setPhase('reveal'), 2380),
      window.setTimeout(() => setPhase('exit'), 3350),
      window.setTimeout(() => {
        splashCompletedThisLoad = true;
        setPhase('done');
      }, 3850),
    ];

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [prefersReducedMotion]);

  if (phase === 'done') {
    return null;
  }

  const showMarketStage = phase === 'market' || phase === 'transform';
  const isTransforming = phase === 'transform';
  const isRevealOrExit = phase === 'reveal' || phase === 'exit';
  const isExiting = phase === 'exit';

  return (
    <motion.div
      aria-label="LENS AI — Ouverture"
      role="presentation"
      initial={false}
      animate={{
        opacity: isExiting ? 0 : 1,
        scale: isExiting && !prefersReducedMotion ? 1.015 : 1,
      }}
      transition={{
        duration: prefersReducedMotion ? 0.25 : 0.48,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={`fixed inset-0 z-[100] bg-[#080808] flex items-center justify-center overflow-hidden select-none ${
        isExiting ? 'pointer-events-none' : ''
      }`}
    >
      <div className="relative w-full max-w-[440px] h-[280px] px-6 flex items-center justify-center">
        {/* STEP 1, 2 & 3: Market Awakening -> Live Market -> Center Convergence */}
        {!prefersReducedMotion && (
          <motion.div
            initial={false}
            animate={{
              opacity: isRevealOrExit ? 0 : 1,
            }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
            className="absolute inset-0 flex items-center justify-center px-6"
          >
            <svg
              viewBox="0 0 380 180"
              className="w-full max-w-[380px] h-auto overflow-visible"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="lensGoldFill" x1="0" y1="1" x2="0" y2="0">
                  <stop offset="0%" stopColor="#F5B800" />
                  <stop offset="100%" stopColor="#FFD400" />
                </linearGradient>
              </defs>

              {/* Subtle precision chart grid lines appearing in Step 2 */}
              <motion.g
                initial={{ opacity: 0 }}
                animate={{
                  opacity: isTransforming ? 0 : phase === 'market' ? 0.55 : 0,
                }}
                transition={{ duration: 0.42, ease: 'easeOut' }}
              >
                <line x1="24" y1="45" x2="356" y2="45" stroke="#181818" strokeWidth="1" />
                <line x1="24" y1="135" x2="356" y2="135" stroke="#181818" strokeWidth="1" />
                <line x1="115" y1="22" x2="115" y2="154" stroke="#141414" strokeWidth="1" />
                <line x1="265" y1="22" x2="265" y2="154" stroke="#141414" strokeWidth="1" />
              </motion.g>

              {/* STEP 1: Horizontal yellow line drawing cleanly at screen center */}
              <motion.line
                x1="24"
                y1={STAGE_CENTER_Y}
                x2="356"
                y2={STAGE_CENTER_Y}
                stroke="#FFD400"
                strokeWidth="1.5"
                strokeLinecap="round"
                style={{ transformOrigin: `${STAGE_CENTER_X}px ${STAGE_CENTER_Y}px` }}
                initial={{ scaleX: 0, opacity: 0.95 }}
                animate={{
                  scaleX: isTransforming ? 0.08 : 1,
                  opacity: isTransforming ? 0 : phase === 'market' ? 0.25 : 1,
                }}
                transition={{
                  duration: isTransforming ? 0.42 : 0.52,
                  ease: [0.22, 1, 0.36, 1],
                }}
              />

              {/* STEP 2 & 3: Candlesticks appearing, ticking naturally, then converging */}
              {showMarketStage &&
                CANDLES.map((candle, idx) => {
                  const candleMidY = (candle.bodyTop + candle.bodyBottom) / 2;
                  const bodyHeight = Math.max(4, candle.bodyBottom - candle.bodyTop);
                  const dx = STAGE_CENTER_X - candle.x;
                  const dy = STAGE_CENTER_Y - candleMidY;

                  return (
                    <motion.g
                      key={candle.id}
                      style={{
                        transformOrigin: `${candle.x}px ${candleMidY}px`,
                      }}
                      initial={{
                        opacity: 0,
                        scaleY: 0.15,
                        x: 0,
                        y: 6,
                      }}
                      animate={
                        isTransforming
                          ? {
                              opacity: 0,
                              x: dx,
                              y: dy,
                              scale: 0.22,
                            }
                          : {
                              opacity: 1,
                              scaleY: 1,
                              x: 0,
                              y: [0, candle.liveShiftY],
                            }
                      }
                      transition={
                        isTransforming
                          ? {
                              duration: 0.48,
                              delay: Math.abs(idx - 5.5) * 0.018,
                              ease: [0.65, 0, 0.35, 1],
                            }
                          : {
                              opacity: { duration: 0.22, delay: idx * 0.045 },
                              scaleY: {
                                duration: 0.38,
                                delay: idx * 0.045,
                                ease: [0.16, 1, 0.3, 1],
                              },
                              y: {
                                duration: 0.72,
                                delay: 0.45 + idx * 0.035,
                                ease: [0.22, 1, 0.36, 1],
                              },
                            }
                      }
                    >
                      <line
                        x1={candle.x}
                        y1={candle.wickTop}
                        x2={candle.x}
                        y2={candle.wickBottom}
                        stroke={candle.bullish ? '#FFD400' : '#858585'}
                        strokeWidth="1.4"
                        strokeLinecap="round"
                      />
                      <rect
                        x={candle.x - 5.5}
                        y={candle.bodyTop}
                        width={11}
                        height={bodyHeight}
                        rx={1.5}
                        fill={candle.bullish ? 'url(#lensGoldFill)' : '#080808'}
                        stroke={candle.bullish ? '#FFD400' : '#858585'}
                        strokeWidth={candle.bullish ? 0.5 : 1.3}
                      />
                    </motion.g>
                  );
                })}

              {/* STEP 2 & 3: Ascending yellow trendline sweeping across then converging */}
              {showMarketStage && (
                <motion.path
                  d="M 42 126 C 98 136, 142 104, 198 82 C 254 60, 294 42, 334 24"
                  fill="none"
                  stroke="#FFD400"
                  strokeWidth="2"
                  strokeLinecap="round"
                  style={{
                    transformOrigin: `${STAGE_CENTER_X}px ${STAGE_CENTER_Y}px`,
                  }}
                  initial={{ pathLength: 0, opacity: 0, scale: 1 }}
                  animate={
                    isTransforming
                      ? { pathLength: 1, opacity: 0, scale: 0.2 }
                      : { pathLength: 1, opacity: 0.95, scale: 1 }
                  }
                  transition={
                    isTransforming
                      ? { duration: 0.45, ease: [0.65, 0, 0.35, 1] }
                      : {
                          pathLength: {
                            duration: 0.78,
                            delay: 0.25,
                            ease: [0.22, 1, 0.36, 1],
                          },
                          opacity: { duration: 0.2, delay: 0.25 },
                        }
                  }
                />
              )}
            </svg>
          </motion.div>
        )}

        {/* STEP 3 (end): Official LENS AI Symbol emerges at exact center, glides slightly up for Step 4 */}
        <motion.div
          initial={
            prefersReducedMotion
              ? { opacity: 1, scale: 1, y: -42 }
              : { opacity: 0, scale: 0.72, y: 0 }
          }
          animate={
            prefersReducedMotion
              ? { opacity: 1, scale: 1, y: -42 }
              : isTransforming
                ? { opacity: 1, scale: 0.98, y: 0 }
                : isRevealOrExit
                  ? { opacity: 1, scale: 1, y: -42 }
                  : { opacity: 0, scale: 0.72, y: 0 }
          }
          transition={{
            duration: 0.48,
            delay: isTransforming ? 0.2 : 0,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="flex items-center justify-center pointer-events-none"
        >
          <img
            src={OFFICIAL_LOGO_SRC}
            alt="LENS AI"
            loading="eager"
            className="w-24 h-24 sm:w-28 sm:h-28 object-contain mix-blend-lighten"
          />
        </motion.div>

        {/* STEP 4: Brand Name & Tagline revealed cleanly beneath official symbol */}
        <motion.div
          initial={
            prefersReducedMotion
              ? { opacity: 1, y: 0 }
              : { opacity: 0, y: 12 }
          }
          animate={
            isRevealOrExit || prefersReducedMotion
              ? { opacity: 1, y: 0 }
              : { opacity: 0, y: 12 }
          }
          transition={{
            duration: 0.44,
            delay: prefersReducedMotion ? 0 : 0.08,
            ease: [0.22, 1, 0.36, 1],
          }}
          className="absolute top-[calc(50%+24px)] left-0 right-0 flex flex-col items-center text-center pointer-events-none"
        >
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[0.26em] text-white pl-[0.26em]">
            LENS <span className="text-[#FFD400]">AI</span>
          </h1>

          <motion.div
            initial={prefersReducedMotion ? { scaleX: 1 } : { scaleX: 0 }}
            animate={
              isRevealOrExit || prefersReducedMotion
                ? { scaleX: 1 }
                : { scaleX: 0 }
            }
            transition={{
              duration: 0.4,
              delay: prefersReducedMotion ? 0 : 0.16,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="w-12 h-[1.5px] bg-[#F5B800] my-3.5 origin-center"
          />

          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 1, y: 0 }
                : { opacity: 0, y: 6 }
            }
            animate={
              isRevealOrExit || prefersReducedMotion
                ? { opacity: 1, y: 0 }
                : { opacity: 0, y: 6 }
            }
            transition={{
              duration: 0.4,
              delay: prefersReducedMotion ? 0 : 0.22,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="space-y-1 text-[11px] sm:text-xs font-medium tracking-[0.22em] text-white/80 pl-[0.22em]"
          >
            <p>SEE THE MARKET.</p>
            <p className="text-[#FFD400]">UNDERSTAND THE MOVE.</p>
          </motion.div>
        </motion.div>
      </div>
    </motion.div>
  );
};
