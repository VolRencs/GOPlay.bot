import { isSnowflakeOrNull } from "../lib/ids.ts";
import { jsonError, type ParseResult } from "../lib/json.ts";
import { LOG_TYPES, defaultLogCategories, type LogType } from "../lib/logging/registry.ts";

export type LoggingDto = {
  channelId: string | null;
  categories: Record<LogType, boolean>;
};

export const loggingDefaults: LoggingDto = {
  channelId: null,
  categories: defaultLogCategories(),
};

export function fromDto(dto: { channelId?: string | null; categories?: Partial<Record<LogType, boolean>> }): LoggingDto {
  return {
    channelId: dto.channelId ?? null,
    categories: Object.fromEntries(LOG_TYPES.map(type => [type, typeof dto.categories?.[type] === "boolean" ? dto.categories[type] : loggingDefaults.categories[type]])) as Record<LogType, boolean>,
  };
}

export function parseLoggingInput(body: unknown): ParseResult<LoggingDto> {
  const value = body as Partial<LoggingDto> | null;
  if (!value || typeof value !== "object" || !isSnowflakeOrNull(value.channelId)) {
    return { ok: false, response: jsonError("Некорректный канал") };
  }
  if (typeof value.categories !== "object" || value.categories === null || Array.isArray(value.categories)) {
    return { ok: false, response: jsonError("Некорректные категории") };
  }
  const categories = Object.fromEntries(LOG_TYPES.flatMap(type => typeof value.categories?.[type] === "boolean" ? [[type, value.categories[type]]] : []));
  return { ok: true, value: fromDto({ channelId: value.channelId, categories }) };
}
