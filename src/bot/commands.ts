import { ApplicationCommandOptionType, ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits, type ApplicationCommandDataResolvable, type ChatInputCommandInteraction } from "discord.js";
import { commandsTr, guildLang, guildTr, trModeration } from "../lib/i18n.ts";
import { BRAND_COLOR } from "../lib/colors.ts";
import { roleRef, userRef } from "../lib/format.ts";
import { moderate } from "./moderation/index.ts";
import type { LogType } from "../contracts/logging.ts";
import { MAX_TIMEOUT_SECONDS } from "../lib/constants.ts";

type CommandOption = { name: string; description: string; descriptionEn: string; description_localizations?: Record<string, string>; type: ApplicationCommandOptionType; required?: boolean; min_value?: number; max_value?: number };
type ChannelAction = "purge" | "slowmode" | "lock" | "unlock";
type CommandSpec = { name: string; description: string; descriptionEn: string; admin?: boolean; logType?: LogType; channelAction?: ChannelAction; options?: CommandOption[] };

const COMMAND_SPECS: CommandSpec[] = [
  { name: "play", description: "Включить музыку с YouTube в голосовом канале", descriptionEn: "Play music from YouTube in a voice channel", options: [{ name: "link", description: "Ссылка YouTube (видео или плейлист)", descriptionEn: "YouTube link (video or playlist)", type: ApplicationCommandOptionType.String, required: true }] },
  { name: "stop", description: "Остановить музыку, очистить очередь и выйти из канала", descriptionEn: "Stop music, clear the queue and leave the voice channel" },
  { name: "ping", description: "Показать задержку бота до Discord", descriptionEn: "Show bot latency" },
  { name: "help", description: "Показать список команд и их описание", descriptionEn: "Show command list" },
  { name: "user", description: "Информация о пользователе", descriptionEn: "User info", options: [{ name: "user", description: "Кого посмотреть (по умолчанию — вы)", descriptionEn: "User to inspect (defaults to you)", type: ApplicationCommandOptionType.User }] },
  { name: "server", description: "Информация о сервере", descriptionEn: "Server info" },
  { name: "avatar", description: "Показать аватар пользователя", descriptionEn: "Show user's avatar", options: [{ name: "user", description: "Чей аватар (по умолчанию — ваш)", descriptionEn: "Whose avatar (defaults to yours)", type: ApplicationCommandOptionType.User }] },
  { name: "lvl", description: "Показать уровень участника", descriptionEn: "Show a member's level", options: [{ name: "user", description: "Чей уровень (по умолчанию — вы)", descriptionEn: "Whose level (defaults to yours)", type: ApplicationCommandOptionType.User }] },
  { name: "top", description: "Топ участников сервера по уровню", descriptionEn: "Show the XP leaderboard" },
  { name: "rank", description: "Показать карточку участника с рангом и достижениями", descriptionEn: "Show a member rank card with achievements", options: [{ name: "user", description: "Чей ранг показать (по умолчанию — вы)", descriptionEn: "Whose rank to show (defaults to you)", type: ApplicationCommandOptionType.User }] },
  { name: "ban", description: "Забанить пользователя", descriptionEn: "Ban a user", admin: true, logType: "member_ban", options: [{ name: "user", description: "Пользователь", descriptionEn: "User", type: ApplicationCommandOptionType.User, required: true }, { name: "reason", description: "Причина", descriptionEn: "Reason", type: ApplicationCommandOptionType.String }] },
  { name: "kick", description: "Исключить пользователя с сервера", descriptionEn: "Kick a user", admin: true, logType: "member_kick", options: [{ name: "user", description: "Пользователь", descriptionEn: "User", type: ApplicationCommandOptionType.User, required: true }, { name: "reason", description: "Причина", descriptionEn: "Reason", type: ApplicationCommandOptionType.String }] },
  { name: "timeout", description: "Выдать тайм-аут (заглушить) пользователю", descriptionEn: "Timeout a user", admin: true, logType: "member_timeout", options: [{ name: "user", description: "Пользователь", descriptionEn: "User", type: ApplicationCommandOptionType.User, required: true }, { name: "minutes", description: "Минуты (по умолчанию 10)", descriptionEn: "Minutes (default 10)", type: ApplicationCommandOptionType.Integer, min_value: 1, max_value: Math.floor(MAX_TIMEOUT_SECONDS / 60) }, { name: "reason", description: "Причина", descriptionEn: "Reason", type: ApplicationCommandOptionType.String }] },
  { name: "untimeout", description: "Снять тайм-аут с пользователя", descriptionEn: "Remove timeout", admin: true, logType: "member_timeout", options: [{ name: "user", description: "Пользователь", descriptionEn: "User", type: ApplicationCommandOptionType.User, required: true }, { name: "reason", description: "Причина", descriptionEn: "Reason", type: ApplicationCommandOptionType.String }] },
  { name: "warn", description: "Выдать предупреждение пользователю", descriptionEn: "Warn a user", admin: true, options: [{ name: "user", description: "Пользователь", descriptionEn: "User", type: ApplicationCommandOptionType.User, required: true }, { name: "reason", description: "Причина", descriptionEn: "Reason", type: ApplicationCommandOptionType.String }] },
  { name: "warnings", description: "Показать предупреждения пользователя", descriptionEn: "Show warnings", admin: true, options: [{ name: "user", description: "Пользователь", descriptionEn: "User", type: ApplicationCommandOptionType.User, required: true }] },
  { name: "clearwarn", description: "Снять предупреждения: у пользователя или все на сервере", descriptionEn: "Clear warnings", admin: true, options: [{ name: "user", description: "Пользователь, которому снять предупреждения", descriptionEn: "User whose warnings to clear", type: ApplicationCommandOptionType.User }, { name: "all", description: "Снять все предупреждения на сервере", descriptionEn: "Clear all warnings on the server", type: ApplicationCommandOptionType.Boolean }] },
  { name: "purge", description: "Удалить последние сообщения канала", descriptionEn: "Delete recent channel messages", admin: true, channelAction: "purge", options: [{ name: "amount", description: "Количество (1-100)", descriptionEn: "Amount (1-100)", type: ApplicationCommandOptionType.Integer, required: true, min_value: 1, max_value: 100 }] },
  { name: "slowmode", description: "Установить медленный режим канала", descriptionEn: "Set channel slowmode", admin: true, channelAction: "slowmode", options: [{ name: "seconds", description: "Секунды между сообщениями (0 — выключить)", descriptionEn: "Seconds between messages (0 to disable)", type: ApplicationCommandOptionType.Integer, required: true, min_value: 0, max_value: 21600 }] },
  { name: "lock", description: "Закрыть канал для отправки сообщений", descriptionEn: "Lock channel", admin: true, channelAction: "lock" },
  { name: "unlock", description: "Открыть канал для отправки сообщений", descriptionEn: "Unlock channel", admin: true, channelAction: "unlock" },
];


const localizeOption = (option: CommandOption): Omit<CommandOption, "descriptionEn"> => {
  const { descriptionEn, ...rest } = option;
  return { ...rest, description_localizations: { "en-US": descriptionEn, "en-GB": descriptionEn } };
};

export const commands: ApplicationCommandDataResolvable[] = COMMAND_SPECS.map(({ admin, descriptionEn, logType: _logType, channelAction: _channelAction, options, ...command }) => ({
  ...command,
  ...(options ? { options: options.map(localizeOption) } : {}),
  ...(admin ? { default_member_permissions: String(PermissionFlagsBits.Administrator) } : {}),
  description_localizations: { "en-US": descriptionEn, "en-GB": descriptionEn },
}) as ApplicationCommandDataResolvable);

const commandSpecs = new Map(COMMAND_SPECS.map(spec => [spec.name, spec]));

type CommandHandler = (i: ChatInputCommandInteraction) => Promise<void>;

const handlers: Record<string, CommandHandler> = {
  ping: async i => { await i.reply(`🏓 ${i.client.ws.ping}ms`); },
  help: async i => {
    const cmdLang = guildLang(i.guildId ?? "");
    const tC = guildTr(commandsTr, i.guildId ?? "");
    const lines = COMMAND_SPECS.map(c => tC("helpCommand", { name: c.name, desc: cmdLang === "en" ? c.descriptionEn : c.description })).join("\n");
    await i.reply({ embeds: [new EmbedBuilder().setTitle(tC("helpTitle")).setDescription(lines)], flags: MessageFlags.Ephemeral });
  },
  user: async i => {
    const tC = guildTr(commandsTr, i.guildId ?? "");
    const user = i.options.getUser("user") ?? i.user;
    const member = i.guild?.members.cache.get(user.id);
    const fields = [{ name: "ID", value: user.id, inline: true }, { name: tC("accountCreated"), value: `<t:${Math.floor(user.createdTimestamp / 1000)}:d>`, inline: true }];
    if (member) fields.push({ name: tC("joinedAt"), value: `<t:${Math.floor((member.joinedTimestamp ?? Date.now()) / 1000)}:d>`, inline: true }, { name: tC("rolesField"), value: member.roles.cache.filter(r => r.id !== i.guild!.id).map(r => roleRef(r.id)).slice(0, 25).join(" ") || "—", inline: false });
    await i.reply({ embeds: [new EmbedBuilder().setTitle(user.username).setThumbnail(user.displayAvatarURL({ size: 256 })).setColor(BRAND_COLOR).addFields(fields)] });
  },
  server: async i => {
    const tC = guildTr(commandsTr, i.guildId ?? "");
    const guild = i.guild;
    if (!guild) { await i.reply({ content: trModeration(guildLang(i.guildId ?? ""), "notGuild"), flags: MessageFlags.Ephemeral }); return; }
    const embed = new EmbedBuilder().setTitle(guild.name).setThumbnail(guild.iconURL()).setColor(BRAND_COLOR)
      .addFields(
        { name: "ID", value: guild.id, inline: true },
        { name: tC("serverOwner"), value: userRef(guild.ownerId), inline: true },
        { name: tC("membersCount"), value: String(guild.memberCount), inline: true },
        { name: tC("createdAt"), value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:d>`, inline: true },
        { name: tC("channelsCount"), value: tC("channelsFormat", { t: String(guild.channels.cache.filter(c => c.type === ChannelType.GuildText).size), v: String(guild.channels.cache.filter(c => c.type === ChannelType.GuildVoice).size) }), inline: true },
        ...(guild.premiumSubscriptionCount ? [{ name: tC("boostsCount"), value: String(guild.premiumSubscriptionCount), inline: true }] : []),
      );
    await i.reply({ embeds: [embed] });
  },
  avatar: async i => {
    const user = i.options.getUser("user") ?? i.user;
    await i.reply({ embeds: [new EmbedBuilder().setTitle(user.username).setImage(user.displayAvatarURL({ size: 512 }))] });
  },
};

export async function handleChatCommand(i: ChatInputCommandInteraction): Promise<boolean> {
  const handler = handlers[i.commandName];
  if (handler) { await handler(i); return true; }
  const spec = commandSpecs.get(i.commandName);
  if (spec?.admin) { await moderate(i, spec); return true; }
  return false;
}
