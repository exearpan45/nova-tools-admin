import { createApp } from '../../server.ts';

// Route admin API requests through the same Express router used by local development.
process.env.NOVA_DB_PATH ||= '/tmp/nova-control-center.db';

const app = createApp();

export default app;
