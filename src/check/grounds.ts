/** WHY: the grounds with a shape of their own (grounds.wgsl) lie only in the visitor's world, and all other checks of the
 * ground are held on the classic one, where there are none. So these stand on the lava, the dry lake shore, the dunes, the
 * packed snow and the bare rock, and ask the same questions there: is every surface the bricks hold drawn, does every stone stand on
 * the ground, and does the ground keep its colour and its shape while the cells grow.
 *
 * What proves that the ground is there at all is worked out from the picture alone: how far it lies from the same view
 * with cells sixteen times larger, which know nothing of joints and ripples. */
import type { Camera, Vec3 } from '../camera.ts';
import { DEFAULT_LOOK, type Renderer } from '../gpu/frame.ts';
import { sites, type Site } from '../world/atlas.ts';
import { slab } from '../world/grounds.ts';
import { RADIUS, type Ground } from '../world/ground.ts';

interface Seen { readonly light: Float32Array; readonly width: number; readonly height: number }
interface Match { solid: number; holes: number; through: number; spilled: number; text: string; keep(name: string): void }
export interface GroundTools {
    renderer: Renderer; ground: Ground; camera: Camera;
    check(name: string, run: () => Promise<string>): Promise<void>;
    must(ok: boolean, otherwise: string): void;
    settle(): Promise<void>;
    pause(ms: number): Promise<void>;
    compare(): Promise<Match>;
    seen(): Promise<Seen>;
    tones(s: Seen): number[];
    late(fine: Seen, coarse: Seen, detail: number): { pixels: number; text: string; marks: Uint8Array };
    keep(name: string, a: Seen, b: Seen, marks: Uint8Array): void;
    /** Every field in the store made anew from what was written down: how many, how many differ or lack room for their stones. */
    again(): Promise<{ bricks: number; words: number; wrong: number; lost: number; most: number; levels: number[]; steps: number }>;
    /** Of the last exact picture. */
    left(): { cut: number; empty: number; deepest: number; lost: number; stones: number; hanging: number; widest: number };
}

/** Where each kind lies: site, metres east of its middle, how far its colour may move, and what shows that its shape is there:
 * from this high, this share of the ground lies further than so many mm from the picture with large cells. Measured with
 * the kinds and with `?grounds=0`: basalt 17 and 7.5, dunes 35 and 22. On the clay and the snow this does not tell them apart.
 * The plain ground of these places moves by up to 3.3 of 255 itself, on the lake shore and on hillsides. */
interface Place { name: string; id: string; east: number; tone: number; shape?: { above: number; share: number; least: number } }
const PLACES: Place[] = [
    { name: 'basalt columns and broken rock', id: 'basalt', east: 0, tone: 2, shape: { above: 1.7, share: 0.1, least: 12 } },
    { name: 'cracked clay and river pebbles', id: 'fen', east: 17000, tone: 3.5 },
    { name: 'wind ripples', id: 'dunes', east: 0, tone: 2, shape: { above: 12, share: 0.5, least: 28 } },
    { name: 'packed snow', id: 'snow', east: 0, tone: 2 },
    { name: 'bare rock', id: 'slab', east: 0, tone: 3.5 },
];
const COARSE = [1, 2, 4, 8, 16];

export async function groundsHold(t: GroundTools): Promise<void> {
    const { renderer, camera, must } = t;
    const stand = async (site: Pick<Site, 'centre' | 'east' | 'id'>, east: number, above: number, side: number, pitch: number): Promise<void> => {
        const point = site.centre.map((v, i) => v * RADIUS + east * site.east[i]!);
        const up = point.map((v) => v / Math.hypot(...point)) as Vec3;
        const face = (high: number): void => {
            const eye = up.map((v) => v * (RADIUS + high)) as Vec3;
            camera.look(eye, eye.map((v, i) => v - site.east[i]!) as Vec3);
        };
        let high = 15000, depth = NaN;
        renderer.onFeet = (_, h) => { depth = h[12]!; };
        for (const next of [2000, 150, 12, above]) {
            face(high);
            renderer.feet = { at: camera.eye, down: up.map((v) => -v) as Vec3 };
            renderer.deep = next;
            await t.settle();
            await t.pause(60);
            must(depth > -1e8, 'no ground under ' + site.id);
            high += depth + next;
        }
        renderer.feet = null;
        renderer.onFeet = null;
        renderer.deep = Math.max(0.1, above);
        face(high);
        camera.pitch = pitch;
        camera.turn(side);
    };
    for (const { name, id, east, tone: most, shape } of PLACES) {
        const site = sites.find((s) => s.id === id) ?? slab;
        await t.check(`Special grounds, ${name}: nothing missing, nothing in the air`, async () => {
            const said: string[] = [];
            let good = true;
            for (const [above, side, pitch] of [[1.7, 0.6, -0.5], [0.5, 2.6, -0.2], [12, 4.2, -0.6]] as const) {
                await stand(site, east, above, side, pitch);
                await t.settle();
                const m = await t.compare();
                const { cut, empty, deepest, lost, stones, hanging, widest } = t.left();
                const ok = m.solid > 50_000 && m.through === 0 && m.holes <= m.solid * 3e-5 && m.spilled <= m.solid * 1e-4
                    && (cut === 0 || (cut <= empty * 1e-4 && deepest < 0.5)) && lost === 0 && hanging === 0;
                if (!ok) m.keep(`${id} ${above}`);
                good &&= ok;
                said.push(`${above} m up: ${m.text}; surface left out in ${cut} of ${empty} empty bricks, by up to ${deepest.toFixed(2)} cells; ${lost} lists ran over; `
                    + `${hanging} of ${stones} stones hang, by up to ${widest.toFixed(1)} cells`);
            }
            must(good, said.join(' / '));
            return said.join(' / ');
        });
        await t.check(`Special grounds, ${name}: fields made again are the same`, async () => {
            await stand(site, east, 1.7, 0.6, -0.5);
            await t.settle();
            // The ground's own shapes keep off the stones it has swallowed. Not written down, those stones were run over by wind ridges.
            const { bricks, words, wrong, lost, most, levels, steps } = await t.again();
            const text = `${bricks} fields, ${wrong} of them different, in ${words} words, by ${steps} steps at most, by level ${levels.map((n, i) => n ? i + ": " + n : "").filter(Boolean).join(", ") || "none"}; at most ${most} stones on one brick, ${lost} found no room`;
            // Not to the bit, as on the classic world: columns and clay sum up exponentials, and from one start to the next the driver
            // puts such a sum in another order. That moved a weight in some fields by up to 4 steps of a half, below 0.01 of a cell.
            must(bricks > 1000 && steps <= 8 && words <= bricks * 0.1 && lost === 0, text);
            return text;
        });
        await t.check(`Special grounds, ${name}: colour and shape hold as cells grow`, async () => {
            const said: string[] = [];
            let good = true;
            for (const above of [1.7, 12]) {
                await stand(site, east, above, 0.7, -1.25);
                const tones: number[][] = [];
                let first: Seen | null = null, finer: Seen | null = null;
                let late = 0;
                try {
                    for (const times of COARSE) {
                        renderer.look.detail = DEFAULT_LOOK.detail * times;
                        await t.settle();
                        const seen = await t.seen();
                        tones.push(t.tones(seen));
                        if (finer) {
                            const shapes = t.late(finer, seen, DEFAULT_LOOK.detail * times);
                            late += shapes.pixels;
                            if (shapes.pixels > 20) t.keep(`late ${id} ${above} x${times}`, finer, seen, shapes.marks);
                        }
                        first ??= seen;
                        finer = seen;
                    }
                } finally { renderer.look.detail = DEFAULT_LOOK.detail; }
                const relief = shape?.above === above ? apart(first!, finer!, renderer.deep, 1 - shape.share) : null;
                const worst = Math.max(...tones.flatMap((tone) => tone.map((v, k) => Math.abs(v - tones[0]![k]!))));
                good &&= worst <= most && late <= 20 && (relief === null || relief >= shape!.least);
                said.push(`${above} m up: mean ${tones[0]!.map((v) => v.toFixed(0)).join(' ')} moves by ${worst.toFixed(1)} of 255 at most (${tones.map((tone) => (tone[1]! - tones[0]![1]!).toFixed(1)).join(' ')}), `
                    + `${late} pixels came late` + (relief === null ? '' : `, ${100 * shape!.share} % of the ground lies more than ${relief.toFixed(1)} mm from that of large cells`));
            }
            must(good, said.join(' / '));
            return said.join(' / ');
        });
    }
}

/** How far apart the surfaces of two pictures of one view lie, in mm along the line of sight, where `share` of it lies closer. */
function apart(a: Seen, b: Seen, deep: number, share: number): number {
    const all: number[] = [];
    for (let o = 3; o < a.light.length; o += 28) {
        const x = a.light[o]!, y = b.light[o]!;
        if (x > 0 && y > 0) all.push(Math.abs(deep / x - deep / y) * 1000);
    }
    return all.sort((x, y) => x - y)[Math.floor(all.length * share)] ?? 0;
}
