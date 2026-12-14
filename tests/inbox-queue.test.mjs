import assert from 'node:assert/strict';
import test from 'node:test';

import { reviewableCount, reviewQueue } from '../src/lib/inbox-queue.ts';
import { sortLibraryDocuments } from '../src/lib/library-filters.ts';

test('deferring rotates through the queue without reordering recently added documents', () => {
  const docs = Object.freeze([{ status: 'inbox', id: 'a' }, { status: 'inbox', id: 'b' }, { status: 'inbox', id: 'c' }]);
  const ids = (order) => reviewQueue(docs, order).map((doc) => doc.id);
  assert.deepEqual(ids(['a']), ['b', 'c', 'a']);
  assert.deepEqual(ids(['a', 'b', 'c']), ['a', 'b', 'c']);
  assert.deepEqual(ids(['b', 'c', 'a']), ['b', 'c', 'a']);
  assert.deepEqual(ids([]), ['a', 'b', 'c']);
});

test('review uses fresh documents and drops missing items after a sync', () => {
  const updated = { status: 'inbox', id: 'a', title: 'Changed' };
  const fresh = { status: 'inbox', id: 'd', title: 'New' };
  assert.deepEqual(reviewQueue([updated, fresh], ['c', 'a']), [fresh, updated]);
  assert.deepEqual(reviewQueue([], ['c', 'a']), []);
});

test('Home counts only ready reviews and Inbox keeps processing items reachable', () => {
  const upload = { id: 'upload', status: 'processing' };
  const placeholder = { id: 'placeholder', status: 'inbox', taskId: 'task' };
  const ready = { id: 'ready', status: 'inbox', remoteId: 9 };
  const docs = Object.freeze([upload, ready, placeholder]);
  assert.equal(reviewableCount(docs), 1);
  assert.equal(reviewableCount([upload, placeholder]), 0);
  assert.deepEqual(reviewQueue(docs, []), [ready, upload, placeholder]);
  assert.deepEqual(reviewQueue(docs, ['ready']), [upload, placeholder, ready]);
  assert.deepEqual(reviewQueue(docs, ['ready', 'upload']), [placeholder, ready, upload]);
});

test('recent documents use the upload date and stay independent of the review order', () => {
  const dated = { id: 'a', status: 'inbox', created: '2026-06-30' };
  const recentUpload = { id: 'b', status: 'inbox', created: '2026-02-01', addedAt: '2026-07-02' };
  const docs = Object.freeze([dated, recentUpload]);
  const recent = sortLibraryDocuments(docs, 'added-desc');
  assert.deepEqual(recent, [recentUpload, dated]);
  assert.deepEqual(reviewQueue(recent, ['b']), [dated, recentUpload]);
  assert.deepEqual(recent, [recentUpload, dated]);
});
