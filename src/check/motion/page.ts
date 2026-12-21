/**
 * WHY: standalone interactive inspector (`motion.html`) for the owner's visual hand tests of E4
 * (independent motion) and E5 (shallow pool). Runs the CPU reference on a 2D canvas
 * with U (temporal smoothing) and I (2/3 upscale) toggles, diff-vs-truth view, quantitative suite runner,
 * console levers on `window.moteMotion`, and a separate WebGPU motion check.
 */
import type { E4CameraMotion } from './e4.ts';
import { buildE4Scene, type runE4Suite } from './e4.ts';
import type { E5CameraPreset, WaveVariant } from './e5.ts';
import { buildE5Scene, E5_SUN, e5CameraView, type runE5Suite } from './e5.ts';
import { clamp, DEFAULT_SUN, diffStats } from './math.ts';
import { DEFAULT_WATER, renderSplats, renderSupersampledTruth } from './raster.ts';
import type { MotionMode } from './temporal.ts';
import { DEFAULT_TEMPORAL, TemporalReference } from './temporal.ts';

type Experiment = 'e4' | 'e5';
type ViewOutput = 'live' | 'truth' | 'diff' | 'age';

interface State {
    experiment: Experiment;
    playing: boolean;
    frame: number;
    upscale: boolean;
    twoThirds: boolean;
    viewOutput: ViewOutput;
    // E4 controls
    e4Mode: MotionMode;
    e4Camera: E4CameraMotion;
    // E5 controls
    e5Variant: WaveVariant;
    e5Camera: E5CameraPreset;
    e5WaterMode: 'camera-only' | 'surface-motion' | 'reactive-bed' | 'reject-water';
    e5Refraction: boolean;
    e5RejectForeground: boolean;
    e5InjectGap: boolean;
    e5ExtinctionScale: number;
    e5WaveScale: number;
}

const SHOWN_W = 288;
const SHOWN_H = 162;

const state: State = {
    experiment: 'e4',
    playing: true,
    frame: 0,
    upscale: true,
    twoThirds: false,
    viewOutput: 'live',
    e4Mode: 'true-motion',
    e4Camera: 'still',
    e5Variant: 'displaced',
    e5Camera: 'bank-graze',
    e5WaterMode: 'reactive-bed',
    e5Refraction: true,
    e5RejectForeground: true,
    e5InjectGap: false,
    e5ExtinctionScale: 1,
    e5WaveScale: 1,
};

const temporal = new TemporalReference(SHOWN_W, SHOWN_H);

function byId<T extends HTMLElement>(id: string): T {
    const el = document.getElementById(id);
    if (!el) throw new Error(`missing element #${id}`);
    return el as T;
}

const canvas = byId<HTMLCanvasElement>('view');
canvas.width = SHOWN_W;
canvas.height = SHOWN_H;
const ctx = canvas.getContext('2d')!;
const imgData = ctx.createImageData(SHOWN_W, SHOWN_H);
const readoutEl = byId<HTMLElement>('readout');
const reportEl = byId<HTMLElement>('report');

function blitRgb(rgb: Float32Array): void {
    const d = imgData.data;
    for (let i = 0, p = 0; i < rgb.length; i += 3, p += 4) {
        d[p] = clamp(Math.round(rgb[i]!), 0, 255);
        d[p + 1] = clamp(Math.round(rgb[i + 1]!), 0, 255);
        d[p + 2] = clamp(Math.round(rgb[i + 2]!), 0, 255);
        d[p + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
}

function blitDiff(a: Float32Array, b: Float32Array): void {
    const d = imgData.data;
    for (let i = 0, p = 0; i < a.length; i += 3, p += 4) {
        const err = (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!)) / 3;
        const v = clamp(err * 6, 0, 255);
        d[p] = clamp(Math.round(v * 1.3), 0, 255);
        d[p + 1] = clamp(Math.round(v * 0.5), 0, 255);
        d[p + 2] = clamp(Math.round(255 - v), 0, 255);
        d[p + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
}

function renderOneFrame(): void {
    const drawnW = state.twoThirds ? Math.round((SHOWN_W * 2) / 3) : SHOWN_W;
    const drawnH = state.twoThirds ? Math.round((SHOWN_H * 2) / 3) : SHOWN_H;
    const wraps = state.experiment === 'e4' ? 46 : state.e5Camera === 'strafe' ? 60 : 0;
    if (wraps && state.frame % wraps === 0) temporal.forget();
    const shift = state.upscale ? temporal.shift(drawnW) : ([0, 0] as const);

    if (state.experiment === 'e4') {
        const fMod = state.frame % 46;
        const sc = buildE4Scene(fMod, 1 / 45, state.e4Camera, false);
        const r = renderSplats(sc.opaque, [], {
            width: drawnW, height: drawnH, view: sc.view, shift, sun: DEFAULT_SUN,
        });
        const out = temporal.step(r.frame, {
            ...DEFAULT_TEMPORAL,
            mode: state.e4Mode,
            upscale: state.upscale,
            showAge: state.viewOutput === 'age',
        });

        if (state.viewOutput === 'truth' || state.viewOutput === 'diff') {
            const truth = renderSupersampledTruth(sc.opaque, [], {
                width: SHOWN_W, height: SHOWN_H, view: sc.view, sun: DEFAULT_SUN,
            }, 3);
            if (state.viewOutput === 'truth') {
                blitRgb(truth.shown);
                readoutEl.textContent = `E4 truth (3x3 SS) | frame ${fMod} | patch x=${sc.patchX.toFixed(2)} m`;
            } else {
                blitDiff(out.shown, truth.shown);
                const st = diffStats(out.shown, truth.shown);
                readoutEl.textContent = `E4 diff (${state.e4Mode}) | mean ${st.mean.toFixed(2)}, p99 ${st.p99.toFixed(1)} / 255 | U=${state.upscale ? 'on' : 'off'} I=${state.twoThirds ? '2/3' : 'native'}`;
            }
        } else {
            blitRgb(out.shown);
            readoutEl.textContent = `E4 ${state.e4Mode} | cam ${state.e4Camera} | frame ${fMod} | U=${state.upscale ? 'on' : 'off'} I=${state.twoThirds ? '2/3' : 'native'} | young ${(out.youngShare * 100).toFixed(1)}%`;
        }
        return;
    }

    // E5 shallow pool.
    const fMod = state.frame % 60;
    const sc = buildE5Scene({
        variant: state.e5Variant,
        t: state.frame / 30,
        dt: 1 / 30,
        spacing: 0.06,
        ampScale: state.e5WaveScale,
        injectGap: state.e5InjectGap,
    });
    const view = e5CameraView(state.e5Camera, fMod);
    const waterMotion: 'surface' | 'bed' = state.e5WaterMode === 'surface-motion' ? 'surface' : 'bed';
    const wCfg = {
        ...DEFAULT_WATER,
        extinction: [
            DEFAULT_WATER.extinction[0] * state.e5ExtinctionScale,
            DEFAULT_WATER.extinction[1] * state.e5ExtinctionScale,
            DEFAULT_WATER.extinction[2] * state.e5ExtinctionScale,
        ] as [number, number, number],
        refraction: state.e5Refraction ? 18 : 0,
        rejectForeground: state.e5RejectForeground,
        waterMotion,
    };
    const r = renderSplats(sc.opaque, sc.water, {
        width: drawnW, height: drawnH, view, shift, sun: E5_SUN, water: wCfg,
    });
    const mode: MotionMode = state.e5WaterMode === 'camera-only'
        ? 'camera-only'
        : state.e5WaterMode === 'reject-water'
            ? 'reject'
            : 'true-motion';
    const useReactive = state.e5WaterMode === 'reactive-bed' || state.e5WaterMode === 'reject-water';

    const input = mode === 'reject' ? { ...r.frame, reactive: Float32Array.from(r.waterMask) } : r.frame;
    const out = temporal.step(input, {
        ...DEFAULT_TEMPORAL,
        mode,
        useReactive,
        upscale: state.upscale,
        showAge: state.viewOutput === 'age',
    });

    if (state.viewOutput === 'truth' || state.viewOutput === 'diff') {
        const truth = renderSupersampledTruth(sc.opaque, sc.water, {
            width: SHOWN_W, height: SHOWN_H, view, sun: E5_SUN, water: wCfg,
        }, 3);
        if (state.viewOutput === 'truth') {
            blitRgb(truth.shown);
            readoutEl.textContent = `E5 truth (${state.e5Variant}) | frame ${fMod} | leaked ${r.foregroundLeaked} rejected ${r.foregroundRejected}`;
        } else {
            blitDiff(out.shown, truth.shown);
            const st = diffStats(out.shown, truth.shown);
            readoutEl.textContent = `E5 diff (${state.e5WaterMode}) | mean ${st.mean.toFixed(2)}, p99 ${st.p99.toFixed(1)} | leaked ${r.foregroundLeaked} gaps ${r.waterOverGap}`;
        }
    } else {
        blitRgb(out.shown);
        readoutEl.textContent = `E5 ${state.e5Variant} | ${state.e5WaterMode} | cam ${state.e5Camera} | U=${state.upscale ? 'on' : 'off'} I=${state.twoThirds ? '2/3' : 'native'} | refr leaked=${r.foregroundLeaked} rejected=${r.foregroundRejected} gaps=${r.waterOverGap}`;
    }
}

function syncControls(): void {
    (byId<HTMLSelectElement>('exp')).value = state.experiment;
    (byId<HTMLSelectElement>('e4-mode')).value = state.e4Mode;
    (byId<HTMLSelectElement>('e4-cam')).value = state.e4Camera;
    (byId<HTMLSelectElement>('e5-var')).value = state.e5Variant;
    (byId<HTMLSelectElement>('e5-cam')).value = state.e5Camera;
    (byId<HTMLSelectElement>('e5-water-mode')).value = state.e5WaterMode;
    (byId<HTMLSelectElement>('view-out')).value = state.viewOutput;
    (byId<HTMLInputElement>('opt-u')).checked = state.upscale;
    (byId<HTMLInputElement>('opt-i')).checked = state.twoThirds;
    (byId<HTMLInputElement>('opt-refr')).checked = state.e5Refraction;
    (byId<HTMLInputElement>('opt-fg')).checked = state.e5RejectForeground;
    (byId<HTMLInputElement>('opt-gap')).checked = state.e5InjectGap;
    byId<HTMLElement>('e4-box').hidden = state.experiment !== 'e4';
    byId<HTMLElement>('e5-box').hidden = state.experiment !== 'e5';
    byId<HTMLButtonElement>('btn-play').textContent = state.playing ? 'Pause (Space)' : 'Play (Space)';
}

function bindEvents(): void {
    byId<HTMLSelectElement>('exp').addEventListener('change', (e) => {
        state.experiment = (e.target as HTMLSelectElement).value as Experiment;
        temporal.forget();
        state.frame = 0;
        syncControls();
        renderOneFrame();
    });
    byId<HTMLSelectElement>('e4-mode').addEventListener('change', (e) => {
        state.e4Mode = (e.target as HTMLSelectElement).value as MotionMode;
        temporal.forget();
        renderOneFrame();
    });
    byId<HTMLSelectElement>('e4-cam').addEventListener('change', (e) => {
        state.e4Camera = (e.target as HTMLSelectElement).value as E4CameraMotion;
        temporal.forget();
        state.frame = 0;
        renderOneFrame();
    });
    byId<HTMLSelectElement>('e5-var').addEventListener('change', (e) => {
        state.e5Variant = (e.target as HTMLSelectElement).value as WaveVariant;
        temporal.forget();
        renderOneFrame();
    });
    byId<HTMLSelectElement>('e5-cam').addEventListener('change', (e) => {
        state.e5Camera = (e.target as HTMLSelectElement).value as E5CameraPreset;
        temporal.forget();
        renderOneFrame();
    });
    byId<HTMLSelectElement>('e5-water-mode').addEventListener('change', (e) => {
        state.e5WaterMode = (e.target as HTMLSelectElement).value as State['e5WaterMode'];
        temporal.forget();
        renderOneFrame();
    });
    byId<HTMLSelectElement>('view-out').addEventListener('change', (e) => {
        state.viewOutput = (e.target as HTMLSelectElement).value as ViewOutput;
        renderOneFrame();
    });
    byId<HTMLInputElement>('opt-u').addEventListener('change', (e) => {
        state.upscale = (e.target as HTMLInputElement).checked;
        temporal.forget();
        renderOneFrame();
    });
    byId<HTMLInputElement>('opt-i').addEventListener('change', (e) => {
        state.twoThirds = (e.target as HTMLInputElement).checked;
        temporal.forget();
        renderOneFrame();
    });
    byId<HTMLInputElement>('opt-refr').addEventListener('change', (e) => {
        state.e5Refraction = (e.target as HTMLInputElement).checked;
        temporal.forget();
        renderOneFrame();
    });
    byId<HTMLInputElement>('opt-fg').addEventListener('change', (e) => {
        state.e5RejectForeground = (e.target as HTMLInputElement).checked;
        temporal.forget();
        renderOneFrame();
    });
    byId<HTMLInputElement>('opt-gap').addEventListener('change', (e) => {
        state.e5InjectGap = (e.target as HTMLInputElement).checked;
        temporal.forget();
        renderOneFrame();
    });
    byId<HTMLButtonElement>('btn-play').addEventListener('click', () => {
        state.playing = !state.playing;
        syncControls();
    });
    byId<HTMLButtonElement>('btn-step').addEventListener('click', () => {
        state.playing = false;
        state.frame++;
        syncControls();
        renderOneFrame();
    });
    const suite = byId<HTMLButtonElement>('btn-suite');
    const gpu = byId<HTMLButtonElement>('btn-gpu');
    suite.addEventListener('click', async () => {
        suite.disabled = gpu.disabled = true;
        reportEl.textContent = 'Running E4 and E5 on the CPU…';
        try {
            const { e4, e5 } = await moteMotion.runSuite();
            const lines: string[] = [];
            lines.push(`E4 Gate: ${e4.gatePassed ? 'CLEARED' : 'BLOCKED'}`);
            for (const c of e4.checks) lines.push(`  [${c.pass ? 'PASS' : 'FAIL'}] ${c.name}: ${c.detail}`);
            lines.push('');
            lines.push(`E5 All Checks: ${e5.allPassed ? 'PASSED' : 'FAILED'}`);
            for (const c of e5.checks) lines.push(`  [${c.pass ? 'PASS' : 'FAIL'}] ${c.name}: ${c.detail}`);
            reportEl.textContent = lines.join('\n');
        } catch (error) {
            reportEl.textContent = String(error);
        } finally {
            suite.disabled = gpu.disabled = false;
        }
    });
    gpu.addEventListener('click', async () => {
        suite.disabled = gpu.disabled = true;
        reportEl.textContent = 'Comparing motion on the GPU…';
        try {
            const { runGpuE4 } = await import('./gpu.ts');
            const result = await runGpuE4(state.twoThirds);
            const lines = result.rows.map(row =>
                row.mode.padEnd(10) + row.mean.toFixed(3) + '    ' + row.p99.toFixed(1));
            reportEl.textContent = [
                'E4 WebGPU · width ' + result.drawWidth + ' to ' + result.width + ' · ' + (result.passed ? 'PASS' : 'FAIL'),
                'Against the settled patch · steps of 255',
                'Mode      Mean     Worst frame p99', ...lines, 'Frozen maximum difference ' + result.frozenMax,
            ].join('\n');
        } catch (err) {
            reportEl.textContent = `WebGPU check unavailable: ${err instanceof Error ? err.message : String(err)}`;
        } finally {
            suite.disabled = gpu.disabled = false;
        }
    });

    window.addEventListener('keydown', (e) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.code === 'Space' && e.target instanceof HTMLElement && e.target.matches('button,input,select')) return;
        if (e.code === 'KeyU') {
            state.upscale = !state.upscale;
            temporal.forget();
            syncControls();
            renderOneFrame();
        } else if (e.code === 'KeyI') {
            state.twoThirds = !state.twoThirds;
            temporal.forget();
            syncControls();
            renderOneFrame();
        } else if (e.code === 'Space') {
            state.playing = !state.playing;
            syncControls();
            e.preventDefault();
        } else if (e.code === 'Period') {
            state.playing = false;
            state.frame++;
            syncControls();
            renderOneFrame();
        } else if (e.code === 'Digit1') {
            state.frame = 0;
            state.experiment = 'e4';
            temporal.forget();
            syncControls();
            renderOneFrame();
        } else if (e.code === 'Digit2') {
            state.frame = 0;
            state.experiment = 'e5';
            temporal.forget();
            syncControls();
            renderOneFrame();
        }
    });
}

// Console levers matching mote's `window.mote` convention.
const moteMotion = {
    state,
    async runSuite(): Promise<{ e4: ReturnType<typeof runE4Suite>; e5: ReturnType<typeof runE5Suite> }> {
        const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
        try {
            return await new Promise((resolve, reject) => {
                worker.onmessage = e => resolve(e.data);
                worker.onerror = e => reject(new Error(e.message));
            });
        } finally {
            worker.terminate();
        }
    },
    extinction(scale: number): void { state.e5ExtinctionScale = clamp(scale, 0.1, 4); renderOneFrame(); },
    waves(scale: number): void { state.e5WaveScale = clamp(scale, 0, 2.5); renderOneFrame(); },
    reset(): void { temporal.forget(); state.frame = 0; renderOneFrame(); },
};
(window as unknown as { moteMotion: typeof moteMotion }).moteMotion = moteMotion;

let lastTick = 0;
function loop(now: number): void {
    if (state.playing && now - lastTick >= 80) {
        lastTick = now;
        state.frame++;
        renderOneFrame();
    }
    requestAnimationFrame(loop);
}

bindEvents();
syncControls();
renderOneFrame();
requestAnimationFrame(loop);
