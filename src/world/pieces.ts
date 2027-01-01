/**
 * WHY: rock that breaks out of the world, falls, rolls and stays where it comes to lie. A piece is cut out with one shape: the world loses all that lies in it, and a small ground of its own (ground.ts) keeps
 * just that and nothing else, from the same rock and with all that was dug in it before. That ground is made and weighed out of sight. Then, in one frame, the land has the hole and the piece lies in it,
 * so that nothing is seen to change until it moves (loose.ts draws it, tumble.ts moves it).
 *
 * Taking the stroke back puts the piece back into its hole in one frame as well, wherever it has rolled to.
 */
import type { Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { Loose, MOST_PIECES, PieceView, loosePrograms, placeOf, restOf, type LooseProgram, type Pose } from '../gpu/loose.ts';
import { about, undo, type Turn } from '../turn.ts';
import { cross, dot, gap, minus, plus, times, unit } from '../vectors.ts';
import type { Edits } from './edits.ts';
import type { Work } from './works.ts';
import type { Feet } from '../gpu/look.ts';
import { asking } from './walker.ts';
import { buildGround, type Ground, type Room, type Small } from './ground.ts';
import { SHAPE_BYTES, joined, packed, sound, type Edit } from './shapes.ts';
import { feel, type Rock } from './piece-feel.ts';
import { CUBE, Cube, Tumble, turned, weigh, type Weighed } from './tumble.ts';

const ROOM: Room = { families: 12288, fields: 5120, chunks: 196608 };
const FAMILIES = 96;                // made in a frame
const QUIET = 4;                    // answers of the card in a row in which nothing was waiting and nothing new came, before a piece counts as made
const PATIENCE = 900;               // frames until it is shown with what is there
const HEAVENLY = 20000;             // metres of radius: what is larger does not fall back but floats
const RISES = 14;                   // seconds, for one of those
const AGAIN = 3;                    // frames between two looks at the land round a piece that moves
const SINKS = 2.5;                  // seconds, for one that has to make room for another before one's eyes
const PULL = 9.81;
const THROWN = 1.7;                 // of its reach: how high it is thrown when it breaks out, enough to come down beside its hole
const LEAVES = 300;                 // frames after which the card has its room back, once there is no piece any more

/** What becomes of a piece. `speed`: metres a second when it comes loose; without it, it is thrown out of its hole, away from the eye. */
export interface Fate { readonly speed?: Vec3; readonly spin?: Vec3 }

/** One as it is written down for the next visit. `shapes`: all that was done to the world there before it broke out, and to itself since. `from`: the ground it rests on was seen from so many metres, so from further off
 * there is nothing new to learn of it. */
export interface Kept { readonly shape: Edit; readonly shapes: ArrayBuffer; readonly pose: Pose; readonly age: number; readonly spin: Vec3; readonly rests: boolean; readonly from: number }
/** Can one be made of what is written there? */
export function soundPiece(it: unknown): it is Kept {
    const k = it as Partial<Kept> | null, some = (v: unknown, n: number): boolean => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
    return !!k?.shape && some(k.shape.at, 3) && Number.isFinite(k.shape.radius) && (!k.shape.to || some(k.shape.to, 3)) && sound(packed([k.shape]), 0) && k.shapes instanceof ArrayBuffer && k.shapes.byteLength % SHAPE_BYTES === 0
        && !!k.pose && some(k.pose.rest, 3) && some(k.pose.at, 3) && some(k.pose.turn, 4) && Number.isFinite(k.age) && some(k.spin, 3) && k.from! > 0;
}
/** What a hand works on: the world, or a piece as it lay in it. */
export interface Worked { readonly edits: Edits; into(p: Vec3): Vec3; way(v: Vec3): Vec3; deep(p: Vec3): number }

interface Piece {
    readonly shape: Edit; readonly fate: Fate; readonly up: Vec3;
    /** Along the ground: where it is thrown. */
    readonly way: Vec3;
    view: PieceView | null;
    /** The number of its shape in the world: while the picture has it, the piece is out. -1: for good. */
    number: number;
    /** And its stroke: another shape may have that number after this one was taken back. */
    stroke: number;
    ready: boolean; lost: boolean; quiet: number; heard: number; waited: number;
    /** Families it had when it was last heard of. It goes down one level a frame, so with none waiting there may still be more to come. */
    made: number;
    what: Weighed | null; cube: Cube | null;
    tumble: Tumble | null;
    /** The land round it, as it was when it was last asked for. */
    land: Cube | null; asked: boolean; since: number; from: number;
    age: number;
    /** Seconds since it was told to go. */
    leaves: number;
    /** Something was dug out of it since it was weighed. */
    stale: boolean; weighing: boolean;
    /** Where it lay on the last visit. */
    readonly kept: Kept | null;
    readonly spin: Vec3;
}

interface Wish { readonly shape: Edit; readonly fate: Fate }

export class Pieces {
    private readonly gpu: Gpu; private readonly renderer: Renderer; private readonly scene: Ground;
    private readonly all: Piece[] = [];
    private programs: Promise<{ loose: LooseProgram; small: Small }> | null = null;
    /** Why the last one came to nothing, if one did. */
    trouble = '';
    private warmed = false;
    private idle = 0;
    private eye: Vec3 = [0, 0, 0];
    private wish: Wish | null = null;
    /** Of the last visit, until somebody begins to make them again. */
    private readonly coming = new Set<Kept>();
    /** Told when there is something new to write down. */
    onChange: (() => void) | null = null;
    /** A piece is gone, or out of the picture, and nothing more is done to what was dug in it. */
    onGone: ((edits: Edits) => void) | null = null;
    /** Counts what was dug in pieces. */
    version = 0;
    /** And what was dug anywhere: the picture shows one state of it all. */
    get state(): number { return this.scene.edits.version + this.version; }

    constructor(gpu: Gpu, renderer: Renderer, scene: Ground) {
        this.gpu = gpu;
        this.renderer = renderer;
        this.scene = scene;
        const { edits } = scene;
        edits.onSwap = (shown) => this.swapped(shown);
        edits.onForget = (gone, before) => { for (const piece of this.all) if (piece.number >= 0) piece.number = piece.number < before ? -1 : piece.number - gone; };
    }

    /** Everything for the first of them that takes its time: some seconds for a card that never did it before. So it is begun when a hand takes the spade, and never for whoever only looks. */
    warm(): Promise<{ loose: LooseProgram; small: Small }> {
        if (this.programs) return this.programs;
        const programs = this.programs = (async () => {
            const small: Small = { of: this.scene, room: ROOM, most: FAMILIES };
            const [loose] = await Promise.all([loosePrograms(this.gpu), this.renderer.upscaler.follow()]);
            this.warmed = true;
            return { loose, small };
        })();
        // Without them there are no pieces, and all else goes on.
        programs.catch((why: unknown) => { this.trouble = String((why as Error)?.stack ?? why); this.wish = null; });
        return programs;
    }

    get count(): number { return this.all.filter((piece) => piece.view?.shown).length; }
    /** Is one wanted that has to wait for its programs? A browser that never made them takes ten seconds and more. */
    get readies(): boolean { return this.wish !== null && !this.warmed; }
    /** Is one being made, or does one still move? */
    get busy(): boolean { return this.wish !== null || this.all.some((p) => !p.lost && (!p.view?.shown ? p.waited < PATIENCE && !p.ready : p.tumble !== null && !p.tumble.rests)); }

    /** Breaks out all that lies in `shape`. False: one is on its way already. */
    free(shape: Edit, fate: Fate = {}): boolean {
        if (this.wish) return false;
        this.wish = { shape: { ...shape, seed: shape.seed ?? Math.floor(Math.random() * 2 ** 32) }, fate };
        void this.warm();
        return true;
    }

    private begin({ shape, fate }: Wish): void {
        const { edits } = this.scene;
        // It goes off away from whoever looks, more or less, and turns as it would if it rolled that way.
        const up = unit(shape.at), off = minus(shape.at, this.eye), side = unit(cross(off, up)), by = 1.8 * (Math.random() - 0.5), way = unit(plus(times(cross(up, side), Math.cos(by)), Math.sin(by), side));
        const reach = Math.max(shape.radius, shape.end ?? 0) * (1 + (shape.rough ?? 0)) + Math.hypot(...(shape.to ?? [0, 0, 0])), { opens, shapes } = edits.meet([shape]);
        const piece: Piece = {
            ...this.fresh(), kept: null,
            shape: shapes[0]!, fate, up, number: edits.count,
            way, spin: fate.spin ?? times(unit(cross(up, way)), 0.5 / Math.sqrt(Math.max(0.05, shape.radius) / PULL)),
        };
        this.all.push(piece);
        // What the world is like there now: the hole itself comes after it in the world, and the piece is cut out of what was before.
        const before = joined(edits.around(shape.at, reach), packed(opens));
        // Where the ground takes nothing more (full.ts) nothing comes out of it either.
        if (edits.add([{ ...shape, ground: false, keeps: false }], false, () => piece.ready || piece.lost || ++piece.waited > PATIENCE) === 0) { this.lose(piece); return; }
        piece.stroke = edits.last;
        void this.make(piece, before, reach).catch((why: unknown) => { this.trouble = String((why as Error)?.stack ?? why); this.lose(piece); });
    }

    private fresh(): Omit<Piece, 'shape' | 'fate' | 'up' | 'way' | 'number' | 'spin' | 'kept'> {
        return { view: null, stroke: 0, ready: false, lost: false, quiet: 0, heard: 0, waited: 0, made: 0, what: null, cube: null, tumble: null, land: null, asked: false, since: 0, from: Infinity, age: 0, leaves: 0, stale: false, weighing: false };
    }

    /** All that lie about and are to be there on the next visit. */
    written(): Kept[] {
        const there = this.all.filter((p) => p.view?.shown && !p.shape.passing && p.leaves === 0).map((p) => ({
            shape: p.shape, shapes: p.view!.scene.edits.written(true), pose: p.view!.pose, age: p.age, spin: p.spin, rests: p.tumble?.rests ?? false, from: p.from,
        }));
        // And those of the last visit that are not made again yet, as they were.
        return [...this.coming, ...this.all.flatMap((p) => (p.kept && !p.ready && !p.lost ? [p.kept] : [])), ...there];
    }
    /** Those of the last visit. The holes they left are in the world already. */
    restore(all: readonly Kept[]): void {
        const some = all.filter(soundPiece).slice(0, MOST_PIECES);
        for (const kept of some) this.coming.add(kept);
        for (const kept of some) void this.warm().then(async () => {
            // The world is another by now.
            if (!this.coming.delete(kept)) return;
            const { shape } = kept, reach = Math.max(shape.radius, shape.end ?? 0) * (1 + (shape.rough ?? 0)) + Math.hypot(...(shape.to ?? [0, 0, 0]));
            const piece: Piece = { ...this.fresh(), kept, shape, fate: {}, up: unit(shape.at), way: [0, 0, 0], number: -1, spin: kept.spin };
            this.all.push(piece);
            await this.make(piece, kept.shapes, reach).catch((why: unknown) => { this.trouble = String((why as Error)?.stack ?? why); this.lose(piece); });
        }, () => { this.coming.delete(kept); });
    }
    /** Is one of the last visit still missing? */
    get starting(): boolean { return this.coming.size > 0 || this.all.some((p) => p.kept !== null && !p.ready && !p.lost); }

    /** What lies under a hand that points at piece `number`, or 0: at the world. */
    worked(number: number): Worked {
        const { edits } = this.scene, piece = number > 0 ? this.all.find((p) => p.view?.number === number && p.view.shown) : undefined;
        if (!piece) return { edits, into: (p) => p, way: (v) => v, deep: (p) => edits.deepAt(p) };
        const { shape } = piece, { pose, scene } = piece.view!, back = undo(pose.turn), under = (shape.deep ?? 0) + Math.hypot(...shape.at);
        return { edits: scene.edits, into: (p) => restOf(pose, p), way: (v) => turned(back, v), deep: (p) => Math.max(scene.edits.deepAt(p), under - Math.hypot(...p), 0) };
    }
    /** What is on its way anywhere, or has just come, where it is to be seen: a piece takes along what was asked for in it. `more`: what still waits to be handed in. */
    works(more: readonly { readonly on: Edits; readonly work: Work }[]): Work[] {
        const own = this.scene.edits, all = more.filter(({ on }) => on === own).map(({ work }) => work).concat(own.works.now);
        for (const { view } of this.all) if (view?.shown) {
            const { edits } = view.scene, { pose } = view, some = more.filter(({ on }) => on === edits).map(({ work }) => work).concat(edits.works.now);
            all.push(...some.map((work) => ({ ...work, at: placeOf(pose, work.at), to: turned(pose.turn, work.to) })));
        }
        return all;
    }
    /** Gives one that lies there a push. */
    push(number: number, way: Vec3): void {
        const piece = this.all.find((p) => p.view?.number === number && p.view.shown), tumble = piece?.tumble;
        if (!piece || !tumble) return;
        const pace = Math.sqrt(2 * PULL * 0.8 * tumble.what.reach), up = unit(tumble.at);
        this.wake(piece);
        tumble.age = 0.4;
        tumble.speed = plus(plus(tumble.speed, pace, up), 0.8 * pace, way);
        tumble.spin = plus(tumble.spin, 0.8 * pace / tumble.what.reach, cross(up, way));
    }

    /** What was dug in each piece that lies about. */
    get dug(): Edits[] { return this.all.filter((p) => p.view?.shown).map((p) => p.view!.scene.edits); }
    private get worlds(): Edits[] { return [this.scene.edits, ...this.dug]; }
    private get last(): number { return Math.max(...this.worlds.map((e) => e.last)); }
    private get again(): Edits | null {
        const next = this.worlds.filter((e) => e.again > 0).sort((a, b) => a.again - b.again)[0];
        return next && next.again > this.last ? next : null;
    }
    get canUndo(): boolean { return this.last > 0; }
    get canRedo(): boolean { return this.again !== null; }
    /** Takes back what was done last, in the world or in a piece. */
    undo(): void { const { last } = this; if (last > 0) this.worlds.find((e) => e.last === last)!.undo(); }
    redo(): void { this.again?.redo(); }

    /** The one that is missed least: out of the picture, or the smallest in it. */
    private least(ahead: Vec3): Piece | undefined {
        const seen = (p: Piece): number => { const at = p.view?.pose.at ?? p.shape.at, d = minus(at, this.eye), away = Math.hypot(...d), size = (p.what?.reach ?? p.shape.radius) / Math.max(away, 1e-3); return dot(unit(d), ahead) < 0.4 - size ? 0 : size; };
        return [...this.all].sort((a, b) => seen(a) - seen(b))[0];
    }

    private async make(piece: Piece, before: ArrayBuffer, reach: number): Promise<void> {
        const { small, loose } = await this.warm(), { renderer, gpu } = this;
        if (piece.lost) return;
        const ground = await buildGround(gpu, small.room, false, small);
        if (piece.lost) { ground.destroy(); return; }
        ground.edits.onSwap = () => { piece.stale = true; this.version++; };
        ground.loose(before, piece.shape);
        const all = renderer.loose ??= new Loose(gpu, loose), number = [1, 2, 3].find((n) => !all.pieces.some((p) => p.number === n))!;
        const view = new PieceView(gpu, ground, number, renderer.frameLayout);
        view.round = { middle: piece.shape.to ? plus(piece.shape.at, 0.5, piece.shape.to) : piece.shape.at, reach };
        view.heavy = 0.8 * piece.shape.radius;
        view.pose = this.home(piece);
        piece.view = view;
        all.add(view);
    }
    private home({ what, shape }: Piece): Pose { const middle = what?.middle ?? shape.at; return { rest: middle, at: middle, turn: [0, 0, 0, 1] }; }

    /** Once a frame, before it is drawn. */
    step(seconds: number, eye: Vec3, ahead: Vec3): void {
        const { edits } = this.scene;
        this.eye = eye;
        if (this.wish && this.warmed && !edits.busy) {
            if (this.all.length < MOST_PIECES) { const wish = this.wish; this.wish = null; this.begin(wish); }
            else if (!this.all.some((p) => p.leaves > 0)) { const one = this.least(ahead); if (one) one.leaves = 1e-6; }
        }
        for (const piece of [...this.all]) {
            const { view } = piece;
            if (piece.lost) { this.drop(piece); continue; }
            if (!view) continue;
            if (piece.leaves > 0) this.leave(piece, view, seconds, ahead);
            else if (!piece.ready) this.prepare(piece, view);
            // Taken back, and something else came after it: it will never be there again.
            else if (!view.shown && !edits.busy && !edits.canRedo) this.drop(piece);
            else if (view.shown) {
                if (piece.stale && !piece.weighing) this.weigh(piece, view);
                this.move(piece, view, seconds);
            }
        }
        // The card has its room back some time after the last one.
        const { loose } = this.renderer;
        this.idle = loose && this.all.length === 0 ? this.idle + 1 : 0;
        if (loose && this.idle > LEAVES) { this.renderer.loose = null; void this.gpu.device.queue.onSubmittedWorkDone().then(() => loose.destroy()); }
    }

    /** It is weighed once all of it is made. */
    private prepare(piece: Piece, view: PieceView): void {
        if (view.heard === piece.heard || piece.asked) return;
        piece.heard = view.heard;
        const { waiting, made } = view.scene.stats;
        piece.quiet = view.heard > 6 && waiting === 0 && made === piece.made ? piece.quiet + 1 : 0;
        piece.made = made;
        if (piece.kept && ++piece.waited > PATIENCE) { this.lose(piece); return; }
        if (piece.quiet >= QUIET && !piece.weighing) this.weigh(piece, view);
    }
    private weigh(piece: Piece, view: PieceView): void {
        const { middle, reach } = view.round, step = 2.12 * reach / (CUBE - 1), low = plus(middle, -step * (CUBE - 1) / 2, [1, 1, 1]);
        piece.weighing = true;
        piece.stale = false;
        void this.renderer.loose!.sound(view, low, step).then((far) => {
            piece.weighing = false;
            if (piece.lost) return;
            if (!far) { piece.stale = true; return; }
            piece.cube = new Cube(low, step, far);
            const what = weigh(piece.cube);
            if (!what) { this.trouble = 'There is no rock in it.'; this.lose(piece); return; }
            view.heavy = Math.cbrt(what.weight / 4.18879);
            const was = piece.ready ? view.pose : piece.kept?.pose ?? null, { kept } = piece, { tumble } = piece;
            // One that floats goes on turning round what was its middle.
            if (piece.what && piece.shape.radius > HEAVENLY) return;
            piece.what = what;
            view.pose = was ? { rest: what.middle, at: placeOf(was, what.middle), turn: was.turn } : this.home(piece);
            if (was) piece.tumble = onward(new Tumble(what, tumble?.speed ?? [0, 0, 0], tumble?.spin ?? [0, 0, 0], PULL), view.pose, Math.max(1, tumble?.age ?? 1));
            if (!piece.ready && kept) {
                piece.tumble!.rests = kept.rests;
                piece.age = kept.age;
                piece.from = kept.from;
                view.shown = true;
            }
            piece.ready = true;
            this.onChange?.();
        });
    }
    /** Makes room for another: down into the ground, or at once where nobody sees it. */
    private leave(piece: Piece, view: PieceView, seconds: number, ahead: Vec3): void {
        const d = minus(view.pose.at, this.eye), size = view.round.reach / Math.max(1e-3, Math.hypot(...d)), t = piece.leaves / SINKS;
        if (!view.shown || t >= 1 || dot(unit(d), ahead) < 0.4 - size) { this.drop(piece); this.onChange?.(); return; }
        const by = 2.3 * view.round.reach * 2 * t / SINKS;
        piece.leaves += seconds;
        view.pose = { ...view.pose, at: plus(view.pose.at, -by * seconds, unit(view.pose.at)) };
        view.speed = times(unit(view.pose.at), -by);
    }

    /** Something changed in the picture: `shown` shapes are there now. */
    private swapped(shown: number): void {
        for (const piece of this.all) {
            if (piece.kept && !piece.ready) continue;       // not made again yet, and its hole was there before
            const { view } = piece, out = piece.number < shown, now = out ? this.scene.edits.strokeOf(piece.number) : 0;
            // It was taken back, and this is the change that came in its place.
            if (now > 0 && now !== piece.stroke) { piece.lost = true; continue; }
            if (!view || !piece.ready) { if (out) piece.lost = true; continue; }
            if (out && !view.shown) {
                view.pose = this.home(piece);
                view.was = null;
                view.shown = true;
                piece.age = 0;
                piece.land = null;
                piece.tumble = null;
            } else if (!out && view.shown) { view.shown = false; view.speed = [0, 0, 0]; this.onGone?.(view.scene.edits); }
            // The ground it lies on may be gone.
            else if (piece.tumble?.rests) this.wake(piece);
        }
    }
    private wake(piece: Piece): void { const t = piece.tumble!; t.rests = false; t.age = Math.max(t.age, 1); piece.land = null; piece.since = AGAIN; }

    private move(piece: Piece, view: PieceView, seconds: number): void {
        const what = piece.what!, { shape, fate, up, way } = piece;
        piece.age += seconds;
        if (shape.radius > HEAVENLY) {
            // Up out of its hole, and there it stays and turns, once in some minutes.
            const t = Math.min(1, piece.age / RISES), high = t * t * t * (t * (6 * t - 15) + 10) * 1.7 * shape.radius, turn = about(unit(piece.spin), 0.012 * Math.max(0, piece.age - 0.4 * RISES) * Math.min(1, piece.age / RISES));
            view.pose = { rest: what.middle, at: plus(what.middle, high, up), turn };
            return;
        }
        if (!piece.tumble) {
            piece.tumble = new Tumble(what, fate.speed ?? plus(times(up, Math.sqrt(2 * PULL * THROWN * what.reach)), 0.75 * Math.sqrt(PULL * what.reach), way), piece.spin, PULL);
            piece.tumble.fits = fate.speed === undefined;
        }
        const { tumble } = piece;
        this.look(piece, tumble);
        // It hangs in its hole until it is known what lies round it.
        if (!piece.land || tumble.rests) { view.speed = [0, 0, 0]; return; }
        const others = this.all.filter((o) => o !== piece && o.view?.shown && o.cube && gap(o.view.pose.at, tumble.at) < what.reach + o.what!.reach);
        const land = piece.land;
        this.renderer.loose!.stirred++;
        tumble.step(seconds, others.length === 0 ? land : beside(land, others.map((o) => ({ cube: o.cube!, pose: o.view!.pose }))));
        view.pose = { rest: what.middle, at: [...tumble.at], turn: tumble.turn };
        view.speed = [...tumble.speed];
        if (tumble.rests) this.onChange?.();
    }

    /** Asks for the land round it, as far as it gets until the next answer is here. */
    private look(piece: Piece, tumble: Tumble): void {
        const away = gap(this.eye, tumble.at);
        // From nearer by the ground under it is finer, and lies a little higher or lower.
        if (tumble.rests) { if (away < 0.5 * piece.from) this.wake(piece); else return; }
        if (piece.asked || ++piece.since < AGAIN) return;
        piece.since = 0;
        const fast = Math.hypot(...tumble.speed), half = tumble.what.reach * 1.15 + fast * 0.14 + 0.03, step = 2 * half / (CUBE - 1), middle = plus(tumble.at, 0.07, tumble.speed);
        const low = plus(middle, -half, [1, 1, 1]);
        piece.asked = true;
        piece.from = away;
        void this.renderer.loose!.sound(null, low, step).then((far) => { piece.asked = false; if (far) piece.land = new Cube(low, step, far); });
    }

    /** Whoever stands or flies near a piece feels it too: what the card said of the ground is changed where a piece is nearer. */
    feel(from: Feet, heights: Float32Array, probes: Float32Array): void {
        const rocks = this.all.filter((p) => p.view?.shown && p.cube).map((p): Rock => {
            const { cube, what, view } = p, { pose } = view!, turned = turnedBy(pose);
            return { middle: pose.at, reach: what!.reach * 1.04, step: cube!.step, far: (q) => cube!.at(...restOf(pose, q)), out: (q) => { const n = cube!.out(...restOf(pose, q)); return n && turned(n); } };
        });
        if (rocks.length > 0) feel(rocks, from, this.eye, asking(from), heights, probes);
    }

    private lose(piece: Piece): void { piece.lost = true; this.drop(piece); }
    private drop(piece: Piece): void {
        const i = this.all.indexOf(piece);
        piece.lost = true;
        if (i >= 0) this.all.splice(i, 1);
        const { view } = piece;
        if (!view) return;
        piece.view = null;
        this.onGone?.(view.scene.edits);
        this.renderer.loose?.remove(view);
        void this.gpu.device.queue.onSubmittedWorkDone().then(() => { view.scene.destroy(); view.destroy(); });
    }
    /** They are out of the picture, and stay as they are, until what this gives is called. */
    aside(): () => void {
        const { loose } = this.renderer, { onSwap, onForget } = this.scene.edits;
        this.renderer.loose = this.scene.edits.onSwap = this.scene.edits.onForget = null;
        return () => { this.renderer.loose = loose; Object.assign(this.scene.edits, { onSwap, onForget }); };
    }
    /** None any more. */
    clear(): void { this.wish = null; this.coming.clear(); for (const piece of [...this.all]) this.drop(piece); }
}

/** One that lies or moves already. */
function onward(tumble: Tumble, { at, turn }: { at: Vec3; turn: Turn }, age: number): Tumble { tumble.at = [...at]; tumble.turn = turn; tumble.age = age; return tumble; }

/** Which way a direction of a piece goes in the world. */
const turnedBy = ({ turn }: Pose): ((n: Vec3) => Vec3) => (n) => turned(turn, n);

/** The land and other pieces, as one. */
function beside(land: Cube, others: readonly { cube: Cube; pose: Pose }[]): { at(x: number, y: number, z: number): number; out(x: number, y: number, z: number): Vec3 | null } {
    const nearest = (x: number, y: number, z: number): { far: number; of: { cube: Cube; pose: Pose } | null } => {
        let far = land.at(x, y, z), of: { cube: Cube; pose: Pose } | null = null;
        for (const other of others) { const there = other.cube.at(...restOf(other.pose, [x, y, z])); if (there < far) { far = there; of = other; } }
        return { far, of };
    };
    return {
        at: (x, y, z) => nearest(x, y, z).far,
        out: (x, y, z) => {
            const { of } = nearest(x, y, z);
            if (!of) return land.out(x, y, z);
            const n = of.cube.out(...restOf(of.pose, [x, y, z]));
            return n && turnedBy(of.pose)(n);
        },
    };
}
