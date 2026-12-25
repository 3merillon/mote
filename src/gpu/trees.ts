/** WHY: the card selects a seeded woodland from the terrain and draws its
 * shadow and branches. Only nearby trunk probes come back with the feet. */
import type { Vec3 } from '../camera.ts';
import type { Scene } from '../scene/scene.ts';
import { waterAt, worldSeed } from '../world/atlas.ts';
import { treeModels, sprays } from '../world/trees.ts';
import { RADIUS } from '../world/ground.ts';
import type { Air } from './air.ts';
import type { Charts } from './charts.ts';
import type { Gpu } from './device.ts';
import type { Flora } from './flora.ts';
import { Records, structLayout } from './layout.ts';
import { FarTrees, type Boughs } from './far-trees.ts';
import { bind, computeProgram, counted, shaderModule, shaderText } from './programs.ts';

const text = shaderText('woodland');
const size = Number(/const GROVE = (\d+)u/.exec(text)![1]);
const draw = structLayout(text, 'TreeDraw');
const ring = Number(/const RING = (\d+)u/.exec(text)![1]);
const spacing = 10;

function foliage(device: GPUDevice) {
    const layers = sprays();
    const atlas = device.createTexture({
        label: 'leaf sprays',
        size: [256, 256, layers.length],
        format: 'rgba8unorm',
        mipLevelCount: 9,
        usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    c.globalCompositeOperation = 'copy';
    layers.forEach((layer, z) => {
        c.putImageData(layer, 0, 0);
        for (let level = 0; level < 9; level++) {
            const n = 256 >> level;
            if (level) c.drawImage(canvas, 0, 0, n * 2, n * 2, 0, 0, n, n);
            const pixels = level ? c.getImageData(0, 0, n, n) : layer;
            device.queue.writeTexture(
                { texture: atlas, mipLevel: level, origin: [0, 0, z] },
                new Uint8Array(pixels.data.buffer),
                { bytesPerRow: n * 4 },
                [n, n],
            );
        }
    });
    return atlas.createView();
}

export class Trees {
    density = 1;
    response = 1;
    grain = 1;
    shade = 1;
    body = 0;
    private serial = 0;
    private last = 0;
    private readonly springs: GPUBuffer;
    private readonly levers: GPUBuffer;
    private readonly flex: GPUComputePipeline;
    private readonly contact: GPUComputePipeline;
    reach = 1300;
    /** Metres: past this a tree is drawn as a picture of itself. Its shadow keeps to `reach`. */
    crowns = 900;
    autumn = 0.16;
    /** Light that comes through leaves, and light thrown back by the wax on them. */
    glow = 1;
    sheen = 1;
    moving = true;
    wind = 1;
    time = 0;
    private readonly settings = new Records(structLayout(text, 'Woodland'));
    private readonly commands = new Records(draw, 12);
    private readonly uniform: GPUBuffer;
    private readonly trees: GPUBuffer;
    private readonly order: GPUBuffer;
    private readonly indirect: GPUBuffer;
    private readonly maps: GPUTextureView[];
    private readonly shadow: GPUTextureView;
    private readonly resources: [GPUBuffer, GPUBuffer, GPUTextureView, GPUSampler];
    private readonly compare: GPUSampler;
    private readonly boughs: Boughs;
    /** The forest beyond the models. */
    far?: FarTrees;
    private source?: GPUTexture;
    private bareSource?: GPUTexture;
    private out?: GPUTexture;
    private groups?: GPUBindGroup[];
    private sunAnchor?: Vec3;
    private readonly gpu: Gpu;
    private readonly plant: GPUComputePipeline;
    private readonly pipelines: GPURenderPipeline[];

    static async load(gpu: Gpu, sand: number) {
        const [branches, plant, module] = await Promise.all([
            shaderModule(gpu, 'branches'),
            computeProgram(gpu, 'plant', { constants: { BEACH: sand } }),
            shaderModule(gpu, 'timber'),
        ]);
        const render = (vertex: string, fragment: string, targets: GPUColorTargetState[], depthWrite: boolean, depthCompare: GPUCompareFunction) =>
            counted(
                gpu.device.createRenderPipelineAsync({
                    label: 'trees ' + vertex,
                    layout: 'auto',
                    vertex: { module, entryPoint: vertex },
                    fragment: { module, entryPoint: fragment, targets },
                    primitive: { topology: 'triangle-strip' },
                    depthStencil: {
                        format: 'depth32float',
                        depthWriteEnabled: depthWrite,
                        depthCompare,
                    },
                }),
            );
        const blend: GPUColorTargetState = {
            format: 'rgba16float',
            blend: {
                color: { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha' },
                alpha: { srcFactor: 'zero', dstFactor: 'one' },
            },
        };
        const pipelines = await Promise.all([
            render('caster', 'canopy', [], true, 'less'),
            render('screen', 'shade', [{ format: 'rgba16float' }], true, 'always'),
            render('footprint', 'shelter', [blend], false, 'always'),
            render('crown_wood', 'surface_wood', [{ format: 'rgba16float' }], true, 'greater'),
            render('crown_leaf', 'surface_leaf', [{ format: 'rgba16float' }], true, 'greater'),
        ]);
        const [flex, contact] = await Promise.all(
            ['main', 'trunks'].map((entryPoint) =>
                counted(
                    gpu.device.createComputePipelineAsync({
                        label: 'wood ' + entryPoint,
                        layout: 'auto',
                        compute: { module: branches, entryPoint },
                    }),
                ),
            ),
        );
        const trees = new Trees(gpu, plant, pipelines, flex, contact);
        trees.far = await FarTrees.load(gpu, sand, trees.boughs);
        return trees;
    }

    private constructor(
        gpu: Gpu,
        plant: GPUComputePipeline,
        pipelines: GPURenderPipeline[],
        flex: GPUComputePipeline,
        contact: GPUComputePipeline,
    ) {
        this.flex = flex;
        this.contact = contact;
        this.gpu = gpu;
        this.plant = plant;
        this.pipelines = pipelines;
        const device = gpu.device;
        const { STORAGE, UNIFORM, COPY_DST, INDIRECT } = GPUBufferUsage;
        const buffer = (label: string, size: number, usage: number) => device.createBuffer({ label, size, usage });
        const cells = size * size;
        this.uniform = buffer('woodland', this.settings.bytes.byteLength, UNIFORM | COPY_DST);
        this.trees = buffer('trees', cells * structLayout(text, 'Tree').size, STORAGE);
        this.order = buffer('visible trees', cells * 9 * 4, STORAGE);
        this.indirect = buffer('tree draws', this.commands.bytes.byteLength, STORAGE | INDIRECT | COPY_DST);
        const atlas = device.createTexture({
            label: 'canopy shadows',
            size: [2048, 2048, 3],
            format: 'depth32float',
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        this.shadow = atlas.createView({ dimension: '2d-array' });
        this.maps = [0, 1, 2].map((baseArrayLayer) => atlas.createView({ dimension: '2d', baseArrayLayer, arrayLayerCount: 1 }));
        const models = treeModels();
        const hinges = Number(/const HINGES = (\d+)u/.exec(text)![1]);
        this.springs = buffer('bough springs', ring * ring * hinges * structLayout(text, 'Spring').size, STORAGE);
        this.levers = buffer('trunk and bough axes', models.probes.byteLength, STORAGE | COPY_DST);
        device.queue.writeBuffer(this.levers, 0, models.probes);
        const parts = buffer('branches', models.parts.byteLength, STORAGE | COPY_DST);
        const offsets = buffer('tree forms', models.offsets.byteLength, STORAGE | COPY_DST);
        device.queue.writeBuffer(parts, 0, models.parts);
        device.queue.writeBuffer(offsets, 0, models.offsets);
        this.resources = [
            parts,
            offsets,
            foliage(device),
            device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }),
        ];
        const [, , leafy, smooth] = this.resources;
        this.boughs = { parts: models.parts, offsets: models.offsets, buffer: parts, sprays: leafy, smooth };
        this.compare = device.createSampler({ compare: 'less-equal', minFilter: 'linear', magFilter: 'linear' });
        this.settings.set('counts', models.counts);
        this.settings.set('woodCounts', models.woodCounts);
        this.settings.set('leafCounts', models.leafCounts);
        for (let i = 0; i < 9; i++) {
            this.commands.set('vertices', 4, i);
            this.commands.set('start', i * 4, i);
        }
        for (let i = 0; i < 3; i++) {
            this.commands.set('vertices', 4, 9 + i);
            this.commands.set('start', i * 4, 9 + i);
        }
    }

    // As for meadow grass, use the two angular coordinates on a cube face.
    // Only pass a cell and a small offset, preserving centimetres on a planet.
    private locate(eye: Vec3, radius: number) {
        const up = eye.map((v) => v / radius) as Vec3;
        const face = up.map(Math.abs);
        const axis = face.indexOf(Math.max(...face));
        const major = face[axis]!;
        const a = (axis + 1) % 3,
            b = (axis + 2) % 3;
        const cell = [a, b].map((k) => (Math.atan2(up[k]!, major) * RADIUS) / spacing);
        const derivative = (k: number): Vec3 =>
            up.map((v, i) => (Number(i === k) - v * up[k]!) * (major + up[k]! ** 2 / major) * spacing) as Vec3;
        const dx = derivative(a);
        const side = dx.map((x) => x / Math.hypot(...dx)) as Vec3;
        const forward = up.map((_, i) => up[(i + 1) % 3]! * side[(i + 2) % 3]! - up[(i + 2) % 3]! * side[(i + 1) % 3]!) as Vec3;
        const r = this.settings;
        r.set('up', up);
        r.set('side', side);
        r.set('forward', forward);
        r.set('cell', cell.map(Math.floor));
        r.set(
            'rest',
            cell.map((v) => v - Math.floor(v)),
        );
        r.set('seed', worldSeed ^ (axis * 2 + Number(up[axis]! < 0)) ^ 0x4728b413);
        r.set('dx', dx);
        r.set('dz', derivative(b));
        r.set('altitude', radius - RADIUS - waterAt(up).level);
    }

    // Anchor each shadow texel to a local point near the eye, never the planet's centre 6,371 km away:
    // otherwise turning the sun slowly (`day.running`) sweeps `dot(side, eye)` by hundreds of metres a frame.
    private sunlight(eye: Vec3, sun: Vec3) {
        if (!this.sunAnchor || Math.hypot(eye[0] - this.sunAnchor[0], eye[1] - this.sunAnchor[1], eye[2] - this.sunAnchor[2]) > 5000) {
            this.sunAnchor = [...eye] as Vec3;
        }
        const anchor = this.sunAnchor;
        const rel: Vec3 = [eye[0] - anchor[0], eye[1] - anchor[1], eye[2] - anchor[2]];
        const n = Math.hypot(...sun) || 1;
        const d = sun.map((v) => v / n) as Vec3;
        const u: Vec3 = Math.abs(d[1]) < 0.97 ? [-d[2], 0, d[0]] : [0, d[2], -d[1]];
        const side = u.map((v) => v / Math.hypot(...u)) as Vec3;
        const vertical = side.map((_, i) => side[(i + 1) % 3] * d[(i + 2) % 3] - side[(i + 2) % 3] * d[(i + 1) % 3]) as Vec3;
        this.settings.set('sunRight', side);
        this.settings.set('sunUp', vertical);
        const span = Number(/const SPAN = ([0-9.]+)/.exec(text)![1]);
        for (let i = 0; i < 3; i++) {
            const texel = (span * 4 ** i) / 1024;
            this.settings.set(
                'snap' + i,
                [side, vertical].map((v) => {
                    const m = v.reduce((sum, x, k) => sum + x * rel[k]!, 0) % texel;
                    return m < 0 ? m + texel : m;
                }),
            );
        }
    }

    draw(
        encoder: GPUCommandEncoder,
        named: (label: string) => GPUComputePassDescriptor,
        eye: Vec3,
        frame: GPUBuffer,
        ground: NonNullable<Scene['ground']>,
        charts: Charts,
        air: Air,
        image: GPUTexture,
        depth: GPUTexture,
        answers: GPUBuffer,
        sun: Vec3,
        bushes?: Flora,
        bare: GPUTexture = image,
    ): GPUTexture {
        const radius = Math.hypot(...eye);
        if (this.density <= 0 || radius > RADIUS + 3000 + Math.max(this.reach, this.far?.reach ?? 0) || radius < RADIUS - this.reach) return image;
        const { gpu, settings, plant, uniform, trees, order, indirect, shadow, compare } = this;
        const [caster, shade, footprint, crownWood, crownLeaf] = this.pipelines;
        if (image !== this.source || bare !== this.bareSource || !this.out || this.out.width !== image.width || this.out.height !== image.height) {
            this.out?.destroy();
            this.out = gpu.device.createTexture({
                label: 'trees out',
                size: [image.width, image.height],
                format: 'rgba16float',
                usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.STORAGE_BINDING,
            });
            const c = charts.looks;
            const soil = image.createView();
            const bareSoil = bare === image ? soil : bare.createView();
            const [parts, offsets, , linear] = this.resources;
            this.groups = [
                bind(
                    gpu,
                    plant,
                    frame,
                    ground.nodes,
                    ground.field,
                    uniform,
                    trees,
                    order,
                    indirect,
                    null,
                    c[0],
                    c[1],
                    c[2],
                    c[3],
                    c[5],
                    c[6],
                    air.looks[0],
                    air.looks[2],
                    null,
                    charts.rows,
                ),
                bind(gpu, caster!, frame, trees, order, uniform, ...this.resources, null, null, null, null, null, this.springs),
                bind(gpu, shade!, frame, null, null, uniform, null, null, null, null, soil, shadow, compare),
                bind(gpu, footprint!, frame, trees, order, uniform, null, null, null, null, soil),
                bind(gpu, crownWood!, frame, trees, order, uniform, parts, offsets, null, linear, null, shadow, compare, air.looks[3], air.looks[4], this.springs),
                bind(gpu, crownLeaf!, frame, trees, order, uniform, ...this.resources, null, shadow, compare, air.looks[3], air.looks[4], this.springs),
                bind(gpu, this.flex, null, trees, this.resources[1], uniform, this.levers, this.springs),
                bind(gpu, this.contact, frame, trees, this.resources[1], uniform, this.levers, null, answers),
            ];
            this.far?.attach(frame, uniform, ground, charts, air, bareSoil, shadow, compare);
            this.source = image;
            this.bareSource = bare;
        }
        for (const name of ['time', 'wind', 'density', 'reach', 'autumn'] as const) settings.set(name, this[name]);
        settings.set('dt', this.moving ? Math.min(0.08, Math.max(0, this.time - this.last)) : 0);
        this.last = this.time;
        settings.set('frame', ++this.serial);
        for (const name of ['response', 'body', 'shade', 'grain', 'glow', 'sheen'] as const) settings.set(name, this[name]);
        const far = this.far && this.far.reach > this.reach ? this.far : undefined;
        settings.set('far', far?.reach ?? 0);
        settings.set('crowns', far ? Math.min(this.crowns, this.reach) : this.reach);
        settings.set('moving', Number(this.moving && this.wind > 0));
        this.locate(eye, radius);
        this.sunlight(eye, sun);
        gpu.device.queue.writeBuffer(uniform, 0, settings.bytes);
        gpu.device.queue.writeBuffer(indirect, 0, this.commands.bytes);
        const step = encoder.beginComputePass(named('trees'));
        step.setPipeline(plant);
        step.setBindGroup(0, this.groups![0]!);
        step.dispatchWorkgroups(size / 8, size / 8);
        step.setPipeline(this.flex);
        step.setBindGroup(0, this.groups![6]!);
        step.dispatchWorkgroups(ring, ring);
        step.setPipeline(this.contact);
        step.setBindGroup(0, this.groups![7]!);
        step.dispatchWorkgroups(1);
        step.end();
        for (let level = 0; level < 3; level++) {
            const cast = encoder.beginRenderPass({
                ...named('trees'),
                colorAttachments: [],
                depthStencilAttachment: { view: this.maps[level], depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'store' },
            });
            cast.setPipeline(caster!);
            cast.setBindGroup(0, this.groups![1]!);
            if (level === 0) {
                cast.drawIndirect(indirect, 3 * draw.size);
                cast.drawIndirect(indirect, 4 * draw.size);
            } else cast.drawIndirect(indirect, (6 + level) * draw.size);
            bushes?.cast(cast, level, uniform);
            cast.end();
        }
        far?.find(encoder, named('far trees'));
        // Read grass and ground straight from image into a separate output while
        // seeding reverse-Z depth, avoiding a full-screen texture copy and letting
        // foliage and far trees use hardware early depth rejection.
        const pass = encoder.beginRenderPass({
            ...named('trees'),
            colorAttachments: [{ view: this.out.createView(), loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }],
            depthStencilAttachment: { view: depth.createView(), depthLoadOp: 'clear', depthClearValue: 0, depthStoreOp: 'discard' },
        });
        pass.setPipeline(shade!);
        pass.setBindGroup(0, this.groups![2]!);
        pass.draw(3);
        pass.setPipeline(footprint!);
        pass.setBindGroup(0, this.groups![3]!);
        pass.drawIndirect(indirect, 5 * draw.size);
        pass.setPipeline(crownWood!);
        pass.setBindGroup(0, this.groups![4]!);
        for (let i = 0; i < 3; i++) pass.drawIndirect(indirect, i * draw.size);
        pass.setPipeline(crownLeaf!);
        pass.setBindGroup(0, this.groups![5]!);
        for (let i = 0; i < 3; i++) pass.drawIndirect(indirect, (9 + i) * draw.size);
        far?.draw(pass);
        pass.end();
        return this.out;
    }
}
