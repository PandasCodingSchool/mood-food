import React from 'react';
import { Audio, Sequence, interpolate, staticFile } from 'remotion';
import { FPS } from './brand';
import timing from './voiceover.timing.json';

/** Frames between a scene's cut and its line, and the least gap between two lines. */
const LEAD = 4;
const GAP = 6;
/** Music level on its own and under the voice (both files sit near -16 LUFS); ramps take DUCK_RAMP frames. */
const MUSIC = 0.5;
const UNDER_VOICE = 0.2;
const DUCK_RAMP = 6;

/** Each line starts just after its scene's cut, or after the previous line if that one runs over. */
export const scheduleVoice = (sceneStarts: Record<string, number>) => {
  let free = 0;
  return timing.map((line) => {
    const from = Math.max(sceneStarts[line.scene] + LEAD, free);
    const frames = Math.ceil(line.seconds * FPS);
    free = from + frames + GAP;
    return { ...line, from, frames };
  });
};

export const Soundtrack: React.FC<{ sceneStarts: Record<string, number> }> = ({ sceneStarts }) => {
  const lines = scheduleVoice(sceneStarts);
  const musicVolume = (frame: number) => {
    const under = Math.max(0, ...lines.map((l) => Math.min(
      interpolate(frame, [l.from - DUCK_RAMP, l.from], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
      interpolate(frame, [l.from + l.frames, l.from + l.frames + DUCK_RAMP * 2], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
    )));
    return interpolate(under, [0, 1], [MUSIC, UNDER_VOICE]);
  };
  return (
    <>
      <Audio src={staticFile('audio/music.wav')} volume={musicVolume} />
      {lines.map((l) => (
        <Sequence key={l.file} from={l.from} durationInFrames={l.frames + GAP} layout="none">
          <Audio src={staticFile(l.file)} />
        </Sequence>
      ))}
    </>
  );
};
