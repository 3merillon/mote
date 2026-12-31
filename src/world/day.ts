/**
 * WHY: where the sun stands at what time. The world turns under it once in 24 hours, a whole day in 24 minutes
 * when it is let run. The time is that of the place where the walk begins.
 */
import type { Vec3 } from '../camera.ts';
import { unit } from '../vectors.ts';

const SEASON = 10 * Math.PI / 180;      // how far the sun stands north of the world's middle
const MINUTES = 24;                     // a day when it runs

const HOURS_PER_SECOND = 24 / (MINUTES * 60);

export class Day {
    running = false;
    /** 0 to 24. */
    hours: number;
    private home: number;

    /** `place`: as a direction from the middle of the world, whose axis is y. */
    constructor(place: Vec3, hours: number) {
        this.home = Math.atan2(place[2], place[0]);
        this.hours = hours;
    }
    /** The clock of another place: there it is as late as it was here. */
    move(place: Vec3): void { this.home = Math.atan2(place[2], place[0]); }

    get sun(): Vec3 {
        const turn = this.home + (this.hours - 12) / 12 * Math.PI;
        return [Math.cos(SEASON) * Math.cos(turn), Math.sin(SEASON), Math.cos(SEASON) * Math.sin(turn)];
    }

    get clock(): string {
        const minutes = Math.floor(this.hours * 60 + 1e-6) % 1440;
        return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    }

    set(hours: number): void { this.hours = ((hours % 24) + 24) % 24; }

    step(seconds: number): void { this.hours = (this.hours + seconds * HOURS_PER_SECOND) % 24; }
}

/** How high the sun stands for somebody at `eye`, degrees. */
export function sunHeight(sun: Vec3, eye: Vec3): number {
    const s = unit(sun), e = unit(eye);
    return Math.asin(Math.max(-1, Math.min(1, s[0] * e[0] + s[1] * e[1] + s[2] * e[2]))) * 180 / Math.PI;
}

/** The time of year in words: 0 to 1 from the middle of winter to the next as the north has it, and half a year on in the south. */
const TIMES = ['midwinter', 'late winter', 'early spring', 'spring', 'late spring', 'early summer', 'midsummer', 'late summer', 'early autumn', 'autumn', 'late autumn', 'early winter'] as const;
export const dateOf = (year: number, south: boolean): string => TIMES[Math.round((year + (south ? 0.5 : 0)) * 12) % 12]!;
