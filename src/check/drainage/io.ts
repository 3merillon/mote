/**
 * WHY: E0 runs on the processor from files: sites exported from the stored ground by the check-only page
 * (export-page.ts, via scripts/drainage-export.ts), and its results, frozen parameters and the pictures for the
 * blind comparison. Node and Deno only: the page never imports this.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { type Grid, type Rect, makeGrid, withArid } from './grid.ts';

/** What the export writes for each site and extent, beside its raw arrays. */
export interface Manifest {
    name: string;
    kind: string;                   // branching valley, dry fan, fault saddle, snow ridge, closed basin, arch, scout
    role: 'tuning' | 'held-out' | 'scout';
    extent: number;                 // metres across the core
    spacing: number;                // metres between columns
    nx: number; ny: number;
    core: Rect;
    /** The site's middle as a direction from the world's middle, and its tangent axes. */
    up: [number, number, number]; east: [number, number, number]; north: [number, number, number];
    /** Heights in the files are metres above this altitude, to keep them precise in 32 bits. */
    base: number;
    files: { top: string; kind: string; arid: string; cell: string; layers: string };
    /** What the export saw: finest and coarsest stored cell at the columns, views drawn, overlap disagreement. */
    notes: Record<string, number | string>;
}

export function loadSite(dir: string, manifestFile: string): { manifest: Manifest; grid: Grid; cell: Float32Array; layers: Uint8Array } {
    const manifest = JSON.parse(readFileSync(join(dir, manifestFile), 'utf8')) as Manifest;
    const raw = (file: string): Uint8Array => new Uint8Array(readFileSync(join(dir, file)));
    const f32 = (file: string): Float32Array => { const b = raw(file); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
    const top = f32(manifest.files.top);
    const grid = makeGrid(manifest.nx, manifest.ny, manifest.spacing, manifest.core);
    const kind = raw(manifest.files.kind);
    for (let i = 0; i < top.length; i++) { grid.z[i] = manifest.base + top[i]!; grid.kind[i] = kind[i]!; }
    return { manifest, grid: withArid(grid, Float32Array.from(f32(manifest.files.arid))), cell: Float32Array.from(f32(manifest.files.cell)), layers: raw(manifest.files.layers) };
}

/** Writes a grid as the export does, so that the reading side can be proved on the processor (`drainage.ts files`). */
export function saveSite(dir: string, m: Omit<Manifest, 'files' | 'base' | 'nx' | 'ny' | 'core' | 'spacing'>, grid: Grid): Manifest {
    const name = `${m.name}-${m.extent / 1000}km`;
    const files = { top: `${name}.top.f32`, kind: `${name}.kind.u8`, arid: `${name}.arid.f32`, cell: `${name}.cell.f32`, layers: `${name}.layers.u8` };
    const known = Array.from(grid.z).filter(Number.isFinite).sort((a, b) => a - b);
    const base = known.length ? Math.round(known[known.length >> 1]!) : 0;
    const count = grid.nx * grid.ny;
    const top = Float32Array.from(grid.z, (z) => z - base);
    const layers = Uint8Array.from(grid.kind, (k) => (k === 2 ? 2 : 1));
    const cell = new Float32Array(count).fill(grid.spacing);
    const manifest: Manifest = { ...m, spacing: grid.spacing, nx: grid.nx, ny: grid.ny, core: grid.core, base, files };
    mkdirSync(dir, { recursive: true });
    const put = (file: string, a: ArrayBufferView): void => writeFileSync(join(dir, file), new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
    put(files.top, top);
    put(files.kind, grid.kind);
    put(files.arid, grid.arid ?? new Float32Array(count));
    put(files.cell, cell);
    put(files.layers, layers);
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(manifest, null, 1));
    return manifest;
}

export function listSites(dir: string): string[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).sort();
}

export function writeJson(file: string, value: unknown): void {
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, JSON.stringify(value, null, 1));
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc(bytes: Uint8Array): number {
    let c = 0xffffffff;
    for (const b of bytes) c = crcTable[(c ^ b) & 255]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

/** A plain RGB PNG, written without any package. */
export function writePng(file: string, width: number, height: number, rgb: Uint8Array): void {
    const rows = new Uint8Array(height * (width * 3 + 1));
    for (let y = 0; y < height; y++) rows.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
    const chunk = (type: string, data: Uint8Array): Uint8Array => {
        const out = new Uint8Array(12 + data.length);
        const view = new DataView(out.buffer);
        view.setUint32(0, data.length);
        out.set(new TextEncoder().encode(type), 4);
        out.set(data, 8);
        view.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
        return out;
    };
    const header = new Uint8Array(13);
    const hv = new DataView(header.buffer);
    hv.setUint32(0, width); hv.setUint32(4, height); header[8] = 8; header[9] = 2;
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', new Uint8Array(deflateSync(rows))), chunk('IEND', new Uint8Array())];
    const all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) { all.set(p, o); o += p.length; }
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, all);
}

/** Shaded relief of the core with a damp mask in blue: what an observer traces a stream on. */
export function reliefPicture(g: Grid, damp: Uint8Array | null): { width: number; height: number; rgb: Uint8Array } {
    const { x0, y0, x1, y1 } = g.core;
    const width = x1 - x0, height = y1 - y0;
    const rgb = new Uint8Array(width * height * 3);
    const at = (x: number, y: number): number => {
        const i = Math.min(g.ny - 1, Math.max(0, y)) * g.nx + Math.min(g.nx - 1, Math.max(0, x));
        return Number.isFinite(g.z[i]!) ? g.z[i]! : NaN;
    };
    for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
            const gx = (at(x + 1, y) - at(x - 1, y)) / (2 * g.spacing), gy = (at(x, y + 1) - at(x, y - 1)) / (2 * g.spacing);
            const light = Number.isFinite(gx + gy) ? Math.max(0, (-gx * 0.5 - gy * 0.5 + 0.7) / Math.sqrt(1 + gx * gx + gy * gy)) : 0;
            const o = ((y - y0) * width + (x - x0)) * 3;
            const v = Math.round(60 + 160 * Math.min(1, light));
            const i = y * g.nx + x;
            const wet = damp?.[i] === 1;
            rgb[o] = wet ? Math.round(v * 0.35) : v;
            rgb[o + 1] = wet ? Math.round(v * 0.55) : v;
            rgb[o + 2] = wet ? 230 : v;
        }
    }
    return { width, height, rgb };
}
