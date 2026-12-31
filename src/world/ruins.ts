/**
 * WHY: halls of stone that the World Tree has grown round: where they stand, for the shaders (ruins.wgsl) and for whoever digs. None of them is in the ground until a spade comes near it. Then the hollow round it is
 * dug at the same time, as a shape of its own right before the spade's, so it is kept, taken back and done again with the stroke that opened it.
 */
import type { Vec3 } from '../camera.ts';
import { constant, structLayout, Records } from '../gpu/layout.ts';
import { shaderText } from '../gpu/programs.ts';
import { SHAPE_BYTES, KIND, PASSING, WIDE, read, stepsOf, type Edit } from './shapes.ts';
import { bent, stump } from './tree-fall.ts';
import { site } from './tree-site.ts';

const STEP = constant(shaderText('field'), 'STEP');
/** Radii of their hollows, kilometres: a few as large as the halls in the trunk, and more that somebody could walk through in a quarter of an hour. Those in the trunk and its foot first. */
const IN_TRUNK = [2.3, 2, 1.7, 1.4, 1.1, 0.8, 0.6, 0.45, 0.33, 0.24, 0.17], IN_LIMBS = [1.8, 1.5, 1.25, 1, 0.85, 0.7, 0.6, 0.5, 0.42, 0.36, 0.3, 0.25, 0.21, 0.18, 0.15, 0.14, 0.12, 0.11];
const ROUGH = 0.1, SEED = 20;
/** Of its radius: so much wood is there round the hollow of each at least. */
const ROUND = 0.2;
/** So many places are tried for each. */
const TRIES = 400;

export interface Ruin extends Edit { readonly to: Vec3; readonly seed: number; readonly deep: number }

type Km = readonly [number, number, number];
/** How deep a place lies in the limbs, kilometres, as `wood_at` (wood.wgsl) has it before the flutes. */
export function deepIn(skeleton: Float32Array, p: Km): number {
    const [x, y, z] = bent([p[0], p[1], p[2]], 0);
    let best = -1e3;
    for (let i = 0; skeleton[i + 3]! < 0; i += -8 * skeleton[i + 3]!) {
        if (Math.max(skeleton[i]! - x, x - skeleton[i + 4]!, skeleton[i + 1]! - y, y - skeleton[i + 5]!, skeleton[i + 2]! - z, z - skeleton[i + 6]!) > 0) continue;
        for (let j = i + 8; j < i - 8 * skeleton[i + 3]!; j += 8) {
            const ax = skeleton[j]!, ay = skeleton[j + 1]!, az = skeleton[j + 2]!, a = skeleton[j + 3]!, dx = skeleton[j + 4]! - ax, dy = skeleton[j + 5]! - ay, dz = skeleton[j + 6]! - az, b = skeleton[j + 7]!;
            const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz)));
            best = Math.max(best, a + t * (b - a) - Math.hypot(x - ax - t * dx, y - ay - t * dy, z - az - t * dz));
        }
        if (i > skeleton.length) break;
    }
    return best;
}

/** Is a ball there clear of the halls in the trunk (`chambers`, fossil.wgsl), and of the places where the tree is broken? */
function clear([x, y, z]: Km, wide: number): boolean {
    if (Math.hypot(x - stump[0], y - stump[1], z - stump[2]) < 6 + wide || Math.hypot(x - 37.8, y - 35.8, z - 13.8) < 6 + wide) return false;
    if (y > 80 || Math.hypot(x, z) > 27) return true;
    if (z > -1.5 - wide && Math.abs(y - 9.5) < 9 + wide && Math.abs(x + 0.23 * y - 2.4) < 9 + wide) return false;
    for (let t = 0; t < 7; t++) {
        const dz = y - (12 + 8.3 * t + 1.8 * Math.sin(2.1 * t)), angle = 1.91 * (t - 1) + 0.25 * Math.sin(3 * t), u = x * Math.cos(angle) - z * Math.sin(angle), v = x * Math.sin(angle) + z * Math.cos(angle);
        if (Math.abs(dz) < 5.5 + wide && ((v > -1.5 - wide && u + 1.9 * Math.sin(1.9 * t) > -7 - wide && u + 1.9 * Math.sin(1.9 * t) < 9 + wide) || (v < 1.5 + wide && Math.abs(1.7 - u) < 6 + wide))) return false;
    }
    return true;
}

/** Where they stand: always the same places in the same tree. */
export function placeRuins(skeleton: Float32Array): Ruin[] {
    let state = SEED;
    const next = (): number => { state = Math.imul(state ^ state >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; const v = Math.imul(state ^ state >>> 12, 0x297a2d39); return ((v ^ v >>> 15) >>> 0) / 2 ** 32; };
    const tapers: number[] = [];
    for (let i = 0; skeleton[i + 3]! < 0; i += -8 * skeleton[i + 3]!) for (let j = i + 8; j < i - 8 * skeleton[i + 3]!; j += 8) tapers.push(j);
    const found: (Ruin & { readonly km: Km })[] = [];
    const trunk = (j: number): boolean => Math.hypot(skeleton[j]!, skeleton[j + 2]!) < 3 && Math.hypot(skeleton[j + 4]!, skeleton[j + 6]!) < 3 && skeleton[j + 7]! > 5;
    for (const [wide, low] of [...IN_TRUNK.map((v) => [v, true] as const), ...IN_LIMBS.map((v) => [v, false] as const)]) {
        const fits = tapers.filter((j) => trunk(j) === low && Math.max(skeleton[j + 3]!, skeleton[j + 7]!) > 1.3 * wide + 0.6);
        for (let n = 0; n < TRIES && fits.length > 0; n++) {
            const j = fits[Math.floor(next() * fits.length)]!, t = next(), r = skeleton[j + 3]! + t * (skeleton[j + 7]! - skeleton[j + 3]!), turn = 2 * Math.PI * next(), up = 2 * next() - 1, out = r * Math.sqrt(next());
            const q = [Math.cos(turn) * Math.sqrt(1 - up * up), up, Math.sin(turn) * Math.sqrt(1 - up * up)].map((v, k) => v * out + skeleton[j + k]! + t * (skeleton[j + 4 + k]! - skeleton[j + k]!));
            // Back through the bends of the limbs.
            let p: Km = [q[0]!, q[1]!, q[2]!];
            for (let k = 0; k < 8; k++) { const b = bent([p[0], p[1], p[2]], 0); p = [p[0] + q[0]! - b[0], p[1] + q[1]! - b[1], p[2] + q[2]! - b[2]]; }
            // The floor was level once. High up in the crown it no longer is.
            const way = 2 * Math.PI * next(), tilt = (0.08 + 0.004 * Math.max(0, p[1])) * (2 * next() - 1), long = wide * (1.1 + 1.6 * next());
            const to: Km = [Math.cos(way) * Math.cos(tilt) * long, Math.sin(tilt) * long, Math.sin(way) * Math.cos(tilt) * long], ends = [-0.5, 0.5].map((s): Km => [p[0] + s * to[0], p[1] + s * to[1], p[2] + s * to[2]]);
            const flutes = p[1] > 1 && p[1] < 80 && Math.hypot(p[0], p[2]) < 28 ? 2 : 0, need = wide * (1 + ROUND) + 0.45 + flutes, deep = Math.min(...ends.map((e) => deepIn(skeleton, e)));
            // Deep enough that nothing shows, and not so deep that nobody would find it.
            if (deep < need || deep > need + 0.6 + 1.5 * wide || p[1] < -7 || !ends.every((e) => clear(e, 1.2 * wide))) continue;
            if (found.some((o) => Math.hypot(o.km[0] - p[0], o.km[1] - p[1], o.km[2] - p[2]) < 2.6 * (wide + o.radius / 1000) + 0.5 * long)) continue;
            const world = ([x, y, z]: Km, from: Vec3): Vec3 => from.map((v, k) => v + 1000 * (y * site.up[k]! + x * site.north[k]! + z * site.east[k]!)) as unknown as Vec3;
            found.push({ km: p, at: world(ends[0]!, site.anchor.map((v) => v * STEP) as unknown as Vec3), to: world(to, [0, 0, 0]), radius: 1000 * wide, rough: ROUGH, ruin: true, seed: found.length, deep: 1000 * deepIn(skeleton, p) });
            break;
        }
    }
    return found;
}

const wgsl = shaderText('ruins'), LAYOUT = structLayout(wgsl || 'struct Ruin { at : vec3i, radius : f32, to : vec3f, deep : f32 }', 'Ruin'), MOST = wgsl ? constant(wgsl, 'RUINS') : 0;
/** As the card has them. */
export function ruinRecords(ruins: readonly Ruin[]): ArrayBuffer {
    const all = new Records(LAYOUT, Math.max(1, MOST));
    ruins.slice(0, MOST).forEach((ruin, k) => { all.set('at', stepsOf(ruin.at), k); all.set('radius', ruin.radius, k); all.set('to', ruin.to, k); all.set('deep', ruin.deep, k); });
    return all.bytes;
}

/** How far the lines of two shapes are from each other, at least: near enough, for either is short against its width. */
function between(a: Edit, b: Edit): number {
    let least = Infinity;
    const at = (s: Edit, t: number): Vec3 => s.at.map((v, k) => v + t * (s.to?.[k] ?? 0)) as unknown as Vec3;
    for (let i = 0; i <= 8; i++) {
        const p = at(a, i / 8), to = b.to ?? [0, 0, 0], long = to[0] ** 2 + to[1] ** 2 + to[2] ** 2, t = long > 0 ? Math.min(1, Math.max(0, p.reduce((sum, v, k) => sum + (v - b.at[k]!) * to[k]!, 0) / long)) : 0;
        least = Math.min(least, Math.hypot(...at(b, t).map((v, k) => v - p[k]!)));
        if (!a.to) break;
    }
    return least;
}
/** A shape that takes only what gives way leaves the stones of a hall as they are, if it is not so much wider than the hall that they would hang in the air: `hall_left`, ruins.wgsl. */
const spared = (s: Edit, ruin: Ruin): boolean => !s.ground && (s.hold ?? 0) > 0 && Math.min(s.radius, s.end ?? s.radius) <= CRUMBS * ruin.radius;
const CRUMBS = wgsl ? constant(wgsl, 'CRUMBS') : 0;
const touches = (s: Edit, ruin: Ruin): boolean => between(s, ruin) < Math.max(s.radius, s.end ?? 0) * (1 + (s.rough ?? 0)) + ruin.radius * (1 + ROUGH);
/** The same shape, told to leave those it touches. */
export function sparing<T extends Edit>(ruins: readonly Ruin[], s: T): T { return ruins.some((ruin) => spared(s, ruin) && touches(s, ruin)) ? { ...s, halls: true } : s; }
/** Does a shape leave nothing of one? */
function takesAll(s: Edit, ruin: Ruin): boolean {
    return !s.ground && !s.keeps && !spared(s, ruin) && between(s, ruin) + 0.5 * Math.hypot(...ruin.to) + ruin.radius * (1 + ROUGH) <= Math.min(s.radius, s.end ?? s.radius) * (1 - (s.rough ?? 0) - (s.hold ?? 0));
}
/**
 * Which of `ruins` these shapes meet. `opens`: the hollows of those that nobody has opened before: in `all`, the first `count` shapes of the world, or in `coming`. `stand`: those that nobody has taken away as a whole. Such
 * a one does not come back, whatever has been put there since.
 */
export function meets(ruins: readonly Ruin[], shapes: readonly Edit[], all: ArrayBuffer, count: number, coming: readonly ArrayBuffer[]): { opens: Edit[]; stand: Ruin[] } {
    const near = ruins.filter((ruin) => shapes.some((s) => !s.ground && touches(s, ruin) && !takesAll(s, ruin)));
    if (near.length === 0) return { opens: [], stand: near };
    const passing = shapes.every((s) => s.passing), open = new Set<number>(), gone = new Set<number>(), look = (bytes: ArrayBuffer, many: number): void => {
        const words = new Uint32Array(bytes), floats = new Float32Array(bytes), step = SHAPE_BYTES / 4, wide = Math.min(...near.map((ruin) => ruin.radius));
        for (let n = 0; n < many; n++) {
            const kind = words[n * step + KIND]!;
            // One that a show has opened is closed again at the next visit, and then what somebody dug there has to open it by itself.
            if ((kind & RUIN) !== 0) { if (passing || (kind & PASSING) === 0) open.add(read(bytes, n).seed); }
            else if (floats[n * step + WIDE]! > wide) { const s = read(bytes, n); for (const ruin of near) if (!gone.has(ruin.seed) && takesAll(s, ruin)) gone.add(ruin.seed); }
        }
    };
    look(all, count);
    for (const bytes of coming) look(bytes, bytes.byteLength / SHAPE_BYTES);
    const stand = near.filter((ruin) => !gone.has(ruin.seed));
    return { stand, opens: stand.filter((ruin) => !open.has(ruin.seed)).map((ruin) => ({ ...ruin, passing })) };
}
const RUIN = constant(shaderText('edits'), 'RUIN');
