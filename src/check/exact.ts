/**
 * WHY: the ground has no exact form to compare with, so it is drawn once more by rays through the fields its splats were made from, and the two pictures
 * must agree. The same fields, made again, say how far any place lies from the ground as drawn.
 */
import type { Camera, Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { constant } from '../gpu/layout.ts';
import { bind, computeProgram, shaderText } from '../gpu/programs.ts';
import { FIELD_BYTES, gatherAsks, MADE_BYTES, type Ground } from '../world/ground.ts';
import { refineElsewhere, wholeNodes } from './again.ts';
import { LIST_BYTES } from './figures.ts';
import { idle, must, pause, read } from './tools.ts';

export interface Seen { readonly light: Float32Array; readonly width: number; readonly height: number }

export async function picture(gpu: Gpu, texture: GPUTexture): Promise<Seen> {
    const { width, height } = texture;
    const row = Math.ceil(width * 8 / 256) * 256;
    const back = gpu.device.createBuffer({ size: row * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const encoder = gpu.device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer: back, bytesPerRow: row }, [width, height]);
    gpu.device.queue.submit([encoder.finish()]);
    await back.mapAsync(GPUMapMode.READ);
    const half = new Float16Array(back.getMappedRange());
    const light = new Float32Array(width * height * 4);
    for (let y = 0; y < height; y++) light.set(half.subarray(y * row / 2, y * row / 2 + width * 4), y * width * 4);
    back.destroy();
    return { light, width, height };
}

/** How much of its pixel what is seen there leaves free, 0 for all that is wider than one: as it is told to filter.wgsl in `offsets`. */
export async function leftFree(gpu: Gpu, offsets: GPUTexture): Promise<Float32Array> {
    const { device } = gpu, { width, height } = offsets, out = device.createBuffer({ size: 4 * width * height, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const module = device.createShaderModule({
        label: 'left free', code: `@group(0) @binding(0) var told : texture_2d<u32>; @group(0) @binding(1) var<storage, read_write> out : array<f32>;
            @compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id : vec3u) {
                let size = textureDimensions(told);
                if (all(id.xy < size)) { out[id.y * size.x + id.x] = unpack4x8snorm(textureLoad(told, id.xy, 0).y).w; }
            }`,
    });
    const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } }), encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bind(gpu, pipeline, offsets.createView(), out));
    pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8));
    pass.end();
    device.queue.submit([encoder.finish()]);
    const all = new Float32Array(await read(gpu, out));
    out.destroy();
    return all;
}

/** Draws until every brick this view asks for is there and has finished sliding in. */
export async function settle(gpu: Gpu, renderer: Renderer, ground: Ground, camera: Camera): Promise<void> {
    const { moving } = renderer;
    renderer.moving = false;          // the eye stands still here
    let quiet = 0;
    let made = -1;
    for (let i = 0; i < 900 && quiet < 24; i++) {
        renderer.frame(camera.view(), null);
        await idle(gpu);
        quiet = ground.stats.waiting === 0 && ground.stats.made === made && renderer.drawn.late === 0 ? quiet + 1 : 0;
        made = ground.stats.made;
    }
    must(quiet >= 24, `the ground never settled: ${ground.stats.waiting} families waiting, ${renderer.drawn.late} bricks late`);
    await pause(200);           // the slowest slide of a late brick
    renderer.frame(camera.view(), null);
    await idle(gpu);
    renderer.moving = moving;
}

const bright = (s: Seen, o: number): number => {
    const l = s.light[o * 4]! * 0.2126 + s.light[o * 4 + 1]! * 0.7152 + s.light[o * 4 + 2]! * 0.0722;
    return 255 * Math.pow(l / (1 + l), 1 / 2.2);
};

interface Rays {
    collect: GPUComputePipeline; order: GPUComputePipeline; gather: GPUComputePipeline; refine: GPUComputePipeline; rays: GPUComputePipeline; missed: GPUComputePipeline;
    points: GPUComputePipeline; hanging: GPUComputePipeline; lifted: GPUComputePipeline;
    found: GPUBuffer; orders: GPUBuffer; fresh: GPUBuffer; lists: GPUBuffer; made: GPUBuffer; whose: GPUBuffer;
}
let byRay: Rays | null = null;
/** Of the last exact picture: bricks without splats, those of them that a surface crosses after all, by how many cells, and lists of stones that ran over. */
export let missed = { empty: 0, cut: 0, deepest: 0, lost: 0 };
/** Of the last exact picture: stones with a shape of their own, wholly in a brick on screen; those that hang in the air, and the widest gap, cells. */
export let hung = { stones: 0, hanging: 0, widest: 0, beyond: 0 };
/** Lifts every stone off the ground before they are counted: the count must see them hang. */
let lifted = false;
export const liftStones = (on: boolean): void => { lifted = on; };
const PART = constant(shaderText('check-collect'), 'PART');
const MOST_ON_SCREEN = PART * 2;            // broken rock with holes in it has up to 120,000 on a wide screen

async function openRays(gpu: Gpu): Promise<Rays> {
    const own = (label: string, size: number, usage = 0): GPUBuffer => gpu.device.createBuffer({ label, size, usage: GPUBufferUsage.STORAGE | usage });
    const { maxBufferSize, maxStorageBufferBindingSize } = gpu.device.limits;
    const bytes = FIELD_BYTES;
    const capacity = Math.min(MOST_ON_SCREEN, Math.floor(Math.min(maxBufferSize, maxStorageBufferBindingSize) / bytes));
    const [collect, order, gather, refine, rays, missed, points, hanging, lifted] = await Promise.all([
        computeProgram(gpu, 'check-collect'), computeProgram(gpu, 'check-collect', { entry: 'order' }),
        computeProgram(gpu, 'gather', { constants: { SPLIT: 0 } }), refineElsewhere(gpu), computeProgram(gpu, 'check-exact'),
        computeProgram(gpu, 'check-missed'), computeProgram(gpu, 'check-exact', { entry: 'points' }),
        computeProgram(gpu, 'check-missed', { entry: 'hanging' }),
        computeProgram(gpu, 'check-missed', { entry: 'hanging', constants: { LIFT: 1 } }),
    ]);
    return {
        collect, order, gather, refine, rays, missed, points, hanging, lifted,
        found: own('check found', 32, GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC),
        orders: own('check orders', 48, GPUBufferUsage.INDIRECT), fresh: own('check fields', capacity * bytes), lists: own('check lists', capacity * LIST_BYTES),
        made: own('nobody reads this', MADE_BYTES), whose: gatherAsks(gpu, 'one'),
    };
}

interface Remade { slots: GPUBuffer; nodes: GPUBuffer; destroy(): void }

/**
 * The finest bricks keep no field. This makes the field of every brick in view again, by the passes that made its
 * splats, and says for each node where its field went (from 1; 0 for none). They are made from their parents', and most of
 * those were let go too: `nodes` has every one of them.
 */
export async function remake(gpu: Gpu, renderer: Renderer, ground: Ground): Promise<Remade> {
    const r = byRay ??= await openRays(gpu);
    const { device } = gpu;
    const { field, stock } = ground.ground!;
    const nodes = await wholeNodes(gpu, ground);
    const slots = device.createBuffer({ label: 'check slots', size: ground.pageCount * 4, usage: GPUBufferUsage.STORAGE });
    const encoder = device.createCommandEncoder();
    encoder.clearBuffer(r.found);
    const make = encoder.beginComputePass();
    const run = (program: GPUComputePipeline, group: GPUBindGroup, size: number | null, offset = 0): void => {
        make.setPipeline(program);
        make.setBindGroup(0, group);
        if (size === null) make.dispatchWorkgroupsIndirect(r.orders, offset); else make.dispatchWorkgroups(size);
    };
    run(r.collect, bind(gpu, r.collect, renderer.uniform, nodes, r.lists, r.found, slots, null, ground.pages, field), Math.ceil(ground.pageCount / 64));
    run(r.order, bind(gpu, r.order, null, null, r.lists, r.found, null, r.orders), 1);
    // Each part sees its own lists from 0, each with its job; the fields go where each job's own number says.
    const tally = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const hanging = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    for (let part = 0; part * PART * LIST_BYTES < r.lists.size; part++) {
        const lists = { buffer: r.lists, offset: part * PART * LIST_BYTES };
        run(r.gather, bind(gpu, r.gather, lists, nodes, field, renderer.uniform, stock, ground.rockFigures, r.whose, null,null,null,null,null, ...ground.wood), null, part * 24);
        run(r.refine, bind(gpu, r.refine, lists, field, null, r.made, r.fresh, null, ground.rockFigures, null, null,null,null,null, ...ground.wood, ...ground.timber.slice(1, 2)), null, part * 24 + 12);
        run(r.missed, bind(gpu, r.missed, lists, ground.pages, r.fresh, null, tally), null, part * 24);
        const count_ = lifted ? r.lifted : r.hanging;
        run(count_, bind(gpu, count_, lists, null, r.fresh, null, null, null, hanging), null, part * 24);
    }
    make.end();
    device.queue.submit([encoder.finish()]);
    const [empty, cut, deepest, lost] = new Uint32Array(await read(gpu, tally));
    tally.destroy();
    missed = { empty: empty!, cut: cut!, deepest: deepest! / 1000, lost: lost! };
    const [stones, hangs, widest, beyond] = new Uint32Array(await read(gpu, hanging));
    hanging.destroy();
    hung = { stones: stones!, hanging: hangs!, widest: widest! / 1000, beyond: beyond! };
    const [found] = new Uint32Array(await read(gpu, r.found)).subarray(4);
    must(found! <= r.lists.size / LIST_BYTES, `${found} bricks on screen are too many for the exact picture`);
    return { slots, nodes, destroy() { slots.destroy(); nodes.destroy(); } };
}

/** How far each place (as seen from the eye) lies from the ground as drawn, in the frame just drawn; below zero inside it. */
export async function truthAt(gpu: Gpu, renderer: Renderer, ground: Ground, places: Vec3[]): Promise<{ metres: number; known: boolean; level: number }[]> {
    const remade = await remake(gpu, renderer, ground);
    const r = byRay!;
    const { slots, nodes } = remade;
    const { field } = ground.ground!;
    const out = gpu.device.createBuffer({ size: places.length * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    gpu.device.queue.writeBuffer(out, 0, new Float32Array(places.flatMap((p) => [...p, 0])));
    const encoder = gpu.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(r.points);
    pass.setBindGroup(0, bind(gpu, r.points, renderer.uniform, nodes, field, null, slots, r.fresh, r.lists, null, out));
    pass.dispatchWorkgroups(Math.ceil(places.length / 64));
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);
    const all = new Float32Array(await read(gpu, out));
    out.destroy();
    remade.destroy();
    return places.map((_, i) => ({ metres: all[i * 4]!, known: all[i * 4 + 1]! > 0, level: all[i * 4 + 2]! }));
}

/** The same moment by rays. It uses the frame's own record, so camera, light and bricks are those just drawn. */
async function byRays(gpu: Gpu, renderer: Renderer, ground: Ground): Promise<Seen> {
    const remade = await remake(gpu, renderer, ground);
    const r = byRay!;
    const { device } = gpu;
    const { width, height } = renderer;
    const { slots, nodes } = remade;
    const { field } = ground.ground!;
    const target = device.createTexture({ size: [width, height], format: 'rgba16float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC });
    // In strips: one long pass would hold up the whole computer.
    const top = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const group = bind(gpu, r.rays, renderer.uniform, nodes, field, target.createView(), slots, r.fresh, r.lists, top, null, ground.rockFigures, null,null, ...ground.wood);
    const rows = Math.ceil(height / 8), strip = Math.max(1, Math.floor(100_000 / (width * 8)));
    for (let y = 0; y < rows; y += strip) {
        device.queue.writeBuffer(top, 0, new Uint32Array([y * 8, 0, 0, 0]));
        const part = device.createCommandEncoder();
        const pass = part.beginComputePass();
        pass.setPipeline(r.rays);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil(width / 8), Math.min(strip, rows - y));
        pass.end();
        device.queue.submit([part.finish()]);
        await device.queue.onSubmittedWorkDone();
    }
    const seen = await picture(gpu, target);
    target.destroy();
    remade.destroy();
    top.destroy();
    return seen;
}

/** Of checks that fail: the splats, the exact picture, and where they differ, side by side. The script saves them. */
export const pictures: { name: string; url: string }[] = [];
export function keepPicture(name: string, drawn: Seen, exact: Seen, marks: Uint8Array): void {
    const { width, height } = drawn;
    const canvas = document.createElement('canvas');
    canvas.width = width * 3;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    const colours = [[0, 0, 0], [255, 0, 0], [255, 255, 0], [0, 160, 255]];
    [drawn, exact].forEach((s, i) => {
        const image = context.createImageData(width, height);
        const marked = context.createImageData(width, height);
        for (let o = 0; o < width * height; o++) {
            for (let k = 0; k < 3; k++) {
                const v = s.light[o * 4 + k]!;
                image.data[o * 4 + k] = 255 * Math.pow(v / (1 + v), 1 / 2.2);
                marked.data[o * 4 + k] = marks[o] ? colours[marks[o]!]![k]! : image.data[o * 4 + k]! / 3;
            }
            image.data[o * 4 + 3] = marked.data[o * 4 + 3] = 255;
        }
        context.putImageData(image, i * width, 0);
        if (i === 1) context.putImageData(marked, 2 * width, 0);
    });
    pictures.push({ name, url: canvas.toDataURL('image/png') });
}

export interface Match { solid: number; holes: number; through: number; spilled: number; wrongDepth: number; colour: number; sharp: number; text: string; keep(name: string): void }

/** Splats against rays through the same bricks. Holes: ground in truth, but sky (through) or something far behind it in the picture. */
export async function compare(gpu: Gpu, renderer: Renderer, ground: Ground, camera: Camera): Promise<Match> {
    renderer.frame(camera.view(), null);
    const drawn = await picture(gpu, renderer.smoothed!);
    const exact = await byRays(gpu, renderer, ground);
    const { width, height } = drawn;
    const near = (s: Seen, o: number): number => s.light[o * 4 + 3]!;
    const marks = new Uint8Array(width * height);     // red: hole. yellow: over the sky. blue: too near
    let solid = 0, holes = 0, through = 0, spilled = 0, off = 0, difference = 0, edgesDrawn = 0, edgesExact = 0;
    for (let y = 2; y < height - 2; y++) {
        for (let x = 2; x < width - 2; x++) {
            const o = y * width + x;
            const t = near(exact, o);
            let least = Infinity, most = 0;
            for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) {
                const n = near(exact, o + v * width + u);
                least = Math.min(least, n);
                most = Math.max(most, n);
            }
            const d = near(drawn, o);
            if (most === 0) { if (d > 0) { spilled++; marks[o] = 2; } continue; }
            if (least === 0) continue;                      // the rim of a hill, where a pixel may go either way
            solid++;
            if (d < least * 0.94) { holes++; marks[o] = 1; if (d === 0) through++; continue; }
            if (d > most * 1.06) { off++; marks[o] = 3; }
            if (most / least > 1.1) continue;
            difference += Math.abs(bright(drawn, o) - bright(exact, o));
            edgesDrawn += Math.abs(bright(drawn, o + 1) - bright(drawn, o - 1)) + Math.abs(bright(drawn, o + width) - bright(drawn, o - width));
            edgesExact += Math.abs(bright(exact, o + 1) - bright(exact, o - 1)) + Math.abs(bright(exact, o + width) - bright(exact, o - width));
            void t;
        }
    }
    const colour = difference / Math.max(1, solid);
    const sharp = edgesDrawn / Math.max(1, edgesExact);
    return {
        keep: (name) => keepPicture(name, drawn, exact, marks),
        solid, holes, through, spilled, wrongDepth: off, colour, sharp,
        text: `${holes} holes in ${solid.toLocaleString('en-GB')} ground pixels, ${spilled} spilled into the sky, ${off} too near, `
            + `brightness off by ${colour.toFixed(1)} of 255, ${(100 * sharp).toFixed(0)} % as sharp as the exact picture`,
    };
}
