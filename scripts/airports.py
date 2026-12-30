"""Erzeugt public/airports.json aus airports.csv von OurAirports (gemeinfrei).
Aufruf: python3 scripts/airports.py airports.csv public/airports.json"""
import csv, json, re, sys

result, rank = {}, {}
sizes = {'large_airport': 3, 'medium_airport': 2, 'small_airport': 1, 'seaplane_base': 1}
for r in csv.DictReader(open(sys.argv[1], encoding='utf-8')):
    size = sizes.get(r['type'])
    if not size:
        continue
    pos = [round(float(r['latitude_deg']), 2), round(float(r['longitude_deg']), 2)]
    icao = next((c for c in (r['icao_code'], r['gps_code'], r['ident']) if re.fullmatch('[A-Z]{4}', c)), None)
    iata = r['iata_code'] if re.fullmatch('[A-Z]{3}', r['iata_code']) else None
    for code in (icao, iata):
        if code and size > rank.get(code, 0):
            result[code], rank[code] = pos, size
json.dump(result, open(sys.argv[2], 'w'), separators=(',', ':'), sort_keys=True)
print(len(result))
