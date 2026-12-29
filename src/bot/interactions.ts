import { MessageFlags, type ButtonInteraction, type Client, type Interaction, type StringSelectMenuInteraction } from "discord.js";
import { handleChatCommand } from "./commands.ts";
import { handleLevelCommand } from "./levels/index.ts";
import { handleMusicCommand, handleStopCommand } from "./music/index.ts";
import { trModeration } from "../lib/i18n/bot/moderation.ts";
import { guildLang } from "../lib/i18n/bot.ts";
import { failInteraction } from "../lib/errors.ts";
import { applyPanelRoleSafe, panelNotifies } from "./self-roles.ts";
import { count } from "../lib/perf.ts";
import { onInteraction } from "./events.ts";
import { runtime } from "./runtime/registry.ts";

export function registerInteractions(client: Client): void {
  runtime.attach(client);
  onInteraction("INTERACTION", routeInteraction);
}

async function handleRoleInteraction(i: ButtonInteraction | StringSelectMenuInteraction, panelId: number, roleIds: string[]): Promise<void> {
  const guild = i.guild;
  if (!guild || !Number.isInteger(panelId) || panelId < 1) return;
  const ephemeral = panelNotifies(guild.id, panelId);
  if (ephemeral) await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => null);
  else await i.deferUpdate().catch(() => null);
  const results = await Promise.all(roleIds.map(roleId => applyPanelRoleSafe(guild.id, panelId, roleId, guild, i.user.id)));
  const messages = results.filter(result => result.notify).map(result => result.text);
  if (messages.length) {
    if (ephemeral) await i.editReply({ content: messages.join("\n") }).catch(() => null);
    else await i.followUp({ content: messages.join("\n"), flags: MessageFlags.Ephemeral }).catch(() => null);
  } else if (ephemeral) {
    await i.deleteReply().catch(() => null);
  }
}

async function routeInteraction(i: Interaction) {
  try {
    count("events.interaction");
    if (i.isChatInputCommand()) {
      if (await handleMusicCommand(i)) return;
      if (await handleStopCommand(i)) return;
      if (await handleLevelCommand(i)) return;
      if (!await handleChatCommand(i)) await i.reply({ content: trModeration(guildLang(i.guildId ?? ""), "genericError"), flags: MessageFlags.Ephemeral }).catch(() => null);
    }
    if (i.isButton() && i.customId.startsWith("role:")) {
      const [, id, roleId] = i.customId.split(":");
      if (id && roleId) await handleRoleInteraction(i, Number(id), [roleId]);
    }
    if (i.isStringSelectMenu() && i.customId.startsWith("roles:")) {
      await handleRoleInteraction(i, Number(i.customId.split(":")[1]), i.values);
    }
  } catch (error) {
    failInteraction("[INTERACTION] Обработка взаимодействия не удалась", i, error, trModeration(guildLang(i.guildId ?? ""), "genericError"), i.guildId ?? "dm");
  }
}
