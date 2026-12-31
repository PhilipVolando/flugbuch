"""Erzeugt public/details.json (Flüsse, Seen, Grenzen und Städte für die Karte im Flugeintrag) aus Natural Earth 1:10m (gemeinfrei).
Aufruf: python3 scripts/details.py ORDNER public/details.json
Im Ordner liegen die GeoJSON-Dateien ne_10m_rivers_lake_centerlines, ne_10m_lakes, ne_10m_admin_0_boundary_lines_land
und ne_10m_populated_places_simple.

Ergebnis: rivers, lakes und borders als Listen von Linien, je Linie abwechselnd Länge und Breite in Hundertstelgrad;
cities als Liste von [Name, Länge, Breite, Rang], wichtige Städte zuerst."""
import json, os, sys

sys.setrecursionlimit(20_000)


def features(name):
    with open(os.path.join(sys.argv[1], f'ne_10m_{name}.geojson'), encoding='utf-8') as f:
        return json.load(f)['features']


def simplify(p, tolerance):
    """Douglas-Peucker."""
    if len(p) < 3:
        return p
    (ax, ay), (bx, by) = p[0], p[-1]
    dx, dy = bx - ax, by - ay
    length = (dx * dx + dy * dy) ** .5
    def off(q):
        return abs(dx * (q[1] - ay) - dy * (q[0] - ax)) / length if length else ((q[0] - ax) ** 2 + (q[1] - ay) ** 2) ** .5
    i = max(range(1, len(p) - 1), key=lambda i: off(p[i]))
    if off(p[i]) <= tolerance:
        return [p[0], p[-1]]
    return simplify(p[:i + 1], tolerance)[:-1] + simplify(p[i:], tolerance)


def flat(points, least):
    out = []
    for x, y, *_ in simplify([tuple(p[:2]) for p in points], .01):
        point = [round(x * 100), round(y * 100)]
        if out[-2:] != point:
            out += point
    return [out] if len(out) >= 2 * least else []


def lines(geometry):
    parts = geometry['coordinates'] if geometry['type'].startswith('Multi') else [geometry['coordinates']]
    return [line for part in parts for line in flat(part, 2)]


def outlines(geometry):
    parts = geometry['coordinates'] if geometry['type'] == 'MultiPolygon' else [geometry['coordinates']]
    return [line for part in parts for line in flat(part[0], 4)]


cities = [(f['properties']['scalerank'], f['properties']['name'], *f['geometry']['coordinates'][:2]) for f in features('populated_places_simple')]
result = {
    'rivers': [line for f in features('rivers_lake_centerlines') if f['properties']['scalerank'] < 10 for line in lines(f['geometry'])],
    'lakes': [line for f in features('lakes') if f['properties']['scalerank'] < 9 for line in outlines(f['geometry'])],
    'borders': [line for f in features('admin_0_boundary_lines_land') for line in lines(f['geometry'])],
    'cities': [[name, round(lon * 100), round(lat * 100), rank] for rank, name, lon, lat in sorted(cities)],
}
with open(sys.argv[2], 'w', encoding='utf-8') as f:
    json.dump(result, f, ensure_ascii=False, separators=(',', ':'))
print({key: len(value) for key, value in result.items()})
