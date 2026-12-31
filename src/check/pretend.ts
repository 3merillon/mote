/**
 * WHY: flying with simulated keys needs a ground that answers, and nothing else of the card. Here it is a sphere with hills of a known shape, and where a check wants them cliffs and
 * boulders, so where the ground is can be worked out exactly, and a flight of a minute takes a moment. The answers come some frames late, as the card's do.
 */
import { Camera, type Vec3 } from '../camera.ts';
import { FEET_REST, FEET_REST_IN_NEW } from '../gpu/frame-answers.ts';
import type { Renderer } from '../gpu/frame.ts';
import { constant } from '../gpu/layout.ts';
import type { Feet } from '../gpu/look.ts';
import { shaderText } from '../gpu/programs.ts';
import { along, cross, dot, minus, unit } from '../vectors.ts';
import { RADIUS } from '../world/ground.ts';
import { Walker } from '../world/walker.ts';

const FEET = shaderText('feet'), UNDER = constant(FEET, 'UNDER'), ALONG = constant(FEET, 'ALONG'), SECONDS = constant(FEET, 'SECONDS'), OVER = constant(FEET, 'OVER'),
    ROOF = constant(FEET, 'ROOF'), LEANS = constant(FEET, 'LEANS');
const BLOCKED = constant(FEET, 'BLOCKED');
const BACKS = 6;            // questions under way at most, as in frame.ts
const FIELD = 12;           // metres from one boulder to the next

/** Some number from 0 to 1 for a place on a grid, always the same one. */
const some = (i: number, j: number, k: number): number => { const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v); };

const PLACE = unit([0.2, 0.6, -0.8]), AHEAD: Vec3 = (() => { const w: Vec3 = [30, 8, 20], up = dot(w, PLACE); return unit([w[0] - PLACE[0] * up, w[1] - PLACE[1] * up, w[2] - PLACE[2] * up]); })();
const ASIDE = cross(AHEAD, PLACE);

export class Pretend {
    readonly walker = new Walker();
    /** Metres by which a point more than 60 m from the ground takes it to be lower than it is. On the card such a point has only the land at large, without its smaller hills. */
    rough = 0;
    /**
     * The land goes up by `high` metres, straight, so many metres ahead of where a pilot begins; `round`: on all sides of there, as the wall of a pit; `lean`: its face comes out over the
     * foot by so many degrees.
     */
    cliff: { ahead: number; high: number; round?: boolean; lean?: number } | null = null;
    /** Ahead of where a pilot begins, from `crest` metres on, the land falls away, by so many metres for each metre, down to a plain 3 km below. */
    falls = 0;
    crest = 0;
    /** A wall so many metres ahead, as high as `top`, and a shelf of rock that stands `out` of it from the height `low` up: a roof over whoever is under it. */
    shelf: { ahead: number; out: number; low: number; top: number } | null = null;
    /**
     * A wall of rock so many metres ahead as real ones are: blocks of 3.2 by 2.4 m that stand out by up to 2.5, on each of them smaller ones of 0.8 by 0.6 m with clefts between, and so ledges, roofs
     * and holes that an eye fits into and holes that it does not.
     */
    crag: { ahead: number; high: number } | null = null;
    /** What somebody has dug: from one place to another, metres ahead of where a pilot begins, to the right and over the level ground, so wide on every side, and its walls go in and out by such a share of that. */
    dug: { from: Vec3; to: Vec3; radius: number; rough: number }[] = [];
    /** Pictures until an answer is there; 0 as on a busy card, about a twelfth of a second. */
    lag = 0;
    /** Metres, the radius of the largest of the boulders that lie everywhere; 0 for none. */
    boulders = 0;
    /** Extra ground along and across the path in metres, for small steps and stones. */
    surface?: (x: number, y: number) => number;
    /** Rough at every size, as real mountains are: waves from a kilometre down to 8 m, each so many times as high as it is long. */
    rugged = 0;
    /** The ground as drawn is off by so large a share of its distance from the eye, up and down in turn, and jumps each time the distance has halved: bricks that load finer. */
    late = 0;
    private readonly post: { feet: Feet; eye: Vec3; off: number; due: number }[] = [];
    private frames = 0;
    private asked: { feet: Feet; off: number; frame: number } | null = null;
    private readonly renderer = { feet: null, look: { plain: false } } as unknown as Renderer;
    private readonly camera: Camera;
    private readonly hills: number;

    /** `hills`: metres from the valleys to the tops, which stand some kilometres apart. */
    constructor(camera: Camera, hills = 0) {
        this.camera = camera;
        this.hills = hills;
        camera.round = true;
        camera.guide = (_, wish, seconds) => this.walker.guide(camera, wish, seconds);
        camera.halt = () => this.walker.halt(camera);
    }

    /** Height of the ground in this direction, from the middle of the world. */
    land(p: Vec3): number {
        const u = unit(p);
        const extra = this.surface ? this.surface(dot(u, AHEAD) * RADIUS, dot(u, ASIDE) * RADIUS) : 0;
        return RADIUS + 0.5 * this.hills * (1 + Math.sin(u[0] * 2900) * Math.cos(u[2] * 2300)) + (this.cliff && this.beyond(u) > 0 ? this.cliff.high : 0) + this.waves(u) - Math.min(3000, this.falls * Math.max(0, dot(u, AHEAD) * RADIUS - this.crest)) + extra;
    }
    /** Metres from the edge of the cliff to a place behind it, below zero before it. */
    private beyond(u: Vec3): number {
        const { ahead, round } = this.cliff!, x = dot(u, AHEAD) * RADIUS;
        return (round ? Math.hypot(x, dot(u, ASIDE) * RADIUS) : x) - ahead;
    }
    private waves(u: Vec3): number {
        if (this.rugged === 0) return 0;
        const x = dot(u, AHEAD) * RADIUS, y = dot(u, ASIDE) * RADIUS;
        let high = 0;
        for (let long = 1024, k = 1; long >= 8; long /= 2, k++) {
            // Heights on a grid, turned a little from size to size, with a smooth way from one to the next.
            const c = Math.cos(k), s = Math.sin(k), a = (x * c + y * s) / long, b = (y * c - x * s) / long, i = Math.floor(a), j = Math.floor(b), p = a - i, q = b - j, f = p * p * (3 - 2 * p), g = q * q * (3 - 2 * q);
            const mix = (some(i, j, k) * (1 - f) + some(i + 1, j, k) * f) * (1 - g) + (some(i, j + 1, k) * (1 - f) + some(i + 1, j + 1, k) * f) * g;
            high += this.rugged * long * mix;
        }
        return high;
    }
    /** The boulders round here, by their middles. */
    private near(p: Vec3): { x: number; y: number; r: number }[] {
        if (this.boulders === 0) return [];
        const u = unit(p), x = dot(u, AHEAD) * RADIUS, y = dot(u, ASIDE) * RADIUS, found = [];
        for (let i = Math.floor(x / FIELD) - 1; i <= Math.floor(x / FIELD) + 1; i++) for (let j = Math.floor(y / FIELD) - 1; j <= Math.floor(y / FIELD) + 1; j++) {
            found.push({ x: (i + some(i, j, 1)) * FIELD - x, y: (j + some(i, j, 2)) * FIELD - y, r: this.boulders * some(i, j, 3) ** 3 });
        }
        return found;
    }
    /** Metres behind the wall that bears the shelf, below zero before it, and over the ground. */
    private before(p: Vec3): { x: number; y: number } { return { x: dot(unit(p), AHEAD) * RADIUS - this.shelf!.ahead, y: Math.hypot(...p) - this.land(p) }; }
    /** Metres straight down to the ground or a boulder, as they are drawn for an eye that is so far away. */
    private below(p: Vec3): number {
        if (this.dug.length > 0 && this.inside(p) > 0) {
            const up = unit(p);
            let t = 0;
            for (let i = 0; i < 400 && t < 100; i++) { const open = this.over(along(p, 1, up, -t)); if (open < 1e-3) break; t += Math.max(1e-3, 0.8 * open); }
            return t;
        }
        if (this.crag) return this.steps(p);
        if (this.shelf) { const { x, y } = this.before(p), { out, low, top } = this.shelf; return x > 0 || (x > -out && y > low) ? y - top : y; }
        let top = this.land(p);
        const far = Math.hypot(...p), flat = top;
        // A boulder lies in the ground by a third of its size.
        const face = this.face(p);
        if (face && face.x < 0 && face.high > face.at) top += this.cliff!.high;
        for (const { x, y, r } of this.near(p)) {
            const off = x * x + y * y;
            if (off < r * r && far > flat + r / 3) top = Math.max(top, flat + r / 3 + Math.sqrt(r * r - off));
        }
        return far - top;
    }
    /** A place before a face that leans out: metres from its foot, below zero before it, over the ground there, and how high the face hangs over that spot. */
    private face(p: Vec3): { x: number; high: number; at: number; out: number } | null {
        if (!this.cliff?.lean) return null;
        const u = unit(p), x = this.beyond(u), out = Math.tan(this.cliff.lean * Math.PI / 180), at = x < 0 ? -x / out : 0;
        return { x, high: Math.hypot(...p) - RADIUS - this.waves(u), at: at < this.cliff.high ? at : Infinity, out };
    }
    /** Metres behind the plane that a crag stands on, to the side, and over the ground. */
    private at(p: Vec3): [x: number, y: number, z: number] { const u = unit(p); return [dot(u, AHEAD) * RADIUS - this.crag!.ahead, dot(u, ASIDE) * RADIUS, Math.hypot(...p) - this.land(p)]; }
    /** How far the large block with these numbers stands out, and the small one. */
    private static large(i: number, j: number): number { return 2.5 * some(i, j, 5) ** 2; }
    private static small(i: number, j: number): number { return Pretend.large(Math.floor(i / 4), Math.floor(j / 4)) + 0.7 * some(i, j, 6) ** 2; }
    private blocks(p: Vec3): number {
        const [x, y, z] = this.at(p), { high } = this.crag!;
        const box = (out: number, wide: number, tall: number, i: number, j: number, cleft: number): number => {
            const a = -out - x, b = Math.abs(y - (i + 0.5) * wide) - wide / 2 + cleft, c = Math.max(j > 0 ? j * tall - z : -Infinity, z - Math.min(high, (j + 1) * tall));     // the lowest stand on the ground: no way out leads down there
            return a > 0 || b > 0 || c > 0 ? Math.hypot(Math.max(0, a), Math.max(0, b), Math.max(0, c)) : Math.max(a, b, c);
        };
        let far = Math.min(z, x > 0 && z < high ? Math.max(-x, z - high) : Math.hypot(Math.max(0, -x), Math.max(0, z - high)));
        for (const [wide, tall, cleft, out] of [[3.2, 2.4, 0, Pretend.large], [0.8, 0.6, 0.06, Pretend.small]] as const) {
            const i0 = Math.floor(y / wide), j0 = Math.floor(Math.min(z, high - 0.01) / tall);
            for (let i = i0 - 2; i <= i0 + 2; i++) for (let j = Math.max(0, j0 - 2); j <= j0 + 2; j++) if (j * tall < high) far = Math.min(far, box(out(i, j), wide, tall, i, j, cleft));
        }
        // Blocks further away than two of the small ones were not looked at: nothing nearer than that is said to be open.
        return Math.min(far, Math.max(1.2, Math.hypot(Math.max(0, -x - 3.2), Math.max(0, z - high))));
    }
    private steps(p: Vec3): number {
        const [x, y, z] = this.at(p), { high } = this.crag!;
        if (x > 0) return z - high;
        const i = Math.floor(y / 0.8), cleft = Math.abs(y - (i + 0.5) * 0.8) > 0.34, wide = Math.floor(y / 3.2);
        for (let j = Math.floor(Math.min(z, high) / 0.6) - 1; j >= 0; j--) if ((!cleft && x > -Pretend.small(i, j)) || x > -Pretend.large(wide, Math.floor(j / 4))) return z - Math.min(high, (j + 1) * 0.6);
        return z;
    }
    /** Metres to the nearest wall of what is dug, below zero outside of it; -Infinity where nothing is. */
    private inside(p: Vec3): number {
        const u = unit(p), at: Vec3 = [dot(u, AHEAD) * RADIUS, dot(u, ASIDE) * RADIUS, Math.hypot(...p) - RADIUS];
        let far = -Infinity;
        for (const { from, to, radius, rough } of this.dug) {
            const way = minus(to, from), off = minus(at, from), t = Math.min(1, Math.max(0, dot(off, way) / (dot(way, way) || 1))), wave = 2.2 / radius;
            const lumps = Math.sin(at[0] * wave + 1) * Math.sin(at[1] * wave + 2) * Math.sin(at[2] * wave + 3) + 0.4 * Math.sin(at[0] * 2.7 * wave) * Math.sin(at[1] * 2.7 * wave + 1) * Math.sin(at[2] * 2.7 * wave + 2);
            far = Math.max(far, radius * (1 + rough * lumps) - Math.hypot(...along(off, 1, way, -t)));
        }
        return far;
    }
    /** Metres to the nearest of all that: exact for a cliff and for boulders, near enough for hills. */
    over(p: Vec3): number { return this.dug.length > 0 ? Math.max(this.inside(p), this.grown(p)) : this.grown(p); }
    private grown(p: Vec3): number {
        if (this.crag) return this.blocks(p);
        if (this.shelf) {
            const { x, y } = this.before(p), { out, low, top } = this.shelf;
            const block = (from: number, under: number): number => { const a = from - x, b = Math.max(under - y, y - top); return a > 0 || b > 0 ? Math.hypot(Math.max(0, a), Math.max(0, b)) : Math.max(a, b); };
            return Math.min(y, block(0, -1e5), block(-out, low));
        }
        const high = Math.hypot(...p) - this.land(p);
        let far = high;
        const face = this.face(p);
        if (face) {
            // Three lines in a plane: the ground before it, the face, and the top. The nearest of them, below zero inside.
            const { x, high: h, at, out } = face, { high: tall } = this.cliff!, along = Math.min(tall, Math.max(0, (h - x * out) / (1 + out * out)));
            const least = Math.min(Math.hypot(Math.max(0, x), h), Math.hypot(x + along * out, h - along), Math.hypot(Math.min(0, x + tall * out), h - tall));
            far = h < 0 || (h < tall && h > at) || (x >= 0 && h < tall) ? -least : least;
        } else if (this.cliff) {
            // Before the wall, and behind it: there the wall may be nearer than what is under the eye.
            const x = this.beyond(unit(p)), tall = this.cliff.high;
            if (x < 0) far = high < tall ? (high > 0 ? Math.min(high, -x) : high) : Math.min(high, Math.hypot(x, high - tall));
            // Deeper than its foot the way out is past that, and not up through all of the cliff: said to be 400 m down, a point half a metre in the ground was no wall and told of ground 400 m up.
            else if (high < 0) far = -Math.min(-high, high < -tall ? Math.hypot(x, high + tall) : Math.max(x, 1e-3));
        }
        for (const { x, y, r } of this.near(p)) far = Math.min(far, Math.hypot(x, y, high - r / 3) - r);
        return far;
    }
    /** Metres straight up to rock, by steps as long as is open on all sides; 1e9 for the sky. */
    private roof(from: Vec3, off: number): number {
        if (!this.crag && !this.shelf && !this.cliff && this.boulders === 0 && this.dug.length === 0) return 1e9;
        const up = unit(from);
        for (let t = 0, i = 0; t < ROOF && i < 2000; i++) {
            const open = this.over(from.map((v, k) => v + up[k]! * t) as Vec3) - off;
            if (open < 0) {
                // A face that leans out by a little is no roof, as there.
                const e = 0.02, rise = (this.over(from.map((v, k) => v + up[k]! * (t + e)) as Vec3) - this.over(from.map((v, k) => v + up[k]! * (t - e)) as Vec3)) / (2 * e);
                return rise < -LEANS ? t : 1e9;
            }
            t += Math.max(0.05, open);
        }
        return 1e9;
    }
    private get off(): number {
        if (this.late === 0) return 0;
        const far = Math.max(0.25, this.over(this.camera.eye)), level = Math.floor(Math.log2(far));
        return this.late * 2 ** level * (level % 2 === 0 ? 1 : -1);
    }
    /** Metres from the eye down to what is drawn below it. */
    get high(): number { return this.below(this.camera.eye) - this.off; }
    /** The eye is under the shelf. */
    get roofed(): boolean { const { x, y } = this.before(this.camera.eye); return x > -this.shelf!.out && x < 0 && y < this.shelf!.low; }
    /** Metres from the eye to the nearest rock on any side. */
    get far(): number { return this.over(this.camera.eye) - this.off; }

    frame(seconds = 1 / 60, placing = false): void {
        const { camera, walker, post } = this;
        camera.step(seconds);
        walker.step(camera, this.renderer, seconds, placing);
        this.frames++;
        // On a card that is far behind, some pictures ask nothing.
        const { off } = this, feet = this.renderer.feet!;
        if (post.length < BACKS && this.anew(feet, off)) {
            this.asked = { feet, off, frame: this.frames };
            post.push({ feet, eye: [...camera.eye], off, due: this.frames + (this.lag || Math.max(3, Math.round(1 / 12 / seconds))) });
        }
        while (post.length > 0 && post[0]!.due <= this.frames) this.answer(post.shift()!);
    }

    /** As `asksAnew` in frame-answers.ts. */
    private anew(feet: Feet, off: number): boolean {
        const { asked } = this;
        if (!asked || this.frames - asked.frame >= (asked.off === off ? FEET_REST : FEET_REST_IN_NEW)) return true;
        const near = (a: Vec3, b: Vec3, by: number): boolean => a.every((v, k) => Math.abs(v - b[k]!) < by), was = asked.feet;
        if (!near(feet.at, was.at, 0.001) || !near(feet.down, was.down, 1e-6) || Math.abs(feet.arc! - was.arc!) * RADIUS > 0.01 || Math.abs(feet.rise! - was.rise!) > 0.01) return true;
        return feet.arc! * RADIUS > 0.01 && !near(feet.course!, was.course!, 0.001);
    }

    private answer({ feet, eye, off }: { feet: Feet; eye: Vec3; off: number }): void {
        const heights = new Float32Array(UNDER + 1), probes = new Float32Array(ALONG * 5);
        const up = unit(eye), far = Math.hypot(...eye), side = unit(cross(feet.down, Math.abs(feet.down[0]) > 0.8 ? [0, 1, 0] : [1, 0, 0])), other = cross(feet.down, side);
        for (let i = 0; i < UNDER; i++) {
            const from = feet.at.map((v, k) => v + (side[k]! * (i % 5 - 2) + other[k]! * (Math.floor(i / 5) - 2)) * 0.25) as Vec3, under = this.below(from) - off;
            heights[i] = this.over(from) - off > 0 ? -under :
                this.over(along(from, 1, up, dot(minus(eye, from), up))) <= off ? BLOCKED : 1e9;
        }
        heights[UNDER] = this.roof(eye, off);
        for (let i = 0; i < ALONG; i++) {
            const t = SECONDS * ((i === 0 ? 0 : i + feet.phase!) / (ALONG - 1)) ** 1.5, angle = feet.arc! * t, away = far + feet.rise! * t;
            const at = up.map((v, k) => (v * Math.cos(angle) + feet.course![k]! * Math.sin(angle)) * away) as Vec3;
            // The way out is square to the slope, worked out by going a little to three sides.
            const high = this.over(at), e = 0.02;
            const slope = [0, 1, 2].map((k) => (this.over(at.map((v, j) => v + (j === k ? e : 0)) as Vec3) - this.over(at.map((v, j) => v - (j === k ? e : 0)) as Vec3)) / (2 * e)) as Vec3, steep = Math.hypot(...slope) || 1;
            const rock = (high - off) / Math.max(steep, 0.4) + (high > 60 ? this.rough : 0);
            probes.set([slope[0] / steep, slope[1] / steep, slope[2] / steep, rock], i * 4);
            const lift = high - off > 0 ? 0 : OVER, above = at.map((v, k) => v + unit(at)[k]! * lift) as Vec3;
            // No ray down ends above where it began: a point a hair's breadth before a cliff's face was told of the ground on top of it.
            const under = this.below(above) - off;
            probes[ALONG * 4 + i] = this.over(above) - off > 0 && under > -0.5 ? lift - under : 1e9;
        }
        this.walker.hear(feet, heights, probes);
    }
}

/** A camera that flies freely over a round world, `high` metres up, with a level gaze; `aside`: metres to the right of the usual place. */
export function pilot(high: number, hills = 0, aside = 0, make?: (world: Pretend) => void): { camera: Camera; world: Pretend } {
    const camera = new Camera(), world = new Pretend(camera, hills);
    make?.(world);
    const place = unit(PLACE.map((v, k) => v * RADIUS + ASIDE[k]! * aside) as Vec3), r = world.land(place) + high, eye = place.map((v) => v * r) as Vec3;
    camera.flight = 'free';
    camera.speed = 40;
    camera.look(eye, eye.map((v, k) => v + AHEAD[k]! * 30) as Vec3);
    return { camera, world };
}
