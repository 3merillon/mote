/**
 * WHY: a texel of the sun's view must stay where it is over the ground, also while the sun goes its way and the axes of the view turn with it. Else the edges of all shadows are cut into other texels in every frame, and
 * creep. So the axes turn as little as they can, and the grid is carried along until it lies as before over one place, `still`, that somebody looks at.
 */
import type { Vec3 } from '../camera.ts';
import { cross, dot, gap, square, unit } from '../vectors.ts';

/** How the sun stands for a level: towards it, the two axes across, and what to add to a place along each, metres. */
export interface Stand { readonly sun: Vec3; readonly right: Vec3; readonly up: Vec3; readonly across: number; readonly along: number }

/** For the sun as it is now, from how it stood before. */
export function standing(was: Stand | null, still: Vec3, sun: Vec3): Stand {
    if (!was) { const right = unit(cross(Math.abs(sun[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0], sun)); return { sun: [...sun], right, up: cross(sun, right), across: 0, along: 0 }; }
    if (gap(was.sun, sun) === 0) return was;
    const right = square(was.right, sun), up = cross(sun, right);
    return { sun: [...sun], right, up, across: was.across + dot(still, was.right) - dot(still, right), along: was.along + dot(still, was.up) - dot(still, up) };
}
/** Where a place is on the grid, metres across, along, and towards the sun. */
export const onGrid = (s: Stand, p: Vec3): Vec3 => [dot(p, s.right) + s.across, dot(p, s.up) + s.along, dot(p, s.sun)];
