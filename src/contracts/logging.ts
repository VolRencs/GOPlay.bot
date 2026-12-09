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
