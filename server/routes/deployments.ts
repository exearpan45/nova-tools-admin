import { Router } from 'express';
import type { Request, Response } from 'express';
import { requireOwner } from '../auth.ts';

type VercelDeployment = {
  uid?: string; id?: string; url?: string; name?: string; state?: string; target?: string;
  created?: number; ready?: number; meta?: Record<string, string>;
};

export function createDeploymentRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (_req: Request, res: Response) => {
    const token = process.env.VERCEL_TOKEN?.trim();
    const projectId = process.env.VERCEL_PROJECT_ID?.trim() || 'prj_b8wcobhHKuMqkz9mirdH0pb4HYrD';
    const teamId = process.env.VERCEL_TEAM_ID?.trim();
    const healthUrl = 'https://nova-tools-admin.vercel.app/';
    const checkedAt = new Date().toISOString();

    const healthPromise = fetch(healthUrl, { method: 'GET', signal: AbortSignal.timeout(7000) })
      .then((response) => ({ ok: response.ok, status: response.status, checkedAt, url: healthUrl }))
      .catch((error) => ({ ok: false, status: null, checkedAt, url: healthUrl, error: error instanceof Error ? error.message : 'Health request failed' }));

    if (!token) {
      const health = await healthPromise;
      res.json({ configured: false, message: 'VERCEL_TOKEN is not configured on the admin server. Public site reachability is checked separately.', projectId, deployments: [], health });
      return;
    }

    try {
      const query = new URLSearchParams({ projectId, limit: '20' });
      if (teamId) query.set('teamId', teamId);
      const response = await fetch(`https://api.vercel.com/v6/deployments?${query.toString()}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(9000),
      });
      if (!response.ok) {
        const health = await healthPromise;
        res.status(response.status === 401 || response.status === 403 ? 502 : 503).json({
          configured: true, message: `Vercel API returned HTTP ${response.status}. Check token permissions and project access.`, projectId, deployments: [], health,
        });
        return;
      }
      const payload = await response.json() as { deployments?: VercelDeployment[] };
      const deployments = (payload.deployments || []).map((item) => ({
        id: item.uid || item.id || '',
        url: item.url ? `https://${item.url}` : null,
        state: item.state || 'UNKNOWN',
        target: item.target || 'preview',
        createdAt: item.created ? new Date(item.created).toISOString() : null,
        readyAt: item.ready ? new Date(item.ready).toISOString() : null,
        durationMs: item.ready && item.created ? Math.max(0, item.ready - item.created) : null,
        commitSha: item.meta?.githubCommitSha || item.meta?.githubCommitOrg || null,
        commitMessage: item.meta?.githubCommitMessage || null,
        branch: item.meta?.githubCommitRef || null,
      }));
      const health = await healthPromise;
      res.setHeader('Cache-Control', 'no-store');
      res.json({ configured: true, projectId, checkedAt, deployments, health });
    } catch (error) {
      const health = await healthPromise;
      res.status(503).json({ configured: true, message: error instanceof Error ? error.message : 'Unable to load Vercel deployments.', projectId, deployments: [], health });
    }
  });

  return router;
}
