/**
 * WHY: the marbles are exact spheres, so for every pixel the true surface, owner and depth are known, and a hole cannot hide in a nice picture.
 */
import { Camera, type Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { structLayout } from '../gpu/layout.ts';
import { COMMON, bind, computeProgram } from '../gpu/programs.ts';
import { PAGE_SPLATS, buildMarbles, marbleField, type MarbleSpec, type Marbles } from '../scene/marbles.ts';
import { NUMBER } from './figures.ts';
import type { Check } from './hands.ts';
import { dice, must, read } from './tools.ts';

interface Splats {
    readonly at: Float32Array;          // x, y, z in metres
    readonly owner: Uint32Array;        // marble of each page
    readonly spacing: Float32Array;     // of each page
}

async function unpack(gpu: Gpu, scene: Marbles): Promise<Splats> {
    const layout = structLayout(COMMON, 'Page');
    const words = layout.size / 4;
    const bytes = await read(gpu, scene.pages);
    const f = new Float32Array(bytes);
    const u = new Uint32Array(bytes);
    const whole = new Int32Array(bytes);
    const field = (name: string): number => layout.fields[name]!.offset / 4;
    const place = new Uint32Array(await read(gpu, scene.place));
    const at = new Float32Array(scene.splatCount * 3);
    const owner = new Uint32Array(scene.pageCount);
    const spacing = new Float32Array(scene.pageCount);
    for (let page = 0; page < scene.pageCount; page++) {
        const o = page * words;
        owner[page] = u[o + field('owner')]!;
        spacing[page] = f[o + field('spacing')]!;
        for (let i = 0; i < PAGE_SPLATS; i++) {
            const w = place[page * PAGE_SPLATS + i]!;
            for (let k = 0; k < 3; k++) {
                at[(page * PAGE_SPLATS + i) * 3 + k] = whole[o + field('origin') + k]! * scene.unit + f[o + field('size')]! * ((((w >>> (8 * k)) & 255) + 0.5) / 256);
            }
        }
    }
    return { at, owner, spacing };
}

/** The largest share of a page left bare when only its first splats are drawn, over several lengths. */
function barest(scene: Marbles, splats: Splats, radius: number): { worst: number; worstAt: number } {
    const roll = dice(11);
    let worst = 0;
    let worstAt = 256;
    for (const length of [8, 16, 23, 40, 64, 101, 160, 256]) {
        let bare = 0;
        let tried = 0;
        for (let t = 0; t < 60; t++) {
            const page = Math.floor(roll() * scene.pageCount);
            const reach = radius * splats.spacing[page]! * Math.sqrt(PAGE_SPLATS / length);
            const base = page * PAGE_SPLATS * 3;
            for (let s = 0; s < 40; s++) {
                // A point between four splats of the page, so it always lies inside the patch.
                const weights = [roll(), roll(), roll(), roll()];
                const sum = weights.reduce((a, b) => a + b);
                const p = [0, 0, 0];
                for (const w of weights) {
                    const i = base + Math.floor(roll() * PAGE_SPLATS) * 3;
                    for (let k = 0; k < 3; k++) p[k]! += splats.at[i + k]! * w / sum;
                }
                // Lift it back onto the sphere: the mean of four points lies a little inside.
                const c = scene.spheres[splats.owner[page]!]!;
                const d = [p[0]! - c[0], p[1]! - c[1], p[2]! - c[2]];
                const l = Math.hypot(...d);
                const q = d.map((v, k) => c[k]! + v / l * c[3]);
                let near = Infinity;
                for (let i = 0; i < length; i++) {
                    near = Math.min(near, Math.hypot(splats.at[base + i * 3]! - q[0]!, splats.at[base + i * 3 + 1]! - q[1]!, splats.at[base + i * 3 + 2]! - q[2]!));
                }
                tried++;
                if (near > reach) bare++;
            }
        }
        const share = 100 * bare / tried;
        if (share > worst) { worst = share; worstAt = length; }
    }
    return { worst, worstAt };
}

/** Drawn at any length, a page must still cover its patch. */
function evenOrder(scene: Marbles, splats: Splats): string {
    const drawn = barest(scene, splats, 1.1);
    must(drawn.worst < 2, `with the first ${drawn.worstAt} splats ${drawn.worst.toFixed(1)} % of a page is bare`);
    // The same measure must see gaps where there are some, or a good answer means nothing.
    const small = barest(scene, splats, 0.6);
    must(small.worst > 5, `splats too small to cover still read as ${small.worst.toFixed(2)} % bare, so this test is blind`);
    return `at most ${drawn.worst.toFixed(2)} % bare at the radius in use; ${small.worst.toFixed(0)} % when splats are made too small on purpose`;
}

function onTheSphere(scene: Marbles, splats: Splats): string {
    let worst = 0;
    for (let page = 0; page < scene.pageCount; page++) {
        const c = scene.spheres[splats.owner[page]!]!;
        for (let i = 0; i < PAGE_SPLATS; i++) {
            const o = (page * PAGE_SPLATS + i) * 3;
            const off = Math.abs(Math.hypot(splats.at[o]! - c[0], splats.at[o + 1]! - c[1], splats.at[o + 2]! - c[2]) - c[3]);
            worst = Math.max(worst, off / splats.spacing[page]!);
        }
    }
    must(worst < 0.2, `a splat lies ${worst.toFixed(2)} spacings off its sphere`);
    return `all ${scene.splatCount.toLocaleString('en-GB')} splats within ${worst.toFixed(2)} of a spacing`;
}

interface Truth { owner: Int32Array; depth: Float32Array }

/** The exact picture: the nearest sphere along each pixel's ray. */
function trace(scene: Marbles, camera: Camera, width: number, height: number): Truth {
    const { eye, right, up, ahead, fov } = camera.view();
    const focal = 0.5 * height / Math.tan(fov / 2);
    const owner = new Int32Array(width * height).fill(-1);
    const depth = new Float32Array(width * height).fill(Infinity);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const a = (x + 0.5 - 0.5 * width) / focal;
            const b = (0.5 * height - y - 0.5) / focal;
            const r = [0, 1, 2].map((k) => ahead[k]! + right[k]! * a + up[k]! * b) as Vec3;
            const rr = r[0] * r[0] + r[1] * r[1] + r[2] * r[2];
            const o = y * width + x;
            scene.spheres.forEach(([cx, cy, cz, radius], i) => {
                const dx = cx - eye[0], dy = cy - eye[1], dz = cz - eye[2];
                const half = dx * r[0] + dy * r[1] + dz * r[2];
                const inside = half * half - rr * (dx * dx + dy * dy + dz * dz - radius * radius);
                if (inside < 0) return;
                const t = (half - Math.sqrt(inside)) / rr;
                if (t > 0.02 && t < depth[o]!) { depth[o] = t; owner[o] = i; }
            });
        }
    }
    return { owner, depth };
}

async function matchesSpheres(gpu: Gpu, renderer: Renderer, scene: Marbles, splats: Splats, camera: Camera): Promise<string> {
    const { width, height } = renderer;
    renderer.frame(camera.view(), null);
    const seen = await read(gpu, renderer.seen!);
    const words = new Uint32Array(seen);
    const floats = new Float32Array(seen);
    const truth = trace(scene, camera, width, height);
    let solid = 0, holes = 0, wrong = 0, spilled = 0, empty = 0;
    const errors: number[] = [];
    for (let y = 2; y < height - 2; y++) {
        for (let x = 2; x < width - 2; x++) {
            const o = y * width + x;
            const owner = truth.owner[o]!;
            let inner = owner >= 0;
            let clear = owner < 0;
            for (let v = -2; v <= 2; v++) {
                for (let u = -2; u <= 2; u++) {
                    const n = truth.owner[o + v * width + u]!;
                    if (n !== owner) inner = false;
                    if (n >= 0) clear = false;
                }
            }
            const hit = words[o * 2 + 1]! !== 0;
            if (inner) {
                solid++;
                if (!hit) { holes++; continue; }
                const number = words[o * 2]! & NUMBER;
                if (splats.owner[Math.floor(number / PAGE_SPLATS)] !== owner) { wrong++; continue; }
                errors.push(Math.abs(1 / floats[o * 2 + 1]! - truth.depth[o]!) / truth.depth[o]!);
            } else if (clear) {
                empty++;
                if (hit) spilled++;
            }
        }
    }
    errors.sort((a, b) => a - b);
    const p99 = errors[Math.floor(errors.length * 0.99)] ?? 1;
    const report = `${holes} holes and ${wrong} wrong marbles in ${solid.toLocaleString('en-GB')} solid pixels, `
        + `${spilled} spilled of ${empty.toLocaleString('en-GB')} empty, depth within ${(100 * p99).toFixed(2)} %`;
    must(solid > 2000, `only ${solid} solid pixels in view, the check proves nothing`);
    must(holes + wrong <= solid * 2e-4, report);
    must(spilled === 0, report);
    must(p99 < 0.02, report);
    return report;
}

/**
 * A marble must grow smoothly as the eye comes closer. The outline is compared with the exact circle at many
 * distances: what matters is not a small constant excess but that it never jumps from one distance to the next.
 */
async function keepsItsSize(gpu: Gpu, renderer: Renderer): Promise<string> {
    const scene = await buildMarbles(gpu, [{ centre: [0, 0, 0], radius: 1.04, edge: 4, kind: 1 }]);
    await renderer.setScene(scene);
    const { width, height } = renderer;
    const camera = new Camera();
    const excess: { away: number; px: number }[] = [];
    for (let away = 24; away > 2.2; away /= 1.04) {
        camera.look([away * 0.36, away * 0.48, -away * 0.8], [0, 0, 0]);
        renderer.frame(camera.view(), null);
        const words = new Uint32Array(await read(gpu, renderer.seen!));
        let drawn = 0;
        for (let o = 1; o < words.length; o += 2) if (words[o] !== 0) drawn++;
        const focal = 0.5 * height / Math.tan(camera.fov / 2);
        const exact = focal * Math.tan(Math.asin(1.04 / away));
        if (exact > height * 0.49) break;
        excess.push({ away, px: Math.sqrt(drawn / Math.PI) - exact });
    }
    must(width > 0 && excess.length > 20, `only ${excess.length} distances measured`);
    let jump = 0;
    let at = 0;
    for (let i = 1; i < excess.length; i++) {
        const step = Math.abs(excess[i]!.px - excess[i - 1]!.px);
        if (step > jump) { jump = step; at = excess[i]!.away; }
    }
    const all = excess.map((e) => e.px);
    const report = `outline ${Math.min(...all).toFixed(2)} to ${Math.max(...all).toFixed(2)} px larger than exact, biggest jump ${jump.toFixed(2)} px at ${at.toFixed(1)} m`;
    scene.destroy();
    must(jump < 0.2, report);
    return report;
}

/** No splat of rough ground may shine, from wherever it is seen. */
async function noGlare(gpu: Gpu, renderer: Renderer): Promise<string> {
    const program = await computeProgram(gpu, 'check-light');
    renderer.frame(new Camera().view(), null);          // puts the sun in the frame's record
    const tally = gpu.device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const encoder = gpu.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(program);
    pass.setBindGroup(0, bind(gpu, program, renderer.uniform, tally));
    pass.dispatchWorkgroups(1024, 16);
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);
    const back = await read(gpu, tally);
    tally.destroy();
    const [tried, broken, glaring] = new Uint32Array(back);
    const brightest = new Float32Array(back)[3]!;
    const report = `${(tried! / 1e6).toFixed(0)} million tried, ${broken} broken, ${glaring} far too bright, brightest ${brightest.toFixed(2)}`;
    must(brightest > 0.8, `${report}: there was no sun`);
    must(tried! > 1e7 && broken === 0 && glaring === 0, report);
    return report;
}

export async function marbleChecks(gpu: Gpu, renderer: Renderer, check: Check): Promise<void> {
    await check('A marble keeps its size as you come closer', () => keepsItsSize(gpu, renderer));
    const specs: MarbleSpec[] = marbleField(1e6);
    const scene = await buildMarbles(gpu, specs);
    const splats = await unpack(gpu, scene);
    await renderer.setScene(scene);
    await check('Splats lie on their sphere', async () => onTheSphere(scene, splats));
    await check('Any first part of a page covers it', async () => evenOrder(scene, splats));

    const camera = new Camera();
    const big = scene.spheres[0]!;
    const views: [string, Vec3, Vec3][] = [
        ['far, thinned', [6, 15, -34], [0, 1, 0]],
        ['middle distance', [3, 6, -16], [0, 2, 0]],
        ['close, splats many pixels wide', [0.4, 3.4, -big[3] - 1.1], [0, 3.1, 0]],
        ['across the field, low', [-14, 1.2, -9], [3, 1.5, 2]],
    ];
    for (const [name, from, to] of views) {
        camera.look(from, to);
        await check(`Picture against exact spheres, ${name}`, () => matchesSpheres(gpu, renderer, scene, splats, camera));
    }
    await check('Rough ground never shines', () => noGlare(gpu, renderer));
    await check('Drawing every splat changes no surface', async () => {
        renderer.look.everything = true;
        camera.look([3, 6, -16], [0, 2, 0]);
        try { return await matchesSpheres(gpu, renderer, scene, splats, camera); } finally { renderer.look.everything = false; }
    });
    await check('Thinning draws less from afar', async () => {
        const count = async (from: Vec3): Promise<number> => {
            camera.look(from, [0, 1, 0]);
            for (let i = 0; i < 24; i++) {
                renderer.frame(camera.view(), null);
                await gpu.device.queue.onSubmittedWorkDone();
            }
            await new Promise((done) => { setTimeout(done, 60); });
            return renderer.drawn.splats;
        };
        const near = await count([3, 8, -26]);
        const far = await count([12, 60, -160]);
        must(near > 0 && far > 0, `the counter read ${near} and ${far}`);
        must(far < near / 4, `${near} splats near but still ${far} from six times as far`);
        return `${near.toLocaleString('en-GB')} splats at 28 m, ${far.toLocaleString('en-GB')} at 171 m, of ${scene.splatCount.toLocaleString('en-GB')}`;
    });
    scene.destroy();
}
