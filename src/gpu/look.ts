/**
 * WHY: what may be turned while looking, what is asked of a frame and what it tells of itself: the words the renderer (frame.ts) and the page have in common. Who only names a setting reads this and none of the passes.
 */
import type { Vec3, View } from '../camera.ts';

/** What may be turned while looking. Every one has a console lever or a key (src/levers.ts), but for `plain`, which the marbles and the checks turn. */
export interface Look {
    /** Footprint of a splat, in spacings. */
    radius: number;
    /** Pages are thinned until splats are this many pixels apart. */
    spacing: number;
    /** Splats with a larger radius, in pixels, are drawn by the triangle hardware. */
    widest: number;
    /** Reach of the filter that blends neighbouring splats, pixels. */
    blend: number;
    /** Towards the sun. */
    sun: Vec3;
    /** A sun that nothing hides, and no air: for the marbles, and for checks of shape and colour. */
    plain: boolean;
    shadows: boolean;
    /** Ground that rises around a place hides some of the sky. */
    skyline: boolean;
    /** Dust in the air, times what is usual. */
    haze: number;
    /** Light thrown back by the ground, times what is true. */
    bounce: number;
    /** Coloured ground bounce from surrounding terrain albedo and two-surface multi-bounce sky ambient. */
    colouredBounce: boolean;
    /** How soft shadows are, times what the breadth of the sun makes them. They are the softer the further off what throws them is. */
    softness: number;
    /** How wet the open ground is, 0 to 1. Of itself, from the rain, where it is null. */
    wet: number | null;
    /** A lamp beside the eye, for hollows no sky shines into: 1 is as bright as usual. Out unless somebody switches it on, for nothing about the light may hang on where the eye is. */
    lantern: number;
    /** The air for twelve bands of light. Off: for red, green and blue alone, as it was before: src/lighting.ts. */
    bands: boolean;
    /** How light becomes a picture: 1 along AgX, 0 along the curve before it, and what lies between. */
    tone: number;
    /** How much of the contrast and colour that AgX takes away is given back, 0 to 1. */
    punch: number;
    /** How far the darkest tones are lifted, 0 to 1.5: what lies in shade shows more, what is bright stays as it is. */
    open: number;
    /** Brightness of the picture, on top of what the eye gets used to. */
    exposure: number;
    /** Draw every page and every splat, whatever the pixels can use. */
    everything: boolean;
    showPages: boolean;
    /** A sky that cannot be mistaken for ground. */
    magenta: boolean;
    closing: boolean;
    filter: boolean;
    /** Detail slides in. Off: it switches at once. */
    slide: boolean;
    /** Ground cells may look this many pixels wide. */
    detail: number;
    /** Families of bricks made in a frame, at most. */
    build: number;
    /** Count what each change of detail does to the picture. Draws everything twice. */
    pops: boolean;
    /** Smoothing over time: anti-aliasing, and the upscaler when fewer lines are drawn than shown. Off: a plain stretch. */
    upscale: boolean;
    /** 0 to 1: how far ground and splats are made for the pixels shown rather than the fewer drawn, while upscaling. At 1
     * the ground is the same whatever is drawn, and the upscaler gathers its detail over a few frames; at 0 it is made for
     * the pixels drawn, cheaper and as soft as a stretch. */
    shownDetail: number;
}

export const DEFAULT_LOOK: Readonly<Look> = {
    radius: 1.1, spacing: 1, widest: 96, blend: 0.35, sun: [-0.52, 0.66, -0.54],
    everything: false, showPages: false, magenta: false, closing: true, filter: true,
    slide: true, detail: 1.5, build: 384, pops: false, upscale: true, shownDetail: 1,
    plain: false, shadows: true, skyline: true, haze: 1, bounce: 1, colouredBounce: true, softness: 1, wet: null, lantern: 0, bands: true, tone: 0, punch: 0.6, open: 0, exposure: 1,
};

/** Where rays look for the ground: down from `at`, and down along the way. */
export interface Feet {
    at: Vec3; down: Vec3;
    /** Level direction of travel, and how fast that goes round the world, radians a second. */
    course?: Vec3; arc?: number;
    /** Or straight on, metres a second, with no `arc`: deep inside the world. */
    straight?: number;
    /** How fast the eye climbs, by how much of the way to the next one the points along the way are moved, and whatever the one who asks wants back with the answer. */
    rise?: number; phase?: number; way?: { r: number; up: Vec3; rise: number; level: number; course: Vec3; straight: boolean };
}

/** A place in the picture, 0 to 1 from its left and from its top. */
export type Spot = readonly [number, number];
export const MIDDLE: Spot = [0.5, 0.5];
/** The way from the eye through a place in the picture. It is as long as takes it one metre away from the plane of the eye. */
export function wayThrough({ right, up, ahead, fov }: View, [x, y]: Spot, wide: number): Vec3 {
    const high = Math.tan(0.5 * fov), a = (2 * x - 1) * high * wide, b = (1 - 2 * y) * high;
    return ahead.map((v, k) => v + a * right[k]! + b * up[k]!) as Vec3;
}

/** What a place in the picture shows, as somebody who points there wants it. */
export interface Aim {
    /** The place on the ground, metres from the middle of the world, and how the ground faces there. */
    readonly at: Vec3; readonly normal: Vec3;
    /** Which place in the picture that was. */
    readonly on: Spot;
    /** From where one looked, which way, and how far it was. */
    readonly eye: Vec3; readonly ahead: Vec3; readonly away: number;
    /** The number of the piece it lies on, or 0: on the ground (loose.ts). */
    readonly piece: number;
    /** What `Aiming.version` said of the picture it was found in. */
    readonly version: number;
}
/** Who asks for that in every frame. `on`: where in the picture. */
export interface Aiming { on(): Spot; version(): number; hear(aim: Aim | null): void }

export interface Drawn {
    splats: number; pages: number; blocks: number;
    /** Splats so wide that the triangle hardware drew them. */
    wide: number;
    /** Pages on screen whose cells look too large, and how many times too large the worst is. */
    late: number; worst: number;
}
export interface Meter {
    /** Pixels filled from a neighbour, and pixels where none was found, in one frame. */
    gaps: number; open: number;
}
/**
 * What the last change of detail did to the picture, in steps of 255: all but one in a thousand changed less than
 * `patch` (means of 4 x 4 pixels) and `p999` (single pixels). `largest` is the worst patch.
 */
export interface Pops { patch: number; p999: number; largest: number }
