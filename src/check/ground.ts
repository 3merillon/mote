/**
 * WHY: the ground against the exact picture, from orbit down to one's feet, and the store its bricks live in: what is left out is hidden, what is let go
 * comes back the same, and nothing hangs in the air. The other subjects have files of their own and are run from here, on the same ground.
 */
import { Camera, type Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { constant, structLayout } from '../gpu/layout.ts';
import { DEFAULT_LOOK, type Pops } from '../gpu/look.ts';
import { COMMON, bind, computeProgram, shaderText } from '../gpu/programs.ts';
import { cross, dot, minus, times, unit } from '../vectors.ts';
import { HIGHEST_LAND, RADIUS, buildGround } from '../world/ground.ts';
import { lookingSoon } from '../world/looking.ts';
import { VISITS, gaze } from '../world/places.ts';
import { afarChecks } from './afar.ts';
import { makeAgain, openTwins } from './again.ts';
import { approachChecks } from './approach.ts';
import { backwardsOverGround } from './backwards.ts';
import { Behind } from './behind.ts';
import { borderChecks } from './borders.ts';
import { boulderChecks } from './boulders.ts';
import { burrowChecks } from './burrow.ts';
import { strokeChecks } from './strokes.ts';
import { brokenChecks } from './broken.ts';
import { shadowChecks } from './shadows.ts';
import { timberChecks } from './timber.ts';
import { impactChecks } from './impacts.ts';
import { dugChecks } from './dug.ts';
import { collapseChecks } from './collapse.ts';
import { compare, hung, liftStones, missed, picture, remake, settle, truthAt } from './exact.ts';
import { crackChecks } from './cracks.ts';
import { crowdedChecks } from './crowded.ts';
import { faceChecks } from './faces.ts';
import { flightChecks } from './flight.ts';
import type { Check } from './hands.ts';
import { hullHoldsTight } from './hull.ts';
import { lightChecks } from './light.ts';
import { limbChecks } from './limbs.ts';
import { orbitChecks } from './orbit.ts';
import { plainAsFull } from './plainly.ts';
import { plainRocks, rockChecks } from './rocks.ts';
import { screeChecks } from './scree.ts';
import { bandChecks } from './bands.ts';
import { lumpChecks } from './lumps.ts';
import { apart } from './meet.ts';
import { seatChecks } from './seats.ts';
import { snowChecks } from './snow.ts';
import { treeHolds } from './tree.ts';
import { count, dice, idle, must, pause, read } from './tools.ts';
import { untouchedChecks } from './untouched.ts';
import { upscaleChecks } from './upscale.ts';
import { wavesOf } from './waves.ts';

/** `only`: what was asked for by name. */
export async function groundChecks(gpu: Gpu, renderer: Renderer, check: Check, only: string | undefined): Promise<void> {
    const ground = await buildGround(gpu, undefined, true);
    await renderer.setScene(ground);
    const camera = new Camera();
    camera.round = true;
    renderer.round = true;
    /** Stands the camera over a place on the world and turns its gaze: to the side, and up or down. `from`: so high over the sea nothing stands in the way yet. */
    const stand = async (place: Vec3, above: number, side: number, pitch: number, from = HIGHEST_LAND): Promise<void> => {
        const up = unit(place);
        let depth = NaN;
        renderer.onFeet = (_, h) => { depth = h[12]!; };
        // From far up the ground is known to a few metres only. So down in steps.
        let high = RADIUS + from;
        for (const next of [2000, 150, 12, above]) {
            renderer.feet = { at: times(up, high), down: times(up, -1) };
            camera.look(times(up, high), [0, 0, 0]);
            renderer.deep = next;
            await settle(gpu, renderer, ground, camera);
            await pause(60);
            must(Number.isFinite(depth) && depth > -1e8, 'no ground found under this place');
            // A shelf or trench can be kilometres below the reference sphere.
            // The ray measures the ground directly, including below sea level.
            high += depth + next;
        }
        renderer.feet = null;
        renderer.onFeet = null;
        renderer.deep = Math.max(0.1, above);
        // Looking straight down inherits the previous test's bearing. Start each route the same way.
        const eye = times(up, high), direction = gaze({ at: up });
        camera.look(eye, eye.map((v, i) => v + direction[i]!) as Vec3);
        camera.pitch = pitch;
        camera.turn(side);
    };
    const views: [string, Vec3, number, number, number, number?][] = [       // name, place, metres up, side, pitch, and a roll in free flight
        ['standing on sand', VISITS.dunes.at, 1.7, 0.4, -0.05],
        ['looking at your feet', [0.2, 0.6, -0.8], 1.7, 1.0, -1.1],
        ['ground at a shallow angle', [0.2, 0.6, -0.8], 0.5, 2.5, -0.04],
        ['in the hills', [-0.2, 0.35, -0.9], 1.7, 4.0, 0.05],
        ['from 60 m up', [0.25, 0.4, -0.9], 60, 1.2, -0.5],
        ['from orbit', [0.1, 0.5, -0.85], 9e6, 0, -1.57],
        ['mountains from 2 km up', VISITS.alps.at, 2000, 0.5, -0.2],
        ['flying freely with a wing down', [-0.2, 0.35, -0.9], 9, 4.0, -0.2, 1.1],
    ];
    for (const [name, place, above, side, pitch, roll] of views) {
        await check(`Ground against the exact picture, ${name}`, async () => {
            camera.flight = roll ? 'free' : 'level';
            await stand(place, above, side, pitch);
            camera.roll(roll ?? 0);
            await settle(gpu, renderer, ground, camera);
            const m = await compare(gpu, renderer, ground, camera);
            must(m.solid > 50_000, `only ${m.solid} ground pixels, the check proves nothing`);
            // Flat discs may stick out by a few pixels where a ridge meets the sky.
            // Between two stones a sliver of the ground behind may go either way; the sky never.
            const good = m.through === 0 && m.holes <= m.solid * 3e-5 && m.spilled <= m.solid * 1e-4;
            const text = `${m.text}; surface left out in ${missed.cut} of ${count(missed.empty)} empty bricks, at most ${missed.deepest.toFixed(2)} cells`;
            if (!good) m.keep(name);
            // A stone made while the ground beside it was not yet there stands on an estimate. Once that ground has come,
            // it may reach half a cell into a brick that was left empty.
            const whole = missed.cut === 0 || (missed.cut <= missed.empty * 1e-4 && missed.deepest < 0.5);
            must(good && whole && missed.lost === 0, `${text}, ${missed.lost} lists of stones ran over`);
            return text;
        });
    }
    camera.flight = 'level';
    await check('The hull leaves out only faces that nobody can see', async () => {
        const said: string[] = [];
        for (const [name, place, above, side, pitch] of [views[0]!, views[3]!, views[4]!]) {
            await stand(place, above, side, pitch);
            await settle(gpu, renderer, ground, camera);
            const t = await hullHoldsTight(renderer, ground, camera.view(), (buffer, bytes) => read(gpu, buffer, bytes));
            const text = `${name}: ${count(t.cubes)} cubes of ${count(t.bricks)} bricks, ${count(t.drawn)} faces drawn, ${count(t.hidden)} left out, ${count(t.spare)} drawn for nothing`;
            must(t.cubes > 5000 && t.hidden > t.drawn, `${text}: the check proves nothing`);
            must(t.holes === 0 && t.loose === 0, `${text}; ${t.holes} faces neither drawn nor hidden, ${t.loose} blocks where the ground is not solid`);
            said.push(text);
        }
        return `${said.join('; ')}; none missing`;
    });
    // Regression view for sky leaks along cliff beds and a jagged silhouette.
    await check('Ground against the exact picture, where beds cut holes', async () => {
        const said: string[] = [];
        let good = true;
        try {
            // The smaller reference also searches bricks without splats. Repeat at 1440p to catch narrow gaps.
            for (const [width, height, lift] of [[800, 450, false], [2560, 1440, false], [800, 450, true]] as const) {
                liftStones(lift);
                renderer.resize(width, height);
                // Reacquire height from the field each time. The 1.1 camera is now inside a cliff.
                const face = VISITS.sandstone;
                await stand(face.at, 2, 0, 0);
                const heading = gaze(face);
                camera.look(camera.eye, camera.eye.map((v, k) => v + heading[k]!) as Vec3);
                camera.pitch = 0.046;
                renderer.deep = 2;
                await settle(gpu, renderer, ground, camera);
                const m = await compare(gpu, renderer, ground, camera);
                if (lift) {
                    said.push(`with every stone lifted off the ground ${hung.hanging} of ${count(hung.stones)} hang`);
                    good &&= hung.hanging > hung.stones * 0.5;
                    continue;
                }
                // Two pixels of sky may show at the tip of a thin spire, where a bit of ground a cell or two wide hangs
                // free of the rest in the exact picture too: those detached bits are a question of their own.
                const ok = m.through <= 2 && m.holes <= m.solid * 3e-5 && missed.cut <= missed.empty * 1e-4;
                if (!ok) m.keep(`beds cut holes ${width}`);
                good &&= ok;
                said.push(`${width} wide: ${m.text}, ${m.through} with sky through; surface left out in ${missed.cut} of ${count(missed.empty)} empty bricks, at most ${missed.deepest.toFixed(2)} cells; `
                    + `${hung.hanging} of ${count(hung.stones)} stones hang in the air, by up to ${hung.widest.toFixed(1)} cells; `
                    + `late ${renderer.drawn.late} of ${renderer.drawn.pages} pages (worst ${renderer.drawn.worst}), waiting ${ground.stats.waiting}, store ${(100 * ground.stats.full).toFixed(0)} % full, ${JSON.stringify(ground.stats)}`);
            }
        } finally { renderer.resize(800, 450); liftStones(false); }
        must(good, said.join('; '));
        return said.join('; ');
    });
    await check('Strata ledges keep their detail, hide their hull and leave nothing in the sky', async () => {
        const nodeLayout = structLayout(shaderText('forest'), 'Node');
        const rootCell = constant(shaderText('field'), 'ROOT_CELL'), chunkSize = constant(COMMON, 'CHUNK');
        const levelAt = nodeLayout.fields['level']!.offset / 4, nodeWords = nodeLayout.size / 4;
        const pageMetaModule = gpu.device.createShaderModule({
            code: `${COMMON}\n@group(0) @binding(0) var<storage, read> pages : array<Page>;\n@group(0) @binding(1) var<storage, read_write> out : array<vec2u>;\n`
                + `@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id : vec3u) {\n`
                + `    if (id.x < arrayLength(&pages)) { out[id.x] = vec2u(pages[id.x].owner, bitcast<u32>(pages[id.x].uneven)); }\n}`,
        });
        const pageMetaProgram = await gpu.device.createComputePipelineAsync({ layout: 'auto', compute: { module: pageMetaModule, entryPoint: 'main' } });
        const pageMetaOut = gpu.device.createBuffer({ size: ground.pageCount * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        const readPageMeta = async (): Promise<{ owners: Uint32Array; unevens: Float32Array }> => {
            const encoder = gpu.device.createCommandEncoder(), pass = encoder.beginComputePass();
            pass.setPipeline(pageMetaProgram);
            pass.setBindGroup(0, bind(gpu, pageMetaProgram, ground.pages, pageMetaOut));
            pass.dispatchWorkgroups(Math.ceil(ground.pageCount / 64));
            pass.end();
            gpu.device.queue.submit([encoder.finish()]);
            const buf = await read(gpu, pageMetaOut);
            return { owners: new Uint32Array(buf), unevens: new Float32Array(buf) };
        };
        const skyIslands = (mask: Uint8Array, w: number, h: number): number => {
            const visited = new Uint8Array(mask.length), stack: number[] = [];
            let islands = 0;
            for (let start = 0; start < mask.length; start++) {
                if (!mask[start] || visited[start]) continue;
                visited[start] = 1;
                stack.push(start);
                let pixels = 0, lowestY = 0;
                while (stack.length > 0) {
                    const o = stack.pop()!, x = o % w, y = Math.floor(o / w);
                    pixels++;
                    if (y > lowestY) lowestY = y;
                    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                        if ((dx === 0 && dy === 0) || x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) continue;
                        const next = o + dx + dy * w;
                        if (mask[next] && !visited[next]) { visited[next] = 1; stack.push(next); }
                    }
                }
                if (pixels >= 6 && lowestY < h * 0.45) islands++;
            }
            return islands;
        };
        const atShare = (values: number[], share: number): number => {
            const sorted = [...values].sort((a, b) => a - b);
            return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? NaN;
        };
        const said: string[] = [];
        const ledgeRatios: number[] = [], cragPages = new Map<number, number>(), smoothPages = new Map<number, number>();
        let floating = 0, detectorFound = 0, good = true;
        const wasEye: Vec3 = [...camera.eye], wasAhead = camera.view().ahead, wasDeep = renderer.deep;
        try {
            renderer.resize(1600, 900);
            for (const [name, above, pitch] of [['sandstone', 35, -0.22], ['limestone', 55, -0.32], ['cliff', 165, -0.16], ['green', 195, -0.32]] as const) {
                const place = name === 'cliff' ? VISITS.ribs : VISITS[name];
                await stand(place.at as unknown as Vec3, above, 0, 0);
                const way = gaze(place);
                camera.look(camera.eye, camera.eye.map((v, k) => v + way[k]!) as Vec3);
                camera.pitch = pitch;
                await settle(gpu, renderer, ground, camera);
                const m = await compare(gpu, renderer, ground, camera);
                const whole = missed.cut === 0 || (missed.cut <= missed.empty * 2e-4 && missed.deepest < 0.5);
                const ok = m.solid > 400_000 && m.through <= 2 && m.holes <= m.solid * 3e-5 && m.wrongDepth <= m.solid * 3e-4
                    && whole && m.colour < 3.0;
                if (!ok) m.keep(`strata-${name}`);
                good &&= ok;

                const w = renderer.width, h = renderer.height, view = camera.view(), up = unit(camera.eye);
                const focal = 0.5 * h / Math.tan(0.5 * view.fov);
                const seenBuf = await read(gpu, renderer.seen!), seenU = new Uint32Array(seenBuf), seenF = new Float32Array(seenBuf);
                const table = new Uint32Array(await read(gpu, ground.table));
                const nodes = new Uint32Array(await read(gpu, ground.ground!.nodes));
                const { owners, unevens } = await readPageMeta();

                const mask = new Uint8Array(w * h);
                for (let o = 0; o < w * h; o++) if (seenU[2 * o + 1]! !== 0) mask[o] = 1;
                const islands = skyIslands(mask, w, h);
                floating += islands;
                if (!detectorFound) {
                    const copy = mask.slice();
                    for (let y = 12; y < 80 && !detectorFound; y += 4) for (let x = 12; x < w - 16 && !detectorFound; x += 4) {
                        let clear = true;
                        for (let dy = -2; dy <= 5; dy++) for (let dx = -2; dx <= 5; dx++) if (copy[(y + dy) * w + x + dx]) clear = false;
                        if (!clear) continue;
                        for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) copy[(y + dy) * w + x + dx] = 1;
                        detectorFound = skyIslands(copy, w, h) - islands;
                    }
                }

                const pointAt = (x: number, y: number): Vec3 | null => {
                    const near = seenF[2 * (y * w + x) + 1]!;
                    if (!(near > 0)) return null;
                    const z = 1 / near, rx = (x + 0.5 - 0.5 * w) / focal, ry = (0.5 * h - y - 0.5) / focal;
                    return [
                        z * (view.ahead[0] + rx * view.right[0] + ry * view.up[0]),
                        z * (view.ahead[1] + rx * view.right[1] + ry * view.up[1]),
                        z * (view.ahead[2] + rx * view.right[2] + ry * view.up[2]),
                    ];
                };

                for (let y = 2; y < h - 2; y += 2) for (let x = 2; x < w - 2; x += 2) {
                    const o = y * w + x;
                    if (seenU[2 * o + 1]! === 0) continue;
                    const id = seenU[2 * o]! & 0x7fffffff;
                    if ((id & 0x40000000) !== 0) continue;
                    const page = table[Math.floor(id / chunkSize)]!;
                    const level = nodes[page * nodeWords + levelAt]!;
                    const owner = owners[2 * page]!;
                    const uneven = unevens[2 * page + 1]!;
                    const p = pointAt(x, y)!;
                    const away = Math.hypot(...p);
                    const ratio = (rootCell / 2 ** level) * focal / (away * renderer.look.detail);

                    if ((name === 'cliff' || name === 'green') && away > 180 && level >= 13 && level <= 18) {
                        const asks = owner >>> 28;            // `worth_word`, forest.wgsl: 3 for ground that is steep and bare for two thirds, of the 1.13 times that `CRAG_NEED` gives
                        if (asks >= 3) cragPages.set(page, Math.max(cragPages.get(page) ?? 0, ratio));
                        else if (asks === 0) smoothPages.set(page, Math.max(smoothPages.get(page) ?? 0, ratio));
                    }
                    if (name === 'cliff' || name === 'green' || uneven < 0.38 || -dot(unit(p), up) > 0.72) continue;
                    const px0 = pointAt(x - 1, y), px1 = pointAt(x + 1, y), py0 = pointAt(x, y - 1), py1 = pointAt(x, y + 1);
                    if (!px0 || !px1 || !py0 || !py1) continue;
                    const z = 1 / seenF[2 * o + 1]!;
                    if ([px0, px1, py0, py1].some((q) => Math.abs(dot(q, view.ahead) - z) > 0.03 * z)) continue;
                    let n = cross(minus(px1, px0), minus(py0, py1));
                    const len = Math.hypot(...n);
                    if (len < 1e-9) continue;
                    n = times(n, (dot(n, p) > 0 ? -1 : 1) / len);
                    if (dot(n, up) > 0.78) ledgeRatios.push(ratio);
                }
                said.push(`${name}: ${m.holes} holes (${m.through} sky), ${m.wrongDepth} too near, colour ${m.colour.toFixed(1)}, cut ${missed.cut}/${count(missed.empty)}, ${islands} sky lumps`);
            }
        } finally {
            pageMetaOut.destroy();
            camera.look(wasEye, wasEye.map((v, k) => v + wasAhead[k]!) as Vec3);
            renderer.deep = wasDeep;
            renderer.resize(800, 450);
        }
        const ledgeP95 = atShare(ledgeRatios, 0.95), cragP90 = atShare([...cragPages.values()], 0.90), smoothP90 = atShare([...smoothPages.values()], 0.90);
        const text = `${said.join('; ')}; ${count(ledgeRatios.length)} ledge-top samples, 95 % under ${ledgeP95.toFixed(2)} of detail; `
            + `far strata pages (${cragPages.size}) 90 % under ${cragP90.toFixed(2)} against ${smoothP90.toFixed(2)} on smooth slopes (${smoothPages.size}); `
            + `detector found ${detectorFound}`;
        must(good && floating === 0 && detectorFound === 1 && ledgeRatios.length > 200 && ledgeP95 <= 1.12
            && cragPages.size > 100 && cragP90 <= 1.12 && cragP90 < smoothP90 * 0.78, text);
        return text;
    });
    await check('While the eye is still the picture is still', async () => {
        renderer.resize(2560, 1440);
        const said: string[] = [];
        try {
            for (const above of [1.7, 40]) {
                await stand([0.2, 0.6, -0.8], above, 0.5, -0.2);
                await settle(gpu, renderer, ground, camera);
                renderer.moving = false;
                const seen = new Set<number>(), made = ground.stats.made;
                for (let i = 0; i < 400; i++) {
                    renderer.frame(camera.view(), null);
                    if (i % 2 === 1) await idle(gpu);
                    if (i > 60) seen.add(renderer.drawn.splats);
                }
                said.push(`${above} m up: ${seen.size} different numbers of splats in 340 frames, ${ground.stats.made - made} families made, store ${(100 * ground.stats.full).toFixed(0)} % full`);
                must(seen.size === 1, said.join('; '));
            }
        } finally {
            renderer.moving = true;
            renderer.resize(800, 450);
        }
        return said.join('; ');
    });
    /** Of the ground on screen: how much was taken for hidden, and how much is too coarse because of it. */
    const takenForHidden = async (): Promise<{ hidden: number; coarse: number; behind: number }> => {
        const program = await computeProgram(gpu, 'check-hidden');
        const tally = gpu.device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        const encoder = gpu.device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(program);
        pass.setBindGroup(0, bind(gpu, program, renderer.uniform, ground.ground!.nodes, ground.pages, renderer.seen!, ground.table, tally));
        pass.dispatchWorkgroups(Math.ceil(renderer.width / 8), Math.ceil(renderer.height / 8));
        pass.end();
        gpu.device.queue.submit([encoder.finish()]);
        const [all, hidden, coarse, behind] = new Uint32Array(await read(gpu, tally));
        tally.destroy();
        return { hidden: hidden! / all!, coarse: coarse! / all!, behind: behind! / all! };
    };
    await check('A sudden zoom sharpens the ground on screen first', async () => {
        const { fov } = camera;
        const { moving } = renderer;
        renderer.resize(1920, 1080);
        try {
            await stand([0.2, 0.6, -0.8], 60, 0, -0.5);
            await settle(gpu, renderer, ground, camera);
            camera.pitch = -0.85;
            camera.fov = 2 * Math.atan(Math.tan(fov / 2) / 8);
            renderer.moving = false;
            // Look at the splats that actually won pixels, including ground the skyline thought was hidden.
            // Waiting for the whole queue to clear would miss the transition.
            for (let i = 0; i < 20; i++) {
                renderer.frame(camera.view(), null);
                await idle(gpu);
            }
            const { behind } = await takenForHidden();
            const report = `after 20 frames at 8×, ${(100 * behind).toFixed(2)} % of ground pixels over 1.25 times target cell size`;
            must(behind < 0.05, report);
            return report;
        } finally {
            camera.fov = fov;
            renderer.moving = moving;
            renderer.resize(800, 450);
        }
    });
    await check('The skyline hides nothing that can be seen', async () => {
        renderer.resize(2560, 1440);
        const said: string[] = [];
        try {
            for (const [above, side, pitch] of [[1.7, 0.5, -0.1], [1.7, 3, 0], [100, 0.5, -0.15], [2000, 0.5, -0.2], [2000, 1.6, -0.15], [2000, 1.6, -0.15], [2000, 1.6, -0.15], [400, 1, -0.1]] as const) {
                await stand([0.2, 0.6, -0.8], above, side, pitch);
                await settle(gpu, renderer, ground, camera);
                const { hidden, coarse } = await takenForHidden();
                said.push(`${above} m up: ${(100 * hidden).toFixed(2)} % of the ground seen was taken for hidden, ${(100 * coarse).toFixed(2)} % is too coarse for it, store ${(100 * ground.stats.full).toFixed(0)} % full`);
                must(hidden < 0.01 && coarse < 0.001, said.join('; '));
            }
        } finally { renderer.resize(800, 450); }
        return said.join('; ');
    });
    // A rock of a hundred metres that leans out over the snow, 4,566 m up. The ground under it can be seen though
    // rock stands higher in the same direction, and an eye that flies under it has ground above and below.
    // From the start towards the snowy range.
    const MOUNTAINS: Vec3 = [-0.62, 0.45, 0.18];
    // The ceiling of the red rock span. The 1.1 overhang is buried under the new mountains.
    const LEANING: Vec3 = [658273.197, -2331656.379, 5895398.543];
    const MARL: Vec3 = [1230440.8, 3758763.2, -5000556.1];
    const under = (turn: number, away: number, lower: number): Vec3 => {
        const up = unit(LEANING);
        const e1 = unit([0, 0, 1].map((v, k) => v - up[k]! * up[2]) as Vec3);
        const e2: Vec3 = [up[1] * e1[2] - up[2] * e1[1], up[2] * e1[0] - up[0] * e1[2], up[0] * e1[1] - up[1] * e1[0]];
        return LEANING.map((v, k) => v + (e1[k]! * Math.cos(turn) + e2[k]! * Math.sin(turn)) * away - up[k]! * lower) as Vec3;
    };
    const tools = {
        gpu, renderer, ground, camera, check, must, stand, under, leaning: LEANING, read: (buffer: GPUBuffer, bytes?: number) => read(gpu, buffer, bytes),
        settle: () => settle(gpu, renderer, ground, camera), idle: () => idle(gpu),
    };
    await check('Ground under an overhang is as sharp as any', async () => {
        renderer.resize(2560, 1440);
        const said: string[] = [];
        let good = true;
        try {
            for (const [turn, away, lower] of [[0, 170, 30], [0, 70, 45], [4.7, 170, 30], [5.5, 60, 50]] as const) {
                renderer.deep = 20;
                camera.look(under(turn, away, lower), LEANING);
                await settle(gpu, renderer, ground, camera);
                const { hidden, coarse } = await takenForHidden();
                good &&= hidden < 0.01 && coarse < 0.001;
                said.push(`${away} m away: ${(100 * hidden).toFixed(2)} % taken for hidden, ${(100 * coarse).toFixed(2)} % too coarse for it`);
            }
            must(good, said.join('; '));
        } finally { renderer.resize(800, 450); }
        return said.join('; ');
    });
    // Stones are set on the ground one level before their own, and the ground may change under them after that.
    await check('No stone hangs in the air', async () => {
        renderer.resize(1600, 900);
        const said: string[] = [];
        let all = 0, hanging = 0, beyond = 0;
        try {
            const roll = dice(11);
            const places: [string, Vec3, number, number, number, number?][] = views.filter(([, , above]) => above < 100);
            for (let n = 0; n < 16; n++) {
                const p: Vec3 = [0.9 * (roll() - 0.5), 0.3 + 0.5 * roll(), -0.5 - 0.5 * roll()];
                places.push([`rocky place ${n}`, p, 1.7 + 30 * roll() ** 2, roll() * 6.3, -0.1 - 0.5 * roll()]);
            }
            for (const [name, place, above, side, pitch] of places) {
                await stand(place, above, side, pitch);
                await settle(gpu, renderer, ground, camera);
                (await remake(gpu, renderer, ground)).destroy();
                all += hung.stones;
                hanging += hung.hanging;
                beyond += hung.beyond;
                if (hung.hanging > 0) said.push(`${name}: ${hung.hanging} of ${count(hung.stones)}, by up to ${hung.widest.toFixed(1)} cells`);
            }
            for (const [turn, away, lower] of [[0, 120, 50], [2, 60, 70], [4, 90, 40]] as const) {
                camera.look(under(turn, away, lower), LEANING);
                renderer.deep = 20;
                await settle(gpu, renderer, ground, camera);
                (await remake(gpu, renderer, ground)).destroy();
                all += hung.stones;
                hanging += hung.hanging;
                beyond += hung.beyond;
                if (hung.hanging > 0) said.push(`under the leaning rock ${turn}: ${hung.hanging} of ${count(hung.stones)}, by up to ${hung.widest.toFixed(1)} cells`);
            }
        } finally { renderer.resize(800, 450); }
        const text = `${hanging} of ${count(all)} stones hang in the air${said.length ? `: ${said.join('; ')}` : ''}; ${beyond} reach beyond the ball they are looked for in`;
        must(all > 10_000 && hanging === 0 && beyond === 0, text);
        return text;
    });
    await check('The hole test can see holes', async () => {
        renderer.look.radius = 0.5;
        renderer.look.closing = false;
        try {
            const m = await compare(gpu, renderer, ground, camera);
            must(m.holes > 100, `splats half as wide, gaps left open, and still only ${m.holes} holes`);
            return `${m.holes} found when splats are half as wide and gaps stay open`;
        } finally {
            renderer.look.radius = 1.1;
            renderer.look.closing = true;
        }
    });
    await check('Turning right round and back finds the ground ready', async () => {
        renderer.resize(2560, 1440);         // the real size: in a small picture everything fits in the store
        await stand([0.2, 0.6, -0.8], 1.7, 0, -0.1);
        await settle(gpu, renderer, ground, camera);
        let worst = 0, late = 0, drawn = 0, open = 0, over = 0;
        // Frames of a 120 Hz screen, and the gaze's speed smoothed as the camera smooths it: the app looks a quarter
        // of a second ahead of a turning head, and so does this.
        const swing: Vec3 = [0, 0, 0];
        for (let i = 0; i < 240; i++) {                   // half a turn in 60 frames, back, and again
            const before = camera.view().ahead;
            camera.turn((Math.floor(i / 60) % 2 === 0 ? 1 : -1) * Math.PI / 60);
            const ahead = camera.view().ahead;
            for (let k = 0; k < 3; k++) swing[k]! += ((ahead[k]! - before[k]!) * 120 - swing[k]!) / 6;
            renderer.soon = { eye: camera.eye, ahead: lookingSoon(ahead, swing) };
            renderer.frame(camera.view(), null);
            await idle(gpu);
            worst = Math.max(worst, renderer.drawn.worst);
            if (renderer.drawn.worst > 2.2) over++;
            late += renderer.drawn.late;
            drawn += renderer.drawn.pages;
            open += renderer.meter.open;
        }
        renderer.soon = null;
        renderer.resize(800, 450);
        const report = `at most ${worst.toFixed(2)} times too coarse, over 2.2 in ${over} of 240 pictures, ${(100 * late / drawn).toFixed(2)} % of bricks late, ${open} gaps left open, store ${(100 * ground.stats.full).toFixed(0)} % full, cells ${ground.stats.strain.toFixed(2)} times larger, keep ${ground.stats.keep.toFixed(2)}`;
        // A few bricks behind a hill may be found wanting when the skyline moves. How coarse the worst of 15 million is, is chance, and no
        // measure: done six times in a row it went from 2.1 to 3.9 times before there was a spade, and to 4.3 since, each time for about ten bricks in a tenth to a fifth of the pictures. On the first go it is none to eleven pictures.
        must((over <= 24 || late < drawn * 0.001) && late < drawn * 0.06 && open === 0, report);
        return report;
    });
    await afarChecks(tools);
    await collapseChecks(tools);
    await orbitChecks(tools);
    await check('Coarse ground at your feet is covered', async () => {
        await stand(VISITS.pasture.at, 150, 0.7, -1.2);
        await settle(gpu, renderer, ground, camera);
        renderer.look.build = 0;                // nothing finer comes, as when you arrive too fast
        renderer.resize(2560, 1440);
        const reports: string[] = [];
        try {
            for (const [above, pitch] of [[0.5, -0.1], [0.5, -1.2], [1.7, -0.6]] as const) {
                camera.eye = times(camera.up, Math.hypot(...camera.eye) - 150 + above);
                camera.pitch = pitch;
                for (let i = 0; i < 8; i++) { renderer.frame(camera.view(), null); await idle(gpu); }
                const m = await compare(gpu, renderer, ground, camera);
                // Gap closing would hide a lost splat, so it is judged without as well.
                renderer.look.closing = false;
                const bare = await compare(gpu, renderer, ground, camera);
                renderer.look.closing = true;
                await pause(60);
                const { wide } = renderer.drawn;
                reports.push(`${above} m up: ${m.holes} holes (${m.through} to the sky), ${bare.holes} before closing, in ${m.solid.toLocaleString('en-GB')} pixels, ${m.wrongDepth} too near, ${wide} wide splats`);
                camera.eye = times(camera.up, Math.hypot(...camera.eye) + 150 - above);
                // Half a metre above ground made for 150 m, some stones are a few splats. Without wide.wgsl it is 0.5 %.
                // At a sharp ledge such a splat, as wide as a hand, rounds off the rim by a few pixels.
                must(m.through < m.solid * 3e-5 && m.holes < m.solid * 5e-4 && bare.holes < m.solid * 1e-3 && (wide > 20 || above > 1), reports.join('; '));
            }
        } finally {
            renderer.look.build = DEFAULT_LOOK.build;
            renderer.look.closing = true;
            renderer.resize(800, 450);
        }
        return reports.join('; ');
    });
    // Kneeling, with every line of a large screen: the only place where the two finest levels are drawn. This store cannot hold all
    // that so many lines ask for out of view as well, so it never settles: what is in view has to be there.
    await check('Every wave of the ground\'s colour is there at every level', async () => {
        await stand([0.2, 0.6, -0.8], 0.35, 0.7, -0.8);
        // Crystals, lichen and frayed edges follow the same waves, some on purpose more than others.
        const again = plainRocks(ground);
        renderer.resize(3840, 2160);
        renderer.moving = false;
        try {
            let there = 0;
            for (let i = 0; i < 600 && there < 24; i++) {
                renderer.frame(camera.view(), null);
                await idle(gpu);
                there = i > 24 && renderer.drawn.late === 0 ? there + 1 : 0;
            }
            must(there >= 24, `${renderer.drawn.late} bricks in view are still late`);
            const levels = (await wavesOf(gpu, renderer.uniform, ground)).filter((l) => l.splats > 4000);
            const all = levels.flatMap((l) => l.shares).filter((v): v is number => v !== null).sort((a, b) => a - b);
            const middle = all[all.length >> 1]!;
            const report = `${levels.length} levels up to ${levels.at(-1)!.level}, share of each wave against the middle one, from 4 mm up: `
                + levels.map((l) => `${l.level}: ${l.shares.map((v) => (v === null ? '-' : (v / middle).toFixed(2))).join(' ')}`).join('; ');
            must(levels.at(-1)!.level === 29 && all.every((v) => v > 0.5 * middle && v < 1.6 * middle), report);
            return report;
        } finally {
            again();
            renderer.moving = true;
            renderer.resize(800, 450);
        }
    });
    await flightChecks(tools, { towards: MOUNTAINS, only });
    await check('After all that flying every brick still knows its family', () => treeHolds(gpu, ground));
    // A field is let go and made again, and what stands on the first one must fit what is made from the second.
    await check('Fields made again are the same to the bit', async () => {
        // The old boulder site is now a marl wall. Retain that field comparison
        // and exercise the omission control on the surveyed moraine as well.
        await stand(MARL, 1.7, 0.7, -0.4);
        await settle(gpu, renderer, ground, camera);
        const old = await makeAgain(gpu, ground), oldBare = await makeAgain(gpu, ground, 'no stones');
        await stand(VISITS.pasture.at, 1.7, 0.7, -0.4);
        await settle(gpu, renderer, ground, camera);
        const a = await makeAgain(gpu, ground), bare = await makeAgain(gpu, ground, 'no stones');
        // As a fast flight sets out, much is dropped and much asked for again in the same frames. Two fields were made into one place then,
        // and slabs of other ground stood in a meadow.
        const flown = { bricks: 0, wrong: 0 };
        const twins = await openTwins(gpu, ground);
        for (let side = 0; side < 4; side++) {
            await stand([0.2, 0.6, -0.8], 12, 0.7 + side * Math.PI / 2, -0.3);
            renderer.resize(2560, 1440);
            await settle(gpu, renderer, ground, camera);
            const walker = new Behind();
            renderer.onFeet = (from, heights, probes) => walker.hear(from, heights, probes);
            camera.guide = (_, wish, seconds) => walker.guide(camera, wish, seconds);
            camera.halt = () => walker.halt(camera);
            camera.speed = 2000;
            for (const key of ['KeyW', 'ShiftLeft']) camera.held.add(key);
            try {
                for (let i = 0; i < 30; i++) {
                    camera.step(1 / 60);
                    walker.step(camera, renderer, 1 / 60);
                    renderer.frame(camera.view(), null);
                    twins.look();
                    await idle(gpu);
                }
            } finally {
                camera.held.clear();
                camera.guide = camera.halt = null;
                renderer.feet = null;
                renderer.onFeet = null;
                renderer.soon = null;
                renderer.speed = [0, 0, 0];
                renderer.resize(800, 450);
            }
            const after = await makeAgain(gpu, ground);
            flown.bricks += after.bricks;
            flown.wrong += after.wrong;
        }
        const sent = await twins.count();
        const report = `marl ${count(old.bricks)} fields, ${old.wrong} different (${oldBare.wrong} without stones), ${old.lost} lost; moraine ${count(a.bricks)} fields made again, ${count(a.wrong)} of them different, in ${count(a.words)} words (${count(bare.wrong)} with their stones left out); `
            + `${a.most} stones on one brick, ${a.lost} lost for want of room; as a fast flight sets out ${count(flown.wrong)} of ${count(flown.bricks)} different, `
            + `and of ${count(sent.fields)} made on the way ${count(sent.twins)} went into the place of another`;
        must(old.bricks > 1000 && old.words === 0 && old.lost === 0 && a.bricks > 1000 && a.words === 0 && bare.wrong > 20 && a.lost === 0 && flown.wrong === 0 && sent.fields > 1000 && sent.twins === 0, report);
        return report;
    });
    if (ground.fossil) await check('World tree branch filtering preserves the whole field', async () => {
        const { at, look, survey } = VISITS.canopy;
        const eye = times(at, RADIUS + survey.above);
        const ahead = gaze({ at, look });
        camera.look(eye, eye.map((v, i) => v + ahead[i]!) as Vec3);
        camera.pitch = survey.pitch;
        renderer.deep = survey.above;
        await settle(gpu, renderer, ground, camera);
        const all = await makeAgain(gpu, ground, 'all limbs');
        const report = `${count(all.bricks)} fields, ${all.words} different words, ${all.lost} stones lost`;
        must(all.bricks > 1000 && all.words === 0 && all.lost === 0, report);
        return report;
    });
    // Broken rock is worked out weight by weight, and two bricks that share a weight must come to the same: a step between them is a hole for good.
    await check('Two bricks side by side have the same ground where they touch', async () => {
        const said: string[] = [];
        let pairs = 0, steps = 0;
        for (const [name, at, above, yaw, pitch] of [['where the flights set out', [0.2, 0.6, -0.8], 12, 0.7, -0.3], ['the edge of a fault', [0.1960937, 0.5883214, -0.7844904], 8, 0.7, -0.4], ['mountains', MOUNTAINS, 40, 0.7, -0.3], ['marl', MARL, 1.7, 0.7, -0.4], ['boulder pasture', VISITS.pasture.at, 1.7, 0.7, -0.4]] as const) {
            await stand(at as Vec3, above, yaw, pitch);
            await settle(gpu, renderer, ground, camera);
            const { pairs: all, each } = await apart(gpu, ground, 0.25);
            const levels = new Map<number, number>();
            for (const a of each) levels.set(a.level, (levels.get(a.level) ?? 0) + 1);
            pairs += all; steps += each.length;
            said.push(`${name}: ${count(each.length)} of ${count(all)} pairs differ (${[...levels].sort((a, b) => a[0] - b[0]).map(([l, n]) => `level ${l}: ${n}`).join(', ')}), most by ${(each[0]?.step ?? 0).toFixed(2)} cells`
                + `${each.length ? `, at ${JSON.stringify(each[0])}` : ''}`);
        }
        // 13 in a hundred when each brick reckoned the outer two layers from its own far corners. 41 were left when a brick with a fault in it cut its beds by exact numbers and the one beside it by rounded ones, and where a boulder
        // stood up into a brick of nothing but air, which did not break it. A stone's seat is looked up when a brick is made, and the ground may have become finer in between: that much is let pass.
        must(pairs > 10_000 && steps <= 8, said.join('; '));
        return said.join('; ');
    });
    await check('Plain bricks are made as every other is, to the bit', async () => {
        const said: string[] = [];
        let good = true, landed = false, compared = 0;
        // Only deep soil reliably exercises the plain path. Keep enough fine bricks for the comparison when run on its own.
        renderer.resize(1280, 720);
        try {
            for (const name of ['rainforest', 'green', 'strand'] as const) {
                const place = VISITS[name].at as Vec3;
                await stand(place, 1.7, 0.7, -0.4);
                await settle(gpu, renderer, ground, camera);
                const a = await plainAsFull(gpu, ground);
                compared += a.plain - a.given;
                said.push(`${name} of ${count(a.plain)} bricks by the plain program ${count(a.given)} were given back; of the others ${count(a.field)} words of the fields and ${count(a.land)} of what is kept of the land differ`
                    + `${a.land ? `, the last of them word ${a.last - 1} of a \`Made\`` : ''} (given back by level: ${a.levels.map(([n, all, back]) => `${n} ${back}/${all}`).join(', ')})`);
                landed ||= a.landed;
                good &&= a.field === 0 && a.land === 0;
            }
        } finally { renderer.resize(800, 450); }
        must(good && landed && compared > 1000, `${said.join('; ')}${landed ? '' : '; nothing was kept of the land'}`);
        return said.join('; ');
    });
    await check('Detail slides in without a pop', async () => {
        const fall = async (slide: boolean, at: Vec3 = VISITS.pasture.at): Promise<{ middle: number; worst: number; single: number; largest: number }> => {
            renderer.look.slide = slide;
            await stand(at, 60, 0, -1.2);
            renderer.resize(2560, 1440);
            await settle(gpu, renderer, ground, camera);
            const seen: Pops[] = [];
            renderer.look.pops = true;
            renderer.onPops = (p) => { seen.push({ ...p }); };
            for (let i = 0; i < 300; i++) {              // 60 m down to 3 m, one per cent closer each frame
                const high = 60 * Math.pow(0.99, i + 1) - 60 * Math.pow(0.99, i);
                camera.eye = camera.eye.map((v, k) => v + camera.up[k]! * high) as Vec3;
                renderer.frame(camera.view(), null);
                await idle(gpu);
            }
            await pause(60);
            renderer.look.pops = false;
            renderer.look.slide = true;
            renderer.onPops = null;
            renderer.resize(800, 450);
            must(seen.length > 100, `only ${seen.length} frames measured`);
            const sorted = (of: (p: Pops) => number): number[] => seen.map(of).sort((a, b) => a - b);
            const patch = sorted((p) => p.patch), single = sorted((p) => p.p999), largest = sorted((p) => p.largest);
            return { middle: patch[patch.length >> 1]!, worst: patch.at(-1)!, single: single[single.length >> 1]!, largest: largest.at(-1)! };
        };
        const tell = (f: Awaited<ReturnType<typeof fall>>): string => `${f.middle} in the middle frame, ${f.worst} in the worst, the worst patch of all ${f.largest}, single pixels ${f.single}`;
        const slide = await fall(true);
        const step = await fall(false);
        // The earlier marl lookout straddles a contact. Marl dominates 24% of
        // the 128 m survey square. The old sandstone point no longer tests a border.
        const border = await fall(true, [0.9702639789540014, 0.08025757246376812, -0.2283561542997517]);
        const report = `99.9 % of patches change by at most ${tell(slide)}, of 255; switching at once ${tell(step)}; where rocks meet ${tell(border)}`;
        // Bare ground reads 2 and 4. Stones two or three pixels wide still change more than the 3 that were aimed at:
        // see docs/log.md, step 4. This holds what is reached.
        must(slide.middle <= 5 && slide.worst <= 9 && border.middle <= 5 && border.worst <= 9, report);
        must(step.worst > 1.5 * slide.worst, `${report}: the meter cannot tell them apart`);
        return report;
    });
    await approachChecks({ ...tools, truthAt: (places) => truthAt(gpu, renderer, ground, places) });
    await backwardsOverGround(tools);
    await rockChecks({
        ...tools,
        picture: async () => {
            const { light } = await picture(gpu, renderer.smoothed!), sum: Vec3 = [0, 0, 0];
            for (let i = 0; i < light.length; i += 4) for (let k = 0; k < 3; k++) sum[k]! += light[i + k]!;
            return sum.map((v) => 4 * v / light.length) as Vec3;
        },
    });
    await seatChecks({ ...tools, truthAt: (places) => truthAt(gpu, renderer, ground, places) });
    await bandChecks({ ...tools, truthAt: (places) => truthAt(gpu, renderer, ground, places) });
    await lumpChecks({ ...tools, truthAt: (places) => truthAt(gpu, renderer, ground, places) });
    await snowChecks(tools);
    await screeChecks(tools);
    // Exercise sky access alongside the direct sun cascades.
    const skyline = renderer.look.skyline;
    renderer.look.skyline = true;
    try {
        await lightChecks(tools);
        await shadowChecks(tools);
    } finally {
        renderer.look.skyline = skyline;
    }
    await upscaleChecks(tools);
    await dugChecks(tools);
    await untouchedChecks(tools);
    await brokenChecks(tools);
    await burrowChecks(tools);
    await strokeChecks(tools);
    await faceChecks(tools);
    await borderChecks(tools);
    await crackChecks(tools);
    await crowdedChecks(tools);
    await timberChecks(tools);
    await limbChecks(tools);
    await boulderChecks(tools);
    await impactChecks(tools);

    // Walks and turns with room for far too little, so that bricks are let go and made again all the time.
    await check('Turning with a full store leaves no holes', async () => {
        // Follow the same 800 m height sweep even where a new ridge now exceeds the old low point.
        const up = unit(VISITS.pasture.at);
        await stand(up, 1200, 0, -0.4);
        const centre = Math.hypot(...camera.eye);
        const small = await buildGround(gpu, { families: 2500, fields: 1075, chunks: 40000 }, true);
        await renderer.setScene(small);
        let open = 0, full = 0, strain = 0;
        try {
            for (let i = 0; i < 600; i++) {
                camera.turn(0.045);
                camera.eye = times(unit(camera.eye.map((v, k) => v + camera.heading[k]! * 8) as Vec3), centre + 400 * Math.sin(i * 0.02));
                renderer.frame(camera.view(), null);
                if (i % 2 === 1) await idle(gpu);
                if (i > 100) { open += renderer.meter.open; full = Math.max(full, small.stats.full); strain = Math.max(strain, small.stats.strain); }
            }
            must(full > 0.85, `the store was only ${(100 * full).toFixed(0)} % full, so nothing was let go`);
            await settle(gpu, renderer, small, camera);
            const m = await compare(gpu, renderer, small, camera);
            // The same rule as the ground against the exact picture: the sky never shows through, and a sliver of the ground
            // behind a ridge may go either way. Held at full detail, this store once settled with one such pixel at a far
            // ridge, 6 % deeper than the truth, with nothing late and nothing waiting.
            const good = m.through === 0 && m.holes <= m.solid * 3e-5 && m.spilled === 0 && open === 0;
            if (!good) m.keep('full store at rest');
            const report = `${open} gaps left open while turning, store ${(100 * full).toFixed(1)} % full, cells up to ${strain.toFixed(2)} times larger, keep ${small.stats.keep.toFixed(2)}; at rest ${m.holes} holes (${m.through} through to the sky) in ${count(m.solid)} ground pixels`;
            must(good, report);
            return `${report}; ${await treeHolds(gpu, small)}`;
        } finally {
            small.destroy();
        }
    });
    ground.destroy();
}
