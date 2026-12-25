/**
 * WHY: prices the grounds of grounds.wgsl where they lie: the making of a place from nothing, then standing in it,
 * turning and walking. Each arm is a store of its own with the kinds switched on or off before its shaders are made, in the
 * order off, on, on, off, so a card that warms up or slows down shows as a difference between two equal arms.
 *
 * `room=1.6` gives the store another size: past 82 % full it lets ground behind the eye go, and more comes late.
 * `hz=144` walks at that many frames a second, 60 unless said. The site `slab` is jointed rock in the hills.
 * `arms=0/1/-clay/columns,shingle/0` prices the making alone, once for each list of kinds: which one costs what.
 */
import type { Camera, Vec3 } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import { DEFAULT_LOOK, type Renderer } from '../gpu/frame.ts';
import { sites } from '../world/atlas.ts';
import { Day } from '../world/day.ts';
import { grounds, kinds, read, slab, type Grounds } from '../world/grounds.ts';
import { RADIUS, ROOM_SHARE, buildGround, largestRoom, roomOf } from '../world/ground.ts';
import { lookingSoon } from '../world/looking.ts';
import type { GroundRow } from './bench.ts';

const middle = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1] ?? NaN;
const late = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.ceil(v.length * 0.95) - 1] ?? NaN;
const sum = (v: number[]): number => v.reduce((a, b) => a + b, 0);

export async function groundsBench(gpu: Gpu, renderer: Renderer, camera: Camera): Promise<GroundRow[]> {
    const query = new URLSearchParams(location.search);
    const where = (query.get('sites') || 'basalt,fen,dunes,snow').split(',');
    const wanted = read(query.get('kinds'));
    const listed = query.get('arms')?.split('/');
    const none = read('0');
    const hz = Number(query.get('hz')) || 60;
    const arms: (readonly [string, Grounds])[] = [['survey', none], ...(listed
        ? listed.map((text) => [text === '0' ? 'none' : text === '1' ? 'all' : text, read(text)] as const)
        : [['off', none], ['on', wanted], ['on', wanted], ['off', none]] as const)];
    const rows: GroundRow[] = [];
    const eyes = new Map<string, Vec3>();
    const screen = gpu.device.createTexture({ size: [renderer.width, renderer.height], format: navigator.gpu.getPreferredCanvasFormat(), usage: GPUTextureUsage.RENDER_ATTACHMENT });
    camera.round = renderer.round = true;
    renderer.look.everything = false;
    renderer.look.radius = DEFAULT_LOOK.radius;

    // The first arm only finds out where the ground is, so all the others arrive at the very same eye.
    for (const [arm, on] of arms) {
        for (const kind of kinds) grounds[kind] = on[kind];
        const scene = await buildGround(gpu, roomOf(Math.min(Number(query.get('room')) || ROOM_SHARE, largestRoom(gpu.device.limits))), { measureEmission: true });
        await renderer.setScene(scene);
        const times = new Map<string, number[]>();
        let whole: number[] = [];
        renderer.timer.onWhole = (ms) => { whole.push(ms); };
        renderer.timer.onFrame = (passes) => { for (const [name, ms] of passes) times.set(name, [...(times.get(name) ?? []), ms]); };
        const draw = async (count: number, each?: (i: number) => void): Promise<void> => {
            await new Promise((done) => { setTimeout(done, 30); });
            times.clear();
            whole = [];
            for (let i = 0; i < count; i++) {
                each?.(i);
                renderer.frame(camera.view(), screen.createView());
                if (i % 4 === 3) await gpu.device.queue.onSubmittedWorkDone();
            }
            await gpu.device.queue.onSubmittedWorkDone();
            await new Promise((done) => { setTimeout(done, 40); });
        };
        const settle = async (): Promise<number> => {
            let frames = 0;
            for (let quiet = 0, made = -1; frames < 700 && quiet < 12; frames++) {
                renderer.frame(camera.view(), screen.createView());
                await gpu.device.queue.onSubmittedWorkDone();
                quiet = scene.stats.waiting === 0 && scene.stats.made === made ? quiet + 1 : 0;
                made = scene.stats.made;
            }
            return frames;
        };
        for (const id of where) {
            const site = sites.find((s) => s.id === id) ?? slab;
            const landing = id === 'lake' || id === 'fen' ? 17000 : 0;
            const point = site.centre.map((v, i) => v * RADIUS + landing * site.east[i]!);
            const up = point.map((v) => v / Math.hypot(...point)) as Vec3;
            const face = (eye: Vec3): void => {
                camera.look(eye, eye.map((v, i) => v - site.east[i]!) as Vec3);
                camera.pitch = -0.35;
                camera.turn(2.8);
            };
            renderer.look.sun = new Day(up, 16.65).sun;
            renderer.soon = null;
            renderer.moving = false;
            renderer.speed = [0, 0, 0];
            if (arm === 'survey') {
                let high = 15000, depth = NaN;
                renderer.onFeet = (_, h) => { depth = h[12]!; };
                for (const next of [2000, 150, 12, 1.7]) {
                    const eye = up.map((v) => v * (RADIUS + high)) as Vec3;
                    renderer.feet = { at: eye, down: up.map((v) => -v) as Vec3 };
                    face(eye);
                    renderer.deep = next;
                    await settle();
                    await new Promise((done) => { setTimeout(done, 40); });
                    if (!(depth > -1e8)) throw new Error('No ground at ' + id);
                    high += depth + next;
                }
                renderer.feet = null;
                renderer.onFeet = null;
                eyes.set(id, up.map((v) => v * (RADIUS + high)) as Vec3);
                continue;
            }
            const home = eyes.get(id)!;
            face(home);
            renderer.deep = 1.7;
            renderer.upscaler.forget();
            // All the ground of the place from nothing: other places lie far away.
            const start = scene.stats.made;
            times.clear();
            const waited = await settle();
            await new Promise((done) => { setTimeout(done, 40); });
            const making = { build: sum(times.get('build') ?? []), emit: sum(times.get('emit') ?? []) };
            const made = scene.stats.made - start;
            if (listed) {
                const { splats, pages, blocks } = renderer.drawn;
                rows.push({ name: `${id} ${arm}`, splats, bricks: pages, boxes: blocks, ms: { families: made, 'gather, refine': making.build, emit: making.emit, 'emit us a family': 1000 * making.emit / made } });
                continue;
            }
            await draw(20);
            await draw(120);
            const { splats, pages, blocks } = renderer.drawn;
            const at = (name: string): number => middle(times.get(name) ?? []);
            const still = { whole: middle(whole), 'whole p95': late(whole), hull: at('hull'), splat: at('splat'), charts: at('charts'), shade: at('shade') };
            const { full, keep, strain } = scene.stats;

            renderer.moving = true;
            const swing: Vec3 = [0, 0, 0];
            await draw(120, (i) => {
                const before = camera.view().ahead;
                camera.turn((i < 60 ? 1 : -1) * Math.PI / 60);
                const ahead = camera.view().ahead;
                for (let k = 0; k < 3; k++) swing[k] = swing[k]! + ((ahead[k]! - before[k]!) * 120 - swing[k]!) / 6;
                renderer.soon = { eye: camera.eye, ahead: lookingSoon(ahead, swing) };
            });
            const turning = { turn: middle(whole), 'turn p95': late(whole) };
            face(home);
            const speed = camera.heading.map((v) => 3 * v) as Vec3;
            const behind: number[] = [];
            // Six seconds. The queue of ground to make grows, spills over into what is seen and empties again: a walk of
            // two seconds ended on the edge of the spill, and a tenth more bricks read as four times as many late.
            await draw(hz * 6, (i) => {
                camera.eye = home.map((v, k) => v + speed[k]! * i / hz) as Vec3;
                renderer.speed = speed;
                renderer.soon = { eye: camera.eye.map((v, k) => v + speed[k]! * 0.35) as Vec3, ahead: camera.view().ahead };
                behind.push(renderer.drawn.late);
            });
            const walking = { walk: middle(whole), 'walk p95': late(whole), 'walk build': sum(times.get('build') ?? []) + sum(times.get('emit') ?? []) };
            rows.push({
                name: `${id} ${arm}`, splats, bricks: pages, boxes: blocks,
                ms: {
                    'families': made, 'settled after': waited, 'gather, refine': making.build, emit: making.emit,
                    ...still, ...turning, ...walking, 'late': Math.max(...behind), 'late mean': sum(behind) / behind.length, 'full %': 100 * full, keep, strain,
                },
            });
        }
        renderer.timer.onFrame = renderer.timer.onWhole = null;
        await gpu.device.queue.onSubmittedWorkDone();
        scene.destroy();
    }
    screen.destroy();
    return rows;
}
