/**
 * Realtime change feed.
 *
 * Replaces Firestore's onSnapshot. Every document write publishes a change to
 * connected WebSocket clients, which lets the browser keep its existing
 * "subscribe and re-render" model without polling.
 */

import type { WebSocket, WebSocketServer } from 'ws';

export interface ChangeEvent {
  type: 'doc:change';
  collection: string;
  id: string;
  /** null means the document was deleted. */
  data: Record<string, unknown> | null;
  atMs: number;
}

type Subscriber = { socket: WebSocket; collections: Set<string> };

export class ChangeFeed {
  private subscribers = new Set<Subscriber>();

  subscribe(socket: WebSocket, collections: string[]): void {
    this.subscribers.add({ socket, collections: new Set(collections) });
  }

  unsubscribe(socket: WebSocket): void {
    for (const sub of this.subscribers) {
      if (sub.socket === socket) this.subscribers.delete(sub);
    }
  }

  publish(collection: string, id: string, data: Record<string, unknown> | null): void {
    const event: ChangeEvent = {
      type: 'doc:change',
      collection,
      id,
      data,
      atMs: Date.now(),
    };
    const payload = JSON.stringify(event);
    for (const sub of this.subscribers) {
      if (sub.socket.readyState !== 1) continue;
      if (sub.collections.size > 0 && !sub.collections.has(collection)) continue;
      try {
        sub.socket.send(payload);
      } catch {
        // A dead socket is cleaned up by its own close handler.
      }
    }
  }

  attach(wss: WebSocketServer): void {
    wss.on('connection', (socket) => {
      socket.on('message', (raw) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(raw)) as Record<string, unknown>;
        } catch {
          return;
        }
        if (msg.type === 'subscribe' && Array.isArray(msg.collections)) {
          const collections = msg.collections.filter(
            (c): c is string => typeof c === 'string' && c.length > 0 && c.length < 64,
          );
          this.subscribe(socket, collections);
          socket.send(JSON.stringify({ type: 'subscribed', collections }));
        }
      });
      socket.on('close', () => this.unsubscribe(socket));
    });
  }
}
