/**
 * Einsetzen von außen prüfen und protokollieren (Konzept 8d.3; Wunsch Jo, 20. November 2026), für Karten-Editor und
 * Notizen:
 * - Text aus dem Projekt (Herkunftsmarke, lib/clip.ts) ist immer erlaubt; die Herkunft lässt sich als Zuschreibung anfügen.
 * - Text von außen wird standardmäßig bei jedem Einsetzen protokolliert (rules.logAll), sonst erst ab der Grenze.
 * - Die Grenze (rules.threshold) zählt je Ziel (Karte, Notiz) alles zusammen, was die Person schon von außen
 *   eingesetzt hat; so lässt sie sich nicht absatzweise umgehen. Darüber wird je nach Einstellung erlaubt, nach der
 *   Herkunft gefragt oder abgewiesen.
 * - Ohne Ziel (neue Notiz, noch nicht gespeichert) sammeln sich die Einträge und gehen mit flush(ziel) hinaus.
 * - Seit 9. Dezember 2026 (Wunsch Jo): Text von außen geht nur mit Quellenangabe hinein. Die Frage stellt der Wächter
 *   aller Projektseiten (lib/sourcePaste.ts); dieser Haken hängt Ziel und Ort an das Ereignis und protokolliert, sobald
 *   die Quelle feststeht (lastSource). Text aus dem Projekt mit Quelle bekommt beim neuen Ziel einen Eintrag „carry“.
 */
import { useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { get, post } from './api';
import { clipOrigin, type ClipMark, type ClipSource } from './clip';
import { PASTE_ANSWERS, type PasteRules } from './pasteRules';
import { GUARD_KEY, isTrivial, sourceWatchOn, type GuardHook } from './sourcePaste';

export type PasteAnswerKey = (typeof PASTE_ANSWERS)[number]['key'];

interface Pending {
  text: string;
  answer: PasteAnswerKey | null;
  note: string;
  carried?: boolean;
}

export interface PasteGuard {
  onPaste: (ev: ClipboardEvent<HTMLElement>) => void;
  origin: ClipMark | null;
  setOrigin: (o: ClipMark | null) => void;
  warn: string;
  setWarn: (w: string) => void;
  /** Hinweis bzw. Frage nach der Herkunft; open = Frage aufgeklappt */
  ask: { open: boolean; over: boolean } | null;
  setAsk: (a: { open: boolean; over: boolean } | null) => void;
  answer: PasteAnswerKey;
  setAnswer: (a: PasteAnswerKey) => void;
  note: string;
  setNote: (n: string) => void;
  /** Antwort auf die Frage speichern (für alle offenen Einträge dieser Bearbeitung) */
  answerPaste: () => Promise<void>;
  /** gesammelte Einträge einer neuen Notiz mit ihrem Ziel senden */
  flush: (target: string) => void;
  /** wurde in dieser Bearbeitung etwas von außen eingesetzt? */
  pastedOutside: boolean;
  /** zuletzt angegebene oder mitgebrachte Quelle (Notizen tragen sie als Fundstelle ein) */
  lastSource: (ClipSource & { n: number }) | null;
}

/**
 * alwaysAsk (Notizen, Wunsch Jo 7. Dezember 2026): bei jedem eingefügten Text von außen ab etwa einem Satz sofort fragen,
 * woher er stammt, nicht erst über der Grenze.
 */
export function usePasteGuard(rules: PasteRules | null, target: string | null, place: () => string, alwaysAsk = false): PasteGuard {
  const [origin, setOrigin] = useState<ClipMark | null>(null);
  const [warn, setWarn] = useState('');
  const [ask, setAsk] = useState<{ open: boolean; over: boolean } | null>(null);
  const [answer, setAnswer] = useState<PasteAnswerKey>('quote');
  const [note, setNote] = useState('');
  const [pastedOutside, setPastedOutside] = useState(false);
  const [lastSource, setLastSource] = useState<(ClipSource & { n: number }) | null>(null);
  // schon von außen eingesetzt (Server) plus was in dieser Bearbeitung dazukam
  const total = useRef(0);
  const ids = useRef<number[]>([]);
  const pending = useRef<Pending[]>([]);

  const projectId = rules?.projectId;
  useEffect(() => {
    total.current = 0;
    if (!projectId || !target) return;
    let live = true;
    get<{ total: number }>(`/api/projects/${projectId}/einfuegen/summe?ziel=${encodeURIComponent(target)}`).then(
      (r) => live && (total.current = Math.max(total.current, r.total)),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [projectId, target]);

  function send(text: string, tgt: string, a: PasteAnswerKey | null = null, n = '', carried = false) {
    if (!rules) return;
    post<{ id: number; total: number }>(`/api/projects/${rules.projectId}/einfuegen`, { scope: rules.scope, place: place().slice(0, 300), text, target: tgt, answer: a, note: n, carried }).then(
      (r) => {
        if (!a) ids.current.push(r.id);
        total.current = Math.max(total.current, r.total);
      },
      () => {},
    );
  }

  function onPaste(ev: ClipboardEvent<HTMLElement>) {
    if (!rules) return;
    const pasted = ev.clipboardData.getData('text/plain');
    if (!pasted.trim()) return;
    const from = clipOrigin(ev.clipboardData, rules.projectId, pasted);
    setWarn('');
    const hook = (h: GuardHook) => Object.assign(ev.nativeEvent, { [GUARD_KEY]: h });
    if (from) {
      setOrigin(from);
      if (from.source)
        hook({
          place: place(),
          target: target ?? '',
          sourced: (text, src) => {
            setLastSource((cur) => ({ ...src, n: (cur?.n ?? 0) + 1 }));
            if (target) send(text, target, src.answer, src.note, true);
            else pending.current.push({ text, answer: src.answer, note: src.note, carried: true });
          },
        });
      return;
    }
    const chars = [...pasted].length;
    const sum = total.current + chars;
    const over = sum >= rules.threshold;
    if (over && rules.outside === 'limit') {
      ev.preventDefault();
      const left = Math.max(0, rules.threshold - 1 - total.current);
      setWarn(
        total.current > 0
          ? `Von außen lassen sich hier insgesamt höchstens ${rules.threshold - 1} Zeichen einsetzen, ${left ? `noch ${left}` : 'es ist nichts mehr frei'}. Schreib den Gedanken in eigenen Worten oder zitiere eine kurze Stelle mit Quelle.`
          : `Von außen lassen sich hier höchstens ${rules.threshold - 1} Zeichen einsetzen. Schreib den Gedanken in eigenen Worten oder zitiere eine kurze Stelle mit Quelle.`,
      );
      return;
    }
    if (sourceWatchOn()) {
      // die Frage nach der Quelle stellt der Wächter; protokolliert wird, wenn sie feststeht
      if (isTrivial(pasted)) return;
      hook({
        place: place(),
        target: target ?? '',
        sourced: (text, src) => {
          setPastedOutside(true);
          setLastSource((cur) => ({ ...src, n: (cur?.n ?? 0) + 1 }));
          total.current += [...text].length;
          if (target) send(text, target, src.answer, src.note);
          else pending.current.push({ text, answer: src.answer, note: src.note });
        },
      });
      return;
    }
    const insist = alwaysAsk && chars >= 30;
    if (!over && !rules.logAll && !insist) return;
    setPastedOutside(true);
    if (over || rules.logAll) {
      total.current = sum;
      if (target) send(pasted, target);
      else pending.current.push({ text: pasted, answer: null, note: '' });
    }
    setAsk((cur) => ({ open: cur?.open || insist || (over && rules.outside === 'ask'), over: !!cur?.over || over }));
    if (!ask) {
      setAnswer('quote');
      setNote('');
    }
  }

  async function answerPaste() {
    if (!rules) return;
    const n = note.trim();
    for (const p of pending.current) if (!p.answer) Object.assign(p, { answer, note: n });
    const open = ids.current.splice(0);
    await Promise.all(open.map((id) => post(`/api/projects/${rules.projectId}/einfuegen/${id}`, { answer, note: n }).catch(() => {})));
    setAsk(null);
  }

  function flush(tgt: string) {
    for (const p of pending.current.splice(0)) send(p.text, tgt, p.answer, p.note, !!p.carried);
  }

  return { onPaste, origin, setOrigin, warn, setWarn, ask, setAsk, answer, setAnswer, note, setNote, answerPaste, flush, pastedOutside, lastSource };
}
