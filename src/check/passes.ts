/**
 * WHY: single passes and single rules, each against an answer worked out another way, with no scene and no picture: records that reach the shader,
 * halves that round, the ball that is as round on every card, a brick against its parent, two 32-bit words against one of 64, places, and the governor.
 */
import type { Vec3 } from '../camera.ts';
import { slowCardHint, type Gpu } from '../gpu/device.ts';
import { Governor } from '../gpu/governor.ts';
import { Records, constant, structLayout } from '../gpu/layout.ts';
import { COMMON, bind, computeProgram, shaderText } from '../gpu/programs.ts';
import { times, unit } from '../vectors.ts';
import { FIELD_BYTES, MADE_BYTES, plant, RADIUS } from '../world/ground.ts';
import { ROCKS, ROCK_RULE, rockFigures } from '../world/rocks.ts';
import { worldTree } from '../world/tree-site.ts';
import { refineElsewhere } from './again.ts';
import { LIST_BYTES, NUMBER } from './figures.ts';
import { dice, must, read } from './tools.ts';

/** These two fixtures use the real refinement layout, without allocating the planet store. */
async function materials(gpu: Gpu) {
    const wood = worldTree ? await plant(gpu, ROCKS) : null;
    const bytes = rockFigures(ROCK_RULE, ROCKS), buffer = gpu.device.createBuffer({ size: bytes.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    gpu.device.queue.writeBuffer(buffer, 0, bytes);
    return {
        bindings: [buffer, null, null, null, null, null, ...(wood?.bindings ?? []), ...(wood?.timber.slice(1, 2) ?? [])],
        destroy() { buffer.destroy(); wood?.destroy(); },
    };
}

/** Every field of a struct, written by the host, must reach the shader in its own place. */
export async function recordArrives(gpu: Gpu, name: string): Promise<string> {
    const layout = structLayout(COMMON, name);
    const record = new Records(layout);
    const expected: number[] = [];
    const reads: string[] = [];
    let slot = 0;
    for (const [field, f] of Object.entries(layout.fields)) {
        const values = Array.from({ length: f.words }, () => 3 + expected.push(0));
        values.forEach((v, i) => {
            expected[slot + i] = v;
            // More than four numbers are a row of fours.
            const part = f.words === 1 ? `R.${field}` : f.words <= 4 ? `R.${field}[${i}]` : `R.${field}[${i >> 2}][${i & 3}]`;
            reads.push(`out[${slot + i}] = ${f.whole ? `f32(${part})` : part};`);
        });
        record.set(field, f.words === 1 ? values[0]! : values);
        slot += f.words;
    }
    const { device } = gpu;
    const source = device.createBuffer({ size: layout.size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(source, 0, record.bytes);
    const out = device.createBuffer({ size: slot * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const module = device.createShaderModule({
        code: `${COMMON}\n@group(0) @binding(0) var<storage, read> R : ${name};\n@group(0) @binding(1) var<storage, read_write> out : array<f32>;\n`
            + `@compute @workgroup_size(1) fn main() { ${reads.join(' ')} }`,
    });
    const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: source } }, { binding: 1, resource: { buffer: out } }],
    }));
    pass.dispatchWorkgroups(1);
    pass.end();
    device.queue.submit([encoder.finish()]);
    const got = new Float32Array(await read(gpu, out));
    const wrong = expected.findIndex((v, i) => got[i] !== v);
    must(wrong < 0, `number ${wrong} of ${name} arrived as ${got[wrong]}, not ${expected[wrong]}`);
    return `${Object.keys(layout.fields).length} fields, ${layout.size} bytes`;
}

/**
 * The fields are halves, two to a word, on every card, rounded by `nearest_half` (field.wgsl) before they are packed. They
 * must round as a cast to f16 does, to the nearest and ties to even, or the world is not the one made with f16: it was not,
 * with the card's own packing alone. Against Math.f16round, for every half up to the largest weight, the points halfway
 * between two and the floats just either side of those.
 */
export async function halvesRound(gpu: Gpu): Promise<string> {
    const own = (Math as unknown as { f16round?: (x: number) => number }).f16round;
    must(typeof own === 'function', 'this browser has no Math.f16round to check against');
    const f16round = own!;
    const half = (bits: number): number => {
        const e = (bits >> 10) & 31, f = bits & 1023;
        return e === 0 ? f * 2 ** -24 : (1 + f / 1024) * 2 ** (e - 15);
    };
    const asked: number[] = [];
    for (let bits = 0; half(bits + 1) <= 64; bits++) {
        const a = half(bits), b = half(bits + 1), mid = (a + b) / 2;
        for (const v of [a, mid, Math.fround(mid * (1 - 2 ** -20)), Math.fround(mid * (1 + 2 ** -20))]) asked.push(v, -v);
    }
    const count_ = asked.length;
    const values = new Float32Array(asked);
    const { device } = gpu;
    const input = device.createBuffer({ size: values.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(input, 0, values);
    const out = device.createBuffer({ size: values.byteLength * 2, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const module = device.createShaderModule({
        code: `${COMMON}\n${shaderText('field')}\n@group(0) @binding(0) var<storage, read> asked : array<f32>;\n`
            + '@group(0) @binding(1) var<storage, read_write> got : array<vec2f>;\n'
            + '@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) id: vec3u) {\n'
            + '    if (id.x >= arrayLength(&asked)) { return; }\n'
            + '    let v = asked[id.x];\n'
            + '    got[id.x] = vec2f(unpack2x16float(pack2x16float(vec2f(nearest_half(v), 0.0))).x, unpack2x16float(pack2x16float(vec2f(v, 0.0))).x);\n'
            + '}',
    });
    const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: input } }, { binding: 1, resource: { buffer: out } }],
    }));
    pass.dispatchWorkgroups(Math.ceil(count_ / 256));
    pass.end();
    device.queue.submit([encoder.finish()]);
    const got = new Float32Array(await read(gpu, out));
    input.destroy();
    out.destroy();
    let wrong = -1, alone = 0;
    for (let i = 0; i < count_; i++) {
        const want = f16round(values[i]!);
        if (got[2 * i] !== want && wrong < 0) wrong = i;
        if (got[2 * i + 1] !== want) alone++;
    }
    must(wrong < 0, `${values[wrong]} was kept as ${got[2 * wrong]}, not ${f16round(values[wrong]!)}`);
    return `${count_} values round as f16 does; the card's packing alone rounds ${alone} of them otherwise`;
}

/**
 * The coarsest bricks hold the round world, in cells of 262 km. A weight rounded the other way there moves the ground by metres, and
 * every place the checks know is then another. So each weight near the surface must be the half nearest to the truth, on any card.
 */
export async function worldIsRound(gpu: Gpu): Promise<string> {
    const { device } = gpu;
    const f16round = (Math as unknown as { f16round: (x: number) => number }).f16round;
    const side = 19, halves = FIELD_BYTES / 2, roots = 64, cell = 262144;
    const { STORAGE, COPY_DST, COPY_SRC } = GPUBufferUsage;
    const own = (size: number): GPUBuffer => device.createBuffer({ size, usage: STORAGE | COPY_DST | COPY_SRC });
    const field = own(FIELD_BYTES), fresh = own(roots * FIELD_BYTES), lists = own(roots * LIST_BYTES), made = own(MADE_BYTES);
    const job = new Records(structLayout(shaderText('forest'), 'Job'));
    const place = (k: number): Vec3 => [(k & 3) - 2, (k >> 2 & 3) - 2, (k >> 4) - 2];
    for (let k = 0; k < roots; k++) {
        job.set('target_', k);
        job.set('source', 0xffffffff);
        job.set('at', place(k));
        device.queue.writeBuffer(lists, k * LIST_BYTES, job.bytes);
    }
    const program = await refineElsewhere(gpu), surface = await materials(gpu);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(program);
    pass.setBindGroup(0, bind(gpu, program, lists, field, null, made, fresh, null, ...surface.bindings));
    pass.dispatchWorkgroups(roots);
    pass.end();
    device.queue.submit([encoder.finish()]);
    const got = new Float16Array(await read(gpu, fresh));
    for (const buffer of [field, fresh, lists, made]) buffer.destroy();
    surface.destroy();
    let asked = 0, wrong = 0, worst = 0;
    for (let k = 0; k < roots; k++) {
        for (let i = 0; i < side ** 3; i++) {
            const [x, y, z] = [i % side, Math.floor(i / side) % side, Math.floor(i / side ** 2)].map((u, axis) => place(k)[axis]! * 16 + u - 1) as Vec3;
            const around = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].reduce((sum, [a, b, c]) => sum + Math.hypot(x + a!, y + b!, z + c!), 0);
            const want = f16round(2 * Math.hypot(x, y, z) - around / 6 - RADIUS / cell);
            if (Math.abs(want) >= 4) continue;
            asked++;
            const off = Math.abs(got[k * halves + i]! - want);
            if (off > 0) wrong++;
            worst = Math.max(worst, off * cell);
        }
    }
    must(asked > 50_000, `only ${asked} weights near the surface, the check proves nothing`);
    must(wrong === 0, `${wrong} of ${asked.toLocaleString('en-GB')} weights near the surface are rounded wrong, by up to ${worst.toFixed(0)} m`);
    return `${asked.toLocaleString('en-GB')} weights near the surface, each the nearest there is`;
}

/**
 * Far from the surface a brick gets no detail, so there refine.wgsl must give back its parent's surface and nothing else: a sum over
 * 3 x 3 x 3 of the parent's weights, worked out here the plain way. For weights kept as halves these sums need no rounding before
 * the last, so they must be the same to the bit, in whatever order the pass adds them up. By both queue paths.
 */
export async function refinesExactly(gpu: Gpu): Promise<string> {
    const { device } = gpu;
    const f16round = (Math as unknown as { f16round: (x: number) => number }).f16round;
    const side = 19, words = FIELD_BYTES / 4, parents = 4, kids = parents * 8;
    const half = (bits: number): number => (bits & 1023 | 1024) * 2 ** ((bits >> 10 & 31) - 25) * (bits >> 15 ? -1 : 1);
    const roll = dice(19);
    const halves = new Uint16Array(parents * words * 2);
    // From 4.25 to 29 or 60 cells away, in the air for two of them, in the ground for the others.
    for (let i = 0; i < halves.length; i++) {
        const parent = Math.floor(i / (words * 2)), most = parent & 1 ? 0x4f40 : 0x5380;
        halves[i] = 0x4440 + Math.floor(roll() * (most - 0x4440)) | (parent & 2 ? 0x8000 : 0);
    }
    const { STORAGE, COPY_DST, COPY_SRC } = GPUBufferUsage;
    const own = (size: number): GPUBuffer => device.createBuffer({ size, usage: STORAGE | COPY_DST | COPY_SRC });
    const field = own(halves.byteLength), fresh = own(2 * kids * FIELD_BYTES), lists = own(2 * kids * LIST_BYTES), made = own(kids * MADE_BYTES);
    device.queue.writeBuffer(field, 0, halves);
    const job = new Records(structLayout(shaderText('forest'), 'Job'));
    for (let k = 0; k < 2 * kids; k++) {
        const octant = k & 7, up = 2 * Math.floor(RADIUS / 8);     // bricks of level 20 are 4 m wide
        job.set('target_', k);
        job.set('source', k % kids >> 3);
        job.set('octant', octant);
        job.set('level', 20);
        job.set('at', [octant & 1, up + (octant >> 1 & 1), octant >> 2]);
        device.queue.writeBuffer(lists, k * LIST_BYTES, job.bytes);
    }
    // Exercise the shipping queue. The first jobs make both halves together and keep land,
    // then two groups share each remaining job. The high bit selects the second half.
    const queues = shaderText('refine-queue'), [parts, two, other] = [constant(queues, 'PARTS'), constant(queues, 'TWO_GROUPS'), constant(queues, 'OTHER_HALF')] as const, head = 4 * parts;
    const jobs = new Uint32Array(head + 3 * kids * parts);
    for (let k = 0; k < kids; k++) {
        jobs[head + k] = k;
        jobs[head + kids + 2 * k] = (kids + k) | two;
        jobs[head + kids + 2 * k + 1] = (kids + k) | two | other;
    }
    const queue = own(jobs.byteLength);
    device.queue.writeBuffer(queue, 0, jobs);
    const program = await refineElsewhere(gpu, {}, 'main_queued'), surface = await materials(gpu);
    const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
    pass.setPipeline(program);
    pass.setBindGroup(0, bind(gpu, program, lists, field, null, made, fresh, queue, ...surface.bindings));
    pass.dispatchWorkgroups(3 * kids);
    pass.end();
    device.queue.submit([encoder.finish()]);
    const got = new Uint16Array(await read(gpu, fresh));
    for (const buffer of [field, fresh, lists, made, queue]) buffer.destroy();
    surface.destroy();
    // Of each weight along an axis: the first of the parent's it is made from, and their shares.
    const from = Array.from({ length: side }, (_, u) => (u - 1 >> 1) + (u - 1 & 1)), shares = [[1 / 8, 6 / 8, 1 / 8], [1 / 2, 1 / 2]];
    let wrong = 0, first = '';
    for (let k = 0; k < kids; k++) {
        const start = (k >> 3) * words * 2, half_ = [k & 1, k >> 1 & 1, k >> 2 & 1].map((v) => v * 8);
        for (let i = 0; i < side ** 3; i++) {
            const u = [i % side, Math.floor(i / side) % side, Math.floor(i / side ** 2)];
            const [ax, ay, az] = u.map((v) => shares[v - 1 & 1]!) as [number[], number[], number[]];
            const at = u.map((v, axis) => half_[axis]! + from[v]!);
            let sum = 0;
            for (let z = 0; z < az.length; z++) for (let y = 0; y < ay.length; y++) for (let x = 0; x < ax.length; x++) {
                sum += ax[x]! * ay[y]! * az[z]! * half(halves[start + at[0]! + x + side * (at[1]! + y + side * (at[2]! + z))]!);
            }
            const want = f16round(Math.max(-60, Math.min(60, 2 * sum)));
            for (const by of [0, 1]) {
                const have = half(got[(by * kids + k) * words * 2 + i]!);
                if (have !== want && wrong++ === 0) first = `${have}, not ${want}, at ${u} of octant ${k & 7}, by program ${by}`;
            }
        }
    }
    must(wrong === 0, `${wrong} weights are wrong, the first of them ${first}`);
    return `${(kids * side ** 3).toLocaleString('en-GB')} weights in all 8 octants, by both queue paths`;
}

/** On a laptop with two cards the browser may draw on the slow one: the panel says so for Intel and AMD without 64-bit atomics. */
export function slowCardIsNamed(): string {
    for (const vendor of ['intel', 'amd']) {
        const text = slowCardHint(vendor, true, false);
        must(text.includes('built-in one') && text.includes('High performance'), `${vendor} without 64-bit atomics, on Windows: "${text}"`);
        const elsewhere = slowCardHint(vendor, false, false);
        must(elsewhere.includes('built-in one') && !elsewhere.includes('Windows'), `${vendor} without 64-bit atomics, elsewhere: "${elsewhere}"`);
        must(slowCardHint(vendor, true, true) === '', `${vendor} with 64-bit atomics is called slow`);
    }
    for (const vendor of ['apple', 'nvidia', 'qualcomm', '']) must(slowCardHint(vendor, true, false) === '', `"${vendor}" is taken for a built-in card`);
    return 'Intel and AMD without 64-bit atomics, with the way to change it on Windows; not Apple, not NVIDIA';
}

/**
 * nearest32.wgsl and ties.wgsl, as they are, must leave in every pixel what a 64-bit maximum would: the nearest splat, and of
 * equally near ones the largest number. A million writers at once on few pixels, from a loop as in splat.wgsl and from
 * triangles as in wide.wgsl. Runs on every card, so a card with 64-bit atomics watches over those without.
 */
export async function nearestInTwoWords(gpu: Gpu): Promise<string> {
    const { device } = gpu;
    const { STORAGE, UNIFORM, COPY_SRC, COPY_DST } = GPUBufferUsage;
    const side = 64, pixels = side * side, groups = 4096, each = 4, loops = groups * 64 * each, squares = 256, room = 1 << 16;
    const code = `
@group(0) @binding(0) var<storage, read_write> seen : array<Pixel>;
@group(0) @binding(1) var<uniform> job : vec4u;      // seed, how many depths, how many pixels are fought over
${shaderText('nearest32')}
fn hash(x: u32) -> u32 { let v = (x ^ (x >> 16u)) * 0x45d9f3bu; let w = (v ^ (v >> 16u)) * 0x45d9f3bu; return w ^ (w >> 16u); }
// Number 0 is the nearest of all: a pixel that holds it must not look like an empty one.
fn near(id: u32) -> f32 { return bitcast<f32>(0x3f000000u + select(hash(id ^ job.x) % job.y, job.y, id == 0u)); }
@compute @workgroup_size(64) fn loops(@builtin(global_invocation_id) g: vec3u) {
    for (var k = 0u; k < ${each}u; k++) { let id = g.x * ${each}u + k; offer(hash(id + job.x) % job.z, id, near(id)); }
}
struct Square { @builtin(position) at : vec4f, @location(0) @interpolate(flat) id : u32 }
@vertex fn corner(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Square {
    let q = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0))[v];
    return Square(vec4f(q, 0.5, 1.0), ${loops}u + i);
}
@fragment fn show(in: Square, @builtin(sample_mask) covered: u32) {
    if (covered == 0u) { return; }
    let p = vec2u(in.at.xy);
    offer(p.y * ${side}u + p.x, in.id, near(in.id));
}`;
    const module = device.createShaderModule({ code });
    const [byLoop, bySquare, even] = await Promise.all([
        device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'loops' } }),
        device.createRenderPipelineAsync({
            layout: 'auto', vertex: { module, entryPoint: 'corner' },
            fragment: { module, entryPoint: 'show', targets: [{ format: 'r8unorm', writeMask: 0 }] },
        }),
        computeProgram(gpu, 'ties'),
    ]);
    const own = (size: number, usage: number): GPUBuffer => device.createBuffer({ size, usage });
    const seen = own(pixels * 8, STORAGE | COPY_SRC | COPY_DST), job = own(16, UNIFORM | COPY_DST), ties = own(4 + room * 12, STORAGE | COPY_SRC | COPY_DST);
    const target = device.createTexture({ size: [side, side], format: 'r8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const none = Array.from({ length: 7 }, () => null);
    const loopGroup = bind(gpu, byLoop, seen, job, ...none, ties), squareGroup = bind(gpu, bySquare, seen, job, ...none, ties), evenGroup = bind(gpu, even, seen, ties);

    const hash = (x: number): number => {
        const v = Math.imul(x ^ (x >>> 16), 0x45d9f3b), w = Math.imul(v ^ (v >>> 16), 0x45d9f3b);
        return (w ^ (w >>> 16)) >>> 0;
    };
    const roll = dice(64);
    let further = 0, other = 0, listed = 0;
    const cases = [...Array.from({ length: 40 }, () => [1 << 24, 1]), [1 << 24, 16], [1 << 24, pixels], [1 << 12, pixels], [1 << 12, pixels]] as [number, number][];
    for (const [depths, fought] of cases) {
        const seed = Math.floor(roll() * 2 ** 32);
        device.queue.writeBuffer(job, 0, new Uint32Array([seed, depths, fought, 0]));
        const encoder = device.createCommandEncoder();
        encoder.clearBuffer(seen);
        encoder.clearBuffer(ties);
        const loop = encoder.beginComputePass();
        loop.setPipeline(byLoop);
        loop.setBindGroup(0, loopGroup);
        loop.dispatchWorkgroups(groups);
        loop.end();
        const draw = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'discard' }] });
        draw.setPipeline(bySquare);
        draw.setBindGroup(0, squareGroup);
        draw.draw(6, squares);
        draw.end();
        const last = encoder.beginComputePass();
        last.setPipeline(even);
        last.setBindGroup(0, evenGroup);
        last.dispatchWorkgroups(room / 64);
        last.end();
        device.queue.submit([encoder.finish()]);

        const near = new Uint32Array(pixels), number = new Uint32Array(pixels);
        const offer = (pixel: number, id: number): void => {
            const key = 0x3f000000 + (id === 0 ? depths : hash(id ^ seed) % depths);
            if (key > near[pixel]! || (key === near[pixel] && id > number[pixel]!)) { near[pixel] = key; number[pixel] = id; }
        };
        for (let id = 0; id < loops; id++) offer(hash(id + seed) % fought, id);
        for (let i = 0; i < squares; i++) for (let p = 0; p < pixels; p++) offer(p, loops + i);
        const got = new Uint32Array(await read(gpu, seen));
        for (let p = 0; p < pixels; p++) {
            if (got[p * 2 + 1] !== near[p]) further++;
            else if ((got[p * 2]! & NUMBER) !== number[p]) other++;
        }
        const [count_] = new Uint32Array(await read(gpu, ties, 4));
        must(count_! <= room, `${count_} ties do not fit the check's list of ${room}`);
        listed += count_!;
    }
    for (const b of [seen, job, ties, target]) b.destroy();
    const report = `${further} pixels with the wrong depth, ${other} with the wrong splat, ${listed.toLocaleString('en-GB')} ties, in ${cases.length} rounds of ${(loops + squares * pixels).toLocaleString('en-GB')} writes`;
    must(further === 0 && other === 0 && listed > 0, report);
    return report;
}

/** Places, and heights above the sea, at the true distance from the world's middle, against sums in 64 bits. */
export async function placesHold(gpu: Gpu): Promise<string> {
    const roll = dice(5), count_ = 40000, step = 1 / 256;
    const layout = structLayout(shaderText('check-places'), 'Case');
    const cases = new Records(layout, count_);
    const truth: { rel: number[]; high: number; away: number; rest: number }[] = [];
    for (let i = 0; i < count_; i++) {
        const up = unit([roll() - 0.5, roll() - 0.5, roll() - 0.5]);
        const eye = times(up, RADIUS + 0.3 * 10 ** (roll() * 5.5));
        const away = 0.1 * 10 ** (roll() * 8);
        const way = times(unit([roll() - 0.5, roll() - 0.5, roll() - 0.5]), away);
        const eyeAt = eye.map((v) => Math.floor(v / step)), at = eye.map((v, k) => Math.floor((v + way[k]!) / step));
        if (at.some((v) => Math.abs(v) > 2 ** 31 - 2)) { at.splice(0, 3, ...eyeAt); }
        const eyeRest = eye.map((v, k) => Math.fround(v - eyeAt[k]! * step)), rest = [0, 1, 2].map(() => Math.fround(roll() * (i % 4 === 0 ? 2 * 10 ** (roll() * 6) : 3)));
        cases.set('eye_at', eyeAt, i);
        cases.set('at', at, i);
        cases.set('rest', rest, i);
        (['eye_x', 'eye_y', 'eye_z'] as const).forEach((name, k) => cases.set(name, eyeRest[k]!, i));
        const p = at.map((v, k) => v * step + rest[k]!);
        const rel = p.map((v, k) => v - eyeAt[k]! * step - eyeRest[k]!);
        truth.push({ rel, high: Math.hypot(...p) - RADIUS, away: Math.hypot(...rel), rest: Math.hypot(...rest) });
    }
    const program = await computeProgram(gpu, 'check-places');
    const source = gpu.device.createBuffer({ size: cases.bytes.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    gpu.device.queue.writeBuffer(source, 0, cases.bytes);
    const answers = gpu.device.createBuffer({ size: count_ * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const encoder = gpu.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(program);
    pass.setBindGroup(0, bind(gpu, program, source, answers));
    pass.dispatchWorkgroups(Math.ceil(count_ / 64));
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);
    const got = new Float32Array(await read(gpu, answers));
    // How far off a thing looks, in pixels of a 1440-line picture.
    const pixels = truth.map((t, i) => Math.hypot(...t.rel.map((v, k) => v - got[i * 4 + k]!)) / t.away * 1247);
    // In a brick of hundreds of kilometres a splat's own place is good to a tenth of a metre, and so is its height.
    const heights = truth.flatMap((t, i) => (Math.abs(t.high) < 20000 ? [{ off: Math.abs(t.high - got[i * 4 + 3]!), rest: t.rest }] : []));
    const worst = Math.max(...pixels), tall = Math.max(...heights.filter((h) => h.rest < 10).map((h) => h.off));
    const wide = heights.filter((h) => h.rest > 1e5);
    const tallWide = Math.max(...wide.map((h) => h.off));
    // The same the plain way: 32-bit metres from the middle.
    const plain = Math.max(...truth.slice(0, 2000).map((t) => (t.away < 10 ? 0.5 / t.away * 1247 : 0)));
    const report = `at most ${worst.toFixed(4)} pixels off in ${count_.toLocaleString('en-GB')} places (in plain 32-bit metres it would be ${plain.toFixed(0)}), heights at most ${(tall * 1000).toFixed(1)} mm off, and ${tallWide.toFixed(2)} m in bricks of hundreds of kilometres`;
    must(heights.length > 10000 && wide.length > 50 && worst < 0.01 && tall < 0.005 && tallWide < 1, report);
    return report;
}

/** The governor on cards of every kind, simulated: what a frame takes, and whether ground still arrives. */
export async function governorHolds(): Promise<string> {
    const cards: [string, number, number, number][] = [      // name, ms to draw, ms to make 100 families, ms between pictures
        ['RTX 3080', 6, 0.55, 6.9], ['fast', 3, 1.2, 8.3], ['half as fast', 6, 2.4, 8.3], ['slow, 60 Hz', 9, 4, 16.7], ['fast but shared', 9, 3.5, 8.3], ['4K, 120 Hz', 15, 1.4, 8.3], ['too slow', 22, 6, 16.7],
    ];
    const said: string[] = [];
    for (const [name, draw, make, beat] of cards) {
        const g = new Governor(384);
        // `late`: a share of the bricks on screen still too coarse. The news is a few frames old, and the making pass is
        // timed as a running mean, as the timer does it.
        const run = (frames: number, late: number, noise: () => number): { ms: number[]; making: number[] } => {
            const ms: number[] = [], making: number[] = [];
            let mean = 0;
            for (let i = 0; i < frames; i++) {
                g.tick(beat);
                const m = make * g.families / 100;
                mean += (m - mean) * 0.06;
                ms.push(draw * noise() + m);
                making.push(m);
                if (ms.length > 4) g.hear(ms[ms.length - 4]!, 384, true, late, mean);
            }
            return { ms, making };
        };
        const calm = (): number => 1;
        // Ground on screen is too coarse: making gets its share even where the frame is over the beat already.
        const seen = run(600, 0.05, calm);
        const making = seen.making.slice(-300).reduce((a, b) => a + b, 0) / 300;
        // Only ground out of view: it fits what time is left, and the ground still arrives.
        const out = run(1500, 0, calm);
        const settled = out.ms.slice(-300).reduce((a, b) => a + b, 0) / 300;
        const families = out.making.slice(300).reduce((a, b) => a + b, 0) / 1200 / make * 100;
        const longest = Math.max(15, draw + make * 32 / 100 + 0.5);
        const over = out.ms.slice(300).filter((m) => m > longest).length;
        said.push(`${name}: making ${making.toFixed(1)} ms while ground on screen is late; ${settled.toFixed(1)} ms and ${Math.round(families)} families with only ground out of view`);
        // On a fast card all a frame may make takes less than that.
        must(making >= Math.min(2.4, make * 384 / 100 * 0.95), `${said.join('; ')}: ground on screen waits`);
        must(over < 12, `${said.join('; ')}: ${over} of 1200 frames took more than ${longest.toFixed(1)} ms`);
        must(families >= 31, `${said.join('; ')}: too little ground is made`);
        // A card shared with something that comes and goes: the making follows, and never stops.
        const roll = dice(9);
        const shared = run(2000, 0, () => 1 + 0.8 * roll() * 0.5);
        must(shared.making.every((m) => m >= make * 31 / 100), `${said.join('; ')}: making stopped on a shared card`);
        // Somebody waits for a cut: ground that was dug costs up to three times as much as the governor knows. No picture takes much longer for it than a sixtieth of a second, or than drawing it does, and all is as before after it.
        const before = g.families, long = Math.max(1000 / 60, draw + 6, beat) + 1, ms: number[] = [];
        let most = 0;
        for (let i = 0; i < 90; i++) {
            g.rushing = i < 80;
            g.tick(beat);
            const some = g.now(384 * 3), m = (i < 80 ? 3 : 1) * make * some / 100;
            ms.push(draw + m);
            most = Math.max(most, some);
            if (i >= 4) g.hear(ms[i - 4]!, 384, true, 0, 0);
        }
        must(most >= before && ms.slice(20, 80).filter((m) => m > long * 1.25).length === 0, `${said.join('; ')}: ${most.toFixed(0)} families for a cut, in pictures of up to ${Math.max(...ms.slice(20, 80)).toFixed(1)} ms`);
        must(g.families < 1.5 * before + 32, `${said.join('; ')}: after a cut it makes ${g.families.toFixed(0)} families, and ${before.toFixed(0)} before`);
    }
    return said.join('; ');
}
