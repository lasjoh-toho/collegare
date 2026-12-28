'use client';
import { Drop, MH, MI } from './RibbonKit';

export const MINDMAP_ICON = '<svg viewBox="0 0 24 24"><g stroke="#5f9e8f" stroke-width="1.6" fill="none"><path d="M12 12 5 6M12 12l7-6M12 12l-7 6M12 12l7 6"/></g><rect x="8.5" y="9.5" width="7" height="5" rx="1.5" fill="#1e8bcd"/><g fill="#efb38c"><circle cx="4.5" cy="5.5" r="2"/><circle cx="19.5" cy="5.5" r="2"/><circle cx="4.5" cy="18.5" r="2"/><circle cx="19.5" cy="18.5" r="2"/></g></svg>';

/**
 * Import als ein Klappmenü, gleich im Arbeitsblatt und im Layout-Editor (Wunsch Jo, 23. Dezember 2026: „Aus Pinnwand“
 * wird eine Import-Dropdown, Mindmap, Folien aus Bento)
 */
export function ImportDrop({ onPin, onMindmap, onSlides, onText, onMoodle }: { onPin: () => void; onMindmap: () => void; onSlides: () => void; onText?: () => void; onMoodle?: () => void }) {
  return (
    <Drop big icon="insertdoc" label="Import" title="Übernehmen aus Pinnwand, Mindmap, Folien, Ausarbeitung oder Moodle">
      <MH>Aus dem Projekt übernehmen</MH>
      <MI icon="insertdoc" label="Aus Pinnwand" hint="Zettel, Bilder und WordArt eines Boards" onClick={onPin} />
      <MI icon={MINDMAP_ICON} label="Mindmap" hint="Mindmap des Projekts als Infografik, wahlweise im Aussehen von Collegare" onClick={onMindmap} />
      <MI icon="showslide" label="Folien aus Bento" hint="Folien einer Präsentation; Text bleibt Text, Bilder bleiben Bilder" onClick={onSlides} />
      {onText && <MI icon="textbodyparastyle" label="Text der Ausarbeitung" hint="Läuft verbunden durch die Rahmen, Randnotizen stehen am Rand wie in der Ausarbeitung" onClick={onText} />}
      {onMoodle && (
        <>
          <MH>Von außen</MH>
          <MI icon="insertdoc" label="Aus Moodle oder dem Netz" hint="Moodle-Seite, Buch, Kursabschnitt oder Webseite über die Adresse, auch ein kopierter Ausschnitt; Bilder kommen mit Quellennotiz" onClick={onMoodle} />
        </>
      )}
    </Drop>
  );
}

