/** WHY: a snow trial should move the same cover to the colder face and hold
 * the mean colour of that face as it changes level. No ground needs rebuilding. */
import type { Gpu } from '../gpu/device.ts';
import { bind, computeProgram } from '../gpu/programs.ts';

async function ramp(gpu: Gpu, strength: number): Promise<Float32Array> {
    const { device } = gpu;
    const pipeline = await computeProgram(gpu, 'check-snow', { constants: { SNOW_ASPECT: strength } });
    const size = 16 * 6 * 128 * 2 * 16;
    const out = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const back = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bind(gpu, pipeline, out));
    pass.dispatchWorkgroups(2, 6, 16);
    pass.end();
    encoder.copyBufferToBuffer(out, 0, back, 0, size);
    device.queue.submit([encoder.finish()]);
    await back.mapAsync(GPUMapMode.READ);
    const values = new Float32Array(back.getMappedRange().slice(0));
    back.destroy();
    out.destroy();
    return values;
}

// Integrate direct light over an equinox day. Sunlit slopes should retain less snow.
function daylight(lat: number, north: number): number {
    const x = 0.8 * Math.sqrt(1 - lat * lat) - north * lat;
    let sum = 0;
    for (let hour = -6; hour < 6; hour += 0.25) sum += Math.max(0, x * Math.cos(hour * Math.PI / 12));
    return sum;
}

export async function snowHolds(gpu: Gpu): Promise<string> {
    const base = await ramp(gpu, 0);
    const trial = await ramp(gpu, 0.1);
    let drift = 0, area = 0, difference = 0;
    for (let face = 0; face < 16; face++) {
        const lat = [0.6, -0.6, 0, 1][face >> 2]!;
        const north = (face & 1) === 0 ? 0.6 : -0.6;
        const colder = daylight(lat, north) < daylight(lat, -north);
        const colour = Array.from({ length: 3 }, () => [] as number[]);
        for (let step = 0; step < 6; step++) {
            const means = [0, 0, 0];
            for (let x = 0; x < 128; x++) {
                const i = ((face * 6 + step) * 128 + x) * 8;
                for (let k = 0; k < 2; k++) {
                    const j = i + k * 4;
                    const change = trial[j + 3]! - base[j + 3]!;
                    if (!Number.isFinite(change)) throw new Error('invalid cover');
                    if ((face & 2) || lat === 0 || lat === 1) {
                        if (change !== 0) throw new Error('snow moved on a wall, underside, pole or equator');
                    } else {
                        if (x === 64 && (colder ? change : -change) < 0.08) throw new Error('snow failed to favour the colder face');
                        area += change;
                        difference = Math.max(difference, Math.abs(change));
                    }
                    for (let c = 0; c < 3; c++) {
                        const v = trial[j + c]!;
                        if (k === 1 && step < 5 && v !== trial[i + 128 * 8 + c]) throw new Error('parent differs from next level');
                        if (k === 0) means[c] += 255 * Math.pow(v / (1 + v), 1 / 2.2) / 128;
                    }
                }
            }
            means.forEach((m, c) => colour[c]!.push(m));
        }
        for (const values of colour) drift = Math.max(drift, Math.max(...values) - Math.min(...values));
    }
    if (Math.abs(area) > 0.02 || !(drift <= 2)) throw new Error(`snow imbalance ${area}, colour drift ${drift}`);
    return `six levels, peak cover shift ${(100 * difference).toFixed(1)}%, mean colour varies by ${drift.toFixed(2)} of 255`;
}
