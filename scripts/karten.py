#!/usr/bin/env python3
"""Karten für das Fenster Infografik aus Natural Earth (gemeinfrei, https://www.naturalearthdata.com).

Aufruf: scripts/karten.py <ordner-mit-geojson>   (ne_110m_admin_0_countries, ne_50m_admin_0_countries,
ne_10m_admin_1_states_provinces aus github.com/nvkelso/natural-earth-vector/geojson)
Schreibt client/public/karten/<name>.json: {w, h, areas: [{id, name, d, x, y}]}, schon projiziert und vereinfacht.
"""
import json, math, os, sys

src = sys.argv[1]
out = os.path.join(os.path.dirname(__file__), '..', 'client', 'public', 'karten')
os.makedirs(out, exist_ok=True)

def load(n):
    with open(os.path.join(src, n + '.geojson'), encoding='utf-8') as f:
        return json.load(f)['features']

def polys(g):
    if g['type'] == 'Polygon':
        return [g['coordinates']]
    if g['type'] == 'MultiPolygon':
        return g['coordinates']
    return []

def dp_ring(pts, eps):
    """geschlossener Ring: am weitesten entfernten Punkt teilen, beide Hälften vereinfachen"""
    if len(pts) < 5:
        return pts
    x0, y0 = pts[0]
    far = max(range(len(pts)), key=lambda i: (pts[i][0] - x0) ** 2 + (pts[i][1] - y0) ** 2)
    a = dp(pts[: far + 1], eps)
    b = dp(pts[far:] + [pts[0]], eps)
    return a[:-1] + b[:-1]

def dp(pts, eps):
    """Douglas-Peucker"""
    if len(pts) < 4:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    st = [(0, len(pts) - 1)]
    while st:
        a, b = st.pop()
        ax, ay = pts[a]; bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy) or 1e-9
        best, bi = -1, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            dd = abs(dy * px - dx * py + bx * ay - by * ax) / L
            if dd > best:
                best, bi = dd, i
        if best > eps:
            keep[bi] = True
            st += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]

def area(r):
    return 0.5 * sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r)))

def centroid(r):
    A = -area(r) or 1e-9  # area() zählt andersherum
    cx = cy = 0
    for i in range(len(r)):
        x0, y0 = r[i - 1]; x1, y1 = r[i]
        c = x0 * y1 - x1 * y0
        cx += (x0 + x1) * c; cy += (y0 + y1) * c
    return cx / (6 * A), cy / (6 * A)

def build(name, feats, proj, W, eps, bbox=None, minarea=0.0):
    rings_all = []
    for f in feats:
        rs = []
        for poly in polys(f['geometry']):
            for k, ring in enumerate(poly):
                pr = [proj(lon, lat) for lon, lat in ring]
                pr = [p for p in pr if p is not None]
                if len(pr) < 3:
                    continue
                rs.append((k, pr))
        rings_all.append((f, rs))
    xs = [p[0] for _, rs in rings_all for _, r in rs for p in r]
    ys = [p[1] for _, rs in rings_all for _, r in rs for p in r]
    x0, x1, y0, y1 = (bbox if bbox else (min(xs), max(xs), min(ys), max(ys)))
    s = W / (x1 - x0)
    H = round((y1 - y0) * s, 1)
    areas = []
    for f, rs in rings_all:
        d = []
        big, bigA = None, 0
        for k, r in rs:
            q = [((x - x0) * s, (y - y0) * s) for x, y in r]
            q = dp_ring(q, eps)
            if len(q) < 3:
                continue
            a = abs(area(q))
            if a < minarea:
                continue
            if bbox and all(x < -50 or x > W + 50 or y < -50 or y > H + 50 for x, y in q):
                continue
            d.append('M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in q) + 'Z')
            if k == 0 and a > bigA:
                big, bigA = q, a
        if not d:
            continue
        p = f['properties']
        cx, cy = centroid(big) if big else (0, 0)
        areas.append({'id': p['_id'], 'name': p['_name'], 'd': ''.join(d), 'x': round(cx, 1), 'y': round(cy, 1)})
    areas.sort(key=lambda a: a['name'])
    with open(os.path.join(out, name + '.json'), 'w', encoding='utf-8') as fh:
        json.dump({'w': W, 'h': H, 'areas': areas}, fh, ensure_ascii=False, separators=(',', ':'))
    print(name, len(areas), os.path.getsize(os.path.join(out, name + '.json')))

def equal_earth(lon, lat):
    A1, A2, A3, A4 = 1.340264, -0.081106, 0.000893, 0.003796
    M = math.sqrt(3) / 2
    l, p = math.radians(lon), math.radians(lat)
    th = math.asin(M * math.sin(p))
    t2 = th * th; t6 = t2 * t2 * t2
    x = l * math.cos(th) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)))
    y = th * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))
    return (x, -y)

def laea(lon0, lat0):
    l0, p0 = math.radians(lon0), math.radians(lat0)
    def f(lon, lat):
        l, p = math.radians(lon) - l0, math.radians(lat)
        c = math.sin(p0) * math.sin(p) + math.cos(p0) * math.cos(p) * math.cos(l)
        if c < -0.2:
            return None
        k = math.sqrt(2 / (1 + c))
        return (k * math.cos(p) * math.sin(l), -k * (math.cos(p0) * math.sin(p) - math.sin(p0) * math.cos(p) * math.cos(l)))
    return f

def flat(lat0):
    c = math.cos(math.radians(lat0))
    return lambda lon, lat: (lon * c, -lat)

def a0(f):
    p = f['properties']
    iso = p.get('ISO_A2') if p.get('ISO_A2') not in (None, '-99') else p.get('ADM0_A3')
    p['_id'] = iso
    p['_name'] = p.get('NAME_DE') or p.get('NAME')
    return f

world = [a0(f) for f in load('ne_110m_admin_0_countries') if f['properties'].get('ADM0_A3') != 'ATA']
build('welt', world, equal_earth, 1000, 0.6, minarea=1.5)

eu = [a0(f) for f in load('ne_50m_admin_0_countries')]
pr = laea(12, 54)
bx = [pr(-11, 36), pr(40, 36), pr(-25, 66), pr(45, 70)]
X = [p[0] for p in bx]; Y = [pr(12, 71.5)[1], pr(12, 34.5)[1]]
build('europa', eu, pr, 1000, 0.7, bbox=(min(X) + 0.02, max(X) - 0.06, Y[0], Y[1]), minarea=4)

adm1 = load('ne_10m_admin_1_states_provinces')
for iso, name, lat in (('DE', 'deutschland', 51), ('AT', 'oesterreich', 47.5), ('CH', 'schweiz', 46.8)):
    fs = []
    for f in adm1:
        p = f['properties']
        if p.get('iso_a2') != iso:
            continue
        p['_id'] = p.get('iso_3166_2') or p.get('name')
        p['_name'] = p.get('name') if iso != 'DE' or p.get('name') != 'Bremen' else 'Bremen'
        fs.append(f)
    build(name, fs, flat(lat), 1000, 0.5, minarea=0.5)
