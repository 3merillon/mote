/**
 * WHY: checks of step 7, smoothing over time and the upscaler (src/gpu/upscaler.ts). They look at what a screen would
 * show: the frame goes onto a texture of the screen's own format and is read back, so the sharpening and the tone
 * curve are in it. Each compares with an answer made another way: one frame drawn at twice the size and averaged
 * down, a picture held still until it settled, or the picture drawn at the size shown.
 */
import type { Vec3 } from '../camera.ts';
import { bind, computeProgram } from '../gpu/programs.ts';
import { DEFAULT_LOOK } from '../gpu/frame.ts';
import { shiftOf, shiftPhases } from '../gpu/upscaler.ts';
import type { Tools } from './light.ts';

const PLACE: Vec3 = [0.2, 0.6, -0.8];

/** What a screen shows, 0 to 255 a channel, three channels a pixel. */
interface Shown { values: Float32Array; width: number; height: number }

/** The usual curve of tone.wgsl, for pictures read back as light. */
function toned(light: Float32Array, exposure: number): Float32Array {
    if (DEFAULT_LOOK.bands) return filmed(light, exposure);
    const out = new Float32Array(light.length / 4 * 3);
    for (let i = 0, o = 0; i < light.length; i += 4) {
        for (let k = 0; k < 3; k++) {
            const x = Math.max(0, light[i + k]!) * 1.15 * exposure;
            out[o++] = 255 * Math.pow(Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14))), 1 / 2.2);
        }
    }
    return out;
}

/** And the one that goes with the twelve bands (AgX + IEC 61966-2-1 sRGB). */
function filmed(light: Float32Array, exposure: number): Float32Array {
    const out = new Float32Array(light.length / 4 * 3);
    const scale = 1.45 * exposure;
    const poly = (x: number): number => {
        const v = Math.min(1, Math.max(0, (Math.log2(Math.max(x, 1e-10)) + 12.47393) / 16.5));
        const v2 = v * v, v4 = v2 * v2;
        return 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232;
    };
    const srgb = (x: number): number => {
        const c = Math.min(1, Math.max(0, x));
        return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    };
    for (let i = 0, o = 0; i < light.length; i += 4) {
        const r = Math.max(0, light[i]!) * scale, g = Math.max(0, light[i + 1]!) * scale, b = Math.max(0, light[i + 2]!) * scale;
        const vr = poly(0.84247906 * r + 0.07843360 * g + 0.07922375 * b);
        const vg = poly(0.04232824 * r + 0.87846864 * g + 0.07916613 * b);
        const vb = poly(0.04237565 * r + 0.07843360 * g + 0.87914297 * b);
        const or = Math.pow(Math.min(1, Math.max(0, 1.19687901 * vr - 0.09802088 * vg - 0.09902974 * vb)), 2.2);
        const og = Math.pow(Math.min(1, Math.max(0, -0.05289685 * vr + 1.15190313 * vg - 0.09896118 * vb)), 2.2);
        const ob = Math.pow(Math.min(1, Math.max(0, -0.05297164 * vr - 0.09804345 * vg + 1.15107367 * vb)), 2.2);
        out[o++] = 255 * srgb(or);
        out[o++] = 255 * srgb(og);
        out[o++] = 255 * srgb(ob);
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
    await check('History stores keep finite light and round dark means', async () => {
        const program = await computeProgram(gpu, 'check-history');
        const input = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        const output = device.createTexture({ size: [2, 1], format: 'rgba16float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC });
        const back = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        try {
            device.queue.writeBuffer(input, 0, new Float32Array([Infinity, -Infinity, NaN, 0.5 + 0.75 / 2048]));
            const encoder = device.createCommandEncoder();
            const pass = encoder.beginComputePass();
            pass.setPipeline(program);
            pass.setBindGroup(0, bind(gpu, program, input, output.createView()));
            pass.dispatchWorkgroups(1);
            pass.end();
            encoder.copyTextureToBuffer({ texture: output }, { buffer: back }, [2, 1]);
            device.queue.submit([encoder.finish()]);
            await back.mapAsync(GPUMapMode.READ);
            const v = new Float16Array(back.getMappedRange());
            must(v[0] === 0 && v[1] === 0 && v[2] === 0 && v[6] === 0.5 && v[7] === 0, 'light ' + v);
            must(v[3] === (upscaler.truncates ? 0.5 : 0.5 + 1/2048), 'unexpected half conversion ' + v[3]);
            let mean = 0.018;
            for (let i = 0; i < 64; i++) mean = Math.f16round((15 * mean + 0.02) / 16);
            must(v[5] === mean && v[4]! < mean, 'expected ' + mean + ', got ' + v);
            return (upscaler.truncates ? 'truncating' : 'nearest') + ' stores, dark mean ' + v[4] + ' truncated, ' + v[5] + ' rounded';
        } finally {
            input.destroy();
            output.destroy();
            back.destroy();
        }
    });

    await check('Direct history matches filtered history only at rest', async () => {
        const { prepare } = t.ground;
        const { exposure } = look;
        const { direct } = upscaler;
        const report: string[] = [];
        try {
            camera.heading = [0, 0, 1];
            await stand(PLACE, 1.7, 0.7, -0.35);
            for (const width of [960, 640]) {
                size(width, width * 9 / 16, 960, 540);
                await settle();
                t.ground.prepare = undefined;
                // Equal numbers of complete shift cycles. Compare the displayed
                // pixels including sharpening and a change in exposure.
                const phases = shiftPhases(960, width);
                const take = async (on: boolean) => {
                    upscaler.direct = on;
                    upscaler.forget();
                    look.exposure = exposure;
                    await show(1);
                    must(!upscaler.usingDirect, 'direct on reset');
                    await show(4 * phases - 1);
                    must(upscaler.usingDirect === on, 'wrong path at rest');
                    look.exposure = exposure * 0.2;
                    await show(phases);
                    return (await readScreen()).values;
                };
                const delta = apart(await take(false), await take(true));
                report.push(width + ' drawn, mean ' + delta.mean.toFixed(3) + ' of 255, p99 ' + delta.p99.toFixed(1));
                must(delta.mean < 0.1 && delta.p99 < 1.5, report.join(', '));
                t.ground.prepare = prepare;
            }
            camera.turn(0.001);
            await show(1);
            must(!upscaler.usingDirect, 'direct on rotation');
            camera.eye[0] += 0.001;
            await show(1);
            must(!upscaler.usingDirect, 'direct on translation');
            await show(1);
            must(upscaler.usingDirect, 'no direct after stopping');
            return report.join(', ');
        } finally {
            t.ground.prepare = prepare;
            look.exposure = exposure;
            upscaler.direct = direct;
            upscaler.forget();
            restore();
        }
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
    (screen as GPUTexture | null)?.destroy();       // set inside `size`, which the compiler does not follow
}
