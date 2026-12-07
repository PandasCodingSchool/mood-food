import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { IntelligenceService } from '../intelligence/intelligence.service.js';
import { GroceryController } from './grocery.controller.js';
import type { GroceryService } from './grocery.service.js';

const user = { id: 'u1' } as never;

function make(fromGames: string[] | Error, pantry: string[]) {
  const paths: string[] = [];
  const controller = new GroceryController(
    { getPantry: async () => ({ defaults: [], overrides: [], items: pantry }) } as unknown as GroceryService,
    { json: async (_m: string, path: string) => { paths.push(path); if (fromGames instanceof Error) throw fromGames; return { items: fromGames }; } } as unknown as IntelligenceService,
  );
  return { controller, paths };
}

test('X3 offers pantry-game items the household pantry does not list yet, once each', async () => {
  const { controller, paths } = make(['Onion', 'tomatoes', 'salt', 'onion'], ['salt']);
  const out = await controller.pantrySuggestions(user, 'h1');
  assert.deepEqual(out.items, ['onion', 'tomato']);
  assert.deepEqual(paths, ['/api/cross-mode/u1/pantry']);
});

test('with intelligence down there is simply nothing to offer', async () => {
  assert.deepEqual((await make(new Error('down'), []).controller.pantrySuggestions(user, 'h1')).items, []);
});
