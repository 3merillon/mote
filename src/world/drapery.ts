/** WHY: a single sheet travels between the player's hands and a repeatable
 * camera for inspecting the weave. Both use the same water and ground. */
import type { Camera, Vec3 } from '../camera.ts';
import { adjustTextile, type Adjustments, textiles } from './textiles.ts';
import type { Water } from '../gpu/water.ts';
import { Cloth } from '../gpu/cloth.ts';
import type { Gpu } from '../gpu/device.ts';
import { called } from '../keys.ts';
import type { Item, Press, Slider, Switch } from '../panel.ts';
import { classic } from './atlas.ts';
import { BAY, shore } from './coast.ts';
import { RADIUS } from './ground.ts';

// Metres above the sea. The classic world sank by 43 cm here when its coarsest ground began to be rounded alike on every card, and the sphere hung in the air.
const STAND = classic ? 0.605 : 1.035;
const HIGH_TIDE = STAND + 0.355;    // half way up a sheet on its sphere

export async function drapery(gpu: Gpu, camera: Camera, sea: Water, wash: boolean, inspection = true) {
    let focused = inspection, present = inspection;
    shore(camera);
    const origin = BAY.map(x => x * (RADIUS + STAND)) as Vec3;
    const across = camera.view().right, along = camera.heading;
    const sheet = await Cloth.load(gpu, origin, across, BAY, along, sea);
    const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
    const centre = origin.map((v, i) => v + 0.17 * BAY[i]!) as Vec3;
    let azimuth = 0, elevation = 0, distance = 0;
    const orbit = () => {
        const pos = centre.map((v, i) => v + distance * (Math.sin(elevation) * BAY[i]! - Math.cos(elevation)
            * (Math.cos(azimuth) * along[i]! + Math.sin(azimuth) * across[i]!))) as Vec3;
        camera.look(pos, centre);
    };
    const home = () => {
        focused = present = true;
        sheet.place(origin, across, BAY, along);
        bar.hidden = false;
        azimuth = 0.48;
        elevation = 0.63;
        distance = 2.95;
        orbit();
        camera.speed = 0.65;
    };
    const leave = () => {
        focused = false;
        bar.hidden = true;
        release();
    };
    const remove = () => {
        leave();
        present = false;
    };
    const place = (fabric: number, height: number) => {
        leave();
        present = true;
        // A short cast ahead, high enough to clear a low rock. The sheet
        // then falls onto the actual surface sampled by the contact solver.
        const down = Math.min(1.65, Math.max(0.3, height));
        const forward = Math.max(1.35, 2.4*Math.cos(camera.pitch));
        const at = camera.eye.map((v, i) => v + forward*camera.heading[i] - down*camera.up[i]) as Vec3;
        sheet.fabric = fabric;
        sheet.radius = 0;
        sheet.place(at, camera.view().right, camera.up, camera.heading);
    };
    let turning = false;
    const point = (ev: PointerEvent) => { sheet.pointer = document.pointerLockElement === canvas ? [0.5, 0.5] : [ev.clientX / canvas.clientWidth, ev.clientY / canvas.clientHeight]; };
    const release = () => { turning = false; sheet.press = 0; canvas.style.cursor = 'grab'; };
    canvas.addEventListener('pointerdown', ev => {
        if (!focused && (!present || ev.button !== 2)) return;
        ev.stopImmediatePropagation();
        if (!document.pointerLockElement) canvas.setPointerCapture(ev.pointerId);
        turning = focused && (ev.button !== 0 || ev.shiftKey);
        if (!turning) {
            point(ev);
            sheet.start = sheet.pointer;
            sheet.press = 1;
            sheet.reach = 0;
            sheet.running = true;
        }
        canvas.style.cursor = 'grabbing';
    }, true);
    canvas.addEventListener('pointermove', ev => {
        if (!focused && document.pointerLockElement) return;
        if (turning) {
            azimuth -= ev.movementX * 0.006;
            elevation = Math.max(0.10, Math.min(1.53, elevation + ev.movementY * 0.006));
            orbit();
        } else if (sheet.press) point(ev);
        else return;
        ev.stopImmediatePropagation();
    }, true);
    canvas.addEventListener('wheel', ev => {
        if (!focused && !sheet.press) return;
        ev.stopImmediatePropagation();
        ev.preventDefault();
        if (sheet.press) sheet.reach = Math.min(2, Math.max(-2, sheet.reach + 0.08 * Math.sign(ev.deltaY)));
        else {
            distance = Math.min(6, Math.max(0.48, distance * Math.exp(0.10 * Math.sign(ev.deltaY))));
            orbit();
        }
    }, { capture: true, passive: false });
    canvas.addEventListener('click', e => { if (focused) e.stopImmediatePropagation(); }, true);
    document.addEventListener('pointerlockchange', release);
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('lostpointercapture', release);
    window.addEventListener('blur', release);

    // Flood this patch in place. Lowering the tide leaves the sheet
    // where it was, with the water its fibres have picked up.
    const flooded = () => sea.enabled && sea.level >= HIGH_TIDE - 0.3;
    const tide = (on: boolean) => {
        sea.enabled = true;
        sea.level = on ? HIGH_TIDE : 0;
        sheet.running = true;
    };
    if (wash) tide(true);
    let previousWaves = 1;
    const calm = () => {
        if (sea.waves === 0) sea.waves = previousWaves;
        else { previousWaves = sea.waves; sea.waves = 0; }
    };
    const drop = () => sheet.reset();
    const ball: Switch = { kind: 'switch', label: 'Sphere under the cloth', key: 'sphere', state: () => sheet.radius > 0, act: () => { sheet.radius = sheet.radius ? 0 : 0.36; sheet.reset(); } };
    const change: Press = { kind: 'button', label: 'Change fabric', key: 'fabric', act: () => { sheet.fabric = (sheet.fabric + 1) % 3; } };
    const run: Switch = { kind: 'switch', label: 'Run cloth', key: 'drape', state: () => sheet.running, act: () => { sheet.running = !sheet.running; } };
    const high: Switch = { kind: 'switch', label: 'High tide', key: 'tide', state: flooded, act: () => tide(!flooded()) };
    const still: Switch = { kind: 'switch', label: 'Still water', key: 'calm', state: () => sea.waves === 0, act: calm };
    const lever = (key: 'wind' | 'bend' | 'weave' | 'shine' | 'wakes' | 'splash' | 'drips', low: number, high: number) => (v?: number) => {
        if (v !== undefined && Number.isFinite(v)) sheet[key] = Math.min(high, Math.max(low, v));
        return sheet[key];
    };
    const wind = lever('wind', 0, 12);
    const bend = lever('bend', 0, 0.09);
    const slides: Slider[] = [
        { kind: 'slider', label: 'Cloth wind', least: 0, most: 12, step: 0.1, value: wind, said: () => wind().toFixed(1), set: wind },
        { kind: 'slider', label: 'Bend resistance', least: 0, most: 0.09, step: 0.001, value: bend, said: () => bend().toFixed(3), set: bend },
    ];
    const levers = {
        clothWake: lever('wakes', 0, 2), clothSplash: lever('splash', 0, 2), drips: lever('drips', 0, 2),
        highTide: (v?: boolean) => { if (v !== undefined) tide(v); return flooded(); },
        textile: (values?: Adjustments) => adjustTextile(sheet.fabric, values),
        drop, clothWind: wind, bend, weave: lever('weave', 0.1, 3), sheen: lever('shine', 0, 3),
        fabric: (v?: number) => { if (v !== undefined && [0, 1, 2].includes(v)) sheet.fabric = v; return sheet.fabric; },
        sphere: (v?: boolean) => { if (v !== undefined && v !== !!sheet.radius) ball.act(); return !!sheet.radius; },
        runCloth: (v?: boolean) => sheet.running = v ?? sheet.running,
    };
    // Keep the hand controls within reach when the meters are shut.
    const bar = document.createElement('div');
    bar.hidden = !focused;
    bar.id = 'drapery';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Cloth trial');
    const hint = document.createElement('small');
    hint.textContent = 'Drag to lift   ·   Right drag to orbit   ·   Scroll to zoom';
    bar.append(hint);
    const button = (label: string, action: () => void) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.addEventListener('click', () => { action(); b.blur(); refresh(); });
        bar.append(b);
        return b;
    };
    const fabrics = textiles.map(({ name, mass }, i) => {
        const b = button(name, () => levers.fabric(i));
        b.title = ['Velvet pile', 'Light wool tartan', 'Heavy cotton denim'][i] + ' · ' + Math.round(mass * 1000) + ' g/m²';
        return b;
    });
    const water = button('Tide', high.act);
    const support = button('Sphere', ball.act);
    const pause = button('Pause', run.act);
    button('Drop', levers.drop);
    const refresh = () => {
        fabrics.forEach((b, i) => b.setAttribute('aria-pressed', String(sheet.fabric === i)));
        water.setAttribute('aria-pressed', String(flooded()));
        const key = called(camera.keys.first('tide'));
        water.title = (flooded() ? 'Lower the tide' : 'Raise the tide') + (key && ` (${key})`);
        support.setAttribute('aria-pressed', String(!!sheet.radius));
        pause.textContent = sheet.running ? 'Pause' : 'Play';
    };
    refresh();
    document.querySelector('main')!.append(bar);
    let state = -1;
    const step = (gap: number) => {
        sheet.gap = gap;
        const value = Number(flooded()) * 16 + sheet.fabric * 4 + Number(sheet.radius > 0) * 2 + Number(sheet.running);
        if (state !== value) { refresh(); state = value; }
    };
    return { home, leave, place, remove, release, sheet, items: [ball, change, run, ...slides] as Item[], tide: high, calm: still, levers, step,
        get focused() { return focused; }, get present() { return present; } };
}
