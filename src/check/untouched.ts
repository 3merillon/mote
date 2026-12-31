/**
 * WHY: a dig makes the bricks round it anew, up to three levels in one frame, and at their edge they meet bricks that stay. Both must hold the same ground. They did not: metres from a crater a step of 6 cm ran
 * through ground that nobody had touched (`now_in`, forest.wgsl), and no picture of a dig told of it. So the fields themselves are held against each other here, brick by brick: dug against the same
 * loaded at once, which makes everything afresh, and what was taken back against what was there before. The place is where the first such step was found.
 */
import type { Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import { constant, structLayout } from '../gpu/layout.ts';
import { bind, computeProgram, shaderText } from '../gpu/programs.ts';
import { along } from '../vectors.ts';
import type { Ground } from '../world/ground.ts';
import { SHAPE_BYTES, type Edit } from '../world/shapes.ts';
import type { Tools } from './light.ts';
import { pause, read } from './tools.ts';

const EYE: Vec3 = [6371751.558, -75876.009, -202274.222], AHEAD: Vec3 = [-0.385, -0.313, 0.868];
const DIG: Edit = { at: [6371752.35546875, -75878.62890625, -202277.02734375], radius: 1.567, rough: 0.2, hold: 0.75, seed: 12468, deep: -0.195 };
/** The bricks that are held against each other: so many metres round the eye, 8 m to 2 m wide. In the finer ones a few small stones lie on a guess of their ground, and not twice on the same (`below`, gather.wgsl). */
const REACH = 6, FIRST = 19, LAST = 21;
/** Cells. A field is kept in halves, and two runs are one or two steps of those apart, up to 0.022. The step that ran through the ground was 0.26. */
const SAME = 0.04;
const AT_ONCE = 256;    // bricks

const STRIDE = constant(shaderText('field'), 'STRIDE'), WORDS = constant(shaderText('field'), 'WORDS'), ROOT_BITS = constant(shaderText('field'), 'ROOT_BITS'), STEP = constant(shaderText('field'), 'STEP');
const NONE = 0xffffffff;

type Fields = Map<string, Float16Array>;

/** The weights of every brick of those levels that keeps them, by its level and place. */
async function fieldsNear(gpu: Gpu, ground: Ground, middle: Vec3): Promise<Fields> {
    const { device } = gpu, node = structLayout(shaderText('forest'), 'Node'), words = node.size / 4, place = (field: string): number => node.fields[field]!.offset / 4;
    const all = new Uint32Array(await read(gpu, ground.ground!.nodes)), signed = new Int32Array(all.buffer), names: string[] = [], which: number[] = [];
    const [at, level, field, state] = [place('at'), place('level'), place('field'), place('state')], BUILT = constant(shaderText('forest'), 'BUILT');
    for (let e = 0; e < ground.pageCount; e++) {
        const o = e * words, l = all[o + level]!, wide = STEP * 2 ** (ROOT_BITS - l);
        if ((all[o + state]! & BUILT) === 0 || l < FIRST || l > LAST || all[o + field] === NONE) continue;
        const corner = [0, 1, 2].map((k) => signed[o + at + k]!);
        if (corner.some((v, k) => v * wide > middle[k]! + REACH || (v + 1) * wide < middle[k]! - REACH)) continue;
        names.push(`${l} ${corner.join(' ')}`);
        which.push(all[o + field]!);
    }
    const program = await computeProgram(gpu, 'check-fields'), { STORAGE, COPY_SRC, COPY_DST } = GPUBufferUsage, found: Fields = new Map();
    for (let from = 0; from < which.length; from += AT_ONCE) {
        const some = new Uint32Array(which.slice(from, from + AT_ONCE));
        const asked = device.createBuffer({ size: some.byteLength, usage: STORAGE | COPY_DST }), copies = device.createBuffer({ size: some.length * WORDS * 4, usage: STORAGE | COPY_SRC });
        device.queue.writeBuffer(asked, 0, some);
        const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
        pass.setPipeline(program);
        pass.setBindGroup(0, bind(gpu, program, ground.ground!.field, asked, copies));
        pass.dispatchWorkgroups(Math.ceil(WORDS / 64), some.length);
        pass.end();
        device.queue.submit([encoder.finish()]);
        const halves = new Float16Array(await read(gpu, copies));
        for (let k = 0; k < some.length; k++) found.set(names[from + k]!, halves.subarray(k * STRIDE, (k + 1) * STRIDE - 1));
        asked.destroy();
        copies.destroy();
    }
    return found;
}

/** Of the bricks that both have: how many differ, and the most by which one does, in millimetres. */
function held(a: Fields, b: Fields): { both: number; off: number; most: number } {
    let both = 0, off = 0, most = 0;
    for (const [name, one] of a) {
        const other = b.get(name);
        if (!other) continue;
        both++;
        let far = 0;
        for (let i = 0; i < one.length; i++) far = Math.max(far, Math.abs(one[i]! - other[i]!));
        if (!(far > SAME)) continue;
        off++;
        most = Math.max(most, 1000 * far * STEP * 2 ** (ROOT_BITS - 4 - Number(name.split(' ')[0])));
    }
    return { both, off, most };
}

export async function untouchedChecks(t: Tools): Promise<void> {
    const { gpu, ground, renderer, camera, check, must, settle, idle } = t, { edits } = ground, { walking, flight } = camera, eye = [...camera.eye] as Vec3;
    const done = async (): Promise<void> => {
        for (let frames = 0; edits.busy; frames++) { if (frames > 3000) throw new Error('a change never came into the picture'); renderer.frame(camera.view(), null); await idle(); await pause(frames < 200 ? 4 : 1); }
        await settle();
    };
    try {
        await check('Ground beside a dig stays as it was, and what is dug is what loading it gives', async () => {
            camera.walking = false;
            camera.flight = 'free';
            camera.look(EYE, along(EYE, 1, AHEAD, 1));
            ground.shaped(new ArrayBuffer(0));
            await settle();
            const near = (): Promise<Fields> => fieldsNear(gpu, ground, EYE), whole = await near();
            edits.add([DIG]);
            await done();
            const dug = await near(), shapes = edits['all'].slice(0, edits.count * SHAPE_BYTES);
            edits.undo();
            await done();
            const back = held(whole, await near());
            ground.shaped(shapes);
            await settle();
            const loaded = held(dug, await near()), changed = held(whole, dug);
            const report = `of ${loaded.both} bricks ${loaded.off} differ from the same dig loaded, by ${loaded.most.toFixed(1)} mm at most; of ${back.both} after it is taken back ${back.off}, by ${back.most.toFixed(1)} mm; the dig changes ${changed.off}`;
            must(changed.off > 3 && loaded.both > 40 && back.both > 40, `${report}: it proves nothing`);
            must(loaded.off === 0 && back.off === 0, report);
            return report;
        });
    } finally {
        ground.shaped(new ArrayBuffer(0));
        camera.look(eye, along(eye, 1, AHEAD, 1));
        camera.walking = walking;
        camera.flight = flight;
        await settle();
    }
}
