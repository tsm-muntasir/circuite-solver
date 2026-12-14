import { loadConfig } from './config/env.js';
import { HttpError } from './http/HttpError.js';
import { createHostCheck } from './http/hostCheck.js';
import { createRateLimiter } from './http/rateLimit.js';
import {
  readJsonBody, Reply, sendError, sendJson,
} from './http/respond.js';
import { serveStatic } from './http/staticFiles.js';
import { CircuitRepository } from './repositories/circuitRepository.js';
import { createRouter } from './routes/index.js';
import { createCircuitService } from './services/circuitService.js';
import { simulationService } from './services/simulationService.js';

/**
 * Composes repositories, services and routes into a Node request listener.
 * Nothing here opens a socket, so tests can mount it on an ephemeral port.
 */
export function createApp(configOverrides = {}) {
  const config = loadConfig(process.env, configOverrides);
  const circuitService = createCircuitService(new CircuitRepository(config.dataDir));
  const router = createRouter({ circuitService, simulationService });
  const allow = createRateLimiter(config.rateLimitPerMinute);
  const hostAllowed = createHostCheck(config);

  async function handleApi(req, res, url) {
    if (!allow(req.socket.remoteAddress || 'unknown')) throw new HttpError(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.');
    const { handler, params } = router.match(req.method, url.pathname);
    const body = ['POST', 'PUT'].includes(req.method) ? await readJsonBody(req, config.maxBodyBytes) : undefined;
    const out = await handler({ params, body, query: url.searchParams });
    if (out instanceof Reply) {
      if (out.status === 204) { res.writeHead(204); res.end(); return; }
      sendJson(req, res, out.status, out.body);
      return;
    }
    sendJson(req, res, 200, out);
  }

  async function handleStatic(req, res, url) {
    if (!config.serveFrontend || !['GET', 'HEAD'].includes(req.method)) throw HttpError.notFound();
    const found = url.pathname.startsWith('/shared/')
      ? await serveStatic(req, res, config.sharedDir, url.pathname.slice('/shared/'.length))
      : await serveStatic(req, res, config.frontendDir, url.pathname.slice(1));
    if (!found) throw HttpError.notFound(`Not found: ${url.pathname}`);
  }

  return {
    config,
    async handle(req, res) {
      const started = process.hrtime.bigint();
      res.on('finish', () => {
        if (config.logLevel === 'silent') return;
        const ms = Number(process.hrtime.bigint() - started) / 1e6;
        console.log(`${req.method} ${req.url} ${res.statusCode} ${ms.toFixed(1)}ms`);
      });
      try {
        if (!hostAllowed(req.headers.host)) throw new HttpError(403, 'HOST_NOT_ALLOWED', 'Unexpected Host header');
        const url = new URL(req.url, 'http://localhost');
        if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
        else await handleStatic(req, res, url);
      } catch (err) {
        if (!(err instanceof HttpError) && config.logLevel !== 'silent') console.error(err);
        if (!res.headersSent) sendError(req, res, err); else res.end();
      }
    },
  };
}
