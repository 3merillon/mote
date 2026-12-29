/**
 * WHY: the ground as a scene of the page: the planet with its weather, the day and the year, where the walk begins and how the eye comes down to it.
 * What the panel shows of all that, and what `window.mote` can turn, is handed to the page from here.
 */
import { FLIGHT_SPEED, type Camera, type Vec3 } from './camera.ts';
import type { Gpu } from './gpu/device.ts';
import type { Renderer } from './gpu/frame.ts';
import { Governor } from './gpu/governor.ts';
import { count, millions } from './panel.ts';
import { flightSection, timeSection, weatherSection } from './sections.ts';
import type { Stage } from './stage.ts';
import { within } from './store.ts';
import { failed, keepFlight, kept, number, options } from './visit.ts';
import { Day, sunHeight } from './world/day.ts';
import { MOST_FAMILIES, HIGHEST_LAND, RADIUS, ROOM_SHARE, buildGround, largestRoom, roomOf, type Ground } from './world/ground.ts';
import { VISITS, LANDMARKS, gaze, type Place } from './world/places.ts';
import { ROCKS, type RockChange, type RockName } from './world/rocks.ts';
import type { SnowFigures } from './world/snow.ts';
import { treeLocal, worldTree } from './world/tree-site.ts';
import { OUTLOOKS, destination, isOutlook, opening } from './world/outlooks.ts';
import { Walker } from './world/walker.ts';
import { Weather } from './world/weather.ts';

const HOURS = 15.5;                         // fallback for places without a surveyed time
const YEAR_PACE = 0.5;                      // years a minute when the year runs
const STAND = 8;                            // seconds on the ground before taking off, at most
const LEAST_ROOM = 0.1;                     // of the usual store for the ground, however little is asked for: with less there is no ground at all
const DRAG = 0.008;                         // hours for each pixel of mouse travel, with L held

export async function ground(gpu: Gpu, renderer: Renderer, camera: Camera, list: () => void): Promise<Stage> {
    const { look } = renderer;
    // The store's size is a setting: more room on the card, more ground held at full detail. A buffer may be 2 GB at most.
    const largest = largestRoom(gpu.device.limits);
    const share = Math.min(Math.max(number('room', failed ? ROOM_SHARE : within(kept.get('room'), 0.5, 4.2, ROOM_SHARE)), LEAST_ROOM), largest);
    // All programs are asked for in one breath, those the ground is made by before all others: as soon as they are there the first ground is
    // begun, and the rest is compiled beside it. Room for the charts is asked for after the ground's, in `lay`: the check that the card has
    // enough for the store must not see them.
    const room = roomOf(share);
    const ground_ = buildGround(gpu, room), frame = renderer.prepare(true);
    for (const making of [ground_, frame]) making?.catch(() => undefined);       // heard below
    const scene = await ground_;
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
    const rest = renderer.setScene(scene);
    const day = new Day(place.at, place.hours ?? HOURS);
    look.sun = day.sun;
    const at_ = (hours: number): void => { day.set(hours); look.sun = day.sun; };
    let dragging = false;
    window.addEventListener('keydown', (event) => { if (camera.keys.of(event.code) === 'sun' && !event.ctrlKey && !event.metaKey && !event.altKey) dragging = true; });
    window.addEventListener('keyup', (event) => { if (camera.keys.of(event.code) === 'sun') dragging = false; });
    window.addEventListener('blur', () => { dragging = false; });
    camera.grab = (x) => { if (dragging) at_(day.hours + x * DRAG); return dragging; };
    renderer.onFeet = (from, heights, probes) => walker.hear(from, heights, probes);
    camera.guide = (_, wish, seconds) => walker.guide(camera, wish, seconds);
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
            flightSection(camera, {
                home, list, orbit, unstick, walk, clearance: () => walker.clearance, movingAt: () => walker.movingAt(camera), keep: () => keepFlight(camera),
                reset: () => {
                    camera.speeds = { foot: 3, air: FLIGHT_SPEED };
                    walk(false);
                    camera.flight = 'level';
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
            weatherSection(weather, renderer.snow),
        ],
        room: { bytes: scene.bytes, now: share, most: largest, begin: (times) => again(times, true) },
        load: () => (governed ? governor.rest : last),
        learning: () => governed && !governor.learned && scene.stats.waiting > 0,
        levers: {
            time: (hours?: number) => { if (hours !== undefined) at_(hours); return day.hours; },
            unstick, relocate,
            ground: scene, walker, governor,
            /** What holds for all rocks; and the figures of one: src/world/rocks.ts. What is given is changed, and the ground is made anew. */
            rocks: (rule?: Parameters<Ground['rocks']>[0]) => scene.rocks(rule),
            rock: (name: RockName, figures?: RockChange) => (name in ROCKS ? scene.rock(name, figures) : `There are ${Object.keys(ROCKS).join(', ')}`),
            /** The weather by name, or single figures of it: src/world/weather.ts. */
            weather: (what?: Parameters<Weather['set']>[0]) => weather.set(what),
            season,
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
            if (day.advancing) { day.step(seconds); look.sun = day.sun; }
            renderer.charts.forecast = day.forecast;
            if (date.pace !== 0) {
                const year = date.year + date.pace * seconds / 60;
                season(year - Math.floor(year));
            }
            weather.at(performance.now() / 1000, camera.eye, date.year);
            renderer.snow.fallen = weather.fallen;
            renderer.rained = weather.wet;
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
            walker.step(camera, renderer, seconds, landing);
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
