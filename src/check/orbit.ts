/**
 * WHY: a world seen from orbit is a picture of all its ground at once, and whoever flies out compares it with what he has just left. So what somebody dug may not whiten the rest of it, the land round a very wide hole
 * keeps its colour, and nothing lies in shade because a chart is older than the way the eye has come since.
 */
import type { Vec3 } from '../camera.ts';
import { cross, plus, times, unit } from '../vectors.ts';
import { RADIUS } from '../world/ground.ts';
import { VISITS } from '../world/places.ts';
import type { Edit } from '../world/shapes.ts';
import { SNOW } from '../world/snow.ts';
import { picture, type Seen } from './exact.ts';
import { Patch, type Means } from './far.ts';
import type { Tools } from './light.ts';
import { pause, percent } from './tools.ts';

const OVER: Vec3 = [-0.8434, -0.3118, 0.4372];
const ACROSS = unit(cross(OVER, [0, 1, 0])), ALONG = unit(cross(ACROSS, OVER));
const FRAMES = 16;
const beside = (x: number, y: number): Vec3 => unit(plus(plus(unit(OVER), x, ACROSS), y, ALONG));

export async function orbitChecks({ gpu, renderer, ground, camera, check, must, settle, idle }: Tools): Promise<void> {
    const { edits } = ground, patch = await Patch.for(gpu, renderer);
    const through = async (): Promise<void> => {
        for (let frames = 0; edits.busy; frames++) {
            must(frames < 3000, 'a change never came into the picture');
            renderer.frame(camera.view(), null);
            await idle();
            await pause(frames < 200 ? 4 : 1);
        }
    };
    const dig = async (shapes: readonly Edit[]): Promise<void> => { edits.add(shapes); await through(); await settle(); };
    const back = async (): Promise<void> => { while (edits.canUndo) edits.undo(); await through(); };
    const from = async (km: number): Promise<void> => { camera.look(times(unit(OVER), km * 1000), [0, 0, 0]); renderer.deep = km * 1000 - RADIUS; await settle(); };

    // The other checks go without snow, and in a small picture.
    const was = { ...renderer.snow }, { plain } = renderer.look, { width, height } = renderer;
    Object.assign(renderer.snow, SNOW);
    renderer.look.plain = false;
    renderer.resize(1600, 900);
    await check('The world is as white from beyond the moon as from a low orbit, also with great holes in it', async () => {
        // From the furthest the whole world is a few dozen pixels, and what each of them hits is chance. So the eye turns by a quarter of a pixel from one picture to the next.
        const white = async (km: number): Promise<number> => {
            await from(km);
            const pixel = km * 1000 * Math.tan(camera.fov / 2) / (0.5 * renderer.height), eye = times(unit(OVER), km * 1000);
            let sum = 0, all = 0;
            for (let k = 0; k < FRAMES; k++) {
                camera.look(eye, plus(times(ACROSS, pixel * ((k % 4) / 4 - 0.375)), pixel * (Math.floor(k / 4) / 4 - 0.375), ALONG));
                renderer.frame(camera.view(), null);
                await idle();
                const m = await patch.means(ground, unit(OVER), 3.5e6);
                sum += m.white * m.count;
                all += m.count;
            }
            return sum / all;
        };
        const far = [12000, 40000, 160000, 600000], whole: number[] = [], dug: number[] = [];
        for (const km of far) whole.push(await white(km));
        // Beside the ground that is asked: what is white there must not hang on them.
        await dig([{ at: times(beside(0.9, 0.2), RADIUS), radius: 6e5, hold: 0.35, seed: 5 }, { at: times(beside(-0.2, 0.95), RADIUS), radius: 4e5, ground: true, seed: 7 }]);
        for (const km of far) dug.push(await white(km));
        await back();
        // Once somebody has dug as wide as a continent the largest bricks are always split (`top_split`, choose.wgsl). From 160,000 km several of their cells then fall on one pixel, and the highest of them wins.
        for (const [k, km] of far.entries()) must(Math.abs(dug[k]! - whole[k]!) < (km > 100000 ? 0.06 : 0.02), `${percent(dug[k]!)} white with holes far away, ${percent(whole[k]!)} without, from ${km} km`);
        must(Math.min(...whole) > 0.05, `only ${percent(Math.min(...whole))} white`);
        must(Math.max(...whole) - Math.min(...whole) < 0.08, `${whole.map((v) => percent(v)).join(', ')} white from ${far.join(', ')} km`);
        return `${whole.map((v) => percent(v)).join(', ')} from ${far.join(', ')} km, and ${dug.map((v) => percent(v)).join(', ')} with holes`;
    });
    await check('A snowy range is as white and as light from 3,200 km up as from 50', async () => {
        const { look } = renderer, { sun } = look, up = unit([0.1, 0.99, 0.05] as const), said: string[] = [];
        look.sun = unit(plus(times(up, 0.6), 0.8, unit(cross(up, [0, 0, 1]))));
        try {
            // The same ground from four times as far: of the nearer picture the whole piece, and of the wider one its middle.
            let nearer: Means | null = null;
            for (const km of [50, 200, 800, 3200]) {
                camera.look(times(up, RADIUS + 1000 * km), [0, 0, 0]);
                renderer.deep = 1000 * km;
                await settle();
                const same = await patch.means(ground, up, 30 * km), bright = (m: Means): number => m.light[0] + m.light[1] + m.light[2];
                if (nearer) {
                    must(Math.abs(same.white - nearer.white) < 0.03, `${percent(nearer.white)} white from ${km / 4} km up and ${percent(same.white)} from ${km}`);
                    must(Math.abs(bright(same) / bright(nearer) - 1) < 0.08, `${percent(bright(same) / bright(nearer) - 1)} lighter from ${km} km up than from ${km / 4}`);
                    said.push(`${percent(nearer.white)} and ${percent(same.white)} at ${km}`);
                }
                nearer = await patch.means(ground, up, 120 * km);
            }
        } finally { look.sun = sun; }
        return `${said.join(', ')} km`;
    });
    await check('Coasts and forests stay where they are while cells grow', async () => {
        const { look } = renderer, usual = look.detail, said: string[] = [];
        try {
            for (const [name, way] of [['by the great tree', VISITS.worldtree!.at], ['low country', VISITS.lowland!.at], ['the far north', beside(0.9, 0.2)]] as const) {
                const up = unit(way), shown = async (): Promise<Float32Array> => {
                    await settle();
                    const { all, across, down } = await patch.blocks(ground, up, 1e9), words = all.length / (across * down), out = new Float32Array(3 * across * down).fill(NaN);
                    for (let k = 0; k < across * down; k++) if (all[k * words + 3]! > 48) for (let c = 0; c < 3; c++) out[3 * k + c] = 255 * (all[k * words + c]! / all[k * words + 3]!) ** (1 / 2.2);
                    return out;
                };
                look.detail = usual;
                camera.look(times(up, RADIUS + 1e5), [0, 0, 0]);
                renderer.deep = 1e5;
                const near = await shown();
                for (const larger of [2, 4, 8]) {
                    look.detail = usual * larger;
                    const far = await shown();
                    let blocks = 0, turned = 0;
                    for (let k = 0; k < near.length; k += 3) {
                        const off = Math.hypot(near[k]! - far[k]!, near[k + 1]! - far[k + 1]!, near[k + 2]! - far[k + 2]!) / Math.sqrt(3);
                        if (Number.isFinite(off)) { blocks++; if (off > 16) turned++; }
                    }
                    must(blocks > 5000, `only ${blocks} blocks of land ${name}`);
                    must(turned < 0.03 * blocks, `${name} ${percent(turned / blocks)} of the land has another colour in cells ${larger} times as large`);
                    said.push(`${percent(turned / blocks)}`);
                }
                said.push(`${name};`);
            }
        } finally { look.detail = usual; }
        return `of the land has another colour in cells 2, 4 and 8 times as large: ${said.join(' ')}`;
    });
    await check('Round a hole as wide as a country the land keeps its colour', async () => {
        const wide = 2e5, up = beside(-0.35, 0.1), high = RADIUS + 2.4 * wide;
        camera.look(times(up, high), [0, 0, 0]);
        renderer.deep = 2.4 * wide;
        await settle();
        const ring = async (): Promise<Float32Array> => { // of each block of pixels the red, green and blue of the bare ground, and nothing for what lies in the hole or far from it
            const outer = await patch.blocks(ground, up, 1.35 * wide), inner = await patch.blocks(ground, up, 1.12 * wide), words = outer.all.length / (outer.across * outer.down), out = new Float32Array(outer.across * outer.down * 3).fill(NaN);
            for (let k = 0; k < out.length / 3; k++) if (outer.all[k * words + 3]! > 3 && !(inner.all[k * words + 3]! > 0)) for (let c = 0; c < 3; c++) out[3 * k + c] = 255 * (outer.all[k * words + c]! / outer.all[k * words + 3]!) ** (1 / 2.2);
            return out;
        };
        const before = await ring();
        await dig([{ at: times(up, RADIUS), radius: wide, seed: 5 }]);
        const after = await ring();
        await back();
        let blocks = 0, turned = 0;
        for (let k = 0; k < before.length; k += 3) {
            const off = Math.hypot(before[k]! - after[k]!, before[k + 1]! - after[k + 1]!, before[k + 2]! - after[k + 2]!) / Math.sqrt(3);
            if (Number.isFinite(off)) { blocks++; if (off > 6) turned++; }
        }
        must(blocks > 300, `only ${blocks} blocks of land round the hole`);
        must(turned < 0.03 * blocks, `${percent(turned / blocks)} of the land round it has another colour than before`);
        return `${percent(turned / blocks)} of ${blocks} blocks changed`;
    });
    await check('After a quick flight round the world no day lies in shade', async () => {
        const { look } = renderer, { sun } = look, bright = (s: Seen, o: number): number => s.light[4 * o]! + s.light[4 * o + 1]! + s.light[4 * o + 2]!;
        look.sun = beside(-0.73, 2.1);
        let most = 0;
        try {
            for (const km of [14000, 24000, 60000]) for (const way of [1, -1]) {
                const at = (turn: number): Vec3 => times(unit(plus(times(unit(OVER), Math.cos(turn)), Math.sin(turn), ALONG)), km * 1000);
                camera.look(at(way * 0.8), [0, 0, 0]);
                renderer.deep = km * 1000 - RADIUS;
                await settle();
                const { leaps } = camera;
                for (let k = 1; k <= 60; k++) { camera.look(at(way * 0.8 * (1 - k / 60)), [0, 0, 0]); camera.leaps = leaps; renderer.frame(camera.view(), null); await idle(); }
                const shaded = await picture(gpu, renderer.smoothed!);
                look.shadows = false;
                for (let k = 0; k < 16; k++) { renderer.frame(camera.view(), null); await idle(); }
                const free = await picture(gpu, renderer.smoothed!);
                look.shadows = true;
                let day = 0, dark = 0;
                for (let o = 0; o < free.light.length / 4; o++) { const b = bright(free, o); if (free.light[4 * o + 3]! > 0 && b > 0.03) { day++; if (bright(shaded, o) < 0.67 * b) dark++; } }
                must(day > 5000, `only ${day} pixels of day from ${km} km`);
                most = Math.max(most, dark / day);
                must(dark < 0.03 * day, `${percent(dark / day)} of the day lies in shade from ${km} km`);
            }
        } finally { look.sun = sun; look.shadows = true; }
        return `${percent(most)} at most, with every mountain's own`;
    });
    Object.assign(renderer.snow, was);
    renderer.look.plain = plain;
    renderer.resize(width, height);
    patch.destroy();
}
