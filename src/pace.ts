/**
 * WHY: "automatic" in the settings: how many lines are drawn inside follows what the card manages, so that it keeps sixty pictures a second.
 * Only the lines. The upscaler makes up the rest and the ground stays the same, while a ground that grew coarser with the
 * load would be seen changing at every turn of the head: that was tried once (gpu/governor.ts).
 *
 * It goes by the card's own time without what was spent on making ground, which only fills what is left over. Fewer lines come soon, more
 * only once they are sure to fit, and each time that turns out wrong it waits longer before it tries again: every change is seen for a moment.
 */
const AIM = 14;                                     // ms on the card: a sixtieth of a second, and a little left for the browser
const ROOM = 0.8;                                   // more lines must be reckoned to take no more than this share of it
const FOLLOW = 0.08, LATE = 45, SURE = 240;         // of the way to each new frame's time; frames before fewer lines, and before more
const REST = 50;                                    // frames after a change that say nothing: programs, lists and history begin anew
const WRONG = 1800, LONGEST = 14400;                // frames within which more lines count as a mistake; and what it waits at most
export const STEPS = [1, 0.85, 0.77, 2 / 3, 0.58, 0.5] as const;

export class Pace {
    private at = 0;
    private mean = 0;
    private rest = REST;
    private late = 0;
    private easy = 0;
    private patience = SURE;
    private sinceMore = Infinity;

    /** Lines to draw inside, a share of those shown. */
    get share(): number { return STEPS[this.at]!; }

    /** What the last frame took on the card, ms. True: the share is another now. */
    hear(ms: number): boolean {
        this.sinceMore++;
        if (this.rest > 0) { this.rest--; this.mean = ms; return false; }
        this.mean += (ms - this.mean) * FOLLOW;
        this.late = this.mean > AIM ? this.late + 1 : 0;
        // As if all of it grew with the pixels: some does not, so more lines never take longer than reckoned.
        const more = STEPS[this.at - 1];
        this.easy = more && this.mean * (more / this.share) ** 2 < AIM * ROOM ? this.easy + 1 : 0;
        if (this.late > LATE && this.at < STEPS.length - 1) {
            if (this.sinceMore < WRONG) this.patience = Math.min(LONGEST, this.patience * 3);
            return this.go(1);
        }
        if (this.easy > this.patience) { this.sinceMore = 0; return this.go(-1); }
        if (this.sinceMore > LONGEST) this.patience = SURE;
        return false;
    }

    private go(by: 1 | -1): boolean {
        this.at += by;
        this.rest = REST;
        this.late = this.easy = 0;
        return true;
    }
}
