/**
 * WHY: a rock that has come loose can be stood on and walked into like any other. The card says where the ground is (feet.wgsl), but only that of the world: a piece is a ground of its own, and the walker asks
 * one. How far the rock of a piece is the host knows already, from its tumbling (tumble.ts), so that is added to the answers here, for the same places as feet.wgsl looks at.
 */
import type { Vec3 } from '../camera.ts';
import type { Feet } from '../gpu/look.ts';
import { cross, dot, gap, minus, plus, unit } from '../vectors.ts';
import { BLOCKED } from './footing.ts';

/** One piece as it lies now: places of the world go in. */
export interface Rock {
    readonly middle: Vec3; readonly reach: number;
    /** Metres between the points at which its distances are known. */
    readonly step: number;
    /** How far it is, below zero inside; Infinity where nobody knows, which is further out than `reach`. */
    far(p: Vec3): number;
    out(p: Vec3): Vec3 | null;
}
const RAYS = 25, SIDE = 5, SPACING = 0.25;      // as in feet.wgsl
const OVER = 8, ROOF = 600, LEANS = 0.35;
const NOTHING = 1e9;

/** So far along a ray lies the rock of a piece, or Infinity. */
export function hit(rock: Rock, from: Vec3, way: Vec3, most: number): number {
    const to = minus(rock.middle, from), on = dot(to, way), off = dot(to, to) - on * on, half = rock.reach * rock.reach - off;
    if (half <= 0) return Infinity;
    const end = Math.min(most, on + Math.sqrt(half));
    let t = Math.max(0, on - Math.sqrt(half)), was = t;
    for (let k = 0; k < 200 && t < end; k++) {
        const far = rock.far(plus(from, t, way));
        if (far <= 0) {
            // It lies between the last step and this one.
            for (let j = 0; j < 8; j++) { const middle = (was + t) / 2; if (rock.far(plus(from, middle, way)) <= 0) t = middle; else was = middle; }
            return t;
        }
        was = t;
        t += Math.max(0.12 * rock.step, Number.isFinite(far) ? 0.9 * far : 0.5 * rock.step);
    }
    return Infinity;
}

/** `points`: the places of the probes, as the walker laid them out; `eye`: from where he looks up to a roof. The answers of the card are changed where a piece is nearer than the ground. */
export function feel(rocks: readonly Rock[], from: Feet, eye: Vec3, points: readonly Vec3[], heights: Float32Array, probes: Float32Array): void {
    const last = points.at(-1) ?? from.at, wide = 2 * OVER + gap(from.at, last);
    const near = rocks.filter((rock) => gap(rock.middle, from.at) < rock.reach + wide || Math.abs(dot(minus(rock.middle, from.at), unit(cross(from.down, [0.3, 0.5, 0.8])))) < rock.reach + wide);
    if (near.length === 0) return;
    const { down } = from, side = unit(cross(down, Math.abs(down[0]) > 0.8 ? [0, 1, 0] : [1, 0, 0])), other = cross(down, side);
    const inside = (p: Vec3): boolean => near.some((rock) => rock.far(p) <= 0);
    for (let i = 0; i < RAYS; i++) {
        const at = plus(plus(from.at, (i % SIDE - 2) * SPACING, side), (Math.floor(i / SIDE) - 2) * SPACING, other);
        if (inside(at)) { heights[i] = inside(plus(at, -dot(minus(at, eye), down), down)) ? BLOCKED : NOTHING; continue; }
        if (heights[i]! >= NOTHING) continue;
        for (const rock of near) heights[i] = Math.max(heights[i]!, -hit(rock, at, down, -heights[i]!));
    }
    const up: Vec3 = [-down[0], -down[1], -down[2]];
    for (const rock of near) {
        const t = hit(rock, eye, up, ROOF), n = t < heights[RAYS]! ? rock.out(plus(eye, t, up)) : null;
        if (n && dot(n, down) >= LEANS) heights[RAYS] = t;
    }
    const count = points.length;
    points.forEach((p, k) => {
        for (const rock of near) {
            const known = rock.far(p), far = Number.isFinite(known) ? known : Math.max(0.05, gap(p, rock.middle) - rock.reach);
            if (far < probes[k * 4 + 3]!) {
                const out = (Number.isFinite(known) ? rock.out(p) : null) ?? unit(minus(p, rock.middle));
                probes.set([...out, far], k * 4);
            }
            const lift = known <= 0 ? OVER : 0, start = plus(p, lift, unit(p));
            if (lift > 0 && rock.far(start) <= 0) { probes[count * 4 + k] = NOTHING; continue; }
            const t = hit(rock, start, [-start[0], -start[1], -start[2]].map((v) => v / Math.hypot(...start)) as Vec3, 1e6), high = lift - t, land = probes[count * 4 + k]!;
            if (Number.isFinite(t) && (land >= NOTHING ? probes[k * 4 + 3]! === known : high > land)) probes[count * 4 + k] = high;
        }
    });
}
