/**
 * WHY: pieces that have come loose from the world, in the picture. Each is a ground of its own, small (src/world/ground.ts), which knows nothing of having moved: it is drawn where it was cut out, as seen by
 * an eye that has moved the other way. So a piece shows all the detail that ground does, up to the last pebble, and the splats of both go into one picture, where the nearest wins.
 *
 * What it takes beside that: its own record of the frame (`Frame`, common.wgsl), what stands on its pixels for shade.wgsl (piece-paint.wgsl), and for the upscaler how it has moved (bodies.wgsl). And for whoever lets
 * it fall, how far the rock is round it (piece-solid.wgsl). Its shadow it throws as the land does: it is drawn into the same view from the sun (sun-map.ts).
 */
import type { Vec3, View } from '../camera.ts';
import { axesOf, type Turn } from '../turn.ts';
import { dot, minus } from '../vectors.ts';
import type { Ground } from '../world/ground.ts';
import { CUBE } from '../world/tumble.ts';
import type { Gpu } from './device.ts';
import { COUNT_BYTES, WIDE_BYTES, WORK_BYTES } from './frame-answers.ts';
import type { Programs } from './frame-programs.ts';
import { Records, constant, structLayout, type Layout } from './layout.ts';
import { bind, computeProgram, shaderText, type Resource } from './programs.ts';
import type { Moving } from './sun-map.ts';

const bodies = shaderText('bodies');
export const MOST_PIECES = constant(bodies, 'BODIES');
const CUBE_BYTES = CUBE ** 3 * 4;
const PAINTED = 29;             // its binding in shade.wgsl; the bodies follow

/** Where a piece is: the place `rest` of the world it was cut out of lies at `at` now, and all of it is turned round that. */
export interface Pose { readonly rest: Vec3; readonly at: Vec3; readonly turn: Turn }
export const placeOf = ({ rest, at, turn }: Pose, p: Vec3): Vec3 => { const d = minus(p, rest), [a, b, c] = columns(turn); return [0, 1, 2].map((k) => at[k]! + a[k]! * d[0] + b[k]! * d[1] + c[k]! * d[2]) as Vec3; };
/** And back: which place of the world it came from is at `p` now. */
export const restOf = ({ rest, at, turn }: Pose, p: Vec3): Vec3 => { const d = minus(p, at), [a, b, c] = columns(turn); return [rest[0] + dot(a, d), rest[1] + dot(b, d), rest[2] + dot(c, d)]; };
const columns = (q: Turn): [Vec3, Vec3, Vec3] => { const { right, up, ahead } = axesOf(q); return [right, up, [-ahead[0], -ahead[1], -ahead[2]]]; };

export interface LooseProgram { shade: GPUComputePipeline; paint: GPUComputePipeline; solid: GPUComputePipeline }
const looseOf = new WeakMap<GPUDevice, Promise<LooseProgram>>();
/** The same for whoever asks again: a start has them made, and a piece that comes loose takes them. */
export function loosePrograms(gpu: Gpu): Promise<LooseProgram> {
    let made = looseOf.get(gpu.device);
    if (!made) looseOf.set(gpu.device, made = askLoose(gpu));
    return made;
}
async function askLoose(gpu: Gpu): Promise<LooseProgram> {
    const [shade, paint, solid] = await Promise.all([
        computeProgram(gpu, 'shade', { pieces: true }), computeProgram(gpu, 'piece-paint'),
        computeProgram(gpu, 'piece-solid'),
    ]);
    return { shade, paint, solid };
}

/** What the renderer lends: all of it is anew when the picture has another size. */
export interface Lent {
    readonly programs: Programs; readonly width: number; readonly height: number;
    readonly seen: GPUBuffer; readonly hull: GPUTextureView; readonly least: GPUTextureView; readonly snowed: GPUTextureView;
    readonly blocks: GPUBuffer; readonly inPicture: GPUBuffer; readonly wide: GPUBuffer; readonly noneWide: GPUBuffer; readonly ties: GPUBuffer | null;
}
type Named = (label: string) => GPUComputePassDescriptor;

/** One piece on the card. */
export class PieceView {
    readonly scene: Ground;
    /** 1 to `MOST_PIECES`. */
    readonly number: number;
    shown = false;
    pose: Pose = { rest: [0, 0, 0], at: [0, 0, 0], turn: [0, 0, 0, 1] };
    /** Metres a second, of its middle. */
    speed: Vec3 = [0, 0, 0];
    /** A ball round all of it, where it was cut out, and the radius of one that weighs as much. */
    round: { middle: Vec3; reach: number } = { middle: [0, 0, 0], reach: 1 };
    heavy = 1;
    /** As it was in the last picture that was kept. */
    was: { pose: Pose; eye: Vec3 } | null = null;
    /** Answers that have come since it was begun. */
    heard = 0;

    readonly record: Records;
    readonly uniform: GPUBuffer; readonly drawing: GPUBuffer; readonly sight: GPUBuffer;
    private readonly backs: { buffer: GPUBuffer; busy: boolean }[];
    private readonly gpu: Gpu;
    /** How its ground is cut for the picture, and with whose lists. */
    show: { readonly by: { program: GPUComputePipeline; group: GPUBindGroup }; readonly blocks: GPUBuffer; readonly inPicture: GPUBuffer } | null = null;
    groups: { finish: GPUBindGroup; hull: GPUBindGroup; pick: GPUBindGroup; picked: GPUBindGroup; splat: GPUBindGroup; wide: GPUBindGroup; snow: GPUBindGroup; paint: GPUBindGroup } | null = null;

    constructor(gpu: Gpu, scene: Ground, number: number, frame: Layout) {
        this.gpu = gpu;
        this.scene = scene;
        this.number = number;
        this.record = new Records(frame);
        const { STORAGE, UNIFORM, INDIRECT, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage;
        const own = (label: string, size: number, usage: number): GPUBuffer => gpu.device.createBuffer({ label: `${label} of a piece`, size, usage });
        this.uniform = own('frame', frame.size, UNIFORM | COPY_DST);
        this.drawing = own('drawing', WORK_BYTES + (scene.pageCount + scene.chunkCount) * 8, STORAGE | INDIRECT | COPY_DST | COPY_SRC);
        this.sight = own('sight', scene.pageCount * 8, STORAGE);
        this.backs = Array.from({ length: 4 }, () => ({ buffer: own('counts', COUNT_BYTES, MAP_READ | COPY_DST), busy: false }));
    }

    /** Its record of this frame: that of the world, as seen from before the piece, and what is the piece's own. */
    tell(main: Records, view: View): void {
        const { record: r, scene, pose, gpu } = this, [a, b, c] = columns(pose.turn), back = (v: Vec3): Vec3 => [dot(a, v), dot(b, v), dot(c, v)];
        new Uint8Array(r.bytes).set(new Uint8Array(main.bytes));
        const eye = restOf(pose, view.eye), whole = eye.map((v) => Math.max(-2e9, Math.min(2e9, Math.floor(v / scene.unit))));
        const turned = (field: string): Vec3 => { const f = r.layout.fields[field]!, o = f.offset / 4; return back([main.f32[o]!, main.f32[o + 1]!, main.f32[o + 2]!]); };
        r.set('eye_at', whole);
        r.set('eye_rest', eye.map((v, k) => v - whole[k]! * scene.unit));
        r.set('middle', eye.map((v) => -v));
        for (const name of ['sun', 'feet', 'down', 'course', 'soon', 'soon_ahead']) r.set(name, turned(name));
        r.set('right', back(view.right)); r.set('up', back(view.up)); r.set('ahead', back(view.ahead));
        const o = r.layout.fields['speed']!.offset / 4;
        r.set('speed', back([main.f32[o]! - this.speed[0], main.f32[o + 1]! - this.speed[1], main.f32[o + 2]! - this.speed[2]]));
        r.set('pages', scene.pageCount);
        r.set('chunks', scene.chunkCount);
        r.set('budget', scene.most);
        r.set('mark', this.number << 28);
        r.set('begins', scene.edits.begins);
        gpu.device.queue.writeBuffer(this.uniform, 0, r.bytes);
    }

    /** Its record for those who look at it from outside: `Body`, bodies.wgsl. */
    body(into: Records, view: View, eyeWas: Vec3): void {
        const k = this.number - 1, { pose, was } = this;
        into.set('radius', this.shown ? this.heavy : 0, k);
        into.set('ball', minus(pose.at, view.eye), k);
        // From where a place of it is now to where that was: back into the piece, and out again as it lay then.
        const before = was?.pose ?? pose, at = (p: Vec3): Vec3 => minus(placeOf(before, restOf(pose, p)), eyeWas), zero = at(view.eye), rows = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map((e) => turnedFrom(pose, before, e));
        (['was_x', 'was_y', 'was_z'] as const).forEach((name, i) => into.set(name, [rows[0]![i]!, rows[1]![i]!, rows[2]![i]!, zero[i]!], k));
    }
    /** And for the sun's view of the world. */
    get moving(): Moving {
        const { scene, uniform, pose, round } = this, [a, b, c] = columns(pose.turn);
        return { scene, uniform, middle: placeOf(pose, round.middle), reach: round.reach, back: (v) => [dot(a, v), dot(b, v), dot(c, v)] };
    }

    /** How much there is of it and how much is still to be made, some frames later. */
    ask(encoder: GPUCommandEncoder): void {
        const back = this.backs.find((b) => !b.busy), { counts } = this.scene;
        if (!back || !counts) return;
        encoder.copyBufferToBuffer(counts.buffer, 0, back.buffer, 0, COUNT_BYTES);
        back.busy = true;
        queueMicrotask(() => { back.buffer.mapAsync(GPUMapMode.READ).then(() => {
            this.scene.hear?.(back.buffer.getMappedRange(), 0);
            this.heard++;
            back.buffer.unmap();
            back.busy = false;
        }, () => { back.busy = false; }); });
    }

    destroy(): void { for (const buffer of [this.uniform, this.drawing, this.sight, ...this.backs.map((b) => b.buffer)]) buffer.destroy(); }
}
/** A direction of the world as it was when the piece lay otherwise, if it goes with the piece. */
const turnedFrom = (now: Pose, was: Pose, v: Vec3): Vec3 => { const [a, b, c] = columns(now.turn), [d, e, f] = columns(was.turn), l = [dot(a, v), dot(b, v), dot(c, v)]; return [0, 1, 2].map((k) => d[k]! * l[0]! + e[k]! * l[1]! + f[k]! * l[2]!) as Vec3; };

/** Of the renderer, and of the ground of the world. */
interface Land { readonly uniform: GPUBuffer; readonly nodes: GPUBuffer; readonly field: GPUBuffer; readonly blocks: GPUBuffer; readonly inPicture: GPUBuffer }
interface Sounding { readonly piece: PieceView | null; readonly low: Vec3; readonly step: number; readonly hear: (far: Float32Array | null) => void }

export class Loose {
    readonly pieces: PieceView[] = [];
    readonly bodies: GPUBuffer;
    private readonly gpu: Gpu;
    readonly programs: LooseProgram;
    private readonly record = new Records(structLayout(bodies, 'Body'), MOST_PIECES);
    /** Counts the frames in which one of them moved: whoever stands on it must ask anew where the ground is. */
    stirred = 0;
    private painted: GPUTexture | null = null;
    private lent: Lent | null = null;
    private readonly asked: Sounding[] = [];
    private readonly sounders: { cube: GPUBuffer; answers: GPUBuffer; back: GPUBuffer; busy: boolean }[] = [];

    constructor(gpu: Gpu, programs: LooseProgram) {
        this.gpu = gpu;
        this.programs = programs;
        this.bodies = gpu.device.createBuffer({ label: 'bodies', size: this.record.bytes.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    }

    get any(): boolean { return this.pieces.some((piece) => piece.shown); }

    lend(lent: Lent): void {
        if (!this.painted || this.painted.width !== lent.width || this.painted.height !== lent.height) {
            this.painted?.destroy();
            this.painted = this.gpu.device.createTexture({ label: 'what is on pieces', size: [lent.width, lent.height], format: 'rgba32uint', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING });
        }
        this.lent = lent;
        for (const piece of this.pieces) piece.groups = null;
    }
    /** For shade.wgsl, after `shaded`: what it binds without pieces. */
    shadeGroup(shaded: readonly Resource[]): GPUBindGroup {
        if (shaded.length !== PAINTED) throw new Error('shade binds other things now');
        return bind(this.gpu, this.programs.shade, ...shaded, this.painted!.createView(), this.bodies);
    }

    add(piece: PieceView): void { this.pieces.push(piece); }
    remove(piece: PieceView): void { const i = this.pieces.indexOf(piece); if (i >= 0) this.pieces.splice(i, 1); }

    /** How far the nearest rock is at the points of a cube: of the land, or of a piece as it lay in the world. `low`: its lowest corner. Null: somebody asks for too much at once. */
    sound(piece: PieceView | null, low: Vec3, step: number): Promise<Float32Array | null> { return new Promise((hear) => { this.asked.push({ piece, low, step, hear }); }); }

    /** After the ground of the world is chosen and made: that of the pieces. */
    build(encoder: GPUCommandEncoder, named: Named, main: Records, view: View, land: Land): void {
        for (const piece of this.pieces) {
            piece.tell(main, view);
            const { blocks, inPicture } = land, { uniform, drawing, sight } = piece;
            if (piece.show?.blocks !== blocks || piece.show.inPicture !== inPicture) piece.show = { by: piece.scene.attach!({ uniform, drawing, blocks, inPicture, sight }), blocks, inPicture };
            // What was dug in it has nothing else to wait for.
            const { change } = piece.scene;
            if (change?.ready) change.go();
            piece.scene.prepare?.(encoder, named);
            piece.ask(encoder);
        }
        for (const wish of this.asked.splice(0)) this.answer(encoder, named, wish, view, land);
    }
    /** And what else they need to be drawn. */
    prepare(view: View, eyeWas: Vec3): void {
        for (const piece of this.pieces) if (!piece.groups) this.bind(piece);
        for (let k = 0; k < MOST_PIECES; k++) this.record.set('radius', 0, k);
        for (const piece of this.pieces) { piece.body(this.record, view, eyeWas); piece.was = { pose: piece.pose, eye: [...view.eye] }; }
        this.gpu.device.queue.writeBuffer(this.bodies, 0, this.record.bytes);
    }

    private answer(encoder: GPUCommandEncoder, named: Named, { piece, low, step, hear }: Sounding, view: View, land: Land): void {
        const { device } = this.gpu, { STORAGE, UNIFORM, COPY_SRC, COPY_DST, MAP_READ } = GPUBufferUsage;
        let own = this.sounders.find((s) => !s.busy);
        if (!own) {
            if (this.sounders.length >= 8) { hear(null); return; }
            own = {
                busy: false, cube: device.createBuffer({ label: 'cube', size: 16, usage: UNIFORM | COPY_DST }),
                answers: device.createBuffer({ label: 'how far the rock is', size: CUBE_BYTES, usage: STORAGE | COPY_SRC }), back: device.createBuffer({ size: CUBE_BYTES, usage: MAP_READ | COPY_DST }),
            };
            this.sounders.push(own);
        }
        const { cube, answers, back } = own, ground = piece?.scene.ground ?? land, uniform = piece?.uniform ?? land.uniform, it = own;
        it.busy = true;
        device.queue.writeBuffer(cube, 0, new Float32Array([...minus(low, piece ? restOf(piece.pose, view.eye) : view.eye), step]));
        const pass = encoder.beginComputePass(named('pieces'));
        pass.setPipeline(this.programs.solid);
        pass.setBindGroup(0, bind(this.gpu, this.programs.solid, uniform, ground.nodes, ground.field, cube, answers));
        pass.dispatchWorkgroups(64, Math.ceil(CUBE ** 3 / 4096));
        pass.end();
        encoder.copyBufferToBuffer(answers, 0, back, 0, CUBE_BYTES);
        queueMicrotask(() => { back.mapAsync(GPUMapMode.READ).then(() => {
            const far = new Float32Array(back.getMappedRange().slice(0));
            back.unmap();
            it.busy = false;
            hear(far);
        }, () => { it.busy = false; hear(null); }); });
    }

    private bind(piece: PieceView): void {
        const { gpu, lent, programs } = this, { scene, uniform, drawing } = piece;
        if (!lent) return;
        const p = lent.programs, { seen, blocks, inPicture, wide, hull: solid, least, ties, snowed } = lent;
        piece.groups = {
            finish: bind(gpu, p.finish, null, null, drawing, inPicture),
            hull: bind(gpu, p.hull, uniform, scene.pages, blocks),
            pick: bind(gpu, p.pick, uniform, null, null, null, null, null, least, scene.pages, inPicture, scene.table, drawing),
            picked: bind(gpu, p.picked, null, null, null, null, null, null, null, null, null, null, drawing),
            splat: bind(gpu, p.splat, uniform, scene.pages, drawing, scene.place, scene.look, seen, solid, wide, null, ties),
            wide: bind(gpu, p.wide, uniform, scene.pages, drawing, scene.table, scene.place, scene.look, wide, seen, solid, ties),
            snow: bind(gpu, p.snow, uniform, seen, scene.look, scene.pages, scene.place, scene.table, drawing, snowed),
            paint: bind(gpu, programs.paint, uniform, seen, scene.look, scene.pages, scene.place, scene.table, drawing, this.painted!.createView()),
        };
    }

    /** After the splats of the world, and before anybody asks who has a pixel. */
    splats(encoder: GPUCommandEncoder, named: Named, timed: (label: string) => object): void {
        const { lent } = this;
        if (!lent) return;
        const p = lent.programs;
        for (const { shown, groups: g, show, drawing, scene } of this.pieces) {
            if (!shown || !g || !show) continue;
            encoder.clearBuffer(drawing, 0, WORK_BYTES);
            encoder.copyBufferToBuffer(lent.noneWide, 0, lent.wide, 0, WIDE_BYTES);
            const cut = encoder.beginComputePass(named('pieces'));
            cut.setPipeline(show.by.program);
            cut.setBindGroup(0, show.by.group);
            cut.dispatchWorkgroups(Math.ceil(scene.pageCount / 64));
            cut.setPipeline(p.finish);
            cut.setBindGroup(0, g.finish);
            cut.dispatchWorkgroups(1);
            cut.end();
            const hull = encoder.beginRenderPass({ label: 'pieces', ...timed('pieces'), colorAttachments: [], depthStencilAttachment: { view: lent.hull, depthLoadOp: 'load', depthStoreOp: 'store' } });
            hull.setPipeline(p.hull);
            hull.setBindGroup(0, g.hull);
            hull.drawIndirect(drawing, 24);
            hull.end();
            const splat = encoder.beginComputePass(named('pieces'));
            splat.setPipeline(p.pick);
            splat.setBindGroup(0, g.pick);
            splat.dispatchWorkgroupsIndirect(lent.inPicture, 0);
            splat.setPipeline(p.picked);
            splat.setBindGroup(0, g.picked);
            splat.dispatchWorkgroups(1);
            splat.setPipeline(p.splat);
            splat.setBindGroup(0, g.splat);
            splat.dispatchWorkgroupsIndirect(drawing, 0);
            splat.end();
            const wide = encoder.beginRenderPass({ label: 'pieces', ...timed('pieces'), colorAttachments: [], depthStencilAttachment: { view: lent.hull, depthReadOnly: true } });
            wide.setPipeline(p.wide);
            wide.setBindGroup(0, g.wide);
            wide.drawIndirect(lent.wide, 0);
            wide.end();
        }
    }
    /** What shade must know of each of their pixels. */
    paint(encoder: GPUCommandEncoder, named: Named, snow: boolean): void {
        const { lent, programs } = this;
        if (!lent) return;
        const across = Math.ceil(lent.width / 8), rows = Math.ceil(lent.height / 8);
        const pass = encoder.beginComputePass(named('pieces'));
        for (const { shown, groups: g } of this.pieces) {
            if (!shown || !g) continue;
            if (snow) { pass.setPipeline(lent.programs.snow); pass.setBindGroup(0, g.snow); pass.dispatchWorkgroups(across, rows); }
            pass.setPipeline(programs.paint);
            pass.setBindGroup(0, g.paint);
            pass.dispatchWorkgroups(across, rows);
        }
        pass.end();
    }

    destroy(): void {
        for (const s of this.sounders) { s.cube.destroy(); s.answers.destroy(); s.back.destroy(); }
        for (const old of [this.bodies, this.painted]) old?.destroy();
    }
}
