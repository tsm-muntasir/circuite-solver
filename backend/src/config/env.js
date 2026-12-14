import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, '../..');
const repoRoot = path.resolve(backendRoot, '..');

const int = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
};

/** Reads configuration from the environment. Every value has a safe local default. */
export function loadConfig(env = process.env, overrides = {}) {
  return {
    host: env.HOST || '127.0.0.1',
    port: int(env.PORT, 3000),
    logLevel: env.LOG_LEVEL || 'info',                 // 'info' | 'silent'
    dataDir: path.resolve(env.DATA_DIR || path.join(backendRoot, 'data')),
    frontendDir: path.join(repoRoot, 'frontend'),
    sharedDir: path.join(repoRoot, 'shared', 'src'),
    maxBodyBytes: int(env.MAX_BODY_BYTES, 2 * 1024 * 1024),
    rateLimitPerMinute: int(env.RATE_LIMIT_PER_MINUTE, 1200), // 0 disables
    serveFrontend: env.SERVE_FRONTEND !== 'false',
    // Comma-separated host names the server answers to. Empty = loopback names when bound to loopback,
    // any host otherwise. Blocks DNS-rebinding pages from reaching a localhost-only server.
    allowedHosts: (env.ALLOWED_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    ...overrides,
  };
}
