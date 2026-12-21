/** WHY: describe the same swell at every place and time, even after a trip to orbit.
 * The sea has one clock. Reducing phase before upload keeps the smallest waves still
 * when the eye moves by centimetres on a planet thousands of kilometres across. */
import type { Vec3 } from '../camera.ts';

// Length, direction and amplitude in metres. Close frequencies make groups of waves.
// The long trains approach the bay together. Shorter seas cross them at wider angles.
const spectrum = [
    [20.1, -0.44, 0.807, 0.413, 0.118], [16.7, -0.29, 0.875, 0.406, 0.104],
    [13.4, -0.59, 0.708, 0.408, 0.091], [10.1, -0.18, 0.901, 0.391, 0.069],
    [7.43, -0.72, 0.56, 0.38, 0.051], [5.25, 0.13, 0.93, 0.33, 0.037],
    [3.62, -0.36, 0.84, 0.41, 0.025], [2.39, -0.90, 0.29, 0.32, 0.015],
] as const;

// A second, longer sea carries visible slopes across deep water after the
// short incident waves fall below a pixel. Only the first eight move the shore.
const longWaves = [
    [156, -0.33, 0.88, 0.42, 0.38], [119, -0.57, 0.79, 0.44, 0.36],
    [84, -0.18, 0.91, 0.39, 0.29], [62, -0.69, 0.61, 0.36, 0.22],
    [43, 0.12, 0.93, 0.34, 0.14],
] as const;

function train([length, x, y, z, amplitude]: readonly [number, number, number, number, number]) {
    const k = 2 * Math.PI / length;
    const scale = k / Math.hypot(x, y, z);
    const vector: Vec3 = [x * scale, y * scale, z * scale];
    return { vector, amplitude, omega: Math.sqrt(9.81 * k) };
}

export const swell = spectrum.map(train);
export const offshoreWaves = [...swell, ...longWaves.map(train)];

// The quadratic term narrows crests and broadens troughs. Take out its mean so the
// slider still names the mean level. The sum bounds the highest possible crest.
export const SHAPE = 0.74;
export const POWER = swell.reduce((sum, t) => sum + 0.5 * t.amplitude ** 2, 0);
const sum = swell.reduce((total, t) => total + t.amplitude, 0);
export const PEAK = sum + SHAPE * (sum * sum - POWER);

// Match the incident wave clock at the listener and at the waterline shortcut.
export function incoming(p: Vec3, time: number) {
    let rise = 0, speed = 0;
    for (const wave of swell) {
        const phase = p[0] * wave.vector[0] + p[1] * wave.vector[1] + p[2] * wave.vector[2] - time * wave.omega;
        rise += wave.amplitude * Math.sin(phase);
        speed -= wave.amplitude * wave.omega * Math.cos(phase);
    }
    return { height: rise + SHAPE * (rise * rise - POWER), speed: speed * (1 + 2 * SHAPE * rise) };
}
