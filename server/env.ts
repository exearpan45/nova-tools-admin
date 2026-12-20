export interface GoogleServiceAccountCredentials {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface GoogleServiceAccountCheck {
  configured: boolean;
  valid: boolean;
  credentials: GoogleServiceAccountCredentials | null;
  error: string | null;
}

export interface Ga4ConfigState {
  enabled: boolean;
  propertyId: string | null;
  serviceAccount: GoogleServiceAccountCheck;
  message: string | null;
}

export interface EnvVarDescriptor {
  name: string;
  requiredAtStartup: boolean;
  optional: boolean;
  scope: 'server' | 'client';
  feature: string;
  configured: boolean;
}

/**
 * Safely inspects GOOGLE_SERVICE_ACCOUNT_JSON without ever calling JSON.parse
 * on an empty or whitespace-only string, and without throwing on malformed input.
 */
export function parseGoogleServiceAccount(): GoogleServiceAccountCheck {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return {
      configured: false,
      valid: false,
      credentials: null,
      error: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.trim());
  } catch {
    return {
      configured: true,
      valid: false,
      credentials: null,
      error: 'GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON. Google Analytics and Search Console remain disabled.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      configured: true,
      valid: false,
      credentials: null,
      error: 'GOOGLE_SERVICE_ACCOUNT_JSON must be a JSON object. Google Analytics and Search Console remain disabled.',
    };
  }

  const obj = parsed as Record<string, unknown>;
  const clientEmail = typeof obj.client_email === 'string' ? obj.client_email.trim() : '';
  const privateKey = typeof obj.private_key === 'string' ? obj.private_key.trim() : '';
  const tokenUri = typeof obj.token_uri === 'string' && obj.token_uri.trim() ? obj.token_uri.trim() : undefined;

  if (!clientEmail || !clientEmail.includes('@') || !privateKey || !privateKey.includes('BEGIN')) {
    return {
      configured: true,
      valid: false,
      credentials: null,
      error: 'GOOGLE_SERVICE_ACCOUNT_JSON is missing a valid client_email or private_key. Google Analytics and Search Console remain disabled.',
    };
  }

  return {
    configured: true,
    valid: true,
    credentials: {
      client_email: clientEmail,
      private_key: privateKey,
      token_uri: tokenUri,
    },
    error: null,
  };
}

/**
 * Resolves GA4 configuration status. Both GA4_PROPERTY_ID and GOOGLE_SERVICE_ACCOUNT_JSON
 * are strictly optional; if either is missing or empty, GA4 is cleanly disabled.
 */
export function getGa4Config(): Ga4ConfigState {
  const propertyId = process.env.GA4_PROPERTY_ID?.trim() || null;
  const serviceAccount = parseGoogleServiceAccount();
  const serviceAccountReady = serviceAccount.configured && serviceAccount.valid;
  const oauthReady = Boolean(
    process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() &&
    process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() &&
    /^[a-f0-9]{64}$/i.test(process.env.GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY?.trim() || '') &&
    process.env.SUPABASE_URL?.trim() &&
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );

  if (!propertyId || (!serviceAccountReady && !oauthReady)) {
    return {
      enabled: false,
      propertyId,
      serviceAccount,
      message: !propertyId ? 'Google Analytics not configured' : (!oauthReady && serviceAccount.configured && !serviceAccount.valid ? serviceAccount.error || 'Google Analytics not configured' : 'Google Analytics not configured'),
    };
  }

  return { enabled: true, propertyId, serviceAccount, message: null };
}

/**
 * Returns the live environment validation manifest.
 * No external API secrets (including GA4_PROPERTY_ID and GOOGLE_SERVICE_ACCOUNT_JSON)
 * are required to boot or operate NOVA Control Center.
 */
export function getEnvironmentManifest(): EnvVarDescriptor[] {
  const ga4 = getGa4Config();
  return [
    {
      name: 'ADMIN_OWNER_EMAIL',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Owner allowlist (defaults to exe.arpan45@gmail.com)',
      configured: Boolean(process.env.ADMIN_OWNER_EMAIL?.trim()),
    },
    {
      name: 'ADMIN_PASSCODE',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Server passcode fallback when Supabase Auth is not configured',
      configured: Boolean(process.env.ADMIN_PASSCODE?.trim()),
    },
    {
      name: 'SUPABASE_URL',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Existing NOVA Supabase PostgreSQL & Auth (falls back to local SQLite + owner claim when unset)',
      configured: Boolean(process.env.SUPABASE_URL?.trim()),
    },
    {
      name: 'SUPABASE_SERVICE_ROLE_KEY',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Server-side Supabase administration & RLS queries',
      configured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    },
    {
      name: 'VITE_SUPABASE_URL',
      requiredAtStartup: false,
      optional: true,
      scope: 'client',
      feature: 'Browser-safe Supabase URL (optional)',
      configured: Boolean(process.env.VITE_SUPABASE_URL?.trim()),
    },
    {
      name: 'VITE_SUPABASE_PUBLISHABLE_KEY',
      requiredAtStartup: false,
      optional: true,
      scope: 'client',
      feature: 'Browser-safe Supabase publishable key (optional)',
      configured: Boolean(process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()),
    },
    {
      name: 'GITHUB_TOKEN',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Write commits to exearpan45/Nova-Tools (read access works without token)',
      configured: Boolean(process.env.GITHUB_TOKEN?.trim()),
    },
    {
      name: 'RESEND_API_KEY',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Outgoing contact inbox email replies',
      configured: Boolean(process.env.RESEND_API_KEY?.trim()),
    },
    {
      name: 'RESEND_FROM_EMAIL',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Verified sender address for outgoing contact inbox replies',
      configured: Boolean(process.env.RESEND_FROM_EMAIL?.trim()),
    },
    {
      name: 'GA4_PROPERTY_ID',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Google Analytics 4 Data API reporting (optional)',
      configured: Boolean(ga4.propertyId),
    },
    {
      name: 'GOOGLE_SERVICE_ACCOUNT_JSON',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Google Analytics 4 & Search Console authentication (optional)',
      configured: ga4.serviceAccount.configured && ga4.serviceAccount.valid,
    },
    {
      name: 'GOOGLE_OAUTH_CLIENT_ID',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Google Analytics OAuth web client ID',
      configured: Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID?.trim()),
    },
    {
      name: 'GOOGLE_OAUTH_CLIENT_SECRET',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Google Analytics OAuth web client secret',
      configured: Boolean(process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim()),
    },
    {
      name: 'GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'AES-256-GCM encryption key for Google refresh tokens',
      configured: /^[a-f0-9]{64}$/i.test(process.env.GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY?.trim() || ''),
    },
    {
      name: 'GOOGLE_OAUTH_REDIRECT_URI',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Google OAuth callback URL (defaults to NOVA Admin production callback)',
      configured: Boolean(process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim()),
    },
    {
      name: 'VERCEL_TOKEN',
      requiredAtStartup: false,
      optional: true,
      scope: 'server',
      feature: 'Vercel deployment status polling (optional)',
      configured: Boolean(process.env.VERCEL_TOKEN?.trim()),
    },
  ];
}
