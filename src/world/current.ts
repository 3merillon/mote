/** WHY: optional swimming follows the same travelling waves as the coast. Feed the
 * desired velocity through the walker afterwards so rock still has the last word. */
import { waterAt } from './atlas.ts';
import type { Vec3 } from '../camera.ts';
import { RADIUS } from './ground.ts';
import { incoming, swell } from './swell.ts';

interface WaterMotion {
    level: number;
    seconds: number;
    swell: number;
    waves: number;
    current: number;
    running: boolean;
    ocean: number;
}

// Incident water at any point in the ocean. Work from the projection
// onto the mean sphere, so phase is independent of the depth of a dive.
// Pressure is relative to the air, in Pa, using 1025 kg/m³ at sea and 1000 in lakes.
export function oceanAt(point: Vec3, sea: WaterMotion) {
    const radius = Math.hypot(...point);
    const up = point.map(x => x / radius) as Vec3;
    const medium = waterAt(up,0,sea.level);
    const depth = RADIUS + medium.level - radius;
    const top = up.map(x => x * (RADIUS + medium.level)) as Vec3;
    const scale = sea.swell * medium.fetch * Math.min(1, sea.waves);
    let head = 0, vertical = 0;
    const horizontal = medium.drift.map(v => v * sea.current) as Vec3;
    for (const w of swell) {
        const radial = w.vector.reduce((s, v, i) => s + v * up[i]!, 0);
        const direction = w.vector.map((v, i) => v - radial * up[i]!);
        const k = Math.max(0.00001, Math.hypot(...direction));
        const phase = w.vector.reduce((s, v, i) => s + v * top[i]!, -sea.seconds * w.omega);
        const amplitude = scale * w.amplitude * Math.exp(-k * Math.max(0, depth));
        const rise = amplitude * Math.sin(phase);
        head += rise;
        vertical -= amplitude * w.omega * Math.cos(phase);
        for (let i = 0; i < 3; i++) horizontal[i]! += sea.current * rise * w.omega * direction[i]! / k;
    }
    return { depth, pressure: (1025 - 25 * medium.fresh) * 9.81 * Math.max(0, depth + head), vertical, horizontal };
}

export function swimming(eye: Vec3, drive: Vec3, sea: WaterMotion): Vec3 {
    const radius = Math.hypot(...eye);
    const up = eye.map(x => x / radius) as Vec3;
    const medium = waterAt(up,0,sea.level);
    const high = radius - RADIUS - medium.level;
    if (high > 3) return drive;
    const surface = up.map(x => x * (RADIUS + medium.level)) as Vec3;
    const scale = sea.swell * medium.fetch * Math.min(1, sea.waves);
    const wave = incoming(surface, sea.seconds);
    const depth = scale * wave.height - high;
    const immersed = Math.min(1, Math.max(0, (depth + 0.58) / 0.85));
    if (!immersed) return drive;

    // Buoyancy balances weight with the eye just above the wave. At depth
    // the diver trims towards neutral. Drag limits speed relative to the flow.
    const drag = 1 / (1 + immersed * (0.14 + 0.14 * Math.hypot(...drive)));
    const lift = Math.max(-0.14, Math.min(0.21, (depth + 0.13) * 1.7)) * Math.exp(-0.46 * Math.max(0, depth));
    const flow: Vec3 = [0, 0, 0];
    let follow = 0;
    if (sea.running && scale > 0 && sea.ocean < 1) {
        const mix = 1 - sea.ocean;
        follow = mix * wave.speed * scale * Math.exp(-0.55 * Math.max(0, depth));
        for (const w of swell) {
            const k = Math.hypot(...w.vector);
            const phase = w.vector.reduce((s, v, i) => s + v * surface[i]!, -sea.seconds * w.omega);
            const speed = w.amplitude * w.omega * Math.sin(phase) * Math.exp(-k * Math.max(0, depth));
            const radial = w.vector.reduce((s, v, i) => s + v * up[i]!, 0);
            for (let i = 0; i < 3; i++) flow[i]! += mix * sea.current * scale * speed * (w.vector[i]! - radial * up[i]!) / k;
        }
    }
    if (sea.running && sea.ocean<1) {
        for (let i=0;i<3;i++) flow[i]! += (1-sea.ocean)*medium.drift[i]!*sea.current;
    }
    if (sea.running && sea.ocean > 0) {
        const water = oceanAt(eye, sea);
        follow += sea.ocean * water.vertical;
        for (let i = 0; i < 3; i++) flow[i]! += sea.ocean * water.horizontal[i]!;
    }
    return drive.map((v, i) => v * drag + immersed * (0.64 * flow[i]! +
        (lift + 0.76 * follow) * up[i]!)) as Vec3;
}
