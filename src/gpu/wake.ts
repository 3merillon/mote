/** WHY: keep the sheet's pressure, drops and fine waves local. The old
 * surface feeds the cloth first. Once it moves, advance the patch twice
 * so the ocean always reads the same view of the latest result. */
import type { Vec3 } from '../camera.ts';
import type { Scene } from '../scene/scene.ts';
import type { Gpu } from './device.ts';
import { structLayout } from './layout.ts';
import { bind, computeProgram, shaderText } from './programs.ts';
import { splatProgram } from './surf.ts';
import type { Water } from './water.ts';

const SIDE = 160;
const METRES = 8;
const KNOTS = 4096;

export class Wake {
    // Reuse the same texture and bind groups when a sheet is moved.
    private readonly patch: NonNullable<Water['surf']['patch']>;
    place(origin: Vec3, across: Vec3, along: Vec3): void {
        this.patch.origin = origin;
        this.patch.x = across.map(v => v/METRES);
        this.patch.z = along.map(v => v/METRES);
        this.clear = true;
    }

    private readonly beads: GPUBuffer;
    private readonly taps: GPUBuffer;
    private readonly field: GPUTexture;
    private readonly middle: GPUTexture;
    home(at: Vec3): void { this.patch.origin = at; this.clear = true; }

    // Shift by whole cells. Overlapping waves stay fixed in world space.
    // The intermediate is free between pairs of wave steps.
    follow(encoder: GPUCommandEncoder, at: Vec3): void {
        const { origin, x, z } = this.patch;
        const offset = (axis: number[]) => Math.round(SIDE*axis.reduce((d,v,i) => d+v*(at[i]!-origin[i]!),0));
        const dx = offset(x), dz = offset(z);
        if (Math.max(Math.abs(dx), Math.abs(dz)) < SIDE/6) return;
        this.patch.origin = origin.map((v,i) => v+(dx*x[i]!+dz*z[i]!)*METRES*METRES/SIDE) as Vec3;
        const width = SIDE-Math.abs(dx), height = SIDE-Math.abs(dz);
        if (width<=0 || height<=0) { this.clear = true; return; }
        const shifted = {texture: this.middle, origin: [Math.max(-dx,0),Math.max(-dz,0)]};
        encoder.copyTextureToTexture({texture:this.field, origin:[Math.max(dx,0),Math.max(dz,0)]}, shifted, [width,height]);
        encoder.beginRenderPass({colorAttachments:[{view:this.patch.view,loadOp:'clear',storeOp:'store'}]}).end();
        encoder.copyTextureToTexture(shifted, {...shifted, texture:this.field}, [width,height]);
    }
    private readonly passes: GPUBindGroup[];
    private sources: GPUBindGroup[] = [];
    private drops: GPUBindGroup[] = [];
    private image?: GPUTexture;
    private level?: number;
    private clear = true;
    private nearby = false;

    static async load(gpu: Gpu, sea: Water, anchor: Vec3, across: Vec3, along: Vec3, settings: GPUBuffer) {
        const [push, rings, spray] = await Promise.all([
            computeProgram(gpu, 'return'), computeProgram(gpu, 'rings'), splatProgram(gpu, 'beads'),
        ]);
        return new Wake(gpu, sea, anchor, across, along, settings, push, rings, spray);
    }

    private readonly gpu: Gpu;
    private readonly settings: GPUBuffer;
    private readonly push: GPUComputePipeline;
    private readonly rings: GPUComputePipeline;
    private readonly spray: GPURenderPipeline;

    private constructor(gpu: Gpu, sea: Water, anchor: Vec3, across: Vec3, along: Vec3,
        settings: GPUBuffer, push: GPUComputePipeline, rings: GPUComputePipeline,
        spray: GPURenderPipeline) {
        this.gpu = gpu;
        this.settings = settings;
        this.push = push;
        this.rings = rings;
        this.spray = spray;
        const device = gpu.device;
        const store = (name: string, count: number) => device.createBuffer({
            label: name, size: count*structLayout(shaderText('linen'), name).size,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
        });
        this.beads = store('Bead', KNOTS);
        this.taps = store('Tap', SIDE*SIDE);
        const grid = () => device.createTexture({ size: [SIDE, SIDE], format: 'rgba16float',
            usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
        this.field = grid();
        this.middle = grid();
        const view = this.field.createView(), middle = this.middle.createView();
        this.patch = sea.surf.patch = { origin: anchor, x: across.map(v => v/METRES), z: along.map(v => v/METRES), view };
        this.passes = [bind(gpu, rings, null, settings, this.taps, view, middle),
            bind(gpu, rings, null, settings, this.taps, middle, view)];
    }

    reset(encoder: GPUCommandEncoder, sea: Water | null, drop: boolean, close: boolean): void {
        const level = sea?.level;
        if (drop || level !== this.level || close !== this.nearby) this.clear = true;
        this.nearby = close;
        this.level = level;
        if (!this.clear || !sea) return;
        this.clear = false;
        encoder.clearBuffer(this.beads);
        encoder.beginRenderPass({ colorAttachments: [{ view: sea.surf.ripples, loadOp: 'clear', storeOp: 'store' }] }).end();
    }

    step(pass: GPUComputePassEncoder, sea: Water, frame: GPUBuffer, knots: GPUBuffer, ground: NonNullable<Scene['ground']>): void {
        if (!this.sources.length) this.sources = sea.surf.views.map(view => bind(this.gpu, this.push,
            frame, ground.nodes, ground.field, sea.uniform, sea.surf.smooth, this.settings, knots, this.beads, this.taps,
            ...Array(8).fill(null), sea.swellBuffer, view, null, sea.surf.ripples));
        pass.setPipeline(this.push);
        pass.setBindGroup(0, this.sources[sea.surf.slot]!);
        pass.dispatchWorkgroups(KNOTS/64);
        pass.setPipeline(this.rings);
        for (const group of this.passes) {
            pass.setBindGroup(0, group);
            pass.dispatchWorkgroups(SIDE/8, SIDE/8);
        }
    }

    draw(encoder: GPUCommandEncoder, descriptor: GPUComputePassDescriptor, sea: Water,
        frame: GPUBuffer, image: GPUTexture, output: GPUTextureView): void {
        if (!this.nearby) return;
        if (image !== this.image) {
            this.image = image;
            this.drops = sea.surf.views.map(view => bind(this.gpu, this.spray, frame, this.beads, image.createView(),
                sea.uniform, sea.surf.smooth, this.settings, ...Array(11).fill(null), sea.swellBuffer, view, null, sea.surf.ripples));
        }
        const pass = encoder.beginRenderPass({ ...descriptor,
            colorAttachments: [{ view: output, loadOp: 'load', storeOp: 'store' }] });
        pass.setPipeline(this.spray);
        pass.setBindGroup(0, this.drops[sea.surf.slot]!);
        pass.draw(4, KNOTS);
        pass.end();
    }
}
