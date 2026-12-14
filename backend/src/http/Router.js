import { HttpError } from './HttpError.js';

/** Minimal method + path router with :param segments. */
export class Router {
  constructor() { this.routes = []; }

  add(method, pattern, handler) {
    this.routes.push({ method, segments: pattern.split('/').filter(Boolean), handler });
    return this;
  }

  get(p, h) { return this.add('GET', p, h); }

  post(p, h) { return this.add('POST', p, h); }

  put(p, h) { return this.add('PUT', p, h); }

  delete(p, h) { return this.add('DELETE', p, h); }

  /** Returns { handler, params } or throws 404 / 405. */
  match(method, pathname) {
    const parts = pathname.split('/').filter(Boolean);
    let pathMatched = false;
    for (const r of this.routes) {
      if (r.segments.length !== parts.length) continue;
      const params = {};
      let ok = true;
      for (let i = 0; i < parts.length && ok; i++) {
        const seg = r.segments[i];
        if (seg.startsWith(':')) {
          try { params[seg.slice(1)] = decodeURIComponent(parts[i]); } catch { throw HttpError.badRequest('Malformed URL encoding'); }
        }
        else if (seg !== parts[i]) ok = false;
      }
      if (!ok) continue;
      pathMatched = true;
      if (r.method === method) return { handler: r.handler, params };
    }
    if (pathMatched) throw new HttpError(405, 'METHOD_NOT_ALLOWED', `${method} is not allowed on ${pathname}`);
    throw HttpError.notFound(`No route for ${method} ${pathname}`);
  }
}
