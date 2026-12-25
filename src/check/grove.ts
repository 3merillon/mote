/**
 * WHY: test whether a clearing survives a missing tile before spending GPU time on trees.
 * One possible stem per four metre cell. A birth year belongs to the stem, so a recruit
 * in an old clearing cannot inherit the key of the tree that fell there.
 */
export const SIDE = 32;
const CELLS = SIDE * SIDE;
const EMPTY = -32768;
export const CLEARING = 16 * SIDE + 16;
export const FELL = 3;

function dice(cell: number, year: number): number {
    let x = Math.imul(cell + 1, 0x9e3779b1) ^ Math.imul(year, 0x85ebca77);
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function seedPlot(): Int16Array {
    const born = new Int16Array(CELLS).fill(EMPTY);
    for (let i = 0; i < CELLS; i++) {
        if (dice(i, 0) < 0.35) born[i] = -Math.floor(dice(i, -1) * 24);
    }
    born[CLEARING] = -20;
    return born;
}

// Disturbance precedes seed dispersal. Read neighbours from the previous state
// throughout the sweep so a new seedling never helps to seed its own generation.
export function grow(born: Int16Array, year: number, fell: boolean, reverse = false): Int16Array {
    const old = born.slice();
    if (fell && year === FELL) old[CLEARING] = EMPTY;
    const next = old.slice();
    for (let j = 0; j < CELLS; j++) {
        const i = reverse ? CELLS - 1 - j : j;
        if (old[i] !== EMPTY) continue;
        const x = i % SIDE, y = Math.floor(i / SIDE);
        let parents = 0;
        for (let v = Math.max(0, y - 1); v <= Math.min(SIDE - 1, y + 1); v++) {
            for (let u = Math.max(0, x - 1); u <= Math.min(SIDE - 1, x + 1); u++) {
                const b = old[v * SIDE + u]!;
                if (b !== EMPTY && year - b >= 12) parents++;
            }
        }
        if (dice(i, year) < 0.035 * parents) next[i] = year;
    }
    return next;
}

export function revisit(year: number, fell: boolean): Int16Array {
    let plot: Int16Array = seedPlot();
    for (let t = 1; t <= year; t++) plot = grow(plot, t, fell, true);
    return plot;
}

// Travel across the plot at 8 m/s. One event sets the sway and the rustle cue.
export function crown(i: number, born: number, year: number) {
    const x = 4 * (i % SIDE + 0.5), z = 4 * (Math.floor(i / SIDE) + 0.5);
    const radius = Math.min(1.9, 0.25 + 0.1 * (year - born));
    const arrival = x / 8 + z / 32 + 0.08 * dice(i, born);
    return { key: born * CELLS + i, i, born, x, z, radius, arrival };
}

export function crowns(plot: Int16Array, year: number) {
    const trees = [];
    for (let i = 0; i < CELLS; i++) {
        const born = plot[i]!;
        if (born === EMPTY) continue;
        trees.push(crown(i, born, year));
    }
    return trees;
}

// Crowns never overlap here. Compare a direct sum with the transmission and
// travelling gust reconstructed from totals in eight by eight metre patches.
function summary(plot: Int16Array, year: number) {
    const trees = crowns(plot, year);
    const patches = new Float64Array(CELLS / 4 * 3);
    let shaded = 0, sway = 0;
    const time = 7.25;
    for (const tree of trees) {
        // The front takes half a second to cross a cell. Even with individual
        // variation it must reach every neighbour in order.
        const delay = tree.arrival - (tree.i % SIDE) * 0.5 - Math.floor(tree.i / SIDE) * 0.125;
        if (delay < 0.3125 || delay > 0.3925) throw new Error('gust lost its travel time');
        const patch = 3 * (Math.floor(tree.z / 8) * (SIDE / 2) + Math.floor(tree.x / 8));
        const area = Math.PI * tree.radius ** 2;
        shaded += area;
        sway += area * Math.sin(time - tree.arrival);
        patches[patch] += area;
        patches[patch + 1] += area * Math.cos(tree.arrival);
        patches[patch + 2] += area * Math.sin(tree.arrival);
    }
    let lit = 0, gust = 0;
    for (let p = 0; p < patches.length; p += 3) {
        lit += 64 - patches[p]!;
        gust += patches[p + 1]! * Math.sin(time) - patches[p + 2]! * Math.cos(time);
    }
    if (Math.abs(lit + shaded - CELLS * 16) > 1e-7 || Math.abs(gust - sway) > 1e-7) throw new Error('patch totals changed');
    return { trees, lit, gust };
}

export function groveHolds(): string {
    const seed = seedPlot();
    const removed = seed[CLEARING]! * CELLS + CLEARING;
    const before = summary(revisit(FELL, false), FELL);
    const cut = summary(revisit(FELL, true), FELL);
    const missing = before.trees.find((t) => t.key === removed);
    if (!missing || cut.trees.some((t) => t.key === removed) || Math.abs(cut.lit - before.lit - Math.PI * missing.radius ** 2) > 1e-7) {
        throw new Error('tree or shadow survived removal');
    }
    let live: Int16Array = seed;
    for (let year = 1; year <= 24; year++) {
        live = grow(live, year, true);
        const a = summary(live, year);
        const b = summary(revisit(year, true), year);
        if (a.trees.length !== b.trees.length || a.lit !== b.lit || a.gust !== b.gust ||
            a.trees.some((t, i) => t.key !== b.trees[i]!.key || (year >= FELL && t.key === removed) || t.arrival !== b.trees[i]!.arrival)) {
            throw new Error(`clearing changed on return in year ${year}`);
        }
    }
    if (live[CLEARING] === EMPTY || live[CLEARING]! < FELL) throw new Error('no new generation in the clearing');
    // With the old tree left standing, its north-west neighbour recruits in year 12.
    // Its replacement in the clearing is only a year old then and cannot supply seed.
    const neighbour = CLEARING - SIDE - 1;
    if (revisit(24, false)[neighbour] !== 12 || live[neighbour] !== EMPTY) throw new Error('missing seed source went unnoticed');
    const last = summary(live, 24);
    return `24 years, ${last.trees.length} trees, ${last.trees.filter((t) => t.born > 0).length} recruits, replacement in year ${live[CLEARING]}`;
}
