/**
 * WHY: what stands in the panel, as plain lists. A switch, a slider or a choice more is one more line here: what it is called, how to read
 * it and how to set it. The panel (panel.ts) does the rest: it draws them, keeps them up to date, shows their keys and remembers which
 * sections are open. A switch that has a key needs a line in the table of keys too (keys.ts), and is then found in the list of keys.
 */
import { FASTEST, SLOWEST, type Camera } from './camera.ts';
import { called, type ActionName } from './keys.ts';
import type { Lighting } from './lighting.ts';
import type { Section } from './panel.ts';
import { INSIDE, SPAN, type Preset, type Settings } from './quality.ts';
import type { Day } from './world/day.ts';

const metres = (m: number): string => (m < 10 ? `${m.toFixed(1)} m` : m < 10000 ? `${Math.round(m).toLocaleString('en-GB')} m` : `${Math.round(m / 1000).toLocaleString('en-GB')} km`);
const speed = (v: number): string => (v < 10000 ? `${Number(v.toPrecision(2)).toLocaleString('en-GB')} m/s` : `${Number((v / 1000).toPrecision(2)).toLocaleString('en-GB')} km/s`);
const percent = (share: number): string => `${Math.round(100 * share)} %`;

/** `clearance`: metres above the ground, or not a number. Without `walk` there is nothing to walk on. */
export function flightSection(
    camera: Camera,
    does: {
        home(): void; list(): void; orbit?(): void; walk?(on: boolean): void; clearance?(): number; keep(): void;
        items?(): void; atlas?(): void; reticle?: { state(): boolean; toggle(): void };
    },
): Section {
    const { walk, orbit, clearance, items, atlas, reticle } = does;
    const key = (...names: ActionName[]): string => names.map((name) => called(camera.keys.first(name))).filter(Boolean).map((k) => `[${k}]`).join('\u00a0');
    const fly = (how: 'free' | 'level'): void => { camera.flight = how; if (camera.walking) walk?.(false); does.keep(); };
    const more = items || atlas ? ' [Tab] opens tools and quick travel; [F2] opens the world atlas and the real Earth.' : '';
    return {
        id: 'flight', title: 'Flight and view', open: true,
        note: () => `Click the picture to look around, [Esc] to let go. ${key('forward', 'left', 'back', 'right')} to move, ${key('fast')} faster, ${camera.walking ? `${key('down')} to kneel` : `${key('up')}\u00a0up, ${key('down')}\u00a0down${camera.free ? `, ${key('rollLeft', 'rollRight')} to roll` : ''}`}.${more}`,
        items: [
            {
                kind: 'choice', label: 'Moving', options: [...(walk ? [['walk', 'Walk'] as const] : []), ['level', 'Level flight'], ['free', 'Free flight']],
                value: () => (camera.walking ? 'walk' : camera.flight), set: (how) => { if (how === 'walk') walk?.(true); else fly(how as 'free' | 'level'); },
                hint: 'Level: the horizon stays flat. Free: nothing is up, and the camera rolls.',
                keys: { ...(walk ? { walk: () => walk(!camera.walking) } : {}), flight: () => fly(camera.flight === 'free' ? 'level' : 'free') },
            },
            {
                kind: 'slider', label: 'Speed (wheel)', least: Math.log(SLOWEST), most: Math.log(FASTEST), step: 0.01, value: () => Math.log(Math.max(camera.speed, SLOWEST)), said: () => speed(camera.speed),
                set: (v) => { camera.speed = Math.exp(v); }, hint: 'Near the ground. Far from it everything goes faster by itself.',
            },
            ...(clearance ? [{ kind: 'readout', label: 'Above the ground', said: () => { const m = clearance(); return Number.isFinite(m) ? metres(m) : ''; } } as const] : []),
            { kind: 'readout', label: 'Moving at', said: () => { const v = Math.hypot(...camera.motion); return speed(v > 0.05 ? v : 0); } },
            ...(reticle ? [{
                kind: 'switch', label: 'Centre reticle', state: reticle.state, act: reticle.toggle,
                hint: 'The small dot in the middle of the picture, used to aim the shovel and lift cloth.',
            } as const] : []),
            ...(items ? [{ kind: 'button', label: 'Tools and places', capText: 'Tab', act: items, hint: 'Shovel, cloth fabrics and quick travel round this world.' } as const] : []),
            ...(atlas ? [{ kind: 'button', label: 'World atlas and Earth', capText: 'F2', act: atlas, hint: 'Biomes, new world seeds and the real Earth.' } as const] : []),
            { kind: 'button', label: 'Level the horizon', key: 'horizon', act: () => camera.straighten(), when: () => camera.free },
            ...(orbit ? [{ kind: 'button', label: 'Go to orbit', key: 'orbit', act: orbit } as const] : []),
            { kind: 'button', label: 'Back to the start', key: 'home', act: does.home },
            { kind: 'button', label: 'All keys', key: 'keys', act: does.list },
        ],
    };
}

export function timeSection(day: Day, does: { readonly places: readonly (readonly [id: string, title: string])[]; place(): string; go(name: string): void; at(hours: number): void; atlas?(): void; items?(): void }): Section {
    return {
        // In a low window two open sections would not fit.
        id: 'time', title: 'Place and time', open: window.innerHeight >= 900, items: [
            { kind: 'choice', label: 'Place', options: does.places, value: does.place, set: does.go },
            ...(does.atlas ? [{ kind: 'button', label: 'World atlas and Earth', capText: 'F2', act: does.atlas, hint: 'Biomes, new world seeds and the real Earth.' } as const] : []),
            ...(does.items ? [{ kind: 'button', label: 'Tools and places', capText: 'Tab', act: does.items, hint: 'Shovel, cloth fabrics and quick travel round this world.' } as const] : []),
            { kind: 'slider', label: 'Time of day', least: 0, most: 24, step: 0.02, value: () => day.hours, said: () => day.clock, set: does.at },
            { kind: 'switch', label: 'Let the day run', key: 'day', state: () => day.running, act: () => { day.running = !day.running; } },
        ],
    };
}

/** Which light the picture is drawn in. */
export function lightSection(light: Lighting): Section {
    return {
        id: 'light', title: 'Light', items: [
            {
                kind: 'switch', label: 'Light in twelve bands', key: 'bands', state: () => light.now.bands, act: () => light.set({ bands: !light.now.bands }),
                hint: 'Works out what the air does to twelve bands of the light, not to red, green and blue, and lets what is bright go softly to white (AgX). Closer to what is measured: colours are quieter, the sky is paler, and a low sun more yellow than orange.',
            },
            {
                kind: 'switch', label: 'Coloured light from the ground', key: 'bounce', state: () => light.now.colouredBounce, act: () => light.set({ colouredBounce: !light.now.colouredBounce }),
                hint: 'Shade beside red rock or grass has some of their colour.',
            },
        ],
    };
}

/** `size`: what is drawn inside, in words. `lines`: whether a number of them was asked for, in the address or with a lever,
 * so that no share is in force; `share` ends that. `room`: the store of the ground, times 1.5 GB; another one needs a new start. */
export function qualitySection(settings: Settings, does: { size(): string; lines(): boolean; share(): void; room?: { readonly now: number; readonly most: number; begin(times: number): void } }): Section {
    const { room } = does;
    let wanted = room?.now ?? 0;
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
            {
                kind: 'slider', label: 'Detail of the ground', least: SPAN.ground[0], most: SPAN.ground[1], step: 0.05, value: () => settings.now.ground, said: () => percent(settings.now.ground), set: (ground) => settings.set({ ground }),
                hint: 'How small stones and edges are made of ground, not of colour.',
            },
            { kind: 'switch', label: 'Shadows', key: 'shadows', state: () => settings.now.shadows !== 'none', act: () => settings.set({ shadows: settings.now.shadows === 'none' ? 'all' : 'none' }) },
            { kind: 'switch', label: 'Smooth over time', key: 'smooth', state: () => settings.now.smooth, act: () => settings.set({ smooth: !settings.now.smooth }), hint: 'Takes the stairs off edges. Without it, fewer lines are only stretched.' },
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
            { kind: 'slider', label: 'Mouse', least: 0.25, most: 3, step: 0.05, value: () => camera.mouse, said: () => percent(camera.mouse), set: (v) => { camera.mouse = v; does.keep(); }, hint: 'How far the gaze turns for the same way of the mouse.' },
            { kind: 'switch', label: 'Mouse forwards looks down', state: () => camera.inverted, act: () => { camera.inverted = !camera.inverted; does.keep(); } },
        ],
    };
}
