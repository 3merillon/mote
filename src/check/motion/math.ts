/**
 * WHY: shared vector maths, exact whole-step positions (`Spot`), mote's splat intersection (`meet_splat`),
 * Halton shifts (`shiftOf`/`shiftPhases`), plain lighting (`lit`/`sky`), tone curve (`shown`), and picture
 * comparison helpers for the E4 motion and E5 shallow pool reference harness. Kept free of Vite or DOM
 * dependencies so the same code runs in Node on CPU and in `motion.html`.
 */
import type { Vec3, View } from '../../camera.ts';

export type { Vec3, View };

export const PI = Math.PI;
export const DEFAULT_SUN: Vec3 = norm3([-0.52, 0.66, -0.54]);
export const SUNLIGHT: Vec3 = [3.1, 2.85, 2.45];

/** Whole steps of `unit` metres plus a small local remainder, avoiding f32 world-position advection. */
export interface Spot {
    readonly at: readonly [number, number, number];
    readonly rest: Vec3;
    readonly unit: number;
}

export function spotOf(p: Vec3, unit = 1 / 256): Spot {
    const ax = Math.floor(p[0] / unit);
    const ay = Math.floor(p[1] / unit);
    const az = Math.floor(p[2] / unit);
    return {
        at: [ax, ay, az],
        rest: [p[0] - ax * unit, p[1] - ay * unit, p[2] - az * unit],
        unit,
    };
}

/** Exact vector from `a` to `b`, subtracting whole steps before adding the small remainders. */
export function spotDiff(a: Spot, b: Spot): Vec3 {
    const u = a.unit;
    return [
        (b.at[0] - a.at[0]) * u + (b.rest[0] - a.rest[0]),
        (b.at[1] - a.at[1]) * u + (b.rest[1] - a.rest[1]),
        (b.at[2] - a.at[2]) * u + (b.rest[2] - a.rest[2]),
    ];
}

export function clamp(x: number, lo: number, hi: number): number {
    return x < lo ? lo : x > hi ? hi : x;
}

export function mix(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

export function smoothstep(lo: number, hi: number, x: number): number {
    const t = clamp((x - lo) / (hi - lo), 0, 1);
    return t * t * (3 - 2 * t);
}

export function dot3(a: Vec3, b: Vec3): number {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ];
}

export function add3(a: Vec3, b: Vec3): Vec3 {
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale3(a: Vec3, s: number): Vec3 {
    return [a[0] * s, a[1] * s, a[2] * s];
}

export function len3(a: Vec3): number {
    return Math.hypot(a[0], a[1], a[2]);
}

export function norm3(a: Vec3): Vec3 {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
}

export function reflect3(v: Vec3, n: Vec3): Vec3 {
    const k = 2 * dot3(v, n);
    return [v[0] - k * n[0], v[1] - k * n[1], v[2] - k * n[2]];
}

/** Builds an orthonormal camera view matching `Camera.look` in src/camera.ts. */
export function lookView(eye: Vec3, target: Vec3, fov = Math.PI / 3, worldUp: Vec3 = [0, 1, 0]): View {
    const ahead = norm3(sub3(target, eye));
    const right = norm3(cross3(ahead, worldUp));
    const up = norm3(cross3(right, ahead));
    return { eye: [...eye], right, up, ahead, fov };
}

export function focalOf(height: number, fov: number): number {
    return 0.5 * height / Math.tan(fov * 0.5);
}

/** Matches `axis_of(F)` in src/shaders/common.wgsl. */
export function axisOf(width: number, height: number, shift: readonly [number, number]): [number, number] {
    return [0.5 * width + shift[0], 0.5 * height + shift[1]];
}

/** Matches `shiftPhases` and `shiftOf` in src/gpu/upscaler.ts. */
export function shiftPhases(shownWidth: number, drawnWidth: number): number {
    const ratio = shownWidth / Math.max(1, drawnWidth);
    return Math.max(8, Math.round(8 * ratio * ratio));
}

function halton(index: number, base: number): number {
    let f = 1;
    let r = 0;
    let i = index;
    while (i > 0) {
        f /= base;
        r += f * (i % base);
        i = Math.floor(i / base);
    }
    return r;
}

export function shiftOf(n: number, phases: number): [number, number] {
    const i = (((n % phases) + phases) % phases) + 1;
    return [halton(i, 2) - 0.5, halton(i, 3) - 0.5];
}

/**
 * Matches `meet_splat` in src/shaders/common.wgsl.
 * Ray has length 1 along `ahead`, so returned `t` is the view-space depth `z` (metres along `ahead`).
 */
export function meetSplat(
    relX: number, relY: number, relZ: number,
    nx: number, ny: number, nz: number,
    bend: number, reach: number,
    rx: number, ry: number, rz: number,
): number {
    let t = 0;
    if (bend <= 0) {
        const slope = nx * rx + ny * ry + nz * rz;
        if (slope > -1e-5) return 0;
        t = (nx * relX + ny * relY + nz * relZ) / slope;
    } else {
        const radius = 1 / bend;
        const mx = relX - nx * radius;
        const my = relY - ny * radius;
        const mz = relZ - nz * radius;
        const rr = rx * rx + ry * ry + rz * rz;
        const along = (rx * mx + ry * my + rz * mz) / rr;
        const px = mx - rx * along;
        const py = my - ry * along;
        const pz = mz - rz * along;
        const inside = radius * radius - (px * px + py * py + pz * pz);
        if (inside < 0) return 0;
        t = along - Math.sqrt(inside / rr);
    }
    if (t <= 0) return 0;
    const ox = rx * t - relX;
    const oy = ry * t - relY;
    const oz = rz * t - relZ;
    return ox * ox + oy * oy + oz * oz <= reach * reach ? t : 0;
}

/** Matches `sky_seen` in src/shaders/light.wgsl. */
export function skySeen(dir: Vec3, sunDir: Vec3, sunAmt = 1, down: Vec3 = [0, -1, 0]): Vec3 {
    const height = clamp(0.5 - 0.5 * dot3(dir, down), 0, 1);
    const s = smoothstep(0.35, 0.95, height);
    const glow = Math.max(dot3(dir, sunDir), 0);
    const disc = sunAmt * (Math.pow(glow, 24) * 0.18 + Math.pow(glow, 900) * 6.0);
    return [
        mix(0.030, 0.085, s) + 0.55 * disc,
        mix(0.034, 0.125, s) + 0.42 * disc,
        mix(0.045, 0.215, s) + 0.28 * disc,
    ];
}

/** Matches `lit` / `lit_by` in src/shaders/light.wgsl (plain light, no shadows, clamped cosines). */
export function litPlain(colour: Vec3, n: Vec3, roughness: number, viewDir: Vec3, sunDir: Vec3, up: Vec3 = [0, 1, 0]): Vec3 {
    const rough = Math.max(roughness, 0.05);
    const vx = -viewDir[0];
    const vy = -viewDir[1];
    const vz = -viewDir[2];
    const hx0 = sunDir[0] + vx;
    const hy0 = sunDir[1] + vy;
    const hz0 = sunDir[2] + vz;
    const hl = Math.hypot(hx0, hy0, hz0) || 1;
    const hx = hx0 / hl;
    const hy = hy0 / hl;
    const hz = hz0 / hl;

    const nl = Math.max(dot3(n, sunDir), 0);
    const nv = Math.max(n[0] * vx + n[1] * vy + n[2] * vz, 1e-3);
    const nh = Math.max(n[0] * hx + n[1] * hy + n[2] * hz, 0);
    const a2 = rough * rough * rough * rough;
    const denom = nh * nh * (a2 - 1) + 1;
    const k = (rough + 1) * (rough + 1) / 8;
    const shape = a2 / (3.14159 * denom * denom) / (4 * (nl * (1 - k) + k) * (nv * (1 - k) + k));
    const vh = clamp(vx * hx + vy * hy + vz * hz, 0, 1);
    const edge = 0.04 + 0.96 * Math.pow(clamp(1 - vh, 0, 1), 5);
    const spec = Math.min(shape * edge, 40) * nl;
    const rim = (0.04 + (1 - rough) * 0.5 * Math.pow(clamp(1 - nv, 0, 1), 5)) * (1 - smoothstep(0.7, 0.9, rough));

    const upMix = dot3(n, up) * 0.5 + 0.5;
    const arR = mix(0.10, 0.30, upMix);
    const arG = mix(0.09, 0.38, upMix);
    const arB = mix(0.08, 0.52, upMix);

    let mr = 0;
    let mg = 0;
    let mb = 0;
    if (rim > 0) {
        const refl = reflect3(viewDir, n);
        const mirrored = skySeen(refl, sunDir, 1 - smoothstep(0.1, 0.4, rough));
        mr = mirrored[0] * rim;
        mg = mirrored[1] * rim;
        mb = mirrored[2] * rim;
    }

    return [
        colour[0] * (SUNLIGHT[0] * nl * 0.3183 + arR) + SUNLIGHT[0] * spec + mr,
        colour[1] * (SUNLIGHT[1] * nl * 0.3183 + arG) + SUNLIGHT[1] * spec + mg,
        colour[2] * (SUNLIGHT[2] * nl * 0.3183 + arB) + SUNLIGHT[2] * spec + mb,
    ];
}

/** Matches `shown` in src/shaders/tone.wgsl, returning 0..255 channel values. */
export function toneChannel(c: number, exposure: number): number {
    const x = Math.max(0, c) * 1.15 * exposure;
    const mapped = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1);
    return 255 * Math.pow(mapped, 1 / 2.2);
}

export function toneImage(linearRgba: Float32Array, exposure: number): Float32Array {
    const count = linearRgba.length / 4;
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        out[i * 3] = toneChannel(linearRgba[i * 4]!, exposure);
        out[i * 3 + 1] = toneChannel(linearRgba[i * 4 + 1]!, exposure);
        out[i * 3 + 2] = toneChannel(linearRgba[i * 4 + 2]!, exposure);
    }
    return out;
}

/** Matches `hash2` and `unit` in src/shaders/common.wgsl. */
export function hash2Unit(a: number, b: number): number {
    const hash = (x: number): number => {
        let v = Math.imul(x >>> 0, 747796405) + 2891336453;
        v >>>= 0;
        const shift = ((v >>> 28) + 4) >>> 0;
        let w = Math.imul((v >>> shift) ^ v, 277803737) >>> 0;
        w = ((w >>> 22) ^ w) >>> 0;
        return w;
    };
    return (hash((a >>> 0) ^ ((hash(b >>> 0) + 0x9e3779b9) >>> 0)) >>> 8) / 16777216;
}

export interface DiffStats {
    readonly mean: number;
    readonly p95: number;
    readonly p99: number;
    readonly max: number;
    readonly count: number;
}

/** Per-pixel mean absolute channel difference in 0..255, optionally restricted to a boolean mask. */
export function diffStats(a: Float32Array, b: Float32Array, mask?: Uint8Array): DiffStats {
    const pixels = a.length / 3;
    const errs: number[] = [];
    let sum = 0;
    let max = 0;
    for (let i = 0; i < pixels; i++) {
        if (mask && !mask[i]) continue;
        const d = (
            Math.abs(a[i * 3]! - b[i * 3]!)
            + Math.abs(a[i * 3 + 1]! - b[i * 3 + 1]!)
            + Math.abs(a[i * 3 + 2]! - b[i * 3 + 2]!)
        ) / 3;
        errs.push(d);
        sum += d;
        if (d > max) max = d;
    }
    if (errs.length === 0) return { mean: 0, p95: 0, p99: 0, max: 0, count: 0 };
    errs.sort((x, y) => x - y);
    const pick = (q: number): number => errs[Math.min(errs.length - 1, Math.floor(errs.length * q))]!;
    return { mean: sum / errs.length, p95: pick(0.95), p99: pick(0.99), max, count: errs.length };
}
