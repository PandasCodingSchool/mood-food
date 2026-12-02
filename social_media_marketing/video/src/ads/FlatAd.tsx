// Ad 3, "The Flat": flatmates with an in-house cook plan the week in KitchenCircle. Real-life scenes are Pexels stock
// (story only: no names or quotes on the people, no app on their phones); the app is real footage. Storyboard in ADS.md.
import React from 'react';
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { BEAT, color, fonts } from '../brand';
import { Callout, Eyebrow, Ground, Headline, Phone, useEnter } from '../components';
import { Ad, Caption, FullBleed, f, useLayout, type Scene } from './kit';
import plan from './plan.json';
import voice from './flat.timing.json';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const kcGround = <Ground base={color.chawal} a={color.leafTint} b="#FBEBC7" />;

/** A chat bubble that pops in at `at`. */
const Bubble: React.FC<{ at: number; mine?: boolean; who?: string; children: React.ReactNode; size: number; tone?: string }> = ({ at, mine, who, children, size, tone }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: frame - at, fps, config: { damping: 13, mass: 0.5 } });
  return (
    <div style={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start', opacity: interpolate(s, [0, 0.3], [0, 1], clamp),
      transform: `translateY(${interpolate(s, [0, 1], [30, 0])}px) scale(${interpolate(s, [0, 1], [0.85, 1])})`, transformOrigin: mine ? 'right' : 'left' }}>
      <div style={{
        maxWidth: '78%', padding: `${size * 0.45}px ${size * 0.7}px`, borderRadius: size * 0.9, background: mine ? '#DCF3D6' : '#fff',
        borderBottomLeftRadius: mine ? size * 0.9 : size * 0.2, borderBottomRightRadius: mine ? size * 0.2 : size * 0.9,
        boxShadow: '0 10px 24px rgba(0,0,0,0.12)', fontFamily: fonts.body, fontWeight: 500, fontSize: size, color: color.ink, lineHeight: 1.25,
      }}>
        {who ? <div style={{ fontWeight: 600, fontSize: size * 0.7, color: tone ?? color.curryLeaf, marginBottom: 2 }}>{who}</div> : null}
        {children}
      </div>
    </div>
  );
};

// ── Sunday night: no plan ────────────────────────────────────────────────────

const Sunday: React.FC = () => (
  <AbsoluteFill>
    <FullBleed src={f('stock-sofa-laugh.mp4')} focus="65% center" />
    <Caption eyebrow="SUNDAY · 10:42 PM" lines={['Four flatmates.', <span key="z" style={{ color: color.haldi }}>Zero plan.</span>]} delay={6} />
  </AbsoluteFill>
);

const CHAT: Array<{ who: string; text: string; tone: string; mine?: boolean }> = [
  { who: 'Rohan', text: 'Menu for this week?', tone: '#B4502C' },
  { who: 'Kabir', text: 'not paneer again pls 🙏', tone: '#2F6B4F' },
  { who: 'Ishaan', text: "I'm off carbs this month", tone: '#6A4FB4' },
  { who: 'Kabir', text: 'gym bro needs protein 💪', tone: '#2F6B4F' },
  { who: '', text: "who's telling Didi??", tone: '', mine: true },
  { who: 'Rohan', text: '…', tone: '#B4502C' },
];

const Chat: React.FC = () => {
  const L = useLayout();
  const card = useEnter(0, 14);
  const size = L.tall ? 40 : 32;
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ filter: 'blur(18px) brightness(0.7)', transform: 'scale(1.1)' }}>
        <FullBleed src={f('stock-sofa-laugh.mp4')} startAt={4.5} focus="65% center" shade={0} />
      </AbsoluteFill>
      <div style={{
        position: 'absolute', left: 60, right: 60, top: L.tall ? 330 : 90, padding: size * 0.8, borderRadius: size * 1.2, background: '#EFE7DC',
        boxShadow: '0 40px 90px rgba(0,0,0,0.35)', opacity: card, transform: `translateY(${interpolate(card, [0, 1], [120, 0])}px)`,
      }}>
        <div style={{ fontFamily: fonts.body, fontWeight: 600, fontSize: size * 0.85, color: color.ink, textAlign: 'center', marginBottom: size * 0.6 }}>
          Flat 4B 🏠 <span style={{ color: '#8A948E', fontWeight: 500 }}>· 4 members</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: size * 0.35 }}>
          {CHAT.map((m, i) => <Bubble key={i} at={6 + i * 13} mine={m.mine} who={m.who || undefined} tone={m.tone} size={size}>{m.text}</Bubble>)}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ── Monday morning: the cook asks ────────────────────────────────────────────

const Monday: React.FC = () => {
  const L = useLayout();
  const ask = useEnter(BEAT * 5 + 6, 11);
  return (
    <AbsoluteFill>
      <FullBleed src={f('stock-cook-looks.mp4')} startAt={1.2} focus="30% center" topShade={0.55} />
      <Eyebrow text="MONDAY · 8:00 AM" tone={color.haldi} top={L.eyebrowTop} />
      <div style={{
        position: 'absolute', left: 70, top: L.tall ? 1180 : 760, padding: `${L.tall ? 30 : 24}px ${L.tall ? 44 : 36}px`, borderRadius: 60, borderBottomLeftRadius: 12,
        background: '#fff', fontFamily: fonts.display, fontWeight: 800, fontSize: L.tall ? 76 : 60, color: color.ink, letterSpacing: -2,
        boxShadow: '0 30px 60px rgba(0,0,0,0.3)', opacity: ask, transform: `scale(${interpolate(ask, [0, 1], [0.5, 1])})`, transformOrigin: 'bottom left',
      }}>“Aaj kya banana hai?”</div>
      <Caption lines={[<span key="s" style={{ fontSize: '0.6em', fontFamily: fonts.body, fontWeight: 600, letterSpacing: 0 }}>…and nobody knows.</span>]} delay={BEAT * 7 + 6} bottom={L.tall ? 380 : 140} />
    </AbsoluteFill>
  );
};

// ── One app for the flat ─────────────────────────────────────────────────────

const Download: React.FC = () => {
  const frame = useCurrentFrame();
  const L = useLayout();
  const mark = useEnter(BEAT * 3, 11);
  const wash = interpolate(frame, [BEAT * 3 - 4, BEAT * 3 + 4], [0, 1], clamp);
  return (
    <AbsoluteFill>
      <FullBleed src={f('stock-phone-smile.mp4')} focus="62% center" />
      <Caption lines={['So one of you gets', <span key="k" style={{ color: color.haldi }}>KitchenCircle.</span>]} delay={4} />
      <AbsoluteFill style={{ opacity: wash }}>{kcGround}</AbsoluteFill>
      <div style={{ position: 'absolute', top: L.centerY - (L.tall ? 260 : 220), width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 30,
        opacity: mark, transform: `scale(${interpolate(mark, [0, 1], [0.5, 1])})` }}>
        <div style={{ width: L.tall ? 260 : 210, height: L.tall ? 260 : 210, borderRadius: 999, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 30px 70px rgba(30,40,30,0.18)' }}>
          <Img src={staticFile(f('kc-mark.png'))} style={{ width: '74%', height: '74%' }} />
        </div>
        <div style={{ fontFamily: fonts.display, fontWeight: 800, fontSize: L.tall ? 100 : 84, color: color.kadhai, letterSpacing: -3 }}>KitchenCircle</div>
        <div style={{ fontFamily: fonts.mono, fontWeight: 500, fontSize: L.tall ? 30 : 26, color: color.curryLeaf, letterSpacing: 6 }}>FOR FLATS WITH A COOK</div>
      </div>
    </AbsoluteFill>
  );
};

const MEMBERS = [
  { initial: 'R', tags: ['Veg on Tuesdays'], tone: '#B4502C' },
  { initial: 'K', tags: ['High protein', 'No mushrooms'], tone: color.curryLeaf },
  { initial: 'I', tags: ['Off carbs'], tone: '#6A4FB4' },
  { initial: 'You', tags: ['Less oil', 'Loves rajma'], tone: color.kadhai },
];

const Diets: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const L = useLayout();
  const size = L.tall ? 46 : 32;
  return (
    <AbsoluteFill>
      {kcGround}
      <Eyebrow text="THE HOUSEHOLD" tone={color.curryLeaf} top={L.eyebrowTop} />
      <Headline parts={["Everyone's diet,", { hi: 'once.', color: color.curryLeaf }]} size={L.headSize} top={L.headTop} />
      <div style={{ position: 'absolute', left: 70, right: 70, top: L.tall ? 560 : 340, display: 'flex', flexDirection: 'column', gap: size * 0.55 }}>
        {MEMBERS.map((m, i) => {
          const s = spring({ frame: frame - 4 - i * 9, fps, config: { damping: 14, mass: 0.6 } });
          return (
            <div key={m.initial} style={{ display: 'flex', alignItems: 'center', gap: size * 0.6, padding: size * 0.5, borderRadius: size, background: '#fff',
              boxShadow: '0 20px 40px rgba(30,40,30,0.10)', opacity: s, transform: `translateX(${interpolate(s, [0, 1], [-200, 0])}px)` }}>
              <div style={{ width: size * 2, height: size * 2, borderRadius: size, background: m.tone, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontFamily: fonts.display, fontWeight: 800, fontSize: m.initial.length > 1 ? size * 0.6 : size }}>{m.initial}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: size * 0.3 }}>
                {m.tags.map((t) => <div key={t} style={{ padding: `${size * 0.25}px ${size * 0.55}px`, borderRadius: 99, background: color.leafTint, color: color.curryLeafDeep,
                  fontFamily: fonts.body, fontWeight: 600, fontSize: size * 0.8 }}>{t}</div>)}
              </div>
            </div>
          );
        })}
      </div>
      <Callout delay={BEAT * 5} x={L.tall ? 330 : 360} y={L.tall ? 1420 : 1000} bg={color.curryLeaf} ink="#fff" rotate={-2}>Saved for the flat ✓</Callout>
    </AbsoluteFill>
  );
};

const Week: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      {kcGround}
      <Eyebrow text="ONE TAP" tone={color.curryLeaf} top={L.eyebrowTop} />
      <Headline parts={['The week', { hi: 'plans itself.', color: color.curryLeaf }]} size={L.headSize} top={L.headTop} />
      <Phone src={f('autofill.mp4')} video playbackRate={1.4} width={L.phoneWidth} top={L.phoneTop} />
      <Callout delay={BEAT * 4} x={50} y={L.calloutY(0)} rotate={-2}>Every diet respected</Callout>
    </AbsoluteFill>
  );
};

const Cook: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      <FullBleed src={f('stock-cook-stir.mp4')} startAt={2} focus="40% center" shade={0.35} topShade={0.7} />
      <Caption eyebrow="FOR DIDI" lines={['In her', <span key="l" style={{ color: color.haldi }}>own language.</span>]} delay={4} bottom={L.tall ? 1440 : 930} />
      <Phone src={f('28-kc-cook-view-hindi.png')} next={[{ src: f('31-kc-cook-view-tamil-script.png'), at: BEAT * 4 }]} width={L.tall ? 380 : 300}
        top={L.tall ? 900 : 640} shift={L.tall ? 230 : 280} tilt={4} delay={BEAT} />
      <Callout delay={BEAT * 2} x={60} y={L.tall ? 1600 : 1130} bg={color.haldi} ink={color.kadhai} font={fonts.devanagari} rotate={-3}>हिन्दी</Callout>
      <Callout delay={BEAT * 4} x={L.tall ? 120 : 140} y={L.tall ? 1740 : 1230} bg="#fff" ink={color.kadhai} font={fonts.tamil} rotate={2}>தமிழ்</Callout>
    </AbsoluteFill>
  );
};

const Groceries: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ filter: 'blur(10px) brightness(0.75)', transform: 'scale(1.08)' }}>
        <FullBleed src={f('stock-roti.mp4')} focus="45% center" shade={0} />
      </AbsoluteFill>
      <Eyebrow text="LIVE INSTAMART PRICES" tone={color.haldi} top={L.eyebrowTop} />
      <Headline parts={['Groceries,', { hi: 'sorted.', color: color.curryLeaf }]} size={L.headSize} top={L.headTop} ink="#fff" />
      <Phone src={f('21b-kc-grocery-list-kitchen-units.png')} next={[{ src: f('23b-kc-live-cart-pack-labels.png'), at: BEAT * 4 }]} width={L.phoneWidth} top={L.phoneTop} />
      <Callout delay={BEAT * 2} x={50} y={L.calloutY(0)} rotate={-2}>One list, whole week</Callout>
      <Callout delay={BEAT * 5} x={L.tall ? 560 : 600} y={L.calloutY(1)} bg={color.kadhai} ink="#fff" rotate={2}>Priced live</Callout>
    </AbsoluteFill>
  );
};

const Friday: React.FC = () => {
  const L = useLayout();
  const size = L.tall ? 40 : 32;
  return (
    <AbsoluteFill>
      <FullBleed src={f('stock-dinner.mp4')} focus="60% center" shade={0.65} />
      <Eyebrow text="FRIDAY" tone={color.haldi} top={L.eyebrowTop} />
      <div style={{ position: 'absolute', left: 60, right: 60, top: L.tall ? 230 : 120, display: 'flex', flexDirection: 'column', gap: size * 0.5 }}>
        <Bubble at={8} mine size={size}>We're all eating out Friday 🎉</Bubble>
        <Bubble at={BEAT * 2 + 8} who="Haldi" tone="#B07A0E" size={size}>Done. Friday's off for Didi, and I've trimmed the groceries.</Bubble>
      </div>
      <Caption lines={['Plans change?', <span key="h" style={{ color: color.haldi }}>Just tell Haldi.</span>]} delay={BEAT * 4} />
    </AbsoluteFill>
  );
};

const End: React.FC = () => {
  const L = useLayout();
  const logo = useEnter(0, 12);
  const cta = useEnter(BEAT * 3, 11);
  const big = L.tall ? 240 : 190;
  return (
    <AbsoluteFill>
      {kcGround}
      <div style={{ position: 'absolute', top: L.tall ? 420 : 150, width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 26,
        opacity: logo, transform: `scale(${interpolate(logo, [0, 1], [0.6, 1])})` }}>
        <div style={{ width: big, height: big, borderRadius: 999, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 30px 70px rgba(30,40,30,0.16)' }}>
          <Img src={staticFile(f('kc-mark.png'))} style={{ width: '74%', height: '74%' }} />
        </div>
        <div style={{ fontFamily: fonts.display, fontWeight: 800, fontSize: L.tall ? 104 : 86, color: color.kadhai, letterSpacing: -3 }}>KitchenCircle</div>
      </div>
      <Headline parts={["Your flat's kitchen,", { hi: 'sorted.', color: color.curryLeaf }]} size={L.tall ? 84 : 68} top={L.tall ? 980 : 620} center delay={BEAT} />
      <div style={{ position: 'absolute', top: L.tall ? 1290 : 880, width: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 16, opacity: cta,
        fontFamily: fonts.body, fontWeight: 600, fontSize: L.tall ? 34 : 28, color: '#5C6660' }}>
        Inside the
        <Img src={staticFile(f('moodfood-logo.png'))} style={{ width: L.tall ? 64 : 54, height: L.tall ? 64 : 54, borderRadius: 14 }} />
        MoodFood app
      </div>
      <div style={{
        position: 'absolute', top: L.tall ? 1420 : 1000, left: 150, right: 150, padding: '30px 0', borderRadius: 999, background: color.kadhai, color: '#fff', textAlign: 'center',
        fontFamily: fonts.body, fontWeight: 600, fontSize: L.tall ? 40 : 34, transform: `translateY(${interpolate(cta, [0, 1], [60, 0])}px)`, opacity: cta,
      }}>For flats with a cook · Link in bio</div>
    </AbsoluteFill>
  );
};

const COMPONENTS: Record<string, React.FC> = { Sunday, Chat, Monday, Download, Diets, Week, Cook, Groceries, Friday, End };

export const FLAT_SCENES: Scene[] = (plan.flat as Array<[string, number]>).map(([name, beats]) => ({ name, beats, Component: COMPONENTS[name] }));
export const FLAT_FRAMES = FLAT_SCENES.reduce((n, s) => n + s.beats * BEAT, 0);

export const FlatAd: React.FC = () => <Ad scenes={FLAT_SCENES} music="audio/flat-music.wav" lines={voice} />;

