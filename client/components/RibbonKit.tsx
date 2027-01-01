'use client';
/**
 * Menüband-Bausteine (Knopf, Klappmenü, Eintrag, Gruppe, Zahlenfeld, Farbwahl) für eigene Editoren. Gleiche Maße und
 * Bedienung wie im Menüband des Arbeitsblatt-Editors; zuerst genutzt vom Layout-Editor (Wunsch Jo, 22. Dezember 2026:
 * „baut darauf auf, kann aber ähnliche Strukturen nutzen“). Farbe des Bandes über die CSS-Variable --rk.
 */
import { useEffect, useRef, useState } from 'react';
import { colibre } from '@/lib/colibre';
import { useGroupFold, type RibbonScroll } from '@/lib/ribbonFit';
import { ColorPanel } from './ColorEditor';
import st from './ribbonKit.module.css';

export const rk = st;

/** Icon: Colibre-Name oder eigenes SVG (beginnt mit „<svg“) */
export function Ico({ n, size = 24 }: { n: string; size?: number }) {
  return <span className={st.ico} style={{ width: size, height: size }} aria-hidden dangerouslySetInnerHTML={{ __html: n.startsWith('<svg') ? n : colibre(n) }} />;
}

export function RB({ icon, label, big, on, disabled, onClick, title, hideLabel }: { icon: string; label: string; big?: boolean; on?: boolean; disabled?: boolean; onClick: () => void; title?: string; hideLabel?: boolean }) {
  return (
    <button type="button" className={`${st.rb} ${big ? st.rbBig : ''} ${on ? st.rbOn : ''}`} disabled={disabled} onClick={onClick} title={title ?? label} aria-label={label} aria-pressed={on}>
      <Ico n={icon} size={big ? 24 : 16} />
      {!hideLabel && <span>{label}</span>}
    </button>
  );
}

export function Drop({ icon, label, value, big, disabled, title, children, wide }: { icon: string; label: string; value?: string; big?: boolean; disabled?: boolean; title?: string; children: React.ReactNode; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className={st.drop} ref={ref}>
      <button type="button" className={`${st.rb} ${big ? st.rbBig : ''} ${open ? st.rbOn : ''}`} disabled={disabled} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={title ?? (value ? `${label}: ${value}` : label)}>
        <Ico n={icon} size={big ? 24 : 16} />
        {big ? (
          <>
            <span className={st.dropLabel}>{label}</span>
            <em className={st.dropVal}>
              {value ?? ''}
              <span className={st.caret}> ▾</span>
            </em>
          </>
        ) : (
          <span className={st.dropLabel}>
            {label}
            {value !== undefined && <em className={st.dropVal}>{value}</em>}
            <span className={st.caret}>▾</span>
          </span>
        )}
      </button>
      {open && (
        <div className={`${st.menu} ${wide ? st.menuWide : ''}`} role="menu" onClick={(e) => (e.target as Element).closest('[data-close]') && setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

export function MI({ label, on, onClick, icon, hint, disabled, stay, style }: { label: string; on?: boolean; onClick: () => void; icon?: string; hint?: string; disabled?: boolean; stay?: boolean; style?: React.CSSProperties }) {
  return (
    <button type="button" role={on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={on} className={`${st.mi} ${on ? st.miOn : ''}`} disabled={disabled} onClick={onClick} data-close={stay ? undefined : ''}>
      <span className={st.miCheck}>{on ? '✓' : ''}</span>
      {icon && <Ico n={icon} size={16} />}
      <span style={style}>{label}</span>
      {hint && <small>{hint}</small>}
    </button>
  );
}
export const MH = ({ children }: { children: React.ReactNode }) => <div className={st.mh}>{children}</div>;

export function Group({ label, children }: { label: string; children: React.ReactNode }) {
  const fold = useGroupFold();
  return (
    <div className={st.group} data-group="" data-open={fold.open ? '' : undefined} ref={fold.ref}>
      <button type="button" className={st.groupFold} onClick={() => fold.setOpen(!fold.open)} aria-expanded={fold.open} title={label}>
        {label}
        <span className={st.caret}>▾</span>
      </button>
      <div className={st.groupBody}>{children}</div>
      <div className={st.groupLabel}>{label}</div>
    </div>
  );
}
export const Stack = ({ children }: { children: React.ReactNode }) => <div className={st.stack}>{children}</div>;

/** Zahlenfeld mit Einheit; übernimmt bei Enter oder beim Verlassen */
export function Num({ label, value, onChange, step = 1, min, max, unit, title, disabled, width }: { label: string; value: number | undefined; onChange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string; title?: string; disabled?: boolean; width?: number }) {
  const [txt, setTxt] = useState('');
  const [focus, setFocus] = useState(false);
  const shown = value === undefined || Number.isNaN(value) ? '' : String(Math.round(value * 100) / 100).replace('.', ',');
  const commit = () => {
    const v = parseFloat(txt.replace(',', '.'));
    if (Number.isFinite(v)) onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)));
  };
  return (
    <label className={st.num} title={title ?? label}>
      {label}
      <input
        value={focus ? txt : shown}
        disabled={disabled}
        style={width ? { width } : undefined}
        onFocus={() => (setTxt(shown), setFocus(true))}
        onBlur={() => (commit(), setFocus(false))}
        onChange={(e) => setTxt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (commit(), (e.target as HTMLInputElement).blur());
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const v = (parseFloat(txt.replace(',', '.')) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            const c = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, Math.round(v * 100) / 100));
            setTxt(String(c).replace('.', ','));
            onChange(c);
          }
        }}
      />
      {unit}
    </label>
  );
}

/** Farbwahl als Klappmenü: Farben des Schemas, Grundfarben, eigene Farbe, „keine“ */
export function ColorDrop({ icon, label, value, onChange, scheme, allowNone, big, disabled, gradient }: { icon: string; label: string; value: string | undefined; onChange: (c: string | undefined) => void; scheme: { key: string; css: string; label: string }[]; allowNone?: boolean; big?: boolean; disabled?: boolean; /** auch Verläufe anbieten (Füllungen) */ gradient?: boolean }) {
  const BASE = ['#000000', '#444444', '#888888', '#cccccc', '#ffffff', '#d62828', '#f77f00', '#fcbf49', '#2a9d8f', '#1d3557', '#0078bf', '#ff48b0', '#6a4c93', '#2d6a4f', '#8d6e63', '#e9dcc4'];
  const name = !value ? 'keine' : value.startsWith('grad:') ? 'Verlauf' : (scheme.find((x) => x.key === value)?.label ?? value);
  return (
    <Drop icon={icon} label={label} value={name} big={big} disabled={disabled}>
      <MH>Farben des Schemas</MH>
      <div className={st.colors}>
        {scheme.map((x) => (
          <button key={x.key} type="button" data-close="" title={x.label} className={value === x.key ? st.colorOn : ''} style={{ background: x.css }} onClick={() => onChange(x.key)} />
        ))}
        {allowNone && <button type="button" data-close="" title="keine" className={`${st.none} ${!value ? st.colorOn : ''}`} onClick={() => onChange(undefined)} />}
      </div>
      <MH>Grundfarben</MH>
      <div className={st.colors}>
        {BASE.map((c) => (
          <button key={c} type="button" data-close="" title={c} className={value === c ? st.colorOn : ''} style={{ background: c }} onClick={() => onChange(c)} />
        ))}
      </div>
      <MH>{gradient ? 'Eigene Farbe oder Verlauf' : 'Eigene Farbe'}</MH>
      <ColorPanel value={value} onChange={onChange} scheme={scheme} gradient={gradient} />
    </Drop>
  );
}

/**
 * Menüband einklappen (Wunsch Jo, 24. Dezember 2026: „flacher machen, oder ganz einklappbar“): Klick auf den aktiven
 * Reiter oder auf ⌃ klappt die Gruppen weg, ein Klick auf einen Reiter klappt sie wieder auf. Gilt für alle Editoren.
 */
export function useRibbonFold() {
  const [folded, setFolded] = useState(false);
  useEffect(() => setFolded(localStorage.getItem('cg-band-zu') === '1'), []);
  const set = (v: boolean) => {
    setFolded(v);
    try {
      localStorage.setItem('cg-band-zu', v ? '1' : '0');
    } catch {}
  };
  // eingeklappt bleibt eingeklappt, auch beim Reiterwechsel: die Gruppen erscheinen, solange die Maus auf den Reitern steht
  return { folded, set, pick: (active: boolean, go: () => void) => (active ? set(!folded) : go()) };
}
/**
 * Das farbige Band oben am Menüband klappt es ein und aus (Jo, 1. Januar 2027, in jedem Werkzeug gleich). Eingeklappt
 * bleiben nur die Reiter stehen; die Gruppen gleiten darüber auf, solange die Maus auf den Reitern oder den Gruppen steht.
 */
export function RibbonBand({ folded, set }: { folded: boolean; set: (v: boolean) => void }) {
  return (
    <button
      type="button"
      className={`${st.band} ${folded ? st.bandFolded : ''}`}
      onClick={() => set(!folded)}
      title={folded ? 'Menüband immer zeigen' : 'Menüband einklappen: es erscheint dann, wenn die Maus auf den Reitern steht'}
      aria-label={folded ? 'Menüband immer zeigen' : 'Menüband einklappen'}
      aria-expanded={!folded}
    />
  );
}
export function FoldBtn({ folded, set }: { folded: boolean; set: (v: boolean) => void }) {
  return (
    <button type="button" className={st.foldBtn} onClick={() => set(!folded)} title={folded ? 'Menüband aufklappen' : 'Menüband einklappen (auch: Klick auf den aktiven Reiter)'} aria-label={folded ? 'Menüband aufklappen' : 'Menüband einklappen'} aria-expanded={!folded}>
      {folded ? '⌄' : '⌃'}
    </button>
  );
}

/** Pfeile des seitlich verschiebbaren Menübands (lib/ribbonFit.ts); stehen im Gruppenbereich, werden nicht mitgeschoben */
export function RibbonArrows({ s }: { s: RibbonScroll }) {
  return (
    <>
      {s.left && (
        <button type="button" data-rib-arrow="" className={`${st.ribArrow} ${st.ribArrowL}`} onClick={() => s.go(-1)} title="Menüband nach links schieben" aria-label="Menüband nach links schieben">
          ‹
        </button>
      )}
      {s.right && (
        <button type="button" data-rib-arrow="" className={`${st.ribArrow} ${st.ribArrowR}`} onClick={() => s.go(1)} title="Weitere Knöpfe: Menüband nach rechts schieben (auch Mausrad)" aria-label="Menüband nach rechts schieben">
          ›
        </button>
      )}
    </>
  );
}
