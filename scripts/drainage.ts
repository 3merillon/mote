/**
 * WHY: E0 and E3 of the drainage study (docs/drainage.md), on the processor only. The card is never touched here:
 * the stored ground is exported first by scripts/drainage-export.ts, and this reads the files it wrote.
 *
 *   node scripts/drainage.ts selftest            known answers, then every fault on purpose
 *   node scripts/drainage.ts synthetic           E0 end to end on adversarial synthetic sites (the harness, not the engine)
 *   node scripts/drainage.ts e0 [dir]            E0 on exported stored ground: tune, freeze, score held-out sites, decide
 *   node scripts/drainage.ts e3 [dir]            E3: on stored ground only if E0 asked for a graph; the synthetic seam always
 *   node scripts/drainage.ts scout [dir]         candidate sites in scout exports
 *   node scripts/drainage.ts files               the export's file format read back, on synthetic sites, for `e0` to run on
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Frozen, type Site, type SiteResult, PROTOCOL, decide, evaluate, forSite, tune } from '../src/check/drainage/e0.ts';
import { e3Checks, e3Faults, seamDomain } from '../src/check/drainage/e3.ts';
import { ROOF, coarsen, type Grid, random, scorable } from '../src/check/drainage/grid.ts';
import { listSites, loadSite, reliefPicture, saveSite, writeJson, writePng } from '../src/check/drainage/io.ts';
import { type Map_, domainOf, hollows, slopeArid, wet, withGraph } from '../src/check/drainage/predict.ts';
import { reference, strahler } from '../src/check/drainage/route.ts';
import { allChecks, mutants } from '../src/check/drainage/selftest.ts';
import { fixed } from '../src/check/drainage/stats.ts';

/** The world's radius, read where the engine keeps it, as src/world/ground.ts does. */
const RADIUS = Number(/const RADIUS\s*=\s*([\d.]+)/.exec(readFileSync('src/shaders/field.wgsl', 'utf8'))![1]);
import { arch, flat, hummocks, planted, pockmarked, saddle } from '../src/check/drainage/synthetic.ts';

const [command = 'selftest', folder = 'scratch/drainage/stored'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith('--')));
let failed = 0;
const line = (pass: boolean, text: string): void => { console.log(`${pass ? 'pass' : 'FAIL'}  ${text}`); if (!pass) failed++; };

function table(results: SiteResult[]): void {
    for (const r of results) {
        const a = r.references.agreement.at(-1);
        console.log(`\n${r.site} (${r.kind}, ${r.role}): ${r.columns.toLocaleString('en-GB')} columns at ${r.spacing} m, ${r.scored.toLocaleString('en-GB')} scored, `
            + `${r.unknownInflow} with unknown inflow, ${r.census.roof} roof, ${r.census.coarse} coarse, ${r.census.formula} formula; `
            + `routings agree rho ${fixed(a?.epsFlat ?? NaN)} / ${fixed(a?.epsMfd ?? NaN)} at ${r.largest} m; `
            + `${r.references.basins} closed basins; stuck ${r.references.stuck.eps}/${r.references.stuck.flat}`);
        console.log('| Map | ' + r.maps[0]!.windows.map((w) => `rho ${w.support} m (${w.windows})`).join(' | ') + ' | vs flats / MFD | trunk damp | connected | longest gap m | false divides | junctions | widening | uphill | order |');
        console.log('| --- |' + r.maps[0]!.windows.map(() => ' ---: |').join('') + ' ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |');
        for (const m of r.maps) {
            console.log(`| ${m.name} | ${m.windows.map((w) => fixed(w.rho)).join(' | ')} | ${fixed(m.vsOther.flat)} / ${fixed(m.vsOther.mfd)} | `
                + `${m.paths.cells ? fixed(m.paths.covered / m.paths.cells) : 'n/a'} | ${fixed(m.paths.connected)} | ${fixed(m.paths.longestGap, 0)} | ${m.divides.crossings} (${m.divides.excess >= 0 ? '+' : ''}${m.divides.excess}) of ${m.divides.basins} basins | `
                + `${m.junctions.found}/${m.junctions.of} (order ${m.junctions.highest}) | ${fixed(m.widening.rho)} | `
                + `${m.uphill ? `${m.uphill.uphill}/${m.uphill.reaches}` : ''} | ${m.order ? (m.order.same ? 'same' : 'DIFFERS') : ''} |`);
        }
    }
}

/** Pictures for observers: the best local map and the graph map at equal damp area, sides drawn at random, and one
 * identical pair as the A/A control. The key is written beside them; the observer must not open it. */
function blindPack(dir: string, sites: Site[], frozen: Frozen, results: SiteResult[]): void {
    const key: Record<string, { site: string; A: string; B: string }> = {};
    const draw = random(parseInt(frozen.digest, 16));
    const held = sites.filter((s) => s.role === 'held-out');
    const pairs: { site: Site; left: Map_; right: Map_ }[] = [];
    for (const s of held) {
        const g = s.grid;
        const p = forSite(frozen, g);
        const r = results.find((x) => x.site === s.name)!;
        const bestLocal = r.maps.filter((m) => m.name === 'slope and dryness' || m.name === 'hollows')
            .sort((a, b) => (b.windows.at(-1)?.rho ?? -2) - (a.windows.at(-1)?.rho ?? -2))[0]!.name;
        const hollow = hollows(g, p.hollow);
        const local = bestLocal === 'hollows' ? hollow : slopeArid(g, p.slope);
        const graph = withGraph(g, hollow, p.graph).map;
        pairs.push(draw() < 0.5 ? { site: s, left: local, right: graph } : { site: s, left: graph, right: local });
    }
    if (pairs.length) pairs.splice(Math.floor(draw() * (pairs.length + 1)), 0, { site: pairs[0]!.site, left: pairs[0]!.left, right: pairs[0]!.left });
    pairs.forEach((pair, k) => {
        const g = pair.site.grid;
        for (const [side, m] of [['A', pair.left], ['B', pair.right]] as const) {
            const pic = reliefPicture(g, wet(g, m, PROTOCOL.wetShare));
            writePng(`${dir}/blind/pair-${k + 1}-${side}.png`, pic.width, pic.height, pic.rgb);
        }
        key[`pair-${k + 1}`] = { site: pair.site.name, A: pair.left.name, B: pair.right.name };
    });
    writeJson(`${dir}/blind/_key.json`, key);
    console.log(`\n${pairs.length} pairs for observers in ${dir}/blind (one identical pair among them); the key is ${dir}/blind/_key.json`);
}

function synthSites(): Site[] {
    const as = (s: { grid: Grid; name: string }, kind: string, role: Site['role']): Site => ({ name: s.name, kind, role, grid: s.grid });
    return [
        as(planted(11), 'branching valley', 'tuning'), as(hummocks(12), 'broad valley', 'tuning'),
        as(pockmarked(13), 'pockmarked plane', 'tuning'), as(saddle(14), 'fault saddle', 'tuning'),
        as(planted(21), 'branching valley', 'held-out'), as(hummocks(22), 'broad valley', 'held-out'),
        as(pockmarked(23), 'pockmarked plane', 'held-out'), as(saddle(24), 'fault saddle', 'held-out'),
        as(flat(25), 'flat', 'held-out'), as(arch(26), 'arch', 'held-out'),
    ];
}

if (command === 'selftest') {
    const began = Date.now();
    for (const r of allChecks()) line(r.pass, `${r.name}: ${r.detail}`);
    for (const m of mutants()) line(m.caught.length > 0, `broken on purpose, ${m.fault}: ${m.caught.length ? `caught by ${m.caught.length} check(s), first "${m.caught[0]}"` : 'NOBODY NOTICED'}`);
    console.log(`\n${((Date.now() - began) / 1000).toFixed(1)} s`);
} else if (command === 'synthetic') {
    const sites = synthSites();
    const frozen = tune(sites);
    console.log(`Frozen on ${frozen.tunedOn.join(', ')}: ${JSON.stringify({ slope: frozen.slope, hollow: frozen.hollow, graph: frozen.graph })} (${frozen.digest})`);
    const results = sites.filter((s) => s.role === 'held-out').map((s) => evaluate(s, forSite(frozen, s.grid), true));
    table(results);
    const verdict = decide(results.filter((r) => r.kind !== 'flat'));
    console.log(`\nDecision on the synthetic held-out sites (flat left out, it tests the references): ${verdict.decision}. ${verdict.reasons.join('; ')}`);
    // What the harness must show, whatever the decision: each measure can pass and can fail.
    console.log('\nThe harness against its own expectations:');
    const at = (site: string, map: string) => results.find((r) => r.site.startsWith(site))!.maps.find((m) => m.name.startsWith(map))!;
    for (const r of results) {
        for (const c of ['shuffled', 'slid']) {
            const m = r.maps.find((x) => x.name === c)!;
            line(m.paths.connected < 0.2 || !Number.isFinite(m.paths.connected), `${r.site}: the ${c} control does not follow the trunks (connected ${fixed(m.paths.connected)})`);
        }
        const g = r.maps.find((m) => m.name === 'hollows and coarse graph')!;
        line(g.order?.same === true && g.order.rejected === 0, `${r.site}: the coarse graph is the same built in either order, no record refused`);
    }
    const oracle = at('planted 21', 'oracle');
    line(oracle.windows.at(-1)!.rho >= 0.6 && oracle.paths.connected >= 0.6, `planted: the oracle passes the gates (rho ${fixed(oracle.windows.at(-1)!.rho)}, connected ${fixed(oracle.paths.connected)}): the scoring can pass`);
    const sad = at('saddle 24', 'hollows'), planTruth = at('planted 21', 'oracle');
    line(sad.divides.crossings >= 1 && planTruth.divides.crossings === 0,
        `the divide measure fires over the saddle's pass (${sad.divides.crossings}, ${sad.divides.excess} beyond the reference's own map) and not for the planted routes (${planTruth.divides.crossings})`);
    const fl = results.find((r) => r.site.startsWith('flat'))!.references.agreement.at(-1)!;
    line(fl.epsFlat < PROTOCOL.gates.referencesAgree, `flat: the two D8 rules disagree (rho ${fixed(fl.epsFlat)}): "inconclusive" can be reached`);
    const pm = at('pockmarked 23', 'hollows');
    line(!(pm.windows.at(-1)!.rho >= PROTOCOL.gates.rho && pm.paths.connected >= PROTOCOL.gates.connected), `pockmarked: hollows alone do not pass the gate (rho ${fixed(pm.windows.at(-1)!.rho)}, connected ${fixed(pm.paths.connected)})`);
    const ar = results.find((r) => r.site.startsWith('arch'))!;
    line(ar.census.roof > 0 && ar.scored + ar.census.roof <= ar.columns, `arch: ${ar.census.roof} roof columns kept out of the score`);
    writeJson('scratch/drainage/synthetic/result.json', { frozen, results, verdict });
} else if (command === 'files') {
    // The reading side of the export, proved without the card: synthetic sites written as the export writes them, read
    // back, and found equal to within the 32-bit rounding the files use. Then `e0 scratch/drainage/files` runs on them.
    const dir = flags.has('--into') ? folder : 'scratch/drainage/files';
    for (const s of synthSites()) {
        const m = saveSite(dir, { name: s.name.replace(/\s+/g, '-'), kind: s.kind, role: s.role, extent: (s.grid.core.x1 - s.grid.core.x0) * s.grid.spacing, up: [0, 1, 0], east: [1, 0, 0], north: [0, 0, -1], notes: { finest: s.grid.spacing, coarsest: s.grid.spacing, overlap: 'synthetic' } }, s.grid);
        const back = loadSite(dir, `${m.name}-${m.extent / 1000}km.json`).grid;
        let worst = 0, kinds = 0;
        for (let i = 0; i < s.grid.nx * s.grid.ny; i++) {
            if (Number.isFinite(s.grid.z[i]!)) worst = Math.max(worst, Math.abs(back.z[i]! - s.grid.z[i]!));
            else if (!Number.isNaN(back.z[i]!)) worst = Infinity;
            if (back.kind[i] !== s.grid.kind[i]) kinds++;
        }
        line(worst < 1e-3 && kinds === 0 && back.nx === s.grid.nx && back.core.x0 === s.grid.core.x0, `${s.name}: read back ${worst.toExponential(1)} m apart at most, ${kinds} kinds changed`);
    }
    console.log(`Written to ${dir}; now: node scripts/drainage.ts e0 ${dir}`);
} else if (command === 'e0') {
    const files = listSites(folder);
    if (files.length === 0) { console.log(`No exported sites in ${folder}. Export them first: see docs/drainage.md.`); process.exit(2); }
    const loaded = files.map((f) => loadSite(folder, f)).filter((s) => s.manifest.role !== 'scout');
    const sites: Site[] = loaded.map(({ manifest, grid }) => ({ name: `${manifest.name} ${manifest.extent / 1000} km`, kind: manifest.kind, role: manifest.role as Site['role'], grid }));
    for (const { manifest, grid } of loaded) {
        let one = 0, all = 0;
        for (let i = 0; i < grid.nx * grid.ny; i++) if (scorable(grid, i)) one++; else all++;
        console.log(`${manifest.name} ${manifest.extent} m: ${one} scored columns, ${all} not; finest stored cell ${manifest.notes.finest} m, coarsest ${manifest.notes.coarsest} m; overlap ${manifest.notes.overlap}`);
    }
    const frozenFile = join(folder, '_frozen.json');
    let frozen: Frozen;
    if (existsSync(frozenFile) && !flags.has('--retune')) {
        frozen = JSON.parse(readFileSync(frozenFile, 'utf8')) as Frozen;
        console.log(`Parameters frozen earlier on ${frozen.tunedOn.join(', ')} (${frozen.digest}); --retune to tune again`);
    } else {
        frozen = tune(sites);
        writeJson(frozenFile, frozen);
        console.log(`Frozen on ${frozen.tunedOn.join(', ')} before any held-out site was scored: ${frozenFile}`);
    }
    const overlap = sites.filter((s) => s.role === 'held-out' && frozen.tunedOn.includes(s.name));
    if (overlap.length) { console.log(`Held-out sites were used for tuning: ${overlap.map((s) => s.name).join(', ')}`); process.exit(1); }
    const results = sites.filter((s) => s.role === 'held-out').map((s) => evaluate(s, forSite(frozen, s.grid)));
    table(results);
    const verdict = decide(results);
    console.log(`\nDecision: ${verdict.decision}. ${verdict.reasons.join('; ')}`);
    writeJson(join(folder, '_result.json'), { frozen, results, verdict });
    blindPack(folder, sites, frozen, results);
} else if (command === 'e3') {
    const seam = seamDomain();
    console.log('E3 on the designed seam (a control for the record protocol; it says nothing about the engine):');
    for (const c of e3Checks(seam.d, seam)) line(c.pass, `${c.name}: ${c.detail}`);
    for (const f of e3Faults(seam.d, seam)) line(f.caught.length > 0, `broken on purpose, ${f.fault}: ${f.caught.length ? `caught by ${f.caught.length}` : 'NOBODY NOTICED'}`);
    const resultFile = join(folder, '_result.json');
    const decision = existsSync(resultFile) ? (JSON.parse(readFileSync(resultFile, 'utf8')) as { verdict: { decision: string } }).verdict.decision : null;
    if (decision !== 'advance the graph, pending observers' && !flags.has('--anyway')) {
        console.log(`\nE3 on stored ground not run: E0 ${decision ? `decided "${decision}"` : 'has not run on stored ground'}. The seam checks above stand as a control only.`);
    } else {
        for (const f of listSites(folder)) {
            const { manifest, grid } = loadSite(folder, f);
            if (manifest.role === 'scout') continue;
            const k = Math.max(1, Math.ceil(Math.max(grid.nx, grid.ny) / 128));
            const coarse = k > 1 ? coarsen(grid, k) : grid;
            const d = { ...domainOf(coarse, Math.ceil(coarse.nx / 2)), tileY: coarse.ny };
            console.log(`\nE3 on stored ground, ${manifest.name} ${manifest.extent} m, ${coarse.nx} by ${coarse.ny} at ${coarse.spacing} m in two regions${flags.has('--anyway') ? ' (forced: E0 did not ask for it)' : ''}:`);
            for (const c of e3Checks(d, null)) line(c.pass, `${c.name}: ${c.detail}`);
        }
    }
} else if (command === 'scout') {
    for (const f of listSites(folder)) {
        const { manifest, grid, layers } = loadSite(folder, f);
        if (manifest.role !== 'scout') continue;
        const ref = reference(grid, { basinDepth: 2 * grid.spacing, basinArea: 100 * grid.spacing ** 2, sinks: false });
        const s = strahler(grid, ref.dirEps, ref.eps, 200 * grid.spacing ** 2);
        // As the export page lays columns out (export-page.ts, `direction`): rows go from north to south.
        const placeOf = (i: number): number[] => {
            const u = (i % grid.nx - (grid.nx - 1) / 2) * grid.spacing, v = ((grid.ny - 1) / 2 - Math.floor(i / grid.nx)) * grid.spacing;
            const p = [0, 1, 2].map((k) => manifest.up[k]! * RADIUS + manifest.east[k]! * u + manifest.north[k]! * v);
            const l = Math.hypot(...p);
            return p.map((c) => Number((c / l).toFixed(9)));
        };
        const xy = (i: number): string => `${((i % grid.nx - (grid.nx - 1) / 2) * grid.spacing / 1000).toFixed(2)} km east, ${(((grid.ny - 1) / 2 - Math.floor(i / grid.nx)) * grid.spacing / 1000).toFixed(2)} km north, place ${JSON.stringify(placeOf(i))}`;
        console.log(`\n${manifest.name} (${manifest.extent / 1000} km at ${grid.spacing} m):`);
        const best = s.junctions.filter((j) => scorable(grid, j)).sort((a, b) => s.order[b]! - s.order[a]! || ref.eps.area[b]! - ref.eps.area[a]!)[0];
        if (best !== undefined) console.log(`  branching valley: junction of order ${s.order[best]} at ${xy(best)}`);
        const deep = ref.basins.filter((b) => b.genuine).sort((a, b) => b.depth - a.depth)[0];
        if (deep) console.log(`  closed basin: ${deep.depth.toFixed(1)} m deep, ${(deep.area / 1e6).toFixed(2)} km2, lowest at ${xy(deep.bottom)}`);
        let high = -1, dry = -1, roofs = 0;
        for (let i = 0; i < grid.nx * grid.ny; i++) {
            if (!scorable(grid, i)) { if (grid.kind[i] === ROOF || layers[i]! > 1) roofs++; continue; }
            if (high < 0 || grid.z[i]! > grid.z[high]!) high = i;
            if (grid.arid && ref.eps.area[i]! > 1000 * grid.spacing ** 2 && (dry < 0 || grid.arid[i]! > grid.arid[dry]!)) dry = i;
        }
        if (high >= 0) console.log(`  ridge (snow if high enough): highest column ${grid.z[high]!.toFixed(0)} m at ${xy(high)}`);
        if (dry >= 0) console.log(`  dry fan candidate: driest channel column, dryness ${grid.arid![dry]!.toFixed(2)} at ${xy(dry)}`);
        console.log(`  ${roofs} columns with more than one layer (arch or overhang candidates)`);
    }
} else {
    console.log(`Unknown command ${command}: selftest, synthetic, e0, e3 or scout.`);
    process.exit(2);
}
console.log(failed === 0 ? '\nNothing failed.' : `\n${failed} failed.`);
process.exit(failed === 0 ? 0 : 1);
