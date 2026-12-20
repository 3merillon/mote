/**
 * WHY: checks of the cloud system (src/gpu/clouds.ts). Verifies that fast nested 3D light-cache shadows match
 * independent 64-step sun rays marched through the same cloud density field, that shadows keep up with a moved
 * sun with zero lag, that clouds visibly render from both ground and orbit with no NaNs, and that temporal
 * smoothing settles cleanly at rest without tripping the pop meter.
 */
import type { Vec3 } from '../camera.ts';
import { DEFAULT_LOOK } from '../gpu/frame.ts';
import { bind, computeProgram } from '../gpu/programs.ts';
import { Day } from '../world/day.ts';
import { RADIUS } from '../world/ground.ts';
import type { Tools } from './light.ts';

const PLACE: Vec3 = [0.2, 0.6, -0.8];

function toned(light: Float32Array, exposure: number): Float32Array {
    const out = new Float32Array((light.length / 4) * 3);
    for (let i = 0, o = 0; i < light.length; i += 4) {
        for (let k = 0; k < 3; k++) {
            const x = Math.max(0, light[i + k]!) * 1.15 * exposure;
            out[o++] = 255 * Math.pow(Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14))), 1 / 2.2);
        }
    }
    return out;
}

export async function cloudChecks(t: Tools): Promise<void> {
    const { gpu, renderer, camera, check, must, read, stand, settle, idle } = t;
    const { device } = gpu;
    const { look, upscaler } = renderer;
    const clamp = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });

    const readLight = async (texture = renderer.smoothed!): Promise<Float32Array> => {
        const { width, height } = texture;
        const row = Math.ceil((width * 8) / 256) * 256;
        const back = device.createBuffer({ size: row * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer({ texture }, { buffer: back, bytesPerRow: row }, [width, height]);
        device.queue.submit([encoder.finish()]);
        await back.mapAsync(GPUMapMode.READ);
        const half = new Float16Array(back.getMappedRange());
        const out = new Float32Array(width * height * 4);
        for (let y = 0; y < height; y++) out.set(half.subarray((y * row) / 2, (y * row) / 2 + width * 4), y * width * 4);
        back.destroy();
        return out;
    };

    const readScreen = async (screen: GPUTexture, format: GPUTextureFormat): Promise<Float32Array> => {
        const { width, height } = screen;
        const row = Math.ceil((width * 4) / 256) * 256;
        const back = device.createBuffer({ size: row * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer({ texture: screen }, { buffer: back, bytesPerRow: row }, [width, height]);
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
        return values;
    };

    const saved = { plain: look.plain, sun: [...look.sun] as Vec3, clouds: look.clouds, wind: look.wind, pops: look.pops };
    const restore = (): void => {
        look.plain = saved.plain;
        look.sun = [...saved.sun];
        look.clouds = saved.clouds;
        look.wind = saved.wind;
        look.pops = saved.pops;
        renderer.resize(800, 450);
    };

    await check('Cloud shadows match 64-step sun rays through the cloud field and keep up with the sun', async () => {
        const program = await computeProgram(gpu, 'check-clouds');
        const out = device.createBuffer({ size: 256 * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        try {
            look.plain = false;
            look.clouds = DEFAULT_LOOK.clouds;
            look.wind = 0;
            renderer.resize(800, 450);
            camera.heading = [0, 0, 1];
            await stand(PLACE, 200, 0.5, 0.1);
            const runAt = async (hours: number): Promise<{ mean: number; p95: number; lit: number; shaded: number }> => {
                look.sun = new Day(PLACE, hours).sun;
                // One single frame must rebuild the 3D light cache immediately with zero lag.
                renderer.frame(camera.view(), null);
                await idle();
                const encoder = device.createCommandEncoder();
                const pass = encoder.beginComputePass();
                pass.setPipeline(program);
                pass.setBindGroup(0, bind(gpu, program, renderer.uniform, ...renderer.clouds.looks, clamp, out));
                pass.dispatchWorkgroups(4);
                pass.end();
                device.queue.submit([encoder.finish()]);
                const values = new Float32Array(await read(out));
                const diffs: number[] = [];
                let lit = 0, shaded = 0;
                for (let i = 0; i < 256; i++) {
                    const fast = values[i * 2]!, truth = values[i * 2 + 1]!;
                    must(Number.isFinite(fast) && Number.isFinite(truth), `non-finite shadow at ${i}: ${fast}, ${truth}`);
                    diffs.push(Math.abs(fast - truth));
                    if (truth > 0.85) lit++;
                    if (truth < 0.65) shaded++;
                }
                diffs.sort((a, b) => a - b);
                const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
                return { mean, p95: diffs[Math.floor(diffs.length * 0.95)]!, lit, shaded };
            };
            const afternoon = await runAt(14.5);
            const dusk = await runAt(17.2);
            // Switching clouds off must restore full sunlight everywhere.
            look.clouds = 0;
            const clear = await runAt(14.5);
            const report = `14:30 mean err ${afternoon.mean.toFixed(3)} (p95 ${afternoon.p95.toFixed(3)}, ${afternoon.lit} lit / ${afternoon.shaded} shaded); `
                + `17:12 after 1 frame mean err ${dusk.mean.toFixed(3)} (p95 ${dusk.p95.toFixed(3)}); off err ${clear.mean.toFixed(4)}`;
            must(afternoon.lit > 10 && afternoon.shaded > 10, `expected both sunlit and cloud-shaded ground: ${report}`);
            must(afternoon.mean < 0.08 && afternoon.p95 < 0.24 && dusk.mean < 0.09 && dusk.p95 < 0.28 && clear.mean < 1e-4, report);
            return report;
        } finally {
            out.destroy();
            restore();
        }
    });

    await check('Clouds render cleanly from ground and orbit, settle at rest, and never trip the pop meter', async () => {
        const format = navigator.gpu.getPreferredCanvasFormat();
        const screen = device.createTexture({ size: [800, 450], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
        try {
            look.plain = false;
            look.wind = 0;
            look.sun = new Day(PLACE, 15.5).sun;
            renderer.resize(800, 450, 800, 450);
            camera.heading = [0, 0, 1];
            await stand(PLACE, 1.7, 0.5, 0.25);
            await settle();

            // Compare clear sky vs broken clouds on the sky pixels.
            look.clouds = 0;
            renderer.frame(camera.view(), null);
            await idle();
            const clear = await readLight();
            look.clouds = DEFAULT_LOOK.clouds;
            renderer.frame(camera.view(), null);
            await idle();
            const cloudy = await readLight();
            const clearRgb = toned(clear, renderer.exposure);
            const cloudyRgb = toned(cloudy, renderer.exposure);
            let skyPixels = 0, changedSky = 0, nans = 0;
            for (let i = 0; i < 800 * 450; i++) {
                if (!Number.isFinite(cloudy[i * 4]!) || !Number.isFinite(cloudy[i * 4 + 1]!) || !Number.isFinite(cloudy[i * 4 + 2]!)) nans++;
                if (clear[i * 4 + 3] === 0) {
                    skyPixels++;
                    const d = (Math.abs(clearRgb[i * 3]! - cloudyRgb[i * 3]!) + Math.abs(clearRgb[i * 3 + 1]! - cloudyRgb[i * 3 + 1]!) + Math.abs(clearRgb[i * 3 + 2]! - cloudyRgb[i * 3 + 2]!)) / 3;
                    if (d > 4) changedSky++;
                }
            }
            must(nans === 0, `${nans} NaN pixels with clouds on`);
            must(skyPixels > 20000 && changedSky > skyPixels * 0.15, `clouds barely visible in sky: ${changedSky} of ${skyPixels} sky pixels changed`);

            // Temporal convergence at rest (48 frames -> frame 48 vs 49).
            upscaler.forget();
            renderer.clouds.forgetHistory();
            for (let i = 0; i < 48; i++) { renderer.frame(camera.view(), screen.createView()); await idle(); }
            const a = await readScreen(screen, format);
            renderer.frame(camera.view(), screen.createView());
            await idle();
            const b = await readScreen(screen, format);
            const diffs = new Float32Array(800 * 450);
            let sum = 0;
            for (let i = 0; i < 800 * 450; i++) {
                const v = (Math.abs(a[i * 3]! - b[i * 3]!) + Math.abs(a[i * 3 + 1]! - b[i * 3 + 1]!) + Math.abs(a[i * 3 + 2]! - b[i * 3 + 2]!)) / 3;
                diffs[i] = v;
                sum += v;
            }
            diffs.sort();
            const stillMean = sum / diffs.length;
            const stillP99 = diffs[Math.floor(diffs.length * 0.99)]!;
            must(stillMean < 0.6 && stillP99 < 4, `clouds did not settle at rest: mean ${stillMean.toFixed(2)}, p99 ${stillP99.toFixed(1)}`);

            // Pop meter at rest with clouds on must see zero false cloud pops.
            look.pops = true;
            for (let i = 0; i < 8; i++) { renderer.frame(camera.view(), screen.createView()); await idle(); }
            await new Promise((done) => { setTimeout(done, 80); });
            const popPatch = renderer.popped.patch;
            look.pops = false;
            must(popPatch <= 1, `pop meter reported ${popPatch} of 255 at rest with clouds on`);

            // Orbit thin planetary cloud layer check.
            const len = Math.hypot(...PLACE);
            const orbitEye: Vec3 = [PLACE[0] / len * RADIUS * 2.9, PLACE[1] / len * RADIUS * 2.9, PLACE[2] / len * RADIUS * 2.9];
            camera.look(orbitEye, [0, 0, 0]);
            renderer.deep = RADIUS * 1.9;
            await settle();
            look.clouds = 0;
            renderer.frame(camera.view(), null);
            await idle();
            const orbClear = await readLight();
            look.clouds = DEFAULT_LOOK.clouds;
            renderer.frame(camera.view(), null);
            await idle();
            const orbCloud = await readLight();
            const ocRgb = toned(orbClear, renderer.exposure);
            const odRgb = toned(orbCloud, renderer.exposure);
            let planetPx = 0, orbChanged = 0;
            for (let i = 0; i < 800 * 450; i++) {
                must(Number.isFinite(orbCloud[i * 4]!), `NaN pixel from orbit at ${i}`);
                if (orbClear[i * 4 + 3]! > 0) {
                    planetPx++;
                    const d = (Math.abs(ocRgb[i * 3]! - odRgb[i * 3]!) + Math.abs(ocRgb[i * 3 + 1]! - odRgb[i * 3 + 1]!) + Math.abs(ocRgb[i * 3 + 2]! - odRgb[i * 3 + 2]!)) / 3;
                    if (d > 5) orbChanged++;
                }
            }
            must(planetPx > 10000 && orbChanged > planetPx * 0.15, `orbit clouds barely visible: ${orbChanged} of ${planetPx} planet pixels changed`);

            // Inside-the-cloud-layer horizon continuity check: no horizontal cutline across the tangent horizon.
            const insideEye: Vec3 = [PLACE[0] / len * (RADIUS + 3600), PLACE[1] / len * (RADIUS + 3600), PLACE[2] / len * (RADIUS + 3600)];
            camera.look(insideEye, [insideEye[0] + 30, insideEye[1] + 8, insideEye[2] + 20]);
            camera.pitch = 0.04;
            renderer.deep = 2000;
            look.sun = new Day(PLACE, 16.8).sun;
            look.clouds = DEFAULT_LOOK.clouds;
            renderer.frame(camera.view(), null);
            await idle();
            const insideRaw = await readLight();
            const insideImg = toned(insideRaw, renderer.exposure);
            // Measure per-row jump on same-side pixels, then test for a sharp single-row cutline spike above neighbours.
            const y0 = 204, y1 = 282;
            const rowFrac = new Float32Array(y1 - y0);
            for (let y = y0; y < y1; y++) {
                let skyCount = 0, bandJump = 0;
                for (let x = 0; x < 800; x++) {
                    const wA = insideRaw[(y * 800 + x) * 4 + 3]!;
                    const wB = insideRaw[((y + 2) * 800 + x) * 4 + 3]!;
                    const farA = wA === 0 || renderer.deep / wA > 10000;
                    const farB = wB === 0 || renderer.deep / wB > 10000;
                    if (farA && farB && (wA === 0) === (wB === 0)) {
                        const a0 = (y * 800 + x) * 3, b0 = ((y + 2) * 800 + x) * 3;
                        const d = (Math.abs(insideImg[a0]! - insideImg[b0]!) + Math.abs(insideImg[a0 + 1]! - insideImg[b0 + 1]!) + Math.abs(insideImg[a0 + 2]! - insideImg[b0 + 2]!)) / 3;
                        if (d > 22) bandJump++;
                        skyCount++;
                    }
                }
                rowFrac[y - y0] = skyCount > 100 ? bandJump / skyCount : 0;
            }
            let worstSpike = 0;
            for (let i = 6; i < rowFrac.length - 6; i++) {
                const bg = 0.5 * (rowFrac[i - 6]! + rowFrac[i + 6]!);
                worstSpike = Math.max(worstSpike, rowFrac[i]! - bg);
            }
            must(worstSpike < 0.12, `horizontal cutline inside the cloud layer: single-row spike ${(100 * worstSpike).toFixed(0)} %`);

            // From-above stability check (~8.8 km up looking down over clouds with ground beneath): no Bayer strobing or shaking.
            const aboveEye: Vec3 = [PLACE[0] / len * (RADIUS + 8800), PLACE[1] / len * (RADIUS + 8800), PLACE[2] / len * (RADIUS + 8800)];
            camera.look(aboveEye, [aboveEye[0] + 30, aboveEye[1] + 8, aboveEye[2] + 20]);
            camera.pitch = -0.26;
            renderer.deep = 4000;
            look.sun = new Day(PLACE, 16.8).sun;
            look.clouds = DEFAULT_LOOK.clouds;
            upscaler.forget();
            renderer.clouds.forgetHistory();
            for (let i = 0; i < 32; i++) { renderer.frame(camera.view(), screen.createView()); await idle(); }
            const ab0 = await readScreen(screen, format);
            renderer.frame(camera.view(), screen.createView());
            await idle();
            const ab1 = await readScreen(screen, format);
            const abDiffs = new Float32Array(800 * 450);
            let abSum = 0;
            for (let i = 0; i < 800 * 450; i++) {
                const v = (Math.abs(ab0[i * 3]! - ab1[i * 3]!) + Math.abs(ab0[i * 3 + 1]! - ab1[i * 3 + 1]!) + Math.abs(ab0[i * 3 + 2]! - ab1[i * 3 + 2]!)) / 3;
                abDiffs[i] = v;
                abSum += v;
            }
            abDiffs.sort();
            const abMean = abSum / abDiffs.length;
            const abP99 = abDiffs[Math.floor(abDiffs.length * 0.99)]!;
            must(abMean < 0.6 && abP99 < 4, `clouds shook from above: mean ${abMean.toFixed(2)}, p99 ${abP99.toFixed(1)}`);

            // Edge-of-space limb check (~70 km up): deep space above the atmosphere must stay dark with zero cirrus curtain.
            const highEye: Vec3 = [PLACE[0] / len * (RADIUS + 70800), PLACE[1] / len * (RADIUS + 70800), PLACE[2] / len * (RADIUS + 70800)];
            camera.look(highEye, [highEye[0] + 30, highEye[1] + 8, highEye[2] + 20]);
            camera.pitch = 0.02;
            renderer.deep = 40000;
            look.sun = new Day(PLACE, 15.5).sun;
            look.clouds = 0;
            renderer.frame(camera.view(), null);
            await idle();
            const spaceClear = toned(await readLight(), renderer.exposure);
            look.clouds = DEFAULT_LOOK.clouds;
            renderer.frame(camera.view(), null);
            await idle();
            const spaceCloud = toned(await readLight(), renderer.exposure);
            // Rows 150..235 sit in the exact cone above the atmospheric limb where a missed cirrus sphere once painted grey.
            let spaceDiffSum = 0, spaceCount = 0;
            for (let y = 150; y < 235; y++) {
                for (let x = 100; x < 700; x++) {
                    const idx = (y * 800 + x) * 3;
                    // Only compare dark outer-space pixels away from the sun disc glare.
                    if (spaceClear[idx]! < 15 && spaceClear[idx + 1]! < 15 && spaceClear[idx + 2]! < 15) {
                        spaceDiffSum += (Math.abs(spaceClear[idx]! - spaceCloud[idx]!) + Math.abs(spaceClear[idx + 1]! - spaceCloud[idx + 1]!) + Math.abs(spaceClear[idx + 2]! - spaceCloud[idx + 2]!)) / 3;
                        spaceCount++;
                    }
                }
            }
            const spaceLeak = spaceCount > 0 ? spaceDiffSum / spaceCount : 0;
            must(spaceCount > 5000 && spaceLeak < 0.5, `clouds leaked into outer space at 70 km: mean diff ${spaceLeak.toFixed(2)} of 255`);

            return `ground ${(100 * changedSky / skyPixels).toFixed(0)} % sky clouded, rest delta ${stillMean.toFixed(2)} (p99 ${stillP99.toFixed(1)}), above delta ${abMean.toFixed(2)} (p99 ${abP99.toFixed(1)}), pops ${popPatch}, inside spike ${(100 * worstSpike).toFixed(0)} %, space leak ${spaceLeak.toFixed(2)}, orbit ${(100 * orbChanged / planetPx).toFixed(0)} % planet clouded`;
        } finally {
            screen.destroy();
            restore();
        }
    });

    await check('A dark cloud meets the ridge without a bright outline', async () => {
        const { deep } = renderer;
        try {
            Object.assign(look, { plain: false, wind: 0, clouds: DEFAULT_LOOK.clouds, sun: new Day(PLACE, 15.5).sun });
            renderer.resize(1440, 842);
            renderer.deep = 100;
            const eye = PLACE.map(v => v / Math.hypot(...PLACE) * (RADIUS + 1420)) as Vec3;
            camera.look(eye, [eye[0] + 30, eye[1] + 8, eye[2] + 20]);
            camera.pitch = 0.025;
            await settle();
            const raw = await readLight();
            const light = toned(raw, renderer.exposure);
            const { width, height } = renderer;
            let tested = 0, bright = 0;
            // On a smooth, dark stretch of cloud the last sky pixel should not be lighter than
            // both the mountain and the sky just above it. Leave natural breaks in the cloud out.
            for (let x = 0; x < width; x++) {
                let y = 0;
                while (y < height && raw[(y * width + x) * 4 + 3] === 0) y++;
                if (y < 12 || y >= height - 4) continue;
                const at = (dy: number): number => light[((y + dy) * width + x) * 3 + 1]!;
                if (Math.abs(at(-10) - at(-5)) > 3 || at(-5) > 150 || at(2) >= at(-5)) continue;
                tested++;
                if (Math.max(at(-1), at(-2)) > Math.max(at(-5), at(-10)) + 8) bright++;
            }
            const report = `bright rim along ${bright} of ${tested} columns under dark cloud`;
            must(tested > width / 5 && bright < 0.05 * tested, report);
            return report;
        } finally {
            renderer.deep = deep;
            restore();
        }
    });

    await check('Cloud density stays at the same places as the eye climbs and moves sideways', async () => {
        const program = await computeProgram(gpu, 'check-clouds', { entry: 'density' });
        const out = device.createBuffer({ size: 4096 * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        const origin = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        const { prepare } = t.ground;
        try {
            const [uniform, cells, , , repeat] = renderer.clouds.looks;
            const group = bind(gpu, program, renderer.uniform, uniform!, cells!, null, null, repeat!, null, out, origin);
            Object.assign(look, { plain: false, wind: 0, clouds: DEFAULT_LOOK.clouds });
            t.ground.prepare = undefined;
            renderer.clouds.forget();
            const start = PLACE.map(v => v / Math.hypot(...PLACE) * (RADIUS + 3600)) as Vec3;
            const sample = async (eye: Vec3): Promise<Float32Array> => {
                camera.look(eye, [0, 0, 0]);
                renderer.frame(camera.view(), null);
                device.queue.writeBuffer(origin, 0, new Float32Array(start.map((v, k) => (v - eye[k]!) / 1000)));
                const encoder = device.createCommandEncoder();
                const pass = encoder.beginComputePass();
                pass.setPipeline(program);
                pass.setBindGroup(0, group);
                pass.dispatchWorkgroups(64);
                pass.end();
                device.queue.submit([encoder.finish()]);
                return new Float32Array(await read(out));
            };
            const here = await sample(start);
            const there = await sample([start[0] + 24000, start[1] + 5000, start[2] - 6000]);
            const errors = [0, 1].map(k => {
                let sum = 0, mass = 0;
                for (let i = k; i < here.length; i += 2) {
                    sum += Math.abs(here[i]! - there[i]!);
                    mass += here[i]!;
                }
                must(mass > 1, `no cloud in layer ${k}`);
                return sum / mass;
            });
            const report = `change in density relative to mass: low ${(100 * errors[0]!).toFixed(3)} %, high ${(100 * errors[1]!).toFixed(3)} %`;
            must(errors.every(e => e < 0.005), report);
            return report;
        } finally {
            origin.destroy();
            out.destroy();
            t.ground.prepare = prepare;
            restore();
        }
    });

    await check('Cloud edges hold during flight through the deck', async () => {
        const screen = device.createTexture({ size: [1024, 599], format: navigator.gpu.getPreferredCanvasFormat(), usage: GPUTextureUsage.RENDER_ATTACHMENT });
        const { prepare } = t.ground;
        const { deep } = renderer;
        const { upscale } = look;
        try {
            Object.assign(look, { plain: false, wind: 0, clouds: DEFAULT_LOOK.clouds, sun: new Day(PLACE, 15.5).sun, upscale: true });
            renderer.resize(screen.width, screen.height);
            renderer.deep = 3080;
            const start = PLACE.map(v => v / Math.hypot(...PLACE) * (RADIUS + 4400)) as Vec3;
            camera.look(start, [start[0] + 30, start[1] + 8, start[2] + 20]);
            camera.pitch = -0.12;
            await settle();
            t.ground.prepare = undefined;
            upscaler.forget();
            renderer.clouds.forget();
            const target = screen.createView();
            const { ahead, right } = camera.view();
            for (let i = 0; i < 32; i++) { renderer.frame(camera.view(), target); await idle(); }

            // A passing edge changes opacity in one direction. Count only the part that reverses in a single
            // frame. Use the clouds themselves: the ground has its own motion and another round of smoothing.
            let a: Float32Array | undefined, b: Float32Array | undefined;
            let total = 0, changed = 0, jumps = 0, cloud = 0;
            for (let i = 0; i < 26; i++) {
                camera.eye = start.map((x, k) => x + i * 2 * (0.8 * ahead[k]! + 0.6 * right[k]!)) as Vec3;
                renderer.frame(camera.view(), target);
                const image = renderer.clouds.result!;
                const c = await readLight(image);
                if (a && b) {
                    for (let y = image.height >> 2; y < image.height * 0.84; y++) {
                        for (let x = 5; x < image.width - 5; x++) {
                            const j = (y * image.width + x) * 4 + 3;
                            const v = b[j]!;
                            const reversal = Math.max(0, v - Math.max(a[j]!, c[j]!), Math.min(a[j]!, c[j]!) - v);
                            if (reversal > 0.10) jumps++;
                            changed += reversal;
                            cloud += 1 - v;
                            total++;
                        }
                    }
                }
                a = b;
                b = c;
            }
            const report = `50 m across cloud edges: mean reversal ${(100 * changed / total).toFixed(3)} %, ${jumps} of ${total} over 10 %, mean opacity ${(100 * cloud / total).toFixed(1)} %`;
            must(cloud > 0.1 * total && cloud < 0.9 * total && changed < 0.001 * total && jumps < 0.0005 * total, report);
            return report;
        } finally {
            screen.destroy();
            t.ground.prepare = prepare;
            renderer.deep = deep;
            look.upscale = upscale;
            restore();
        }
    });
}
