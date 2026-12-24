/**
 * WHY: coming down fast. The way has to bend into a glide or come to rest over the ground, at any speed of the wheel, and nothing may throw the eye up again. The ground
 * of pretend.ts has a known shape, so every height here is worked out from that shape and not from what the walker believes.
 */
import type { Camera, Vec3 } from '../camera.ts';
import { RADIUS } from '../world/ground.ts';
import type { Check } from './hands.ts';
import { pilot, type Pretend } from './pretend.ts';

const must = (ok: boolean, otherwise: string): void => { if (!ok) throw new Error(otherwise); };
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const less = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** What a flight was like, frame by frame. */
class Track {
    least = Infinity;
    /** The furthest it went up in one go, away from the sea and from the ground below it at once: over a crest the ground falls away, up a slope it follows; neither counts. */
    thrown = 0;
    /** The most of its speed, the way it was going, that it lost in a tenth of a second while it was fast. */
    lost = 0;
    /** The fastest it was within 40 m of the ground, and the slowest after it had come there. */
    near = 0;
    slowest = Infinity;
    down = NaN;
    private readonly camera: Camera;
    private readonly world: Pretend;
    seconds = 0;
    private rising = 0;
    private was: { high: number; far: number } | null = null;
    private readonly speeds: Vec3[] = [];

    constructor(camera: Camera, world: Pretend) { this.camera = camera; this.world = world; }

    fly(seconds: number, each?: () => boolean | void): void {
        for (let i = 0; i < seconds * 60; i++) {
            if (each?.() === false) return;
            this.world.frame();
            this.seconds += 1 / 60;
            const { high } = this.world, far = Math.hypot(...this.camera.eye), speed = Math.hypot(...this.camera.motion);
            this.least = Math.min(this.least, high);
            const up = this.was ? Math.min(high - this.was.high, far - this.was.far) : 0;
            this.rising = up > 0 && high < 3000 ? this.rising + up : 0;
            this.thrown = Math.max(this.thrown, this.rising);
            this.was = { high, far };
            this.speeds.push([...this.camera.motion]);
            const before = this.speeds.length > 6 ? this.speeds.shift()! : null;
            if (before && high < 3000 && Math.hypot(...before) > 150) this.lost = Math.max(this.lost, dot(less(before, this.camera.motion), before) / dot(before, before));
            if (high < 40 && Number.isNaN(this.down)) this.down = this.seconds;
            if (high < 40) this.near = Math.max(this.near, speed);
            if (this.seconds > this.down + 3) this.slowest = Math.min(this.slowest, speed);
        }
    }
}
const press = (camera: Camera, wheel: number, shift: boolean, degrees: number): void => {
    camera.speed = wheel;
    camera.pitch = degrees * Math.PI / 180;
    camera.held.add('KeyW');
    if (shift) camera.held.add('ShiftLeft');
};
const named = (wheel: number, shift: boolean): string => `${wheel}${shift ? ' with Shift' : ''}`;
const WHEELS = [40, 200, 680, 2000].flatMap((wheel) => [[wheel, false], [wheel, true]] as const);

export async function diveChecks(check: Check): Promise<void> {
    await check('A dive at any speed comes to rest over the ground or bends into a glide, and does not bounce', async () => {
        const said: string[] = [];
        for (const [name, degrees, from] of [['straight down', -89.9, 2000], ['steeply, at 66 degrees', -66, 2000], ['at 45 degrees', -45, 2000], ['at 20 degrees', -20, 600], ['shallow', -6, 150]] as const) {
            const all = { least: Infinity, thrown: 0, lost: 0, glide: 1, down: 0 };
            for (const [wheel, shift] of WHEELS) for (const [hills, rough] of [[0, 0], [300, 0], [40, 25]] as const) {
                const { camera, world } = pilot(from, hills);
                world.rough = rough;
                const track = new Track(camera, world);
                world.frame();
                press(camera, wheel, shift, degrees);
                track.fly(wheel === 40 && !shift ? 100 : 25, () => !(track.seconds > track.down + 4));
                // Letting go is a stop: over flat ground the eye stays as high as it is.
                const before = world.high;
                camera.held.clear();
                for (let i = 0; i < 90; i++) world.frame();
                const fell = hills === 0 ? before - world.high : 0;
                const report = `${name}, wheel ${named(wheel, shift)}, hills of ${hills} m: least ${track.least.toFixed(2)} m, thrown up ${track.thrown.toFixed(2)} m, `
                    + `lost ${(track.lost * 100).toFixed(0)} % of its speed in a tenth of a second, down after ${track.down.toFixed(1)} s, then at least ${track.slowest.toFixed(0)} m/s, and ${fell.toFixed(1)} m lower after the keys were let go`;
                must(track.down > 0, `${report}; it never came down`);
                must(hills > 0 || degrees > -10 || before < 5, `${report}; it hung ${before.toFixed(1)} m over flat ground`);
                must(track.least > 0.25 && track.thrown < 1 && track.lost < 0.25 && fell < 1.5, report);
                // What it glides at: the wheel, or the most there is near the ground.
                const glide = track.slowest / Math.min(600, wheel * (shift ? 5 : 1));
                must(hills > 100 || (degrees < -60 ? track.slowest < 1 && before < 3 : degrees < -40 ? glide > 0.6 : glide > 0.95), `${report}; ${degrees < -60 ? 'it did not come to rest at the place' : 'no glide'}`);
                all.least = Math.min(all.least, track.least);
                all.thrown = Math.max(all.thrown, track.thrown);
                all.lost = Math.max(all.lost, track.lost);
                all.glide = Math.min(all.glide, glide);
            }
            said.push(`${name} least ${all.least.toFixed(2)} m, thrown up ${all.thrown.toFixed(2)} m, at most ${(all.lost * 100).toFixed(0)} % of the speed lost in a tenth of a second${degrees < -80 ? '' : `, gliding on with ${(all.glide * 100).toFixed(0)} % of it`}`);
        }
        return `eight speeds from 40 m/s to 2000 with Shift, flat, over hills and over low ones that are seen late: ${said.join('; ')}`;
    });

    await check('Level flight close over the ground is neither slowed nor lifted, and goes up a mountainside without a bounce', async () => {
        const said: string[] = [];
        for (const [wheel, shift] of [[680, false], [136, true]] as const) {
            // Hills of 20 m leave at least 20 m under an eye that begins 40 m up. So nothing is in its way, and it keeps its height over the sea.
            const { camera, world } = pilot(40, 20), far = Math.hypot(...camera.eye);
            press(camera, wheel, shift, 0);
            let least = Infinity, off = 0, low = Infinity;
            for (let i = 0; i < 1500; i++) {
                world.frame();
                if (i > 60) least = Math.min(least, Math.hypot(...camera.motion));
                off = Math.max(off, Math.abs(Math.hypot(...camera.eye) - far));
                low = Math.min(low, world.high);
            }
            const report = `wheel ${named(wheel, shift)}: at least ${least.toFixed(1)} m/s, from ${low.toFixed(0)} m over the ground, its height over the sea the same within ${off.toFixed(2)} m`;
            must(least > 675 && off < 0.5 && low < 35, report);
            said.push(report);
        }
        for (const [wheel, shift] of WHEELS.filter(([w, s]) => w * (s ? 5 : 1) >= 200)) {
            // Up and down mountains of 2.5 km, with sides of up to 30 degrees, the nose a little down so that it stays with them.
            const { camera, world } = pilot(60, 2500), track = new Track(camera, world);
            press(camera, wheel, shift, -14);
            track.fly(40);
            const report = `wheel ${named(wheel, shift)}: least ${track.least.toFixed(1)} m, thrown up ${track.thrown.toFixed(1)} m, near the ground at most ${track.near.toFixed(0)} m/s`;
            must(track.least > 0.25 && track.thrown < 3 && track.near < 1000, `mountains, ${report}`);
            said.push(report);
        }
        // With the nose level nothing takes it down again: every mountain that lifts it higher than it must makes it faster, too, and so the next one lifts it further.
        const { camera, world } = pilot(60, 2500);
        press(camera, 2000, true, 0);
        let over = -Infinity;
        for (let i = 0; i < 1500; i++) { world.frame(); over = Math.max(over, Math.hypot(...camera.eye) - RADIUS - 2500); }
        const report = `level at 2000 with Shift for 25 s the mountains lift it to ${over.toFixed(0)} m over their tops`;
        must(over > -100 && over < 300, report);
        said.push(report);
        return said.join('; ');
    });

    await check('From orbit onto mountains a free flight arrives no faster than it can follow them', async () => {
        const all = { least: Infinity, thrown: 0, near: 0, lost: 0, down: 0 };
        for (const [wheel, shift] of WHEELS.filter(([w, s]) => w * (s ? 5 : 1) >= 200)) for (const graze of [false, true]) for (let place = 0; place < 4; place++) {
            const { camera, world } = pilot(1000, 2500), turn = place * 2.4 + 1, track = new Track(camera, world);
            const from = unit([Math.sin(turn), 0.4 * Math.cos(place * 1.7), Math.cos(turn)]), aside = unit([-from[2], 0, from[0]]), tilt = 0.15 + 0.15 * place;
            const goal = unit(from.map((v, k) => v * Math.cos(tilt) + aside[k]! * Math.sin(tilt)) as Vec3), r = world.land(goal), at = goal.map((v) => v * r) as Vec3;
            camera.look(from.map((v) => v * 1.9e7) as Vec3, at);
            world.walker.forget();
            for (let i = 0; i < 30; i++) world.frame();
            camera.speed = wheel;
            camera.held.add('KeyW');
            if (shift) camera.held.add('ShiftLeft');
            let aims = true;
            track.fly(90, () => {
                // The mouse keeps the place in the middle, until 2 km from it. Or, at 25 km, it takes the nose up, to come in over the mountains at a slant.
                const v = camera.view(), way = less(at, camera.eye), far = Math.hypot(...way), most = 30 * 0.0021, by = (x: number): number => Math.max(-most, Math.min(most, x * 0.2));
                if (far < 2000 || (graze && world.high < 25000)) aims = false;
                if (aims) camera.turn(by(Math.atan2(dot(way, v.right), dot(way, v.ahead))), by(Math.asin(dot(way, v.up) / far)));
                else if (graze && world.high > 600) camera.turn(0, by(-0.21 - camera.pitch));
                return !(track.down > 0) || track.slowest === Infinity;
            });
            track.fly(4);
            const report = `wheel ${named(wheel, shift)}, ${graze ? 'at a slant' : 'aimed at a place'}, ${place}: least ${track.least.toFixed(1)} m, thrown up ${track.thrown.toFixed(1)} m, near the ground at most ${track.near.toFixed(0)} m/s, `
                + `lost ${(track.lost * 100).toFixed(0)} % in a tenth of a second, down after ${track.down.toFixed(0)} s`;
            must(track.least > 0.25 && track.thrown < 3 && track.near < 1000 && track.lost < 0.25 && track.down > 0, report);
            all.least = Math.min(all.least, track.least);
            all.thrown = Math.max(all.thrown, track.thrown);
            all.near = Math.max(all.near, track.near);
            all.lost = Math.max(all.lost, track.lost);
            all.down = Math.max(all.down, track.down);
        }
        return `56 flights: least ${all.least.toFixed(1)} m, thrown up ${all.thrown.toFixed(1)} m, within 40 m of the ground at most ${all.near.toFixed(0)} m/s, at most ${(all.lost * 100).toFixed(0)} % of the speed lost in a tenth of a second, the slowest down in ${all.down.toFixed(0)} s`;
    });
}
