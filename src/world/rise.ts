/**
 * WHY: ground can come to be where somebody is. Who takes a hole back while he is down in it would find himself in solid rock, and the way out of that is slow and dark (`stand`, walker.ts). So he is taken up
 * first, while the hole is still open, and it closes under him: the change waits for that (`waits`, edits.ts).
 */
import type { Camera, Vec3 } from '../camera.ts';
import { times, unit } from '../vectors.ts';
import type { Edits } from './edits.ts';
import type { Walker } from './walker.ts';

/** Half of the way that is left takes so many seconds, and no slower than so many metres a second. */
const HALF = 0.09, SLOWEST = 5;
/** Metres: below the last way that is worth a ride. */
const THERE = 0.02;
/** On a slope the ground can come out higher than was reckoned. For so many frames after a change it is asked whether he is in rock after all, and more than so many metres deep. */
const AFTER = 60, DEEP = 0.4;

export class Rise {
    private readonly edits: Edits; private readonly walker: Walker;
    /** From the middle of the world, metres: up to there. */
    private to = 0;
    private way: Vec3 = [0, 1, 0];
    private high = 0;
    private after = 0;
    private leaps = 0;
    private version = 0;

    constructor(edits: Edits, walker: Walker) {
        this.edits = edits;
        this.walker = walker;
        edits.waits = () => this.to > this.high + THERE;
    }

    /** Once a frame, after the keys have moved the eye. True: nobody else moves it, he is on his way up or waits there for the ground. */
    step(camera: Camera, seconds: number): boolean {
        const { edits, walker } = this;
        // He was put somewhere else on the way: there he stays, and nothing closes round him any more.
        if (this.leaps !== camera.leaps) { this.leaps = camera.leaps; this.to = 0; }
        if (edits.busy) {
            const up = edits.closing(camera.eye);
            if (up > 0) {
                if (this.to === 0) { this.way = unit(camera.eye); this.high = Math.hypot(...camera.eye); }
                this.to = Math.max(this.to, Math.hypot(...camera.eye) + up);
            }
        }
        if (this.version !== edits.version) { this.version = edits.version; this.after = AFTER; }
        if (this.to === 0) return false;
        const left = this.to - this.high;
        this.high += Math.min(left, Math.max(SLOWEST * seconds, left * (1 - 0.5 ** (seconds / HALF))));
        camera.eye = times(this.way, this.high);
        camera.stop();
        if (edits.busy) return true;
        this.to = 0;
        walker.forget();
        return false;
    }
    /** Is he in rock that has just come to be there? Then the walker sets him on it, as after a flight to another place. */
    under(camera: Camera): boolean {
        if (this.after === 0) return false;
        this.after--;
        if (this.walker.depth < DEEP) return false;
        camera.stop();
        return true;
    }
}
