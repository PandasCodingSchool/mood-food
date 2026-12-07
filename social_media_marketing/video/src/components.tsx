import React from 'react';
import { AbsoluteFill, Img, OffthreadVideo, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { color, fonts } from './brand';

const SCREEN_RATIO = 2622 / 1206; // iPhone 17 Pro screenshots
/** Entrances start this many frames before their scene, so a cut never lands on an empty frame. */
const LEAD = 6;

/** Soft glass ground like the app: two drifting colour blobs on a paper base. */
export const Ground: React.FC<{ base: string; a: string; b: string }> = ({ base, a, b }) => {
  const frame = useCurrentFrame();
  const drift = Math.sin(frame / 40) * 60;
  return (
    <AbsoluteFill style={{ background: base, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', width: 1300, height: 1300, borderRadius: '50%', left: -380 + drift, top: -520, background: a, filter: 'blur(160px)', opacity: 0.85 }} />
      <div style={{ position: 'absolute', width: 1100, height: 1100, borderRadius: '50%', right: -420 - drift, bottom: -380, background: b, filter: 'blur(170px)', opacity: 0.7 }} />
    </AbsoluteFill>
  );
};

/** Entrance spring that starts `delay` frames into the scene. */
export const useEnter = (delay = 0, damping = 14) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay + LEAD, fps, config: { damping, mass: 0.7 } });
};

/** iPhone frame around a real app screen (image or video), springing in and floating gently. */
export const Phone: React.FC<{
  src: string; video?: boolean; width?: number; delay?: number; top?: number; playbackRate?: number; tilt?: number;
  /** Later screens that cross-fade in over the first, at frame `at`. */
  next?: Array<{ src: string; at: number }>;
  /** Fades out the bottom part of the screen (fraction of its height), e.g. to keep personal data off camera. */
  fadeBottom?: number;
  /** For a video: where in the clip to start, in seconds. */
  startAt?: number;
  /** Horizontal nudge from centre, in px. */
  shift?: number;
  /** Drawn over the screen, e.g. a blur over a line that would be personal. */
  overlay?: React.ReactNode;
}> = ({ src, video, width = 600, delay = 0, top = 560, playbackRate = 1, tilt = -3, next = [], fadeBottom = 0, startAt = 0, shift = 0, overlay }) => {
  const frame = useCurrentFrame();
  const { width: frameWidth, fps } = useVideoConfig();
  const enter = useEnter(delay, 15);
  const height = width * SCREEN_RATIO;
  const bezel = width * 0.035;
  const float = Math.sin((frame - delay) / 22) * 8;
  return (
    <div style={{
      position: 'absolute', left: (frameWidth - width - bezel * 2) / 2 + shift, top,
      transform: `translateY(${interpolate(enter, [0, 1], [260, 0]) + float}px) rotate(${interpolate(enter, [0, 1], [tilt * 2, tilt * 0.35])}deg) scale(${interpolate(enter, [0, 1], [0.92, 1])})`,
      opacity: interpolate(enter, [0, 0.4], [0, 1], { extrapolateRight: 'clamp' }),
      padding: bezel, borderRadius: width * 0.17, background: '#0E0E10',
      boxShadow: '0 60px 120px rgba(40,25,10,0.28), 0 18px 40px rgba(40,25,10,0.18), inset 0 0 0 3px #2A2A2E',
    }}>
      <div style={{ width, height, borderRadius: width * 0.14, overflow: 'hidden', background: '#000', position: 'relative' }}>
        {video
          ? <OffthreadVideo src={staticFile(src)} muted playbackRate={playbackRate} startFrom={Math.round(startAt * fps)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          : <Img src={staticFile(src)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
        {next.map((n) => (
          <Img key={n.src} src={staticFile(n.src)} style={{
            position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover',
            opacity: interpolate(frame, [n.at, n.at + 8], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
            transform: `scale(${interpolate(frame, [n.at, n.at + 10], [1.04, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })})`,
          }} />
        ))}
        {overlay}
        {fadeBottom > 0 ? <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${fadeBottom * 100}%`, background: `linear-gradient(to bottom, rgba(244,240,234,0), ${color.paper} 45%)` }} /> : null}
      </div>
    </div>
  );
};

type Part = string | { hi: string; color: string; ink?: string };

/** Big kinetic headline: words rise in one after another; highlighted words sit on a colour pill. */
export const Headline: React.FC<{ parts: Part[]; delay?: number; size?: number; top?: number; ink?: string; stagger?: number; center?: boolean }> = ({
  parts, delay = 0, size = 92, top = 210, ink = color.ink, stagger = 3, center = false,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  let i = 0;
  const words: Array<{ w: string; hi?: Exclude<Part, string> }> = parts.flatMap((p) => (typeof p === 'string' ? p.split(' ').filter(Boolean).map((w) => ({ w })) : [{ w: p.hi, hi: p }]));
  return (
    <div style={{ position: 'absolute', left: 70, right: 70, top, display: 'flex', flexWrap: 'wrap', gap: `${size * 0.12}px ${size * 0.24}px`, alignItems: 'center', justifyContent: center ? 'center' : 'flex-start' }}>
      {words.map(({ w, hi }) => {
        const s = spring({ frame: frame - delay + LEAD - i++ * stagger, fps, config: { damping: 13, mass: 0.6 } });
        return (
          <span key={`${w}-${i}`} style={{
            fontFamily: fonts.display, fontWeight: 800, fontSize: size, lineHeight: 1.02, letterSpacing: -size * 0.035, color: hi ? hi.ink ?? '#fff' : ink,
            display: 'inline-block', transform: `translateY(${interpolate(s, [0, 1], [size * 0.7, 0])}px) scale(${interpolate(s, [0, 1], [0.9, 1])})`,
            opacity: interpolate(s, [0, 0.5], [0, 1], { extrapolateRight: 'clamp' }),
            ...(hi ? { background: hi.color, padding: `0 ${size * 0.2}px`, borderRadius: size * 0.5 } : {}),
          }}>{w}</span>
        );
      })}
    </div>
  );
};

/** Small mono label above a headline, like the app's "MOOD-FIRST" eyebrows. */
export const Eyebrow: React.FC<{ text: string; tone: string; delay?: number; top?: number }> = ({ text, tone, delay = 0, top = 140 }) => {
  const s = useEnter(delay);
  return (
    <div style={{
      position: 'absolute', left: 74, top, fontFamily: fonts.mono, fontWeight: 500, fontSize: 30, letterSpacing: 6, color: tone,
      opacity: s, transform: `translateX(${interpolate(s, [0, 1], [-30, 0])}px)`,
    }}>{text}</div>
  );
};

/** Floating callout pill that pops in beside the phone. */
export const Callout: React.FC<{
  children: React.ReactNode; delay: number; x: number; y: number; bg?: string; ink?: string; size?: number; font?: string; rotate?: number;
}> = ({ children, delay, x, y, bg = '#fff', ink = color.ink, size = 34, font = fonts.body, rotate = 0 }) => {
  const frame = useCurrentFrame();
  const s = useEnter(delay, 11);
  return (
    <div style={{
      position: 'absolute', left: x, top: y + Math.sin((frame - delay) / 18) * 5, padding: `${size * 0.55}px ${size * 0.8}px`, borderRadius: 999,
      background: bg, color: ink, fontFamily: font, fontWeight: 600, fontSize: size, whiteSpace: 'nowrap',
      boxShadow: '0 24px 50px rgba(30,20,10,0.20), 0 4px 12px rgba(30,20,10,0.10)',
      transform: `scale(${interpolate(s, [0, 1], [0.4, 1])}) rotate(${rotate}deg)`, opacity: interpolate(s, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
      transformOrigin: 'center',
    }}>{children}</div>
  );
};
