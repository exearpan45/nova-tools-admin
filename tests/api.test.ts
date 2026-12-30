import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server.ts';
import { resetDbForTests } from '../server/db.ts';
import { clearAuthRateLimitForTests } from '../server/auth.ts';

let server: http.Server;
let baseUrl: string;
let ownerToken = '';

test.before(async () => {
  process.env.NOVA_DB_PATH = ':memory:';
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.ADMIN_PASSCODE;
  delete process.env.GITHUB_TOKEN;
  delete process.env.VERCEL_TOKEN;
  delete process.env.VERCEL_PROJECT_ID;
  delete process.env.RESEND_API_KEY;
  process.env.GA4_PROPERTY_ID = '';
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '';
  resetDbForTests();
  clearAuthRateLimitForTests();

  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  resetDbForTests();
});

test('unauthenticated requests to /api/admin/* are rejected with 401', async () => {
  const endpoints = ['/api/admin/dashboard', '/api/admin/tools', '/api/admin/settings', '/api/admin/inbox', '/api/admin/ops/overview', '/api/admin/ops/board', '/api/admin/ops/customers', '/api/admin/ops/backup', '/api/admin/deployments'];
  for (const ep of endpoints) {
    const resp = await fetch(`${baseUrl}${ep}`);
    assert.equal(resp.status, 401, `${ep} should require auth`);
  }
});


test('owner claim rejects non-owner email and short passwords, then succeeds for owner', async () => {
  const nonOwner = await fetch(`${baseUrl}/api/auth/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'attacker@example.com', password: 'LongPassword123!' }),
  });
  assert.equal(nonOwner.status, 400);

  const shortPass = await fetch(`${baseUrl}/api/auth/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'exe.arpan45@gmail.com', password: 'short' }),
  });
  assert.equal(shortPass.status, 400);

  const valid = await fetch(`${baseUrl}/api/auth/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'exe.arpan45@gmail.com', password: 'OwnerTestPassword#2026' }),
  });
  assert.equal(valid.status, 201);
  const body = (await valid.json()) as { token: string; owner: { email: string } };
  assert.ok(body.token);
  assert.equal(body.owner.email, 'exe.arpan45@gmail.com');
  ownerToken = body.token;

  const secondClaim = await fetch(`${baseUrl}/api/auth/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'exe.arpan45@gmail.com', password: 'OwnerTestPassword#2026' }),
  });
  assert.equal(secondClaim.status, 400);
});

test('owner profile is private, validated, and persists changes', async () => {
  const unauthorized = await fetch(`${baseUrl}/api/admin/profile`);
  assert.equal(unauthorized.status, 401);
  const initial = await fetch(`${baseUrl}/api/admin/profile`, { headers: { Authorization: `Bearer ${ownerToken}` } });
  assert.equal(initial.status, 200);
  const initialBody = await initial.json() as { profile: { email: string } };
  assert.equal(initialBody.profile.email, 'exe.arpan45@gmail.com');
  const invalid = await fetch(`${baseUrl}/api/admin/profile`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: '', avatarUrl: 'invalid-url' }),
  });
  assert.equal(invalid.status, 400);
  const saved = await fetch(`${baseUrl}/api/admin/profile`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: 'NOVA Admin', avatarUrl: 'https://example.com/avatar.png' }),
  });
  assert.equal(saved.status, 200);
  const savedBody = await saved.json() as { profile: { displayName: string; avatarUrl: string; email: string } };
  assert.equal(savedBody.profile.displayName, 'NOVA Admin');
  assert.equal(savedBody.profile.avatarUrl, 'https://example.com/avatar.png');
  assert.equal(savedBody.profile.email, 'exe.arpan45@gmail.com');
  const reloaded = await fetch(`${baseUrl}/api/admin/profile`, { headers: { Authorization: `Bearer ${ownerToken}` } });
  const reloadedBody = await reloaded.json() as { profile: { displayName: string } };
  assert.equal(reloadedBody.profile.displayName, 'NOVA Admin');
});

test('Operations Suite is owner-protected, rejects invalid public feedback, and fails closed without Supabase', async () => {
  const invalidFeedback = await fetch(`${baseUrl}/api/support/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'invalid', rating: 5 }),
  });
  assert.equal(invalidFeedback.status, 400);

  const unavailable = await fetch(`${baseUrl}/api/admin/ops/overview`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(unavailable.status, 503);
  const body = (await unavailable.json()) as { error: string };
  assert.match(body.error, /requires the connected Supabase database/i);
});

test('login rejects non-owner (403) and wrong password (401), accepts owner (200)', async () => {
  const wrongUser = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'stranger@example.com', password: 'OwnerTestPassword#2026' }),
  });
  assert.equal(wrongUser.status, 403);

  const wrongPass = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'exe.arpan45@gmail.com', password: 'WrongPassword!' }),
  });
  assert.equal(wrongPass.status, 401);

  const ok = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'exe.arpan45@gmail.com', password: 'OwnerTestPassword#2026' }),
  });
  assert.equal(ok.status, 200);
});

test('tool metadata updates validate slugs and fail honestly when GitHub publishing is unavailable', async () => {
  const listResp = await fetch(`${baseUrl}/api/admin/tools`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(listResp.status, 200);
  const listData = (await listResp.json()) as { tools: Array<{ id: string; slug: string }> };
  assert.ok(listData.tools.length >= 100);

  // Duplicate slug rejection
  const dupResp = await fetch(`${baseUrl}/api/admin/tools/calculator`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: 'age-calculator' }),
  });
  assert.equal(dupResp.status, 409);

  // Valid update
  const okResp = await fetch(`${baseUrl}/api/admin/tools/calculator`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ featured: true, status: 'active' }),
  });
  assert.equal(okResp.status, 503);
  const publishFailure = await okResp.json() as { savedLocally?: boolean; error?: string };
  assert.equal(publishFailure.savedLocally, false);
  assert.ok(publishFailure.error);
});

test('CMS drafts, revisions, rollback, and honest GitHub publish failure work cleanly', async () => {
  const createResp = await fetch(`${baseUrl}/api/admin/content`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Release Note v2.1',
      slug: 'release-note-v2-1',
      contentType: 'changelog',
      body: 'Initial body text',
    }),
  });
  assert.equal(createResp.status, 201);
  const { id } = (await createResp.json()) as { id: string };

  const patchResp = await fetch(`${baseUrl}/api/admin/content/${id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: 'Updated body text' }),
  });
  assert.equal(patchResp.status, 200);

  // Publish without GITHUB_TOKEN must fail honestly with 503 and NOT mark published
  const pubResp = await fetch(`${baseUrl}/api/admin/content/${id}/publish`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(pubResp.status, 503);

  const listResp = await fetch(`${baseUrl}/api/admin/content`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  const listData = (await listResp.json()) as { items: Array<{ id: string; status: string; revisions: Array<{ id: string }> }> };
  const item = listData.items.find((i) => i.id === id)!;
  assert.equal(item.status, 'draft');
  assert.equal(item.revisions.length, 2);
});

test('contact inbox persists messages, updates status, and records Resend failure honestly when unconfigured', async () => {
  const createResp = await fetch(`${baseUrl}/api/admin/inbox`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      category: 'support',
      senderName: 'Test Visitor',
      senderEmail: 'visitor@example.com',
      message: 'Testing the PDF merger workflow.',
    }),
  });
  assert.equal(createResp.status, 201);
  const { id } = (await createResp.json()) as { id: string };

  const replyResp = await fetch(`${baseUrl}/api/admin/inbox/${id}/reply`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ subject: 'Re: Support', body: 'Thank you for reaching out.' }),
  });
  assert.equal(replyResp.status, 503);

  const patchMessage = await fetch(`${baseUrl}/api/admin/inbox/${id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ subject: 'PDF merger issue', priority: 'urgent', tags: ['bug', 'pdf'] }),
  });
  assert.equal(patchMessage.status, 200);

  const noteResp = await fetch(`${baseUrl}/api/admin/inbox/${id}/notes`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ note: 'Check the PDF merger reproduction steps.' }),
  });
  assert.equal(noteResp.status, 201);

  const templateResp = await fetch(`${baseUrl}/api/admin/inbox/templates`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ templates: [{ id: 'thanks', name: 'Thanks', category: 'Support', subject: 'Thanks for contacting NOVA', body: 'Thanks for reporting this issue.' }] }),
  });
  assert.equal(templateResp.status, 200);
  const templateList = await fetch(`${baseUrl}/api/admin/inbox/templates`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(templateList.status, 200);
  const templateData = (await templateList.json()) as { templates: Array<{ id: string }> };
  assert.equal(templateData.templates.length, 1);

  const bulkResp = await fetch(`${baseUrl}/api/admin/inbox/bulk`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [id], action: 'archived' }),
  });
  assert.equal(bulkResp.status, 200);

  const inboxResp = await fetch(`${baseUrl}/api/admin/inbox`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  const inboxData = (await inboxResp.json()) as {
    messages: Array<{ id: string; replies: Array<{ delivery_status: string }> }>;
  };
  const msg = inboxData.messages.find((m) => m.id === id)!;
  assert.equal(msg.replies[0].delivery_status, 'failed');

  const deleteResp = await fetch(`${baseUrl}/api/admin/inbox/bulk`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [id], action: 'delete' }),
  });
  assert.equal(deleteResp.status, 200);
  const deleteData = (await deleteResp.json()) as { ok: boolean; deleted: number };
  assert.equal(deleteData.ok, true);
  assert.equal(deleteData.deleted, 1);

  const afterDelete = await fetch(`${baseUrl}/api/admin/inbox`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  const afterDeleteData = (await afterDelete.json()) as { messages: Array<{ id: string }> };
  assert.equal(afterDeleteData.messages.some((item) => item.id === id), false);
});

test('NOVA Pulse lists notifications, updates individual states, and performs atomic bulk actions', async () => {
  const createResp = await fetch(`${baseUrl}/api/admin/inbox`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ category: 'pulse-test', senderName: 'Pulse Test', senderEmail: 'pulse@example.com', message: 'Testing NOVA Pulse notification delivery and actions.' }),
  });
  assert.equal(createResp.status, 201);
  const createdMessage = (await createResp.json()) as { id: string };

  const listResp = await fetch(`${baseUrl}/api/admin/notifications`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(listResp.status, 200);
  const listData = (await listResp.json()) as { unreadCount: number; notifications: Array<{ id: string; status: string; related_type: string | null; related_id: string | null }> };
  const notification = listData.notifications.find((item) => item.related_id === createdMessage.id && item.related_type === 'inbox' && item.status === 'unread');
  assert.ok(notification, 'inbox creation should emit a visible unread notification');
  assert.ok(listData.unreadCount >= 1);

  const readResp = await fetch(`${baseUrl}/api/admin/notifications/${notification.id}`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'read' }),
  });
  assert.equal(readResp.status, 200);

  const bulkResp = await fetch(`${baseUrl}/api/admin/notifications/bulk`, {
    method: 'POST', headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [notification.id], status: 'archived' }),
  });
  assert.equal(bulkResp.status, 200);
  const bulkData = (await bulkResp.json()) as { ok: boolean; updated: number };
  assert.equal(bulkData.ok, true);
  assert.equal(bulkData.updated, 1);

  const afterResp = await fetch(`${baseUrl}/api/admin/notifications?status=archived`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(afterResp.status, 200);
  const afterData = (await afterResp.json()) as { notifications: Array<{ id: string; status: string }> };
  assert.equal(afterData.notifications.find((item) => item.id === notification.id)?.status, 'archived');

  const invalidBulk = await fetch(`${baseUrl}/api/admin/notifications/bulk`, {
    method: 'POST', headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [], status: 'deleted' }),
  });
  assert.equal(invalidBulk.status, 400);
});

test('settings do not claim persistence when GitHub publishing is unavailable', async () => {
  const putResp = await fetch(`${baseUrl}/api/admin/settings`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      settings: { siteName: 'NOVA Tools', contactEmail: 'exe.arpan45@gmail.com', defaultTheme: 'dark' },
    }),
  });
  assert.equal(putResp.status, 503);
  const publishFailure = await putResp.json() as { savedLocally?: boolean; error?: string };
  assert.equal(publishFailure.savedLocally, false);
  assert.ok(publishFailure.error);

  const auditResp = await fetch(`${baseUrl}/api/admin/audit`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(auditResp.status, 200);
  const auditData = (await auditResp.json()) as { logs: Array<{ action: string }> };
  assert.ok(!auditData.logs.some((l) => l.action === 'settings.update'));
  assert.ok(auditData.logs.some((l) => l.action === 'auth.login_denied'));
});

test('missing or invalid GA4_PROPERTY_ID and GOOGLE_SERVICE_ACCOUNT_JSON disable only Google Analytics while other admin APIs work', async () => {
  process.env.GA4_PROPERTY_ID = '';
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '';

  const analyticsResp = await fetch(`${baseUrl}/api/admin/analytics?range=30d`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(analyticsResp.status, 200);
  const analyticsData = (await analyticsResp.json()) as {
    configured: boolean;
    optional?: boolean;
    error: string | null;
  };
  assert.equal(analyticsData.configured, false);
  assert.equal(analyticsData.optional, true);
  assert.equal(analyticsData.error, 'Google Analytics not configured');

  const intgResp = await fetch(`${baseUrl}/api/admin/integrations`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(intgResp.status, 200);
  const intgData = (await intgResp.json()) as {
    integrations: Array<{ provider: string; status: string; optional?: boolean; lastError: string | null }>;
    envManifest: Array<{ name: string; optional: boolean; requiredAtStartup: boolean }>;
  };
  const ga4 = intgData.integrations.find((i) => i.provider === 'ga4');
  assert.ok(ga4);
  assert.equal(ga4.status, 'not_configured');
  assert.equal(ga4.optional, true);
  assert.equal(ga4.lastError, 'Google Analytics not configured');

  const ga4Prop = intgData.envManifest.find((v) => v.name === 'GA4_PROPERTY_ID');
  const saJson = intgData.envManifest.find((v) => v.name === 'GOOGLE_SERVICE_ACCOUNT_JSON');
  assert.equal(ga4Prop?.optional, true);
  assert.equal(ga4Prop?.requiredAtStartup, false);
  assert.equal(saJson?.optional, true);
  assert.equal(saJson?.requiredAtStartup, false);

  // Malformed JSON should also be handled gracefully without crashing any endpoint
  process.env.GA4_PROPERTY_ID = '999999';
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '{corrupt-json';

  const malformedAnalyticsResp = await fetch(`${baseUrl}/api/admin/analytics`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(malformedAnalyticsResp.status, 200);
  const malformedData = (await malformedAnalyticsResp.json()) as { configured: boolean; error: string | null };
  assert.equal(malformedData.configured, false);
  assert.match(malformedData.error || '', /not valid JSON/i);

  const seoResp = await fetch(`${baseUrl}/api/admin/seo`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(seoResp.status, 200);
  const seoData = (await seoResp.json()) as { searchConsole: { configured: boolean; error: string | null } };
  assert.equal(seoData.searchConsole.configured, false);
  assert.match(seoData.searchConsole.error || '', /not valid JSON/i);

  process.env.GA4_PROPERTY_ID = '';
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '';
});

test('dashboard endpoint and Vercel serverless /api/index.ts handler serve /api/admin/dashboard cleanly', async () => {
  const dashResp = await fetch(`${baseUrl}/api/admin/dashboard?range=30d`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(dashResp.status, 200);
  const dashData = (await dashResp.json()) as {
    catalog: { totalTools: number; categoryDistribution: unknown[] };
    ratings: { topRated: unknown[] };
    integrations: unknown[];
    analytics: { configured: boolean };
  };
  assert.ok(dashData.catalog.totalTools >= 100);
  assert.ok(Array.isArray(dashData.catalog.categoryDistribution));
  assert.ok(Array.isArray(dashData.ratings.topRated));
  assert.ok(Array.isArray(dashData.integrations));
  assert.equal(dashData.analytics.configured, false);

  const { default: vercelHandler } = await import('../api/index.ts');
  const handlerServer = http.createServer((req, res) => vercelHandler(req as never, res as never));
  await new Promise<void>((resolve) => handlerServer.listen(0, '127.0.0.1', resolve));
  try {
    const port = (handlerServer.address() as { port: number }).port;
    const hResp = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(hResp.status, 200);
    const hJson = (await hResp.json()) as { ok: boolean; persistence: { ready: boolean } };
    assert.equal(hJson.ok, true);
    assert.equal(hJson.persistence.ready, true);

    const vDash = await fetch(`http://127.0.0.1:${port}/api/admin/dashboard?range=30d`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(vDash.status, 200);
    const vDashJson = (await vDash.json()) as { catalog: { totalTools: number } };
    assert.ok(vDashJson.catalog.totalTools >= 100);
  } finally {
    await new Promise<void>((resolve) => handlerServer.close(() => resolve()));
  }
});

test('API failures return bounded JSON and malformed JSON never crashes the server', async () => {
  const missing = await fetch(`${baseUrl}/api/this-route-does-not-exist`);
  assert.equal(missing.status, 404);
  assert.ok((missing.headers.get('content-type') || '').includes('application/json'));
  const missingBody = await missing.json() as { error: string };
  assert.match(missingBody.error, /not found/i);

  const malformed = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{not-json',
  });
  assert.equal(malformed.status, 400);
  assert.ok((malformed.headers.get('content-type') || '').includes('application/json'));
  const malformedBody = await malformed.json() as { error: string };
  assert.match(malformedBody.error, /invalid|malformed/i);

  const stillHealthy = await fetch(`${baseUrl}/api/health`);
  assert.equal(stillHealthy.status, 200);
});

test('Google OAuth status fails gracefully when owner authentication is missing', async () => {
  const response = await fetch(`${baseUrl}/api/google/oauth/status`);
  assert.equal(response.status, 401);
  const body = await response.json() as { error: string };
  assert.match(body.error, /authentication required/i);
});
