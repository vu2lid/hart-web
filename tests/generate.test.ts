import { describe, it, expect, vi, beforeEach } from 'vitest';
import handler from '../server/api/generate.post';
import { wrapHandlerAsServer } from './_utils';
import http from 'node:http';
import { Readable } from 'node:stream';

function post(server: http.Server, body: any) {
  const data = Buffer.from(JSON.stringify(body));
  return new Promise<{ status: number; json: any }>((resolve) => {
    const req = http.request(
      {
        method: 'POST',
        path: '/',
        host: '127.0.0.1',
        port: (server.address() as any).port,
        headers: { 'content-type': 'application/json', 'content-length': data.length },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode || 0,
            json: JSON.parse(Buffer.concat(chunks).toString('utf8')),
          }),
        );
      },
    );
    req.write(data);
    req.end();
  });
}

vi.mock('node:child_process', async () => {
  return {
    spawn: vi.fn(() => {
      // Fake child process with stdout/stderr streams
      const stdout = new Readable({ read() {} });
      const stderr = new Readable({ read() {} });
      const events: Record<string, Function[]> = {};
      const child: any = {
        stdout,
        stderr,
        kill: vi.fn(),
        on: (evt: string, cb: any) => {
          (events[evt] ||= []).push(cb);
        },
      };

      // Emit two saved lines, then close
      setTimeout(() => {
        stdout.emit('data', 'saved: /workspace/outputs/hart_samples/00009-1-aaaaaaaa.png\n');
        stdout.emit('data', 'noise\nsaved: /workspace/outputs/hart_samples/00010-1-bbbbbbbb.png\n');
        (events['close'] || []).forEach((cb) => cb(0));
      }, 5);

      return child;
    }),
  };
});

describe('generate.post', () => {
  beforeEach(() => {
    (global as any).useRuntimeConfig = () => ({
      modelPath: '/workspace/models/hart-0.7b-1024px/llm',
      textModelPath: '/workspace/models/Qwen2-VL-1.5B-Instruct',
      outDir: '/data/hart/outputs/hart_samples',
      maxPromptLen: 600,
      queueSize: 1,
      timeoutSecs: 5,
      verbose: false,
    });
  });

  it('validates prompt presence', async () => {
    const server = wrapHandlerAsServer(handler);
    await new Promise<void>((r) => server.listen(0, r));
    const res = await post(server, { prompt: '' });
    expect(res.status).toBe(400);
    expect(res.json.error).toBe('bad_request');
    server.close();
  });

  it('returns last saved file on success', async () => {
    const server = wrapHandlerAsServer(handler);
    await new Promise<void>((r) => server.listen(0, r));
    const res = await post(server, { prompt: 'ok', seed: 1 });
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.file).toBe('/files/00010-1-bbbbbbbb.png');
    server.close();
  });

  it('busy lock returns 429', async () => {
    // First request acquires the lock and never completes (override spawn to hang)
    const { spawn } = await import('node:child_process');
    (spawn as any).mockImplementationOnce(() => {
      const stdout = new Readable({ read() {} });
      const stderr = new Readable({ read() {} });
      return { stdout, stderr, kill: vi.fn(), on: () => {} };
    });

    const server = wrapHandlerAsServer(handler);
    await new Promise<void>((r) => server.listen(0, r));
    const p1 = post(server, { prompt: 'hold', seed: 2 });
    const p2 = post(server, { prompt: 'second', seed: 3 }); // should see 429 because lock is held
    const r2 = await p2;
    expect(r2.status).toBe(429);
    server.close();
  });
});
