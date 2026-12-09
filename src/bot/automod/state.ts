import type { FloodScope, WindowEntry } from "../../lib/automod/rules.ts";

const buckets = new Map<string, WindowEntry[]>();
const nativeSeen = new Map<string, number>();
const enforcedSeen = new Map<string, number>();
const punishmentSeen = new Map<string, number>();
const MAX_BUCKET = 500;
const MAX_AGE_MS = 61 * 60_000;
const NATIVE_TTL_MS = 10_000;
const ENFORCEMENT_TTL_MS = 30_000;
const MAX_SEEN = 50_000;

export function windowKey(guildId: string, userId: string, scope: FloodScope, channelId: string): string {
  return `${guildId}:${userId}:${scope === "channel" ? channelId : "*"}`;
}

export function recordWindow(key: string, entry: WindowEntry, windowSeconds: number): WindowEntry[] {
  const cutoff = entry.at - windowSeconds * 1000;
  const values = (buckets.get(key) ?? []).filter(value => value.at >= cutoff);
  values.push(entry);
  if (values.length > MAX_BUCKET) values.splice(0, values.length - MAX_BUCKET);
  buckets.set(key, values);
  return values;
}


export function setBounded(map: Map<string, number>, key: string, value: number): void {
  if (map.size >= MAX_SEEN && !map.has(key)) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

export function claimNative(key: string, ttlMs = NATIVE_TTL_MS): boolean {
  const now = Date.now();
  const last = nativeSeen.get(key);
  if (last !== undefined && now - last < ttlMs) return false;
  setBounded(nativeSeen, key, now);
  return true;
}

export function claimEnforcement(key: string, ttlMs = ENFORCEMENT_TTL_MS): boolean {
  const now = Date.now();
  const last = enforcedSeen.get(key);
  if (last !== undefined && now - last < ttlMs) return false;
  setBounded(enforcedSeen, key, now);
  return true;
}

export function claimPunishment(key: string, ttlMs: number): boolean {
  const now = Date.now();
  const last = punishmentSeen.get(key);
  if (last !== undefined && now - last < ttlMs) return false;
  setBounded(punishmentSeen, key, now);
  return true;
}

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
