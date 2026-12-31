/**
 * WHY: how a piece of rock that has come loose falls, rolls and comes to rest. All it needs is how far the nearest rock is, at the points of a cube (piece-solid.wgsl): once of the piece itself, which says
 * what it weighs, where its middle is, how hard it is to turn and what it touches the ground with; and of the land round it, again and again on its way. Nothing here asks the card, so the checks run it alone.
 *
 * It goes in short steps of time, and in each every point of it that is in the ground is pushed out along the way out of the ground there, and held by friction, until none of them goes in any further.
 */
import type { Vec3 } from '../camera.ts';
import { about, after, axesOf, type Turn } from '../turn.ts';
import { cross, dot, plus } from '../vectors.ts';

/** Points along an edge of a cube: CUBE, piece-solid.wgsl. */
export const CUBE = 48;
const STEPS = 240;              // of time a second
const LONGEST = 1 / 20;         // seconds of a frame that count: a longer one goes slower instead
const ROUNDS = 5;               // through all that touches, in each step
const TOUCHES = 320;            // points that may touch
const GRIP = 0.75, SPRING = 0.12;
const SETTLED = 0.7;            // seconds it must lie nearly still before it is left alone

/** How far the nearest rock is at the points of a cube, metres, below zero in the rock. */
export class Cube {
    readonly low: Vec3; readonly step: number; readonly far: Float32Array;
    constructor(low: Vec3, step: number, far: Float32Array) { this.low = low; this.step = step; this.far = far; }

    /** Where no point is known all round, nothing is. */
    at(x: number, y: number, z: number): number {
        const { low, step, far } = this, u = (x - low[0]) / step, v = (y - low[1]) / step, w = (z - low[2]) / step;
        if (!(u >= 0 && v >= 0 && w >= 0 && u < CUBE - 1 && v < CUBE - 1 && w < CUBE - 1)) return Infinity;
        const i = Math.floor(u), j = Math.floor(v), k = Math.floor(w), a = u - i, b = v - j, c = w - k, o = i + CUBE * (j + CUBE * k), n = CUBE * CUBE;
        const row = (q: number): number => far[q]! + (far[q + 1]! - far[q]!) * a;
        const near = row(o) + (row(o + CUBE) - row(o)) * b, away = row(o + n) + (row(o + n + CUBE) - row(o + n)) * b;
        return near + (away - near) * c;
    }
    /** The way out of the rock there, of length one. */
    out(x: number, y: number, z: number): Vec3 | null {
        const h = 0.75 * this.step;
        const g: Vec3 = [this.at(x + h, y, z) - this.at(x - h, y, z), this.at(x, y + h, z) - this.at(x, y - h, z), this.at(x, y, z + h) - this.at(x, y, z - h)];
        const l = Math.hypot(...g);
        return l > 1e-9 && Number.isFinite(l) ? [g[0] / l, g[1] / l, g[2] / l] : null;
    }
}

/** What a piece is, before it moves. Lengths in metres, and a cubic metre weighs one. */
export interface Weighed {
    readonly weight: number;
    /** Its middle, in the place where it was cut out. */
    readonly middle: Vec3;
    /** How hard it is to turn round each axis, the other way round: three rows. */
    readonly turns: readonly number[];
    /** Points on its face, from its middle. */
    readonly points: readonly Vec3[];
    /** The furthest of them. */
    readonly reach: number;
}
export function weigh(cube: Cube): Weighed | null {
    const { step, far, low } = cube, cell = step ** 3;
    let weight = 0;
    const sum = [0, 0, 0], two = [0, 0, 0, 0, 0, 0];
    for (let o = 0; o < CUBE ** 3; o++) {
        const part = Math.min(1, Math.max(0, 0.5 - far[o]! / step));
        if (part === 0) continue;
        const p = [o % CUBE * step, Math.floor(o / CUBE) % CUBE * step, Math.floor(o / (CUBE * CUBE)) * step], w = part * cell;
        weight += w;
        for (let i = 0; i < 3; i++) sum[i]! += w * p[i]!;
        two[0]! += w * p[0]! * p[0]!; two[1]! += w * p[1]! * p[1]!; two[2]! += w * p[2]! * p[2]!;
        two[3]! += w * p[0]! * p[1]!; two[4]! += w * p[0]! * p[2]!; two[5]! += w * p[1]! * p[2]!;
    }
    if (weight < 20 * cell) return null;
    const m = sum.map((v) => v / weight), of = (k: number, i: number, j: number): number => two[k]! - weight * m[i]! * m[j]!;
    const xx = of(0, 0, 0), yy = of(1, 1, 1), zz = of(2, 2, 2), xy = of(3, 0, 1), xz = of(4, 0, 2), yz = of(5, 1, 2), own = weight * step * step / 6;
    const turns = turnedRound([yy + zz + own, -xy, -xz, -xy, xx + zz + own, -yz, -xz, -yz, xx + yy + own]);
    const middle = plus(low, 1, m as Vec3), points: Vec3[] = [];
    // From outside towards the middle, in directions spread evenly, until there is rock.
    let reach = 0;
    for (let k = 0; k < TOUCHES; k++) {
        const y = 1 - 2 * (k + 0.5) / TOUCHES, r = Math.sqrt(1 - y * y), turn = k * 2.399963, way: Vec3 = [r * Math.cos(turn), y, r * Math.sin(turn)];
        for (let away = 0.9 * CUBE * step, was = Infinity; away > 0; away -= 0.5 * step) {
            const p = plus(middle, away, way), here = cube.at(...p);
            if (here <= 0) {
                const back = Number.isFinite(was) ? 0.5 * step * -here / Math.max(1e-9, was - here) : 0;
                points.push([way[0] * (away + back), way[1] * (away + back), way[2] * (away + back)]);
                reach = Math.max(reach, away + back);
                break;
            }
            was = here;
        }
    }
    return points.length < 20 ? null : { weight, middle, turns, points, reach };
}
function turnedRound(m: readonly number[]): number[] {
    const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
    const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, all = a * A + b * B + c * C;
    return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / all);
}

/** Three columns: where a turn takes the axes. */
const columns = (q: Turn): [Vec3, Vec3, Vec3] => { const { right, up, ahead } = axesOf(q); return [right, up, [-ahead[0], -ahead[1], -ahead[2]]]; };
export const turned = (q: Turn, v: Vec3): Vec3 => { const [a, b, c] = columns(q); return [a[0] * v[0] + b[0] * v[1] + c[0] * v[2], a[1] * v[0] + b[1] * v[1] + c[1] * v[2], a[2] * v[0] + b[2] * v[1] + c[2] * v[2]]; };

interface Touch { readonly r: Vec3; readonly n: Vec3; readonly s: Vec3; readonly t: Vec3; readonly deep: number; readonly back: number; readonly k: [number, number, number]; push: number; held: [number, number] }

/** One that moves. The middle of the world is the origin, and all falls towards it. */
export class Tumble {
    readonly what: Weighed;
    at: Vec3;
    turn: Turn = [0, 0, 0, 1];
    speed: Vec3; spin: Vec3;
    /** It lies still, and nothing is reckoned any more. */
    rests = false;
    /** Seconds since it came loose. */
    age = 0;
    touching = 0;
    /** It is thrown out of a hole that it fits to a hair, lump by lump. So at first the walls let it pass. */
    fits = false;
    private readonly pull: number;
    private still = 0;
    private left = 0;

    constructor(what: Weighed, speed: Vec3, spin: Vec3, pull = 9.81) {
        this.what = what;
        this.at = [...what.middle];
        this.speed = [...speed];
        this.spin = [...spin];
        this.pull = pull;
    }

    /** `land`: how far the nearest rock is, at least as far round as this can get in that time. */
    step(seconds: number, land: { at(x: number, y: number, z: number): number; out(x: number, y: number, z: number): Vec3 | null }): void {
        if (this.rests) return;
        this.left = Math.min(LONGEST, this.left + seconds);
        const dt = 1 / STEPS;
        for (; this.left >= dt && !this.rests; this.left -= dt) this.once(dt, land);
    }

    private once(dt: number, land: { at(x: number, y: number, z: number): number; out(x: number, y: number, z: number): Vec3 | null }): void {
        const { what, at, pull } = this, { weight, points, reach } = what, up = Math.hypot(...at), size = Math.cbrt(weight), pace = Math.sqrt(pull * size);
        this.age += dt;
        const out = this.fits ? Math.min(1, this.age / (1.2 * Math.sqrt(reach / pull))) : 1, slips = 0.3 * reach * (1 - out * out * (3 - 2 * out));
        if (out === 1) this.fits = false;
        for (let i = 0; i < 3; i++) this.speed[i]! -= pull * dt * at[i]! / up;
        const [a, b, c] = columns(this.turn), T = what.turns;
        // How a push at `r` along `n` turns it.
        const twist = (v: Vec3): Vec3 => {
            const l = [dot(a, v), dot(b, v), dot(c, v)], w = [T[0]! * l[0]! + T[1]! * l[1]! + T[2]! * l[2]!, T[3]! * l[0]! + T[4]! * l[1]! + T[5]! * l[2]!, T[6]! * l[0]! + T[7]! * l[1]! + T[8]! * l[2]!];
            return [a[0] * w[0]! + b[0] * w[1]! + c[0] * w[2]!, a[1] * w[0]! + b[1] * w[1]! + c[1] * w[2]!, a[2] * w[0]! + b[2] * w[1]! + c[2] * w[2]!];
        };
        const easy = (r: Vec3, n: Vec3): number => { const arm = cross(r, n); return 1 / (1 / weight + dot(arm, twist(arm))); };
        const moving = (r: Vec3): Vec3 => { const w = cross(this.spin, r); return [this.speed[0] + w[0], this.speed[1] + w[1], this.speed[2] + w[2]]; };
        const push = (r: Vec3, n: Vec3, much: number): void => {
            const turn = twist(cross(r, n));
            for (let i = 0; i < 3; i++) { this.speed[i]! += much / weight * n[i]!; this.spin[i]! += much * turn[i]!; }
        };
        const touches: Touch[] = [];
        for (const p of points) {
            const r: Vec3 = [a[0] * p[0] + b[0] * p[1] + c[0] * p[2], a[1] * p[0] + b[1] * p[1] + c[1] * p[2], a[2] * p[0] + b[2] * p[1] + c[2] * p[2]];
            const x = at[0] + r[0], y = at[1] + r[1], z = at[2] + r[2], far = land.at(x, y, z);
            if (!(far < -slips)) continue;
            const n = land.out(x, y, z);
            if (!n) continue;
            const s = square(n), t = cross(n, s), v = dot(moving(r), n);
            // It fitted the hole it came out of to a hair, and must not be thrown out of it for the hair.
            const lift = this.age < 0.35 ? 0 : Math.min(0.35 * pace, Math.max(0, -far - slips - 0.004 * reach) * 0.15 / dt);
            touches.push({ r, n, s, t, deep: lift, back: v < -0.25 * pace ? -SPRING * v : 0, k: [easy(r, n), easy(r, s), easy(r, t)], push: 0, held: [0, 0] });
        }
        this.touching = touches.length;
        for (let round = 0; round < ROUNDS && touches.length > 0; round++) {
            for (const c_ of touches) {
                const more = Math.max(-c_.push, (Math.max(c_.back, c_.deep) - dot(moving(c_.r), c_.n)) * c_.k[0]);
                c_.push += more;
                push(c_.r, c_.n, more);
                const most = GRIP * c_.push;
                for (const [i, way] of [[0, c_.s], [1, c_.t]] as const) {
                    const held = Math.min(most, Math.max(-most, c_.held[i]! - dot(moving(c_.r), way) * c_.k[i + 1]!)), by = held - c_.held[i]!;
                    c_.held[i] = held;
                    push(c_.r, way, by);
                }
            }
        }
        if (touches.length > 0) {
            // Rock that rolls crumbles at its corners, and that takes its swing, the more the longer it has gone on.
            const swing = Math.sqrt(size / pull), tired = 1 + this.age / (6 * swing), slower = Math.exp(-1.1 * tired * dt / swing), slide = Math.exp(-0.2 * tired * dt / swing);
            for (let i = 0; i < 3; i++) { this.spin[i]! *= slower; this.speed[i]! *= slide; }
        }
        for (let i = 0; i < 3; i++) this.at[i]! += dt * this.speed[i]!;
        const w = Math.hypot(...this.spin);
        if (w > 1e-9) this.turn = after(about([this.spin[0] / w, this.spin[1] / w, this.spin[2] / w], w * dt), this.turn);
        const slow = Math.hypot(...this.speed) < 0.03 * pace && w * size < 0.045 * pace;
        this.still = slow ? this.still + (touches.length > 0 ? dt : 0) : 0;
        if (this.still > SETTLED * Math.max(1, Math.sqrt(size / pull))) { this.rests = true; this.speed = [0, 0, 0]; this.spin = [0, 0, 0]; }
    }
}
const square = (n: Vec3): Vec3 => {
    const o: Vec3 = Math.abs(n[0]) > 0.7 ? [0, 1, 0] : [1, 0, 0], s = cross(n, o), l = Math.hypot(...s);
    return [s[0] / l, s[1] / l, s[2] / l];
};
