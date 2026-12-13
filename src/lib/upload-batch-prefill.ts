import type { PaperlessCatalog, PaperlessOption } from '../types/document.ts';
import type { PersistentTask, UploadMetadataDraft } from '../types/tasks.ts';

export const UPLOAD_BATCH_PREFILL_TTL_MS = 60 * 60 * 1_000;

// Only these classification fields are safe to offer across documents.
export type UploadBatchPrefill = Partial<Pick<UploadMetadataDraft, 'correspondent' | 'documentType' | 'tags'>>;

function currentOption(previous: PaperlessOption, options: PaperlessOption[]) {
  return previous.remoteId != null && previous.remoteId > 0
    ? options.find(option => option.remoteId === previous.remoteId && option.id === previous.id)
    : undefined;
}

/** Use the latest completed upload, even when it has no reusable fields.
 * Never fall through to an older document or a different connection. */
export function previousUploadDetails(
  tasks: readonly PersistentTask[],
  profileId: string,
  sessionStart: number,
  now = Date.now(),
) {
  let latest: PersistentTask | undefined;
  let completed = -Infinity;
  for (const task of tasks) {
    if (task.profileId !== profileId || task.kind !== 'upload' || task.stage !== 'ready' || !task.completedAt) continue;
    const time = Date.parse(task.completedAt);
    if (time >= sessionStart && time <= now && time > completed) {
      latest = task;
      completed = time;
    }
  }
  const expiresAt = completed + UPLOAD_BATCH_PREFILL_TTL_MS;
  if (!latest?.metadata || expiresAt <= now) return null;
  return { metadata: latest.metadata, expiresAt };
}

export function availableUploadDetails(
  previous: UploadMetadataDraft,
  draft: UploadMetadataDraft,
  catalog: PaperlessCatalog,
): UploadBatchPrefill {
  const details: UploadBatchPrefill = {};
  if (draft.correspondent.state === 'unset' && previous.correspondent.state === 'value') {
    const value = currentOption(previous.correspondent.value, catalog.correspondents);
    if (value) details.correspondent = { state: 'value', value };
  }
  if (draft.documentType.state === 'unset' && previous.documentType.state === 'value') {
    const value = currentOption(previous.documentType.value, catalog.documentTypes);
    if (value) details.documentType = { state: 'value', value };
  }
  if (draft.tags.state === 'unset' && previous.tags.state === 'value') {
    const value = previous.tags.value
      .map(tag => currentOption(tag, catalog.tags))
      .filter((tag): tag is PaperlessOption => !!tag);
    if (value.length) details.tags = { state: 'value', value };
  }
  return details;
}

/** Draft updates replace the edited field. Only undo fields still owned by this action. */
export function undoUploadDetails(draft: UploadMetadataDraft, applied: UploadBatchPrefill) {
  const next = { ...draft };
  for (const key of ['correspondent', 'documentType', 'tags'] as const) {
    if (applied[key] && draft[key] === applied[key]) next[key] = { state: 'unset' };
  }
  return next;
}
