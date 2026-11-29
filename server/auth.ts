/**
 * Local authentication: email + password with scrypt, opaque session tokens,
 * and an optional Google OAuth code exchange.
 *
 * Google is only used to prove "this person owns this Google account". The
 * resulting identity, session, and all authorization live in our own database,
 * so nothing about the game depends on Firebase.
 */

import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { CampusDatabase, UserRow } from './db';
import { toPublicUser } from './db';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const OAUTH_CODE_TTL_MS = 2 * 60 * 1000; // 2 minutes
const SCRYPT_KEYLEN = 64;

export interface PublicUser {
  uid: string;
  email: string;
  username: string | null;
  displayName: string;
  provider: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

export class AuthError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
}

function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  const actual = Buffer.from(hashPassword(password, salt), 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254;
}

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
}

export function isValidUsername(username: string): boolean {
  return /^[a-z0-9_-]{3,32}$/.test(username);
}

export class AuthService {
  constructor(
    private db: CampusDatabase,
    private adminEmails: string[],
  ) {}

  private isAdminEmail(email: string): boolean {
    return this.adminEmails.includes(normalizeEmail(email));
  }

  private issueSession(uid: string): string {
    const token = randomBytes(32).toString('base64url');
    this.db.createSession(token, uid, SESSION_TTL_MS);
    return token;
  }

  private publicUser(row: UserRow): PublicUser {
    return toPublicUser(row);
  }

  signUp(input: {
    email: string;
    password: string;
    username?: string;
    displayName?: string;
  }): { token: string; user: PublicUser } {
    const email = normalizeEmail(input.email);
    if (!isValidEmail(email)) {
      throw new AuthError(400, 'invalid-email', 'Enter a valid email address.');
    }
    if (typeof input.password !== 'string' || input.password.length < 8) {
      throw new AuthError(400, 'weak-password', 'Passwords need at least 8 characters.');
    }
    if (input.password.length > 200) {
      throw new AuthError(400, 'weak-password', 'That password is too long.');
    }
    if (this.db.findUserByEmail(email)) {
      throw new AuthError(409, 'email-in-use', 'An account already exists for that email.');
    }

    let username: string | null = null;
    if (input.username) {
      username = normalizeUsername(input.username);
      if (!isValidUsername(username)) {
        throw new AuthError(
          400,
          'invalid-username',
          'Usernames are 3–32 letters, numbers, underscores, or dashes.',
        );
      }
      if (this.db.findUserByUsername(username)) {
        throw new AuthError(409, 'username-in-use', 'That username is taken.');
      }
    }

    const uid = randomUUID();
    const salt = randomBytes(16).toString('hex');
    this.db.createUser({
      uid,
      email,
      username,
      displayName: (input.displayName || username || email.split('@')[0]).slice(0, 48),
      passwordHash: hashPassword(input.password, salt),
      passwordSalt: salt,
      provider: 'password',
      emailVerified: false,
      isAdmin: this.isAdminEmail(email),
    });

    const row = this.db.findUserByUid(uid);
    if (!row) throw new AuthError(500, 'internal', 'Could not create the account.');
    return { token: this.issueSession(uid), user: this.publicUser(row) };
  }

  signIn(input: { identifier: string; password: string }): { token: string; user: PublicUser } {
    const raw = (input.identifier || '').trim();
    if (!raw) throw new AuthError(400, 'invalid-identifier', 'Enter your email or username.');

    const row = raw.includes('@')
      ? this.db.findUserByEmail(normalizeEmail(raw))
      : this.db.findUserByUsername(normalizeUsername(raw));

    // Same message for unknown account and wrong password so the endpoint cannot
    // be used to enumerate which emails have accounts.
    const invalid = new AuthError(401, 'invalid-credential', 'Incorrect email or password.');
    if (!row || !row.password_hash || !row.password_salt) throw invalid;
    if (!verifyPassword(input.password || '', row.password_salt, row.password_hash)) throw invalid;

    return { token: this.issueSession(row.uid), user: this.publicUser(row) };
  }

  /** Resolves a bearer token to a user, or null when it is missing/expired. */
  authenticate(token: string | null): PublicUser | null {
    if (!token) return null;
    const session = this.db.findSession(token);
    if (!session) return null;
    const row = this.db.findUserByUid(session.uid);
    if (!row) return null;
    return this.publicUser(row);
  }

  signOut(token: string | null): void {
    if (token) this.db.deleteSession(token);
  }

  /**
   * Creates or links an account from a verified Google profile, then returns a
   * short-lived single-use code. The browser exchanges that code for a session
   * token, so the token never travels through a URL.
   */
  signInWithGoogleProfile(profile: {
    email: string;
    emailVerified: boolean;
    displayName?: string;
    sub: string;
  }): string {
    const email = normalizeEmail(profile.email);
    if (!isValidEmail(email)) {
      throw new AuthError(400, 'invalid-email', 'Google did not return a usable email address.');
    }

    let row = this.db.findUserByEmail(email);
    if (!row) {
      const uid = randomUUID();
      this.db.createUser({
        uid,
        email,
        username: null,
        displayName: (profile.displayName || email.split('@')[0]).slice(0, 48),
        passwordHash: null,
        passwordSalt: null,
        provider: 'google',
        emailVerified: profile.emailVerified,
        isAdmin: this.isAdminEmail(email),
      });
      row = this.db.findUserByUid(uid);
    } else if (profile.emailVerified && row.email_verified === 0) {
      this.db.setEmailVerified(row.uid);
      row = this.db.findUserByUid(row.uid);
    }

    if (!row) throw new AuthError(500, 'internal', 'Could not create the account.');

    const code = randomBytes(24).toString('base64url');
    this.db.createOAuthCode(code, row.uid, OAUTH_CODE_TTL_MS);
    return code;
  }

  exchangeOAuthCode(code: string): { token: string; user: PublicUser } {
    const uid = this.db.consumeOAuthCode(code);
    if (!uid) {
      throw new AuthError(400, 'invalid-code', 'That sign-in link expired. Please try again.');
    }
    const row = this.db.findUserByUid(uid);
    if (!row) throw new AuthError(400, 'invalid-code', 'That sign-in link is no longer valid.');
    return { token: this.issueSession(uid), user: this.publicUser(row) };
  }

  /** Local stand-in for Firebase's password reset email. */
  resetPassword(email: string): void {
    const row = this.db.findUserByEmail(normalizeEmail(email));
    // Always succeed so the endpoint cannot be used to discover accounts.
    if (!row) return;
    this.db.deleteSessionsForUser(row.uid);
  }

  setAdmin(uid: string, isAdmin: boolean): void {
    this.db.setUserAdmin(uid, isAdmin);
  }
}

export function readBearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}
