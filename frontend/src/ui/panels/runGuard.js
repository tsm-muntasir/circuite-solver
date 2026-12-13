/**
 * Tracks the latest run of a panel. `start()` returns a ticket:
 * - current(): false once a newer run has started (drop this reply)
 * - changed(): true if the circuit was edited after this run started
 */
export function createRunGuard(getRevision) {
  let sequence = 0;
  return {
    start() {
      const token = ++sequence;
      const revision = getRevision();
      return { current: () => token === sequence, changed: () => getRevision() !== revision };
    },
  };
}

export const STALE_NOTE = ' The circuit changed during the run. Run again to refresh.';
