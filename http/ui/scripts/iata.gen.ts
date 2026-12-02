// Regenerates src/data/iata.json from OurAirports (public domain): code -> [city, ISO country].
// Run: node --experimental-strip-types scripts/iata.gen.ts [airports.csv]
import { readFileSync, writeFileSync } from "node:fs";

const SRC = "https://davidmegginson.github.io/ourairports-data/airports.csv";
const RANK: Record<string, number> = { large_airport: 3, medium_airport: 2, small_airport: 1 };

// IATA metropolitan-area codes are not airports, so OurAirports lacks them; Google uses some (par, mil).
const METRO: Record<string, [string, string]> = {
  BER: ["Berlin", "DE"], BJS: ["Beijing", "CN"], BUE: ["Buenos Aires", "AR"], BUH: ["Bucharest", "RO"],
  CHI: ["Chicago", "US"], DTT: ["Detroit", "US"], JKT: ["Jakarta", "ID"], LON: ["London", "GB"],
  MIL: ["Milan", "IT"], MOW: ["Moscow", "RU"], NYC: ["New York", "US"], OSA: ["Osaka", "JP"],
  PAR: ["Paris", "FR"], RIO: ["Rio de Janeiro", "BR"], ROM: ["Rome", "IT"], SAO: ["São Paulo", "BR"],
  SEL: ["Seoul", "KR"], STO: ["Stockholm", "SE"], TYO: ["Tokyo", "JP"], WAS: ["Washington", "US"],
  YMQ: ["Montreal", "CA"], YTO: ["Toronto", "CA"],
};

// RFC 4180 rows: quoted fields may hold commas, newlines and "" escapes.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") row.push(field), (field = "");
    else if (ch === "\n") row.push(field), rows.push(row), (row = []), (field = "");
    else if (ch !== "\r") field += ch;
  }
  if (field || row.length) row.push(field), rows.push(row);
  return rows;
}

const text = process.argv[2] ? readFileSync(process.argv[2], "utf8") : await (await fetch(SRC)).text();
const [head, ...rows] = parseCsv(text);
const col = (n: string) => {
  const i = head.indexOf(n);
  if (i < 0) throw new Error(`airports.csv has no ${n} column`);
  return i;
};
const [TYPE, NAME, COUNTRY, CITY, IATA] = ["type", "name", "iso_country", "municipality", "iata_code"].map(col);

const best = new Map<string, { rank: number; place: [string, string] }>();
for (const r of rows) {
  const code = r[IATA]?.trim().toUpperCase();
  const rank = RANK[r[TYPE]] ?? 0;
  if (!code || !/^[A-Z]{3}$/.test(code) || r[TYPE] === "closed") continue;
  if ((best.get(code)?.rank ?? -1) >= rank) continue;
  best.set(code, { rank, place: [r[CITY] || r[NAME], r[COUNTRY]] });
}
for (const [code, place] of Object.entries(METRO)) if (!best.has(code)) best.set(code, { rank: 0, place });
const out = Object.fromEntries([...best].sort().map(([code, { place }]) => [code.toLowerCase(), place]));

if (out.svo?.[0] !== "Moscow" || out.fra?.[1] !== "DE") throw new Error("unexpected data: " + JSON.stringify([out.svo, out.fra]));
writeFileSync(new URL("../src/data/iata.json", import.meta.url), JSON.stringify(out));
console.log(`${Object.keys(out).length} codes`);
