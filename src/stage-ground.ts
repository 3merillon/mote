/**
 * WHY: the ground as a scene of the page: the planet with its weather, the day and the year, where the walk begins and how the eye comes down to it.
 * What the panel shows of all that, and what `window.mote` can turn, is handed to the page from here.
 */
import { FLIGHT_SPEED, type Camera, type Vec3 } from './camera.ts';
import type { Gpu } from './gpu/device.ts';
import { MIDDLE, wayThrough, type Aiming } from './gpu/look.ts';
import type { Renderer } from './gpu/frame.ts';
import { Governor } from './gpu/governor.ts';
import { askConfirm, count, millions } from './panel.ts';
import { REPLACES, flightSection, groundSection, timeSection, weatherSection } from './sections.ts';
import { SpadeRing } from './spade-ring.ts';
import type { Stage } from './stage.ts';
import { within } from './store.ts';
import { minus, unit } from './vectors.ts';
import { failed, keepFlight, kept, number, options } from './visit.ts';
import { Day, sunHeight } from './world/day.ts';
import { HOME, WORLDS, type WorldName } from './world/broken.ts';
import { EditKeeper, keptEdits, type Shut, type Written } from './world/edit-store.ts';
import { MOST_ROUNDS } from './world/edits.ts';
import { MOST_FAMILIES, HIGHEST_LAND, RADIUS, ROOM_SHARE, beginGround, largestRoom, roomOf, type Ground } from './world/ground.ts';
import { VISITS, LANDMARKS, gaze, type Place } from './world/places.ts';
import { ROCKS, type RockChange, type RockName } from './world/rocks.ts';
import { packed } from './world/shapes.ts';
import { SHOWS, Show, type ShowName } from './world/show.ts';
import type { SnowFigures } from './world/snow.ts';
import { Spade } from './world/spade.ts';
import { treeLocal, worldTree } from './world/tree-site.ts';
import { OUTLOOKS, destination, isOutlook, opening } from './world/outlooks.ts';
import { Pieces } from './world/pieces.ts';
import { Rise } from './world/rise.ts';
import { Walker } from './world/walker.ts';
import { Weather } from './world/weather.ts';
import { WRECKS, isWreck, wreckPlace, wreckWay, type WreckName } from './world/wrecks.ts';

const HOURS = 15.5;                         // fallback for places without a surveyed time
const YEAR_PACE = 0.5;                      // years a minute when the year runs
const STAND = 8;                            // seconds on the ground before taking off, at most
const LEAST_ROOM = 0.1;                     // of the usual store for the ground, however little is asked for: with less there is no ground at all
const NO_LAND = 1e-4;                       // share of the land
const LONGEST_ANEW = 900;                   // frames that a world made whole again may take to be there
const WAITS = 8000;                         // milliseconds that whoever measures waits for what is on its way into the picture
const STILL = 5e-4;                         // of the way to the ground, and radians: an eye that moves less in a frame rests
const DRAG = 0.008;                         // hours for each pixel of mouse travel, with L held

export async function ground(gpu: Gpu, renderer: Renderer, camera: Camera, list: () => void): Promise<Stage> {
    const { look } = renderer;
    // The store's size is a setting: more room on the card, more ground held at full detail. A buffer may be 2 GB at most.
    const largest = largestRoom(gpu.device.limits);
    const share = Math.min(Math.max(number('room', failed ? ROOM_SHARE : within(kept.get('room'), 0.5, 4.2, ROOM_SHARE)), LEAST_ROOM), largest);
    // All programs are asked for in one breath, those the ground is made by before all others: as soon as they are there the first ground is
    // begun, and the rest is compiled beside it. Room for the sun's view is asked for after the ground's, in `lay`: the check that the card has
    // enough for the store must not see them.
    const room = roomOf(share);
    // What only digging needs comes last, and the start-up screen waits for that too: compiled when somebody took the spade, it held up the picture for seconds.
    const ground_ = beginGround(gpu, room), frame = renderer.prepare(true), tools = renderer.tools();
    for (const making of [ground_, frame, tools]) making.catch(() => undefined);       // heard below
    let saves = kept.get('saves') === true;
    /** The test world that is shown in place of the visitor's own: src/world/wrecks.ts. */
    const asked = options.get('wreck');
    let wreck: WreckName | null = isWreck(asked) ? asked : null;
    const [scene, found] = await Promise.all([ground_, saves && !wreck ? keptEdits(ground_) : null]);
    let digs = true;
    const ready = scene.tools.catch((why: unknown) => { digs = false; console.error('Nobody can dig here:', why); });
    const stored = found === 'unknown' ? null : found?.world ?? null;
    if (wreck || stored) await ready;
    // A start that failed may have failed over what was dug: the next one shows the world without it, and it stays written down.
    const dug = failed || options.has('whole') || !digs ? null : stored;
    if (wreck) scene.shaped(packed(WRECKS[wreck].shapes())); else if (dug) scene.shaped(dug.bytes);
    await renderer.lay(scene);
    camera.round = true;
    renderer.round = true;
    const walker = new Walker();
    let place: Place = destination(options.get('at') ?? '') ?? opening;
    let date = { year: 0.5, pace: 0 };
    const weather = new Weather();
    const season = (year?: number, pace?: number): { year: number; pace: number } => {
        date = { year: year ?? date.year, pace: pace ?? date.pace };
        renderer.snow.year = date.year;
        return date;
    };
    const rest = Promise.all([renderer.setScene(scene), ready, tools.catch(() => undefined)]);
    const day = new Day(place.at, place.hours ?? HOURS);
    look.sun = day.sun;
    const at_ = (hours: number): void => { day.set(hours); look.sun = day.sun; };
    let dragging = false;
    window.addEventListener('keydown', (event) => { if (camera.keys.of(event.code) === 'sun' && !event.ctrlKey && !event.metaKey && !event.altKey) dragging = true; });
    window.addEventListener('keyup', (event) => { if (camera.keys.of(event.code) === 'sun') dragging = false; });
    window.addEventListener('blur', () => { dragging = false; });
    camera.grab = (x) => { if (dragging) at_(day.hours + x * DRAG); return dragging; };
    camera.guide = (_, wish, seconds) => walker.guide(camera, wish, seconds);
    camera.halt = () => walker.halt(camera);
    // The ground on screen is fine enough once no more than 0.2 % of its bricks are too coarse: the mark the log
    // measured cold starts by (2026-12-18, "Ground that settles").
    const settled = (): number => {
        const { pages, late } = renderer.drawn;
        // Where no land is left, none will come.
        if (pages === 0) return (scene.greats?.hold.land ?? 1) < NO_LAND ? 1 : 0;
        return late <= pages * 0.002 && !pieces.starting ? 1 : Math.min(0.99, 1 - late / pages);
    };
    // Visitors expect to fly. The eye is set down on the ground first, by walking, and takes off once the screen has
    // settled and the ground under it has held it still for a second: taken off at the first touch, it hung 9.5 m up once
    // the coarse ground below grew fine, and with the screen settled alone, 3 m (the ground underfoot is out of view).
    // A card that never settles takes off after `STAND` seconds on the ground all the same.
    let landing = false;
    let stood = 0;
    let still = 0;
    let height = 0;
    const walk = (on: boolean): void => {
        landing = false;
        camera.walking = on;
    };
    const at = (away: number): Vec3 => place.at.map((v) => v / Math.hypot(...place.at) * away) as Vec3;
    // Preset overlooks use the surveyed ground radius. Foot views use normal terrain-following landing.
    const crownVisits = !worldTree ? [] : Object.entries(LANDMARKS).filter(([, item]) => item[1] === 'World tree')
        .map(([name]) => VISITS[name as keyof typeof VISITS] as Place);
    let visited = false, jump = 0;
    const visit = (view?: string): void => {
        // A photograph has one surveyed eye and lens direction, regardless of how
        // the visitor moves. Preserve both wheels, flight controls and walk mode.
        if (isOutlook(place)) {
            const eye = at(place.radius);
            const ahead = gaze(place);
            camera.look(eye, eye.map((x, i) => x + ahead[i]!) as Vec3);
            camera.pitch = place.pitch;
            landing = false;
            jump = visited ? 1 : 0;
            visited = true;
            renderer.upscaler.forget();
            walker.forget();
            return;
        }
        const survey = place.survey;
        // An altitude over sea level doesn't tell us how far we can descend safely.
        const tree = worldTree && (crownVisits.includes(place) || treeLocal(place.at)[0] / Math.hypot(...place.at) > 0.99979);
        if (survey?.ground === undefined && (view !== 'foot' || tree)) view = undefined;
        const lift = view === 'air' ? 225 : view === 'ridge' ? 26 : view === 'foot' ? 0 : survey?.above ?? 0;
        const overhead = !!survey && (lift > 0 || (tree && lift < 0));
        const ceiling = tree ? 144000 : HIGHEST_LAND;
        const eye = at(overhead ? (survey.ground ?? RADIUS) + lift : RADIUS + ceiling);
        // Only explicit jumps. Never withhold a frame during a flight or turn.
        jump = visited && overhead && tree && Math.hypot(eye[0]-camera.eye[0],eye[1]-camera.eye[1],eye[2]-camera.eye[2]) > 120 ? 1 : 0;
        visited = true;
        const ahead = gaze(place);
        camera.look(eye, eye.map((v, k) => v + ahead[k]!) as Vec3);
        walk(!overhead);
        if (survey) camera.pitch = view === 'air' ? -0.32 : view === 'ridge' ? -0.45 : view === 'foot' ? -0.15 : survey.pitch;
        camera.speeds = { foot: 3, air: lift > 5000 ? 560 : FLIGHT_SPEED };
        landing = !overhead;
        stood = still = height = 0;
        walker.forget();
    };
    const home = (): void => visit();
    const orbit = (): void => {
        walk(false);
        walker.forget();
        camera.look(at(RADIUS * 2.9), [0, 0, 0]);
    };
    const unstick = (): number => {
        landing = false;
        return walker.unstick(camera);
    };
    const go = (where: string): boolean => {
        const next = destination(where);
        if (!next) return false;
        if (next !== place || isOutlook(next)) {
            place = next;
            day.move(place.at);
            if (place.hours !== undefined) day.set(place.hours);
            look.sun = day.sun;
            home();
        }
        return true;
    };
    const rocks = (Object.keys(ROCKS) as RockName[]).sort((a,b) => ROCKS[a].id - ROCKS[b].id);
    const landmarks = (Object.keys(LANDMARKS) as (keyof typeof LANDMARKS)[])
        .filter(key=>worldTree || LANDMARKS[key][1]!=='World tree');
    const stops = [...rocks, ...landmarks];
    const places = OUTLOOKS.map(({ key, name, group }) => [key, name, group] as const);
    const relocate = (where?: number | string, view?: 'air' | 'ridge' | 'foot') => {
        const menu = stops.map((name,i) => (i+1) + '. ' + name);
        if (where === undefined) return menu;
        const key = String(where).trim().toLowerCase();
        if (OUTLOOKS.some(o => o.key === key)) {
            go(key);
            return key;
        }
        const name = /^\d+$/.test(key) ? stops[Number(key)-1] : stops.find(x => x === key);
        if (!name) return menu;
        place = VISITS[name];
        day.move(place.at);
        at_(place.hours ?? HOURS);
        visit(view);
        return menu[stops.indexOf(name)];
    };
    visit(options.get('view') ?? undefined);
    /** To where the whole of a test world is seen. */
    const before = (name: WreckName): void => {
        const { from, to, sun } = WRECKS[name] as (typeof WRECKS)[WreckName] & { to?: readonly [number, number, number] };
        walk(false);
        walker.forget();
        camera.flight = 'free';
        camera.look(wreckPlace(from), wreckPlace(to ?? [0, 0, 0]));
        look.sun = wreckWay(sun);
    };
    if (wreck) before(wreck);
    // What changes the ground: src/world/edits.ts.
    const { edits } = scene, pieces = new Pieces(gpu, renderer, scene), spade = new Spade(pieces), show = new Show(edits, pieces, renderer), rise = new Rise(edits, walker);
    renderer.onFeet = (from, heights, probes) => { pieces.feel(from, heights, probes); walker.hear(from, heights, probes); };
    const canvas = document.getElementById('view') as HTMLCanvasElement, ring = new SpadeRing(canvas, camera, spade, () => dragging);
    renderer.bite.timber = scene.timber;
    /** The test world that is shown in place of the visitor's own. Nothing of it is written down, or it would be written over theirs. */
    let broken: WorldName | null = null;
    const shown = (): boolean => broken !== null || wreck !== null;
    /** The visitor's own world, while a test world is shown in its place. Nothing has been done to that of a page which began with one. */
    let own: Written | null = shown() ? { bytes: new ArrayBuffer(0), pieces: [] } : null;
    const aside = (): void => { own ??= { bytes: edits.written(), pieces: pieces.written() }; };
    const keeper = new EditKeeper(() => own ?? { bytes: edits.written(), pieces: pieces.written() });
    edits.onChange = pieces.onChange = () => { if (!shown()) keeper.changed(); };
    // What is written down and not shown would be written over by the first bite.
    if (found) keeper.join(found === 'unknown' ? '' : found.mark, found === 'unknown' || edits.refused > 0 ? 'unread' : stored && !dug ? 'hidden' : '');
    const SHUT: Readonly<Record<Shut, string>> = {
        '': '',
        unread: 'What was dug here before could not be read, or not all of it. If there is anything, it stays as it is, and what you dig now is not kept. Loading the page again may bring it back.',
        hidden: `What you dug before is not shown. It is kept${options.has('whole') ? '' : ': load the page again to see it'}. What you dig now is not.`,
        other: 'Another tab has saved its world since. That one is kept, and what you dig here is not. Load the page again to go on with it.',
    };
    /** Somebody wanted the world in the store gone, and it is still there. */
    let stuck = false;
    if (dug) pieces.restore(dug.pieces);
    // A piece that is still rolling lies where it is now, and not where it was when something was last dug. And what came into the picture in the very last frame has not told of itself yet.
    const rolls = (): boolean => !shown() && pieces.count > 0 && pieces.busy;
    window.addEventListener('pagehide', () => { edits.done(); keeper.leaves(rolls()); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) return; edits.done(); if (rolls()) keeper.changed(); void keeper.now(); });
    let wanted: ShowName | null = null;         // it begins as soon as it is known where one looks
    const aiming: Aiming = {
        // What there is to watch happens in the middle of the picture: whoever asks for it has the cursor on the panel.
        on: () => (wanted ? MIDDLE : ring.on()),
        version: () => pieces.state,
        hear: (aim) => {
            spade.hear(spade.inHand ? aim : null);
            if (wanted && aim) { show.play(wanted, aim, camera.eye); wanted = null; }
        },
    };
    /** Frames since the world was made whole: until all of it is there again the last picture stays. */
    let anew = 0, kept_: Vec3 = [0, 0, 0];
    /** Somebody wants what is dug saved, or no longer. */
    const saving = (on: boolean): void => {
        saves = on;
        kept.set('saves', on || undefined);
        if (on) void join(); else keeper.leave();
    };
    /**
     * Ties the visitor's world to the one in the store. If nothing of it is their own yet, it gives way to that; a crater that a show made does not count. Otherwise a saved world is never written over unless somebody says so:
     * `replaces`. While a test world is shown all of that waits until their own is back.
     */
    const join = async (replaces = false): Promise<void> => {
        const wanted_ = (): boolean => saves && !shown() && !keeper.on;
        if (!wanted_()) return;
        const it = await keptEdits();
        if (it !== 'unknown' && it.world) await ready;
        if (!wanted_()) return;
        if (it === 'unknown' || (it.world && !digs)) keeper.join('', 'unread');
        else if (!it.world || replaces || (edits.owns && keeper.knows(it.mark))) { keeper.join(it.mark); if (edits.owns) keeper.changed(); }
        else if (edits.owns) {
            saving(false);
            askConfirm(REPLACES, () => { saves = true; kept.set('saves', true); void join(true); });
        } else {
            show.stop();
            pieces.clear();
            spade.drop();
            scene.shaped(it.world.bytes);
            pieces.restore(it.world.pieces);
            keeper.join(it.mark, edits.refused > 0 ? 'unread' : '');
            kept_ = [...camera.eye];
            anew = 1;
        }
    };
    const whole_ = (): void => {
        show.stop();
        pieces.clear();
        spade.drop();
        // Up out of what was dug, if he is down in it.
        const deep = edits.deepAt(camera.eye), r = Math.hypot(...camera.eye);
        kept_ = camera.eye.map((v) => v * (1 + (deep > 0 ? deep + 1.7 : 0) / r)) as Vec3;
        scene.shaped(new ArrayBuffer(0));
        if (!shown()) void keeper.whole().then((gone) => { stuck = !gone && keeper.shut === ''; });
        anew = 1;
    };
    /** One of the test worlds in place of this one, seen from one of its places: src/world/broken.ts. What was dug here is put aside, and `wreck_('none')` brings it back. */
    const world = (name?: string, from = 0): string => {
        if (name === undefined || !Object.hasOwn(WORLDS, name)) return Object.entries(WORLDS).map(([key, make]) => `${key}: ${make().sights.map((s, k) => `${k} ${s.name}`).join(', ')}`).join('\n');
        const { edits: all, sights } = WORLDS[name as WorldName](), sight = sights[Math.floor(Math.abs(from)) % sights.length]!;
        if (broken !== name) {
            aside();
            void keeper.now();
            broken = name as WorldName;
            wreck = null;
            show.stop();
            pieces.clear();
            spade.drop();
            scene.shaped(packed(all));
            anew = 1;
        }
        walk(false);
        walker.forget();
        camera.flight = 'free';
        camera.look(sight.eye, sight.to);
        kept_ = [...camera.eye];
        day.move(HOME);
        at_(sight.hours);
        renderer.upscaler.forget();
        return sight.name;
    };
    /** One of the test worlds, and 'none' for the visitor's own again. */
    const wreck_ = async (name?: string): Promise<string> => {
        if (name === 'none' ? !shown() : !isWreck(name ?? null)) return [...Object.entries(WRECKS).map(([key, { says }]) => `${key}: ${says}`), 'none: The world as it was'].join('\n');
        aside();
        await keeper.now();
        await ready;
        // Told before anything is cleared, or that would count as done to the visitor's own. And that is back before it is told of.
        if (isWreck(name ?? null)) { broken = null; wreck = name as WreckName; }
        const mine = own;
        show.stop();
        pieces.clear();
        spade.drop();
        scene.shaped(name === 'none' ? mine?.bytes ?? new ArrayBuffer(0) : packed(WRECKS[name as WreckName].shapes()));
        if (name !== 'none') before(name as WreckName);
        else {
            if (mine) pieces.restore(mine.pieces);
            broken = wreck = own = null;
            look.sun = day.sun;
            home();
            void (keeper.on ? keeper.now() : join());
        }
        kept_ = [...camera.eye];
        anew = 1;
        renderer.upscaler.forget();
        return name === 'none' ? 'The world as it was' : WRECKS[name as WreckName].says;
    };
    if (options.has('world')) world(options.get('world') ?? undefined, number('from', 0));
    const waitsForGround = (): boolean => {
        if (anew === 0) return false;
        if (++anew < 12 || (anew < LONGEST_ANEW && settled() < 1)) return true;
        anew = 0;
        renderer.upscaler.forget();
        walker.forget();
        return false;
    };
    /** The page starts again with another store for the ground. `keep`: on the next visits too, and not only at this address. */
    const again = (times: number, keep: boolean): void => {
        if (keep) kept.set('room', times);
        const address = new URL(location.href);
        // In a browser that keeps nothing the address says it.
        if (keep && kept.get('room') === times) address.searchParams.delete('room'); else address.searchParams.set('room', String(times));
        if (address.href === location.href) location.reload(); else location.href = address.href;
    };
    // Paces the making of ground: see governor.ts. `mote.govern(false)` lets it rest, to see what it does.
    const governor = new Governor(MOST_FAMILIES);
    let governed = true;
    renderer.timer.onWhole = (ms) => {
        // Each pass is timed only while the readouts are shown, or for the first ground made in view. What was measured last says nothing of the ground made since.
        const making = renderer.watch ? renderer.timer.mean.get('build') : undefined;
        if (governed) governor.hear(ms, MOST_FAMILIES, scene.stats.waiting > 0, renderer.drawn.late / Math.max(1, renderer.drawn.pages), making);
        whole = Math.max(whole, ms);
        last = ms;
    };
    let whole = 0, last = 0;
    let was: { eye: Vec3; ahead: Vec3 } = { eye: [...camera.eye], ahead: camera.view().ahead };
    let lastMade = 0;
    let lastAt = performance.now();
    let worst = 0;
    return {
        sections: [
            flightSection(camera, {
                home, list, orbit, unstick, walk, clearance: () => walker.clearance, movingAt: () => walker.movingAt(camera), keep: () => keepFlight(camera),
                reset: () => {
                    camera.speeds = { foot: 3, air: FLIGHT_SPEED };
                    walk(false);
                    camera.flight = 'free';
                    camera.glide = 0;
                    camera.straighten();
                    keepFlight(camera);
                },
            }),
            timeSection(camera, day, {
                places, place: () => isOutlook(place) ? place.key : Object.entries(VISITS).find(([, p]) => p === place)?.[0] ?? '', go, at: at_,
                season, yearRuns: (on) => { season(undefined, on ? YEAR_PACE : 0); },
                reset: () => {
                    day.running = false;
                    at_(place.hours ?? HOURS);
                    season(0.5, 0);
                },
            }),
            groundSection(camera, spade, {
                count: () => edits.count, coming: () => edits.busy, readies: () => pieces.readies, canUndo: () => pieces.canUndo, canRedo: () => pieces.canRedo,
                undo: () => { show.stop(); pieces.undo(); }, redo: () => pieces.redo(), whole: whole_, able: () => digs, stored: () => keeper.shut !== '', lamp: () => look.lantern > 0, light: (on) => { look.lantern = on ? 1 : 0; }, saves: () => saves, save: saving, kept: () => (shown() ? 'no, this is a test world' : !saves ? 'no' : keeper.fails ? 'no, this browser would not' : keeper.shut ? 'not on this visit' : !keeper.on || keeper.waiting ? 'in a moment' : 'on this device'), play: (name) => { wanted = name; }, playing: () => show.playing,
            }),
            weatherSection(weather, renderer.snow),
        ],
        hint: () => (stuck ? 'The world is whole here, but the saved one could not be deleted: this browser would not.' : SHUT[keeper.shut]),
        clear: () => keeper.clear(),
        room: { bytes: scene.bytes, now: share, most: largest, begin: (times) => again(times, true) },
        untouched: async () => {
            show.stop();
            const began = performance.now();
            while ((edits.busy || spade.works.length > 0) && performance.now() - began < WAITS) await new Promise((done) => setTimeout(done, 20));
            spade.drop();
            if (keeper.waiting) void keeper.now();
            keeper.rests = true;
            const all = pieces.aside(), dug = scene.aside();
            return {
                ground: scene,
                back: () => {
                    const some = edits.count > 0;
                    dug();
                    all();
                    keeper.rests = false;
                    // The last picture stays until the ground is what it was.
                    if (some || edits.count > 0) { kept_ = [...camera.eye]; anew = 1; }
                },
            };
        },
        load: () => (governed ? governor.rest : last),
        learning: () => governed && !governor.learned && scene.stats.waiting > 0,
        levers: {
            time: (hours?: number) => { if (hours !== undefined) at_(hours); return day.hours; },
            unstick, relocate,
            ground: scene, walker, governor,
            /** What holds for all rocks; and the figures of one: src/world/rocks.ts. What is given is changed, and the ground is made anew. */
            rocks: (rule?: Parameters<Ground['rocks']>[0]) => scene.rocks(rule),
            rock: (name: RockName, figures?: RockChange) => (Object.hasOwn(ROCKS, name) ? scene.rock(name, figures) : `There are ${Object.keys(ROCKS).join(', ')}`),
            /** The weather by name, or single figures of it: src/world/weather.ts. */
            weather: (what?: Parameters<Weather['set']>[0]) => weather.set(what),
            season,
            /** What changes the ground: src/world/edits.ts. `mote.edits.add([{ at, radius }])` digs a ball out, `ground: true` puts one in. */
            edits, spade, pieces, world,
            /** How bright the lamp is that shines where no sky does, times what is usual. 0: it is out. */
            lamp: (value?: number) => { if (value !== undefined && value >= 0) look.lantern = value; return look.lantern; },
            /** A planet that is hardly there any more, to look at its air: src/world/wrecks.ts. */
            wreck: (name?: string) => wreck_(name),
            /** Something to watch, where one looks: 'rock', 'crater', 'rain', 'great'. */
            play: (name?: ShowName) => { if (name && Object.hasOwn(SHOWS, name)) wanted = name; return Object.keys(SHOWS).join(', '); },
            /** Metres of snow laid over all there is, or taken off; or its figures, `falls` and more: src/world/snow.ts. Without anything: what they are. */
            snow: (more?: number | Partial<Pick<SnowFigures, 'falls' | 'more' | 'glints' | 'swept'>>) => Object.assign(renderer.snow, typeof more === 'number' ? { more } : more),
            /** To another place, by its name in places.ts or as three numbers. R comes back to it, and the clock is that of the new place. */
            go: (...where: [string] | [number, number, number] | []) => (where.length === 0 || go(where.join()) ? place.at.join(', ')
                : `No such place. There are ${Object.keys(VISITS).join(', ')}; or three numbers, a direction from the middle of the world`),
            govern: (on?: boolean) => { governed = on ?? governed; return governed; },
            making: (ms?: number) => { if (ms !== undefined && ms >= 0) governor.seenMs = ms; return governor.seenMs; },
            // A new size of store means a new store: the page starts again with it.
            room: (times?: number) => {
                if (times !== undefined && times > 0 && times !== share) again(Math.min(Math.max(times, LEAST_ROOM), largest), false);
                return share;
            },
        },
        settled,
        arriving: () => {
            if (waitsForGround()) return true;
            if (!jump) return false;
            jump++;
            if (jump <= 12 || (jump < 105 && (settled() < 1 || renderer.drawn.worst > 2.2 || renderer.drawn.wide))) return true;
            jump = 0;
            renderer.upscaler.forget();
            return false;
        },
        buildOnly: true,
        rest,
        // A jump to orbit or a manual takeoff cancels the initial landing.
        landed: () => !landing || walker.clearance < 5,
        step: (seconds, gap) => {
            governor.tick(gap * 1000);
            const { ahead } = camera.view();
            governor.rushing = edits.busy && Math.hypot(...minus(camera.eye, was.eye)) < STILL * Math.max(1, walker.clearance) && Math.hypot(...minus(ahead, was.ahead)) < STILL;
            was = { eye: [...camera.eye], ahead };
            const families = governor.now(MOST_FAMILIES * MOST_ROUNDS);
            edits.atOnce = governed ? Math.ceil(families / MOST_FAMILIES) : 1;
            renderer.share = governed ? families / MOST_FAMILIES : 1;
            edits.done();
            if (!digs) { spade.inHand = false; wanted = null; }
            spade.step();
            show.step(gap, camera.eye);
            pieces.step(seconds, camera.eye, camera.view().ahead);
            renderer.aiming = spade.inHand || wanted ? aiming : null;
            ring.draw(gap > 0);
            renderer.bite.mark = gap > 0 && spade.inHand ? spade.mark(camera.eye, unit(wayThrough(camera.view(), ring.on(), canvas.clientWidth / Math.max(1, canvas.clientHeight)))) : null;
            renderer.glow.works = gap > 0 ? pieces.works(spade.works) : [];
            if (day.running) { day.step(seconds); look.sun = day.sun; }
            if (date.pace !== 0) {
                const year = date.year + date.pace * seconds / 60;
                season(year - Math.floor(year));
            }
            weather.at(performance.now() / 1000, camera.eye, date.year);
            renderer.snow.fallen = weather.fallen;
            renderer.rained = weather.wet;
            // No ground to stand on for the moment.
            if (anew > 0) { camera.eye = [...kept_]; return; }
            // Streaming after a long jump can put the coarse parent on the
            // wrong side of a roof. Wait for the new surface before collision.
            if (jump && isOutlook(place) && Math.hypot(...camera.motion) < 0.01) {
                renderer.feet = { at: [...camera.eye], down: place.at.map(x => -x) as Vec3 };
                renderer.deep = 1.7;
                renderer.soon = null;
                renderer.speed = [0, 0, 0];
                renderer.moving = false;
                return;
            }
            walker.peak = Math.max(walker.peak, edits.highest);
            const from = camera.eye;
            if (rise.step(camera, seconds)) {
                renderer.speed = camera.eye.map((v, i) => (v - from[i]!) / Math.max(seconds, 0.001)) as Vec3;
                renderer.soon = null;
                renderer.moving = true;
                return;
            }
            walker.step(camera, renderer, seconds, landing || rise.under(camera));
            if (landing && walker.clearance < 3) {
                const r = Math.hypot(...camera.eye);
                still = Math.abs(r - height) < 0.01 ? still + seconds : 0;
                height = r;
                stood += seconds;
                if (stood > STAND || (still > 1 && settled() === 1)) walk(false);
            }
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
