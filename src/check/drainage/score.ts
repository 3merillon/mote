/**
 * WHY: E0's measures, per site and never pooled: rank agreement with log contributing area at stated physical
 * supports; whether the damp map follows the large channels all the way to their outlet; how often a damp patch
 * runs across a divide; whether junctions are found; whether the damp band widens downstream; and, for the graph,
 * whether its coarse reaches climb on the fine surface. Only columns with one exposed layer, inside the core and with
 * no unknown inflow are scored. Roofs and closed basins are reported on their own.
 */
import { DX, DY, type Grid, scorable } from './grid.ts';
import { type Flow, type Reference, next, outlets, strahler } from './route.ts';
import { median, spearman } from './stats.ts';

/** Columns that are scored against this flow: one layer, in the core, and no water from beyond the export. */
export function scoredMask(g: Grid, flow: Flow): Uint8Array {
    const m = new Uint8Array(g.nx * g.ny);
    for (let i = 0; i < m.length; i++) m[i] = scorable(g, i) && flow.unknown[i] === 0 && Number.isFinite(flow.area[i]!) ? 1 : 0;
    return m;
}

export interface Window { support: number; windows: number; rho: number; rhoMean: number }

/**
 * Windows of `support` metres. First: the predictor's highest value in the window (does it hold a damp place?)
 * against the largest log area that passes through (the channel the window holds); a channel is a column or two wide,
 * so any share below the top misses it. Second: mean against mean. Windows need half their columns scored. Fewer
 * than `least` windows: no answer.
 */
export function atSupport(g: Grid, score: Float64Array, flow: Flow, mask: Uint8Array, support: number, least = 16): Window {
    const b = Math.max(1, Math.round(support / g.spacing));
    const high: number[] = [], top: number[] = [], mean: number[] = [], meanLog: number[] = [];
    for (let y0 = g.core.y0; y0 + b <= g.core.y1; y0 += b) {
        for (let x0 = g.core.x0; x0 + b <= g.core.x1; x0 += b) {
            const values: number[] = [];
            let l = 0, most = -Infinity;
            for (let y = y0; y < y0 + b; y++) {
                for (let x = x0; x < x0 + b; x++) {
                    const i = y * g.nx + x;
                    if (!mask[i] || !Number.isFinite(score[i]!)) continue;
                    const la = Math.log10(flow.area[i]!);
                    values.push(score[i]!); l += la; most = Math.max(most, la);
                }
            }
            if (values.length * 2 < b * b) continue;
            mean.push(values.reduce((a, v) => a + v, 0) / values.length);
            high.push(Math.max(...values)); top.push(most); meanLog.push(l / values.length);
        }
    }
    if (high.length < least) return { support, windows: high.length, rho: NaN, rhoMean: NaN };
    return { support, windows: high.length, rho: spearman(high, top), rhoMean: spearman(mean, meanLog) };
}

/** Physical supports that give enough windows on this site, from the report's list. */
export function supportsFor(g: Grid): number[] {
    const side = Math.min(g.core.x1 - g.core.x0, g.core.y1 - g.core.y0) * g.spacing;
    return [10, 30, 100, 300, 1000, 3000, 10000].filter((s) => s >= 3 * g.spacing && side / s >= 4);
}

export interface Paths {
    /** Trunk cells (area at least `trunk`) in the scored part, and how many of them are damp. */
    cells: number; covered: number;
    /** Share of trunk paths, by length, damp from head to outlet with no dry gap longer than `gap` metres. */
    connected: number;
    /** The longest dry gap on any trunk path, metres. */
    longestGap: number;
    paths: number;
}

/** Follows each trunk from its head down to where it leaves the scored part. */
export function continuity(g: Grid, dir: Int8Array, flow: Flow, mask: Uint8Array, damp: Uint8Array, trunk: number, gap: number): Paths {
    const isTrunk = (i: number): boolean => mask[i] === 1 && flow.area[i]! >= trunk;
    const fed = new Uint8Array(g.nx * g.ny);
    for (let i = 0; i < fed.length; i++) if (isTrunk(i)) { const j = next(g, i, dir[i]!); if (j >= 0) fed[j] = 1; }
    let cells = 0, covered = 0, good = 0, total = 0, longest = 0, paths = 0;
    for (let i = 0; i < fed.length; i++) {
        if (!isTrunk(i)) continue;
        cells++; if (damp[i]) covered++;
        if (fed[i]) continue;                       // not a head
        paths++;
        let length = 0, run = 0, worst = 0;
        for (let c = i; c >= 0 && mask[c] === 1; c = next(g, c, dir[c]!)) {
            const d = dir[c]!;
            const step = d >= 0 && d % 2 === 1 ? Math.SQRT2 * g.spacing : g.spacing;
            length += step;
            run = damp[c] ? 0 : run + step;
            worst = Math.max(worst, run);
            if (length > 1e9) break;
        }
        total += length;
        if (worst <= gap) good += length;
        longest = Math.max(longest, worst);
    }
    return { cells, covered, connected: total > 0 ? good / total : NaN, longestGap: longest, paths };
}

/** Damp patches that run across a divide between two large basins: the sum over patches of (basins touched - 1). */
export function divideCrossings(g: Grid, dir: Int8Array, order: Int32Array, flow: Flow, mask: Uint8Array, damp: Uint8Array, largeShare: number): { crossings: number; basins: number } {
    const raw = outlets(g, dir, order);
    // Outlets side by side on the edge of the raster are one way out, cut into pieces by the crop: group them.
    const group = new Map<number, number>();
    const find = (a: number): number => { let r = a; while (group.get(r) !== r) r = group.get(r)!; group.set(a, r); return r; };
    for (let i = 0; i < raw.length; i++) if (raw[i] === i) group.set(i, i);
    for (const o of group.keys()) {
        const x = o % g.nx, y = (o - x) / g.nx;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= g.nx || yy >= g.ny) continue;
            const m = yy * g.nx + xx;
            if (group.has(m)) { const a = find(o), b = find(m); if (a !== b) group.set(Math.max(a, b), Math.min(a, b)); }
        }
    }
    const out = Int32Array.from(raw, (o) => (o >= 0 ? find(o) : o));
    let scored = 0;
    for (let i = 0; i < mask.length; i++) scored += mask[i]!;
    const size = new Map<number, number>();
    for (let i = 0; i < mask.length; i++) if (mask[i]) size.set(out[i]!, (size.get(out[i]!) ?? 0) + 1);
    const large = new Set([...size].filter(([, n]) => n >= largeShare * scored).map(([o]) => o));
    const seen = new Uint8Array(mask.length);
    let crossings = 0;
    for (let i = 0; i < mask.length; i++) {
        if (!damp[i] || !mask[i] || seen[i]) continue;
        const touched = new Set<number>();
        const stack = [i]; seen[i] = 1;
        while (stack.length) {
            const c = stack.pop()!;
            if (large.has(out[c]!)) touched.add(out[c]!);
            const x = c % g.nx, y = (c - x) / g.nx;
            for (let d = 0; d < 8; d++) {
                const xx = x + DX[d]!, yy = y + DY[d]!;
                if (xx < 0 || yy < 0 || xx >= g.nx || yy >= g.ny) continue;
                const m = yy * g.nx + xx;
                if (!seen[m] && damp[m] && mask[m]) { seen[m] = 1; stack.push(m); }
            }
        }
        if (touched.size > 1) crossings += touched.size - 1;
    }
    void flow;
    return { crossings, basins: large.size };
}

/** Junctions of streams of order two or more, and the share found damp, with both arms damp one step up. */
export function junctions(g: Grid, dir: Int8Array, flow: Flow & { order: Int32Array }, mask: Uint8Array, damp: Uint8Array, channel: number): { found: number; of: number; highest: number } {
    const s = strahler(g, dir, flow, channel);
    let found = 0, of = 0, highest = 0;
    for (const j of s.junctions) {
        if (!mask[j] || s.order[j]! < 2) continue;
        highest = Math.max(highest, s.order[j]!);
        of++;
        const arms: number[] = [];
        const x = j % g.nx, y = (j - x) / g.nx;
        for (let d = 0; d < 8; d++) {
            const xx = x + DX[d]!, yy = y + DY[d]!;
            if (xx < 0 || yy < 0 || xx >= g.nx || yy >= g.ny) continue;
            const m = yy * g.nx + xx;
            if (next(g, m, dir[m]!) === j && s.order[m]! > 0) arms.push(m);
        }
        if (damp[j] && arms.filter((m) => damp[m]).length >= 2) found++;
    }
    return { found, of, highest };
}

/** Along the main stem: does the damp band widen as the area grows? Spearman of width against log area. */
export function widening(g: Grid, dir: Int8Array, flow: Flow, mask: Uint8Array, damp: Uint8Array, reach: number): { rho: number; cells: number } {
    let end = -1;
    for (let i = 0; i < mask.length; i++) if (mask[i] && (end < 0 || flow.area[i]! > flow.area[end]!)) end = i;
    if (end < 0) return { rho: NaN, cells: 0 };
    // Walk back up the stem: always to the inflow with the largest area.
    const stem: number[] = [end];
    for (let c = end; ;) {
        const x = c % g.nx, y = (c - x) / g.nx;
        let up = -1;
        for (let d = 0; d < 8; d++) {
            const xx = x + DX[d]!, yy = y + DY[d]!;
            if (xx < 0 || yy < 0 || xx >= g.nx || yy >= g.ny) continue;
            const m = yy * g.nx + xx;
            if (mask[m] && next(g, m, dir[m]!) === c && (up < 0 || flow.area[m]! > flow.area[up]!)) up = m;
        }
        if (up < 0 || stem.length > g.nx * g.ny) break;
        stem.push(up); c = up;
    }
    const r = Math.max(1, Math.round(reach / g.spacing));
    const width: number[] = [], area: number[] = [];
    for (const c of stem) {
        const x = c % g.nx, y = (c - x) / g.nx;
        let n = 0;
        for (let yy = Math.max(0, y - r); yy <= Math.min(g.ny - 1, y + r); yy++) {
            for (let xx = Math.max(0, x - r); xx <= Math.min(g.nx - 1, x + r); xx++) n += damp[yy * g.nx + xx]!;
        }
        width.push(n); area.push(Math.log10(flow.area[c]!));
    }
    return { rho: stem.length >= 20 ? spearman(width, area) : NaN, cells: stem.length };
}

/** Coarse trunk reaches whose downstream block lies higher on the filled fine surface than their upstream block. */
export function uphill(g: Grid, filled: Float64Array, coarseCells: Float64Array, cnx: number, cny: number, k: number, trunkCells: number, dirOf: (i: number) => number): { reaches: number; uphill: number } {
    const low = new Float64Array(cnx * cny).fill(Infinity);
    for (let y = 0; y < cny * k; y++) for (let x = 0; x < cnx * k; x++) {
        const v = filled[y * g.nx + x]!;
        if (Number.isFinite(v)) { const c = Math.floor(y / k) * cnx + Math.floor(x / k); low[c] = Math.min(low[c]!, v); }
    }
    let reaches = 0, up = 0;
    for (let c = 0; c < cnx * cny; c++) {
        if (!(coarseCells[c]! >= trunkCells)) continue;
        const d = dirOf(c);
        if (d < 0) continue;
        const x = c % cnx + DX[d]!, y = Math.floor(c / cnx) + DY[d]!;
        if (x < 0 || y < 0 || x >= cnx || y >= cny) continue;
        const m = y * cnx + x;
        if (!Number.isFinite(low[c]!) || !Number.isFinite(low[m]!)) continue;
        reaches++;
        const tolerance = Math.max(0.05, 0.002 * k * g.spacing);
        if (low[m]! > low[c]! + tolerance) up++;
    }
    return { reaches, uphill: up };
}

/** How far the three references agree, window by window, at each support: the reference's own error bar. */
export function agreement(g: Grid, ref: Reference, supports: number[]): { support: number; epsFlat: number; epsMfd: number }[] {
    const mask = scoredMask(g, ref.eps);
    const log = (f: Flow): Float64Array => Float64Array.from(f.area, (a) => Math.log10(a));
    const lf = log(ref.flat), lm = log(ref.mfd);
    return supports.map((s) => ({
        support: s,
        epsFlat: atSupport(g, lf, ref.eps, mask, s).rho,
        epsMfd: atSupport(g, lm, ref.eps, mask, s).rho,
    }));
}

export { median };
