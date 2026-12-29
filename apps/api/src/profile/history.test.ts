import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBody } from './history.controller.js';

test('history keeps an http(s) dish photo URL', () => {
  const body = createBody.parse({ dishName: 'Paneer tikka', imageUrl: 'https://media-assets.swiggy.com/x.jpg' });
  assert.equal(body.imageUrl, 'https://media-assets.swiggy.com/x.jpg');
});

test('history drops a bad photo URL instead of refusing the order', () => {
  for (const imageUrl of ['javascript:alert(1)', 'not a url', `https://e.com/${'a'.repeat(3000)}`, 42]) {
    const body = createBody.parse({ dishName: 'Dal', imageUrl });
    assert.equal(body.imageUrl, null, String(imageUrl).slice(0, 20));
  }
  assert.equal(createBody.parse({ dishName: 'Dal' }).imageUrl, undefined);
});
