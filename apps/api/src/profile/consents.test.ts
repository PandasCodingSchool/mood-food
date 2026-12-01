import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONSENT_SCOPES, consentState } from './consents.controller.js';

test('unanswered scopes are null (not asked yet), answered ones keep their answer', () => {
  assert.deepEqual(CONSENT_SCOPES, ['orders', 'home_meals', 'mood', 'share_tastes_household']);
  assert.deepEqual(consentState([{ scope: 'mood', granted: false }, { scope: 'orders', granted: true }, { scope: 'old_scope', granted: true }]), {
    orders: true, home_meals: null, mood: false, share_tastes_household: null,
  });
});
