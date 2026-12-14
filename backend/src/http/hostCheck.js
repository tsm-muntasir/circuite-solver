const LOOPBACK_BIND = new Set(['127.0.0.1', '::1', 'localhost']);
const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Host name without port, lower-cased. Handles bracketed IPv6. */
function hostName(header) {
  const h = String(header || '').trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  return h.split(':')[0];
}

/**
 * Returns a predicate for the Host header. With ALLOWED_HOSTS set, only those names pass.
 * Otherwise a loopback-bound server only answers to loopback names, and any other bind accepts all.
 */
export function createHostCheck({ host, allowedHosts }) {
  if (allowedHosts.length) {
    const allowed = new Set(allowedHosts);
    return (header) => allowed.has(hostName(header));
  }
  if (LOOPBACK_BIND.has(host)) return (header) => LOOPBACK_NAMES.has(hostName(header));
  return () => true;
}
