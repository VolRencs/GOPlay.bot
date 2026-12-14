"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { buildWelcomeSvg, clampImageSize, renderWelcomeTemplate, WELCOME_DESIGN, welcomePreviewValues, type WelcomeImageConfig } from "#lib/welcome.ts";

const { width: DESIGN_W, height: DESIGN_H } = WELCOME_DESIGN;
const CENTER_X = DESIGN_W / 2;
const CENTER_Y = DESIGN_H / 2;
const SNAP_DIST = 26;

type DragTarget = "avatar" | "title" | "subtitle";
type ResizeDir = "ne" | "nw" | "se" | "sw";
type Gesture =
  | { kind: "move"; target: DragTarget; offX: number; offY: number }
  | { kind: "resize"; startW: number; ratio: number; centerX: number; centerY: number; startDX: number; startDY: number };

function PreviewFrame({ hint, children }: { hint: string; children: ReactNode }) {
  return (
    <aside className="card preview-card floating-preview">
      <p className="eyebrow">ПРЕДПРОСМОТР · {hint}</p>
      {children}
    </aside>
  );
}

function DiscordMessageShell({ children }: { children: ReactNode }) {
  return (
    <div className="message-preview">
      <img className="preview-avatar" src="/bot-avatar.avif" alt="GOPlay"/>
      <div className="preview-message-body">
        <strong>GOPlay</strong>
        <span className="muted"> сегодня</span>
        {children}
      </div>
    </div>
  );
}

export function WelcomePreview({ message, config: committed, background, enabled, onChange }: { message: string; config: WelcomeImageConfig; background: string | null; enabled: boolean; onChange: (config: WelcomeImageConfig) => void }) {
  const [size, setSize] = useState<{ width: number; height: number }>({ width: DESIGN_W, height: DESIGN_H });
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [snap, setSnap] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [bgState, setBgState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [live, setLive] = useState(committed);
  const pendingRef = useRef<Partial<WelcomeImageConfig>>({});
  const commitTimer = useRef<number | null>(null);
  const committedRef = useRef(committed);
  committedRef.current = committed;
  const gestureRef = useRef(gesture);
  gestureRef.current = gesture;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const flushPending = () => {
    const patch = pendingRef.current;
    pendingRef.current = {};
    if (Object.keys(patch).length) onChangeRef.current({ ...committedRef.current, ...patch });
  };
  const queueCommit = (patch: Partial<WelcomeImageConfig>) => {
    pendingRef.current = { ...pendingRef.current, ...patch };
    if (commitTimer.current === null) commitTimer.current = window.setTimeout(() => { commitTimer.current = null; flushPending(); }, 120);
  };

  useEffect(() => { if (!gestureRef.current) setLive(committed); }, [committed]);
  useEffect(() => () => {
    if (commitTimer.current !== null) { clearTimeout(commitTimer.current); commitTimer.current = null; }
    flushPending();
  }, []);

  useEffect(() => {
    if (!background) {
      setSize({ width: DESIGN_W, height: DESIGN_H });
      setBgState("idle");
      return;
    }
    let cancelled = false;
    setBgState("loading");
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      setSize(clampImageSize(img.naturalWidth || DESIGN_W, img.naturalHeight || DESIGN_H));
      setBgState("ready");
    };
    img.onerror = () => { if (!cancelled) setBgState("error"); };
    img.src = background;
    return () => { cancelled = true; img.onload = null; img.onerror = null; };
  }, [background]);

  const render = (text: string) => renderWelcomeTemplate(text, welcomePreviewValues);

  const startMove = (event: ReactPointerEvent<HTMLElement>, target: DragTarget) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.closest(".welcome-canvas")?.getBoundingClientRect();
    const px = rect ? ((event.clientX - rect.left) / rect.width) * DESIGN_W : 0;
    const py = rect ? ((event.clientY - rect.top) / rect.height) * DESIGN_H : 0;
    const [anchorX, anchorY] = ({ avatar: [live.avatarX, live.avatarY], title: [live.titleX, live.titleY], subtitle: [live.subtitleX, live.subtitleY] } as const)[target];
    setGesture({ kind: "move", target, offX: px - anchorX, offY: py - anchorY });
    setSnap({ x: false, y: false });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const startResize = (event: ReactPointerEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.closest(".welcome-canvas")?.getBoundingClientRect();
    if (!rect) return;
    const centerX = rect.left + (live.avatarX / DESIGN_W) * rect.width;
    const centerY = rect.top + (live.avatarY / DESIGN_H) * rect.height;
    setGesture({
      kind: "resize",
      startW: live.avatarWidth,
      ratio: live.avatarWidth / live.avatarHeight,
      centerX,
      centerY,
      startDX: Math.max(1, Math.abs(event.clientX - centerX)),
      startDY: Math.max(1, Math.abs(event.clientY - centerY)),
    });
    setSnap({ x: false, y: false });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!gesture) return;

    if (gesture.kind === "resize") {
      const scale = Math.max(Math.abs(event.clientX - gesture.centerX) / gesture.startDX, Math.abs(event.clientY - gesture.centerY) / gesture.startDY);
      const low = Math.max(48, Math.round(48 * gesture.ratio));
      const high = Math.min(420, Math.round(420 * gesture.ratio));
      const width = Math.max(low, Math.min(high, Math.round(gesture.startW * scale)));
      const patch = { avatarWidth: width, avatarHeight: Math.round(width / gesture.ratio) };
      setLive(value => ({ ...value, ...patch }));
      queueCommit(patch);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.round(((event.clientX - rect.left) / rect.width) * DESIGN_W);
    const y = Math.round(((event.clientY - rect.top) / rect.height) * DESIGN_H);
    let nx = x - gesture.offX, ny = y - gesture.offY;
    const nextSnap = { x: false, y: false };
    if (event.shiftKey) {
      if (Math.abs(nx - CENTER_X) <= SNAP_DIST) { nx = CENTER_X; nextSnap.x = true; }
      if (Math.abs(ny - CENTER_Y) <= SNAP_DIST) { ny = CENTER_Y; nextSnap.y = true; }
    }
    setSnap(nextSnap);
    nx = Math.max(0, Math.min(DESIGN_W, nx));
    ny = Math.max(0, Math.min(DESIGN_H, ny));
    const patch = gesture.target === "avatar" ? { avatarX: nx, avatarY: ny } : gesture.target === "title" ? { titleX: nx, titleY: ny } : { subtitleX: nx, subtitleY: ny };
    setLive(value => ({ ...value, ...patch }));
    queueCommit(patch);
  };

  const endDrag = () => {
    if (!gesture) return;
    if (commitTimer.current !== null) { clearTimeout(commitTimer.current); commitTimer.current = null; }
    flushPending();
    setGesture(null);
    setSnap({ x: false, y: false });
  };

  const nudge = (target: DragTarget, dx: number, dy: number) => {
    const patch = target === "avatar"
      ? { avatarX: Math.max(0, Math.min(DESIGN_W, live.avatarX + dx)), avatarY: Math.max(0, Math.min(DESIGN_H, live.avatarY + dy)) }
      : target === "title"
        ? { titleX: Math.max(0, Math.min(DESIGN_W, live.titleX + dx)), titleY: Math.max(0, Math.min(DESIGN_H, live.titleY + dy)) }
        : { subtitleX: Math.max(0, Math.min(DESIGN_W, live.subtitleX + dx)), subtitleY: Math.max(0, Math.min(DESIGN_H, live.subtitleY + dy)) };
    setLive(value => ({ ...value, ...patch }));
    queueCommit(patch);
  };
  const arrowNudge = (event: ReactKeyboardEvent, target: DragTarget) => {
    const step = event.shiftKey ? 10 : 2;
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    nudge(target, dx, dy);
  };
  const resizeKey = (event: ReactKeyboardEvent) => {
    const delta = event.key === "ArrowLeft" || event.key === "ArrowDown" ? -4 : event.key === "ArrowRight" || event.key === "ArrowUp" ? 4 : 0;
    if (!delta) return;
    event.preventDefault();
    const ratio = live.avatarWidth / live.avatarHeight;
    const low = Math.max(48, Math.round(48 * ratio));
    const high = Math.min(420, Math.round(420 * ratio));
    const width = Math.max(low, Math.min(high, live.avatarWidth + delta));
    const patch = { avatarWidth: width, avatarHeight: Math.round(width / ratio) };
    setLive(value => ({ ...value, ...patch }));
    queueCommit(patch);
  };

  const svg = enabled ? buildWelcomeSvg({
    backgroundHref: background,
    backgroundWidth: size.width,
    backgroundHeight: size.height,
    avatarHref: "/bot-avatar.avif",
    title: render(live.title),
    subtitle: render(live.subtitle),
    config: live,
  }) : "";

  const handleStyle = (dir: ResizeDir): React.CSSProperties => {
    const base: React.CSSProperties = { position: "absolute", width: 9, height: 9, background: "#fff", border: "1.5px solid var(--violet)", borderRadius: 2 };
    const map: Record<ResizeDir, React.CSSProperties> = {
      ne: { top: -5, right: -5, cursor: "nesw-resize" },
      nw: { top: -5, left: -5, cursor: "nwse-resize" },
      se: { bottom: -5, right: -5, cursor: "nwse-resize" },
      sw: { bottom: -5, left: -5, cursor: "nesw-resize" },
    };
    return { ...base, ...map[dir] };
  };

  const scaleX = size.width / DESIGN_W, scaleY = size.height / DESIGN_H;

  return (
    <PreviewFrame hint={`${size.width} × ${size.height}`}>
      <DiscordMessageShell><p>{renderWelcomeTemplate(message, { ...welcomePreviewValues, user: "@Новый участник" })}</p></DiscordMessageShell>
      {enabled && (
        <div
          className={`welcome-canvas${gesture ? " is-dragging" : ""}`}
          style={{ aspectRatio: `${size.width} / ${size.height}` }}
          onPointerMove={move}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <div className="canvas-svg" dangerouslySetInnerHTML={{ __html: svg }}/>
          {bgState === "loading" && <div className="welcome-bg-status" role="status">Загружаем фон…</div>}
          {bgState === "error" && <div className="welcome-bg-status is-error" role="alert">Не удалось загрузить фон</div>}
          {snap.x && <i className="drag-guide guide-v"/>}
          {snap.y && <i className="drag-guide guide-h"/>}
          <div
            className={`preview-hit hit-avatar${gesture?.kind === "move" && gesture.target === "avatar" ? " grabbed" : ""}${gesture?.kind === "resize" ? " grabbed" : ""}`}
            role="button" tabIndex={0} aria-label="Переместить аватар (стрелки, Shift — быстрее)"
            onKeyDown={event => arrowNudge(event, "avatar")}
            onPointerDown={e => startMove(e, "avatar")}
            style={{
              left: `${((live.avatarX - live.avatarWidth / 2) / DESIGN_W) * 100}%`,
              top: `${((live.avatarY * scaleY - (live.avatarHeight * scaleX) / 2) / size.height) * 100}%`,
              width: `${(live.avatarWidth / DESIGN_W) * 100}%`,
              height: `${((live.avatarHeight * scaleX) / size.height) * 100}%`,
            }}
          >
            {(["ne","nw","se","sw"] as ResizeDir[]).map(dir => (
              <span key={dir} className="r-handle" data-dir={dir} style={handleStyle(dir)} role="slider" tabIndex={0}
                aria-label={`Изменить размер аватара (${dir})`} aria-valuenow={live.avatarWidth}
                onKeyDown={resizeKey} onPointerDown={e => startResize(e)}/>
            ))}
          </div>
          {([["title", live.titleX, live.titleY, live.titleSize], ["subtitle", live.subtitleX, live.subtitleY, live.subtitleSize]] as const).map(([target, tx, ty, fontSize]) => (
            <div
              key={target}
              className={`preview-hit hit-text${gesture?.kind === "move" && gesture.target === target ? " grabbed" : ""}`}
              role="button" tabIndex={0} aria-label={target === "title" ? "Переместить заголовок" : "Переместить подзаголовок"}
              onKeyDown={event => arrowNudge(event, target)}
              onPointerDown={e => startMove(e, target)}
              style={{ left: `${(tx / DESIGN_W) * 100}%`, top: `${((ty * scaleY - fontSize * scaleX * 1.2) / size.height) * 100}%`, width: "56%", height: `${((fontSize * scaleX * 1.7) / size.height) * 100}%` }}
            />
          ))}
        </div>
      )}
    </PreviewFrame>
  );
}
