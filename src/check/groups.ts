/**
 * WHY: a store that a shader uses and that its group does not hold, or one that it holds and the shader does not use: the browser refuses the group, and every frame that has it in it. Nothing in the text of
 * either side is wrong, so nobody saw it before a run on a card, and the ground was gone for a night. Here the real code records its frames on a card that only pretends (stand-in.ts), in a second.
 */
import { Camera, type Vec3 } from '../camera.ts';
import { Renderer } from '../gpu/frame.ts';
import { buildMarbles, marbleField } from '../scene/marbles.ts';
import { along, unit } from '../vectors.ts';
import type { Gpu } from '../gpu/device.ts';
import { buildGround, RADIUS, roomOf, type Ground } from '../world/ground.ts';
import { Pieces, soundPiece } from '../world/pieces.ts';
import { VISITS } from '../world/places.ts';
import { packed } from '../world/shapes.ts';
import type { Check } from './hands.ts';
import { standIn, type StandIn } from './stand-in.ts';
import { must } from './tools.ts';

/** Startup, terrain, weather, resizing, pop meter, digging, a piece that breaks out, and marbles. */
async function everything(card: StandIn): Promise<void> {
    const { gpu, target } = card, renderer = new Renderer(gpu, 'bgra8unorm'), camera = new Camera(), { look } = renderer;
    const place = VISITS.granite, up = unit(place.at), aside: Vec3 = [-up[2], 0, up[0]];
    let gone = 0;
    const eye = (): Vec3 => up.map((v, k) => v * (place.survey.ground + 300) + aside[k]! * gone) as Vec3;
    const frames = async (many: number, pace: number, onto: GPUTextureView | null = target.createView()): Promise<void> => {
        for (let i = 0; i < many; i++) {
            gone += pace;
            camera.look(eye(), eye().map((v, k) => v + aside[k]! - 0.3 * up[k]!) as Vec3);
            renderer.feet = { at: eye(), down: up.map((v) => -v) as Vec3, course: aside, arc: pace / RADIUS };
            renderer.frame(camera.view(), onto);
            await new Promise((done) => { setTimeout(done); });         // what was asked for has come
        }
    };
    camera.round = renderer.round = true;
    look.sun = unit(along(up, 1, aside, 0.6));
    const ground = await buildGround(gpu, roomOf(0.1));
    await renderer.lay(ground);
    camera.look(eye(), [0, 0, 0]);
    renderer.feet = { at: eye(), down: up.map((v) => -v) as Vec3 };
    renderer.buildStep(camera.view());
    await renderer.setScene(ground);
    renderer.resize(320, 180, 640, 360);
    await frames(4, 1);
    await frames(60, 3);
    renderer.snow.more = 0.7;
    await frames(2, 3);
    renderer.snow.more = 0;
    look.upscale = false;
    look.pops = true;
    renderer.resize(400, 300);
    await frames(6, 3);
    look.pops = false;
    await frames(3, 3, null);
    // Check plain light and edits to rock.
    await frames(3, 3);
    look.plain = true;
    ground.rocks({ breaks: 0.5 });
    await frames(2, 3);
    look.plain = false;
    look.upscale = true;
    await frames(2, 3);
    renderer.bite.timber = ground.timber;
    // Straight ahead: what is out of view is not drawn.
    renderer.bite.mark = { at: eye().map((v, k) => v + 300 * aside[k]! - 90 * up[k]!) as Vec3, radius: 40, kind: 0, first: 0, seed: 1, doing: 'dig' };
    renderer.glow.works = [{ at: renderer.bite.mark.at, to: [0, 0, 0], radius: 40, end: 40, digs: true, since: performance.now(), done: 0 }];
    await digging(gpu, renderer, ground, eye, () => frames(1, 0));
    renderer.bite.mark = null;
    renderer.glow.works = [];
    // A stone on its way: its line, and where it will hit.
    await renderer.tools();
    renderer.lines.all = [{ from: eye(), to: [0, 0, 0], sure: 0, sureTo: 1, wide: 2 }];
    let met = 0;
    must(renderer.strikes.ask([{ from: eye(), way: up.map((v) => -v) as Vec3, last: 1e6, wide: 10, far: 10, up, side: aside }], (all) => { met = all.length; }), 'nobody may ask where a stone falls');
    await frames(8, 0);
    must(met === 1, 'whoever asks where a stone falls hears nothing');
    renderer.lines.all = [];
    const marbles = await buildMarbles(gpu, marbleField(20000));
    camera.round = renderer.round = false;
    await renderer.setScene(marbles);
    ground.destroy();
    camera.look([0, 5, -20], [0, 0, 0]);
    renderer.feet = null;
    for (let i = 0; i < 3; i++) renderer.frame(camera.view(), target.createView());
    marbles.destroy();
}

/** The ground is dug, a piece breaks out of it, is dug in itself, goes back and comes again; and a long list of holes is tidied and thinned out. The pretended card says nothing of new ground, so it is said for it. */
async function digging(gpu: Gpu, renderer: Renderer, ground: Ground, eye: () => Vec3, frame: () => Promise<void>): Promise<void> {
    const { edits } = ground, pieces = new Pieces(gpu, renderer, ground), at = (deep: number): Vec3 => { const p = eye(), l = Math.hypot(...p); return p.map((v) => v * (1 - (300 + deep) / l)) as Vec3; };
    const until = async (what: string, done: () => boolean, most = 200): Promise<void> => {
        for (let k = 0; k < most; k++) {
            if (done()) return;
            for (const world of [edits, ...pieces.dug]) for (let stamp = 1; stamp < 80; stamp++) world.hear(stamp << 20);
            pieces.step(1 / 60, eye(), [0, 0, 1]);
            await frame();
            edits.done();
        }
        throw new Error(`${what} never came${pieces.trouble && `: ${pieces.trouble}`}`);
    };
    edits.add([{ at: at(0), radius: 3 }, { at: at(1), radius: 2, ground: true }]);
    await until('a hole', () => !edits.busy);
    must(edits.closing(at(1)) === 0, 'ground that came long ago lifts whoever is there');
    // Two at work at a time, as a rain and a hand: each has strokes of its own.
    const rain = edits.add([{ at: at(20), radius: 1 }]), own = edits.add([{ at: at(24), radius: 1 }]);
    must(own !== rain && edits.add([{ at: at(28), radius: 1 }], rain) === rain, 'one goes on with the stroke of the other');
    await until('three more', () => !edits.busy);
    edits.undo();
    await until('the last of the rain back', () => !edits.busy);
    must(edits.last === own && edits.count === 4, `after one was taken back ${edits.count} of 4 are there`);
    must(edits.add([{ at: at(28), radius: 1 }], rain) !== rain, 'it goes on with a stroke that was taken back');
    await until('another', () => !edits.busy);
    for (let k = 0; k < 3; k++) edits.undo();
    await until('all three back', () => !edits.busy);
    await pieces.warm();
    pieces.free({ at: at(1), radius: 5, rough: 0.3 });
    await until('a piece', () => pieces.count === 1 && !edits.busy);
    for (let k = 0; k < 6; k++) { pieces.step(1 / 60, eye(), [0, 0, 1]); await frame(); }
    const on = pieces.worked(1);
    must(on.edits !== edits, 'a hand that points at a piece digs in the land');
    on.edits.add([{ at: at(0), radius: 1 }]);
    await until('a hole in a piece', () => !on.edits.busy);
    pieces.undo();
    await until('that taken back', () => !on.edits.busy);
    pieces.undo();
    await until('the piece back in its hole', () => pieces.count === 0 && !edits.busy);
    pieces.redo();
    await until('the piece out again', () => pieces.count === 1 && !edits.busy);
    const kept = pieces.written();
    must(kept.length === 1 && kept.every(soundPiece), 'the piece is not written down');
    pieces.clear();
    // Some time after the last of them all that was made for them is let go. What comes then must not be shown with what is gone.
    for (let k = 0; k < 5000 && renderer.loose; k++) pieces.step(1 / 60, eye(), [0, 0, 1]);
    must(!renderer.loose, 'the room of pieces that are gone is never given back');
    await frame();
    pieces.restore(kept);
    await until('the piece of the last visit', () => pieces.count === 1);
    for (let k = 0; k < 4; k++) { pieces.step(1 / 60, eye(), [0, 0, 1]); await frame(); }
    pieces.clear();
    for (let k = 0; k < 36; k++) edits.add([{ at: at(k), radius: 1 }]);
    await until('many strokes', () => !edits.busy);
    ground.shaped(packed(Array.from({ length: 4200 }, (_, k) => ({ at: at(k), radius: 2 }))));
    for (let k = 0; k < 90; k++) await frame();
    // So many lie in one place that some of them no longer do anything.
    edits.add([{ at: at(0), radius: 3 }]);
    await until('one more hole', () => !edits.busy);
    edits.table.crowd = 1;
    for (let k = 0; k < 4; k++) await frame();
    // One that is wide enough for the sun to look at the world from its own side (sun-map.ts).
    edits.add([{ at: at(0), radius: 4e5 }]);
    await until('a great hole', () => !edits.busy);
    must(ground.greats?.count === 1, 'nobody sees that a great hole is one');
    for (let k = 0; k < 24; k++) await frame();
}

/** Five things that it uses, one of them in a function further down; and one that nobody does, for there the name means something else. */
const SMALL = `struct Few { a : f32, b : vec3f }
@group(0) @binding(0) var<uniform> few : Few;
@group(0) @binding(1) var<storage, read> had : array<u32>;
@group(0) @binding(2) var<storage, read_write> has : array<u32>;
@group(0) @binding(3) var seen : texture_2d<f32>;
@group(0) @binding(4) var drawn : texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var nobodys : sampler;
@compute @workgroup_size(1) fn main() { let nobodys = few.a; if (nobodys > 0.0) { deeper(); } }
fn deeper() { has[0] = had[0]; textureStore(drawn, vec2i(0), textureLoad(seen, vec2i(0), 0)); }`;

export async function groupChecks(check: Check): Promise<void> {
    await check('Every group holds what its program uses, and nothing else', async () => {
        // First that it sees what it should: one group that is right, and each way to spoil it.
        const { gpu: { device }, faults } = standIn(), { UNIFORM, STORAGE } = GPUBufferUsage, { STORAGE_BINDING, TEXTURE_BINDING } = GPUTextureUsage;
        const module = device.createShaderModule({ label: 'made', code: SMALL }), layout = (await device.createComputePipelineAsync({ label: 'made', layout: 'auto', compute: { module, entryPoint: 'main' } })).getBindGroupLayout(0);
        const store = (size: number, usage: number) => ({ buffer: device.createBuffer({ size, usage }) }), picture = (format: GPUTextureFormat, usage: number): GPUTexture => device.createTexture({ size: [8, 8, 2], format, usage });
        const both = picture('rgba16float', STORAGE_BINDING | TEXTURE_BINDING), layer = (of: GPUTexture, baseArrayLayer: number): GPUTextureView => of.createView({ dimension: '2d', baseArrayLayer });
        const right: Record<number, GPUBindingResource> = { 0: store(32, UNIFORM), 1: store(4, STORAGE), 2: store(4, STORAGE), 3: layer(both, 0), 4: layer(both, 1) };
        const wrong: Record<string, Record<number, GPUBindingResource | null>> = {
            'one that is missing': { 1: null }, 'one that nobody uses': { 5: device.createSampler() }, 'a store for figures': { 0: store(32, STORAGE) }, 'too few figures': { 0: store(16, UNIFORM) }, 'a store read and written': { 2: right[1]! },
            'a layer read and written': { 4: right[3]! }, 'another format': { 4: layer(picture('rg32uint', STORAGE_BINDING), 0) }, 'a picture to write that is read': { 3: layer(picture('rgba16float', STORAGE_BINDING), 0) }, 'all layers for one': { 3: picture('rgba16float', TEXTURE_BINDING).createView() },
        };
        const heard = (change: Record<number, GPUBindingResource | null>): string[] => {
            faults.clear();
            device.createBindGroup({ layout, entries: Object.entries({ ...right, ...change }).flatMap(([binding, resource]) => (resource ? [{ binding: Number(binding), resource }] : [])) });
            return [...faults];
        };
        must(heard({}).length === 0, `it finds fault with a group that is right: ${heard({}).join('; ')}`);
        for (const [what, change] of Object.entries(wrong)) must(heard(change).length === 1, `${what}: ${heard(change).join('; ') || 'nothing is said of it'}`);

        const said: string[] = [];
        for (const narrow of [false, true]) {
            const card = standIn(narrow);
            await everything(card);
            must(card.faults.size === 0, `${card.faults.size} things a card would refuse: ${[...card.faults].slice(0, 5).join('; ')}`);
            const idle = card.programs.filter((p) => p.runs === 0).map((p) => p.name);
            must(idle.length === 0, `never run here, so nobody knows of them: ${idle.join(', ')}`);
            said.push(`${card.programs.length} programs${narrow ? ' on a card without atomics of 64 bits' : ''}, run ${card.programs.reduce((sum, p) => sum + p.runs, 0)} times`);
        }
        return said.join('; ');
    });
}
