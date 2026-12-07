// Ad 2, "Your Food Agent": Haldi turns a feeling into a cart. Storyboard in ADS.md.
import React from 'react';
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame } from 'remotion';
import { BEAT, color, fonts } from '../brand';
import { Callout, Eyebrow, Ground, Headline, Phone, useEnter } from '../components';
import { Ad, EndCard, TypingBubble, f, useLayout, type Scene } from './kit';
import plan from './plan.json';
import voice from './agent.timing.json';

const haldiGround = <Ground base={color.paper} a={color.happyWash} b="#F6E7B8" />;

const Hook: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      {haldiGround}
      <Eyebrow text="8:47 PM · DINNER?" tone="#8A6A1E" top={L.tall ? 560 : 300} />
      <TypingBubble text="Something light… maybe Middle Eastern?" delay={6} top={L.tall ? 660 : 390} size={L.tall ? 64 : 54} />
    </AbsoluteFill>
  );
};

const Answer: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      {haldiGround}
      <Eyebrow text="HALDI · YOUR FOOD AGENT" tone="#8A6A1E" top={L.eyebrowTop} />
      <Headline parts={['Haldi', { hi: 'gets it.', color: color.haldi, ink: color.kadhai }]} size={L.headSize} top={L.headTop} />
      <Phone src={f('haldi-search.mp4')} video startAt={4.4} width={L.phoneWidth} top={L.phoneTop} />
      <Callout delay={BEAT * 2} x={40} y={L.calloutY(0)} rotate={-2}>Lebanese Fattoush</Callout>
      <Callout delay={BEAT * 3} x={L.tall ? 620 : 660} y={L.calloutY(1)} bg={color.ink} ink="#fff" rotate={2}>Tabbouleh</Callout>
    </AbsoluteFill>
  );
};

const KnowsYou: React.FC = () => {
  const L = useLayout();
  const chips = [
    { text: '🙂 Your mood', at: BEAT, x: 40, y: L.calloutY(-2), bg: color.happyWash },
    { text: '🥗 Your diet', at: BEAT * 3, x: L.tall ? 640 : 680, y: L.calloutY(-1), bg: color.leafTint },
    { text: '🏠 + 🛵 What you love', at: BEAT * 5, x: L.tall ? 230 : 260, y: L.calloutY(1), bg: color.hungryWash },
  ];
  return (
    <AbsoluteFill>
      {haldiGround}
      <Eyebrow text="IT KNOWS YOU" tone="#8A6A1E" top={L.eyebrowTop} />
      <Headline parts={['Your taste,', { hi: 'home and out.', color: color.haldi, ink: color.kadhai }]} size={L.headSize} top={L.headTop} />
      <Phone src={f('haldi-search.mp4')} video startAt={7.5} playbackRate={0.1} width={L.phoneWidth * 0.92} top={L.phoneTop + 20} tilt={2} />
      {chips.map((c, i) => (
        <Callout key={c.text} delay={c.at} x={c.x} y={c.y} bg={c.bg} rotate={i % 2 ? 2 : -2} size={L.tall ? 40 : 34}>{c.text}</Callout>
      ))}
    </AbsoluteFill>
  );
};

/** Covers a line in the recording that comes from the account's own order history. */
const PrivateLine: React.FC<{ top: number; left: number; width: number; height: number; from: number }> = (r) => (
  <div style={{
    opacity: interpolate(useCurrentFrame(), [r.from - 2, r.from], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
    position: 'absolute', top: `${r.top * 100}%`, left: `${r.left * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%`,
    backdropFilter: 'blur(9px)', background: 'rgba(240,240,240,0.55)', borderRadius: 12,
  }} />
);

const Unsure: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      <Ground base={color.paper} a={color.hungryWash} b={color.happyWash} />
      <Eyebrow text="NOT SURE?" tone="#B4502C" top={L.eyebrowTop} />
      <Headline parts={['One quick question.']} size={L.headSize} top={L.headTop} />
      <Headline parts={['Or', { hi: 'spin it.', color: color.hungry }]} size={L.headSize} top={L.headTop + L.headSize * 1.1} delay={BEAT * 5} />
      <Sequence durationInFrames={BEAT * 5} layout="none">
        <Phone src={f('haldi-unsure.mp4')} video startAt={3.7} playbackRate={2} width={L.phoneWidth} top={L.phoneTop + (L.tall ? 60 : 50)}
          overlay={<PrivateLine top={0.468} left={0.06} width={0.56} height={0.045} from={29} />} />
      </Sequence>
      <Sequence from={BEAT * 5} layout="none">
        <Phone src={f('roulette-spin.mp4')} video playbackRate={2.4} width={L.phoneWidth} top={L.phoneTop + (L.tall ? 60 : 50)} tilt={3} delay={-40} />
      </Sequence>
      <Callout delay={BEAT * 2} x={L.tall ? 560 : 620} y={L.calloutY(0)} bg={color.ink} ink="#fff" rotate={2}>Which sounds better?</Callout>
      <Callout delay={BEAT * 8} x={50} y={L.calloutY(1)} bg={color.hungry} ink="#fff" rotate={-2}>Dabeli it is.</Callout>
    </AbsoluteFill>
  );
};

const Order: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      <Ground base={color.paper} a={color.hungryWash} b={color.happyWash} />
      <Eyebrow text="FEELING → CART" tone="#B4502C" top={L.eyebrowTop} />
      <Headline parts={['Tap.', 'Pick.', { hi: 'In your cart.', color: color.hungry }]} size={L.headSize} top={L.headTop} />
      <Phone src={f('order-loop.mp4')} video startAt={0.8} playbackRate={1.6} width={L.phoneWidth} top={L.phoneTop} />
      <Callout delay={BEAT} x={40} y={L.calloutY(0)} rotate={-2}>Who makes it near you</Callout>
      <Callout delay={BEAT * 6} x={L.tall ? 600 : 640} y={L.calloutY(1)} bg={color.hungry} ink="#fff" rotate={2}>In your cart ✓</Callout>
    </AbsoluteFill>
  );
};

const Mic: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size * 0.42} height={size * 0.42} viewBox="0 0 24 24" fill="none" stroke={color.kadhai} strokeWidth={2.2} strokeLinecap="round">
    <rect x="9" y="3" width="6" height="11" rx="3" fill={color.kadhai} />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
);

const Voice: React.FC = () => {
  const frame = useCurrentFrame();
  const L = useLayout();
  const pop = useEnter(0, 10);
  const size = L.tall ? 300 : 240;
  const said = 'something cheesy and comforting';
  const words = said.split(' ');
  const shown = Math.max(0, Math.floor((frame - BEAT * 2) / 7));
  return (
    <AbsoluteFill>
      {haldiGround}
      <Headline parts={['Or just', { hi: 'say it.', color: color.haldi, ink: color.kadhai }]} size={L.headSize * 1.1} top={L.headTop + (L.tall ? 160 : 20)} center />
      <div style={{ position: 'absolute', top: L.centerY - size / 2 + (L.tall ? 40 : 30), left: 540 - size / 2, width: size, height: size }}>
        {[0, 1, 2].map((i) => {
          const t = ((frame + i * 14) % 42) / 42;
          return <div key={i} style={{
            position: 'absolute', inset: 0, borderRadius: '50%', border: `6px solid ${color.haldi}`,
            transform: `scale(${1 + t * 0.9})`, opacity: (1 - t) * 0.7 * pop,
          }} />;
        })}
        <div style={{
          position: 'absolute', inset: 0, borderRadius: '50%', background: color.haldi, display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 30px 70px rgba(232,163,23,0.45)', transform: `scale(${interpolate(pop, [0, 1], [0.3, 1]) * (1 + Math.sin(frame / 4) * 0.03)})`,
        }}><Mic size={size} /></div>
      </div>
      <div style={{
        position: 'absolute', top: L.centerY + size * 0.9, left: 80, right: 80, textAlign: 'center', fontFamily: fonts.body, fontWeight: 600,
        fontSize: L.tall ? 52 : 44, color: color.ink,
      }}>
        “{words.slice(0, shown).join(' ')}{shown < words.length ? '' : '”'}
      </div>
    </AbsoluteFill>
  );
};

const Household: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      <Ground base={color.chawal} a={color.leafTint} b="#FBEBC7" />
      <Eyebrow text="KITCHENCIRCLE · THE WHOLE HOME" tone={color.curryLeaf} top={L.eyebrowTop} />
      <Headline parts={['Plans the week', { hi: 'for your home.', color: color.curryLeaf }]} size={L.headSize} top={L.headTop} />
      <Phone src={f('haldi-chat-v2.mp4')} video playbackRate={2.2} width={L.phoneWidth} top={L.phoneTop} tilt={3} />
      <Callout delay={BEAT * 5} x={L.tall ? 520 : 560} y={L.calloutY(0)} bg={color.curryLeaf} ink="#fff" rotate={2}>Every diet respected ✓</Callout>
    </AbsoluteFill>
  );
};

const End: React.FC = () => {
  const L = useLayout();
  return (
    <AbsoluteFill>
      {haldiGround}
      <EndCard tag="In MoodFood · Link in bio" lines={<>
        <Headline parts={[{ hi: 'Haldi.', color: color.haldi, ink: color.kadhai }]} size={L.tall ? 120 : 92} top={L.tall ? 790 : 470} center delay={BEAT} />
        <Headline parts={['Your own food agent.']} size={L.tall ? 88 : 70} top={L.tall ? 1000 : 640} center delay={BEAT * 2} />
      </>} />
    </AbsoluteFill>
  );
};

const COMPONENTS: Record<string, React.FC> = { Hook, Answer, KnowsYou, Unsure, Order, Voice, Household, End };

export const AGENT_SCENES: Scene[] = (plan.agent as Array<[string, number]>).map(([name, beats]) => ({ name, beats, Component: COMPONENTS[name] }));
export const AGENT_FRAMES = AGENT_SCENES.reduce((n, s) => n + s.beats * BEAT, 0);

export const AgentAd: React.FC = () => <Ad scenes={AGENT_SCENES} music="audio/agent-music.wav" lines={voice} />;
