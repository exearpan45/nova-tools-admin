import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { getDb, isSupabaseServerConfigured, recordAuditLog } from './db.ts';
import type { OwnerCredentialRecord } from './db.ts';

export interface AuthenticatedOwner {
  email: string;
  name: string;
  authMode: 'supabase' | 'env_passcode' | 'local_claim';
  expiresAt: number;
}

declare global {
  namespace Express {
    interface Request {
      owner?: AuthenticatedOwner;
    }
  }
}

let ephemeralRandomSecret: string | null = null;

function getSessionSecret(): string {
  const explicit = process.env.ADMIN_SESSION_SECRET?.trim();
  if (explicit) return explicit;

  // In serverless deployments (e.g., Vercel), derive a consistent signing key from
  // existing high-entropy server secrets so multi-instance requests validate each other.
  const entropyMaterial = [
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
    process.env.ADMIN_PASSCODE?.trim(),
    process.env.GITHUB_TOKEN?.trim(),
    process.env.RESEND_API_KEY?.trim(),
  ]
    .filter(Boolean)
    .join(':');

  if (entropyMaterial) {
    return crypto
      .createHmac('sha256', 'nova-control-center-session-derivation-v1')
      .update(entropyMaterial)
      .digest('hex');
  }

  if (!ephemeralRandomSecret) {
    ephemeralRandomSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralRandomSecret;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// Rate limiting for login/claim endpoints: max 10 attempts per 15 min per IP
const authAttempts = new Map<string, number[]>();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_ATTEMPTS = 12;

export function getOwnerEmail(): string {
  return (process.env.ADMIN_OWNER_EMAIL || 'exe.arpan45@gmail.com').trim().toLowerCase();
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded || req.ip || 'unknown';
  return String(raw).split(',')[0].trim().slice(0, 80);
}

export function isAuthRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (authAttempts.get(ip) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_ATTEMPTS) {
    authAttempts.set(ip, recent);
    return true;
  }
  recent.push(now);
  authAttempts.set(ip, recent);
  return false;
}

export function clearAuthRateLimitForTests(): void {
  authAttempts.clear();
}

function signSessionToken(payload: AuthenticatedOwner): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): AuthenticatedOwner | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AuthenticatedOwner;
    if (!parsed.email || parsed.email.toLowerCase() !== getOwnerEmail()) return null;
    if (!parsed.expiresAt || Date.now() > parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function hashPassword(password: string, saltHex?: string): { hash: string; salt: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function getAuthStatus(): {
  supabaseConfigured: boolean;
  envPasscodeConfigured: boolean;
  sessionSecretConfigured: boolean;
  localOwnerClaimed: boolean;
  setupRequired: boolean;
  authMode: 'supabase' | 'env_passcode' | 'local_claim';
  ownerEmailHint: string;
} {
  const supabaseConfigured = isSupabaseServerConfigured();
  const envPasscodeConfigured = Boolean(process.env.ADMIN_PASSCODE?.trim());
  const sessionSecretConfigured = Boolean(process.env.ADMIN_SESSION_SECRET?.trim());
  const db = getDb();
  const claimed = db
    .prepare('SELECT email FROM admin_owner_credential WHERE email = ?')
    .get(getOwnerEmail()) as { email: string } | undefined;

  const authMode: 'supabase' | 'env_passcode' | 'local_claim' = supabaseConfigured
    ? 'supabase'
    : envPasscodeConfigured
      ? 'env_passcode'
      : 'local_claim';

  const setupRequired = !supabaseConfigured && !envPasscodeConfigured && !claimed;

  return {
    supabaseConfigured,
    envPasscodeConfigured,
    sessionSecretConfigured,
    localOwnerClaimed: Boolean(claimed),
    setupRequired,
    authMode,
    ownerEmailHint: getOwnerEmail(),
  };
}

export async function claimLocalOwner(email: string, password: string): Promise<{ token: string; owner: AuthenticatedOwner }> {
  const status = getAuthStatus();
  if (status.supabaseConfigured) {
    throw new Error('Supabase Auth is active; local owner claim is disabled.');
  }
  if (status.envPasscodeConfigured) {
    throw new Error('ADMIN_PASSCODE is configured; local owner claim is disabled.');
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail !== getOwnerEmail()) {
    throw new Error('Only the authorized NOVA Tools owner email can claim access.');
  }
  if (password.length < 10) {
    throw new Error('Choose a strong owner password of at least 10 characters.');
  }

  const db = getDb();
  const existing = db.prepare('SELECT email FROM admin_owner_credential WHERE email = ?').get(normalizedEmail);
  if (existing) {
    throw new Error('Owner credential has already been claimed. Please sign in.');
  }

  const { hash, salt } = hashPassword(password);
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO admin_owner_credential (email, password_hash, salt, claimed_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(normalizedEmail, hash, salt, now, now);

  const owner: AuthenticatedOwner = {
    email: normalizedEmail,
    name: 'Arpan Goswami',
    authMode: 'local_claim',
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  const token = signSessionToken(owner);

  recordAuditLog({
    actorId: normalizedEmail,
    action: 'auth.owner_claim',
    targetType: 'auth_session',
    targetId: normalizedEmail,
    result: 'success',
    metadata: { authMode: 'local_claim' },
  });

  return { token, owner };
}

export async function authenticateOwner(
  email: string,
  password: string
): Promise<{ ok: true; token: string; owner: AuthenticatedOwner } | { ok: false; status: number; error: string }> {
  const normalizedEmail = email.trim().toLowerCase();
  const ownerEmail = getOwnerEmail();

  if (!normalizedEmail || !password) {
    return { ok: false, status: 400, error: 'Email and password are required.' };
  }

  if (normalizedEmail !== ownerEmail) {
    recordAuditLog({
      actorId: normalizedEmail,
      action: 'auth.login_denied',
      targetType: 'auth_session',
      targetId: normalizedEmail,
      result: 'denied',
      metadata: { reason: 'non_owner_email' },
    });
    return { ok: false, status: 403, error: 'Unauthorized: account is not on the NOVA Control Center owner allowlist.' };
  }

  // 1. Supabase Auth when configured
  if (isSupabaseServerConfigured()) {
    const supabaseUrl = process.env.SUPABASE_URL!.trim().replace(/\/$/, '');
    const apiKey = (process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)!.trim();
    try {
      const resp = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          apikey: apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: normalizedEmail, password }),
      });

      if (!resp.ok) {
        recordAuditLog({
          actorId: normalizedEmail,
          action: 'auth.login_failed',
          targetType: 'auth_session',
          targetId: normalizedEmail,
          result: 'failed',
          metadata: { authMode: 'supabase', httpStatus: resp.status },
        });
        return { ok: false, status: 401, error: 'Invalid Supabase owner credentials.' };
      }

      const data = (await resp.json()) as {
        access_token?: string;
        user?: { email?: string; email_confirmed_at?: string | null; user_metadata?: { full_name?: string } };
      };

      if (!data.user?.email || data.user.email.toLowerCase() !== ownerEmail) {
        return { ok: false, status: 403, error: 'Authenticated Supabase user does not match owner allowlist.' };
      }

      const owner: AuthenticatedOwner = {
        email: normalizedEmail,
        name: data.user.user_metadata?.full_name || 'Arpan Goswami',
        authMode: 'supabase',
        expiresAt: Date.now() + SESSION_TTL_MS,
      };
      const token = signSessionToken(owner);

      recordAuditLog({
        actorId: normalizedEmail,
        action: 'auth.login',
        targetType: 'auth_session',
        targetId: normalizedEmail,
        result: 'success',
        metadata: { authMode: 'supabase' },
      });

      return { ok: true, token, owner };
    } catch {
      return { ok: false, status: 503, error: 'Unable to reach Supabase Auth service.' };
    }
  }

  // 2. Server-side ADMIN_PASSCODE override
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  if (envPasscode) {
    const passBuf = Buffer.from(password, 'utf8');
    const expectedBuf = Buffer.from(envPasscode, 'utf8');
    const valid = passBuf.length === expectedBuf.length && crypto.timingSafeEqual(passBuf, expectedBuf);
    if (!valid) {
      recordAuditLog({
        actorId: normalizedEmail,
        action: 'auth.login_failed',
        targetType: 'auth_session',
        targetId: normalizedEmail,
        result: 'failed',
        metadata: { authMode: 'env_passcode' },
      });
      return { ok: false, status: 401, error: 'Invalid owner credentials.' };
    }

    const owner: AuthenticatedOwner = {
      email: normalizedEmail,
      name: 'Arpan Goswami',
      authMode: 'env_passcode',
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    const token = signSessionToken(owner);
    recordAuditLog({
      actorId: normalizedEmail,
      action: 'auth.login',
      targetType: 'auth_session',
      targetId: normalizedEmail,
      result: 'success',
      metadata: { authMode: 'env_passcode' },
    });
    return { ok: true, token, owner };
  }

  // 3. Local claimed owner credential
  const db = getDb();
  const cred = db
    .prepare('SELECT email, password_hash, salt, claimed_at, updated_at FROM admin_owner_credential WHERE email = ?')
    .get(normalizedEmail) as OwnerCredentialRecord | undefined;

  if (!cred) {
    return { ok: false, status: 403, error: 'Owner password has not been claimed yet. Complete first-run setup first.' };
  }

  if (!verifyPassword(password, cred.password_hash, cred.salt)) {
    recordAuditLog({
      actorId: normalizedEmail,
      action: 'auth.login_failed',
      targetType: 'auth_session',
      targetId: normalizedEmail,
      result: 'failed',
      metadata: { authMode: 'local_claim' },
    });
    return { ok: false, status: 401, error: 'Invalid owner password.' };
  }

  const owner: AuthenticatedOwner = {
    email: normalizedEmail,
    name: 'Arpan Goswami',
    authMode: 'local_claim',
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  const token = signSessionToken(owner);
  recordAuditLog({
    actorId: normalizedEmail,
    action: 'auth.login',
    targetType: 'auth_session',
    targetId: normalizedEmail,
    result: 'success',
    metadata: { authMode: 'local_claim' },
  });
  return { ok: true, token, owner };
}

export async function verifyBearerToken(authHeader: string | undefined): Promise<AuthenticatedOwner | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  // Check signed server session token first
  const localOwner = verifySessionToken(token);
  if (localOwner) return localOwner;

  // If Supabase is configured, also accept a valid Supabase access JWT directly
  if (isSupabaseServerConfigured()) {
    try {
      const supabaseUrl = process.env.SUPABASE_URL!.trim().replace(/\/$/, '');
      const apiKey = (process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)!.trim();
      const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${token}`,
        },
      });
      if (!resp.ok) return null;
      const user = (await resp.json()) as { email?: string; user_metadata?: { full_name?: string } };
      if (!user.email || user.email.toLowerCase() !== getOwnerEmail()) return null;
      return {
        email: user.email.toLowerCase(),
        name: user.user_metadata?.full_name || 'Arpan Goswami',
        authMode: 'supabase',
        expiresAt: Date.now() + 60 * 60 * 1000,
      };
    } catch {
      return null;
    }
  }

  return null;
}

export async function requireOwner(req: Request, res: Response, next: NextFunction): Promise<void> {
  const owner = await verifyBearerToken(req.headers.authorization);
  if (!owner) {
    res.status(401).json({ error: 'Authentication required. Please sign in as the NOVA Tools owner.' });
    return;
  }
  if (owner.email.toLowerCase() !== getOwnerEmail()) {
    res.status(403).json({ error: 'Forbidden: account is not authorized for NOVA Control Center.' });
    return;
  }
  req.owner = owner;
  next();
}
