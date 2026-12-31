/**
 * WHY: what the light and the air must know of a world that somebody has dug great holes into, or put mountains on that reach out of its air. A valley may be judged by heights over the ground, and the sky over it
 * is whole. Neither holds where half the world is gone. So the card is told of the few largest shapes, as balls: there light and air go by them (sky-cones.wgsl, air-inside.wgsl). And the
 * air is told how much of the land is left (gas.ts).
 */
import type { Vec3 } from '../camera.ts';
import { constant } from '../gpu/layout.ts';
import { COMMON, shaderText } from '../gpu/programs.ts';
import { gap } from '../vectors.ts';
import { WHOLE, holdOf, type Hold } from './gas.ts';
import { read } from './shapes.ts';

export const MOST_GREAT = constant(COMMON, 'MOST_GREAT');
export const MOST_SINKS = constant(COMMON, 'MOST_SINKS');
/** Metres. A smaller hole is a valley to the light of the sky, and as such it is worked out better. */
export const GREAT = 50000;

export interface Greats {
    /** For each its middle, kilometres from the middle of the world, and its radius: below zero where ground was put. The largest first. */
    readonly balls: Float32Array;
    readonly count: number;
    /** How much of the land is still there, for the air. The card is told of the largest few alone, and by those there was air as over a whole world when a hundred bites had taken it away to the last stone. */
    readonly hold: Hold;
    /** How much of the sun a place inside the world or behind it has, by the shapes alone: 0 to 1. For the eye, which gets used to the dark. */
    readonly sunAt: (p: Vec3, sun: Vec3) => number;
    /** The great shapes as balls, for `groundAt`. */
    readonly shapes: readonly Ball[];
}
export const NONE_GREAT: Greats = { balls: new Float32Array(4 * MOST_GREAT), count: 0, hold: WHOLE, sunAt: () => 0, shapes: [] };

/** `cut`: its radius as it was given, where `radius` leaves out what hard ground kept. */
export interface Ball { readonly at: Vec3; readonly radius: number; readonly ground: boolean; readonly cut?: number }
/** The great ones among the first `count` shapes. */
export function greatOnes(bytes: ArrayBuffer, count: number): Greats {
    const found: Ball[] = [];
    let deepest = 0;
    for (let n = 0; n < count; n++) {
        const s = read(bytes, n), most = Math.max(s.radius, s.end);
        if (!s.ground && !s.keeps && most > PIT) deepest = Math.max(deepest, WORLD - Math.min(Math.abs(Math.hypot(...s.at) - s.radius), Math.abs(Math.hypot(...s.at.map((v, i) => v + s.to[i]!)) - s.end)));
        if (most < GREAT || s.keeps) continue;
        // A stroke is a row of them.
        const long = Math.hypot(...s.to), many = Math.max(1, Math.ceil(long / (0.6 * most)));
        for (let k = 0; k <= (long > 0 ? many : 0); k++) {
            const radius = s.radius + (s.end - s.radius) * k / many;
            // Hard ground keeps some of it.
            if (radius >= GREAT) found.push({ at: s.at.map((v, i) => v + s.to[i]! * k / many) as Vec3, radius: radius * (1 - 0.5 * s.hold), ground: s.ground, cut: radius });
        }
    }
    // Thick air does not follow the floor of a pit deeper than any sea, or its walls lie behind four times the air of the land round it.
    const x = Math.min(1, Math.max(0, (deepest - PIT) / PIT)), pit = x * x * (3 - 2 * x);
    if (found.length === 0) return pit > 0 ? { ...NONE_GREAT, hold: { land: 1, drained: pit } } : NONE_GREAT;
    // A hundred bites at one place are one hole.
    const kept: typeof found = [];
    for (const one of [...found].sort((a, b) => b.radius - a.radius)) {
        if (kept.length === MOST_GREAT) break;
        if (!kept.some((k) => k.ground === one.ground && gap(k.at, one.at) + 0.9 * one.radius < k.radius)) kept.push(one);
    }
    const balls = new Float32Array(4 * MOST_GREAT);
    kept.forEach(({ at, radius, ground }, k) => balls.set([...at.map((v) => v / 1000), (ground ? -radius : radius) / 1000], 4 * k));
    // Counted for whoever asks: of what is still to come (`Edits.sinks`) nobody does, and it takes some milliseconds.
    let hold: Hold | null = null;
    const counted = (): Hold => { const { land, drained } = holdOf(landGone(found)); return { land, drained: Math.max(drained, pit) }; };
    return { balls, count: kept.length, get hold() { return hold ??= counted(); }, sunAt: (p, sun) => sunAt(found, p, sun), shapes: found };
}
/**
 * Where the ground round great shapes sinks or rises with them. None may be missing: a year written in heaps is thirty strokes, and the largest sixteen balls of it are a digit and a half. They need not be told apart
 * either, so one stands for all that lie close beside it.
 */
export interface Sinks { readonly balls: Float32Array; readonly count: number }
export const NO_SINKS: Sinks = { balls: new Float32Array(4 * MOST_SINKS), count: 0 };
const BESIDE = 0.6;             // of the radius of the larger one: what lies within 1.8 of all has to be within 1.8 of those that are left, or nearly
export function sinksOf(shapes: readonly Ball[]): Sinks {
    const kept: { at: Vec3; cut: number }[] = [];
    for (const one of shapes.map((s) => ({ at: s.at, cut: s.cut ?? s.radius })).sort((a, b) => b.cut - a.cut)) {
        if (kept.length === MOST_SINKS) break;
        if (!kept.some((k) => gap(k.at, one.at) < BESIDE * k.cut)) kept.push(one);
    }
    if (kept.length === 0) return NO_SINKS;
    const balls = new Float32Array(4 * MOST_SINKS);
    kept.forEach(({ at, cut }, k) => balls.set([...at.map((v) => v / 1000), cut / 1000], 4 * k));
    return { balls, count: kept.length };
}
export const WORLD = constant(shaderText('field'), 'RADIUS');
const PIT = 15000;              // metres under the sea: no land that was always there lies so deep

/** Whether there is ground at a place: the last shape there says so. And how many holes it lies in. */
export function groundAt(shapes: readonly Ball[], p: Vec3): boolean {
    for (let n = shapes.length - 1; n >= 0; n--) if (gap(shapes[n]!.at, p) < shapes[n]!.radius) return shapes[n]!.ground;
    return true;
}
const SPREAD = 0.7548776662;    // for how far out: with the golden ratio, which the ways below turn by, all places would lie on a few sheets
/** Ways spread evenly over a ball. */
export const way = (i: number, all: number): Vec3 => { const y = 1 - (2 * i + 1) / all, r = Math.sqrt(1 - y * y), turn = 2.39996323 * i; return [r * Math.cos(turn), y, r * Math.sin(turn)]; };
/**
 * The share of the world's volume that is missing. Asked at places spread evenly through all of it; but those are too few to see a hole of a thousandth, so small ones are asked for by themselves: at places in each hole, each
 * counted by how many holes it lies in, or two that overlap would count twice.
 */
function landGone(shapes: readonly Ball[]): number {
    const most = Math.min(2000, Math.ceil(4e5 / shapes.length));
    let missing = 0;
    for (let i = 0; i < most; i++) if (!groundAt(shapes, way(i, most).map((v) => v * WORLD * ((i * SPREAD) % 1) ** (1 / 3)) as Vec3)) missing++;
    const all = missing / most;
    if (all > 0.03) return all;
    // Of hundreds of holes only some are asked, spread through the list, or each bite of a long evening took a tenth of a second.
    const holes = shapes.filter((s) => !s.ground), each = Math.max(8, Math.min(200, Math.ceil(6e4 / shapes.length ** 2))), leaps = Math.max(1, Math.ceil(holes.length / 100));
    let sum = 0;
    for (let n = 0; n < holes.length; n += leaps) {
        const hole = holes[n]!;
        let part = 0;
        for (let i = 0; i < each; i++) {
            const off = hole.radius * ((i * SPREAD) % 1) ** (1 / 3), p = way(i, each).map((v, k) => hole.at[k]! + v * off) as Vec3;
            if (Math.hypot(...p) < WORLD && !groundAt(shapes, p)) part += 1 / shapes.reduce((count, s) => count + Number(!s.ground && gap(s.at, p) < s.radius), 0);
        }
        sum += part / each * (hole.radius / WORLD) ** 3 * leaps;
    }
    const x = Math.min(1, Math.max(0, (all - 0.005) / 0.025)), part = x * x * (3 - 2 * x);
    return Math.min(1, sum + (all - sum) * part);
}
/**
 * From places round `p`, as far apart as a shadow's edge may be wide, along the sun's light until it is out of the world. Light that passes the world by counts where there is no land under it at the edge. Over land it is
 * the day and the dusk of any world, and with it one hole on the far side made each evening ten times too dark.
 */
function sunAt(shapes: readonly Ball[], p: Vec3, sun: Vec3): number {
    let free = 0;
    for (let i = 0; i < LOOKS; i++) {
        const from = p.map((v, k) => v + 250000 * way(i, LOOKS)[k]!) as Vec3, b = from.reduce((sum, v, k) => sum + v * sun[k]!, 0), d = b * b - Math.hypot(...from) ** 2 + WORLD * WORLD;
        const near = d > 0 ? Math.max(0, -b - Math.sqrt(d)) : 0, far = d > 0 ? -b + Math.sqrt(d) : 0, on = (t: number): Vec3 => from.map((v, c) => v + sun[c]! * t) as Vec3;
        let open = true;
        if (far > near) for (let k = 0; open && k < 24; k++) open = !groundAt(shapes, on(near + (far - near) * (k + 0.5) / 24));
        else { const by = on(Math.max(0, -b)), down = 0.995 * WORLD / Math.hypot(...by); open = !groundAt(shapes, by.map((v) => v * down) as Vec3); }
        if (open) free++;
    }
    return free / LOOKS;
}
const LOOKS = 7;
