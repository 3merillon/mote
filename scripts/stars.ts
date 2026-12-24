/**
 * WHY: makes src/world/stars.bin, the real stars one can see without a glass: where they stand in the year 2000, how bright they
 * are and how blue or red. All of it comes from Wikidata, whose data is given to everybody (CC0). The well-known Bright Star
 * Catalogue is not used: its owner never gave leave to pass it on.
 *
 *   node scripts/stars.ts
 *
 * Six bytes a star, brightest first: right ascension and declination in 16 bits each, magnitude and colour (B - V) in 8 each.
 */
import { writeFileSync } from 'node:fs';

const FAINTEST = 6.5;
/** Wrong there on 2026-12-24: three with one number for both places, one with the wrong sign, one as bright as its faint companion. */
const LOST = new Set(['HR 3880', 'HR 6035', 'HR 2002']);
const TURNED = new Set(['HR 5959']);
const BRIGHTNESS: Record<string, number> = { 'HR 5193': 3.4 };

// Q499138: the catalogue a number is from, used to ask for naked-eye stars only. Q4892529, Q6746395: seen in green and in blue light.
const numbered = '?s p:P528 ?c . ?c ps:P528 ?hr_ ; pq:P972 wd:Q499138 .';
const PLACES = `SELECT ?s (SAMPLE(?ra_) AS ?ra) (SAMPLE(?de_) AS ?de) (MIN(?v_) AS ?v) (SAMPLE(?hr_) AS ?hr) WHERE {
  ${numbered} ?s wdt:P6257 ?ra_ ; wdt:P6258 ?de_ ; p:P1215 ?m . ?m ps:P1215 ?v_ .
  OPTIONAL { ?m pq:P1227 ?band } FILTER(!BOUND(?band) || ?band = wd:Q4892529) } GROUP BY ?s`;
const BLUE = `SELECT ?s (AVG(?v_) AS ?b) WHERE { ${numbered} ?s p:P1215 ?m . ?m ps:P1215 ?v_ ; pq:P1227 wd:Q6746395 . } GROUP BY ?s`;
// Some bright ones have no brightness in green light there: the middle of all they have will do.
const LEFT_OUT = [58, 85, 596, 707, 840, 937, 1311, 1726, 2564, 3485, 3665, 4054, 4058, 4112, 4844, 5210, 5370, 5371, 5497, 5606, 5618, 5683, 5704,
    5733, 5781, 5789, 5849, 6093, 6116, 6415, 6554, 6555, 6596, 7592, 7822, 7955, 8317, 8494, 8780, 8872, 9071, 9072];
const REST = `SELECT ?s ?hr ?ra ?de ?v WHERE { VALUES ?hr { ${LEFT_OUT.map((n) => `"HR ${n}"`).join(' ')} }
  ?s wdt:P528 ?hr ; wdt:P6257 ?ra ; wdt:P6258 ?de ; p:P1215 ?m . ?m ps:P1215 ?v . }`;

async function ask(query: string): Promise<Record<string, string>[]> {
    const answer = await fetch('https://query.wikidata.org/sparql', {
        method: 'POST', headers: { Accept: 'text/csv', 'User-Agent': 'star-table-fetch/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ query }),
    });
    if (!answer.ok) throw new Error(`Wikidata says ${answer.status}`);
    const [head, ...rows] = (await answer.text()).trim().split(/\r?\n/).map((line) => line.split(','));
    return rows.map((row) => Object.fromEntries(head!.map((name, i) => [name, row[i] ?? ''])));
}

const [places, blue, rest] = await Promise.all([ask(PLACES), ask(BLUE), ask(REST)]);
interface Star { ra: number; de: number; v: number; tint: number }
const blues = new Map(blue.map((r) => [r.s!, Number(r.b)]));
const stars = new Map<string, Star>();
const add = (r: Record<string, string>, v: number): void => {
    const b = blues.get(r.s!);
    const tint = b === undefined ? 0.4 : Math.max(-0.4, Math.min(2, b - v));
    stars.set(r.s!, { ra: Number(r.ra), de: Number(r.de) * (TURNED.has(r.hr!) ? -1 : 1), v, tint });
};
for (const r of places) if (!LOST.has(r.hr!)) add(r, BRIGHTNESS[r.hr!] ?? Number(r.v));
const several = new Map<string, Record<string, string>[]>();
for (const r of rest) several.set(r.s!, [...(several.get(r.s!) ?? []), r]);
for (const [s, all] of several) {
    if (stars.has(s)) continue;
    const v = all.map((r) => Number(r.v)).sort((x, y) => x - y);
    add(all[0]!, v[v.length >> 1]!);
}
const seen = [...stars.values()].filter((s) => s.v <= FAINTEST && [s.ra, s.de, s.v].every(Number.isFinite) && Math.abs(s.de) <= 90).sort((x, y) => x.v - y.v);
if (seen.length < 7000) throw new Error(`only ${seen.length} stars came back`);
const bytes = new DataView(new ArrayBuffer(seen.length * 6));
seen.forEach((s, i) => {
    bytes.setUint16(i * 6, Math.round(((s.ra / 360) % 1 + 1) % 1 * 65536) & 65535, true);
    bytes.setUint16(i * 6 + 2, Math.round((s.de / 180 + 0.5) * 65535), true);
    bytes.setUint8(i * 6 + 4, Math.round((s.v + 2) * 28));
    bytes.setUint8(i * 6 + 5, Math.round((s.tint + 0.5) * 100));
});
writeFileSync(new URL('../src/world/stars.bin', import.meta.url), new Uint8Array(bytes.buffer));
console.log(`${seen.length} stars, ${bytes.byteLength} bytes`);
