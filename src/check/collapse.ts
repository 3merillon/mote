/**
 * WHY: a coarse splat must stand for what the finer ones under it show together. Where it does not, ground changes its colour while one comes nearer, and squares stand in it where bricks of two sizes meet. Every
 * brick with children is still there with its own splats, so both can be summed up without drawing anything (check-collapse.wgsl).
 */
import type { Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { structLayout } from '../gpu/layout.ts';
import { bind, computeProgram, shaderText } from '../gpu/programs.ts';
import type { Scene } from '../scene/scene.ts';
import { times, unit } from '../vectors.ts';
import { RADIUS } from '../world/ground.ts';
import { VISITS } from '../world/places.ts';
import type { Tools } from './light.ts';
import { read } from './tools.ts';

/** One child against the eighth of its parent that it takes the place of. Colours linear, 0 to 1. `there`: how the child's splats have their parent. `tilt`: of the parent there, 0 for level ground and 1 for a wall. */
export interface Pair { level: number; at: readonly [number, number, number]; count: number; up: number; tilt: number;
    own: number[]; there: number[]; parent: number[] }

/** `[r, g, b, rough, how long the mean normal is, splats]` of each. `level`: the parent's. */
export async function pairs(gpu: Gpu, renderer: Renderer, scene: Scene): Promise<Pair[]> {
    const program = await computeProgram(gpu, 'check-collapse'), size = structLayout(shaderText('forest'), 'Node').size, SOME = 32, WORDS = 9 * SOME / 4;
    const count = Math.floor(scene.pages.size / structLayout(shaderText('common'), 'Page').size), { STORAGE, COPY_SRC } = GPUBufferUsage;
    const out = gpu.device.createBuffer({ size: count * 9 * SOME, usage: STORAGE | COPY_SRC });
    const encoder = gpu.device.createCommandEncoder(), pass = encoder.beginComputePass();
    pass.setPipeline(program);
    pass.setBindGroup(0, bind(gpu, program, renderer.uniform, scene.ground!.nodes, scene.pages, scene.place, scene.look, scene.table, out));
    pass.dispatchWorkgroups(Math.ceil(count / 64));
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);
    const sums = new Float32Array(await read(gpu, out)), nodes = new Int32Array(await read(gpu, scene.ground!.nodes));
    out.destroy();
    const some = (o: number): number[] => { const n = sums[o + 7]!; return [sums[o]! / n, sums[o + 1]! / n, sums[o + 2]! / n, sums[o + 3]! / n, Math.hypot(sums[o + 4]!, sums[o + 5]!, sums[o + 6]!) / n, n]; };
    const step = size / 4, all: Pair[] = [];
    for (let e = 0; e < count; e++) {
        const o = e * step, parent = nodes[o + 4]!, elder = e * WORDS + 8 * SOME / 4;
        if (parent < 0 || parent >= count || !(sums[elder + 7]! > 20)) continue;
        const at = [nodes[o]!, nodes[o + 1]!, nodes[o + 2]!] as const, eighth = (at[0] & 1) | (at[1] & 1) << 1 | (at[2] & 1) << 2, from = parent * WORDS + eighth * SOME / 4;
        if (!(sums[from + 7]! > 5)) continue;
        // Its own, over all eighths.
        const own = new Float64Array(8);
        for (let k = 0; k < 8; k++) for (let c = 0; c < 8; c++) own[c]! += sums[e * WORDS + k * SOME / 4 + c]!;
        const n = own[7]!, cell = 262144 / 2 ** nodes[o + 3]!, mid = at.map((v) => (v + 0.5) * 16 * cell);
        all.push({ level: nodes[o + 3]! - 1, at, count: n, up: Math.hypot(...mid) - 6371000, tilt: 1 - mid.reduce((sum, v, k) => sum + v * sums[from + 4 + k]!, 0) / Math.hypot(...mid) / Math.max(1e-6, Math.hypot(sums[from + 4]!, sums[from + 5]!, sums[from + 6]!)), own: [own[0]! / n, own[1]! / n, own[2]! / n, own[3]! / n, Math.hypot(own[4]!, own[5]!, own[6]!) / n, n], there: some(elder), parent: some(from) });
    }
    return all;
}

const PLACES: readonly (readonly [string, Vec3, number])[] = [['a sea floor', VISITS.rainforest!.at, 5000], ['the hills', VISITS.start!.at, 2300], ['the far north', [0.1, 0.99, 0.05], 5000]];
/** Of what a brick gives back when light falls straight on it, by which its children may differ on the whole, and of 255 how far single ones may lie apart, squared and averaged. The first is wide: who looks down on
 * a flight of steps sees more of the treads than of the walls, so in a picture steep ground loses less light than this counts (far.ts). */
const MEAN = 0.06, SINGLE = 3.6;
/** Bricks of a level. A few say nothing about its mean. */
const MANY = 400;

export async function collapseChecks({ gpu, renderer, ground, camera, check, must, settle }: Tools): Promise<void> {
    await check('A coarse splat is what the finer ones under it come to, from orbit down', async () => {
        const shown = (v: number): number => 255 * Math.max(v, 0) ** (1 / 2.2), said: string[] = [];
        for (const [name, way, high] of PLACES) {
            for (const h of [40000, high]) { camera.look(times(unit(way), RADIUS + h), [0, 0, 0]); renderer.deep = h; await settle(); }
            const levels = new Map<number, { count: number; bricks: number; own: number[]; parent: number[]; square: number }>();
            for (const p of await pairs(gpu, renderer, ground)) {
                let l = levels.get(p.level);
                if (!l) levels.set(p.level, l = { count: 0, bricks: 0, own: [0, 0, 0], parent: [0, 0, 0], square: 0 });
                l.count += p.count;
                l.bricks++;
                for (let c = 0; c < 3; c++) {
                    l.own[c]! += p.count * p.own[c]! * p.own[4]!;
                    l.parent[c]! += p.count * p.parent[c]! * p.parent[4]!;
                    l.square += p.count * (shown(p.own[c]!) - shown(p.parent[c]!)) ** 2 / 3;
                }
            }
            let mean = 0, single = 0;
            for (const [level, l] of levels) {
                if (l.bricks < MANY || level < 3) continue;
                const off = Math.max(...l.own.map((v, c) => Math.abs(v / l.parent[c]! - 1))), apart = Math.sqrt(l.square / l.count);
                must(off < MEAN, `${name}: cells of ${(262144 / 2 ** level).toPrecision(3)} m differ by ${(100 * off).toFixed(1)} % from the finer ones under them`);
                must(apart < SINGLE, `${name}: bricks with cells of ${(262144 / 2 ** level).toPrecision(3)} m lie ${apart.toFixed(1)} of 255 from the finer ones under them`);
                mean = Math.max(mean, off);
                single = Math.max(single, apart);
            }
            said.push(`${name} ${(100 * mean).toFixed(1)} %, ${single.toFixed(1)}`);
        }
        return said.join('; ');
    });
}
