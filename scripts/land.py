"""Erzeugt public/land.json (Landflächen für die Karte) aus land-50m.json des Pakets world-atlas (Natural Earth, gemeinfrei).
Aufruf: python3 scripts/land.py land-50m.json public/land.json

Ergebnis: Liste von Ringen, je Ring abwechselnd Länge und Breite in Hundertstelgrad."""
import json, sys

data = json.load(open(sys.argv[1]))
(sx, sy), (tx, ty) = data['transform']['scale'], data['transform']['translate']
arcs = []
for arc in data['arcs']:
    x = y = 0
    points = []
    for dx, dy in arc:
        x, y = x + dx, y + dy
        points.append((x * sx + tx, y * sy + ty))
    arcs.append(points)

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

rings = []
for g in data['objects']['land']['geometries']:
    for polygon in g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']]:
        for ring in polygon:
            points = []
            for index in ring:
                arc = arcs[index] if index >= 0 else arcs[~index][::-1]
                points += arc[1:] if points else arc
            # Über die Datumsgrenze läuft die Länge weiter, statt von 180 auf -180 zu springen.
            line = points[:1]
            for x, y in points[1:]:
                line.append((x + round((line[-1][0] - x) / 360) * 360, y))
            if abs(line[-1][0] - line[0][0]) > 180:  # Antarktis: Ring um den Pol schließen
                line += [(line[-1][0], -90), (line[0][0], -90)]
            points = simplify(line, .04)
            if len(points) > 3:
                rings.append([round(v * 100) for p in points for v in p])
json.dump(rings, open(sys.argv[2], 'w'), separators=(',', ':'))
print(len(rings), sum(map(len, rings)) // 2)
