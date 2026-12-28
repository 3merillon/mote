/**
 * WHY: what nearly every check needs: to say what must hold, to read what the card worked out, to wait for it, and chance that can be had again.
 */
import type { Gpu } from '../gpu/device.ts';
export function must(ok: boolean, otherwise: string): void {
    if (!ok) throw new Error(otherwise);
}

export async function read(gpu: Gpu, buffer: GPUBuffer, bytes = buffer.size): Promise<ArrayBuffer> {
    const back = gpu.device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const encoder = gpu.device.createCommandEncoder();
    encoder.copyBufferToBuffer(buffer, 0, back, 0, bytes);
    gpu.device.queue.submit([encoder.finish()]);
    await back.mapAsync(GPUMapMode.READ);
    const copy = back.getMappedRange().slice(0);
    back.destroy();
    return copy;
}

/** A repeatable random number, so a failure can be run again. */
export function dice(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

export const idle = (gpu: Gpu): Promise<undefined> => gpu.device.queue.onSubmittedWorkDone();
export const pause = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });
export const count = (n: number): string => n.toLocaleString('en-GB');
export const percent = (v: number, digits = 1): string => `${(100 * v).toFixed(digits)} %`;
