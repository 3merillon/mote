/**
 * WHY: the World Tree is made of many things that no other ground has: limbs of its own lattice, halls that open from level to level, more faces in a brick than anywhere else. Where one of them goes back too far between two
 * levels there is a slit in the wood, and it shows only from some distances. So a great cut is looked at with cells much too large for it, which puts such places everywhere: what is a wall close by has to be one then too.
 * And the halls that the tree has grown round (src/world/ruins.ts) are opened from inside: nobody may look out of one, into the open or into a part of the ground that is not there. And whoever digs on there finds the stones, whole.
 */
import type { Vec3 } from '../camera.ts';
import { cross, dot, minus, plus, unit } from '../vectors.ts';
import { TAKES } from '../world/spade.ts';
import { picture } from './exact.ts';
import type { Tools } from './light.ts';
import { must } from './tools.ts';

/** Three bites that somebody took out of the trunk one evening, and where that somebody stood. There were holes in it. */
const CUT = [{ at: [6418420, -744, -21834], radius: 27408, seed: 45627 }, { at: [6420915, -6113, -6189], radius: 24751, seed: 5944 }, { at: [6401939, -1489, -13043], radius: 11730, seed: 21483 }] as const;
const EYE: Vec3 = [6409175.8, 390.4, -26584.2], TO: Vec3 = [6400771, -6880, -1977];
/** So many times larger are the cells than they ever are. */
const COARSER = [6, 11];
const SURE = 3;             // cells: what lies so far behind the wall is not the wall
const EACH = 4;             // pixels between two places that are asked about
const ALLOWED = 0.0015;     // of them: a sheet of wood thinner than a cell may go
/** Halls that are opened: a few of every size. */
const OPENED = [0, 2, 5, 8, 11, 16, 23, 28];
const DUG_ROUND = [2, 8, 16];
const BARE = 0.8;           // radii from its middle line: up to there its stones are left, further out they may go with the wall
const EDGES = 0.01;
const ROUGH = 0.2;

export async function timberChecks(t: Tools): Promise<void> {
    const { gpu, ground, renderer, camera, check, settle, idle } = t, { edits } = ground, { deep, look } = renderer, { detail } = look;
    if (ground.timber.length === 0) return;
    const until = async (): Promise<void> => {
        for (let frames = 0; edits.busy; frames++) {
            if (frames > 3000) throw new Error('a cut never came into the picture');
            renderer.frame(camera.view(), null);
            await idle();
        }
    };
    /** How far it is to what each pixel shows, along the view. */
    const depths = async (): Promise<{ far: Float32Array; width: number; height: number }> => {
        const { light, width, height } = await picture(gpu, renderer.smoothed!), far = new Float32Array(width * height);
        for (let i = 0; i < far.length; i++) far[i] = light[4 * i + 3]! > 0 ? renderer.deep / light[4 * i + 3]! : Infinity;
        return { far, width, height };
    };
    try {
        await check('A cut in the World Tree has no slits where two levels of detail meet', async () => {
            camera.look(EYE, TO);
            edits.add(CUT.map(({ at, radius, seed }) => ({ at: [...at] as Vec3, radius, seed, rough: ROUGH, hold: TAKES.ground, deep: 1000 })));
            await until();
            camera.look(EYE, TO);
            renderer.deep = 5e4;
            await settle();
            const fine = await depths(), said: string[] = [], { width, height } = fine;
            for (const times of COARSER) {
                look.detail = detail * times;
                await settle();
                const coarse = await depths(), wide = Math.ceil(6 * times), cell = 1.5 * times * 2 * Math.tan(camera.view().fov / 2) / height;
                let wall = 0, through = 0;
                for (let y = wide; y < height - wide; y += EACH) for (let x = wide; x < width - wide; x += EACH) {
                    let least = Infinity, most = 0;
                    for (let v = -wide; v <= wide; v += 3) for (let u = -wide; u <= wide; u += 3) { const far = fine.far[(y + v) * width + x + u]!; least = Math.min(least, far); most = Math.max(most, far); }
                    // Not where the wall ends or folds.
                    const size = cell * fine.far[y * width + x]!;
                    if (!(most - least < 30 * size)) continue;
                    wall++;
                    if (coarse.far[y * width + x]! > most + SURE * size) through++;
                }
                said.push(`cells ${times} times larger: ${through} of ${wall} rays go through the wood`);
                must(wall > 3000 && through <= ALLOWED * wall, said.at(-1)!);
            }
            return said.join('; ');
        });
        look.detail = detail;
        /** Hall `n`, opened by a bite in the middle of it that is too small to reach its wall. */
        const hall = async (n: number) => {
            const ruin = edits.ruins[n]!, up: Vec3 = unit(ruin.at), middle = plus(ruin.at, 0.5, ruin.to), along = unit(ruin.to), high = unit(minus(up, plus([0, 0, 0], dot(up, along), along))), { radius } = ruin;
            ground.shaped(new ArrayBuffer(0));
            camera.look(plus(middle, 0.1 * radius, high), plus(middle, 1, along));
            edits.add([{ at: middle, radius: 0.1 * radius, rough: ROUGH, seed: 1, deep: ruin.deep }]);
            must(edits.count === 2, `one bite in hall ${n} made ${edits.count} shapes`);
            await until();
            renderer.deep = 0.1 * radius;
            return { middle, along, high, radius, deep: ruin.deep, name: `${(radius / 1000).toFixed(2)} km` };
        };
        /** What is met from its middle, both ways along it and up, and how far each of those places is from its middle line, in radii of it. */
        const seen = async (n: number, { middle, along, high, radius }: Awaited<ReturnType<typeof hall>>): Promise<{ met: number; wide: number }[][]> => {
            const all: { met: number; wide: number }[][] = [], { at, to: line } = edits.ruins[n]!;
            for (const to of [along, plus([0, 0, 0], -1, along), plus(high, 0.3, along)]) {
                const eye = plus(middle, 0.12 * radius, high), rays: { met: number; wide: number }[] = [];
                camera.look(eye, plus(eye, 1, to));
                await settle();
                const { far, width, height } = await depths(), view = camera.view(), focal = 0.5 * height / Math.tan(0.5 * view.fov);
                for (let y = 2; y < height; y += EACH) for (let x = 2; x < width; x += EACH) {
                    const ray = plus(plus(view.ahead, (x + 0.5 - width / 2) / focal, view.right), (height / 2 - y - 0.5) / focal, view.up), met = far[y * width + x]!;
                    const off = minus(plus(view.eye, met === Infinity ? 1e9 : met, ray), at), part = Math.min(1, Math.max(0, dot(off, line) / dot(line, line)));
                    rays.push({ met, wide: Math.hypot(...minus(off, plus([0, 0, 0], part, line))) / radius });
                }
                all.push(rays);
            }
            return all;
        };
        await check('Nobody looks out of a hall that the World Tree has grown round', async () => {
            const said: string[] = [];
            must(edits.ruins.length > 20, `there are ${edits.ruins.length} of them`);
            for (const n of OPENED) {
                if (!edits.ruins[n]) continue;
                const there = await hall(n), rays = (await seen(n, there)).flat(), out = rays.filter((r) => r.wide > 1.02 * (1 + ROUGH)).length, stands = rays.filter((r) => r.wide < 1 - ROUGH).length / rays.length;
                said.push(`${there.name}: ${out} of ${rays.length} rays leave it, ${Math.round(100 * stands)} % meet stone`);
                must(out === 0 && stands > 0.1, said.at(-1)!);
            }
            return said.join('; ');
        });
        await check('A spade that takes what gives way lays the stones of a hall bare and takes nothing of them', async () => {
            const said: string[] = [];
            for (const n of DUG_ROUND) {
                const there = await hall(n), { middle, along, high, radius } = there, side = unit(cross(along, high)), before = await seen(n, there);
                /** So much of the stones and of the wall is no longer where it was once somebody has dug all round. */
                const digs = async (hold: number): Promise<{ stone: number; gone: number; dug: number }> => {
                    edits.add([[side, 1], [side, -1], [high, 1], [along, 0.6], [along, -0.6]].map(([way, by], k) => ({ at: plus(middle, (by as number) * radius, way as Vec3), radius: 0.8 * radius, rough: ROUGH, seed: 7 + k, hold, deep: there.deep })));
                    await until();
                    const after = await seen(n, there);
                    let stone = 0, gone = 0, wall = 0, dug = 0;
                    before.forEach((rays, k) => rays.forEach(({ met, wide }, i) => {
                        const now = after[k]![i]!.met;
                        // At an edge the next picture may show the one side or the other.
                        if (wide < BARE) { stone++; if (Math.abs(now - met) > 0.02 * met) gone++; }
                        else { wall++; if (now > 1.05 * met) dug++; }
                    }));
                    return { stone, gone, dug: dug / wall };
                };
                const { stone, gone, dug } = await digs(TAKES.ground);
                said.push(`${there.name}: ${gone} of ${stone} rays that met stone find it elsewhere, and ${Math.round(100 * dug)} % of the wall has gone`);
                must(stone > 1000 && gone <= EDGES * stone && dug > 0.3, said.at(-1)!);
                // And who takes everything takes them too.
                if (n !== DUG_ROUND.at(-1)) continue;
                const all = await digs(TAKES.all);
                said.push(`with everything ${all.gone} of ${all.stone}`);
                must(all.gone > 0.2 * all.stone, said.at(-1)!);
            }
            return said.join('; ');
        });
    } finally {
        look.detail = detail;
        renderer.deep = deep;
        ground.shaped(new ArrayBuffer(0));
        await settle();
    }
}
