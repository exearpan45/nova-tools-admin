import { createApp } from '../../server.ts';

// Explicit nested handler for all /api/admin/* endpoints.
// Keep the serverless database file in Vercel's writable temporary directory.
process.env.NOVA_DB_PATH ||= '/tmp/nova-control-center.db';

const app = createApp();

export default app;
