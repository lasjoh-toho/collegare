'use client';
/**
 * Seitenleiste für Auswahl und Klonstempel (Wunsch Jo, 27. Dezember 2026). Spezialwerkzeuge kommen in die Leiste,
 * nicht ins Menüband: dort stehen nur die Knöpfe, die das Werkzeug wählen.
 */
import { Ico } from '@/components/RibbonKit';
import { SEL_MODES, type SelMode, type SelOp, type SelScope } from '@/lib/layoutSelect';
import { Slider } from './Brushes';
import st from './layout.module.css';
import type { DrawStyle, Tool } from './types';

export const SEL_TOOL: Record<SelMode, Tool> = { rect: 'cutRect', ellipse: 'cutEllipse', lasso: 'lasso', path: 'cutPath', wand: 'wand', color: 'colorSel' };
export const selModeOf = (t: Tool): SelMode | null => (Object.keys(SEL_TOOL) as SelMode[]).find((k) => SEL_TOOL[k] === t) ?? null;

const L = '#3a3a38';
const A = '#1e8bcd';
/** eigene Zeichen im Stil der Colibre-Icons (gestrichelt = Auswahl) */
export const SEL_ICON: Record<SelMode | 'clone' | 'invert', string> = {
  rect: `<svg viewBox="0 0 24 24"><rect x="3.5" y="5.5" width="17" height="13" fill="none" stroke="${L}" stroke-dasharray="2.2 1.6"/></svg>`,
  ellipse: `<svg viewBox="0 0 24 24"><ellipse cx="12" cy="12" rx="8.5" ry="6.5" fill="none" stroke="${L}" stroke-dasharray="2.2 1.6"/></svg>`,
  lasso: `<svg viewBox="0 0 24 24"><path d="M6 15c-3-3-1-9 6-9s9 4 7 7-7 3-9 2" fill="none" stroke="${L}" stroke-dasharray="2.2 1.6"/><path d="M8 15c-2 1-2 3 0 4" fill="none" stroke="${L}"/></svg>`,
  path: `<svg viewBox="0 0 24 24"><path d="M4 18 7 6l7 4 6-4-2 12z" fill="none" stroke="${L}" stroke-dasharray="2.2 1.6"/><g fill="${A}"><rect x="2.5" y="16.5" width="3" height="3"/><rect x="5.5" y="4.5" width="3" height="3"/><rect x="12.5" y="8.5" width="3" height="3"/><rect x="18.5" y="4.5" width="3" height="3"/></g></svg>`,
  wand: `<svg viewBox="0 0 24 24"><path d="m4 20 11-11" stroke="${L}" stroke-width="2.2" stroke-linecap="round"/><path d="m13.5 10.5 1.5-1.5" stroke="#fff" stroke-width="1.2"/><path d="M17 3v3M17 9v3M13 7h3M18 7h3M20 4l-1.5 1.5M20 10l-1.5-1.5" stroke="${A}" stroke-linecap="round"/></svg>`,
  color: `<svg viewBox="0 0 24 24"><circle cx="7" cy="8" r="3" fill="${A}"/><circle cx="17" cy="7" r="2.2" fill="${A}"/><circle cx="12" cy="16" r="3.5" fill="${A}"/><circle cx="19.5" cy="17" r="1.7" fill="${A}"/><path d="M3 3h18v18H3z" fill="none" stroke="${L}" stroke-dasharray="2.2 1.6"/></svg>`,
  clone: `<svg viewBox="0 0 24 24"><path d="M9 3h6v4l-1.5 3h-3L9 7z" fill="${A}" stroke="#0b5d8f" stroke-linejoin="round"/><path d="M5 11h14v4H5z" fill="none" stroke="${L}"/><path d="M4 18h16" stroke="${L}" stroke-width="2"/><path d="M6 21h12" stroke="${L}" stroke-dasharray="2 1.5"/></svg>`,
  invert: `<svg viewBox="0 0 24 24"><path d="M3 4h18v16H3z" fill="${A}" fill-opacity=".35" stroke="${L}" stroke-dasharray="2.2 1.6"/><circle cx="12" cy="12" r="4.5" fill="#fff" stroke="${L}" stroke-dasharray="2.2 1.6"/></svg>`,
};

const OPS: { k: SelOp; label: string; hint: string }[] = [
  { k: 'new', label: 'Neu', hint: 'Jede Auswahl ersetzt die vorige' },
  { k: 'add', label: 'Hinzu', hint: 'Zur Auswahl hinzufügen (oder Umschalt beim Beginnen)' },
  { k: 'sub', label: 'Weg', hint: 'Von der Auswahl abziehen (oder Alt beim Beginnen)' },
  { k: 'and', label: 'Schnitt', hint: 'Nur was in beiden liegt (oder Umschalt+Alt beim Beginnen)' },
];
const SCOPES: { k: SelScope; label: string; hint: string }[] = [
  { k: 'frame', label: 'Element', hint: 'Nur das Bild oder die Form, wo die Auswahl beginnt; der Zauberstab sieht nur dieses Element' },
  { k: 'layer', label: 'Ebene', hint: 'Alles auf der aktiven Ebene; der Zauberstab sieht nur diese Ebene' },
  { k: 'all', label: 'Alle Ebenen', hint: 'Alles auf der Seite, was sichtbar und nicht gesperrt ist; der Zauberstab sieht die ganze Seite' },
];

type Cmd = 'cut' | 'copy' | 'delete' | 'crop' | 'clear' | 'invert';

export function SelectPanel({ tool, ds, setDs, setTool, region, cmd }: { tool: Tool; ds: DrawStyle; setDs: (p: Partial<DrawStyle>) => void; setTool: (t: Tool) => void; region: { where: string } | null; cmd: (c: Cmd) => void }) {
  const mode = selModeOf(tool) ?? 'rect';
  const op = ds.selOp ?? 'new';
  const scope = ds.selScope ?? 'all';
  return (
    <div className={st.brushes}>
      <div className={st.layersHead}>
        <b>Bereich auswählen</b>
      </div>
      <div className={st.selModes}>
        {SEL_MODES.map((m) => (
          <button key={m.k} type="button" className={m.k === mode ? st.sideTabOn : ''} title={m.hint} onClick={() => (setTool(SEL_TOOL[m.k]), setDs({ selMode: m.k }))}>
            <Ico n={SEL_ICON[m.k]} size={20} />
            <span>{m.label}</span>
          </button>
        ))}
      </div>
      <div className={st.layersHead}>
        <b>Verknüpfen</b>
      </div>
      <div className={st.colorTarget}>
        {OPS.map((o) => (
          <button key={o.k} type="button" className={o.k === op ? st.sideTabOn : ''} title={o.hint} onClick={() => setDs({ selOp: o.k })}>
            {o.label}
          </button>
        ))}
      </div>
      <div className={st.layersHead}>
        <b>Wirkt auf</b>
      </div>
      <div className={st.colorTarget}>
        {SCOPES.map((o) => (
          <button key={o.k} type="button" className={o.k === scope ? st.sideTabOn : ''} title={o.hint} onClick={() => setDs({ selScope: o.k })}>
            {o.label}
          </button>
        ))}
      </div>
      {(mode === 'wand' || mode === 'color') && (
        <div className={st.brushSet}>
          <Slider label="Toleranz" value={ds.selTol ?? 32} min={0} max={160} step={1} onChange={(v) => setDs({ selTol: v })} />
        </div>
      )}
      <div className={st.layersHead} style={{ marginTop: 6 }}>
        <b>{region ? `Ausgewählt: ${region.where}` : 'Noch nichts ausgewählt'}</b>
      </div>
      <div className={st.brushBtns} style={{ flexWrap: 'wrap' }}>
        <button type="button" disabled={!region} onClick={() => cmd('cut')} title="Teil herauslösen und verschieben (Strg+X)">
          Ausschneiden
        </button>
        <button type="button" disabled={!region} onClick={() => cmd('copy')} title="Teil als Kopie darüberlegen (Strg+C)">
          Kopieren
        </button>
        <button type="button" disabled={!region} onClick={() => cmd('delete')} title="Teil entfernen (Entf)">
          Löschen
        </button>
        <button type="button" disabled={!region} onClick={() => cmd('crop')} title="Nur den ausgewählten Teil behalten">
          Zuschneiden
        </button>
        <button type="button" disabled={!region} onClick={() => cmd('invert')} title="Alles andere auswählen (Strg+Umschalt+I)">
          Umkehren
        </button>
        <button type="button" disabled={!region} onClick={() => cmd('clear')} title="Auswahl aufheben (Esc)">
          Aufheben
        </button>
      </div>
    </div>
  );
}

export function ClonePanel({ ds, setDs, hasSource, armed, arm }: { ds: DrawStyle; setDs: (p: Partial<DrawStyle>) => void; hasSource: boolean; armed: boolean; arm: () => void }) {
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  return (
    <div className={st.brushes}>
      <div className={st.layersHead}>
        <b>Stempel</b>
      </div>
      <div className={st.brushSet}>
        <Slider label="Größe" value={ds.cloneW ?? 8} min={1} max={60} step={0.5} onChange={(v) => setDs({ cloneW: v })} fmt={(v) => `${String(v).replace('.', ',')} mm`} />
        <Slider label="Härte" value={ds.cloneHard ?? 0.5} min={0} max={1} step={0.05} onChange={(v) => setDs({ cloneHard: v })} fmt={pct} />
        <label className={st.brushCheck} title="Ausgerichtet: die Quelle hält den Abstand von Strich zu Strich. Sonst beginnt jeder Strich wieder an der gesetzten Quelle.">
          <input type="checkbox" checked={!ds.cloneFree} onChange={(e) => setDs({ cloneFree: !e.target.checked || undefined })} /> Ausgerichtet
        </label>
      </div>
      <div className={st.layersHead} style={{ marginTop: 6 }}>
        <b>{armed ? 'Klick ins Bild setzt die Quelle' : hasSource ? 'Quelle gesetzt, jetzt malen' : 'Noch keine Quelle'}</b>
      </div>
      <div className={st.brushBtns}>
        <button type="button" disabled={armed} onClick={arm} title="Der nächste Klick ins Bild setzt die Quelle; ebenso Alt+Klick, Strg+Klick oder Rechtsklick">
          Quelle neu setzen
        </button>
      </div>
    </div>
  );
}
