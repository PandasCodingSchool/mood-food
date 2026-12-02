import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Database } from '../core/tokens.js';
import type { IntelligenceService } from '../intelligence/intelligence.service.js';
import type { AnalyticsService } from '../misc/analytics.service.js';
import { ExportController } from './export.controller.js';

const user = { id: 'u1' } as never;

/** A fake Drizzle chain: each select() resolves to the next result, whichever builder methods are called. */
function db(results: unknown[][]) {
  return {
    select: () => {
      const rows = results.shift() ?? [];
      const chain: Record<string, unknown> = {};
      for (const m of ['from', 'where', 'orderBy']) chain[m] = () => chain;
      chain.then = (ok: (v: unknown) => unknown) => Promise.resolve(rows).then(ok);
      return chain;
    },
  } as unknown as Database;
}

function make(memory: unknown, fail = false) {
  const tracked: Array<[string, unknown]> = [];
  const paths: string[] = [];
  const controller = new ExportController(
    db([[{ id: 'u1', name: 'Asha' }], [{ scope: 'orders', granted: true }], [{ type: 'mood_checkin', payload: {} }]]),
    { json: async (_m: string, path: string) => { paths.push(path); if (fail) throw new Error('down'); return memory; } } as unknown as IntelligenceService,
    { track: async (event: string, _u: string, props: unknown) => { tracked.push([event, props]); return true; } } as unknown as AnalyticsService,
  );
  return { controller, tracked, paths };
}

test('the export holds the profile, consents, the signal log and the food memory', async () => {
  const { controller, paths, tracked } = make({ memories: [] });
  const out = await controller.export(user);
  assert.equal(out.profile.name, 'Asha');
  assert.deepEqual(out.consents, { orders: true, home_meals: null, mood: null, share_tastes_household: null });
  assert.equal(out.signals.length, 1);
  assert.deepEqual(out.food_memory, { memories: [] });
  assert.deepEqual(paths, ['/api/memory/u1/export']);
  assert.deepEqual(tracked, [['data_exported', { signals: 1, food_memory: true }]]);
});

test('with intelligence down the API data still comes back', async () => {
  const out = await make(null, true).controller.export(user);
  assert.equal(out.food_memory, null);
  assert.equal(out.profile.id, 'u1');
});
