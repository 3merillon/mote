/**
 * Fly in real time. Time GPU work separately from the cadence of the display.
 * Only samples taken during the flight count. Never mix GPU and wall times.
 */
import type { View } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { DEFAULT_LOOK } from '../gpu/look.ts';
import { minus, times } from '../vectors.ts';
import { RADIUS, type Ground } from '../world/ground.ts';
import { SNOW } from '../world/snow.ts';
import { ESCAPE, HOLD, ROUTE, type Shot } from './route.ts';
import type { BenchResult } from './report.ts';

export interface RunContext {
    gpu: Gpu;
    renderer: Renderer;
    canvas: HTMLCanvasElement;
    terrainBytes: number;
    /** The ground as nobody ever dug in it, and how the visitor's own comes back. */
    untouched(): Promise<{ readonly ground: Ground; back(): void }>;
    currentView(): GPUTextureView | null;
    fit(): void;
    setPaused(on: boolean): void;
}

interface Samples {
    gpu: number[];
    wall: number[];
    frames: number;
    seconds: number;
}

const WIDTH = 1920, HEIGHT = 1080;
const pause = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
const next = () => new Promise<number>(done => requestAnimationFrame(done));
function stats(values: number[]) {
    if (!values.length) throw new Error('No complete frame times');
    const sorted = values.slice().sort((a, b) => a - b);
    const meanMs = values.reduce((a, b) => a + b, 0) / values.length;
    return { meanMs, p99Ms: sorted[Math.ceil(sorted.length * 0.99) - 1]!, fps: Math.round(1000 / Math.max(0.05, meanMs)) };
}

// Hold the last presented image across a cut. Build terrain first, then let
// the shadows and temporal history converge on a private target.
async function settle(ctx: RunContext, shot: Shot, target: GPUTextureView, quick: boolean, cancelled: () => boolean) {
    const { renderer: r, gpu } = ctx;
    const start = shot.view(0), began = performance.now();
    r.upscaler.forget();
    r.look.sun = shot.sun;
    r.deep = depth(start);
    r.moving = false;
    r.speed = [0, 0, 0];
    r.soon = shot.view(0.35);
    const waiting = () => performance.now() - began < (quick ? 500 : 3500);
    for (let n = 0; n < (quick ? 10 : 80) && waiting(); n++) {
        if (cancelled()) return;
        r.buildStep(start, false);
        if (n % 4 === 3) {
            await gpu.device.queue.onSubmittedWorkDone();
            const { pages, late } = r.drawn;
            if (n >= 23 && pages && late <= 0.002 * pages) break;
        }
    }
    let stable = 0, previous = 0;
    for (let n = 0; n < (quick ? 6 : 180); n++) {
        if (cancelled()) return;
        r.frame(start, target);
        if (n % 3 !== 2) continue;
        await gpu.device.queue.onSubmittedWorkDone();
        const { splats, pages, late, worst } = r.drawn;
        const ready = pages > 0 && late <= 0.0005 * pages && worst < 2.2 && Math.abs(splats - previous) < splats * 0.002;
        stable = ready ? stable + 3 : 0;
        previous = splats;
        if (!waiting() || (n >= 60 && stable >= 24)) break;
    }
}

// Keep shadow scale and the depth history in range as the planet recedes.
function depth(v: View): number {
    const height = Math.hypot(...v.eye) - RADIUS;
    return v.leaps === -3 ? Math.max(150, height - 140000) : Math.max(1.7, height - 7000);
}

export type Metrics = Omit<BenchResult, 'tweet' | 'browser' | 'gpu'>;

export async function measure(ctx: RunContext, quick: boolean, cancelled: () => boolean,
    show: (shot: number, t: number, speed: number) => void): Promise<Metrics | null> {
    const { gpu, renderer: r, canvas, currentView, fit, setPaused } = ctx;
    const { timer } = r, { queue } = gpu.device;
    const { ground, back } = await ctx.untouched(), { edits } = ground;
    const { watch, feet, soon, moving, deep, speed, rained, share, aiming } = r;
    const oldLook = { ...r.look }, oldSnow = { ...r.snow };
    const { onFrame, onWhole } = timer;
    const warm = gpu.device.createTexture({
        label: 'Flight preparation', size: [WIDTH, HEIGHT], format: navigator.gpu.getPreferredCanvasFormat(),
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const target = warm.createView();
    const escape: Pick<Samples, 'gpu' | 'wall'> = { gpu: [], wall: [] };
    const runs: Samples[] = [];
    const waits: number[] = [];
    let making = 0, lighting = 0, draw = 0, count = 0;
    setPaused(true);
    try {
        timer.onFrame = timer.onWhole = null;
        await queue.onSubmittedWorkDone();
        canvas.width = WIDTH;
        canvas.height = HEIGHT;
        r.resize(WIDTH, HEIGHT);
        Object.assign(r.look, DEFAULT_LOOK);
        Object.assign(r.snow, SNOW);
        Object.assign(r, { watch: true, feet: null, share: 1, rained: 0, aiming: null });
        r.bite.mark = null;
        r.lines.all = [];
        edits.atOnce = 1;
        for (const [i, shot] of ROUTE.entries()) {
            if (cancelled()) return null;
            const duration = quick ? 0.45 : shot.seconds, cuts = [...shot.cuts ?? []];
            // What the last flight dug is not there in this one.
            ground.shaped(new ArrayBuffer(0));
            r.glow.works = [];
            await settle(ctx, shot, target, quick, cancelled);
            if (cancelled()) return null;
            const samples: Samples = { gpu: [], wall: [], frames: 0, seconds: 0 };
            runs.push(samples);
            const origin = await next();
            const normal = (ms: number) => { samples.gpu.push(ms); };
            const fast = (ms: number) => { normal(ms); escape.gpu.push(ms); };
            timer.onFrame = passes => {
                count++;
                for (const [name, ms] of passes) {
                    if (name === 'choose' || name === 'build' || name === 'feet' || name === 'edits') making += ms;
                    else if (name === 'sun tiles' || name === 'sun view' || name === 'air' || name === 'shelter' || name === 'snow') lighting += ms;
                    else draw += ms;
                }
            };
            // At most two frames outstanding. Queue completion excludes waiting
            // for the next refresh, even without timestamp queries.
            let previous = Promise.resolve(), finished = performance.now();
            const seen = new Set<object>();
            r.moving = true;
            while (samples.seconds < duration) {
                const now = await next();
                if (cancelled()) return null;
                const elapsed = (now - origin) / 1000;
                const time = Math.min(elapsed / duration, 1) * shot.seconds;
                const v = shot.view(time);
                r.soon = shot.view(time + 0.35);
                r.speed = times(minus(shot.view(time + 0.01).eye, v.eye), 100);
                r.deep = depth(v);
                const speed = Math.hypot(...r.speed), escaping = speed >= ESCAPE;
                if (gpu.timed) timer.onWhole = escaping ? fast : normal;
                show(i, time, speed);
                if (shot.cuts) {
                    while (cuts.length > 0 && cuts[0]!.at <= time) edits.add(cuts.shift()!.shapes.map(shape => ({ ...shape, asked: now })), cuts.length < shot.cuts.length - 1);
                    const { now: works } = edits.works;
                    for (const work of works) if (work.done > 0 && !seen.has(work)) { seen.add(work); waits.push(work.done - work.since); }
                    r.glow.works = works;
                }
                const submitted = performance.now();
                r.frame(v, currentView());
                samples.frames++;
                samples.seconds = elapsed;
                const done = queue.onSubmittedWorkDone().then(() => {
                    const end = performance.now(), ms = end - Math.max(finished, submitted);
                    if (ms > 0) {
                        samples.wall.push(ms);
                        if (escaping) escape.wall.push(ms);
                    }
                    finished = end;
                });
                await previous;
                previous = done;
            }
            await previous;
            await pause(30);
            timer.onFrame = timer.onWhole = null;
        }
        if (cancelled()) return null;
        if (!quick) {
            const start = performance.now();
            while (performance.now() - start < HOLD * 1000) {
                await next();
                if (cancelled()) return null;
            }
        }
        const timed = gpu.timed && runs.every(s => s.gpu.length >= s.frames * 0.9);
        const source = timed ? 'gpu' : 'wall';
        const { meanMs, p99Ms } = stats(runs.flatMap(s => s[source]));
        const stages = runs.map((s, i) => ({
            name: ROUTE[i]!.name, drawn: HEIGHT, shown: Math.round(s.frames / s.seconds), ...stats(s[source]),
        }));
        return {
            version: 'v5', quick, timed, meanMs, p99Ms, stages,
            escapeFps: !quick && escape[source].length ? stats(escape[source]).fps : null,
            atomicsBits: gpu.atomics64 ? 64 : 32, roomGb: Number((ctx.terrainBytes / 1e9).toFixed(1)),
            shown: Math.round(runs.reduce((n, s) => n + s.frames, 0) / runs.reduce((n, s) => n + s.seconds, 0)),
            cutMs: waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : null,
            passes: timed && count ? { ground: making / count, light: lighting / count, draw: draw / count } : null,
        };
    } finally {
        warm.destroy();
        Object.assign(timer, { onFrame, onWhole });
        Object.assign(r, { watch, feet, soon, moving, deep, speed, rained, share, aiming });
        r.glow.works = [];
        Object.assign(r.look, oldLook);
        Object.assign(r.snow, oldSnow);
        r.upscaler.forget();
        back();
        try { fit(); } finally { setPaused(false); }
    }
}
