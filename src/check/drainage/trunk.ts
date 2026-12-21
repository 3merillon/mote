/**
 * WHY: the report's strongest hypothesis (design B) is that neighbouring regions can share one record of where a
 * stream crosses between them, with its flow and its sediment, so that each region can be made, let go and made again
 * on its own while the channel stays continuous. This is that idea in its smallest testable form, on a coarse
 * planning raster, with nothing of the engine in it:
 *
 *  - heights are quantised to whole centimetres and every tie is broken by the cell's own number, never by the order
 *    in which things were built;
 *  - each region floods its own cells from its rim (Priority-Flood, as in Barnes 2016 for rasters too large for one
 *    pass) and exports only the lowest spill between rim labels; one small global solve over those labels gives every
 *    region the level its depressions fill to;
 *  - flats, discharge and sediment cross a seam only as records: who exported them, where, at what height, how much,
 *    and a version that is the hash of all of that. A record is accepted by the receiving side only if its own view
 *    of the shared inputs agrees with it, and never through a column that has a roof over it.
 *
 * Everything sums in whole units, so results are identical bit for bit whatever the order. Used by E0 for its
 * coarse graph and by E3 for its tests (docs/drainage.md). Written for this project from the papers.
 */
import { DIST, DX, DY, digestText } from './grid.ts';
import { fault } from './faults.ts';
import { Heap } from './route.ts';

export const UNKNOWN = 2147483647;      // a quantised height nobody knows: water that gets there leaves the domain
const OUTSIDE = -1;                     // the label of everything beyond the domain

export interface Domain {
    readonly nx: number;
    readonly ny: number;
    /** Quantised height of each cell, centimetres, or UNKNOWN. */
    readonly q: Int32Array;
    /** Cells under a roof (more than one layer of ground): no crossing is published through them. */
    readonly roof: Uint8Array;
    /** Water and sediment each cell yields a tick, in whole units. */
    readonly runoff: Int32Array;
    readonly yield_: Int32Array;
    /** Regions are tiles of this many cells. */
    readonly tileX: number;
    readonly tileY: number;
}

export function regionOf(d: Domain, i: number): number {
    const x = i % d.nx, y = (i - x) / d.nx;
    return Math.floor(y / d.tileY) * Math.ceil(d.nx / d.tileX) + Math.floor(x / d.tileX);
}
export function regionCount(d: Domain): number { return Math.ceil(d.nx / d.tileX) * Math.ceil(d.ny / d.tileY); }
function cellsOf(d: Domain, r: number): number[] {
    const across = Math.ceil(d.nx / d.tileX);
    const x0 = (r % across) * d.tileX, y0 = Math.floor(r / across) * d.tileY;
    const out: number[] = [];
    for (let y = y0; y < Math.min(d.ny, y0 + d.tileY); y++) for (let x = x0; x < Math.min(d.nx, x0 + d.tileX); x++) out.push(y * d.nx + x);
    return out;
}
/** Neighbour of cell i in direction k, or -2 off the domain. */
function step(d: Domain, i: number, k: number): number {
    const x = i % d.nx + DX[k]!, y = Math.floor(i / d.nx) + DY[k]!;
    return x < 0 || y < 0 || x >= d.nx || y >= d.ny ? -2 : y * d.nx + x;
}
const known = (d: Domain, i: number): boolean => i >= 0 && d.q[i] !== UNKNOWN;

/** A rim cell: next to another region, the domain's edge, or a cell nobody knows. */
function onRim(d: Domain, i: number, r: number): boolean {
    for (let k = 0; k < 8; k++) { const m = step(d, i, k); if (!known(d, m) || regionOf(d, m) !== r) return true; }
    return false;
}

/** What a region exports after flooding itself: the lowest spill between each pair of labels it can see. */
export interface Spills { region: number; edges: [number, number, number][]; version: string }

/** What a region keeps between the global solve and its own finish. It is all made again from the shared inputs. */
interface Local { label: Map<number, number>; level: Map<number, number> }

function flood(d: Domain, r: number, leftover?: Map<string, number>): { local: Local; spills: Spills; best: Map<string, number> } {
    const cells = cellsOf(d, r).filter((i) => known(d, i));
    const local: Local = { label: new Map(), level: new Map() };
    const heap = new Heap(64);
    // A fault for the tests: a region that keeps the spills of the region built before it.
    const best = fault('order-leak') && leftover ? leftover : new Map<string, number>();
    const spill = (a: number, b: number, e: number): void => {
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        const old = best.get(key);
        if (old === undefined || e < old) best.set(key, e);
    };
    for (const i of cells) {
        if (!onRim(d, i, r)) continue;
        local.label.set(i, i); local.level.set(i, d.q[i]!); heap.push(i, d.q[i]!);
        for (let k = 0; k < 8; k++) {
            const m = step(d, i, k);
            if (!known(d, m)) spill(i, OUTSIDE, d.q[i]!);
            else if (regionOf(d, m) !== r) spill(i, m, Math.max(d.q[i]!, d.q[m]!));    // m is a rim cell there, labelled by itself
        }
    }
    const done = new Set<number>();
    while (heap.size > 0) {
        const c = heap.pop();
        if (done.has(c)) continue;
        done.add(c);
        for (let k = 0; k < 8; k++) {
            const m = step(d, c, k);
            if (!known(d, m) || regionOf(d, m) !== r) continue;
            const lm = local.label.get(m);
            if (lm === undefined) {
                local.label.set(m, local.label.get(c)!);
                local.level.set(m, Math.max(d.q[m]!, local.level.get(c)!));
                heap.push(m, local.level.get(m)!);
            } else if (lm !== local.label.get(c)) {
                spill(local.label.get(c)!, lm, Math.max(d.q[c]!, d.q[m]!));
            }
        }
    }
    const edges = [...best.entries()].map(([key, e]) => { const [a, b] = key.split(',').map(Number); return [a!, b!, e] as [number, number, number]; })
        .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    return { local, best, spills: { region: r, edges, version: digestText(JSON.stringify(edges)) } };
}

/** The level each rim label fills to: the lowest path of spills to the outside, highest spill on the way (minimax). */
export function solveLevels(all: readonly Spills[]): Map<number, number> {
    const adj = new Map<number, [number, number][]>();
    const add = (a: number, b: number, e: number): void => { (adj.get(a) ?? adj.set(a, []).get(a)!).push([b, e]); };
    for (const s of all) for (const [a, b, e] of s.edges) { add(a, b, e); add(b, a, e); }
    const level = new Map<number, number>([[OUTSIDE, -UNKNOWN]]);
    // Labels from -1 upwards: shift by one so the heap can hold them.
    const heap = new Heap(64);
    heap.push(0, -UNKNOWN);
    const done = new Set<number>();
    while (heap.size > 0) {
        const id = heap.pop() - 1;
        if (done.has(id)) continue;
        done.add(id);
        for (const [m, e] of adj.get(id) ?? []) {
            const w = Math.max(level.get(id)!, e);
            if (!done.has(m) && (!level.has(m) || w < level.get(m)!)) { level.set(m, w); heap.push(m + 1, w); }
        }
    }
    return level;
}

export interface Crossing {
    from: number; to: number;           // cells either side of the seam
    owner: number;                      // the region `from` lies in: one owner for each crossing
    fromLevel: number; toLevel: number; // filled heights, centimetres
    cells: number; water: number; sediment: number;
    version: string;
}
const crossingVersion = (c: Omit<Crossing, 'version'>): string =>
    digestText(`${c.from},${c.to},${c.owner},${c.fromLevel},${c.toLevel},${c.cells},${c.water},${c.sediment}`);

/** Water that reached a seam under a roof. A raster cannot say which floor it runs on, so it goes no further. */
export interface Unresolved { from: number; to: number; cells: number; water: number; sediment: number }

/** One region, finished: its filled heights, directions and flows. Directions: 0-7, -1 leaves the domain. */
export interface Finished {
    region: number;
    cells: number[];
    filled: Map<number, number>;
    dir: Map<number, number>;
    flat: Map<number, number>;          // steps to the way off a flat, for cells on one
    cellsUp: Map<number, number>;       // contributing cells
    water: Map<number, number>;
    sediment: Map<number, number>;
    exports: Crossing[];
    unresolved: Unresolved[];           // crossings that would pass under a roof: held, and said so
}

/** The filled height of any cell as its own region would give it, for cells this region can see across its rim. */
function filledOf(d: Domain, local: Local | null, levels: Map<number, number>, i: number): number {
    if (local && local.level.has(i)) return Math.max(local.level.get(i)!, levels.get(local.label.get(i)!) ?? UNKNOWN);
    return Math.max(d.q[i]!, levels.get(i) ?? UNKNOWN);       // a rim cell of another region: its own label
}

/** Steps to the way off a flat, from flats in this region and those its neighbours exported at their rims. */
function flats(d: Domain, r: number, cells: number[], fill: (i: number) => number, imported: Map<number, number>): Map<number, number> {
    const dist = new Map<number, number>();
    const exit = (i: number): boolean => {
        for (let k = 0; k < 8; k++) {
            const m = step(d, i, k);
            if (!known(d, m)) return true;
            if (fill(m) < fill(i)) return true;
        }
        return false;
    };
    let front: [number, number][] = [];
    for (const i of cells) if (exit(i)) front.push([i, 0]);
    for (const i of cells) {
        for (let k = 0; k < 8; k++) {
            const m = step(d, i, k);
            if (!known(d, m) || regionOf(d, m) === r || fill(m) !== fill(i)) continue;
            const v = imported.get(m);
            if (v !== undefined) front.push([i, v + 1]);
        }
    }
    // Unit steps from sources at different distances: settle them in order of distance, then cell.
    front.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const queue = new Heap(64);
    for (const [i, v] of front) queue.push(i, v);
    while (queue.size > 0) {
        const c = queue.pop();
        const v = queue.lastKey;
        if (dist.has(c)) continue;
        dist.set(c, v);
        for (let k = 0; k < 8; k++) {
            const m = step(d, c, k);
            if (!known(d, m) || regionOf(d, m) !== r || dist.has(m) || fill(m) !== fill(c)) continue;
            queue.push(m, v + 1);
        }
    }
    return dist;
}

function directions(d: Domain, cells: number[], fill: (i: number) => number, flat: (i: number) => number | undefined): Map<number, number> {
    const dir = new Map<number, number>();
    for (const i of cells) {
        let best = -1, steep = 0, edge = false;
        for (let k = 0; k < 8; k++) {
            const m = step(d, i, k);
            if (!known(d, m)) { edge = true; continue; }
            const drop = (fill(i) - fill(m)) / DIST[k]!;
            if (drop > steep) { steep = drop; best = k; }
        }
        if (best < 0 && !edge) {
            let near = flat(i) ?? UNKNOWN;
            for (let k = 0; k < 8; k++) {
                const m = step(d, i, k);
                if (!known(d, m) || fill(m) !== fill(i)) continue;
                const v = flat(m);
                if (v !== undefined && v < near) { near = v; best = k; }
            }
        }
        dir.set(i, best);
    }
    return dir;
}

/** The whole build, region by region in the order given. Each region reads only the shared inputs and the records. */
export interface Build {
    spills: Spills[];
    levels: Map<number, number>;
    regions: Finished[];
    crossings: Crossing[];
    rejected: string[];
    rounds: number;
    digest: string;
}

export function build(d: Domain, order: readonly number[] = Array.from({ length: regionCount(d) }, (_, r) => r)): Build {
    const locals = new Map<number, Local>();
    const spills: Spills[] = [];
    let last: Map<string, number> | undefined;
    for (const r of order) {
        const f = flood(d, r, last);
        locals.set(r, f.local); spills.push(f.spills); last = f.best;
    }
    spills.sort((a, b) => a.region - b.region);
    const levels = solveLevels(spills);
    const fillOf = (r: number) => (i: number): number => filledOf(d, regionOf(d, i) === r ? locals.get(r)! : null, levels, i);

    // Flats crossing a seam: rounds of exchanging rim distances, each round from the last round's records only.
    let rim = new Map<number, number>();
    let dists = new Map<number, Map<number, number>>();
    let rounds = 0;
    for (; rounds < 4 * regionCount(d) + 8; rounds++) {
        const next = new Map<number, number>();
        const now = new Map<number, Map<number, number>>();
        for (const r of order) {
            const cells = cellsOf(d, r).filter((i) => known(d, i));
            const dist = flats(d, r, cells, fillOf(r), rim);
            now.set(r, dist);
            for (const i of cells) if (onRim(d, i, r) && dist.has(i)) next.set(i, dist.get(i)!);
        }
        dists = now;
        const same = next.size === rim.size && [...next].every(([k, v]) => rim.get(k) === v);
        rim = next;
        if (same) break;
    }
    // A region knows its own flats, and of its neighbours' only what their records at the rim say.
    const flatOf = (r: number) => (i: number): number | undefined => (regionOf(d, i) === r ? dists.get(r)!.get(i) : rim.get(i));

    const regions = new Map<number, Finished>();
    for (const r of order) {
        const cells = cellsOf(d, r).filter((i) => known(d, i));
        const fill = fillOf(r);
        const filled = new Map(cells.map((i) => [i, fill(i)]));
        const dir = directions(d, cells, fill, flatOf(r));
        regions.set(r, {
            region: r, cells, filled, dir, flat: dists.get(r)!, cellsUp: new Map(), water: new Map(), sediment: new Map(),
            exports: [], unresolved: [],
        });
    }

    // Flows: rounds again, each region adding up its own cells and the crossings that came in last round.
    let incoming: Crossing[] = [];
    let crossings: Crossing[] = [];
    let rejected: string[] = [];
    for (let k = 0; k < 4 * regionCount(d) + 8; k++) {
        const out: Crossing[] = [];
        const refused: string[] = [];
        for (const r of order) {
            const f = regions.get(r)!;
            const accepted = incoming.filter((c) => regionOf(d, c.to) === r && accept(d, levels, locals.get(r)!, c, refused));
            flow(d, levels, f, accepted);
            out.push(...f.exports);
        }
        out.sort((a, b) => a.from - b.from || a.to - b.to);
        // A fault for the tests: one export goes missing on its way to the ledger.
        const kept = fault('drop-export') && out.length > 0 ? out.slice(1) : out;
        rejected = refused;
        const same = kept.length === crossings.length && kept.every((c, i) => c.version === crossings[i]!.version);
        crossings = kept;
        incoming = kept;
        if (same && k > 0) { rounds = Math.max(rounds, k); break; }
    }
    const finished = [...regions.values()].sort((a, b) => a.region - b.region);
    const digest = digestText(JSON.stringify({
        levels: [...levels].sort((a, b) => a[0] - b[0]),
        regions: finished.map((f) => f.cells.map((i) => [f.filled.get(i), f.dir.get(i), f.cellsUp.get(i), f.water.get(i), f.sediment.get(i)])),
        spills: spills.map((x) => x.version),
        crossings: crossings.map((c) => c.version),
    }));
    return { spills, levels, regions: finished, crossings, rejected, rounds, digest };
}

/** The receiving side's own view of a crossing: the shared inputs must say the same, and no roof may be on the way. */
function accept(d: Domain, levels: Map<number, number>, mine: Local, c: Crossing, refused: string[]): boolean {
    const r = regionOf(d, c.to);
    const near = [0, 1, 2, 3, 4, 5, 6, 7].some((k) => step(d, c.from, k) === c.to);
    const problems: string[] = [];
    if (!near) problems.push('not neighbours');
    if (regionOf(d, c.from) === r || c.owner !== regionOf(d, c.from)) problems.push('wrong owner');
    if (filledOf(d, null, levels, c.from) !== c.fromLevel) problems.push(`from level ${c.fromLevel} but the shared inputs say ${filledOf(d, null, levels, c.from)}`);
    if (filledOf(d, mine, levels, c.to) !== c.toLevel) problems.push(`to level ${c.toLevel} but the shared inputs say ${filledOf(d, mine, levels, c.to)}`);
    if (c.toLevel > c.fromLevel) problems.push('runs uphill');
    if (d.roof[c.from] || d.roof[c.to]) problems.push('under a roof');
    const { version, ...content } = c;
    if (crossingVersion(content) !== version) problems.push('version does not match its content');
    if (problems.length) refused.push(`${c.from}->${c.to}: ${problems.join(', ')}`);
    return problems.length === 0;
}

/** Adds up one region's flows from its own cells and the crossings it accepted, and makes its exports. */
function flow(d: Domain, levels: Map<number, number>, f: Finished, accepted: Crossing[]): void {
    const inside = new Set(f.cells);
    const into = new Map<number, number>();
    for (const i of f.cells) {
        const k = f.dir.get(i)!;
        const j = k >= 0 ? step(d, i, k) : -2;
        if (inside.has(j)) into.set(j, (into.get(j) ?? 0) + 1);
    }
    const cellsUp = new Map<number, number>(), water = new Map<number, number>(), sediment = new Map<number, number>();
    for (const i of f.cells) { cellsUp.set(i, 1); water.set(i, d.runoff[i]!); sediment.set(i, d.yield_[i]!); }
    for (const c of accepted) {
        cellsUp.set(c.to, cellsUp.get(c.to)! + c.cells);
        water.set(c.to, water.get(c.to)! + c.water);
        sediment.set(c.to, sediment.get(c.to)! + c.sediment);
    }
    const queue = f.cells.filter((i) => !into.has(i));
    const exports: Crossing[] = [];
    const unresolved: Unresolved[] = [];
    for (let h = 0; h < queue.length; h++) {
        const i = queue[h]!;
        const k = f.dir.get(i)!;
        if (k < 0) continue;
        const j = step(d, i, k);
        if (inside.has(j)) {
            cellsUp.set(j, cellsUp.get(j)! + cellsUp.get(i)!);
            water.set(j, water.get(j)! + water.get(i)!);
            sediment.set(j, sediment.get(j)! + sediment.get(i)!);
            into.set(j, into.get(j)! - 1);
            if (into.get(j) === 0) queue.push(j);
        } else if (known(d, j)) {
            if (d.roof[i] || d.roof[j]) { unresolved.push({ from: i, to: j, cells: cellsUp.get(i)!, water: water.get(i)!, sediment: sediment.get(i)! }); continue; }
            // A fault for the tests: the record names the pair one cell further along the seam.
            const along = (j % d.nx) !== (i % d.nx) ? d.nx : 1;
            const shift = !fault('seam-shift') ? 0 : step(d, i, along === 1 ? 0 : 2) >= 0 && step(d, j, along === 1 ? 0 : 2) >= 0 ? along : -along;
            const from = i + shift, to = j + shift;
            const content = {
                from, to, owner: f.region, fromLevel: filledOf(d, null, levels, from), toLevel: filledOf(d, null, levels, to),
                cells: cellsUp.get(i)!, water: water.get(i)!, sediment: sediment.get(i)!,
            };
            exports.push({ ...content, version: crossingVersion(content) });
        }
    }
    f.cellsUp = cellsUp; f.water = water; f.sediment = sediment; f.unresolved = unresolved;
    f.exports = exports;
}
