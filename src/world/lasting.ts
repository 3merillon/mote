/**
 * WHY: what a show does to the world is gone at the next visit, and what a hand did is there again if somebody has it saved. In the picture both are shapes in one list, and there nothing tells them apart: a crater from
 * a show swallowed the heap below it, the list forgot the heap for good, and at the next visit the crater was gone and the heap was not back. So here stands what is a hand's own, and what of it must not be forgotten.
 */
import { constant } from '../gpu/layout.ts';
import { shaderText } from '../gpu/programs.ts';
import { KIND, PASSING, SHAPE_BYTES, read } from './shapes.ts';

const WORDS = SHAPE_BYTES / 4;
const ROOT_CELL = constant(shaderText('field'), 'ROOT_CELL'), FIELD_HALF = constant(shaderText('edits'), 'FIELD_HALF'), TAKES_TO = constant(shaderText('edits'), 'TAKES_TO');
const LOOKS = 4e6;      // so many pairs are asked about at once, at most. Then all stay

/** Is any of the first `count` a hand's own? */
export function anyLasting(all: ArrayBuffer, count: number): boolean {
    const words = new Uint32Array(all);
    for (let n = 0; n < count; n++) if ((words[n * WORDS + KIND]! & PASSING) === 0) return true;
    return false;
}

/** Those of the first `count` that are a hand's own, in their order. There can be a million of them, and somebody may be digging meanwhile: so one look at each, and what lies side by side goes over in one piece. */
export function lasting(all: ArrayBuffer, count: number): ArrayBuffer {
    const words = new Uint32Array(all), runs: [number, number][] = [];
    let from = 0, kept = 0;
    for (let n = 0; n <= count; n++) {
        if (n < count && (words[n * WORDS + KIND]! & PASSING) === 0) continue;
        if (n > from) { runs.push([from, n]); kept += n - from; }
        from = n + 1;
    }
    if (runs.length === 0) return new ArrayBuffer(0);
    if (runs.length === 1) return all.slice(runs[0]![0] * SHAPE_BYTES, runs[0]![1] * SHAPE_BYTES);
    const some = new Uint8Array(kept * SHAPE_BYTES), bytes = new Uint8Array(all);
    let at = 0;
    for (const [a, b] of runs) { some.set(bytes.subarray(a * SHAPE_BYTES, b * SHAPE_BYTES), at); at += (b - a) * SHAPE_BYTES; }
    return some.buffer;
}

/**
 * Nobody holds these any more: `used` has no bit for them, among the first `count` of the `shown` in the list. Which of them have to stay all the same? A hand's own that lies near enough to anything of a show for that to have had
 * a part in it, before it or after it. What the card threw out it threw out by the brick of the shape's first level, so near is: both touch such a brick.
 */
export function lent(all: ArrayBuffer, shown: number, count: number, used: Uint32Array): (n: number) => boolean {
    const words = new Uint32Array(all), shows: { at: readonly number[]; reach: number }[] = [];
    let idle = 0;
    for (let n = 0; n < shown; n++) {
        if ((words[n * WORDS + KIND]! & PASSING) !== 0) { const s = read(all, n); shows.push({ at: s.at, reach: reachOf(s) }); }
        else if (n < count && (used[n >> 5]! & (1 << (n & 31))) === 0) idle++;
    }
    return (n) => {
        if (shows.length === 0 || (words[n * WORDS + KIND]! & PASSING) !== 0) return false;
        if (shows.length * idle > LOOKS) return true;
        const s = read(all, n), reach = reachOf(s) + 2 * (Math.sqrt(3) * FIELD_HALF + TAKES_TO) * ROOT_CELL / 2 ** s.first;
        return shows.some((o) => Math.hypot(o.at[0]! - s.at[0], o.at[1]! - s.at[1], o.at[2]! - s.at[2]) < reach + o.reach);
    };
}
/** No part of it lies further from its first end, metres, nor of what it lends its colour to. */
const reachOf = (s: { readonly to: readonly number[]; readonly radius: number; readonly end: number }): number => 1.6 * Math.max(s.radius, s.end) + Math.hypot(...s.to);
