/** WHY: read the six fluxes around real wet voxels independently of
 * the GPU pressure stencil. A surface animation cannot pass this. */
import type { Camera, Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import type { Water } from '../gpu/water.ts';
import { oceanAt } from '../world/current.ts';
import { beach, shore, waterline as waterlinePose } from '../world/coast.ts';
import { RADIUS, type Ground } from '../world/ground.ts';

/** How far one pixel of the water may lie between the short way and the long one. A few pixels in half a million fall on another side of a
 * comparison when the compiler rounds otherwise. How many they are, and the mean, are held far tighter. */
const ONE_PIXEL = 0.01;

export async function readVolume(gpu: Gpu, sea: Water): Promise<{ raw: Float32Array; final: Float32Array }> {
    const ocean = sea.surf.ocean;
    const { width, height, depthOrArrayLayers: layers } = ocean.field;
    const size = width * height * layers;
    const read = gpu.device.createBuffer({ size: size * 24, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const encoder = gpu.device.createCommandEncoder();
    encoder.copyBufferToBuffer(ocean.provisional, 0, read, 0, size * 16);
    encoder.copyTextureToBuffer({ texture: ocean.field },
        { buffer: read, offset: size * 16, bytesPerRow: width * 8, rowsPerImage: height }, [width, height, layers]);
    gpu.device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const data = read.getMappedRange();
    const raw = new Float32Array(data, 0, size * 4).slice();
    const half = new Float16Array(data, size * 16);
    const final = new Float32Array(half.length);
    for (let i = 0; i < half.length; i++) final[i] = half[i]!;
    read.unmap();
    read.destroy();
    return { raw, final };
}

export async function oceanHolds(gpu: Gpu, sea: Water, offshore: boolean) {
    const ocean = sea.surf.ocean;
    const { width, height, depthOrArrayLayers: layers } = ocean.field;
    const { raw, final } = await readVolume(gpu, sea);
    let before = 0, after = 0, rock = 0, leaks = 0, deep = 0, mixed = 0, wet = 0;
    const faces = [4, 4 * width, 4 * width * height];
    for (let z = 1; z < layers - 1; z++) for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
        const at = 4 * (x + width * (y + height * z));
        if (raw[at + 3] === -2) continue;
        if (raw[at + 3] === -1) {
            rock++;
            if (final[at] || final[at+1] || final[at+2] || final[at+3]) leaks++;
            continue;
        }
        wet++;
        let d0 = 0, d1 = 0;
        for (let axis = 0; axis < 3; axis++) {
            const stride = faces[axis]!;
            const open = raw[at + stride + 3] !== -1;
            if (!open && final[at + axis] !== 0) leaks++;
            d0 += (open ? raw[at + axis]! : 0) - raw[at - stride + axis]!;
            d1 += final[at + axis]! - final[at - stride + axis]!;
        }
        before += d0 * d0;
        after += d1 * d1;
        if (z < layers - 8 && Math.abs(final[at + 2]!) > 0.001) deep++;
        if (final[at + 3]! > 0.002) mixed++;
    }
    const finite = final.every(Number.isFinite);
    const ratio = Math.sqrt(after / before);
    const detail = `${wet} water, ${rock} solid, ${leaks} leaks, ${deep} moving at depth, ${mixed} aerated, residual ${(100 * ratio).toFixed(1)}%`;
    if (!finite || !(ratio < 0.8) || wet < 500 || rock < 500 || (offshore ? deep < 1000 : mixed < 10) || leaks) throw new Error(detail);

    // Far from the current grid, compare vertical flow to the derivative
    // of the incident pressure head and check the hydrostatic limit.
    const time = sea.seconds;
    try {
        for (const up of [[1,0,0], [0,0,-1], [0,0.6,0.8]]) {
            const point = (depth: number) => up.map(v => v * (RADIUS + sea.level - depth)) as Vec3;
            sea.seconds = time;
            const speed = oceanAt(point(4), sea).vertical;
            sea.seconds = time + 0.001;
            const plus = oceanAt(point(4), sea).pressure;
            sea.seconds = time - 0.001;
            const minus = oceanAt(point(4), sea).pressure;
            if (Math.abs(speed - (plus - minus) / (0.002 * 1025 * 9.81)) > 1e-5) throw new Error('Offshore pressure motion');
            const abyss = oceanAt(point(1000), sea);
            if (Math.abs(abyss.pressure - 1025 * 9810) > 0.01 || Math.hypot(...abyss.horizontal, abyss.vertical) > 1e-6) {
                throw new Error('Deep ocean did not settle');
            }
        }
    } finally { sea.seconds = time; }
    return detail;
}

// Compare optimised solve + air rendering against the untouched reference across
// shore, dive, moving grid scroll and paused grid scroll on matched frozen ground.
export async function oceanParityHolds(
    gpu: Gpu, renderer: Renderer, sea: Water, ground: Ground, camera: Camera,
    shoreEye: Vec3, shoreRight: Vec3, shoreHeading: Vec3, shorePitch: number,
    settle: (gpu: Gpu, renderer: Renderer, ground: Ground, camera: Camera) => Promise<void>,
    read: (gpu: Gpu, texture: GPUTexture) => Promise<{ light: Float32Array }>,
): Promise<string> {
    const placeAt = (forward: number, side: number, height: number): Vec3 => {
        const p = shoreEye.map((v, k) => v + forward * shoreHeading[k]! + side * shoreRight[k]!);
        const len = Math.hypot(...p);
        return p.map(v => v * (RADIUS + height) / len) as Vec3;
    };
    const cases = [
        { name: 'shore', eye: [...shoreEye] as Vec3, pitch: shorePitch, deep: 6, swell: 1.8, move: false, pauseScroll: false },
        { name: 'offshore', eye: placeAt(70, -13, 5), pitch: -0.35, deep: 6, swell: 1.4, move: false, pauseScroll: false },
        { name: 'dive', eye: placeAt(34, -13, -4), pitch: 0.07, deep: 1.7, swell: 1.0, move: false, pauseScroll: false },
        { name: 'scroll', eye: placeAt(34, -13, -3.5), pitch: 0.05, deep: 1.7, swell: 1.2, move: true, pauseScroll: false },
        { name: 'paused-scroll', eye: placeAt(34, -13, -3.5), pitch: 0.05, deep: 1.7, swell: 1.2, move: true, pauseScroll: true },
    ] as const;

    const savedPrepare = ground.prepare;
    const savedInteraction = sea.interaction;
    const savedSwell = sea.swell;
    const savedOcean = sea.ocean;
    const savedFast = sea.fastOcean;
    const savedLevel = sea.level;
    const savedWaves = sea.waves;
    const savedFoam = sea.foam;
    const savedDamp = sea.damp;
    const savedSpray = sea.spray;
    const savedBreakers = sea.breakers;
    const savedBubbles = sea.bubbles;
    const savedKelp = sea.kelp;
    const savedLagoon = sea.lagoon;
    const savedFleck = sea.flecks;
    const savedSilt = sea.silt;
    const savedCurrent = sea.current;

    const savedMoving = renderer.moving;
    const savedChartsDraw = renderer.charts.draw;
    let worstRaw = 0, worstField = 0, worstImg = 0, totalClass = 0, totalDepth = 0, totalChanged = 0;
    const parts: string[] = [];
    try {
        renderer.moving = false;
        sea.interaction = 1;
        sea.ocean = 1;
        sea.level = 0;
        sea.waves = sea.foam = sea.damp = sea.breakers = sea.bubbles = sea.kelp = sea.lagoon = sea.flecks = sea.silt = sea.current = 1;
        // Spray appends alpha-blended streaks in GPU atomicAdd order; disable only
        // spray during pixel-exact parity so overlapping drop order does not add noise.
        sea.spray = 0;
        for (const c of cases) {
            camera.eye = [...c.eye] as Vec3;
            camera.pitch = c.pitch;
            renderer.deep = c.deep;
            sea.swell = c.swell;
            ground.prepare = savedPrepare;
            await settle(gpu, renderer, ground, camera);
            const baseEye = [...camera.eye] as Vec3;
            const baseRight = [...camera.view().right] as Vec3;
            const baseUp = baseEye.map(v => v / Math.hypot(...baseEye)) as Vec3;
            ground.prepare = undefined;
            let frozenBed: GPUTexture | null = null;
            if (c.move) {
                // Capture one deterministic opaque bed at the final camera pose so
                // per-turn shadow jitter in shade.wgsl does not differ between arms.
                const finalEye = c.pauseScroll
                    ? baseEye.map((v, k) => v + 1.9 * baseRight[k]! - 0.8 * baseUp[k]!) as Vec3
                    : baseEye.map((v, k) => v + 0.9 * baseUp[k]!) as Vec3;
                camera.eye = finalEye;
                renderer.frame(camera.view(), null);
                await gpu.device.queue.onSubmittedWorkDone();
                frozenBed = gpu.device.createTexture({
                    size: [renderer.width, renderer.height], format: 'rgba16float',
                    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
                });
                const enc = gpu.device.createCommandEncoder();
                enc.copyTextureToTexture({ texture: renderer.smoothed! }, { texture: frozenBed }, [renderer.width, renderer.height]);
                gpu.device.queue.submit([enc.finish()]);
                await gpu.device.queue.onSubmittedWorkDone();
            }

            const runArm = async (fast: boolean) => {
                sea.fastOcean = fast;
                sea.seconds = 0;
                camera.eye = [...baseEye] as Vec3;
                sea.surf.ocean.dispatches = 0;
                sea.surf.ocean.scrolls = 0;
                const steps = c.move ? 36 : 48;
                const input = renderer.smoothed!, output = renderer.picture!;
                const stepWater = (show: boolean, bed = input) => {
                    const encoder = gpu.device.createCommandEncoder();
                    const run = (label: string, program: GPUComputePipeline, group: GPUBindGroup, x: number, y: number) => {
                        const pass = encoder.beginComputePass({ label });
                        pass.setPipeline(program);
                        pass.setBindGroup(0, group);
                        pass.dispatchWorkgroups(x, y);
                        pass.end();
                    };
                    const group = sea.prepare(camera.eye, renderer.uniform, bed, output, renderer.charts, renderer.air, ground.ground!, run, renderer.pieces, true, renderer.offsets!);
                    if (show) {
                        if (sea.growing) sea.surf.vegetation(encoder, {}, run);
                        sea.render(encoder, label => ({ label }), group, renderer.width, renderer.height, false);
                        if (sea.splashing || sea.submerged) sea.surf.draw(encoder, {}, sea.submerged);
                    }
                    gpu.device.queue.submit([encoder.finish()]);
                };
                for (let tick = 1; tick <= steps; tick++) {
                    sea.seconds = tick / 60;
                    if (c.move) {
                        const a = tick * 2 * Math.PI / 36;
                        const sx = 2.0 * Math.sin(a), sy = 0.9 * Math.cos(a);
                        camera.eye = baseEye.map((v, k) => v + sx * baseRight[k]! + sy * baseUp[k]!) as Vec3;
                        renderer.frame(camera.view(), null);
                    } else {
                        stepWater(tick === steps && !c.pauseScroll);
                    }
                    if (tick % 6 === 0) await gpu.device.queue.onSubmittedWorkDone();
                }
                if (c.pauseScroll) {
                    // Hold clock still and shift camera by multiple voxels to trigger paused scroll.
                    const before = sea.surf.ocean.scrolls;
                    camera.eye = baseEye.map((v, k) => v + 1.9 * baseRight[k]! - 0.8 * baseUp[k]!) as Vec3;
                    renderer.frame(camera.view(), null);
                    await gpu.device.queue.onSubmittedWorkDone();
                    if (sea.surf.ocean.scrolls <= before) throw new Error('Paused scroll did not scroll grid');
                }
                if (frozenBed) {
                    // Re-render only the final water composite over the shared opaque bed (dt = 0).
                    stepWater(true, frozenBed);
                }
                await gpu.device.queue.onSubmittedWorkDone();
                if (sea.surf.ocean.dispatches < steps) throw new Error(`Missing ocean dispatches in ${c.name}`);
                if (c.move && sea.surf.ocean.scrolls < 4) throw new Error(`Missing grid scrolls in ${c.name}`);
                const vol = await readVolume(gpu, sea);
                const pic = (await read(gpu, renderer.picture!)).light;
                return { ...vol, pic };
            };

            const ref = await runArm(false);
            const opt = await runArm(true);
            frozenBed?.destroy();

            let rawMax = 0, fieldMax = 0, fieldSq = 0, classDiffs = 0, worstAt = '';
            for (let i = 0; i < ref.raw.length; i += 4) {
                const rc = ref.raw[i + 3]! < 0 ? ref.raw[i + 3]! : 0;
                const oc = opt.raw[i + 3]! < 0 ? opt.raw[i + 3]! : 0;
                if (rc !== oc) classDiffs++;
                for (let k = 0; k < 4; k++) {
                    const dr = Math.abs(ref.raw[i + k]! - opt.raw[i + k]!);
                    if (dr > rawMax) {
                        rawMax = dr;
                        const v = i / 4;
                        worstAt = `(${v % 64},${(v >> 6) % 64},${v >> 12})[${k}] ref=${ref.raw[i + k]} opt=${opt.raw[i + k]} fref=${ref.final[i + k]} fopt=${opt.final[i + k]}`;
                    }
                    const df = Math.abs(ref.final[i + k]! - opt.final[i + k]!);
                    if (df > fieldMax) fieldMax = df;
                    fieldSq += df * df;
                }
            }
            let imgMax = 0, imgSum = 0, depthDiffs = 0, changedPx = 0;
            for (let i = 0; i < ref.pic.length; i += 4) {
                if (ref.pic[i + 3] !== opt.pic[i + 3]) depthDiffs++;
                let pxDiff = 0;
                for (let k = 0; k < 3; k++) {
                    const d = Math.abs(ref.pic[i + k]! - opt.pic[i + k]!);
                    if (d > pxDiff) pxDiff = d;
                    if (d > imgMax) imgMax = d;
                    imgSum += d;
                }
                if (pxDiff > 0) changedPx++;
            }
            const fieldRms = Math.sqrt(fieldSq / ref.final.length);
            const imgMean = imgSum / (ref.pic.length * 0.75);
            worstRaw = Math.max(worstRaw, rawMax);
            worstField = Math.max(worstField, fieldMax);
            worstImg = Math.max(worstImg, imgMax);
            totalClass += classDiffs;
            totalDepth += depthDiffs;
            totalChanged += changedPx;
            parts.push(`${c.name}(raw=${rawMax.toExponential(1)},fld=${fieldMax.toExponential(1)},img=${imgMax.toExponential(1)}/mean=${imgMean.toExponential(1)},px=${changedPx})`);
            // The picture is kept in 16-bit floats: between an eighth and a quarter one step is 2^-13. One step apart is rounding.
            if (classDiffs || depthDiffs || rawMax > 0 || fieldMax > 0 || imgMean > 1e-8 || imgMax > 2 ** -13 || changedPx > 100) {
                throw new Error(`Ocean parity failed on ${c.name}: class=${classDiffs}, depth=${depthDiffs}, rawMax=${rawMax} @ ${worstAt}, fieldMax=${fieldMax}, fieldRms=${fieldRms}, imgMax=${imgMax}, imgMean=${imgMean}, px=${changedPx}`);
            }
        }
        return `parity ok [class=${totalClass}, depth=${totalDepth}, worstRaw=${worstRaw.toExponential(1)}, worstField=${worstField.toExponential(1)}, worstImg=${worstImg.toExponential(1)}, changedPx=${totalChanged}] ${parts.join(' ')}`;
    } finally {
        renderer.moving = savedMoving;
        renderer.charts.draw = savedChartsDraw;
        ground.prepare = savedPrepare;
        sea.interaction = savedInteraction;
        sea.swell = savedSwell;
        sea.ocean = savedOcean;
        sea.fastOcean = savedFast;
        sea.level = savedLevel;
        sea.waves = savedWaves;
        sea.foam = savedFoam;
        sea.damp = savedDamp;
        sea.spray = savedSpray;
        sea.breakers = savedBreakers;
        sea.bubbles = savedBubbles;
        sea.kelp = savedKelp;
        sea.lagoon = savedLagoon;
        sea.flecks = savedFleck;
        sea.silt = savedSilt;
        sea.current = savedCurrent;
    }
}

// Compare optimised above-water + shadow paths against the original production path
// across shore breakers, beach pools, kelp shallows, offshore, grazing, waterline and dive.
export async function surfaceParityHolds(
    gpu: Gpu, renderer: Renderer, sea: Water, ground: Ground, camera: Camera,
    shoreEye: Vec3, shoreRight: Vec3, shoreHeading: Vec3, _shorePitch: number,
    settle: (gpu: Gpu, renderer: Renderer, ground: Ground, camera: Camera) => Promise<void>,
    read: (gpu: Gpu, texture: GPUTexture) => Promise<{ light: Float32Array }>,
): Promise<string> {
    const placeAt = (forward: number, side: number, height: number): Vec3 => {
        const p = shoreEye.map((v, k) => v + forward * shoreHeading[k]! + side * shoreRight[k]!);
        const len = Math.hypot(...p);
        return p.map(v => v * (RADIUS + height) / len) as Vec3;
    };
    const cases = [
        { name: 'shore', setup: () => { shore(camera); renderer.deep = 6; sea.level = 0; sea.swell = 1.8; sea.swash.ready = false; }, pools: false, ticks: [12, 36] },
        { name: 'beach', setup: () => { beach(camera); renderer.deep = 1.7; sea.level = 1.39; sea.swell = 1.0; sea.swash.ready = true; }, pools: true, ticks: [36, 72] },
        { name: 'shallows', setup: () => { shore(camera); camera.eye = placeAt(34, -13, 5); camera.pitch = -0.72; renderer.deep = 1.7; sea.level = 0; sea.swell = 1.0; sea.swash.ready = false; }, pools: false, ticks: [12, 36] },
        { name: 'offshore', setup: () => { shore(camera); camera.eye = placeAt(70, -13, 5); camera.pitch = -0.35; renderer.deep = 6; sea.level = 0; sea.swell = 1.4; sea.swash.ready = false; }, pools: false, ticks: [12, 36] },
        { name: 'grazing', setup: () => { shore(camera, 6); camera.turn(-0.94); camera.pitch = -0.08; renderer.deep = 6; sea.level = 0; sea.swell = 1.4; sea.swash.ready = false; }, pools: false, ticks: [12, 36] },
        { name: 'waterline', setup: () => { waterlinePose(camera, 0, 0.4, 1.2, sea.port); renderer.deep = 1.7; sea.level = 0; sea.swell = 1.2; sea.swash.ready = false; }, pools: false, ticks: [12, 36] },
        { name: 'dive', setup: () => { shore(camera); camera.eye = placeAt(34, -13, -4); camera.pitch = 0.07; renderer.deep = 1.7; sea.level = 0; sea.swell = 1.0; sea.swash.ready = false; }, pools: false, ticks: [12, 36] },
    ] as const;

    const savedPrepare = ground.prepare;
    const savedMoving = renderer.moving;
    const savedFastSurface = sea.fastSurface;
    const savedFastOcean = sea.fastOcean;
    const savedSpray = sea.spray;
    const savedSwashReady = sea.swash.ready;
    const savedLevel = sea.level;
    const savedSwell = sea.swell;
    const savedOcean = sea.ocean;
    const savedInteraction = sea.interaction;
    let worstImg = 0, worstMean = 0, totalDepth = 0, totalChanged = 0;
    const parts: string[] = [];
    try {
        renderer.moving = false;
        sea.fastOcean = true;
        sea.ocean = 1;
        sea.interaction = 1;
        sea.waves = sea.foam = sea.damp = sea.breakers = sea.bubbles = sea.kelp = sea.lagoon = sea.flecks = sea.silt = sea.current = sea.reflections = sea.refraction = sea.glint = sea.caustics = sea.wind = sea.offshore = sea.rollers = 1;
        // Disable spray only during pixel-exact parity since atomicAdd order varies per draw.
        sea.spray = 0;
        for (const c of cases) {
            c.setup();
            ground.prepare = savedPrepare;
            await settle(gpu, renderer, ground, camera);
            ground.prepare = undefined;
            const input = renderer.smoothed!, output = renderer.picture!;
            const runArm = async (fast: boolean) => {
                sea.fastSurface = fast;
                sea.seconds = 0;
                if (c.pools) sea.swash.reset();
                const snaps: Float32Array[] = [];
                const lastTick = c.ticks[c.ticks.length - 1]!;
                for (let tick = 1; tick <= lastTick; tick++) {
                    sea.seconds = tick / 60;
                    const show = (c.ticks as readonly number[]).includes(tick);
                    const encoder = gpu.device.createCommandEncoder();
                    const run = (label: string, program: GPUComputePipeline, group: GPUBindGroup, x: number, y: number) => {
                        const pass = encoder.beginComputePass({ label });
                        pass.setPipeline(program);
                        pass.setBindGroup(0, group);
                        pass.dispatchWorkgroups(x, y);
                        pass.end();
                    };
                    const group = sea.prepare(camera.eye, renderer.uniform, input, output, renderer.charts, renderer.air, ground.ground!, run, renderer.pieces, true, renderer.offsets!);
                    if (show) {
                        if (sea.growing) sea.surf.vegetation(encoder, {}, run);
                        if (sea.swash.active) sea.swash.liquid.render(encoder, undefined);
                        sea.render(encoder, label => ({ label }), group, renderer.width, renderer.height, false);
                        if (sea.submerged) sea.surf.draw(encoder, {}, true);
                    }
                    gpu.device.queue.submit([encoder.finish()]);
                    if (show) {
                        await gpu.device.queue.onSubmittedWorkDone();
                        snaps.push((await read(gpu, output)).light);
                    } else if (tick % 8 === 0) {
                        await gpu.device.queue.onSubmittedWorkDone();
                    }
                }
                return snaps;
            };
            const ref = await runArm(false);
            const opt = await runArm(true);
            const compare = (refSnaps: Float32Array[], optSnaps: Float32Array[]) => {
                let maxDiff = 0, maxRel = 0, sumDiff = 0, countDiff = 0, depthDiffs = 0, changedPx = 0;
                for (let s = 0; s < refSnaps.length; s++) {
                    const a = refSnaps[s]!, b = optSnaps[s]!;
                    for (let i = 0; i < a.length; i += 4) {
                        const dw = Math.abs(a[i + 3]! - b[i + 3]!);
                        if (Math.sign(a[i + 3]!) !== Math.sign(b[i + 3]!) || dw > 1e-3 * Math.max(1, Math.abs(a[i + 3]!))) depthDiffs++;
                        let pxRel = 0;
                        for (let k = 0; k < 3; k++) {
                            const d = Math.abs(a[i + k]! - b[i + k]!);
                            const rel = d / Math.max(1, Math.abs(a[i + k]!), Math.abs(b[i + k]!));
                            if (rel > pxRel) pxRel = rel;
                            if (d > maxDiff) maxDiff = d;
                            if (rel > maxRel) maxRel = rel;
                            sumDiff += d;
                        }
                        if (pxRel > 1e-4) changedPx++;
                        countDiff += 3;
                    }
                }
                return { maxDiff, maxRel, meanDiff: sumDiff / countDiff, depthDiffs, changedPx };
            };
            const { maxDiff, maxRel, meanDiff, depthDiffs, changedPx } = compare(ref, opt);
            worstImg = Math.max(worstImg, maxRel);
            worstMean = Math.max(worstMean, meanDiff);
            totalDepth += depthDiffs;
            totalChanged += changedPx;
            parts.push(`${c.name}(rel=${maxRel.toExponential(1)},abs=${maxDiff.toExponential(1)},mean=${meanDiff.toExponential(1)},px=${changedPx},depth=${depthDiffs})`);
            if (depthDiffs > 0 || maxRel > ONE_PIXEL || meanDiff > 5e-6 || changedPx > 400) {
                throw new Error(`Surface parity failed on ${c.name}: rel=${maxRel}, abs=${maxDiff}, mean=${meanDiff}, changedPx=${changedPx}, depthDiffs=${depthDiffs}`);
            }
            // Inline negative control on shore: disabling caustics on the candidate arm must trip the parity check.
            if (c.name === 'shore') {
                sea.caustics = 0;
                const broken = await runArm(true);
                sea.caustics = 1;
                const neg = compare(ref, broken);
                if (neg.maxRel <= ONE_PIXEL && neg.meanDiff <= 5e-6 && neg.changedPx <= 400) {
                    throw new Error(`Surface parity negative control failed to trigger: rel=${neg.maxRel}, mean=${neg.meanDiff}, px=${neg.changedPx}`);
                }
                parts.push(`neg(rel=${neg.maxRel.toExponential(1)},px=${neg.changedPx})`);
            }
        }
        return `surface parity ok [depth=${totalDepth}, worstMax=${worstImg.toExponential(1)}, worstMean=${worstMean.toExponential(1)}, px=${totalChanged}] ${parts.join(' ')}`;
    } finally {
        ground.prepare = savedPrepare;
        renderer.moving = savedMoving;
        sea.fastSurface = savedFastSurface;
        sea.fastOcean = savedFastOcean;
        sea.spray = savedSpray;
        sea.swash.ready = savedSwashReady;
        sea.level = savedLevel;
        sea.swell = savedSwell;
        sea.ocean = savedOcean;
        sea.interaction = savedInteraction;
    }
}
