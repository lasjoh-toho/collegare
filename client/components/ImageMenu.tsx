'use client';
/**
 * Bild einfügen mit drei Wegen (Wunsch Jo, 7. Dezember 2026, wie bei den Bildoptionen der Mindmap): Datei vom Gerät,
 * aus der Zwischenablage und über eine Bildadresse im Netz. Fremde Bilder holt der Server (/api/bild-holen), weil
 * andere Seiten sie dem Browser oft nicht herausgeben.
 */
import { useEffect, useRef, useState } from 'react';
import { href } from '@/lib/api';
import s from './imagemenu.module.css';

/** Bild über seine Adresse holen (Server, nur öffentliche Adressen) */
export async function fetchWebImage(url: string): Promise<Blob> {
  const u = url.trim();
  if (!/^https?:\/\/\S+$/i.test(u)) throw new Error('Bitte die vollständige Adresse des Bilds eingeben (beginnt mit https://).');
  const res = await fetch(href(`/api/bild-holen?url=${encodeURIComponent(u)}`), { credentials: 'include' });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: string; page?: boolean };
    throw new Error(j.page ? 'Unter dieser Adresse liegt eine Webseite, kein Bild. Rechtsklick auf das Bild, „Bildadresse kopieren“, und hier einsetzen.' : (j.error ?? `Fehler ${res.status}`));
  }
  return res.blob();
}

/** Bild aus der Zwischenablage (Bilddaten oder kopierte Bildadresse); null, wenn keins darin liegt */
export async function clipboardImage(): Promise<Blob | null> {
  const items = await navigator.clipboard.read();
  for (const it of items) {
    const t = it.types.find((x) => x.startsWith('image/'));
    if (t) return it.getType(t);
  }
  for (const it of items) {
    if (!it.types.includes('text/plain')) continue;
    const txt = (await (await it.getType('text/plain')).text()).trim();
    if (/^https?:\/\/\S+$/i.test(txt)) return fetchWebImage(txt);
  }
  return null;
}

export function ImageMenu({
  onImage,
  onError,
  label = 'Bild',
  title,
  button,
  btnClass,
  right = false,
}: {
  onImage: (f: Blob) => void | Promise<void>;
  onError: (msg: string) => void;
  label?: string;
  title?: string;
  /** eigener Inhalt des Knopfs (z. B. Symbol im Menüband) statt „Bild ▾“ */
  button?: React.ReactNode;
  btnClass?: string;
  /** Menü rechtsbündig aufklappen */
  right?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  async function run(get: () => Promise<Blob | null>, empty: string) {
    setBusy(true);
    try {
      const b = await get();
      if (!b) return onError(empty);
      setOpen(false);
      setUrl('');
      await onImage(b);
    } catch (e) {
      onError(e instanceof Error && e.name !== 'NotAllowedError' ? e.message : 'Der Browser gibt die Zwischenablage nicht frei. Klicke in den Text und drücke Strg+V (am Mac ⌘+V).');
    } finally {
      setBusy(false);
    }
  }
  return (
    <span ref={box} className={s.wrap}>
      <button type="button" className={`btn ${btnClass ?? ''} ${open ? 'on' : ''}`} onClick={() => setOpen((o) => !o)} title={title ?? 'Bild einfügen: Datei, Zwischenablage oder Adresse'} aria-haspopup="menu" aria-expanded={open}>
        {button ?? <>{label} ▾</>}
      </button>
      {open && (
        <span className={`panel ${s.menu}`} role="menu" data-ui style={right ? { left: 'auto', right: 0 } : undefined}>
          <button type="button" className="btn" role="menuitem" onClick={() => file.current?.click()}>
            Datei wählen …
          </button>
          <button type="button" className="btn" role="menuitem" disabled={busy} onClick={() => void run(clipboardImage, 'In der Zwischenablage liegt kein Bild.')}>
            Aus der Zwischenablage einfügen
          </button>
          <form
            className={s.url}
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => fetchWebImage(url), '');
            }}
          >
            <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Bildadresse https://…" aria-label="Bildadresse" />
            <button type="submit" className="btn primary" disabled={busy || !url.trim()}>
              {busy ? '…' : 'Holen'}
            </button>
          </form>
        </span>
      )}
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) {
            setOpen(false);
            void onImage(f);
          }
        }}
      />
    </span>
  );
}
