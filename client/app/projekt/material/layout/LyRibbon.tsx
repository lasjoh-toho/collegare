'use client';
/**
 * Menüband des Layout-Editors (Jo: „dazu brauche ich unbedingt mehr Reiter“): Datei, Start, Einfügen, Zeichnen,
 * Typografie, Rahmen, Anordnen, Bild, Seiten, Raster, Ansicht, Druck. Bausteine aus components/RibbonKit.
 */
import { Fragment, useMemo, useRef, useState } from 'react';
import { ColorDrop, Drop, RibbonBand, RibbonArrows, Group, MH, MI, Num, RB, Stack, rk, useRibbonFold } from '@/components/RibbonKit';
import { PALETTES } from '@/lib/blatt';
import { LY_FONTS, PAL_KEYS, PAL_LABEL, fontCss, gridLines, layersOf, type Frame, type LayoutDoc, type ImgFx, type PrintOrder, type Story } from '@/lib/layout';
import { FX_GROUPS, FX_LABEL } from '@/lib/layoutFx';
import type { Ed, Tab, Tool } from './types';
import { useRibbonFit } from '@/lib/ribbonFit';
import { ImportDrop } from '@/components/ImportDrop';
import { BRUSH_ICON } from '@/lib/brush';
import { SEL_ICON, SEL_TOOL, selModeOf } from './ImgTools';
import { CHART_LABEL, chartLabel, isEcKind, type OwnKind, type ChartSpec } from '@/lib/infographic';
import { SHAPE_CATS, SHAPE_INLINE, SHAPE_PRESETS, presetIcon } from '@/lib/layoutShapes';
import lst from './layout.module.css';
import { useFontLibrary } from '@/lib/fontLibrary';
const PRESET_ICONS = Object.fromEntries(SHAPE_PRESETS.map((x) => [x.id, presetIcon(x)]));
const PRESET_NAME = Object.fromEntries(SHAPE_PRESETS.map((x) => [x.id, x.name]));
/** kleiner Knopf einer Form aus der Galerie (ohne Beschriftung, Name beim Darüberfahren) */
function PresetBtn({ ed, id, close }: { ed: Ed; id: string; close?: boolean }) {
  const on = ed.tool === 'preset' && ed.preset === id;
  const b = <RB icon={PRESET_ICONS[id]} label={PRESET_NAME[id]} hideLabel on={on} onClick={() => (on ? ed.setTool('select') : ed.setPreset(id))} title={`${PRESET_NAME[id]}: aufziehen oder klicken; danach mit „Punkte bearbeiten“ als Bézier-Pfad anpassen`} />;
  return close ? <span data-close="">{b}</span> : b;
}

const STAR = '<svg viewBox="0 0 24 24"><path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z" fill="#fde68a" stroke="#d97706" stroke-width="1.2" stroke-linejoin="round"/></svg>';
const FLIPH = '<svg viewBox="0 0 24 24"><path d="M11 4v16H4z" fill="#1e8bcd"/><path d="M13 4v16h7z" fill="none" stroke="#1e8bcd" stroke-width="1.2"/><path d="M12 2v20" stroke="#666" stroke-dasharray="2 2"/></svg>';
const NODES_ICON = '<svg viewBox="0 0 24 24"><path d="M4 18C6 8 12 5 20 6" fill="none" stroke="#1e8bcd" stroke-width="1.6"/><path d="M7 4l5 9" stroke="#666" stroke-width="1"/><circle cx="7" cy="4" r="1.6" fill="#666"/><rect x="2.5" y="16.5" width="3" height="3" fill="#fff" stroke="#333"/><rect x="8.5" y="7.5" width="3" height="3" fill="#333"/><rect x="18.5" y="4.5" width="3" height="3" fill="#fff" stroke="#333"/></svg>';
const CORNER_ICON = '<svg viewBox="0 0 24 24"><path d="M3 20L12 5L21 20" fill="none" stroke="#1e8bcd" stroke-width="1.6"/><rect x="10.5" y="3.5" width="3" height="3" fill="#333"/></svg>';
const CURVE_ICON = '<svg viewBox="0 0 24 24"><path d="M3 20C5 6 19 6 21 20" fill="none" stroke="#1e8bcd" stroke-width="1.6"/><path d="M5 9.5h14" stroke="#666"/><circle cx="12" cy="9.5" r="1.8" fill="#333"/><circle cx="5" cy="9.5" r="1.2" fill="#666"/><circle cx="19" cy="9.5" r="1.2" fill="#666"/></svg>';
const BOOL_ICON = {
  union: '<svg viewBox="0 0 24 24"><path d="M9 3a6 6 0 0 1 5.6 3.8A6 6 0 1 1 6.8 14.6 6 6 0 0 1 9 3z" fill="#1e8bcd" stroke="#0b5d8f"/></svg>',
  subtract: '<svg viewBox="0 0 24 24"><path d="M9 3a6 6 0 0 1 5.6 3.8 6 6 0 0 0-7.8 7.8A6 6 0 0 1 9 3z" fill="#1e8bcd" stroke="#0b5d8f"/><circle cx="15" cy="15" r="6" fill="none" stroke="#888" stroke-dasharray="2 1.5"/></svg>',
  intersect: '<svg viewBox="0 0 24 24"><circle cx="9" cy="9" r="6" fill="none" stroke="#888" stroke-dasharray="2 1.5"/><circle cx="15" cy="15" r="6" fill="none" stroke="#888" stroke-dasharray="2 1.5"/><path d="M14.6 6.8a6 6 0 0 1-7.8 7.8 6 6 0 0 1 7.8-7.8z" fill="#1e8bcd" stroke="#0b5d8f"/></svg>',
  exclude: '<svg viewBox="0 0 24 24"><path d="M9 3a6 6 0 0 1 5.6 3.8 6 6 0 0 0-7.8 7.8A6 6 0 0 1 9 3zM14.6 6.8A6 6 0 1 1 6.8 14.6a6 6 0 0 0 7.8-7.8z" fill="#1e8bcd" stroke="#0b5d8f"/></svg>',
};
const ALLNODES_ICON = '<svg viewBox="0 0 24 24"><path d="M3 18C6 6 18 6 21 18Z" fill="none" stroke="#1e8bcd" stroke-width="1.4" stroke-dasharray="2.5 1.5"/><g fill="#1e8bcd"><rect x="1.6" y="16.6" width="2.8" height="2.8"/><rect x="19.6" y="16.6" width="2.8" height="2.8"/><rect x="10.6" y="7.1" width="2.8" height="2.8"/></g></svg>';
const WRAP_ICON = '<svg viewBox="0 0 24 24"><path d="M3 4h18M3 8h7M3 12h5M3 16h7M3 20h18M17 8h4M19 12h2M17 16h4" stroke="#3a3a38" stroke-width="1.4"/><path d="M14 6.5c3 0 4 2.5 4 5.5s-1 5.5-4 5.5-4-2.5-4-5.5 1-5.5 4-5.5z" fill="#1e8bcd"/></svg>';
const WRAP_LABEL: Record<string, string> = { frame: 'Rahmen', shape: 'Form', alpha: 'Transparenz', luma: 'Helligkeit' };
const JOIN_ICON = '<svg viewBox="0 0 24 24"><path d="M3 18C5 10 8 10 12 12" fill="none" stroke="#1e8bcd" stroke-width="1.6"/><path d="M12 12c4 2 7-2 9-8" fill="none" stroke="#e8a317" stroke-width="1.6"/><rect x="10.5" y="10.5" width="3" height="3" fill="#333"/></svg>';
const CUT_ICON = '<svg viewBox="0 0 24 24"><path d="M3 18C5 10 8 9 10.5 10.5M13.5 13c3 2 6-2 7.5-8" fill="none" stroke="#1e8bcd" stroke-width="1.6"/><path d="M9 16l6-8" stroke="#e11d48" stroke-width="1.4" stroke-dasharray="2 1.4"/></svg>';
const STROKE_ICON = '<svg viewBox="0 0 24 24"><path d="M4 18C7 6 17 6 20 18" fill="none" stroke="#bfdbfe" stroke-width="6" stroke-linecap="round"/><path d="M4 18C7 6 17 6 20 18" fill="none" stroke="#1e8bcd" stroke-width="1"/><g fill="#fff" stroke="#333"><rect x="2.5" y="17" width="2.6" height="2.6"/><rect x="18.9" y="17" width="2.6" height="2.6"/><rect x="10.7" y="5.5" width="2.6" height="2.6"/></g></svg>';
const COMBINE_ICON = '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" fill="#1e8bcd" stroke="#0b5d8f"/><circle cx="12" cy="12" r="4.5" fill="#fff" stroke="#0b5d8f"/></svg>';
const SPLIT_ICON = '<svg viewBox="0 0 24 24"><rect x="2" y="5" width="9" height="14" rx="1.5" fill="#1e8bcd" stroke="#0b5d8f"/><rect x="13" y="5" width="9" height="14" rx="1.5" fill="#e8a317" stroke="#a16207"/></svg>';
const EXTRACT_ICON = '<svg viewBox="0 0 24 24"><path d="M3 20C5 10 10 7 14 7" fill="none" stroke="#bbb" stroke-width="1.4"/><path d="M10 13C12 6 17 4 21 4" fill="none" stroke="#1e8bcd" stroke-width="1.6"/><rect x="8.6" y="11.6" width="2.8" height="2.8" fill="#1e8bcd"/><rect x="19.6" y="2.6" width="2.8" height="2.8" fill="#1e8bcd"/><path d="M4 22h8M12 22l-2-2M12 22l-2 2" stroke="#333"/></svg>';
const DELNODE_ICON = '<svg viewBox="0 0 24 24"><path d="M3 18C7 8 15 8 21 18" fill="none" stroke="#1e8bcd" stroke-width="1.6"/><rect x="10" y="8.5" width="4" height="4" fill="#fff" stroke="#333"/><path d="M15 2l6 6M21 2l-6 6" stroke="#e11d48" stroke-width="1.8"/></svg>';
const FLIPV = '<svg viewBox="0 0 24 24"><path d="M4 11h16L20 4z" fill="#1e8bcd"/><path d="M4 13h16L20 20z" fill="none" stroke="#1e8bcd" stroke-width="1.2"/><path d="M2 12h20" stroke="#666" stroke-dasharray="2 2"/></svg>';
const MULT = '<svg viewBox="0 0 24 24"><circle cx="9" cy="10" r="6" fill="#ff48b0" fill-opacity=".8"/><circle cx="15" cy="14" r="6" fill="#0078bf" fill-opacity=".8" style="mix-blend-mode:multiply"/></svg>';
const SLIDERS = '<svg viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1.6" stroke-linecap="round"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2" fill="#2f7fd0" stroke="#2f7fd0"/><circle cx="10" cy="12" r="2" fill="#e0245e" stroke="#e0245e"/><circle cx="18" cy="18" r="2" fill="#18a058" stroke="#18a058"/></svg>';
const VECTOR = '<svg viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1.5"><path d="M4 19 C6 8, 14 4, 20 5"/><path d="M4 19 L10 13M20 5 L14 4.2" stroke-dasharray="1.5 1.5"/><rect x="2.5" y="17.5" width="3" height="3" fill="#fff"/><rect x="18.5" y="3.5" width="3" height="3" fill="#fff"/><circle cx="10" cy="13" r="1.6" fill="#2f7fd0" stroke="none"/><circle cx="14" cy="4.2" r="1.6" fill="#2f7fd0" stroke="none"/></svg>';
const FILTER = '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2" fill="#fff" stroke="#666"/><g fill="#333">' + Array.from({ length: 30 }, (_, i) => `<circle cx="${5 + (i % 6) * 3}" cy="${7 + Math.floor(i / 6) * 2.8}" r="${0.25 + ((i % 6) / 6) * 1.1}"/>`).join('') + '</g></svg>';
const CUTOUT = '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="#666" stroke-dasharray="2 1.5"/><path d="M8 18c0-4 1-7 4-9 3 2 4 5 4 9z" fill="#1e8bcd"/><circle cx="12" cy="7.5" r="2.2" fill="#1e8bcd"/></svg>';
const FOLIO = 'insertpagenumberfield';
const PRINT_ICON: Record<PrintOrder, string> = { single: 'showsinglepage', zine: 'pagesetup', booklet: 'showtwopages', tiles: 'gridvisible' };
const PRINT_LABEL: Record<PrintOrder, [string, string]> = {
  single: ['Einzelseiten', 'jede Seite auf ein Blatt ihrer Größe'],
  zine: ['Mini-Zine', 'acht A7-Seiten auf A4 quer, oben kopfüber, Schnitt in der Mitte'],
  booklet: ['Broschüre', 'Bögen in Heftreihenfolge, beidseitig (kurze Kante) drucken, falten, heften'],
  tiles: ['Poster in Kacheln', 'auf A4 oder A3 mit Überlappung zum Zusammenkleben'],
};
const SW = [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12];
const de = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

export function LyRibbon({ ed }: { ed: Ed }) {
  const { doc, sel, tab, setTab } = ed;
  const groupsRef = useRef<HTMLDivElement>(null);
  const scroll = useRibbonFit(groupsRef);
  const fold = useRibbonFold();
  const pick = (k: Tab) => fold.pick(tab === k, () => setTab(k));
  const f0 = sel[0] as Frame | undefined;
  const imgF = sel.find((f) => f.type === 'image');
  const textF = sel.find((f) => f.type === 'text');
  const shapeF = sel.find((f) => f.type === 'shape');
  const chartF = sel.find((f) => f.type === 'chart');
  const scheme = PAL_KEYS.map((k) => ({ key: k, css: doc.palette[k], label: PAL_LABEL[k] }));
  const keep = (e: React.MouseEvent) => (e.target as Element).closest('button') && e.preventDefault();
  const tabs: [Tab, string][] = [
    ['start', 'Start'],
    ['insert', 'Einfügen'],
    ['pages', 'Entwurf'],
    ['draw', 'Zeichnen'],
    ['frame', 'Rahmen'],
    ['arrange', 'Anordnen'],
    ['view', 'Ansicht'],
    ['print', 'Druck'],
    ...(ed.red && (ed.red.team || ed.red.teacher) ? ([['red', 'Redaktion']] as [Tab, string][]) : []),
  ];
  return (
    <div className={`${rk.ribbon} ${fold.folded ? rk.folded : ''}`} onMouseDown={keep}>
      <RibbonBand folded={fold.folded} set={fold.set} />
      <div className={rk.tabs} role="tablist">
        <button role="tab" aria-selected={tab === 'file'} className={`${rk.tab} ${rk.tabFile} ${tab === 'file' ? rk.tabOn : ''}`} onClick={() => pick('file')}>
          Datei
        </button>
        {tabs.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`${rk.tab} ${tab === k ? rk.tabOn : ''}`} onClick={() => pick(k)}>
            {l}
          </button>
        ))}
        {(imgF || textF || shapeF || chartF || tab === 'image' || tab === 'shape') && (
          <span className={rk.ctxWrap}>
            {textF && (
              <button className={`${rk.tab} ${rk.tabCtx} ${tab === 'textframe' ? rk.tabOn : ''}`} onClick={() => pick('textframe')} title="Spalten, Abstände und Verkettung des gewählten Textrahmens">
                Textrahmen
              </button>
            )}
            {(imgF || tab === 'image') && (
              <button className={`${rk.tab} ${rk.tabCtx} ${tab === 'image' ? rk.tabOn : ''}`} onClick={() => pick('image')} title="Bild, Filter und Freistellen">
                Bild
              </button>
            )}
            {chartF && (
              <button className={`${rk.tab} ${rk.tabCtx} ${tab === 'chart' ? rk.tabOn : ''}`} onClick={() => pick('chart')} title="Art und Darstellung der Infografik; die Tabelle steht in der Seitenleiste">
                Infografik
              </button>
            )}
            {(shapeF || tab === 'shape') && (
              <button className={`${rk.tab} ${rk.tabCtx} ${tab === 'shape' ? rk.tabOn : ''}`} onClick={() => pick('shape')} title="Formen, Kontur und Füllung">
                Form
              </button>
            )}
          </span>
        )}
      </div>
      <div className={rk.groups} ref={groupsRef}>
        <RibbonArrows s={scroll} />
        {tab === 'file' && <FileTab ed={ed} />}
        {tab === 'start' && <StartTab ed={ed} scheme={scheme} />}
        {tab === 'insert' && <InsertTab ed={ed} />}
        {tab === 'draw' && <DrawTab ed={ed} scheme={scheme} />}
        {tab === 'shape' && <ShapeTab ed={ed} scheme={scheme} />}
        {tab === 'chart' && <ChartTab ed={ed} f={chartF} />}
        {tab === 'frame' && <FrameTab ed={ed} scheme={scheme} f={f0} />}
        {tab === 'textframe' && <TextFrameTab ed={ed} f={textF} />}
        {tab === 'arrange' && <ArrangeTab ed={ed} />}
        {tab === 'image' && <ImageTab ed={ed} f={imgF} scheme={scheme} />}
        {tab === 'pages' && <PagesTab ed={ed} scheme={scheme} />}
        {tab === 'view' && <ViewTab ed={ed} />}
        {tab === 'print' && <PrintTab ed={ed} />}
        {tab === 'red' && ed.red && <RedTab ed={ed} r={ed.red} />}
      </div>
    </div>
  );
}

type Scheme = { key: string; css: string; label: string }[];

function FileTab({ ed }: { ed: Ed }) {
  const inp = useRef<HTMLInputElement>(null);
  return (
    <>
      <Group label="Drucken">
        <RB big icon="print" label="Drucken …" onClick={ed.print} title="Drucken; Seitenfolge unter „Druck“" />
      </Group>
      <Group label="Exportieren">
        <RB big icon="exportdirecttopdf" label="PDF" onClick={ed.print} title="Im Druckfenster „Als PDF speichern“ wählen" />
        <Drop big icon={SVG_ICON} label="SVG" title="Aktuelle Seite als SVG-Datei, z. B. für Inkscape oder den Schneideplotter">
          <MH>Aktuelle Seite als SVG</MH>
          <MI icon="text" label="Text bleibt Text" hint="Lässt sich weiter bearbeiten; die Schriften müssen auf dem anderen Gerät vorhanden sein" onClick={() => ed.exportSvg(false)} />
          <MI icon={OUTLINE_ICON} label="Text als Formen" hint="Sieht überall gleich aus (Plotter, Laser, Druckerei); Text ist dann nicht mehr als Text bearbeitbar" onClick={() => ed.exportSvg(true)} />
          {ed.sel.length > 0 && (
            <>
              <MH>Nur die Auswahl</MH>
              <MI icon={GROUP_ICON} label="Auswahl als SVG" hint="Nur die gewählten Rahmen oder die gewählte Gruppe, ohne Papier, zugeschnitten auf die Teile" onClick={() => ed.exportSvg(false, true)} />
              <MI icon={OUTLINE_ICON} label="Auswahl, Text als Formen" hint="Wie oben, Text wird zu Buchstabenformen" onClick={() => ed.exportSvg(true, true)} />
            </>
          )}
        </Drop>
      </Group>
      <Group label="Importieren">
        <RB big icon={SVG_ICON} label="SVG öffnen" onClick={ed.importSvg} title="SVG-Datei als bearbeitbare Formen auf die aktuelle Seite; Text wird zu Buchstabenformen, wenn die Schrift bekannt ist" />
      </Group>
      <Group label="Weitergeben">
        <RB big icon="exportto" label="Layout-Datei" onClick={ed.exportJson} title="Layout als Datei speichern (z. B. für einen anderen Server)" />
        <RB big icon="open" label="Layout-Datei öffnen" onClick={() => inp.current?.click()} title="Layout-Datei laden; ersetzt den Inhalt (Rückgängig möglich)" />
        <input ref={inp} type="file" accept=".json,application/json" hidden onChange={(e) => (e.target.files?.[0] && ed.importJson(e.target.files[0]), (e.target.value = ''))} />
      </Group>
    </>
  );
}

/** Bereich auswählen: wählt die zuletzt benutzte Art; die Arten stehen in der Seitenleiste */
function SelBtn({ ed }: { ed: Ed }) {
  const m = ed.drawStyle.selMode ?? 'rect';
  const on = !!selModeOf(ed.tool);
  const cur = selModeOf(ed.tool) ?? m;
  return <RB big icon={SEL_ICON[cur]} label="Bereich" on={on} onClick={() => ed.setTool(on ? 'select' : SEL_TOOL[m])} title="Teil von Bildern, Formen und Strichen auswählen: Rechteck, Ellipse, Lasso, Pfad, Zauberstab oder Farbbereich, für ein Element, eine Ebene oder alle (Seitenleiste)" />;
}

function ToolBtn({ ed, t, icon, label, big, title }: { ed: Ed; t: Tool; icon: string; label: string; big?: boolean; title?: string }) {
  return <RB big={big} icon={icon} label={label} on={ed.tool === t} onClick={() => ed.setTool(ed.tool === t ? 'select' : t)} title={title} />;
}

function FontDrop({ ed, value, onPick, label = 'Schrift', big }: { ed: Ed; value?: string; onPick: (css: string) => void; label?: string; big?: boolean }) {
  const lib = useFontLibrary(ed.doc);
  return (
    <Drop big={big} icon="charfontname" label={label} value={lib.all.find((f) => f.css === value)?.label ?? value ?? 'Inter'} wide>
      {lib.groups.map((g) => (
        <div key={g}>
          <MH>{g}</MH>
          {lib.list.filter((f) => f.group === g).map((f) => (
            <MI key={f.css} label={f.label} on={value === f.css} onClick={() => onPick(f.css)} style={{ fontFamily: fontCss(f.css), fontSize: 15 }} />
          ))}
        </div>
      ))}
      <MI icon="fontdialog" label="Schriften verwalten …" hint="Eigene Schriften hinzufügen, in Gruppen einsortieren, ausblenden" onClick={ed.openFonts} />
    </Drop>
  );
}

const PARA: [string, string, string | undefined, string][] = [
  ['Fließtext', 'p', undefined, 'textbodyparastyle'],
  ['Überschrift 1', 'h1', undefined, 'heading1parastyle'],
  ['Überschrift 2', 'h2', undefined, 'heading2parastyle'],
  ['Überschrift 3', 'h3', undefined, 'heading2parastyle'],
  ['Dachzeile', 'p', 'ly-kicker', 'titleparastyle'],
  ['Vorspann', 'p', 'ly-lead', 'textbodyparastyle'],
  ['Herausgestellt', 'p', 'ly-pull', 'quoteparastyle'],
  ['Zitat', 'blockquote', undefined, 'quoteparastyle'],
  ['Klein (Bildunterschrift)', 'p', 'ly-small', 'insertcaptiondialog'],
];

/** Absatzformate, die im Dokument vorkommen (in der Reihenfolge von PARA); ohne Treffer die üblichen drei */
function usedFormats(d: LayoutDoc) {
  const html = Object.values(d.stories)
    .map((x) => x.html)
    .join('');
  const found = PARA.filter(([, tag, cls]) => {
    if (cls) return new RegExp(`<${tag}[^>]*class="[^"]*\\b${cls}\\b`).test(html);
    if (tag === 'p') return /<p(?![^>]*class="[^"]*ly-)[\s>]/.test(html);
    return new RegExp(`<${tag}[\\s>]`).test(html);
  });
  return found.length > 1 ? found : PARA.slice(0, 3);
}

function StartTab({ ed, scheme }: { ed: Ed; scheme: Scheme }) {
  const s = ed.story;
  const has = ed.sel.length > 0;
  const used = useMemo(() => usedFormats(ed.doc), [ed.doc]);
  return (
    <>
      <Group label="Formate">
        <Stack>
          <div className={lst.fmtUsed} title={ed.editing ? 'Format für die markierten Absätze' : 'Erst in einen Textrahmen doppelklicken'}>
            {used.slice(0, 6).map(([l, tag, cls]) => (
              <button key={l} type="button" className={lst.fmtChip} disabled={!ed.editing} onClick={() => ed.blockClass(tag, cls)} title={`${l} (im Dokument benutzt)`}>
                {l.replace(' (Bildunterschrift)', '')}
              </button>
            ))}
          </div>
          <Drop icon="editstyle" label="Alle Formate" value="" disabled={!ed.editing} title={ed.editing ? 'Alle Absatzformate' : 'Erst in einen Textrahmen doppelklicken'}>
            {PARA.map(([l, tag, cls, i]) => (
              <MI key={l} icon={i} label={l} on={used.some((u) => u[0] === l)} onClick={() => ed.blockClass(tag, cls)} />
            ))}
          </Drop>
        </Stack>
      </Group>
      <Group label="Rückgängig">
        <Stack>
          <RB icon="undo" label="Rückgängig" onClick={ed.undo} disabled={!ed.canUndo} title="Rückgängig (Strg+Z)" />
          <RB icon="redo" label="Wiederholen" onClick={ed.redo} disabled={!ed.canRedo} title="Wiederholen (Strg+Umschalt+Z)" />
        </Stack>
      </Group>
      <Group label="Zwischenablage">
        <RB big icon="paste" label="Einfügen" onClick={ed.paste} title="Kopierte Rahmen einfügen (Strg+V); Bilder aus der Zwischenablage mit Strg+V" />
        <Stack>
          <RB icon="cut" label="Ausschneiden" onClick={ed.cut} disabled={!has} />
          <RB icon="copy" label="Kopieren" onClick={ed.copy} disabled={!has} />
          <RB icon="duplicatepage" label="Duplizieren" onClick={ed.duplicate} disabled={!has} title="Strg+D" />
        </Stack>
        <RB big icon="delete" label="Löschen" onClick={ed.remove} disabled={!has} title="Gewählte Rahmen löschen (Entf)" />
      </Group>
      <Group label="Schrift">
        <FontDrop ed={ed} value={s?.font} onPick={(c) => (ed.editing ? ed.styleSel({ fontFamily: fontCss(c) }) : ed.setStory({ font: c }))} big />
        <Stack>
          <div style={{ display: 'flex' }}>
            <RB icon="bold" label="Fett" hideLabel onClick={() => (ed.editing ? ed.exec('bold') : ed.setStory({ weight: s?.weight === 700 ? 400 : 700 }))} on={!ed.editing && s?.weight === 700} disabled={!s} />
            <RB icon="italic" label="Kursiv" hideLabel onClick={() => (ed.editing ? ed.exec('italic') : ed.setStory({ italic: !s?.italic }))} on={!ed.editing && !!s?.italic} disabled={!s} />
            <RB icon="underline" label="Unterstrichen" hideLabel onClick={() => ed.exec('underline')} disabled={!ed.editing} />
            <RB icon="superscript" label="Hochgestellt" hideLabel onClick={() => ed.exec('superscript')} disabled={!ed.editing} />
          </div>
          <SizeDrop ed={ed} />
          <ColorDrop icon="backgroundcolor" label="Farbe" value={s?.color} scheme={scheme} onChange={(c) => (ed.editing ? ed.exec('foreColor', scheme.find((x) => x.key === c)?.css ?? c ?? '#000') : ed.setStory({ color: c }))} disabled={!s} />
        </Stack>
        <RB big icon="fontdialog" label="Typografie" on={ed.typeOpen} onClick={ed.openType} title="Schriften, Abstände, Satz und Absatz in der Seitenleiste" />
      </Group>
      <Group label="Absatz">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, auto)' }}>
          {(
            [
              ['left', 'leftpara', 'Linksbündig'],
              ['center', 'centerpara', 'Zentriert'],
              ['right', 'rightpara', 'Rechtsbündig'],
              ['justify', 'justifypara', 'Blocksatz'],
            ] as const
          ).map(([a, i, l]) => (
            <RB key={a} icon={i} label={l} hideLabel on={s?.align === a} disabled={!s} onClick={() => ed.setStory({ align: a })} />
          ))}
          <RB icon="defaultbullet" label="Aufzählung" hideLabel onClick={() => ed.exec('insertUnorderedList')} disabled={!ed.editing} />
          <RB icon="defaultnumbering" label="Nummerierung" hideLabel onClick={() => ed.exec('insertOrderedList')} disabled={!ed.editing} />
          <RB icon="resetattributes" label="Format löschen" hideLabel onClick={() => ed.exec('removeFormat')} disabled={!ed.editing} />
        </div>
      </Group>
      <Group label="Werkzeug">
        <ToolBtn ed={ed} big t="select" icon="selectobject" label="Auswahl" />
        <ToolBtn ed={ed} big t="text" icon="text" label="Text" title="Klick in eine Spalte: Textrahmen in Spaltenbreite; Ziehen: beliebig groß" />
      </Group>
    </>
  );
}

function SizeDrop({ ed }: { ed: Ed }) {
  const s = ed.story;
  const sizes = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72, 96, 120, 160, 200];
  return (
    <Drop icon="grow" label="Grad" value={s ? `${de(s.size)} pt` : ''} disabled={!s} title={ed.editing ? 'Grad der Markierung (sonst des ganzen Textes)' : 'Grad des ganzen Textes'}>
      <MH>{ed.editing ? 'Markierung' : 'Ganzer Text'}</MH>
      {sizes.map((n) => (
        <MI key={n} label={`${n} pt`} on={!ed.editing && s?.size === n} onClick={() => (ed.editing ? ed.styleSel({ fontSize: `${n}pt` }) : ed.setStory({ size: n }))} />
      ))}
    </Drop>
  );
}

const SHAPES_ICON =
  '<svg viewBox="0 0 24 24"><rect x="2.5" y="10.5" width="9" height="9" rx="1" fill="#fafafa" stroke="#3a3a38"/><circle cx="16" cy="8" r="5" fill="#83beec" stroke="#1e8bcd"/><path d="M15.5 13.5l5 8h-10z" fill="#f8db8f" stroke="#ed8733" stroke-linejoin="round"/></svg>';

const LAYERS_ICON =
  '<svg viewBox="0 0 24 24"><path d="M12 13.5l9-4.5-9-4.5-9 4.5z" fill="#83beec" stroke="#1e8bcd" stroke-linejoin="round"/><path d="M3 13l9 4.5 9-4.5" fill="none" stroke="#3a3a38" stroke-linejoin="round"/><path d="M3 17l9 4.5 9-4.5" fill="none" stroke="#3a3a38" stroke-linejoin="round"/></svg>';

const SHAPE_TOOLS: { t: Tool; icon: string; label: string }[] = [
  { t: 'line', icon: 'line', label: 'Linie' },
  { t: 'arrow', icon: 'linearrowend', label: 'Pfeil' },
  { t: 'rect', icon: 'rect', label: 'Rechteck' },
  { t: 'ellipse', icon: 'ellipse', label: 'Ellipse' },
  { t: 'triangle', icon: 'basicshapes_isosceles_triangle', label: 'Dreieck' },
  { t: 'star', icon: STAR, label: 'Stern' },
];

/** Textfluss als ein Klappmenü statt einzelner Knöpfe (Wunsch Jo: „Verketten“ und „Über alle Seiten“ waren unverständlich) */
function FlowDrop({ ed, f }: { ed: Ed; f?: Frame }) {
  const text = f ?? ed.sel.find((x) => x.type === 'text');
  const s = text?.story ? ed.doc.stories[text.story] : null;
  const idx = s && text ? s.frames.indexOf(text.id) : -1;
  const val = s && s.frames.length > 1 ? `Rahmen ${idx + 1} von ${s.frames.length}${ed.flow?.over[s.id] ? ' · Übersatz' : ''}` : s && ed.flow?.over[s.id] ? 'Übersatz' : undefined;
  return (
    <Drop big icon="chainframes" label="Textfluss" value={val} wide title="Wie ein langer Text von Rahmen zu Rahmen weiterläuft">
      <MH>Text fortsetzen</MH>
      <MI icon="chainframes" label="In weiterem Rahmen fortsetzen" hint={text ? 'Danach den Rahmen anklicken, in dem der Text weiterlaufen soll' : 'Erst einen Textrahmen wählen'} disabled={!text} onClick={ed.startLink} />
      <MI icon="unhainframes" label="Hier trennen" hint="Der Text endet im Rahmen davor; dieser Rahmen wird leer" disabled={idx <= 0} onClick={ed.unlink} />
      <MH>Ganzes Heft</MH>
      <MI icon="insertpage" label="Durch alle Seiten laufen lassen" hint="Ein Textrahmen je Seite im Satzspiegel, alle verbunden: ein Text füllt Seite für Seite" onClick={ed.linkAllPages} />
    </Drop>
  );
}

/**
 * Reiter Redaktion (Wunsch Jo, 24. Dezember 2026): alles Gemeinsame an einer Stelle wie „Überprüfen“ in Word.
 * Gruppen sehen ihn ohne Einteilung und ohne „Wieder öffnen“.
 */
function RedTab({ ed, r }: { ed: Ed; r: import('./types').RedInfo }) {
  const red = r.role === 'redaktion';
  const mine = r.sections.filter((x) => x.mine);
  const range = (x: { first: number; last: number }) => (x.first === x.last ? `S. ${x.first + 1}` : `S. ${x.first + 1}–${x.last + 1}`);
  const state = (x: { done: boolean; over: boolean }) => (x.done ? 'fertig ✓' : x.over ? 'Text passt nicht' : 'in Arbeit');
  const FILTER: Record<import('./types').NoteFilter, string> = { all: 'Alle Notizen', open: 'Nur offene', mine: 'Nur meine' };
  return (
    <>
      {red && (
        <Group label="Einteilung">
          {ed.canTeam && <RB big icon={TEAM_ICON} label="Gemeinsam" on={r.team} onClick={ed.openTeam} title="Redaktion festlegen und jeder Gruppe einen Abschnitt mit fester Seitenzahl geben" />}
          {r.team && (
            <Drop big icon="showsinglepage" label="Abschnitte" value={`${r.sections.filter((x) => x.done).length} von ${r.sections.length} fertig`} wide title="Alle Abschnitte mit Seiten und Stand; Klick springt hin">
              <MH>Abschnitte</MH>
              {r.sections.map((x) => (
                <MI key={x.id} icon={x.done ? 'checkbox' : 'showsinglepage'} label={`${x.title} · ${range(x)}`} hint={state(x)} onClick={() => r.gotoPage(x.first)} />
              ))}
            </Drop>
          )}
        </Group>
      )}
      <Group label="Notizen">
        {ed.toggleNote && <RB big icon={NOTE_ICON} label="Neue Notiz" on={ed.noteMode} onClick={ed.toggleNote} title="Danach auf die Stelle klicken. Geht auch auf Seiten anderer Gruppen; ändern und löschen kann man nur eigene Notizen" />}
        <Stack>
          <RB icon="moveup" label="Vorige" onClick={() => r.gotoNote(-1)} disabled={!r.notesOpen && !r.notesDone} title="Zur vorigen Notiz" />
          <RB icon="movedown" label="Nächste" onClick={() => r.gotoNote(1)} disabled={!r.notesOpen && !r.notesDone} title="Zur nächsten Notiz" />
        </Stack>
        <Drop icon="insertannotation" label={FILTER[r.noteFilter]} value={`${r.notesOpen} offen, ${r.notesDone} erledigt`} title="Welche Notizen auf den Seiten zu sehen sind">
          {(Object.keys(FILTER) as import('./types').NoteFilter[]).map((k) => (
            <MI key={k} label={FILTER[k]} on={r.noteFilter === k} onClick={() => r.setNoteFilter(k)} />
          ))}
        </Drop>
      </Group>
      {r.team && (red ? r.sections.length > 0 : mine.length > 0) && (
        <Group label="Abschnitt">
          {(red ? [] : mine).map((x) =>
            x.done ? (
              <RB key={x.id} big icon="checkbox" label="Fertig gemeldet" on disabled onClick={() => {}} title={`${x.title} ist gesperrt; wieder öffnen kann die Redaktion`} />
            ) : (
              <RB key={x.id} big icon="checkbox" label={mine.length > 1 ? `${x.title} fertig` : 'Fertig melden'} onClick={() => r.setDone(x.id, true)} title={`${x.title} (${range(x)}) fertig melden; danach ist er gesperrt`} />
            ),
          )}
          {red && (
            <Drop big icon="protect" label="Wieder öffnen" value={`${r.sections.filter((x) => x.done).length} fertig`} title="Einen fertig gemeldeten Abschnitt wieder zur Bearbeitung freigeben">
              <MH>Fertig gemeldet</MH>
              {r.sections.filter((x) => x.done).length === 0 && <MI label="Noch kein Abschnitt fertig" disabled onClick={() => {}} />}
              {r.sections
                .filter((x) => x.done)
                .map((x) => (
                  <MI key={x.id} icon="protect" label={x.title} hint={range(x)} onClick={() => r.setDone(x.id, false)} />
                ))}
              <MH>Fertig melden</MH>
              {r.sections
                .filter((x) => !x.done)
                .map((x) => (
                  <MI key={x.id} icon="checkbox" label={x.title} hint={range(x)} onClick={() => r.setDone(x.id, true)} />
                ))}
            </Drop>
          )}
        </Group>
      )}
      <Group label="Wer arbeitet wo">
        <Drop big icon="trackchanges" label="Gerade dabei" value={r.locks.length ? `${r.locks.length} ${r.locks.length === 1 ? 'Person' : 'Personen'}` : 'niemand sonst'} title="Wer gerade welche Seite bearbeitet; Klick springt hin">
          <MH>Bearbeiten gerade</MH>
          {r.locks.length === 0 && <MI label="Gerade bearbeitet niemand sonst eine Seite" disabled onClick={() => {}} />}
          {r.locks.map((l, k) => (
            <MI key={k} label={l.name} hint={`Seite ${l.pi + 1}`} onClick={() => r.gotoPage(l.pi)} />
          ))}
        </Drop>
      </Group>
    </>
  );
}

function InsertTab({ ed }: { ed: Ed }) {
  return (
    <>
      <Group label="Text">
        <ToolBtn ed={ed} big t="text" icon="text" label="Textrahmen" title="Klick in eine Spalte oder Rahmen aufziehen" />
        <FlowDrop ed={ed} />
      </Group>
      <Group label="Illustrationen">
        <RB big icon="insertgraphic" label="Bild" onClick={() => ed.setTab('image')} title="Zeigt den Reiter Bild: vom Gerät einfügen oder leeren Rahmen aufziehen, dazu die Bildoptionen" />
        <RB big icon={SHAPES_ICON} label="Formen" onClick={() => ed.setTab('shape')} title="Zeigt den Reiter Form: alle Formen, Kontur und Füllung" />
        <RB big icon="insertobjectchart" label="Diagramm" onClick={ed.addChart} title="Diagramm aus einer Tabelle: Säulen, Balken, Linie, Kreis, Ring, Piktogramm, Kennzahlen. Zahlen in der Seitenleiste eintippen oder aus einer Tabellenkalkulation einfügen" />
        <RB big icon="freeline" label="Zeichnen" onClick={() => (ed.setTab('draw'), ed.setTool('pencil'))} title="Stift, Füller, Pinsel, Textmarker und Radierer" />
      </Group>
      <Group label="Text-Objekte">
        <RB big icon="fontworkgalleryfloater" label="WordArt" onClick={() => ed.openPw('wordart')} title="Schmuckschrift für Titel und Plakate; Doppelklick auf das Bild öffnet sie wieder" />
        <RB big icon="insertmath" label="Formel" onClick={() => ed.openPw('formula')} title="Formel-Editor (auch Chemie); Doppelklick öffnet die Formel wieder" />
        <RB big icon={INFO_ICON} label="Infografik" onClick={() => ed.openInfo()} title="Fenster Infografik: Schritte, Zeitachse, Kennzahlen, Piktogramm, Vergleich, Diagramm, einzeln oder als ganze Infografik mit Stilvorlage" />
      </Group>
      {ed.toggleNote && (
        <Group label="Notiz">
          <RB big icon={NOTE_ICON} label="Notiz" on={ed.noteMode} onClick={ed.toggleNote} title="Notiz anheften: danach auf die Stelle klicken. Geht auch auf Seiten anderer Gruppen; ändern und löschen kann man nur eigene Notizen" />
        </Group>
      )}
      <Group label="Import">
        <ImportDrop onPin={ed.openPinImport} onMindmap={ed.openMindmap} onSlides={ed.openSlides} onText={ed.openAus} onMoodle={ed.openMoodle} />
        <RB big icon={SVG_ICON} label="SVG" onClick={ed.importSvg} title="SVG-Datei als bearbeitbare Formen einsetzen" />
      </Group>
      <Group label="Seiten">
        <RB big icon="pagesetup" label="Vorlagen" onClick={ed.openTemplates} title="Titelseiten, Inhaltsverzeichnis, Text- und Bildseiten, Poster" />
        <RB big icon="insertmultiindex" label="Inhalt" onClick={ed.insertToc} title="Neue Seite mit Inhaltsverzeichnis aus den Überschriften 1 und 2" />
        <RB big icon={FOLIO} label="Seitenzahl" onClick={() => ed.insertShape('folio')} title="Seitenzahl unten in der Mitte; zählt selbst" />
        <RB big icon="insertpage" label="Neue Seite" onClick={() => ed.addPage(ed.cur)} />
      </Group>
    </>
  );
}

/** Zeichnen: echte Zeichenwerkzeuge (Wunsch Jo); Formen stehen im Kontextreiter „Form“, hier zusätzlich als Klappmenü */
function DrawTab({ ed, scheme }: { ed: Ed; scheme: Scheme }) {
  const ds = ed.drawStyle;
  const strokes = ed.sel.filter((f) => f.type === 'shape' && f.shape === 'path');
  const s0 = strokes[0];
  const cur = { stroke: s0 ? s0.stroke : ds.stroke, sw: s0 ? (s0.sw ?? 1) : ds.sw };
  const set = (p: Partial<Frame>) => {
    ed.setDrawStyle(p as never);
    if (strokes.length) ed.setFrames((f) => (f.type === 'shape' && f.shape === 'path' ? p : {}));
  };
  const tool = (b?: string) => () => {
    ed.setDrawStyle({ brush: b, bp: undefined } as never);
    if (b === 'marker' && (ds.stroke === 'ink' || !ds.stroke)) ed.setDrawStyle({ stroke: '#f5d33a' } as never);
    if (b !== 'marker' && ds.stroke === '#f5d33a') ed.setDrawStyle({ stroke: 'ink' } as never);
    ed.setTool('pencil');
  };
  const on = (b?: string) => ed.tool === 'pencil' && (ds.brush ?? undefined) === b;
  return (
    <>
      <Group label="Werkzeuge">
        <ToolBtn ed={ed} big t="select" icon="selectobject" label="Auswahl" />
        <RB big icon="freeline" label="Stift" on={on(undefined)} onClick={tool(undefined)} title="Gleichmäßige Linie, wird geglättet und bleibt als Pfad bearbeitbar" />
        <RB big icon={BRUSH_ICON.fountain} label="Füller" on={on('fountain')} onClick={tool('fountain')} title="Strich wird mit Tempo oder Druck dünner und dicker, läuft spitz aus" />
        <RB big icon={BRUSH_ICON.brush} label="Pinsel" on={on('brush')} onClick={tool('brush')} title="Breiter, weicher Strich" />
        <RB big icon={BRUSH_ICON.marker} label="Textmarker" on={on('marker')} onClick={tool('marker')} title="Breit und durchscheinend, zum Hervorheben" />
        <RB big icon={BRUSH_ICON.spray} label="Spraydose" on={ed.tool === 'pencil' && !!ds.brush?.startsWith('spray')} onClick={tool('spray')} title="Sprüht Farbtropfen, mit einem Stift am Tablet je nach Druck mehr" />
        <Drop big icon={BRUSH_ICON.eraser} label="Radierer" value={ed.tool === 'eraser' ? (ds.erase === 'brush' ? `Pinsel ${de(ds.eraseW ?? 4)} mm` : 'ganze Striche') : undefined} title="Ganze Striche entfernen oder wie mit einem Pinsel Teile ausradieren">
          <MH>Radieren</MH>
          <MI icon={BRUSH_ICON.eraser} label="Ganze Striche" on={ed.tool === 'eraser' && ds.erase !== 'brush'} hint="Über Striche fahren entfernt sie ganz" onClick={() => (ed.setDrawStyle({ erase: 'object' } as never), ed.setTool('eraser'))} />
          <MI icon={BRUSH_ICON.brush} label="Wie ein Pinsel" on={ed.tool === 'eraser' && ds.erase === 'brush'} hint="Radiert Teile aus Strichen, Formen, Flächen und Bildern; nichts geht verloren, die Rahmen werden nur maskiert" onClick={() => (ed.setDrawStyle({ erase: 'brush' } as never), ed.setTool('eraser'))} />
          <MH>Breite des Pinsels</MH>
          {[1, 2, 4, 8, 16, 32].map((w) => (
            <MI key={w} label={`${w} mm`} on={ds.erase === 'brush' && (ds.eraseW ?? 4) === w} onClick={() => (ed.setDrawStyle({ erase: 'brush', eraseW: w } as never), ed.setTool('eraser'))} stay />
          ))}
        </Drop>
        <RB big icon="insertgraphic" label="Im Bild" on={ed.paintIn} onClick={() => ed.setPaintIn(!ed.paintIn)} title="Im Bild malen: ein Strich, der auf einem Bild beginnt, gehört zum Bild, wandert mit ihm und endet an seinem Rahmen" />
        <RB
          big
          icon={BRUSH_ICON.brush}
          label="Alle Pinsel"
          on={ed.tool === 'pencil' && ed.view.panel !== 'off'}
          onClick={() => {
            if (ed.tool !== 'pencil') tool(ds.brush ?? 'fountain')();
            if (ed.view.panel === 'off') ed.setView({ panel: 'right' });
          }}
          title="Pinsel und Sprühdosen in der Seitenleiste: Vorlagen wählen, einstellen und als eigene sichern"
        />
      </Group>
      <Group label="Auswählen und füllen">
        <SelBtn ed={ed} />
        <ToolBtn ed={ed} big t="bucket" icon="backgroundcolor" label="Füllen" title="In eine umschlossene Fläche klicken: sie wird mit der Zeichenfarbe gefüllt und liegt unter den Strichen" />
        <ToolBtn ed={ed} big t="clone" icon={SEL_ICON.clone} label="Stempel" title="Klonstempel: erster Klick setzt die Quelle im Bild, dann malen; Größe und Härte in der Seitenleiste" />
        {ed.region && (
          <Stack>
            <RB icon="cut" label="Ausschneiden" onClick={() => ed.regionCmd('cut')} title="Teil herauslösen und verschieben (Strg+X)" />
            <RB icon="copy" label="Kopieren" onClick={() => ed.regionCmd('copy')} title="Teil als Kopie darüberlegen (Strg+C)" />
            <RB icon="delete" label="Löschen" onClick={() => ed.regionCmd('delete')} title="Teil entfernen (Entf)" />
          </Stack>
        )}
        {ed.region && <RB big icon="crop" label="Zuschneiden" onClick={() => ed.regionCmd('crop')} title="Nur den ausgewählten Teil behalten" />}
      </Group>
      <Group label={strokes.length ? 'Strich der Auswahl' : 'Strich'}>
        <ColorDrop big icon="formatline" label="Farbe" value={cur.stroke} scheme={scheme} onChange={(c) => set({ stroke: c })} />
        <Drop big icon="linewidth" label="Stärke" value={`${de(cur.sw)} pt`}>
          {SW.map((n) => (
            <MI key={n} label={`${de(n)} pt`} on={cur.sw === n} onClick={() => set({ sw: n })} />
          ))}
        </Drop>
      </Group>
      <Group label="Einfügen">
        <Drop big icon={SHAPES_ICON} label="Form" title="Form wählen, dann auf der Seite aufziehen">
          {SHAPE_TOOLS.map((x) => (
            <MI key={x.t} icon={x.icon} label={x.label} on={ed.tool === x.t} onClick={() => ed.setTool(x.t)} />
          ))}
        </Drop>
        <ToolBtn ed={ed} big t="pen" icon="polygon_unfilled" label="Pfad" title="Klicken setzt Ecken, Ziehen setzt Kurvenpunkte; Doppelklick oder Enter beendet, Klick auf den ersten Punkt schließt" />
      </Group>
    </>
  );
}

function ShapeTab({ ed, scheme }: { ed: Ed; scheme: Scheme }) {
  const pi = ed.pathInfo;
  const layers = layersOf(ed.doc);
  const ds = ed.drawStyle;
  const shapes = ed.sel.filter((f) => f.type === 'shape');
  const s0 = shapes[0];
  const cur = { stroke: s0 ? s0.stroke : ds.stroke, sw: s0 ? (s0.sw ?? 1) : ds.sw, fill: s0 ? s0.fill : ds.fill, dash: s0 ? s0.dash : ds.dash, smooth: s0 ? !!s0.smooth : ds.smooth };
  const set = (p: Partial<Frame>) => {
    ed.setDrawStyle(p as never);
    if (shapes.length) ed.setFrames((f) => (f.type === 'shape' ? p : {}));
  };
  return (
    <>
      <Group label="Formen">
        <ToolBtn ed={ed} big t="select" icon="selectobject" label="Auswahl" />
        <div className={lst.shapeGrid}>
          {SHAPE_TOOLS.map((x) => (
            <RB key={x.t} icon={x.icon} label={x.label} hideLabel on={ed.tool === x.t} onClick={() => ed.setTool(ed.tool === x.t ? 'select' : x.t)} title={`${x.label}: auf der Seite aufziehen`} />
          ))}
          <RB icon="polygon_unfilled" label="Pfad" hideLabel on={ed.tool === 'pen'} onClick={() => ed.setTool(ed.tool === 'pen' ? 'select' : 'pen')} title="Pfad: Klicken setzt Ecken, Ziehen setzt Kurvenpunkte; Doppelklick oder Enter beendet, Klick auf den ersten Punkt schließt" />
          {SHAPE_INLINE.map((id) => (
            <PresetBtn key={id} ed={ed} id={id} />
          ))}
        </div>
        <Drop big icon={SHAPES_ICON} label="Alle Formen" title="Alle Formen nach Art: Pfeile, Blasen, Bänder, Formen, Symbole" wide>
          {SHAPE_CATS.map(([cat, ids]) => (
            <div key={cat}>
              <MH>{cat}</MH>
              <div className={lst.shapeMenu}>
                {ids.map((id) => (
                  <PresetBtn key={id} ed={ed} id={id} close />
                ))}
              </div>
            </div>
          ))}
        </Drop>
      </Group>
      <Group label="Punkte">
        <RB big icon={NODES_ICON} label="Punkte bearbeiten" on={!!ed.nodeEdit} disabled={!ed.nodeEdit && !(s0 && s0.shape !== 'folio' && !s0.brush && shapes.length === 1)} onClick={ed.editNodes} title="Punkte und Bézier-Griffe der gewählten Form bearbeiten (auch Doppelklick auf die Form)" />
        <Stack>
          <RB icon={CORNER_ICON} label="Ecke" on={ed.nodeCorner === true} disabled={ed.nodeCorner === null} onClick={() => ed.nodeCmd('corner')} title="Gewählten Punkt zur Ecke machen (ohne Griffe)" />
          <RB icon={CURVE_ICON} label="Kurve" on={ed.nodeCorner === false} disabled={ed.nodeCorner === null} onClick={() => ed.nodeCmd('curve')} title="Gewählten Punkt zum weichen Kurvenpunkt mit Griffen machen" />
          <RB icon={DELNODE_ICON} label={ed.nodeCount > 1 ? `${ed.nodeCount} Punkte löschen` : 'Punkt löschen'} disabled={ed.nodeCorner === null} onClick={() => ed.nodeCmd('delete')} title="Gewählte Punkte entfernen (Entf)" />
        </Stack>
        <Stack>
          <RB icon={ALLNODES_ICON} label="Alle Punkte" disabled={!ed.nodeEdit} onClick={() => ed.nodeCmd('all')} title="Alle Punkte der Form wählen, auch die der Löcher (Strg+A)" />
          <Drop icon={EXTRACT_ICON} label="Als neue Form" disabled={!ed.nodeEdit || ed.nodeCount < 2} title="Gewählte Punkte samt den Linien dazwischen als eigene Form auf eine Ebene legen">
            <MH>Kopieren auf …</MH>
            {layers.map((l) => (
              <MI key={'c' + l.id} label={l.name} on={l.id === ed.nodeLayer} onClick={() => ed.extractNodes(true, l.id)} />
            ))}
            <MI label="Neue Ebene" onClick={() => ed.extractNodes(true, 'new')} />
            <MH>Herauslösen auf …</MH>
            {layers.map((l) => (
              <MI key={'x' + l.id} label={l.name} on={l.id === ed.nodeLayer} onClick={() => ed.extractNodes(false, l.id)} />
            ))}
            <MI label="Neue Ebene" onClick={() => ed.extractNodes(false, 'new')} />
          </Drop>
          <RB icon={CUT_ICON} label="Auftrennen" disabled={ed.nodeCorner === null} onClick={() => ed.pathOp('cut')} title="Pfad am gewählten Punkt öffnen; ein offener Pfad zerfällt dort in zwei" />
        </Stack>
      </Group>
      <Group label="Pfad">
        <Drop big icon={BOOL_ICON.union} label="Verknüpfen" disabled={pi.shapes < 2} title="Zwei oder mehr gewählte Formen zu einer verrechnen">
          <MI icon={BOOL_ICON.union} label="Vereinigen" hint="Alles zusammen, Überlappungen verschmelzen" onClick={() => ed.pathOp('union')} />
          <MI icon={BOOL_ICON.subtract} label="Abziehen" hint="Die unterste Form minus alle darüber" onClick={() => ed.pathOp('subtract')} />
          <MI icon={BOOL_ICON.intersect} label="Schnittmenge" hint="Nur, wo sich alle überdecken" onClick={() => ed.pathOp('intersect')} />
          <MI icon={BOOL_ICON.exclude} label="Aussparen" hint="Alles außer den Überlappungen" onClick={() => ed.pathOp('exclude')} />
        </Drop>
        <Stack>
          <RB icon={JOIN_ICON} label="Verbinden" disabled={!(pi.open >= 2 || (ed.nodeEdit && pi.open === 1))} onClick={() => ed.pathOp('join')} title="Offene Pfade an den nächstliegenden Enden zu einem Pfad verbinden" />
          <RB icon="polygon_unfilled" label="Schließen" disabled={pi.open < 1} onClick={() => ed.pathOp('close')} title="Offenen Pfad schließen (erster und letzter Punkt werden verbunden)" />
          <RB icon={STROKE_ICON} label="Strich in Fläche" disabled={!pi.stroked} onClick={() => ed.pathOp('stroke')} title="Die Kontur wird eine Fläche mit eigenen Punkten, so breit wie der Strich" />
        </Stack>
        <Stack>
          <RB icon={COMBINE_ICON} label="Kombinieren" disabled={pi.shapes < 2} onClick={() => ed.pathOp('combine')} title="Mehrere Formen zu einer Form; wo Teile übereinanderliegen, entsteht ein Loch" />
          <RB icon={SPLIT_ICON} label="Trennen" disabled={!pi.parts} onClick={() => ed.pathOp('split')} title="Jede eigenständige Fläche wird eine eigene Form; Löcher bleiben, wo sie hingehören" />
        </Stack>
      </Group>
      <Group label={shapes.length ? 'Kontur der Auswahl' : 'Kontur für Neues'}>
        <ColorDrop big icon="formatline" label="Kontur" value={cur.stroke} scheme={scheme} allowNone onChange={(c) => set({ stroke: c })} />
        <Stack>
          <Drop icon="linewidth" label="Stärke" value={`${de(cur.sw)} pt`}>
            {SW.map((n) => (
              <MI key={n} label={`${de(n)} pt`} on={cur.sw === n} onClick={() => set({ sw: n })} />
            ))}
          </Drop>
          <Drop icon="linestyle" label="Strich" value={cur.dash === 'dash' ? 'gestrichelt' : cur.dash === 'dot' ? 'gepunktet' : 'durchgezogen'}>
            <MI label="durchgezogen" on={!cur.dash} onClick={() => set({ dash: undefined })} />
            <MI label="gestrichelt" on={cur.dash === 'dash'} onClick={() => set({ dash: 'dash' })} />
            <MI label="gepunktet" on={cur.dash === 'dot'} onClick={() => set({ dash: 'dot' })} />
          </Drop>
          {s0?.shape === 'path' && (
            <Drop icon="linearrowend" label="Pfeilspitzen" value={s0.arrow === 'both' ? 'beide' : s0.arrow ? 'Ende' : 'keine'}>
              <MI label="keine" on={!s0.arrow} onClick={() => ed.setFrames({ arrow: undefined })} />
              <MI label="am Ende" on={s0.arrow === 'end'} onClick={() => ed.setFrames({ arrow: 'end' })} />
              <MI label="an beiden Enden" on={s0.arrow === 'both'} onClick={() => ed.setFrames({ arrow: 'both' })} />
            </Drop>
          )}
        </Stack>
      </Group>
      <Group label="Füllung">
        <ColorDrop big icon="backgroundcolor" label="Füllung" value={cur.fill} scheme={scheme} allowNone gradient onChange={(c) => set({ fill: c })} />
        <Stack>
          <RB icon="bezier_unfilled" label="Glätten" on={cur.smooth} onClick={() => set({ smooth: !cur.smooth })} title="Pfade und Freihandlinien als weiche Kurven" />
          {s0?.shape === 'path' && <RB icon="polygon_unfilled" label="Geschlossen" on={!!s0.closed} onClick={() => ed.setFrames({ closed: !s0.closed })} title="Pfad schließen (dann füllbar)" />}
          {s0?.shape === 'rect' && <Num label="Ecken" unit="mm" value={s0.radius ?? 0} min={0} onChange={(v) => ed.setFrames({ radius: v || undefined })} />}
        </Stack>
      </Group>
    </>
  );
}


/**
 * Typografie als Seitenleiste (Wunsch Jo, 24. Dezember 2026: „Typographie scheint mir auch in einem seitenpanel besser
 * aufgehoben“): Schrift als Liste mit Schriftproben, Abstände, Satz, Absatz und Markierung untereinander.
 */
export function TypePanel({ ed, onClose }: { ed: Ed; onClose: () => void }) {
  const [target, setTarget] = useState<'text' | 'head'>('text');
  const [open, setOpen] = useState<string | null>(null);
  const s = ed.story;
  const tracks = [-40, -20, 0, 25, 50, 100, 200];
  const fonts = useFontLibrary(ed.doc);
  const cur = s ? (target === 'head' ? (s.headFont ?? s.font) : s.font) : undefined;
  const pickFont = (c: string) => (ed.editing && target === 'text' ? ed.styleSel({ fontFamily: fontCss(c) }) : ed.setStory(target === 'head' ? { headFont: c } : { font: c }));
  const groups = fonts.groups;
  const curGroup = fonts.list.find((f) => f.css === cur)?.group;
  return (
    <div className={lst.gridPanel}>
      <div className={lst.gridHead}>
        <b>Typografie</b>
        <button type="button" onClick={onClose} title="Typografie schließen">
          ×
        </button>
      </div>
      {!s && <small>Erst einen Textrahmen wählen; doppelklicken, um einzelne Wörter zu gestalten.</small>}
      <fieldset disabled={!s} className={lst.typeSet}>
        <section>
          <h4>Schrift</h4>
          <div className={lst.gridChips}>
            <button type="button" className={target === 'text' ? lst.gridChipOn : ''} onClick={() => setTarget('text')}>
              {ed.editing ? 'Markierung' : 'Text'}
            </button>
            <button type="button" className={target === 'head' ? lst.gridChipOn : ''} onClick={() => setTarget('head')}>
              Überschriften
            </button>
          </div>
          <div className={lst.fontList}>
            {groups.map((g) => {
              const isOpen = open === g || (open === null && g === curGroup);
              const items = fonts.list.filter((f) => f.group === g);
              if (!items.length) return null;
              return (
                <div key={g}>
                  <button type="button" className={lst.fontGroup} onClick={() => setOpen(isOpen ? '' : g)} aria-expanded={isOpen}>
                    {isOpen ? '▾' : '▸'} {g} <small>{items.length}</small>
                  </button>
                  {isOpen &&
                    items.map((f) => (
                      <button key={f.css} type="button" className={`${lst.fontItem} ${cur === f.css ? lst.fontOn : ''}`} style={{ fontFamily: fontCss(f.css) }} onClick={() => pickFont(f.css)} title={f.label}>
                        {f.label}
                      </button>
                    ))}
                </div>
              );
            })}
          </div>
          <button type="button" className="btn" onClick={ed.openFonts}>
            Schriften verwalten …
          </button>
        </section>
        <section>
          <h4>Größe und Abstände (ganzer Text)</h4>
          <div className={lst.gridNums}>
            <Num width={44} label="Grad" unit="pt" value={s?.size} step={0.5} min={4} max={400} onChange={(v) => ed.setStory({ size: v })} />
            <Num width={44} label="Zeilen" value={s?.lead} step={0.05} min={0.7} max={3} onChange={(v) => ed.setStory({ lead: v })} title="Zeilenabstand als Vielfaches des Grads" />
            <Num width={44} label="Laufweite" unit="‰" value={s?.track ?? 0} step={5} min={-200} max={1000} onChange={(v) => ed.setStory({ track: v || undefined })} title="Sperren (+) oder enger setzen (−), Tausendstel Geviert" />
            <Num width={44} label="Wörter" unit="%" value={s?.word ?? 0} step={2} min={-30} max={200} onChange={(v) => ed.setStory({ word: v || undefined })} title="zusätzlicher Wortabstand in Prozent eines Gevierts" />
          </div>
        </section>
        <section>
          <h4>Satz</h4>
          <label className={lst.gridCheck}>
            <input type="checkbox" checked={!!s?.hyph} onChange={() => ed.setStory({ hyph: !s?.hyph })} /> Silbentrennung
          </label>
          <label className={lst.gridCheck} title="Unterschneidung der Schrift (Paare wie „Te“, „AV“)">
            <input type="checkbox" checked={!s?.noKern} onChange={() => ed.setStory({ noKern: !s?.noKern || undefined })} /> Kerning
          </label>
          <label className={lst.gridCheck} title="fi, fl, ff als Ligatur">
            <input type="checkbox" checked={!s?.noLig} onChange={() => ed.setStory({ noLig: !s?.noLig || undefined })} /> Ligaturen
          </label>
          <label className={lst.gridCheck} title={ed.doc.grid.base ? 'Zeilen auf das Grundlinienraster' : 'Erst unter Entwurf → Raster eine Grundlinie einstellen'}>
            <input type="checkbox" disabled={!ed.doc.grid.base} checked={!!s?.baseline} onChange={() => ed.setStory({ baseline: !s?.baseline || undefined })} /> Grundlinienraster
          </label>
          <div className={lst.gridChips}>
            <button type="button" className={!s?.caps ? lst.gridChipOn : ''} onClick={() => ed.setStory({ caps: undefined })}>normal</button>
            <button type="button" className={s?.caps === 'small' ? lst.gridChipOn : ''} onClick={() => ed.setStory({ caps: 'small' })}>Kapitälchen</button>
            <button type="button" className={s?.caps === 'upper' ? lst.gridChipOn : ''} onClick={() => ed.setStory({ caps: 'upper' })}>Versalien</button>
          </div>
        </section>
        <section>
          <h4>Absatz</h4>
          <div className={lst.gridNums}>
            <Num width={44} label="Einzug" unit="mm" value={s?.indent ?? 0} step={0.5} min={0} onChange={(v) => ed.setStory({ indent: v || undefined })} title="Erstzeileneinzug (nicht nach Überschriften)" />
            <Num width={44} label="Abstand" unit="mm" value={s?.space ?? 0} step={0.5} min={0} onChange={(v) => ed.setStory({ space: v || undefined })} title="Abstand nach jedem Absatz" />
          </div>
          <div className={lst.gridChips} title="Großer Anfangsbuchstabe im ersten Absatz">
            Initiale
            {[0, 2, 3, 4].map((n) => (
              <button key={n} type="button" className={(s?.cap ?? 0) === n ? lst.gridChipOn : ''} onClick={() => ed.setStory({ cap: n || undefined })}>
                {n ? `${n} Zeilen` : 'aus'}
              </button>
            ))}
          </div>
        </section>
        <section>
          <h4>Markierung</h4>
          {!ed.editing && <small>Doppelklick in den Text und Wörter markieren.</small>}
          <div className={lst.gridChips}>
            {tracks.map((n) => (
              <button key={n} type="button" disabled={!ed.editing} onClick={() => ed.styleSel({ letterSpacing: n ? `${n / 1000}em` : 'normal' })} title="Laufweite der Markierung">
                {n > 0 ? '+' : ''}
                {n} ‰
              </button>
            ))}
          </div>
          <div className={lst.gridChips}>
            <button type="button" disabled={!ed.editing} onClick={() => ed.styleSel({ fontVariantCaps: 'small-caps' })}>Kapitälchen</button>
            <button type="button" disabled={!ed.editing} onClick={() => ed.styleSel({ textTransform: 'uppercase', letterSpacing: '0.06em' })}>Versalien</button>
          </div>
        </section>
      </fieldset>
    </div>
  );
}

function FrameTab({ ed, scheme, f }: { ed: Ed; scheme: Scheme; f: Frame | undefined }) {
  if (!f)
    return (
      <Off>
        <FrameTab ed={ed} scheme={scheme} f={EMPTY_FRAME} />
      </Off>
    );
  const opac = [100, 90, 75, 60, 50, 35, 20, 10];
  const BLEND: [Frame['blend'] | undefined, string, string][] = [
    [undefined, 'normal', 'deckt ab'],
    ['multiply', 'Multiplizieren', 'Farben überlagern sich wie im Risodruck'],
    ['screen', 'Negativ multiplizieren', 'hellt auf'],
    ['overlay', 'Ineinanderkopieren', 'Kontrast'],
    ['darken', 'Abdunkeln', 'nur dunklere Stellen'],
    ['difference', 'Differenz', 'kehrt Farben um'],
  ];
  return (
    <>
      <Group label="Lage und Größe (mm)">
        <div className={rk.numRow} style={{ maxWidth: 260 }}>
          <Num label="X" value={f.x} step={0.5} onChange={(v) => ed.setFrames({ x: v })} />
          <Num label="Y" value={f.y} step={0.5} onChange={(v) => ed.setFrames({ y: v })} />
          <Num label="B" value={f.w} step={0.5} min={1} onChange={(v) => ed.setFrames({ w: v })} title="Breite" />
          <Num label="H" value={f.h} step={0.5} min={1} onChange={(v) => ed.setFrames({ h: v })} title="Höhe" />
          <Num label="Winkel" unit="°" value={f.rot ?? 0} step={1} min={-180} max={180} onChange={(v) => ed.setFrames({ rot: v || undefined })} />
        </div>
        <Stack>
          <RB icon="protect" label={f.locked ? 'Gesperrt' : 'Sperren'} on={!!f.locked} onClick={() => ed.setFrames({ locked: !f.locked || undefined })} title="Gesperrte Rahmen lassen sich nicht verschieben" />
          <RB icon="hideslide" label="Ausblenden" on={!!f.hidden} onClick={() => ed.setFrames({ hidden: !f.hidden || undefined })} />
        </Stack>
      </Group>
      <Group label="Umfluss">
        <Drop big icon={f.wrap ? (f.wrapBy && f.wrapBy !== 'frame' ? WRAP_ICON : 'wrapleft') : 'wrapoff'} label="Umfluss" value={!f.wrap ? 'aus' : WRAP_LABEL[f.wrapBy ?? 'frame']} title="Text anderer Rahmen weicht diesem Rahmen aus: dem Rechteck, dem Umriss der Form oder dem Motiv im Bild">
          <MI icon="wrapoff" label="Kein Umfluss" hint="Text läuft darüber oder darunter hinweg" on={!f.wrap} onClick={() => ed.setWrap('none')} />
          <MI icon="wrapleft" label="Rahmen" hint="Text weicht dem Rechteck aus" on={!!f.wrap && (f.wrapBy ?? 'frame') === 'frame'} onClick={() => ed.setWrap('frame')} />
          <MI icon={WRAP_ICON} label="Form" hint="Text folgt dem Umriss, z. B. einem Kreis oder Pfad" disabled={f.type !== 'shape' || !!f.brush} on={!!f.wrap && f.wrapBy === 'shape'} onClick={() => ed.setWrap('shape')} />
          <MI icon={WRAP_ICON} label="Transparenz" hint="Text folgt dem freigestellten Motiv" disabled={f.type !== 'image' || !f.src} on={!!f.wrap && f.wrapBy === 'alpha'} onClick={() => ed.setWrap('alpha')} />
          <MI icon={WRAP_ICON} label="Helligkeit" hint="Text weicht dunklen (oder hellen) Bildteilen aus" disabled={f.type !== 'image' || !f.src} on={!!f.wrap && f.wrapBy === 'luma'} onClick={() => ed.setWrap('luma')} />
        </Drop>
        <Stack>
          <Num label="Abstand" unit="mm" value={f.wrapGap ?? 2} step={0.5} min={0} disabled={!f.wrap} onChange={(v) => ed.setFrames({ wrapGap: v })} />
          {f.wrap && f.wrapBy === 'luma' && <Num label="Schwelle" unit="%" value={f.wrapT ?? 50} step={5} min={1} max={99} onChange={(v) => ed.setWrapLuma(v, !!f.wrapLight)} title="Ab welcher Helligkeit ein Bildteil zählt" />}
          {f.wrap && f.wrapBy === 'luma' && <RB icon="graphicfilterinvert" label="Helles weicht aus" on={!!f.wrapLight} onClick={() => ed.setWrapLuma(f.wrapT ?? 50, !f.wrapLight)} title="Umkehren: helle statt dunkle Bildteile halten den Text fern" />}
          <RB icon={NODES_ICON} label="Kontur bearbeiten" disabled={!f.wrap || f.guide} onClick={ed.wrapGuide} title="Den Umriss als eigene, unsichtbare Kontur anlegen und mit den Punkten nachziehen" />
        </Stack>
      </Group>
      <Group label="Aussehen">
        <Stack>
          <ColorDrop icon="backgroundcolor" label="Füllung" value={f.fill} scheme={scheme} allowNone gradient onChange={(c) => ed.setFrames({ fill: c })} />
          <ColorDrop icon="formatline" label="Kontur" value={f.stroke} scheme={scheme} allowNone onChange={(c) => ed.setFrames({ stroke: c })} />
          <Drop icon="linewidth" label="Stärke" value={`${de(f.sw ?? 1)} pt`}>
            {SW.map((n) => (
              <MI key={n} label={`${de(n)} pt`} on={(f.sw ?? 1) === n} onClick={() => ed.setFrames({ sw: n })} />
            ))}
          </Drop>
        </Stack>
        <Stack>
          <Drop icon="graphicfiltersolarize" label="Deckkraft" value={`${f.opacity ?? 100} %`}>
            {opac.map((n) => (
              <MI key={n} label={`${n} %`} on={(f.opacity ?? 100) === n} onClick={() => ed.setFrames({ opacity: n === 100 ? undefined : n })} />
            ))}
          </Drop>
          <Drop icon={MULT} label="Mischen" value={BLEND.find(([b]) => b === f.blend)?.[1] ?? 'normal'} wide>
            {BLEND.map(([b, l, h]) => (
              <MI key={l} label={l} hint={h} on={f.blend === b} onClick={() => ed.setFrames({ blend: b })} />
            ))}
          </Drop>
          <RB icon="shadowed" label="Schatten" on={!!f.shadow} onClick={() => ed.setFrames({ shadow: !f.shadow || undefined })} />
        </Stack>
        {f.type !== 'shape' && <Num label="Ecken" unit="mm" value={f.radius ?? 0} min={0} onChange={(v) => ed.setFrames({ radius: v || undefined })} />}
      </Group>
    </>
  );
}

function ArrangeTab({ ed }: { ed: Ed }) {
  const has = ed.sel.length > 0;
  const rel: 'sel' | 'margin' | 'page' = ed.sel.length > 1 ? 'sel' : 'margin';
  return (
    <>
      <Group label={ed.sel.length > 1 ? 'Ausrichten aneinander' : 'Ausrichten am Satzspiegel'}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, auto)' }}>
          <RB icon="objectalignleft" label="Links" hideLabel disabled={!has} onClick={() => ed.align('l', rel)} />
          <RB icon="aligncenter" label="Mitte waagerecht" hideLabel disabled={!has} onClick={() => ed.align('c', rel)} />
          <RB icon="objectalignright" label="Rechts" hideLabel disabled={!has} onClick={() => ed.align('r', rel)} />
          <RB icon="aligntop" label="Oben" hideLabel disabled={!has} onClick={() => ed.align('t', rel)} />
          <RB icon="alignmiddle" label="Mitte senkrecht" hideLabel disabled={!has} onClick={() => ed.align('m', rel)} />
          <RB icon="alignbottom" label="Unten" hideLabel disabled={!has} onClick={() => ed.align('b', rel)} />
        </div>
        <Drop icon="attributepagesize" label="An der Seite" disabled={!has}>
          <MH>An der ganzen Seite</MH>
          <MI label="links" onClick={() => ed.align('l', 'page')} />
          <MI label="Mitte waagerecht" onClick={() => ed.align('c', 'page')} />
          <MI label="rechts" onClick={() => ed.align('r', 'page')} />
          <MI label="oben" onClick={() => ed.align('t', 'page')} />
          <MI label="Mitte senkrecht" onClick={() => ed.align('m', 'page')} />
          <MI label="unten" onClick={() => ed.align('b', 'page')} />
        </Drop>
      </Group>
      <Group label="Verteilen">
        <Stack>
          <RB icon="distributeselection" label="Waagerecht" disabled={ed.sel.length < 3} onClick={() => ed.distribute('h')} title="gleiche Abstände nebeneinander (ab drei Rahmen)" />
          <RB icon="distributecolumns" label="Senkrecht" disabled={ed.sel.length < 3} onClick={() => ed.distribute('v')} title="gleiche Abstände untereinander" />
        </Stack>
      </Group>
      <Group label="Ebene">
        <RB big icon="bringtofront" label="Ganz nach vorn" disabled={!has} onClick={() => ed.order('front')} />
        <Stack>
          <RB icon="moveup" label="Eins nach vorn" disabled={!has} onClick={() => ed.order('fwd')} />
          <RB icon="movedown" label="Eins nach hinten" disabled={!has} onClick={() => ed.order('back')} />
        </Stack>
        <RB big icon="sendtoback" label="Ganz nach hinten" disabled={!has} onClick={() => ed.order('bottom')} />
        <Stack>
          <RB icon="sendtoback" label="Hinter den Text" disabled={!has} on={has && ed.sel.every((f) => f.layer === 'bg')} onClick={() => ed.toLayer('bg')} title="Auf die Ebene Hintergrund: der Text läuft darüber hinweg" />
          <RB icon="bringtofront" label="Vor den Text" disabled={!has} on={has && ed.sel.every((f) => f.layer === 'fg')} onClick={() => ed.toLayer('fg')} title="Auf die Ebene Vordergrund: liegt über dem Text" />
          <RB icon="resetattributes" label="Auf die Textebene" disabled={!has || ed.sel.every((f) => !f.layer || f.layer === 'base')} onClick={() => ed.toLayer('base')} title="Zurück auf die normale Ebene" />
        </Stack>
        <Drop big icon="showtwopages" label="Auf Seite" disabled={!has} title="Gewählte Rahmen auf eine andere Seite legen">
          {ed.doc.pages.map((_, i) => (
            <MI key={i} label={`Seite ${i + 1}`} on={i === ed.cur} onClick={() => ed.toPage(i)} />
          ))}
        </Drop>
      </Group>
      <Group label="Gruppe">
        <RB big icon={GROUP_ICON} label="Gruppieren" disabled={!ed.canGroup} onClick={ed.group} title="Gewählte Rahmen zu einer Gruppe zusammenfassen (Strg+G); ein Klick wählt dann alle Teile, Alt-Klick einen einzelnen" />
        <Stack>
          <RB icon={UNGROUP_ICON} label="Auflösen" disabled={!ed.canUngroup} onClick={ed.ungroup} title="Gruppe auflösen (Strg+Umschalt+G)" />
          <RB icon={SVG_ICON} label="Als SVG" disabled={!has} onClick={() => ed.exportSvg(false, true)} title="Auswahl oder Gruppe als SVG-Datei speichern" />
        </Stack>
      </Group>
      <Group label="Drehen und Spiegeln">
        <Stack>
          <RB icon="rotateleft" label="90° links" disabled={!has} onClick={() => ed.setFrames((f) => ({ rot: (((f.rot ?? 0) - 90 + 540) % 360) - 180 || undefined }))} />
          <RB icon="rotateright" label="90° rechts" disabled={!has} onClick={() => ed.setFrames((f) => ({ rot: (((f.rot ?? 0) + 90 + 540) % 360) - 180 || undefined }))} />
        </Stack>
        <Stack>
          <RB icon={FLIPH} label="Waagerecht spiegeln" disabled={!has} onClick={() => ed.setFrames((f) => ({ flipX: !f.flipX || undefined }))} />
          <RB icon={FLIPV} label="Senkrecht spiegeln" disabled={!has} onClick={() => ed.setFrames((f) => ({ flipY: !f.flipY || undefined }))} />
        </Stack>
      </Group>
    </>
  );
}

function ImageTab({ ed, f, scheme }: { ed: Ed; f: Frame | undefined; scheme: Scheme }) {
  if (!f)
    return (
      <>
        <Group label="Bild einfügen">
          <RB big icon="insertgraphic" label="Bild" onClick={() => ed.addImage()} title="Bild als neuen Rahmen: vom Gerät, eingefügt, aus dem Netz, mit der Kamera oder aus dem Material" />
          <ToolBtn ed={ed} big t="image" icon="graphicdialog" label="Bildrahmen" title="Leeren Rahmen aufziehen, das Bild kommt später hinein" />
        </Group>
        <Off>
          <ImageTab ed={ed} f={EMPTY_FRAME} scheme={scheme} />
        </Off>
      </>
    );
  const fx: ImgFx = f.fx ?? { mode: 'none' };
  const setFx = (p: Partial<ImgFx>) => ed.setFrames({ fx: { ...fx, ...p } });
  const m = fx.mode;
  const monoModes = ['threshold', 'fs', 'atkinson', 'bayer', 'halftone', 'lines', 'xerox', 'trace', 'poster', 'gray'];
  return (
    <>
      <Group label="Bild">
        <RB big icon="insertgraphic" label={f.src ? 'Ersetzen' : 'Einsetzen'} onClick={() => ed.replaceImage()} title="Neues Bild für diesen Rahmen: vom Gerät, eingefügt, aus dem Netz, mit der Kamera oder aus dem Material" />
        <RB big icon={CUTOUT} label="Freistellen" onClick={ed.openCutout} disabled={!f.src} title="Hintergrund und Teile durchsichtig machen: Zauberstab, Pinsel, Rechteck, Ellipse, weiche Kante" />
        <Stack>
          <RB icon="resetattributes" label="Original" disabled={!f.orig} onClick={() => ed.setFrames({ src: f.orig, orig: undefined })} title="Freistellen zurücknehmen" />
          <RB icon="crop" label="Ausschnitt" on={ed.pan === f.id} onClick={() => ed.setPan(ed.pan === f.id ? null : f.id)} title="Bild im Rahmen verschieben (auch Doppelklick)" />
        </Stack>
        <Stack>
          <RB icon={SEL_ICON.wand} label="Bereich" on={!!selModeOf(ed.tool)} disabled={!f.src || !!f.rot} onClick={() => (ed.setDrawStyle({ selScope: 'frame' }), ed.setTool(selModeOf(ed.tool) ? 'select' : SEL_TOOL[ed.drawStyle.selMode ?? 'wand']))} title="Teil dieses Bildes auswählen: Rechteck, Ellipse, Lasso, Pfad, Zauberstab oder Farbbereich (Seitenleiste)" />
          <RB icon={SEL_ICON.clone} label="Stempel" on={ed.tool === 'clone'} disabled={!f.src} onClick={() => ed.setTool(ed.tool === 'clone' ? 'select' : 'clone')} title="Klonstempel: erster Klick setzt die Quelle, dann malen" />
        </Stack>
        <Stack>
          <RB icon={BRUSH_ICON.brush} label="Im Bild malen" on={ed.paintIn} disabled={!f.src || !!f.rot} onClick={() => ed.setPaintIn(!ed.paintIn)} title="Stift, Füller, Pinsel, Textmarker und Spraydose malen ins Bild: die Striche gehören zum Bild, wandern mit und enden am Rahmen. Der Radierer (wie ein Pinsel) nimmt Striche und Bild weg" />
          <RB icon="delete" label="Malerei weg" disabled={!f.paint?.length} onClick={() => ed.setFrames({ paint: undefined })} title="Alle ins Bild gemalten Striche entfernen (Strg+Z holt sie zurück)" />
        </Stack>
        <RB big icon="delete" label="Löschen" onClick={ed.remove} title="Bildrahmen löschen (Entf)" />
        {ed.outline && f.src?.startsWith('data:image/svg') && (
          <RB big icon={OUTLINE_ICON} label="In Formen" onClick={ed.outline} title="WordArt oder SVG-Bild in bearbeitbare Formen umwandeln: Buchstaben aus der Schriftdatei, Flächen und Linien als Formen mit Bézier-Punkten auf einer neuen Ebene. Das Bild bleibt ausgeblendet darunter" />
        )}
      </Group>
      <Group label="Einpassen">
        <Stack>
          <RB icon="zoomoptimal" label="Rahmen füllen" on={(f.fit ?? 'cover') === 'cover'} onClick={() => ed.setFrames({ fit: 'cover' })} />
          <RB icon="zoompage" label="Ganz zeigen" on={f.fit === 'contain'} onClick={() => ed.setFrames({ fit: 'contain' })} />
        </Stack>
        <Num label="Zoom" unit="%" value={f.zoom ?? 100} step={5} min={20} max={800} onChange={(v) => ed.setFrames({ zoom: v === 100 ? undefined : v })} />
      </Group>
      <Group label="Filter">
        <Drop big icon={FILTER} label="Filter" value={FX_LABEL[m][0]} wide disabled={!f.src}>
          <MI label="Ohne Filter" on={m === 'none'} onClick={() => setFx({ mode: 'none' })} />
          {FX_GROUPS.filter((g) => g.label !== 'Vektor').map((g) => (
            <Fragment key={g.label}>
              <MH>{g.label}</MH>
              {g.modes.map(([k, l]) => (
                <MI key={k} label={l} hint={FX_LABEL[k][1]} on={m === k} onClick={() => (setFx({ mode: k, ink: fx.ink ?? (k === 'gray' ? undefined : '#111111') }), ed.fxOpen || ed.openFx())} />
              ))}
            </Fragment>
          ))}
        </Drop>
        <RB big icon={SLIDERS} label="Einstellungen" on={ed.fxOpen && m !== 'trace'} onClick={() => ed.openFx()} disabled={!f.src} title="Seitenleiste Bildbearbeitung: Tonwerte, Helligkeitsverlauf, Abwedeln und Nachbelichten, Schärfe, alle Filter mit Reglern" />
        <RB big icon={VECTOR} label="Vektorisieren" on={ed.fxOpen && m === 'trace'} onClick={() => ed.openFx(true)} disabled={!f.src} title="Bild in Flächen umwandeln, mit Optionen in der Seitenleiste; danach als Formen mit Bézier-Punkten" />
      </Group>
      {monoModes.includes(m) && !(m === 'poster' && fx.color) && (
        <Group label="Druckfarbe und Papier">
          <ColorDrop big icon="backgroundcolor" label="Druckfarbe" value={fx.ink} scheme={scheme} allowNone={m === 'gray'} onChange={(c) => setFx({ ink: scheme.find((x) => x.key === c)?.css ?? c })} />
          <Drop big icon="pagecolumntype" label="Papier" value={fx.paper ? 'deckend' : 'durchsichtig'}>
            <MI label="durchsichtig" hint="nur die Druckfarbe, darunter die Seite" on={!fx.paper} onClick={() => setFx({ paper: undefined })} />
            <MI label="weiß" on={fx.paper === '#ffffff'} onClick={() => setFx({ paper: '#ffffff' })} />
            <MI label="Papier des Schemas" on={fx.paper === ed.doc.palette.paper} onClick={() => setFx({ paper: ed.doc.palette.paper })} />
            <MI label="Zweitfarbe" hint="zweifarbig (Duplex)" on={fx.paper === ed.doc.palette.accent2} onClick={() => setFx({ paper: ed.doc.palette.accent2 })} />
          </Drop>
          <RB big icon={MULT} label="Multiplizieren" on={f.blend === 'multiply'} onClick={() => ed.setFrames({ blend: f.blend === 'multiply' ? undefined : 'multiply' })} title="Überlagert sich mit Farben darunter wie im Risodruck" />
        </Group>
      )}
    </>
  );
}

function PagesTab({ ed, scheme }: { ed: Ed; scheme: Scheme }) {
  const d = ed.doc;
  const land = d.w > d.h;
  return (
    <>
      <Group label="Seite einrichten">
        <RB big icon="attributepagesize" label={`${d.size === 'custom' ? `${Math.round(d.w)}×${Math.round(d.h)}` : d.size.toUpperCase()} ${land ? 'quer' : 'hoch'}`} onClick={ed.openSetup} title="Art, Format, Ausrichtung, Seitenzahl, Doppelseiten, Ränder und Druck einrichten" />
        <Stack>
          <RB icon="orientation" label={land ? 'Querformat' : 'Hochformat'} onClick={ed.openSetup} title="Hoch- und Querformat im Fenster „Dokument einrichten“" />
          <RB icon="showtwopages" label="Doppelseiten" on={d.facing} onClick={() => ed.change((x) => ({ ...x, facing: !x.facing }))} title="Linke und rechte Seite nebeneinander, Ränder innen und außen" />
        </Stack>
      </Group>
      <Group label="Raster">
        <RB big icon="gridvisible" label="Raster" on={ed.gridOpen} onClick={ed.openGrid} title="Gestaltungsraster, Satzspiegel, Grundlinien und Hilfslinien in der Seitenleiste" />
        <Stack>
          <RB icon="gridvisible" label="Zeigen" on={d.grid.show} onClick={() => ed.change((x) => ({ ...x, grid: { ...x.grid, show: !x.grid.show } }))} title="Raster zeigen" />
          <RB icon="helplinesvisible" label="Einrasten" on={d.grid.snap} onClick={() => ed.change((x) => ({ ...x, grid: { ...x.grid, snap: !x.grid.snap } }))} title="Rahmen rasten an Spalten, Zeilen und Grundlinien ein" />
        </Stack>
      </Group>
      <Group label="Seiten">
        <RB big icon="insertpage" label="Einfügen" onClick={() => ed.addPage(ed.cur)} title="Leere Seite nach der aktuellen" />
        <Stack>
          <RB icon="duplicatepage" label="Duplizieren" onClick={() => ed.addPage(ed.cur, true)} />
          <RB icon="moveup" label="Nach vorn" disabled={ed.cur === 0} onClick={() => ed.movePage(ed.cur, -1)} />
          <RB icon="movedown" label="Nach hinten" disabled={ed.cur >= d.pages.length - 1} onClick={() => ed.movePage(ed.cur, 1)} />
        </Stack>
        <RB big icon="deletepage" label="Löschen" disabled={d.pages.length <= 1} onClick={() => ed.delPage(ed.cur)} title="Aktuelle Seite mit ihren Rahmen löschen" />

        {Object.values(d.stories).some((x) => x.link) && (
          <RB big icon="pagemargin" label="Rand aufheben" on={ed.pageFree} onClick={ed.toggleFree} title="Randnotizen und andere Elemente auf dieser Seite nicht am Rand zeigen; im Text steht dann ein Kreis, an dem du wählst, was aus ihnen wird" />
        )}
      </Group>
      <Group label="Farben">
        <Drop big icon="colorsettings" label="Farbschema" value={PALETTES.find((p) => p.id === d.paletteId)?.label ?? 'eigenes'} wide>
          {PALETTES.map((p) => (
            <MI key={p.id} label={p.label} on={d.paletteId === p.id} onClick={() => ed.change((x) => ({ ...x, palette: p.p, paletteId: p.id }))} />
          ))}
        </Drop>
        <div className={rk.numRow} style={{ maxWidth: 210 }}>
          {PAL_KEYS.map((k) => (
            <label key={k} className={rk.num} title={PAL_LABEL[k]}>
              {PAL_LABEL[k]}
              <input type="color" value={d.palette[k]} onChange={(e) => ed.change((x) => ({ ...x, palette: { ...x.palette, [k]: e.target.value }, paletteId: undefined }))} />
            </label>
          ))}
        </div>
      </Group>
      <Group label="Seitenhintergrund">
        <ColorDrop big icon="backgroundcolor" label="Hintergrund" value={d.pages[ed.cur]?.bg} scheme={scheme} allowNone gradient onChange={(c) => ed.change((x) => ({ ...x, pages: x.pages.map((p, i) => (i === ed.cur ? { ...p, bg: c } : p)) }))} />
      </Group>
    </>
  );
}

/**
 * Raster als Seitenleiste von „Entwurf“ (Wunsch Jo, 23. Dezember 2026: „Raster wird ein Seitenpanel von Entwurf“):
 * Gestaltungsraster, Satzspiegel, Grundlinien, Anzeige und Hilfslinien untereinander.
 */
export function GridPanel({ doc: d, cur, change, onClose }: { doc: LayoutDoc; cur: number; change: Ed['change']; onClose: () => void }) {
  const g = d.grid;
  const set = (p: Partial<typeof g>) => change((x) => ({ ...x, grid: { ...x.grid, ...p } }));
  const presets: [string, Partial<typeof g>][] = [
    ['1 Spalte', { cols: 1, rows: 1 }],
    ['2 Spalten', { cols: 2, rows: 4 }],
    ['3 Spalten', { cols: 3, rows: 6 }],
    ['4 Spalten', { cols: 4, rows: 8 }],
    ['6 Spalten', { cols: 6, rows: 8 }],
    ['12 Spalten', { cols: 12, rows: 12 }],
  ];
  const addGuides = (kind: 'center' | 'thirds' | 'golden') =>
    change((x) => {
      const v = kind === 'center' ? [x.w / 2] : kind === 'thirds' ? [x.w / 3, (2 * x.w) / 3] : [x.w * 0.382, x.w * 0.618];
      const h = kind === 'center' ? [x.h / 2] : kind === 'thirds' ? [x.h / 3, (2 * x.h) / 3] : [x.h * 0.382, x.h * 0.618];
      return { ...x, guides: { v: [...x.guides.v, ...v.map((n) => Math.round(n * 10) / 10)], h: [...x.guides.h, ...h.map((n) => Math.round(n * 10) / 10)] } };
    });
  const gl = gridLines(d, cur);
  return (
    <div className={lst.gridPanel}>
      <div className={lst.gridHead}>
        <b>Raster</b>
        <button type="button" onClick={onClose} title="Raster schließen">
          ×
        </button>
      </div>
      <section>
        <h4>Gestaltungsraster</h4>
        <div className={lst.gridChips}>
          {presets.map(([l, p]) => (
            <button key={l} type="button" className={g.cols === p.cols && g.rows === p.rows ? lst.gridChipOn : ''} onClick={() => set(p)}>
              {l}
            </button>
          ))}
        </div>
        <div className={lst.gridNums}>
          <Num label="Spalten" value={g.cols} min={1} max={24} onChange={(v) => set({ cols: Math.round(v) })} />
          <Num label="Zeilen" value={g.rows} min={1} max={24} onChange={(v) => set({ rows: Math.round(v) })} />
          <Num label="Steg" unit="mm" value={g.gutter} step={0.5} min={0} onChange={(v) => set({ gutter: v })} title="Abstand zwischen Spalten und Zeilen" />
        </div>
        <small>Eine Spalte ist {de(gl.cols[0][1] - gl.cols[0][0])} mm breit.</small>
      </section>
      <section>
        <h4>{d.facing ? 'Satzspiegel (innen/außen)' : 'Satzspiegel'}</h4>
        <div className={lst.gridNums}>
          <Num label="oben" unit="mm" value={g.top} step={0.5} min={0} onChange={(v) => set({ top: v })} />
          <Num label="unten" unit="mm" value={g.bottom} step={0.5} min={0} onChange={(v) => set({ bottom: v })} />
          <Num label={d.facing ? 'innen' : 'links'} unit="mm" value={g.inner} step={0.5} min={0} onChange={(v) => set({ inner: v })} />
          <Num label={d.facing ? 'außen' : 'rechts'} unit="mm" value={g.outer} step={0.5} min={0} onChange={(v) => set({ outer: v })} />
        </div>
      </section>
      <section>
        <h4>Grundlinien</h4>
        <div className={lst.gridNums}>
          <Num label="Abstand" unit="mm" value={g.base} step={0.1} min={0} max={50} onChange={(v) => set({ base: v })} title="Grundlinienraster; 0 = aus. Texte mit „Grundlinienraster“ (Typografie) setzen ihre Zeilen darauf." />
        </div>
      </section>
      <section>
        <h4>Anzeigen</h4>
        <label className={lst.gridCheck}>
          <input type="checkbox" checked={g.show} onChange={() => set({ show: !g.show })} /> Raster zeigen
        </label>
        <label className={lst.gridCheck} title="Rahmen rasten an Spalten, Zeilen und Grundlinien ein (Hilfslinien und andere Rahmen immer; Strg beim Ziehen schaltet es aus)">
          <input type="checkbox" checked={g.snap} onChange={() => set({ snap: !g.snap })} /> Einrasten
        </label>
      </section>
      <section>
        <h4>Hilfslinien</h4>
        <div className={lst.gridChips}>
          <button type="button" onClick={() => addGuides('center')}>Mittellinien</button>
          <button type="button" onClick={() => addGuides('thirds')}>Drittel</button>
          <button type="button" onClick={() => addGuides('golden')}>Goldener Schnitt</button>
          <button type="button" disabled={!d.guides.v.length && !d.guides.h.length} onClick={() => change((x) => ({ ...x, guides: { v: [], h: [] } }))}>
            Alle löschen
          </button>
        </div>
        <small>Einzelne Linien ziehst du aus den Linealen (Ansicht → Lineale); zurück ins Lineal löscht sie.</small>
      </section>
    </div>
  );
}

function ViewTab({ ed }: { ed: Ed }) {
  const v = ed.view;
  return (
    <>
      <Group label="Zoom">
        <RB big icon="zoompage" label="Ganze Seite" onClick={() => ed.fit('page')} />
        <RB big icon="zoomoptimal" label="Seitenbreite" onClick={() => ed.fit('width')} />
        <Stack>
          <RB icon="zoom100percent" label="Originalgröße" onClick={() => ed.setZoom(1)} />
          <RB icon="zoomin" label="Größer" onClick={() => ed.setZoom(ed.zoom * 1.25)} />
          <RB icon="zoomout" label="Kleiner" onClick={() => ed.setZoom(ed.zoom / 1.25)} />
        </Stack>
        <span className="muted" style={{ fontSize: 12, alignSelf: 'center', padding: '0 6px' }}>{Math.round(ed.zoom * 100)} %</span>
      </Group>
      <Group label="Anzeigen">
        <RB big icon="navigator" label="Navigator" on={v.nav} onClick={() => ed.setView({ nav: !v.nav, panel: v.panel === 'off' ? 'right' : v.panel })} title="Übersicht mit dem sichtbaren Ausschnitt (für Poster)" />
        <RB big icon={LAYERS_ICON} label="Ebenen" on={v.panel !== 'off'} onClick={() => ed.setView({ panel: v.panel === 'off' ? 'right' : 'off' })} title="Seitenleiste mit Navigator und Ebenen, links oder rechts" />
        <Stack>
          <RB icon="linenumberingdialog" label="Lineale" on={v.rulers} onClick={() => ed.setView({ rulers: !v.rulers })} />
          <RB icon="insertframe" label="Rahmenkanten" on={v.edges} onClick={() => ed.setView({ edges: !v.edges })} />
          <RB icon="sidebar" label="Seitenleiste" on={v.side} onClick={() => ed.setView({ side: !v.side })} />
        </Stack>
        <RB big icon="printpreview" label="Vorschau" on={v.preview} onClick={() => ed.setView({ preview: !v.preview })} title="Nur das Ergebnis: ohne Raster, Kanten und Griffe" />
      </Group>
    </>
  );
}

function PrintTab({ ed }: { ed: Ed }) {
  const d = ed.doc;
  const pr = d.print;
  const set = (p: Partial<typeof pr>) => ed.change((x) => ({ ...x, print: { ...x.print, ...p } }));
  const n = d.pages.length;
  const warn = pr.order === 'zine' && (Math.abs(d.w - 74) > 2 || Math.abs(d.h - 105) > 2) ? 'Seiten werden auf A7 verkleinert' : pr.order === 'zine' && n % 8 ? `${8 - (n % 8)} Seiten bleiben leer` : pr.order === 'booklet' && n % 4 ? `${4 - (n % 4)} Seiten bleiben leer` : '';
  return (
    <>
      <Group label="Seitenfolge">
        {(Object.keys(PRINT_LABEL) as PrintOrder[]).map((k) => (
          <RB key={k} big icon={PRINT_ICON[k]} label={PRINT_LABEL[k][0]} on={pr.order === k} onClick={() => set({ order: k })} title={PRINT_LABEL[k][1]} />
        ))}
      </Group>
      {pr.order === 'tiles' && (
        <Group label="Kacheln">
          <Stack>
            <RB icon="attributepagesize" label="A4" on={pr.paper === 'a4'} onClick={() => set({ paper: 'a4' })} />
            <RB icon="attributepagesize" label="A3" on={pr.paper === 'a3'} onClick={() => set({ paper: 'a3' })} />
          </Stack>
          <Num label="Überlappung" unit="mm" value={pr.overlap} min={0} max={40} onChange={(v) => set({ overlap: v })} title="Streifen, der auf der nächsten Kachel wiederholt wird (zum Kleben)" />
        </Group>
      )}
      <Group label="Einrichten">
        <RB big icon="pagesetup" label="Dokument" onClick={ed.openSetup} title="Art, Format, Seitenzahl und Druck im Überblick mit Vorschau des Druckbogens" />
      </Group>
      <Group label="Marken">
        <RB big icon="pagemargin" label="Schnittlinien" on={pr.marks} onClick={() => set({ marks: !pr.marks })} title="Schnitt- und Klebelinien (Mini-Zine, Kacheln, Broschüre)" />
      </Group>
      <Group label={warn || 'Drucken'}>
        <RB big icon="print" label="Drucken" onClick={ed.print} title={`${PRINT_LABEL[pr.order][1]}${warn ? ` · ${warn}` : ''}. Im Druckfenster Ränder „Keine“ und Skalierung 100 % wählen.`} />
      </Group>
    </>
  );
}

/** ausgegraute Gruppen ohne eigenes Element (display: contents), z. B. Typografie ohne gewählten Textrahmen */
const Off = ({ children }: { children: React.ReactNode }) => (
  <fieldset disabled style={{ display: 'contents' }}>
    {children}
  </fieldset>
);
const EMPTY_STORY: Story = { id: '', html: '', frames: [], font: 'inter', size: 10, lead: 1.35, align: 'left' };
const EMPTY_FRAME: Frame = { id: '', type: 'image', x: 0, y: 0, w: 0, h: 0 } as Frame;

/** Kontextreiter „Textrahmen“: Spalten, Abstände und Verkettung (Wunsch Jo: Menüband ohne zweite Zeile) */
function TextFrameTab({ ed, f }: { ed: Ed; f: Frame | undefined }) {
  if (!f)
    return (
      <Off>
        <TextFrameTab ed={ed} f={{ ...EMPTY_FRAME, type: 'text' }} />
      </Off>
    );
  return (
    <>
        {f.toc && (
          <Group label="Verzeichnis">
            <RB big icon="insertmultiindex" label="Aktualisieren" onClick={ed.refreshToc} title="Inhaltsverzeichnis neu aus den Überschriften 1 und 2 schreiben, mit Seitenzahlen" />
          </Group>
        )}
        <Group label="Umwandeln">
          <RB big icon={OUTLINE_ICON} label="In Formen" disabled={!ed.outline} onClick={() => ed.outline?.()} title="Jeder Buchstabe wird eine Form mit Bézier-Punkten auf einer neuen Ebene (Punkte bearbeiten, umfärben, für Plotter und Laser). Der Text bleibt ausgeblendet darunter" />
        </Group>
        <Group label="Text im Rahmen">
          <div className={rk.numRow} style={{ maxWidth: 240 }}>
            <Num label="Spalten" value={f.cols ?? 1} min={1} max={12} onChange={(v) => ed.setFrames({ cols: Math.round(v) })} />
            <Num label="Abstand" unit="mm" value={f.gap ?? 4} step={0.5} min={0} onChange={(v) => ed.setFrames({ gap: v })} title="Spaltenabstand" />
            <Num label="Innen" unit="mm" value={f.pad ?? 0} step={0.5} min={0} onChange={(v) => ed.setFrames({ pad: v || undefined })} title="Innenabstand zum Rand des Rahmens" />
          </div>
          <Stack>
            <Drop icon="alignmiddle" label="Vertikal" value={f.valign === 'middle' ? 'Mitte' : f.valign === 'bottom' ? 'unten' : 'oben'}>
              <MI label="oben" on={!f.valign || f.valign === 'top'} onClick={() => ed.setFrames({ valign: undefined })} />
              <MI label="Mitte" on={f.valign === 'middle'} onClick={() => ed.setFrames({ valign: 'middle' })} />
              <MI label="unten" on={f.valign === 'bottom'} onClick={() => ed.setFrames({ valign: 'bottom' })} />
            </Drop>
            <RB icon="formatcolumns" label="Linie dazwischen" on={!!f.rule} onClick={() => ed.setFrames({ rule: !f.rule || undefined })} />
          </Stack>
        </Group>
      <Group label="Textfluss">
        <FlowDrop ed={ed} f={f} />
      </Group>
    </>
  );
}

/** mehrere Gruppen an einer Broschüre */
const OUTLINE_ICON = '<svg viewBox="0 0 24 24"><path d="M5 19 10.2 5h1.6L17 19h-2.6l-1.3-3.6H8.9L7.6 19zm4.6-5.8h2.8L11 9z" fill="none" stroke="#2563eb" stroke-width="1.2" stroke-linejoin="round"/><g fill="#fff" stroke="#2563eb"><rect x="3.5" y="17.5" width="3" height="3"/><rect x="13.6" y="17.5" width="3" height="3"/><rect x="9.5" y="3.5" width="3" height="3"/></g></svg>';
const SVG_ICON = '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" fill="#fafafa" stroke="#3a3a38"/><path d="M6 16c3-9 9-9 12 0" fill="none" stroke="#e8a317" stroke-width="1.6"/><circle cx="6" cy="16" r="1.6" fill="#fff" stroke="#2563eb"/><circle cx="18" cy="16" r="1.6" fill="#fff" stroke="#2563eb"/><circle cx="12" cy="9.3" r="1.6" fill="#fff" stroke="#2563eb"/></svg>';
const NOTE_ICON = '<svg viewBox="0 0 24 24"><path d="M4 4h16v12l-4 4H4z" fill="#fde68a" stroke="#a16207"/><path d="M16 20v-4h4" fill="#fcd34d" stroke="#a16207"/><path d="M7 9h10M7 12h7" stroke="#a16207"/></svg>';
const TEAM_ICON = '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="8" height="16" rx="1" fill="#fafafa" stroke="#3a3a38"/><rect x="13" y="4" width="8" height="16" rx="1" fill="#fafafa" stroke="#3a3a38"/><circle cx="7" cy="10" r="2.2" fill="#2563eb"/><path d="M3.8 17a3.2 3.2 0 0 1 6.4 0" fill="#2563eb"/><circle cx="17" cy="10" r="2.2" fill="#db2777"/><path d="M13.8 17a3.2 3.2 0 0 1 6.4 0" fill="#db2777"/></svg>';
export const INFO_ICON = '<svg viewBox="0 0 24 24"><rect x="4" y="2.5" width="16" height="19" rx="2" fill="#f7f5ee" stroke="#888"/><rect x="6.5" y="5" width="11" height="3" rx="1" fill="#5f9e8f"/><circle cx="8.5" cy="11.5" r="1.6" fill="#a993d6"/><path d="M11 11.5h6" stroke="#888" stroke-width="1.3"/><circle cx="8.5" cy="16" r="1.6" fill="#efb38c"/><path d="M11 16h6" stroke="#888" stroke-width="1.3"/></svg>';
const CHART_ICON: Record<OwnKind, string> = {
  col: '<svg viewBox="0 0 24 24"><g fill="#1e8bcd"><rect x="4" y="11" width="4" height="9" rx="1"/><rect x="10" y="5" width="4" height="15" rx="1"/><rect x="16" y="8" width="4" height="12" rx="1"/></g><path d="M3 20.5h18" stroke="#666"/></svg>',
  bar: '<svg viewBox="0 0 24 24"><g fill="#1e8bcd"><rect x="4" y="4" width="12" height="4" rx="1"/><rect x="4" y="10" width="16" height="4" rx="1"/><rect x="4" y="16" width="8" height="4" rx="1"/></g><path d="M3.5 3v18" stroke="#666"/></svg>',
  stack: '<svg viewBox="0 0 24 24"><g fill="#1e8bcd"><rect x="4" y="12" width="4" height="8"/><rect x="10" y="9" width="4" height="11"/><rect x="16" y="14" width="4" height="6"/></g><g fill="#f0a35e"><rect x="4" y="7" width="4" height="5"/><rect x="10" y="4" width="4" height="5"/><rect x="16" y="9" width="4" height="5"/></g></svg>',
  line: '<svg viewBox="0 0 24 24"><path d="M3 17l5-6 5 3 8-9" fill="none" stroke="#1e8bcd" stroke-width="2" stroke-linejoin="round"/><g fill="#fff" stroke="#1e8bcd"><circle cx="8" cy="11" r="1.6"/><circle cx="13" cy="14" r="1.6"/></g><path d="M3 20.5h18" stroke="#666"/></svg>',
  area: '<svg viewBox="0 0 24 24"><path d="M3 20V15l5-6 5 3 8-7v15z" fill="#9fcdee"/><path d="M3 15l5-6 5 3 8-7" fill="none" stroke="#1e8bcd" stroke-width="1.6"/></svg>',
  pie: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#9fcdee"/><path d="M12 12V3a9 9 0 0 1 8.6 11.7z" fill="#1e8bcd"/><path d="M12 12l8.6 2.7A9 9 0 0 1 9 20.5z" fill="#f0a35e"/></svg>',
  donut: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" fill="none" stroke="#9fcdee" stroke-width="4"/><path d="M12 5a7 7 0 0 1 6.7 9" fill="none" stroke="#1e8bcd" stroke-width="4"/></svg>',
  icons: '<svg viewBox="0 0 24 24"><g fill="#1e8bcd"><circle cx="5" cy="6" r="2"/><path d="M2.5 9.5h5v5h-5z"/><circle cx="12" cy="6" r="2"/><path d="M9.5 9.5h5v5h-5z"/></g><g fill="#cfd8df"><circle cx="19" cy="6" r="2"/><path d="M16.5 9.5h5v5h-5z"/></g><path d="M3 19h18" stroke="#666"/></svg>',
  number: '<svg viewBox="0 0 24 24"><rect x="2.5" y="4" width="19" height="16" rx="3" fill="#e3f0fa"/><text x="12" y="15.5" font-size="9" font-weight="800" text-anchor="middle" fill="#1e8bcd" font-family="sans-serif">42</text></svg>',
};

/** Kontextreiter Infografik: Art, Darstellung; die Tabelle steht in der Seitenleiste */
function ChartTab({ ed, f }: { ed: Ed; f: Frame | undefined }) {
  if (f?.info)
    return (
      <Group label="Infografik">
        <RB big icon={INFO_ICON} label="Bearbeiten" onClick={() => ed.openInfo(f.id)} title="Im Fenster Infografik bearbeiten (auch Doppelklick)" />
      </Group>
    );
  const c = f?.chart;
  if (!c) return null;
  const set = (p: Partial<ChartSpec>) => ed.setFrames((x) => (x.chart ? { chart: { ...x.chart, ...p } } : {}));
  const kinds = Object.keys(CHART_LABEL) as OwnKind[];
  return (
    <>
      <Group label="Art">
        {kinds.slice(0, 2).map((k) => (
          <RB key={k} big icon={CHART_ICON[k]} label={CHART_LABEL[k]} on={c.kind === k} onClick={() => set({ kind: k })} />
        ))}
        <Stack>
          {kinds.slice(2, 5).map((k) => (
            <RB key={k} icon={CHART_ICON[k]} label={CHART_LABEL[k]} on={c.kind === k} onClick={() => set({ kind: k })} />
          ))}
        </Stack>
        <Stack>
          {kinds.slice(5, 7).map((k) => (
            <RB key={k} icon={CHART_ICON[k]} label={CHART_LABEL[k]} on={c.kind === k} onClick={() => set({ kind: k })} />
          ))}
        </Stack>
        {kinds.slice(7).map((k) => (
          <RB key={k} big icon={CHART_ICON[k]} label={CHART_LABEL[k]} on={c.kind === k} onClick={() => set({ kind: k })} title={k === 'icons' ? 'Jede Figur steht für eine Menge (erste Reihe der Tabelle)' : 'Große Zahlen mit Beschriftung (erste Reihe der Tabelle)'} />
        ))}
        <RB big icon="insertobjectchart" label={isEcKind(c.kind) ? chartLabel(c.kind) : 'Alle Formen'} on={isEcKind(c.kind)} onClick={() => document.querySelector('[data-chart-gallery]')?.scrollIntoView({ block: 'start', behavior: 'smooth' })} title="Überblick über alle Darstellungsformen in der Seitenleiste: Verteilung, Zusammenhang, Flüsse, Anteile …" />
      </Group>
      <Group label="Darstellung">
        <Stack>
          <RB icon="insertfixedtext" label="Werte" on={c.values !== false} onClick={() => set({ values: c.values === false })} title="Zahlen an Säulen, Balken, Punkten und Stücken" />
          <RB icon="tablenumberformatdialog" label="Legende" on={c.legend !== false} onClick={() => set({ legend: c.legend === false })} />
          <RB icon="gridvisible" label="Hilfslinien" on={c.grid !== false} onClick={() => set({ grid: c.grid === false })} />
        </Stack>
        <Stack>
          <RB icon="rect" label="Runde Ecken" on={c.round !== false} onClick={() => set({ round: c.round === false })} />
          <Drop icon="insertfixedtext" label="Einheit" value={c.unit || 'keine'}>
            {['', '%', '€', 'kg', 'km', 'h', 'Stimmen', 'Personen'].map((u) => (
              <MI key={u} label={u || 'keine'} on={(c.unit ?? '') === u} onClick={() => set({ unit: u || undefined })} />
            ))}
          </Drop>
          {c.kind === 'icons' && (
            <Drop icon="insertgraphic" label="Figur" value={c.icon === 'dot' ? 'Kreis' : c.icon === 'square' ? 'Quadrat' : 'Person'}>
              <MI label="Person" on={!c.icon || c.icon === 'person'} onClick={() => set({ icon: 'person' })} />
              <MI label="Kreis" on={c.icon === 'dot'} onClick={() => set({ icon: 'dot' })} />
              <MI label="Quadrat" on={c.icon === 'square'} onClick={() => set({ icon: 'square' })} />
            </Drop>
          )}
        </Stack>
      </Group>
      <Group label="Daten">
        <RB big icon="inserttable" label="Tabelle" on={ed.view.panel !== 'off'} onClick={() => ed.setView({ panel: ed.view.panel === 'off' ? 'right' : 'off' })} title="Tabelle in der Seitenleiste: eintippen oder aus einer Tabellenkalkulation einfügen (Strg+V in eine Zelle)" />
      </Group>
    </>
  );
}

const GROUP_ICON = '<svg viewBox="0 0 24 24"><rect x="2.5" y="2.5" width="19" height="19" rx="2" fill="none" stroke="#3a3a38" stroke-dasharray="3 2"/><rect x="5" y="5" width="8" height="8" fill="#1e8bcd"/><circle cx="15" cy="15" r="4.5" fill="#e68497"/></svg>';
const UNGROUP_ICON = '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="9" height="9" fill="#1e8bcd"/><circle cx="17" cy="17" r="5" fill="#e68497"/><path d="M14 4h6v6M10 20H4v-6" fill="none" stroke="#3a3a38" stroke-dasharray="2 1.5"/></svg>';
