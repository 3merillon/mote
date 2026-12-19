/**
 * WHY: time for things that move. Frames come every beat of the screen or every second one, and the gap to the
 * last says nothing about how long the next will be shown. Moving by each single gap makes a flight stutter. So
 * motion goes by the mean gap, and what that leaves over is paid back little by little: no time is ever lost.
 */
export class Steady {
    private mean = 1 / 60;
    private owed = 0;

    /** Seconds since the last frame in, seconds to move by out. */
    next(seconds: number): number {
        // A real hitch, or the page was away: no smoothing over that.
        if (seconds > 0.06 || seconds <= 0) {
            this.owed = 0;
            return Math.min(0.1, Math.max(0, seconds));
        }
        this.mean += (seconds - this.mean) * 0.08;
        this.owed += seconds - this.mean;
        const paid = this.owed * 0.08;
        this.owed -= paid;
        return Math.max(0, this.mean + paid);
    }
}
