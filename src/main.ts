/**
 * WHY: the page. It opens the card, builds the scene (stage-ground.ts), and runs the loop, behind a start-up screen until the first
 * ground is in (loading.ts). `window.mote` holds the levers (levers.ts). What stands in the panel is in sections.ts, and what of it
 * a person set is kept (store.ts, visit.ts).
 *
 * Address options: ?scene=marbles (step 1), ?splats=20 (millions, marbles only), ?height=1440 (lines drawn
 * inside; the upscaler makes up the window's own, or with smoothing off a stretch; without it every pixel of the window is
 * drawn), ?room=2 (terrain memory in units of 1.5 GB), ?at=granite (a name from world/places.ts or three numbers).
 */
import { BenchDialog } from './bench/profile.ts';
import { Camera } from './camera.ts';
import { NoGpu, openGpu } from './gpu/device.ts';
import { Renderer } from './gpu/frame.ts';
import { KeyList } from './keylist.ts';
import { Keys, hearLayout, learn, learned, recall } from './keys.ts';
import { leversOf } from './levers.ts';
import { Lighting } from './lighting.ts';
import { Loading } from './loading.ts';
import { Pace } from './pace.ts';
import { Panel, showTrouble } from './panel.ts';
import { lookOf } from './quality.ts';
import { handsSection, lightSection, qualitySection } from './sections.ts';
import { ground } from './stage-ground.ts';
import { marbles } from './stage-marbles.ts';
import { Steady } from './steady.ts';
import { failed, keepFlight, kept, number, options, settings } from './visit.ts';

// The engine's code has been read and runs: from here on it says itself what went wrong (index.html).
document.documentElement.dataset.running = 'true';

/** The passes of a frame in the order in which their times are shown. What is not among them comes last: the rows have to add up to the frame. */
const PASSES: readonly string[] = ['choose', 'build', 'charts', 'air', 'cut', 'hull', 'splat', 'wide', 'ties', 'snow', 'shade', 'filter', 'upscale', 'feet', 'pop meter', 'present'];
/** The card gave up while the page started. */
let gaveUp = false;

/** Longest the start-up screen waits for the first ground once their programs are made, ms. A slow card gets the world as it comes. */
const LONGEST_START = 30000;
/** Frames drawn behind the start-up screen once the ground is there, with every chart drawn over and over. A chart from above
 * takes what lies far off from the next larger one, so what is known of the far skyline comes down one chart at a time: after 4
 * frames the charts round the eye knew of hills no further than 0.2 m off, and shade there grew darker for many seconds. */
const WARM = 24;
/** From one look at the first ground to the next while all of it is there and programs are still being compiled, ms. */
const IDLE = 40;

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

    // Pressed while the programs are still being compiled, a key the start-up screen names is kept until there is somebody to do it.
    // All of them, in turn: with the last one alone, a W after it, which people press while they wait, took the wish to orbit away.
    const early: string[] = [];
    const keep = (event: KeyboardEvent): void => { if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) early.push(event.code); };
    window.addEventListener('keydown', keep);

    const canvas = document.getElementById('view') as HTMLCanvasElement;
    const context = canvas.getContext('webgpu');
    const gpu = await openGpu(showTrouble);
    if (!context) throw new NoGpu('The browser would not draw WebGPU on this page.');
    loading.detail('card', gpu.card);
    loading.begin('shaders');
    const format = navigator.gpu.getPreferredCanvasFormat();
    const configure = (): void => context.configure({ device: gpu.device, format, alphaMode: 'opaque' });
    const reconfigure = (): void => {
        try { context.unconfigure(); } catch { /* not configured yet */ }
        configure();
    };
    configure();

    const renderer = new Renderer(gpu, format);
    const { look } = renderer;
    Object.assign(look, lookOf(settings.now));
    const light = new Lighting(look, kept, failed);
    const camera = new Camera(keys);
    camera.habits = kept.get('flight');
    camera.attach(canvas);
    const list = new KeyList(keys, () => named());
    const listed = (): void => { camera.releaseKeys(); list.open(); };
    const stage = await (options.get('scene') === 'marbles' ? marbles : ground)(gpu, renderer, camera, listed);
    let started = false;

    // Every pixel of the window is drawn unless fewer lines are asked for: the owner times the real 4K picture, and a
    // picture drawn smaller and stretched hid what 4K costs. 0 means the share of the window's own lines that the settings say.
    let lines = options.has('height') ? Math.round(number('height', 0)) : 0;
    let pace = new Pace();
    // In the screen's own pixels. A size of the page times its scale is a rounding off at 125 or 150 %, and a window moved to a screen of another scale never heard of it.
    let shown: readonly [number, number] = [canvas.clientWidth * (window.devicePixelRatio || 1), canvas.clientHeight * (window.devicePixelRatio || 1)];
    // When the picture is to be made to fit, or null. A new size empties the canvas: done where the browser tells of it, which is after the frame was drawn, the window was black as long
    // as its edge was dragged. So it is done right before a frame. And while it goes on changing, the old picture is stretched until it rests: all that is of the picture's size is made anew.
    let due: number | null = null, changed = -Infinity;
    const fit = (): void => {
        const [width, height] = shown.map((v) => Math.max(8, Math.round(v))) as [number, number];
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        const drawn = Math.max(8, lines > 0 ? Math.min(lines, canvas.height) : Math.round(canvas.height * (settings.now.inside || pace.share)));
        renderer.resize(Math.max(8, Math.round(drawn * canvas.width / canvas.height)), drawn, canvas.width, canvas.height);
    };
    new ResizeObserver(([entry]) => {
        const size = entry!.devicePixelContentBoxSize?.[0], now = performance.now();
        const next: readonly [number, number] = size ? [size.inlineSize, size.blockSize] : [canvas.clientWidth * devicePixelRatio, canvas.clientHeight * devicePixelRatio];
        if (!(next[0] > 0 && next[1] > 0)) return;
        shown = next;
        due = now - changed < 250 ? now + 150 : 0;
        changed = now;
    }).observe(canvas, { box: 'device-pixel-content-box' });
    fit();

    let watched = false;
    let benching = false;
    let schedule = (): void => undefined;
    const currentView = (): GPUTextureView | null => {
        if (document.hidden) return null;
        try { return context.getCurrentTexture().createView(); }
        catch { reconfigure(); return context.getCurrentTexture().createView(); }
    };
    const cacheBox = document.getElementById('cache') as HTMLDialogElement | null;
    const openCacheBrief = (): void => {
        camera.releaseKeys();
        document.exitPointerLock?.();
        const said = document.getElementById('cache-said');
        if (said) said.textContent = '';
        if (cacheBox && !cacheBox.open) cacheBox.showModal();
    };
    if (cacheBox) {
        for (const id of ['cache-shut', 'cache-done']) document.getElementById(id)?.addEventListener('click', () => cacheBox.close());
        for (const button of cacheBox.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
            button.addEventListener('click', () => {
                const targetId = button.dataset.copy ?? '';
                const text = document.getElementById(targetId)?.textContent?.trim() ?? '';
                const said = document.getElementById('cache-said');
                const message = button.dataset.copied ?? 'Copied to the clipboard.';
                void navigator.clipboard?.writeText?.(text).then(
                    () => { if (said) said.textContent = message; },
                    () => { if (said) said.textContent = 'Select the text above and press Ctrl+C to copy.'; },
                );
            });
        }
    }
    const benchDialog = stage.bench ? new BenchDialog({
        gpu, renderer, camera, settings, format, benchStage: stage.bench,
        currentView,
        getLines: () => lines,
        setLines: (v) => { lines = v; },
        fit,
        setPaused: (on) => {
            benching = on;
            camera.releaseKeys();
            if (!on) {
                last = performance.now() - 1000 / 60;
                counted = performance.now();
                frames = 0;
                schedule();
            }
        },
    }) : null;
    const resetDefaults = (): void => {
        kept.clear();
        const address = new URL(location.href);
        for (const param of ['room', 'height', 'at']) address.searchParams.delete(param);
        if (address.href === location.href) location.reload();
        else location.href = address.href;
    };
    const panel = new Panel(keys, kept, [
        ...stage.sections,
        lightSection(light),
        qualitySection(settings, {
            size: () => `${renderer.width} x ${renderer.height}`,
            lines: () => lines > 0,
            share: () => { lines = 0; },
            room: stage.room,
            ...(benchDialog ? { bench: () => { camera.releaseKeys(); void benchDialog.openAndRun(); } } : {}),
            ...(cacheBox ? { cacheBrief: openCacheBrief } : {}),
        }),
        handsSection(camera, { list: listed, keep: () => keepFlight(camera) }),
    ], resetDefaults);
    named = () => { keys.follow(); loading.name(keys); panel.name(); list.name(); };
    named();
    window.removeEventListener('keydown', keep);
    for (const code of early) panel.press(code);
    keys.onChange = () => { kept.set('keys', keys.kept()); named(); };
    const note = failed ? 'The last start did not come to its end, so this one began with the usual settings.' : gpu.hint;
    panel.note(note, failed);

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

    window.mote = { ...leversOf({ gpu, renderer, camera, light, settings,
        watch: (on) => { watched = on ?? watched; return watched; },
        height: (value) => { if (value === 0 || (value && value >= 90)) { lines = Math.round(value); fit(); } return renderer.height; },
        benchmark: (opts) => (benchDialog ? benchDialog.openAndRun(opts) : Promise.resolve(null)),
        reset: resetDefaults,
    }), ...stage.levers };

    const steady = new Steady();
    let last = performance.now();
    let frames = 0;
    let counted = last;
    let began = last;           // whole frames could be drawn from here on
    let settled = 0, laid = false;
    let building = !!stage.buildOnly;
    let whole = !stage.rest;    // all that a bare frame needs is there
    let readyToWarm = false;
    let failing = false;
    const complete = (): void => {
        if (!lost) kept.set('starting', false);
        if (!lost && !failed) kept.set('fell', undefined);
        document.documentElement.dataset.ready = 'true';
    };
    let warm = 0;
    let done: Promise<unknown> = Promise.resolve();     // the card's work up to the last frame, until `started`
    let lost = false;           // a card that is gone is always done at once: the page would run round and never show why
    let asleep = false;         // hidden or suspended: the canvas swapchain may be let go by the browser while nobody sees it
    let queued = false;         // one animation frame at most on its way
    // Lost before the start has come to its end: that start has failed, whatever the visitor does next, and the next one goes without the settings.
    void gpu.device.lost.then(() => { lost = true; gaveUp ||= !started; });
    const reawaken = (now: number, swapchain: boolean): void => {
        asleep = false;
        camera.releaseKeys();
        if (swapchain) reconfigure();
        renderer.upscaler.forget();
        if (due !== null) { due = null; fit(); }
        counted = now;
        last = now - 1000 / 60;
        frames = 0;
    };
    const draw = (now: number): void => {
        if (benching) return;
        if (started && !lost && (asleep || now - last > 2000)) reawaken(now, asleep);
        const gap = Math.min(0.1, Math.max(1e-4, (now - last) / 1000));
        const seconds = steady.next(gap);
        last = now;
        // Who holds a key behind the start-up screen would have gone somewhere by the time it is gone. Still held then, it counts from there.
        if (!started) camera.releaseKeys();
        if (due !== null && performance.now() >= due) { due = null; fit(); }
        camera.step(seconds);
        // Loading runs at the pace of the GPU, independent of the display.
        stage.step(seconds, started ? gap : 0);
        renderer.watch = watched || panel.measuring || renderer.timer.onFrame !== null || (started && (stage.learning?.() ?? false));
        if (!started && building) {
            renderer.buildStep(camera.view());
        } else {
            renderer.frame(camera.view(), currentView());
        }

        frames++;
        if (!started) {
            if (whole && !readyToWarm) {
                readyToWarm = true;
                began = now;
                loading.begin('ground');
            }
            // Readbacks come a few frames late and may go back a little as finer bricks are asked for: show the best yet.
            settled = Math.max(settled, stage.settled());
            const late = readyToWarm && now - began > LONGEST_START;
            loading.detail('ground', `${Math.floor(100 * settled)} %`);
            if (readyToWarm && building) loading.share(0.75 * settled);
            laid = settled >= 1 && (stage.landed?.() ?? true);
            const drew = !building;
            if (building && readyToWarm && (laid || late)) {
                building = false;
                renderer.fastForward(1.6);
                renderer.charts.hurry = 99;
            }
            if (drew) {
                warm++;
                if (stage.buildOnly) {
                    loading.share(0.75 + 0.25 * Math.min(1, warm / WARM));
                }
                if (stage.buildOnly ? warm >= WARM || now - began > LONGEST_START + 5000 : settled >= 1 || late) {
                    renderer.charts.hurry = 0;
                    started = true;
                    void loading.finish().then(() => {
                        panel.show();
                        complete();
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
                const { mean } = renderer.timer;
                [...PASSES, ...[...mean.keys()].filter((name) => !PASSES.includes(name))].forEach((name, i) => {
                    const t = mean.get(name);
                    if (t !== undefined) panel.row(name[0]!.toUpperCase() + name.slice(1), `${t.toFixed(2)} ms`, i === 0);
                });
            }
            frames = 0;
            counted = now;
        }
    };
    schedule = (): void => {
        if (queued || failing || benching) return;
        queued = true;
        requestAnimationFrame((now) => {
            queued = false;
            loop(now);
        });
    };
    const loop = (now: number): void => {
        if (failing || benching) return;
        if (started && !lost && document.hidden) { asleep = true; return; }
        // What goes wrong in a frame nobody else would hear of: the start-up screen stood for ever, or the picture did, without a word.
        try { draw(now); } catch (error) {
            failing = true;
            if (started) showTrouble(`The picture has stopped: ${error instanceof Error ? error.message : String(error)}. Reload the page to go on.`); else fail(error);
            return;
        }
        // Behind the start-up screen nobody sees how the frames follow each other: the card gets the next as soon as it has
        // done the one before the last, and so never waits. At the pace of the display the first ground took half as long again.
        if (started || lost) {
            if (!document.hidden || lost) schedule();
            else asleep = true;
        } else {
            const before = done;
            done = gpu.device.queue.onSubmittedWorkDone();
            // The ground is there, and programs are still being compiled: those get the processor.
            void before.then(() => { if (laid && !readyToWarm) setTimeout(() => { loop(performance.now()); }, IDLE); else loop(performance.now()); });
        }
    };
    const wake = (): void => {
        if (failing || lost || document.hidden) return;
        reawaken(performance.now(), true);
        if (started) schedule();
    };
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) { asleep = true; camera.releaseKeys(); }
        else wake();
    });
    document.addEventListener('resume', wake);
    window.addEventListener('pageshow', (event) => { if (event.persisted || asleep) wake(); });
    // At once, seen or not: a page opened in the background has its ground when somebody turns to it.
    loop(last);
    try { await stage.rest; } catch (error) { failing = true; throw error; }
    if (failing) return;
    whole = true;
}

declare global {
    interface Window { mote: Record<string, unknown> }
}

// Should this start not come to its end, the next one goes without the settings: one of them may be too much for the card.
// Somebody who only leaves before it has come to its end is not taken for that.
kept.set('starting', true);
window.addEventListener('pagehide', () => { if (!gaveUp && document.documentElement.dataset.ready !== 'failed') kept.set('starting', false); });
const loading = new Loading();
start(loading).catch(fail);
function fail(error: unknown): void {
    // A browser without a card is no fault of the settings: they stay as they were. Three visits like that wiped them.
    if (error instanceof NoGpu && !error.roomy) kept.set('starting', failed);
    loading.fail(error);
    document.documentElement.dataset.ready = 'failed';
}
