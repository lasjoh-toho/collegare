'use client';
/**
 * Auswahl am Titel in der Mitte der Kopfzeile (Jo, 1. Januar 2027): ein Knopf mit dem aktuellen Titel und einem Pfeil,
 * darunter eine Liste mit Abschnitten (z. B. Gruppe, Pinnwände, Ansicht) und Befehlen (Neu, Klonen, Umbenennen).
 * Sieht aus wie die einfachen Auswahlfelder der anderen Werkzeuge.
 */
import { useEffect, useRef, useState } from 'react';
import sh from './shell.module.css';

export type HeadMenuItem =
  | { head: string }
  | { label: string; on?: boolean; note?: string; disabled?: boolean; onClick: () => void }
  | { rename: string; label: string; onRename: (name: string) => void };

export function HeadMenu({ label, items, title }: { label: string; items: HeadMenuItem[]; title?: string }) {
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('pointerdown', down);
    addEventListener('keydown', key);
    return () => {
      removeEventListener('pointerdown', down);
      removeEventListener('keydown', key);
    };
  }, [open]);
  useEffect(() => {
    if (!open) setRenaming(null);
  }, [open]);
  return (
    <span className={sh.headMenu} ref={box}>
      <button type="button" className={sh.titleBtn} aria-haspopup="menu" aria-expanded={open} title={title} onClick={() => setOpen((o) => !o)}>
        {label}
      </button>
      {open && (
        <div className={sh.headPop} role="menu">
          {items.map((it, i) => {
            if ('head' in it) return <div key={i} className={sh.headHead}>{it.head}</div>;
            if ('rename' in it) {
              if (renaming === null)
                return (
                  <button key={i} type="button" role="menuitem" className={sh.headItem} onClick={() => setRenaming(it.rename)}>
                    <span className={sh.check} />
                    {it.label}
                  </button>
                );
              const done = () => {
                const v = renaming.trim();
                if (v && v !== it.rename) it.onRename(v);
                setOpen(false);
              };
              return (
                <form key={i} className={sh.headRename} onSubmit={(e) => (e.preventDefault(), done())}>
                  <input autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} aria-label={it.label} onFocus={(e) => e.target.select()} />
                  <button type="submit" className="btn primary">
                    OK
                  </button>
                </form>
              );
            }
            return (
              <button
                key={i}
                type="button"
                role="menuitem"
                className={`${sh.headItem} ${it.on ? sh.headOn : ''}`}
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onClick();
                }}
              >
                <span className={sh.check}>{it.on ? '✓' : ''}</span>
                {it.label}
                {it.note && <small>{it.note}</small>}
              </button>
            );
          })}
        </div>
      )}
    </span>
  );
}
