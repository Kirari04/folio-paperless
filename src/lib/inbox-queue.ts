import { isPendingDocument } from './document-routing.ts';

type InboxItem = { id: string; status: string; taskId?: string; remoteId?: number };

export function reviewableCount(documents: readonly InboxItem[]) {
  return documents.reduce((count, document) => isPendingDocument(document) ? count : count + 1, 0);
}

/** Deferring a review must never change the order of the library or recent documents. */
export function reviewQueue<T extends InboxItem>(documents: readonly T[], deferredIds: readonly string[]): T[] {
  const byId = new Map(documents.map((document) => [document.id, document]));
  const deferred: T[] = [];
  for (const id of deferredIds) {
    const document = byId.get(id);
    if (document) {
      deferred.push(document);
      byId.delete(id);
    }
  }
  // Newly arrived uploads should not block review. An explicit Later still
  // moves the current item behind everything, including processing uploads.
  const ready: T[] = [];
  const pending: T[] = [];
  for (const document of byId.values()) {
    (isPendingDocument(document) ? pending : ready).push(document);
  }
  return [...ready, ...pending, ...deferred];
}
