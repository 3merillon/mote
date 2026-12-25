/**
 * WHY: proves the opt-in shade pipeline warm-up offline (parsing, pacing, burst recovery, safety caps
 * and resize interruption) and on the real card (reusing the real shade pipeline without altering a
 * single pixel, polluting timers or inflating gap counters).
 */
import type { Camera } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { DEFAULT_WARMUP, parseWarmup, warmShadePipeline, type WarmupHost, type WarmupPlan } from '../gpu/warmup.ts';

function must(ok: boolean, otherwise: string): void {
    if (!ok) throw new Error(otherwise);
}

/** Deterministic offline verification of URL parsing, adaptive pacing, burst detection and caps. */
export async function warmupLogicHolds(): Promise<string> {
    must(parseWarmup('') === null, 'default must leave warm-up off');
    must(parseWarmup('?water=1') === null, 'unrelated options must leave warm-up off');
    must(parseWarmup('?warmup=0') === null, '?warmup=0 must stay off');
    must(parseWarmup('?warmup=false') === null, '?warmup=false must stay off');
    must(parseWarmup('?warmup=abc') === null, 'unrecognised warmup value must stay off');
    must(parseWarmup('?warmup=1')?.targetDispatches === DEFAULT_WARMUP.targetDispatches, '?warmup=1 must enable default target');
    must(parseWarmup('?warmup')?.targetDispatches === DEFAULT_WARMUP.targetDispatches, 'bare ?warmup must enable default target');
    must(parseWarmup('?warmup=600')?.targetDispatches === 600, 'explicit integer target must be honoured');
    must(parseWarmup('?warmup=99999')?.targetDispatches === 1200, 'large custom target must clamp at 1200');

    // 1. Already warmed past target does zero work.
    {
        let calls = 0;
        const report = await warmShadePipeline({
            shadeDispatches: DEFAULT_WARMUP.targetDispatches + 50,
            warmShade: () => { calls++; return true; },
            waitDone: async () => undefined,
            yieldTurn: async () => undefined,
            now: () => 0,
        });
        must(report.reason === 'already' && report.added === 0 && calls === 0, `already-warm case ran ${calls} calls`);
    }

    // 2. Steady fast GPU reaches target with small batches and periodic yields.
    {
        let dispatches = 150;
        let clock = 0;
        let yields = 0;
        let maxSeen = 0;
        const host: WarmupHost = {
            get shadeDispatches() { return dispatches; },
            warmShade(n) { maxSeen = Math.max(maxSeen, n); dispatches += n; clock += n * 1.0; return true; },
            waitDone: async () => undefined,
            yieldTurn: async () => { yields++; clock += 1; },
            now: () => clock,
        };
        const plan: WarmupPlan = { ...DEFAULT_WARMUP, targetDispatches: 450 };
        const report = await warmShadePipeline(host, plan);
        must(report.reason === 'target' && report.added === 300 && report.total === 450, `steady run ended ${report.reason} at ${report.total}`);
        must(maxSeen <= plan.maxBatch && maxSeen > 1, `adaptive batch saw max ${maxSeen}`);
        must(yields >= 10, `expected periodic yields, saw ${yields}`);
        must(!report.burstSeen, 'steady run falsely reported a burst');
    }

    // 3. Single transient jitter blip must not trigger false burst recovery.
    {
        let dispatches = 200;
        let clock = 0;
        let step = 0;
        const host: WarmupHost = {
            get shadeDispatches() { return dispatches; },
            warmShade(n) {
                step++;
                dispatches += n;
                clock += n * (step === 20 ? 5.5 : 1.0);
                return true;
            },
            waitDone: async () => undefined,
            yieldTurn: async () => undefined,
            now: () => clock,
        };
        const plan: WarmupPlan = { ...DEFAULT_WARMUP, targetDispatches: 500 };
        const report = await warmShadePipeline(host, plan);
        must(report.reason === 'target' && !report.burstSeen, `single blip falsely stopped as ${report.reason}`);
    }

    // 4. Sustained ~200 ms burst followed by recovery stops cleanly before target and shrinks batch during burst.
    {
        let dispatches = 200;
        let clock = 0;
        let maxDuringBurst = 0;
        const host: WarmupHost = {
            get shadeDispatches() { return dispatches; },
            warmShade(n) {
                const inBurst = dispatches >= 400 && dispatches < 448;
                if (inBurst && dispatches > 404) maxDuringBurst = Math.max(maxDuringBurst, n);
                dispatches += n;
                clock += n * (inBurst ? 4.8 : 1.0);
                return true;
            },
            waitDone: async () => undefined,
            yieldTurn: async () => undefined,
            now: () => clock,
        };
        const report = await warmShadePipeline(host, DEFAULT_WARMUP);
        must(report.reason === 'burst' && report.burstSeen, `missed synthetic burst: ${report.reason}`);
        must(report.total >= 472 && report.total < 600, `burst stopped at unexpected total ${report.total}`);
        must(maxDuringBurst === 1, `batch did not shrink to 1 during slow burst (max ${maxDuringBurst})`);
    }

    // 5. Slow GPU hits wall-clock budget cap without huge batches.
    {
        let dispatches = 50;
        let clock = 0;
        let maxSeen = 0;
        const host: WarmupHost = {
            get shadeDispatches() { return dispatches; },
            warmShade(n) { maxSeen = Math.max(maxSeen, n); dispatches += n; clock += n * 15; return true; },
            waitDone: async () => undefined,
            yieldTurn: async () => undefined,
            now: () => clock,
        };
        const plan: WarmupPlan = { ...DEFAULT_WARMUP, maxMs: 300 };
        const report = await warmShadePipeline(host, plan);
        must(report.reason === 'budget' && maxSeen === 1 && report.ms >= 300 && report.ms < 360,
            `slow GPU cap misbehaved: ${report.reason}, maxBatch ${maxSeen}, ${report.ms} ms`);
    }

    // 6. Mid-run interruption (such as a canvas resize) stops cleanly.
    {
        let dispatches = 100;
        let clock = 0;
        let calls = 0;
        const host: WarmupHost = {
            get shadeDispatches() { return dispatches; },
            warmShade(n) { calls++; if (calls === 5) return false; dispatches += n; clock += n; return true; },
            waitDone: async () => undefined,
            yieldTurn: async () => undefined,
            now: () => clock,
        };
        const report = await warmShadePipeline(host, DEFAULT_WARMUP);
        must(report.reason === 'interrupted' && report.batches === 4, `interrupt stopped with ${report.reason} after ${report.batches} batches`);
    }

    return '6 offline cases (parsing, pacing, jitter, burst recovery, slow-card budget, resize interrupt)';
}

async function copyTextureBytes(gpu: Gpu, texture: GPUTexture, bytesPerPixel: number): Promise<Uint8Array> {
    const { width, height } = texture;
    const row = Math.ceil(width * bytesPerPixel / 256) * 256;
    const staging = gpu.device.createBuffer({ size: row * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = gpu.device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer: staging, bytesPerRow: row }, [width, height]);
    gpu.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const out = new Uint8Array(width * height * bytesPerPixel);
    const src = new Uint8Array(staging.getMappedRange());
    for (let y = 0; y < height; y++) {
        out.set(src.subarray(y * row, y * row + width * bytesPerPixel), y * width * bytesPerPixel);
    }
    staging.destroy();
    return out;
}

/** Real-GPU check: warm-up reuses the live shade pipeline, keeps picture pixels identical, leaves
 * PassTimer unpolluted, and declines cleanly after a resize before the next frame. */
export async function warmupGpuHolds(gpu: Gpu, renderer: Renderer, camera: Camera): Promise<string> {
    const savedPlain = renderer.look.plain;
    const savedOnFrame = renderer.timer.onFrame;
    const savedOnWhole = renderer.timer.onWhole;
    renderer.look.plain = false;
    try {
        renderer.frame(camera.view(), null);
        await gpu.device.queue.onSubmittedWorkDone();
        const before = await copyTextureBytes(gpu, renderer.picture!, 8);
        const startCount = renderer.shadeDispatches;

        let timerEvents = 0;
        renderer.timer.onFrame = () => { timerEvents++; };
        renderer.timer.onWhole = () => { timerEvents++; };

        const extra = 16;
        const report = await warmShadePipeline(renderer, { ...DEFAULT_WARMUP, targetDispatches: startCount + extra, maxMs: 5000 });

        must(report.reason === 'target', `GPU warm-up ended with ${report.reason}`);
        must(report.added === extra && renderer.shadeDispatches === startCount + extra,
            `expected +${extra} dispatches, got +${report.added} (counter ${renderer.shadeDispatches - startCount})`);
        must(report.batches >= 4, `expected paced batches, got ${report.batches}`);
        must(timerEvents === 0, `warm-up triggered ${timerEvents} PassTimer callbacks`);

        const after = await copyTextureBytes(gpu, renderer.picture!, 8);
        let diff = 0;
        for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) diff++;
        must(diff === 0, `warm-up changed ${diff} bytes of picture`);

        // A resize invalidates bind groups; warmShade must refuse until a real frame repopulates buffers.
        const w = renderer.width, h = renderer.height;
        renderer.resize(w - 8, h);
        const blocked = renderer.warmShade(1);
        renderer.resize(w, h);
        must(!blocked, 'warmShade ran after resize before a frame populated buffers');

        // Confirm the next normal frame succeeds cleanly.
        renderer.frame(camera.view(), null);
        await gpu.device.queue.onSubmittedWorkDone();
        return `${report.added} real shade dispatches in ${report.batches} batches, 0 changed bytes of ${before.length.toLocaleString('en-GB')}, 0 timer events`;
    } finally {
        renderer.timer.onFrame = savedOnFrame;
        renderer.timer.onWhole = savedOnWhole;
        renderer.look.plain = savedPlain;
    }
}
