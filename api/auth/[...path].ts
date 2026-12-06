import { createApp } from '../../server.ts';

// Keep the SQLite file in Vercel's writable temporary directory.
// This is suitable for bringing the API online, but is not durable storage.
process.env.NOVA_DB_PATH ||= '/tmp/nova-control-center.db';

const app = createApp();

export default app;
