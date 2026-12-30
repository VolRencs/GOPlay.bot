import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, type ButtonInteraction, type StringSelectMenuInteraction } from "discord.js";
import { failInteraction } from "../../lib/errors.ts";
import { SELECT_OPTION_LIMIT } from "../../lib/constants.ts";
import { guildLang } from "../../lib/i18n.ts";
import type { Track } from "../../lib/player/types.ts";
import {
  cycleLoop, getQueueSnapshot, moveQueueTrack, playbackStateOf, removeQueueTracks,
  shuffleQueue, skipCurrent, stopAndLeave, togglePause,
} from "../../lib/player/session.ts";
import { runtime } from "../runtime/registry.ts";
import { NO_MENTIONS, isAdminInteraction, musicTFor } from "./shared.ts";
import { queueView, pageWindow, trackLabel } from "./panel.ts";
import { deletePanelMessage, forgetPanel, panels } from "./panel-manager.ts";

const PENDING_MOVE_TTL_MS = 5 * 60_000;

export function startMusicInteractionTimers(): void {
  runtime.timer("music:pending", 60_000, "MUSIC:PENDING", () => {
    const now = Date.now();
    for (const [key, pending] of pendingMoves) if (now - pending.at > PENDING_MOVE_TTL_MS) pendingMoves.delete(key);
    for (const [key, pending] of pendingRemovals) if (now - pending.at > PENDING_MOVE_TTL_MS) pendingRemovals.delete(key);
  });
}

export async function handlePanelButton(i: ButtonInteraction): Promise<void> {
  const t = musicTFor(i.guildId ?? "");
  const deny = (content: string) => i.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => null);
  try {
    if (!i.inGuild()) return;
    const guildId = i.guildId;
    const queueMenuPage = /^music:(remove|move):(\d+)$/.exec(i.customId);
    if (queueMenuPage) {
      if (!isAdminInteraction(i)) {
        await deny(t("notAdmin"));
        return;
      }
      await openQueueMenu(i, queueMenuPage[1] as "remove" | "move", Number(queueMenuPage[2]), true);
      return;
    }
    const state = playbackStateOf(guildId);
    if (!state) {
      forgetPanel(guildId);
      await deny(t("playerGone"));
      return;
    }
    const queueViewPage = /^music:queue:(\d+)$/.exec(i.customId);
    if (queueViewPage) {
      await openQueueView(i, Number(queueViewPage[1]), true);
      return;
    }
    if (i.customId === "music:queue") {
      await openQueueView(i, 0, false);
      return;
    }
    const isAdmin = isAdminInteraction(i);
    if (i.customId === "music:remove" || i.customId === "music:move") {
      if (!isAdmin) {
        await deny(t("notAdmin"));
        return;
      }
      await openQueueMenu(i, i.customId === "music:remove" ? "remove" : "move", 0, false);
      return;
    }
    if (state.current.requestedBy !== i.user.id && !isAdmin) {
      await deny(t("notController"));
      return;
    }
    switch (i.customId.slice("music:".length)) {
      case "toggle": togglePause(guildId); break;
      case "skip": skipCurrent(guildId); break;
      case "shuffle": shuffleQueue(guildId); break;
      case "loop": cycleLoop(guildId); break;
      case "stop": {
        const ref = panels.get(guildId);
        forgetPanel(guildId);
        stopAndLeave(guildId);
        if (ref) void deletePanelMessage(ref);
        await i.reply({ content: t("stoppedAndLeft"), flags: MessageFlags.Ephemeral }).catch(() => null);
        return;
      }
      default: return;
    }
    await i.deferUpdate().catch(() => null);
  } catch (error) {
    failInteraction("[MUSIC] Кнопка панели не сработала", i, error, t("genericError"), i.guildId);
  }
}

type PendingMove = { from: number; at: number; id: string };
type PendingRemoval = { ids: string[]; at: number };
const pendingMoves = new Map<string, PendingMove>();
const pendingRemovals = new Map<string, PendingRemoval>();
const trackIdentity = (track: Track): string => `${track.query}\u0000${track.requestedBy}`;

function queuePageButtons(prefix: string, page: number, pages: number, t: ReturnType<typeof musicTFor>): ButtonBuilder[] {
  return [
    new ButtonBuilder()
      .setCustomId(`${prefix}${page - 1}`)
      .setLabel(t("queuePrev"))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page === 0),
    new ButtonBuilder()
      .setCustomId(`${prefix}${page + 1}`)
      .setLabel(t("queueNext"))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= pages - 1),
  ];
}

type QueueComponents = ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>[];

async function sendQueuePayload(i: ButtonInteraction, content: string, components: QueueComponents, update: boolean): Promise<void> {
  if (update) await i.update({ content, components, allowedMentions: NO_MENTIONS }).catch(() => null);
  else await i.reply({ content, components, flags: MessageFlags.Ephemeral, allowedMentions: NO_MENTIONS }).catch(() => null);
}

async function openQueueMenu(i: ButtonInteraction, action: "remove" | "move", requestedPage: number, update: boolean): Promise<void> {
  const t = musicTFor(i.guildId ?? "");
  const removing = action === "remove";
  const { queue } = getQueueSnapshot(i.guildId!);
  if (!queue.length) {
    await sendQueuePayload(i, t("queueEmpty"), [], update);
    return;
  }
  if (removing) {
    pendingRemovals.set(`${i.guildId}:${i.user.id}`, { ids: queue.map(trackIdentity), at: Date.now() });
  }
  const { page, pages, start, end } = pageWindow(queue.length, SELECT_OPTION_LIMIT, requestedPage);
  const options = queue.slice(start, end).map((track, index) => {
    const position = start + index;
    return new StringSelectMenuOptionBuilder().setLabel(trackLabel(`${position + 1}. ${track.title}`, 100)).setValue(String(position));
  });
  const menu = new StringSelectMenuBuilder()
    .setCustomId(removing ? "music:rmsel" : "music:mvasrc")
    .setPlaceholder(t(removing ? "selectRemoveHeader" : "selectMoveTrack").slice(0, 100))
    .addOptions(options);
  const prompt = `${t(removing ? "selectRemoveHeader" : "selectMoveTrack")}${pages > 1 ? `\n${t("queuePage", { page: String(page + 1), pages: String(pages) })}` : ""}`;
  const components: ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>[] = [
    new ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>().addComponents(menu),
  ];
  if (pages > 1) {
    components.push(new ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>().addComponents(...queuePageButtons(`music:${action}:`, page, pages, t)));
  }
  await sendQueuePayload(i, prompt, components, update);
}

async function openQueueView(i: ButtonInteraction, requestedPage: number, update: boolean): Promise<void> {
  const t = musicTFor(i.guildId ?? "");
  const view = queueView(i.guildId!, guildLang(i.guildId!), requestedPage);
  const components: QueueComponents = [];
  if (view.pages > 1) {
    components.push(new ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>().addComponents(...queuePageButtons("music:queue:", view.page, view.pages, t)));
  }
  await sendQueuePayload(i, view.content, components, update);
}

export async function handleMusicSelect(i: StringSelectMenuInteraction): Promise<void> {
  const t = musicTFor(i.guildId ?? "");
  try {
    if (!i.inGuild()) return;
    const guildId = i.guildId;
    const deny = (content: string) => i.update({ content, components: [], allowedMentions: NO_MENTIONS }).catch(() => null);
    if (!isAdminInteraction(i)) { await deny(t("notAdmin")); return; }
    const action = i.customId.slice("music:".length);
    const { queue } = getQueueSnapshot(guildId);

    if (action === "rmsel") {
      const key = `${guildId}:${i.user.id}`;
      const pending = pendingRemovals.get(key);
      pendingRemovals.delete(key);
      const indices = i.values.map(Number);
      const unchanged = Boolean(pending && Date.now() - pending.at <= PENDING_MOVE_TTL_MS) && indices.every(index => {
        if (!Number.isInteger(index) || index < 0) return false;
        const track = queue[index];
        return Boolean(track && pending && trackIdentity(track) === pending.ids[index]);
      });
      if (!unchanged) { await deny(t("queueChanged")); return; }
      const removed = removeQueueTracks(guildId, indices);
      await deny(removed.length ? t("removedDone", { n: removed.length }) : t("queueChanged"));
      return;
    }

    if (action === "mvasrc") {
      const from = Number(i.values[0]);
      if (!Number.isInteger(from) || from < 0 || from >= queue.length) { await deny(t("queueChanged")); return; }
      pendingMoves.set(`${guildId}:${i.user.id}`, { from, at: Date.now(), id: trackIdentity(queue[from]!) });
      const showCount = Math.min(queue.length, SELECT_OPTION_LIMIT - 1);
      const options = Array.from({ length: showCount }, (_, slot) => new StringSelectMenuOptionBuilder()
        .setLabel(t("moveToPosition", { n: slot + 1 }))
        .setDescription(trackLabel(queue[slot]!.title, 100))
        .setValue(String(slot)));
      options.push(new StringSelectMenuOptionBuilder().setLabel(t("moveToEnd")).setValue(String(queue.length)));
      const title = trackLabel(queue[from]!.title, 90);
      await i.update({
        content: `${t("selectMovePosition", { title })}${queue.length > showCount ? `\n${t("queueTruncatedNote")}` : ""}`,
        components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder().setCustomId("music:mvadst").setPlaceholder(title).addOptions(options),
        )],
        allowedMentions: NO_MENTIONS,
      }).catch(() => null);
      return;
    }

    if (action === "mvadst") {
      const key = `${guildId}:${i.user.id}`;
      const pending = pendingMoves.get(key);
      pendingMoves.delete(key);
      const to = Number(i.values[0]);
      if (!pending || Date.now() - pending.at > PENDING_MOVE_TTL_MS || !Number.isInteger(to)) { await deny(t("queueChanged")); return; }
      const current = queue[pending.from];
      if (!current || trackIdentity(current) !== pending.id) { await deny(t("queueChanged")); return; }
      const at = moveQueueTrack(guildId, pending.from, to);
      await deny(at >= 0 ? t("movedDone", { title: current.title, n: at + 1 }) : t("queueChanged"));
      return;
    }
  } catch (error) {
    failInteraction("[MUSIC] Выбор в меню очереди не сработал", i, error, t("genericError"), i.guildId);
  }
}
