<script lang="ts">
  import { Check, ChevronDown } from "@lucide/svelte";

  let { value, onChange, options, ariaLabel, placeholder }: {
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
    ariaLabel: string;
    placeholder?: string;
  } = $props();

  let triggerEl: HTMLButtonElement;
  let listEl = $state<HTMLDivElement>();
  let open = $state(false);
  const listId = $props.id();
  const anchorStyle = `--select-anchor: --select-${listId}`;
  const selected = $derived(options.find(option => option.value === value));

  function focusInitial(): void {
    const list = listEl;
    if (!list) return;
    (list.querySelector<HTMLElement>("[aria-selected='true']") ?? list.querySelector<HTMLElement>(".select-option"))?.focus();
  }

  function close(restoreFocus = false): void {
    if (listEl?.matches(":popover-open")) listEl.hidePopover();
    open = false;
    if (restoreFocus) triggerEl?.focus();
  }

  function focusOption(offset: number | "first" | "last"): void {
    const items = [...(listEl?.querySelectorAll<HTMLElement>(".select-option") ?? [])];
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = offset === "first" ? 0 : offset === "last" ? items.length - 1 : (current + offset + items.length) % items.length;
    items[next]?.focus();
  }

  function onListKeyDown(event: KeyboardEvent): void {
    if (event.key === "ArrowDown") { event.preventDefault(); focusOption(1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); focusOption(-1); }
    else if (event.key === "Home") { event.preventDefault(); focusOption("first"); }
    else if (event.key === "End") { event.preventDefault(); focusOption("last"); }
    else if (event.key === "Escape") { event.preventDefault(); close(true); }
    else if (event.key === "Tab") { event.preventDefault(); close(true); }
    else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const items = [...(listEl?.querySelectorAll<HTMLElement>(".select-option") ?? [])];
      const current = items.indexOf(document.activeElement as HTMLElement);
      const ordered = [...items.slice(current + 1), ...items.slice(0, current + 1)];
      const match = ordered.find(item => item.textContent?.trim().toLowerCase().startsWith(event.key.toLowerCase()));
      if (match) { event.preventDefault(); match.focus(); }
    }
  }

  function onTriggerKeyDown(event: KeyboardEvent): void {
    if (event.key === "ArrowDown") { event.preventDefault(); if (open) focusOption(1); else listEl?.showPopover(); }
    else if (event.key === "ArrowUp") { event.preventDefault(); if (open) focusOption(-1); else listEl?.showPopover(); }
    else if (open && event.key === "Escape") { event.preventDefault(); close(true); }
    else if (!open && event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const match = options.find(option => option.label.toLowerCase().startsWith(event.key.toLowerCase()));
      if (match) { event.preventDefault(); onChange(match.value); }
    }
  }

  function onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && !(event.currentTarget as HTMLElement).contains(next)) close();
  }
</script>

<span class="select" style={anchorStyle} onfocusout={onFocusOut}>
  <button
    type="button"
    bind:this={triggerEl}
    class="select-trigger"
    popovertarget={listId}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={listId}
    aria-label={ariaLabel}
    onkeydown={onTriggerKeyDown}
  >
    <span class={selected ? "" : "placeholder"}>{selected?.label ?? (value ? `${value} · удалённый элемент` : placeholder ?? "")}</span>
    <ChevronDown size={16} class="chevron" />
  </button>
  <div
    bind:this={listEl}
    id={listId}
    class="select-popover"
    popover="auto"
    role="listbox"
    tabindex="-1"
    aria-label={ariaLabel}
    onbeforetoggle={event => { open = event.newState === "open"; }}
    ontoggle={event => { if (event.newState === "open") focusInitial(); }}
    onkeydown={onListKeyDown}
  >
    {#if options.length}
      {#each options as option (option.value || "∅")}
        <button
          type="button"
          role="option"
          tabindex={-1}
          aria-selected={option.value === value}
          class={option.value === value ? "select-option selected" : "select-option"}
          onclick={() => { onChange(option.value); close(true); }}
        >
          <Check size={14} /><span>{option.label}</span>
        </button>
      {/each}
    {:else}
      <div class="select-empty">Нет вариантов</div>
    {/if}
  </div>
</span>
