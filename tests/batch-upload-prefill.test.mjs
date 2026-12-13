import assert from 'node:assert/strict';
import test from 'node:test';

import {
  UPLOAD_BATCH_PREFILL_TTL_MS,
  availableUploadDetails,
  previousUploadDetails,
  undoUploadDetails,
} from '../src/lib/upload-batch-prefill.ts';
import { defaultUploadMetadataDraft } from '../src/types/tasks.ts';

const now = Date.parse('2026-01-01T12:00:00Z');
const entry = (id) => ({ id: String(id), remoteId: id, name: 'Option ' + id });
const value = value => ({ state: 'value', value });
const catalog = { correspondents: [entry(1)], documentTypes: [entry(2)], tags: [entry(3)] };
const previous = {
  ...defaultUploadMetadataDraft('Private title'),
  correspondent: value(entry(1)),
  documentType: value(entry(2)),
  tags: value([entry(3), entry(4)]),
  owner: value(entry(5)),
  storagePath: value(entry(6)),
  workflow: value(entry(7)),
  created: value('2020-01-01'),
  archiveSerialNumber: value(123),
  customFields: [{ fieldId: 'private', value: value('private') }],
};
const ready = {
  profileId: 'a', kind: 'upload', stage: 'ready', metadata: previous,
  completedAt: new Date(now - 500).toISOString(),
};

test('only completed uploads from this profile and session qualify', () => {
  for (const change of [
    { profileId: 'b' }, { kind: 'download' }, { stage: 'queued' }, { stage: 'canceled' },
    { stage: 'failed' }, { stage: 'preparing' }, { stage: 'processing' },
    { completedAt: 'invalid' }, { completedAt: new Date(now + 1).toISOString() },
  ]) {
    assert.equal(previousUploadDetails([{ ...ready, ...change }], 'a', 0, now), null);
  }
  assert.equal(previousUploadDetails([ready], 'a', now, now), null);
  const expiresAt = now - 500 + UPLOAD_BATCH_PREFILL_TTL_MS;
  assert.equal(previousUploadDetails([ready], 'a', 0, expiresAt - 1).metadata, previous);
  assert.equal(previousUploadDetails([ready], 'a', 0, expiresAt), null);
});

test('latest completion wins independent of order, without reviving stale values', () => {
  const latest = { ...ready, completedAt: new Date(now).toISOString(), metadata: defaultUploadMetadataDraft() };
  for (const tasks of [[latest, ready], [ready, latest]]) {
    assert.equal(previousUploadDetails(tasks, 'a', 0, now).metadata, latest.metadata);
  }
  assert.equal(previousUploadDetails([ready, { ...latest, metadata: undefined }], 'a', 0, now), null);
  assert.equal(previousUploadDetails([ready, { ...latest, stage: 'failed' }], 'a', 0, now).metadata, previous);
});

test('only current classifications copy, using live labels and no stale references', () => {
  const draft = defaultUploadMetadataDraft('New file');
  const renamed = { ...entry(1), name: 'Renamed' };
  const fields = availableUploadDetails(previous, draft, { ...catalog, correspondents: [renamed] });
  assert.deepEqual(fields, {
    correspondent: value(renamed), documentType: value(entry(2)), tags: value([entry(3)]),
  });
  assert.deepEqual(availableUploadDetails(previous, draft, {
    correspondents: [], documentTypes: [], tags: [],
  }), {});
  assert.deepEqual(draft, defaultUploadMetadataDraft('New file'));
});

test('preset values and explicit clears win, and undo retains subsequent edits', () => {
  const draft = { ...defaultUploadMetadataDraft('New file'), tags: value([entry(9)]), documentType: { state: 'clear' } };
  const fields = availableUploadDetails(previous, draft, catalog);
  assert.deepEqual(fields, { correspondent: value(entry(1)) });
  const applied = { ...draft, ...fields };
  assert.deepEqual(undoUploadDetails(applied, fields), draft);
  const edited = { ...applied, correspondent: value(entry(11)), title: value('Edited') };
  assert.deepEqual(undoUploadDetails(edited, fields), edited);
});
