/**
 * WHY: before any real ground is exported, the reference, the predictors and the scores are tried on surfaces whose
 * answer is known, several of them built to fool one of the candidates:
 *
 *  - planted: a branching network carved into a slope. The reference must find the planted channels.
 *  - pockmarked: a tilted plane full of pits and knobs. Hollows are everywhere and say nothing of where water goes.
 *  - hummocks: a broad valley with convex knobs on its floor. Small hollows miss the trunk; only large scales see it.
 *  - saddle: one valley floor draining both ways from a low pass. A damp floor runs over the divide.
 *  - bowl: a closed basin with a known spill height.
 *  - flat: almost level, so the answer depends on the rule for flats and the references must disagree.
 *  - arch: the planted network with a roof across a channel. Kept out of the raster score.
 *
 * These are adversarial controls for the measuring tools. They are not terrain for the engine and say nothing about it.
 */
import { type Grid, ROOF, makeGrid, random } from './grid.ts';

export interface Synthetic { grid: Grid; name: string; segments?: [number, number, number, number][]; spill?: number; bottom?: number }

/** Smooth value noise from a seeded lattice, for small irregularities that break ties without making structure. */
function noise(seed: number, size: number): (x: number, y: number) => number {
    const rand = random(seed);
    const n = 64;
    const lattice = Float64Array.from({ length: n * n }, () => rand() * 2 - 1);
    return (x, y) => {
        const fx = x / size, fy = y / size;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = fx - x0, ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const v = (a: number, b: number): number => lattice[(((b % n) + n) % n) * n + (((a % n) + n) % n)]!;
        return (v(x0, y0) * (1 - sx) + v(x0 + 1, y0) * sx) * (1 - sy) + (v(x0, y0 + 1) * (1 - sx) + v(x0 + 1, y0 + 1) * sx) * sy;
    };
}

function withHalo(n: number, spacing: number, halo: number): Grid {
    return makeGrid(n, n, spacing, { x0: halo, y0: halo, x1: n - halo, y1: n - halo });
}

/** A random spanning tree on a coarse lattice, draining to the middle of the low edge, carved as V valleys. */
export function planted(seed: number, n = 256, spacing = 4): Synthetic {
    const g = withHalo(n, spacing, 16);
    const rand = random(seed);
    const nodes = 12, step = n / nodes;
    const id = (x: number, y: number): number => y * nodes + x;
    const parent = new Int32Array(nodes * nodes).fill(-1);
    const inTree = new Uint8Array(nodes * nodes);
    const outlet = id(nodes >> 1, 0);
    inTree[outlet] = 1;
    const frontier: [number, number][] = [];
    const grow = (c: number): void => {
        const x = c % nodes, y = Math.floor(c / nodes);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const xx = x + dx, yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < nodes && yy < nodes && !inTree[id(xx, yy)]) frontier.push([id(xx, yy), c]);
        }
    };
    grow(outlet);
    while (frontier.length) {
        const k = Math.floor(rand() * frontier.length);
        const [c, p] = frontier[k]!;
        frontier[k] = frontier[frontier.length - 1]!; frontier.pop();
        if (inTree[c]) continue;
        inTree[c] = 1; parent[c] = p; grow(c);
    }
    // Height along the network: path length to the outlet times the channel gradient.
    const along = new Float64Array(nodes * nodes).fill(-1);
    const lengthTo = (c: number): number => {
        if (along[c]! >= 0) return along[c]!;
        along[c] = c === outlet ? 0 : lengthTo(parent[c]!) + step * spacing;
        return along[c]!;
    };
    const centre = (c: number): [number, number] => [(c % nodes + 0.5) * step, (Math.floor(c / nodes) + 0.5) * step];
    const segments: [number, number, number, number][] = [];
    const segs: { a: [number, number]; b: [number, number]; za: number; zb: number }[] = [];
    for (let c = 0; c < nodes * nodes; c++) {
        if (parent[c]! < 0) continue;
        const a = centre(c), b = centre(parent[c]!);
        segs.push({ a, b, za: lengthTo(c), zb: lengthTo(parent[c]!) });
        segments.push([a[0], a[1], b[0], b[1]]);
    }
    // The outlet runs off the low edge.
    const o = centre(outlet);
    segs.push({ a: o, b: [o[0], -1], za: 0, zb: -o[1] * spacing });
    segments.push([o[0], o[1], o[0], -1]);
    const wiggle = noise(seed + 7, 9);
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            let best = Infinity, base = 0;
            for (const s of segs) {
                const vx = s.b[0] - s.a[0], vy = s.b[1] - s.a[1];
                const t = Math.max(0, Math.min(1, ((x - s.a[0]) * vx + (y - s.a[1]) * vy) / (vx * vx + vy * vy)));
                const d = Math.hypot(x - s.a[0] - t * vx, y - s.a[1] - t * vy);
                if (d < best) { best = d; base = s.za + (s.zb - s.za) * t; }
            }
            g.z[y * n + x] = 0.02 * base + 0.25 * Math.pow(best * spacing, 0.85) + 0.05 * wiggle(x, y);
        }
    }
    return { grid: g, name: `planted ${seed}`, segments };
}

/** A tilted plane with pits and knobs everywhere: hollows without drainage structure. */
export function pockmarked(seed: number, n = 256, spacing = 4): Synthetic {
    const g = withHalo(n, spacing, 16);
    const rand = random(seed);
    const marks = Array.from({ length: 900 }, () => ({ x: rand() * n, y: rand() * n, r: 2 + rand() * 6, h: (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 1.5) }));
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            let z = 0.03 * y * spacing;
            for (const m of marks) { const d2 = ((x - m.x) ** 2 + (y - m.y) ** 2) / (m.r * m.r); if (d2 < 9) z += m.h * Math.exp(-d2); }
            g.z[y * n + x] = z;
        }
    }
    return { grid: g, name: `pockmarked ${seed}` };
}

/** A broad valley whose floor is covered by convex knobs: the trunk is a large-scale thing. */
export function hummocks(seed: number, n = 256, spacing = 4): Synthetic {
    const g = withHalo(n, spacing, 16);
    const rand = random(seed);
    const knobs = Array.from({ length: 700 }, () => ({ x: rand() * n, y: rand() * n, r: 2 + rand() * 4, h: 1 + rand() * 2.5 }));
    const bend = rand() * 0.6 + 0.2;
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            const axis = n / 2 + 0.18 * n * Math.sin(bend * Math.PI * y / n * 2);
            const across = (x - axis) / n;
            let z = 0.012 * y * spacing + 40 * across * across;
            for (const k of knobs) { const d2 = ((x - k.x) ** 2 + (y - k.y) ** 2) / (k.r * k.r); if (d2 < 9) z += k.h * Math.exp(-d2); }
            g.z[y * n + x] = z;
        }
    }
    return { grid: g, name: `hummocks ${seed}` };
}

/** One valley floor that drains both ways from a low pass in its middle. */
export function saddle(seed: number, n = 256, spacing = 4): Synthetic {
    const g = withHalo(n, spacing, 16);
    const wiggle = noise(seed, 11);
    // The valley's sides top out in ridges inside the core and fall away beyond, so no water comes in from outside.
    // The floor falls gently both ways from the pass, so that seen from close by the pass is still a hollow.
    const ridge = 0.3 * n;
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            const across = Math.abs(y - n / 2), along = Math.abs(x - n / 2) * spacing;
            const side = across < ridge ? 30 * (1 - Math.cos(Math.PI * across / ridge)) : 60 - 0.3 * (across - ridge) * spacing;
            g.z[y * n + x] = side - 0.005 * along + 0.005 * wiggle(x, y);
        }
    }
    return { grid: g, name: `saddle ${seed}` };
}

/** A round closed basin, with a known spill over a notch in its rim. */
export function bowl(n = 128, spacing = 4): Synthetic {
    const g = withHalo(n, spacing, 8);
    const c = n / 2;
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            const r = Math.hypot(x - c, y - c);
            const rim = Math.abs(Math.atan2(y - c, x - c)) < 0.15 ? 14 : 20;     // a notch facing +x
            g.z[y * n + x] = r < 30 ? rim * (r / 30) ** 2 : rim - 0.5 * (r - 30);
        }
    }
    // Water leaves over the notch, a little under 14 m where the rim falls between columns.
    return { grid: g, name: 'bowl', spill: 14, bottom: (n / 2) * n + n / 2 };
}

/** Almost level: millimetres of noise over a kilometre. */
export function flat(seed: number, n = 256, spacing = 4): Synthetic {
    const g = withHalo(n, spacing, 16);
    const wiggle = noise(seed, 5);
    for (let i = 0; i < n * n; i++) g.z[i] = 0.001 * wiggle(i % n, Math.floor(i / n));
    return { grid: g, name: `flat ${seed}` };
}

/** The planted network with a roof over a band across it: an arch the raster must not score. */
export function arch(seed: number): Synthetic {
    const s = planted(seed);
    const { grid } = s;
    for (let y = 100; y < 112; y++) for (let x = 0; x < grid.nx; x++) grid.kind[y * grid.nx + x] = ROOF;
    return { ...s, name: `arch ${seed}` };
}

/** Exact-answer surfaces for the self-test. */
export function plane(n: number, slope: number): Grid {
    const g = makeGrid(n, n, 1);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) g.z[y * n + x] = -slope * x + 1e-3 * y;
    return g;
}
export function fractal(seed: number, n: number): Grid {
    const g = makeGrid(n, n, 1);
    const a = noise(seed, 3), b = noise(seed + 1, 8), c = noise(seed + 2, 1.5);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) g.z[y * n + x] = Math.round((4 * b(x, y) + 2 * a(x, y) + c(x, y)) * 100) / 100;
    return g;
}
