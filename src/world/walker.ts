/**
 * Walking and flight share delayed GPU measurements of the terrain.
 * A grid of 25 rays supplies footing. Another 39 samples measure distance
 * and direction to rock along the predicted path. The surfaces are static,
 * so nearby measurements remain useful as the camera moves.
 *
 * Keep ceilings distinct from floors. An arch can have both in one column.
 */
import { treeLocal, worldTree } from './tree-site.ts';
import { FLIGHT_SPEED, SPRINT_LIMIT, type Camera, type Vec3 } from '../camera.ts';
import type { Renderer } from '../gpu/frame.ts';
import type { Feet } from '../gpu/look.ts';
import { contact, OVERHANG } from './contact.ts';
import { approach, goesOn, halt, LEAST, WALL, learn, see, smooth, SKIN, still, suits, wary, type Probe, type Round, type Sight, type Wall } from './approach.ts';
import { Regain } from './regain.ts';
import { HIGHEST_LAND, RADIUS } from './ground.ts';
import { nearest } from './slide.ts';
import { EYE, fall, Foot, KNEELING, running, STEP_UP } from './foot.ts';
import { BLOCKED, Footing, THROUGH, underWay } from './footing.ts';
import { lookingSoon } from './looking.ts';
import { along, cross, dot, further, minus, times, unit } from '../vectors.ts';

const SIDE = 5;         // these four as in feet.wgsl
const STEP = 0.25;      // metres between the rays down
const ALONG = 39;
const SECONDS = 0.8;
const BEFORE = 3;       // answers kept beside the last one. More of them know of ground that has since been made finer, and lift the eye for it
const SIGHTS = 8;       // answers that are kept for how far they saw. The ground on the ways asked about at rest is kept as long: a way known to be open, its ground forgotten, led into that ground
const SAME = 0.995;     // two ways that are nearer to each other than this (cosine) are one to a level flight
const MARGIN = 0.20;   // eye clearance in metres while waiting for a new column of rays
const STEEP = 0.45;     // ground that leans more than this (cosine) is a wall to a walker
const TOP = RADIUS + HIGHEST_LAND;
const CROWN = RADIUS + 144000;

// Lower bound on the distance to the union of the terrain sphere and the
// crown's box. The same bound is safe for an orbital step across the box.
function airLeft(p: Vec3, top: number): number {
    const high = Math.hypot(...p) - top;
    if (!worldTree || high <= 0) return high;
    p = treeLocal(p);
    return Math.min(high, Math.max(p[0] - CROWN, RADIUS - p[0], Math.abs(p[1]) - 123000, Math.abs(p[2]) - 80000));
}
/**
 * And no eye goes further than this. The world is a disc of some 20 pixels from there, so one always sees the way back. Speed grows with the height, and
 * without an end a few seconds more took one to where the world was no longer in the picture, the numbers of the sky ran over, and the card gave up.
 */
export const FURTHEST = 6e8;


const points = (many: number): Probe[] => Array.from({ length: many }, () => ({ at: [0, 0, 0], out: [0, 0, 0], far: 0, top: NaN }));
/** Keeps a point for later. One that is hidden behind a wall is as good as none. */
function copy(from: Probe, to: Probe): void {
    for (let k = 0; k < 3; k++) { to.at[k] = from.at[k]!; to.out[k] = from.out[k]!; }
    to.far = from.far;
    to.top = from.top;
    to.hidden = from.hidden;
}

function bound(p: Probe, neighbour: Probe): void {
    const left = Math.max(0, neighbour.far);
    if (p.far <= left) return;
    const x = p.at[0] - neighbour.at[0], y = p.at[1] - neighbour.at[1], z = p.at[2] - neighbour.at[2];
    p.far = Math.min(p.far, left + Math.sqrt(x * x + y * y + z * z));
}


/** The eye's height from the middle of the world, and its motion, split into rising and level. */
interface Travel { r: number; up: Vec3; rise: number; level: number; course: Vec3; straight: boolean }
function travel(camera: Camera): Travel {
    const { eye, motion } = camera;
    const r = Math.hypot(...eye) || 1;
    const up = along(eye, 1 / r, eye, 0);
    const rise = dot(motion, up);
    const flat = along(motion, 1, up, -rise);
    const level = Math.hypot(...flat);
    return { r, up, rise, level, course: level > 1e-6 ? along(flat, 1 / level, flat, 0) : [0, 0, 0], straight: camera.free && camera.deep > 0.5 };
}
/**
 * The sights with one more, while no key is held: one for each way that a key may ask for next, and a question that was put at walking pace does not take the place of one that saw half a
 * kilometre, but one that has met rock does. On the way it is the last ones that count: beside ribs of rock a flight that went by an older one ended in the next rib. `long`: metres asked about.
 */
function every(before: readonly Sight[], now: Sight, long: number): Sight[] {
    if (long < 1) return [...before];
    const others = before.filter((s) => dot(s.course, now.course) < SAME), old = before.find((s) => dot(s.course, now.course) >= SAME);
    if (old && now.far > 0.9 * long) {
        const off = minus(now.from, old.from), on = dot(off, old.course);
        if (old.far - on > now.far && Math.hypot(...along(off, 1, old.course, -on)) < 2) return [...before];
    }
    return [now, ...others.slice(0, SIGHTS - 1)];
}
/** How fast it goes round the world, radians a second: not at all where it flies `straight`. */
const arcOf = ({ straight, level, r }: Travel): number => (straight ? 0 : Math.min(1.5, level / r));
/** Where the eye gets in so many seconds: round the world, not straight on. But a free flight deep inside it has nothing to go round. */
function onward({ r, up, rise, level, course, straight }: Travel, arc: number, seconds: number, to: Vec3 = [0, 0, 0]): Vec3 {
    const away = r + rise * seconds;
    if (straight) {
        for (let k = 0; k < 3; k++) to[k] = up[k]! * away + course[k]! * level * seconds;
        return to;
    }
    const high = Math.cos(arc * seconds) * away, on = Math.sin(arc * seconds) * away;
    for (let k = 0; k < 3; k++) to[k] = up[k]! * high + course[k]! * on;
    return to;
}

/** The places of the probes of a question, from the middle of the world. */
export function asking({ way, phase = 0 }: Feet): Vec3[] {
    if (!way) return [];
    const arc = arcOf(way);
    return Array.from({ length: ALONG }, (_, i) => onward(way, arc, SECONDS * ((i === 0 ? 0 : i + phase) / (ALONG - 1)) ** 1.5));
}

const SHOULDERS = 0.32;  // metres a walker keeps from walls

/** A motion without what goes into any of these faces, the last of which is the one that was met now. Between two of them only the way along both is left, and between three none. */
function off(v: Vec3, faces: readonly Vec3[]): Vec3 {
    const last = faces.at(-1)!, into = (w: Vec3, out: Vec3): boolean => dot(w, out) < -1e-6 * Math.hypot(...w);
    if (!into(v, last)) return v;
    const one = along(v, 1, last, -dot(v, last)), other = faces.find((out) => into(one, out));
    if (!other) return one;
    const both = cross(last, other), size = Math.hypot(...both), edge = size > 1e-3 ? times(both, dot(v, both) / size ** 2) : times(v, 0);
    return faces.some((out) => into(edge, out)) ? times(v, 0) : edge;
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
const freePace = (high: number, wheel: number): number => {
    const w = Math.max(wheel, 1e-3);
    return 1 + 0.55 * high ** 2 / (high + 8000) * Math.min(2.5, Math.max(0.1, Math.sqrt(w / FLIGHT_SPEED))) / w;
};
/** Where space begins, metres: from the first on a flight glides more and more, from the second on nothing holds it to the ground. */
const OUT = [20000, 300000] as const;
const outAt = (high: number): number => {
    const t = Math.min(1, Math.max(0, Math.log(Math.max(1, high) / OUT[0]) / Math.log(OUT[1] / OUT[0])));
    return t * t * (3 - 2 * t);
};

/** Metres under the sea's level where a free flight begins to go straight on instead of round the world, and where it does nothing else. */
const INSIDE = [30000, 200000] as const;
/** Over a hole that goes right through the world there is no ground to go by. There the nearest rock says how fast, as if ground lay so many times as far away: the way through takes a quarter of a minute. */
const OPEN = 2;

/** Who comes down flies no further in a second than so many times the height, and what is always allowed near the ground. */
const DOWN = 3;
/** How soon a level flight that the ground has lifted goes on as it was asked, a second: no later than the keys act (camera.ts). With 28 it rose 5 m further than the crest at 700 m/s. */
const BEND = 40;
/**
 * By how much of the way to the next one the points of an answer are moved, in turns. At 700 m/s they lie as far apart as the eye flies from one picture to the next. So four answers had
 * all looked at the same places, 12 m apart, and none at the ridge between them.
 */
const PHASES = [0, 0.5, 0.25, 0.75] as const;
const GOLDEN = 0.618034;
/**
 * Metres over the ground below which a flight goes on asking about the ways that it does not fly. What lies nearest to it is the ground there, so of a rock face 1 m beside it nobody told, and who
 * turned into it was in it, by 12 m at 700 m/s. High up the nearest rock is the face. `OFTEN`: for how many of the questions, at 40 pictures a second and more, and at fewer. With these figures
 * and GOLDEN they come every third to fifth time, and every second or third. `LOOKED`: how many questions are remembered.
 */
const LOW = 8, OFTEN = [0.236, 0.382] as const, LOOKED = 30;
/** Maximum speed in m/s while recovering from an overlap with rock. */
const STUCK = 3;
/** Metres a second: so fast at the most rock pushes somebody out who is a little way inside it, and never faster than the keys go. It was 30, and felt like a throw. */
const PUSH = 5;
/** Seconds in which somebody in rock is let out the nearest way. */
const STAY = 0.5;
/** On foot: seconds for which rock is remembered that lay nearest, and metres round the place where it did. In the corner between two blocks he knew now of one and now of the other, and ran along each into the other, twice a second. */
const LEANS = 1, BESIDE = 0.6;
/** Metres from the ground to the roof: less is a passage. */
const PASSAGE = 9;
/** Metres that a reading has to leave over (`vouched`). */
const VOUCHES = 0.03;
/** With the key for down held it comes nearer to the ground by at least this part of what the key asks for. */
const NEARER = 0.7;

export class Walker {
    /** From the middle of the world to the highest thing on it, metres. Whoever heaps up more says so. */
    peak = TOP;
    /** Metres from the eye straight down to the ground, as far as known. */
    clearance = Infinity;
    /** Metres to the nearest ground on any side. */
    nearest = Infinity;
    private from: Feet | null = null;
    private heights: Float32Array | null = null;
    /** Written over by every answer: one comes in each frame, and is gone through several times. So plain numbers there, too. */
    private readonly probes = points(ALONG);
    /** While crouched, some questions look ahead up to standing height. Keep these apart
     * from the level path. Rock over the head must never act as a wall across the knees. */
    private readonly overhead = points(ALONG);
    private raised = false;
    /** The ones before it, in turns. */
    private readonly older = points(ALONG * BEFORE);
    private readonly before = Array.from({ length: BEFORE }, (_, i) => this.older.slice(i * ALONG, (i + 1) * ALONG));
    /** What the last answer about the way that is flown said, while one about another way is gone through. */
    private readonly kept = points(ALONG);
    private turn = 0;
    /** The last answer about each of the four ways that an eye at rest asks about, which of them the last question was about, -1 for none, and how many answers have come since it was at rest. */
    private readonly ways = points(ALONG * 4);
    private guessing = -1;
    private off = 0;
    /** Where the ground under the eye was last, from the middle of the world. */
    private below = NaN;
    /** Where the eye was when an answer last said that it is in the open. */
    private free: Vec3 | null = null;
    /** It has got into rock, by an answer and by where it is now, and no answer has said since then that it is out. */
    private lost = false;
    /** The rock that lay nearest to the eye by each of the last answers, one for each way out: in a corner there are two, and an answer tells of one. */
    private leans: { at: Vec3; out: Vec3; far: number; top: number; age: number }[] = [];
    /** Seconds since it has got into rock. */
    private stays = 0;
    /** Questions put since the eye goes another way than the keys want. */
    private asks = 0;
    private asking = 0;
    /** Pictures for which an eye at rest has asked about the ways it may want, and where it looked when it began. */
    private guesses = 0;
    /** Questions that a flight low over the ground has put, and the ways that the last of them were about. */
    private looks = 0;
    private looked: { course: Vec3; when: number }[] = [];
    private guessed: Vec3 = [0, 0, 0];
    /** Seconds it has been flying, and when each question was asked that may still be answered. */
    private clock = 0;
    private heard = 0;
    private asked = new Map<Feet, { when: number; wished: boolean; idle: boolean; plain: boolean; guess: number; raised: boolean }>();
    /** The last question was about the way the keys want. */
    private wished = false;
    /** And it was put while none was held in a level flight. */
    private idle = false;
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
    /** Recent horizontal speed preserves clearance briefly after a dive ends. */
    private fast = 0;
    /** Metres a second by which the ground makes a level flight rise more than was asked. */
    private held = 0;
    /** Metres a second that the keys ask for: along the ground, and up. */
    private wants: Vec3 = [0, 0, 0];
    private climbs = 0;
    private readonly regain = new Regain();
    /** How fast the ground falls away under the way, and by how much more it goes down for that while the key is held, metres a second. */
    private falling = 0;
    private sinks = 0;
    /** Walls on the way of a flight. */
    private walls: Wall[] = [];
    /** How far the last answers saw. */
    private sights: Sight[] = [];
    /** The part along the ground of what the keys want. */
    private wish: Vec3 = [0, 0, 0];
    private known = false;
    private flying = false;
    private wasFree = false;
    private switched: number | null = null;
    private foot: Foot | null = null;
    get grounded(): boolean { return this.foot?.grounded === true; }
    private afterDrag = 1;
    private recovering = false;
    private grid: Footing | null = null;
    private edge: Footing['edge'] = null;
    private edgeTime = 0;
    private hill: { at: Vec3; out: Vec3 } | null = null;
    private start: Vec3 | null = null;
    private rested = 0;

    /** Flight already includes the climb. Once on foot the vertical
     * velocity belongs to the fall, separate from horizontal motion. */
    movingAt(camera: Camera): number {
        return Math.hypot(...camera.motion, camera.walking ? this.foot?.speed ?? camera.entryRise : 0);
    }

    /** All of it, once a frame, after the camera has moved. Tells the renderer where the eye goes next. */
    step(camera: Camera, renderer: Renderer, seconds: number, placing = false): void {
        this.wasFree = camera.free;
        // Even a flight above the reach of the probes starts a fall when switched to walking.
        if (camera.walking && this.flying) this.known = true;
        this.flying = !camera.walking;
        // Unsurveyed visits start above the tallest peaks. The coarse ground may still move metres under a stationary eye.
        const settle = placing && !camera.jump && Math.hypot(...camera.motion) < 0.01;
        const start = camera.walking && this.foot ? this.start : null;
        this.stand(camera, seconds, settle);
        if (camera.walking && this.afterDrag !== 1) {
            for (let k = 0; k < 3; k++) camera.motion[k]! *= this.afterDrag;
            this.afterDrag = 1;
        }
        if (camera.coasting && this.foot?.grounded) camera.landed();
        const t = travel(camera);
        if (camera.walking && this.foot) t.rise = this.foot.speed;
        this.fast = camera.sinks ? t.level : Math.max(t.level, this.fast * Math.exp(-seconds / 2));
        renderer.feet = this.ask(camera, t);
        this.clock += seconds;
        this.beat = seconds;
        // Older requests can expire before the GPU replies.
        if (this.asked.size > 60) this.asked.delete(this.asked.keys().next().value!);
        this.asked.set(renderer.feet, { when: this.clock, wished: this.wished, idle: this.idle, plain: !camera.free, guess: this.guessing, raised: this.raised });
        if (camera.walking && !camera.coasting) this.walls = [];
        this.hurry(camera, t, seconds);
        camera.closeFlight = 0;
        if (worldTree && !camera.walking) this.aroundWood(camera,seconds);
        const high = Number.isFinite(this.nearest) ? this.nearest : airLeft(camera.eye, this.peak);
        renderer.deep = Math.max(0.1, Number.isFinite(this.nearest) ? this.nearest : 100);
        renderer.speed = start && !settle && !this.recovering && seconds > 0 ? times(minus(camera.eye, start), 1 / seconds) : [...camera.motion];
        this.start = null;
        const { swing } = camera;
        const busy = Math.hypot(...renderer.speed) > 0.02 * Math.min(1, Math.max(0.1, high)) || Math.hypot(...swing) > 0.01;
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
        camera.deep = smooth(INSIDE[0], INSIDE[1], RADIUS - r);
        if (!camera.free && !camera.walking) { this.quicken(camera, t, seconds); return; }
        if (Number.isFinite(this.clearance)) {
            const ground = r - this.clearance;
            this.land = Number.isNaN(this.land) ? ground : this.land + (ground - this.land) * (1 - Math.exp(-seconds / 4));
            // In a fall from orbit the land changes faster than any mean. It may not be off by more than the half.
            const least = 0.6 * this.clearance, most = 1.6 * this.clearance + 200;
            this.land = r - Math.min(most, Math.max(least, r - this.land));
        }
        this.high = Math.max(0, Number.isNaN(this.land) ? airLeft(camera.eye, this.peak) : r - this.land);
        const low = Math.max(0, Math.min(this.high, this.clearance, this.ahead(t)));
        this.low = Number.isFinite(this.low) ? this.low + (low - this.low) * (1 - Math.exp(-seconds / (low < this.low ? 0.1 : 4))) : low;
        const pace = camera.walking ? 1 : freePace(this.high, camera.speed);
        // Coming down, a free flight is never faster than is right for where it is, or it would run ahead of its brakes.
        const eases = camera.free && pace < camera.pace ? 0.05 : 0.4;
        const glide = !camera.walking && (this.known || camera.pace > pace * 50);
        camera.pace = glide ? camera.pace * (pace / camera.pace) ** (1 - Math.exp(-seconds / eases)) : pace;
        camera.out = outAt(this.high);
        camera.suits = suits(this.high, Number.isFinite(this.clearance) ? Math.max(0, this.clearance) : this.high);
        camera.most = camera.walking ? Infinity : this.top();
    }

    /**
     * The same for level flight, where the speed has to be right at once: the height that counts is the one over the ground below. A pilot's own way up and down changes it with no delay, and past
     * the back of a mountain it is nearly all there in a quarter of a second: by a mean over seconds he crawled down that. But ground that comes up under him is only followed in half a minute, or the
     * speed would go in and out over every ridge; sooner where he is close to it, and as he goes down to it himself, in step with the way that is left.
     */
    private quicken(camera: Camera, { r, rise }: Travel, seconds: number): void {
        const known = Number.isFinite(this.clearance), clear = known ? Math.max(0, this.clearance) : Math.max(0, airLeft(camera.eye, this.peak));
        if (known) {
            const ground = r - this.clearance, falls = !(ground >= this.land), left = Math.exp(-seconds * (falls ? 8 : 0.04 + 1.2 * Math.exp(-clear / 100)));
            const denom = clear - rise * seconds;
            this.land = Number.isNaN(this.land) ? ground : ground + (this.land - ground) * left * (falls || rise >= 0 || denom <= 1e-6 ? 1 : clear / denom);
        }
        this.high = Math.max(0, Number.isNaN(this.land) ? airLeft(camera.eye, this.peak) : r - this.land);
        camera.pace = freePace(this.high, camera.speed);
        camera.out = outAt(this.high);
        // The most there is: what can still be asked about and be loaded in time. Not by the way straight down alone: over the edge of a cliff that is 5 m in one picture and 300 m in the next, and
        // with Shift held so was the speed, 500 m/s and 1750 m/s in turns.
        camera.most = 700 + 5 * Math.min(clear, this.high);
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
        // They come in the order they were asked in, and some pictures ask nothing.
        for (const f of this.asked.keys()) { if (f === from) break; this.asked.delete(f); }
        this.late = Math.max(this.clock - question.when, this.late * 0.95);
        this.from = from;
        this.heights = heights;
        this.grid = null;
        const { way } = from;
        if (!way) return;
        const arc = arcOf(way);
        // The last answer takes the place of the oldest one.
        // But one about a way that is not flown tells of walls and takes no other's place: with it among the last four the ridge ahead was not known, at 700 m/s by 10 m.
        const look = question.guess >= 0 && !question.idle && this.answered;
        if (!question.raised) {
            if (this.answered) this.probes.forEach((p, i) => copy(p, look ? this.kept[i]! : this.older[this.turn * ALONG + i]!));
            if (!look) this.turn = (this.turn + 1) % BEFORE;
        }
        let behind = false;
        const row = question.raised ? this.overhead : this.probes;
        row.forEach((p, i) => {
            onward(way, arc, SECONDS * ((i === 0 ? 0 : i + from.phase!) / (ALONG - 1)) ** 1.5, p.at);
            for (let k = 0; k < 3; k++) p.out[k] = probes[i * 4 + k]!;
            p.far = probes[i * 4 + 3]!;
            const top = probes[ALONG * 4 + i] ?? 1e9;
            p.top = top > 1e8 ? NaN : top;
            // Deep in rock behind a wall the nearest way out may be its top: that says nothing of the ground on the way.
            behind ||= p.far < 0 && (question.raised || Number.isNaN(p.top) && dot(p.out, way.up) < WALL);
            p.hidden = behind;
        });
        const own = row[0]!;
        if (this.foot) {
            // In a corner the gradients of two surfaces can cancel and make
            // the estimated distance too large. Limit it by the direct rays.
            // For an isolated peak use the neighbours on either side as well.
            // Clearance can only grow by the distance between samples.
            if (heights[SIDE * SIDE]! > 0) own.far = Math.min(own.far, heights[SIDE * SIDE]!);
            for (const p of row) if (p.top < 0) p.far = Math.min(p.far, -p.top);
            for (let i = 1; i < row.length - 1; i++) {
                const p = row[i]!, left = row[i - 1]!, right = row[i + 1]!;
                if (p.far > left.far && p.far > right.far) {
                    bound(p, left);
                    bound(p, right);
                }
            }
        }
        if (this.foot?.grounded && heights.includes(BLOCKED)) {
            this.grid = new Footing(from, heights);
            if (this.grid.edge) {
                this.edge = this.grid.edge;
                this.edgeTime = this.clock;
            }
        }
        if (this.switched !== null && question.when > this.switched && own.far > 0.8 && heights[SIDE * SIDE]! > 2) this.switched = null;
        if (this.foot && !question.raised) {
            const hill = this.findHill(row, way.up);
            if (hill || way.level > 0.4 || !this.foot.grounded) this.hill = hill;
        }
        // Retire a tangent to a small stone once the eye is measured clear
        // where it predicted contact.
        this.leans = this.leans.filter((p) => p.age < LEANS && dot(p.out, own.out) < 0.9 &&
            (!this.foot || own.far < LEAST || p.far + dot(p.out, minus(own.at, p.at)) > MARGIN));
        if (own.far !== 0 && own.far < 1) this.leans.push({ at: [...own.at], out: [...own.out], far: own.far, top: own.top, age: 0 });
        if (own.far > 0.5 * LEAST) { this.free = [...own.at]; this.lost = false; }
        this.answered = true;
        if (question.raised) {
            copy(own, this.probes[0]!);
            this.heard = this.clock;
            return;
        }
        this.off = question.idle || look ? 0 : this.off + 1;
        if (question.guess >= 0) this.probes.forEach((p, i) => copy(p, this.ways[question.guess * ALONG + i]!));
        const place = along(way.up, way.r, way.up, 0);
        // A wall is forgotten by answers that no longer speak of it, not by time: whoever leans on one stands still, and then few questions are asked.
        this.walls = learn(this.probes, place, still(this.walls, this.clock - this.heard, way.course, place), question.wished, question.plain ? OVERHANG : undefined);
        this.heard = this.clock;
        const sight = see(this.probes, place, way.course, way.rise / Math.max(1, way.level));
        this.sights = question.idle ? every(this.sights, sight, way.level * SECONDS) : [sight, ...this.sights.slice(0, SIGHTS - 1)];
        if (look) this.kept.forEach((p, i) => copy(p, this.probes[i]!));
    }

    /** Metres of rock round the eye, as far as the card has said: 0 in the open. */
    get depth(): number { return this.answered ? Math.max(0, -this.probes[0]!.far) : 0; }

    forget(): void {
        this.nearby = Infinity;
        this.recovering = false;
        this.switched = null;
        this.known = false;
        this.flying = false;
        this.foot = this.grid = this.start = null;
        this.edge = null;
        this.hill = null;
        this.from = null;
        this.asked.clear();
        this.walls = [];
        this.sights = [];
        this.fast = this.held = this.falling = this.sinks = this.guesses = 0;
        this.regain.forget();
        this.heights = null;
        this.answered = false;
        for (const p of [...this.older, ...this.ways, ...this.overhead]) { p.top = NaN; p.far = 0; }
        this.below = NaN;
        this.free = null;
        this.lost = false;
        this.leans = [];
        this.clearance = this.nearest = Infinity;
        this.land = NaN;
        this.low = Infinity;
    }

    private ask(camera: Camera, t: Travel): Feet {
        // The points lie along the ground where the keys want to go, not where the eye goes: one that has braked before a wall has to go on seeing it, or it drives at it again.
        // But an eye that slides along a wall goes elsewhere, and in the bend of a rock face it went straight in, looking at the wall beside it. Then about half of the answers are about its own way.
        // And level flight is at its full speed before an answer can come. So while no key is held it asks in turns about all four ways that one may want next.
        const next = camera.walking ? camera.speed : Math.min(camera.most, camera.speed * camera.pace), flies = !camera.walking && !camera.free;
        // In the air a head turn can face away from the landing. Keep sampling
        // along the carried velocity until the feet can turn us again.
        const keys = camera.free ? this.turning(camera, t) : camera.walking && this.foot && !this.foot.grounded ?
            times(t.course, t.level) : along(camera.wants, 1, t.up, -dot(camera.wants, t.up));
        const none = Math.hypot(...keys) < 0.01 * next;
        // A vertical descent can stop beside a wall while the next step is
        // still unmeasured. Keep probing down the face during that pause.
        // Over a floor, retain the four horizontal directions for the next key.
        const descending = flies && none && t.level < 0.1 && camera.does('down') && this.nearest < 3
            && this.clearance > this.nearest + LEAST && Math.abs(dot(this.probes[0]!.out, t.up)) < WALL;
        const idle = flies && none && !descending, goes = Math.hypot(t.level, t.rise), same = dot(keys, t.course) * t.level + t.rise * t.rise;
        const low = !camera.walking && this.clearance < LOW, looks = low && !none && this.looks++ * GOLDEN % 1 < (this.beat > 1 / 40 ? OFTEN[1] : OFTEN[0]);
        // The first question after a new key is about the way it asks for, and not about what is left of the one before.
        // However slowly it goes: at 1.5 m/s along a face nobody asked about its own way, and as that was not known it stayed at 1.5 m/s.
        // Beside a wall also where the two ways are nearly the same: 13 degrees off along a cliff at 730 m/s every point of the keys' way lay in the rock from 20 m on, nobody asked how the ground goes
        // on before it, and that rose into the eye.
        if (!looks) this.asks = goes > (idle && Math.abs(camera.lift) < 0.05 ? 3 : 1) && (idle || same < (this.walls.length > 0 ? 0.999 : 0.97) * goes * Math.hypot(...keys, t.rise)) ? this.asks + 1 : 0;
        // About one in two, and not every other: a card that is behind takes two pictures' questions of three, and in step with that every one that it took was about the keys. The first two are, too.
        const aside = !looks && this.asks > 0 && (this.asks + 7) * GOLDEN % 1 < 0.5;
        this.idle = idle;
        if (!idle) this.guesses = 0;
        this.guessing = -1;
        const wish = idle && !aside ? this.guess(camera, next) : looks ? this.other(camera, Math.max(next, t.level)) : keys, asked = Math.hypot(...wish), straight = asked > 0 ? along(wish, 1 / asked, wish, 0) : t.course;
        // Predict the heading at readback. A turn can move the probe row 5 m sideways and 3 m down a slope.
        // The motion follows the gaze by some hundredths of a second, in free flight by more of them. The figures are measured: with them the points lie within a metre or two of the way.
        const veer = idle || camera.walking ? 0 : this.veer(camera) * (0.7 * this.late - (camera.free ? 0.05 : 0.017)), course = along(straight, Math.cos(veer), cross(straight, t.up), Math.sin(veer));
        const foot = this.foot;
        const lowWalk = camera.walking && this.answered && foot?.grounded && (camera.does('down') || t.r - foot.height < EYE - 0.02);
        // Keep a single direction at rest so the renderer can skip unchanged questions.
        const survey = camera.walking && this.answered && foot?.grounded && (this.hill || this.probes[0]!.far < 1.2);
        this.raised = !!(lowWalk || survey) && (this.asking % 2 === 1 || none && t.level < 0.1);
        const wished = !this.raised && !aside && asked > 0.5 * t.level && asked > 0, way = wished ? { ...t, level: asked, course } : { ...t };
        // Limit the downward angle of the probe row so it still sees the next ledge.
        if (!camera.walking && Number.isFinite(this.clearance)) way.rise = Math.max(t.rise, Math.min(0, -this.clearance / 0.4));
        if (descending) way.rise = Math.min(way.rise, -Math.min(6, this.clearance));
        this.wished = wished && wish === keys;
        this.looked = [{ course: way.course, when: this.clock }, ...this.looked.slice(0, LOOKED - 1)];
        // At a run the line of sight is several frames ahead of the feet
        // during a turn. Look along the arc the feet will actually follow.
        if (this.raised && lowWalk && t.level > 3 && dot(straight, t.course) > 0.8) {
            const turn = this.veer(camera) * Math.min(0.1, (this.late + this.beat) / 2);
            way.course = along(t.course, Math.cos(turn), cross(t.course, t.up), Math.sin(turn));
        }
        // The rays down start a little ahead, so that a walker is still over them when the answer comes.
        const lead = camera.walking ? Math.min(0.18, this.late + this.beat) * Math.max(0, dot(straight, t.course)) : 0.04;
        // At crouching height a level row soon enters rising ground. Follow the slope
        // and, on alternate rows, look through the space needed to stand while moving.
        const at = along(camera.eye, 1, t.course, t.level < 25 ? t.level * lead : 0);
        // A level row can enter the hill a runner is already climbing, leaving
        // no answers about the rising path of the next jump.
        if (camera.walking && foot?.grounded && !lowWalk && t.level > 3) {
            way.rise = foot.incline * way.level * Math.max(0, dot(t.course, way.course));
        }
        const ramp = camera.walking && this.ramp(camera.eye, t.up);
        if (ramp) {
            const tilt = dot(ramp.out, t.up);
            // Look past the feet even when only a few centimetres of the
            // movement are horizontal, so the next row still sees the slope.
            way.level = this.raised ? t.level : Math.max(1.5, t.level);
            way.course = t.course;
            const speed = Math.max(t.level, Math.hypot(...keys));
            way.rise = Math.max(-speed, Math.min(speed, -t.level * dot(ramp.out, t.course) / tilt));
            const hill = Math.max(0, way.rise * lead);
            for (let k = 0; k < 3; k++) at[k]! += t.up[k]! * hill;
        }
        if (lowWalk) {
            const normal = this.probes[0]!.out, tilt = dot(normal, t.up);
            if (!ramp && tilt > STEEP) {
                const run = this.beside(camera, t) ? 0 : running(t.level);
                way.rise = way.level * (run * foot.slope - (1 - run) * dot(normal, way.course) / tilt);
                const hill = Math.max(0, run * foot.slope * t.level * lead - (1 - run) * dot(normal, minus(at, camera.eye)) / tilt);
                for (let k = 0; k < 3; k++) at[k]! += t.up[k]! * hill;
            }
            // Raise the grid within the available headroom so that its rays
            // can see the top of the next step from a crouch.
            const lift = Math.max(0, Math.min(this.roof(t) - LEAST, KNEELING, STEP_UP + KNEELING + 0.05 - (t.r - foot.height)));
            for (let k = 0; k < 3; k++) at[k]! += t.up[k]! * lift;
        }
        if (this.raised) way.rise += 1.4 / Math.max(0.09, lead + 2 * this.beat);
        return {
            at, down: along(t.up, -1, t.up, 0),
            course: way.course, arc: arcOf(way), straight: way.straight ? way.level : 0, rise: way.rise, way, phase: PHASES[this.asking++ % PHASES.length]!,
        };
    }

    /**
     * Where a free flight will go when the answer comes: its motion goes over into what the keys ask for within some tenths of a second. Asked about the way it had, the answers after a turn told of a
     * cliff 460 m along it, and the eye went into that 40 m on.
     */
    private turning(camera: Camera, t: Travel): Vec3 {
        const later = camera.later(this.late), flat = along(later, 1, t.up, -dot(later, t.up)), whole = Math.hypot(...flat), fast = Math.hypot(...this.wish);
        return whole > 0.1 * fast && whole > 0.01 ? along(flat, fast / whole, flat, 0) : this.wish;
    }

    /** How fast the gaze goes round to the right, radians a second. */
    private veer({ up, heading, pitch, swing }: Camera): number { return Math.max(-4, Math.min(4, dot(cross(heading, up), swing) / Math.max(0.2, Math.cos(pitch)))); }

    private guess(camera: Camera, speed: number): Vec3 {
        const { up, heading } = camera;
        if (dot(heading, this.guessed) < 0.98) { this.guessed = heading; this.guesses = 0; }
        // At rest twice round quickly, forwards first, and then only now and then: the renderer asks for what is new, and each question takes the card a quarter of a millisecond.
        if (Math.hypot(...camera.motion) > 0.01) this.guesses %= 4;
        const turn = (this.guesses < 8 ? this.guesses : Math.floor(this.guesses / 8)) % 4;
        this.guesses++;
        this.guessing = turn;
        return along(turn % 3 === 0 ? heading : cross(heading, up), turn < 2 ? speed : -speed, up, 0);
    }

    /** Of the four ways that a key may ask for, the one that nobody has asked about for the longest time. The one that is flown never is. */
    private other({ up, heading: gaze }: Camera, speed: number): Vec3 {
        const flat = along(gaze, 1, up, -dot(gaze, up)), heading = along(flat, 1 / (Math.hypot(...flat) || 1), flat, 0);
        const right = cross(heading, up), ways = [heading, right, along(right, -1, up, 0), along(heading, -1, up, 0)], last = ways.map((way) => this.looked.find((l) => dot(l.course, way) > 0.9)?.when ?? -1);
        this.guessing = last.indexOf(Math.min(...last));
        return along(ways[this.guessing]!, speed, up, 0);
    }

    /** How far a place is from the nearest rock, and the way out; null where nothing was asked close enough. */
    private rock(place: Vec3): { far: number; out: Vec3; floor: boolean } | null {
        if (!this.answered) return null;
        // At speed the points of one answer lie further apart than the rock beside the eye is away, and the ones before it have looked in between.
        for (const points of [this.probes, this.older]) {
            let best = points[0]!, least = Infinity;
            for (const p of points) {
                if (p.far === 0) continue;
                const x = place[0] - p.at[0], y = place[1] - p.at[1], z = place[2] - p.at[2];
                const off = x * x + y * y + z * z;
                if (off < least) { least = off; best = p; }
            }
            // Rock near that point is as good as a plane for about as far as it is away.
            if (Math.sqrt(least) < 3 + Math.abs(best.far) && Math.hypot(...best.out) > 0.5) {
                const floor = !!this.foot && this.underfoot(best, dot(best.out, place) / Math.hypot(...place));
                return { far: best.far + dot(best.out, minus(place, best.at)), out: best.out, floor };
            }
        }
        return null;
    }

    /**
     * Metres from the eye straight up to a roof, by the last answer, Infinity where there is none. However far the eye has gone to the side since: under a long one that was 60 m, and who has come
     * out from under it is told so by the next answer. Whoever is higher than it by now came past it.
     */
    private roof({ r }: Pick<Travel, 'r'>): number {
        const left = (this.heights?.[SIDE * SIDE] ?? 1e9) + (this.from?.way?.r ?? 0) - r;
        return left < -1 || left > 1e8 ? Infinity : Math.max(0, left);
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
                // A ray that started in rock knows no floor height and is left out, never mixed in: a
                // twentieth part of one put the ground fifty thousand kilometres up, and a walker's eye with it. The rays
                // that do know are a quarter of a metre apart, so even one alone is near enough.
                const rays = ([[i, j, (1 - a) * (1 - b)], [i + 1, j, a * (1 - b)], [i, j + 1, (1 - a) * b], [i + 1, j + 1, a * b]] as const)
                    .map(([p, q, w]) => ({ high: this.heights![q * SIDE + p]!, w: w + 1e-3 })).filter(({ high }) => Math.abs(high) < 1e8);
                // Over an edge they hit two grounds, and the mean of those lies in the rock between them: a step before a drop of 60 m a walker was let down into it, through the edge. He stands on
                // the highest that is not over his feet, and what is level with that is mixed.
                const feet = r - this.clearance - Math.hypot(...at) + 0.5, under = rays.filter(({ high }) => high < feet);
                const main = under.length > 0 ? Math.max(...under.map(({ high }) => high)) : rays.reduce((most, ray) => (ray.w > most.w ? ray : most), { high: NaN, w: 0 }).high;
                let sum = 0, weight = 0;
                for (const { high, w } of rays) if (Math.abs(high - main) < 1) { sum += high * w; weight += w; }
                if (weight > 0) return Math.hypot(...at) + sum / weight;
            }
        }
        // At speed the rays are far behind by the time they answer, and the points along the way know it: those of the last answer, or of one before it.
        if (this.answered && !camera.walking) for (let i = 0; i <= BEFORE; i++) {
            const found = this.between(i === 0 ? this.probes : this.before[(this.turn + BEFORE - i) % BEFORE]!, camera.eye, up);
            if (!Number.isNaN(found)) return found;
        }
        const on = this.answered && !camera.walking ? goesOn([this.probes, this.older, this.ways], camera.eye, up, 0) : NaN;
        if (!Number.isNaN(on)) return r + on;
        const rock = this.rock(camera.eye);
        return rock && dot(rock.out, up) > 0.35 ? r - rock.far / dot(rock.out, up) : NaN;
    }

    /** Height of the ground under a place between two points of an answer, from the middle of the world; NaN where that answer was about another way, or knows nothing there. */
    private between(points: readonly Probe[], place: Vec3, up: Vec3): number {
        const flat = (v: Vec3): Vec3 => along(v, 1, up, -dot(v, up)), whole = flat(minus(points[ALONG - 1]!.at, points[0]!.at)), long = Math.hypot(...whole);
        if (long < 0.01) return NaN;
        // A question to the side, asked before the eye went off, once told of ground beside the way as if it lay below.
        const course = along(whole, 1 / long, whole, 0), begun = flat(minus(place, points[0]!.at)), on = dot(begun, course);
        if (Math.hypot(...along(begun, 1, course, -on)) > 2 + 0.05 * Math.abs(on)) return NaN;
        let before = null as { s: number; high: number } | null;
        for (const p of points) {
            const s = dot(minus(p.at, place), course);
            if (Number.isNaN(p.top)) { before = null; continue; }
            const high = Math.hypot(...p.at) + p.top;
            if (s >= 0) return before ? before.high + (high - before.high) * before.s / (before.s - s) : NaN;
            before = { s, high };
        }
        return NaN;
    }

    /** What is round a flying eye, for approach.ts and contact.ts. */
    private round(camera: Camera): Round {
        const t = travel(camera);
        return {
            eye: camera.eye, up: t.up, clearance: this.clearance, roof: this.roof(t), near: this.rock(camera.eye), probes: this.answered ? this.probes : [], older: !this.answered ? [] : this.off > SIGHTS ? this.older : [...this.older, ...this.ways], walls: this.walls, sights: camera.free ? this.sights.slice(0, 3) : this.sights,
            level: this.fast, motion: camera.motion, down: camera.sinks, wish: this.wants, climbs: this.climbs, most: (FURTHEST - t.r) / 0.3, gentle: this.gentle, late: Math.min(1, this.late + this.beat), beat: this.beat, afoot: camera.walking,
        };
    }

    // Height over the valley can jump by 100 km as we cross a twig.
    // Keep the wheel in charge beside a wall. On departure gradually
    // restore altitude acceleration, even when the next ray misses.
    private nearby = Infinity;
    private aroundWood(camera: Camera, seconds: number): void {
        const [x,y,z] = treeLocal(camera.eye);
        const gap = Math.max(x-CROWN,RADIUS-x,Math.abs(y)-123000,Math.abs(z)-80000);
        if (gap>90000) { this.nearby=Infinity; return; }
        const here = this.rock(camera.eye);
        // A saturated distance sample still bounds a step through the void.
        // Its zero gradient cannot supply a plane to rock(). Falling back to
        // valley height here made us race to the next wall or hang on to a
        // stale near-zero distance after passing one.
        const surveyed = this.answered ? Math.max(0,this.probes[0]!.far) : this.nearest;
        const known = Math.max(0,Math.min(this.high,this.roof(travel(camera)),here?.far ?? surveyed));
        const now = Number.isFinite(known) ? known : Math.max(gap,0);
        // Until the first probe the box reports zero at every altitude.
        // Never seed the cruise filter with that provisional clearance.
        const old = Number.isFinite(this.nearby) ? this.nearby : now;
        const open = Math.min(1,old/80);
        const room = Math.min(now,old+(80+250*open+old*1.5+Math.hypot(...camera.motion))*seconds);
        this.nearby = this.answered ? room : Infinity;
        const free = Math.max(room,gap);
        // Scale to the space between the branches. At touching distance
        // the wheel is literal. Looking past a tip must not suddenly grant
        // the cruise speed of the entire drop to the ground.
        const span = free*14000/(14000+free);
        const w = Math.max(camera.speed,0.1);
        const boost = Math.min(2.5,Math.sqrt(w/FLIGHT_SPEED),w/FLIGHT_SPEED);
        const pace = 1+0.70*boost*span*span/(span+270)/w;
        const blend = Math.max(0,Math.min(1,(gap-7000)/48000));
        const wood = 1-blend*blend*(3-2*blend);
        camera.pace += (pace-camera.pace)*wood;
        // Up against a rough face the next few probes can see different
        // normals. Keep even a boosted sideways step within their reach.
        // Keep headroom for Shift even with a high wheel setting. Limit the
        // distance covered before the next answers, then let besideLimb
        // brake just the component closing on the rock.
        const cruise = 48+132*Math.min(1,span/80)+2.8*span;
        const headroom = Math.min(3.1,0.44/Math.max(1/60,this.late+this.beat));
        const extra = Math.min(cruise*1.2,(headroom+8/(1+span/70))*Math.max(0,span-2));
        const limit = cruise + (camera.does('fast') ? extra : 0);
        camera.most = Math.min(camera.most,limit*wood+camera.most*(1-wood));
        camera.out = Math.min(camera.out,outAt(free)+1-wood);
        // The entire crown can be far above the valley. Give the pilot a
        // direct response along it and a gradual return to cruise offshore.
        const t = Math.min(1,Math.max(0,(free-3500)/17500));
        camera.closeFlight = 1-t*t*(3-2*t);
        const assist = suits(free,free);
        camera.suits = camera.suits.map((v,i)=>v+(assist[i]!-v)*camera.closeFlight) as [number,number];
    }

    /** The most there is for a flight, metres a second: at the ground 700, a hundred metres up 1200. */
    private top(): number { return 700 + 5 * this.high; }

    /** Bends a wanted motion, so that a flight comes near the ground without a blow or a bounce, and a walk goes round walls. */
    guide(camera: Camera, wish: Vec3, seconds: number): Vec3 {
        // Not the length of the picture before: one that takes six times as long goes six times as far.
        this.beat = seconds;
        // Keep the displayed eye through steering, stance and any contact pushes.
        this.start = [...camera.eye];
        // A change of controls in a tight spot can turn a crouch into a dive at flight
        // speed before even one answer about the new direction has come back.
        const changed = camera.walking ? this.flying : !!this.foot || (this.flying && this.wasFree !== camera.free);
        // A level chord round the planet has a tiny positive radial component
        // by its end. Switching at standing height is already a landing.
        if (camera.coasting && !this.foot && camera.entryRise < 0.05 && this.clearance <= EYE + 0.02) camera.landed();
        if (changed && this.answered && (this.nearest < 1.2 || this.clearance < 1.2 || this.beside(camera, travel(camera)))) {
            this.switched = this.clock;
            camera.stop();
            this.held = this.sinks = this.falling = 0;
            this.regain.forget();
            return [0, 0, 0];
        }
        const rise = dot(wish, camera.up);
        this.wants = along(wish, 1, camera.up, -rise);
        this.climbs = camera.walking ? 0 : Math.max(0, camera.lift + rise);
        this.keyed = along(wish, 1, camera.up, camera.lift);
        this.went = [...camera.motion];
        this.within = !camera.walking && this.answered && !this.lost && this.roof(travel(camera)) + this.clearance < PASSAGE;
        if (!camera.walking && !camera.free) {
            this.wish = along(wish, 1, camera.up, -dot(wish, camera.up));
            // A new camera has no observations. In level flight the wheel can
            // still carry its orbital speed through the first picture. Stay in
            // place until the first measurement, just as on an initial landing.
            if (!this.answered && airLeft(camera.eye, this.peak) <= 0) return [0, 0, 0];
            const lift = camera.lift - this.follow(camera, wish), round = this.round(camera);
            const v = this.regain.motion(wish, camera.up, camera.held, seconds, (way) => contact(round, way, lift, this.held, Math.exp(-this.beat * BEND)));
            this.held = Math.max(0, dot(v, camera.up) - dot(wish, camera.up) - lift);
            return this.stick(this.besideLimb(camera,v));
        }
        const v = [...wish] as Vec3, speed = Math.hypot(...v);
        // Use smoothed terrain height for cruise speed and the lower clearance for a dive.
        // Using the mean for both allowed orbital speeds over the first ridge.
        const steep = Math.min(1, Math.max(0, -dot(v, camera.up) / (speed || 1) / 0.1));
        const level = this.top(), down = 700 + DOWN * Math.min(this.high, this.low);
        const most = this.answered || airLeft(camera.eye, this.peak) > 0 ? level + (down - level) * steep : 50;
        if (speed > most) for (let k = 0; k < 3; k++) v[k]! *= most / speed;
        if (camera.walking) {
            // Limit airborne input to 3 m/s², even with Shift or a sudden turn.
            // Apply it to the carried velocity before contact steering. Letting
            // go of the keys leaves the horizontal momentum alone.
            if (camera.coasting || this.foot && !this.foot.grounded) {
                // With the engines off the keys choose direction only. A held
                // forward key cannot brake a fast flight to walking speed.
                const wanted = Math.hypot(...camera.wants);
                const carried = Math.hypot(...camera.motion);
                const aim = camera.coasting && wanted > 0 ? times(camera.wants, Math.max(3, carried) / wanted) : camera.wants;
                const change = minus(aim, camera.motion);
                if (camera.coasting && carried > 1e-4 && carried < 3) {
                    const thrust = Math.max(0, dot(change, camera.motion)) / (carried * carried);
                    for (let k = 0; k < 3; k++) change[k]! -= thrust * camera.motion[k]!;
                }
                const steer = wanted > 0 ? Math.min(1, 3 * seconds / (Math.hypot(...change) || 1)) : 0;
                for (let k = 0; k < 3; k++) {
                    camera.motion[k]! += steer * change[k]!;
                    v[k] = camera.motion[k]!;
                }
                this.wants = [...v];
            }
            const flat = dot(v, camera.up);
            for (let k = 0; k < 3; k++) v[k]! -= flat * camera.up[k]!;
            if (camera.coasting) for (let k = 0; k < 3; k++) camera.motion[k] = v[k]!;
            // On steep ground the key sets speed along the slope. Keep the
            // component across it and shorten just the uphill part in plan.
            const ramp = this.ramp(camera.eye, camera.up);
            if (ramp && !camera.jump) {
                const tilt = dot(ramp.out, camera.up);
                const inward = dot(ramp.out, v) / (1 + tilt);
                for (let k = 0; k < 3; k++) v[k]! -= inward * (ramp.out[k]! - tilt * camera.up[k]!);
            }
            const pace = Math.hypot(...v);
            if (pace > 1e-4) this.past(camera, v, pace, 0, 4);
            return v;
        }
        this.wish = along(v, 1, camera.up, -dot(v, camera.up));
        if (this.within) return this.through(camera, along(v, 1, camera.up, camera.lift));
        return this.onwards(approach(this.round(camera), v, Math.max(-most, Math.min(most, camera.lift))), v);
    }

    /** All that the keys ask for in flight, metres a second. */
    private keyed: Vec3 = [0, 0, 0];
    /** The motion of the picture before. */
    private went: Vec3 = [0, 0, 0];
    /** Rock is over the eye and under it, and both are close: a hole that somebody has dug, or a cave. */
    private within = false;
    /**
     * The motion inside a passage: what the keys ask for, without what goes into the rock beside it. The land has no say there. `approach` keeps a height over the ground and brakes for every wall it has met, and
     * where all sides are walls, none of them even, it had fifty in mind and crept.
     */
    private through(camera: Camera, v: Vec3): Vec3 {
        const faces: Vec3[] = [], was = v, { up } = camera, rise = dot(v, up), room = (far: number): number => Math.max(0, far - LEAST) / 0.1;
        v = along(v, 1, up, Math.max(-room(this.clearance), Math.min(room(this.roof(travel(camera))), rise)) - rise);
        for (const soon of [0, 0.05, 0.1, 0.15]) {
            const face = this.rock(along(camera.eye, 1, v, soon));
            if (!face) continue;
            const far = face.far + soon * -dot(v, face.out), most = Math.max(0, far - LEAST - 0.05) / 0.1, into = -dot(v, face.out) - most;
            if (into <= 0) continue;
            faces.push(face.out);
            v = most > 0 ? along(v, 1, face.out, into) : off(v, faces);
        }
        return this.onwards(v, was);
    }

    /**
     * No key leads back: a motion without what goes against that which the keys ask for, as a whole and along the ground. Who rises may give way to rock that leans out over him. `was`: motions before
     * anything bent it. What all of them have against the keys is from those that were held before, and no matter.
     */
    private onwards(v: Vec3, ...was: Vec3[]): Vec3 {
        for (const keys of this.climbs > 0 ? [this.keyed] : [this.wants, this.keyed]) {
            const short = Math.min(0, Math.max(...was.map((w) => dot(w, keys)))) - dot(v, keys), square = dot(keys, keys);
            if (short > 0 && square > 1e-6) v = along(v, 1, keys, short / square);
        }
        return v;
    }

    /**
     * The key for down is there to come down to the ground. Behind a mountain that falls away as fast as the eye sinks, and the key seemed dead. So with it held one comes nearer to the
     * ground by a good part of what it asks for at least: these metres a second more. Over ground that is level or rises they are none, and without the key there are none at all.
     */
    private follow(camera: Camera, wish: Vec3): number {
        const { up, lift } = camera, rise = dot(wish, up), flat = along(wish, 1, up, -rise), level = Math.hypot(...flat), down = lift < -0.05;
        if (down && this.answered && Number.isFinite(this.clearance) && level > 1) {
            let sum = 0, many = 0;
            for (const p of this.probes) {
                const off = minus(p.at, camera.eye), t = dot(off, flat) / (level * level), high = dot(off, up) + p.top;
                if (t < 0.2 || t > 0.6 || Number.isNaN(high) || Math.hypot(...along(along(off, 1, flat, -t), 1, up, -dot(off, up))) > 2 + 0.1 * t * level) continue;
                sum += (-this.clearance - high) / t;
                many++;
            }
            if (many > 0) this.falling = sum / many;
        }
        const more = down ? Math.max(0, Math.min(-1.5 * lift, this.falling - NEARER * lift + rise + lift)) : 0;
        this.sinks += (more - this.sinks) * (1 - Math.exp(-this.beat * (down ? 12 : BEND)));
        return this.sinks;
    }

    /** The last word, for rock that would be hit within a fifth of a second. No softness here. */
    halt(camera: Camera): void {
        this.afterDrag = 1;
        let speed = Math.hypot(...camera.motion);
        if (camera.coasting) {
            const foot = this.foot, rise = foot?.speed ?? camera.entryRise;
            if (speed > SPRINT_LIMIT) {
                const v = along(camera.motion, 1, camera.up, rise);
                // The flight probes still know about obstacles many metres
                // ahead of a fast unpowered descent.
                if (this.answered) halt(this.round(camera), v);
                const vertical = dot(v, camera.up);
                for (let k = 0; k < 3; k++) camera.motion[k] = v[k]! - vertical * camera.up[k]!;
                speed = Math.hypot(...camera.motion);
                // A collision may take away momentum but cannot power a climb.
                const limited = Math.max(Math.min(0, rise), Math.min(Math.max(0, rise), vertical));
                if (foot) foot.speed = limited;
                else camera.entryRise = limited;
            }
        }
        if (speed < 1e-4) return;
        if (camera.walking) {
            this.past(camera, camera.motion, speed, 0.2, 3);
            // A hitch can carry a crouching runner beyond the whole grid
            // before any of the side readings for that turn have arrived.
            const pace = Math.hypot(...camera.motion);
            if (this.foot?.grounded && this.from?.way && camera.does('down') && pace * this.beat > 2 * STEP &&
                dot(this.from.way.course, this.wants) < SAME * Math.hypot(...this.wants)) {
                const ahead = further(this.from.at, camera.eye, camera.motion) / pace;
                const reach = 2 * STEP + Math.max(0, ahead);
                const share = Math.min(1, reach / (pace * this.beat));
                for (let k = 0; k < 3; k++) camera.motion[k]! *= share;
            }
            if (camera.jump && this.foot?.grounded && this.foot.incline > 0) {
                // Project horizontal momentum onto the uphill tangent (1, grade).
                // Foot takes its vertical component when it spends the press.
                const share = 1 / (1 + this.foot.incline ** 2);
                for (let k = 0; k < 3; k++) camera.motion[k]! *= share;
            }
            // And of what no point on the way has met, a block that stands out beside it: only as far as is known to be open.
            if (!this.ramp(camera.eye, camera.up) && this.beside(camera, travel(camera))) {
                const slow = wary(this.round(camera), camera.motion);
                for (let k = 0; k < 3; k++) camera.motion[k] = slow[k]!;
            }
            if (camera.coasting || this.foot && !this.foot.grounded) {
                const air = fall(Math.hypot(...camera.eye) - RADIUS, this.foot?.speed ?? camera.entryRise, Math.hypot(...camera.motion), this.beat);
                for (let k = 0; k < 3; k++) camera.motion[k]! *= air.mean;
                // Sweep at the mean speed. Keep the final speed for the next
                // frame, including any loss of momentum from the sweep.
                this.afterDrag = air.left / air.mean;
            }
        }
        else if (this.within && camera.free) { const v = this.through(camera, camera.motion); for (let k = 0; k < 3; k++) camera.motion[k] = v[k]!; }
        else {
            const was = [...camera.motion] as Vec3;
            halt(this.round(camera), camera.motion);
            if (camera.free) { const v = this.onwards(camera.motion, was, this.went); for (let k = 0; k < 3; k++) camera.motion[k] = v[k]!; }
            this.stick(this.besideLimb(camera,camera.motion));
        }
    }

    // Keep the full tangential velocity. Only the closing component can
    // cross a face while the next set of measurements is in flight.
    private besideLimb(camera: Camera, v: Vec3): Vec3 {
        if (!camera.closeFlight || camera.walking) return v;
        const face = this.rock(camera.eye);
        if (!face || face.far>5000 || face.far<0) return v;
        // A coarse query can overestimate the distance to a concave fork.
        // Keep two rounds of answers in hand for a fast head-on approach.
        const dt = Math.max(1/45, this.beat*1.6, (this.late+this.beat)*(1+Math.min(1.6,face.far/3)));
        const towards = -dot(v,face.out);
        const excess = towards - Math.max(0,face.far-0.85)/dt;
        if (excess>0) for (let i=0;i<3;i++) v[i]! += excess*face.out[i]!;
        return v;
    }

    /** In rock no answer is worth anything: a hair's breadth in a cliff's face, with the key for down pressed, the ground was said to lie 80 m below, and the eye went down 400 m through the mountain. */
    private stick(motion: Vec3): Vec3 {
        const speed = Math.hypot(...motion);
        if (this.lost && speed > STUCK) for (let k = 0; k < 3; k++) motion[k]! *= STUCK / speed;
        return motion;
    }

    /** A steep normal on one side of a pebble can point almost horizontally.
     * If the independent ray down meets the very same surface, leave it to the foot. */
    private underfoot(p: Probe, tilt: number): boolean {
        return !!this.foot?.grounded && tilt > 0.001 && Math.abs(p.far + p.top * tilt) < 0.04 &&
            (this.hill && dot(p.out, this.hill.out) > 0.98 ||
            tilt > 0.05 && p.top < 0 && p.far > 0 && p.top + Math.hypot(...p.at) <= this.foot.height + STEP_UP);
    }

    /** Require a run of hits on the same incline at different heights. A
     * pebble, the rounded lip of a ledge or a vertical face cannot supply it. */
    private findHill(row: Probe[], up: Vec3): typeof this.hill {
        const eye = row[0]!.at;
        for (const p of row) {
            const tilt = dot(p.out, up);
            if (p.hidden || tilt <= 0.001 || tilt >= 0.78 || !Number.isFinite(p.top) ||
                Math.abs(p.far + p.top * tilt) > 0.05) continue;
            const at = along(p.at, 1, up, p.top), far = further(eye, at, p.out);
            if (far <= 0 || far > Math.max(0.6, EYE * tilt + 0.1)) continue;
            let count = 0, low = Infinity, high = -Infinity;
            for (const q of row) {
                if (q.hidden || !Number.isFinite(q.top) || dot(q.out, p.out) < 0.9995 || Math.abs(dot(q.out, up) - tilt) > tilt * 0.03 ||
                    Math.abs(further(q.at, at, p.out) + q.top * tilt) > 0.03) continue;
                const rise = further(q.at, at, up) + q.top;
                low = Math.min(low, rise);
                high = Math.max(high, rise);
                if (++count >= 3 && high - low > 0.35) return { at, out: [...p.out] };
            }
            if (p === row[0] && this.from && this.heights) {
                this.grid ??= new Footing(this.from, this.heights);
                if (this.grid.matches(at, p.out)) return { at, out: [...p.out] };
            }
        }
        return null;
    }

    private ramp(eye: Vec3, up: Vec3): typeof this.hill {
        if (!this.hill || !this.foot?.grounded) return null;
        const far = further(eye, this.hill.at, this.hill.out);
        return far > 0 && far < Math.max(0.5, EYE * dot(up, this.hill.out) + 0.1) ? this.hill : null;
    }

    /** Keep a side contact across a few late or incomplete grids. It
     * supplements a row still seeing floor until it sees the wall itself. */
    private sideAt(eye: Vec3, up: Vec3): Footing['edge'] {
        const edge = this.edge;
        return edge && this.foot?.grounded && this.clock - this.edgeTime < 0.2 && dot(this.probes[0]!.out, up) > STEEP &&
            !this.ramp(eye, up) && Math.hypot(...minus(eye, edge.at)) < 1.5 ? edge : null;
    }

    /** Takes a walk round what is in its way: only walls stop it, and they push sideways. Slopes are for the feet. `within`: only for what is so near, seconds. */
    private past(camera: Camera, v: Vec3, speed: number, within: number, rounds: number): void {
        const { eye } = camera, t = travel(camera), limits: { out: Vec3; need: number }[] = [];
        const limit = (out: Vec3, need: number): void => { limits.push({ out, need: Math.min(need, speed, PUSH) }); };
        const edge = this.sideAt(eye, t.up);
        if (edge) {
            const room = further(eye, edge.at, edge.out) - SHOULDERS;
            limit(edge.out, -Math.max(0, room) / Math.max(0.1, this.beat));
        }
        // What he leans on already, too: it is on no way.
        for (const p of this.leans) {
            const off = minus(p.at, eye), tilt = dot(p.out, t.up), flat = along(p.out, 1, t.up, -tilt), size = Math.hypot(...flat);
            if (Math.hypot(...off) < BESIDE && tilt < STEEP && size > 0.3 && !this.underfoot(p, tilt)) limit(along(flat, 1 / size, flat, 0), (SHOULDERS - p.far + dot(p.out, off)) / 0.15 / size);
        }
        // The answers before the last are heard, too: about half of them are about the walker's own way, and along a cliff that never meets it. But only of what lies on the way there is now.
        for (const points of this.answered ? [this.probes, ...this.before] : []) for (let i = 0; i < points.length; i++) {
            const p = points[i]!, off = minus(p.at, eye), seconds = dot(off, v) / (speed * speed);
            if (p.far === 0 || seconds <= 0 || seconds > 0.4 || (within > 0 && seconds > within)) continue;
            if (points !== this.probes && Math.hypot(...along(off, 1, v, -seconds)) > 1 + 0.5 * seconds * speed) continue;
            const tilt = dot(p.out, t.up), flat = along(p.out, 1, t.up, -tilt), size = Math.hypot(...flat);
            // Brake before the next answer is due. Limit only the component closing
            // on the face, even when a long frame would pass it in one go.
            const time = Math.max(seconds, this.beat, Math.min(0.12, this.late + this.beat));
            if (dot(p.out, v) < 0 && tilt < STEEP && size > 0.3 && !this.underfoot(p, tilt)) {
                limit(along(flat, 1 / size, flat, 0), (SHOULDERS - p.far + dot(p.out, off)) / time / size);
            }
            // The eye can pass over a ledge too high for a boot. Detect the break
            // in the floor and use the normal just before the lip to slide along it.
            const before = points[i - 1];
            if (before && this.foot?.grounded && p.far > 0 && p.top < 0 && !p.hidden) {
                const top = Math.hypot(...p.at) + p.top;
                const continuous = this.underfoot(p, tilt) && dot(before.out, p.out) > 0.99 &&
                    Math.abs(dot(minus(p.at, before.at), p.out) + tilt * (p.top - before.top)) < 0.04;
                if (!continuous && top > this.foot.height + STEP_UP + 0.001 && top - Math.hypot(...before.at) - before.top > STEP_UP) {
                    const edge = along(before.out, 1, t.up, -dot(before.out, t.up)), length = Math.hypot(...edge);
                    if (length > 0.005 && dot(edge, v) < 0) {
                        const out = times(edge, 1 / length);
                        limit(out, Math.min(0, (SHOULDERS + dot(out, off)) / time));
                    }
                }
            }
            // What lies behind the first rock on the way is no matter. Its way out may even be the far side.
            if (p.far < 0) break;
        }
        const asked = [...v] as Vec3;
        for (let i = 0; i < rounds; i++) for (const { out, need } of limits) press(v, out, need);
        // No key leads back. Between two blocks each of them did, and who ran with Shift was thrown out of a cleft at 13 m/s: then it is the way nearest to what is asked. `stand` leads him out of rock,
        // slowly. What he still has of the way before he turned round is no matter here.
        const least = Math.min(0, dot(asked, this.wants));
        if (dot(v, this.wants) >= least) return;
        const open = nearest(asked, [{ out: this.wants, least }, ...limits.map(({ out, need }) => ({ out, least: Math.min(need, 0) }))], t.up);
        for (let k = 0; k < 3; k++) v[k] = open ? open[k]! : 0;
    }

    /** A wall or a ledge within 3 m, by the last answers. In the open nothing but the ground below has a say in how somebody walks. */
    private beside({ eye }: Camera, { up }: Travel): boolean {
        return this.answered && [this.probes, this.older].some((points) => points.some((p) => p.far !== 0 && p.far < 3 && dot(p.out, up) < WALL && Math.hypot(...minus(p.at, eye)) < 3));
    }

    /** The roof ray sees only the column it started in. At the lip of a low arch the
     * nearest rock to a crouching eye can still be the floor. In a new column, use the
     * open balls round the probes, keeping only the intervals joined to the eye. */
    private room(place: Vec3, up: Vec3, walking = false): { low: number; high: number } | null {
        let low = Infinity, high = -Infinity, cap = Infinity;
        const own = this.probes[0]!, wall = walking && Math.abs(dot(own.out, up)) < STEEP;
        const across = wall ? own.far - dot(own.out, minus(own.at, place)) : 0;
        for (const points of walking ? [this.probes, this.older, this.overhead] : [this.probes, this.older]) for (const p of points) {
            if (p.hidden || p.far <= MARGIN) continue;
            const x = p.at[0] - place[0], y = p.at[1] - place[1], z = p.at[2] - place[2];
            const rise = x * up[0] + y * up[1] + z * up[2];
            const side = x * x + y * y + z * z - rise * rise;
            // A normal pointing down close to this column measures the underside
            // more precisely than the last marching step of the upward ray.
            if (walking && side < 0.1 ** 2 && rise > -0.5 && dot(p.out, up) < -0.95) {
                cap = Math.min(cap, rise + p.far - LEAST);
            }
            // At a bend the nearest field gradient can become small and
            // overstate the available space. A distant sample cannot vouch
            // for an entire corner. Keep the short reach at the eye and
            // require corroboration from the downward ray for a longer one.
            const tilt = dot(p.out, up);
            const floor = tilt > 0.35 && p.top < 0 && Math.abs(p.far + p.top * tilt) < 0.04;
            // A downward ray confirms the floor only in its own column.
            // A high probe along the old heading can see metres down to
            // flat ground right beside a boulder the new heading enters.
            if (walking && floor && side > STEP ** 2) continue;
            const radius = floor ? p.far - MARGIN : Math.min(p.far - MARGIN, Math.max(0.1, 0.4 * p.far - MARGIN));
            let reach = Math.min(2, radius) ** 2 - side;
            // Sliding along a flat face puts the lower readings behind us and the
            // upper ones ahead. Join them only while they describe the same plane.
            if (wall && side < 0.6 ** 2 && dot(own.out, p.out) > 0.99) {
                const far = p.far - (p.out[0] * x + p.out[1] * y + p.out[2] * z);
                if (Math.abs(far - across) < 0.04 && Math.abs(far - p.far) < 0.04 && far + rise * tilt >= LEAST) {
                    reach = Math.max(reach, (Math.min(2, p.far, far + rise * tilt) - MARGIN) ** 2);
                }
            }
            if (reach < 0) continue;
            const half = Math.sqrt(reach);
            if (rise - half > Math.max(0, high) || rise + half < Math.min(0, low)) continue;
            low = Math.min(low, rise - half);
            high = Math.max(high, rise + half);
        }
        if (high < low) return null;
        return { low, high: Math.min(high, cap) };
    }

    /** An open reading extrapolated from another facet cannot overrule a measured
     * hit. Intersect the whole segment with the margin around each such point.
     * Starting too close still allows motion away from it or along the face. */
    private untilRock(start: Vec3, way: Vec3, up: Vec3): number {
        const length2 = dot(way, way);
        let limit = 1;
        const edge = this.sideAt(start, up);
        if (edge) {
            const closing = -dot(way, edge.out);
            if (closing > 1e-5) limit = Math.min(1, Math.max(0, further(start, edge.at, edge.out) - LEAST) / closing);
        }
        const guard = (at: Vec3, axis: Vec3, offset: number): void => {
            const x = at[0] - start[0] + offset * axis[0], y = at[1] - start[1] + offset * axis[1], z = at[2] - start[2] + offset * axis[2];
            const on = x * way[0] + y * way[1] + z * way[2];
            if (on <= 0) return;
            const gap = x * x + y * y + z * z - MARGIN ** 2;
            const t = Math.min(limit, on / length2);
            if (gap >= t * (2 * on - t * length2)) return;
            limit = Math.max(0, (on - Math.sqrt(Math.max(0, on * on - length2 * gap))) / length2);
        };
        for (const points of [this.probes, this.older, this.overhead]) for (const p of points) {
            const top = p.far < 0 ? 0 : p.top;
            if (top <= 0) guard(p.at, up, top);
            // A downward ray can miss the face beside it and land on the valley floor.
            // Guard the nearby face too, but leave a flight along it or away from it free.
            if (this.flying && p.far > 0 && p.far < LEAST && dot(p.out, up) < STEEP && dot(way, p.out) < -1e-5) {
                guard(p.at, p.out, -p.far);
            }
        }
        return limit;
    }

    /** A fast fall can cover a long distance in clean air. Advance through
     * the part inside a measured open sphere, using the same conservative
     * fraction of a distant reading as flight. */
    private openAir(place: Vec3, course: Vec3, up: Vec3): number {
        let free = airLeft(place, this.peak);
        for (const points of [this.probes, this.older]) for (const p of points) {
            if (p.hidden || !(p.far > LEAST && p.far < 1e8)) continue;
            // On level ground the independent ray down can confirm the whole
            // reading. At flight speed these spheres overlap even where the
            // short intervals used for walking would leave gaps.
            const flat = dot(p.out, up) > 0.9995 && Math.abs(p.top + p.far) < 0.03;
            const radius = (flat ? Math.min(p.far, -p.top) : p.far * 0.4) - LEAST;
            if (radius <= 0 || 2 * radius <= free) continue;
            const x = p.at[0] - place[0], y = p.at[1] - place[1], z = p.at[2] - place[2];
            const left = radius * radius - x * x - y * y - z * z;
            if (left < 0) continue;
            const on = x * course[0] + y * course[1] + z * course[2];
            free = Math.max(free, on + Math.sqrt(on * on + left));
        }
        return free;
    }

    /** Flight already steers along a single face. Check for another face
     * near the segment, not just at its ends. A line along an open slope or
     * a smooth wall can go much farther than the spacing of the probes. */
    private corner(start: Vec3, way: Vec3, up: Vec3): boolean {
        const length2 = dot(way, way);
        let wall: Vec3 | null = null;
        for (const points of [this.probes, this.older]) for (const p of points) {
            if (!p.far || p.hidden || p.far > 3 || dot(p.out, up) > STEEP) continue;
            const x = p.at[0] - start[0], y = p.at[1] - start[1], z = p.at[2] - start[2];
            const on = x * way[0] + y * way[1] + z * way[2], t = Math.max(0, Math.min(1, on / length2));
            if (x * x + y * y + z * z - t * (2 * on - t * length2) > 3 ** 2) continue;
            if (dot(p.out, up) < -WALL || wall && dot(p.out, wall) < 0.99) return true;
            wall = p.out;
        }
        return false;
    }

    /** Sweep what the eye actually did, after steering, stance, stepping up and
     * any pushes away from rock. A clear end can lie beyond a corner. */
    private crossing(camera: Camera, start: Vec3, aimed: Vec3): void {
        const way = minus(camera.eye, start), distance = Math.hypot(...way);
        if (distance < 1e-6) return;
        const { up, walking, coasting } = camera, pieces = Math.ceil(distance / 0.06);
        const course = !walking || coasting ? times(way, 1 / distance) : null;
        if (course) {
            const nearest = Math.max(0, Math.min(1, -dot(start, way) / (distance * distance)));
            if (Math.hypot(...along(start, 1, way, nearest)) > this.peak && airLeft(start, this.peak) > distance) return;
        }
        const limit = this.untilRock(start, way, up);
        const roof = this.roof({ r: Math.hypot(...start) });
        if (!walking && limit === 1 && this.switched === null && !this.within && roof > 3 &&
            camera.eye.every((v, k) => v === aimed[k]) && !this.corner(start, way, up)) return;
        for (let i = 1, checks = 0; i <= pieces; i++, checks++) {
            // Never spread the close checks farther apart to cover an orbital
            // step. Stop at the last verified position if the readings run out.
            const exhausted = !!course && checks >= 128;
            if (course && !exhausted && !this.within) {
                const free = this.openAir(along(start, 1, way, (i - 1) / pieces), course, up);
                const skip = Math.min(pieces, Math.floor(limit * pieces), i - 1 + Math.floor(free * pieces / distance));
                if (skip >= i) { i = skip; continue; }
            }
            const part = Math.min(i / pieces, limit), place = along(start, 1, way, part);
            const room = !exhausted && !this.within && this.room(place, up, walking);
            // After a sharp turn the old path can all be clear floor beside a
            // wall. Only trust measured space here, or an escape from contact.
            let open = this.within ? !exhausted && this.vouched(place) : !!room && room.high >= 0;
            const before = !open || part === 0 ? this.rock(start) : null;
            if (!exhausted && before && before.far < LEAST && dot(before.out, way) > 0) {
                const near = this.rock(place);
                open ||= this.within ? this.leaves(place, before.far) : !!near && near.far > before.far && dot(near.out, way) > 0;
            }
            if (open && part === i / pieces) continue;
            let share = open ? part : (i - 1) / pieces;
            // At a roof only a few centimetres of room may be visible.
            // Keep the safe part of the first step so we can crouch or
            // back out while the next row of measurements is on its way.
            if (!open && !exhausted && !share && roof < EYE) {
                let end = part;
                for (let j = 0; j < 4; j++) {
                    const mid = (share + end) / 2;
                    const space = this.room(along(start, 1, way, mid), up, walking);
                    if (space && space.high >= 0) share = mid;
                    else end = mid;
                }
            }
            camera.eye = along(start, 1, way, share);
            if (walking || exhausted) for (let k = 0; k < 3; k++) camera.motion[k]! *= share;
            else this.glance(camera, along(way, 1 - share, way, 0));
            // The diagonal step can close on rising ground even as a lift alone
            // would leave it. Keep that outward part before trying forwards again.
            if (walking && !share && before?.floor && dot(before.out, up) > 0) {
                const lift = Math.min(dot(way, up), 0.05, roof - LEAST);
                if (lift > 0 && before.far < LEAST && this.untilRock(start, times(up, lift), up) === 1) camera.eye = along(start, 1, up, lift);
            }
            // Render and steer the next frame from the accepted position.
            const r = Math.hypot(...camera.eye);
            if (walking) this.foot?.constrain(r, coasting);
            if (Number.isFinite(this.below)) this.clearance = r - this.below;
            this.nearest = this.rock(camera.eye)?.far ?? this.nearest;
            break;
        }
    }

    /**
     * Whether a place close to rock is open for certain. Between two walls a reading says up to 2.5 times what they are away (feet.wgsl), so one alone counts for a third of it. Two on either side of the place that tell of the same
     * face count for what lies between them.
     */
    private vouched(place: Vec3): boolean {
        const close: { p: Probe; to: Vec3; far: number; away: number }[] = [];
        for (const points of [this.probes, this.older]) for (const p of points) {
            if (p.hidden || p.far <= 0) continue;
            const to = minus(place, p.at), away = Math.hypot(...to);
            if (p.far / 3 - away > VOUCHES) return true;
            if (away < BESIDE && p.far + dot(p.out, to) > SKIN + VOUCHES) close.push({ p, to, far: p.far, away });
        }
        return close.some((a, i) => close.some((b, j) => j > i && dot(a.p.out, b.p.out) > 0.97 && dot(a.to, b.to) < -0.7 * a.away * b.away));
    }

    /** Whether a place is further from the rock than `from` metres, by a reading taken right beside it: a hand's breadth further on the way out of one wall may lead into the one across. */
    private leaves(place: Vec3, from: number): boolean {
        let least = 0.15, far = -Infinity;
        for (const points of [this.probes, this.older]) for (const p of points) {
            const to = minus(place, p.at), away = Math.hypot(...to);
            if (p.far !== 0 && away < least) { least = away; far = p.far + dot(p.out, to); }
        }
        return far > from;
    }

    /**
     * What rock leaves of a step in flight, which `crossing` has cut short: it goes on along that rock, as far as is known to be open, and a little away from where it is too close. Taken back as a whole, with
     * the part along the wall and the push away from it, it was the same step again in the next picture, and an eye that had touched the rim of a hole hung there for as long as the key was held.
     */
    private glance(camera: Camera, left: Vec3): void {
        const faces: Vec3[] = [], whole = left;
        let motion = camera.motion, done = 0;
        for (let turn = 0; turn < 3; turn++) {
            const here = this.rock(camera.eye);
            if (!here || faces.some((out) => dot(out, here.out) > 0.99)) break;
            faces.push(here.out);
            // First away from it, and by itself: that close every point of the rock ahead is in the way of the rest.
            if (here.far < LEAST) this.reach(camera, times(here.out, Math.min(0.1, PUSH * this.beat, (LEAST - here.far) * (1 - Math.exp(-this.beat * 12)))), here.far);
            left = this.onwards(off(left, faces), whole);
            motion = off(motion, faces);
            const share = this.reach(camera, left);
            done += share * Math.hypot(...left);
            left = times(left, 1 - share);
            if (share === 1) break;
        }
        motion = this.onwards(motion, camera.motion);
        const share = done / Math.max(1e-6, done + Math.hypot(...left));
        for (let k = 0; k < 3; k++) camera.motion[k] = motion[k]! * share;
    }

    /** Moves the eye as far along a step as is known to be open, and says how large a share of it that was. `from`: metres to the rock that it leads away from; there it is enough that it does. */
    private reach(camera: Camera, step: Vec3, from = Infinity): number {
        const start = camera.eye, long = Math.hypot(...step), pieces = Math.ceil(long / 0.04);
        if (long < 1e-6) return 1;
        const limit = this.untilRock(start, step, camera.up);
        let share = 0;
        for (let i = 1; i <= pieces && i <= 32 && i / pieces <= limit; i++) {
            const place = along(start, 1, step, i / pieces);
            if (!this.vouched(place) && !this.leaves(place, from)) break;
            share = i / pieces;
        }
        camera.eye = along(start, 1, step, share);
        return share;
    }

    /** Anticipate the highest nearby patch the crouched eye must clear. A point
     * on the ground constrains a sphere, never an infinite sloping plane. */
    private overStones(place: Vec3, up: Vec3, floor: number, run?: Travel): number {
        let height = -Infinity;
        const reach = run ? Math.min(2.5, (run.level - 3) * 0.18) : 0;
        for (const points of [this.probes, this.older, this.overhead]) for (const p of points) {
            if (p.hidden || !Number.isFinite(p.top) || p.top > 0 || p.far <= 0) continue;
            const x = p.at[0] - place[0], y = p.at[1] - place[1], z = p.at[2] - place[2];
            const rise = x * up[0] + y * up[1] + z * up[2];
            let side = x * x + y * y + z * z - rise * rise;
            let top = dot(p.at, up) + p.top;
            if (run && reach > 0) {
                // At speed start easing up over a stone before it reaches the
                // boot. Discount the grade we already follow along the route.
                const on = x * run.course[0] + y * run.course[1] + z * run.course[2];
                const lead = Math.max(0, Math.min(reach, on));
                side -= lead * (2 * on - lead);
                top -= lead * (this.foot?.slope ?? 0);
            }
            if (side > KNEELING ** 2) continue;
            if (top <= floor + STEP_UP) height = Math.max(height, top + Math.sqrt(KNEELING ** 2 - side));
        }
        return height - KNEELING;
    }

    /** Find a small tread in the direction of travel. Two points on its top
     * distinguish it from a slope or the near edge of an arch. Only the view
     * anticipates the step. The foot must meet solid ground to change levels. */
    private tread(camera: Camera, t: Travel, roof: number): number {
        const foot = this.foot;
        if (!foot?.grounded || !this.answered) return -Infinity;
        const speed = Math.hypot(...this.wants);
        if (speed < 0.01) return -Infinity;
        const reach = Math.min(2, 0.5 + 0.14 * Math.max(0.6 * speed, t.level));
        for (let i = 1; i < ALONG - 1; i++) {
            const p = this.probes[i]!, next = this.probes[i + 1]!;
            if (p.hidden || !Number.isFinite(p.top)) break;
            const top = p.top + Math.hypot(...p.at), rise = top - foot.height;
            if (rise < 0.12) continue;
            if (rise > STEP_UP + 0.001 || top + LEAST > roof) break;
            const off = minus(p.at, camera.eye), on = dot(off, this.wants) / speed;
            if (on < 0 || on > reach || dot(off, off) - on * on - dot(off, t.up) ** 2 > 0.25 ** 2) continue;
            const last = this.probes[i - 1]!;
            if (top - last.top - Math.hypot(...last.at) < 0.1) continue;
            if (!next.hidden && Math.abs(next.top + Math.hypot(...next.at) - top) < 0.06) return top;
        }
        return -Infinity;
    }

    /** Sweep the level step already allowed by past and halt. Only the feet have vertical momentum.
     * Try each piece of the way in order so a long frame cannot skip a strip of higher rock. */
    private walk(camera: Camera, t: Travel, seconds: number, placing: boolean, near: { far: number; out: Vec3 } | null): void {
        const { up, r, course } = t, { eye, motion } = camera;
        const start = this.start ?? eye;
        const way = minus(eye, start), distance = Math.hypot(...way);
        // High above the terrain the boot cannot reach the ground this frame.
        // Keep the integration independent of orbital travel distance.
        const aloft = camera.coasting && airLeft(start, this.peak) - distance + Math.min(0, this.foot?.speed ?? camera.entryRise) * seconds > 10;
        const pieces = aloft ? 1 : Math.min(64, Math.max(1, Math.ceil(seconds * 120), Math.ceil(distance / 0.12)));
        const dt = seconds / pieces, move = times(way, 1 / pieces);
        const kneel = !camera.coasting && camera.does('down'), held = camera.does('up');
        const tilt = near ? dot(near.out, up) : 0;
        // Measure the margin perpendicular to a leaning face, even when the ray is vertical.
        const overhead = near && tilt < -0.05 && near.far > 0 ? Math.max(0, near.far - LEAST) / -tilt : Infinity;
        const roof = Math.min(FURTHEST, r + Math.min(this.roof(t) - LEAST, overhead));
        const tight = !placing && this.answered && (this.switched !== null || this.foot && (kneel || r - this.foot.height < EYE - 0.02
            || this.probes[0]!.far < 0.75 || this.beside(camera, t)));
        if (!this.grid && this.from && this.heights) this.grid = new Footing(this.from, this.heights);
        const rampFace = this.ramp(start, up);
        const floor = this.foot?.height ?? -Infinity;
        const low = kneel || r - floor < KNEELING + STEP_UP;
        const stones = low ? this.overStones(eye, up, floor) : -Infinity;
        const ahead = kneel && this.foot?.grounded && t.level > 3 ? this.overStones(eye, up, floor, t) : -Infinity;
        const tread = kneel ? Math.max(this.tread(camera, t, roof), stones, ahead) : -Infinity;
        let last = start, ceiling = roof, bottom = -Infinity, stopped = false;
        for (let i = 1; i <= pieces; i++) {
            const place = stopped ? last : along(start, 1, move, i);
            let support = aloft ? null : this.grid?.atFoot(place, move) ?? null;
            if (!aloft && !support && this.answered && this.clock - this.heard + this.late < 0.3) {
                support = underWay(this.probes, place, up, course);
                if (!support && camera.coasting && this.clearance < 5 + seconds * Math.abs(this.foot?.speed ?? camera.entryRise)) {
                    const floor = this.between(this.probes, place, up);
                    if (Number.isFinite(floor)) support = { floor, rest: floor, climb: 0 };
                }
            }
            if (!this.foot || (placing && support && i === 1)) {
                if (!support && (placing || !this.known)) break;
                this.foot ??= new Foot();
                this.foot.start(r, support?.floor ?? -Infinity, placing || !this.known, camera.entryRise);
                camera.entryRise = 0;
                this.known = true;
            }
            // On a very steep incline the feet touch it slightly ahead of
            // the eye. Keep the eye a shoulder's breadth out from the rock.
            if (rampFace && this.foot.grounded) {
                const tilt = dot(rampFace.out, up), far = further(place, rampFace.at, rampFace.out);
                const climb = -dot(move, rampFace.out) / tilt;
                const contact = r + (Math.max(0, SHOULDERS - EYE * tilt) - far) / tilt;
                if (far <= Math.max(SHOULDERS + 0.06, EYE * tilt + 0.06) &&
                    contact > this.foot.height - 0.16 && Math.abs(climb) < STEP_UP) {
                    const floor = Math.min(this.foot.height + Math.max(0, climb) + 0.03, contact);
                    if (!support || floor >= support.floor - 0.02) support = { floor, rest: floor, climb };
                }
            }
            const foot = this.foot, ground = support?.floor ?? NaN;
            // A delayed grid can replace a hollow during the fall. If the ray
            // from this very column independently confirms new ground above
            // the boot, restore contact at the current eye height. Without it
            // gravity ran forever against the old floor and Space never worked.
            if (i === 1 && distance < 0.001 && foot.speed <= 0 && ground > foot.height + (foot.grounded ? STEP_UP : 0.02) && ground + LEAST <= r) {
                const own = this.probes[0]!, off = minus(own.at, start);
                if (own.far > 0 && own.top < 0 && dot(off, off) - dot(up, off) ** 2 < 0.05 ** 2 &&
                    Math.abs(dot(own.at, up) + own.top - ground) < 0.05) {
                    foot.start(r, ground, false, 0);
                }
            }
            // A newly arrived grid can put a high block under a boot that was already there.
            // Stop entry into it, but let the walker back out of that same block.
            let blocked = false;
            if (ground > foot.height + (foot.grounded ? STEP_UP : 0.02)) {
                const previous = this.grid?.atFoot(last, move);
                const back = this.grid?.atFoot(along(last, 1, course, -0.3), move);
                // Allow a landing on a rising ramp when both points agree with
                // its grade. A discrete ledge still needs the usual clearance.
                const ramp = !foot.grounded && previous && support && support.climb > 0 &&
                    previous.floor <= foot.height + 0.02 && Math.abs(ground - previous.floor - support.climb) < 0.02;
                blocked = !ramp && (!previous || previous.floor < ground - 0.01 || !!back && back.floor < ground - STEP_UP);
                // A late patch can arrive above a falling boot. Land on it if it
                // already supported the previous position, or the fall can go on
                // indefinitely beneath the very surface that should have ended it.
                if (blocked || (!ramp && foot.speed > 0) || ground > foot.height + STEP_UP || ground + LEAST > r) support = null;
            }
            // A crouch follows the ground. Test the next column at the height we
            // would reach there without changing stance, including a continuous climb.
            const climb = foot.grounded && support ? support.climb * i : 0;
            const room = tight ? this.room(climb ? along(place, 1, up, climb) : place, up, true) : null;
            if (support && roof < support.floor + LEAST) blocked = true;
            if (blocked && !stopped && distance > 0) {
                stopped = true;
                for (let k = 0; k < 3; k++) motion[k]! *= (i - 1) / pieces;
                move.fill(0);
                i--;
                continue;
            }
            if (blocked) support = null;
            else if (support && Number.isFinite(ground)) this.below = ground;
            ceiling = roof;
            if (tight) {
                const escaping = kneel && foot.grounded && tread + KNEELING > r && !room;
                ceiling = Math.min(roof, r + climb + (escaping ? 0.06 : Math.max(0, (room?.high ?? 0) - 0.02)));
                bottom = foot.grounded && support ? Math.min(roof, support.clear ?? support.floor + LEAST) :
                    r + climb + Math.min(0, (room?.low ?? 0) + 0.02);
            }
            if (foot.step(dt, support, roof, camera.jump > 0, held, kneel, this.below, ceiling, tread, stopped ? 0 : distance / pieces)) camera.jump = 0;
            camera.jump = Math.max(0, camera.jump - dt);
            last = place;
        }
        if (!this.foot) return;
        if (stopped) for (let k = 0; k < 3; k++) eye[k] = last[k]!;
        if (tight && low) {
            const under = stopped ? this.overStones(last, up, this.foot.height) : stones;
            // Leave some of the crouch clearance in reserve for the unsampled
            // part of a fast step between two answers.
            const reserve = Math.min(KNEELING - LEAST, 0.5 * distance);
            bottom = Math.max(bottom, Math.min(roof, under + LEAST + reserve));
        }
        if (rampFace && this.foot.grounded) {
            const tilt = dot(rampFace.out, up);
            const far = further(last, rampFace.at, rampFace.out);
            bottom = Math.max(bottom, Math.min(roof, r + Math.min(0.08, (LEAST - far) / tilt)));
        }
        const target = Math.max(bottom, Math.min(this.foot.eye, ceiling));
        if (!this.foot.grounded && Math.abs(this.foot.eye - target) > 1e-5) this.foot.constrain(target);
        this.foot.clear(bottom);
        let lift = target - r;
        if (!tight && lift > 0 && this.beside(camera, t) && seconds > 1e-6) {
            lift = dot(wary(this.round(camera), along(up, lift / seconds, up, 0)), up) * seconds;
        }
        for (let k = 0; k < 3; k++) eye[k]! += up[k]! * lift;
        if (Number.isFinite(this.below)) this.clearance = r + lift - this.below;
    }

    /** If the ground formed around a walker, all the rays down can be blind. The old foot
     * would put the eye straight back there on every picture. Leave by the measured normal,
     * including its vertical part, and wait for an answer from the new place before standing. */
    private recover(camera: Camera, up: Vec3): boolean {
        if (this.recovering && !this.answered) {
            if (this.start) camera.eye = this.start;
            camera.stop();
            return true;
        }
        this.recovering = false;
        const p = this.probes[0]!;
        if (!this.answered || p.far >= 0) return false;
        const out = Math.hypot(...p.out) > 0.5 ? unit(p.out) : up;
        if (p.far + dot(minus(camera.eye, p.at), out) >= LEAST) return false;
        const back = this.free && minus(this.free, p.at);
        camera.eye = back && Math.hypot(...back) < 4 && p.far + dot(back, out) >= LEAST
            ? [...this.free!] : along(p.at, 1, out, LEAST + 0.1 - p.far);
        camera.stop();
        this.forget();
        this.recovering = this.known = true;
        return true;
    }

    /** After the motion: sets a walker's eye above the ground, or pushes a flier's out of the rock. */
    private stand(camera: Camera, seconds: number, placing: boolean): void {
        const before: Vec3 = [camera.eye[0], camera.eye[1], camera.eye[2]];
        const t = travel(camera);
        // On arrival the first rays may see only the sea sphere. Keep a fifth of the gap per
        // answer until the ground is near. If finer rock has overtaken the eye, the rays
        // down are blind. Rise by the depth of the point instead and ask again in air.
        // Both moves start at the question, so a late answer never moves us twice.
        if (placing && this.from?.way && this.heights) {
            const drop = -this.heights[12]!, far = this.probes[0]!.far;
            if (far < 0 || (drop > 2 * EYE && drop < 1e8)) {
                const origin = this.from.way.r;
                const target = far < 0 ? Math.max(t.r, origin - far + EYE) : Math.min(t.r, origin - drop + Math.max(EYE, 0.2 * drop));
                camera.eye = times(t.up, target);
                this.foot = null;
                this.hill = null;
                this.below = NaN;
                this.clearance = Infinity;
                this.nearest = Math.max(0, far + target - origin);
                return;
            }
        }
        if (!placing && (camera.walking || this.recovering || this.switched !== null) && this.recover(camera, t.up)) return;
        const here = this.rock(camera.eye);
        // Both, or a flight that brushed a stone five pictures ago would be stopped for it.
        this.lost ||= this.answered && this.probes[0]!.far < 0 && !!here && here.far < 0;
        for (const p of this.leans) p.age += seconds;
        this.stays = this.lost ? this.stays + seconds : 0;
        const free = airLeft(camera.eye, this.peak);
        // In the midst of a great hole all rock is so far that no way out can be told, only that nothing is nearer than so much.
        const own = this.probes[0]!, open = here || !this.answered ? 0 : own.far - Math.hypot(...minus(camera.eye, own.at));
        this.nearest = here ? here.far : Math.max(free, open) > 0 ? Math.max(free, open) : this.nearest;
        const ground = camera.walking ? NaN : this.ground(camera, t);
        if (!Number.isNaN(ground)) this.below = ground;
        if (Number.isNaN(ground) && this.heights?.[12] === THROUGH) { this.below = NaN; this.clearance = OPEN * this.nearest; }
        else if (!Number.isNaN(this.below) && (!Number.isNaN(ground) || (free <= 0 && !camera.walking))) this.clearance = t.r - this.below;
        else if (free > 0) this.clearance = free;
        // Whoever has flown here has seen the ground come, and goes on foot from where he is. Only who is put somewhere anew is set on the ground at once.
        if (camera.walking) this.walk(camera, t, seconds, placing, here);
        else {
            this.foot = null;
            this.hill = null;
            if (!Number.isNaN(ground)) this.known = true;
        }
        // Whoever got into rock goes out of it the nearest way. If that has not helped, he goes back to where he was last in the open: in a cleft each point knows another way out, and none of them leads
        // anywhere. Not at once: that way leads along the wall he came by, at 5 m/s against the key he holds, and for a metre of rock it took three seconds.
        // On foot the nearest way is one aside, for the height is the ground's. But the place he was in last may lie lower: stood up straight in a slit he had room only where he had stooped.
        const flat = (v: Vec3): Vec3 => camera.walking ? along(v, 1, t.up, -dot(v, t.up)) : v, back = this.lost && this.free && (this.stays > STAY || !here) ? minus(this.free, camera.eye) : null, far = back ? Math.hypot(...back) : 0;
        if (back && far > 0.2) {
            const step = Math.min(Math.max(PUSH, here ? -4 * here.far : 4 * far) * seconds, far * (1 - Math.exp(-seconds * 12)));
            for (let k = 0; k < 3; k++) camera.eye[k]! += back[k]! / far * step;
        } else if (here && here.far < LEAST && (!camera.walking || dot(here.out, t.up) < STEEP && !here.floor)) {
            // In a V-crevice two walls lean against the eye from opposite sides within arm's reach: pushing out of one alone drove it straight into the other.
            let combined: Vec3 | null = null;
            if (t.level < 25) for (const p of this.leans) {
                const off = minus(camera.eye, p.at);
                if (Math.hypot(...off) > BESIDE || dot(p.out, here.out) >= 0.72) continue;
                const d = p.far + dot(p.out, off);
                if (d < LEAST + 0.08) {
                    const base = combined ?? along(here.out, Math.max(0.05, LEAST - here.far), [0, 0, 0], 0);
                    combined = along(base, 1, p.out, Math.max(0.05, LEAST + 0.08 - d));
                }
            }
            let out: Vec3;
            if (combined) {
                if (!camera.walking && this.roof(t) > 1.2) combined = along(combined, 1, t.up, 0.35 * Math.hypot(...combined));
                const raw = camera.walking ? flat(combined) : combined;
                out = Math.hypot(...raw) > 1e-4 ? unit(raw) : (camera.walking ? flat(here.out) : here.out);
            } else {
                // Ground that becomes finer may grow round the eye. Then it goes out, quickly and not in one leap: straight up from ground, and only from a wall aside.
                const tilt = dot(here.out, t.up);
                out = camera.walking ? flat(here.out) : tilt > 0.35 ? t.up : here.out;
            }
            if (Math.hypot(...out) >= 0.3) {
                const full = (LEAST - here.far) / Math.max(0.35, dot(out, here.out));
                const push = Math.min(PUSH * seconds, full * (1 - Math.exp(-seconds * (here.far < 0 ? 12 : 4))));
                for (let k = 0; k < 3; k++) camera.eye[k]! += out[k]! * push;
                this.nearest += push;
            }
        }
        if (!camera.eye.every(Number.isFinite)) camera.eye = before;
        if (!placing && this.start && this.answered) this.crossing(camera, this.start, before);
    }

    /** Frees an eye wedged inside a rock crevice or cave pocket. */
    unstick(camera: Camera): number {
        const start: Vec3 = [camera.eye[0], camera.eye[1], camera.eye[2]];
        const t = travel(camera), up = t.up;
        const here = this.rock(camera.eye);
        let p: Vec3 = [...start];
        // First step towards the last known free spot if it lies close by, otherwise push out along all recorded crevice walls.
        if (this.free && Math.hypot(...minus(this.free, p)) < 25 && (this.lost || (here && here.far < LEAST))) {
            p = [...this.free];
        } else {
            let escape: Vec3 = [0, 0, 0];
            if (here && here.far < 1.2) escape = along(escape, 1, here.out, Math.max(0.6, 1.2 - here.far));
            for (const w of this.leans) {
                const d = w.far + dot(w.out, minus(p, w.at));
                if (d < 1.2) escape = along(escape, 1, w.out, Math.max(0.4, 1.2 - d));
            }
            if (Math.hypot(...escape) > 1e-4) p = along(p, 1, unit(escape), Math.min(3.0, Math.hypot(...escape) + 0.8));
        }
        // Ensure at least 2.5 m clearance above the local ground or rock pocket, respecting an intact cave roof unless inside rock.
        const rNow = Math.hypot(...p);
        const roof = this.roof(t);
        const insideRock = this.lost || (here !== null && here.far < 0.05) || !Number.isFinite(this.below);
        const wanted = camera.walking ? EYE + 0.8 : 2.6;
        let lift = Number.isFinite(this.below) ? Math.max(0, this.below + wanted - rNow) : 3.2;
        if (insideRock && lift < 2.2) lift = 2.6;
        if (!insideRock && roof < 1e8) lift = Math.min(lift, Math.max(0, roof - 0.6));
        p = along(p, 1, up, lift);
        camera.eye = p;
        camera.releaseKeys();
        camera.stop();
        this.forget();
        this.known = true;
        return Math.hypot(...minus(p, start));
    }

    /** Where the eye will be in `seconds`, and never in the ground. */
    private soon(t: Travel, seconds: number): Vec3 {
        const there = onward(t, arcOf(t), seconds);
        const rock = this.rock(there);
        const least = Math.min(1, Math.max(LEAST, this.nearest));
        if (rock) return rock.far < least ? along(there, 1, rock.out, least - rock.far) : there;
        const r = Math.hypot(...there);
        let ceiling = this.peak;
        if (worldTree) {
            const local = treeLocal(there);
            if (local[0] > 0 && Math.hypot(local[1],local[2]) < 128000) ceiling = CROWN;
        }
        return r < ceiling && t.r > ceiling ? along(there, ceiling / r, there, 0) : there;
    }
}
