'use client';
/**
 * Kontextmenü der eigenen Editoren (Wunsch Jo, 1. Januar 2027: „das Kontextmenü für Collegare nutzen, auch mit
 * Kopieren, Ausschneiden, Einfügen, Einstellungen und weiteren im Kontext sinnvollen Punkten“; „im Kontextmenü könnten
 * dann auch relevante Werkzeugeinstellungen landen, z. B. die Pinselgröße und die gewählte Farbe“).
 *
 * Oben stehen immer Kopieren, Ausschneiden, Einfügen (lib/objectClip.ts: markierter Text oder das gewählte Objekt),
 * darunter, was der Editor für die Stelle mitgibt: Befehle zum Objekt und Einstellungen des Werkzeugs.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { menuCanPaste, menuCopy, menuPaste, textMarked, activeEditor } from '@/lib/objectClip';
import { createPortal } from 'react-dom';
import m from './contextmenu.module.css';

export type MenuEntry =
  | { head: string }
  | { label: string; onClick: () => void; hint?: string; keys?: string; disabled?: boolean; on?: boolean; stay?: boolean }
  | { node: ReactNode };

export interface MenuAt {
  x: number;
  y: number;
}

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const K = (k: string) => (mac ? `⌘${k}` : `Strg+${k}`);

/** Einträge Kopieren, Ausschneiden, Einfügen; canEdit: Ausschneiden und Einfügen nur mit Schreibrecht */
export function clipEntries(canEdit: boolean, note: (t: string) => void): MenuEntry[] {
  const marked = textMarked();
  const ed = activeEditor();
  const obj = !marked && !!ed?.copy();
  return [
    { label: 'Kopieren', keys: K('C'), disabled: !marked && !obj, onClick: () => void menuCopy(false) },
    { label: 'Ausschneiden', keys: K('X'), disabled: !canEdit || (!marked && (!obj || !ed?.cut)), onClick: () => void menuCopy(true) },
    {
      label: 'Einfügen',
      keys: K('V'),
      disabled: !canEdit || !menuCanPaste(),
      onClick: () =>
        void menuPaste().then((r) => {
          if (r === 'text') note(`In der Zwischenablage liegt etwas anderes als ein Objekt aus Collegare. Text und Bilder von außen mit ${K('V')} einfügen.`);
        }),
    },
  ];
}

export function ContextMenu({ at, entries, onClose }: { at: MenuAt; entries: MenuEntry[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y });
  // nicht über den Rand: nach dem Zeichnen messen und verschieben
  useLayoutEffect(() => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ left: Math.max(8, Math.min(at.x, innerWidth - r.width - 8)), top: Math.max(8, Math.min(at.y, innerHeight - r.height - 8)) });
  }, [at.x, at.y, entries.length]);
  useEffect(() => {
    const down = (e: PointerEvent) => !box.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const wheel = (e: Event) => !box.current?.contains(e.target as Node) && onClose();
    addEventListener('pointerdown', down, true);
    addEventListener('keydown', key);
    addEventListener('wheel', wheel, { passive: true });
    addEventListener('blur', onClose);
    return () => {
      removeEventListener('pointerdown', down, true);
      removeEventListener('keydown', key);
      removeEventListener('wheel', wheel);
      removeEventListener('blur', onClose);
    };
  }, [onClose]);
  // ins body, damit kein verschobener oder beschnittener Vorfahre die Lage verfälscht
  return createPortal(
    <div
      ref={box}
      className={m.menu}
      style={{ ...pos, maxHeight: innerHeight - 16 }}
      role="menu"
      data-ui=""
      // Markierung im Text nicht verlieren, wenn ins Menü geklickt wird
      onMouseDown={(e) => !(e.target as HTMLElement).closest('input, select, textarea') && e.preventDefault()}
      onContextMenu={(e) => (e.preventDefault(), e.stopPropagation())}
      // React reicht Ereignisse aus dem Portal an die Vorfahren im Baum weiter (z. B. Zeichnen auf der Seite): hier enden
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {entries.map((x, i) =>
        'head' in x ? (
          <div key={i} className={m.mh}>
            {x.head}
          </div>
        ) : 'node' in x ? (
          <div key={i} className={m.node}>
            {x.node}
          </div>
        ) : (
          <button
            key={i}
            type="button"
            role={x.on === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={x.on}
            className={m.mi}
            disabled={x.disabled}
            onClick={() => {
              x.onClick();
              if (!x.stay) onClose();
            }}
          >
            <span className={m.check}>{x.on ? '✓' : ''}</span>
            <span>{x.label}</span>
            {x.keys ? <span className={m.keys}>{x.keys}</span> : <span />}
            {x.hint && <small>{x.hint}</small>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

/** Regler im Menü, z. B. Pinselgröße */
export function MenuRange({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void }) {
  const [v, setV] = useState(value);
  return (
    <label className={m.row} title={label}>
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => (setV(Number(e.target.value)), onChange(Number(e.target.value)))} aria-label={label} />
      <output>
        {String(Math.round(v * 10) / 10).replace('.', ',')} {unit}
      </output>
    </label>
  );
}

/** Farbwahl im Menü: Farbflächen, die gewählte ist umrandet */
export function MenuColors({ colors, value, onChange }: { colors: { key: string; css: string; label: string }[]; value: string | undefined; onChange: (k: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <div className={m.swatches}>
      {colors.map((c) => (
        <button key={c.key} type="button" className={`${m.sw} ${v === c.key ? m.swOn : ''}`} style={{ background: c.css }} title={c.label} aria-label={c.label} aria-pressed={v === c.key} onClick={() => (setV(c.key), onChange(c.key))} />
      ))}
    </div>
  );
}

export const menuNote = m.note;
