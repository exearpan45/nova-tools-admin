import crypto from 'node:crypto';
import { getDb, isSupabaseServerConfigured, recordAuditLog, createNotification } from './db.ts';
import { getAuthStatus } from './auth.ts';
import { getGa4Config, parseGoogleServiceAccount } from './env.ts';
import { getGoogleOAuthAccessToken, getGoogleOAuthConnectionStatus, isGoogleOAuthConfigured } from './googleOAuth.ts';

export type IntegrationStatus =
  | 'connected'
  | 'partially_connected'
  | 'not_configured'
  | 'permission_denied'
  | 'temporarily_unavailable';

export interface IntegrationState {
  provider: 'supabase' | 'github' | 'vercel' | 'ga4' | 'gsc' | 'resend';
  label: string;
  optional: boolean;
  status: IntegrationStatus;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  availableOperations: string[];
  missingPermissions: string[];
  setupInstructions: string[];
}

function saveIntegrationRecord(state: IntegrationState): void {
  try {
  const db = getDb();
  const prev = db
    .prepare('SELECT last_success_at, last_sync_at FROM admin_integrations WHERE provider = ?')
    .get(state.provider) as { last_success_at: string | null; last_sync_at: string | null } | undefined;

  const lastSuccess = state.status === 'connected' ? state.lastCheckedAt : prev?.last_success_at || null;
  const lastSync = state.lastSyncAt || prev?.last_sync_at || null;

  db.prepare(
    `INSERT INTO admin_integrations (provider, status, last_checked_at, last_success_at, last_sync_at, last_error, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(provider) DO UPDATE SET
       status = excluded.status,
       last_checked_at = excluded.last_checked_at,
       last_success_at = COALESCE(excluded.last_success_at, admin_integrations.last_success_at),
       last_sync_at = COALESCE(excluded.last_sync_at, admin_integrations.last_sync_at),
       last_error = excluded.last_error,
       metadata = excluded.metadata`
  ).run(
    state.provider,
    state.status,
    state.lastCheckedAt,
    lastSuccess,
    lastSync,
    state.lastError,
    JSON.stringify({
      availableOperations: state.availableOperations,
      missingPermissions: state.missingPermissions,
    })
  );
  state.lastSuccessAt = lastSuccess;
  state.lastSyncAt = lastSync;
  } catch (error) {
    console.warn('[integrations] unable to persist health snapshot', error instanceof Error ? error.message : 'unknown');
  }
}

async function runIntegrationChecks(): Promise<IntegrationState[]> {
  const now = new Date().toISOString();
  const results: IntegrationState[] = [];

  // 1. Supabase
  if (isSupabaseServerConfigured()) {
    try {
      const url = process.env.SUPABASE_URL!.trim().replace(/\/$/, '');
      const key = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
      const resp = await fetch(`${url}/rest/v1/admin_settings?select=key&limit=1`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(5000),
      });
      const authStatus = getAuthStatus();
      const state: IntegrationState = {
        provider: 'supabase',
        label: 'Supabase PostgreSQL & Auth',
        optional: true,
        status: resp.ok ? 'connected' : resp.status === 404 ? 'partially_connected' : 'permission_denied',
        lastCheckedAt: now,
        lastSuccessAt: resp.ok ? now : null,
        lastSyncAt: resp.ok ? now : null,
        lastError: resp.ok
          ? null
          : resp.status === 404
            ? 'Supabase connected, but 001_nova_control_center.sql migration tables are not applied yet.'
            : `HTTP ${resp.status} from Supabase REST API`,
        availableOperations: resp.ok
          ? ['Owner Auth verification', 'Persistent admin tables', 'RLS enforcement', 'Ratings RPC queries']
          : ['Owner Auth verification'],
        missingPermissions: resp.ok ? [] : ['Apply supabase/migrations/001_nova_control_center.sql'],
        setupInstructions: [
          `Auth mode active: ${authStatus.authMode}`,
          'Run supabase/migrations/001_nova_control_center.sql in Supabase SQL Editor.',
        ],
      };
      saveIntegrationRecord(state);
      results.push(state);
    } catch (err) {
      const state: IntegrationState = {
        provider: 'supabase',
        label: 'Supabase PostgreSQL & Auth',
        optional: true,
        status: 'temporarily_unavailable',
        lastCheckedAt: now,
        lastSuccessAt: null,
        lastSyncAt: null,
        lastError: err instanceof Error ? err.message : 'Connection failed',
        availableOperations: [],
        missingPermissions: ['Network reachability to SUPABASE_URL'],
        setupInstructions: ['Verify SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in environment secrets.'],
      };
      saveIntegrationRecord(state);
      results.push(state);
    }
  } else {
    const state: IntegrationState = {
      provider: 'supabase',
      label: 'Supabase PostgreSQL & Auth',
      optional: true,
      status: 'not_configured',
      lastCheckedAt: now,
      lastSuccessAt: null,
      lastSyncAt: null,
      lastError: 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not configured. Using local SQLite preview store.',
      availableOperations: ['Local SQLite persistence (preview)', 'Public ratings endpoint read'],
      missingPermissions: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'],
      setupInstructions: [
        'Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to server environment secrets.',
        'Apply supabase/migrations/001_nova_control_center.sql on the NOVA Tools Supabase project.',
      ],
    };
    saveIntegrationRecord(state);
    results.push(state);
  }

  // 2. GitHub
  const owner = (process.env.NOVA_GITHUB_OWNER || 'exearpan45').trim();
  const repo = (process.env.NOVA_GITHUB_REPO || 'Nova-Tools').trim();
  const ghToken = process.env.GITHUB_TOKEN?.trim();
  try {
    const resp = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: {
        Accept: 'application/vnd.github.v3+json',
        'User-Agent': 'NOVA-Control-Center/2.0',
        ...(ghToken ? { Authorization: `Bearer ${ghToken}` } : {}),
      },
      signal: AbortSignal.timeout(5000),
    });
    const json = (resp.ok ? await resp.json() : null) as { permissions?: { push?: boolean } } | null;
    const hasPush = Boolean(ghToken && json?.permissions?.push);
    const state: IntegrationState = {
      provider: 'github',
      label: 'GitHub Repository (Nova-Tools)',
      optional: false,
      status: !resp.ok
        ? resp.status === 401 || resp.status === 403
          ? 'permission_denied'
          : 'temporarily_unavailable'
        : hasPush
          ? 'connected'
          : 'partially_connected',
      lastCheckedAt: now,
      lastSuccessAt: resp.ok ? now : null,
      lastSyncAt: resp.ok ? now : null,
      lastError: !resp.ok
        ? `GitHub API returned HTTP ${resp.status}`
        : hasPush
          ? null
          : 'Read-only access active via public repository. GITHUB_TOKEN with repo contents write access is required to commit tool or CMS edits.',
      availableOperations: resp.ok
        ? hasPush
          ? ['Read tool registry', 'Commit tool metadata edits', 'Create CMS publishing branches/PRs']
          : ['Read live tool registry', 'Read suites, guides, sitemap, robots.txt']
        : [],
      missingPermissions: hasPush ? [] : ['GITHUB_TOKEN with Contents: Read & Write on exearpan45/Nova-Tools'],
      setupInstructions: [
        'Create a fine-grained GitHub PAT scoped to exearpan45/Nova-Tools (Contents: Read & Write).',
        'Set GITHUB_TOKEN in server environment variables.',
      ],
    };
    saveIntegrationRecord(state);
    results.push(state);
  } catch (err) {
    const state: IntegrationState = {
      provider: 'github',
      label: 'GitHub Repository (Nova-Tools)',
      optional: false,
      status: 'temporarily_unavailable',
      lastCheckedAt: now,
      lastSuccessAt: null,
      lastSyncAt: null,
      lastError: err instanceof Error ? err.message : 'GitHub unreachable',
      availableOperations: [],
      missingPermissions: ['GitHub API connectivity'],
      setupInstructions: ['Verify outbound HTTPS access and GITHUB_TOKEN.'],
    };
    saveIntegrationRecord(state);
    results.push(state);
  }

  // 3. Vercel
  const vercelToken = process.env.VERCEL_TOKEN?.trim();
  const vercelProjectId = process.env.VERCEL_PROJECT_ID?.trim();
  if (vercelToken) {
    try {
      const teamQuery = process.env.VERCEL_TEAM_ID?.trim()
        ? `&teamId=${encodeURIComponent(process.env.VERCEL_TEAM_ID.trim())}`
        : '';
      const projQuery = vercelProjectId ? `&projectId=${encodeURIComponent(vercelProjectId)}` : '';
      const resp = await fetch(`https://api.vercel.com/v6/deployments?limit=1${projQuery}${teamQuery}`, {
        headers: { Authorization: `Bearer ${vercelToken}` },
        signal: AbortSignal.timeout(5000),
      });
      const state: IntegrationState = {
        provider: 'vercel',
        label: 'Vercel Deployment Pipeline',
        optional: true,
        status: resp.ok ? 'connected' : resp.status === 401 || resp.status === 403 ? 'permission_denied' : 'temporarily_unavailable',
        lastCheckedAt: now,
        lastSuccessAt: resp.ok ? now : null,
        lastSyncAt: resp.ok ? now : null,
        lastError: resp.ok ? null : `Vercel API returned HTTP ${resp.status}`,
        availableOperations: resp.ok ? ['Read deployment status', 'Track preview/production rollouts'] : [],
        missingPermissions: resp.ok ? [] : ['Valid VERCEL_TOKEN'],
        setupInstructions: ['Configure VERCEL_TOKEN and VERCEL_PROJECT_ID in server secrets.'],
      };
      saveIntegrationRecord(state);
      results.push(state);
    } catch (err) {
      const state: IntegrationState = {
        provider: 'vercel',
        label: 'Vercel Deployment Pipeline',
        optional: true,
        status: 'temporarily_unavailable',
        lastCheckedAt: now,
        lastSuccessAt: null,
        lastSyncAt: null,
        lastError: err instanceof Error ? err.message : 'Vercel API unreachable',
        availableOperations: [],
        missingPermissions: [],
        setupInstructions: ['Verify Vercel API connectivity.'],
      };
      saveIntegrationRecord(state);
      results.push(state);
    }
  } else {
    const state: IntegrationState = {
      provider: 'vercel',
      label: 'Vercel Deployment Pipeline',
      optional: true,
      status: 'not_configured',
      lastCheckedAt: now,
      lastSuccessAt: null,
      lastSyncAt: null,
      lastError: 'VERCEL_TOKEN is not configured. Public endpoint availability is still monitored via HTTPS.',
      availableOperations: ['Public HTTPS availability checks'],
      missingPermissions: ['VERCEL_TOKEN', 'VERCEL_PROJECT_ID'],
      setupInstructions: ['Create a Vercel API token and set VERCEL_TOKEN + VERCEL_PROJECT_ID in server secrets.'],
    };
    saveIntegrationRecord(state);
    results.push(state);
  }

  // 4. Google Analytics 4 (STRICTLY OPTIONAL)
  const ga4Config = getGa4Config();
  const oauthStatus = await getGoogleOAuthConnectionStatus();
  const ga4State: IntegrationState = ga4Config.enabled
    ? await verifyGoogleIntegration('ga4', 'Google Analytics 4 (G-X5PB7K7H9N)', [
        'https://www.googleapis.com/auth/analytics.readonly',
      ])
    : {
        provider: 'ga4',
        label: 'Google Analytics 4 (G-X5PB7K7H9N)',
        optional: true,
        status: ga4Config.serviceAccount.configured && !ga4Config.serviceAccount.valid ? 'permission_denied' : 'not_configured',
        lastCheckedAt: now,
        lastSuccessAt: null,
        lastSyncAt: null,
        lastError: ga4Config.message || 'Google Analytics not configured',
        availableOperations: ['Public site measurement ID G-X5PB7K7H9N'],
        missingPermissions: [
          ...(!ga4Config.propertyId ? ['GA4_PROPERTY_ID'] : []),
          ...(!ga4Config.serviceAccount.valid && !oauthStatus.configured ? ['Google OAuth client credentials, encryption key, and Supabase'] : []),
          ...(oauthStatus.configured && !oauthStatus.connected ? ['Connect Google Analytics in Integration Center'] : []),
        ],
        setupInstructions: [
          'Set GA4_PROPERTY_ID to the GA4 numeric property ID.',
          'Use Connect Google Analytics in Integration Center to authorize the Google account.',
          'Grant that Google account Viewer access to the GA4 property.',
        ],
      };
  saveIntegrationRecord(ga4State);
  results.push(ga4State);

  // 5. Google Search Console (STRICTLY OPTIONAL; Google OAuth or service account)
  const gscAccount = parseGoogleServiceAccount();
  const gscState: IntegrationState =
    (oauthStatus.connected || (gscAccount.configured && gscAccount.valid))
      ? await verifyGoogleIntegration('gsc', 'Google Search Console', [
          'https://www.googleapis.com/auth/webmasters.readonly',
        ])
      : {
          provider: 'gsc',
          label: 'Google Search Console',
          optional: true,
          status: gscAccount.configured && !gscAccount.valid ? 'permission_denied' : 'not_configured',
          lastCheckedAt: now,
          lastSuccessAt: null,
          lastSyncAt: null,
          lastError: oauthStatus.configured
            ? 'Reconnect Google Analytics to grant the additional Search Console read-only permission.'
            : (gscAccount.error || 'Google OAuth or service-account credentials are not configured.'),
          availableOperations: ['Search clicks & impressions', 'Top queries & pages', 'CTR & average position'],
          missingPermissions: oauthStatus.configured
            ? ['Reconnect Google OAuth and approve webmasters.readonly; ensure the Google account has access to the Search Console property.']
            : ['Google OAuth connection or GOOGLE_SERVICE_ACCOUNT_JSON'],
          setupInstructions: [
            'Use Connect Google Analytics in Integration Center and approve Search Console read-only access.',
            'Ensure the connected Google account is an owner or verified user of the GSC property.',
            'Set GSC_SITE_URL to the exact Search Console property URL when needed.',
          ],
        };
  saveIntegrationRecord(gscState);
  results.push(gscState);

  // 6. Resend
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const resendFromEmail = process.env.RESEND_FROM_EMAIL?.trim() || '';
  if (resendKey) {
    try {
      const resp = await fetch('https://api.resend.com/domains', {
        headers: { Authorization: `Bearer ${resendKey}` },
        signal: AbortSignal.timeout(5000),
      });
      const domainsJson = (resp.ok ? await resp.json() : null) as { data?: Array<{ name: string; status: string }> } | null;
      const verifiedDomains = domainsJson?.data?.filter((d) => d.status === 'verified') || [];
      const fromDomain = resendFromEmail.includes('@') ? resendFromEmail.split('@').pop()!.toLowerCase() : '';
      const matchingDomain = verifiedDomains.find((d) => {
        const domain = d.name.toLowerCase();
        return fromDomain === domain || fromDomain.endsWith(`.${domain}`);
      });
      const state: IntegrationState = {
        provider: 'resend',
        label: 'Resend Email Delivery',
        optional: true,
        status: !resp.ok
          ? resp.status === 401 || resp.status === 403 ? 'permission_denied' : 'temporarily_unavailable'
          : matchingDomain && resendFromEmail ? 'connected' : 'partially_connected',
        lastCheckedAt: now,
        lastSuccessAt: resp.ok ? now : null,
        lastSyncAt: resp.ok ? now : null,
        lastError: !resp.ok
          ? resp.status === 401
            ? 'Resend rejected RESEND_API_KEY (HTTP 401). Replace it with an active Resend API key.'
            : resp.status === 403
              ? 'Resend denied this API key (HTTP 403). Check that it has Sending access.'
              : `Resend API returned HTTP ${resp.status}.`
          : !resendFromEmail
            ? 'Resend API key is valid, but RESEND_FROM_EMAIL is not configured.'
            : !matchingDomain
              ? 'Resend API key is valid, but RESEND_FROM_EMAIL must use a verified sending domain. The onboarding@resend.dev sender is test-only.'
              : null,
        availableOperations: resp.ok && matchingDomain && resendFromEmail
          ? ['Send owner notifications', 'Send inbox replies']
          : ['Inbox database persistence (email replies unavailable)'],
        missingPermissions: !resp.ok
          ? ['RESEND_API_KEY (active key with Sending access)']
          : [
              ...(!matchingDomain ? ['Verified custom sending domain matching RESEND_FROM_EMAIL'] : []),
              ...(!resendFromEmail ? ['RESEND_FROM_EMAIL'] : []),
            ],
        setupInstructions: !resp.ok
          ? ['Create an active Resend API key with Sending access and replace RESEND_API_KEY in Vercel, then redeploy.']
          : [
              'Verify a domain you own in Resend.',
              'Set RESEND_FROM_EMAIL to an address on that verified domain, then redeploy.',
            ],
      };
      saveIntegrationRecord(state);
      results.push(state);
    } catch (err) {
      const state: IntegrationState = {
        provider: 'resend',
        label: 'Resend Email Delivery',
        optional: true,
        status: 'temporarily_unavailable',
        lastCheckedAt: now,
        lastSuccessAt: null,
        lastSyncAt: null,
        lastError: err instanceof Error ? err.message : 'Resend API unreachable',
        availableOperations: ['Inbox database persistence'],
        missingPermissions: [],
        setupInstructions: ['Verify outbound HTTPS access and RESEND_API_KEY.'],
      };
      saveIntegrationRecord(state);
      results.push(state);
    }
  } else {
    const state: IntegrationState = {
      provider: 'resend',
      label: 'Resend Email Delivery',
      optional: true,
      status: 'not_configured',
      lastCheckedAt: now,
      lastSuccessAt: null,
      lastSyncAt: null,
      lastError: 'RESEND_API_KEY is missing. Inbox messages remain saved, but outgoing replies are unavailable.',
      availableOperations: ['Inbox database persistence'],
      missingPermissions: ['RESEND_API_KEY', 'RESEND_FROM_EMAIL'],
      setupInstructions: ['Add RESEND_API_KEY and RESEND_FROM_EMAIL to Vercel server environment variables, then redeploy.'],
    };
    saveIntegrationRecord(state);
    results.push(state);
  }

  return results;
}

let integrationCheckCache: { at: number; value: IntegrationState[] } | null = null;
let integrationCheckInFlight: Promise<IntegrationState[]> | null = null;

export async function checkAllIntegrations(force = false): Promise<IntegrationState[]> {
  const now = Date.now();
  if (!force && integrationCheckCache && now - integrationCheckCache.at < 30000) return integrationCheckCache.value;
  if (integrationCheckInFlight) return integrationCheckInFlight;
  integrationCheckInFlight = runIntegrationChecks().then((value) => {
    integrationCheckCache = { at: Date.now(), value };
    return value;
  }).finally(() => { integrationCheckInFlight = null; });
  return integrationCheckInFlight;
}

async function getGoogleAccessToken(scopes: string[]): Promise<string> {
  const check = parseGoogleServiceAccount();
  if (check.configured && check.valid && check.credentials) {
    const sa = check.credentials;
    const nowSec = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claim = Buffer.from(JSON.stringify({
      iss: sa.client_email,
      scope: scopes.join(' '),
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })).toString('base64url');
    let signature: string;
    try {
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(`${header}.${claim}`);
      signature = signer.sign(sa.private_key, 'base64url');
    } catch {
      throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON private_key is invalid or malformed.');
    }
    const assertion = `${header}.${claim}.${signature}`;
    const tokenResp = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      signal: AbortSignal.timeout(10000),
    });
    if (!tokenResp.ok) throw new Error(`Google service-account token exchange failed (HTTP ${tokenResp.status}).`);
    const tokenJson = await tokenResp.json() as { access_token?: string };
    if (!tokenJson.access_token) throw new Error('Google service-account response did not include an access token.');
    return tokenJson.access_token;
  }
  if (isGoogleOAuthConfigured()) {
    const oauthStatus = await getGoogleOAuthConnectionStatus();
    if (oauthStatus.connected) return getGoogleOAuthAccessToken();
  }
  throw new Error('Google OAuth is not connected. Use Connect Google Analytics to grant Analytics and Search Console read-only access.');
}
async function verifyGoogleIntegration(
  provider: 'ga4' | 'gsc',
  label: string,
  scopes: string[]
): Promise<IntegrationState> {
  const now = new Date().toISOString();
  try {
    const token = await getGoogleAccessToken(scopes);
    if (provider === 'ga4') {
      const propId = process.env.GA4_PROPERTY_ID?.trim();
      if (!propId) {
        return {
          provider,
          label,
          optional: true,
          status: 'not_configured',
          lastCheckedAt: now,
          lastSuccessAt: null,
          lastSyncAt: null,
          lastError: 'Google Analytics not configured',
          availableOperations: [],
          missingPermissions: ['GA4_PROPERTY_ID (optional)'],
          setupInstructions: ['Optional: Set GA4_PROPERTY_ID to enable GA4 reporting.'],
        };
      }
      const resp = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propId)}:runReport`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateRanges: [{ startDate: '7daysAgo', endDate: 'today' }],
          metrics: [{ name: 'activeUsers' }],
        }),
        signal: AbortSignal.timeout(5000),
      });
      return {
        provider,
        label,
        optional: true,
        status: resp.ok ? 'connected' : resp.status === 403 ? 'permission_denied' : 'temporarily_unavailable',
        lastCheckedAt: now,
        lastSuccessAt: resp.ok ? now : null,
        lastSyncAt: resp.ok ? now : null,
        lastError: resp.ok ? null : `GA4 Data API returned HTTP ${resp.status}`,
        availableOperations: resp.ok ? ['GA4 Data API reports', 'Traffic & device breakdown', 'Tool usage events'] : [],
        missingPermissions: resp.ok ? [] : ['Grant the connected Google account Viewer access on the GA4 property'],
        setupInstructions: ['GA4 property ID: ' + propId, 'Authentication: ' + (parseGoogleServiceAccount().valid ? 'service account' : 'Google OAuth user account')],
      };
    } else {
      const siteUrl = (process.env.GSC_SITE_URL || 'https://nova-tools-dun.vercel.app/').trim();
      const resp = await fetch(
        `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            startDate: new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10),
            endDate: new Date().toISOString().slice(0, 10),
            rowLimit: 1,
          }),
          signal: AbortSignal.timeout(5000),
        }
      );
      return {
        provider,
        label,
        optional: true,
        status: resp.ok ? 'connected' : resp.status === 403 ? 'permission_denied' : 'temporarily_unavailable',
        lastCheckedAt: now,
        lastSuccessAt: resp.ok ? now : null,
        lastSyncAt: resp.ok ? now : null,
        lastError: resp.ok ? null : `Search Console API returned HTTP ${resp.status}`,
        availableOperations: resp.ok ? ['Search clicks & impressions', 'Top queries & pages', 'CTR & average position'] : [],
        missingPermissions: resp.ok ? [] : ['Grant service account access in Google Search Console'],
        setupInstructions: ['Search Console property: ' + siteUrl],
      };
    }
  } catch (err) {
    return {
      provider,
      label,
      optional: true,
      status: 'permission_denied',
      lastCheckedAt: now,
      lastSuccessAt: null,
      lastSyncAt: null,
      lastError: err instanceof Error ? err.message : 'Google authentication failed',
      availableOperations: [],
      missingPermissions: ['Valid GOOGLE_SERVICE_ACCOUNT_JSON (optional)'],
      setupInstructions: ['Check Google service account credentials.'],
    };
  }
}

export async function queryGa4Analytics(startDate: string, endDate: string) {
  const ga4Config = getGa4Config();
  if (!ga4Config.enabled || !ga4Config.propertyId) {
    return {
      configured: false,
      optional: true,
      measurementId: 'G-X5PB7K7H9N',
      error: ga4Config.message || 'Google Analytics not configured',
    };
  }
  const propId = ga4Config.propertyId;
  try {
    const token = await getGoogleAccessToken(['https://www.googleapis.com/auth/analytics.readonly']);
    const endpoint = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propId)}:runReport`;
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    const report = (dimensions: string[], metrics: string[], limit = 20, orderBys?: unknown[]) => fetch(endpoint, {
      method: 'POST', headers,
      body: JSON.stringify({
        dateRanges: [{ startDate, endDate }],
        ...(dimensions.length ? { dimensions: dimensions.map((name) => ({ name })) } : {}),
        metrics: metrics.map((name) => ({ name })),
        limit,
        ...(orderBys ? { orderBys } : {}),
      }),
      signal: AbortSignal.timeout(12000),
    });
    const [summaryResp, dailyResp, pagesResp, devicesResp, sourcesResp, countriesResp, eventsResp, landingResp] = await Promise.all([
      report([], ['totalUsers', 'activeUsers', 'sessions', 'screenPageViews', 'engagementRate'], 1),
      report(['date'], ['activeUsers', 'screenPageViews', 'sessions'], 90, [{ dimension: { dimensionName: 'date' } }]),
      report(['pagePath'], ['screenPageViews', 'activeUsers'], 20),
      report(['deviceCategory'], ['sessions'], 10),
      report(['sessionDefaultChannelGroup'], ['sessions'], 10),
      report(['country'], ['sessions', 'totalUsers'], 20),
      report(['eventName'], ['eventCount', 'totalUsers'], 20),
      report(['landingPage'], ['sessions', 'activeUsers', 'bounceRate'], 20),
    ]);

    const responses = [summaryResp, dailyResp, pagesResp, devicesResp, sourcesResp, countriesResp, eventsResp, landingResp];
    const failedResponse = responses.find((response) => !response.ok);
    if (failedResponse) {
      const msg = `GA4 Data API report failed (HTTP ${failedResponse.status}). One or more report dimensions or metrics may be unavailable.`;
      createNotification({
        title: 'GA4 Synchronization Failed',
        message: msg,
        severity: 'warning',
        relatedType: 'integration',
        relatedId: 'ga4',
      });
      return { configured: true, optional: true, measurementId: 'G-X5PB7K7H9N', error: msg };
    }

    const summary = (await summaryResp.json()) as { rows?: Array<{ metricValues: Array<{ value: string }> }> };
    const daily = (await dailyResp.json()) as {
      rows?: Array<{ dimensionValues: Array<{ value: string }>; metricValues: Array<{ value: string }> }>;
    };
    const pages = (await pagesResp.json()) as {
      rows?: Array<{ dimensionValues: Array<{ value: string }>; metricValues: Array<{ value: string }> }>;
    };
    const devices = (await devicesResp.json()) as {
      rows?: Array<{ dimensionValues: Array<{ value: string }>; metricValues: Array<{ value: string }> }>;
    };
    const sources = (await sourcesResp.json()) as { rows?: Array<{ dimensionValues: Array<{ value: string }>; metricValues: Array<{ value: string }> }> };
    const countries = (await countriesResp.json()) as { rows?: Array<{ dimensionValues: Array<{ value: string }>; metricValues: Array<{ value: string }> }> };
    const events = (await eventsResp.json()) as { rows?: Array<{ dimensionValues: Array<{ value: string }>; metricValues: Array<{ value: string }> }> };
    const landing = (await landingResp.json()) as { rows?: Array<{ dimensionValues: Array<{ value: string }>; metricValues: Array<{ value: string }> }> };

    const m = summary.rows?.[0]?.metricValues || [];
    return {
      configured: true,
      optional: true,
      measurementId: 'G-X5PB7K7H9N',
      reportingNote: 'GA4 Data API reporting carries standard Google processing latency (not raw real-time).',
      totals: {
        totalUsers: Number(m[0]?.value || 0),
        activeUsers: Number(m[1]?.value || 0),
        sessions: Number(m[2]?.value || 0),
        pageViews: Number(m[3]?.value || 0),
        engagementRate: Number(m[4]?.value || 0),
      },
      dailySeries: (daily.rows || []).map((r) => ({
        date: r.dimensionValues[0]?.value || '',
        activeUsers: Number(r.metricValues[0]?.value || 0),
        pageViews: Number(r.metricValues[1]?.value || 0),
        sessions: Number(r.metricValues[2]?.value || 0),
      })),
      topPages: (pages.rows || []).map((r) => ({
        path: r.dimensionValues[0]?.value || '/',
        pageViews: Number(r.metricValues[0]?.value || 0),
        activeUsers: Number(r.metricValues[1]?.value || 0),
      })),
      devices: (devices.rows || []).map((r) => ({
        category: r.dimensionValues[0]?.value || 'unknown',
        sessions: Number(r.metricValues[0]?.value || 0),
      })),
      sources: (sources.rows || []).map((r) => ({
        channel: r.dimensionValues[0]?.value || 'Direct',
        sessions: Number(r.metricValues[0]?.value || 0),
      })),
      countries: (countries.rows || []).map((r) => ({
        country: r.dimensionValues[0]?.value || 'Unknown',
        sessions: Number(r.metricValues[0]?.value || 0),
        users: Number(r.metricValues[1]?.value || 0),
      })),
      events: (events.rows || []).map((r) => ({
        name: r.dimensionValues[0]?.value || 'unknown',
        count: Number(r.metricValues[0]?.value || 0),
        users: Number(r.metricValues[1]?.value || 0),
      })),
      landingPages: (landing.rows || []).map((r) => ({
        path: r.dimensionValues[0]?.value || '/',
        sessions: Number(r.metricValues[0]?.value || 0),
        activeUsers: Number(r.metricValues[1]?.value || 0),
        bounceRate: Number(r.metricValues[2]?.value || 0),
      })),
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      optional: true,
      measurementId: 'G-X5PB7K7H9N',
      error: err instanceof Error ? err.message : 'Failed to query GA4 Data API',
    };
  }
}

export async function querySearchConsole(startDate: string, endDate: string) {
  const account = parseGoogleServiceAccount();
  const oauthStatus = await getGoogleOAuthConnectionStatus();
  if (!oauthStatus.connected && (!account.configured || !account.valid)) {
    return {
      configured: false,
      optional: true,
      siteUrl: process.env.GSC_SITE_URL || 'https://nova-tools-dun.vercel.app/',
      error: oauthStatus.configured
        ? 'Reconnect Google OAuth and approve Search Console read-only access.'
        : (account.error || 'Google Search Console OAuth is not connected.'),
    };
  }

  const siteUrl = (process.env.GSC_SITE_URL || 'https://nova-tools-dun.vercel.app/').trim();
  try {
    const token = await getGoogleAccessToken(['https://www.googleapis.com/auth/webmasters.readonly']);
    const apiUrl = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const run = async (dimensions: string[] = [], rowLimit = 100) => {
      const response = await fetch(apiUrl, {
        method: 'POST', headers,
        body: JSON.stringify({ startDate, endDate, ...(dimensions.length ? { dimensions } : {}), rowLimit }),
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status}${detail ? `: ${detail.slice(0, 220)}` : ''}`);
      }
      return await response.json() as { rows?: Array<{ keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }> };
    };

    // The totals report is essential. Secondary breakdowns fail independently so
    // one unsupported dimension cannot blank the entire Search Console dashboard.
    const [totalsResult, dailyResult, queriesResult, pagesResult, devicesResult, countriesResult] = await Promise.allSettled([
      run([], 1), run(['date'], 90), run(['query'], 50), run(['page'], 50), run(['device'], 10), run(['country'], 20),
    ]);
    if (totalsResult.status === 'rejected') {
      const reason = totalsResult.reason instanceof Error ? totalsResult.reason.message : 'Search Console totals request failed.';
      return { configured: true, optional: true, siteUrl, error: reason };
    }

    type Row = { keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number };
    const rows = (result: PromiseSettledResult<{ rows?: Row[] }>) => result.status === 'fulfilled' ? (result.value.rows || []) : [];
    const warningFor = (name: string, result: PromiseSettledResult<unknown>): string[] => {
      if (result.status !== 'rejected') return [];
      const reason = result.reason;
      return [`${name}: ${reason instanceof Error ? reason.message : 'request failed'}`];
    };
    const warnings = [
      ...warningFor('dailySeries', dailyResult),
      ...warningFor('queries', queriesResult),
      ...warningFor('pages', pagesResult),
      ...warningFor('devices', devicesResult),
      ...warningFor('countries', countriesResult),
    ];
    const mapRow = (row: Row) => ({
      clicks: Number(row.clicks || 0), impressions: Number(row.impressions || 0),
      ctr: Number(row.ctr || 0), position: Number(row.position || 0),
    });
    const totalRow = rows(totalsResult)[0];
    const dailyRows = rows(dailyResult).map((row) => ({ date: row.keys?.[0] || '', ...mapRow(row) })).sort((a, b) => a.date.localeCompare(b.date));
    const queryRows = rows(queriesResult).map((row) => ({ query: row.keys?.[0] || '', ...mapRow(row) }));
    const pageRows = rows(pagesResult).map((row) => ({ page: row.keys?.[0] || '', ...mapRow(row) }));
    const deviceRows = rows(devicesResult).map((row) => ({ device: row.keys?.[0] || 'Unknown', ...mapRow(row) }));
    const countryRows = rows(countriesResult).map((row) => ({ country: row.keys?.[0] || 'Unknown', ...mapRow(row) }));
    return {
      configured: true, optional: true, siteUrl, range: { startDate, endDate },
      totals: { clicks: Number(totalRow?.clicks || 0), impressions: Number(totalRow?.impressions || 0), ctr: Number(totalRow?.ctr || 0), position: Number(totalRow?.position || 0) },
      dailySeries: dailyRows, queries: queryRows, pages: pageRows, devices: deviceRows, countries: countryRows,
      reportWarnings: warnings,
      error: null,
    };
  } catch (err) {
    return {
      configured: true, optional: true, siteUrl,
      error: err instanceof Error ? err.message : 'Failed to query Search Console API',
    };
  }
}

export async function inspectSearchConsoleUrl(inspectionUrl: string) {
  const account = parseGoogleServiceAccount();
  const oauthStatus = await getGoogleOAuthConnectionStatus();
  const siteUrl = (process.env.GSC_SITE_URL || 'https://nova-tools-dun.vercel.app/').trim();
  if (!oauthStatus.connected && (!account.configured || !account.valid)) {
    throw new Error(oauthStatus.configured
      ? 'Reconnect Google OAuth and approve Search Console read-only access.'
      : (account.error || 'Google Search Console authentication is not configured.'));
  }

  let target: URL;
  try { target = new URL(inspectionUrl); }
  catch { throw new Error('Enter a valid absolute page URL.'); }
  if (target.protocol !== 'https:') throw new Error('Only HTTPS page URLs can be inspected.');
  if (siteUrl.startsWith('sc-domain:')) {
    const propertyHost = siteUrl.slice('sc-domain:'.length).toLowerCase();
    if (target.hostname.toLowerCase() !== propertyHost && !target.hostname.toLowerCase().endsWith('.' + propertyHost)) {
      throw new Error('The URL does not belong to the configured Search Console domain property.');
    }
  } else {
    let property: URL;
    try { property = new URL(siteUrl); }
    catch { throw new Error('GSC_SITE_URL is not a valid Search Console property URL.'); }
    const propertyPath = property.pathname.endsWith('/') ? property.pathname : property.pathname + '/';
    if (target.origin !== property.origin || !(target.pathname === property.pathname.replace(/\/$/, '') || target.pathname.startsWith(propertyPath))) {
      throw new Error('The URL does not belong to the configured Search Console URL-prefix property.');
    }
  }

  const token = await getGoogleAccessToken(['https://www.googleapis.com/auth/webmasters.readonly']);
  const response = await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ inspectionUrl: target.href, siteUrl, languageCode: 'en-US' }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Google URL Inspection API returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 240)}` : ''}`);
  }
  const payload = await response.json() as {
    inspectionResult?: {
      inspectionResultLink?: string;
      indexStatusResult?: {
        verdict?: string; coverageState?: string; robotsTxtState?: string; indexingState?: string;
        lastCrawlTime?: string; pageFetchState?: string; googleCanonical?: string;
        userCanonical?: string; sitemap?: string[]; referringUrls?: string[];
      };
      mobileUsabilityResult?: { verdict?: string; issues?: Array<{ issueType?: string; severity?: string }> };
    };
  };
  const result = payload.inspectionResult;
  if (!result) throw new Error('Google returned no URL inspection result for this page.');
  return {
    inspectedUrl: target.href,
    siteUrl,
    inspectionResultLink: result.inspectionResultLink || null,
    indexStatus: result.indexStatusResult || null,
    mobileUsability: result.mobileUsabilityResult || null,
    inspectedAt: new Date().toISOString(),
  };
}

export async function commitToNovaGitHub(params: {
  filePath: string;
  content: string;
  commitMessage: string;
  actorEmail: string;
  branchName?: string;
}): Promise<{ ok: true; commitSha: string; commitUrl: string; branch: string; deploymentRequired: boolean } | { ok: false; status: number; error: string }> {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    return {
      ok: false,
      status: 503,
      error: 'GITHUB_TOKEN is not configured on the server. Repository writes cannot be committed yet.',
    };
  }
  const owner = (process.env.NOVA_GITHUB_OWNER || 'exearpan45').trim();
  const repo = (process.env.NOVA_GITHUB_REPO || 'Nova-Tools').trim();
  const baseBranch = (process.env.NOVA_GITHUB_BRANCH || 'main').trim();
  const targetBranch = params.branchName || baseBranch;
  const headers = {
    Accept: 'application/vnd.github.v3+json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'NOVA-Control-Center/2.0',
  };

  try {
    // If targeting a non-base branch, ensure branch exists from baseBranch HEAD
    if (targetBranch !== baseBranch) {
      const refResp = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(baseBranch)}`, { headers });
      if (!refResp.ok) {
        return { ok: false, status: 502, error: `Could not read base branch ${baseBranch} (${refResp.status})` };
      }
      const refData = (await refResp.json()) as { object: { sha: string } };
      await fetch(`https://api.github.com/repos/${owner}/${repo}/git/refs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ref: `refs/heads/${targetBranch}`, sha: refData.object.sha }),
      });
    }

    // Fetch existing file SHA if present
    const existingResp = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/contents/${params.filePath}?ref=${encodeURIComponent(targetBranch)}`,
      { headers }
    );
    let existingSha: string | undefined;
    if (existingResp.ok) {
      const existingJson = (await existingResp.json()) as { sha?: string };
      existingSha = existingJson.sha;
    }

    const putResp = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${params.filePath}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: params.commitMessage,
        content: Buffer.from(params.content, 'utf8').toString('base64'),
        branch: targetBranch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });

    if (!putResp.ok) {
      const errDetail = (await putResp.json().catch(() => ({}))) as { message?: string };
      const msg = errDetail.message || `GitHub commit failed (${putResp.status})`;
      createNotification({
        title: 'GitHub Repository Commit Failed',
        message: `${params.filePath}: ${msg}`,
        severity: 'error',
        relatedType: 'github',
        relatedId: params.filePath,
      });
      recordAuditLog({
        actorId: params.actorEmail,
        action: 'github.commit',
        targetType: 'repository_file',
        targetId: params.filePath,
        result: 'failed',
        metadata: { status: putResp.status, branch: targetBranch },
      });
      return { ok: false, status: putResp.status === 409 ? 409 : 502, error: msg };
    }

    const putData = (await putResp.json()) as { commit: { sha: string; html_url: string } };
    recordAuditLog({
      actorId: params.actorEmail,
      action: 'github.commit',
      targetType: 'repository_file',
      targetId: params.filePath,
      result: 'success',
      metadata: { commitSha: putData.commit.sha, branch: targetBranch },
    });

    return {
      ok: true,
      commitSha: putData.commit.sha,
      commitUrl: putData.commit.html_url,
      branch: targetBranch,
      deploymentRequired: targetBranch === baseBranch,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'GitHub commit request failed.',
    };
  }
}

export async function syncCmsPublicationOnNovaGitHub(params: {
  entry?: {
    id: string;
    title: string;
    slug: string;
    type: string;
    excerpt: string;
    body: string;
    featured: boolean;
    author: string;
    publishedAt: string;
    status?: 'published';
  };
  slug?: string;
  actorEmail: string;
  remove?: boolean;
  unpublish?: boolean;
}): Promise<
  | { ok: true; commitSha: string; commitUrl: string; branch: string; deploymentRequired: boolean; itemCount: number }
  | { ok: false; status: number; error: string }
> {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    return { ok: false, status: 503, error: 'GITHUB_TOKEN is not configured on the server. CMS publishing cannot reach the public site.' };
  }

  const owner = (process.env.NOVA_GITHUB_OWNER || 'exearpan45').trim();
  const repo = (process.env.NOVA_GITHUB_REPO || 'Nova-Tools').trim();
  const branch = (process.env.NOVA_CMS_PUBLISH_BRANCH || 'main').trim();
  const filePath = 'public/cms/index.json';
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${filePath}`;
  const headers = {
    Accept: 'application/vnd.github.v3+json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'NOVA-Control-Center/2.0',
  };

  try {
    const readResp = await fetch(`${url}?ref=${encodeURIComponent(branch)}`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    let existingSha: string | undefined;
    let items: Array<Record<string, unknown>> = [];
    if (readResp.ok) {
      const file = (await readResp.json()) as { content?: string; encoding?: string; sha?: string };
      if (file.content && file.encoding === 'base64') {
        const parsed = JSON.parse(Buffer.from(file.content.replace(/\s/g, ''), 'base64').toString('utf8'));
        if (!Array.isArray(parsed)) throw new Error('The public CMS index is not a JSON array; no changes were made.');
        items = parsed;
      }
      existingSha = file.sha;
    } else if (readResp.status !== 404) {
      const detail = (await readResp.json().catch(() => ({}))) as { message?: string };
      return { ok: false, status: readResp.status === 401 || readResp.status === 403 ? 403 : 502, error: detail.message || `Could not read public CMS index (HTTP ${readResp.status}).` };
    }

    const targetSlug = params.entry?.slug || params.slug || '';
    if (!targetSlug) return { ok: false, status: 400, error: 'A CMS slug is required.' };
    if (params.unpublish) {
      let found = false;
      items = items.map((item) => {
        if (item.slug !== targetSlug) return item;
        found = true;
        return { ...item, status: 'unpublished' };
      });
      if (!found) return { ok: false, status: 404, error: 'Published CMS entry was not found in the public index.' };
    } else {
      items = items.filter((item) => item.slug !== targetSlug);
      if (!params.remove && params.entry) items.push({ ...params.entry, status: 'published' });
    }
    items.sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));

    const putResp = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: `content(cms): ${params.remove ? 'delete' : params.unpublish ? 'unpublish' : 'publish'} ${targetSlug}`,
        content: Buffer.from(JSON.stringify(items, null, 2), 'utf8').toString('base64'),
        branch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!putResp.ok) {
      const detail = (await putResp.json().catch(() => ({}))) as { message?: string };
      const status = putResp.status === 409 ? 409 : putResp.status === 401 || putResp.status === 403 ? 403 : 502;
      const error = detail.message || `GitHub could not update the public CMS index (HTTP ${putResp.status}).`;
      createNotification({
        title: 'Public CMS Sync Failed',
        message: error,
        severity: 'error',
        relatedType: 'cms',
        relatedId: targetSlug,
      });
      recordAuditLog({
        actorId: params.actorEmail,
        action: 'cms.public_sync',
        targetType: 'content',
        targetId: targetSlug,
        result: 'failed',
        metadata: { status: putResp.status, branch },
      });
      return { ok: false, status, error };
    }

    const result = (await putResp.json()) as { commit?: { sha?: string; html_url?: string } };
    const commitSha = result.commit?.sha || '';
    const commitUrl = result.commit?.html_url || '';
    recordAuditLog({
      actorId: params.actorEmail,
      action: params.remove ? 'cms.public_delete' : params.unpublish ? 'cms.public_unpublish' : 'cms.public_publish',
      targetType: 'content',
      targetId: targetSlug,
      result: 'success',
      metadata: { commitSha, branch, itemCount: items.length },
    });
    return {
      ok: true,
      commitSha,
      commitUrl,
      branch,
      deploymentRequired: branch === 'main',
      itemCount: items.length,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Public CMS synchronization failed.',
    };
  }
}

export async function sendResendEmail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}): Promise<{ ok: true; messageId: string } | { ok: false; status: number; error: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      error: 'RESEND_API_KEY is not configured. Reply was recorded in the admin database but email was not dispatched.',
    };
  }
  const from = process.env.RESEND_FROM_EMAIL?.trim() || 'NOVA Control Center <onboarding@resend.dev>';
  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        reply_to: params.replyTo || process.env.RESEND_INBOX_EMAIL || 'exe.arpan45@gmail.com',
        subject: params.subject,
        text: params.text,
        ...(params.html ? { html: params.html } : {}),
      }),
    });
    const body = (await resp.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        error: body.message || `Resend rejected email (${resp.status}).`,
      };
    }
    return { ok: true, messageId: body.id || 'resend-accepted' };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Resend API request failed.',
    };
  }
}
