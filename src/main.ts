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
import { Camera, type Vec3 } from './camera.ts';
import { NoGpu, openGpu, type Gpu } from './gpu/device.ts';
import { Renderer } from './gpu/frame.ts';
import { Governor } from './gpu/governor.ts';
import { KeyList } from './keylist.ts';
import { Keys, hearLayout, learn, learned, recall } from './keys.ts';
import { Lighting } from './lighting.ts';
import { Loading } from './loading.ts';
import { Pace } from './pace.ts';
import { Panel, showTrouble, type Section } from './panel.ts';
import { Settings, lookOf, type Preset, type Quality } from './quality.ts';
import { flightSection, handsSection, lightSection, qualitySection, timeSection } from './sections.ts';
import { buildMarbles, marbleField, type Marbles } from './scene/marbles.ts';
import { Day, sunHeight } from './world/day.ts';
import { MOST_FAMILIES, RADIUS, ROOM_SHARE, buildGround, largestRoom, roomOf } from './world/ground.ts';
import { PLACES, gaze, placeOf, type Place } from './world/places.ts';
import { Steady } from './steady.ts';
import { Kept, within } from './store.ts';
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

const HOURS = 15.5;                         // when the walk begins; where: src/world/places.ts
const STAND = 8;                            // seconds on the ground before taking off, at most
const DRAG = 0.008;                         // hours for each pixel of mouse travel, with L held

async function ground(gpu: Gpu, renderer: Renderer, camera: Camera, list: () => void): Promise<Stage> {
    const { look } = renderer;
    // The store's size is a setting: more room on the card, more ground held at full detail. A buffer may be 2 GB at most.
    const largest = largestRoom(gpu.device.limits);
    const share = Math.min(number('room', failed ? ROOM_SHARE : within(kept.get('room'), 0.5, 4.2, ROOM_SHARE)), largest);
    // Compile all pipelines uncontended first (avoiding GPU-process IPC stalls during FXC/Tint compilation),
    // then run fast buildStep() ticks (skipping Shade/Charts/Splat/Filter/Upscale) until ground settles.
    const frame = renderer.prepare(false);
    const [scene] = await Promise.all([buildGround(gpu, roomOf(share)), renderer.prepare(true), frame]);
    await renderer.setScene(scene);
    camera.round = true;
    renderer.round = true;
    let place: Place = placeOf(options.get('at') ?? 'start') ?? PLACES.start;
    const walker = new Walker();
    const day = new Day(place.at, HOURS);
    look.sun = day.sun;
    const at_ = (hours: number): void => { day.set(hours); look.sun = day.sun; };
    let dragging = false;
    window.addEventListener('keydown', (event) => { if (camera.keys.of(event.code) === 'sun' && !event.ctrlKey && !event.metaKey && !event.altKey) dragging = true; });
    window.addEventListener('keyup', (event) => { if (camera.keys.of(event.code) === 'sun') dragging = false; });
    window.addEventListener('blur', () => { dragging = false; });
    camera.grab = (x) => { if (dragging) at_(day.hours + x * DRAG); return dragging; };
    renderer.onFeet = (from, heights, probes) => walker.hear(from, heights, probes);
    camera.guide = (_, wish) => walker.guide(camera, wish);
    camera.halt = () => walker.halt(camera);
    // The ground on screen is fine enough once no more than 0.2 % of its bricks are too coarse: the mark the log
    // measured cold starts by (2026-12-18, "Ground that settles").
    const settled = (): number => {
        const { pages, late } = renderer.drawn;
        return pages === 0 ? 0 : late <= pages * 0.002 ? 1 : Math.min(0.99, 1 - late / pages);
    };
    // Visitors expect to fly. The eye is set down on the ground first, by walking, and takes off once the screen has
    // settled and the ground under it has held it still for a second: taken off at the first touch, it hung 9.5 m up once
    // the coarse ground below grew fine, and with the screen settled alone, 3 m (the ground underfoot is out of view).
    // A card that never settles takes off after `STAND` seconds on the ground all the same.
    let landing = false;
    let stood = 0;
    let still = 0;
    let height = 0;
    // Each way to move has its own speed, set with the wheel, and comes back to it.
    const speeds = { foot: 3, air: 40 };
    const walk = (on: boolean): void => {
        landing = false;
        if (on !== camera.walking) speeds[camera.walking ? 'foot' : 'air'] = camera.speed;
        camera.walking = on;
        camera.speed = speeds[on ? 'foot' : 'air'];
    };
    const at = (away: number): Vec3 => place.at.map((v) => v / Math.hypot(...place.at) * away) as Vec3;
    const home = (): void => {
        const eye = at(RADIUS + 15000);
        const ahead = gaze(place);
        camera.look(eye, eye.map((v, k) => v + ahead[k]!) as Vec3);
        walk(true);
        [speeds.foot, speeds.air] = [3, 40];
        camera.speed = speeds.foot;
        landing = true;
        stood = still = height = 0;
        walker.forget();
    };
    const orbit = (): void => {
        walk(false);
        walker.forget();
        camera.look(at(RADIUS * 2.9), [0, 0, 0]);
    };
    const go = (where: string): boolean => {
        const next = placeOf(where);
        if (!next) return false;
        if (next !== place) {
            place = next;
            day.move(place.at);
            look.sun = day.sun;
            home();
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
    return {
        sections: [
            flightSection(camera, { home, list, orbit, walk, clearance: () => walker.clearance, keep: () => keepFlight(camera) }),
            timeSection(day, { places: Object.keys(PLACES), place: () => Object.entries(PLACES).find(([, p]) => p === place)?.[0] ?? '', go, at: at_ }),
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
            time: (hours?: number) => { if (hours !== undefined) at_(hours); return day.hours; },
            ground: scene, walker, governor,
            /** To another place, by its name in places.ts or as three numbers. R comes back to it, and the clock is that of the new place. */
            go: (...where: [string] | [number, number, number] | []) => (where.length === 0 || go(where.join()) ? place.at.join(', ')
                : `No such place. There are ${Object.keys(PLACES).join(', ')}; or three numbers, a direction from the middle of the world`),
            govern: (on?: boolean) => { governed = on ?? governed; return governed; },
            making: (ms?: number) => { if (ms !== undefined && ms >= 0) governor.seenMs = ms; return governor.seenMs; },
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
        // Whoever goes to orbit or takes off behind the start-up screen is not waited for: that eye never comes down.
        landed: () => !landing || walker.clearance < 5,
        step: (seconds, gap) => {
            governor.tick(gap * 1000);
            walker.step(camera, renderer, seconds);
            if (landing && walker.clearance < 3) {
                const r = Math.hypot(...camera.eye);
                still = Math.abs(r - height) < 0.01 ? still + seconds : 0;
                height = r;
                stood += seconds;
                if (stood > STAND || (still > 1 && settled() === 1)) walk(false);
            }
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
    const listed = (): void => { camera.held.clear(); list.open(); };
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
    ]);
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
        /** How far the charts of a low sun are squeezed onto the ground: `relief` in src/gpu/charts.ts. */
        relief: (value?: number) => { if (value !== undefined && value >= 0) renderer.charts.relief = value; return renderer.charts.relief; },
        softer: (value?: number) => { if (value !== undefined && value >= 0) look.softer = value; return look.softer; },
        haze: (value?: number) => { if (value !== undefined && value >= 0) look.haze = value; return look.haze; },
        skyline: (on?: boolean) => { look.skyline = on ?? look.skyline; return look.skyline; },
        upscale: (on?: boolean) => { if (on !== undefined) settings.set({ smooth: on }); return look.upscale; },
        /** One of the sets, or any of the values that make one: src/quality.ts. */
        quality: (wanted?: Preset | Partial<Quality>) => { if (wanted !== undefined) settings.set(wanted); return { set: settings.preset ?? 'own', ...settings.now }; },
        /** Has each pass timed although no numbers are shown, for whoever reads `renderer.timer`. */
        watch: (on?: boolean) => { watched = on ?? watched; return watched; },
        sharpen: (value?: number) => { if (value !== undefined && value >= 0 && value <= 1) renderer.upscaler.sharpness = value; return renderer.upscaler.sharpness; },
        history: (frames?: number) => { if (frames !== undefined && frames >= 1) renderer.upscaler.most = frames; return renderer.upscaler.most; },
        ages: (on?: boolean) => { renderer.upscaler.showAge = on ?? renderer.upscaler.showAge; return renderer.upscaler.showAge; },
        shownDetail: (share?: number) => { if (share !== undefined && share >= 0 && share <= 1) look.shownDetail = share; return look.shownDetail; },
        height: (value?: number) => { if (value === 0 || (value && value >= 90)) { lines = Math.round(value); fit(); } return renderer.height; },
        sun: (x?: number, y?: number, z?: number) => {
            if (x !== undefined && y !== undefined && z !== undefined) look.sun = [x, y, z];
            return look.sun;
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
            if (building) {
                loading.share(settled * 0.9);
                loading.detail('ground', `${Math.floor(100 * settled)} %${bricks}`);
                const groundDone = settled >= 1 && (stage.landed?.() ?? true);
                if (groundDone || now - began > LONGEST_START) {
                    building = false;
                    renderer.charts.hurry = 99;
                }
            } else {
                warmup++;
                loading.share(0.9 + 0.1 * Math.min(1, warmup / WARM_UP));
                loading.detail('ground', `${Math.floor(100 * settled)} %${bricks}`);
                // The warm-up has five seconds of its own: a card that took the whole 30 for the ground still has its shadows first.
                if (stage.buildOnly ? warmup >= WARM_UP || now - began > LONGEST_START + 5000 : settled >= 1 || now - began > LONGEST_START) {
                    renderer.charts.hurry = 0;
                    started = true;
                    if (!lost) kept.set('starting', false);
                    if (!lost && !failed) kept.set('fell', undefined);
                    void loading.finish().then(() => {
                        panel.show();
                        document.documentElement.dataset.ready = 'true';
                    });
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
                const names = ['choose', 'build', 'charts', 'air', 'cut', 'hull', 'splat', 'wide', 'shade', 'filter', 'upscale', 'present'];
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
