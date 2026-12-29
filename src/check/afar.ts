/**
 * WHY: a place must look from afar as it does from near by: no stone comes late, none changes its colour, and the mean of a hillside stays where it is.
 */
import type { Vec3 } from '../camera.ts';
import { VISITS } from '../world/places.ts';
import { DEFAULT_LOOK } from '../gpu/look.ts';
import { keepPicture, picture, type Seen } from './exact.ts';
import type { Tools } from './light.ts';

/**
 * A stone must show while it is still small: about two cells in radius. Whatever stands out further than that from
 * the same view with cells twice as large has appeared too late, and the eye sees it pop. A stone is a patch of such
 * pixels. One or two alone are the rim of a cleft or of a thin leaf of rock: finer cells cut it a cell or two further on.
 */
const PATCH = 7;        // of the 25 pixels round one
function lateShapes(fine: Seen, coarse: Seen, detail: number, fov: number, deep: number): { pixels: number; text: string; marks: Uint8Array } {
    const { width, height } = fine;
    const marks = new Uint8Array(width * height);
    const reach = Math.ceil(detail * 1.5);
    let pixels = 0, most = 0;
    for (let y = reach; y < height - reach; y++) {
        for (let x = reach; x < width - reach; x++) {
            const o = y * width + x;
            const f = deep / fine.light[o * 4 + 3]!;
            let nearest = Infinity, furthest = 0;
            for (let v = -reach; v <= reach; v += Math.max(1, reach >> 2)) for (let u = -reach; u <= reach; u += Math.max(1, reach >> 2)) {
                const d = deep / coarse.light[(o + v * width + u) * 4 + 3]!;
                nearest = Math.min(nearest, d);
                furthest = Math.max(furthest, d);
            }
            if (!Number.isFinite(f) || !Number.isFinite(furthest)) continue;
            const cell = detail * f * 2 * Math.tan(fov / 2) / height;
            const out = Math.max(nearest - f, f - furthest) / cell;
            if (out > 2.5) { marks[o] = 1; most = Math.max(most, out); }
        }
    }
    const alone: number[] = [];
    for (let o = 0; o < marks.length; o++) {
        if (!marks[o]) continue;
        let near = 0;
        for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) near += marks[o + v * width + u] ? 1 : 0;
        if (near >= PATCH) pixels++; else alone.push(o);
    }
    for (const o of alone) marks[o] = 2;
    return { pixels, marks, text: `up to ${most.toFixed(1)} cells high` };
}

/** Blocks of a few cells whose colour differs between two pictures of one view. Marks them blue. */
function blocksApart(a: Seen, b: Seen, size: number, marks: Uint8Array): { count: number; worst: number } {
    let count = 0, worst = 0;
    const shown = (v: number): number => 255 * Math.pow(v / (1 + v), 1 / 2.2);
    for (let y = 0; y + size <= a.height; y += size) {
        for (let x = 0; x + size <= a.width; x += size) {
            const sum = [0, 0, 0];
            let sky = false;
            for (let v = 0; v < size; v++) for (let u = 0; u < size; u++) {
                const o = ((y + v) * a.width + x + u) * 4;
                if (a.light[o + 3] === 0 || b.light[o + 3] === 0) sky = true;
                for (let k = 0; k < 3; k++) sum[k]! += shown(a.light[o + k]!) - shown(b.light[o + k]!);
            }
            if (sky) continue;
            const apart = Math.max(...sum.map(Math.abs)) / (size * size);
            worst = Math.max(worst, apart);
            if (apart <= 25) continue;
            count++;
            for (let v = 0; v < size; v++) for (let u = 0; u < size; u++) marks[(y + v) * a.width + x + u] = 3;
        }
    }
    return { count, worst };
}

interface Tones { mean: number[]; patches: (number[] | null)[] }

/** Mean colour as the screen shows it, of all ground and of each of 12 x 7 patches. */
function tonesOf(s: Seen): Tones {
    const sums = Array.from({ length: 12 * 7 + 1 }, () => [0, 0, 0, 0]);
    for (let y = 0; y < s.height; y++) {
        for (let x = 0; x < s.width; x++) {
            const o = (y * s.width + x) * 4;
            if (s.light[o + 3] === 0) continue;
            const patch = sums[Math.floor(x * 12 / s.width) + 12 * Math.floor(y * 7 / s.height)]!;
            for (let k = 0; k < 3; k++) {
                const v = s.light[o + k]!;
                const shown = 255 * Math.pow(v / (1 + v), 1 / 2.2);
                patch[k]! += shown;
                sums.at(-1)![k]! += shown;
            }
            patch[3]!++;
            sums.at(-1)![3]!++;
        }
    }
    const means = sums.map((m) => (m[3]! > 500 ? [m[0]! / m[3]!, m[1]! / m[3]!, m[2]! / m[3]!] : null));
    return { mean: means.at(-1) ?? [0, 0, 0], patches: means.slice(0, -1) };
}

export async function afarChecks({ gpu, renderer, camera, check, must, stand, settle }: Tools): Promise<void> {
    // Cells n times larger are what an eye n times further away gets. So one view, made with ever larger cells,
    // shows what a place looks like on the way to orbit, and its pixels can be compared one to one.
    await check('Rocks on rocks come early and keep their colour', async () => {
        // On top of a boulder with rocks on it, where both faults the owner found would show. They begin when a rock is
        // about twenty cells in radius, so the eye must be close and the picture large.
        await stand([0.1961130632, 0.5883476772, -0.7844658547], 0.8, 0, -1);
        renderer.resize(2560, 1440);
        let finer: Seen | null = null;
        let late = 0, turned = 0, worst = 0, found = 0;
        try {
            for (const times of [1, 2, 4]) {
                renderer.look.detail = DEFAULT_LOOK.detail * times;
                await settle();
                const seen = await picture(gpu, renderer.smoothed!);
                if (finer) {
                    const shapes = lateShapes(finer, seen, DEFAULT_LOOK.detail * times, camera.fov, renderer.deep);
                    late += shapes.pixels;
                    if (times === 2) {
                        // Would it see one? A stone of nine pixels across, taken out of the coarser picture.
                        const light = seen.light.slice(), middle = (seen.height >> 1) * seen.width + (seen.width >> 1), high = 5 * DEFAULT_LOOK.detail * times * 2 * Math.tan(camera.fov / 2) / seen.height;
                        for (let v = -9; v <= 9; v++) for (let u = -9; u <= 9; u++) light[(middle + v * seen.width + u) * 4 + 3] = finer.light[middle * 4 + 3]! / (1 + high);
                        found = lateShapes(finer, { ...seen, light }, DEFAULT_LOOK.detail * times, camera.fov, renderer.deep).pixels - shapes.pixels;
                    }
                    const blocks = blocksApart(finer, seen, 8 * times, shapes.marks);
                    turned += blocks.count;
                    worst = Math.max(worst, blocks.worst);
                    if (shapes.pixels > 20 || blocks.count > 0) keepPicture(`rocks on rocks x${times}`, finer, seen, shapes.marks);
                }
                finer = seen;
            }
        } finally {
            renderer.look.detail = DEFAULT_LOOK.detail;
            renderer.resize(800, 450);
        }
        const report = `${late} pixels of stones came late, ${turned} blocks changed colour by more than 25 of 255, at most ${worst.toFixed(0)}; of one stone taken out ${found} are found`;
        must(late <= 20 && turned === 0 && found > 40, report);
        return report;
    });
    const heights: [string, Vec3, number][] = [
        ['moss and rock', [0.2, 0.6, -0.8], 0.5], ['moss and rock', [0.2, 0.6, -0.8], 6], ['moss and rock', [0.2, 0.6, -0.8], 70],
        ['sand', VISITS.dunes.at, 0.5], ['sand', VISITS.dunes.at, 6], ['hills', VISITS.highlands.at, 70], ['hills', VISITS.highlands.at, 1500], ['mountains', VISITS.alps.at, 40000], ['mountains', VISITS.alps.at, 600000], ['half the world', [0.2, 0.6, -0.8], 5e6],
    ];
    // Mountains are judged from four ways, and never from whichever way the check before happened to leave the eye looking: with cells 32 times
    // too large, one way alone moves by 0.2 to 2.9, before there were kinds of rock by 0.2 to 2.2.
    const allWays: Vec3[] = [[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0]];
    for (const [name, place, above] of heights) {
        await check(`Colour holds on the way to orbit, ${name} from ${above} m`, async () => {
            const ways = name === 'mountains' ? allWays : allWays.slice(0, 1);
            const first = [0, 0, 0], off: number[][] = [], patch: number[] = [];
            let late = 0, lateAt = '', alone = 0;
            for (const way of ways) {
                camera.heading = way;
                await stand(place, above, 0.7, -1.25);
                const tones: Tones[] = [];
                let finer: Seen | null = null;
                try {
                    for (const times of above > 1e6 ? [1, 2, 4] : [1, 2, 4, 8, 16, 32]) {
                        renderer.look.detail = DEFAULT_LOOK.detail * times;
                        await settle();
                        const seen = await picture(gpu, renderer.smoothed!);
                        tones.push(tonesOf(seen));
                        if (finer) {
                            const { pixels, text, marks } = lateShapes(finer, seen, DEFAULT_LOOK.detail * times, camera.fov, renderer.deep);
                            late += pixels;
                            if (pixels > 0) lateAt = text;
                            if (pixels > 20) keepPicture(`late ${name} ${above} x${times}`, finer, seen, marks);
                        }
                        finer = seen;
                    }
                } finally { renderer.look.detail = DEFAULT_LOOK.detail; }
                const fine = tones[0]!;
                fine.mean.forEach((v, k) => { first[k]! += v / ways.length; });
                tones.slice(1).forEach((t, i) => {
                    const moved = t.mean.map((v, k) => v - fine.mean[k]!);
                    alone = Math.max(alone, ...moved.map(Math.abs));
                    off[i] = moved.map((v, k) => (off[i]?.[k] ?? 0) + v / ways.length);
                    // A twelfth of the picture's width on a side: a patch of hillside, not a stone.
                    const d = [...t.patches.entries()].filter(([n, p]) => p && fine.patches[n]).map(([n, p]) => Math.abs(p![1] - fine.patches[n]![1])).sort((a, b) => a - b);
                    patch[i] = Math.max(patch[i] ?? 0, d[Math.floor(d.length * 0.9)] ?? 0);
                });
            }
            const worst = Math.max(...off.flat().map(Math.abs));
            const report = `mean ${first.map((v) => v.toFixed(0)).join(' ')}; moves by at most ${worst.toFixed(1)} of 255${ways.length > 1 ? `, one way alone by ${alone.toFixed(1)}` : ''}; with cells 2, 4, 8, 16, 32 times larger: `
                + off.map((o, i) => `${o.map((v) => v.toFixed(1)).join(' ')} (patches ${patch[i]!.toFixed(1)})`).join(', ');
            must(late <= 20 * ways.length, `${late} pixels show something that was missing with cells twice as large, though it was large enough: ${lateAt}`);
            must(worst <= 2 && alone <= 3.5, report);
            return `${report}; ${late} pixels came late`;
        });
    }
}
