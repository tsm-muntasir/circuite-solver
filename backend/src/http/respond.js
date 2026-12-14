import zlib from 'node:zlib';
import { HttpError } from './HttpError.js';

const GZIP_THRESHOLD = 4096;

export const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

/** Sends a JSON body, gzip-compressed when large and accepted by the client. */
export function sendJson(req, res, status, body) {
  const payload = Buffer.from(JSON.stringify(body));
  const headers = { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  const accepts = String(req.headers['accept-encoding'] || '');
  if (payload.length > GZIP_THRESHOLD && /\bgzip\b/.test(accepts)) {
    const zipped = zlib.gzipSync(payload, { level: 4 });
    res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': zipped.length, Vary: 'Accept-Encoding' });
    res.end(zipped);
    return;
  }
  res.writeHead(status, { ...headers, 'Content-Length': payload.length });
  res.end(payload);
}

export function sendError(req, res, err) {
  const known = err instanceof HttpError;
  const status = known ? err.status : 500;
  const body = {
    error: {
      code: known ? err.code : 'INTERNAL_ERROR',
      message: known ? err.message : 'Internal server error',
      ...(known && err.details !== undefined ? { details: err.details } : {}),
    },
  };
  sendJson(req, res, status, body);
}

/** Reads and parses a JSON request body with a size limit. */
export function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers['content-type'] || '');
    if (!/^application\/json\b/i.test(type)) {
      reject(new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json'));
      return;
    }
    const chunks = [];
    let size = 0;
    let rejected = false;
    req.on('data', (chunk) => {
      if (rejected) return;
      size += chunk.length;
      if (size > maxBytes) {
        rejected = true;
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes`));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (rejected) return;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null')); } catch { reject(HttpError.badRequest('Request body is not valid JSON')); }
    });
    req.on('error', reject);
  });
}

/** Explicit status + body for handlers that need something other than 200 JSON. */
export class Reply {
  constructor(status, body) {
    this.status = status;
    this.body = body;
  }
}
