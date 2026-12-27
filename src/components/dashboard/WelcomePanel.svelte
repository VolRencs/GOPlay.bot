<script lang="ts">
  import { parseImageConfig, WELCOME_BACKGROUND_MIME_TYPES } from "#lib/welcome.ts";
  import { welcomeDefaults, type WelcomeDto } from "#contracts/welcome.ts";
  import { MAX_BACKGROUND_BYTES } from "#lib/constants.ts";
  import SettingsGate from "./ui/SettingsGate.svelte";
  import { confirmAction } from "./ui/confirm.svelte.ts";
  import { createObjectUrl } from "./actions.svelte.ts";
  import { apiSend, apiUpload, type UploadProgress } from "./api.ts";
  import { useDashboard } from "./DashboardContext.svelte.ts";
  import { createSettingsTab } from "./settingsTab.svelte.ts";
  import WelcomeMemberEvent from "./WelcomeMemberEvent.svelte";
  import { guildEndpoint } from "#contracts/dashboard.ts";

  const welcomeVariables: [string, string][] = [
    ["{user}", "упоминание"], ["{username}", "имя пользователя"], ["{displayName}", "имя на сервере"], ["{server}", "сервер"],
    ["{count}", "участников"], ["{memberCount}", "участников"], ["{userId}", "ID пользователя"], ["{userAvatar}", "аватар"], ["{serverIcon}", "иконка сервера"],
  ];
  const ALLOWED_BACKGROUND_TYPES = new Set<string>(WELCOME_BACKGROUND_MIME_TYPES);
  const megabyteFormat = new Intl.NumberFormat("ru-RU", { style: "unit", unit: "megabyte", maximumFractionDigits: 1 });
  const kilobyteFormat = new Intl.NumberFormat("ru-RU", { style: "unit", unit: "kilobyte", maximumFractionDigits: 0 });
  const formatBytes = (bytes: number) => bytes <= 0
    ? "0 Б"
    : bytes >= 1024 * 1024
      ? megabyteFormat.format(bytes / (1024 * 1024))
      : kilobyteFormat.format(Math.max(1, Math.round(bytes / 1024)));

  const dash = useDashboard();
  const guildId = $derived(dash.guildId);
  const resources = $derived(dash.resources);
  const tab = createSettingsTab<WelcomeDto, WelcomeDto>({
    initial: { ...welcomeDefaults },
    fromGet: data => ({ ...welcomeDefaults, ...data }),
    toBody: value => value,
    afterSave: value => ({ ...value, imageConfig: parseImageConfig(value.imageConfig) }),
    loadError: "Не удалось загрузить настройки приветствия.",
    saveError: "Не удалось сохранить настройки приветствия.",
    savedMessage: "Настройки приветствия и прощания сохранены.",
    settingsKey: "welcome",
  });
  const value = $derived(tab.value);
  const saved = $derived(tab.saved);
  const loadError = $derived(tab.loadError);
  let bgTimestamp = $state(0);
  let uploadState = $state<UploadProgress | null>(null);
  let removing = $state(false);
  let localFile = $state<File | null>(null);
  const localPreview = createObjectUrl(() => localFile);

  const channels = $derived(resources?.channels ?? []);
  const endpoint = $derived(guildEndpoint(guildId, "welcome"));

  async function upload(file: File) {
    if (!ALLOWED_BACKGROUND_TYPES.has(file.type)) {
      dash.fail("Допустимы PNG, JPG или WEBP.");
      return;
    }
    if (file.size > MAX_BACKGROUND_BYTES) {
      dash.fail(`Файл больше ${formatBytes(MAX_BACKGROUND_BYTES)}.`);
      return;
    }
    localFile = file;
    uploadState = { loaded: 0, total: file.size, percent: 0 };
    const body = new FormData();
    body.set("background", file);
    const sent = await apiUpload<{ backgroundPath: string; warning?: string }>(endpoint, body, "Не удалось загрузить фон.", progress => { uploadState = progress; });
    uploadState = null;
    localFile = null;
    if (sent.ok) {
      tab.patch(current => ({ ...current, backgroundPath: sent.data.backgroundPath, imageEnabled: true }));
      bgTimestamp = Date.now();
      dash.notify(sent.data.warning ?? "Фон загружен и включён.", sent.data.warning ? "warn" : "ok");
    } else {
      dash.fail(sent.error);
    }
  }

  async function removeBackground() {
    if (uploadState || removing) return;
    if (!(await confirmAction("Удалить фон картинки приветствия?", "Удалить", "danger"))) return;
    removing = true;
    const sent = await apiSend<{ warning?: string }>(endpoint, { method: "DELETE" }, "Не удалось удалить фон.");
    removing = false;
    if (!sent.ok) { dash.fail(sent.error); return; }
    localFile = null;
    tab.patch(current => ({ ...current, backgroundPath: null }));
    bgTimestamp = Date.now();
    dash.notify(sent.data.warning ?? "Фон удалён.", sent.data.warning ? "warn" : "ok");
  }
</script>

{#if loadError || saved === null}
  <SettingsGate error={loadError} loaded={saved !== null} onRetry={tab.reload} />
{:else}
  <section class="panel-stack">
    <div class="welcome-layout">
      <div class="event-settings">
        <WelcomeMemberEvent
          title="Приветствие новых участников"
          event="welcome"
          {channels}
          {value}
          onChange={tab.setValue}
          onUpload={upload}
          onRemove={removeBackground}
          {bgTimestamp}
          previewBackground={localPreview.url || null}
          uploadProgress={uploadState}
          {removing}
        />
        <WelcomeMemberEvent
          title="Прощание с участником"
          event="goodbye"
          {channels}
          {value}
          onChange={tab.setValue}
          onUpload={upload}
          onRemove={removeBackground}
          {bgTimestamp}
          previewBackground={localPreview.url || null}
          uploadProgress={uploadState}
          {removing}
        />
      </div>
      <aside class="card variables-card floating-preview">
        <h2>Переменные</h2>
        <div class="variables-list">
          {#each welcomeVariables as [token, help] (token)}
            <span><code>{token}</code> {help}</span>
          {/each}
        </div>
      </aside>
    </div>
  </section>
{/if}
