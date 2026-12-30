import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, Events, MessageFlags, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle, type ButtonInteraction, type Client, type Guild, type GuildChannelCreateOptions, type GuildMember, type Interaction, type ModalSubmitInteraction, type VoiceChannel, type VoiceState } from "discord.js";
import { BRAND_COLOR } from "../../lib/colors.ts";
import { isUniqueConstraintError, stmt } from "../../db/statements.ts";
import { logger } from "../../lib/logger.ts";
import { failInteraction, hasDiscordError, isMissingDiscordResource } from "../../lib/errors.ts";
import { count } from "../../lib/perf.ts";
import { createGuildSettingsCache } from "../../lib/settings-cache.ts";
import { parseStringArray } from "../../lib/json.ts";
import { isSnowflake } from "../../lib/ids.ts";
import type { TempChannelRow } from "../../db/statements.ts";
import { DEFAULT_SETTINGS, tempConfigFromJson, tempConfigFromValue, type TempConfig } from "../../contracts/tempchannels.ts";
import { stopAndLeave } from "../../lib/player/session.ts";
import { tempTr, guildTr } from "../../lib/i18n.ts";
import { fetchMember } from "../utils/members.ts";
import { on, onInteraction } from "../runtime/registry.ts";

const configCache = createGuildSettingsCache<Map<string, TempConfig>>((guildId) => {
  const configs = new Map<string, TempConfig>();
  for (const preset of stmt.tempPresets.all(guildId)) {
    const value = tempConfigFromValue(preset);
    for (const channelId of parseStringArray(preset.trigger_channel_ids_json)) configs.set(channelId, value);
  }
  return configs;
});


export function getConfig(guildId: string, sourceChannelId: string | null): TempConfig {
  if (!sourceChannelId) return DEFAULT_SETTINGS;
  return configCache.get(guildId).get(sourceChannelId) ?? DEFAULT_SETTINGS;
}

export function renderName(template: string, member: { user: { username: string }; displayName: string }): string {
  return template.replace(/\{(username|displayName|user)\}/g, (_token, key: string) =>
    key === "displayName" ? member.displayName : member.user.username,
  ).slice(0, 100);
}

export function registerTempChannels(client: Client) {
  on(client, Events.VoiceStateUpdate, "TEMP_VOICE", handleVoiceState);
  onInteraction("TEMP_INTERACTION", handleInteraction);
  on(client, Events.GuildMemberRemove, "TEMP_OWNER_LEAVE", member => handleOwnerLeave(member.guild, member.id));
  on(client, Events.MessageDelete, "TEMP_PANEL", async message => {
    if (!message.guild) return;
    const row = stmt.tempByPanel.get(message.guild.id, message.id);
    if (!row) return;
    const channel = await fetchTempChannel(message.guild, row.channel_id);
    if (!channel) return;
    const panel = await sendPanel(message.guild, channel);
    if (panel) stmt.tempUpdatePanel.run(panel.id, row.channel_id);
  });
  on(client, Events.ChannelDelete, "TEMP_CHANNEL_DELETE", channel => {
    if (!("guild" in channel) || !channel.guild) return;
    const row = stmt.tempByChannel.get(channel.id);
    if (!row) return;
    stmt.tempDelete.run(channel.id);
    const timer = emptinessTimers.get(channel.id);
    if (timer) clearTimeout(timer.timer);
    emptinessTimers.delete(channel.id);
  });
}

function nextOwnerFor(guildId: string, channel: VoiceChannel): string | null {
  const owners = new Set(stmt.tempOwners.all(guildId).map(entry => entry.owner_id));
  const humans = [...channel.members.values()].filter(member => !member.user.bot);
  return humans.find(member => !owners.has(member.id))?.id ?? null;
}

async function handleOwnerLeave(guild: Guild, userId: string) {
  const row = stmt.tempByOwner.get(guild.id, userId);
  if (!row) return;
  const channel = await fetchTempChannel(guild, row.channel_id);
  if (channel === undefined) return;
  if (!channel) { stmt.tempDelete.run(row.channel_id); return; }
  const nextOwner = nextOwnerFor(guild.id, channel);
  if (!nextOwner) {
    if (isTempEmpty(channel)) await deleteTempChannel(guild, channel, "[TEMP] Удаление канала ушедшего владельца не удалось");
    else logger.warn("[TEMP] Не удалось передать канал: все участники уже владеют временными каналами", guild.id, channel.id);
    return;
  }
  try { stmt.tempUpdateOwner.run(nextOwner, channel.id); }
  catch (error) { logger.warn("[TEMP] Не удалось передать канал новому владельцу", guild.id, channel.id, error); }
}

async function handleVoiceState(oldState: VoiceState, newState: VoiceState) {
  count("events.voice_state");
  const guild = newState.guild;
  if (oldState.channelId && oldState.channelId !== newState.channelId) {
    const row = stmt.tempByChannel.get(oldState.channelId);
    if (row) scheduleEmptinessCheck(guild, oldState.channelId);
  }
  const member = newState.member ?? oldState.member;
  if (!member || member.user.bot) return;

  if (newState.channelId && newState.channelId !== oldState.channelId && configCache.get(guild.id).has(newState.channelId)) {
    await handleTriggerJoin(guild, member, newState.channelId);
  }
}

async function handleTriggerJoin(guild: Guild, member: GuildMember, triggerChannelId: string) {
  const existing = stmt.tempByOwner.get(guild.id, member.id);
  if (existing) {
    const channel = guild.channels.cache.get(existing.channel_id) as VoiceChannel | undefined;
    if (channel) {
      if (member.voice.channelId !== channel.id) await member.voice.setChannel(channel).catch(() => null);
      return;
    }
    const fetched = await fetchTempChannel(guild, existing.channel_id);
    if (fetched === undefined) return;
    if (!fetched) stmt.tempDelete.run(existing.channel_id);
    else { if (member.voice.channelId !== existing.channel_id) await member.voice.setChannel(existing.channel_id).catch(() => null); return; }
  }
  await createTempChannel(guild, member, getConfig(guild.id, triggerChannelId), triggerChannelId);
}

// 404/10003 means the channel is really gone; other failures are transient and keep the DB row.
async function fetchTempChannel(guild: Guild, channelId: string): Promise<VoiceChannel | null | undefined> {
  return guild.channels.fetch(channelId).then(
    (value) => value as VoiceChannel | null,
    (error: unknown) => {
      if (!isMissingDiscordResource(error, "channel")) { logger.warn("[TEMP] Канал недоступен, строка сохранена", guild.id, channelId, error); return undefined; }
      return null;
    },
  );
}

function isTempEmpty(channel: VoiceChannel): boolean {
  return !channel.members.some((m) => !m.user.bot);
}

async function deleteTempChannel(guild: Guild, channel: VoiceChannel, failureMessage: string): Promise<boolean> {
  if (guild.members.me?.voice.channelId === channel.id) stopAndLeave(guild.id);
  try {
    await channel.delete();
  } catch (error) {
    if (!isMissingDiscordResource(error, "channel")) { logger.warn(failureMessage, guild.id, error); return false; }
  }
  stmt.tempDelete.run(channel.id);
  return true;
}

const emptinessTimers = new Map<string, { timer: ReturnType<typeof setTimeout>; guildId: string }>();
const guildGenerations = new Map<string, number>();
const generationOf = (guildId: string): number => guildGenerations.get(guildId) ?? 0;
export function stopTempChannels(): void {
  for (const entry of emptinessTimers.values()) clearTimeout(entry.timer);
  emptinessTimers.clear();
  for (const guildId of guildGenerations.keys()) guildGenerations.set(guildId, generationOf(guildId) + 1);
}

export function stopGuildTempChannels(guildId: string): void {
  guildGenerations.set(guildId, generationOf(guildId) + 1);
  for (const [channelId, entry] of emptinessTimers) {
    if (entry.guildId !== guildId) continue;
    clearTimeout(entry.timer);
    emptinessTimers.delete(channelId);
  }
}

function scheduleEmptinessCheck(guild: Guild, channelId: string, delayMs = 500, generation = generationOf(guild.id)) {
  if (generation !== generationOf(guild.id)) return;
  const existing = emptinessTimers.get(channelId);
  if (existing) clearTimeout(existing.timer);
  const timer = setTimeout(async () => {
    if (emptinessTimers.get(channelId)?.timer !== timer) return;
    emptinessTimers.delete(channelId);
    if (generation !== generationOf(guild.id)) return;
    try {
      const channel = await fetchTempChannel(guild, channelId);
      if (generation !== generationOf(guild.id)) return;
      if (channel === undefined) { scheduleEmptinessCheck(guild, channelId, 30_000, generation); return; }
      if (!channel) { stmt.tempDelete.run(channelId); return; }
      if (isTempEmpty(channel) && !await deleteTempChannel(guild, channel, "[TEMP] Удаление пустого канала не удалось")) {
        if (generation === generationOf(guild.id)) scheduleEmptinessCheck(guild, channelId, 30_000, generation);
      }
    } catch (error) {
      logger.warn("[TEMP] Проверка пустоты канала не удалась", guild.id, error);
      if (generation === generationOf(guild.id)) scheduleEmptinessCheck(guild, channelId, 30_000, generation);
    }
  }, delayMs).unref();
  emptinessTimers.set(channelId, { timer, guildId: guild.id });
}

async function createTempChannel(guild: Guild, member: GuildMember, settings: TempConfig, triggerChannelId: string) {
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageChannels)) {
    logger.warn("[TEMP] Недостаточно прав ManageChannels", guild.id);
    return;
  }
  const options: GuildChannelCreateOptions = { name: renderName(settings.name_template, member), type: ChannelType.GuildVoice };
  if (settings.category_id) options.parent = settings.category_id;
  if (settings.user_limit > 0) options.userLimit = settings.user_limit;
  const source = guild.channels.cache.get(triggerChannelId) as VoiceChannel | undefined;
  if (source?.bitrate) options.bitrate = source.bitrate;
  const createVoiceChannel = async (opts: GuildChannelCreateOptions): Promise<VoiceChannel> => {
    const created = await guild.channels.create(opts);
    if (!created.isVoiceBased()) throw new Error(`Создан не голосовой канал (${created.type})`);
    return created;
  };
  let channel: VoiceChannel;
  try {
    channel = await createVoiceChannel(options);
  } catch (error) {
    if (!options.parent || !isMissingDiscordResource(error, "channel")) {
      logger.error("[TEMP] Создание канала не удалось", guild.id, error);
      return;
    }
    logger.warn("[TEMP] Категория недоступна, повтор без категории", guild.id, error);
    const retry = { ...options };
    delete retry.parent;
    try {
      channel = await createVoiceChannel(retry);
    } catch (err) {
      logger.error("[TEMP] Создание канала не удалось", guild.id, err);
      return;
    }
  }
  try {
    await member.voice.setChannel(channel);
  } catch (error) {
    await channel.delete().catch((deleteError) => logger.warn("[TEMP] Не удалось удалить канал после провала переноса", guild.id, deleteError));
    logger.warn("[TEMP] Не удалось переместить пользователя, канал удалён", guild.id, error);
    return;
  }
  // UNIQUE(guild_id, owner_id) makes concurrent room creation safe; the loser is deleted.
  const insertRow = () => stmt.tempInsert.run(guild.id, channel.id, member.id, null, JSON.stringify(settings), Date.now());
  try {
    try {
      insertRow();
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        await channel.delete().catch((deleteError) => logger.warn("[TEMP] Не удалось удалить дубликат канала", guild.id, deleteError));
        const winner = stmt.tempByOwner.get(guild.id, member.id);
        if (winner) {
          const target = guild.channels.cache.get(winner.channel_id);
          if (target?.type === ChannelType.GuildVoice && member.voice.channelId !== winner.channel_id) await member.voice.setChannel(target as VoiceChannel).catch(() => null);
        }
        logger.warn("[TEMP] Не удалось записать временный канал", guild.id, error);
        return;
      }
      throw error;
    }
  } catch (error) {
    await channel.delete().catch((deleteError) => logger.warn("[TEMP] Не удалось удалить канал после ошибки БД", guild.id, deleteError));
    logger.error("[TEMP] Не удалось записать временный канал", guild.id, error);
    return;
  }
  const panel = await sendPanel(guild, channel);
  if (panel) stmt.tempUpdatePanel.run(panel.id, channel.id);
}

async function respond(i: ButtonInteraction | ModalSubmitInteraction, content: string) {
  try {
    if (i.deferred || i.replied) await i.editReply({ content });
    else await i.reply({ content, flags: MessageFlags.Ephemeral });
  } catch (error) {
    if (!hasDiscordError(error, { codes: [10062] })) logger.warn("[TEMP] Ответ на действие не отправлен", i.guildId, error);
  }
}

async function failTempAction(i: ButtonInteraction | ModalSubmitInteraction, error: unknown, message: string, guildId: string, channelId: string, t: (key: "channelDeleted" | "actionFailed") => string) {
  if (isMissingDiscordResource(error, "channel")) {
    stmt.tempDelete.run(channelId);
    logger.info("[TEMP] Канал уже удалён, запись удалена", guildId, channelId);
    return respond(i, t("channelDeleted"));
  }
  logger.warn(message, guildId, error);
  return respond(i, t("actionFailed"));
}

async function handleInteraction(i: Interaction) {
  const t = guildTr(tempTr, i.guildId ?? "");
  try {
    if (i.isButton() && i.customId.startsWith("temp:")) await handlePanelButton(i, i.customId.slice("temp:".length));
    else if (i.isModalSubmit() && i.customId.startsWith("temp:modal-")) {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      await handleModalSubmit(i, i.customId.slice("temp:modal-".length));
    }
  } catch (error) {
    failInteraction("[TEMP] Действие панели не выполнено", i, error, t("genericError"), i.guildId);
  }
}

function voiceChannel(i: ButtonInteraction | ModalSubmitInteraction): VoiceChannel | null {
  const channel = i.channel;
  if (!channel || channel.type !== ChannelType.GuildVoice) return null;
  return channel as VoiceChannel;
}

function tempOwner(i: ButtonInteraction | ModalSubmitInteraction) {
  const guild = i.guild, channel = voiceChannel(i);
  if (!guild || !channel) return null;
  const row = stmt.tempByChannel.get(channel.id);
  if (!row) return null;
  return { guild, channel, row, owner: row.owner_id === i.user.id };
}

async function handlePanelButton(i: ButtonInteraction, action: string) {
  const t = guildTr(tempTr, i.guildId ?? "");
  const context = tempOwner(i);
  if (!context) return;
  if (!context.owner) {
    await respond(i, t("notOwner"));
    return;
  }
  const { guild, channel } = context;
  const settings = tempConfigFromJson(context.row.config_json) ?? DEFAULT_SETTINGS;
  if (action === "rename") {
    if (settings.can_rename === 0) return respond(i, t("renameDisabled"));
    await i.showModal(textModal("temp:modal-rename", t("modalRenameTitle"), t("modalNameLabel"), channel.name));
  } else if (action === "limit") {
    if (settings.can_manage_access === 0) return respond(i, t("manageDisabled"));
    await i.showModal(textModal("temp:modal-limit", t("btnLimit"), t("modalLimitLabel"), String(channel.userLimit ?? 0)));
  } else if (action === "allow" || action === "deny") {
    if (settings.can_manage_access === 0) return respond(i, t("accessDisabled"));
    await i.showModal(textModal(`temp:modal-${action}`, action === "allow" ? t("btnAllow") : t("btnDeny"), t("modalUserPh")));
  } else if (action === "transfer") {
    if (settings.can_manage_access === 0) return respond(i, t("manageDisabled"));
    await i.showModal(textModal("temp:modal-transfer", t("btnTransfer"), t("modalNewOwnerLabel")));
  } else if (action === "lock") {
    if (settings.can_close === 0) return respond(i, t("closeDisabled"));
    const everyone = guild.roles.everyone;
    const closed = Boolean(channel.permissionOverwrites.cache.get(everyone.id)?.deny.has(PermissionFlagsBits.Connect));
    try { await channel.permissionOverwrites.edit(everyone, { Connect: closed ? null : false }); }
    catch (error) { return failTempAction(i, error, "[TEMP] Не удалось изменить доступ", guild.id, channel.id, t); }
    return respond(i, closed ? t("channelOpened") : t("channelClosed"));
  } else if (action === "delete") {
    await respond(i, t("deleting"));
    await deleteTempChannel(guild, channel, "[TEMP] Удаление канала не удалось");
  }
}

async function handleModalSubmit(i: ModalSubmitInteraction, action: string) {
  const t = guildTr(tempTr, i.guildId ?? "");
  const context = tempOwner(i);
  if (!context?.owner) {
    await respond(i, t("notOwner"));
    return;
  }
  const { guild, channel, row } = context;
  const settings = tempConfigFromJson(row.config_json) ?? DEFAULT_SETTINGS;
  const value = i.fields.getTextInputValue("value").trim();
  if (action === "rename") {
    if (settings.can_rename === 0) return respond(i, t("renameDisabled"));
    if (!value.length) return respond(i, t("emptyName"));
    try { await channel.setName(value.slice(0, 100)); }
    catch (error) { return failTempAction(i, error, "[TEMP] Переименование не удалось", guild.id, channel.id, t); }
    return respond(i, t("renamed",{name:value.slice(0,100)}));
  }
  if (action === "limit") {
    if (settings.can_manage_access === 0) return respond(i, t("manageDisabled"));
    if (!/^\d{1,2}$/.test(value)) return respond(i, t("limitRange"));
    const limit = Number(value);
    try { await channel.setUserLimit(limit); }
    catch (error) { return failTempAction(i, error, "[TEMP] Лимит не применён", guild.id, channel.id, t); }
    return respond(i, limit ? t("limitSet",{n:String(limit)}) : t("limitOff"));
  }
  const targetId = value.replace(/[<@!>]/g, "");
  if (!isSnowflake(targetId)) return respond(i, t("badUser"));
  const target = await fetchMember(guild, targetId);
  if (!target) return respond(i, t("userNotFound"));
  if (target.user.bot) return respond(i, t("badUser"));
  if (action === "allow" || action === "deny") {
    if (settings.can_manage_access === 0) return respond(i, t("accessDisabled"));
    try { await channel.permissionOverwrites.edit(target, { Connect: action === "allow", Speak: action === "allow" }); }
    catch (error) { return failTempAction(i, error, "[TEMP] Доступ не изменён", guild.id, channel.id, t); }
    return respond(i, action === "allow" ? t("userAllowed",{id:targetId}) : t("userDenied",{id:targetId}));
  }
  if (action === "transfer") {
    if (settings.can_manage_access === 0) return respond(i, t("manageDisabled"));
    if (targetId === row.owner_id) return respond(i, t("alreadyOwner"));
    const targetOwns = stmt.tempByOwner.get(guild.id, targetId);
    if (targetOwns) return respond(i, t("targetHasOwnChannel"));
    try { stmt.tempUpdateOwner.run(targetId, channel.id); }
    catch (error) {
      logger.warn("[TEMP] Не удалось передать канал", guild.id, channel.id, error);
      return respond(i, t("actionFailed"));
    }
    return respond(i, t("transferred",{id:targetId}));
  }
}

function textModal(customId: string, title: string, label: string, value = "") {
  return new ModalBuilder().setCustomId(customId).setTitle(title).addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder().setCustomId("value").setLabel(label).setStyle(TextInputStyle.Short).setValue(value).setRequired(true).setMaxLength(100),
    ),
  );
}

async function cleanupOwner(guild: Guild, userId: string): Promise<GuildMember | null | undefined> {
  const cached = guild.members.cache.get(userId);
  if (cached) return cached;
  try { return await guild.members.fetch(userId); }
  catch (error) {
    if (isMissingDiscordResource(error, "member")) return null;
    logger.warn("[TEMP] Не удалось проверить владельца канала, повтор позже", guild.id, userId, error);
    return undefined;
  }
}

async function cleanupTempChannelRow(guild: Guild, row: TempChannelRow): Promise<void> {
  const fetched = await fetchTempChannel(guild, row.channel_id);
  if (fetched === undefined) return;
  if (!fetched) { stmt.tempDelete.run(row.channel_id); return; }
  if (isTempEmpty(fetched)) {
    await deleteTempChannel(guild, fetched, "[TEMP] Удаление пустого канала не удалось");
    return;
  }
  const owner = await cleanupOwner(guild, row.owner_id);
  if (owner === undefined) return;
  if (!owner) {
    const nextOwner = nextOwnerFor(guild.id, fetched);
    if (nextOwner) stmt.tempUpdateOwner.run(nextOwner, row.channel_id);
    else logger.warn("[TEMP] Канал без владельца: все участники уже владеют временными каналами", guild.id, row.channel_id);
  }
  if (row.panel_message_id) {
    const message = await fetched.messages.fetch(row.panel_message_id).catch((error) => {
      if (isMissingDiscordResource(error, "message")) return null;
      logger.warn("[TEMP] Панель канала не проверена, повтор позже", row.guild_id, error);
      return "error" as const;
    });
    if (message) return;
  }
  const panel = await sendPanel(guild, fetched);
  if (panel) stmt.tempUpdatePanel.run(panel.id, row.channel_id);
}

export async function cleanupTempChannels(client: Client) {
  const rows = stmt.tempAll.all();
  for (const row of rows) {
    const guild = client.guilds.cache.get(row.guild_id);
    if (!guild) { stmt.tempDelete.run(row.channel_id); continue; }
    try { await cleanupTempChannelRow(guild, row); }
    catch (error) { logger.warn("[TEMP] Очистка временного канала не удалась", row.guild_id, row.channel_id, error); }
  }
  logger.info("[TEMP] Очистка временных каналов завершена, проверено:", rows.length);
}

async function sendPanel(guild: Guild, channel: VoiceChannel) {
  const t = guildTr(tempTr, guild.id);
  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(t("panelTitle"))
    .setDescription(t("panelDesc"));
  const buttons = (items: readonly (readonly [string, string, ButtonStyle])[]) =>
    new ActionRowBuilder<ButtonBuilder>().addComponents(items.map(([id, label, style]) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style)));
  const row = buttons([
    ["temp:rename", t("btnRename"), ButtonStyle.Primary],
    ["temp:limit", t("btnLimit"), ButtonStyle.Secondary],
    ["temp:lock", t("btnLock"), ButtonStyle.Secondary],
    ["temp:allow", t("btnAllow"), ButtonStyle.Success],
  ]);
  const row2 = buttons([
    ["temp:deny", t("btnDeny"), ButtonStyle.Danger],
    ["temp:transfer", t("btnTransfer"), ButtonStyle.Secondary],
    ["temp:delete", t("btnDelete"), ButtonStyle.Danger],
  ]);
  try {
    return await channel.send({ embeds: [embed], components: [row, row2] });
  } catch (error) {
    logger.warn("[TEMP] Панель управления не отправлена", guild.id, error);
    return null;
  }
}
