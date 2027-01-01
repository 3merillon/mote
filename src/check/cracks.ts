/**
 * WHY: a picture is made of discs, and where two bricks side by side are at different points of their slide the discs may not quite meet: a crack one pixel wide in ground that is whole, and some pixels long. Both bricks are right,
 * so nothing that asks them finds it, and a ray here and there goes past it. So holes of every size are dug here and looked at from inside, and each pixel is asked whether its ray went through rock (check-through.wgsl). What
 * fills cracks is mend.wgsl, and `settle` in shade.wgsl.
 */
import type { Vec3 } from '../camera.ts';
import { plus, times, unit } from '../vectors.ts';
import { RADIUS } from '../world/ground.ts';
import { packed, type Edit } from '../world/shapes.ts';
import { TAKES } from '../world/spade.ts';
import { through } from './boulders.ts';
import type { Tools } from './light.ts';
import { count, dice, must } from './tools.ts';

const HOLES = 12, GAZES = 3;
const FROM = 40, TO = 3e5;          // metres, the radius
const HOLDS = [TAKES.soft, TAKES.ground, TAKES.soft, 0];
const BY_TREE = 1.6e5;              // every second one is no further from the World Tree

export async function crackChecks(t: Tools): Promise<void> {
    const { gpu, ground, renderer, camera, check, settle } = t, { moving, deep } = renderer, { flight } = camera;
    try {
        renderer.moving = false;
        await check('Nobody looks through a crack between two bricks', async () => {
            camera.flight = 'free';
            renderer.resize(1280, 720);
            renderer.deep = 2620;
            const next = dice(8), way = (): Vec3 => unit([next() - 0.5, next() - 0.5, next() - 0.5]), wrong: string[] = [];
            let asked = 0, holes = 0;
            for (let hole = 0; hole < HOLES; hole++) {
                const radius = FROM * (TO / FROM) ** ((hole + next()) / HOLES), up = hole % 2 ? way() : unit(plus([RADIUS, 0, 0], BY_TREE * next(), way()));
                const at = times(up, RADIUS - radius * (1.2 * next() - 0.1)), bite: Edit = { at, radius, rough: radius > 1e5 ? 0.06 : 0.2, hold: HOLDS[(hole >> 1) % HOLDS.length]!, seed: Math.floor(65536 * next()), deep: 0 };
                camera.look(plus(at, 4 * radius + 3e4, up), at);
                ground.shaped(packed([bite]));
                await settle();
                for (let gaze = 0; gaze < GAZES; gaze++) {
                    camera.look(at, plus(at, 1, way()));
                    await settle();
                    const told = await through(gpu, renderer, ground, 1.8e6);
                    asked += told.asked;
                    holes += told.holes;
                    if (told.holes > 0) wrong.push(`${told.holes} in a hole of ${radius.toFixed(0)} m, gaze ${gaze}, one at ${told.marks[0]} ${told.marks[1]}`);
                }
            }
            const report = `${HOLES * GAZES} pictures from inside ${HOLES} holes, ${count(asked)} rays: ${holes ? `${holes} go through rock: ${wrong.join('; ')}` : 'none goes through rock'}`;
            must(asked > 2e7, `${report}: it proves nothing`);
            must(holes === 0, report);
            return report;
        });
    } finally {
        ground.shaped(new ArrayBuffer(0));
        renderer.moving = moving;
        renderer.deep = deep;
        renderer.resize(800, 450);
        camera.flight = flight;
        await settle();
    }
}
