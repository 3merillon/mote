/**
 * WHY: whoever works at one figure for long puts thousands of shapes in one place, and a cell of the table and a brick have room for so many. Beyond that the oldest were forgotten, in one brick and not in the one beside it, and
 * through the cut between them one looked out of the world. Soft digging in hard rock is the worst of all, for there no bite swallows another. So first more of it than there was room for, and no hole may come of it. Then a
 * place that is full: there the spade has to refuse what only makes it fuller, take what makes room, and go on afterwards (src/world/full.ts).
 */
import type { Vec3 } from '../camera.ts';
import { plus, times, unit } from '../vectors.ts';
import { RADIUS } from '../world/ground.ts';
import { packed, type Edit } from '../world/shapes.ts';
import { TAKES } from '../world/spade.ts';
import { bareHull, facesHold, facesText } from './faces.ts';
import type { Tools } from './light.ts';
import { count, dice, must, pause } from './tools.ts';

/** A pit that is open to nothing, in hard rock far under the land, and its size: metres. */
const AT: Vec3 = times(unit([0.3, 0.8, -0.5]), RADIUS - 30000), WIDE = 40, OPEN = 24;
const BITES = 4000, GAZES = 4;
/** So many of so many metres in one cell that a soft bite finds no room there. Then so many more are tried, soft ones, and ones that take everything, and soft ones again. */
const FULL = 3100, OVERFULL = 4200, SMALL = 3, SPREAD = 2.2 * SMALL, TRIES = 8, CLEARS = 12, SCOOP = 3 * SPREAD;

export async function crowdedChecks(t: Tools): Promise<void> {
    const { gpu, ground, renderer, camera, check, settle, idle } = t, { edits } = ground, { moving, deep } = renderer, { flight } = camera;
    const next = dice(3308), way = (): Vec3 => unit([next() - 0.5, next() - 0.5, next() - 0.5]), side = unit([0.8, -0.3, 0]);
    const bite = (at: Vec3, radius: number, hold: number): Edit => ({ at, radius, rough: 0.2, hold, seed: Math.floor(65536 * next()), deep: 30000 });
    /** What can be wrong with it, from where the eye is now. */
    const holes = async (): Promise<{ asked: number; wrong: string[] }> => {
        const faces = await facesHold(gpu, ground), hull = await bareHull(gpu, renderer);
        return { asked: hull.asked, wrong: [...(faces.wrong ? [facesText(faces)] : []), ...(hull.bare ? [`${count(hull.bare)} pixels of bare rock`] : [])] };
    };
    try {
        renderer.moving = false;
        camera.flight = 'free';
        renderer.resize(1280, 720);
        renderer.deep = 2620;
        await check('Ground that thousands have dug in has no hole', async () => {
            const pit = Array.from({ length: OPEN }, () => bite(plus(plus(AT, 3 * WIDE * (next() - 0.5), side), 0.8 * WIDE * next(), way()), WIDE * (0.35 + 0.3 * next()), TAKES.all));
            const all = Array.from({ length: BITES }, () => bite(plus(plus(AT, 3 * WIDE * (next() - 0.5), side), 1.1 * WIDE * Math.cbrt(next()), way()), WIDE * (0.25 + 0.2 * next()), TAKES.soft)), wrong: string[] = [];
            let asked = 0;
            camera.look(AT, plus(AT, 1000, side));
            ground.shaped(packed([...pit, ...all]));
            for (let gaze = 0; gaze < GAZES; gaze++) {
                const eye = plus(AT, 0.5 * WIDE * (gaze - 1.5), side);
                camera.look(eye, plus(eye, 1000, plus(side, 0.6, way())));
                await settle();
                const told = await holes();
                asked += told.asked;
                wrong.push(...told.wrong.map((what) => `gaze ${gaze}, ${what}`));
            }
            const report = `${count(BITES)} soft bites in hard rock, ${GAZES} pictures, ${count(asked)} pixels with rock behind them: ${wrong.join('; ') || 'in all of them a splat before it, and no brick is wrong'}`;
            must(asked > 5e5 * GAZES, `${report}: it proves nothing`);
            must(wrong.length === 0, report);
            return report;
        });
        await check('Where a place is full the spade takes only what makes room', async () => {
            const into = async (wanted: number, hold: number, wide: number): Promise<number> => {
                let taken = 0;
                // A bite that is refused may be why room is made, and then the next is not. So some frames go by after either.
                for (let k = 0; k < wanted; k++) {
                    if (edits.add([bite(plus(AT, SPREAD * Math.cbrt(next()), way()), wide, hold)]) !== 0) taken++;
                    for (let frames = 0; frames < 8 || (edits.busy && frames < 3000); frames++) { renderer.frame(camera.view(), null); await idle(); await pause(1); }
                }
                await settle();
                return taken;
            };
            const told: string[] = [], wrong: string[] = [];
            // The second is more than any spade could have put there. A world that was saved before there was this rule may have it.
            for (const many of [FULL, OVERFULL]) {
                camera.look(AT, plus(AT, 1000, side));
                ground.shaped(packed([bite(AT, 2 * SMALL, TAKES.all), ...Array.from({ length: many }, () => bite(plus(AT, SPREAD * Math.cbrt(next()), way()), SMALL * (0.85 + 0.15 * next()), TAKES.soft))]));
                await settle();
                const { full } = edits.table, soft = await into(TRIES, TAKES.soft, 0.9 * SMALL), before = await holes(), clears = many === FULL ? CLEARS : 4, all = await into(clears, TAKES.all, 1.6 * SMALL), scoop = many === FULL ? 0 : await into(1, TAKES.all, SCOOP), after = await into(TRIES, TAKES.soft, 0.9 * SMALL), end = await holes();
                told.push(`${count(many)} in one place, ${full} parts of a cell: of ${TRIES} soft bites ${soft} taken, of ${clears} that leave nothing ${all}, ${scoop ? 'and a large one, ' : ''}and then ${after} of ${TRIES} soft ones`);
                if (soft > TRIES / 2 || all < clears || after < TRIES / 2) wrong.push(`with ${count(many)} the spade does not do as it should`);
                // With too many the first picture may have a hole. Once there is room again there is none.
                wrong.push(...(many === FULL ? before.wrong : []), ...end.wrong);
            }
            const report = `${told.join('; ')}; ${wrong.join('; ') || 'no hole'}`;
            must(wrong.length === 0, report);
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
