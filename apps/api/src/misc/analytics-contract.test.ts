import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { cleanProperties, EVENT_NAME } from './analytics.service.js';

// Analytics QA (food-memory PRD §11.4): every event the API and the app send is documented, well-named, and carries
// no personal-data properties. Runs from apps/api.
const ROOT = join(process.cwd(), '..', '..');
const DOC = readFileSync(join(ROOT, 'docs', 'analytics-events.md'), 'utf8');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name.startsWith('.')) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Every event name a `track(...)` / `trackEvent(...)` call can send (all quoted names in its first argument). */
function events(dirs: string[], fn: RegExp): Array<{ name: string; file: string; props: string }> {
  const out: Array<{ name: string; file: string; props: string }> = [];
  for (const file of dirs.flatMap(files)) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(fn)) {
      // Quoted names in the first argument, except values it compares against (`mode === 'reset' ? … : …`).
      for (const n of m[1].matchAll(/(?<![=!]==\s*)'([a-z][a-z0-9_]*)'/g)) out.push({ name: n[1], file: file.slice(ROOT.length + 1), props: m[2] ?? '' });
    }
  }
  return out;
}

const api = events([join(ROOT, 'apps/api/src')], /\.track\(\s*([^,]+),\s*[^,]+,\s*(\{[^}]*\})?/g);
const mobile = events([join(ROOT, 'apps/mobile/app'), join(ROOT, 'apps/mobile/src')], /trackEvent\(\s*([^,)]+)(?:,\s*(\{[^}]*\}))?/g);

test('the scan finds the events it should (guards the scanner itself)', () => {
  const names = new Set([...api, ...mobile].map((e) => e.name));
  for (const known of ['memory_paused', 'memory_resumed', 'nudge_sent', 'mood_checkin_saved', 'recap_shared']) assert.ok(names.has(known), known);
});

test('every event is object_action and listed in docs/analytics-events.md', () => {
  const missing = [...api, ...mobile].filter((e) => !DOC.includes(`\`${e.name}\``)).map((e) => `${e.name} (${e.file})`);
  assert.deepEqual([...new Set(missing)], []);
  for (const e of [...api, ...mobile]) assert.ok(EVENT_NAME.test(e.name), `${e.name} is not object_action`);
});

test('no event literal sends a personal-data property key', () => {
  const pii = [...api, ...mobile].flatMap((e) => [...e.props.matchAll(/([a-zA-Z_]+)\s*:/g)].map((k) => k[1])
    .filter((key) => Object.keys(cleanProperties({ [key]: 1 })).length === 0).map((key) => `${e.name}.${key} (${e.file})`));
  assert.deepEqual(pii, []);
});
