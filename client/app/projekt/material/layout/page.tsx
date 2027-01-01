'use client';
/**
 * Layout-Editor (Material „layout“, Wunsch Jo, 22. Dezember 2026): Fanzines, Broschüren, Wissenschaftsposter.
 * Eigener Editor neben dem Arbeitsblatt („der Arbeitsblatteditor sollte reduziert bleiben, der Fanzineeditor baut
 * darauf auf, kann aber ähnliche Strukturen nutzen“): gleiches Menüband, aber freie Rahmen auf den Seiten, Raster,
 * Hilfslinien und Lineale, verkettete Textrahmen, Typografie, Zeichenwerkzeuge, Bildfilter, Navigator für Poster.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Freisteller } from '@/components/Freisteller';
import { BildQuelle, replaceWarning, type BildHerkunft } from '@/components/BildQuelle';
import { Ico } from '@/components/RibbonKit';
import { ProjectShell } from '@/components/ProjectShell';
import { Topbar } from '@/components/Topbar';
import { ApiError, get, href, patch, post, put } from '@/lib/api';
import { deflate, embed, inflate } from '@/lib/layoutAssets';
import { BENTO_IMAGE_MIME, BENTO_TEXT_MIME, textDragOf, type BentoTextDrag } from '@/lib/imageDrop';
import { PAL_KEYS, PAL_LABEL, col, gridLines, spreadFrames, LAYER_COLORS, isLocked, layerOf, layersOf, stackFrames, withGroups, pruneGroups, newTextFrame, baseSize, parseLayout, fromBlatt, type ImgFx, sheets, simplify, uid, LY_KIND_LABEL, storyColors, pageOfFrame, type Frame, type LayoutDoc, type Story } from '@/lib/layout';
import { fromElements, registerObjectClip, textHtml, type ObjClip, type ObjEditor } from '@/lib/objectClip';
import { ContextMenu, MenuColors, MenuRange, clipEntries, menuNote, type MenuAt, type MenuEntry } from '@/components/ContextMenu';
import { brushPath, brushSize, paramsOf, sprayDots } from '@/lib/brush';
import { contoursOf, contoursToFrame, editable, holesOf, holesRel, isCorner, nearest, nodeKey, nodesD, nodesOf, nodesToFrame, parseKey, splitAt, toggleNode, worldContours, worldNodes, type P as PathPt, type PNode } from '@/lib/layoutPath';
import { boxesOf, flowAll, joinFrags, MM, type FlowOut } from '@/lib/layoutFlow';
import { blockOf, formatTabs, layoutTabs, parseTabs, tabSpan, TAB_DEFAULT, type TabStop } from '@/lib/layoutTabs';
import { deferToSource } from '@/lib/sourcePaste';
import type { ProjectView } from '@/lib/types';
import { useMe, useQuery } from '@/lib/useMe';
import { boardToFrames, type PinBoard } from '@/lib/pinImport';
import { PinImport } from './PinImport';
import { inflateAbs } from '@/lib/layoutAssets';
import { MoodleImport } from '@/components/MoodleImport';
import { parseRaw, partsFromMd, partsToDoc, toStoryHtml, type Staged } from '@/lib/moodleImport';
import { GridPanel, LyRibbon, TypePanel } from './LyRibbon';
import { FontManager } from './FontManager';
import { SEC_COLORS, TeamSetup, type TeamInfo } from './TeamSetup';
import { diffOf, mergeTeam, type LyNote } from '@/lib/layoutTeam';
import { glyphShapes, htmlGlyphs } from '@/lib/textOutline';
import { mountSvg, svgItems, type SvgItem } from '@/lib/svgImport';
import { SideTabs } from '@/components/SideTabs';
import { BRUSH_ICON as SIDE_BRUSH } from '@/lib/brush';
import { imageRows, rowsToPolys, type WrapBy } from '@/lib/wrapContour';
import { boolean as boolOp, breakApart, extractRuns, joinOpen, openAt, splitOpenAt, strokeToFill } from '@/lib/pathOps';
import { missingDocFonts, registerFonts } from '@/lib/fontLibrary';
import { asideBox, buildLinked, chainIcon, EL_LABEL, elsByFrame, firstKey, MODE_LABEL, type LinkElMode } from '@/lib/layoutLink';
import type { DocList } from '@/components/AusarbeitungCards';
import { Navigator } from './Navigator';
import { BrushPanel, ToolPanel } from './Brushes';
import { ColorPanel } from '@/components/ColorEditor';
import { ChartPanel } from '@/components/infografik/Chart';
import { ImageFxPanel } from './ImageFx';
import { InfoEditor, type InfoResult } from '@/components/infografik/InfoEditor';
import { traceShapes } from '@/lib/layoutFx';
import { getStroke } from 'perfect-freehand';
import { clipShows, cuttable, keepOnly, punch, type Region } from '@/lib/layoutCut';
import { fillRegion } from '@/lib/layoutFill';
import { combine, ellipseRing, flattenNodes, frameRing, pickColor, rasterPage, rectRing, ringsBox, ringsD, toFrame, type Ring, type SelOp } from '@/lib/layoutSelect';
import { CloneStroke } from '@/lib/layoutClone';
import { FX_LABEL, applyFx, fxActive } from '@/lib/layoutFx';
import { ClonePanel, SEL_ICON, SelectPanel, selModeOf } from './ImgTools';
import { newChart } from '@/lib/infographic';
import { SHAPE_PRESETS, presetFrames } from '@/lib/layoutShapes';
import { TemplatePicker } from './Templates';
import { DocSetup } from './DocSetup';
import { BentoImport } from '@/components/BentoImport';
import { PwOverlay, type PwKind, type PwResult } from '@/components/PwOverlay';
import { slideToFrames, type BentoDeck } from '@/lib/bentoImport';
import { formulaSvg, svgSrc } from '@/lib/blatt';
import { TEMPLATES, tocHtml, templateFrames, type Template } from '@/lib/layoutTemplates';
const TEMPLATES_TOC = () => TEMPLATES.find((t) => t.id === 'toc');
import { LayersPanel } from './Layers';
import { FrameView, GridOverlay, GuidesOverlay, MiniPage, PlainPage, type FrameEdit } from './PageView';
import type { DrawStyle, Ed, NoteFilter, PathOp, RedInfo, Tab, Tool, ViewOpts } from './types';

type SideTab = 'brush' | 'tool' | 'color' | 'layers' | 'chart' | 'fx' | 'grid' | 'type' | 'sel' | 'clone';
type ColorTarget = 'draw' | 'fill' | 'stroke';
import './fonts';
import st from './layout.module.css';

/** höchstens 12 MB samt Bildern (Jo, 27. Dezember 2026; Server und MariaDB-Paketgrenze 16 MB) */
const MAX = 12_500_000;
const de1 = (n: number) => String(n).replace('.', ',');

const INFO = `## Der Layout-Editor
Für Fanzines, Broschüren, Poster und Flyer. Alles steht in **Rahmen**, die du frei auf die Seiten setzt: Textrahmen, Bildrahmen, Formen und Zeichnungen. Rahmen ziehen, an den Griffen in der Größe ändern, am runden Griff oben drehen. Mit Umschalt mehrere wählen oder ein Feld um mehrere aufziehen. Pfeiltasten schieben um 1 mm (mit Umschalt 10 mm, mit Alt 0,1 mm). Genaue Werte stehen unter **Rahmen**.

## Das Menüband
Die Reiter folgen dem Arbeitsablauf: **Entwurf** zum Konzipieren (Format, Seiten, Farben, Satzspiegel; ein Klick auf das Format öffnet **Dokument einrichten** mit Art, Format, Seitenzahl, Doppelseiten, Rändern und Druck samt Vorschau des Druckbogens; beim neuen Format wächst der Inhalt mit oder bleibt an seiner Stelle), **Start** zum Schreiben (Start → Typografie öffnet die Seitenleiste mit allen Satzeinstellungen), **Einfügen**, **Bild** und **Zeichnen** zum Bebildern, **Rahmen** und **Anordnen** zum Layouten, **Ansicht** und **Druck** zum Ausgeben. Was nur für einen gewählten Rahmen gilt, ist ausgegraut, bis einer gewählt ist. Das Menüband bleibt immer einzeilig: Passt es nicht ins Fenster, erscheint rechts ein Pfeil (links einer zum Zurück), und es lässt sich mit dem Mausrad oder durch Wischen seitlich schieben. Der Kopf der linken Leiste (Seiten, Doppelseiten, Druckbögen und ihre Reiter) gleitet neben das Menüband, sobald die Maus über der linken Leiste ist, und schiebt es dabei nach rechts.

## Raster und Hilfslinien
**Entwurf → Raster** öffnet die Seitenleiste „Raster“: dort stellst du Spalten, Zeilen, Steg und Ränder ein, dazu ein Grundlinienraster. Rahmen rasten an Spalten, Rändern, Hilfslinien und anderen Rahmen ein (Strg beim Ziehen schaltet das Einrasten aus). Hilfslinien ziehst du aus den Linealen oben und links auf die Seite (Ansicht → Lineale); zurück ins Lineal gezogen verschwinden sie.

## Text, der durch Rahmen läuft
Ein Klick mit dem Werkzeug **Text** in eine Spalte legt einen Textrahmen in Spaltenbreite an, Ziehen einen beliebigen. Doppelklick in einen Textrahmen: schreiben. Passt der Text nicht, zeigt das rote Plus unten rechts den **Übersatz**. Klick auf das Quadrat unten rechts (oder **Textfluss → In weiterem Rahmen fortsetzen**, unter Einfügen und im farbigen Reiter „Textrahmen“, der erscheint, sobald ein Textrahmen gewählt ist), dann in einen anderen Textrahmen klicken oder einen neuen aufziehen: der Text läuft weiter, auch auf andere Seiten. Jeder Textfluss hat eine eigene Farbe: links oben am Rahmen steht seine Nummer, eine gestrichelte Linie führt vom Ausgang rechts unten zum nächsten Rahmen, der Pfeil daneben springt dorthin (auf anderen Seiten mit Seitenzahl), ein Klick auf die Nummer zurück. Unter **Elemente** stehen die Textflüsse oben als Einträge zum Auf- und Zuklappen. **Textfluss → Durch alle Seiten laufen lassen** legt in jeden Satzspiegel einen Rahmen, alle verbunden; **Hier trennen** beendet die Kette vor dem gewählten Rahmen. **Einfügen → Bild** öffnet den farbigen Reiter **Bild** (Bild einfügen oder leeren Rahmen aufziehen, dazu Filter und Freistellen); er erscheint auch, sobald ein Bild gewählt ist. **Einfügen → Formen** öffnet den farbigen Reiter **Form**: eine Galerie kleiner Formen (Name beim Darüberfahren) mit Pfeilen, geschwungenen Pfeilen, Sprech- und Denkblasen, Bändern und Symbolen, dazu **Alle Formen** nach Art geordnet, außerdem Kontur und Füllung. Jede Form ist ein Bézier-Pfad und lässt sich mit **Punkte bearbeiten** frei umformen; er erscheint auch, sobald eine Form gewählt ist. Im Reiter **Zeichnen** stehen die Zeichenwerkzeuge: **Stift** (gleichmäßig, bleibt als Pfad bearbeitbar), **Füller** (wird mit Tempo oder Druck dünner und dicker), **Pinsel** (breit und weich), **Textmarker** (durchscheinend) und **Radierer** (über Striche fahren entfernt sie). Mit einem Stift am Tablet zählt der Druck. **Im Bild** (auch im Reiter Bild: **Im Bild malen**) malt in vorhandene Bilder: ein Strich, der auf einem Bild beginnt, gehört zum Bild, endet an dessen Rahmen, wandert und wächst mit ihm und bleibt über den Filtern; der Radierer wie ein Pinsel nimmt Striche und Bild weg, **Malerei weg** entfernt alle Striche. Die **Spraydose** sprüht Farbtropfen. **Alle Pinsel** öffnet in der Seitenleiste die Vorlagen (Füller, Pinsel, Textmarker, Tusche, Filzstift, Aquarell, drei Sprühdosen) mit Vorschau und Reglern für Breite, Deckkraft, Druck, Glätten und spitze Enden, bei Sprühdosen Dichte, Tropfengröße und wie stark die Tropfen zur Mitte hin dichter liegen. **Als Vorlage sichern** legt das angepasste Werkzeug als eigene Vorlage auf diesem Gerät ab. Jeder Strich behält seine Einstellungen. Farbe und Stärke gelten für die nächsten Striche oder für gewählte. „Form“ und „Pfad“ gibt es dort auch. **Pfad**: Klicken setzt Ecken, Ziehen setzt Kurvenpunkte mit Bézier-Griffen. **Punkte bearbeiten** (im Reiter Form oder Doppelklick auf eine Form) zeigt die Punkte jeder Form, auch von Rechteck, Ellipse und Stern: Punkte und Griffe ziehen (die Griffe bleiben gegenüber, mit Alt getrennt, Alt am Punkt zieht neue Griffe heraus), Klick auf die Linie setzt einen Punkt ein, Doppelklick auf einen Punkt wechselt zwischen Ecke und Kurve, Entf löscht ihn. Esc oder Klick daneben beendet. Jedes Farbmenü hat ein **Farbrad** (Farbton und Sättigung im Kreis, darunter Helligkeit und Deckkraft), ein Feld für den Hex-Wert, die zuletzt benutzten Farben und eine **Pipette**, die Farben irgendwo auf dem Bildschirm aufnimmt (in Chrome und Edge). Füllungen und Seitenhintergrund können auch ein **Verlauf** sein, linear mit Winkel oder kreisförmig: Klick auf den Balken setzt einen Farbstopp, Ziehen verschiebt ihn, Doppelklick entfernt ihn. Spalten, Abstand und Innenabstand eines Textrahmens stehen ebenfalls unter **Textrahmen**. Rahmen mit **Umfluss** lassen Text ausweichen.

**Tabulatoren:** Beim Schreiben steht über dem Textrahmen ein schmales Lineal. Die Tab-Taste setzt einen Tabulator. Ein Klick ins Lineal setzt einen Tabstopp für den Absatz (oder alle markierten). Ein Klick auf den Stopp wechselt zwischen linksbündig, zentriert und rechtsbündig. Ziehen verschiebt ihn, nach unten ziehen entfernt ihn. Ohne eigene Stopps springt der Tabulator alle 12,5 mm weiter. Die Lineale am Seitenrand (zum Herausziehen von Hilfslinien) schaltest du unter **Ansicht → Lineale** ein.

Bei **Doppelseiten** (Broschüre) dürfen Rahmen über den Bund laufen, etwa eine Überschrift oder ein Bild über zwei Seiten: einfach über die Mitte ziehen. Im Druck kommt jeder Teil auf seine Seite. Der rot schraffierte Streifen am Bund zeigt, wo die Seiten auf verschiedenen Druckbögen liegen: dort verschwinden etwa 3 mm in der Heftung (innen etwas mehr), und was darüber läuft, wird getrennt. In der Heftmitte liegen beide Seiten auf einem Bogen; die goldene Falte zeigt, dass hier Bilder und Überschriften gefahrlos über die Mitte laufen.

## Gemeinsame Broschüre
**Redaktion → Gemeinsam** (nur Lehrkräfte; der Reiter Redaktion bündelt Einteilung, Notizen, Fertigmelden und wer gerade wo arbeitet): mehrere Gruppen arbeiten an einem Layout. Du legst die **Redaktion** fest (Lehrkräfte gehören immer dazu; dazu Lernende nach Wahl) und gibst jeder Gruppe einen **Abschnitt mit fester Seitenzahl** und eigener Farbe; vorne bleiben Seiten für Titel und Inhalt bei der Redaktion. Jede Gruppe bearbeitet nur ihre Seiten, fremde Seiten sieht sie schraffiert und kann sie nicht ändern; Format, Seitenzahl, Reihenfolge und Gemeinsames (Schriften, Farben, Raster) bleiben bei der Redaktion. Wächst ein Text über die eigenen Seiten hinaus, zeigt die Leiste über der Seite einen Hinweis: kürzen oder die Redaktion um mehr Platz bitten. Die Seitenzahl einer Gruppe änderst nur du, am besten nach Rücksprache, weil sich alle folgenden Seiten verschieben (bei einer Broschüre zählt ein Vielfaches von 4). **Abschnitt fertig melden** sperrt ihn; wieder öffnen kann die Redaktion unter **Gruppen und Seiten**. Beim Speichern übernimmt der Server von allen nur die Seiten, die sie geändert haben; was andere gleichzeitig ändern, kommt alle 20 Sekunden dazu. Arbeitet jemand gerade auf einer Seite, steht über ihr „… bearbeitet diese Seite“; sie ist für alle anderen gesperrt, bis die Person 45 Sekunden lang nichts mehr daran ändert.

## Notizen auf den Seiten
**Einfügen → Notiz**, dann auf die Stelle klicken: Die Notiz hängt als gelber Zettel mit dem Anfangsbuchstaben an der Seite, auch auf Seiten anderer Gruppen. Alle, die mitarbeiten, können antworten; erledigt setzen können die Verfasserin, die Redaktion und die Gruppe der Seite; ändern und löschen kann man nur eigene Notizen (die Redaktion alle). Notizen werden nicht gedruckt.

## Text der Ausarbeitung
**Einfügen → Import → Text der Ausarbeitung** setzt den Text der Ausarbeitung als verbundenen Textfluss ein, mit Seiten, bis alles passt. Jeder Rahmen hat außen eine Randspalte: Randnotizen (nummeriert), Randbemerkungen, Bildunterschriften und Worterklärungen stehen dort auf der Höhe ihrer Stelle im Text, so wie in der Ausarbeitung. Den Text änderst du in der Ausarbeitung; unter **Elemente** holt **Aktualisieren** den neuesten Stand (beim Öffnen geschieht das von selbst), deine Einstellungen bleiben. Unter **Elemente** steht der Textfluss mit seinen Rahmen, unter jedem Rahmen die Elemente, die in ihm verankert sind. Das Kettenglied am Rahmen legt seinen **Anfang fest**: der Rahmen beginnt dann immer mit seinem jetzigen ersten Absatz, der Rahmen davor endet fest (Kettenglied umgekehrt); passt der Text davor nicht hinein, zeigt ⚠ das an. **Entwurf → Rand aufheben** schaltet die Anordnung für die aktuelle Seite ab. Nicht dargestellte Elemente zeigen im Text einen kleinen Kreis; ein Klick darauf (oder auf das Element in der Liste oder am Rand) wählt: wie vorgesehen am Rand, unsichtbar lassen, als Fußnote (unter dem Rahmen), als Endnote (Abschnitt „Anmerkungen“ am Ende) oder als eigenes Element einsetzen (eigener Textrahmen, frei verschiebbar). Die Kreise werden nicht gedruckt.

## Typografie
Schrift, Grad, Zeilenabstand, Laufweite, Wortabstand, Kerning, Ligaturen, Kapitälchen, Versalien, Silbentrennung, Initiale, Einzug, Absatzabstand und Grundlinienraster gelten für den ganzen Text einer Kette. Beim Schreiben wirken Fett, Kursiv, Farbe, Grad und Laufweite auf die Markierung. Typografie steht in der Seitenleiste (Start → Typografie): Schriften nach Gruppen mit Schriftprobe, darunter Abstände, Satz, Absatz und Markierung. Absatzformate stehen unter **Start** ganz links: oben die Formate, die im Dokument schon vorkommen, darunter **Alle Formate**. **Schriften verwalten** (im Schriftmenü und in der Seitenleiste): Schriften in andere oder neue Gruppen einsortieren, Gruppen ordnen, Schriften ausblenden und eigene Schriftdateien (WOFF2, WOFF, TTF, OTF, bis 1,5 MB) hinzufügen. Das gilt für dich in diesem Browser; benutzt du eine eigene Schrift in einem Dokument, kommt die Datei ins Dokument, damit alle anderen sie auch sehen. Achte bei eigenen Schriften auf die Lizenz. Ohne gewählten Textrahmen ist **Typografie** ausgegraut.

## Bilder und Filter
Bild einfügen, hineinziehen oder einsetzen (Strg+V). **Bild** und **Ersetzen** öffnen ein Fenster mit allen Wegen: vom Gerät, Einfügen aus der Zwischenablage, aus dem Netz, mit der Kamera und aus dem Material. Beim Ersetzen warnt es, wenn das alte Bild freigestellt ist oder von der Kamera kommt (Strg+Z holt es zurück); Filter, Ausschnitt und Zoom gelten für das neue Bild weiter. Doppelklick verschiebt den Ausschnitt. Unter **Bild**: Füllen oder ganz zeigen, Zoom, **Freistellen** (Zauberstab, Pinsel, Rechteck, Ellipse, weiche Kante) und Filter für den Fanzine-Look: Graustufen, Tontrennung, Schwellwert, Dithering, Rastern mit Punkten oder Linien, Xerox und Vektorisieren, jeweils in einer Druckfarbe auf durchsichtigem Papier. Mit dem Mischmodus „Multiplizieren“ überlagern sich Farben wie im Risodruck.

## Zeichnen
Stift (freihand, geglättet), Pfad (Punkte klicken, Doppelklick oder Enter beendet, Klick auf den ersten Punkt schließt), Linie, Pfeil, Rechteck, Ellipse, Dreieck, Stern. Kontur, Stärke, Strichart und Füllung unter **Zeichnen**; sie gelten für Neues und für das Gewählte.

**Bereich** (Zeichnen, im Reiter Bild ebenso) wählt einen Teil von Bildern, Formen und Strichen; die Art steht in der Seitenleiste: **Rechteck** und **Ellipse** (Umschalt beim Ziehen: Quadrat, Kreis), **Lasso**, **Pfad** (Klick setzt Ecken, Ziehen Kurvenpunkte, Klick auf den ersten Punkt oder Enter schließt), **Zauberstab** (Klick wählt die zusammenhängende Fläche ähnlicher Farbe) und **Farbbereich** (die ähnliche Farbe überall); **Toleranz** bestimmt, wie ähnlich. **Wirkt auf**: nur das **Element**, in dem die Auswahl beginnt, die aktive **Ebene** oder **alle Ebenen**; der Zauberstab sieht dabei auch nur dieses Element, diese Ebene oder die ganze Seite. **Verknüpfen**: neu, hinzu (Umschalt beim Beginnen), weg (Alt) oder Schnittmenge (Umschalt+Alt). Dann ausschneiden (Strg+X, der Teil lässt sich verschieben), kopieren (Strg+C), löschen (Entf), zuschneiden oder umkehren (Strg+Umschalt+I); Esc hebt die Auswahl auf. Nichts geht verloren: die Teile werden nur maskiert. Gedrehte Rahmen und Text lassen sich nicht schneiden.

**Stempel** (Klonstempel) kopiert Bildstellen: der erste Klick nach dem Wählen setzt die Quelle im Bild (später neu mit „Quelle neu setzen“, Alt+Klick, Strg+Klick oder Rechtsklick), dann dort malen, wo die Stelle hin soll; die Quelle wandert im gleichen Abstand mit (rotes Kreuz). Größe und Härte in der Seitenleiste; **Ausgerichtet** behält den Abstand von Strich zu Strich, sonst beginnt jeder Strich wieder an der Quelle. Die Quelle darf in einem anderen Bild liegen. Der Stempel ändert das Bild selbst (Strg+Z nimmt den Strich zurück); Filter wirken danach weiter.

## Aus der Pinnwand
Im Reiter **Bild** öffnet **Bearbeiten** die Seitenleiste Bildbearbeitung: oben die Vorschau, darunter Tonwerte (Helligkeit, Kontrast, Gradation), Helligkeitsverlauf (Schatten weg wie im Scanner, Verlauf mit Richtung), Abwedeln und Nachbelichten (mit dem Pinsel auf der Vorschau malen), Schärfe und alle Filter mit ihren Reglern. **Vektorisieren** schaltet dort die Optionen ein (Farben, Glätten, kleinste Fläche, Entrauschen, Ecken betonen). **In Formen umwandeln** macht aus jeder Fläche eine Form mit Bézier-Punkten auf einer neuen Ebene; das Bild bleibt auf Wunsch ausgeblendet darunter. Teile, die beim Einpassen abgeschnitten waren, ragen danach über den Rahmen hinaus.

## Umfluss nach Form, Transparenz oder Helligkeit
Im Reiter **Rahmen** wählt **Umfluss**, wem der Text anderer Rahmen ausweicht: **Rahmen** (dem Rechteck), **Form** (dem Umriss einer Form, etwa einem Kreis, Stern oder Pfad), **Transparenz** (dem freigestellten Motiv eines Bildes) oder **Helligkeit** (den dunklen Bildteilen; **Schwelle** sagt, ab welcher Helligkeit ein Teil zählt, **Helles weicht aus** kehrt es um). Bei Helligkeit stellt Collegare Mischen auf „Multiplizieren“, damit der helle Hintergrund des Bildes den Text nicht verdeckt. **Abstand** hält den Text auch beim Umriss auf Distanz. Der Text weicht immer auf der Seite aus, auf der mehr Platz ist. Helligkeit klappt am besten bei ruhigem Hintergrund; bei unruhigen Fotos vorher freistellen. **Kontur bearbeiten** legt den gefundenen Umriss als eigene, gestrichelte **Umfluss-Kontur** an (nicht im Druck, nicht im Export): mit den Punkten nachziehen, der Text folgt sofort.

## Punkte auswählen und Pfade verknüpfen
Im Reiter **Form**. **Punkte bearbeiten** zeigt alle Punkte einer Form, auch die der Löcher (etwa im „o“, gestrichelt). Einen **Rahmen aufziehen** wählt alle Punkte darin, **Umschalt-Klick** nimmt einzelne dazu oder weg, **Alle Punkte** (Strg+A) wählt alle. Gewählte Punkte zieht man gemeinsam, die Pfeiltasten schieben sie um 0,5 mm (mit Umschalt 5 mm), Entf löscht sie. **Als neue Form** legt die gewählten Punkte samt den Linien dazwischen als eigene Form auf eine Ebene, auch auf eine neue: **Kopieren** lässt das Original, wie es ist, **Herauslösen** nimmt die Punkte heraus. **Auftrennen** öffnet einen geschlossenen Pfad am gewählten Punkt; ein offener zerfällt dort in zwei.
In der Gruppe **Pfad** wirken die Knöpfe auf gewählte Formen: **Verknüpfen → Vereinigen** (alles zusammen), **Abziehen** (die unterste Form minus alle darüber; die Reihenfolge steht unter Anordnen), **Schnittmenge** (nur, wo sich alle überdecken) und **Aussparen** (alles außer den Überlappungen). **Verbinden** hängt offene Pfade an den nächstliegenden Enden aneinander, **Schließen** schließt einen offenen Pfad. **Strich in Fläche** macht aus der Kontur eine Fläche mit eigenen Punkten, so breit wie der Strich. **Kombinieren** macht aus mehreren Formen eine, wo Teile übereinanderliegen, entsteht ein Loch; **Trennen** macht aus jeder eigenständigen Fläche wieder eine eigene Form, Löcher bleiben bei ihrer Fläche. Alles lässt sich mit Strg+Z zurücknehmen.

## Gruppen und Namen
Wähle mehrere Rahmen (Umschalt-Klick oder Rahmen aufziehen) und klicke **Anordnen → Gruppieren** (Strg+G). Ein Klick auf einen Teil wählt dann die ganze Gruppe, sodass sie sich gemeinsam verschieben, ausrichten, kopieren oder löschen lässt; **Alt-Klick** wählt nur den einen Teil. In den **Ebenen** steht die Gruppe als eigene Zeile mit Namen: Der Pfeil klappt sie ein, ein Doppelklick auf den Namen benennt sie um, das Auge blendet alle Teile aus, das Schloss sperrt sie, und der Pfeil nach unten speichert die Gruppe als **SVG-Datei** (ohne Papier, zugeschnitten auf die Teile). Auch einzelne Rahmen bekommen per Doppelklick in den Ebenen einen eigenen Namen. **Auflösen** (Strg+Umschalt+G) macht wieder einzelne Rahmen daraus. Die Auswahl allein als SVG gibt es auch unter Anordnen → Als SVG und Datei → SVG.

## Text und WordArt in Formen, SVG
**Textrahmen → In Formen** macht aus jedem Buchstaben eine Form mit Bézier-Punkten auf einer neuen Ebene: umfärben, mit **Punkte bearbeiten** verformen, für Schneideplotter und Laser. Bei einer WordArt oder einem SVG-Bild steht **In Formen** im Reiter **Bild**; dort werden auch Flächen und Linien zu Formen. Die Umrisse kommen aus der Schriftdatei selbst, deshalb sehen sie genau aus wie der Text; das Original bleibt ausgeblendet darunter (in den Ebenen wieder einblenden). Zeichen, die eine Schrift nicht enthält, fehlen danach. **Datei → SVG** speichert die aktuelle Seite als SVG-Datei, mit Text als Text (weiter bearbeitbar, die Schrift muss auf dem anderen Gerät vorhanden sein) oder als Formen (sieht überall gleich aus). **Datei → SVG öffnen** oder **Einfügen → SVG** holt eine SVG-Datei als bearbeitbare Formen auf die Seite.

Einfügen → **Infografik** öffnet das Fenster Infografik (dasselbe im Arbeitsblatt): Bausteine wie Kopf, Schritte (Pillen, Bänder, Pfeilkarten, Zickzack-Weg, Reihe, Kreislauf, Pyramide, Trichter), Kennzahlen, Diagramm, Zeitachse, Piktogramm, Vergleich und Text, einzeln ohne Hintergrund oder untereinander als ganze Infografik mit Stilvorlage. Ein Klick in der Vorschau wählt den Baustein, rechts steht sein Inhalt; Doppelklick auf der Seite öffnet das Fenster wieder.

Einfügen → **Diagramm** setzt ein Diagramm mit Beispielzahlen auf die Seite. Die Tabelle steht in der Seitenleiste: Zahlen eintippen oder aus einer Tabellenkalkulation kopieren und in eine Zelle einfügen (erste Zeile Reihen, erste Spalte Kategorien). Im farbigen Reiter **Infografik** wählst du die Art (Säulen, Balken, gestapelt, Linie, Fläche, Kreis, Ring, Piktogramm, Kennzahlen) und die Darstellung (Werte, Legende, Hilfslinien, runde Ecken, Einheit). Die Farben kommen aus dem Farbschema.

Einfügen → **Vorlagen** zeigt Titelseiten, Inhaltsverzeichnisse, Text- und Bildseiten und Poster im Format des Dokuments; ein Klick setzt die Vorlage auf eine neue Seite oder zusätzlich auf diese. Die Vorlagen richten sich nach dem Satzspiegel. **Inhaltsverzeichnis** legt eine neue Seite mit einem Verzeichnis aus allen Überschriften 1 und 2 an, mit Seitenzahlen und Punktlinie. Ändern sich Überschriften oder Seiten: Verzeichnis wählen, im Reiter **Textrahmen** auf **Aktualisieren**.

Einfügen → **Aus Pinnwand** setzt ein Board der Pinnwand auf die Seite (oder eine neue): Zettel werden Textrahmen, deren Text du weiter bearbeiten kannst, Bilder, WordArt und Folien werden Bildrahmen. Lage, Drehung und Größenverhältnisse bleiben, das Ganze passt in den Satzspiegel. So sammelt die Gruppe auf der Pinnwand und setzt danach hier.

## Poster
Links wählst du die Ansicht wie im Arbeitsblatt: **Seiten** untereinander, **Doppelseiten** wie im aufgeschlagenen Heft (auch hier setzt du; bei Broschüren voreingestellt) und **Druckbögen**, so wie die Seiten auf dem Papier liegen (nur zum Ansehen, die blaue Zahl ist die Seitennummer). Eine Seitenminiatur lässt sich in den Ansichten Seiten und Doppelseiten an eine andere Stelle ziehen; ein farbiger Strich zeigt, wo sie landet. Läuft ein verketteter Text dadurch rückwärts, fragt Collegare, ob die Reihenfolge der Textrahmen angepasst werden soll oder die Seite lieber bleibt. Darunter wechselst du zwischen Seitenminiaturen, **Gliederung** (alle Überschriften) und **Elemente** (alle Rahmen je Seite, oben liegt vorn); ein Klick wählt den Rahmen und zeigt ihn. Die Reiter der Seitenleisten lassen sich ziehen, um sie umzustellen; über **⋯** daneben zeigen sie **Symbole statt Wörter** (der Name steht dann beim Darüberfahren). Beides merkt sich das Gerät.\n\n**Ebenen** stehen in der Seitenleiste (Ansicht → Ebenen), rechts oder mit „⇤ links“ über der linken Leiste. Ebenen gelten für das ganze Dokument, die oberste liegt vorn. **+** legt eine neue an, Doppelklick benennt um. Mit dem Auge blendest du aus (auch im Druck), mit dem Schloss sperrst du: Rahmen gesperrter Ebenen lassen sich nicht wählen. Ein Klick auf eine Ebene macht sie zur Ebene für neue Rahmen. Ziehen ordnet Ebenen um und legt Rahmen auf eine andere Ebene oder über einen anderen Rahmen; ⇥ legt die gewählten Rahmen auf diese Ebene. Darüber steht der **Navigator**: er zeigt das ganze Poster; das rote Feld ist der sichtbare Ausschnitt und lässt sich ziehen. Ansicht → „Ganze Seite“ oder Zoom.

## Drucken
Unter **Druck** (Hinweise zum Druckfenster beim Darüberfahren über „Drucken“): Einzelseiten, Mini-Zine (acht A7-Seiten auf einem A4-Blatt, oben kopfüber, Schnitt in der Mitte), Broschüre (Bögen in Heftreihenfolge, beidseitig an der kurzen Kante drucken) oder Poster in Kacheln auf A4/A3 mit Überlappung zum Kleben. Als PDF: im Druckfenster „Als PDF speichern“.`;

type Hit = { f: Frame; pi: number };
type Drag =
  | { k: 'move'; pi: number; p0: [number, number]; orig: Map<string, { x: number; y: number }>; cands: Cands; moved: boolean }
  | { k: 'resize'; pi: number; fid: string; hx: number; hy: number; f0: Frame; p0: [number, number]; cands: Cands }
  | { k: 'rotate'; fid: string; c: [number, number]; a0: number; rot0: number }
  | { k: 'marquee'; pi: number; p0: [number, number]; p1: [number, number]; add: boolean }
  | { k: 'create'; pi: number; tool: Tool; p0: [number, number]; p1: [number, number] }
  | { k: 'pencil'; pi: number; pts: [number, number][]; pr: number[]; pen: boolean; dots: number[] }
  | { k: 'erase'; pi: number; pts?: [number, number][] }
  | { k: 'region'; pi: number; p0: [number, number]; pts: [number, number][]; mode: 'rect' | 'ellipse' | 'lasso'; op: SelOp; base: Region | null; fid?: string; layer?: string }
  | { k: 'clone'; pi: number; fid: string; s: CloneStroke | null; pend: [number, number][]; done?: boolean }
  | { k: 'penDrag'; pi: number; p0: [number, number] }
  | { k: 'node'; fid: string; key: string; part: 'p' | 'i' | 'o'; alt: boolean; p0: [number, number]; c0: PNode[][]; keys: string[] }
  | { k: 'nodebox'; fid: string; pi: number; p0: [number, number]; p1: [number, number]; add: boolean }
  | { k: 'pan'; fid: string; p0: [number, number]; px0: number; py0: number }
  | { k: 'guide'; axis: 'v' | 'h'; idx: number; pi: number; at: number | null };
type Cands = { xs: number[]; ys: number[] };

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export default function LayoutPage() {
  const [me] = useMe();
  const idParam = useQuery('id');
  const mParam = useQuery('m');
  // ?roh=<Material>: Rohmaterial oder Entwurf gleich nach dem Öffnen einsetzen (aus der Ansicht „Ordnen“)
  const rohParam = useQuery('roh');
  /** Ausdruck aus einer Webseite (Jo, 29. Dezember 2026): ?seite=<Material-Id> */
  const seiteParam = useQuery('seite');
  const rohDone = useRef(false);
  const id = idParam ? Number(idParam) : NaN;
  const mid = mParam ? Number(mParam) : NaN;
  const [project, setProject] = useState<ProjectView | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [doc, setDocRaw] = useState<LayoutDoc | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  /** Fenster „Bild einfügen/ersetzen“ (Wunsch Jo, 26. Dezember 2026); target = Bildrahmen, der das Bild bekommt */
  const [bildQ, setBildQ] = useState<{ target: string | null } | null>(null);
  const [saved, setSaved] = useState<'ok' | 'dirty' | 'saving'>('ok');
  const [selIds, setSel] = useState<string[]>([]);
  const [cur, setCur] = useState(0);
  const [tool, setTool] = useState<Tool>('select');
  /** gewählte Form aus der Galerie (Werkzeug „preset“) */
  const [preset, setPreset] = useState('arrowR');
  /** Seitenleiste Bildbearbeitung (Vorbereitung, Filter, Vektorisieren) */
  const [fxOpen, setFxOpen] = useState(false);
  const [sideTab, setSideTab] = useState<SideTab>('layers');
  // Kopf der linken Leiste: gleitet herein, solange die Maus über der Leiste oder ihrem Kopf ist
  const [sideIn, setSideIn] = useState(false);
  // Seiten in der Übersicht sortieren (Wunsch Jo, 1. Januar 2027): Ziehen, Einfügemarke, Rückfrage bei verketteten Rahmen
  const [thumbDrop, setThumbDrop] = useState<{ i: number; after: boolean } | null>(null);
  const [pageAsk, setPageAsk] = useState<{ from: number; to: number; names: string[] } | null>(null);
  const thumbDrag = useRef<{ from: number; x: number; y: number; on: boolean } | null>(null);
  const thumbDragged = useRef(false);
  const sideT = useRef(0);
  const sideEnter = () => (window.clearTimeout(sideT.current), setSideIn(true));
  const sideLeave = () => (window.clearTimeout(sideT.current), (sideT.current = window.setTimeout(() => setSideIn(false), 400)));
  /** Auswahl einer Fläche (Rechteck oder Lasso) zum Ausschneiden, Kopieren, Löschen, Zuschneiden */
  const [region, setRegion] = useState<Region | null>(null);
  /** Auswahl, die gerade aufgezogen wird (vor dem Verknüpfen mit der bestehenden) */
  const [regionDraft, setRegionDraft] = useState<{ pi: number; ring: Ring } | null>(null);
  /** Pfad-Auswahl: Verknüpfung und Wirkung vom ersten Punkt */
  const pathSel = useRef<{ op: SelOp; base: Region | null; fid?: string; layer?: string } | null>(null);
  /** Klonstempel: Quelle (Alt+Klick) und Abstand zur Quelle beim ersten Strich (ausgerichtet) */
  const [cloneSrc, setCloneSrc] = useState<{ pi: number; p: [number, number]; fid: string } | null>(null);
  const cloneOff = useRef<[number, number] | null>(null);
  /** nächster Klick setzt die Quelle (gleich nach dem Wählen des Stempels und über „Quelle neu setzen“) */
  const [cloneArm, setCloneArm] = useState(false);
  const [colorTarget, setColorTarget] = useState<ColorTarget>('draw');
  // Reiter folgen dem Werkzeug: Malen zeigt die Pinsel, Diagramm und Bild bearbeiten ihre Kontextreiter
  useEffect(() => {
    if (!selModeOf(tool)) (setRegion(null), setRegionDraft(null));
    // Auswahl und Stempel zeigen ihre Einstellungen in der Seitenleiste
    if (tool === 'clone') setCloneArm(true);
    if (selModeOf(tool) || tool === 'clone') {
      setSideTab(tool === 'clone' ? 'clone' : 'sel');
      setViewRaw((v) => (v.panel === 'off' ? { ...v, panel: 'right' } : v));
    }
  }, [tool]);
  useEffect(() => {
    if (tool === 'pencil') setSideTab((t) => (t === 'tool' || t === 'color' ? t : 'brush'));
  }, [tool]);
  useEffect(() => {
    if (fxOpen) setSideTab('fx');
  }, [fxOpen]);
  /** Fenster Infografik: neuer Rahmen (fid null) oder vorhandener */
  const [infoEd, setInfoEd] = useState<{ fid: string | null; kind?: 'mindmap' } | null>(null);
  const [tab, setTab] = useState<Tab>('insert');
  const [zoom, setZoom] = useState(0);
  /** Zoom auf eine Seite oder einen Rahmen (zweiter Klick links) und was vorher eingestellt war */
  const focusRef = useRef<{ key: string; zoom: number; sx: number; sy: number } | null>(null);
  const thumbArmed = useRef<number | null>(null);
  const [flow, setFlow] = useState<FlowOut | null>(null);
  const [editing, setEditing] = useState<{ fid: string; col: number; pre: string[]; post: string[]; html: { __html: string } } | null>(null);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  /** Ansicht links wie im Arbeitsblatt: Seiten, Doppelseiten (lesen wie im Heft), Druckbögen (nur ansehen) */
  const [mode, setMode] = useState<'pages' | 'spreads' | 'sheets'>('pages');
  const [leftTab, setLeftTab] = useState<'thumbs' | 'outline' | 'frames'>('thumbs');
  /** Tabstopps des Absatzes an der Schreibmarke (Lineal über dem Textrahmen) */
  /** Ebene für neue Rahmen */
  const [activeLayer, setActiveLayer] = useState('base');
  const [tabStops, setTabStops] = useState<TabStop[] | null>(null);
  // Seitenlineale aus (Jo: „stört irgendwie“); beim Schreiben erscheint ein Lineal für Tabs über dem Rahmen
  const [view, setViewRaw] = useState<ViewOpts>({ nav: false, rulers: false, edges: true, preview: false, side: true, panel: 'right' });
  const [snaps, setSnaps] = useState<{ v: number[]; h: number[]; pi: number } | null>(null);
  const [ghost, setGhost] = useState<{ pi: number; kind: 'rect' | 'path'; x: number; y: number; w: number; h: number; pts?: [number, number][]; dots?: number[] } | null>(null);
  const [penPts, setPenPts] = useState<{ pi: number; nodes: PNode[]; hover?: [number, number] } | null>(null);
  /** Punkte eines Pfads bearbeiten (Wunsch Jo, 23. Dezember 2026) */
  /** Punktmodus: Form und gewählte Punkte („Kontur:Nummer“, 0 = Hauptkontur, ab 1 Löcher und weitere Teile) */
  const [nodeEd, setNodeEd] = useState<{ fid: string; sel: string[] } | null>(null);
  const [drawStyle, setDrawStyleRaw] = useState<DrawStyle>({ stroke: 'ink', sw: 1.5, smooth: true });
  const [pan, setPan] = useState<string | null>(null);
  const [paintIn, setPaintIn] = useState(false);
  const [cutout, setCutout] = useState<string | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [bentoOpen, setBentoOpen] = useState(false);
  const [moodleOpen, setMoodleOpen] = useState(false);
  const [pwEd, setPwEd] = useState<{ kind: PwKind; fid?: string; data: string } | null>(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [gridOpen, setGridOpen] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);
  const [team, setTeam] = useState<TeamInfo | null>(null);
  const [teamOpen, setTeamOpen] = useState(false);
  /** Stand beim letzten Abgleich mit dem Server (gemeinsames Arbeiten): daraus folgt, was ich seither geändert habe */
  const teamBase = useRef<LayoutDoc | null>(null);
  /** Seiten, die gerade andere bearbeiten (Wunsch Jo, 24. Dezember 2026) */
  const [locks, setLocks] = useState<{ page: string; userId: number; name: string }[]>([]);
  /** Seite, auf der ich zuletzt gearbeitet habe, und wann */
  const active = useRef<{ page: string | null; at: number }>({ page: null, at: 0 });
  const changed = useRef(0);
  /** kurze Rückmeldung oben auf der Fläche (z. B. nach dem Umwandeln) */
  const [notice, setStatus] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setStatus(null), 9000);
    return () => clearTimeout(t);
  }, [notice]);
  const [noteMode, setNoteMode] = useState(false);
  const [noteOpen, setNoteOpen] = useState<{ id?: string; page: string; x: number; y: number } | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteFilter, setNoteFilter] = useState<NoteFilter>('all');
  const [ausOpen, setAusOpen] = useState<DocList | null>(null);
  const [ancMenu, setAncMenu] = useState<{ sid: string; el: string; x: number; y: number } | null>(null);
  const [fontsOpen, setFontsOpen] = useState(false);
  const [openThreads, setOpenThreads] = useState<Set<string>>(() => new Set());
  const outlineRef = useRef<{ pi: number; fid: string; level: number; text: string }[]>([]);
  const [printing, setPrinting] = useState(false);
  const [fontTick, setFontTick] = useState(0);
  const hist = useRef<{ undo: LayoutDoc[]; redo: LayoutDoc[]; at: number }>({ undo: [], redo: [], at: 0 });
  const measure = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const pageEls = useRef(new Map<number, HTMLDivElement>());
  const drag = useRef<Drag | null>(null);
  const editEl = useRef<HTMLDivElement | null>(null);
  const clip = useRef<{ frames: Frame[]; stories: Story[] } | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const svgIn = useRef<HTMLInputElement>(null);
  const imgTarget = useRef<string | null>(null);
  const docRef = useRef<LayoutDoc | null>(null);
  docRef.current = doc;

  // ---------- Laden und Speichern ----------
  useEffect(() => {
    if (!Number.isInteger(id) || !Number.isInteger(mid)) return;
    get<ProjectView>(`/api/projects/${id}`).then(setProject, (e) => setError(String(e.message ?? e)));
    get<{ page: { title: string; body: string }; canEdit: boolean; team?: TeamInfo; locks?: typeof locks }>(`/api/projects/${id}/materials/${mid}`).then(
      (r) => {
        const d = parseLayout(inflate(r.page.body, id));
        setDocRaw(d);
        setTeam(r.team ?? null);
        setLocks(r.locks ?? []);
        teamBase.current = d;
        setTitle(r.page.title);
        setCanEdit(r.canEdit);
        setViewRaw((v) => ({ ...v, nav: d.kind === 'poster' }));
        if (!r.canEdit) setViewRaw((v) => ({ ...v, preview: true, rulers: false, edges: false }));
      },
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
  }, [id, mid]);

  // ---------- Gemeinsame Broschüre (Wunsch Jo, 24. Dezember 2026) ----------
  /** Stand vom Server übernehmen, ohne eigene, noch nicht gespeicherte Änderungen zu verlieren */
  function applyServer(srv: LayoutDoc, sent?: LayoutDoc) {
    const base = teamBase.current;
    teamBase.current = srv;
    const t = team;
    setDocRaw((local) => {
      if (!local || !base || (sent && local === sent) || !t?.role) return srv;
      try {
        // was ich seit dem letzten Abgleich geändert habe, auf den neuen Stand setzen (wie der Server beim Speichern)
        return mergeTeam(srv, local, { role: t.role, sections: t.sections, teacher: t.teacher, touched: [], diff: diffOf(local, base) });
      } catch {
        return srv;
      }
    });
  }
  /** Darf ich auf dieser Seite etwas ändern? Gruppen nur auf ihren Seiten, solange der Abschnitt nicht fertig ist */
  function mayEditPage(pi: number): boolean {
    const d = docRef.current;
    if (d && locks.some((l) => l.page === d.pages[pi]?.id)) return false;
    if (!d?.team || !team || team.role === 'redaktion') return true;
    const x = d.team.sections.find((y) => y.id === d.pages[pi]?.sec);
    return !!x && team.sections.includes(x.id) && !x.done;
  }
  const groupMode = !!doc?.team && team?.role === 'group';
  async function setSectionDone(sec: string, done: boolean) {
    try {
      if (saved !== 'ok') await save();
      const r = await post<{ body: string }>(`/api/projects/${id}/materials/${mid}/abschnitt`, { section: sec, done });
      applyServer(parseLayout(inflate(r.body, id)));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }
  // Stand der anderen regelmäßig holen
  useEffect(() => {
    if (!doc?.team || saved !== 'ok' || editing) return;
    const t = setInterval(() => {
      get<{ page: { body: string }; locks?: typeof locks }>(`/api/projects/${id}/materials/${mid}`).then((r) => (applyServer(parseLayout(inflate(r.page.body, id))), setLocks(r.locks ?? [])), () => {});
    }, 20000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!doc?.team, saved, editing, id, mid]);
  // Lebenszeichen: auf welcher Seite ich gerade arbeite (45 Sekunden nach der letzten Änderung gebe ich sie frei)
  const collab = !!team?.role && canEdit;
  const sendHold = useCallback(async () => {
    const a = active.current;
    const page = a.page && Date.now() - Math.max(a.at, changed.current) < 45000 ? a.page : null;
    try {
      const r = await post<{ ok: boolean; locks: typeof locks }>(`/api/projects/${id}/materials/${mid}/seite`, { page });
      setLocks(r.locks);
      if (!r.ok && page) {
        const h = r.locks.find((l) => l.page === page);
        active.current = { page: null, at: 0 };
        setError(`${h?.name ?? 'Jemand'} bearbeitet diese Seite gerade. Sobald die Seite frei ist, kannst du weitermachen.`);
      }
    } catch {
      /* nächster Versuch beim nächsten Lebenszeichen */
    }
  }, [id, mid]);
  useEffect(() => {
    if (!collab) return;
    const t = setInterval(() => void sendHold(), 10000);
    return () => clearInterval(t);
  }, [collab, sendHold]);
  /** ich arbeite auf Seite pi: anmelden, wenn sie neu ist */
  function touchPage(pi: number) {
    const pg = docRef.current?.pages[pi]?.id ?? null;
    const isNew = active.current.page !== pg || Date.now() - active.current.at > 40000;
    active.current = { page: pg, at: Date.now() };
    if (collab && isNew) void sendHold();
  }

  // ---------- Notizen auf den Seiten (auch auf fremden Seiten; ändern nur die eigenen) ----------
  async function noteOp(body: Record<string, unknown>) {
    try {
      const r = await post<{ notes: LyNote[] }>(`/api/projects/${id}/materials/${mid}/notiz`, body);
      // ohne Verlauf und ohne Speichern: Notizen gehen eigene Wege
      setDocRaw((d) => (d ? { ...d, notes: r.notes } : d));
      if (teamBase.current) teamBase.current = { ...teamBase.current, notes: r.notes };
      setNoteText('');
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
      return false;
    }
  }
  /** Notizen der Reihe nach (Seite, dann von oben nach unten) */
  function gotoNote(dir: 1 | -1) {
    const d = docRef.current;
    if (!d) return;
    const pos = new Map(d.pages.map((p, k) => [p.id, k]));
    const list = (d.notes ?? [])
      .filter((n) => pos.has(n.page) && (noteFilter === 'all' || (noteFilter === 'open' ? !n.done : n.by === me?.id)))
      .sort((a, b) => pos.get(a.page)! - pos.get(b.page)! || a.y - b.y || a.x - b.x);
    if (!list.length) return;
    const at = list.findIndex((n) => n.id === noteOpen?.id);
    const n = list[at < 0 ? (dir > 0 ? 0 : list.length - 1) : (at + dir + list.length) % list.length];
    showPage(pos.get(n.page)!);
    setNoteText('');
    setNoteOpen({ id: n.id, page: n.page, x: n.x, y: n.y });
  }
  function redInfo(): RedInfo | null {
    const d = doc;
    if (!d || !team?.role || !canEdit) return null;
    const t = d.team;
    const pos = new Map(d.pages.map((p, k) => [p.id, k]));
    const notes = d.notes ?? [];
    return {
      role: team.role,
      teacher: team.teacher,
      team: !!t,
      sections: (t?.sections ?? []).map((x, k) => {
        const pis = d.pages.map((p, i) => (p.sec === x.id ? i : -1)).filter((i) => i >= 0);
        return {
          id: x.id,
          title: x.title,
          color: x.color ?? SEC_COLORS[k % SEC_COLORS.length],
          first: pis[0] ?? 0,
          last: pis[pis.length - 1] ?? 0,
          done: !!x.done,
          over: Object.values(d.stories).some((s) => flow?.over[s.id] && s.frames.some((f) => d.pages[pageOfFrame(d, f)]?.sec === x.id)),
          mine: team.sections.includes(x.id),
        };
      }),
      notesOpen: notes.filter((n) => !n.done).length,
      notesDone: notes.filter((n) => n.done).length,
      noteFilter,
      setNoteFilter,
      gotoNote,
      setDone: (sec, done) => void setSectionDone(sec, done),
      gotoPage: showPage,
      locks: locks.filter((l) => pos.has(l.page)).map((l) => ({ pi: pos.get(l.page)!, name: l.name })),
    };
  }
  function renderNotes(i: number) {
    const d = doc!;
    const pg = d.pages[i];
    const myId = me?.id;
    const ns = (d.notes ?? []).filter((n) => n.page === pg.id && (noteFilter === 'all' || (noteFilter === 'open' ? !n.done : n.by === myId) || n.id === noteOpen?.id));
    const draft = noteOpen && !noteOpen.id && noteOpen.page === pg.id ? noteOpen : null;
    const open = noteOpen?.id ? ns.find((n) => n.id === noteOpen.id) : null;
    const lock = locks.find((l) => l.page === pg.id);
    const inv = `scale(${1 / Math.max(z, 0.01)})`;
    const stop = (e: React.PointerEvent | React.MouseEvent) => e.stopPropagation();
    return (
      <>
        {lock && (
          <>
            <div className={st.secLock} style={{ '--sec': '#b45309' } as React.CSSProperties} />
            <div className={st.holdTag} style={{ transform: inv, transformOrigin: '100% 100%' }}>
              ✎ {lock.name} bearbeitet diese Seite
            </div>
          </>
        )}
        {ns.map((n) => (
          <button
            key={n.id}
            type="button"
            className={`${st.noteDot} ${n.done ? st.noteDone : ''}`}
            style={{ left: `${n.x}mm`, top: `${n.y}mm`, transform: inv }}
            onPointerDown={stop}
            onClick={() => (setNoteOpen(noteOpen?.id === n.id ? null : { id: n.id, page: pg.id, x: n.x, y: n.y }), setNoteText(''))}
            title={`${n.name}: ${n.text}${n.re?.length ? ` (${n.re.length} Antworten)` : ''}`}
            aria-label={`Notiz von ${n.name}`}
          >
            {(n.name.trim()[0] ?? '?').toUpperCase()}
            {n.re?.length ? <small>{n.re.length}</small> : null}
          </button>
        ))}
        {(draft || open) && (
          <div className={st.noteBox} style={{ left: `${(open ?? draft)!.x}mm`, top: `${(open ?? draft)!.y}mm`, transform: inv }} onPointerDown={stop} onKeyDown={(e) => e.stopPropagation()}>
            {open && (
              <>
                <div className={st.noteHead}>
                  <b>{open.name}</b>
                  <small>{new Date(open.at).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}</small>
                  {open.done && <small> · erledigt</small>}
                </div>
                <p>{open.text}</p>
                {(open.re ?? []).map((r, k) => (
                  <p key={k} className={st.noteRe}>
                    <b>{r.name}:</b> {r.text}
                  </p>
                ))}
              </>
            )}
            <textarea autoFocus rows={draft ? 3 : 2} value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder={draft ? 'Notiz zu dieser Stelle …' : 'Antworten …'} maxLength={4000} />
            <div className={st.noteBtns}>
              {draft ? (
                <button type="button" className="btn primary" disabled={!noteText.trim()} onClick={() => void noteOp({ op: 'add', page: pg.id, x: draft.x, y: draft.y, text: noteText }).then((ok) => ok && setNoteOpen(null))}>
                  Anheften
                </button>
              ) : (
                <>
                  <button type="button" className="btn" disabled={!noteText.trim()} onClick={() => void noteOp({ op: 'reply', id: open!.id, text: noteText })}>
                    Antworten
                  </button>
                  <button type="button" className="btn" onClick={() => void noteOp({ op: 'done', id: open!.id, done: !open!.done })} title="Erledigt setzen können die Verfasserin, die Redaktion und die Gruppe der Seite">
                    {open!.done ? 'Wieder offen' : 'Erledigt'}
                  </button>
                  {(open!.by === myId || team?.role === 'redaktion') && (
                    <button type="button" className="btn" onClick={() => void noteOp({ op: 'del', id: open!.id }).then((ok) => ok && setNoteOpen(null))}>
                      Löschen
                    </button>
                  )}
                </>
              )}
              <span style={{ flex: 1 }} />
              <button type="button" className="btn" onClick={() => setNoteOpen(null)}>
                Schließen
              </button>
            </div>
          </div>
        )}
      </>
    );
  }


  const change = useCallback((f: (d: LayoutDoc) => LayoutDoc, merge = false) => {
    setDocRaw((d) => {
      if (!d) return d;
      const h = hist.current;
      const now = Date.now();
      if (!merge || now - h.at > 1000) {
        h.undo.push(d);
        if (h.undo.length > 100) h.undo.shift();
      }
      h.at = now;
      h.redo = [];
      return f(d);
    });
    setSaved('dirty');
    changed.current = Date.now();
  }, []);
  // eigene Schriften: die des Dokuments bekannt machen; benutzt jemand eine eigene, wandert die Datei ins Dokument
  useEffect(() => {
    if (!doc) return;
    registerFonts(doc.fonts);
    const miss = missingDocFonts(doc);
    if (!miss.length) return;
    setDocRaw((d) => (d ? { ...d, fonts: [...(d.fonts ?? []), ...miss.map((f) => ({ css: f.css, label: f.label, group: f.group, src: f.src! }))] } : d));
    setSaved('dirty');
  }, [doc]);
  /** Änderung während eines Zugs (ohne eigenen Rückgängig-Schritt) */
  const live = useCallback((f: (d: LayoutDoc) => LayoutDoc) => {
    setDocRaw((d) => (d ? f(d) : d));
    setSaved('dirty');
  }, []);
  const snapshot = useCallback(() => {
    const d = docRef.current;
    if (!d) return;
    hist.current.undo.push(d);
    if (hist.current.undo.length > 100) hist.current.undo.shift();
    hist.current.redo = [];
    hist.current.at = 0;
  }, []);
  function undo() {
    const h = hist.current;
    const prev = h.undo.pop();
    if (!prev || !doc) return;
    h.redo.push(doc);
    h.at = 0;
    setEditing(null);
    setDocRaw(prev);
    setSaved('dirty');
  }
  function redo() {
    const h = hist.current;
    const next = h.redo.pop();
    if (!next || !doc) return;
    h.undo.push(doc);
    h.at = 0;
    setEditing(null);
    setDocRaw(next);
    setSaved('dirty');
  }

  const body = useMemo(() => (doc ? JSON.stringify(doc) : ''), [doc]);
  const save = useCallback(async () => {
    if (!doc || !canEdit) return;
    setSaved('saving');
    try {
      // Bilder als eigene Dateien hochladen, im Layout stehen nur Verweise (Jo, 27. Dezember 2026)
      const out = await deflate(body, id);
      if (out.length > MAX) {
        setSaved('dirty');
        return setError('Das Layout ist zu groß (höchstens 12 MB ohne Bilder).');
      }
      if (doc.team || team) {
        // gemeinsame Broschüre: der Server führt zusammen und schickt den Stand aller zurück
        const sent = doc;
        const diff = teamBase.current ? diffOf(doc, teamBase.current) : undefined;
        const r = await put<{ body: string }>(`/api/projects/${id}/materials/${mid}/gemeinsam`, { body: out, diff, title: title.trim() || LY_KIND_LABEL[doc.kind] });
        applyServer(parseLayout(inflate(r.body, id)), sent);
      } else await patch(`/api/projects/${id}/materials/${mid}`, { title: title.trim() || LY_KIND_LABEL[doc.kind], body: out });
      setSaved((s) => (s === 'saving' ? 'ok' : s));
      setError('');
    } catch (e) {
      setSaved('dirty');
      setError(e instanceof ApiError ? e.message : String(e));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, canEdit, body, id, mid, title, team]);
  useEffect(() => {
    if (saved !== 'dirty') return;
    const t = setTimeout(() => void save(), 1500);
    return () => clearTimeout(t);
  }, [saved, body, title, save]);
  useEffect(() => {
    if (saved === 'ok') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [saved]);

  // ---------- Textfluss ----------
  useEffect(() => {
    const bump = () => setFontTick((t) => t + 1);
    document.fonts?.addEventListener?.('loadingdone', bump);
    void document.fonts?.ready.then(bump);
    return () => document.fonts?.removeEventListener?.('loadingdone', bump);
  }, []);
  useLayoutEffect(() => {
    if (!doc || !measure.current) return;
    setFlow(flowAll(doc, measure.current));
  }, [doc, fontTick]);

  // ---------- Zoom ----------
  const fit = useCallback(
    (how: 'page' | 'width') => {
      const c = canvas.current;
      if (!c || !doc) return;
      const r = c.getBoundingClientRect();
      const pw = (mode === 'spreads' ? 2 : 1) * doc.w * MM;
      const ph = doc.h * MM;
      const zw = (r.width - 160) / pw;
      const zh = (r.height - 110) / ph;
      setZoom(Math.max(0.05, Math.min(4, how === 'width' ? zw : Math.min(zw, zh))));
    },
    [doc, mode],
  );
  useEffect(() => {
    if (doc && !zoom && canvas.current) fit('page');
  }, [doc, zoom, fit]);
  const z = zoom || 1;

  // ---------- Hilfen ----------
  const find = useCallback((fid: string): Hit | null => {
    const d = docRef.current;
    if (!d) return null;
    for (let pi = 0; pi < d.pages.length; pi++) {
      const f = d.pages[pi].frames.find((x) => x.id === fid);
      if (f) return { f, pi };
    }
    return null;
  }, []);
  useEffect(() => {
    if (nodeEd && !selIds.includes(nodeEd.fid)) setNodeEd(null);
  }, [selIds, nodeEd]);
  const toPi = (fid: string) => find(fid)?.pi ?? 0;
  const sel = useMemo(() => (doc ? (selIds.map((s) => doc.pages.flatMap((p) => p.frames).find((f) => f.id === s)).filter(Boolean) as Frame[]) : []), [doc, selIds]);
  // mit einer Auswahl färbt die Seitenleiste das Gewählte, ohne Auswahl die Zeichenfarbe
  const selKey = selIds.join(',');
  useEffect(() => {
    setColorTarget((t) => (selKey ? (t === 'draw' ? 'fill' : t) : 'draw'));
  }, [selKey]);
  // Klick auf ein Bild öffnet den Reiter Bild, Klick woandershin kehrt zum Reiter davor zurück (Jo, 27. Dezember 2026);
  // von Hand geöffnet (Einfügen → Bild) bleibt er stehen
  const imgBack = useRef<Tab | null>(null);
  const selImg = sel.length > 0 && sel.every((f) => f.type === 'image');
  useEffect(() => {
    if (selImg) {
      if (tab !== 'image' && tab !== 'file') {
        imgBack.current = tab;
        setTab('image');
      }
    } else if (imgBack.current) {
      if (tab === 'image') setTab(imgBack.current);
      imgBack.current = null;
    }
    // nur bei Wechsel der Auswahl
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selImg, selIds.join(',')]);
  const chartSelId = sel.length === 1 && sel[0].type === 'chart' ? sel[0].id : null;
  useEffect(() => {
    if (chartSelId) setSideTab('chart');
  }, [chartSelId]);
  const mapFrames = (d: LayoutDoc, fn: (f: Frame) => Frame | null): LayoutDoc => ({ ...d, pages: d.pages.map((p) => ({ ...p, frames: p.frames.map(fn).filter((x): x is Frame => !!x) })) });
  const setFrames = useCallback(
    (p: Partial<Frame> | ((f: Frame) => Partial<Frame>)) => {
      const ids = new Set(selIds);
      if (!ids.size) return;
      change((d) => mapFrames(d, (f) => (ids.has(f.id) ? { ...f, ...(typeof p === 'function' ? p(f) : p) } : f)), true);
    },
    [selIds, change],
  );
  const storyId = editing ? find(editing.fid)?.f.story : sel.find((f) => f.type === 'text')?.story;
  const story = doc && storyId ? (doc.stories[storyId] ?? null) : null;
  const setStory = useCallback(
    (p: Partial<Story>) => {
      if (!storyId) return;
      if (p.font) void document.fonts?.load(`16px '${p.font}'`).then(() => setFontTick((t) => t + 1));
      if (p.headFont) void document.fonts?.load(`bold 16px '${p.headFont}'`).then(() => setFontTick((t) => t + 1));
      change((d) => ({ ...d, stories: { ...d.stories, [storyId]: { ...d.stories[storyId], ...p } } }), true);
    },
    [storyId, change],
  );
  const toMM = (e: { clientX: number; clientY: number }, pi: number): [number, number] => {
    const el = pageEls.current.get(pi);
    if (!el) return [0, 0];
    const r = el.getBoundingClientRect();
    return [(e.clientX - r.left) / (MM * z), (e.clientY - r.top) / (MM * z)];
  };

  /**
   * Nach dem Verschieben (Jo, 26. Dezember 2026: ein Rahmen verschwand, als er auf die nächste Seite gezogen wurde):
   * Rahmen, deren Mitte jetzt über einer anderen Seite liegt, wandern auf diese Seite, die Lage auf dem Bildschirm bleibt.
   * Über dem Bund einer Doppelseite gehört der Rahmen zu der Seite mit seiner Mitte und ragt auf die andere hinüber.
   * Liegt die Mitte neben allen Seiten, bleibt der Rahmen auf seiner Seite und rückt so weit zurück, dass mindestens
   * 10 mm von ihm sichtbar bleiben; sonst wäre er unsichtbar und nicht mehr zu greifen.
   */
  function rehome(_pi: number, ids: string[]) {
    const d = docRef.current!;
    const k = MM * z;
    const rects = [...pageEls.current.entries()].map(([i, el]) => [i, el.getBoundingClientRect()] as const);
    // Rahmen nach ihrer Seite (über den Bund gezogene liegen auf der Partnerseite)
    const byPage = new Map<number, string[]>();
    d.pages.forEach((p, i) => p.frames.forEach((f) => ids.includes(f.id) && byPage.set(i, [...(byPage.get(i) ?? []), f.id])));
    for (const [pi, list] of byPage) rehomePage(pi, list, rects, k);
  }
  function rehomePage(pi: number, ids: string[], rects: (readonly [number, DOMRect])[], k: number) {
    const d = docRef.current!;
    const from = pageEls.current.get(pi)?.getBoundingClientRect();
    if (!from) return;
    const moves = new Map<string, { to: number; dx: number; dy: number }>();
    for (const f of d.pages[pi].frames) {
      if (!ids.includes(f.id)) continue;
      const cx = from.left + (f.x + f.w / 2) * k, cy = from.top + (f.y + f.h / 2) * k;
      const hit = rects.find(([, r]) => cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom);
      if (hit && hit[0] !== pi && mayEditPage(hit[0])) moves.set(f.id, { to: hit[0], dx: (from.left - hit[1].left) / k, dy: (from.top - hit[1].top) / k });
      else if (!hit) {
        const m = 10;
        const nx = Math.min(Math.max(f.x, m - f.w), d.w - m), ny = Math.min(Math.max(f.y, m - f.h), d.h - m);
        if (nx !== f.x || ny !== f.y) moves.set(f.id, { to: pi, dx: nx - f.x, dy: ny - f.y });
      }
    }
    if (!moves.size) return;
    live((dd) => {
      const moved: { f: Frame; to: number }[] = [];
      const pages = dd.pages.map((p, i) => {
        if (i !== pi) return p;
        return {
          ...p,
          frames: p.frames.flatMap((f) => {
            const mv = moves.get(f.id);
            if (!mv) return [f];
            const nf = { ...f, x: f.x + mv.dx, y: f.y + mv.dy };
            if (mv.to === pi) return [nf];
            moved.push({ f: nf, to: mv.to });
            return [];
          }),
        };
      });
      for (const { f, to } of moved) pages[to] = { ...pages[to], frames: [...pages[to].frames, f] };
      return { ...dd, pages };
    });
    const target = [...moves.values()].find((m) => m.to !== pi);
    if (target) setCur(target.to);
  }

  /** Einrastpunkte einer Seite */
  function cands(pi: number, except: Set<string>): Cands {
    const d = docRef.current!;
    const xs = [0, d.w / 2, d.w, ...d.guides.v];
    const ys = [0, d.h / 2, d.h, ...d.guides.h];
    if (d.grid.snap) {
      const g = gridLines(d, pi);
      for (const [a, b] of g.cols) xs.push(a, b);
      for (const [a, b] of g.rows) ys.push(a, b);
      ys.push(g.t, g.b);
      if (d.grid.base) for (let y = g.t + d.grid.base; y < g.b; y += d.grid.base) ys.push(y);
    }
    for (const f of d.pages[pi].frames) {
      if (except.has(f.id) || f.rot || f.hidden) continue;
      xs.push(f.x, f.x + f.w / 2, f.x + f.w);
      ys.push(f.y, f.y + f.h / 2, f.y + f.h);
    }
    return { xs, ys };
  }
  const near = (v: number[], list: number[], thr: number): { d: number; at: number } | null => {
    let best: { d: number; at: number } | null = null;
    for (const a of v)
      for (const b of list) {
        const dd = b - a;
        if (Math.abs(dd) <= thr && (!best || Math.abs(dd) < Math.abs(best.d))) best = { d: dd, at: b };
      }
    return best;
  };

  // ---------- Verketten ----------
  function link(fromFid: string, toFid: string) {
    change((d) => {
      const a = find(fromFid)?.f;
      const b = find(toFid)?.f;
      if (!a?.story || !b || b.type !== 'text' || !b.story || a.story === b.story) return d;
      const A = d.stories[a.story];
      const B = d.stories[b.story];
      const bText = joinFrags([B.html]);
      const empty = !document.createRange().createContextualFragment(bText).textContent?.trim();
      const frames = [...A.frames];
      frames.splice(frames.indexOf(fromFid) + 1, 0, ...B.frames);
      const stories = { ...d.stories, [A.id]: { ...A, frames, html: empty ? A.html : A.html + bText } };
      delete stories[B.id];
      const ids = new Set(B.frames);
      return { ...mapFrames(d, (f) => (ids.has(f.id) ? { ...f, story: A.id } : f)), stories };
    });
    setLinkFrom(null);
    setSel([toFid]);
  }
  function unlink() {
    const f = sel.find((x) => x.type === 'text');
    if (!f?.story || !doc) return;
    const s = doc.stories[f.story];
    const i = s.frames.indexOf(f.id);
    if (i <= 0) return setError('Dieser Rahmen ist der erste der Kette. Wähle den Rahmen, ab dem getrennt werden soll.');
    change((d) => {
      const S = d.stories[s.id];
      const rest = S.frames.slice(i);
      const nid = uid();
      const ids = new Set(rest);
      return { ...mapFrames(d, (x) => (ids.has(x.id) ? { ...x, story: nid } : x)), stories: { ...d.stories, [s.id]: { ...S, frames: S.frames.slice(0, i) }, [nid]: { ...S, id: nid, frames: rest, html: '<p><br></p>' } } };
    });
  }

  // ---------- Rahmen anlegen ----------
  function addFrame(pi: number, f: Frame, s?: Story) {
    f = withLayer(f);
    change((d) => ({ ...d, pages: d.pages.map((p, k) => (k === pi ? { ...p, frames: [...p.frames, f] } : p)), stories: s ? { ...d.stories, [s.id]: s } : d.stories }));
    setSel([f.id]);
  }
  /**
   * Auswahl anwenden: Ausschneiden (Loch ins Original, Kopie mit nur dem Teil wird gewählt und lässt sich ziehen),
   * Kopieren (nur die Kopie), Löschen (nur das Loch), Zuschneiden (nur der Teil bleibt sichtbar).
   */
  function regionCmd(c: 'cut' | 'copy' | 'delete' | 'crop' | 'clear' | 'invert') {
    const r = region;
    if (!r || c === 'clear') return setRegion(null);
    const d0 = docRef.current;
    if (!d0) return;
    if (c === 'invert') {
      // Gerade-ungerade: ein Ring um alles kehrt die Auswahl um (beim Element nur innerhalb des Elements)
      const f = r.fid ? d0.pages[r.pi].frames.find((x) => x.id === r.fid) : null;
      return setRegion({ ...r, rings: [...r.rings, f ? frameRing(f) : rectRing([-d0.w, -d0.h], [2 * d0.w, 2 * d0.h])] });
    }
    const hit = d0.pages[r.pi].frames.filter((f) => cuttable(f, r.rings) && !layerOf(d0, f).locked && !layerOf(d0, f).hidden && (!r.fid || f.id === r.fid) && (!r.layer || layerOf(d0, f).id === r.layer));
    if (!hit.length) return (setStatus(r.fid ? 'Dieses Element lässt sich nicht zuschneiden (gedreht oder gesperrt).' : 'Unter der Auswahl liegt nichts, was sich schneiden lässt: Bilder, Formen und Striche, nicht gedreht.'), setRegion(null));
    const ids = new Set(hit.map((f) => f.id));
    const pieces = c === 'cut' || c === 'copy' ? hit.map((f) => keepOnly({ ...f, id: uid() }, r.rings)) : [];
    change((dd) => ({
      ...dd,
      pages: dd.pages.map((p, k) => {
        if (k !== r.pi) return p;
        const frames = p.frames.map((f) => (!ids.has(f.id) ? f : c === 'crop' ? keepOnly(f, r.rings) : c === 'copy' ? f : punch(f, r.rings)));
        // Teile direkt über ihrem Original
        const out: Frame[] = [];
        for (const f of frames) {
          out.push(f);
          const i = hit.findIndex((h) => h.id === f.id);
          if (i >= 0 && pieces[i]) out.push(pieces[i]);
        }
        return { ...p, frames: out };
      }),
    }));
    setRegion(null);
    if (pieces.length) {
      setTool('select');
      setCur(r.pi);
      setSel(pieces.map((f) => f.id));
    }
  }
  /** oberstes sichtbares, nicht gesperrtes Element (Bild oder Form) am Punkt p der Seite pi */
  function frameAt(pi: number, p: [number, number], only?: 'image'): Frame | null {
    const d0 = docRef.current;
    if (!d0) return null;
    const fs = stackFrames(d0, d0.pages[pi].frames).filter((f) => !f.hidden && !f.guide && !isLocked(d0, f) && (only ? f.type === only && !!f.src : f.type === 'image' || f.type === 'shape'));
    for (let k = fs.length - 1; k >= 0; k--) {
      const q = toFrame(fs[k], p);
      if (q[0] >= 0 && q[1] >= 0 && q[0] <= fs[k].w && q[1] <= fs[k].h && clipShows(fs[k], p)) return fs[k];
    }
    return null;
  }
  function activeLayerId(): string {
    const ls = layersOf(docRef.current!);
    return ls.some((l) => l.id === activeLayer) ? activeLayer : 'base';
  }
  /** Verknüpfung aus den Tasten beim Beginnen, sonst aus der Seitenleiste */
  const selOpOf = (e: { shiftKey: boolean; altKey: boolean }): SelOp => (e.shiftKey && e.altKey ? 'and' : e.shiftKey ? 'add' : e.altKey ? 'sub' : (drawStyle.selOp ?? 'new'));
  /** worauf eine neue Auswahl wirkt; beim Verknüpfen gilt die der bestehenden */
  function selTarget(pi: number, p: [number, number] | null, base: Region | null): { fid?: string; layer?: string } {
    if (base) return { fid: base.fid, layer: base.layer };
    const sc = drawStyle.selScope ?? 'all';
    if (sc === 'layer') return { layer: activeLayerId() };
    if (sc === 'frame' && p) return { fid: frameAt(pi, p)?.id };
    return {};
  }
  function commitRegion(pi: number, rings: Ring[], op: SelOp, base: Region | null, sc: { fid?: string; layer?: string }) {
    const d0 = docRef.current;
    if (!d0) return;
    let fid = sc.fid;
    if (!base && (drawStyle.selScope ?? 'all') === 'frame' && !fid && rings.length) {
      const b = ringsBox(rings);
      fid = frameAt(pi, [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2])?.id;
      if (!fid) setStatus('Unter der Auswahl liegt kein Bild und keine Form; sie wirkt deshalb auf alle Ebenen.');
    }
    const out = combine(base?.rings ?? [], rings, op, d0.w, d0.h);
    setRegion(out.length ? { pi, rings: out, fid, layer: sc.layer } : null);
  }
  /** Zauberstab (zusammenhängend) und Farbbereich: Seite, Ebene oder Element abtasten */
  async function wandAt(pi: number, p: [number, number], contiguous: boolean, op: SelOp, base: Region | null) {
    const d0 = docRef.current;
    if (!d0) return;
    const sc = selTarget(pi, p, base);
    const scope = base ? (base.fid ? 'frame' : base.layer ? 'layer' : 'all') : (drawStyle.selScope ?? 'all');
    let frames = stackFrames(d0, d0.pages[pi].frames).filter((f) => !f.hidden);
    let limit: Ring[] | undefined;
    if (scope === 'frame') {
      const f = sc.fid ? frames.find((x) => x.id === sc.fid) : null;
      if (!f) return setStatus('Hier liegt kein Bild und keine Form. „Wirkt auf“ in der Seitenleiste auf Ebene oder alle Ebenen stellen, um die Seite abzutasten.');
      frames = [f];
      limit = [frameRing(f)];
    } else if (scope === 'layer') frames = frames.filter((f) => layerOf(d0, f).id === sc.layer);
    const shown = async (f: Frame) => (fxActive(f.fx) ? await applyFx(f.src!, f.fx!).catch(() => f.src!) : f.src!);
    setStatus('Fläche wird gesucht …');
    const { c, k } = await rasterPage(d0, frames, pageEls.current.get(pi) ?? null, shown, scope === 'all' ? paperOf(pi) : undefined);
    const rings = pickColor(c, k, p, drawStyle.selTol ?? 32, contiguous, limit);
    setStatus(null);
    commitRegion(pi, rings, op, base, sc);
  }
  /** Vorschau beim Stempeln: Bild auf der Seite austauschen, ohne das Dokument zu ändern */
  function previewImg(pi: number, fid: string, url: string) {
    pageEls.current.get(pi)?.querySelectorAll<HTMLImageElement>(`.ly-frame[data-fid="${CSS.escape(fid)}"] .ly-img img`).forEach((im) => (im.src = url));
  }
  function finishClone(g: Extract<Drag, { k: 'clone' }>) {
    if (!g.s) return void (g.done = true);
    const url = g.s.finish();
    change((d) => mapFrames(d, (x) => (x.id === g.fid ? { ...x, src: url } : x)));
  }
  /** Fläche füllen mit der Zeichenfarbe; die Fläche kommt unter die Striche der aktiven Ebene */
  async function bucketAt(pi: number, p: [number, number]) {
    const d0 = docRef.current;
    if (!d0) return;
    const frames = stackFrames(d0, d0.pages[pi].frames).filter((f) => !layerOf(d0, f).hidden);
    const r = await fillRegion(frames, d0.w, d0.h, p, Math.min(12, Math.max(1, 8 / (MM * z))));
    if (r === 'none') return;
    if (r === 'open') return setError('Diese Fläche ist nicht geschlossen. Lücken im Umriss schließen oder mit einer Auswahl begrenzen.');
    setError('');
    const nf = nodesToFrame(r.nodes, true) as Frame;
    const f = withLayer({ ...nf, id: uid(), type: 'shape', fill: drawStyle.stroke ?? 'ink', stroke: undefined, sw: 0, holes: r.holes.length ? holesRel(r.holes, nf) : undefined });
    change((dd) => ({ ...dd, pages: dd.pages.map((pg, k) => (k === pi ? { ...pg, frames: [f, ...pg.frames] } : pg)) }));
  }
  /** neuer Rahmen auf die gewählte Ebene */
  function withLayer(f: Frame): Frame {
    const d = docRef.current;
    if (!d?.layers?.length) return f;
    const ls = layersOf(d);
    const l = ls.find((x) => x.id === activeLayer) ?? ls.find((x) => x.id === 'base')!;
    // Text gehört auf die Textebene, nicht davor oder dahinter (eigene Ebenen dürfen Text tragen)
    if (f.type === 'text' && (l.id === 'bg' || l.id === 'fg')) return { ...f, layer: 'base' };
    return { ...f, layer: l.id };
  }
  function createText(pi: number, x: number, y: number, w: number, h: number) {
    const d = docRef.current!;
    const { frame, story: s } = newTextFrame(d, x, y, w, h);
    if (linkFrom) {
      addFrame(pi, frame, s);
      setTimeout(() => link(linkFrom, frame.id), 0);
      return;
    }
    addFrame(pi, frame, s);
    setTool('select');
    setTimeout(() => startEdit(frame.id, 0), 30);
  }
  function shapeFrame(t: Tool, x: number, y: number, w: number, h: number): Frame {
    const ds = drawStyle;
    const base = { id: uid(), type: 'shape' as const, x, y, w, h, stroke: ds.stroke, sw: ds.sw, fill: ds.fill, dash: ds.dash };
    if (t === 'line' || t === 'arrow') return { ...base, shape: 'path', pts: [0, 0, 1, 1], arrow: t === 'arrow' ? 'end' : undefined, fill: undefined };
    return { ...base, shape: t === 'rect' ? 'rect' : t === 'ellipse' ? 'ellipse' : t === 'triangle' ? 'triangle' : 'star', fill: ds.fill ?? (ds.stroke ? undefined : 'accent') };
  }
  /** Linie aus zwei Punkten: Rahmen = umgebendes Rechteck, Punkte relativ */
  function lineFrame(t: Tool, a: [number, number], b: [number, number]): Frame {
    const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
    const w = Math.max(0.5, Math.abs(b[0] - a[0])), h = Math.max(0.5, Math.abs(b[1] - a[1]));
    const f = shapeFrame(t, x, y, w, h);
    f.pts = [(a[0] - x) / w, (a[1] - y) / h, (b[0] - x) / w, (b[1] - y) / h];
    return f;
  }
  function pathFrame(pts: [number, number][], closed: boolean, smooth: boolean): Frame | null {
    if (pts.length < 2) return null;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    const w = Math.max(0.5, Math.max(...xs) - x), h = Math.max(0.5, Math.max(...ys) - y);
    const ds = drawStyle;
    return { id: uid(), type: 'shape', shape: 'path', x, y, w, h, closed, smooth, stroke: ds.stroke ?? 'ink', sw: ds.sw, dash: ds.dash, fill: closed ? ds.fill : undefined, pts: pts.flatMap(([px, py]) => [(px - x) / w, (py - y) / h]) };
  }
  /** Radierer: Freihandstriche unter dem Zeiger entfernen */
  function eraseAt(pi: number, p: [number, number]) {
    const d = docRef.current;
    if (!d) return;
    const hit = d.pages[pi].frames.filter((f) => {
      if (f.type !== 'shape' || f.shape !== 'path' || !f.pts || isLocked(d, f) || layerOf(d, f).hidden || f.rot) return false;
      const r = (f.brush ? brushSize(paramsOf(f.brush, f.bp), f.sw ?? 1) / 2 : ((f.sw ?? 1) * 25.4) / 72 / 2) + 1.2;
      if (p[0] < f.x - r || p[0] > f.x + f.w + r || p[1] < f.y - r || p[1] > f.y + f.h + r) return false;
      for (let i = 0; i + 3 < f.pts.length; i += 2) {
        const ax = f.x + f.pts[i] * f.w, ay = f.y + f.pts[i + 1] * f.h, bx = f.x + f.pts[i + 2] * f.w, by = f.y + f.pts[i + 3] * f.h;
        const dx = bx - ax, dy = by - ay;
        const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(ax + t * dx - p[0], ay + t * dy - p[1]) <= r) return true;
      }
      return false;
    });
    if (!hit.length) return;
    const ids = new Set(hit.map((f) => f.id));
    change((dd) => ({ ...dd, pages: dd.pages.map((pg, k) => (k === pi ? { ...pg, frames: pg.frames.filter((f) => !ids.has(f.id)) } : pg)) }));
  }
  /** Radieren wie mit einem Pinsel: der Umriss des Strichs wird aus Formen, Strichen und Bildern ausgestanzt */
  /** Bildrahmen, in den ein Strich gemalt wird: oberstes sichtbares, nicht gesperrtes, ungedrehtes Bild am Strichanfang */
  function paintHost(pi: number, p: [number, number]): Frame | null {
    const d = docRef.current;
    if (!d) return null;
    const fs = stackFrames(d, d.pages[pi].frames).filter((f) => f.type === 'image' && f.src && !f.rot && !f.hidden && !isLocked(d, f) && !layerOf(d, f).hidden);
    for (let k = fs.length - 1; k >= 0; k--) {
      const f = fs[k];
      if (p[0] >= f.x && p[0] <= f.x + f.w && p[1] >= f.y && p[1] <= f.y + f.h) return f;
    }
    return null;
  }
  function eraseStroke(pi: number, pts: [number, number][]) {
    const d = docRef.current;
    if (!d) return;
    const w = drawStyle.eraseW ?? 4;
    const input = pts.length === 1 ? [pts[0], [pts[0][0] + 0.01, pts[0][1] + 0.01] as [number, number]] : pts;
    const poly = getStroke(input, { size: w, thinning: 0, smoothing: 0.5, streamline: 0.4, simulatePressure: false, last: true }).map(([x, y]) => [x, y] as [number, number]);
    if (poly.length < 3) return;
    const hit = new Set(d.pages[pi].frames.filter((f) => cuttable(f, poly) && !isLocked(d, f) && !layerOf(d, f).hidden).map((f) => f.id));
    if (!hit.size) return;
    change((dd) => ({ ...dd, pages: dd.pages.map((pg, k) => (k === pi ? { ...pg, frames: pg.frames.map((f) => (hit.has(f.id) ? punch(f, poly) : f)) } : pg)) }));
  }
  function finishPen(close: boolean) {
    if (!penPts) return;
    const nodes = penPts.nodes;
    setPenPts(null);
    if (tool === 'cutPath') {
      const ps = pathSel.current;
      pathSel.current = null;
      if (nodes.length >= 3 && ps) commitRegion(penPts.pi, [flattenNodes(nodes)], ps.op, ps.base, ps);
      return;
    }
    if (nodes.length < 2) return;
    const ds = drawStyle;
    addFrame(penPts.pi, { id: uid(), type: 'shape', stroke: ds.stroke ?? 'ink', sw: ds.sw, dash: ds.dash, fill: close ? ds.fill : undefined, ...nodesToFrame(nodes, close) } as Frame);
  }
  /** Rahmen in Pfadpunkte umwandeln (Rechteck, Ellipse, Stern …; Drehung und Spiegelung eingerechnet) und bearbeiten */
  function startNodes(fid: string) {
    const h = find(fid);
    const d = docRef.current;
    if (!h || !d || !editable(h.f) || isLocked(d, h.f)) return;
    const f = h.f;
    if (f.shape !== 'path' || f.rot || f.flipX || f.flipY || (f.smooth && !f.hin)) {
      const closed = f.shape === 'path' ? !!f.closed : true;
      const nf = { ...f, ...contoursToFrame(worldContours(f), closed), radius: undefined };
      change((dd) => mapFrames(dd, (x) => (x.id === fid ? nf : x)));
    }
    setTool('select');
    setSel([fid]);
    setNodeEd({ fid, sel: [] });
  }
  /** Konturen einer Form ändern (Hauptkontur und Löcher, Seitenkoordinaten); null: nichts ändern */
  function setContours(fid: string, fn: (cs: PNode[][], closed: boolean) => PNode[][] | null, hist = true) {
    const d = docRef.current;
    const h = find(fid);
    if (!d || !h) return;
    const cs = fn(contoursOf(h.f), !!h.f.closed);
    if (!cs || !cs.length || !cs[0].length) return;
    const upd = (dd: LayoutDoc) => mapFrames(dd, (x) => (x.id !== fid ? x : { ...x, holes: undefined, ...contoursToFrame(cs, !!x.closed) }));
    if (hist) change(upd);
    else live(upd);
  }
  function setNodes(fid: string, fn: (n: PNode[], closed: boolean) => PNode[] | null, hist = true) {
    setContours(fid, (cs, closed) => {
      const n = fn(cs[0], closed);
      return n ? [n, ...cs.slice(1)] : null;
    }, hist);
  }
  /** Vektorisieren: jede Fläche wird eine Form mit Bézier-Punkten (Löcher gerade-ungerade) auf einer neuen Ebene */
  async function vectorize(fid: string, keep: boolean): Promise<string | null> {
    const h = find(fid);
    const d0 = docRef.current;
    if (!h || !h.f.src || !d0) return null;
    const f = h.f;
    const { W, H, shapes } = await traceShapes(f.src!, f.fx ?? { mode: 'trace' });
    if (!shapes.length) return 'Keine Flächen gefunden. Schwelle oder Farben ändern.';
    if (shapes.length > 1500) return `${shapes.length} Flächen sind zu viele. „Kleinste Fläche“ erhöhen, stärker glätten oder weniger Farben wählen.`;
    // Bildpunkte → Seite (wie das Bild im Rahmen liegt: Einpassen, Ausschnitt, Zoom, Drehung)
    const s = (f.fit === 'contain' ? Math.min : Math.max)(f.w / W, f.h / H);
    const px = (f.px ?? 50) / 100, py = (f.py ?? 50) / 100, z = (f.zoom ?? 100) / 100;
    const ox = (f.w - W * s) * px, oy = (f.h - H * s) * py, Ox = f.w * px, Oy = f.h * py;
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    const a = ((f.rot ?? 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const T = (q: [number, number]): [number, number] => {
      let x = f.x + Ox + (ox + q[0] * s - Ox) * z, y = f.y + Oy + (oy + q[1] * s - Oy) * z;
      if (f.flipX) x = 2 * cx - x;
      if (f.flipY) y = 2 * cy - y;
      const dx = x - cx, dy = y - cy;
      return [cx + dx * ca - dy * sa, cy + dx * sa + dy * ca];
    };
    const TN = (n: PNode): PNode => ({ p: T(n.p), i: T(n.i), o: T(n.o) });
    const ls = layersOf(d0);
    const lid = uid();
    const layer = { id: lid, name: `Vektor: ${frameName(f)[1].slice(0, 24)}`, color: LAYER_COLORS[ls.length % LAYER_COLORS.length] };
    const fl: Frame[] = [];
    for (const sh of shapes) {
      const nodes = sh.nodes.map(TN);
      const nf = nodesToFrame(nodes, true) as Frame;
      // Flächen ganz außerhalb des Rahmens (Bild beschnitten) fallen weg
      if (nf.x > f.x + f.w || nf.y > f.y + f.h || nf.x + nf.w < f.x || nf.y + nf.h < f.y) continue;
      fl.push({ ...nf, id: uid(), type: 'shape', fill: sh.color!, stroke: undefined, sw: 0, holes: holesRel(sh.holes.map((hh) => hh.map(TN)), nf), layer: lid, opacity: f.opacity, blend: f.blend });
    }
    change((dd) => {
      const base = layersOf(dd);
      const idx = base.findIndex((l) => l.id === (f.layer ?? base[0].id));
      const layers = [...base.slice(0, idx + 1), layer, ...base.slice(idx + 1)];
      return {
        ...dd,
        layers,
        pages: dd.pages.map((p, k) => (k === h.pi ? { ...p, frames: [...(keep ? p.frames.map((x) => (x.id === fid ? { ...x, hidden: true } : x)) : p.frames.filter((x) => x.id !== fid)), ...fl] } : p)),
      };
    });
    setActiveLayer(lid);
    setSel(fl.map((x) => x.id));
    setFxOpen(false);
    return `${fl.length} Formen auf der Ebene „${layer.name}“.`;
  }
  // ---------- In Formen umwandeln, SVG (Wunsch Jo, 24. Dezember 2026: „Fotos und Schriften in bearbeitbare SVG“) ----------
  /** Ergebnisse (mm) als Rahmen auf einer Ebene */
  function itemsToFrames(items: SvgItem[], lid: string, d: LayoutDoc): { frames: Frame[]; stories: Story[] } {
    const frames: Frame[] = [];
    const stories: Story[] = [];
    for (const it of items) {
      if (it.kind === 'shape') {
        const nf = nodesToFrame(it.nodes, it.closed) as Frame;
        frames.push({ ...nf, id: uid(), type: 'shape', fill: it.closed ? (it.fill ?? 'none') : undefined, stroke: it.stroke, sw: it.stroke ? Math.round((it.sw ?? 1) * 100) / 100 : 0, holes: it.closed ? holesRel(it.holes, nf) : undefined, opacity: it.opacity, layer: lid });
      } else if (it.kind === 'image') {
        frames.push({ id: uid(), type: 'image', x: it.x, y: it.y, w: Math.max(1, it.w), h: Math.max(1, it.h), rot: it.rot ? Math.round(it.rot * 10) / 10 : undefined, src: it.href, fit: 'cover', layer: lid });
      } else {
        const { frame, story } = newTextFrame(d, it.x, it.y, it.w, it.h, { size: Math.max(4, Math.round(it.size * 10) / 10), color: it.color, font: it.family });
        story.html = '<p>' + it.text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!) + '</p>';
        frames.push({ ...frame, layer: lid });
        stories.push(story);
      }
    }
    return { frames, stories };
  }
  /** Ergebnisse um den Mittelpunkt eines gedrehten oder gespiegelten Rahmens drehen */
  function turnItems(items: SvgItem[], f: Frame): SvgItem[] {
    if (!f.rot && !f.flipX && !f.flipY) return items;
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    const a = ((f.rot ?? 0) * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
    const t = (q: [number, number]): [number, number] => {
      let dx = q[0] - cx, dy = q[1] - cy;
      if (f.flipX) dx = -dx;
      if (f.flipY) dy = -dy;
      return [cx + dx * c - dy * sn, cy + dx * sn + dy * c];
    };
    const tn = (n: PNode): PNode => ({ p: t(n.p), i: t(n.i), o: t(n.o) });
    return items.map((it) => {
      if (it.kind === 'shape') return { ...it, nodes: it.nodes.map(tn), holes: it.holes.map((h) => h.map(tn)) };
      if (it.kind === 'image') {
        const m = t([it.x + it.w / 2, it.y + it.h / 2]);
        return { ...it, x: m[0] - it.w / 2, y: m[1] - it.h / 2, rot: it.rot + (f.rot ?? 0) };
      }
      return it;
    });
  }
  /** SVG-Text aus einer Bildquelle (data:image/svg+xml) */
  function svgTextOf(src: string): string | null {
    if (!/^data:image\/svg\+xml/i.test(src)) return null;
    const k = src.indexOf(',');
    const head = src.slice(0, k), body = src.slice(k + 1);
    try {
      if (/;base64/i.test(head)) return new TextDecoder().decode(Uint8Array.from(atob(body), (ch) => ch.charCodeAt(0)));
      return decodeURIComponent(body);
    } catch {
      return null;
    }
  }
  const canOutline = (f: Frame) => (f.type === 'text' && !!f.story) || (f.type === 'image' && !!f.src && !!svgTextOf(f.src));
  /**
   * Text und WordArt (allgemein: SVG-Bilder) in Formen umwandeln: je Buchstabe eine Form mit Bézier-Punkten auf einer
   * neuen Ebene; das Original bleibt ausgeblendet darunter (Text läuft dort weiter, wenn er verkettet ist).
   */
  async function outlineFrames(ids: string[]) {
    const d0 = docRef.current;
    if (!d0) return;
    if (editing) stopEdit();
    const hs = ids.map((id) => find(id)).filter((h): h is NonNullable<typeof h> => !!h && canOutline(h.f));
    if (!hs.length) return setError('Wähle einen Textrahmen, eine WordArt oder ein SVG-Bild.');
    setError('');
    const all: { pi: number; items: SvgItem[]; f: Frame }[] = [];
    const missing = new Set<string>();
    const skipped = new Set<string>();
    for (const h of hs) {
      const f = h.f;
      const pageEl = pageEls.current.get(h.pi);
      if (!pageEl) continue;
      let items: SvgItem[] = [];
      if (f.type === 'text') {
        const el = pageEl.querySelector(`.ly-frame[data-fid="${CSS.escape(f.id)}"]`) as HTMLElement | null;
        if (!el) continue;
        const keepT = el.style.transform;
        el.style.transform = 'none';
        const r = pageEl.getBoundingClientRect();
        const g = htmlGlyphs(Array.from(el.querySelectorAll('.ly-box, .ly-aside')), (x, y) => [(x - r.left) / (MM * z), (y - r.top) / (MM * z)], 1 / MM);
        el.style.transform = keepT;
        const res = await glyphShapes(g);
        res.missing.forEach((m) => missing.add(m));
        res.skipped.forEach((m) => skipped.add(m));
        items = res.shapes.map((x) => ({ kind: 'shape', nodes: x.nodes, holes: x.holes, closed: true, fill: x.color, opacity: x.opacity }));
      } else {
        const txt = svgTextOf(f.src!)!;
        const m = mountSvg(txt, 1200);
        if (!m) continue;
        try {
          const [, , vw, vh] = m.vb;
          const sc = (f.fit === 'cover' ? Math.max : Math.min)(f.w / vw, f.h / vh);
          const bw = vw * sc, bh = vh * sc;
          const box = { x: f.x + (f.w - bw) * ((f.px ?? 50) / 100), y: f.y + (f.h - bh) * ((f.py ?? 50) / 100), w: bw, h: bh };
          const res = await svgItems(m, box);
          res.missing.forEach((x) => missing.add(x));
          items = res.items;
        } finally {
          m.done();
        }
      }
      all.push({ pi: h.pi, items: turnItems(items, f), f });
    }
    const count = all.reduce((n, x) => n + x.items.length, 0);
    if (!count) return setError(missing.size ? `Für ${[...missing].join(', ')} gibt es keine Schriftdatei (Systemschrift).` : 'Nichts zum Umwandeln gefunden.');
    if (count > 3000) return setError(`${count} Formen sind zu viele auf einmal. Bitte weniger Text auf einmal umwandeln.`);
    const ls = layersOf(d0);
    const lid = uid();
    const first = all[0].f;
    const layer = { id: lid, name: `Formen: ${frameName(first)[1].slice(0, 24)}`, color: LAYER_COLORS[ls.length % LAYER_COLORS.length] };
    const made = all.map((x) => ({ pi: x.pi, fid: x.f.id, ...itemsToFrames(x.items, lid, d0) }));
    const hide = new Set(all.map((x) => x.f.id));
    change((dd) => {
      const base = layersOf(dd);
      const idx = base.findIndex((l) => l.id === (first.layer ?? base[0].id));
      const stories = { ...dd.stories };
      made.forEach((m) => m.stories.forEach((s) => (stories[s.id] = s)));
      return {
        ...dd,
        stories,
        layers: [...base.slice(0, idx + 1), layer, ...base.slice(idx + 1)],
        pages: dd.pages.map((p, k) => {
          const add = made.filter((m) => m.pi === k).flatMap((m) => m.frames);
          return add.length || p.frames.some((x) => hide.has(x.id)) ? { ...p, frames: [...p.frames.map((x) => (hide.has(x.id) ? { ...x, hidden: true } : x)), ...add] } : p;
        }),
      };
    });
    setActiveLayer(lid);
    setSel(made.flatMap((m) => m.frames.map((x) => x.id)));
    setStatus(`${count} Formen auf der Ebene „${layer.name}“; das Original liegt ausgeblendet darunter.${missing.size ? ` Ohne Schriftdatei (bleibt Text): ${[...missing].join(', ')}.` : ''}${skipped.size ? ` Zeichen, die die Schrift nicht enthält, fehlen: ${[...skipped].join(' ')}` : ''}`);
  }
  /** SVG-Datei als Formen auf die aktuelle Seite */
  async function importSvg(file: File) {
    const d0 = docRef.current;
    if (!d0) return;
    if (file.size > 8_000_000) return setError('Die SVG-Datei ist zu groß (höchstens 8 MB).');
    const txt = await file.text();
    const m = mountSvg(txt, 1200);
    if (!m) return setError('Die Datei ist kein lesbares SVG.');
    try {
      const [, , vw, vh] = m.vb;
      const g = gridLines(d0, cur);
      // Größe: wie angegeben (96 dpi), höchstens so groß wie der Satzspiegel
      const natW = vw * (25.4 / 96);
      const sc = Math.min(1, (g.r - g.l) / natW, (g.b - g.t) / (vh * (25.4 / 96)));
      const w = natW * sc, h = vh * (25.4 / 96) * sc;
      const { items, missing } = await svgItems(m, { x: g.l + (g.r - g.l - w) / 2, y: g.t + (g.b - g.t - h) / 2, w, h });
      if (!items.length) return setError('Im SVG gibt es nichts, was sich als Form übernehmen lässt.');
      if (items.length > 3000) return setError(`${items.length} Teile sind zu viele. Bitte das SVG vorher vereinfachen.`);
      const ls = layersOf(d0);
      const lid = uid();
      const layer = { id: lid, name: `SVG: ${file.name.replace(/\.svg$/i, '').slice(0, 24)}`, color: LAYER_COLORS[ls.length % LAYER_COLORS.length] };
      const { frames, stories } = itemsToFrames(items, lid, d0);
      change((dd) => {
        const st = { ...dd.stories };
        stories.forEach((x) => (st[x.id] = x));
        return { ...dd, stories: st, layers: [...layersOf(dd), layer], pages: dd.pages.map((p, k) => (k === cur ? { ...p, frames: [...p.frames, ...frames] } : p)) };
      });
      setActiveLayer(lid);
      setSel(frames.map((x) => x.id));
      setStatus(`${frames.length} Teile aus „${file.name}“ auf der Ebene „${layer.name}“.${missing.length ? ` Ohne Schriftdatei (als Text übernommen): ${missing.join(', ')}.` : ''}`);
    } finally {
      m.done();
    }
  }
  /** Aktuelle Seite als SVG-Datei: Formen, Infografiken und Bilder wie gezeichnet, Text als Text oder als Formen */
  async function exportSvg(textAsShapes: boolean, only?: string[]) {
    const d = docRef.current;
    const pageEl = pageEls.current.get(cur);
    if (!d || !pageEl) return;
    if (editing) stopEdit();
    const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    const r6 = (v: number) => Math.round(v * 1000) / 1000;
    const r = pageEl.getBoundingClientRect();
    const toMMp = (x: number, y: number): [number, number] => [(x - r.left) / (MM * z), (y - r.top) / (MM * z)];
    const out: string[] = [];
    const fontsUsed = new Set<string>();
    // nur die Auswahl oder eine Gruppe (Wunsch Jo, 25. Dezember 2026): ohne Papier, Bildausschnitt um die Teile
    const part = only ? new Set(only) : null;
    const frames = stackFrames(d, d.pages[cur].frames).filter((f) => !part || part.has(f.id));
    if (!frames.length) return;
    if (!part) out.push(`<rect width="${d.w}" height="${d.h}" fill="${esc(paperOf(cur))}"/>`);
    for (const f of frames) {
      if (f.hidden || f.guide) continue;
      const el = pageEl.querySelector(`.ly-frame[data-fid="${CSS.escape(f.id)}"]`) as HTMLElement | null;
      if (!el || getComputedStyle(el).display === 'none') continue;
      const tr = `translate(${r6(f.x)} ${r6(f.y)})${f.rot ? ` rotate(${f.rot} ${r6(f.w / 2)} ${r6(f.h / 2)})` : ''}${f.flipX || f.flipY ? ` translate(${f.flipX ? r6(f.w) : 0} ${f.flipY ? r6(f.h) : 0}) scale(${f.flipX ? -1 : 1} ${f.flipY ? -1 : 1})` : ''}`;
      const op = f.opacity !== undefined && f.opacity < 1 ? ` opacity="${f.opacity}"` : '';
      if (f.type === 'text') {
        const keepT = el.style.transform;
        el.style.transform = 'none';
        const g = htmlGlyphs(Array.from(el.querySelectorAll('.ly-box, .ly-aside')), (x, y) => {
          const q = toMMp(x, y);
          return [q[0] - f.x, q[1] - f.y];
        }, 1 / MM);
        el.style.transform = keepT;
        const rot = f.rot ? ` transform="translate(${r6(f.x)} ${r6(f.y)}) rotate(${f.rot} ${r6(f.w / 2)} ${r6(f.h / 2)})"` : ` transform="translate(${r6(f.x)} ${r6(f.y)})"`;
        if (textAsShapes) {
          const { shapes } = await glyphShapes(g);
          if (shapes.length) out.push(`<g${rot}${op}>${shapes.map((x) => `<path d="${nodesD(x.nodes, true)}${x.holes.map((h) => ' ' + nodesD(h, true)).join('')}" fill="${esc(x.color)}"${x.opacity ? ` fill-opacity="${x.opacity}"` : ''} fill-rule="evenodd"/>`).join('')}</g>`);
        } else {
          // je Zeile ein <text>, jeder Buchstabe an seinem Platz (x-Liste)
          const lines: typeof g[] = [];
          for (const q of g) {
            const l = lines[lines.length - 1];
            const p = l?.[l.length - 1];
            if (p && Math.abs(p.y - q.y) < 0.05 && p.font.family === q.font.family && p.font.weight === q.font.weight && p.font.italic === q.font.italic && p.size === q.size && p.color === q.color) l.push(q);
            else lines.push([q]);
          }
          const parts = lines.map((l) => {
            const f0 = l[0];
            fontsUsed.add(f0.font.family);
            return `<text x="${l.map((q) => r6(q.x)).join(' ')}" y="${r6(f0.y)}" font-family="${esc(f0.font.family)}" font-size="${r6(f0.size)}"${f0.font.weight !== 400 ? ` font-weight="${f0.font.weight}"` : ''}${f0.font.italic ? ' font-style="italic"' : ''} fill="${esc(f0.color)}"${f0.opacity ? ` fill-opacity="${f0.opacity}"` : ''} xml:space="preserve">${esc(l.map((q) => q.ch).join(''))}</text>`;
          });
          if (parts.length) out.push(`<g${rot}${op}>${parts.join('')}</g>`);
        }
      } else if (f.type === 'image' && f.src) {
        out.push(`<g transform="${tr}"${op}><image href="${esc(f.src)}" width="${r6(f.w)}" height="${r6(f.h)}" preserveAspectRatio="xMidYMid ${f.fit === 'contain' ? 'meet' : 'slice'}"/></g>`);
      } else {
        const sv = el.querySelector('svg');
        if (!sv) continue;
        const c = sv.cloneNode(true) as SVGSVGElement;
        c.setAttribute('width', String(r6(f.w)));
        c.setAttribute('height', String(r6(f.h)));
        c.removeAttribute('style');
        c.removeAttribute('class');
        out.push(`<g transform="translate(${r6(f.x)} ${r6(f.y)})${f.rot ? ` rotate(${f.rot} ${r6(f.w / 2)} ${r6(f.h / 2)})` : ''}"${op}>${new XMLSerializer().serializeToString(c)}</g>`);
      }
    }
    let vb = [0, 0, d.w, d.h];
    if (part) {
      // Rahmen samt Drehung umschließen, dazu etwas Rand für Konturen
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const f of frames) {
        const a = ((f.rot ?? 0) * Math.PI) / 180, c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
        const hw = (f.w * c + f.h * sn) / 2, hh = (f.w * sn + f.h * c) / 2, cx = f.x + f.w / 2, cy = f.y + f.h / 2;
        const m = ((f.sw ?? 0) * 0.3528) / 2 + 0.5;
        x0 = Math.min(x0, cx - hw - m), y0 = Math.min(y0, cy - hh - m), x1 = Math.max(x1, cx + hw + m), y1 = Math.max(y1, cy + hh + m);
      }
      vb = [r6(x0), r6(y0), r6(x1 - x0), r6(y1 - y0)];
    }
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${vb[2]}mm" height="${vb[3]}mm" viewBox="${vb.join(' ')}">\n<!-- Collegare, Seite ${cur + 1}${fontsUsed.size ? `; Schriften: ${[...fontsUsed].join(', ')}` : ''} -->\n${out.join('\n')}\n</svg>\n`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([await embed(svg, id)], { type: 'image/svg+xml' }));
    const gname = part ? (() => {
      const gs = [...new Set(frames.map((f) => f.grp))];
      return gs.length === 1 && gs[0] ? d.groups?.[gs[0]] : frames.length === 1 ? frameName(frames[0])[1] : 'Auswahl';
    })() : null;
    a.download = `${(title.trim() || LY_KIND_LABEL[d.kind]).replace(/[\\/:*?"<>|]+/g, '_')} – ${gname ? gname.slice(0, 40).replace(/[\\/:*?"<>|]+/g, '_') : `Seite ${cur + 1}`}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function nodeCmd(c: 'corner' | 'curve' | 'delete' | 'done' | 'all') {
    if (!nodeEd) return;
    if (c === 'done') return setNodeEd(null);
    const h = find(nodeEd.fid);
    if (!h) return;
    if (c === 'all') return setNodeEd({ ...nodeEd, sel: contoursOf(h.f).flatMap((n, ci) => n.map((_, k) => nodeKey(ci, k))) });
    const keys = nodeEd.sel.map(parseKey);
    if (!keys.length) return;
    if (c === 'delete') {
      setContours(nodeEd.fid, (cs, closed) => {
        const out = cs.map((n, ci) => n.filter((_, k) => !keys.some(([a, b]) => a === ci && b === k)));
        // Löcher mit weniger als drei Punkten fallen weg; die Hauptkontur muss bleiben
        if (out[0].length < (closed ? 3 : 2)) {
          setError('So viele Punkte lassen sich nicht löschen: die Form braucht mindestens drei (offen zwei). Zum Entfernen die ganze Form löschen.');
          return null;
        }
        return [out[0], ...out.slice(1).filter((n) => n.length >= 3)];
      });
      setNodeEd({ ...nodeEd, sel: [] });
    } else
      setContours(nodeEd.fid, (cs, closed) =>
        cs.map((n, ci) => {
          let m = n;
          for (const [a, b] of keys) if (a === ci && m[b] && isCorner(m[b]) !== (c === 'corner')) m = toggleNode(m, b, ci === 0 ? closed : true);
          return m;
        }),
      );
  }

  // ---------- Umfluss nach Kontur (Wunsch Jo, 25. Dezember 2026) ----------
  /** Umfluss einstellen: aus, Rahmen, Form, Transparenz oder Helligkeit; bei Bildern wird der Umriss berechnet */
  async function setWrap(by: 'none' | WrapBy) {
    const fs = sel.filter((f) => !isLocked(docRef.current!, f));
    if (!fs.length) return;
    if (by === 'none') return setFrames((f) => (fs.some((x) => x.id === f.id) ? { wrap: undefined } : {}));
    if (by === 'frame' || by === 'shape') return setFrames((f) => (fs.some((x) => x.id === f.id) ? { wrap: true, wrapBy: by === 'frame' ? undefined : f.type === 'shape' ? 'shape' : undefined, wrapRows: undefined } : {}));
    await wrapImages(fs.filter((f) => f.type === 'image' && f.src), by, true);
  }
  async function wrapImages(fs: Frame[], by: 'alpha' | 'luma', hist: boolean, t?: number, light?: boolean) {
    if (!fs.length) return setError('Transparenz und Helligkeit gibt es nur bei Bildern.');
    setStatus('Umriss wird berechnet …');
    const res = new Map<string, Partial<Frame>>();
    for (const f of fs) {
      const tt = t ?? f.wrapT ?? 50, ll = light ?? !!f.wrapLight;
      try {
        const rows = await imageRows(f, by, tt, !ll);
        const any = rows.some((v) => v >= 0);
        // Helligkeit: der Hintergrund des Bildes soll den Text nicht verdecken, daher Mischen „multiplizieren“ (weiß wird
        // durchsichtig) bzw. bei hellen Motiven „negativ multiplizieren“, sofern nichts anderes eingestellt ist
        const blend = by === 'luma' && (!f.blend || f.blend === 'multiply' || f.blend === 'screen') ? (ll ? 'screen' : 'multiply') : f.blend;
        res.set(f.id, { wrap: true, wrapBy: by, wrapRows: rows, wrapT: by === 'luma' ? tt : f.wrapT, wrapLight: by === 'luma' ? ll || undefined : f.wrapLight, blend });
        wrapSigs.current.set(f.id, wrapSig({ ...f, wrapBy: by }));
        if (!any) setStatus(by === 'alpha' ? 'Das Bild hat keine durchsichtigen Teile, die Text freigeben; erst freistellen (Bild → Freistellen).' : 'Bei diesem Schwellwert bleibt nichts übrig; Schwelle ändern oder umkehren.');
        else if (by === 'alpha' && rows.every((v, k) => (k % 2 === 0 ? v <= 0.01 : v >= 0.99)))
          setStatus('Das Bild ist überall undurchsichtig, der Text weicht dem ganzen Rahmen aus. Erst freistellen oder „Helligkeit“ nehmen.');
        else setStatus(by === 'alpha' ? 'Text folgt dem freigestellten Motiv.' : 'Text folgt den ' + (ll ? 'hellen' : 'dunklen') + ' Bildteilen; Mischen „' + (ll ? 'Negativ multiplizieren' : 'Multiplizieren') + '“ lässt den Hintergrund durchscheinen.');
      } catch (e) {
        setError('Der Umriss ließ sich nicht berechnen: ' + String((e as Error)?.message ?? e));
      }
    }
    const upd = (dd: LayoutDoc) => mapFrames(dd, (x) => (res.has(x.id) ? { ...x, ...res.get(x.id)! } : x));
    if (hist) change(upd);
    else live(upd);
  }
  /** was den Umriss eines Bildes verändert: Bild, Filter, Ausschnitt, Seitenverhältnis */
  const wrapSig = (f: Frame) => [f.wrapBy, f.src?.length, f.src?.slice(-40), JSON.stringify(f.fx ?? null), f.zoom, f.px, f.py, f.fit, f.flipX, f.flipY, Math.round((f.w / f.h) * 50)].join('|');
  const wrapSigs = useRef(new Map<string, string>());
  // Umriss nachziehen, wenn sich Bild oder Ausschnitt ändert (beim Laden nicht: der gespeicherte gilt)
  useEffect(() => {
    if (!doc) return;
    const todo: Frame[] = [];
    for (const p of doc.pages)
      for (const f of p.frames) {
        if (!f.wrap || (f.wrapBy !== 'alpha' && f.wrapBy !== 'luma') || !f.src) continue;
        const sig = wrapSig(f);
        const old = wrapSigs.current.get(f.id);
        if (old === undefined) wrapSigs.current.set(f.id, sig);
        else if (old !== sig) todo.push(f);
      }
    if (!todo.length) return;
    const t = setTimeout(() => {
      for (const by of ['alpha', 'luma'] as const) {
        const fs = todo.filter((f) => f.wrapBy === by);
        if (fs.length) void wrapImages(fs, by, false);
      }
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);
  /** Helligkeit: Schwellwert oder Richtung ändern */
  function setWrapLuma(t: number, light: boolean) {
    const fs = sel.filter((f) => f.type === 'image' && f.src && f.wrapBy === 'luma');
    void wrapImages(fs, 'luma', true, t, light);
  }
  /** Umriss als eigene, unsichtbare Form zum Nachziehen; der Rahmen selbst weicht dann nicht mehr aus */
  function wrapGuide() {
    const d = docRef.current;
    const f = sel[0];
    if (!d || !f) return;
    const h = find(f.id);
    if (!h) return;
    let cs: PNode[][] = [];
    if (f.wrapBy === 'shape' && f.type === 'shape') cs = worldContours(f);
    else if (f.wrapRows?.length) cs = rowsToPolys(f).map((poly) => poly.map((p) => ({ p, i: p, o: p })));
    else cs = [[[f.x, f.y], [f.x + f.w, f.y], [f.x + f.w, f.y + f.h], [f.x, f.y + f.h]].map((p) => ({ p: p as PathPt, i: p as PathPt, o: p as PathPt }))];
    if (!cs.length) return setError('Kein Umriss gefunden.');
    cs.sort((a, b) => b.length - a.length);
    // je Stück eine Form, damit der Text zwischen getrennten Teilen durchlaufen kann
    const made: Frame[] = cs.map((c) => ({ id: uid(), type: 'shape', shape: 'path', x: 0, y: 0, w: 1, h: 1, layer: f.layer, wrap: true, wrapBy: 'shape', wrapGap: f.wrapGap, guide: true, ...contoursToFrame([c], true) }) as Frame);
    change((dd) => ({
      ...dd,
      pages: dd.pages.map((p, k) => (k !== h.pi ? p : { ...p, frames: p.frames.flatMap((x) => (x.id === f.id ? [{ ...x, wrap: undefined }, ...made] : [x])) })),
    }));
    setSel([made[0].id]);
    setNodeEd({ fid: made[0].id, sel: [] });
    setStatus('Umfluss-Kontur angelegt (gestrichelt, nicht im Druck): Punkte ziehen, Rahmen aufziehen, Entf löscht. Der Text folgt sofort.');
  }

  // ---------- Pfade verknüpfen (Wunsch Jo, 25. Dezember 2026: Punkte auswählen, Pfade verbinden, boolesche Operationen) ----------
  function pathInfo() {
    const sh = sel.filter((f) => editable(f));
    const open = sh.filter((f) => f.shape === 'path' && !f.closed).length;
    return { shapes: sh.length, open, closed: sh.length - open, parts: sh.some((f) => !!f.holes?.length), stroked: sh.filter((f) => f.stroke && f.stroke !== 'none' && (f.sw ?? 1) > 0).length };
  }
  /** neue Form mit dem Aussehen von `base` (Füllung, Kontur, Ebene …) und neuen Konturen */
  function shapeLike(base: Frame, cs: PNode[][], closed: boolean, keepId = false): Frame {
    return { ...base, id: keepId ? base.id : uid(), type: 'shape', shape: 'path', radius: undefined, smooth: undefined, holes: undefined, ...contoursToFrame(cs, closed), fill: closed ? base.fill : undefined, arrow: closed ? undefined : base.arrow } as Frame;
  }
  /** Rahmen auf einer Seite ersetzen: `drop` fällt weg, `put` kommt an die Stelle des ersten weggefallenen (sonst ans Ende) */
  function replaceFrames(pi: number, drop: Set<string>, put: Frame[]) {
    change((dd) => ({
      ...dd,
      pages: dd.pages.map((p, k) => {
        if (k !== pi) return p;
        const at = p.frames.findIndex((x) => drop.has(x.id));
        const rest = p.frames.filter((x) => !drop.has(x.id));
        const pos = at < 0 ? rest.length : p.frames.slice(0, at).filter((x) => !drop.has(x.id)).length;
        return { ...p, frames: [...rest.slice(0, pos), ...put, ...rest.slice(pos)] };
      }),
    }));
    setSel(put.map((x) => x.id));
  }
  async function pathOp(op: PathOp) {
    const d = docRef.current;
    if (!d) return;
    setError('');
    // im Punktmodus: Schließen, Verbinden der Enden und Auftrennen an den gewählten Punkten
    if (nodeEd && (op === 'cut' || op === 'join' || op === 'close')) {
      const h = find(nodeEd.fid);
      if (!h) return;
      const f = h.f;
      const cs = contoursOf(f);
      if (op === 'join' || op === 'close') {
        if (f.closed) return setError('Der Pfad ist schon geschlossen.');
        setNodeEd(null);
        return replaceFrames(h.pi, new Set([f.id]), [shapeLike({ ...f, fill: f.fill ?? drawStyle.fill }, cs, true, true)]);
      }
      const k = nodeEd.sel.map(parseKey).find(([c]) => c === 0)?.[1];
      if (k === undefined) return setError('Wähle einen Punkt auf dem Pfad, an dem er aufgetrennt werden soll (nicht in einem Loch).');
      setNodeEd(null);
      if (f.closed) return replaceFrames(h.pi, new Set([f.id]), [shapeLike(f, [openAt(cs[0], k)], false, true)]);
      if (k === 0 || k === cs[0].length - 1) return setError('Am Anfang oder Ende lässt sich ein offener Pfad nicht auftrennen.');
      const [a, b] = splitOpenAt(cs[0], k);
      return replaceFrames(h.pi, new Set([f.id]), [shapeLike(f, [a], false, true), shapeLike(f, [b], false)]);
    }
    const pi = sel.length ? (find(sel[0].id)?.pi ?? cur) : cur;
    const frames = stackFrames(d, d.pages[pi].frames).filter((f) => sel.some((x) => x.id === f.id) && editable(f) && !isLocked(d, f));
    if (!frames.length) return setError('Wähle zuerst eine oder mehrere Formen.');
    const base = frames[0];
    const ids = new Set(frames.map((f) => f.id));
    try {
      if (op === 'union' || op === 'subtract' || op === 'intersect' || op === 'exclude') {
        if (frames.length < 2) return setError('Wähle mindestens zwei Formen (mit Umschalt oder einem Rahmen).');
        const res = await boolOp(op, frames.map((f) => worldContours(f)));
        if (!res.length) return setError(op === 'intersect' ? 'Die Formen überschneiden sich nicht.' : 'Vom Ergebnis bleibt nichts übrig.');
        replaceFrames(pi, ids, [shapeLike({ ...base, fill: base.fill ?? drawStyle.fill ?? 'accent' }, res, true, true)]);
        setStatus(op === 'subtract' ? 'Von der untersten Form abgezogen; Reihenfolge unter Anordnen.' : 'Formen verknüpft. Rückgängig mit Strg+Z.');
      } else if (op === 'combine') {
        if (frames.length < 2) return setError('Wähle mindestens zwei Formen zum Kombinieren.');
        replaceFrames(pi, ids, [shapeLike(base, frames.flatMap((f) => worldContours(f)), true, true)]);
        setStatus('Kombiniert: eine Form; wo Teile übereinanderliegen, entsteht ein Loch. „Trennen“ löst sie wieder auf.');
      } else if (op === 'split') {
        const out: Frame[] = [];
        for (const f of frames) {
          // eigenständige Flächen trennen, Löcher bleiben bei ihrer Fläche (ein „o“ bleibt ein „o“); gibt es nur eine
          // Fläche, wird jede Kontur eine Form (so lässt sich „Kombinieren“ wieder auflösen)
          const wc = worldContours(f);
          let groups = wc.length > 1 ? breakApart(wc) : [wc];
          if (groups.length === 1 && wc.length > 1) groups = wc.map((n) => [n]);
          groups.forEach((g, k) => out.push(shapeLike(f, g, f.shape === 'path' ? !!f.closed || g.length > 1 : true, k === 0)));
        }
        replaceFrames(pi, ids, out);
        setStatus(out.length > frames.length ? `Getrennt: ${out.length} Formen.` : 'Hier gibt es nichts zu trennen.');
      } else if (op === 'join' || op === 'close') {
        const open = frames.filter((f) => f.shape === 'path' && !f.closed);
        if (op === 'close' || open.length === 1) {
          if (!open.length) return setError('Wähle einen offenen Pfad.');
          replaceFrames(pi, new Set(open.map((f) => f.id)), open.map((f) => shapeLike({ ...f, fill: f.fill ?? drawStyle.fill }, worldContours(f), true, true)));
          return;
        }
        if (open.length < 2) return setError('Zum Verbinden zwei oder mehr offene Pfade wählen (Linien, gezeichnete Pfade).');
        const r = joinOpen(open.map((f) => worldContours(f)[0]));
        const b0 = stackFrames(d, d.pages[pi].frames).find((f) => open.some((o) => o.id === f.id))!;
        replaceFrames(pi, new Set(open.map((f) => f.id)), [shapeLike(r.closed ? { ...b0, fill: b0.fill ?? drawStyle.fill } : b0, [r.nodes], r.closed, true)]);
        setStatus(r.closed ? 'Verbunden und geschlossen.' : 'Verbunden: ein Pfad.');
      } else if (op === 'stroke') {
        const out: Frame[] = [];
        for (const f of frames) {
          const has = f.stroke && f.stroke !== 'none' && (f.sw ?? 1) > 0;
          if (!has) {
            out.push(f);
            continue;
          }
          const closed = f.shape === 'path' ? !!f.closed : true;
          const res = await strokeToFill(worldContours(f), closed, (f.sw ?? 1) * 0.3528, true);
          if (!res.length) {
            out.push(f);
            continue;
          }
          // Füllung bleibt als eigene Form darunter, der Strich wird eine Fläche in seiner Farbe
          if (closed && f.fill && f.fill !== 'none') out.push({ ...f, stroke: undefined, sw: 0 });
          out.push({ ...shapeLike(f, res, true, !(closed && f.fill && f.fill !== 'none')), fill: f.stroke, stroke: undefined, sw: 0, dash: undefined, arrow: undefined });
        }
        replaceFrames(pi, ids, out);
        setStatus('Strich in Fläche umgewandelt: Punkte bearbeiten, Füllung ändern.');
      }
    } catch (e) {
      setError('Das ließ sich nicht berechnen: ' + String((e as Error)?.message ?? e));
    }
  }
  /** gewählte Punkte (samt Linien dazwischen) als neue Form auf eine Ebene: kopieren oder aus der Form herauslösen */
  function extractNodes(copy: boolean, layer: string) {
    if (!nodeEd) return;
    const h = find(nodeEd.fid);
    if (!h) return;
    const f = h.f;
    const runs = extractRuns(contoursOf(f), !!f.closed, new Set(nodeEd.sel));
    if (!runs.length) return setError('Wähle mindestens zwei benachbarte Punkte (Umschalt-Klick oder Rahmen ziehen).');
    const made = runs.map((r) => ({ ...shapeLike(f, [r.nodes], r.closed), layer, fill: r.closed ? f.fill : undefined, stroke: !r.closed && (!f.stroke || f.stroke === 'none') ? (f.fill ?? 'ink') : f.stroke, sw: !r.closed && !(f.sw ?? 0) ? 1 : f.sw }));
    const keys = nodeEd.sel.map(parseKey);
    let keep: Frame | null = f;
    if (!copy) {
      const cs = contoursOf(f).map((n, ci) => n.filter((_, k) => !keys.some(([a, b]) => a === ci && b === k)));
      keep = cs[0].length >= (f.closed ? 3 : 2) ? shapeLike(f, [cs[0], ...cs.slice(1).filter((n) => n.length >= 3)], !!f.closed, true) : null;
    }
    // „neu“: eigene Ebene direkt über der Ebene der Form
    const ls0 = layersOf(docRef.current!);
    const fresh = layer === 'new' ? { id: uid(), name: `Punkte aus ${frameName(f)[1].slice(0, 24)}`, color: LAYER_COLORS[ls0.length % LAYER_COLORS.length] } : null;
    const lid = fresh?.id ?? layer;
    made.forEach((m) => (m.layer = lid));
    setNodeEd(null);
    change((dd) => {
      const base = layersOf(dd);
      const idx = base.findIndex((l) => l.id === (f.layer ?? base[0].id));
      return {
        ...dd,
        layers: fresh ? [...base.slice(0, idx + 1), fresh, ...base.slice(idx + 1)] : dd.layers,
        pages: dd.pages.map((p, k) => (k !== h.pi ? p : { ...p, frames: [...p.frames.flatMap((x) => (x.id !== f.id ? [x] : keep ? [keep] : [])), ...made] })),
      };
    });
    setActiveLayer(lid);
    setSel(made.map((x) => x.id));
    const ln = fresh?.name ?? ls0.find((l) => l.id === layer)?.name ?? 'Ebene';
    setStatus(`${made.length} ${made.length === 1 ? 'neue Form' : 'neue Formen'} auf „${ln}“${copy ? '' : ', aus der Form herausgelöst'}.`);
  }

  // ---------- Schreiben im Rahmen ----------
  function startEdit(fid: string, colIdx: number) {
    const d = docRef.current;
    const h = find(fid);
    if (!d || !h?.f.story) return;
    // aktuellen Fluss berechnen (Rahmen kann eben erst entstanden sein)
    const fl = measure.current ? flowAll(d, measure.current) : flow;
    if (!fl) return;
    const s = d.stories[h.f.story];
    if (s.link) return setError('Dieser Text kommt aus der Ausarbeitung. Ändere ihn dort; hier gestaltest du Satz, Rahmen und Elemente. Unter Elemente holt „Aktualisieren“ den neuesten Stand.');
    const pieces: { fid: string; col: number; html: string }[] = [];
    for (const f of s.frames) (fl.frags[f] ?? []).forEach((html, k) => pieces.push({ fid: f, col: k, html }));
    let at = pieces.findIndex((p) => p.fid === fid && p.col === colIdx);
    if (at < 0) at = pieces.findIndex((p) => p.fid === fid);
    if (at < 0) return;
    // leeres Feld mitten in der Kette: im letzten nichtleeren schreiben
    const pre = pieces.slice(0, at).map((p) => p.html);
    const post = pieces.slice(at + 1).map((p) => p.html);
    let html = pieces[at].html;
    if (!html.replace(/<span data-flt[^>]*><\/span>/g, '').trim()) {
      // ganzer Text steht davor oder fehlt: Rest des Textes (Übersatz) anhängen
      if (!pre.join('').replace(/<span data-flt[^>]*><\/span>/g, '').trim()) html = html + joinFrags([s.html]);
      else html = html + '<p><br></p>';
    }
    setFlow(fl);
    setSel([fid]);
    setEditing({ fid, col: pieces[at].col, pre, post, html: { __html: html } });
    setTimeout(() => {
      const el = editEl.current;
      if (!el) return;
      el.focus();
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      getSelection()?.removeAllRanges();
      getSelection()?.addRange(r);
    }, 20);
  }
  const onEditInput = useCallback(
    (el: HTMLDivElement) => {
      const e = editing;
      if (!e) return;
      layoutTabs(el);
      // Marken: data-cont nur am ersten, data-brk nur am letzten Absatz; .ly-first nur ganz vorn in der Kette
      const kids = Array.from(el.children).filter((k) => !k.hasAttribute('data-flt'));
      kids.forEach((k, i) => {
        if (i > 0) k.removeAttribute('data-cont');
        if (i < kids.length - 1) k.removeAttribute('data-brk');
        if (i > 0 || e.pre.length) k.classList.remove('ly-first');
      });
      const html = joinFrags([...e.pre, el.innerHTML, ...e.post]);
      const h = find(e.fid);
      if (!h?.f.story) return;
      const sid = h.f.story;
      change((d) => ({ ...d, stories: { ...d.stories, [sid]: { ...d.stories[sid], html } } }), true);
    },
    [editing, change, find],
  );
  const stopEdit = useCallback(() => {
    setEditing(null);
    editEl.current = null;
  }, []);
  // ---------- Tabulatoren ----------
  /** Absätze der Markierung (oder an der Schreibmarke) im bearbeiteten Feld */
  const selBlocks = useCallback((): HTMLElement[] => {
    const el = editEl.current;
    const s = getSelection();
    if (!el || !s?.rangeCount || !el.contains(s.anchorNode)) return [];
    const r = s.getRangeAt(0);
    const all = Array.from(el.children).filter((k) => !k.hasAttribute('data-flt') && r.intersectsNode(k)) as HTMLElement[];
    const b = blockOf(el, s.anchorNode);
    return all.length ? all : b ? [b] : [];
  }, []);
  const readTabs = useCallback(() => {
    const b = selBlocks()[0];
    setTabStops(b ? parseTabs(b.getAttribute('data-tabs')) : null);
  }, [selBlocks]);
  useEffect(() => {
    if (!editing) return setTabStops(null);
    document.addEventListener('selectionchange', readTabs);
    return () => document.removeEventListener('selectionchange', readTabs);
  }, [editing, readTabs]);
  /** Tabstopps der gewählten Absätze ändern */
  const changeTabs = useCallback(
    (fn: (t: TabStop[]) => TabStop[]) => {
      const el = editEl.current;
      if (!el) return;
      const blocks = selBlocks();
      if (!blocks.length) return;
      const next = fn(parseTabs(blocks[0].getAttribute('data-tabs')));
      for (const b of blocks) next.length ? b.setAttribute('data-tabs', formatTabs(next)) : b.removeAttribute('data-tabs');
      setTabStops(next);
      onEditInput(el);
    },
    [selBlocks, onEditInput],
  );
  /** Tabulator an der Schreibmarke einfügen */
  const insertTab = useCallback(() => {
    const el = editEl.current;
    const s = getSelection();
    if (!el || !s?.rangeCount || !el.contains(s.anchorNode)) return;
    const r = s.getRangeAt(0);
    r.deleteContents();
    const t = tabSpan();
    r.insertNode(t);
    r.setStartAfter(t);
    r.collapse(true);
    s.removeAllRanges();
    s.addRange(r);
    onEditInput(el);
  }, [onEditInput]);

  /** Text in der Markierung formatieren */
  const exec = useCallback((cmd: string, val?: string) => {
    const el = editEl.current;
    if (!el) return;
    el.focus();
    document.execCommand('styleWithCSS', false, cmd === 'foreColor' || cmd === 'hiliteColor' ? 'true' : 'false');
    document.execCommand(cmd, false, val);
    onEditInput(el);
  }, [onEditInput]);
  const styleSel = useCallback(
    (css: Partial<CSSStyleDeclaration>) => {
      const el = editEl.current;
      const s = getSelection();
      if (!el || !s?.rangeCount || s.isCollapsed || !el.contains(s.anchorNode)) return setError('Erst Text im Rahmen markieren. Für den ganzen Text gelten die Felder in der Typografie-Seitenleiste.');
      setError('');
      document.execCommand('styleWithCSS', false, 'false');
      document.execCommand('fontName', false, 'lymark');
      el.querySelectorAll('font[face="lymark"]').forEach((n) => {
        const sp = document.createElement('span');
        Object.assign(sp.style, css);
        while (n.firstChild) sp.appendChild(n.firstChild);
        n.replaceWith(sp);
      });
      onEditInput(el);
    },
    [onEditInput],
  );
  const blockClass = useCallback(
    (tag: string, cls?: string) => {
      const el = editEl.current;
      if (!el) return setError('Erst in einen Textrahmen doppelklicken und den Absatz wählen.');
      el.focus();
      document.execCommand('formatBlock', false, tag);
      // Klasse auf die Absätze der Markierung
      const s = getSelection();
      if (s?.rangeCount) {
        const r = s.getRangeAt(0);
        for (const k of Array.from(el.children)) {
          if (k.hasAttribute('data-flt') || !r.intersectsNode(k)) continue;
          k.classList.remove('ly-small', 'ly-lead', 'ly-kicker', 'ly-pull');
          if (cls) k.classList.add(cls);
          if (!k.getAttribute('class')) k.removeAttribute('class');
        }
      }
      onEditInput(el);
    },
    [onEditInput],
  );

  // ---------- Zwischenablage, Anordnen ----------
  function copy() {
    if (!doc || !sel.length) return;
    const stories = sel.filter((f) => f.type === 'text' && f.story).map((f) => doc.stories[f.story!]);
    clip.current = { frames: clone(sel), stories: clone(stories) };
  }
  function pasteFrames(pi = cur, offset = 5) {
    const c = clip.current;
    if (!c) return;
    const map = new Map<string, string>();
    const frames = c.frames.map((f) => {
      const nf = { ...clone(f), id: uid(), x: f.x + offset, y: f.y + offset };
      map.set(f.id, nf.id);
      return nf;
    });
    // Gruppen der Kopie bekommen eigene Kennungen, damit sie nicht mit dem Original zusammen gewählt werden
    const gmap = new Map<string, string>();
    for (const f of frames) if (f.grp) f.grp = gmap.get(f.grp) ?? (gmap.set(f.grp, uid()), gmap.get(f.grp)!);
    const gnames: Record<string, string> = {};
    gmap.forEach((n, o) => (gnames[n] = `${docRef.current?.groups?.[o] ?? 'Gruppe'} (Kopie)`));
    const stories: Record<string, Story> = {};
    for (const f of frames)
      if (f.type === 'text' && f.story) {
        const s = c.stories.find((x) => x.id === f.story);
        const nid = uid();
        stories[nid] = { ...(s ? clone(s) : { html: '<p><br></p>', font: 'Inter', size: 10, lead: 1.3, align: 'left' }), id: nid, frames: [f.id] } as Story;
        f.story = nid;
      }
    change((d) => ({ ...d, stories: { ...d.stories, ...stories }, groups: gmap.size ? { ...d.groups, ...gnames } : d.groups, pages: d.pages.map((p, k) => (k === pi ? { ...p, frames: [...p.frames, ...frames] } : p)) }));
    setSel(frames.map((f) => f.id));
  }
  /**
   * Gruppieren (Wunsch Jo, 25. Dezember 2026: „Elemente müssen gruppiert und benannt werden können … Eine Gruppe kann
   * dann eingeklappt und gemeinsam verschoben werden“). Die Teile rücken in der Stapelfolge zusammen an die Stelle des
   * obersten und auf dessen Ebene; frühere Gruppen der Teile gehen in der neuen auf.
   */
  function groupSel() {
    const d = docRef.current;
    if (!d) return;
    const page = d.pages[cur];
    const ids = new Set(sel.map((f) => f.id).filter((id) => page.frames.some((f) => f.id === id)));
    if (ids.size < 2) return setStatus('Zum Gruppieren mindestens zwei Rahmen auf dieser Seite wählen.');
    const members = page.frames.filter((f) => ids.has(f.id));
    const top = stackFrames(d, members).at(-1) ?? members[members.length - 1];
    const gid = uid();
    const used = new Set(Object.values(d.groups ?? {}));
    let n = Object.keys(d.groups ?? {}).length + 1;
    while (used.has(`Gruppe ${n}`)) n++;
    const name = `Gruppe ${n}`;
    change((x) =>
      pruneGroups({
        ...x,
        groups: { ...x.groups, [gid]: name },
        pages: x.pages.map((p, k) => {
          if (k !== cur) return p;
          const rest = p.frames.filter((f) => !ids.has(f.id));
          const at = rest.findIndex((f) => p.frames.indexOf(f) > p.frames.findIndex((q) => q.id === top.id));
          const moved = p.frames.filter((f) => ids.has(f.id)).map((f) => ({ ...f, grp: gid, layer: top.layer }));
          rest.splice(at < 0 ? rest.length : at, 0, ...moved);
          return { ...p, frames: rest };
        }),
      }),
    );
    setStatus(`„${name}“ aus ${ids.size} Teilen. Ein Klick wählt die ganze Gruppe, Alt-Klick einen einzelnen Teil; Doppelklick auf den Namen in den Ebenen benennt sie um.`);
  }
  /** Gruppe auflösen: alle Gruppen, zu denen gewählte Rahmen gehören */
  function ungroupSel() {
    const gs = new Set(sel.map((f) => f.grp).filter(Boolean));
    if (!gs.size) return;
    change((x) => pruneGroups({ ...x, pages: x.pages.map((p) => ({ ...p, frames: p.frames.map((f) => (f.grp && gs.has(f.grp) ? { ...f, grp: undefined } : f)) })) }));
    setStatus(gs.size > 1 ? `${gs.size} Gruppen aufgelöst.` : 'Gruppe aufgelöst; die Teile bleiben gewählt.');
  }
  function remove() {
    if (!sel.length) return;
    const ids = new Set(sel.filter((f) => !f.locked).map((f) => f.id));
    change((d) => {
      const stories: Record<string, Story> = {};
      for (const s of Object.values(d.stories)) {
        const frames = s.frames.filter((f) => !ids.has(f));
        if (frames.length) stories[s.id] = { ...s, frames };
      }
      return { ...mapFrames(d, (f) => (ids.has(f.id) ? null : f)), stories };
    });
    setSel([]);
  }
  function align(how: 'l' | 'c' | 'r' | 't' | 'm' | 'b', rel: 'sel' | 'margin' | 'page') {
    if (!doc || !sel.length) return;
    const h = find(sel[0].id)!;
    let box: { x: number; y: number; w: number; h: number };
    if (rel === 'page' || (rel === 'sel' && sel.length === 1)) box = { x: 0, y: 0, w: doc.w, h: doc.h };
    else if (rel === 'margin') {
      const g = gridLines(doc, h.pi);
      box = { x: g.l, y: g.t, w: g.r - g.l, h: g.b - g.t };
    } else {
      const x0 = Math.min(...sel.map((f) => f.x)), y0 = Math.min(...sel.map((f) => f.y));
      box = { x: x0, y: y0, w: Math.max(...sel.map((f) => f.x + f.w)) - x0, h: Math.max(...sel.map((f) => f.y + f.h)) - y0 };
    }
    setFrames((f) => (how === 'l' ? { x: box.x } : how === 'c' ? { x: box.x + (box.w - f.w) / 2 } : how === 'r' ? { x: box.x + box.w - f.w } : how === 't' ? { y: box.y } : how === 'm' ? { y: box.y + (box.h - f.h) / 2 } : { y: box.y + box.h - f.h }));
  }
  function distribute(axis: 'h' | 'v') {
    if (sel.length < 3) return setError('Zum Verteilen mindestens drei Rahmen wählen (Umschalt + Klick).');
    const s = [...sel].sort((a, b) => (axis === 'h' ? a.x - b.x : a.y - b.y));
    const first = s[0], last = s[s.length - 1];
    const span = axis === 'h' ? last.x + last.w - first.x : last.y + last.h - first.y;
    const sum = s.reduce((n, f) => n + (axis === 'h' ? f.w : f.h), 0);
    const gap = (span - sum) / (s.length - 1);
    const pos = new Map<string, number>();
    let at = axis === 'h' ? first.x : first.y;
    for (const f of s) (pos.set(f.id, at), (at += (axis === 'h' ? f.w : f.h) + gap));
    setFrames((f) => (axis === 'h' ? { x: pos.get(f.id)! } : { y: pos.get(f.id)! }));
  }
  function order(how: 'front' | 'fwd' | 'back' | 'bottom') {
    const ids = new Set(selIds);
    change((d) => ({
      ...d,
      pages: d.pages.map((p) => {
        const fr = [...p.frames];
        const mine = fr.filter((f) => ids.has(f.id));
        if (!mine.length) return p;
        if (how === 'front') return { ...p, frames: [...fr.filter((f) => !ids.has(f.id)), ...mine] };
        if (how === 'bottom') return { ...p, frames: [...mine, ...fr.filter((f) => !ids.has(f.id))] };
        const step = how === 'fwd' ? 1 : -1;
        const idx = fr.map((f, i) => (ids.has(f.id) ? i : -1)).filter((i) => i >= 0);
        for (const i of step > 0 ? idx.reverse() : idx) {
          const j = i + step;
          if (j < 0 || j >= fr.length || ids.has(fr[j].id)) continue;
          [fr[i], fr[j]] = [fr[j], fr[i]];
        }
        return { ...p, frames: fr };
      }),
    }));
  }
  function addPage(after: number, dup = false) {
    if (groupMode) return setError('Die Seitenzahl eurer Gruppe legt die Redaktion fest. Für mehr Platz bitte bei ihr nachfragen.');
    change((d) => {
      const pages = [...d.pages];
      let p = { id: uid(), frames: [] as Frame[], bg: d.pages[after]?.bg };
      const stories = { ...d.stories };
      if (dup && d.pages[after]) {
        const src = d.pages[after];
        p = { ...p, frames: src.frames.map((f) => {
          const nf = { ...clone(f), id: uid() };
          if (nf.type === 'text' && nf.story) {
            const s = d.stories[nf.story];
            const nid = uid();
            stories[nid] = { ...clone(s), id: nid, frames: [nf.id], html: s.frames[0] === f.id ? s.html : '<p><br></p>' };
            nf.story = nid;
          }
          return nf;
        }) };
      }
      pages.splice(after + 1, 0, p);
      return { ...d, pages, stories };
    });
    setCur(after + 1);
  }
  function delPage(i: number) {
    if (!doc || doc.pages.length <= 1) return;
    if (groupMode) return setError('Die Seitenzahl eurer Gruppe legt die Redaktion fest.');
    const ids = new Set(doc.pages[i].frames.map((f) => f.id));
    change((d) => {
      const stories: Record<string, Story> = {};
      for (const s of Object.values(d.stories)) {
        const frames = s.frames.filter((f) => !ids.has(f));
        if (frames.length) stories[s.id] = { ...s, frames };
      }
      return { ...d, pages: d.pages.filter((_, k) => k !== i), stories };
    });
    setSel([]);
    setCur(Math.max(0, i - 1));
  }
  function movePage(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (!doc || j < 0 || j >= doc.pages.length) return;
    reorderPage(i, j);
  }
  /** Seite from an die Stelle to der neuen Folge; Textketten, die danach rückwärts laufen würden, lösen eine Rückfrage aus */
  function reorderPage(from: number, to: number, fix?: boolean) {
    const d = docRef.current;
    if (!d || from === to || to < 0 || to >= d.pages.length) return;
    if (groupMode) return setError('Die Reihenfolge der Seiten legt die Redaktion fest.');
    const order = d.pages.map((_, k) => k);
    order.splice(to, 0, order.splice(from, 1)[0]);
    const pageOf = new Map<string, number>();
    order.forEach((old, k) => d.pages[old].frames.forEach((f) => pageOf.set(f.id, k)));
    const broken = Object.values(d.stories).filter((st) => {
      const ps = st.frames.map((f) => pageOf.get(f) ?? 0);
      return ps.some((p, k) => k > 0 && p < ps[k - 1]);
    });
    if (broken.length && !fix) {
      const names = broken.map((st) => {
        const t = plain(st.html).trim();
        return t ? `„${t.length > 36 ? t.slice(0, 36) + ' …' : t}“` : 'ein leerer Text';
      });
      return setPageAsk({ from, to, names });
    }
    change((x) => {
      const pages = order.map((k) => x.pages[k]);
      if (!broken.length) return { ...x, pages };
      // Lesefolge der betroffenen Ketten nach der neuen Seitenfolge; auf derselben Seite bleibt die bisherige Folge
      const stories = { ...x.stories };
      for (const b of broken) {
        const st = stories[b.id];
        if (!st) continue;
        const idx = new Map(st.frames.map((f, k) => [f, k]));
        stories[b.id] = { ...st, frames: [...st.frames].sort((a, c) => (pageOf.get(a) ?? 0) - (pageOf.get(c) ?? 0) || idx.get(a)! - idx.get(c)!) };
      }
      return { ...x, pages, stories };
    });
    setCur(to);
    setStatus(broken.length ? `Seite verschoben; ${broken.length === 1 ? 'der verkettete Text läuft' : 'die verketteten Texte laufen'} jetzt in der neuen Seitenfolge.` : `Seite ${from + 1} ist jetzt Seite ${to + 1}.`);
  }
  function thumbDown(e: React.PointerEvent, i: number) {
    if (e.button !== 0 || !canEdit || mode === 'sheets') return;
    thumbDrag.current = { from: i, x: e.clientX, y: e.clientY, on: false };
    thumbDragged.current = false;
    const spreads = mode === 'spreads';
    const mv = (ev: PointerEvent) => {
      const g = thumbDrag.current;
      if (!g) return;
      if (!g.on && Math.hypot(ev.clientX - g.x, ev.clientY - g.y) < 6) return;
      g.on = true;
      let best: { i: number; after: boolean; dist: number } | null = null;
      for (const el of document.querySelectorAll<HTMLElement>('[data-thumb-i]')) {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const inRow = ev.clientY >= r.top && ev.clientY <= r.bottom;
        const dist = spreads ? (inRow ? Math.abs(ev.clientX - cx) : 1e6 + Math.abs(ev.clientY - cy)) : Math.abs(ev.clientY - cy);
        if (!best || dist < best.dist) best = { i: Number(el.dataset.thumbI), after: spreads && inRow ? ev.clientX > cx : ev.clientY > cy, dist };
      }
      setThumbDrop(best ? { i: best.i, after: best.after } : null);
    };
    const up = () => {
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', up);
      const g = thumbDrag.current;
      thumbDrag.current = null;
      setThumbDrop((t) => {
        if (g?.on && t) {
          thumbDragged.current = true;
          const ins = t.i + (t.after ? 1 : 0);
          const to = ins > g.from ? ins - 1 : ins;
          if (to !== g.from) setTimeout(() => reorderPage(g.from, to), 0);
        }
        return null;
      });
    };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
  }
  function toPage(pi: number) {
    const ids = new Set(selIds);
    change((d) => {
      const moving = d.pages.flatMap((p) => p.frames.filter((f) => ids.has(f.id)));
      return { ...d, pages: d.pages.map((p, k) => ({ ...p, frames: [...p.frames.filter((f) => !ids.has(f.id)), ...(k === pi ? moving : [])] })) };
    });
    goPage(pi);
  }
  function goPage(pi: number) {
    setCur(pi);
    pageEls.current.get(pi)?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  }
  /** Stelle einer Seite (mm) in die Mitte des Fensters rollen; „instant“ bricht ein laufendes weiches Rollen ab */
  function scrollToSpot(pi: number, mx: number, my: number, behavior: ScrollBehavior) {
    const c = canvas.current;
    const d = docRef.current;
    const pr = pageEls.current.get(pi)?.getBoundingClientRect();
    if (!c || !d || !pr) return;
    const cr = c.getBoundingClientRect();
    c.scrollTo({ left: c.scrollLeft + pr.left + (mx * pr.width) / d.w - (cr.left + cr.width / 2), top: c.scrollTop + pr.top + (my * pr.height) / d.h - (cr.top + cr.height / 2), behavior });
  }
  /** Ziel nach einem Zoomwechsel: erst rollen, wenn die Seite im neuen Maßstab gezeichnet ist */
  const spotAfterZoom = useRef<{ pi: number; mx: number; my: number } | null>(null);
  useLayoutEffect(() => {
    const t = spotAfterZoom.current;
    if (!t) return;
    spotAfterZoom.current = null;
    scrollToSpot(t.pi, t.mx, t.my, 'instant');
  });
  /** Klick links: in den Druckbögen erst zurück zur Arbeitsansicht */
  function showPage(pi: number) {
    if (mode === 'sheets') {
      setMode(doc?.facing ? 'spreads' : 'pages');
      setCur(pi);
      setTimeout(() => goPage(pi), 80);
    } else goPage(pi);
  }
  function showFrame(pi: number, fid: string) {
    // zweiter Klick auf denselben Eintrag: Rahmen bildfüllend, noch einer: zurück (Jo, 26. Dezember 2026)
    if (mode !== 'sheets' && selIds.length === 1 && selIds[0] === fid) {
      const f = find(fid)?.f;
      if (f) return focusOn('f' + fid, pi, { x: f.x, y: f.y, w: f.w, h: f.h });
    }
    showPage(pi);
    setSel([fid]);
  }
  /** Klick auf ein Vorschaubild: erst hin, beim zweiten Klick die Seite bildfüllend, beim dritten zurück */
  function thumbClick(pi: number, e: React.MouseEvent<HTMLButtonElement>) {
    const d = docRef.current;
    if (d && mode !== 'sheets' && pi === cur && (thumbArmed.current === pi || focusRef.current?.key === 'p' + pi)) {
      // Zweiter Klick: auf die angeklickte Stelle der Miniatur zoomen (ein Drittel der Seitenbreite, Seitenverhältnis
      // des Fensters), noch ein Klick stellt den vorigen Zoom wieder her (Jo, 26. Dezember 2026: „zu ungenau“)
      const mini = (e.currentTarget.firstElementChild as HTMLElement | null)?.getBoundingClientRect();
      const c = canvas.current?.getBoundingClientRect();
      if (!mini || !c || focusRef.current?.key === 'p' + pi) return focusOn('p' + pi, pi, null);
      const u = Math.max(0, Math.min(1, (e.clientX - mini.left) / mini.width));
      const v = Math.max(0, Math.min(1, (e.clientY - mini.top) / mini.height));
      const w = Math.min(d.w, d.w / 3);
      const h = Math.min(d.h, (w * (c.height - 60)) / Math.max(1, c.width - 60));
      const x = Math.max(0, Math.min(d.w - w, u * d.w - w / 2));
      const y = Math.max(0, Math.min(d.h - h, v * d.h - h / 2));
      return focusOn('p' + pi, pi, { x, y, w, h });
    }
    thumbArmed.current = pi;
    // erster Klick: angeklickte Stelle der Miniatur in die Mitte rollen, ohne Zoom (Jo, 26. Dezember 2026)
    const mini = (e.currentTarget.firstElementChild as HTMLElement | null)?.getBoundingClientRect();
    if (d && mini && mode !== 'sheets') {
      setCur(pi);
      const u = Math.max(0, Math.min(1, (e.clientX - mini.left) / mini.width));
      const v = Math.max(0, Math.min(1, (e.clientY - mini.top) / mini.height));
      return scrollToSpot(pi, u * d.w, v * d.h, 'smooth');
    }
    showPage(pi);
  }
  /**
   * Auf einen Bereich zoomen (ganze Seite oder Rahmen), so dass er das Fenster füllt; derselbe Bereich noch einmal
   * stellt Zoom und Lage von vorher wieder her.
   */
  function focusOn(key: string, pi: number, box: { x: number; y: number; w: number; h: number } | null, fixZoom?: number) {
    const c = canvas.current;
    const d = docRef.current;
    if (!c || !d) return;
    const prev = focusRef.current;
    if (prev?.key === key) {
      // zurück zum vorigen Zoom, aber auf dieser Seite bzw. Doppelseite landen, nicht an der Stelle von vorher
      // (Jo, 27. Dezember 2026)
      focusRef.current = null;
      const spot = { pi, mx: key.startsWith('sp') ? d.w : d.w / 2, my: d.h / 2 };
      if (prev.zoom === z) scrollToSpot(spot.pi, spot.mx, spot.my, 'instant');
      else {
        spotAfterZoom.current = spot;
        setZoom(prev.zoom);
      }
      return;
    }
    const b = box ?? { x: 0, y: 0, w: d.w, h: d.h };
    const r = c.getBoundingClientRect();
    const nz = fixZoom ?? Math.max(0.05, Math.min(8, (r.width - 60) / (b.w * MM), (r.height - 60) / (b.h * MM)));
    focusRef.current = { key, zoom: prev ? prev.zoom : z, sx: prev ? prev.sx : c.scrollLeft, sy: prev ? prev.sy : c.scrollTop };
    setCur(pi);
    spotAfterZoom.current = { pi, mx: b.x + b.w / 2, my: b.y + b.h / 2 };
    setZoom(nz);
  }
  /**
   * Klickpunkte an den Miniaturen (Jo, 26. Dezember 2026): zwischen zwei Seiten zeigt die Doppelseite in voller
   * Fensterhöhe, Mitte des oberen Rands zoomt die Seite auf Fensterbreite (oben beginnend). Noch ein Klick: zurück.
   */
  function thumbHot(e: React.MouseEvent, pi: number, how: 'spread' | 'width' | 'lower') {
    e.stopPropagation();
    const c = canvas.current;
    const d = docRef.current;
    if (!c || !d) return;
    thumbArmed.current = pi;
    if (how === 'spread') {
      const nz = Math.max(0.05, Math.min(8, c.clientHeight / (d.h * MM)));
      return focusOn('sp' + pi, pi, { x: 0, y: 0, w: 2 * d.w, h: d.h }, nz);
    }
    // Seitenzahl (Jo, 27. Dezember 2026): zoomt auf die untere Seitenhälfte
    if (how === 'lower') return focusOn('lo' + pi, pi, { x: 0, y: d.h / 2, w: d.w, h: d.h / 2 });
    const nz = Math.max(0.05, Math.min(8, (c.clientWidth - 24) / (d.w * MM)));
    const vh = c.clientHeight / (MM * nz);
    focusOn('pw' + pi, pi, { x: 0, y: 0, w: d.w, h: Math.min(vh, d.h) }, nz);
  }
  function linkAllPages() {
    if (!doc) return;
    const d0 = doc;
    const sid = uid();
    const frames: { pi: number; f: Frame }[] = d0.pages.map((_, pi) => {
      const g = gridLines(d0, pi);
      return { pi, f: { id: uid(), type: 'text', x: g.l, y: g.t, w: g.r - g.l, h: g.b - g.t, story: sid, cols: d0.kind === 'poster' || d0.kind === 'flyer' ? d0.grid.cols : 1, gap: d0.grid.gutter } };
    });
    const { story: s } = newTextFrame(d0, 0, 0, 1, 1);
    change((d) => ({ ...d, stories: { ...d.stories, [sid]: { ...s, id: sid, frames: frames.map((x) => x.f.id), html: '<p><br></p>' } }, pages: d.pages.map((p, k) => ({ ...p, frames: [...p.frames, ...frames.filter((x) => x.pi === k).map((x) => x.f)] })) }));
    setSel([frames[0].f.id]);
  }

  // ---------- Bilder ----------
  async function readImage(file: Blob): Promise<{ src: string; ar: number }> {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = () => rej(new Error('Das Bild ließ sich nicht lesen.'));
        i.src = url;
      });
      const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0, c.width, c.height);
      // durchsichtige Bilder bleiben PNG
      const png = file.type === 'image/png' && g.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v < 250);
      return { src: png ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.85), ar: c.height / c.width };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  async function placeImage(file: Blob, pi = cur, at?: [number, number], from?: BildHerkunft) {
    try {
      const { src, ar } = await readImage(file);
      const target = imgTarget.current;
      imgTarget.current = null;
      if (target) {
        // Filter, Ausschnitt und Zoom bleiben als Einstellung und gelten für das neue Bild (Jo, 26. Dezember 2026)
        change((d) => mapFrames(d, (f) => (f.id === target ? { ...f, src, orig: undefined, cam: from === 'kamera' || undefined } : f)));
        return;
      }
      const d = docRef.current!;
      const g = gridLines(d, pi);
      const w = Math.min(g.r - g.l, (g.cols[0][1] - g.cols[0][0]) * Math.max(1, Math.ceil(d.grid.cols / 2)) + d.grid.gutter * (Math.ceil(d.grid.cols / 2) - 1));
      const h = w * ar;
      const x = at ? at[0] - w / 2 : g.l;
      const y = at ? at[1] - h / 2 : g.t;
      addFrame(pi, { id: uid(), type: 'image', x, y, w, h, src, fit: 'cover', ...(from === 'kamera' ? { cam: true } : {}) });
      setTab('image');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  // ---------- Aus den Notizen ziehen (Wunsch Jo, 1. Januar 2027) ----------
  /**
   * Text und Links aus „Notizen und Quellen“: kurz über einem Textrahmen halten öffnet ihn zum Schreiben, die
   * Schreibmarke folgt dem Zeiger und der Text kommt dort hinein; sonst entsteht ein neuer Textrahmen. Die Herkunft
   * bleibt sichtbar: im Text als Markierung mit der Quelle, beim neuen Rahmen als Zeile „Quelle: …“ darunter.
   */
  const noteDrag = useRef<{ fid: string | null; since: number }>({ fid: null, since: 0 });
  const citeOf = (d: BentoTextDrag) => [d.citation?.author, d.citation?.sourceUrl || d.url].filter(Boolean).join(', ');
  const escH = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function caretAt(x: number, y: number): Range | null {
    const dd = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null; caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
    if (dd.caretRangeFromPoint) return dd.caretRangeFromPoint(x, y);
    const p = dd.caretPositionFromPoint?.(x, y);
    if (!p) return null;
    const r = document.createRange();
    r.setStart(p.offsetNode, p.offset);
    return r;
  }
  function pageAt(x: number, y: number): number | undefined {
    return [...pageEls.current.entries()].find(([, el]) => {
      const r = el.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    })?.[0];
  }
  function noteDragOver(e: React.DragEvent) {
    const t = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    // Textrahmen unter dem Zeiger nach Lage, nicht nach DOM (leere Stellen im Rahmen nehmen keine Zeigerereignisse)
    const pi = pageAt(e.clientX, e.clientY);
    const d0 = docRef.current;
    let h: { f: Frame } | null = null;
    if (pi !== undefined && d0) {
      const [mx, my] = toMM(e, pi);
      const f = [...d0.pages[pi].frames].reverse().find((x) => x.type === 'text' && !x.hidden && !x.rot && mx >= x.x && mx <= x.x + x.w && my >= x.y && my <= x.y + x.h);
      if (f) h = { f };
    }
    if (!h || h.f.type !== 'text' || !e.dataTransfer.types.includes(BENTO_TEXT_MIME)) return void (noteDrag.current = { fid: null, since: 0 });
    if (noteDrag.current.fid !== h.f.id) return void (noteDrag.current = { fid: h.f.id, since: Date.now() });
    if (editing?.fid !== h.f.id) {
      if (Date.now() - noteDrag.current.since < 700) return;
      const box = t?.closest('.ly-box') as HTMLElement | null;
      startEdit(h.f.id, box ? Number(box.dataset.col) : 0);
      return;
    }
    const r = caretAt(e.clientX, e.clientY);
    if (r && editEl.current?.contains(r.startContainer)) {
      editEl.current.focus();
      const sel = getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
    }
  }
  function dropNoteText(d: BentoTextDrag, e: React.DragEvent) {
    noteDrag.current = { fid: null, since: 0 };
    const cite = citeOf(d);
    const text = d.text.trim();
    const el = editEl.current;
    const fr = editing ? document.querySelector(`.ly-frame[data-fid="${CSS.escape(editing.fid)}"]`)?.getBoundingClientRect() : null;
    const inRect = (r?: DOMRect | null) => !!r && e.clientX >= r.left - 4 && e.clientX <= r.right + 4 && e.clientY >= r.top - 4 && e.clientY <= r.bottom + 4;
    if (editing && el && (inRect(el.getBoundingClientRect()) || inRect(fr))) {
      const r = caretAt(e.clientX, e.clientY);
      el.focus();
      if (r && el.contains(r.startContainer)) {
        const sel = getSelection();
        sel?.removeAllRanges();
        sel?.addRange(r);
      }
      const inner = text ? escH(text).replace(/\n/g, '<br>') : `<a href="${escH(d.url ?? '')}">${escH(d.title || d.url || '')}</a>`;
      document.execCommand('insertHTML', false, cite ? `<span data-quelle="${escH(cite)}" title="Quelle: ${escH(cite)}">${inner}</span>` : inner);
      return setStatus(cite ? `Eingefügt, Quelle: ${cite}` : 'Eingefügt.');
    }
    const d0 = docRef.current;
    if (!d0) return;
    const pi = pageAt(e.clientX, e.clientY) ?? cur;
    const at = pageAt(e.clientX, e.clientY) !== undefined ? toMM(e, pi) : null;
    const g = gridLines(d0, pi);
    // Breite: halber Satzspiegel (mind. 60 mm), Höhe grob nach Textmenge in der Grundschrift
    const w = Math.min(g.r - g.l, Math.max(60, (g.r - g.l) / 2));
    const pt = baseSize(d0);
    const perLine = Math.max(10, Math.floor(w / (pt * 0.3528 * 0.5)));
    const lines = (text ? text.split(/\n+/) : ['']).reduce((n, x) => n + Math.max(1, Math.ceil(x.length / perLine)), 0) + (cite ? Math.ceil((cite.length + 8) / perLine) : 0) + (!text && d.url ? 1 : 0);
    const paras = (text ? text.split(/\n+/) : []).map((x) => `<p>${escH(x)}</p>`);
    if (!text && d.url) paras.push(`<p><a href="${escH(d.url)}">${escH(d.title || d.url)}</a></p>`);
    if (cite) paras.push(`<p data-quelle="${escH(cite)}"><small>Quelle: ${escH(cite)}</small></p>`);
    const h = Math.min(g.b - g.t, lines * pt * 0.3528 * 1.45 + 4);
    const x = at ? Math.max(0, Math.min(d0.w - w, at[0] - w / 2)) : g.l;
    const y = at ? Math.max(0, Math.min(d0.h - h, at[1] - 6)) : g.t;
    const { frame, story } = newTextFrame(d0, x, y, w, h);
    addFrame(pi, { ...frame, name: d.title ? `Notiz „${d.title.slice(0, 40)}“` : undefined, cite: cite || undefined }, { ...story, html: paras.join('') || '<p><br></p>' });
    setStatus(cite ? `Neuer Textrahmen aus der Notiz, Quelle: ${cite}` : 'Neuer Textrahmen aus der Notiz.');
  }
  async function dropNoteImage(raw: string, e: React.DragEvent) {
    try {
      const d = JSON.parse(raw) as { url: string; alt?: string; citation?: { author?: string; sourceUrl?: string } };
      const blob = await fetch(d.url, { credentials: 'include' }).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('Das Bild ließ sich nicht laden.'))));
      const pi = pageAt(e.clientX, e.clientY);
      const before = new Set(docRef.current?.pages.flatMap((p) => p.frames.map((f) => f.id)) ?? []);
      await placeImage(blob, pi ?? cur, pi !== undefined ? toMM(e, pi) : undefined);
      const cite = [d.citation?.author, d.citation?.sourceUrl].filter(Boolean).join(', ');
      // Herkunft am neuen Bildrahmen
      change((dd) => mapFrames(dd, (f) => (before.has(f.id) || f.type !== 'image' ? f : { ...f, alt: f.alt || d.alt || undefined, cite: cite || undefined, name: d.alt ? `Bild „${d.alt.slice(0, 40)}“` : f.name })));
      if (cite) setStatus(`Bild aus den Notizen, Quelle: ${cite}`);
    } catch (x) {
      setError(x instanceof Error ? x.message : String(x));
    }
  }

  /** Board der Pinnwand als Rahmen auf die aktuelle oder eine neue Seite (lib/pinImport.ts) */
  async function importBoard(b: PinBoard, newPage: boolean) {
    const d0 = docRef.current!;
    const pi = newPage ? cur + 1 : cur;
    const { frames, stories, skipped } = await boardToFrames(d0, Math.min(pi, d0.pages.length - 1), b);
    if (!frames.length) throw new Error('Auf diesem Board ließ sich nichts übernehmen.');
    change((d) => {
      const pages = [...d.pages];
      if (newPage) pages.splice(cur + 1, 0, { id: uid(), frames: [], bg: d.pages[cur]?.bg });
      pages[pi] = { ...pages[pi], frames: [...pages[pi].frames, ...frames] };
      return { ...d, pages, stories: { ...d.stories, ...Object.fromEntries(stories.map((s) => [s.id, s])) } };
    });
    setSel(frames.map((f) => f.id));
    setPinOpen(false);
    setTimeout(() => goPage(pi), 60);
    if (skipped) setError(`${skipped} Objekt${skipped === 1 ? '' : 'e'} ließ${skipped === 1 ? '' : 'en'} sich nicht übernehmen.`);
  }
  /** Folien aus Bento: jede auf eine eigene neue Seite nach der aktuellen oder (eine) auf diese */
  function importSlides(deck: BentoDeck, idx: number[], newPages: boolean) {
    const d0 = docRef.current!;
    const asNew = newPages || idx.length > 1;
    const made = idx.map((i, k) => {
      const pi = asNew ? cur + 1 + k : cur;
      const r = slideToFrames(d0, Math.min(pi, d0.pages.length - 1), deck, deck.slides[i]);
      return { ...r, frames: r.frames.map(withLayer) };
    });
    const skipped = made.reduce((n, m) => n + m.skipped, 0);
    change((d) => {
      const pages = [...d.pages];
      if (asNew) pages.splice(cur + 1, 0, ...made.map((m) => ({ id: uid(), frames: m.frames, bg: d.pages[cur]?.bg })));
      else pages[cur] = { ...pages[cur], frames: [...pages[cur].frames, ...made[0].frames] };
      return { ...d, pages, stories: { ...d.stories, ...Object.fromEntries(made.flatMap((m) => m.stories).map((x) => [x.id, x])) } };
    });
    setSel(made[0].frames.map((f) => f.id));
    setBentoOpen(false);
    setTimeout(() => goPage(asNew ? cur + 1 : cur), 60);
    if (skipped) setError(`${skipped} Element${skipped === 1 ? '' : 'e'} (Tabellen, Videos) ließ${skipped === 1 ? '' : 'en'} sich nicht übernehmen.`);
  }
  // ---------- Aus Moodle übernehmen (Wunsch Jo, 28. Dezember 2026) ----------
  /** Textrahmen im Satzspiegel einer Seite für eine Geschichte, die sich Seiten anfügt */
  function growFrame(d: LayoutDoc, pi: number, sid: string): Frame {
    const g = gridLines(d, pi);
    return withLayer({ id: uid(), type: 'text', story: sid, x: g.l, y: g.t, w: g.r - g.l, h: g.b - g.t, cols: d.kind === 'poster' || d.kind === 'flyer' ? d.grid.cols : 1, gap: d.grid.gutter, pad: 0 });
  }
  /**
   * Moodle-Inhalt als Geschichte ab der aktuellen (leeren) Seite: Titel, Herkunft, Text mit Bildern; Seiten kommen
   * dazu, bis alles passt (Story.grow). Bilder liegen schon in der Ablage des Projekts.
   */
  useEffect(() => {
    if (!rohParam || !doc || !canEdit || rohDone.current) return;
    rohDone.current = true;
    get<{ page: { body: string } }>(`/api/projects/${id}/materials/${Number(rohParam)}`).then(
      (r) => {
        const st = parseRaw(inflateAbs(r.page.body, id));
        if (st) void importMoodle(st);
      },
      () => {},
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rohParam, doc, canEdit]);
  useEffect(() => {
    if (!seiteParam || !doc || !canEdit || rohDone.current) return;
    rohDone.current = true;
    get<{ page: { title: string; body: string } }>(`/api/projects/${id}/materials/${Number(seiteParam)}`).then(
      (r) => {
        const md = inflateAbs(r.page.body, id);
        const parts = partsFromMd(md, r.page.title);
        if (parts.length) void importMoodle({ title: r.page.title, url: '', parts, images: 0, missing: 0, skipped: 0 });
      },
      () => {},
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seiteParam, doc, canEdit]);
  async function importMoodle(staged: Staged) {
    setMoodleOpen(false);
    const md = partsToDoc(staged);
    const d0 = docRef.current!;
    const pi = d0.pages[cur]?.frames.length ? cur + 1 : cur;
    const g = gridLines(d0, Math.min(pi, d0.pages.length - 1));
    const cols = d0.kind === 'poster' || d0.kind === 'flyer' ? d0.grid.cols : 1;
    const colW = (g.r - g.l - (cols - 1) * d0.grid.gutter) / cols;
    const r = await toStoryHtml(md, id, colW, Math.min(90, (g.b - g.t) * 0.55));
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const head = `<h1>${esc(md.title)}</h1>${md.url ? `<p class="ly-small">Quelle: <a href="${esc(md.url)}">${esc(md.title)}</a></p>` : ''}`;
    const sid = uid();
    const base = newTextFrame(d0, 0, 0, 10, 10, { size: Math.max(8.5, baseSize(d0) * 0.95), hyph: true, align: 'justify' }).story;
    change((d) => {
      const pages = [...d.pages];
      if (pi >= pages.length || pages[pi].frames.length) pages.splice(pi, 0, { id: uid(), frames: [], bg: d.pages[cur]?.bg });
      const f = growFrame(d, pi, sid);
      pages[pi] = { ...pages[pi], frames: [...pages[pi].frames, f] };
      const st: Story = { ...base, id: sid, html: head + r.html, frames: [f.id], grow: true };
      return { ...d, pages, stories: { ...d.stories, [sid]: st } };
    });
    setOpenThreads((o) => new Set(o).add(sid));
    setTimeout(() => goPage(pi), 60);
    const lost = [md.missing ? `${md.missing} Bild${md.missing === 1 ? '' : 'er'} kam${md.missing === 1 ? '' : 'en'} nicht` : '', staged.skipped ? `${staged.skipped} eingebettete${staged.skipped === 1 ? 's Element' : ' Elemente'} (z. B. H5P) blieb${staged.skipped === 1 ? '' : 'en'} draußen` : ''].filter(Boolean);
    if (lost.length) setError(`Aus Moodle übernommen. ${lost.join(', ')}.`);
  }

  // ---------- Ausarbeitung als Broschüre (Wunsch Jo, 24. Dezember 2026) ----------
  /** Texte der Ausarbeitung eines Bereichs (Gruppe) holen */
  async function fetchAus(scope: string | null) {
    return get<DocList>(`/api/projects/${id}/documents?linie=ausarb${scope ? `&bereich=${encodeURIComponent(scope)}` : ''}`);
  }
  /** Textrahmen mit Randspalte im Satzspiegel: Randspalte außen, wie in der Ausarbeitung */
  function linkedFrame(d: LayoutDoc, pi: number, sid: string): Frame {
    const g = gridLines(d, pi);
    const tw = g.r - g.l;
    const gap = Math.max(4, d.grid.gutter);
    const aw = Math.round(tw * 0.3);
    const right = !d.facing || pi % 2 === 0;
    return withLayer({ id: uid(), type: 'text', story: sid, x: right ? g.l : g.l + aw + gap, y: g.t, w: tw - aw - gap, h: g.b - g.t, cols: 1, gap: d.grid.gutter, pad: 0, aside: { side: 'out', w: aw, gap } });
  }
  async function importAus(scope: string | null) {
    setAusOpen(null);
    try {
      const r = await fetchAus(scope);
      const docs = r.docs.filter((x) => x.sectionId !== '__ohne');
      if (!docs.some((x) => x.body?.trim())) return setError('In dieser Ausarbeitung steht noch kein Text.');
      const b = buildLinked(docs);
      const d0 = docRef.current!;
      const sid = uid();
      const base = newTextFrame(d0, 0, 0, 10, 10, { size: Math.max(8.5, baseSize(d0) * 0.95), hyph: true, align: 'justify' }).story;
      // ab der aktuellen Seite: leere Seite nutzen, sonst eine neue dahinter
      const pi = d0.pages[cur]?.frames.length ? cur + 1 : cur;
      change((d) => {
        const pages = [...d.pages];
        if (pi >= pages.length || pages[pi].frames.length) pages.splice(pi, 0, { id: uid(), frames: [], bg: d.pages[cur]?.bg });
        const f = linkedFrame(d, pi, sid);
        pages[pi] = { ...pages[pi], frames: [...pages[pi].frames, f] };
        const sc = r.scopes.find((x) => x.scope === (scope ?? r.scope));
        const st: Story = { ...base, id: sid, html: b.html, frames: [f.id], link: { kind: 'ausarbeitung', scope: scope ?? r.scope, scopeTitle: sc?.title, at: b.at, els: b.els, grow: true } };
        return { ...d, pages, stories: { ...d.stories, [sid]: st } };
      });
      setOpenThreads((o) => new Set(o).add(sid));
      setLeftTab('frames');
      setTimeout(() => goPage(pi), 60);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Die Ausarbeitung ließ sich nicht laden.');
    }
  }
  /** verbundene Geschichte mit dem neuesten Stand der Ausarbeitung abgleichen; Einstellungen der Elemente bleiben */
  async function refreshAus(sid: string, quiet = false) {
    const s0 = docRef.current?.stories[sid];
    if (!s0?.link) return;
    try {
      const r = await fetchAus(s0.link.scope);
      const b = buildLinked(r.docs.filter((x) => x.sectionId !== '__ohne'), s0.link);
      if (b.html === s0.html && b.at === s0.link.at) return quiet || setError('Der Text ist schon auf dem neuesten Stand.');
      change((d) => {
        const s = d.stories[sid];
        if (!s?.link) return d;
        return { ...d, stories: { ...d.stories, [sid]: { ...s, html: b.html, link: { ...s.link, at: b.at, els: b.els } } } };
      });
    } catch {
      if (!quiet) setError('Die Ausarbeitung ließ sich nicht laden.');
    }
  }
  // beim Öffnen: verbundene Texte abgleichen
  const ausSynced = useRef(false);
  useEffect(() => {
    if (!doc || ausSynced.current) return;
    ausSynced.current = true;
    for (const s of Object.values(doc.stories)) if (s.link) void refreshAus(s.id, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);
  // Seiten anfügen, bis der verbundene Text (oder ein Text aus Moodle) passt (höchstens 120 Seiten)
  useEffect(() => {
    if (!doc || !flow) return;
    const s = Object.values(doc.stories).find((x) => (x.link?.grow || x.grow) && flow.over[x.id] && (!doc.team || !doc.pages[pageOfFrame(doc, x.frames[x.frames.length - 1])]?.sec));
    if (!s || doc.pages.length >= 120) return;
    const t = setTimeout(() => {
      live((d) => {
        // neue Seite direkt hinter der Seite des letzten Rahmens
        const last = d.stories[s.id].frames[d.stories[s.id].frames.length - 1];
        const pi = Math.max(0, pageOfFrame(d, last)) + 1;
        const linked = !!d.stories[s.id].link;
        const f = linked ? linkedFrame(d, pi, s.id) : growFrame(d, pi, s.id);
        const pages = [...d.pages];
        // Text aus Moodle: leere Seite dahinter nutzen (die neue Broschüre hat schon Seiten), sonst eine neue
        if (!linked && pages[pi] && !pages[pi].frames.length && !pages[pi].sec) pages[pi] = { ...pages[pi], frames: [f] };
        else pages.splice(pi, 0, { id: uid(), frames: [f], bg: d.pages[pi - 1]?.bg });
        return { ...d, pages, stories: { ...d.stories, [s.id]: { ...d.stories[s.id], frames: [...d.stories[s.id].frames, f.id] } } };
      });
    }, 30);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, flow]);
  /** Modus eines Elements setzen; „Als Element einsetzen“ legt einen eigenen Rahmen neben dem Text an */
  function setElMode(sid: string, eid: string, mode: LinkElMode) {
    setAncMenu(null);
    const d0 = docRef.current;
    const s0 = d0?.stories[sid];
    const el = s0?.link?.els[eid];
    if (!d0 || !s0?.link || !el) return;
    let add: { pi: number; frame: Frame; story: Story } | null = null;
    if (mode === 'frame' && !(el.fid && find(el.fid))) {
      // Rahmen auf der Seite des Ankers, in der Randspalte bzw. unter dem Text
      const fid = Object.entries(elsByFrame(s0, flow?.frags ?? {})).find(([, ids]) => ids.includes(eid))?.[0] ?? s0.frames[0];
      const h = find(fid);
      if (h) {
        const box = h.f.aside ? asideBox(d0, h.f, h.pi) : { x: 0, w: h.f.w * 0.5 };
        const html = `<p class="ly-small">${el.term ? `<b>${el.term}</b>: ` : ''}${el.html}</p>`;
        const nt = newTextFrame(d0, h.f.x + box.x, h.f.y + 10, box.w, 30, { size: Math.max(6, s0.size * 0.8), font: s0.font, lead: 1.3, html });
        add = { pi: h.pi, frame: withLayer(nt.frame), story: nt.story };
      }
    }
    change((d) => {
      const s = d.stories[sid];
      if (!s?.link) return d;
      const e = s.link.els[eid];
      const els = { ...s.link.els, [eid]: { ...e, mode: mode === 'auto' ? undefined : mode, fid: add ? add.frame.id : e.fid } };
      let pages = d.pages;
      let stories = { ...d.stories, [sid]: { ...s, link: { ...s.link, els } } };
      if (add) {
        const a = add;
        pages = d.pages.map((p, i) => (i === a.pi ? { ...p, frames: [...p.frames, a.frame] } : p));
        stories = { ...stories, [a.story.id]: a.story };
      }
      return { ...d, pages, stories };
    });
    if (add) setSel([add.frame.id]);
  }
  /** Anfang eines Rahmens festlegen oder lösen (fester Umbruch vor seinem ersten Absatz) */
  function toggleStart(sid: string, fid: string) {
    const s0 = docRef.current?.stories[sid];
    if (!s0?.link) return;
    const k = s0.link.starts?.[fid] ?? firstKey(flow?.frags[fid]);
    if (!k) return setError('Dieser Rahmen ist leer; er hat keinen Anfang zum Festlegen.');
    change((d) => {
      const s = d.stories[sid];
      if (!s?.link) return d;
      const starts = { ...(s.link.starts ?? {}) };
      if (starts[fid]) delete starts[fid];
      else starts[fid] = k;
      return { ...d, stories: { ...d.stories, [sid]: { ...s, link: { ...s.link, starts } } } };
    });
  }
  function toggleFree(pi: number) {
    change((d) => ({ ...d, pages: d.pages.map((p, i) => (i === pi ? { ...p, free: !p.free || undefined } : p)) }));
  }
  /** Ergebnis aus WordArt, Formen-Editor oder Formel: Bildrahmen mit SVG, Doppelklick öffnet den Editor wieder */
  function pwDone(r: PwResult) {
    const ed = pwEd;
    const d = docRef.current;
    setPwEd(null);
    if (!ed || !d) return;
    let svg = '';
    let data = '';
    if (ed.kind === 'formula') {
      data = typeof r.tex === 'string' ? r.tex.trim() : '';
      if (!data) return;
      svg = formulaSvg(data);
    } else {
      if (typeof r.svg !== 'string' || !r.svg.trimStart().startsWith('<svg')) return;
      svg = r.svg;
      data = r.data ?? '';
    }
    const vb = /viewBox="([^"]+)"/i.exec(svg)?.[1].trim().split(/[\s,]+/).map(Number);
    const ar = vb && vb.length === 4 && vb[2] > 0 ? vb[3] / vb[2] : 0.4;
    const src = svgSrc(svg);
    if (ed.fid) {
      const fid = ed.fid;
      change((dd) => mapFrames(dd, (x) => (x.id === fid ? { ...x, src, pw: { kind: ed.kind, data }, h: x.w * ar } : x)));
      return;
    }
    const g = gridLines(d, cur);
    const tw = g.r - g.l;
    const w = ed.kind === 'formula' ? Math.min(tw, (vb?.[2] ?? 200) * 0.2646) : tw * (ed.kind === 'wordart' ? 0.7 : 0.4);
    const f: Frame = withLayer({ id: uid(), type: 'image', x: g.l + (tw - w) / 2, y: g.t + 10, w, h: w * ar, src, fit: 'contain', pw: { kind: ed.kind, data } });
    change((dd) => ({ ...dd, pages: dd.pages.map((pg, k) => (k === cur ? { ...pg, frames: [...pg.frames, f] } : pg)) }));
    setSel([f.id]);
  }
  /** Vorlage einsetzen: auf eine neue Seite nach der aktuellen oder zusätzlich auf diese */
  function applyTemplate(t: Template, newPage: boolean) {
    const d = docRef.current;
    if (!d) return;
    const pi = newPage ? cur + 1 : cur;
    const { frames, stories } = templateFrames(d, pi, t);
    const fl = frames.map(withLayer);
    change((dd) => {
      const pages = [...dd.pages];
      if (newPage) pages.splice(pi, 0, { id: uid(), frames: fl, bg: dd.pages[cur]?.bg });
      else pages[pi] = { ...pages[pi], frames: [...pages[pi].frames, ...fl] };
      return { ...dd, pages, stories: { ...dd.stories, ...stories } };
    });
    setTplOpen(false);
    setSel(fl.map((f) => f.id));
    setTimeout(() => goPage(pi), 60);
    if (fl.some((f) => f.toc)) setTimeout(refreshToc, 400);
  }
  /** Inhaltsverzeichnisse neu aus den Überschriften schreiben */
  function refreshToc() {
    const d = docRef.current;
    if (!d) return;
    const entries = outlineRef.current.map((o) => ({ level: o.level, text: o.text, page: o.pi + 1 }));
    change((dd) => {
      const stories = { ...dd.stories };
      for (const p of dd.pages)
        for (const f of p.frames)
          if (f.toc && f.story && stories[f.story]) {
            const cols = Math.max(1, f.cols ?? 1);
            const w = (f.w - 2 * (f.pad ?? 0) - (cols - 1) * (f.gap ?? 0)) / cols;
            stories[f.story] = { ...stories[f.story], html: tocHtml(entries, w - 0.5) };
          }
      return { ...dd, stories };
    });
  }
  function addImage(file?: Blob) {
    if (file) return void placeImage(file);
    setBildQ({ target: null });
  }

  // ---------- Zeiger auf der Seite ----------
  function onPageDown(e: React.PointerEvent, pi: number) {
    // Stempel: Rechtsklick oder Strg+Klick setzt auch die Quelle (das Kontextmenü bleibt dann zu)
    const cloneSet = tool === 'clone' && (e.button === 2 || (e.button === 0 && (e.altKey || e.ctrlKey || cloneArm)));
    if (!doc || !canEdit || view.preview || (e.button !== 0 && !cloneSet)) return;
    const t = e.target as HTMLElement;
    const p = toMM(e, pi);
    setCur(pi);
    if (noteMode && team?.role) {
      e.preventDefault();
      setNoteMode(false);
      setNoteText('');
      setNoteOpen({ page: doc.pages[pi].id, x: Math.round(p[0]), y: Math.round(p[1]) });
      return;
    }
    if (noteOpen) setNoteOpen(null);
    if (!mayEditPage(pi)) {
      setSel([]);
      return;
    }
    touchPage(pi);
    // Schreiben: Klicks im bearbeiteten Feld gehören dem Text
    if (editing && t.closest('.ly-box[contenteditable="true"]')) return;
    if (editing) stopEdit();
    if (nodeEd) {
      const nEl = t.closest('[data-node]') as HTMLElement | null;
      const h = find(nodeEd.fid);
      if (h && nEl) {
        e.preventDefault();
        const key = nEl.dataset.node!;
        const part = nEl.dataset.part as 'p' | 'i' | 'o';
        // Umschalt: Punkt dazu oder weg; sonst bleibt eine Mehrfachauswahl beim Ziehen erhalten
        let keys = nodeEd.sel;
        if (e.shiftKey && part === 'p') keys = keys.includes(key) ? keys.filter((x) => x !== key) : [...keys, key];
        else if (!keys.includes(key)) keys = [key];
        snapshot();
        setNodeEd({ fid: nodeEd.fid, sel: keys });
        drag.current = { k: 'node', fid: nodeEd.fid, key, part, alt: e.altKey, p0: p, c0: contoursOf(h.f), keys: part === 'p' && !e.altKey ? keys : [key] };
        return;
      }
      const segEl = t.closest('[data-seg]') as HTMLElement | null;
      if (h && segEl) {
        // Klick auf die Linie: neuer Punkt, die Form bleibt gleich
        e.preventDefault();
        const ci = Number(segEl.dataset.seg);
        const c0 = contoursOf(h.f);
        const at = nearest(c0[ci], ci === 0 ? !!h.f.closed : true, p);
        if (at.seg >= 0) {
          const cs = c0.map((n, k) => (k === ci ? splitAt(n, at.seg, at.t) : n));
          snapshot();
          live((dd) => mapFrames(dd, (x) => (x.id === h.f.id ? { ...x, ...contoursToFrame(cs, !!x.closed) } : x)));
          const key = nodeKey(ci, at.seg + 1);
          setNodeEd({ fid: h.f.id, sel: [key] });
          drag.current = { k: 'node', fid: h.f.id, key, part: 'p', alt: false, p0: p, c0: cs, keys: [key] };
        }
        return;
      }
      // sonst: Rahmen aufziehen und Punkte darin wählen (ohne Bewegung außerhalb der Form: Punktmodus beenden)
      if (h) {
        e.preventDefault();
        drag.current = { k: 'nodebox', fid: h.f.id, pi, p0: p, p1: p, add: e.shiftKey };
        return;
      }
      setNodeEd(null);
    }
    const anc = (t.closest('.ly-anc[data-st="circle"]') ?? t.closest('[data-aside]')) as HTMLElement | null;
    if (anc && !editing) {
      const fe = anc.closest('[data-fid]') as HTMLElement | null;
      const sid = fe ? find(fe.dataset.fid!)?.f.story : undefined;
      const eid = anc.dataset.el ?? anc.dataset.aside;
      if (sid && eid) {
        e.preventDefault();
        e.stopPropagation();
        setAncMenu({ sid, el: eid, x: e.clientX, y: e.clientY });
        return;
      }
    }
    const jump = t.closest('[data-jump]') as HTMLElement | null;
    if (jump) {
      e.preventDefault();
      const [jp, jf] = jump.dataset.jump!.split(':');
      if (jf) showFrame(+jp, jf);
      return;
    }
    const handle = t.closest('[data-h]') as HTMLElement | null;
    if (handle) {
      e.preventDefault();
      const fid = handle.dataset.fid!;
      const h = find(fid);
      if (!h) return;
      snapshot();
      if (handle.dataset.h === 'rot') {
        const c: [number, number] = [h.f.x + h.f.w / 2, h.f.y + h.f.h / 2];
        drag.current = { k: 'rotate', fid, c, a0: Math.atan2(p[1] - c[1], p[0] - c[0]), rot0: h.f.rot ?? 0 };
      } else if (handle.dataset.h === 'out') {
        setLinkFrom(fid);
        drag.current = null;
        return;
      } else {
        const [hx, hy] = handle.dataset.h!.split(',').map(Number);
        drag.current = { k: 'resize', pi, fid, hx, hy, f0: { ...h.f }, p0: p, cands: cands(pi, new Set([fid])) };
      }
      return;
    }
    const fEl = t.closest('[data-fid]') as HTMLElement | null;
    const hitId = fEl?.dataset.fid;
    const hit0 = hitId ? find(hitId) : null;
    // Rahmen auf gesperrten Ebenen lassen sich nicht wählen
    const hit = hit0 && docRef.current && layerOf(docRef.current, hit0.f).locked ? null : hit0;
    if (linkFrom) {
      if (hit?.f.type === 'text') link(linkFrom, hit.f.id);
      else drag.current = { k: 'create', pi, tool: 'text', p0: p, p1: p };
      return;
    }
    if (pan && hit?.f.id === pan) {
      snapshot();
      drag.current = { k: 'pan', fid: pan, p0: p, px0: hit.f.px ?? 50, py0: hit.f.py ?? 50 };
      return;
    }
    if (pan) setPan(null);
    const sm = selModeOf(tool);
    if (sm && sm !== 'path') {
      // Auswahl (Wunsch Jo, 27. Dezember 2026): Umschalt fügt hinzu, Alt zieht ab, beides ergibt die Schnittmenge
      const op = selOpOf(e);
      const base = region && region.pi === pi && op !== 'new' ? region : null;
      if (sm === 'wand' || sm === 'color') return void wandAt(pi, p, sm === 'wand', op, base);
      if (!base) setRegion(null);
      drag.current = { k: 'region', pi, p0: p, pts: [p], mode: sm, op, base, ...selTarget(pi, p, base) };
      return;
    }
    if (tool === 'clone') {
      const f = frameAt(pi, p, 'image');
      if (!f) return setStatus(cloneArm ? 'Zuerst ins Bild klicken, um die Quelle zu setzen.' : 'Der Stempel wirkt in Bildern: in ein Bild klicken.');
      // erster Klick nach dem Wählen des Stempels setzt die Quelle (Wunsch Jo, 1. Januar 2027), danach Alt+Klick
      if (cloneSet) {
        e.preventDefault();
        setCloneSrc({ pi, p, fid: f.id });
        setCloneArm(false);
        cloneOff.current = null;
        return setStatus('Quelle gesetzt. Jetzt dort malen, wo die Stelle hin soll.');
      }
      const from = cloneSrc ? find(cloneSrc.fid)?.f : null;
      if (!cloneSrc || !from?.src) return setStatus('Erst mit Alt+Klick die Stelle wählen, von der kopiert wird.');
      const off: [number, number] = (!drawStyle.cloneFree && cloneOff.current) || [cloneSrc.p[0] - p[0], cloneSrc.p[1] - p[1]];
      cloneOff.current = off;
      setStatus(null);
      const g: Extract<Drag, { k: 'clone' }> = { k: 'clone', pi, fid: f.id, s: null, pend: [p] };
      drag.current = g;
      CloneStroke.start(f, from, off, { size: drawStyle.cloneW ?? 8, hard: drawStyle.cloneHard ?? 0.5 }, (url) => previewImg(pi, f.id, url)).then(
        (s) => {
          g.s = s;
          for (const q of g.pend) s.to(q);
          g.pend = [];
          if (g.done) finishClone(g);
        },
        () => setError('Das Bild lässt sich nicht bearbeiten (nicht geladen oder von einer fremden Seite).'),
      );
      return;
    }
    if (tool === 'pen' || tool === 'cutPath') {
      // Klick: Eckpunkt; Ziehen: Kurvenpunkt mit Griffen
      const nodes = penPts?.pi === pi ? penPts.nodes : [];
      if (tool === 'cutPath' && !nodes.length) {
        const op = selOpOf(e);
        const base = region && region.pi === pi && op !== 'new' ? region : null;
        pathSel.current = { op, base, ...selTarget(pi, p, base) };
        if (!base) setRegion(null);
      }
      if (nodes.length > 2 && Math.hypot(nodes[0].p[0] - p[0], nodes[0].p[1] - p[1]) < 8 / (MM * z)) return finishPen(true);
      setPenPts({ pi, nodes: [...nodes, { p, i: p, o: p }] });
      drag.current = { k: 'penDrag', pi, p0: p };
      return;
    }
    if (tool === 'pencil') {
      const bp = drawStyle.brush ? paramsOf(drawStyle.brush, drawStyle.bp) : null;
      drag.current = { k: 'pencil', pi, pts: [p], pr: [e.pressure || 0.5], pen: e.pointerType === 'pen', dots: bp?.kind === 'spray' ? sprayDots(bp, drawStyle.sw, p, p) : [] };
      return;
    }
    if (tool === 'eraser') {
      // Radierer: ganze Striche entfernen oder wie ein Pinsel Teile ausradieren (Wunsch Jo, 23. Dezember 2026)
      if (drawStyle.erase === 'brush') {
        drag.current = { k: 'erase', pi, pts: [p] };
        setGhost({ pi, kind: 'path', x: 0, y: 0, w: 0, h: 0, pts: [p, p] });
      } else {
        drag.current = { k: 'erase', pi };
        eraseAt(pi, p);
      }
      return;
    }
    if (tool === 'bucket') {
      void bucketAt(pi, p);
      return;
    }
    if (tool !== 'select') {
      drag.current = { k: 'create', pi, tool, p0: p, p1: p };
      return;
    }
    if (hit) {
      const add = e.shiftKey;
      let ids = selIds;
      // Gruppen: ein Klick wählt alle Teile, Alt-Klick nur den getroffenen
      // Doppelseite: ein Rahmen, der von der Nachbarseite herüberragt, wird auf seiner eigenen Seite bewegt
      const hp = hit.pi;
      const pf = docRef.current!.pages[hp].frames;
      const unit = e.altKey ? [hit.f.id] : withGroups(pf, [hit.f.id]);
      if (add) ids = selIds.includes(hit.f.id) ? selIds.filter((x) => !unit.includes(x)) : [...new Set([...selIds, ...unit])];
      else if (!selIds.includes(hit.f.id) || (e.altKey && selIds.length > 1)) ids = unit;
      setSel(ids);
      const movable = ids.map((x) => find(x)).filter((x): x is Hit => !!x && !isLocked(docRef.current!, x.f) && x.pi === hp);
      if (!movable.length) return;
      snapshot();
      drag.current = { k: 'move', pi: hp, p0: hp === pi ? p : toMM(e, hp), orig: new Map(movable.map((x) => [x.f.id, { x: x.f.x, y: x.f.y }])), cands: cands(hp, new Set(ids)), moved: false };
      return;
    }
    if (!e.shiftKey) setSel([]);
    drag.current = { k: 'marquee', pi, p0: p, p1: p, add: e.shiftKey };
  }

  useEffect(() => {
    const mv = (e: PointerEvent) => {
      const g = drag.current;
      if (!g) {
        if (penPts) {
          const p = toMM(e, penPts.pi);
          setPenPts((x) => (x ? { ...x, hover: p } : x));
        }
        return;
      }
      const thr = 6 / (MM * z);
      const snapOn = !e.ctrlKey && !e.metaKey;
      if (g.k === 'move') {
        const p = toMM(e, g.pi);
        let dx = p[0] - g.p0[0], dy = p[1] - g.p0[1];
        if (!g.moved && Math.hypot(dx, dy) < 2 / (MM * z)) return;
        g.moved = true;
        if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
        const d = docRef.current!;
        const fr = d.pages[g.pi].frames.filter((f) => g.orig.has(f.id));
        const x0 = Math.min(...fr.map((f) => g.orig.get(f.id)!.x)) + dx;
        const y0 = Math.min(...fr.map((f) => g.orig.get(f.id)!.y)) + dy;
        const x1 = Math.max(...fr.map((f) => g.orig.get(f.id)!.x + f.w)) + dx;
        const y1 = Math.max(...fr.map((f) => g.orig.get(f.id)!.y + f.h)) + dy;
        const lines = { v: [] as number[], h: [] as number[], pi: g.pi };
        if (snapOn) {
          const sx = near([x0, (x0 + x1) / 2, x1], g.cands.xs, thr);
          const sy = near([y0, (y0 + y1) / 2, y1], g.cands.ys, thr);
          if (sx) (dx += sx.d), lines.v.push(sx.at);
          if (sy) (dy += sy.d), lines.h.push(sy.at);
        }
        setSnaps(lines);
        live((d) => mapFrames(d, (f) => (g.orig.has(f.id) ? { ...f, x: g.orig.get(f.id)!.x + dx, y: g.orig.get(f.id)!.y + dy } : f)));
      } else if (g.k === 'resize') {
        const p = toMM(e, g.pi);
        const f0 = g.f0;
        const a = ((f0.rot ?? 0) * Math.PI) / 180;
        const dx = p[0] - g.p0[0], dy = p[1] - g.p0[1];
        let lx = dx * Math.cos(a) + dy * Math.sin(a);
        let ly = -dx * Math.sin(a) + dy * Math.cos(a);
        const lines = { v: [] as number[], h: [] as number[], pi: g.pi };
        if (!f0.rot && snapOn) {
          if (g.hx) {
            const edge = g.hx > 0 ? f0.x + f0.w + lx : f0.x + lx;
            const s = near([edge], g.cands.xs, thr);
            if (s) (lx += s.d), lines.v.push(s.at);
          }
          if (g.hy) {
            const edge = g.hy > 0 ? f0.y + f0.h + ly : f0.y + ly;
            const s = near([edge], g.cands.ys, thr);
            if (s) (ly += s.d), lines.h.push(s.at);
          }
        }
        let w = Math.max(1, f0.w + g.hx * lx);
        let h = Math.max(1, f0.h + g.hy * ly);
        const keep = e.shiftKey !== (f0.type === 'image' && !!g.hx && !!g.hy);
        if (keep && g.hx && g.hy) {
          const k = Math.max(w / f0.w, h / f0.h);
          w = f0.w * k;
          h = f0.h * k;
        }
        const sx = (g.hx * (w - f0.w)) / 2, sy = (g.hy * (h - f0.h)) / 2;
        const cx = f0.x + f0.w / 2 + sx * Math.cos(a) - sy * Math.sin(a);
        const cy = f0.y + f0.h / 2 + sx * Math.sin(a) + sy * Math.cos(a);
        setSnaps(lines);
        live((d) => mapFrames(d, (f) => (f.id === g.fid ? { ...f, x: cx - w / 2, y: cy - h / 2, w, h } : f)));
      } else if (g.k === 'rotate') {
        const h = find(g.fid);
        if (!h) return;
        const p = toMM(e, h.pi);
        let r = g.rot0 + ((Math.atan2(p[1] - g.c[1], p[0] - g.c[0]) - g.a0) * 180) / Math.PI;
        r = ((r % 360) + 540) % 360 - 180;
        if (e.shiftKey) r = Math.round(r / 15) * 15;
        else if (Math.abs(r % 90) < 2 || Math.abs(r % 90) > 88) r = Math.round(r / 90) * 90;
        live((d) => mapFrames(d, (f) => (f.id === g.fid ? { ...f, rot: Math.round(r * 10) / 10 || undefined } : f)));
      } else if (g.k === 'marquee' || g.k === 'create') {
        let p = toMM(e, g.pi);
        if (g.k === 'create' && (g.tool === 'line' || g.tool === 'arrow') && e.shiftKey) {
          const ang = Math.round(Math.atan2(p[1] - g.p0[1], p[0] - g.p0[0]) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(p[0] - g.p0[0], p[1] - g.p0[1]);
          p = [g.p0[0] + len * Math.cos(ang), g.p0[1] + len * Math.sin(ang)];
        } else if (g.k === 'create' && e.shiftKey) {
          const s = Math.max(Math.abs(p[0] - g.p0[0]), Math.abs(p[1] - g.p0[1]));
          p = [g.p0[0] + Math.sign(p[0] - g.p0[0] || 1) * s, g.p0[1] + Math.sign(p[1] - g.p0[1] || 1) * s];
        } else if (g.k === 'create' && snapOn) {
          const c = cands(g.pi, new Set());
          const sx = near([p[0]], c.xs, thr), sy = near([p[1]], c.ys, thr);
          if (sx) p = [sx.at, p[1]];
          if (sy) p = [p[0], sy.at];
        }
        g.p1 = p;
        const line = g.k === 'create' && (g.tool === 'line' || g.tool === 'arrow');
        setGhost({ pi: g.pi, kind: line ? 'path' : 'rect', x: Math.min(g.p0[0], p[0]), y: Math.min(g.p0[1], p[1]), w: Math.abs(p[0] - g.p0[0]), h: Math.abs(p[1] - g.p0[1]), pts: line ? [g.p0, p] : undefined });
      } else if (g.k === 'pencil') {
        const p = toMM(e, g.pi);
        const last = g.pts[g.pts.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.6 / z) {
          g.pts.push(p);
          g.pr.push(e.pressure || 0.5);
          const bp = drawStyle.brush ? paramsOf(drawStyle.brush, drawStyle.bp) : null;
          if (bp?.kind === 'spray') g.dots.push(...sprayDots(bp, drawStyle.sw * (g.pen ? 0.4 + (e.pressure || 0.5) * 1.2 : 1), last, p));
        }
        setGhost({ pi: g.pi, kind: 'path', x: 0, y: 0, w: 0, h: 0, pts: [...g.pts], dots: g.dots.length ? [...g.dots] : undefined });
      } else if (g.k === 'region') {
        let p = toMM(e, g.pi);
        if (g.mode === 'lasso') {
          const last = g.pts[g.pts.length - 1];
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.8 / z) g.pts.push(p);
        } else {
          // Umschalt beim Ziehen: Quadrat oder Kreis (außer Umschalt hat beim Beginnen „hinzufügen“ gewählt)
          if (e.shiftKey && g.op !== 'add') {
            const dx = p[0] - g.p0[0], dy = p[1] - g.p0[1], m = Math.max(Math.abs(dx), Math.abs(dy));
            p = [g.p0[0] + Math.sign(dx || 1) * m, g.p0[1] + Math.sign(dy || 1) * m];
          }
          g.pts = g.mode === 'ellipse' ? ellipseRing(g.p0, p) : rectRing(g.p0, p);
        }
        setRegionDraft({ pi: g.pi, ring: [...g.pts] });
      } else if (g.k === 'clone') {
        const p = toMM(e, g.pi);
        if (g.s) g.s.to(p);
        else g.pend.push(p);
      } else if (g.k === 'erase') {
        const p = toMM(e, g.pi);
        if (g.pts) {
          const last = g.pts[g.pts.length - 1];
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.5 / z) g.pts.push(p);
          setGhost({ pi: g.pi, kind: 'path', x: 0, y: 0, w: 0, h: 0, pts: [...g.pts] });
        } else eraseAt(g.pi, p);
      } else if (g.k === 'penDrag') {
        const p = toMM(e, g.pi);
        if (Math.hypot(p[0] - g.p0[0], p[1] - g.p0[1]) < 1.5 / (MM * z)) return;
        const a = g.p0;
        setPenPts((x) => (x ? { ...x, hover: undefined, nodes: [...x.nodes.slice(0, -1), { p: a, o: p, i: [2 * a[0] - p[0], 2 * a[1] - p[1]] }] } : x));
      } else if (g.k === 'node') {
        const p = toMM(e, toPi(g.fid));
        const dx = p[0] - g.p0[0], dy = p[1] - g.p0[1];
        const cs = g.c0.map((n) => n.map((q) => ({ ...q })));
        const [gc, gk] = parseKey(g.key);
        const q = cs[gc]?.[gk];
        if (!q) return;
        const add = (v: [number, number]): [number, number] => [v[0] + dx, v[1] + dy];
        if (g.part === 'p' && !g.alt) {
          // alle gewählten Punkte samt Griffen verschieben
          for (const key of g.keys) {
            const [c, k] = parseKey(key);
            const r = cs[c]?.[k];
            if (r) cs[c][k] = { p: add(r.p), i: add(r.i), o: add(r.o) };
          }
        } else {
          // Griff ziehen; der Gegengriff folgt in gleicher Richtung (Alt: Griffe getrennt). Alt am Punkt zieht Griffe heraus.
          const part = g.part === 'p' ? 'o' : g.part;
          const h: [number, number] = g.part === 'p' ? p : add(q[part]);
          const other = part === 'o' ? 'i' : 'o';
          const r = { ...q, [part]: h };
          const ol = Math.hypot(q[other][0] - q.p[0], q[other][1] - q.p[1]);
          const hl = Math.hypot(h[0] - q.p[0], h[1] - q.p[1]) || 1;
          if (g.part === 'p') r[other] = [2 * q.p[0] - h[0], 2 * q.p[1] - h[1]];
          else if (!g.alt && ol > 1e-6) r[other] = [q.p[0] - ((h[0] - q.p[0]) / hl) * ol, q.p[1] - ((h[1] - q.p[1]) / hl) * ol];
          cs[gc][gk] = r;
        }
        setContours(g.fid, () => cs, false);
      } else if (g.k === 'nodebox') {
        const p = toMM(e, g.pi);
        g.p1 = p;
        setGhost({ pi: g.pi, kind: 'rect', x: Math.min(g.p0[0], p[0]), y: Math.min(g.p0[1], p[1]), w: Math.abs(p[0] - g.p0[0]), h: Math.abs(p[1] - g.p0[1]) });
      } else if (g.k === 'pan') {
        const h = find(g.fid);
        if (!h) return;
        const p = toMM(e, h.pi);
        const px = Math.max(0, Math.min(100, g.px0 - ((p[0] - g.p0[0]) / h.f.w) * 100));
        const py = Math.max(0, Math.min(100, g.py0 - ((p[1] - g.p0[1]) / h.f.h) * 100));
        live((d) => mapFrames(d, (f) => (f.id === g.fid ? { ...f, px: Math.round(px), py: Math.round(py) } : f)));
      } else if (g.k === 'guide') {
        const p = toMM(e, g.pi);
        const d = docRef.current!;
        const v = g.axis === 'v' ? p[0] : p[1];
        const inside = g.axis === 'v' ? p[1] >= 0 && v >= 0 && v <= d.w : p[0] >= 0 && v >= 0 && v <= d.h;
        g.at = inside ? Math.round(v * 2) / 2 : null;
        setSnaps(inside ? { v: g.axis === 'v' ? [g.at!] : [], h: g.axis === 'h' ? [g.at!] : [], pi: g.pi } : null);
      }
    };
    const up = (e: PointerEvent) => {
      const g = drag.current;
      drag.current = null;
      setSnaps(null);
      setGhost(null);
      if (!g) return;
      const d = docRef.current!;
      if (g.k === 'nodebox') {
        const x0 = Math.min(g.p0[0], g.p1[0]), x1 = Math.max(g.p0[0], g.p1[0]), y0 = Math.min(g.p0[1], g.p1[1]), y1 = Math.max(g.p0[1], g.p1[1]);
        const h = find(g.fid);
        if (!h) return;
        if (x1 - x0 < 0.8 && y1 - y0 < 0.8) {
          // nur geklickt: in der Form Auswahl leeren, daneben Punktmodus beenden
          const inside = g.p0[0] >= h.f.x && g.p0[0] <= h.f.x + h.f.w && g.p0[1] >= h.f.y && g.p0[1] <= h.f.y + h.f.h;
          if (inside) setNodeEd((ne) => (ne ? { ...ne, sel: [] } : ne));
          else setNodeEd(null);
          return;
        }
        const hits = contoursOf(h.f).flatMap((n, ci) => n.map((q, k) => (q.p[0] >= x0 && q.p[0] <= x1 && q.p[1] >= y0 && q.p[1] <= y1 ? nodeKey(ci, k) : null)).filter((x): x is string => !!x));
        setNodeEd((ne) => (ne ? { ...ne, sel: g.add ? [...new Set([...ne.sel, ...hits])] : hits } : ne));
        return;
      }
      if (g.k === 'move' && g.moved) {
        rehome(g.pi, [...g.orig.keys()]);
        return;
      }
      if (g.k === 'marquee') {
        const x0 = Math.min(g.p0[0], g.p1[0]), x1 = Math.max(g.p0[0], g.p1[0]), y0 = Math.min(g.p0[1], g.p1[1]), y1 = Math.max(g.p0[1], g.p1[1]);
        if (x1 - x0 < 1 && y1 - y0 < 1) return;
        const hits = withGroups(d.pages[g.pi].frames, stackFrames(d, d.pages[g.pi].frames).filter((f) => !f.hidden && !layerOf(d, f).locked && f.x < x1 && f.x + f.w > x0 && f.y < y1 && f.y + f.h > y0).map((f) => f.id));
        setSel((s) => (g.add ? [...new Set([...s, ...hits])] : hits));
      } else if (g.k === 'create') {
        const x0 = Math.min(g.p0[0], g.p1[0]), y0 = Math.min(g.p0[1], g.p1[1]);
        let w = Math.abs(g.p1[0] - g.p0[0]), h = Math.abs(g.p1[1] - g.p0[1]);
        const small = w < 2 && h < 2;
        if (g.tool === 'text') {
          if (small) {
            // Klick: Rahmen in Spaltenbreite bis zum unteren Rand
            const gl = gridLines(d, g.pi);
            const c = gl.cols.find(([a, b]) => g.p0[0] >= a && g.p0[0] <= b) ?? gl.cols[0];
            const y = Math.max(gl.t, Math.min(g.p0[1], gl.b - 10));
            createText(g.pi, c[0], y, c[1] - c[0], gl.b - y);
          } else createText(g.pi, x0, y0, w, h);
        } else if (g.tool === 'image') {
          if (small) (w = 60), (h = 45);
          const f: Frame = { id: uid(), type: 'image', x: x0, y: y0, w, h, fit: 'cover' };
          addFrame(g.pi, f);
          setBildQ({ target: f.id });
          setTool('select');
        } else if (g.tool === 'preset') {
          const ar = SHAPE_PRESETS.find((x) => x.id === preset)?.ar ?? 1;
          if (small) (w = 30 * Math.sqrt(ar)), (h = 30 / Math.sqrt(ar));
          const ds = drawStyle;
          const fl = presetFrames(preset, x0, y0, w, h, { stroke: ds.stroke ?? 'ink', sw: ds.sw, fill: ds.fill, dash: ds.dash }, uid).map(withLayer);
          change((dd) => ({ ...dd, pages: dd.pages.map((p, k) => (k === g.pi ? { ...p, frames: [...p.frames, ...fl] } : p)) }));
          setSel(fl.map((f) => f.id));
        } else if (g.tool === 'line' || g.tool === 'arrow') {
          if (small) return;
          addFrame(g.pi, lineFrame(g.tool, g.p0, g.p1));
        } else {
          if (small) (w = 30), (h = 30);
          addFrame(g.pi, shapeFrame(g.tool, x0, y0, w, h));
        }
      } else if (g.k === 'pencil') {
        const b = drawStyle.brush;
        // Zeichenwerkzeuge behalten alle Punkte (Druck gehört zu jedem Punkt), der Stift wird vereinfacht
        const pts = b ? g.pts : simplify(g.pts, 0.25 / Math.max(0.3, z));
        const f = pathFrame(pts, false, drawStyle.smooth);
        if (f && b) {
          // Rahmen um den ganzen Strich (Breite des Werkzeugs oder alle Tropfen), Punkte relativ dazu
          const bp = paramsOf(b, drawStyle.bp);
          const m = brushSize(bp, drawStyle.sw) / 2 + (bp.kind === 'spray' ? (drawStyle.sw * 25.4 * (bp.dot ?? 0.25) * 1.6) / 72 : 0);
          const x = f.x - m, y = f.y - m, w = f.w + 2 * m, h = f.h + 2 * m;
          const r2 = (v: number) => Math.round(v * 1e4) / 1e4;
          Object.assign(f, {
            x, y, w, h,
            brush: b,
            bp: drawStyle.bp,
            smooth: undefined,
            dash: undefined,
            pr: g.pen ? g.pr.map((v) => Math.round(v * 100) / 100) : undefined,
            pts: pts.flatMap(([px, py]) => [(px - x) / w, (py - y) / h]),
            dots: bp.kind === 'spray' ? g.dots.flatMap((v, k) => (k % 3 === 0 ? [r2((v - x) / w)] : k % 3 === 1 ? [r2((v - y) / h)] : [v])) : undefined,
            opacity: bp.opacity < 1 ? Math.round(bp.opacity * 100) : undefined,
            blend: bp.multiply ? 'multiply' : undefined,
          });
        }
        const host = f && paintIn ? paintHost(g.pi, g.pts[0]) : null;
        if (f && host) {
          // Im Bild malen: Strich relativ zum Bildrahmen speichern, er wandert und wächst mit dem Bild
          const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
          const rel = { ...f, id: uid(), x: r4((f.x - host.x) / host.w), y: r4((f.y - host.y) / host.h), w: r4(f.w / host.w), h: r4(f.h / host.h), layer: undefined };
          change((d) => mapFrames(d, (x) => (x.id === host.id ? { ...x, paint: [...(x.paint ?? []), rel] } : x)));
        } else if (f) {
          // beim Zeichnen nicht jedes Mal den Reiter wechseln: Strich entsteht ohne Auswahl
          const fl = withLayer(f);
          change((d) => ({ ...d, pages: d.pages.map((pg, k) => (k === g.pi ? { ...pg, frames: [...pg.frames, fl] } : pg)) }));
        }
      } else if (g.k === 'erase' && g.pts) {
        eraseStroke(g.pi, g.pts);
      } else if (g.k === 'region') {
        const xs = g.pts.map((q) => q[0]), ys = g.pts.map((q) => q[1]);
        const big = g.pts.length >= 3 && Math.max(...xs) - Math.min(...xs) > 1 && Math.max(...ys) - Math.min(...ys) > 1;
        setRegionDraft(null);
        if (big) commitRegion(g.pi, [g.mode === 'lasso' ? simplify(g.pts, 0.3) : g.pts], g.op, g.base, g);
        else if (!g.base) setRegion(null);
      } else if (g.k === 'clone') {
        finishClone(g);
      } else if (g.k === 'guide') {
        change((dd) => {
          const list = [...dd.guides[g.axis]];
          if (g.idx >= 0) list.splice(g.idx, 1);
          if (g.at !== null) list.push(g.at);
          return { ...dd, guides: { ...dd.guides, [g.axis]: list } };
        });
      }
      void e;
    };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
    return () => {
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', up);
    };
  });

  function onPageDbl(e: React.MouseEvent) {
    if (!canEdit || view.preview) return;
    if (tool === 'pen') return finishPen(false);
    const t = e.target as HTMLElement;
    if (nodeEd) {
      const nEl = t.closest('[data-node]') as HTMLElement | null;
      if (nEl) {
        const [ci, k] = parseKey(nEl.dataset.node!);
        setContours(nodeEd.fid, (cs, closed) => cs.map((n, c) => (c === ci ? toggleNode(n, k, c === 0 ? closed : true) : n)));
        return;
      }
      if (t.closest('[data-seg]')) return;
    }
    const fEl = t.closest('[data-fid]') as HTMLElement | null;
    const h = fEl?.dataset.fid ? find(fEl.dataset.fid) : null;
    if (!h) return;
    if (h.f.type === 'text') {
      const box = t.closest('.ly-box') as HTMLElement | null;
      startEdit(h.f.id, box ? Number(box.dataset.col) : 0);
    } else if (h.f.type === 'image' && h.f.pw) {
      setPwEd({ kind: h.f.pw.kind, fid: h.f.id, data: h.f.pw.data });
    } else if (h.f.type === 'image') {
      if (!h.f.src) setBildQ({ target: h.f.id });
      else setPan(pan === h.f.id ? null : h.f.id);
    } else if (h.f.type === 'chart' && h.f.info) setInfoEd({ fid: h.f.id });
    else if (editable(h.f)) startNodes(h.f.id);
  }
  /** Ergebnis des Fensters Infografik: Rahmen anlegen oder ändern, Höhe aus dem Inhalt */
  function infoDone(r: InfoResult) {
    const d = docRef.current;
    const e = infoEd;
    setInfoEd(null);
    if (!d || !e) return;
    if (e.fid) {
      const fid = e.fid;
      change((dd) => mapFrames(dd, (x) => (x.id === fid ? { ...x, info: r.doc, w: r.w, h: r.h } : x)));
      return;
    }
    const g = gridLines(d, cur);
    // höher als der Satzspiegel: verkleinert einsetzen
    const k = Math.min(1, (g.b - g.t) / r.h);
    const fw = r.w * k, fh = r.h * k;
    const f: Frame = { id: uid(), type: 'chart', x: g.l + Math.max(0, (g.r - g.l - fw) / 2), y: g.t, w: fw, h: fh, info: r.doc, wrap: !r.doc.bg || undefined, wrapGap: r.doc.bg ? undefined : d.grid.gutter / 2 };
    addFrame(cur, f);
    setTab('chart');
  }
  /** Punkte, Griffe und Linien des bearbeiteten Pfads (alle Konturen, auch Löcher) */
  function renderNodes(f: Frame, d: LayoutDoc, lw: number, hs: number) {
    const cs = contoursOf(f);
    const r = hs / 2.2;
    const selSet = new Set(nodeEd?.sel ?? []);
    return (
      <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' }} viewBox={`0 0 ${d.w} ${d.h}`}>
        {cs.map((n, ci) => (
          <g key={'c' + ci}>
            <path data-seg={ci} d={nodesD(n, ci === 0 ? !!f.closed : true)} fill="none" stroke="transparent" strokeWidth={hs * 1.2} style={{ pointerEvents: 'stroke', cursor: 'copy' }} />
            <path d={nodesD(n, ci === 0 ? !!f.closed : true)} fill="none" stroke="#077568" strokeWidth={lw * 1.2} strokeDasharray={ci ? `${lw * 4} ${lw * 2}` : undefined} />
          </g>
        ))}
        {cs.map((n, ci) =>
          n.map((q, k) =>
            isCorner(q) || !(selSet.has(nodeKey(ci, k)) || selSet.size === 0 || n.length < 40) ? null : (
              <g key={'h' + ci + ':' + k}>
                <path d={`M${q.i[0]} ${q.i[1]} L${q.p[0]} ${q.p[1]} L${q.o[0]} ${q.o[1]}`} stroke="#077568" strokeWidth={lw} fill="none" />
                {(['i', 'o'] as const).map((part) => (
                  <circle key={part} data-node={nodeKey(ci, k)} data-part={part} cx={q[part][0]} cy={q[part][1]} r={r * 0.8} fill="#077568" style={{ pointerEvents: 'auto', cursor: 'move' }} />
                ))}
              </g>
            ),
          ),
        )}
        {cs.map((n, ci) =>
          n.map((q, k) => {
            const key = nodeKey(ci, k);
            const on = selSet.has(key);
            return isCorner(q) ? (
              <rect key={'p' + key} data-node={key} data-part="p" x={q.p[0] - r} y={q.p[1] - r} width={2 * r} height={2 * r} fill={on ? '#077568' : '#fff'} stroke="#077568" strokeWidth={lw * 1.5} style={{ pointerEvents: 'auto', cursor: 'move' }} />
            ) : (
              <circle key={'p' + key} data-node={key} data-part="p" cx={q.p[0]} cy={q.p[1]} r={r * 1.1} fill={on ? '#077568' : '#fff'} stroke="#077568" strokeWidth={lw * 1.5} style={{ pointerEvents: 'auto', cursor: 'move' }} />
            );
          }),
        )}
      </svg>
    );
  }
  function onRulerDown(e: React.PointerEvent, pi: number, axis: 'v' | 'h') {
    if (!canEdit) return;
    e.preventDefault();
    drag.current = { k: 'guide', axis, idx: -1, pi, at: null };
  }
  function onGuideDown(e: React.PointerEvent, pi: number, axis: 'v' | 'h', idx: number) {
    if (!canEdit || tool !== 'select') return;
    e.stopPropagation();
    e.preventDefault();
    drag.current = { k: 'guide', axis, idx, pi, at: null };
  }

  // ---------- Tastatur ----------
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!doc || !canEdit) return;
      const t = e.target as HTMLElement;
      const typing = t.closest('input, textarea, select, [contenteditable="true"]');
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') return (e.preventDefault(), void save());
      if (region && !typing) {
        if (e.key === 'Escape') return setRegion(null);
        if (e.key === 'Delete' || e.key === 'Backspace') return (e.preventDefault(), regionCmd('delete'));
        if (mod && e.key.toLowerCase() === 'x') return (e.preventDefault(), regionCmd('cut'));
        if (mod && (e.key.toLowerCase() === 'c' || e.key.toLowerCase() === 'j')) return (e.preventDefault(), regionCmd('copy'));
        if (mod && e.shiftKey && e.key.toLowerCase() === 'i') return (e.preventDefault(), regionCmd('invert'));
      }
      if (e.key === 'Escape') {
        if (editing) return stopEdit();
        if (nodeEd) return setNodeEd(null);
        if (linkFrom) return setLinkFrom(null);
        if (penPts) return tool === 'cutPath' ? (setPenPts(null), (pathSel.current = null)) : finishPen(false);
        if (pan) return setPan(null);
        if (tool !== 'select') return setTool('select');
        return setSel([]);
      }
      if (e.key === 'Tab' && editing && editEl.current?.contains(t)) return (e.preventDefault(), insertTab());
      if (typing) return;
      if (e.key === 'Enter' && penPts) return finishPen(false);
      if (nodeEd && (e.key === 'Delete' || e.key === 'Backspace')) return (e.preventDefault(), nodeCmd('delete'));
      if (nodeEd && e.key === 'Enter') return setNodeEd(null);
      if (nodeEd && mod && e.key.toLowerCase() === 'a') return (e.preventDefault(), nodeCmd('all'));
      if (nodeEd && nodeEd.sel.length && e.key.startsWith('Arrow')) {
        // gewählte Punkte schieben: 0,5 mm, mit Umschalt 5 mm
        e.preventDefault();
        const st = e.shiftKey ? 5 : 0.5;
        const [dx, dy] = e.key === 'ArrowLeft' ? [-st, 0] : e.key === 'ArrowRight' ? [st, 0] : e.key === 'ArrowUp' ? [0, -st] : [0, st];
        const keys = nodeEd.sel.map(parseKey);
        const mv = (q: PathPt): PathPt => [q[0] + dx, q[1] + dy];
        return setContours(nodeEd.fid, (cs) => cs.map((n, ci) => n.map((q, k) => (keys.some(([a, b]) => a === ci && b === k) ? { p: mv(q.p), i: mv(q.i), o: mv(q.o) } : q))));
      }
      if (mod && e.key.toLowerCase() === 'z') return (e.preventDefault(), e.shiftKey ? redo() : undo());
      if (mod && e.key.toLowerCase() === 'y') return (e.preventDefault(), redo());
      if (mod && e.key.toLowerCase() === 'c' && sel.length) return (e.preventDefault(), copy());
      if (mod && e.key.toLowerCase() === 'x' && sel.length) return (e.preventDefault(), copy(), remove());
      if (mod && e.key.toLowerCase() === 'd' && sel.length) return (e.preventDefault(), copy(), pasteFrames(cur));
      if (mod && e.key.toLowerCase() === 'g' && sel.length) return (e.preventDefault(), e.shiftKey ? ungroupSel() : groupSel());
      if (mod && e.key.toLowerCase() === 'a') return (e.preventDefault(), setSel(stackFrames(doc, doc.pages[cur].frames).filter((f) => !layerOf(doc, f).locked).map((f) => f.id)));
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) return (e.preventDefault(), remove());
      if (e.key.startsWith('Arrow') && sel.length) {
        e.preventDefault();
        const s = e.altKey ? 0.1 : e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0;
        const dy = e.key === 'ArrowUp' ? -s : e.key === 'ArrowDown' ? s : 0;
        setFrames((f) => (f.locked ? {} : { x: Math.round((f.x + dx) * 10) / 10, y: Math.round((f.y + dy) * 10) / 10 }));
      }
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });
  // Einsetzen: Bilder als Bildrahmen, kopierte Rahmen
  useEffect(() => {
    const p = (e: ClipboardEvent) => {
      if (!canEdit || editing) return;
      const t = e.target as HTMLElement;
      if (t.closest?.('input, textarea, [contenteditable="true"]')) return;
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (file) {
        e.preventDefault();
        void placeImage(file);
      } else if (clip.current) {
        e.preventDefault();
        pasteFrames(cur);
      }
    };
    addEventListener('paste', p);
    return () => removeEventListener('paste', p);
  });
  // Strg+C/X/V auch über die Zwischenablage des Systems (Wunsch Jo, 1. Januar 2027; lib/objectClip.ts): Rahmen gehen
  // in andere Layouts, Tabs und Programme (Text und Bilder), Bausteine aus dem Arbeitsblatt kommen als Rahmen herein
  const clipEd = useRef<ObjEditor | null>(null);
  clipEd.current = {
    kind: 'layout',
    active: () => !!doc && !region && !nodeEd && !editing && !penPts,
    copy: () => {
      if (!doc || !sel.length) return null;
      copy();
      const els = sel.flatMap((f) => [...document.querySelectorAll(`.ly-frame[data-fid="${CSS.escape(f.id)}"]`)].slice(0, 1));
      const r = fromElements(els);
      const text = r.text || sel.map((f) => (f.type === 'text' && f.story ? (doc.stories[f.story]?.html ?? '').replace(/<[^>]+>/g, ' ') : '')).join('\n\n').replace(/[ \t]+/g, ' ').trim();
      return { kind: 'layout', items: [clip.current], text, html: r.html, images: r.images, from: 'Layout' };
    },
    cut: () => {
      if (canEdit) remove();
    },
    paste: (c: ObjClip) => (canEdit ? pasteObjects(c) : false),
  };
  useEffect(() => registerObjectClip(() => clipEd.current!), []);
  function pasteObjects(c: ObjClip): boolean {
    const d = docRef.current;
    if (!d) return false;
    if (c.kind === 'layout') {
      const it = c.items[0] as { frames?: Frame[]; stories?: Story[] } | undefined;
      if (!it?.frames?.length) return false;
      clip.current = { frames: it.frames, stories: it.stories ?? [] };
      pasteFrames(cur);
      return true;
    }
    // aus dem Arbeitsblatt: Texte mit Auszeichnung (wie beim Übernehmen eines Blatts), Bilder; aus anderen Editoren
    // Text und Bilder. Größe nach der Grundschrift dieses Layouts, nicht nach dem Blatt.
    const texts: string[] = [];
    const imgs: { src: string; ar?: number }[] = [];
    if (c.kind === 'blatt') {
      const ld = fromBlatt({ page: {}, blocks: c.items as Parameters<typeof fromBlatt>[0]['blocks'] }, 1);
      for (const st of Object.values(ld.stories)) if (st.html.replace(/<[^>]+>/g, '').trim()) texts.push(st.html);
      for (const f of ld.pages[0]?.frames ?? []) if (f.type === 'image' && f.src) imgs.push({ src: f.src, ar: f.w ? f.h / f.w : undefined });
    } else {
      if (c.text.trim()) texts.push(textHtml(c.text.trim()).replace(/^<div>|<\/div>$/g, ''));
      imgs.push(...(c.images ?? []).filter((im) => im.src));
    }
    const g = gridLines(d, cur);
    const add: Frame[] = [];
    const stories: Record<string, Story> = {};
    const w = g.r - g.l;
    const size = baseSize(d);
    let y = g.t;
    for (const html of texts) {
      // Höhe grob schätzen: Zeichenbreite etwa halbe Schriftgröße, Zeilenabstand 1,4
      const plain = html.replace(/<\/p>/g, '\n').replace(/<[^>]+>/g, '');
      const mm = size * 0.353;
      const lines = plain.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil((l.length * mm * 0.5) / w)), 0);
      const h = Math.min(g.b - y, Math.max(mm * 2, lines * mm * 1.4 + 2));
      const { frame, story } = newTextFrame(d, g.l, y, w, h, { html });
      add.push(frame);
      stories[story.id] = story;
      y = Math.min(g.b - 10, y + h + d.grid.gutter);
    }
    for (const im of imgs) {
      const iw = w / 2;
      const ih = iw * (im.ar ?? 0.75);
      add.push({ id: uid(), type: 'image', x: g.l, y, w: iw, h: ih, src: im.src, fit: 'cover' });
      y = Math.min(g.b - 10, y + ih + d.grid.gutter);
    }
    if (!add.length) return false;
    clip.current = { frames: add, stories: Object.values(stories) };
    pasteFrames(cur, 0);
    return true;
  }

  // ---------- Kontextmenü (Wunsch Jo, 1. Januar 2027; components/ContextMenu.tsx) ----------
  const [ctx, setCtx] = useState<MenuAt | null>(null);
  function openCtx(e: React.MouseEvent) {
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select')) return;
    e.preventDefault();
    // Rechtsklick auf einen Rahmen wählt ihn (außer er gehört schon zur Auswahl), im Text bleibt die Markierung
    const fid = t.closest('[data-fid]')?.getAttribute('data-fid');
    if (!editing && fid && !selIds.includes(fid)) setSel([fid]);
    if (!editing && !fid && tool === 'select') setSel([]);
    setCtx({ x: e.clientX, y: e.clientY });
  }
  const TOOL_NAME: Partial<Record<Tool, string>> = { pen: 'Zeichenstift', pencil: 'Pinsel', eraser: 'Radierer', line: 'Linie', arrow: 'Pfeil', rect: 'Rechteck', ellipse: 'Ellipse', triangle: 'Dreieck', star: 'Stern', bucket: 'Füllen', preset: 'Form' };
  function ctxEntries(): MenuEntry[] {
    const out: MenuEntry[] = [...clipEntries(canEdit, setStatus)];
    if (canEdit && !editing && sel.length) {
      out.push(
        { head: sel.length > 1 ? `${sel.length} Rahmen` : 'Rahmen' },
        { label: 'Duplizieren', keys: 'Strg+D', onClick: () => (copy(), pasteFrames(cur)) },
        { label: 'Ganz nach vorne', onClick: () => order('front') },
        { label: 'Eine Ebene nach vorne', onClick: () => order('fwd') },
        { label: 'Eine Ebene nach hinten', onClick: () => order('back') },
        { label: 'Ganz nach hinten', onClick: () => order('bottom') },
      );
      // Auf das Objekt zoomen (Wunsch Jo, 1. Januar 2027); noch einmal: zurück zum vorigen Zoom
      const box = sel.reduce((b, f) => ({ l: Math.min(b.l, f.x), t: Math.min(b.t, f.y), r: Math.max(b.r, f.x + f.w), b: Math.max(b.b, f.y + f.h) }), { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity });
      const key = 'f' + sel.map((f) => f.id).join(',');
      const pi = Math.max(0, doc?.pages.findIndex((p) => p.frames.some((f) => f.id === sel[0].id)) ?? cur);
      out.splice(out.length - 5, 0, { label: focusRef.current?.key === key ? 'Zoom zurück' : 'Auf Objekt zoomen', onClick: () => focusOn(key, pi, { x: box.l, y: box.t, w: box.r - box.l, h: box.b - box.t }) });
      if (sel.length > 1) out.push({ label: 'Gruppieren', keys: 'Strg+G', onClick: groupSel });
      if (sel.some((f) => f.grp)) out.push({ label: 'Gruppierung aufheben', onClick: ungroupSel });
      out.push({ label: 'Löschen', keys: 'Entf', onClick: remove });
      // angewendete Filter des Bilds, mit Sprung zu den Einstellungen (Wunsch Jo, 1. Januar 2027)
      const im = sel.length === 1 && sel[0].type === 'image' ? sel[0] : null;
      const fl = im ? fxList(im.fx) : [];
      if (im && fl.length) {
        out.push({ head: 'Filter' }, { node: <span className={menuNote}>{fl.join(' · ')}</span> }, { label: 'Zu den Einstellungen', onClick: () => (setFxOpen(true), setTab('image'), view.panel === 'off' && setViewRaw((v) => ({ ...v, panel: 'right' }))) });
      }
    }
    // Einstellungen des Werkzeugs: Größe und Farbe (Wunsch Jo: „z. B. die Pinselgröße und die gewählte Farbe“)
    const name = TOOL_NAME[tool];
    if (canEdit && doc && name) {
      const colors = PAL_KEYS.map((k) => ({ key: k as string, css: col(k, doc.palette) ?? '#000', label: PAL_LABEL[k] }));
      out.push({ head: `Werkzeug: ${name}` });
      if (tool === 'eraser') out.push({ node: <MenuRange label="Breite" value={drawStyle.eraseW ?? 4} min={0.5} max={40} step={0.5} unit="mm" onChange={(v) => setDrawStyleRaw((x) => ({ ...x, eraseW: v }))} /> });
      else if (tool !== 'bucket') out.push({ node: <MenuRange label="Stärke" value={drawStyle.sw} min={0.25} max={tool === 'pencil' ? 60 : 24} step={0.25} unit="pt" onChange={(v) => setDrawStyleRaw((x) => ({ ...x, sw: v }))} /> });
      if (tool !== 'eraser') out.push({ node: <MenuColors colors={colors} value={drawStyle.stroke} onChange={(k) => setDrawStyleRaw((x) => ({ ...x, stroke: k }))} /> });
    } else if (canEdit && doc && tool === 'clone') {
      out.push({ head: 'Werkzeug: Stempel' }, { node: <MenuRange label="Größe" value={drawStyle.cloneW ?? 8} min={1} max={60} step={0.5} unit="mm" onChange={(v) => setDrawStyleRaw((x) => ({ ...x, cloneW: v }))} /> });
    }
    return out;
  }

  // ---------- Drucken ----------
  useEffect(() => {
    if (!printing) return;
    document.body.classList.add('ly-printing');
    const done = () => {
      document.body.classList.remove('ly-printing');
      setPrinting(false);
    };
    addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 300);
    return () => {
      clearTimeout(t);
      removeEventListener('afterprint', done);
      document.body.classList.remove('ly-printing');
    };
  }, [printing]);

  // Doppelseiten folgen der Einstellung des Dokuments, bis jemand links umschaltet
  const docFacing = !!doc?.facing;
  useEffect(() => setMode((m) => (m === 'sheets' ? m : docFacing ? 'spreads' : 'pages')), [docFacing]);
  /** Textflüsse für die Übersicht links: Farbe, Name (Anfang des Textes), Rahmen mit Seite */
  const sideColors = useMemo(() => (doc ? storyColors(doc) : {}), [doc]);
  const threads = useMemo(() => {
    if (!doc) return [];
    return Object.keys(sideColors).map((id) => {
      const s = doc.stories[id];
      const frames = s.frames.map((fid) => ({ fid, pi: pageOfFrame(doc, fid), text: plain((flow?.frags[fid] ?? []).join(' ')).slice(0, 40) })).filter((x) => x.pi >= 0);
      const t = plain(s.html).trim();
      const byFrame = s.link ? elsByFrame(s, flow?.frags ?? {}) : {};
      return { id, color: sideColors[id], frames, over: !!flow?.over[id], link: s.link, byFrame, cut: flow?.cutOff ?? {}, name: s.link ? `Ausarbeitung${s.link.scopeTitle ? ' · ' + s.link.scopeTitle : ''}` : t ? (t.length > 36 ? t.slice(0, 36) + ' …' : t) : 'Textfluss (leer)' };
    });
  }, [doc, flow, sideColors]);
  if (!me || !project) return <Topbar me={me ?? null} />;

  const edit: Ed | null = doc
    ? {
        doc,
        flow,
        sel,
        cur,
        tool,
        setTool: (t) => (setTool(t), setPenPts(null), setLinkFrom(null), setNodeEd(null), t !== 'select' && setEditing(null)),
        nodeEdit: nodeEd,
        preset,
        setPreset: (id) => (setPreset(id), setTool('preset'), setPenPts(null), setNodeEd(null)),
        openTemplates: () => setTplOpen(true),
        openSetup: () => (groupMode ? setError('Format und Seiten der Broschüre legt die Redaktion fest.') : setSetupOpen(true)),
        openTeam: () => setTeamOpen(true),
        canTeam: !!team?.teacher,
        noteMode,
        toggleNote: team?.role ? () => setNoteMode((v) => !v) : null,
        red: redInfo(),
        outline: sel.some(canOutline) ? () => void outlineFrames(sel.filter(canOutline).map((x) => x.id)) : null,
        importSvg: () => svgIn.current?.click(),
        exportSvg: (t, onlySel) => void exportSvg(t, onlySel ? selIds : undefined),
        group: groupSel,
        ungroup: ungroupSel,
        canGroup: sel.filter((f) => doc?.pages[cur]?.frames.includes(f)).length > 1,
        canUngroup: sel.some((f) => f.grp),
        gridOpen: gridOpen && view.panel !== 'off',
        openGrid: () => {
          if (gridOpen && view.panel !== 'off' && sideTab === 'grid') return setGridOpen(false);
          setGridOpen(true);
          setSideTab('grid');
          setViewRaw((v) => (v.panel === 'off' ? { ...v, panel: 'right' } : v));
        },
        typeOpen: typeOpen && view.panel !== 'off' && sideTab === 'type',
        openType: () => {
          if (typeOpen && view.panel !== 'off' && sideTab === 'type') return setTypeOpen(false);
          setTypeOpen(true);
          setSideTab('type');
          setViewRaw((v) => (v.panel === 'off' ? { ...v, panel: 'right' } : v));
        },
        openFonts: () => setFontsOpen(true),
        openAus: () => {
          fetchAus(null).then((r) => (r.scopes.length > 1 ? setAusOpen(r) : importAus(r.scope)), () => setError('Die Ausarbeitung ließ sich nicht laden.'));
        },
        openMoodle: () => setMoodleOpen(true),
        toggleFree: () => toggleFree(cur),
        pageFree: !!doc.pages[cur]?.free,
        openInfo: (fid) => setInfoEd({ fid: fid ?? null }),
        fxOpen,
        openFx: (trace) => {
          if (trace && sel[0]?.type === 'image') {
            const fx = sel[0].fx ?? { mode: 'none' as const };
            if (fx.mode !== 'trace') change((dd) => mapFrames(dd, (x) => (x.id === sel[0].id ? { ...x, fx: { ...fx, mode: 'trace', ink: fx.ink ?? '#111111' } } : x)));
          }
          setFxOpen(trace ? true : !fxOpen);
          if (view.panel === 'off') setViewRaw((v) => ({ ...v, panel: 'right' }));
        },
        addChart: () => {
          const g = gridLines(doc, cur);
          const w = Math.round(g.r - g.l), h = Math.round(Math.min(w * 0.62, (g.b - g.t) * 0.6));
          const f: Frame = { id: uid(), type: 'chart', x: g.l + (g.r - g.l - w) / 2, y: g.t + Math.max(0, (g.b - g.t - h) / 3), w, h, chart: newChart(), wrap: true, wrapGap: doc.grid.gutter / 2 };
          addFrame(cur, f);
          setTab('chart');
          if (view.panel === 'off') setViewRaw((v) => ({ ...v, panel: 'right' }));
        },
        insertToc: () => {
          const t = TEMPLATES_TOC();
          if (t) applyTemplate(t, true);
        },
        refreshToc,
        editNodes: () => (nodeEd ? setNodeEd(null) : sel[0] && startNodes(sel[0].id)),
        nodeCmd,
        region: !!region,
        regionCmd,
        hasCloneSrc: !!cloneSrc,
        nodeCorner: nodeEd && nodeEd.sel.length ? (() => { const h = find(nodeEd.fid); const [c, k] = parseKey(nodeEd.sel[0]); const n = h ? contoursOf(h.f)[c]?.[k] : null; return n ? isCorner(n) : null; })() : null,
        nodeCount: nodeEd?.sel.length ?? 0,
        pathInfo: pathInfo(),
        pathOp: (op) => void pathOp(op),
        extractNodes: (copy, layer) => extractNodes(copy, layer),
        nodeLayer: activeLayer,
        setWrap: (by) => void setWrap(by),
        setWrapLuma,
        wrapGuide,
        tab,
        setTab,
        view,
        setView: (p) => setViewRaw((v) => ({ ...v, ...p })),
        zoom: z,
        setZoom: (n) => setZoom(Math.max(0.05, Math.min(6, n))),
        fit,
        drawStyle,
        setDrawStyle: (p) => setDrawStyleRaw((s) => ({ ...s, ...p })),
        change,
        setFrames,
        story,
        setStory,
        editing: !!editing,
        exec,
        styleSel,
        blockClass,
        undo,
        redo,
        canUndo: hist.current.undo.length > 0,
        canRedo: hist.current.redo.length > 0,
        copy,
        cut: () => (copy(), remove()),
        paste: () => pasteFrames(cur),
        duplicate: () => (copy(), pasteFrames(cur)),
        remove,
        align,
        distribute,
        order,
        startLink: () => {
          const f = sel.find((x) => x.type === 'text');
          if (!f) return setError('Erst einen Textrahmen wählen.');
          const s = doc.stories[f.story!];
          setLinkFrom(s.frames[s.frames.length - 1]);
        },
        unlink,
        linkAllPages,
        addImage,
        toLayer: (layer) => {
          const ids = new Set(selIds);
          if (!ids.size) return;
          // ganz nach vorn innerhalb der neuen Ebene
          change((dd) => ({
            ...dd,
            layers: layersOf(dd),
            pages: dd.pages.map((p) => {
              const fs = p.frames.filter((f) => ids.has(f.id));
              return fs.length ? { ...p, frames: [...p.frames.filter((f) => !ids.has(f.id)), ...fs.map((f) => ({ ...f, layer: layer === 'base' ? undefined : layer }))] } : p;
            }),
          }));
        },
        paintIn,
        setPaintIn: (on) => {
          setPaintIn(on);
          if (on && tool !== 'pencil' && tool !== 'eraser') setTool('pencil');
        },
        replaceImage: () => {
          const f = sel.find((x) => x.type === 'image');
          setBildQ({ target: f?.id ?? null });
        },
        openPinImport: () => setPinOpen(true),
        openSlides: () => setBentoOpen(true),
        openMindmap: () => setInfoEd({ fid: null, kind: 'mindmap' }),
        openPw: (kind) => setPwEd({ kind, data: '' }),
        insertShape: (k) => {
          const g = gridLines(doc, cur);
          if (k === 'folio') {
            addFrame(cur, { id: uid(), type: 'shape', shape: 'folio', x: doc.w / 2 - 10, y: doc.h - doc.grid.bottom / 2 - 3, w: 20, h: 6, font: 'Inter', size: Math.max(7, Math.round(doc.w / 20)), stroke: 'ink' });
            return;
          }
          const s = Math.min(g.r - g.l, g.b - g.t) / 3;
          addFrame(cur, shapeFrame(k, g.l + (g.r - g.l - s) / 2, g.t + (g.b - g.t - s) / 2, s, s));
        },
        addPage,
        delPage,
        movePage,
        toPage,
        goPage,
        openCutout: () => {
          const f = sel.find((x) => x.type === 'image' && x.src);
          if (!f) return setError('Erst ein Bild wählen.');
          setCutout(f.id);
        },
        pan,
        setPan,
        print: () => (stopEdit(), setSel([]), setPrinting(true)),
        exportJson: async () => {
          // die Datei enthält alle Bilder wieder eingebettet
          const full = await embed(body, id);
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([full], { type: 'application/json' }));
          a.download = `${(title || 'layout').replace(/[^\p{L}\p{N} _-]/gu, '')}.layout.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        },
        importJson: (file) => {
          void file.text().then((t) => {
            const d = parseLayout(t);
            if (!/ag-layout\/1/.test(t)) return setError('Das ist keine Layout-Datei.');
            change(() => d);
            setSel([]);
          });
        },
        onError: setError,
        saved,
      }
    : null;

  const facing = mode === 'spreads';
  const rows: number[][] = [];
  if (doc) {
    if (facing) {
      rows.push([0]);
      for (let i = 1; i < doc.pages.length; i += 2) rows.push(i + 1 < doc.pages.length ? [i, i + 1] : [i]);
    } else doc.pages.forEach((_, i) => rows.push([i]));
  }
  const showUi = canEdit && !view.preview;
  const outline = (() => {
    const out: { pi: number; fid: string; level: number; text: string }[] = [];
    if (!doc) return out;
    doc.pages.forEach((p, pi) =>
      [...p.frames]
        .filter((f) => f.type === 'text' && !f.hidden && !f.toc)
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .forEach((f) => {
          const html = (flow?.frags[f.id] ?? []).join('');
          for (const m of html.matchAll(/<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/g)) {
            const text = plain(m[2]);
            if (text) out.push({ pi, fid: f.id, level: Math.min(3, Number(m[1])), text });
          }
        }),
    );
    return out;
  })();
  outlineRef.current = outline;
  function frameName(f: Frame): [string, string] {
    if (f.name) return [frameName({ ...f, name: undefined })[0], f.name];
    if (f.type === 'text') {
      const t = plain((flow?.frags[f.id] ?? []).join(' '));
      return ['text', t ? (t.length > 40 ? t.slice(0, 40) + ' …' : t) : 'Textrahmen (leer)'];
    }
    if (f.guide) return ['wrapleft', 'Umfluss-Kontur'];
    if (f.type === 'chart') return ['insertobjectchart', f.chart?.title || f.info?.blocks.find((b) => b.title)?.title || 'Infografik'];
    if (f.type === 'image') return ['insertgraphic', f.alt || (f.src ? 'Bild' : 'Bildrahmen (leer)')];
    const names: Record<string, [string, string]> = { rect: ['rect', 'Rechteck'], ellipse: ['ellipse', 'Ellipse'], triangle: ['basicshapes_isosceles_triangle', 'Dreieck'], star: ['rect', 'Stern'], folio: ['insertpagenumberfield', 'Seitenzahl'] };
    if (f.shape === 'path') return f.pts && f.pts.length === 4 && !f.hin ? ['line', f.arrow ? 'Pfeil' : 'Linie'] : f.brush || (!f.hin && !f.closed && (f.pts?.length ?? 0) > 40) ? ['freeline', 'Zeichnung'] : ['polygon_unfilled', 'Pfad'];
    return names[f.shape ?? 'rect'] ?? ['rect', 'Form'];
  }
  /**
   * Kopf der linken Leiste (Ansicht, Seitenzahl, Reiter). Neues Bedienkonzept (Jo, 25. Dezember 2026): „nicht die ganze
   * linke Leiste, sondern den Header der linken Leiste, der genau so hoch wie das Menüband sein sollte“ – er gleitet von
   * links neben das Menüband, solange die Maus über der linken Leiste ist, und schiebt das Band nach rechts.
   */
  function renderSideHead() {
    if (!doc) return null;
    return (
      <>
                <div className="seg" role="group" aria-label="Ansicht">
                  <button className={`btn ${mode === 'pages' ? 'on' : ''}`} onClick={() => setMode('pages')} title="Seiten untereinander">
                    Seiten
                  </button>
                  <button className={`btn ${mode === 'spreads' ? 'on' : ''}`} onClick={() => setMode('spreads')} title="Zwei Seiten nebeneinander wie im aufgeschlagenen Heft; auch hier wird gesetzt">
                    Doppelseiten
                  </button>
                  <button className={`btn ${mode === 'sheets' ? 'on' : ''}`} onClick={() => (setMode('sheets'), setSel([]), setEditing(null))} title="So liegen die Seiten auf dem Papier (nur ansehen)">
                    Druckbögen
                  </button>
                </div>
                <div className={st.sideHint}>{sideHint()}</div>
                <SideTabs
                  id="layout-links"
                  label="Linke Leiste"
                  tabs={[
                    { k: 'thumbs', label: 'Seiten', icon: 'showsinglepage' },
                    { k: 'outline', label: 'Gliederung', icon: 'outlinemode' },
                    { k: 'frames', label: 'Elemente', icon: 'group' },
                  ]}
                  active={leftTab}
                  onPick={(k) => setLeftTab(k as typeof leftTab)}
                  cls={{ bar: st.leftTabs, tab: st.leftTab, on: st.leftTabOn }}
                />
      </>
    );
  }
  function sideHint(): string {
    const d = doc!;
    const n = d.pages.length;
    const all = mode === 'sheets' ? sheets(d).length : 0;
    const k = d.print.order === 'booklet' ? Math.ceil(all / 2) : all;
    const paper = d.print.order === 'tiles' ? 'Kacheln' : d.print.order === 'zine' ? 'A4 gefaltet' : d.print.order === 'booklet' ? `${k === 1 ? 'Bogen' : 'Bögen'} ${d.print.paper.toUpperCase()} beidseitig` : k === 1 ? 'Bogen' : 'Bögen';
    return `${n} ${n === 1 ? 'Seite' : 'Seiten'} ${d.size === 'custom' ? `${d.w} × ${d.h} mm` : d.size.toUpperCase()}${mode === 'sheets' ? ` · ${k} ${paper}` : ''}`;
  }
  const cutF = cutout ? sel.find((f) => f.id === cutout) : null;

  return (
    <ProjectShell
      me={me}
      project={project}
      where="Material"
      fill
      info={{ key: 'layout', title: 'Layout-Editor', text: INFO }}
      crumbs={canEdit ? <input className={st.crumbTitle} value={title} onChange={(e) => (setTitle(e.target.value), setSaved('dirty'))} placeholder="Name" aria-label="Name des Layouts" size={Math.max(12, Math.min(48, title.length + 2))} /> : <span className="muted">{title}</span>}
      actions={
        <>
          <a className="btn" href={href(project.werkstatt ? '/materialien/' : `/projekt/material/?id=${id}`)}>
            ← {project.werkstatt ? 'Materialien' : 'Material'}
          </a>
          {canEdit && <span className="muted" style={{ fontSize: 12 }}>{saved === 'ok' ? 'Gespeichert' : saved === 'saving' ? 'Speichert …' : 'Nicht gespeichert'}</span>}
        </>
      }
    >
      {error && (
        <div className="error" onClick={() => setError('')} style={{ cursor: 'pointer' }}>
          {error}
        </div>
      )}
      {doc && edit && (
        <div className={`${st.shell} ${st.host}`}>
          {canEdit ? (
            <div className={st.topRow}>
              {view.side && (
                <div className={`${st.sideHead} ${sideIn ? st.sideHeadIn : ''}`} onMouseEnter={sideEnter} onMouseLeave={sideLeave} aria-label="Kopf der linken Leiste">
                  <div className={st.sideHeadBody}>{renderSideHead()}</div>
                </div>
              )}
              <div className={st.topMain}>
                <LyRibbon ed={edit} />
              </div>
            </div>
          ) : null}
          {doc?.team && team && renderTeamBar()}
          <div className={st.body} data-tool-area>
            {view.side && (
              <aside className={st.side} aria-label="Ansicht und Seiten" onMouseEnter={sideEnter} onMouseLeave={sideLeave}>
                {view.panel === 'left' && renderPanel()}
                {!canEdit && renderSideHead()}
                {leftTab === 'thumbs' &&
                  !(view.nav && view.panel === 'left' && doc.pages.length === 1 && mode !== 'sheets') &&
                  rows.map((r) => (
                    // Doppelseiten (Jo, 27. Dezember 2026): bis 5 px an den Rand der Leiste, in der Mitte aneinander, gestrichelte
                    // Mitte außer in der Heftmitte; die Seitenzahl ragt als Pill unten in die Seite
                    <div key={r.join('-')} className={`${st.thumbPair} ${facing ? st.thumbPairF : ''}`}>
                      {facing && r[0] === 0 && <span className={st.thumbGap} />}
                      {r.length === 2 && mode !== 'sheets' && (
                        <span className={st.hotSpine} role="button" title="Doppelseite in voller Fensterhöhe; noch ein Klick: zurück" onClick={(e) => thumbHot(e, r[0], 'spread')}>
                          <i />
                        </span>
                      )}
                      {facing && r.length === 2 && !gutterOf(r[0])?.center && <span className={st.thumbFold} />}
                      {r.map((i) => (
                        <button
                          key={doc.pages[i].id}
                          data-thumb-i={i}
                          className={`${st.thumb} ${i === cur ? st.thumbOn : ''} ${thumbDrop?.i === i ? (thumbDrop.after ? (facing ? st.dropR : st.dropB) : facing ? st.dropL : st.dropT) : ''}`}
                          onPointerDown={(e) => thumbDown(e, i)}
                          onClick={(e) => (thumbDragged.current ? (thumbDragged.current = false) : thumbClick(i, e))}
                          title={`Seite ${i + 1}; noch ein Klick: auf die angeklickte Stelle zoomen, noch einer: zurück. Ziehen: Seite umstellen`}
                        >
                          <MiniPage d={facing && !doc.facing ? { ...doc, facing: true } : doc} i={i} width={facing ? 200 : 120} />
                          {mode !== 'sheets' && (
                            <span className={st.hotTop} role="button" title="Seite auf Fensterbreite; noch ein Klick: zurück" onClick={(e) => thumbHot(e, i, 'width')}>
                              <i />
                            </span>
                          )}
                          <span className={st.thumbNum} role="button" title={`Seite ${i + 1}: untere Seitenhälfte zeigen; noch ein Klick: zurück`} onClick={(e) => (mode === 'sheets' ? undefined : thumbHot(e, i, 'lower'))}>
                            {i + 1}
                          </span>
                        </button>
                      ))}
                      {facing && r.length === 1 && r[0] !== 0 && <span className={st.thumbGap} />}
                    </div>
                  ))}
                {leftTab === 'outline' && (
                  <div className={st.list}>
                    {!outline.length && <div className={st.listEmpty}>Noch keine Überschriften. Überschriften setzt du unter Start → Formatvorlagen.</div>}
                    {outline.map((o, k) => (
                      <button key={k} className={`${st.listItem} ${selIds.includes(o.fid) ? st.listOn : ''}`} style={{ paddingLeft: 6 + (o.level - 1) * 12 }} onClick={() => showFrame(o.pi, o.fid)} title={`Seite ${o.pi + 1}`}>
                        <span className={st.listText}>{o.text}</span>
                        <small>{o.pi + 1}</small>
                      </button>
                    ))}
                  </div>
                )}
                {leftTab === 'frames' && (
                  <div className={st.list}>
                    {threads.length > 0 && <div className={st.listHead}>Textflüsse</div>}
                    {threads.map((t) => {
                      const open = openThreads.has(t.id);
                      const on = t.frames.some((x) => selIds.includes(x.fid));
                      return (
                        <div key={t.id} className={st.thread} style={{ '--sc': t.color } as React.CSSProperties}>
                          <div className={`${st.listItem} ${st.threadHead} ${on ? st.listOn : ''}`}>
                            <button type="button" className={st.threadFold} onClick={() => setOpenThreads((o) => { const n = new Set(o); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })} aria-expanded={open} title={open ? 'Zuklappen' : 'Aufklappen: alle Rahmen dieses Textflusses'}>
                              {open ? '▾' : '▸'}
                            </button>
                            <button type="button" className={st.threadName} onClick={() => t.frames[0] && showFrame(t.frames[0].pi, t.frames[0].fid)} title={`Textfluss mit ${t.frames.length} ${t.frames.length === 1 ? 'Rahmen' : 'Rahmen'}${t.over ? ', Übersatz' : ''}: zum ersten Rahmen`}>
                              <span className={st.threadDot} />
                              <span className={st.listText}>{t.name}</span>
                              <small>{t.over ? '⚠ ' : ''}{t.frames.length}</small>
                            </button>
                          </div>
                          {open && t.link && (
                            <div className={st.linkBar}>
                              <span>verbunden</span>
                              <button type="button" onClick={() => void refreshAus(t.id)} title="Neuesten Stand der Ausarbeitung holen; Einstellungen der Elemente bleiben">
                                Aktualisieren
                              </button>
                            </div>
                          )}
                          {open &&
                            t.frames.map((x, k) => {
                              const link = t.link;
                              const startFixed = !!link?.starts?.[x.fid];
                              const endFixed = !!(k + 1 < t.frames.length && link?.starts?.[t.frames[k + 1].fid]);
                              const els = link ? (t.byFrame[x.fid] ?? []).map((eid) => link.els[eid]).filter(Boolean) : [];
                              const free = !!doc.pages[x.pi]?.free;
                              return (
                                <div key={x.fid}>
                                  <div className={`${st.listItem} ${st.threadItem} ${selIds.includes(x.fid) ? st.listOn : ''}`} style={{ cursor: 'pointer' }} onClick={() => showFrame(x.pi, x.fid)} title={`Rahmen ${k + 1} auf Seite ${x.pi + 1}`}>
                                    <span className={st.threadNum}>{k + 1}</span>
                                    <span className={st.listText}>{x.text || 'leer'}</span>
                                    {link && k > 0 && (
                                      <button type="button" className={st.chainBtn} aria-pressed={startFixed} onClick={(e) => (e.stopPropagation(), toggleStart(t.id, x.fid))} title={startFixed ? 'Anfang festgelegt: der Rahmen beginnt immer mit diesem Absatz. Klick löst ihn.' : 'Anfang festlegen: der Rahmen beginnt immer mit seinem jetzigen ersten Absatz'} dangerouslySetInnerHTML={{ __html: chainIcon('start') }} />
                                    )}
                                    {link && endFixed && <span className={st.chain} title="Ende festgelegt: der nächste Rahmen beginnt fest" dangerouslySetInnerHTML={{ __html: chainIcon('end') }} />}
                                    {t.cut[x.fid] && <small title="Der Text passt nicht bis zum festgelegten Anfang des nächsten Rahmens">⚠</small>}
                                    <small>S. {x.pi + 1}</small>
                                  </div>
                                  {free && els.length > 0 && <div className={st.linkFree}>Seite {x.pi + 1}: Anordnung aufgehoben</div>}
                                  {els.map((el) => {
                                    const mode = el.mode ?? 'auto';
                                    const off = mode === 'hidden' || (mode === 'auto' && free);
                                    return (
                                      <button key={el.id} type="button" className={st.linkEl} onClick={(e) => setAncMenu({ sid: t.id, el: el.id, x: e.clientX, y: e.clientY })} title={`${EL_LABEL[el.kind]}: ${mode === 'auto' ? (free ? 'nicht dargestellt (Seite ohne Anordnung)' : 'am Rand') : MODE_LABEL[mode]}. Klick: wählen`}>
                                        <span className={st.linkDot} data-off={off ? '' : undefined} />
                                        <span className={st.listText}>{plain((el.term ? el.term + ': ' : '') + el.html)}</span>
                                        <small>{mode === 'foot' ? 'Fuß' : mode === 'end' ? 'End' : mode === 'frame' ? 'Rahmen' : mode === 'hidden' ? 'aus' : free ? '○' : 'Rand'}</small>
                                      </button>
                                    );
                                  })}
                                </div>
                              );
                            })}
                        </div>
                      );
                    })}
                    {doc.pages.map((pg, pi) => (
                      <div key={pg.id}>
                        <div className={st.listHead}>Seite {pi + 1}</div>
                        {!pg.frames.length && <div className={st.listEmpty}>leer</div>}
                        {[...pg.frames].reverse().map((f) => {
                          const [ic, name] = frameName(f);
                          return (
                            <button key={f.id} className={`${st.listItem} ${selIds.includes(f.id) ? st.listOn : ''} ${f.hidden ? st.listHidden : ''}`} onClick={() => showFrame(pi, f.id)} title={f.hidden ? `${name} (ausgeblendet)` : name}>
                              <Ico n={ic} size={16} />
                              <span className={st.listText}>{name}</span>
                              {f.type === 'text' && f.story && (doc.stories[f.story]?.frames.length ?? 0) > 1 && (
                                <span className={st.threadNum} style={{ background: sideColors[f.story] }} title="Nummer im Textfluss">
                                  {doc.stories[f.story].frames.indexOf(f.id) + 1}
                                </span>
                              )}
                              {f.locked && <small>🔒</small>}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </aside>
            )}
            <div
              className={`${st.canvas} ${view.rulers && showUi ? '' : st.noRulers}`}
              ref={canvas}
              onDragOver={(e) => {
                if (!canEdit) return;
                const ty = e.dataTransfer.types;
                if (ty.includes(BENTO_TEXT_MIME) || ty.includes(BENTO_IMAGE_MIME)) {
                  e.preventDefault();
                  noteDragOver(e);
                } else if (ty.includes('Files')) e.preventDefault();
              }}
              onDrop={(e) => {
                if (canEdit) {
                  const td = textDragOf(e.dataTransfer);
                  if (td) return void (e.preventDefault(), dropNoteText(td, e));
                  const im = e.dataTransfer.getData(BENTO_IMAGE_MIME);
                  if (im) return void (e.preventDefault(), void dropNoteImage(im, e));
                }
                const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'));
                if (!file || !canEdit) return;
                e.preventDefault();
                const pi = [...pageEls.current.entries()].find(([, el]) => {
                  const r = el.getBoundingClientRect();
                  return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
                })?.[0];
                if (pi === undefined) return void placeImage(file);
                void placeImage(file, pi, toMM(e, pi));
              }}
              onWheel={(e) => {
                if (!(e.ctrlKey || e.metaKey)) return;
                e.preventDefault();
                setZoom((v) => Math.max(0.05, Math.min(6, (v || 1) * (e.deltaY < 0 ? 1.1 : 1 / 1.1))));
              }}
            >
              {ctx && <ContextMenu at={ctx} entries={ctxEntries()} onClose={() => setCtx(null)} />}
              {notice && (
                <div className={st.status}>
                  {notice}
                  <button onClick={() => setStatus(null)}>OK</button>
                </div>
              )}
              {linkFrom && (
                <div className={st.status}>
                  Text weiterführen: in einen Textrahmen klicken oder einen neuen aufziehen
                  <button onClick={() => setLinkFrom(null)}>Abbrechen</button>
                </div>
              )}
              {tool === 'pen' && (
                <div className={st.status}>
                  Pfad: klicken setzt Ecken, ziehen setzt Kurven · Doppelklick oder Enter beendet · Klick auf den ersten Punkt schließt
                  <button onClick={() => finishPen(false)}>Fertig</button>
                </div>
              )}
              {nodeEd && (
                <div className={st.status}>
                  Punkte bearbeiten: ziehen verschiebt · Rahmen aufziehen oder Umschalt-Klick wählt mehrere · Klick auf die Linie fügt einen Punkt ein · Doppelklick: Ecke oder Kurve · Entf löscht
                  <button onClick={() => setNodeEd(null)}>Fertig</button>
                </div>
              )}
              {pan && (
                <div className={st.status}>
                  Ausschnitt verschieben: im Bild ziehen
                  <button onClick={() => setPan(null)}>Fertig</button>
                </div>
              )}
              {mode === 'sheets' && <SheetsView d={doc} flow={flow} />}
              <div className={st.rows} style={mode === 'sheets' ? { display: 'none' } : undefined}>
                {rows.map((r) => (
                  <div key={r.join('-')} className={`${st.row} ${facing ? st.rowFacing : ''}`} style={facing ? spreadStyle(r) : undefined}>
                    {r.map((i) => renderPage(i))}
                  </div>
                ))}
              </div>
            </div>
            {view.panel === 'right' && <aside className={`${st.side} ${st.sideRight}`} aria-label="Navigator und Ebenen" data-tool-side>{renderPanel()}</aside>}
            {view.nav && (view.panel === 'off' || (view.panel === 'left' && !view.side)) && <Navigator d={doc} flow={flow} canvas={canvas} pageEls={pageEls} cur={cur} zoom={z} setZoom={edit.setZoom} fit={() => fit('page')} onClose={() => edit.setView({ nav: false })} />}
          </div>
        </div>
      )}
      <div ref={measure} aria-hidden className={st.host} style={{ position: 'fixed', left: -100000, top: 0, visibility: 'hidden', pointerEvents: 'none' }} />
      <input
        ref={svgIn}
        type="file"
        accept=".svg,image/svg+xml"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void importSvg(f).catch((x) => setError(String(x?.message ?? x)));
        }}
      />
      <input
        ref={fileIn}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void placeImage(f);
          else imgTarget.current = null;
        }}
      />
      {cutF?.src && (
        <Freisteller
          src={cutF.src}
          target={() => document.querySelector<HTMLElement>(`.ly-frame[data-fid="${cutF.id}"] .ly-img img`)}
          page={() => document.querySelector<HTMLElement>(`.ly-frame[data-fid="${cutF.id}"]`)?.parentElement}
          onCancel={() => setCutout(null)}
          onApply={(r) => {
            setCutout(null);
            change((d) =>
              mapFrames(d, (f) => {
                if (f.id !== cutF.id) return f;
                const base = { ...f, src: r.src, orig: f.orig ?? f.src, fit: 'contain' as const };
                // füllte das Bild den Rahmen genau aus, bleibt das Motiv an seiner Stelle: der Rahmen schrumpft mit
                const ar0 = (r.ar * r.trim.w) / r.trim.h;
                const exact = (f.zoom ?? 100) === 100 && Math.abs(f.h / f.w - ar0) < 0.02 * ar0;
                if (exact) return { ...base, x: f.x + r.trim.x * f.w, y: f.y + r.trim.y * f.h, w: r.trim.w * f.w, h: r.trim.h * f.h };
                return { ...base, h: f.fit === 'contain' ? f.h : f.w * r.ar };
              }),
            );
          }}
        />
      )}
      {infoEd && (
        <InfoEditor
          projectId={id}
          kind={infoEd.kind}
          init={infoEd.fid ? (find(infoEd.fid)?.f.info ?? null) : null}
          width={infoEd.fid ? find(infoEd.fid)?.f.w : doc ? Math.min(180, gridLines(doc, cur).r - gridLines(doc, cur).l) : undefined}
          embed={false}
          onDone={infoDone}
          onCancel={() => setInfoEd(null)}
        />
      )}
      {fontsOpen && <FontManager onClose={() => setFontsOpen(false)} />}
      {teamOpen && doc && team && (
        <TeamSetup
          d={doc}
          info={team}
          onCancel={() => setTeamOpen(false)}
          onReopen={(sec) => void setSectionDone(sec, false)}
          onApply={(nd) => {
            change(() => nd);
            setTeamOpen(false);
            // Rollen neu laden, sobald gespeichert ist
            setTimeout(() => get<{ team?: TeamInfo }>(`/api/projects/${id}/materials/${mid}`).then((r) => setTeam(r.team ?? null), () => {}), 2500);
          }}
        />
      )}
      {ausOpen && (
        <div className={st.modalBack} onMouseDown={(e) => e.target === e.currentTarget && setAusOpen(null)}>
          <div className={st.modal} role="dialog" aria-label="Text der Ausarbeitung">
            <h2>Text der Ausarbeitung</h2>
            <small>Der Text läuft verbunden durch die Rahmen; Randnotizen, Randbemerkungen und Worterklärungen stehen am Rand. Welche Ausarbeitung?</small>
            <div className={st.modalList}>
              {ausOpen.scopes.map((x) => (
                <button key={x.scope} type="button" className={st.modalItem} onClick={() => importAus(x.scope)}>
                  <span>{x.title}</span>
                  {x.test && <small>Testbereich</small>}
                </button>
              ))}
            </div>
            <div className={st.modalFoot}>
              <button type="button" className="btn" onClick={() => setAusOpen(null)}>
                Abbrechen
              </button>
            </div>
          </div>
        </div>
      )}
      {ancMenu && doc?.stories[ancMenu.sid]?.link?.els[ancMenu.el] && (() => {
        const el = doc.stories[ancMenu.sid].link!.els[ancMenu.el];
        const cur0 = el.mode ?? 'auto';
        return (
          <div className={st.modalBack} style={{ background: 'none' }} onMouseDown={(e) => e.target === e.currentTarget && setAncMenu(null)}>
            <div className={st.ancMenu} style={{ left: Math.min(ancMenu.x, window.innerWidth - 260), top: Math.min(ancMenu.y + 8, window.innerHeight - 260) }} role="menu">
              <header>
                <b>{EL_LABEL[el.kind]}</b>
                {plain((el.term ? el.term + ': ' : '') + el.html).slice(0, 90)}
              </header>
              {(Object.keys(MODE_LABEL) as LinkElMode[]).map((m) => (
                <button key={m} type="button" role="menuitemradio" aria-checked={cur0 === m} className={cur0 === m ? st.ancOn : ''} onClick={() => setElMode(ancMenu.sid, ancMenu.el, m)}>
                  {cur0 === m ? '● ' : '○ '}
                  {MODE_LABEL[m]}
                </button>
              ))}
            </div>
          </div>
        );
      })()}
      {pageAsk && (
        <div className={st.modalBack} onMouseDown={(e) => e.target === e.currentTarget && setPageAsk(null)}>
          <div className={st.modal} role="dialog" aria-label="Verkettete Textrahmen">
            <h2>Verketteter Text läuft dann rückwärts</h2>
            <p style={{ margin: 0, fontSize: 13.5 }}>
              Auf der Seite liegen Rahmen, durch die {pageAsk.names.length === 1 ? 'ein Text' : `${pageAsk.names.length} Texte`} weiterlaufen ({pageAsk.names.join(', ')}). Nach dem Verschieben käme ein Teil des Textes vor seinem Anfang.
            </p>
            <div className={st.modalList}>
              <button className={st.modalItem} autoFocus onClick={() => (reorderPage(pageAsk.from, pageAsk.to, true), setPageAsk(null))}>
                <b>Reihenfolge anpassen</b>
                <small>Der Text läuft in der neuen Seitenfolge durch die Rahmen</small>
              </button>
              <button className={st.modalItem} onClick={() => setPageAsk(null)}>
                <b>Lieber nicht verschieben</b>
                <small>Alles bleibt, wie es ist</small>
              </button>
            </div>
          </div>
        </div>
      )}
      {setupOpen && doc && (
        <DocSetup
          d={doc}
          onCancel={() => setSetupOpen(false)}
          onApply={(nd) => {
            setSetupOpen(false);
            change(() => nd);
            setCur((c) => Math.min(c, nd.pages.length - 1));
            setTimeout(() => fit('page'), 30);
          }}
        />
      )}
      {tplOpen && doc && <TemplatePicker d={doc} cur={cur} onCancel={() => setTplOpen(false)} onPick={applyTemplate} />}
      {bentoOpen && doc && <BentoImport projectId={id} newPageLabel="Jede Folie auf eine neue Seite" onCancel={() => setBentoOpen(false)} onPick={importSlides} />}
      {pwEd && <PwOverlay kind={pwEd.kind} data={pwEd.data} onDone={pwDone} onCancel={() => setPwEd(null)} />}
      {bildQ && (() => {
        const old = bildQ.target ? find(bildQ.target)?.f : undefined;
        return (
          <BildQuelle
            projectId={id}
            replace={!!old?.src}
            warn={old?.src ? replaceWarning({ cut: !!old.orig, cam: !!old.cam }) : null}
            onClose={() => setBildQ(null)}
            onImage={async (b, info) => {
              imgTarget.current = bildQ.target;
              await placeImage(b, cur, undefined, info.from);
            }}
          />
        );
      })()}
      {moodleOpen && doc && <MoodleImport project={id} what={({ zine: 'das Fanzine', broschuere: 'die Broschüre', poster: 'das Poster', flyer: 'den Flyer' } as const)[doc.kind]} onDone={(d) => void importMoodle(d)} onClose={() => setMoodleOpen(false)} />}
      {pinOpen && doc && <PinImport projectId={id} pageEmpty={!doc.pages[cur]?.frames.length} onCancel={() => setPinOpen(false)} onPick={importBoard} />}
      {printing && doc && <PrintSheets d={doc} flow={flow} />}
    </ProjectShell>
  );

  /**
   * Bund einer Doppelseite im Heft (Rückstichheftung): Heftmitte = beide Seiten auf einem Bogen. Sonst geht am Bund
   * etwa 3 mm verloren, dazu der Bundzuwachs (je umschließendem Bogen rund 0,1 mm Papier).
   */
  function gutterOf(i: number): { left: boolean; center: boolean; loss: number } | null {
    const d = doc!;
    const n = Math.ceil(d.pages.length / 4) * 4;
    const left = i % 2 === 1;
    const partner = left ? i + 1 : i - 1;
    if (i === 0 || partner >= d.pages.length) return null;
    const center = left ? i === n / 2 - 1 : i === n / 2;
    const fromOut = Math.floor(Math.min(i, n - 1 - i) / 2);
    return { left, center, loss: Math.round((3 + fromOut * 0.1) * 10) / 10 };
  }
  function paperOf(i: number): string {
    const d = doc!;
    const bg = d.pages[i]?.bg;
    return (bg && (bg in d.palette ? d.palette[bg as keyof typeof d.palette] : bg)) || d.palette.paper;
  }
  /** Doppelseite: Papier beider Seiten als Hintergrund der Zeile (unter allen Rahmen), damit Rahmen über den Bund ragen können */
  function spreadStyle(r: number[]): React.CSSProperties {
    const d = doc!;
    const pad = view.rulers && showUi ? 18 : 0;
    const W = d.w * MM * z;
    const H = d.h * MM * z;
    if (r.length === 1 && r[0] === 0) return { paddingLeft: W + pad };
    const a = paperOf(r[0]);
    const b = r[1] !== undefined ? paperOf(r[1]) : 'transparent';
    return { backgroundImage: `linear-gradient(to right, ${a} 50%, ${b} 50%)`, backgroundSize: `${2 * W}px ${H}px`, backgroundPosition: `${pad}px ${pad}px`, backgroundRepeat: 'no-repeat' };
  }

  /**
   * Seitenleiste mit Reitern (Wunsch Jo, 23. Dezember 2026: „Die seitenleiste als Tabs: Pinsel, Farbe, Ebene“;
   * „Werkzeugeinstellungen könnte ein extra tab sein“). Diagramm und Bild bearbeiten kommen als Kontextreiter dazu.
   * Links oder rechts, der Navigator bleibt oben.
   */
  function renderSecMark(i: number) {
    const d = doc!;
    const x = d.team?.sections.find((y) => y.id === d.pages[i].sec);
    const k = x ? d.team!.sections.indexOf(x) : -1;
    const color = x ? (x.color ?? SEC_COLORS[k % SEC_COLORS.length]) : 'var(--fg-muted)';
    const locked = !mayEditPage(i) || !!x?.done;
    return (
      <>
        <div className={st.secTag} style={{ '--sec': color, transform: `scale(${1 / Math.max(z, 0.01)})`, transformOrigin: '0 100%' } as React.CSSProperties}>
          {x ? x.title : 'Redaktion'}
          {x?.done ? ' · fertig ✓' : ''}
        </div>
        {locked && <div className={st.secLock} style={{ '--sec': color } as React.CSSProperties} title={x?.done ? 'Abschnitt fertig gemeldet' : 'Seite einer anderen Gruppe: nur ansehen'} />}
      </>
    );
  }
  function renderTeamBar() {
    const d = doc!;
    const t = d.team!;
    const done = t.sections.filter((x) => x.done).length;
    if (team?.role === 'group') {
      return (
        <div className={st.teamBar}>
          {t.sections
            .filter((x) => team.sections.includes(x.id))
            .map((x) => {
              const pis = d.pages.map((p, k) => (p.sec === x.id ? k + 1 : 0)).filter(Boolean);
              const over = Object.values(d.stories).some((s) => flow?.over[s.id] && s.frames.some((f) => d.pages[pageOfFrame(d, f)]?.sec === x.id));
              return (
                <span key={x.id} style={{ display: 'contents', ['--sec' as string]: x.color }}>
                  <b>{x.title}</b>
                  <span>
                    {pis.length} Seiten ({pis.length > 1 ? `S. ${pis[0]}–${pis[pis.length - 1]}` : `S. ${pis[0] ?? '–'}`})
                  </span>
                  {over && <span className={st.teamWarn}>Euer Text passt nicht in eure Seiten: kürzen oder die Redaktion um mehr Platz bitten.</span>}
                  <span style={{ flex: 1 }} />
                  <span>{x.done ? 'fertig gemeldet ✓ (gesperrt; öffnen kann die Redaktion)' : 'Fertig melden unter Redaktion'}</span>
                </span>
              );
            })}
        </div>
      );
    }
    return (
      <div className={st.teamBar}>
        <b>Redaktion</b>
        <span>
          {t.sections.length} Abschnitte, {done} fertig
        </span>
        {locks.length > 0 && <span>· gerade dabei: {[...new Set(locks.map((l) => l.name))].join(', ')}</span>}
        <span style={{ flex: 1 }} />
        <span>Einteilung, Notizen und Fertigmelden unter Redaktion</span>
      </div>
    );
  }
  function renderPanel() {
    const d = doc!;
    const ls = layersOf(d);
    const active = ls.some((l) => l.id === activeLayer) ? activeLayer : ls[ls.length - 1].id;
    const chartSel = sel.length === 1 && sel[0].type === 'chart' && sel[0].chart ? sel[0] : null;
    const fxSel = fxOpen && sel.length === 1 && sel[0].type === 'image' && sel[0].src ? sel[0] : null;
    const tabs: [SideTab, string, boolean?][] = [
      ['brush', 'Pinsel'],
      ['tool', 'Werkzeug'],
      ['color', 'Farbe'],
      ['layers', 'Ebenen'],
      ...(chartSel ? ([['chart', 'Diagramm', true]] as [SideTab, string, boolean][]) : []),
      ...(fxSel ? ([['fx', 'Bild', true]] as [SideTab, string, boolean][]) : []),
      ...(gridOpen ? ([['grid', 'Raster', true]] as [SideTab, string, boolean][]) : []),
      ...(typeOpen ? ([['type', 'Typografie', true]] as [SideTab, string, boolean][]) : []),
      ...(selModeOf(tool) ? ([['sel', 'Bereich', true]] as [SideTab, string, boolean][]) : []),
      ...(tool === 'clone' ? ([['clone', 'Stempel', true]] as [SideTab, string, boolean][]) : []),
    ];
    const tab = tabs.some((t) => t[0] === sideTab) ? sideTab : 'layers';
    const drawColor = col(drawStyle.stroke, d.palette) ?? '#000';
    return (
      <div className={st.panel}>
        <div className={st.panelHead}>
          <button onClick={() => setViewRaw((v) => ({ ...v, panel: v.panel === 'left' ? 'right' : 'left' }))} title={view.panel === 'left' ? 'Leiste nach rechts' : 'Leiste nach links'}>
            {view.panel === 'left' ? '⇥ rechts' : '⇤ links'}
          </button>
          <button onClick={() => setViewRaw((v) => ({ ...v, nav: !v.nav }))} className={view.nav ? st.panelOn : ''} title="Navigator ein- oder ausblenden">
            Navigator
          </button>
          <span style={{ flex: 1 }} />
          <button onClick={() => setViewRaw((v) => ({ ...v, panel: 'off' }))} title="Leiste schließen (Ansicht → Ebenen)">
            ×
          </button>
        </div>
        {view.nav && mode !== 'sheets' && <Navigator docked d={d} flow={flow} canvas={canvas} pageEls={pageEls} cur={cur} zoom={z} setZoom={edit!.setZoom} fit={() => fit('page')} onClose={() => setViewRaw((v) => ({ ...v, nav: false }))} />}
        <SideTabs
          id="layout-leiste"
          label="Seitenleiste"
          tabs={tabs.map(([k, label, ctx]) => ({ k, label, ctx, icon: SIDE_ICON[k] }))}
          active={tab}
          onPick={(k) => setSideTab(k as SideTab)}
          cls={{ bar: st.sideTabs, tab: '', on: st.sideTabOn, ctx: st.sideTabCtx }}
        />
        <div className={st.sideBody}>
          {tab === 'brush' && <BrushPanel ds={drawStyle} setDs={(q) => setDrawStyleRaw((x) => ({ ...x, ...q }))} color={drawColor} onPick={() => setTool('pencil')} />}
          {tab === 'tool' && <ToolPanel ds={drawStyle} setDs={(q) => setDrawStyleRaw((x) => ({ ...x, ...q }))} color={drawColor} />}
          {tab === 'color' && renderColorTab()}
          {tab === 'sel' && (
            <SelectPanel
              tool={tool}
              ds={drawStyle}
              setDs={(q) => setDrawStyleRaw((x) => ({ ...x, ...q }))}
              setTool={(t) => (setTool(t), setPenPts(null))}
              region={region ? { where: region.fid ? frameName(find(region.fid)?.f ?? ({ type: 'image' } as Frame))[1] : region.layer ? `Ebene „${layersOf(d).find((l) => l.id === region.layer)?.name ?? ''}“` : 'alle Ebenen' } : null}
              cmd={regionCmd}
            />
          )}
          {tab === 'clone' && <ClonePanel ds={drawStyle} setDs={(q) => setDrawStyleRaw((x) => ({ ...x, ...q }))} hasSource={!!cloneSrc} armed={cloneArm} arm={() => setCloneArm(true)} />}
          {tab === 'type' && <TypePanel ed={edit!} onClose={() => setTypeOpen(false)} />}
          {tab === 'grid' && <GridPanel doc={d} cur={cur} change={change} onClose={() => setGridOpen(false)} />}
          {tab === 'chart' && chartSel && (
            <ChartPanel c={chartSel.chart!} set={(q) => { const fid = chartSel.id; change((dd) => mapFrames(dd, (x) => (x.id === fid && x.chart ? { ...x, chart: { ...x.chart, ...q } } : x)), true); }} />
          )}
          {tab === 'fx' && fxSel && (
            <ImageFxPanel
              f={fxSel}
              set={(q) => {
                const fid = fxSel.id;
                change((dd) => mapFrames(dd, (x) => (x.id === fid ? { ...x, fx: { ...(x.fx ?? { mode: 'none' }), ...q } } : x)), true);
              }}
              onVectorize={(keep) => vectorize(fxSel.id, keep)}
              onClose={() => setFxOpen(false)}
            />
          )}
          {tab === 'layers' && (
            <LayersPanel
              d={d}
              cur={cur}
              sel={selIds}
              active={active}
              setActive={setActiveLayer}
              change={(fn) => change(fn)}
              select={(pi, fid, add) => (setCur(pi), setSel((s) => (add ? (s.includes(fid) ? s.filter((x) => x !== fid) : [...s, fid]) : [fid])))}
              selectMany={(pi, ids, add) => (setCur(pi), setSel((s) => (add ? [...new Set([...s, ...ids])] : ids)))}
              exportGroup={(ids) => void exportSvg(false, ids)}
              frameName={frameName}
            />
          )}
        </div>
      </div>
    );
  }

  /** Reiter „Farbe“: Zeichenfarbe oder Füllung/Kontur der Auswahl, mit Farbrad, Pipette und Verläufen */
  function renderColorTab() {
    const d = doc!;
    const scheme = PAL_KEYS.map((k) => ({ key: k, css: d.palette[k], label: PAL_LABEL[k] }));
    const shapes = sel;
    // Pinselstriche und offene Linien haben nur eine Strichfarbe (Jo, 1. Januar 2027: Farbe soll den gewählten Strich färben)
    const onlyStrokes = shapes.length > 0 && shapes.every((f) => f.type === 'shape' && (!!f.brush || !!f.dots || (f.shape === 'path' && !f.closed)));
    const targets: [ColorTarget, string][] = [['draw', 'Zeichnen'], ...(onlyStrokes ? ([['stroke', 'Strich']] as [ColorTarget, string][]) : shapes.length ? ([['fill', 'Füllung'], ['stroke', 'Kontur']] as [ColorTarget, string][]) : [])];
    const t = targets.some((x) => x[0] === colorTarget) ? colorTarget : onlyStrokes ? 'stroke' : shapes.length ? 'fill' : 'draw';
    const value = t === 'draw' ? drawStyle.stroke : t === 'fill' ? shapes[0]?.fill : shapes[0]?.stroke;
    const set = (c: string | undefined) => {
      if (t === 'draw') setDrawStyleRaw((x) => ({ ...x, stroke: c ?? 'ink' }));
      else setFrames(t === 'fill' ? { fill: c } : { stroke: c });
    };
    const BASE = ['#000000', '#444444', '#888888', '#cccccc', '#ffffff', '#d62828', '#f77f00', '#fcbf49', '#2a9d8f', '#1d3557', '#0078bf', '#ff48b0', '#6a4c93', '#2d6a4f', '#8d6e63', '#e9dcc4'];
    return (
      <div>
        <div className={st.colorTarget}>
          {targets.map(([k, label]) => (
            <button key={k} className={t === k ? st.sideTabOn : ''} onClick={() => setColorTarget(k)}>
              {label}
            </button>
          ))}
        </div>
        <div className={st.layersHead}>
          <b>Farben des Schemas</b>
        </div>
        <div className={st.swatches}>
          {scheme.map((x) => (
            <button key={x.key} title={x.label} className={value === x.key ? st.swatchOn : ''} style={{ background: x.css }} onClick={() => set(x.key)} />
          ))}
          {t !== 'draw' && <button title="keine" className={!value ? st.swatchOn : ''} style={{ background: 'linear-gradient(45deg,#fff 45%,#e11d48 47%,#e11d48 53%,#fff 55%)' }} onClick={() => set(undefined)} />}
        </div>
        <div className={st.layersHead}>
          <b>Grundfarben</b>
        </div>
        <div className={st.swatches}>
          {BASE.map((c) => (
            <button key={c} title={c} className={value === c ? st.swatchOn : ''} style={{ background: c }} onClick={() => set(c)} />
          ))}
        </div>
        <div className={st.layersHead}>
          <b>{t === 'fill' ? 'Eigene Farbe oder Verlauf' : 'Eigene Farbe'}</b>
        </div>
        <ColorPanel value={value} onChange={set} scheme={scheme} gradient={t === 'fill'} />
      </div>
    );
  }

  /** Lineal für Tabstopps über der Spalte, in der geschrieben wird */
  function renderTabRuler(pi: number) {
    const f = doc!.pages[pi].frames.find((x) => x.id === editing!.fid);
    if (!f || f.rot) return null;
    const b = boxesOf(f)[editing!.col];
    if (!b) return null;
    const k = MM * z;
    const stops = tabStops ?? [];
    const last = stops.length ? stops[stops.length - 1].mm : 0;
    const ticks: React.ReactNode[] = [];
    for (let mm = 0; mm <= b.w + 0.01; mm += 5) {
      const cm = Math.abs(mm % 10) < 0.01;
      ticks.push(<span key={'t' + mm} className={st.tabTick} style={{ left: mm * k, height: cm ? 6 : 3 }} />);
      if (cm && mm > 0 && k * 10 > 18) ticks.push(<span key={'n' + mm} className={st.tabNum} style={{ left: mm * k }}>{mm / 10}</span>);
    }
    for (let mm = (Math.floor(last / TAB_DEFAULT) + 1) * TAB_DEFAULT; mm < b.w; mm += TAB_DEFAULT) ticks.push(<span key={'d' + mm} className={st.tabDef} style={{ left: mm * k }} />);
    const toMm = (e: React.PointerEvent | PointerEvent, el: HTMLElement) => Math.max(0, Math.min(b.w, Math.round(((e.clientX - el.getBoundingClientRect().left) / k) * 2) / 2));
    const TYPES: TabStop['t'][] = ['l', 'c', 'r'];
    const NAME = { l: 'linksbündig', c: 'zentriert', r: 'rechtsbündig' };
    return (
      <div
        className={st.tabRuler}
        style={{ left: (f.x + b.x) * k, top: (f.y + b.y) * k - 18, width: b.w * k }}
        title="Klick setzt einen Tabstopp für den Absatz. Stopp anklicken: links, zentriert, rechts. Ziehen verschiebt, nach unten ziehen entfernt."
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.preventDefault();
          const el = e.currentTarget;
          const mm = toMm(e, el);
          changeTabs((t) => [...t.filter((x) => Math.abs(x.mm - mm) > 0.4), { mm, t: 'l' }]);
        }}
      >
        {ticks}
        {stops.map((t, idx) => (
          <span
            key={idx}
            className={st.tabStop}
            style={{ left: t.mm * k, marginLeft: t.t === 'l' ? -3 : t.t === 'r' ? -8 : -5.5 }}
            title={`Tabstopp ${NAME[t.t]} bei ${String(t.mm).replace('.', ',')} mm`}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              const ruler = e.currentTarget.parentElement as HTMLElement;
              const y0 = e.clientY;
              const x0 = e.clientX;
              let moved = false;
              const mv = (ev: PointerEvent) => {
                if (Math.abs(ev.clientX - x0) > 3) moved = true;
                if (!moved) return;
                const mm = toMm(ev, ruler);
                changeTabs((all) => all.map((x, j) => (j === idx ? { ...x, mm } : x)));
              };
              const up = (ev: PointerEvent) => {
                removeEventListener('pointermove', mv);
                removeEventListener('pointerup', up);
                if (ev.clientY - y0 > 14) return changeTabs((all) => all.filter((_, j) => j !== idx));
                if (!moved) changeTabs((all) => all.map((x, j) => (j === idx ? { ...x, t: TYPES[(TYPES.indexOf(x.t) + 1) % 3] } : x)));
              };
              addEventListener('pointermove', mv);
              addEventListener('pointerup', up);
            }}
          >
            <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden>
              {t.t === 'l' && <path d="M3 1v8h7" fill="none" stroke="currentColor" strokeWidth="2" />}
              {t.t === 'r' && <path d="M8 1v8H1" fill="none" stroke="currentColor" strokeWidth="2" />}
              {t.t === 'c' && <path d="M5.5 1v8M1 9h9" fill="none" stroke="currentColor" strokeWidth="2" />}
            </svg>
          </span>
        ))}
      </div>
    );
  }

  /** eine Seite auf der Arbeitsfläche (Funktion, keine Komponente: das bearbeitete Feld darf nicht neu entstehen) */
  function renderPage(i: number) {
    const d = doc!;
    const p = d.pages[i];
    const W = d.w * MM * z;
    const H = d.h * MM * z;
    const hs = 9 / (MM * z);
    const lw = 1 / (MM * z);
    const frameEdit: FrameEdit | null = editing
      ? {
          fid: editing.fid,
          col: editing.col,
          html: editing.html,
          onInput: onEditInput,
          ref: (el) => {
            editEl.current = el;
          },
        }
      : null;
    const selHere = sel.filter((f) => p.frames.includes(f));
    /** rechte Seite einer Doppelseite: liegt ohne Lineal direkt an der linken */
    const second = facing && i > 0 && i % 2 === 0 && i - 1 >= 1;
    const gutter = facing && d.facing ? gutterOf(i) : null;
    const ports = showUi ? p.frames.filter((f) => f.type === 'text' && f.story && d.stories[f.story]) : [];
    const sColors = storyColors(d);
    return (
      <div key={p.id} className={st.pageWrap} style={second ? { paddingLeft: 0 } : undefined}>
        {view.rulers && showUi && (
          <>
            <div className={st.rulerH} style={second ? { left: 0 } : undefined} onPointerDown={(e) => onRulerDown(e, i, 'h')} title="Ziehen: waagerechte Hilfslinie">
              <Ruler len={d.w} z={z} axis="h" />
            </div>
            {!second && (
              <div className={st.rulerV} onPointerDown={(e) => onRulerDown(e, i, 'v')} title="Ziehen: senkrechte Hilfslinie">
                <Ruler len={d.h} z={z} axis="v" />
              </div>
            )}
          </>
        )}
        <div
          className={st.pageBox}
          style={{ width: W, height: H, cursor: linkFrom ? 'copy' : tool === 'select' ? (pan ? 'move' : 'default') : tool === 'text' ? 'text' : tool === 'clone' ? cloneCursor((drawStyle.cloneW ?? 8) * MM * z) : 'crosshair' }}
          ref={(el) => {
            if (el) pageEls.current.set(i, el);
            else pageEls.current.delete(i);
          }}
          onPointerDown={(e) => onPageDown(e, i)}
          onContextMenu={(e) => (tool === 'clone' ? e.preventDefault() : openCtx(e))}
          onDoubleClick={onPageDbl}
          onPaste={(e) => {
            if (!editing || !(e.target as HTMLElement).closest('.ly-box[contenteditable="true"]')) return;
            // Text von außen fragt der Wächter nach der Quelle; sonst nur reiner Text
            if (deferToSource(e.nativeEvent)) return;
            const text = e.clipboardData.getData('text/plain');
            if (!text) return;
            e.preventDefault();
            document.execCommand('insertText', false, text);
          }}
        >
          {editing && tabStops && renderTabRuler(i)}
          <div className={st.pageScale} style={{ transform: `scale(${z})`, width: `${d.w}mm`, height: `${d.h}mm` }}>
            <div
              className="ly-page"
              style={{
                width: `${d.w}mm`,
                height: `${d.h}mm`,
                ['--ly-paper' as string]: paperOf(i),
                // Doppelseite als Einheit (Jo, 26. Dezember 2026): jede Seite zeigt auch, was von der Nachbarseite über den
                // Bund ragt, nach Ebenen mit den eigenen Rahmen sortiert (lib/layout.ts spreadFrames)
                // in der Ansicht Doppelseiten auch ohne Doppelseiten-Dokument (Jo, 27. Dezember 2026: Bilder rutschten unter die linke Seite)
                ...(facing && i > 0 ? { background: 'transparent' } : {}),
              }}
            >
              {spreadFrames(facing ? { ...d, facing: true } : d, i).map(({ f, own, page }) => (
                <FrameView key={(own ? '' : 'o') + f.id} f={f} d={d} flow={flow} page={own ? i : page} edit={own && editing?.fid === f.id ? frameEdit : null} />
              ))}
            </div>
            {d.team && renderSecMark(i)}
            {team?.role && renderNotes(i)}
            {showUi && d.grid.show && <GridOverlay d={d} i={i} />}
            {showUi && <GuidesOverlay d={d} snaps={snaps?.pi === i ? snaps : null} />}
            {showUi && (
              <div className="ly-ui">
                {/* Rahmenkanten */}
                {view.edges &&
                  stackFrames(d, p.frames).map((f) =>
                    f.hidden || f.type === 'shape' ? null : (
                      <div key={'e' + f.id} style={{ position: 'absolute', left: `${f.x}mm`, top: `${f.y}mm`, width: `${f.w}mm`, height: `${f.h}mm`, transform: f.rot ? `rotate(${f.rot}deg)` : undefined, outline: `${lw}mm solid rgba(7,117,104,0.35)` }} />
                    ),
                  )}
                {/* Bund der Doppelseite (Wunsch Jo, 22. Dezember 2026): wo linke und rechte Seite auf verschiedenen Bögen liegen,
                    verschluckt der Bund Inhalt; in der Heftmitte liegen beide auf einem Bogen: goldene Falte */}
                {gutter && (
                  <div
                    title={gutter.center ? 'Heftmitte: beide Seiten liegen auf demselben Bogen, Inhalt darf über die Falte laufen' : `Bund: hier liegen die Seiten auf verschiedenen Bögen. Etwa ${de1(gutter.loss)} mm verschwinden in der Heftung; was über den Bund läuft, wird getrennt und kann versetzt sein.`}
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      ...(gutter.left ? { right: 0 } : { left: 0 }),
                      width: gutter.center ? `${Math.max(lw * 2.5, 0.6)}mm` : `${gutter.loss}mm`,
                      background: gutter.center ? 'linear-gradient(to bottom, #f6d365, #d4a017, #f6d365)' : `repeating-linear-gradient(${gutter.left ? 45 : -45}deg, rgba(225,29,72,0.16) 0 ${lw * 4}mm, rgba(225,29,72,0.05) ${lw * 4}mm ${lw * 8}mm)`,
                      boxShadow: gutter.center ? '0 0 2mm rgba(212,160,23,0.7)' : undefined,
                      pointerEvents: 'auto',
                    }}
                  />
                )}
                {gutter &&
                  !gutter.center &&
                  p.frames
                    .filter((f) => !f.hidden && (gutter.left ? f.x + f.w > d.w - gutter.loss : f.x < gutter.loss))
                    .map((f) => <div key={'g' + f.id} title="Dieser Rahmen reicht in den Bund und wird dort wahrscheinlich verschluckt" style={{ position: 'absolute', left: `${f.x}mm`, top: `${f.y}mm`, width: `${f.w}mm`, height: `${f.h}mm`, transform: f.rot ? `rotate(${f.rot}deg)` : undefined, outline: `${lw * 1.5}mm dashed #e11d48` }} />)}
                {/* Hilfslinien zum Greifen */}
                {tool === 'select' &&
                  d.guides.v.map((x, k) => <div key={'gv' + k} onPointerDown={(e) => onGuideDown(e, i, 'v', k)} style={{ position: 'absolute', left: `${x - 3 * lw}mm`, top: 0, width: `${6 * lw}mm`, height: '100%', cursor: 'ew-resize', pointerEvents: 'auto' }} />)}
                {tool === 'select' &&
                  d.guides.h.map((y, k) => <div key={'gh' + k} onPointerDown={(e) => onGuideDown(e, i, 'h', k)} style={{ position: 'absolute', top: `${y - 3 * lw}mm`, left: 0, height: `${6 * lw}mm`, width: '100%', cursor: 'ns-resize', pointerEvents: 'auto' }} />)}
                {/* Auswahl mit Griffen */}
                {selHere.filter((f) => f.id !== nodeEd?.fid).map((f) => (
                  <div key={'s' + f.id} style={{ position: 'absolute', left: `${f.x}mm`, top: `${f.y}mm`, width: `${f.w}mm`, height: `${f.h}mm`, transform: f.rot ? `rotate(${f.rot}deg)` : undefined, outline: `${1.5 * lw}mm solid ${f.locked ? '#999' : '#077568'}` }}>
                    {!f.locked &&
                      selHere.length === 1 &&
                      !editing &&
                      [
                        [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0],
                      ].map(([hx, hy]) => (
                        <div
                          key={`${hx},${hy}`}
                          data-h={`${hx},${hy}`}
                          data-fid={f.id}
                          style={{ position: 'absolute', left: `calc(${((hx + 1) / 2) * 100}% - ${hs / 2}mm)`, top: `calc(${((hy + 1) / 2) * 100}% - ${hs / 2}mm)`, width: `${hs}mm`, height: `${hs}mm`, background: '#fff', border: `${lw * 1.5}mm solid #077568`, borderRadius: `${lw * 2}mm`, pointerEvents: 'auto', cursor: hx && hy ? (hx === hy ? 'nwse-resize' : 'nesw-resize') : hx ? 'ew-resize' : 'ns-resize' }}
                        />
                      ))}
                    {!f.locked && selHere.length === 1 && !editing && (
                      <div data-h="rot" data-fid={f.id} title="Drehen (Umschalt: in 15°-Schritten)" style={{ position: 'absolute', left: `calc(50% - ${hs / 2}mm)`, top: `${-hs * 3}mm`, width: `${hs}mm`, height: `${hs}mm`, borderRadius: '50%', background: '#077568', pointerEvents: 'auto', cursor: 'grab' }} />
                    )}
                  </div>
                ))}
                {/* Textfluss: Linien vom Ausgang (rechts unten) zum Eingang des nächsten Rahmens (links oben), je Fluss eine Farbe */}
                {ports.length > 0 && (
                  <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' }} viewBox={`0 0 ${d.w} ${d.h}`}>
                    {ports.map((f) => {
                      const s = d.stories[f.story!];
                      const n = s.frames.indexOf(f.id);
                      const g = n >= 0 && n < s.frames.length - 1 ? p.frames.find((x) => x.id === s.frames[n + 1]) : undefined;
                      if (!g || f.rot || g.rot) return null;
                      const c = sColors[s.id] ?? '#077568';
                      const on = selIds.some((id) => s.frames.includes(id));
                      const [x1, y1, x2, y2] = [f.x + f.w, f.y + f.h, g.x, g.y];
                      const dx = Math.max(12, Math.abs(x2 - x1) * 0.4);
                      const a = 2.4 * hs * 0.4;
                      return (
                        <g key={'l' + f.id} opacity={on ? 0.95 : 0.55}>
                          <path d={`M${x1},${y1} C${x1 + dx},${y1 + dx * 0.6} ${x2 - dx},${y2 - dx * 0.6} ${x2},${y2}`} fill="none" stroke="#fff" strokeWidth={lw * (on ? 4.5 : 3.5)} strokeLinecap="round" />
                          <path d={`M${x1},${y1} C${x1 + dx},${y1 + dx * 0.6} ${x2 - dx},${y2 - dx * 0.6} ${x2},${y2}`} fill="none" stroke={c} strokeWidth={lw * (on ? 2.2 : 1.6)} strokeDasharray={`${lw * 5} ${lw * 3}`} strokeLinecap="round" />
                          <path d={`M${x2},${y2} l${-a},${-a * 0.25} l${a * 0.25},${-a * 0.75}z`} fill={c} />
                        </g>
                      );
                    })}
                  </svg>
                )}
                {/* Ein- und Ausgänge der Textrahmen: Nummer links oben, Ausgang rechts unten, Pfeil springt zum nächsten Rahmen */}
                {ports.map((f) => {
                  const s = d.stories[f.story!];
                  const n = s.frames.indexOf(f.id);
                  const last = n === s.frames.length - 1;
                  const over = last && flow?.over[s.id];
                  const show = over || selIds.includes(f.id) || linkFrom === f.id || s.frames.length > 1;
                  if (!show || f.rot) return null;
                  const ps = hs * 1.3;
                  const pp = 18 / (MM * z);
                  const c = sColors[s.id] ?? '#077568';
                  const nextId = last ? null : s.frames[n + 1];
                  const nextPi = nextId ? pageOfFrame(d, nextId) : -1;
                  const prevId = n > 0 ? s.frames[n - 1] : null;
                  const prevPi = prevId ? pageOfFrame(d, prevId) : -1;
                  const pill = { position: 'absolute' as const, height: `${pp}mm`, minWidth: `${pp}mm`, boxSizing: 'border-box' as const, padding: `0 ${lw * 5}mm`, borderRadius: `${pp / 2}mm`, fontSize: `${pp * 0.62}mm`, whiteSpace: 'nowrap' as const, margin: 0, lineHeight: 1, fontWeight: 700, fontFamily: 'Inter, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: `${lw * 2}mm`, pointerEvents: 'auto' as const, cursor: 'pointer', boxShadow: '0 0 0 0.6px #fff' };
                  return (
                    <div key={'p' + f.id}>
                      {s.frames.length > 1 && (
                        <button
                          type="button"
                          data-port="jump"
                          data-jump={prevId && prevPi >= 0 ? `${prevPi}:${prevId}` : ''}
                          title={prevId ? `Rahmen ${n + 1} von ${s.frames.length} in diesem Textfluss. Klick: zum Rahmen davor${prevPi !== i ? ` (Seite ${prevPi + 1})` : ''}` : `Anfang des Textflusses (${s.frames.length} Rahmen)`}
                          style={{ ...pill, left: `${f.x - pp / 2}mm`, top: `${f.y - pp / 2}mm`, background: c, color: '#fff', border: 0, cursor: prevId ? 'pointer' : 'default' }}
                        >
                          {prevId && prevPi !== i ? `◂ ${n + 1}` : n + 1}
                        </button>
                      )}
                      <div
                        data-h="out"
                        data-fid={f.id}
                        title={over ? 'Übersatz: Text passt nicht. Klicken, dann in einen anderen Textrahmen klicken oder einen neuen aufziehen.' : 'Text weiterführen: klicken, dann in einen anderen Textrahmen klicken oder einen neuen aufziehen'}
                        style={{ position: 'absolute', left: `${f.x + f.w - ps * 0.6}mm`, top: `${f.y + f.h - ps * 0.6}mm`, width: `${ps}mm`, height: `${ps}mm`, boxSizing: 'border-box', background: over ? '#e11d48' : '#fff', color: over ? '#fff' : c, border: `${lw * 1.5}mm solid ${over ? '#e11d48' : c}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: `${ps * 0.9}mm`, fontWeight: 700, lineHeight: 1, pointerEvents: 'auto', cursor: 'pointer', fontFamily: 'Inter, sans-serif', boxShadow: linkFrom === f.id ? `0 0 0 1mm ${c}66` : '0 0 0 0.6px rgba(0,0,0,0.25)' }}
                      >
                        {over ? '+' : last ? '' : '▸'}
                      </div>
                      {nextId && nextPi >= 0 && (
                        <button
                          type="button"
                          data-port="jump"
                          data-jump={`${nextPi}:${nextId}`}
                          title={`Zum nächsten Rahmen dieses Textflusses${nextPi !== i ? ` (Seite ${nextPi + 1})` : ''}`}
                          style={{ ...pill, left: `${f.x + f.w + ps * 0.6}mm`, top: `${f.y + f.h + ps * 0.4 - pp / 2}mm`, background: '#fff', color: c, border: `${lw * 1.5}mm solid ${c}` }}
                        >
                          {nextPi !== i ? `S. ${nextPi + 1} ➜` : '➜'}
                        </button>
                      )}
                    </div>
                  );
                })}
                {/* Auswahl einer Fläche: laufende Ameisen */}
                {(region?.pi === i || regionDraft?.pi === i) && (
                  <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' }} viewBox={`0 0 ${d.w} ${d.h}`}>
                    {[region?.pi === i ? ringsD(region.rings) : '', regionDraft?.pi === i ? ringsD([regionDraft.ring]) : ''].filter(Boolean).map((dd, k) => (
                      <g key={k}>
                        <path d={dd} fillRule="evenodd" fill={k ? 'none' : 'rgba(7,117,104,0.08)'} stroke="#fff" strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
                        <path className={st.ants} d={dd} fill="none" stroke="#111" strokeWidth={1.4} strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
                      </g>
                    ))}
                  </svg>
                )}
                {/* Klonstempel: Quelle als Fadenkreuz */}
                {tool === 'clone' && cloneSrc?.pi === i && (
                  <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' }} viewBox={`0 0 ${d.w} ${d.h}`}>
                    {(() => {
                      const [x, y] = cloneSrc.p, r = 3 / z;
                      return (
                        <g stroke="#fff" strokeWidth={3} vectorEffect="non-scaling-stroke">
                          <path d={`M${x - r},${y}H${x + r}M${x},${y - r}V${y + r}`} />
                          <path d={`M${x - r},${y}H${x + r}M${x},${y - r}V${y + r}`} stroke="#d62828" strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
                        </g>
                      );
                    })()}
                  </svg>
                )}
                {/* Vorschau beim Aufziehen und Zeichnen */}
                {ghost?.pi === i && ghost.kind === 'rect' && <div style={{ position: 'absolute', left: `${ghost.x}mm`, top: `${ghost.y}mm`, width: `${ghost.w}mm`, height: `${ghost.h}mm`, outline: `${lw * 1.5}mm dashed #077568`, background: 'rgba(7,117,104,0.06)' }} />}
                {ghost?.pi === i && ghost.kind === 'path' && ghost.pts && (
                  <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' }} viewBox={`0 0 ${d.w} ${d.h}`}>
                    {tool === 'eraser' ? (
                      <polyline points={ghost.pts.map((q) => q.join(',')).join(' ')} fill="none" stroke="rgba(225,29,72,0.35)" strokeWidth={drawStyle.eraseW ?? 4} strokeLinecap="round" strokeLinejoin="round" />
                    ) : tool === 'pencil' && ghost.dots ? (
                      <g fill={col(drawStyle.stroke, d.palette) ?? '#077568'} opacity={paramsOf(drawStyle.brush, drawStyle.bp).opacity}>
                        {Array.from({ length: ghost.dots.length / 3 }, (_, k) => (
                          <circle key={k} cx={ghost.dots![3 * k]} cy={ghost.dots![3 * k + 1]} r={ghost.dots![3 * k + 2]} />
                        ))}
                      </g>
                    ) : tool === 'pencil' && drawStyle.brush ? (
                      <path d={brushPath(paramsOf(drawStyle.brush, drawStyle.bp), drawStyle.sw, ghost.pts)} fill={col(drawStyle.stroke, d.palette) ?? '#077568'} opacity={Math.min(0.85, paramsOf(drawStyle.brush, drawStyle.bp).opacity)} />
                    ) : (
                      <polyline points={ghost.pts.map((q) => q.join(',')).join(' ')} fill="none" stroke="#077568" strokeWidth={Math.max(lw * 1.5, drawStyle.sw * 0.3528)} strokeLinecap="round" strokeLinejoin="round" />
                    )}
                  </svg>
                )}
                {penPts?.pi === i && (
                  <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' }} viewBox={`0 0 ${d.w} ${d.h}`}>
                    <path d={nodesD([...penPts.nodes, ...(penPts.hover ? [{ p: penPts.hover, i: penPts.hover, o: penPts.hover }] : [])], false)} fill="none" stroke="#077568" strokeWidth={lw * 1.5} />
                    {(() => {
                      const q = penPts.nodes[penPts.nodes.length - 1];
                      return q && !isCorner(q) ? <path d={`M${q.i[0]} ${q.i[1]} L${q.o[0]} ${q.o[1]}`} stroke="#077568" strokeWidth={lw} fill="none" /> : null;
                    })()}
                    {penPts.nodes.map((q, k) => (
                      <circle key={k} cx={q.p[0]} cy={q.p[1]} r={hs / 2.5} fill={k === 0 ? '#077568' : '#fff'} stroke="#077568" strokeWidth={lw} />
                    ))}
                  </svg>
                )}
                {nodeEd && p.frames.some((f) => f.id === nodeEd.fid) && renderNodes(p.frames.find((f) => f.id === nodeEd.fid)!, d, lw, hs)}
              </div>
            )}
          </div>
        </div>
        <div className={st.pageNo} style={second ? { left: 'auto', right: 0 } : undefined}>{i + 1}</div>
      </div>
    );
  }
}

/** Lineal in mm; Teilung nach Zoom */
function Ruler({ len, z, axis }: { len: number; z: number; axis: 'h' | 'v' }) {
  const px = len * MM * z;
  const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500];
  const major = steps.find((s) => s * MM * z >= 45) ?? 500;
  const minor = major / (String(major).startsWith('5') ? 5 : major >= 10 ? 10 : 2);
  const ticks: React.ReactNode[] = [];
  for (let v = 0, k = 0; v <= len + 0.001 && k < 3000; v += minor, k++) {
    const isMaj = Math.abs(v / major - Math.round(v / major)) < 1e-6;
    const half = !isMaj && Math.abs(v / (major / 2) - Math.round(v / (major / 2))) < 1e-6;
    const t = isMaj ? 9 : half ? 6 : 3.5;
    const at = v * MM * z;
    ticks.push(axis === 'h' ? <line key={k} x1={at} x2={at} y1={16 - t} y2={16} /> : <line key={k} y1={at} y2={at} x1={16 - t} x2={16} />);
    if (isMaj && v > 0) ticks.push(axis === 'h' ? <text key={'t' + k} x={at + 2} y={8}>{Math.round(v)}</text> : <text key={'t' + k} x={11} y={at - 2} transform={`rotate(-90 11 ${at - 2})`}>{Math.round(v)}</text>);
  }
  return (
    <svg width={axis === 'h' ? px : 16} height={axis === 'h' ? 16 : px} style={{ background: 'var(--bg-elev)', color: 'var(--fg-muted)' }}>
      <g stroke="currentColor" strokeWidth={0.6} fill="currentColor" fontSize={8} fontFamily="Inter, sans-serif">
        {ticks}
      </g>
    </svg>
  );
}

/** Druckbögen als Ansicht auf der Arbeitsfläche (nur ansehen) */
function SheetsView({ d, flow }: { d: LayoutDoc; flow: FlowOut | null }) {
  const list = sheets(d);
  const box = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState({ w: 800, h: 600 });
  useLayoutEffect(() => {
    const el = box.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // ganzer Bogen auf der Arbeitsfläche, höchstens Originalgröße
  const widest = Math.max(...list.map((s) => s.w), 1);
  const tallest = Math.max(...list.map((s) => s.h), 1);
  const k = Math.max(0.1, Math.min(1, (avail.w - 120) / (widest * MM), (avail.h - 110) / (tallest * MM)));
  return (
    <div className={st.sheetView} ref={box}>
      {list.map((s, n) => (
        <figure key={n} className={st.sheetFig}>
          <div style={{ width: s.w * MM * k, height: s.h * MM * k }}>
            <div style={{ transform: `scale(${k})`, transformOrigin: '0 0' }}>
              <SheetBody d={d} s={s} flow={flow} screen />
            </div>
          </div>
          <figcaption>
            {d.print.order === 'booklet' ? `Bogen ${Math.floor(n / 2) + 1} · ${n % 2 ? 'Rückseite' : 'Vorderseite'}` : `Bogen ${n + 1} von ${list.length}`}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

function SheetBody({ d, s, flow, screen }: { d: LayoutDoc; s: ReturnType<typeof sheets>[number]; flow: FlowOut | null; screen?: boolean }) {
  return (
    <div className={`${st.sheet} ${screen ? st.sheetScreen : ''}`} style={{ width: `${s.w}mm`, height: `${s.h}mm` }}>
      {s.cells.map((c, j) => {
        const k2 = c.clip ? 1 : Math.min(c.w / d.w, c.h / d.h);
        const ox = c.clip ? -c.clip.x : (c.w - d.w * k2) / 2;
        const oy = c.clip ? -c.clip.y : (c.h - d.h * k2) / 2;
        return (
          <div key={j} className={st.cell} style={{ left: `${c.x}mm`, top: `${c.y}mm`, width: `${c.w}mm`, height: `${c.h}mm`, transform: c.rot ? 'rotate(180deg)' : undefined }}>
            <div style={{ position: 'absolute', left: `${ox}mm`, top: `${oy}mm`, transform: k2 !== 1 ? `scale(${k2})` : undefined, transformOrigin: '0 0' }}>
              <PlainPage d={d} i={c.page} flow={flow} />
            </div>
            {screen && <span className={st.cellNo}>{c.page + 1}</span>}
          </div>
        );
      })}
      {s.cells.map((c, j) => c.label && <div key={'l' + j} className={st.tileLabel} style={{ left: `${c.x}mm`, top: `${c.y + c.h + 1.5}mm` }}>{c.label}</div>)}
      {s.cuts?.map((c, j) => (c.y1 === c.y2 ? <div key={'c' + j} className={st.cutLine} style={{ left: `${c.x1}mm`, top: `${c.y1}mm`, width: `${c.x2 - c.x1}mm` }} /> : <div key={'c' + j} className={st.cutLineV} style={{ left: `${c.x1}mm`, top: `${c.y1}mm`, height: `${c.y2 - c.y1}mm` }} />))}
    </div>
  );
}

/** Druckbögen (nur im Druck sichtbar) */
function PrintSheets({ d, flow }: { d: LayoutDoc; flow: FlowOut | null }) {
  const list = sheets(d);
  const w = list[0]?.w ?? d.w, h = list[0]?.h ?? d.h;
  return createPortal(
    <div className={`${st.print} ${st.host}`}>
      <style>{`@page { size: ${w}mm ${h}mm; margin: 0 }`}</style>
      {list.map((s, k) => (
        <SheetBody key={k} d={d} s={s} flow={flow} />
      ))}
    </div>,
    document.body,
  );
}

/** Text ohne Auszeichnung, für Gliederung und Elemente */
function plain(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Symbole der Seitenleisten-Reiter (für „Symbole statt Wörter“) */
const SIDE_ICON: Record<string, string> = {
  brush: SIDE_BRUSH.brush ?? Object.values(SIDE_BRUSH)[0],
  tool: 'transformdialog',
  color: 'colorsettings',
  layers: '<svg viewBox="0 0 24 24"><path d="M12 4 3 8.5l9 4.5 9-4.5z" fill="#1e8bcd" stroke="#0b5d8f" stroke-linejoin="round"/><path d="m3 12 9 4.5 9-4.5M3 15.5 12 20l9-4.5" fill="none" stroke="#3a3a38" stroke-linejoin="round"/></svg>',
  chart: 'insertobjectchart',
  fx: 'graphicdialog',
  grid: 'gridvisible',
  type: 'fontdialog',
  sel: SEL_ICON.rect,
  clone: SEL_ICON.clone,
};

/** Kreis in Größe der Stempelspitze als Mauszeiger (höchstens 120 Bildpunkte) */
function cloneCursor(px: number): string {
  const d = Math.max(6, Math.min(120, Math.round(px))), r = d / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${d + 2}" height="${d + 2}"><circle cx="${r + 1}" cy="${r + 1}" r="${r}" fill="none" stroke="#fff" stroke-width="2"/><circle cx="${r + 1}" cy="${r + 1}" r="${r}" fill="none" stroke="#111"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${Math.round(r + 1)} ${Math.round(r + 1)}, crosshair`;
}

/** angewendete Filter und Regler eines Bilds in Worten (für das Kontextmenü) */
function fxList(fx: ImgFx | undefined): string[] {
  if (!fx) return [];
  const out: string[] = [];
  if (fx.mode !== 'none') out.push(FX_LABEL[fx.mode][0]);
  const n = (v: number | undefined, label: string) => v && out.push(`${label} ${v > 0 ? '+' : ''}${v}`);
  n(fx.bright, 'Helligkeit');
  n(fx.contrast, 'Kontrast');
  n(fx.grad, 'Gradation');
  n(fx.flat, 'Schatten ausgleichen');
  n(fx.ramp, 'Helligkeitsverlauf');
  n(fx.blur, 'Weichzeichnen');
  n(fx.sharp, 'Schärfen');
  if (fx.dabs?.length) out.push('Abwedeln/Nachbelichten');
  if (fx.invert) out.push('Umgekehrt');
  return out;
}
