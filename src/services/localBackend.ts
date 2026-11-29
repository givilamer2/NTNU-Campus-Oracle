/**
 * Client SDK for the local campus backend.
 *
 * This replaces the Firebase SDK. It exposes the same shape the sync hook
 * already uses (documents, queries, live subscriptions, auth state) so the
 * game logic did not have to be rewritten around a different data model.
 *
 * Auth: a session token is kept in localStorage and sent as a Bearer header.
 * Google sign-in, when configured, is a plain OAuth redirect handled by the
 * server; the browser only ever sees a single-use code.
 */

export interface LocalUser {
  uid: string;
  email: string;
  username: string | null;
  displayName: string;
  provider: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

export interface LocalDoc<T = Record<string, unknown>> {
  id: string;
  data: T;
}

export interface DocFilter {
  field: string;
  op: '==' | '!=' | '>' | '>=' | '<' | '<=';
  value: string | number | boolean;
}

export interface DocQuery {
  collection: string;
  filters?: DocFilter[];
  limit?: number;
}

export class BackendError extends Error {
  code: string;
  status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const TOKEN_KEY = 'campus.session.token';
const AUTH_CODE_PARAM = 'authCode';
const AUTH_ERROR_PARAM = 'authError';

type AuthListener = (user: LocalUser | null) => void;
type DocListener = (docs: LocalDoc[]) => void;

interface Subscription {
  query: DocQuery;
  listener: DocListener;
  lastSerialized: string;
}

function readStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Private browsing can block storage; the session then lasts for this tab only.
  }
}

class LocalBackend {
  private token: string | null = readStoredToken();
  private user: LocalUser | null = null;
  private authListeners = new Set<AuthListener>();
  private subscriptions = new Set<Subscription>();
  private socket: WebSocket | null = null;
  private reconnectTimer = 0;
  private authReady = false;
  private readyPromise: Promise<void> | null = null;

  // ------------------------------------------------------------------ transport

  private async request<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (this.token) headers.set('Authorization', `Bearer ${this.token}`);

    const res = await fetch(path, { ...init, headers });
    const text = await res.text();
    const payload = text ? (JSON.parse(text) as unknown) : null;

    if (!res.ok) {
      const err = (payload as { error?: { code?: string; message?: string } } | null)?.error;
      throw new BackendError(
        res.status,
        err?.code || 'request-failed',
        err?.message || `Request failed (${res.status})`,
      );
    }
    return payload as T;
  }

  // ----------------------------------------------------------------------- auth

  /** Resolves once the initial session check (and any OAuth callback) is done. */
  init(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = this.bootstrap();
    return this.readyPromise;
  }

  private async bootstrap(): Promise<void> {
    // Complete a Google OAuth round trip if the server redirected us back with a code.
    const params = new URLSearchParams(window.location.search);
    const code = params.get(AUTH_CODE_PARAM);
    const authError = params.get(AUTH_ERROR_PARAM);

    if (code) {
      try {
        const result = await this.request<{ token: string; user: LocalUser }>(
          '/api/auth/google/exchange',
          { method: 'POST', body: JSON.stringify({ code }) },
        );
        this.setSession(result.token, result.user);
      } catch (err) {
        this.lastAuthError = err instanceof Error ? err.message : 'Google sign-in failed.';
      }
      this.stripAuthParams();
    } else if (authError) {
      this.lastAuthError = authError;
      this.stripAuthParams();
    }

    if (this.token) {
      try {
        const me = await this.request<{ user: LocalUser | null }>('/api/auth/me');
        this.user = me.user;
        if (!me.user) {
          this.token = null;
          writeStoredToken(null);
        }
      } catch {
        // Offline: keep the token and retry on the next request.
      }
    }

    this.authReady = true;
    this.emitAuth();
    this.connectSocket();
  }

  private stripAuthParams(): void {
    const url = new URL(window.location.href);
    url.searchParams.delete(AUTH_CODE_PARAM);
    url.searchParams.delete(AUTH_ERROR_PARAM);
    window.history.replaceState({}, '', url.toString());
  }

  lastAuthError: string | null = null;

  private setSession(token: string, user: LocalUser): void {
    this.token = token;
    this.user = user;
    writeStoredToken(token);
    this.emitAuth();
  }

  private emitAuth(): void {
    for (const listener of this.authListeners) listener(this.user);
  }

  onAuthStateChanged(listener: AuthListener): () => void {
    this.authListeners.add(listener);
    if (this.authReady) listener(this.user);
    return () => this.authListeners.delete(listener);
  }

  get currentUser(): LocalUser | null {
    return this.user;
  }

  get isAuthReady(): boolean {
    return this.authReady;
  }

  async signUp(input: {
    email: string;
    password: string;
    username?: string;
    displayName?: string;
  }): Promise<LocalUser> {
    const result = await this.request<{ token: string; user: LocalUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    this.setSession(result.token, result.user);
    return result.user;
  }

  async signIn(identifier: string, password: string): Promise<LocalUser> {
    const result = await this.request<{ token: string; user: LocalUser }>('/api/auth/signin', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
    this.setSession(result.token, result.user);
    return result.user;
  }

  async signOut(): Promise<void> {
    try {
      await this.request('/api/auth/signout', { method: 'POST' });
    } catch {
      // Signing out locally is what matters.
    }
    this.token = null;
    this.user = null;
    writeStoredToken(null);
    this.emitAuth();
  }

  async requestPasswordReset(email: string): Promise<void> {
    await this.request('/api/auth/reset', { method: 'POST', body: JSON.stringify({ email }) });
  }

  /** Full-page redirect to Google. Returns false when the server has no OAuth configured. */
  async startGoogleSignIn(): Promise<boolean> {
    try {
      const providers = await this.request<{ google: boolean }>('/api/auth/providers');
      if (!providers.google) return false;
    } catch {
      return false;
    }
    window.location.href = '/api/auth/google/start';
    return true;
  }

  // ------------------------------------------------------------------ documents

  async getDoc<T = Record<string, unknown>>(
    collection: string,
    id: string,
  ): Promise<LocalDoc<T> | null> {
    try {
      const res = await this.request<{ doc: LocalDoc<T> }>(
        `/api/docs/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`,
      );
      return res.doc;
    } catch (err) {
      if (err instanceof BackendError && err.status === 404) return null;
      throw err;
    }
  }

  async setDoc(collection: string, id: string, data: Record<string, unknown>): Promise<void> {
    await this.request(`/api/docs/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ data }),
    });
  }

  async updateDoc(collection: string, id: string, patch: Record<string, unknown>): Promise<void> {
    await this.request(`/api/docs/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  async deleteDoc(collection: string, id: string): Promise<void> {
    await this.request(`/api/docs/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  async queryDocs<T = Record<string, unknown>>(query: DocQuery): Promise<LocalDoc<T>[]> {
    const params = new URLSearchParams();
    if (query.filters?.length) {
      params.set(
        'filter',
        query.filters.map((f) => `${f.field}:${f.op}:${String(f.value)}`).join(','),
      );
    }
    if (query.limit) params.set('limit', String(query.limit));
    const suffix = params.toString() ? `?${params.toString()}` : '';
    const res = await this.request<{ docs: LocalDoc<T>[] }>(
      `/api/docs/${encodeURIComponent(query.collection)}${suffix}`,
    );
    return res.docs;
  }

  // ------------------------------------------------------------------- realtime

  /**
   * Subscribes to a query. The callback fires immediately with current data and
   * again whenever a matching document changes, mirroring onSnapshot.
   */
  subscribe(query: DocQuery, listener: DocListener): () => void {
    const sub: Subscription = { query, listener, lastSerialized: '' };
    this.subscriptions.add(sub);
    void this.refreshSubscription(sub);
    return () => {
      this.subscriptions.delete(sub);
    };
  }

  private async refreshSubscription(sub: Subscription): Promise<void> {
    try {
      const docs = await this.queryDocs(sub.query);
      const serialized = JSON.stringify(docs);
      if (serialized === sub.lastSerialized) return;
      sub.lastSerialized = serialized;
      if (this.subscriptions.has(sub)) sub.listener(docs);
    } catch {
      // Transient failures are retried on the next change notification.
    }
  }

  private connectSocket(): void {
    if (typeof window === 'undefined') return;
    if (this.socket && this.socket.readyState <= WebSocket.OPEN) return;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let socket: WebSocket;
    try {
      socket = new WebSocket(`${proto}//${window.location.host}/ws`);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      const collections = Array.from(
        new Set(Array.from(this.subscriptions).map((s) => s.query.collection)),
      );
      if (collections.length > 0) {
        socket.send(JSON.stringify({ type: 'subscribe', collections }));
      }
    };

    socket.onmessage = (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }
      if (msg.type !== 'doc:change') return;
      const collection = String(msg.collection ?? '');
      for (const sub of this.subscriptions) {
        if (sub.query.collection === collection) void this.refreshSubscription(sub);
      }
    };

    socket.onclose = () => {
      if (this.socket === socket) this.socket = null;
      this.scheduleReconnect();
    };
    socket.onerror = () => {
      // onclose handles the retry.
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = 0;
      this.connectSocket();
    }, 3000);
  }

  /** Raw socket access for the high-frequency player movement relay. */
  get rawSocket(): WebSocket | null {
    return this.socket;
  }
}

export const backend = new LocalBackend();

/** Admin email used by the UI to show admin affordances. */
export const ADMIN_EMAIL = 'givilamer2@gmail.com';

export function isRootAdminEmail(email: string | null | undefined, verified = false): boolean {
  return Boolean(email && email.toLowerCase() === ADMIN_EMAIL && verified);
}
