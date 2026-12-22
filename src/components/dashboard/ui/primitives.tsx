"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { COLOR_PRESETS, type Channel } from "../types.ts";
import { placeSelectPopover, useFloatingPopover } from "./overlays.tsx";

export function Skeleton({ className = "" }: { className?: string }) {
  return <span className={`skeleton ${className}`.trim()} aria-hidden="true"/>;
}

export function SettingsSkeleton({ label = "Загрузка настроек" }: { label?: string }) {
  return <section className="panel-stack" aria-busy="true" aria-label={label}>
    {[0, 1, 2].map(index => <article className="card settings-card skeleton-card" key={index}>
      <Skeleton className="skeleton-title"/>
      <Skeleton className="skeleton-line"/>
      <Skeleton className="skeleton-line skeleton-line-short"/>
    </article>)}
  </section>;
}

export function SectionError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div className="card settings-card" role="alert">
    <p className="error-note">⚠ {message}</p>
    <button type="button" className="btn secondary" onClick={onRetry}>Повторить</button>
  </div>;
}

export function channelOptions(channels: Channel[], emptyLabel: string) {
  return [{ value: "", label: emptyLabel }, ...channels.map(c => ({ value: c.id, label: `# ${c.name}` }))];
}

export function ColorRow({ color, onChange, label = "Цвет", presets = true }: { color: string; onChange: (color: string) => void; label?: string; presets?: boolean }) {
  return (
    <div className="color-field">
      <span>{label}</span>
      {presets && <div className="color-presets">
        {COLOR_PRESETS.map(preset => (
          <button key={preset} type="button" className={`color-preset ${color === preset ? "active" : ""}`} style={{ background: preset }} onClick={() => onChange(preset)} aria-label={`Цвет ${preset}`} aria-pressed={color === preset}/>
        ))}
      </div>}
      <span className="color-swatch" style={{ background: color }} title={color}>
        <input type="color" value={color} onChange={e => onChange(e.target.value)} aria-label={label}/>
      </span>
      <code>{color}</code>
    </div>
  );
}

export function settingsGate(error: string | null, loaded: boolean, onRetry: () => void, loading = "Загрузка настроек"): ReactNode | null {
  if (error) return <SectionError message={error} onRetry={onRetry}/>;
  if (!loaded) return <SettingsSkeleton label={loading}/>;
  return null;
}

export function Workbench({ list, children }: { list: ReactNode; children: ReactNode }) {
  return <div className="workbench"><aside className="card workbench-list">{list}</aside>{children}</div>;
}

export function WorkbenchSideHead({ label, action }: { label: ReactNode; action?: ReactNode }) {
  return <div className="workbench-side-head"><span className="field-label">{label}</span>{action}</div>;
}

export function WorkbenchEditorBody({ children }: { children: ReactNode }) {
  return <div className="workbench-editor-body is-simple"><div className="rule-config">{children}</div></div>;
}

export function WorkbenchItem({ active, onClick, title, meta, actions }: { active: boolean; onClick: () => void; title: ReactNode; meta?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={`workbench-item${active ? " active" : ""}`}>
      <button type="button" className="workbench-item-main" aria-pressed={active} onClick={onClick}>
        <strong>{title}</strong>
        {meta != null && <small>{meta}</small>}
      </button>
      {actions}
    </div>
  );
}

export function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return <article className="card stat-card"><span>{label}</span><strong>{value}</strong>{hint != null && <small>{hint}</small>}</article>;
}

export function SaveButton({ saving, onClick, label = "Сохранить", disabled, savingLabel = "Сохраняем…" }: { saving: boolean; onClick: () => void; label?: string; disabled: boolean; savingLabel?: string }) {
  return <button type="button" className="btn success" disabled={disabled || saving} aria-busy={saving} onClick={onClick}>{saving ? savingLabel : label}</button>;
}

export function ToggleRow({ label, checked, onChange, disabled = false }: { label: ReactNode; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <label className="toggle-row">
      <span className="toggle-row-text"><span>{label}</span></span>
      <span className="switch"><input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.currentTarget.checked)}/><span/></span>
    </label>
  );
}

export function ToggleList({ children, label }: { children: ReactNode; label?: string }) {
  return <div className="toggle-list" role="group" aria-label={label}>{children}</div>;
}

export function SettingsColumns({ left, right }: { left: ReactNode; right: ReactNode }) {
  return <div className="settings-columns">
    <div className="settings-column">{left}</div>
    <div className="settings-column">{right}</div>
  </div>;
}

export function RangeField({ label, value, min, max, onChange, formatValue, hint, minLabel, maxLabel, className }: {
  label: ReactNode;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  formatValue?: (value: number) => string;
  hint?: string;
  minLabel?: string;
  maxLabel?: string;
  className?: string;
}) {
  const percent = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <label className={className ? `range-field ${className}` : "range-field"}>
      <div className="range-head">
        <span className="field-label">{label}</span>
        <output className="range-value">{formatValue ? formatValue(value) : String(value)}</output>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        aria-label={typeof label === "string" ? label : undefined}
        style={{ "--range-fill": `${Math.min(100, Math.max(0, percent))}%` } as CSSProperties}
        onChange={event => onChange(Number(event.currentTarget.value))}
      />
      {(minLabel !== undefined || maxLabel !== undefined) && <div className="range-scale"><span>{minLabel ?? min}</span><span>{maxLabel ?? max}</span></div>}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export function StatusPill({ tone, children }: { tone?: string; children: ReactNode }) {
  return <span className={tone ? `pill ${tone}` : "pill"}>{children}</span>;
}

function EmptyState({ title }: { title: string }) {
  return <div className="empty-state"><div><h2>{title}</h2></div></div>;
}

export function AsyncContent({ loading, error, onRetry, empty, emptyText, children }: { loading: boolean; error: string | null; onRetry: () => void; empty: boolean; emptyText: string; children: ReactNode }) {
  if (loading) return <SettingsSkeleton/>;
  if (error) return <SectionError message={error} onRetry={onRetry}/>;
  if (empty) return <EmptyState title={emptyText}/>;
  return <>{children}</>;
}

export function NumberField({ label, hint, value, min, max, onChange }: { label: ReactNode; hint?: string; value: number; min: number; max?: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  const cancelRef = useRef(false);
  useEffect(() => { setText(String(value)); }, [value]);
  const commit = () => {
    if (cancelRef.current) { cancelRef.current = false; setText(String(value)); return; }
    if (!text.trim()) { setText(String(value)); return; }
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) { setText(String(value)); return; }
    const next = Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min, Math.round(parsed)));
    setText(String(next));
    if (next !== value) onChange(next);
  };
  return (
    <label>
      {label}
      {hint && <span className="muted"> {hint}</span>}
      <input type="number" step={1} min={min} {...(max !== undefined ? { max } : {})} value={text}
        onChange={event => setText(event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={event => {
          if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
          else if (event.key === "Escape") { event.preventDefault(); cancelRef.current = true; setText(String(value)); event.currentTarget.blur(); }
        }}/>
    </label>
  );
}

type CheckListProps = {
  items: { id: string; name: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
  channel?: boolean;
  label?: string;
};

export function CheckList({ items, selected, onChange, channel = false, label }: CheckListProps) {
  const selectedSet = new Set(selected);
  const itemIds = new Set(items.map(item => item.id));
  const missing = [...selectedSet].filter(id => !itemIds.has(id));
  const toggle = (id: string) => onChange(
    selectedSet.has(id) ? selected.filter(value => value !== id) : [...selected, id],
  );
  return (
    <div className="choice-list" role="group" aria-label={label}>
      {items.map(item => {
        const active = selectedSet.has(item.id);
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            className={active ? "choice-item selected" : "choice-item"}
            onClick={() => toggle(item.id)}
          >
            <span className="choice-check" aria-hidden="true">{active && <Check size={14} />}</span>
            <span>{channel ? "# " : ""}{item.name}</span>
          </button>
        );
      })}
      {missing.map(id => (
        <button
          key={`missing:${id}`}
          type="button"
          aria-pressed
          className="choice-item selected"
          onClick={() => onChange(selected.filter(value => value !== id))}
        >
          <span className="choice-check" aria-hidden="true"><Check size={14} /></span>
          <span>{channel ? "# " : ""}{id} · удалён{channel ? "ный канал" : "ная роль"}</span>
        </button>
      ))}
      {!items.length && !missing.length && <span className="hint">Нет доступных вариантов.</span>}
    </div>
  );
}

export function CardHeader({ title, note, muted, action }: { title: ReactNode; note?: ReactNode; muted?: string; action?: ReactNode }) {
  return (
    <div className="section-title">
      <div>
        <h2>{title}{note != null && <span className="toolbar-note">{note}</span>}</h2>
        {muted != null && <p className="muted">{muted}</p>}
      </div>
      {action}
    </div>
  );
}

export function Select({ value, onChange, options, ariaLabel, placeholder, disabled }: { value: string; onChange: (value: string) => void; options: { value: string; label: string }[]; ariaLabel: string; placeholder?: string | undefined; disabled?: boolean | undefined }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.find(option => option.value === value);
  const { open, coords, close, openPopover } = useFloatingPopover({ anchorRef: triggerRef, rootRef, popoverRef: listRef, place: placeSelectPopover });
  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => {
      const list = listRef.current;
      if (!list) return;
      (list.querySelector<HTMLElement>("[aria-selected='true']") ?? list.querySelector<HTMLElement>(".select-option"))?.focus();
    });
  }, [open]);

  const focusOption = (offset: number | "first" | "last") => {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>(".select-option") ?? [])];
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = offset === "first" ? 0 : offset === "last" ? items.length - 1 : (current + offset + items.length) % items.length;
    items[next]?.focus();
  };
  const onListKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === "ArrowDown") { event.preventDefault(); focusOption(1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); focusOption(-1); }
    else if (event.key === "Home") { event.preventDefault(); focusOption("first"); }
    else if (event.key === "End") { event.preventDefault(); focusOption("last"); }
    else if (event.key === "Escape") { event.preventDefault(); close(); triggerRef.current?.focus(); }
    else if (event.key === "Tab") { event.preventDefault(); close(); triggerRef.current?.focus(); }
    else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const items = [...(listRef.current?.querySelectorAll<HTMLElement>(".select-option") ?? [])];
      const current = items.indexOf(document.activeElement as HTMLElement);
      const ordered = [...items.slice(current + 1), ...items.slice(0, current + 1)];
      const match = ordered.find(item => item.textContent?.trim().toLowerCase().startsWith(event.key.toLowerCase()));
      if (match) { event.preventDefault(); match.focus(); }
    }
  };

  return (
    <span className="select" ref={rootRef}
      onBlur={event => {
        const next = event.relatedTarget as Node | null;
        if (!next) return;
        if (!rootRef.current?.contains(next) && !listRef.current?.contains(next)) close();
      }}
    >
      <button
        type="button"
        ref={triggerRef}
        className="select-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        onClick={() => { if (open) { close(); triggerRef.current?.focus(); } else openPopover(); }}
        onKeyDown={e => {
          if ((e.key === "Enter" || e.key === " ") && !open) { e.preventDefault(); openPopover(); }
          else if (e.key === "ArrowDown") { e.preventDefault(); if (open) focusOption(1); else openPopover(); }
          else if (e.key === "ArrowUp") { e.preventDefault(); if (open) focusOption(-1); else openPopover(); }
          else if (open && e.key === "Escape") { e.preventDefault(); close(); }
          else if (!open && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
            const match = options.find(option => option.label.toLowerCase().startsWith(e.key.toLowerCase()));
            if (match) { e.preventDefault(); onChange(match.value); }
          }
        }}
      >
        <span className={selected ? "" : "placeholder"}>{selected?.label ?? (value ? `${value} · удалённый элемент` : placeholder ?? "")}</span>
        <ChevronDown size={16} className="chevron"/>
      </button>
      {open && coords && createPortal(
        <div
          id={listId}
          className="select-popover"
          role="listbox"
          aria-label={ariaLabel}
          ref={listRef}
          style={{ left: coords.left, width: coords.width, ...(coords.bottom !== undefined ? { bottom: coords.bottom } : coords.top !== undefined ? { top: coords.top } : {}) }}
          onKeyDown={onListKeyDown}
          onBlur={event => {
            const next = event.relatedTarget as Node | null;
            if (!next) return;
            if (!rootRef.current?.contains(next) && !listRef.current?.contains(next)) close();
          }}
        >
          {options.length
            ? options.map(option => (
                <button
                  key={option.value || "∅"}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={option.value === value}
                  className={option.value === value ? "select-option selected" : "select-option"}
                  onClick={() => { onChange(option.value); close(); triggerRef.current?.focus(); }}
                >
                  <Check size={14}/><span>{option.label}</span>
                </button>
              ))
            : <div className="select-empty">Нет вариантов</div>}
        </div>,
        document.body,
      )}
    </span>
  );
}
