/**
 * WHY: E3 of the report, the trunk crossing, run only as far as the evidence allows. Two neighbouring regions share
 * a seam with a saddle on it, an arch over a second stream and a closed basin. The regions are built in either order,
 * let go and made again, given more rain and have an outlet blocked, and every tick of water and sediment must be
 * accounted for in whole units. A record shifted one cell along the seam, an export that goes missing, a region that
 * keeps the last one's state and a reservoir that leaks must each make some check fail.
 *
 * If E0 does not ask for a graph, or the stored ground exported so far cannot carry it, this runs on the synthetic
 * seam only and says so: it is then a control for the record protocol, not evidence that the engine needs one.
 * What it cannot test is the final field: nothing is carved into the engine's bricks (see docs/drainage.md).
 */
import { DX, DY, digestText, makeGrid } from './grid.ts';
import { breakOnPurpose, fault } from './faults.ts';
import { fill } from './route.ts';
import { type Build, type Crossing, type Domain, UNKNOWN, build, regionOf } from './trunk.ts';

export interface Check { name: string; pass: boolean; detail: string }

/** Two regions of 32 by 32. A: a bowl that spills over a notch at the seam, and a stream along its top under a roof.
 * B: falls away to its far edge. Heights in centimetres. */
export function seamDomain(): { d: Domain; notch: [number, number]; arch: [number, number]; bowl: number } {
    const nx = 64, ny = 32;
    const q = new Int32Array(nx * ny);
    for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
            let z: number;
            if (x < 32) {
                const r = Math.hypot(x - 16, y - 16);
                z = r < 12 ? Math.round(200 + 4 * r * r) : 1000;
                if (y >= 1 && y <= 3) z = 1000 - 10 * x;                 // a stream along the top, towards the seam
                if (y === 16 && x >= 25) z = 550;                         // the notch: the bowl's way out, level to the seam
            } else {
                z = 540 - 5 * (x - 32) + 3 * Math.abs(y - 16);
            }
            q[y * nx + x] = z;
        }
    }
    const roof = new Uint8Array(nx * ny);
    for (let y = 1; y <= 3; y++) for (const x of [31, 32]) roof[y * nx + x] = 1;
    return {
        d: { nx, ny, q, roof, runoff: new Int32Array(nx * ny).fill(4), yield_: new Int32Array(nx * ny).fill(1), tileX: 32, tileY: 32 },
        notch: [16 * nx + 31, 16 * nx + 32], arch: [2 * nx + 31, 2 * nx + 32], bowl: 16 * nx + 16,
    };
}

interface Flat { filled: Int32Array; dir: Int8Array; water: Float64Array; sediment: Float64Array }
function flatten(d: Domain, b: Build): Flat {
    const n = d.nx * d.ny;
    const f: Flat = { filled: new Int32Array(n).fill(UNKNOWN), dir: new Int8Array(n).fill(-1), water: new Float64Array(n), sediment: new Float64Array(n) };
    for (const r of b.regions) for (const i of r.cells) {
        f.filled[i] = r.filled.get(i)!; f.dir[i] = r.dir.get(i)!; f.water[i] = r.water.get(i)!; f.sediment[i] = r.sediment.get(i)!;
    }
    return f;
}
const target = (d: Domain, i: number, k: number): number => {
    if (k < 0) return -1;
    const x = i % d.nx + DX[k]!, y = Math.floor(i / d.nx) + DY[k]!;
    return x < 0 || y < 0 || x >= d.nx || y >= d.ny || d.q[y * d.nx + x] === UNKNOWN ? -1 : y * d.nx + x;
};

/** Reservoirs: cells the fill raised, grouped by level and touch. The key is the lowest cell, so it outlives a rebuild. */
interface Reservoir { key: number; cells: number[]; capacity: number }
function reservoirs(d: Domain, f: Flat): { list: Reservoir[]; of: Int32Array } {
    const n = d.nx * d.ny;
    const of = new Int32Array(n).fill(-1);
    const list: Reservoir[] = [];
    for (let i = 0; i < n; i++) {
        if (of[i]! >= 0 || d.q[i] === UNKNOWN || !(f.filled[i]! > d.q[i]!)) continue;
        const r: Reservoir = { key: i, cells: [], capacity: 0 };
        const stack = [i]; of[i] = list.length;
        while (stack.length) {
            const c = stack.pop()!;
            r.cells.push(c);
            r.capacity += f.filled[c]! - d.q[c]!;
            if (d.q[c]! < d.q[r.key]! || (d.q[c] === d.q[r.key] && c < r.key)) r.key = c;
            for (let k = 0; k < 8; k++) {
                const m = target(d, c, k);
                if (m >= 0 && of[m]! < 0 && f.filled[m]! > d.q[m]! && f.filled[m] === f.filled[c]) { of[m] = list.length; stack.push(m); }
            }
        }
        list.push(r);
    }
    return { list, of };
}

export interface Store { water: number; sediment: number }
export interface Tick {
    rain: number; dust: number; out: number; outDust: number; unresolved: number; unresolvedDust: number;
    lost: number; stored: number; settled: number; crossings: [string, number][];
}

/**
 * One step of water and sediment through the regions: reservoirs fill before they spill, and trap sediment while
 * they fill. Inventories are kept by reservoir key in `stores`, the only state that is not made again from the inputs.
 */
export function tick(d: Domain, b: Build, stores: Map<number, Store>, loss = 0): Tick {
    const f = flatten(d, b);
    const { list, of } = reservoirs(d, f);
    const n = d.nx * d.ny;
    const unit = (i: number): number => (of[i]! >= 0 ? n + of[i]! : i);
    const into = new Map<number, number>();
    const exitsOf = list.map(() => [] as number[]);
    const onward = (u: number): number[] => {
        if (u < n) { const t = target(d, u, f.dir[u]!); return t < 0 ? [] : [unit(t)]; }
        return exitsOf[u - n]!.map((e) => unit(target(d, e, f.dir[e]!))).filter((t) => t !== u);
    };
    for (let i = 0; i < n; i++) {
        if (d.q[i] === UNKNOWN || of[i]! < 0) continue;
        const t = target(d, i, f.dir[i]!);
        if (t < 0 || of[t] !== of[i]) exitsOf[of[i]!]!.push(i);
    }
    const units: number[] = [];
    for (let i = 0; i < n; i++) if (d.q[i] !== UNKNOWN && of[i]! < 0) units.push(i);
    for (let r = 0; r < list.length; r++) units.push(n + r);
    for (const u of units) for (const t of onward(u)) into.set(t, (into.get(t) ?? 0) + 1);
    const water = new Map<number, number>(), dust = new Map<number, number>();
    let rain = 0, fallen = 0;
    for (let i = 0; i < n; i++) {
        if (d.q[i] === UNKNOWN) continue;
        const u = unit(i);
        water.set(u, (water.get(u) ?? 0) + d.runoff[i]!); dust.set(u, (dust.get(u) ?? 0) + d.yield_[i]!);
        rain += d.runoff[i]!; fallen += d.yield_[i]!;
    }
    // Inventories of reservoirs that no longer exist are let go where their lowest cell now drains.
    const live = new Set(list.map((r) => r.key));
    for (const [key, s] of [...stores].sort((a, b) => a[0] - b[0])) {
        if (live.has(key)) continue;
        const u = unit(key);
        water.set(u, (water.get(u) ?? 0) + s.water); dust.set(u, (dust.get(u) ?? 0) + s.sediment);
        stores.delete(key);
    }
    const crossAt = new Map<number, Crossing>();
    for (const c of b.crossings) crossAt.set(c.from, c);
    const roofed = new Map<number, number>();
    for (const r of b.regions) for (const u of r.unresolved) roofed.set(u.from, 1);
    const result: Tick = { rain, dust: fallen, out: 0, outDust: 0, unresolved: 0, unresolvedDust: 0, lost: 0, stored: 0, settled: 0, crossings: [] };
    const queue = units.filter((u) => !into.has(u)).sort((a, b) => a - b);
    for (let h = 0; h < queue.length; h++) {
        const u = queue[h]!;
        let w = water.get(u) ?? 0, s = dust.get(u) ?? 0;
        let sendTo: [number, number][] = [];         // [cell it leaves from, share of water]
        if (u >= n) {
            const r = list[u - n]!;
            const store = stores.get(r.key) ?? { water: 0, sediment: 0 };
            const lost = Math.min(store.water + w, loss * r.cells.length);
            const total = store.water + w - lost;
            const spill = Math.max(0, total - r.capacity);
            const leak = fault('mass-leak') ? Math.floor(spill / 100) : 0;
            store.water = total - spill;
            result.lost += lost;
            const full = store.water >= r.capacity;
            const passes = full ? s : 0;
            store.sediment += s - passes;
            stores.set(r.key, store);
            w = spill - leak; s = passes;
            // Shared among the reservoir's exits by their steady water, in whole units, the remainder to the first.
            const exits = exitsOf[u - n]!.slice().sort((a, b) => a - b);
            const weights = exits.map((e) => f.water[e]!);
            const sum = weights.reduce((a, b) => a + b, 0);
            let given = 0;
            sendTo = exits.map((e, k) => { const share = sum > 0 ? Math.floor(w * weights[k]! / sum) : 0; given += share; return [e, share]; });
            if (sendTo.length) sendTo[0]![1] += w - given;
        } else {
            sendTo = [[u, w]];
        }
        const totalW = Math.max(1, sendTo.reduce((a, [, x]) => a + x, 0));
        let dustLeft = s;
        sendTo.forEach(([from, share], k) => {
            const sd = k === sendTo.length - 1 ? dustLeft : Math.floor(s * share / totalW);
            dustLeft -= sd;
            const t = target(d, from, f.dir[from]!);
            const c = crossAt.get(from);
            if (c && c.to === t) result.crossings.push([`${c.from}->${c.to}`, share]);
            if (t < 0) {
                if (roofed.has(from)) { result.unresolved += share; result.unresolvedDust += sd; } else { result.out += share; result.outDust += sd; }
                return;
            }
            if (roofed.has(from)) { result.unresolved += share; result.unresolvedDust += sd; return; }
            if (c && c.to !== t) throw new Error(`the crossing at ${from} names ${c.to}, the ground sends water to ${t}`);
            // Across a seam water travels only by record: with none, the other side never hears of it.
            if (!c && regionOf(d, from) !== regionOf(d, t)) return;
            const tu = unit(t);
            water.set(tu, (water.get(tu) ?? 0) + share); dust.set(tu, (dust.get(tu) ?? 0) + sd);
        });
        for (const t of onward(u)) { const left = into.get(t)! - 1; into.set(t, left); if (left === 0) queue.push(t); }
    }
    for (const s of stores.values()) { result.stored += s.water; result.settled += s.sediment; }
    result.crossings.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    return result;
}

/** Runs ticks, rebuilding whenever the inputs change, and checks the books after every tick. */
export function simulate(start: Domain, ticks: number, events: (t: number, d: Domain, stores: Map<number, Store>) => Domain | null, loss = 0):
    { ledger: Tick[]; balanced: boolean; problem: string; builds: Build[] } {
    let d = start;
    let b = build(d);
    const builds = [b];
    const stores = new Map<number, Store>();
    const ledger: Tick[] = [];
    let rain = 0, dust = 0, out = 0, outDust = 0, lost = 0;
    for (let t = 0; t < ticks; t++) {
        const changed = events(t, d, stores);
        if (changed) { d = changed; b = build(d); builds.push(b); }
        const k = tick(d, b, stores, loss);
        ledger.push(k);
        rain += k.rain; dust += k.dust; out += k.out + k.unresolved; outDust += k.outDust + k.unresolvedDust; lost += k.lost;
        if (rain !== out + lost + k.stored) return { ledger, balanced: false, problem: `tick ${t}: ${rain} fell, ${out} left, ${lost} lost, ${k.stored} stored`, builds };
        if (dust !== outDust + k.settled) return { ledger, balanced: false, problem: `tick ${t}: ${dust} sediment made, ${outDust} left, ${k.settled} settled`, builds };
    }
    return { ledger, balanced: true, problem: '', builds };
}

const ledgerDigest = (ledger: Tick[]): string => digestText(JSON.stringify(ledger));

/** The checks of E3 on one domain. `designed` adds those that need the seam built here (saddle, arch). */
export function e3Checks(start: Domain, designed: ReturnType<typeof seamDomain> | null): Check[] {
    const out: Check[] = [];
    const check = (name: string, run: () => string): void => {
        try { out.push({ name, pass: true, detail: run() }); } catch (e) { out.push({ name, pass: false, detail: e instanceof Error ? e.message : String(e) }); }
    };
    const must = (ok: boolean, text: string): void => { if (!ok) throw new Error(text); };
    const regions = Math.ceil(start.nx / start.tileX) * Math.ceil(start.ny / start.tileY);
    const forward = Array.from({ length: regions }, (_, r) => r);

    check('Boundary records agree whichever region is built first', () => {
        const a = build(start, forward), b = build(start, [...forward].reverse());
        must(a.rejected.length === 0, `records refused: ${a.rejected.slice(0, 2).join('; ')}`);
        must(a.digest === b.digest, `forward ${a.digest}, reverse ${b.digest}`);
        must(a.crossings.length > 0, 'no crossing at all: the seam proves nothing');
        return `${a.crossings.length} crossings, ${a.spills.reduce((s, x) => s + x.edges.length, 0)} spill records, digest ${a.digest}, ${a.rounds} rounds`;
    });

    check('Regions built apart agree with the domain built whole, and with a brute-force fill', () => {
        const whole = build({ ...start, tileX: start.nx, tileY: start.ny });
        const parts = build(start);
        const fw = flatten(start, whole), fp = flatten(start, parts);
        const g = makeGrid(start.nx, start.ny, 1);
        for (let i = 0; i < start.q.length; i++) { g.z[i] = start.q[i] === UNKNOWN ? NaN : start.q[i]!; if (start.q[i] === UNKNOWN) g.kind[i] = 0; }
        const plain = fill(g, 0).surface;
        // Without a seam the whole domain routes water over a roof; regions hold it. Leave out what lies below.
        const below = new Uint8Array(start.q.length);
        for (const r of parts.regions) for (const u of r.unresolved) for (let c = u.to; c >= 0 && !below[c]; c = target(start, c, fw.dir[c]!)) below[c] = 1;
        let differ = 0, left = 0;
        for (let i = 0; i < start.q.length; i++) {
            if (start.q[i] === UNKNOWN) continue;
            if (fw.filled[i] !== plain[i]) throw new Error(`cell ${i}: whole fills to ${fw.filled[i]}, Priority-Flood to ${plain[i]}`);
            if (below[i]) { left++; continue; }
            if (fp.filled[i] !== fw.filled[i] || fp.dir[i] !== fw.dir[i] || fp.water[i] !== fw.water[i] || fp.sediment[i] !== fw.sediment[i]) differ++;
        }
        must(differ === 0, `${differ} cells differ between regions and the whole`);
        return `fill, directions, water and sediment identical in every cell${left ? `, leaving out ${left} below roofed crossings` : ''}`;
    });

    check('Every crossing has one owner, runs downhill on the filled surface, and passes under no roof', () => {
        const b = build(start);
        const seen = new Set<string>();
        for (const c of b.crossings) {
            const key = `${Math.min(c.from, c.to)},${Math.max(c.from, c.to)}`;
            must(!seen.has(key), `the pair ${key} is recorded twice`);
            seen.add(key);
            must(c.toLevel <= c.fromLevel, `${c.from}->${c.to} climbs from ${c.fromLevel} to ${c.toLevel} cm`);
            must(!start.roof[c.from] && !start.roof[c.to], `${c.from}->${c.to} passes under a roof`);
        }
        const f = flatten(start, b);
        let climbs = 0;
        for (let i = 0; i < start.q.length; i++) { const t = target(start, i, f.dir[i]!); if (t >= 0 && f.filled[t]! > f.filled[i]!) climbs++; }
        must(climbs === 0, `${climbs} steps climb on the filled surface`);
        return `${b.crossings.length} crossings, ${b.regions.reduce((s, r) => s + r.unresolved.length, 0)} held under roofs`;
    });

    if (designed) {
        check('The bowl spills over the saddle on the seam, at its height', () => {
            const b = build(start);
            const c = b.crossings.find((x) => x.from === designed.notch[0] && x.to === designed.notch[1]);
            must(c !== undefined, `no crossing over the notch; crossings: ${b.crossings.map((x) => `${x.from}->${x.to}`).join(', ')}`);
            const f = flatten(start, b);
            must(f.filled[designed.bowl] === 550 && c!.fromLevel === 550, `the bowl fills to ${f.filled[designed.bowl]}, the record says ${c!.fromLevel}`);
            return `${c!.cells} cells drain over the notch at ${c!.fromLevel} cm into ${c!.toLevel} cm`;
        });
        check('Under the arch nothing crosses, and the water is held and said so', () => {
            const b = build(start);
            const held = b.regions.flatMap((r) => r.unresolved);
            must(held.some((u) => u.from === designed.arch[0] && u.to === designed.arch[1]), `nothing held at the arch: ${JSON.stringify(held.map((u) => [u.from, u.to]))}`);
            must(!b.crossings.some((c) => start.roof[c.from] || start.roof[c.to]), 'a crossing under the roof');
            return `${held.reduce((s, u) => s + u.water, 0)} units a tick held under the roof`;
        });
    }

    const runoffOf = (d: Domain, region: number, times: number): Domain => {
        const runoff = Int32Array.from(d.runoff, (v, i) => (Math.floor((i % d.nx) / d.tileX) + Math.floor(Math.floor(i / d.nx) / d.tileY) * Math.ceil(d.nx / d.tileX) === region ? v * times : v));
        return { ...d, runoff };
    };

    check('Water and sediment are accounted for in whole units, every tick', () => {
        const s = simulate(start, 60, () => null, 1);
        must(s.balanced, s.problem);
        const last = s.ledger.at(-1)!;
        return `after 60 ticks ${last.stored} units stored, ${last.settled} settled, ${last.unresolved} a tick held under roofs`;
    });

    check('A region let go and made again carries on as if nothing happened', () => {
        const plain = simulate(start, 50, () => null);
        let dropped = 0;
        const evicted = simulate(start, 50, (t, d) => (t === 20 ? { ...d } : null));       // made again from the inputs, stores kept
        const forgot = simulate(start, 50, (t, d, stores) => {                             // the same, but the stores forgotten
            if (t !== 20) return null;
            for (const [key, store] of [...stores]) { if (store.water > 0) dropped++; stores.delete(key); }
            return { ...d };
        });
        must(plain.balanced && evicted.balanced, plain.problem || evicted.problem);
        must(ledgerDigest(plain.ledger) === ledgerDigest(evicted.ledger), 'made again, the regions do not carry on as before');
        must(dropped > 0, 'nothing was stored by tick 20: the check proves nothing');
        must(ledgerDigest(plain.ledger) !== ledgerDigest(forgot.ledger), 'forgetting the stored water changed nothing: the check cannot fail');
        return `50 ticks identical across a rebuild at tick 20; forgetting ${dropped} stores changes them`;
    });

    check('More rain on one side reaches the other by record only', () => {
        const a = build(start), b = build(runoffOf(start, 0, 2));
        must(b.rejected.length === 0, b.rejected.join('; '));
        const posA = a.crossings.map((c) => `${c.from}->${c.to}@${c.fromLevel}/${c.toLevel}`).join();
        const posB = b.crossings.map((c) => `${c.from}->${c.to}@${c.fromLevel}/${c.toLevel}`).join();
        must(posA === posB, 'the crossings moved or changed height when only the rain changed');
        must(a.spills.every((s, i) => s.version === b.spills[i]!.version), 'the spill records changed when only the rain changed');
        const changed = b.crossings.filter((c, i) => c.version !== a.crossings[i]!.version).length;
        must(changed > 0, 'no record changed: the rain did not reach the seam');
        const s = simulate(start, 40, (t, d) => (t === 15 ? runoffOf(d, 0, 2) : null));
        must(s.balanced, s.problem);
        return `${changed} of ${b.crossings.length} crossings carry new water under a new version; positions, heights and spills unchanged`;
    });

    check('A blocked outlet ponds behind the block and spills again once full, with nothing lost', () => {
        const base = build(start);
        // Block the crossing that carries most water by raising its upstream cell.
        const main = designed
            ? base.crossings.find((c) => c.from === designed.notch[0])!
            : [...base.crossings].sort((x, y) => y.water - x.water || x.from - y.from)[0]!;
        must(main !== undefined, 'no crossing to block');
        const dam = (d: Domain): Domain => {
            const q = Int32Array.from(d.q);
            q[main.from] = q[main.from]! + 250;
            return { ...d, q };
        };
        const s = simulate(start, 700, (t, d) => (t === 300 ? dam(d) : null));
        must(s.balanced, s.problem);
        const flowAt = (k: number): number => s.ledger[k]!.crossings.filter(([key]) => key.startsWith(`${main.from}->`)).reduce((a, [, w]) => a + w, 0);
        const before = flowAt(299), justAfter = flowAt(301), late = flowAt(699);
        const raised = s.builds.at(-1)!.crossings.find((c) => c.from === main.from);
        must(before === main.water, `before the block ${before} crossed a tick, the steady record says ${main.water}: the pond was not full`);
        must(justAfter < before, `just after the block ${justAfter} still crossed, against ${before} before`);
        must(raised !== undefined && late === raised.water, `once full again ${late} crossed, the new record says ${raised?.water}`);
        must(raised!.fromLevel > main.fromLevel && raised!.version !== main.version, 'the record did not change with the block');
        return `${before} units a tick before, ${justAfter} just after, ${late} once full; the record rose from ${main.fromLevel} to ${raised!.fromLevel} cm`;
    });
    return out;
}

/** Every fault in turn: the E3 checks must catch each one that touches the seam or the books. */
export function e3Faults(start: Domain, designed: ReturnType<typeof seamDomain> | null): { fault: string; caught: string[] }[] {
    const results: { fault: string; caught: string[] }[] = [];
    try {
        for (const name of ['seam-shift', 'drop-export', 'order-leak', 'mass-leak']) {
            breakOnPurpose(name);
            results.push({ fault: name, caught: e3Checks(start, designed).filter((c) => !c.pass).map((c) => c.name) });
        }
    } finally {
        breakOnPurpose(null);
    }
    return results;
}
