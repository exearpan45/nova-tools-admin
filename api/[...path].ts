import { createApp } from '../server.ts';

// Vercel serverless functions have a read-only project filesystem.
// /tmp is writable but ephemeral; use this adapter for preview/testing only
// until the admin data layer is migrated to persistent storage.
process.env.NOVA_DB_PATH ||= '/tmp/nova-control-center.db';

const app = createApp();

export default app;
