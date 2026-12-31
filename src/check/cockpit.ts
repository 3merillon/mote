/**
 * WHY: a changed key or setting is something a person relies on the next day, and what lies in the browser's store may by then be anything. So the
 * table of keys is compared with the plainest one there can be, after any number of changes and a reload; the letters shown with those that are
 * printed on the keyboards of three countries; the store is broken in every way thought of; and "automatic" has to come to rest on cards of
 * any speed. No card and no page is needed.
 */
import { Camera } from '../camera.ts';
import { ACTIONS, Keys, NAMES, called, learn, learned, mayBeKey, recall, type ActionName } from '../keys.ts';
import { DEFAULT_LOOK, type Look } from '../gpu/look.ts';
import { Lighting, readLight } from '../lighting.ts';
import { Pace } from '../pace.ts';
import { INSIDE, PRESETS, SPAN, Settings, readQuality, type Preset } from '../quality.ts';
import { Kept, type Shelf } from '../store.ts';
import type { Check } from './hands.ts';
import { dice, must } from './tools.ts';

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const table = (keys: Keys): (string | null)[][] => NAMES.map((name) => [...keys.keys(name)]);
class Memory implements Shelf {
    text: string | null;
    constructor(text: string | null = null) { this.text = text; }
    getItem(): string | null { return this.text; }
    setItem(_: string, text: string): void { this.text = text; }
}

/** The camera listens on a window and asks the document what lies open. Where there is no browser these stand in for both, for as long as `run` takes. */
async function onPage<T>(run: () => Promise<T>): Promise<T> {
    if ('window' in globalThis) {
        // A real document inherits a read-only getter. Shadow it only while
        // the synthetic pointer-lock events run, without capturing the mouse.
        const old = Object.getOwnPropertyDescriptor(document, 'pointerLockElement');
        Object.defineProperty(document, 'pointerLockElement', { value: null, writable: true, configurable: true });
        try { return await run(); } finally {
            if (old) Object.defineProperty(document, 'pointerLockElement', old);
            else Reflect.deleteProperty(document, 'pointerLockElement');
        }
    }
    const stand = { window: new EventTarget(), document: Object.assign(new EventTarget(), { querySelector: () => null, pointerLockElement: null as unknown }), HTMLElement: class {}, HTMLInputElement: class {}, HTMLSelectElement: class {} };
    Object.assign(globalThis, stand);
    try { return await run(); } finally { for (const name of Object.keys(stand)) Reflect.deleteProperty(globalThis, name); }
}

export async function cockpitChecks(check: Check): Promise<void> {
    await check('Cinematic pans filter jitter and keep their framing at different frame rates', () => onPage(async () => {
        const cam = new Camera(), canvas = new EventTarget() as HTMLCanvasElement;
        cam.attach(canvas);
        const drag = (dx: number): void => {
            canvas.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, clientX: 0, clientY: 0 }));
            canvas.dispatchEvent(Object.assign(new Event('pointermove'), { buttons: 1, clientX: dx, clientY: 0 }));
        };
        const angle = (): number => Math.atan2(-cam.view().ahead[0], cam.view().ahead[2]);
        const home = (): void => cam.look([0, 0, 0], [0, 0, 1]);
        cam.flight = 'level';
        const habits = cam.habits;
        home();
        drag(100);
        const target = angle();
        must(Math.abs(target) > 0.1, 'the drag missed the camera');
        cam.cinematic(true);
        let peak = 0;
        for (const flight of ['level', 'free'] as const) {
            cam.flight = flight;
            for (const hz of [30, 60, 144]) {
                home();
                drag(100);
                must(Math.abs(angle()) < 1e-8, 'mouse input jumped ahead of the frame');
                for (let i = 0; i < 2 * hz; i++) {
                    cam.step(1 / hz);
                    if (i === hz / 2 - 1) {
                        const t = 1 / cam.cinematic();
                        must(Math.abs(angle() - target * (1 - (1 + t) * Math.exp(-t))) < 1e-6, 'pan depends on frame rate');
                    }
                }
                must(Math.abs(angle() - target) < 1e-6, 'pan lost part of the drag');
                home();
                for (let i = 0; i < hz; i++) {
                    drag(i % 2 ? -2 : 2);
                    const before = angle();
                    cam.step(1 / hz);
                    peak = Math.max(peak, Math.abs(angle() - before) / Math.abs(target / 50));
                }
                drag(90);
                home();
                cam.step(0.1);
                must(Math.abs(angle()) < 1e-8, 'a pending pan followed a teleport');
            }
        }
        cam.flight = 'level';
        home();
        const lock = document as unknown as { pointerLockElement: unknown };
        lock.pointerLockElement = canvas;
        document.dispatchEvent(new Event('pointerlockchange'));
        for (let i = 0; i < 6; i++) canvas.dispatchEvent(Object.assign(new Event('pointermove'),
            { movementX: 12, movementY: -8, clientX: 32, clientY: 16 }));
        must(Math.abs(angle()) < 1e-8, 'locked motion bypassed smoothing');
        cam.step(1 / 60);
        const aimed = cam.view().ahead;
        must(Math.abs(angle()) > 1e-5, 'locked mouse did not move');
        lock.pointerLockElement = null;
        document.dispatchEvent(new Event('pointerlockchange'));
        cam.step(0.1);
        must(Math.hypot(...cam.view().ahead.map((x, i) => x - aimed[i]!)) < 1e-8, 'unlock left a pending pan');
        await new Promise((done) => setTimeout(done, 100));
        home();
        drag(90);
        cam.cinematic(false);
        cam.step(0.1);
        must(Math.abs(angle()) < 1e-8 && peak < 0.18, 'stale pan or unsmoothed jitter');
        drag(100);
        must(Math.abs(angle() - target) < 1e-6 && same(cam.habits, habits), 'normal controls changed');
        return `30, 60 and 144 Hz in both flight modes, peak jitter step ${(100 * peak).toFixed(1)} % of direct input`;
    }));
    // Checks that put keys into the camera's own set said that up and down work, while the page let neither of them through. So here the keys are pressed.
    await check('A key pressed on the page moves the eye the way the list says, up and down too, and the camera takes no other', () => onPage(async () => {
        const camera = new Camera(), STEERING = NAMES.filter((name) => ACTIONS[name].kind === 'hold' && name !== 'sun' && ACTIONS[name].group !== 'Digging'), said: string[] = [];
        camera.attach(new EventTarget() as HTMLCanvasElement);
        const press = (type: 'keydown' | 'keyup', code: string, more: object = {}): boolean => !window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, ...more }));
        /** How far the eye goes in a second, along the picture's right, straight up, and along the level way ahead; and how far the picture's own up leans to its right. */
        const second = (...codes: string[]): number[] => {
            camera.look([0, 0, 0], [0, 0, 0.5]);
            camera.pitch = -0.6;
            const { right, up } = camera.view(), level = [-right[2], 0, right[0]], s = Math.sign(level[2]!);
            for (const code of codes) press('keydown', code);
            for (let i = 0; i < 60; i++) camera.step(1 / 60);
            for (const code of codes) press('keyup', code);
            const { eye } = camera, now = camera.view().up, lean = now[0] * right[0] + now[1] * right[1] + now[2] * right[2] - (up[0] * right[0] + up[1] * right[1] + up[2] * right[2]);
            for (let i = 0; i < 300; i++) camera.step(1 / 60);
            return [eye[0] * right[0] + eye[1] * right[1] + eye[2] * right[2], eye[1], (eye[0] * level[0]! + eye[2] * level[2]!) * s, lean];
        };
        for (const flight of ['level', 'free'] as const) {
            camera.flight = flight;
            const way = (name: ActionName): number[][] => ACTIONS[name].keys.map((code) => second(code));
            // Each key by itself: which of the four numbers it moves most, and to which side.
            for (const [name, at, sign] of [['forward', 2, 1], ['back', 2, -1], ['left', 0, -1], ['right', 0, 1], ['up', 1, 1], ['down', 1, -1]] as const) for (const went of way(name)) {
                const most = went.slice(0, 3).reduce((best, v, k) => (Math.abs(v) > Math.abs(went[best]!) ? k : best), 0);
                must(most === at && went[at]! * sign > 5, `${flight} flight, ${ACTIONS[name].label}: ${went.map((v) => v.toFixed(2)).join(', ')} m to the right, up and ahead`);
                // In level flight up and down are that and nothing else, although the camera looks down at an angle. Freely they go along the camera's own up, which leans ahead by that angle.
                if (at === 1) {
                    const aside = Math.hypot(went[0]!, went[2]! - (flight === 'free' ? went[1]! * Math.tan(0.6) : 0));
                    must(aside < 1e-9, `${flight} flight, ${ACTIONS[name].label}: ${aside} m aside`);
                    said.push(`${went[1]!.toFixed(1)} m`);
                }
            }
            for (const shift of ACTIONS.fast.keys) must(second(shift, 'Space')[1]! > 2 * second('Space')[1]!, `${flight} flight: ${shift} makes nothing faster`);
            for (const [name, sign] of [['rollLeft', -1], ['rollRight', 1]] as const) for (const went of way(name)) must(flight === 'free' ? went[3]! * sign > 0.2 : Math.abs(went[3]!) < 1e-9, `${flight} flight, ${ACTIONS[name].label}: the picture leans by ${went[3]}`);
        }
        for (const name of NAMES) for (const code of ACTIONS[name].keys as readonly string[]) {
            const taken = press('keydown', code), held = camera.does(name), steers = STEERING.includes(name);
            press('keyup', code);
            must(taken === steers && held === steers && !camera.does(name) && camera.held.size === 0, `${ACTIONS[name].label}, ${code}: the camera ${held ? 'holds it' : 'does not hold it'}, the browser ${taken ? 'does not get it' : 'gets it'}`);
        }
        for (const other of ['ctrlKey', 'altKey', 'metaKey']) must(!press('keydown', 'KeyW', { [other]: true }) && camera.held.size === 0, `W with ${other} moves the eye`);
        camera.keys.give('up', 0, 'KeyP');
        press('keydown', 'KeyP');
        camera.walking = true;
        camera.step(1 / 60);
        press('keydown', 'KeyP', { repeat: true });
        must(camera.jump === 0, 'Up held in flight became a jump');
        press('keyup', 'KeyP');
        press('keydown', 'KeyP');
        press('keyup', 'KeyP');
        camera.step(1 / 60);
        must(camera.jump > 0, 'lost a remapped jump between pictures');
        window.dispatchEvent(new Event('blur'));
        must(camera.jump === 0, 'jump survived losing focus');
        press('keydown', 'KeyP', { ctrlKey: true });
        press('keydown', 'KeyP', { repeat: true });
        camera.step(1 / 60);
        must(camera.jump === 0, 'modified or repeated key requested a jump');
        // Exiting pointer lock on Escape (even when the OS cursor unwarps right before pointerlockchange) leaves the gaze and eye untouched.
        for (const flight of ['level', 'free'] as const) {
            const cam = new Camera();
            cam.flight = flight;
            cam.look([0, 0, 0], [0, 0, 1]);
            const canvas = new EventTarget() as HTMLCanvasElement;
            cam.attach(canvas);
            (document as unknown as { pointerLockElement: unknown }).pointerLockElement = canvas;
            const move = (dx: number, dy: number, cx = 960, cy = 540): void => {
                canvas.dispatchEvent(Object.assign(new Event('pointermove'), { movementX: dx, movementY: dy, clientX: cx, clientY: cy, buttons: 0 }));
            };
            // Wait past initial lock mute, then perform normal mouse movement.
            await new Promise((done) => { setTimeout(done, 100); });
            for (let i = 0; i < 6; i++) move(12, -8);
            const aimed = cam.view().ahead;
            must(Math.hypot(aimed[0] - 0, aimed[1] - 0, aimed[2] - 1) > 0.05, `${flight}: normal pointer-lock mouse motion did not turn the gaze`);
            await new Promise((done) => { setTimeout(done, 80); });
            const steady = cam.view().ahead;
            // Synthetic OS cursor-unwarp spike right before pointerlockchange clears pointerLockElement (both huge and moderate).
            move(-740, 380, 960, 540);
            move(-95, 62, 220, 180);
            (document as unknown as { pointerLockElement: unknown }).pointerLockElement = null;
            document.dispatchEvent(new Event('pointerlockchange'));
            const afterUnlock = cam.view().ahead;
            const drift = Math.hypot(afterUnlock[0] - steady[0], afterUnlock[1] - steady[1], afterUnlock[2] - steady[2]);
            must(drift < 1e-7, `${flight}: exiting pointer lock popped the gaze by ${drift}`);
        }
        return `${STEERING.length} actions, each with every key it has, in both ways to fly; up and down in a second: ${said.join(', ')}, and nothing aside; Escape unlock keeps the gaze still`;
    }));

    await check('A key belongs to one action, whatever is changed, and all of it is there after a reload', async () => {
        const shelf = new Memory(), keys = new Keys(), codes = 'QWERTYUIOPASDFGHJKLZXCVBNM'.split('').map((l) => `Key${l}`).concat(['Space', 'ShiftLeft', 'Digit1', 'Digit2', 'F1', 'F2', 'Numpad4', 'Numpad6', 'Escape', 'Tab', 'F5', 'ControlLeft']);
        keys.onChange = () => new Kept(shelf).set('keys', keys.kept());
        // The plainest table: a row of places, two for each action, and a key in some of them. Giving a key swaps two places of the row, or fills one.
        const row = NAMES.flatMap((name) => [ACTIONS[name].keys[0] as string ?? null, (ACTIONS[name].keys as readonly string[])[1] ?? null]);
        let swaps = 0, refused = 0;
        const roll = dice(7), below = (n: number): number => Math.floor(roll() * n);
        for (let n = 0; n < 3000; n++) {
            const at = below(row.length), code = codes[below(codes.length)]!, name = NAMES[at >> 1]!, was = row.indexOf(code), told = keys.give(name, (at & 1) as 0 | 1, code);
            if (/^(Escape|Tab|F5|Control)/.test(code)) { must(!told.given, `${code} was given away, which the browser needs`); refused++; } else {
                if (was >= 0) row[was] = row[at]!;
                row[at] = code;
                const other = was >= 0 && was >> 1 !== at >> 1 ? NAMES[was >> 1] : undefined;
                must(told.from === other, `${code} for ${name}: the table says it was ${told.from}, it was ${other}`);
                if (other) swaps++;
            }
            must(same(table(keys).flat(), row), `after ${n + 1} changes the table is another one`);
        }
        for (const code of codes) { const at = row.indexOf(code); must(keys.of(code) === (at < 0 ? undefined : NAMES[at >> 1]), `${code} does ${keys.of(code)}`); }
        const again = new Keys(new Kept(shelf).get('keys'));
        must(same(table(again), table(keys)), 'after a reload the keys are others');
        again.reset();
        must(same(table(again), table(new Keys())) && !again.changed, 'the usual keys did not come back');
        // Restoring one binding must leave the displaced action usable.
        const one = new Keys();
        one.give('forward', 0, 'KeyH');
        const { from, swapped } = one.give('home', 0, 'KeyW');
        one.reset('panel');
        must(from === 'panel' && swapped === 'KeyR' && one.of('KeyH') === 'panel' && one.keys('forward').some(Boolean), `W for home: from ${from}, for which ${swapped}; then H does ${one.of('KeyH')}`);
        return `3,000 changes, ${swaps} of them swaps and ${refused} refused, as in a plain row of places; the same after a reload; reset brings the usual ones back`;
    });

    await check('What is shown on a key is what is printed there, and Y and Z do the same on every keyboard', async () => {
        // Without a layout map, learn printed letters from key presses. Check both orders of Y and Z.
        const plain = Object.fromEntries('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => [`Key${l}`, l.toLowerCase()]));
        const boards: Record<string, Record<string, string>> = {
            American: plain, German: { ...plain, KeyY: 'z', KeyZ: 'y', Semicolon: '\u00f6' },
            French: { ...plain, KeyQ: 'a', KeyA: 'q', KeyW: 'z', KeyZ: 'w', KeyM: ',', Semicolon: 'm' },
        };
        const bare = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }, first = (keys: Keys, name: 'year' | 'forward'): string => called(keys.keys(name)[0]);
        let pressed = 0;
        try {
            for (const [country, board] of Object.entries(boards)) for (let round = 0; round < 20; round++) {
                recall(null);
                // Somebody has given the sun another key before anything is known.
                const own = new Keys(), shelf = new Memory(), codes = Object.keys(board).map((code, i) => ({ code, by: Math.sin(i * 12.9 + round * 78.2) })).sort((a, b) => a.by - b.by).map(({ code }) => code);
                own.give('sun', 0, 'Semicolon');
                const keys = new Keys(JSON.parse(JSON.stringify(own.kept())));
                for (const code of codes) {
                    const key = board[code]!;
                    must(!learn({ ...bare, code, key: '\u0436' }) && !learn({ ...bare, code, key: 'Dead' }) && !learn({ ...bare, code, key, altKey: true }) && !learn({ ...bare, code, key: key.toUpperCase(), shiftKey: true }), `${country}: something was learned from ${code} that says nothing`);
                    if (learn({ ...bare, code, key })) { new Kept(shelf).set('letters', learned()); keys.follow(); }
                    pressed++;
                    // At the very press: what the key does is what goes with its letter.
                    if (country !== 'French' && /^y$/.test(key)) must(keys.of(code) === 'year', `${country}: the key with ${key} on it does ${keys.of(code)}`);
                    if (/^\p{L}$/u.test(key)) must(called(code) === key.toUpperCase(), `${country}: ${code} is called ${called(code)}, and ${key} is printed on it`);
                }
                const names = codes.filter((code) => /^\p{L}$/u.test(board[code]!)).map((code) => [code, called(code), board[code]!.toUpperCase()] as const), wrong = names.find(([, says, is]) => says !== is);
                must(!wrong, `${country}: in the end ${wrong?.[0]} is called ${wrong?.[1]}, and it is ${wrong?.[2]}`);
                must(new Set(names.map(([, says]) => says)).size === names.length, `${country}: two keys are called the same`);
                must(keys.of('Semicolon') === 'sun' && !keys.of('KeyL') && first(keys, 'forward') === board['KeyW']!.toUpperCase(), `${country}: what was chosen did not stay, or forwards is called ${first(keys, 'forward')}`);
                if (country === 'German') must(first(keys, 'year') === 'Y' && keys.isUsual('year') && same(Object.keys(keys.kept()), ['sun']), `German: the year is on ${first(keys, 'year')}, and ${Object.keys(keys.kept())} count as chosen`);
                // The next visit knows it before the first key.
                const were = codes.map(called);
                recall(null);
                recall(new Kept(shelf).get('letters'));
                must(same(codes.map(called), were) && same(table(new Keys(keys.kept())), table(keys)), `${country}: after a reload the keys are called or do something else`);
            }
            for (const junk of [null, 7, 'KeyY', ['z'], { KeyY: 7, KeyZ: 'long', Escape: 'y', KeyA: ' ' }]) { recall(junk); must(['KeyY', 'KeyZ', 'KeyA'].map(called).join('') === 'YZA', `${JSON.stringify(junk)} in the store changed what keys are called`); }
        } finally { recall(null); }
        return `three countries, their letters pressed in twenty orders each, ${pressed} presses: every letter is shown where it is printed from the first press on, the key with a Y on it lets the year run where only Y and Z change places, a key that was chosen stays, and all of it is there after a reload`;
    });

    await check('A broken store never breaks the page: keys and settings are the usual ones then', async () => {
        const all = (keys: unknown, quality: unknown = null, version: unknown = 1): string => JSON.stringify({ version, keys, quality });
        const usual = table(new Keys()), junk: [string, Shelf, boolean][] = [
            ['nothing', new Memory(), true], ['no JSON', new Memory('{"version":1,"ke'), true], ['a number', new Memory('7'), true], ['a list', new Memory('[1,2]'), true], ['another version', new Memory(all({ forward: ['KeyP', null] }, 'low', 2)), true],
            ['keys that are none', new Memory(all({ forward: [3, {}], back: 'KeyS', left: ['Escape', '<b>'], nonsense: ['KeyP', null] }, { ground: 'fine', shadows: 7 })), true],
            ['one key for all', new Memory(all(Object.fromEntries(NAMES.map((n) => [n, ['KeyW', 'KeyW']])))), false],
            ['a store that throws', { getItem: () => { throw new Error('shut'); }, setItem: () => { throw new Error('full'); } }, true],
        ];
        for (const [name, shelf, untouched] of junk) {
            const kept = new Kept(shelf), keys = new Keys(kept.get('keys')), settings = new Settings(kept), now = table(keys);
            must(!untouched || same(now, usual), `${name}: the keys are ${JSON.stringify(now)}`);
            must(now.every((pair) => pair.some(Boolean)), `${name}: ${NAMES[now.findIndex((pair) => !pair.some(Boolean))]} has no key`);
            const held = now.flat().filter(Boolean);
            must(new Set(held).size === held.length && held.every(mayBeKey), `${name}: a key is held twice, or is none`);
            must(settings.preset === 'high', `${name}: the settings are ${JSON.stringify(settings.now)}`);
            // And the page goes on as if nothing were wrong.
            keys.give('forward', 0, 'KeyP');
            kept.set('keys', keys.kept());
            settings.set('low');
            must(keys.of('KeyP') === 'forward' && settings.preset === 'low', `${name}: nothing can be changed any more`);
        }
        // Whatever numbers are found, each value lies where the slider can go, and what was set comes back.
        for (const wild of [-1e9, 0, 0.01, 0.7, 1, 1e9, NaN, Infinity]) {
            const q = readQuality(JSON.parse(JSON.stringify({ inside: wild, ground: wild })));
            for (const [name, [least, most]] of Object.entries(SPAN)) { const v = q[name as keyof typeof SPAN]; must(v >= least && v <= most, `${name} ${wild} became ${v}`); }
            must(q.inside === 0 || (q.inside >= 0.33 && q.inside <= 1), `${wild} of the lines became ${q.inside}`);
        }
        const shelf = new Memory(), settings = new Settings(new Kept(shelf));
        for (const name of Object.keys(PRESETS) as Preset[]) { settings.set(name); must(settings.preset === name && new Settings(new Kept(shelf)).preset === name, `${name} did not come back`); }
        const look: Look = { ...DEFAULT_LOOK }, light = new Lighting(look, new Kept(shelf));
        must(look.skyline && readLight({ bands: true }).skyline && !readLight({ skyline: false }).skyline, 'sky occlusion defaults on and respects explicit opt-out');
        light.set({ bands: !look.bands, skyline: false, tone: 0.25, softness: 2 });
        must(same(readLight(new Kept(shelf).get('light')), light.now) && !light.now.skyline && look.tone === 0.25 && look.softness === 2 && light.now.bands !== DEFAULT_LOOK.bands && light.now.colouredBounce === DEFAULT_LOOK.colouredBounce, `the light came back as ${JSON.stringify(readLight(new Kept(shelf).get('light')))}`);
        must(same(readLight({ bands: 'yes', tone: 7, colouredBounce: null, softness: 'very' }), { ...readLight(null), tone: 1 }), 'nonsense about the light was believed');
        settings.set({ inside: INSIDE[2], shadows: 'none' });
        must(settings.preset === undefined && same(new Settings(new Kept(shelf)).now, settings.now), 'a set of one\'s own did not come back');
        const cleared = new Kept(shelf);
        cleared.set('room', 2);
        settings.reset();
        light.reset();
        must(settings.preset === 'high' && same(light.now, readLight(null)) && cleared.get('room') === 2, 'resetting quality and light disturbed other kept settings');
        cleared.clear();
        must(cleared.get('room') === undefined && new Settings(cleared).preset === 'high', 'clearing the store did not bring the usual settings back');
        return `${junk.length} broken stores, one that throws among them: every action has its key, the settings are the usual ones, and both can be changed; ${Object.keys(PRESETS).length} sets and one's own come back`;
    });

    await check('The page opens in free flight, and in level flight only for who chose it', async () => {
        const opened = (shelf: Shelf): Camera => { const camera = new Camera(); camera.habits = new Kept(shelf).get('flight'); return camera; };
        const old = (flight: unknown): Shelf => new Memory(JSON.stringify({ version: 1, flight }));
        for (const [name, shelf] of [['a first visit', new Memory()], ['the mouse set in days of level flight', old({ flies: 'level', mouse: 2, inverted: true })], ['a list', old(['free'])], ['a word', old('free')], ['a way there is not', old({ level: 'sideways', mouse: 'fast' })]] as const) {
            const camera = opened(shelf);
            must(camera.flight === 'free' && camera.free && camera.mouse >= 0.25 && camera.mouse <= 3 && camera.glide === 0, `${name}: it opens in ${camera.flight} flight, the mouse at ${camera.mouse}, the glide at ${camera.glide}`);
        }
        const shelf = new Memory();
        for (const chosen of ['level', 'free', 'level'] as const) {
            const before = opened(shelf);
            before.flight = chosen;
            before.mouse = 1.5;
            before.glide = 0.4;
            new Kept(shelf).set('flight', before.habits);
            const after = opened(shelf);
            must(after.flight === chosen && after.mouse === 1.5 && after.glide === 0.4 && !after.inverted, `${chosen} was chosen, and after a reload it is ${after.flight}, the mouse at ${after.mouse}, the glide at ${after.glide}`);
        }
        return 'free on a first visit, with whatever may lie in the store, and with what was kept while the page still opened in level flight; free or level after a reload as it was chosen';
    });

    await check('Automatic lines come to rest, on slow cards and fast ones, and come back when the load goes', async () => {
        const said: string[] = [];
        const roll = dice(5), shake = (): number => 0.85 + 0.3 * roll();
        /** Ms: some for what is the same whatever is drawn, some for all pixels; `minutes` at sixty frames a second. */
        const fly = (pace: Pace, fixed: number, pixels: number, minutes: number): { changes: number; ms: number } => {
            let changes = 0, sum = 0, last = 0;
            const frames = minutes * 3600;
            for (let n = 0; n < frames; n++) { const ms = (fixed + pixels * pace.share ** 2) * shake(); if (pace.hear(ms)) changes++; if (n > frames - 600) { sum += ms; last++; } }
            return { changes, ms: sum / last };
        };
        for (const [name, fixed, pixels, most] of [['fast', 3, 4, 0], ['near the edge', 5, 9.5, 5], ['slow', 5, 24, 8], ['too slow for any', 20, 30, 6], ['mostly the same work', 12, 6, 14]] as const) {
            const pace = new Pace(), { changes, ms } = fly(pace, fixed, pixels, 20), best = fixed + pixels * 0.25;
            must(changes <= most, `${name}: ${changes} changes in 20 minutes`);
            must(ms < Math.max(15, best * 1.03), `${name}: still ${ms.toFixed(1)} ms with ${(100 * pace.share).toFixed(0)} % of the lines`);
            if (name === 'slow') { const back = fly(pace, 3, 4, 3); must(pace.share === 1, `the load has gone, and it still draws ${(100 * pace.share).toFixed(0)} % after 3 minutes, ${back.changes} changes`); }
            said.push(`${name}, ${fixed + pixels} ms: ${ms.toFixed(1)} ms after ${changes} changes`);
        }
        // Now close to the ground, now high above it, every ten seconds: were the lines to follow each time, the picture would never be left in peace.
        const pace = new Pace();
        let changes = 0;
        for (let n = 0; n < 60; n++) changes += fly(pace, 5, n % 2 ? 4 : 14, 1 / 6).changes;
        must(changes <= 12, `a load that comes and goes 30 times in 10 minutes: ${changes} changes`);
        said.push(`one that comes and goes 30 times: ${changes} changes`);
        return said.join('; ');
    });
}
