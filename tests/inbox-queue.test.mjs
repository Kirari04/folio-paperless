import assert from 'node:assert/strict';
import test from 'node:test';

import { reviewQueue } from '../src/lib/inbox-queue.ts';

test('deferring rotates through the queue without reordering recently added documents', () => {
  const docs = Object.freeze([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  const ids = (order) => reviewQueue(docs, order).map((doc) => doc.id);
  assert.deepEqual(ids(['a']), ['b', 'c', 'a']);
  assert.deepEqual(ids(['a', 'b', 'c']), ['a', 'b', 'c']);
  assert.deepEqual(ids(['b', 'c', 'a']), ['b', 'c', 'a']);
  assert.deepEqual(ids([]), ['a', 'b', 'c']);
});

test('review uses fresh documents and drops missing items after a sync', () => {
  const updated = { id: 'a', title: 'Changed' };
  const fresh = { id: 'd', title: 'New' };
  assert.deepEqual(reviewQueue([updated, fresh], ['c', 'a']), [fresh, updated]);
  assert.deepEqual(reviewQueue([], ['c', 'a']), []);
});
