/**
 * WHY: what the page works out for itself, proved without a card: numbers that are written down although they follow from others, and the times of the passes, over a card that only pretends to work.
 * `node scripts/hands.ts` runs these in seconds; the full run has them too.
 */
import { browserTag, formatBenchTweet, gpuTag, parseBenchTweet, type BenchResult } from '../bench/profile.ts';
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
            const ground = ['shade', 3] as const, build = ['build', 2] as const, seldom = ['charts', 6] as const;
            await frames(300, (i) => (i % 3 === 0 ? [ground, build, seldom] : [ground, build]));
            const on = new Map(timer.mean);
            await frames(300, () => [ground]);
            const said = `with build ${[...on].map(([name, ms]) => `${name} ${ms.toFixed(2)}`).join(', ')}; without ${[...timer.mean].map(([name, ms]) => `${name} ${ms.toFixed(2)}`).join(', ')}`;
            // One in three frames of 6 ms are 2 ms a frame, give or take how fast the mean follows.
            must(Math.abs(on.get('build')! - 2) < 0.01 && Math.abs(on.get('charts')! - 2) < 0.4, said);
            must(Math.abs(timer.mean.get('shade')! - 3) < 0.01 && timer.mean.get('build')! < 0.005 && timer.mean.get('charts')! < 0.005, said);
            return said;
        } finally { [all['GPUBufferUsage'], all['GPUMapMode']] = had; }
    });

    await check('The shareable 1080p benchmark summary stays within 280 characters and parses back', async () => {
        const sampleStages: BenchResult['stages'] = [
            { id: 'terrain', label: 'Terrain 1080p', drawn: '1920x1080', fps: 94, meanMs: 10.64, p99Ms: 13.82, splatsM: 6.4, passes: { ground: 1.42, light: 2.18, shade: 2.93 } },
            { id: 'upscale', label: 'Upscale 67%', drawn: '1280x720', fps: 142, meanMs: 7.04, p99Ms: 8.91, splatsM: 5.9, passes: null },
            { id: 'cliffs', label: 'Cliffs 1080p', drawn: '1920x1080', fps: 168, meanMs: 5.95, p99Ms: 7.20, splatsM: 4.8, passes: null },
            { id: 'stream', label: 'Stream 1080p', drawn: '1920x1080', fps: 88, meanMs: 11.36, p99Ms: 15.10, splatsM: 6.1, passes: null },
        ];
        const shortLine = formatBenchTweet({
            version: 'v1',
            gpu: gpuTag({ card: 'nvidia ampere', info: { vendor: 'nvidia', architecture: 'ampere', description: 'NVIDIA GeForce RTX 3080 (TM) Graphics', maxBufferGb: 2 } }),
            atomicsBits: 64,
            roomGb: 3,
            timed: true,
            browser: browserTag('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36'),
            stages: sampleStages,
        });
        const parsedShort = parseBenchTweet(shortLine);
        must(shortLine.length <= 280 && parsedShort !== null && parsedShort.gpu === 'RTX 3080' && parsedShort.browser === 'Chrome 159 Win'
            && parsedShort.terrain.fps === 94 && parsedShort.upscaleFps === 142 && parsedShort.cliffsFps === 168 && parsedShort.streamFps === 88
            && parsedShort.passes !== null && Math.abs(parsedShort.passes.ground - 1.4) < 1e-6, `short summary failed: ${shortLine}`);

        const longGpu = 'Ultra Verbose Custom Workstation Graphics Processor Architecture Series 9999 XTX Extreme Edition With 128Bit Memory Bus And Extra Words';
        const longLine = formatBenchTweet({
            version: 'v1',
            gpu: longGpu,
            atomicsBits: 32,
            roomGb: 1.5,
            timed: false,
            browser: browserTag('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 Chrome/158.0.0.0 Edg/158.0.2.1'),
            stages: [{ ...sampleStages[0], passes: null }, sampleStages[1], sampleStages[2], sampleStages[3]],
        });
        const parsedLong = parseBenchTweet(longLine);
        must(longLine.length <= 280 && parsedLong !== null && parsedLong.atomicsBits === 32 && !parsedLong.timed && parsedLong.browser === 'Edge 158 Mac' && parsedLong.passes === null,
            `long summary (${longLine.length} chars) failed: ${longLine}`);
        return `short ${shortLine.length} chars, verbose card ${longLine.length} of 280 chars, both round-trip cleanly`;
    });
}
