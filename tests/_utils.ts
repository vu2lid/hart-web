import { createApp, createRouter, eventHandler, toNodeListener } from 'h3';
import { createServer } from 'node:http';

// `path` may contain h3 router params (e.g. '/:name'), which requires h3's
// actual router (createRouter) to populate them — plain app.use(path, ...)
// only does prefix matching and never fills getRouterParam(). Defaults to a
// flat root mount for handlers (like generate.post) that don't need params.
export function wrapHandlerAsServer(handler: any, path = '/') {
  const app = createApp();
  if (path === '/') {
    app.use('/', eventHandler(handler));
  } else {
    // h3's Router has no .all() — register the methods the file-serving
    // handler itself supports (it does its own GET/HEAD/405 branching).
    const router = createRouter();
    const wrapped = eventHandler(handler);
    router.get(path, wrapped);
    router.head(path, wrapped);
    app.use(router);
  }
  const server = createServer(toNodeListener(app));
  return server;
}
