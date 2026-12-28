/**
 * WHY: one button in the panel runs the same four 1920 x 1080 performance stages on every computer, whatever the window size or monitor refresh rate,
 * restores where the visitor was, and formats a compact summary under 280 characters ready to copy and share so real-world profiles can be compared.
 */
import type { Camera } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { byId, letGo } from '../panel.ts';
import { PRESETS, lookOf, type Preset, type Quality, type Settings } from '../quality.ts';
import type { BenchStage } from '../stage.ts';

export const BENCH_WIDTH = 1920;
export const BENCH_HEIGHT = 1080;

export interface BenchPassSplit {
    readonly ground: number;
    readonly light: number;
    readonly shade: number;
}

export interface BenchStageResult {
    readonly id: 'terrain' | 'upscale' | 'cliffs' | 'stream';
    readonly label: string;
    readonly drawn: string;
    readonly fps: number;
    readonly meanMs: number;
    readonly p99Ms: number;
    readonly splatsM: number;
    readonly passes: BenchPassSplit | null;
}

export interface BenchResult {
    readonly version: 'v1';
    readonly gpu: string;
    readonly atomicsBits: 64 | 32;
    readonly roomGb: number;
    readonly timed: boolean;
    readonly browser: string;
    readonly stages: readonly [BenchStageResult, BenchStageResult, BenchStageResult, BenchStageResult];
    readonly tweet: string;
}

export interface ParsedBenchTweet {
    readonly version: 'v1';
    readonly gpu: string;
    readonly atomicsBits: 64 | 32;
    readonly roomGb: number;
    readonly timed: boolean;
    readonly browser: string;
    readonly terrain: { readonly fps: number; readonly meanMs: number; readonly p99Ms: number };
    readonly upscaleFps: number;
    readonly cliffsFps: number;
    readonly streamFps: number;
    readonly passes: BenchPassSplit | null;
}

export interface BenchOptions {
    /** Fewer warm and measured frames, for automated checks. */
    readonly quick?: boolean;
}

const GROUND_PASSES = new Set(['choose', 'build', 'feet']);
const LIGHT_PASSES = new Set(['charts', 'air', 'snow']);

/** Short card name from adapter details, stripped of trademark noise. */
export function gpuTag(gpu: Pick<Gpu, 'card' | 'info'>): string {
    const raw = (gpu.info?.description || [gpu.info?.vendor, gpu.info?.architecture].filter(Boolean).join(' ') || gpu.card || 'unknown')
        .replace(/\(R\)|\(TM\)|\bCorporation\b|\bInc\.?\b|\bGraphics\b|\bAdapter\b/gi, ' ')
        .replace(/\bNVIDIA\s+GeForce\s+/i, '')
        .replace(/\bAMD\s+Radeon\s+/i, 'Radeon ')
        .replace(/[|()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return raw || 'unknown';
}

/** Short browser and operating-system tag from a user-agent string. */
export function browserTag(ua = globalThis.navigator?.userAgent ?? ''): string {
    const edge = /Edg\/(\d+)/.exec(ua)?.[1];
    const chrome = /Chrome\/(\d+)/.exec(ua)?.[1];
    const browser = edge ? `Edge ${edge}` : chrome ? `Chrome ${chrome}` : 'WebGPU';
    const os = /Windows/i.test(ua) ? 'Win' : /Mac OS X|Macintosh/i.test(ua) ? 'Mac' : /CrOS/i.test(ua) ? 'CrOS' : /Linux/i.test(ua) ? 'Linux' : '';
    return [browser, os].filter(Boolean).join(' ');
}

/** Formats a benchmark run into one line of at most 280 characters. */
export function formatBenchTweet(result: Omit<BenchResult, 'tweet'>): string {
    const [terrain, upscale, cliffs, stream] = result.stages;
    const room = Number(result.roomGb.toFixed(1));
    const mode = result.timed ? 'timed' : 'wall';
    const browser = result.browser.replace(/[|]/g, ' ').trim() || 'WebGPU';
    const tail = ` (${result.atomicsBits}b, ${room}GB, ${mode}) | ${browser}`
        + ` | Terrain 1080p ${terrain.fps}fps (${terrain.meanMs.toFixed(1)}ms, p99 ${terrain.p99Ms.toFixed(1)}ms)`
        + ` | Upscale 67% ${upscale.fps}fps`
        + ` | Cliffs ${cliffs.fps}fps`
        + ` | Stream ${stream.fps}fps`;
    const p = terrain.passes;
    let split = p ? ` | g${p.ground.toFixed(1)} l${p.light.toFixed(1)} s${p.shade.toFixed(1)}ms` : '';
    const head = 'mote.gs bench v1 | ';
    let budget = 280 - head.length - tail.length - split.length;
    if (budget < 12 && split) {
        split = '';
        budget = 280 - head.length - tail.length;
    }
    const cleanGpu = result.gpu.replace(/[|()]/g, ' ').replace(/\s+/g, ' ').trim() || 'unknown';
    const maxGpu = Math.max(6, budget);
    const gpu = cleanGpu.length > maxGpu ? `${cleanGpu.slice(0, maxGpu - 2).trimEnd()}..` : cleanGpu;
    return `${head}${gpu}${tail}${split}`.slice(0, 280);
}

/** Reads a formatted benchmark line back into structured numbers, or null if it does not match. */
export function parseBenchTweet(text: string): ParsedBenchTweet | null {
    const parts = text.trim().split(' | ');
    if (parts.length < 7 || parts[0] !== 'mote.gs bench v1') return null;
    const cardMatch = /^(.+) \((64|32)b, ([0-9.]+)GB, (timed|wall)\)$/.exec(parts[1]!);
    const terrainMatch = /^Terrain 1080p (\d+)fps \(([0-9.]+)ms, p99 ([0-9.]+)ms\)$/.exec(parts[3]!);
    const upMatch = /^Upscale 67% (\d+)fps$/.exec(parts[4]!);
    const cliffMatch = /^Cliffs (\d+)fps$/.exec(parts[5]!);
    const streamMatch = /^Stream (\d+)fps$/.exec(parts[6]!);
    if (!cardMatch || !terrainMatch || !upMatch || !cliffMatch || !streamMatch) return null;
    let passes: BenchPassSplit | null = null;
    if (parts[7]) {
        const pm = /^g([0-9.]+) l([0-9.]+) s([0-9.]+)ms$/.exec(parts[7]);
        if (!pm) return null;
        passes = { ground: Number(pm[1]), light: Number(pm[2]), shade: Number(pm[3]) };
    }
    return {
        version: 'v1',
        gpu: cardMatch[1]!,
        atomicsBits: Number(cardMatch[2]) as 64 | 32,
        roomGb: Number(cardMatch[3]),
        timed: cardMatch[4] === 'timed',
        browser: parts[2]!,
        terrain: { fps: Number(terrainMatch[1]), meanMs: Number(terrainMatch[2]), p99Ms: Number(terrainMatch[3]) },
        upscaleFps: Number(upMatch[1]),
        cliffsFps: Number(cliffMatch[1]),
        streamFps: Number(streamMatch[1]),
        passes,
    };
}

interface StageSpec {
    readonly id: BenchStageResult['id'];
    readonly label: string;
    readonly place: string;
    readonly drawnHeight: number;
    readonly hours: number;
    readonly year: number;
    readonly govern: boolean;
    readonly above: number;
    readonly pitch: number;
    readonly flySpeed: number;
    readonly warmFrames: number;
}

const STAGES: readonly StageSpec[] = [
    { id: 'terrain', label: 'Terrain 1080p', place: 'valley', drawnHeight: 1080, hours: 15.5, year: 0.5, govern: false, above: 18, pitch: -0.10, flySpeed: 0, warmFrames: 26 },
    { id: 'upscale', label: 'Upscale 67%', place: 'granite', drawnHeight: 720, hours: 15.5, year: 0.5, govern: false, above: 4.5, pitch: -0.04, flySpeed: 0, warmFrames: 22 },
    { id: 'cliffs', label: 'Cliffs 1080p', place: 'sandstone', drawnHeight: 1080, hours: 15.5, year: 0.05, govern: false, above: 45, pitch: -0.16, flySpeed: 0, warmFrames: 20 },
    { id: 'stream', label: 'Stream 1080p', place: 'alps', drawnHeight: 1080, hours: 15.5, year: 0.5, govern: true, above: 120, pitch: -0.12, flySpeed: 180, warmFrames: 16 },
];

function splitPasses(frames: readonly ReadonlyMap<string, number>[]): BenchPassSplit | null {
    if (frames.length === 0) return null;
    let ground = 0, light = 0, shade = 0;
    for (const map of frames) {
        for (const [name, ms] of map) {
            if (GROUND_PASSES.has(name)) ground += ms;
            else if (LIGHT_PASSES.has(name)) light += ms;
            else shade += ms;
        }
    }
    const n = frames.length;
    return { ground: ground / n, light: light / n, shade: shade / n };
}

function summarizeTimes(samples: readonly number[]): { meanMs: number; p99Ms: number; fps: number } {
    if (samples.length === 0) return { meanMs: 16.7, p99Ms: 16.7, fps: 60 };
    const sorted = [...samples].sort((a, b) => a - b);
    const meanMs = sorted.reduce((s, v) => s + v, 0) / sorted.length;
    const p99Index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.99) - 1));
    const p99Ms = sorted[p99Index]!;
    return { meanMs, p99Ms, fps: Math.max(1, Math.round(1000 / Math.max(meanMs, 0.05))) };
}

export interface BenchContext {
    readonly gpu: Gpu;
    readonly renderer: Renderer;
    readonly camera: Camera;
    readonly settings: Settings;
    readonly format: GPUTextureFormat;
    readonly benchStage: BenchStage;
    readonly currentView: () => GPUTextureView | null;
    readonly getLines: () => number;
    readonly setLines: (v: number) => void;
    readonly fit: () => void;
    readonly setPaused: (on: boolean) => void;
}

export class BenchDialog {
    private readonly box = byId<HTMLDialogElement>('bench');
    private readonly bar = byId<HTMLProgressElement>('bench-bar');
    private readonly status = byId('bench-status');
    private readonly rows = byId('bench-rows');
    private readonly tweet = byId<HTMLTextAreaElement>('bench-tweet');
    private readonly copyBtn = byId<HTMLButtonElement>('bench-copy');
    private readonly againBtn = byId<HTMLButtonElement>('bench-again');
    private readonly shutBtn = byId<HTMLButtonElement>('bench-shut');
    private readonly cancelBtn = byId<HTMLButtonElement>('bench-cancel');
    private readonly ctx: BenchContext;
    private running = false;
    private aborted = false;
    private activeRun: Promise<BenchResult | null> | null = null;

    constructor(ctx: BenchContext) {
        this.ctx = ctx;
        const closeOrAbort = (): void => {
            if (this.running) this.aborted = true;
            this.box.close();
        };
        this.shutBtn.addEventListener('click', (event) => { letGo(event); closeOrAbort(); });
        this.cancelBtn.addEventListener('click', (event) => { letGo(event); closeOrAbort(); });
        this.againBtn.addEventListener('click', (event) => { letGo(event); void this.run(); });
        this.copyBtn.addEventListener('click', (event) => {
            letGo(event);
            void this.copySummary();
        });
        this.box.addEventListener('cancel', () => { if (this.running) this.aborted = true; });
        this.box.addEventListener('close', () => { if (this.running) this.aborted = true; });
    }

    openAndRun(options: BenchOptions = {}): Promise<BenchResult | null> {
        document.exitPointerLock?.();
        if (!this.box.open) this.box.showModal();
        return this.run(options);
    }

    run(options: BenchOptions = {}): Promise<BenchResult | null> {
        if (this.activeRun) return this.activeRun;
        this.activeRun = this.execute(options).finally(() => { this.activeRun = null; });
        return this.activeRun;
    }

    private async copySummary(): Promise<void> {
        const text = this.tweet.value;
        if (!text) return;
        let copied = false;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
                copied = true;
            }
        } catch { /* fall back to selection copy */ }
        if (!copied) {
            this.tweet.focus();
            this.tweet.select();
            try { copied = document.execCommand('copy'); } catch { copied = false; }
        }
        this.status.textContent = copied ? 'Copied summary to the clipboard.' : 'Selected summary: press Ctrl+C to copy.';
    }

    private async waitVisible(): Promise<boolean> {
        if (!document.hidden) return false;
        this.status.textContent = 'Tab hidden: waiting until the window is visible again...';
        while (document.hidden && !this.aborted) {
            await new Promise((done) => { setTimeout(done, 120); });
        }
        return !this.aborted;
    }

    private renderTable(done: readonly BenchStageResult[]): void {
        this.rows.replaceChildren(...STAGES.map((spec) => {
            const tr = document.createElement('tr');
            const found = done.find((d) => d.id === spec.id);
            const th = document.createElement('th');
            th.textContent = `${spec.label} (${Math.round(spec.drawnHeight * 16 / 9)}x${spec.drawnHeight})`;
            const td = document.createElement('td');
            td.textContent = found ? `${found.fps} fps (${found.meanMs.toFixed(1)} ms, p99 ${found.p99Ms.toFixed(1)} ms)` : 'waiting';
            tr.append(th, td);
            return tr;
        }));
    }

    private async execute(options: BenchOptions): Promise<BenchResult | null> {
        const { gpu, renderer, camera, settings, format, benchStage, currentView, getLines, setLines, fit, setPaused } = this.ctx;
        const quick = options.quick === true;
        const measureCount = quick ? 12 : 54;
        this.running = true;
        this.aborted = false;
        this.bar.value = 0;
        this.tweet.value = '';
        this.copyBtn.disabled = true;
        this.againBtn.hidden = true;
        this.cancelBtn.textContent = 'Cancel';
        this.renderTable([]);

        const savedPreset: Preset | undefined = settings.preset;
        const savedQuality: Quality = { ...settings.now };
        const savedLook = { ...renderer.look, sun: [...renderer.look.sun] as [number, number, number] };
        const savedLines = getLines();
        const savedWatch = renderer.watch;
        const savedStage = benchStage.snapshot();
        const prevOnWhole = renderer.timer.onWhole;
        const prevOnFrame = renderer.timer.onFrame;

        const target = gpu.device.createTexture({
            label: 'benchmark 1080p',
            size: [BENCH_WIDTH, BENCH_HEIGHT],
            format,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });

        setPaused(true);
        try {
            await gpu.device.queue.onSubmittedWorkDone();
            const completed: BenchStageResult[] = [];

            for (let sIdx = 0; sIdx < STAGES.length; sIdx++) {
                if (this.aborted) return null;
                const spec = STAGES[sIdx]!;
                let stageDone: BenchStageResult | null = null;

                while (!stageDone && !this.aborted) {
                    if (document.hidden) {
                        await this.waitVisible();
                        if (this.aborted) return null;
                    }
                    const baseProgress = sIdx / STAGES.length;
                    this.bar.value = baseProgress;
                    this.status.textContent = `Stage ${sIdx + 1} of ${STAGES.length}: preparing ${spec.label}...`;

                    Object.assign(renderer.look, lookOf(PRESETS.high), { upscale: true, shadows: true, plain: false });
                    const drawnW = Math.round(spec.drawnHeight * 16 / 9);
                    renderer.resize(drawnW, spec.drawnHeight, BENCH_WIDTH, BENCH_HEIGHT);
                    renderer.upscaler.forget();
                    await benchStage.configureStage(spec);
                    if (this.aborted) return null;

                    // Settle terrain for this stage, presenting an occasional preview frame.
                    const maxSettle = quick ? 36 : 180;
                    for (let i = 0; i < maxSettle && !this.aborted; i++) {
                        if (document.hidden) break;
                        benchStage.stepStage(1 / 60, 0, 0);
                        const preview = i % 10 === 0 ? currentView() : null;
                        renderer.frame(camera.view(), preview ?? target.createView());
                        if (i % 4 === 3) await gpu.device.queue.onSubmittedWorkDone();
                        if (i >= (quick ? 6 : 16) && benchStage.ready()) break;
                    }
                    if (this.aborted) return null;
                    if (document.hidden) continue;

                    const warmCount = quick ? 8 : spec.warmFrames;
                    this.status.textContent = `Stage ${sIdx + 1} of ${STAGES.length}: warming ${spec.label}...`;
                    renderer.charts.hurry = 99;
                    for (let i = 0; i < warmCount && !this.aborted; i++) {
                        if (document.hidden) break;
                        benchStage.stepStage(1 / 60, spec.govern ? 1 / 60 : 0, spec.flySpeed);
                        const preview = i === warmCount - 1 ? currentView() : null;
                        renderer.frame(camera.view(), preview ?? target.createView());
                        if (i % 4 === 3) await gpu.device.queue.onSubmittedWorkDone();
                    }
                    renderer.charts.hurry = 0;
                    await gpu.device.queue.onSubmittedWorkDone();
                    if (this.aborted) return null;
                    if (document.hidden) continue;

                    // Measured uncapped frames on the standardized 1920 x 1080 offscreen target.
                    this.status.textContent = `Stage ${sIdx + 1} of ${STAGES.length}: measuring ${spec.label}...`;
                    const gpuWholes: number[] = [];
                    const wallFrames: number[] = [];
                    const passMaps: ReadonlyMap<string, number>[] = [];
                    renderer.watch = true;
                    renderer.timer.onWhole = (ms) => { if (ms > 0 && ms < 1000) gpuWholes.push(ms); };
                    renderer.timer.onFrame = (passes) => { passMaps.push(new Map(passes)); };

                    let interrupted = false;
                    let prevDone = Promise.resolve();
                    let lastDoneAt = performance.now();
                    for (let i = 0; i < measureCount; i++) {
                        if (this.aborted) { interrupted = true; break; }
                        if (document.hidden) { interrupted = true; break; }
                        benchStage.stepStage(1 / 60, spec.govern ? 1 / 60 : 0, spec.flySpeed);
                        const submittedAt = performance.now();
                        renderer.frame(camera.view(), target.createView());
                        const thisDone = gpu.device.queue.onSubmittedWorkDone().then(() => {
                            const finishedAt = performance.now();
                            const busy = finishedAt - Math.max(submittedAt, lastDoneAt);
                            lastDoneAt = finishedAt;
                            if (busy > 0 && busy < 1000) wallFrames.push(busy);
                        });
                        await prevDone;
                        prevDone = thisDone;
                        this.bar.value = baseProgress + ((i + 1) / measureCount) / STAGES.length;
                    }
                    await prevDone;
                    await gpu.device.queue.onSubmittedWorkDone();
                    await new Promise((done) => { setTimeout(done, 45); });
                    renderer.timer.onWhole = prevOnWhole;
                    renderer.timer.onFrame = prevOnFrame;
                    if (this.aborted) return null;
                    if (interrupted) continue;

                    const samples = gpu.timed && gpuWholes.length >= Math.floor(measureCount * 0.6) ? gpuWholes : wallFrames;
                    const { meanMs, p99Ms, fps } = summarizeTimes(samples);
                    stageDone = {
                        id: spec.id,
                        label: spec.label,
                        drawn: `${drawnW}x${spec.drawnHeight}`,
                        fps,
                        meanMs,
                        p99Ms,
                        splatsM: Number((renderer.drawn.splats / 1e6).toFixed(2)),
                        passes: gpu.timed ? splitPasses(passMaps) : null,
                    };
                    completed.push(stageDone);
                    this.renderTable(completed);
                }
            }

            if (this.aborted || completed.length < 4) return null;
            const stages = completed as unknown as BenchResult['stages'];
            const base: Omit<BenchResult, 'tweet'> = {
                version: 'v1',
                gpu: gpuTag(gpu),
                atomicsBits: gpu.atomics64 ? 64 : 32,
                roomGb: Number((1.5 * benchStage.roomShare).toFixed(1)),
                timed: gpu.timed,
                browser: browserTag(),
                stages,
            };
            const result: BenchResult = { ...base, tweet: formatBenchTweet(base) };
            this.bar.value = 1;
            this.tweet.value = result.tweet;
            this.copyBtn.disabled = false;
            this.againBtn.hidden = false;
            this.cancelBtn.textContent = 'Close';
            this.status.textContent = `Done (${result.tweet.length} of 280 characters). Click Copy result to share.`;
            return result;
        } finally {
            this.running = false;
            renderer.charts.hurry = 0;
            renderer.timer.onWhole = prevOnWhole;
            renderer.timer.onFrame = prevOnFrame;
            renderer.watch = savedWatch;
            target.destroy();
            settings.set(savedPreset ?? savedQuality);
            Object.assign(renderer.look, savedLook, { sun: [...savedLook.sun] });
            setLines(savedLines);
            await benchStage.restore(savedStage);
            renderer.upscaler.forget();
            fit();
            setPaused(false);
            if (this.aborted) {
                this.againBtn.hidden = false;
                this.cancelBtn.textContent = 'Close';
                this.status.textContent = 'Benchmark cancelled; restored your previous view and settings.';
            }
        }
    }
}
