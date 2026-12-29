/**
 * WHY: a fan of rubble looks right where it lies and wrong anywhere else. It is found from two levels of the ground without a look uphill, so here somebody walks up the slope
 * from thousands of places in the mountains and says what is there: rubble must lie as steep as it can and no steeper, and below ground that is steeper. And in cells too large to
 * show a fan there must be as much rubble as the fans come to, or mountains change their tint as one flies away from them. See check-scree.wgsl.
 */
import type { Vec3 } from '../camera.ts';
import { bind, computeProgram } from '../gpu/programs.ts';
import { PLACES, VISITS } from '../world/places.ts';
import type { Tools } from './light.ts';

const SPOTS = 1 << 16;
/** Steep mountains, all of them. The last: high ones just below where the snow stays. */
const STEEP: Record<string, Vec3> = { cliff: PLACES.cliff.at as Vec3, gneiss: VISITS.gneiss.at as Vec3, high: [-0.591035, -0.617194, -0.519373] };

export async function screeChecks(t: Tools): Promise<void> {
    const { gpu, ground, renderer, check, must, read, stand, settle } = t;
    await check('Fans of rubble lie at the foot of steep ground, as steep as rubble lies', async () => {
        const said: string[] = [];
        let good = true;
        renderer.resize(1920, 1080);
        for (const [place, at] of Object.entries(STEEP)) {
            await stand(at, 2500, 0, -1.4);
            await settle();
            const { STORAGE, COPY_SRC } = GPUBufferUsage, program = await computeProgram(gpu, 'check-scree');
            const told = gpu.device.createBuffer({ size: SPOTS * 64, usage: STORAGE | COPY_SRC });
            const encoder = gpu.device.createCommandEncoder(), pass = encoder.beginComputePass();
            pass.setPipeline(program);
            pass.setBindGroup(0, bind(gpu, program, renderer.uniform, ground.ground!.nodes, ground.ground!.field, ground.rockFigures, told));
            pass.dispatchWorkgroups(SPOTS / 64);
            pass.end();
            gpu.device.queue.submit([encoder.finish()]);
            const w = new Float32Array(await read(told));
            told.destroy();
            let known = 0, all = 0, fans = 0, steep = 0, gentle = 0, above = 0, asked = 0, others = 0, otherAbove = 0, mean = 0;
            for (let i = 0; i < SPOTS; i++) {
                const o = 16 * i;
                if (w[o] === 0) continue;
                known++;
                const fan = w[o + 2]!, angle = Math.acos(Math.min(1, w[o + 3]!)) * 180 / Math.PI;
                all += fan; mean += w[o + 6]!;
                // Steeper above, or on one side at least: a gully has its walls beside it.
                const ways = [w[o + 8]!, w[o + 9]!, w[o + 10]!].map((v) => v > 0 ? Math.atan(v - 100) * 180 / Math.PI : NaN);
                const walled = Math.max(...ways.filter((v) => !Number.isNaN(v))) > angle;
                if (!(fan >= 0.5)) {
                    if (fan === 0 && angle > 15 && angle < 38 && !Number.isNaN(ways[0]!)) { others++; if (walled) otherAbove++; }
                    continue;
                }
                fans++;
                if (angle > 40) steep++;
                if (angle < 13) gentle++;
                if (Number.isNaN(ways[0]!)) continue;
                asked++;
                if (walled) above++;
            }
            const text = `${place}: ${(100 * all / known).toFixed(1)} % of ${known} spots, reckoned from afar ${(100 * mean / known).toFixed(1)} %; of ${fans} on fans ${steep} too steep, ${gentle} too gentle, ${(100 * above / asked).toFixed(0)} % with steeper ground above or beside, elsewhere on such slopes ${(100 * otherAbove / others).toFixed(0)} %`;
            said.push(text);
            // What is not a number fails here too, which it would not if each were asked for too much.
            if (!(steep + gentle <= 0.01 * fans && above / asked >= 2 * otherAbove / others && fans >= 100 && Math.abs(all - mean) <= 0.04 * known)) good = false;
        }
        renderer.resize(800, 450);
        must(good, said.join('; '));
        return said.join('; ');
    });
}
