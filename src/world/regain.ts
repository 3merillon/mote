/**
 * WHY: rock takes its part of a level flight's motion at once, and has to. But it gave it back just as suddenly: where a wall ended, or in a corner between two of them, an eye that had stood still
 * with W held was at 700 m/s in the next picture, 11 m further on, as if somebody had moved it; and at that speed before an answer had told of what stands there. So the speed that rock has
 * taken comes back over a moment. What the pilot changes himself is answered at once, as ever.
 */
import type { Vec3 } from '../camera.ts';
import { along, dot } from '../vectors.ts';

/** Seconds from standing before a wall to the whole speed that the keys ask for, once there is no wall. */
const REGAIN = 0.15;
/** Seconds after a key was pressed or let go, or the gaze went round faster than the second (radians a second), in which nothing is held back: that is the pilot's own doing. */
const FRESH = 0.2, TURNS = 2;

export class Regain {
    /** The part of the wanted speed along the ground that the last picture had. */
    private share = 1;
    private keys = '';
    private course: Vec3 = [0, 0, 0];
    private since = 0;

    forget(): void { this.share = 1; }

    /** `bend`: what the ground leaves of a wish. The answer is that for `wish`, or for as much of it as may be flown yet. `keys`: those that are held. */
    motion(wish: Vec3, up: Vec3, keys: Iterable<string>, seconds: number, bend: (wish: Vec3) => Vec3): Vec3 {
        const level = (v: Vec3): number => Math.hypot(...along(v, 1, up, -dot(v, up))), whole = level(wish), held = [...keys].join();
        const course = whole > 0 ? along(along(wish, 1, up, -dot(wish, up)), 1 / whole, wish, 0) : wish, turned = Math.hypot(...along(course, 1, this.course, -1));
        this.since = held === this.keys && turned < TURNS * seconds ? this.since + seconds : 0;
        this.keys = held;
        this.course = course;
        let bent = bend(wish);
        if (whole < 1) { this.share = 1; return bent; }
        const may = this.since < FRESH ? 1 : Math.min(1, this.share + seconds / REGAIN);
        let part = level(bent) / whole;
        if (part > may + 0.01) {
            // Of a smaller wish the ground may take less. Then that is made smaller as it is: slower on the same way is never nearer to rock.
            bent = bend(along(wish, may / part, wish, 0));
            part = level(bent) / whole;
            if (part > may + 0.01) { bent = along(bent, may / part, bent, 0); part = may; }
        }
        this.share = Math.min(1, part);
        return bent;
    }
}
