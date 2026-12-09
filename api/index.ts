import type { Request, Response } from 'express';
import { createApp } from '../server/app.ts';

let cachedApp: ReturnType<typeof createApp> | null = null;

export default function handler(req: Request, res: Response) {
  if (!cachedApp) {
    cachedApp = createApp();
  }
  if (req.url && !req.url.startsWith('/api')) {
    req.url = req.url.startsWith('/') ? `/api${req.url}` : `/api/${req.url}`;
  }
  return cachedApp(req, res);
}
