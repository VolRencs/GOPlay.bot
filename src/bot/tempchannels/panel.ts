import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Guild, type VoiceChannel } from "discord.js";
import { BRAND_COLOR } from "../../lib/colors.ts";
import { guildTr, tempTr } from "../../lib/i18n/bot.ts";
import { logger } from "../../lib/logger.ts";

export async function sendPanel(guild: Guild, channel: VoiceChannel) {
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
