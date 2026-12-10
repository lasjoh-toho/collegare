'use client';
/**
 * „Einfügen“ in den Notizen (Wunsch Jo, 10. Dezember 2026): ein Knopf „+“ öffnet eine Auswahl wie in der Pinnwand.
 * Bilder sind eine Unterauswahl (vom Gerät, Adresse, von einer Seite), Video ebenso (aufnehmen, vom Gerät, Link).
 * Gezeigt wird nur, was die Lehrkraft freigegeben hat (MediaRules); Links gehen immer.
 */
import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import c from './noteinsert.module.css';

export type InsertChoice =
  | { kind: 'note' | 'source' | 'link' | 'data' }
  | { kind: 'hand'; start: 'scan' }
  | { kind: 'image'; start: 'file' | 'url' }
  | { kind: 'image'; start: 'page' }
  | { kind: 'audio'; start: 'audio' | 'file' }
  | { kind: 'video'; start: 'video' | 'file' | 'url' };

interface Rules {
  photo: boolean;
  images: boolean;
  audio: boolean;
  video: boolean;
}

type Item = { key: string; icon: string; label: string; hint: string; pick?: InsertChoice; sub?: Item[] };

export function NoteInsert({ media, onPick, onClose }: { media: Rules; onPick: (c: InsertChoice) => void; onClose: () => void }) {
  const [sub, setSub] = useState<Item | null>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (sub ? setSub(null) : onClose());
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [sub, onClose]);

  const items: Item[] = [
    { key: 'note', icon: 'pen', label: 'Notiz', hint: 'Gedanke, Frage, Absprache', pick: { kind: 'note' } },
    ...(media.photo ? [{ key: 'foto', icon: 'camera', label: 'Foto', hint: 'Blatt, Buchseite, Tafelbild mit dem Dokumentenscanner', pick: { kind: 'hand', start: 'scan' } as InsertChoice }] : []),
    ...(media.images
      ? [
          {
            key: 'bild',
            icon: 'image',
            label: 'Bild',
            hint: 'vom Gerät, von einer Adresse oder von einer Seite',
            sub: [
              { key: 'datei', icon: 'upload', label: 'Vom Gerät', hint: 'Bilddatei wählen', pick: { kind: 'image', start: 'file' } as InsertChoice },
              { key: 'url', icon: 'globe', label: 'Adresse', hint: 'Adresse (URL) eines Bildes einfügen', pick: { kind: 'image', start: 'url' } as InsertChoice },
              { key: 'seite', icon: 'doc', label: 'Von einer Seite', hint: 'Adresse einer Webseite: Bilder auswählen, Urheber und Lizenz kommen mit', pick: { kind: 'image', start: 'page' } as InsertChoice },
            ],
          },
        ]
      : []),
    ...(media.audio
      ? [
          {
            key: 'ton',
            icon: 'mic',
            label: 'Ton',
            hint: 'aufnehmen oder Tondatei',
            sub: [
              { key: 'auf', icon: 'mic', label: 'Aufnehmen', hint: 'mit dem Mikrofon', pick: { kind: 'audio', start: 'audio' } as InsertChoice },
              { key: 'datei', icon: 'upload', label: 'Vom Gerät', hint: 'MP3, M4A, OGG, WAV', pick: { kind: 'audio', start: 'file' } as InsertChoice },
            ],
          },
        ]
      : []),
    {
      key: 'video',
      icon: 'video',
      label: 'Video',
      hint: media.video ? 'aufnehmen, Datei oder Link' : 'Link auf ein Video',
      ...(media.video
        ? {
            sub: [
              { key: 'auf', icon: 'video', label: 'Aufnehmen', hint: 'mit der Kamera', pick: { kind: 'video', start: 'video' } as InsertChoice },
              { key: 'datei', icon: 'upload', label: 'Vom Gerät', hint: 'MP4, WebM, MOV', pick: { kind: 'video', start: 'file' } as InsertChoice },
              { key: 'link', icon: 'globe', label: 'Link', hint: 'YouTube, Vimeo oder andere Adresse', pick: { kind: 'video', start: 'url' } as InsertChoice },
            ],
          }
        : { pick: { kind: 'video', start: 'url' } as InsertChoice }),
    },
    { key: 'link', icon: 'globe', label: 'Link', hint: 'Webseite mit Vorschaubild', pick: { kind: 'link' } },
    { key: 'source', icon: 'doc', label: 'Quelle', hint: 'Buch, Artikel, Zitat mit Fundstelle', pick: { kind: 'source' } },
    { key: 'data', icon: 'chart', label: 'Daten/Diagramm', hint: 'Tabelle mit Zahlen, auch aus einer Tabellenkalkulation', pick: { kind: 'data' } },
  ];
  const shown = sub?.sub ?? items;

  return (
    <div className="modal-bg" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${c.box}`} role="dialog" aria-label="Einfügen">
        <div className={c.head}>
          {sub && (
            <button className="btn icon" onClick={() => setSub(null)} aria-label="Zurück" title="Zurück">
              <Icon name="back" size={16} />
            </button>
          )}
          <strong>{sub ? sub.label : 'Einfügen'}</strong>
          <span className="grow" />
          <button className="btn icon" onClick={onClose} aria-label="Schließen" title="Schließen">
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className={c.grid}>
          {shown.map((x) => (
            <button
              key={x.key}
              className={c.tile}
              onClick={() => {
                if (x.sub) return setSub(x);
                if (x.pick) onPick(x.pick);
              }}
            >
              <span className={c.icon}>
                <Icon name={x.icon} size={22} />
              </span>
              <span className={c.label}>
                {x.label}
                {x.sub && <span aria-hidden> ›</span>}
              </span>
              <span className={c.hint}>{x.hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
