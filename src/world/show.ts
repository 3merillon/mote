/**
 * WHY: things that happen to the world by themselves, to be watched: a crater, a rain of them, one as wide as a continent. What falls comes down where the ground is (shower.ts). Craters are made of the same shapes as what a hand
 * digs, and go into the picture the same way, but they are not kept for the next visit. Each is one stroke, and is taken back like one.
 */
import type { Vec3 } from '../camera.ts';
import type { Line } from '../gpu/lines.ts';
import type { Aim } from '../gpu/look.ts';
import type { Edits } from './edits.ts';
import type { Pieces } from './pieces.ts';
import type { Edit } from './shapes.ts';
import { Shower, rain, type Asks, type Throw } from './shower.ts';
import { cross, plus, times, unit } from '../vectors.ts';

export const SHOWS = { rock: 'A piece breaks off', crater: 'A crater', rain: 'A rain of craters', great: 'A crater 1,000 km wide' } as const;
export type ShowName = keyof typeof SHOWS;

const seed = (): number => Math.floor(Math.random() * 65536);

/** A piece of the ground, `wide` metres in radius, with what grows on it. */
export const chunk = (at: Vec3, wide: number): Edit => ({ at: plus(at, -0.3 * wide, unit(at)), radius: wide, rough: 0.3, seed: seed(), deep: 0.3 * wide, passing: true });

/** Of the renderer: who says where a stone meets the ground, and who draws its line. */
export interface Stage { readonly strikes: Asks; readonly lines: { all: readonly Line[]; warm(): void } }

export class Show {
    private readonly edits: Edits;
    private readonly pieces: Pieces;
    private readonly stage: Stage;
    private act: { readonly name: ShowName; readonly shower: Shower; stroke: number } | null = null;
    constructor(edits: Edits, pieces: Pieces, stage: Stage) { this.edits = edits; this.pieces = pieces; this.stage = stage; }

    get playing(): ShowName | null { return this.act?.name ?? null; }
    stop(): void { this.act = null; this.stage.lines.all = []; }

    /** `aim`: where it is to happen: what the middle of the picture shows. `ahead`, `eye`: where one looks from. */
    play(name: ShowName, { at, away }: Aim, eye: Vec3): void {
        if (name === 'rock') { this.pieces.free(chunk(at, 0.1 * away)); return; }
        const up = unit(at), side = unit(cross(up, unit(plus(at, -1, eye)))), along = cross(side, up);
        // A place of the ground round there, so far to the side and so far on, metres. How high the ground is there the stone finds out itself.
        const place = (x: number, y: number): Vec3 => { const p = plus(plus(at, x, side), y, along), r = Math.hypot(...at) / Math.hypot(...p); return [p[0] * r, p[1] * r, p[2] * r]; };
        // They come from beyond what one looks at and from one side, or one would not see them come.
        const from = (high: number, on: number): Vec3 => unit(plus(plus(times(up, high), Math.random() < 0.5 ? -1 : 1, side), on, along));
        let stones: Throw[];
        if (name === 'crater') stones = [{ way: times(from(0.9 + 0.5 * Math.random(), -0.2), -1), size: 0.03 * away, pace: 1, through: at, begins: 0, near: true }];
        else if (name === 'great') stones = [{ way: times(from(1.2, 0.3), -1), size: 64000, pace: 0.7, through: at, begins: 0, near: true, makes: [{ at: plus(at, 120000, up), radius: 515000, rough: 0.05, seed: seed(), deep: -120000, passing: true }] }];
        else stones = rain(60, away, from(1.3, 0.8), () => place((Math.random() - 0.5) * 1.3 * away, (Math.random() - 0.42) * 1.5 * away));
        this.stage.lines.warm();
        this.act = { name, shower: new Shower(stones, away), stroke: 0 };
    }

    /** Once a frame, so many seconds after the last. */
    step(seconds: number, eye: Vec3): void {
        const { act, edits, stage } = this;
        if (!act) return;
        const some = act.shower.step(seconds, edits.busy, stage.strikes, (middle, reach) => edits.near(middle, reach));
        // Whoever digs while it rains has strokes of their own.
        if (some.length > 0) act.stroke = edits.add(some, act.stroke) || act.stroke;
        stage.lines.all = act.shower.lines(eye);
        if (act.shower.over) this.stop();
    }
}
