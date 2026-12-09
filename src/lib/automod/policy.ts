import type { Punishment } from "./rules.ts";

export const punishmentRank: Record<Punishment, number> = { none: 0, warn: 1, timeout: 2, kick: 3, ban: 4 };

export function strongest(left: Punishment, right: Punishment): Punishment {
  return punishmentRank[right] > punishmentRank[left] ? right : left;
}

export function escalationFactor(count: number): number {
  return 2 ** Math.min(4, Math.max(0, count));
}

export function escalatedTimeoutMs(baseSeconds: number, count: number, escalation: boolean, maxMs: number): number {
  const base = Math.max(1, baseSeconds) * 1000;
  return Math.min(maxMs, escalation ? base * escalationFactor(count) : base);
}
