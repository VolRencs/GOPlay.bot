<script lang="ts">
  import { Trash2 } from "@lucide/svelte";
  import { buttonColorOptionsList } from "#contracts/dashboard.ts";
  import type { EmbedDto, EmbedSendingDto, EmbedsGetDto } from "#contracts/embeds.ts";
  import { defaultPanelOption, emptyRolePanelForm, groupRolePanels, rolePanelFormFromDraft, rolePanelFormFromSaved, type PanelOptionInput, type RolePanelForm, type RolePanelRowDto, type SavedRolePanel } from "#contracts/roles.ts";
  import { roleStyleLabels } from "../../lib/labels.ts";
  import { REACTION_OPTION_LIMIT, SELECT_OPTION_LIMIT } from "../../lib/constants.ts";
  import { stripVariationSelectors, toDiscordReaction } from "goemoji/discord";
  import CardHeader from "./ui/CardHeader.svelte";
  import RangeField from "./ui/RangeField.svelte";
  import SaveButton from "./ui/SaveButton.svelte";
  import Select from "./ui/Select.svelte";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import ToggleRow from "./ui/ToggleRow.svelte";
  import TextField from "./ui/TextField.svelte";
  import EmojiPicker from "./ui/EmojiPicker.svelte";
  import Workbench from "./ui/Workbench.svelte";
  import WorkbenchItem from "./ui/WorkbenchItem.svelte";
  import { confirmAction } from "./state.svelte.ts";
  import { formatTime } from "../../lib/format.ts";
  import { apiGet, apiJson, apiSend } from "./api.ts";
  import { createApiResource, createConfigDraft, createDraftEditor, createPanelAction } from "./state.svelte.ts";
  import { createSettingsTab } from "./state.svelte.ts";
  import { useDashboard, useRegisterChanges } from "./state.svelte.ts";
  import { stableJson } from "../../lib/json.ts";
  import { guildEndpoint } from "#contracts/dashboard.ts";

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  const resources = $derived(dash.resources);
  const roles = $derived(resources?.roles ?? []);
  const autoroleTab = createSettingsTab("autorole");
  const autoroleValue = $derived(autoroleTab.value);
  const autoroleSaved = $derived(autoroleTab.saved);
  const autoroleError = $derived(autoroleTab.loadError);
  const emojis = $derived(resources?.emojis ?? []);
  const channels = $derived(resources?.channels ?? []);

  const resource = createApiResource(
    async (signal: AbortSignal) => {
      const [embedResult, rowsResult] = await Promise.all([
        apiGet<EmbedsGetDto>(guildEndpoint(guildId, "embeds"), signal),
        apiGet<RolePanelRowDto[]>(guildEndpoint(guildId, "roles"), signal),
      ]);
      if (!embedResult.ok) return { ok: false as const, error: embedResult.error };
      if (!rowsResult.ok) return { ok: false as const, error: rowsResult.error };
      return { ok: true as const, data: { embeds: embedResult.data.embeds, sendings: embedResult.data.sendings, panels: groupRolePanels(rowsResult.data) } };
    },
    () => [guildId],
    { embeds: [] as EmbedDto[], sendings: [] as EmbedSendingDto[], panels: [] as SavedRolePanel[] },
  );
  const data = $derived(resource.data);
  const embeds = $derived(data.embeds);
  const sendings = $derived(data.sendings);
  const panels = $derived(data.panels);
  const embedNameById = $derived(new Map(embeds.map(embed => [embed.id, embed.name])));
  const channelNameById = $derived(new Map(channels.map(channel => [channel.id, channel.name])));
  const sendingOptions = $derived([{ value: "", label: "Выберите сообщение" }, ...sendings.map(sending => ({
    value: String(sending.id),
    label: `${embedNameById.get(sending.embedId) ?? "Embed"} · #${channelNameById.get(sending.channelId) ?? sending.channelId} · ${formatTime(sending.sentAt)}`,
  }))]);
  const panelAction = createPanelAction({ onDone: dash.notify, onError: dash.fail });
  const busy = $derived(panelAction.busy);
  const draft = createConfigDraft<RolePanelForm>(emptyRolePanelForm, true);
  const form = $derived(draft.value);
  const dirty = $derived(draft.dirty);
  const panelId = $derived(form.panelId);
  const sendingId = $derived(form.sendingId);
  const options = $derived(form.options);
  const style = $derived(form.style);
  const limit = $derived(form.limit);
  const mode = $derived(form.mode);
  const notify = $derived(form.notify);
  const template = $derived(form.template);
  const optionLimit = $derived(style === "reaction" ? REACTION_OPTION_LIMIT : SELECT_OPTION_LIMIT);

  const set = (patch: Partial<RolePanelForm>) => draft.setValue(current => ({ ...current, ...patch }));
  const updateOption = (index: number, change: Partial<PanelOptionInput>) => set({ options: options.with(index, { ...options[index]!, ...change }) });

  const editor = createDraftEditor<RolePanelForm, SavedRolePanel>({
    draft,
    key: `goplay-draft-roles-${dash.guildId}`,
    enabled: () => Boolean(guildId),
    dirty: () => dirty,
    deps: () => [form],
    value: () => form,
    empty: emptyRolePanelForm,
    fromItem: panel => rolePanelFormFromSaved(panel, sendings),
    items: () => panels,
    idOf: state => state.panelId,
    restore: saved => {
      const restored = rolePanelFormFromDraft(saved);
      return restored
        ? { value: restored, ...(restored.panelId !== undefined ? { pendingId: restored.panelId } : {}) }
        : null;
    },
    ready: () => !resource.loading && !resource.error,
  });
  const edit = (panel: SavedRolePanel) => editor.edit(panel);
  const reset = (force = false) => editor.reset(force);
  const restoreSaved = () => editor.restoreSaved();

  async function remove(panel: SavedRolePanel) {
    if (!(await confirmAction(`Удалить панель «${panel.title}»? Бот постарается снять кнопки и реакции с сообщения в Discord.`, "Удалить", "danger"))) return;
    await panelAction.run(
      () => apiSend<{ warning?: string }>(guildEndpoint(guildId, `roles?id=${panel.id}`), { method: "DELETE" }, "Не удалось удалить панель."),
      data => {
        if (draft.value.panelId === panel.id) void reset(true);
        return { message: data.warning ?? "Панель самовыдачи удалена.", ...(data.warning ? { tone: "warn" as const } : {}) };
      },
      resource.reload,
    );
  }

  async function publish(report = true): Promise<boolean> {
    if (panelAction.busy) return false;
    const sending = sendings.find(x => x.id === Number(form.sendingId));
    if (!sending) { dash.fail("Выберите отправленное сообщение."); return false; }
    const activeOptions = form.options.filter(o => o.roleId);
    if (!activeOptions.length) { dash.fail("Добавьте хотя бы одну роль."); return false; }
    if (activeOptions.length > optionLimit) { dash.fail(`Для этого типа панели доступно не более ${optionLimit} ролей.`); return false; }
    if (form.style === "reaction") {
      const reactions = activeOptions.map(o => toDiscordReaction(stripVariationSelectors(o.emoji).slice(0, 96) || "✅"));
      if (new Set(reactions).size !== reactions.length) { dash.fail("Эмодзи реакций должны быть уникальными."); return false; }
    }
    const requestValue = draft.value;
    const requestSnapshot = stableJson(requestValue);
    const ok = await panelAction.run(
      () => apiJson<{ panelId?: number }>(guildEndpoint(guildId, "roles"), "POST", { panelId: requestValue.panelId, embedId: sending.embedId, channelId: sending.channelId, messageId: sending.messageId, style: requestValue.style, roleLimit: requestValue.limit, roleMode: requestValue.mode, notifyEnabled: requestValue.notify, notifyTemplate: requestValue.template, options: requestValue.options }, "Не удалось сохранить панель."),
      data => {
        const message = report ? { message: requestValue.panelId ? "Панель самовыдачи обновлена." : "Панель самовыдачи сохранена." } : undefined;
        if (draft.value.panelId !== requestValue.panelId) return message;
        const changed = stableJson(draft.value) !== requestSnapshot;
        const next = { ...requestValue, panelId: requestValue.panelId ?? data.panelId };
        if (!changed && draft.value === requestValue) {
          draft.commit(next);
        } else {
          draft.markSaved(next);
          if (requestValue.panelId === undefined && data.panelId) {
            draft.setValue(current => current.panelId === undefined ? { ...current, panelId: data.panelId } : current);
          }
        }
        return message;
      },
      resource.reload,
    );
    return ok === true;
  }

  useRegisterChanges("roles", () => ({ dirty, save: publish, discard: restoreSaved }));

  const error = $derived(resource.error);
  const loading = $derived(resource.loading);
</script>

<section class="panel-stack">
  <SettingsGate error={autoroleError} loaded={autoroleSaved !== null} onRetry={autoroleTab.reload}>
    <section class="card settings-card">
      <CardHeader title="Автороль при входе" muted="Роль, которая выдаётся новым участникам автоматически." />
      <ToggleRow label="Выдавать роль при входе" checked={autoroleValue.enabled} onChange={enabled => autoroleTab.setValue({ ...autoroleValue, enabled })} />
      {#if autoroleValue.enabled}
        <label>
          Роль
          <Select
            value={autoroleValue.roleId ?? ""}
            onChange={roleId => autoroleTab.setValue({ ...autoroleValue, roleId: roleId || null })}
            ariaLabel="Роль при входе"
            placeholder="Выберите роль"
            options={[{ value: "", label: "Не выбрана" }, ...roles.map(role => ({ value: role.id, label: role.name }))]}
          />
        </label>
      {/if}
    </section>
  </SettingsGate>
  <SettingsGate error={error} loaded={!loading || panels.length > 0} onRetry={resource.reload} loading="Загрузка панелей">
    <section class="panel-stack">
    <Workbench listLabel={`Панели · ${panels.length}`}>
      {#snippet list()}
        {#if panels.length}
          {#each panels as panel (panel.id)}
            <WorkbenchItem active={panelId === panel.id} onClick={() => void edit(panel)}>
              {#snippet title()}{panel.title}{/snippet}
              {#snippet meta()}{roleStyleLabels[panel.style]} · {panel.options.length} ролей{/snippet}
              {#snippet actions()}
                <button type="button" class="btn danger small icon-only" disabled={busy} onclick={() => void remove(panel)} aria-label={`Удалить панель ${panel.title}`}><Trash2 size={14} /></button>
              {/snippet}
            </WorkbenchItem>
          {/each}
        {:else}
          <p class="muted">Панелей пока нет.</p>
        {/if}
      {/snippet}
      <article class="card workbench-editor">
        <div class="workbench-editor-head">
          <h2>{panelId ? "Редактирование панели" : "Новая панель самовыдачи"}</h2>
          <div class="row-actions">
            <SaveButton saving={busy} disabled={!dirty || !roles.length} onClick={() => void publish()} label={panelId ? "Сохранить изменения" : "Сохранить панель"} />
            {#if panelId}<button type="button" class="btn secondary small" disabled={busy} onclick={() => void reset()}>Новая</button>{/if}
          </div>
        </div>
        <div class="workbench-editor-body is-simple">
          <div class="rule-config">
          <label>Отправленное сообщение<Select
            value={sendingId}
            onChange={sendingId => set({ sendingId })}
            ariaLabel="Отправленное сообщение"
            placeholder="Выберите сообщение"
            options={sendingOptions}
          /></label>
          <label>Тип<Select
            value={style}
            onChange={value => {
              const nextStyle = value as RolePanelForm["style"];
              const maxLimit = nextStyle === "reaction" ? REACTION_OPTION_LIMIT : SELECT_OPTION_LIMIT;
              set({ style: nextStyle, limit: Math.min(limit, maxLimit) });
            }}
            ariaLabel="Тип панели"
            options={[{ value: "buttons", label: "Кнопка" }, { value: "select", label: "Меню выбора" }, { value: "reaction", label: "Реакция" }]}
          /></label>
          <div class="field-wide">
            <span class="field-label">Роли</span>
            <div class="role-options">
              {#each options as option, index (index)}
                <div class="role-option">
                  <label>
                    Роль
                    <Select
                      value={option.roleId}
                      onChange={roleId => updateOption(index, { roleId })}
                      ariaLabel={`Роль ${index + 1}`}
                      placeholder={roles.length ? "Выберите роль" : "Нет доступных ролей"}
                      options={roles.map(r => ({ value: r.id, label: r.name }))}
                    />
                  </label>
                  {#if style !== "reaction"}
                    <TextField
                      label="Подпись"
                      value={option.label}
                      maxlength={80}
                      placeholder={style === "buttons" ? "Надпись на кнопке" : "Название пункта"}
                      onChange={label => updateOption(index, { label })}
                    />
                  {/if}
                  <EmojiPicker value={option.emoji} onChange={emoji => updateOption(index, { emoji })} serverEmojis={emojis} />
                  {#if style === "buttons"}
                    <label>
                      Цвет кнопки
                      <Select value={option.buttonColor} onChange={buttonColor => updateOption(index, { buttonColor })} ariaLabel="Цвет кнопки" options={buttonColorOptionsList} />
                    </label>
                  {/if}
                  <button type="button" class="btn danger" disabled={options.length <= 1} onclick={() => set({ options: options.filter((_, n) => n !== index) })} aria-label={`Удалить роль ${index + 1}`}>Удалить</button>
                </div>
              {/each}
            </div>
            <button type="button" class="btn secondary" disabled={options.length >= optionLimit} onclick={() => set({ options: [...options, defaultPanelOption()] })}>Добавить роль</button>
          </div>
          <RangeField
            className="field-wide"
            label="Лимит ролей"
            value={limit}
            min={0}
            max={optionLimit}
            formatValue={value => value ? `${value}` : "Без лимита"}
            minLabel="0"
            maxLabel={String(optionLimit)}
            hint="Сколько ролей участник может выбрать в этой панели одновременно."
            onChange={value => set({ limit: value })}
          />
          <label>Режим<Select
            value={mode}
            onChange={mode => set({ mode: mode as RolePanelForm["mode"] })}
            ariaLabel="Режим выдачи"
            options={[{ value: "toggle", label: "Переключить" }, { value: "add", label: "Выдать" }, { value: "remove", label: "Забрать" }]}
          /></label>
          <ToggleRow label="Уведомлять пользователя" checked={notify} onChange={notify => set({ notify })} />
          {#if notify}<TextField label="Текст уведомления" value={template} maxlength={500} onChange={template => set({ template })} />{/if}
          </div>
        </div>
      </article>
    </Workbench>
    </section>
  </SettingsGate>
</section>
