import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseToolsDataTs,
  parseSuitesDataTs,
  parseGuidesDataTs,
} from '../server/novaSource.ts';
import {
  hashPassword,
  verifyPassword,
  isAuthRateLimited,
  clearAuthRateLimitForTests,
} from '../server/auth.ts';
import { getDb, getDbDiagnostics, recordAuditLog, resetDbForTests } from '../server/db.ts';
import {
  parseGoogleServiceAccount,
  getGa4Config,
  getEnvironmentManifest,
} from '../server/env.ts';

test('AST registry parser extracts all 331 tools, 13 suites, and 44 guides from Nova-Tools', () => {
  const auditDir = '/tmp/nova-tools-audit';
  if (!fs.existsSync(auditDir)) {
    return;
  }
  const tools = parseToolsDataTs(fs.readFileSync(`${auditDir}/src/data/toolsData.ts`, 'utf8'));
  const suites = parseSuitesDataTs(fs.readFileSync(`${auditDir}/src/data/suitesData.ts`, 'utf8'));
  const guides = parseGuidesDataTs(fs.readFileSync(`${auditDir}/src/data/guidesData.ts`, 'utf8'));

  assert.equal(tools.length, 331);
  assert.equal(suites.length, 13);
  assert.equal(guides.length, 44);

  const ids = new Set(tools.map((t) => t.id));
  const slugs = new Set(tools.map((t) => t.slug));
  assert.equal(ids.size, 331);
  assert.equal(slugs.size, 331);
});

test('scrypt password hashing and verification rejects invalid passwords', () => {
  const { hash, salt } = hashPassword('StrongOwnerPass#2026');
  assert.equal(verifyPassword('StrongOwnerPass#2026', hash, salt), true);
  assert.equal(verifyPassword('WrongPassword', hash, salt), false);
});

test('authentication rate limiter blocks excessive attempts per IP', () => {
  clearAuthRateLimitForTests();
  for (let i = 0; i < 12; i++) {
    assert.equal(isAuthRateLimited('10.0.0.99'), false);
  }
  assert.equal(isAuthRateLimited('10.0.0.99'), true);
  clearAuthRateLimitForTests();
});

test('database diagnostics report the active SQLite backend and memory persistence when Supabase credentials exist', () => {
  const previousPath = process.env.NOVA_DB_PATH;
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const previousVercel = process.env.VERCEL;
  const previousVercelEnv = process.env.VERCEL_ENV;
  const previousLambda = process.env.AWS_LAMBDA_FUNCTION_NAME;
  try {
    process.env.NOVA_DB_PATH = ':memory:';
    process.env.VERCEL = '1';
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role';
    delete process.env.VERCEL_ENV;
    delete process.env.AWS_LAMBDA_FUNCTION_NAME;
    resetDbForTests();
    const diagnostics = getDbDiagnostics();
    assert.equal(diagnostics.backend, 'sqlite');
    assert.equal(diagnostics.sqliteMode, 'sqlite');
    assert.equal(diagnostics.supabaseConfigured, true);
    assert.equal(diagnostics.persistence, 'memory');
  } finally {
    resetDbForTests();
    if (previousPath === undefined) delete process.env.NOVA_DB_PATH; else process.env.NOVA_DB_PATH = previousPath;
    if (previousUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
    if (previousVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = previousVercel;
    if (previousVercelEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = previousVercelEnv;
    if (previousLambda === undefined) delete process.env.AWS_LAMBDA_FUNCTION_NAME; else process.env.AWS_LAMBDA_FUNCTION_NAME = previousLambda;
  }
});

test('audit logger strips sensitive keys from metadata', () => {
  process.env.NOVA_DB_PATH = ':memory:';
  resetDbForTests();
  const db = getDb();

  recordAuditLog({
    actorId: 'exe.arpan45@gmail.com',
    action: 'test.scrub',
    targetType: 'system',
    targetId: 'unit',
    result: 'success',
    metadata: {
      safeField: 'ok',
      githubToken: 'ghp_secret',
      password: 'plain',
      apiKey: 'sk-1234',
    },
  });

  const row = db
    .prepare("SELECT safe_metadata FROM admin_audit_logs WHERE action = 'test.scrub'")
    .get() as { safe_metadata: string };
  const parsed = JSON.parse(row.safe_metadata);
  assert.equal(parsed.safeField, 'ok');
  assert.equal(parsed.githubToken, undefined);
  assert.equal(parsed.password, undefined);
  assert.equal(parsed.apiKey, undefined);
  resetDbForTests();
});

test('parseGoogleServiceAccount never calls JSON.parse when unset or empty and handles invalid input gracefully', () => {
  const prevJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  const prevProp = process.env.GA4_PROPERTY_ID;

  try {
    const parseSpy = mock.method(JSON, 'parse');

    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    delete process.env.GA4_PROPERTY_ID;
    let sa = parseGoogleServiceAccount();
    assert.equal(sa.configured, false);
    assert.equal(sa.valid, false);
    assert.equal(sa.error, null);
    assert.equal(parseSpy.mock.callCount(), 0);

    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '';
    sa = parseGoogleServiceAccount();
    assert.equal(sa.configured, false);
    assert.equal(sa.valid, false);
    assert.equal(parseSpy.mock.callCount(), 0);

    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '   \n\t  ';
    sa = parseGoogleServiceAccount();
    assert.equal(sa.configured, false);
    assert.equal(sa.valid, false);
    assert.equal(parseSpy.mock.callCount(), 0);

    parseSpy.mock.restore();

    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '{not-valid-json';
    sa = parseGoogleServiceAccount();
    assert.equal(sa.configured, true);
    assert.equal(sa.valid, false);
    assert.match(sa.error || '', /not valid JSON/i);

    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '[]';
    sa = parseGoogleServiceAccount();
    assert.equal(sa.configured, true);
    assert.equal(sa.valid, false);
    assert.match(sa.error || '', /JSON object/i);

    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '{}';
    sa = parseGoogleServiceAccount();
    assert.equal(sa.configured, true);
    assert.equal(sa.valid, false);
    assert.match(sa.error || '', /client_email or private_key/i);

    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      client_email: 'ga-viewer@project.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----',
    });
    sa = parseGoogleServiceAccount();
    assert.equal(sa.configured, true);
    assert.equal(sa.valid, true);
    assert.equal(sa.credentials?.client_email, 'ga-viewer@project.iam.gserviceaccount.com');

    // Missing GA4_PROPERTY_ID with valid JSON still cleanly disables GA4
    const ga4MissingProp = getGa4Config();
    assert.equal(ga4MissingProp.enabled, false);
    assert.equal(ga4MissingProp.message, 'Google Analytics not configured');

    process.env.GA4_PROPERTY_ID = '123456789';
    const ga4Enabled = getGa4Config();
    assert.equal(ga4Enabled.enabled, true);
    assert.equal(ga4Enabled.propertyId, '123456789');
  } finally {
    mock.restoreAll();
    if (prevJson === undefined) delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    else process.env.GOOGLE_SERVICE_ACCOUNT_JSON = prevJson;
    if (prevProp === undefined) delete process.env.GA4_PROPERTY_ID;
    else process.env.GA4_PROPERTY_ID = prevProp;
  }
});

test('environment manifest marks GA4_PROPERTY_ID and GOOGLE_SERVICE_ACCOUNT_JSON as optional', () => {
  const manifest = getEnvironmentManifest();
  const ga4Prop = manifest.find((v) => v.name === 'GA4_PROPERTY_ID');
  const saJson = manifest.find((v) => v.name === 'GOOGLE_SERVICE_ACCOUNT_JSON');

  assert.ok(ga4Prop);
  assert.equal(ga4Prop.optional, true);
  assert.equal(ga4Prop.requiredAtStartup, false);

  assert.ok(saJson);
  assert.equal(saJson.optional, true);
  assert.equal(saJson.requiredAtStartup, false);

  assert.equal(manifest.some((v) => v.requiredAtStartup), false);
});


test('environment manifest reports RESEND_FROM_EMAIL independently', () => {
  const prev = process.env.RESEND_FROM_EMAIL;
  try {
    delete process.env.RESEND_FROM_EMAIL;
    let manifest = getEnvironmentManifest();
    assert.equal(manifest.find((v) => v.name === 'RESEND_FROM_EMAIL')?.configured, false);
    process.env.RESEND_FROM_EMAIL = 'support@example.com';
    manifest = getEnvironmentManifest();
    assert.equal(manifest.find((v) => v.name === 'RESEND_FROM_EMAIL')?.configured, true);
  } finally {
    if (prev === undefined) delete process.env.RESEND_FROM_EMAIL;
    else process.env.RESEND_FROM_EMAIL = prev;
  }
});
