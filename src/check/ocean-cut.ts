/** WHY: compare both projections on one incident wave. Integrate each
 * face independently from the corner samples and check flux from both
 * sides, including the air cells that own the lower faces of the water. */
import type { Gpu } from '../gpu/device.ts';
import type { Water } from '../gpu/water.ts';
import { readVolume } from './ocean.ts';

// Integrate a linear ramp over a triangle by sorting its three heights.
function fraction(a: number, b: number, c: number) {
    const [x, y, z] = [a, b, c].sort((u, v) => u - v) as [number, number, number];
    if (x >= 0) return 1;
    if (z <= 0) return 0;
    if (y < 0) return ((z / (z - x)) * z) / (z - y);
    return 1 - ((x / (x - y)) * x) / (x - z);
}

async function geometry(gpu: Gpu, sea: Water) {
    const { distances, apertures } = sea.surf.ocean;
    if (!distances || !apertures) throw Error('Missing ocean boundaries');
    const copy = gpu.device.createBuffer({
        size: distances.size + apertures.size,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const encoder = gpu.device.createCommandEncoder();
    encoder.copyBufferToBuffer(distances, 0, copy, 0, distances.size);
    encoder.copyBufferToBuffer(apertures, 0, copy, distances.size, apertures.size);
    gpu.device.queue.submit([encoder.finish()]);
    await copy.mapAsync(GPUMapMode.READ);
    const bytes = copy.getMappedRange();
    const gap = new Float32Array(bytes, 0, distances.size / 4).slice();
    const area = new Uint8Array(bytes, distances.size).slice();
    copy.destroy();
    return { gap, area };
}

// After pressure projection the next scatter step reads the top vertical
// velocity. Check actual heights after a second, before lighting or spray.
async function heights(gpu: Gpu, sea: Water) {
    const texture = sea.surf.scatter[sea.surf.slot]!;
    const { width, height } = texture;
    const copy = gpu.device.createBuffer({ size: width * height * 8, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const encoder = gpu.device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer: copy, bytesPerRow: width * 8 }, [width, height]);
    gpu.device.queue.submit([encoder.finish()]);
    await copy.mapAsync(GPUMapMode.READ);
    const values = new Float16Array(copy.getMappedRange());
    const result = Float32Array.from({ length: width * height }, (_, i) => values[4 * i]!);
    copy.destroy();
    return result;
}

export async function boundaryHolds(gpu: Gpu, sea: Water, render: (t: number, level: number, show: boolean) => void) {
    const ocean = sea.surf.ocean;
    const { width: w, height: h, depthOrArrayLayers: d } = ocean.field;
    const previous = ocean.fractional;
    try {
        // Jump the clock to reset the incident flow for each arm.
        ocean.fractional = false;
        render(4, 0, false);
        render(3, 0, false);
        const binary = await readVolume(gpu, sea);
        for (let tick = 1; tick <= 60; tick++) render(3 + tick / 60, 0, false);
        const reference = await heights(gpu, sea);
        ocean.fractional = true;
        render(4, 0, false);
        render(3, 0, false);
        const { raw, final } = await readVolume(gpu, sea);
        if (!raw.every((v, i) => v === binary.raw[i])) throw Error('Mismatched incident waves');
        const { gap, area } = await geometry(gpu, sea);
        if (!gap.every(Number.isFinite) || !final.every(Number.isFinite)) throw Error('Non-finite boundary');
        const step = [1, w, w * h];
        const corner = [1, w + 1, (w + 1) * (h + 1)];
        let partial = 0,
            leaks = 0,
            before = 0,
            after = 0,
            old = 0,
            cut = 0,
            mismatches = 0;
        for (let z = 1; z < d - 1; z++)
            for (let y = 1; y < h - 1; y++)
                for (let x = 1; x < w - 1; x++) {
                    const i = x + w * (y + h * z);
                    const p = x + (w + 1) * (y + (h + 1) * z);
                    if (raw[4 * i + 3] === -1) {
                        if (final[4 * i] || final[4 * i + 1] || final[4 * i + 2] || final[4 * i + 3]) leaks++;
                        continue;
                    }
                    if (raw[4 * i + 3] === -2) continue;
                    let initial = 0,
                        projected = 0,
                        baseline = 0,
                        boundary = false;
                    for (let k = 0; k < 3; k++)
                        for (const sign of [-1, 1]) {
                            const other = i + sign * step[k]!;
                            const owner = sign > 0 ? i : other;
                            const open = area[8 * owner + 4 + k]!;
                            if (open !== area[8 * (sign > 0 ? other : i) + k]) mismatches++;
                            const at = p + (sign > 0 ? corner[k]! : 0);
                            const u = corner[(k + 1) % 3]!,
                                v = corner[(k + 2) % 3]!;
                            const a = gap[at]!,
                                b = gap[at + u]!,
                                c = gap[at + v]!,
                                f = gap[at + u + v]!;
                            const expected =
                                raw[4 * other + 3] === -1
                                    ? 0
                                    : (fraction(a, b, c) + fraction(a, b, f) + fraction(a, c, f) + fraction(b, c, f)) / 4;
                            if (Math.abs(open / 255 - expected) > 0.501 / 255) mismatches++;
                            if (open > 0 && open < 255) {
                                partial++;
                                boundary = true;
                            }
                            const slot = 4 * owner + k;
                            if (!open && final[slot] !== 0) leaks++;
                            initial += sign * expected * raw[slot]!;
                            projected += sign * expected * final[slot]!;
                            baseline += sign * expected * binary.final[slot]!;
                        }
                    if (boundary) {
                        before += initial ** 2;
                        after += projected ** 2;
                        old += baseline ** 2;
                        cut++;
                    }
                }
        for (let tick = 1; tick <= 60; tick++) render(3 + tick / 60, 0, false);
        const surface = await heights(gpu, sea);
        let changed = 0;
        for (let i = 0; i < surface.length; i++) {
            if (!Number.isFinite(surface[i])) throw Error('Non-finite wave height');
            if (Math.abs(surface[i]! - reference[i]!) > 0.0001) changed++;
        }
        const moving = await readVolume(gpu, sea);
        render(4, 0, false);
        const paused = await readVolume(gpu, sea);
        if (!moving.final.every((v, i) => Number.isFinite(v) && v === paused.final[i])) throw Error('Paused pressure changed');
        if (cut < 20 || before <= 0) throw Error('Insufficient flow through partial faces in ' + cut + ' cells');
        const ratio = Math.sqrt(after / before);
        const detail =
            cut +
            ' cut cells, ' +
            partial +
            ' partial face visits, ' +
            leaks +
            ' leaks, ' +
            mismatches +
            ' area errors, boundary residual ' +
            (100 * Math.sqrt(old / before)).toFixed(1) +
            '% binary, ' +
            (100 * ratio).toFixed(1) +
            '% fractional, ' +
            changed +
            ' heights changed';
        if (leaks || mismatches || changed < 10 || !(ratio < 0.8 && after < old)) throw Error(detail);
        return detail;
    } finally {
        ocean.fractional = previous;
    }
}
