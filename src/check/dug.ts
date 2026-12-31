/**
 * WHY: ground that is dug changes in one frame, and nothing in the picture may tell of it before, or go on changing after. And what is there must not depend on the way it came: a hundred shapes in one spot
 * go through other programs than a few (edit-crowd.wgsl), and what later ones swallowed is thrown out or passed over. So the same ground is dug in several ways here, and the pictures are laid over each other.
 * It leaves the ground whole again.
 */
import type { Vec3 } from '../camera.ts';
import { cross, plus, times, unit } from '../vectors.ts';
import type { Edit } from '../world/shapes.ts';
import { picture, type Seen } from './exact.ts';
import type { Tools } from './light.ts';
import { dice, pause } from './tools.ts';
import { treeHolds } from './tree.ts';

const HILLS: Vec3 = [-0.2, 0.35, -0.9];
const BLOCK = 10;       // pixels
/** Of 255, a block of the picture: more than this can be seen. */
const SEEN = 3;
/** What lies wholly in something later leaves nothing behind, not even in the coarse bricks that the others are made from. Less than the least step of a screen: runs of the
 * same world are 0.0 to 0.6 apart. */
const SWALLOWED = 1;

interface Apart { readonly most: number; readonly mean: number; readonly over: number }

/** How far two pictures are from each other, as a screen shows them, in blocks. */
function apart(a: Seen, b: Seen): Apart {
    const { width, height } = a, shown = (v: number): number => 255 * (Math.max(0, v) / (1 + Math.max(0, v))) ** (1 / 2.2);
    let most = 0, sum = 0, over = 0, blocks = 0;
    for (let y = 0; y + BLOCK <= height; y += BLOCK) for (let x = 0; x + BLOCK <= width; x += BLOCK) {
        let off = 0;
        for (let c = 0; c < 3; c++) {
            let d = 0;
            for (let j = 0; j < BLOCK; j++) for (let i = 0; i < BLOCK; i++) { const o = ((y + j) * width + x + i) * 4 + c; d += shown(a.light[o]!) - shown(b.light[o]!); }
            off = Math.max(off, Math.abs(d) / BLOCK ** 2);
        }
        most = Math.max(most, off);
        sum += off;
        blocks++;
        if (off > SEEN) over++;
    }
    return { most, mean: sum / blocks, over };
}
const tell = ({ most, mean }: Apart): string => `${mean.toFixed(3)} on average and ${most.toFixed(1)} at most`;

export async function dugChecks(t: Tools): Promise<void> {
    const { gpu, ground, renderer, camera, check, must, stand, settle, idle } = t, { edits } = ground;
    const seen = (): Promise<Seen> => picture(gpu, renderer.smoothed!);
    /** Draws until all of it is in the picture. `each` is told of every frame before that. */
    const through = async (each?: () => Promise<void>): Promise<number> => {
        for (let frames = 0; frames < 3000; frames++) {
            if (!edits.busy) return frames;
            await each?.();
            renderer.frame(camera.view(), null);
            await idle();
            // The first of all waits for its programs.
            await pause(frames < 200 ? 4 : 1);
        }
        throw new Error('a change never came into the picture');
    };
    const change = async (shapes: readonly Edit[]): Promise<Seen> => {
        for (let k = 0; k < shapes.length; k += 64) { edits.add(shapes.slice(k, k + 64), k > 0); await through(); }
        await settle();
        return seen();
    };
    const back = async (): Promise<Seen> => { while (edits.canUndo) edits.undo(); await through(); await settle(); return seen(); };
    const forward = async (): Promise<Seen> => { while (edits.canRedo) edits.redo(); await through(); await settle(); return seen(); };
    /** A place so far ahead of the eye, to its side and over the ground at its feet. */
    const place = (ahead: number, beside: number, above: number): Vec3 => {
        const up = unit(camera.eye), way = camera.heading as Vec3, side = unit(cross(way, up)), at = plus(plus(camera.eye, ahead, way), beside, side);
        return times(unit(at), Math.hypot(...camera.eye) - 3 + above);
    };
    const { moving } = renderer;
    try {
        renderer.moving = false;
        await check('Ground that is dug comes in one frame, and taken back it is as it was', async () => {
            await stand(HILLS, 3, 4, -0.35);
            await settle();
            const first = await seen();
            let before: Apart = { most: 0, mean: 0, over: 0 }, looked = 0, frames = 0;
            const hole = place(9, 0, -0.3), heap = place(12, 4, 0.3);
            edits.add([{ at: hole, radius: 2, rough: 0.2, seed: 1, deep: 0.3 }, { at: heap, radius: 1.5, rough: 0.2, seed: 2, ground: true }]);
            /** Metres that whoever is there has to go up before the ground comes: rise.ts. */
            let inHole = 0, inHeap = 0;
            await through(async () => {
                if (edits.change) { inHole = Math.max(inHole, edits.closing(hole)); inHeap = Math.max(inHeap, edits.closing(heap)); }
                if (frames++ % 3 !== 2) return;
                const now = apart(first, await seen());
                looked++;
                if (now.most > before.most) before = now;
            });
            const sudden = await seen();
            await settle();
            const dug = await seen(), after = apart(sudden, dug), changed = apart(first, dug);
            must(inHole === 0 && inHeap > 1.5 * 1.2 && inHeap < 4, `whoever is in a hole that opens has to go up ${inHole} m, and in a new heap ${inHeap} m`);
            edits.undo();
            inHole = inHeap = 0;
            await through(async () => { if (edits.change) { inHole = Math.max(inHole, edits.closing(hole)); inHeap = Math.max(inHeap, edits.closing(heap)); } });
            must(inHeap === 0 && Math.abs(inHole - 2) < 0.1, `whoever is in a hole that closes has to go up ${inHole} m, and in a heap that goes ${inHeap} m`);
            const whole = apart(first, await back());
            const report = `${changed.over} blocks of the picture changed; ${looked} frames before it are off by ${tell(before)}, the first with it by ${tell(after)} from the last, and what was taken back by ${tell(whole)}`;
            must(changed.over > 60 && looked > 0, `${report}: it proves nothing`);
            must(before.most <= SEEN && whole.most <= SEEN && after.over <= 0.03 * changed.over, report);
            return report;
        });
        await check('A spot that was dug hundreds of times is the ground that the last of it leaves, also taken back and done again', async () => {
            await stand(HILLS, 3, 4, -0.35);
            await settle();
            const next = dice(7), about = (wide: number): number => wide * (next() - 0.5);
            const last: Edit[] = Array.from({ length: 24 }, (_, k) => ({ at: place(10 + about(6), about(8), -0.4 + about(1.6)), radius: 1.2 + 1.2 * next(), ground: k % 4 === 3, rough: 0.2, seed: k }));
            const few = await change(last);
            await back();
            // Each lies wholly in one that comes later, so nothing of it is left.
            const holes = last.filter((shape) => !shape.ground);
            const under: Edit[] = Array.from({ length: 200 }, (_, k) => { const { at, radius } = holes[k % holes.length]!; return { at, radius: radius * (0.3 + 0.3 * next()), seed: k, ground: k % 3 === 0 }; });
            const many = await change([...under, ...last]), shapes = edits.count, sameGround = apart(few, many);
            // Clicks, each a stroke of its own, in one spot and by turns.
            for (let k = 0; k < 90; k++) { edits.add([{ at: place(9 + about(0.8), about(0.8), -0.2 + about(0.8)), radius: 1.6, ground: k % 3 === 2, rough: 0.2, seed: 300 + k }]); await through(); }
            await settle();
            const clicked = await seen(), clicks = apart(many, clicked);
            await back();
            const again = apart(clicked, await forward());
            await treeHolds(gpu, ground);
            const report = `${shapes} shapes against the last ${last.length}: ${tell(sameGround)}; ${edits.count} with 90 clicks, back and again: ${tell(again)}`;
            must(shapes > 200 && clicks.over > 20, `${report}: it proves nothing`);
            must(sameGround.most <= SWALLOWED && again.most <= SEEN, report);
            return report;
        });
    } finally {
        renderer.moving = moving;
        ground.shaped(new ArrayBuffer(0));
        await settle();
    }
}
