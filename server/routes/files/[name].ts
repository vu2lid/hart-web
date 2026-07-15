// server/routes/files/[name].ts
import { createReadStream, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  H3Event,
  setHeader,
  setResponseStatus,
  sendStream,
  getRouterParam,
  defineEventHandler,
} from 'h3';

function extractName(event: H3Event): string {
  return getRouterParam(event, 'name') ?? '';
}

const NAME_RE = /^[0-9]{5,}-[0-9]+-[0-9a-f]{8}\.png$/i;

export default defineEventHandler((event: H3Event) => {
  const method = (event.node.req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    setResponseStatus(event, 405);
    setHeader(event, 'Allow', 'GET, HEAD');
    return { ok: false, error: 'method_not_allowed' };
  }

  const cfg = useRuntimeConfig();
  const name = extractName(event);

  if (!NAME_RE.test(name)) {
    setResponseStatus(event, 400);
    return { ok: false, error: 'bad_request' };
  }

  const outDir = cfg.outDir as string;

  const full = join(outDir, name);

  let st;
  try {
    st = statSync(full);
    if (!st.isFile()) throw new Error('not a file');
  } catch {
    setResponseStatus(event, 404);
    return { ok: false, error: 'not_found' };
  }

  // Common headers for both GET + HEAD
  setHeader(event, 'Content-Type', 'image/png');
  setHeader(event, 'Cache-Control', 'public, max-age=86400, immutable');
  setHeader(event, 'Content-Length', String(st.size));

  // ✅ Explicit HEAD handling: force 200 and end
  if ((event.node.req.method || '').toUpperCase() === 'HEAD') {
    setResponseStatus(event, 200);
    event.node.res.end();
    return;
  }

  // Normal GET
  setResponseStatus(event, 200);
  return sendStream(event, createReadStream(full));
});
