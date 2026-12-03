import type { ConnectionProfilePrefill } from './connection-link.ts';

export const MAX_STAGED_CONNECTION_LINK_REQUESTS = 4;

export type ConnectionLinkRequest = {
  /** Unique per accepted link, so opening the same link again is a new request. */
  id: string;
  prefill: ConnectionProfilePrefill;
};

/**
 * One-shot hand-off of a validated connect prefill from the routing gateway to
 * Settings. Navigation carries only the opaque id; the structured prefill never
 * round-trips through a URL, so there is no re-parse that could disagree with
 * the original validation or exceed the external URL length cap. Settings
 * latches a request the first time it sees its id (`peek` during render) and
 * consumes it after commit (`take`), which is what makes the hand-off
 * one-shot: a re-render, a remount, a later visit to Settings, or a forged
 * navigation parameter cannot reopen the form. Ids are never reused.
 */
export class ConnectionLinkRequestInbox {
  private readonly entries = new Map<string, ConnectionProfilePrefill>();
  private readonly capacity: number;
  private nextId = 1;

  constructor(capacity = MAX_STAGED_CONNECTION_LINK_REQUESTS) {
    if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 16) {
      throw new Error('Connection link request capacity must be between 1 and 16.');
    }
    this.capacity = capacity;
  }

  stage(prefill: ConnectionProfilePrefill): string {
    const id = `connect-${this.nextId++}`;
    this.entries.set(id, prefill);
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    return id;
  }

  /** Reads a staged request without consuming it (safe during render). */
  peek(id: unknown): ConnectionLinkRequest | null {
    if (typeof id !== 'string') return null;
    const prefill = this.entries.get(id);
    return prefill ? { id, prefill } : null;
  }

  take(id: unknown): ConnectionLinkRequest | null {
    if (typeof id !== 'string') return null;
    const prefill = this.entries.get(id);
    if (!prefill) return null;
    this.entries.delete(id);
    return { id, prefill };
  }

  size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}

/** Process-wide inbox shared by the routing gateway and Settings. */
export const connectionLinkRequests = new ConnectionLinkRequestInbox();
