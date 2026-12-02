// Shared pieces for the two ads: a layout that fits 9:16 and 4:5, a soundtrack that takes its timing as data, the
// scene timeline, and designed elements (chat bubble, chips, memory cards, end card).
import React from 'react';
import { AbsoluteFill, Audio, Img, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { BEAT, FPS, color, fonts } from '../brand';
import { useEnter } from '../components';

export const f = (name: string) => `footage/${name}`;

/** Where things sit in the current format. 9:16 is 1920 tall; 4:5 is 1350, so the phone is smaller and bleeds off the bottom. */
export const useLayout = () => {
  const { height } = useVideoConfig();
  const tall = height > 1600;
  return {
    tall,
    height,
    eyebrowTop: tall ? 150 : 70,
    headTop: tall ? 220 : 120,
    headSize: tall ? 92 : 70,
    phoneTop: tall ? 560 : 400,
    phoneWidth: tall ? 540 : 430,
    /** Callouts beside the lower part of the phone. */
    calloutY: (i: number) => (tall ? 1460 + i * 150 : 960 + i * 120),
    centerY: height / 2,
  };
};

export type Scene = { name: string; beats: number; Component: React.FC };

export const timeline = (scenes: Scene[]) => {
  const starts: Record<string, number> = {};
  let at = 0;
  for (const s of scenes) {
    starts[s.name] = at;
    at += s.beats * BEAT;
  }
  return { starts, frames: at };
};

type Line = { scene: string; file: string; seconds: number };
const VOICE_LEAD = 4;
const GAP = 6;
const MUSIC = 0.55;
const UNDER_VOICE = 0.2;
const DUCK_RAMP = 6;

/** Each line starts just after its scene's cut; the music ducks under it. */
export const AdSoundtrack: React.FC<{ music: string; lines: Line[]; starts: Record<string, number> }> = ({ music, lines, starts }) => {
  let free = 0;
  const placed = lines.map((l) => {
    const from = Math.max(starts[l.scene] + VOICE_LEAD, free);
    const frames = Math.ceil(l.seconds * FPS);
    free = from + frames + GAP;
    return { ...l, from, frames };
  });
  const volume = (frame: number) => {
    const under = Math.max(0, ...placed.map((l) => Math.min(
      interpolate(frame, [l.from - DUCK_RAMP, l.from], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
      interpolate(frame, [l.from + l.frames, l.from + l.frames + DUCK_RAMP * 2], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
    )));
    return interpolate(under, [0, 1], [MUSIC, UNDER_VOICE]);
  };
  return (
    <>
      <Audio src={staticFile(music)} volume={volume} />
      {placed.map((l) => (
        <Sequence key={l.file} from={l.from} durationInFrames={l.frames + GAP} layout="none">
          <Audio src={staticFile(l.file)} />
        </Sequence>
      ))}
    </>
  );
};

/** The whole ad: scenes in order, a quick flash-free crossfade on each cut, and the soundtrack. */
export const Ad: React.FC<{ scenes: Scene[]; music: string; lines: Line[] }> = ({ scenes, music, lines }) => {
  const { starts } = timeline(scenes);
  return (
    <AbsoluteFill style={{ background: color.paper }}>
      {scenes.map(({ name, beats, Component }) => (
        <Sequence key={name} from={starts[name]} durationInFrames={beats * BEAT}><Component /></Sequence>
      ))}
      <AdSoundtrack music={music} lines={lines} starts={starts} />
    </AbsoluteFill>
  );
};

/** A chat bubble that types its text out, like a message being written. */
export const TypingBubble: React.FC<{ text: string; delay?: number; cps?: number; top: number; size: number; mine?: boolean }> = ({
  text, delay = 0, cps = 22, top, size, mine = true,
}) => {
  const frame = useCurrentFrame();
  const s = useEnter(delay, 13);
  const shown = Math.max(0, Math.floor(((frame - delay) / FPS) * cps));
  const done = shown >= text.length;
  return (
    <div style={{
      position: 'absolute', top, left: mine ? undefined : 70, right: mine ? 70 : undefined, maxWidth: '82%',
      padding: `${size * 0.6}px ${size * 0.85}px`, borderRadius: size * 1.1, borderBottomRightRadius: mine ? size * 0.25 : size * 1.1,
      background: mine ? color.happyWash : '#fff', color: color.ink, fontFamily: fonts.body, fontWeight: 600, fontSize: size, lineHeight: 1.25,
      boxShadow: '0 30px 60px rgba(40,25,10,0.16)', opacity: s, transform: `translateY(${interpolate(s, [0, 1], [60, 0])}px) scale(${interpolate(s, [0, 1], [0.94, 1])})`,
      transformOrigin: mine ? 'bottom right' : 'bottom left',
    }}>
      {text.slice(0, shown)}
      <span style={{ opacity: done ? (Math.floor(frame / 12) % 2 ? 0 : 1) : 1, color: color.haldi }}>|</span>
    </div>
  );
};

/** A row of pills that pop in one after another. */
export const Chips: React.FC<{ items: Array<{ label: string; bg?: string; ink?: string }>; delay?: number; stagger?: number; top: number; size?: number }> = ({
  items, delay = 0, stagger = BEAT, top, size = 38,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div style={{ position: 'absolute', left: 60, right: 60, top, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: size * 0.45 }}>
      {items.map((it, i) => {
        const s = spring({ frame: frame - delay - i * stagger + 6, fps, config: { damping: 11, mass: 0.6 } });
        return (
          <div key={it.label} style={{
            padding: `${size * 0.5}px ${size * 0.85}px`, borderRadius: 999, background: it.bg ?? '#fff', color: it.ink ?? color.ink,
            fontFamily: fonts.body, fontWeight: 600, fontSize: size, whiteSpace: 'nowrap', boxShadow: '0 20px 44px rgba(30,20,10,0.16)',
            opacity: interpolate(s, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }), transform: `scale(${interpolate(s, [0, 1], [0.4, 1])})`,
          }}>{it.label}</div>
        );
      })}
    </div>
  );
};

/** One remembered fact, as a small card: where it came from, then the fact. */
export const MemoryCard: React.FC<{ source: string; tone: string; text: string; style?: React.CSSProperties; size?: number }> = ({ source, tone, text, style, size = 34 }) => (
  <div style={{
    position: 'absolute', padding: `${size * 0.6}px ${size * 0.8}px`, borderRadius: size * 0.8, background: '#fff', width: size * 15,
    boxShadow: '0 30px 60px rgba(40,25,10,0.16), 0 6px 16px rgba(40,25,10,0.08)', ...style,
  }}>
    <div style={{ fontFamily: fonts.mono, fontWeight: 500, fontSize: size * 0.6, letterSpacing: 4, color: tone }}>{source}</div>
    <div style={{ fontFamily: fonts.body, fontWeight: 600, fontSize: size, color: color.ink, marginTop: size * 0.25, lineHeight: 1.2 }}>{text}</div>
  </div>
);

/** Logo lock-up and the closing lines. */
export const EndCard: React.FC<{ lines: React.ReactNode; tag: string }> = ({ lines, tag }) => {
  const L = useLayout();
  const logo = useEnter(0, 12);
  const cta = useEnter(BEAT * 3, 11);
  const big = L.tall ? 280 : 200;
  return (
    <AbsoluteFill>
      <div style={{
        position: 'absolute', top: L.tall ? 380 : 150, width: '100%', display: 'flex', justifyContent: 'center', gap: 32, alignItems: 'center',
        transform: `scale(${interpolate(logo, [0, 1], [0.6, 1])})`, opacity: logo,
      }}>
        <div style={{ width: big, height: big, borderRadius: big * 0.24, background: '#fff', overflow: 'hidden', boxShadow: '0 30px 70px rgba(40,25,10,0.18)' }}>
          <Img src={staticFile(f('moodfood-logo.png'))} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
        <div style={{ fontFamily: fonts.display, fontWeight: 800, fontSize: big * 0.3, color: '#B9AE9F' }}>+</div>
        <div style={{ width: big * 0.55, height: big * 0.55, borderRadius: big, background: color.chawal, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 20px 50px rgba(30,40,30,0.16)' }}>
          <Img src={staticFile(f('kc-mark.png'))} style={{ width: big * 0.43, height: big * 0.43 }} />
        </div>
      </div>
      {lines}
      <div style={{
        position: 'absolute', top: L.tall ? 1420 : 1110, left: 150, right: 150, padding: '30px 0', borderRadius: 999, background: color.ink, color: '#fff', textAlign: 'center',
        fontFamily: fonts.body, fontWeight: 600, fontSize: L.tall ? 42 : 36, transform: `translateY(${interpolate(cta, [0, 1], [60, 0])}px)`, opacity: cta,
      }}>{tag}</div>
    </AbsoluteFill>
  );
};

/** A real-life clip filling the frame, with a slow push-in and a soft dark fade at the bottom for captions. */
export const FullBleed: React.FC<{ src: string; startAt?: number; rate?: number; focus?: string; zoom?: [number, number]; shade?: number; topShade?: number }> = ({
  src, startAt = 0, rate = 1, focus = 'center', zoom = [1.04, 1.12], shade = 0.55, topShade = 0.25,
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const z = interpolate(frame, [0, durationInFrames], zoom);
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: '#000' }}>
      <OffthreadVideo src={staticFile(src)} muted startFrom={Math.round(startAt * fps)} playbackRate={rate}
        style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: focus, transform: `scale(${z})` }} />
      <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(to bottom, rgba(0,0,0,${topShade}), rgba(0,0,0,0) 45%, rgba(0,0,0,0) 50%, rgba(0,0,0,${shade}))` }} />
    </AbsoluteFill>
  );
};

/** White caption on footage, words rising in. */
export const Caption: React.FC<{ eyebrow?: string; lines: React.ReactNode[]; delay?: number; bottom?: number }> = ({ eyebrow, lines, delay = 0, bottom }) => {
  const L = useLayout();
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div style={{ position: 'absolute', left: 70, right: 70, bottom: bottom ?? (L.tall ? 260 : 110) }}>
      {eyebrow ? <div style={{ fontFamily: fonts.mono, fontWeight: 500, fontSize: L.tall ? 30 : 26, letterSpacing: 6, color: color.haldi, marginBottom: 18,
        opacity: interpolate(frame - delay, [0, 8], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) }}>{eyebrow}</div> : null}
      {lines.map((line, i) => {
        const s = spring({ frame: frame - delay - 4 - i * 8, fps, config: { damping: 14, mass: 0.6 } });
        return (
          <div key={i} style={{
            fontFamily: fonts.display, fontWeight: 800, fontSize: L.tall ? 96 : 76, lineHeight: 1.04, letterSpacing: -3, color: '#fff',
            textShadow: '0 6px 30px rgba(0,0,0,0.35)', opacity: s, transform: `translateY(${interpolate(s, [0, 1], [50, 0])}px)`,
          }}>{line}</div>
        );
      })}
    </div>
  );
};
