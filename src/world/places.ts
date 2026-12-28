/**
 * WHY: starting positions for different climates and rock types. Use ?at=granite or mote.go("granite").
 */
import type { Vec3 } from '../camera.ts';

/** `at`: as a direction from the middle of the world. `look`: the compass bearing one faces there, degrees. */
export interface Place { readonly at: Vec3; readonly look?: number }

export const PLACES = {
    start: { at: [0.2, 0.6, -0.8] },
    valley: { at: [0.20238846, 0.58954248, -0.78197095], look: -74 },
    cliff: { at: [-0.60213249, -0.27416419, -0.74984696], look: 200 },
    lowland: { at: [0.03669054, -0.5839467, -0.81096242], look: 170 },
    dry: { at: [-0.13512302, 0.59875745, 0.78944999], look: -52 },
    rainforest: { at: [-0.84649404, 0.03150679, -0.53146511], look: 5 },
    desert: { at: [-0.76021058, 0.32751266, -0.56108406], look: 100 },
    alps: { at: [0.01790111, 0.70770679, -0.70627945], look: 135 },
    /** Six kinds of rock (rocks.ts), each where it stands bare. Granite: a slab under map lichen, split along its joints. */
    granite: { at: [0.87933946, 0.45802882, 0.13027556], look: -90 },
    /** Folded bands, light and dark. */
    gneiss: { at: [-0.71628302, -0.66048713, 0.22515637], look: 180 },
    /** Scree of flat, sharp pieces, a few strangers among them. */
    slate: { at: [0.87372, -0.15996, -0.45938], look: 60 },
    /** Pale and pitted, with orange lichen on it. */
    limestone: { at: [0.72434923, -0.05607199, 0.68714927], look: 180 },
    /** A bedded wall with snow at its foot. */
    sandstone: { at: [-0.09201737, -0.14396982, -0.98529462], look: -90 },
    basalt: { at: [-0.38461329, 0.20894975, -0.89911769], look: 180 },
    /** Granite boulders with caps of snow, 3,360 m up. */
    snowfield: { at: [-0.54391, -0.68065, 0.49078], look: 60 },
} satisfies Record<string, Place>;

/** By name; or any direction, as three numbers. */
export function placeOf(name: string): Place | undefined {
    const named = (PLACES as Record<string, Place>)[name];
    if (named) return named;
    const at = name.split(',').map(Number);
    return at.length === 3 && at.every(Number.isFinite) && Math.hypot(...at) > 0 ? { at: at as unknown as Vec3 } : undefined;
}

/**
 * Where one looks first at a place: to its bearing, or as at the start. There it is along one line, a little below the horizon; anywhere else that same line points up into the sky or
 * down at the feet, so it is laid down on the ground and lowered by as much as there.
 */
export function gaze({ at, look }: Place): Vec3 {
    if (look !== undefined) return bearing(at, look);
    const flat = (line: Vec3, place: Vec3): { along: Vec3; up: Vec3; level: number; rise: number } => {
        const l = Math.hypot(...place), up = place.map((v) => v / l) as Vec3, rise = line[0] * up[0] + line[1] * up[1] + line[2] * up[2], way = line.map((v, k) => v - up[k]! * rise) as Vec3;
        return { along: way, up, level: Math.hypot(...way), rise };
    };
    const start = flat([30, 8, 20], PLACES.start.at as unknown as Vec3), here = flat([30, 8, 20], at), { along, up, level } = here.level > 5 ? here : flat([20, 8, -30], at);
    return along.map((v, k) => v / level * start.level + up[k]! * start.rise) as Vec3;
}

/** 100 m level over the ground there, towards a compass bearing. North is the axis of the world, y. */
export function bearing(at: Vec3, degrees: number): Vec3 {
    const long = Math.hypot(...at), [x, y, z] = at.map((v) => v / long) as [number, number, number], side = Math.hypot(x, z) || 1, a = degrees * Math.PI / 180;
    const east: Vec3 = [z / side, 0, -x / side], north: Vec3 = [-y * x / side, side, -y * z / side];
    return east.map((v, k) => 100 * (v * Math.sin(a) + north[k]! * Math.cos(a))) as Vec3;
}
