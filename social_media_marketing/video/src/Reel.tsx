import React from 'react';
import { AbsoluteFill, Img, OffthreadVideo, Sequence, interpolate, interpolateColors, staticFile, useCurrentFrame } from 'remotion';
import { BEAT, color, fonts } from './brand';
import { Callout, Eyebrow, Ground, Headline, Phone, useEnter } from './components';
import { Soundtrack } from './Soundtrack';

const f = (name: string) => `footage/${name}`;

// ── MoodFood: now ────────────────────────────────────────────────────────────

const Hook: React.FC = () => (
  <AbsoluteFill>
    <Ground base={color.paper} a={color.happyWash} b={color.hungryWash} />
    <Eyebrow text="EVERY. SINGLE. NIGHT." tone="#8A6A1E" top={430} />
    <Headline parts={['40 minutes of scrolling.']} size={118} top={500} />
    <Headline parts={['Same biryani.']} size={118} top={790} delay={BEAT * 2} />
    <Headline parts={[{ hi: 'Again.', color: color.hungry }]} size={118} top={950} delay={BEAT * 3 + 8} />
  </AbsoluteFill>
);

const MoodCheckIn: React.FC = () => {
  const frame = useCurrentFrame();
  // The recording turns from Happy (haldi) to Hungry (orange) about a second in; the ground follows it.
  const t = interpolate(frame, [30, 50], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill>
      <Ground base={color.paper} a={interpolateColors(t, [0, 1], [color.happyWash, color.hungryWash])} b={interpolateColors(t, [0, 1], ['#F6E7B8', '#FFE6DA'])} />
      <Eyebrow text="MOODFOOD · NOW" tone={interpolateColors(t, [0, 1], ['#8A6A1E', '#B4502C'])} />
      <Headline parts={['Tell us', { hi: 'how you feel.', color: interpolateColors(t, [0, 1], [color.happy, color.hungry]) }]} />
      <Phone src={f('mood-retheme.mp4')} video playbackRate={0.9} width={560} top={520} />
      <Callout delay={BEAT * 4} x={600} y={1500} bg={color.ink} ink="#fff">4 taps · 20 sec</Callout>
      <Callout delay={BEAT * 6} x={70} y={1640} rotate={-3}>The app re-themes to match</Callout>
    </AbsoluteFill>
  );
};

const Roulette: React.FC = () => (
  <AbsoluteFill>
    <Ground base={color.paper} a={color.hungryWash} b={color.happyWash} />
    <Eyebrow text="NEVER STUCK" tone="#B4502C" />
    <Headline parts={["Can't decide?", { hi: 'Spin it.', color: color.hungry }]} />
    <Phone src={f('roulette-spin.mp4')} video playbackRate={1.3} width={560} top={520} tilt={3} />
    <Callout delay={BEAT * 2} x={70} y={1540} rotate={-2}>3 you love + 3 new</Callout>
    <Callout delay={BEAT * 7 + 10} x={560} y={1660} bg={color.hungry} ink="#fff" rotate={2}>Dabeli it is.</Callout>
  </AbsoluteFill>
);

const FoodHouse: React.FC = () => (
  <AbsoluteFill>
    <Ground base={color.paper} a={color.happyWash} b={color.hungryWash} />
    <Eyebrow text="6 HOUSES" tone="#8A6A1E" />
    <Headline parts={['Find your', { hi: 'food house.', color: color.happy }]} />
    {/* The bottom of this screen lists the account's real "go-to" order, so it is faded out. */}
    <Phone src={f('14-your-house-breakdown.png')} width={560} top={520} fadeBottom={0.2} />
    <Callout delay={BEAT * 3} x={540} y={1580} bg={color.ink} ink="#fff" rotate={-2}>Which one are you?</Callout>
  </AbsoluteFill>
);

// ── The switch ───────────────────────────────────────────────────────────────

const ModeSwitch: React.FC = () => {
  const frame = useCurrentFrame();
  const flip = useEnter(BEAT + 4, 16);
  const toKc = interpolate(frame, [BEAT, BEAT * 2], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const introIn = interpolate(frame, [BEAT * 4, BEAT * 4 + 8], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const W = 900, H = 170, knob = W / 2 - 14;
  return (
    <AbsoluteFill>
      <Ground base={interpolateColors(toKc, [0, 1], [color.paper, color.chawal])} a={interpolateColors(toKc, [0, 1], [color.happyWash, color.leafTint])} b={interpolateColors(toKc, [0, 1], [color.hungryWash, '#FBEBC7'])} />
      <Eyebrow text={toKc < 0.5 ? 'TONIGHT: SORTED.' : 'KITCHENCIRCLE · PLANNED'} tone={interpolateColors(toKc, [0, 1], ['#B4502C', color.curryLeaf])} top={470} />
      {/* Recreates the app's MoodFood ⇄ KitchenCircle switch from the home screen. */}
      <div style={{ position: 'absolute', left: (1080 - W) / 2, top: 560, width: W, height: H, borderRadius: H, border: `7px solid ${color.kadhai}`, background: '#FBF1E8' }}>
        <div style={{
          position: 'absolute', top: 8, left: 8 + interpolate(flip, [0, 1], [0, W / 2 - 2]), width: knob, height: H - 30, borderRadius: H,
          background: interpolateColors(flip, [0, 1], ['#FFFFFF', color.curryLeaf]), border: `5px solid ${color.kadhai}`,
        }} />
        {[['Mood', 'Food'], ['KitchenCircle', '']].map(([a, b], idx) => {
          const on = idx === 0 ? 1 - flip : flip;
          return (
            <div key={a} style={{
              position: 'absolute', top: 0, height: H - 14, left: idx * (W / 2), width: W / 2 - 7, display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontFamily: fonts.display, fontWeight: 800, fontSize: 62, letterSpacing: -2,
              color: idx === 1 ? interpolateColors(on, [0, 1], [color.kadhai, '#FFFFFF']) : color.kadhai,
            }}>{a}<span style={{ color: '#C0631E' }}>{b}</span></div>
          );
        })}
      </div>
      <div style={{ position: 'absolute', top: 760, width: '100%', textAlign: 'center', fontFamily: fonts.body, fontWeight: 600, fontSize: 36, letterSpacing: 10 }}>
        <span style={{ color: interpolateColors(toKc, [0, 1], [color.kadhai, '#8A948E']) }}>NOW</span>
        <span style={{ color: '#8A948E' }}>  ·  </span>
        <span style={{ color: interpolateColors(toKc, [0, 1], ['#8A948E', color.curryLeaf]) }}>PLANNED</span>
      </div>
      <Headline parts={['Now plan the', { hi: 'whole week.', color: color.curryLeaf }]} size={104} top={900} delay={BEAT * 2} />
      <AbsoluteFill style={{ opacity: introIn }}>
        <Sequence from={BEAT * 4}>
          <OffthreadVideo src={staticFile(f('kc-intro.mp4'))} muted playbackRate={1.8} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </Sequence>
        {/* Covers the app's "Tap to skip" hint under the intro animation. */}
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 760, background: `linear-gradient(to bottom, rgba(247,243,234,0), ${color.chawal} 22%)` }} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ── KitchenCircle: planned ───────────────────────────────────────────────────

const kcGround = <Ground base={color.chawal} a={color.leafTint} b="#FBEBC7" />;

const AutoFill: React.FC = () => (
  <AbsoluteFill>
    {kcGround}
    <Eyebrow text="KITCHENCIRCLE · FOR THE HOUSEHOLD" tone={color.curryLeaf} />
    <Headline parts={['Plan the week', { hi: 'in one tap.', color: color.curryLeaf }]} />
    <Phone src={f('autofill.mp4')} video playbackRate={0.92} width={560} top={520} />
    <Callout delay={BEAT * 5} x={60} y={1470} rotate={-2}>Every diet &amp; allergy, respected</Callout>
    <Callout delay={BEAT * 6 + 8} x={410} y={1620} bg={color.curryLeaf} ink="#fff" rotate={2}>Reuses ginger → less waste</Callout>
  </AbsoluteFill>
);

const Haldi: React.FC<ReelProps> = ({ haldiClip, haldiRate, haldiCallouts: [first, second] }) => (
  <AbsoluteFill>
    {kcGround}
    <Eyebrow text="MEET HALDI, YOUR KITCHEN AGENT" tone={color.curryLeaf} />
    <Headline parts={['Plans change?', { hi: 'Just tell Haldi.', color: color.haldi, ink: color.kadhai }]} />
    <Phone src={f(haldiClip)} video playbackRate={haldiRate} width={560} top={520} tilt={3} />
    <Callout delay={BEAT * 7} x={60} y={1500} rotate={-2}>{first}</Callout>
    <Callout delay={BEAT * 8} x={430} y={1640} bg={color.curryLeaf} ink="#fff" rotate={2}>{second}</Callout>
  </AbsoluteFill>
);

const Groceries: React.FC = () => (
  <AbsoluteFill>
    {kcGround}
    <Eyebrow text="LIVE INSTAMART PRICES" tone={color.curryLeaf} />
    <Headline parts={['Groceries,', { hi: 'priced live.', color: color.curryLeaf }]} />
    <Phone src={f('21b-kc-grocery-list-kitchen-units.png')} next={[{ src: f('23b-kc-live-cart-pack-labels.png'), at: BEAT * 4 }]} width={560} top={520} />
    <Callout delay={BEAT} x={60} y={1480} rotate={-2}>One list for the whole week</Callout>
    <Callout delay={BEAT * 5} x={470} y={1630} bg={color.kadhai} ink="#fff" rotate={2}>18 of 19 matched</Callout>
  </AbsoluteFill>
);

const CookView: React.FC = () => {
  const frame = useCurrentFrame();
  const langs: Array<{ label: string; font: string; at: number }> = [
    { label: 'हिन्दी', font: fonts.devanagari, at: BEAT },
    { label: 'தமிழ்', font: fonts.tamil, at: BEAT * 3 },
    { label: 'Tamil in English letters', font: fonts.body, at: BEAT * 6 },
  ];
  return (
    <AbsoluteFill>
      {kcGround}
      <Eyebrow text="FOR YOUR COOK" tone={color.curryLeaf} />
      <Headline parts={['Your cook reads it', { hi: 'in their language.', color: color.haldi, ink: color.kadhai }]} size={84} />
      <Phone src={f('28-kc-cook-view-hindi.png')} next={[{ src: f('31-kc-cook-view-tamil-script.png'), at: BEAT * 3 }, { src: f('30-kc-cook-view-tamil.png'), at: BEAT * 6 }]} width={560} top={520} tilt={3} />
      {langs.map((l, i) => (
        <Callout key={l.label} delay={l.at} x={i === 1 ? 640 : 70} y={1460 + i * 120} font={l.font} bg={frame >= l.at && (i === langs.length - 1 || frame < langs[i + 1].at) ? color.haldi : '#fff'} ink={color.kadhai} rotate={i % 2 ? 2 : -2}>{l.label}</Callout>
      ))}
    </AbsoluteFill>
  );
};

// ── End card ─────────────────────────────────────────────────────────────────

const EndCard: React.FC = () => {
  const logo = useEnter(0, 12);
  const cta = useEnter(BEAT * 4, 11);
  return (
    <AbsoluteFill>
      <Ground base={color.paper} a={color.happyWash} b={color.leafTint} />
      <div style={{ position: 'absolute', top: 360, width: '100%', display: 'flex', justifyContent: 'center', gap: 36, alignItems: 'center', transform: `scale(${interpolate(logo, [0, 1], [0.6, 1])})`, opacity: logo }}>
        <div style={{ width: 300, height: 300, borderRadius: 72, background: '#fff', overflow: 'hidden', boxShadow: '0 30px 70px rgba(40,25,10,0.18)' }}>
          <Img src={staticFile(f('moodfood-logo.png'))} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
        <div style={{ width: 150, height: 150, borderRadius: 75, background: color.chawal, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 20px 50px rgba(30,40,30,0.16)' }}>
          <Img src={staticFile(f('kc-mark.png'))} style={{ width: 118, height: 118 }} />
        </div>
      </div>
      <Headline parts={['Tell us how you feel.']} size={98} top={780} center delay={BEAT} />
      <Headline parts={["We'll handle", { hi: 'dinner.', color: color.hungry }]} size={98} top={1000} center delay={BEAT * 2} />
      <div style={{
        position: 'absolute', top: 1300, left: 140, right: 140, padding: '34px 0', borderRadius: 999, background: color.ink, color: '#fff', textAlign: 'center',
        fontFamily: fonts.body, fontWeight: 600, fontSize: 44, transform: `translateY(${interpolate(cta, [0, 1], [80, 0])}px)`, opacity: cta,
      }}>100 founding spots · Link in bio</div>
    </AbsoluteFill>
  );
};

// ── Timeline (frames at 30 fps; every duration is a whole number of 120 BPM beats) ──

export type ReelProps = {
  /** The Haldi chat recording in public/footage, and the speed that fits it into its scene. */
  haldiClip: string;
  haldiRate: number;
  /** What the clip's change did, popped in as it lands. */
  haldiCallouts: [string, string];
  /** Adds the music and voice-over (public/audio, made by scripts/music.py and scripts/voiceover.py). */
  sound: boolean;
};

// Names match the "scene" of each line in voiceover.json.
export const SCENES: Array<[string, React.FC<ReelProps>, number]> = [
  ['Hook', Hook, BEAT * 6],
  ['MoodCheckIn', MoodCheckIn, BEAT * 10],
  ['Roulette', Roulette, BEAT * 10],
  ['FoodHouse', FoodHouse, BEAT * 7],
  ['ModeSwitch', ModeSwitch, BEAT * 8],
  ['AutoFill', AutoFill, BEAT * 11],
  ['Haldi', Haldi, BEAT * 11],
  ['Groceries', Groceries, BEAT * 9],
  ['CookView', CookView, BEAT * 9],
  ['EndCard', EndCard, BEAT * 8],
];

export const REEL_FRAMES = SCENES.reduce((sum, [, , d]) => sum + d, 0);

const SCENE_STARTS: Record<string, number> = {};
SCENES.reduce((at, [name, , duration]) => ((SCENE_STARTS[name] = at), at + duration), 0);

export const Reel: React.FC<ReelProps> = (props) => (
  <AbsoluteFill style={{ background: color.paper }}>
    {SCENES.map(([name, Scene, duration]) => (
      <Sequence key={name} from={SCENE_STARTS[name]} durationInFrames={duration}><Scene {...props} /></Sequence>
    ))}
    {props.sound ? <Soundtrack sceneStarts={SCENE_STARTS} /> : null}
  </AbsoluteFill>
);
