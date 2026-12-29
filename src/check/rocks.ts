/**
 * WHY: what must hold whatever the figures of the rocks are: no tint changes with the size of the cells, every kind has land of its own and
 * the stones on it are of that kind, and a figure that is turned shows at once. See check-rocks.wgsl.
 */
import type { Vec3 } from '../camera.ts';
import { constant } from '../gpu/layout.ts';
import { bind, computeProgram, shaderText } from '../gpu/programs.ts';
import type { Ground } from '../world/ground.ts';
import { VISITS } from '../world/places.ts';
import { RADIUS } from '../world/ground.ts';
import { ROCKS, ROCK_RULE, type Rock, type RockName } from '../world/rocks.ts';
import type { Tools } from './light.ts';

const SPOTS = constant(shaderText('check-rocks'), 'SPOTS');
const NAMES = [...new Set([...ROCK_RULE.palette,...ROCK_RULE.plains,...ROCK_RULE.summits])].sort((a,b) => ROCKS[a].id-ROCKS[b].id);
/** One survey per active material, followed by the seven historical control regions. */
const PLACES: readonly (readonly [number, number, number, number])[] = [
    ...NAMES.map(name => {
        const p = VISITS[name];
        return [...p.at, p.survey.ground - RADIUS] as const;
    }),
    [0.43067, -0.60977, -0.66536, 1000], [0.62917, -0.38788, 0.67357, 350], [0.87372, -0.15996, -0.45938, 1730],
    [0.72435, -0.05594, 0.68715, 1290], [-0.70607, 0.66731, 0.23698, 1700], [-0.6552, -0.38576, 0.64954, 1290], [-0.54391, -0.68065, 0.49078, 2400],
];

/** Rock of one plain tint, with nothing on it: for checks that ask for the waves alone. Gives back what undoes it. */
export function plainRocks(ground: Ground): () => void {
    const were = NAMES.map((name) => [name, ground.rock(name)] as const), rule = ground.rocks();
    for (const name of NAMES) ground.rock(name, { speckle: 0, marks: 0, stained: 0, joints: 0, crust: [0, 0, 0] });
    ground.rocks({ lichen: 0, frayed: 0, patina: 0, runs: 0, gravel: 0 });
    return () => { for (const [name, rock] of were) ground.rock(name, rock); ground.rocks(rule); };
}

export async function rockChecks(t: Tools & { picture(): Promise<Vec3> }): Promise<void> {
    const { gpu, ground, check, must, read } = t, { device } = gpu;
    const ask = async (entry: string, cases: number): Promise<Float32Array> => {
        const { STORAGE, COPY_SRC, COPY_DST } = GPUBufferUsage;
        const answers = device.createBuffer({ size: cases * SPOTS * 16, usage: STORAGE | COPY_SRC });
        const places = device.createBuffer({ size: PLACES.length * 16, usage: STORAGE | COPY_DST });
        device.queue.writeBuffer(places, 0, new Float32Array(PLACES.flat()));
        const program = await computeProgram(gpu, 'check-rocks', { entry }), encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
        pass.setPipeline(program);
        pass.setBindGroup(0, bind(gpu, program, entry === 'clay' ? null : ground.rockFigures, answers, entry === 'kinds' || entry === 'clay' ? null : places,
            null,null,null,null,null,null,null,null,null,...(entry==='colours'||entry==='edges' ? ground.wood : [])));
        pass.dispatchWorkgroups(SPOTS / 64, cases);
        pass.end();
        device.queue.submit([encoder.finish()]);
        const f = new Float32Array(await read(answers));
        answers.destroy(); places.destroy();
        return f;
    };

    await check('Rock stops overlook the advertised materials', async () => {
        const samples = await ask('outcrop', NAMES.length);
        const shares = NAMES.map((name, j) => {
            let hits = 0;
            for (let i = 0; i < SPOTS; i++) if (samples[4 * (j * SPOTS + i)] === ROCKS[name].id) hits++;
            return hits / SPOTS;
        });
        const report = NAMES.map((name, i) => name + ' ' + (100 * shares[i]!).toFixed(0) + '%').join(', ');
        must(shares.every(x => x > 0.5), report);
        return report;
    });

    await check('Rock keeps its colour in cells of every size', async () => {
        const f = await ask('colours', PLACES.length * 12), said: string[] = [];
        let good = true;
        PLACES.forEach((_, place) => {
            const rows = Array.from({ length: 12 }, (_, k) => [0, 1, 2].map((c) => {
                let sum = 0;
                for (let i = 0; i < SPOTS; i++) sum += f[((place * 12 + k) * SPOTS + i) * 4 + c]!;
                return sum / SPOTS;
            }));
            // Where the thickest beds end, at 1 to 2 m, and the bands of lime, from 128 m on, a step may be larger.
            let most = 0, at = 0;
            for (let k = 1; k < 12; k++) for (let c = 0; c < 3; c++) {
                const off = Math.abs(rows[k]![c]! / rows[k - 1]![c]! - 1);
                // Asked this way round: with one spot that is not a number, or an answer nobody wrote, neither would be larger than anything, and it passed with 0.0 %.
                if (!(off <= most) && !Number.isNaN(most)) { most = off; at = k; }
                if (!(off <= (k > 3 && k < 10 ? 0.05 : 0.06))) good = false;
            }
            said.push(`${NAMES[place] ?? `control ${place - NAMES.length + 1}`} ${(100 * most).toFixed(1)} % (${0.25 * 2 ** (at - 1)} to ${0.25 * 2 ** at} m)`);
        });
        const text = `most that a doubling of the cells changes: ${said.join(', ')}`;
        must(good, text);
        return text;
    });

    // A line drawn by one wave is smooth: two spots half a metre apart lie on the same side of it nearly always. In a photograph of turf among
    // stones they differ about half as much as two spots a stone's throw apart.
    await check('Turf and stone part in ragged lines, and no one wave draws them', async () => {
        const f = await ask('edges', PLACES.length), said: string[] = [];
        let good = true;
        PLACES.forEach((_, place) => {
            let near = 0, far = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0;
            for (let i = 0; i < SPOTS; i++) {
                const [here, by, off, rock] = f.subarray((place * SPOTS + i) * 4) as unknown as [number, number, number, number];
                near += Math.abs(here - by); far += Math.abs(here - off);
                a += here; b += rock; aa += here * here; bb += rock * rock; ab += here * rock;
            }
            const tied = Math.abs(ab - a * b / SPOTS) / Math.sqrt((aa - a * a / SPOTS) * (bb - b * b / SPOTS)), ragged = near / far;
            if (!(ragged > 0.45 && tied < 0.45)) good = false;
            said.push(`${NAMES[place] ?? `control ${place - NAMES.length + 1}`} ${ragged.toFixed(2)} and ${tied.toFixed(2)}`);
        });
        const text = `half a metre apart the ground differs by so much of what it does 16 m apart, and so far it follows the wave that brings rock: ${said.join(', ')}`;
        must(good, text);
        return text;
    });

    await check('Every kind of rock has its land, and the stones there are of it', async () => {
        const cases = 32, f = await ask('kinds', cases), land = NAMES.map(() => 0);
        let alone = 0, same = 0;
        for (let i = 0; i < cases * SPOTS; i++) {
            const [most, share, stone] = [f[4 * i]!, f[4 * i + 1]!, f[4 * i + 2]!];
            const slot = NAMES.findIndex(n => ROCKS[n].id === most);
            if (slot < 0) throw Error('Unexpected kind ' + most);
            land[slot]!++;
            if (share > 0.95) { alone++; if (stone === most) same++; }
        }
        const text = `${NAMES.map((name, k) => `${name} ${(100 * land[k]! / cases / SPOTS).toFixed(1)} %`).join(', ')}; where one is alone, ${(100 * same / alone).toFixed(1)} % of the stones are of it`;
        must(land.every((n) => n > (NAMES.length === 6 ? 0.06 : 0.003) * cases * SPOTS && n < 0.40 * cases * SPOTS) && same > 0.95 * alone, text);
        return text;
    });

    await check('Lichen is as much and as bright from afar as it is disc by disc', async () => {
        const f = await ask('lichen', 32), said: string[] = [];
        let good = true;
        for (const [which, name] of ['map lichen', 'grey crusts', 'orange crusts', 'all of them'].entries()) {
            const rows = Array.from({ length: 8 }, (_, k) => [0, 1, 2].map((c) => { let sum = 0; for (let i = 0; i < SPOTS; i++) sum += f[((which * 8 + k) * SPOTS + i) * 4 + c]!; return sum / SPOTS; }));
            // How much of a tile, a rim or a disc a cell shows changes from 1 mm to 2 cm; the mean may not.
            const off = Math.max(...rows.flatMap((row) => row.map((v, c) => Math.abs(v / rows[7]![c]! - 1))));
            if (!(off <= 0.05)) good = false;
            said.push(`${name} ${(100 * off).toFixed(1)} % (${rows.map((r) => r.map((v) => v.toFixed(3)).join('/')).join(' ')})`);
        }
        const text = `most that cells of 0.5 mm to 3 cm differ from those of 6 cm: ${said.join(', ')}`;
        must(good, text);
        return text;
    });

    await check('Dried mud is as much and as bright from afar as it is crack by crack', async () => {
        const cases = 10, f = await ask('clay', cases);
        // For the splat, and for its parent in the row before: how much there is, and how bright.
        const rows = Array.from({ length: cases }, (_, k) => { const sum = [0, 0, 0, 0]; for (let i = 0; i < SPOTS; i++) for (let c = 0; c < 4; c++) sum[c]! += f[(k * SPOTS + i) * 4 + c]! / SPOTS; return { share: sum[0]!, light: sum[1]! / sum[0]!, next: sum[3]! / sum[2]! }; });
        const last = rows[cases - 1]!, less = Math.max(...rows.map((r) => Math.abs(r.share - last.share))), off = Math.max(...rows.flatMap((r) => [Math.abs(r.light / last.light - 1), Math.abs(r.next / last.light - 1)]));
        const text = `cells of 2 mm to 500 m: ${(100 * last.share).toFixed(1)} % of flat desert, at most ${(100 * less).toFixed(1)} % more or less; light ${(100 * off).toFixed(1)} % off at most (${rows.map((r) => `${r.share.toFixed(3)}/${r.light.toFixed(3)}`).join(' ')})`;
        must(less < 0.02 && off < 0.02, text);
        return text;
    });

    await check('A figure of the rocks that is turned shows at once', async () => {
        await t.stand(VISITS.sandstone.at, 30, 0.5, -0.6);
        await t.settle();
        const first = await t.picture(), were = NAMES.map((name) => [name, ground.rock(name)] as [RockName, Rock]);
        for (const name of NAMES) ground.rock(name, { light: [0.1, 0.1, 0.6], dark: [0.02, 0.02, 0.3], stained: 0 });
        await t.settle();
        const blue = await t.picture();
        for (const [name, rock] of were) ground.rock(name, rock);
        await t.settle();
        const again = await t.picture();
        const tint = (c: Vec3): number => c[2] / c[0], off = Math.max(...first.map((v, k) => Math.abs(v - again[k]!) / v));
        const text = `blue against red: ${tint(first).toFixed(2)}, with blue rocks ${tint(blue).toFixed(2)}, and back again ${tint(again).toFixed(2)} (${(100 * off).toFixed(2)} % off)`;
        must(tint(blue) > 1.5 * tint(first) && off < 0.01, text);
        return text;
    });
}
