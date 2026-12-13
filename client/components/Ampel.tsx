'use client';
/**
 * Ampel einer Oberfläche im Symbol selbst (Jo, 13. Dezember 2026, ersetzt die kleine Ampel mit drei Punkten vom
 * 12. Dezember): Das Symbol der Kachel ist hellgrün (Lernende bearbeiten), hellgelb (Lernende sehen nur) oder hellrot
 * (für Lernende unsichtbar). Ein Klick klappt die Auswahl auf, angeordnet wie eine echte Ampel: rot oben, gelb in der
 * Mitte, grün unten, und zwar so, dass die gerade gewählte Farbe genau auf dem Knopf liegt (bei Gelb also Rot darüber
 * und Grün darunter).
 *
 * Die Farbe folgt dem Zeitplan des Schritts (vor dem Zeitraum rot, danach gelb). Eine Umstellung gegen den Zeitplan
 * wirkt als Vorgriff oder Verlängerung, bis der Zeitplan weiterspringt (lib/phases.ts, toolPatch).
 */
import { useEffect, useRef, useState } from 'react';
import { LEVEL_TEXT, type ToolLevel } from '@/lib/phases';
import a from './ampel.module.css';

/** Reihenfolge wie an einer Ampel, von oben nach unten */
const ORDER: ToolLevel[] = ['hidden', 'view', 'edit'];

export function AmpelIcon({
  level,
  title,
  onChange,
  children,
  size = 44,
  busy,
  override,
  note,
}: {
  level: ToolLevel;
  title: string;
  onChange: (l: ToolLevel) => void;
  /** das Symbol der Oberfläche */
  children: React.ReactNode;
  /** Kantenlänge des Knopfs in Pixeln */
  size?: number;
  busy?: boolean;
  /** gegen den Zeitplan umgestellt */
  override?: boolean;
  /** Zusatz im Tooltip, z. B. was der Zeitplan vorgibt */
  note?: string;
}) {
  // aufgeklappt: Lage des Knopfs im Fenster (fest positioniert, damit nichts abgeschnitten wird)
  const [open, setOpen] = useState<DOMRect | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(null);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    const scroll = () => setOpen(null);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    addEventListener('scroll', scroll, true);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
      removeEventListener('scroll', scroll, true);
    };
  }, [open]);
  // die Kacheln sind selbst Links: Klicks hier öffnen sie nicht
  const stop = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const gap = 4;
  const idx = ORDER.indexOf(level);
  const tip = `${title}: ${LEVEL_TEXT[level]}${override ? ' (gegen den Zeitplan umgestellt)' : ''}${note ? `. ${note}` : ''}. Klicken zum Umstellen.`;
  return (
    <span ref={ref} className={`${a.wrap} ${busy ? a.busy : ''}`} style={{ width: size, height: size }} onClick={stop}>
      <button
        type="button"
        className={`${a.btn} ${a['lv_' + level]} ${override ? a.override : ''}`}
        style={{ width: size, height: size }}
        title={tip}
        aria-label={tip}
        aria-haspopup="listbox"
        aria-expanded={!!open}
        onClick={(e) => (stop(e), setOpen(open ? null : e.currentTarget.getBoundingClientRect()))}
      >
        {children}
      </button>
      {open && (
        <span className={a.pop} role="listbox" aria-label={`Freigabe für Lernende: ${title}`} style={{ left: open.left - 5, top: open.top - idx * (size + gap) - 5, gap, padding: 5 }}>
          {ORDER.map((l) => (
            <button
              key={l}
              type="button"
              role="option"
              aria-selected={l === level}
              className={`${a.btn} ${a['lv_' + l]} ${l === level ? a.cur : ''}`}
              style={{ width: size, height: size }}
              title={LEVEL_TEXT[l]}
              aria-label={LEVEL_TEXT[l]}
              onClick={(e) => {
                stop(e);
                setOpen(null);
                if (l !== level) onChange(l);
              }}
            >
              {children}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
