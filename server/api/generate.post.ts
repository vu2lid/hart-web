// server/api/generate.post.ts
import { spawn } from 'node:child_process';
import { H3Event, readBody, defineEventHandler, setResponseStatus } from 'h3';
import { tryAcquire } from '../utils/mutex';

interface ReqBody {
  prompt?: string;
  seed?: number;
  embedMetadata?: boolean;
}

function isPrintableAsciiOrUnicode(s: string): boolean {
  // Basic safeguard: reject control chars except tab/newline/carriage return
  // (Nitro/H3 already handles JSON, this is just extra hygiene)
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 9 || c === 10 || c === 13) continue; // \t \n \r
    if (c < 32) return false;
  }
  return true;
}

export default defineEventHandler(async (event: H3Event) => {
  const cfg = useRuntimeConfig();
  const startedAt = Date.now();

  // Single-run lock (queue size = 1), atomic try
  const release = tryAcquire();
  if (!release) {
    setResponseStatus(event, 429);
    return { ok: false, error: 'busy' };
  }

  try {
    const body = (await readBody(event)) as ReqBody;
    const rawPrompt = (body?.prompt ?? '').toString();
    const prompt = rawPrompt.trim();
    const maxLen = Number(cfg.maxPromptLen || 600);

    if (!prompt) {
      setResponseStatus(event, 400);
      return { ok: false, error: 'bad_request', details: 'prompt_required' };
    }
    if (prompt.length > maxLen) {
      setResponseStatus(event, 400);
      return { ok: false, error: 'bad_request', details: 'prompt_too_long' };
    }
    if (!isPrintableAsciiOrUnicode(prompt)) {
      setResponseStatus(event, 400);
      return { ok: false, error: 'bad_request', details: 'prompt_invalid_chars' };
    }

    // Seed: default 42; clamp to int32 range
    let seed = Number.isInteger(body?.seed as number) ? Number(body!.seed) : 42;
    if (!Number.isSafeInteger(seed)) {
      setResponseStatus(event, 400);
      return { ok: false, error: 'bad_request', details: 'seed_invalid' };
    }
    const INT32_MIN = -2147483648;
    const INT32_MAX = 2147483647;
    if (seed < INT32_MIN) seed = INT32_MIN;
    if (seed > INT32_MAX) seed = INT32_MAX;

    const embedMetadata = body?.embedMetadata !== false; // default true

    // Build args (array, no shell)
    const args = [
      '--model_path',
      cfg.modelPath as string,
      '--text_model_path',
      cfg.textModelPath as string,
      '--prompt',
      prompt,
      '--seed',
      String(seed),
    ];
    if (!embedMetadata) args.push('--no_embed_metadata');

    const reqId = (event.context as any).reqId || 'no-id';
    console.log(`[gen] (${reqId}) start seed=${seed} meta=${embedMetadata} len=${prompt.length}`);

    // Spawn the host-installed wrapper (Phase 1 runs on host)
    const child = spawn('hart-txt2img', args, { stdio: ['ignore', 'pipe', 'pipe'] });

    const saved: string[] = [];
    let outBuf = '';
    let errBuf = '';
    let timedOut = false;
    // Track how far into outBuf we've already scanned so extract() never
    // re-processes the same region twice (avoids duplicate entries in saved[]).
    let parsedUpTo = 0;

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    // Scan only the unprocessed tail of outBuf for "saved: /path/to.png" lines.
    const SAVED_RE = /^saved:\s+(.+?\.png)\s*$/gim;
    const extract = () => {
      SAVED_RE.lastIndex = parsedUpTo;
      let m: RegExpExecArray | null;
      while ((m = SAVED_RE.exec(outBuf)) !== null) {
        saved.push(m[1]);
        console.log(`[gen] (${reqId}) saved: ${m[1]}`);
      }
      parsedUpTo = outBuf.length;
    };

    child.stdout.on('data', (chunk: string) => {
      // Step back by one line-length guard so a line split across chunks isn't missed.
      if (outBuf.length > 64 * 1024) {
        const drop = outBuf.length - 32 * 1024;
        outBuf = outBuf.slice(drop);
        parsedUpTo = Math.max(0, parsedUpTo - drop);
        SAVED_RE.lastIndex = Math.max(0, SAVED_RE.lastIndex - drop);
      }
      outBuf += chunk;
      extract();
    });
    child.stderr.on('data', (chunk: string) => {
      errBuf += chunk;
      if (errBuf.length > 64 * 1024) errBuf = errBuf.slice(-32 * 1024);
    });

    // Timeout logic
    const timeoutMs = Number(cfg.timeoutSecs || 300) * 1000;
    const killer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGKILL');
      } catch {}
    }, timeoutMs);

    const exitCode: number = await new Promise((resolve) => {
      child.on('close', (code) => resolve(code ?? 1));
    });
    clearTimeout(killer);

    // One last parse pass (in case the final chunk arrived just before 'close')
    extract();

    console.log(
      `[gen] (${reqId}) exit=${exitCode} timeout=${timedOut} duration=${Date.now() - startedAt}ms`,
    );
    if (exitCode !== 0) {
      setResponseStatus(event, timedOut ? 504 : 500);
      console.warn(`[gen] (${reqId}) stderr:\n${(errBuf || '').slice(0, 4000)}`);
      return { ok: false, error: timedOut ? 'timeout' : 'generation_failed' };
    }

    const last = saved.length ? saved[saved.length - 1] : null;
    if (!last) {
      setResponseStatus(event, 500);
      return { ok: false, error: 'generation_failed' };
    }

    // Convert absolute path to filename and public URL
    const name = last.split('/').pop() as string;
    const fileUrl = `/files/${name}`;

    setResponseStatus(event, 200);
    return {
      ok: true,
      file: fileUrl,
      prompt,
      seed,
      embedMetadata,
      duration_ms: Date.now() - startedAt,
    };
  } catch {
    setResponseStatus(event, 500);
    return { ok: false, error: 'server_error' };
  } finally {
    release();
  }
});
