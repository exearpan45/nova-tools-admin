import 'dotenv/config';
import express from 'express';
import { createApiRouter } from './routes/admin.ts';
import { getDb } from './db.ts';
import { createOperationsRouter } from './routes/operations.ts';
import { createDeploymentRouter } from './routes/deployments.ts';
import { createGoogleOAuthRouter } from './googleOAuth.ts';

// Express 4 does not forward rejected async route-handler promises automatically.
function hardenRouter(router: ReturnType<typeof express.Router>): void {
  const stack = (router as unknown as { stack?: Array<Record<string, any>> }).stack || [];
  for (const layer of stack) {
    if (layer.route?.stack) {
      for (const routeLayer of layer.route.stack as Array<Record<string, any>>) {
        const handler = routeLayer.handle;
        if (typeof handler !== 'function' || handler.__novaAsyncWrapped || handler.length === 4) continue;
        const wrapped = function (req: express.Request, res: express.Response, next: express.NextFunction) {
          try {
            const result = handler(req, res, next);
            if (result && typeof result.then === 'function') result.catch(next);
          } catch (error) { next(error); }
        };
        (wrapped as any).__novaAsyncWrapped = true;
        routeLayer.handle = wrapped;
      }
    } else if (layer.handle?.stack) {
      hardenRouter(layer.handle as ReturnType<typeof express.Router>);
    }
  }
}

export function createApp() {
  getDb();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const googleRouter = createGoogleOAuthRouter();
  const apiRouter = createApiRouter();
  const operationsRouter = createOperationsRouter();
  const deploymentRouter = createDeploymentRouter();
  [googleRouter, apiRouter, operationsRouter, deploymentRouter].forEach(hardenRouter);
  app.use('/api/google/oauth', googleRouter);
  app.use('/api', apiRouter);
  app.use('/api', operationsRouter);
  app.use('/api/admin/deployments', deploymentRouter);

  // Unmatched API routes must always return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) return;
    const status = typeof err === 'object' && err !== null && 'status' in err && Number.isInteger(Number((err as { status: unknown }).status))
      ? Number((err as { status: unknown }).status) : 500;
    const safeStatus = status >= 400 && status <= 599 ? status : 500;
    const message = safeStatus === 400 ? 'Request body is invalid or malformed.'
      : safeStatus === 413 ? 'Request payload is too large.'
      : safeStatus >= 500 ? 'The service is temporarily unavailable. Please retry.'
      : (err instanceof Error ? err.message : 'Request failed.');
    if (safeStatus >= 500) console.error('[api] request failed', { method: req.method, path: req.path, error: err instanceof Error ? err.message : 'unknown' });
    res.status(safeStatus).json({ error: message, retryable: safeStatus === 429 || safeStatus >= 500 });
  });

  return app;
}
