import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { verifyBearerToken } from './auth.ts';
import { isSupabaseServerConfigured, supabaseServiceFetch } from './db.ts';

const KEY = 'ga4_oauth_credentials';
const COOKIE = 'nova_google_oauth_state';
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly';
const CALLBACK = 'https://nova-tools-admin.vercel.app/api/google/oauth/callback';
type Credential = { version: 1; iv: string; tag: string; ciphertext: string; connectedAt: string; connectedBy: string };
let accessCache: { token: string; expiresAt: number } | null = null;
let accessRefreshInFlight: Promise<string> | null = null;

function config() {
  return {
    id: process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() || '',
    secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() || '',
    key: process.env.GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY?.trim() || '',
    redirect: process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim() || CALLBACK,
  };
}
export function isGoogleOAuthConfigured(): boolean {
  const c = config();
  return Boolean(c.id && c.secret && /^[a-f0-9]{64}$/i.test(c.key) && isSupabaseServerConfigured());
}
function cryptoKey(): Buffer {
  const key = config().key;
  if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('Google OAuth encryption key must be 64 hexadecimal characters.');
  return Buffer.from(key, 'hex');
}
function encrypt(token: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', cryptoKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') };
}
function decrypt(record: Credential): string {
  const decipher = crypto.createDecipheriv('aes-256-gcm', cryptoKey(), Buffer.from(record.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(record.ciphertext, 'base64')), decipher.final()]).toString('utf8');
}
async function readCredential(): Promise<Credential | null> {
  if (!isSupabaseServerConfigured()) return null;
  const r = await supabaseServiceFetch(`/rest/v1/admin_settings?key=eq.${KEY}&select=value&limit=1`);
  if (!r.ok) throw new Error(`Supabase credential lookup failed (HTTP ${r.status}).`);
  const rows = await r.json() as Array<{ value?: Credential }>;
  const v = rows[0]?.value;
  return v?.version === 1 && v.iv && v.tag && v.ciphertext ? v : null;
}
async function writeCredential(value: Credential): Promise<void> {
  const r = await supabaseServiceFetch('/rest/v1/admin_settings?on_conflict=key', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal', 'Content-Type': 'application/json' },
    body: JSON.stringify([{ key: KEY, value, is_public: false, updated_by: value.connectedBy, updated_at: new Date().toISOString() }]),
  });
  if (!r.ok) throw new Error(`Supabase could not store encrypted Google credentials (HTTP ${r.status}).`);
}
function cookie(req: Request): string {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return '';
}
function setCookie(res: Response, value: string, clear = false) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(value)}; Path=/api/google/oauth; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : 600}${secure}`);
}
function redirect(res: Response, result: string, reason?: string) {
  const url = new URL('/', config().redirect);
  url.searchParams.set('google_oauth', result);
  if (reason) url.searchParams.set('reason', reason.slice(0, 100));
  res.redirect(303, url.toString());
}
export async function getGoogleOAuthConnectionStatus() {
  if (!isGoogleOAuthConfigured()) return { configured: false, connected: false, connectedAt: null, error: 'OAuth client, encryption key, and Supabase must be configured.' };
  try {
    const v = await readCredential();
    return { configured: true, connected: Boolean(v), connectedAt: v?.connectedAt || null, error: null };
  } catch (e) {
    return { configured: true, connected: false, connectedAt: null, error: e instanceof Error ? e.message : 'Credential lookup failed.' };
  }
}
async function refreshGoogleOAuthAccessToken(): Promise<string> {
  if (!isGoogleOAuthConfigured()) throw new Error('Google OAuth or Supabase configuration is incomplete.');
  if (accessCache && accessCache.expiresAt > Date.now() + 60000) return accessCache.token;
  const stored = await readCredential();
  if (!stored) throw new Error('Google Analytics is not connected. Use Connect Google Analytics in Integration Center.');
  const c = config();
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, refresh_token: decrypt(stored), grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(10000),
  });
  const data = await r.json() as { access_token?: string; expires_in?: number; error?: string };
  if (!r.ok || !data.access_token) { accessCache = null; throw new Error(`Google refresh failed (${r.status}): ${data.error || 'authorization unavailable'}`); }
  accessCache = { token: data.access_token, expiresAt: Date.now() + Math.max(60, data.expires_in || 3600) * 1000 };
  return data.access_token;
}

export async function getGoogleOAuthAccessToken(): Promise<string> {
  if (accessCache && accessCache.expiresAt > Date.now() + 60000) return accessCache.token;
  if (accessRefreshInFlight) return accessRefreshInFlight;
  accessRefreshInFlight = refreshGoogleOAuthAccessToken().finally(() => { accessRefreshInFlight = null; });
  return accessRefreshInFlight;
}

export function createGoogleOAuthRouter(): Router {
  const router = Router();
  router.get('/status', async (req: Request, res: Response) => {
    if (!await verifyBearerToken(req.headers.authorization)) { res.status(401).json({ error: 'Owner authentication required.' }); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.json(await getGoogleOAuthConnectionStatus());
  });
  router.post('/start', async (req: Request, res: Response) => {
    const owner = await verifyBearerToken(req.headers.authorization);
    if (!owner) { res.status(401).json({ error: 'Owner authentication required.' }); return; }
    const c = config();
    if (!isGoogleOAuthConfigured()) { res.status(503).json({ error: 'Check OAuth client ID/secret, encryption key, and Supabase connection.' }); return; }
    if (req.headers.origin && req.headers.origin !== new URL(c.redirect).origin) { res.status(403).json({ error: 'Request origin rejected.' }); return; }
    const state = crypto.randomBytes(32).toString('base64url');
    setCookie(res, state + '.' + Buffer.from(owner.email).toString('base64url'));
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: c.id, redirect_uri: c.redirect, response_type: 'code', scope: SCOPE,
      access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state,
    }).toString();
    res.json({ authorizationUrl: url.toString() });
  });
  router.get('/callback', async (req: Request, res: Response) => {
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const saved = cookie(req);
    setCookie(res, '', true);
    if (!state || !saved.startsWith(state + '.')) { redirect(res, 'error', 'state_validation_failed'); return; }
    const email = Buffer.from(saved.slice(state.length + 1), 'base64url').toString('utf8').toLowerCase();
    if (email !== (process.env.ADMIN_OWNER_EMAIL || 'exe.arpan45@gmail.com').trim().toLowerCase()) { redirect(res, 'error', 'owner_validation_failed'); return; }
    if (typeof req.query.error === 'string') { redirect(res, 'error', 'consent_not_completed'); return; }
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!code || !isGoogleOAuthConfigured()) { redirect(res, 'error', 'oauth_configuration_or_code_missing'); return; }
    try {
      const c = config();
      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: c.id, client_secret: c.secret, redirect_uri: c.redirect, grant_type: 'authorization_code' }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await r.json() as { refresh_token?: string; error?: string };
      if (!r.ok) throw new Error(data.error || 'Google authorization code exchange failed.');
      if (!data.refresh_token) throw new Error('Google did not return offline access. Retry and approve access.');
      await writeCredential({ version: 1, ...encrypt(data.refresh_token), connectedAt: new Date().toISOString(), connectedBy: email });
      accessCache = null;
      redirect(res, 'connected');
    } catch (e) {
      redirect(res, 'error', e instanceof Error ? e.message : 'token_exchange_failed');
    }
  });
  return router;
}
