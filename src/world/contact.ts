/**
 * WHY: level flight is under the pilot's own hand. Two rules came before this one and both were felt. The first turned the way aside from whatever lay up to 0.8 s ahead, kept up to 12 m of height
 * for speed, and threw the eye up before every slope; the second braked early and softly, and a flight past the back of a mountain no longer did what the keys said: "mushy, we should be
 * in control". So here the motion is what the keys say, and one thing only may change it: rock that would be hit in the next moment. It takes away the part of the motion that goes into it.
 *
 * Down onto the ground that is a stop. Along it the eye glides on, and ground that rises lifts it as steeply as it is. A wall leaves the part along it. Further off nothing brakes, nothing
 * turns, and nothing keeps a height, but for the little that late answers need. What is known of the ground is the same as in approach.ts, whose rules free flight goes by.
 */
import type { Vec3 } from '../camera.ts';
import { along, dot } from '../vectors.ts';
import { ahead, back, DOUBT, falls, gaps, gives, known, land, LEAST, run, sinks, size, slide, smooth, sure, under, WALL, wary, withNearest, type Round } from './approach.ts';

/** Seconds: rock that is further ahead than this is no matter. */
export const SOON = 0.2;
/**
 * Seconds in which the way that is left to the ground right below is closed: a stop that is no blow, and too short to be felt as a brake. No shorter than this part of the time an answer
 * takes: from far off the ground is known less exactly, and whoever closes in faster than he learns of it ends in it. Nor than one picture, when the page comes to a halt for a moment.
 */
const TOUCH = 0.08, LEARN = 0.4;
/** A face that leans out by up to this much (sine) stops a flight along the ground like any wall. What leans out further is a ceiling and only ends the way up. */
export const OVERHANG = 0.9;
/**
 * Metres: ground ahead that lies lower than the second under the way takes nothing from it before the last moment, or the key for down would brake from a hundred metres up. From the first on the
 * way bends to it over all of SOON, or it would follow every bump.
 */
const NEAR = [4, 20] as const;
/** Turned aside by less than the first of these angles, a flight keeps its speed along the slope; by more than the second, only the part of it that goes that way. */
const TURNS = [0.6, 1.05] as const;
/** Metres below the eye from which on a ceiling is behind it. */
const PAST = 0.5;


/** Metres that the eye keeps more than LEAST at so many a second: between two points that were asked, as far apart as they are then, a stone may lie. */
const spare = (level: number): number => Math.min(4, Math.max(0, level - 10) * 0.01);

/**
 * What of a way along the ground may be flown before an answer has seen it: in the time that one takes, no further than the rock is away that lies nearest, or than an answer has seen. High up
 * that is all of it, and from a standstill it is over before the keys have come to their full speed, for the walker asks about the ways that they may want next. Who turns off close over the ground
 * goes on for that moment where the way is known, and to the side only as fast as he may, blind. With all of the motion held back, every turn at speed was a stumble: a fifth of it for seven pictures.
 * Not beside a wall, whose next rib may stand on the way that was known.
 */
function open(round: Round, flat: Vec3, rises: number, pitchRise = 0): Vec3 {
    const { probes, sights, clearance, near, late, eye, up, walls } = round;
    const speed = size(flat);
    if (speed < 1e-3) return flat;
    const least = Math.max(0, probes.length > 0 ? Math.min(near ? near.far : 0, sure(round, eye)) : clearance / 1.4), blind = Math.max(speed < 30 ? speed : 30, least / late);
    let known = null as Vec3 | null, same = 0.05, may = blind;
    for (const { from, course, far: seen, rise } of sights) {
        // By a cliff no further than the points lay near the way that rises, or dives pitched down high up: beside a wall an eye went into the ledge over or under the level way that was open.
        const steeper = walls.length > 0 ? (rises > 0 ? rises / speed - rise : clearance > 12 && pitchRise < -0.1 * speed ? rise - pitchRise / speed : 0) : 0;
        const far = steeper > 0 ? Math.min(seen, (least + 2) / steeper) : seen;
        const off = along(eye, 1, from, -1), on = dot(off, course), beside = along(off, 1, course, -on), as = dot(course, flat) / speed;
        if (as < 0.9 && as <= same || size(along(beside, 1, up, -dot(beside, up))) > Math.min(0.2 * far, 40)) continue;
        const fast = Math.max(blind, (far - on + least) / late);
        // As good as the same way: whichever saw furthest. Else the one that is most like it.
        may = as > 0.9 && same > 0.9 ? Math.max(may, fast) : fast;
        if (as > same) { known = course; same = as; }
    }
    if (!known || same > 0.9 || walls.length > 0) {
        const most = same > 0.9 ? may : blind;
        return speed > most ? along(flat, most / speed, flat, 0) : flat;
    }
    const on = speed * same, rest = along(flat, 1, known, -on), aside = size(rest);
    return along(known, Math.min(on, may), rest, Math.min(1, Math.max(speed < 15 ? speed : 15, least / late) / aside));
}

/**
 * The motion for what the keys ask: `drive` where the gaze and W, A, S and D say, and `lift` straight up. `held`: metres a second by which the ground made it rise more than was asked, a
 * moment ago, and `left`: how much of that may be left now.
 */
export function contact(round: Round, drive: Vec3, lift: number, held = 0, left = 0): Vec3 {
    // Whoever has nearly no speed left of what is asked is among blocks: backwards at 700 m/s over broken gneiss one picture let him go at 90 m/s, 1.5 m, from rock that was 0.4 m away.
    const motion = touching(round, drive, lift, held, left), among = size(motion) < 0.25 * Math.hypot(size(drive), lift);
    if (back(round, motion)) return contact({ ...round, climbs: 0 }, drive, lift, held, left);
    return among ? wary(round, motion, 3) : wary(round, motion);
}
function touching(round: Round, drive: Vec3, lift: number, held: number, left: number): Vec3 {
    const { up, eye, probes, clearance } = round;
    let rise = dot(drive, up), flat = along(drive, 1, up, -rise);
    // Beside a wall what lies nearest is one, too, though no answer has met it on the way: a rib of it. And until the next answer comes any of them may bend towards the eye.
    const { near } = round, lean = near ? dot(near.out, up) : 1;
    const walls = round.walls.length > 0 ? withNearest(round, OVERHANG) : round.walls;
    const slides = slide({ ...round, walls, motion: along(flat, 1, up, rise + lift) }, flat, SOON, round.late * Math.min(30, size(flat) * 0.08));
    flat = slides.flat;
    const whole = size(flat);
    flat = open(round, flat, rise + lift, rise);
    const level = size(flat), less = whole > 1e-3 ? level / whole : 1;
    rise *= less;
    lift *= less;
    const course = level > 1e-6 ? along(flat, 1 / level, flat, 0) : flat, beneath = under(probes), points: { left: number; t: number }[] = [], keep = LEAST + spare(level), touch = Math.max(TOUCH, LEARN * round.late, round.beat);
    let least = -Infinity, most = Math.min(round.most, slides.most, Math.max(0, round.roof - LEAST) / touch), end = Infinity;
    /** Ground in t seconds, so many metres above the eye. The higher it has to be the later: whoever starts from the ground is not lifted off it with a jerk. */
    const over = (t: number, ground: number): void => {
        const room = -ground - LEAST - (keep - LEAST) * Math.min(1, t / 0.1);
        points.push({ left: room, t });
        rises(room, t);
    };
    const rises = (room: number, t: number): void => { least = Math.max(least, -room / (room > 0 ? t + (Math.min(t, touch) - t) * smooth(NEAR[0], NEAR[1], room) : run(t, level))); };
    /** A ceiling so many metres above the eye. One that lies below it is none: with the key for up held an eye came past a ledge at 660 m/s, and for that stood still for two pictures, 40 m up in open air. */
    const roof = (room: number): void => { if (room > -PAST) most = Math.min(most, Math.max(0, room - LEAST) / touch); };
    if (near && lean < -WALL) roof(near.far / -lean);
    // A roof that an answer before the last has met: the last one may have been about the way to the wall.
    for (const p of round.older) {
        const tilt = dot(p.out, up);
        if (!(p.far > 0) || p.hidden || tilt > -WALL) continue;
        const off = along(p.at, 1, eye, -1), high = dot(off, up);
        if (size(along(off, 1, up, -high)) < 2) roof(p.far / -tilt + high);
    }
    const asked: Vec3 = probes.length > 1 ? along(probes.at(-1)!.at, 1, probes[0]!.at, -1) : flat;
    for (const p of probes) {
        const tilt = dot(p.out, up), off = along(p.at, 1, eye, -1), high = dot(off, up), s = dot(off, course), t = s / Math.max(level, 1e-3), ground = land(p, high, tilt);
        // Straight up all points stand over each other, and however slowly the eye still goes along the ground, the one it is under is no later matter.
        if (t > SOON && s > 1) break;
        const aside = size(along(along(off, 1, course, -s), 1, up, -high)), beside = aside > 2 + 0.3 * Math.abs(s);
        // What lies behind a wall is no matter; but one that the eye has passed since is none.
        if (Number.isNaN(ground) && p.far < 0 && dot(off, asked) > 0) { if (!beside) end = s; break; }
        // Nor is what was asked about another way: who turned off on a mountainside was held as if he still went up it, until the next answer came.
        if (beside) continue;
        // A ceiling, over what the eye goes under or is under already.
        if (tilt < -0.05 && (beneath || s < 1) && !gives(round, p.out, tilt)) roof(p.far / -tilt + high);
        if (level > 0.1 && ahead(s, level) && t <= SOON && !Number.isNaN(ground)) {
            // Beside the way that was asked about the ground may rise. That keeps an eye from sinking there and lifts none: a turn of 5 degrees at 700 m/s went up by 2 m over flat ground, one of 30 by 10 m,
            // and stayed up. Beside a wall it does lift, for there the foot of the rock is what lies aside.
            const doubted = ground + DOUBT * Math.max(0, aside - 1);
            over(t, round.walls.length > 0 ? doubted : Math.max(ground, Math.min(doubted, -keep)));
        }
    }
    if (level > 0.1) for (const { s, ground } of known(round, course, true)) if (ahead(s, level) && s < Math.min(end, SOON * level)) over(s / level, ground);
    for (const { s, ground } of gaps(round, course, level, points, keep, 0)) over(s / level, ground);
    // An edge lies somewhere between two points, and the ground before it goes on up to the second: with the key for down held an eye at 590 m/s cut the corner of a cliff.
    const order = [...points].sort((a, b) => a.t - b.t);
    for (let i = 1; i < order.length; i++) { const a = order[i - 1]!, b = order[i]!; if (b.left - a.left > level * (b.t - a.t)) rises(a.left, b.t); }
    // Until that comes the slope right here says how the ground goes on that way.
    if (points.length === 0 && level > 0.1 && near && lean > WALL && near.far < 30) over(0.1, -near.far / lean - dot(near.out, course) / lean * level * 0.1);
    // Right below: where the ground falls away ahead, the eye follows it down as fast.
    // But no nearer to what lies beside than that lets it: at the corner of a block the ground was still 0.6 m below, the eye sank against the rock and was pushed out again, for as long as the key was held.
    const deep = clearance - Math.min(keep, Math.max(LEAST, clearance)), clear = near && lean > WALL && near.far < 3 ? Math.min(deep, Math.max(0, sinks(near.far, lean, clearance))) : deep;
    if (Number.isFinite(clear)) least = Math.max(least, -clear / touch - falls(points, clear));
    // Ground ahead that is higher than the roof over it: there is no way through.
    if (least > Math.max(0, most)) { const part = Math.max(0, most) / least; flat = along(flat, part, flat, 0); least = Math.max(0, most); rise = Math.min(rise, least); lift = Math.min(lift, least - rise); }
    // And over a crest it does not break off, but bends into what is asked, as quickly as the keys act.
    const bend = (to: number): number => Math.min(most, to + Math.max(0, Math.min(held, dot(round.motion, up) - to)) * left);
    if (rise + lift >= least) return along(flat, 1, up, bend(rise + lift));
    // Only the key for down goes into it: that ends, and the rest stays as it is.
    if (rise >= least) return along(flat, 1, up, bend(least));
    const goal = rise + Math.max(0, lift), steep = Math.atan2(least, level), turned = steep - Math.atan2(goal, level), part = Math.max(0, Math.cos(turned));
    const goes = Math.min(level, Math.hypot(level, goal) * (part + (1 - part) * (1 - smooth(TURNS[0], TURNS[1], turned))) * Math.cos(steep)), share = level > 1e-6 ? goes / level : 0;
    return along(flat, share, up, bend(least > 0 ? least * share : least));
}
