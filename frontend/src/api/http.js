/** Error raised for any non-2xx API response. */
export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function request(method, url, body, { signal } = {}) {
  let res;
  try {
    res = await fetch(url, {
      method,
      signal,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Is the backend running?');
  }
  if (res.status === 204) return null;
  let payload = null;
  try { payload = await res.json(); } catch { /* non-JSON body */ }
  if (!res.ok) {
    const e = payload && payload.error ? payload.error : {};
    throw new ApiError(res.status, e.code || 'HTTP_ERROR', e.message || `Request failed (${res.status})`, e.details);
  }
  return payload;
}

/** One-line, user-facing description of a failed request. */
export function errorText(e) {
  if (e && e.name === 'AbortError') return '';
  if (!(e instanceof ApiError)) return e && e.message ? e.message : 'Unexpected error';
  const d = Array.isArray(e.details) ? e.details : [];
  return d.length ? `${e.message}: ${d.slice(0, 2).join('; ')}` : e.message;
}
