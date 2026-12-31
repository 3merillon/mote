/**
 * WHY: what rock hides of the sun from the gas of a broken world is worked out for all of the world at once, into cells (gas-shade.wgsl). The sun's own view knows it in every frame, but that is far more than a frame
 * should spend on it, and nobody would see a difference. So here it is decided when the cells are made anew, how they lie then, and how the picture goes over from what they were to what they are.
 */
import type { Vec3 } from '../camera.ts';
import { gap } from '../vectors.ts';
import { standing, type Stand } from './sun-stand.ts';

const WIDE = 2 ** 24;               // metres across all cells: the world, and what was put on it
const DEEP = 1.7e7;                 // and along the light
const TURNS = 0.002;                // radians the sun may turn before they are made again
const LEAPS = 0.02;                 // and from here on it was set anew, or is being dragged: nothing of what they were holds
const YOUNG = 40;                   // frames after a change in which new ground comes in from far off. So long they are made again as often as every
const OFTEN = 10;                   // so many frames if any did, and later on every
const SELDOM = 40;
const COMES = 0.8;                  // seconds in which the first light comes into the gas
const LAND_GOES = 0.5, SUN_GOES = 0.12;     // seconds from one to the next: land that is gone takes its shade along by and by, and the sun goes in small steps

/** What they hang on: where the sun stands, how many bricks have been made, and how often somebody has dug. */
export interface Lights { readonly sun: Vec3; readonly made: number; readonly dug: number }

export class GasShade {
    /** What the shaders are told: `Frame.gas_sides`, `air_shade`, `air_turn` and `air_was`. */
    readonly sides = new Float32Array(12);
    shade = 0;
    turn = 1;
    was = -1;
    /** They are to be made in this frame, once the sun's view is drawn. */
    due = false;
    private last: Lights | null = null;
    private stand: Stand | null = null;
    private age = 0;
    private young = 0;
    private over = 0;

    /** Another world is there, or one without great holes. */
    forget(): void { this.last = this.stand = null; this.shade = 0; this.due = false; }

    /** Once a frame. `of`: null where there is nothing to work out. */
    follow(of: Lights | null, seconds: number): void {
        if (!of) { this.forget(); return; }
        const { last } = this, step = Math.min(0.1, seconds), turned = last ? gap(of.sun, last.sun) : LEAPS, dug = last?.dug !== of.dug;
        this.shade = last ? Math.min(1, this.shade + step / COMES) : 0;
        this.young = dug ? YOUNG : this.young - 1;
        if (!dug && turned < TURNS && (++this.age < (this.young > 0 ? OFTEN : SELDOM) || last?.made === of.made)) { this.turn = Math.min(1, this.turn + step / Math.max(this.over, 1e-3)); return; }
        this.over = turned >= LEAPS ? 0 : dug || turned < 1e-6 ? LAND_GOES : SUN_GOES;
        this.was = this.over > 0 && this.shade > 0 ? this.turn : -1;
        this.turn = this.was < 0 ? 1 : 0;
        this.stand = standing(turned >= LEAPS ? null : this.stand, [0, 0, 0], of.sun);
        const { right, up, sun } = this.stand;
        this.sides.set([...right.map((v) => v / WIDE), 0.5, ...up.map((v) => v / WIDE), 0.5, ...sun.map((v) => v / DEEP), 0.5]);
        this.last = { ...of, sun: [...of.sun] };
        this.age = 0;
        this.due = true;
    }
}
