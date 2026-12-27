<script lang="ts">
  import { Check, ChevronDown } from "@lucide/svelte";
  import { portal } from "../../portal.ts";
  import { placeSelectPopover, type PopoverCoords } from "../popover.ts";

  let { value, onChange, options, ariaLabel, placeholder, disabled }: {
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
    ariaLabel: string;
    placeholder?: string;
    disabled?: boolean;
  } = $props();

  let rootEl: HTMLSpanElement;
  let triggerEl: HTMLButtonElement;
  let listEl: HTMLDivElement | undefined = $state();
  let open = $state(false);
  let coords = $state<PopoverCoords | null>(null);
  const listId = $props.id();
  const selected = $derived(options.find(option => option.value === value));

  function close(): void {
    open = false;
    coords = null;
  }

  function openPopover(): void {
    const rect = triggerEl?.getBoundingClientRect();
    if (!rect) return;
    coords = placeSelectPopover(rect);
    open = true;
  }

  $effect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const list = listEl;
      if (!list) return;
      (list.querySelector<HTMLElement>("[aria-selected='true']") ?? list.querySelector<HTMLElement>(".select-option"))?.focus();
    });
    return () => cancelAnimationFrame(frame);
  });

  $effect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootEl?.contains(target) && !listEl?.contains(target)) close();
    };
    const onScrollOrResize = (event: Event) => {
      if (listEl?.contains(event.target as Node)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  });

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
    else if (event.key === "Escape") { event.preventDefault(); close(); triggerEl?.focus(); }
    else if (event.key === "Tab") { event.preventDefault(); close(); triggerEl?.focus(); }
    else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const items = [...(listEl?.querySelectorAll<HTMLElement>(".select-option") ?? [])];
      const current = items.indexOf(document.activeElement as HTMLElement);
      const ordered = [...items.slice(current + 1), ...items.slice(0, current + 1)];
      const match = ordered.find(item => item.textContent?.trim().toLowerCase().startsWith(event.key.toLowerCase()));
      if (match) { event.preventDefault(); match.focus(); }
    }
  }

  function onTriggerKeyDown(event: KeyboardEvent): void {
    if ((event.key === "Enter" || event.key === " ") && !open) { event.preventDefault(); openPopover(); }
    else if (event.key === "ArrowDown") { event.preventDefault(); if (open) focusOption(1); else openPopover(); }
    else if (event.key === "ArrowUp") { event.preventDefault(); if (open) focusOption(-1); else openPopover(); }
    else if (open && event.key === "Escape") { event.preventDefault(); close(); }
    else if (!open && event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const match = options.find(option => option.label.toLowerCase().startsWith(event.key.toLowerCase()));
      if (match) { event.preventDefault(); onChange(match.value); }
    }
  }

  function onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (!next) return;
    if (!rootEl?.contains(next) && !listEl?.contains(next)) close();
  }
</script>

<span class="select" bind:this={rootEl} onfocusout={onFocusOut}>
  <button
    type="button"
    bind:this={triggerEl}
    class="select-trigger"
    {disabled}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={open ? listId : undefined}
    aria-label={ariaLabel}
    onclick={() => { if (open) { close(); triggerEl?.focus(); } else openPopover(); }}
    onkeydown={onTriggerKeyDown}
  >
    <span class={selected ? "" : "placeholder"}>{selected?.label ?? (value ? `${value} · удалённый элемент` : placeholder ?? "")}</span>
    <ChevronDown size={16} class="chevron" />
  </button>
  {#if open && coords}
    <div
      {@attach portal}
      bind:this={listEl}
      id={listId}
      class="select-popover"
      role="listbox"
      tabindex="-1"
      aria-label={ariaLabel}
      style={`left: ${coords.left}px; width: ${coords.width}px; ${coords.bottom !== undefined ? `bottom: ${coords.bottom}px` : coords.top !== undefined ? `top: ${coords.top}px` : ""}`}
      onkeydown={onListKeyDown}
      onfocusout={onFocusOut}
    >
      {#if options.length}
        {#each options as option (option.value || "∅")}
          <button
            type="button"
            role="option"
            tabindex={-1}
            aria-selected={option.value === value}
            class={option.value === value ? "select-option selected" : "select-option"}
            onclick={() => { onChange(option.value); close(); triggerEl?.focus(); }}
          >
            <Check size={14} /><span>{option.label}</span>
          </button>
        {/each}
      {:else}
        <div class="select-empty">Нет вариантов</div>
      {/if}
    </div>
  {/if}
</span>
