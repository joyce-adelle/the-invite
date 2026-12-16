import "server-only";

// A small limit on how often one address (an IP) may do something, kept in this
// server's memory: a sliding window per key. It slows a script down; it isn't
// shared between server instances, so the limits that must hold (per account,
// in lib/password-reset.ts) are kept in the database. Old keys are dropped as
// they run out.

const hits = new Map<string, number[]>();
let sweepAt = 0;
/** Keys kept at most: past this the oldest go, so made-up addresses can't fill the memory. */
const MAX_KEYS = 10_000;

/** Counts a try for `key`; false when there have already been `limit` in the last `windowMs`. */
export function allow(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  if (now > sweepAt) {
    for (const [k, times] of hits) if (times.every((t) => t <= now - windowMs)) hits.delete(k);
    sweepAt = now + windowMs;
  }
  const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.delete(key); // re-inserted last, so the Map's order is oldest first
  hits.set(key, recent);
  while (hits.size > MAX_KEYS) hits.delete(hits.keys().next().value!);
  return true;
}

/** Forgets every key (tests). */
export function resetLimits(): void {
  hits.clear();
}

/**
 * The caller's address, as the host's own proxy reports it. A client can put
 * anything at the start of x-forwarded-for, so this reads the header named in
 * CLIENT_IP_HEADER (the one your host sets and overwrites, e.g. "x-real-ip" or
 * "x-vercel-forwarded-for"), else x-real-ip, else the right-most (nearest proxy's)
 * x-forwarded-for entry. "unknown" when there is none.
 */
export function clientAddress(headers: Headers, env: Record<string, string | undefined> = process.env): string {
  const named = env.CLIENT_IP_HEADER?.trim().toLowerCase();
  const fromNamed = named ? headers.get(named)?.split(",").at(-1)?.trim() : undefined;
  const forwarded = headers.get("x-forwarded-for")?.split(",").map((part) => part.trim()).filter(Boolean).at(-1);
  return fromNamed || headers.get("x-real-ip")?.trim() || forwarded || "unknown";
}
