import type { GuildMember, MessageCreateOptions } from "discord.js";
import { welcomeImage } from "./utils/welcome-image.ts";
import { renderWelcomeTemplate, welcomeValues } from "../lib/welcome.ts";
import type { WelcomeDomain } from "../contracts/welcome.ts";
import { stmt } from "../db/statements.ts";
import { resolveChannel } from "./logging/index.ts";
import { logger } from "../lib/logger.ts";
import { MAX_UPLOAD_BYTES } from "../lib/constants.ts";
import { ttlCacheSync } from "../lib/cache.ts";
import { dataVersion } from "../lib/data-version.ts";
import { time } from "../lib/perf.ts";
import { userRef } from "../lib/format.ts";
import { hasDiscordError } from "../lib/errors.ts";

const welcomeSettingsCache = ttlCacheSync<string, WelcomeDomain | null>(guildId => stmt.welcomeSettings.get(guildId) ?? null, 10_000);
const VERSION_CHECK_MS = 1_000;
let lastDataVersion = -1;
let lastVersionCheck = 0;
let versionFailures = 0;

function welcomeSettingsFor(guildId: string): WelcomeDomain | null {
  const now = Date.now();
  if (now - lastVersionCheck >= VERSION_CHECK_MS) {
    lastVersionCheck = now;
    try {
      const version = dataVersion();
      versionFailures = 0;
      if (version !== lastDataVersion) {
        lastDataVersion = version;
        welcomeSettingsCache.clear();
      }
    } catch (error) {
      versionFailures = logger.warnEvery(versionFailures, 60, "[WELCOME] Не удалось проверить версию данных", error);
    }
  }
  return welcomeSettingsCache.get(guildId);
}

export function invalidateWelcomeSettings(guildId: string): void {
  welcomeSettingsCache.delete(guildId);
}

function memberTemplate(template: string, member: GuildMember) {
  return renderWelcomeTemplate(template.replace(/\r\n?/g, "\n"), {
    ...welcomeValues({ name: member.displayName, username: member.user.username, userId: member.id, server: member.guild.name, count: member.guild.memberCount, avatar: member.user.displayAvatarURL() }),
    user: userRef(member.id),
    serverIcon: member.guild.iconURL() ?? "",
  });
}

async function renderMemberImage(member: GuildMember, setting: WelcomeDomain) {
  const started = performance.now();
  try {
    return await welcomeImage({
      avatar: member.user.displayAvatarURL({ extension: "png", size: 256 }),
      name: member.displayName,
      username: member.user.username,
      userId: member.id,
      server: member.guild.name,
      count: member.guild.memberCount,
      backgroundPath: setting.background_path,
      config: setting.image_config_json,
    });
  } catch (error) {
    logger.warn("[WELCOME] Рендер изображения не удался", member.guild.id, error);
    return null;
  } finally {
    time("welcome.render", performance.now() - started);
  }
}

function attachmentRejected(error: unknown): boolean {
  return hasDiscordError(error, { status: [400, 403, 413], codes: [40005, 50035, 50013] });
}

export async function sendMemberEvent(member: GuildMember, event: "welcome" | "goodbye") {
  const setting = welcomeSettingsFor(member.guild.id);
  const welcome = event === "welcome";
  const enabled = welcome ? setting?.enabled : setting?.goodbye_enabled;
  const channelId = welcome ? setting?.channel_id : setting?.goodbye_channel_id;
  if (!setting || !enabled || !channelId) return;
  const channel = await resolveChannel(channelId);
  if (!channel) return;
  const content = memberTemplate(welcome ? setting.message : setting.goodbye_message, member).slice(0, 2000) || "\u200b";
  let image = welcome && setting.image_enabled ? await renderMemberImage(member, setting) : null;
  if (image && image.length > MAX_UPLOAD_BYTES) {
    logger.warn(`[${event}] Картинка больше лимита Discord`, member.guild.id, image.length);
    image = null;
  }
  const payload: MessageCreateOptions = { content, allowedMentions: { parse: [], users: [member.id] } };
  if (!image) {
    await channel.send(payload).catch(error => logger.warn(`[${event}] Доставка сообщения не удалась`, member.guild.id, error));
    return;
  }
  const name = image[0] === 0xff && image[1] === 0xd8 ? "welcome.jpg" : "welcome.png";
  try {
    await channel.send({ ...payload, files: [{ attachment: image, name }] });
  } catch (error) {
    logger.warn(`[${event}] Доставка сообщения с картинкой не удалась`, member.guild.id, error);
    if (attachmentRejected(error)) {
      await channel.send(payload).catch(retryError => logger.warn(`[${event}] Повторная доставка сообщения не удалась`, member.guild.id, retryError));
    }
  }
}
