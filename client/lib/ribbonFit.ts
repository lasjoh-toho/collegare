'use client';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
/**
 * Menüband ohne zweite Zeile. Erste Fassung (Jo, 23. Dezember 2026): stauchen in drei Stufen. Neues Konzept (Jo,
 * 25. Dezember 2026: „das Menüband wird nie zweizeilig, sondern von links nach rechts scrollbar. Rechts entsteht dann
 * ein Pfeil.“): Knöpfe behalten ihre Größe; passt das Band nicht, lässt es sich seitlich schieben, mit Pfeilen rechts
 * (und links, sobald geschoben), mit dem Mausrad und mit dem Finger.
 *
 * Geschoben wird mit transform statt mit einem Scroll-Container: so bleiben die Klappmenüs unter dem Band sichtbar
 * (overflow-x: clip schneidet nur seitlich ab).
 */
export type RibbonScroll = { left: boolean; right: boolean; go: (dir: -1 | 1) => void };

export function useRibbonFit(ref: RefObject<HTMLElement | null>): RibbonScroll {
  const [st, setSt] = useState({ left: false, right: false });
  const x = useRef(0);
  const apply = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.overflowX = 'clip';
    el.style.flexWrap = 'nowrap';
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    const kids = () => [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement && !c.hasAttribute('data-rib-arrow'));
    const width = () => {
      const ks = kids();
      if (!ks.length) return 0;
      const last = ks[ks.length - 1];
      return last.offsetLeft + last.offsetWidth + 8;
    };
    const set = () => {
      const max = Math.max(0, width() - el.clientWidth);
      x.current = Math.max(0, Math.min(max, x.current));
      for (const k of kids()) ((k.style.flexShrink = '0'), (k.style.transform = x.current ? `translateX(${-x.current}px)` : ''));
      const n = { left: x.current > 1, right: x.current < max - 1 };
      setSt((o) => (o.left === n.left && o.right === n.right ? o : n));
    };
    apply.current = set;
    let busy = false;
    const fit = () => {
      if (busy) return;
      busy = true;
      // alte Stauchung (erste Fassung) entfernen
      for (const g of el.querySelectorAll<HTMLElement>('[data-fit]')) g.removeAttribute('data-fit');
      set();
      busy = false;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const mo = new MutationObserver(fit);
    mo.observe(el, { childList: true, subtree: false });
    // Mausrad: senkrechtes Drehen schiebt seitlich, wenn das Band übersteht
    const wheel = (e: WheelEvent) => {
      if (width() <= el.clientWidth + 1) return;
      if ((e.target as Element).closest?.('[role=menu]')) return;
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!d) return;
      e.preventDefault();
      x.current += d;
      set();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    // Finger: wischen
    let touch: { x0: number; s0: number; id: number } | null = null;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || (e.target as Element).closest?.('[role=menu]')) return;
      touch = { x0: e.clientX, s0: x.current, id: e.pointerId };
    };
    const move = (e: PointerEvent) => {
      if (!touch || e.pointerId !== touch.id) return;
      x.current = touch.s0 - (e.clientX - touch.x0);
      set();
    };
    const up = () => (touch = null);
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    // Fokus mit der Tastatur: sichtbaren Knopf ins Band holen
    const focus = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      if (!t || t.closest('[role=menu]')) return;
      const r = t.getBoundingClientRect(), b = el.getBoundingClientRect();
      if (r.right > b.right - 28) ((x.current += r.right - b.right + 40), set());
      else if (r.left < b.left + 28) ((x.current -= b.left - r.left + 40), set());
    };
    el.addEventListener('focusin', focus);
    return () => {
      ro.disconnect();
      mo.disconnect();
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      el.removeEventListener('focusin', focus);
    };
  }, [ref]);
  return {
    ...st,
    go: (dir) => {
      const el = ref.current;
      if (!el) return;
      x.current += dir * Math.max(120, el.clientWidth * 0.6);
      apply.current();
    },
  };
}

/** Auf- und Zuklappen einer gestauchten Gruppe; schließt bei Klick daneben und mit Esc */
export function useGroupFold() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.('[role=menu]') && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return { open, setOpen, ref };
}
