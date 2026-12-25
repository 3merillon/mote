/**
 * WHY: E0 (docs/drainage.md) asks whether drainage can be told from local shape alone. Every part of it works on the
 * same thing: a square raster of surface heights in metres along local up, with a flag for each column saying whether
 * the stored ground there could be read as one exposed layer. This file is that raster, the masks that go with it, and
 * the few operations everything else shares. Nothing here touches the engine or the card.
 */

/** What is known of one column. Only `ONE` is routed and scored as a raster. */
export const NO_DATA = 0;
export const ONE = 1;           // a single exposed layer: the top surface is the ground water runs on
export const ROOF = 2;          // more than one layer (an arch, an overhang): kept out of the raster score
export const COARSE = 3;        // the stored field there was coarser than asked for
export const FORMULA = 4;       // no stored field at all: only the ball's formula answered. Never routed

export interface Grid {
    /** Columns along x and y. Cell i is at x = i % nx, y = floor(i / nx). */
    readonly nx: number;
    readonly ny: number;
    /** Metres between neighbouring columns. */
    readonly spacing: number;
    /** Height of the top surface, metres. NaN where unknown. */
    readonly z: Float64Array;
    /** One of the constants above, per column. */
    readonly kind: Uint8Array;
    /** Dryness the engine gives the place, 0 wet to 1 dry, or null where none was exported. */
    readonly arid: Float32Array | null;
    /** The part that is scored: the rest is halo, there so that catchments reaching in from outside are known. */
    readonly core: Rect;
}

export interface Rect { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }    // x1, y1 exclusive

export function makeGrid(nx: number, ny: number, spacing: number, core?: Rect): Grid {
    return {
        nx, ny, spacing, z: new Float64Array(nx * ny), kind: new Uint8Array(nx * ny).fill(ONE), arid: null,
        core: core ?? { x0: 0, y0: 0, x1: nx, y1: ny },
    };
}

export function withArid(g: Grid, arid: Float32Array): Grid { return { ...g, arid }; }

export function inRect(r: Rect, x: number, y: number): boolean { return x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1; }

/** Whether a column carries a usable height (routed). Roofs are routed on their top surface but not scored. */
export function routable(g: Grid, i: number): boolean {
    const k = g.kind[i]!;
    return (k === ONE || k === ROOF || k === COARSE) && Number.isFinite(g.z[i]!);
}
/** Whether a column takes part in the raster score. */
export function scorable(g: Grid, i: number): boolean {
    return g.kind[i] === ONE && Number.isFinite(g.z[i]!) && inRect(g.core, i % g.nx, Math.floor(i / g.nx));
}

/** The eight neighbours, in a fixed order: the order is part of every tie rule here. */
export const DX = [1, 1, 0, -1, -1, -1, 0, 1] as const;
export const DY = [0, 1, 1, 1, 0, -1, -1, -1] as const;
/** Distance to each neighbour, in cells. */
export const DIST = [1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2] as const;

/** A small, fast, seeded random source (mulberry32), so every synthetic site and every shuffle comes out the same. */
export function random(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Coarser copy: each block of `k` by `k` columns becomes its mean usable height. Kinds follow the majority. */
export function coarsen(g: Grid, k: number): Grid {
    const nx = Math.floor(g.nx / k), ny = Math.floor(g.ny / k);
    const out = makeGrid(nx, ny, g.spacing * k, {
        x0: Math.ceil(g.core.x0 / k), y0: Math.ceil(g.core.y0 / k), x1: Math.floor(g.core.x1 / k), y1: Math.floor(g.core.y1 / k),
    });
    for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
            let sum = 0, n = 0, roofs = 0;
            for (let j = 0; j < k; j++) {
                for (let i = 0; i < k; i++) {
                    const c = (y * k + j) * g.nx + x * k + i;
                    if (!routable(g, c)) continue;
                    sum += g.z[c]!;
                    n++;
                    if (g.kind[c] === ROOF) roofs++;
                }
            }
            const o = y * nx + x;
            if (n * 2 < k * k) { out.kind[o] = NO_DATA; out.z[o] = NaN; continue; }
            out.z[o] = sum / n;
            out.kind[o] = roofs * 2 > n ? ROOF : ONE;
        }
    }
    return out;
}

/** Bilinear value of a coarse raster at a fine column, for rasters that share their outer corner. */
export function sampleUp(values: Float64Array, nx: number, ny: number, k: number, fx: number, fy: number): number {
    const cx = Math.min(nx - 1, Math.max(0, (fx + 0.5) / k - 0.5));
    const cy = Math.min(ny - 1, Math.max(0, (fy + 0.5) / k - 0.5));
    const x0 = Math.floor(cx), y0 = Math.floor(cy);
    const x1 = Math.min(nx - 1, x0 + 1), y1 = Math.min(ny - 1, y0 + 1);
    const tx = cx - x0, ty = cy - y0;
    const v = (x: number, y: number): number => values[y * nx + x]!;
    return (v(x0, y0) * (1 - tx) + v(x1, y0) * tx) * (1 - ty) + (v(x0, y1) * (1 - tx) + v(x1, y1) * tx) * ty;
}

/** Counts of each kind inside the core, for reports. */
export function census(g: Grid): Record<'one' | 'roof' | 'coarse' | 'formula' | 'none', number> {
    const c = { one: 0, roof: 0, coarse: 0, formula: 0, none: 0 };
    for (let y = g.core.y0; y < g.core.y1; y++) {
        for (let x = g.core.x0; x < g.core.x1; x++) {
            const k = g.kind[y * g.nx + x];
            if (k === ONE) c.one++; else if (k === ROOF) c.roof++; else if (k === COARSE) c.coarse++; else if (k === FORMULA) c.formula++; else c.none++;
        }
    }
    return c;
}

/** An FNV-1a hash of bytes, for proving that two runs produced the same records. */
export function digest(bytes: Uint8Array): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]!; h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
}
export function digestText(text: string): string { return digest(new TextEncoder().encode(text)); }
