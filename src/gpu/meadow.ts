/** WHY: nested world-anchored rings cover near blades and distant hillside
 * swards without streaming geometry. Only visible tufts occupy storage slots. */
import type { Vec3 } from '../camera.ts';
import type { Scene } from '../scene/scene.ts';
import { classic, mapped, regionAt, waterAt, worldSeed } from '../world/atlas.ts';
import { climateOf, heightOf } from '../world/earth.ts';
import { BAY } from '../world/coast.ts';
import { RADIUS } from '../world/ground.ts';
import type { Air } from './air.ts';
import type { Charts } from './charts.ts';
import type { Gpu } from './device.ts';
import { Flora } from './flora.ts';
import { Records, structLayout } from './layout.ts';
import { bind, computeProgram, counted, shaderModule, shaderText } from './programs.ts';

const text = shaderText('meadow');
const constant = (name: string) => Number(new RegExp(`const ${name} = (\\d+)u`).exec(text)![1]);
const plot = constant('PLOT');
const ring = constant('RING');
const trailSize = constant('TRAIL');
const maxTufts = constant('MAX_TUFTS');
const listTotal = constant('CAP0') + constant('CAP1') + constant('CAP2') + constant('CAP3') + constant('CAP4');
const draw = structLayout(text, 'TuftDraw');
const MAX_OUTER_RINGS = 6;

export class Meadow {
    density = 1;
    height = 1;
    reach = 1800;
    season = 0.18;
    wind = 1;
    time = 0;
    foot = -1;
    moving = true;
    /** How many flowers, ferns and bushes: 0 none. */
    flowers = 1;
    /** Metres: how far out bushes are drawn. Beyond, the ground has their colour. */
    brush = 3000;

    private readonly gpu: Gpu;
    private readonly sow: GPUComputePipeline;
    private readonly blades: GPURenderPipeline;
    private readonly shade: GPURenderPipeline;
    private readonly settings = new Records(structLayout(text, 'Meadow'));
    private readonly commands = new Records(draw, 6);
    private readonly uniform: GPUBuffer;
    private readonly tufts: GPUBuffer;
    private readonly visible: GPUBuffer;
    private readonly indirect: GPUBuffer;
    private readonly trail: GPUBuffer;
    readonly flora?: Flora;
    private picture?: GPUTexture;
    private groups?: [GPUBindGroup, GPUBindGroup, GPUBindGroup];

    static async load(gpu: Gpu, sand: number) {
        const [flora, sow, module] = await Promise.all([
            classic ? undefined : Flora.load(gpu, sand),
            computeProgram(gpu, 'sow', { constants: { BEACH: sand } }),
            shaderModule(gpu, 'grass'),
        ]);
        const shade = counted(
            gpu.device.createRenderPipelineAsync({
                label: 'grass shade',
                layout: 'auto',
                vertex: { module, entryPoint: 'shadow' },
                fragment: {
                    module,
                    entryPoint: 'contact',
                    targets: [
                        {
                            format: 'rgba16float',
                            blend: {
                                color: { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha' },
                                alpha: { srcFactor: 'zero', dstFactor: 'one' },
                            },
                        },
                    ],
                },
                primitive: { topology: 'triangle-strip' },
                depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'equal' },
            }),
        );
        const blades = counted(
            gpu.device.createRenderPipelineAsync({
                label: 'grass',
                layout: 'auto',
                vertex: { module, entryPoint: 'blade' },
                fragment: { module, entryPoint: 'silk', targets: [{ format: 'rgba16float' }] },
                primitive: { topology: 'triangle-strip' },
                depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
            }),
        );
        const programs = await Promise.all([blades, shade]);
        return new Meadow(gpu, sow, ...programs, flora);
    }

    private constructor(gpu: Gpu, sow: GPUComputePipeline, blades: GPURenderPipeline, shade: GPURenderPipeline, flora?: Flora) {
        this.gpu = gpu;
        this.flora = flora;
        this.sow = sow;
        this.blades = blades;
        this.shade = shade;
        const { STORAGE, UNIFORM, COPY_DST, INDIRECT } = GPUBufferUsage;
        const buffer = (label: string, size: number, usage: number) => gpu.device.createBuffer({ label, size, usage });
        this.uniform = buffer('meadow', this.settings.bytes.byteLength, UNIFORM | COPY_DST);
        this.tufts = buffer('tufts', maxTufts * structLayout(text, 'Tuft').size, STORAGE);
        this.visible = buffer('grass lists', listTotal * 4, STORAGE);
        this.indirect = buffer('grass draws', this.commands.bytes.byteLength, STORAGE | INDIRECT | COPY_DST);
        this.trail = buffer('bent grass', trailSize * trailSize * 16, STORAGE);
        this.commands.set('vertices', 4, 4);
        for (let i = 0; i < 4; i++) {
            this.commands.set('vertices', i === 0 ? 8 : 4, i);
            this.commands.set('start', 8 * i, i);
        }
    }

    // Each cube face uses two angles. Project in doubles, then pass only
    // the cell, its fraction and the two local derivatives to the card.
    private locate(eye: Vec3, radius: number) {
        const up = eye.map((v) => v / radius) as Vec3;
        const face = up.map(Math.abs);
        const axis = face.indexOf(Math.max(...face));
        const major = face[axis]!;
        const a = (axis + 1) % 3,
            b = (axis + 2) % 3;
        const cell = [a, b].map((k) => (Math.atan2(up[k]!, major) * RADIUS) / 0.3);
        const derivative = (k: number): Vec3 =>
            up.map((v, i) => (Number(i === k) - v * up[k]!) * (major + up[k]! ** 2 / major) * 0.3) as Vec3;
        const dx = derivative(a);
        const side = dx.map((x) => x / Math.hypot(...dx)) as Vec3;
        const forward = up.map((_, i) => up[(i + 1) % 3]! * side[(i + 2) % 3]! - up[(i + 2) % 3]! * side[(i + 1) % 3]!) as Vec3;
        const r = this.settings;
        r.set('up', classic ? BAY : up);
        r.set('side', classic ? [0.3166643, 0.9058044, 0.2814998] : side);
        r.set('forward', classic ? [0.9262234, -0.231291, -0.2976821] : forward);
        r.set('cell', cell.map(Math.floor));
        r.set(
            'rest',
            cell.map((v) => v - Math.floor(v)),
        );
        r.set('seed', classic ? 0 : worldSeed ^ (axis * 2 + Number(up[axis]! < 0)) || 1);
        r.set('dx', dx);
        r.set('dz', derivative(b));
        r.set('altitude', radius - RADIUS - waterAt(up).level);
        const reed = regionAt(up, 'fen');
        r.set('lake', Math.max(reed, regionAt(up, 'lake')));
        r.set('reed', reed);
        r.set('cold', classic ? 0 : Math.max(regionAt(up, 'tundra'), Math.max(0, Math.min(1, ((mapped ? Math.sqrt(Math.max(0, 27 - climateOf(up).year + 0.0065 * Math.max(0, heightOf(up))) / 36) : Math.abs(up[1])) - 0.71) * 6))));
    }

    draw(
        encoder: GPUCommandEncoder,
        named: (label: string) => GPUComputePassDescriptor,
        eye: Vec3,
        frame: GPUBuffer,
        ground: NonNullable<Scene['ground']>,
        charts: Charts,
        air: Air,
        picture: GPUTexture,
        image: GPUTexture,
        depth: GPUTexture,
    ) {
        const radius = Math.hypot(...eye);
        this.flora?.rest();
        if (this.density <= 0 || radius > RADIUS + 6200 || radius < RADIUS - this.reach) return;
        if (classic && Math.hypot(...eye.map((v, i) => v - BAY[i]! * RADIUS)) > this.reach + 110) return;
        const { gpu, settings, sow, blades, uniform, tufts, visible, indirect } = this;
        if (picture !== this.picture) {
            const c = charts.looks;
            const groundView = picture.createView();
            this.groups = [
                bind(
                    gpu,
                    sow,
                    frame,
                    ground.nodes,
                    ground.field,
                    uniform,
                    tufts,
                    visible,
                    indirect,
                    this.trail,
                    c[0],
                    c[1],
                    c[2],
                    c[3],
                    c[5],
                    c[6],
                    air.looks[0],
                    air.looks[2],
                    null,
                    air.looks[3],
                    air.looks[4],
                    groundView,
                    charts.rows,
                ),
                bind(gpu, blades, frame, tufts, visible, uniform, groundView),
                bind(gpu, this.shade, frame, tufts, visible, uniform, groundView),
            ];
            this.flora?.attach(frame, uniform, ground, charts, air, picture);
            this.picture = picture;
        }
        for (const name of ['time', 'wind', 'density', 'height', 'reach', 'season', 'flowers', 'brush'] as const) settings.set(name, this[name]);
        this.locate(eye, radius);
        settings.set('foot', this.foot);
        settings.set('moving', Number(this.moving && this.wind > 0));
        gpu.device.queue.writeBuffer(uniform, 0, settings.bytes);
        gpu.device.queue.writeBuffer(indirect, 0, this.commands.bytes);
        // Only dispatch outer rings whose inner radius falls within reach.
        let outerRings = 0;
        if (!classic) {
            while (outerRings < MAX_OUTER_RINGS && 27.6 * 2 ** outerRings < this.reach) outerRings++;
        }
        const step = encoder.beginComputePass(named('meadow'));
        step.setPipeline(sow);
        step.setBindGroup(0, this.groups![0]);
        if (classic) step.dispatchWorkgroups(plot / 8, plot / 8, 1);
        else step.dispatchWorkgroups(ring / 8, ring / 8, 1 + outerRings);
        const flora = this.flowers > 0 ? this.flora : undefined;
        flora?.find(step);
        step.end();
        const pass = encoder.beginRenderPass({
            ...named('meadow'),
            colorAttachments: [{ view: image.createView(), loadOp: 'load', storeOp: 'store' }],
            depthStencilAttachment: { view: depth.createView(), depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'discard' },
        });
        pass.setPipeline(blades);
        pass.setBindGroup(0, this.groups![1]);
        for (let i = 0; i < 4; i++) pass.drawIndirect(indirect, i * draw.size);
        flora?.draw(pass);
        // Ground shadows only touch pixels where the leaf pass left depth clear.
        pass.setPipeline(this.shade);
        pass.setBindGroup(0, this.groups![2]);
        pass.drawIndirect(indirect, 4 * draw.size);
        pass.end();
    }
}
