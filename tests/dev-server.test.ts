import { get } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';

let server: ViteDevServer, address: AddressInfo;
const cacheDir = mkdtempSync(join(tmpdir(), 'dev-server-'));
beforeAll(async () => {
  server = await createServer({ configFile: fileURLToPath(new URL('../web/vite.config.ts', import.meta.url)), cacheDir, logLevel: 'silent', optimizeDeps: { noDiscovery: true, include: [] }, server: { port: 0, ws: false } });
  await server.listen(); address = server.httpServer!.address() as AddressInfo;
});
afterAll(async () => { await server?.close(); rmSync(cacheDir, { recursive: true, force: true }); });

// node:http sends the path as written; fetch would resolve the "../" first
const ask = (path: string) => new Promise<{ status?: number; body: string }>((ok, no) => {
  get({ host: address.address, port: address.port, path }, (r) => { let body = ''; r.on('data', (d) => (body += d)).on('end', () => ok({ status: r.statusCode, body })); }).on('error', no);
});

it('does not serve files outside the tiles', async () => {
  const r = await ask('/city/../../../package.json');
  expect(r.status).toBe(404); expect(r.body).not.toContain('dependencies');
});

it('answers this computer only', () => { expect(['127.0.0.1', '::1']).toContain(address.address); });
