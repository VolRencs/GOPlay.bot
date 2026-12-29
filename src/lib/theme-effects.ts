import type { ThemeId } from "./themes.ts";

type Rgb = readonly [number, number, number];
type Cleanup = () => void;
type Point = { x: number; y: number };

type CanvasMetrics = {
  width: number;
  height: number;
  dpr: number;
};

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

const MAX_DPR = 2;
const SNOW_DENSITY = 11000;
const SNOW_MIN = 70;
const SNOW_MAX = 180;
const CORNER_TRANSFORMS: readonly [number, number, number, number][] = [
  [0, 0, 1, 1],
  [1, 0, -1, 1],
  [0, 1, 1, -1],
  [1, 1, -1, -1],
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rgba(rgb: Rgb, alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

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

  const scratch = document.createElement("canvas");
  scratch.width = 1;
  scratch.height = 1;
  const ctx = scratch.getContext("2d", { willReadFrequently: true });
  const entries = Object.entries(tokens) as [K, string][];
  const colors = {} as Record<K, Rgb>;
  for (const [key, token] of entries) {
    if (!ctx) {
      colors[key] = [255, 255, 255];
      continue;
    }
    probe.style.color = `var(${token})`;
    const computed = getComputedStyle(probe).color;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = computed;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    colors[key] = [data[0] ?? 255, data[1] ?? 255, data[2] ?? 255];
  }
  probe.remove();
  return colors;
}

function measure(canvas: HTMLCanvasElement): CanvasMetrics {
  const rect = canvas.getBoundingClientRect();
  return {
    width: Math.max(1, rect.width),
    height: Math.max(1, rect.height),
    dpr: Math.min(window.devicePixelRatio || 1, MAX_DPR),
  };
}

function prepare(canvas: HTMLCanvasElement, metrics: CanvasMetrics): CanvasRenderingContext2D | null {
  const pixelWidth = Math.max(1, Math.round(metrics.width * metrics.dpr));
  const pixelHeight = Math.max(1, Math.round(metrics.height * metrics.dpr));
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(metrics.dpr, 0, 0, metrics.dpr, 0, 0);
  ctx.clearRect(0, 0, metrics.width, metrics.height);
  return ctx;
}

function sameMetrics(previous: CanvasMetrics | null, next: CanvasMetrics): boolean {
  return previous !== null
    && previous.width === next.width
    && previous.height === next.height
    && previous.dpr === next.dpr;
}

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

function observeResize(
  canvas: HTMLCanvasElement,
  callback: () => void,
  debounceMs = 0,
): Cleanup {
  let frame = 0;
  let timer = 0;

  const run = () => {
    frame = 0;
    timer = 0;
    callback();
  };

  const schedule = () => {
    if (debounceMs <= 0) {
      if (frame) return;
      frame = requestAnimationFrame(run);
      return;
    }
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(run, debounceMs);
  };

  const observer = new ResizeObserver(schedule);
  observer.observe(canvas);
  window.addEventListener("resize", schedule, { passive: true });

  let resolutionQuery: MediaQueryList | null = null;
  const onResolutionChange = () => {
    watchResolution();
    schedule();
  };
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

function drawInCorners(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  width: number,
  height: number,
  size: number,
  opacity: number,
): void {
  for (const [cornerX, cornerY, scaleX, scaleY] of CORNER_TRANSFORMS) {
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(cornerX ? width : 0, cornerY ? height : 0);
    ctx.scale(scaleX, scaleY);
    ctx.drawImage(sprite, 0, 0, size, size);
    ctx.restore();
  }
}

/* ---------- Snow ---------- */

function createDotSprite(color: Rgb, core: Rgb): HTMLCanvasElement {
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const center = size / 2;
  const gradient = ctx.createRadialGradient(center, center, 0, center, center, center);
  gradient.addColorStop(0, rgba(core, 1));
  gradient.addColorStop(0.32, rgba(color, 0.96));
  gradient.addColorStop(0.68, rgba(color, 0.34));
  gradient.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

function createFlakeSprite(color: Rgb, highlight: Rgb): HTMLCanvasElement {
  const size = 96;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.translate(size / 2, size / 2);
  const radius = size * 0.38;

  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.48);
  glow.addColorStop(0, rgba(highlight, 0.34));
  glow.addColorStop(0.45, rgba(color, 0.12));
  glow.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.48, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineCap = "round";
  ctx.strokeStyle = rgba(highlight, 0.96);
  const branches: readonly [number, number][] = [[0.4, 0.24], [0.68, 0.17]];

  for (let arm = 0; arm < 6; arm++) {
    ctx.save();
    ctx.rotate((arm * Math.PI) / 3);

    ctx.lineWidth = size * 0.045;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -radius);
    ctx.stroke();

    ctx.lineWidth = size * 0.03;
    for (const [position, length] of branches) {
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
    ctx.arc(0, -radius * 0.86, size * 0.018, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.fillStyle = rgba(highlight, 1);
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.055, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

function snowCounts(width: number, height: number): Record<SnowDepth, number> {
  const total = Math.round(clamp((width * height) / SNOW_DENSITY, SNOW_MIN, SNOW_MAX));
  const near = Math.max(1, Math.round(total * 0.16));
  const mid = Math.round(total * 0.29);
  return { far: total - near - mid, mid, near };
}

function createSnowParticle(
  depth: SnowDepth,
  width: number,
  height: number,
  dot: HTMLCanvasElement,
  flake: HTMLCanvasElement,
): SnowParticle {
  const margin = depth === "near" ? 24 : 12;
  const size = depth === "far"
    ? 3 + Math.random() * 3
    : depth === "mid"
      ? 5 + Math.random() * 4
      : 8 + Math.random() * 8;
  return {
    depth,
    sprite: depth === "near" ? flake : dot,
    x: Math.random() * width,
    y: Math.random() * (height + margin * 2) - margin,
    size,
    speed: depth === "far"
      ? 11 + Math.random() * 10
      : depth === "mid"
        ? 23 + Math.random() * 16
        : 44 + Math.random() * 30,
    drift: (Math.random() - 0.5) * (depth === "near" ? 8 : 4),
    sway: depth === "far"
      ? 4 + Math.random() * 6
      : depth === "mid"
        ? 7 + Math.random() * 9
        : 10 + Math.random() * 12,
    frequency: 0.25 + Math.random() * 0.55,
    phase: Math.random() * Math.PI * 2,
    alpha: depth === "far"
      ? 0.35 + Math.random() * 0.22
      : depth === "mid"
        ? 0.46 + Math.random() * 0.22
        : 0.55 + Math.random() * 0.28,
    rotation: Math.random() * Math.PI * 2,
    spin: depth === "near" ? (Math.random() - 0.5) * 0.5 : 0,
  };
}

function createSnowParticles(
  width: number,
  height: number,
  dot: HTMLCanvasElement,
  flake: HTMLCanvasElement,
): SnowParticle[] {
  const counts = snowCounts(width, height);
  const particles: SnowParticle[] = [];
  for (const depth of ["far", "mid", "near"] as const) {
    for (let index = 0; index < counts[depth]; index++) {
      particles.push(createSnowParticle(depth, width, height, dot, flake));
    }
  }
  return particles;
}

function rebalanceSnowParticles(
  particles: SnowParticle[],
  width: number,
  height: number,
  dot: HTMLCanvasElement,
  flake: HTMLCanvasElement,
): void {
  const counts = snowCounts(width, height);
  for (const depth of ["far", "mid", "near"] as const) {
    let existing = 0;
    for (const particle of particles) {
      if (particle.depth === depth) existing++;
    }
    let difference = counts[depth] - existing;
    while (difference > 0) {
      particles.push(createSnowParticle(depth, width, height, dot, flake));
      difference--;
    }
    for (let index = particles.length - 1; index >= 0 && difference < 0; index--) {
      if (particles[index]?.depth === depth) {
        particles.splice(index, 1);
        difference++;
      }
    }
  }
}

function mountSnow(canvas: HTMLCanvasElement): Cleanup {
  const colors = readColors({ snow: "--fx-snow", glow: "--glow" });
  const dotSprite = createDotSprite(colors.snow, colors.glow);
  const flakeSprite = createFlakeSprite(colors.snow, colors.glow);
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  let ctx: CanvasRenderingContext2D | null = null;
  let metrics: CanvasMetrics | null = null;
  let particles: SnowParticle[] = [];
  let frame = 0;
  let last = 0;
  let elapsed = 0;
  let running = false;
  let disposed = false;

  function draw(dt: number, advance: boolean): void {
    if (!ctx || !metrics) return;
    if (advance) elapsed += dt;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    for (const particle of particles) {
      const margin = particle.size;
      if (advance) {
        particle.y += particle.speed * dt;
        particle.x += particle.drift * dt;
        if (particle.spin) particle.rotation += particle.spin * dt;
      }
      if (particle.y > metrics.height + margin) {
        particle.y = -margin;
        particle.x = Math.random() * metrics.width;
      } else if (particle.y < -margin) {
        particle.y = metrics.height + margin;
      }
      const horizontalMargin = margin + particle.sway;
      if (particle.x > metrics.width + horizontalMargin) {
        particle.x = -horizontalMargin;
      } else if (particle.x < -horizontalMargin) {
        particle.x = metrics.width + horizontalMargin;
      }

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
  }

  function loop(now: number): void {
    if (!running) return;
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
    last = now;
    draw(dt, true);
    frame = requestAnimationFrame(loop);
  }

  function start(): void {
    if (disposed || running || !ctx || document.hidden || motionQuery.matches) return;
    running = true;
    last = performance.now();
    frame = requestAnimationFrame(loop);
  }

  function stop(): void {
    if (!running) return;
    running = false;
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function syncPlayback(): void {
    if (document.hidden || motionQuery.matches) {
      stop();
      draw(0, false);
    } else {
      start();
    }
  }

  function resize(): void {
    if (disposed) return;
    const next = measure(canvas);
    if (sameMetrics(metrics, next)) return;
    const previous = metrics;
    const nextCtx = prepare(canvas, next);
    if (!nextCtx) return;
    metrics = next;
    ctx = nextCtx;
    if (particles.length === 0 || !previous) {
      particles = createSnowParticles(next.width, next.height, dotSprite, flakeSprite);
    } else {
      const scaleX = next.width / previous.width;
      const scaleY = next.height / previous.height;
      for (const particle of particles) {
        particle.x *= scaleX;
        particle.y *= scaleY;
      }
      rebalanceSnowParticles(particles, next.width, next.height, dotSprite, flakeSprite);
    }
    if (!running) draw(0, false);
  }

  const stopResize = observeResize(canvas, resize);
  document.addEventListener("visibilitychange", syncPlayback);
  motionQuery.addEventListener("change", syncPlayback);
  resize();
  if (!motionQuery.matches && !document.hidden) start();

  return () => {
    disposed = true;
    stop();
    stopResize();
    document.removeEventListener("visibilitychange", syncPlayback);
    motionQuery.removeEventListener("change", syncPlayback);
    releaseCanvas(canvas);
  };
}

/* ---------- Frost ---------- */

function createFrostCracks(size: number, frost: Rgb, pink: Rgb): HTMLCanvasElement {
  const renderScale = 2;
  const pixelSize = Math.max(1, Math.round(size * renderScale));
  const canvas = document.createElement("canvas");
  canvas.width = pixelSize;
  canvas.height = pixelSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.scale(renderScale, renderScale);

  const rng = createRng(0x0f057);
  const lineScale = clamp(size / 260, 0.6, 1.25);

  const cornerWash = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.62);
  cornerWash.addColorStop(0, rgba(frost, 0.12));
  cornerWash.addColorStop(0.45, rgba(frost, 0.04));
  cornerWash.addColorStop(1, rgba(frost, 0));
  ctx.fillStyle = cornerWash;
  ctx.fillRect(0, 0, size, size);

  const stroke = ctx.createLinearGradient(0, 0, size * 0.82, size * 0.82);
  stroke.addColorStop(0, rgba(frost, 0.82));
  stroke.addColorStop(0.45, rgba(frost, 0.46));
  stroke.addColorStop(0.75, rgba(pink, 0.22));
  stroke.addColorStop(1, rgba(pink, 0));
  ctx.strokeStyle = stroke;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const drawCrack = (start: Point, angle: number, length: number, width: number, alpha: number, depth: number): void => {
    const steps = Math.max(3, Math.round(length / (size * 0.1)));
    const segment = length / steps;
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);
    const normalX = -dirY;
    const normalY = dirX;
    let previous = start;
    for (let index = 1; index <= steps; index++) {
      const t = index / steps;
      const wobble = (rng() - 0.5) * length * 0.09 * (1 - t * 0.25);
      const next: Point = {
        x: start.x + dirX * segment * index + normalX * wobble,
        y: start.y + dirY * segment * index + normalY * wobble,
      };
      ctx.globalAlpha = alpha * (1 - t * 0.55);
      ctx.lineWidth = Math.max(0.5, width * (1 - t * 0.7));
      ctx.beginPath();
      ctx.moveTo(previous.x, previous.y);
      ctx.lineTo(next.x, next.y);
      ctx.stroke();
      if (depth > 0 && index > 1 && index < steps && rng() < 0.32) {
        const branchAngle = angle + (rng() < 0.5 ? -1 : 1) * (0.35 + rng() * 0.45);
        const branchLength = length * (0.22 + rng() * 0.2) * (1 - t * 0.4);
        drawCrack(next, branchAngle, branchLength, width * 0.6, alpha * 0.5, depth - 1);
      }
      previous = next;
    }
  };

  const cracks = [
    { angle: 0.18, length: 0.62 },
    { angle: 0.44, length: 0.78 },
    { angle: 0.72, length: 0.68 },
    { angle: 1.02, length: 0.8 },
    { angle: 1.3, length: 0.58 },
  ] as const;

  for (const crack of cracks) {
    const angle = crack.angle + (rng() - 0.5) * 0.06;
    drawCrack({ x: 0, y: 0 }, angle, size * crack.length * (0.92 + rng() * 0.12), 1.35 * lineScale, 0.72, 1);
  }
  ctx.globalAlpha = 1;
  return canvas;
}

function mountFrost(canvas: HTMLCanvasElement): Cleanup {
  const colors = readColors({ frost: "--fx-frost", pink: "--pink" });
  let metrics: CanvasMetrics | null = null;
  let disposed = false;
  let cachedSize = 0;
  let cachedSprite: HTMLCanvasElement | null = null;

  function draw(): void {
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
    const opacity = mobile ? 0.32 : 0.42;
    if (!cachedSprite || cachedSize !== size) {
      cachedSprite = createFrostCracks(size, colors.frost, colors.pink);
      cachedSize = size;
    }
    drawInCorners(ctx, cachedSprite, next.width, next.height, size, opacity);
  }

  draw();
  const stopResize = observeResize(canvas, draw, 140);
  return () => {
    disposed = true;
    stopResize();
    releaseCanvas(canvas);
  };
}

/* ---------- Spider web ---------- */

function createWebCorner(size: number, glow: Rgb, violet: Rgb, accent: Rgb): HTMLCanvasElement {
  const renderScale = 2;
  const pixelSize = Math.max(1, Math.round(size * renderScale));
  const canvas = document.createElement("canvas");
  canvas.width = pixelSize;
  canvas.height = pixelSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.scale(renderScale, renderScale);

  const rng = createRng(0x0c70be);
  const lineScale = clamp(size / 220, 0.65, 1.25);

  const cornerGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.88);
  cornerGlow.addColorStop(0, rgba(violet, 0.22));
  cornerGlow.addColorStop(0.45, rgba(accent, 0.08));
  cornerGlow.addColorStop(1, rgba(violet, 0));
  ctx.fillStyle = cornerGlow;
  ctx.fillRect(0, 0, size, size);

  const stroke = ctx.createLinearGradient(0, 0, size * 0.8, size * 0.8);
  stroke.addColorStop(0, rgba(glow, 0.94));
  stroke.addColorStop(0.42, rgba(glow, 0.68));
  stroke.addColorStop(0.75, rgba(violet, 0.44));
  stroke.addColorStop(1, rgba(violet, 0.08));
  ctx.strokeStyle = stroke;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const rayCount = 9;
  const angles: number[] = [];
  for (let index = 0; index < rayCount; index++) {
    const base = (index / (rayCount - 1)) * (Math.PI / 2);
    const edgeGuard = index === 0 ? 0.025 : index === rayCount - 1 ? -0.025 : 0;
    angles.push(base + edgeGuard + (rng() - 0.5) * 0.055);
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
      const a1 = angles[index] ?? 0;
      const a2 = angles[index + 1] ?? Math.PI / 2;
      const p1: Point = { x: Math.cos(a1) * radius, y: Math.sin(a1) * radius };
      const p2: Point = { x: Math.cos(a2) * radius, y: Math.sin(a2) * radius };
      const sag = 0.92 - fraction * 0.08 + (rng() - 0.5) * 0.02;
      const control: Point = {
        x: ((p1.x + p2.x) / 2) * sag,
        y: ((p1.y + p2.y) / 2) * sag,
      };
      ctx.globalAlpha = 0.58 + (1 - fraction) * 0.22 + (rng() - 0.5) * 0.08;
      ctx.lineWidth = (1.12 - fraction * 0.38) * lineScale;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.quadraticCurveTo(control.x, control.y, p2.x, p2.y);
      ctx.stroke();
    }
  }

  ctx.fillStyle = rgba(glow, 0.72);
  for (let index = 0; index < 12; index++) {
    const angle = angles[Math.floor(rng() * angles.length)] ?? 0;
    const fraction = rings[Math.floor(rng() * rings.length)] ?? 0.5;
    const radius = rayLength * fraction;
    ctx.globalAlpha = 0.5 + rng() * 0.3;
    ctx.beginPath();
    ctx.arc(
      Math.cos(angle) * radius,
      Math.sin(angle) * radius,
      (1 + rng() * 1.1) * lineScale,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  ctx.globalAlpha = 0.6;
  ctx.fillStyle = rgba(glow, 0.55);
  ctx.beginPath();
  ctx.arc(0, 0, 4.5 * lineScale, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  return canvas;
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

/* ---------- Halloween embers ---------- */

function createEmberSprite(color: Rgb, core: Rgb): HTMLCanvasElement {
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const center = size / 2;
  const gradient = ctx.createRadialGradient(center, center, 0, center, center, center);
  gradient.addColorStop(0, rgba(core, 1));
  gradient.addColorStop(0.22, rgba(core, 0.92));
  gradient.addColorStop(0.42, rgba(color, 0.62));
  gradient.addColorStop(0.75, rgba(color, 0.16));
  gradient.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

function emberCount(width: number, height: number): number {
  return Math.round(clamp((width * height) / 25000, 26, 90));
}

function createEmberParticle(
  width: number,
  height: number,
  warm: HTMLCanvasElement,
  purple: HTMLCanvasElement,
): EmberParticle {
  const near = Math.random() < 0.35;
  const margin = near ? 16 : 10;
  return {
    sprite: Math.random() < 0.16 ? purple : warm,
    x: Math.random() * width,
    y: Math.random() * (height + margin * 2) - margin,
    size: near ? 3.5 + Math.random() * 4.5 : 1.8 + Math.random() * 2.8,
    speed: near ? 34 + Math.random() * 36 : 16 + Math.random() * 20,
    drift: (Math.random() - 0.5) * 10,
    sway: near ? 8 + Math.random() * 16 : 5 + Math.random() * 10,
    frequency: 0.35 + Math.random() * 0.7,
    phase: Math.random() * Math.PI * 2,
    alpha: near ? 0.5 + Math.random() * 0.35 : 0.3 + Math.random() * 0.25,
    twinkle: 1.5 + Math.random() * 2.5,
  };
}

function createEmberParticles(
  width: number,
  height: number,
  warm: HTMLCanvasElement,
  purple: HTMLCanvasElement,
): EmberParticle[] {
  const particles: EmberParticle[] = [];
  const total = emberCount(width, height);
  for (let index = 0; index < total; index++) {
    particles.push(createEmberParticle(width, height, warm, purple));
  }
  return particles;
}

function rebalanceEmberParticles(
  particles: EmberParticle[],
  width: number,
  height: number,
  warm: HTMLCanvasElement,
  purple: HTMLCanvasElement,
): void {
  const target = emberCount(width, height);
  while (particles.length < target) {
    particles.push(createEmberParticle(width, height, warm, purple));
  }
  while (particles.length > target) {
    particles.pop();
  }
}

function mountHalloween(canvas: HTMLCanvasElement): Cleanup {
  const colors = readColors({ glow: "--glow", violet: "--violet", accent: "--accent-2" });
  const warmEmber = createEmberSprite(colors.violet, colors.glow);
  const purpleEmber = createEmberSprite(colors.accent, colors.glow);
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  let ctx: CanvasRenderingContext2D | null = null;
  let metrics: CanvasMetrics | null = null;
  let webSprite: HTMLCanvasElement | null = null;
  let webCachedSize = 0;
  let webDrawSize = 0;
  let webOpacity = 0;
  let webRebuildTimer = 0;
  let embers: EmberParticle[] = [];
  let frame = 0;
  let last = 0;
  let elapsed = 0;
  let running = false;
  let disposed = false;

  function rebuildWebSprite(): void {
    webRebuildTimer = 0;
    if (disposed || !webDrawSize || webCachedSize === webDrawSize) return;
    webSprite = createWebCorner(webDrawSize, colors.glow, colors.violet, colors.accent);
    webCachedSize = webDrawSize;
    if (!running) draw(0, false);
  }

  function scheduleWebRebuild(): void {
    if (webRebuildTimer) window.clearTimeout(webRebuildTimer);
    webRebuildTimer = window.setTimeout(rebuildWebSprite, 140);
  }

  function draw(dt: number, advance: boolean): void {
    if (!ctx || !metrics) return;
    if (advance) elapsed += dt;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    if (webSprite) {
      drawInCorners(ctx, webSprite, metrics.width, metrics.height, webDrawSize, webOpacity);
    }

    for (const particle of embers) {
      const margin = particle.size;
      if (advance) {
        particle.y -= particle.speed * dt;
        particle.x += particle.drift * dt;
      }
      if (particle.y < -margin) {
        particle.y = metrics.height + margin;
        particle.x = Math.random() * metrics.width;
      }
      const horizontalMargin = margin + particle.sway;
      if (particle.x > metrics.width + horizontalMargin) {
        particle.x = -horizontalMargin;
      } else if (particle.x < -horizontalMargin) {
        particle.x = metrics.width + horizontalMargin;
      }

      const rise = clamp(1 - particle.y / metrics.height, 0, 1);
      const fadeIn = Math.min(1, rise / 0.08);
      const fadeOut = clamp((1 - rise) / 0.35, 0, 1);
      const twinkle = 0.82 + Math.sin(elapsed * particle.twinkle + particle.phase) * 0.18;
      const alpha = particle.alpha * fadeIn * fadeOut * twinkle;
      if (alpha <= 0.01) continue;

      const x = particle.x + Math.sin(elapsed * particle.frequency + particle.phase) * particle.sway;
      ctx.globalAlpha = alpha;
      ctx.drawImage(particle.sprite, x - particle.size / 2, particle.y - particle.size / 2, particle.size, particle.size);
    }
    ctx.globalAlpha = 1;
  }

  function loop(now: number): void {
    if (!running) return;
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
    last = now;
    draw(dt, true);
    frame = requestAnimationFrame(loop);
  }

  function start(): void {
    if (disposed || running || !ctx || document.hidden || motionQuery.matches) return;
    running = true;
    last = performance.now();
    frame = requestAnimationFrame(loop);
  }

  function stop(): void {
    if (!running) return;
    running = false;
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function syncPlayback(): void {
    if (document.hidden || motionQuery.matches) {
      stop();
      draw(0, false);
    } else {
      start();
    }
  }

  function resize(): void {
    if (disposed) return;
    const next = measure(canvas);
    if (sameMetrics(metrics, next)) return;
    const previous = metrics;
    const nextCtx = prepare(canvas, next);
    if (!nextCtx) return;
    metrics = next;
    ctx = nextCtx;

    const mobile = next.width <= 768;
    const size = mobile
      ? clamp(next.width * 0.28, 96, 138)
      : clamp(next.width * 0.21, 140, 270);
    webDrawSize = size;
    webOpacity = mobile ? 0.44 : 0.54;
    if (!webSprite) {
      webSprite = createWebCorner(size, colors.glow, colors.violet, colors.accent);
      webCachedSize = size;
    } else if (webCachedSize !== size) {
      scheduleWebRebuild();
    }

    if (embers.length === 0 || !previous) {
      embers = createEmberParticles(next.width, next.height, warmEmber, purpleEmber);
    } else {
      const scaleX = next.width / previous.width;
      const scaleY = next.height / previous.height;
      for (const particle of embers) {
        particle.x *= scaleX;
        particle.y *= scaleY;
      }
      rebalanceEmberParticles(embers, next.width, next.height, warmEmber, purpleEmber);
    }
    if (!running) draw(0, false);
  }

  const stopResize = observeResize(canvas, resize);
  document.addEventListener("visibilitychange", syncPlayback);
  motionQuery.addEventListener("change", syncPlayback);
  resize();
  if (!motionQuery.matches && !document.hidden) start();

  return () => {
    disposed = true;
    stop();
    stopResize();
    if (webRebuildTimer) window.clearTimeout(webRebuildTimer);
    document.removeEventListener("visibilitychange", syncPlayback);
    motionQuery.removeEventListener("change", syncPlayback);
    releaseCanvas(canvas);
  };
}

export function mountThemeEffects(
  theme: ThemeId,
  back: HTMLCanvasElement,
  front: HTMLCanvasElement,
): Cleanup {
  clearCanvas(back);
  clearCanvas(front);

  if (theme === "newyear") {
    const stopSnow = mountSnow(back);
    const stopFrost = mountFrost(front);
    return () => {
      stopSnow();
      stopFrost();
      releaseCanvas(back);
      releaseCanvas(front);
    };
  }

  if (theme === "halloween") {
    const stopHalloween = mountHalloween(back);
    return () => {
      stopHalloween();
      releaseCanvas(back);
      releaseCanvas(front);
    };
  }

  return () => {
    releaseCanvas(back);
    releaseCanvas(front);
  };
}
