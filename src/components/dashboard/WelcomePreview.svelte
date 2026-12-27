<script lang="ts">
  import { untrack } from "svelte";
  import { buildWelcomeSvg, clampAvatarSize, clampImageSize, renderWelcomeTemplate, WELCOME_DESIGN, welcomePreviewValues, type WelcomeImageConfig } from "#lib/welcome.ts";

  const { width: DESIGN_W, height: DESIGN_H } = WELCOME_DESIGN;
  const CENTER_X = DESIGN_W / 2;
  const CENTER_Y = DESIGN_H / 2;
  const SNAP_DIST = 26;

  type DragTarget = "avatar" | "title" | "subtitle";
  type ResizeDir = "ne" | "nw" | "se" | "sw";
  type Gesture =
    | { kind: "move"; target: DragTarget; offX: number; offY: number }
    | { kind: "resize"; startW: number; ratio: number; centerX: number; centerY: number; startDX: number; startDY: number };

  let { message, config, background, enabled, onChange }: {
    message: string;
    config: WelcomeImageConfig;
    background: string | null;
    enabled: boolean;
    onChange: (config: WelcomeImageConfig) => void;
  } = $props();

  let size = $state<{ width: number; height: number }>({ width: DESIGN_W, height: DESIGN_H });
  let gesture = $state<Gesture | null>(null);
  let snap = $state<{ x: boolean; y: boolean }>({ x: false, y: false });
  let bgState = $state<"idle" | "loading" | "ready" | "error">("idle");
  let live = $state<WelcomeImageConfig>(untrack(() => config));
  let pending: Partial<WelcomeImageConfig> = {};
  let commitTimer: number | null = null;

  function flushPending(): void {
    const patch = pending;
    pending = {};
    if (Object.keys(patch).length) onChange({ ...config, ...patch });
  }

  function queueCommit(patch: Partial<WelcomeImageConfig>): void {
    pending = { ...pending, ...patch };
    if (commitTimer === null) commitTimer = window.setTimeout(() => { commitTimer = null; flushPending(); }, 120);
  }

  function commitNow(): void {
    if (commitTimer !== null) { clearTimeout(commitTimer); commitTimer = null; }
    pending = {};
    onChange(live);
  }

  $effect(() => {
    const next = config;
    untrack(() => { if (!gesture) live = next; });
  });

  $effect(() => () => {
    if (commitTimer !== null) { clearTimeout(commitTimer); commitTimer = null; }
    pending = {};
  });

  $effect(() => {
    const bg = background;
    if (!bg) {
      size = { width: DESIGN_W, height: DESIGN_H };
      bgState = "idle";
      return;
    }
    let cancelled = false;
    bgState = "loading";
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      size = clampImageSize(img.naturalWidth || DESIGN_W, img.naturalHeight || DESIGN_H);
      bgState = "ready";
    };
    img.onerror = () => { if (!cancelled) bgState = "error"; };
    img.src = bg;
    return () => { cancelled = true; img.onload = null; img.onerror = null; };
  });

  function render(text: string): string {
    return renderWelcomeTemplate(text, welcomePreviewValues);
  }

  function startMove(event: PointerEvent, target: DragTarget): void {
    event.preventDefault();
    event.stopPropagation();
    const currentTarget = event.currentTarget as HTMLElement;
    const rect = currentTarget.closest(".welcome-canvas")?.getBoundingClientRect();
    const px = rect ? ((event.clientX - rect.left) / rect.width) * DESIGN_W : 0;
    const py = rect ? ((event.clientY - rect.top) / rect.height) * DESIGN_H : 0;
    const [anchorX, anchorY] = ({ avatar: [live.avatarX, live.avatarY], title: [live.titleX, live.titleY], subtitle: [live.subtitleX, live.subtitleY] } as const)[target];
    gesture = { kind: "move", target, offX: px - anchorX, offY: py - anchorY };
    snap = { x: false, y: false };
    currentTarget.setPointerCapture(event.pointerId);
  }

  function startResize(event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const currentTarget = event.currentTarget as HTMLElement;
    const rect = currentTarget.closest(".welcome-canvas")?.getBoundingClientRect();
    if (!rect) return;
    const centerX = rect.left + (live.avatarX / DESIGN_W) * rect.width;
    const centerY = rect.top + (live.avatarY / DESIGN_H) * rect.height;
    gesture = {
      kind: "resize",
      startW: live.avatarWidth,
      ratio: live.avatarWidth / live.avatarHeight,
      centerX,
      centerY,
      startDX: Math.max(1, Math.abs(event.clientX - centerX)),
      startDY: Math.max(1, Math.abs(event.clientY - centerY)),
    };
    snap = { x: false, y: false };
    currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent): void {
    if (!gesture) return;

    if (gesture.kind === "resize") {
      const scale = Math.max(Math.abs(event.clientX - gesture.centerX) / gesture.startDX, Math.abs(event.clientY - gesture.centerY) / gesture.startDY);
      const nextSize = clampAvatarSize(Math.round(gesture.startW * scale), gesture.ratio);
      const patch = { avatarWidth: nextSize.width, avatarHeight: nextSize.height };
      live = { ...live, ...patch };
      queueCommit(patch);
      return;
    }

    const rect = (event.currentTarget as HTMLDivElement).getBoundingClientRect();
    const x = Math.round(((event.clientX - rect.left) / rect.width) * DESIGN_W);
    const y = Math.round(((event.clientY - rect.top) / rect.height) * DESIGN_H);
    let nx = x - gesture.offX;
    let ny = y - gesture.offY;
    const nextSnap = { x: false, y: false };
    if (event.shiftKey) {
      if (Math.abs(nx - CENTER_X) <= SNAP_DIST) { nx = CENTER_X; nextSnap.x = true; }
      if (Math.abs(ny - CENTER_Y) <= SNAP_DIST) { ny = CENTER_Y; nextSnap.y = true; }
    }
    snap = nextSnap;
    nx = Math.max(0, Math.min(DESIGN_W, nx));
    ny = Math.max(0, Math.min(DESIGN_H, ny));
    const patch = gesture.target === "avatar" ? { avatarX: nx, avatarY: ny } : gesture.target === "title" ? { titleX: nx, titleY: ny } : { subtitleX: nx, subtitleY: ny };
    live = { ...live, ...patch };
    queueCommit(patch);
  }

  function endDrag(): void {
    if (!gesture) return;
    if (commitTimer !== null) { clearTimeout(commitTimer); commitTimer = null; }
    flushPending();
    gesture = null;
    snap = { x: false, y: false };
  }

  function nudge(target: DragTarget, dx: number, dy: number): void {
    const patch = target === "avatar"
      ? { avatarX: Math.max(0, Math.min(DESIGN_W, live.avatarX + dx)), avatarY: Math.max(0, Math.min(DESIGN_H, live.avatarY + dy)) }
      : target === "title"
        ? { titleX: Math.max(0, Math.min(DESIGN_W, live.titleX + dx)), titleY: Math.max(0, Math.min(DESIGN_H, live.titleY + dy)) }
        : { subtitleX: Math.max(0, Math.min(DESIGN_W, live.subtitleX + dx)), subtitleY: Math.max(0, Math.min(DESIGN_H, live.subtitleY + dy)) };
    live = { ...live, ...patch };
    commitNow();
  }

  function arrowNudge(event: KeyboardEvent, target: DragTarget): void {
    const step = event.shiftKey ? 10 : 2;
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    nudge(target, dx, dy);
  }

  function resizeKey(event: KeyboardEvent): void {
    const delta = event.key === "ArrowLeft" || event.key === "ArrowDown" ? -4 : event.key === "ArrowRight" || event.key === "ArrowUp" ? 4 : 0;
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    const ratio = live.avatarWidth / live.avatarHeight;
    const nextSize = clampAvatarSize(live.avatarWidth + delta, ratio);
    const patch = { avatarWidth: nextSize.width, avatarHeight: nextSize.height };
    live = { ...live, ...patch };
    commitNow();
  }

  const svg = $derived(enabled ? buildWelcomeSvg({
    backgroundHref: background,
    backgroundWidth: size.width,
    backgroundHeight: size.height,
    avatarHref: "/bot-avatar.avif",
    title: render(live.title),
    subtitle: render(live.subtitle),
    config: live,
  }) : "");

  const RESIZE_STYLE_BASE = "position: absolute; width: 9px; height: 9px; background: #fff; border: 1.5px solid var(--violet); border-radius: 2px;";
  const RESIZE_CURSOR: Record<ResizeDir, string> = {
    ne: "top: -5px; right: -5px; cursor: nesw-resize;",
    nw: "top: -5px; left: -5px; cursor: nwse-resize;",
    se: "bottom: -5px; right: -5px; cursor: nwse-resize;",
    sw: "bottom: -5px; left: -5px; cursor: nesw-resize;",
  };
  function handleStyle(dir: ResizeDir): string {
    return `${RESIZE_STYLE_BASE} ${RESIZE_CURSOR[dir]}`;
  }

  const scaleX = $derived(size.width / DESIGN_W);
  const scaleY = $derived(size.height / DESIGN_H);
  const dirLabels: Record<ResizeDir, string> = { ne: "северо-восток", nw: "северо-запад", se: "юго-восток", sw: "юго-запад" };
  const dirs: ResizeDir[] = ["ne", "nw", "se", "sw"];
</script>

<aside class="card preview-card floating-preview">
  <p class="eyebrow">ПРЕДПРОСМОТР · {size.width} × {size.height}</p>
  <div class="message-preview">
    <img class="preview-avatar" src="/bot-avatar.avif" alt="GOPlay" />
    <div class="preview-message-body">
      <strong>GOPlay</strong>
      <span class="muted"> сегодня</span>
      <p>{renderWelcomeTemplate(message, { ...welcomePreviewValues, user: "@Новый участник" })}</p>
    </div>
  </div>
  {#if enabled}
    <div
      class={`welcome-canvas${gesture ? " is-dragging" : ""}`}
      role="group"
      aria-label="Редактор картинки приветствия"
      style={`aspect-ratio: ${size.width} / ${size.height}`}
      onpointermove={move}
      onpointerup={endDrag}
      onpointercancel={endDrag}
    >
      <div class="canvas-svg">{@html svg}</div>
      {#if bgState === "loading"}<div class="welcome-bg-status" role="status">Загружаем фон…</div>{/if}
      {#if bgState === "error"}<div class="welcome-bg-status is-error" role="alert">Не удалось загрузить фон</div>{/if}
      {#if snap.x}<i class="drag-guide guide-v"></i>{/if}
      {#if snap.y}<i class="drag-guide guide-h"></i>{/if}
      <div
        class={`preview-hit hit-avatar${gesture?.kind === "move" && gesture.target === "avatar" ? " grabbed" : ""}${gesture?.kind === "resize" ? " grabbed" : ""}`}
        role="button" tabindex={0} aria-label="Аватар: стрелки — переместить, Shift — быстрее"
        onkeydown={event => arrowNudge(event, "avatar")}
        onpointerdown={e => startMove(e, "avatar")}
        style={`left: ${((live.avatarX - live.avatarWidth / 2) / DESIGN_W) * 100}%; top: ${((live.avatarY * scaleY - (live.avatarHeight * scaleX) / 2) / size.height) * 100}%; width: ${(live.avatarWidth / DESIGN_W) * 100}%; height: ${((live.avatarHeight * scaleX) / size.height) * 100}%;`}
      >
        {#each dirs as dir (dir)}
          <span
            class="r-handle"
            data-dir={dir}
            style={handleStyle(dir)}
            role="slider"
            tabindex={0}
            aria-label={`Размер аватара: ${dirLabels[dir]}`}
            aria-valuemin={48}
            aria-valuemax={420}
            aria-valuenow={live.avatarWidth}
            aria-valuetext={`${live.avatarWidth}px`}
            onkeydown={resizeKey}
            onpointerdown={e => startResize(e)}
          ></span>
        {/each}
      </div>
      <div
        class={`preview-hit hit-text${gesture?.kind === "move" && gesture.target === "title" ? " grabbed" : ""}`}
        role="button" tabindex={0} aria-label="Переместить заголовок"
        onkeydown={event => arrowNudge(event, "title")}
        onpointerdown={e => startMove(e, "title")}
        style={`left: ${(live.titleX / DESIGN_W) * 100}%; top: ${((live.titleY * scaleY - live.titleSize * scaleX * 1.2) / size.height) * 100}%; width: 56%; height: ${((live.titleSize * scaleX * 1.7) / size.height) * 100}%;`}
      ></div>
      <div
        class={`preview-hit hit-text${gesture?.kind === "move" && gesture.target === "subtitle" ? " grabbed" : ""}`}
        role="button" tabindex={0} aria-label="Переместить подзаголовок"
        onkeydown={event => arrowNudge(event, "subtitle")}
        onpointerdown={e => startMove(e, "subtitle")}
        style={`left: ${(live.subtitleX / DESIGN_W) * 100}%; top: ${((live.subtitleY * scaleY - live.subtitleSize * scaleX * 1.2) / size.height) * 100}%; width: 56%; height: ${((live.subtitleSize * scaleX * 1.7) / size.height) * 100}%;`}
      ></div>
    </div>
  {/if}
</aside>
