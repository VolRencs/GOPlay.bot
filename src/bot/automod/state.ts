import type { FloodScope, WindowEntry } from "../../lib/automod/rules.ts";

const buckets = new Map<string, WindowEntry[]>();
const nativeSeen = new Map<string, number>();
const enforcedSeen = new Map<string, number>();
const punishmentSeen = new Map<string, number>();
const MAX_BUCKET = 500;
const MAX_BUCKETS = 20_000;
const MAX_AGE_MS = 61 * 60_000;
const NATIVE_TTL_MS = 10_000;
const ENFORCEMENT_TTL_MS = 30_000;
const MAX_SEEN = 50_000;

export function windowKey(guildId: string, userId: string, kind: string, scope: FloodScope, channelId: string): string {
  return `${guildId}:${userId}:${kind}:${scope === "channel" ? channelId : "*"}`;
}

export function recordWindow(key: string, entry: WindowEntry, windowSeconds: number): WindowEntry[] {
  const cutoff = entry.at - windowSeconds * 1000;
  let values = buckets.get(key);
  if (!values) {
    if (buckets.size >= MAX_BUCKETS) buckets.delete(buckets.keys().next().value!);
    values = [];
    buckets.set(key, values);
  }
  let drop = 0;
  while (drop < values.length && values[drop]!.at < cutoff) drop++;
  if (drop > 0) values.splice(0, drop);
  values.push(entry);
  if (values.length > MAX_BUCKET) values.splice(0, values.length - MAX_BUCKET);
  return values;
}


function setBounded(map: Map<string, number>, key: string, value: number): void {
  if (map.size >= MAX_SEEN && !map.has(key)) map.delete(map.keys().next().value!);
  map.set(key, value);
}

function makeClaim(map: Map<string, number>, defaultTtlMs: number) {
  return (key: string, ttlMs = defaultTtlMs): boolean => {
    const now = Date.now();
    const last = map.get(key);
    if (last !== undefined && now - last < ttlMs) return false;
    setBounded(map, key, now);
    return true;
  };
}

export const claimNative = makeClaim(nativeSeen, NATIVE_TTL_MS);
export const claimEnforcement = makeClaim(enforcedSeen, ENFORCEMENT_TTL_MS);
export const claimPunishment = makeClaim(punishmentSeen, 0);

export function releasePunishment(key: string): void {
  punishmentSeen.delete(key);
}

export function pruneAutomodState(): void {
  const cutoff = Date.now() - MAX_AGE_MS;
  for (const [key, values] of buckets) {
    const last = values[values.length - 1];
    if (!last || last.at < cutoff) buckets.delete(key);
  }
  const now = Date.now();
  for (const [key, at] of nativeSeen) if (at < now - NATIVE_TTL_MS) nativeSeen.delete(key);
  for (const [key, at] of enforcedSeen) if (at < now - ENFORCEMENT_TTL_MS) enforcedSeen.delete(key);
  for (const [key, at] of punishmentSeen) if (at < now - MAX_AGE_MS) punishmentSeen.delete(key);
}

export function resetAutomodState(): void {
  buckets.clear();
  nativeSeen.clear();
  enforcedSeen.clear();
  punishmentSeen.clear();
}
