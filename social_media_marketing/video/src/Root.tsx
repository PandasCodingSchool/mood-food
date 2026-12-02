import React from 'react';
import { Composition } from 'remotion';
import { FPS } from './brand';
import { AGENT_FRAMES, AgentAd } from './ads/AgentAd';
import { BRIDGE_FRAMES, BridgeAd } from './ads/BridgeAd';
import { FLAT_FRAMES, FlatAd } from './ads/FlatAd';
import { REEL_FRAMES, Reel, type ReelProps } from './Reel';

const original: ReelProps = {
  haldiClip: 'haldi-chat.mp4', haldiRate: 1.73, haldiCallouts: ['Friday: eating out ✓', 'Saturday: rajma chawal ✓'], sound: false,
};

export const Root: React.FC = () => (
  <>
    {/* The first cut, silent: kept as it was. */}
    <Composition id="MoodFoodReel" component={Reel} durationInFrames={REEL_FRAMES} fps={FPS} width={1080} height={1920} defaultProps={original} />
    {/* v1: the first cut with music and voice-over. */}
    <Composition id="MoodFoodReelV1" component={Reel} durationInFrames={REEL_FRAMES} fps={FPS} width={1080} height={1920} defaultProps={{ ...original, sound: true }} />
    {/* v2: the Haldi chat re-recorded on 1 Dec (full message, fresh plan), with music and voice-over. */}
    <Composition id="MoodFoodReelV2" component={Reel} durationInFrames={REEL_FRAMES} fps={FPS} width={1080} height={1920} defaultProps={{ haldiClip: 'haldi-chat-v2.mp4', haldiRate: 1.82, haldiCallouts: ['Wednesday: dal tadka ✓', 'Diets checked ✓'], sound: true }} />
    {/* The two ads (ADS.md): 9:16 for Reels and Stories, 4:5 for the Instagram and LinkedIn feeds. */}
    <Composition id="BridgeAd-9x16" component={BridgeAd} durationInFrames={BRIDGE_FRAMES} fps={FPS} width={1080} height={1920} />
    <Composition id="BridgeAd-4x5" component={BridgeAd} durationInFrames={BRIDGE_FRAMES} fps={FPS} width={1080} height={1350} />
    <Composition id="AgentAd-9x16" component={AgentAd} durationInFrames={AGENT_FRAMES} fps={FPS} width={1080} height={1920} />
    <Composition id="AgentAd-4x5" component={AgentAd} durationInFrames={AGENT_FRAMES} fps={FPS} width={1080} height={1350} />
    <Composition id="FlatAd-9x16" component={FlatAd} durationInFrames={FLAT_FRAMES} fps={FPS} width={1080} height={1920} />
    <Composition id="FlatAd-4x5" component={FlatAd} durationInFrames={FLAT_FRAMES} fps={FPS} width={1080} height={1350} />
  </>
);
