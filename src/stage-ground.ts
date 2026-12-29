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
import { PLACES, VISITS, LANDMARKS, gaze, placeOf, type Place } from './world/places.ts';
import { ROCKS, type RockChange, type RockName } from './world/rocks.ts';
import type { SnowFigures } from './world/snow.ts';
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
    let place: Place = placeOf(options.get('at') ?? 'pasture') ?? VISITS.pasture;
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
    let groundDepth = NaN;
    renderer.onFeet = (from, heights, probes) => { groundDepth = heights[12]!; walker.hear(from, heights, probes); };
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
    const visit = (view?: string): void => {
        const survey = place.survey;
        // An altitude over sea level doesn't tell us how far we can descend safely.
        if (survey?.ground === undefined && view !== 'foot') view = undefined;
        const lift = view === 'air' ? 225 : view === 'ridge' ? 26 : view === 'foot' ? 0 : survey?.above ?? 0;
        const overhead = !!survey && lift > 0;
        const eye = at(overhead ? (survey.ground ?? RADIUS) + lift : RADIUS + HIGHEST_LAND);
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
        const next = placeOf(where);
        if (!next) return false;
        if (next !== place) {
            place = next;
            day.move(place.at);
            if (place.hours !== undefined) day.set(place.hours);
            look.sun = day.sun;
            home();
        }
        return true;
    };
    const rocks = (Object.keys(ROCKS) as RockName[]).sort((a,b) => ROCKS[a].id - ROCKS[b].id);
    const landmarks = Object.keys(LANDMARKS) as (keyof typeof LANDMARKS)[];
    const stops = [...rocks, ...landmarks];
    const names: Record<string, string> = { start: 'Original start', redbeds: 'Red beds', organpipe: 'Organ pipes' };
    const places = (['start','valley','cliff','lowland','dry','rainforest','desert','snowfield',...landmarks, ...rocks]).map(key => {
        const landmark = Object.hasOwn(LANDMARKS, key) ? LANDMARKS[key as keyof typeof LANDMARKS] : undefined;
        const group = rocks.some(x => x === key) ? 'Rocks' : landmark?.[1] ?? 'Landscapes';
        return [key, landmark?.[0] ?? names[key] ?? key[0]!.toUpperCase() + key.slice(1), group] as const;
    });
    // Keep the numeric relocation order stable, but group picker options together.
    const sections = ['Landscapes','Mountain ranges','Stone arches','Caves and cliffs','Coasts and dunes','Ocean beds','Rocks'];
    places.sort((a,b) => sections.indexOf(a[2])-sections.indexOf(b[2]));
    const relocate = (where?: number | string, view?: 'air' | 'ridge' | 'foot') => {
        const menu = stops.map((name,i) => (i+1) + '. ' + name);
        if (where === undefined) return menu;
        const key = String(where).trim().toLowerCase();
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
    interface SavedStage {
        place: Place; eye: Vec3; ahead: Vec3; up: Vec3; flight: 'free' | 'level'; walking: boolean;
        speeds: Camera['speeds']; glide: number;
        landing: boolean; stood: number; still: number; height: number;
        hours: number; dayRunning: boolean; date: { year: number; pace: number };
        weatherName: string; weatherNow: typeof weather.now; snow: SnowFigures;
        governed: boolean;
    }
    return {
        bench: {
            roomShare: share,
            snapshot: (): SavedStage => {
                const v = camera.view();
                return {
                    place, eye: [...camera.eye], ahead: [...v.ahead], up: [...v.up],
                    flight: camera.flight, walking: camera.walking,
                    speeds: camera.speeds, glide: camera.glide,
                    landing, stood, still, height,
                    hours: day.hours, dayRunning: day.running, date: { ...season() },
                    weatherName: weather.name, weatherNow: { ...weather.now }, snow: { ...renderer.snow },
                    governed,
                };
            },
            configureStage: async (spec) => {
                landing = false;
                day.running = false;
                const next = PLACES[spec.place as keyof typeof PLACES] ?? PLACES.valley;
                place = next;
                day.move(place.at);
                at_(spec.hours);
                season(spec.year, 0);
                Object.assign(renderer.snow, { falls: 0.5, winter: 0.72, seasons: 1, more: 0, fallen: 0, glints: 1, swept: 1, year: spec.year });
                governed = spec.govern;
                renderer.share = 1;
                walk(false);
                camera.flight = 'level';
                camera.glide = 0;
                const len = Math.hypot(...place.at);
                const dir: Vec3 = [place.at[0] / len, place.at[1] / len, place.at[2] / len];
                const atR = (r: number): Vec3 => [dir[0] * r, dir[1] * r, dir[2] * r];
                const ahead = gaze(place);
                let high = RADIUS + HIGHEST_LAND;
                for (const stepH of [2000, 200, 15]) {
                    const pos = atR(high);
                    camera.look(pos, [pos[0] + ahead[0], pos[1] + ahead[1], pos[2] + ahead[2]]);
                    groundDepth = NaN;
                    renderer.feet = { at: pos, down: [-dir[0], -dir[1], -dir[2]] };
                    for (let i = 0; i < 64; i++) {
                        renderer.buildStep(camera.view());
                        if (i % 4 === 3) await gpu.device.queue.onSubmittedWorkDone();
                        if (Number.isFinite(groundDepth) && Math.abs(groundDepth) < HIGHEST_LAND + 10000 && scene.stats.waiting === 0) break;
                    }
                    await gpu.device.queue.onSubmittedWorkDone();
                    if (Number.isFinite(groundDepth) && Math.abs(groundDepth) < HIGHEST_LAND + 10000) high += groundDepth + stepH;
                }
                renderer.feet = null;
                const eye = atR(high - 15 + spec.above);
                camera.look(eye, [eye[0] + ahead[0], eye[1] + ahead[1], eye[2] + ahead[2]]);
                camera.pitch = spec.pitch;
                renderer.deep = spec.above;
                walker.forget();
            },
            stepStage: (seconds, gap, flySpeed) => {
                if (flySpeed > 0) {
                    const v = gaze(place), r = Math.hypot(...camera.eye);
                    const nx = camera.eye[0] + v[0] * flySpeed * seconds;
                    const ny = camera.eye[1] + v[1] * flySpeed * seconds;
                    const nz = camera.eye[2] + v[2] * flySpeed * seconds;
                    const nr = Math.hypot(nx, ny, nz);
                    camera.eye = [nx * r / nr, ny * r / nr, nz * r / nr];
                    renderer.speed = [v[0] * flySpeed, v[1] * flySpeed, v[2] * flySpeed];
                    renderer.moving = true;
                } else {
                    renderer.speed = [0, 0, 0];
                    renderer.moving = false;
                }
                governor.tick(gap * 1000);
                weather.at(performance.now() / 1000, camera.eye, date.year);
                renderer.snow.fallen = weather.fallen;
                renderer.rained = weather.wet;
            },
            ready: () => settled() >= 1,
            restore: async (raw) => {
                const s = raw as SavedStage;
                place = s.place;
                day.move(place.at);
                at_(s.hours);
                day.running = s.dayRunning;
                season(s.date.year, s.date.pace);
                Object.assign(renderer.snow, s.snow);
                if (s.weatherName === 'own') weather.set('own');
                else weather.set(s.weatherNow);
                governed = s.governed;
                renderer.share = 1;
                renderer.speed = [0, 0, 0];
                camera.walking = false;
                camera.flight = s.flight;
                camera.look(s.eye, [s.eye[0] + s.ahead[0] * 100, s.eye[1] + s.ahead[1] * 100, s.eye[2] + s.ahead[2] * 100]);
                if (s.flight === 'free') {
                    const cur = camera.view().up;
                    const cx = cur[1] * s.up[2] - cur[2] * s.up[1];
                    const cy = cur[2] * s.up[0] - cur[0] * s.up[2];
                    const cz = cur[0] * s.up[1] - cur[1] * s.up[0];
                    camera.roll(Math.atan2(cx * s.ahead[0] + cy * s.ahead[1] + cz * s.ahead[2], cur[0] * s.up[0] + cur[1] * s.up[1] + cur[2] * s.up[2]));
                }
                camera.walking = s.walking;
                camera.speeds = s.speeds;
                camera.glide = s.glide;
                landing = s.landing;
                stood = s.stood;
                still = s.still;
                height = s.height;
                walker.forget();
            },
        },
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
                places, place: () => Object.entries(VISITS).find(([, p]) => p === place)?.[0] ?? '', go, at: at_,
                season, yearRuns: (on) => { season(undefined, on ? YEAR_PACE : 0); },
                reset: () => {
                    day.running = false;
                    at_(place.hours ?? HOURS);
                    season(0.5, 0);
                },
            }),
            weatherSection(weather, renderer.snow),
        ],
        room: { now: share, most: largest, begin: (times) => again(times, true) },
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
        buildOnly: true,
        rest,
        // Whoever goes to orbit or takes off behind the start-up screen is not waited for: that eye never comes down.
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
