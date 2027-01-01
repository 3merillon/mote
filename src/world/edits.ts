/**
 * WHY: a world that can be changed. Here is what was dug out of it and put into it, in the order in which it came, and how a change gets into the picture: the ground it touches is made a second
 * time beside what is seen, at full detail, the light for it too, and then all of it changes places in one frame. Nobody sees it being made.
 *
 * What a brick needs to know it finds in a table on the card (edit-table.wgsl). What one later shape has swallowed is thrown out of there (edit-tidy.wgsl), what many have between them is passed over
 * (edit-thin.wgsl), and a brick that a hundred still touch is shared out among many threads (edit-crowd.wgsl). So neither the number of edits nor their size has a price that lasts.
 * The host keeps the list only: to take the last ones back, to write it down for the next visit, and to fill a larger table when one is full.
 */
import type { Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import { constant, structLayout, Records } from '../gpu/layout.ts';
import { bind, shaderText, withTimber } from '../gpu/programs.ts';
import type { EditPrograms, Kind } from './edit-programs.ts';
import { NONE_GREAT, NO_SINKS, greatOnes, sinksOf, type Greats, type Sinks } from './great.ts';
import { meets, sparing, type Ruin } from './ruins.ts';
import { Works, type Work } from './works.ts';
import { mostBeside } from './full.ts';
import { anyLasting, lasting, lent } from './lasting.ts';
import { CHANGED, KIND, SHAPE_BYTES, ballRound, inPieces, pack, read, sound, touching, type Edit, type Written } from './shapes.ts';

const HEAD = structLayout(shaderText('edits').replace(/\s*change : array<[^\n]*/, ''), 'Edits');
const table = shaderText('edit-table');
const HEAD_WORDS = constant(table, 'HEAD'), MARK_WORDS = constant(table, 'MARK_WORDS'), CELL_WORDS = constant(table, 'CELL_WORDS');
const TOLD = { cells: constant(table, 'TOLD_CELLS'), marks: constant(table, 'TOLD_MARKS'), lost: constant(table, 'TOLD_LOST'), held: constant(table, 'TOLD_HELD'), crowd: constant(table, 'TOLD_CROWD'), full: constant(table, 'TOLD_FULL') } as const;
const thinning = shaderText('edit-thin'), THIN = { cells: constant(thinning, 'AT_ONCE'), shares: constant(thinning, 'SHARES') } as const;
const PARTS = constant(table, 'PARTS'), IN_CELL = constant(table, 'IN_CELL');
const CROWD_FROM = constant(shaderText('edits'), 'CROWD_FROM');
const CROWD_HEAD = constant(shaderText('edit-find'), 'CROWD_HEAD'), CROWD_FEW = constant(shaderText('edit-find'), 'CROWD_FEW'), CROWD_EDGE = constant(shaderText('edit-crowd'), 'EDGE'), ROOM_SHAPES = constant(shaderText('stones'), 'ROOM_SHAPES');
const STEP = constant(shaderText('field'), 'STEP');
const KEEPS_ROOM = constant(shaderText('edits'), 'KEEPS_ROOM'), PIECE = constant(shaderText('edits'), 'PIECE');
const LEAST = { shapes: 2 ** 12, cells: 2 ** 14, marks: 2 ** 17 } as const;
/** So many strokes can be taken back, and no more than so many shapes. What came before them is there for good, and what those have swallowed is forgotten. */
export const STROKES_BACK = 32, SHAPES_BACK = 1024;
const ALIKE = 3;                    // levels: only changes of about one size go into the picture together, for all of them are made from the level of the largest on
/** How coarse the new ground may be when it takes its place, in the cells that the detail asks for: as fine as all else if that is there within `AT_ONCE` frames, and twice as wide `EASES` frames later. The rest
 * comes in as it does when one walks up to it. A hole of 6 m right under the feet is most of the ground there is: complete, it took 270 frames. */
const AT_ONCE = 20, EASES = 40;
const patience = (frames: number): number => 2 ** Math.min(1, Math.max(0, frames - AT_ONCE) / EASES);
/** Levels of ground made in one frame, at most, and in how many frames at the start of a change so many are: they have a handful of bricks each, and every one waits for the one above it. */
export const MOST_ROUNDS = 3;
const FIRST = 2;
const LONGEST_WAIT = 600;           // frames after which a change is shown with what is there: on a card whose store is full it may never be complete
const HEAD_ROOM = 1.7;              // metres of air that whoever comes up out of closing ground has below his eye
const TIDY_FIRST = 1024;            // shapes before the list is gone through for the first time
const SPARE = 16;                   // parts of a cell: with fewer left it is taken for full,
const LOOKS = 24;                   // and after so many shapes more the list is gone through again there

/** Of the world and of all pieces that came out of it, one after the other: so the last one done is known, wherever it was done. */
let strokes = 0;

/** What the sun's view must know to change with the ground (src/gpu/sun-map.ts). */
export interface Change {
    /** A ball round it, metres from the middle of the world. */
    readonly middle: Vec3; readonly reach: number;
    /** Metres: the radius of the largest thing in it. */
    readonly broad: number;
    /** All of the new ground is there. */
    readonly ready: boolean;
    /** It takes its place in the picture in this frame. */
    go(): void;
    /** It was told so. */
    readonly gone: boolean;
}
/** Shapes that go into the picture together, of one stroke. */
interface Dab { readonly bytes: ArrayBuffer; readonly first: number; readonly stroke: number; readonly hold?: () => boolean; readonly works?: readonly Work[] }
type Wanted = { readonly kind: 'add'; readonly dab: Dab } | { readonly kind: 'back'; readonly stroke: number };

export class Edits {
    /** `Edits`, edits.wgsl. */
    readonly uniform: GPUBuffer;
    /** Told whenever something has been changed, or taken back. */
    onChange: (() => void) | null = null;
    /** The ground was made from a table that was too small, right after `take`. */
    onLack: (() => void) | null = null;
    /** Told in the frame in which a change goes into the picture, or a stroke out of it: from now on there are so many shapes. */
    onSwap: ((shown: number) => void) | null = null;
    /** Asked in every frame when all is ready: not yet? Whoever stands where ground comes to be must be out of there first (rise.ts). */
    waits: (() => boolean) | null = null;
    /** `gone` shapes have been forgotten, all of them from before number `before`: those from there on have other numbers now. */
    onForget: ((gone: number, before: number) => void) | null = null;

    private readonly gpu: Gpu;
    /** Until they are there, whatever is wanted waits. */
    programs: EditPrograms | null = null;
    private room: { shapes: number; cells: number; marks: number } = { ...LEAST };
    private shapes: GPUBuffer;
    private filed: GPUBuffer;
    /** `crowds`: the bricks that more shapes touch than their lists have room for, a part of it for each kind. `piles`: what the steps of edit-crowd.wgsl hand on, `pile` and then `marks` of each kind. Not there before it is needed. */
    private with_: { lists: GPUBuffer; plans: GPUBuffer; field: GPUBuffer; timber: readonly GPUBuffer[]; threads: number; crowds: GPUBuffer; piles: GPUBuffer | null; parts: Record<Kind, { offset: number; size: number; pile: number; piled: number }> } | null = null;
    private groups: { file: GPUBindGroup; find: GPUBindGroup; sift: { kids: GPUBindGroup; splits: GPUBindGroup }; tidy: GPUBindGroup; cover: GPUBindGroup; few: Record<Kind, GPUBindGroup>; crowd: Record<Kind, readonly GPUBindGroup[]> | null; pick: GPUBindGroup; judge: GPUBindGroup } | null = null;
    /** For a run of edit-thin.wgsl. */
    private readonly crowded: GPUBuffer;
    private turn = 0;
    /** Runs until all crowded cells have been looked at. */
    private thins = 0;
    private readonly head = new Records(HEAD);
    private readonly told: ArrayBuffer;
    /** All that count, as the card has them: the first `shown` are in the picture, the first `coming` will be. */
    private all = new ArrayBuffer(LEAST.shapes * SHAPE_BYTES);
    private shown = 0;
    private coming = 0;
    /** From the middle of the world to the top of the highest heap there ever was, metres. */
    highest = 0;
    /** Those before this number are there for good. */
    private base = 0;
    /** Where each dab after them ends, by number, and what stroke it is of. */
    private steps: { end: number; stroke: number }[] = [];
    private undone: Dab[] = [];
    private readonly wanted: Wanted[] = [];
    private stroke = 0;
    /** Nobody goes on with a stroke up to this one: something was taken back after it. */
    private ended = 0;
    private stamp = 0;
    private begun = 0;
    private frame = 0;
    /** How often another list was taken in place of the whole of it. */
    private takes = 0;
    /** Of the last list so many shapes were none that the card can be given. */
    refused = 0;
    /** What `rounds` was when the card was last told. */
    private told_ = 0;
    private heard = false;
    private going = false;
    private greats_ = NONE_GREAT;
    private greatOf = '';
    private sinks_ = NO_SINKS;
    private sinkOf = '';
    private holds: (() => boolean)[] = [];
    /** What was asked for by hand and is not in the picture yet, or has just come: and of these what the change on its way has. */
    readonly works = new Works();
    private under: Work[] = [];
    /** This is no world but a piece that was cut out of one, with this shape: `loose`. */
    private cut: { readonly bytes: ArrayBuffer; readonly first: number } | null = null;
    private change_: Change | null = null;
    /** Up to where the table has been tidied, and from where on numbers were taken back. */
    private tidied = 0;
    private purge = false;
    private dirty = true;
    private refill = false;
    private lasts = { air: 0, ground: 0 };
    private levels = 0;
    private readonly backs: { buffer: GPUBuffer; busy: boolean }[];
    private telling = false;
    private looking = false;
    /** Counts the changes that are in the picture. */
    version = 0;
    private nextLook = TIDY_FIRST;
    /** How many there were after the last look. */
    private looked = 0;
    /** Something came since then that covers others. */
    private cleared = false;
    private armed_ = false;
    /** Halls that the ground has grown round, for whoever digs into one: src/world/ruins.ts. */
    ruins: readonly Ruin[] = [];
    /** Bricks that the change on its way still wants, as the card last said. */
    lacks = 0;
    /** Of the table, some frames ago. */
    readonly table = { cells: 0, marks: 0, lost: 0, held: 0, crowd: 0, full: 0 };

    constructor(gpu: Gpu) {
        this.gpu = gpu;
        const { device } = gpu, { UNIFORM, COPY_DST, MAP_READ } = GPUBufferUsage;
        this.told = new ArrayBuffer(HEAD.size + (CHANGED + 1) * SHAPE_BYTES);
        this.uniform = device.createBuffer({ label: 'edits', size: this.told.byteLength, usage: UNIFORM | COPY_DST });
        this.crowded = device.createBuffer({ label: 'crowded cells', size: 4 * (1 + THIN.cells), usage: GPUBufferUsage.STORAGE | COPY_DST });
        this.shapes = this.shelf();
        this.filed = this.places();
        this.backs = Array.from({ length: 3 }, () => ({ busy: false, buffer: device.createBuffer({ label: 'what the table says', size: HEAD_WORDS * 4, usage: MAP_READ | COPY_DST }) }));
    }

    private shelf(): GPUBuffer {
        return this.gpu.device.createBuffer({ label: 'shapes', size: this.room.shapes * SHAPE_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    }
    private places(): GPUBuffer {
        const { cells, marks } = this.room;
        return this.gpu.device.createBuffer({ label: 'where shapes lie', size: (HEAD_WORDS + MARK_WORDS * marks + CELL_WORDS * cells) * 4,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    }

    /** `lists`, `plans`, `field`: of the ground (ground.ts), `most`: how many bricks it splits in a frame. `timber`: how hard its wood is, if there is any. */
    attach(lists: GPUBuffer, plans: GPUBuffer, field: GPUBuffer, most: number, timber: readonly GPUBuffer[]): void {
        // `crowds_in`, edit-find.wgsl.
        const size = (lists: number): number => Math.ceil((CROWD_HEAD + lists) / 64) * 256, kids = size(most * 8), splits = size(most), again = size(most * 2);
        // And so many shapes in a frame beyond those that each list has room for: every child of every brick that is split can have five hundred.
        const piled = (part: number, more: number): number => Math.ceil((part / 4 * (2 + ROOM_SHAPES) + more) / 64) * 256, more = [piled(kids, most * 4096), piled(splits, most * 1024), piled(again, most * 1024)] as const;
        const crowds = this.gpu.device.createBuffer({ label: 'crowded bricks', size: kids + splits + again, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
        const parts = {
            kids: { offset: 0, size: kids, pile: 0, piled: more[0] }, splits: { offset: kids, size: splits, pile: 2 * more[0], piled: more[1] },
            again: { offset: kids + splits, size: again, pile: 2 * (more[0] + more[1]), piled: more[2] },
        };
        for (const part of Object.values(parts)) new Uint32Array(crowds.getMappedRange(part.offset, 4 * CROWD_HEAD)).set([0, 1, 1, 0, CROWD_EDGE ** 3, 0, 1, 0, 0, 1, 1, 0]);
        crowds.unmap();
        this.with_ = { lists, plans, field, timber, threads: most * 11, crowds, piles: null, parts };
        this.groups = null;
    }

    /** How many shapes the world has by now, with those still on their way. */
    get count(): number { return this.wanted.reduce((n, w) => n + (w.kind === 'add' ? w.dab.bytes.byteLength / SHAPE_BYTES : 0), this.coming); }
    /** Is anything still on its way into the picture? */
    get busy(): boolean { return this.shown !== this.coming || this.wanted.length > 0; }
    /** Changes that wait for the one before them. */
    get queued(): number { return this.wanted.length; }
    /** The stroke that would be taken back next, or 0. */
    get last(): number {
        const going = new Set<number>();
        for (const w of this.wanted) if (w.kind === 'back') going.add(w.stroke);
        for (let k = this.wanted.length - 1; k >= 0; k--) { const w = this.wanted[k]!; if (w.kind === 'add') return w.dab.stroke; }
        for (let k = this.steps.length - 1; k >= 0; k--) if (!going.has(this.steps[k]!.stroke)) return this.steps[k]!.stroke;
        return 0;
    }
    /** What stroke shape `number` is of, or 0 for one that is there for good. */
    strokeOf(number: number): number { return number < this.base ? 0 : this.steps.find((step) => step.end > number)?.stroke ?? 0; }
    /** The stroke that would be done again next, or 0. */
    get again(): number { return this.canRedo ? this.undone.at(-1)!.stroke : 0; }
    get canUndo(): boolean { return this.last !== 0; }
    get canRedo(): boolean { return this.undone.length > 0 && !this.wanted.some((w) => w.kind === 'back'); }
    /** Someone is about to change something: a part of the store is kept free for it from now on. */
    arm(): void { if (!this.armed_) { this.armed_ = true; this.dirty = true; } }
    /** The change on its way, once there is ground of it. */
    get change(): Change | null { return this.change_; }
    /** The great ones among those in the picture, in the frame of a change among those that are in it from then on. */
    get greats(): Greats {
        const count = this.going ? this.coming : this.shown, of = `${this.version + (this.going ? 1 : 0)} ${count}`;
        if (of !== this.greatOf) { this.greatOf = of; this.greats_ = greatOnes(this.all, count); }
        return this.greats_;
    }
    /** Where the ground goes with the great ones among all, also with those whose ground is still being made. */
    get sinks(): Sinks {
        const count = Math.max(this.coming, this.shown), of = `${this.version} ${this.begun} ${count}`;
        if (of !== this.sinkOf) { this.sinkOf = of; this.sinks_ = sinksOf(greatOnes(this.all, count).shapes); }
        return this.sinks_;
    }

    /**
     * What is given in one call goes into the picture in one frame, up to 64 shapes. `on`: it goes on with the stroke before, or with the one of this number if none was taken back since, and is taken
     * back together with it. `hold`: it is asked in every frame once the new ground is there, and nothing changes until it says so too. Gives the number of the stroke, or 0 if there was nothing to do.
     */
    add(wanted: readonly Edit[], on: boolean | number = false, hold?: () => boolean): number {
        const { opens, shapes } = this.meet(wanted), edits = [...opens, ...shapes].flatMap(inPieces).filter((edit) => this.fits(edit));
        if (edits.length === 0) return 0;
        this.undone = [];
        this.stroke = typeof on === 'number' ? (on > this.ended ? on : ++strokes) : on && this.stroke > 0 ? this.stroke : ++strokes;
        for (let i = 0; i < edits.length; i += CHANGED) {
            const some = edits.slice(i, i + CHANGED), bytes = new ArrayBuffer(some.length * SHAPE_BYTES);
            some.forEach((edit, k) => pack(edit, bytes, k));
            this.want({ bytes, first: some.reduce((least, _, k) => Math.min(least, read(bytes, k).first), 99), stroke: this.stroke, ...(hold ? { hold } : {}) }, some[0]!.asked);
        }
        return this.stroke;
    }
    /**
     * Is there room for it where it would lie? A cell of the table that is all but full takes nothing more that leaves hard ground standing. What takes everything there, or fills it, covers many of the others, so for that the
     * last places are kept. No spade fills a cell to the brim, but a world from before there was this rule may come with one: there whatever makes room is taken, or nobody could ever dig himself free.
     */
    private fits(edit: Edit): boolean {
        const clears = (edit.hold ?? 0) === 0 || edit.ground === true, most = PARTS - (clears ? SPARE / 4 : SPARE), beside = this.table.full < most ? 0 : mostBeside(this.all, this.coming, edit);
        const fits = beside < most * IN_CELL || (clears && beside >= PARTS * IN_CELL);
        if (fits) this.cleared ||= clears; else this.makeRoom();
        return fits;
    }
    /** What is covered may still be on the list. It goes, if nobody has looked for a while, or something came that covers others. That can be taken back no more then, for until then they stay: whoever goes on there has made up his mind. */
    private makeRoom(): void {
        if (this.nextLook === 0 || !(this.cleared || this.coming - this.looked >= LOOKS)) return;
        if (this.cleared) while (this.steps.length > 0 && this.steps[0]!.end <= this.shown) this.base = this.steps.shift()!.end;
        this.cleared = false;
        this.nextLook = 0;
    }
    /** What these shapes open that was closed until now, which comes before them, and they themselves, told what to leave standing. */
    meet(wanted: readonly Edit[]): { opens: Edit[]; shapes: readonly Edit[] } {
        if (this.ruins.length === 0) return { opens: [], shapes: wanted };
        const { opens, stand } = meets(this.ruins, wanted, this.all, this.coming, this.wanted.flatMap((w) => w.kind === 'add' ? [w.dab.bytes] : []));
        return { opens, shapes: wanted.map((edit) => sparing(stand, edit)) };
    }
    private want(dab: Dab, asked?: number): void { this.arm(); this.wanted.push({ kind: 'add', dab: { ...dab, works: this.worksOf(dab.bytes, 0, dab.bytes.byteLength / SHAPE_BYTES, false, asked) } }); }
    /** Shapes that come, or that go, as somebody sees them: a hole that is taken back is a heap. */
    private worksOf(bytes: ArrayBuffer, from: number, to: number, back: boolean, asked?: number): Work[] {
        const works: Work[] = [];
        for (let n = from; n < to; n++) {
            const { passing, ruin, keeps, ground, ...shape } = read(bytes, n);
            if (!passing && !ruin && !keeps) works.push(this.works.begin({ ...shape, digs: ground === back }, asked));
        }
        return works;
    }
    /** How deep a place on the ground lies under what was there before anybody dug, metres, by the last holes it lies in. */
    deepAt(p: Vec3): number {
        const up = Math.hypot(...p);
        let deep = 0;
        for (let n = this.coming - 1, least = Math.max(0, this.coming - 2000); n >= least; n--) {
            const s = read(this.all, n);
            if (s.ground) continue;
            const off = [p[0] - s.at[0], p[1] - s.at[1], p[2] - s.at[2]], long = s.to[0] ** 2 + s.to[1] ** 2 + s.to[2] ** 2;
            const t = long > 0 ? Math.min(1, Math.max(0, (off[0]! * s.to[0] + off[1]! * s.to[1] + off[2]! * s.to[2]) / long)) : 0;
            if (Math.hypot(off[0]! - t * s.to[0], off[1]! - t * s.to[1], off[2]! - t * s.to[2]) > 1.3 * (s.radius + t * (s.end - s.radius))) continue;
            deep = Math.max(deep, s.deep - (up - Math.hypot(...s.at)));
        }
        return deep;
    }
    /** Does the change that is on its way put ground where there is air at this place? Then so many metres further up there is air again, with room for a head; or 0. */
    closing(p: Vec3): number {
        if (this.shown === this.coming) return 0;       // `parts` still tells of the last one
        const [start, end] = this.parts, back = this.coming < this.shown, up = Math.hypot(...p);
        /** How far this place is within a shape: 1 in its middle, 0 at its face. */
        const within = (s: ReturnType<typeof read>, by: number): number => {
            if (by <= 0) return -1;             // so uneven that nothing is sure to be in it
            const off = [p[0] - s.at[0], p[1] - s.at[1], p[2] - s.at[2]], long = s.to[0] ** 2 + s.to[1] ** 2 + s.to[2] ** 2;
            const t = long > 0 ? Math.min(1, Math.max(0, (off[0]! * s.to[0] + off[1]! * s.to[1] + off[2]! * s.to[2]) / long)) : 0;
            return 1 - Math.hypot(off[0]! - t * s.to[0], off[1]! - t * s.to[1], off[2]! - t * s.to[2]) / (by * (s.radius + t * (s.end - s.radius)));
        };
        let most = 0;
        for (let n = end - 1; n >= start; n--) {
            const s = read(this.all, n);
            if (back ? s.ground : !s.ground) {
                if (!back && within(s, 1 - s.rough - s.hold) > 0) return most;       // dug again in the same change
                continue;
            }
            if (within(s, back ? 1 + s.rough : 1 - s.rough) <= 0) continue;
            // Out of new ground by its top, and out of a hole up to the ground there was before it.
            most = Math.max(most, HEAD_ROOM + (back ? s.deep : (1 + s.rough) * Math.max(s.radius, s.end) + Math.max(0, Math.hypot(s.at[0] + s.to[0], s.at[1] + s.to[1], s.at[2] + s.to[2]) - Math.hypot(...s.at))) - (up - Math.hypot(...s.at)));
        }
        // Something else that was dug before holds this place open.
        if (back && most > 0) for (let n = this.coming - 1, least = Math.max(0, this.coming - 2000); n >= least; n--) {
            const s = read(this.all, n);
            if (within(s, 1 - s.rough - s.hold) > 0) return s.ground ? most : 0;
        }
        return most;
    }
    /** Those of the shapes in the picture that reach into a ball, in their order. */
    around(middle: Vec3, reach: number): ArrayBuffer {
        const near: number[] = [];
        for (let n = 0; n < this.shown; n++) {
            const ball = ballRound(this.all, n, n + 1);
            if (Math.hypot(ball.middle[0] - middle[0], ball.middle[1] - middle[1], ball.middle[2] - middle[2]) < reach + ball.reach) near.push(n);
        }
        const bytes = new Uint8Array(near.length * SHAPE_BYTES), from = new Uint8Array(this.all);
        near.forEach((n, k) => bytes.set(from.subarray(n * SHAPE_BYTES, (n + 1) * SHAPE_BYTES), k * SHAPE_BYTES));
        return bytes.buffer;
    }
    /** The shapes that come near a ball, those on their way too, in their order. */
    near(middle: Vec3, reach: number): readonly Written[] { return touching(this.all, this.coming, middle, reach); }
    /** From now on this is a piece of a world: what `shapes` made of the land and `cut` keeps of that. */
    loose(shapes: ArrayBuffer, cut: Edit): void {
        const bytes = new ArrayBuffer(SHAPE_BYTES);
        pack({ ...cut, keeps: true }, bytes, 0);
        this.cut = { bytes, first: read(bytes, 0).first };
        this.take(shapes);
        this.dirty = true;
    }
    /** The first level that shows anything of it, for a piece; 0 for a world. */
    get begins(): number { return this.cut?.first ?? 0; }

    /** Takes the last stroke back. */
    undo(): boolean {
        const stroke = this.last;
        if (stroke === 0) return false;
        // Whoever goes on after that begins another one.
        this.stroke = 0;
        this.ended = strokes;
        for (let w = this.wanted.at(-1); w?.kind === 'add' && w.dab.stroke === stroke; w = this.wanted.at(-1)) { this.undone.push(w.dab); this.works.drop(w.dab.works); this.wanted.pop(); }
        if (this.steps.at(-1)?.stroke === stroke || this.steps.some((s) => s.stroke === stroke)) this.wanted.push({ kind: 'back', stroke });
        return true;
    }
    redo(): boolean {
        if (!this.canRedo) return false;
        const stroke = this.undone.at(-1)!.stroke;
        while (this.undone.at(-1)?.stroke === stroke) this.want(this.undone.pop()!);
        return true;
    }

    /** All there is, to be kept: without what belongs to a show, unless `every`. */
    written(every = false): ArrayBuffer {
        return every ? this.all.slice(0, this.shown * SHAPE_BYTES) : lasting(this.all, this.shown);
    }
    /** Is there anything that is to be kept, or on its way? */
    get owns(): boolean {
        return anyLasting(this.all, Math.max(this.shown, this.coming)) || this.wanted.some((w) => w.kind === 'add' && anyLasting(w.dab.bytes, w.dab.bytes.byteLength / SHAPE_BYTES));
    }
    /** The world has these and no others. The ground must be made anew after it: true where something is another now. */
    take(bytes: ArrayBuffer): boolean {
        const all = Math.floor(bytes.byteLength / SHAPE_BYTES), good: number[] = [];
        for (let n = 0; n < all; n++) if (sound(bytes, n)) good.push(n);
        const count = good.length;
        this.refused = all - count;
        if (count === 0 && this.shown === 0 && !this.busy) return false;
        this.wanted.length = 0;
        this.works.drop();
        this.undone = [];
        this.steps = [];
        this.base = count;
        this.grow(count);
        const from = new Uint8Array(bytes), to = new Uint8Array(this.all);
        good.forEach((n, k) => to.set(from.subarray(n * SHAPE_BYTES, (n + 1) * SHAPE_BYTES), k * SHAPE_BYTES));
        this.shown = this.coming = count;
        this.levels = 0;
        this.highest = 0;
        for (let n = 0; n < count; n++) this.note(n);
        this.settle();
        this.tidied = this.looked = 0;
        this.refill = true;
        this.takes++;
        this.version++;
        // A ball by itself touches 5.4 cells on average, and a table is quick up to half of its places.
        while (this.room.cells < count * 12 && this.room.cells < 2 ** 20) this.room.cells *= 2;
        while (this.room.marks < count * 4 && this.room.marks < 2 ** 18) this.room.marks *= 2;
        if (count > 0) this.armed_ = true;
        this.onChange?.();
        return true;
    }

    /** Puts all of it aside for a while, and the world is whole. What this gives puts it back, with all that can be taken back or done again. The ground must be made anew after both. */
    aside(): () => void {
        const bytes = this.written(true), count = this.shown, { base, stroke } = this, steps = [...this.steps], undone = [...this.undone];
        this.take(new ArrayBuffer(0));
        return () => {
            this.take(bytes);
            if (this.shown === count) Object.assign(this, { base, stroke, steps, undone });
        };
    }

    /** What must be known of all there are, of a new one. */
    private note(n: number): void {
        const { first, ground, at, to, radius, end, rough } = read(this.all, n);
        this.levels |= 1 << first;
        if (ground) this.highest = Math.max(this.highest, Math.hypot(...at) + radius * (1 + rough), Math.hypot(at[0] + to[0], at[1] + to[1], at[2] + to[2]) + end * (1 + rough));
    }
    private grow(count: number): void {
        if (count * SHAPE_BYTES > this.all.byteLength) {
            const more = new ArrayBuffer(2 ** Math.ceil(Math.log2(count)) * SHAPE_BYTES);
            new Uint8Array(more).set(new Uint8Array(this.all));
            this.all = more;
        }
    }
    /** Nothing is on its way any more: what is, is what was to come. */
    private settle(): void {
        this.change_ = null;
        this.heard = this.going = false;
        this.holds = [];
        this.works.finish(this.under);
        this.under = [];
        this.dirty = true;
        // The last of either kind, from the end: they are seldom far.
        const kinds = new Uint32Array(this.all), lasts = { air: 0, ground: 0 };
        for (let n = this.coming; n > 0 && (lasts.air === 0 || lasts.ground === 0); n--) {
            const which = (kinds[(n - 1) * SHAPE_BYTES / 4 + KIND]! & 1) !== 0 ? 'ground' : 'air';
            if (lasts[which] === 0) lasts[which] = n;
        }
        this.lasts = lasts;
    }

    /** Before the ground is chosen, once a frame. */
    begin(encoder: GPUCommandEncoder, pass: (name: string) => GPUComputePassDescriptor): void {
        if (!this.programs || !this.with_) return;
        this.frame++;
        let from = this.coming, tidy = 0, look = false;
        if (this.shown === this.coming) {
            const { cells, marks } = this.table;
            if (this.refill || cells * 2 > this.room.cells || marks * 2 > this.room.marks || this.table.lost > 0) { this.fill(encoder); from = 0; }
            else if (this.purge || this.tidied < this.base) tidy = Math.min(this.base, this.tidied + CHANGED);
            else if (!this.looking && this.coming >= this.nextLook * (this.thins > 0 && this.table.crowd > 0 ? 2 : 1)) look = true;
            // Numbers that were taken back must be out of the table before they are given again.
            if (from !== 0 || this.coming === 0) this.next();
        } else if (this.frame - this.begun > LONGEST_WAIT) this.heard = true;
        const thin = this.table.crowd > 0 && this.thins > 0 && tidy === 0 && !this.purge && !look && from !== 0;
        if (thin) this.thins--;
        if (this.shown !== this.coming && this.frame - this.begun > AT_ONCE && this.frame - this.begun <= AT_ONCE + EASES) this.dirty = true;
        if (this.crowds) { this.turn = (this.turn + 1) >>> 0; this.dirty = true; }
        if (this.dirty || tidy > 0 || this.rounds !== this.told_) this.tell(from, tidy);
        if (tidy > 0 || this.purge) {
            const p = encoder.beginComputePass(pass('edits'));
            p.setPipeline(this.programs.tidy);
            p.setBindGroup(0, this.bound().tidy);
            p.dispatchWorkgroups(Math.ceil(this.room.cells / 64));
            p.end();
            this.tidied = Math.max(this.tidied, tidy);
            this.purge = false;
            this.dirty = true;
        }
        if (thin) this.thin(encoder, pass);
        if (this.crowds && !this.with_.piles) {
            const { again } = this.with_.parts;
            this.with_.piles = this.gpu.device.createBuffer({ label: 'shapes of crowded bricks', size: again.pile + 2 * again.piled, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
            this.groups = null;
        }
        const fresh = this.coming - from;
        if (fresh > 0) {
            const p = encoder.beginComputePass(pass('edits'));
            p.setPipeline(this.programs.file);
            p.setBindGroup(0, this.bound().file);
            p.dispatchWorkgroups(Math.min(fresh, 65535), Math.ceil(fresh / 65535));
            p.setPipeline(this.programs.cover);
            p.setBindGroup(0, this.bound().cover);
            p.dispatchWorkgroups(Math.ceil(this.room.cells / 64));
            p.end();
        }
        if (look) this.lookThrough(encoder, pass);
        else if (fresh > 0 || tidy > 0 || (thin && this.thins % 16 === 0)) this.ask(encoder);
    }
    /**
     * How many levels of ground are made in this frame, one below the other. A brick can only be split once it is there, and with one level a frame a bite came after 13 frames with next to nothing to do in any of them.
     */
    get rounds(): number { return !this.programs || this.shown === this.coming ? 1 : this.frame - this.begun < FIRST ? MOST_ROUNDS : Math.min(MOST_ROUNDS, Math.max(1, this.atOnce)); }
    /** So many in the frames after that. More than one where more ground can be made in the time than one of them has room for. */
    atOnce = 1;
    /** Before the bricks of each round are chosen: nobody is on the lists of those that need more than others. */
    round(encoder: GPUCommandEncoder): void {
        if (!this.programs || !this.with_) return;
        const { crowds, piles, parts } = this.with_;
        for (const part of Object.values(parts)) {
            encoder.clearBuffer(crowds, part.offset + 4 * CROWD_FEW, 4);
            if (!this.crowds || !piles) continue;
            encoder.clearBuffer(crowds, part.offset, 4);
            encoder.clearBuffer(crowds, part.offset + 20, 4);
            encoder.clearBuffer(piles, part.pile + part.piled, 4);
        }
    }
    /** Can so many shapes touch a brick that it goes through edit-crowd.wgsl? */
    private get crowds(): boolean { return Math.max(this.shown, this.coming) >= CROWD_FROM; }
    /** Finds some of what several later shapes have swallowed together. */
    private thin(encoder: GPUCommandEncoder, pass: (name: string) => GPUComputePassDescriptor): void {
        const { pick, judge } = this.programs!, groups = this.bound();
        encoder.clearBuffer(this.crowded);
        const p = encoder.beginComputePass(pass('edits'));
        p.setPipeline(pick);
        p.setBindGroup(0, groups.pick);
        p.dispatchWorkgroups(Math.ceil(this.room.cells / 64));
        p.setPipeline(judge);
        p.setBindGroup(0, groups.judge);
        p.dispatchWorkgroups(THIN.cells, THIN.shares);
        p.end();
    }

    /** The next change, if one is wanted: as many dabs as go together. */
    private next(): void {
        const one = this.wanted[0], start = this.coming;
        if (!one) return;
        if (one.kind === 'back') {
            // Something new was wanted since, and then there is no going forward again.
            const over = this.wanted.some((w) => w.kind === 'add'), size = start > 0 ? read(this.all, start - 1).first : 0;
            for (let back = this.wanted[0]; back?.kind === 'back'; back = this.wanted[0]) {
                while (this.steps.at(-1)?.stroke === back.stroke) {
                    const from = this.steps.at(-2)?.end ?? this.base, to = this.steps.at(-1)!.end, { first } = read(this.all, from);
                    if (this.coming < start && (start - from > CHANGED || Math.abs(first - size) > ALIKE)) break;
                    this.steps.pop();
                    if (!over) this.undone.push({ bytes: this.all.slice(from * SHAPE_BYTES, to * SHAPE_BYTES), first, stroke: back.stroke });
                    this.coming = from;
                }
                // The rest of it another time.
                if (this.steps.at(-1)?.stroke === back.stroke) break;
                this.wanted.shift();
            }
            if (this.coming < start) { this.under = this.worksOf(this.all, this.coming, start, true); this.start(this.coming, start); }
            return;
        }
        if (this.purge) return;
        for (let next = this.wanted[0]; next?.kind === 'add'; next = this.wanted[0]) {
            const { bytes, first, stroke, hold, works = [] } = next.dab, more = bytes.byteLength / SHAPE_BYTES;
            if (this.coming > start && (this.coming - start + more > CHANGED || Math.abs(first - one.dab.first) > ALIKE)) break;
            this.wanted.shift();
            if (hold) this.holds.push(hold);
            this.under.push(...works);
            this.grow(this.coming + more);
            new Uint8Array(this.all).set(new Uint8Array(bytes), this.coming * SHAPE_BYTES);
            for (let k = 0; k < more; k++) this.note(this.coming + k);
            this.coming += more;
            this.steps.push({ end: this.coming, stroke });
        }
        // The oldest are there for good now.
        let strokes = new Set(this.steps.map((s) => s.stroke)).size;
        const many = (): boolean => this.coming - this.base > SHAPES_BACK;
        while (strokes > STROKES_BACK || (strokes > 1 && many())) {
            const { stroke } = this.steps[0]!;
            while (this.steps[0]?.stroke === stroke) this.base = this.steps.shift()!.end;
            strokes--;
        }
        // One stroke can go on for an hour. Its first part is there for good too, or nothing of it would ever be tidied.
        while (this.steps.length > 1 && many()) this.base = this.steps.shift()!.end;
        if (this.coming * SHAPE_BYTES > this.shapes.size) this.lengthen();
        else this.gpu.device.queue.writeBuffer(this.shapes, start * SHAPE_BYTES, this.all, start * SHAPE_BYTES, (this.coming - start) * SHAPE_BYTES);
        this.start(start, this.coming);
    }
    /** So many runs, and each shape in a crowded cell has been asked about. */
    private thinAll(): void { this.thins = (Math.floor(this.table.crowd / THIN.cells) + 1) * Math.ceil((this.table.full > 0 ? Math.min(PARTS, this.table.full + 2) : PARTS) * IN_CELL / THIN.shares); }
    private start(from: number, to: number): void {
        this.stamp = (this.stamp + 1) & 0xfff;
        this.begun = this.frame;
        this.heard = false;
        this.dirty = true;
        this.parts = [from, to];
        const { middle, reach } = ballRound(this.all, from, to);
        let broad = 0;
        for (let n = from; n < to; n++) { const s = read(this.all, n); broad = Math.max(broad, s.radius, s.end); }
        const edits = this;
        this.change_ = { middle, reach, broad, get ready() { return edits.heard && !edits.waits?.() && edits.holds.every((hold) => hold()); }, go() { edits.going = true; }, get gone() { return edits.going; } };
    }
    private parts: readonly [number, number] = [0, 0];

    /** The list on the card is too short. */
    private lengthen(): void {
        this.room.shapes = Math.max(this.room.shapes, 2 ** Math.ceil(Math.log2(Math.max(1, this.coming))));
        if (this.shapes.size < this.room.shapes * SHAPE_BYTES) { this.retire(this.shapes); this.shapes = this.shelf(); this.groups = null; }
        this.gpu.device.queue.writeBuffer(this.shapes, 0, this.all, 0, this.coming * SHAPE_BYTES);
    }
    /** The table from the start: it was full, or the list is another. */
    private fill(encoder: GPUCommandEncoder): void {
        const { table } = this;
        while (table.cells * 4 > this.room.cells) this.room.cells *= 2;
        while (table.marks * 4 > this.room.marks) this.room.marks *= 2;
        if (table.lost > 0) {
            this.room.cells *= 2;
            this.room.marks *= 2;
            // What was made from a table that lacked some of them lacks them too.
            this.onLack?.();
        }
        const size = (HEAD_WORDS + MARK_WORDS * this.room.marks + CELL_WORDS * this.room.cells) * 4;
        if (this.filed.size < size) { this.retire(this.filed); this.filed = this.places(); this.groups = null; }
        else encoder.clearBuffer(this.filed);
        this.lengthen();
        this.thinAll();
        Object.assign(table, { cells: 0, marks: 0, lost: 0, crowd: 0, full: 0 });
        this.refill = this.purge = false;
        this.tidied = 0;
        this.dirty = true;
    }
    /** Not before the frames that still use it are done. */
    private retire(buffer: GPUBuffer): void { void this.gpu.device.queue.onSubmittedWorkDone().then(() => buffer.destroy()); }

    private bound(): NonNullable<Edits['groups']> {
        const { gpu, programs: p, with_: w } = this;
        const crowd = (kind: Kind): GPUBindGroup[] => {
            const { offset, size, pile, piled } = w!.parts[kind], list = { buffer: w!.crowds, offset, size };
            const [named, marks] = [{ buffer: w!.piles!, offset: pile, size: piled }, { buffer: w!.piles!, offset: pile + piled, size: piled }] as const, [main, work, finish] = p!.crowd;
            return [
                bind(gpu, main!, this.uniform, this.shapes, this.filed, w!.lists, list, null, null, named, marks),
                bind(gpu, work!, ...withTimber(w!.timber, this.uniform, this.shapes, null, w!.lists, list, null, w!.field, named, marks)),
                bind(gpu, finish!, this.uniform, this.shapes, null, w!.lists, list, null, null, named, marks),
            ];
        };
        const few = (kind: Kind): GPUBindGroup => bind(gpu, p!.few, ...withTimber(w!.timber, null, null, null, w!.lists, { buffer: w!.crowds, offset: w!.parts[kind].offset, size: w!.parts[kind].size }, null, w!.field));
        const sift = (kind: 'kids' | 'splits'): GPUBindGroup => bind(gpu, p!.sift[kind], this.uniform, this.shapes, this.filed, w!.lists);
        return this.groups ??= {
            file: bind(gpu, p!.file, this.uniform, this.shapes, this.filed),
            find: bind(gpu, p!.find, this.uniform, this.shapes, this.filed, w!.lists, w!.plans, null, w!.crowds),
            sift: { kids: sift('kids'), splits: sift('splits') },
            tidy: bind(gpu, p!.tidy, this.uniform, this.shapes, this.filed),
            cover: bind(gpu, p!.cover, this.uniform, this.shapes, this.filed),
            few: { again: few('again'), splits: few('splits'), kids: few('kids') },
            crowd: w!.piles ? { again: crowd('again'), splits: crowd('splits'), kids: crowd('kids') } : null,
            pick: bind(gpu, p!.pick, this.uniform, null, this.filed, this.crowded),
            judge: bind(gpu, p!.judge, this.uniform, this.shapes, this.filed, this.crowded),
        };
    }

    private tell(from: number, tidy: number): void {
        const { head: h, told } = this, [start, end] = this.parts, making = this.shown !== this.coming;
        h.set('shown', this.shown);
        h.set('coming', this.coming);
        h.set('count', making ? end - start : 0);
        let first = 30;
        if (making) {
            for (let n = start; n < end; n++) first = Math.min(first, read(this.all, n).first);
            const { middle, reach } = this.change_!;
            h.set('mid', middle.map((v) => Math.round(v / STEP)));
            h.set('reach', reach);
            new Uint8Array(told).set(new Uint8Array(this.all, start * SHAPE_BYTES, (end - start) * SHAPE_BYTES), HEAD.size);
        }
        h.set('first', first);
        h.set('levels', this.levels);
        h.set('cells', this.room.cells - 1);
        h.set('marks', this.room.marks - 1);
        h.set('flags', (this.armed_ && !this.cut ? KEEPS_ROOM : 0) | (this.cut ? PIECE : 0));
        h.set('begins', this.begins);
        if (this.cut) new Uint8Array(told).set(new Uint8Array(this.cut.bytes), HEAD.size + CHANGED * SHAPE_BYTES);
        h.set('stamp', this.stamp);
        h.set('settled_from', tidy > 0 ? this.tidied : 0);
        h.set('settled_to', tidy);
        h.set('file_from', from);
        h.set('limit', this.shown);
        h.set('last_air', this.lasts.air);
        h.set('last_ground', this.lasts.ground);
        h.set('settled', this.base);
        h.set('turn', this.turn);
        h.set('bears', making ? patience(this.frame - this.begun) : 1);
        h.set('rounds', this.told_ = this.rounds);
        new Uint8Array(told).set(new Uint8Array(h.bytes));
        this.gpu.device.queue.writeBuffer(this.uniform, 0, told, 0, this.cut ? told.byteLength : making ? HEAD.size + (end - start) * SHAPE_BYTES : HEAD.size);
        this.dirty = false;
    }

    /** After the bricks of this frame are chosen: what each of them has of all this. Nothing to do in a world that nobody has touched. */
    find(pass: GPUComputePassEncoder): void {
        if (!this.programs || !this.with_ || (this.levels === 0 && !this.found && !this.cut)) return;
        this.found = true;
        pass.setPipeline(this.programs.find);
        pass.setBindGroup(0, this.bound().find);
        pass.dispatchWorkgroups(Math.ceil(this.with_.threads / 64));
    }
    /** After the stones of these bricks are listed, and before anybody makes them part of the ground. The size of the dispatch, a group for each brick, lies in `sizes`. */
    sift(pass: GPUComputePassEncoder, kind: 'kids' | 'splits', sizes: GPUBuffer, offset: number): void {
        if (!this.programs || !this.with_ || !this.found) return;
        pass.setPipeline(this.programs.sift[kind]);
        pass.setBindGroup(0, this.bound().sift[kind]);
        pass.dispatchWorkgroupsIndirect(sizes, offset);
    }
    /** Was anything ever dug, so that a brick can have some of it on its list? */
    get touched(): boolean { return this.found; }
    private found = false;
    /** After the fields of these bricks are made, and before anybody reads them: works in what was dug there. Those that need more shapes than their lists have room for go another way. */
    work(pass: GPUComputePassEncoder, kind: Kind): void {
        if (!this.programs || !this.with_ || !this.found) return;
        const { crowds, parts } = this.with_, bound = this.bound(), groups = this.crowds ? bound.crowd?.[kind] : null;
        pass.setPipeline(this.programs.few);
        pass.setBindGroup(0, bound.few[kind]);
        pass.dispatchWorkgroupsIndirect(crowds, parts[kind].offset + 4 * CROWD_FEW);
        if (!groups) return;
        this.programs.crowd.forEach((step, k) => {
            pass.setPipeline(step);
            pass.setBindGroup(0, groups[k]!);
            pass.dispatchWorkgroupsIndirect(crowds, parts[kind].offset + (k === 1 ? 16 : 0));
        });
    }

    /** Does the new ground take its place in this frame? Asked once, at its end. */
    swaps(): boolean {
        if (!this.going || this.shown === this.coming) return false;
        const back = this.coming < this.shown;
        this.shown = this.coming;
        this.version++;
        this.purge = back;
        this.thinAll();
        this.settle();
        this.telling = true;
        this.onSwap?.(this.shown);
        return true;
    }
    /** All that waited for the end of the frame. */
    done(): void { if (this.telling) { this.telling = false; this.onChange?.(); } }

    /** What the card says of a change, some frames later: `word` as `order` leaves it (choose.wgsl). */
    hear(word: number): void {
        if (this.shown === this.coming || (word >>> 20) !== this.stamp) return;
        this.lacks = word & 0xfffff;
        if (this.lacks === 0) this.heard = true;
    }

    private ask(encoder: GPUCommandEncoder): void {
        const back = this.backs.find((b) => !b.busy);
        if (!back) return;
        encoder.copyBufferToBuffer(this.filed, 0, back.buffer, 0, HEAD_WORDS * 4);
        back.busy = true;
        const room = this.room.cells;
        queueMicrotask(() => { back.buffer.mapAsync(GPUMapMode.READ).then(() => {
            const w = new Uint32Array(back.buffer.getMappedRange());
            if (room === this.room.cells) Object.assign(this.table, { cells: w[TOLD.cells]!, marks: w[TOLD.marks]!, lost: w[TOLD.lost]!, held: w[TOLD.held]!, crowd: w[TOLD.crowd]!, full: w[TOLD.full]! });
            back.buffer.unmap();
            back.busy = false;
        }, () => { back.busy = false; }); });
    }

    /** Which shapes does anybody still hold? Those that nobody does are forgotten, and the table is filled anew without them. */
    private lookThrough(encoder: GPUCommandEncoder, pass: (name: string) => GPUComputePassDescriptor): void {
        const { takes } = this;
        const { device } = this.gpu, count = this.base, words = Math.ceil(this.coming / 32) + 1, { STORAGE, COPY_SRC, COPY_DST, MAP_READ } = GPUBufferUsage;
        const used = device.createBuffer({ label: 'shapes still in use', size: words * 4, usage: STORAGE | COPY_SRC }), back = device.createBuffer({ size: words * 4, usage: MAP_READ | COPY_DST });
        this.looking = true;
        const p = encoder.beginComputePass(pass('edits'));
        p.setPipeline(this.programs!.used);
        p.setBindGroup(0, bind(this.gpu, this.programs!.used, this.uniform, null, this.filed, used));
        p.dispatchWorkgroups(Math.ceil(this.room.cells / 64));
        p.end();
        encoder.copyBufferToBuffer(used, 0, back, 0, words * 4);
        queueMicrotask(() => { back.mapAsync(GPUMapMode.READ).then(() => {
            // Another list by now, and what was said of the old one says nothing of it.
            if (takes === this.takes) this.forget(new Uint32Array(back.getMappedRange().slice(0)), count); else this.looking = false;
            used.destroy();
            back.destroy();
        }, () => { this.looking = false; }); });
    }
    /** `used`: a bit for each shape. Only of the first `count`, which nobody can take back, one may go. While a change is on its way all of them stay where they are. */
    private forget(used: Uint32Array, count: number): void {
        this.looking = false;
        if (this.shown !== this.coming || count > this.shown) return;
        const to = new Uint8Array(this.all), stays = lent(this.all, this.shown, count, used);
        let kept = 0;
        for (let n = 0; n < this.shown; n++) {
            if (n < count && (used[n >> 5]! & (1 << (n & 31))) === 0 && !stays(n)) continue;
            if (kept < n) to.copyWithin(kept * SHAPE_BYTES, n * SHAPE_BYTES, (n + 1) * SHAPE_BYTES);
            kept++;
        }
        const gone = this.shown - kept;
        this.nextLook = Math.max(TIDY_FIRST, 2 * kept);
        this.looked = kept;
        if (gone === 0) return;
        for (const step of this.steps) step.end -= gone;
        this.base -= gone;
        this.shown = this.coming = kept;
        this.settle();
        this.refill = true;
        this.onForget?.(gone, count);
    }

    destroy(): void { for (const buffer of [this.uniform, this.shapes, this.filed, this.crowded, ...this.with_ ? [this.with_.crowds, ...this.with_.piles ? [this.with_.piles] : []] : [], ...this.backs.map((b) => b.buffer)]) buffer.destroy(); }
}
