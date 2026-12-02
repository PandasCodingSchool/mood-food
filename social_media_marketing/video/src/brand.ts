import { loadFont as loadBricolage } from '@remotion/google-fonts/BricolageGrotesque';
import { loadFont as loadGeist } from '@remotion/google-fonts/Geist';
import { loadFont as loadGeistMono } from '@remotion/google-fonts/GeistMono';
import { loadFont as loadDevanagari } from '@remotion/google-fonts/NotoSansDevanagari';
import { loadFont as loadTamil } from '@remotion/google-fonts/NotoSansTamil';

// The app's own type system (packages/tokens/src/typography.ts): Bricolage Grotesque display, Geist UI, Geist Mono labels.
export const fonts = {
  display: loadBricolage('normal', { weights: ['700', '800'], subsets: ['latin'] }).fontFamily,
  body: loadGeist('normal', { weights: ['400', '500', '600'], subsets: ['latin'] }).fontFamily,
  mono: loadGeistMono('normal', { weights: ['500'], subsets: ['latin'] }).fontFamily,
  devanagari: loadDevanagari('normal', { weights: ['600'], subsets: ['devanagari'] }).fontFamily,
  tamil: loadTamil('normal', { weights: ['600'], subsets: ['tamil'] }).fontFamily,
};

// MoodFood mood accents sampled from the app; KitchenCircle Direction A (apps/mobile/src/features/kitchen-circle/brand.ts).
export const color = {
  ink: '#1A1714',
  paper: '#FBF8F3',
  happy: '#DFA700',
  happyWash: '#F2D6A3',
  hungry: '#FF8155',
  hungryWash: '#FFD9C9',
  curryLeaf: '#2F6B4F',
  curryLeafDeep: '#1F4A36',
  haldi: '#E8A317',
  kadhai: '#1C2620',
  chawal: '#F7F3EA',
  leafTint: '#DDEBE2',
  steel: '#D9DEDC',
};

export const FPS = 30;
/** 120 BPM: every cut and entrance lands on a beat, so any 120 BPM track lines up. */
export const BEAT = 15;
