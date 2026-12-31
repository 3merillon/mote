/**
 * WHY: where stones from the sky will meet the ground, and how the land lies round there (strike.wgsl). The ground exists only on the card, so whoever throws them asks, and hears some frames later. Until somebody
 * does there is no program for it.
 */
import type { Vec3 } from '../camera.ts';
import { minus } from '../vectors.ts';
import type { Gpu } from './device.ts';
import { Records, constant, structLayout } from './layout.ts';
import { bind, computeProgram, shaderText } from './programs.ts';

/** `from`: metres from the middle of the world. `way`: where it flies, one long. `last`: how far at most. `wide`, `far`: so far from the place the land is looked at, metres. `up`, `side`: off the ground there, and towards the first look. */
export interface Strike { readonly from: Vec3; readonly way: Vec3; readonly last: number; readonly wide: number; readonly far: number; readonly up: Vec3; readonly side: Vec3 }
/** How far off it meets the ground, below zero if it never does, and how much higher the land is on each side, metres: all of them `wide` away, and then all `far` away. `bare`: on so many
 * of the sides there is no land at all, `wide` away. */
export interface Met { readonly away: number; readonly heights: Float32Array; readonly bare: number }
export interface Asked { readonly strikes: readonly Strike[]; readonly hear: (met: readonly Met[]) => void }

const STRIKE = structLayout(shaderText('strike'), 'Strike'), SIDES = constant(shaderText('strike'), 'SIDES'), OVER = constant(shaderText('strike'), 'OVER'), BYTES = SIDES * 16;
/** Stones that are asked about at once. */
export const MOST_STRIKES = 64;

export class Strikes {
    private readonly gpu: Gpu;
    private readonly record = new Records(STRIKE, MOST_STRIKES);
    private program: GPUComputePipeline | null = null;
    private with_: { strikes: GPUBuffer; lands: GPUBuffer; back: GPUBuffer } | null = null;
    private asked: Asked | null = null;
    private made: Promise<void> | null = null;
    private stage: 'waits' | 'runs' | 'returns' = 'waits';
    constructor(gpu: Gpu) { this.gpu = gpu; }

    /** Has the program made. */
    warm(): Promise<void> { return this.made ??= computeProgram(this.gpu, 'strike').then((program) => { this.program = program; }); }
    get busy(): boolean { return this.asked !== null; }
    /** False: the last question has no answer yet. */
    ask(strikes: readonly Strike[], hear: Asked['hear']): boolean {
        if (this.asked || strikes.length === 0 || strikes.length > MOST_STRIKES) return false;
        this.asked = { strikes, hear };
        if (!this.with_) {
            const { device } = this.gpu, { STORAGE, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage, own = (label: string, size: number, usage: number): GPUBuffer => device.createBuffer({ label, size, usage });
            this.with_ = { strikes: own('strikes', this.record.bytes.byteLength, STORAGE | COPY_DST), lands: own('lands', MOST_STRIKES * BYTES, STORAGE | COPY_SRC), back: own('lands back', MOST_STRIKES * BYTES, MAP_READ | COPY_DST) };
            void this.warm();
        }
        return true;
    }
    /** In a frame, once its ground is there. `eye`: where it is seen from. */
    step(encoder: GPUCommandEncoder, frame: GPUBuffer, { nodes, field }: { readonly nodes: GPUBuffer; readonly field: GPUBuffer }, eye: Vec3): void {
        const { asked, program, record, with_: own } = this;
        if (!asked || !program || !own || this.stage !== 'waits') return;
        asked.strikes.forEach((s, k) => {
            record.set('from_', minus(s.from, eye), k); record.set('wide', s.wide, k); record.set('way', s.way, k);
            record.set('last', s.last, k); record.set('up', s.up, k); record.set('side', s.side, k); record.set('far', s.far, k);
        });
        const many = asked.strikes.length;
        this.gpu.device.queue.writeBuffer(own.strikes, 0, record.bytes, 0, many * STRIKE.size);
        const pass = encoder.beginComputePass({ label: 'strikes' });
        pass.setPipeline(program);
        pass.setBindGroup(0, bind(this.gpu, program, frame, nodes, field, own.strikes, own.lands));
        pass.dispatchWorkgroups(many);
        pass.end();
        encoder.copyBufferToBuffer(own.lands, 0, own.back, 0, many * BYTES);
        this.stage = 'runs';
    }
    /** After that frame was handed over. */
    read(): void {
        const { asked, with_: own } = this;
        if (this.stage !== 'runs' || !asked || !own) return;
        this.stage = 'returns';
        const done = (): void => { this.asked = null; this.stage = 'waits'; };
        own.back.mapAsync(GPUMapMode.READ).then(() => {
            const all = new Float32Array(own.back.getMappedRange().slice(0));
            own.back.unmap();
            done();
            asked.hear(asked.strikes.map(({ wide }, k) => {
                const mine = all.subarray(k * SIDES * 4, (k + 1) * SIDES * 4), heights = Float32Array.from({ length: 2 * SIDES }, (_, i) => mine[4 * (i % SIDES) + 1 + Math.floor(i / SIDES)]!);
                return { away: mine[0]!, heights, bare: heights.subarray(0, SIDES).filter((h) => h < -0.999 * OVER * wide).length };
            }));
        }, done);
    }
    destroy(): void { this.with_?.strikes.destroy(); this.with_?.lands.destroy(); this.with_?.back.destroy(); }
}
