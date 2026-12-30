import { withTransaction } from "../db/database.ts";
import { auditQueries, discordAccountOf, stmt } from "../db/statements.ts";
import { parsePagination } from "./format.ts";
import { toAuditDto, type AuditListDto } from "../contracts/dashboard.ts";
import { logger } from "./logger.ts";
import { stableJson } from "./json.ts";
import { bumpSettingsVersion } from "./settings-cache.ts";

type AuditActor = { name: string; id?: string };

const RETENTION = 1000;
const PRUNE_EVERY = 25;
const pendingPrune = new Map<string, number>();

function discordAccountId(userId: string | undefined): string | null {
  if (!userId) return null;
  try { return discordAccountOf(userId)?.accountId ?? null; }
  catch { return null; }
}

export function recordDashboardChange(guildId: string, actor: AuditActor, section: string, summary: string, strict = false) {
  const count = (pendingPrune.get(guildId) ?? 0) + 1;
  const accountId = discordAccountId(actor.id);
  try {
    withTransaction(() => {
      stmt.dashboardAuditInsert.run(guildId, actor.name.slice(0, 100), section.slice(0, 50), summary.slice(0, 500), Date.now(), accountId);
      if (count >= PRUNE_EVERY) stmt.dashboardAuditPrune.run(guildId, guildId, RETENTION - 1);
    });
    pendingPrune.set(guildId, count >= PRUNE_EVERY ? 0 : count);
  } catch (error) {
    if (strict) throw error;
    logger.warn("[AUDIT] Не удалось записать изменение", guildId, section, error);
  }
}

function short(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "вкл" : "выкл";
  if (typeof value === "number") return String(value);
  const text = String(value);
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

export function describeChanges(before: Record<string, unknown>, after: Record<string, unknown>, opaque: Record<string, string> = {}): string {
  const parts: string[] = [];
  for (const [label, value] of Object.entries(after)) {
    const previous = before[label];
    const prevList = Array.isArray(previous) ? previous : null;
    const nextList = Array.isArray(value) ? value : null;
    if (prevList || nextList) {
      const prevKeys = new Set((prevList ?? []).map(item => stableJson(item)));
      const nextKeys = new Set((nextList ?? []).map(item => stableJson(item)));
      const added = (nextList ?? []).filter(item => !prevKeys.has(stableJson(item)));
      const removed = (prevList ?? []).filter(item => !nextKeys.has(stableJson(item)));
      if (!added.length && !removed.length) continue;
      const changes = [added.length ? `добавлено ${added.map(short).join(", ")}` : "", removed.length ? `убрано ${removed.map(short).join(", ")}` : ""].filter(Boolean);
      parts.push(`${label}: ${changes.join("; ")}`);
      continue;
    }
    if (stableJson(previous) === stableJson(value)) continue;
    parts.push(`${label}: ${opaque[label] ?? `${short(previous)} → ${short(value)}`}`);
  }
  const summary = parts.join(" · ");
  return summary.length > 480 ? `${summary.slice(0, 479)}…` : summary;
}

export function recordDashboardDiff(
  guildId: string, actor: AuditActor, section: string, prefix: string,
  before: Record<string, unknown>, after: Record<string, unknown>, opaque?: Record<string, string>, strict = false,
): void {
  const changes = describeChanges(before, after, opaque);
  if (changes) recordDashboardChange(guildId, actor, section, `${prefix}${changes}`, strict);
}

/** Atomic guild settings write: mutation, version bump and optional audit hook in one transaction. */
export function commitGuildChange<T>(guildId: string, write: () => T, afterWrite?: (result: T) => void): T {
  return withTransaction(() => {
    const result = write();
    bumpSettingsVersion(guildId);
    afterWrite?.(result);
    return result;
  });
}

/** Lists guild audit entries with pagination and optional section filter. */
export function listGuildAudit(guildId: string, searchParams: URLSearchParams): AuditListDto {
  const { limit, offset } = parsePagination(searchParams);
  const section = searchParams.get("section")?.trim().slice(0, 50) || null;
  const rows = section ? auditQueries.bySection.all(guildId, section, limit, offset) : auditQueries.list.all(guildId, limit, offset);
  const total = (section ? auditQueries.countBySection.get(guildId, section) : auditQueries.count.get(guildId))?.total ?? 0;
  return { entries: rows.map(toAuditDto), total };
}
