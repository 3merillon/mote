/**
 * WHY: checks of step 7, smoothing over time and the upscaler (src/gpu/upscaler.ts). They look at what a screen would
 * show: the frame goes onto a texture of the screen's own format and is read back, so the sharpening and the tone
 * curve are in it. Each compares with an answer made another way: one frame drawn at twice the size and averaged
 * down, a picture held still until it settled, or the picture drawn at the size shown.
 */
import type { Vec3 } from '../camera.ts';
import { DEFAULT_LOOK } from '../gpu/look.ts';
import { bind, computeProgram } from '../gpu/programs.ts';
import { shiftOf, shiftPhases } from '../gpu/upscaler.ts';
import type { Tools } from './light.ts';

const PLACE: Vec3 = [0.2, 0.6, -0.8];

/** What a screen shows, 0 to 255 a channel, three channels a pixel. */
interface Shown { values: Float32Array; width: number; height: number }

/** The tone curve of tone.wgsl as `DEFAULT_LOOK` has it, for pictures read back as light: AgX with the curve of a screen, and the curve before it. */
function toned(light: Float32Array, exposure: number): Float32Array {
    const out = new Float32Array(light.length / 4 * 3);
    const { punch, tone } = DEFAULT_LOOK, scale = 1.45 * (1 + 0.7 * punch) * exposure, power = 1 + 0.4 * punch, strong = 1 + 0.22 * punch;
    const clamp = (x: number): number => Math.min(1, Math.max(0, x));
    const poly = (x: number): number => {
        const v = clamp((Math.log2(Math.max(x, 1e-10)) + 12.47393) / 16.5);
        const v2 = v * v, v4 = v2 * v2;
        return Math.pow(Math.max(0, 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232), power);
    };
    const srgb = (x: number): number => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
    const before = (c: number): number => { const x = c * 1.15 * exposure; return Math.pow(clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)), 1 / 2.2); };
    for (let i = 0, o = 0; i < light.length; i += 4) {
        const c = [Math.max(0, light[i]!), Math.max(0, light[i + 1]!), Math.max(0, light[i + 2]!)] as const;
        const [r, g, b] = c.map((v) => v * scale) as [number, number, number];
        const v = [poly(0.84247906 * r + 0.07843360 * g + 0.07922375 * b), poly(0.04232824 * r + 0.87846864 * g + 0.07916613 * b), poly(0.04237565 * r + 0.07843360 * g + 0.87914297 * b)] as const;
        const grey = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
        const [x, y, z] = v.map((one) => grey + strong * (one - grey)) as [number, number, number];
        const film = [1.19687901 * x - 0.09802088 * y - 0.09902974 * z, -0.05289685 * x + 1.15190313 * y - 0.09896118 * z, -0.05297164 * x - 0.09804345 * y + 1.15107367 * z] as const;
        for (let k = 0; k < 3; k++) out[o++] = 255 * (before(c[k]!) + tone * (srgb(Math.pow(clamp(film[k]!), 2.2)) - before(c[k]!)));
    }
    return out;
}

/** Mean and the value 99 in a hundred stay below, of the difference of two pictures of the same size. */
function apart(a: Float32Array, b: Float32Array): { mean: number; p99: number } {
    const d = new Float32Array(a.length / 3);
    let sum = 0;
    for (let i = 0; i < d.length; i++) {
        const v = (Math.abs(a[i * 3]! - b[i * 3]!) + Math.abs(a[i * 3 + 1]! - b[i * 3 + 1]!) + Math.abs(a[i * 3 + 2]! - b[i * 3 + 2]!)) / 3;
        d[i] = v;
        sum += v;
    }
    d.sort();
    return { mean: sum / d.length, p99: d[Math.floor(d.length * 0.99)]! };
}

export async function upscaleChecks(t: Tools): Promise<void> {
    const { gpu, renderer, camera, check, must, stand, settle, idle } = t;
    const { device } = gpu;
    const { look, upscaler } = renderer;
    const format = navigator.gpu.getPreferredCanvasFormat();
    let screen: GPUTexture | null = null;

    const size = (width: number, height: number, shownWidth = width, shownHeight = height): void => {
        renderer.resize(width, height, shownWidth, shownHeight);
        if (!screen || screen.width !== shownWidth || screen.height !== shownHeight) {
            screen?.destroy();
            screen = device.createTexture({ size: [shownWidth, shownHeight], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
        }
    };
    /** Frames as the page draws them, onto the screen. */
    const show = async (n: number, each?: (i: number) => void): Promise<void> => {
        for (let i = 0; i < n; i++) {
            each?.(i);
            renderer.frame(camera.view(), screen!.createView());
            await idle();
        }
    };
    const readScreen = async (): Promise<Shown> => {
        const { width, height } = screen!;
        const row = Math.ceil(width * 4 / 256) * 256;
        const back = device.createBuffer({ size: row * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer({ texture: screen! }, { buffer: back, bytesPerRow: row }, [width, height]);
        device.queue.submit([encoder.finish()]);
        await back.mapAsync(GPUMapMode.READ);
        const bytes = new Uint8Array(back.getMappedRange());
        const values = new Float32Array(width * height * 3);
        const bgr = format === 'bgra8unorm';
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = y * row + x * 4, o = (y * width + x) * 3;
                values[o] = bytes[i + (bgr ? 2 : 0)]!;
                values[o + 1] = bytes[i + 1]!;
                values[o + 2] = bytes[i + (bgr ? 0 : 2)]!;
            }
        }
        back.destroy();
        return { values, width, height };
    };
    /** One frame drawn with no shift and nothing kept over time, as light. */
    const single = async (): Promise<Float32Array> => {
        renderer.frame(camera.view(), null);
        await idle();
        const texture = renderer.smoothed!;
        const { width, height } = texture;
        const row = Math.ceil(width * 8 / 256) * 256;
        const back = device.createBuffer({ size: row * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer({ texture }, { buffer: back, bytesPerRow: row }, [width, height]);
        device.queue.submit([encoder.finish()]);
        await back.mapAsync(GPUMapMode.READ);
        const half = new Float16Array(back.getMappedRange());
        const light = new Float32Array(width * height * 4);
        for (let y = 0; y < height; y++) light.set(half.subarray(y * row / 2, y * row / 2 + width * 4), y * width * 4);
        back.destroy();
        return light;
    };
    /** The share of shown pixels whose history is not full. */
    const young = async (): Promise<number> => {
        const texture = upscaler.result!;
        const { width, height } = texture;
        const row = Math.ceil(width * 8 / 256) * 256;
        const back = device.createBuffer({ size: row * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer({ texture }, { buffer: back, bytesPerRow: row }, [width, height]);
        device.queue.submit([encoder.finish()]);
        await back.mapAsync(GPUMapMode.READ);
        const half = new Float16Array(back.getMappedRange());
        let count = 0;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (half[y * row / 2 + x * 4 + 3]! < 0.99) count++;
        back.destroy();
        return count / (width * height);
    };
    const restore = (): void => {
        Object.assign(look, { detail: DEFAULT_LOOK.detail, spacing: DEFAULT_LOOK.spacing, blend: DEFAULT_LOOK.blend, widest: DEFAULT_LOOK.widest, upscale: true });
        upscaler.showAge = false;
        renderer.resize(800, 450);
    };

    await check('The upscaler\'s shifts cover a pixel evenly', async () => {
        const said: string[] = [];
        for (const [shown, drawn] of [[800, 800], [3840, 2560], [3840, 1920]] as const) {
            const phases = shiftPhases(shown, drawn);
            let x = 0, y = 0;
            const quarters = new Set<number>();
            for (let n = 0; n < phases; n++) {
                const [a, b] = shiftOf(n, phases);
                must(Math.abs(a) <= 0.5 && Math.abs(b) <= 0.5, `shift ${a}, ${b} is more than half a pixel`);
                x += a;
                y += b;
                quarters.add((a < 0 ? 0 : 1) + (b < 0 ? 0 : 2));
            }
            said.push(`${(shown / drawn).toFixed(1)} times larger: ${phases} shifts, their mean ${(x / phases).toFixed(3)}, ${(y / phases).toFixed(3)} pixels`);
            must(Math.abs(x / phases) < 0.07 && Math.abs(y / phases) < 0.07 && quarters.size === 4, said.join('; '));
        }
        return said.join('; ');
    });

    await check('Smoothing over time takes the stairs off edges', async () => {
        try {
            camera.heading = [0, 0, 1];
            await stand(PLACE, 1.7, 0.7, -0.35);
            // Twice the size, with cells, splats and the filter's reach twice as many pixels: the same ground, four
            // samples a pixel. Averaged down, that is the answer.
            size(1600, 900);
            Object.assign(look, { detail: DEFAULT_LOOK.detail * 2, spacing: DEFAULT_LOOK.spacing * 2, blend: DEFAULT_LOOK.blend * 2, widest: DEFAULT_LOOK.widest * 2 });
            await settle();
            const big = await single();
            const four = new Float32Array(800 * 450 * 4);
            for (let y = 0; y < 450; y++) {
                for (let x = 0; x < 800; x++) {
                    for (let k = 0; k < 4; k++) {
                        const at = (yy: number, xx: number): number => big[((y * 2 + yy) * 1600 + x * 2 + xx) * 4 + k]!;
                        four[(y * 800 + x) * 4 + k] = (at(0, 0) + at(0, 1) + at(1, 0) + at(1, 1)) / 4;
                    }
                }
            }
            Object.assign(look, { detail: DEFAULT_LOOK.detail, spacing: DEFAULT_LOOK.spacing, blend: DEFAULT_LOOK.blend, widest: DEFAULT_LOOK.widest });
            size(800, 450);
            await settle();
            const exposure = renderer.exposure;
            const answer = toned(four, exposure);
            const one = apart(toned(await single(), exposure), answer);
            upscaler.forget();
            await show(48);
            const kept = apart((await readScreen()).values, answer);
            const report = `against four samples a pixel, one frame is off by ${one.mean.toFixed(2)} of 255 (99 % under ${one.p99.toFixed(0)}), `
                + `smoothed over time by ${kept.mean.toFixed(2)} (99 % under ${kept.p99.toFixed(0)})`;
            // Stairs are the far end: pixels on an edge, off by a step. The mean is mostly fine texture, which one frame and many
            // get about as right, and 2 of 255 is where the difference of the two pictures' own splats lies.
            must(kept.p99 < one.p99 * 0.7 && kept.mean < one.mean, report);
            return report;
        } finally { restore(); }
    });

    await check('Smoothing over time settles while the eye is still', async () => {
        try {
            camera.heading = [0, 0, 1];
            await stand(PLACE, 1.7, 0.7, -0.35);
            size(800, 450);
            await settle();
            upscaler.forget();
            await show(64);
            const a = await readScreen();
            await show(1);
            const b = await readScreen();
            const step = apart(a.values, b.values);
            const left = await young();
            size(534, 300, 800, 450);
            await settle();
            upscaler.forget();
            await show(64);
            const leftUp = await young();
            const report = `from one frame to the next, ${step.mean.toFixed(2)} of 255 on the mean pixel, 99 % under ${step.p99.toFixed(1)}; `
                + `history not full on ${(100 * left).toFixed(2)} % of pixels, ${(100 * leftUp).toFixed(2)} % drawn with two thirds of the lines`;
            // The history once came from the nearest surface round a pixel, and that moved with the shift: the ground beyond every
            // outline was let go every few frames at rest: 2.6 % of a rocky view, 3.8 % drawn with two thirds of the lines.
            must(step.mean < 0.6 && step.p99 < 4 && left < 0.002 && leftUp < 0.002, report);
            return report;
        } finally { restore(); }
    });

    // A trail is history that went to the wrong place, or was kept where something else now shows: behind a stone the eye
    // passes, ground comes out that was hidden last frame. So the picture is judged while it moves, against the same view
    // once it has been still for a while. The ground is held as it is: what new ground does is the pop meter's business.
    const step = (metres: number) => (): void => {
        const { right } = camera.view();
        camera.eye = camera.eye.map((v, k) => v + right[k]! * metres) as Vec3;
    };
    for (const [name, above, move] of [
        ['turning', 1.7, () => { camera.turn(0.03); }],
        ['walking sideways past stones', 1.7, step(0.1)],
        ['flying low and sideways', 6, step(0.6)],
    ] as const) {
        await check(`Smoothing over time leaves no trail, ${name}`, async () => {
            const { prepare } = t.ground;
            try {
                camera.heading = [0, 0, 1];
                await stand(PLACE, above, 0.7, -0.35);
                size(800, 450);
                await settle();
                t.ground.prepare = undefined;
                upscaler.forget();
                await show(48);
                await show(30, move);
                const moving = await readScreen();
                upscaler.forget();
                await show(48);
                const still = await readScreen();
                const one = apart(toned(await single(), renderer.exposure), still.values);
                const trail = apart(moving.values, still.values);
                const report = `while moving, off by ${trail.mean.toFixed(2)} of 255 (99 % under ${trail.p99.toFixed(0)}) from the same view held still; `
                    + `one frame with nothing kept is off by ${one.mean.toFixed(2)} (99 % under ${one.p99.toFixed(0)})`;
                // Broken on purpose: without reprojection, turning was off by 6.46 against 2.14; without the depth test and the
                // colour clip, walking sideways was off by 2.21 against 1.74. Without the depth test alone the clip still held.
                must(trail.mean < one.mean && trail.p99 <= one.p99 * 1.1, report);
                return report;
            } finally {
                t.ground.prepare = prepare;
                restore();
            }
        });
    }

    // Each frame is drawn shifted, so a frame on its own crawls; only the history makes it still. Where the history is
    // let go too readily, flight shimmers worse than plain frames would (an earlier upscaler of the author's did, in a sprint). So the
    // same flight is flown twice, and the picture may change from frame to frame no more with smoothing than without.
    await check('Smoothing over time does not shimmer in flight', async () => {
        const { prepare } = t.ground;
        try {
            camera.heading = [0, 0, 1];
            await stand(PLACE, 6, 0.7, -0.2);
            size(800, 450);
            await settle();
            t.ground.prepare = undefined;
            const start: Vec3 = [...camera.eye];
            const ahead = (): void => { camera.eye = camera.eye.map((v, k) => v + camera.heading[k]! * 0.3) as Vec3; };
            const fly = async (): Promise<number> => {
                camera.eye = [...start];
                upscaler.forget();
                await show(16, ahead);
                let last = await readScreen();
                let sum = 0;
                for (let i = 0; i < 24; i++) {
                    await show(1, ahead);
                    const now = await readScreen();
                    sum += apart(now.values, last.values).mean;
                    last = now;
                }
                return sum / 24;
            };
            look.upscale = false;
            const plain = await fly();
            look.upscale = true;
            const smooth = await fly();
            // Drawn with two thirds of the lines, the ground is the same (`shownDetail`), and so is the yardstick.
            size(534, 300, 800, 450);
            camera.eye = [...start];
            t.ground.prepare = prepare;
            await settle();
            t.ground.prepare = undefined;
            const up = await fly();
            const report = `at 18 m/s and 6 m up, the picture changes from frame to frame by ${smooth.toFixed(2)} of 255 on the mean pixel, `
                + `${up.toFixed(2)} drawn with two thirds of the lines, ${plain.toFixed(2)} with every pixel drawn and smoothing off`;
            must(smooth < plain && up < plain, report);
            return report;
        } finally {
            t.ground.prepare = prepare;
            restore();
        }
    });

    await check('The upscaler brings back what one small frame lacks', async () => {
        try {
            camera.heading = [0, 0, 1];
            await stand(PLACE, 1.7, 0.7, -0.35);
            size(800, 450);
            await settle();
            upscaler.forget();
            await show(64);
            const full = await readScreen();
            const exposure = renderer.exposure;
            size(534, 300, 800, 450);
            await settle();
            const small = await single();
            // Stretched as the page did before step 7: bilinear, in light, then toned.
            const stretched = new Float32Array(800 * 450 * 4);
            for (let y = 0; y < 450; y++) {
                for (let x = 0; x < 800; x++) {
                    const u = Math.min(533, Math.max(0, (x + 0.5) * 534 / 800 - 0.5)), v = Math.min(299, Math.max(0, (y + 0.5) * 300 / 450 - 0.5));
                    const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(533, x0 + 1), y1 = Math.min(299, y0 + 1), fx = u - x0, fy = v - y0;
                    for (let k = 0; k < 4; k++) {
                        const at = (yy: number, xx: number): number => small[(yy * 534 + xx) * 4 + k]!;
                        stretched[(y * 800 + x) * 4 + k] = (at(y0, x0) * (1 - fx) + at(y0, x1) * fx) * (1 - fy) + (at(y1, x0) * (1 - fx) + at(y1, x1) * fx) * fy;
                    }
                }
            }
            const plain = apart(toned(stretched, exposure), full.values);
            upscaler.forget();
            await show(64);
            const up = apart((await readScreen()).values, full.values);
            const report = `against the picture drawn at the size shown, a stretch of 534 x 300 is off by ${plain.mean.toFixed(2)} of 255 `
                + `(99 % under ${plain.p99.toFixed(0)}), the upscaler by ${up.mean.toFixed(2)} (99 % under ${up.p99.toFixed(0)})`;
            must(up.mean < plain.mean * 0.85, report);
            return report;
        } finally { restore(); }
    });

    await check('Another number of lines drawn keeps what the frames before have gathered', async () => {
        // The picture just before the change against the first one after it; and against the same frame with nothing kept, which is what a change must not look like.
        try {
            camera.heading = [0, 0, 1];
            await stand(PLACE, 1.7, 0.7, -0.35);
            const said: string[] = [];
            for (const [from, to] of [[450, 300], [300, 450], [450, 347]] as const) {
                const wide = (lines: number): number => Math.round(lines * 16 / 9);
                size(wide(to), to, 800, 450);
                await settle();
                size(wide(from), from, 800, 450);
                await settle();
                await show(48);
                const before = (await readScreen()).values;
                size(wide(to), to, 800, 450);
                await show(1);
                const kept = apart((await readScreen()).values, before);
                upscaler.forget();
                await show(1);
                const anew = apart((await readScreen()).values, before);
                const report = `${from} to ${to} lines: off by ${kept.mean.toFixed(2)} of 255, beginning anew by ${anew.mean.toFixed(2)}`;
                must(kept.mean < 0.4 * anew.mean, report);
                said.push(report);
            }
            return said.join('; ');
        } finally { restore(); }
    });

    await check('Bad light or history cannot poison the picture over time', async () => {
        const { prepare } = t.ground;
        try {
            camera.heading = [0, 0, 1];
            await stand(PLACE, 1.7, 0.7, -0.35);
            size(534, 300, 800, 450);
            await settle();
            t.ground.prepare = undefined;
            upscaler.forget();
            await show(48);
            const clean = (await readScreen()).values;

            // Write NaN, +Inf and -Inf straight into a storage texture on the card, where no host buffer copy would leave them untouched,
            // and mark thin twigs in `offsets` over half of those places so the twig gather in filter.wgsl meets them too.
            const poisonModule = device.createShaderModule({
                code: `
                    @group(0) @binding(0) var<storage, read> zero : array<f32>;
                    @group(0) @binding(1) var out_ : texture_storage_2d<rgba16float, write>;
                    @compute @workgroup_size(4, 4)
                    fn main(@builtin(global_invocation_id) id: vec3u) {
                        let z = zero[0];
                        let nan_ = z / z;
                        let inf_ = 1.0 / z;
                        let which = (id.x + id.y) % 4u;
                        let bad = select(select(nan_, inf_, which == 1u), -inf_, which == 2u);
                        let w = select(0.5, select(nan_, inf_, (id.x & 1u) == 0u), which == 3u);
                        let base = vec2u(60u + id.x * 16u, 40u + id.y * 16u);
                        for (var dy = 0u; dy < 3u; dy++) {
                            for (var dx = 0u; dx < 3u; dx++) {
                                textureStore(out_, base + vec2u(dx, dy), vec4f(bad, inf_, nan_, w));
                            }
                        }
                    }
                `,
            });
            const twigModule = device.createShaderModule({
                code: `
                    @group(0) @binding(0) var offsets : texture_storage_2d<rg32uint, write>;
                    @compute @workgroup_size(4, 4)
                    fn main(@builtin(global_invocation_id) id: vec3u) {
                        let p = vec2u(60u + id.x * 16u, 40u + id.y * 16u);
                        // Thin twig pixels inside and beside a poisoned patch.
                        textureStore(offsets, p, vec4u((24u << 24u) | (2048u << 12u) | 2048u, 0x40007f00u, 0u, 0u));
                        textureStore(offsets, p + vec2u(3u, 0u), vec4u((24u << 24u) | (2048u << 12u) | 2048u, 0x40007f00u, 0u, 0u));
                    }
                `,
            });
            const poisonPipe = device.createComputePipeline({ layout: 'auto', compute: { module: poisonModule, entryPoint: 'main' } });
            const twigPipe = device.createComputePipeline({ layout: 'auto', compute: { module: twigModule, entryPoint: 'main' } });
            const filterPipe = await computeProgram(gpu, 'filter');
            const zero = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE });

            const countBad = async (texture: GPUTexture): Promise<{ bad: number; blown: number }> => {
                const { width, height } = texture;
                const row = Math.ceil(width * 8 / 256) * 256;
                const back = device.createBuffer({ size: row * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
                const encoder = device.createCommandEncoder();
                encoder.copyTextureToBuffer({ texture }, { buffer: back, bytesPerRow: row }, [width, height]);
                device.queue.submit([encoder.finish()]);
                await back.mapAsync(GPUMapMode.READ);
                const words = new Uint16Array(back.getMappedRange());
                const half = new Float16Array(words.buffer);
                let bad = 0, blown = 0;
                for (let y = 0; y < height; y++) {
                    for (let x = 0; x < width; x++) {
                        const o = y * row / 2 + x * 4;
                        for (let c = 0; c < 4; c++) if (((words[o + c]! >> 10) & 0x1f) === 0x1f) bad++;
                        for (let c = 0; c < 3; c++) if (half[o + c]! >= 0.998) blown++;
                    }
                }
                back.destroy();
                return { bad, blown };
            };

            // First: poison `picture` and `offsets`, run `filter` into `smoothed`.
            {
                const encoder = device.createCommandEncoder();
                const p1 = encoder.beginComputePass();
                p1.setPipeline(poisonPipe);
                p1.setBindGroup(0, device.createBindGroup({
                    layout: poisonPipe.getBindGroupLayout(0),
                    entries: [{ binding: 0, resource: { buffer: zero } }, { binding: 1, resource: renderer.picture!.createView() }],
                }));
                p1.dispatchWorkgroups(6, 3);
                p1.setPipeline(twigPipe);
                p1.setBindGroup(0, device.createBindGroup({
                    layout: twigPipe.getBindGroupLayout(0),
                    entries: [{ binding: 0, resource: renderer.offsets!.createView() }],
                }));
                p1.dispatchWorkgroups(6, 3);
                p1.setPipeline(filterPipe);
                p1.setBindGroup(0, bind(gpu, filterPipe, renderer.uniform, renderer.picture!.createView(), renderer.offsets!.createView(), renderer.smoothed!.createView()));
                p1.dispatchWorkgroups(Math.ceil(renderer.width / 16), Math.ceil(renderer.height / 8));
                p1.end();
                device.queue.submit([encoder.finish()]);
                await idle();
            }
            const filtered = await countBad(renderer.smoothed!);

            // Second: poison `smoothed` directly and gather into history, so upscale.wgsl itself faces NaN and +-Inf.
            {
                const encoder = device.createCommandEncoder();
                const p2 = encoder.beginComputePass();
                p2.setPipeline(poisonPipe);
                p2.setBindGroup(0, device.createBindGroup({
                    layout: poisonPipe.getBindGroupLayout(0),
                    entries: [{ binding: 0, resource: { buffer: zero } }, { binding: 1, resource: renderer.smoothed!.createView() }],
                }));
                p2.dispatchWorkgroups(6, 3);
                p2.end();
                const view = camera.view();
                const focal = 0.5 * renderer.height / Math.tan(view.fov * 0.5);
                upscaler.gather(encoder, { label: 'upscale' }, renderer.uniform, renderer.smoothed!, view, focal, renderer.exposure);
                upscaler.show(encoder, { label: 'present' }, renderer.uniform, screen!.createView());
                device.queue.submit([encoder.finish()]);
                await idle();
            }
            const gathered = await countBad(upscaler.result!);

            // Third: poison the kept history texture itself, then draw real frames without resetting history.
            {
                const encoder = device.createCommandEncoder();
                const p3 = encoder.beginComputePass();
                p3.setPipeline(poisonPipe);
                p3.setBindGroup(0, device.createBindGroup({
                    layout: poisonPipe.getBindGroupLayout(0),
                    entries: [{ binding: 0, resource: { buffer: zero } }, { binding: 1, resource: upscaler.result!.createView() }],
                }));
                p3.dispatchWorkgroups(10, 6);
                p3.end();
                device.queue.submit([encoder.finish()]);
                await idle();
            }
            await show(1);
            const afterOne = await countBad(upscaler.result!);
            await show(35);
            const settledAgain = apart((await readScreen()).values, clean);
            zero.destroy();

            const report = `smoothed bad ${filtered.bad}, history bad ${gathered.bad} / ${afterOne.bad}, blown white ${gathered.blown} / ${afterOne.blown}; `
                + `after 36 frames off clean by ${settledAgain.mean.toFixed(2)} of 255 (99 % under ${settledAgain.p99.toFixed(1)})`;
            must(filtered.bad === 0 && gathered.bad === 0 && afterOne.bad === 0 && gathered.blown === 0 && afterOne.blown === 0 && settledAgain.mean < 0.8 && settledAgain.p99 < 3.5, report);
            return report;
        } finally {
            t.ground.prepare = prepare;
            restore();
        }
    });
    (screen as GPUTexture | null)?.destroy();       // set inside `size`, which the compiler does not follow
}
