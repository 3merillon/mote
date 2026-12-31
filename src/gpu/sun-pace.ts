/**
 * WHY: how the sun's own view goes along with the sun. Each time a level is drawn for another sun its grid lies otherwise under the edges of small shadows, and here and there a texel of them comes or goes: in a day that
 * runs, one place in thirty jumped once a second. So nothing is ever changed at a stroke. There are two sides of all levels. While one is looked up the other is drawn for where the sun will stand in about a second, a few
 * levels in each frame, and then the picture goes over from the one to the other, evenly, just as the sun arrives there. As long as the sun stands still there is only one side, and nothing to do.
 */
import type { Vec3 } from '../camera.ts';
import { along, gap, minus, plus, unit } from '../vectors.ts';
import { standing, type Stand } from './sun-stand.ts';

/** Radians from one side to the next: a fourth of the breadth of any soft edge, so what lies between the two is as good as where the shadow would be. In a day of 24 minutes that is one change in 55 frames. */
const STEP = 0.004;
/** Frames a change takes, at the least and at the most, and when the sun has just come to a stop. */
const LEAST = 21, MOST = 120, STOPS = 24;
/** The sun goes further than FAST in a sixtieth of a second, or stands further than LEAPS from where the picture has it: somebody is turning it, all moves anyway, and all levels are drawn for where it is now. */
const FAST = 0.0003, LEAPS = 0.007;
const IN_ONE_FRAME = 3;

export class SunPace {
    /** Of both sides, how each level stands; null: it is not in use. */
    readonly stands: readonly [(Stand | null)[], (Stand | null)[]];
    /** Of both sides, the levels that have come to stand in this frame, and of which nothing counts that was drawn before. */
    readonly anew: readonly [boolean[], boolean[]];
    /** How much of the picture comes from the second side: the first has the rest. */
    share = 0;
    private readonly levels: number;
    private on: 0 | 1 = 0;
    private sun: Vec3 | null = null;
    private speed: Vec3 = [0, 0, 0];
    private change: { readonly to: Vec3; readonly frames: number; gone: number; stood: number } | null = null;

    constructor(levels: number) {
        const row = <T>(of: T): T[] => Array.from({ length: levels }, () => of);
        this.levels = levels;
        this.stands = [row<Stand | null>(null), row<Stand | null>(null)];
        this.anew = [row(false), row(false)];
    }
    forget(): void { for (const side of this.stands) side.fill(null); this.sun = this.change = null; }

    /** Once a frame. `still`: the place over which the grid of a level stays where it is (sun-stand.ts). `seconds`: since the last one. With a slow card a day that runs is not somebody turning the sun. */
    go(sun: Vec3, still: (level: number) => Vec3, seconds = 1 / 60): void {
        const { stands, anew, levels } = this, moved = this.sun ? gap(this.sun, sun) : Infinity, fast = FAST * Math.max(1, 60 * seconds);
        for (const side of anew) side.fill(false);
        const step = this.sun && moved < fast ? minus(sun, this.sun) : null;
        this.speed = !step ? [0, 0, 0] : this.speed.some((v) => v !== 0) ? along(this.speed, 0.9, step, 0.1) : step;
        this.sun = [...sun];
        const now = stands[this.on], other = this.on === 0 ? 1 : 0, next = stands[other], from = now[0]?.sun, part = this.on === 0 ? this.share : 1 - this.share;
        const stand = (side: 0 | 1, k: number, to: Vec3): void => { stands[side][k] = standing(now[k]!, still(k), to); anew[side][k] = true; };
        if (!from || moved > fast || gap(this.change ? along(from, 1 - part, this.change.to, part) : from, sun) > LEAPS) {
            for (let k = 0; k < levels; k++) stand(this.on, k, sun);
            next.fill(null);
            this.change = null;
            this.share = this.on;
            return;
        }
        if (!this.change) {
            const frames = moved === 0 ? STOPS : Math.max(LEAST, Math.min(MOST, Math.round(STEP / Math.max(Math.hypot(...this.speed), 1e-9)))), to = moved === 0 ? this.sun : unit(plus(sun, frames, this.speed));
            if (gap(from, to) <= (moved === 0 ? 1e-7 : 0.9 * STEP)) return;
            this.change = { to, frames, gone: 0, stood: 0 };
        }
        const { change } = this;
        for (let k = 0; k < IN_ONE_FRAME && change.stood < levels; k++) stand(other, change.stood++, change.to);
        const first = Math.ceil(levels / IN_ONE_FRAME), done = Math.max(0, (++change.gone - first) / (change.frames - first));
        this.share = other === 1 ? Math.min(done, 1) : 1 - Math.min(done, 1);
        if (done < 1) return;
        this.on = other;
        now.fill(null);
        this.change = null;
    }
}
