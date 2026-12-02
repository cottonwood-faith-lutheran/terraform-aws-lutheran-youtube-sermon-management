/** How many of the latest uploads one sync may check. */
export const MAX_RESULTS_LIMIT = 500;

/** Validates a sync event's max_results, using the fallback when it is absent. */
export function resolveMaxResults(value: unknown, fallback: number): number {
  const n = value === undefined || value === null ? fallback : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_RESULTS_LIMIT) {
    throw new Error(`max_results must be a whole number from 1 to ${MAX_RESULTS_LIMIT}, got ${JSON.stringify(n)}`);
  }
  return n;
}
