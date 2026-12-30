import { EmbedBuilder } from "discord.js";
import { hasDiscordError } from "./errors.ts";
import type { Bi, Locale } from "./i18n.ts";
import { LOG_DEFS, type LogEvent, type RoleSnapshot } from "../contracts/logging.ts";

type RenderContext = { lang: Locale; guildName: string; guildIcon?: string | null };

const STR = {
  member: { ru: "Участник", en: "Member" },
  executor: { ru: "Исполнитель", en: "Executor" },
  channel: { ru: "Канал", en: "Channel" },
  time: { ru: "Когда", en: "When" },
  reason: { ru: "Причина", en: "Reason" },
  content: { ru: "Содержание", en: "Content" },
  changes: { ru: "Изменения", en: "Changes" },
  roles: { ru: "Роли", en: "Roles" },
  added: { ru: "Выданы", en: "Added" },
  removed: { ru: "Сняты", en: "Removed" },
  count: { ru: "Количество", en: "Count" },
  messagesRemoved: { ru: "Удалено сообщений", en: "Messages removed" },
  warningsRemoved: { ru: "Снято предупреждений", en: "Warnings removed" },
  timeout: { ru: "Тайм-аут", en: "Timeout" },
  timeoutRemoved: { ru: "Снят", en: "Removed" },
  accountCreated: { ru: "Аккаунт создан", en: "Account created" },
  joined: { ru: "Присоединился", en: "Joined" },
  members: { ru: "Участников", en: "Members" },
  attachments: { ru: "Вложения", en: "Attachments" },
  all: { ru: "Вся гильдия", en: "Whole guild" },
  automodRule: { ru: "Правило", en: "Rule" },
  automodSource: { ru: "Источник", en: "Source" },
  automodAction: { ru: "Действие", en: "Action" },
  automodKeyword: { ru: "Совпадение", en: "Match" },
  automodDeleted: { ru: "Удалено сообщений", en: "Messages removed" },
  automodFailed: { ru: "Наказание не применено", en: "Punishment not applied" },
  automodBot: { ru: "Бот", en: "Bot" },
  automodNative: { ru: "Discord AutoMod", en: "Discord AutoMod" },
  unitSec: { ru: "с", en: "s" },
  unitMin: { ru: "мин", en: "min" },
  unitHour: { ru: "ч", en: "h" },
  unitDay: { ru: "д", en: "d" },
  yes: { ru: "Да", en: "Yes" },
} as const satisfies Record<string, Bi>;

function text(value: unknown, max: number): string {
  return String(value ?? "").replace(/\s+$/g, "").slice(0, max);
}

function code(value: string, max: number): string {
  return `\`\`\`${text(value, max).replace(/```/g, "ˋˋˋ") || "—"}\`\`\``;
}

function add(embed: EmbedBuilder, name: string, value: string | null | undefined, inline = true): void {
  if (value) embed.addFields({ name, value: value.slice(0, 1024), inline });
}

function formatDuration(seconds: number, lang: Locale): string {
  if (seconds < 60) return `${seconds} ${STR.unitSec[lang]}`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} ${STR.unitMin[lang]}`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} ${STR.unitHour[lang]}` : `${Math.round(hours / 24)} ${STR.unitDay[lang]}`;
}

function roles(value: readonly RoleSnapshot[] | undefined): string | null {
  if (!value?.length) return null;
  const shown = value.slice(0, 10).map(role => `<@&${role.id}>`);
  return `${shown.join(", ")}${value.length > 10 ? ` +${value.length - 10}` : ""}`;
}

function diff(before: string, after: string): string {
  const oldLines = before.split(/\r?\n/);
  const newLines = after.split(/\r?\n/);
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start++;
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const lines = [
    ...oldLines.slice(0, start).map(line => `  ${line}`),
    ...oldLines.slice(start, oldEnd).map(line => `- ${line}`),
    ...newLines.slice(start, newEnd).map(line => `+ ${line}`),
    ...oldLines.slice(oldEnd).map(line => `  ${line}`),
  ];
  return code(lines.slice(0, 24).join("\n") + (lines.length > 24 ? "\n…" : ""), 900);
}

export function renderLogEvent(event: LogEvent, context: RenderContext): EmbedBuilder {
  const definition = LOG_DEFS[event.type];
  const t = (key: keyof typeof STR): string => STR[key][context.lang];
  const embed = new EmbedBuilder()
    .setColor(definition.color)
    .setTitle(definition.title[context.lang])
    .setTimestamp(event.at ?? Date.now());
  if (event.targetAvatar) embed.setThumbnail(event.targetAvatar);
  if (event.messageId && event.channelId) {
    embed.setURL(`https://discord.com/channels/${event.guildId}/${event.channelId}/${event.messageId}`);
  }
  if (context.guildName) embed.setFooter(context.guildIcon ? { text: context.guildName, iconURL: context.guildIcon } : { text: context.guildName });

  const target = event.all && !event.targetId
    ? t("all")
    : event.targetId
      ? event.targetIsChannel
        ? `${event.channelName ? `**#${event.channelName}** ` : ""}<#${event.targetId}>`
        : `${event.targetName ? `**${event.targetName}** ` : ""}<@${event.targetId}>`
      : null;
  add(embed, event.targetIsChannel ? t("channel") : t("member"), target);
  if (event.actorId) add(embed, t("executor"), event.actorId === "automod" ? "AutoMod" : `<@${event.actorId}>`);
  if (event.channelId && !event.targetIsChannel) add(embed, t("channel"), `<#${event.channelId}>`);
  add(embed, t("time"), `<t:${Math.floor((event.at ?? Date.now()) / 1000)}:f>`);
  if (event.accountCreatedAt) add(embed, t("accountCreated"), `<t:${Math.floor(event.accountCreatedAt / 1000)}:R>`);
  if (event.joinedAt) add(embed, t("joined"), `<t:${Math.floor(event.joinedAt / 1000)}:R>`);
  if (event.memberCount) add(embed, t("members"), String(event.memberCount));
  if (event.reason) add(embed, t("reason"), text(event.reason, 900), false);
  if (event.timeoutSeconds !== undefined) {
    const value = event.expiresAt && event.expiresAt > Date.now()
      ? `${formatDuration(event.timeoutSeconds ?? 0, context.lang)} · <t:${Math.floor(event.expiresAt / 1000)}:R>`
      : t("timeoutRemoved");
    add(embed, t("timeout"), value);
  }
  if (event.count) add(embed, event.type === "message_purge" ? t("messagesRemoved") : event.type === "member_warn_clear" ? t("warningsRemoved") : t("count"), String(event.count));
  add(embed, t("roles"), roles(event.roles));
  add(embed, t("added"), roles(event.rolesAdded));
  add(embed, t("removed"), roles(event.rolesRemoved));
  if (event.before !== undefined || event.after !== undefined) add(embed, t("changes"), diff(event.before ?? "", event.after ?? ""), false);
  else if (event.content) add(embed, t("content"), code(event.content, 900), false);
  if (event.attachments?.length) {
    add(embed, t("attachments"), event.attachments.slice(0, 5).map(file => `[${text(file.name, 80)}](${file.url})`).join("\n"), false);
  }
  if (event.automodRule) add(embed, t("automodRule"), text(event.automodRule, 200));
  if (event.automodSource) add(embed, t("automodSource"), event.automodSource === "discord" ? t("automodNative") : t("automodBot"));
  if (event.automodAction) add(embed, t("automodAction"), text(event.automodAction, 100));
  if (event.automodKeyword) add(embed, t("automodKeyword"), text(event.automodKeyword, 200));
  if (event.automodDeleted) add(embed, t("automodDeleted"), String(event.automodDeleted));
  if (event.automodFailed) add(embed, t("automodFailed"), t("yes"));
  while (embed.length > 5900 && (embed.data.fields?.length ?? 0) > 0) embed.spliceFields(embed.data.fields!.length - 1, 1);
  return embed;
}

export function takeLogBatch<T extends { length: number }>(queue: T[], maxEmbeds: number, maxChars: number): T[] {
  const batch: T[] = [];
  let chars = 0;
  while (queue.length && batch.length < maxEmbeds) {
    const embed = queue[0]!;
    const length = embed.length;
    if (batch.length > 0 && chars + length > maxChars) break;
    batch.push(queue.shift()!);
    chars += length;
  }
  return batch;
}

export function isEmbedLimitError(error: unknown): boolean {
  return hasDiscordError(error, { status: 400, codes: [50035], mode: "and" });
}
