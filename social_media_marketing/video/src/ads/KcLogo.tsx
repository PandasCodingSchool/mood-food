// The KitchenCircle mark and lock-up as vectors, animated like the app's own intro
// (apps/mobile/assets/kitchen-circle/intro.gif): the curry-leaf ring draws, the centre lands, five haldi katoris fill
// one after another, the sixth settles into the ring's opening, then the mark slides aside for "kitchencircle" and
// the tagline. No raster, so there is never a box around it.
import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { color, fonts } from '../brand';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const RING_R = 40;
const RING_LEN = 2 * Math.PI * RING_R;
/** The opening sits up and to the right; the sixth katori sits in it. */
const GAP_DEG = -58;
const GAP_FRACTION = 0.15;
const SEATS = [-90, -18, 54, 126, 198];

/** Frames (at speed 1) of each beat of the build. */
const T = { ring: [0, 22], centre: 12, seats: 24, seatStep: 5, sixth: 52, slide: [64, 80], word: [70, 86], tagline: 88 };

const rad = (deg: number) => (deg * Math.PI) / 180;

/** The mark. `t` is frames into the build (Infinity = finished). */
export const KcMark: React.FC<{ size: number; t?: number }> = ({ size, t = Infinity }) => {
  const { fps } = useVideoConfig();
  const pop = (at: number) => (t === Infinity ? 1 : spring({ frame: t - at, fps, config: { damping: 9, mass: 0.5 } }));
  const draw = t === Infinity ? 1 : interpolate(t, T.ring, [0, 1], { ...clamp, easing: (x) => 1 - (1 - x) ** 3 });
  const arc = RING_LEN * (1 - GAP_FRACTION);
  const start = GAP_DEG + (GAP_FRACTION * 360) / 2;  // the ring starts just after the opening and runs clockwise
  const sixth = pop(T.sixth);
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{ overflow: 'visible' }}>
      <circle cx={50} cy={50} r={RING_R} fill="none" stroke={color.curryLeaf} strokeWidth={8} strokeLinecap="round"
        transform={`rotate(${start} 50 50)`} strokeDasharray={`${arc * draw} ${RING_LEN}`} />
      <circle cx={50} cy={50} r={10} fill={color.curryLeaf} transform={`translate(50 50) scale(${pop(T.centre)}) translate(-50 -50)`} />
      {SEATS.map((deg, i) => {
        const s = pop(T.seats + i * T.seatStep);
        const [x, y] = [50 + Math.cos(rad(deg)) * 22, 50 + Math.sin(rad(deg)) * 22];
        return <circle key={deg} cx={x} cy={y} r={6.5 * s} fill={color.haldi} />;
      })}
      <circle fill={color.haldi} r={6 * Math.min(1, sixth * 1.4)}
        cx={50 + Math.cos(rad(GAP_DEG)) * interpolate(sixth, [0, 1], [10, RING_R + 1])} cy={50 + Math.sin(rad(GAP_DEG)) * interpolate(sixth, [0, 1], [10, RING_R + 1])} />
    </svg>
  );
};

let measurer: CanvasRenderingContext2D | null = null;
const textWidth = (text: string, size: number, spacing: number) => {
  measurer ??= document.createElement('canvas').getContext('2d');
  if (!measurer) return text.length * size * 0.5;
  measurer.font = `800 ${size}px ${fonts.display}`;
  return measurer.measureText(text).width + spacing * text.length;
};

/**
 * Mark + "kitchencircle" + tagline, centred on `centerX`/`top`. `from` is the frame the build starts (negative = already
 * built); `speed` > 1 plays it faster.
 */
export const KcLockup: React.FC<{ markSize: number; top: number; from?: number; speed?: number; tagline?: boolean }> = ({
  markSize, top, from = -1000, speed = 1, tagline = true,
}) => {
  const frame = useCurrentFrame();
  const { width } = useVideoConfig();
  const t = (frame - from) * speed;
  const fontSize = markSize * 0.56;
  const spacing = -fontSize * 0.03;
  const gap = markSize * 0.16;
  const wordW = textWidth('kitchencircle', fontSize, spacing);
  const total = markSize + gap + wordW;
  const slide = interpolate(t, T.slide, [0, 1], { ...clamp, easing: (x) => x * x * (3 - 2 * x) });
  // Alone, the mark is centred; locked up, the pair is.
  const markLeft = interpolate(slide, [0, 1], [(width - markSize) / 2, (width - total) / 2]);
  const reveal = interpolate(t, T.word, [0, 1], { ...clamp, easing: (x) => 1 - (1 - x) ** 3 });
  const tag = interpolate(t, [T.tagline, T.tagline + 10], [0, 1], clamp);
  return (
    <div style={{ position: 'absolute', top, left: 0, width: '100%', height: markSize }}>
      <div style={{ position: 'absolute', left: markLeft, top: 0 }}><KcMark size={markSize} t={t < 200 ? t : Infinity} /></div>
      <div style={{ position: 'absolute', left: markLeft + markSize + gap, top: markSize * 0.5 - fontSize * 0.62, width: (wordW + 4) * reveal, overflow: 'hidden' }}>
        <div style={{ fontFamily: fonts.display, fontWeight: 800, fontSize, letterSpacing: spacing, lineHeight: 1, whiteSpace: 'nowrap', color: color.kadhai,
          transform: `translateX(${interpolate(reveal, [0, 1], [-fontSize * 0.4, 0])}px)` }}>
          kitchen<span style={{ color: color.curryLeaf }}>circle</span>
        </div>
        {tagline ? (
          <div style={{ fontFamily: fonts.body, fontWeight: 600, fontSize: fontSize * 0.2, letterSpacing: fontSize * 0.045, color: '#6B7570', marginTop: fontSize * 0.16,
            whiteSpace: 'nowrap', opacity: tag }}>ONE MEAL. EVERYONE IN.</div>
        ) : null}
      </div>
    </div>
  );
};
