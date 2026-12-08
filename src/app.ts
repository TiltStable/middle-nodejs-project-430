import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';

import { registerErrorHandler } from './errors.ts';

export interface CreateAppOptions {
  publicDir?: string;
  logger?: boolean;
}

export function createApp(options: CreateAppOptions = {}) {
  const publicDir = options.publicDir ?? path.resolve(import.meta.dirname, '../public');
  // Fail fast: @fastify/static only warns about a missing root, and without the
  // built frontend every page would silently degrade to a plain-text 404
  if (!existsSync(publicDir) || !statSync(publicDir).isDirectory()) {
    throw new Error(`publicDir does not exist or is not a directory: ${publicDir}`);
  }

  const app = Fastify({ logger: options.logger ?? true });

  app.register(fastifyStatic, { root: publicDir });

  app.get('/api/health', async () => ({ status: 'ok' }));

  registerErrorHandler(app);

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/')) {
      reply.code(404).send({ code: 'not_found', message: 'Unknown endpoint' });

      return;
    }

    reply.sendFile('index.html');
  });

  return app;
}
