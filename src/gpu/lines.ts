/**
 * WHY: thin lines in the world, over the finished picture (lines.wgsl): where a stone comes from and where it goes. They look as the spade's ball of glass does. Without any there is no pass, and until the first there is no program.
 */
import type { Vec3 } from '../camera.ts';
import { minus } from '../vectors.ts';
import type { Gpu } from './device.ts';
import { Records, structLayout } from './layout.ts';
import { bind, drawProgram, shaderText } from './programs.ts';

/** From one place to another, metres from the middle of the world, how strongly at either end, and how wide, pixels. */
export interface Line { readonly from: Vec3; readonly to: Vec3; readonly sure: number; readonly sureTo: number; readonly wide: number }
const TINT = [1, 0.70, 0.44] as const;      // as the spade that digs: TINTS, bite.ts
const LINE = structLayout(shaderText('lines'), 'Line'), SHOWN = structLayout(shaderText('lines'), 'Shown');
const MOST = 2048;

export class Lines {
    all: readonly Line[] = [];
    private readonly gpu: Gpu;
    private readonly format: GPUTextureFormat;
    private readonly record = new Records(LINE, MOST);
    private program: GPURenderPipeline | null = null;
    private asked: Promise<void> | null = null;
    private with_: { lines: GPUBuffer; shown: GPUBuffer } | null = null;
    private group: { readonly of: GPUTexture; readonly group: GPUBindGroup } | null = null;
    constructor(gpu: Gpu, format: GPUTextureFormat) { this.gpu = gpu; this.format = format; }

    /** Has the program made, for whoever will want lines soon. */
    warm(): Promise<void> { return this.asked ??= this.begin(); }
    private begin(): Promise<void> {
        const { device } = this.gpu, { STORAGE, UNIFORM, COPY_DST } = GPUBufferUsage;
        this.with_ = { lines: device.createBuffer({ label: 'lines', size: this.record.bytes.byteLength, usage: STORAGE | COPY_DST }), shown: device.createBuffer({ label: 'lines on screen', size: Math.max(16, SHOWN.size), usage: UNIFORM | COPY_DST }) };
        const blend: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
        return drawProgram(this.gpu, 'lines', [], (module) => ({ fragment: { module, entryPoint: 'show', targets: [{ format: this.format, blend: { color: blend, alpha: blend } }] } })).then((program) => { this.program = program; });
    }
    /** `picture`: as it was drawn, with how near everything is. `target`: as it is shown, so many pixels. */
    draw(encoder: GPUCommandEncoder, frame: GPUBuffer, picture: GPUTexture, target: GPUTextureView, width: number, height: number, eye: Vec3): void {
        const { all, record, gpu: { device } } = this, many = Math.min(MOST, all.length);
        if (many === 0) return;
        void this.warm();
        const { program, with_: own } = this;
        if (!program || !own) return;
        for (let k = 0; k < many; k++) {
            const line = all[k]!;
            record.set('from_', minus(line.from, eye), k); record.set('sure', line.sure, k); record.set('to', minus(line.to, eye), k); record.set('sure_to', line.sureTo, k);
            record.set('tint', TINT, k); record.set('wide', line.wide, k);
        }
        device.queue.writeBuffer(own.lines, 0, record.bytes, 0, many * LINE.size);
        device.queue.writeBuffer(own.shown, 0, new Float32Array([width, height]));
        if (this.group?.of !== picture) this.group = { of: picture, group: bind(this.gpu, program, frame, own.lines, picture.createView(), own.shown) };
        const pass = encoder.beginRenderPass({ label: 'lines', colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }] });
        pass.setPipeline(program);
        pass.setBindGroup(0, this.group.group);
        pass.draw(6, many);
        pass.end();
    }
    destroy(): void { this.with_?.lines.destroy(); this.with_?.shown.destroy(); }
}
