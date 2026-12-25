/**
 * WHY: the drainage reference is only worth scoring against if it is right where the answer is known, and every
 * check here must be able to fail. Each test compares with an answer worked out another way: a brute-force fill
 * (Planchon and Darboux 2001) against Priority-Flood, exact areas on a plane, conservation of water, a naive
 * Spearman against the fast one, the planted network against the routes found, and the regional build against the
 * same build in one piece. `mutants()` then breaks the code on purpose (faults.ts), one fault at a time, and demands
 * that some test notices.
 */
import { DX, DY, type Grid, makeGrid, scorable } from './grid.ts';
import { e3Checks, seamDomain } from './e3.ts';
import { FAULTS, breakOnPurpose } from './faults.ts';
import { hollows } from './predict.ts';
import { OFF_GRID, STUCK, accumulateD8, accumulateMfd, basins, d8, fill, reference, resolveFlats, strahler } from './route.ts';
import { ranks, spearman } from './stats.ts';
import { arch, bowl, fractal, plane, planted } from './synthetic.ts';
import { build, type Domain, UNKNOWN } from './trunk.ts';

export interface Result { name: string; pass: boolean; detail: string }

/** The slow, obviously right fill: lower every inner cell from +infinity until nothing changes. */
function bruteFill(g: Grid): Float64Array {
    const n = g.nx * g.ny;
    const w = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        const x = i % g.nx, y = Math.floor(i / g.nx);
        w[i] = x === 0 || y === 0 || x === g.nx - 1 || y === g.ny - 1 ? g.z[i]! : Infinity;
    }
    for (let changed = true; changed;) {
        changed = false;
        for (let i = 0; i < n; i++) {
            const x = i % g.nx, y = Math.floor(i / g.nx);
            if (x === 0 || y === 0 || x === g.nx - 1 || y === g.ny - 1) continue;
            let low = Infinity;
            for (let d = 0; d < 8; d++) low = Math.min(low, w[(y + DY[d]!) * g.nx + x + DX[d]!]!);
            const v = Math.max(g.z[i]!, low);
            if (v < w[i]!) { w[i] = v; changed = true; }
        }
    }
    return w;
}

function naiveRanks(v: number[]): number[] {
    return v.map((a) => { let below = 0, same = 0; for (const b of v) { if (b < a) below++; else if (b === a) same++; } return below + (same + 1) / 2; });
}

export function selfTests(): Result[] {
    const out: Result[] = [];
    const test = (name: string, run: () => string): void => {
        try { out.push({ name, pass: true, detail: run() }); } catch (e) { out.push({ name, pass: false, detail: e instanceof Error ? e.message : String(e) }); }
    };
    const must = (ok: boolean, text: string): void => { if (!ok) throw new Error(text); };

    test('Priority-Flood fills exactly as the brute-force fill does', () => {
        let cells = 0, raised = 0;
        for (let s = 1; s <= 12; s++) {
            const g = fractal(s, 36);
            const a = fill(g, 0).surface, b = bruteFill(g);
            for (let i = 0; i < a.length; i++) { must(a[i] === b[i], `seed ${s}, cell ${i}: ${a[i]} against ${b[i]}`); cells++; if (b[i]! > g.z[i]!) raised++; }
        }
        must(raised > 50, `only ${raised} cells raised: the surfaces test nothing`);
        return `${cells} cells on 12 surfaces, ${raised} raised`;
    });

    test('On a plane every column gathers exactly the columns above it', () => {
        const g = plane(40, 0.1);
        const f = fill(g, 1e-6);
        const dir = d8(g, f.surface, f.edge);
        const a = accumulateD8(g, dir, f.surface, f.edge);
        // The last column is on the edge and runs along it to the lowest corner: water leaves only where nothing is lower.
        for (let y = 1; y < 39; y++) for (let x = 0; x < 39; x++) {
            const i = y * 40 + x;
            must(a.area[i] === x + 1, `(${x}, ${y}) gathers ${a.area[i]}, not ${x + 1}`);
            must(Math.abs(a.unknown[i]! - 1 / (x + 1)) < 1e-12, `(${x}, ${y}) unknown share ${a.unknown[i]}`);
        }
        return '38 rows of 39';
    });

    test('Water is conserved by D8 and by multiple flow', () => {
        for (let s = 1; s <= 6; s++) {
            const g = fractal(s, 48);
            const f = fill(g, 1e-6);
            const dir = d8(g, f.surface, f.edge);
            let stuck = 0, outD8 = 0;
            const a = accumulateD8(g, dir, f.surface, f.edge);
            for (let i = 0; i < dir.length; i++) { if (dir[i] === STUCK) stuck++; if (dir[i] === OFF_GRID) outD8 += a.area[i]!; }
            must(stuck === 0, `${stuck} columns with no way down`);
            must(a.order.length === g.nx * g.ny, `a cycle: ${a.order.length} of ${g.nx * g.ny} columns ordered`);
            must(outD8 === g.nx * g.ny, `seed ${s}: D8 delivers ${outD8} of ${g.nx * g.ny}`);
            const m = accumulateMfd(g, f.surface, f.edge);
            let outMfd = 0;
            for (let i = 0; i < dir.length; i++) {
                const x = i % g.nx, y = Math.floor(i / g.nx);
                let lower = false;
                for (let d = 0; d < 8; d++) {
                    const xx = x + DX[d]!, yy = y + DY[d]!;
                    if (xx >= 0 && yy >= 0 && xx < g.nx && yy < g.ny && f.surface[yy * g.nx + xx]! < f.surface[i]!) lower = true;
                }
                if (!lower) outMfd += m.area[i]!;
            }
            must(Math.abs(outMfd - g.nx * g.ny) < 1e-6, `seed ${s}: multiple flow delivers ${outMfd}`);
        }
        return 'six surfaces of 48 by 48';
    });

    test('Flats drain towards lower and away from higher ground, with no cycle', () => {
        const g = makeGrid(30, 30, 1);
        for (let y = 0; y < 30; y++) for (let x = 0; x < 30; x++) g.z[y * 30 + x] = x === 0 || y === 0 || x === 29 || y === 29 ? 5 : 1;
        g.z[15 * 30 + 0] = 0;           // the one way out
        const f = fill(g, 0);
        const dir = d8(g, f.surface, f.edge);
        const left = resolveFlats(g, f.surface, dir);
        const a = accumulateD8(g, dir, f.surface, f.edge);
        must(left === 0, `${left} flat columns left without a direction`);
        must(a.order.length === 900, `a cycle: ${a.order.length} of 900 ordered`);
        must(a.area[15 * 30]! >= 28 * 28 + 1, `the way out gathers only ${a.area[15 * 30]}`);
        return `the exit gathers ${a.area[15 * 30 + 0]} of 900`;
    });

    test('Spearman agrees with a naive count, ties and all', () => {
        const v = Array.from({ length: 200 }, (_, i) => Math.floor((i * 7919) % 23));
        const w = Array.from({ length: 200 }, (_, i) => Math.floor((i * 104729) % 17) + (i % 3));
        const r = ranks(v), naive = naiveRanks(v);
        for (let i = 0; i < v.length; i++) must(Math.abs(r[i]! - naive[i]!) < 1e-12, `rank ${i}: ${r[i]} against ${naive[i]}`);
        must(Math.abs(spearman(v, v) - 1) < 1e-12 && Math.abs(spearman(v, v.map((x) => -x)) + 1) < 1e-12, 'a map against itself is not 1');
        return `rho of two tied lists ${spearman(v, w).toFixed(3)}`;
    });

    test('A closed bowl is found, as deep as the brute-force fill says', () => {
        const s = bowl();
        const g = s.grid;
        const f = fill(g, 0);
        const b = basins(g, f.surface, { depth: 2, area: 1000 });
        const brute = bruteFill(g);
        const genuine = b.list.filter((x) => x.genuine);
        must(genuine.length === 1, `${genuine.length} genuine basins`);
        const want = brute[s.bottom!]! - g.z[s.bottom!]!;
        must(Math.abs(genuine[0]!.depth - want) < 1e-9, `depth ${genuine[0]!.depth} against ${want}`);
        must(genuine[0]!.depth > s.spill! - 1 && genuine[0]!.depth <= s.spill!, `spill ${genuine[0]!.depth}, the notch is at ${s.spill}`);
        const sinks = reference(g, { basinDepth: 2, basinArea: 1000, sinks: true });
        must(sinks.eps.area[s.bottom!]! >= genuine[0]!.area * 0.9, `kept as a sink, the bottom gathers ${sinks.eps.area[s.bottom!]} m2`);
        return `depth ${genuine[0]!.depth.toFixed(2)} m over ${genuine[0]!.cells} columns`;
    });

    test('Strahler orders a Y as two first-order streams and a second-order trunk', () => {
        const g = makeGrid(21, 21, 1);
        for (let y = 0; y < 21; y++) for (let x = 0; x < 21; x++) {
            const arm = y > 10 ? Math.min(Math.abs(x - 10 + (y - 10)), Math.abs(x - 10 - (y - 10))) : Math.abs(x - 10);
            g.z[y * 21 + x] = y * 0.1 + arm * 2;
        }
        const f = fill(g, 1e-6);
        const dir = d8(g, f.surface, f.edge);
        const a = accumulateD8(g, dir, f.surface, f.edge);
        const s = strahler(g, dir, a, 6);
        const top = Math.max(...s.order);
        must(top === 2, `highest order ${top}`);
        must(s.junctions.length >= 1, 'no junction');
        return `${s.junctions.length} junction(s), highest order ${top}`;
    });

    test('The routes found follow the planted network', () => {
        const s = planted(3);
        const g = s.grid;
        const ref = reference(g, { basinDepth: 1, basinArea: 400, sinks: false });
        let trunk = 0, near = 0;
        for (let i = 0; i < g.nx * g.ny; i++) {
            if (!scorable(g, i) || ref.eps.area[i]! < 2000 * g.spacing * g.spacing) continue;
            trunk++;
            const x = i % g.nx, y = Math.floor(i / g.nx);
            let best = Infinity;
            for (const [ax, ay, bx, by] of s.segments!) {
                const vx = bx - ax, vy = by - ay;
                const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
                best = Math.min(best, Math.hypot(x - ax - t * vx, y - ay - t * vy));
            }
            if (best <= 2) near++;
        }
        must(trunk > 200, `only ${trunk} trunk columns`);
        must(near >= 0.95 * trunk, `${near} of ${trunk} trunk columns lie within two columns of the planted network`);
        return `${near} of ${trunk} trunk columns on the planted network`;
    });

    test('Hollows are positive in a valley and nought on its ridges', () => {
        const g = makeGrid(64, 64, 2);
        for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) g.z[y * 64 + x] = 10 * Math.cos((x / 64) * 2 * Math.PI) ** 2 + 0.01 * y;
        const h = hollows(g, { radii: [4, 8, 16], tilt: 0 }).score;
        const floor = h[32 * 64 + 16]!, ridge = h[32 * 64 + 32]!;
        must(floor > 0.05 && ridge === 0, `floor ${floor}, ridge ${ridge}`);
        return `floor ${floor.toFixed(3)}, ridge ${ridge}`;
    });

    test('An arch is kept out of the raster score', () => {
        const s = arch(5);
        let roofs = 0, scored = 0;
        for (let i = 0; i < s.grid.nx * s.grid.ny; i++) { if (s.grid.kind[i] === 2) roofs++; if (scorable(s.grid, i)) scored++; }
        must(roofs > 0 && scored + roofs <= s.grid.nx * s.grid.ny, 'roof columns were scored');
        for (let i = 0; i < s.grid.nx * s.grid.ny; i++) must(!(s.grid.kind[i] === 2 && scorable(s.grid, i)), `roof column ${i} is scorable`);
        return `${roofs} roof columns, none scored`;
    });

    test('Regions built apart fill and route exactly as one region does, in either order', () => {
        for (let s = 1; s <= 4; s++) {
            const g = fractal(s * 11, 48);
            const q = Int32Array.from(g.z, (z) => Math.round(z * 100));
            const base = { nx: 48, ny: 48, q, roof: new Uint8Array(48 * 48), runoff: new Int32Array(48 * 48).fill(3), yield_: new Int32Array(48 * 48).fill(1) };
            const one: Domain = { ...base, tileX: 48, tileY: 48 };
            const four: Domain = { ...base, tileX: 17, tileY: 13 };
            const whole = build(one), parts = build(four), back = build(four, [...Array(12).keys()].reverse());
            must(parts.rejected.length === 0, `records refused: ${parts.rejected.slice(0, 2).join('; ')}`);
            must(parts.digest === back.digest, `seed ${s}: built in reverse the regions differ (${parts.digest} against ${back.digest})`);
            // The fill against the brute-force fill of the same quantised heights.
            const qg = makeGrid(48, 48, 1);
            for (let i = 0; i < q.length; i++) qg.z[i] = q[i]!;
            const brute = bruteFill(qg);
            const get = (b: typeof whole, field: 'filled' | 'dir' | 'cellsUp' | 'water'): Map<number, number> => {
                const m = new Map<number, number>();
                for (const f of b.regions) for (const [k, v] of f[field]) m.set(k, v);
                return m;
            };
            const fw = get(whole, 'filled'), fp = get(parts, 'filled');
            for (let i = 0; i < q.length; i++) {
                must(fw.get(i) === brute[i], `seed ${s}, cell ${i}: one region fills to ${fw.get(i)}, brute force to ${brute[i]}`);
                must(fp.get(i) === fw.get(i), `seed ${s}, cell ${i}: regions fill to ${fp.get(i)}, one region to ${fw.get(i)}`);
            }
            const dw = get(whole, 'dir'), dp = get(parts, 'dir'), cw = get(whole, 'cellsUp'), cp = get(parts, 'cellsUp'), ww = get(whole, 'water'), wp = get(parts, 'water');
            for (let i = 0; i < q.length; i++) {
                must(dp.get(i) === dw.get(i), `seed ${s}, cell ${i}: direction ${dp.get(i)} in regions, ${dw.get(i)} in one`);
                must(cp.get(i) === cw.get(i) && wp.get(i) === ww.get(i), `seed ${s}, cell ${i}: ${cp.get(i)} cells in regions, ${cw.get(i)} in one`);
            }
            let out = 0;
            for (const f of parts.regions) for (const i of f.cells) if (f.dir.get(i)! < 0) out += f.water.get(i)!;
            must(out === 3 * 48 * 48, `seed ${s}: ${out} units leave the domain, ${3 * 48 * 48} fell`);
        }
        return 'four surfaces in one region and in twelve, both orders; fill, directions and flows identical';
    });

    test('A region with a cell nobody knows still drains every other cell', () => {
        const g = fractal(99, 40);
        const q = Int32Array.from(g.z, (z) => Math.round(z * 100));
        for (let y = 10; y < 20; y++) q[y * 40 + 20] = UNKNOWN;
        const d: Domain = { nx: 40, ny: 40, q, roof: new Uint8Array(1600), runoff: new Int32Array(1600).fill(1), yield_: new Int32Array(1600), tileX: 20, tileY: 20 };
        const b = build(d);
        let out = 0, cells = 0;
        for (const f of b.regions) for (const i of f.cells) { cells++; if (f.dir.get(i)! < 0) out += f.water.get(i)!; }
        must(out === cells, `${out} of ${cells} units leave`);
        return `${cells} cells drained`;
    });
    return out;
}

/** The self-test and E3's checks on its designed seam: everything that can be run without a card. */
export function allChecks(): Result[] {
    const seam = seamDomain();
    return [...selfTests(), ...e3Checks(seam.d, seam)];
}

/** Each fault on its own: some test must fail. A fault nobody notices is a hole in the checks. */
export function mutants(run: () => Result[] = allChecks): { fault: string; caught: string[] }[] {
    const found: { fault: string; caught: string[] }[] = [];
    try {
        for (const name of Object.keys(FAULTS)) {
            breakOnPurpose(name);
            found.push({ fault: name, caught: run().filter((r) => !r.pass).map((r) => r.name) });
        }
    } finally {
        breakOnPurpose(null);
    }
    return found;
}
