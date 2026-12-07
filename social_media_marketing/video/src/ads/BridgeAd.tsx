// Ad 1, "The Bridge": home cooking, mood and ordering live apart, so every meal is decided from scratch; MoodFood
// bridges them into one food agent. Storyboard in ADS.md.
import React from 'react';
import { AbsoluteFill, Img, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { BEAT, color, fonts } from '../brand';
import { Callout, Eyebrow, Ground, Headline, Phone, useEnter } from '../components';
import { Ad, EndCard, MemoryCard, f, useLayout, type Scene } from './kit';
import plan from './plan.json';
import voice from './bridge.timing.json';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

// ── The question ─────────────────────────────────────────────────────────────

const ECHOES = [0, 22, 38, 50, 59, 66, 72, 77, 81, 85];

const Hook: React.FC = () => {
  const frame = useCurrentFrame();
  const L = useLayout();
  const final = useEnter(BEAT * 6, 12);
  return (
    <AbsoluteFill>
      <Ground base={color.paper} a={color.happyWash} b={color.hungryWash} />
      <Eyebrow text="EVERY. SINGLE. DAY." tone="#8A6A1E" top={L.tall ? 300 : 110} />
      {/* The question echoes, faster and faster, until it fills the screen. */}
      {ECHOES.map((at, i) => {
        const s = spring({ frame: frame - at, fps: 30, config: { damping: 14, mass: 0.6 } });
        const y = (L.tall ? 420 : 200) + ((i * 263) % (L.tall ? 1250 : 900));
        const x = 70 + ((i * 157) % 260);
        const fade = interpolate(frame, [BEAT * 6 - 6, BEAT * 6 + 4], [1, 0.12], clamp);
        return (
          <div key={at} style={{
            position: 'absolute', left: x, top: y, fontFamily: fonts.display, fontWeight: 800, fontSize: (L.tall ? 84 : 66) * (1 - i * 0.04),
            letterSpacing: -2, color: i % 3 === 2 ? color.hungry : color.ink, opacity: s * (1 - i * 0.05) * fade, whiteSpace: 'nowrap',
            transform: `translateY(${interpolate(s, [0, 1], [50, 0])}px) rotate(${(i % 2 ? 1 : -1) * (i * 0.6)}deg)`,
          }}>What do we eat?</div>
        );
      })}
      <div style={{
        position: 'absolute', top: L.centerY - (L.tall ? 120 : 90), width: '100%', textAlign: 'center', fontFamily: fonts.display, fontWeight: 800,
        fontSize: L.tall ? 150 : 120, lineHeight: 1, letterSpacing: -5, color: color.ink, opacity: final, transform: `scale(${interpolate(final, [0, 1], [1.4, 1])})`,
      }}>What do<br /><span style={{ background: color.hungry, color: '#fff', padding: '0 28px', borderRadius: 90 }}>we eat?</span></div>
    </AbsoluteFill>
  );
};

// ── Three islands, a gap, a bridge ───────────────────────────────────────────

const ISLANDS = [
  { label: 'Your kitchen', note: 'what you cook', icon: '🍳', fill: color.leafTint, ink: color.curryLeafDeep },
  { label: 'Your mood', note: 'how you feel', icon: '🙂', fill: color.happyWash, ink: '#8A6A1E' },
  { label: 'Your orders', note: 'what you order', icon: '🛵', fill: color.hungryWash, ink: '#B4502C' },
];

const useIslandSpots = () => {
  const L = useLayout();
  return L.tall
    ? { size: 370, spots: [[260, 780], [820, 1090], [300, 1440]] as const }
    : { size: 220, spots: [[210, 470], [870, 640], [300, 880]] as const };
};

/** The three islands. `appear` is when each lands (frames into the scene; negative means already there). */
const Islands: React.FC<{ appear: number[]; spread?: number; dim?: number; wobble?: boolean }> = ({ appear, spread = 1, dim = 0, wobble = true }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { size, spots } = useIslandSpots();
  return (
    <>
      {ISLANDS.map((isl, i) => {
        const s = spring({ frame: frame - appear[i], fps, config: { damping: 12, mass: 0.7 } });
        const [cx, cy] = spots[i];
        const away = (cx < 540 ? -1 : 1) * 40 * (spread - 1);
        const bob = wobble ? Math.sin((frame + i * 20) / 20) * 10 : 0;
        return (
          <div key={isl.label} style={{
            position: 'absolute', left: cx - size / 2 + away, top: cy - size / 2 + bob, width: size, height: size, borderRadius: '50%',
            background: isl.fill, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 40px 80px rgba(40,25,10,0.16), inset 0 -16px 0 rgba(0,0,0,0.04)', filter: `saturate(${1 - dim * 0.7})`,
            opacity: interpolate(s, [0, 0.4], [0, 1], clamp) * (1 - dim * 0.45), transform: `scale(${interpolate(s, [0, 1], [0.3, 1])})`,
          }}>
            <div style={{ fontSize: size * 0.3 }}>{isl.icon}</div>
            <div style={{ fontFamily: fonts.display, fontWeight: 800, fontSize: size * 0.13, color: isl.ink, letterSpacing: -1 }}>{isl.label}</div>
            <div style={{ fontFamily: fonts.mono, fontWeight: 500, fontSize: size * 0.065, color: isl.ink, letterSpacing: 2, opacity: 0.8 }}>{isl.note.toUpperCase()}</div>
          </div>
        );
      })}
    </>
  );
};

const IslandsScene: React.FC = () => {
  const frame = useCurrentFrame();
  const L = useLayout();
  return (
    <AbsoluteFill>
      <Ground base={color.paper} a="#EFE6D8" b={color.leafTint} />
      <Eyebrow text="TODAY'S FOOD LANDSCAPE" tone="#8A6A1E" top={L.eyebrowTop} />
      <Headline parts={['Three places.', { hi: 'No bridge.', color: color.ink }]} size={L.headSize} top={L.headTop} delay={BEAT * 9} />
      {/* One island per phrase of the voice-over (phrase starts measured in bridge-01.mp3), then they drift apart. */}
      <Islands appear={[4, 4 + 48, 4 + 87]} spread={interpolate(frame, [BEAT * 9, BEAT * 13], [1, 1.6], clamp)} />
    </AbsoluteFill>
  );
};

const Gap: React.FC<{ from: readonly number[]; to: readonly number[]; at: number }> = ({ from, to, at }) => {
  const frame = useCurrentFrame();
  const s = useEnter(at, 12);
  const pulse = 0.6 + 0.4 * Math.sin(frame / 5);
  const [x, y] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  return (
    <div style={{
      position: 'absolute', left: x - 210, top: y - 45, width: 420, textAlign: 'center', fontFamily: fonts.mono, fontWeight: 500, fontSize: 40, letterSpacing: 3,
      color: '#C0392B', opacity: s * pulse, textShadow: '0 0 30px rgba(255,80,60,0.5)', transform: `scale(${interpolate(s, [0, 1], [0.6, 1])})`,
    }}>DECISION<br />FATIGUE</div>
  );
};

const Fatigue: React.FC = () => {
  const L = useLayout();
  const { spots } = useIslandSpots();
  return (
    <AbsoluteFill>
      <Ground base="#F1ECE4" a="#E7DED0" b="#F3D9CF" />
      <Islands appear={[-60, -60, -60]} spread={1.6} dim={0.6} />
      <Gap from={spots[0]} to={spots[1]} at={BEAT} />
      <Gap from={spots[1]} to={spots[2]} at={BEAT * 2} />
      <Headline parts={['Start from scratch.']} size={L.headSize} top={L.headTop} />
      <Headline parts={[{ hi: 'Every. Single. Time.', color: '#C0392B' }]} size={L.headSize * 0.8} top={L.headTop + L.headSize * 1.25} delay={BEAT * 4} />
    </AbsoluteFill>
  );
};

const BridgeScene: React.FC = () => {
  const frame = useCurrentFrame();
  const L = useLayout();
  const { spots, size } = useIslandSpots();
  const draw = interpolate(frame, [0, BEAT * 2], [0, 1], { ...clamp, easing: (t) => 1 - (1 - t) ** 3 });
  const logo = useEnter(BEAT * 2, 10);
  const [a, b, c] = spots;
  const path = `M ${a[0]} ${a[1]} Q ${(a[0] + b[0]) / 2} ${a[1] - 140} ${b[0]} ${b[1]} Q ${(b[0] + c[0]) / 2 + 120} ${c[1] + 40} ${c[0]} ${c[1]}`;
  const mid = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
  const { width, height } = useVideoConfig();
  return (
    <AbsoluteFill>
      <Ground base={color.paper} a={color.happyWash} b={color.leafTint} />
      <svg width={width} height={height} style={{ position: 'absolute', inset: 0 }}>
        <path d={path} fill="none" stroke={color.haldi} strokeWidth={size * 0.09} strokeLinecap="round" pathLength={1}
          strokeDasharray={1} strokeDashoffset={1 - draw} style={{ filter: 'drop-shadow(0 16px 24px rgba(232,163,23,0.45))' }} />
      </svg>
      <Islands appear={[-60, -60, -60]} spread={interpolate(frame, [0, BEAT * 2], [1.6, 1], clamp)} />
      <div style={{
        position: 'absolute', left: mid[0] - size * 0.42, top: mid[1] - size * 0.42, width: size * 0.84, height: size * 0.84, borderRadius: size * 0.2,
        background: '#fff', overflow: 'hidden', boxShadow: '0 30px 70px rgba(40,25,10,0.25)', opacity: logo,
        transform: `scale(${interpolate(logo, [0, 1], [0.2, 1])}) rotate(${interpolate(logo, [0, 1], [-20, 0])}deg)`,
      }}>
        <Img src={staticFile(f('moodfood-logo.png'))} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </div>
      <Headline parts={['MoodFood', { hi: 'builds the bridge.', color: color.haldi, ink: color.kadhai }]} size={L.headSize} top={L.headTop} />
    </AbsoluteFill>
  );
};

// ── Across the bridge: home, mood, orders (real app) ─────────────────────────

const Home: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      <Ground base={color.chawal} a={color.leafTint} b="#FBEBC7" />
      <Eyebrow text="HOME · KITCHENCIRCLE" tone={color.curryLeaf} top={L.eyebrowTop} />
      <Headline parts={['Home,', { hi: 'planned.', color: color.curryLeaf }]} size={L.headSize} top={L.headTop} />
      <Phone src={f('autofill.mp4')} video playbackRate={1.4} width={L.phoneWidth} top={L.phoneTop} />
      <Callout delay={BEAT * 3} x={50} y={L.calloutY(0)} rotate={-2}>The whole family's week</Callout>
      <Callout delay={BEAT * 4 + 8} x={L.tall ? 560 : 600} y={L.calloutY(1)} bg={color.curryLeaf} ink="#fff" rotate={2}>Every diet ✓</Callout>
    </AbsoluteFill>
  );
};

const Mood: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      <Ground base={color.paper} a={color.happyWash} b={color.hungryWash} />
      <Eyebrow text="MOOD · TODAY" tone="#B4502C" top={L.eyebrowTop} />
      <Headline parts={['How you', { hi: 'feel today.', color: color.hungry }]} size={L.headSize} top={L.headTop} />
      <Phone src={f('mood-retheme.mp4')} video playbackRate={1.5} width={L.phoneWidth} top={L.phoneTop} tilt={3} />
      <Callout delay={BEAT * 3} x={L.tall ? 600 : 640} y={L.calloutY(0)} bg={color.ink} ink="#fff" rotate={2}>The app re-themes</Callout>
    </AbsoluteFill>
  );
};

const Orders: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      <Ground base={color.paper} a={color.hungryWash} b={color.happyWash} />
      <Eyebrow text="ORDERS · LIVE FROM SWIGGY" tone="#B4502C" top={L.eyebrowTop} />
      <Headline parts={['What you', { hi: 'order.', color: color.hungry }]} size={L.headSize} top={L.headTop} />
      {/* Haldi's pick, then where to order it, then the restaurant with the dish in the cart. */}
      <Sequence durationInFrames={BEAT * 3} layout="none">
        <Phone src={f('haldi-search.mp4')} video startAt={4.6} playbackRate={1.2} width={L.phoneWidth} top={L.phoneTop} />
      </Sequence>
      <Sequence from={BEAT * 3} layout="none">
        <Phone src={f('order-loop.mp4')} video startAt={1.5} playbackRate={1.6} width={L.phoneWidth} top={L.phoneTop} delay={-40} />
      </Sequence>
      <Callout delay={BEAT * 3} x={50} y={L.calloutY(0)} rotate={-2}>Restaurants near you</Callout>
      <Callout delay={BEAT * 7 + 6} x={L.tall ? 560 : 600} y={L.calloutY(1)} bg={color.hungry} ink="#fff" rotate={2}>In your cart ✓</Callout>
    </AbsoluteFill>
  );
};

// ── One memory ───────────────────────────────────────────────────────────────

const FACTS = [
  { source: 'HOME', tone: color.curryLeaf, text: 'Dal tadka every Wednesday', from: -1 },
  { source: 'ORDERS', tone: '#B4502C', text: 'A Friday biryani, always', from: 1 },
  { source: 'MOOD', tone: '#8A6A1E', text: 'Stressed? Something light', from: -1 },
  { source: 'HOME', tone: color.curryLeaf, text: 'Peanut-free kitchen', from: 1 },
  { source: 'ORDERS', tone: '#B4502C', text: 'Spice: medium-hot', from: -1 },
];

const Memory: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const L = useLayout();
  const size = L.tall ? 36 : 30;
  const stackTop = L.tall ? 640 : 400;
  const gather = interpolate(frame, [BEAT * 7, BEAT * 8], [0, 1], { ...clamp, easing: (t) => t * t * (3 - 2 * t) });
  const agent = useEnter(BEAT * 8, 11);
  return (
    <AbsoluteFill>
      <Ground base={color.paper} a={color.happyWash} b={color.leafTint} />
      <Eyebrow text="ONE MEMORY · HOME + ORDERS" tone="#8A6A1E" top={L.eyebrowTop} />
      <Headline parts={['Your agent', { hi: 'truly knows you.', color: color.haldi, ink: color.kadhai }]} size={L.headSize} top={L.headTop} delay={BEAT * 7} />
      {FACTS.map((fact, i) => {
        const s = spring({ frame: frame - i * BEAT - 4, fps, config: { damping: 15, mass: 0.8 } });
        const rowY = stackTop + i * size * 3.4;
        const pileY = stackTop + size * 3 + i * 12;
        const x = 540 - size * 7.5 + (i % 2 ? 50 : -50) * (1 - gather);
        return (
          <MemoryCard key={fact.text} size={size} {...fact} style={{
            left: x + interpolate(s, [0, 1], [fact.from * 900, 0]), top: interpolate(gather, [0, 1], [rowY, pileY]),
            transform: `rotate(${interpolate(gather, [0, 1], [fact.from * 2, (i - 2) * 2.5])}deg)`, zIndex: i,
          }} />
        );
      })}
      <div style={{
        position: 'absolute', top: stackTop + size * 9.4, width: '100%', display: 'flex', justifyContent: 'center', opacity: agent,
        transform: `translateY(${interpolate(agent, [0, 1], [40, 0])}px)`,
      }}>
        <div style={{ padding: `${size * 0.5}px ${size}px`, borderRadius: 999, background: color.haldi, color: color.kadhai, fontFamily: fonts.display, fontWeight: 800, fontSize: size * 1.3 }}>
          Haldi, your food agent
        </div>
      </div>
    </AbsoluteFill>
  );
};

const End: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      <Ground base={color.paper} a={color.happyWash} b={color.leafTint} />
      <EndCard tag="100 founding spots · Link in bio" lines={<>
        <Headline parts={['One food agent.']} size={L.tall ? 96 : 76} top={L.tall ? 800 : 480} center delay={BEAT} />
        <Headline parts={['At home', { hi: 'and out.', color: color.hungry }]} size={L.tall ? 96 : 76} top={L.tall ? 1010 : 650} center delay={BEAT * 2} />
      </>} />
    </AbsoluteFill>
  );
};

const COMPONENTS: Record<string, React.FC> = {
  Hook, Islands: IslandsScene, Fatigue, Bridge: BridgeScene, Home, Mood, Orders, Memory, End,
};

export const BRIDGE_SCENES: Scene[] = (plan.bridge as Array<[string, number]>).map(([name, beats]) => ({ name, beats, Component: COMPONENTS[name] }));
export const BRIDGE_FRAMES = BRIDGE_SCENES.reduce((n, s) => n + s.beats * BEAT, 0);

export const BridgeAd: React.FC = () => <Ad scenes={BRIDGE_SCENES} music="audio/bridge-music.wav" lines={voice} />;
