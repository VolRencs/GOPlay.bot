import type { ThemeId } from "./themes.ts";

type Rgb = readonly [number, number, number];
type Cleanup = () => void;
type Point = { x: number; y: number };
type CanvasMetrics = { width: number; height: number; dpr: number };

const MAX_DPR = 2;
const SNOW_DENSITY = 11000;
const SNOW_MIN = 70;
const SNOW_MAX = 180;
const CORNERS: readonly [number, number, number, number][] = [
  [0, 0, 1, 1],
  [1, 0, -1, 1],
  [0, 1, 1, -1],
  [1, 1, -1, -1],
];

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const rgba = (rgb: Rgb, alpha: number): string => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function readColors<const K extends string>(tokens: Record<K, string>): Record<K, Rgb> {
  const probe = document.createElement("span");
  probe.style.cssText = "position:fixed;width:0;height:0;visibility:hidden;pointer-events:none";
  document.body.append(probe);
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const colors = {} as Record<K, Rgb>;
  for (const [key, token] of Object.entries(tokens) as [K, string][]) {
    if (!ctx) { colors[key] = [255, 255, 255]; continue; }
    probe.style.color = `var(${token})`;
    const computed = getComputedStyle(probe).color;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = computed;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    colors[key] = [data[0]!, data[1]!, data[2]!];
  }
  probe.remove();
  return colors;
}

function measure(canvas: HTMLCanvasElement): CanvasMetrics {
  const rect = canvas.getBoundingClientRect();
  return { width: Math.max(1, rect.width), height: Math.max(1, rect.height), dpr: Math.min(window.devicePixelRatio || 1, MAX_DPR) };
}

function prepare(canvas: HTMLCanvasElement, metrics: CanvasMetrics): CanvasRenderingContext2D | null {
  const width = Math.max(1, Math.round(metrics.width * metrics.dpr));
  const height = Math.max(1, Math.round(metrics.height * metrics.dpr));
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(metrics.dpr, 0, 0, metrics.dpr, 0, 0);
  ctx.clearRect(0, 0, metrics.width, metrics.height);
  return ctx;
}

const sameMetrics = (a: CanvasMetrics | null, b: CanvasMetrics): boolean =>
  a !== null && a.width === b.width && a.height === b.height && a.dpr === b.dpr;

function clearCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function observeResize(canvas: HTMLCanvasElement, callback: () => void, debounceMs = 0): Cleanup {
  let frame = 0;
  let timer = 0;
  const run = () => { frame = 0; timer = 0; callback(); };
  const schedule = () => {
    if (debounceMs <= 0) { if (!frame) frame = requestAnimationFrame(run); return; }
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(run, debounceMs);
  };
  const observer = new ResizeObserver(schedule);
  observer.observe(canvas);
  window.addEventListener("resize", schedule, { passive: true });
  let resolutionQuery: MediaQueryList | null = null;
  const onResolutionChange = () => { watchResolution(); schedule(); };
  const watchResolution = () => {
    resolutionQuery?.removeEventListener("change", onResolutionChange);
    resolutionQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    resolutionQuery.addEventListener("change", onResolutionChange);
  };
  watchResolution();
  return () => {
    observer.disconnect();
    window.removeEventListener("resize", schedule);
    resolutionQuery?.removeEventListener("change", onResolutionChange);
    if (frame) cancelAnimationFrame(frame);
    if (timer) window.clearTimeout(timer);
  };
}

function drawInCorners(ctx: CanvasRenderingContext2D, sprite: HTMLCanvasElement, width: number, height: number, size: number, opacity: number): void {
  for (const [right, bottom, scaleX, scaleY] of CORNERS) {
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(right ? width : 0, bottom ? height : 0);
    ctx.scale(scaleX, scaleY);
    ctx.drawImage(sprite, 0, 0, size, size);
    ctx.restore();
  }
}

type LoopOptions = {
  paint: (ctx: CanvasRenderingContext2D, metrics: CanvasMetrics, dt: number, advance: boolean, elapsed: number) => void;
  resize: (ctx: CanvasRenderingContext2D, next: CanvasMetrics, previous: CanvasMetrics | null, redraw: () => void) => void;
  cleanup?: () => void;
};

function runCanvas(canvas: HTMLCanvasElement, options: LoopOptions): Cleanup {
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let ctx: CanvasRenderingContext2D | null = null;
  let metrics: CanvasMetrics | null = null;
  let frame = 0;
  let last = 0;
  let elapsed = 0;
  let running = false;
  let disposed = false;

  const draw = (dt: number, advance: boolean): void => {
    if (!ctx || !metrics) return;
    if (advance) elapsed += dt;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    options.paint(ctx, metrics, dt, advance, elapsed);
  };

  const start = (): void => {
    if (disposed || running || !ctx || document.hidden || motionQuery.matches) return;
    running = true;
    last = performance.now();
    const loop = (now: number): void => {
      if (!running) return;
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      draw(dt, true);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
  };

  const stop = (): void => {
    if (!running) return;
    running = false;
    cancelAnimationFrame(frame);
    frame = 0;
  };

  const syncPlayback = (): void => {
    if (document.hidden || motionQuery.matches) { stop(); draw(0, false); }
    else start();
  };

  const resize = (): void => {
    if (disposed) return;
    const next = measure(canvas);
    if (sameMetrics(metrics, next)) return;
    const previous = metrics;
    const nextCtx = prepare(canvas, next);
    if (!nextCtx) return;
    ctx = nextCtx;
    metrics = next;
    options.resize(nextCtx, next, previous, () => draw(0, false));
    if (!running) draw(0, false);
  };

  const stopResize = observeResize(canvas, resize);
  document.addEventListener("visibilitychange", syncPlayback);
  motionQuery.addEventListener("change", syncPlayback);
  resize();
  if (!motionQuery.matches && !document.hidden) start();

  return () => {
    disposed = true;
    stop();
    stopResize();
    options.cleanup?.();
    document.removeEventListener("visibilitychange", syncPlayback);
    motionQuery.removeEventListener("change", syncPlayback);
    releaseCanvas(canvas);
  };
}

/* ---------- Snow ---------- */

type SnowDepth = "far" | "mid" | "near";
type SnowParticle = {
  depth: SnowDepth;
  sprite: HTMLCanvasElement;
  x: number;
  y: number;
  size: number;
  speed: number;
  drift: number;
  sway: number;
  frequency: number;
  phase: number;
  alpha: number;
  rotation: number;
  spin: number;
};

function sprite(size: number, draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx);
  return canvas;
}

function createDotSprite(color: Rgb, core: Rgb): HTMLCanvasElement {
  return sprite(32, ctx => {
    const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    gradient.addColorStop(0, rgba(core, 1));
    gradient.addColorStop(0.32, rgba(color, 0.96));
    gradient.addColorStop(0.68, rgba(color, 0.34));
    gradient.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 32, 32);
  });
}

function createFlakeSprite(color: Rgb, highlight: Rgb): HTMLCanvasElement {
  return sprite(96, ctx => {
    ctx.translate(48, 48);
    const radius = 36.5;
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 46);
    glow.addColorStop(0, rgba(highlight, 0.34));
    glow.addColorStop(0.45, rgba(color, 0.12));
    glow.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineCap = "round";
    ctx.strokeStyle = rgba(highlight, 0.96);
    for (let arm = 0; arm < 6; arm++) {
      ctx.save();
      ctx.rotate((arm * Math.PI) / 3);
      ctx.lineWidth = 4.3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -radius);
      ctx.stroke();
      ctx.lineWidth = 2.9;
      for (const [position, length] of [[0.4, 0.24], [0.68, 0.17]] as const) {
        const y = -radius * position;
        const reach = radius * length;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(-reach * 0.82, y - reach * 0.72);
        ctx.moveTo(0, y);
        ctx.lineTo(reach * 0.82, y - reach * 0.72);
        ctx.stroke();
      }
      ctx.fillStyle = rgba(highlight, 0.95);
      ctx.beginPath();
      ctx.arc(0, -radius * 0.86, 1.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = rgba(highlight, 1);
    ctx.beginPath();
    ctx.arc(0, 0, 5.3, 0, Math.PI * 2);
    ctx.fill();
  });
}

function snowCounts(width: number, height: number): Record<SnowDepth, number> {
  const total = Math.round(clamp((width * height) / SNOW_DENSITY, SNOW_MIN, SNOW_MAX));
  const near = Math.max(1, Math.round(total * 0.16));
  const mid = Math.round(total * 0.29);
  return { far: total - near - mid, mid, near };
}

function createSnowParticle(depth: SnowDepth, width: number, height: number, dot: HTMLCanvasElement, flake: HTMLCanvasElement): SnowParticle {
  const margin = depth === "near" ? 24 : 12;
  const range = (min: number, span: number) => min + Math.random() * span;
  return {
    depth,
    sprite: depth === "near" ? flake : dot,
    x: Math.random() * width,
    y: Math.random() * (height + margin * 2) - margin,
    size: depth === "far" ? range(3, 3) : depth === "mid" ? range(5, 4) : range(8, 8),
    speed: depth === "far" ? range(11, 10) : depth === "mid" ? range(23, 16) : range(44, 30),
    drift: (Math.random() - 0.5) * (depth === "near" ? 8 : 4),
    sway: depth === "far" ? range(4, 6) : depth === "mid" ? range(7, 9) : range(10, 12),
    frequency: range(0.25, 0.55),
    phase: Math.random() * Math.PI * 2,
    alpha: depth === "far" ? range(0.35, 0.22) : depth === "mid" ? range(0.46, 0.22) : range(0.55, 0.28),
    rotation: Math.random() * Math.PI * 2,
    spin: depth === "near" ? (Math.random() - 0.5) * 0.5 : 0,
  };
}

function rebalanceSnow(particles: SnowParticle[], width: number, height: number, dot: HTMLCanvasElement, flake: HTMLCanvasElement): void {
  const counts = snowCounts(width, height);
  for (const depth of ["far", "mid", "near"] as const) {
    let existing = particles.filter(particle => particle.depth === depth).length;
    while (existing < counts[depth]) { particles.push(createSnowParticle(depth, width, height, dot, flake)); existing++; }
    for (let index = particles.length - 1; index >= 0 && existing > counts[depth]; index--) {
      if (particles[index]!.depth !== depth) continue;
      particles.splice(index, 1);
      existing--;
    }
  }
}

function mountSnow(canvas: HTMLCanvasElement): Cleanup {
  const colors = readColors({ snow: "--fx-snow", glow: "--glow" });
  const dot = createDotSprite(colors.snow, colors.glow);
  const flake = createFlakeSprite(colors.snow, colors.glow);
  let particles: SnowParticle[] = [];

  return runCanvas(canvas, {
    resize: (_ctx, next, previous) => {
      if (!previous || particles.length === 0) {
        particles = [];
      } else {
        const scaleX = next.width / previous.width;
        const scaleY = next.height / previous.height;
        for (const particle of particles) { particle.x *= scaleX; particle.y *= scaleY; }
      }
      rebalanceSnow(particles, next.width, next.height, dot, flake);
    },
    paint: (ctx, metrics, dt, advance, elapsed) => {
      for (const particle of particles) {
        const margin = particle.size;
        if (advance) {
          particle.y += particle.speed * dt;
          particle.x += particle.drift * dt;
          if (particle.spin) particle.rotation += particle.spin * dt;
        }
        if (particle.y > metrics.height + margin) { particle.y = -margin; particle.x = Math.random() * metrics.width; }
        else if (particle.y < -margin) particle.y = metrics.height + margin;
        const horizontalMargin = margin + particle.sway;
        if (particle.x > metrics.width + horizontalMargin) particle.x = -horizontalMargin;
        else if (particle.x < -horizontalMargin) particle.x = metrics.width + horizontalMargin;

        const x = particle.x + Math.sin(elapsed * particle.frequency + particle.phase) * particle.sway;
        ctx.globalAlpha = particle.alpha;
        if (particle.spin) {
          ctx.save();
          ctx.translate(x, particle.y);
          ctx.rotate(particle.rotation);
          ctx.drawImage(particle.sprite, -particle.size / 2, -particle.size / 2, particle.size, particle.size);
          ctx.restore();
        } else {
          ctx.drawImage(particle.sprite, x - particle.size / 2, particle.y - particle.size / 2, particle.size, particle.size);
        }
      }
      ctx.globalAlpha = 1;
    },
  });
}

/* ---------- Frost ---------- */

function createFrostCracks(size: number, frost: Rgb, pink: Rgb): HTMLCanvasElement {
  const scale = 2;
  return sprite(Math.round(size * scale), ctx => {
    ctx.scale(scale, scale);
    const rng = createRng(0x0f057);
    const lineScale = clamp(size / 260, 0.6, 1.25);
    const wash = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.62);
    wash.addColorStop(0, rgba(frost, 0.12));
    wash.addColorStop(0.45, rgba(frost, 0.04));
    wash.addColorStop(1, rgba(frost, 0));
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, size, size);
    const stroke = ctx.createLinearGradient(0, 0, size * 0.82, size * 0.82);
    stroke.addColorStop(0, rgba(frost, 0.82));
    stroke.addColorStop(0.45, rgba(frost, 0.46));
    stroke.addColorStop(0.75, rgba(pink, 0.22));
    stroke.addColorStop(1, rgba(pink, 0));
    ctx.strokeStyle = stroke;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const crack = (start: Point, angle: number, length: number, width: number, alpha: number, branch: boolean): void => {
      const steps = Math.max(3, Math.round(length / (size * 0.1)));
      const segment = length / steps;
      const dirX = Math.cos(angle);
      const dirY = Math.sin(angle);
      let previous = start;
      for (let index = 1; index <= steps; index++) {
        const t = index / steps;
        const wobble = (rng() - 0.5) * length * 0.09 * (1 - t * 0.25);
        const next = { x: start.x + dirX * segment * index - dirY * wobble, y: start.y + dirY * segment * index + dirX * wobble };
        ctx.globalAlpha = alpha * (1 - t * 0.55);
        ctx.lineWidth = Math.max(0.5, width * (1 - t * 0.7));
        ctx.beginPath();
        ctx.moveTo(previous.x, previous.y);
        ctx.lineTo(next.x, next.y);
        ctx.stroke();
        if (branch && index > 1 && index < steps && rng() < 0.32) {
          const branchAngle = angle + (rng() < 0.5 ? -1 : 1) * (0.35 + rng() * 0.45);
          crack(next, branchAngle, length * (0.22 + rng() * 0.2) * (1 - t * 0.4), width * 0.6, alpha * 0.5, false);
        }
        previous = next;
      }
    };

    for (const [angle, length] of [[0.18, 0.62], [0.44, 0.78], [0.72, 0.68], [1.02, 0.8], [1.3, 0.58]] as const) {
      crack({ x: 0, y: 0 }, angle + (rng() - 0.5) * 0.06, size * length * (0.92 + rng() * 0.12), 1.35 * lineScale, 0.72, true);
    }
    ctx.globalAlpha = 1;
  });
}

function mountFrost(canvas: HTMLCanvasElement): Cleanup {
  const colors = readColors({ frost: "--fx-frost", pink: "--pink" });
  let metrics: CanvasMetrics | null = null;
  let disposed = false;
  let cachedSize = 0;
  let cracks: HTMLCanvasElement | null = null;

  const draw = (): void => {
    if (disposed) return;
    const next = measure(canvas);
    if (sameMetrics(metrics, next)) return;
    const ctx = prepare(canvas, next);
    if (!ctx) return;
    metrics = next;
    const mobile = next.width <= 768;
    const size = mobile
      ? clamp(Math.max(next.width, next.height) * 0.3, 104, 160)
      : clamp(Math.max(next.width, next.height) * 0.26, 170, 330);
    if (!cracks || cachedSize !== size) { cracks = createFrostCracks(size, colors.frost, colors.pink); cachedSize = size; }
    drawInCorners(ctx, cracks, next.width, next.height, size, mobile ? 0.32 : 0.42);
  };

  draw();
  const stopResize = observeResize(canvas, draw, 140);
  return () => { disposed = true; stopResize(); releaseCanvas(canvas); };
}

/* ---------- Halloween ---------- */

function createWebCorner(size: number, glow: Rgb, violet: Rgb, accent: Rgb): HTMLCanvasElement {
  const scale = 2;
  return sprite(Math.round(size * scale), ctx => {
    ctx.scale(scale, scale);
    const rng = createRng(0x0c70be);
    const lineScale = clamp(size / 220, 0.65, 1.25);
    const glowFill = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.88);
    glowFill.addColorStop(0, rgba(violet, 0.22));
    glowFill.addColorStop(0.45, rgba(accent, 0.08));
    glowFill.addColorStop(1, rgba(violet, 0));
    ctx.fillStyle = glowFill;
    ctx.fillRect(0, 0, size, size);
    const stroke = ctx.createLinearGradient(0, 0, size * 0.8, size * 0.8);
    stroke.addColorStop(0, rgba(glow, 0.94));
    stroke.addColorStop(0.42, rgba(glow, 0.68));
    stroke.addColorStop(0.75, rgba(violet, 0.44));
    stroke.addColorStop(1, rgba(violet, 0.08));
    ctx.strokeStyle = stroke;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const rays = 9;
    const angles: number[] = [];
    for (let index = 0; index < rays; index++) {
      const base = (index / (rays - 1)) * (Math.PI / 2);
      const guard = index === 0 ? 0.025 : index === rays - 1 ? -0.025 : 0;
      angles.push(base + guard + (rng() - 0.5) * 0.055);
    }
    const rayLength = size * 0.94;
    for (const angle of angles) {
      ctx.globalAlpha = 0.66 + rng() * 0.2;
      ctx.lineWidth = (1.05 + rng() * 0.35) * lineScale;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(angle) * rayLength, Math.sin(angle) * rayLength);
      ctx.stroke();
    }
    const rings = [0.14, 0.255, 0.375, 0.5, 0.63, 0.76, 0.88] as const;
    for (const fraction of rings) {
      const radius = rayLength * fraction;
      for (let index = 0; index < angles.length - 1; index++) {
        const a1 = angles[index]!;
        const a2 = angles[index + 1]!;
        const p1 = { x: Math.cos(a1) * radius, y: Math.sin(a1) * radius };
        const p2 = { x: Math.cos(a2) * radius, y: Math.sin(a2) * radius };
        const sag = 0.92 - fraction * 0.08 + (rng() - 0.5) * 0.02;
        const center = { x: ((p1.x + p2.x) / 2) * sag, y: ((p1.y + p2.y) / 2) * sag };
        ctx.globalAlpha = 0.58 + (1 - fraction) * 0.22 + (rng() - 0.5) * 0.08;
        ctx.lineWidth = (1.12 - fraction * 0.38) * lineScale;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.quadraticCurveTo(center.x, center.y, p2.x, p2.y);
        ctx.stroke();
      }
    }
    ctx.fillStyle = rgba(glow, 0.72);
    for (let index = 0; index < 12; index++) {
      const angle = angles[Math.floor(rng() * angles.length)]!;
      const radius = rayLength * rings[Math.floor(rng() * rings.length)]!;
      ctx.globalAlpha = 0.5 + rng() * 0.3;
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * radius, Math.sin(angle) * radius, (1 + rng() * 1.1) * lineScale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = rgba(glow, 0.55);
    ctx.beginPath();
    ctx.arc(0, 0, 4.5 * lineScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  });
}

type EmberParticle = {
  sprite: HTMLCanvasElement;
  x: number;
  y: number;
  size: number;
  speed: number;
  drift: number;
  sway: number;
  frequency: number;
  phase: number;
  alpha: number;
  twinkle: number;
};

function createEmberSprite(color: Rgb, core: Rgb): HTMLCanvasElement {
  return sprite(32, ctx => {
    const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    gradient.addColorStop(0, rgba(core, 1));
    gradient.addColorStop(0.22, rgba(core, 0.92));
    gradient.addColorStop(0.42, rgba(color, 0.62));
    gradient.addColorStop(0.75, rgba(color, 0.16));
    gradient.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 32, 32);
  });
}

function createEmberParticle(width: number, height: number, warm: HTMLCanvasElement, purple: HTMLCanvasElement): EmberParticle {
  const near = Math.random() < 0.35;
  const margin = near ? 16 : 10;
  const range = (min: number, span: number) => min + Math.random() * span;
  return {
    sprite: Math.random() < 0.16 ? purple : warm,
    x: Math.random() * width,
    y: Math.random() * (height + margin * 2) - margin,
    size: near ? range(3.5, 4.5) : range(1.8, 2.8),
    speed: near ? range(34, 36) : range(16, 20),
    drift: (Math.random() - 0.5) * 10,
    sway: near ? range(8, 16) : range(5, 10),
    frequency: range(0.35, 0.7),
    phase: Math.random() * Math.PI * 2,
    alpha: near ? range(0.5, 0.35) : range(0.3, 0.25),
    twinkle: range(1.5, 2.5),
  };
}

function rebalanceEmbers(particles: EmberParticle[], width: number, height: number, warm: HTMLCanvasElement, purple: HTMLCanvasElement): void {
  const target = Math.round(clamp((width * height) / 25000, 26, 90));
  while (particles.length < target) particles.push(createEmberParticle(width, height, warm, purple));
  while (particles.length > target) particles.pop();
}

function mountHalloween(canvas: HTMLCanvasElement): Cleanup {
  const colors = readColors({ glow: "--glow", violet: "--violet", accent: "--accent-2" });
  const warmEmber = createEmberSprite(colors.violet, colors.glow);
  const purpleEmber = createEmberSprite(colors.accent, colors.glow);
  let webSprite: HTMLCanvasElement | null = null;
  let webSize = 0;
  let drawSize = 0;
  let opacity = 0.54;
  let rebuildTimer = 0;
  let embers: EmberParticle[] = [];

  return runCanvas(canvas, {
    resize: (_ctx, next, previous, redraw) => {
      const mobile = next.width <= 768;
      const size = mobile ? clamp(next.width * 0.28, 96, 138) : clamp(next.width * 0.21, 140, 270);
      drawSize = size;
      opacity = mobile ? 0.44 : 0.54;
      if (!webSprite) { webSprite = createWebCorner(size, colors.glow, colors.violet, colors.accent); webSize = size; }
      else if (webSize !== size && !rebuildTimer) {
        rebuildTimer = window.setTimeout(() => {
          rebuildTimer = 0;
          webSprite = createWebCorner(drawSize, colors.glow, colors.violet, colors.accent);
          webSize = drawSize;
          redraw();
        }, 140);
      }
      if (!previous || embers.length === 0) {
        embers = [];
      } else {
        const scaleX = next.width / previous.width;
        const scaleY = next.height / previous.height;
        for (const ember of embers) { ember.x *= scaleX; ember.y *= scaleY; }
      }
      rebalanceEmbers(embers, next.width, next.height, warmEmber, purpleEmber);
    },
    paint: (ctx, metrics, dt, advance, elapsed) => {
      if (webSprite) drawInCorners(ctx, webSprite, metrics.width, metrics.height, drawSize, opacity);
      for (const ember of embers) {
        const margin = ember.size;
        if (advance) { ember.y -= ember.speed * dt; ember.x += ember.drift * dt; }
        if (ember.y < -margin) { ember.y = metrics.height + margin; ember.x = Math.random() * metrics.width; }
        const horizontal = margin + ember.sway;
        if (ember.x > metrics.width + horizontal) ember.x = -horizontal;
        else if (ember.x < -horizontal) ember.x = metrics.width + horizontal;
        const rise = clamp(1 - ember.y / metrics.height, 0, 1);
        const alpha = ember.alpha * Math.min(1, rise / 0.08) * clamp((1 - rise) / 0.35, 0, 1) * (0.82 + Math.sin(elapsed * ember.twinkle + ember.phase) * 0.18);
        if (alpha <= 0.01) continue;
        const x = ember.x + Math.sin(elapsed * ember.frequency + ember.phase) * ember.sway;
        ctx.globalAlpha = alpha;
        ctx.drawImage(ember.sprite, x - ember.size / 2, ember.y - ember.size / 2, ember.size, ember.size);
      }
      ctx.globalAlpha = 1;
    },
    cleanup: () => { if (rebuildTimer) window.clearTimeout(rebuildTimer); },
  });
}

export function mountThemeEffects(theme: ThemeId, back: HTMLCanvasElement, front: HTMLCanvasElement): Cleanup {
  clearCanvas(back);
  clearCanvas(front);
  if (theme === "newyear") {
    const stopSnow = mountSnow(back);
    const stopFrost = mountFrost(front);
    return () => { stopSnow(); stopFrost(); };
  }
  if (theme === "halloween") {
    const stopHalloween = mountHalloween(back);
    return () => { stopHalloween(); releaseCanvas(front); };
  }
  return () => { releaseCanvas(back); releaseCanvas(front); };
}
