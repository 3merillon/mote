/**
 * WHY: every constant that shapes the look can be turned in the browser's console while the picture runs. These are the levers of `window.mote` that belong to the
 * renderer and the page; a scene adds its own (`Stage.levers`). README.md has a line for each.
 */
import type { Camera } from './camera.ts';
import type { Gpu } from './gpu/device.ts';
import type { Renderer } from './gpu/frame.ts';
import type { Lighting } from './lighting.ts';
import type { Preset, Quality, Settings } from './quality.ts';

/** What `mote.show` calls things, and what they are in the renderer: every splat drawn whether needed or not, colour by page, a sky that cannot be
 * mistaken for ground, detail that slides in rather than switches, the pop meter (draws everything twice), gaps closed, splats blended. */
const SHOWN = { everything: 'everything', pages: 'showPages', magenta: 'magenta', slide: 'slide', pops: 'pops', gaps: 'closing', blended: 'filter' } as const;

/** What they turn. `watch` and `height` are the page's own: whether each pass is timed, and how many lines are drawn. */
export interface Turned {
    readonly gpu: Gpu; readonly renderer: Renderer; readonly camera: Camera; readonly light: Lighting; readonly settings: Settings;
    cinematic(value?: boolean | number): number;
    watch(on?: boolean): boolean;
    height(lines?: number): number;
    benchmark?(options?: { quick?: boolean; clean?: boolean }): Promise<unknown>;
    reset?(): void;
}

export function leversOf({ gpu, renderer, camera, light, settings, cinematic, watch, height, benchmark, reset }: Turned): Record<string, unknown> {
    const { look } = renderer;
    const lever = <K extends 'radius' | 'spacing' | 'widest' | 'blend' | 'detail' | 'build' | 'bounce' | 'exposure'>(name: K) => (value?: number): number => {
        if (value !== undefined && value > 0) look[name] = value;
        return look[name];
    };
    return {
        radius: lever('radius'),
        spacing: lever('spacing'),
        widest: lever('widest'),
        blend: lever('blend'),
        detail: lever('detail'),
        build: lever('build'),
        bounce: lever('bounce'),
        colouredBounce: (on?: boolean) => { if (on !== undefined) light.set({ colouredBounce: on }); return look.colouredBounce; },
        exposure: lever('exposure'),
        /** Switches for looking at the engine itself. What is given is changed. */
        show: (wanted: Partial<Record<keyof typeof SHOWN, boolean>> = {}) => {
            for (const [name, on] of Object.entries(wanted)) { const at = SHOWN[name as keyof typeof SHOWN]; if (at && typeof on === 'boolean') look[at] = on; }
            return Object.fromEntries(Object.entries(SHOWN).map(([name, at]) => [name, look[at]]));
        },
        /** How light becomes a picture: 1 along AgX, 0 along the curve before it; and how much contrast and colour is given back to AgX (tone.wgsl). */
        tone: (value?: number) => { if (value !== undefined && value >= 0 && value <= 1) light.set({ tone: value }); return look.tone; },
        shade: (value?: number) => { if (value !== undefined) light.set({ open: value }); return look.open; },
        punch: (value?: number) => { if (value !== undefined && value >= 0 && value <= 1.5) look.punch = value; return look.punch; },
        /** The air of twelve bands of light, or as it was before, of three colours. */
        bands: (on?: boolean) => { if (on !== undefined) light.set({ bands: on }); return look.bands; },
        /** How wet the open ground is, 0 to 1. 'own': as the rain leaves it (src/world/weather.ts). */
        wet: (value?: number | 'own') => { if (value === 'own') look.wet = null; else if (value !== undefined && value >= 0 && value <= 1) look.wet = value; return look.wet ?? renderer.rained; },
        /** How soft shadows are, times what the breadth of the sun makes them. */
        softness: (value?: number) => { if (value !== undefined) light.set({ softness: value }); return look.softness; },
        haze: (value?: number) => { if (value !== undefined && value >= 0) look.haze = value; return look.haze; },
        skyline: (on?: boolean) => { if (on !== undefined) light.set({ skyline: on }); return look.skyline; },
        upscale: (on?: boolean) => { if (on !== undefined) settings.set({ smooth: on }); return look.upscale; },
        /** One of the sets, or any of the values that make one: src/quality.ts. */
        quality: (wanted?: Preset | Partial<Quality>) => { if (wanted !== undefined) settings.set(wanted); return { set: settings.preset ?? 'own', ...settings.now }; },
        /** Keep pass timings available through `renderer.timer` while the panel is hidden. */
        watch,
        sharpen: (value?: number) => { if (value !== undefined && value >= 0 && value <= 1) renderer.upscaler.sharpness = value; return renderer.upscaler.sharpness; },
        history: (frames?: number) => { if (frames !== undefined && frames >= 1) renderer.upscaler.most = frames; return renderer.upscaler.most; },
        ages: (on?: boolean) => { renderer.upscaler.showAge = on ?? renderer.upscaler.showAge; return renderer.upscaler.showAge; },
        shownDetail: (share?: number) => { if (share !== undefined && share >= 0 && share <= 1) look.shownDetail = share; return look.shownDetail; },
        height,
        benchmark: (options?: { quick?: boolean; clean?: boolean }) => (benchmark ? benchmark(options) : Promise.resolve(null)),
        reset: () => reset?.(),
        sun: (x?: number, y?: number, z?: number) => {
            if (x !== undefined && y !== undefined && z !== undefined) look.sun = [x, y, z];
            return look.sun;
        },
        errors: gpu.errors,
        cinematic,
        camera, renderer, gpu,
    };
}
