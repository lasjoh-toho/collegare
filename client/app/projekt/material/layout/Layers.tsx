'use client';
/**
 * Ebenen (Wunsch Jo, 23. Dezember 2026: „Collegare braucht dringend ein Layer-Management, in einer Seitenleiste,
 * auch als Kombi mit dem Navigator, wahlweise links oder rechts“). Ebenen gelten für das ganze Dokument; unter jeder
 * Ebene stehen ihre Rahmen auf der aktuellen Seite, oben liegt vorn. Ziehen ordnet Ebenen und Rahmen um und
 * verschiebt Rahmen auf eine andere Ebene.
 * Gruppen (Wunsch Jo, 25. Dezember 2026): stehen als einklappbare Zeile mit Namen unter ihrer Ebene; Klick wählt alle
 * Teile, Doppelklick benennt um, das SVG-Zeichen speichert die Gruppe als SVG-Datei. Auch Rahmen lassen sich benennen.
 */
import { useState } from 'react';
import { Ico } from '@/components/RibbonKit';
import { FIXED_LAYERS, normLayers, LAYER_COLORS, layerOf, layersOf, uid, type Frame, type Layer, type LayoutDoc } from '@/lib/layout';
import st from './layout.module.css';

type Props = {
  d: LayoutDoc;
  cur: number;
  sel: string[];
  active: string;
  setActive: (id: string) => void;
  change: (fn: (d: LayoutDoc) => LayoutDoc) => void;
  select: (pi: number, fid: string, add: boolean) => void;
  selectMany: (pi: number, ids: string[], add: boolean) => void;
  exportGroup: (ids: string[]) => void;
  frameName: (f: Frame) => [string, string];
};

const EYE = '<svg viewBox="0 0 16 16"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="2.2" fill="currentColor"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 16 16"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z" fill="none" stroke="currentColor" stroke-width="1.3" opacity=".45"/><path d="M2.5 13.5l11-11" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
const LOCK = '<svg viewBox="0 0 16 16"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2" fill="currentColor"/><path d="M5.5 7V5.2a2.5 2.5 0 015 0V7" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
const UNLOCK = '<svg viewBox="0 0 16 16" opacity=".35"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M5.5 7V5.2a2.5 2.5 0 015-.6" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';

const GROUP = '<svg viewBox="0 0 16 16"><rect x="1.5" y="1.5" width="13" height="13" rx="1.5" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="2 1.5"/><rect x="3.5" y="3.5" width="5" height="5" fill="#1e8bcd"/><circle cx="10" cy="10" r="2.8" fill="#e68497"/></svg>';
const SVG_DL = '<svg viewBox="0 0 16 16"><path d="M8 2v8M4.5 7 8 10.5 11.5 7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 12.5v1h11v-1" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>';

export function LayersPanel({ d, cur, sel, active, setActive, change, select, selectMany, exportGroup, frameName }: Props) {
  const layers = layersOf(d);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [gOpen, setGOpen] = useState<Record<string, boolean>>({});
  const [rename, setRename] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ kind: 'layer' | 'frame'; id: string; ids?: string[] } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const page = d.pages[cur];

  /** Ebenen ändern; beim ersten Mal wird die bisher einzige Ebene festgeschrieben */
  const setLayers = (fn: (ls: Layer[]) => Layer[]) => change((x) => ({ ...x, layers: normLayers(fn(layersOf(x))) }));
  const patch = (id: string, p: Partial<Layer>) => setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, ...p } : l)));
  function add() {
    const id = uid();
    const n = layers.length - 2;
    // neue Ebene direkt unter dem Vordergrund
    setLayers((ls) => [...ls.slice(0, -1), { id, name: `Ebene ${n}`, color: LAYER_COLORS[(n - 1) % LAYER_COLORS.length] }, ls[ls.length - 1]]);
    setActive(id);
    setOpen((o) => ({ ...o, [id]: true }));
  }
  function remove(id: string) {
    if (FIXED_LAYERS.has(id)) return;
    // Rahmen einer gelöschten eigenen Ebene kommen auf die Textebene
    const to = 'base';
    change((x) => ({
      ...x,
      layers: layersOf(x).filter((l) => l.id !== id),
      pages: x.pages.map((p) => ({ ...p, frames: p.frames.map((f) => (layerOf(x, f).id === id ? { ...f, layer: to } : f)) })),
    }));
    if (active === id) setActive(to);
  }
  /** Ebene an die Stelle von target (in der Anzeige: darüber) */
  function moveLayer(id: string, target: string) {
    if (id === target || id === 'bg' || id === 'fg') return;
    setLayers((ls) => {
      const a = ls.find((l) => l.id === id)!;
      const rest = ls.filter((l) => l.id !== id);
      const t = rest.findIndex((l) => l.id === target);
      rest.splice(t + 1, 0, a);
      return rest;
    });
  }
  /** Rahmen auf eine Ebene legen (ganz nach vorn) oder über einen anderen Rahmen */
  function moveFrame(fid: string | string[], to: { layer: string; above?: string }) {
    const ids = new Set(Array.isArray(fid) ? fid : [fid]);
    change((x) => {
      const ls = layersOf(x);
      return {
        ...x,
        layers: ls,
        pages: x.pages.map((p) => {
          const fs = p.frames.filter((q) => ids.has(q.id));
          if (!fs.length || (to.above && ids.has(to.above))) return p;
          const rest = p.frames.filter((q) => !ids.has(q.id));
          const moved = fs.map((f) => ({ ...f, layer: to.layer }));
          let at = rest.length;
          if (to.above) {
            const t = rest.findIndex((q) => q.id === to.above);
            if (t >= 0) at = t + 1;
          }
          rest.splice(at, 0, ...moved);
          return { ...p, frames: rest };
        }),
      };
    });
  }
  function moveSelectionTo(layer: string) {
    const ids = new Set(sel);
    change((x) => ({ ...x, layers: layersOf(x), pages: x.pages.map((p) => ({ ...p, frames: p.frames.map((f) => (ids.has(f.id) ? { ...f, layer } : f)) })) }));
  }

  const groupName = (gid: string) => d.groups?.[gid] ?? 'Gruppe';
  function renameGroup(gid: string, name: string) {
    const n = name.trim();
    if (n) change((x) => ({ ...x, groups: { ...x.groups, [gid]: n } }));
  }
  function setAll(fs: Frame[], p: Partial<Frame>) {
    const ids = new Set(fs.map((f) => f.id));
    change((x) => ({ ...x, pages: x.pages.map((pg) => ({ ...pg, frames: pg.frames.map((q) => (ids.has(q.id) ? { ...q, ...p } : q)) })) }));
  }
  /** Rahmen einer Ebene (oben zuerst) als Einträge: einzelne Rahmen und Gruppen an der Stelle ihres obersten Teils */
  function entries(frames: Frame[]): ({ kind: 'frame'; f: Frame } | { kind: 'group'; gid: string; fs: Frame[] })[] {
    const out: ({ kind: 'frame'; f: Frame } | { kind: 'group'; gid: string; fs: Frame[] })[] = [];
    const done = new Set<string>();
    for (const f of frames) {
      if (!f.grp) out.push({ kind: 'frame', f });
      else if (!done.has(f.grp)) {
        done.add(f.grp);
        out.push({ kind: 'group', gid: f.grp, fs: frames.filter((q) => q.grp === f.grp) });
      }
    }
    return out;
  }
  function frameRow(f: Frame, l: Layer, color: string, inGroup: boolean) {
    const [ic, name] = frameName(f);
    return (
      <div
        key={f.id}
        className={`${st.layerFrame} ${inGroup ? st.layerInGroup : ''} ${sel.includes(f.id) ? st.listOn : ''} ${f.hidden ? st.listHidden : ''}`}
        draggable
        onDragStart={(e) => (e.stopPropagation(), setDrag({ kind: 'frame', id: f.id }))}
        onDragEnd={() => setDrag(null)}
        onDragOver={(e) => drag?.kind === 'frame' && (e.preventDefault(), e.stopPropagation())}
        onDrop={(e) => {
          if (drag?.kind !== 'frame') return;
          e.preventDefault();
          e.stopPropagation();
          setOver(null);
          moveFrame(drag.ids ?? drag.id, { layer: l.id, above: f.id });
          setDrag(null);
        }}
        onClick={(e) => !l.locked && select(cur, f.id, e.shiftKey)}
        title={l.locked ? `${name} (Ebene gesperrt)` : `${name} (Doppelklick: umbenennen)`}
      >
        <span className={st.layerStripe} style={{ background: color }} />
        <Ico n={ic} size={14} />
        {rename === f.id ? (
          <input
            autoFocus
            defaultValue={name}
            className={st.layerName}
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => {
              const v = e.target.value.trim();
              const auto = frameName({ ...f, name: undefined })[1];
              setAll([f], { name: v && v !== auto ? v : undefined });
              setRename(null);
            }}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && (e.currentTarget as HTMLInputElement).blur()}
          />
        ) : (
          <span className={st.listText} onDoubleClick={(e) => (e.stopPropagation(), setRename(f.id))}>
            {name}
          </span>
        )}
        <button className={st.layerBtn} onClick={(e) => (e.stopPropagation(), setAll([f], { hidden: !f.hidden || undefined }))} title={f.hidden ? 'Einblenden' : 'Ausblenden'}>
          <Ico n={f.hidden ? EYE_OFF : EYE} size={13} />
        </button>
        <button className={st.layerBtn} onClick={(e) => (e.stopPropagation(), setAll([f], { locked: !f.locked || undefined }))} title={f.locked ? 'Entsperren' : 'Sperren'}>
          <Ico n={f.locked ? LOCK : UNLOCK} size={13} />
        </button>
      </div>
    );
  }

  return (
    <div className={st.layers}>
      <div className={st.layersHead}>
        <span>Ebenen</span>
        <span style={{ flex: 1 }} />
        <button onClick={add} title="Neue Ebene über allen anderen">
          +
        </button>
      </div>
      {[...layers].reverse().map((l) => {
        const frames = page ? [...page.frames].filter((f) => layerOf(d, f).id === l.id).reverse() : [];
        const isOpen = open[l.id] ?? layers.length < 3;
        const color = l.color ?? LAYER_COLORS[0];
        return (
          <div
            key={l.id}
            className={`${st.layer} ${over === l.id ? st.layerOver : ''}`}
            onDragOver={(e) => drag && (e.preventDefault(), setOver(l.id))}
            onDragLeave={() => setOver((o) => (o === l.id ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              if (!drag) return;
              if (drag.kind === 'layer') moveLayer(drag.id, l.id);
              else moveFrame(drag.ids ?? drag.id, { layer: l.id });
              setDrag(null);
            }}
          >
            <div className={`${st.layerRow} ${active === l.id ? st.layerActive : ''}`} draggable onDragStart={() => setDrag({ kind: 'layer', id: l.id })} onDragEnd={() => setDrag(null)} onClick={() => setActive(l.id)} title="Klick: neue Rahmen kommen auf diese Ebene. Ziehen ordnet um.">
              <button className={st.layerCaret} onClick={(e) => (e.stopPropagation(), setOpen((o) => ({ ...o, [l.id]: !isOpen })))} aria-label={isOpen ? 'Zuklappen' : 'Aufklappen'}>
                {isOpen ? '▾' : '▸'}
              </button>
              <span className={st.layerDot} style={{ background: color }} />
              {rename === l.id ? (
                <input
                  autoFocus
                  defaultValue={l.name}
                  className={st.layerName}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => (patch(l.id, { name: e.target.value.trim() || l.name }), setRename(null))}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && (e.currentTarget as HTMLInputElement).blur()}
                />
              ) : (
                <span className={st.layerName} onDoubleClick={(e) => (e.stopPropagation(), !FIXED_LAYERS.has(l.id) && setRename(l.id))} title={l.id === 'bg' ? 'Hinter dem Text; Text fließt darüber hinweg' : l.id === 'fg' ? 'Vor dem Text' : l.id === 'base' ? 'Die normale Ebene für Text' : 'Doppelklick: umbenennen'}>
                  {l.name}
                </span>
              )}
              <small>{frames.length || ''}</small>
              {sel.length > 0 && (
                <button className={st.layerBtn} onClick={(e) => (e.stopPropagation(), moveSelectionTo(l.id))} title="Gewählte Rahmen auf diese Ebene legen">
                  ⇥
                </button>
              )}
              <button className={st.layerBtn} onClick={(e) => (e.stopPropagation(), patch(l.id, { hidden: !l.hidden || undefined }))} title={l.hidden ? 'Einblenden' : 'Ausblenden (auch nicht im Druck)'}>
                <Ico n={l.hidden ? EYE_OFF : EYE} size={14} />
              </button>
              <button className={st.layerBtn} onClick={(e) => (e.stopPropagation(), patch(l.id, { locked: !l.locked || undefined }))} title={l.locked ? 'Entsperren' : 'Sperren: Rahmen lassen sich nicht wählen'}>
                <Ico n={l.locked ? LOCK : UNLOCK} size={14} />
              </button>
              {!FIXED_LAYERS.has(l.id) && (
                <button className={st.layerBtn} onClick={(e) => (e.stopPropagation(), remove(l.id))} title="Ebene löschen; ihre Rahmen kommen auf die Textebene">
                  ×
                </button>
              )}
            </div>
            {isOpen && (
              <div className={`${st.layerFrames} ${l.hidden ? st.listHidden : ''}`}>
                {!frames.length && <div className={st.listEmpty}>auf dieser Seite leer</div>}
                {entries(frames).map((en) =>
                  en.kind === 'frame' ? (
                    frameRow(en.f, l, color, false)
                  ) : (
                    <div key={en.gid} className={st.layerGroup}>
                      <div
                        className={`${st.layerFrame} ${st.layerGroupRow} ${en.fs.every((f) => sel.includes(f.id)) ? st.listOn : ''} ${en.fs.every((f) => f.hidden) ? st.listHidden : ''}`}
                        draggable
                        onDragStart={(e) => (e.stopPropagation(), setDrag({ kind: 'frame', id: en.fs[0].id, ids: en.fs.map((f) => f.id) }))}
                        onDragEnd={() => setDrag(null)}
                        onClick={(e) => !l.locked && selectMany(cur, en.fs.map((f) => f.id), e.shiftKey)}
                        title={`${groupName(en.gid)}: Klick wählt alle ${en.fs.length} Teile, Doppelklick auf den Namen benennt um`}
                      >
                        <span className={st.layerStripe} style={{ background: color }} />
                        <button className={st.layerCaret} onClick={(e) => (e.stopPropagation(), setGOpen((o) => ({ ...o, [en.gid]: !(o[en.gid] ?? true) })))} aria-label={(gOpen[en.gid] ?? true) ? 'Gruppe zuklappen' : 'Gruppe aufklappen'}>
                          {(gOpen[en.gid] ?? true) ? '▾' : '▸'}
                        </button>
                        <Ico n={GROUP} size={14} />
                        {rename === en.gid ? (
                          <input
                            autoFocus
                            defaultValue={groupName(en.gid)}
                            className={st.layerName}
                            onClick={(e) => e.stopPropagation()}
                            onBlur={(e) => (renameGroup(en.gid, e.target.value), setRename(null))}
                            onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && (e.currentTarget as HTMLInputElement).blur()}
                          />
                        ) : (
                          <span className={st.listText} onDoubleClick={(e) => (e.stopPropagation(), setRename(en.gid))}>
                            <b>{groupName(en.gid)}</b>
                          </span>
                        )}
                        <small>{en.fs.length}</small>
                        <button className={st.layerBtn} onClick={(e) => (e.stopPropagation(), exportGroup(en.fs.map((f) => f.id)))} title="Gruppe als SVG-Datei speichern">
                          <Ico n={SVG_DL} size={13} />
                        </button>
                        <button className={st.layerBtn} onClick={(e) => (e.stopPropagation(), setAll(en.fs, { hidden: !en.fs.every((f) => f.hidden) || undefined }))} title={en.fs.every((f) => f.hidden) ? 'Gruppe einblenden' : 'Gruppe ausblenden'}>
                          <Ico n={en.fs.every((f) => f.hidden) ? EYE_OFF : EYE} size={13} />
                        </button>
                        <button className={st.layerBtn} onClick={(e) => (e.stopPropagation(), setAll(en.fs, { locked: !en.fs.every((f) => f.locked) || undefined }))} title={en.fs.every((f) => f.locked) ? 'Gruppe entsperren' : 'Gruppe sperren'}>
                          <Ico n={en.fs.every((f) => f.locked) ? LOCK : UNLOCK} size={13} />
                        </button>
                      </div>
                      {(gOpen[en.gid] ?? true) && en.fs.map((f) => frameRow(f, l, color, true))}
                    </div>
                  ),
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
