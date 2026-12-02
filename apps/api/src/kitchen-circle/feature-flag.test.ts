import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Env } from '../config/env.js';
import type { FlagsService } from '../flags/flags.service.js';
import { kitchenCircleOn } from './feature.guard.js';

const flags = (on: boolean) => ({ isOn: async (key: string) => key === 'kitchen_circle' && on }) as unknown as FlagsService;

test('KitchenCircle needs both the env kill switch and the flag', async () => {
  assert.equal(await kitchenCircleOn({ KITCHEN_CIRCLE_ENABLED: true } as Env, flags(true), 'u1'), true);
  assert.equal(await kitchenCircleOn({ KITCHEN_CIRCLE_ENABLED: true } as Env, flags(false), 'u1'), false);
  assert.equal(await kitchenCircleOn({ KITCHEN_CIRCLE_ENABLED: false } as Env, flags(true), 'u1'), false);
});
