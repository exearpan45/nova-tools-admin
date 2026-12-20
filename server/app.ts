import 'dotenv/config';
import express from 'express';
import { createApiRouter } from './routes/admin.ts';
import { getDb } from './db.ts';
import { createOperationsRouter } from './routes/operations.ts';
import { createDeploymentRouter } from './routes/deployments.ts';
import { createGoogleOAuthRouter } from './googleOAuth.ts';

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

  app.use('/api/google/oauth', createGoogleOAuthRouter());
  app.use('/api', createApiRouter());
  app.use('/api', createOperationsRouter());
  app.use('/api/admin/deployments', createDeploymentRouter());

  // Unmatched API routes must always return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
