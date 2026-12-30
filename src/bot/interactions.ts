import { MessageFlags, type ButtonInteraction, type Client, type Interaction, type StringSelectMenuInteraction } from "discord.js";
import { handleChatCommand } from "./commands.ts";
import { handleLevelCommand } from "./levels/index.ts";
import { handleMusicCommand, handleStopCommand } from "./music/index.ts";
import { handleRankCommand } from "./rank/index.ts";
import { guildLang, trModeration } from "../lib/i18n.ts";
import { failInteraction, parseCustomId, replyEphemeral } from "../lib/errors.ts";
import { applyPanelRoleSafe, panelNotifies } from "./self-roles.ts";
import { count } from "../lib/perf.ts";
import { onInteraction } from "./runtime/registry.ts";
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

const featureCommandHandlers = [handleMusicCommand, handleStopCommand, handleLevelCommand, handleRankCommand];

async function routeInteraction(i: Interaction) {
  try {
    count("events.interaction");
    if (i.isChatInputCommand()) {
      for (const handler of featureCommandHandlers) if (await handler(i)) return;
      if (!await handleChatCommand(i)) await replyEphemeral(i, trModeration(guildLang(i.guildId ?? ""), "genericError"));
    }
    if (i.isButton()) {
      const parts = parseCustomId(i.customId, "role:");
      if (parts?.[0] && parts[1]) await handleRoleInteraction(i, Number(parts[0]), [parts[1]]);
    }
    if (i.isStringSelectMenu()) {
      const parts = parseCustomId(i.customId, "roles:");
      if (parts?.[0]) await handleRoleInteraction(i, Number(parts[0]), i.values);
    }
  } catch (error) {
    failInteraction("[INTERACTION] Обработка взаимодействия не удалась", i, error, trModeration(guildLang(i.guildId ?? ""), "genericError"), i.guildId ?? "dm");
  }
}
