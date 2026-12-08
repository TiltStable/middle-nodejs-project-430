import { createApp } from './app.ts';

const port = process.env.PORT ? Number(process.env.PORT) : 8080;

const app = createApp();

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
