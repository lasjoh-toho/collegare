'use client';
/**
 * Menüband ohne zweite Zeile (Wunsch Jo, 23. Dezember 2026): Wird das Band zu schmal, staucht es sich von rechts nach
 * links in drei Stufen, wie in Word: 1 kleine Knöpfe nur mit Symbol, 2 große Knöpfe klein, 3 Gruppe als Knopf mit
 * Klappfeld. Die Gruppen tragen `data-group`; die Stufe steht in `data-fit`, die Gestaltung im CSS des Editors.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

export function useRibbonFit(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let busy = false;
    const fit = () => {
      if (busy) return;
      busy = true;
      const gs = [...el.querySelectorAll<HTMLElement>('[data-group]')];
      for (const g of gs) g.removeAttribute('data-fit');
      const over = () => el.scrollWidth > el.clientWidth + 1;
      outer: for (const lv of ['1', '2', '3'])
        for (let i = gs.length - 1; i >= 0; i--) {
          if (!over()) break outer;
          gs[i].setAttribute('data-fit', lv);
        }
      busy = false;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const mo = new MutationObserver(fit);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [ref]);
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
