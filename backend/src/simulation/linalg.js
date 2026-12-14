import { PIVOT_MIN } from './constants.js';

/** Solves A x = b in place (dense, partial pivoting). Returns null when singular. */
export function solveLinear(A, b, N) {
  for (let c = 0; c < N; c++) {
    let p = c;
    let max = Math.abs(A[c * N + c]);
    for (let r = c + 1; r < N; r++) {
      const v = Math.abs(A[r * N + c]);
      if (v > max) { max = v; p = r; }
    }
    if (!(max > PIVOT_MIN)) return null;
    if (p !== c) {
      for (let k = c; k < N; k++) {
        const t = A[c * N + k]; A[c * N + k] = A[p * N + k]; A[p * N + k] = t;
      }
      const t = b[c]; b[c] = b[p]; b[p] = t;
    }
    const piv = A[c * N + c];
    for (let r = c + 1; r < N; r++) {
      const f = A[r * N + c] / piv;
      if (f === 0) continue;
      A[r * N + c] = 0;
      for (let k = c + 1; k < N; k++) A[r * N + k] -= f * A[c * N + k];
      b[r] -= f * b[c];
    }
  }
  const x = new Float64Array(N);
  for (let r = N - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < N; k++) s -= A[r * N + k] * x[k];
    x[r] = s / A[r * N + r];
  }
  return x;
}

/** Complex variant of solveLinear. Matrices are split into real and imaginary parts. */
export function solveComplex(Ar, Ai, br, bi, N) {
  for (let c = 0; c < N; c++) {
    let p = c;
    let max = Math.hypot(Ar[c * N + c], Ai[c * N + c]);
    for (let r = c + 1; r < N; r++) {
      const v = Math.hypot(Ar[r * N + c], Ai[r * N + c]);
      if (v > max) { max = v; p = r; }
    }
    if (!(max > PIVOT_MIN)) return null;
    if (p !== c) {
      for (let k = c; k < N; k++) {
        let t = Ar[c * N + k]; Ar[c * N + k] = Ar[p * N + k]; Ar[p * N + k] = t;
        t = Ai[c * N + k]; Ai[c * N + k] = Ai[p * N + k]; Ai[p * N + k] = t;
      }
      let t = br[c]; br[c] = br[p]; br[p] = t;
      t = bi[c]; bi[c] = bi[p]; bi[p] = t;
    }
    const pr = Ar[c * N + c];
    const pi = Ai[c * N + c];
    const d = pr * pr + pi * pi;
    for (let r = c + 1; r < N; r++) {
      const ar = Ar[r * N + c];
      const ai = Ai[r * N + c];
      if (ar === 0 && ai === 0) continue;
      const fr = (ar * pr + ai * pi) / d;
      const fi = (ai * pr - ar * pi) / d;
      Ar[r * N + c] = 0; Ai[r * N + c] = 0;
      for (let k = c + 1; k < N; k++) {
        const cr = Ar[c * N + k];
        const ci = Ai[c * N + k];
        Ar[r * N + k] -= fr * cr - fi * ci;
        Ai[r * N + k] -= fr * ci + fi * cr;
      }
      br[r] -= fr * br[c] - fi * bi[c];
      bi[r] -= fr * bi[c] + fi * br[c];
    }
  }
  const xr = new Float64Array(N);
  const xi = new Float64Array(N);
  for (let r = N - 1; r >= 0; r--) {
    let sr = br[r];
    let si = bi[r];
    for (let k = r + 1; k < N; k++) {
      const ar = Ar[r * N + k];
      const ai = Ai[r * N + k];
      sr -= ar * xr[k] - ai * xi[k];
      si -= ar * xi[k] + ai * xr[k];
    }
    const pr = Ar[r * N + r];
    const pi = Ai[r * N + r];
    const d = pr * pr + pi * pi;
    xr[r] = (sr * pr + si * pi) / d;
    xi[r] = (si * pr - sr * pi) / d;
  }
  return { xr, xi };
}
