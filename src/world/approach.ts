/**
 * WHY: how a flight comes near the ground. The keys ask for a motion, and here it is bent so that it never goes into rock, and never does anything else to the eye either:
 * nothing pushes it up or aside that nobody asked for. The three ways to be wrong were all felt. A push out along the slope moved an eye sideways that was only to go down;
 * a height kept from the ground because the wheel was set fast threw it up as soon as a key was touched; and braking the whole motion, not its way down, left one hanging over the ground.
 *
 * So ground and ceilings change only how fast the eye rises or sinks, and walls only how fast it goes along the ground. What is known of the ground is a line of points along the way
 * (walker.ts): from each the height of the eye over the ground there. All of it is plain numbers, without a card: src/check/dives.ts flies with it.
 */
import type { Vec3 } from '../camera.ts';
import { nearest, SLACK, type Side } from './slide.ts';
import { along, dot } from '../vectors.ts';

/**
 * A point that was asked: how far the nearest rock is, below zero inside it, and the way out; and how high the ground lies there, metres above the point. NaN where that is not known: deep in rock.
 * `hidden`: on its way a wall stands before it.
 */
export interface Probe { readonly at: Vec3; readonly out: Vec3; far: number; top: number; hidden?: boolean }

/**
 * A wall on the way, by a point of it and the way out of it: level, or square to the wall where that leans out over the eye. `wide`: metres round that point for which it holds; `from`:
 * where the eye was when it asked; `age`: seconds since an answer last spoke of it.
 */
export interface Wall { readonly at: Vec3; readonly out: Vec3; readonly wide: number; readonly from: Vec3; age: number }

/** How far the way was found open, metres from `from` along `course`, until the first wall or the last point that was asked; `rise`: metres up for each of them. */
export interface Sight { readonly from: Vec3; readonly course: Vec3; readonly far: number; readonly rise: number }

/** What is round the eye. */
export interface Round {
    readonly eye: Vec3;
    readonly up: Vec3;
    /** Metres from the eye straight down to the ground. */
    readonly clearance: number;
    /** And straight up to a roof, Infinity under the open sky. */
    readonly roof: number;
    /** The nearest rock on any side, as a plane. */
    readonly near: { far: number; out: Vec3 } | null;
    /** Along the way the eye goes now, the first at the eye. */
    readonly probes: readonly Probe[];
    /** The same points of the few answers before. At 700 m/s the points of one lie up to 15 m apart, and those of the next in between: stones hide there. */
    readonly older: readonly Probe[];
    readonly walls: readonly Wall[];
    /** What the last few answers saw, the newest first. */
    readonly sights: readonly Sight[];
    /** Metres a second it goes along the ground now, or went a moment ago, and the most it may rise. */
    readonly level: number;
    readonly most: number;
    /** Metres a second, how the eye moves now. */
    readonly motion: Vec3;
    /** The key for down is held. */
    readonly down: boolean;
    /** Metres a second that the keys ask for along the ground, and up, 0 where they ask for no rise. */
    readonly wish: Vec3;
    readonly climbs: number;
    /** Seconds more that a fast fall has to brake in than a slow one. */
    readonly gentle: number;
    /** Seconds since what is known now was asked, when the next picture shows: a few pictures, and longer on a slow card. */
    readonly late: number;
    /** Seconds that this picture stands for. */
    readonly beat: number;
    /** On foot: the ground right below is always near, and says nothing of what is beside. */
    readonly afoot: boolean;
}

/** A flier's eye stays this far from all ground, and one that was sent down rests a little higher. */
export const LEAST = 0.25;
const REST = 0.4;
const HARD = [0.14, 0.2] as const;      // with C held it brakes later: these seconds in place of BRAKE, and so large a part of `gentle`
const BRAKE = 0.3;      // seconds: a slow approach is never faster than would reach the rock in this time
const FAST = 400;
const SOON = 0.3;       // seconds ahead from which on a fast flight keeps all of its height over the ground ("kept"). Later, and it brushes the crest it has just come up to
/** A face that leans more than this is a wall, and in level flight or a last-moment halt up to `OVERHANG` before it counts as a ceiling. */
export const WALL = 0.35, OVERHANG_WALL = 0.9;
const ASKED = 0.3;      // seconds for which a wall is kept in mind
const STONE = 5;        // metres: what is no longer than this along the way is a stone, and no slope
const FALL = 2000;      // metres a second, the most by which a way down is quicker for the ground that falls away
const CLIMB = 1.4;      // the steepest a flight is taken up a slope by itself, up for each metre along
/** Turned aside by less than the first of these angles, a flight keeps its speed; by more than the second, it comes to rest where it was going. */
const TURNS = [0.65, 1.12] as const;

export const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const size = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

/**
 * How fast an eye may come towards rock that is still `left` metres away. Slow, the way that is left takes BRAKE seconds. Fast, that would be a blow, from 3000 m/s
 * to nothing in a second: so the time grows with the speed s, by `gentle` * s / (s + FAST), and what is written here is the s that fits.
 */
export function sinking(left: number, gentle: number, brake = BRAKE): number {
    if (left <= 0) return 0;
    const b = brake * FAST - left, a = brake + gentle;
    return (Math.sqrt(b * b + 4 * a * FAST * left) - b) / (2 * a);
}

/** How high a flight stays that goes so fast along the ground: at speed the stones ahead are found late, and finer ground may still be on its way. */
export const kept = (level: number): number => LEAST + Math.min(4, Math.max(0, level - 10) * 0.014);

/**
 * Extra help with long climbs and descents in free flight. Down goes by the ground that is
 * really below (`clear`): by the height over the land at large, a mean over seconds, whoever came over a crest sank as slowly as before it, with the whole mountainside under him.
 */
export const suits = (high: number, clear = high): [up: number, down: number] => [0.6 * high * high / (high + 20), 1.1 * clear * clear / (clear + 20)];

/** How high the ground lies at a point, seen from the eye; NaN in a wall. Deep in a hillside its slope has to say it. */
export function land(p: Probe, high: number, tilt: number): number {
    return Number.isNaN(p.top) ? tilt > WALL ? high - p.far / tilt : NaN : high + p.top;
}

/** A boulder leans out over its foot. If the first rock on the way has a top, the way is over it, and not under. */
export function under(probes: readonly Probe[]): boolean {
    const first = probes.find((p) => p.far < 0);
    return !first || Number.isNaN(first.top);
}

/** A face that leans out by a little is no ceiling: the eye goes up along it and gives way as it comes ("past"). */
export const gives = ({ walls, up }: Round, out: Vec3, tilt: number): boolean => tilt >= -WALL && walls.some((w) => dot(w.out, up) < 0 && dot(w.out, out) > 0.95);

/**
 * Metres that an eye may sink until it is as near to the nearest rock as it may be. Beside a corner, where that is not the ground below, each answer sees another side of it, and says a few centimetres
 * more or less: sinking to the very point from which `stand` pushes it out, an eye went up and down by 2 cm for as long as the key was held. So it stops a little before.
 */
export const sinks = (far: number, lean: number, clearance: number): number => (far - LEAST - (far / lean < clearance - 0.1 ? 0.04 : 0)) / lean;

/** How high the ground lies along a course, by the answers before: metres ahead, and above the eye. `deep`: also by points far down in a hillside, whose slope has to say it. */
export function known({ eye, up, older }: Round, course: Vec3, deep = false): { s: number; ground: number }[] {
    const found = [];
    for (const p of older) {
        if (Number.isNaN(p.top) && !(deep && p.far < 0 && !p.hidden)) continue;
        const off = along(p.at, 1, eye, -1), high = dot(off, up), s = dot(off, course), ground = land(p, high, dot(p.out, up));
        if (s > 0 && !Number.isNaN(ground) && size(along(along(off, 1, course, -s), 1, up, -high)) < 2 + 0.01 * s) found.push({ s, ground });
    }
    return found;
}

/**
 * Metres: ground that is nearer than the first lies under the eye and no longer on its way. It was a fiftieth of a second, and at 700 m/s that is a whole picture: where the eye would be in
 * the next one was known, and left out. And what is on the way is flown over from here on, or from as many metres before it as the second says.
 */
const PASSED = 2, RUN = 5;
export const ahead = (s: number, level: number): boolean => s > Math.min(0.02 * level, PASSED);
export const run = (t: number, level: number): number => Math.max(t, Math.min(0.05, RUN / Math.max(level, 1e-3)));

/** Metres beside a point that was asked, up to which the ground is taken to go on as it does there, and how much higher it may be than that for each of them. */
/** And metres for the ground at the foot of a wall, which says nothing of how it goes on. */
const REACH = 40, NEXT = 4;
export const DOUBT = 0.6;
/** Metres below the eye: no ground that nobody has seen is taken to lie higher. So far no flight keeps from it, and it would be held up by what may not be there. */
const LOW = 13;

/**
 * How high the ground lies at a place where no answer has looked, metres above it: as it goes on from the nearest point that was asked. NaN if none was near. Who turns has only such points
 * until the next answer, and while they counted for nothing he went into the very hillside he had flown along.
 */
export function goesOn(answers: readonly (readonly Probe[])[], place: Vec3, up: Vec3, doubt = DOUBT): number {
    let least = REACH * REACH, ground = NaN, near = least, foot = NaN;
    for (const points of answers) for (const p of points) {
        // Behind a cliff's face the ground is that on top of it: 400 m up, 4 m beside an eye that slid along the foot of it, which then stood still.
        if (p.hidden) continue;
        const x = place[0] - p.at[0], y = place[1] - p.at[1], z = place[2] - p.at[2], high = x * up[0] + y * up[1] + z * up[2], beside = x * x + y * y + z * z - high * high;
        if (beside >= least) continue;
        const tilt = dot(p.out, up), there = land(p, -high, tilt);
        // A point whose nearest rock is a wall says how high the ground lies under it, and not how that goes on; up to the wall it is no worse for that. Left out, the ground 1 m beside it was
        // taken from the top of the cliff 28 m away, and an eye that sank before that was thrown up.
        if (Number.isNaN(there)) continue;
        if (tilt < WALL && beside > Math.min(NEXT, Math.max(0, p.far)) ** 2) { if (doubt > 0 && beside < near) { near = beside; foot = there; } continue; }
        least = beside;
        // Nor is it where the nearest rock is another than the ground under the point: by the corner of a block flat ground was said to lie 7 m deeper than it does, and the key for down led into it.
        const goes = Math.abs(p.far + p.top * tilt) > 0.2 * Math.abs(p.far) + 0.1 ? 0 : -(p.out[0] * x + p.out[1] * y + p.out[2] * z - tilt * high) / tilt;
        // One block's steep side is not the lie of the land: 30 m beside it a flight that turned off was carried on up for five pictures, 9 m, with the key for down held. Nor down: 13 m beside another
        // the ground was said to lie 15 m deeper.
        const aside = Math.sqrt(beside);
        ground = tilt < WALL ? there : there + (doubt > 0 ? goes : Math.max(-DOUBT * aside, Math.min(goes, 2 + DOUBT * aside)));
    }
    return Number.isNaN(ground) ? foot + doubt * Math.sqrt(near) : ground + doubt * Math.sqrt(least);
}

/**
 * The same for those moments of the next fifth of a second for which no point is known: metres ahead, and above the eye. With `lifts` 0 what may stand there only
 * keeps an eye from sinking to less than `rest` metres over it, and lifts nobody: who set off over level ground in a level flight went up 7 m for it, into the ledge above him.
 */
export function gaps(round: Round, course: Vec3, level: number, points: readonly { t: number }[], rest = LEAST, lifts = DOUBT): { s: number; ground: number }[] {
    const found = [];
    if (level > 0.1) for (const t of [0.03, 0.06, 0.1, 0.15, 0.2]) {
        if (points.some((p) => Math.abs(p.t - t) < 0.026)) continue;
        const s = t * level, place = along(round.eye, 1, course, s);
        // What lies behind a wall is no matter: who set off at one over level ground was thrown up into the ledge over it, for ground that was thought to rise there.
        if (round.walls.some((w) => dot(along(place, 1, w.at, -1), w.out) < 0)) break;
        const all = [round.probes, round.older], ground = goesOn(all, place, round.up), plain = goesOn(all, place, round.up, lifts);
        if (!Number.isNaN(ground)) found.push({ s, ground: Math.max(Number.isNaN(plain) ? -Infinity : plain, Math.min(ground, -rest)) });
        // Nobody has looked there. By what lies under the eye it is not said to rise, but nobody sinks towards it from high up either as if it were known.
        else if (DOUBT * s - round.clearance < -LOW) found.push({ s, ground: DOUBT * s - round.clearance });
    }
    return found;
}

/**
 * How fast the ground falls away along the way, metres a second, for points so many metres below the eye (`left`) in `t` seconds: as fast as it does by every one of them. With C held
 * the eye goes down that much faster. Without it a flight at 200 m/s down a mountainside hung 43 m over it, and at 500 m/s 130 m, for it sank only as fast as over level ground, and
 * the key seemed dead. A flight that only looks down keeps to the old way: it is not to dip into every hollow. One point close ahead is not enough to go by: half a metre there is a fall of
 * 100 m/s.
 */
export function falls(points: readonly { left: number; t: number }[], clear: number): number {
    if (!(clear > 0) || !points.some(({ t }) => t > 0.05 && t < 0.2)) return 0;
    let least = Infinity;
    for (const { left, t } of points) if (t > 0.02) least = Math.min(least, (left - clear) / t);
    return Math.max(0, Math.min(least, FALL));
}

/**
 * Metres round a place that are known to be open: rock that is so far from a point that was asked is no nearer to any other place than that, less the way between them. Between two points close
 * to each other that say the same of the face beside them it goes on as they say: whoever rose along a smooth cliff at arm's length was held as if every hand's breadth of it could hide a ledge.
 * And where all the points round a place tell of one even face it is taken for one: over broken ground along the foot of a cliff the eye rises and sinks, no two points lay on either side of it,
 * and a flight at 40 m/s went on and stood still by turns.
 */
const SAME = 0.8, ROUND = 3, EVEN = 0.1, DEEP = 2;      // metres: from a point of two, from one of many, and what those may differ by
export function sure({ probes, older }: Round, place: Vec3): number {
    let most = -Infinity;
    const close: { p: Probe; x: number; y: number; z: number; off: number }[] = [];
    for (const points of [probes, older]) for (const p of points) {
        const x = place[0] - p.at[0], y = place[1] - p.at[1], z = place[2] - p.at[2], off = Math.sqrt(x * x + y * y + z * z);
        most = Math.max(most, p.far - off);
        if (off < ROUND && p.far > -DEEP) close.push({ p, x, y, z, off });
    }
    if (close.length < 2 || most >= SKIN) return most;
    const by = ({ p, x, y, z }: (typeof close)[number]): number => p.far + p.out[0] * x + p.out[1] * y + p.out[2] * z;
    const first = close.reduce((a, b) => (b.off < a.off ? b : a)), all = close.every((c) => dot(c.p.out, first.p.out) >= 0.95) ? close.map(by) : [], least = Math.min(...all);
    if (all.length > 2 && Math.max(...all) - least < EVEN) return Math.max(most, least);
    let other = null as (typeof close)[number] | null;
    if (!(first.p.far > 0)) return most;
    for (const c of close) if (c.p.far > 0 && c.off < SAME && c.x * first.x + c.y * first.y + c.z * first.z < 0 && (!other || c.off < other.off)) other = c;
    if (!other || dot(first.p.out, other.p.out) < 0.95) return most;
    return Math.max(most, Math.min(by(first), by(other)));
}

/**
 * Whether a place is known to lie well away from any rock. Where rock stands on two sides a point that was asked says up to 2.5 times what it is away (feet.wgsl), so only the points that are near for
 * their own distance count.
 */
const open = ({ probes, older }: Round, place: Vec3): boolean => [probes, older].some((points) => points.some((p) => p.far > 2.5 && size(along(p.at, 1, place, -1)) + 1 < 0.4 * p.far));

/**
 * The last of all, close to a rock face: no picture ends, nor passes on its way, where nobody knows that it is open. A face is no plane. Who slides along one, or rises before it, is told how far it stands beside him, and the next
 * block of it stands out by half a metre: he was in it for as long as he slid. Only for steps that are short enough for the points to lie close: faster than that, walls and ground have the say.
 * `stride`: metres, how long they may be.
 */
const SKIN = 0.12, STRIDE = 1.5, CREEP = 1.5, AFOOT = 0.4;       // AFOOT: metres a second, as CREEP is for a flight; who leans on a cleft with W held is not to be pressed into it. STRIDE: metres in a sixtieth of a second at the least, for the points lie as far apart as the eye is fast and not as its pictures are
export function wary(round: Round, motion: Vec3, stride = STRIDE): Vec3 {
    const { near, walls, up, eye, beat } = round, speed = size(motion);
    if (!near || near.far > 3 || speed * Math.max(beat, 1 / 60) > stride || speed < CREEP || (walls.length === 0 && !round.afoot && Math.abs(dot(near.out, up)) > WALL)) return motion;
    const many = Math.max(1, Math.ceil(speed * beat / STRIDE));
    const free = (share: number): boolean => { for (let i = 1; i <= many; i++) if (sure(round, along(eye, 1, motion, share * beat * i / many)) < SKIN) return false; return true; };
    if (free(1)) return motion;
    let low = 0, high = 1;
    for (let i = 0; i < 5; i++) { const s = (low + high) / 2; if (free(s)) low = s; else high = s; }
    const share = Math.max(low, Math.min(1, (round.afoot ? AFOOT : CREEP) / speed));
    return along(motion, share, motion, 0);
}

/** What the points ahead say for a flight along `course`, `level` metres a second: it has to rise at least so fast, and may rise no faster. */
function between(round: Round, course: Vec3, level: number, older: ReturnType<typeof known>): { least: number; most: number; falling: number } {
    const { eye, up, probes, near, gentle } = round, soft = round.down ? smooth(700, 1100, round.level) : 1, keep = kept(round.level) - LEAST + (round.down ? 8 * soft : 0), slope = near ? dot(near.out, up) : 0;
    // Late towards the ground below, and softly over what stands ahead. At the highest speeds that is known too late, and the eye stays some metres higher.
    const brake = HARD[0] + (BRAKE - HARD[0]) * soft, more = gentle * (HARD[1] + (1 - HARD[1]) * soft);
    const down = (left: number): number => sinking(left, more, brake);
    // The ground right below only ever takes a part of the way down away.
    let clear = round.clearance - Math.max(REST, LEAST + keep), most = Math.min(round.most, sinking(Math.max(0, round.roof - LEAST), gentle));
    if (near && near.far < 30 && slope > 0.05) clear = Math.min(clear, sinks(near.far, slope, round.clearance));
    let least = -Infinity;
    const beneath = under(probes), points: { left: number; t: number }[] = [];
    const over = (s: number, ground: number): void => {
        const t = s / Math.max(level, 1e-3);
        if (!(s > 0 && t > 0.02 && t < 1.2)) return;
        // The higher it must be the later: so a flight that begins on the ground is not lifted off it with a jerk.
        const left = -ground - LEAST - keep * Math.min(1, t / SOON);
        points.push({ left, t });
        if (left <= Math.max(0, clear) || !Number.isFinite(clear)) least = Math.max(least, left > 0 ? -sinking(left, gentle) : -left / Math.max(t, 0.08));
    };
    let end = Infinity;
    for (const p of probes) {
        const tilt = dot(p.out, up), off = along(p.at, 1, eye, -1), high = dot(off, up), s = dot(off, course), t = s / Math.max(level, 1e-3), ground = land(p, high, tilt);
        if (tilt < -0.05 && t < 1.2 && s > -1 && (beneath || s < 1) && !gives(round, p.out, tilt)) {
            // A ceiling, over what the eye goes under or is under already.
            const room = p.far / -tilt + high - LEAST / Math.max(-tilt, WALL);
            most = Math.min(most, room > 0 ? sinking(room, gentle) : tilt < -WALL && t > 0.02 ? room / Math.max(t, 0.15) : 0);
        }
        if (Number.isNaN(ground)) { if (p.far < 0) { end = s; break; } continue; }      // what lies behind a wall is no matter
        over(s, ground);
    }
    for (const { s, ground } of older) if (s < end) over(s, ground);
    const falling = round.down ? falls(points, clear) : 0;
    if (Number.isFinite(clear)) least = Math.max(least, -down(clear) - falling);
    return { least, most, falling };
}

const BEHIND = 0.5;     // metres: so far an eye may be in a wall itself
/**
 * What an answer says of walls, for the points asked from `from`. Walls are kept in mind for a moment: with the points as far apart as they are at speed, one comes and goes from one answer
 * to the next, and an eye that braked for it drove at it again in between. A wall ends sooner where the whole way that the keys want (`wished`) is open and leads through behind it. Open
 * air behind it at some point is not enough: every rib of a rock face has that beside it, and an eye that forgot the wall for it flew in. `most`: a face that leans out over the eye by more
 * than this is a ceiling and no wall.
 */
export function learn(probes: readonly Probe[], from: Vec3, before: readonly Wall[], wished: boolean, most = WALL): Wall[] {
    const up = along(from, 1 / (size(from) || 1), from, 0), walls: Wall[] = [], first = probes.findIndex((p) => p.far <= 0), open = first < 0 ? probes : probes.slice(0, first);
    for (const p of probes) {
        const tilt = dot(p.out, up);
        if (p.far > 0 || !Number.isNaN(land(p, 0, tilt)) || tilt < -most) continue;
        const way = along(p.out, 1, up, -Math.max(0, tilt)), wide = size(way), at = along(p.at, 1, p.out, -p.far);
        // Whoever stands behind that face did not come up against it: his way led into a roof, and its front is only the nearest way out. With the key for up held under a ledge an eye slid out
        // from under it at 14 m/s.
        if (dot(along(from, 1, at, -1), p.out) < -BEHIND) continue;
        walls.push({ at, out: along(way, 1 / wide, way, 0), wide: 3 - p.far, from, age: 0 });
        break;
    }
    const ends = wished && first < 0;
    for (const w of before) if (!ends || !open.some((p) => dot(along(w.at, 1, p.at, -1), w.out) > 1)) walls.push(w);
    return walls;
}

/** How far an answer sees along the course it was asked for. */
export function see(probes: readonly Probe[], from: Vec3, course: Vec3, rise = 0): Sight {
    const up = along(from, 1 / (size(from) || 1), from, 0);
    let far = 0;
    for (const p of probes) {
        if (p.far <= 0 && Number.isNaN(land(p, 0, dot(p.out, up)))) break;
        far = dot(along(p.at, 1, from, -1), course);
    }
    return { from, course, far, rise };
}

/**
 * Along a wall that bends towards the eye, what it flies on is some pictures old, and its question ends in the rock beside it. So nobody goes faster there than the answers come: in
 * the time that one takes, no further than the last one saw.
 */
function seen({ eye, late, sights }: Round, course: Vec3): number {
    let best = null as Sight | null, most = 0.9;
    for (const s of sights) { const same = dot(s.course, course); if (same > most) { most = same; best = s; } }
    return best ? Math.max(5, (best.far - dot(along(eye, 1, best.from, -1), best.course)) / late) : Infinity;
}

/**
 * The walls that are still in mind so many seconds later, by an answer that looked along `course` from `eye`. One that looked another way says nothing of a wall: an eye at rest asks about four
 * ways in turns, and by the time a key was pressed the wall beside it was forgotten.
 */
export function still(walls: Wall[], seconds: number, course: Vec3, eye: Vec3): Wall[] {
    for (const w of walls) if (dot(w.out, course) < -0.3 || size(along(eye, 1, w.from, -1)) > 2) w.age += seconds;
    return walls.filter((w) => w.age < ASKED);
}

/**
 * What lies nearest to the eye as one wall more, if it is steep enough for one, and leans out by no more than `most`: a rib of the wall that is known, or one that no answer has met on the way.
 * Its way out is level where it leans back, as in `learn`: who sinks beside a boulder is not to be led round it.
 */
export function withNearest({ near, walls, eye, up }: Round, most = WALL): readonly Wall[] {
    const lean = near ? dot(near.out, up) : 1;
    if (!near || lean >= WALL || lean <= -most) return walls;
    const way = along(near.out, 1, up, -Math.max(0, lean));
    return [...walls, { at: along(eye, 1, near.out, -near.far), out: along(way, 1 / size(way), way, 0), wide: 3 + 3 * Math.abs(near.far), from: eye, age: 0 }];
}

/** Takes from a way along the ground what goes into a wall. `within`: only for what would be hit in so many seconds, and as late as can be; `apart`: and so many metres before it. */
export const past = (round: Round, flat: Vec3, within = 0, apart = 0): Vec3 => slide(round, flat, within, apart).flat;

/** Nobody is held for a wall that leans out by less than this (sine): by its last digit every cliff does. */
const PLUMB = 0.01;
/** The same, and how fast it may rise on that way under the walls that lean out over it. */
export function slide(round: Round, flat: Vec3, within = 0, apart = 0): { flat: Vec3; most: number } {
    if (round.walls.length === 0) return { flat, most: Infinity };
    const { eye, up, gentle, motion, late } = round, speed = size(flat), rises = dot(motion, up), fast = size(along(motion, 1, up, -rises)), walls: { out: Vec3; lean: number; rise: number; allowed: number }[] = [];
    // Until the next answer the wall may bend towards the eye.
    const bend = late * Math.min(30, fast * 0.08);
    for (const { at, out, wide, from } of round.walls) {
        // Whoever rises along a wall that leans out comes nearer to it. Under one that leans out far that ends the way up, and moves nobody aside.
        const lean = dot(out, up), rise = lean < -WALL ? 0 : rises, closing = -dot(out, flat) - lean * rise;
        if (closing < 1e-6) continue;
        const off = along(at, 1, eye, -1), high = dot(off, up), left = -dot(off, out) - LEAST, t = Math.max(0, left) / closing;
        if (left < -wide || (within > 0 && t > within)) continue;      // past it already, or no matter yet
        // It is a wall near that point, and further from there by as much as the eye has come since it asked: whatever way that was, along the wall, up or down, and however late the answer.
        // So far from the point at the most the way may meet it, and half as far again: who flew along it and turns into it meets it further on than where he would have, straight at it.
        const reach = wide + 1.5 * size(along(eye, 1, from, -1)), goes = rises * t;
        if (high < Math.min(0, goes) - reach || high > Math.max(0, goes) + reach || size(along(along(off, 1, up, -high), 1, flat, -t)) > reach) continue;
        // Above the top of a cliff that leaned out, or beside the end of it: there its face would go on, and the key for up moved an eye 90 m sideways, to 100 m from any rock.
        if (open(round, along(along(eye, 1, flat, t), 1, up, rises * t))) continue;
        walls.push({ out, lean, rise, allowed: within > 0 ? Math.max(0, left - apart) / (within * 0.5) : sinking(left - bend, gentle) });
    }
    if (walls.length === 0) return { flat, most: Infinity };
    let v = flat;
    const press = (): void => {
        const asked = v, whole = size(asked), { wish, climbs } = round, keys = size(wish), course = keys > 1e-3 ? along(wish, 1 / keys, wish, 0) : along(asked, 1 / Math.max(whole, 1e-9), asked, 0);
        // How far back a way may lead: not at all, or so far as the rise with it is still what the keys ask for. What the motion still has against keys that were just pressed is no matter here.
        const least = (climb: number): number => Math.min(0, dot(asked, course)) - (keys > 1e-3 ? climbs / keys : WALL) * Math.max(0, Math.min(rises, climb));
        const sides = (climb: number): Side[] => [{ out: course, least: least(climb) }, ...walls.map(({ out, lean, rise, allowed }) => ({ out: along(out, 1, up, -lean), least: -lean * Math.max(0, Math.min(rise, climb)) - allowed }))];
        // Where several walls meet, going round a few times finds a way along all of them.
        for (let i = 0; i < 4; i++) for (const { out, lean, rise, allowed } of walls) {
            const more = -dot(v, out) - lean * rise - allowed;
            if (more > 0) v = along(v, 1, along(out, 1, up, -lean), more / (1 - lean * lean));
        }
        // No key leads back. In a cleft that way may, and under rock that leans out a rise that nobody asked for did: then it is the way nearest to what is asked, and the rise has to do with what is
        // left. Only who asks for a rise gives way to such rock, by as much as it leans, and is not sent along it for that any faster than he goes.
        if (dot(v, course) >= least(climbs) - 1e-3 * Math.max(whole, keys)) return;
        const giving = nearest(asked, sides(climbs), up);
        v = giving && size(giving) < whole + WALL * Math.max(0, Math.min(rises, climbs)) ? giving : nearest(asked, sides(0), up) ?? along(v, 0, v, 0);
    };
    press();
    // Turned a little it keeps its speed, straight at the wall it brakes.
    const is = size(v), wanted = is + (speed - is) * smooth(0.35, 0.75, is / speed);
    if (within === 0 && speed > 1e-4 && is > 1e-3 && wanted > is) { v = along(v, wanted / is, v, 0); press(); }
    let most = Infinity;
    for (const { out, lean, allowed } of walls) if (lean < -PLUMB && lean > -WALL) most = Math.min(most, Math.max(0, dot(v, out) + allowed + SLACK) / -lean);
    return { flat: v, most };
}

/** The ground where a straight flight would hit it: how much of its speed it keeps there, 0 to 1, and how much of its way down it may go now. */
function hit(round: Round, course: Vec3, level: number, rise: number): { glide: number; share: number } {
    const { eye, up, probes, gentle } = round, seen = [{ s: 0, high: -round.clearance }];
    let at = NaN;
    for (const p of probes) {
        const off = along(p.at, 1, eye, -1), s = dot(off, course), high = land(p, dot(off, up), dot(p.out, up));
        if (Number.isNaN(high)) { if (p.far < 0) break; continue; }
        if (s <= seen.at(-1)!.s) continue;
        seen.push({ s, high });
        if (Number.isNaN(at) && high > s * rise / level) at = s;
        if (s > at + STONE + 0.15 * level) break;
    }
    // The slope there, over so long a piece of the way that a stone does not count: it is flown over, a hillside may be the goal.
    const before = seen.findLast(({ s }) => s <= at - STONE - 0.15 * level) ?? seen[0]!, after = seen.at(-1)!;
    const slope = at > 0 && after.s - before.s > 0.5 ? (after.high - before.high) / (after.s - before.s) : 0;
    const closing = slope * level - rise, left = slope * before.s - before.high - LEAST;
    return { glide: 1 - smooth(TURNS[0], TURNS[1], Math.atan(slope) - Math.atan2(rise, level)), share: closing > 1e-3 ? Math.min(1, sinking(left, gentle) / closing) : 1 };
}

/**
 * How fast it may go along the ground where nothing is known of the way yet. Whoever takes off from the ground at 680 m/s has gone 20 m before the first answer about it comes, and
 * went through the foot of a slope. High up that is no matter, and near the ground it lasts for five pictures.
 */
function blind(round: Round, asked: Vec3, speed: number): number {
    const { eye, probes, near, late } = round;
    if (probes.length === 0 || speed < 1e-3) return Infinity;
    let reach = 0;
    for (const p of probes) reach = Math.max(reach, dot(along(p.at, 1, eye, -1), asked) / speed);
    // No rock lies nearer than the nearest, and only who faces that is held back when slow. Where not even that is known, nothing is open: the height over the ground says nothing of a cliff
    // beside the eye, and who rose along one at 200 m/s, turned over and pressed W was let into it at 100.
    const faces = near ? smooth(0.2, 0.6, -dot(near.out, asked) / speed) : 0;
    return Math.max(30 * (1 - faces), (reach + Math.max(0, Math.min(near ? near.far : 0, sure(round, round.eye)))) / late);
}

/**
 * The motion for what the keys ask: `drive` metres a second where the gaze and W, A, S and D say, and `lift` straight up. Along the ground it keeps its speed, and is turned rather than slowed;
 * steeply down at it, it comes to rest at the place it was going to. `lift` moves the eye up and down and nothing else.
 */
export function approach(round: Round, drive: Vec3, lift: number): Vec3 {
    const { up } = round, rise = dot(drive, up);
    let asked = along(drive, 1, up, -rise), wide = size(asked);
    const may = blind(round, asked, wide);
    if (wide > may) { asked = along(asked, may / wide, asked, 0); wide = may; }
    let flat = past(round, asked), level = size(flat);
    const course = level > 1e-6 ? along(flat, 1 / level, flat, 0) : flat, open = round.walls.length > 0 ? seen(round, course) : Infinity;
    if (level > open) { flat = along(course, open, course, 0); level = open; }
    // What C asks for counts from the ground: where that falls away as fast as the eye sinks, it would never be reached.
    const held = (w: number, { least, most, falling }: ReturnType<typeof between>): number => Math.min(most, Math.max(least, w - falling));
    const older = [...known(round, course), ...gaps(round, course, level, [])];
    if (level < 1e-3) {
        // Straight up and down, a roof may stop the key for up, and moves nobody down: below a ledge an eye fell from it at 33 m/s.
        const asks = rise + lift, goes = held(asks, between(round, course, 0, older));
        return along(up, asks > 0 ? Math.max(0, goes) : asks < 0 ? Math.min(0, goes) : goes, up, 0);
    }
    const { glide, share } = hit(round, course, level, rise);
    // The fastest it may go along the ground: all of its speed where it glides, and no more than the way down where it does not.
    const whole = wide > 1e-6 ? Math.min(1, level / wide) : 1, budget = Math.hypot(level, rise * whole);
    const can = (l: number): boolean => {
        const b = between(round, course, l, older), r = Math.min(b.most, Math.max(b.least, rise));
        return b.least <= b.most && l * l + r * r <= budget * budget * 1.0001 && b.least <= CLIMB * l + 3;
    };
    let low = 0, high = level * share + (budget - level * share) * glide;
    if (!can(high)) for (let i = 0; i < 10; i++) { const l = (low + high) / 2; if (can(l)) low = l; else high = l; } else low = high;
    const motion = along(course, low, up, held(rise + lift, between(round, course, low, older)));
    return back(round, motion) ? approach({ ...round, climbs: 0 }, drive, lift) : motion;
}

/**
 * Whether a motion leads back from where the keys ask to go. Rock that leans out may push an eye back while it rises, for that is asked for, too; but where the rise then ends at a roof only the push is
 * left. Then whoever bends the motion begins anew, and gives no way (`climbs` 0). `before`: what it was; what it still has against keys that were just pressed is no matter.
 */
export function back({ wish, climbs, up }: Round, motion: Vec3, before?: Vec3): boolean {
    const on = (v: Vec3): number => dot(v, wish) + climbs * Math.max(0, dot(v, up));
    return climbs > 0 && on(motion) < Math.min(0, before ? on(before) : 0) - 1e-4 * (size(wish) + climbs) ** 2;
}

/** The last word, on the motion itself, for rock that would be hit within a fifth of a second. No softness here, but no throw either: what cannot be got over is braked for. */
export function halt(round: Round, motion: Vec3): void {
    const { eye, up, probes, clearance } = round, soon = 0.2;
    let rise = dot(motion, up);
    // Who flew along a cliff and turns into it has met no wall on his way yet: until an answer came he went 126 m into it. On a way that has been looked along a flight goes over what stands
    // beside it, a boulder too.
    let flat = along(motion, 1, up, -rise);
    // `off`: metres that it would be beside the way that was looked along when it met the rock that is nearest. Of a face beside that way it tells nothing: 14 degrees are 170 m/s towards it.
    const whole = size(flat), { near } = round, meets = near ? Math.max(0, near.far) / Math.max(1e-3, -dot(near.out, flat)) : 0;
    const looked = round.sights.some(({ course, rise: seenRise }) => {
        const on = dot(course, flat), off = Math.hypot(size(along(flat, 1, course, -on)), Math.min(0, rise - on * seenRise)) * meets;
        return on > 0.97 * whole && rise >= on * seenRise - 0.25 * whole && (off < 0.3 || meets > soon);
    });
    const slides = slide(looked ? round : { ...round, walls: withNearest(round, OVERHANG_WALL) }, flat, soon);
    flat = slides.flat;
    const level = size(flat), course = level > 1e-6 ? along(flat, 1 / level, flat, 0) : flat;
    let least = -Infinity, most = Math.min(round.most, slides.most, Math.max(0, round.roof - LEAST) / (soon * 0.5)), end = Infinity;
    const beneath = under(probes), points: { left: number; t: number }[] = [];
    const over = (t: number, ground: number): void => {
        least = Math.max(least, (LEAST + ground) / run(t, level));
        points.push({ left: -LEAST - ground, t });
    };
    for (const p of probes) {
        const tilt = dot(p.out, up), off = along(p.at, 1, eye, -1), high = dot(off, up), t = dot(off, course) / Math.max(level, 1e-3);
        const ground = land(p, high, tilt);
        if (t > soon || (Number.isNaN(ground) && p.far < 0)) { if (t <= soon) end = t * level; break; }
        if (tilt < -0.05 && (beneath || t * level < 1) && !gives(round, p.out, tilt)) most = Math.min(most, Math.max(0, p.far / -tilt + high - LEAST) / (soon * 0.5));
        if (level > 0.1 && ahead(t * level, level) && !Number.isNaN(ground)) over(t, ground);
    }
    for (const { s, ground } of known(round, course)) if (ahead(s, level) && s < Math.min(end, soon * level)) over(s / level, ground);
    for (const { s, ground } of gaps(round, course, level, points)) over(s / level, ground);
    const lean = near ? dot(near.out, up) : 0;
    const clear = near && lean > WALL && near.far < 3 ? Math.min(clearance - LEAST, Math.max(0, sinks(near.far, lean, clearance))) : clearance - LEAST;
    least = Math.max(least, -Math.max(0, clear) / (soon * 0.5) - (round.down ? falls(points, clear) : 0));
    const climb = CLIMB * level + 3;
    if (least > climb) { flat = along(flat, climb / least, flat, 0); least = climb; }
    // Ground ahead that is higher than the roof over it: there is no way through.
    if (least > Math.max(0, most)) { flat = along(flat, Math.max(0, most) / least, flat, 0); least = Math.max(0, most); }
    rise = Math.min(most, Math.max(least, rise));
    const last = wary(round, along(flat, 1, up, rise));
    if (back(round, last, motion)) halt({ ...round, climbs: 0 }, motion);
    else for (let k = 0; k < 3; k++) motion[k] = last[k]!;
}
