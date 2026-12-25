/**
 * WHY: a chart batch draws a whole page. A partial last chunk must reach the chart even
 * outside the square the workgroup shares. Use a one-metre grid with known winners.
 */
import { sandBindings } from '../gpu/sand.ts';
import { ON_HAND, SUN_SIZE } from '../gpu/charts.ts';
import { Records, structLayout } from '../gpu/layout.ts';
import { COMMON, bind, computeProgram, shaderText } from '../gpu/programs.ts';
import type { Tools } from './light.ts';

const DRAWING = 5;

export async function chartHeights({ gpu, read, must }: Tools): Promise<string> {
    const { device } = gpu;
    const count = 131, chunks = count * 2, side = SUN_SIZE;
    const frame = new Records(structLayout(COMMON, 'Frame'));
    frame.set('pages', count);
    frame.set('chunks', chunks);
    frame.set('unit', 1);
    frame.set('suns_due', 1 << 11);
    frame.set('radius', 0.75);      // each splat covers just its own texel
    const charts = new Records(structLayout(shaderText('chart'), 'Chart'), ON_HAND);
    charts.set('lies', 11, 11);
    charts.set('room', DRAWING, 11);        // at the start of the store, by the number of this drawing
    charts.set('half_', side / 2, 11);
    charts.set('texel', 1, 11);
    charts.set('right', [1, 0, 0], 11);
    charts.set('up', [0, 1, 0], 11);
    charts.set('towards', [0, 0, 1], 11);
    const pages = new Records(structLayout(COMMON, 'Page'), count);
    const nodes = new Records(structLayout(shaderText('forest'), 'Node'), count);
    const place = new Records(structLayout(COMMON, 'Splat'), chunks * 64);
    const table = new Uint32Array(chunks + count * 8);
    const want = new Map<number, number>();
    for (let i = 0; i < count; i++) {
        if (i % 5 === 1) continue;  // empty lanes inside a subgroup
        nodes.set('state', 1, i);
        nodes.set('parent', 0xffffffff, i);
        nodes.set('slide', 1, i);
        pages.set('origin', [i - 128, -128, -128], i);
        pages.set('size', 256, i);
        pages.set('centre', [128, 128, 128], i);
        pages.set('reach', 300, i);
        pages.set('spacing', 1, i);
        pages.set('count', 65, i);
        table[chunks + i * 8] = i;
        table[chunks + i * 8 + 1] = count + i;
        for (let j = 0; j < 65; j++) {
            const k = j === 64 ? (count + i) * 64 : i * 64 + j;
            const y = j === 64 ? (i % 2 ? 40 : -40) : 0;
            const z = j === 64 ? i : (j * 17 + i) % 64;
            place.set('at', 128 | ((128 + y) << 8) | (z << 16), k);
            place.set('facing', 2048 | (2048 << 12), k);
            const pixel = (side / 2 + y) * side + side / 2 + i;
            want.set(pixel, Math.max(want.get(pixel) ?? 0, side / 2 - 128 + z + 0.5));
        }
    }

    const buffers: GPUBuffer[] = [];
    const { STORAGE, UNIFORM, INDIRECT, COPY_SRC } = GPUBufferUsage;
    const own = (data: number | ArrayBuffer, usage: number = STORAGE): GPUBuffer => {
        const size = typeof data === 'number' ? data : data.byteLength;
        const b = device.createBuffer({ size, usage, mappedAtCreation: typeof data !== 'number' });
        buffers.push(b);
        if (typeof data !== 'number') { new Uint8Array(b.getMappedRange()).set(new Uint8Array(data)); b.unmap(); }
        return b;
    };
    const enable = ['subgroups'];
    const cut = await computeProgram(gpu, 'chart-cut', { enable });
    const finish = await computeProgram(gpu, 'chart-cut', { enable, entry: 'finish' });
    const splat = await computeProgram(gpu, 'chart-splat');
    try {
        const f = own(frame.bytes, UNIFORM), p = own(pages.bytes), n = own(nodes.bytes), c = own(charts.bytes, UNIFORM);
        const batches = own(count * 8), work = own(structLayout(shaderText('chart-cut'), 'ChartWork').size, STORAGE | INDIRECT);
        const heights = own(side * side * 4, STORAGE | COPY_SRC);
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(cut);
        pass.setBindGroup(0, bind(gpu, cut, f, p, n, null, c, batches, work));
        pass.dispatchWorkgroups(Math.ceil(count / 64));
        pass.setPipeline(finish);
        pass.setBindGroup(0, bind(gpu, finish, null, null, null, null, null, batches, work));
        pass.dispatchWorkgroups(1);
        pass.setPipeline(splat);
        pass.setBindGroup(0, bind(gpu, splat, f, p, own(table.buffer), batches, work, own(place.bytes), own(4), c, heights, own(8), ...sandBindings(gpu, 10)));
        pass.dispatchWorkgroupsIndirect(work, 0);
        pass.end();
        device.queue.submit([encoder.finish()]);
        const got = new Uint32Array(await read(heights));
        const full = Number(shaderText('chart').match(/const FULL_HEIGHT\s*= ([\d.]+)/)![1]);
        let wrong = 0;
        for (let i = 0; i < got.length; i++) {
            if (got[i] === 0 && !want.has(i)) continue;
            if (got[i]! >>> 24 !== DRAWING || Math.abs((got[i]! & 0xffffff) / full * side - (want.get(i) ?? 0)) > 0.001) wrong++;
        }
        must(wrong === 0, `${wrong} wrong chart heights`);
        return `${want.size} winning heights, half outside the shared square`;
    } finally {
        for (const b of buffers) b.destroy();
    }
}
