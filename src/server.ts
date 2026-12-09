import { loadDotEnv } from './lib/env.ts';
import { initMonitoring } from './lib/monitoring.ts';
import { createDb } from './db/index.ts';
import { createApp } from './app.ts';

loadDotEnv();
initMonitoring();
const db = createDb(process.env.DATABASE_URL);

const port = process.env.PORT ? Number(process.env.PORT) : 8080;

const app = createApp({ db });

try {
  await app.listen({ port, host: '0.0.0.0' });
  const address = app.server.address();
  const display =
    typeof address === 'string' ? address : `http://${address?.address}:${address?.port}`;
  console.log(`Server listening at ${display}`);
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}
