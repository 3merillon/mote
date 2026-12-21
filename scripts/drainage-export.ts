/**
 * WHY: E0 (docs/drainage.md) must be scored on the ground the engine has stored. That ground lives only on the card,
 * so this opens the check-only page src/check/drainage.html in Chrome, has it read each site's columns out of the
 * stored field, and writes them where `node scripts/drainage.ts e0` reads them. It draws on the card for minutes,
 * so like `npm run bench` it looks first and leaves a busy card alone.
 *
 *   node scripts/drainage-export.ts scout
 *       64 km round each known place at 128 m, role "scout", into scratch/drainage/stored. Then
 *       `node scripts/drainage.ts scout` names candidate sites, with the place to write into the sites file.
 *   node scripts/drainage-export.ts sites [file] [--only name] [--coarser k]
 *       every site in the file (default scratch/drainage/sites.json) at 1 km by 1 m, 8 km by 8 m and 64 km by 64 m,
 *       each with an eighth more on every side as halo. --coarser 4 makes the spacing four times larger, for a quick try.
 *
 * A site's role (tuning or held-out) is written down the first time it is exported (_roles.json) and may not change:
 * the split is chosen before anything is scored.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Manifest } from '../src/check/drainage/io.ts';
import type { Spec, Summary } from '../src/check/drainage/export-page.ts';
import { openPage, ready, type Page } from './chrome.ts';
import { serve } from './serve.ts';

type Vec3 = [number, number, number];
interface Planned { name: string; kind: string; role: Manifest['role']; place: Vec3 }

const OUT = 'scratch/drainage/stored';
const args = process.argv.slice(2);
function option(name: string): string | undefined {
    const k = args.indexOf(name);
    if (k < 0) return undefined;
    const value = args[k + 1];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${name}`);
    return value;
}
const command = args[0];

/** The places the checks already know (src/check/check.ts), as starting points for the scouts. */
const KNOWN: Planned[] = [
    { name: 'start', kind: 'scout', role: 'scout', place: [0.2, 0.6, -0.8] },
    { name: 'hills', kind: 'scout', role: 'scout', place: [-0.2, 0.35, -0.9] },
    { name: 'sand', kind: 'scout', role: 'scout', place: [0.1, 0.5, -0.85] },
    { name: 'mountains', kind: 'scout', role: 'scout', place: [-0.62, 0.45, 0.18] },
    { name: 'leaning', kind: 'scout', role: 'scout', place: [1230440.8, 3758763.2, -5000556.1] },
];
const EXTENTS: [number, number][] = [[1000, 1], [8000, 8], [64000, 64]];     // metres across, metres between columns

/** Percent busy, the highest of a few looks, or null where the tool is missing. As in scripts/bench.ts. */
async function load(): Promise<number | null> {
    let most = 0;
    for (let i = 0; i < 5; i++) {
        try {
            const text = execFileSync('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'], { encoding: 'utf8' });
            most = Math.max(most, Number(text.trim().split('\n')[0]));
        } catch {
            return null;
        }
        await new Promise((done) => { setTimeout(done, 300); });
    }
    return most;
}

function plan(): { sites: Planned[]; extents: [number, number][] } {
    if (command === 'scout') return { sites: KNOWN, extents: [[64000, 128]] };
    if (command !== 'sites') { console.log('Say scout or sites: see the top of scripts/drainage-export.ts.'); process.exit(2); }
    const file = args[1] && !args[1].startsWith('--') ? args[1] : 'scratch/drainage/sites.json';
    if (!existsSync(file)) { console.log(`No sites file at ${file}. Scout first, then write one: see docs/drainage.md.`); process.exit(2); }
    let sites = JSON.parse(readFileSync(file, 'utf8')) as Planned[];
    const only = option('--only');
    if (only) sites = sites.filter((s) => s.name === only);
    const k = Number(option('--coarser') ?? 1);
    if (!Number.isSafeInteger(k) || k < 1 || Math.round(1000 / k) < 1) throw new Error('Expected a positive integer spacing multiplier that leaves at least one column');
    if (!sites.length) throw new Error('No matching sites');
    const names = new Set<string>();
    for (const s of sites) {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(s.name) || names.has(s.name)) throw new Error(`Invalid or repeated site name: ${s.name}`);
        names.add(s.name);
        if (!Array.isArray(s.place) || s.place.length !== 3 || !s.place.every(Number.isFinite) || !Math.hypot(...s.place)) throw new Error(`Invalid direction for ${s.name}`);
        if (s.role !== 'tuning' && s.role !== 'held-out') { console.log(`${s.name}: role must be tuning or held-out`); process.exit(2); }
    }
    // The split is fixed before anything is scored.
    const rolesFile = join(OUT, '_roles.json');
    const roles = existsSync(rolesFile) ? JSON.parse(readFileSync(rolesFile, 'utf8')) as Record<string, string> : {};
    for (const s of sites) {
        if (roles[s.name] && roles[s.name] !== s.role) {
            console.log(`${s.name} was exported as ${roles[s.name]} and is now ${s.role}: the split may not change. Remove ${rolesFile} only to start again from nothing.`);
            process.exit(2);
        }
        roles[s.name] = s.role;
    }
    mkdirSync(OUT, { recursive: true });
    writeFileSync(rolesFile, JSON.stringify(roles, null, 1));
    return { sites, extents: EXTENTS.map(([e, s]) => [e, s * k]) };
}

async function pull(page: Page, name: string, part: string): Promise<Buffer> {
    const size = await page.evaluate<number>(`window.drainage.size(${JSON.stringify(name)}, ${JSON.stringify(part)})`);
    const pieces: Buffer[] = [];
    const piece = 3 << 20;
    for (let from = 0; from < size; from += piece) {
        const text = await page.evaluate<string>(`window.drainage.take(${JSON.stringify(name)}, ${JSON.stringify(part)}, ${from}, ${Math.min(size, from + piece)})`);
        pieces.push(Buffer.from(text, 'base64'));
    }
    return Buffer.concat(pieces);
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };

const { sites, extents } = plan();
const before = await load();
if (before !== null && before > 20) {
    console.log(`The card is ${before} % busy with something else, so nothing was exported.`);
    process.exit(2);
}
mkdirSync(OUT, { recursive: true });
const server = await serve();
let failed = 0;
try {
    const page = await openPage(`${server.url}src/check/drainage.html`, { width: 1024, height: 1024 });
    try {
        await ready(page, 300);
        for (const site of sites) {
            for (const [extent, spacing] of extents) {
                const core = Math.round(extent / spacing);
                const halo = Math.round(core / 8);
                const n = core + 2 * halo;
                const name = `${site.name}-${extent / 1000}km`;
                const spec: Spec = { name, place: site.place, spacing, nx: n, ny: n };
                const began = Date.now();
                const summary = await page.evaluate<Summary>(`window.drainage.measure(${JSON.stringify(spec)})`, 3 * 3600_000);
                const files = { top: `${name}.top.f32`, kind: `${name}.kind.u8`, arid: `${name}.arid.f32`, cell: `${name}.cell.f32`, layers: `${name}.layers.u8` };
                for (const [part, file] of Object.entries(files)) writeFileSync(join(OUT, file), await pull(page, name, part));
                await page.evaluate(`window.drainage.forget(${JSON.stringify(name)})`);
                const up = unit(site.place);
                const pole: Vec3 = Math.abs(up[1]) > 0.999 ? [1, 0, 0] : [0, 1, 0];
                const east = unit(cross(pole, up));
                const manifest: Manifest = {
                    name: site.name, kind: site.kind, role: site.role, extent, spacing, nx: n, ny: n,
                    core: { x0: halo, y0: halo, x1: halo + core, y1: halo + core },
                    up, east, north: cross(up, east), base: summary.base, files, notes: summary.notes,
                };
                writeFileSync(join(OUT, `${name}.json`), JSON.stringify(manifest, null, 1));
                const errors = await page.evaluate<string[]>('window.drainage.errors()');
                const n1 = summary.notes;
                console.log(`${name}: ${n1.one} one layer, ${n1.roof} roofed, ${n1.coarse} coarser than ${spacing} m, ${n1.formula} formula, ${n1.noData} nothing; `
                    + `cells ${n1.finest} to ${n1.coarsest} m; ${n1.overlap}; ${summary.views} views, ${summary.unsettled} unsettled; ${((Date.now() - began) / 1000).toFixed(0)} s`);
                // One level of the stored field read from two views is one field: it should agree to the rounding of halves.
                if (Number(n1.sameLevelMost) > 0.05 * spacing) console.log(`  LOOK: two views of one level disagree by up to ${Number(n1.sameLevelMost).toFixed(2)} m; the stored field changed between them`);
                if (errors.length || page.trouble.length) { failed++; console.log(`  the card or the page complained: ${[...errors, ...page.trouble].join(' | ')}`); }
            }
        }
    } finally {
        await page.close();
    }
} finally {
    await server.close();
}
console.log(failed ? `${failed} exports had trouble.` : `Written to ${OUT}.`);
process.exit(failed ? 1 : 0);
