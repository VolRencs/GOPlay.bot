<script lang="ts">
  import type { Component } from "svelte";
  import { on } from "svelte/events";
  import { MediaQuery } from "svelte/reactivity";
  import Brand from "../Brand.svelte";

  type SidebarItem = {
    key: string;
    label: string;
    icon: Component;
    href?: string;
    onSelect?: () => void;
  };
  type SidebarGroup = { label: string; items: readonly SidebarItem[] };

  let { ariaLabel, mobileLabel, active, groups, onMobileChange }: {
    ariaLabel: string;
    mobileLabel: string;
    active: string;
    groups: readonly SidebarGroup[];
    onMobileChange: (key: string) => boolean | void;
  } = $props();

  const reduceMotion = new MediaQuery("(prefers-reduced-motion: reduce)");
  const noHover = new MediaQuery("(hover: none)");

  function reveal(node: HTMLElement) {
    if (reduceMotion.current || noHover.current) return;
    return on(node, "pointermove", event => {
      const rect = node.getBoundingClientRect();
      node.style.setProperty("--mx", `${event.clientX - rect.left}px`);
      node.style.setProperty("--my", `${event.clientY - rect.top}px`);
    });
  }
</script>

<aside class="sidebar" aria-label={ariaLabel}>
  <Brand />
  <label class="mobile-section-picker">
    <span class="mobile-section-select">
      <select
        value={active}
        onchange={event => {
          const select = event.currentTarget;
          const accepted = onMobileChange(select.value);
          if (accepted === false || (accepted !== true && select.value !== active)) select.value = active;
        }}
        aria-label={mobileLabel}
      >
        {#each groups as group (group.label)}
          <optgroup label={group.label}>
            {#each group.items as item (item.key)}
              <option value={item.key}>{item.label}</option>
            {/each}
          </optgroup>
        {/each}
      </select>
    </span>
  </label>
  <div class="sidebar-groups">
    {#each groups as group (group.label)}
      <section class="sidebar-group">
        <p class="sidebar-group-label">{group.label}</p>
        <div class="sidebar-group-items">
          {#each group.items as item (item.key)}
            {const Icon = $derived(item.icon)}
            {#if item.href}
              <a class={active === item.key ? "nav-item active" : "nav-item"} href={item.href} aria-current={active === item.key ? "page" : undefined}>
                <Icon size={18} />{item.label}
              </a>
            {:else}
              <button type="button" class={active === item.key ? "nav-item active" : "nav-item"} aria-current={active === item.key ? "page" : undefined} onclick={() => item.onSelect?.()} {@attach reveal}>
                <Icon size={18} />{item.label}
              </button>
            {/if}
          {/each}
        </div>
      </section>
    {/each}
  </div>
</aside>
