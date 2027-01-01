/**
 * WHY: the ground as a scene. It owns the stores on the card and the order in which the card chooses,
 * makes and lets go of bricks. The processor takes no part in the choice: it only starts the passes.
 */
import { veins } from './veins.ts';
import { worldTree } from './tree-site.ts';
import { stump, cutAxis, soundings, restLimb, withFall } from './tree-fall.ts';
import { placeRuins, ruinRecords } from './ruins.ts';
import { positionFall } from './places.ts';
import { fossil } from './fossil.ts';
import { editPrograms, type Kind } from './edit-programs.ts';
import { Edits, MOST_ROUNDS } from './edits.ts';
import { SHAPE_BYTES, type Edit } from './shapes.ts';
import { NoGpu, type Gpu } from '../gpu/device.ts';
import { bytesOf, constant, structLayout } from '../gpu/layout.ts';
import { COMMON, bind, computeProgram, shaderText } from '../gpu/programs.ts';
import type { Scene } from '../scene/scene.ts';
import { ROCKS, ROCK_RULE, rockFigures, type RockChange, type Rock, type RockName, type RockRule } from './rocks.ts';

/** Metres above datum reserved for relief in the walker and survey flights. */
export const HIGHEST_LAND = 22000;
/** Of the world, metres. The shaders say it once. */
export const RADIUS = Number(/const RADIUS\s*=\s*([\d.]+)/.exec(shaderText('field'))![1]);
const STEP = Number(/const STEP\s*=\s*([\d.]+)/.exec(shaderText('field'))![1]);
/** A brick's weights: 16-bit floats, two to a word, on every card (field.wgsl). */
export const FIELD_BYTES = Number(/const WORDS\s*=\s*(\d+)/.exec(shaderText('field'))![1]) * 4;
const CHUNK = 64, PER_PAGE = constant(COMMON, 'PER_PAGE'), PRINTS = constant(COMMON, 'PRINTS');
export const MOST_FAMILIES = 384;   // made in one frame, at most
const ROOT_COUNT = 64;
const CONTROL_BYTES = 48 + 64 * 4 + 28;  // Control before its stacks, forest.wgsl
const ORDERS_BYTES = 96;            // the orders before the plans, choose.wgsl
export const MADE_BYTES = bytesOf(COMMON + shaderText('stones'), 'Made');     // read from there: written down here it was too small for a record that had grown, and the last bricks of a full frame lay beyond the end
const WAYS = 512;                   // of the skyline, choose.wgsl
const ASKED_AT = 2 * WAYS * 64 * 4; // behind the skyline: bytes to the bits of `again_for`

/** Room on the card, in families of eight bricks, kept fields, and chunks of 64 splats. */
export interface Room { families: number; fields: number; chunks: number }
// Of the bricks with children, 29 to 34 in a hundred keep their field, wherever the eye is and however it flies (log,
// 2026-12-21): this leaves a fifth of the fields to spare, so that they are never what runs out.
export const ROOM: Readonly<Room> = { families: 57344, fields: 24576, chunks: 983040 };
/** Times `ROOM` the store holds unless asked otherwise (`?room=`): 3 GB. At half of that it was full with the ground in view
 * still too coarse, and all of it grew coarser after it had come in. */
export const ROOM_SHARE = 2;

/** `ROOM` times `share`. */
export function roomOf(share: number): Room {
    // In 64s: a pass over all bricks goes 64 at a time, and beyond the last of them it would find the last one again.
    const times = (n: number): number => Math.round(n * share / 64) * 64;
    return { families: times(ROOM.families), fields: times(ROOM.fields), chunks: times(ROOM.chunks) };
}

/** The largest share of `ROOM` this card's buffers hold: the largest are the two halves of the splats, then the kept fields. And
 * `init` hands out all the chunks in one dispatch, 64 a group. */
export function largestRoom(limits: GPUSupportedLimits): number {
    const most = Math.min(limits.maxStorageBufferBindingSize, limits.maxBufferSize);
    const byFields = (most / FIELD_BYTES - MOST_FAMILIES * 9) / ROOM.fields;
    const bySplats = most / (CHUNK * 8) / ROOM.chunks;
    const byTurns = limits.maxComputeWorkgroupsPerDimension * 64 / ROOM.chunks;
    return Math.floor(Math.min(byFields, bySplats, byTurns) * 10) / 10;
}

/** `Asks`, gather.wgsl: whose stones? Those of a family; of one brick by itself, or one that is split in this `round` of the frame; or what a split brick keeps for all around it. */
export function gatherAsks(gpu: Gpu, whose: 'family' | 'one' | 'split' | 'keep', round = 0): GPUBuffer {
    const buffer = gpu.device.createBuffer({ label: 'whose stones', size: 16, usage: GPUBufferUsage.UNIFORM, mappedAtCreation: true });
    new Uint32Array(buffer.getMappedRange()).set([Number(whose === 'one' || whose === 'split'), Number(whose === 'split'), Number(whose === 'keep'), round]);
    buffer.unmap();
    return buffer;
}

export interface Stats {
    /** Families wanted but not made yet. */
    waiting: number;
    /** Families made since the start. */
    made: number;
    /** Share of the fullest store that is in use. */
    full: number;
    bricks: number;
    /** Above 1: the card has no room for the detail asked for. */
    strain: number;
    keep: number;
}

export interface Ground extends Scene {
    stats: Stats;
    readonly bytes: number;
    readonly room: Room;
    /** Behind the kept fields: places nobody hands out, for the checks. */
    readonly spare: { from: number; places: number };
    /** The figures of the rocks on the card: `Rocks`, rocks.wgsl. */
    readonly rockFigures: GPUBuffer;
    readonly fossil: GPUBuffer | null;
    /** What tells of the wood in it: `withTimber`, programs.ts. */
    readonly timber: readonly GPUBuffer[];
    /** What was dug out of the world and put into it. */
    readonly edits: Edits;
    readonly wood: readonly (GPUTextureView|GPUSampler|GPUBuffer|null)[];
    /** Those of one rock, or what holds for all of them. Whatever is given is changed, and then the ground is made anew. */
    rock(name: RockName, figures?: RockChange): Rock;
    rocks(rule?: Partial<RockRule>): RockRule;
    /** The world has these shapes and no others (`Edits.written`), and is made anew where it had others. */
    shaped(bytes: ArrayBuffer): void;
    /** The world is whole until what this gives is called: `Edits.aside`. */
    aside(): () => void;
    /** From now on it is a piece that was cut out of the world with `cut`: `Edits.loose`. */
    loose(shapes: ArrayBuffer, cut: Edit): void;
    /** Families made in one frame, at most. */
    readonly most: number;
    readonly programs: GroundPrograms;
    readonly dugPrograms: DugPrograms;
    /** From then on it can be dug in. What is wanted before waits for it. */
    readonly tools: Promise<void>;
    readonly shared: GPUBindGroupLayout;
}

// Read back one small height survey before building the immutable skeleton.
// Keep the terrain compiler and the survey in flight together.
export async function plant(gpu: Gpu, rocks: Record<RockName,Rock>) {
    const program=await computeProgram(gpu,'tree-floor');
    const {device}=gpu, samples=soundings();
    const size=samples.byteLength;
    const data=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC});
    const read=device.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
    try {
        device.queue.writeBuffer(data,0,samples);
        const encoder=device.createCommandEncoder();
        const pass=encoder.beginComputePass();
        pass.setPipeline(program);
        pass.setBindGroup(0,bind(gpu,program,data));
        pass.dispatchWorkgroups(Math.ceil(samples.length/256));
        pass.end();
        encoder.copyBufferToBuffer(data,0,read,0,size);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        samples.set(new Float32Array(read.getMappedRange()));
    } finally {
        read.destroy();
        data.destroy();
    }
    const fall=restLimb(samples);
    positionFall(fall);
    const {skeleton,growth}=fossil(rocks);
    const atlas=veins(device,withFall(skeleton,fall),rocks,growth);
    const ruins=placeRuins(skeleton);
    const uniform=(label:string, bytes:Float32Array<ArrayBuffer>|ArrayBuffer)=>{
        const b=device.createBuffer({label,size:bytes.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
        device.queue.writeBuffer(b,0,bytes);
        return b;
    };
    const tree=uniform('Stone crown',skeleton);
    const cuts=uniform('Cross sections',new Float32Array([...stump,0,...cutAxis,0,...fall.base,0,...fall.axis,0,...fall.branches]));
    const halls=uniform('Ruins',ruinRecords(ruins));
    return {tree, atlas, ruins, timber:[cuts,tree,halls], bindings:[...atlas.bindings,null,null,cuts],
        destroy(){atlas.texture.destroy();tree.destroy();cuts.destroy();halls.destroy();}};
}

/** The stretches of levels that refine.wgsl is compiled for, one program each: the first level of each. */
const PART_FROM = /const PART_FROM = [^(]*\(([^)]*)\)/.exec(shaderText('refine-queue'))![1]!.split(',').map((level) => parseInt(level, 10));
const FINEST = 31;

/** The programs that choose and make ground. None knows how large a store is, so those of the world serve every piece that comes loose of it as well. */
async function groundPrograms(gpu: Gpu, shared: GPUBindGroupLayout) {
    const layout = gpu.device.createPipelineLayout({ label: 'choose', bindGroupLayouts: [shared] });
    const step = (entry: string): Promise<GPUComputePipeline> => computeProgram(gpu, 'choose', { entry, layout });
    const again = constant(shaderText('forest'), 'AGAIN_PART'), split = constant(shaderText('forest'), 'SPLITS_PART');
    const routing = (constants: Record<string, number>): Promise<GPUComputePipeline> => computeProgram(gpu, 'refine-plain', { entry: 'route', constants });
    // Asked for before the card has said whether the store fits, and those that take longest to compile first: a first visit waits for its ground as long as for the longest.
    const refining = PART_FROM.map((from, k) => computeProgram(gpu, 'refine', { entry: 'main_queued', constants: { PART: k, FROM_LEVEL: from, TO_LEVEL: (PART_FROM[k + 1] ?? FINEST + 1) - 1 } }));
    const gathering = computeProgram(gpu, 'gather'), splatting = computeProgram(gpu, 'emit', { entry: 'splats', constants: { DUG: 0 } });
    const made = Promise.all([
        Promise.all(refining),
        computeProgram(gpu, 'refine-plain', { constants: { KEEP_LAND: 1 } }), computeProgram(gpu, 'refine-plain', { constants: { HALVES: 1 } }),
        routing({ LIST_PART: 0, ORDER_INDEX: 3, HALVES: 0 }), routing({ LIST_PART: split, ORDER_INDEX: 9, HALVES: 1 }), routing({ LIST_PART: again, ORDER_INDEX: 12, HALVES: 1 }),
        gathering,
        computeProgram(gpu, 'gather', { entry: 'recall', constants: { AGAIN: again } }),
        computeProgram(gpu, 'emit', { entry: 'cells', constants: { DUG: 1 } }), splatting, computeProgram(gpu, 'emit', { entry: 'page' }),
        step('init'), step('skyline_out'), step('choose'), step('govern'), step('retire'), step('accept'), step('resolve'), step('order'), step('commit'),
        Promise.all([step('condemn'), step('take'), step('bury'), step('kin_anew')]),
        computeProgram(gpu, 'show'),
    ]);
    made.catch(() => undefined);        // heard by whoever waits for them, unless the store does not fit
    return made;
}
export type GroundPrograms = ReturnType<typeof groundPrograms>;
/** And those that work on what was dug. The first ground can be made without them. */
async function dugPrograms(gpu: Gpu) {
    const [edited, splatter] = await Promise.all([editPrograms(gpu), computeProgram(gpu, 'emit', { entry: 'splats', constants: { DUG: 1 }, purpose: 'digging' })]);
    return { edited, splatter };
}
export type DugPrograms = ReturnType<typeof dugPrograms>;
const chooseLayout = (device: GPUDevice): GPUBindGroupLayout => device.createBindGroupLayout({
    label: 'choose',
    entries: Array.from({ length: 10 }, (_, binding) => ({
        binding, visibility: GPUShaderStage.COMPUTE, buffer: { type: binding === 0 || binding === 9 ? 'uniform' as const : 'storage' as const },
    })),
});

/** A little ground for a piece that has come loose (src/world/pieces.ts): one like the large one it is `of`, for one rock instead of a world. */
export interface Small { readonly of: Ground; readonly room: Room; readonly most: number }

export async function buildGround(...asked: Parameters<typeof beginGround>): Promise<Ground> {
    const ground = await beginGround(...asked);
    await ground.tools;
    return ground;
}

/** The same as soon as ground can be made, though nobody can dig yet: `Ground.tools`. */
export async function beginGround(card: Gpu, room: Room = roomOf(Math.min(ROOM_SHARE, largestRoom(card.device.limits))), whole = false, small?: Small): Promise<Ground> {
    // `whole`: with room for the field of every brick. The checks make those there that were let go.
    const gpu: Gpu = card.whose || small ? card : { ...card, whose: 'build' };
    const { device } = gpu;
    const { families, fields, chunks } = room;
    const most = small?.most ?? MOST_FAMILIES;      // families made in a frame
    const spare = { from: fields + most * 9, places: whole ? Math.round(families * 0.75) : 0 };
    const nodeCount = families * 8;
    if (ROOT_COUNT > nodeCount) throw new Error('room for too few bricks');     // before the first store: one with no bytes in it brings faults of its own
    if (nodeCount > 1 << 21) throw new Error('more bricks than their pages can name');      // `OWNER_NODE`, common.wgsl
    const splats = chunks * CHUNK;
    const stones = shaderText('stones');
    const size = (file: string, name: string): number => structLayout(file === 'common' ? COMMON : shaderText(file), name).size;
    let bytes = 0;
    const own = (label: string, length: number, usage = 0): GPUBuffer => {
        bytes += length;
        return device.createBuffer({ label, size: length, usage: GPUBufferUsage.STORAGE | usage });
    };
    const { COPY_SRC, COPY_DST, INDIRECT } = GPUBufferUsage;
    const stone = structLayout(stones, 'Stone').size;
    const list = size('forest', 'Job') + 16 + stone * 80 + 16 + SHAPE_BYTES * constant(stones, 'ROOM_SHAPES');      // List, stones.wgsl
    const room_ = (name: string): number => Number(new RegExp(`const ${name}\\s*=\\s*(\\d+)u`).exec(stones)![1]);
    const stockBytes = 16 + structLayout(stones, 'Stand').size * room_('ON_IT') + stone * room_('GROWN') + 8 * room_('CLEARED') + 16;
    // A card without room for the store says so here, rather than as a lost device later.
    device.pushErrorScope('out-of-memory');
    const b = {
        nodes: own('nodes', nodeCount * size('forest', 'Node'), COPY_SRC | COPY_DST),
        // What each split brick keeps of its stones: `Stock`, stones.wgsl.
        stock: own('stock', families * stockBytes, COPY_DST),
        // The sizes of the dispatches that make bricks, read straight from here, then a plan for each brick.
        plans: own('plans', ORDERS_BYTES + nodeCount * 4, INDIRECT | COPY_DST),
        // The counts, then the stacks of free families, fields and chunks.
        control: own('control', CONTROL_BYTES + (families + fields + chunks) * 4, COPY_SRC),
        pages: own('pages', nodeCount * size('common', 'Page'), COPY_DST | GPUBufferUsage.COPY_SRC),
        // The page of each chunk, the chunks of each page (`PER_PAGE`), its solid blocks (8 bytes a page), and what its children were made from (`PRINTS`): common.wgsl.
        table: own('chunk table', (chunks + nodeCount * (PER_PAGE + 2 + PRINTS)) * 4, COPY_SRC | COPY_DST),
        // Behind the skyline a bit for each family, 16 to a word: is its parent's field being made again in this frame?
        skyline: own('skyline', ASKED_AT + Math.ceil(families / 16) * 4, COPY_DST),
        // For each brick being made, then each being split, then each whose field is made again: its job, and the stones that
        // touch it.
        lists: own('lists', most * 11 * list),
        // What the steps that make a brick leave for each other: `Made`, stones.wgsl.
        made: own('bricks being made', most * 8 * MADE_BYTES),
        // Where each splat lies, then how its parent looked.
        place: own('place', splats * 8),
        look: own('look', splats * 8),
        // Behind the kept fields lies room for those of the bricks being made and split.
        field: own('field', (spare.from + spare.places) * FIELD_BYTES),
    };
    const lacking = device.popErrorScope();

    const shared = small?.of.shared ?? chooseLayout(device);
    const making = small?.of.programs ?? groundPrograms(gpu, shared), digging = small?.of.dugPrograms ?? dugPrograms(gpu);
    digging.catch(() => undefined);
    const kinds: Record<RockName, Rock> = { ...ROCKS };
    const planting = worldTree && !small ? plant(gpu,kinds) : null;
    planting?.catch(()=>undefined);
    if (await lacking) {
        planting?.then(w=>w.destroy(),()=>undefined);
        for (const buffer of Object.values(b)) buffer.destroy();
        throw new NoGpu(`The graphics card has no room for the ground store (${(bytes / 2 ** 30).toFixed(1)} GB). A smaller store holds less ground at full detail.`, true);
    }
    const lowest = device.createBuffer({ label: 'lowest', size: b.skyline.size, usage: GPUBufferUsage.COPY_SRC, mappedAtCreation: true });
    new Int32Array(lowest.getMappedRange()).fill(-(2 ** 30));
    lowest.unmap();
    // The chunks to fill in a frame, behind the size of the dispatch that fills them: `Queue`, emit.wgsl. Not part of the store.
    const queue = device.createBuffer({ label: 'chunks to fill', size: 32 + most * 8 * PER_PAGE * 8, usage: GPUBufferUsage.STORAGE | INDIRECT | COPY_DST, mappedAtCreation: true });
    new Uint32Array(queue.getMappedRange(0, 32)).set([0, 1, 1, 0, 0, 1, 1, 0]);
    queue.unmap();
    // Queues for `route` -> `refine-plain` (3.9 KiB shared mem) and the programs of `refine` (`queue_from`, refine-queue.wgsl), which run after it and also take what it gives back. ~75 KB total.
    const rqBytes = 16 + most * 8 * 4;
    const plainQ = device.createBuffer({ label: 'refine plain queue', size: rqBytes, usage: GPUBufferUsage.STORAGE | INDIRECT | COPY_DST, mappedAtCreation: true });
    new Uint32Array(plainQ.getMappedRange(0, 16)).set([0, 1, 1, 0]);
    plainQ.unmap();
    const fullQ = device.createBuffer({ label: 'refine full queue', size: rqBytes * PART_FROM.length, usage: GPUBufferUsage.STORAGE | INDIRECT | COPY_DST, mappedAtCreation: true });
    new Uint32Array(fullQ.getMappedRange(0, 16 * PART_FROM.length)).set(PART_FROM.flatMap(() => [0, 1, 1, 0]));
    fullQ.unmap();

    const [refine, refinePlainKids, refinePlainHalves, routeKids, routeSplits, routeAgain, gather, recall, cells, splatter, page, init, skyline, choose, govern, retire, accept, resolve, order, commit, swaps, show] = await making;

    let groups: { choose: GPUBindGroup; gather: GPUBindGroup; gatherSplits: readonly GPUBindGroup[]; keep: GPUBindGroup; recall: GPUBindGroup;
        routeKids: GPUBindGroup; routeSplits: GPUBindGroup; routeAgain: GPUBindGroup; plainKids: GPUBindGroup; plainHalves: GPUBindGroup;
        refine: readonly GPUBindGroup[]; cells: GPUBindGroup; splatter: GPUBindGroup; page: GPUBindGroup } | null = null;
    let dug: { program: GPUComputePipeline; group: GPUBindGroup | null } | null = null;
    let splatting: ((program: GPUComputePipeline) => GPUBindGroup) | null = null;
    let started = false;
    let rule: RockRule = ROCK_RULE;
    const wood = await planting;
    // A piece is of the same rock and the same wood as the world it came from.
    const tree = wood?.tree ?? small?.of.fossil ?? null;
    const bindings = wood?.bindings ?? small?.of.wood ?? [], timber = wood?.timber ?? small?.of.timber ?? [];
    let figures = small?.of.rockFigures;
    if (!figures) {
        const initial = rockFigures(rule, kinds);
        figures = device.createBuffer({ label: 'rocks', size: initial.byteLength, usage: GPUBufferUsage.UNIFORM | COPY_DST });
        device.queue.writeBuffer(figures, 0, initial);
    }
    const whose = [gatherAsks(gpu, 'family'), gatherAsks(gpu, 'keep')] as const, splitAsks = Array.from({ length: MOST_ROUNDS }, (_, round) => gatherAsks(gpu, 'split', round));
    const tell = (next: RockRule, table: typeof kinds): void => {
        const bytes = rockFigures(next, table);
        device.queue.writeBuffer(figures, 0, bytes);
        started = false;
    };
    const wide = Math.ceil(nodeCount / 64);
    const edits = new Edits(gpu);
    edits.attach(b.lists, b.plans, b.field, most, timber);
    edits.ruins = wood?.ruins ?? [];
    edits.onLack = () => { started = false; };

    const ground: Ground = {
        edits,
        get change() { return edits.change; },
        get rounds() { return edits.rounds; },
        get greats() { return edits.greats; },
        get sinks() { return edits.sinks; },
        get dug() { return edits.version; },
        rockFigures: figures, fossil: tree, timber, wood: bindings,
        rock(name, change) {
            if (change) {
                const updated = { ...kinds[name], ...change, id: kinds[name].id, breaks: { ...kinds[name].breaks, ...change.breaks } };
                const next = { ...kinds, [name]: updated };
                // A limb can expose any stone, including one not in this ground palette.
                tell(rule,next);
                wood?.atlas.refresh(next);
                kinds[name] = updated;
            }
            return kinds[name];
        },
        rocks(change) {
            if (change) { const next = { ...rule, ...change }; tell(next, kinds); rule = next; }
            return rule;
        },
        shaped(bytes) { if (edits.take(bytes)) started = false; },
        aside() {
            const some = edits.count > 0, back = edits.aside();
            started &&= !some;
            return () => { const dug_ = edits.count > 0; back(); started &&= !dug_ && edits.count === 0; };
        },
        loose(shapes, cut) { edits.loose(shapes, cut); started = false; ground.stats = { ...ground.stats, waiting: 1, made: 0 }; },
        most, programs: making, dugPrograms: digging, shared, tools: digging.then(({ edited, splatter: program }) => { edits.programs = edited; dug = { program, group: null }; }),
        pageCount: nodeCount, unit: STEP, splatCount: splats, chunkCount: chunks, room, bytes, spare,
        pages: b.pages, place: b.place, look: b.look, table: b.table,
        ground: { nodes: b.nodes, field: b.field, stock: b.stock, lists: b.lists, plans: b.plans, rocks: figures, rule: () => rule },
        stats: { waiting: 1, made: 0, full: 0, bricks: 0, strain: 1, keep: 0 },
        attach(desk) {
            splatting = (program) => bind(gpu, program, b.lists, b.field, null, b.place, b.look, null, b.nodes, null, desk.uniform, b.made, queue, figures, ...bindings, ...timber.slice(1));
            if (dug) dug.group = null;
            groups = {
                choose: device.createBindGroup({
                    layout: shared,
                    entries: [desk.uniform, b.nodes, b.plans, b.control, b.pages, b.table, b.lists, b.skyline, desk.sight, edits.uniform]
                        .map((buffer, binding) => ({ binding, resource: { buffer } })),
                }),
                gather: bind(gpu, gather, b.lists, b.nodes, b.field, desk.uniform, b.stock, figures, whose[0], null, null, null, null, null, ...bindings),
                gatherSplits: splitAsks.map((asks) => bind(gpu, gather, b.lists, b.nodes, b.field, desk.uniform, b.stock, figures, asks, null, null, null, null, null, ...bindings)),
                keep: bind(gpu, gather, b.lists, b.nodes, b.field, desk.uniform, b.stock, figures, whose[1], null, null, null, null, null, ...bindings),
                recall: bind(gpu, recall, b.lists, b.nodes, null, null, b.stock),
                routeKids: bind(gpu, routeKids, b.lists, null, b.plans, null, plainQ, fullQ, null, null, figures),
                routeSplits: bind(gpu, routeSplits, b.lists, null, b.plans, null, plainQ, fullQ, null, null, figures),
                routeAgain: bind(gpu, routeAgain, b.lists, null, b.plans, null, plainQ, fullQ, null, null, figures),
                plainKids: bind(gpu, refinePlainKids, b.lists, b.field, null, b.made, null, fullQ, plainQ, null, figures, null, null, null, ...bindings),
                plainHalves: bind(gpu, refinePlainHalves, b.lists, b.field, null, b.made, null, fullQ, plainQ, null, figures, null, null, null, ...bindings),
                refine: refine.map((program) => bind(gpu, program, b.lists, b.field, null, b.made, null, fullQ, figures, null, null, null, null, null, ...bindings, ...timber.slice(1, 2))),
                cells: bind(gpu, cells, b.lists, b.field, null, b.place, null, b.table, b.nodes, b.control, desk.uniform, b.made, queue, figures),
                splatter: splatting(splatter),
                page: bind(gpu, page, b.lists, null, b.pages, null, b.look, null, b.nodes, null, desk.uniform, b.made, null, figures),
            };
            return {
                program: show,
                group: bind(gpu, show, desk.uniform, b.pages, desk.drawing, desk.blocks, b.nodes, b.table, b.control, desk.inPicture, b.skyline),
            };
        },
        prepare(encoder, describe) {
            if (!groups) throw new Error('attach the ground before drawing it');
            // This first: it can ask for a start from nothing itself, `onLack`.
            edits.begin(encoder, describe);
            // From nothing at the start and after a rock edit.
            if (!started) {
                for (const buffer of [b.nodes, b.pages, b.table, b.stock, b.plans]) encoder.clearBuffer(buffer);
            }
            // Each round makes the children of what the one before it made: `Edits.rounds`. Nothing is drawn between them.
            for (let k = 0, rounds = edits.rounds; k < rounds; k++) {
                // Which families were asked for already, `again_for` in choose.wgsl.
                if (k > 0) encoder.copyBufferToBuffer(lowest, ASKED_AT, b.skyline, ASKED_AT, b.skyline.size - ASKED_AT);
                edits.round(encoder);
                const p = encoder.beginComputePass(describe('choose'));
                p.setBindGroup(0, groups.choose);
                const run = (program: GPUComputePipeline, x: number): void => { p.setPipeline(program); p.dispatchWorkgroups(x); };
                if (started) {
                    if (k === 0) run(skyline, WAYS);     // which `show` has raised in the last frame
                    run(choose, wide);
                    run(govern, 1);
                    run(retire, wide);
                    run(accept, wide);
                    run(resolve, Math.ceil(most / 64));
                } else {
                    run(init, Math.ceil(Math.max(families, fields, chunks) / 64));
                    started = true;
                }
                run(order, 1);
                edits.find(p);
                p.end();

                for (const word of [0, 3, 4, 7]) encoder.clearBuffer(queue, 4 * word, 4);
                const routedRefine = (kind: Kind, routeProg: GPUComputePipeline, routeGrp: GPUBindGroup, maxBricks: number, plainProg: GPUComputePipeline, plainGrp: GPUBindGroup): void => {
                    encoder.clearBuffer(plainQ, 0, 4);
                    PART_FROM.forEach((_, k) => encoder.clearBuffer(fullQ, 16 * k, 4));
                    const pass = encoder.beginComputePass(describe('build'));
                    pass.setPipeline(routeProg);
                    pass.setBindGroup(0, routeGrp);
                    pass.dispatchWorkgroups(Math.ceil(maxBricks / 64));
                    pass.setPipeline(plainProg);
                    pass.setBindGroup(0, plainGrp);
                    pass.dispatchWorkgroupsIndirect(plainQ, 0);
                    refine.forEach((program, k) => {
                        pass.setPipeline(program);
                        pass.setBindGroup(0, groups!.refine[k]!);
                        pass.dispatchWorkgroupsIndirect(fullQ, 16 * k);
                    });
                    edits.work(pass, kind);
                    pass.end();
                };

                const pre = encoder.beginComputePass(describe('build'));
                // First the fields let go that are needed again: from here on they are as if they had always been there.
                pre.setPipeline(recall);
                pre.setBindGroup(0, groups.recall);
                pre.dispatchWorkgroupsIndirect(b.plans, 48);
                pre.end();
                routedRefine('again', routeAgain, groups.routeAgain, most * 2, refinePlainHalves, groups.plainHalves);

                const mid = encoder.beginComputePass(describe('build'));
                mid.setPipeline(gather);
                mid.setBindGroup(0, groups.gatherSplits[k]!);
                mid.dispatchWorkgroupsIndirect(b.plans, 36);
                edits.sift(mid, 'splits', b.plans, 36);
                mid.end();
                routedRefine('splits', routeSplits, groups.routeSplits, most, refinePlainHalves, groups.plainHalves);

                const kidsGather = encoder.beginComputePass(describe('build'));
                // Every brick beside them takes the stones that stand on the fields just made from what is kept here.
                kidsGather.setPipeline(gather);
                kidsGather.setBindGroup(0, groups.keep);
                kidsGather.dispatchWorkgroupsIndirect(b.plans, 0);
                kidsGather.setBindGroup(0, groups.gather);
                kidsGather.dispatchWorkgroupsIndirect(b.plans, 0);
                edits.sift(kidsGather, 'kids', b.plans, 24);
                kidsGather.end();
                routedRefine('kids', routeKids, groups.routeKids, most * 8, refinePlainKids, groups.plainKids);

                const made = encoder.beginComputePass(describe('build'));
                made.setPipeline(cells);
                made.setBindGroup(0, groups.cells);
                made.dispatchWorkgroupsIndirect(b.plans, 24);
                made.setPipeline(splatter);
                made.setBindGroup(0, groups.splatter);
                made.dispatchWorkgroupsIndirect(queue, 0);
                // Those that somebody has dug in.
                if (dug && edits.touched) {
                    made.setPipeline(dug.program);
                    made.setBindGroup(0, dug.group ??= splatting!(dug.program));
                    made.dispatchWorkgroupsIndirect(queue, 16);
                }
                made.setPipeline(page);
                made.setBindGroup(0, groups.page);
                made.dispatchWorkgroupsIndirect(b.plans, 24);
                made.end();

                const last = encoder.beginComputePass(describe('choose'));
                last.setPipeline(commit);
                last.setBindGroup(0, groups.choose);
                last.dispatchWorkgroups(Math.ceil(families / 64));
                last.end();
            }
            // What was made beside the picture takes its place in it, all in this frame.
            if (edits.swaps()) {
                const swap = encoder.beginComputePass(describe('choose'));
                swap.setBindGroup(0, groups.choose);
                swaps.forEach((program, k) => { swap.setPipeline(program); swap.dispatchWorkgroups([wide, wide, wide, Math.ceil(families / 64)][k]!); });
                swap.end();
            }
            // Nothing is as low as this: 32-bit whole numbers below zero. `show` raises it again.
            encoder.copyBufferToBuffer(lowest, 0, b.skyline, 0, b.skyline.size);
        },
        // Whether anybody looks at them or not: the governor and the shade in the gas go by them. Read only while the readouts were shown, they
        // stood still with the panel hidden, and the shadows of new stones came late.
        counts: { buffer: b.control, bytes: 48 },
        hear(counts, at) {
            const i = new Int32Array(counts, at, 12), f = new Float32Array(counts, at, 12);
            edits.hear(i[5]!);
            ground.stats = {
                waiting: i[7]!, keep: f[8]!, strain: f[9]!, made: i[10]!,
                bricks: (families - i[0]!) * 8,
                full: 1 - Math.min(i[0]! / families, i[1]! / fields, i[2]! / chunks),
            };
        },
        destroy() { wood?.destroy(); edits.destroy(); for (const buffer of [...Object.values(b), lowest, queue, plainQ, fullQ, ...whose, ...splitAsks]) buffer.destroy(); if (!small) figures.destroy(); },
    };
    return ground;
}
