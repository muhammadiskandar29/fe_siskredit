'use client';

import React from 'react';
import { Check, X } from 'lucide-react';

export const FACE_ID_TICK_COUNT = 60;

export type FaceIdRingStatus = 'idle' | 'scanning' | 'active' | 'matching' | 'success' | 'error';

interface FaceIdRingProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  /** Boolean array of length 60 indicating which radial ticks are completed (emerald) */
  filledTicks: boolean[];
  /** Optional index (0..59) of the tick currently being swept or targeted */
  activeTick?: number | null;
  /** Optional target sector angle in degrees (0=top, 90=right, 180=bottom, 270=left) to guide user rotation */
  guideAngleDeg?: number | null;
  status: FaceIdRingStatus;
  /** Optional percentage (0..100) shown subtly below or inside ring */
  progressPct?: number;
  /** Enable subtle rotating scanner glow when verifying */
  sweepAnimation?: boolean;
  /** Size in pixels of the outer ring container */
  size?: number;
}

/**
 * Apple Face ID-inspired circular camera frame surrounded by a 60-tick radial ring.
 * Used identically across Face Enrollment (360° head rotation) and Login/Transaction Verification.
 */
export const FaceIdRing: React.FC<FaceIdRingProps> = ({
  videoRef,
  filledTicks,
  activeTick = null,
  guideAngleDeg = null,
  status,
  sweepAnimation = false,
  size = 264,
}) => {
  const cx = 150;
  const cy = 150;
  const innerR = 118;
  const outerRDefault = 132;
  const outerRFilled = 140;

  const isSuccess = status === 'success';
  const isError = status === 'error';
  const isMatching = status === 'matching';

  const getTickStyle = (index: number) => {
    const filled = Boolean(filledTicks[index]);
    const isNearActive =
      activeTick !== null &&
      Math.min(
        Math.abs(index - activeTick),
        FACE_ID_TICK_COUNT - Math.abs(index - activeTick)
      ) <= 3;

    if (isSuccess) {
      return { stroke: '#10b981', strokeWidth: 3.4, outerR: outerRFilled, opacity: 1 };
    }
    if (isError) {
      return { stroke: '#f43f5e', strokeWidth: 3.2, outerR: outerRDefault + 4, opacity: 0.95 };
    }
    if (filled) {
      return { stroke: '#10b981', strokeWidth: 3.3, outerR: outerRFilled, opacity: 1 };
    }
    if (isMatching || isNearActive) {
      return { stroke: '#34d399', strokeWidth: 3.0, outerR: outerRDefault + 5, opacity: 0.9 };
    }
    return { stroke: '#475569', strokeWidth: 2.3, outerR: outerRDefault, opacity: 0.5 };
  };

  return (
    <div
      className={`relative mx-auto flex items-center justify-center select-none ${
        isError ? 'animate-[faceid-shake_0.42s_ease-in-out]' : ''
      }`}
      style={{ width: size, height: size }}
    >
      {/* Keyframes scoped inline so no global CSS edits are required */}
      <style>{`
        @keyframes faceid-shake {
          0%, 100% { transform: translateX(0); }
          20% { transform: translateX(-8px); }
          40% { transform: translateX(8px); }
          60% { transform: translateX(-5px); }
          80% { transform: translateX(5px); }
        }
        @keyframes faceid-spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes faceid-pop {
          0% { transform: scale(0.65); opacity: 0; }
          70% { transform: scale(1.08); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
      `}</style>

      {/* Outer Ambient Glow */}
      <div
        className={`pointer-events-none absolute inset-4 rounded-full blur-2xl transition-colors duration-500 ${
          isSuccess
            ? 'bg-emerald-500/35'
            : isError
            ? 'bg-rose-500/30'
            : isMatching
            ? 'bg-cyan-500/25'
            : 'bg-emerald-500/15'
        }`}
      />

      {/* Circular Live Camera Viewport */}
      <div
        className={`relative rounded-full overflow-hidden bg-slate-950 shadow-2xl border-2 transition-colors duration-300 ${
          isSuccess
            ? 'border-emerald-400'
            : isError
            ? 'border-rose-500'
            : isMatching
            ? 'border-cyan-400/80'
            : 'border-slate-700/80'
        }`}
        style={{ width: size * 0.74, height: size * 0.74 }}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="w-full h-full object-cover scale-x-[-1]"
        />

        {/* Subtle Inner Face Vignette */}
        <div
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            boxShadow: 'inset 0 0 24px rgba(2, 6, 23, 0.55)',
          }}
        />

        {/* Rotating Radar Sweep Overlay while Scanning / Matching */}
        {(sweepAnimation || isMatching) && !isSuccess && !isError && (
          <div
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{
              background:
                'conic-gradient(from 0deg, transparent 0deg, transparent 275deg, rgba(16,185,129,0.28) 345deg, rgba(52,211,153,0.55) 360deg)',
              animation: `faceid-spin ${isMatching ? '1.2s' : '2.6s'} linear infinite`,
            }}
          />
        )}

        {/* Apple-style Success Checkmark Burst */}
        {isSuccess && (
          <div className="absolute inset-0 bg-emerald-950/65 backdrop-blur-[2px] flex items-center justify-center">
            <div
              className="w-16 h-16 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-[0_0_32px_rgba(16,185,129,0.8)]"
              style={{ animation: 'faceid-pop 0.38s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
            >
              <Check className="w-9 h-9 stroke-[3]" />
            </div>
          </div>
        )}

        {/* Apple-style Error Cross Overlay */}
        {isError && (
          <div className="absolute inset-0 bg-rose-950/55 backdrop-blur-[1px] flex items-center justify-center">
            <div
              className="w-14 h-14 rounded-full bg-rose-500 text-white flex items-center justify-center shadow-[0_0_24px_rgba(244,63,94,0.75)]"
              style={{ animation: 'faceid-pop 0.3s ease-out forwards' }}
            >
              <X className="w-8 h-8 stroke-[3]" />
            </div>
          </div>
        )}
      </div>

      {/* 60-Tick Radial SVG Ring (Apple Face ID Signature) */}
      <svg
        viewBox="0 0 300 300"
        className="pointer-events-none absolute inset-0 w-full h-full"
        aria-hidden="true"
      >
        {Array.from({ length: FACE_ID_TICK_COUNT }).map((_, i) => {
          const deg = (i * 360) / FACE_ID_TICK_COUNT - 90; // 0 index starts at 12 o'clock
          const rad = (deg * Math.PI) / 180;
          const style = getTickStyle(i);
          const x1 = cx + innerR * Math.cos(rad);
          const y1 = cy + innerR * Math.sin(rad);
          const x2 = cx + style.outerR * Math.cos(rad);
          const y2 = cy + style.outerR * Math.sin(rad);

          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={style.stroke}
              strokeWidth={style.strokeWidth}
              strokeLinecap="round"
              opacity={style.opacity}
              style={{ transition: 'all 180ms ease-out' }}
            />
          );
        })}

        {/* Optional Target Direction Dot on Ring to guide head rotation */}
        {guideAngleDeg !== null && !isSuccess && !isError && (
          (() => {
            const rad = ((guideAngleDeg - 90) * Math.PI) / 180;
            const gx = cx + 144 * Math.cos(rad);
            const gy = cy + 144 * Math.sin(rad);
            return (
              <g>
                <circle cx={gx} cy={gy} r="6.5" fill="#fbbf24" opacity="0.35" />
                <circle cx={gx} cy={gy} r="3.8" fill="#fef08a" />
              </g>
            );
          })()
        )}
      </svg>
    </div>
  );
};
