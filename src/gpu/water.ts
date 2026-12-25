/**
 * WHY: the sea is a layer of light over the rock. Keep the original splat picture for the pop meter
 * and reuse the shade pass's old target for the composite. Only the coast trial asks for this pass.
 */
import { waterAt } from '../world/atlas.ts';
import { Ocean } from './ocean.ts';
import { OpenSea } from './open-sea.ts';
import { Swash } from './swash.ts';
import { sandMap } from './sand.ts';
import type { Scene } from '../scene/scene.ts';
import type { Vec3 } from '../camera.ts';
import { PEAK, POWER, SHAPE, offshoreWaves, swell } from '../world/swell.ts';
import { RADIUS, STEP } from '../world/ground.ts';
import type { Air } from './air.ts';
import type { Charts } from './charts.ts';
import type { Gpu } from './device.ts';
import { Records, structLayout } from './layout.ts';
import { Surf, splatProgram, type Dispatch } from './surf.ts';
import { bind, computeProgram, counted, shaderModule, shaderText } from './programs.ts';

// Wavelength in metres, direction in the world, peak slope. The projection onto the local tangent
// plane changes smoothly with latitude. The short ones carry most of the slope of a real sea (Cox and Munk 1954: a variance of
// 0.013 in a breeze of 2 m/s): with a third of that the bay looked like poured metal.
const trains = [
    [16, 0.8, -0.55, 0.24, 0.036], [10.2, 0.25, -0.86, -0.44, 0.026],
    [5.7, 0.91, -0.3, 0.28, 0.033], [3.4, -0.55, -0.82, 0.19, 0.027],
    [1.83, 0.67, -0.74, 0.07, 0.054], [1.1, 0.14, -0.84, -0.52, 0.052],
    [0.76, 0.92, -0.32, 0.22, 0.050], [0.43, -0.58, -0.78, -0.23, 0.043],
    [0.3, 0.66, -0.53, -0.53, 0.043], [0.19, 0.88, 0.39, 0.26, 0.040],
    [0.12, 0.31, -0.93, 0.18, 0.036], [0.072, -0.73, -0.64, 0.24, 0.032],
] as const;

const ease = (from: number, to: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
    return t * t * (3 - 2 * t);
};

interface SourceGroups {
    groups: GPUBindGroup[];
    refGroups: GPUBindGroup[];
    surfaceRefGroups: GPUBindGroup[];
    traceGroups: GPUBindGroup[];
    sunGroupProd?: GPUBindGroup;
    causticGroups: GPUBindGroup[];
    shadeGroups: GPUBindGroup[];
    shadeRefGroups: GPUBindGroup[];
    lensGroups: GPUBindGroup[];
}

export class Water {
    enabled = true;
    running = true;
    seconds = 0;
    level = 0;
    waves = 1;
    swell = 1;
    foam = 1;
    damp = 1;
    wind = 1;
    offshore = 1;
    rollers = 1;
    interaction = 1;
    caustics = 1;
    lagoon = 1;
    flecks = 1;
    kelp = 1;
    kelpRange = 60;
    get ocean() { return this.surf.ocean.strength; }
    set ocean(value: number) { this.surf.ocean.strength = value; }
    get fastOcean() { return this.surf.ocean.fast; }
    set fastOcean(value: boolean) { this.surf.ocean.fast = value; }
    fastSurface = true;
    growing = false;
    silt = 1;
    bubbles = 1;
    current = 1;
    lens = 1;
    refracting = false;
    private readonly glass: GPUComputePipeline;
    private lensGroups: GPUBindGroup[] = [];
    private lensGroup?: GPUBindGroup;
    private lastEye?: Vec3;
    private lastTime = -1;
    private trail: Vec3 = [0, 0, 0];
    private agitation = 0;
    private moveSpeed = 0;
    private lastRealAt = 0;
    private lastRealEye?: Vec3;
    submerged = false;
    underwater = false;
    nearWater = false;
    wetMaskView!: GPUTextureView;
    spray = 1;
    breakers = 1;
    port = 0.36;
    rim = 1;
    splashing = false;
    /** Peak incident wave in metres, before a reflected wave is added. */
    medium = waterAt([0,0,0]);
    get rise(): number { return PEAK * this.swell * this.medium.fetch * Math.min(1, this.waves); }
    clarity = 1;
    reflections = 1;
    refraction = 1;
    glint = 1;
    /** How far waves too small to see roughen the mirror. 0: flat glass out to the horizon. */
    rough = 1;
    tint: Vec3 = [0.005, 0.083, 0.108];
    private readonly gpu: Gpu;
    private readonly waterFast: GPUComputePipeline;
    private readonly waterTrace: GPUComputePipeline;
    private readonly waterSun: GPUComputePipeline;
    private readonly waterCaustic: GPUComputePipeline;
    private readonly waterShade: GPUComputePipeline;
    private readonly waterRef?: GPUComputePipeline;
    private readonly waterShadeRef?: GPUComputePipeline;
    private readonly waterSurfaceRef?: GPUComputePipeline;
    private traceGroups: GPUBindGroup[] = [];
    private sunGroupProd?: GPUBindGroup;
    private causticGroups: GPUBindGroup[] = [];
    private shadeGroups: GPUBindGroup[] = [];
    private shadeRefGroups: GPUBindGroup[] = [];
    private sunTex?: GPUTexture;
    private causticTex?: GPUTexture;
    private readonly noHit: GPUTexture;
    private readonly noHitView: GPUTextureView;
    private readonly hitViews = new WeakMap<GPUTexture, GPUTextureView>();
    private aboveSplit = false;
    private traceGroup?: GPUBindGroup;
    private sunGroup?: GPUBindGroup;
    private causticGroup?: GPUBindGroup;
    private shadeGroup?: GPUBindGroup;
    private get useSplit(): boolean {
        return this.fastSurface && this.aboveSplit
            && !!(this.traceGroup && this.sunGroup && this.causticGroup && this.shadeGroup);
    }
    private get shadeProgram(): GPUComputePipeline {
        return !this.fastOcean && this.waterShadeRef ? this.waterShadeRef : this.waterShade;
    }
    get program(): GPUComputePipeline {
        return !this.fastSurface && this.waterSurfaceRef ? this.waterSurfaceRef
            : !this.fastOcean && this.waterRef ? this.waterRef : this.waterFast;
    }
    private readonly settings = new Records(structLayout(shaderText('sea'), 'Sea'));
    private readonly wavesAt = new Records(structLayout(shaderText('water'), 'Train'), trains.length);
    private readonly long = new Records(structLayout(shaderText('sea'), 'Wave'), offshoreWaves.length);
    readonly swellBuffer: GPUBuffer;
    readonly uniform: GPUBuffer;
    private readonly spectrum: GPUBuffer;
    readonly surf: Surf;
    readonly swash: Swash;
    /** The sea beyond the shore's own waves. Nothing of it is drawn while its amount is 0. */
    readonly open: OpenSea;
    private groups: GPUBindGroup[] = [];
    private refGroups: GPUBindGroup[] = [];
    private surfaceRefGroups: GPUBindGroup[] = [];
    private warmedFast = false;
    private sourceCache = new WeakMap<GPUTexture, SourceGroups>();
    private surfSource?: GPUTexture;
    private canopyView?: GPUTextureView;
    private thicknessView?: GPUTextureView;
    private frameBuf?: GPUBuffer;
    private outputTex?: GPUTexture;
    private scratchTex?: GPUTexture;
    private ripplesView?: GPUTextureView;
    private sizeW = 0;
    private sizeH = 0;
    private source?: GPUTexture;
    private charts?: Charts;
    private ground?: Scene['ground'];

    private constructor(gpu: Gpu, pipeline: GPUComputePipeline, trace: GPUComputePipeline, sun: GPUComputePipeline,
        caustic: GPUComputePipeline, shade: GPUComputePipeline, scatter: GPUComputePipeline, spray: GPURenderPipeline,
        roots: GPUComputePipeline, kelp: GPURenderPipeline, glass: GPUComputePipeline,
        particles: GPURenderPipeline, compact: GPUComputePipeline, swash: Swash, ocean: Ocean, open: OpenSea,
        layers?: GPURenderPipeline, reference?: GPUComputePipeline, waterRef?: GPUComputePipeline,
        waterShadeRef?: GPUComputePipeline, waterSurfaceRef?: GPUComputePipeline) {
        this.swash = swash;
        this.open = open;
        this.glass = glass;
        this.surf = new Surf(gpu, scatter, spray, roots, kelp, particles, compact, ocean, layers, reference);
        this.gpu = gpu;
        this.waterFast = pipeline;
        this.waterTrace = trace;
        this.waterSun = sun;
        this.waterCaustic = caustic;
        this.waterShade = shade;
        this.waterRef = waterRef;
        this.waterShadeRef = waterShadeRef;
        this.waterSurfaceRef = waterSurfaceRef;
        const make = (label: string, size: number) => gpu.device.createBuffer({ label, size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        this.uniform = make('sea', this.settings.layout.size);
        this.swellBuffer = make('swell', this.long.bytes.byteLength);
        this.spectrum = make('waves', this.wavesAt.bytes.byteLength);
        this.noHit = gpu.device.createTexture({
            label: 'water hit stub', size: [1, 1], format: 'rg32uint',
            usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
        });
        this.noHitView = this.noHit.createView();
        this.wetMaskView = this.noHitView;
    }

    static async load(gpu: Gpu, compareKelp = false, compareOcean = false, compareSurface = false, boundaries = false): Promise<Water> {
        const waterMod = await shaderModule(gpu, 'water');
        const compileWater = (entryPoint: string, constants?: Record<string, number>) => counted(gpu.device.createComputePipelineAsync({
            label: 'water.' + entryPoint, layout: 'auto', compute: { module: waterMod, entryPoint, constants },
        }));
        const [water, trace, sun, caustic, shade, surf, spray, roots, kelp, glass, particles, compact, swash, ocean, open, extra, reference, waterRef, waterShadeRef, waterSurfaceRef] = await Promise.all([
            compileWater('main'), compileWater('trace'), compileWater('sun_pass'), compileWater('caustic_pass'), compileWater('shade_split'),
            computeProgram(gpu, 'surf'), splatProgram(gpu, 'spray'),
            computeProgram(gpu, 'holdfast'), splatProgram(gpu, 'kelp'), computeProgram(gpu, 'glass'),
            splatProgram(gpu, 'particles'), computeProgram(gpu, 'kelp-list'), Swash.load(gpu), Ocean.load(gpu, compareOcean, boundaries), OpenSea.load(gpu),
            compareKelp ? splatProgram(gpu, 'kelp', true) : undefined,
            compareKelp ? computeProgram(gpu, 'holdfast', { constants: { ROOT_GROUP: 64, FULL_SEARCH: 1 } }) : undefined,
            compareOcean ? compileWater('main', { FAST_AIR: 0 }) : undefined,
            compareOcean ? compileWater('shade_split', { FAST_AIR: 0 }) : undefined,
            compareSurface ? compileWater('main', { FAST_HILIMIT: 0, FAST_WIND: 0, FAST_WAVENORM: 0 }) : undefined,
        ]);
        return new Water(gpu, water, trace, sun, caustic, shade, surf, spray, roots, kelp, glass, particles, compact, swash, ocean, open, extra, reference, waterRef, waterShadeRef, waterSurfaceRef);
    }

    // A short wake lags behind the swimmer. Never carry a teleport or a trip
    // to orbit into the next dive. A stopped wave clock holds the whole wake.
    private wake(eye: Vec3, height: number): void {
        const dt = this.seconds - this.lastTime;
        const step = eye.map((v, k) => v - (this.lastEye?.[k] ?? v)) as Vec3;
        const distance = Math.hypot(...step);
        if (dt < 0 || dt > 0.25 || distance > 3 || height > this.rise + 0.5) {
            this.trail = [0, 0, 0];
            this.agitation = 0;
        } else {
            // Subtract camera travel even on a paused flight so the
            // disturbance stays in the water where it was made.
            this.trail = this.trail.map((v, k) => (v - step[k]!) * Math.exp(-dt * 2)) as Vec3;
            if (dt > 0) this.agitation = Math.max(this.agitation * Math.exp(-dt * 1.4), Math.min(1, distance / (dt * 2.2)));
        }
        this.lastTime = this.seconds;
        this.lastEye = [...eye];
    }

    // The opaque picture is no longer needed once water and plants have drawn.
    // Reuse it for the lens, keeping the signed depth of the centre sample.
    throughLens(run: Dispatch): void {
        run(this.surf.ocean.measure ? 'lens' : 'water', this.glass, this.lensGroup!, Math.ceil(this.source!.width / 8), Math.ceil(this.source!.height / 8));
    }

    prepare(eye: Vec3, frame: GPUBuffer, source: GPUTexture, output: GPUTexture, charts: Charts, air: Air, ground: NonNullable<Scene['ground']>, run: Dispatch, pieces:GPUBuffer, cloth = true, scratch?: GPUTexture): GPUBindGroup {
        const r = this.settings;
        const river = this.medium;
        const level = river.weight ? river.level : this.level;
        const height = Math.hypot(...eye) - RADIUS - level;
        const reset = !this.canopyView || !this.thicknessView
            || this.frameBuf !== frame || this.outputTex !== output
            || this.charts !== charts || this.ground !== ground
            || this.scratchTex !== scratch || this.ripplesView !== this.surf.ripples
            || this.sizeW !== source.width || this.sizeH !== source.height;
        if (reset || (height < 200 && this.surfSource !== source)) {
            this.sourceCache = new WeakMap();
            this.canopyView = this.surf.attach(frame, ground, this.uniform, this.swellBuffer, source, output, pieces);
            this.thicknessView = this.swash.liquid.attach(frame, source);
            this.surfSource = source;
            if (scratch) {
                if (!this.sunTex || this.sunTex.width !== source.width || this.sunTex.height !== source.height) {
                    this.sunTex?.destroy();
                    this.sunTex = this.gpu.device.createTexture({
                        label: 'water sun', size: [source.width, source.height], format: 'r32float',
                        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
                    });
                }
                if (!this.causticTex || this.causticTex.width !== source.width || this.causticTex.height !== source.height) {
                    this.causticTex?.destroy();
                    this.causticTex = this.gpu.device.createTexture({
                        label: 'water caustic', size: [source.width, source.height], format: 'r32float',
                        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
                    });
                }
            }
            this.frameBuf = frame;
            this.outputTex = output;
            this.charts = charts;
            this.ground = ground;
            this.scratchTex = scratch;
            this.ripplesView = this.surf.ripples;
            this.sizeW = source.width;
            this.sizeH = source.height;
        }
        let cached = this.sourceCache.get(source);
        if (!cached) {
            const [records, depths, tiles, , , smooth, nearer] = charts.looks;
            const canopy = this.canopyView!;
            const thickness = this.thicknessView!;
            const open = [this.open.look, this.open.around, this.open.uniform];
            const waterHitView = (scratch ?? this.noHit).createView();
            const bindWater = (pipe: GPUComputePipeline) => this.surf.views.map(view => bind(this.gpu, pipe, frame, ground.nodes, ground.field, this.uniform, this.spectrum, source.createView(), output.createView(),
                records!, depths!, tiles!, smooth!, nearer!, ...air.looks, this.swellBuffer, view, canopy, this.surf.ripples, sandMap(this.gpu).pools.createView(), thickness,
                this.surf.ocean.view, null, waterHitView, null, this.surf.ocean.airView, null, null, null, ...open, charts.rowBuffer));
            const groups = bindWater(this.waterFast);
            const refGroups = this.waterRef ? bindWater(this.waterRef) : [];
            const surfaceRefGroups = this.waterSurfaceRef ? bindWater(this.waterSurfaceRef) : [];
            let traceGroups: GPUBindGroup[] = [];
            let sunGroupProd: GPUBindGroup | undefined;
            let causticGroups: GPUBindGroup[] = [];
            let shadeGroups: GPUBindGroup[] = [];
            let shadeRefGroups: GPUBindGroup[] = [];
            if (scratch && this.sunTex && this.causticTex) {
                const hitView = scratch.createView();
                const sunView = this.sunTex.createView();
                const causticView = this.causticTex.createView();
                const bindTrace = (p: GPUComputePipeline) => this.surf.views.map(view => bind(this.gpu, p, frame, null, null, this.uniform, null, source.createView(), output.createView(),
                    null, null, null, smooth!, null, null, null, null, null, null, this.swellBuffer, view, null, this.surf.ripples, sandMap(this.gpu).pools.createView(), thickness,
                    null, null, hitView, null, null, null, null, null, ...open));
                const bindSun = (p: GPUComputePipeline) => bind(this.gpu, p, frame, null, null, null, null, null, null,
                    records!, depths!, tiles!, smooth!, nearer!, air.looks[0]!, null, null, null, null, null, null, null, null, null, null, null,
                    sunView, null, hitView, ...Array(7).fill(null), charts.rowBuffer);
                const bindCaustic = (p: GPUComputePipeline) => this.surf.views.map(view => bind(this.gpu, p, frame, null, null, this.uniform, this.spectrum, source.createView(), null,
                    null, null, null, smooth!, null, air.looks[0]!, null, null, null, null, this.swellBuffer, view, null, this.surf.ripples, sandMap(this.gpu).pools.createView(), null,
                    null, null, null, hitView, null, sunView, causticView));
                const bindShadeSplit = (p: GPUComputePipeline) => this.surf.views.map(view => bind(this.gpu, p, frame, null, null, this.uniform, this.spectrum, source.createView(), output.createView(),
                    null, null, null, smooth!, null, air.looks[0]!, null, ...air.looks.slice(2), this.swellBuffer, view, canopy, this.surf.ripples, sandMap(this.gpu).pools.createView(), thickness,
                    this.surf.ocean.view, null, null, hitView, this.surf.ocean.airView, sunView, null, causticView, ...open));
                traceGroups = bindTrace(this.waterTrace);
                sunGroupProd = bindSun(this.waterSun);
                causticGroups = bindCaustic(this.waterCaustic);
                shadeGroups = bindShadeSplit(this.waterShade);
                if (this.waterShadeRef) shadeRefGroups = bindShadeSplit(this.waterShadeRef);
            }
            const lensGroups = this.surf.views.map(view => bind(this.gpu, this.glass, frame, output.createView(),
                source.createView(), this.uniform, smooth!, ...Array(12).fill(null), this.swellBuffer, view, null, this.surf.ripples));
            cached = { groups, refGroups, surfaceRefGroups, traceGroups, sunGroupProd, causticGroups, shadeGroups, shadeRefGroups, lensGroups };
            this.sourceCache.set(source, cached);
        }
        this.source = source;
        this.groups = cached.groups;
        this.refGroups = cached.refGroups;
        this.surfaceRefGroups = cached.surfaceRefGroups;
        this.traceGroups = cached.traceGroups;
        this.sunGroupProd = cached.sunGroupProd;
        this.causticGroups = cached.causticGroups;
        this.shadeGroups = cached.shadeGroups;
        this.shadeRefGroups = cached.shadeRefGroups;
        this.lensGroups = cached.lensGroups;
        r.set('radius', RADIUS + level);
        r.set('grade', river.gradient);
        r.set('fall', river.grade);
        r.set('west', river.west);
        r.set('north', river.north);
        r.set('reach', [river.x, river.y]);
        r.set('stream', river.stream ? (eye[1]<0 ? 2 : 1) : 0);
        const now = performance.now();
        const realDt = (now - this.lastRealAt) / 1000;
        const dist = this.lastRealEye ? Math.hypot(...eye.map((v, k) => v - this.lastRealEye![k]!)) : 0;
        if (this.lastRealEye && realDt > 0.001 && realDt < 0.25 && dist < 500) {
            this.moveSpeed += (dist / realDt - this.moveSpeed) * Math.min(1, realDt * 8);
        } else if (dist >= 500 || realDt >= 0.25) {
            this.moveSpeed = 0;
        }
        this.lastRealAt = now;
        this.lastRealEye = [...eye];
        const volume = (this.rise > 0 || river.stream ? this.interaction * Math.max(0, Math.min(1, (65 - height) / 25)) : 0)
            * (1 - ease(25, 60, this.moveSpeed));
        const weight = volume * Math.max(0, Math.min(1, (65 + height) / 25));
        const slot = this.surf.step(r, eye, height, this.level, this.seconds, weight, volume, run);
        const patch = cloth ? this.surf.patch : undefined;
        const at = patch?.origin.map((x, i) => x - eye[i]!);
        const active = patch && at && Math.hypot(...at) < 40;
        r.set('feedback', Number(!!active));
        if (active) {
            r.set('patch_at', at);
            r.set('patch_x', patch.x);
            r.set('patch_z', patch.z);
        }
        // Near the water's own level the waterline is drawn from the shore's waves alone: ease these out on the way down.
        const calm = this.rise * (1 + weight * 0.26 / PEAK) + this.port;
        const settled = Math.max(0, Math.min(1, (height - calm - 0.03) / 1.5));
        this.open.step({
            eye, height, radius: RADIUS + level, seconds: this.seconds, shelter: this.medium.fetch, room: river.stream ? 0 : settled * settled * (3 - 2 * settled),
            swell: this.swell, waves: this.waves, gusts: Math.sqrt(this.wind), charts, frame,
        }, run);
        const peak = this.rise * (1 + weight * 0.26 / PEAK) + (active ? 0.065 : 0);
        const port = Math.abs(height) < peak + this.port + 0.025 ? this.port : 0;
        this.splashing = height > -peak - port && weight * this.spray > 0;
        r.set('spray', this.spray * this.medium.fetch);
        r.set('breakers', this.breakers * this.medium.fetch);
        r.set('port', port);
        r.set('rim', this.rim);
        r.set('height', height);
        this.swash.step(r,this.seconds,this.level,frame,this.uniform,this.swellBuffer,ground,run,pieces,this.surf.ocean.view,this.surf.smooth);
        r.set('waves', this.waves * Math.sqrt(this.medium.fetch));
        r.set('swell', this.rise / PEAK);
        r.set('peak', peak);
        r.set('power', POWER);
        r.set('shape', SHAPE);
        r.set('foam', this.foam * (river.stream ? 0.72 : river.fetch));
        r.set('damp', this.damp);
        r.set('wind', this.wind);
        r.set('offshore', this.offshore);
        r.set('rollers', this.rollers * this.medium.fetch);
        // Stretch patches of rough water along the incoming swell. Project
        // the eye in doubles before splitting it into a Spot, as in frame.ts.
        const wind = offshoreWaves[swell.length]!.vector;
        const stretch = 0.79;
        const length = Math.hypot(...wind);
        const along = (wind[0] * eye[0] + wind[1] * eye[1] + wind[2] * eye[2]) / length;
        const place = eye.map((v, i) => v - wind[i]! * (stretch * along + this.seconds * 0.35) / length);
        const whole = place.map(v => Math.max(-2e9, Math.min(2e9, Math.floor(v / STEP))));
        r.set('stretch', stretch);
        r.set('streak_at', whole);
        r.set('streak_rest', place.map((v, i) => v - whole[i]! * STEP));
        r.set('clock', this.seconds);
        r.set('caustics', this.caustics);
        r.set('lagoon', this.lagoon);
        r.set('flecks', this.flecks);
        r.set('cull_spray', Number(this.surf.cullSpray));
        r.set('near_particles', Number(this.surf.compactParticles));
        const fade = Math.min(1, Math.max(0, (120 - height) / 40), Math.max(0, (height + 60) / 15));
        const kelp = this.kelp * this.lagoon * fade * (1 - this.medium.fresh) * (1 - this.medium.coral);
        this.growing = kelp > 0;
        r.set('kelp', kelp);
        r.set('kelpRange', this.kelpRange);
        r.set('silt', this.silt);
        r.set('bubbles', this.bubbles);
        r.set('current', this.current);
        r.set('lens', this.lens);
        this.refracting = this.lens * this.lagoon > 0 && height < peak + port;
        this.lensGroup = this.lensGroups[slot]!;
        this.wake(eye, height);
        r.set('wake', this.trail);
        r.set('agitation', this.agitation);
        this.submerged = height < -peak - 0.12 && height > -40 &&
            (this.flecks + this.silt + this.bubbles) * this.lagoon > 0;
        this.underwater = height < -peak - port - 0.025;
        this.nearWater = !!scratch && height <= peak + port + 0.025 && !this.underwater;
        if (this.nearWater) {
            let v = this.hitViews.get(scratch!);
            if (!v) { v = scratch!.createView(); this.hitViews.set(scratch!, v); }
            this.wetMaskView = v;
        } else {
            this.wetMaskView = this.noHitView;
        }
        if (this.growing || this.submerged) this.surf.root(run);
        offshoreWaves.forEach(({ vector, amplitude, omega }, i) => {
            const phase = eye[0] * vector[0] + eye[1] * vector[1] + eye[2] * vector[2] - omega * this.seconds;
            this.long.set('vector', vector, i);
            this.long.set('phase', phase % (2 * Math.PI), i);
            this.long.set('amplitude', amplitude, i);
            this.long.set('omega', omega, i);
        });
        r.set('clarity', this.clarity * this.medium.clarity);
        r.set('reflection', this.reflections);
        r.set('refraction', this.refraction);
        r.set('glint', this.glint);
        r.set('rough', this.rough);
        r.set('tint', this.tint.map((v, i) => v * this.medium.tint[i]!));
        r.set('moving', Number(this.running && this.waves > 0));
        // Reduce the phase in double precision. A float at the planet's radius would jump half a metre.
        trains.forEach(([length, x, y, z, slope], i) => {
            const k = 2 * Math.PI / length;
            const phase = (eye[0] * x + eye[1] * y + eye[2] * z) * k - Math.sqrt(9.81 * k) * this.seconds;
            this.wavesAt.set('direction', [x, y, z], i);
            this.wavesAt.set('k', k, i);
            this.wavesAt.set('slope', slope, i);
            this.wavesAt.set('phase', phase % (2 * Math.PI), i);
        });
        this.gpu.device.queue.writeBuffer(this.swellBuffer, 0, this.long.bytes);
        this.gpu.device.queue.writeBuffer(this.uniform, 0, r.bytes);
        this.gpu.device.queue.writeBuffer(this.spectrum, 0, this.wavesAt.bytes);
        this.aboveSplit = height > peak + port + 0.025 && height < 12000 && (Math.hypot(...eye) - RADIUS) <= 30000;
        this.traceGroup = this.traceGroups[slot];
        this.sunGroup = this.sunGroupProd;
        this.causticGroup = this.causticGroups[slot];
        this.shadeGroup = !this.fastOcean && this.shadeRefGroups.length ? this.shadeRefGroups[slot] : this.shadeGroups[slot];
        return (!this.fastSurface && this.surfaceRefGroups.length ? this.surfaceRefGroups
            : !this.fastOcean && this.refGroups.length ? this.refGroups : this.groups)[slot]!;
    }

    /** Dispatches either the 4-pass above-water pipeline (merged into one compute pass in natural mode)
     * or the single-pass shader for waterline, underwater, orbit or reference runs. */
    render(encoder: GPUCommandEncoder, named: (label: string) => GPUComputePassDescriptor, group: GPUBindGroup, width: number, height: number, splitTiming: boolean): void {
        const gx = Math.ceil(width / 8), gy = Math.ceil(height / 8);
        if (this.useSplit && this.traceGroup && this.sunGroup && this.causticGroup && this.shadeGroup) {
            if (!this.warmedFast) {
                this.warmedFast = true;
                const warm = encoder.beginComputePass({ label: 'water warm' });
                warm.setPipeline(this.program);
                warm.setBindGroup(0, group);
                warm.dispatchWorkgroups(1, 1);
                warm.end();
            }
            if (splitTiming) {
                const one = (label: string, pipe: GPUComputePipeline, bg: GPUBindGroup) => {
                    const pass = encoder.beginComputePass(named(label));
                    pass.setPipeline(pipe);
                    pass.setBindGroup(0, bg);
                    pass.dispatchWorkgroups(gx, gy);
                    pass.end();
                };
                one('water trace', this.waterTrace, this.traceGroup);
                one('water sun', this.waterSun, this.sunGroup);
                one('water caustic', this.waterCaustic, this.causticGroup);
                one('water shade', this.shadeProgram, this.shadeGroup);
            } else {
                const pass = encoder.beginComputePass(named('water'));
                pass.setPipeline(this.waterTrace);
                pass.setBindGroup(0, this.traceGroup);
                pass.dispatchWorkgroups(gx, gy);
                pass.setPipeline(this.waterSun);
                pass.setBindGroup(0, this.sunGroup);
                pass.dispatchWorkgroups(gx, gy);
                pass.setPipeline(this.waterCaustic);
                pass.setBindGroup(0, this.causticGroup);
                pass.dispatchWorkgroups(gx, gy);
                pass.setPipeline(this.shadeProgram);
                pass.setBindGroup(0, this.shadeGroup);
                pass.dispatchWorkgroups(gx, gy);
                pass.end();
            }
            return;
        }
        this.warmedFast = true;
        const pass = encoder.beginComputePass(named(splitTiming ? 'water render' : 'water'));
        pass.setPipeline(this.program);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(gx, gy);
        pass.end();
    }
}
