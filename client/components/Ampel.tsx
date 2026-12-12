'use client';
/**
 * Ampel für eine Oberfläche des Projekts (Jo, 12. Dezember 2026): Grün = Lernende bearbeiten, Gelb = Lernende sehen
 * nur, Rot = für Lernende unsichtbar. Ein Klick auf ein Licht setzt die Farbe. Steht auf den Kacheln der
 * Projekt-Übersicht (nur Lehrkräfte) und im Fenster „Schritte für die Lernenden“.
 */
import { LEVEL_TEXT, type ToolLevel } from '@/lib/phases';
import a from './ampel.module.css';

const LIGHTS: [ToolLevel, string][] = [
  ['hidden', a.red],
  ['view', a.yellow],
  ['edit', a.green],
];

export function Ampel({ level, title, onChange, small, busy }: { level: ToolLevel; title: string; onChange: (l: ToolLevel) => void; small?: boolean; busy?: boolean }) {
  return (
    <span
      className={`${a.ampel} ${small ? a.small : ''} ${busy ? a.busy : ''}`}
      role="radiogroup"
      aria-label={`Freigabe für Lernende: ${title}`}
      title={`${title}: ${LEVEL_TEXT[level]}`}
      // die Ampel sitzt auf Kacheln, die selbst Links sind
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {LIGHTS.map(([l, cls]) => (
        <button
          key={l}
          type="button"
          role="radio"
          aria-checked={level === l}
          className={`${a.dot} ${cls} ${level === l ? a.on : ''}`}
          title={LEVEL_TEXT[l]}
          aria-label={LEVEL_TEXT[l]}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (l !== level) onChange(l);
          }}
        />
      ))}
    </span>
  );
}
