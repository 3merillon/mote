/**
 * WHY: feet, and wings that do not hit the ground, above, beside or over the head. The ground exists only on
 * the card, so the card is asked: 25 rays down under the eye, for a walker to stand on, and at 39 points along
 * the way how far the nearest rock is and which way is out. The answer is a few frames old, but rock does not
 * move: near a point that was asked, its distance still says how far the rock is from where the eye is now.
 *
 * Nothing here takes the ground to be below. An eye that did was thrown on top of every arch it flew under.
 */
import type { Camera, Vec3 } from '../camera.ts';
import type { Feet, Renderer } from '../gpu/frame.ts';
import { approach, halt, LEAST, learn, see, still, suits, type Probe, type Round, type Sight, type Wall } from './approach.ts';
import { RADIUS } from './ground.ts';
import { LevelWalker } from './level-walker.ts';
import { lookingSoon } from './looking.ts';

const EYE = 1.7;
const KNEELING = 0.35;  // with C held, to look at a pebble
const SIDE = 5;         // these four as in feet.wgsl
const STEP = 0.25;      // metres between the rays down
const ALONG = 39;
const SECONDS = 0.8;
const BEFORE = 3;       // answers kept beside the last one. More of them know of ground that has since been made finer, and lift the eye for it
const STEEP = 0.45;     // ground that leans more than this (cosine) is a wall to a walker
const TOP = RADIUS + 16000;     // metres from the middle of the world: no ground is higher
/**
 * And no eye goes further than this. The world is a disc of some 20 pixels from there, so one always sees the way back. Speed grows with the height, and
 * without an end a few seconds more took one to where the world was no longer in the picture, the numbers of the sky ran over, and the card gave up.
 */
export const FURTHEST = 6e8;

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const along = (a: Vec3, s: number, b: Vec3, t: number): Vec3 => [a[0] * s + b[0] * t, a[1] * s + b[1] * t, a[2] * s + b[2] * t];

const points = (many: number): Probe[] => Array.from({ length: many }, () => ({ at: [0, 0, 0], out: [0, 0, 0], far: 0, top: NaN }));

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** The eye's height from the middle of the world, and its motion, split into rising and level. */
interface Travel { r: number; up: Vec3; rise: number; level: number; course: Vec3 }
function travel(camera: Camera): Travel {
    const { eye, motion } = camera;
    const r = Math.hypot(...eye) || 1;
    const up = along(eye, 1 / r, eye, 0);
    const rise = dot(motion, up);
    const flat = along(motion, 1, up, -rise);
    const level = Math.hypot(...flat);
    return { r, up, rise, level, course: level > 1e-6 ? along(flat, 1 / level, flat, 0) : [0, 0, 0] };
}
/** Where the eye gets in so many seconds: round the world, not straight on. */
function onward({ r, up, rise, course }: Travel, arc: number, seconds: number, to: Vec3 = [0, 0, 0]): Vec3 {
    const away = r + rise * seconds;
    const high = Math.cos(arc * seconds) * away, on = Math.sin(arc * seconds) * away;
    for (let k = 0; k < 3; k++) to[k] = up[k]! * high + course[k]! * on;
    return to;
}

/** Makes a motion go outwards at least so fast. */
function press(v: Vec3, out: Vec3, need: number): void {
    const short = need - dot(v, out);
    if (short > 0) for (let k = 0; k < 3; k++) v[k]! += out[k]! * short;
}

/**
 * How fast a free flight goes, times what the wheel says. Up to a few hundred metres that is once: near the ground the wheel alone has the say. Far out a flight
 * covers a little more than half of its height in a second, so one is in orbit in three quarters of a minute, and coming back every second leaves the same share of
 * the way: an approach slows down by itself and nobody shoots past. The wheel counts there too, by its root: set for a look at a pebble it must not take an hour to orbit,
 * nor set for a chase over the hills jump over the planet.
 */
const WHEEL = 40;
const freePace = (high: number, wheel: number): number => {
    const w = Math.max(wheel, 1e-3);
    return 1 + 0.55 * high ** 2 / (high + 8000) * Math.min(2.5, Math.max(0.1, Math.sqrt(w / WHEEL))) / w;
};
/** Where space begins, metres: from the first on a flight glides more and more, from the second on nothing holds it to the ground. */
const OUT = [20000, 300000] as const;
const outAt = (high: number): number => {
    const t = Math.min(1, Math.max(0, Math.log(Math.max(1, high) / OUT[0]) / Math.log(OUT[1] / OUT[0])));
    return t * t * (3 - 2 * t);
};

/** Who comes down flies no further in a second than so many times the height, and what is always allowed near the ground. */
const DOWN = 3;

export class Walker {
    /** Metres from the eye straight down to the ground, as far as known. */
    clearance = Infinity;
    /** Metres to the nearest ground on any side. */
    nearest = Infinity;
    private from: Feet | null = null;
    private heights: Float32Array | null = null;
    /** Written over by every answer: one comes in each frame, and is gone through several times. So plain numbers there, too. */
    private readonly probes = points(ALONG);
    /** The ones before it, in turns: only where the points were and how high the ground lay there. */
    private readonly older = points(ALONG * BEFORE);
    private turn = 0;
    private asks = 0;
    /** Seconds it has been flying, and when each question was asked that may still be answered. */
    private clock = 0;
    private asked = new Map<Feet, { when: number; wished: boolean }>();
    /** The last question was about the way the keys want. */
    private wished = false;
    /** Seconds from a question to its answer, lately, and of one picture. */
    private late = 0.08;
    private beat = 1 / 60;
    private answered = false;
    /** Metres above the land at large, and how high that lies. */
    private high = 0;
    private land = NaN;
    /** The least height over the ground under the eye and just ahead of it, lately: it falls at once and grows slowly. */
    private low = Infinity;
    /** Seconds more that a fast fall has to brake in than a slow one. */
    gentle = 0.5;
    /** How fast a flight went along the ground, forgotten in some seconds: it keeps a little higher for it, and whoever lets go of the keys at the end of a dive stays there and sinks no further. */
    private fast = 0;
    /** Walls on the way of a flight. */
    private walls: Wall[] = [];
    /** How far the last answers saw. */
    private sights: Sight[] = [];
    /** The part along the ground of what the keys want. */
    private wish: Vec3 = [0, 0, 0];
    private known = false;
    /** Seconds since the feet have the say. */
    private afoot = 0;
    private rested = 0;
    /** Level flight and walking are its business; what is known of the ground both of them know, so that a change in flight finds nobody blind. */
    private readonly plain = new LevelWalker();

    /** All of it, once a frame, after the camera has moved. Tells the renderer where the eye goes next. */
    step(camera: Camera, renderer: Renderer, seconds: number): void {
        const { plain } = this;
        if (!camera.free) {
            plain.step(camera, renderer, seconds);
            this.clearance = plain.clearance;
            this.nearest = plain.nearest;
            this.land = plain.land;
            this.known = plain.known;
            this.fast = 0;
            this.walls = [];
            this.clock += seconds;
            this.asked.set(renderer.feet!, { when: this.clock, wished: false });
            if (this.asked.size > 60) this.asked.delete(this.asked.keys().next().value!);
            const far = Math.hypot(...camera.eye);
            if (far > FURTHEST) camera.eye = along(camera.eye, FURTHEST / far, camera.eye, 0);
            return;
        }
        plain.clearance = this.clearance;
        plain.nearest = this.nearest;
        plain.land = this.land;
        plain.known = this.known;
        this.stand(camera, seconds);
        const t = travel(camera);
        this.fast = camera.lift < -0.05 ? t.level : Math.max(t.level, this.fast * Math.exp(-seconds / 2));
        renderer.feet = this.ask(camera, t);
        this.clock += seconds;
        this.beat = seconds;
        // Whoever never answers is not waited for.
        if (this.asked.size > 60) this.asked.delete(this.asked.keys().next().value!);
        this.asked.set(renderer.feet, { when: this.clock, wished: this.wished });
        this.walls = camera.walking ? [] : still(this.walls, seconds);
        this.hurry(camera, t, seconds);
        const high = Number.isFinite(this.nearest) ? this.nearest : t.r - TOP;
        renderer.deep = Math.max(0.1, Number.isFinite(this.nearest) ? this.nearest : 100);
        renderer.speed = [...camera.motion];
        const { swing } = camera;
        const busy = Math.hypot(...camera.motion) > 0.02 * Math.min(1, Math.max(0.1, high)) || Math.hypot(...swing) > 0.01;
        this.rested = busy ? 0 : this.rested + seconds;
        renderer.moving = this.rested < 0.25;
        renderer.soon = { eye: this.soon(t, 0.35), ahead: lookingSoon(camera.view().ahead, swing) };
    }

    /**
     * High up the keys cover more ground. That must not be felt: a speed that followed the ground below, or the
     * nearest rock, went in and out like an accordion over every ridge. So it goes by the height over the land at
     * large, a mean over some seconds of flight, and even that only slowly. Up to a few hundred metres the wheel
     * alone says how fast.
     */
    private hurry(camera: Camera, t: Travel, seconds: number): void {
        const { r } = t;
        if (Number.isFinite(this.clearance)) {
            const ground = r - this.clearance;
            this.land = Number.isNaN(this.land) ? ground : this.land + (ground - this.land) * (1 - Math.exp(-seconds / 4));
            // In a fall from orbit the land changes faster than any mean. It may not be off by more than the half.
            const least = 0.6 * this.clearance, most = 1.6 * this.clearance + 200;
            this.land = r - Math.min(most, Math.max(least, r - this.land));
        }
        this.high = Math.max(0, Number.isNaN(this.land) ? r - TOP : r - this.land);
        const low = Math.max(0, Math.min(this.high, this.clearance, this.ahead(t)));
        this.low = Number.isFinite(this.low) ? this.low + (low - this.low) * (1 - Math.exp(-seconds / (low < this.low ? 0.1 : 4))) : low;
        const pace = camera.walking ? 1 : camera.free ? freePace(this.high, camera.speed) : 1 + this.high ** 2 / (this.high + 20000) / 40;
        // Coming down, a free flight is never faster than is right for where it is, or it would run ahead of its brakes.
        const eases = camera.free && pace < camera.pace ? 0.05 : 0.4;
        camera.pace = this.known || camera.pace > pace * 50 ? camera.pace * (pace / camera.pace) ** (1 - Math.exp(-seconds / eases)) : pace;
        camera.out = outAt(this.high);
        camera.suits = suits(this.high, Number.isFinite(this.clearance) ? Math.max(0, this.clearance) : this.high);
        camera.most = camera.walking ? Infinity : this.top();
    }

    /** How high the eye is over the ground that it will be over in the next moment: below zero if a mountain stands there. */
    private ahead({ r, up }: Travel): number {
        let least = Infinity;
        for (const p of this.answered ? this.probes : []) {
            const steep = dot(p.out, up), over = Number.isNaN(p.top) ? (steep > 0.35 ? p.far / steep : Infinity) : -p.top;
            least = Math.min(least, over + r - Math.hypot(...p.at));
        }
        return least;
    }

    /** The card's answer to what `ask` asked: heights of the ground from where the rays started, and the probes. */
    hear(from: Feet, heights: Float32Array, probes: Float32Array): void {
        // Whoever was put somewhere else since then has no use for it: an answer from orbit says something of half the world, and set the eye down in a mountain.
        const question = this.asked.get(from);
        if (!question) return;
        this.plain.hear(from, heights, probes);
        // They come in the order they were asked in, and some pictures ask nothing.
        for (const f of this.asked.keys()) { if (f === from) break; this.asked.delete(f); }
        this.late = Math.max(this.clock - question.when, this.late * 0.95);
        this.from = from;
        this.heights = heights;
        const { way } = from;
        if (!way) return;
        const arc = Math.min(1.5, way.level / way.r);
        // The last answer takes the place of the oldest one.
        if (this.answered) this.probes.forEach((p, i) => {
            const old = this.older[this.turn * ALONG + i]!;
            for (let k = 0; k < 3; k++) old.at[k] = p.at[k]!;
            old.top = p.top;
        });
        this.turn = (this.turn + 1) % BEFORE;
        this.probes.forEach((p, i) => {
            onward(way, arc, SECONDS * (i / (ALONG - 1)) ** 1.5, p.at);
            for (let k = 0; k < 3; k++) p.out[k] = probes[i * 4 + k]!;
            p.far = probes[i * 4 + 3]!;
            const top = probes[ALONG * 4 + i] ?? 1e9;
            p.top = top > 1e8 ? NaN : top;
        });
        this.answered = true;
        const place = along(way.up, way.r, way.up, 0);
        this.walls = learn(this.probes, place, this.walls, question.wished);
        this.sights = [see(this.probes, place, way.course), ...this.sights.slice(0, 2)];
    }

    forget(): void {
        this.plain.forget();
        this.known = false;
        this.asked.clear();
        this.walls = [];
        this.sights = [];
        this.fast = 0;
        this.heights = null;
        this.answered = false;
        for (const p of this.older) p.top = NaN;
        this.clearance = this.nearest = Infinity;
        this.land = NaN;
        this.low = Infinity;
    }

    /** Set a walker straight onto the ground as it is refined behind the start-up screen, without easing. */
    snap(): void {
        this.known = false;
        this.plain.known = false;
    }

    private ask(camera: Camera, t: Travel): Feet {
        // The points lie along the ground where the keys want to go, not where the eye goes: one that has braked before a wall has to go on seeing it, or it drives at it again.
        // But an eye that slides along a wall goes elsewhere, and in the bend of a rock face it went straight in, looking at the wall beside it. Then every other answer is about its own way.
        const { wish } = this, asked = Math.hypot(...wish), course = asked > 0 ? along(wish, 1 / asked, wish, 0) : t.course;
        const goes = Math.hypot(t.level, t.rise), same = asked * t.level * dot(course, t.course) + t.rise * t.rise;
        const aside = goes > 3 && same < 0.97 * goes * Math.hypot(asked, t.rise) && this.asks++ % 2 === 0;
        const way = !camera.walking && !aside && asked > 0.5 * t.level && asked > 0 ? { ...t, level: asked, course } : t;
        this.wished = way !== t;
        // The rays down start a little ahead, so that a walker is still over them when the answer comes.
        return {
            at: along(camera.eye, 1, t.course, t.level < 25 ? t.level * 0.04 : 0), down: along(t.up, -1, t.up, 0),
            course: way.course, arc: Math.min(1.5, way.level / t.r), rise: t.rise, way, tops: true,
        };
    }

    /** How far a place is from the nearest rock, and the way out; null where nothing was asked close enough. */
    private rock(place: Vec3): { far: number; out: Vec3 } | null {
        if (!this.answered) return null;
        let best = this.probes[0]!, least = Infinity;
        for (const p of this.probes) {
            const x = place[0] - p.at[0], y = place[1] - p.at[1], z = place[2] - p.at[2];
            const off = x * x + y * y + z * z;
            if (off < least) { least = off; best = p; }
        }
        // Rock near that point is as good as a plane for about as far as it is away.
        if (Math.sqrt(least) > 3 + Math.abs(best.far)) return null;
        return { far: best.far + dot(best.out, minus(place, best.at)), out: best.out };
    }

    /** Height of the ground below the eye, from the middle of the world; NaN where the last answer says nothing. */
    private ground(camera: Camera, { up, r }: Travel): number {
        if (this.from && this.heights) {
            const { at, down } = this.from;
            const raw = cross(down, Math.abs(down[0]) > 0.8 ? [0, 1, 0] : [1, 0, 0]);
            const side = along(raw, 1 / Math.hypot(...raw), raw, 0);
            const other = cross(down, side);
            const off = minus(camera.eye, at);
            const x = dot(off, side), y = dot(off, other);
            const reach = STEP * (SIDE - 1) / 2;
            // After a leap the next answers are still about the old place. From high up that hardly matters.
            const middle = -this.heights[12]!;
            if (Math.hypot(x, y) < reach * 1.5 + (middle < 1e8 ? Math.max(0, middle) * 0.3 : 0)) {
                const most = SIDE - 1.001;
                const u = Math.min(most, Math.max(0, x / STEP + 2)), v = Math.min(most, Math.max(0, y / STEP + 2));
                const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
                // A ray that started in rock knows nothing (feet.wgsl answers 1e9) and is left out, never mixed in: a
                // twentieth part of one put the ground fifty thousand kilometres up, and a walker's eye with it. The rays
                // that do know are a quarter of a metre apart, so even one alone is near enough.
                let sum = 0, weight = 0;
                for (const [p, q, w] of [[i, j, (1 - a) * (1 - b)], [i + 1, j, a * (1 - b)], [i, j + 1, (1 - a) * b], [i + 1, j + 1, a * b]] as const) {
                    const h = this.heights[q * SIDE + p]!;
                    if (Math.abs(h) < 1e8) { sum += h * (w + 1e-3); weight += w + 1e-3; }
                }
                if (weight > 0) return Math.hypot(...at) + sum / weight;
            }
        }
        // At speed the rays are far behind by the time they answer, and the points along the way know it: between two of them.
        if (this.answered && !camera.walking) {
            const course = minus(this.probes[ALONG - 1]!.at, this.probes[0]!.at);
            let before = null as { s: number; high: number } | null;
            for (const p of this.probes) {
                const off = minus(p.at, camera.eye), s = Math.hypot(...along(off, 1, up, -dot(off, up))) * Math.sign(dot(off, course));
                if (Number.isNaN(p.top)) { before = null; continue; }
                const high = Math.hypot(...p.at) + p.top;
                if (s >= 0) { if (before) return before.high + (high - before.high) * before.s / (before.s - s); break; }
                before = { s, high };
            }
        }
        const rock = this.rock(camera.eye);
        return rock && dot(rock.out, up) > 0.35 ? r - rock.far / dot(rock.out, up) : NaN;
    }

    /** What is round a flying eye, for approach.ts. */
    private round(camera: Camera): Round {
        const t = travel(camera);
        return {
            eye: camera.eye, up: t.up, clearance: this.clearance, near: this.rock(camera.eye), probes: this.answered ? this.probes : [], older: this.answered ? this.older : [], walls: this.walls, sights: this.sights,
            level: this.fast, motion: camera.motion, down: camera.lift < -0.05, most: (FURTHEST - t.r) / 0.3, gentle: this.gentle, late: Math.min(1, this.late + this.beat),
        };
    }

    /** The most there is for a flight, metres a second: at the ground 700, a hundred metres up 1200. */
    private top(): number { return 700 + 5 * this.high; }

    /** Bends a wanted motion, so that a flight comes near the ground without a blow or a bounce, and a walk goes round walls. */
    guide(camera: Camera, wish: Vec3): Vec3 {
        if (!camera.free) return this.plain.guide(camera, wish);
        const v = [...wish] as Vec3, speed = Math.hypot(...v);
        // Level flight goes by the land at large, or it would slow down for every ridge.
        // Who comes down goes by the ground that is really there: by the mean it came over the first mountain at 2000 m/s, and was thrown up its side.
        const steep = Math.min(1, Math.max(0, -dot(v, camera.up) / (speed || 1) / 0.1));
        const level = this.top(), down = 700 + DOWN * Math.min(this.high, this.low);
        const most = this.answered || Math.hypot(...camera.eye) > TOP ? level + (down - level) * steep : 50;
        if (speed > most) for (let k = 0; k < 3; k++) v[k]! *= most / speed;
        if (camera.walking) {
            if (speed > 1e-4) this.past(camera, v, Math.min(speed, most), 0, 4);
            return v;
        }
        this.wish = along(v, 1, camera.up, -dot(v, camera.up));
        return approach(this.round(camera), v, Math.max(-most, Math.min(most, camera.lift)));
    }

    /** The last word, for rock that would be hit within a fifth of a second. No softness here. */
    halt(camera: Camera): void {
        if (!camera.free) { this.plain.halt(camera); return; }
        const speed = Math.hypot(...camera.motion);
        if (speed < 1e-4) return;
        if (camera.walking) this.past(camera, camera.motion, speed, 0.2, 3);
        else halt(this.round(camera), camera.motion);
    }

    /** Takes a walk round what is in its way: only walls stop it, and they push sideways. Slopes are for the feet. `within`: only for what is so near, seconds. */
    private past(camera: Camera, v: Vec3, speed: number, within: number, rounds: number): void {
        const { eye } = camera, t = travel(camera), limits: { out: Vec3; need: number }[] = [];
        const limit = (out: Vec3, need: number): void => { limits.push({ out, need: Math.min(need, speed + 5) }); };
        for (const p of this.answered ? this.probes : []) {
            const off = minus(p.at, eye), seconds = dot(off, v) / (speed * speed);
            if (seconds < 0.02 || seconds > 0.4 || (within > 0 && seconds > within)) continue;
            const tilt = dot(p.out, t.up), flat = along(p.out, 1, t.up, -tilt), size = Math.hypot(...flat);
            // As seen from here the rock at that point is a plane this far away.
            if (dot(p.out, v) < 0 && tilt < STEEP && size > 0.3) limit(along(flat, 1 / size, flat, 0), (LEAST - p.far + dot(p.out, off)) / seconds / size);
            // What lies behind the first rock on the way is no matter. Its way out may even be the far side.
            if (p.far < 0) break;
        }
        for (let i = 0; i < rounds; i++) for (const { out, need } of limits) press(v, out, need);
    }

    /** After the motion: sets a walker's eye above the ground, or pushes a flier's out of the rock. */
    private stand(camera: Camera, seconds: number): void {
        const t = travel(camera);
        const here = this.rock(camera.eye);
        this.nearest = here ? here.far : t.r > TOP ? t.r - TOP : this.nearest;
        const ground = this.ground(camera, t);
        if (!Number.isNaN(ground)) this.clearance = t.r - ground;
        else if (t.r > TOP) this.clearance = t.r - TOP;
        // Whoever has flown here has seen the ground come, and goes on foot from where he is. Only who is put somewhere anew is set on the ground at once.
        if (!camera.walking) {
            this.afoot = 0;
            if (!Number.isNaN(ground)) this.known = true;
        }
        if (camera.walking) {
            if (Number.isNaN(ground)) return;
            // Smooth over small bumps when slow. When fast, never more than half a metre of way behind the ground.
            const high = (camera.does('down') ? KNEELING : EYE) + Math.min(12, Math.max(0, t.level - 30) * 0.02);
            // Who goes on foot high in the air sinks down in a second or two, and does not find himself on the ground: slowly at first, too, not at 1400 m/s from 400 m up.
            const near = Math.min(1, Math.max(0, (high + 4 - this.clearance) / 3)), quick = (3.5 + (8.5 + 2 * t.level) * near) * Math.min(1, Math.max(near, this.afoot / 0.4));
            this.afoot += seconds;
            let lift = (high - this.clearance) * (this.known ? 1 - Math.exp(-seconds * quick) : 1);
            lift = Math.max(lift, LEAST - this.clearance);
            this.known = true;
            for (let k = 0; k < 3; k++) camera.eye[k]! += t.up[k]! * lift;
            this.clearance += lift;
        } else if (here && here.far < LEAST) {
            // Ground that becomes finer may grow round the eye. Then it goes out, quickly and not in one leap: straight up from ground, and only from a wall aside.
            const tilt = dot(here.out, t.up), out = tilt > 0.35 ? t.up : here.out;
            const push = Math.min(30 * seconds, (LEAST - here.far) / Math.max(0.35, dot(out, here.out)) * (1 - Math.exp(-seconds * (here.far < 0 ? 12 : 4))));
            for (let k = 0; k < 3; k++) camera.eye[k]! += out[k]! * push;
            this.nearest += push;
        }
    }

    /** Where the eye will be in `seconds`, and never in the ground. */
    private soon(t: Travel, seconds: number): Vec3 {
        const there = onward(t, Math.min(1.5, t.level / t.r), seconds);
        const rock = this.rock(there);
        const least = Math.min(1, Math.max(LEAST, this.nearest));
        if (rock) return rock.far < least ? along(there, 1, rock.out, least - rock.far) : there;
        const r = Math.hypot(...there);
        return r < TOP && t.r > TOP ? along(there, TOP / r, there, 0) : there;
    }
}
