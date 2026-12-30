import { MessageFlags, type Interaction } from "discord.js";
import { logger } from "../../lib/logger.ts";
import { replyEphemeral } from "../../lib/errors.ts";
import { guildLang, trFor, trModeration, achievementsTr } from "../../lib/i18n.ts";
import { rankCardData } from "../../lib/rank/service.ts";
import { renderRankCard } from "../../lib/rank/render.ts";

export async function handleRankCommand(i: Interaction): Promise<boolean> {
  if (!i.isChatInputCommand() || i.commandName !== "rank") return false;
  const lang = guildLang(i.guildId ?? "");
  if (!i.inGuild() || !i.guild) {
    await replyEphemeral(i, trModeration(lang, "notGuild"));
    return true;
  }
  const guild = i.guild;
  const target = i.options.getUser("user") ?? i.user;
  try {
    await i.deferReply();
    const member = guild.members.cache.get(target.id) ?? await guild.members.fetch(target.id).catch(() => null);
    const displayName = member?.displayName ?? target.displayName ?? target.username;
    const avatarUrl = member?.displayAvatarURL({ size: 256, extension: "png", forceStatic: true }) ?? target.displayAvatarURL({ size: 256, extension: "png", forceStatic: true });
    const data = rankCardData(guild.id, target.id);
    const png = await renderRankCard({ data, displayName, guildName: guild.name, avatarUrl, lang });
    await i.editReply({ files: [{ attachment: png, name: "rank.png" }] });
  } catch (error) {
    logger.warn("[RANK] Не удалось отправить карточку ранга", guild.id, target.id, error);
    const content = trFor(achievementsTr, lang)("rankError");
    if (i.deferred) await i.editReply({ content }).catch(() => null);
    else await i.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => null);
  }
  return true;
}
