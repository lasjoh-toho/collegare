'use client';
/**
 * Freistellen (Wunsch Jo, 22. Dezember 2026: „ganz wichtig“, in Arbeitsblatt- und Layout-Editor): Hintergrund und
 * andere Teile eines Bildes durchsichtig machen. Werkzeuge wie in Bento (MIT, „Freistellen…“): Zauberstab,
 * Radierer, Rechteck und Ellipse, dazu „Automatisch vom Rand“, Zurückholen, weiche Kante und Kante verschieben.
 * Eigene Umsetzung für Collegare. Gearbeitet wird auf einer Kopie im Browser; erst „Übernehmen“ gibt ein PNG zurück.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import s from './freisteller.module.css';

type Tool = 'wand' | 'brush' | 'box' | 'ellipse';
type Result = { src: string; ar: number };

/** längste Seite der Arbeitskopie (Zauberstab und Rückgängig bleiben schnell) */
const MAX = 1600;

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('Das Bild ließ sich nicht laden.'));
    i.src = src;
  });
}

/** zusammenhängende ähnliche Fläche ab den Startpunkten (4er-Nachbarschaft) */
function flood(d: Uint8ClampedArray, W: number, H: number, seeds: number[], tol: number, ref?: [number, number, number]): Uint8Array {
  const hit = new Uint8Array(W * H);
  const t2 = tol * tol * 3;
  let col = ref;
  if (!col) {
    // Mittel der Startpunkte (für „vom Rand“)
    let r = 0, g = 0, b = 0;
    for (const p of seeds) (r += d[p * 4]), (g += d[p * 4 + 1]), (b += d[p * 4 + 2]);
    const n = Math.max(1, seeds.length);
    col = [r / n, g / n, b / n];
  }
  const [cr, cg, cb] = col;
  const near = (p: number) => {
    const dr = d[p * 4] - cr, dg = d[p * 4 + 1] - cg, db = d[p * 4 + 2] - cb;
    return dr * dr + dg * dg + db * db <= t2;
  };
  const stack: number[] = [];
  for (const p of seeds) if (!hit[p] && near(p)) (hit[p] = 1), stack.push(p);
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % W;
    if (x > 0 && !hit[p - 1] && near(p - 1)) (hit[p - 1] = 1), stack.push(p - 1);
    if (x < W - 1 && !hit[p + 1] && near(p + 1)) (hit[p + 1] = 1), stack.push(p + 1);
    if (p >= W && !hit[p - W] && near(p - W)) (hit[p - W] = 1), stack.push(p - W);
    if (p < W * (H - 1) && !hit[p + W] && near(p + W)) (hit[p + W] = 1), stack.push(p + W);
  }
  return hit;
}

/** Maske weichzeichnen (für weiche Kante und Kante verschieben) über die Leinwand */
function blurMask(a: Uint8ClampedArray, W: number, H: number, px: number): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const im = g.createImageData(W, H);
  for (let i = 0; i < W * H; i++) (im.data[i * 4 + 3] = 255), (im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = a[i]);
  g.putImageData(im, 0, 0);
  const o = document.createElement('canvas');
  o.width = W;
  o.height = H;
  const h = o.getContext('2d')!;
  h.filter = `blur(${px}px)`;
  h.drawImage(c, 0, 0);
  const r = h.getImageData(0, 0, W, H).data;
  const out = new Uint8ClampedArray(W * H);
  for (let i = 0; i < W * H; i++) out[i] = r[i * 4];
  return out;
}

/** fertiges Alpha: erst Kante verschieben (Weichzeichnen + Schwelle), dann weiche Kante */
function finalAlpha(a: Uint8ClampedArray, W: number, H: number, expand: number, feather: number): Uint8ClampedArray {
  let m = a;
  if (expand) {
    const b = blurMask(m, W, H, Math.abs(expand));
    // wachsen: schon wenig Deckung zählt; schrumpfen: nur fast volle Deckung
    const th = expand > 0 ? 20 : 235;
    m = new Uint8ClampedArray(W * H);
    for (let i = 0; i < W * H; i++) m[i] = b[i] >= th ? 255 : 0;
  }
  if (feather) m = blurMask(m, W, H, feather);
  return m;
}

export function Freisteller({ src, onApply, onCancel }: { src: string; onApply: (r: Result) => void; onCancel: () => void }) {
  const view = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const color = useRef<ImageData | null>(null);
  const alpha = useRef<Uint8ClampedArray | null>(null);
  const undo = useRef<Uint8ClampedArray[]>([]);
  const [size, setSize] = useState<{ W: number; H: number } | null>(null);
  const [tool, setTool] = useState<Tool>('wand');
  const [restore, setRestore] = useState(false);
  const [tol, setTol] = useState(30);
  const [brush, setBrush] = useState(30);
  const [feather, setFeather] = useState(1);
  const [expand, setExpand] = useState(0);
  const [trim, setTrim] = useState(true);
  const [bg, setBg] = useState<'check' | 'white' | 'black' | 'green'>('check');
  const [mark, setMark] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [steps, setSteps] = useState(0);
  const [err, setErr] = useState('');
  const [scale, setScale] = useState(1);
  const drag = useRef<{ x: number; y: number; last?: [number, number] } | null>(null);

  useEffect(() => {
    let off = false;
    load(src).then(
      (img) => {
        if (off) return;
        const k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
        const W = Math.max(1, Math.round(img.naturalWidth * k));
        const H = Math.max(1, Math.round(img.naturalHeight * k));
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const g = c.getContext('2d')!;
        g.drawImage(img, 0, 0, W, H);
        try {
          color.current = g.getImageData(0, 0, W, H);
        } catch {
          setErr('Dieses Bild kommt von einer fremden Seite und lässt sich hier nicht bearbeiten. Bitte erst herunterladen und als Datei einfügen.');
          return;
        }
        // vorhandene Durchsichtigkeit (schon freigestellt) bleibt
        const a = new Uint8ClampedArray(W * H);
        for (let i = 0; i < W * H; i++) a[i] = color.current.data[i * 4 + 3];
        alpha.current = a;
        setSize({ W, H });
      },
      (e) => setErr(e.message),
    );
    return () => {
      off = true;
    };
  }, [src]);

  // Maßstab: ganzes Bild im Fenster
  useEffect(() => {
    if (!size || !wrap.current) return;
    const fit = () => {
      const r = wrap.current!.getBoundingClientRect();
      setScale(Math.min(1.5, (r.width - 32) / size.W, (r.height - 32) / size.H));
    };
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [size]);

  function paint() {
    const c = view.current;
    const im = color.current;
    const a = alpha.current;
    if (!c || !im || !a || !size) return;
    const out = new ImageData(new Uint8ClampedArray(im.data), size.W, size.H);
    for (let i = 0; i < size.W * size.H; i++) out.data[i * 4 + 3] = a[i];
    c.getContext('2d')!.putImageData(out, 0, 0);
  }
  useEffect(paint, [size, steps]);

  function snapshot() {
    if (!alpha.current) return;
    undo.current.push(new Uint8ClampedArray(alpha.current));
    if (undo.current.length > 30) undo.current.shift();
  }
  const done = () => setSteps((n) => n + 1);
  const val = () => (restore ? 255 : 0);

  function pos(e: React.PointerEvent): [number, number] {
    const r = view.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * size!.W, ((e.clientY - r.top) / r.height) * size!.H];
  }
  function dab(x: number, y: number) {
    const a = alpha.current!;
    const { W, H } = size!;
    const R = brush / 2;
    const v = val();
    for (let yy = Math.max(0, Math.floor(y - R)); yy <= Math.min(H - 1, Math.ceil(y + R)); yy++)
      for (let xx = Math.max(0, Math.floor(x - R)); xx <= Math.min(W - 1, Math.ceil(x + R)); xx++) if ((xx - x) ** 2 + (yy - y) ** 2 <= R * R) a[yy * W + xx] = v;
  }
  function line(a: [number, number], b: [number, number]) {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(1, brush / 4)));
    for (let i = 1; i <= n; i++) dab(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n);
  }
  function wand(x: number, y: number) {
    const im = color.current!;
    const { W, H } = size!;
    const p = Math.floor(y) * W + Math.floor(x);
    if (p < 0 || p >= W * H) return;
    const d = im.data;
    const hit = flood(d, W, H, [p], tol * 1.6, [d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]);
    snapshot();
    const a = alpha.current!;
    const v = val();
    for (let i = 0; i < W * H; i++) if (hit[i]) a[i] = v;
    done();
  }
  function auto() {
    if (!size || !color.current) return;
    const { W, H } = size;
    const edge: number[] = [];
    for (let x = 0; x < W; x++) edge.push(x, (H - 1) * W + x);
    for (let y = 0; y < H; y++) edge.push(y * W, y * W + W - 1);
    const hit = flood(color.current.data, W, H, edge, tol * 1.6);
    snapshot();
    const a = alpha.current!;
    for (let i = 0; i < W * H; i++) if (hit[i]) a[i] = 0;
    done();
  }
  function region(m: { x0: number; y0: number; x1: number; y1: number }, keepInside: boolean) {
    const { W, H } = size!;
    const x0 = Math.min(m.x0, m.x1), x1 = Math.max(m.x0, m.x1), y0 = Math.min(m.y0, m.y1), y1 = Math.max(m.y0, m.y1);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.max(0.5, (x1 - x0) / 2), ry = Math.max(0.5, (y1 - y0) / 2);
    const a = alpha.current!;
    snapshot();
    const v = val();
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const inside = tool === 'ellipse' ? ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1 : x >= x0 && x <= x1 && y >= y0 && y <= y1;
        if (inside !== keepInside) a[y * W + x] = v;
      }
    done();
  }

  function down(e: React.PointerEvent) {
    if (!size) return;
    const [x, y] = pos(e);
    (e.target as Element).setPointerCapture(e.pointerId);
    if (tool === 'wand') return wand(x, y);
    drag.current = { x, y, last: [x, y] };
    if (tool === 'brush') {
      snapshot();
      dab(x, y);
      done();
    } else setMark({ x0: x, y0: y, x1: x, y1: y });
  }
  function move(e: React.PointerEvent) {
    if (!size) return;
    const [x, y] = pos(e);
    setCursor({ x, y });
    const d = drag.current;
    if (!d) return;
    if (tool === 'brush') {
      line(d.last!, [x, y]);
      d.last = [x, y];
      done();
    } else setMark({ x0: d.x, y0: d.y, x1: x, y1: y });
  }
  function up(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (!d || !size) return;
    if ((tool === 'box' || tool === 'ellipse') && mark) {
      const big = Math.abs(mark.x1 - mark.x0) > 3 && Math.abs(mark.y1 - mark.y0) > 3;
      if (big) region(mark, e.altKey);
      setMark(null);
    }
  }
  function back() {
    const p = undo.current.pop();
    if (p) (alpha.current = p), done();
  }
  function invert() {
    const a = alpha.current;
    if (!a) return;
    snapshot();
    for (let i = 0; i < a.length; i++) a[i] = 255 - a[i];
    done();
  }
  function reset() {
    const a = alpha.current;
    if (!a) return;
    snapshot();
    a.fill(255);
    done();
  }
  function apply() {
    const im = color.current;
    const a0 = alpha.current;
    if (!im || !a0 || !size) return;
    const { W, H } = size;
    const a = finalAlpha(a0, W, H, expand, feather);
    let x0 = 0, y0 = 0, x1 = W - 1, y1 = H - 1;
    if (trim) {
      x0 = W; y0 = H; x1 = -1; y1 = -1;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          if (a[y * W + x] > 8) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
      if (x1 < 0) return setErr('Es ist nichts mehr zu sehen. Mit „Zurückholen“ oder „Rückgängig“ wieder etwas sichtbar machen.');
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    const out = g.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = (y + y0) * W + x + x0, q = y * w + x;
        out.data[q * 4] = im.data[p * 4];
        out.data[q * 4 + 1] = im.data[p * 4 + 1];
        out.data[q * 4 + 2] = im.data[p * 4 + 2];
        out.data[q * 4 + 3] = Math.min(a[p], im.data[p * 4 + 3] || 255);
      }
    g.putImageData(out, 0, 0);
    onApply({ src: c.toDataURL('image/png'), ar: h / w });
  }

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') (e.preventDefault(), back());
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });

  const TOOLS: [Tool, string, string][] = [
    ['wand', 'Zauberstab', 'Klick in eine Fläche: alles Zusammenhängende in ähnlicher Farbe'],
    ['brush', 'Pinsel', 'Malen: entfernt oder holt zurück, je nach Wahl daneben'],
    ['box', 'Rechteck', 'Rechteck ziehen; mit Alt bleibt nur das Innere'],
    ['ellipse', 'Ellipse', 'Ellipse ziehen; mit Alt bleibt nur das Innere'],
  ];
  const k = scale;
  return createPortal(
    <div className={s.bg} role="dialog" aria-modal="true" aria-label="Freistellen">
      <div className={s.box}>
        <div className={s.bar}>
          <strong>Freistellen</strong>
          <div className="seg" role="group" aria-label="Werkzeug">
            {TOOLS.map(([t, l, h]) => (
              <button key={t} className={`btn ${tool === t ? 'on' : ''}`} onClick={() => setTool(t)} title={h}>
                {l}
              </button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Wirkung">
            <button className={`btn ${!restore ? 'on' : ''}`} onClick={() => setRestore(false)} title="Werkzeuge machen durchsichtig">
              Entfernen
            </button>
            <button className={`btn ${restore ? 'on' : ''}`} onClick={() => setRestore(true)} title="Werkzeuge holen Entferntes zurück">
              Zurückholen
            </button>
          </div>
          <button className="btn" onClick={auto} disabled={!size} title="Hintergrund, der vom Rand her zusammenhängt und ähnlich aussieht, entfernen (mit der eingestellten Toleranz)">
            Automatisch vom Rand
          </button>
          <span className="grow" />
          <button className="btn" onClick={back} disabled={!undo.current.length} title="Rückgängig (Strg+Z)">
            ↶
          </button>
          <button className="btn" onClick={onCancel}>
            Abbrechen
          </button>
          <button className="btn primary" onClick={apply} disabled={!size}>
            Übernehmen
          </button>
        </div>
        <div className={s.bar2}>
          <label title="Wie ähnlich die Farbe sein muss (Zauberstab und „Automatisch vom Rand“)">
            Toleranz <input type="range" min={2} max={100} value={tol} onChange={(e) => setTol(+e.target.value)} /> <span>{tol}</span>
          </label>
          <label title="Größe des Pinsels in Bildpunkten">
            Pinsel <input type="range" min={4} max={200} value={brush} onChange={(e) => setBrush(+e.target.value)} /> <span>{brush}</span>
          </label>
          <label title="Weiche Kante: der Rand wird beim Übernehmen weich (in Bildpunkten)">
            Weiche Kante <input type="range" min={0} max={12} value={feather} onChange={(e) => setFeather(+e.target.value)} /> <span>{feather}</span>
          </label>
          <label title="Kante nach außen (+) oder innen (−) verschieben, z. B. gegen einen hellen Saum">
            Kante <input type="range" min={-6} max={6} value={expand} onChange={(e) => setExpand(+e.target.value)} /> <span>{expand > 0 ? `+${expand}` : expand}</span>
          </label>
          <button className="btn" onClick={invert} disabled={!size} title="Sichtbares und Entferntes tauschen">
            Umkehren
          </button>
          <button className="btn" onClick={reset} disabled={!size} title="Alles wieder sichtbar">
            Alles zeigen
          </button>
          <label className={s.check}>
            <input type="checkbox" checked={trim} onChange={(e) => setTrim(e.target.checked)} /> Leere Ränder abschneiden
          </label>
          <span className="grow" />
          <span className="muted">Hintergrund:</span>
          {(['check', 'white', 'black', 'green'] as const).map((b) => (
            <button key={b} className={`${s.bgBtn} ${s['bg_' + b]} ${bg === b ? s.bgOn : ''}`} onClick={() => setBg(b)} aria-label={`Hintergrund ${b}`} title="Hintergrund zum Prüfen der Kanten" />
          ))}
        </div>
        {err && <div className="error">{err}</div>}
        <div className={s.stage} ref={wrap}>
          {size && (
            <div className={`${s.canvasWrap} ${s['bg_' + bg]}`} style={{ width: size.W * k, height: size.H * k }}>
              <canvas
                ref={view}
                width={size.W}
                height={size.H}
                style={{ width: size.W * k, height: size.H * k, cursor: tool === 'brush' ? 'none' : 'crosshair' }}
                onPointerDown={down}
                onPointerMove={move}
                onPointerUp={up}
                onPointerLeave={() => setCursor(null)}
              />
              {mark && (
                <div
                  className={`${s.mark} ${tool === 'ellipse' ? s.markRound : ''}`}
                  style={{ left: Math.min(mark.x0, mark.x1) * k, top: Math.min(mark.y0, mark.y1) * k, width: Math.abs(mark.x1 - mark.x0) * k, height: Math.abs(mark.y1 - mark.y0) * k }}
                />
              )}
              {tool === 'brush' && cursor && <div className={s.brush} style={{ left: (cursor.x - brush / 2) * k, top: (cursor.y - brush / 2) * k, width: brush * k, height: brush * k }} />}
            </div>
          )}
          {!size && !err && <p className="muted">Bild wird geladen …</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
