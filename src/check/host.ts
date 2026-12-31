/**
 * WHY: what the page works out for itself, proved without a card: numbers that are written down although they follow from others, and the times of the passes, over a card that only pretends to work.
 * `node scripts/hands.ts` runs these in seconds; the full run has them too.
 */
import { browserTag, formatBenchTweet, gpuTag, parseBenchTweet, type BenchResult } from '../bench/report.ts';
import type { Gpu } from '../gpu/device.ts';
import { PassTimer } from '../gpu/timing.ts';
import type { Check } from './hands.ts';
import { must } from './tools.ts';


export async function hostChecks(check: Check): Promise<void> {
    // The frames are given out at the beat of a screen and done one after the other; how long each keeps the card is known here, and has to come back.
    await check('A browser that does not time the card still learns how long it was busy', async () => {
        const real = performance.now.bind(performance), said: string[] = [];
        let now = 0;
        performance.now = () => now;
        try {
            for (const [name, busy] of [['a fast card', 4], ['one that just keeps up', 16], ['a slow one, three frames behind', 40]] as const) {
                const waiting: (() => void)[] = [], heard: number[] = [], device = { queue: { onSubmittedWorkDone: () => new Promise<void>((done) => { waiting.push(done); }) } };
                const timer = new PassTimer({ device, timed: false } as unknown as Gpu), beat = 1000 / 60, FRAMES = 120, done: number[] = [];
                timer.onWhole = (ms) => heard.push(ms);
                const hear = async (until: number): Promise<void> => {
                    while (done.length && done[0]! <= until) { now = done.shift()!; waiting.shift()!(); for (let k = 0; k < 4; k++) await Promise.resolve(); }
                };
                let free = 0, given = 0;
                for (let i = 0; i < FRAMES; i++) {
                    given = Math.max(given + beat, done.length > 2 ? done[done.length - 3]! : 0);       // never more than three on their way
                    await hear(given);
                    now = given;
                    timer.begin(false);
                    timer.collect();
                    free = Math.max(free, given) + busy;
                    done.push(free);
                }
                await hear(Infinity);
                const least = Math.min(...heard), most = Math.max(...heard);
                must(heard.length === FRAMES && Math.abs(least - busy) < 1e-6 && Math.abs(most - busy) < 1e-6, `${name}, busy for ${busy} ms a frame: ${heard.length} of ${FRAMES} frames were heard of, ${least.toFixed(2)} to ${most.toFixed(2)} ms`);
                said.push(`${name} ${most.toFixed(1)} ms`);
                now = 0;
            }
        } finally { performance.now = real; }
        return said.join(', ');
    });

    await check('The shown time of a pass is what it costs a frame, and nothing once it is off', async () => {
        const all = globalThis as unknown as Record<string, unknown>, had = [all['GPUBufferUsage'], all['GPUMapMode']];
        all['GPUBufferUsage'] ??= {};
        all['GPUMapMode'] ??= {};
        try {
            // Each pass that is timed is given two numbers: when it began and when it ended, in millionths of a millisecond.
            let passes: readonly (readonly [string, number])[] = [];
            const back = { mapAsync: () => Promise.resolve(), unmap: () => undefined, getMappedRange: () => { let t = 0; return BigUint64Array.from(passes.flatMap(([, ms]) => { const from = t; t += ms * 1e6; return [BigInt(from), BigInt(t)]; })).buffer; } };
            const timer = new PassTimer({ timed: true, device: { createQuerySet: () => ({}), createBuffer: () => back } } as unknown as Gpu);
            const frames = async (n: number, of: (i: number) => typeof passes): Promise<void> => {
                for (let i = 0; i < n; i++) { passes = of(i); timer.begin(true); for (const [name] of passes) timer.pass(name); timer.collect(); for (let k = 0; k < 4; k++) await Promise.resolve(); }
            };
            // A readback that arrives after a change of speed belongs to its original frame.
            let fast = 0;
            timer.onWhole = ms => { fast += ms; };
            const pending = frames(1, () => [['shade', 3]]);
            timer.onWhole = null;
            await pending;
            must(fast === 3, 'Missing time for the last fast frame');
            const ground = ['shade', 3] as const, build = ['build', 2] as const, seldom = ['air', 6] as const;
            await frames(300, (i) => (i % 3 === 0 ? [ground, build, seldom] : [ground, build]));
            const on = new Map(timer.mean);
            await frames(300, () => [ground]);
            const said = `with build ${[...on].map(([name, ms]) => `${name} ${ms.toFixed(2)}`).join(', ')}; without ${[...timer.mean].map(([name, ms]) => `${name} ${ms.toFixed(2)}`).join(', ')}`;
            // One in three frames of 6 ms are 2 ms a frame, give or take how fast the mean follows.
            must(Math.abs(on.get('build')! - 2) < 0.01 && Math.abs(on.get('air')! - 2) < 0.4, said);
            must(Math.abs(timer.mean.get('shade')! - 3) < 0.01 && timer.mean.get('build')! < 0.005 && timer.mean.get('air')! < 0.005, said);
            return said;
        } finally { [all['GPUBufferUsage'], all['GPUMapMode']] = had; }
    });

    await check('The flight summary uses recognised labels, fits in one post and parses back', async () => {
        const info = { vendor: 'nvidia', architecture: 'ampere', description: 'NVIDIA GeForce RTX 3080 (TM) | private-name #01234', maxBufferGb: 2 };
        const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0.0.0 private-name';
        const sample: Omit<BenchResult, 'tweet'> = {
            version: 'v5', escapeFps: 138, cutMs: 84, gpu: gpuTag(info), browser: browserTag(ua), quick: false,
            atomicsBits: 64, roomGb: 3.1, timed: true, meanMs: 10.64, p99Ms: 13.82, shown: 60,
            stages: [94, 142, 77, 88].map(fps => ({ fps, name: 'Test', drawn: 1080, meanMs: 10, p99Ms: 12, shown: 60 })),
            passes: { ground: 1.42, light: 2.18, draw: 2.93 },
        };
        const line = formatBenchTweet(sample);
        const parsed = parseBenchTweet(line);
        must(!/\.[a-z]/i.test(line), `a post would make a link of it: ${line}`);
        must(line.length <= 256 && !/private|3080|159|Win/.test(line) && parsed?.gpu === 'NVIDIA Ampere' &&
            parsed.browser === 'Chrome' && parsed.fps.join() === '94,142,77,88' && parsed.escapeFps === 138 && parsed.cutMs === 84 && parsed.passes?.ground === 1.4, line);
        const detailed = formatBenchTweet({ ...sample, gpu: gpuTag(info, true), browser: browserTag(ua, true),
            quick: true, escapeFps: null, cutMs: null, timed: false, atomicsBits: 32, passes: null });
        const other = parseBenchTweet(detailed);
        must(detailed.length <= 256 && !/private|01234/.test(detailed) && other?.quick === true && other.gpu === 'NVIDIA RTX 3080' &&
            other.browser === 'Chrome 159 Win' && other.atomicsBits === 32 && other.cutMs === null && !other.timed && !other.passes, detailed);
        must(gpuTag({ ...info, vendor: 'private' }, true) === 'WebGPU' &&
            gpuTag({ ...info, description: 'unknown-private', architecture: 'test-private' }, true) === 'NVIDIA' &&
            !parseBenchTweet(line + ' | extra'), 'unrecognised fields');
        return line.length + ' characters, plus an optional hardware breakdown';
    });
}
