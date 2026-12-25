/**
 * WHY: how a flight comes near the ground. The keys ask for a motion, and here it is bent so that it never goes into rock, and never does anything else to the eye either:
 * nothing pushes it up or aside that nobody asked for. The three ways to be wrong were all felt. A push out along the slope moved an eye sideways that was only to go down;
 * a height kept from the ground because the wheel was set fast threw it up as soon as a key was touched; and braking the whole motion, not its way down, left one hanging over the ground.
 *
 * So ground and ceilings change only how fast the eye rises or sinks, and walls only how fast it goes along the ground. What is known of the ground is a line of points along the way
 * (walker.ts): from each the height of the eye over the ground there. All of it is plain numbers, without a card: src/check/dives.ts flies with it.
 */
import type { Vec3 } from '../camera.ts';

/** A point that was asked: how far the nearest rock is, below zero inside it, and the way out; and how high the ground lies there, metres above the point. NaN where that is not known: deep in rock. */
export interface Probe { readonly at: Vec3; readonly out: Vec3; far: number; top: number }

/**
 * A wall on the way, by a point of it and the way out of it: level, or square to the wall where that leans out over the eye. `wide`: metres round that point for which it holds; `from`:
 * where the eye was when it asked; `age`: seconds since an answer last spoke of it.
 */
export interface Wall { readonly at: Vec3; readonly out: Vec3; readonly wide: number; readonly from: Vec3; age: number }

/** How far the way was found open, metres from `from` along `course`, until the first wall or the last point that was asked. */
export interface Sight { readonly from: Vec3; readonly course: Vec3; readonly far: number }

/** What is round the eye. */
export interface Round {
    readonly eye: Vec3;
    readonly up: Vec3;
    /** Metres from the eye straight down to the ground. */
    readonly clearance: number;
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
    /** Seconds more that a fast fall has to brake in than a slow one. */
    readonly gentle: number;
    /** Seconds since what is known now was asked, when the next picture shows: a few pictures, and longer on a slow card. */
    readonly late: number;
}

/** A flier's eye stays this far from all ground, and one that was sent down rests a little higher. */
export const LEAST = 0.25;
const REST = 0.4;
const HARD = [0.14, 0.2] as const;      // with C held it brakes later: these seconds in place of BRAKE, and so large a part of `gentle`
const BRAKE = 0.3;      // seconds: a slow approach is never faster than would reach the rock in this time
const FAST = 400;
const SOON = 0.3;       // seconds ahead from which on a fast flight keeps all of its height over the ground ("kept"). Later, and it brushes the crest it has just come up to
const WALL = 0.35;      // what leans more than this, its way out as good as level, is a wall
const ASKED = 0.3;      // seconds for which a wall is kept in mind
const STONE = 5;        // metres: what is no longer than this along the way is a stone, and no slope
const FALL = 2000;      // metres a second, the most by which a way down is quicker for the ground that falls away
const CLIMB = 1.4;      // the steepest a flight is taken up a slope by itself, up for each metre along
/** Turned aside by less than the first of these angles, a flight keeps its speed; by more than the second, it comes to rest where it was going. */
const TURNS = [0.65, 1.12] as const;

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (a: Vec3, s: number, b: Vec3, t: number): Vec3 => [a[0] * s + b[0] * t, a[1] * s + b[1] * t, a[2] * s + b[2] * t];
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const size = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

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
 * How fast Space and C go: as fast as the wheel says, and high up as fast as suits the height, or it would take minutes from a mountain's height down. Down goes by the ground that is
 * really below (`clear`): by the height over the land at large, a mean over seconds, whoever came over a crest sank as slowly as before it, with the whole mountainside under him.
 */
export const suits = (high: number, clear = high): [up: number, down: number] => [0.6 * high * high / (high + 20), 1.1 * clear * clear / (clear + 20)];

/** How high the ground lies at a point, seen from the eye; NaN in a wall. Deep in a hillside its slope has to say it. */
function land(p: Probe, high: number, tilt: number): number {
    return Number.isNaN(p.top) ? tilt > WALL ? high - p.far / tilt : NaN : high + p.top;
}

/** A boulder leans out over its foot. If the first rock on the way has a top, the way is over it, and not under. */
function under(probes: readonly Probe[]): boolean {
    const first = probes.find((p) => p.far < 0);
    return !first || Number.isNaN(first.top);
}

/** A face that leans out by a little is no ceiling: the eye goes up along it and gives way as it comes ("past"). */
const gives = ({ walls, up }: Round, out: Vec3, tilt: number): boolean => tilt >= -WALL && walls.some((w) => dot(w.out, up) < 0 && dot(w.out, out) > 0.95);

/** How high the ground lies along a course, by the answers before: metres ahead, and above the eye. */
function known({ eye, up, older }: Round, course: Vec3): { s: number; ground: number }[] {
    const found = [];
    for (const p of older) {
        if (Number.isNaN(p.top)) continue;
        const off = along(p.at, 1, eye, -1), high = dot(off, up), s = dot(off, course);
        if (s > 0 && size(along(along(off, 1, course, -s), 1, up, -high)) < 2 + 0.01 * s) found.push({ s, ground: high + p.top });
    }
    return found;
}

/**
 * How fast the ground falls away along the way, metres a second, for points so many metres below the eye (`left`) in `t` seconds: as fast as it does by every one of them. With C held
 * the eye goes down that much faster. Without it a flight at 200 m/s down a mountainside hung 43 m over it, and at 500 m/s 130 m, for it sank only as fast as over level ground, and
 * the key seemed dead. A flight that only looks down keeps to the old way: it is not to dip into every hollow.
 */
function falls(points: readonly { left: number; t: number }[], clear: number): number {
    if (!(clear > 0) || !points.some(({ t }) => t < 0.2)) return 0;
    let least = Infinity;
    for (const { left, t } of points) least = Math.min(least, (left - clear) / t);
    return Math.max(0, Math.min(least, FALL));
}

/** What the points ahead say for a flight along `course`, `level` metres a second: it has to rise at least so fast, and may rise no faster. */
function between(round: Round, course: Vec3, level: number, older: ReturnType<typeof known>): { least: number; most: number; falling: number } {
    const { eye, up, probes, near, gentle } = round, soft = round.down ? smooth(700, 1100, round.level) : 1, keep = kept(round.level) - LEAST + (round.down ? 8 * soft : 0), slope = near ? dot(near.out, up) : 0;
    // Late towards the ground below, and softly over what stands ahead. At the highest speeds that is known too late, and the eye stays some metres higher.
    const brake = HARD[0] + (BRAKE - HARD[0]) * soft, more = gentle * (HARD[1] + (1 - HARD[1]) * soft);
    const down = (left: number): number => sinking(left, more, brake);
    // The ground right below only ever takes a part of the way down away.
    let clear = round.clearance - Math.max(REST, LEAST + keep), most = round.most;
    if (near && near.far < 30 && slope > 0.05) clear = Math.min(clear, (near.far - LEAST) / slope);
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

/**
 * What an answer says of walls, for the points asked from `from`. Walls are kept in mind for a moment: with the points as far apart as they are at speed, one comes and goes from one answer
 * to the next, and an eye that braked for it drove at it again in between. A wall ends sooner where the whole way that the keys want (`wished`) is open and leads through behind it. Open
 * air behind it at some point is not enough: every rib of a rock face has that beside it, and an eye that forgot the wall for it flew in.
 */
export function learn(probes: readonly Probe[], from: Vec3, before: readonly Wall[], wished: boolean): Wall[] {
    const up = along(from, 1 / (size(from) || 1), from, 0), walls: Wall[] = [], first = probes.findIndex((p) => p.far <= 0), open = first < 0 ? probes : probes.slice(0, first);
    for (const p of probes) {
        const tilt = dot(p.out, up);
        if (p.far > 0 || !Number.isNaN(land(p, 0, tilt)) || tilt < -WALL) continue;
        const way = along(p.out, 1, up, -Math.max(0, tilt)), wide = size(way);
        walls.push({ at: along(p.at, 1, p.out, -p.far), out: along(way, 1 / wide, way, 0), wide: 3 - p.far, from, age: 0 });
        break;
    }
    const ends = wished && first < 0;
    for (const w of before) if (!ends || !open.some((p) => dot(along(w.at, 1, p.at, -1), w.out) > 1)) walls.push(w);
    return walls;
}

/** How far an answer sees along the course it was asked for. */
export function see(probes: readonly Probe[], from: Vec3, course: Vec3): Sight {
    const up = along(from, 1 / (size(from) || 1), from, 0);
    let far = 0;
    for (const p of probes) {
        if (p.far <= 0 && Number.isNaN(land(p, 0, dot(p.out, up)))) break;
        far = dot(along(p.at, 1, from, -1), course);
    }
    return { from, course, far };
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

/** The walls that are still in mind so many seconds later. */
export function still(walls: Wall[], seconds: number): Wall[] {
    for (const w of walls) w.age += seconds;
    return walls.filter((w) => w.age < ASKED);
}

/** Takes from a way along the ground what goes into a wall. `within`: only for what would be hit in so many seconds, and as late as can be. */
function past(round: Round, flat: Vec3, within = 0): Vec3 {
    if (round.walls.length === 0) return flat;
    const { eye, up, gentle, motion, late } = round, speed = size(flat), rise = dot(motion, up), fast = size(along(motion, 1, up, -rise)), walls: { out: Vec3; lean: number; allowed: number }[] = [];
    // Until the next answer the wall may bend towards the eye.
    const bend = late * Math.min(30, fast * 0.08);
    for (const { at, out, wide, from } of round.walls) {
        // Whoever rises along a wall that leans out comes nearer to it.
        const lean = dot(out, up), closing = -dot(out, flat) - lean * rise;
        if (closing < 1e-6) continue;
        const off = along(at, 1, eye, -1), high = dot(off, up), left = -dot(off, out) - LEAST, t = Math.max(0, left) / closing;
        if (left < -wide || (within > 0 && t > within)) continue;      // past it already, or no matter yet
        // It is a wall near that point, and further from there by as much as the eye has come since it asked: whatever way that was, along the wall, up or down, and however late the answer.
        // So far from the point at the most the way may meet it.
        const reach = wide + size(along(eye, 1, from, -1)), goes = rise * t;
        if (high < Math.min(0, goes) - reach || high > Math.max(0, goes) + reach || size(along(along(off, 1, up, -high), 1, flat, -t)) > reach) continue;
        walls.push({ out, lean, allowed: within > 0 ? Math.max(0, left) / (within * 0.5) : sinking(left - bend, gentle) });
    }
    if (walls.length === 0) return flat;
    let v = flat;
    const press = (): void => {
        // Where several walls meet, going round a few times finds the way along all of them.
        for (let i = 0; i < 4; i++) for (const { out, lean, allowed } of walls) {
            const more = -dot(v, out) - lean * rise - allowed;
            if (more > 0) v = along(v, 1, along(out, 1, up, -lean), more / (1 - lean * lean));
        }
    };
    press();
    if (within > 0 || speed < 1e-4) return v;
    // Turned a little it keeps its speed, straight at the wall it brakes.
    const is = size(v), wanted = is + (speed - is) * smooth(0.35, 0.75, is / speed);
    if (is > 1e-3 && wanted > is) { v = along(v, wanted / is, v, 0); press(); }
    return v;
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
function blind({ eye, probes, clearance, near, late }: Round, asked: Vec3, speed: number): number {
    if (probes.length === 0 || speed < 1e-3) return Infinity;
    let reach = 0;
    for (const p of probes) reach = Math.max(reach, dot(along(p.at, 1, eye, -1), asked) / speed);
    // No rock lies nearer than the nearest, and only who faces that is held back when slow.
    const faces = near ? smooth(0.2, 0.6, -dot(near.out, asked) / speed) : 0;
    return Math.max(30 * (1 - faces), (reach + Math.max(0, near ? near.far : clearance / CLIMB)) / late);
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
    const older = known(round, course);
    if (level < 1e-3) return along(up, held(rise + lift, between(round, course, 0, older)), up, 0);
    const { glide, share } = hit(round, course, level, rise);
    // The fastest it may go along the ground: all of its speed where it glides, and no more than the way down where it does not.
    const whole = wide > 1e-6 ? level / wide : 1, budget = Math.hypot(level, rise * whole);
    const can = (l: number): boolean => {
        const b = between(round, course, l, older), r = Math.min(b.most, Math.max(b.least, rise));
        return b.least <= b.most && l * l + r * r <= budget * budget * 1.0001 && b.least <= CLIMB * l + 3;
    };
    let low = 0, high = level * share + (budget - level * share) * glide;
    if (!can(high)) for (let i = 0; i < 10; i++) { const l = (low + high) / 2; if (can(l)) low = l; else high = l; } else low = high;
    return along(course, low, up, held(rise + lift, between(round, course, low, older)));
}

/** The last word, on the motion itself, for rock that would be hit within a fifth of a second. No softness here, but no throw either: what cannot be got over is braked for. */
export function halt(round: Round, motion: Vec3): void {
    const { eye, up, probes, clearance } = round, soon = 0.2;
    let rise = dot(motion, up);
    let flat = past(round, along(motion, 1, up, -rise), soon);
    const level = size(flat), course = level > 1e-6 ? along(flat, 1 / level, flat, 0) : flat;
    let least = -Infinity, most = round.most, end = Infinity;
    const beneath = under(probes), points: { left: number; t: number }[] = [];
    for (const p of probes) {
        const tilt = dot(p.out, up), off = along(p.at, 1, eye, -1), high = dot(off, up), t = dot(off, course) / Math.max(level, 1e-3);
        const ground = land(p, high, tilt);
        if (t > soon || (Number.isNaN(ground) && p.far < 0)) { if (t <= soon) end = t * level; break; }
        if (tilt < -0.05 && (beneath || t * level < 1) && !gives(round, p.out, tilt)) most = Math.min(most, Math.max(0, p.far / -tilt + high - LEAST) / (soon * 0.5));
        if (t > 0.02 && level > 0.1 && !Number.isNaN(ground)) { least = Math.max(least, (LEAST + ground) / Math.max(t, 0.05)); points.push({ left: -LEAST - ground, t }); }
    }
    for (const { s, ground } of known(round, course)) if (s > 0.02 * level && s < Math.min(end, soon * level)) {
        least = Math.max(least, (LEAST + ground) / Math.max(s / level, 0.05));
        points.push({ left: -LEAST - ground, t: s / level });
    }
    const clear = clearance - LEAST;
    least = Math.max(least, -Math.max(0, clear) / (soon * 0.5) - (round.down ? falls(points, clear) : 0));
    const climb = CLIMB * level + 3;
    if (least > climb) { flat = along(flat, climb / least, flat, 0); least = climb; }
    rise = Math.min(most, Math.max(least, rise));
    for (let k = 0; k < 3; k++) motion[k] = flat[k]! + up[k]! * rise;
}
