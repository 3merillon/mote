/**
 * WHY: the real Earth beside the worlds made from a seed (`?world=earth`). Its heights and its climate come from measured maps in
 * one file, made by scripts/earth.py, which says where they come from. What is finer than the map, some 11 km, is made as in
 * every other world. This file reads the maps and says where on the globe a place lies; src/gpu/earth.ts hands them to the card.
 */
import type { Vec3 } from '../camera.ts';

export const WIDE = 3600, HIGH = 1800;          // heights, a tenth of a degree each
export const WIDE_AIR = 720, HIGH_AIR = 360;    // climate, half a degree

/** The home beach lies where it always did, 20.8 degrees north. The Earth is turned until the shore there is one that looks south-west too, with
 * mountains behind it: Olowalu on Maui, 156.6 west. World longitudes run west, so `turnedDegrees` less one of them is ours, in degrees. */
const HOME = -156.605;
const turnedDegrees = Math.atan2(-0.91221885, -0.20453335) * 180 / Math.PI + HOME;
/** The same in radians, for the shaders. */
export const turned = turnedDegrees * Math.PI / 180;

export interface Place { up: Vec3; east: Vec3 }
/** Degrees north and east. */
export function placeOf(lat: number, lon: number): Place {
    const a = lat * Math.PI / 180, b = (turnedDegrees - lon) * Math.PI / 180;
    return { up: [Math.cos(a) * Math.cos(b), Math.sin(a), Math.cos(a) * Math.sin(b)], east: [Math.sin(b), 0, -Math.cos(b)] };
}
export function whereIs(up: Vec3): { lat: number; lon: number } {
    const lon = turnedDegrees - Math.atan2(up[2], up[0]) * 180 / Math.PI;
    return { lat: Math.atan2(up[1], Math.hypot(up[0], up[2])) * 180 / Math.PI, lon: ((lon + 540) % 360 + 360) % 360 - 180 };
}

export interface Maps {
    /** Sign and root of the metres above the sea. */
    readonly heights: Float32Array;
    /** Root of the metres by which the land strays from them; half as many each way. */
    readonly roughness: Float32Array;
    /** How dry; warmth of the year and of the warmest month at the height of the sea, from -40 to 40 degrees. 0 to 255 each. */
    readonly climate: readonly [Uint8Array, Uint8Array, Uint8Array];
}

let maps: Maps | undefined;

function unpack(data: Uint8Array, from: number, wide: number, high: number): Int32Array {
    const count = wide * high, out = new Int32Array(count);
    for (let i = 0; i < count; i++) {
        const u = data[from + i]! | data[from + count + i]! << 8;
        const left = i % wide ? out[i - 1]! : 0;
        const above = i >= wide ? out[i - wide]! : 0;
        const corner = i % wide && i >= wide ? out[i - wide - 1]! : 0;
        out[i] = left + above - corner + (u & 1 ? -(u + 1) / 2 : u / 2);
    }
    return out;
}

/** Fetched for this world only. */
export async function loadMaps(): Promise<Maps> {
    if (maps) return maps;
    const answer = await fetch(new URL('./earth.bin', import.meta.url));
    if (!answer.ok || !answer.body) throw new Error('the map of the Earth did not come');
    // A server may have unpacked it on the way already.
    const raw = new Uint8Array(await answer.arrayBuffer());
    const data = raw[0] === 0x1f && raw[1] === 0x8b
        ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : raw;
    const land = WIDE * HIGH, air = WIDE_AIR * HIGH_AIR;
    if (data.length !== 2 * land + land / 2 + 6 * air) throw new Error('the map of the Earth came in a wrong size');
    const byte = (k: number) => Uint8Array.from(unpack(data, 2 * land + land / 2 + 2 * k * air, WIDE_AIR, HIGH_AIR));
    maps = {
        heights: Float32Array.from(unpack(data, 0, WIDE, HIGH), (v) => v / 8),
        roughness: Float32Array.from(unpack(data, 2 * land, WIDE / 2, HIGH / 2), (v) => v / 6),
        climate: [byte(0), byte(1), byte(2)],
    };
    return maps;
}

/** Of the map alone, in straight lines between its points: `v` at a place, as the card reads it. */
function between(v: ArrayLike<number>, wide: number, high: number, up: Vec3): number {
    const { lat, lon } = whereIs(up);
    const x = (lon + 180) / 360 * wide - 0.5, y = Math.max(0, Math.min(high - 1.001, (90 - lat) / 180 * high - 0.5));
    const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
    const at = (k: number, l: number) => v[l * wide + (k + wide) % wide]!;
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
}
export function heightOf(up: Vec3): number {
    const v = maps ? between(maps.heights, WIDE, HIGH, up) : 0;
    return v * Math.abs(v);
}
export function climateOf(up: Vec3): { dry: number; year: number; warmest: number } {
    const of = (k: 0 | 1 | 2) => maps ? between(maps.climate[k], WIDE_AIR, HIGH_AIR, up) / 255 : 0.5;
    return { dry: of(0), year: of(1) * 80 - 40, warmest: of(2) * 80 - 40 };
}
