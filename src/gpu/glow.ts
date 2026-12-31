/**
 * WHY: shows where somebody has just bitten into the ground, for as long as that takes to come and a moment longer (glow.wgsl): the place lights up as it is pressed, stays red while the new ground is made, and cools once
 * it is there. It lies over the finished picture. With nothing on its way there is no pass.
 */
import type { View } from '../camera.ts';
import { minus } from '../vectors.ts';
import { COOLS, type Work } from '../world/works.ts';
import type { Gpu } from './device.ts';
import { Records, constant, structLayout } from './layout.ts';
import { bind, drawProgram, shaderText } from './programs.ts';
import { frameOf } from './round-ball.ts';

const text = shaderText('glow'), HEAD = structLayout(text, 'Shown'), EMBER = structLayout(text, 'Ember'), MOST = constant(text, 'MOST'), REACH = constant(text, 'REACH');
/** What digs burns, and what heaps up is green, as the ball of glass is: TINTS, bite.ts. When it is pressed, and while it lasts. */
const TINTS = { dig: { hot: [1, 0.58, 0.20], low: [0.93, 0.10, 0.03] }, build: { hot: [0.80, 1, 0.74], low: [0.16, 0.72, 0.30] } } as const;
const FLASH = 0.16;                 // seconds in which the first light has sunk to what lasts
const LASTS = 0.62;                 // of the first light
const BREATHES = 0.7, BREATH = 0.9; // seconds after which it begins to swell and sink, for what takes long, and seconds from one swell to the next
const smooth = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/** How strongly a place glows, 0 to 1, and how far its light has sunk to what lasts. */
export function heatOf({ since, done }: Pick<Work, 'since' | 'done'>, now: number): { heat: number; sunk: number } {
    const age = Math.max(0, (now - since) / 1000), sunk = smooth(age / FLASH), waits = (done > 0 ? done - since : now - since) / 1000 - BREATHES;
    const swell = waits > 0 ? 0.14 * (1 - Math.cos(2 * Math.PI * waits / BREATH)) * 0.5 : 0;
    return { heat: (1 + (LASTS - 1) * sunk - swell) * (done > 0 ? (1 - smooth((now - done) / COOLS)) : 1), sunk };
}

export class GlowView {
    works: readonly Work[] = [];
    private readonly gpu: Gpu;
    private readonly format: GPUTextureFormat;
    private readonly head = new Records(HEAD);
    private readonly record = new Records(EMBER, MOST);
    private program: GPURenderPipeline | null = null;
    private asked: Promise<void> | null = null;
    private with_: { head: GPUBuffer; embers: GPUBuffer } | null = null;
    private group: { readonly of: GPUTexture; readonly group: GPUBindGroup } | null = null;
    constructor(gpu: Gpu, format: GPUTextureFormat) { this.gpu = gpu; this.format = format; }

    /** Has the program made. */
    warm(): Promise<void> {
        // The light adds to what is there more than it covers it.
        const blend: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
        return this.asked ??= drawProgram(this.gpu, 'glow', [], (module) => ({ fragment: { module, entryPoint: 'show', targets: [{ format: this.format, blend: { color: blend, alpha: blend } }] } })).then((program) => { this.program = program; });
    }
    /** `picture`: as it was drawn, with how near everything is. `target`: as it is shown, so many pixels. */
    draw(encoder: GPUCommandEncoder, frame: GPUBuffer, picture: GPUTexture, target: GPUTextureView, width: number, height: number, view: View): void {
        const { program, head, record, gpu: { device } } = this;
        if (this.works.length === 0) return;
        if (!program) { void this.warm(); return; }
        const now = performance.now(), { UNIFORM, COPY_DST } = GPUBufferUsage;
        // The last ones: whoever has as many as that on their way looks at those.
        const some = this.works.slice(-MOST).map((work) => ({ work, ...heatOf(work, now), box: frameOf(view, work, REACH, width, height) })).filter(({ heat, box }) => heat > 0.004 && box);
        if (some.length === 0) return;
        some.forEach(({ work, heat, sunk }, k) => {
            const { hot, low } = TINTS[work.digs ? 'dig' : 'build'];
            record.set('off', minus(work.at, view.eye), k); record.set('radius', work.radius, k); record.set('to', work.to, k); record.set('end', work.end, k);
            record.set('tint', hot.map((v, i) => v + (low[i]! - v) * sunk) as [number, number, number], k); record.set('heat', heat, k); record.set('there', work.done > 0 ? 1 : 0, k);
        });
        head.set('size', [width, height]); head.set('count', some.length);
        this.with_ ??= { head: device.createBuffer({ label: 'glow', size: HEAD.size, usage: UNIFORM | COPY_DST }), embers: device.createBuffer({ label: 'places aglow', size: record.bytes.byteLength, usage: UNIFORM | COPY_DST }) };
        device.queue.writeBuffer(this.with_.head, 0, head.bytes);
        device.queue.writeBuffer(this.with_.embers, 0, record.bytes, 0, some.length * EMBER.size);
        if (this.group?.of !== picture) this.group = { of: picture, group: bind(this.gpu, program, frame, this.with_.head, picture.createView(), this.with_.embers) };
        const pass = encoder.beginRenderPass({ label: 'glow', colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }] });
        const low = [0, 1].map((k) => Math.min(...some.map(({ box }) => box![k]!))), high = [2, 3].map((k) => Math.max(...some.map(({ box }) => box![k]!)));
        pass.setScissorRect(low[0]!, low[1]!, high[0]! - low[0]!, high[1]! - low[1]!);
        pass.setPipeline(program);
        pass.setBindGroup(0, this.group.group);
        pass.draw(3);
        pass.end();
    }
    destroy(): void { this.with_?.head.destroy(); this.with_?.embers.destroy(); }
}
