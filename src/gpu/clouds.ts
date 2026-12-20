/**
 * WHY: volumetric and thin planetary clouds on the card. Bakes seamless 3D noise tiles once at start-up,
 * keeps two nested world-snapped 3D light caches (inner 24 km, outer 112 km, rebuilt only when sun, wind or eye moves),
 * and follows clouds at half size on a grid independent of the upscaler's shift.
 */
import type { Vec3, View } from '../camera.ts';
import type { Gpu } from './device.ts';
import { Records, structLayout } from './layout.ts';
import { bind, computeProgram, shaderText } from './programs.ts';

const NOISE_SIZE = 96;
const DETAIL_SIZE = 48;
const CACHE_X = 64;
const CACHE_Y = 24;
const CACHE_MIPS = 4;               // 64x24x64 -> 32x12x32 -> 16x6x16 -> 8x3x8
const INNER_HALF = 12;              // km
const OUTER_HALF = 56;              // km

const MACRO_A_KM = 4200;
const MACRO_B_KM = 240;
const SHAPE_KM = 17;
const DETAIL_KM = 2.6;
const CIRRUS_KM = 58;

const FLAG_RESET = 2;
const FLAG_CACHED = 4;

const mod1 = (x: number): number => ((x % 1) + 1) % 1;
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// The prevailing wind is east at the start. Rotating the noise axes with the eye moved the ice even in still air.
const WIND = unit([-4, 0, -1]);

export interface CloudSettings {
    cover: number;
    base: number;
    thick: number;
    density: number;
    erosion: number;
    wind: number;
    shafts: number;
    cirrus: number;
}

interface Programs {
    readonly makeCells: GPUComputePipeline;
    readonly makeDetail: GPUComputePipeline;
    readonly bake: GPUComputePipeline;
    readonly mip: GPUComputePipeline;
    readonly depth: GPUComputePipeline;
    readonly march: GPUComputePipeline;
    readonly resolve: GPUComputePipeline;
    readonly compose: GPUComputePipeline;
}

interface Was {
    eyeKm: Vec3;
    right: Vec3;
    up: Vec3;
    ahead: Vec3;
    focal: number;
    width: number;
    height: number;
}

interface ScreenGroups {
    depth: GPUBindGroup;
    march: GPUBindGroup;
    resolve: [GPUBindGroup, GPUBindGroup];
    compose: [GPUBindGroup, GPUBindGroup];
}

export class Clouds {
    /** Cloud light and transmittance of the last frame kept for smoothing. For the flight check. */
    get result(): GPUTexture | null { return this.histRad[this.flip ^ 1] ?? null; }

    /** What shade.wgsl binds at slots 24..28: uniform, cells, light0, light1, repeat sampler. */
    readonly looks: (GPUBuffer | GPUTextureView | GPUSampler)[];
    readonly uniform: GPUBuffer;

    private readonly gpu: Gpu;
    private readonly record = new Records(structLayout(shaderText('cloud-record'), 'CloudFrame'));
    private readonly cells: GPUTexture;
    private readonly detail: GPUTexture;
    private readonly lights: [GPUTexture, GPUTexture];
    private readonly repeat: GPUSampler;
    private readonly clamp: GPUSampler;
    private readonly whichBuffers: [GPUBuffer, GPUBuffer];

    private programs: Programs | null = null;
    private frameUniform: GPUBuffer | null = null;
    private airLooks: GPUTextureView[] = [];
    private bakeGroups: [GPUBindGroup, GPUBindGroup] | null = null;
    private mipGroups: [GPUBindGroup[], GPUBindGroup[]] = [[], []];

    private width = 0;
    private height = 0;
    private halfW = 0;
    private halfH = 0;
    private depthMm: GPUTexture | null = null;
    private rawRad: GPUTexture | null = null;
    private rawDepth: GPUTexture | null = null;
    private histRad: GPUTexture[] = [];
    private histDepth: GPUTexture[] = [];
    private srcPic: GPUTexture | null = null;
    private dstPic: GPUTexture | null = null;
    private screenGroups: ScreenGroups | null = null;

    // World-locked anchor frame for the two nested 3D light caches.
    private anchorUp: Vec3 = [0, 1, 0];
    private anchorRight: Vec3 = [1, 0, 0];
    private anchorFwd: Vec3 = [0, 0, 1];
    private anchorOriginKm: Vec3 = [0, 0, 0];
    private anchored = false;
    private innerKey = '';
    private outerKey = '';
    private cachedValid = false;
    private dirtyInner = true;
    private dirtyOuter = true;

    // Wind state and temporal reprojection state.
    private driftKm: Vec3 = [0, 0, 0];
    private windTime = 0;
    private lastTimeMs = 0;
    private flip = 0;
    private was: Was | null = null;
    private lastSun: Vec3 = [0, 1, 0];

    constructor(gpu: Gpu) {
        this.gpu = gpu;
        const { device } = gpu;
        this.uniform = device.createBuffer({ label: 'cloud frame', size: this.record.layout.size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        const texUsage = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING;
        this.cells = device.createTexture({ label: 'cloud cells', size: [NOISE_SIZE, NOISE_SIZE, NOISE_SIZE], dimension: '3d', format: 'rgba8unorm', usage: texUsage });
        this.detail = device.createTexture({ label: 'cloud detail', size: [DETAIL_SIZE, DETAIL_SIZE, DETAIL_SIZE], dimension: '3d', format: 'rgba8unorm', usage: texUsage });
        const makeLight = (label: string): GPUTexture => device.createTexture({
            label, size: [CACHE_X, CACHE_Y, CACHE_X], dimension: '3d', format: 'rgba8unorm', mipLevelCount: CACHE_MIPS, usage: texUsage,
        });
        this.lights = [makeLight('cloud light inner'), makeLight('cloud light outer')];
        this.repeat = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' });
        this.clamp = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' });
        this.whichBuffers = [0, 1].map((k) => {
            const buf = device.createBuffer({ label: `cloud cascade ${k}`, size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            device.queue.writeBuffer(buf, 0, new Uint32Array([k, 0, 0, 0]));
            return buf;
        }) as [GPUBuffer, GPUBuffer];
        this.looks = [this.uniform, this.cells.createView(), this.lights[0].createView(), this.lights[1].createView(), this.repeat];
    }

    async load(frameUniform: GPUBuffer, airLooks: GPUTextureView[]): Promise<void> {
        if (this.programs) return;
        this.frameUniform = frameUniform;
        this.airLooks = airLooks;
        const { gpu } = this;
        const [makeCells, makeDetail, bake, mip, depth, march, resolve, compose] = await Promise.all([
            computeProgram(gpu, 'cloud-noise', { entry: 'make_cells' }),
            computeProgram(gpu, 'cloud-noise', { entry: 'make_detail' }),
            computeProgram(gpu, 'cloud-cache', { entry: 'bake' }),
            computeProgram(gpu, 'cloud-cache', { entry: 'mip' }),
            computeProgram(gpu, 'cloud-depth'),
            computeProgram(gpu, 'cloud-march'),
            computeProgram(gpu, 'cloud-resolve'),
            computeProgram(gpu, 'cloud-compose'),
        ]);
        this.programs = { makeCells, makeDetail, bake, mip, depth, march, resolve, compose };

        // Bake both seamless 3D noise volumes once on the card at start-up.
        const encoder = gpu.device.createCommandEncoder({ label: 'cloud noise bake' });
        const pass = encoder.beginComputePass({ label: 'cloud noise' });
        pass.setPipeline(makeCells);
        pass.setBindGroup(0, bind(gpu, makeCells, this.cells.createView()));
        pass.dispatchWorkgroups(NOISE_SIZE / 4, NOISE_SIZE / 4, NOISE_SIZE / 4);
        pass.setPipeline(makeDetail);
        pass.setBindGroup(0, bind(gpu, makeDetail, this.detail.createView()));
        pass.dispatchWorkgroups(DETAIL_SIZE / 4, DETAIL_SIZE / 4, DETAIL_SIZE / 4);
        pass.end();
        gpu.device.queue.submit([encoder.finish()]);

        // Prebuild cascade bake and 3D mip downsample bind groups.
        const cellsView = this.cells.createView();
        this.bakeGroups = [0, 1].map((k) => bind(
            gpu, bake, frameUniform, this.uniform, this.whichBuffers[k]!, cellsView, this.repeat,
            this.lights[k]!.createView({ baseMipLevel: 0, mipLevelCount: 1 }),
        )) as [GPUBindGroup, GPUBindGroup];
        this.mipGroups = [0, 1].map((k) => Array.from({ length: CACHE_MIPS - 1 }, (_, m) => bind(
            gpu, mip, null, null, null, null, null,
            this.lights[k]!.createView({ baseMipLevel: m + 1, mipLevelCount: 1 }),
            this.lights[k]!.createView({ baseMipLevel: m, mipLevelCount: 1 }),
        ))) as [GPUBindGroup[], GPUBindGroup[]];
    }

    resize(width: number, height: number): void {
        if (width === this.width && height === this.height) return;
        this.width = width;
        this.height = height;
        this.halfW = Math.max(1, Math.ceil(width / 2));
        this.halfH = Math.max(1, Math.ceil(height / 2));
        for (const old of [this.depthMm, this.rawRad, this.rawDepth, ...this.histRad, ...this.histDepth]) old?.destroy();
        const { device } = this.gpu;
        const usage = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING;
        const make = (label: string, format: GPUTextureFormat, extra = 0): GPUTexture =>
            device.createTexture({ label, size: [this.halfW, this.halfH], format, usage: usage | extra });
        this.depthMm = make('cloud depth minmax', 'rg32float');
        this.rawRad = make('cloud raw rad', 'rgba16float');
        this.rawDepth = make('cloud raw depth', 'r32float');
        this.histRad = [0, 1].map(i => make(`cloud hist rad ${i}`, 'rgba16float', GPUTextureUsage.COPY_SRC));
        this.histDepth = [make('cloud hist depth 0', 'rg32float'), make('cloud hist depth 1', 'rg32float')];
        this.screenGroups = null;
        this.forgetHistory();
    }

    /** Clears temporal history (resize, scene change, teleport). */
    forgetHistory(): void {
        this.was = null;
        this.flip = 0;
    }

    /** Clears both temporal history and cached 3D lighting (new scene). */
    forget(): void {
        this.forgetHistory();
        this.anchored = false;
        this.innerKey = '';
        this.outerKey = '';
        this.cachedValid = false;
        this.dirtyInner = true;
        this.dirtyOuter = true;
    }

    /** Updates world-locked phases, cascade anchors and CloudFrame uniform for the frame about to draw. */
    plan(
        view: View,
        sun: Vec3,
        highKm: number,
        settings: CloudSettings,
        temporal: boolean,
        real: boolean,
    ): void {
        const now = performance.now();
        const dt = this.lastTimeMs > 0 ? Math.min(0.1, Math.max(0, (now - this.lastTimeMs) / 1000)) : 0;
        this.lastTimeMs = now;

        const eyeKm: Vec3 = [view.eye[0] * 0.001, view.eye[1] * 0.001, view.eye[2] * 0.001];
        const eyeUp = unit(eyeKm);

        // Wind advection: 0 by default so a still eye produces a still picture.
        let windStepKm: Vec3 = [0, 0, 0];
        if (real && settings.cover > 0 && settings.wind > 0 && dt > 0) {
            const step = settings.wind * 0.001 * dt;
            windStepKm = [WIND[0] * step, WIND[1] * step, WIND[2] * step];
            this.driftKm = [this.driftKm[0] + windStepKm[0], this.driftKm[1] + windStepKm[1], this.driftKm[2] + windStepKm[2]];
            this.windTime += (settings.wind / 30) * dt;
        }

        // Detect large jumps (e.g. O to orbit, R back to ground) so history resets immediately.
        const jumped = !this.was || Math.hypot(eyeKm[0] - this.was.eyeKm[0], eyeKm[1] - this.was.eyeKm[1], eyeKm[2] - this.was.eyeKm[2]) > 5;
        const sunJumped = dot(sun, this.lastSun) < Math.cos(1.5 * Math.PI / 180);
        const reset = jumped || !temporal || sunJumped;

        // World-snapped tangent anchor for the two nested 3D light caches (re-orients only every ~220 km).
        const active = real && settings.cover > 0.001;
        if (!active) this.forgetHistory();
        const needCache = active && highKm <= 30;
        if (needCache) {
            if (!this.anchored || dot(eyeUp, this.anchorUp) < Math.cos(2 * Math.PI / 180)) {
                this.anchorUp = eyeUp;
                const ref: Vec3 = Math.abs(eyeUp[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
                this.anchorRight = unit(cross(ref, eyeUp));
                this.anchorFwd = unit(cross(eyeUp, this.anchorRight));
                this.anchorOriginKm = [...eyeKm];
                this.anchored = true;
                this.innerKey = '';
                this.outerKey = '';
            }
            const dKm = sub(eyeKm, this.anchorOriginKm);
            const ex = dot(dKm, this.anchorRight);
            const ez = dot(dKm, this.anchorFwd);
            const tex0 = (2 * INNER_HALF) / CACHE_X;
            const tex1 = (2 * OUTER_HALF) / CACHE_X;
            const ix = Math.round(ex / tex0), iz = Math.round(ez / tex0);
            const ox = Math.round(ex / tex1), oz = Math.round(ez / tex1);
            const dx0 = ex - ix * tex0, dz0 = ez - iz * tex0;
            const dx1 = ex - ox * tex1, dz1 = ez - oz * tex1;

            const innerOff: Vec3 = [
                this.anchorRight[0] * dx0 + this.anchorFwd[0] * dz0,
                this.anchorRight[1] * dx0 + this.anchorFwd[1] * dz0,
                this.anchorRight[2] * dx0 + this.anchorFwd[2] * dz0,
            ];
            const outerOff: Vec3 = [
                this.anchorRight[0] * dx1 + this.anchorFwd[0] * dz1,
                this.anchorRight[1] * dx1 + this.anchorFwd[1] * dz1,
                this.anchorRight[2] * dx1 + this.anchorFwd[2] * dz1,
            ];

            const sunKey = `${sun[0].toFixed(4)},${sun[1].toFixed(4)},${sun[2].toFixed(4)}`;
            const paramKey = `${settings.cover.toFixed(3)},${settings.base.toFixed(2)},${settings.thick.toFixed(2)},${settings.density.toFixed(2)},${this.windTime.toFixed(4)}`;
            const k0 = `${ix},${iz}|${sunKey}|${paramKey}`;
            const k1 = `${ox},${oz}|${sunKey}|${paramKey}`;
            this.dirtyInner = k0 !== this.innerKey;
            this.dirtyOuter = k1 !== this.outerKey;
            this.innerKey = k0;
            this.outerKey = k1;
            this.cachedValid = true;

            this.record.set('c_right', this.anchorRight);
            this.record.set('c_fwd', this.anchorFwd);
            this.record.set('c_up', this.anchorUp);
            this.record.set('inner_off', innerOff);
            this.record.set('outer_off', outerOff);
        } else {
            this.dirtyInner = false;
            this.dirtyOuter = false;
            this.cachedValid = false;
            this.record.set('c_right', [1, 0, 0]);
            this.record.set('c_fwd', [0, 0, 1]);
            this.record.set('c_up', eyeUp);
            this.record.set('inner_off', [0, 0, 0]);
            this.record.set('outer_off', [0, 0, 0]);
        }

        // Exact f64 wrapped phases modulo 1 for zero jitter across the whole Earth.
        const phase = (driftScale: number, period: number): Vec3 => [
            mod1((eyeKm[0] - this.driftKm[0] * driftScale) / period),
            mod1((eyeKm[1] - this.driftKm[1] * driftScale) / period),
            mod1((eyeKm[2] - this.driftKm[2] * driftScale) / period),
        ];
        // Stretch the eye by the same amount as the ray, before wrapping the noise coordinates.
        const cirEye: Vec3 = [
            eyeKm[0] - this.driftKm[0] * 1.4,
            eyeKm[1] - this.driftKm[1] * 1.4,
            eyeKm[2] - this.driftKm[2] * 1.4,
        ];
        const cirAlong = dot(cirEye, WIND);
        const phaseCirrus: Vec3 = [
            mod1((cirEye[0] - WIND[0] * (0.72 * cirAlong)) / CIRRUS_KM),
            mod1((cirEye[1] - WIND[1] * (0.72 * cirAlong)) / CIRRUS_KM),
            mod1((cirEye[2] - WIND[2] * (0.72 * cirAlong)) / CIRRUS_KM),
        ];

        const movedKm: Vec3 = this.was
            ? [eyeKm[0] - this.was.eyeKm[0] - windStepKm[0], eyeKm[1] - this.was.eyeKm[1] - windStepKm[1], eyeKm[2] - this.was.eyeKm[2] - windStepKm[2]]
            : [0, 0, 0];

        const flags = (reset ? FLAG_RESET : 0) | (this.cachedValid ? FLAG_CACHED : 0);
        const focal = (0.5 * this.height) / Math.tan(view.fov * 0.5);

        const r = this.record;
        r.set('eye_up', eyeUp);
        r.set('cover', active ? settings.cover : 0);
        r.set('base', settings.base);
        r.set('thick', settings.thick);
        r.set('density', settings.density);
        r.set('inner_half', INNER_HALF);
        r.set('outer_half', OUTER_HALF);
        r.set('phase_macro_a', phase(0.15, MACRO_A_KM));
        r.set('shafts', settings.shafts);
        r.set('phase_macro_b', phase(0.35, MACRO_B_KM));
        r.set('cirrus', settings.cirrus);
        r.set('phase_shape', phase(1.0, SHAPE_KM));
        r.set('wind_time', this.windTime);
        r.set('phase_detail', phase(1.15, DETAIL_KM));
        r.set('flags', flags);
        r.set('phase_cirrus', phaseCirrus);
        r.set('wind_dir', WIND);
        r.set('half_width', this.halfW);
        r.set('moved_km', movedKm);
        r.set('half_height', this.halfH);
        r.set('was_right', this.was?.right ?? view.right);
        r.set('was_focal', this.was?.focal ?? focal);
        r.set('was_up', this.was?.up ?? view.up);
        r.set('was_width', this.was?.width ?? this.width);
        r.set('was_ahead', this.was?.ahead ?? view.ahead);
        r.set('was_height', this.was?.height ?? this.height);
        r.set('erosion', settings.erosion);
        this.gpu.device.queue.writeBuffer(this.uniform, 0, r.bytes);
        this.lastSun = [...sun];
    }

    /** Update the light volumes only when the sun, the clouds or the grid has changed. */
    prepare(encoder: GPUCommandEncoder, named: (label: string) => GPUComputePassDescriptor): void {
        const p = this.programs;
        if (!p || !this.bakeGroups || (!this.dirtyInner && !this.dirtyOuter)) return;
        const pass = encoder.beginComputePass(named('clouds'));
        const update = (k: 0 | 1): void => {
            pass.setPipeline(p.bake);
            pass.setBindGroup(0, this.bakeGroups![k]);
            pass.dispatchWorkgroups(CACHE_X / 4, CACHE_Y / 4, CACHE_X / 4);
            pass.setPipeline(p.mip);
            let w = CACHE_X, h = CACHE_Y, d = CACHE_X;
            for (const group of this.mipGroups[k]) {
                w = Math.max(1, w >> 1);
                h = Math.max(1, h >> 1);
                d = Math.max(1, d >> 1);
                pass.setBindGroup(0, group);
                pass.dispatchWorkgroups(Math.ceil(w / 4), Math.ceil(h / 4), Math.ceil(d / 4));
            }
        };
        if (this.dirtyInner) update(0);
        if (this.dirtyOuter) update(1);
        pass.end();
        this.dirtyInner = false;
        this.dirtyOuter = false;
    }

    private bindScreen(srcPic: GPUTexture, dstPic: GPUTexture): ScreenGroups {
        const { gpu, programs: p, frameUniform, uniform, airLooks, depthMm, rawRad, rawDepth, histRad, histDepth } = this;
        if (!p || !frameUniform || !depthMm || !rawRad || !rawDepth || histRad.length < 2 || histDepth.length < 2) {
            throw new Error('clouds not ready');
        }
        const [through, many, whole, added, left_] = airLooks as [GPUTextureView, GPUTextureView, GPUTextureView, GPUTextureView, GPUTextureView];
        const depthView = depthMm.createView();
        const rawRadView = rawRad.createView();
        const rawDepthView = rawDepth.createView();
        const hRadViews = [histRad[0]!.createView(), histRad[1]!.createView()] as const;
        const hDepthViews = [histDepth[0]!.createView(), histDepth[1]!.createView()] as const;
        const srcView = srcPic.createView();
        const dstView = dstPic.createView();

        this.srcPic = srcPic;
        this.dstPic = dstPic;
        this.screenGroups = {
            depth: bind(gpu, p.depth, frameUniform, uniform, srcView, depthView),
            march: bind(gpu, p.march, frameUniform, uniform, this.cells.createView(), this.detail.createView(),
                this.lights[0].createView(), this.lights[1].createView(), through, null, whole, depthView,
                this.repeat, this.clamp, rawRadView, rawDepthView),
            resolve: [0, 1].map((i) => bind(
                gpu, p.resolve, frameUniform, uniform, rawRadView, rawDepthView,
                hRadViews[i ^ 1], hDepthViews[i ^ 1], depthView, this.clamp, hRadViews[i], hDepthViews[i],
            )) as [GPUBindGroup, GPUBindGroup],
            compose: [0, 1].map((i) => bind(
                gpu, p.compose, frameUniform, uniform, srcView, hRadViews[i], hDepthViews[i], depthView,
                added, left_, through, many, this.clamp, dstView,
            )) as [GPUBindGroup, GPUBindGroup],
        };
        return this.screenGroups;
    }

    /**
     * Renders clouds from `srcPic` (filtered ground + sky) into `dstPic` (final smoothed picture).
     * Only shown frames advance history. The pop meter's two draws read the same previous frame.
     */
    draw(
        encoder: GPUCommandEncoder,
        srcPic: GPUTexture,
        dstPic: GPUTexture,
        view: View,
        commit: boolean,
        named: (label: string) => GPUComputePassDescriptor,
    ): void {
        const p = this.programs;
        if (!p || this.halfW === 0) return;
        const g = (this.screenGroups && this.srcPic === srcPic && this.dstPic === dstPic)
            ? this.screenGroups
            : this.bindScreen(srcPic, dstPic);

        const i = this.flip;
        const pass = encoder.beginComputePass(named('clouds'));
        pass.setPipeline(p.depth);
        pass.setBindGroup(0, g.depth);
        pass.dispatchWorkgroups(Math.ceil(this.halfW / 8), Math.ceil(this.halfH / 8));

        pass.setPipeline(p.march);
        pass.setBindGroup(0, g.march);
        pass.dispatchWorkgroups(Math.ceil(this.halfW / 8), Math.ceil(this.halfH / 8));

        pass.setPipeline(p.resolve);
        pass.setBindGroup(0, g.resolve[i]);
        pass.dispatchWorkgroups(Math.ceil(this.halfW / 8), Math.ceil(this.halfH / 8));

        pass.setPipeline(p.compose);
        pass.setBindGroup(0, g.compose[i]);
        pass.dispatchWorkgroups(Math.ceil(this.width / 8), Math.ceil(this.height / 8));
        pass.end();

        if (commit) {
            this.flip ^= 1;
            const focal = (0.5 * this.height) / Math.tan(view.fov * 0.5);
            this.was = {
                eyeKm: [view.eye[0] * 0.001, view.eye[1] * 0.001, view.eye[2] * 0.001],
                right: [...view.right],
                up: [...view.up],
                ahead: [...view.ahead],
                focal,
                width: this.width,
                height: this.height,
            };
        }
    }

    destroy(): void {
        for (const old of [
            this.uniform, ...this.whichBuffers, this.cells, this.detail, ...this.lights,
            this.depthMm, this.rawRad, this.rawDepth, ...this.histRad, ...this.histDepth,
        ]) old?.destroy();
    }
}
