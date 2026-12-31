/**
 * WHY: a stroke whose far end is wider than its near one reaches bricks that a look at the nearest point of its axis does not tell of. One was never told, and a triangle of sky stood in the wall of a hole deep in the rock.
 * Whoever drags the spade while flying up makes such a stroke. First the answers alone, thousands of them against the long way round (check-strokes.wgsl), and then the picture: from the wide end of a hole every ray has
 * to end where its wall is, whether it was dug before one's eyes or was there from the start.
 */
import { dot, minus, plus, unit } from '../vectors.ts';
import { bind, computeProgram } from '../gpu/programs.ts';
import { SHAPE_BYTES, packed, type Edit } from '../world/shapes.ts';
import { RADIUS } from '../world/ground.ts';
import type { Vec3 } from '../camera.ts';
import { picture } from './exact.ts';
import type { Tools } from './light.ts';
import { count, dice, must, pause, read } from './tools.ts';

const STROKES = 8192;
/** Metres under the sea, where no face of the land is near. */
const DEEP = 1e5;
/** Of a hole's radius: so far its wall may stand forward or back, for the rock it is cut from has blocks and beds of its own. A gap leads metres further, or nowhere. */
const WALL = 0.2;
const EACH = 4;         // pixels between two rays

/** How far a place lies out of a stroke, metres. */
function outOf({ at, to = [0, 0, 0], radius, end = radius }: Edit, p: Vec3): number {
    const off = minus(p, at), t = Math.min(1, Math.max(0, dot(off, to) / Math.max(dot(to, to), 1e-9)));
    return Math.hypot(...plus(off, -t, to)) - radius - t * (end - radius);
}

export async function strokeChecks({ gpu, ground, renderer, camera, check, settle, idle }: Tools): Promise<void> {
    const { edits } = ground;
    await check('Every brick that a stroke reaches is told of it, wherever the stroke is wide', async () => {
        const next = dice(17), way = (): Vec3 => unit([next() - 0.5, next() - 0.5, next() - 0.5]), { STORAGE, COPY_SRC, COPY_DST } = GPUBufferUsage;
        const some: Edit[] = Array.from({ length: STROKES }, (_, k) => {
            const radius = 0.3 * 1e6 ** next(), end = k % 4 === 0 ? radius : Math.max(0.15, radius * (0.15 + 1.6 * next())), long = 5 * Math.max(radius, end) * next();
            return { at: plus([0, 0, 0], RADIUS * (0.2 + 0.8 * next()), way()), to: plus([0, 0, 0], long, way()), radius, end, rough: k % 3 === 0 ? 0.3 * next() : 0, seed: k };
        });
        const bytes = packed(some), strokes = gpu.device.createBuffer({ size: bytes.byteLength, usage: STORAGE | COPY_DST }), tally = gpu.device.createBuffer({ size: 32, usage: STORAGE | COPY_SRC });
        gpu.device.queue.writeBuffer(strokes, 0, bytes);
        const program = await computeProgram(gpu, 'check-strokes'), encoder = gpu.device.createCommandEncoder(), pass = encoder.beginComputePass();
        pass.setPipeline(program);
        pass.setBindGroup(0, bind(gpu, program, strokes, tally));
        pass.dispatchWorkgroups(Math.ceil(bytes.byteLength / SHAPE_BYTES / 16));
        pass.end();
        gpu.device.queue.submit([encoder.finish()]);
        const [asked, near, missed, vain, inside, out, held, sticks] = new Uint32Array(await read(gpu, tally)) as unknown as [number, number, number, number, number, number, number, number];
        for (const buffer of [strokes, tally]) buffer.destroy();
        const report = `${count(asked)} bricks: ${count(near)} are told, ${missed} are not and should be, ${count(vain)} are for nothing; ${count(inside)} lie in a stroke, ${out} of them not wholly; ${count(held)} shapes lie in another, ${sticks} of them not wholly`;
        must(near > 0.2 * asked && near < 0.9 * asked && inside > 1000 && held > 1000, `${report}: it proves nothing`);
        must(missed === 0 && out === 0 && sticks === 0 && vain < 0.01 * near, report);
        return report;
    });
    const { moving, deep } = renderer, { flight } = camera;
    try {
        renderer.moving = false;
        await check('Nobody sees through the wall of a hole that grows wider on its way', async () => {
            const next = dice(29), wrong: string[] = [];
            let asked = 0, through = 0, before = 0, most = 0;
            const holes = 14;
            for (let k = 0; k < holes; k++) {
                // The first is the one that was open. Of the others each lies elsewhere in its bricks.
                const size = k === 0 ? 4.99 : 2 * 4 ** next(), long = size * (0.9 + 1.5 * next()), to = k === 0 ? [-5, 2.9, -5] as Vec3 : plus([0, 0, 0], long, unit([next() - 0.5, next() - 0.5, next() - 0.5]));
                const at: Vec3 = k === 0 ? [16, 18, RADIUS - DEEP + 24] : [40 * next(), 40 * next(), RADIUS - DEEP + 40 * next()];
                const hole: Edit = { at, to, radius: size, end: k === 0 ? 1.3 : Math.max(0.3, size * (0.15 + 0.3 * next())), rough: 0, seed: k, deep: DEEP };
                camera.flight = 'free';
                renderer.deep = size;
                // At the wall of the wide end, and never twice from the same side.
                camera.look(plus(at, 0.1 * size, unit([1, 0.7, 1])), k === 0 ? minus(at, [2, 4, 2]) : plus(at, 0.5 * size, unit([next() - 0.5, next() - 0.5, next() - 0.5])));
                if (k % 2 === 0) ground.shaped(packed([hole]));
                else {
                    await settle();
                    edits.add([hole]);
                    for (let frames = 0; edits.busy; frames++) { if (frames > 3000) throw new Error('a hole never came into the picture'); renderer.frame(camera.view(), null); await idle(); await pause(1); }
                }
                await settle();
                const view = camera.view(), { width, height, light } = await picture(gpu, renderer.smoothed!), focal = 0.5 * height / Math.tan(view.fov * 0.5);
                let open = 0;
                for (let y = EACH; y < height; y += EACH) for (let x = EACH; x < width; x += EACH) {
                    const ray = unit(plus(plus(view.ahead, (x + 0.5 - width / 2) / focal, view.right), (height / 2 - y - 0.5) / focal, view.up)), near = light[(y * width + x) * 4 + 3]!;
                    const met = near > 0 ? renderer.deep / near / dot(ray, view.ahead) : Infinity;
                    // How far what it meets lies from the wall, straight out of it: along a ray that goes down a long hole a hand's breadth is a metre.
                    const out = met < Infinity ? outOf(hole, plus(view.eye, met, ray)) : Infinity, may = WALL * size;
                    asked++;
                    if (met === Infinity || out > may) open++;
                    else { if (out < -may) before++; most = Math.max(most, Math.abs(out) / size); }
                }
                through += open;
                if (open) wrong.push(`${open} in the one ${(2 * size).toFixed(1)} m wide at ${minus(at, [0, 0, RADIUS - DEEP]).map((v) => v.toFixed(1)).join(', ')}`);
                ground.shaped(new ArrayBuffer(0));
            }
            const report = `${count(asked)} rays in ${holes} holes: ${through} go through the wall, ${before} end before it, and the rest within ${(100 * most).toFixed(1)} % of its radius${wrong.length ? `: ${wrong.join('; ')}` : ''}`;
            must(asked > 50000, `${report}: it proves nothing`);
            must(through === 0 && before < 1e-3 * asked, report);
            return report;
        });
    } finally {
        ground.shaped(new ArrayBuffer(0));
        renderer.moving = moving;
        renderer.deep = deep;
        camera.flight = flight;
        await settle();
    }
}
