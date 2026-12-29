import { guildRoute, requireBotToken } from "#lib/guild-access.ts";
import { discordFetch } from "#lib/discord-api.ts";
import { isSnowflake } from "#lib/ids.ts";
import { json, jsonError } from "#lib/json.ts";
import { readJson } from "#lib/http.ts";
import { withTransaction } from "#db/database.ts";
import { embedsQueries, rolesQueries, stmt } from "#db/statements.ts";
import { recordDashboardChange, recordDashboardDiff } from "#lib/dashboard-audit.ts";
import { AUDIT_SECTION } from "#lib/labels.ts";
import { logger } from "#lib/logger.ts";
import { BUTTON_STYLE_IDS, buttonStyleId, DEFAULT_NOTIFY_TEMPLATE, REACTION_OPTION_LIMIT, SELECT_OPTION_LIMIT, type ButtonStyleName } from "#lib/constants.ts";
import { roleModeLabels, roleStyleLabels } from "#lib/labels.ts";
import { roleRef } from "#lib/format.ts";
import { ROLE_MODES, ROLE_STYLES, toDto as toRolePanelDto, type RolePanelInput, type RolePanelRowDto } from "#contracts/roles.ts";
import { stripVariationSelectors, toDiscordEmoji, toDiscordReaction } from "goemoji/discord";
import { CHANNEL_TYPES, resourceError, validateResources } from "#lib/guild-resources.ts";
import { bumpSettingsVersion } from "#lib/settings-cache.ts";
import { createKeyedLock } from "#lib/cache.ts";
import { guildLang, selfRolesTr } from "#lib/i18n/bot.ts";

const isButtonStyle = (value: unknown): value is ButtonStyleName => typeof value === "string" && Object.hasOwn(BUTTON_STYLE_IDS, value);
const panelLocks = createKeyedLock(15_000);

type PanelOption = { roleId: string; label: string; emoji: string; buttonColor: ButtonStyleName };

function storedOptions(panelId: number): PanelOption[] {
  return stmt.panelOptions.all(panelId).map(row => ({
    roleId: row.role_id,
    label: row.label,
    emoji: row.emoji ?? "",
    buttonColor: isButtonStyle(row.button_color) ? row.button_color : "primary",
  }));
}

function reactionEmoji(option: PanelOption): string {
  return toDiscordReaction(option.emoji || "✅");
}

const panelAuditView = (title: string, roleIds: readonly string[], style: string, limit: number, mode: string, notify: boolean, template: string | null) => ({
  "Название": title,
  "Роли": roleIds.map(roleRef),
  "Стиль": roleStyleLabels[style] ?? style,
  "Лимит ролей": limit > 0 ? limit : "без лимита",
  "Режим": roleModeLabels[mode] ?? mode,
  "Уведомления": notify,
  "Шаблон уведомления": template,
});

function readOptions(value: RolePanelInput): PanelOption[] {
  const valid = (raw: { roleId: string; label?: string; emoji?: string; buttonColor?: string }[]) => {
    const seen = new Set<string>();
    return raw
      .filter(o => Boolean(o) && typeof o === "object" && typeof o.roleId === "string" && o.roleId)
      .filter(o => {
        if (seen.has(o.roleId)) return false;
        seen.add(o.roleId);
        return true;
      })
      .map(o => ({
        roleId: o.roleId,
        label: String(o.label ?? ""),
        emoji: typeof o.emoji === "string" ? stripVariationSelectors(o.emoji).slice(0, 96) : "",
        buttonColor: isButtonStyle(o.buttonColor) ? o.buttonColor : "primary",
      }));
  };
  if (Array.isArray(value.options)) return valid(value.options);
  return [];
}

export const GET = guildRoute(async (_, { guildId }) => {
  return json<RolePanelRowDto[]>(rolesQueries.list.all(guildId).map(toRolePanelDto));
});

const postPanel = guildRoute(async (request, { guildId, user }) => {
  const value = await readJson<RolePanelInput>(request);
  if (!value) return jsonError("Некорректный запрос.");
  if (Array.isArray(value.options) && value.options.length > SELECT_OPTION_LIMIT) return jsonError(`Для панели доступно не более ${SELECT_OPTION_LIMIT} ролей.`);
  const options = readOptions(value);
  if (!options.length) return jsonError("Добавьте хотя бы одну роль.");
  if (!Number.isInteger(value.embedId)) return jsonError("Выберите отправленное сообщение.");
  if ((value.channelId && !isSnowflake(value.channelId)) || (value.messageId && !isSnowflake(value.messageId)) || options.some(o => !isSnowflake(o.roleId)))
    return jsonError("Некорректный канал или роль.");
  const tpl = rolesQueries.embedTemplate.get(value.embedId, guildId);
  if (!tpl?.name) return jsonError("Шаблон не найден", 404);
  if (!value.channelId || !value.messageId) return jsonError("Выберите уже отправленное сообщение.");
  const sending = embedsQueries.sendingByMessage.get(guildId, value.channelId, value.messageId);
  if (!sending) return jsonError("Выберите сообщение, отправленное ботом в этом сервере.", 400);
  const embed = { channel_id: value.channelId, message_id: value.messageId, name: tpl.name };
  const tokenError = requireBotToken();
  if (tokenError) return tokenError;
  const resources = await validateResources(guildId, {
    channels: { ids: [value.channelId], types: CHANNEL_TYPES.text },
    roles: { ids: options.map(option => option.roleId), assignable: true },
  });
  if (!resources.ok) return resourceError(resources);
  const style = value.style === undefined ? "buttons" : value.style;
  if (!ROLE_STYLES.includes(style)) return jsonError("Некорректный тип панели.");
  if (style === "reaction") {
    if (options.length > REACTION_OPTION_LIMIT) return jsonError(`Для реакций доступно не более ${REACTION_OPTION_LIMIT} ролей.`);
    const reactionEmojis = options.map(o => toDiscordReaction(o.emoji || "✅"));
    if (new Set(reactionEmojis).size !== reactionEmojis.length) return jsonError("Эмодзи реакций должны быть уникальными.");
  }
  if (value.roleLimit !== undefined && value.roleLimit !== null && (typeof value.roleLimit !== "number" || !Number.isInteger(value.roleLimit))) return jsonError("Некорректный лимит ролей.");
  if (value.notifyEnabled !== undefined && typeof value.notifyEnabled !== "boolean") return jsonError("Некорректная настройка уведомлений.");
  if (value.notifyTemplate !== undefined && value.notifyTemplate !== null && typeof value.notifyTemplate !== "string") return jsonError("Некорректный шаблон уведомления.");
  const roleLimit = Math.max(0, Math.min(SELECT_OPTION_LIMIT, typeof value.roleLimit === "number" ? value.roleLimit : 0));
  const notifyEnabled = value.notifyEnabled === true;
  const roleMode = value.roleMode === undefined ? "toggle" : value.roleMode;
  if (!ROLE_MODES.includes(roleMode)) return jsonError("Некорректный режим выдачи ролей.");
  const template = (typeof value.notifyTemplate === "string" ? value.notifyTemplate.slice(0, 500) : "") || DEFAULT_NOTIFY_TEMPLATE;
  let panelId: number;
  let created = false;
  let beforePanel: { channel_id: string | null; message_id: string | null; title: string; style: string; role_limit: number; role_mode: string; notify_enabled: number; notify_template: string | null } | undefined;
  let beforeRoleIds: string[] = [];
  let beforeOptions: PanelOption[] = [];
  if (value.panelId !== undefined && value.panelId !== null) {
    if (!Number.isInteger(value.panelId) || value.panelId < 1) return jsonError("Некорректная панель.");
    beforePanel = rolesQueries.panelGet.get(value.panelId, guildId);
    if (!beforePanel) return jsonError("Панель не найдена", 404);
    const occupied = rolesQueries.panelByMessage.get(guildId, embed.channel_id, embed.message_id);
    if (occupied && occupied.id !== value.panelId) return jsonError("На этом сообщении уже есть другая панель самовыдачи.", 409);
    panelId = value.panelId;
    beforeRoleIds = stmt.panelOptionEmoji.all(panelId).map(row => row.role_id);
    beforeOptions = storedOptions(panelId);
  } else {
    const existing = rolesQueries.panelByMessage.get(guildId, embed.channel_id, embed.message_id);
    if (existing) return jsonError("На этом сообщении уже есть панель самовыдачи. Откройте её в списке и сохраните изменения.", 409);
    try {
      panelId = withTransaction(() => {
        const id = Number(rolesQueries.insert.run(guildId, embed.channel_id, embed.message_id, embed.name, style, roleLimit, roleMode, +notifyEnabled, template, Date.now()).lastInsertRowid);
        for (const option of options) {
          rolesQueries.optionInsert.run(id, option.roleId, (option.label || embed.name).slice(0, 80), option.emoji || null, option.buttonColor);
        }
        bumpSettingsVersion(guildId);
        return id;
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes("UNIQUE constraint failed")) return jsonError("На этом сообщении уже есть панель самовыдачи.", 409);
      throw error;
    }
    created = true;
  }
  const persistOptions = () => {
    if (created) return;
    withTransaction(() => {
      if (rolesQueries.update.run(embed.channel_id, embed.message_id, embed.name, style, roleLimit, roleMode, +notifyEnabled, template, Date.now(), panelId, guildId).changes === 0)
        throw new Error("panel deleted concurrently");
      rolesQueries.optionsDelete.run(panelId);
      for (const option of options) {
        rolesQueries.optionInsert.run(panelId, option.roleId, (option.label || embed.name).slice(0, 80), option.emoji || null, option.buttonColor);
      }
      bumpSettingsVersion(guildId);
    });
  };
  const patchMessage = async (channelId: string, messageId: string, components: unknown[]) => {
    const response = await discordFetch(`/channels/${channelId}/messages/${messageId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ components }) });
    if (!response.ok) throw new Error(`patch ${response.status}`);
  };
  const clearReactions = async (channelId: string, messageId: string) => {
    const response = await discordFetch(`/channels/${channelId}/messages/${messageId}/reactions`, { method: "DELETE" });
    if (!response.ok) throw new Error(`reactions ${response.status}`);
  };
  const addReactions = async (channelId: string, messageId: string, list: readonly PanelOption[]) => {
    for (const option of list) {
      const added = await discordFetch(`/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(reactionEmoji(option))}/@me`, { method: "PUT" });
      if (!added.ok) throw new Error(`reaction ${added.status}`);
    }
  };
  const removeReaction = async (channelId: string, messageId: string, option: PanelOption) => {
    const removed = await discordFetch(`/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(reactionEmoji(option))}/@me`, { method: "DELETE" });
    if (!removed.ok && removed.status !== 404) throw new Error(`reaction delete ${removed.status}`);
  };
  const applyDiscordState = async (
    targetStyle: string,
    targetPanelId: number,
    channelId: string,
    messageId: string,
    embedName: string,
    limit: number,
    list: readonly PanelOption[],
    previous?: { style: string; channelId: string; messageId: string; options: readonly PanelOption[] },
  ) => {
    if (targetStyle === "reaction") {
      // Add new reactions first, then remove stale ones so a failed request does not erase the old panel.
      await addReactions(channelId, messageId, list);
      if (previous?.style === "reaction" && previous.channelId === channelId && previous.messageId === messageId) {
        const desired = new Set(list.map(reactionEmoji));
        for (const option of previous.options) {
          if (!desired.has(reactionEmoji(option))) await removeReaction(channelId, messageId, option);
        }
      }
    } else if (targetStyle === "select") {
      const maxValues = limit <= 0 ? Math.min(list.length, SELECT_OPTION_LIMIT) : Math.min(limit, list.length);
      const component = {
        type: 3,
        custom_id: `roles:${targetPanelId}`,
        placeholder: selfRolesTr(guildLang(guildId), "selectPlaceholder"),
        min_values: 0,
        max_values: maxValues,
        options: list.map(o => ({ label: (o.label || embedName).slice(0, 100), value: o.roleId, emoji: toDiscordEmoji(o.emoji) })),
      };
      await patchMessage(channelId, messageId, [{ type: 1, components: [component] }]);
    } else {
      const buttons = list.map(o => ({ type: 2, style: buttonStyleId(o.buttonColor), label: (o.label || embedName).slice(0, 80), custom_id: `role:${targetPanelId}:${o.roleId}`, emoji: toDiscordEmoji(o.emoji) }));
      const rows = [];
      for (let index = 0; index < buttons.length; index += 5) rows.push({ type: 1, components: buttons.slice(index, index + 5) });
      await patchMessage(channelId, messageId, rows);
    }
  };
  const rollbackCreatedPanel = async () => {
    if (!created) return;
    withTransaction(() => {
      rolesQueries.delete.run(panelId, guildId);
      bumpSettingsVersion(guildId);
    });
    try {
      if (style === "reaction") await clearReactions(embed.channel_id, embed.message_id);
      else await patchMessage(embed.channel_id, embed.message_id, []);
    } catch (cleanupError) { logger.warn("[ROLES] Не удалось очистить частичную привязку панели", guildId, panelId, cleanupError); }
  };
  const restoreBeforePanel = async () => {
    if (!beforePanel?.channel_id || !beforePanel.message_id) return;
    const oldChannel = beforePanel.channel_id;
    const oldMessage = beforePanel.message_id;
    const sameTarget = oldChannel === embed.channel_id && oldMessage === embed.message_id;
    try {
      if (!sameTarget) {
        if (style === "reaction") await clearReactions(embed.channel_id, embed.message_id);
        else await patchMessage(embed.channel_id, embed.message_id, []);
        return;
      }
      if (beforePanel.style === "reaction") {
        await clearReactions(oldChannel, oldMessage);
        await patchMessage(oldChannel, oldMessage, []);
        await addReactions(oldChannel, oldMessage, beforeOptions);
      } else {
        if (style === "reaction") await clearReactions(oldChannel, oldMessage);
        await applyDiscordState(beforePanel.style, panelId, oldChannel, oldMessage, beforePanel.title, beforePanel.role_limit, beforeOptions);
      }
    } catch (rollbackError) {
      logger.warn("[ROLES] Не удалось восстановить старые элементы панели", guildId, panelId, rollbackError);
    }
  };
  try {
    await applyDiscordState(style, panelId, embed.channel_id, embed.message_id, embed.name, roleLimit, options,
      beforePanel?.style === "reaction" || style === "reaction"
        ? { style: beforePanel?.style ?? style, channelId: beforePanel?.channel_id ?? embed.channel_id, messageId: beforePanel?.message_id ?? embed.message_id, options: beforeOptions }
        : undefined);
  } catch (error) {
    logger.warn("[ROLES] Привязка панели к сообщению не удалась", guildId, error);
    if (created) await rollbackCreatedPanel();
    else await restoreBeforePanel();
    return jsonError("Не удалось привязать элементы к исходному сообщению", 502);
  }
  try {
    persistOptions();
  } catch (error) {
    const concurrent = error instanceof Error && error.message === "panel deleted concurrently";
    logger.warn(concurrent ? "[ROLES] Панель удалена параллельно во время сохранения" : "[ROLES] Не удалось сохранить панель", guildId, error);
    if (!created) await restoreBeforePanel();
    return concurrent
      ? jsonError("Панель была удалена другим модератором во время сохранения.", 409)
      : jsonError("Не удалось сохранить панель.", 500);
  }
  if (beforePanel) {
    const moved = beforePanel.channel_id !== embed.channel_id || beforePanel.message_id !== embed.message_id;
    try {
      if (moved && beforePanel.channel_id && beforePanel.message_id) {
        await patchMessage(beforePanel.channel_id, beforePanel.message_id, []);
        if (beforePanel.style === "reaction") await clearReactions(beforePanel.channel_id, beforePanel.message_id);
      } else if (beforePanel.style === "reaction" && style !== "reaction") {
        await clearReactions(embed.channel_id, embed.message_id);
      } else if (beforePanel.style !== "reaction" && style === "reaction") {
        await patchMessage(embed.channel_id, embed.message_id, []);
      }
    } catch (error) {
      logger.warn("[ROLES] Не удалось очистить старые элементы панели", guildId, error);
    }
  }
  const styleLabel = roleStyleLabels[style] ?? style;
  if (beforePanel) {
    recordDashboardDiff(guildId, user, AUDIT_SECTION.roles, `Панель «${embed.name}»: `,
      panelAuditView(beforePanel.title, beforeRoleIds, beforePanel.style, beforePanel.role_limit, beforePanel.role_mode, Boolean(beforePanel.notify_enabled), beforePanel.notify_template),
      panelAuditView(embed.name, options.map(o => o.roleId), style, roleLimit, roleMode, notifyEnabled, template));
  } else {
    recordDashboardChange(guildId, user, AUDIT_SECTION.roles, `Создана панель «${embed.name}» · ${options.length} ${styleLabel}`);
  }
  return json({ ok: true, panelId });
});

const deletePanel = guildRoute(async (request, { guildId, user }) => {
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id < 1) return jsonError("Некорректный идентификатор панели.");
  const panel = rolesQueries.forDelete.get(id, guildId);
  if (!panel) return jsonError("Панель не найдена.", 404);
  const tokenError = requireBotToken();
  if (tokenError) return tokenError;
  const headers = { "content-type": "application/json" };
  let response: Response | undefined;
  let discordFailed = false;
  try {
    if (panel.style === "reaction") {
      const options = stmt.panelOptionEmoji.all(id);
      for (const option of options) {
        const current = await discordFetch(`/channels/${panel.channel_id}/messages/${panel.message_id}/reactions/${encodeURIComponent(toDiscordReaction(option.emoji ?? "✅"))}/@me`, { method: "DELETE" });
        if (response === undefined && !current.ok && current.status !== 404) response = current;
      }
    } else {
      response = await discordFetch(`/channels/${panel.channel_id}/messages/${panel.message_id}`, { method: "PATCH", headers, body: JSON.stringify({ components: [] }) });
    }
  } catch (error) {
    discordFailed = true;
    logger.warn("[ROLES] Не удалось удалить элементы панели в Discord", guildId, id, error);
  }
  withTransaction(() => {
    rolesQueries.delete.run(id, guildId);
    bumpSettingsVersion(guildId);
    recordDashboardChange(guildId, user, AUDIT_SECTION.roles, `Удалена панель «${panel.title}»`);
  });
  if (discordFailed || (response && !response.ok && response.status !== 404)) return json({ ok: true, warning: "Панель удалена из dashboard, но Discord не подтвердил удаление элементов." });
  return json({ ok: true });
});

export const POST: typeof postPanel = (event) => panelLocks(`${event.params.guildId}:roles`, async () => postPanel(event));
export const DELETE: typeof deletePanel = (event) => panelLocks(`${event.params.guildId}:roles`, async () => deletePanel(event));
