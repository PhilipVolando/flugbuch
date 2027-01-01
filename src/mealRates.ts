/*
 * Pauschbeträge für Verpflegungsmehraufwendungen in Euro: voller Tag, dann An- und Abreisetag oder mehr als 8 Stunden.
 * Quelle: BMF-Schreiben vom 5.12.2025, GZ IV C 5 - S 2353/00094/007/012 (2026), und vom 22.12.2026, GZ IV C 5 - S 2353/00094/008/010 (2027); Inland § 9 Abs. 4a EStG.
 * Schlüssel ist der Anfang des ICAO-Codes, der längste passende gilt. Städte mit eigenem Satz stehen mit ganzem Code da.
 */
const rates2026 = `
ED ET 28 14
HE 50 33|HA 44 29|FG LC SA 42 28|LA OI UA UK LZ FMM FMN FMS VN 33 22|DA 47 32|FN 40 27|UD 29 20|UB HR HT FI SC 44 29
Y 57 38|YSCB 74 49|OB HK ZB ZG ZH ZL ZP ZS ZU ZW ZY GO EY 48 32|ZBAA ZBAD 57 38|VHHH 83 56
VG SL DG HH MG MN LD EV 46 31|TB 54 36|FE FC 53 36|EB LL LM AY GU 59 40|DB FB GB DT SU MM 40 27|VQ LW LY 27 18|LQ LP LH LK 32 21
SB SD SI SJ SN SS SW 46 31|SBBR 51 34|SBGL SBRJ 69 46|WBSB WA WI WQ WR HU UG 45 30|LB LR LJ GV FL 38 25|DF MK RK EE NSFA SG 39 26|MH OJ GF 57 38
MR DI 60 40|EK BG EN 75 50|MD LO 50 33|HB 58 39|HD 77 52|SE 27 18|MS GL FZ 65 44|NF GG 32 21|NFT 29 20|EF C 54 36|CYOW 62 41|CYVR 63 42
LF FME FMCZ TF SO NT NW 53 36|LFPG LFPO LFPB 58 39|FO EI OO 64 43|LG VC GC VT DX WM WBG WBK VV FP 36 24|LGAV 40 27
VA VE VI VO 22 15|VOBL 42 28|VECC 32 21|VABB 53 36|VIDP 46 31|BI 62 41|LI FT GA DR VD 42 28|LIRF LIRA 48 32
RJ RO 33 22|RJTT RJAA 50 33|FK OE 56 37|OEJN 57 38|UCF 35 24|OT OM 81 54|SK LE GE EP 34 23|BK 24 16|MU HJ PTRO FQ RC SV 51 34
OK FV EL 63 42|VL GQ 35 24|FX 28 19|OL 69 46|FW OP MP RP PT GM 41 28|VR LS 70 47|LSZB 82 55|PK 45 30|LU 26 17|LN DN EG SP LX MB MW TX 52 35
LYPG LYTV 32 21|VY ZM 23 16|FY 28 19|NZ EH TN 58 39|EPWA EPMO 40 27
UE UH UI UL UN UO UR US UU UW UMKK 28 19|UUEE UUDD UUWW 30 20|UM 21 14|ES 66 44|WS 71 48|LEMD 42 28|LEPA 44 29
FA 29 20|FACT 33 22|FAOR FALA 36 24|UTA 28 19|UTD 27 18|UT 32 21|TT TA TD TG TK TL TV SY SM 66 44|LT 24 16|LTAC 32 21|LTBJ 44 29
K PA PH TI TJ 59 40|KATL 77 52|KBOS 63 42|KORD KMDW 65 44|KIAH KHOU 62 41|KLAX 64 43|KMIA 65 44|KJFK KLGA 66 44|KSFO 59 40|KIAD KDCA 66 44
EGLL EGKK EGLC EGSS EGGW 66 44|MY MZ FS MT OR OA OS OY 63 42
`
const rates2027 = `
UM 21 14|VA VE VI VO BK FX 22 15|GG VY ZM 23 16|FA LT 24 16|HE 26 17|SL VQ UTD 27 18|ED ET 28 14|FY UE UH UI UL UN UO UR US UU UW UMKK UTA 28 19
UD NFT 29 20|UB GB LY UUEE UUDD UUWW 30 20|LQ NF VECC UT LTAC 32 21|LA OI UA UK FMM FMN FMS VN NSFA RJ RO LU 33 22|SK LE GE EP FACT 34 23
LW OJ SE UCF VL GQ 35 24|HR EB VC GC VT DX VV FP 36 24|HT LB LR GV LYPG LYTV 38 25|AY DF MK RK EE SG 39 26|FN DB FB DT SU MM FL EPWA EPMO 40 27
LK MH OP RP PT GM 41 28|FG SA WM WBG WBK VOBL LI FT GA VD LEMD 42 28|HA FI SC LEPA LTBJ 44 29|WBSB WA WI WQ WR HU UG PK 45 30
LZ VG DG HH MG LD EV SB SD SI SJ SN SS SW VIDP 46 31|LG 47 32|HK ZB ZG ZH ZL ZP ZS ZU ZW ZY GO EY LIRF LIRA 48 32
LJ MD LO RJTT RJAA EL MY MZ FS MT OR OA OS OY FW 50 33|SBBR MU HJ PTRO FQ RC SV 51 34|DN SP 52 35|FE FC LP VABB 53 36|TB EF C MP 54 36|FK 56 37
Y ZBAA ZBAD LH GF K PA PH TI TJ 57 38|OB HB NZ EH TN 58 39|DA LL LM GU 59 40|MR DI OE 60 40|CYOW LN 62 41|CYVR OK FV 63 42|FO EI OO 64 43|GL 65 44
FZ LF FME FMCZ TF SO NT NW TT TA TD TG TK TL TV SY SM 66 44|MN 68 45|SBGL SBRJ DR OL 69 46|LC VR LS KATL 70 47|WS 71 48|KIAD KDCA 72 48|YSCB 74 49
EN 75 50|HD MS ES 77 52|EK BG 80 53|OT OM 81 54|LSZB 82 55|VHHH 83 56|EG LX MB MW TX KIAH KHOU 86 57|KJFK KLGA 87 58|KORD KMDW 94 63|BI KBOS 104 69
KLAX 105 70|KSFO 106 71
`

/** Stadtcodes, die für mehrere Flughäfen stehen. */
const cities: Record<string, string> = {
  YTO: 'CYYZ', NYC: 'KJFK', WAS: 'KIAD', CHI: 'KORD', LON: 'EGLL', PAR: 'LFPG', MIL: 'LIMC', ROM: 'LIRF', TYO: 'RJTT', OSA: 'RJBB',
  SAO: 'SBGR', RIO: 'SBGL', BUE: 'SAEZ', MOW: 'UUEE', SEL: 'RKSI', BJS: 'ZBAA', STO: 'ESSA', TCI: 'GCTS', BER: 'EDDB',
}

/** Beträge in Cent. */
export interface Rate { full: number; part: number }
const parse = (text: string) => {
  const table = new Map<string, Rate>()
  for (const entry of text.trim().split(/[|\n]/)) {
    const words = entry.split(' ')
    const [full, part] = words.splice(-2).map(n => Number(n) * 100)
    for (const code of words) table.set(code, { full, part })
  }
  return table
}
const tables: Record<string, Map<string, Rate>> = { 2026: parse(rates2026), 2027: parse(rates2027) }

export const germany: Rate = { full: 2800, part: 1400 }

/** Amtlicher Satz für einen Ort (IATA- oder ICAO-Code). Ohne Ort gilt das Inland. Ohne Ergebnis für Jahre ohne Tabelle und unbekannte Orte. */
export function mealRate(place: string, date: string, iata: Record<string, string>): Rate | undefined {
  const key = place.trim().toUpperCase()
  if (!key) return germany
  const icao = cities[key] ?? iata[key] ?? (key.length === 4 ? key : '')
  if (/^E[DT]/.test(icao)) return germany
  const table = tables[date.slice(0, 4)]
  if (!table) return undefined
  for (let n = icao.length; n > 0; n--) {
    const rate = table.get(icao.slice(0, n))
    if (rate) return rate
  }
  return undefined
}
