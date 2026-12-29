/**
 * WHY: what stands in the panel, as plain lists. A switch, a slider or a choice more is one more line here: what it is called, how to read
 * it and how to set it. The panel (panel.ts) does the rest: it draws them, keeps them up to date, shows their keys and remembers which
 * sections are open. A switch that has a key needs a line in the table of keys too (keys.ts), and is then found in the list of keys.
 */
import { worldTree } from './world/tree-site.ts';
import { SLOWEST, SPRINT_LIMIT, WALK_LIMIT, type Camera } from './camera.ts';
import { called, type ActionName } from './keys.ts';
import type { Lighting } from './lighting.ts';
import type { Item, Section } from './panel.ts';
import { INSIDE, SHADOWS, SPAN, type Preset, type Quality, type Settings } from './quality.ts';
import { dateOf, type Day } from './world/day.ts';
import { SNOW, type SnowFigures } from './world/snow.ts';
import { NAMED, type Weather } from './world/weather.ts';

const metres = (m: number): string => (m < 10 ? `${m.toFixed(1)} m` : m < 10000 ? `${Math.round(m).toLocaleString('en-GB')} m` : `${Math.round(m / 1000).toLocaleString('en-GB')} km`);
const speed = (v: number): string => (v < 10000 ? `${Number(v.toPrecision(2)).toLocaleString('en-GB')} m/s` : `${Number((v / 1000).toPrecision(2)).toLocaleString('en-GB')} km/s`);
const percent = (share: number): string => `${Math.round(100 * share)} %`;

/** `clearance`: metres above the ground, or not a number. Without `walk` there is nothing to walk on. */
export function flightSection(camera: Camera, does: { home(): void; list(): void; orbit?(): void; unstick?(): void; reset?(): void; walk?(on: boolean): void; clearance?(): number; movingAt?(): number; keep(): void }): Section {
    const { walk, orbit, unstick, reset, clearance } = does;
    const range = () => camera.speedLimit / SLOWEST;
    const key = (...names: ActionName[]): string => names.map((name) => called(camera.keys.first(name))).filter(Boolean).map((k) => `[${k}]`).join('\u00a0');
    const fly = (how: 'free' | 'level'): void => { if (camera.walking) walk?.(false); camera.flight = how; does.keep(); };
    return {
        id: 'flight', title: 'Flight and view', open: true,
        note: () => `Click the picture to look around, [Esc] to let go. ${key('forward', 'left', 'back', 'right')} to move, ${key('fast')} faster, ${camera.walking ? `${key('up')} to jump (hold for height), ${key('down')} to kneel` : `${key('up')} up, ${key('down')} down${camera.free ? `, ${key('rollLeft', 'rollRight')} to roll` : ''}`}.`,
        items: [
            {
                kind: 'choice', label: 'Moving', options: [...(walk ? [['walk', 'Walk'] as const] : []), ['level', 'Level flight'], ['free', 'Free flight']],
                value: () => (camera.walking ? 'walk' : camera.flight), set: (how) => { if (how === 'walk') walk?.(true); else fly(how as 'free' | 'level'); },
                hint: 'Level: the horizon stays flat. Free: nothing is up, and the camera rolls.',
                keys: { ...(walk ? { walk: () => walk(!camera.walking) } : {}), flight: () => fly(camera.flight === 'free' ? 'level' : 'free') },
            },
            {
                kind: 'slider', label: 'Speed (wheel)', least: 0, most: 1, step: 0.001,
                value: () => Math.log(camera.speed / SLOWEST) / Math.log(range()), said: () => speed(camera.speed),
                set: (v) => { camera.speed = SLOWEST * range() ** v; },
                hint: `On foot up to ${WALK_LIMIT} m/s, or ${SPRINT_LIMIT} m/s sprinting. Flight speeds increase with altitude.`,
            },
            {
                kind: 'slider', label: 'Glide', least: 0, most: 1, step: 0.05, value: () => camera.glide, said: () => (camera.glide < 0.02 ? 'none' : percent(camera.glide)),
                set: (v) => { camera.glide = v; does.keep(); }, hint: 'How softly level flight sets off and stops. None: the motion is the keys, at once.',
            },
            ...(clearance ? [{ kind: 'readout', label: 'Above the ground', said: () => { const m = clearance(); return Number.isFinite(m) ? metres(m) : ''; } } as const] : []),
            { kind: 'readout', label: 'Moving at', said: () => { const v = does.movingAt?.() ?? Math.hypot(...camera.motion); return speed(v > 0.05 ? v : 0); } },
            { kind: 'button', label: 'Level the horizon', key: 'horizon', act: () => camera.straighten() },
            ...(orbit ? [{ kind: 'button', label: 'Go to orbit', key: 'orbit', act: orbit } as const] : []),
            ...(unstick ? [{ kind: 'button', label: 'Unstick', key: 'unstick', act: unstick, hint: 'Lifts the eye out of a rock crevice or dense tangle into open air.' } as const] : []),
            { kind: 'button', label: 'Back to the start', key: 'home', act: does.home },
            { kind: 'button', label: 'All keys', key: 'keys', act: does.list },
            ...(reset ? [{
                kind: 'button', label: 'Reset flight', act: reset,
                hint: 'Restores level flight, 40 m/s speed and zero glide without touching your keys.',
                confirm: {
                    title: 'Reset flight and view?',
                    lead: 'This clears saved flight-mode preferences and restores:',
                    clears: [
                        'Moving mode set to Level flight with a level horizon',
                        'Flight wheel speed set to 40 m/s and walking speed to 3 m/s',
                        'Level-flight glide smoothing set to none (0 %)',
                    ],
                    keeps: 'Your current camera position, direction, remapped keys, mouse settings and other sections stay untouched.',
                    action: 'Reset flight',
                },
            } as const] : []),
        ],
    };
}

export function timeSection(camera: Camera, day: Day, does: {
    readonly places: readonly (readonly [string, string, string])[]; place(): string; go(name: string): void; at(hours: number): void;
    season(year?: number, pace?: number): { year: number; pace: number }; yearRuns(on: boolean): void;
    reset?(): void;
}): Section {
    const { season, reset } = does;
    return {
        // In a low window two open sections would not fit.
        id: 'time', title: 'Place, time and season', open: window.innerHeight >= 900, items: [
            { kind: 'choice', label: 'Place', options: does.places, value: does.place, set: does.go },
            {
                kind: 'switch', label: 'World tree', state: () => worldTree,
                hint: 'Reloads the planet. With the tree off, its terrain and shadow passes are skipped.',
                act: () => {
                    const url=new URL(location.href);
                    if (worldTree) url.searchParams.set('worldTree','0');
                    else url.searchParams.delete('worldTree');
                    const key=does.place();
                    if (key) url.searchParams.set('at',key);
                    location.assign(url);
                },
            },
            { kind: 'slider', label: 'Time of day', least: 0, most: 23.98, step: 0.02, value: () => day.hours, said: () => day.clock, set: does.at },
            { kind: 'switch', label: 'Let the day run', key: 'day', state: () => day.running, act: () => day.toggle() },
            { kind: 'slider', label: 'Time of year', least: 0, most: 1, step: 0.002, value: () => season().year, said: () => dateOf(season().year, camera.eye[1] < 0), set: (year) => { season(Math.min(year, 0.9999)); } },
            { kind: 'switch', label: 'Let the year run', key: 'year', state: () => season().pace !== 0, act: () => does.yearRuns(season().pace === 0) },
            ...(reset ? [{
                kind: 'button', label: 'Reset time and season', act: reset,
                hint: 'Restores the local starting time and midyear without moving the camera.',
                confirm: {
                    title: 'Reset time and season?',
                    lead: 'Restore the original time and season?',
                    clears: [
                        'Time of day set to the starting time for this place with the clock paused',
                        'Time of year set to midyear with the year clock paused',
                    ],
                    keeps: 'Your current camera position, place, key bindings and quality settings stay untouched.',
                    action: 'Reset time and season',
                },
            } as const] : []),
        ],
    };
}


/** The weather: as it comes by itself, or one by its name, and single figures of it. Clouds and rain, and snow in the air, belong in the same list once something draws them (weather.ts has figures for them). */
export function weatherSection(weather: Weather, snow: Pick<SnowFigures, 'more' | 'falls' | 'fallen'>): Section {
    const names = Object.keys(NAMED).map((name) => [name, name[0]!.toUpperCase() + name.slice(1)] as const);
    return {
        id: 'weather', title: 'Weather', items: [
            {
                kind: 'choice', label: 'Weather', options: [['own', 'By itself'], ...names], value: () => (weather.name in NAMED ? weather.name : weather.name === 'own' ? 'own' : ''), said: () => (weather.name === 'as chosen' ? 'your own' : ''),
                set: (name) => { weather.set(name); }, hint: 'By itself highs and lows drift over the world, and the wind blows round them. Nothing draws rain and snow in the air yet, but in snowy weather snow comes to lie.',
            },
            {
                kind: 'unavailable', label: 'Physical snow',
                hint: 'Unavailable in this release. Snow colours the terrain and leaves its shape unchanged.',
            },
            {
                kind: 'slider', label: 'Snow laid over the land', least: 0, most: 1.5, step: 0.05, value: () => snow.more, said: () => { const all = snow.more + snow.fallen; return all > 0 ? `${Math.round(100 * all)} cm` : 'none'; }, set: (v) => { snow.more = v; },
                hint: 'On top of what the time of year brings, everywhere alike. Snowfall of the weather adds to it.',
            },
            {
                kind: 'slider', label: 'Snow in a winter', least: 0, most: 1.5, step: 0.05, value: () => snow.falls, said: () => (snow.falls === 0 ? 'none' : percent(snow.falls / SNOW.falls)), set: (v) => { snow.falls = v; },
                hint: 'How much falls on mountains and in the cold parts. The time of year says where it lies.',
            },
            {
                kind: 'button', label: 'Reset weather',
                act: () => { weather.set('own'); snow.more = SNOW.more; snow.falls = SNOW.falls; snow.fallen = 0; },
                hint: 'Restores automatic weather and default winter snow.',
                confirm: {
                    title: 'Reset weather and snow?',
                    lead: 'This clears weather and snow overrides and restores:',
                    clears: [
                        'Weather set back to automatic drifting highs and lows (By itself)',
                        'Extra snow laid over the land cleared to none (0 cm)',
                        'Snow in a winter restored to 100 %',
                    ],
                    keeps: 'Your time of year, camera position, key bindings and quality settings stay untouched.',
                    action: 'Reset weather',
                },
            },
        ],
    };
}

/** Which light the picture is drawn in. */
export function lightSection(light: Lighting): Section {
    return {
        id: 'light', title: 'Light', items: [
            {
                kind: 'switch', label: 'Air in twelve bands', state: () => light.now.bands, act: () => light.set({ bands: !light.now.bands }),
                hint: 'Works out what the air does to twelve bands of the light, not to red, green and blue. Closer to what is measured: the sky is paler, and a low sun more yellow than orange.',
            },
            {
                kind: 'switch', label: 'Tone of film (AgX)', state: () => light.now.tone > 0.5, act: () => light.set({ tone: light.now.tone > 0.5 ? 0 : 1 }),
                hint: 'What is bright goes softly to white and keeps its hue. Colours are quieter, and dark places lighter.',
            },
            {
                kind: 'switch', label: 'Sky occlusion', state: () => light.now.skyline, act: () => light.set({ skyline: !light.now.skyline }),
                hint: 'Samples the visible sky around ledges, cliffs and branches. Sun shadows work independently.',
            },
            {
                kind: 'switch', label: 'Coloured light from the ground', state: () => light.now.colouredBounce, act: () => light.set({ colouredBounce: !light.now.colouredBounce }),
                hint: 'Shade beside red rock, soil or snow has some of their colour.',
            },
            {
                kind: 'slider', label: 'Softness of shadows', least: Math.log2(0.3), most: Math.log2(5), step: 0.01, value: () => Math.log2(light.now.softness), said: () => (Math.abs(light.now.softness - 1) < 0.03 ? 'as usual' : `${light.now.softness.toFixed(1)} times`),
                set: (v) => light.set({ softness: Math.abs(v) < 0.04 ? 1 : 2 ** v }), hint: 'A shadow is the softer the further off what throws it is. This has the sun broader or narrower for them.',
            },
            {
                kind: 'slider', label: 'Lighter shade', least: 0, most: 1.5, step: 0.05, value: () => light.now.open, said: () => (light.now.open < 0.03 ? 'as usual' : `${Math.round(100 * light.now.open)} %`),
                set: (v) => light.set({ open: v < 0.04 ? 0 : v }), hint: 'Shows more of what lies in the shade, as an eye does that has got used to it. What is bright stays as it is.',
            },
            {
                kind: 'button', label: 'Reset light', act: () => light.reset(),
                hint: 'Restores the default sky, tone curve, bounce and shadow settings.',
                confirm: {
                    title: 'Reset lighting settings?',
                    lead: 'This clears saved lighting preferences and restores:',
                    clears: [
                        'Air in twelve bands turned on',
                        'Tone of film (AgX) turned off (default tone curve)',
                        'Sky occlusion turned on',
                        'Coloured bounce light from the ground turned on',
                        'Shadow softness and lighter shade returned to usual',
                    ],
                    keeps: 'Your quality settings, remapped keys, weather and camera stay untouched.',
                    action: 'Reset light',
                },
            },
        ],
    };
}

/** `size`: what is drawn inside, in words. `lines`: whether a number of them was asked for, in the address or with a lever,
 * so that no share is in force; `share` ends that. `room`: the store of the ground, times 1.5 GB; another one needs a new start. */
export function qualitySection(settings: Settings, does: {
    size(): string; lines(): boolean; share(): void;
    bench?(): void;
    room?: { readonly now: number; readonly most: number; begin(times: number): void };
}): Section {
    const { room, bench } = does, share = (name: keyof typeof SPAN, label: string, said: (q: Quality) => string, hint: string): Item =>
        ({ kind: 'slider', label, least: SPAN[name][0], most: SPAN[name][1], step: 0.05, value: () => settings.now[name], said: () => said(settings.now), set: (v) => settings.set({ [name]: v }), hint });
    let wanted = room?.now ?? 0, shadowed: Quality['shadows'] = 'all';
    const near = (n: number): string => String(INSIDE.find((s) => Math.abs(s - n) < 0.005) ?? n);
    const gigabytes = (times: number): string => `${Number((1.5 * times).toFixed(1))} GB`;
    return {
        id: 'quality', title: 'Quality and performance', items: [
            {
                kind: 'choice', label: 'Quality', options: [['automatic', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], value: () => settings.preset ?? '', said: () => (settings.preset ? '' : 'your own'),
                set: (name) => { does.share(); settings.set(name as Preset); }, hint: 'Auto: as High, with as many lines drawn as the card manages at 60 pictures a second.',
            },
            {
                kind: 'choice', label: 'Resolution', options: [['0', 'Auto'], ...INSIDE.map((s) => [String(s), percent(s)] as const)], value: () => (does.lines() ? '' : near(settings.now.inside)), said: does.size,
                set: (v) => { does.share(); settings.set({ inside: Number(v) }); }, keys: { lines: () => { does.share(); settings.set({ inside: settings.now.inside === 1 ? 2 / 3 : 1 }); } },
                hint: 'Lines drawn inside, a share of those shown. The rest is made up from the pictures before.',
            },
            share('ground', 'Detail of the ground', (q) => percent(q.ground), 'How small stones and edges are made of ground, not of colour.'),
            {
                kind: 'choice', label: 'Shadows', options: SHADOWS.map((s) => [s, { none: 'None', all: 'On' }[s]] as const), value: () => settings.now.shadows, set: (v) => settings.set({ shadows: v as Quality['shadows'] }),
                keys: { shadows: () => { const { shadows } = settings.now; if (shadows !== 'none') shadowed = shadows; settings.set({ shadows: shadows === 'none' ? shadowed : 'none' }); } },
            },
            { kind: 'switch', label: 'Smooth over time', key: 'smooth', state: () => settings.now.smooth, act: () => settings.set({ smooth: !settings.now.smooth }), hint: 'Takes the stairs off edges. Without it, fewer lines are only stretched.' },
            ...(bench ? [{ kind: 'button', label: 'Run benchmark', act: bench, hint: 'Three flights in about 50 seconds, from ground level to orbit. Use the panel key to hide readouts. Results stay local unless you share them.' } as const] : []),
            {
                kind: 'button', label: 'Reset quality',
                act: () => { wanted = Math.min(2, room?.most ?? 2); shadowed = 'all'; does.share(); settings.reset(); },
                hint: 'Restores High quality and 100 % resolution without touching your keys or other sections.',
                confirm: {
                    title: 'Reset quality and performance?',
                    lead: 'This clears saved graphics quality preferences and restores:',
                    clears: [
                        'Quality preset set to High (100 % ground detail)',
                        'Internal resolution set to 100 % of window lines',
                        'All terrain shadows turned on',
                        'Smooth over time (anti-aliasing and upscaling) turned on',
                        'Room on the card selector returned to 3 GB',
                    ],
                    keeps: 'Your remapped keys, mouse settings, flight mode and camera position stay untouched.',
                    action: 'Reset quality',
                },
            },
            ...(room ? [
                {
                    kind: 'choice', label: 'Room on the card', options: [1, 2, 3, 4].filter((n) => n <= room.most).map((n) => [String(n), gigabytes(n)] as const), value: () => String(wanted), set: (v: string) => { wanted = Number(v); },
                    said: () => ([1, 2, 3, 4].includes(room.now) ? '' : gigabytes(room.now)), hint: 'For the ground. More holds more of it at full detail. A new start is needed for it.',
                } as const,
                { kind: 'button', label: 'Start again with that much room', act: () => room.begin(wanted), when: () => wanted !== room.now } as const,
            ] : []),
        ],
    };
}

export function handsSection(camera: Camera, does: { list(): void; keep(): void }): Section {
    return {
        id: 'hands', title: 'Keys and mouse', items: [
            { kind: 'button', label: 'See and change all keys', key: 'keys', act: does.list },
            {
                kind: 'button', label: 'Reset keys and mouse',
                act: () => { camera.keys.reset(); camera.mouse = 1; camera.inverted = false; does.keep(); },
                hint: 'Restores all default key bindings and 100 % un-inverted mouse.',
                confirm: {
                    title: 'Reset keys and mouse?',
                    lead: 'This clears all custom input bindings and restores:',
                    clears: [
                        'Every remapped key returned to its default binding',
                        'Mouse sensitivity returned to 100 %',
                        'Mouse forwards looks down turned off',
                    ],
                    keeps: 'Your graphics quality, lighting, weather, flight mode and camera position stay untouched.',
                    action: 'Reset keys and mouse',
                },
            },
            { kind: 'slider', label: 'Mouse', least: 0.25, most: 3, step: 0.05, value: () => camera.mouse, said: () => percent(camera.mouse), set: (v) => { camera.mouse = v; does.keep(); }, hint: 'How far the gaze turns for the same way of the mouse.' },
            { kind: 'switch', label: 'Mouse forwards looks down', state: () => camera.inverted, act: () => { camera.inverted = !camera.inverted; does.keep(); } },
        ],
    };
}
