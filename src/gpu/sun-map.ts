/**
 * WHY: the sun's own view of the world, from which all its shadows are read: sun-map.wgsl says how it is laid out and why. Which tiles are drawn the card decides, in the frame that needs them. Here is what only the
 * host knows well enough: where the eye is on each level, to a hair. How the levels go along with the sun: sun-pace.ts.
 */
import type { Vec3, View } from '../camera.ts';
import type { Scene } from '../scene/scene.ts';
import { plus, times } from '../vectors.ts';
import type { Gpu } from './device.ts';
import { Records, constant, structLayout } from './layout.ts';
import { bind, computeProgram, shaderText } from './programs.ts';
import { SunPace } from './sun-pace.ts';
import { onGrid } from './sun-stand.ts';

const text = shaderText('sun-map'), constantOf = (name: string): number => constant(text, name);
export const SUN_WIDTH = constantOf('SUN_WIDTH');
const LEVELS = constantOf('SUN_LEVELS'), MAPS = constantOf('SUN_MAPS'), FINEST = constantOf('SUN_FINEST'), WINDOW = constantOf('SUN_WINDOW'), TILE = constantOf('SUN_TILE'), ROOM = constantOf('SUN_ROOM'), ACROSS = constantOf('SUN_ACROSS');
const SLOTS = constantOf('SUN_SLOTS'), JOBS = constantOf('SUN_JOBS'), STEP = constantOf('SUN_STEP'), ENTRIES = MAPS * WINDOW * WINDOW;
const LEVEL = structLayout(text, 'SunLevel'), STIRRED = structLayout(text, 'SunStirred'), BALLS = STIRRED.size / 16, TILE_BYTES = structLayout(text, 'SunTileRead').size, JOB_BYTES = structLayout(text, 'SunJobRead').size;
const WORK = structLayout(text, 'SunWork'), WORK_BYTES = WORK.size, SIZES_BYTES = structLayout(text, 'SunSizes').size;
/**
 * In a picture of so many pixels, 2560 x 1440, a texel is as wide as one at the least and as two at the most. Of 3840 x 2160 at that width the store would hold hardly all tiles, and when the sun is turned not all could be drawn
 * in one frame: there they are wider. In a smaller picture they are finer, down to half a pixel, so that it takes as many tiles as the large one. A texel two pixels wide is a tooth in the edge of a shadow.
 */
const MOST_PIXELS = 2560 * 1440, FINEST_GRAIN = 0.5;
const WHOLE = constantOf('SUN_WHOLE'), STRAYS = 16;       // tiles: from this level on, which can hold all of the world, the window follows the eye no further than so far from its middle, or it would lose the world
const FEWEST = 1 << 18;             // batches there is room for, at the least

export type SunPrograms = Readonly<Record<'ask' | 'stale' | 'begin' | 'sort' | 'give' | 'finish' | 'next' | 'under' | 'again' | 'seal' | 'cut' | 'order' | 'splat' | 'splat_under' | 'wipe' | 'lay', GPUComputePipeline>>;
export async function sunPrograms(gpu: Gpu): Promise<SunPrograms> {
    const files = { ask: ['sun-map-ask', 'main'], stale: ['sun-map-stale', 'main'], begin: ['sun-map-tiles', 'begin'], sort: ['sun-map-tiles', 'sort'], give: ['sun-map-tiles', 'give'], finish: ['sun-map-tiles', 'finish'], next: ['sun-map-tiles', 'next'],
        under: ['sun-map-tiles', 'under'], again: ['sun-map-tiles', 'again'], seal: ['sun-map-tiles', 'seal'], cut: ['sun-map-draw', 'cut'], order: ['sun-map-draw', 'order'], splat: ['sun-map-draw', 'splat'], splat_under: ['sun-map-draw', 'splat_under'], wipe: ['sun-map-lay', 'wipe'], lay: ['sun-map-lay', 'lay'] } as const;
    const made = await Promise.all(Object.entries(files).map(async ([name, [file, entry]]) => [name, await computeProgram(gpu, file, { entry })] as const));
    return Object.fromEntries(made) as unknown as SunPrograms;
}

/** One ground, the world's or that of a piece which has come loose, as it is drawn for the sun. */
interface Ground { readonly pages: number; readonly stood: GPUBuffer; readonly groups: Record<'stale' | 'cut' | 'splat' | 'splat_under', GPUBindGroup> }
/** Ground that moves by itself: loose.ts. The ball round it lies in the world, and `back` turns a direction of the world into one of its own. */
export interface Moving { readonly scene: Scene; readonly uniform: GPUBuffer; readonly middle: Vec3; readonly reach: number; readonly back: (v: Vec3) => Vec3 }
interface Followed { readonly ground: Ground; readonly levels: GPUBuffer; readonly record: Records; stands: string; ball: readonly [Vec3, number] }

export class SunMap {
    /** What shade.wgsl binds: the levels, the table, the store, the roofs. */
    readonly looks: readonly [GPUBuffer, GPUTextureView, GPUTextureView, GPUTextureView];
    private readonly gpu: Gpu;
    private readonly record = new Records(LEVEL, MAPS);
    private readonly levels: GPUBuffer;
    private readonly made: { destroy(): void }[] = [];
    private readonly views: { table: GPUTextureView; store: GPUTextureView; roofs: GPUTextureView };
    private readonly b: { tiles: GPUBuffer; jobs: GPUBuffer; work: GPUBuffer; sizes: GPUBuffer; spare: GPUBuffer; depth: GPUBuffer; stirred: GPUBuffer } | null;
    private world: Ground | null = null;
    private readonly loose = new Map<Scene, Followed>();
    private batches: GPUBuffer | null = null;
    private shared: Record<Exclude<keyof SunPrograms, keyof Ground['groups']>, GPUBindGroup> | null = null;
    private readonly stirs = new Records(STIRRED);
    private stirring = false;
    private programs: SunPrograms | null = null;
    private readonly pace = new SunPace(LEVELS);
    private of: Scene | null = null;
    /** What drew it is another now: nothing that is there counts any more. */
    private anew = true;

    /** Without `real` there are only empty ones, to be bound where there is no sun like that. */
    constructor(gpu: Gpu, real: boolean) {
        this.gpu = gpu;
        const { device } = gpu, { STORAGE_BINDING, TEXTURE_BINDING } = GPUTextureUsage, { STORAGE, UNIFORM, INDIRECT, COPY_DST, COPY_SRC } = GPUBufferUsage;
        const picture = (label: string, size: [number, number, number], format: GPUTextureFormat): GPUTextureView => {
            const it = device.createTexture({ label, size: real ? size : [1, 1, 1], format, usage: STORAGE_BINDING | TEXTURE_BINDING });
            this.made.push(it);
            return it.createView({ dimension: '2d-array' });
        };
        const own = (label: string, size: number, usage: number): GPUBuffer => { const it = device.createBuffer({ label, size, usage }); this.made.push(it); return it; };
        const edge = ACROSS * ROOM, layers = SLOTS / (ACROSS * ACROSS);
        this.views = { table: picture('sun table', [WINDOW, WINDOW, MAPS], 'rg32uint'), store: picture('sun store', [edge, edge, layers], 'r16uint'), roofs: picture('sun roofs', [edge / 8, edge / 8, layers], 'r32uint') };
        this.levels = own('sun levels', LEVEL.size * MAPS, UNIFORM | COPY_DST);
        this.looks = [this.levels, this.views.table, this.views.store, this.views.roofs];
        this.b = real ? {
            tiles: own('sun tiles', ENTRIES * TILE_BYTES, STORAGE | COPY_DST | COPY_SRC), jobs: own('sun jobs', JOBS * JOB_BYTES, STORAGE), work: own('sun work', WORK_BYTES, STORAGE | COPY_DST | COPY_SRC), sizes: own('sun sizes', SIZES_BYTES, STORAGE | INDIRECT),
            spare: own('sun slots', SLOTS * 4, STORAGE | COPY_DST), depth: own('sun depth', JOBS * ROOM * ROOM * 4, STORAGE),
            stirred: own('what moves in the sun', STIRRED.size, UNIFORM | COPY_DST),
        } : null;
    }

    /** What is there of it on the card, bytes. */
    get bytes(): number { return this.b ? ENTRIES * TILE_BYTES + JOBS * (JOB_BYTES + ROOM * ROOM * 4) + SLOTS * (4 + ROOM * ROOM * (2 + 4 / 64)) + ENTRIES * 8 + (this.batches?.size ?? 0) + (this.world?.stood.size ?? 0) : 0; }
    /** For the checks and the readouts: `SunWork` as the last frame left it. */
    get work(): GPUBuffer | null { return this.b?.work ?? null; }

    /** The world is another one. */
    forget(): void { this.anew = true; this.pace.forget(); }

    /** `seen`: which splat won each pixel. It is another with each size of the picture. */
    attach(scene: Scene, uniform: GPUBuffer, seen: GPUBuffer, programs: SunPrograms): void {
        const { gpu, b, levels, views } = this;
        if (!b || !scene.ground) return;
        const { tiles, jobs, work, sizes, spare, depth, stirred } = b, p = programs, wanted = Math.max(FEWEST, scene.chunkCount * 2) * 8;
        if (this.batches?.size !== wanted) {
            this.batches?.destroy();
            this.batches = gpu.device.createBuffer({ label: 'sun batches', size: wanted, usage: GPUBufferUsage.STORAGE });
            for (const scene of [...this.loose.keys()]) this.leave(scene);
        }
        this.programs = p;
        // The same world in a picture of another size: what is drawn of it holds.
        const same = this.of === scene ? this.world?.stood : undefined;
        if (!same) this.world?.stood.destroy();
        this.world = this.ground(scene, uniform, levels, same);
        this.of = scene;
        this.shared = {
            ask: bind(gpu, p.ask, uniform, seen, levels, tiles),
            begin: bind(gpu, p.begin, null, null, null, null, work),
            sort: bind(gpu, p.sort, uniform, levels, tiles, jobs, work, spare, null, null, stirred),
            give: bind(gpu, p.give, null, levels, tiles, jobs, work, spare),
            finish: bind(gpu, p.finish, uniform, null, null, null, work, null, sizes),
            next: bind(gpu, p.next, null, null, null, null, work),
            under: bind(gpu, p.under, uniform, null, tiles, jobs, work, spare),
            again: bind(gpu, p.again, uniform, null, null, null, work, null, sizes),
            seal: bind(gpu, p.seal, uniform, levels, tiles, jobs, null, null, null, views.table),
            order: bind(gpu, p.order, null, null, null, null, null, null, work, this.batches, null, null, null, null, null, null, sizes),
            wipe: bind(gpu, p.wipe, depth, jobs),
            lay: bind(gpu, p.lay, depth, jobs, views.store, views.roofs),
        };
    }
    private ground(scene: Scene, uniform: GPUBuffer, levels: GPUBuffer, same?: GPUBuffer): Ground {
        const { gpu, b, batches, programs: p } = this, { pages, table, place, look, ground, pageCount } = scene, { nodes } = ground!, { tiles, jobs, work, depth } = b!;
        const stood = same ?? gpu.device.createBuffer({ label: 'how bricks stood', size: pageCount * 4, usage: GPUBufferUsage.STORAGE });
        return {
            pages: pageCount, stood, groups: {
                stale: bind(gpu, p!.stale, uniform, pages, nodes, levels, tiles, stood, work),
                cut: bind(gpu, p!.cut, uniform, pages, nodes, levels, table, tiles, work, batches),
                splat: bind(gpu, p!.splat, uniform, pages, nodes, levels, null, null, null, null, work, batches, jobs, place, look, depth),
                splat_under: bind(gpu, p!.splat_under, uniform, pages, nodes, levels, null, null, null, null, work, batches, jobs, place, look, depth, null, this.views.store),
            },
        };
    }

    /**
     * What moves by itself in this frame. It is drawn into the same tiles as the land: its own axes of the sun are turned the way it is, and so it lies on them as it stands in the world. The tiles over it are drawn
     * anew as long as it moves, there where it is and there where it was.
     */
    follow(all: readonly Moving[], eye: Vec3): void {
        const { b, gpu } = this;
        if (!b || !this.batches) return;
        const balls: (readonly [Vec3, number])[] = [];
        for (const { scene, uniform, middle, reach, back } of all) {
            let it = this.loose.get(scene);
            const stands = [...middle, ...back([1, 0, 0]), ...back([0, 1, 0])].join(' ');
            if (!it) {
                const levels = gpu.device.createBuffer({ label: 'sun levels of a piece', size: LEVEL.size * MAPS, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
                it = { ground: this.ground(scene, uniform, levels), levels, record: new Records(LEVEL, MAPS), stands: '', ball: [middle, reach] };
                this.loose.set(scene, it);
            }
            if (it.stands !== stands) { if (it.stands) balls.push(it.ball); it.ball = [middle, reach]; it.stands = stands; balls.push(it.ball); }
            new Uint8Array(it.record.bytes).set(new Uint8Array(this.record.bytes));
            this.pace.stands.flat().forEach((s, k) => { if (s) { it.record.set('right', back(s.right), k); it.record.set('up', back(s.up), k); it.record.set('towards', back(s.sun), k); } });
            gpu.device.queue.writeBuffer(it.levels, 0, it.record.bytes);
        }
        for (const [scene, { ball }] of [...this.loose]) if (!all.some((one) => one.scene === scene)) { balls.push(ball); this.leave(scene); }
        if (balls.length === 0 && !this.stirring) return;
        this.stirring = balls.length > 0;
        const { f32 } = this.stirs;
        f32.fill(0);
        balls.slice(0, BALLS).forEach(([middle, reach], k) => { f32.set([middle[0] - eye[0], middle[1] - eye[1], middle[2] - eye[2], reach * 1.05], 4 * k); });
        gpu.device.queue.writeBuffer(b.stirred, 0, this.stirs.bytes);
    }
    private leave(scene: Scene): void { const it = this.loose.get(scene); it?.levels.destroy(); it?.ground.stood.destroy(); this.loose.delete(scene); }

    /** Where the eye is on each level, and how each stands to the sun. Once a frame, before anything of it is drawn. `focal`: pixels to a metre one metre away. `turn`: the number of the frame. */
    plan({ eye, ahead }: View, sun: Vec3, focal: number, pixels: number, turn: number, seconds: number): void {
        if (!this.b) return;
        // A tile remembers 24 bits of the frame in which it was asked for. After three days they begin again.
        if ((turn & 0xffffff) === 0) this.forget();
        const { pace, record } = this, grain = Math.max(FINEST_GRAIN, Math.sqrt(pixels / MOST_PIXELS));
        // A level turns with the sun about the place where it is looked at: in the middle of the picture, where it is the first that is asked.
        pace.go(sun, (k) => plus(eye, 0.6 * FINEST * 2 ** k * focal / grain, ahead), seconds);
        for (let map = 0; map < MAPS; map++) {
            const k = map % LEVELS, side = map < LEVELS ? 0 : 1, s = pace.stands[side][k], texel = FINEST * 2 ** k;
            record.set('texel', texel, map); record.set('grain', grain, map); record.set('used', s ? 1 : 0, map); record.set('share', side === 1 ? pace.share : 1 - pace.share, map);
            if (!s) continue;
            const at = (p: Vec3): Vec3 => onGrid(s, p).map((v) => v / texel) as Vec3, [x, y, z] = at(eye), [a, b, c] = k < WHOLE ? [x, y, z] : at(times(eye, Math.min(1, STRAYS * TILE * texel / Math.hypot(...eye))));
            const tile = [Math.floor(a / TILE), Math.floor(b / TILE)] as const, step = Math.round(c / STEP);
            record.set('right', s.right, map); record.set('up', s.up, map); record.set('towards', s.sun, map); record.set('old', pace.anew[side][k] ? 1 : 0, map);
            record.set('depth', z - step * STEP, map); record.set('tile', tile, map); record.set('rest', [x - tile[0] * TILE, y - tile[1] * TILE], map); record.set('step', step & 255, map);
        }
        this.gpu.device.queue.writeBuffer(this.levels, 0, record.bytes);
    }

    /** After the ground of this frame is chosen and it is known what the picture shows, and before its light. */
    draw(encoder: GPUCommandEncoder, width: number, height: number, named: (label: string) => GPUComputePassDescriptor): void {
        const { b, shared, programs: p, world } = this;
        if (!b || !shared || !p || !world) return;
        if (this.anew) {
            this.anew = false;
            const { queue } = this.gpu.device, work = new Records(WORK);
            work.set('free', SLOTS);
            queue.writeBuffer(b.work, 0, work.bytes);
            queue.writeBuffer(b.spare, 0, Uint32Array.from({ length: SLOTS }, (_, k) => k));
            encoder.clearBuffer(b.tiles);
        }
        const all = [world, ...[...this.loose.values()].map((it) => it.ground)];
        const run = (pass: GPUComputePassEncoder, name: keyof SunPrograms, group: GPUBindGroup, x: number, y = 1, z = 1): void => { pass.setPipeline(p[name]); pass.setBindGroup(0, group); pass.dispatchWorkgroups(x, y, z); };
        const sized = (pass: GPUComputePassEncoder, name: keyof SunPrograms, group: GPUBindGroup, at: number): void => { pass.setPipeline(p[name]); pass.setBindGroup(0, group); pass.dispatchWorkgroupsIndirect(b.sizes, at); };
        const find = encoder.beginComputePass(named('sun tiles'));
        run(find, 'begin', shared.begin, 1);
        run(find, 'ask', shared.ask, Math.ceil(width / 16), Math.ceil(height / 16));
        for (const { groups, pages } of all) run(find, 'stale', groups.stale, Math.ceil(pages / 64));
        run(find, 'sort', shared.sort, Math.ceil(ENTRIES / 64));
        run(find, 'give', shared.give, Math.ceil(JOBS / 64));
        run(find, 'finish', shared.finish, 1);
        find.end();
        const draw = encoder.beginComputePass(named('sun view'));
        sized(draw, 'wipe', shared.wipe, 0);
        for (const splat of ['splat', 'splat_under'] as const) {
            // The second time only the tiles over which something hangs so high that it hides what is under it.
            if (splat === 'splat_under') { run(draw, 'under', shared.under, Math.ceil(JOBS / 64)); run(draw, 'again', shared.again, 1); sized(draw, 'wipe', shared.wipe, 0); }
            all.forEach(({ groups, pages }, k) => {
                if (k === 0) sized(draw, 'cut', groups.cut, 16); else { run(draw, 'next', shared.next, 1); run(draw, 'cut', groups.cut, Math.ceil(pages / 64)); }
                run(draw, 'order', shared.order, 1);
                sized(draw, splat, groups[splat], 32);
            });
            sized(draw, 'lay', shared.lay, 48);
        }
        run(draw, 'seal', shared.seal, WINDOW / 8, WINDOW / 8, MAPS);
        draw.end();
    }

    destroy(): void {
        for (const it of this.made) it.destroy();
        for (const scene of [...this.loose.keys()]) this.leave(scene);
        this.world?.stood.destroy(); this.batches?.destroy();
    }
}
