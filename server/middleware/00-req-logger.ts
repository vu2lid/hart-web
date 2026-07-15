// server/middleware/00-req-logger.ts
import { H3Event, defineEventHandler } from 'h3';
import { randomUUID } from 'node:crypto';

export default defineEventHandler(async (event: H3Event) => {
  const cfg = useRuntimeConfig();
  const verbose = (cfg as any).verbose ?? true;
  if (!verbose) return;
  const id = event.node.req.headers['x-request-id']?.toString() || randomUUID();
  (event.context as any).reqId = id;

  const { method, url } = event.node.req;
  const start = Date.now();

  // log request line (avoid dumping full body by default)
  console.log(`[api] (${id}) → ${method} ${url}`);

  // when response finishes, log status and duration
  event.node.res.on('finish', () => {
    const ms = Date.now() - start;
    const status = event.node.res.statusCode;
    console.log(`[api] (${id}) ← ${status} ${method} ${url} ${ms}ms`);
  });
});
