import { Client, Events, GatewayIntentBits, Partials, type Guild } from "discord.js";
import { logger } from "../lib/logger.ts";
import { guard } from "../lib/errors.ts";
import { count } from "../lib/perf.ts";
import { autoroleSettingsFor } from "../lib/settings-views.ts";
import { rememberMessage } from "../db/message-cache.ts";
import { stmt } from "../db/statements.ts";
import { localeFromDiscord } from "../lib/i18n/core.ts";
import { addMessage, addMetric } from "./metrics.ts";
import { emitLog, initLogging, messageLoggingEnabled } from "./logging/index.ts";
import { purgeConfigCaches } from "./config-cache.ts";
import { registerAutomod } from "./automod/index.ts";
import { registerTempChannels, cleanupTempChannels, stopGuildTempChannels } from "./tempchannels/index.ts";
import { registerAppeals } from "./appeals/index.ts";
import { registerEvents, stopGuildEvents } from "./events/index.ts";
import { registerMusic } from "./music/index.ts";
import { commands } from "./commands.ts";
import { handleReaction } from "./self-roles.ts";
import { memberRoleIds } from "./utils/members.ts";
import { sendMemberEvent } from "./welcome.ts";
import { getWelcomeRenderer } from "../lib/welcome-render.ts";
import { registerLevels } from "./levels/index.ts";
import { stopAndLeave } from "../lib/player/index.ts";
import { startHeartbeat } from "./heartbeat.ts";
import { sweepUnusedUploads } from "../lib/assets.ts";
import { registerLoggingEvents } from "./logging/events.ts";
import { registerInteractions } from "./interactions.ts";
import { shutdown } from "./shutdown.ts";
import { on } from "./events.ts";

function reportRoleHierarchy(guild: Guild) {
  const highest = guild.members.me?.roles.highest;
  if (!highest || highest.id === guild.id) {
    logger.warn(`[ROLES] У бота нет отдельной роли на сервере ${guild.id}; самовыдача ролей недоступна.`);
    return;
  }
  const blocked = guild.roles.cache.filter(role => !role.managed && role.id !== guild.id && role.position >= highest.position).size;
  if (blocked) logger.warn(`[ROLES] Роль бота «${highest.name}» на сервере ${guild.id} должна быть вручную перемещена выше ${blocked} ролей для их выдачи.`);
}

function onboardGuild(guild: Guild): void {
  const isNew = stmt.guildInsert.run(guild.id, guild.name).changes > 0;
  if (isNew) stmt.guildLangUpdate.run(localeFromDiscord(guild.preferredLocale), guild.id);
  else stmt.guildRefresh.run(guild.name, guild.id, guild.name);
  reportRoleHierarchy(guild);
}

function syncGuildName(guild: Guild): void {
  stmt.guildRefresh.run(guild.name, guild.id, guild.name);
}

const token = process.env.DISCORD_TOKEN; if (!token) throw new Error("DISCORD_TOKEN is required");
process.on("unhandledRejection", (reason) => { logger.error("[PROCESS] Unhandled rejection:", reason); });
let commandsRegistered = false;
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.MessageContent], partials: [Partials.Message, Partials.Reaction, Partials.Channel, Partials.User, Partials.GuildMember], rest: { timeout: 10_000 } });
process.on("uncaughtException", (error) => { logger.error("[PROCESS] Uncaught exception:", error); void shutdown(client, 1).catch(fatal => { logger.error("[PROCESS] Shutdown failed:", fatal); process.exit(1); }); });
client.on(Events.Error, error => logger.error("[BOT] Ошибка клиента Discord", error));
client.on(Events.ShardError, (error, shardId) => logger.error("[BOT] Ошибка shard", shardId, error));
client.on(Events.Warn, message => logger.warn("[BOT] Предупреждение Discord:", message));
initLogging(client);
registerInteractions(client);
registerLoggingEvents(client);

let uploadSweepTimer: ReturnType<typeof setInterval> | null = null;
on(client, Events.ClientReady, "CLIENT_READY", async c => {
  startHeartbeat();
  if (!uploadSweepTimer) {
    const sweep = () => { void sweepUnusedUploads().catch(error => logger.warn("[UPLOADS] Не удалось очистить осиротевшие файлы", error)); };
    sweep();
    uploadSweepTimer = setInterval(sweep, 60 * 60_000).unref();
  }
  logger.info("Бот готов:", c.user.username);
  // Register guilds before any awaited startup work so early messages have a valid FK row.
  for (const guild of c.guilds.cache.values()) {
    try { onboardGuild(guild); } catch (error) { logger.error("[GUILD] Не удалось зарегистрировать гильдию", guild.id, error); }
  }
  try { await getWelcomeRenderer(); }
  catch (error) { logger.error("[WELCOME] Рендер картинок недоступен", error); }
  if (!commandsRegistered) {
    try {
      await c.application.commands.set(commands);
      commandsRegistered = true;
    } catch (error) {
      logger.error("Не удалось зарегистрировать slash-команды:", error);
    }
  }
  logger.info("Зарегистрировано команд:", commands.length, "Гильдий:", c.guilds.cache.size);
  try { await cleanupTempChannels(c); } catch (error) { logger.error("[TEMP] Ошибка очистки временных каналов:", error); }
});

on(client, Events.GuildCreate, "GUILD_CREATE", g => {
  onboardGuild(g);
  logger.info("Бот добавлен на сервер:", g.id, g.name);
});

on(client, Events.GuildMemberAdd, "MEMBER_JOIN", member => {
  count("events.member_join");
  if (!member.user.bot) {
    addMetric(member.guild.id, "joins");
    guard("WELCOME", () => sendMemberEvent(member, "welcome"));
    const autorole = autoroleSettingsFor(member.guild.id);
    const autoroleRoleId = autorole.roleId;
    if (autorole.enabled && autoroleRoleId) {
      guard("AUTOROLE", async () => {
        const role = await member.guild.roles.fetch(autoroleRoleId).catch(() => null);
        if (!role || role.managed || !role.editable) return;
        await member.roles.add(role).catch(error => logger.warn("[AUTOROLE] Не удалось выдать роль", member.guild.id, autoroleRoleId, error));
      });
    }
    emitLog({
      type: "member_join",
      guildId: member.guild.id,
      targetId: member.id,
      targetName: member.user.username,
      targetAvatar: member.user.displayAvatarURL({ size: 64 }),
      accountCreatedAt: member.user.createdTimestamp,
      joinedAt: member.joinedTimestamp,
      memberCount: member.guild.memberCount,
      roles: memberRoleIds(member.roles.cache),
      at: Date.now(),
    });
  }
});

on(client, Events.MessageCreate, "MESSAGE_CREATE", message => {
  count("events.message_create");
  if (!message.guild || message.author.bot) return;
  if (messageLoggingEnabled(message.guild.id)) rememberMessage(message.id, message.guild.id, message.content);
  addMessage(message.guild.id, message.channel.id, message.author.id);
});

on(client, Events.MessageReactionAdd, "REACTION_ADD", (reaction, user) => handleReaction(reaction, user, false));
on(client, Events.MessageReactionRemove, "REACTION_REMOVE", (reaction, user) => handleReaction(reaction, user, true));
registerAutomod(client);
registerTempChannels(client);
registerMusic(client);
registerLevels(client);
registerAppeals();
registerEvents(client);

on(client, Events.GuildUpdate, "GUILD_UPDATE", (_oldGuild, guild) => {
  try { syncGuildName(guild); } catch (error) { logger.warn("[GUILD] Не удалось обновить имя сервера", guild.id, error); }
});

on(client, Events.GuildDelete, "GUILD_DELETE", guild => {
  stopAndLeave(guild.id);
  stopGuildTempChannels(guild.id);
  stopGuildEvents(guild.id);
  purgeConfigCaches(guild.id);
  logger.info("[GUILD] Бот удалён с сервера, данные сохранены:", guild.id);
});

let stopping = false;
const stop = () => {
  if (stopping) {
    logger.warn("[BOT] Повторный сигнал остановки — принудительный выход");
    process.exit(1);
  }
  stopping = true;
  shutdown(client).catch(error => { logger.error("Ошибка остановки:", error); process.exit(1); });
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
client.login(token).catch(error => { logger.error("Не удалось подключиться к Discord:", error); process.exit(1); });
