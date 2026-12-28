/**
 * WHY: starting positions for different climates and rock types. Use ?at=granite or mote.go("granite").
 */
import type { Vec3 } from '../camera.ts';

/** `at`: as a direction from the middle of the world. `look`: the compass bearing one faces there, degrees. */
export interface Place { readonly at: Vec3; readonly look?: number; readonly hours?: number; readonly survey?: { ground: number; above: number; pitch: number } }

export const PLACES = {
    start: { at: [0.2, 0.6, -0.8] },
    valley: { at: [0.20238846, 0.58954248, -0.78197095], look: -74 },
    cliff: { at: [-0.60213249, -0.27416419, -0.74984696], look: 200 },
    lowland: { at: [0.03669054, -0.5839467, -0.81096242], look: 170 },
    dry: { at: [-0.13512302, 0.59875745, 0.78944999], look: -52 },
    rainforest: { at: [-0.84649404, 0.03150679, -0.53146511], look: 5 },
    desert: { at: [-0.76021058, 0.32751266, -0.56108406], look: 100 },
    alps: { at: [0.01790111, 0.70770679, -0.70627945], look: 135 },
    // Surveyed around 64 nearby spots, ordered by stable ID. See mote.relocate().
    granite: { survey: { ground: 6372197.496998787, above: 0, pitch: -0.15 }, at: [0.9928522706031799, 0.0992809534072876, -0.06623847037553787], look: 134, hours: 16.2 },
    gneiss: { survey: { ground: 6372596.869480132, above: 26, pitch: -0.45 }, at: [0.3150303363800049, 0.186448335647583, 0.9305872917175293], look: 86, hours: 16.2 },
    slate: { survey: { ground: 6371524.963665009, above: 0, pitch: -0.15 }, at: [0.33828598260879517, 0.3272618055343628, -0.8823050260543823], look: 54, hours: 15.8 },
    limestone: { survey: { ground: 6372264.796367644, above: 0, pitch: -0.15 }, at: [0.9456245303153992, -0.28511786460876465, 0.1565311700105667], look: 104, hours: 15.8 },
    sandstone: { survey: { ground: 6371000.018743515, above: 0, pitch: -0.15 }, at: [-0.21522393822669983, -0.35234880447387695, -0.9107847809791565], look: 179, hours: 15.8 },
    basalt: { survey: { ground: 6372585.151029587, above: 0, pitch: -0.15 }, at: [0.6203383207321167, 0.607410192489624, -0.49621886014938354], look: -176, hours: 8.6 },
    syenite: { survey: { ground: 6372153.2612810135, above: 0, pitch: -0.15 }, at: [0.8809196352958679, 0.3220090866088867, -0.3468293845653534], look: 91, hours: 16.2 },
    serpentinite: { survey: { ground: 6371499.441438674, above: 0, pitch: -0.15 }, at: [-0.9334561228752136, 0.2891641855239868, -0.21223518252372742], look: -169, hours: 8.3 },
    shale: { survey: { ground: 6371608.800008773, above: 0, pitch: -0.15 }, at: [0.47417739033699036, 0.3146566152572632, 0.8222814798355103], look: -116, hours: 8.3 },
    dolomite: { survey: { ground: 6372109.75373459, above: 0, pitch: -0.15 }, at: [-0.9075577259063721, -0.41287827491760254, 0.07661948353052139], look: -122, hours: 8.3 },
    redbeds: { survey: { ground: 6372848.143606186, above: 225, pitch: -0.32 }, at: [0.8997342586517334, 0.43004870414733887, 0.0744071826338768], look: -26, hours: 8.6 },
    andesite: { survey: { ground: 6372353.448732375, above: 0, pitch: -0.15 }, at: [-0.8596793413162231, 0.5000678300857544, 0.10432443767786026], look: 24, hours: 15.8 },
    organpipe: { survey: { ground: 6372040.967739105, above: 26, pitch: -0.162 }, at: [-0.7572317123413086, -0.17748524248600006, 0.6285690069198608], look: 131, hours: 16 },
    marl: { survey: { ground: 6373190.703992845, above: 27, pitch: -0.13 }, at: [-0.7033020853996277, -0.42928609251976013, -0.5666387677192688], look: 162, hours: 16 },
    ironstone: { survey: { ground: 6371141.270216942, above: 48, pitch: -0.29 }, at: [0.9769731063276232, 0.052381822848218317, 0.20683252681252162], look: 67, hours: 16 },
    travertine: { survey: { ground: 6373151.110332489, above: 36, pitch: -0.19 }, at: [-0.20222825980505352, 0.28798844196852735, 0.9360375997943459], look: 223, hours: 8.5 },
    oldiron: { survey: { ground: 6373378.082952499, above: 17, pitch: -0.43 }, at: [0.9691723585128784, 0.0015445947647094727, 0.2463785856962204], look: 233, hours: 8.2 },
    hatch: { survey: { ground: 6372200.982446779, above: 1.75, pitch: -0.2508000000000001 }, at: [0.992869192974565, 0.0972693481519082, -0.06891617772438495], look: 90.33931746133203, hours: 16.200000000000003 },
    contact: { survey: { ground: 6371820.945585251, above: 10300, pitch: -1.16 }, at: [-0.8983997702598572, -0.37955331802368164, -0.2209457904100418], look: 34, hours: 13 },
    folds: { survey: { ground: 6371735.335531235, above: 10300, pitch: -1.16 }, at: [0.8994103670120239, -0.40999770164489746, 0.15153492987155914], look: 34, hours: 13 },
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
