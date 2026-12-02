import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FUNNEL, retentionRows } from './metrics.controller.js';

test('retention rows turn cohort counts into percentages; empty cohorts give null, not NaN', () => {
  assert.deepEqual(retentionRows([{ cohort_week: '2026-11-23', users: '40', w1: '10', w2: '5', w4: '1' }, { cohort_week: '2026-11-30', users: 0, w1: 0, w2: 0, w4: 0 }]), [
    { cohort_week: '2026-11-23', users: 40, w1_pct: 25, w2_pct: 12.5, w4_pct: 2.5 },
    { cohort_week: '2026-11-30', users: 0, w1_pct: null, w2_pct: null, w4_pct: null },
  ]);
});

test('the funnel only uses events that exist in the taxonomy', () => {
  assert.deepEqual([...FUNNEL], ['onboarding_finished', 'mood_checkin_saved', 'recommendation_viewed', 'game_completed', 'recommendation_liked']);
});
