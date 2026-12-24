/**
 * WHY: drive a marked patch through the actual renderer and compare four ways
 * to gather history. Only this inspector loads the experimental shader.
 */
import { reproject } from './reproject.ts';
import { shiftPhases } from '../../gpu/upscaler.ts';
import type { Gpu } from '../../gpu/device.ts';
import { openGpu } from '../../gpu/device.ts';
import { Renderer } from '../../gpu/frame.ts';
import { Records, structLayout } from '../../gpu/layout.ts';
import { COMMON, computeProgram } from '../../gpu/programs.ts';
import type { Scene } from '../../scene/scene.ts';
import { buildE4Scene, e4PatchTransform } from './e4.ts';
import type { Vec3 } from './math.ts';
import { clamp, DEFAULT_SUN, diffStats } from './math.ts';
import type { SplatPrimitive } from './raster.ts';
import { TAG_MOVING } from './raster.ts';

const UNIT = 1 / 65536;
const PAGE_SPLATS = 256;

function packPlace(lx: number, ly: number, lz: number): number {
    const qx = Math.floor(clamp(lx, 0, 0.99999) * 256) & 255;
    const qy = Math.floor(clamp(ly, 0, 0.99999) * 256) & 255;
    const qz = Math.floor(clamp(lz, 0, 0.99999) * 256) & 255;
    return (qx | (qy << 8) | (qz << 16)) >>> 0;
}

function packNormalAndBend(n: Vec3, bendInCells: number): number {
    const s = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) || 1;
    let mx = n[0] / s;
    let my = n[1] / s;
    if (n[2] < 0) {
        const ox = mx;
        const oy = my;
        mx = (1 - Math.abs(oy)) * (ox >= 0 ? 1 : -1);
        my = (1 - Math.abs(ox)) * (oy >= 0 ? 1 : -1);
    }
    const qx = Math.round(clamp(mx * 0.5 + 0.5, 0, 1) * 4095) & 4095;
    const qy = Math.round(clamp(my * 0.5 + 0.5, 0, 1) * 4095) & 4095;
    const qb = Math.round(Math.sqrt(clamp(bendInCells, 0, 1)) * 15) & 15;
    return (qx | (qy << 12) | (qb << 24) | (qb << 28)) >>> 0;
}

function packColourAndRough(c: Vec3, rough: number): number {
    const r = Math.round(Math.sqrt(clamp(c[0], 0, 1)) * 255) & 255;
    const g = Math.round(Math.sqrt(clamp(c[1], 0, 1)) * 255) & 255;
    const b = Math.round(Math.sqrt(clamp(c[2], 0, 1)) * 255) & 255;
    const qr = Math.round(clamp(rough, 0, 1) * 15) & 15;
    return (r | (g << 8) | (b << 16) | (qr << 24) | (qr << 28)) >>> 0;
}

interface DynamicPageRef {
    readonly pageIndex: number;
    readonly localOrigin: Vec3;
}

interface BuiltGpuE4Scene extends Scene {
    readonly firstMoving: number;
    setPatchTransform(dx: number, dy: number): void;
}

function packIntoPages(
    gpu: Gpu,
    splats: readonly SplatPrimitive[],
    basePatchPos: { x: number; y: number },
): BuiltGpuE4Scene {
    const { device } = gpu;
    const staticSplats = splats.filter((s) => s.tag !== TAG_MOVING);
    const movingSplats = splats.filter((s) => s.tag === TAG_MOVING);

    const groups: { items: SplatPrimitive[]; moving: boolean }[] = [];
    for (let i = 0; i < staticSplats.length; i += PAGE_SPLATS) {
        groups.push({ items: staticSplats.slice(i, i + PAGE_SPLATS), moving: false });
    }
    for (let i = 0; i < movingSplats.length; i += PAGE_SPLATS) {
        groups.push({ items: movingSplats.slice(i, i + PAGE_SPLATS), moving: true });
    }

    const pageCount = groups.length;
    const splatCount = pageCount * PAGE_SPLATS;
    const pageLayout = structLayout(COMMON, 'Page');
    const pagesRec = new Records(pageLayout, pageCount);
    const placeWords = new Uint32Array(splatCount * 2);
    const lookWords = new Uint32Array(splatCount);
    // The page of each chunk, then the chunks of each page, with room for eight.
    const owners = Uint32Array.from({ length: pageCount * 12 }, (_, i) => {
        const at = i - pageCount * 4;
        return at < 0 ? i >> 2 : (at >> 3) * 4 + (at & 3);
    });
    const dynamicPages: DynamicPageRef[] = [];

    groups.forEach((grp, pIdx) => {
        const items = grp.items;
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        let ax = 0, ay = 0, az = 0;
        let sumRadius = 0;
        for (const s of items) {
            minX = Math.min(minX, s.pos[0]); minY = Math.min(minY, s.pos[1]); minZ = Math.min(minZ, s.pos[2]);
            maxX = Math.max(maxX, s.pos[0]); maxY = Math.max(maxY, s.pos[1]); maxZ = Math.max(maxZ, s.pos[2]);
            ax += s.normal[0]; ay += s.normal[1]; az += s.normal[2];
            sumRadius += s.radius;
        }
        const pad = 0.01;
        const ox = minX - pad;
        const oy = minY - pad;
        const oz = minZ - pad;
        const size = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 0.05) + 2 * pad;
        const al = Math.hypot(ax, ay, az) || 1;
        const axis: Vec3 = [ax / al, ay / al, az / al];
        const meanSpacing = (sumRadius / Math.max(1, items.length)) / 1.1;

        pagesRec.set('origin', [Math.round(ox / UNIT), Math.round(oy / UNIT), Math.round(oz / UNIT)], pIdx);
        pagesRec.set('size', size, pIdx);
        pagesRec.set('centre', [0.5 * size, 0.5 * size, 0.5 * size], pIdx);
        pagesRec.set('reach', 0.87 * size, pIdx);
        pagesRec.set('axis', axis, pIdx);
        pagesRec.set('spread', 1, pIdx);
        pagesRec.set('spacing', meanSpacing, pIdx);
        pagesRec.set('count', items.length, pIdx);
        pagesRec.set('owner', grp.moving ? 1 : 0, pIdx);
        pagesRec.set('uneven', 0.2, pIdx);

        if (grp.moving) {
            dynamicPages.push({ pageIndex: pIdx, localOrigin: [ox - basePatchPos.x, oy - basePatchPos.y, oz] });
        }

        const base = pIdx * PAGE_SPLATS;
        items.forEach((s, k) => {
            const id = base + k;
            const lx = (s.pos[0] - ox) / size;
            const ly = (s.pos[1] - oy) / size;
            const lz = (s.pos[2] - oz) / size;
            placeWords[id * 2] = packPlace(lx, ly, lz);
            placeWords[id * 2 + 1] = packNormalAndBend(s.normal, s.bend * meanSpacing);
            lookWords[id] = packColourAndRough(s.colour, s.roughness);
        });
    });

    const upload = (label: string, bytes: ArrayBufferView | ArrayBuffer, extra = 0): GPUBuffer => {
        const src = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const buf = device.createBuffer({
            label, size: src.byteLength, usage: GPUBufferUsage.STORAGE | extra, mappedAtCreation: true,
        });
        new Uint8Array(buf.getMappedRange()).set(src);
        buf.unmap();
        return buf;
    };

    const pages = upload('e4 pages', pagesRec.bytes, GPUBufferUsage.COPY_DST);
    const place = upload('e4 place', placeWords);
    const look = upload('e4 look', lookWords);
    const table = upload('e4 owners', owners);
    const originField = pageLayout.fields['origin']!;

    return {
        firstMoving: dynamicPages[0]!.pageIndex * PAGE_SPLATS,
        pageCount,
        unit: UNIT,
        splatCount,
        chunkCount: pageCount * 4,
        pages,
        place,
        look,
        table,
        setPatchTransform(patchX: number, patchY: number): void {
            const tmp = new Int32Array(3);
            for (const dp of dynamicPages) {
                tmp[0] = Math.round((dp.localOrigin[0] + patchX) / UNIT);
                tmp[1] = Math.round((dp.localOrigin[1] + patchY) / UNIT);
                tmp[2] = Math.round(dp.localOrigin[2] / UNIT);
                device.queue.writeBuffer(pages, dp.pageIndex * pageLayout.size + originField.offset, tmp);
            }
        },
        destroy(): void {
            for (const b of [pages, place, look, table]) b.destroy();
        },
    };
}

/** The same 480 x 270 screen at either drawing resolution. Compare pictures only. */
export async function runGpuE4(twoThirds = false) {
    const width = 480, height = 270;
    const drawWidth = twoThirds ? 320 : width;
    const errors: string[] = [];
    const gpu = await openGpu((msg) => { errors.push(msg); });
    const format = navigator.gpu.getPreferredCanvasFormat();
    const renderer = new Renderer({ ...gpu, timed: false }, format);
    renderer.watch = false;
    renderer.look.plain = true;
    renderer.look.everything = true;
    renderer.look.sun = [...DEFAULT_SUN];
    renderer.look.upscale = true;

    const initial = buildE4Scene(0, 1 / 45, 'still', false);
    const baseT = e4PatchTransform(0, false);
    const scene = packIntoPages(gpu, initial.opaque, baseT);
    const target = gpu.device.createTexture({
        size: [width, height], format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });

    const readScreen = async (): Promise<Float32Array> => {
        const row = Math.ceil(width * 4 / 256) * 256;
        const back = gpu.device.createBuffer({ size: row * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        const enc = gpu.device.createCommandEncoder();
        enc.copyTextureToBuffer({ texture: target }, { buffer: back, bytesPerRow: row }, [width, height]);
        gpu.device.queue.submit([enc.finish()]);
        await back.mapAsync(GPUMapMode.READ);
        const bytes = new Uint8Array(back.getMappedRange());
        const out = new Float32Array(width * height * 3);
        const bgr = format === 'bgra8unorm';
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = y * row + x * 4;
                const o = (y * width + x) * 3;
                out[o] = bytes[i + (bgr ? 2 : 0)]!;
                out[o + 1] = bytes[i + 1]!;
                out[o + 2] = bytes[i + (bgr ? 0 : 2)]!;
            }
        }
        back.destroy();
        return out;
    };

    const step = new Float32Array(4);
    const movement = gpu.device.createBuffer({
        label: 'motion trial', size: step.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    try {
        renderer.resize(drawWidth, twoThirds ? 180 : height, width, height);
        const program = await computeProgram(gpu, 'upscale', { change: reproject });
        await renderer.upscaler.load({ program, inputs: [renderer.seen!, movement] });
        await renderer.setScene(scene);
        const sample = [10, 14, 18, 36, 38];
        const phases = shiftPhases(width, drawWidth);
        const modes = ['camera', 'reject', 'motion', 'inverted'] as const;
        let drawn = 0;
        function draw(frame: number, mode: typeof modes[number]) {
            const p = e4PatchTransform(frame / 45);
            const was = e4PatchTransform(Math.max(0, frame - 1) / 45);
            const sign = mode === 'motion' ? 1 : mode === 'inverted' ? -1 : 0;
            scene.setPatchTransform(p.x, p.y);
            step.set([(p.x - was.x) * sign, (p.y - was.y) * sign, scene.firstMoving, +(mode === 'reject' && frame > 0)]);
            gpu.device.queue.writeBuffer(movement, 0, step);
            renderer.frame(initial.view, target.createView());
            drawn++;
        }

        // The same 72 frames in each arm, a whole number of shift cycles at both
        // resolutions. Save the last stationary frame to test for false movement.
        const frames = new Map<string, Float32Array[]>();
        let still: Float32Array | undefined;
        let frozenMax = 0;
        for (const mode of modes) {
            renderer.upscaler.forget();
            const images: Float32Array[] = [];
            for (let f = -32; f < 40; f++) {
                draw(Math.max(0, f), mode);
                if (f === -1) {
                    const fixed = await readScreen();
                    if (still) frozenMax = Math.max(frozenMax, diffStats(still, fixed).max);
                    still = fixed;
                }
                if (sample.includes(f)) images.push(await readScreen());
                if (drawn % 4 === 0) await gpu.device.queue.onSubmittedWorkDone();
            }
            frames.set(mode, images);
        }

        // Stop the patch at each sampled position. Give it two full cycles to
        // settle and finish on the same shift as the moving frame.
        const truth: Float32Array[] = [];
        for (const f of sample) {
            renderer.upscaler.forget();
            const n = 2 * phases + (33 + f + phases - drawn % phases) % phases;
            for (let i = 0; i < n; i++) {
                draw(f, 'camera');
                if (drawn % 4 === 0) await gpu.device.queue.onSubmittedWorkDone();
            }
            truth.push(await readScreen());
        }
        const rows = modes.map(mode => {
            const stats = frames.get(mode)!.map((image, i) => diffStats(image, truth[i]!));
            const mean = stats.reduce((sum, s) => sum + s.mean, 0) / stats.length;
            const p99 = Math.max(...stats.map(s => s.p99));
            return { mode, mean, p99 };
        });
        if (errors.length) throw new Error(errors.join(' | '));
        const passed = frozenMax === 0 && rows[2]!.mean < rows[0]!.mean && rows[2]!.mean < rows[3]!.mean;
        return { drawWidth, width, height, sample, rows, frozenMax, passed };
    } finally {
        movement.destroy();
        target.destroy();
        scene.destroy();
        gpu.device.destroy();
    }
}
