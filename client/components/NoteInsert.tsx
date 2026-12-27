'use client';
/**
 * „Einfügen“ in den Notizen (Wunsch Jo, 10. Dezember 2026): ein Knopf „+“ öffnet eine Auswahl wie in der Pinnwand.
 * Bilder sind eine Unterauswahl (vom Gerät, Adresse, von einer Seite), Video ebenso (aufnehmen, vom Gerät, Link).
 * Gezeigt wird nur, was die Lehrkraft freigegeben hat (MediaRules); Links gehen immer. Die Kacheln zeigen nur Symbol und
 * Namen, die Erklärung steht als Tooltip und in der Ansicht, die sich öffnet (Jo: Erklärtexte lenken eher ab).
 */
import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import c from './noteinsert.module.css';

export type InsertChoice =
  | { kind: 'note' | 'source' | 'data' }
  | { kind: 'link'; start: 'url' }
  | { kind: 'hand'; start: 'scan' }
  | { kind: 'image'; start: 'file' | 'url' | 'camera' }
  | { kind: 'image'; start: 'page' }
  | { kind: 'audio'; start: 'audio' | 'file' }
  | { kind: 'video'; start: 'video' | 'file' };

interface Rules {
  photo: boolean;
  images: boolean;
  audio: boolean;
  video: boolean;
}

type Item = { key: string; icon: string | string[]; label: string; hint: string; pick?: InsertChoice; sub?: Item[] };

/**
 * Seit 27. Dezember 2026 (Wunsch Jo) öffnet das Plus oben gleich eine Notiz zum Schreiben; diese Auswahl kommt vom Plus
 * unten in der Notiz und zeigt nur die erlaubten Möglichkeiten (inNote: ohne „Notiz“, die schreibt man ja schon).
 */
export function NoteInsert({ media, onPick, onClose, inNote = false }: { media: Rules; onPick: (c: InsertChoice) => void; onClose: () => void; inNote?: boolean }) {
  const [sub, setSub] = useState<Item | null>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (sub ? setSub(null) : onClose());
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [sub, onClose]);

  const items: Item[] = [
    { key: 'note', icon: 'pen', label: 'Notiz', hint: 'Gedanke, Frage, Absprache', pick: { kind: 'note' } },
    // Bild zuerst, darin Adresse, Datei, Foto, Scan (Wunsch Jo, 27. Dezember 2026); Scan = Dokumentenscanner aus Autogra.fi
    ...(media.photo || media.images
      ? [
          {
            key: 'bild',
            icon: 'image',
            label: 'Bild',
            hint: 'Adresse, Datei, Foto oder Scan',
            sub: [
              ...(media.images
                ? [
                    { key: 'url', icon: 'globe', label: 'URL', hint: 'Adresse eines Bildes einfügen', pick: { kind: 'image', start: 'url' } as InsertChoice },
                    { key: 'datei', icon: 'upload', label: 'Datei', hint: 'Bilddatei vom Gerät wählen', pick: { kind: 'image', start: 'file' } as InsertChoice },
                  ]
                : []),
              ...(media.photo
                ? [
                    { key: 'foto', icon: 'camera', label: 'Foto', hint: 'Foto mit der Kamera, so wie es ist', pick: { kind: 'image', start: 'camera' } as InsertChoice },
                    { key: 'scan', icon: 'scan', label: 'Scan', hint: 'Blatt, Buchseite, Tafelbild mit dem Dokumentenscanner: Ecken werden erkannt und entzerrt', pick: { kind: 'hand', start: 'scan' } as InsertChoice },
                  ]
                : []),
            ],
          },
        ]
      : []),
    // Aufnehmen (Wunsch Jo, 10. Dezember 2026): eine Kachel mit Mikrofon und Kamera, nur mit den erlaubten Symbolen
    ...(media.audio || media.video
      ? [
          {
            key: 'auf',
            icon: [media.audio && 'mic', media.video && 'video'].filter(Boolean) as string[],
            label: 'Aufnehmen',
            hint: media.audio && media.video ? 'Ton oder Video, auch als Datei' : media.audio ? 'Ton, auch als Datei' : 'Video, auch als Datei',
            sub: [
              ...(media.audio ? [{ key: 'ton', icon: 'mic', label: 'Ton', hint: 'mit dem Mikrofon', pick: { kind: 'audio', start: 'audio' } as InsertChoice }] : []),
              ...(media.video ? [{ key: 'video', icon: 'video', label: 'Video', hint: 'mit der Kamera', pick: { kind: 'video', start: 'video' } as InsertChoice }] : []),
              {
                key: 'datei',
                icon: 'upload',
                label: 'Vom Gerät',
                hint: [media.audio && 'MP3, M4A, OGG, WAV', media.video && 'MP4, WebM, MOV'].filter(Boolean).join(', '),
                pick: { kind: media.video ? 'video' : 'audio', start: 'file' } as InsertChoice,
              },
            ],
          },
        ]
      : []),
    { key: 'link', icon: 'globe', label: 'Link', hint: 'Webseite oder Video (YouTube, Vimeo …), wird erkannt', pick: { kind: 'link', start: 'url' } },
    // keine Kachel „Quelle“ (Jo, 27. Dezember 2026): nach der Quelle fragt Collegare ohnehin, wenn etwas von außen eingefügt wird
    { key: 'data', icon: 'chart', label: 'Daten/Diagramm', hint: 'Tabelle mit Zahlen, auch aus einer Tabellenkalkulation', pick: { kind: 'data' } },
  ];
  const shown = sub?.sub ?? (inNote ? items.filter((x) => x.key !== 'note') : items);

  return (
    <div className="modal-bg" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${c.box}`} role="dialog" aria-label="Einfügen">
        <div className={c.head}>
          {sub && (
            <button className="btn icon" onClick={() => setSub(null)} aria-label="Zurück" title="Zurück">
              <Icon name="back" size={16} />
            </button>
          )}
          <strong>{sub ? sub.label : inNote ? 'Zur Notiz hinzufügen' : 'Einfügen'}</strong>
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
              title={x.hint}
              onClick={() => {
                if (x.sub) return setSub(x);
                if (x.pick) onPick(x.pick);
              }}
            >
              <span className={c.icons}>
                {(Array.isArray(x.icon) ? x.icon : [x.icon]).map((ic) => (
                  <span key={ic} className={c.icon}>
                    <Icon name={ic} size={22} />
                  </span>
                ))}
              </span>
              <span className={c.label}>
                {x.label}
                {x.sub && <span aria-hidden> ›</span>}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
