/**
 * WHY: flying with simulated keys needs a ground that answers, and nothing else of the card. Here it is a sphere with hills of a known shape, and where a check wants them cliffs and
 * boulders, so where the ground is can be worked out exactly, and a flight of a minute takes a moment. The answers come some frames late, as the card's do.
 */
import { Camera, type Vec3 } from '../camera.ts';
import type { Feet, Renderer } from '../gpu/frame.ts';
import { RADIUS } from '../world/ground.ts';
import { Walker } from '../world/walker.ts';

const UNDER = 25, ALONG = 39, SECONDS = 0.8;        // as in feet.wgsl
const OVER = 8;             // as in feet.wgsl
const BACKS = 6;            // questions under way at most, as in frame.ts
const FIELD = 12;           // metres from one boulder to the next

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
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
    /** Pictures until an answer is there; 0 as on a busy card, about a twelfth of a second. */
    lag = 0;
    /** Metres, the radius of the largest of the boulders that lie everywhere; 0 for none. */
    boulders = 0;
    /** Rough at every size, as real mountains are: waves from a kilometre down to 8 m, each so many times as high as it is long. */
    rugged = 0;
    /** The ground as drawn is off by so large a share of its distance from the eye, up and down in turn, and jumps each time the distance has halved: bricks that load finer. */
    late = 0;
    private readonly post: { feet: Feet; eye: Vec3; off: number; due: number }[] = [];
    private frames = 0;
    private readonly renderer = { feet: null } as unknown as Renderer;
    private readonly camera: Camera;
    private readonly hills: number;

    /** `hills`: metres from the valleys to the tops, which stand some kilometres apart. */
    constructor(camera: Camera, hills = 0) {
        this.camera = camera;
        this.hills = hills;
        camera.round = true;
        camera.guide = (_, wish) => this.walker.guide(camera, wish);
        camera.halt = () => this.walker.halt(camera);
    }

    /** Height of the ground in this direction, from the middle of the world. */
    land(p: Vec3): number {
        const u = unit(p);
        return RADIUS + 0.5 * this.hills * (1 + Math.sin(u[0] * 2900) * Math.cos(u[2] * 2300)) + (this.cliff && this.beyond(u) > 0 ? this.cliff.high : 0) + this.waves(u) - Math.min(3000, this.falls * Math.max(0, dot(u, AHEAD) * RADIUS - this.crest));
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
    /** Metres straight down to the ground or a boulder, as they are drawn for an eye that is so far away. */
    private below(p: Vec3): number {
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
    /** Metres to the nearest of all that: exact for a cliff and for boulders, near enough for hills. */
    private over(p: Vec3): number {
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
            else if (high < 0) far = high < -tall ? high : -Math.min(-high, Math.max(x, 1e-3));
        }
        for (const { x, y, r } of this.near(p)) far = Math.min(far, Math.hypot(x, y, high - r / 3) - r);
        return far;
    }
    private get off(): number {
        if (this.late === 0) return 0;
        const far = Math.max(0.25, this.over(this.camera.eye)), level = Math.floor(Math.log2(far));
        return this.late * 2 ** level * (level % 2 === 0 ? 1 : -1);
    }
    /** Metres from the eye down to what is drawn below it. */
    get high(): number { return this.below(this.camera.eye) - this.off; }
    /** Metres from the eye to the nearest rock on any side. */
    get far(): number { return this.over(this.camera.eye) - this.off; }

    frame(seconds = 1 / 60): void {
        const { camera, walker, post } = this;
        camera.step(seconds);
        walker.step(camera, this.renderer, seconds);
        this.frames++;
        // On a card that is far behind, some pictures ask nothing.
        if (post.length < BACKS) post.push({ feet: this.renderer.feet!, eye: [...camera.eye], off: this.off, due: this.frames + (this.lag || Math.max(3, Math.round(1 / 12 / seconds))) });
        while (post.length > 0 && post[0]!.due <= this.frames) this.answer(post.shift()!);
    }

    private answer({ feet, eye, off }: { feet: Feet; eye: Vec3; off: number }): void {
        const heights = new Float32Array(UNDER), probes = new Float32Array(ALONG * 5);
        const up = unit(eye), far = Math.hypot(...eye), side = unit(cross(feet.down, Math.abs(feet.down[0]) > 0.8 ? [0, 1, 0] : [1, 0, 0])), other = cross(feet.down, side);
        for (let i = 0; i < UNDER; i++) {
            const from = feet.at.map((v, k) => v + (side[k]! * (i % 5 - 2) + other[k]! * (Math.floor(i / 5) - 2)) * 0.25) as Vec3, under = this.below(from) - off;
            heights[i] = this.over(from) - off > 0 ? -under : 1e9;
        }
        for (let i = 0; i < ALONG; i++) {
            const t = SECONDS * (i / (ALONG - 1)) ** 1.5, angle = feet.arc! * t, away = far + feet.rise! * t;
            const at = up.map((v, k) => (v * Math.cos(angle) + feet.course![k]! * Math.sin(angle)) * away) as Vec3;
            // The way out is square to the slope, worked out by going a little to three sides.
            const high = this.over(at), e = 0.02;
            const slope = [0, 1, 2].map((k) => (this.over(at.map((v, j) => v + (j === k ? e : 0)) as Vec3) - this.over(at.map((v, j) => v - (j === k ? e : 0)) as Vec3)) / (2 * e)) as Vec3, steep = Math.hypot(...slope) || 1;
            const rock = (high - off) / Math.max(steep, 0.4) + (high > 60 ? this.rough : 0);
            probes.set([slope[0] / steep, slope[1] / steep, slope[2] / steep, rock], i * 4);
            const lift = high - off > 0 ? 0 : OVER, above = at.map((v, k) => v + unit(at)[k]! * lift) as Vec3;
            probes[ALONG * 4 + i] = this.over(above) - off > 0 ? lift - this.below(above) + off : 1e9;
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
