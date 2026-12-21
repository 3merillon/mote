/** WHY: a repeatable flight over a measured shoreline, shared by the page, the checks and the bench. */
import type { Camera, Vec3 } from '../camera.ts';
import { incoming } from './swell.ts';
import { RADIUS } from './ground.ts';

export const BAY: Vec3 = [-0.20453335074565904, 0.3549970227176437, -0.9122188456145608];
const ALONG: Vec3 = [0.9262227149536183, -0.23128980735036545, -0.29768524874400326];

export function shore(camera: Camera, height = 8): void {
    const eye = BAY.map(v => v * (RADIUS + height)) as Vec3;
    camera.look(eye, eye.map((v, i) => v + ALONG[i]!) as Vec3);
    camera.pitch = -0.23;
    camera.speed = 8;
}

// Stand on the shallow bank west of the rock bed. The walker settles the last few centimetres.
export function beach(camera: Camera): void {
    shore(camera, 3.1);
    const { right, eye } = camera.view();
    const from = eye.map((v, i) => v - 19*right[i] - 21*camera.heading[i]) as Vec3;
    camera.look(from, from.map((v, i) => v + camera.heading[i]) as Vec3);
    camera.turn(0.28);
    camera.pitch = -0.36;
    camera.speed = 2.8;
}

// Walk out over the low bank facing back towards the sand and open water.
export function meadow(camera: Camera): void {
    shore(camera, 8.45);
    const { right, eye } = camera.view();
    const from = eye.map((v,i) => v + 15.4*right[i] - 23.8*camera.heading[i]) as Vec3;
    camera.look(from, from.map((v,i) => v - right[i] + 0.85*camera.heading[i]) as Vec3);
    camera.pitch = -0.23;
    camera.speed = 2.8;
}

// A slow flight just off the rocks. Aim the middle of the lens at the incident
// swell once, then leave the eye free to pass above and below the next waves.
export function waterline(camera: Camera, level: number, seconds: number, scale: number, port: number): void {
    shore(camera, level);
    const { eye, right } = camera.view();
    const point = eye.map((x, i) => x + 34 * camera.heading[i]! - 13 * right[i]!) as Vec3;
    const up = point.map(v => v / Math.hypot(...point)) as Vec3;
    camera.turn(1.12);
    const lens = up.map((v, i) => v * (RADIUS + level) + port * camera.heading[i]!) as Vec3;
    const rise = incoming(lens, seconds).height * scale;
    camera.eye = up.map(v => v * (RADIUS + level + rise)) as Vec3;
    camera.pitch = 0;
    camera.speed = 0.65;
}
