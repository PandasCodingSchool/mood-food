import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activitySignal } from './kc-signals.service.js';

const at = new Date('2026-12-02T14:30:00Z');
const activity = (eventType: string, after: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  id: 42, householdId: 'h1', planId: 'p1', slotId: 's1', actorUserId: 'u1', eventType, before: null, after, createdAt: at, ...extra,
});
const slot = { id: 's1', plannedFor: '2026-12-09', mealTitle: 'Dal Tadka', recipeVersionId: 'rv1', state: 'planned' as const };

test('meal feedback becomes the member\'s kc_meal_feedback, without the free-text note', () => {
  const out = activitySignal(activity('meal_feedback', { outcome: 'loved', recipeVersionId: 'rv1', note: 'Riya loved it' }), slot)!;
  assert.equal(out.userId, 'u1');
  assert.equal(out.signal.type, 'kc_meal_feedback');
  assert.deepEqual(out.signal.payload, {
    household_id: 'h1', occurred_at: at.toISOString(), slot_date: '2026-12-09', meal_title: 'Dal Tadka', recipe_version_id: 'rv1', outcome: 'loved',
  });
  assert.equal(JSON.stringify(out.signal).includes('Riya'), false);
  assert.equal(out.signal.clientEventId, 'kc:42');
  assert.deepEqual(out.signal.context, { mode: 'kitchencircle', source: 'planner_activity', household_id: 'h1' });
});

test('plan changes say where they came from and use the new meal', () => {
  const manual = activitySignal(activity('slot_recipe_selected', { recipeVersionId: 'rv2', mealTitle: 'Rajma Chawal' }), slot)!;
  assert.equal(manual.signal.type, 'kc_plan_changed');
  assert.deepEqual([(manual.signal.payload as Record<string, unknown>).meal_title, (manual.signal.payload as Record<string, unknown>).source], ['Rajma Chawal', 'manual']);
  const auto = activitySignal(activity('autofill_applied', { recipeVersionId: 'rv1', mealTitle: 'Dal Tadka' }), slot)!;
  assert.equal((auto.signal.payload as Record<string, unknown>).source, 'autofill');
  const out = activitySignal(activity('slot_updated', { state: 'household_out', mealTitle: null, recipeVersionId: null }), slot)!;
  assert.equal((out.signal.payload as Record<string, unknown>).state, 'household_out');
});

test('reactions drop the reason; attendance, lists, orders and pantry keep only what memory needs', () => {
  const reaction = activitySignal(activity('slot_reacted', { reaction: 'not_for_me', reason: 'too spicy for mum' }), slot)!;
  assert.equal((reaction.signal.payload as Record<string, unknown>).reaction, 'not_for_me');
  assert.equal(JSON.stringify(reaction.signal).includes('mum'), false);
  assert.equal((activitySignal(activity('attendance_updated', { status: 'out' }), slot)!.signal.payload as Record<string, unknown>).status, 'out');
  const list = activitySignal(activity('grocery_snapshot_created', { days: ['2026-12-07', '2026-12-08'], scope: 'week' }, { slotId: null }))!;
  assert.deepEqual([list.signal.type, (list.signal.payload as Record<string, unknown>).days], ['kc_grocery_list', 2]);
  const order = activitySignal(activity('order_placed', { orderId: 'o1', paymentMethod: 'upi' }, { slotId: null }))!;
  assert.deepEqual(order.signal.payload, { household_id: 'h1', occurred_at: at.toISOString(), provider: 'instamart' });
  const pantry = activitySignal(activity('pantry_updated', { canonicalName: 'toor dal', inPantry: true }, { slotId: null }))!;
  assert.deepEqual([(pantry.signal.payload as Record<string, unknown>).item, (pantry.signal.payload as Record<string, unknown>).in_pantry], ['toor dal', true]);
});

test('events that say nothing about eating, and deleted actors, produce no signal', () => {
  for (const e of ['household_created', 'invite_created', 'cook_link_viewed', 'cart_previewed', 'order_failed', 'translation_failed']) {
    assert.equal(activitySignal(activity(e), slot), null, e);
  }
  assert.equal(activitySignal(activity('meal_feedback', { outcome: 'loved' }, { actorUserId: null }), slot), null);
});
