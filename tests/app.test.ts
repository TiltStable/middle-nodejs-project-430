import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.ts';

let publicDir: string;

beforeAll(() => {
  publicDir = mkdtempSync(path.join(tmpdir(), 'bp430-static-'));
  mkdirSync(path.join(publicDir, 'assets'));
  writeFileSync(
    path.join(publicDir, 'index.html'),
    '<!doctype html><html><body>fixture-home</body></html>',
  );
  writeFileSync(path.join(publicDir, 'assets', 'app.css'), 'body { color: red; }');
});

afterAll(() => {
  rmSync(publicDir, { recursive: true, force: true });
});

describe('app', () => {
  it('throws when publicDir does not exist (fail fast on a missing build)', () => {
    expect(() =>
      createApp({ publicDir: path.resolve('definitely-missing-dir'), logger: false }),
    ).toThrow(/publicDir does not exist/);
  });

  it('GET /api/health responds 200 with {"status": "ok"}', async () => {
    const app = createApp({ publicDir, logger: false });

    const response = await app.inject({ method: 'GET', url: '/api/health' });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('unknown /api/ path responds 404 with a JSON error', async () => {
    const app = createApp({ publicDir, logger: false });

    const response = await app.inject({ method: 'GET', url: '/api/unknown' });
    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ code: 'not_found', message: 'Unknown endpoint' });
  });

  it('serves index.html for non-API paths (SPA fallback)', async () => {
    const app = createApp({ publicDir, logger: false });

    const response = await app.inject({ method: 'GET', url: '/lookup' });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.body).toContain('fixture-home');
  });

  it('serves index.html at / (direct SPA entry)', async () => {
    const app = createApp({ publicDir, logger: false });

    const response = await app.inject({ method: 'GET', url: '/' });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.body).toContain('fixture-home');
  });

  it('serves index.html at /booking/<id> (direct SPA entry)', async () => {
    const app = createApp({ publicDir, logger: false });

    const response = await app.inject({ method: 'GET', url: '/booking/42' });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.body).toContain('fixture-home');
  });

  it('serves static assets as files, not index.html', async () => {
    const app = createApp({ publicDir, logger: false });

    const response = await app.inject({ method: 'GET', url: '/assets/app.css' });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/css');
    expect(response.body).toContain('color: red');
  });

  // Path traversal (curl --path-as-is /../x → 403 forbidden) is not reachable
  // through app.inject: WHATWG URL normalization collapses ../ and %2e%2e
  // before the request reaches Fastify. Covered by the manual curl checklist.

  it('responds with a JSON error for an unsupported method on a known endpoint', async () => {
    const app = createApp({ publicDir, logger: false });

    const response = await app.inject({ method: 'DELETE', url: '/api/health' });
    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ code: 'not_found', message: 'Unknown endpoint' });
  });
});
