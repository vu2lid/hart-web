import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import handler from '../server/routes/files/[name]';
import { wrapHandlerAsServer } from './_utils';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';

function request(server: http.Server, path: string) {
  return new Promise<{ status: number; body: Buffer; headers: http.IncomingHttpHeaders }>(
    (resolve) => {
      const req = http.request(
        { method: 'GET', path, host: '127.0.0.1', port: (server.address() as any).port },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () =>
            resolve({
              status: res.statusCode || 0,
              body: Buffer.concat(chunks),
              headers: res.headers,
            }),
          );
        },
      );
      req.end();
    },
  );
}

describe('files route', () => {
  let dir: string;
  let server: http.Server;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'hart-out-'));
    // minimal PNG header with IHDR/IEND (valid tiny transparent image)
    const png = Buffer.from(
      '89504e470d0a1a0a0000000d4948445200000001000000010806000000' +
        '1f15c4890000000a49444154789c6300010000050001' +
        '0d0a2db40000000049454e44ae426082',
      'hex',
    );
    writeFileSync(join(dir, '00010-42-deadbeef.png'), png);

    // monkey patch runtimeConfig.outDir at handler time
    (global as any).useRuntimeConfig = () => ({ outDir: dir });

    server = wrapHandlerAsServer(handler, '/:name');
    await new Promise<void>((r) => server.listen(0, r));
  });

  afterAll(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('returns 200 for a valid existing file', async () => {
    const res = await request(server, '/00010-42-deadbeef.png');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/image\/png/);
    expect(res.body.length).toBeGreaterThan(0);
  });

  it('returns 404 for a missing file', async () => {
    const res = await request(server, '/00011-42-deadbeef.png');
    expect(res.status).toBe(404);
  });

  it('returns 400 for invalid name', async () => {
    // Must stay a single path segment (%2F, not a literal /) so the request
    // actually reaches the handler's own regex check via the dynamic :name
    // route, instead of failing to match the route at all (which returns a
    // router-level 404 before the handler ever runs - verified against the
    // real server: a literal '/../etc/passwd' 404s, '..%2Fetc%2Fpasswd' 400s).
    const res = await request(server, '/..%2Fetc%2Fpasswd');
    expect(res.status).toBe(400);
  });
});
