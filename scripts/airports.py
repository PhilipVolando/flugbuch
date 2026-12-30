"""Erzeugt public/airports.json aus airports.csv von OurAirports (gemeinfrei).
Braucht das Paket timezonefinder. Aufruf: python3 scripts/airports.py airports.csv public/airports.json

positions: Breite, Länge und Index in zones je ICAO-Code (ohne ICAO-Code je IATA-Code), iata: ICAO-Code je IATA-Code."""
import csv, json, re, sys
from timezonefinder import TimezoneFinder

positions, iata_codes, rank = {}, {}, {}
sizes = {'large_airport': 3, 'medium_airport': 2, 'small_airport': 1, 'seaplane_base': 1}
for r in csv.DictReader(open(sys.argv[1], encoding='utf-8')):
    size = sizes.get(r['type'])
    if not size:
        continue
    pos = [round(float(r['latitude_deg']), 2), round(float(r['longitude_deg']), 2)]
    icao = next((c for c in (r['icao_code'], r['gps_code'], r['ident']) if re.fullmatch('[A-Z]{4}', c)), None)
    iata = r['iata_code'] if re.fullmatch('[A-Z]{3}', r['iata_code']) else None
    code = icao or iata
    if code and size > rank.get(code, 0):
        positions[code], rank[code] = pos, size
    if icao and iata and size > rank.get('iata ' + iata, 0):
        iata_codes[iata], rank['iata ' + iata] = icao, size
finder = TimezoneFinder()
names = {c: finder.timezone_at(lat=p[0], lng=p[1]) or 'UTC' for c, p in positions.items()}
zones = sorted(set(names.values()))
index = {z: i for i, z in enumerate(zones)}
for code, pos in positions.items():
    pos.append(index[names[code]])
json.dump({'zones': zones, 'positions': positions, 'iata': iata_codes}, open(sys.argv[2], 'w'), separators=(',', ':'), sort_keys=True)
print(len(positions), len(iata_codes))
