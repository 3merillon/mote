/**
 * WHY: the page. It opens the card, builds the scene, and runs the loop, behind a start-up screen until the first
 * ground is in (loading.ts). `window.mote` holds the levers: every constant that shapes the look can be changed there
 * while the picture runs. What stands in the panel is in sections.ts, and what of it a person set is kept (store.ts).
 *
 * Address options: ?scene=marbles (step 1), ?splats=20 (millions, marbles only), ?height=1440 (lines drawn
 * inside; the upscaler makes up the window's own, or with smoothing off a stretch; without it every pixel of the window is
 * drawn), ?room=2 (times 1.5 GB the ground may use: 2 unless asked, 4.2 at most), ?at=cliff (where the walk begins: a name
 * from src/world/places.ts, or three numbers). They go before what was kept.
 */
import { WorldSound } from './audio/world.ts';
import { Camera, type Vec3 } from './camera.ts';
import { NoGpu, openGpu, type Gpu } from './gpu/device.ts';
import { Renderer } from './gpu/frame.ts';
import { Governor } from './gpu/governor.ts';
import { KeyList } from './keylist.ts';
import { Keys, hearLayout, learn, learned, recall } from './keys.ts';
import { Lighting } from './lighting.ts';
import { parseWarmup, warmShadePipeline, type WarmupReport } from './gpu/warmup.ts';
import { Trunks } from './world/trunks.ts';
import { Trees } from './gpu/trees.ts';
import { Clouds } from './gpu/clouds.ts';
import { Mist } from './gpu/mist.ts';
import { Stars } from './gpu/stars.ts';
import { Meadow } from './gpu/meadow.ts';
import { ShoreSolid } from './gpu/solid-sdf.ts';
import { Water } from './gpu/water.ts';
import { sandMap } from './gpu/sand.ts';
import { itemWheel } from './items.ts';
import { classic, mapped, planet, sites, nextWorld, waterAt, type Site } from './world/atlas.ts';
import { BAY, beach, meadow, shore, waterline } from './world/coast.ts';
import { Loading } from './loading.ts';
import { Pace } from './pace.ts';
import { Panel, showTrouble, type Item, type Section, type Slider } from './panel.ts';
import { Settings, lookOf, type Preset, type Quality } from './quality.ts';
import { flightSection, handsSection, lightSection, qualitySection, timeSection } from './sections.ts';
import { buildMarbles, marbleField, type Marbles } from './scene/marbles.ts';
import { Day, sunHeight } from './world/day.ts';
import { grounds } from './world/grounds.ts';
import { soil } from './world/soils.ts';
import { MOST_FAMILIES, RADIUS, ROOM_SHARE, buildGround, largestRoom, roomOf, type Ground } from './world/ground.ts';
import { PLACES, gaze, placeOf, type Place } from './world/places.ts';
import { Steady } from './steady.ts';
import { oceanAt, swimming } from './world/current.ts';
import { drapery } from './world/drapery.ts';
import { Kept, group, within } from './store.ts';
import { Walker } from './world/walker.ts';

// The engine's code has been read and runs: from here on it says itself what went wrong (index.html).
document.documentElement.dataset.running = 'true';

const options = new URLSearchParams(location.search);
const number = (name: string, fallback: number): number => {
    const value = Number(options.get(name) ?? fallback);
    return Number.isFinite(value) && value > 0 ? value : fallback;
};
const millions = (n: number): string => `${(n / 1e6).toFixed(2)} M`;
const count = (n: number): string => n.toLocaleString('en-GB');

/** What a scene adds to the page. */
interface Stage {
    readonly sections: readonly Section[];
    readonly levers: Readonly<Record<string, unknown>>;
    home(): void;
    /** How much of the first ground is in, 0 to 1, a few frames late. 1: the start-up screen may go. */
    settled(): number;
    /** Optional fast build-only startup phase before 4 warm-up render frames. */
    readonly buildOnly?: boolean;
    landed?(): boolean;
    /** Before each frame. */
    step(seconds: number, gap: number): void;
    rows(panel: Panel): void;
    /** Room for the ground: what it has, and how to begin with another. */
    readonly room?: { readonly now: number; readonly most: number; begin(times: number): void };
    /** Ms the card had to do in the last frame, without what can wait. */
    load?(): number;
    /** The passes have to be timed for a while, though nobody reads the numbers. */
    learning?(): boolean;
}

/** What was kept from the last visit; and what of it this one goes by: if a start with it did not come to its end, not the settings,
 * nor the room on the card: one of them may have been too much. */
const kept = new Kept();
const failed = kept.get('starting') === true;
const settings = new Settings(kept, failed);
// The second time in a row they are let go: whichever was too much would be too much for ever, and every other start failed. Not the first time, for a second page
// that opens while the first one still starts looks the same.
if (failed && kept.get('fell') === true) for (const name of ['quality', 'light', 'room', 'fell'] as const) kept.set(name, undefined);
else if (failed) kept.set('fell', true);
const keepFlight = (camera: Camera): void => kept.set('flight', camera.habits);
/** The card gave up while the page started. */
let gaveUp = false;

async function marbles(gpu: Gpu, renderer: Renderer, camera: Camera, list: () => void): Promise<Stage> {
    let scene: Marbles | null = null;
    const home = (): void => {
        const away = scene!.extent;
        camera.look([away * 0.18, away * 0.34, -away * 1.06], [0, 0.6, away * 0.04]);
    };
    const build = async (wanted: number): Promise<string> => {
        const next = await buildMarbles(gpu, marbleField(wanted * 1e6));
        await renderer.setScene(next);
        scene?.destroy();
        scene = next;
        home();
        return `${(next.splatCount / 1e6).toFixed(1)} million splats in ${next.spheres.length} marbles`;
    };
    await build(number('splats', 10.5));
    return {
        sections: [flightSection(camera, { home, list, keep: () => keepFlight(camera) })], levers: { splats: build }, home, step: () => undefined, settled: () => 1,
        rows: (panel) => {
            panel.row('Splats in scene', millions(scene!.splatCount), true);
            panel.row('Splats drawn', millions(renderer.drawn.splats));
            panel.row('Pages drawn', `${count(renderer.drawn.pages)} of ${count(scene!.pageCount)}`);
        },
    };
}

const HOURS = 15.5;                         // when a walk begins that has no better hour of its own
const DRAG = 0.008;                         // hours for each pixel of mouse travel, with L held

async function ground(gpu: Gpu, renderer: Renderer, camera: Camera, list: () => void): Promise<Stage> {
    const { look } = renderer;
    const withCloth = options.get('cloth') === '1';
    // Load the shore tools alongside the water pipelines. Marbles need neither.
    const layers = options.get('kelpSamples') === '4';
    const cache = options.get('sdfCache') === '1';
    const [sea, { spade }, solid] = await Promise.all([
        Water.load(gpu, layers, false, false, cache), import('./world/spade.ts'),
        cache ? ShoreSolid.load(gpu) : undefined,
    ]);
    sea.swash.solid = solid;
    sea.surf.ocean.fractional = cache && options.get('sdfOcean') !== '0';
    sea.surf.layered = layers;
    sea.enabled = options.get('water') !== '0';
    renderer.water = sea;
    // The store's size is a setting: more room on the card, more ground held at full detail. A buffer may be 2 GB at most.
    const largest = largestRoom(gpu.device.limits);
    const share = Math.min(number('room', failed ? ROOM_SHARE : within(kept.get('room'), 0.5, 4.2, ROOM_SHARE)), largest);
    const aspect = Math.min(number('aspect', 0), 0.2);
    const amount = Number(options.get('sand') ?? 1);
    const sand = Number.isFinite(amount) ? Math.max(0, Math.min(1, amount)) : 1;
    const strength = Number(options.get('rocks') ?? 1);
    const outcrops = Number.isFinite(strength) ? Math.max(0,Math.min(1,strength)) : 1;
    sandMap(gpu,sand>0);
    // The programs of the frame are asked for first: the shading takes longest to compile. Then comes the ground's store. The
    // charts themselves come last, in `setScene`: the check that the card has room for the store must not see them.
    // Behind the start-up screen the ground is then made alone (`buildStep`), with nothing drawn, until it is fine enough.
    const frame = renderer.prepare(false);
    const [scene, grass, trees, clouds, mist, stars]: [Ground, Meadow, Trees | undefined, Clouds | undefined, Mist | undefined, Stars | undefined, void, void] = await Promise.all([
        buildGround(gpu, roomOf(share), { aspect, beach: sand, outcrops }), Meadow.load(gpu, sand),
        classic ? undefined : Trees.load(gpu, sand), classic ? undefined : Clouds.load(gpu),
        classic ? undefined : Mist.load(gpu), classic ? undefined : Stars.load(gpu),
        renderer.prepare(true), frame,
    ]);
    renderer.meadow = grass;
    if (trees) {
        renderer.trees = trees;
        if (options.get('trees') === '0') trees.density = 0;
    }
    if (clouds) {
        renderer.clouds = clouds;
        const share = Number(options.get('clouds') ?? clouds.amount);
        if (Number.isFinite(share)) clouds.amount = Math.min(2, Math.max(0, share));
    }
    if (mist) {
        renderer.mist = mist;
        if (options.get('fog') === '0') mist.amount = 0;
    }
    if (stars) {
        renderer.stars = stars;
        if (options.get('stars') === '0') stars.strength = 0;
    }
    if (options.get('grass') === '0') grass.density = 0;
    if (options.get('flowers') === '0') grass.flowers = 0;
    await renderer.setScene(scene);
    camera.round = true;
    renderer.round = true;
    const cloth = await drapery(gpu, camera, sea, options.get('wash') === '1', withCloth);
    sea.open.amount = options.get('openSea') === '0' ? 0 : 1;
    if (options.get('calm') === '1') sea.waves = 0;
    // Somewhere else than this world's own places: `?at=`, or `mote.go`. The home bay stays the start.
    let place: Place | undefined = placeOf(options.get('at') ?? '');
    const walker = new Walker();
    const trunks = new Trunks();
    const audio = new WorldSound();
    const day = new Day(place?.at ?? BAY, place || withCloth ? HOURS : 16.65);
    look.sun = day.sun;
    const at_ = (hours: number): void => { day.set(hours); look.sun = day.sun; };
    let dragging = false;
    window.addEventListener('keydown', (event) => { if (camera.keys.of(event.code) === 'sun' && !event.ctrlKey && !event.metaKey && !event.altKey) dragging = true; });
    window.addEventListener('keyup', (event) => { if (camera.keys.of(event.code) === 'sun') dragging = false; });
    window.addEventListener('blur', () => { dragging = false; });
    camera.grab = (x) => { if (dragging) at_(day.hours + x * DRAG); return dragging; };
    const shovel = spade(gpu, renderer, camera, sea, sand, cloth.release);
    renderer.onFeet = (from, heights, probes, rays, stems) => {
        if (trees) trunks.hear(from, stems);
        walker.hear(from, heights, probes);
        shovel.hear(rays,from.at);
    };
    let swim = options.has('swim') && options.get('swim') !== '0';
    camera.guide = (_, wish) => walker.guide(camera, sea.enabled && swim && !camera.walking
        ? swimming(camera.eye, wish, sea) : wish);
    camera.halt = (_, seconds) => {
        walker.halt(camera);
        if (trees && trees.density > 0) trunks.halt(camera, seconds, trees.body);
    };
    // The ground on screen is fine enough once no more than 0.2 % of its bricks are too coarse: the mark the log
    // measured cold starts by (2026-12-18, "Ground that settles").
    const settled = (): number => {
        const { pages, late } = renderer.drawn;
        return pages === 0 ? 0 : late <= pages * 0.002 ? 1 : Math.min(0.99, 1 - late / pages);
    };

    let launchFrames = 0;
    let awaitingView = false;
    let startupSnap = true;
    let steadyFoot = 0;
    let settledFrames = 0;
    let lastFoot = 0;
    // Each way to move has its own speed, set with the wheel, and comes back to it.
    const speeds = { foot: 3, air: 40 };
    const walk = (on: boolean): void => {
        if (on !== camera.walking) speeds[camera.walking ? 'foot' : 'air'] = camera.speed;
        camera.walking = on;
        camera.speed = speeds[on ? 'foot' : 'air'];
    };
    const at = (away: number): Vec3 => { const p = place?.at ?? PLACES.start.at as unknown as Vec3; return p.map((v) => v / Math.hypot(...p) * away) as Vec3; };
    /** Which of this world's places one went to last, for the panel. */
    let went = '', clock: Vec3 = place?.at ?? BAY;
    const travel = (to: 'beach' | 'rocks' | 'hills' | 'water' | 'meadow' | 'studio' | Site | Place) => {
        shovel.equip(false);
        cloth.leave();
        if (typeof to === 'string' || 'id' in to) place = undefined;
        went = typeof to === 'string' ? to : 'id' in to ? to.id : '';
        walk(false);
        [speeds.foot, speeds.air] = [3, 40];
        camera.speed = speeds.air;
        walker.forget();
        renderer.upscaler.forget();
        clouds?.forget();
        mist?.forget();
        launchFrames = 5;
        awaitingView = true;
        steadyFoot = 0;
        settledFrames = 0;
        lastFoot = 0;
        // The clock is that of the place, where it lies far from the last one.
        const here = typeof to === 'string' ? BAY : 'at' in to ? to.at : mapped ? to.centre : BAY;
        if (here !== clock) { clock = here; day.move(here); look.sun = day.sun; }
        if (typeof to !== 'string' && 'at' in to) {
            launchFrames = 0;
            awaitingView = false;
            const eye = at(RADIUS + 15000), ahead = gaze(to);
            camera.look(eye, eye.map((v, k) => v + ahead[k]!) as Vec3);
            walk(true);
        } else if (typeof to !== 'string') {
            launchFrames = 0;
            awaitingView = false;
            const landing = to.id === 'lake' || to.id === 'fen' ? 17000 : 0;
            const point = to.centre.map((v,i) => v * RADIUS + landing * to.east[i]!) as Vec3;
            const radius = Math.hypot(...point);
            const eye = point.map(v => v * (RADIUS + 15000) / radius) as Vec3;
            camera.look(eye, eye.map((v,i) => v - to.east[i]!) as Vec3);
            camera.pitch = -0.22;
            // Look downstream, with enough bank in view to judge the current.
            camera.turn(to.id==='river' || to.id==='creek' ? -0.98 : 0.46);
            walk(true);
        } else if (to === 'hills') {
            launchFrames = 0;
            awaitingView = false;
            // A fixed coordinate on a new seed can be at the bottom of
            // the ocean. Follow the bank inland to the foothills.
            const east = [BAY[2],0,-BAY[0]];
            const inland = BAY.map((v,i)=>v+0.017*east[i]!/Math.hypot(...east));
            const eye = classic ? at(RADIUS + 15000) : inland.map(v=>v*(RADIUS+15000)/Math.hypot(...inland)) as Vec3;
            camera.look(eye, [eye[0] + 30, eye[1] + 8, eye[2] + 20]);
            if (!classic) camera.pitch = -0.19;
            walk(true);
        } else if (to === 'meadow') {
            walk(true);
            meadow(camera);
        } else if (to === 'rocks') {
            shore(camera, 8 + Math.max(0, sea.level));
        } else if (to === 'water') {
            sea.enabled = true;
            waterline(camera, sea.level, sea.seconds, sea.swell * Math.min(1, sea.waves), sea.port);
        } else if (to === 'studio') {
            if (document.pointerLockElement) document.exitPointerLock();
            cloth.home();
        } else {
            walk(true);
            beach(camera);
        }
    };
    const visit = (id: string) => {
        const site = sites.find(s => s.id === id);
        if (id === 'grove' && trees) {
            travel('meadow');
            camera.turn(2.55);
            camera.pitch = 0.26;
            went = 'grove';
        } else if (site && !classic) travel(site);
        else if (id === 'beach' || id === 'meadow' || id === 'hills' || id === 'water' || id === 'rocks') travel(id);
        else return false;
        return true;
    };
    /** What the panel offers: the walks round the home bay, and the atlas's own. */
    const destinations: readonly (readonly [id: string, title: string])[] = [['beach', 'Beach'], ['water', 'Waterline'], ['rocks', 'Rocks'], ['hills', 'Hills'], ['meadow', 'Meadow'],
        ...(trees ? [['grove', 'Grove'] as const] : []), ...(classic ? [] : sites.filter((s) => s.id !== 'grove').map((s) => [s.id, s.title] as const))];
    const home = () => {
        if (place) { travel(place); return; }
        if (visit(options.get('biome') ?? '')) return;
        travel(withCloth ? 'studio' : options.has('meadow') ? 'meadow' : options.get('water') === '1' ? 'rocks' : 'beach');
    };
    const orbit = (): void => {
        shovel.equip(false);
        cloth.leave();
        walk(false);
        launchFrames = 0;
        awaitingView = false;
        startupSnap = false;
        steadyFoot = 0;
        walker.forget();
        camera.look(at(RADIUS * 2.9), [0, 0, 0]);
    };
    const go = (where: string): boolean => {
        const next = placeOf(where);
        if (!next) return false;
        if (next !== place) {
            place = next;
            travel(next);
        }
        return true;
    };
    home();
    // Paces the making of ground: see governor.ts. `mote.govern(false)` lets it rest, to see what it does.
    const governor = new Governor(MOST_FAMILIES);
    let governed = true;
    renderer.timer.onWhole = (ms) => {
        // Each pass is timed only while the readouts are shown, or for the first ground made in view. What was measured last says nothing of the ground made since.
        const making = renderer.watch ? renderer.timer.mean.get('build') : undefined;
        if (governed) governor.hear(ms, MOST_FAMILIES, scene.stats.waiting > 0, renderer.drawn.late / Math.max(1, renderer.drawn.pages), making);
        renderer.share = governed ? governor.families / MOST_FAMILIES : 1;
        whole = Math.max(whole, ms);
        last = ms;
    };
    let whole = 0, last = 0;
    let lastMade = 0;
    let lastAt = performance.now();
    let worst = 0;
    const tide = (value?: number): number => {
        if (value !== undefined && Number.isFinite(value)) sea.level = Math.max(-5, Math.min(5, value));
        return sea.level;
    };
    const placeCloth = (fabric: number) => {
        if (!Number.isFinite(walker.clearance)) return 'Wait for the ground';
        const above = Math.hypot(...camera.eye) - RADIUS - sea.medium.level;
        const height = sea.enabled ? Math.min(above, walker.clearance) : walker.clearance;
        if (height > 6) return 'Move closer to the ground';
        shovel.equip(false);
        cloth.place(fabric, height);
        return '';
    };
    const savedReticle = group(kept.get('page'))['reticle'] !== false;
    const items = itemWheel(camera, cloth, placeCloth, visit, shovel, savedReticle, (on) => {
        kept.set('page', { ...group(kept.get('page')), reticle: on });
    });
    const reticle = { state: items.hasReticle, toggle: () => { items.reticle(!items.hasReticle()); } };
    const drop = () => {
        if (cloth.present && cloth.sheet.nearby(camera.eye)) cloth.sheet.reset();
        else placeCloth(cloth.sheet.fabric);
    };
    const coast: Item[] = [
        { kind: 'switch', label: 'Water', key: 'water', state: () => sea.enabled, act: () => { sea.enabled = !sea.enabled; } },
        { kind: 'switch', label: 'Swim', key: 'swim', state: () => swim, act: () => { swim = !swim; }, hint: 'In flight under water: the current carries you, and you rise towards the surface.' },
        { kind: 'switch', label: 'Run waves and wind', key: 'waves', state: () => sea.running, act: () => { sea.running = !sea.running; } },
        { kind: 'button', label: 'Go to the waterline', key: 'waterline', act: () => travel('water') },
    ];
    type WaterSetting = 'waves' | 'swell' | 'foam' | 'interaction' | 'breakers' | 'port' | 'rim' | 'spray' | 'caustics' | 'wind' | 'offshore' | 'rollers'
        | 'ocean' | 'lagoon' | 'silt' | 'bubbles' | 'lens' | 'current' | 'kelpRange' | 'flecks' | 'kelp' | 'damp' | 'clarity' | 'reflections' | 'glint' | 'rough' | 'refraction';
    const seaLever = (name: WaterSetting, low: number, high: number) => (value?: number): number => {
        if (value !== undefined && Number.isFinite(value)) sea[name] = Math.min(high, Math.max(low, value));
        return sea[name];
    };
    const openLever = (name: 'amount' | 'wind' | 'fetch' | 'chop' | 'swellHeight' | 'swellLength' | 'whitecaps' | 'last' | 'shoal' | 'deep', low: number, high: number) => (value?: number): number => {
        if (value !== undefined && Number.isFinite(value)) sea.open[name] = Math.min(high, Math.max(low, value));
        return sea.open[name];
    };
    const openSea = openLever('amount', 0, 1), seaWind = openLever('wind', 0, 20);
    const plant = (name: 'height' | 'density' | 'reach' | 'season' | 'flowers' | 'brush', low: number, high: number) => (value?: number) => {
        if (value !== undefined && Number.isFinite(value)) grass[name] = Math.min(high, Math.max(low, value));
        return grass[name];
    };
    const forest = (name: 'density' | 'reach' | 'autumn' | 'response' | 'grain' | 'shade' | 'crowns' | 'glow' | 'sheen', low: number, high: number) => (value?: number) => {
        if (trees && value !== undefined && Number.isFinite(value)) trees[name] = Math.min(high, Math.max(low, value));
        return trees?.[name] ?? 0;
    };
    const sky = (name: 'amount' | 'shade' | 'low' | 'depth' | 'thick' | 'wisps' | 'beams' | 'most' | 'follow', low: number, high: number) => (value?: number) => {
        if (clouds && value !== undefined && Number.isFinite(value)) clouds[name] = Math.min(high, Math.max(low, value));
        return clouds?.[name] ?? 0;
    };
    const overcast = sky('amount', 0, 2);
    const autumn = forest('autumn', 0, 1);
    if (options.has('autumn')) autumn(Number(options.get('autumn') || 1));
    const wind = seaLever('wind', 0, 2);
    const swell = seaLever('swell', 0, 2.5);
    const foam = seaLever('foam', 0, 2);
    const spray = seaLever('spray', 0, 2);
    const breakers = seaLever('breakers', 0, 1.5);
    const interaction = seaLever('interaction', 0, 1);
    const ocean = seaLever('ocean', 0, 1);
    const skySlides: Slider[] = [
        ...(clouds ? [{ kind: 'slider', label: 'Clouds', least: 0, most: 2, step: 0.01, value: overcast, hint: 'To the middle more clouds, past it the gaps between them close.',
            said: () => { const a = overcast(); return a === 0 ? 'None' : a <= 1 ? `${Math.round(a * 100)} %` : a < 2 ? `closing, ${Math.round(a * 100 - 100)} %` : 'Overcast'; }, set: overcast } as const] : []),
        ...(trees ? [{ kind: 'slider', label: 'Autumn leaves', least: 0, most: 1, step: 0.01, value: autumn, said: () => Math.round(autumn() * 100) + '%', set: autumn } as const] : []),
    ];
    const waterSlides: Slider[] = [
        { kind: 'slider', label: 'Coastal wind', least: 0, most: 2, step: 0.05, value: () => wind(), said: () => wind().toFixed(2) + '×', set: wind },
        { kind: 'slider', label: 'Sea level', least: -5, most: 5, step: 0.05, value: () => tide(), said: () => tide().toFixed(2) + ' m', set: tide },
        { kind: 'slider', label: 'Swell', least: 0, most: 2.5, step: 0.05, value: () => swell(), said: () => swell().toFixed(2) + '×', set: swell },
        // Off: the sea as it was before, so that the two can be held against each other from one spot.
        { kind: 'slider', label: 'Open sea waves', least: 0, most: 1, step: 1, value: () => openSea(), said: () => openSea() ? 'On' : 'Off', set: openSea },
        { kind: 'slider', label: 'Sea wind', least: 0, most: 15, step: 0.5, value: () => seaWind(), said: () => seaWind().toFixed(1) + ' m/s', set: seaWind },
        { kind: 'slider', label: 'Foam', least: 0, most: 2, step: 0.05, value: () => foam(), said: () => foam().toFixed(2) + '×', set: foam },
        { kind: 'slider', label: 'Breaking waves', least: 0, most: 1.5, step: 0.05, value: () => breakers(), said: () => breakers().toFixed(2) + '×', set: breakers },
        { kind: 'slider', label: '3D currents', least: 0, most: 1, step: 0.05, value: () => ocean(), said: () => Math.round(ocean() * 100) + '%', set: ocean },
        ...(cache ? [{
            kind: 'slider', label: 'Ocean SDF boundaries', least: 0, most: 1, step: 1,
            value: () => Number(sea.surf.ocean.fractional), said: () => sea.surf.ocean.fractional ? 'On' : 'Off',
            set: (value: number) => { sea.surf.ocean.fractional = value === 1; },
        } as const] : []),
        { kind: 'slider', label: 'Wave rebound', least: 0, most: 1, step: 0.05, value: () => interaction(), said: () => Math.round(interaction() * 100) + '%', set: interaction },
        { kind: 'slider', label: 'Spray', least: 0, most: 2, step: 0.05, value: () => spray(), said: () => spray().toFixed(2) + '×', set: spray },
    ];
    return {
        sections: [
            flightSection(camera, { home, list, orbit, walk, clearance: () => walker.clearance, keep: () => keepFlight(camera), items: items.open, atlas: items.atlas, reticle }),
            timeSection(day, { places: destinations, place: () => went, go: (name) => { visit(name); }, at: at_, atlas: items.atlas, items: items.open }),
            { id: 'sky', title: 'Sky and plants', items: [...skySlides, { kind: 'button', label: 'Go to the meadow', key: 'meadow', act: () => travel('meadow') }] },
            { id: 'water', title: 'Water', items: [...coast, cloth.tide, cloth.calm, ...waterSlides] },
            { id: 'things', title: 'Cloth and shovel', items: [
                { kind: 'button', label: 'Item wheel', key: 'items', act: items.open },
                { kind: 'switch', label: 'Shovel', key: 'shovel', state: () => renderer.digging, act: shovel.toggle },
                {
                    kind: 'switch', label: 'Centre reticle', state: reticle.state, act: reticle.toggle,
                    hint: 'The small dot in the middle of the picture, used to aim the shovel and lift cloth.',
                },
                { kind: 'button', label: 'Drop cloth', key: 'drop', act: drop },
                ...cloth.items,
            ] },
            { id: 'sounds', title: 'Sound', items: [
                { kind: 'switch', label: 'World sound', key: 'sound', state: audio.sound, act: () => { audio.sound(!audio.sound()); } },
                { kind: 'slider', label: 'World volume', least: 0, most: 1, step: 0.01, value: audio.gain, said: () => Math.round(audio.gain() * 100) + ' %', set: audio.gain },
            ] },
        ],
        room: {
            now: share, most: largest,
            begin: (times) => {
                kept.set('room', times);
                const address = new URL(location.href);
                // In a browser that keeps nothing the address says it.
                if (kept.get('room') === times) address.searchParams.delete('room'); else address.searchParams.set('room', String(times));
                if (address.href === location.href) location.reload(); else location.href = address.href;
            },
        },
        load: () => (governed ? governor.rest : last),
        learning: () => governed && !governor.learned && scene.stats.waiting > 0,
        levers: {
            seed: () => planet, newWorld: nextWorld, visit, reticle: items.reticle,
            time: (hours?: number) => { if (hours !== undefined) at_(hours); return day.hours; },
            ...cloth.levers, drop,
            trail: shovel.trail, soil,
            // They are part of the shaders. The page starts again with others.
            grounds: (which?: string) => {
                if (which !== undefined) {
                    const address = new URL(location.href);
                    address.searchParams.set('grounds', which);
                    location.href = address.href;
                }
                return { ...grounds };
            },
            tracks: () => ({ litres: shovel.sand.litres, prints: shovel.sand.prints, trapped: shovel.pools.litres }),
            broken: () => ({sites:renderer.cuts.length, boulders:renderer.rubble.length, fragments:renderer.fragmentCount}),
            fracture: (amount?: number) => {
                if (amount!==undefined && Number.isFinite(amount)) renderer.fracture=Math.min(1.5,Math.max(0,amount));
                return renderer.fracture;
            },
            poolVolume: () => shovel.pools.measure(gpu.device,sandMap(gpu).pools),
            sdfOcean: (on?: boolean) => {
                if (solid && on !== undefined) sea.surf.ocean.fractional = on;
                return sea.surf.ocean.fractional;
            },
            sdfCache: (on?: boolean) => {
                if (solid && on !== undefined) solid.enabled = on;
                if (!solid && on) {
                    const url = new URL(location.href);
                    url.searchParams.set('sdfCache','1');
                    location.href = url.href;
                }
                return solid?.enabled ?? false;
            },
            swash: (on?:boolean) => sea.swash.enabled=on ?? sea.swash.enabled,
            liquid: (rate?: number) => {
                if (rate!==undefined && Number.isFinite(rate)) sea.swash.volume=Math.min(2,Math.max(0,rate));
                return sea.swash.volume;
            },
            seep: (rate?: number) => {
                if (rate!==undefined && Number.isFinite(rate)) sea.swash.seep=Math.min(20,Math.max(0,rate));
                return sea.swash.seep;
            },
            washTracks: (rate?: number) => {
                if (rate!==undefined && Number.isFinite(rate)) shovel.sand.wash = Math.min(2,Math.max(0,rate));
                return shovel.sand.wash;
            },
            footprint: (depth?: number) => {
                if (depth!==undefined && Number.isFinite(depth)) shovel.sand.depth = Math.min(1.5,Math.max(0,depth));
                return shovel.sand.depth;
            },
            repose: (slope?: number) => {
                if (slope!==undefined && Number.isFinite(slope)) shovel.sand.repose = Math.min(0.9,Math.max(0.5,slope));
                return shovel.sand.repose;
            },
            rocks: (strength?: number) => {
                if (strength !== undefined && Number.isFinite(strength) && strength !== outcrops) {
                    const address = new URL(location.href);
                    address.searchParams.set('rocks', String(Math.max(0, Math.min(1, strength))));
                    location.href = address.href;
                }
                return outcrops;
            },
            sand: (amount?: number) => {
                if (amount !== undefined && Number.isFinite(amount) && amount !== sand) {
                    const address = new URL(location.href);
                    address.searchParams.set('sand', String(Math.max(0, Math.min(1, amount))));
                    location.href = address.href;
                }
                return sand;
            },
            clouds: overcast, cloudShade: sky('shade', 0, 1), cloudBase: sky('low', 0.3, 8), cloudDepth: sky('depth', 0.3, 6), cloudFollow: sky('follow', 0, 1),
            cloudThick: sky('thick', 2, 200), cloudWisps: sky('wisps', 0, 2), sunRays: sky('beams', 0, 12), cloudFrames: sky('most', 1, 64),
            fog: (amount?: number) => { if (mist && amount !== undefined && Number.isFinite(amount)) mist.amount = Math.min(1.5, Math.max(0, amount)); return mist?.amount ?? 0; },
            stars: (strength?: number) => { if (stars && strength !== undefined && Number.isFinite(strength)) stars.strength = Math.min(4, Math.max(0, strength)); return stars?.strength ?? 0; },
            milkyWay: (strength?: number) => { if (stars && strength !== undefined && Number.isFinite(strength)) stars.way = Math.min(4, Math.max(0, strength)); return stars?.way ?? 0; },
            branchResponse: forest('response',0,1.5), bark: forest('grain',0,1.5), treeShade: forest('shade',0,1.5),
            trees: forest('density',0,1.5), treeRange: forest('reach',100,1300),
            treeCrowns: forest('crowns',300,1300), leafGlow: forest('glow',0,3), leafSheen: forest('sheen',0,3),
            farTrees: (metres?: number) => { if (trees?.far && metres !== undefined && Number.isFinite(metres)) trees.far.reach = Math.min(10000, Math.max(0, metres)); return trees?.far?.reach ?? 0; }, autumn,
            flowers: plant('flowers',0,1.5), bushReach: plant('brush',300,3400), grass: plant('density',0,1.5), grassHeight: plant('height',0.3,1.5),
            grassRange: plant('reach',25,2400), straw: plant('season',0,1),
            ground: scene, walker, governor, sound: audio.sound, volume: audio.gain,
            level: tide, swell, foam, spray, breakers, port: seaLever('port', 0, 0.8), rim: seaLever('rim', 0, 2),
            interaction, caustics: seaLever('caustics', 0, 2),
            lagoon: seaLever('lagoon', 0, 1), flecks: seaLever('flecks', 0, 2), kelp: seaLever('kelp', 0, 1),
            swim: (on?: boolean) => { swim = on ?? swim; return swim; },
            cullSpray: (on?: boolean) => sea.surf.cullSpray = on ?? sea.surf.cullSpray,
            fastKelp: (on?: boolean) => sea.surf.fastKelp = !layers || (on ?? sea.surf.fastKelp),
            layeredKelp: (on?: boolean) => sea.surf.layered = layers && (on ?? sea.surf.layered),
            compactParticles: (on?: boolean) => sea.surf.compactParticles = on ?? sea.surf.compactParticles,
            silt: seaLever('silt', 0, 2), bubbles: seaLever('bubbles', 0, 2),
            ocean, oceanAt: (point = camera.eye) => oceanAt(point, sea),
            lens: seaLever('lens', 0, 2), current: seaLever('current', 0, 2), kelpRange: seaLever('kelpRange', 10, 60),
            openSea, seaWind, seaFetch: openLever('fetch', 1, 2000), seaChop: openLever('chop', 0, 1.3),
            seaSwell: openLever('swellHeight', 0, 4), seaSwellLength: openLever('swellLength', 30, 300),
            whitecaps: openLever('whitecaps', 0, 10), whitecapsFor: openLever('last', 0.3, 20), openFrom: openLever('shoal', 0, 60), openWhole: openLever('deep', 1, 200),
            offshore: seaLever('offshore', 0, 1), rollers: seaLever('rollers', 0, 2),
            wind, damp: seaLever('damp', 0, 1), waves: seaLever('waves', 0, 3),
            clarity: seaLever('clarity', 0.1, 4), reflections: seaLever('reflections', 0, 1),
            glint: seaLever('glint', 0, 4), seaRough: seaLever('rough', 0, 2), refraction: seaLever('refraction', 0, 2),
            tint: (r?: number, g?: number, b?: number) => {
                if (r !== undefined && g !== undefined && b !== undefined && [r, g, b].every(v => v >= 0 && v <= 1)) sea.tint = [r, g, b];
                return [...sea.tint];
            },
            water: (on?: boolean) => { sea.enabled = on ?? sea.enabled; return sea.enabled; },
            runWaves: (on?: boolean) => { sea.running = on ?? sea.running; return sea.running; },
            /** To another place, by its name in places.ts or as three numbers. R comes back to it, and the clock is that of the new place. */
            go: (...where: [string] | [number, number, number] | []) => (where.length === 0 || go(where.join()) ? (place?.at ?? BAY).join(', ')
                : `No such place. There are ${Object.keys(PLACES).join(', ')}; or three numbers, a direction from the middle of the world`),
            govern: (on?: boolean) => { governed = on ?? governed; return governed; },
            making: (ms?: number) => { if (ms !== undefined && ms >= 0) governor.seenMs = ms; return governor.seenMs; },
            // Both colours are baked when the brick is made. Restart to replace all of them.
            aspect: (strength?: number) => {
                if (strength !== undefined && Number.isFinite(strength)) {
                    const next = Math.max(0, Math.min(strength, 0.2));
                    if (next !== aspect) {
                        const address = new URL(location.href);
                        address.searchParams.set('aspect', String(next));
                        location.href = address.href;
                    }
                }
                return aspect;
            },
            // A new size of store means a new store: the page starts again with it.
            room: (times?: number) => {
                if (times !== undefined && times > 0 && times !== share) {
                    const address = new URL(location.href);
                    address.searchParams.set('room', String(Math.min(times, largestRoom(gpu.device.limits))));
                    location.href = address.href;
                }
                return share;
            },
        },
        home,
        settled,
        buildOnly: true,
        landed: () => !awaitingView && settled() >= 1 && (!camera.walking || (steadyFoot >= 10 && (scene.stats.waiting === 0 || steadyFoot >= 30)) || settledFrames >= 120),
        step: (seconds, gap) => {
            governor.tick(gap * 1000);
            const ready = document.documentElement.dataset.ready === 'true';
            renderer.cloth = cloth.present ? cloth.sheet : undefined;
            if (cloth.present) cloth.step(ready ? gap : 0);
            renderer.rockStep=ready ? gap : 0;
            sea.swash.ready=ready && Math.hypot(...camera.eye.map((x,i)=>x-BAY[i]!*RADIUS))<90;
            if (ready) items.update();
            // The first coarse bricks of a new coast can cover the launch point. Wait for a fresh
            // measured view before allowing those bricks to push a flier up or bury a walker's rays.
            if (awaitingView) {
                if (launchFrames > 0) launchFrames--;
                if (launchFrames === 0 && (settled() === 1 || camera.held.size > 0)) awaitingView = false;
                else walker.forget();
            }
            if (startupSnap) {
                if (ready || !camera.walking || camera.held.size > 0 || (!awaitingView && settled() >= 1 && steadyFoot >= 10 && (scene.stats.waiting === 0 || steadyFoot >= 30))) {
                    startupSnap = false;
                } else if (!awaitingView) {
                    walker.snap();
                }
            }
            walker.step(camera, renderer, seconds);
            if (!awaitingView && camera.walking && Number.isFinite(walker.clearance)) {
                const r = Math.hypot(...camera.eye);
                steadyFoot = Math.abs(walker.clearance - 1.7) < 0.01 && Math.abs(r - lastFoot) < 0.0005 ? steadyFoot + 1 : 0;
                lastFoot = r;
            } else {
                steadyFoot = 0;
            }
            if (!awaitingView && settled() >= 1) settledFrames++;
            // Flight and walking both follow the rock. Water can pass over the lens.
            sea.medium = waterAt(camera.up, Math.hypot(...camera.eye) - RADIUS, sea.level);
            if (sea.enabled && sea.running) sea.seconds += gap;
            grass.wind = sea.wind;
            grass.moving = sea.running;
            grass.foot = camera.walking && ready && !awaitingView && Number.isFinite(walker.clearance) ? walker.clearance : -1;
            if (sea.running) grass.time += gap;
            if (trees) {
                trees.time = grass.time;
                trees.wind = grass.wind;
                trees.moving = grass.moving;
                trees.body = camera.walking ? Math.min(1.34, Math.max(0, walker.clearance - 0.31)) : 0;
            }
            if (clouds) {
                clouds.time = grass.time;
                clouds.wind = grass.wind;
            }
            if (mist) mist.time = grass.time * Math.min(1, grass.wind);
            audio.listen(camera, walker.clearance, look.sun, sea);
            if (day.running) { day.step(seconds); look.sun = day.sun; }
            worst = Math.max(worst, renderer.drawn.worst);
        },
        rows: (panel) => {
            const now = performance.now();
            const { drawn, meter, popped } = renderer;
            const { stats } = scene;
            const rate = (stats.made - lastMade) / Math.max(1, now - lastAt) * 1000;
            lastMade = stats.made;
            lastAt = now;
            panel.row('Splats drawn', millions(drawn.splats), true);
            panel.row('Bricks drawn', count(drawn.pages));
            panel.row('Store in use', `${(100 * stats.full).toFixed(0)} % of ${(scene.bytes / 2 ** 30).toFixed(1)} GB`);
            panel.row('Families made a second', count(Math.round(rate)));
            panel.row('Families waiting', count(stats.waiting));
            panel.row('Too coarse on screen', drawn.late === 0 ? 'none' : `${count(drawn.late)}, worst ${worst.toFixed(1)} x`);
            worst = 0;
            panel.row('Cells at most', `${(look.detail * stats.strain).toFixed(1)} px`);
            panel.row('Longest on the card', `${whole.toFixed(1)} ms`);
            whole = 0;
            panel.row('Gaps closed, left', `${count(meter.gaps - meter.open)}, ${count(meter.open)}`);
            panel.row('Pops, limit 3', look.pops ? `${popped.patch} of 255, single pixels ${popped.p999}` : 'off');
            panel.row('World seed', planet.slice(0,20));
            panel.row('Sun above the horizon', `${sunHeight(look.sun, camera.eye).toFixed(1)}\u00b0`);
        },
    };
}

/** What `mote.show` calls things, and what they are in the renderer: every splat drawn whether needed or not, colour by page, a sky that cannot be
 * mistaken for ground, detail that slides in rather than switches, the pop meter (draws everything twice), gaps closed, splats blended. */
const SHOWN = { everything: 'everything', pages: 'showPages', magenta: 'magenta', slide: 'slide', pops: 'pops', gaps: 'closing', blended: 'filter' } as const;

/** Longest the start-up screen waits for the first ground, ms. A slow card gets the world as it comes. */
const LONGEST_START = 30000;
/** Frames drawn behind the start-up screen once the ground is there, with every chart drawn over and over. A chart from above
 * takes what lies far off from the next larger one, so what is known of the far skyline comes down one chart at a time: after 4
 * frames the charts round the eye knew of hills no further than 0.2 m off, and shade there grew darker for many seconds. */
const WARM_UP = 24;

async function start(loading: Loading): Promise<void> {
    // The keys first: the start-up screen names a few, as they are printed on this keyboard and as they were changed.
    recall(kept.get('letters'));
    const keys = new Keys(kept.get('keys'));
    let named = (): void => { keys.follow(); loading.name(keys); };
    named();
    void hearLayout().then(() => named());
    // Before anybody else hears of the key: the first Y pressed on a German keyboard must do what Y does.
    window.addEventListener('keydown', (event) => {
        if (!learn(event)) return;
        const letters = learned();
        if (letters) kept.set('letters', letters);
        named();
    }, { capture: true });

    const canvas = document.getElementById('view') as HTMLCanvasElement;
    const context = canvas.getContext('webgpu');
    const gpu = await openGpu(showTrouble);
    if (!context) throw new NoGpu('The browser would not draw WebGPU on this page.');
    loading.detail('card', gpu.card);
    loading.begin('shaders');
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device: gpu.device, format, alphaMode: 'opaque' });

    const renderer = new Renderer(gpu, format);
    const { look } = renderer;
    Object.assign(look, lookOf(settings.now));
    const light = new Lighting(look, kept, failed);
    const camera = new Camera(keys);
    camera.habits = kept.get('flight');
    camera.attach(canvas);
    const list = new KeyList(keys, () => named());
    const listed = (): void => { if (document.documentElement.classList.contains('clean')) return; camera.held.clear(); list.open(); };
    const stage = await (options.get('scene') === 'marbles' ? marbles : ground)(gpu, renderer, camera, listed);
    loading.begin('ground');

    // Every pixel of the window is drawn unless fewer lines are asked for: the owner times the real 4K picture, and a
    // picture drawn smaller and stretched hid what 4K costs. 0 means the share of the window's own lines that the settings say.
    let lines = options.has('height') ? Math.round(number('height', 0)) : 0;
    let pace = new Pace();
    const fit = (): void => {
        const ratio = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
        canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
        const drawn = lines > 0 ? Math.min(lines, canvas.height) : Math.round(canvas.height * (settings.now.inside || pace.share));
        renderer.resize(Math.max(8, Math.round(drawn * canvas.width / canvas.height)), drawn, canvas.width, canvas.height);
    };
    new ResizeObserver(fit).observe(canvas);
    fit();

    let watched = false;
    const panel = new Panel(keys, kept, [
        ...stage.sections,
        lightSection(light),
        qualitySection(settings, { size: () => `${renderer.width} x ${renderer.height}`, lines: () => lines > 0, share: () => { lines = 0; }, room: stage.room }),
        handsSection(camera, { list: listed, keep: () => keepFlight(camera) }),
        // By the sea the view comes first: the panel begins as its circle.
    ], !renderer.water && !renderer.cloth);
    named = () => { keys.follow(); loading.name(keys); panel.name(); list.name(); };
    named();
    keys.onChange = () => { kept.set('keys', keys.kept()); named(); };
    panel.note(failed ? 'The last start did not come to its end, so this one began with the usual settings.' : gpu.hint, failed);

    let before = settings.now;
    settings.onChange = () => {
        const { now } = settings, was = lookOf(before);
        // Only what this change is about: the rest may have been turned with a lever since.
        for (const [name, value] of Object.entries(lookOf(now))) if (was[name as keyof typeof was] !== value) Object.assign(look, { [name]: value });
        if (now.inside !== before.inside) { lines = 0; pace = new Pace(); }
        before = now;
        fit();
    };
    const told = renderer.timer.onWhole;
    renderer.timer.onWhole = (ms) => {
        told?.(ms);
        if (started && lines === 0 && settings.now.inside === 0 && pace.hear(stage.load?.() ?? ms)) fit();
    };

    const lever = <K extends 'radius' | 'spacing' | 'widest' | 'blend' | 'detail' | 'build' | 'bounce' | 'exposure'>(name: K) => (value?: number): number => {
        if (value !== undefined && value > 0) look[name] = value;
        return look[name];
    };
    const warmupPlan = parseWarmup(location.search);
    let warmupReport: WarmupReport | null = null;
    window.mote = {
        radius: lever('radius'),
        spacing: lever('spacing'),
        widest: lever('widest'),
        blend: lever('blend'),
        detail: lever('detail'),
        build: lever('build'),
        bounce: lever('bounce'),
        colouredBounce: (on?: boolean) => { if (on !== undefined) light.set({ colouredBounce: on }); return look.colouredBounce; },
        bands: (on?: boolean) => { if (on !== undefined) light.set({ bands: on }); return look.bands; },
        exposure: lever('exposure'),
        /** Switches for looking at the engine itself. What is given is changed. */
        show: (wanted: Partial<Record<keyof typeof SHOWN, boolean>> = {}) => {
            for (const [name, on] of Object.entries(wanted)) { const at = SHOWN[name as keyof typeof SHOWN]; if (at && typeof on === 'boolean') look[at] = on; }
            return Object.fromEntries(Object.entries(SHOWN).map(([name, at]) => [name, look[at]]));
        },
        haze: (value?: number) => { if (value !== undefined && value >= 0) look.haze = value; return look.haze; },
        skyline: (on?: boolean) => { look.skyline = on ?? look.skyline; return look.skyline; },
        upscale: (on?: boolean) => { if (on !== undefined) settings.set({ smooth: on }); return look.upscale; },
        /** One of the sets, or any of the values that make one: src/quality.ts. */
        quality: (wanted?: Preset | Partial<Quality>) => { if (wanted !== undefined) settings.set(wanted); return { set: settings.preset ?? 'own', ...settings.now }; },
        /** Has each pass timed although no numbers are shown, for whoever reads `renderer.timer`. */
        watch: (on?: boolean) => { watched = on ?? watched; return watched; },
        sharpen: (value?: number) => { if (value !== undefined && value >= 0 && value <= 1) renderer.upscaler.sharpness = value; return renderer.upscaler.sharpness; },
        history: (frames?: number) => { if (frames !== undefined && frames >= 1) renderer.upscaler.most = frames; return renderer.upscaler.most; },
        directHistory: (on?: boolean) => renderer.upscaler.direct = on ?? renderer.upscaler.direct,
        roundHistory: (on?: boolean) => renderer.upscaler.rounding = on ?? renderer.upscaler.rounding,
        ages: (on?: boolean) => { renderer.upscaler.showAge = on ?? renderer.upscaler.showAge; return renderer.upscaler.showAge; },
        shownDetail: (share?: number) => { if (share !== undefined && share >= 0 && share <= 1) look.shownDetail = share; return look.shownDetail; },
        height: (value?: number) => { if (value === 0 || (value && value >= 90)) { lines = Math.round(value); fit(); } return renderer.height; },
        sun: (x?: number, y?: number, z?: number) => {
            if (x !== undefined && y !== undefined && z !== undefined) look.sun = [x, y, z];
            return look.sun;
        },
        warmup: () => warmupReport,
        reticle: () => false,
        /** Hides all controls and the panel circle for recording, leaving only the frame rate when shown. */
        clean: (on?: boolean): boolean => {
            const root = document.documentElement, next = on ?? !root.classList.contains('clean');
            root.classList.toggle('clean', next);
            if (next) {
                document.querySelector<HTMLDialogElement>('#keys')?.close();
                document.querySelector<HTMLDialogElement>('#atlas')?.close();
                const wheel = document.getElementById('wheel');
                if (wheel) wheel.hidden = true;
            }
            return next;
        },
        ...stage.levers,
        errors: gpu.errors,
        camera, renderer, gpu,
    };

    const steady = new Steady();
    let last = performance.now();
    let frames = 0;
    let counted = last;
    const began = last;
    let started = false;
    let settled = 0;
    let building = !!stage.buildOnly;
    let warmup = 0;
    let done: Promise<unknown> = Promise.resolve();     // the card's work up to the last frame, until `started`
    let lost = false;           // a card that is gone is always done at once: the page would run round and never show why
    // Lost before the start has come to its end: that start has failed, whatever the visitor does next, and the next one goes without the settings.
    void gpu.device.lost.then(() => { lost = true; gaveUp ||= !started; });
    const reveal = async (): Promise<void> => {
        if (!lost) kept.set('starting', false);
        if (!lost && !failed) kept.set('fell', undefined);
        await loading.finish();
        panel.show();
        document.documentElement.dataset.ready = 'true';
    };
    const loop = (now: number): void => {
        const gap = Math.min(0.1, Math.max(0, (now - last) / 1000));
        const seconds = steady.next(gap);
        last = now;
        // Who holds a key behind the start-up screen would have gone somewhere by the time it is gone. Still held then, it counts from there.
        if (!started) camera.held.clear();
        camera.step(seconds);
        // Behind the start-up screen frames follow the card's pace: the governor must not take that for the screen's.
        stage.step(seconds, started ? gap : 0);
        renderer.watch = watched || panel.measuring || renderer.timer.onFrame !== null || (started && (stage.learning?.() ?? false));
        if (!started && building) {
            renderer.buildStep(camera.view());
        } else {
            renderer.frame(camera.view(), context.getCurrentTexture().createView());
        }

        frames++;
        if (!started) {
            // Readbacks come a few frames late and may go back a little as finer bricks are asked for: show the best yet.
            settled = Math.max(settled, stage.settled());
            const bricks = renderer.drawn.pages > 0 ? ` · ${count(renderer.drawn.pages)} bricks` : '';
            loading.detail('ground', `${Math.floor(100 * settled)} %${bricks}`);
            if (building) {
                loading.share(settled * 0.8);
                if (settled >= 1 && (stage.landed?.() ?? true) || now - began > LONGEST_START) {
                    building = false;
                    renderer.charts.hurry = 99;
                }
            } else {
                warmup++;
                loading.share(0.8 + 0.1 * Math.min(1, warmup / WARM_UP));
                // The warm-up has five seconds of its own: a card that took the whole 30 for the ground still has its shadows first.
                const timedOut = now - began > LONGEST_START + (stage.buildOnly ? 5000 : 0);
                if (timedOut || (stage.buildOnly ? warmup >= WARM_UP : settled >= 1)) {
                    renderer.charts.hurry = 0;
                    started = true;
                    if (warmupPlan && !timedOut) {
                        loading.detail('ground', 'warming 0 %');
                        void warmShadePipeline(renderer, warmupPlan, share => {
                            loading.share(0.9 + 0.1 * share);
                            loading.detail('ground', `warming ${Math.floor(100 * share)} %`);
                        }).then(report => {
                            warmupReport = report;
                            frames = 0;
                            counted = last = performance.now();
                            requestAnimationFrame(loop);
                            return reveal();
                        }).catch((error: unknown) => {
                            loading.fail(error);
                            document.documentElement.dataset.ready = 'failed';
                        });
                        return;
                    }
                    void reveal();
                }
            }
        }
        if (now - counted >= 250) {
            const rate = (frames * 1000 / (now - counted)).toFixed(0);
            panel.rate(`${rate} fps`);
            if (panel.visible) panel.refresh();
            if (panel.measuring) {
                panel.row('Drawn inside', `${renderer.width} x ${renderer.height}`);
                panel.row('Shown at', `${canvas.width} x ${canvas.height}`);
                stage.rows(panel);
                const names = ['choose', 'build', 'charts', 'air', 'cut', 'hull', 'splat', 'wide', 'shade', 'filter', ...(renderer.clouds ? ['cloud shadows', 'clouds'] : []), ...(renderer.stars ? ['stars'] : []), ...(renderer.meadow ? ['meadow'] : []), ...(renderer.trees ? ['trees', 'far trees'] : []), ...(renderer.water?.enabled ? ['water'] : []), ...(renderer.cloth ? ['cloth'] : []), ...(renderer.mist ? ['fog'] : []), 'upscale', 'present'];
                names.forEach((name, i) => {
                    const t = renderer.timer.mean.get(name);
                    if (t !== undefined) panel.row(name[0]!.toUpperCase() + name.slice(1), `${t.toFixed(2)} ms`, i === 0);
                });
            }
            frames = 0;
            counted = now;
        }
        // Behind the start-up screen nobody sees how the frames follow each other: the card gets the next as soon as it has
        // done the one before the last, and so never waits. At the pace of the display the first ground took half as long again.
        if (started || lost) {
            requestAnimationFrame(loop);
        } else {
            const before = done;
            done = gpu.device.queue.onSubmittedWorkDone();
            void before.then(() => { loop(performance.now()); });
        }
    };
    // At once, seen or not: a page opened in the background has its ground when somebody turns to it.
    loop(last);
}

declare global {
    interface Window { mote: Record<string, unknown> }
}

// Should this start not come to its end, the next one goes without the settings: one of them may be too much for the card.
// Somebody who only leaves before it has come to its end is not taken for that.
kept.set('starting', true);
window.addEventListener('pagehide', () => { if (!gaveUp && document.documentElement.dataset.ready !== 'failed') kept.set('starting', false); });
const loading = new Loading();
start(loading).catch((error: unknown) => {
    loading.fail(error);
    document.documentElement.dataset.ready = 'failed';
});
