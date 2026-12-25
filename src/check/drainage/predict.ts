/**
 * WHY: the candidates E0 sets against the reference. Each sees the exported surface (and the engine's dryness) and
 * nothing of the routing it is scored on:
 *
 *  - slope and dryness alone, what the engine's colours could already do;
 *  - hollows at several scales (report, section 4A), still local: no water is moved;
 *  - hollows plus a coarse drainage graph, routed on a surface several times coarser than the one scored, built
 *    region by region (trunk.ts) so that its build order can be swapped;
 *
 * and the controls: the same coverage shuffled cell by cell, and the same map slid round the raster, which keeps
 * its texture and loses its place. An oracle made from the scoring routes is there only to show the scoring can pass.
 */
import { ROOF, coarsen, type Grid, random, routable, sampleUp, scorable } from './grid.ts';
import { fault } from './faults.ts';
import { build, type Domain, UNKNOWN } from './trunk.ts';

export interface Map_ { readonly name: string; readonly score: Float64Array }

/** Slope and support from central differences of usable neighbours. */
function slopes(g: Grid): { tan: Float64Array; support: Float64Array } {
    const n = g.nx * g.ny;
    const tan = new Float64Array(n).fill(NaN), support = new Float64Array(n).fill(NaN);
    const at = (x: number, y: number): number => {
        if (x < 0 || y < 0 || x >= g.nx || y >= g.ny) return NaN;
        const i = y * g.nx + x;
        return routable(g, i) ? g.z[i]! : NaN;
    };
    for (let y = 0; y < g.ny; y++) {
        for (let x = 0; x < g.nx; x++) {
            const c = at(x, y);
            if (!Number.isFinite(c)) continue;
            const diff = (a: number, b: number): number => Number.isFinite(a) && Number.isFinite(b) ? (a - b) / (2 * g.spacing)
                : Number.isFinite(a) ? (a - c) / g.spacing : Number.isFinite(b) ? (c - b) / g.spacing : 0;
            const gx = diff(at(x + 1, y), at(x - 1, y)), gy = diff(at(x, y + 1), at(x, y - 1));
            const t = Math.hypot(gx, gy);
            tan[y * g.nx + x] = t;
            support[y * g.nx + x] = 1 / Math.sqrt(1 + t * t);      // the cosine of the slope: dot(normal, up)
        }
    }
    return { tan, support };
}

export interface SlopeParams { steepest: number; power: number }
/** Gentle and humid is wet: support times (1 - dryness) times how far below `steepest` the slope lies. */
export function slopeArid(g: Grid, p: SlopeParams): Map_ {
    const { tan, support } = slopes(g);
    const score = new Float64Array(g.nx * g.ny).fill(NaN);
    for (let i = 0; i < score.length; i++) {
        if (!Number.isFinite(tan[i]!)) continue;
        const wet = 1 - (g.arid ? g.arid[i]! : 0);
        score[i] = support[i]! * wet * Math.pow(Math.max(0, 1 - tan[i]! / p.steepest), p.power);
    }
    return { name: 'slope and dryness', score };
}

export interface HollowParams { radii: readonly number[]; tilt: number }
/**
 * hollow(r) = clamp((mean of the four heights at +-r along each axis - z) / r, 0, 1), weighted by (r / r0)^tilt,
 * then times support and (1 - dryness): the report's formula, nothing added.
 */
export function hollows(g: Grid, p: HollowParams): Map_ {
    const { support } = slopes(g);
    const score = new Float64Array(g.nx * g.ny).fill(NaN);
    const steps = p.radii.map((r) => Math.max(1, Math.round(r / g.spacing)));
    const weights = p.radii.map((r) => Math.pow(r / p.radii[0]!, p.tilt));
    const total = weights.reduce((a, b) => a + b, 0);
    const sign = fault('hollow-sign') ? -1 : 1;
    for (let y = 0; y < g.ny; y++) {
        for (let x = 0; x < g.nx; x++) {
            const i = y * g.nx + x;
            if (!routable(g, i)) continue;
            let sum = 0;
            for (let k = 0; k < steps.length; k++) {
                const s = steps[k]!;
                let mean = 0, count = 0;
                for (const [dx, dy] of [[s, 0], [-s, 0], [0, s], [0, -s]] as const) {
                    const xx = x + dx, yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= g.nx || yy >= g.ny) continue;
                    const j = yy * g.nx + xx;
                    if (!routable(g, j)) continue;
                    mean += g.z[j]!; count++;
                }
                if (count === 0) continue;
                const h = sign * (mean / count - g.z[i]!) / (s * g.spacing);
                sum += weights[k]! * Math.min(1, Math.max(0, h));
            }
            score[i] = support[i]! * (1 - (g.arid ? g.arid[i]! : 0)) * sum / total;
        }
    }
    return { name: 'hollows', score };
}

/** Percentile of each usable value among the usable values of the site: generation side only. */
export function percentile(score: Float64Array): Float64Array {
    const ids: number[] = [];
    for (let i = 0; i < score.length; i++) if (Number.isFinite(score[i]!)) ids.push(i);
    ids.sort((a, b) => score[a]! - score[b]! || a - b);
    const out = new Float64Array(score.length).fill(NaN);
    ids.forEach((id, k) => { out[id] = ids.length > 1 ? k / (ids.length - 1) : 0.5; });
    return out;
}

/** A coarse domain for trunk.ts, quantised to centimetres, with regions of `tile` cells. */
export function domainOf(g: Grid, tile: number, runoff = 1): Domain {
    const n = g.nx * g.ny;
    const q = new Int32Array(n);
    const roof = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        q[i] = routable(g, i) ? Math.round(g.z[i]! * 100) : UNKNOWN;
        roof[i] = g.kind[i] === ROOF ? 1 : 0;
    }
    return { nx: g.nx, ny: g.ny, q, roof, runoff: new Int32Array(n).fill(runoff), yield_: new Int32Array(n).fill(1), tileX: tile, tileY: tile };
}

export interface GraphParams { coarser: number; tile: number; weight: number; trunkCells: number; spread: number }
export interface Graph { map: Map_; coarseCells: Float64Array; coarseDir: Int8Array; coarseNx: number; coarseNy: number; digests: [string, string]; rejected: number }

/**
 * Hollows plus a graph routed on a surface `coarser` times coarser, built region by region twice, in opposite orders.
 * The trunk term is the coarse contributing area, as a share between `trunkCells` and 64 times that, on a log scale,
 * spread over the fine raster bilinearly.
 */
export function withGraph(g: Grid, hollow: Map_, p: GraphParams): Graph {
    const coarse = coarsen(g, p.coarser);
    const d = domainOf(coarse, p.tile);
    const regions = Math.ceil(d.nx / d.tileX) * Math.ceil(d.ny / d.tileY);
    const forward = Array.from({ length: regions }, (_, r) => r);
    const one = build(d, forward);
    const two = build(d, [...forward].reverse());
    const cells = new Float64Array(coarse.nx * coarse.ny);
    const dir = new Int8Array(coarse.nx * coarse.ny).fill(-1);
    for (const f of one.regions) for (const i of f.cells) { cells[i] = f.cellsUp.get(i)!; dir[i] = f.dir.get(i)!; }
    const trunk = new Float64Array(cells.length);
    for (let i = 0; i < cells.length; i++) {
        const t = Math.log(Math.max(1, cells[i]!) / p.trunkCells) / Math.log(64);
        trunk[i] = Math.min(1, Math.max(0, t));
    }
    const base = percentile(hollow.score);
    const score = new Float64Array(g.nx * g.ny).fill(NaN);
    for (let y = 0; y < g.ny; y++) {
        for (let x = 0; x < g.nx; x++) {
            const i = y * g.nx + x;
            if (!Number.isFinite(base[i]!)) continue;
            const t = Math.pow(sampleUp(trunk, coarse.nx, coarse.ny, p.coarser, x, y), p.spread);
            score[i] = (1 - p.weight) * base[i]! + p.weight * t;
        }
    }
    return {
        map: { name: 'hollows and coarse graph', score }, coarseCells: cells, coarseDir: dir, coarseNx: coarse.nx, coarseNy: coarse.ny,
        digests: [one.digest, two.digest], rejected: one.rejected.length + two.rejected.length,
    };
}

/** The same values on the same scored cells, in a random order: no place, no texture. */
export function shuffled(g: Grid, m: Map_, seed: number): Map_ {
    const ids: number[] = [];
    for (let i = 0; i < m.score.length; i++) if (scorable(g, i) && Number.isFinite(m.score[i]!)) ids.push(i);
    const values = ids.map((i) => m.score[i]!);
    const rand = random(seed);
    for (let k = values.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); [values[k], values[j]] = [values[j]!, values[k]!]; }
    const score = new Float64Array(m.score.length).fill(NaN);
    ids.forEach((i, k) => { score[i] = values[k]!; });
    return { name: 'shuffled', score };
}

/** The map slid round the raster by a fixed odd share of its size: texture kept, place lost. */
export function slid(g: Grid, m: Map_): Map_ {
    const sx = Math.floor(g.nx * 0.37) | 1, sy = Math.floor(g.ny * 0.61) | 1;
    const score = new Float64Array(m.score.length).fill(NaN);
    for (let y = 0; y < g.ny; y++) {
        for (let x = 0; x < g.nx; x++) {
            const i = y * g.nx + x;
            if (!scorable(g, i)) continue;
            const v = m.score[((y + sy) % g.ny) * g.nx + (x + sx) % g.nx]!;
            score[i] = v;
        }
    }
    return { name: 'slid', score };
}

/** The `share` of scored cells with the highest scores, ties to the lower cell number: every map the same damp area. */
export function wet(g: Grid, m: Map_, share: number): Uint8Array {
    const ids: number[] = [];
    for (let i = 0; i < m.score.length; i++) if (scorable(g, i) && Number.isFinite(m.score[i]!)) ids.push(i);
    ids.sort((a, b) => m.score[b]! - m.score[a]! || a - b);
    const out = new Uint8Array(m.score.length);
    let scored = 0;
    for (let i = 0; i < m.score.length; i++) if (scorable(g, i)) scored++;
    const take = Math.min(ids.length, Math.round(share * scored));
    for (let k = 0; k < take; k++) out[ids[k]!] = 1;
    return out;
}
