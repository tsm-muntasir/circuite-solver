/** Fixed-window per-client request counter. limit <= 0 disables it. */
export function createRateLimiter(limitPerMinute, now = () => Date.now()) {
  const hits = new Map();
  return function allow(clientId) {
    if (limitPerMinute <= 0) return true;
    const t = now();
    const entry = hits.get(clientId);
    if (!entry || t - entry.start >= 60_000) {
      hits.set(clientId, { start: t, count: 1 });
      if (hits.size > 5000) for (const [k, v] of hits) if (t - v.start >= 60_000) hits.delete(k);
      return true;
    }
    entry.count += 1;
    return entry.count <= limitPerMinute;
  };
}
