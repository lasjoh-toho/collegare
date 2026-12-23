'use client';
/**
 * Ebenen (Wunsch Jo, 23. Dezember 2026: „Collegare braucht dringend ein Layer-Management, in einer Seitenleiste,
 * auch als Kombi mit dem Navigator, wahlweise links oder rechts“). Ebenen gelten für das ganze Dokument; unter jeder
 * Ebene stehen ihre Rahmen auf der aktuellen Seite, oben liegt vorn. Ziehen ordnet Ebenen und Rahmen um und
 * verschiebt Rahmen auf eine andere Ebene.
 */
import { useState } from 'react';
import { Ico } from '@/components/RibbonKit';
import { BASE_LAYER, LAYER_COLORS, layerOf, layersOf, uid, type Frame, type Layer, type LayoutDoc } from '@/lib/layout';
import st from './layout.module.css';

type Props = {
  d: LayoutDoc;
  cur: number;
  sel: string[];
  active: string;
  setActive: (id: string) => void;
  change: (fn: (d: LayoutDoc) => LayoutDoc) => void;
  select: (pi: number, fid: string, add: boolean) => void;
  frameName: (f: Frame) => [string, string];
};

const EYE = '<svg viewBox="0 0 16 16"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="2.2" fill="currentColor"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 16 16"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z" fill="none" stroke="currentColor" stroke-width="1.3" opacity=".45"/><path d="M2.5 13.5l11-11" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
const LOCK = '<svg viewBox="0 0 16 16"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2" fill="currentColor"/><path d="M5.5 7V5.2a2.5 2.5 0 015 0V7" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
const UNLOCK = '<svg viewBox="0 0 16 16" opacity=".35"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M5.5 7V5.2a2.5 2.5 0 015-.6" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';

export function LayersPanel({ d, cur, sel, active, setActive, change, select, frameName }: Props) {
  const layers = layersOf(d);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [rename, setRename] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ kind: 'layer' | 'frame'; id: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const page = d.pages[cur];

  /** Ebenen ändern; beim ersten Mal wird die bisher einzige Ebene festgeschrieben */
  const setLayers = (fn: (ls: Layer[]) => Layer[]) => change((x) => ({ ...x, layers: fn(x.layers?.length ? x.layers : [BASE_LAYER]) }));
  const patch = (id: string, p: Partial<Layer>) => setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, ...p } : l)));
  function add() {
    const id = uid();
    const n = layers.length + 1;
    setLayers((ls) => [...ls, { id, name: `Ebene ${n}`, color: LAYER_COLORS[(n - 1) % LAYER_COLORS.length] }]);
    setActive(id);
    setOpen((o) => ({ ...o, [id]: true }));
  }
  function remove(id: string) {
    if (layers.length < 2) return;
    const i = layers.findIndex((l) => l.id === id);
    const to = layers[i > 0 ? i - 1 : 1].id;
    change((x) => ({
      ...x,
      layers: layersOf(x).filter((l) => l.id !== id),
      pages: x.pages.map((p) => ({ ...p, frames: p.frames.map((f) => (layerOf(x, f).id === id ? { ...f, layer: to } : f)) })),
    }));
    if (active === id) setActive(to);
  }
  /** Ebene an die Stelle von target (in der Anzeige: darüber) */
  function moveLayer(id: string, target: string) {
    if (id === target) return;
    setLayers((ls) => {
      const a = ls.find((l) => l.id === id)!;
      const rest = ls.filter((l) => l.id !== id);
      const t = rest.findIndex((l) => l.id === target);
      rest.splice(t + 1, 0, a);
      return rest;
    });
  }
  /** Rahmen auf eine Ebene legen (ganz nach vorn) oder über einen anderen Rahmen */
  function moveFrame(fid: string, to: { layer: string; above?: string }) {
    change((x) => {
      const ls = x.layers?.length ? x.layers : [BASE_LAYER];
      return {
        ...x,
        layers: ls,
        pages: x.pages.map((p) => {
          const f = p.frames.find((q) => q.id === fid);
          if (!f) return p;
          const rest = p.frames.filter((q) => q.id !== fid);
          const moved = { ...f, layer: to.layer };
          let at = rest.length;
          if (to.above) {
            const t = rest.findIndex((q) => q.id === to.above);
            if (t >= 0) at = t + 1;
          }
          rest.splice(at, 0, moved);
          return { ...p, frames: rest };
        }),
      };
    });
  }
  function moveSelectionTo(layer: string) {
    const ids = new Set(sel);
    change((x) => ({ ...x, layers: x.layers?.length ? x.layers : [BASE_LAYER], pages: x.pages.map((p) => ({ ...p, frames: p.frames.map((f) => (ids.has(f.id) ? { ...f, layer } : f)) })) }));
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
              else moveFrame(drag.id, { layer: l.id });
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
                <span className={st.layerName} onDoubleClick={(e) => (e.stopPropagation(), setRename(l.id))} title="Doppelklick: umbenennen">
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
              {layers.length > 1 && (
                <button className={st.layerBtn} onClick={(e) => (e.stopPropagation(), remove(l.id))} title="Ebene löschen; ihre Rahmen kommen auf die Ebene darunter">
                  ×
                </button>
              )}
            </div>
            {isOpen && (
              <div className={`${st.layerFrames} ${l.hidden ? st.listHidden : ''}`}>
                {!frames.length && <div className={st.listEmpty}>auf dieser Seite leer</div>}
                {frames.map((f) => {
                  const [ic, name] = frameName(f);
                  return (
                    <div
                      key={f.id}
                      className={`${st.layerFrame} ${sel.includes(f.id) ? st.listOn : ''} ${f.hidden ? st.listHidden : ''}`}
                      draggable
                      onDragStart={(e) => (e.stopPropagation(), setDrag({ kind: 'frame', id: f.id }))}
                      onDragEnd={() => setDrag(null)}
                      onDragOver={(e) => drag?.kind === 'frame' && (e.preventDefault(), e.stopPropagation())}
                      onDrop={(e) => {
                        if (drag?.kind !== 'frame') return;
                        e.preventDefault();
                        e.stopPropagation();
                        setOver(null);
                        moveFrame(drag.id, { layer: l.id, above: f.id });
                        setDrag(null);
                      }}
                      onClick={(e) => !l.locked && select(cur, f.id, e.shiftKey)}
                      title={l.locked ? `${name} (Ebene gesperrt)` : name}
                    >
                      <span className={st.layerStripe} style={{ background: color }} />
                      <Ico n={ic} size={14} />
                      <span className={st.listText}>{name}</span>
                      <button className={st.layerBtn} onClick={(e) => (e.stopPropagation(), change((x) => ({ ...x, pages: x.pages.map((p) => ({ ...p, frames: p.frames.map((q) => (q.id === f.id ? { ...q, hidden: !q.hidden || undefined } : q)) })) })))} title={f.hidden ? 'Einblenden' : 'Ausblenden'}>
                        <Ico n={f.hidden ? EYE_OFF : EYE} size={13} />
                      </button>
                      <button className={st.layerBtn} onClick={(e) => (e.stopPropagation(), change((x) => ({ ...x, pages: x.pages.map((p) => ({ ...p, frames: p.frames.map((q) => (q.id === f.id ? { ...q, locked: !q.locked || undefined } : q)) })) })))} title={f.locked ? 'Entsperren' : 'Sperren'}>
                        <Ico n={f.locked ? LOCK : UNLOCK} size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
