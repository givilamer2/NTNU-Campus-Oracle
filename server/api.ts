/**
 * REST API mirroring the Firestore operations the client used to perform.
 *
 * Authorization is enforced here, server-side, using the session token. The
 * client can no longer claim an ownerUid or an admin flag.
 */

import type { Express, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { CampusDatabase, QueryFilter } from './db';
import { AuthError, AuthService, readBearerToken } from './auth';
import type { ChangeFeed } from './realtime';

/** Collections the client may read and write through the generic document API. */
const WRITABLE_COLLECTIONS = new Set([
  'campus_builds',
  'campus_chats',
  'campus_friendships',
  'campus_inbox',
  'campus_notes',
  'campus_players',
  'campus_stories',
  'campus_worlds',
]);

/** Collections only an admin may write. */
const ADMIN_ONLY_COLLECTIONS = new Set(['campus_roles', 'campus_bans', 'campus_kicks']);

const READABLE_COLLECTIONS = new Set([...WRITABLE_COLLECTIONS, ...ADMIN_ONLY_COLLECTIONS]);

const MAX_BODY_BYTES = 96 * 1024;

function isValidId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function registerApi(
  app: Express,
  db: CampusDatabase,
  auth: AuthService,
  feed: ChangeFeed,
): void {
  const requireUser = (req: Request): NonNullable<ReturnType<AuthService['authenticate']>> => {
    const user = auth.authenticate(readBearerToken(req.headers.authorization));
    if (!user) throw new AuthError(401, 'unauthenticated', 'Sign in to continue.');
    return user;
  };

  const optionalUser = (req: Request) =>
    auth.authenticate(readBearerToken(req.headers.authorization));

  const handle =
    (fn: (req: Request, res: Response) => void | Promise<void>) =>
    async (req: Request, res: Response): Promise<void> => {
      try {
        await fn(req, res);
      } catch (err) {
        if (err instanceof AuthError) {
          res.status(err.status).json({ error: { code: err.code, message: err.message } });
          return;
        }
        const message = err instanceof Error ? err.message : 'Unexpected server error';
        res.status(500).json({ error: { code: 'internal', message } });
      }
    };

  // ------------------------------------------------------------------- health

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      transport: 'websocket',
      backend: 'local',
      livePlayers: 0,
      gemmaConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  // --------------------------------------------------------------------- auth

  app.post(
    '/api/auth/signup',
    handle((req, res) => {
      const body = asRecord(req.body);
      const result = auth.signUp({
        email: String(body.email ?? ''),
        password: String(body.password ?? ''),
        username: body.username ? String(body.username) : undefined,
        displayName: body.displayName ? String(body.displayName) : undefined,
      });
      res.status(201).json(result);
    }),
  );

  app.post(
    '/api/auth/signin',
    handle((req, res) => {
      const body = asRecord(req.body);
      const result = auth.signIn({
        identifier: String(body.identifier ?? body.email ?? ''),
        password: String(body.password ?? ''),
      });
      res.json(result);
    }),
  );

  app.post(
    '/api/auth/signout',
    handle((req, res) => {
      auth.signOut(readBearerToken(req.headers.authorization));
      res.json({ ok: true });
    }),
  );

  app.get(
    '/api/auth/me',
    handle((req, res) => {
      const user = optionalUser(req);
      res.json({ user });
    }),
  );

  app.post(
    '/api/auth/reset',
    handle((req, res) => {
      const body = asRecord(req.body);
      auth.resetPassword(String(body.email ?? ''));
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/auth/google/exchange',
    handle((req, res) => {
      const body = asRecord(req.body);
      const result = auth.exchangeOAuthCode(String(body.code ?? ''));
      res.json(result);
    }),
  );

  // ---------------------------------------------------------------- documents

  app.get(
    '/api/docs/:collection',
    handle((req, res) => {
      const { collection } = req.params;
      if (!READABLE_COLLECTIONS.has(collection)) {
        throw new AuthError(404, 'unknown-collection', 'Unknown collection.');
      }
      const user = optionalUser(req);
      if (ADMIN_ONLY_COLLECTIONS.has(collection) && !user?.isAdmin) {
        throw new AuthError(403, 'forbidden', 'Admins only.');
      }

      const filters: QueryFilter[] = [];
      const rawFilters = req.query.filter;
      if (typeof rawFilters === 'string' && rawFilters) {
        for (const part of rawFilters.split(',')) {
          const [field, op, ...rest] = part.split(':');
          const value = rest.join(':');
          if (!field || !op) continue;
          filters.push({
            field,
            op: op as QueryFilter['op'],
            value: value === 'true' ? true : value === 'false' ? false : value,
          });
        }
      }

      const limitRaw = Number(req.query.limit);
      const docs = db.queryDocs(collection, {
        filters,
        limit: Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 500) : undefined,
      });
      res.json({ docs });
    }),
  );

  app.get(
    '/api/docs/:collection/:id',
    handle((req, res) => {
      const { collection, id } = req.params;
      if (!READABLE_COLLECTIONS.has(collection) || !isValidId(id)) {
        throw new AuthError(404, 'not-found', 'Document not found.');
      }
      const user = optionalUser(req);
      if (ADMIN_ONLY_COLLECTIONS.has(collection) && !user?.isAdmin) {
        throw new AuthError(403, 'forbidden', 'Admins only.');
      }
      const doc = db.getDoc(collection, id);
      if (!doc) {
        res.status(404).json({ error: { code: 'not-found', message: 'Document not found.' } });
        return;
      }
      res.json({ doc });
    }),
  );

  app.put(
    '/api/docs/:collection/:id',
    handle((req, res) => {
      const { collection, id } = req.params;
      if (!isValidId(id)) throw new AuthError(400, 'invalid-id', 'Invalid document id.');
      if (!WRITABLE_COLLECTIONS.has(collection) && !ADMIN_ONLY_COLLECTIONS.has(collection)) {
        throw new AuthError(404, 'unknown-collection', 'Unknown collection.');
      }

      const user = requireUser(req);
      if (ADMIN_ONLY_COLLECTIONS.has(collection) && !user.isAdmin) {
        throw new AuthError(403, 'forbidden', 'Admins only.');
      }

      const body = asRecord(req.body);
      const data = asRecord(body.data);
      if (JSON.stringify(data).length > MAX_BODY_BYTES) {
        throw new AuthError(413, 'too-large', 'Document is too large.');
      }

      const existing = db.getDoc(collection, id);
      // Ownership is decided by the server, never by the payload.
      if (existing) {
        const owner = String(existing.data.ownerUid ?? '');
        if (owner && owner !== user.uid && !user.isAdmin) {
          throw new AuthError(403, 'forbidden', 'You do not own this document.');
        }
      }

      const now = Date.now();
      const merged: Record<string, unknown> = {
        ...(existing?.data ?? {}),
        ...data,
        ownerUid: existing ? (existing.data.ownerUid ?? user.uid) : user.uid,
        updatedMs: now,
      };
      if (!existing) merged.createdMs = now;

      db.setDoc(collection, id, merged);
      feed.publish(collection, id, merged);
      res.json({ doc: { id, data: merged } });
    }),
  );

  app.patch(
    '/api/docs/:collection/:id',
    handle((req, res) => {
      const { collection, id } = req.params;
      if (!isValidId(id)) throw new AuthError(400, 'invalid-id', 'Invalid document id.');
      if (!WRITABLE_COLLECTIONS.has(collection) && !ADMIN_ONLY_COLLECTIONS.has(collection)) {
        throw new AuthError(404, 'unknown-collection', 'Unknown collection.');
      }

      const user = requireUser(req);
      if (ADMIN_ONLY_COLLECTIONS.has(collection) && !user.isAdmin) {
        throw new AuthError(403, 'forbidden', 'Admins only.');
      }

      const existing = db.getDoc(collection, id);
      if (!existing) {
        res.status(404).json({ error: { code: 'not-found', message: 'Document not found.' } });
        return;
      }
      const owner = String(existing.data.ownerUid ?? '');
      if (owner && owner !== user.uid && !user.isAdmin) {
        throw new AuthError(403, 'forbidden', 'You do not own this document.');
      }

      const patch = asRecord(req.body);
      const merged = { ...existing.data, ...patch, updatedMs: Date.now() };
      db.setDoc(collection, id, merged);
      feed.publish(collection, id, merged);
      res.json({ doc: { id, data: merged } });
    }),
  );

  app.delete(
    '/api/docs/:collection/:id',
    handle((req, res) => {
      const { collection, id } = req.params;
      if (!isValidId(id)) throw new AuthError(400, 'invalid-id', 'Invalid document id.');
      if (!WRITABLE_COLLECTIONS.has(collection) && !ADMIN_ONLY_COLLECTIONS.has(collection)) {
        throw new AuthError(404, 'unknown-collection', 'Unknown collection.');
      }

      const user = requireUser(req);
      const existing = db.getDoc(collection, id);
      if (!existing) {
        res.json({ ok: true });
        return;
      }
      const owner = String(existing.data.ownerUid ?? '');
      if (!user.isAdmin && owner && owner !== user.uid) {
        throw new AuthError(403, 'forbidden', 'You do not own this document.');
      }

      db.deleteDoc(collection, id);
      feed.publish(collection, id, null);
      res.json({ ok: true });
    }),
  );

  // -------------------------------------------------------------------- admin

  app.post(
    '/api/admin/users/:uid/role',
    handle((req, res) => {
      const user = requireUser(req);
      if (!user.isAdmin) throw new AuthError(403, 'forbidden', 'Admins only.');
      const body = asRecord(req.body);
      auth.setAdmin(req.params.uid, Boolean(body.isAdmin));
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/purge-guests',
    handle((req, res) => {
      const user = requireUser(req);
      if (!user.isAdmin) throw new AuthError(403, 'forbidden', 'Admins only.');
      const players = db.queryDocs('campus_players');
      let removed = 0;
      for (const player of players) {
        const owner = String(player.data.ownerUid ?? '');
        if (!owner || owner === 'guest') {
          db.deleteDoc('campus_players', player.id);
          feed.publish('campus_players', player.id, null);
          removed += 1;
        }
      }
      res.json({ removed });
    }),
  );

  app.post(
    '/api/admin/clear-builds',
    handle((req, res) => {
      const user = requireUser(req);
      if (!user.isAdmin) throw new AuthError(403, 'forbidden', 'Admins only.');
      const builds = db.queryDocs('campus_builds');
      for (const build of builds) {
        db.deleteDoc('campus_builds', build.id);
        feed.publish('campus_builds', build.id, null);
      }
      res.json({ removed: builds.length });
    }),
  );

  // --------------------------------------------------------------- diagnostics

  app.get(
    '/api/admin/stats',
    handle((req, res) => {
      const user = requireUser(req);
      if (!user.isAdmin) throw new AuthError(403, 'forbidden', 'Admins only.');
      const counts: Record<string, number> = {};
      for (const collection of READABLE_COLLECTIONS) {
        counts[collection] = db.queryDocs(collection).length;
      }
      res.json({ counts, generatedId: randomUUID() });
    }),
  );
}
