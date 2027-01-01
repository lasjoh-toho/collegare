'use client';
/**
 * Audioeditor (Wunsch Jo, 7./8. Dezember 2026): mehrere Spuren, aufnehmen, Sounds importieren (jede Datei als eigene
 * Spur), Spuren verschieben, stumm/solo/Lautstärke, in der Wellenform markieren, schneiden, kürzen, Stille, Blenden,
 * Lautstärke, Normalisieren. Abgespielt und gespeichert wird die Mischung aller Spuren. Menüband wie in den anderen
 * Editoren, alles auch mit der Tastatur (Leertaste spielt, Pfeile bewegen, Umschalt markiert, Entf löscht, Strg+Z,
 * Pfeil hoch/runter wechselt die Spur). Gebraucht als eigene Seite (Material „Ton“) und als Fenster in der Übung.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as A from '@/lib/audio';
import { registerObjectClip } from '@/lib/objectClip';
import { Icon } from './Icon';
import rb from './ribbon.module.css';
import st from './audioeditor.module.css';
import { RibbonBand, useRibbonFold } from '@/components/RibbonKit';

export interface AudioEditorProps {
  /** Ton zum Start (Adresse oder data:-Adresse) */
  src?: string | null;
  /** gespeicherte Einzelspuren (Format CGSP); fehlen sie, wird src als eine Spur geöffnet */
  tracksSrc?: string | null;
  /** Ausgabe: Sprache (klein) oder Musik */
  quality?: 'speech' | 'music';
  saveLabel?: string;
  /** Speichern: Mischung als WAV in der gewählten Qualität */
  onSave?: (wav: Blob, info: { seconds: number; quality: 'speech' | 'music'; tracks: () => Blob }) => void | Promise<void>;
  onCancel?: () => void;
  /** größte Dateigröße in Byte (Hinweis vor dem Speichern) */
  maxBytes?: number;
  /** im Fenster: niedrigere Spuren */
  compact?: boolean;
  /** Änderungsstand nach außen melden */
  onDirty?: (dirty: boolean) => void;
  /** Tonaufnahmen aus „Notizen und Quellen“ zum Importieren (Wunsch Jo, 9. Dezember 2026) */
  noteSounds?: () => Promise<NoteSound[]>;
}

/** eine Tonaufnahme aus den Notizen: Titel, wer/wo (Gruppe, Person), Adresse der Datei */
export interface NoteSound {
  id: number;
  title: string;
  info: string;
  src: string;
}

type Sel = { a: number; b: number } | null;
type Tab = 'start' | 'tracks' | 'edit' | 'effects' | 'view';
const R = A.PROJECT_RATE;
const HEAD_W = 150;
let tid = 0;
const newId = () => `s${Date.now().toString(36)}${tid++}`;
const COLORS = ['#6b3fa0', '#0f7b6c', '#b7472a', '#2b579a', '#a16207', '#be185d'];

function track(name: string, clip: A.Clip, offset = 0): A.Track {
  return { id: newId(), name, clip: A.conform(clip, { rate: R, ch: clip.ch }), offset: Math.max(0, Math.round(offset)), vol: 1, mute: false, solo: false };
}

/** Spur so erweitern, dass sie die Stelle pos (Zeitleiste) abdeckt; liefert Spur und Stelle im Ton */
function cover(t: A.Track, pos: number): { t: A.Track; local: number } {
  const len = A.clipLength(t.clip);
  if (!len) return { t: { ...t, offset: pos }, local: 0 };
  if (pos < t.offset) {
    const pad = A.silenceClip((t.offset - pos) / R, t.clip);
    return { t: { ...t, clip: A.insert(t.clip, 0, pad), offset: pos }, local: 0 };
  }
  if (pos > t.offset + len) {
    const pad = A.silenceClip((pos - t.offset - len) / R, t.clip);
    return { t: { ...t, clip: A.insert(t.clip, len, pad) }, local: pos - t.offset };
  }
  return { t, local: pos - t.offset };
}

export function AudioEditor({ src, tracksSrc, quality: q0 = 'speech', saveLabel = 'Speichern', onSave, onCancel, maxBytes, compact = false, onDirty, noteSounds }: AudioEditorProps) {
  const fold = useRibbonFold();
  const [sounds, setSounds] = useState<NoteSound[] | 'loading' | null>(null);
  const [tracks, setTracks] = useState<A.Track[]>([]);
  const [cur, setCur] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const [sel, setSel] = useState<Sel>(null);
  // Strg+C/X/V macht der Editor selbst (Ton); angemeldet, damit der Editor darunter die Tasten nicht nimmt
  useEffect(() => registerObjectClip(() => ({ kind: 'audio', copy: () => null })), []);
  const [tab, setTab] = useState<Tab>('start');
  const [quality, setQuality] = useState(q0);
  const [playing, setPlaying] = useState(false);
  const [playPos, setPlayPos] = useState<number | null>(null);
  const [loop, setLoop] = useState(false);
  const [rec, setRec] = useState<{ t0: number; level: number } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  /** Ansicht: erste Probe links, Proben je Bildpunkt (null = alles einpassen) */
  const [view, setView] = useState<{ start: number; spp: number } | null>(null);
  const [width, setWidth] = useState(800);
  const hist = useRef<{ undo: A.Track[][]; redo: A.Track[][] }>({ undo: [], redo: [] });
  const clipboard = useRef<A.Clip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLCanvasElement>(null);
  const player = useRef<{ node: AudioBufferSourceNode; t0: number; from: number; to: number } | null>(null);
  const recorder = useRef<{ mr: MediaRecorder; stream: MediaStream; chunks: Blob[]; raf: number; track: string | null; at: number; over: Sel } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const importNew = useRef(true);

  const n = A.projectLength(tracks);
  const laneH = compact ? 74 : 96;
  const waveW = Math.max(100, width - HEAD_W);
  // ein wenig Luft rechts zum Verschieben und Aufnehmen hinter dem Ende
  const span = Math.max(n * 1.08, R * 10);
  const fit = { start: 0, spp: Math.max(1, span / waveW) };
  const v = view ?? fit;
  const secs = (i: number) => i / R;
  const ct = tracks.find((t) => t.id === cur) ?? null;

  useEffect(() => onDirty?.(dirty), [dirty, onDirty]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(320, Math.floor(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Startton laden: zuerst die gespeicherten Einzelspuren, sonst die Mischung als eine Spur
  useEffect(() => {
    if (!src && !tracksSrc) return;
    let off = false;
    setBusy(true);
    async function load(): Promise<A.Track[]> {
      if (tracksSrc) {
        const r = await fetch(tracksSrc, { credentials: 'include' }).catch(() => null);
        if (r?.ok) {
          const ts = A.unpackTracks(await r.arrayBuffer());
          if (ts?.length) return ts.map((t) => ({ ...t, clip: A.conform(t.clip, { rate: R, ch: t.clip.ch }) }));
        }
      }
      if (!src) return [];
      const r = await fetch(src, { credentials: 'include' });
      if (!r.ok) throw new Error(`Ton nicht ladbar (${r.status})`);
      return [track('Spur 1', await A.decode(await r.arrayBuffer()))];
    }
    load()
      .then((ts) => {
        if (off || !ts.length) return;
        setTracks(ts);
        setCur(ts[0].id);
        setCursor(0);
        setSel(null);
        setView(null);
        hist.current = { undo: [], redo: [] };
      })
      .catch((e) => !off && setError(`Der Ton ließ sich nicht öffnen: ${e instanceof Error ? e.message : e}`))
      .finally(() => !off && setBusy(false));
    return () => {
      off = true;
    };
  }, [src, tracksSrc]);

  /** Änderung mit Rückgängig */
  function commit(next: A.Track[], opts: { sel?: Sel; cursor?: number; cur?: string | null } = {}) {
    stop();
    hist.current.undo.push(tracks);
    if (hist.current.undo.length > 40) hist.current.undo.shift();
    hist.current.redo = [];
    setTracks(next);
    if ('sel' in opts) setSel(opts.sel ?? null);
    if (opts.cursor !== undefined) setCursor(Math.max(0, opts.cursor));
    if (opts.cur !== undefined) setCur(opts.cur);
    else if (!next.some((t) => t.id === cur)) setCur(next[0]?.id ?? null);
    setDirty(true);
    setError('');
  }
  const updateTrack = (id: string, f: (t: A.Track) => A.Track, opts: Parameters<typeof commit>[1] = {}) => commit(tracks.map((t) => (t.id === id ? f(t) : t)), opts);
  /** Spur-Einstellungen ohne eigenen Rückgängig-Schritt bei jedem Regler-Schritt */
  const tweak = (id: string, p: Partial<A.Track>) => (setTracks((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t))), setDirty(true));
  function undo() {
    const prev = hist.current.undo.pop();
    if (!prev) return;
    stop();
    hist.current.redo.push(tracks);
    setTracks(prev);
    if (!prev.some((t) => t.id === cur)) setCur(prev[0]?.id ?? null);
    setSel(null);
    setDirty(true);
  }
  function redo() {
    const next = hist.current.redo.pop();
    if (!next) return;
    stop();
    hist.current.undo.push(tracks);
    setTracks(next);
    if (!next.some((t) => t.id === cur)) setCur(next[0]?.id ?? null);
    setSel(null);
    setDirty(true);
  }

  const hasSel = !!sel && sel.b > sel.a;
  /** Bereich der aktuellen Spur im Ton: Markierung, sonst die ganze Spur */
  const localRange = (t: A.Track): [number, number] => (hasSel ? [sel!.a - t.offset, sel!.b - t.offset] : [0, A.clipLength(t.clip)]);

  // ------------------------------------------------------------------ Abspielen
  function stop() {
    const p = player.current;
    if (p) {
      p.node.onended = null;
      try {
        p.node.stop();
      } catch {}
      player.current = null;
    }
    setPlaying(false);
    setPlayPos(null);
  }
  function play(fromSel = hasSel, from?: number, except?: string) {
    const list = except ? tracks.filter((t) => t.id !== except) : tracks;
    const len = A.projectLength(list);
    if (!len) return;
    stop();
    const ac = A.audioContext();
    void ac.resume();
    const [a, b] = fromSel && sel ? [sel.a, Math.min(sel.b, len)] : [from ?? (cursor >= len ? 0 : cursor), len];
    if (b <= a) return;
    const node = ac.createBufferSource();
    node.buffer = A.toAudioBuffer(A.mix(list, a, b));
    node.connect(ac.destination);
    node.loop = loop && fromSel;
    node.start();
    player.current = { node, t0: ac.currentTime, from: a, to: b };
    node.onended = () => {
      if (player.current?.node === node) {
        player.current = null;
        setPlaying(false);
        setPlayPos(null);
      }
    };
    setPlaying(true);
  }
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const p = player.current;
      if (p) {
        let pos = p.from + (A.audioContext().currentTime - p.t0) * R;
        if (p.node.loop) pos = p.from + ((pos - p.from) % Math.max(1, p.to - p.from));
        setPlayPos(Math.min(p.to, pos));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (playPos === null || !view) return;
    if (playPos > view.start + view.spp * waveW || playPos < view.start) setView({ ...view, start: Math.max(0, playPos - view.spp * waveW * 0.1) });
  }, [playPos, view, waveW]);

  // ------------------------------------------------------------------ Aufnehmen (die anderen Spuren laufen mit)
  async function startRec(toNew = false) {
    stop();
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Dieser Browser erlaubt hier keine Aufnahme (nur über https oder localhost).');
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setError('Kein Zugriff auf das Mikrofon. Bitte im Browser erlauben.');
      return;
    }
    const ac = A.audioContext();
    void ac.resume();
    const an = ac.createAnalyser();
    an.fftSize = 1024;
    ac.createMediaStreamSource(stream).connect(an);
    const data = new Float32Array(an.fftSize);
    const mr = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const t0 = Date.now();
    let last = 0;
    const meter = () => {
      an.getFloatTimeDomainData(data);
      let p = 0;
      for (const x of data) p = Math.max(p, Math.abs(x));
      if (Date.now() - last > 80) {
        last = Date.now();
        setRec({ t0, level: p });
      }
      if (recorder.current) recorder.current.raf = requestAnimationFrame(meter);
    };
    const target = toNew || !ct ? null : ct.id;
    const at = hasSel ? sel!.a : cursor;
    recorder.current = { mr, stream, chunks, raf: 0, track: target, at, over: hasSel && target ? sel : null };
    mr.start(250);
    meter();
    // die übrigen Spuren zum Mitsprechen abspielen
    if (tracks.some((t) => t.id !== target && A.trackEnd(t) > at)) play(false, at, target ?? undefined);
  }
  async function stopRec() {
    const r = recorder.current;
    if (!r) return;
    recorder.current = null;
    cancelAnimationFrame(r.raf);
    stop();
    const done = new Promise<void>((res) => (r.mr.onstop = () => res()));
    r.mr.stop();
    await done;
    r.stream.getTracks().forEach((t) => t.stop());
    setRec(null);
    try {
      const piece = await A.decode(await new Blob(r.chunks, { type: r.mr.mimeType }).arrayBuffer());
      const p = A.conform(piece, { rate: R, ch: piece.ch });
      const plen = A.clipLength(p);
      const t = r.track ? tracks.find((x) => x.id === r.track) : null;
      if (!t) {
        const nt = track(`Aufnahme ${tracks.length + 1}`, p, r.at);
        commit([...tracks, nt], { cur: nt.id, sel: { a: r.at, b: r.at + plen } });
      } else {
        const { t: tt, local } = cover(t, r.at);
        const q = A.conform(p, tt.clip);
        const clip = r.over ? A.replace(tt.clip, r.over.a - tt.offset, r.over.b - tt.offset, q) : A.insert(tt.clip, local, q);
        updateTrack(t.id, () => ({ ...tt, clip }), { sel: { a: r.at, b: r.at + plen } });
      }
    } catch {
      setError('Die Aufnahme ließ sich nicht lesen.');
    }
  }

  /** Sounds importieren: jede Datei als eigene Spur an der Schreibmarke (oder in die aktuelle Spur einfügen) */
  async function importFiles(files: File[]) {
    stop();
    setBusy(true);
    const added: A.Track[] = [];
    let next = tracks;
    const failed: string[] = [];
    for (const f of files) {
      try {
        const c = await A.decode(await f.arrayBuffer());
        if (!importNew.current && ct) {
          const t = next.find((x) => x.id === ct.id)!;
          const { t: tt, local } = cover(t, cursor);
          const q = A.conform(c, tt.clip);
          next = next.map((x) => (x.id === t.id ? { ...tt, clip: A.insert(tt.clip, local, q) } : x));
        } else {
          const nt = track(f.name.replace(/\.[^.]+$/, '').slice(0, 40) || `Spur ${next.length + 1}`, c, next.length || added.length ? cursor : 0);
          added.push(nt);
          next = [...next, nt];
        }
      } catch {
        failed.push(f.name);
      }
    }
    setBusy(false);
    if (next !== tracks) commit(next, { cur: added.at(-1)?.id ?? cur });
    if (failed.length) setError(`Nicht als Ton lesbar: ${failed.join(', ')} (MP3, WAV, M4A, OGG oder WebM gehen).`);
  }
  /** Liste der Tonaufnahmen aus den Notizen öffnen */
  function openNoteSounds() {
    if (!noteSounds) return;
    setSounds('loading');
    noteSounds().then(setSounds, (e) => (setSounds(null), setError(`Die Notizen ließen sich nicht laden: ${e instanceof Error ? e.message : e}`)));
  }
  async function takeNoteSound(x: NoteSound) {
    setSounds(null);
    try {
      const r = await fetch(x.src, { credentials: 'include' });
      if (!r.ok) throw new Error(String(r.status));
      const b = await r.blob();
      importNew.current = true;
      await importFiles([new File([b], `${x.title.slice(0, 40) || 'Notiz'}.${b.type.includes('webm') ? 'webm' : 'ton'}`, { type: b.type })]);
    } catch (e) {
      setError(`Die Aufnahme ließ sich nicht laden: ${e instanceof Error ? e.message : e}`);
    }
  }
  const openImport = (asNew: boolean) => {
    importNew.current = asNew;
    file.current?.click();
  };

  // ------------------------------------------------------------------ Bearbeiten (aktuelle Spur)
  const onCur = (f: (t: A.Track) => A.Track | null, opts: Parameters<typeof commit>[1] = {}) => {
    if (!ct) return;
    const r = f(ct);
    if (r) updateTrack(ct.id, () => r, opts);
  };
  const cmd = {
    cut: () =>
      hasSel &&
      onCur(
        (t) => {
          const [a, b] = localRange(t);
          clipboard.current = A.slice(t.clip, a, b);
          return { ...t, clip: A.remove(t.clip, a, b) };
        },
        { sel: null, cursor: sel!.a },
      ),
    copy: () => hasSel && ct && (clipboard.current = A.slice(ct.clip, ...localRange(ct))),
    paste: () => {
      const p = clipboard.current;
      if (!p) return;
      const at = hasSel ? sel!.a : cursor;
      const plen = A.clipLength(A.conform(p, { rate: R, ch: p.ch }));
      if (!ct) {
        const nt = track('Spur 1', p, at);
        return commit([...tracks, nt], { cur: nt.id, sel: { a: at, b: at + plen } });
      }
      onCur(
        (t) => {
          if (hasSel) {
            const [a, b] = localRange(t);
            return { ...t, clip: A.replace(t.clip, Math.max(0, a), b, A.conform(p, t.clip)) };
          }
          const { t: tt, local } = cover(t, at);
          return { ...tt, clip: A.insert(tt.clip, local, A.conform(p, tt.clip)) };
        },
        { sel: { a: at, b: at + plen } },
      );
    },
    del: () => hasSel && onCur((t) => ({ ...t, clip: A.remove(t.clip, ...localRange(t)) }), { sel: null, cursor: sel!.a }),
    crop: () =>
      hasSel &&
      onCur(
        (t) => {
          const [a, b] = localRange(t);
          const s = Math.max(0, a);
          return { ...t, clip: A.slice(t.clip, s, b), offset: t.offset + s };
        },
        { sel: null },
      ),
    silence: (sec: number) =>
      onCur(
        (t) => {
          const { t: tt, local } = cover(t, cursor);
          return { ...tt, clip: A.insert(tt.clip, local, A.silenceClip(sec, tt.clip)) };
        },
        { sel: { a: cursor, b: cursor + Math.round(sec * R) } },
      ),
    mute: () => hasSel && onCur((t) => ({ ...t, clip: A.mute(t.clip, ...localRange(t)) })),
    fadeIn: () => onCur((t) => ({ ...t, clip: A.fadeIn(t.clip, ...(hasSel ? localRange(t) : ([0, Math.min(A.clipLength(t.clip), R)] as [number, number]))) })),
    fadeOut: () => onCur((t) => ({ ...t, clip: A.fadeOut(t.clip, ...(hasSel ? localRange(t) : ([Math.max(0, A.clipLength(t.clip) - R), A.clipLength(t.clip)] as [number, number]))) })),
    louder: () => onCur((t) => ({ ...t, clip: A.gain(t.clip, ...localRange(t), 1.4125) })),
    quieter: () => onCur((t) => ({ ...t, clip: A.gain(t.clip, ...localRange(t), 0.708) })),
    normalize: () => onCur((t) => ({ ...t, clip: A.normalize(t.clip, ...localRange(t)) })),
    trim: () =>
      onCur((t) => {
        // Versatz so anpassen, dass der Ton an seiner Stelle bleibt
        const len = A.clipLength(t.clip);
        let s = 0;
        while (s < len && !t.clip.ch.some((d) => Math.abs(d[s]) > 0.01)) s++;
        const pad = Math.round(R * 0.05);
        const trimmed = A.trimSilence(t.clip);
        return { ...t, clip: trimmed, offset: t.offset + Math.max(0, s - pad) };
      }),
    reverse: () => onCur((t) => ({ ...t, clip: A.reverse(t.clip, ...localRange(t)) })),
    all: () => n && setSel({ a: 0, b: n }),
  };

  // ------------------------------------------------------------------ Spuren
  const trackCmd = {
    add: () => {
      const t: A.Track = { ...track(`Spur ${tracks.length + 1}`, A.emptyClip(R, 1)), offset: cursor };
      commit([...tracks, t], { cur: t.id });
    },
    remove: () => {
      if (!ct) return;
      const rest = tracks.filter((t) => t.id !== ct.id);
      commit(rest, { cur: rest[Math.max(0, tracks.indexOf(ct) - 1)]?.id ?? null });
    },
    dup: () => {
      if (!ct) return;
      const t = { ...ct, id: newId(), name: `${ct.name} (Kopie)` };
      const i = tracks.indexOf(ct);
      commit([...tracks.slice(0, i + 1), t, ...tracks.slice(i + 1)], { cur: t.id });
    },
    move: (d: number) => {
      if (!ct) return;
      const i = tracks.indexOf(ct);
      const j = i + d;
      if (j < 0 || j >= tracks.length) return;
      const next = [...tracks];
      [next[i], next[j]] = [next[j], next[i]];
      commit(next);
    },
    shift: (sec: number) => ct && updateTrack(ct.id, (t) => ({ ...t, offset: Math.max(0, t.offset + Math.round(sec * R)) })),
    toCursor: () => ct && updateTrack(ct.id, (t) => ({ ...t, offset: cursor })),
    /** Spur an der Schreibmarke teilen: der hintere Teil wird eine neue Spur */
    split: () => {
      if (!ct) return;
      const local = cursor - ct.offset;
      if (local <= 0 || local >= A.clipLength(ct.clip)) return;
      const a = { ...ct, clip: A.slice(ct.clip, 0, local) };
      const b = { ...ct, id: newId(), name: `${ct.name} (Teil 2)`, clip: A.slice(ct.clip, local, A.clipLength(ct.clip)), offset: cursor };
      const i = tracks.indexOf(ct);
      commit([...tracks.slice(0, i), a, b, ...tracks.slice(i + 1)], { cur: b.id });
    },
    merge: () => {
      if (tracks.length < 2) return;
      const t = track('Mischung', A.mix(tracks), 0);
      commit([t], { cur: t.id });
    },
  };

  // ------------------------------------------------------------------ Ansicht
  const zoom = (k: number, around = playPos ?? cursor) => {
    const spp = Math.max(1, Math.min(fit.spp, v.spp * k));
    if (spp >= fit.spp) return setView(null);
    const left = around - (around - v.start) * (spp / v.spp);
    setView({ spp, start: Math.max(0, Math.min(span - spp * waveW, left)) });
  };
  const zoomSel = () => {
    if (!hasSel) return;
    const spp = Math.max(1, (sel!.b - sel!.a) / waveW / 0.9);
    setView({ spp, start: Math.max(0, sel!.a - spp * waveW * 0.05) });
  };

  // Zeitleiste zeichnen
  useEffect(() => {
    const c = ruler.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = waveW * dpr;
    c.height = 20 * dpr;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(c);
    g.clearRect(0, 0, waveW, 20);
    g.font = '10px system-ui, sans-serif';
    g.fillStyle = css.getPropertyValue('--fgw').trim() || '#666';
    g.strokeStyle = css.getPropertyValue('--grid').trim() || 'rgba(0,0,0,.15)';
    const visSec = (v.spp * waveW) / R;
    const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => visSec / s <= 12) ?? 600;
    for (let t = Math.ceil(v.start / R / step) * step; t <= (v.start + v.spp * waveW) / R; t += step) {
      const px = Math.round((t * R - v.start) / v.spp) + 0.5;
      g.beginPath();
      g.moveTo(px, 12);
      g.lineTo(px, 20);
      g.stroke();
      g.fillText(A.fmtTime(t, step < 1), px + 3, 10);
    }
    const mark = (i: number, color: string) => {
      g.fillStyle = color;
      g.fillRect(Math.round((i - v.start) / v.spp) - 1, 0, 2, 20);
    };
    mark(cursor, css.getPropertyValue('--fgw').trim() || '#666');
    if (playPos !== null) mark(playPos, '#d92d20');
  }, [v.start, v.spp, waveW, cursor, playPos]);

  // ------------------------------------------------------------------ Maus auf einer Spur
  function laneDown(e: React.PointerEvent<HTMLCanvasElement>, t: A.Track) {
    const el = e.currentTarget;
    el.focus();
    setCur(t.id);
    el.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect();
    const at = (ev: { clientX: number }) => Math.max(0, Math.round(v.start + (ev.clientX - r.left) * v.spp));
    const p0 = at(e);
    // obere Leiste über dem Ton: Spur verschieben
    const len = A.clipLength(t.clip);
    if (e.clientY - r.top < 16 && len && p0 >= t.offset && p0 <= t.offset + len) {
      const off0 = t.offset;
      let moved = off0;
      const move = (ev: PointerEvent) => {
        moved = Math.max(0, off0 + at(ev) - p0);
        tweak(t.id, { offset: moved });
      };
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        if (moved !== off0) {
          // als ein Schritt rückgängig machbar
          hist.current.undo.push(tracks);
          hist.current.redo = [];
        }
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      return;
    }
    const start = e.shiftKey ? (sel ? (Math.abs(p0 - sel.a) < Math.abs(p0 - sel.b) ? sel.b : sel.a) : cursor) : p0;
    const wasPlaying = playing;
    if (!e.shiftKey) {
      setCursor(start);
      setSel(null);
    } else setSel({ a: Math.min(start, p0), b: Math.max(start, p0) });
    const move = (ev: PointerEvent) => {
      const p = at(ev);
      setSel({ a: Math.min(start, p), b: Math.max(start, p) });
    };
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      const p = at(ev);
      if (Math.abs(p - start) < v.spp * 3 && !e.shiftKey) {
        setSel(null);
        setCursor(start);
        if (wasPlaying) setTimeout(() => play(false, start), 0);
      } else setCursor(Math.min(start, p));
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }
  function rulerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const p = Math.max(0, Math.round(v.start + (e.clientX - r.left) * v.spp));
    setCursor(p);
    setSel(null);
    if (playing) play(false, p);
  }
  function wheel(e: React.WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      zoom(e.deltaY > 0 ? 1.25 : 0.8, v.start + (e.clientX - r.left) * v.spp);
    } else if (view && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      setView({ ...view, start: Math.max(0, Math.min(span - view.spp * waveW, view.start + e.deltaX * v.spp)) });
    }
  }
  function key(e: React.KeyboardEvent) {
    const tg = e.target as HTMLElement;
    if (tg.closest('input, select, textarea')) return;
    const mod = e.ctrlKey || e.metaKey;
    const stepS = e.altKey ? 1 : 0.1;
    const k = e.key.toLowerCase();
    if (e.key === ' ') {
      e.preventDefault();
      if (rec) void stopRec();
      else playing ? stop() : play();
    } else if (mod && k === 'z') {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if (mod && k === 'y') (e.preventDefault(), redo());
    else if (mod && k === 'x') (e.preventDefault(), cmd.cut());
    else if (mod && k === 'c') (e.preventDefault(), cmd.copy());
    else if (mod && k === 'v') (e.preventDefault(), cmd.paste());
    else if (mod && k === 'a') (e.preventDefault(), cmd.all());
    else if (e.key === 'Delete' || e.key === 'Backspace') (e.preventDefault(), cmd.del());
    else if (e.key === 'Home') (e.preventDefault(), setCursor(0), setSel(null));
    else if (e.key === 'End') (e.preventDefault(), setCursor(n), setSel(null));
    else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && tracks.length) {
      e.preventDefault();
      const i = ct ? tracks.indexOf(ct) : 0;
      const j = Math.max(0, Math.min(tracks.length - 1, i + (e.key === 'ArrowUp' ? -1 : 1)));
      setCur(tracks[j].id);
      document.getElementById(`lane-${tracks[j].id}`)?.focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const d = Math.round((e.key === 'ArrowLeft' ? -1 : 1) * stepS * R);
      if (e.shiftKey) {
        const anchor = sel ? (cursor === sel.b ? sel.a : sel.b) : cursor;
        const moving = sel ? (cursor === sel.b ? sel.b : sel.a) : cursor;
        const p = Math.max(0, moving + d);
        setSel({ a: Math.min(anchor, p), b: Math.max(anchor, p) });
        setCursor(p);
      } else {
        setSel(null);
        setCursor((c) => Math.max(0, c + d));
      }
    } else if (e.key === '+' || e.key === '=') zoom(0.5);
    else if (e.key === '-') zoom(2);
  }

  async function save() {
    if (!onSave || !n) return;
    stop();
    const out = A.forExport(A.mix(tracks), quality);
    const bytes = A.wavBytes(out);
    if (maxBytes && bytes > maxBytes) {
      setError(`Der Ton ist zu groß (${(bytes / 1024 / 1024).toFixed(1)} MB, höchstens ${(maxBytes / 1024 / 1024).toFixed(1)} MB). Kürzen oder Qualität „Sprache“ wählen.`);
      return;
    }
    setBusy(true);
    try {
      const snap = tracks;
      await onSave(A.encodeWav(out), { seconds: A.clipSeconds(out), quality, tracks: () => A.packTracks(snap) });
      setDirty(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  function download() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(A.encodeWav(A.forExport(A.mix(tracks), quality)));
    a.download = 'ton.wav';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  const recording = !!rec;
  const lockAll = busy || recording;
  const hasCur = !!ct && A.clipLength(ct.clip) > 0;
  const curName = ct ? `„${ct.name}“` : 'die Spur';
  const estBytes = (n / R) * (quality === 'speech' ? 22050 * 2 : 44100 * 2 * (tracks.some((t) => t.clip.ch.length > 1) ? 2 : 1));

  const recGroup = (
    <G label="Aufnahme">
      {recording ? (
        <button className={`btn ${rb.big} ${st.recOn}`} onClick={stopRec} title="Aufnahme beenden (Leertaste)">
          <Icon name="stop" size={18} />
          Beenden
        </button>
      ) : (
        <>
          <B lock={lockAll} icon="mic" label="Aufnehmen" onClick={() => void startRec(false)} title={ct ? `In ${curName} an der Schreibmarke aufnehmen (eine Markierung wird ersetzt); die anderen Spuren laufen mit` : 'Mit dem Mikrofon aufnehmen'} />
          {tracks.length > 0 && <B lock={lockAll} icon="plus" label="In neue Spur" onClick={() => void startRec(true)} title="In eine neue Spur aufnehmen, z. B. Sprache über Musik; die anderen Spuren laufen mit" />}
        </>
      )}
    </G>
  );
  const importGroup = (
    <G label="Sounds">
      <B lock={lockAll} icon="upload" label="Importieren" onClick={() => openImport(true)} title="Tondateien als neue Spuren an der Schreibmarke einfügen (MP3, WAV, M4A, OGG, WebM; mehrere auf einmal)" />
      <B lock={lockAll} icon="paste" label="In Spur" onClick={() => openImport(false)} disabled={!ct} title={`Tondatei in ${curName} an der Schreibmarke einfügen`} />
      {noteSounds && <B lock={lockAll} icon="notes" label="Aus Notizen" onClick={openNoteSounds} title="Tonaufnahme aus „Notizen und Quellen“ als neue Spur an der Schreibmarke einfügen" />}
    </G>
  );

  return (
    <div className={`${st.editor} ${compact ? st.compact : ''}`} onKeyDown={key}>
      <div className={`${rb.ribbon} ${fold.folded ? rb.folded : ''}`} style={{ '--rb': 'var(--audio-color, #6b3fa0)' } as React.CSSProperties} onMouseDown={(e) => (e.target as Element).closest('button') && e.preventDefault()}>
        <RibbonBand folded={fold.folded} set={fold.set} />
        <div className={rb.tabs} role="tablist">
          {(
            [
              ['start', 'Start'],
              ['tracks', 'Spuren'],
              ['edit', 'Bearbeiten'],
              ['effects', 'Effekte'],
              ['view', 'Ansicht'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={`${rb.tab} ${tab === k ? rb.tabOn : ''}`} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>
        <div className={rb.groups}>
          {tab === 'start' && (
            <>
              {recGroup}
              {importGroup}
              <G label="Abspielen">
                {playing ? <B lock={lockAll} icon="stop" label="Stopp" onClick={stop} title="Stopp (Leertaste)" /> : <B lock={lockAll} icon="play" label={hasSel ? 'Markierung' : 'Abspielen'} onClick={() => play()} disabled={!n} title="Alle Spuren gemischt abspielen (Leertaste)" />}
                <B lock={lockAll} icon="repeat" label="Schleife" onClick={() => setLoop(!loop)} on={loop} title="Markierung immer wieder abspielen" />
              </G>
              <G label="Rückgängig">
                <B lock={lockAll} icon="undo" label="Zurück" onClick={undo} disabled={!hist.current.undo.length} title="Rückgängig (Strg+Z)" />
                <B lock={lockAll} icon="redo" label="Vor" onClick={redo} disabled={!hist.current.redo.length} title="Wiederholen (Strg+Umschalt+Z)" />
              </G>
              <G label="Schneiden">
                <B lock={lockAll} icon="scissors" label="Ausschneiden" onClick={cmd.cut} disabled={!hasSel || !hasCur} title={`Markierung aus ${curName} ausschneiden (Strg+X)`} />
                <B lock={lockAll} icon="trash" label="Löschen" onClick={cmd.del} disabled={!hasSel || !hasCur} title={`Markierung aus ${curName} löschen (Entf)`} />
                <B lock={lockAll} icon="crop" label="Zuschneiden" onClick={cmd.crop} disabled={!hasSel || !hasCur} title={`Von ${curName} nur die Markierung behalten`} />
              </G>
              {onSave && (
                <G label="Ausgabe">
                  <select value={quality} onChange={(e) => setQuality(e.target.value as 'speech' | 'music')} title="Sprache: Mono, kleiner. Musik: CD-Qualität, Stereo bleibt erhalten." aria-label="Qualität">
                    <option value="speech">Sprache (klein)</option>
                    <option value="music">Musik (CD-Qualität)</option>
                  </select>
                  <button className={`btn primary ${rb.big}`} onClick={save} disabled={!n || busy || recording} title="Alle hörbaren Spuren gemischt speichern">
                    <Icon name="check" size={18} />
                    {saveLabel}
                  </button>
                </G>
              )}
            </>
          )}
          {tab === 'tracks' && (
            <>
              <G label="Spur">
                <B lock={lockAll} icon="plus" label="Neue Spur" onClick={trackCmd.add} title="Leere Spur anlegen (zum Aufnehmen oder Einfügen)" />
                <B lock={lockAll} icon="copy" label="Doppeln" onClick={trackCmd.dup} disabled={!ct} />
                <B lock={lockAll} icon="trash" label="Entfernen" onClick={trackCmd.remove} disabled={!ct} title={`${curName} entfernen`} />
              </G>
              {importGroup}
              <G label="Reihenfolge">
                <B lock={lockAll} icon="up" label="Nach oben" onClick={() => trackCmd.move(-1)} disabled={!ct || tracks.indexOf(ct) === 0} />
                <B lock={lockAll} icon="down" label="Nach unten" onClick={() => trackCmd.move(1)} disabled={!ct || tracks.indexOf(ct) === tracks.length - 1} />
              </G>
              <G label="Zeit (oder obere Leiste ziehen)">
                <B lock={lockAll} icon="back" label="0,5 s früher" onClick={() => trackCmd.shift(-0.5)} disabled={!hasCur || ct!.offset === 0} />
                <B lock={lockAll} icon="arrow" label="0,5 s später" onClick={() => trackCmd.shift(0.5)} disabled={!hasCur} />
                <B lock={lockAll} icon="pin" label="An die Marke" onClick={trackCmd.toCursor} disabled={!hasCur} title={`${curName} an der Schreibmarke beginnen lassen`} />
              </G>
              <G label="Teilen und mischen">
                <B lock={lockAll} icon="scissors" label="Teilen" onClick={trackCmd.split} disabled={!hasCur || cursor <= ct!.offset || cursor >= A.trackEnd(ct!)} title={`${curName} an der Schreibmarke in zwei Spuren teilen`} />
                <B lock={lockAll} icon="parallel" label="Zusammenmischen" onClick={trackCmd.merge} disabled={tracks.length < 2} title="Alle hörbaren Spuren zu einer Spur mischen" />
              </G>
            </>
          )}
          {tab === 'edit' && (
            <>
              <G label="Zwischenablage">
                <B lock={lockAll} icon="scissors" label="Ausschneiden" onClick={cmd.cut} disabled={!hasSel || !hasCur} title="Ausschneiden (Strg+X)" />
                <B lock={lockAll} icon="copy" label="Kopieren" onClick={cmd.copy} disabled={!hasSel || !hasCur} title="Kopieren (Strg+C)" />
                <B lock={lockAll} icon="paste" label="Einfügen" onClick={cmd.paste} disabled={!clipboard.current} title={`In ${curName} an der Schreibmarke einfügen oder Markierung ersetzen (Strg+V)`} />
              </G>
              <G label="Markierung">
                <B lock={lockAll} icon="select" label="Alles" onClick={cmd.all} disabled={!n} title="Alles markieren (Strg+A)" />
                <B lock={lockAll} icon="trash" label="Löschen" onClick={cmd.del} disabled={!hasSel || !hasCur} />
                <B lock={lockAll} icon="crop" label="Zuschneiden" onClick={cmd.crop} disabled={!hasSel || !hasCur} title="Nur die Markierung behalten" />
                <B lock={lockAll} icon="mute" label="Stumm" onClick={cmd.mute} disabled={!hasSel || !hasCur} title="Markierung durch Stille ersetzen" />
              </G>
              <G label="Stille einfügen">
                {[0.5, 1, 3].map((s) => (
                  <button key={s} className="btn" onClick={() => cmd.silence(s)} disabled={busy || recording || !ct} title={`${String(s).replace('.', ',')} Sekunden Stille in ${curName} einfügen, z. B. als Pause zum Nachsprechen`}>
                    {String(s).replace('.', ',')} s
                  </button>
                ))}
              </G>
              <G label="Rückgängig">
                <B lock={lockAll} icon="undo" label="Zurück" onClick={undo} disabled={!hist.current.undo.length} />
                <B lock={lockAll} icon="redo" label="Vor" onClick={redo} disabled={!hist.current.redo.length} />
              </G>
            </>
          )}
          {tab === 'effects' && (
            <>
              <G label="Blenden">
                <B lock={lockAll} icon="fadein" label="Einblenden" onClick={cmd.fadeIn} disabled={!hasCur} title="Markierung leise beginnen lassen (ohne Markierung: die erste Sekunde der Spur)" />
                <B lock={lockAll} icon="fadeout" label="Ausblenden" onClick={cmd.fadeOut} disabled={!hasCur} title="Markierung leise enden lassen (ohne Markierung: die letzte Sekunde der Spur)" />
              </G>
              <G label={hasSel ? 'Lautstärke der Markierung' : 'Lautstärke der Spur'}>
                <B lock={lockAll} icon="louder" label="Lauter" onClick={cmd.louder} disabled={!hasCur} title="3 dB lauter" />
                <B lock={lockAll} icon="quieter" label="Leiser" onClick={cmd.quieter} disabled={!hasCur} title="3 dB leiser" />
                <B lock={lockAll} icon="normalize" label="Angleichen" onClick={cmd.normalize} disabled={!hasCur} title="So laut wie möglich ohne Übersteuern (Normalisieren)" />
              </G>
              <G label="Aufräumen">
                <B lock={lockAll} icon="crop" label="Stille am Rand" onClick={cmd.trim} disabled={!hasCur} title="Stille am Anfang und Ende der Spur abschneiden" />
                <B lock={lockAll} icon="reverse" label="Rückwärts" onClick={cmd.reverse} disabled={!hasCur} title="Rückwärts, z. B. für ein Hörrätsel" />
              </G>
            </>
          )}
          {tab === 'view' && (
            <>
              <G label="Zoom">
                <B lock={lockAll} icon="zoomin" label="Größer" onClick={() => zoom(0.5)} disabled={!n} title="Hineinzoomen (+ oder Strg+Mausrad)" />
                <B lock={lockAll} icon="zoomout" label="Kleiner" onClick={() => zoom(2)} disabled={!view} title="Herauszoomen (−)" />
                <B lock={lockAll} icon="fullscreen" label="Alles" onClick={() => setView(null)} disabled={!view} title="Ganzen Ton zeigen" />
                <B lock={lockAll} icon="select" label="Markierung" onClick={zoomSel} disabled={!hasSel} title="Auf die Markierung zoomen" />
              </G>
              <G label="Datei">
                <B lock={lockAll} icon="download" label="WAV laden" onClick={download} disabled={!n} title="Mischung als WAV-Datei herunterladen" />
              </G>
            </>
          )}
        </div>
      </div>
      <input ref={file} type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm" multiple hidden onChange={(e) => (e.target.files?.length && void importFiles([...e.target.files]), (e.target.value = ''))} />
      <div className={st.body}>
        {error && <div className="error">{error}</div>}
        {sounds && (
          <div className={st.noteSounds} role="dialog" aria-label="Tonaufnahmen aus den Notizen">
            <div className={st.noteSoundsHead}>
              <strong>Tonaufnahmen aus den Notizen</strong>
              <span className="grow" />
              <button className="btn icon" onClick={() => setSounds(null)} aria-label="Schließen" title="Schließen">
                ×
              </button>
            </div>
            {sounds === 'loading' ? (
              <span className="muted">Lädt …</span>
            ) : !sounds.length ? (
              <span className="muted">In den Notizen gibt es noch keine Tonaufnahme. Nimm in „Notizen und Quellen“ etwas auf oder lade eine Tondatei hoch.</span>
            ) : (
              <ul>
                {sounds.map((x) => (
                  <li key={x.id}>
                    <button className={st.noteSound} onClick={() => void takeNoteSound(x)} title="Als neue Spur an der Schreibmarke einfügen">
                      <Icon name="mic" size={15} />
                      <span>
                        {x.title}
                        <small className="muted">{x.info}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div
          className={st.mixer}
          ref={box}
          onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
          onDrop={(e) => {
            const fs = [...e.dataTransfer.files].filter((f) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|webm)$/i.test(f.name));
            if (!fs.length) return;
            e.preventDefault();
            importNew.current = true;
            void importFiles(fs);
          }}
        >
          {n > 0 && (
            <div className={st.overRow}>
              <div className={st.headSpace} style={{ width: HEAD_W }}>
                Übersicht
              </div>
              <Overview tracks={tracks} span={span} v={v} zoomed={!!view} w={waveW} cursor={cursor} playPos={playPos} onView={(nv) => setView(nv && nv.spp < fit.spp ? { spp: Math.max(1, nv.spp), start: Math.max(0, Math.min(span - nv.spp * waveW, nv.start)) } : null)} />
            </div>
          )}
          <div className={st.rulerRow}>
            <div className={st.headSpace} style={{ width: HEAD_W }}>
              {tracks.length > 1 ? `${tracks.length} Spuren` : ''}
            </div>
            <canvas ref={ruler} className={st.ruler} style={{ width: waveW, height: 20 }} onPointerDown={rulerDown} aria-label="Zeitleiste: Klick setzt die Schreibmarke" />
          </div>
          {tracks.map((t, i) => (
            <div key={t.id} className={`${st.lane} ${t.id === cur ? st.laneOn : ''}`} style={{ '--lane': COLORS[i % COLORS.length] } as React.CSSProperties}>
              <div className={st.head} style={{ width: HEAD_W }} onClick={() => setCur(t.id)}>
                <input className={st.name} value={t.name} onChange={(e) => tweak(t.id, { name: e.target.value })} aria-label="Name der Spur" />
                <div className={st.headRow}>
                  <button className={`${st.ms} ${t.mute ? st.msOn : ''}`} onClick={() => tweak(t.id, { mute: !t.mute })} aria-pressed={t.mute} title="Stumm">
                    M
                  </button>
                  <button className={`${st.ms} ${t.solo ? st.soloOn : ''}`} onClick={() => tweak(t.id, { solo: !t.solo })} aria-pressed={t.solo} title="Solo: nur diese Spur(en) hören">
                    S
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={t.vol}
                    onChange={(e) => tweak(t.id, { vol: Number(e.target.value) })}
                    aria-label={`Lautstärke ${t.name}`}
                    title={`Lautstärke ${Math.round(t.vol * 100)} %`}
                    className={st.vol}
                  />
                </div>
              </div>
              <Lane t={t} on={t.id === cur} v={v} w={waveW} h={laneH} sel={t.id === cur ? sel : null} cursor={cursor} playPos={playPos} onDown={(e) => laneDown(e, t)} onWheel={wheel} />
            </div>
          ))}
          {!tracks.length && !recording && (
            <div className={st.empty}>
              {busy ? (
                'Lädt …'
              ) : (
                <>
                  <button className="btn primary big" onClick={() => void startRec(true)}>
                    <Icon name="mic" size={18} /> Aufnehmen
                  </button>
                  <span className="muted">oder</span>
                  <button className="btn big" onClick={() => openImport(true)}>
                    <Icon name="upload" size={18} /> Sounds importieren
                  </button>
                  {noteSounds && (
                    <button className="btn big" onClick={openNoteSounds}>
                      <Icon name="notes" size={18} /> Aus Notizen
                    </button>
                  )}
                  <span className="muted">oder Tondateien hierher ziehen</span>
                </>
              )}
            </div>
          )}
          {recording && (
            <div className={st.recBar}>
              <span className={st.dot} />
              Aufnahme {A.fmtTime((Date.now() - rec.t0) / 1000, false)}
              <span className={st.meter}>
                <span style={{ width: `${Math.min(100, rec.level * 130)}%` }} />
              </span>
              <button className="btn primary" onClick={stopRec}>
                Beenden
              </button>
            </div>
          )}
        </div>
        <div className={st.status}>
          <span>
            Länge <strong>{A.fmtTime(secs(n))}</strong>
          </span>
          <span>Marke {A.fmtTime(secs(playPos ?? cursor))}</span>
          {hasSel && (
            <span>
              Markiert {A.fmtTime(secs(sel!.a))} bis {A.fmtTime(secs(sel!.b))} ({secs(sel!.b - sel!.a).toFixed(1).replace('.', ',')} s)
            </span>
          )}
          <span className="grow" />
          {n > 0 && onSave && <span className="muted">etwa {(estBytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB</span>}
          {dirty && onSave && <span className="muted">nicht gespeichert</span>}
          {onCancel && (
            <button className="btn" onClick={onCancel}>
              Abbrechen
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function B({ icon, label, onClick, disabled, title, on, lock }: { icon: string; label: string; onClick: () => void; disabled?: boolean; title?: string; on?: boolean; lock?: boolean }) {
  return (
    <button className={`btn ${rb.big} ${on ? 'on' : ''}`} onClick={onClick} disabled={disabled || lock} title={title ?? label} aria-pressed={on}>
      <Icon name={icon} size={18} />
      {label}
    </button>
  );
}
function G({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={rb.group}>
      <div className={rb.groupBody}>{children}</div>
      <div className={rb.groupLabel}>{label}</div>
    </div>
  );
}

/** eine Spur: Wellenform mit Leiste zum Verschieben, Markierung, Schreibmarke */
/**
 * Übersichtsspur (Wunsch Jo, 8. Dezember 2026): zeigt die ganze Aufnahme, alle Spuren übereinander in ihren Farben.
 * Der Rahmen ist der sichtbare Ausschnitt: ziehen verschiebt, die Griffe links und rechts ändern die Größe,
 * Klick daneben springt dorthin, Doppelklick zeigt alles. Pfeiltasten verschieben, + und − zoomen.
 */
function Overview({ tracks, span, v, zoomed, w, cursor, playPos, onView }: { tracks: A.Track[]; span: number; v: { start: number; spp: number }; zoomed: boolean; w: number; cursor: number; playPos: number | null; onView: (v: { start: number; spp: number } | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const H = 40;
  const ospp = span / w;
  // Wellenformen nur neu berechnen, wenn sich Spuren oder Breite ändern
  const shapes = useMemo(
    () =>
      tracks.map((t, i) => {
        const len = A.clipLength(t.clip);
        const x0 = Math.floor(t.offset / ospp);
        const cols = Math.max(0, Math.min(w - x0, Math.ceil(len / ospp)));
        return { x0, pk: cols ? A.peaks(t.clip, x0 * ospp - t.offset, ospp, cols) : new Float32Array(0), color: COLORS[i % COLORS.length], mute: t.mute, vol: t.vol };
      }),
    [tracks, ospp, w],
  );
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr;
    c.height = H * dpr;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, H);
    const mid = H / 2;
    for (const s of shapes) {
      g.fillStyle = s.color;
      g.globalAlpha = s.mute ? 0.2 : 0.7;
      const amp = (H / 2 - 2) * Math.min(1.6, Math.max(0.2, s.vol));
      const cols = s.pk.length / 2;
      for (let i = 0; i < cols; i++) {
        const y1 = mid - s.pk[i * 2 + 1] * amp;
        const y2 = mid - s.pk[i * 2] * amp;
        g.fillRect(s.x0 + i, y1, 1, Math.max(1, y2 - y1));
      }
    }
    g.globalAlpha = 1;
    const css = getComputedStyle(c);
    g.fillStyle = css.getPropertyValue('--fgw').trim() || '#666';
    g.fillRect(Math.round(cursor / ospp), 0, 1, H);
    if (playPos !== null) {
      g.fillStyle = '#d92d20';
      g.fillRect(Math.round(playPos / ospp), 0, 2, H);
    }
  }, [shapes, w, ospp, cursor, playPos]);

  const left = v.start / ospp;
  const width = Math.max(6, (v.spp * w) / ospp);
  const visible = v.spp * w;
  function drag(e: React.PointerEvent, mode: 'move' | 'l' | 'r', base = v) {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const a0 = base.start;
    const b0 = base.start + base.spp * w;
    const minLen = Math.max(w, R * 0.2);
    const mv = (ev: PointerEvent) => {
      const d = (ev.clientX - x0) * ospp;
      if (mode === 'move') onView({ start: a0 + d, spp: base.spp });
      else if (mode === 'l') {
        const a = Math.max(0, Math.min(b0 - minLen, a0 + d));
        onView({ start: a, spp: (b0 - a) / w });
      } else {
        const b = Math.min(span, Math.max(a0 + minLen, b0 + d));
        onView({ start: a0, spp: (b - a0) / w });
      }
    };
    const up = () => {
      el.removeEventListener('pointermove', mv);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', up);
  }
  function jump(e: React.PointerEvent<HTMLElement>) {
    const r = (e.currentTarget.closest('[data-overview]') ?? e.currentTarget).getBoundingClientRect();
    const at = (e.clientX - r.left) * ospp;
    // ohne Zoom: ein Zehntel der Aufnahme um die Stelle zeigen
    const vis = zoomed ? visible : Math.max(R * 2, span / 10);
    const nv = { start: Math.max(0, Math.min(span - vis, at - vis / 2)), spp: vis / w };
    onView(nv);
    drag(e, 'move', nv);
  }
  function key(e: React.KeyboardEvent) {
    const step = visible * (e.shiftKey ? 0.5 : 0.1);
    if (e.key === 'ArrowLeft') onView({ start: v.start - step, spp: v.spp });
    else if (e.key === 'ArrowRight') onView({ start: v.start + step, spp: v.spp });
    else if (e.key === '+' || e.key === '=') onView({ start: v.start + visible * 0.25, spp: v.spp * 0.5 });
    else if (e.key === '-') onView({ start: v.start - visible * 0.5, spp: v.spp * 2 });
    else if (e.key === 'Home' || e.key === 'Escape') onView(null);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  return (
    <div className={st.overview} style={{ width: w, height: H }} data-overview onPointerDown={jump} onDoubleClick={() => onView(null)}>
      <canvas ref={ref} style={{ width: w, height: H, display: 'block' }} className={st.overCanvas} />
      <div
        className={`${st.viewBox} ${zoomed ? '' : st.viewAll}`}
        style={{ left, width }}
        onPointerDown={(e) => (zoomed ? drag(e, 'move') : jump(e))}
        tabIndex={0}
        role="slider"
        aria-label="Sichtbarer Ausschnitt: Pfeiltasten verschieben, + und − zoomen, Pos1 zeigt alles"
        aria-valuemin={0}
        aria-valuemax={Math.round(span / R)}
        aria-valuenow={Math.round(v.start / R)}
        aria-valuetext={`${A.fmtTime(v.start / R, false)} bis ${A.fmtTime((v.start + visible) / R, false)}`}
        onKeyDown={key}
      >
        <span className={st.handle} data-side="l" onPointerDown={(e) => drag(e, 'l')} title="Ausschnitt vergrößern oder verkleinern" />
        <span className={st.handle} data-side="r" onPointerDown={(e) => drag(e, 'r')} title="Ausschnitt vergrößern oder verkleinern" />
      </div>
    </div>
  );
}

function Lane({ t, on, v, w, h, sel, cursor, playPos, onDown, onWheel }: { t: A.Track; on: boolean; v: { start: number; spp: number }; w: number; h: number; sel: Sel; cursor: number; playPos: number | null; onDown: (e: React.PointerEvent<HTMLCanvasElement>) => void; onWheel: (e: React.WheelEvent) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr;
    c.height = h * dpr;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(c);
    const color = css.getPropertyValue('--lane').trim() || '#6b3fa0';
    const fg = css.getPropertyValue('--fgw').trim() || '#666';
    g.clearRect(0, 0, w, h);
    const x = (i: number) => (i - v.start) / v.spp;
    const len = A.clipLength(t.clip);
    const bar = 14;
    const top = bar + 2;
    const mid = top + (h - top) / 2;
    if (len) {
      const x0 = Math.max(0, x(t.offset));
      const x1 = Math.min(w, x(t.offset + len));
      if (x1 > x0) {
        g.globalAlpha = t.mute ? 0.25 : 1;
        // Leiste zum Verschieben mit Namen
        g.fillStyle = color;
        g.globalAlpha *= 0.85;
        g.fillRect(x0, 0, x1 - x0, bar);
        g.globalAlpha = t.mute ? 0.25 : 1;
        g.fillStyle = '#fff';
        g.font = '10px system-ui, sans-serif';
        g.save();
        g.beginPath();
        g.rect(x0, 0, x1 - x0, bar);
        g.clip();
        g.fillText(`⇔ ${t.name}`, x0 + 4, 10);
        g.restore();
        // Hintergrund des Tons
        g.fillStyle = color;
        g.globalAlpha = (t.mute ? 0.25 : 1) * 0.08;
        g.fillRect(x0, top, x1 - x0, h - top);
        g.globalAlpha = t.mute ? 0.25 : 1;
        // Wellenform
        const startCol = Math.floor(x0);
        const cols = Math.ceil(x1) - startCol;
        const pk = A.peaks(t.clip, v.start + startCol * v.spp - t.offset, v.spp, cols);
        const amp = ((h - top) / 2 - 2) * Math.min(2, Math.max(0.15, t.vol));
        g.fillStyle = color;
        for (let i = 0; i < cols; i++) {
          const y1 = mid - pk[i * 2 + 1] * amp;
          const y2 = mid - pk[i * 2] * amp;
          g.fillRect(startCol + i, Math.max(top, y1), 1, Math.max(1, Math.min(h, y2) - Math.max(top, y1)));
        }
        g.globalAlpha = 1;
      }
    }
    if (sel && sel.b > sel.a) {
      g.fillStyle = color;
      g.globalAlpha = 0.22;
      g.fillRect(x(sel.a), top, x(sel.b) - x(sel.a), h - top);
      g.globalAlpha = 1;
    }
    g.fillStyle = fg;
    g.fillRect(Math.round(x(cursor)) - (on ? 0.75 : 0.5), top, on ? 1.5 : 1, h - top);
    if (playPos !== null) {
      g.fillStyle = '#d92d20';
      g.fillRect(Math.round(x(playPos)) - 1, 0, 2, h);
    }
  }, [t, on, v.start, v.spp, w, h, sel, cursor, playPos]);
  return (
    <canvas
      id={`lane-${t.id}`}
      ref={ref}
      className={st.wave}
      style={{ width: w, height: h }}
      tabIndex={0}
      role="application"
      aria-label={`Spur ${t.name}. Leertaste spielt ab, Pfeile links und rechts bewegen die Schreibmarke, mit Umschalt markieren, Pfeile hoch und runter wechseln die Spur, Entf löscht.`}
      onPointerDown={onDown}
      onWheel={onWheel}
    />
  );
}
