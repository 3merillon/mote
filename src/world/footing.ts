/**
 * WHY: the nearest four rays alone give a pebble as much say over the view as the slope.
 * Fit the slope on the connected part of the 5 by 5 grid, keeping the actual ground under
 * the boot for collision. There is no slope between the top of a cliff and its foot.
 */
import type { Vec3 } from '../camera.ts';
import type { Feet } from '../gpu/look.ts';
import { along, cross, dot, further, unit } from '../vectors.ts';
import { KNEELING, STEP_UP, type Support } from './foot.ts';
import { LEAST, type Probe } from './approach.ts';

export const BLOCKED = 2e9; // feet.wgsl, distinct from a missing floor (1e9)
export const THROUGH = 3e9; // there is no floor: a hole goes right through the world
const SIDE = 5, SPACING = 0.25, CENTRE = 2;
// A larger rise needs a second interval confirming the same grade.
const GRADE = SPACING;
const neighbours = Array.from({ length: SIDE * SIDE }, (_, i) =>
    [i - SIDE, i + SIDE, i - 1, i + 1].filter(j => j >= 0 && j < SIDE * SIDE && (Math.abs(j - i) === SIDE || Math.floor(i / SIDE) === Math.floor(j / SIDE))));

/** These axes are the ones used to lay out the rays in feet.wgsl. */
export class Footing {
    private side: Vec3;
    private other: Vec3;
    private at: Vec3;
    private radius: number;
    private heights: Float32Array;
    private patch = new Uint8Array(SIDE * SIDE);
    readonly edge: { at: Vec3; out: Vec3 } | null;

    constructor({ at, down }: Feet, heights: Float32Array) {
        this.side = unit(cross(down, Math.abs(down[0]) > 0.8 ? [0, 1, 0] : [1, 0, 0]));
        this.other = cross(down, this.side);
        this.at = at;
        this.radius = Math.hypot(...at);
        this.heights = heights;
        this.edge = this.sideOfRock();
        // Don't drop a boot into an isolated hole in the grid. Require
        // support on both sides in both directions, so a brink stays a brink.
        for (let y = 1; y < SIDE - 1; y++) for (let x = 1; x < SIDE - 1; x++) {
            const i = y * SIDE + x;
            const left = heights[i - 1]!, right = heights[i + 1]!, front = heights[i - SIDE]!, back = heights[i + SIDE]!;
            const across = (left + right) / 2, along = (front + back) / 2;
            if (Math.abs(across) >= 1e8 || Math.abs(across - along) > 0.08 ||
                Math.abs(left - right) > STEP_UP || Math.abs(front - back) > STEP_UP) continue;
            const level = (across + along) / 2;
            if (heights[i]! < 1e8 && heights[i]! >= level - 0.15) continue;
            if (this.heights === heights) this.heights = heights.slice();
            this.heights[i] = level;
        }
    }

    /** At a sharp corner the whole row ahead can still see the flat floor.
     * Rays to one side that start in rock have no floor height. A run of
     * them bordering clear ground gives an independent horizontal stop. */
    private sideOfRock(): Footing['edge'] {
        let x = 0, y = 0, count = 0, sx = 0, sy = 0;
        for (let i = 0; i < SIDE * SIDE; i++) {
            if (this.heights[i] !== BLOCKED) continue;
            const u = i % SIDE - CENTRE, v = Math.floor(i / SIDE) - CENTRE;
            sx -= u;
            sy -= v;
            for (const j of neighbours[i]!) {
                if (this.heights[j]! > -LEAST) continue;
                x += (u + j % SIDE - CENTRE) / 2;
                y += (v + Math.floor(j / SIDE) - CENTRE) / 2;
                count++;
            }
        }
        if (count < 2 || Math.hypot(sx, sy) < 2) return null;
        const at = along(this.at, 1, along(this.side, x, this.other, y), SPACING / count);
        return { at, out: unit(along(this.side, sx, this.other, sy)) };
    }

    /** A single discontinuity is a ledge. A continuing rise is a ramp even
     * when the rise across two probes exceeds the height of a step. */
    private joined(i: number, j: number): boolean {
        const h = this.heights, rise = h[j]! - h[i]!;
        if (Math.abs(rise) <= GRADE) return true;
        if (!(Math.abs(h[j]!) < 1e8)) return false;
        const tolerance = Math.min(0.18, 0.06 + Math.abs(rise) * 0.18);
        const before = 2 * i - j, after = 2 * j - i;
        return neighbours[i]!.includes(before) && Math.abs(h[i]! - h[before]! - rise) < tolerance ||
            neighbours[j]!.includes(after) && Math.abs(h[after]! - h[j]! - rise) < tolerance;
    }

    /** At rest the forward probes coincide. Check the incline against the
     * independent grid under the boot instead. */
    matches(at: Vec3, out: Vec3): boolean {
        const base = further(this.at, at, out), dx = dot(this.side, out) * SPACING, dy = dot(this.other, out) * SPACING;
        const tilt = dot(out, unit(this.at));
        let low = Infinity, high = -Infinity, count = 0;
        for (let i = 0; i < SIDE * SIDE; i++) {
            const h = this.heights[i]!;
            if (!(Math.abs(h) < 1e8)) continue;
            const off = base + dx * (i % SIDE - CENTRE) + dy * (Math.floor(i / SIDE) - CENTRE);
            if (Math.abs(off + h * tilt) > 0.04) continue;
            low = Math.min(low, h);
            high = Math.max(high, h);
            if (++count >= 5 && high - low > 0.35) return true;
        }
        return false;
    }

    atFoot(place: Vec3, move: Vec3): Support | null {
        const x = CENTRE + further(place, this.at, this.side) / SPACING;
        const y = CENTRE + further(place, this.at, this.other) / SPACING;
        const h = this.heights, patch = this.patch;
        let first = -1, nearest = 0.85 ** 2, peak = -Infinity;
        // Retain the upper lip while any of the boot is on it. A ray starting in rock is unknown.
        for (let i = 0; i < SIDE * SIDE; i++) {
            if (!(Math.abs(h[i]!) < 1e8)) continue;
            const d = (i % SIDE - x) ** 2 + (Math.floor(i / SIDE) - y) ** 2;
            if (d < nearest) { nearest = d; first = i; }
            if (d < 0.8 ** 2 && h[i]! > peak) { peak = h[i]!; patch[0] = i; }
        }
        if (first < 0) return null;
        if (peak - h[first]! > GRADE) first = patch[0]!;
        patch[0] = first;
        let count = 1, seen = 1 << first;
        for (let i = 0; i < count; i++) {
            const k = patch[i]!;
            for (const j of neighbours[k]!) {
                if ((seen & (1 << j)) || !this.joined(k, j)) continue;
                patch[count++] = j;
                seen |= 1 << j;
            }
        }

        // Bilinear contact on that tier, and a plane through it for the view. Reweight by the
        // residual once so one proud stone has little leverage, even on a sloping patch.
        let top = 0, weight = 0, a = 0, b = 0, level = h[first]!;
        for (let pass = 0; pass < 2; pass++) {
            let w = 0, u = 0, v = 0, z = 0, uu = 0, uv = 0, vv = 0, uz = 0, vz = 0;
            for (let i = 0; i < count; i++) {
                const k = patch[i]!, dx = k % SIDE - x, dy = Math.floor(k / SIDE) - y, high = h[k]!;
                if (pass === 0) {
                    const share = Math.max(0, 1 - Math.abs(dx)) * Math.max(0, 1 - Math.abs(dy));
                    top += share * high;
                    weight += share;
                }
                const miss = high - (level + a * dx + b * dy);
                const f = 1 / ((1 + 0.4 * (dx * dx + dy * dy)) * (pass === 0 ? 1 : 1 + (miss / 0.04) ** 2));
                w += f; u += f * dx; v += f * dy; z += f * high;
                uu += f * dx * dx; uv += f * dx * dy; vv += f * dy * dy;
                uz += f * dx * high; vz += f * dy * high;
            }
            uu -= u * u / w; uv -= u * v / w; vv -= v * v / w;
            uz -= u * z / w; vz -= v * z / w;
            const det = uu * vv - uv * uv;
            if (det < 1e-6) break;
            a = (uz * vv - vz * uv) / det;
            b = (vz * uu - uz * uv) / det;
            level = (z - a * u - b * v) / w;
        }
        const floor = weight > 0 ? top / weight : h[first]!;
        const rest = Math.max(floor - 0.10, Math.min(floor + 0.10, level));
        const climb = (a * dot(move, this.side) + b * dot(move, this.other)) / SPACING;
        // Rolling a sphere over the actual hits gives a continuous lower bound as
        // successive facets take over. A single steep normal has no such property.
        let clear = floor + LEAST;
        for (let i = 0; i < SIDE * SIDE; i++) {
            const top = h[i]!;
            if (top <= floor || top > floor + STEP_UP) continue;
            const d2 = ((i % SIDE - x) ** 2 + (Math.floor(i / SIDE) - y) ** 2) * SPACING ** 2;
            if (d2 < KNEELING ** 2) clear = Math.max(clear, top + LEAST + Math.sqrt(KNEELING ** 2 - d2) - KNEELING);
        }
        return { floor: this.radius + floor, rest: this.radius + rest, climb, clear: this.radius + clear };
    }
}

/** Outside the grid during a hitch, use only nearby samples along this very path. A probe
 * inside rock may report the top of the arch above it. Never stand on that. */
export function underWay(points: readonly Probe[], place: Vec3, up: Vec3, course: Vec3): Support | null {
    const end = points[points.length - 1]!.at, start = points[0]!.at;
    const along = further(end, start, course);
    if (along < 0.1 || along < 0.94 * Math.hypot(further(end, start, cross(course, up)), along)) return null;
    let nearest = 0.19 ** 2, floor = NaN;
    for (const p of points) {
        if (p.hidden || p.far <= 0 || !Number.isFinite(p.top) || p.top > 0) continue;
        const x = p.at[0] - place[0], y = p.at[1] - place[1], z = p.at[2] - place[2];
        const d = x * x + y * y + z * z - (x * up[0] + y * up[1] + z * up[2]) ** 2;
        if (d < nearest) { nearest = d; floor = Math.hypot(...p.at) + p.top; }
    }
    return Number.isFinite(floor) ? { floor, rest: floor, climb: 0 } : null;
}
