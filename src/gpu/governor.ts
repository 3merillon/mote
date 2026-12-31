/**
 * Schedule terrain work in the time left before the next refresh. Reserve
 * at least `seenMs` while visible terrain is coarse so streaming still makes
 * progress when rendering alone takes a full frame.
 *
 * Coarsening cells in response to frame time made the ground blur on the
 * move and stay blurry at 4K. Only the detail setting and store pressure
 * should affect the target cell size.
 */
const SOFT = 0.85;          // of the time between two pictures of the screen: above it, less is made
const PATIENCE = 40;        // frames before it gives up on every beat of a fast screen, or tries again
const LONGEST = 13;         // ms: every second beat never waits longer than this for the ground
const FEWEST = 32;          // families a frame: ground out of view still arrives
const PER_FAMILY = 0.02;    // ms to make a family, measured on an RTX 3080, until the card says otherwise
const FOLLOW = 0.25;        // of the way to what it wants, each frame: smooth, but within a few frames
const SETTLING = 90;        // frames of making before the timer's mean of it is believed: the first ones are slow
const STEADY = 1000 / 60;   // ms: no picture need come faster than that while somebody waits for their own cut with the eye at rest
const LATE = 5;             // frames until the card's times of such pictures have all come in

export class Governor {
    /** Families that may be made in the next frame. */
    families: number;
    /** Ms of making in a frame, at least, while ground on screen is too coarse: `mote.making(6)`. At 4K, 3 ms took 9 s
     * to finish the ground on screen after a cold start and 3.4 s after a stop; 6 ms, 6.2 s and 1.3 s, for 2.5 ms more
     * a frame while moving. */
    seenMs = 6;
    /** Ms to make one family on this card, learned from the making pass while it is timed. */
    perFamily = PER_FAMILY;
    /** Ms the last frame took without what went into making ground: that fills whatever time is left, so it says nothing about the load. */
    rest = 0;
    /** Somebody has bitten into the ground and waits for it, and nothing else in the picture moves. */
    rushing = false;
    private since = LATE;
    private into = 0;
    /** Ground that was dug costs more than most, by a part that differs from place to place, and a card that has little to do runs slower than it can: so many times what `perFamily` would allow is asked for. */
    private eager = 0.7;
    /** Milliseconds between two pictures of the screen, as far as known. */
    private beat = 1000 / 60;
    private readonly gaps: number[] = [];
    /** Every second beat of the screen will do: the card cannot keep up with each. */
    private halved = false;
    private against = 0;
    /** Families asked for in frames with ground waiting, as a running mean beside the timer's for the making pass. */
    private asked = 0;
    private timed = 0;
    /** Whether it knows what making costs here. Until then the passes have to be timed for it: with a guess for a fast card, one three times slower
     * was given twice the ground it has time for, and frames of 17 ms took 22 while flying. */
    get learned(): boolean { return this.timed > 2 * SETTLING; }

    constructor(most: number) { this.families = most; }

    /**
     * Families for the next frame: `families`, or up to `most` for whoever waits for a cut, and fewer where dug ground takes so long that pictures would. That was made in what a fast screen leaves over between two pictures, and took 27 of them; a resting eye sees nothing of it if a
     * few come 60 a second in place of 120, but it does see the hole come late.
     */
    now(most: number): number {
        if (!this.rushing) return this.families;
        return Math.min(most, Math.max(FEWEST, this.eager * Math.max(this.seenMs, SOFT * Math.max(STEADY, this.beat) - this.rest) / this.perFamily));
    }

    /** Once a frame: milliseconds since the last one. */
    tick(gap: number): void {
        this.since = this.rushing ? 0 : this.since + 1;
        this.into = this.since < LATE ? this.into + 1 : 0;
        if (gap <= 2 || gap > 100) return;
        this.gaps.push(gap);
        if (this.gaps.length < 60) return;
        // The screen's own beat is the shortest gap that comes often.
        this.beat = Math.max(4, this.gaps.sort((a, b) => a - b)[6]!);
        this.gaps.length = 0;
    }

    /**
     * What the last frame took on the card. `waiting`: is there ground to be made? `late`: what share of the bricks
     * on screen is still too coarse. `making`: the making pass's running mean, ms, when the passes are timed.
     */
    hear(ms: number, most: number, waiting: boolean, late: number, making?: number): void {
        // Pictures that were given more say nothing of the others.
        if (this.since < LATE) {
            // The first news to come in is still of pictures before it. And this is heard late: a step as large as it asks for would go over the mark, and back, and over it again.
            if (this.into < LATE) return;
            const goal = Math.max(this.seenMs, SOFT * Math.max(STEADY, this.beat) - this.rest), took = Math.max(0.1 * goal, ms - this.rest);
            if (took > goal || waiting) this.eager = Math.min(2, Math.max(0.15, this.eager * Math.min(1.2, Math.max(0.7, (goal / took) ** 0.2))));
            return;
        }
        // What one family costs here: the timer's running mean over the same running mean of what was asked for.
        // The first frames take far longer, and the mean remembers them for a while: believed at once, making was
        // reckoned twenty times dearer than it is and starved for two seconds.
        this.asked += ((waiting ? this.families : 0) - this.asked) * 0.06;
        if (making !== undefined && waiting) this.timed++;
        if (making !== undefined && making > 0.05 && this.asked >= FEWEST && this.timed > SETTLING) {
            this.perFamily = Math.min(0.06, Math.max(0.001, making / this.asked));
        }
        // With nothing waiting nothing was made: the whole frame is the rest of it. Kept up to date all the same, or
        // the first frame of new ground after a quiet spell would make all it may at once.
        const rest = waiting ? Math.max(0, ms - this.families * this.perFamily) : ms;
        this.rest = rest;
        // Too slow for every beat even without making anything? Then every other beat, and ground in that.
        const quick = SOFT * this.beat;
        const doubts = this.halved ? rest < 0.7 * quick : this.beat < 12 && rest > quick;
        this.against = doubts ? this.against + 1 : Math.max(0, this.against - 1);
        if (this.against > PATIENCE) { this.halved = !this.halved; this.against = 0; }
        const soft = this.halved ? Math.min(LONGEST, quick * 2) : quick;
        let room = soft - rest;
        if (late > 0) room = Math.max(room, this.seenMs);
        const want = Math.min(most, Math.max(FEWEST, room / this.perFamily));
        this.families += (want - this.families) * FOLLOW;
    }
}
