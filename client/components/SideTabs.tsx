'use client';
/**
 * Reiter der Seitenleisten (Wunsch Jo, 25. Dezember 2026: „kann ich die Reiter in den Seitenleisten so anordnen wie
 * nötig? Und kann ich die Wörter durch Symbole ersetzen?“).
 *
 * - Ziehen ordnet die Reiter um; die Reihenfolge merkt sich das Gerät je Leiste.
 * - „Symbole statt Wörter“ gilt für alle Seitenleisten; der Name steht dann im Tooltip.
 * Beides liegt im Browser (localStorage cg-reiter), nicht im Dokument.
 */
import { useEffect, useRef, useState } from 'react';
import { Ico } from './RibbonKit';
import st from './sideTabs.module.css';

export type SideTabDef = { k: string; label: string; icon: string; ctx?: boolean };
type Prefs = { icons?: boolean; order?: Record<string, string[]> };
const KEY = 'cg-reiter';
const EV = 'cg-reiter';

function read(): Prefs {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') as Prefs;
  } catch {
    return {};
  }
}
function write(p: Prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* privates Fenster: dann eben nur für jetzt */
  }
  window.dispatchEvent(new Event(EV));
}
function usePrefs(): [Prefs, (fn: (p: Prefs) => Prefs) => void] {
  const [p, setP] = useState<Prefs>({});
  useEffect(() => {
    const up = () => setP(read());
    up();
    window.addEventListener(EV, up);
    window.addEventListener('storage', up);
    return () => {
      window.removeEventListener(EV, up);
      window.removeEventListener('storage', up);
    };
  }, []);
  return [p, (fn) => write(fn(read()))];
}

/** Reihenfolge nach der gespeicherten; neue Reiter (z. B. Kontextreiter) hinten in ihrer eigenen Reihenfolge */
function sortTabs(tabs: SideTabDef[], order: string[] | undefined): SideTabDef[] {
  if (!order?.length) return tabs;
  const at = (k: string) => {
    const i = order.indexOf(k);
    return i < 0 ? 1000 + tabs.findIndex((t) => t.k === k) : i;
  };
  return [...tabs].sort((a, b) => at(a.k) - at(b.k));
}

export function SideTabs({
  id,
  tabs,
  active,
  onPick,
  cls,
  label,
  iconWithLabel,
}: {
  /** Name der Leiste, unter dem die Reihenfolge gespeichert wird */
  id: string;
  tabs: SideTabDef[];
  active: string;
  onPick: (k: string) => void;
  /** Klassen des Editors: Leiste, Reiter, aktiver Reiter, Kontextreiter */
  cls: { bar: string; tab: string; on: string; ctx?: string };
  label: string;
  /** auch bei Wörtern das Symbol davor zeigen */
  iconWithLabel?: boolean;
}) {
  const [prefs, setPrefs] = usePrefs();
  // Umstellen mit Zeiger (Maus, Stift, Finger): erst ab 6 px Bewegung, danach kein Klick
  const [drag, setDrag] = useState<string | null>(null);
  const start = useRef<{ k: string; x: number; y: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);
  const overRef = useRef<{ k: string; after: boolean } | null>(null);
  const [over, setOver] = useState<{ k: string; after: boolean } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const icons = !!prefs.icons;
  const list = sortTabs(tabs, prefs.order?.[id]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const s0 = start.current;
      if (!s0) return;
      if (!s0.moved && Math.hypot(e.clientX - s0.x, e.clientY - s0.y) < 6) return;
      if (!s0.moved) ((s0.moved = true), setDrag(s0.k));
      const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-tab-k]');
      const k = el?.dataset.tabK;
      if (!el || !k || !list.some((t) => t.k === k)) return ((overRef.current = null), setOver(null));
      const r = el.getBoundingClientRect();
      const o = { k, after: e.clientX > r.left + r.width / 2 };
      overRef.current = o;
      setOver(o);
    };
    const up = () => {
      const s0 = start.current;
      start.current = null;
      if (!s0?.moved) return;
      justDragged.current = true;
      setTimeout(() => (justDragged.current = false), 0);
      const o = overRef.current;
      if (o) drop(s0.k, o.k, o.after);
      overRef.current = null;
      setDrag(null);
      setOver(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  });
  const drop = (drag: string, target: string, after: boolean) => {
    if (drag === target) return;
    const keys = list.map((t) => t.k).filter((k) => k !== drag);
    const i = keys.indexOf(target);
    keys.splice(after ? i + 1 : i, 0, drag);
    // bekannte Reihenfolge anderer (gerade nicht sichtbarer) Kontextreiter behalten
    const old = prefs.order?.[id] ?? [];
    const rest = old.filter((k) => !keys.includes(k));
    setPrefs((p) => ({ ...p, order: { ...p.order, [id]: [...keys, ...rest] } }));
  };
  return (
    <div className={`${cls.bar} ${st.bar} ${icons ? st.iconsOnly : ''}`} role="tablist" aria-label={label}>
      {list.map((t) => (
        <button
          key={t.k}
          role="tab"
          aria-selected={active === t.k}
          aria-label={t.label}
          className={`${cls.tab} ${active === t.k ? cls.on : ''} ${t.ctx && cls.ctx ? cls.ctx : ''} ${drag === t.k ? st.dragging : ''} ${over?.k === t.k ? (over.after ? st.dropAfter : st.dropBefore) : ''}`}
          onClick={() => onPick(t.k)}
          title={icons ? `${t.label} (ziehen zum Umstellen)` : 'Ziehen zum Umstellen'}
          data-tab-k={t.k}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            start.current = { k: t.k, x: e.clientX, y: e.clientY, moved: false };
          }}
          onClickCapture={(e) => {
            // nach dem Ziehen kein Klick
            if (justDragged.current) {
              e.stopPropagation();
              e.preventDefault();
              justDragged.current = false;
            }
          }}
        >
          {(icons || iconWithLabel) && <Ico n={t.icon} size={16} />}
          {!icons && <span>{t.label}</span>}
        </button>
      ))}
      <div className={st.more} ref={menuRef}>
        <button
          className={st.moreBtn}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu((m) => (m ? null : { x: Math.max(8, Math.min(window.innerWidth - 230, r.right - 220)), y: r.bottom + 4 }));
          }}
          title="Reiter einstellen"
          aria-label="Reiter einstellen"
          aria-expanded={!!menu}
        >
          ⋯
        </button>
        {menu && (
          <div className={st.menu} role="menu" style={{ left: menu.x, top: menu.y }}>
            <label className={st.item}>
              <input type="checkbox" checked={icons} onChange={() => setPrefs((p) => ({ ...p, icons: !p.icons }))} /> Symbole statt Wörter
            </label>
            <button className={st.item} disabled={!prefs.order?.[id]} onClick={() => (setPrefs((p) => ({ ...p, order: { ...p.order, [id]: [] } })), setMenu(null))}>
              Reihenfolge zurücksetzen
            </button>
            <div className={st.note}>Reiter ziehen, um sie umzustellen. Gilt auf diesem Gerät.</div>
          </div>
        )}
      </div>
    </div>
  );
}
