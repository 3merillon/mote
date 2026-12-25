/**
 * WHY: CPU model of the temporal upscaler (`upscale.wgsl`) and contrast-adaptive sharpening
 * (`sharpen.wgsl`), extended with opt-in E4 motion modes (camera-only, history rejection, true reprojection,
 * inverted-velocity negative control) and an E5 reactive channel for mixed water/glint pixels.
 *
 * Adapted from those shaders, derived from @pmndrs/upscaler and AMD FidelityFX
 * Super Resolution (MIT). See ../../gpu/LICENSE-pmndrs-upscaler.txt.
 */
import type { Vec3, View } from './math.ts';
import { clamp, dot3, focalOf, hash2Unit, mix, shiftOf, shiftPhases, smoothstep, toneChannel } from './math.ts';

export type MotionMode = 'camera-only' | 'reject' | 'true-motion' | 'inverted-motion';

export interface DrawnFrame {
    readonly width: number;
    readonly height: number;
    /** Linear RGB + (nearness * deep) in channel 3 (0 for sky), matching `picture` in upscale.wgsl. */
    readonly picture: Float32Array;
    /** Exact per-pixel world displacement `p_now - p_was` in metres (3 floats/pixel), 0 for static ground. */
    readonly motion: Float32Array;
    /** Optional E5 reactive weight per drawn pixel in [0, 1]; 0 on opaque terrain leaves history untouched. */
    readonly reactive?: Float32Array;
    readonly view: View;
    readonly shift: readonly [number, number];
    readonly deep: number;
    readonly near: number;
    readonly exposure: number;
}

export interface TemporalConfig {
    readonly mode: MotionMode;
    readonly useReactive: boolean;
    /** When false (key U), disables temporal accumulation and shows a plain bilinear stretch of this frame. */
    readonly upscale: boolean;
    readonly sharpness: number;
    readonly most: number;
    readonly young: number;
    readonly showAge: boolean;
    /** Add the 1/255 dither grain of sharpen.wgsl (off by default in exact checks if desired). */
    readonly grain: boolean;
}

export const DEFAULT_TEMPORAL: Readonly<TemporalConfig> = {
    mode: 'true-motion',
    useReactive: false,
    upscale: true,
    sharpness: 0.5,
    most: 16,
    young: 1,
    showAge: false,
    grain: false,
};

const PI = 3.14159265;
const SKY = -1.0;
const ENDLESS = 1e30;
const APART = 0.02;
const RELIEF_MOST = 0.15;
const TAP_LEAST = 6.1e-4;
const CLIP_GAMMA = 1.0;
const STILL_RELAX = 2.5;
const STILL_LO = 0.05;
const STILL_HI = 0.75;
const YOUNG_KERNEL = 0.5;
const YOUNG_AGE = 0.25;
const LOBE_MOST = 0.25 - 1.0 / 16.0;

function lanczos2(x: number): number {
    const a = Math.abs(x);
    if (a < 1e-4) return 1.0;
    if (a >= 2.0) return 0.0;
    const p = PI * a;
    return 2.0 * Math.sin(p) * Math.sin(p * 0.5) / (p * p);
}

function scrub(v: number): number {
    return Number.isNaN(v) ? 0 : clamp(v, 0, 65504);
}

function squeeze3(r: number, g: number, b: number): [number, number, number] {
    const d = 1 + Math.max(r, g, b, 0);
    return [r / d, g / d, b / d];
}

function unsqueeze3(r: number, g: number, b: number): [number, number, number] {
    const d = 1 - Math.min(Math.max(r, g, b, 0), 0.999);
    return [r / d, g / d, b / d];
}

function ycocg3(r: number, g: number, b: number): [number, number, number] {
    return [
        0.25 * r + 0.5 * g + 0.25 * b,
        0.5 * r - 0.5 * b,
        -0.25 * r + 0.5 * g - 0.25 * b,
    ];
}

function rgb3(y: number, co: number, cg: number): [number, number, number] {
    return [y + co - cg, y + cg, y - co - cg];
}

function intoBox(
    mx: number, my: number, mz: number,
    hx: number, hy: number, hz: number,
    cx: number, cy: number, cz: number,
): [number, number, number] {
    const dx = cx - mx;
    const dy = cy - my;
    const dz = cz - mz;
    const sx = (hx + 1e-6) / Math.max(Math.abs(dx), 1e-6);
    const sy = (hy + 1e-6) / Math.max(Math.abs(dy), 1e-6);
    const sz = (hz + 1e-6) / Math.max(Math.abs(dz), 1e-6);
    const s = Math.min(1, sx, sy, sz);
    return [mx + dx * s, my + dy * s, mz + dz * s];
}

function sampleLinear(tex: Float32Array, w: number, h: number, u: number, v: number): [number, number, number, number] {
    const x = clamp(u * w - 0.5, 0, w - 1);
    const y = clamp(v * h - 0.5, 0, h - 1);
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const fx = x - x0;
    const fy = y - y0;
    const i00 = (y0 * w + x0) * 4;
    const i10 = (y0 * w + x1) * 4;
    const i01 = (y1 * w + x0) * 4;
    const i11 = (y1 * w + x1) * 4;
    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;
    return [
        tex[i00]! * w00 + tex[i10]! * w10 + tex[i01]! * w01 + tex[i11]! * w11,
        tex[i00 + 1]! * w00 + tex[i10 + 1]! * w10 + tex[i01 + 1]! * w01 + tex[i11 + 1]! * w11,
        tex[i00 + 2]! * w00 + tex[i10 + 2]! * w10 + tex[i01 + 2]! * w01 + tex[i11 + 2]! * w11,
        tex[i00 + 3]! * w00 + tex[i10 + 3]! * w10 + tex[i01 + 3]! * w01 + tex[i11 + 3]! * w11,
    ];
}

/** 5-tap Catmull-Rom matching `from_history` in src/shaders/upscale.wgsl. */
function fromHistory(tex: Float32Array, w: number, h: number, u: number, v: number): [number, number, number, number] {
    const atX = u * w;
    const atY = v * h;
    const oneX = Math.floor(atX - 0.5) + 0.5;
    const oneY = Math.floor(atY - 0.5) + 0.5;
    const fx = atX - oneX;
    const fy = atY - oneY;

    const w0x = fx * (-0.5 + fx * (1.0 - 0.5 * fx));
    const w1x = 1.0 + fx * fx * (-2.5 + 1.5 * fx);
    const w2x = fx * (0.5 + fx * (2.0 - 1.5 * fx));
    const w3x = fx * fx * (-0.5 + 0.5 * fx);
    const w12x = w1x + w2x;

    const w0y = fy * (-0.5 + fy * (1.0 - 0.5 * fy));
    const w1y = 1.0 + fy * fy * (-2.5 + 1.5 * fy);
    const w2y = fy * (0.5 + fy * (2.0 - 1.5 * fy));
    const w3y = fy * fy * (-0.5 + 0.5 * fy);
    const w12y = w1y + w2y;

    const t0x = (oneX - 1.0) / w;
    const t3x = (oneX + 2.0) / w;
    const t12x = (oneX + w2x / w12x) / w;
    const t0y = (oneY - 1.0) / h;
    const t3y = (oneY + 2.0) / h;
    const t12y = (oneY + w2y / w12y) / h;

    const s0 = sampleLinear(tex, w, h, t0x, t12y);
    const s1 = sampleLinear(tex, w, h, t12x, t0y);
    const s2 = sampleLinear(tex, w, h, t12x, t12y);
    const s3 = sampleLinear(tex, w, h, t3x, t12y);
    const s4 = sampleLinear(tex, w, h, t12x, t3y);

    const k0 = w0x * w12y;
    const k1 = w12x * w0y;
    const k2 = w12x * w12y;
    const k3 = w3x * w12y;
    const k4 = w12x * w3y;
    const kSum = k0 + k1 + k2 + k3 + k4;

    const out: [number, number, number, number] = [0, 0, 0, 0];
    for (let c = 0; c < 4; c++) {
        const mean = (s0[c]! * k0 + s1[c]! * k1 + s2[c]! * k2 + s3[c]! * k3 + s4[c]! * k4) / kSum;
        const lo = Math.min(s0[c]!, s1[c]!, s2[c]!, s3[c]!, s4[c]!);
        const hi = Math.max(s0[c]!, s1[c]!, s2[c]!, s3[c]!, s4[c]!);
        out[c] = clamp(mean, lo, hi);
    }
    const age = Number.isNaN(out[3]) ? 0 : clamp(out[3], 0, 1);
    return [
        Math.min(scrub(out[0]), 0.999),
        Math.min(scrub(out[1]), 0.999),
        Math.min(scrub(out[2]), 0.999),
        age,
    ];
}

interface WasState {
    readonly eye: Vec3;
    readonly right: Vec3;
    readonly up: Vec3;
    readonly ahead: Vec3;
    readonly focal: number;
    readonly width: number;
    readonly height: number;
    readonly exposure: number;
}

export interface TemporalOutput {
    /** Toned 0..255 RGB at shownWidth x shownHeight. */
    readonly shown: Float32Array;
    /** Share of shown pixels whose history age is below 0.99. */
    readonly youngShare: number;
    /** Per-shown-pixel history age [0, 1], useful for inspection. */
    readonly age: Float32Array;
}

export class TemporalReference {
    readonly shownWidth: number;
    readonly shownHeight: number;
    private histories: [Float32Array, Float32Array];
    private fars: [Float32Array, Float32Array];
    private flip = 0;
    private frames = 0;
    private was: WasState | null = null;

    constructor(shownWidth: number, shownHeight: number) {
        this.shownWidth = shownWidth;
        this.shownHeight = shownHeight;
        const n = shownWidth * shownHeight;
        this.histories = [new Float32Array(n * 4), new Float32Array(n * 4)];
        this.fars = [new Float32Array(n), new Float32Array(n)];
    }

    forget(): void {
        this.was = null;
        this.frames = 0;
    }

    shift(drawnWidth: number): [number, number] {
        return shiftOf(this.frames, shiftPhases(this.shownWidth, drawnWidth));
    }

    step(frame: DrawnFrame, cfg: TemporalConfig): TemporalOutput {
        const sw = this.shownWidth;
        const sh = this.shownHeight;

        if (!cfg.upscale) {
            this.was = null;
            this.frames++;
            return this.plainStretch(frame);
        }

        const dw = frame.width;
        const dh = frame.height;
        const focal = focalOf(dh, frame.view.fov);
        const was = this.was;
        const reset = was === null;
        const moved: Vec3 = was
            ? [frame.view.eye[0] - was.eye[0], frame.view.eye[1] - was.eye[1], frame.view.eye[2] - was.eye[2]]
            : [0, 0, 0];
        const wasRight = was?.right ?? frame.view.right;
        const wasUp = was?.up ?? frame.view.up;
        const wasAhead = was?.ahead ?? frame.view.ahead;
        const wasFocal = was?.focal ?? focal;
        const wasWidth = was?.width ?? dw;
        const wasHeight = was?.height ?? dh;
        const wasExposure = was?.exposure ?? frame.exposure;

        const prevHist = this.histories[this.flip ^ 1]!;
        const prevFar = this.fars[this.flip ^ 1]!;
        const currHist = this.histories[this.flip]!;
        const currFar = this.fars[this.flip]!;
        const ageOut = new Float32Array(sw * sh);

        const pic = frame.picture;
        const mot = frame.motion;
        const reactBuf = cfg.useReactive ? frame.reactive : undefined;
        const sx = frame.shift[0];
        const sy = frame.shift[1];
        const exposure = frame.exposure;
        const most = cfg.most;
        let youngCount = 0;

        for (let py = 0; py < sh; py++) {
            const uvY = (py + 0.5) / sh;
            const atY = uvY * dh;
            const srcY = atY - 0.5 + sy;
            const baseY = Math.round(srcY);

            for (let px = 0; px < sw; px++) {
                const slot = py * sw + px;
                const uvX = (px + 0.5) / sw;
                const atX = uvX * dw;
                const srcX = atX - 0.5 + sx;
                const baseX = Math.round(srcX);

                // 3x3 neighbourhood and nearest surface (matches upscale.wgsl).
                let nearest = 0;
                let farthest = ENDLESS;
                let nearestIdx = 4;
                let ownW = 0;
                let ownPxIdx = 0;

                const tapIdx = new Int32Array(9);
                for (let k = 0; k < 9; k++) {
                    const qx = clamp(baseX + (k % 3) - 1, 0, dw - 1);
                    const qy = clamp(baseY + Math.floor(k / 3) - 1, 0, dh - 1);
                    const pIdx = qy * dw + qx;
                    tapIdx[k] = pIdx;
                    const w = pic[pIdx * 4 + 3]!;
                    if (w > nearest) {
                        nearest = w;
                        nearestIdx = pIdx;
                    }
                    if (w > 0 && w < farthest) farthest = w;
                    if (k === 4) {
                        ownW = w;
                        ownPxIdx = pIdx;
                    }
                }

                const ground = nearest > 0;
                const dxRay = (atX - 0.5 * dw) / focal;
                const dyRay = (0.5 * dh - atY) / focal;
                const rayX = frame.view.ahead[0] + frame.view.right[0] * dxRay + frame.view.up[0] * dyRay;
                const rayY = frame.view.ahead[1] + frame.view.right[1] * dxRay + frame.view.up[1] * dyRay;
                const rayZ = frame.view.ahead[2] + frame.view.right[2] * dxRay + frame.view.up[2] * dyRay;
                const rayLen = Math.hypot(rayX, rayY, rayZ) || 1;
                const z = frame.deep / Math.max(nearest, 1e-30);

                // Exact world displacement `delta_p = p_now - p_was` from the nearest surface in the 3x3.
                const mx = ground ? mot[nearestIdx * 3]! : 0;
                const my = ground ? mot[nearestIdx * 3 + 1]! : 0;
                const mz = ground ? mot[nearestIdx * 3 + 2]! : 0;
                const speedSq = mx * mx + my * my + mz * mz;
                const hasObjectMotion = speedSq > 1e-12;

                // Reactive value read strictly from the centre pixel so dry opaque ground stays untouched.
                const reactive = reactBuf ? clamp(reactBuf[ownPxIdx]!, 0, 1) : 0;

                // Reproject surface point to previous frame's view.
                const relX = ground ? rayX * z : rayX / rayLen;
                const relY = ground ? rayY * z : rayY / rayLen;
                const relZ = ground ? rayZ * z : rayZ / rayLen;

                let objSign = 0;
                if (cfg.mode === 'true-motion') objSign = -1;
                else if (cfg.mode === 'inverted-motion') objSign = 1;

                const wasRelX = ground ? relX + objSign * mx + moved[0] : relX;
                const wasRelY = ground ? relY + objSign * my + moved[1] : relY;
                const wasRelZ = ground ? relZ + objSign * mz + moved[2] : relZ;

                const wasZ = wasRelX * wasAhead[0] + wasRelY * wasAhead[1] + wasRelZ * wasAhead[2];
                const invWasZ = wasFocal / Math.max(wasZ, 1e-9);
                const wasUvX = (0.5 * wasWidth + (wasRelX * wasRight[0] + wasRelY * wasRight[1] + wasRelZ * wasRight[2]) * invWasZ) / wasWidth;
                const wasUvY = (0.5 * wasHeight - (wasRelX * wasUp[0] + wasRelY * wasUp[1] + wasRelZ * wasUp[2]) * invWasZ) / wasHeight;
                const behind = wasZ <= (ground ? frame.near : 1e-6);
                const off = behind || wasUvX < 0 || wasUvX > 1 || wasUvY < 0 || wasUvY > 1;
                const fresh = reset || off;

                // History-rejection mode discards history where object motion or water reactivity is present.
                const rejectHistory = cfg.mode === 'reject' && (hasObjectMotion || reactive > 0);

                let uncovered = 0;
                if (!fresh) {
                    if (rejectHistory) {
                        uncovered = 1;
                    } else {
                        const expected = ground ? Math.hypot(wasRelX, wasRelY, wasRelZ) : ENDLESS;
                        const relief = ground && farthest < ENDLESS
                            ? Math.min(frame.deep / farthest - z, RELIEF_MOST * z) * rayLen
                            : 0;
                        const tolerance = APART * expected + Math.max(relief, 0);
                        const posX = wasUvX * sw - 0.5;
                        const posY = wasUvY * sh - 0.5;
                        const bx = Math.floor(posX);
                        const by = Math.floor(posY);
                        const fx = posX - bx;
                        const fy = posY - by;
                        let sure = 0;
                        let voted = false;
                        for (let k = 0; k < 4; k++) {
                            const ox = k & 1;
                            const oy = k >> 1;
                            const w = (ox === 1 ? fx : 1 - fx) * (oy === 1 ? fy : 1 - fy);
                            if (w <= TAP_LEAST) continue;
                            const qx = clamp(bx + ox, 0, sw - 1);
                            const qy = clamp(by + oy, 0, sh - 1);
                            let tap = prevFar[qy * sw + qx]!;
                            if (tap < 0) tap = ENDLESS;
                            const nearer = expected - tap;
                            sure = Math.max(sure, nearer > 0 ? clamp(tolerance / nearer, 0, 1) : 1);
                            voted = true;
                        }
                        uncovered = voted ? 1 - sure : 0;
                    }
                }

                let pastR = 0;
                let pastG = 0;
                let pastB = 0;
                let pastA = 0;
                if (!fresh && !rejectHistory) {
                    const p = fromHistory(prevHist, sw, sh, wasUvX, wasUvY);
                    pastR = p[0];
                    pastG = p[1];
                    pastB = p[2];
                    pastA = p[3];
                    const ratio = exposure / Math.max(wasExposure, 1e-6);
                    if (Math.abs(ratio - 1) > 1e-4) {
                        const u = unsqueeze3(pastR, pastG, pastB);
                        const s = squeeze3(u[0] * ratio, u[1] * ratio, u[2] * ratio);
                        pastR = s[0];
                        pastG = s[1];
                        pastB = s[2];
                    }
                }

                const kept = pastA * (1 - uncovered) * (1 - reactive * 0.75);
                const soft = cfg.young * (1 - smoothstep(0, YOUNG_AGE, kept));
                const kernel = mix(1, YOUNG_KERNEL, soft);

                // Lanczos-2 reconstruction over 3x3 at exact subpixel offsets, clamped in YCoCg.
                let sumR = 0, sumG = 0, sumB = 0, weights = 0;
                let m1x = 0, m1y = 0, m1z = 0;
                let m2x = 0, m2y = 0, m2z = 0;
                let lowX = 1e5, lowY = 1e5, lowZ = 1e5;
                let highX = -1e5, highY = -1e5, highZ = -1e5;

                for (let k = 0; k < 9; k++) {
                    const qx = clamp(baseX + (k % 3) - 1, 0, dw - 1);
                    const qy = clamp(baseY + Math.floor(k / 3) - 1, 0, dh - 1);
                    const pIdx = tapIdx[k]!;
                    const w = lanczos2((srcX - qx) * kernel) * lanczos2((srcY - qy) * kernel);
                    const c = squeeze3(
                        scrub(pic[pIdx * 4]!) * exposure,
                        scrub(pic[pIdx * 4 + 1]!) * exposure,
                        scrub(pic[pIdx * 4 + 2]!) * exposure,
                    );
                    sumR += c[0] * w;
                    sumG += c[1] * w;
                    sumB += c[2] * w;
                    weights += w;
                    const y = ycocg3(c[0], c[1], c[2]);
                    m1x += y[0]; m1y += y[1]; m1z += y[2];
                    m2x += y[0] * y[0]; m2y += y[1] * y[1]; m2z += y[2] * y[2];
                    if (y[0] < lowX) lowX = y[0];
                    if (y[1] < lowY) lowY = y[1];
                    if (y[2] < lowZ) lowZ = y[2];
                    if (y[0] > highX) highX = y[0];
                    if (y[1] > highY) highY = y[1];
                    if (y[2] > highZ) highZ = y[2];
                }

                const invW = 1 / Math.max(weights, 1e-4);
                const nowY = ycocg3(sumR * invW, sumG * invW, sumB * invW);
                const now = rgb3(
                    clamp(nowY[0], lowX, highX),
                    clamp(nowY[1], lowY, highY),
                    clamp(nowY[2], lowZ, highZ),
                );
                const confidence = clamp(1 - Math.hypot(srcX - baseX, srcY - baseY), 0.25, 1);

                currFar[slot] = ownW > 0 ? rayLen * frame.deep / Math.max(ownW, 1e-30) : SKY;

                if (fresh) {
                    currHist[slot * 4] = now[0];
                    currHist[slot * 4 + 1] = now[1];
                    currHist[slot * 4 + 2] = now[2];
                    currHist[slot * 4 + 3] = 1 / most;
                    ageOut[slot] = 1 / most;
                    if (1 / most < 0.99) youngCount++;
                    continue;
                }

                let count = pastA * most;
                const meanX = m1x / 9, meanY = m1y / 9, meanZ = m1z / 9;
                const spreadX = Math.sqrt(Math.max(m2x / 9 - meanX * meanX, 0));
                const spreadY = Math.sqrt(Math.max(m2y / 9 - meanY * meanY, 0));
                const spreadZ = Math.sqrt(Math.max(m2z / 9 - meanZ * meanZ, 0));
                const yPast = ycocg3(pastR, pastG, pastB);
                const contrast = highX - lowX;
                const outside = Math.max(lowX - yPast[0], yPast[0] - highX, 0);
                const matches = 1 - smoothstep(Math.max(contrast * 0.5, 0.025), Math.max(contrast * 1.25, 0.075), outside);
                const movedPx = Math.hypot((wasUvX - uvX) * dw, (wasUvY - uvY) * dh);
                let still = (1 - smoothstep(STILL_LO, STILL_HI, movedPx))
                    * clamp(count / most, 0, 1)
                    * (1 - uncovered)
                    * matches
                    * (ground ? 1 : 0);
                // Reactive pixels (moving glints/mixed water) must never relax the colour box as if still.
                still *= 1 - reactive;
                // In true-motion mode, pixels moving purely along depth should not trigger still-relaxation either.
                if (cfg.mode === 'true-motion' && hasObjectMotion) still *= 0;

                const reachScale = CLIP_GAMMA * (1 + STILL_RELAX * still);
                const pad = 0.004 * still * 0.5;
                const loX = Math.max(meanX - spreadX * reachScale, lowX - pad);
                const loY = Math.max(meanY - spreadY * reachScale, lowY - pad);
                const loZ = Math.max(meanZ - spreadZ * reachScale, lowZ - pad);
                const hiX = Math.min(meanX + spreadX * reachScale, highX + pad);
                const hiY = Math.min(meanY + spreadY * reachScale, highY + pad);
                const hiZ = Math.min(meanZ + spreadZ * reachScale, highZ + pad);

                const clipped = intoBox(
                    0.5 * (loX + hiX), 0.5 * (loY + hiY), 0.5 * (loZ + hiZ),
                    Math.max(0.5 * (hiX - loX), 1e-5), Math.max(0.5 * (hiY - loY), 1e-5), Math.max(0.5 * (hiZ - loZ), 1e-5),
                    yPast[0], yPast[1], yPast[2],
                );
                const strayed = Math.hypot(yPast[0] - clipped[0], yPast[1] - clipped[1], yPast[2] - clipped[2]);

                count *= 1 - uncovered;
                let counted = Math.min(count + 1, most);
                if (reactive > 0) counted = mix(counted, 1, reactive * 0.75);

                let alpha = clamp(confidence / counted, 1 / most, 1);
                alpha = Math.max(alpha, uncovered);
                alpha = Math.max(alpha, smoothstep(0.03, 0.25, strayed) * 0.45);
                if (reactive > 0) alpha = Math.max(alpha, reactive * 0.85);

                const clippedRgb = rgb3(clipped[0], clipped[1], clipped[2]);
                currHist[slot * 4] = scrub(mix(clippedRgb[0], now[0], alpha));
                currHist[slot * 4 + 1] = scrub(mix(clippedRgb[1], now[1], alpha));
                currHist[slot * 4 + 2] = scrub(mix(clippedRgb[2], now[2], alpha));
                const outAge = counted / most;
                currHist[slot * 4 + 3] = outAge;
                ageOut[slot] = outAge;
                if (outAge < 0.99) youngCount++;
            }
        }

        const shown = this.sharpenAndTone(currHist, exposure, cfg);
        this.flip ^= 1;
        this.frames++;
        this.was = {
            eye: [...frame.view.eye],
            right: [...frame.view.right],
            up: [...frame.view.up],
            ahead: [...frame.view.ahead],
            focal,
            width: dw,
            height: dh,
            exposure,
        };
        return { shown, youngShare: youngCount / (sw * sh), age: ageOut };
    }

    /** Matches `sharpen.wgsl` + `tone.wgsl`. */
    private sharpenAndTone(hist: Float32Array, exposure: number, cfg: TemporalConfig): Float32Array {
        const sw = this.shownWidth;
        const sh = this.shownHeight;
        const out = new Float32Array(sw * sh * 3);
        const peak = cfg.sharpness <= 0 ? 0 : Math.pow(2, -2 * (1 - cfg.sharpness));
        const luma2 = (r: number, g: number, b: number): number => 0.5 * r + g + 0.5 * b;
        const tap = (x: number, y: number): [number, number, number] => {
            const cx = clamp(x, 0, sw - 1);
            const cy = clamp(y, 0, sh - 1);
            const i = (cy * sw + cx) * 4;
            return [hist[i]!, hist[i + 1]!, hist[i + 2]!];
        };

        for (let y = 0; y < sh; y++) {
            for (let x = 0; x < sw; x++) {
                const i = (y * sw + x) * 4;
                const o = (y * sw + x) * 3;
                const age = hist[i + 3]!;
                if (cfg.showAge) {
                    out[o] = (1 - age) * 255;
                    out[o + 1] = age * 255;
                    out[o + 2] = 0;
                    continue;
                }
                const eR = hist[i]!, eG = hist[i + 1]!, eB = hist[i + 2]!;
                const b = tap(x, y - 1);
                const d = tap(x - 1, y);
                const f = tap(x + 1, y);
                const h = tap(x, y + 1);

                const leastR = Math.min(b[0], d[0], f[0], h[0]);
                const leastG = Math.min(b[1], d[1], f[1], h[1]);
                const leastB = Math.min(b[2], d[2], f[2], h[2]);
                const mostR = Math.max(b[0], d[0], f[0], h[0]);
                const mostG = Math.max(b[1], d[1], f[1], h[1]);
                const mostB = Math.max(b[2], d[2], f[2], h[2]);

                const minLuma = Math.min(luma2(b[0], b[1], b[2]), luma2(d[0], d[1], d[2]), luma2(f[0], f[1], f[2]), luma2(h[0], h[1], h[2]));
                const lower = clamp(luma2(eR, eG, eB) / Math.max(minLuma, 1e-6), 0, 1);

                const toLeastR = leastR / (4 * Math.max(mostR, 1e-6)) * lower;
                const toLeastG = leastG / (4 * Math.max(mostG, 1e-6)) * lower;
                const toLeastB = leastB / (4 * Math.max(mostB, 1e-6)) * lower;
                const toMostR = (1 - mostR) / Math.min(4 * leastR - 4, -1e-4);
                const toMostG = (1 - mostG) / Math.min(4 * leastG - 4, -1e-4);
                const toMostB = (1 - mostB) / Math.min(4 * leastB - 4, -1e-4);

                const lobesR = Math.max(-toLeastR, toMostR);
                const lobesG = Math.max(-toLeastG, toMostG);
                const lobesB = Math.max(-toLeastB, toMostB);

                const settled = mix(1, smoothstep(0, 0.5, age), cfg.young);
                const lobe = Math.max(-LOBE_MOST, Math.min(Math.max(lobesR, lobesG, lobesB), 0)) * peak * settled;
                const share = 1 / (4 * lobe + 1);

                const sharpR = (lobe * (b[0] + d[0] + f[0] + h[0]) + eR) * share;
                const sharpG = (lobe * (b[1] + d[1] + f[1] + h[1]) + eG) * share;
                const sharpB = (lobe * (b[2] + d[2] + f[2] + h[2]) + eB) * share;

                const plain = unsqueeze3(eR, eG, eB);
                const leastUn = unsqueeze3(Math.max(leastR, 0), Math.max(leastG, 0), Math.max(leastB, 0));
                const sharpUn = unsqueeze3(Math.max(sharpR, 0), Math.max(sharpG, 0), Math.max(sharpB, 0));
                const ceilR = plain[0] - 4 * lobe * share * Math.max(plain[0] - leastUn[0], 0);
                const ceilG = plain[1] - 4 * lobe * share * Math.max(plain[1] - leastUn[1], 0);
                const ceilB = plain[2] - 4 * lobe * share * Math.max(plain[2] - leastUn[2], 0);

                const invExp = 1 / Math.max(exposure, 1e-6);
                const lightR = scrub(Math.min(sharpUn[0], ceilR) * invExp);
                const lightG = scrub(Math.min(sharpUn[1], ceilG) * invExp);
                const lightB = scrub(Math.min(sharpUn[2], ceilB) * invExp);

                const g = cfg.grain ? (hash2Unit(x, y) - 0.5) : 0;
                out[o] = clamp(toneChannel(lightR, exposure) + g, 0, 255);
                out[o + 1] = clamp(toneChannel(lightG, exposure) + g, 0, 255);
                out[o + 2] = clamp(toneChannel(lightB, exposure) + g, 0, 255);
            }
        }
        return out;
    }

    /** Plain bilinear stretch + tone curve, used when temporal smoothing is toggled off (key U). */
    private plainStretch(frame: DrawnFrame): TemporalOutput {
        const sw = this.shownWidth;
        const sh = this.shownHeight;
        const dw = frame.width;
        const dh = frame.height;
        const out = new Float32Array(sw * sh * 3);
        const age = new Float32Array(sw * sh);
        for (let y = 0; y < sh; y++) {
            const v = (y + 0.5) / sh;
            for (let x = 0; x < sw; x++) {
                const u = (x + 0.5) / sw;
                const s = sampleLinear(frame.picture, dw, dh, u, v);
                const o = (y * sw + x) * 3;
                out[o] = toneChannel(s[0], frame.exposure);
                out[o + 1] = toneChannel(s[1], frame.exposure);
                out[o + 2] = toneChannel(s[2], frame.exposure);
                age[y * sw + x] = 0;
            }
        }
        return { shown: out, youngShare: 1, age };
    }
}

/** Convenience helper matching `dot3` export check. */
export function cameraStep(now: View, was: View): number {
    return Math.hypot(now.eye[0] - was.eye[0], now.eye[1] - was.eye[1], now.eye[2] - was.eye[2])
        + (1 - clamp(dot3(now.ahead, was.ahead), -1, 1));
}
