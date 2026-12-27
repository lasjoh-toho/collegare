'use client';
/**
 * Freistellen (Wunsch Jo, 22. Dezember 2026; seit 26. Dezember gemeinsam mit Bento und Pinnwand): Hintergrund und
 * andere Teile eines Bildes durchsichtig machen, direkt auf dem Bild vor dem echten Hintergrund, mit Kontrollrahmen
 * (Kontrastfarbe, ganz oder Lupe) und Wechsel in ein großes Fenster. Die Werkzeuge stecken im gemeinsamen
 * Freistell-Kern public/freistellen/freistellen.js (MIT, ohne Framework); er wird erst beim ersten Freistellen geladen.
 */
import { useEffect, useRef } from 'react';
import { BASE_PATH } from '@/lib/api';

export type FreistellResult = { src: string; ar: number; mask: string; trim: { x: number; y: number; w: number; h: number }; changed: boolean };
type Rect = { left: number; top: number; width: number; height: number };
type Kern = {
  version: string;
  open: (o: { src: string; target?: HTMLElement; page?: HTMLElement; title?: string; trim?: boolean; side?: () => Rect | null }) => Promise<FreistellResult | null>;
};
declare global {
  interface Window {
    AgFreistellen?: Kern;
  }
}

const KERN_VERSION = '1.1.0';

/**
 * Rechte Seitenleiste des Editors für Kontrollrahmen und Einstellungen (Jo, 27. Dezember 2026: Spezialwerkzeuge nicht
 * ins Menüband, in die Seitenleiste). Offene Seitenleiste: [data-tool-side]; sonst ein Streifen rechts im Arbeitsbereich
 * [data-tool-area].
 */
export function toolSide(): Rect | null {
  const s = document.querySelector<HTMLElement>('[data-tool-side]');
  if (s) {
    const r = s.getBoundingClientRect();
    if (r.width > 160) return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  const a = document.querySelector<HTMLElement>('[data-tool-area]')?.getBoundingClientRect();
  if (!a) return null;
  const w = Math.min(300, a.width / 3);
  return { left: a.right - w, top: a.top, width: w, height: a.height };
}
let loading: Promise<Kern> | null = null;

/** lädt den Freistell-Kern einmal (Browser behalten ihn über ?v=) */
export function loadFreistellen(): Promise<Kern> {
  if (window.AgFreistellen) return Promise.resolve(window.AgFreistellen);
  if (!loading) {
    loading = new Promise<Kern>((res, rej) => {
      const s = document.createElement('script');
      s.src = `${BASE_PATH}/freistellen/freistellen.js?v=${KERN_VERSION}`;
      s.charset = 'utf-8';
      s.onload = () => (window.AgFreistellen ? res(window.AgFreistellen) : rej(new Error('Freistellen ließ sich nicht laden.')));
      s.onerror = () => {
        loading = null;
        rej(new Error('Freistellen ließ sich nicht laden.'));
      };
      document.head.appendChild(s);
    });
  }
  return loading;
}

/**
 * Öffnet das Freistellen, sobald die Komponente erscheint. target liefert das Element, das das Bild auf der Seite
 * zeigt; ohne target (oder wenn es fehlt) öffnet sich das Fenster ohne Umgebung.
 */
export function Freisteller({ src, target, page, onApply, onCancel }: { src: string; target?: () => HTMLElement | null | undefined; page?: () => HTMLElement | null | undefined; onApply: (r: FreistellResult) => void; onCancel: () => void }) {
  const cb = useRef({ onApply, onCancel });
  cb.current = { onApply, onCancel };
  useEffect(() => {
    let live = true;
    loadFreistellen()
      .then((k) => k.open({ src, target: target?.() ?? undefined, page: page?.() ?? undefined, side: toolSide }))
      .then(
        (r) => live && (r ? cb.current.onApply(r) : cb.current.onCancel()),
        (e) => {
          if (!live) return;
          alert(String(e?.message ?? e));
          cb.current.onCancel();
        },
      );
    return () => {
      live = false;
    };
    // nur beim Öffnen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
