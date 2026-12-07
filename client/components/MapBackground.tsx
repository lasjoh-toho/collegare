'use client';
/**
 * Hintergrundbild hinter der Mindmap (Wunsch Jo, 7. Dezember 2026), z. B. eine Karte, ein Foto der Tafel oder ein
 * Schaubild, auf dem die Ideen liegen. Liegt in der verschobenen und skalierten Fläche ganz hinten; Lage und Breite
 * gelten je Ansicht (Äste bzw. Karten). Nur im Modus „Bild anpassen“ lässt es sich ziehen und an der Ecke vergrößern,
 * sonst gehen alle Klicks hindurch.
 */
import { useRef, useState } from 'react';
import { API_URL, BASE_PATH } from '@/lib/api';
import type { MapBg, MapBgPlace, MapOp } from '@/lib/types';
import { Icon } from './Icon';
import s from './mapbackground.module.css';

export type BgView = 'aeste' | 'karten';

/** Navigation der Fläche, von der jeweiligen Ansicht bereitgestellt (Knopf „Navigation“ oben rechts) */
export interface MapNav {
  /** um den Faktor f vergrößern (Mitte bleibt) */
  zoom: (f: number) => void;
  /** Maßstab setzen (1 = 100 %) */
  scale: (k: number) => void;
  fit: () => void;
  k: number;
}

/** Hintergrund, wie ihn die Seite an beide Ansichten gibt */
export interface BgHook {
  bg: MapBg;
  src: string;
  /** Modus „Bild anpassen“: ziehen und an der Ecke vergrößern */
  edit: boolean;
}

export const bgSrc = (projectId: number, file: string) => `${API_URL}${BASE_PATH}/api/projects/${projectId}/mindmap/bild?file=${encodeURIComponent(file)}`;

export function MapBackground({ hook, view, k, send }: { hook: BgHook; view: BgView; k: number; send: (op: MapOp) => Promise<boolean> }) {
  const { bg, src, edit } = hook;
  const [live, setLive] = useState<MapBgPlace | null>(null);
  const g = useRef<{ kind: 'move' | 'size'; sx: number; sy: number; p: MapBgPlace } | null>(null);
  const place = live ?? bg[view];
  const h = place.w / bg.ratio;

  const down = (kind: 'move' | 'size') => (e: React.PointerEvent) => {
    if (!edit) return;
    e.stopPropagation();
    e.preventDefault();
    g.current = { kind, sx: e.clientX, sy: e.clientY, p: bg[view] };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = g.current;
    if (!d) return;
    const dx = (e.clientX - d.sx) / k;
    const dy = (e.clientY - d.sy) / k;
    if (d.kind === 'move') setLive({ ...d.p, x: Math.round(d.p.x + dx), y: Math.round(d.p.y + dy) });
    // an der Ecke: Seitenverhältnis bleibt, die linke obere Ecke bleibt stehen
    else setLive({ ...d.p, w: Math.round(Math.max(80, Math.min(40_000, d.p.w + Math.max(dx, dy * bg.ratio)))) });
  };
  const up = (e: React.PointerEvent) => {
    e.stopPropagation();
    const d = g.current;
    g.current = null;
    if (!d || !live) return setLive(null);
    void send({ type: 'bg', bg: { ...bg, [view]: live } }).then(() => setLive(null));
  };

  return (
    <div
      className={`${s.bg} ${edit ? s.edit : ''}`}
      style={{ left: place.x, top: place.y, width: place.w, height: h }}
      data-ui={edit ? '' : undefined}
      data-bg
      onPointerDown={down('move')}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => ((g.current = null), setLive(null))}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" draggable={false} style={{ opacity: bg.opacity }} />
      {edit && <span className={s.corner} title="Größe ändern" onPointerDown={down('size')} onPointerMove={move} onPointerUp={up} />}
    </div>
  );
}

/** Bild verkleinern, bevor es hochgeladen wird (lange Kante höchstens 2400 Pixel); liefert Datei und Seitenverhältnis */
export async function prepareImage(f: File): Promise<{ blob: Blob; ratio: number }> {
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Das Bild lässt sich nicht lesen'));
      i.src = url;
    });
    const ratio = img.naturalWidth / Math.max(1, img.naturalHeight);
    const max = 2400;
    const big = Math.max(img.naturalWidth, img.naturalHeight);
    if (big <= max && f.size <= 4 * 1024 * 1024 && f.type !== 'image/avif') return { blob: f, ratio };
    const sc = Math.min(1, max / big);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * sc);
    c.height = Math.round(img.naturalHeight * sc);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, f.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88));
    if (!blob) throw new Error('Das Bild lässt sich nicht verkleinern');
    return { blob, ratio };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface GroupItem {
  id: number;
  title: string;
  color: string | null;
}

/**
 * Gruppen als freie Knoten übernehmen (Wunsch Jo, 7. Dezember 2026): Knopf mit dem Gruppen-Symbol; beim Darüberfahren
 * (am Handy: antippen) eine Auswahl der Gruppen, die noch nicht in der Mindmap stehen.
 */
export function GroupAdder({ missing, total, onAdd }: { missing: GroupItem[]; total: number; onAdd: (g: GroupItem[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={`${s.groups} ${open ? s.open : ''}`} onMouseLeave={() => setOpen(false)}>
      <button className="btn icon" title="Gruppen als freie Knoten übernehmen" aria-label="Gruppen als freie Knoten übernehmen" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="users" size={15} />
      </button>
      <span className={s.groupList} role="menu">
        <span className={s.groupHead}>{missing.length ? 'Als freien Knoten einfügen' : `Alle ${total} Gruppen stehen schon in der Mindmap.`}</span>
        {missing.map((g) => (
          <button key={g.id} role="menuitem" className="btn" onClick={() => (onAdd([g]), setOpen(false))}>
            <span className={s.dot} style={{ background: g.color ?? 'var(--fg-faint, #999)' }} />
            {g.title}
          </button>
        ))}
        {missing.length > 1 && (
          <button role="menuitem" className="btn" onClick={() => (onAdd(missing), setOpen(false))}>
            Alle {missing.length} einfügen
          </button>
        )}
      </span>
    </span>
  );
}
