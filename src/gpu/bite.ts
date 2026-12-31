/**
 * WHY: shows what the spade would take before it does (bite.wgsl). It is drawn over the finished picture, and only while somebody holds the spade: until then there is no program either.
 */
import type { Vec3, View } from '../camera.ts';
import { minus } from '../vectors.ts';
import { stepsOf } from '../world/shapes.ts';
import type { Gpu } from './device.ts';
import { Records, structLayout } from './layout.ts';
import { bind, drawProgram, shaderText, withTimber } from './programs.ts';
import { frameOf } from './round-ball.ts';

/** What there is to show: a bite as it would be taken now. */
export interface Mark {
    /** Its middle, metres from the middle of the world. */
    readonly at: Vec3;
    readonly radius: number;
    /** `Edit.kind`, `first` and `seed`, edits.wgsl: how lumpy it is, how much hard ground keeps, which layers show and which lumps. */
    readonly kind: number; readonly first: number; readonly seed: number;
    readonly doing: 'dig' | 'build' | null;
}
const TINTS = { none: [1, 1, 1], dig: [1, 0.70, 0.44], build: [0.59, 0.89, 0.63] } as const;
const BITE = structLayout(shaderText('bite'), 'Bite');

export class BiteView {
    mark: Mark | null = null;
    /** Of the ground there is: `withTimber`, programs.ts. */
    timber: readonly GPUBuffer[] = [];
    private readonly gpu: Gpu;
    private readonly format: GPUTextureFormat;
    private readonly record = new Records(BITE);
    private program: GPURenderPipeline | null = null;
    private asked: Promise<void> | null = null;
    private uniform: GPUBuffer | null = null;
    private group: { readonly of: GPUTexture; readonly group: GPUBindGroup } | null = null;

    constructor(gpu: Gpu, format: GPUTextureFormat) { this.gpu = gpu; this.format = format; }

    /** `picture`: as it was drawn, with how near everything is. `target`: as it is shown, so many pixels. */
    draw(encoder: GPUCommandEncoder, frame: GPUBuffer, picture: GPUTexture, target: GPUTextureView, width: number, height: number, view: View): void {
        const { mark, program, record, gpu: { device } } = this;
        if (!mark) return;
        if (!program) { void this.warm(); return; }
        // Its lumps may stand out by half its radius.
        const box = frameOf(view, mark, 1.5, width, height);
        if (!box) return;
        const off = minus(view.eye, mark.at), tint = TINTS[mark.doing ?? 'none'];
        record.set('off', off); record.set('radius', mark.radius); record.set('shown', [width, height]); record.set('kind', mark.kind); record.set('seed', mark.seed);
        record.set('at', stepsOf(mark.at)); record.set('first', mark.first);
        record.set('tint', tint); record.set('fill', mark.doing === 'build' ? 0.12 : 0.20);
        this.uniform ??= device.createBuffer({ label: 'bite', size: BITE.size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        device.queue.writeBuffer(this.uniform, 0, record.bytes);
        if (this.group?.of !== picture) this.group = { of: picture, group: bind(this.gpu, program, ...withTimber(this.timber, frame, this.uniform, picture.createView())) };
        const pass = encoder.beginRenderPass({ label: 'bite', colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }] });
        pass.setScissorRect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
        pass.setPipeline(program);
        pass.setBindGroup(0, this.group.group);
        pass.draw(3);
        pass.end();
    }
    /** Has the program made. */
    warm(): Promise<void> {
        const blend: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
        return this.asked ??= drawProgram(this.gpu, 'bite', [], (module) => ({ fragment: { module, entryPoint: 'show', targets: [{ format: this.format, blend: { color: blend, alpha: blend } }] } })).then((program) => { this.program = program; });
    }
    destroy(): void { this.uniform?.destroy(); }
}
