/**
 * WHY: the reference E0 scores against. Water is routed over the exported surface by textbook methods that know
 * nothing of how the predictors work: Priority-Flood depression filling (Barnes, Lehman and Mulla 2014), D8 steepest
 * descent with two different rules for flats, and multiple-flow routing (Quinn et al. 1991). Where these disagree the
 * answer is called inconclusive, not averaged. This is a model of runoff, not observed hydrology.
 *
 * Written for this project from the papers; no code was taken from their implementations.
 */
import { DIST, DX, DY, type Grid, routable } from './grid.ts';
import { fault } from './faults.ts';

/** D8 direction: an index into DX/DY, or one of these. */
export const OFF_GRID = -1;     // leaves the raster (or runs into a column nobody knows): an outlet
export const SINK = -2;         // the bottom of a closed basin, when basins are kept as sinks
export const STUCK = -3;        // no way down: a fault of the routing, counted and reported

/** A binary heap of cells ordered by height, then by cell number, so the order never depends on how they came in. */
export class Heap {
    private ids: Int32Array;
    private keys: Float64Array;
    size = 0;
    constructor(capacity: number) { this.ids = new Int32Array(capacity); this.keys = new Float64Array(capacity); }
    private less(a: number, b: number): boolean {
        const ka = this.keys[a]!, kb = this.keys[b]!;
        return ka < kb || (ka === kb && this.ids[a]! < this.ids[b]!);
    }
    private swap(a: number, b: number): void {
        const i = this.ids[a]!; this.ids[a] = this.ids[b]!; this.ids[b] = i;
        const k = this.keys[a]!; this.keys[a] = this.keys[b]!; this.keys[b] = k;
    }
    push(id: number, key: number): void {
        if (this.size === this.ids.length) {
            const ids = new Int32Array(this.ids.length * 2); ids.set(this.ids); this.ids = ids;
            const keys = new Float64Array(this.keys.length * 2); keys.set(this.keys); this.keys = keys;
        }
        let c = this.size++;
        this.ids[c] = id; this.keys[c] = key;
        while (c > 0) {
            const p = (c - 1) >> 1;
            if (!this.less(c, p)) break;
            this.swap(c, p); c = p;
        }
    }
    /** The cell with the lowest key; its key is left in `lastKey`. */
    lastKey = 0;
    pop(): number {
        const top = this.ids[0]!;
        this.lastKey = this.keys[0]!;
        this.size--;
        if (this.size > 0) {
            this.ids[0] = this.ids[this.size]!; this.keys[0] = this.keys[this.size]!;
            let c = 0;
            for (;;) {
                const l = 2 * c + 1, r = l + 1;
                let m = c;
                if (l < this.size && this.less(l, m)) m = l;
                if (r < this.size && this.less(r, m)) m = r;
                if (m === c) break;
                this.swap(c, m); c = m;
            }
        }
        return top;
    }
}

/** Whether water can leave the raster at a column: on the border, or next to a column that cannot be routed. */
export function isEdge(g: Grid, i: number): boolean {
    const x = i % g.nx, y = Math.floor(i / g.nx);
    if (x === 0 || y === 0 || x === g.nx - 1 || y === g.ny - 1) return true;
    for (let d = 0; d < 8; d++) if (!routable(g, (y + DY[d]) * g.nx + x + DX[d])) return true;
    return false;
}

export interface Filled {
    /** The surface with every depression filled to its spill height (plus `epsilon` a step, if asked). NaN off the raster. */
    readonly surface: Float64Array;
    /** Columns water can leave by. */
    readonly edge: Uint8Array;
}

/**
 * Priority-Flood. Seeds are the edge columns and, if given, the bottoms of basins kept as sinks. With `epsilon` > 0
 * each raised column is `epsilon` above the one it was reached from, so flats drain towards their spill (the "+ε"
 * variant); with 0 flats stay level and are left to `resolveFlats`.
 */
export function fill(g: Grid, epsilon: number, sinks: readonly number[] = []): Filled {
    const n = g.nx * g.ny;
    const surface = new Float64Array(n).fill(NaN);
    const edge = new Uint8Array(n);
    const done = new Uint8Array(n);
    const heap = new Heap(Math.max(16, 2 * (g.nx + g.ny)));
    for (let i = 0; i < n; i++) {
        if (!routable(g, i)) continue;
        if (isEdge(g, i)) { edge[i] = 1; heap.push(i, g.z[i]!); done[i] = 1; surface[i] = g.z[i]!; }
    }
    for (const s of sinks) { if (!done[s]) { heap.push(s, g.z[s]!); done[s] = 1; surface[s] = g.z[s]!; } }
    while (heap.size > 0) {
        const c = heap.pop();
        const level = surface[c]!;
        const x = c % g.nx, y = (c - x) / g.nx;
        for (let d = 0; d < 8; d++) {
            const nx_ = x + DX[d], ny_ = y + DY[d];
            if (nx_ < 0 || ny_ < 0 || nx_ >= g.nx || ny_ >= g.ny) continue;
            const m = ny_ * g.nx + nx_;
            if (done[m] || !routable(g, m)) continue;
            done[m] = 1;
            surface[m] = fault('fill-off') || g.z[m]! > level ? g.z[m]! : level + epsilon;
            heap.push(m, surface[m]!);
        }
    }
    return { surface, edge };
}

/** Steepest descent, ties to the first neighbour in the fixed order. Columns with no way down are edges, sinks or stuck. */
export function d8(g: Grid, surface: Float64Array, edge: Uint8Array, sinks: ReadonlySet<number> = new Set()): Int8Array {
    const n = g.nx * g.ny;
    const dir = new Int8Array(n).fill(OFF_GRID);
    for (let i = 0; i < n; i++) {
        if (!Number.isFinite(surface[i]!)) continue;
        const x = i % g.nx, y = (i - x) / g.nx;
        let best = -1, steep = 0;
        for (let d = 0; d < 8; d++) {
            const nx_ = x + DX[d], ny_ = y + DY[d];
            if (nx_ < 0 || ny_ < 0 || nx_ >= g.nx || ny_ >= g.ny) continue;
            const m = ny_ * g.nx + nx_;
            const s = surface[m]!;
            if (!Number.isFinite(s)) continue;
            const drop = (surface[i]! - s) / DIST[d];
            if (drop > steep) { steep = drop; best = d; }
        }
        dir[i] = best >= 0 ? best : sinks.has(i) ? SINK : edge[i] ? OFF_GRID : STUCK;
    }
    return dir;
}

/**
 * Flats left level by a plain fill are given a direction "towards lower ground and away from higher ground"
 * (Barnes, Lehman and Mulla 2014, after Garbrecht and Martz 1997). The second D8 rule, to test how much the
 * reference depends on what is done on flats.
 */
export function resolveFlats(g: Grid, surface: Float64Array, dir: Int8Array): number {
    const n = g.nx * g.ny;
    const flat = (i: number): boolean => dir[i] === STUCK;
    const label = new Int32Array(n);
    const mask = new Int32Array(n);
    const lowEdges: number[] = [], highEdges: number[] = [];
    const neighbours = (i: number, each: (m: number) => void): void => {
        const x = i % g.nx, y = (i - x) / g.nx;
        for (let d = 0; d < 8; d++) {
            const nx_ = x + DX[d], ny_ = y + DY[d];
            if (nx_ < 0 || ny_ < 0 || nx_ >= g.nx || ny_ >= g.ny) continue;
            const m = ny_ * g.nx + nx_;
            if (Number.isFinite(surface[m]!)) each(m);
        }
    };
    for (let i = 0; i < n; i++) {
        if (!Number.isFinite(surface[i]!)) continue;
        let low = false, high = false;
        neighbours(i, (m) => {
            if (!flat(i) && flat(m) && surface[m] === surface[i]) low = true;
            if (flat(i) && surface[m]! > surface[i]!) high = true;
        });
        if (low) lowEdges.push(i);
        if (high) highEdges.push(i);
    }
    // Each flat takes the label of the first low edge that reaches it.
    let labels = 0;
    for (const e of lowEdges) {
        if (label[e]) continue;
        const z = surface[e]!;
        labels++;
        const stack = [e];
        label[e] = labels;
        while (stack.length) {
            const c = stack.pop()!;
            neighbours(c, (m) => { if (!label[m] && surface[m] === z) { label[m] = labels; stack.push(m); } });
        }
    }
    const height = new Int32Array(labels + 1);
    // Away from higher ground.
    let front = highEdges.filter((i) => label[i]);
    for (let loops = 1; front.length; loops++) {
        const next: number[] = [];
        for (const c of front) {
            if (mask[c] > 0) continue;
            mask[c] = loops;
            height[label[c]!] = loops;
            neighbours(c, (m) => { if (label[m] === label[c] && flat(m) && mask[m] === 0) next.push(m); });
        }
        front = next;
    }
    for (let i = 0; i < n; i++) mask[i] = -mask[i]!;
    // Towards lower ground, which counts twice.
    front = lowEdges;
    for (let loops = 1; front.length; loops++) {
        const next: number[] = [];
        for (const c of front) {
            if (mask[c]! > 0) continue;
            mask[c] = mask[c]! < 0 ? height[label[c]!]! + mask[c]! + 2 * loops : 2 * loops;
            neighbours(c, (m) => { if (label[m] === label[c] && flat(m) && mask[m]! <= 0) next.push(m); });
        }
        front = next;
    }
    let left = 0;
    for (let i = 0; i < n; i++) {
        if (!flat(i)) continue;
        if (!label[i]) { left++; continue; }
        const x = i % g.nx, y = (i - x) / g.nx;
        let best = -1, lowest = mask[i]!;
        for (let d = 0; d < 8; d++) {
            const nx_ = x + DX[d], ny_ = y + DY[d];
            if (nx_ < 0 || ny_ < 0 || nx_ >= g.nx || ny_ >= g.ny) continue;
            const m = ny_ * g.nx + nx_;
            if (label[m] !== label[i] || mask[m]! >= lowest) continue;
            lowest = mask[m]!; best = d;
        }
        if (best >= 0) dir[i] = best; else left++;
    }
    return left;
}

export interface Flow {
    /** Contributing area, square metres, own column included. NaN off the raster. */
    readonly area: Float64Array;
    /** Share of that area whose source lies beyond the raster or is unknown: above 0 means unknown inflow. */
    readonly unknown: Float64Array;
}

/** Cells that can receive water from outside the export: edges whose own water runs inwards. */
function inflowSeeds(g: Grid, edge: Uint8Array, inward: (i: number) => boolean): Float64Array {
    const seed = new Float64Array(g.nx * g.ny);
    for (let i = 0; i < seed.length; i++) if (edge[i] && inward(i)) seed[i] = 1;
    return seed;
}

/** Downstream cell of a D8 direction, or -1. */
export function next(g: Grid, i: number, d: number): number {
    if (d < 0) return -1;
    return i + DY[d]! * g.nx + DX[d]!;
}

/** Cells in an order where every cell comes before the one it drains to (Kahn's algorithm over the D8 tree). */
export function upstreamFirst(g: Grid, dir: Int8Array, surface: Float64Array): Int32Array {
    const n = g.nx * g.ny;
    const into = new Int32Array(n);
    for (let i = 0; i < n; i++) if (Number.isFinite(surface[i]!)) { const j = next(g, i, dir[i]!); if (j >= 0) into[j]++; }
    const order = new Int32Array(n);
    let head = 0, tail = 0;
    for (let i = 0; i < n; i++) if (Number.isFinite(surface[i]!) && into[i] === 0) order[tail++] = i;
    while (head < tail) {
        const c = order[head++]!;
        const j = next(g, c, dir[c]!);
        if (j >= 0 && --into[j]! === 0) order[tail++] = j;
    }
    return order.subarray(0, tail);
}

export function accumulateD8(g: Grid, dir: Int8Array, surface: Float64Array, edge: Uint8Array): Flow & { order: Int32Array } {
    const n = g.nx * g.ny;
    const cell = g.spacing * g.spacing;
    const area = new Float64Array(n).fill(NaN);
    const order = upstreamFirst(g, dir, surface);
    const seed = inflowSeeds(g, edge, (i) => dir[i]! >= 0);
    const unknownArea = new Float64Array(n);
    for (const i of order) { area[i] = cell; unknownArea[i] = seed[i]! ? cell : 0; }
    for (const i of order) {
        const j = next(g, i, dir[i]!);
        if (j < 0) continue;
        area[j] = area[j]! + (fault('leak') && (i & 1023) === 0 ? 0 : area[i]!);
        unknownArea[j] = unknownArea[j]! + unknownArea[i]!;
    }
    const unknown = new Float64Array(n);
    for (const i of order) unknown[i] = unknownArea[i]! / area[i]!;
    return { area, unknown, order };
}

/**
 * Multiple-flow routing on a surface with no flats (fill with epsilon first): each cell shares its water among all
 * lower neighbours by slope to the power `p` times contour length (Quinn et al. 1991; Freeman 1991 for `p` = 1.1).
 */
export function accumulateMfd(g: Grid, surface: Float64Array, edge: Uint8Array, p = 1.1): Flow {
    const n = g.nx * g.ny;
    const cell = g.spacing * g.spacing;
    const ids: number[] = [];
    for (let i = 0; i < n; i++) if (Number.isFinite(surface[i]!)) ids.push(i);
    ids.sort((a, b) => surface[b]! - surface[a]! || a - b);
    const area = new Float64Array(n).fill(NaN);
    const unknownArea = new Float64Array(n);
    for (const i of ids) area[i] = 0;
    const weights = new Float64Array(8);
    for (const i of ids) {
        area[i] = area[i]! + cell;
        const x = i % g.nx, y = (i - x) / g.nx;
        let total = 0;
        for (let d = 0; d < 8; d++) {
            weights[d] = 0;
            const nx_ = x + DX[d], ny_ = y + DY[d];
            if (nx_ < 0 || ny_ < 0 || nx_ >= g.nx || ny_ >= g.ny) continue;
            const m = ny_ * g.nx + nx_;
            if (!Number.isFinite(surface[m]!) || surface[m]! >= surface[i]!) continue;
            const w = Math.pow((surface[i]! - surface[m]!) / (DIST[d] * g.spacing), p) * (d % 2 === 0 ? 0.5 : 0.354);
            weights[d] = w; total += w;
        }
        if (total === 0) continue;      // an edge or sink: the water leaves here
        if (edge[i]) unknownArea[i] = unknownArea[i]! + cell;
        for (let d = 0; d < 8; d++) {
            if (weights[d] === 0) continue;
            const m = i + DY[d]! * g.nx + DX[d]!;
            const share = weights[d]! / total;
            area[m] = area[m]! + area[i]! * share;
            unknownArea[m] = unknownArea[m]! + unknownArea[i]! * share;
        }
    }
    const unknown = new Float64Array(n);
    for (const i of ids) unknown[i] = unknownArea[i]! / area[i]!;
    return { area, unknown };
}

export interface Basin { bottom: number; cells: number; area: number; depth: number; volume: number; genuine: boolean }

/** Depressions of the raw surface, found by filling it. A genuine closed basin is deep and wide enough to keep water. */
export function basins(g: Grid, filled: Float64Array, least: { depth: number; area: number }): { list: Basin[]; label: Int32Array } {
    const n = g.nx * g.ny;
    const label = new Int32Array(n);
    const list: Basin[] = [];
    for (let i = 0; i < n; i++) {
        if (label[i] || !(filled[i]! - g.z[i]! > 0)) continue;
        const id = list.length + 1;
        const b: Basin = { bottom: i, cells: 0, area: 0, depth: 0, volume: 0, genuine: false };
        const stack = [i];
        label[i] = id;
        while (stack.length) {
            const c = stack.pop()!;
            const depth = filled[c]! - g.z[c]!;
            b.cells++;
            b.volume += depth * g.spacing * g.spacing;
            if (depth > b.depth || (depth === b.depth && c < b.bottom)) { b.depth = depth; b.bottom = c; }
            const x = c % g.nx, y = (c - x) / g.nx;
            for (let d = 0; d < 8; d++) {
                const nx_ = x + DX[d], ny_ = y + DY[d];
                if (nx_ < 0 || ny_ < 0 || nx_ >= g.nx || ny_ >= g.ny) continue;
                const m = ny_ * g.nx + nx_;
                if (!label[m] && filled[m]! - g.z[m]! > 0) { label[m] = id; stack.push(m); }
            }
        }
        b.area = b.cells * g.spacing * g.spacing;
        b.genuine = b.depth >= least.depth && b.area >= least.area;
        list.push(b);
    }
    return { list, label };
}

/** Strahler order of channel cells (area at least `channel`), and the junctions where two of the same order meet. */
export function strahler(g: Grid, dir: Int8Array, flow: Flow & { order: Int32Array }, channel: number): { order: Uint8Array; junctions: number[] } {
    const n = g.nx * g.ny;
    const order = new Uint8Array(n);
    const best = new Uint8Array(n), count = new Uint8Array(n);
    const junctions: number[] = [];
    for (const i of flow.order) {
        if (!(flow.area[i]! >= channel)) continue;
        order[i] = best[i] === 0 ? 1 : count[i]! >= 2 ? best[i]! + 1 : best[i]!;
        if (count[i]! >= 2) junctions.push(i);
        const j = next(g, i, dir[i]!);
        if (j < 0) continue;
        if (order[i]! > best[j]!) { best[j] = order[i]!; count[j] = 1; } else if (order[i] === best[j]) count[j]++;
    }
    return { order, junctions };
}

/** The outlet each cell drains to, by D8: the label is the outlet's cell number. */
export function outlets(g: Grid, dir: Int8Array, order: Int32Array): Int32Array {
    const out = new Int32Array(g.nx * g.ny).fill(-1);
    for (let k = order.length - 1; k >= 0; k--) {
        const i = order[k]!;
        const j = next(g, i, dir[i]!);
        out[i] = j < 0 ? i : out[j]!;
    }
    return out;
}

/** The three references, made the same way for every site. */
export interface Reference {
    readonly filled: Float64Array;          // plain fill, for basins
    readonly dirEps: Int8Array;
    readonly dirFlat: Int8Array;
    readonly eps: Flow & { order: Int32Array };
    readonly flat: Flow & { order: Int32Array };
    readonly mfd: Flow;
    readonly basins: Basin[];
    readonly basinLabel: Int32Array;
    readonly stuck: { eps: number; flat: number };
}

export function reference(g: Grid, options: { basinDepth: number; basinArea: number; sinks: boolean }): Reference {
    const plain = fill(g, 0);
    const found = basins(g, plain.surface, { depth: options.basinDepth, area: options.basinArea });
    const sinkCells = options.sinks ? found.list.filter((b) => b.genuine).map((b) => b.bottom) : [];
    const sinkSet = new Set(sinkCells);
    const eps = 1e-6 * Math.max(1, g.spacing);
    const withEps = options.sinks ? fill(g, eps, sinkCells) : fill(g, eps);
    const dirEps = d8(g, withEps.surface, withEps.edge, sinkSet);
    const level = options.sinks ? fill(g, 0, sinkCells) : plain;
    const dirFlat = d8(g, level.surface, level.edge, sinkSet);
    const left = resolveFlats(g, level.surface, dirFlat);
    let stuckEps = 0;
    for (let i = 0; i < dirEps.length; i++) if (dirEps[i] === STUCK) stuckEps++;
    return {
        filled: plain.surface, dirEps, dirFlat,
        eps: accumulateD8(g, dirEps, withEps.surface, withEps.edge),
        flat: accumulateD8(g, dirFlat, level.surface, level.edge),
        mfd: accumulateMfd(g, withEps.surface, withEps.edge),
        basins: found.list, basinLabel: found.label, stuck: { eps: stuckEps, flat: left },
    };
}
