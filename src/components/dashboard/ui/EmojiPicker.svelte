<script lang="ts">
  import type { Component } from "svelte";
  import { Smile } from "@lucide/svelte";
  import { stripVariationSelectors } from "goemoji/discord";
  import type { ServerEmoji } from "#contracts/dashboard.ts";

  let { value, onChange, serverEmojis }: {
    value: string;
    onChange: (value: string) => void;
    serverEmojis: ServerEmoji[];
  } = $props();

  type BodyProps = { serverEmojis: ServerEmoji[]; onSelect: (value: string) => void; onEscape: () => void };
  let Body = $state<Component<BodyProps> | null>(null);
  let bodyError = $state(false);
  let bodyLoading = false;

  let anchorEl: HTMLButtonElement;
  let popoverEl = $state<HTMLDivElement>();
  let open = $state(false);
  const popoverId = $props.id();
  const anchorStyle = `--emoji-anchor: --emoji-${popoverId}`;

  function loadBody(): void {
    if (Body || bodyLoading) return;
    bodyError = false;
    bodyLoading = true;
    void import("../EmojiPickerBody.svelte").then(
      module => { Body = module.default; },
      () => { bodyError = true; },
    ).finally(() => { bodyLoading = false; });
  }

  function hide(): void {
    if (popoverEl?.matches(":popover-open")) popoverEl.hidePopover();
    anchorEl?.focus();
  }

  function select(emoji: string): void {
    onChange(stripVariationSelectors(emoji));
    hide();
  }
</script>

<div class="role-emoji-field">
  <span class="field-label">Эмодзи</span>
  <div>
    <div class="emoji-current">
      <div class="emoji-input-wrap" style={anchorStyle}>
        <input value={value} maxlength={96} oninput={e => onChange(e.currentTarget.value)} placeholder="Выберите эмодзи" aria-label="Эмодзи" />
        <button
          type="button"
          bind:this={anchorEl}
          class="emoji-trigger"
          popovertarget={popoverId}
          aria-expanded={open}
          aria-label="Выбрать эмодзи"
          title="Выбрать эмодзи"
        >
          <Smile size={16} />
        </button>
        <div
          bind:this={popoverEl}
          id={popoverId}
          class="emoji-popover"
          popover="auto"
          onbeforetoggle={event => {
            open = event.newState === "open";
            if (open) loadBody();
          }}
        >
          {#if Body}
            <Body {serverEmojis} onSelect={select} onEscape={hide} />
          {:else if bodyError}
            <div class="emoji-note">
              <span>Не удалось загрузить эмодзи</span>
              <button type="button" class="btn secondary small" onclick={() => loadBody()}>Повторить</button>
            </div>
          {:else}
            <p class="emoji-note">Загружаем эмодзи…</p>
          {/if}
        </div>
      </div>
    </div>
  </div>
</div>
