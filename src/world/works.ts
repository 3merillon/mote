/**
 * WHY: ground that somebody has bitten into takes a moment to come, and for so long nothing told them that anything was happening. So each shape is kept here from when it was asked for until a little after it is in the
 * picture, and src/gpu/glow.ts shows the place aglow. What was asked for by nobody's hand, like the craters of a show, is not.
 */
import type { Vec3 } from '../camera.ts';

export interface Work {
    readonly at: Vec3; readonly to: Vec3; readonly radius: number; readonly end: number;
    /** It takes ground away. Otherwise some comes there. */
    readonly digs: boolean;
    /** Milliseconds, `performance.now()`: when it was asked for. */
    readonly since: number;
    /** When it came into the picture, or 0: it is still on its way. */
    done: number;
}
/** Milliseconds for which a place glows on once its ground is there. */
export const COOLS = 420;

export class Works {
    private all: Work[] = [];
    begin(shape: Omit<Work, 'since' | 'done'>, since = performance.now()): Work {
        const { at, to, radius, end, digs } = shape, work: Work = { at, to, radius, end, digs, since, done: 0 };
        this.all.push(work);
        return work;
    }
    finish(some: readonly Work[]): void { const now = performance.now(); for (const work of some) if (work.done === 0) work.done = now; }
    /** Nothing is on its way any more, and nothing came of it. */
    drop(some: readonly Work[] = this.all): void { const gone = new Set(some); this.all = this.all.filter((work) => !gone.has(work)); }
    /** Those that are to be seen now. */
    get now(): readonly Work[] {
        if (this.all.some(({ done }) => done > 0 && performance.now() - done > COOLS)) this.all = this.all.filter(({ done }) => done === 0 || performance.now() - done <= COOLS);
        return this.all;
    }
}
