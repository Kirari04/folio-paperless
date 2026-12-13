/** Deferring a review must never change the order of the library or recent documents. */
export function reviewQueue<T extends { id: string }>(documents: readonly T[], deferredIds: readonly string[]): T[] {
  if (!deferredIds.length) return [...documents];
  const byId = new Map(documents.map((document) => [document.id, document]));
  const deferred: T[] = [];
  for (const id of deferredIds) {
    const document = byId.get(id);
    if (document) {
      deferred.push(document);
      byId.delete(id);
    }
  }
  return [...byId.values(), ...deferred];
}
